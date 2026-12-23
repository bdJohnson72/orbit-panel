import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'

// panel/field.js is a classic browser script that also exports for node.
const { separate, sepOf } = createRequire(import.meta.url)('../panel/field.js') as {
  separate: (b: P[], o?: { ky?: number; gap?: number; center?: { x: number; y: number } }) => { dx: number; dy: number }[]
  sepOf: (d: number, D: number, W: number) => number
}
type P = { x: number; y: number; r: number; out?: number; sys?: number; core?: boolean; fixed?: boolean }

const TAU = Math.PI * 2
const GAP = 0.6
const keepOut = (a: P, b: P) => a.r + b.r + GAP * Math.max(a.r, b.r)
const moved = (bodies: P[], ky = 1) => separate(bodies, { ky }).map((o, i) => ({ ...bodies[i], x: bodies[i].x + o.dx, y: bodies[i].y + o.dy }))
const dist = (a: P, b: P, ky = 1) => Math.hypot(a.x - b.x, (a.y - b.y) * ky)
const TOL = 1e-6

// What the build before the field drew: planets at their orbit slots, nothing moved.
const noField = (bodies: P[]) => bodies

// Three planets on three orbits, the way orbit.js lays them out: orbitR, period T, start phase.
const orbits = [
  { id: 'a', orbitR: 90, T: 240, phase0: 0.0, r: 12 },
  { id: 'b', orbitR: 108, T: 262, phase0: 2.4, r: 9 },
  { id: 'c', orbitR: 126, T: 231, phase0: 4.8, r: 15 }
]
const at = (t: number): P[] => orbits.map((o) => ({ x: Math.cos(o.phase0 + (TAU * t) / o.T) * o.orbitR, y: Math.sin(o.phase0 + (TAU * t) / o.T) * o.orbitR, r: o.r }))

test('two planets whose orbit slots coincide end up at least their keep-out distance apart (bad control: no field leaves them on top of each other)', () => {
  const pair: P[] = [{ x: 50, y: 20, r: 12 }, { x: 50, y: 20, r: 9 }]
  assert.equal(dist(noField(pair)[0], noField(pair)[1]), 0) // bad control: the old build puts one on the other
  const out = moved(pair)
  assert.ok(dist(out[0], out[1]) >= keepOut(pair[0], pair[1]) - TOL, `apart by ${dist(out[0], out[1])}, need ${keepOut(pair[0], pair[1])}`)
})

test('the keep-out is measured on screen: with a tall sky (ky 1.3) the clearance still holds', () => {
  const pair: P[] = [{ x: 0, y: 60, r: 14 }, { x: 4, y: 62, r: 14 }]
  const out = moved(pair, 1.3)
  assert.ok(dist(out[0], out[1], 1.3) >= keepOut(pair[0], pair[1]) - TOL)
})

test('three planets in a cluster all clear each other', () => {
  const cluster: P[] = [{ x: 60, y: 10, r: 12 }, { x: 64, y: 14, r: 9 }, { x: 57, y: 16, r: 15 }]
  for (const ky of [1, 1.3]) {
    const out = moved(cluster, ky)
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) assert.ok(dist(out[i], out[j], ky) >= keepOut(cluster[i], cluster[j]) - TOL, `pair ${i},${j} ky ${ky}`)
  }
  const stacked: P[] = [{ x: 30, y: 30, r: 12 }, { x: 30, y: 30, r: 9 }, { x: 30, y: 30, r: 15 }] // all on one spot
  const out = moved(stacked)
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) assert.ok(dist(out[i], out[j]) >= keepOut(stacked[i], stacked[j]) - TOL)
})

test('a lone planet does not move, and neither does one whose neighbours are clear', () => {
  assert.deepEqual(separate([{ x: 40, y: 40, r: 12 }]), [{ dx: 0, dy: 0 }])
  assert.deepEqual(separate([]), [])
  const far: P[] = [{ x: 0, y: 100, r: 12 }, { x: 100, y: 0, r: 12 }, { x: -100, y: 0, r: 12 }]
  assert.deepEqual(separate(far), far.map(() => ({ dx: 0, dy: 0 })))
})

test('deterministic: the same clock in gives the same positions out', () => {
  for (const t of [0, 17.5, 123.4, 500]) {
    assert.deepEqual(separate(at(t), { ky: 1.2 }), separate(at(t), { ky: 1.2 }))
  }
  const a = separate([{ x: 0, y: 0, r: 10 }, { x: 0, y: 0, r: 10 }]) // exactly coincident: still the same answer twice
  assert.deepEqual(a, separate([{ x: 0, y: 0, r: 10 }, { x: 0, y: 0, r: 10 }]))
})

test('it eases: the push grows smoothly as two planets close in, with no jump, and is gone beyond the soft edge', () => {
  const r = 12
  const D = keepOut({ x: 0, y: 0, r }, { x: 0, y: 0, r })
  const W = 0.4 * D
  assert.equal(sepOf(D + W, D, W), D + W) // no push at the soft edge
  assert.equal(sepOf(D + W + 5, D, W), D + W + 5)
  assert.equal(sepOf(D / 3, D, W), D) // pinned at D once inside
  // walk one planet past another along a line and check no step moves a planet by more than the step itself plus a small slope
  let prev: number | null = null
  for (let x = 120; x >= 0; x -= 0.5) {
    const out = moved([{ x: 0, y: 0, r }, { x, y: 3, r }])
    const gap = dist(out[0], out[1])
    assert.ok(gap >= D - TOL)
    if (prev != null) assert.ok(Math.abs(gap - prev) <= 0.5 + 1e-6, `jump of ${gap - prev} at x=${x}`) // the pair's separation is 1-Lipschitz in the walk
    prev = gap
  }
})

test('three real orbits, swept over a long clock: every pair clears at every step, and planets away from a crowd are not moved', () => {
  let touching = 0
  let pushedSome = 0
  for (let t = 0; t < 1200; t += 0.25) {
    const bodies = at(t)
    const out = moved(bodies, 1.25)
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) assert.ok(dist(out[i], out[j], 1.25) >= keepOut(bodies[i], bodies[j]) - TOL, `t=${t} pair ${i},${j}`)
    let any = false
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) if (dist(bodies[i], bodies[j], 1.25) < keepOut(bodies[i], bodies[j])) any = true
    if (any) touching++
    if (separate(bodies, { ky: 1.25 }).some((o) => o.dx !== 0 || o.dy !== 0)) pushedSome++
  }
  assert.ok(touching > 0, 'the sweep never overlapped: the test proves nothing') // bad control: these orbits do collide without the field
  assert.ok(pushedSome >= touching) // the field acts whenever circles overlap (and a little before)
})

test('reduced motion keeps the clearance: still positions are a clock of zero, and the field does not depend on motion', () => {
  // reduced motion freezes every planet at its start phase; the field is a function of positions only
  const still = orbits.map((o) => ({ x: Math.cos(o.phase0) * o.orbitR, y: Math.sin(o.phase0) * o.orbitR, r: o.r }))
  const out = moved(still, 1.25)
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) assert.ok(dist(out[i], out[j], 1.25) >= keepOut(still[i], still[j]) - TOL)
  const crowded: P[] = [{ x: 80, y: 0, r: 12 }, { x: 82, y: 3, r: 9 }, { x: 78, y: -2, r: 15 }] // a crowd at slot zero
  const c = moved(crowded, 1.25)
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) assert.ok(dist(c[i], c[j], 1.25) >= keepOut(crowded[i], crowded[j]) - TOL)
})

// ---------------------------------------------------------------- the star in the middle (core)
const star: P = { x: 0, y: 0, r: 19, core: true }
test('the star: a planet keeps its whole system off it, agents too, and the star never moves (control: the same body without core gives way)', () => {
  for (const ky of [1, 0.6]) {
    const [p, s] = moved([{ x: 20, y: 5, r: 8, out: 30 }, star], ky)
    assert.ok(dist(p, s, ky) >= 30 + 19 - TOL, `${dist(p, s, ky)}`)
    assert.deepEqual([s.x, s.y], [0, 0])
  }
  const [, soft] = moved([{ x: 20, y: 5, r: 8, out: 30 }, { ...star, core: false }])
  assert.ok(Math.hypot(soft.x, soft.y) > 1)
})
test('the star moves nothing that was clear of it: a planet past its system\'s reach and the small easing stays where it is', () => {
  const [p] = moved([{ x: 49 * 1.11, y: 0, r: 8, out: 30 }, star])
  assert.deepEqual([p.x, p.y], [49 * 1.11, 0])
})
test('two planets near the star clear each other and it; out counts only against the star', () => {
  const pair: P[] = [{ x: 30, y: 0, r: 8, out: 20 }, { x: 32, y: 4, r: 8, out: 20 }, star]
  const [a, b, s] = moved(pair)
  assert.ok(dist(a, b) >= keepOut(pair[0], pair[1]) - TOL)
  assert.ok(dist(a, s) >= 39 - TOL && dist(b, s) >= 39 - TOL, `${dist(a, s)} ${dist(b, s)}`)
  const apart = moved([{ x: 100, y: 0, r: 8, out: 40 }, { x: 140, y: 0, r: 8, out: 40 }])
  assert.deepEqual([apart[0].x, apart[1].x], [100, 140])
})

test('two planets with systems keep whole systems apart: agents of one never pass over the other (control: discs alone leave them closer)', () => {
  const pair = (sys?: number): P[] => [{ x: 50, y: 0, r: 13, sys }, { x: 87, y: 2, r: 13, sys }]
  const d = (ps: P[]) => dist(ps[0], ps[1])
  assert.ok(d(moved(pair(23))) >= 46 - TOL, `${d(moved(pair(23)))}`)
  assert.ok(d(moved(pair())) < 45)
  const far: P[] = [{ x: 0, y: 0, r: 13, sys: 23 }, { x: 60, y: 0, r: 13, sys: 23 }]
  assert.ok(Math.abs(d(moved(far)) - 60) < 1e-9, 'clear of each other, neither moves')
  let was = 0
  for (let x = 0.5; x < 80; x += 0.5) {
    const now = d(moved([{ x: 0, y: 0, r: 13, sys: 23 }, { x, y: 0, r: 13, sys: 23 }]))
    assert.ok(now >= was - 1e-9 && (x < 1 || now - was < 0.51), `a jump at ${x}: ${was} to ${now}`)
    was = now
  }
})
