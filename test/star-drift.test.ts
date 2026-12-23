// The star drifts (approved 2026-12-22): an 8 s loop, in every state, so movement never says that something waits. Its pictures are painted
// ahead, a few ms at a time, and blended (panel/fire.js); it stands still under Still sky, when the system asks for reduced motion, under a
// hovered card (the sky's clock stops) and in a hidden panel. Bad controls: a star that moves with Still sky on, a calm star that stands
// still while the waiting one moves, one that never moves, one that paints while hidden, and one that paints it all in one task.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { cluttered } from './helpers/cluttered.ts'
import { loadPanel, type Panel } from './helpers/panel-vm.ts'

type Mutate = (name: string, src: string) => string
const edit = (file: string, from: string, to: string): Mutate => (name, src) => {
  if (name !== file) return src
  assert.ok(src.includes(from), `mutation target missing in ${file}: ${from}`)
  return src.split(from).join(to)
}
const NOON = new Date(2026, 11, 22, 12, 0, 0).getTime()
type State = 'calm' | 'burn' | 'old'

/** Nothing waits, one from this morning, or one from yesterday; sun: a project is the sun. */
function sky(state: State, sun = false) {
  const s: any = cluttered()
  for (const p of s.planets) for (const m of p.moons) for (const a of m.agents) a.state = 'working'
  for (const b of s.bots) if (b.state === 'needs-you') b.state = 'idle'
  const items = state === 'calm' ? [] : [{ key: 'k', botId: s.bots[0].id, bot: s.bots[0].name, number: 1, title: 'Item', since: NOON - (state === 'old' ? 30 : 1) * 3_600_000, sent: {}, note: null, questions: [{ prompt: 'Ship it?', options: ['Yes', 'No'], rec: 0 }] }]
  s.decide = { on: true, readOnly: false, items }
  s.sources = { down: null }
  if (sun) s.sun = { mode: 'project', label: 'Operations', project: 'Operations' }
  return s
}
/** A small star, so its loop paints fast; dpr: the screen's pixel ratio. */
async function load(state: State, o: { sun?: boolean; motion?: 'auto' | 'reduced' | 'full'; system?: boolean; dpr?: number; mutate?: Mutate } = {}): Promise<Panel> {
  const p = await loadPanel({ w: 440, h: 700, now: NOON, motion: o.motion ?? 'auto', system: o.system ?? false, mutate: o.mutate })
  if (o.dpr) p.run(`devicePixelRatio = ${o.dpr}; resize()`)
  await p.snap(sky(state, o.sun))
  p.frame(0)
  return p
}
/** The sky runs for a while: a frame, then what it asked for when idle, until the whole loop could be painted. */
async function run(p: Panel, frames = 20) {
  for (let i = 0; i < frames; i++) {
    p.frame(0)
    await p.advance(1)
  }
}
/** The star's picture at clock t: the star's own canvas as the frame at t leaves it, read from the pictures drawn into it. */
function star(p: Panel, t: number): string {
  p.frame(t)
  p.run(`{ const x = starSprite.all.getContext('2d'); if (!Array.isArray(x.seen)) { x.seen = []; x.clearRect = () => (x.seen = []); x.drawImage = (c) => x.seen.push([x.globalAlpha, c.pixels.reduce((h, v) => Math.imul(h ^ v, 16777619), 7)]) } starSprite.step = null }`)
  return p.run(`starFire(S.star.n ? (S.star.old ? 'old' : 'burn') : 'calm'); JSON.stringify(starSprite.all.getContext('2d').seen)`)
}
const TIMES = [0, 0.5, 1.3, 2.9, 4.1, 7.7]
const looks = (p: Panel) => new Set(TIMES.map((t) => star(p, 100 + t))).size

const drifts = async (mutate?: Mutate) => {
  for (const [state, sun] of [['burn', false], ['old', false], ['burn', true], ['old', true], ['calm', false]] as const) {
    const p = await load(state, { sun, mutate })
    await run(p)
    star(p, 100) // the loop starts on the first frame after it is whole
    assert.equal(looks(p), TIMES.length, `the ${state} star stands still${sun ? ' with a sun set' : ''}`)
    assert.equal(star(p, 103), star(p, 111), 'it is back where it was after 8 s')
    assert.notEqual(star(p, 103), '[]')
  }
}
test('every star drifts: waiting, from before today, a set sun that burns, and the calm one; the loop is 8 s', () => drifts())
test('planted failure: the calm star stands still while the waiting one moves (caught)', async () => {
  await assert.rejects(drifts(edit('orbit.js', 'const still = S.reduced\n  const whole', "const still = S.reduced || s.key.startsWith('calm')\n  const whole")), /the calm star stands still/)
})

const stands = async (mutate?: Mutate) => {
  for (const state of ['calm', 'burn', 'old'] as const) for (const o of [{ motion: 'reduced' }, { system: true }] as const) {
    const p = await load(state, { ...o, mutate })
    await run(p)
    assert.equal(looks(p), 1, `the ${state} star moves with ${'motion' in o ? 'Still sky on' : 'reduced motion asked for'}`)
  }
  // switched on in the middle of the loop, and off again
  const p = await load('burn', { mutate })
  await run(p)
  star(p, 100)
  assert.equal(looks(p), TIMES.length)
  await p.run(`setMotion('reduced')`)
  assert.equal(looks(p), 1, 'the star moves with Still sky on')
  await p.run(`setMotion('auto')`)
  star(p, 100)
  assert.equal(looks(p), TIMES.length, 'it drifts again with Still sky off')
}
test('it stands still with Still sky on, and when the system asks for reduced motion', () => stands())
test('planted failure: the star moves with Still sky on (caught)', async () => {
  await assert.rejects(stands(edit('orbit.js', 'const still = S.reduced\n  const whole', 'const still = false\n  const whole')), /moves with Still sky on/)
})
test('under Still sky it paints the one picture it shows, sharp, and no more', async () => {
  const p = await load('burn', { motion: 'reduced', dpr: 2 })
  assert.equal(p.run('starSprite.keys.length'), 0)
  await run(p)
  assert.equal(p.run('starSprite.keys.length'), 1)
  assert.equal(p.run('starSprite.keys[0].width'), p.run('starSprite.all.width'))
})

test('a hovered card stops the star with the rest of the sky', async () => {
  const p = await load('calm')
  await run(p)
  p.run('S.clock = null; S.t = 50; S.hoverId = "sun"; globalThis.steps = []; for (let i = 0; i < 40; i++) { S.last = i * 50 + 1; S.lastDraw = 0; frame(i * 50 + 50); steps.push(starSprite.step) }')
  assert.equal(p.run('new Set(steps).size'), 1)
  p.run('S.hoverId = null; steps = []; for (let i = 0; i < 40; i++) { S.last = i * 50 + 1; S.lastDraw = 0; frame(i * 50 + 50); steps.push(starSprite.step) }')
  assert.ok(p.run('new Set(steps).size') > 15)
})

const rests = async (mutate?: Mutate) => {
  const p = await load('burn', { mutate })
  await p.advance(1) // the still picture
  p.run('document.hidden = true')
  await run(p, 10) // a hidden panel draws a frame for each snapshot (kick's wake timer)
  assert.equal(p.run('starSprite.keys.length'), 1, 'it paints while hidden')
  p.run('document.hidden = false')
  await run(p)
  assert.equal(p.run('starSprite.keys.length'), 16)
}
test('a hidden panel paints nothing more for the star', () => rests())
test('planted failure: a star that paints its loop while the panel is hidden (caught)', async () => {
  await assert.rejects(rests(edit('orbit.js', '!still && !document.hidden', '!still')), /it paints while hidden/)
})

const slices = async (mutate?: Mutate) => {
  const p = await load('burn', { dpr: 2, mutate })
  // a clock that each painted row moves on by 0.2 ms
  p.run('globalThis.long = 0; { let t = performance.now(); performance.now = () => t; const was = OrbitFire.film; starSprite = null; OrbitFire.film = (r, s) => { const f = was(r, s), w = f.work; f.work = (o, spent) => { const a = t; const d = w(o, () => ((t += 0.2), spent())); long = Math.max(long, t - a); return d }; return f } }')
  await run(p, 400)
  assert.equal(p.run('starSprite.keys.length'), 16)
  assert.ok(p.run('long') <= 6, `a slice took ${p.run('long').toFixed(1)} ms`)
}
test('the loop is painted in slices of about 5 ms', () => slices())
test('planted failure: the loop painted a whole picture at a time (caught)', async () => {
  await assert.rejects(slices(edit('orbit.js', 'performance.now() >= end', 'false')), /a slice took/)
})

test('a new state shows at once, and lets the old pictures go; the star holds under 10 MB at its largest', async () => {
  const p = await load('burn', { dpr: 2 })
  await run(p)
  p.run('globalThis.was = [...starSprite.keys, starSprite.all]')
  await p.snap(sky('old'))
  p.frame(0)
  assert.ok(p.run('starSprite.key').startsWith('old'))
  assert.ok(p.run('was.every((c) => c.width === 0)'))
  p.run('STAR.made = [36]; starSprite = null; { const was = OrbitFire.film; OrbitFire.film = (r, s) => { const f = was(r, s); f.work = () => !!++f.done; return f } }') // the sizes only: no painting
  await run(p)
  const mb = p.run('[...starSprite.keys, starSprite.all, starSprite.ball].reduce((n, c) => n + c.width * c.height * 4, 0) / 1e6')
  assert.ok(mb > 5 && mb < 10, `${mb.toFixed(1)} MB`)
})
