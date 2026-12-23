// Which orbit a planet is on and where along it (panel/orbits.js), from the day's order alone. Pure.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'

const O = createRequire(import.meta.url)('../panel/orbits.js') as {
  plan: (o: { order: string[]; of: number; wide: boolean; inner?: number }) => { rings: { rx: number; ry: number; T: number }[]; at: Map<string, { ring: number; u: number }> }
  angleAt: (aspect: number, u: number) => number
}
const ids = (n: number, from = 0) => Array.from({ length: n }, (_, i) => 'p' + (from + i))
const ringsOf = (n: number, wide: boolean) => {
  const p = O.plan({ order: ids(n), of: n, wide })
  return p.rings.map((_, r) => ids(n).filter((id) => p.at.get(id)!.ring === r).length)
}

test('up to three orbits in a wide sky and two in the sidebar, none of them empty, the first projects on the inner one', () => {
  for (let n = 1; n <= 24; n++) for (const wide of [true, false]) {
    const sizes = ringsOf(n, wide)
    assert.ok(sizes.length <= (wide ? 3 : 2) && sizes.every((k) => k > 0) && sizes.reduce((a, b) => a + b, 0) === n, `${n} ${wide}: ${sizes}`)
    const p = O.plan({ order: ids(n), of: n, wide })
    const on = ids(n).map((id) => p.at.get(id)!.ring)
    assert.deepEqual(on, [...on].sort(), 'a less used project is never further in')
    for (let r = 1; r < p.rings.length; r++) assert.ok(p.rings[r].rx > p.rings[r - 1].rx && p.rings[r].ry > p.rings[r - 1].ry)
  }
  assert.deepEqual([ringsOf(12, true), ringsOf(12, false), ringsOf(3, true), ringsOf(1, false)], [[3, 3, 6], [4, 8], [3], [1]])
})

test('a planet always has a gap beside it on the next orbit, all lap long: every orbit takes the same time, and no two places line up', () => {
  for (const wide of [true, false]) for (let n = 1; n <= 24; n++) {
    const p = O.plan({ order: ids(n), of: n, wide })
    assert.equal(new Set(p.rings.map((r) => r.T)).size, 1, 'one lap time, or planets would pass each other')
    const us = p.rings.map((_, r) => [...p.at.values()].filter((a) => a.ring === r).map((a) => a.u))
    const apart = (a: number, b: number) => Math.abs(((a - b + 1.5) % 1) - 0.5)
    for (let r = 1; r < us.length; r++) {
      const step = 1 / Math.max(us[r].length, us[r - 1].length)
      const least = Math.min(...us[r].flatMap((a) => us[r - 1].map((b) => apart(a, b))))
      assert.ok(least > step * 0.2, `${n} projects, ${wide ? 'wide' : 'sidebar'}: orbits ${r} and ${r + 1} have planets ${least.toFixed(3)} of a turn apart`)
    }
    // and round each orbit itself: no gap over twice an even share, so no side of it is left empty
    for (const u of us.filter((k) => k.length > 1)) {
      const s = [...u].sort((a, b) => a - b)
      const gaps = s.map((v, i) => (s[i + 1] ?? s[0] + 1) - v)
      assert.ok(Math.max(...gaps) <= 2 / u.length + 1e-9, `${n} projects, ${wide ? 'wide' : 'sidebar'}: gaps ${gaps.map((g) => g.toFixed(2))}`)
    }
  }
})

test('added or hidden during the day, no other planet changes its orbit or its place on it', () => {
  for (const wide of [true, false]) for (let n = 1; n <= 12; n++) {
    const before = O.plan({ order: ids(n), of: n, wide })
    for (let more = 1; more <= 5; more++) {
      const after = O.plan({ order: ids(n + more), of: n, wide })
      for (const id of ids(n)) {
        assert.deepEqual(after.at.get(id), before.at.get(id))
        assert.deepEqual(after.rings[after.at.get(id)!.ring], before.rings[before.at.get(id)!.ring], `${id} of ${n}+${more}`)
      }
      const last = after.rings.length - 1
      for (const id of ids(more, n)) assert.equal(after.at.get(id)!.ring, last, 'a new one is on the outer orbit')
      const us = [...after.at.values()].filter((a) => a.ring === last).map((a) => a.u).sort((a, b) => a - b)
      us.forEach((u, i) => assert.ok(((us[(i + 1) % us.length] - u + 1) % 1 || 1) > 0.03, `${us}`))
    }
  }
})

test('planets are spread evenly by the distance along their orbit, however tall or wide it is', () => {
  for (const aspect of [0.5, 1, 2.2]) {
    const at = (u: number) => [Math.cos(O.angleAt(aspect, u)), aspect * Math.sin(O.angleAt(aspect, u))]
    const steps = Array.from({ length: 200 }, (_, i) => Math.hypot(at((i + 1) / 200)[0] - at(i / 200)[0], at((i + 1) / 200)[1] - at(i / 200)[1]))
    assert.ok(Math.max(...steps) / Math.min(...steps) < 1.02, `${aspect}: ${Math.min(...steps)} to ${Math.max(...steps)}`)
    assert.ok(Math.abs(O.angleAt(aspect, 0) + Math.PI / 2) < 1e-9 && Math.abs(O.angleAt(aspect, 1.25) - O.angleAt(aspect, 0.25) - 2 * Math.PI) < 1e-9)
  }
})

test('a sun with its own agents round it pushes the inner orbit out, never past the outer one', () => {
  const p = O.plan({ order: ids(12), of: 12, wide: true, inner: 0.45 })
  assert.equal(p.rings[0].rx, 0.45)
  assert.ok(p.rings[0].rx < p.rings[1].rx && p.rings[1].rx < p.rings[2].rx && p.rings[2].rx < 0.85)
})
