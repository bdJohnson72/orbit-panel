// The CLI runner against a fake `orca`: a real executable that logs its argv and prints fixture files, so the test runs the same
// execFile path the worker does (no shell, argv entries, exit codes, ENOENT). Nothing here touches the real CLI.
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

import { openBotChat, readBots } from '../src/sources.ts'
import type { Exec } from '../src/sources.ts'

const NOW = 1_800_000_000_000
const roots: string[] = []
after(() => roots.forEach((r) => rmSync(r, { recursive: true, force: true })))

const safe = (name: string): string => name.replace(/\W/g, '_')
const listOut = (bots: Array<Record<string, unknown>>, unreachable: unknown[] = []) => JSON.stringify({ id: 'x', ok: true, result: { bots, unreachable } })
const botRow = (id: string, name: string, count: number, o: Record<string, unknown> = {}) => ({ id, name, agent: 'claude', paused: false, linked: [], specialty: `${name} job`, chats: { count, home: true }, ...o })
const chatsOut = (chats: Array<Record<string, unknown>>) => JSON.stringify({ id: 'x', ok: true, result: { bot: 'x', chats } })
const homeChat = (id: string, at: number) => ({ id, title: 'Home', lastActivityAt: at, lastAsked: 'q', lastSaid: 'a', home: true, self: false, closed: false })

type Fake = { bin: string; dir: string; calls: () => string[][]; put: (file: string, text: string) => void }
/** An executable `orca` in its own temp folder. It answers `bot list`, `bot chats --bot <name>` and `bot chats open` from files in that folder. */
function fakeCli(files: Record<string, string>): Fake {
  const dir = mkdtempSync(join(tmpdir(), 'orbit-fake-cli-'))
  roots.push(dir)
  const bin = join(dir, 'orca')
  writeFileSync(
    bin,
    `#!${process.execPath}
const fs = require('fs'), path = require('path')
const a = process.argv.slice(2)
fs.appendFileSync(path.join(__dirname, 'calls.log'), JSON.stringify(a) + '\\n')
const read = (f) => (fs.existsSync(path.join(__dirname, f)) ? fs.readFileSync(path.join(__dirname, f), 'utf8') : null)
if (read('exit-code')) { process.stderr.write('boom'); process.exit(Number(read('exit-code'))) }
let out = null
if (a[0] === 'bot' && a[1] === 'list') out = read('list.json')
else if (a[0] === 'bot' && a[1] === 'chats' && a[2] === 'open') out = read('open.json')
else if (a[0] === 'bot' && a[1] === 'chats') out = read('chats-' + a[a.indexOf('--bot') + 1].replace(/\\W/g, '_') + '.json')
else if (a[0] === 'bot' && a[1] === 'item' && a[2] === 'list') out = read('items-' + a[a.indexOf('--bot') + 1].replace(/\\W/g, '_') + '.json')
else if (a[0] === 'orchestration' && a[1] === 'worker-list') out = read('workers.json')
else if (a[0] === 'agent' && a[1] === 'read') out = read('read-' + a[2] + '.json')
if (out === null) { process.stderr.write('no fixture'); process.exit(1) }
process.stdout.write(out)
`
  )
  chmodSync(bin, 0o755)
  const put = (f: string, t: string): void => writeFileSync(join(dir, f), t)
  for (const [f, t] of Object.entries(files)) put(f, t)
  return { bin, dir, put, calls: () => (existsSync(join(dir, 'calls.log')) ? readFileSync(join(dir, 'calls.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []) }
}

const twoBots = (): Fake =>
  fakeCli({
    'list.json': listOut([botRow('b1', 'Mail Watch', 148), botRow('b2', 'Notes', 1)]),
    [`chats-${safe('Mail Watch')}.json`]: chatsOut([homeChat('home-1', NOW - 5000)]),
    [`chats-${safe('Notes')}.json`]: chatsOut([homeChat('home-2', NOW - 3_600_000)])
  })

test('a working CLI: bodies come from the list and each bot\'s chats, and the name with a space is one argv entry', async () => {
  const f = twoBots()
  const r = await readBots({ now: NOW, bins: [f.bin] })
  assert.equal(r.error, null)
  assert.equal(r.bin, f.bin)
  assert.deepEqual(r.bodies.map((b) => [b.name, b.kind, b.state, b.chat]), [['Mail Watch', 'station', 'idle', 'home-1'], ['Notes', 'satellite', 'idle', 'home-2']]) // the CLI alone never says working: a recent chat is not a running turn (the state comes from Orca, worker.ts)
  const calls = f.calls()
  assert.deepEqual(calls[0], ['bot', 'list', '--json'])
  assert.ok(calls.some((c) => JSON.stringify(c) === JSON.stringify(['bot', 'chats', '--bot', 'Mail Watch', '--json'])))
  assert.ok(calls.some((c) => JSON.stringify(c) === JSON.stringify(['agent', 'read', 'home-1', '--limit', '6', '--json'])))
  assert.ok(calls.some((c) => JSON.stringify(c) === JSON.stringify(['bot', 'item', 'list', '--bot', 'Mail Watch', '--json'])))
  assert.ok(calls.some((c) => JSON.stringify(c) === JSON.stringify(['orchestration', 'worker-list', '--terminal-state', 'active', '--limit', '100', '--json'])))
  assert.equal(calls.length, 8) // list, the live workers once, two chats, each bot's open items (the workers it started) and each bot's chat read once
  assert.deepEqual(r.bodies.map((b) => b.workers), [[], []]) // no items file: no workers, and the bodies still come
})

test('the CLI is missing: an empty ring and a reason, no throw (control: the same call with the CLI present draws bodies)', async () => {
  const f = twoBots()
  const missing = await readBots({ now: NOW, bins: [join(f.dir, 'does-not-exist')] })
  assert.deepEqual(missing, { bodies: [], unreachable: 0, error: 'the orca CLI was not found', bin: null, waits: [], links: [], absent: true })
  assert.equal((await readBots({ now: NOW, bins: [f.bin] })).bodies.length, 2)
})

test('the first place has no CLI, the second does: the second is used and remembered in `bin`', async () => {
  const f = twoBots()
  const r = await readBots({ now: NOW, bins: [join(f.dir, 'nope'), f.bin] })
  assert.equal(r.bin, f.bin)
  assert.equal(r.bodies.length, 2)
})

test('a non-zero exit is an empty ring and names the exit code (control: remove the failure and it reads)', async () => {
  const f = twoBots()
  f.put('exit-code', '2')
  const r = await readBots({ now: NOW, bins: [f.bin] })
  assert.equal(r.bodies.length, 0)
  assert.match(r.error ?? '', /^orca bot list failed \(2\)/)
  writeFileSync(join(f.dir, 'exit-code'), '')
  assert.equal((await readBots({ now: NOW, bins: [f.bin] })).bodies.length, 2)
})

test('bad JSON from the list is an empty ring with a reason (control: good JSON in the same file works)', async () => {
  const f = twoBots()
  const good = readFileSync(join(f.dir, 'list.json'), 'utf8')
  f.put('list.json', '<<not json>>')
  const r = await readBots({ now: NOW, bins: [f.bin] })
  assert.deepEqual([r.bodies.length, r.error], [0, 'the CLI did not print JSON'])
  f.put('list.json', good)
  assert.equal((await readBots({ now: NOW, bins: [f.bin] })).bodies.length, 2)
})

test('a CLI answer of ok:false is an empty ring with the CLI\'s own words', async () => {
  const f = twoBots()
  f.put('list.json', JSON.stringify({ ok: false, error: { code: 'runtime_unavailable', message: 'Orca is not running' } }))
  const r = await readBots({ now: NOW, bins: [f.bin] })
  assert.deepEqual([r.bodies.length, r.error], [0, 'the CLI refused: Orca is not running'])
})

test('one bot\'s chats fail: it is still drawn, idle, with nothing to open; the other bot is unaffected', async () => {
  const f = twoBots()
  f.put(`chats-${safe('Notes')}.json`, 'garbage')
  const r = await readBots({ now: NOW, bins: [f.bin] })
  const byName = Object.fromEntries(r.bodies.map((b) => [b.name, b]))
  assert.equal(r.error, null)
  assert.deepEqual([byName['Notes'].state, byName['Notes'].chat, byName['Notes'].kind], ['idle', null, 'satellite'])
  assert.equal(byName['Mail Watch'].chat, 'home-1')
})

test('unreachable bots are counted and not drawn', async () => {
  const f = fakeCli({ 'list.json': listOut([botRow('b1', 'Notes', 1)], [{ name: 'Far', reason: 'offline' }]), [`chats-${safe('Notes')}.json`]: chatsOut([homeChat('h', NOW)]) })
  const r = await readBots({ now: NOW, bins: [f.bin] })
  assert.deepEqual([r.bodies.length, r.unreachable], [1, 1])
})

test('a bot named like a flag is drawn but its chats are never asked for', async () => {
  const f = fakeCli({ 'list.json': listOut([botRow('b1', '--help', 3)]) })
  const r = await readBots({ now: NOW, bins: [f.bin] })
  assert.equal(r.bodies.length, 1)
  assert.equal(r.bodies[0].chat, null)
  assert.deepEqual(f.calls().filter((c) => c[0] !== 'orchestration'), [['bot', 'list', '--json']]) // nothing names the bot (the live-worker list names none)
})

test('a timeout reported by the exec layer is an empty ring that says so', async () => {
  const exec: Exec = async () => ({ code: 'timeout', stdout: '' })
  const r = await readBots({ now: NOW, bins: ['orca'], exec })
  assert.deepEqual([r.bodies.length, r.error], [0, 'orca bot list failed (timeout): the CLI did not print JSON'])
})

test('opening a chat runs exactly `bot chats open <chat> --bot <name> --focus --json`', async () => {
  const f = twoBots()
  f.put('open.json', JSON.stringify({ id: 'x', ok: true, result: { opened: true } }))
  const r = await openBotChat({ bin: f.bin, chat: 'home-1', name: 'Mail Watch' })
  assert.deepEqual(r, { ok: true, message: 'Opened its chat.' })
  assert.deepEqual(f.calls(), [['bot', 'chats', 'open', 'home-1', '--bot', 'Mail Watch', '--focus', '--json']])
})

test('an open the CLI refuses reports its words (control: ok:true above is a success)', async () => {
  const f = twoBots()
  f.put('open.json', JSON.stringify({ ok: false, error: { message: 'No such chat' } }))
  assert.deepEqual(await openBotChat({ bin: f.bin, chat: 'gone', name: 'Notes' }), { ok: false, message: 'the CLI refused: No such chat' })
  f.put('exit-code', '1')
  const failed = await openBotChat({ bin: f.bin, chat: 'x', name: 'Notes' })
  assert.equal(failed.ok, false)
})

test('a chat id or name that would read as a flag is refused before the CLI is run', async () => {
  const f = twoBots()
  assert.equal((await openBotChat({ bin: f.bin, chat: '--all', name: 'Notes' })).ok, false)
  assert.equal((await openBotChat({ bin: f.bin, chat: 'home-1', name: '-x' })).ok, false)
  assert.deepEqual(f.calls(), [])
})

test('opening with no CLI is a plain refusal', async () => {
  mkdirSync(join(tmpdir(), 'orbit-fake-cli-empty'), { recursive: true })
  const r = await openBotChat({ bin: join(tmpdir(), 'orbit-fake-cli-empty', 'no-orca'), chat: 'c', name: 'Notes' })
  assert.deepEqual(r, { ok: false, message: 'The orca CLI was not found.' })
})

const readOut = (state: string, entries: unknown[]) => JSON.stringify({ id: 'x', ok: true, result: { orcaSessionId: 's', kind: 'chat', state, entries } })
const said = (text: string) => ({ kind: 'message', role: 'assistant', text })
const asked = (text: string) => ({ kind: 'message', role: 'user', text })

test('a bot whose last turn ended on a red question is needs-you from its last message time (control: a newer message from the person clears it)', async () => {
  const f = twoBots()
  f.put('read-home-1.json', readOut('done', [asked('do it'), { kind: 'tool', name: 'Bash', state: 'completed' }, said('done.\n\n\u{1F534} nightly tidy-up \u203a close it? [close | leave]')]))
  const r = await readBots({ bins: [f.bin] })
  const mw = r.bodies.find((b) => b.name === 'Mail Watch')!
  assert.deepEqual([mw.state, mw.asked, mw.since], ['needs-you', true, NOW - 5000])
  f.put('read-home-1.json', readOut('done', [said('\u{1F534} close it? [close | leave]'), asked('close it')]))
  const r2 = await readBots({ bins: [f.bin] })
  assert.deepEqual(r2.bodies.find((b) => b.name === 'Mail Watch')!.state, 'idle')
})

test('a chat that cannot be read is not needs-you: no read, no guess', async () => {
  const f = twoBots() // no read-*.json: the fake CLI exits 1
  const r = await readBots({ bins: [f.bin] })
  assert.deepEqual(r.bodies.map((b) => [b.state, b.asked]), [['idle', false], ['idle', false]])
})

test('execCli hands the input to the command\'s standard input, not its arguments (the one write sends its message body this way)', async () => {
  const { execCli } = await import('../src/sources.ts')
  const dir = mkdtempSync(join(tmpdir(), 'orbit-stdin-'))
  roots.push(dir)
  const bin = join(dir, 'orca')
  writeFileSync(bin, `#!${process.execPath}\nconst fs = require('fs'), path = require('path')\nfs.writeFileSync(path.join(__dirname, 'got.json'), JSON.stringify({ args: process.argv.slice(2), stdin: fs.readFileSync(0, 'utf8') }))\nprocess.stdout.write('{}')\n`)
  chmodSync(bin, 0o755)
  const r = await execCli(bin, ['orchestration', 'send', '--body-file', '-'], 'Choice: «A»')
  assert.equal(r.code, 0)
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'got.json'), 'utf8')), { args: ['orchestration', 'send', '--body-file', '-'], stdin: 'Choice: «A»' })
  // control: with no input the command reads an empty stdin and does not hang
  assert.equal((await execCli(bin, ['bot', 'list'])).code, 0)
  assert.equal(JSON.parse(readFileSync(join(dir, 'got.json'), 'utf8')).stdin, '')
})
