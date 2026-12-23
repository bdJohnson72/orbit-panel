// A busy planet's trail (panel/scenery.js, 2026-12-22): one sprite laid on the orbit, so a drawing copies it once for each planet and strokes nothing.
// Its arcs are followed from the sprite to the sky: they must lie on the orbit's ellipse, end at the planet and fade away behind it.
// Bad controls: strokes in each drawing, a trail that runs ahead of the planet, and one that keeps the circle's shape on a flat orbit.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import vm from 'node:vm'

const file = new URL('../panel/scenery.js', import.meta.url)
const req = createRequire(file)
type M = [number, number, number, number, number, number]
const at = (m: M, x: number, y: number) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]

/** A 2D context that keeps its transform and notes strokes (their points, alpha and width) and images (where they are put). */
function context() {
  let m: M = [1, 0, 0, 1, 0, 0]
  const kept: M[] = []
  const c: any = { strokes: [] as any[], images: [] as any[], globalAlpha: 1, strokeStyle: '', lineWidth: 1 }
  const by = (n: M) => (m = [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]])
  let path: number[][] = []
  return Object.assign(c, {
    save: () => kept.push(m),
    restore: () => (m = kept.pop()!),
    translate: (x: number, y: number) => by([1, 0, 0, 1, x, y]),
    scale: (x: number, y: number) => by([x, 0, 0, y, 0, 0]),
    rotate: (a: number) => by([Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]),
    beginPath: () => (path = []),
    arc: (x: number, y: number, r: number, a: number, b: number) => c.ellipse(x, y, r, r, 0, a, b),
    ellipse: (x: number, y: number, rx: number, ry: number, _: number, a: number, b: number) => void path.push(at(m, x + rx * Math.cos(a), y + ry * Math.sin(a)), at(m, x + rx * Math.cos(b), y + ry * Math.sin(b))),
    stroke: () => c.strokes.push({ path, a: +(/([\d.]+)\)$/.exec(c.strokeStyle)?.[1] ?? 0) }),
    drawImage: (s: any, x: number, y: number, w: number, h: number) => c.images.push({ s, w, h, m: [...m] as M, x, y, alpha: c.globalAlpha })
  })
}
function trail(o: { rx: number; ry: number; ang: number; dpr: number }, mutate = (s: string) => s) {
  const mod: any = { exports: {} }
  vm.runInNewContext(mutate(readFileSync(file, 'utf8')), { module: mod, require: req })
  const g = context()
  let made = 0
  const make = (width: number, height: number) => (made++, ((x) => ({ width, height, getContext: () => x }))(context()))
  const draw = (ang: number) => mod.exports.trail({ g, make, cx: 300, cy: 200, col: [90, 160, 240], alpha: 0.8, ...o, ang })
  draw(o.ang)
  return { g, draw, made: () => made }
}

const check = (mutate?: (s: string) => string) => {
  for (const [rx, ry] of [[120, 77], [60, 60], [90, 210], [1500, 960]]) for (const ang of [0, 1.1, 4]) for (const dpr of [1, 2]) {
    const { g, draw, made } = trail({ rx, ry, ang, dpr }, mutate)
    assert.equal(g.strokes.length, 0, 'the trail is stroked in the drawing')
    assert.equal(g.images.length, 1)
    const { s, x, y, w, h, m, alpha } = g.images[0]
    assert.equal(alpha, 0.8)
    const arcs = s.getContext('2d').strokes
    // each arc's ends, from sprite pixels to the sky, as an angle on the orbit's ellipse behind the planet
    const back: number[] = arcs.flatMap((a: any) => a.path.map(([px, py]: number[]) => {
      assert.ok(px > 1.5 * dpr && py > 1.5 * dpr && px < s.width - 1.5 * dpr && py < s.height - dpr, 'the arc is cut off by its sprite')
      const [X, Y] = at(m, x + (px / s.width) * Math.ceil(w * dpr) / dpr, y + (py / s.height) * Math.ceil(h * dpr) / dpr)
      const e = Math.hypot((X - 300) / rx, (Y - 200) / ry)
      assert.ok(Math.abs(e - 1) < 0.02, `off its orbit: ${e.toFixed(2)}`)
      const d = ang - Math.atan2((Y - 200) / ry, (X - 300) / rx)
      return Math.atan2(Math.sin(d), Math.cos(d))
    }))
    assert.ok(Math.abs(Math.min(...back)) < 0.02 && Math.abs(Math.max(...back) - 0.6) < 0.02, `from ${Math.max(...back).toFixed(2)} to ${Math.min(...back).toFixed(2)} behind the planet`)
    arcs.slice(1).forEach((a: any, i: number) => assert.ok(a.a > arcs[i].a, 'it fades toward its end'))
    for (let i = 1; i < 50; i++) draw(ang + i / 100)
    assert.equal(made(), 1, 'the sprite is made again as the planet moves')
  }
}
test('the trail is one sprite, on the orbit, from the planet back 0.6 of a radian, and made once', () => check())
const edit = (from: string, to: string) => (s: string) => (assert.ok(s.includes(from), `mutation target missing: ${from}`), s.replace(from, to))
test('planted failures: it runs elsewhere, it is not laid flat, it is made for each drawing (caught)', () => {
  assert.throws(() => check(edit('g.rotate(o.ang)', 'g.rotate(o.ang + 0.6)')), /behind the planet/)
  assert.throws(() => check(edit('g.scale(o.rx / R, o.ry / R)', 'g.scale(o.rx / R, o.rx / R)')), /off its orbit/)
  assert.throws(() => check(edit("'trail|' + R", "'trail|' + o.ang + R")), /made again/)
  assert.throws(() => check(edit('g.drawImage(s, left', 'g.stroke(); g.drawImage(s, left')), /stroked/)
})
