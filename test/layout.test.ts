// The one layout pass's solver (panel/layout.js) on its own: pure, under node. Each rule of the one test (inside the panel, on nothing
// placed before it, over the band it sweeps in a step) with the case that would break it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'

const L = createRequire(import.meta.url)('../panel/layout.js')

const box = (w: number, h: number) => (x: number, y: number) => [{ b: [x - w / 2, y - h / 2, x + w / 2, y + h / 2] }]
const disc = (r: number) => (x: number, y: number) => [{ c: [x, y, r] }]
const PANEL = [0, 0, 400, 300]

test('an item takes its first spot when it fits', () => {
  const m = L.solve({ panel: PANEL, fixed: [], items: [{ id: 'a', spots: [[100, 100], [200, 200]], parts: box(40, 20) }] })
  assert.deepEqual([m.get('a').x, m.get('a').y, m.get('a').clear], [100, 100, true])
})

test('a spot on a fixed shape is passed over for the next one that fits', () => {
  const m = L.solve({ panel: PANEL, fixed: [{ c: [100, 100, 30], owner: 'p' }], items: [{ id: 'a', spots: [[100, 100], [100, 150]], parts: box(40, 20) }] })
  assert.deepEqual([m.get('a').x, m.get('a').y], [100, 150])
})

test('an item placed earlier is in the way of a later one, whatever kind either is', () => {
  const m = L.solve({ panel: PANEL, fixed: [], items: [{ id: 'bot', spots: [[200, 150]], parts: disc(20) }, { id: 'name', spots: [[200, 160], [200, 200]], parts: box(60, 16), label: true }] })
  assert.deepEqual([m.get('name').x, m.get('name').y], [200, 200])
})

test('shapes of one owner never block each other (a bot and its own badge)', () => {
  const m = L.solve({ panel: PANEL, fixed: [{ c: [100, 100, 20], owner: 'bot:a' }], items: [{ id: 'badge', owner: 'bot:a', spots: [[110, 100]], parts: disc(8) }] })
  assert.deepEqual([m.get('badge').x, m.get('badge').clear], [110, true])
})

test('the edge tab (only: labels) blocks a label and lets a body pass under it', () => {
  const tab = { b: [0, 100, 26, 228], only: 'labels', owner: 'chrome' }
  const m = L.solve({ panel: PANEL, fixed: [tab], items: [{ id: 'bot', spots: [[20, 150]], parts: disc(10) }, { id: 'lab', label: true, spots: [[20, 190], [80, 190]], parts: box(30, 14) }] })
  assert.deepEqual([m.get('bot').x, m.get('lab').x], [20, 80])
})

test('the step: a spot clear at its start but crossed by a moving planet during the step is not taken', () => {
  // a planet 60 px left of the spot moves 80 px right over the step; the label does not move with it
  const fixed = [{ c: [100, 100, 10], v: [80, 0], owner: 'p' }]
  const items = [{ id: 'lab', label: true, spots: [[160, 100], [160, 140]], parts: box(30, 14) }]
  const m = L.solve({ panel: PANEL, fixed, items })
  assert.deepEqual([m.get('lab').x, m.get('lab').y], [160, 140])
  // bad control: the same with no motion takes the first spot
  const still = L.solve({ panel: PANEL, fixed: [{ c: [100, 100, 10], owner: 'p' }], items })
  assert.deepEqual([still.get('lab').x, still.get('lab').y], [160, 100])
})

test('the step: a label moving with its planet (the same v) is checked against it at rest, so it may sit right under it', () => {
  const m = L.solve({ panel: PANEL, fixed: [{ c: [100, 100, 10], v: [80, 0], owner: 'p' }], items: [{ id: 'lab', label: true, v: [80, 0], spots: [[100, 122]], parts: box(30, 14) }] })
  assert.deepEqual([m.get('lab').y, m.get('lab').clear], [122, true])
})

test('a spot past the edge is tried pulled back inside, so nothing needs a clamp of its own', () => {
  const m = L.solve({ panel: PANEL, fixed: [], items: [{ id: 'lab', edge: 6, spots: [[10, 100]], parts: box(60, 14) }] })
  assert.deepEqual([m.get('lab').x, m.get('lab').clear], [36, true])
})

test('reach: what must stay inside may be more than what blocks (a working bot\'s halo)', () => {
  const m = L.solve({ panel: PANEL, fixed: [], items: [{ id: 'bot', spots: [[30, 150]], parts: disc(10), reach: disc(40) }] })
  assert.deepEqual([m.get('bot').x, m.get('bot').clear], [40, true])
})

test('optional: with no spot that fits it is not shown; otherwise it takes the spot that lands least', () => {
  const fixed = [{ b: [0, 0, 400, 300], owner: 'wall' }]
  const opt = L.solve({ panel: PANEL, fixed, items: [{ id: 'a', optional: true, spots: [[100, 100]], parts: box(10, 10) }] })
  assert.equal(opt.get('a').shown, false)
  const two = L.solve({ panel: PANEL, fixed: [{ c: [100, 100, 20], owner: 'p' }], items: [{ id: 'a', spots: [[100, 100], [100, 125]], parts: disc(10) }] })
  assert.deepEqual([two.get('a').y, two.get('a').clear, two.get('a').shown], [125, false, true])
})

test('faults: the same test over a finished layout', () => {
  assert.deepEqual(L.faults([{ id: 'a', owner: 'a', c: [10, 10, 5] }, { id: 'b', owner: 'b', c: [14, 10, 5] }, { id: 'c', owner: 'c', b: [390, 0, 410, 10] }], PANEL), [['a', 'b'], ['c', 'edge']])
})

// ---------------------------------------------------------------- a label's distance (2026-12-21)
const word = (id: string, w: number, more = {}) => ({ id, spots: [[0, 20], [0, 60]], parts: (x: number, y: number) => [{ b: [x - w / 2, y - 5, x + w / 2, y + 5] }], ...more })
const bot = [{ c: [0, 0, 10] }]
test('near and short: a label whose near spot only its short form fits takes the short form there; one that fits near stays whole', () => {
  const wall = { b: [15, 10, 40, 30] } // beside the near spot: the long form (60 wide) lands on it, the short one (20) does not
  const it = word('a', 60, { near: { of: bot, px: 20 }, short: { spots: [[0, 20], [0, 60]], parts: word('', 20).parts } })
  const r = L.solve({ panel: null, fixed: [wall], items: [it] }).get('a')
  assert.deepEqual([r.y, r.short, r.far], [20, true, false])
  const free = L.solve({ panel: null, fixed: [], items: [it] }).get('a')
  assert.deepEqual([free.y, free.short, free.far], [20, false, false])
})
test('near and short: with no near spot for either form it is far (the panel draws its line); a label with no short form says so too', () => {
  const wall = { b: [-40, 10, 40, 30] }
  const r = L.solve({ panel: null, fixed: [wall], items: [word('a', 60, { near: { of: bot, px: 20 }, short: { spots: [[0, 60]], parts: word('', 20).parts } }), word('b', 20, { spots: [[0, 90]], near: { of: bot, px: 20 } })] })
  assert.deepEqual([r.get('a').short, r.get('a').far], [true, true])
  assert.deepEqual([r.get('b').short, r.get('b').far], [false, true])
})
test('an item that must show and lands on something goes first once, when that leaves fewer such items', () => {
  // a (rank 1) takes the only spot b (rank 2) has; a has another
  const a = word('a', 20, { rank: 1 })
  const b = word('b', 20, { rank: 2, spots: [[0, 20]] })
  const r = L.solve({ panel: null, fixed: [], items: [a, b] })
  assert.deepEqual([r.get('a').y, r.get('b').y, r.get('a').clear, r.get('b').clear], [60, 20, true, true])
})
test('weight: with no clear spot, the item takes the one over a plain dot, never the one over an amber one', () => {
  const amber = { c: [0, 20, 6], only: 'labels', dot: true, weight: 1000 }
  const plain = { c: [0, 60, 6], only: 'labels', dot: true, weight: 0.02 }
  const r = L.solve({ panel: null, fixed: [amber, plain], items: [word('a', 20, { label: true })] }).get('a')
  assert.deepEqual([r.y, r.clear], [60, false])
})
test('line: a spot whose thin line would cross a dot gives way to one whose line does not', () => {
  const dot = { c: [0, 40, 6], only: 'labels', dot: true, weight: 1000 }
  const it = word('a', 20, { label: true, spots: [[0, 90], [90, 0]], near: { of: bot, px: 20, from: [0, 0, 10] } })
  const r = L.solve({ panel: null, fixed: [dot], items: [it] }).get('a')
  assert.deepEqual([r.x, r.far], [90, true])
})
test('inset: a scale that would push a rim ring past the box is cut to the one that just holds it; a smaller one stays', () => {
  assert.equal(L.inset(1, 220, 159, 20), 1)
  assert.ok(Math.abs(L.inset(1.31, 220, 159, 20) * 159 + 20 - 220) < 1e-9)
})
test('a spot its gap from a shape, give or take a rounding error or a hair, is clear (a label sat a whole row out for 0.04 px of a wing tip)', () => {
  for (const at of [468.13, 639.7, 0.1 + 0.2]) {
    const r = L.solve({ panel: null, fixed: [{ c: [at, at, 17.34] }], items: [{ id: 'a', gap: 2, label: true, spots: [[at, at + 17.3 + 2 + 11.5], [at, at + 60]], parts: (x: number, y: number) => [{ b: [x - 50, y - 11.5, x + 50, y + 11.5] }] }] }).get('a')
    assert.ok(r.y < at + 40, String(r.y - at))
  }
})
