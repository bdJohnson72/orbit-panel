// Which body is under the pointer (panel/pick.js), on hand-built discs: the live layout keeps planets apart, so it rarely overlaps them.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'

type C = { x: number; y: number; r: number; reach: number; rank: number; z: number; ref: string }
const { pick } = createRequire(import.meta.url)('../panel/pick.js') as { pick: (c: C[], x: number, y: number, tilted: boolean) => C | null }
const T = createRequire(import.meta.url)('../panel/tilt.js') as { project: (x: number, y: number, a: number) => { x: number; y: number; z: number } }

// Two planets of radius 20 px on the plane, one behind the other; at the angle their discs overlap on screen.
function pair(deg: number) {
  const a = (deg * Math.PI) / 180
  const r = 20
  const body = (ref: string, y: number): C => {
    const p = T.project(0, y, a)
    return { x: 200, y: 300 + p.y, r, reach: r + 3, rank: 2, z: p.z, ref }
  }
  const gap = (1.2 * r) / Math.cos(a) // 1.2 r apart on screen
  return [body('back', -60), body('front', -60 + gap)]
}

for (const deg of [30, 45, 65]) {
  test(`at ${deg} degrees the planet in front is picked where it covers the one behind, even nearer the back one's centre`, () => {
    const [back, front] = pair(deg)
    assert.ok(front.z > back.z)
    // a point between the centres, nearer the back planet's centre, inside both discs
    const px = 200
    const py = back.y + 0.45 * (front.y - back.y)
    assert.ok(Math.hypot(px - front.x, py - front.y) <= front.r && Math.hypot(px - back.x, py - back.y) <= back.r)
    assert.equal(pick([back, front], px, py, true)?.ref, 'front')
    assert.equal(pick([front, back], px, py, true)?.ref, 'front') // list order does not matter
    // where only the back planet shows (its far edge), it is still picked
    assert.equal(pick([back, front], px, back.y - 0.8 * back.r, true)?.ref, 'back')
    // bad control: a pick that ignores the view angle takes the nearer centre, the planet behind
    assert.equal(pick([back, front], px, py, false)?.ref, 'back')
  })
}

test('top-down: the nearest centre wins, an agent dot by a 2 px margin per rank, as before the view angle', () => {
  const planet: C = { x: 100, y: 100, r: 20, reach: 23, rank: 2, z: 0, ref: 'planet' }
  const dot: C = { x: 110, y: 100, r: 3, reach: 9, rank: 0, z: 0, ref: 'dot' }
  assert.equal(pick([planet, dot], 106, 100, false)?.ref, 'dot') // 4 px from the dot, 6 from the planet
  assert.equal(pick([planet, dot], 101, 100, false)?.ref, 'planet')
  assert.equal(pick([planet, dot], 104, 100, false)?.ref, 'dot') // 6 + 0 against 4 + 4: the rank margin
  assert.equal(pick([planet, dot], 102, 100, false)?.ref, 'planet') // 8 + 0 against 2 + 4
  assert.equal(pick([planet, dot], 300, 300, false), null)
  // at 0 degrees every depth is 0, so "tilted" changes nothing
  for (const x of [101, 103, 106, 125]) assert.equal(pick([planet, dot], x, 100, true)?.ref, pick([planet, dot], x, 100, false)?.ref)
})

test('tilted: an agent dot behind a planet is not picked through the planet; one in front of it is', () => {
  const planet: C = { x: 100, y: 100, r: 20, reach: 23, rank: 2, z: 0, ref: 'planet' }
  const behind: C = { x: 104, y: 98, r: 3, reach: 9, rank: 0, z: -5, ref: 'dot' }
  const before: C = { ...behind, z: 5 }
  assert.equal(pick([planet, behind], 104, 98, true)?.ref, 'planet')
  assert.equal(pick([planet, before], 104, 98, true)?.ref, 'dot')
  assert.equal(pick([planet, behind], 104, 98, false)?.ref, 'dot') // control: top-down keeps the dot's margin
})
