// The burning star's picture (panel/fire.js, "Steady burn", 2026-12-22): three states that look different, from a fixed seed, orange to
// yellow and never red, with a middle the count reads on. Bad controls: a calm star that looks like a waiting one, and an old one that
// looks like a new one.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import vm from 'node:vm'

const Skies = createRequire(import.meta.url)('../panel/skies.js')
const SRC = readFileSync(new URL('../panel/fire.js', import.meta.url), 'utf8')
type Fire = { STATES: Record<string, { reach: number }>; side(r: number, s: string): number; paint(r: number, s: string, out: Uint8ClampedArray, T?: number): Uint8ClampedArray
  LOOP: { s: number; fps: number; keys: number }; at(t: number): { a: number; b: number; w: number; step: number }; film(r: number, s: string): { side: number; done: number; work(out: Uint8ClampedArray, spent: () => boolean): boolean } }
/** The module on its own, as a new page loads it; anything it takes from the page but these is an error. */
function load(from = '', to = ''): Fire {
  assert.ok(SRC.includes(from), `mutation target missing: ${from}`)
  const module: { exports: any } = { exports: {} }
  vm.runInNewContext('delete Math.random; delete globalThis.Date;' + (from ? SRC.split(from).join(to) : SRC), { module })
  return module.exports
}
const R = 29
const FIRE = load()
const picture = (F: Fire, state: string, r = R) => F.paint(r, state, new Uint8ClampedArray(F.side(r, state) ** 2 * 4))
type Px = { d: number; c: number[]; a: number }
const seen = new Map<Fire, Record<string, Px[]>>() // each star is painted once
const pixels = (F: Fire, state: string): Px[] => {
  if (!seen.has(F)) seen.set(F, {})
  return (seen.get(F)![state] ??= read(F, state))
}
const read = (F: Fire, state: string, r = R): Px[] => {
  const p = picture(F, state, r)
  const n = F.side(r, state)
  return Array.from({ length: n * n }, (_, i) => ({ d: Math.hypot((i % n) + 0.5 - n / 2, Math.floor(i / n) + 0.5 - n / 2) / r, c: [...p.slice(i * 4, i * 4 + 3)], a: p[i * 4 + 3] / 255 }))
}
const lin = (v: number) => ((v /= 255), v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const lum = (c: number[]) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2])
const ratio = (a: number[], b: number[]) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length
const ball = (F: Fire, s: string) => pixels(F, s).filter((p) => p.d < 0.95)
/** How much flame stands past the edge: the mean cover between 1.2 and 1.45 radii. */
const flames = (F: Fire, s: string) => mean(pixels(F, s).filter((p) => p.d > 1.2 && p.d < 1.45).map((p) => p.a))
/** The farthest flame that still shows. */
const tip = (F: Fire, s: string) => Math.max(...pixels(F, s).filter((p) => p.a > 0.3).map((p) => p.d))

const calmDiffers = (F: Fire) => {
  const [calm, burn] = [ball(F, 'calm'), ball(F, 'burn')].map((b) => mean(b.map((p) => lum(p.c))))
  assert.ok(calm > burn * 1.8, `calm and waiting look the same: light ${calm.toFixed(2)} and ${burn.toFixed(2)}`)
  assert.ok(ball(F, 'calm').every((p) => p.c[2] >= p.c[0] - 1), 'calm is white, not orange')
  assert.ok(flames(F, 'calm') < flames(F, 'burn') / 2, `calm has flames: ${flames(F, 'calm').toFixed(2)}`)
}
test('nothing waits against something waits: white-hot and nearly without flames, against orange with flames', () => calmDiffers(FIRE))
test('planted failure: a calm star painted as a waiting one fails that test', () => {
  assert.throws(() => calmDiffers(load("const o = STATES[state]\n    const colours = state === 'calm' ? RAMPS.calm : RAMPS.hot", 'const o = { ...STATES.burn, reach: STATES[state].reach }\n    const colours = RAMPS.hot')), /calm and waiting look the same/)
})

const oldDiffers = (F: Fire) => {
  assert.ok(tip(F, 'old') > tip(F, 'burn') + 0.3, `old looks like new: flames to ${tip(F, 'old').toFixed(2)} and ${tip(F, 'burn').toFixed(2)}`)
  assert.ok(flames(F, 'old') > flames(F, 'burn') * 1.4)
  assert.deepEqual(ball(F, 'old').map((p) => p.c), ball(F, 'burn').map((p) => p.c), 'the ball itself is the same')
}
test('one from before today: the same ball, with longer flames', () => oldDiffers(FIRE))
test('planted failure: an old star with a new one\'s flames fails that test', () => {
  assert.throws(() => oldDiffers(load('reach: 2.5, tall: 0.95, near: 3.2', 'reach: 2.5, tall: 0.46, near: 5.5')), /old looks like new/)
})

test('a fixed seed: two pages paint the same star, with no Math.random and no clock to take from (control: another seed, another star)', () => {
  for (const s of ['calm', 'burn', 'old']) assert.deepEqual(picture(load(), s), picture(load(), s))
  assert.notDeepEqual(picture(load(), 'burn'), picture(load('374761393', '374761395'), 'burn'))
})

test('orange to yellow, never red: every px that shows has the hue of fire (control: a red ramp)', () => {
  const hue = ([r, g, b]: number[]) => (60 * (g - b)) / (r - Math.min(g, b) || 1)
  const red = (F: Fire) => ['burn', 'old'].flatMap((s) => pixels(F, s)).filter((p) => p.a > 0.05 && (p.c[0] < p.c[1] || p.c[1] < p.c[2] || hue(p.c) < 15))
  assert.equal(red(FIRE).length, 0)
  assert.ok(red(load('[0, 150, 48, 6], [0.3, 214, 84, 10]', '[0, 150, 10, 6], [0.3, 214, 40, 10]')).length > 0)
})

const PLAIN: Fire = createRequire(import.meta.url)('../panel/fire.js') // the same file outside a vm, where it paints ten times as fast
const countReads = (F: Fire, r: number, sizes = [2, 1, 3]) => {
  // the digits' box, as orbit.js drawCount sets it: 0.8 of the radius high, about 0.6 em a digit wide
  const keys = film(F, 'burn', r)
  const n = F.side(r, 'burn')
  const under = (t: number, digits: number) => {
    const { a, b, w } = F.at(t)
    const v: number[] = []
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (Math.abs(i + 0.5 - n / 2) < r * 0.24 * digits && Math.abs(j + 0.5 - n / 2) < r * 0.3) v.push(ratio(Skies.COL.starInk[0], [0, 1, 2].map((c) => keys[a][(j * n + i) * 4 + c] * (1 - w) + keys[b][(j * n + i) * 4 + c] * w)))
    return v.sort((x, y) => x - y)[Math.floor(v.length * 0.05)]
  }
  for (let f = 0; f < 120; f += r > 50 ? 3 : 1) for (const digits of sizes) { // the large ones on each key and half way between two
    const v = under(f / 15, digits === 3 ? 2.87 : digits) // three are set smaller: 2.3 radii over three digits
    assert.ok(v >= 4.5, `${digits} digits at ${r} px, ${(f / 15).toFixed(2)} s: ${v.toFixed(2)}`)
  }
}
for (const r of [19, 29, 36, 38, 58, 72]) test(`the count reads on the ball it lies on, 4.5 or more without its pale outline, all round the loop: ${r} px, one to three digits`, () => countReads(PLAIN, r))
test('planted failure: the surface as it was painted for the still star goes too dark under two digits as it drifts', () => {
  assert.throws(() => countReads(load('lift: 0.4', 'lift: 0'), 19, [2]), /2 digits at 19 px, [1-9]/)
  assert.deepEqual(Skies.COL.starInk[0], Skies.COL.starInk[1], 'one ink in both skies: the fire is the same in both')
  assert.ok(ratio(Skies.COL.starInk[0], [150, 48, 6]) < 4.5)
})

test('it stays inside its picture: clear at the border, and the ball is as large as asked', () => {
  const F = FIRE
  for (const s of ['calm', 'burn', 'old']) {
    const n = F.side(R, s)
    const p = picture(F, s)
    for (let i = 0; i < n; i++) for (const k of [i, (n - 1) * n + i, i * n, i * n + n - 1]) assert.ok(p[k * 4 + 3] <= 3, `${s}: ${p[k * 4 + 3]} at the border`)
    assert.ok(pixels(F, s).filter((q) => q.d < 0.98).every((q) => q.a === 1))
  }
})

// ---------------------------------------------------------------- the drift (approved 2026-12-22: 8 s, 12 frames a second, the end fades into the start)
/** The loop's key pictures, painted ahead as orbit.js does it. */
const film = (F: Fire, state: string, r = R) => {
  const f = F.film(r, state)
  const out = new Uint8ClampedArray(f.side ** 2 * 4)
  const keys: Uint8ClampedArray[] = []
  while (f.done < F.LOOP.keys) if (f.work(out, () => false)) keys.push(out.slice())
  return keys
}
/** What the canvas shows at t: two keys blended with their cover taken in, as `lighter` adds them. */
const shownAt = (F: Fire, keys: Uint8ClampedArray[], t: number) => {
  const { a, b, w } = F.at(t)
  const out = new Float64Array(keys[0].length)
  for (let k = 0; k < out.length; k += 4) {
    const [p, q] = [((1 - w) * keys[a][k + 3]) / 255, (w * keys[b][k + 3]) / 255]
    for (let c = 0; c < 3; c++) out[k + c] = keys[a][k + c] * p + keys[b][k + c] * q
    out[k + 3] = (p + q) * 255
  }
  return out
}
/** Root mean square change of a channel, 0 to 255, over the px that show in either. */
const change = (p: ArrayLike<number>, q: ArrayLike<number>) => {
  let [sum, n] = [0, 0]
  for (let k = 0; k < p.length; k += 4) if (p[k + 3] || q[k + 3]) for (let c = 0; c < 3; c++) (sum += (p[k + c] - q[k + c]) ** 2), n++
  return Math.sqrt(sum / n)
}
const flat = (p: Uint8ClampedArray) => Float64Array.from(p, (v, k) => (k % 4 === 3 ? v : (v * p[k - (k % 4) + 3]) / 255))

const drifts = (F: Fire) => {
  for (const s of ['calm', 'burn', 'old']) {
    const keys = film(F, s, 19)
    assert.deepEqual(keys[0], picture(F, s, 19), `${s}: the loop starts on the still picture`)
    const steps = Array.from({ length: 121 }, (_, f) => shownAt(F, keys, f / 15))
    const moves = steps.slice(1).map((p, i) => change(steps[i], p))
    assert.ok(change(steps[0], steps[12]) > 2, `${s} stands still: ${change(steps[0], steps[12]).toFixed(2)} in a second`)
    assert.ok(moves[119] < 1.5 * mean(moves), `${s} jumps where the loop closes: ${moves[119].toFixed(2)} against ${mean(moves).toFixed(2)}`)
    assert.ok(Math.max(...moves) < 2.5 * mean(moves), `${s} jerks`)
  }
}
test('every state drifts, from its still picture, and the loop closes without a jump', () => drifts(FIRE))
test('planted failure: a calm star that stands still, and a loop with no fade at its end, fail that test', () => {
  assert.throws(() => drifts(load('const at = k * LOOP.s / LOOP.keys', "const at = state === 'calm' ? 0 : k * LOOP.s / LOOP.keys")), /calm stands still/)
  assert.throws(() => drifts(load('fade: 2', 'fade: 1e-9')), /jumps where the loop closes/)
})
test('between two keys it shows what painting that moment would: the approved speeds, less than a level away (control: half the keys of half the speed)', () => {
  const worst = (F: Fire) => {
    const keys = film(F, 'burn', 19)
    return Math.max(...[0.25, 1.25, 3.75, 5.25].map((t) => change(shownAt(F, keys, t), flat(FIRE.paint(19, 'burn', new Uint8ClampedArray(F.side(19, 'burn') ** 2 * 4), t)))))
  }
  assert.ok(worst(FIRE) < 1.2, worst(FIRE).toFixed(2))
  assert.ok(worst(load('- T * 0.34', '- T * 0.17')) > 1.2)
})
// px of the approved loop's own frames, none under the digits (concepts/star-drift-frames.mjs, the old star at 29 px, 1x): x, y, then red, green, blue, cover
const APPROVED: Array<[number, number[][]]> = [
  [0, [[20,72,201,77,9,10],[45,30,218,89,12,44],[72,110,233,110,20,94],[110,60,235,113,21,101],[100,100,249,144,38,173],[60,120,203,78,9,14],[90,42,252,162,51,212],[36,90,243,124,26,128],[118,84,223,96,15,60],[72,24,213,83,10,27],[99,73,204,78,9,255],[73,47,230,106,19,255],[73,98,227,102,17,255]]],
  [3, [[20,72,201,77,9,10],[45,30,214,84,10,30],[72,110,236,114,22,104],[110,60,239,118,23,114],[100,100,247,132,30,148],[60,120,210,82,10,21],[90,42,252,161,50,209],[36,90,250,148,41,181],[118,84,234,112,21,98],[72,24,201,77,9,15],[99,73,191,71,9,255],[73,47,207,80,10,255],[73,98,217,88,11,255]]]
]
const asApproved = (F: Fire) => {
  for (const [t, px] of APPROVED) {
    const p = F.paint(29, 'old', new Uint8ClampedArray(F.side(29, 'old') ** 2 * 4), t)
    for (const [x, y, ...want] of px) want.forEach((v, c) => assert.ok(Math.abs(p[(y * F.side(29, 'old') + x) * 4 + c] - v) <= 2, `${t} s, ${x} ${y}: ${p.slice((y * F.side(29, 'old') + x) * 4, (y * F.side(29, 'old') + x) * 4 + 4)}, approved ${want}`))
  }
}
test('it drifts at the approved speeds: the same px as his loop, still and 3 s in', () => asApproved(FIRE))
test('planted failure: flames at half speed fail that test', () => assert.throws(() => asApproved(load('- T * 0.34', '- T * 0.17')), /3 s/))
test('a slice of painting stops when its time is up, and slices make the same pictures as one go', () => {
  const f = FIRE.film(19, 'old')
  const out = new Uint8ClampedArray(f.side ** 2 * 4)
  let slices = 1
  let rows = 0
  while (!f.work(out, () => ++rows % 5 === 0)) slices++
  assert.ok(slices >= Math.floor(f.side / 5), `${slices}`)
  assert.deepEqual(out, picture(FIRE, 'old', 19))
})
