// The extra scenery (panel/scenery.js, the `scenery` setting): its pure parts under node, and the real panel (test/helpers/panel-vm.ts)
// to prove one setting turns every effect on and off together, reduced motion draws one still frame, and text keeps its 13 px floor.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'

import { loadPanel } from './helpers/panel-vm.ts'

const req = createRequire(import.meta.url)
const Sc = req('../panel/scenery.js') as {
  meteorAt: (t: number, w: number, h: number, hash: (s: string) => number) => { u: number; x0: number; y0: number } | null
  beltOf: (orbits: number[]) => { r: number; w: number } | null
  METEOR_EVERY: number
}
const L = req('../panel/look.js') as { planetLook: (id: string) => Record<string, any>; hash: (s: string) => number }

const EFFECTS = ['deepSky', 'twinkle', 'meteor', 'belt', 'trail', 'corona', 'air', 'ring']
// waits: two agents wait in the fixture; without them nothing does, so the sun is in its own light (a waiting count is a plain amber disc)
const snapWith = (settings: Record<string, unknown>, waits = false) => {
  const s = JSON.parse(readFileSync(new URL('./fixtures/sky-snapshot.json', import.meta.url), 'utf8'))
  Object.assign(s.settings, settings)
  if (!waits) for (const m of [...s.inner, ...s.planets.flatMap((p: any) => p.moons)]) for (const a of m.agents) if (a.state === 'blocked' || a.state === 'waiting') a.state = 'working'
  return s
}
// counts each scenery call; installed before the backdrop is first built
const COUNT = (name: string, src: string) =>
  name === 'orbit.js'
    ? `globalThis.__sc = {}; for (const k of ${JSON.stringify(EFFECTS)}) { const f = OrbitScenery[k]; OrbitScenery[k] = (...a) => { __sc[k] = (__sc[k] || 0) + 1; return f(...a) } }\n` + src
    : src
const METEOR_T = (() => {
  // a clock at which a meteor is half way across (the panel holds a screenshot clock, so the meteor holds too)
  for (let t = 0; t < 600; t += 0.1) {
    const m = Sc.meteorAt(t, 360, 640, L.hash)
    if (m && Math.abs(m.u - 0.5) < 0.05) return Math.round(t * 10) / 10
  }
  throw new Error('no meteor in 600 s')
})()

test('every effect is drawn with the extra scenery on (the default), and none with it off: one setting turns them all off', async () => {
  for (const deg of [0, 45]) {
    const on = await loadPanel({ w: 800, h: 800, mutate: COUNT })
    await on.snap(snapWith({ tilt: deg })) // no scenery key: the default
    on.frame(METEOR_T)
    const got = JSON.parse(JSON.stringify(on.run('__sc')))
    for (const k of EFFECTS) assert.ok(got[k] > 0, `${k} at ${deg}: ${JSON.stringify(got)}`)

    const off = await loadPanel({ w: 800, h: 800, mutate: COUNT })
    await off.snap(snapWith({ tilt: deg, scenery: false }))
    off.run('__sc = {}; buildBackdrop()') // the backdrop as it stands now, with the setting off
    off.frame(METEOR_T)
    assert.deepEqual(JSON.parse(JSON.stringify(off.run('__sc'))), {}, `off at ${deg}`)
  }
})

test('the sidebar\'s tall sky has every effect but the belt, whose rocks it would stretch', async () => {
  const p = await loadPanel({ w: 440, h: 900, mutate: COUNT })
  await p.snap(snapWith({}))
  p.frame(METEOR_T)
  for (const k of EFFECTS) assert.equal(p.run(`(__sc.${k} || 0) > 0`), k !== 'belt', k)
})

test('a sun that shows a count has no corona: the number is on a plain amber disc; every other effect stays', async () => {
  const p = await loadPanel({ w: 800, h: 800, mutate: COUNT })
  await p.snap(snapWith({}, true))
  p.frame(METEOR_T)
  assert.ok(p.run('S.star.n') > 0)
  for (const k of EFFECTS) assert.equal(p.run(`(__sc.${k} || 0) > 0`), k !== 'corona', k)
})

test('switching the extra scenery off while the panel runs rebuilds the backdrop without the deep sky; on brings it back', async () => {
  const p = await loadPanel({ w: 800, h: 800, mutate: COUNT })
  await p.snap(snapWith({}))
  p.run('__sc = {}')
  await p.snap(snapWith({ scenery: false }))
  p.frame(40)
  assert.deepEqual(JSON.parse(JSON.stringify(p.run('__sc'))), {})
  await p.snap(snapWith({ scenery: true }))
  p.frame(40)
  assert.ok(p.run('__sc.deepSky') === 1 && p.run('__sc.belt') > 0)
})

test('reduced motion: one still frame, the scenery included (two clocks draw the same); control: full motion differs', async () => {
  for (const reduced of [true, false]) {
    const p = await loadPanel({ w: 360, h: 640, reduced })
    await p.snap(snapWith({ tilt: 35 }))
    const draw = (t: number) => {
      p.log.length = 0
      p.frame(t)
      return p.log.map((c) => JSON.stringify(c)).join('\n')
    }
    draw(1) // warm-up: the first frame builds cached gradients
    const a = draw(40)
    const b = draw(METEOR_T + 200)
    if (reduced) assert.equal(a, b)
    else assert.notEqual(a, b)
  }
})

test('text stays 13 px or larger at every angle, with the scenery on and off', async () => {
  for (const settings of [{}, { tilt: 35 }, { tilt: 65 }, { tilt: 55, scenery: false }]) {
    const p = await loadPanel({ w: 360, h: 640 })
    await p.snap(snapWith(settings))
    p.log.length = 0
    p.frame(40)
    let font = ''
    let texts = 0
    for (const c of p.log) {
      if (c[0] === '=font') font = String(c[1])
      if (c[0] === 'fillText') {
        texts++
        const px = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1])
        assert.ok(px >= 13, `${JSON.stringify(settings)}: "${c[1]}" at ${font}`)
      }
    }
    assert.ok(texts >= 8, 'names were drawn')
  }
})

test('meteors are rare and the same for the same clock: about one a minute or two, never two at once', () => {
  let windows = 0
  for (let k = 0; k < 100; k++) {
    let seen = false
    for (let t = k * Sc.METEOR_EVERY; t < (k + 1) * Sc.METEOR_EVERY; t += 0.25) if (Sc.meteorAt(t, 360, 640, L.hash)) seen = true
    if (seen) windows++
  }
  // 100 windows of 37 s: between a third and two thirds have one, so one every 55 to 110 s on average
  assert.ok(windows > 33 && windows < 67, String(windows))
  assert.deepEqual(Sc.meteorAt(METEOR_T, 360, 640, L.hash), Sc.meteorAt(METEOR_T, 360, 640, L.hash))
})

test('the belt sits between two planet orbits near the middle of the list; with a single orbit there is none', () => {
  assert.equal(Sc.beltOf([]), null)
  assert.equal(Sc.beltOf([50, 50]), null)
  assert.equal((Sc.beltOf([50, 70]) as { r: number }).r, 60)
  const b = Sc.beltOf([50, 68, 86, 104, 122]) as { r: number; w: number }
  assert.equal(b.r, 77) // half way between the 2nd and 3rd of five orbits
  assert.ok(b.r - b.w / 2 > 68 && b.r + b.w / 2 < 86) // and clear of both
  assert.deepEqual(Sc.beltOf([86, 50, 68, 68]), Sc.beltOf([50, 68, 86])) // order and repeats do not matter
})

test('rings come from the project-id hash: the same planet keeps its ring (or none), gas planets wear one more often', () => {
  let gas = 0
  let gasRings = 0
  let rock = 0
  let rockRings = 0
  for (let i = 0; i < 600; i++) {
    const id = 'project-' + i
    const l = L.planetLook(id)
    assert.deepEqual(L.planetLook(id).ring, l.ring)
    const isGas = l.kind === 'bands' || l.kind === 'storm'
    if (isGas) {
      gas++
      if (l.ring) gasRings++
    } else {
      rock++
      if (l.ring) rockRings++
    }
    if (l.ring) assert.ok(l.ring.outer > l.ring.inner && l.ring.inner > 1 && l.ring.flat > 0 && l.ring.flat < 0.5)
  }
  assert.ok(gasRings / gas > 0.4 && rockRings / rock < 0.3, `${gasRings}/${gas} ${rockRings}/${rock}`)
})
