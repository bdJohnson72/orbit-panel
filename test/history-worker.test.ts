// The history as the real worker keeps it (src/worker.ts, src/finishes.ts): a stub Orca with a stub CLI, Orca's own storage rules
// (helpers/orca-store.ts), and restarts. A worker restart is a second activate over the same store; an Orca restart is that plus new
// terminal ids and forgotten outcomes. Ids, names and paths are invented; the CLI shapes are the real ones (read 2026-12-22).
import assert from 'node:assert/strict'
import { after, test } from 'node:test'

import activate, { deactivate } from '../src/worker.ts'
import { dayOf } from '../src/history.ts'
import { orcaStore } from './helpers/orca-store.ts'
import type { OrcaStore } from './helpers/orca-store.ts'

after(() => deactivate())

const MIN = 60_000
const REPO = '/trees/shop'
type Link = { ref: string; title: string; startedAt: number | null; settledAt: number | null; state: string }
type Item = { number: number; status: string; updatedAt: number; links: Link[]; bot?: string }

/** Orca as the test sets it: change its fields, then start (or start again) a worker over it. */
function world(store: OrcaStore = orcaStore({ config: {} })) {
  const w = {
    store,
    now: Date.now() - 60 * MIN,
    items: [] as Item[],
    homes: {} as Record<string, string>, // dispatch id -> worktree path, as worker-list names it
    active: [] as string[],
    agents: {} as Record<string, any[]>,
    workspaces: [
      { id: 'w-a', name: 'feature-a', path: `${REPO}/a`, projectId: 'shop', branch: 'a' },
      { id: 'w-b', name: 'feature-b', path: `${REPO}/b`, projectId: 'shop', branch: 'b' },
      { id: 'w-hid', name: 'secret', path: '/trees/hidden/x', projectId: 'hid', branch: 'x' }
    ] as any[],
    cli: 'ok' as 'ok' | 'down' | 'absent',
    calls: [] as string[][],
    start() {
      const handlers = new Map<string, (i: unknown) => Promise<any>>()
      const events = new Map<string, (p: any) => unknown>()
      const posts: any[] = []
      const logs: string[] = []
      const projects = [
        { id: 'shop', name: 'Shop', path: '/work/shop', hidden: false },
        { id: 'hid', name: 'Hidden', path: '/work/hidden', hidden: true }
      ]
      const orca: any = {
        log: (m: string) => void logs.push(m),
        storage: w.store,
        host: {
          call: async (m: string, p: any) => {
            if (m === 'project.list') return { projects }
            if (m === 'workspace.list') return { workspaces: w.workspaces }
            if (m === 'agents.list') return { agents: (w.agents[p.workspaceId] ?? []).map((a) => ({ terminalId: null, title: null, agent: 'claude', ...a })) }
            return {}
          }
        },
        events: { on: (n: string, h: (p: any) => unknown) => void events.set(n, h) },
        panels: { handle: (n: string, h: any) => void handlers.set(n, h), post: (n: string, d: any) => void (n === 'orbit.snapshot' && posts.push(d)) }
      }
      const ok = (result: unknown) => ({ code: 0, stdout: JSON.stringify({ ok: true, result }) })
      const botExec = async (_f: string, a: string[]) => {
        w.calls.push(a)
        if (w.cli === 'absent') return { code: 'ENOENT', stdout: '' }
        if (w.cli === 'down') return { code: 1, stdout: '' }
        const opt = (k: string) => (a.includes(k) ? a[a.indexOf(k) + 1] : null)
        if (a[0] === 'bot' && a[1] === 'list') return ok({ bots: [{ id: 'b1', name: 'Mail Watch', agent: 'claude', chats: { count: 1 } }, { id: 'b2', name: 'Notes', agent: 'claude', chats: { count: 1 } }], unreachable: [] })
        if (a[0] === 'bot' && a[1] === 'chats') return ok({ bot: 'x', chats: [] })
        if (a[0] === 'bot' && a[1] === 'item') {
          const mine = w.items.filter((i) => (i.bot ?? 'Mail Watch') === opt('--bot')).sort((x, y) => y.updatedAt - x.updatedAt)
          const counts: Record<string, number> = {}
          for (const i of mine) counts[i.status] = (counts[i.status] ?? 0) + 1
          const closed = (i: Item) => i.status === 'done' || i.status === 'canceled'
          const list = mine.filter((i) => (opt('--status') ? closed(i) : !closed(i)))
          const from = Number(opt('--cursor') ?? 0)
          const n = Math.min(2, Number(opt('--limit') ?? 50)) // two a page, so paging is always walked
          const page = opt('--status') ? list.slice(from, from + n) : list
          return ok({ counts, items: page.map(({ bot: _b, ...i }) => ({ ...i, links: i.links.map((l) => ({ kind: 'dispatch', ...l })) })), ...(opt('--status') && from + n < list.length ? { nextCursor: String(from + n) } : {}) })
        }
        if (a[1] === 'worker-list') {
          const ids = opt('--terminal-state') ? w.active : Object.keys(w.homes)
          return ok({ workers: ids.map((id) => ({ dispatchId: id, liveness: w.active.includes(id) ? 'live' : 'exited', workspace: w.homes[id] ? `shop::${w.homes[id]}` : '' })) })
        }
        return { code: 1, stdout: '' }
      }
      deactivate() // the worker before it has stopped
      activate(orca, { now: () => w.now, botBins: ['fake-orca'], botExec, botsDir: '/none', findTranscript: async () => null, projectRoots: ['/none'], todoAdapters: [] })
      const call = (n: string, i: unknown = {}) => (handlers.get(n) as (i: unknown) => Promise<any>)(i)
      return {
        call,
        posts,
        logs,
        event: (p: any) => events.get('agent.status.changed')?.(p),
        /** One round: the bot poll, then a full look at every agent, as the timers and events do. */
        async look() {
          await call('orbit.decide.poll')
          const s = await call('orbit.snapshot', { full: true })
          await call('orbit.bots.get') // the first build starts a poll of its own: over before the test changes anything
          await call('orbit.history.get')
          return s
        },
        history: (day?: string) => call('orbit.history.get', day ? { day } : {}),
        ids: async () => (await call('orbit.history.get', { day: dayOf(w.now) })).items.map((f: any) => f.id)
      }
    }
  }
  return w
}
const worker = (ref: string, startedAt: number, settledAt: number | null, state = 'completed', title = `job ${ref}`): Link => ({ ref, title, startedAt, settledAt, state })

test('a worker is recorded once: repeated polls and snapshots, two worker restarts, then an Orca restart', async () => {
  const w = world()
  let o = w.start()
  await o.look()
  w.items = [{ number: 1, status: 'in_progress', updatedAt: w.now, links: [worker('ctx_1', w.now, null, 'working', 'Fix the form')] }]
  w.homes = { ctx_1: `${REPO}/a` }
  w.active = ['ctx_1']
  w.agents = { 'w-a': [{ state: 'working', stateStartedAt: w.now, sessionId: 's-1' }] }
  await o.look()
  assert.deepEqual(await o.ids(), [])
  w.now += 5 * MIN
  w.items[0].links = [worker('ctx_1', w.now - 5 * MIN, w.now - 1000, 'completed', 'Fix the form')]
  w.active = []
  w.agents = { 'w-a': [{ state: 'done', stateStartedAt: w.now - 500, sessionId: 's-1' }] } // its own agent: the same finish
  for (let i = 0; i < 3; i++) await o.look()
  const { items } = await o.history(dayOf(w.now))
  assert.deepEqual(items, [{ id: 'w:ctx_1', at: w.now - 1000, outcome: 'done', title: 'Fix the form', project: { id: 'shop', name: 'Shop' }, bot: { id: 'b1', name: 'Mail Watch' } }])
  for (let i = 0; i < 2; i++) {
    w.now += MIN
    o = w.start()
    await o.look()
    assert.deepEqual(await o.ids(), ['w:ctx_1'], `restart ${i + 1}`)
  }
  // Orca restarts: the item is closed, the agent is asleep and listed with another terminal, and later it answers a question in its chat
  w.items[0].status = 'done'
  w.homes = {}
  w.agents = { 'w-a': [{ state: 'done', stateStartedAt: w.now + 2 * MIN, sessionId: 's-1', terminalId: 't-new' }] }
  w.now += 3 * MIN
  o = w.start()
  await o.look()
  assert.deepEqual(await o.ids(), ['w:ctx_1'])
  assert.equal((await o.history()).summary.total, 1)
})

test('an agent no bot started is recorded once by its session, through repeats and restarts, with the title its card shows', async () => {
  const w = world()
  let o = w.start()
  await o.look()
  w.now += MIN
  w.agents = { 'w-b': [{ state: 'done', stateStartedAt: w.now - 100, sessionId: 's-2', title: 'term title', task: { title: 'Write the docs' } }] }
  await o.look()
  w.now += MIN
  await o.look()
  for (let i = 0; i < 2; i++) {
    o = w.start()
    await o.look()
  }
  assert.deepEqual((await o.history(dayOf(w.now))).items, [{ id: 'a:s-2', at: w.now - MIN - 100, outcome: 'done', title: 'Write the docs', project: { id: 'shop', name: 'Shop' }, bot: null }])
})

test('outcomes: a failure is failed; an agent stopped by a person and a stopped worker did not finish; a last turn\'s outcome is not this one\'s', async () => {
  const w = world()
  const o = w.start()
  await o.look()
  w.now = Date.now() // events are stamped with the real clock
  const done = (id: string) => ({ state: 'done', stateStartedAt: w.now - 100, sessionId: id })
  w.agents = { 'w-b': [done('s-ok'), done('s-bad'), done('s-esc')] }
  for (const [id, outcome] of [['s-ok', 'success'], ['s-bad', 'failure'], ['s-esc', 'interruption']]) await o.event({ sessionId: id, workspaceListId: 'w-b', state: 'done', mainAgent: { state: 'done', outcome, stateStartedAt: w.now - 100 } })
  w.items = [{ number: 1, status: 'in_progress', updatedAt: w.now, links: [worker('ctx_f', w.now - MIN, w.now - 50, 'failed'), worker('ctx_s', w.now - MIN, w.now - 40, 'stopped'), { ref: 'ctx_m', title: 'gone', startedAt: null, settledAt: null, state: 'missing' }] }]
  await o.look()
  const items = (await o.history(dayOf(w.now))).items
  assert.deepEqual(items.map((f: any) => [f.id, f.outcome]).sort(), [['a:s-bad', 'failed'], ['a:s-ok', 'done'], ['w:ctx_f', 'failed']])
  // s-bad works again and ends while Orbit hears nothing: the old failure is not this turn's
  w.now += 10 * MIN
  w.agents = { 'w-b': [{ state: 'done', stateStartedAt: w.now - 1, sessionId: 's-bad' }] }
  await o.look()
  assert.equal((await o.history(dayOf(w.now))).items.find((f: any) => f.id === 'a:s-bad').outcome, 'done')
})

test('the gap: what finished while no Orbit ran is found at the next start, with its own time (workers on closed items too, over several pages)', async () => {
  const w = world()
  let o = w.start()
  await o.look()
  deactivate()
  const gone = w.now
  w.now += 50 * MIN
  w.items = Array.from({ length: 5 }, (_, i) => ({ number: i, status: 'done', updatedAt: gone + (i + 2) * MIN, links: [worker(`ctx_${i}`, gone + i * MIN, gone + (i + 1) * MIN)] }))
  w.items.push({ number: 9, status: 'done', updatedAt: gone - 90 * MIN, links: [worker('ctx_before', gone - 100 * MIN, gone - 95 * MIN)] }) // older than the history
  w.items.push({ number: 10, status: 'done', updatedAt: gone + 4 * MIN, bot: 'Notes', links: [worker('ctx_0', gone, gone + MIN)] }) // one worker on two bots' items
  w.homes = { ctx_1: '/trees/hidden/x' }
  w.agents = { 'w-b': [{ state: 'done', stateStartedAt: gone + 10 * MIN, sessionId: 's-gap' }] }
  o = w.start()
  await o.look()
  const { items } = await o.history(dayOf(gone + 10 * MIN))
  assert.deepEqual(new Set(items.map((f: any) => f.id)), new Set(['w:ctx_0', 'w:ctx_1', 'w:ctx_2', 'w:ctx_3', 'w:ctx_4', 'a:s-gap']))
  assert.equal(items.find((f: any) => f.id === 'w:ctx_3').at, gone + 4 * MIN)
  assert.deepEqual(items.find((f: any) => f.id === 'w:ctx_1').project, { id: 'hid', name: 'Hidden' }) // hidden in the sidebar, still that bot's worker
})

test('a worker whose item closes between two polls, or before the worker itself ends, is still recorded', async () => {
  const w = world()
  const o = w.start()
  await o.look()
  w.now += MIN
  const l = worker('ctx_q', w.now - 100, null, 'working')
  w.items = [{ number: 1, status: 'done', updatedAt: w.now, links: [l] }]
  await o.look()
  assert.deepEqual(await o.ids(), [])
  w.now += MIN
  Object.assign(l, { settledAt: w.now - 5, state: 'completed' }) // the item itself does not change
  await o.look()
  assert.deepEqual(await o.ids(), ['w:ctx_q'])
  const n = w.calls.filter((a) => a.includes('--status')).length
  await o.look()
  await o.look()
  assert.equal(w.calls.filter((a) => a.includes('--status')).length, n, 'closed items are not read again when nothing closed')
})

test('a worker\'s agent seen done before the poll knows the worker waits for that poll, and counts as the worker', async () => {
  const w = world()
  const o = w.start()
  await o.look()
  w.now += MIN
  w.agents = { 'w-a': [{ state: 'done', stateStartedAt: w.now - 10, sessionId: 's-q' }] }
  await o.call('orbit.snapshot', { full: true })
  assert.deepEqual(await o.ids(), [])
  w.now += 10
  w.items = [{ number: 1, status: 'in_progress', updatedAt: w.now, links: [worker('ctx_q', w.now - 5000, w.now - 100)] }]
  w.homes = { ctx_q: `${REPO}/a` }
  await o.look()
  assert.deepEqual(await o.ids(), ['w:ctx_q'])
})

test('a worker that ended its turn to ask something has not finished', async () => {
  const w = world()
  const o = w.start()
  await o.look()
  w.now += MIN
  w.items = [{ number: 1, status: 'in_progress', updatedAt: w.now, links: [worker('ctx_q', w.now - 5000, null, 'working')] }]
  w.homes = { ctx_q: `${REPO}/a` }
  w.active = ['ctx_q']
  w.agents = { 'w-a': [{ state: 'done', stateStartedAt: w.now - 10, sessionId: 's-q' }] }
  await o.look()
  w.now += 20 * MIN
  await o.look()
  assert.deepEqual(await o.ids(), [])
})

test('a person\'s own agent in a worktree where a worker ran before is not that worker: it counts', async () => {
  const w = world()
  const o = w.start()
  await o.look()
  w.now += 90 * MIN
  w.items = [{ number: 1, status: 'in_progress', updatedAt: w.now, links: [worker('ctx_old', w.now - 80 * MIN, w.now - 60 * MIN)] }]
  w.homes = { ctx_old: `${REPO}/a` }
  w.agents = { 'w-a': [{ state: 'done', stateStartedAt: w.now - 10, sessionId: 's-mine' }] }
  await o.look()
  assert.deepEqual((await o.ids()).sort(), ['a:s-mine', 'w:ctx_old'])
})

test('a store that refuses is tried again by the poll, not by every build', async () => {
  const w = world()
  const o = w.start()
  await o.look()
  w.now += MIN
  w.store.failSet = 'full'
  w.agents = { 'w-b': [{ state: 'done', stateStartedAt: w.now - 10, sessionId: 's-1' }] }
  await o.look()
  await o.look()
  let tries = 0
  const set = w.store.set
  w.store.set = async (k: string, v: unknown) => (tries++, set(k, v))
  for (let i = 0; i < 5; i++) await o.call('orbit.snapshot', { full: true })
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(tries, 0)
  await o.call('orbit.decide.poll')
  assert.ok(tries > 0)
})

for (const cli of ['absent', 'off', 'down'] as const) {
  test(`agents are recorded with the CLI ${cli} (down: after a wait, in case the finish is a bot's worker)`, async () => {
    const w = world(orcaStore({ config: cli === 'off' ? { bots: false } : {} }))
    if (cli !== 'off') w.cli = cli
    const o = w.start()
    await o.look()
    w.now += MIN
    w.agents = { 'w-a': [{ state: 'done', stateStartedAt: w.now - 10, sessionId: 's-1' }] }
    await o.look()
    if (cli === 'down') {
      assert.deepEqual(await o.ids(), [])
      w.now += 11 * MIN
      await o.look()
    }
    assert.deepEqual(await o.ids(), ['a:s-1'])
  })
}

test('an agent in a project hidden in Orca, or unchecked in Orbit, is not recorded', async () => {
  const w = world(orcaStore({ config: { hiddenProjects: ['shop'] } }))
  const o = w.start()
  await o.look()
  w.now += MIN
  const a = (id: string) => [{ state: 'done', stateStartedAt: w.now - 10, sessionId: id }]
  w.agents = { 'w-a': a('s-1'), 'w-hid': a('s-2') }
  await o.look()
  assert.equal((await o.history()).summary.total, 0)
})

test('the snapshot carries the counts, null while nothing is recorded, and one is posted when a finish is added', async () => {
  const w = world()
  const o = w.start()
  assert.equal((await o.look()).history, null)
  w.now += MIN
  w.items = [{ number: 1, status: 'in_progress', updatedAt: w.now, links: [worker('ctx_1', w.now - 50, w.now - 10)] }]
  o.posts.length = 0
  await o.call('orbit.decide.poll')
  assert.deepEqual(o.posts.at(-1)?.history, { day: dayOf(w.now), today: 1, total: 1, failed: 0, since: dayOf(w.now), note: '' })
})

test('a full, refusing or unreadable store, and a damaged record, never break the sky', async () => {
  for (const how of ['failSet', 'failGet', 'unreadable', 'damaged'] as const) {
    const w = world()
    if (how === 'damaged') w.store.put('history', { v: 1, days: 7 })
    let o = w.start()
    await o.look()
    w.now += MIN
    if (how === 'failSet') w.store.failSet = 'storage exceeds 5242880 bytes'
    if (how === 'unreadable') w.store.unreadable = true
    if (how === 'failGet') w.store.failGet = true
    w.items = [{ number: 1, status: 'in_progress', updatedAt: w.now, links: [worker('ctx_1', w.now - 50, w.now - 10)] }]
    w.agents = { 'w-b': [{ state: 'blocked', stateStartedAt: w.now, sessionId: 's-n' }] }
    const s = await o.look()
    assert.equal(s.needs.length, 1, how)
    assert.equal(s.planets[0].name, 'Shop', how)
    assert.equal(s.history.today, 1, how)
    w.store.failSet = null
    w.store.unreadable = w.store.failGet = false
    await o.look()
    o = w.start()
    await o.look()
    assert.deepEqual(await o.ids(), ['w:ctx_1'], how)
  }
  // a store whose every read throws at the start: the settings cannot load either way, so only the history's own reads are failed here
  const w = world()
  const get = w.store.get
  w.store.get = async (k: string) => {
    if (k.startsWith('history')) throw new Error('host call failed')
    return get(k)
  }
  const s = await w.start().look()
  assert.equal(s.planets[0].name, 'Shop')
})

test('clear needs its confirm, empties the history, posts it, and what is still on screen does not come back', async () => {
  const w = world()
  const o = w.start()
  await o.look()
  w.now += MIN
  w.items = [{ number: 1, status: 'in_progress', updatedAt: w.now, links: [worker('ctx_1', w.now - 50, w.now - 10)] }]
  await o.look()
  assert.equal((await o.call('orbit.history.clear', {})).ok, false)
  assert.equal((await o.history()).summary.total, 1)
  const config = JSON.stringify(w.store.all().config)
  assert.equal((await o.call('orbit.history.clear', { confirm: true })).ok, true)
  assert.equal(o.posts.at(-1).history, null)
  await o.look()
  assert.equal((await o.history()).summary.total, 0)
  assert.equal(JSON.stringify(w.store.all().config), config)
  w.store.failSet = 'no'
  assert.equal((await o.call('orbit.history.clear', { confirm: true })).ok, false)
})
