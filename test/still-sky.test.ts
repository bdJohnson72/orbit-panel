// Reduced motion and the "Still sky" switch. When the system asks for reduced motion (prefers-reduced-motion, motion left on "follow the
// system"), or the gear panel's Still sky switch is on, Orbit draws one still frame: no orbit motion, no twinkle, no meteor, no pulse.
// A change of state still shows, by colour and position: a new wait turns its dot amber, a finished one turns green, a finished
// worker's rail row says done. Each rule has a bad control.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createRequire } from 'node:module'

import { loadPanel, type Panel } from './helpers/panel-vm.ts'

type Mutate = (name: string, src: string) => string
const edit = (file: string, from: string, to: string): Mutate => (name, src) => {
  if (name !== file) return src
  assert.ok(src.includes(from), `mutation target missing in ${file}: ${from}`)
  return src.replace(from, to)
}
// the fixture's agent b3 (waiting on you in the fixture)
const b3 = (s: any) => s.planets.flatMap((p: any) => p.moons.flatMap((m: any) => m.agents)).find((a: any) => a.key === 'b3')
const snapWith = (patch: (s: any) => void = () => {}) => {
  const s = JSON.parse(readFileSync(new URL('./fixtures/sky-snapshot.json', import.meta.url), 'utf8'))
  s.settings.tilt = 35 // tipped, so the twinkle, belt and meteors all draw
  patch(s)
  return s
}
const draw = (p: Panel, t: number) => {
  p.log.length = 0
  p.frame(t)
  return p.log.map((c) => JSON.stringify(c)).join('\n')
}
const Sc = createRequire(import.meta.url)('../panel/scenery.js')
const hash = createRequire(import.meta.url)('../panel/look.js').hash
// a clock at which a meteor is half way across a 360 x 640 panel
const METEOR_T = (() => {
  for (let t = 0; t < 600; t += 0.1) {
    const m = Sc.meteorAt(t, 360, 640, hash)
    if (m && Math.abs(m.u - 0.5) < 0.05) return Math.round(t * 10) / 10
  }
  throw new Error('no meteor in 600 s')
})()
// clocks far apart (a meteor half way across, a pulse, an orbit lap) draw the very same frame
async function stillAcrossClocks(p: Panel): Promise<boolean> {
  await p.snap(snapWith())
  draw(p, 1) // warm-up: the first frame builds cached gradients
  const a = draw(p, 40)
  return a === draw(p, METEOR_T) && a === draw(p, 662)
}

test('the system asks for reduced motion (motion: follow the system): one still frame; control: no system ask moves', async () => {
  assert.equal(await stillAcrossClocks(await loadPanel({ system: true, motion: 'auto' })), true)
  assert.equal(await stillAcrossClocks(await loadPanel({ system: false, motion: 'auto' })), false)
})

test('the Still sky switch in the gear panel: off by default, on stills the sky on demand (saved as motion: reduced), off lets it move', async () => {
  const p = await loadPanel({ system: false, motion: 'auto' })
  await p.snap(snapWith())
  p.run('toggleSettings(true)')
  assert.equal(p.run('SET.still.checked'), false)
  assert.equal(p.run('S.reduced'), false)
  p.posted.length = 0
  p.run(`SET.still.checked = true; SET.still.fire('change', {})`)
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r))
  assert.deepEqual(JSON.parse(JSON.stringify(p.posted.filter(([n]) => n === 'orbit.motion.set'))), [['orbit.motion.set', { motion: 'reduced' }]])
  assert.equal(p.run('S.reduced'), true)
  draw(p, 1)
  assert.equal(draw(p, 40), draw(p, 662))
  p.run(`SET.still.checked = false; SET.still.fire('change', {})`)
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r))
  assert.deepEqual(JSON.parse(JSON.stringify(p.posted.filter(([n]) => n === 'orbit.motion.set').pop())), ['orbit.motion.set', { motion: 'auto' }])
  assert.equal(p.run('S.reduced'), false)
})

test('the switch says when the system already stills the sky', async () => {
  const p = await loadPanel({ system: true, motion: 'auto' })
  await p.snap(snapWith())
  p.run('toggleSettings(true)')
  assert.equal(p.run('SET.still.checked'), false)
  assert.match(p.run('SET.stillNote.textContent') as string, /system/i)
  const q = await loadPanel({ system: false, motion: 'auto' })
  await q.snap(snapWith())
  q.run('toggleSettings(true)')
  assert.equal(q.run('SET.stillNote.textContent'), '')
})

// A probe (not a change of behaviour): each agent dot notes the colour it is drawn in (g.__col is not a canvas call: the recording
// stand-in logs any name), so a test reads the colour of one dot from the frame's log.
// A shooting star notes itself the same way (g.__shot).
const PROBE: Mutate = (name, src) =>
  edit('orbit.js', 'function shootingStar(b, x, y, u, sx0, sy0) {', 'function shootingStar(b, x, y, u, sx0, sy0) {\n  g.__shot(b.agent.key)')(
    name,
    edit('orbit.js', "const col = need ? COL.hot : a.state === 'done' ? COL.grn : COL.cyan", "const col = need ? COL.hot : a.state === 'done' ? COL.grn : COL.cyan; g.__col(a.key, col.join(','))")(name, src)
  )
const colourOf = (log: string, key: string) => (new RegExp(`\\["__col","${key}","([\\d,]+)"\\]`).exec(log) ?? [])[1]
const placeOf = (p: Panel, key: string) => JSON.parse(p.run(`JSON.stringify((() => { const b = S.bodies.find(b => b.agent && b.agent.key === '${key}'); return [Math.round(scrX(b.x)), Math.round(scrY(b.y))] })())`))
test('still sky: a new wait turns amber and a finished agent green, in the same place, and nothing moves after', async () => {
  const p = await loadPanel({ system: true, motion: 'auto', mutate: PROBE })
  await p.snap(snapWith((s) => (b3(s).state = 'working'))) // b3 not yet waiting
  draw(p, 1)
  assert.equal(colourOf(draw(p, 40), 'b3'), '127,220,255') // working: cyan
  const at = placeOf(p, 'b3')
  await p.snap(snapWith()) // b3 now waits on you (blocked)
  const waiting = draw(p, 40)
  assert.equal(colourOf(waiting, 'b3'), '255,162,87', 'the new wait is amber')
  assert.deepEqual(placeOf(p, 'b3'), at, 'in the same place')
  assert.equal(draw(p, 300), waiting, 'and it does not pulse')
  await p.snap(snapWith((s) => Object.assign(b3(s), { state: 'done', since: 1_039_000 }))) // finished a second before the frame
  const done = draw(p, 40)
  assert.equal(colourOf(done, 'b3'), '150,235,172', 'the finished agent is green')
  assert.deepEqual(placeOf(p, 'b3'), at, 'in the same place')
  assert.ok(!done.includes('"__shot"'), 'with no shooting star') // (it fades over 10 minutes, by its opacity, as before)
  assert.equal(draw(p, 40), done, 'and nothing moves')
})
test('bad control: under full motion the same wait pulses (two clocks differ) and a finished agent throws a shooting star', async () => {
  const p = await loadPanel({ system: false, motion: 'full', mutate: PROBE })
  await p.snap(snapWith())
  draw(p, 1)
  assert.notEqual(draw(p, 40), draw(p, 41.2))
  await p.snap(snapWith((s) => Object.assign(b3(s), { state: 'done', since: 1_039_000 })))
  assert.ok(draw(p, 40).includes('"__shot"'))
})

test('still sky: a finished worker\'s rail row says done (its class and text), with no movement', async () => {
  const { cluttered } = await import('./helpers/cluttered.ts')
  const p = await loadPanel({ w: 1920, h: 1000, system: true, motion: 'auto' })
  await p.snap(cluttered())
  p.frame(40)
  const s = cluttered()
  s.bots[1].astronauts[0].state = 'done'
  await p.snap(s)
  const row = JSON.parse(p.run(`JSON.stringify([S.railRows.get('s1').className, S.railRows.get('s1').children[2].textContent])`))
  assert.deepEqual(row, ['rail-row done plain', 'done'])
  draw(p, 1)
  assert.equal(draw(p, 40), draw(p, 45)) // (the bots' "working 4m" clocks read the wall clock, so stay within a minute)
})

test('bad controls: a still sky that keeps the amber pulse, or the twinkle, or meteors, moves between clocks (caught)', async () => {
  const pulse = edit('orbit.js', 'const pulse = still ? 0.6 : ', 'const pulse = false ? 0.6 : ')
  const twinkle = edit('orbit.js', 't, still: S.reduced })', 't, still: false })')
  const meteor = edit('orbit.js', 'const m = S.reduced ? null : ', 'const m = false ? null : ')
  for (const [name, m] of [['pulse', pulse], ['twinkle', twinkle], ['meteor', meteor]] as const) assert.equal(await stillAcrossClocks(await loadPanel({ system: true, motion: 'auto', mutate: m })), false, name)
})

test('bad control: a Still sky switch that saves nothing leaves the sky moving (caught)', async () => {
  const p = await loadPanel({ system: false, motion: 'auto', mutate: edit('orbit.js', "await setMotion(still.checked ? 'reduced' : 'auto')", '') })
  await p.snap(snapWith())
  p.run('toggleSettings(true)')
  p.run(`SET.still.checked = true; SET.still.fire('change', {})`)
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r))
  assert.equal(p.run('S.reduced'), false)
})
