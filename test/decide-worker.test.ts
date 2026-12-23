// The decide-now drawer through the real worker (src/worker.ts), with a stub Orca API and a fake CLI runner that records every call and
// what went to standard input. No test here runs the real `orca`, so no real bot is ever messaged. Bad controls load a mutated copy of
// src/ from a temp folder and show the same test going red.
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import activate, { deactivate } from '../src/worker.ts'
import type { WorkerDeps } from '../src/worker.ts'
import { T0, atlasItem, listOut, sageItem, showOut } from './fixtures/decide.ts'

const SRC = fileURLToPath(new URL('../src/', import.meta.url))
const temps: string[] = []
const loaded: Array<() => void> = [deactivate]
after(() => {
  loaded.forEach((d) => d())
  temps.forEach((t) => rmSync(t, { recursive: true, force: true }))
})

type Activate = typeof activate
/** The worker with one source file edited (a bad control). */
async function mutated(file: string, from: string, to: string): Promise<Activate> {
  // inside the plugin folder (.orca/ is ignored by git): `orca plugin test` strips TypeScript only for files under the plugin
  mkdirSync(join(SRC, '..', '.orca'), { recursive: true }) // a fresh clone has no .orca/ until `orca plugin types .`
  const dir = mkdtempSync(join(SRC, '..', '.orca', 'mut-'))
  temps.push(dir)
  cpSync(SRC, dir, { recursive: true })
  const p = join(dir, file)
  const src = readFileSync(p, 'utf8')
  assert.ok(src.includes(from), `mutation target missing in ${file}: ${from}`)
  writeFileSync(p, src.replace(from, to))
  const m = await import(pathToFileURL(join(dir, 'worker.ts')).href)
  loaded.push(m.deactivate)
  return m.default
}

const botList = JSON.stringify({ ok: true, result: { bots: [
  { id: 'bot-atlas', name: 'Atlas', agent: 'claude', paused: false, specialty: 'Guides.', chats: { count: 3, home: true } },
  { id: 'bot-sage', name: 'Sage', agent: 'claude', paused: false, specialty: 'Lantern.', chats: { count: 1, home: true } }
], unreachable: [] } })
const chats = (name: string) => JSON.stringify({ ok: true, result: { bot: name, chats: [{ id: `home-${name}`, title: 'Home', lastActivityAt: T0 - 5000, home: true, closed: false }] } })

type Rec = { args: string[]; input?: string }
function cli(opts: { show?: () => unknown; sendCode?: number; listDown?: boolean; linkCode?: number } = {}) {
  const calls: Rec[] = []
  const items: Record<string, unknown[]> = { Atlas: [atlasItem()], Sage: [sageItem()] }
  const opened: string[] = [] // chats by id, and orca:// links
  const exec = async (f: string, args: string[], input?: string) => {
    calls.push({ args, input })
    if (f === '/usr/bin/open') {
      if (!opts.linkCode) opened.push(args[0])
      return { code: opts.linkCode ?? 0, stdout: '' }
    }
    if (args[0] === 'bot' && args[1] === 'list') return opts.listDown ? { code: 1, stdout: '' } : { code: 0, stdout: botList }
    if (args[0] === 'bot' && args[1] === 'chats' && args[2] === 'open') return opened.push(args[3]), { code: 0, stdout: JSON.stringify({ ok: true, result: {} }) }
    if (args[0] === 'bot' && args[1] === 'chats') return { code: 0, stdout: chats(args[3]) }
    if (args[0] === 'bot' && args[1] === 'item' && args[2] === 'list') {
      const name = args[4]
      return { code: 0, stdout: listOut(name === 'Atlas' ? 'bot-atlas' : 'bot-sage', name, items[name] ?? []) }
    }
    if (args[0] === 'bot' && args[1] === 'item' && args[2] === 'show') {
      const it = opts.show ? opts.show() : [...items.Atlas, ...items.Sage].find((x: any) => String(x.number) === args[3])
      return { code: 0, stdout: showOut(it) }
    }
    if (args[0] === 'orchestration' && args[1] === 'send') return { code: opts.sendCode ?? 0, stdout: JSON.stringify({ ok: true, result: { id: 'm1' } }) }
    if (args[0] === 'orchestration') return { code: 0, stdout: JSON.stringify({ ok: true, result: { workers: [] } }) }
    if (args[0] === 'agent') return { code: 0, stdout: JSON.stringify({ ok: true, result: { messages: [] } }) }
    return { code: 1, stdout: '' }
  }
  return { calls, items, opened, sends: () => calls.filter((c) => c.args[0] === 'orchestration' && c.args[1] === 'send'), shows: () => calls.filter((c) => c.args[2] === 'show'), exec }
}

function boot(config: Record<string, unknown>, c: ReturnType<typeof cli>, o: { store?: Map<string, unknown>; act?: Activate; now?: () => number; agents?: unknown[] } = {}) {
  const store = o.store ?? new Map<string, unknown>()
  store.set('config', config)
  const handlers = new Map<string, (i: unknown) => Promise<any>>()
  const hostCalls: Array<[string, any]> = []
  const posts: any[] = [] // every orbit.snapshot posted
  const orca: any = {
    log: () => {},
    storage: { get: async (k: string) => store.get(k) ?? null, set: async (k: string, v: unknown) => void store.set(k, JSON.parse(JSON.stringify(v))), delete: async (k: string) => void store.delete(k), keys: async () => [...store.keys()] },
    host: {
      call: async (m: string, p: any) => {
        hostCalls.push([m, p])
        if (m === 'project.list') return { projects: [{ id: 'p1', name: 'Garden', path: '/home/dev/garden', hidden: false }] }
        if (m === 'workspace.list') return { workspaces: o.agents ? [{ id: 'w1', name: 'main', path: '/home/dev/garden', projectId: 'p1', branch: 'main' }] : [] }
        if (m === 'agents.list') return { agents: o.agents ?? [] }
        if (m === 'statusBar.update') return { ok: true }
        if (m === 'notifications.show') return { delivered: true }
        throw new Error(`unexpected host call ${m}`) // terminal.sendText included: the drawer never types into a terminal
      }
    },
    events: { on() {} },
    panels: { handle: (n: string, h: any) => void handlers.set(n, h), post: (n: string, d: any) => void (n === 'orbit.snapshot' && posts.push(d)) }
  }
  const deps: WorkerDeps = { botExec: c.exec as any, botBins: ['fake-orca'], botsDir: '/nonexistent', now: o.now }
  ;(o.act ?? activate)(orca, deps)
  const call = (n: string, i: unknown = {}) => (handlers.get(n) as any)(i)
  const ready = async () => {
    await call('orbit.bots.get')
    return call('orbit.snapshot', { full: true })
  }
  return { call, ready, store, hostCalls, posts }
}

const SAGE_KEY = 'bot-sage:u-sage-3:e12'
const ATLAS_KEY = 'bot-atlas:u-atlas-7:e40'

test('the snapshot lists what waits, oldest first, with nothing sent yet', async () => {
  const s = await boot({ bots: true }, cli()).ready()
  assert.deepEqual(s.decide.items.map((w: any) => [w.key, w.sent]), [[ATLAS_KEY, {}], [SAGE_KEY, {}]])
  assert.equal(s.decide.readOnly, false)
  // each wait is in snapshot.needs too (src/needs.ts itemNeed), oldest first, so the header, scoreboard and calm line count it from one list
  assert.deepEqual(s.needs.filter((n: any) => n.kind === 'item').map((n: any) => [n.id, n.reason, n.botId]), [[`item:${ATLAS_KEY}`, 'item', 'bot-atlas'], [`item:${SAGE_KEY}`, 'item', 'bot-sage']])
})

test('every bot, no opt-in: a click hands the choice to the bot and opens no chat (focus stays where it is)', async () => {
  const c = cli()
  const o = boot({ bots: true }, c)
  await o.ready()
  const r = await o.call('orbit.decide.choose', { key: SAGE_KEY, qi: 0, label: 'Behind a flag' })
  assert.equal(r.mode, 'sent', JSON.stringify(r))
  assert.equal(c.sends().length, 1)
  assert.ok(!c.calls.some((x) => x.args[0] === 'bot' && x.args[1] === 'chats' && x.args[2] === 'open'), 'a choice must never open a chat')
  assert.ok(!o.hostCalls.some(([m]) => m.startsWith('terminal.') || m.startsWith('workspace.switch')))
})

test('an old decideSend list is ignored: an unlisted bot still gets the handoff', async () => {
  const c = cli()
  const o = boot({ bots: true, decideSend: ['bot-atlas'] }, c)
  await o.ready()
  const r = await o.call('orbit.decide.choose', { key: SAGE_KEY, qi: 0, label: 'Behind a flag' })
  assert.equal(r.mode, 'sent', JSON.stringify(r))
  assert.equal(c.sends().length, 1)
})

test('bad control: a worker that also opens the chat on a choice is caught', async () => {
  const act = await mutated('worker.ts', 'const ck = choiceKey(w.key, qi)', 'const b0 = botCache.items.find((x) => x.id === w.botId); if (b0?.chat && botCache.bin) await openBotChat({ bin: botCache.bin, chat: b0.chat, name: b0.name, exec: dp.botExec }); const ck = choiceKey(w.key, qi)')
  const c = cli()
  const o = boot({ bots: true }, c, { act })
  await o.ready()
  await o.call('orbit.decide.choose', { key: SAGE_KEY, qi: 0, label: 'Behind a flag' })
  assert.ok(c.calls.some((x) => x.args.join(' ') === 'bot chats open home-Sage --bot Sage --focus --json'), 'the mutant opens the chat, which the test above forbids')
})

test('the chat opens only on its own control (orbit.bot.open), never from a choice', async () => {
  const c = cli()
  const o = boot({ bots: true }, c)
  await o.ready()
  const r = await o.call('orbit.bot.open', { id: 'bot-sage' })
  assert.equal(r.ok, true)
  assert.ok(c.calls.some((x) => x.args.join(' ') === 'bot chats open home-Sage --bot Sage --focus --json'))
  assert.deepEqual(c.sends(), [])
})

test('a click: the item is read again, then one handoff goes to bot:<id> --item <n> with the body on stdin; it never types into a terminal', async () => {
  const c = cli()
  const o = boot({ bots: true }, c)
  await o.ready()
  const r = await o.call('orbit.decide.choose', { key: SAGE_KEY, qi: 0, label: 'Behind a flag' })
  assert.equal(r.mode, 'sent', JSON.stringify(r))
  const i = c.calls.findIndex((x) => x.args[2] === 'show')
  const j = c.calls.findIndex((x) => x.args[1] === 'send')
  assert.ok(i >= 0 && j > i, 'read again before the send')
  assert.deepEqual(c.calls[i].args, ['bot', 'item', 'show', '3', '--json'])
  assert.deepEqual(c.sends()[0].args, ['orchestration', 'send', '--from', 'orbit', '--to', 'bot:bot-sage', '--item', '3', '--type', 'handoff', '--subject', 'Orbit · choice · item 3', '--body-file', '-'])
  assert.match(c.sends()[0].input ?? '', /Choice: «Behind a flag»/)
  assert.ok(!o.hostCalls.some(([m]) => m.startsWith('terminal.')))
  const s = await o.call('orbit.snapshot', {})
  assert.equal(s.decide.items.find((w: any) => w.key === SAGE_KEY).sent['0'].label, 'Behind a flag')
})

test('a stale item is never sent: it no longer waits, so nothing goes out and the card says why', async () => {
  const c = cli({ show: () => sageItem({ status: 'in_progress' }) })
  const o = boot({ bots: true }, c)
  await o.ready()
  const r = await o.call('orbit.decide.choose', { key: SAGE_KEY, qi: 0, label: 'Behind a flag' })
  assert.equal(r.mode, 'stale')
  assert.match(r.message, /no longer waits on you: nothing was sent/)
  assert.deepEqual(c.sends(), [])
  const s = await o.call('orbit.snapshot', {})
  assert.match(s.decide.items.find((w: any) => w.key === SAGE_KEY).note, /nothing was sent/)
})

test('bad control: a worker that skips the read-again sends the stale item', async () => {
  const act = await mutated('worker.ts', 'const fresh = checkFresh(', 'const fresh = { ok: true, title: w.title, prompt: w.questions[qi]?.prompt ?? "" } ?? checkFresh(')
  const c = cli({ show: () => sageItem({ status: 'in_progress' }) })
  const o = boot({ bots: true }, c, { act })
  await o.ready()
  await o.call('orbit.decide.choose', { key: SAGE_KEY, qi: 0, label: 'Behind a flag' })
  assert.equal(c.sends().length, 1)
})

test('the same choice is sent once: a second click, two at once, and a restarted worker with the same storage send nothing more', async () => {
  const c = cli()
  const store = new Map<string, unknown>()
  const o = boot({ bots: true }, c, { store })
  await o.ready()
  const pick = { key: SAGE_KEY, qi: 0, label: 'Behind a flag' }
  const [a, b] = await Promise.all([o.call('orbit.decide.choose', pick), o.call('orbit.decide.choose', pick)])
  const again = await o.call('orbit.decide.choose', pick)
  assert.deepEqual([a.mode, b.mode], ['sent', 'sent']) // the second joins the send in flight
  assert.equal(again.mode, 'already')
  assert.equal(c.sends().length, 1)
  const o2 = boot({ bots: true }, c, { store })
  await o2.ready()
  assert.equal((await o2.call('orbit.decide.choose', pick)).mode, 'already')
  assert.equal((await o2.call('orbit.decide.choose', { ...pick, label: 'Straight to review' })).mode, 'already') // one answer per question
  assert.equal(c.sends().length, 1)
})

test('bad control: a worker that forgets the sent register sends the same choice twice', async () => {
  const act = await mutated('worker.ts', 'const done = decideSent.get(ck)', 'const done = undefined && decideSent.get(ck)')
  const c = cli()
  const o = boot({ bots: true }, c, { act })
  await o.ready()
  const pick = { key: SAGE_KEY, qi: 0, label: 'Behind a flag' }
  await o.call('orbit.decide.choose', pick)
  await o.call('orbit.decide.choose', pick)
  assert.equal(c.sends().length, 2)
})

test('a failed send is not remembered, so the card offers it again (control: a good send is)', async () => {
  const c = cli({ sendCode: 1 })
  const o = boot({ bots: true }, c)
  await o.ready()
  const r = await o.call('orbit.decide.choose', { key: SAGE_KEY, qi: 0, label: 'Behind a flag' })
  assert.equal(r.mode, 'failed')
  const s = await o.call('orbit.snapshot', {})
  assert.deepEqual(s.decide.items.find((w: any) => w.key === SAGE_KEY).sent, {})
})

test('status bar: "Orbit · 2 waiting" while two wait', async () => {
  const o = boot({ bots: true }, cli())
  await o.ready()
  const last = o.hostCalls.filter(([m]) => m === 'statusBar.update').pop()
  assert.deepEqual(last?.[1], { id: 'decide', text: 'Orbit · 2 waiting', tone: 'warning', tooltip: 'Waiting on you: Atlas: Garden guide pages; Sage: Lantern settings page' })
})

test('notifications: a wait that appears after the first look is told once, a minute later (control: the first look tells nothing)', async () => {
  let now = T0
  const c = cli()
  c.items.Sage = []
  const o = boot({ bots: true }, c, { now: () => now })
  await o.ready()
  const shown = () => o.hostCalls.filter(([m]) => m === 'notifications.show')
  assert.equal(shown().length, 0)
  c.items.Sage = [sageItem()]
  now += 1000
  await o.call('orbit.decide.poll')
  assert.equal(shown().length, 0)
  now += 61_000
  await o.call('orbit.decide.poll')
  assert.deepEqual(shown().map(([, p]) => p), [{ title: 'Orbit: something new waits on you', body: 'Sage: Ship behind a flag, or straight to review?' }])
  now += 61_000
  await o.call('orbit.decide.poll')
  assert.equal(shown().length, 1)
})

test('a source that stops answering is named in the snapshot (control: a working CLI names none)', async () => {
  assert.equal((await boot({ bots: true }, cli()).ready()).sources.down, null)
  const s = await boot({ bots: true }, cli({ listDown: true })).ready()
  assert.match(s.sources.down, /Orca CLI not answering since \d\d:\d\d/)
})

test('status bar: agents that wait count too, with bots off and no panel open (control: none waits, the bar says only Orbit)', async () => {
  const start = async (state: string) => {
    const o = boot({ bots: false }, cli(), { agents: [{ terminalId: 't1', title: 'Planner', agent: 'claude', state, stateStartedAt: T0, sessionId: 's1' }] })
    for (let i = 0; i < 600 && !o.hostCalls.some(([m]) => m === 'statusBar.update'); i++) await new Promise((r) => setTimeout(r, 50))
    return o.hostCalls.filter(([m]) => m === 'statusBar.update').pop()?.[1]
  }
  assert.deepEqual(await start('blocked'), { id: 'decide', text: 'Orbit · 1 waiting', tone: 'warning', tooltip: 'Waiting on you: Planner · Garden' })
  assert.equal((await start('working')).text, 'Orbit')
})

test('one count: a bot with an open item is one entry, and the status bar says the length of snapshot.needs', async () => {
  const c = cli()
  const o = boot({ bots: true, previewBots: { Sage: 'needs-you' } }, c)
  const s = await o.ready()
  assert.deepEqual(s.needs.map((n: any) => n.id), [`item:${ATLAS_KEY}`, `item:${SAGE_KEY}`])
  c.items.Sage = [] // control: with its item gone, the bot's own ask is the entry
  await o.call('orbit.decide.poll')
  const t = await o.call('orbit.snapshot', { full: true })
  assert.deepEqual(t.needs.map((n: any) => n.kind).sort(), ['bot', 'item'])
  assert.equal(o.hostCalls.filter(([m]) => m === 'statusBar.update').pop()?.[1].text, `Orbit · ${t.needs.length} waiting`)
})

// ---------------------------------------------------------------- a handed answer (2026-12-23)
const MIN = 60_000
const PICK = { key: SAGE_KEY, qi: 0, label: 'Behind a flag' }
/** Sage's one question is answered; `at(min)` reads the snapshot that many minutes later, after a bot poll. */
async function handedSky(o: { act?: Activate; store?: Map<string, unknown> } = {}) {
  let now = T0
  const c = cli()
  const store = o.store ?? new Map<string, unknown>()
  const b = boot({ bots: true }, c, { now: () => now, act: o.act, store })
  await b.ready()
  await b.call('orbit.decide.choose', PICK)
  const at = async (min: number) => {
    now = T0 + min * MIN
    await b.call('orbit.decide.poll')
    const s = await b.call('orbit.snapshot', {})
    return { ids: s.needs.map((n: any) => n.id), handed: s.decide.items.find((w: any) => w.key === SAGE_KEY)?.handed, bar: b.hostCalls.filter(([m]) => m === 'statusBar.update').pop()?.[1].text }
  }
  return { b, c, at, store }
}

test('a handed answer leaves the count at once, in the list and in the status bar; its row stays in the drawer', async () => {
  const { at } = await handedSky()
  assert.deepEqual(await at(0), { ids: [`item:${ATLAS_KEY}`], handed: { at: T0, late: false }, bar: 'Orbit · 1 waiting' })
})

test('planted failure: a handed answer that still counts is caught', async () => {
  const act = await mutated('needs.ts', 'items.filter((w) => !w.handed || w.handed.late)', 'items')
  const { at } = await handedSky({ act })
  assert.deepEqual((await at(0)).ids, [`item:${ATLAS_KEY}`, `item:${SAGE_KEY}`]) // what the test above forbids
})

test('an answer nobody took waits on the person again after 7 minutes, and says so', async () => {
  const { at } = await handedSky()
  assert.deepEqual((await at(6.9)).ids, [`item:${ATLAS_KEY}`])
  assert.deepEqual(await at(7), { ids: [`item:${ATLAS_KEY}`, `item:${SAGE_KEY}`], handed: { at: T0, late: true }, bar: 'Orbit · 2 waiting' })
})

test('planted failure: an answer nobody took that disappears without a word is caught', async () => {
  const act = await mutated('needs.ts', '|| w.handed.late)', ')')
  const { at } = await handedSky({ act })
  assert.deepEqual((await at(60)).ids, [`item:${ATLAS_KEY}`]) // an hour on, still nothing: what the test above forbids
})

test('an open panel hears of it by the next bot poll, with nothing else changed', async () => {
  const { b, at } = await handedSky()
  await at(1)
  await new Promise((r) => setTimeout(r, 400))
  const n = b.posts.length
  await at(2)
  await new Promise((r) => setTimeout(r, 2500))
  assert.equal(b.posts.length, n) // control: a poll that changes nothing posts nothing
  await at(7)
  for (let i = 0; i < 100 && b.posts.length === n; i++) await new Promise((r) => setTimeout(r, 50))
  assert.equal(b.posts.at(-1)?.needs.some((x: any) => x.id === `item:${SAGE_KEY}`), true)
})

test('it goes when the item moves on, and a new question on the item is a new wait', async () => {
  const { c, at } = await handedSky()
  c.items.Sage = [sageItem({ status: 'in_progress' })]
  assert.deepEqual(await at(1), { ids: [`item:${ATLAS_KEY}`], handed: undefined, bar: 'Orbit · 1 waiting' })
  c.items.Sage = [sageItem({ question: { ...sageItem().question, eventId: 'e13' } })]
  assert.deepEqual((await at(2)).ids, [`item:${ATLAS_KEY}`, 'item:bot-sage:u-sage-3:e13'])
})

test('a restart keeps what was handed, and when', async () => {
  const { store } = await handedSky()
  let now = T0 + 2 * MIN
  const o = boot({ bots: true }, cli(), { store, now: () => now })
  let s = await o.ready()
  assert.deepEqual(s.needs.map((n: any) => n.id), [`item:${ATLAS_KEY}`])
  assert.deepEqual(s.decide.items.find((w: any) => w.key === SAGE_KEY).handed, { at: T0, late: false })
  now = T0 + 8 * MIN
  s = await o.call('orbit.snapshot', {})
  assert.equal(s.needs.length, 2)
})

test('Answer in Orca opens the item itself, by its number, and sends nothing; where that link does not open, the chat that owns the item', async () => {
  const c = cli()
  const o = boot({ bots: true }, c)
  await o.ready()
  assert.equal((await o.call('orbit.bot.open', { id: 'bot-sage', key: SAGE_KEY })).ok, true)
  assert.deepEqual(c.opened, [process.platform === 'darwin' ? 'orca://bot/bot-sage?botItem=3' : 'chat-sage'])
  const d = cli({ linkCode: 1 })
  const p = boot({ bots: true }, d)
  await p.ready()
  assert.equal((await p.call('orbit.bot.open', { id: 'bot-sage', key: SAGE_KEY })).ok, true)
  assert.equal(d.opened.at(-1), 'chat-sage') // not the bot's home chat
  assert.deepEqual([...c.sends(), ...d.sends()], [])
  assert.equal((await p.call('orbit.bot.open', { id: 'bot-sage', key: 'gone' })).ok, false) // a stale row opens nothing
})
