// Which project sits nearest the star: the most used, worked out once a day by the real worker (src/worker.ts, src/orbits.ts) from the
// finishes it already records (src/history.ts), and kept for the whole day over refreshes, restarts, added and hidden projects.
// A stub Orca over Orca's own storage rules (helpers/orca-store.ts); ids, names and paths are invented.
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import activate, { deactivate } from '../src/worker.ts'
import { addDays, dayOf } from '../src/history.ts'
import { orcaStore } from './helpers/orca-store.ts'

const SRC = fileURLToPath(new URL('../src/', import.meta.url))
const temps: string[] = []
const stops: Array<() => void> = [deactivate]
after(() => {
  stops.forEach((f) => f())
  temps.forEach((d) => rmSync(d, { recursive: true, force: true }))
})
type Activate = typeof activate
/** The worker with one source file edited (a planted failure). */
async function mutated(file: string, from: string, to: string): Promise<Activate> {
  mkdirSync(join(SRC, '..', '.orca'), { recursive: true })
  const dir = mkdtempSync(join(SRC, '..', '.orca', 'mut-'))
  temps.push(dir)
  cpSync(SRC, dir, { recursive: true })
  const src = readFileSync(join(dir, file), 'utf8')
  assert.ok(src.includes(from), `mutation target missing in ${file}: ${from}`)
  writeFileSync(join(dir, file), src.replace(from, to))
  const m = await import(pathToFileURL(join(dir, 'worker.ts')).href)
  stops.push(m.deactivate)
  return m.default
}

const DAY = 86_400_000
/** 09:00 on a local day. */
const nine = (day: string) => new Date(`${day}T09:00:00`).getTime()
const TODAY = '2026-06-17'
type Use = Record<string, [day: string, n: number][]> // project -> finishes a day

/** The stored history of these finishes, as src/history.ts writes it. */
function historyOf(use: Use): Record<string, unknown> {
  const days = new Map<string, { refs: string[]; items: string[] }>()
  for (const [id, list] of Object.entries(use)) for (const [day, n] of list) {
    const d = days.get(day) ?? { refs: [], items: [] }
    days.set(day, d)
    const ref = d.refs.push(`${id}\t${id}`) - 1
    for (let i = 0; i < n; i++) d.items.push(['w:' + id + day + i, nine(day) + i, 'd', ref, '', '', 'A task'].join('\t'))
  }
  const since = nine(addDays(TODAY, -60))
  return {
    history: { v: 1, since, day: addDays(TODAY, -1), before: [0, 0], days: Object.fromEntries([...days].map(([k, d]) => [k, [d.items.length, 0]])) },
    ...Object.fromEntries([...days].map(([k, d]) => ['history.' + k, { v: 1, since, base: [0, 0], from: 0, ...d }]))
  }
}
function world(ids: string[], use: Use = {}, active: Record<string, number> = {}) {
  const w = {
    store: orcaStore({ config: { bots: false }, ...historyOf(use) }),
    now: nine(TODAY),
    ids,
    config: {} as Record<string, unknown>,
    agents: {} as Record<string, any[]>,
    start(act: Activate = activate) {
      const handlers = new Map<string, (i: unknown) => Promise<any>>()
      const logs: string[] = []
      const orca: any = {
        log: (m: string) => void logs.push(m),
        storage: w.store,
        host: {
          call: async (m: string, p: any) => {
            if (m === 'project.list') return { projects: w.ids.map((id) => ({ id, name: id, path: '/work/' + id, hidden: false })) }
            if (m === 'workspace.list') return { workspaces: w.ids.map((id) => ({ id: 'w-' + id, kind: 'worktree', name: id, path: '/trees/' + id, projectId: id, branch: 'main', status: { state: 'inactive', unread: false, terminalCount: 0, lastActivityAt: active[id] ?? null } })) }
            if (m === 'agents.list') return { agents: w.agents[p.workspaceId.slice(2)] ?? [] }
            return {}
          }
        },
        events: { on() {} },
        panels: { handle: (n: string, h: any) => void handlers.set(n, h), post() {} }
      }
      stops.forEach((f) => f())
      act(orca, { now: () => w.now, botBins: [], botsDir: '/none', findTranscript: async () => null, projectRoots: ['/none'], todoAdapters: [] })
      const call = (n: string, i: unknown = {}) => (handlers.get(n) as (i: unknown) => Promise<any>)(i)
      return { call, logs, orbits: async () => (await call('orbit.snapshot', { full: true })).orbits as { order: string[]; of: number } }
    }
  }
  return w
}

test('the projects used most in the last two weeks come first; older use does not count, and an unused one comes last', async () => {
  const w = world(['atlas', 'beacon', 'cobalt', 'delta'], {
    atlas: [[addDays(TODAY, -20), 50]],
    cobalt: [[addDays(TODAY, -1), 2], [addDays(TODAY, -9), 7]],
    delta: [[addDays(TODAY, -13), 4]]
  })
  assert.deepEqual(await w.start().orbits(), { order: ['cobalt', 'delta', 'atlas', 'beacon'], of: 4 })
})

test('with no history yet, the project worked in most recently comes first', async () => {
  const w = world(['atlas', 'beacon', 'cobalt'], {}, { beacon: nine(TODAY) - DAY, cobalt: nine(TODAY) - 60_000 })
  assert.deepEqual((await w.start().orbits()).order, ['cobalt', 'beacon', 'atlas'])
})

/** A working day: more and more is finished in `atlas`, the panel refreshes, the worker restarts, a project comes, goes and comes back. */
async function aDay(act?: Activate) {
  const w = world(['atlas', 'beacon', 'cobalt'], { cobalt: [[addDays(TODAY, -1), 3]], beacon: [[addDays(TODAY, -2), 1]] })
  const seen: { when: string; order: string[]; of: number }[] = []
  let o = w.start(act)
  const look = async (when: string) => void seen.push({ when, ...(await o.orbits()) })
  await look('morning')
  w.now += 3 * 3_600_000
  w.agents.atlas = Array.from({ length: 9 }, (_, i) => ({ sessionId: 's' + i, terminalId: 't' + i, agent: 'claude', state: 'done', stateStartedAt: w.now - 1000, title: 'Task' }))
  await look('nine finishes later')
  await look('nine finishes later, seen again')
  o = w.start(act)
  await look('after a restart')
  w.ids = ['aardvark', 'atlas', 'beacon', 'cobalt']
  await look('a project added')
  w.ids = ['aardvark', 'atlas', 'cobalt']
  await look('one hidden')
  o = w.start(act)
  await look('restarted with it hidden')
  w.ids = ['aardvark', 'atlas', 'beacon', 'cobalt']
  await look('shown again')
  w.now = nine(TODAY) + 14.9 * 3_600_000
  await look('late in the evening')
  return { w, o, seen }
}
test('the order holds all day: over finishes, refreshes and restarts; a new project goes last and a hidden one keeps its place', async () => {
  const { w, o, seen } = await aDay()
  for (const s of seen) {
    const want = seen.indexOf(s) < 4 ? ['cobalt', 'beacon', 'atlas'] : ['cobalt', 'beacon', 'atlas', 'aardvark']
    assert.deepEqual(s, { when: s.when, order: want, of: 3 })
  }
  w.now = nine(addDays(TODAY, 1))
  assert.deepEqual(await o.orbits(), { order: ['atlas', 'cobalt', 'beacon', 'aardvark'], of: 4 }, 'the next day it is worked out again')
})
test('planted failure: an order worked out again on every refresh is caught', async () => {
  const { seen } = await aDay(await mutated('orbits.ts', 'if (held?.day !== day)', 'if (true)'))
  assert.notDeepEqual(seen[1].order, seen[0].order)
})

test('a list that comes back empty does not use up the day', async () => {
  const w = world([], { cobalt: [[addDays(TODAY, -1), 3]] })
  const o = w.start()
  assert.deepEqual(await o.orbits(), { order: [], of: 0 })
  w.ids = ['atlas', 'cobalt']
  assert.deepEqual(await o.orbits(), { order: ['cobalt', 'atlas'], of: 2 })
})

test('a store that cannot be read or written: the order still holds in this run, and never replaces the one stored for today', async () => {
  const w = world(['atlas', 'beacon'], { beacon: [[addDays(TODAY, -1), 3]] })
  const o = w.start()
  assert.deepEqual((await o.orbits()).order, ['beacon', 'atlas'])
  const kept = w.store.all().orbits
  w.store.unreadable = true
  const o2 = w.start()
  const first = (await o2.orbits()).order
  assert.deepEqual((await o2.orbits()).order, first)
  w.store.unreadable = false
  assert.deepEqual((await o2.orbits()).order, ['beacon', 'atlas'])
  assert.deepEqual(w.store.all().orbits, kept)
  // refused writes: held in memory
  w.now += DAY
  w.store.failSet = 'disk full'
  const o3 = w.start()
  const third = (await o3.orbits()).order
  assert.deepEqual((await o3.orbits()).order, third)
  // a stored value that is not one is worked out again; one from a newer Orbit is left alone
  w.store.failSet = null
  w.store.put('orbits', 'nonsense')
  assert.deepEqual((await w.start().orbits()).order, ['beacon', 'atlas'])
  w.store.put('orbits', { v: 2, day: 'x' })
  assert.deepEqual((await w.start().orbits()).order, ['beacon', 'atlas'])
  assert.deepEqual(w.store.all().orbits, { v: 2, day: 'x' })
})
