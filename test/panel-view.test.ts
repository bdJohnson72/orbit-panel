// The real panel (panel/*.js under node, test/helpers/panel-vm.ts) at the view angles. At 0 degrees every drawn position must equal the
// recording made before the view angle existed (test/fixtures/orbit-0deg-reference.json, from commit 07e704e); tipped, the hit test must
// follow the projected places and pick the body in front.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { loadPanel, type Panel } from './helpers/panel-vm.ts'

const fixture = (f: string) => JSON.parse(readFileSync(new URL('./fixtures/' + f, import.meta.url), 'utf8'))
const REF = fixture('orbit-0deg-reference.json').cases as Record<string, { bodies: unknown[][]; streamSha256: string; calls: number }>
const snapWith = (settings: Record<string, unknown>) => {
  const s = fixture('sky-snapshot.json')
  Object.assign(s.settings, settings)
  return s
}
const BODIES = `S.bodies.map(b => [b.id, b.x, b.y, scrX(b.x), scrY(b.y), rpx(b.size), b.lx ?? null, b.ly ?? null])`

// the same cases the reference was recorded with: two panel sizes, two clocks, and zoomed into one planet
async function record(settings: Record<string, unknown>) {
  const out: Record<string, { bodies: unknown[][]; stream: string[] }> = {}
  for (const [name, w, h] of [['narrow', 360, 640], ['wide', 832, 954]] as const) {
    const p = await loadPanel({ w, h })
    await p.snap(snapWith(settings))
    for (const t of [40, 662]) {
      p.log.length = 0
      p.frame(t)
      out[`${name}@${t}`] = { bodies: JSON.parse(JSON.stringify(p.run(BODIES))), stream: p.log.map((c) => JSON.stringify(c)) }
    }
    p.run(`S.zoomId = 'p:p-beta'; S.cam = camTarget()`)
    p.frame(40)
    p.run(`S.cam = camTarget()`)
    p.log.length = 0
    p.frame(40)
    out[`${name}@zoom`] = { bodies: JSON.parse(JSON.stringify(p.run(BODIES))), stream: p.log.map((c) => JSON.stringify(c)) }
  }
  return out
}
const sha = (stream: string[]) => createHash('sha256').update(stream.join('\n')).digest('hex')

test('0 degrees: every body, every planet name and the sun sit exactly where they did before the view angle (scenery on and off)', async () => {
  for (const settings of [{}, { tilt: 0 }, { tilt: 0, scenery: false }, { scenery: true }, { labelSize: 'default' }]) {
    const got = await record(settings)
    assert.deepEqual(Object.keys(got), Object.keys(REF))
    for (const k of Object.keys(REF)) assert.deepEqual(got[k].bodies, REF[k].bodies, `${k} ${JSON.stringify(settings)}`)
  }
})

test('0 degrees with the extra scenery off: the whole drawing (every canvas call and its numbers) is the one recorded before (Label size default too)', async () => {
  for (const got of [await record({ tilt: 0, scenery: false }), await record({ tilt: 0, scenery: false, labelSize: 'default' })]) for (const k of Object.keys(REF)) {
    assert.equal(got[k].stream.length, REF[k].calls, k)
    assert.equal(sha(got[k].stream), REF[k].streamSha256, k)
  }
})

test('tipped: orbits are ellipses that narrow by cos(angle); bodies stay round and the same size; places follow the projection', async () => {
  const flat = await loadPanel({ w: 360, h: 640 })
  await flat.snap(snapWith({}))
  flat.frame(40)
  const rFlat = flat.run(`S.bodies.map(b => rpx(b.size))`)
  for (const deg of [30, 45, 65]) {
    const p = await loadPanel({ w: 360, h: 640 })
    await p.snap(snapWith({ tilt: deg }))
    p.log.length = 0
    p.frame(40)
    const c = Math.cos((deg * Math.PI) / 180)
    assert.deepEqual(JSON.parse(JSON.stringify(p.run(`S.bodies.map(b => rpx(b.size))`))), JSON.parse(JSON.stringify(rFlat)), 'sizes do not change')
    const ky = p.run('S.sy / S.sx')
    const ells = p.log.filter((x) => x[0] === 'ellipse')
    assert.ok(ells.length > 5)
    for (const e of ells) {
      const [rx, ry] = [e[3] as number, e[4] as number]
      if (rx > 1) assert.ok(Math.abs(ry / rx - ky * c) < 1e-4, `${deg}: ${rx} x ${ry}`)
    }
    // a body's screen height from the middle is cos(angle) x its flat one
    const ys = p.run(`S.bodies.filter(b => b.kind === 'sun').map(b => [scrY(b.y + 50) - scrY(b.y), 50 * syOf()])`)[0]
    assert.ok(Math.abs(ys[0] - ys[1] * c) < 1e-6)
  }
})

test('tipped: bodies draw far to near (the sun too) and every planet name after all bodies; top-down keeps the kind order', async () => {
  // instrument drawBody to note the order it is called in (a probe, not a change of behaviour)
  // (__mark is not a canvas call: the recording stand-in logs any name, so it marks where each body starts in the log)
  const probe = (name: string, src: string) => (name === 'orbit.js' ? src.replace('const drawBody = (b) => {', 'const drawBody = (b) => {\n    globalThis.__drawn.push(b.id); g.__mark()') : src)
  for (const deg of [0, 45]) {
    const p = await loadPanel({ w: 360, h: 640, mutate: probe })
    await p.snap(snapWith({ tilt: deg }))
    p.run('globalThis.__drawn = []')
    p.log.length = 0
    p.frame(40)
    const drawn = p.run('__drawn') as string[]
    const depth = p.run(`__drawn.map(id => depthOf(S.byId.get(id)))`) as number[]
    if (deg === 0) {
      const kinds = p.run(`__drawn.map(id => S.byId.get(id).kind)`) as string[]
      assert.deepEqual([...new Set(kinds)], ['planet', 'moonlet', 'bot'])
      continue
    }
    assert.ok(drawn.includes('sun'))
    for (let i = 1; i < depth.length; i++) assert.ok(depth[i] >= depth[i - 1], `${drawn[i - 1]} then ${drawn[i]}`)
    const lastBody = p.log.map((c) => c[0]).lastIndexOf('__mark')
    const texts = p.log.map((c, i) => [c, i] as const).filter(([c]) => c[0] === 'fillText')
    for (const n of p.run(`S.bodies.filter(b => b.kind === 'planet' && b.labA > 0.02).map(b => b.label)`) as string[]) {
      const at = texts.filter(([c]) => c[1] === n).map(([, i]) => i)
      assert.ok(at.length > 0 && at.every((i) => i > lastBody), n)
    }
  }
})

// Two idle planets put one behind the other, far up the sky, so their discs overlap on screen; the pointer goes between their centres, nearer the
// one behind. `mutate` swaps in a broken panel for the bad controls.
async function overlapPick(deg: number, mutate?: (name: string, src: string) => string) {
  const s = snapWith({ tilt: deg })
  s.sun = { mode: 'none', label: '', project: '' }
  s.inner = []
  s.bots = []
  s.planets = [
    { id: 'p-back', name: 'Back', moons: [], live: false },
    { id: 'p-front', name: 'Front', moons: [], live: false }
  ]
  const p: Panel = await loadPanel({ w: 360, h: 640, mutate })
  await p.snap(s)
  p.frame(40)
  return p.run(`(() => {
    const back = S.byId.get('p:p-back'), front = S.byId.get('p:p-front')
    const c = Math.cos(S.tilt)
    back.x = 0; back.y = -140 // far out, where ignoring the angle moves a place by more than a disc
    front.x = 0; front.y = -140 + 1.2 * (back.size * S.sx) / (c * S.sy) // 1.2 drawn radii apart on screen at this angle
    const by = scrY(back.y), fy = scrY(front.y)
    const hit = hitTest(scrX(0), by + 0.45 * (fy - by))
    return hit ? hit.id : null
  })()`)
}

for (const deg of [30, 45, 65]) {
  test(`${deg} degrees: the hit test picks the planet under the pointer (the one in front), not the one behind it`, async () => {
    assert.equal(await overlapPick(deg), 'p:p-front')
  })
}

test('bad controls: a hit test that ignores the view angle (flat places, or no depth) picks wrong at 30, 45 and 65 degrees', async () => {
  const hitOnly = (fn: (body: string) => string) => (name: string, src: string) => {
    if (name !== 'orbit.js') return src
    const a = src.indexOf('function hitTest(')
    const b = src.indexOf('\ncv.addEventListener', a)
    return src.slice(0, a) + fn(src.slice(a, b)) + src.slice(b)
  }
  const flatPlaces = hitOnly((body) => body.replace('y: scrY(b.y)', 'y: S.h / 2 + (b.y - S.cam.y) * syOf()'))
  const noDepth = hitOnly((body) => body.replace('S.tilt > 0)', 'false)'))
  for (const deg of [30, 45, 65]) {
    assert.notEqual(await overlapPick(deg, flatPlaces), 'p:p-front', `flat places at ${deg}`)
    assert.notEqual(await overlapPick(deg, noDepth), 'p:p-front', `no depth at ${deg}`)
  }
})

test('tipped: the force field measures on the flattened screen, so planet discs never overlap there (55 and 65 degrees, many clocks)', async () => {
  for (const deg of [55, 65]) {
    const p = await loadPanel({ w: 360, h: 640 })
    await p.snap(snapWith({ tilt: deg }))
    let worst = Infinity
    for (let t = 0; t < 900; t += 9) {
      p.frame(t)
      const d = p.run(`(() => {
        const ps = S.bodies.filter(b => b.kind === 'planet').map(b => [scrX(b.x), scrY(b.y), rpx(b.size)])
        let m = Infinity
        for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) m = Math.min(m, Math.hypot(ps[i][0] - ps[j][0], ps[i][1] - ps[j][1]) - ps[i][2] - ps[j][2])
        return m
      })()`) as number
      worst = Math.min(worst, d)
    }
    assert.ok(worst >= -0.01, `${deg}: discs overlap by ${-worst} px`)
  }
})

// ---- The screen reader's line counts every planet drawn, busy or idle, and an empty sky says how to fill it (S4 of the generic-user review).
const bare = (patch: Record<string, unknown>) => Object.assign(fixture('sky-snapshot.json'), { sun: { mode: 'none', label: '', project: '' }, sunAgent: null, inner: [], bots: [], needs: 0, notes: [] }, patch)
test('screen reader line: idle projects count ("0 agents · 2 projects"); with nothing to draw a help line shows (control: one planet, or a sun, hides it)', async () => {
  const p = await loadPanel()
  await p.snap(bare({ planets: [{ id: 'p-a', name: 'Alpha', moons: [], live: false }, { id: 'p-b', name: 'Beta', moons: [], live: false }] }))
  assert.equal(p.run(`$('sr').textContent`), '0 agents · 2 projects')
  assert.equal(p.run(`$('empty').hidden`), true)
  await p.snap(bare({ planets: [] }))
  assert.equal(p.run(`$('sr').textContent`), '0 agents · 0 projects. ' + p.run(`$('empty').textContent`))
  assert.equal(p.run(`$('empty').hidden`), false)
  await p.snap(bare({ planets: [], sun: { mode: 'project', label: 'Hub', project: 'Hub' } }))
  assert.equal(p.run(`$('empty').hidden`), true) // a sun is something on the sky
  await p.snap(bare({ planets: [{ id: 'p-a', name: 'Alpha', moons: [], live: false }] }))
  assert.equal(p.run(`$('sr').textContent`), '0 agents · 1 project')
  assert.equal(p.run(`$('empty').hidden`), true)
})
