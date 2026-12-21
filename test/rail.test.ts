// Concept 3 (Designer, picked 2026-12-18): the system fills the left of a big panel and an "Out working" rail on the right names every
// worker a bot sent out. panel/rail.js is the pure half (no DOM): which cards, which rows, where each row sits, and how the sky fits.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'

const R = createRequire(import.meta.url)('../panel/rail.js')

const T = 1_000_000
const astro = (id: string, planet: string, state = 'working', since = T - 60_000) => ({ id, label: 'task ' + id, state, since, workspaceId: 'ws-' + id, planet, project: planet.slice(2), terminalId: 'term-' + id })
const bot = (id: string, name: string, astronauts: unknown[], state = 'working') => ({ id, name, kind: 'station', state, since: T - 240_000, astronauts })

test('cards: one card per project with workers out, every worker once, in its bot order; a bot with none adds nothing', () => {
  const bots = [
    bot('sf', 'Atlas', [astro('a1', 'p:sf'), astro('a2', 'p:sf'), astro('a3', 'p:sf')]),
    bot('ds', 'Scout', [astro('b1', 'p:ops'), astro('b2', 'p:sf')]),
    bot('idle', 'Relay', [], 'idle')
  ]
  const planets = new Map([['p:sf', 'Atlas'], ['p:ops', 'Harbor']])
  const cards = R.cards(bots, (id: string) => planets.get(id) ?? null)
  assert.deepEqual(cards.map((c: any) => [c.planet, c.name, c.bots, c.workers.map((w: any) => w.id)]), [
    ['p:sf', 'Atlas', ['Atlas', 'Scout'], ['a1', 'a2', 'a3', 'b2']],
    ['p:ops', 'Harbor', ['Scout'], ['b1']]
  ])
  assert.deepEqual(cards[0].workers[3], { id: 'b2', label: 'task b2', state: 'working', since: T - 60_000, terminalId: 'term-b2', workspaceId: 'ws-b2', bot: 'Scout', botId: 'ds', todo: null })
  assert.equal(cards[0].since, T - 60_000) // the earliest live worker of the card
})

test('cards: a worker whose project is not drawn has no card (it stays a moon round its bot); a done one is listed, after the live', () => {
  const bots = [bot('sf', 'Atlas', [astro('d', 'p:sf', 'done', T - 5_000), astro('gone', 'p:hidden'), astro('a', 'p:sf', 'needs-you')])]
  const cards = R.cards(bots, (id: string) => (id === 'p:sf' ? 'Atlas' : null))
  assert.deepEqual(cards.map((c: any) => c.workers.map((w: any) => [w.id, w.state])), [[['a', 'needs-you'], ['d', 'done']]])
  assert.equal(R.workersOut(cards), 1) // the header counts live workers only
})

// The Beads trial (2026-12-21): a worker in a worktree whose project the sky does not draw (hidden in Orca's sidebar) comes as
// bots[].offSky (planet null, project its project's name). It is no astronaut and no cable, but the rail still names it, with its list.
test('cards: an off-sky worker gets a card named for its project, its row carrying its to-do list; no cable, and the header counts it', () => {
  const todo = { source: 'beads', items: [{ id: 'orb-lra.9', text: 'Claimed', state: 'now', added: null }], nowSince: T - 1000, finishedAt: null }
  const off = { id: 'w9', label: 'Beads trial', state: 'working', since: T - 60_000, progressAt: T - 1000, workspaceId: 'repo-1::/x/hammerhead', planet: null, project: 'orbit-panel', terminalId: 't-9', todo }
  const bots = [{ ...bot('mm', 'Mod Maker', [astro('a', 'p:sf')]), offSky: [off] }]
  const cards = R.cards(bots, (id: string) => (id === 'p:sf' ? 'Atlas' : null))
  assert.deepEqual(cards.map((c: any) => [c.planet, c.name, c.offSky === true, c.workers.map((w: any) => w.id)]), [['p:sf', 'Atlas', false, ['a']], ['off:orbit-panel', 'orbit-panel', true, ['w9']]])
  assert.deepEqual(cards[1].workers[0].todo, todo)
  assert.equal(R.workersOut(cards), 2)
  assert.deepEqual(R.cables(bots, (id: string) => id === 'p:sf').map((c: any) => [c.planet, c.n]), [['p:sf', 1]])
})

test('cables: one per bot, to the drawn planet with most of its live workers, counting all its live drawn workers; none for done-only', () => {
  const bots = [
    bot('sf', 'Atlas', [astro('b', 'p:ops'), astro('a1', 'p:sf'), astro('a2', 'p:sf'), astro('d', 'p:sf', 'done')]),
    bot('old', 'Old', [astro('d2', 'p:sf', 'done')], 'idle')
  ]
  assert.deepEqual(R.cables(bots, () => true), [{ bot: 'sf', planet: 'p:sf', n: 3, stuck: 0 }])
  assert.deepEqual(R.cables(bots, (id: string) => id !== 'p:sf'), [{ bot: 'sf', planet: 'p:ops', n: 1, stuck: 0 }])
})

// The sky before concept 3 (orbit.js resize): an ellipse no wider than it is tall, fitted to the short side of the whole panel.
const VIEW = 336
const REACH = 152
const oldFit = (w: number, h: number) => {
  const ky = Math.min(1.35, Math.max(1, (h / w) * 0.84))
  const sx = Math.min(w / VIEW, h / (VIEW * ky))
  return { sx, sy: sx * ky }
}
// How much of the system's own box the bezel (REACH) fills on screen; flat: how much the view angle flattens the plane (tilt.js).
const fill = (f: any, w: number, h: number, flat: number) => ({ x: (REACH * f.sx) / ((w - f.railW) / 2), y: (REACH * f.sy * flat) / (h / 2) })

test('fit: a sidebar (400-800 px) is drawn exactly as before, with the rail behind a toggle', () => {
  for (const [w, h] of [[360, 640], [440, 900], [600, 900], [800, 1000], [832, 954]])
    for (const flat of [1, 0.64]) {
      const f = R.fit(w, h, flat, true)
      assert.equal(f.docked, false, `${w}`)
      assert.equal(f.railW, 0)
      assert.equal(f.cx, w / 2)
      const o = oldFit(w, h)
      assert.ok(Math.abs(f.sx - o.sx) < 1e-9 && Math.abs(f.sy - o.sy) < 1e-9, `${w}x${h}`)
    }
})

test('fit: a big monitor docks the rail at about a third and fills the rest edge to edge, at any view angle (old fit: about half the height)', () => {
  for (const [w, h] of [[1920, 1000], [1600, 900], [1100, 800]])
    for (const flat of [1, Math.cos((50 * Math.PI) / 180)]) {
      const f = R.fit(w, h, flat, true)
      assert.equal(f.docked, true)
      assert.ok(f.railW >= w * 0.25 && f.railW <= w * 0.36, `rail ${f.railW} of ${w}`)
      assert.equal(f.cx, (w - f.railW) / 2)
      const k = fill(f, w, h, flat)
      assert.ok(k.x <= 0.92 && k.y <= 0.92, `${w}x${h} ${flat}: ${JSON.stringify(k)} spills`)
      assert.ok(Math.max(k.x, k.y) >= 0.85 && Math.min(k.x, k.y) >= 0.6, `${w}x${h} ${flat}: ${JSON.stringify(k)} leaves the box empty`)
    }
  // bad control: today's fit on the same 1920x1000 panel at 50 degrees fills the height about half and runs under the rail
  const o = oldFit(1920, 1000)
  const k = fill({ ...o, railW: 0 }, 1920, 1000, Math.cos((50 * Math.PI) / 180))
  assert.ok(k.y < 0.6, JSON.stringify(k))
})

test('fit: with the bot ring off there is no rail, and a wide panel still fills its width', () => {
  const f = R.fit(1920, 1000, 1, false)
  assert.equal(f.docked, false)
  assert.equal(f.railW, 0)
  assert.ok((REACH * f.sy) / 500 >= 0.85, `${f.sy}`)
})

// Every row's box in the laid-out rail: [worker id, top, bottom]
const rowsOf = (L: any) => L.cards.flatMap((c: any) => c.rows.map((r: any) => [r.id, r.y, r.y + r.h]))
/** Two rows share space, or a worker in the cards has no row, or has two: the rail's two failure modes. */
function railFaults(cs: any[], L: any): string[] {
  const out: string[] = []
  const rows = rowsOf(L)
  const want = cs.flatMap((c: any) => c.workers.map((w: any) => w.id))
  for (const id of want) {
    const n = rows.filter((r: any) => r[0] === id).length
    if (n !== 1) out.push(`${id} has ${n} rows`)
  }
  for (let i = 0; i < rows.length; i++)
    for (let j = i + 1; j < rows.length; j++) if (rows[i][1] < rows[j][2] && rows[j][1] < rows[i][2]) out.push(`${rows[i][0]} and ${rows[j][0]} overlap`)
  for (const c of L.cards) for (const r of c.rows) if (r.y < c.y || r.y + r.h > c.y + c.h) out.push(`${r.id} outside its card`)
  return out
}
const busy = () => {
  const bots = [
    bot('sf', 'Atlas', ['a1', 'a2', 'a3', 'a4', 'a5'].map((id) => astro(id, 'p:sf'))),
    bot('ds', 'Scout', [astro('b1', 'p:ops'), astro('b2', 'p:ops'), astro('b3', 'p:sf', 'done')])
  ]
  return R.cards(bots, (id: string) => ({ 'p:sf': 'Atlas', 'p:ops': 'Harbor' })[id] ?? null)
}

test('layout: every worker on one planet gets its own row, no two rows share space, each inside its card, cards stacked', () => {
  const cs = busy()
  const L = R.layout(cs)
  assert.deepEqual(railFaults(cs, L), [])
  assert.equal(rowsOf(L).length, 8)
  for (let i = 1; i < L.cards.length; i++) assert.ok(L.cards[i].y >= L.cards[i - 1].y + L.cards[i - 1].h)
  assert.ok(L.h >= L.cards[L.cards.length - 1].y + L.cards[L.cards.length - 1].h)
})

test('bad controls: rows that ignore their index share one spot, and a layout keyed by bot drops a worker; both are caught', () => {
  const cs = busy()
  const L = R.layout(cs)
  const same = { ...L, cards: L.cards.map((c: any) => ({ ...c, rows: c.rows.map((r: any) => ({ ...r, y: c.rows[0].y })) })) }
  assert.ok(railFaults(cs, same).some((f) => f.includes('overlap')))
  const byBot = { ...L, cards: L.cards.map((c: any) => ({ ...c, rows: c.rows.filter((r: any, i: number) => c.rows.findIndex((q: any) => q.bot === r.bot) === i) })) }
  assert.ok(railFaults(cs, byBot).some((f) => f.includes('has 0 rows')))
})

// ---------------------------------------------------------------- stuck workers (the slack cable, 2026-12-19)
// A worker is stuck when it is working and its progressAt (src/bots.ts: the newest transcript write, status change or start) is the gear's
// "Stuck after" (20 min by default) or more ago. needs-you and done are never stuck: a wait is the person's, not the worker's.
const MIN = 60_000
const quietFor = (id: string, planet: string, mins: number, state = 'working') => ({ ...astro(id, planet, state, T - 90 * MIN), progressAt: T - mins * MIN })

test('stuck: working with no progress for 20 min or more; quiet ms is how long; needs-you, done and a fresh one are not', () => {
  assert.equal(R.quietOf(quietFor('a', 'p:x', 42), T, 20 * MIN), 42 * MIN)
  assert.equal(R.quietOf(quietFor('b', 'p:x', 20), T, 20 * MIN), 20 * MIN)
  assert.equal(R.quietOf(quietFor('c', 'p:x', 19), T, 20 * MIN), null)
  assert.equal(R.quietOf(quietFor('d', 'p:x', 60, 'needs-you'), T, 20 * MIN), null)
  assert.equal(R.quietOf(quietFor('e', 'p:x', 60, 'done'), T, 20 * MIN), null)
  assert.equal(R.quietOf(quietFor('f', 'p:x', 42), T, 45 * MIN), null) // the setting moves the line
  assert.equal(R.quietOf(astro('g', 'p:x', 'working', T - 30 * MIN), T, 20 * MIN), 30 * MIN) // no progressAt (an older worker): its start
})

test('cards: a stuck row moves to the top of its card with its quiet time; the rest keep their order', () => {
  const bots = [bot('sf', 'Atlas', [quietFor('a1', 'p:sf', 2), quietFor('a2', 'p:sf', 5), quietFor('a3', 'p:sf', 31)])]
  const cs = R.cards(bots, () => 'Atlas', T, 20 * MIN)
  assert.deepEqual(cs[0].workers.map((w: any) => [w.id, w.quiet ?? null]), [['a3', 31 * MIN], ['a1', null], ['a2', null]])
})

test('cables: each counts its stuck workers; stuckBots lists every stuck worker with its bot (docked ones too), longest first', () => {
  const bots = [
    bot('q', 'Tally', [quietFor('q1', 'p:mem', 42)]),
    { ...bot('sf', 'Atlas', [quietFor('s1', 'p:sf', 31), quietFor('s2', 'p:sf', 1)]), projects: [{ id: 'sf', name: 'Atlas', planet: 'p:sf' }] }
  ]
  const cs = R.cables(bots, () => true, T, 20 * MIN)
  assert.deepEqual(cs.map((c: any) => [c.bot, c.n, c.stuck]), [['q', 1, 1]]) // Atlas is docked at home: no cable
  assert.deepEqual(R.stuckBots(bots, T, 20 * MIN).map((s: any) => [s.bot, s.id, s.quiet]), [['q', 'q1', 42 * MIN], ['sf', 's1', 31 * MIN]])
})
