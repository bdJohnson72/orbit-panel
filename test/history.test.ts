// The persistent history (src/history.ts) against a store that behaves and refuses as Orca's own does (helpers/orca-store.ts). A "restart"
// here is a second openHistory over the same store: nothing in memory survives.
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'

import { COUNT_DAYS, DETAIL_DAYS, addDays, dayOf, openHistory } from '../src/history.ts'
import type { Finish } from '../src/history.ts'
import { FILE_MAX, VALUE_MAX, orcaStore } from './helpers/orca-store.ts'
import type { OrcaStore } from './helpers/orca-store.ts'

const TZ = process.env.TZ
afterEach(() => {
  if (TZ === undefined) delete process.env.TZ
  else process.env.TZ = TZ
})

const at = (s: string): number => new Date(s).getTime()
const START = at('2026-12-22T08:00:00')
const fin = (id: string, when: number, o: Partial<Finish> = {}): Finish => ({ id, at: when, outcome: 'done', title: `Task ${id}`, project: { id: 'shop', name: 'Shop' }, bot: { id: 'b1', name: 'Mail Watch' }, ...o })

/** One worker's life: a history over `store` with a clock the test moves. */
function life(store: OrcaStore, start = START) {
  const c = { now: start }
  const logs: string[] = []
  const h = openHistory(store, { now: () => c.now, log: (m) => void logs.push(m) })
  return { h, c, logs }
}

test('a finish is kept with its day, time, outcome, id, project, bot and title, and read back after a restart', async () => {
  const store = orcaStore()
  const a = life(store)
  await a.h.load()
  assert.equal(a.h.summary().total, 0)
  a.c.now = START + 60_000
  const added = await a.h.record([fin('w:1', START + 50_000), fin('a:s1', START + 55_000, { outcome: 'failed', bot: null, project: null, title: 'Fix\tthe  "login"\nbug' })])
  assert.deepEqual(added.map((f) => f.id), ['w:1', 'a:s1'])
  const b = life(store, START + 120_000)
  await b.h.load()
  assert.deepEqual(b.h.day('2026-12-22'), [fin('w:1', START + 50_000), fin('a:s1', START + 55_000, { outcome: 'failed', bot: null, project: null, title: 'Fix the "login" bug' })])
  assert.deepEqual(b.h.summary(), { day: '2026-12-22', today: 2, total: 2, failed: 1, since: '2026-12-22', note: '' })
})

test('the same finish counts once: twice in one call, again later, and after two restarts', async () => {
  const store = orcaStore()
  const a = life(store)
  await a.h.load()
  await a.h.record([fin('w:1', START + 1), fin('w:1', START + 1)])
  await a.h.record([fin('w:1', START + 1)])
  for (let i = 1; i <= 2; i++) {
    const b = life(store, START + i * 60_000)
    await b.h.load()
    assert.deepEqual(await b.h.record([fin('w:1', START + 1)]), [], `restart ${i}`)
    assert.equal(b.h.summary().total, 1, `restart ${i}`)
  }
})

test('two calls at once do not lose or double a finish', async () => {
  const store = orcaStore()
  const a = life(store)
  await Promise.all([a.h.record([fin('w:1', START + 1)]), a.h.record([fin('w:1', START + 1), fin('w:2', START + 2)]), a.h.record([fin('w:3', START + 3)])])
  const b = life(store)
  await b.h.load()
  assert.equal(b.h.summary().total, 3)
})

test('a later finish of the same id on its own day updates it (failed, then done); on another day it changes nothing', async () => {
  const store = orcaStore()
  const a = life(store)
  await a.h.load()
  await a.h.record([fin('a:s', START + 1, { outcome: 'failed' })])
  a.c.now = START + 10_000
  assert.deepEqual(await a.h.record([fin('a:s', START + 9_000, { title: 'Second try' })]), [])
  assert.deepEqual(a.h.day('2026-12-22').map((f) => [f.outcome, f.at, f.title]), [['done', START + 9_000, 'Second try']])
  assert.equal(a.h.summary().failed, 0)
  a.c.now = START + 86_400_000
  await a.h.record([fin('a:s', a.c.now, { outcome: 'failed' })])
  assert.equal(a.h.summary().total, 1)
  assert.equal(a.h.summary().today, 0)
})

test('an agent known to be a worker counts as that worker, also after a restart', async () => {
  const store = orcaStore()
  const a = life(store)
  await a.h.load()
  await a.h.record([fin('w:1', START + 1)])
  await a.h.alias('w:1', 'a:s9')
  const b = life(store, START + 60_000)
  await b.h.load()
  assert.equal(b.h.knows('a:s9'), true)
  assert.deepEqual(await b.h.record([fin('a:s9', START + 50_000)]), [])
  assert.deepEqual(b.h.day('2026-12-22').map((f) => f.id), ['w:1'])
})

test('nothing from before the history began is counted', async () => {
  const a = life(orcaStore())
  await a.h.load()
  assert.deepEqual(await a.h.record([fin('w:old', START - 1)]), [])
  assert.equal(a.h.summary().total, 0)
})

// ---------------------------------------------------------------- days
test('midnight: a finish belongs to the local day it ended on, not the day it was seen, and "today" starts again', async () => {
  process.env.TZ = 'America/New_York'
  const a = life(orcaStore(), at('2026-12-22T22:00:00'))
  await a.h.load()
  a.c.now = at('2026-12-23T00:00:30')
  await a.h.record([fin('w:1', at('2026-12-22T23:59:59')), fin('w:2', at('2026-12-23T00:00:00'))])
  assert.deepEqual(a.h.day('2026-12-22').map((f) => f.id), ['w:1'])
  assert.deepEqual(a.h.day('2026-12-23').map((f) => f.id), ['w:2'])
  assert.deepEqual([a.h.summary().day, a.h.summary().today, a.h.summary().total], ['2026-12-23', 1, 2])
})

test('daylight saving: the 25 hour and the 23 hour day are one day each, and day steps never skip or repeat', async () => {
  process.env.TZ = 'America/New_York'
  // 2026-11-01 ends daylight saving (01:30 happens twice); 2027-03-14 starts it (02:00 to 03:00 does not happen)
  assert.equal(dayOf(Date.UTC(2026, 10, 1, 5, 30)), '2026-11-01') // 01:30 EDT
  assert.equal(dayOf(Date.UTC(2026, 10, 1, 6, 30)), '2026-11-01') // 01:30 EST, an hour later
  assert.equal(dayOf(Date.UTC(2026, 10, 2, 4, 59)), '2026-11-01') // 23:59 EST, 24 h 59 min after midnight
  assert.equal(dayOf(Date.UTC(2026, 10, 2, 5, 0)), '2026-11-02')
  assert.equal(dayOf(Date.UTC(2027, 2, 15, 3, 59)), '2027-03-14') // 23:59 EDT on the short day
  assert.equal(dayOf(Date.UTC(2027, 2, 15, 4, 0)), '2027-03-15')
  assert.equal(addDays('2026-11-02', -1), '2026-11-01')
  assert.equal(addDays('2026-11-01', 1), '2026-11-02')
  assert.equal(addDays('2027-03-14', 1), '2027-03-15')
  assert.equal(addDays('2027-03-01', -1), '2027-02-28')
  const a = life(orcaStore(), at('2026-11-01T00:00:00'))
  await a.h.load()
  a.c.now = Date.UTC(2026, 10, 2, 4, 59)
  await a.h.record([fin('w:1', Date.UTC(2026, 10, 1, 5, 30)), fin('w:2', Date.UTC(2026, 10, 1, 6, 30)), fin('w:3', a.c.now)])
  assert.equal(a.h.summary().today, 3)
})

test('a day already written keeps its name when the computer changes time zone', async () => {
  process.env.TZ = 'America/New_York'
  const store = orcaStore()
  const a = life(store, at('2026-12-22T22:00:00'))
  await a.h.load()
  await a.h.record([fin('w:1', a.c.now)])
  process.env.TZ = 'Asia/Tokyo'
  const b = life(store, a.c.now + 60_000)
  await b.h.load()
  assert.deepEqual(b.h.day('2026-12-22').map((f) => f.id), ['w:1'])
  assert.deepEqual(await b.h.record([fin('w:1', a.c.now)]), [])
  assert.equal(b.h.summary().total, 1)
})

// ---------------------------------------------------------------- bounds
test('retention: days past the limit fold to counts, their detail goes, the totals stay, and their finishes cannot come back', async () => {
  const store = orcaStore()
  const a = life(store)
  await a.h.load()
  await a.h.record([fin('w:1', START + 1), fin('w:2', START + 2, { outcome: 'failed' })])
  a.c.now = START + (DETAIL_DAYS - 1) * 86_400_000
  await a.h.record([fin('w:3', a.c.now)])
  assert.equal(a.h.day('2026-12-22').length, 2) // still inside the limit
  a.c.now = START + DETAIL_DAYS * 86_400_000
  await a.h.record([fin('w:4', a.c.now)])
  assert.deepEqual(a.h.day('2026-12-22'), [])
  assert.equal('history.2026-12-22' in store.all(), false)
  assert.deepEqual(a.h.counts().get('2026-12-22'), [1, 1])
  const b = life(store, a.c.now)
  await b.h.load()
  assert.deepEqual(await b.h.record([fin('w:1', START + 1)]), [])
  assert.deepEqual([b.h.summary().total, b.h.summary().failed], [4, 1])
})

test('retention: per-day counts past their own limit fold into one lifetime number', async () => {
  const store = orcaStore()
  const a = life(store)
  await a.h.load()
  await a.h.record([fin('w:1', START + 1)])
  a.c.now = START + (COUNT_DAYS + 1) * 86_400_000
  await a.h.record([fin('w:2', a.c.now)])
  assert.equal(a.h.counts().has('2026-12-22'), false)
  const b = life(store, a.c.now)
  await b.h.load()
  await b.h.record([fin('w:3', a.c.now)])
  assert.equal(b.h.summary().total, 3)
  assert.equal(b.h.summary().since, '2026-12-22')
})

test('a heavy year (100 finishes a day, long titles) stays far inside Orca\'s real limits', async () => {
  const store = orcaStore({ config: {}, outcomes: {} })
  const c = { now: START }
  const h = openHistory(store, { now: () => c.now, log: (m) => assert.fail(m) })
  await h.load()
  for (let d = 0; d < 365; d++) {
    c.now = START + d * 86_400_000 + 3_600_000
    await h.record(Array.from({ length: 100 }, (_, i) => fin(`w:ctx_${String(d * 100 + i).padStart(12, '0')}`, c.now - i, { title: `A worker title of the longest length Orbit keeps, number ${i} `.padEnd(120, 'x'), project: { id: `837e25bb-8dc1-47ba-a26d-c796c5c4d79${i % 8}`, name: `project-name-${i % 8}` }, bot: { id: `2185541b-69f3-407f-bd8f-5742b638d82${i % 6}`, name: `Bot name ${i % 6}` } })))
  }
  assert.equal(h.summary().total, 36_500)
  const biggest = Math.max(...Object.entries(store.all()).filter(([k]) => k.startsWith('history')).map(([, v]) => Buffer.byteLength(JSON.stringify(v))))
  console.log(`heavy year: storage.json ${store.bytes()} bytes of ${FILE_MAX}, biggest value ${biggest} of ${VALUE_MAX}`)
  assert.ok(store.bytes() < FILE_MAX / 5, `${store.bytes()}`)
  assert.ok(biggest < VALUE_MAX / 5, `${biggest}`)
})

test('a day too big for one value drops its oldest titles and still counts every finish once', async () => {
  const store = orcaStore()
  const a = life(store)
  await a.h.load()
  a.c.now = START + 3_600_000
  const many = Array.from({ length: 3000 }, (_, i) => fin(`w:ctx_${String(i).padStart(12, '0')}`, START + i, { title: '界'.repeat(80) }))
  await a.h.record(many)
  assert.deepEqual(a.logs, [])
  const b = life(store, a.c.now)
  await b.h.load()
  assert.equal(b.h.summary().total, 3000)
  assert.deepEqual(await b.h.record(many), [])
  const day = b.h.day('2026-12-22')
  assert.equal(day[0].title, '')
  assert.equal(day[2999].title, '界'.repeat(80))
})

// ---------------------------------------------------------------- safety
test('a write that fails keeps the finish in memory, says so once, and is written when the store takes it again', async () => {
  const store = orcaStore()
  const a = life(store)
  await a.h.load()
  store.failSet = `storage exceeds ${FILE_MAX} bytes`
  assert.equal((await a.h.record([fin('w:1', START + 1)])).length, 1)
  await a.h.record([fin('w:2', START + 2)])
  await a.h.flush()
  assert.equal(a.h.summary().total, 2)
  assert.equal(a.logs.length, 1, a.logs.join('\n'))
  assert.match(a.h.summary().note, /not saved/)
  store.failSet = null
  await a.h.flush()
  assert.equal(a.h.summary().note, '')
  const b = life(store)
  await b.h.load()
  assert.equal(b.h.summary().total, 2)
})

test('a store that cannot be read at the start loses nothing: the good history is joined, never replaced', async () => {
  const store = orcaStore()
  const a = life(store)
  await a.h.load()
  await a.h.record([fin('w:1', START + 1), fin('w:2', START + 2)])
  for (const how of ['failGet', 'unreadable'] as const) {
    store[how] = true
    const b = life(store, START + 60_000)
    await b.h.load()
    await b.h.record([fin(`w:${how}`, START + 60_000)])
    store[how] = false
    await b.h.flush()
    const c = life(store, START + 70_000)
    await c.h.load()
    assert.deepEqual(['w:1', 'w:2', `w:${how}`].filter((id) => !c.h.knows(id)), [], how)
    assert.equal(c.h.summary().since, '2026-12-22')
  }
  const d = life(store)
  await d.h.load()
  assert.equal(d.h.summary().total, 4)
})

test('a damaged day is set aside, its count stays, the readable finishes stay, and the day goes on', async () => {
  const store = orcaStore()
  const a = life(store)
  await a.h.load()
  a.c.now = START + 1000
  await a.h.record([fin('w:1', START + 1), fin('w:2', START + 2), fin('w:3', START + 3, { outcome: 'failed' })])
  const good = store.all()['history.2026-12-22']
  store.put('history.2026-12-22', { ...good, items: [good.items[0], 42, 'garbage'] })
  const b = life(store, START + 60_000)
  await b.h.load()
  assert.deepEqual([b.h.summary().total, b.h.summary().failed], [3, 1])
  assert.deepEqual(b.h.day('2026-12-22').map((f) => f.id), ['w:1'])
  assert.match(b.h.summary().note, /could not be read/)
  assert.deepEqual(await b.h.record([fin('w:2', START + 2)]), [], 'one still on screen from before the damage is not counted again')
  b.c.now = START + 70_000
  await b.h.record([fin('w:4', START + 69_000)])
  assert.deepEqual(store.all()['history.damaged.2026-12-22'].items[1], 42)
  const c = life(store, START + 71_000)
  await c.h.load()
  assert.equal(c.h.summary().total, 4)
})

test('a value damaged while Orbit runs is set aside before it is written over, and nothing is lost', async () => {
  const store = orcaStore()
  const a = life(store)
  await a.h.load()
  a.c.now = START + 1000
  await a.h.record([fin('w:1', START + 1)])
  store.put('history', 'broken')
  store.put('history.2026-12-22', [0])
  await a.h.record([fin('w:2', START + 2)])
  assert.equal(store.all()['history.damaged.main'], 'broken')
  assert.deepEqual(store.all()['history.damaged.2026-12-22'], [0])
  const b = life(store, START + 2000)
  await b.h.load()
  assert.equal(b.h.summary().total, 2)
})

test('a failure learned a moment after the finish corrects it; the reverse never happens', async () => {
  const a = life(orcaStore())
  await a.h.load()
  await a.h.record([fin('a:s', START)])
  await a.h.record([fin('a:s', START, { outcome: 'failed' })])
  await a.h.record([fin('a:s', START)])
  assert.deepEqual([a.h.summary().total, a.h.summary().failed], [1, 1])
})

test('a day that is no record at all keeps its count too', async () => {
  const store = orcaStore()
  const a = life(store)
  await a.h.load()
  a.c.now = START + 1000
  await a.h.record([fin('w:1', START + 1), fin('w:2', START + 2)])
  store.put('history.2026-12-22', 'oops')
  const b = life(store, START + 60_000)
  await b.h.load()
  assert.equal(b.h.summary().total, 2)
  await b.h.record([fin('w:3', START + 60_000)])
  assert.equal(store.all()['history.damaged.2026-12-22'], 'oops')
  const c = life(store, START + 61_000)
  await c.h.load()
  assert.equal(c.h.summary().total, 3)
})

for (const [name, bad] of [['a string', 'oops'], ['an array', [1]], ['no version', { days: {} }], ['days of the wrong shape', { v: 1, since: START, before: [0, 0], days: { '2026-12-22': 'x' } }], ['missing', undefined]] as const) {
  test(`a damaged main record (${name}) is set aside and rebuilt from its daily copy and the days`, async () => {
    const store = orcaStore()
    const a = life(store)
    await a.h.load()
    await a.h.record([fin('w:1', START + 1)])
    a.c.now = START + (DETAIL_DAYS + 2) * 86_400_000 // the first day is now only a count
    await a.h.record([fin('w:2', a.c.now)])
    a.c.now += 86_400_000
    await a.h.record([fin('w:3', a.c.now), fin('w:4', a.c.now)])
    if (bad === undefined) await store.delete('history')
    else store.put('history', bad)
    const b = life(store, a.c.now + 1000)
    await b.h.load()
    assert.equal(b.h.summary().total, 4)
    assert.equal(b.h.summary().since, '2026-12-22')
    await b.h.record([fin('w:5', a.c.now + 500)])
    if (bad !== undefined) assert.deepEqual(store.all()['history.damaged.main'], bad)
    const c = life(store, a.c.now + 2000)
    await c.h.load()
    assert.equal(c.h.summary().total, 5)
  })
}

test('a record from a newer Orbit is left as it is: nothing shown, nothing written', async () => {
  const newer = { v: 99, anything: true }
  const store = orcaStore({ history: newer })
  const a = life(store)
  await a.h.load()
  await a.h.record([fin('w:1', START + 1)])
  await a.h.flush()
  assert.deepEqual(store.all(), { history: newer })
  assert.equal(a.h.summary().total, 0)
  assert.match(a.h.summary().note, /newer/)
})

test('migration: an older record is stepped up one version at a time and written in the new shape', async () => {
  const store = orcaStore({ history: { v: -1, began: START } })
  const steps = { [-1]: (r: any) => ({ v: 0, start: r.began }), 0: (r: any) => ({ v: 1, since: r.start, before: [5, 1], days: {} }) }
  const h = openHistory(store, { now: () => START + 1000, log() {}, steps })
  await h.load()
  assert.deepEqual([h.summary().total, h.summary().failed], [6, 1])
  await h.record([fin('w:1', START + 1)])
  assert.equal(store.all().history.v, 1)
  assert.equal(store.all().history.before[0], 5)
})

test('a migration that throws is damage: the old record is set aside, not lost', async () => {
  const old = { v: 0, x: 1 }
  const store = orcaStore({ history: old })
  const h = openHistory(store, { now: () => START, log() {}, steps: { 0: () => { throw new Error('bug') } } })
  await h.load()
  await h.record([fin('w:1', START)])
  assert.deepEqual(store.all()['history.damaged.main'], old)
  assert.equal(h.summary().total, 1)
})

// ---------------------------------------------------------------- clear
test('clear removes every history key and nothing else, and what is still on screen is not counted again', async () => {
  const store = orcaStore({ config: { tilt: 50 }, 'history.damaged.main': 'x' })
  const a = life(store)
  await a.h.load()
  a.c.now = START + 5000
  await a.h.record([fin('w:1', START + 1)])
  assert.equal(await a.h.clear(), true)
  assert.deepEqual(Object.keys(store.all()).sort(), ['config', 'history'])
  assert.deepEqual(store.all().config, { tilt: 50 })
  assert.equal(a.h.summary().total, 0)
  assert.deepEqual(await a.h.record([fin('w:1', START + 1)]), [])
  a.c.now = START + 9000
  await a.h.record([fin('w:2', START + 8000)])
  const b = life(store, START + 10_000)
  await b.h.load()
  assert.equal(b.h.summary().total, 1)
})

test('a clear the store refuses says so and leaves the history', async () => {
  const store = orcaStore()
  const a = life(store)
  await a.h.load()
  await a.h.record([fin('w:1', START + 1)])
  store.failSet = 'no'
  assert.equal(await a.h.clear(), false)
  assert.equal(a.h.summary().total, 1)
  store.failSet = null
  const b = life(store)
  await b.h.load()
  assert.equal(b.h.summary().total, 1)
})
