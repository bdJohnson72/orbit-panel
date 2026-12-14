// The view angle's projection (panel/tilt.js): a point on the orbit plane to the screen, at an angle away from top-down.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'

import { VIEW_ANGLE_MAX } from '../src/config.ts'

type P = { x: number; y: number; z: number }
const T = createRequire(import.meta.url)('../panel/tilt.js') as { project: (x: number, y: number, a: number) => P; radOf: (d: unknown) => number; MAX_DEG: number }
const deg = (d: number) => (d * Math.PI) / 180
const PTS = [[0, 0], [12.5, -40.25], [-151.9, 152], [3e-7, -1e-9], [-0, 88.125]]

test('at 0 degrees a point is exactly where it was (top-down), with no depth', () => {
  for (const [x, y] of PTS) {
    const p = T.project(x, y, 0)
    assert.ok(Object.is(p.x, x) && Object.is(p.y, y), `${x},${y}`)
    assert.equal(p.z, 0)
  }
})

test('tipped: x stays, the height shrinks by cos(angle) and the depth is sin(angle) x height, larger nearer the viewer', () => {
  for (const d of [30, 45, 65]) {
    const p = T.project(10, 100, deg(d))
    assert.equal(p.x, 10)
    assert.ok(Math.abs(p.y - 100 * Math.cos(deg(d))) < 1e-9)
    assert.ok(Math.abs(p.z - 100 * Math.sin(deg(d))) < 1e-9)
    assert.ok(T.project(0, 50, deg(d)).z > T.project(0, -50, deg(d)).z) // the lower half of the sky is the near half
  }
  // an orbit narrows as the angle grows
  const h = [0, 30, 45, 65].map((d) => T.project(0, 100, deg(d)).y)
  for (let i = 1; i < h.length; i++) assert.ok(h[i] < h[i - 1])
})

test('the setting in degrees: 0..65, anything else is top-down; the same end as the config merge', () => {
  assert.equal(T.MAX_DEG, VIEW_ANGLE_MAX)
  assert.equal(T.radOf(0), 0)
  assert.ok(Math.abs(T.radOf(45) - deg(45)) < 1e-12)
  assert.ok(Math.abs(T.radOf(90) - deg(65)) < 1e-12)
  for (const bad of [-5, 'x', null, undefined, NaN, {}]) assert.equal(T.radOf(bad), 0)
})
