// The panel's two pure parts for bots: where they sit (planBots) and how one is drawn (drawBot, against a recording canvas stand-in).
// This is not a look at the real canvas: it proves the drawing runs for every kind and state and differs where it must.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'

type Item = { id: string; kind: string; size: number; hit: number; orbitR: number; slot: number; n: number; T: number }
type Bots = {
  planBots: (bots: unknown, reach: number, hash?: (s: string) => number) => { ring: { r: number } | null; items: Item[] }
  drawBot: (g: unknown, o: Record<string, unknown>) => void
  clearCache: () => void
  SATELLITE_SIZE: number
  STATION_MIN_R: number
  STATION_MAX_R: number
}
const B = createRequire(import.meta.url)('../panel/bots.js') as Bots

const REACH = 152
const bot = (id: string, kind: string, chats = kind === 'station' ? 6 : 1) => ({ id, kind, chats })

test('no bots: no ring, no items (the setting off, the CLI missing, or a bad snapshot field all look like this)', () => {
  for (const v of [[], undefined, null, 'x', 7]) assert.deepEqual(B.planBots(v, REACH), { ring: null, items: [] })
  assert.notEqual(B.planBots([bot('a', 'satellite')], REACH).ring, null) // control
})

test('the ring is outside the bezel, apart from the planets (which stop inside it)', () => {
  const p = B.planBots([bot('a', 'station'), bot('b', 'satellite')], REACH)
  assert.ok((p.ring as { r: number }).r > REACH)
  for (const it of p.items) assert.equal(it.orbitR, (p.ring as { r: number }).r)
})

test('bots are spread evenly in list order, one slot each, and a station is larger than a satellite', () => {
  const p = B.planBots([bot('a', 'station'), bot('b', 'satellite'), bot('c', 'satellite')], REACH)
  assert.deepEqual(p.items.map((i) => [i.id, i.slot, i.n]), [['a', 0, 3], ['b', 1, 3], ['c', 2, 3]])
  assert.equal(p.items[1].size, B.SATELLITE_SIZE)
  assert.ok(p.items[0].size > p.items[1].size && p.items[0].hit > p.items[1].hit)
})

test('a station grows with its chats on a capped curve; a satellite does not (control: 2 chats is the smallest station)', () => {
  const r = (chats: number) => B.planBots([bot('a', 'station', chats)], REACH).items[0].size
  assert.equal(r(2), B.STATION_MIN_R)
  assert.ok(r(6) > r(2) && r(40) > r(6) && r(150) > r(40))
  assert.ok(r(150) <= B.STATION_MAX_R && r(10000) <= B.STATION_MAX_R)
  assert.equal(B.planBots([bot('a', 'satellite', 1)], REACH).items[0].size, B.planBots([bot('a', 'satellite', 9)], REACH).items[0].size)
})

test('the widest body still fits inside a narrow panel at the ring: the outer side reaches only its wheel radius', () => {
  // The bodies turn to face the middle, so on the left and right edges only the wheel (R) sticks out past the ring; the panel's
  // half width is VIEW / 2 = 168 world units.
  const p = B.planBots([bot('a', 'station', 100000)], REACH)
  assert.ok(p.items[0].orbitR + p.items[0].size <= 168 - 1.5, `${p.items[0].orbitR} + ${p.items[0].size}`) // a margin: the wheel does not touch the edge
})

test('an unknown kind falls back to a satellite; the period comes from the hash and stays in range', () => {
  const p = B.planBots([bot('a', 'weird')], REACH, () => 17)
  assert.equal(p.items[0].kind, 'satellite')
  const q = B.planBots([bot('a', 'station')], REACH, () => 59)
  assert.ok(p.items[0].T >= 300 && q.items[0].T < 360 && p.items[0].T !== q.items[0].T)
})

// A canvas context that records what is called on it, and a canvas maker whose sprites record into the same log.
function recorder() {
  const calls: string[] = []
  const styles: string[] = []
  const alphas: number[] = [] // globalAlpha at each drawImage on the panel's own context
  const rotations: number[] = []
  const comps: string[] = [] // composite mode at each drawImage on the panel's own context
  const spriteComps: string[] = [] // the same inside sprites (a still body's lights are baked into its sprite)
  const ctx = (main: boolean): Record<string, unknown> => {
    const g: Record<string, unknown> = {}
    let alpha = 1
    let comp = 'source-over'
    for (const m of ['beginPath', 'arc', 'ellipse', 'fill', 'stroke', 'fillRect', 'rect', 'moveTo', 'lineTo', 'closePath', 'save', 'restore', 'translate', 'scale', 'clip'])
      g[m] = () => void calls.push((main ? '' : 'sprite.') + m)
    g.rotate = (a: number) => {
      if (main) rotations.push(a)
      calls.push((main ? '' : 'sprite.') + 'rotate')
    }
    g.drawImage = () => {
      calls.push((main ? '' : 'sprite.') + 'drawImage')
      if (main) alphas.push(alpha)
      ;(main ? comps : spriteComps).push(comp)
    }
    const grad = (kind: string) => () => {
      calls.push((main ? '' : 'sprite.') + kind)
      return { addColorStop: (_: number, c: string) => void styles.push(String(c)) }
    }
    g.createRadialGradient = grad('createRadialGradient')
    g.createLinearGradient = grad('createLinearGradient')
    Object.defineProperty(g, 'strokeStyle', { set: (v: unknown) => void styles.push(String(v)), get: () => '' })
    Object.defineProperty(g, 'fillStyle', { set: (v: unknown) => void styles.push(String(v)), get: () => '' })
    Object.defineProperty(g, 'globalAlpha', { set: (v: number) => void (alpha = v), get: () => alpha })
    Object.defineProperty(g, 'globalCompositeOperation', { set: (v: string) => void (comp = v), get: () => comp })
    g.lineWidth = 1
    return g
  }
  const make = (w: number, h: number) => ({ width: w, height: h, getContext: () => ctx(false) })
  return { g: ctx(true), make, calls, styles, alphas, rotations, comps, spriteComps }
}
const draw = (kind: string, state: string, extra: Record<string, unknown> = {}) => {
  B.clearCache() // every drawing here builds its sprites afresh, so their calls and colours are in this log
  const r = recorder()
  B.drawBot(r.g, { x: 100, y: 80, u: 2.5, kind, chats: kind === 'station' ? 149 : 1, state: state === 'needs-you' ? 'idle' : state, need: state === 'needs-you', alpha: 1, pulse: 0.5, t: 10, light: 0.7, make: r.make, dpr: 1, ...extra })
  return r
}
const count = (calls: string[], name: string) => calls.filter((c) => c === name).length
const lighter = (a: string[]) => a.filter((c) => c === 'lighter').length
const lights = (r: ReturnType<typeof recorder>) => lighter(r.comps) + lighter(r.spriteComps) // lit windows, hub, port, beacon, halo

test('every kind in every state draws without throwing, still or moving', () => {
  for (const kind of ['station', 'satellite']) for (const state of ['needs-you', 'working', 'idle', 'paused']) for (const still of [false, true]) assert.doesNotThrow(() => draw(kind, state, { still }), `${kind} ${state}`)
})

test('a station is built of layers (truss and wings, a turning wheel, hub and dock); a satellite is one body with a dish (control: same state)', () => {
  const st = draw('station', 'working')
  const sat = draw('satellite', 'working')
  assert.equal(count(st.calls, 'drawImage') - lighter(st.comps), 4) // back, wheel, the wheel's shade, front
  assert.equal(count(sat.calls, 'drawImage') - lighter(sat.comps), 1)
  assert.ok(count(st.calls, 'sprite.arc') >= 10) // the wheel's tube, hub and window sockets
  assert.ok(count(sat.calls, 'sprite.ellipse') >= 1) // the dish
  assert.equal(count(st.calls, 'sprite.ellipse'), 0)
  assert.ok(count(st.calls, 'sprite.createLinearGradient') > 4 && count(st.calls, 'sprite.createRadialGradient') >= 2) // shaded, not flat fills
})

test('both are lit from the middle like the planets: turned by the light angle, a shadow side laid on with source-atop', () => {
  for (const kind of ['station', 'satellite']) {
    const a = draw(kind, 'idle', { light: 0.7 })
    const b = draw(kind, 'idle', { light: 2.1 })
    assert.ok(a.rotations.includes(0.7) && b.rotations.includes(2.1), kind)
    assert.ok(!a.rotations.includes(2.1), kind) // control
    assert.match(a.styles.join(' '), /rgba\(6,8,24,0\.[5-9]/) // the dark side of the shade
  }
})

test('working: a halo, the wheel turns with the clock and the windows breathe; idle: no halo, the wheel holds still, lights on', () => {
  const w0 = draw('station', 'working', { t: 0 })
  const w1 = draw('station', 'working', { t: 15 })
  const i0 = draw('station', 'idle', { t: 0 })
  const i1 = draw('station', 'idle', { t: 15 })
  assert.ok(lighter(w0.comps) > 0 && w0.calls.indexOf('drawImage') < w0.calls.indexOf('rotate')) // the halo, drawn before the body
  assert.equal(lighter(i0.comps), 0) // idle: no halo, and its lights are inside its one sprite
  assert.notDeepEqual(w0.rotations, w1.rotations) // the wheel turned (a quarter turn in 15 s)
  assert.ok(w1.rotations.some((a) => Math.abs(a - Math.PI / 2) < 1e-9))
  assert.deepEqual(i0.rotations, i1.rotations) // control: idle holds still
  assert.ok(lights(i0) > 0 && lights(w0) > 0)
  assert.notDeepEqual(w0.alphas, w1.alphas)
  assert.deepEqual(i0.alphas, i1.alphas)
})

test('reduced motion: a working station does not turn and its lights hold; a working satellite beacon does not blink', () => {
  const a = draw('station', 'working', { t: 0, still: true })
  const b = draw('station', 'working', { t: 15, still: true })
  assert.deepEqual(a.rotations, b.rotations)
  assert.deepEqual(a.alphas, b.alphas)
  const flash = draw('satellite', 'working', { t: 0.1 }).alphas
  const dark = draw('satellite', 'working', { t: 1.0 }).alphas
  assert.notDeepEqual(flash, dark) // control: moving, it blinks
  assert.deepEqual(draw('satellite', 'working', { t: 0.1, still: true }).alphas, draw('satellite', 'working', { t: 1.0, still: true }).alphas)
  assert.deepEqual(draw('satellite', 'idle', { t: 0.1 }).alphas, draw('satellite', 'idle', { t: 1.0 }).alphas)
})

test('paused: no lights and no halo (control: idle has lights)', () => {
  for (const kind of ['station', 'satellite']) {
    const p = draw(kind, 'paused')
    assert.equal(lights(p), 0, kind)
    assert.ok(lights(draw(kind, 'idle')) > 0, kind)
  }
})

test('a body that does not move this frame is one sprite copy: idle, paused, and working under reduced motion (control: working moves)', () => {
  for (const kind of ['station', 'satellite']) {
    for (const r of [draw(kind, 'idle'), draw(kind, 'paused')]) assert.equal(count(r.calls, 'drawImage'), 1, kind)
    assert.equal(count(draw(kind, 'working', { still: true }).calls, 'drawImage'), 2, kind) // the halo and the body
    assert.ok(count(draw(kind, 'working').calls, 'drawImage') > 2, kind)
  }
})

test('a bot is lilac and steel, or grey when paused: never amber (needs you) or cyan (an agent)', () => {
  for (const kind of ['station', 'satellite']) {
    const all = (s: string) => draw(kind, s).styles.join(' ')
    for (const state of ['needs-you', 'working', 'idle', 'paused']) assert.equal(/255,162,87|127,220,255/.test(all(state)), false, `${kind} ${state}`)
    assert.match(all('working'), /190,168,250/)
    assert.equal(/190,168,250/.test(all('paused')), false) // control: grey has no lilac in it
  }
})

test('a dimmed bot (a planet is zoomed) is drawn fainter than a bright one', () => {
  const top = (a: number) => Math.max(...draw('station', 'idle', { alpha: a }).alphas)
  assert.ok(top(0.25) < top(1))
})

test('sprites are drawn once and copied: a second frame of the same body builds no new sprite', () => {
  B.clearCache()
  const r = recorder()
  const o = { x: 1, y: 2, u: 2.5, kind: 'station', chats: 149, state: 'working', t: 1, light: 0.3, make: r.make, dpr: 1 }
  B.drawBot(r.g, o)
  const built = count(r.calls, 'sprite.fill')
  B.drawBot(r.g, { ...o, t: 2, light: 0.4 })
  assert.equal(count(r.calls, 'sprite.fill'), built)
  assert.ok(built > 0)
})

// 2026-12-13, "entirely too subtle": a working bot is the loudest thing on the panel. 2026-12-18 (Orbit 1.3, calm command center): a bot
// that waits on a person is no longer louder and red; it wears one steady amber ring with a small dot, and nothing on it moves.
const mainStrokes = (r: ReturnType<typeof recorder>) => count(r.calls, 'stroke') // the busy rings are the only strokes on the panel's own context

test('busy bots ring: working draws a bright ring and two ripples; needs-you one steady ring; idle and paused draw none', () => {
  for (const kind of ['station', 'satellite']) {
    assert.ok(mainStrokes(draw(kind, 'working')) >= 3, kind)
    assert.equal(mainStrokes(draw(kind, 'needs-you')), 1, kind)
    assert.equal(mainStrokes(draw(kind, 'idle')), 0, kind)
    assert.equal(mainStrokes(draw(kind, 'paused')), 0, kind)
  }
})

test('needs-you is amber with no red, no beacon and no glow; working is bright lilac (control: idle has neither)', () => {
  const amber = /255,184,92/
  const red = /255,72,92/
  const lilac = /214,196,255/
  for (const kind of ['station', 'satellite']) {
    const need = draw(kind, 'needs-you')
    const work = draw(kind, 'working').styles.join(' ')
    const idle = draw(kind, 'idle').styles.join(' ')
    assert.ok(amber.test(need.styles.join(' ')) && !red.test(need.styles.join(' ')) && !/255,230,232/.test(need.styles.join(' ')), kind)
    assert.ok(!need.calls.some((c: any) => JSON.stringify(c).includes('lighter')), kind) // no additive glow
    assert.ok(lilac.test(work) && !amber.test(work), kind)
    assert.ok(!amber.test(idle) && !lilac.test(idle), kind)
  }
})

test('working ripples move with the clock and hold under reduced motion; needs-you is the same at every moment, still or not', () => {
  const st = (state: string, t: number, still = false) => draw('satellite', state, { t, still }).styles.join(' ')
  assert.notEqual(st('working', 0), st('working', 0.7)) // control: the test can see motion
  assert.equal(st('working', 0, true), st('working', 0.7, true))
  assert.equal(st('needs-you', 0), st('needs-you', 0.4))
  assert.equal(st('needs-you', 0), st('needs-you', 0.73))
})

test('a working bot that holds an open item: the lilac halo, ripples and turning wheel, and one steady amber ring on a casing, drawn after them', () => {
  const amber = /255,184,92/
  for (const kind of ['station', 'satellite']) {
    const both = draw(kind, 'working', { need: true })
    const at = both.styles.map((s, i) => (amber.test(s) ? i : -1)).filter((i) => i >= 0)
    const lilac = both.styles.map((s, i) => (/214,196,255/.test(s) ? i : -1)).filter((i) => i >= 0)
    assert.ok(at.length >= 2 && lilac.length >= 2, kind) // the ring and its dot; the halo and the ripples
    assert.ok(Math.min(...at) > Math.max(...lilac), `${kind}: the amber is on top of the working light`)
    assert.ok(both.calls.some((c: any) => JSON.stringify(c).includes('drawImage')), kind)
    const st = (t: number) => draw(kind, 'working', { need: true, t }).styles
    assert.notDeepEqual(st(0), st(0.7)) // it still moves
    assert.deepEqual(st(0).filter((s) => amber.test(s)), st(0.7).filter((s) => amber.test(s))) // the amber does not
    assert.ok(!draw(kind, 'working').styles.some((s) => amber.test(s)), kind) // control: with no item, no amber
  }
})

test('an idle bot is drawn dimmer than a working one, and paused dimmer still', () => {
  const top = (state: string) => Math.max(...draw('station', state, { still: true }).alphas)
  assert.ok(top('idle') < top('working'))
  assert.ok(top('paused') < top('idle'))
})
