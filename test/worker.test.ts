// Loads the real src/worker.ts and drives it with a stub of the Orca worker API and neutral fixtures. It exists because a worker that
// names something that is not declared (a removed constant, a renamed field) only fails when Orca runs that line, and then the panel is
// empty. Every handler the panel calls is invoked here, so an undeclared identifier on those paths fails this test.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { after, mock, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import activate, { deactivate } from '../src/worker.ts'
import type { WorkerDeps } from '../src/worker.ts'
import { stageSubagents } from './helpers/subagent-fixture.ts'

after(() => deactivate()) // the worker polls on a timer that would keep node alive

type Handler = (input: unknown) => Promise<any>
const HOME = '/home/dev'
const projects = [
  { id: 'hub', name: 'Hub', path: `${HOME}/work/control-room`, hidden: false },
  { id: 'shop', name: 'Shop', path: `${HOME}/work/shop`, hidden: false },
  { id: 'lab', name: 'run-d1', path: `${HOME}/experiments-2026-01-01/run-d1`, hidden: false },
  { id: 'old', name: 'Old', path: `${HOME}/work/old`, hidden: true }
]
const workspaces = [
  { id: 'w-hub', name: 'main', path: projects[0].path, projectId: 'hub', branch: 'main' },
  { id: 'w-shop', name: 'feature-x', path: `${HOME}/trees/shop/feature-x`, projectId: 'shop', branch: 'ABC-12_feature-x' },
  { id: 'w-lab', name: 'main', path: projects[2].path, projectId: 'lab', branch: 'main' }
]
const agentsBy: Record<string, any[]> = {
  'w-hub': [{ terminalId: 't-cap', title: 'Captain', agent: 'claude', state: 'working', stateStartedAt: Date.now(), sessionId: 's-cap' }],
  'w-shop': [{ terminalId: 't-1', title: 'Testing · ABC-12', agent: 'claude', state: 'blocked', stateStartedAt: Date.now(), sessionId: 's-1' }],
  'w-lab': [{ terminalId: 't-2', title: 'trial', agent: 'claude', state: 'working', stateStartedAt: Date.now(), sessionId: 's-2' }]
}

const NO_CLI: WorkerDeps = { claudeAccounts: async () => [], // never a real Claude settings file
  botBins: ['no-orca'], botExec: async () => ({ code: 'ENOENT', stdout: '' }) }
function boot(initialConfig: Record<string, unknown> = {}, extraAgents: Record<string, any[]> = {}, deps?: WorkerDeps, extraWorkspaces: any[] = []) {
  const store = new Map<string, unknown>([['config', initialConfig]])
  const handlers = new Map<string, Handler>()
  const posts: Array<[string, any]> = []
  const logs: string[] = []
  const fetched: string[] = [] // workspace ids agents.list was asked for
  const opened: string[] = [] // workspace ids workspace.open was asked for
  const orca: any = {
    log: (m: string) => void logs.push(m),
    storage: { get: async (k: string) => store.get(k) ?? null, set: async (k: string, v: unknown) => void store.set(k, v), delete: async (k: string) => void store.delete(k), keys: async () => [...store.keys()] },
    host: {
      call: async (m: string, p: any) => {
        if (m === 'project.list') return { projects }
        if (m === 'workspace.list') return { workspaces: [...workspaces, ...extraWorkspaces] }
        if (m === 'agents.list') fetched.push(p.workspaceId)
        if (m === 'agents.list') return { agents: [...(agentsBy[p.workspaceId] ?? []), ...(extraAgents[p.workspaceId] ?? [])] }
        if (m === 'terminal.focus') return { focused: true }
        if (m === 'workspace.open') return (opened.push(p.workspaceId), { opened: true })
        throw new Error(`unexpected host call ${m}`)
      }
    },
    events: { on() {} },
    panels: { handle: (n: string, h: Handler) => void handlers.set(n, h), post: (n: string, d: unknown) => void posts.push([n, d]) }
  }
  activate(orca, { ...NO_CLI, ...deps }) // no test reaches a real orca CLI: bots are on by default
  return { call: (n: string, i: unknown = {}) => (handlers.get(n) as Handler)(i), store, posts, handlers, logs, fetched, opened }
}

test('default config: nothing in the middle, every visible project is a planet (the Orca-hidden one is not)', async () => {
  const o = boot()
  const s = await o.call('orbit.snapshot', { full: true })
  assert.equal(s.sun.mode, 'none')
  assert.equal(s.sunAgent, null)
  assert.deepEqual(s.planets.map((p: any) => p.name).sort(), ['Hub', 'Shop', 'run-d1'])
  assert.equal(s.needs.length, 1) // the blocked agent in Shop
  assert.equal(s.projects.length, 3)
})

test('agent-title center with a project: the project is the sun, its agent lights it, scratch runs of the config orbit it', async () => {
  const o = boot({ center: 'Captain@control-room', centerLabel: 'Mission control', sunRoots: [{ prefix: `${HOME}/experiments-`, label: 'Lab' }] })
  const s = await o.call('orbit.snapshot', { full: true })
  assert.equal(s.sun.mode, 'agent')
  assert.equal(s.sun.label, 'Mission control')
  assert.equal(s.sunAgent.title, 'Captain')
  assert.deepEqual(s.planets.map((p: any) => p.name), ['Shop'])
  assert.deepEqual(s.inner.map((m: any) => m.name), ['Lab run d1']) // the run's agent is a moon of the sun; the sun agent itself is not a dot
})

test('config.set applies live: the new snapshot is posted at once, an unchecked project is gone and its agents do not count', async () => {
  const o = boot()
  const r = await o.call('orbit.config.set', { projectShown: { id: 'shop', shown: false } })
  assert.deepEqual(r.config, { hiddenProjects: ['shop'] })
  const last = o.posts.filter(([n]) => n === 'orbit.snapshot').pop()?.[1]
  assert.deepEqual(last.planets.map((p: any) => p.name).sort(), ['Hub', 'run-d1'])
  assert.equal(last.needs.length, 0)
  assert.equal(last.settings.center, 'none')
  assert.equal(o.store.get('config') && JSON.stringify(o.store.get('config')), '{"hiddenProjects":["shop"]}') // the file is the source of truth
})

test('unchecking the center project leaves the middle empty (no sun reading "offline")', async () => {
  const o = boot({ center: 'project:hub' })
  assert.equal((await o.call('orbit.snapshot', { full: true })).sun.mode, 'project')
  await o.call('orbit.config.set', { projectShown: { id: 'hub', shown: false } })
  const s = o.posts.filter(([n]) => n === 'orbit.snapshot').pop()?.[1]
  assert.equal(s.sun.mode, 'none')
  assert.equal(s.settings.centerHidden, true)
})

// The needs-you adapter left Orbit on 2026-12-19 for its own local plugin: Orbit never types into a terminal. An old stored config that
// still has its keys changes nothing, and the next settings change drops them. Control: the decide-now drawer's handler is still there.
test('no needs-you adapter: no answer handler, nothing about it in the snapshot, its old stored keys dropped on the next change', async () => {
  const old = { tray: true, answerTitle: 'Captain', queuePath: '/tmp/q.md', testTerminalId: 't-1', answerTerminalId: 't-2', submit: true }
  const o = boot(old)
  const s = await o.call('orbit.snapshot', { full: true })
  for (const k of ['decisions', 'answerTo']) assert.equal(k in s, false, k)
  for (const k of ['tray', 'answerTitle', 'queuePath']) assert.equal(k in s.settings, false, k)
  for (const h of ['orbit.answer', 'orbit.tray.set']) assert.equal(o.handlers.has(h), false, h)
  assert.equal(o.handlers.has('orbit.decide.choose'), true) // control
  assert.deepEqual((await o.call('orbit.config.set', { bots: false })).config, { bots: false })
})

test('center given by project name is shown to the gear list as the project id', async () => {
  const o = boot({ center: 'project:Hub' })
  const s = await o.call('orbit.snapshot', { full: true })
  assert.equal(s.settings.center, 'project:hub')
  assert.equal(s.sun.mode, 'project')
})

// A bot's chat folder, as Orca's workspace.list gives it (2026-12-12), with an agent live in it: a person prompted the bot's chat.
const botWs = { id: 'folder:b1', kind: 'folder', name: 'Daily notes', path: `${HOME}/.orca/bots/daily-notes`, project: null, projectId: null, branch: null, hostId: null }
const botAgents = { 'folder:b1': [{ terminalId: null, title: null, agent: 'claude', state: 'waiting', stateStartedAt: Date.now(), sessionId: 's-bot' }] }

test('a bot chat with a live agent is never a planet, bots on or off; its agents are fetched only with bots on (for the bot\'s state)', async () => {
  for (const cfg of [{}, { bots: true }, { bots: false }, { center: 'Captain@control-room' }, { center: 'Captain@control-room', bots: false }]) {
    const o = boot(cfg, botAgents, { botBins: ['fake-orca'], botExec: async () => ({ code: 0, stdout: '{"ok":true,"result":{"bots":[],"unreachable":[]}}', stderr: '' }) } as any, [botWs])
    const s = await o.call('orbit.snapshot', { full: true })
    const names = s.planets.map((p: any) => p.name)
    assert.ok(!names.includes('Daily notes'), `bot chat drawn as a planet with ${JSON.stringify(cfg)}: ${names}`)
    assert.ok(!s.planets.some((p: any) => String(p.id).includes('folder:b1')))
    assert.ok(!s.inner.some((m: any) => m.id === 'folder:b1'))
    assert.equal(s.needs.length, 1) // only the blocked agent in Shop: the bot chat's waiting agent belongs to a bot the CLI did not list
    assert.equal(o.fetched.includes('folder:b1'), (cfg as any).bots !== false, `fetched ${o.fetched} with ${JSON.stringify(cfg)}`)
    assert.ok(o.fetched.includes('w-shop'))
  }
})

test('control: the same live agent in a project-less folder that is not a bot folder is not a planet either, and in a project it is', async () => {
  const loose = { ...botWs, id: 'folder:n1', name: 'Notes', path: `${HOME}/scratch/notes` }
  const o = boot({}, { 'folder:n1': botAgents['folder:b1'] }, undefined, [loose])
  assert.ok(!(await o.call('orbit.snapshot', { full: true })).planets.some((p: any) => p.name === 'Notes'))
  const inShop = { ...botWs, id: 'w-shop-2', kind: 'worktree', path: `${HOME}/trees/shop/b`, projectId: 'shop' }
  const o2 = boot({}, { 'w-shop-2': botAgents['folder:b1'] }, undefined, [inShop])
  const s2 = await o2.call('orbit.snapshot', { full: true })
  assert.equal(s2.planets.find((p: any) => p.name === 'Shop').moons.length, 2)
  assert.equal(s2.needs.length, 2)
})

test('agents outside any project are not drawn but are counted: a header note, and a blocked one counts in needs (control: none, no note; a bot folder is not counted)', async () => {
  const loose = { ...botWs, id: 'folder:n1', name: 'Notes', path: `${HOME}/scratch/notes` }
  const o = boot({}, { 'folder:n1': botAgents['folder:b1'] }, undefined, [loose])
  const s = await o.call('orbit.snapshot', { full: true })
  assert.ok(!s.planets.some((p: any) => p.name === 'Notes')) // planets are projects only
  assert.deepEqual(s.notes, ['1 agent outside any project'])
  assert.equal(s.needs.length, 2) // the blocked agent in Shop and the waiting one outside any project
  const two = boot({}, { 'folder:n1': [...botAgents['folder:b1'], { terminalId: 't-x', title: 'x', agent: 'codex', state: 'working', stateStartedAt: Date.now(), sessionId: 's-x' }] }, undefined, [loose])
  assert.deepEqual((await two.call('orbit.snapshot', { full: true })).notes, ['2 agents outside any project'])
  const faded = boot({}, { 'folder:n1': [{ terminalId: 't-y', title: 'y', agent: 'claude', state: 'done', stateStartedAt: Date.now() - 60 * 60 * 1000, sessionId: 's-y' }] }, undefined, [loose])
  assert.deepEqual((await faded.call('orbit.snapshot', { full: true })).notes, []) // done long ago: faded, like a dot on a planet
  // control: no project-less workspace, no note; a bot's own folder is the bot ring's, never counted here
  assert.deepEqual((await boot().call('orbit.snapshot', { full: true })).notes, [])
  const bot = await boot({}, botAgents, undefined, [botWs]).call('orbit.snapshot', { full: true })
  assert.deepEqual(bot.notes, [])
  assert.equal(bot.needs.length, 1)
})

test('reload and the other handlers the panel calls run without throwing', async () => {
  const o = boot()
  assert.deepEqual(await o.call('orbit.reload'), { ok: true })
  assert.deepEqual(await o.call('orbit.config.get'), { config: {} })
  assert.equal((await o.call('orbit.motion.get')).motion, 'auto')
  assert.equal((await o.call('orbit.motion.set', { motion: 'reduced' })).motion, 'reduced')
  assert.deepEqual(await o.call('orbit.settings.set', { open: true }), { ok: true })
  assert.equal((await o.call('orbit.focus', { terminalId: 't-1' })).focused, true)
  assert.deepEqual((await o.call('orbit.hover.set', { hold: { name: 'Lead', x: 'rail', y: 300, junk: 1 } })).hold, { name: 'Lead', x: 'rail', y: 300 })
  const held = o.store.get('hover')
  assert.deepEqual(JSON.parse(JSON.stringify(held)), held) // Orca's storage refuses undefined fields; the stub would not
  assert.equal((await o.call('orbit.hover.get')).hold.name, 'Lead')
  assert.deepEqual(await o.call('orbit.hover.set', { hold: null }), { hold: null })
  assert.equal((await o.call('orbit.hover.get')).hold, null)
})

// A bot's chat worker has no terminal to focus; a click on its rail row shows its workspace, where its chat tab is (rail-reveal.test.ts).
test('orbit.reveal shows a workspace Orca lists, and refuses one it does not, without opening anything', async () => {
  const o = boot()
  assert.deepEqual(await o.call('orbit.reveal', { workspaceId: 'w-shop' }), { opened: true })
  assert.deepEqual(o.opened, ['w-shop'])
  const r = await o.call('orbit.reveal', { workspaceId: 'w-gone' })
  assert.equal(r.opened, false)
  assert.match(r.message, /no longer/i)
  assert.equal((await o.call('orbit.reveal', {})).opened, false)
  assert.deepEqual(o.opened, ['w-shop'])
})

// ---- Orca bots: a fake CLI runner stands in for `orca`; no test here ever runs the real one.
type Call = [string, string[]]
const NOW_BOT = Date.now()
const botList = JSON.stringify({ ok: true, result: { bots: [
  { id: 'b1', name: 'Mail Watch', agent: 'claude', paused: false, specialty: 'Watches the mail.', chats: { count: 12, home: true } },
  { id: 'b2', name: 'Notes', agent: 'codex', paused: true, specialty: 'Takes notes.', chats: { count: 1, home: true } }
], unreachable: [] } })
const chatsFor = (name: string) => JSON.stringify({ ok: true, result: { bot: name, chats: [{ id: `home-${name === 'Notes' ? 2 : 1}`, title: 'Home', lastActivityAt: NOW_BOT - 5000, home: true, closed: false }] } })
function fakeCli(over: Partial<Record<'list' | 'chats' | 'open' | 'items' | 'workers', string>> = {}, code: string | number = 0) {
  const calls: Call[] = []
  const exec = async (file: string, args: string[]) => {
    calls.push([file, args])
    if (code !== 0) return { code, stdout: '' }
    if (args[1] === 'list') return { code: 0, stdout: over.list ?? botList }
    if (args[2] === 'open') return { code: 0, stdout: over.open ?? JSON.stringify({ ok: true, result: {} }) }
    if (args[1] === 'item') return { code: 0, stdout: over.items ?? JSON.stringify({ ok: true, result: { items: [] } }) }
    if (args[0] === 'orchestration') return { code: 0, stdout: over.workers ?? JSON.stringify({ ok: true, result: { workers: [] } }) }
    return { code: 0, stdout: over.chats ?? chatsFor(args[3]) }
  }
  return { calls, deps: { botExec: exec, botBins: ['fake-orca'] } as WorkerDeps }
}
const waitFor = async (fn: () => boolean, ms = 30_000) => { // it returns as soon as fn holds; 3 s ran out on a busy Mac
  const end = Date.now() + ms
  while (!fn() && Date.now() < end) await new Promise((r) => setTimeout(r, 25))
  assert.equal(fn(), true, 'condition not reached in time')
}

test('bots are on by default: an unset setting runs the CLI and draws the bots; only a stored false turns them off (bad control: the old default ran nothing)', async () => {
  const cli = fakeCli()
  const on = boot({}, {}, cli.deps)
  await on.call('orbit.bots.get')
  const s = await on.call('orbit.snapshot', { full: true })
  assert.deepEqual([s.bots.length, s.settings.bots], [2, true])
  assert.match(s.settings.botsNote, /2 shown/)
  assert.ok(cli.calls.length >= 1)
  const kept = fakeCli() // a stored true from before the flip still means on
  await boot({ bots: true }, {}, kept.deps).call('orbit.bots.get')
  assert.ok(kept.calls.length >= 1)
  const offCli = fakeCli()
  const off = boot({ bots: false }, {}, offCli.deps)
  const s2 = await off.call('orbit.snapshot', { full: true })
  await off.call('orbit.bots.get')
  assert.deepEqual([s2.bots, s2.settings.bots, s2.settings.botsNote], [[], false, ''])
  assert.deepEqual(await off.call('orbit.bot.open', { id: 'b1' }), { ok: false, message: 'Bots are off in the settings.' })
  assert.equal(offCli.calls.length, 0)
})

test('switching bots off saves false, and switching them back on clears the key (default on)', async () => {
  const o = boot({}, {}, fakeCli().deps)
  await o.call('orbit.config.set', { bots: false })
  assert.deepEqual(o.store.get('config'), { bots: false })
  await o.call('orbit.config.set', { bots: true })
  assert.deepEqual(o.store.get('config'), {})
})

// Orbit is public: with bots on by default, a person with no orca CLI, or one too old to know `bot list`, must get a quiet sky.
const OLD_CLI = JSON.stringify({ id: 'local', ok: false, error: { code: 'invalid_argument', message: 'Unknown command: bot list', data: { suggestions: [], nextSteps: [] } } })
const quietCli = (kind: 'missing' | 'old') => {
  const calls: string[][] = []
  const exec = async (_f: string, args: string[]) => (calls.push(args), kind === 'missing' ? { code: 'ENOENT', stdout: '' } : { code: 1, stdout: OLD_CLI })
  return { calls, deps: { botBins: ['fake-orca'], botExec: exec } as WorkerDeps }
}
test('no orca CLI, or one with no `bot list`: no "not answering", no error note, no log per poll, and the poll backs off to every 10 minutes (control: a CLI that fails still says so)', async () => {
  for (const kind of ['missing', 'old'] as const) {
    let now = Date.parse('2026-12-19T10:00:00Z')
    const cli = quietCli(kind)
    const o = boot({}, {}, { ...cli.deps, now: () => now })
    await o.call('orbit.bots.get')
    const s = await o.call('orbit.snapshot', { full: true })
    assert.equal(s.sources.down, null, kind) // bad control: the old poll set "Orca CLI not answering since" for a missing CLI
    assert.deepEqual(s.bots, [], kind)
    assert.equal(s.settings.bots, true, kind)
    assert.equal(s.settings.botsNote, 'No Orca bots on this computer.', kind)
    assert.doesNotMatch(s.settings.botsNote, /not found|failed|refused|Not shown/, kind)
    const asked = cli.calls.length
    for (let i = 0; i < 9; i++) {
      now += 60_000
      await o.call('orbit.decide.poll')
    }
    assert.equal(cli.calls.length, asked, `${kind}: no CLI run inside the 10 minutes`)
    now += 61_000
    await o.call('orbit.decide.poll')
    assert.ok(cli.calls.length > asked, `${kind}: asked again after 10 minutes`)
    assert.ok(o.logs.filter((l) => l.startsWith('bots')).length <= 1, kind)
    // switching bots off and on asks again at once (the person may just have installed Orca's CLI)
    const before = cli.calls.length
    await o.call('orbit.config.set', { bots: false })
    await o.call('orbit.config.set', { bots: true })
    await o.call('orbit.decide.poll')
    assert.ok(cli.calls.length > before, `${kind}: a settings switch retries`)
  }
  // control: a CLI that is there and fails is still named, and is asked again on the next poll
  const failing = fakeCli({}, 1)
  let now = Date.parse('2026-12-19T10:00:00Z')
  const o = boot({}, {}, { ...failing.deps, now: () => now })
  await o.call('orbit.bots.get')
  assert.match((await o.call('orbit.snapshot', { full: true })).sources.down, /Orca CLI not answering since/)
  const n = failing.calls.length
  now += 60_000
  await o.call('orbit.decide.poll')
  assert.ok(failing.calls.length > n)
})

test('the snapshot never waits for the CLI: it returns with no bots while the CLI is still running, then a new one is posted with them', async () => {
  let release: () => void = () => {}
  const gate = new Promise<void>((r) => (release = r))
  const inner = fakeCli()
  const deps: WorkerDeps = { botBins: ['fake-orca'], botExec: async (f, a) => { await gate; return inner.deps.botExec!(f, a) } }
  const o = boot({ bots: true }, {}, deps)
  const s = await o.call('orbit.snapshot', { full: true }) // resolves although the CLI is held
  assert.deepEqual(s.bots, [])
  release()
  await waitFor(() => o.posts.some(([n, d]) => n === 'orbit.snapshot' && d.bots.length === 2))
  const posted = o.posts.filter(([n]) => n === 'orbit.snapshot').pop()?.[1]
  assert.deepEqual(posted.bots.map((b: any) => [b.name, b.kind, b.state]), [['Mail Watch', 'station', 'idle'], ['Notes', 'satellite', 'paused']]) // no bot folder listed: idle
  assert.equal(posted.settings.bots, true)
  assert.match(posted.settings.botsNote, /2 shown/)
})

test('CLI failing or bad output: no bots, a reason in the settings note, the panel snapshot still builds', async () => {
  for (const [label, cli, want] of [
    ['exit 1', fakeCli({}, 1), /failed \(1\)/],
    ['timeout', fakeCli({}, 'timeout'), /failed \(timeout\)/],
    ['bad json', fakeCli({ list: 'garbage' }), /did not print JSON/]
  ] as const) {
    const o = boot({ bots: true }, {}, cli.deps)
    await o.call('orbit.snapshot', { full: true })
    const got = await o.call('orbit.bots.get')
    assert.deepEqual(got.items, [], label)
    assert.match(got.note, want, label)
    const s = await o.call('orbit.snapshot', { full: true })
    assert.deepEqual(s.bots, [], label)
    assert.equal(s.planets.length, 3, label) // the rest of the sky is untouched
    assert.equal(o.logs.filter((l) => l.startsWith('bots:')).length, 1, label) // the reason is logged once, not per read
  }
  // control: the same setup with a working CLI has bots
  assert.equal((await boot({ bots: true }, {}, fakeCli().deps).call('orbit.bots.get')).items.length, 2)
})

test('two polls never overlap: a second ask while the CLI is still running joins the first (control: after it finishes, a new ask runs it again)', async () => {
  let release: () => void = () => {}
  let hold: Promise<void> = new Promise<void>((r) => (release = r))
  const inner = fakeCli()
  let asked = 0 // `bot list` asks, counted before the hold so a poll waiting on the CLI shows
  const listCalls = () => asked
  const o = boot({ bots: true }, {}, { botBins: ['fake-orca'], botExec: async (f, a) => { if (a[1] === 'list') asked++; await hold; return inner.deps.botExec!(f, a) } })
  const first = o.call('orbit.bots.get') // starts a poll that waits on the held CLI
  await waitFor(() => asked === 1) // the CLI has been asked, and not answered
  await o.call('orbit.reload') // forgets that a poll started, so the next snapshot starts another
  await o.call('orbit.snapshot', { full: true })
  release()
  await first
  assert.equal(listCalls(), 1)
  hold = Promise.resolve()
  await o.call('orbit.reload')
  await o.call('orbit.bots.get')
  assert.equal(listCalls(), 2)
})

test('the 45 s timer: with bots switched off a tick runs no CLI; with bots on each tick asks again (control)', async () => {
  deactivate() // clear the earlier tests' real intervals first: a mocked clearInterval could not stop them and they would keep node alive
  mock.timers.enable({ apis: ['setInterval'] })
  try {
    const offCli = fakeCli()
    boot({ bots: false }, {}, offCli.deps)
    mock.timers.tick(45_000)
    mock.timers.tick(45_000)
    await new Promise((r) => setTimeout(r, 100))
    assert.equal(offCli.calls.length, 0)
    const onCli = fakeCli()
    const listCalls = () => onCli.calls.filter((c) => c[1][1] === 'list').length
    boot({ bots: true }, {}, onCli.deps)
    mock.timers.tick(29_000) // the floor is 30 s: nothing runs before it
    await new Promise((r) => setTimeout(r, 100))
    assert.equal(listCalls(), 0)
    mock.timers.tick(16_000) // 45 s in
    await waitFor(() => listCalls() === 1)
    mock.timers.tick(45_000)
    await waitFor(() => listCalls() === 2)
  } finally {
    mock.timers.reset()
  }
})

test('a click opens the chat the last read found, with the exact CLI arguments; an unknown id runs nothing', async () => {
  const cli = fakeCli()
  const o = boot({ bots: true }, {}, cli.deps)
  await o.call('orbit.bots.get')
  const before = cli.calls.length
  assert.deepEqual(await o.call('orbit.bot.open', { id: 'nope' }), { ok: false, message: 'That bot is no longer in the list.' })
  assert.equal(cli.calls.length, before)
  const r = await o.call('orbit.bot.open', { id: 'b1' })
  assert.deepEqual(r, { ok: true, message: 'Opened its chat.' })
  assert.deepEqual(cli.calls[cli.calls.length - 1], ['fake-orca', ['bot', 'chats', 'open', 'home-1', '--bot', 'Mail Watch', '--focus', '--json']])
})

test('switching bots off clears them at once and stops the CLI being asked', async () => {
  const cli = fakeCli()
  const o = boot({ bots: true }, {}, cli.deps)
  await o.call('orbit.bots.get')
  await o.call('orbit.config.set', { bots: false })
  const last = o.posts.filter(([n]) => n === 'orbit.snapshot').pop()?.[1]
  assert.deepEqual([last.bots, last.settings.bots], [[], false])
  const n = cli.calls.length
  assert.deepEqual((await o.call('orbit.bots.get')).items, [])
  assert.equal(cli.calls.length, n)
  assert.equal(JSON.stringify(o.store.get('config')), '{"bots":false}') // on is the default: off is the one stored value
})

// Static check of the same thing for every path, run when a TypeScript compiler is already on this machine (no download).
// tsconfig.json extends .orca/types/tsconfig.json, which git ignores, so a fresh clone or worktree has none: write it first with the
// `orca` CLI, as `orca plugin dev load` would. Without that CLI the check is skipped, never failed for a missing setup step.
test('tsc --noEmit on src is clean (skipped when no tsc is installed)', (t) => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  if (!existsSync(join(root, '.orca', 'types', 'tsconfig.json'))) {
    const types = spawnSync('orca', ['plugin', 'types', root], { encoding: 'utf8', cwd: root, timeout: 45_000 })
    if (types.error || types.status !== 0) return t.skip(`no .orca/types and \`orca plugin types .\` could not write them: ${types.error?.message ?? String(types.stderr).trim()}`)
  }
  const r = spawnSync('npx', ['--no-install', '-p', 'typescript', 'tsc', '-p', root, '--noEmit'], { encoding: 'utf8', cwd: root, timeout: 45_000 })
  if (r.error || (r.status !== 0 && /not found|could not determine|ENOTCACHED|npx canceled|ERR_/i.test(String(r.stderr) + String(r.stdout)))) return t.skip('no TypeScript compiler available offline (or it took over 45 s)')
  assert.equal(r.status, 0, String(r.stdout) + String(r.stderr))
})

test('dusk travels in the snapshot settings: on by default, false once switched off, posted live', async () => {
  const o = boot()
  assert.equal((await o.call('orbit.snapshot', { full: true })).settings.dusk, true)
  await o.call('orbit.config.set', { dusk: false })
  assert.equal(o.posts.filter(([n]) => n === 'orbit.snapshot').pop()?.[1].settings.dusk, false)
})

test('view settings travel in the snapshot: the view angle (default 0) and the extra scenery (default on), applied at once', async () => {
  const o = boot()
  const s = await o.call('orbit.snapshot', { full: true })
  assert.deepEqual([s.settings.tilt, s.settings.scenery], [0, true])
  await o.call('orbit.config.set', { tilt: 40, scenery: false })
  assert.deepEqual(o.store.get('config'), { tilt: 40, scenery: false })
  const posted = o.posts.filter(([n]) => n === 'orbit.snapshot').pop()?.[1]
  assert.deepEqual([posted.settings.tilt, posted.settings.scenery], [40, false]) // posted live, no reload
  await o.call('orbit.config.set', { tilt: 500 })
  assert.equal((await o.call('orbit.snapshot', { full: true })).settings.tilt, 65)
  await o.call('orbit.config.set', { tilt: 0, scenery: true })
  assert.deepEqual(o.store.get('config'), {}) // both back to their defaults: nothing stored
  assert.equal(s.settings.labelSize, 'default') // the Label size: absent = default
  await o.call('orbit.config.set', { labelSize: 'large' })
  assert.equal(o.posts.filter(([n]) => n === 'orbit.snapshot').pop()?.[1].settings.labelSize, 'large')
  await o.call('orbit.config.set', { labelSize: 'default' })
  assert.deepEqual(o.store.get('config'), {})
})

// The bot's state comes from Orca, read off the bot's own folder workspace (bots.ts liveOf): its agents and its workspace status.
// The join is the workspace's name to the bot's name; the folder name is not used (a bot named Scout may live in scout-2).
const mailWs = (o: Record<string, unknown> = {}) => ({ id: 'folder:mw', kind: 'folder', name: 'Mail Watch', path: `${HOME}/.orca/bots/mail-watch-2`, project: null, projectId: null, branch: null, hostId: null, ...o })
async function botsWith(ws: any[], agents: Record<string, any[]>) {
  const o = boot({ bots: true }, agents, fakeCli().deps, ws)
  await o.call('orbit.bots.get') // the CLI poll has run
  return o.call('orbit.snapshot', { full: true })
}

test('a bot whose folder has a working agent is working, with the time it started (control: no folder listed is idle)', async () => {
  const at = Date.now() - 4 * 60_000
  const s = await botsWith([mailWs()], { 'folder:mw': [{ terminalId: null, title: 'Mail Watch', agent: 'claude', state: 'working', stateStartedAt: at, sessionId: 'x' }] })
  const mw = s.bots.find((b: any) => b.name === 'Mail Watch')
  assert.deepEqual([mw.state, mw.since], ['working', at])
  const none = (await botsWith([], {})).bots.find((b: any) => b.name === 'Mail Watch')
  assert.deepEqual([none.state, none.since], ['idle', null])
})

test('a bot waiting on a person is needs-you and counts in needs (control: the same agent done is idle and counts nothing)', async () => {
  const waiting = await botsWith([mailWs()], { 'folder:mw': [{ terminalId: null, title: null, agent: 'claude', state: 'waiting', stateStartedAt: 1, sessionId: 'x' }] })
  assert.equal(waiting.bots.find((b: any) => b.name === 'Mail Watch').state, 'needs-you')
  assert.equal(waiting.needs.length, 2) // Shop's blocked agent and the bot
  // snapshot.needs is the one answer (src/needs.ts): what, why and since, so no reader works it out again
  const mw = waiting.bots.find((b: any) => b.name === 'Mail Watch')
  assert.deepEqual(waiting.needs.map((n: any) => [n.kind, n.reason]), [['bot', 'waiting'], ['agent', 'blocked']])
  assert.deepEqual(waiting.needs[0], { id: `bot:${mw.id}`, kind: 'bot', label: 'Mail Watch', since: 1, reason: 'waiting', workspaceId: null, botId: mw.id })
  const shop = waiting.planets.find((p: any) => p.name === 'Shop').moons[0].agents.find((a: any) => a.state === 'blocked')
  assert.deepEqual(waiting.needs[1], { id: shop.key, kind: 'agent', label: `${shop.title || shop.task || shop.agent} · Shop`, since: shop.since, reason: 'blocked', workspaceId: shop.workspaceId, botId: null, terminalId: shop.terminalId })
  const done = await botsWith([mailWs()], { 'folder:mw': [{ terminalId: null, title: null, agent: 'claude', state: 'done', stateStartedAt: 1, sessionId: 'x' }] })
  assert.equal(done.bots.find((b: any) => b.name === 'Mail Watch').state, 'idle')
  assert.equal(done.needs.length, 1)
})

test('the join is by workspace name, not folder: a bot folder named for another bot does not light this one, nor does a non-bot folder', async () => {
  const work = { 'folder:mw': [{ terminalId: null, title: null, agent: 'claude', state: 'working', stateStartedAt: 1, sessionId: 'x' }] }
  const other = await botsWith([mailWs({ name: 'Someone Else', path: `${HOME}/.orca/bots/mail-watch` })], work) // folder slug matches, name does not
  assert.equal(other.bots.find((b: any) => b.name === 'Mail Watch').state, 'idle')
  const loose = await botsWith([mailWs({ path: `${HOME}/scratch/mail-watch` })], work) // the name matches, but it is not a bot folder
  assert.equal(loose.bots.find((b: any) => b.name === 'Mail Watch').state, 'idle')
})

test('a paused bot stays paused even with a working agent in its folder', async () => {
  const s = await botsWith([mailWs({ id: 'folder:n', name: 'Notes', path: `${HOME}/.orca/bots/notes` })], { 'folder:n': [{ terminalId: null, title: null, agent: 'claude', state: 'working', stateStartedAt: 1, sessionId: 'x' }] })
  assert.equal(s.bots.find((b: any) => b.name === 'Notes').state, 'paused')
})

test('an open panel keeps up with a bot with no status event: the bot-state timer re-reads its folder (control: without the timer it stays stale)', async () => {
  const agents: Record<string, any[]> = { 'folder:mw': [{ terminalId: null, title: null, agent: 'claude', state: 'done', stateStartedAt: 1, sessionId: 'x' }] }
  const run = async (botStateMs: number) => {
    agents['folder:mw'] = [{ terminalId: null, title: null, agent: 'claude', state: 'done', stateStartedAt: 1, sessionId: 'x' }]
    const o = boot({ bots: true }, agents, { ...fakeCli().deps, botStateMs }, [mailWs()])
    await o.call('orbit.bots.get')
    const s0 = await o.call('orbit.snapshot', { full: true })
    assert.equal(s0.bots.find((b: any) => b.name === 'Mail Watch').state, 'idle')
    agents['folder:mw'] = [{ terminalId: null, title: null, agent: 'claude', state: 'working', stateStartedAt: 2, sessionId: 'x' }] // a new turn; the stub never fires agent.status.changed
    const seen = () => o.posts.some(([n, d]) => n === 'orbit.snapshot' && d.bots.find((b: any) => b.name === 'Mail Watch')?.state === 'working')
    const end = Date.now() + 800
    while (!seen() && Date.now() < end) await new Promise((r) => setTimeout(r, 25))
    return seen()
  }
  assert.equal(await run(50), true)
  assert.equal(await run(60 * 60 * 1000), false)
})

// ---- A question the person has answered stops being red at the next state tick, not at the next 45 s poll.
const readFx = (n: string): string => readFileSync(new URL(`./fixtures/chats/${n}.json`, import.meta.url), 'utf8')
test('an answered question clears at the bot-state tick, with no new poll (control: a tick that finds the question still open keeps it red; no tick keeps it red too)', async () => {
  const run = async (botStateMs: number, answerIt: boolean) => {
    let chat = readFx('reporter-asked') // the person has not answered yet
    const inner = fakeCli()
    let reads = 0
    const deps: WorkerDeps = { botBins: ['fake-orca'], botStateMs, botPollMs: 60 * 60 * 1000, botExec: async (f, a) => (a[0] === 'agent' ? (reads++, { code: 0, stdout: chat }) : inner.deps.botExec!(f, a)) }
    const o = boot({ bots: true }, {}, deps, [mailWs()])
    await o.call('orbit.bots.get')
    const s0 = await o.call('orbit.snapshot', { full: true })
    assert.equal(s0.bots.find((b: any) => b.name === 'Mail Watch').state, 'needs-you') // the poll read the open question
    if (answerIt) chat = readFx('reporter-answered') // the person answers; no poll runs, and Orca's live state never showed the turn working
    const calm = () => o.posts.some(([n, d]) => n === 'orbit.snapshot' && d.bots.find((b: any) => b.name === 'Mail Watch')?.state === 'idle')
    const end = Date.now() + 800
    while (!calm() && Date.now() < end) await new Promise((r) => setTimeout(r, 25))
    return { calm: calm(), reads }
  }
  const answered = await run(50, true)
  assert.equal(answered.calm, true)
  const open = await run(50, false)
  assert.equal(open.calm, false) // still asking: still red
  assert.ok(open.reads > 1, 'the tick did re-read the chat (so the control is not just a tick that never ran)')
  assert.equal((await run(60 * 60 * 1000, true)).calm, false) // without the tick it stays red (this is the bug)
})

// ---- Opening the bot's chat clears its chat-question red: Orca's workspace.list status.unread through the real worker.
test('a chat question is red while unread, calm once Orca says it is read, red again on the next unread (control: no status is not read; a blocked agent stays red when read)', async () => {
  const ws = mailWs({ status: { state: 'inactive', unread: true, terminalCount: 0, lastActivityAt: 1 } })
  const inner = fakeCli()
  const deps: WorkerDeps = { botBins: ['fake-orca'], botStateMs: 60 * 60 * 1000, botPollMs: 60 * 60 * 1000, botExec: async (f, a) => (a[0] === 'agent' ? { code: 0, stdout: readFx('reporter-asked') } : inner.deps.botExec!(f, a)) }
  const agents: Record<string, any[]> = {}
  const o = boot({ bots: true }, agents, deps, [ws])
  await o.call('orbit.bots.get') // the poll reads the open question
  const state = async () => (await o.call('orbit.snapshot', { full: true })).bots.find((b: any) => b.name === 'Mail Watch').state
  assert.equal(await state(), 'needs-you') // asked, unread
  ws.status.unread = false // the person opens the chat
  assert.equal(await state(), 'idle') // asked, read
  ws.status.unread = true // the bot's next turn ends on a question and Orca marks it unread again
  assert.equal(await state(), 'needs-you')
  delete (ws as any).status // control: Orca gives no status, so nothing says it was read
  assert.equal(await state(), 'needs-you')
  ws.status = { state: 'inactive', unread: false, terminalCount: 0, lastActivityAt: 1 }
  agents['folder:mw'] = [{ terminalId: null, title: null, agent: 'claude', state: 'waiting', stateStartedAt: 1, sessionId: 'x' }]
  assert.equal(await state(), 'needs-you') // control: read, but Orca's own waiting state is not silenced
})

test('the recheck only ever clears: a chat that now asks something new does not turn a calm bot red between polls', async () => {
  let chat = readFx('reporter-answered')
  const inner = fakeCli()
  const deps: WorkerDeps = { botBins: ['fake-orca'], botStateMs: 50, botPollMs: 60 * 60 * 1000, botExec: async (f, a) => (a[0] === 'agent' ? { code: 0, stdout: chat } : inner.deps.botExec!(f, a)) }
  const o = boot({ bots: true }, {}, deps, [mailWs()])
  await o.call('orbit.bots.get')
  chat = readFx('reporter-asked')
  await new Promise((r) => setTimeout(r, 300))
  const s = await o.call('orbit.snapshot', { full: true })
  assert.equal(s.bots.find((b: any) => b.name === 'Mail Watch').state, 'idle')
})

// ---- Subagents inside a session (src/subagents.ts). The staged fixture session holds 2 running subagents, 1 just finished, and 2
// that must not be drawn (crashed long ago, finished long ago). Orca's sessionId names the transcript; deps.findTranscript points there.
// Staged when the first test needs it, not when the file loads: a subagent that finished 20 s ago is gone 90 s after it finished, and on a busy
// Mac the tests above can take longer than that.
let staged: ReturnType<typeof stageSubagents> | undefined
const subFixture = () => (staged ??= stageSubagents(Date.now()))
after(() => staged?.cleanup())
const toFixture = (ids: string[]) => async (id: string) => (ids.includes(id) ? subFixture().transcript : null)
const allAgents = (s: any) => [s.sunAgent, ...s.inner.flatMap((m: any) => m.agents), ...s.planets.flatMap((p: any) => p.moons.flatMap((m: any) => m.agents))].filter(Boolean)
const subRows = (subs: any[]) => subs.map((x: any) => [x.label, x.state])
const FIXTURE_ROWS = [['ABC-12 council: ux-expert', 'working'], ['ABC-12 council: apex-expert', 'working'], ['ABC-12 adversarial challenge', 'finished']]

test('subagents: the agent whose session started them carries them (2 working, 1 finished); another agent carries none', async () => {
  const o = boot({}, {}, { findTranscript: toFixture(['s-1']) })
  const s = await o.call('orbit.snapshot', { full: true })
  const by = new Map(allAgents(s).map((a: any) => [a.sessionId, a]))
  assert.deepEqual(subRows((by.get('s-1') as any).subs), FIXTURE_ROWS)
  assert.deepEqual((by.get('s-2') as any).subs, [])
})

test('subagents: a parent done past the fade stays drawn while a subagent works (control: with none it fades out as before)', async () => {
  const old = Date.now() - 60 * 60 * 1000
  const parent = { 'w-lab': [{ terminalId: 't-9', title: 'council', agent: 'claude', state: 'done', stateStartedAt: old, sessionId: 's-old' }] }
  const kept = await boot({}, parent, { findTranscript: toFixture(['s-old']) }).call('orbit.snapshot', { full: true })
  assert.ok(allAgents(kept).some((a: any) => a.sessionId === 's-old' && a.subs.length === 3))
  const gone = await boot({}, parent, { findTranscript: toFixture([]) }).call('orbit.snapshot', { full: true })
  assert.ok(!allAgents(gone).some((a: any) => a.sessionId === 's-old'))
})

test('subagents: a bot carries its chat sessions\' subagents and the workers its open items link, working first', async () => {
  const items = JSON.stringify({ ok: true, result: { items: [{ number: 3, links: [{ kind: 'dispatch', ref: 'ctx_w1', title: 'apply the writes', startedAt: Date.now() - 1000, settledAt: null, state: 'running' }] }] } })
  const cli = fakeCli({ items, workers: JSON.stringify({ ok: true, result: { workers: [{ dispatchId: 'ctx_w1', liveness: 'live' }] } }) })
  const only = cli.deps.botExec!
  cli.deps.botExec = (f, a) => (a[1] === 'item' && a[4] !== 'Mail Watch' ? Promise.resolve({ code: 0, stdout: '{"ok":true,"result":{"items":[]}}' }) : only(f, a)) // only Mail Watch has an item
  const ws = { id: 'folder:mw', kind: 'folder', name: 'Mail Watch', path: `${HOME}/.orca/bots/mail-watch-2`, project: null, projectId: null, branch: null, hostId: null }
  const o = boot({ bots: true }, { 'folder:mw': [{ terminalId: null, title: null, agent: 'claude', state: 'done', stateStartedAt: Date.now() - 5000, sessionId: 's-mw' }] }, { ...cli.deps, findTranscript: toFixture(['s-mw']) }, [ws])
  await o.call('orbit.bots.get')
  const s = await o.call('orbit.snapshot', { full: true })
  const mw = s.bots.find((b: any) => b.name === 'Mail Watch')
  const key = (r: any[]) => r.join('|')
  assert.deepEqual(subRows(mw.subs).map(key).sort(), [['apply the writes', 'working'], ...FIXTURE_ROWS].map(key).sort())
  assert.deepEqual(mw.subs.map((x: any) => x.state), ['working', 'working', 'working', 'finished']) // working first, then by start
  assert.deepEqual(mw.subs.map((x: any) => x.kind).sort(), ['subagent', 'subagent', 'subagent', 'worker'])
  assert.ok(cli.calls.some(([, a]) => JSON.stringify(a) === JSON.stringify(['bot', 'item', 'list', '--bot', 'Mail Watch', '--json'])))
  assert.deepEqual(s.bots.find((b: any) => b.name === 'Notes').subs, []) // control: the other bot has no session and no workers
})

test('subagents: one that starts with no Orca event is posted by the subs timer (control: before it starts it is not there)', async () => {
  const st = stageSubagents(Date.now())
  try {
    const o = boot({}, {}, { findTranscript: async (id) => (id === 's-cap' ? st.transcript : null), subsMs: 40 })
    const s = await o.call('orbit.snapshot', { full: true })
    const cap = (snap: any) => allAgents(snap).find((a: any) => a.sessionId === 's-cap')
    assert.equal(cap(s).subs.length, 3)
    const { writeFileSync } = await import('node:fs')
    const dir = st.transcript.replace(/\.jsonl$/, '') + '/subagents'
    writeFileSync(`${dir}/agent-a06.jsonl`, '{}\n')
    writeFileSync(`${dir}/agent-a06.meta.json`, JSON.stringify({ agentType: 'Explore', description: 'late joiner' }))
    await waitFor(() => o.posts.some(([n, d]) => n === 'orbit.snapshot' && cap(d)?.subs.some((x: any) => x.label === 'late joiner' && x.state === 'working')))
  } finally {
    st.cleanup()
  }
})

test('previewSubagents (dev): n working and one finished fake subagent on the first agent and the named bot, only while set', async () => {
  const o = boot({ previewSubagents: { n: 2, bot: '' } })
  const s = await o.call('orbit.snapshot', { full: true })
  const withSubs = allAgents(s).filter((a: any) => a.subs.length)
  assert.equal(withSubs.length, 1)
  assert.deepEqual(withSubs[0].subs.map((x: any) => x.state), ['working', 'working', 'finished'])
  await o.call('orbit.config.set', { previewSubagents: 0 })
  assert.equal(allAgents(await o.call('orbit.snapshot', { full: true })).filter((a: any) => a.subs.length).length, 0)
})

// ---- Astronauts (bot-forward layout): a bot's live worker is joined, through worker-list's workspace, to the project its worktree is in.
const astroItems = JSON.stringify({ ok: true, result: { items: [{ number: 4, links: [{ kind: 'dispatch', ref: 'ctx_a1', title: 'fix the checkout form', startedAt: Date.now() - 90_000, settledAt: null, state: 'running' }] }] } })
const astroCli = (workspace: string, startedAt?: number) => {
  const items = startedAt === undefined ? astroItems : astroItems.replace(/"startedAt":\d+/, `"startedAt":${startedAt}`)
  const cli = fakeCli({ items, workers: JSON.stringify({ ok: true, result: { workers: [{ dispatchId: 'ctx_a1', liveness: 'live', workspace }] } }) })
  const only = cli.deps.botExec!
  cli.deps.botExec = (f, a) => (a[1] === 'item' && a[4] !== 'Mail Watch' ? Promise.resolve({ code: 0, stdout: '{"ok":true,"result":{"items":[]}}' }) : only(f, a))
  return cli
}
test('astronauts: a bot\'s live worker in the Shop worktree is an astronaut by Shop, needs-you while its agent is blocked, with that terminal; the path is not posted', async () => {
  const cli = astroCli(`repo-1::${HOME}/trees/shop/feature-x`)
  const o = boot({ bots: true }, {}, cli.deps)
  await o.call('orbit.bots.get')
  const s = await o.call('orbit.snapshot', { full: true })
  const mw = s.bots.find((b: any) => b.name === 'Mail Watch')
  assert.deepEqual(mw.astronauts.map((a: any) => [a.id, a.label, a.planet, a.project, a.workspaceId, a.state, a.terminalId]), [['ctx_a1', 'fix the checkout form', 'p:shop', 'Shop', 'w-shop', 'needs-you', 't-1']])
  assert.ok(!JSON.stringify(s.bots).includes('trees/shop'), 'the worktree path stays in the worker')
  assert.ok(mw.subs.some((x: any) => x.id === 'ctx_a1' && !('workspace' in x)))
})
test('astronauts, control: a worker whose workspace matches no visible workspace is no astronaut (it stays a moon)', async () => {
  const cli = astroCli(`repo-1::${HOME}/trees/elsewhere`)
  const o = boot({ bots: true }, {}, cli.deps)
  await o.call('orbit.bots.get')
  const s = await o.call('orbit.snapshot', { full: true })
  const mw = s.bots.find((b: any) => b.name === 'Mail Watch')
  assert.deepEqual(mw.astronauts, [])
  assert.ok(mw.subs.some((x: any) => x.id === 'ctx_a1'))
})
// The slack cable (2026-12-19): a worker's progress is its session transcript's last write (a stat; the file is not read). Shop's agent
// (session s-1) changed state at stateStartedAt; its transcript's mtime is set past every other sign in the fixtures, so it must be progressAt.
test('astronauts: progressAt is the worker\'s session transcript mtime when newer than its status change; stuckAfter (default 20) is in settings', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'orbit-stuck-'))
  const tr = join(dir, 's-1.jsonl')
  writeFileSync(tr, '')
  const wrote = Math.floor((Date.now() + 60_000) / 1000) * 1000 // newer than every other sign in the fixtures (they are all up to now)
  utimesSync(tr, wrote / 1000, wrote / 1000)
  try {
    const cli = astroCli(`repo-1::${HOME}/trees/shop/feature-x`)
    const old = { 'w-shop': [{ terminalId: 't-1', title: 'x', agent: 'claude', state: 'working', stateStartedAt: Date.now() - 50 * 60_000, sessionId: 's-1' }] }
    const o = boot({ bots: true }, old, { ...cli.deps, findTranscript: async (id) => (id === 's-1' ? tr : null) })
    await o.call('orbit.bots.get')
    const s = await o.call('orbit.snapshot', { full: true })
    const mw = s.bots.find((b: any) => b.name === 'Mail Watch')
    assert.equal(mw.astronauts[0].progressAt, wrote)
    assert.equal(s.settings.stuckAfter, 20)
    await o.call('orbit.config.set', { stuckAfter: 45 })
    assert.equal((await o.call('orbit.snapshot', { full: true })).settings.stuckAfter, 45)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
// A chat worker (Orca's dispatched workers run as chats) has an Orca session id that names no transcript, so the session stat finds
// nothing; its worktree's own Claude Code project folder (<root>/<the worktree path with every non-alphanumeric as ->/) still holds its
// transcript. The newest .jsonl there is its progress.
test('astronauts: a chat worker\'s progressAt is the newest transcript in its worktree\'s Claude project folder (no session id match needed)', async () => {
  const root = mkdtempSync(join(tmpdir(), 'orbit-roots-'))
  const dir = join(root, `${HOME}/trees/shop/feature-x`.replace(/[^A-Za-z0-9]/g, '-'))
  mkdirSync(dir)
  const wrote = Math.floor((Date.now() + 120_000) / 1000) * 1000 // past every other sign in the fixtures
  for (const [f, at] of [['old.jsonl', wrote - 600_000], ['new.jsonl', wrote], ['notes.txt', wrote + 60_000]] as const) {
    writeFileSync(join(dir, f), '')
    utimesSync(join(dir, f), at / 1000, at / 1000)
  }
  try {
    const cli = astroCli(`repo-1::${HOME}/trees/shop/feature-x`)
    const o = boot({ bots: true }, {}, { ...cli.deps, findTranscript: async () => null, projectRoots: [root] })
    await o.call('orbit.bots.get')
    const s = await o.call('orbit.snapshot', { full: true })
    assert.equal(s.bots.find((b: any) => b.name === 'Mail Watch').astronauts[0].progressAt, wrote)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
test('a worker quiet for 25 min that writes again is posted by the subs timer, so the panel stops calling it stuck (control: before, its old time)', async () => {
  const root = mkdtempSync(join(tmpdir(), 'orbit-roots-'))
  const dir = join(root, `${HOME}/trees/shop/feature-x`.replace(/[^A-Za-z0-9]/g, '-'))
  mkdirSync(dir)
  const f = join(dir, 'chat.jsonl')
  writeFileSync(f, '')
  const quiet = Math.floor((Date.now() - 25 * 60_000) / 1000) * 1000
  utimesSync(f, quiet / 1000, quiet / 1000)
  try {
    const cli = astroCli(`repo-1::${HOME}/trees/shop/feature-x`, Date.now() - 60 * 60_000) // started an hour ago
    const old = { 'w-shop': [{ terminalId: 't-1', title: 'x', agent: 'claude', state: 'working', stateStartedAt: Date.now() - 50 * 60_000, sessionId: null }] }
    agentsBy['w-shop-saved'] = agentsBy['w-shop']
    agentsBy['w-shop'] = []
    const o = boot({ bots: true }, old, { ...cli.deps, findTranscript: async () => null, projectRoots: [root], subsMs: 40 })
    await o.call('orbit.bots.get')
    const at = (d: any) => d.bots.find((b: any) => b.name === 'Mail Watch')?.astronauts[0]?.progressAt
    const s = await o.call('orbit.snapshot', { full: true })
    assert.ok(at(s) < Date.now() - 20 * 60_000, `quiet before: ${at(s)}`)
    const now = Math.floor(Date.now() / 1000) * 1000
    utimesSync(f, now / 1000, now / 1000)
    await waitFor(() => o.posts.some(([n, d]) => n === 'orbit.snapshot' && at(d) === now))
  } finally {
    agentsBy['w-shop'] = agentsBy['w-shop-saved']
    delete agentsBy['w-shop-saved']
    rmSync(root, { recursive: true, force: true })
  }
})
test('previewBots (dev): { state, workers, project } gives that bot n fake working astronauts by that project, only while set', async () => {
  const o = boot({ bots: true, previewBots: { 'Mail Watch': { state: 'working', workers: 2, project: 'Hub' } } }, {}, fakeCli().deps)
  await o.call('orbit.bots.get')
  const s = await o.call('orbit.snapshot', { full: true })
  const mw = s.bots.find((b: any) => b.name === 'Mail Watch')
  assert.equal(mw.state, 'working')
  assert.deepEqual(mw.astronauts.map((a: any) => [a.planet, a.state]), [['p:hub', 'working'], ['p:hub', 'working']])
  await o.call('orbit.config.set', { previewBots: {} })
  const t = await o.call('orbit.snapshot', { full: true })
  assert.deepEqual(t.bots.find((b: any) => b.name === 'Mail Watch').astronauts, [])
})

// ---- Orbit 1.2 (concept 2, "Docked at home"): each bot's bound projects ride on the snapshot, read from its bot.json (sources.ts readBindings)
test('snapshot bots carry their bound projects in bot.json order: name, and the planet it is drawn as (none for an Orca-hidden one)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'orbit-binding-'))
  const put = (folder: string, body: unknown) => {
    mkdirSync(join(dir, folder), { recursive: true })
    writeFileSync(join(dir, folder, 'bot.json'), JSON.stringify(body))
  }
  put('mail-watch', { id: 'b1', name: 'Mail Watch', skillProjects: ['shop', 'old'] })
  put('notes', { id: 'b2', name: 'Notes', skillProjects: ['old'] })
  try {
    const o = boot({ bots: true }, {}, { ...fakeCli().deps, botsDir: dir })
    await o.call('orbit.bots.get')
    const s = await o.call('orbit.snapshot', { full: true })
    const by = Object.fromEntries(s.bots.map((b: any) => [b.name, b.projects]))
    assert.deepEqual(by['Mail Watch'], [
      { id: 'shop', name: 'Shop', planet: 'p:shop' },
      { id: 'old', name: 'Old', planet: null }
    ])
    assert.deepEqual(by['Notes'], [{ id: 'old', name: 'Old', planet: null }])
    // control: with no bot.json the same bots are bound to nothing
    const bare = boot({ bots: true }, {}, { ...fakeCli().deps, botsDir: join(dir, 'missing') })
    await bare.call('orbit.bots.get')
    assert.deepEqual((await bare.call('orbit.snapshot', { full: true })).bots.map((b: any) => b.projects), [[], []])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// Since you left (the away card, 2026-12-19). The panel calls orbit.seen while it is visible; a call after 15 min or more with none
// returns the card: what changed in between, one line per kind. The first call after a start has nothing to compare with.
test('orbit.seen: back after 16 min, the card lists the agent turn that ended while away; back after 5 min, the same card stays, no new one', async () => {
  let now = Date.now()
  const lab = [{ terminalId: 't-9', title: 'Long run', agent: 'claude', state: 'working', stateStartedAt: now - 60_000, sessionId: 's-9' }]
  const o = boot({}, { 'w-lab': lab }, { now: () => now })
  assert.equal((await o.call('orbit.seen', {})).away, null)
  await o.call('orbit.snapshot', { full: true })
  now += 16 * 60_000
  lab[0].state = 'done'
  await o.call('orbit.snapshot', { full: true })
  const card = (await o.call('orbit.seen', {})).away
  assert.deepEqual(card.lines.map((l: any) => [l.kind, l.n, l.labels]), [['finished', 1, ['Long run']]])
  assert.equal(card.to - card.from, 16 * 60_000)
  assert.equal(card.folded, false)
  await o.call('orbit.seen', { fold: true })
  now += 5 * 60_000
  const again = (await o.call('orbit.seen', {})).away
  assert.equal(again.to, card.to)
  assert.equal(again.folded, true)
})

test('orbit.seen, control: back after 14 min is not away, so no card', async () => {
  let now = Date.now()
  const lab = [{ terminalId: 't-9', title: 'Long run', agent: 'claude', state: 'working', stateStartedAt: now - 60_000, sessionId: 's-9' }]
  const o = boot({}, { 'w-lab': lab }, { now: () => now })
  await o.call('orbit.seen', {})
  await o.call('orbit.snapshot', { full: true })
  now += 14 * 60_000
  lab[0].state = 'done'
  await o.call('orbit.snapshot', { full: true })
  assert.equal((await o.call('orbit.seen', {})).away, null)
})

// ---- To-do beads (src/todos.ts): an agent's own list from Claude Code's task files, <tasks root>/<sessionId>/<n>.json; deps.tasksRoots
// points there. The agent carries it as `todo` (null with no list), and a bot's worker astronaut carries its worktree agent's list.
const stageTasks = (lists: Record<string, Array<[string, string]>>) => {
  const root = mkdtempSync(join(tmpdir(), 'orbit-tasks-'))
  for (const [sid, steps] of Object.entries(lists)) {
    mkdirSync(join(root, sid))
    writeFileSync(join(root, sid, '.lock'), '')
    steps.forEach(([subject, status], i) => writeFileSync(join(root, sid, `${i + 1}.json`), JSON.stringify({ id: String(i + 1), subject, description: 'the long words stay home', status, blocks: [], blockedBy: [] })))
  }
  return root
}
test('to-do: the agent whose session wrote a list carries it (states and words only); one with none carries null', async () => {
  const root = stageTasks({ 's-1': [['Read the story', 'completed'], ['Write the tests', 'in_progress'], ['Run them', 'pending']] })
  try {
    const s = await boot({}, {}, { tasksRoots: [root] }).call('orbit.snapshot', { full: true })
    const by = new Map(allAgents(s).map((a: any) => [a.sessionId, a]))
    const todo = (by.get('s-1') as any).todo
    assert.deepEqual(todo.items.map((x: any) => [x.text, x.state]), [['Read the story', 'done'], ['Write the tests', 'now'], ['Run them', 'todo']])
    assert.equal(typeof todo.nowSince, 'number')
    assert.equal((by.get('s-2') as any).todo, null)
    assert.ok(!JSON.stringify(s).includes('the long words stay home'), 'a description is never posted')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
test('to-do: a bot\'s worker astronaut carries the list of the agent in its worktree', async () => {
  const root = stageTasks({ 's-1': [['Find the form', 'completed'], ['Fix it', 'in_progress']] })
  try {
    const cli = astroCli(`repo-1::${HOME}/trees/shop/feature-x`)
    const o = boot({ bots: true }, {}, { ...cli.deps, tasksRoots: [root] })
    await o.call('orbit.bots.get')
    const s = await o.call('orbit.snapshot', { full: true })
    const a = s.bots.find((b: any) => b.name === 'Mail Watch').astronauts[0]
    assert.deepEqual(a.todo.items.map((x: any) => x.state), ['done', 'now'])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
test('to-do: a step done with no Orca event is posted by the subs timer (control: before, it was the current one)', async () => {
  const root = stageTasks({ 's-cap': [['One', 'in_progress'], ['Two', 'pending']] })
  try {
    const o = boot({}, {}, { tasksRoots: [root], subsMs: 40 })
    const cap = (s: any) => allAgents(s).find((a: any) => a.sessionId === 's-cap')
    const s = await o.call('orbit.snapshot', { full: true })
    assert.deepEqual(cap(s).todo.items.map((x: any) => x.state), ['now', 'todo'])
    writeFileSync(join(root, 's-cap', '1.json'), JSON.stringify({ id: '1', subject: 'One', status: 'completed' }))
    writeFileSync(join(root, 's-cap', '2.json'), JSON.stringify({ id: '2', subject: 'Two', status: 'in_progress' }))
    await waitFor(() => o.posts.some(([n, d]) => n === 'orbit.snapshot' && cap(d)?.todo?.items[1].state === 'now'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
test('to-do: Beads first, then the task files; an adapter is told the agent\'s workspace path and names (title, worktree, branch)', async () => {
  const root = stageTasks({ 's-1': [['From the task files', 'in_progress']] })
  try {
    const seen: any[] = []
    const beads = { name: 'beads', read: async (a: any) => (seen.push(a), a.sessionId === 's-1' ? { source: 'beads' as const, items: [{ id: 'x.1', text: 'From beads', state: 'now' as const, added: null }], nowSince: null, finishedAt: null } : null) }
    const { claudeTasksAdapter } = await import('../src/sources.ts')
    const s = await boot({}, {}, { todoAdapters: [beads, claudeTasksAdapter([root])] }).call('orbit.snapshot', { full: true })
    const by = new Map(allAgents(s).map((a: any) => [a.sessionId, a]))
    assert.equal((by.get('s-1') as any).todo.items[0].text, 'From beads')
    const who = seen.find((a) => a.sessionId === 's-1')
    assert.deepEqual(who, { sessionId: 's-1', path: `${HOME}/trees/shop/feature-x`, names: ['Testing · ABC-12', 'feature-x', 'ABC-12_feature-x'] })
    const s2 = await boot({}, {}, { todoAdapters: [{ name: 'beads', read: async () => null }, claudeTasksAdapter([root])] }).call('orbit.snapshot', { full: true })
    assert.equal(allAgents(s2).find((a: any) => a.sessionId === 's-1').todo.items[0].text, 'From the task files', 'no Beads list: the task files')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

// ---- To-do beads from a real Beads run (2026-12-21): a Map Maker structured worker in worktree hammerhead claimed with
// BEADS_ACTOR=hammerhead in the shared store, and the panel drew no beads. The live shapes: Orca names the worktree by its display name
// ("Fix live todo beads") and a renamed branch, so the folder name the worker claims with matched none of its names; and its project was
// hidden in Orca's sidebar, so the worktree was never read and the worker had no rail row. The bead and the worker-list row below are
// what `bd list --json` and `orca orchestration worker-list --json` printed then (ids and paths made neutral).
const bdRow = (id: string, title: string, status: string, assignee?: string) => ({
  id, title, status, priority: 2, issue_type: 'task', ...(assignee ? { assignee } : {}), owner: 'dev@example.com', created_at: '2026-12-21T11:33:14Z',
  created_by: assignee ?? 'trial', updated_at: '2026-12-21T11:33:15Z', ...(status === 'in_progress' ? { started_at: '2026-12-21T11:33:15Z', lease_expires_at: '2026-12-21T11:38:15Z' } : {}),
  labels: ['orbit'], dependencies: [{ issue_id: id, depends_on_id: 'orb-lra', type: 'parent-child', created_at: '2026-12-21T11:33:14Z', created_by: 'trial', metadata: '{}' }],
  dependency_count: 0, dependent_count: 0, comment_count: 0, parent: 'orb-lra'
})
const BD_LIST = JSON.stringify([
  { id: 'orb-lra', title: 'Orbit 1.3 Next ideas', status: 'open', priority: 1, issue_type: 'epic', owner: 'dev@example.com', created_at: '2026-12-19T21:04:08Z', updated_at: '2026-12-19T21:04:08Z' },
  bdRow('orb-lra.3', 'Nothing needs you', 'closed'),
  bdRow('orb-lra.9', 'Claimed by the hammerhead worker', 'in_progress', 'hammerhead'),
  bdRow('orb-lra.10', 'Next step', 'open')
])
async function beadsFrom(store: string) {
  const { beadsAdapter } = await import('../src/sources.ts')
  return beadsAdapter({ bin: '/fake/bd', env: { BEADS_DIR: store }, exec: async () => ({ code: 0, stdout: BD_LIST }) })
}
const hammerhead = (projectId: string, dir: string) => ({ id: `repo-1::${HOME}/trees/${dir}/hammerhead`, name: 'Fix live todo beads', path: `${HOME}/trees/${dir}/hammerhead`, projectId, branch: 'dev/fix-live-todo-beads' })
const hammerAgents = (ws: any) => ({ [ws.id]: [{ terminalId: 't-ham', title: 'Claude Code', agent: 'claude', state: 'working', stateStartedAt: Date.now(), sessionId: 's-ham' }] })
const states = (t: any) => t?.items.map((x: any) => [x.id, x.state])
const WANT = [['orb-lra.3', 'done'], ['orb-lra.9', 'now'], ['orb-lra.10', 'todo']]

test('to-do beads: a worker that claimed with its worktree folder name (BEADS_ACTOR=hammerhead) carries its beads, though Orca names the worktree "Fix live todo beads"', async () => {
  const store = mkdtempSync(join(tmpdir(), 'orbit-bd-'))
  try {
    const ws = hammerhead('shop', 'shop')
    const cli = astroCli(ws.id)
    const o = boot({ bots: true }, hammerAgents(ws), { ...cli.deps, todoAdapters: [await beadsFrom(store)] }, [ws])
    await o.call('orbit.bots.get')
    const s = await o.call('orbit.snapshot', { full: true })
    const a = s.bots.find((b: any) => b.name === 'Mail Watch').astronauts.find((x: any) => x.id === 'ctx_a1')
    assert.deepEqual(states(a?.todo), WANT)
  } finally {
    rmSync(store, { recursive: true, force: true })
  }
})
test('to-do beads: a worker in a project hidden in Orca\'s sidebar still gets a rail entry (bots[].offSky) with its beads; control: the sky draws no planet for it', async () => {
  const store = mkdtempSync(join(tmpdir(), 'orbit-bd-'))
  try {
    const ws = hammerhead('old', 'old')
    const cli = astroCli(ws.id)
    const o = boot({ bots: true }, hammerAgents(ws), { ...cli.deps, todoAdapters: [await beadsFrom(store)] }, [ws])
    await o.call('orbit.bots.get')
    const s = await o.call('orbit.snapshot', { full: true })
    const mw = s.bots.find((b: any) => b.name === 'Mail Watch')
    assert.deepEqual(mw.astronauts, [], 'no astronaut: its project is not drawn')
    assert.deepEqual(mw.offSky.map((x: any) => [x.id, x.label, x.planet, x.project, x.workspaceId, x.state, x.terminalId]), [['ctx_a1', 'fix the checkout form', null, 'Old', ws.id, 'working', 't-ham']])
    assert.deepEqual(states(mw.offSky[0].todo), WANT)
    assert.ok(!s.planets.some((p: any) => p.name === 'Old'), 'the hidden project stays out of the sky')
    assert.ok(mw.workers.every((x: any) => !('workspace' in x)), 'worker-list\'s workspace stays in the worker')
  } finally {
    rmSync(store, { recursive: true, force: true })
  }
})
test('to-do beads, bad control: a bead claimed by another worktree (BEADS_ACTOR=sawfish) is not this worker\'s list', async () => {
  const store = mkdtempSync(join(tmpdir(), 'orbit-bd-'))
  try {
    const ws = { ...hammerhead('shop', 'shop'), path: `${HOME}/trees/shop/sawfish-not`, id: `repo-1::${HOME}/trees/shop/sawfish-not` }
    const cli = astroCli(ws.id)
    const o = boot({ bots: true }, hammerAgents(ws), { ...cli.deps, todoAdapters: [await beadsFrom(store)] }, [ws])
    await o.call('orbit.bots.get')
    const s = await o.call('orbit.snapshot', { full: true })
    assert.equal(s.bots.find((b: any) => b.name === 'Mail Watch').astronauts[0].todo, null)
  } finally {
    rmSync(store, { recursive: true, force: true })
  }
})

// ---- A store outside the repo (2026-12-22): the pair set in the gear reaches the reader. orbit.todo.sources is what the gear's To-do
// lists section draws, asked when it opens, so a snapshot never looks for a store.
test('to-do beads: a pair saved with orbit.config.set gives a worker its list, and the gear lists it; control: with no pair, or switched off, it has none', async () => {
  const root = mkdtempSync(join(tmpdir(), 'orbit-pair-'))
  try {
    const store = join(root, 'store', '.beads')
    mkdirSync(join(store, 'embeddeddolt'), { recursive: true })
    mkdirSync(join(root, 'hammerhead'))
    const ws = { ...hammerhead('shop', 'shop'), path: join(root, 'hammerhead') }
    let runs = 0
    const o = boot({}, hammerAgents(ws), { bdBin: '/fake/bd', bdExec: async () => (runs++, { code: 0, stdout: BD_LIST }), subsMs: 40, tasksRoots: [] }, [ws])
    const mine = (s: any) => allAgents(s).filter((a: any) => a.todo)
    assert.equal(mine(await o.call('orbit.snapshot', { full: true })).length, 0)
    assert.deepEqual((await o.call('orbit.todo.sources')).beads, { on: true, bd: true, found: [], pairs: [] })
    const pair = { repo: ws.path, beads: store }
    const { config } = await o.call('orbit.config.set', { beadsStores: [pair, { repo: ws.path + '-gone', beads: store }] })
    assert.equal(config.beadsStores.length, 2)
    await waitFor(() => o.posts.some(([n, d]) => n === 'orbit.snapshot' && mine(d).length === 1))
    assert.deepEqual((await o.call('orbit.todo.sources')).beads.pairs, [{ ...pair, note: '' }, { repo: ws.path + '-gone', beads: store, note: `No folder at ${ws.path}-gone.` }])
    o.posts.length = 0
    await o.call('orbit.config.set', { beads: false })
    await waitFor(() => o.posts.some(([n, d]) => n === 'orbit.snapshot' && mine(d).length === 0))
    assert.equal((await o.call('orbit.todo.sources')).beads.on, false)
    const at = runs
    await new Promise((r) => setTimeout(r, 120))
    assert.equal(runs, at, 'off: bd does not run again')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
test('orbit.todo.sources: the projects with a store of their own are listed by name; with no bd it says so and still lists them', async () => {
  const root = mkdtempSync(join(tmpdir(), 'orbit-found-'))
  const was = projects[1].path
  try {
    mkdirSync(join(root, '.beads', 'embeddeddolt'), { recursive: true })
    projects[1].path = root
    const o = boot({}, {}, { bdBin: null, tasksRoots: [] })
    assert.deepEqual((await o.call('orbit.todo.sources')).beads, { on: true, bd: false, found: [{ repo: 'Shop', store: join(root, '.beads') }], pairs: [] })
  } finally {
    projects[1].path = was
    rmSync(root, { recursive: true, force: true })
  }
})

test('orbit.todo.claude: the confirm changes nothing, the token makes the change, and a new worker still knows the line is Orbit\'s', async () => {
  const root = mkdtempSync(join(tmpdir(), 'orbit-acct-'))
  try {
    const file = join(root, 'settings.json')
    writeFileSync(file, '{\n  "a": 1\n}\n')
    const o = boot({}, {}, { bdBin: null, claudeAccounts: async () => [{ name: 'Test', dir: root, orca: false }] })
    const row = async () => (await o.call('orbit.todo.sources')).claude[0]
    assert.deepEqual([(await row()).state, (await row()).on], ['off', false])
    const q = await o.call('orbit.todo.claude', { id: root, on: true })
    assert.equal(readFileSync(file, 'utf8'), '{\n  "a": 1\n}\n')
    assert.equal((await o.call('orbit.todo.claude', { id: '/elsewhere', on: true, token: q.token })).ok, false)
    const r = await o.call('orbit.todo.claude', { id: root, on: true, token: q.token })
    assert.equal(r.ok, true, r.message)
    assert.deepEqual([(await row()).state, (await row()).on], ['on', true])
    assert.equal(Object.keys(o.store.get('todo.claude') as object).length, 1)
    const off = await o.call('orbit.todo.claude', { id: root, on: false })
    const back = await o.call('orbit.todo.claude', { id: root, on: false, token: off.token }) // the same second: its copy has its own name
    assert.equal(back.ok, true, back.message)
    assert.equal(readFileSync(file, 'utf8'), '{\n  "a": 1\n}\n')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
test('accountNames: an Orca account is named by its email; junk names none', async () => {
  const { accountNames } = await import('../src/sources.ts')
  assert.deepEqual([...accountNames(JSON.stringify({ result: { claude: { accounts: [{ id: 'a1', email: 'kim@example.com' }, { id: 2 }, null] } } }))], [['a1', 'kim@example.com']])
  for (const x of ['', '{}', '[]', '{"result":{"claude":{"accounts":3}}}']) assert.equal(accountNames(x).size, 0)
})
