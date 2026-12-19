// Loads the real src/worker.ts and drives it with a stub of the Orca worker API and neutral fixtures. It exists because a worker that
// names something that is not declared (a removed constant, a renamed field) only fails when Orca runs that line, and then the panel is
// empty. Every handler the panel calls is invoked here, so an undeclared identifier on those paths fails this test.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
  'w-hub': [{ terminalId: 't-cap', title: 'Lead', agent: 'claude', state: 'working', stateStartedAt: Date.now(), sessionId: 's-cap' }],
  'w-shop': [{ terminalId: 't-1', title: 'Testing · ABC-12', agent: 'claude', state: 'blocked', stateStartedAt: Date.now(), sessionId: 's-1' }],
  'w-lab': [{ terminalId: 't-2', title: 'trial', agent: 'claude', state: 'working', stateStartedAt: Date.now(), sessionId: 's-2' }]
}

function boot(initialConfig: Record<string, unknown> = {}, extraAgents: Record<string, any[]> = {}, deps?: WorkerDeps, extraWorkspaces: any[] = []) {
  const store = new Map<string, unknown>([['config', initialConfig]])
  const handlers = new Map<string, Handler>()
  const posts: Array<[string, any]> = []
  const logs: string[] = []
  const fetched: string[] = [] // workspace ids agents.list was asked for
  const opened: string[] = [] // workspace ids workspace.open was asked for
  const orca: any = {
    log: (m: string) => void logs.push(m),
    storage: { get: async (k: string) => store.get(k) ?? null, set: async (k: string, v: unknown) => void store.set(k, v) },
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
  activate(orca, deps)
  return { call: (n: string, i: unknown = {}) => (handlers.get(n) as Handler)(i), store, posts, handlers, logs, fetched, opened }
}

test('default config: nothing in the middle, every visible project is a planet (the Orca-hidden one is not)', async () => {
  const o = boot()
  const s = await o.call('orbit.snapshot', { full: true })
  assert.equal(s.sun.mode, 'none')
  assert.equal(s.sunAgent, null)
  assert.deepEqual(s.planets.map((p: any) => p.name).sort(), ['Hub', 'Shop', 'run-d1'])
  assert.equal(s.needs, 1) // the blocked agent in Shop
  assert.equal(s.projects.length, 3)
})

test('agent-title center with a project: the project is the sun, its agent lights it, scratch runs of the config orbit it', async () => {
  const o = boot({ center: 'Lead@control-room', centerLabel: 'Mission control', sunRoots: [{ prefix: `${HOME}/experiments-`, label: 'Lab' }] })
  const s = await o.call('orbit.snapshot', { full: true })
  assert.equal(s.sun.mode, 'agent')
  assert.equal(s.sun.label, 'Mission control')
  assert.equal(s.sunAgent.title, 'Lead')
  assert.deepEqual(s.planets.map((p: any) => p.name), ['Shop'])
  assert.deepEqual(s.inner.map((m: any) => m.name), ['Lab run d1']) // the run's agent is a moon of the sun; the sun agent itself is not a dot
})

test('config.set applies live: the new snapshot is posted at once, an unchecked project is gone and its agents do not count', async () => {
  const o = boot()
  const r = await o.call('orbit.config.set', { projectShown: { id: 'shop', shown: false } })
  assert.deepEqual(r.config, { hiddenProjects: ['shop'] })
  const last = o.posts.filter(([n]) => n === 'orbit.snapshot').pop()?.[1]
  assert.deepEqual(last.planets.map((p: any) => p.name).sort(), ['Hub', 'run-d1'])
  assert.equal(last.needs, 0)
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

// The needs-you tray moved to its own mod. A config saved with the tray on (old keys left in storage) must not bring any of it back.
test('no tray: a config saved with the old tray keys reads no file, posts no questions and has no answer handler (control: the sky still builds)', async () => {
  const o = boot({ tray: true, answerTitle: 'Lead', queuePath: '/home/dev/q.md', testTerminalId: 't-1', submit: true })
  const s = await o.call('orbit.snapshot', { full: true })
  assert.equal(s.decisions, undefined)
  assert.equal(s.answerTo, undefined)
  assert.equal('tray' in s.settings || 'answerTitle' in s.settings || 'queuePath' in s.settings, false)
  for (const h of ['orbit.answer', 'orbit.tray.set']) assert.equal(o.handlers.has(h), false, h)
  assert.deepEqual(s.planets.map((p: any) => p.name).sort(), ['Hub', 'Shop', 'run-d1'])
  assert.equal(o.posts.some(([n]) => n === 'orbit.decisions'), false)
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
  for (const cfg of [{}, { bots: true }, { center: 'Lead@control-room' }]) {
    const o = boot(cfg, botAgents, { botBins: ['fake-orca'], botExec: async () => ({ code: 0, stdout: '{"ok":true,"result":{"bots":[],"unreachable":[]}}', stderr: '' }) } as any, [botWs])
    const s = await o.call('orbit.snapshot', { full: true })
    const names = s.planets.map((p: any) => p.name)
    assert.ok(!names.includes('Daily notes'), `bot chat drawn as a planet with ${JSON.stringify(cfg)}: ${names}`)
    assert.ok(!s.planets.some((p: any) => String(p.id).includes('folder:b1')))
    assert.ok(!s.inner.some((m: any) => m.id === 'folder:b1'))
    assert.equal(s.needs, 1) // only the blocked agent in Shop: the bot chat's waiting agent belongs to a bot the CLI did not list
    assert.equal(o.fetched.includes('folder:b1'), (cfg as any).bots === true, `fetched ${o.fetched} with ${JSON.stringify(cfg)}`)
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
  assert.equal(s2.needs, 2)
})

test('agents outside any project are not drawn but are counted: a header note, and a blocked one counts in needs (control: none, no note; a bot folder is not counted)', async () => {
  const loose = { ...botWs, id: 'folder:n1', name: 'Notes', path: `${HOME}/scratch/notes` }
  const o = boot({}, { 'folder:n1': botAgents['folder:b1'] }, undefined, [loose])
  const s = await o.call('orbit.snapshot', { full: true })
  assert.ok(!s.planets.some((p: any) => p.name === 'Notes')) // planets are projects only
  assert.deepEqual(s.notes, ['1 agent outside any project'])
  assert.equal(s.needs, 2) // the blocked agent in Shop and the waiting one outside any project
  const two = boot({}, { 'folder:n1': [...botAgents['folder:b1'], { terminalId: 't-x', title: 'x', agent: 'codex', state: 'working', stateStartedAt: Date.now(), sessionId: 's-x' }] }, undefined, [loose])
  assert.deepEqual((await two.call('orbit.snapshot', { full: true })).notes, ['2 agents outside any project'])
  const faded = boot({}, { 'folder:n1': [{ terminalId: 't-y', title: 'y', agent: 'claude', state: 'done', stateStartedAt: Date.now() - 60 * 60 * 1000, sessionId: 's-y' }] }, undefined, [loose])
  assert.deepEqual((await faded.call('orbit.snapshot', { full: true })).notes, []) // done long ago: faded, like a dot on a planet
  // control: no project-less workspace, no note; a bot's own folder is the bot ring's, never counted here
  assert.deepEqual((await boot().call('orbit.snapshot', { full: true })).notes, [])
  const bot = await boot({}, botAgents, undefined, [botWs]).call('orbit.snapshot', { full: true })
  assert.deepEqual(bot.notes, [])
  assert.equal(bot.needs, 1)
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
const waitFor = async (fn: () => boolean, ms = 3000) => {
  const end = Date.now() + ms
  while (!fn() && Date.now() < end) await new Promise((r) => setTimeout(r, 25))
  assert.equal(fn(), true, 'condition not reached in time')
}

test('bots are off by default: the CLI is never run and the snapshot carries no bots (control: on runs it)', async () => {
  const cli = fakeCli()
  const off = boot({}, {}, cli.deps)
  const s = await off.call('orbit.snapshot', { full: true })
  await off.call('orbit.bots.get')
  assert.deepEqual([s.bots, s.settings.bots, s.settings.botsNote], [[], false, ''])
  assert.deepEqual(await off.call('orbit.bot.open', { id: 'b1' }), { ok: false, message: 'Bots are off in the settings.' })
  assert.equal(cli.calls.length, 0)
  const cli2 = fakeCli()
  const on2 = boot({ bots: true }, {}, cli2.deps)
  await on2.call('orbit.bots.get')
  assert.ok(cli2.calls.length >= 1)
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

test('CLI missing, CLI failing, or bad output: no bots, a reason in the settings note, the panel snapshot still builds', async () => {
  for (const [label, cli, want] of [
    ['missing', fakeCli({}, 'ENOENT'), /not found/],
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

test('the 45 s timer: with bots off a tick runs no CLI; with bots on each tick asks again (control)', async () => {
  deactivate() // clear the earlier tests' real intervals first: a mocked clearInterval could not stop them and they would keep node alive
  mock.timers.enable({ apis: ['setInterval'] })
  try {
    const offCli = fakeCli()
    boot({}, {}, offCli.deps)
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
  assert.equal(JSON.stringify(o.store.get('config')), '{}') // off is the default: no key
})

// Static check of the same thing for every path, run when a TypeScript compiler is already on this machine (no download).
test('tsc --noEmit on src is clean (skipped when no tsc is installed)', (t) => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const r = spawnSync('npx', ['--no-install', '-p', 'typescript', 'tsc', '-p', root, '--noEmit'], { encoding: 'utf8', cwd: root, timeout: 45_000 })
  if (r.error || (r.status !== 0 && /not found|could not determine|ENOTCACHED|npx canceled|ERR_/i.test(String(r.stderr) + String(r.stdout)))) return t.skip('no TypeScript compiler available offline (or it took over 45 s)')
  assert.equal(r.status, 0, String(r.stdout) + String(r.stderr))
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
  assert.equal(waiting.needs, 2) // Shop's blocked agent and the bot
  const done = await botsWith([mailWs()], { 'folder:mw': [{ terminalId: null, title: null, agent: 'claude', state: 'done', stateStartedAt: 1, sessionId: 'x' }] })
  assert.equal(done.bots.find((b: any) => b.name === 'Mail Watch').state, 'idle')
  assert.equal(done.needs, 1)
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
const subFixture = stageSubagents(Date.now())
after(() => subFixture.cleanup())
const toFixture = (ids: string[]) => async (id: string) => (ids.includes(id) ? subFixture.transcript : null)
const allAgents = (s: any) => [s.sunAgent, ...s.inner.flatMap((m: any) => m.agents), ...s.planets.flatMap((p: any) => p.moons.flatMap((m: any) => m.agents))].filter(Boolean)
const subRows = (subs: any[]) => subs.map((x: any) => [x.label, x.state])
const FIXTURE_ROWS = [['Tax tables council: ux-expert', 'working'], ['Tax tables council: api-expert', 'working'], ['Tax tables adversarial challenge', 'finished']]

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
const astroCli = (workspace: string) => {
  const cli = fakeCli({ items: astroItems, workers: JSON.stringify({ ok: true, result: { workers: [{ dispatchId: 'ctx_a1', liveness: 'live', workspace }] } }) })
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

// ---- Orbit 1.2 ("Docked at home"): each bot's bound projects ride on the snapshot, read from its bot.json (sources.ts readBindings)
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
