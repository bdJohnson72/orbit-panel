// "Nothing needs you" and dusk (docs/DESIGN.md, next idea 2): the calm clock in panel/score.js, pure, from the waiting count alone.
// quietSince: when the last wait ended (or the panel first saw nothing waiting). dayStart: the first wait after a break of 30 min or more.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'

const require = createRequire(import.meta.url)
const { calm, calmView, CALM } = require('../panel/score.js')

const MIN = 60_000
// feed a list of [minute, waiting] steps through the reducer; return the last state
function run(steps: Array<[number, number]>) {
  let s = null
  for (const [m, n] of steps) s = calm(s, n, m * MIN)
  return s
}

test('the thresholds are the design numbers: 10 min quiet, 90 min of deciding, a 30 min break', () => {
  assert.equal(CALM.QUIET_MS, 10 * MIN)
  assert.equal(CALM.DUSK_MS, 90 * MIN)
  assert.equal(CALM.BREAK_MS, 30 * MIN)
})

test('nothing needs you: shows with how long once nothing has waited for 10 min (control: at 9 min it does not)', () => {
  const s9 = run([[0, 2], [5, 0], [14, 0]])
  assert.equal(calmView(s9, 14 * MIN).quiet, null)
  const s10 = run([[0, 2], [5, 0], [15, 0]])
  assert.equal(calmView(s10, 15 * MIN).quiet, 10 * MIN)
  assert.equal(calmView(s10, 27 * MIN).quiet, 22 * MIN)
})

test('a new wait ends the quiet at once', () => {
  const s = run([[0, 0], [20, 0], [21, 1]])
  assert.equal(calmView(s, 21 * MIN).quiet, null)
  assert.equal(s.quietSince, null)
})

test('the panel opening with nothing waiting starts the quiet then', () => {
  const s = run([[100, 0], [111, 0]])
  assert.equal(calmView(s, 111 * MIN).quiet, 11 * MIN)
})

test('dusk: no warmth before 90 min of deciding, a gentle warmth after, full by 2 h (control: 89 min is still 0)', () => {
  const steady: Array<[number, number]> = []
  for (let m = 0; m <= 150; m += 5) steady.push([m, m % 20 < 10 ? 1 : 0]) // waits come and go, never a 30 min break
  const at = (min: number) => calmView(run(steady.filter(([m]) => m <= min)), min * MIN).dusk
  assert.equal(at(85), 0)
  assert.equal(calmView(run(steady.filter(([m]) => m <= 85)), 89 * MIN).dusk, 0)
  assert.ok(at(95) > 0 && at(95) < 0.5, 'warmth comes in gently: ' + at(95))
  assert.equal(at(150), 1)
})

test('a break of 30 min with nothing waiting resets dusk; the next wait starts a new day of deciding', () => {
  const s = run([[0, 1], [60, 1], [100, 0]])
  assert.ok(calmView(s, 110 * MIN).dusk > 0, 'still dusk 10 min into the quiet')
  assert.equal(calmView(s, 130 * MIN).dusk, 0, 'a 30 min break: the warmth is gone')
  const back = calm(s, 1, 131 * MIN)
  assert.equal(back.dayStart, 131 * MIN)
  assert.equal(calmView(back, 131 * MIN).dusk, 0)
})

test('no wait at all today: no dusk however long the panel is open', () => {
  const s = run([[0, 0], [200, 0]])
  assert.equal(calmView(s, 200 * MIN).dusk, 0)
})
