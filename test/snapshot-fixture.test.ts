// dev/snapshot-fixture.ts runs the real worker (src/worker.ts activate, orbit.snapshot) against test/fixtures/engine-sky.json, an invented
// host and orca CLI, and prints the snapshot. It is the one engine the second screen's Orbit tab is checked against: the second screen serves the
// running plugin's own orbit.snapshot, and its cross-check runs this entry on
// this file. These tests pin what the fixture gives, so a change to the entry or the fixture that empties the sky goes red here first.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const FIXTURE = 'test/fixtures/engine-sky.json'
const run = (fixture: string = FIXTURE) => {
  const r = spawnSync(process.execPath, ['--experimental-strip-types', '--no-warnings', 'dev/snapshot-fixture.ts', fixture], { cwd: ROOT, encoding: 'utf8', timeout: 30_000 })
  return { code: r.status, out: r.stdout, err: r.stderr }
}
const typeKeys = (file: string, name: string): string[] => {
  const src = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8')
  const body = src.slice(src.indexOf(`type ${name} = {`) + `type ${name} = {`.length)
  let depth = 1, i = 0, top = ''
  for (; depth && i < body.length; i++) {
    const ch = body[i]
    if (ch === '{') depth++
    else if (ch === '}') depth--
    if (depth === 1 && ch !== '{' && ch !== '}') top += ch
    else if (depth === 1 && ch === '}') top += '\n'
  }
  return [...new Set([...top.replace(/\/\/.*$/gm, '').matchAll(/(?:^|[\n;])\s*([A-Za-z]+)\??:/g)].map((m) => m[1]))]
}

test('the entry prints the real worker\'s snapshot for the engine fixture', () => {
  const r = run()
  assert.equal(r.code, 0, r.err)
  const s = JSON.parse(r.out)
  assert.deepEqual(Object.keys(s).sort(), typeKeys('worker.ts', 'OrbitSnapshot').sort())
  assert.equal(s.sun.label, 'Mission control')
  assert.equal(s.sunAgent.title, 'Captain')
  assert.deepEqual(s.inner.map((m: any) => m.name), ['Lab run d1'])
  assert.deepEqual(s.planets.map((p: any) => [p.name, p.live]), [['Shop', true]])
  assert.deepEqual(s.bots.map((b: any) => [b.name, b.state, b.asked]), [['Mail Watch', 'needs-you', true], ['Notes', 'idle', true]]) // Notes' question was opened
  const mail = s.bots[0]
  assert.deepEqual(mail.astronauts.map((a: any) => [a.id, a.planet, a.workspaceId]), [['ctx_fix', 'p:shop', 'w-fix']])
  assert.deepEqual(mail.projects, [{ id: 'shop', name: 'Shop', planet: 'p:shop' }]) // bot.json skillProjects, read from the fixture's bots folder
  assert.deepEqual(s.needs.map((n: any) => [n.kind, n.reason]), [['item', 'item'], ['agent', 'blocked']]) // oldest first; the bot asks too, and its item says it (one count)
  assert.deepEqual(s.decide.items.map((w: any) => [w.bot, w.number, w.questions[0].prompt]), [['Mail Watch', 8, 'Pay both now?']])
  assert.equal(s.decide.readOnly, false) // the worker's own: only a read-only host (the second screen shim) marks it
})

test('bad control: a fixture with no orca CLI gives a quiet sky, so the bots above came from the fixture', () => {
  const fx = JSON.parse(readFileSync(new URL(`../${FIXTURE}`, import.meta.url), 'utf8'))
  const dir = mkdtempSync(join(tmpdir(), 'engine-sky-'))
  const tmp = join(dir, 'no-cli.json')
  writeFileSync(tmp, JSON.stringify({ ...fx, cli: {} }))
  const r = run(tmp)
  rmSync(dir, { recursive: true, force: true })
  assert.equal(r.code, 0, r.err)
  const s = JSON.parse(r.out)
  assert.deepEqual(s.bots, [])
  assert.deepEqual(s.decide.items, [])
  assert.deepEqual(s.needs.map((n: any) => n.kind), ['agent'])
})

test('run through a symlinked folder (as another checkout points at this one) it still prints the snapshot', () => {
  const dir = mkdtempSync(join(tmpdir(), 'engine-link-'))
  symlinkSync(ROOT, join(dir, 'orbit-panel'))
  const r = spawnSync(process.execPath, ['--experimental-strip-types', '--no-warnings', join(dir, 'orbit-panel', 'dev', 'snapshot-fixture.ts'), join(ROOT, FIXTURE)], { encoding: 'utf8', timeout: 30_000 })
  rmSync(dir, { recursive: true, force: true })
  assert.equal(r.status, 0, r.stderr)
  assert.equal(JSON.parse(r.stdout).sun.label, 'Mission control')
})

test('a fixture that cannot be read fails loudly, never prints an empty sky', () => {
  const r = run('test/fixtures/no-such-fixture.json')
  assert.notEqual(r.code, 0)
  assert.equal(r.out, '')
  assert.match(r.err, /no-such-fixture/)
})
