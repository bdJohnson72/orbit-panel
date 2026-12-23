// The layout edges (2026-12-21), each a rule of the one layout pass or of the header, in both skies:
//   label distance  a bot's label more than FAR_ROWS (1.6) rows from its bot has a thin line that joins the two
//   ring inside     a rim seat's amber or working ring stays inside the panel at every turn of the rim, at 440 px too
//   drawer refit    with the rail docked, the open decide drawer takes its strip and the sky fits the rest; in the sidebar it opens over it
//   header fits     at 440 px "Out working" and the gear are whole: zero counts go, the button shortens, then the words
// Each has a bad control: the rule taken out goes red.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { botLabels, headerNeeds } from './helpers/edges.ts'
import { NOW, realSky } from './helpers/layout-sky.ts'
import { MEASURE, type Shape } from './helpers/overlap.ts'
import { loadPanel, type Panel } from './helpers/panel-vm.ts'

type Mutate = (name: string, src: string) => string
const edit = (file: string, from: string, to: string): Mutate => (name, src) => {
  if (name !== file) return src
  assert.ok(src.includes(from), `mutation target missing in ${file}: ${from}`)
  return src.split(from).join(to)
}
const SIZES = ['small', 'default', 'large'] as const
const SKIES = ['dark', 'light'] as const
type Opts = { sky?: (typeof SKIES)[number]; mutate?: Mutate; tilt?: number; drawer?: boolean }
async function panel(w: number, size: (typeof SIZES)[number] = 'default', o: Opts = {}) {
  const p = await loadPanel({ w, h: w > 1000 ? 1000 : 900, now: NOW, mutate: o.mutate })
  const s = realSky(size)
  Object.assign(s.settings, { sky: o.sky ?? 'dark', tilt: o.tilt ?? 0 })
  await p.snap(s)
  if (o.drawer) p.run('toggleDecide(true)')
  return p
}
function at(p: Panel, t: number) {
  p.run(`S.clock = ${t}; S.t = ${t}; S.lastDraw = 0; S.raf = 0; S.last = 0; place(0)`)
  p.log.length = 0
  p.run(`S.lastDraw = 0; S.raf = 0; S.last = 1e9; frame(1e9 + 100)`)
}
const CLOCKS = [0, 37, 120, 233, 401, 555, 777]
const FAR = 1.65 // rows, with a hundredth or two of rounding over the rule's 1.6

async function farLabels(mutate?: Mutate) {
  const bad: string[] = []
  const seen = { labels: 0, line: 0 }
  for (const sky of SKIES) for (const w of [440, 800, 1600]) for (const size of SIZES) {
    const p = await panel(w, size, { sky, mutate })
    for (const t of CLOCKS) {
      at(p, t)
      for (const l of botLabels(p)) {
        seen.labels++
        if (l.line) seen.line++
        if (l.rows > FAR && !l.line) bad.push(`${sky} ${w} ${size} t ${t}: "${l.txt}" is ${l.rows.toFixed(1)} rows away, no line`)
      }
    }
  }
  return { bad, seen }
}
test('label distance: a bot label more than 1.6 rows from its bot has a thin line to it (both skies, 440 to 1600, three sizes)', async () => {
  const r = await farLabels()
  assert.deepEqual(r.bad.slice(0, 12), [], `${r.bad.length} far labels of ${r.seen.labels}`)
  assert.ok(r.seen.labels > 0 && r.seen.line > 0, JSON.stringify(r.seen)) // the crowded sidebar does need it
})
test('bad control: with no line, a far label is left on its own', async () => {
  assert.ok((await farLabels(edit('orbit.js', 'if (L.lead) ', 'if (false) '))).bad.length > 0)
})

// The widest ring a rim bot wears (bots.js waitRing, openRing; 7 px further out on one that works and waits) at every seat angle: how far it passes the panel, the worst over a whole turn.
const RINGS = `Math.max(...S.bodies.filter((b) => b.kind === 'bot').flatMap((b) => {
  const size = b.botSize * OrbitBots.RIM_SCALE * S.sx
  const r = Math.max(16, size * (b.bot.kind === 'station' ? 1.25 : 2.1)) + 7 + 1.1
  const L = S.dl || 0
  return Array.from({ length: 120 }, (_, i) => { const a = (i * Math.PI) / 60, x = scrX(Math.cos(a) * b.orbitR), y = scrY(Math.sin(a) * b.orbitR); return Math.max(L + r - x, x + r - S.sw, r - y, y + r - S.h) })
}))`
async function ringsPast(mutate?: Mutate) {
  const bad: string[] = []
  for (const w of [360, 440, 800, 1600]) for (const tilt of [0, 40]) for (const drawer of w === 1600 ? [false, true] : [false]) {
    const p = await panel(w, 'default', { tilt, drawer, mutate })
    at(p, 0)
    const over = p.run(RINGS) as number
    if (over > 0) bad.push(`${w} px, view angle ${tilt}${drawer ? ', drawer' : ''}: past the edge by ${over.toFixed(1)}`)
  }
  return bad
}
test('ring inside the panel: every rim seat keeps its whole ring in the panel at every turn (360 to 1600 px)', async () => {
  assert.deepEqual(await ringsPast(), [])
})
test('the edge tab is gone and so is its room: the sky is centred in the panel, and does not shift when the last wait is answered', async () => {
  for (const w of [360, 440, 800]) assert.equal((await panel(w)).run('S.cx'), w / 2)
  const p = await panel(440)
  const fit = () => JSON.stringify(p.run('[S.cx, S.sx, S.sy]'))
  const before = fit()
  const s = realSky()
  s.settings.tilt = 0 // as panel() had it: the sidebar's sky is as tall as the panel, so another view angle is another fit
  for (const b of s.bots) if (b.state === 'needs-you') b.state = 'idle'
  s.decide.items = []
  await p.snap(s)
  assert.equal(p.run('S.star.n'), 0)
  assert.equal(fit(), before)
})
test('bad control: with the inset taken out the rings are cut at 440 px', async () => {
  const bad = await ringsPast(edit('layout.js', 'const over = seat * s + reach - half', 'const over = -1'))
  assert.ok(bad.some((x) => x.startsWith('440')), bad.join('\n'))
})

test('drawer refit: docked, the open drawer takes its strip and nothing in the sky is under it; closed, the sky is as it was', async () => {
  for (const sky of SKIES) for (const size of SIZES) {
    const p = await panel(1600, size, { sky })
    at(p, 120)
    const before = JSON.stringify(p.run('[S.cx, S.sx, S.sy]'))
    p.run('toggleDecide(true)')
    at(p, 120)
    const dw = parseFloat(p.run(`$('decide').style.width`))
    assert.ok(dw >= 320, String(dw))
    const m = JSON.parse(p.run(MEASURE)) as { shapes: Shape[] }
    const under = m.shapes.filter((s) => (s.c ? s.c[0] - s.c[2] : s.b![0]) < dw - 0.5).map((s) => s.id)
    assert.deepEqual(under, [], `${sky} ${size}`)
    p.run('toggleDecide(false)')
    assert.equal(JSON.stringify(p.run('[S.cx, S.sx, S.sy]')), before)
  }
})
test('drawer refit: in the sidebar (440 px, no docked rail) the drawer opens over the sky, which keeps its place', async () => {
  const p = await panel(440)
  const before = JSON.stringify(p.run('[S.cx, S.sx, S.sy]'))
  p.run('toggleDecide(true)')
  assert.equal(p.run(`$('decide').hidden`), false)
  assert.equal(JSON.stringify(p.run('[S.cx, S.sx, S.sy]')), before)
})
test('drawer refit: a held hover does not outlive the move (the clock would stand still on a body no longer under the pointer)', async () => {
  const p = await panel(1600)
  p.run(`S.hoverId = S.bodies.find((b) => b.kind === 'planet').id`)
  p.run('toggleDecide(true)')
  assert.equal(p.run('S.hoverId'), null)
})

// the header, with every count above zero, with zeros, zoomed, and with the calm line
async function header(w: number, kind: 'full' | 'zeros' | 'calm' | 'calmfull' | 'zoom' | 'down', mutate?: Mutate) {
  const p = await loadPanel({ w, h: 900, now: NOW, mutate })
  const s = realSky()
  const dots = s.planets.flatMap((q: any) => q.moons.flatMap((m: any) => m.agents))
  if (kind === 'full' || kind === 'zoom' || kind === 'calmfull') {
    Object.assign(dots[1], { state: 'done', outcome: 'failure' })
    Object.assign(s.bots[11].astronauts[0], { since: NOW - 9e6, progressAt: NOW - 9e6 })
  }
  p.run(`$('back').hidden = true; $('score-calm').hidden = true`) // as index.html has them
  if (kind.startsWith('calm')) {
    for (const b of s.bots) if (b.state === 'needs-you') b.state = 'idle'
    s.decide.items = []
  }
  if (kind === 'down') s.sources = { down: 'Orca CLI not answering since 09:41' }
  await p.snap(s)
  if (kind.startsWith('calm')) p.run('S.calm = { quietSince: Date.now() - 740 * 60000, dayStart: null }; renderCalm(S.raw)')
  if (kind === 'zoom') p.run(`zoom(S.bodies.find((b) => b.kind === 'planet').id)`)
  return p
}
test('header fits: from 360 to 800 px the counts, "Out working" and the gear lie inside the panel, whatever the counts', async () => {
  const bad: string[] = []
  for (const w of [360, 440, 520, 620, 800]) for (const kind of ['full', 'zeros', 'calm', 'calmfull', 'zoom', 'down'] as const) {
    const h = headerNeeds(await header(w, kind))
    if (h.need > w) bad.push(`${w} ${kind}: needs ${Math.round(h.need)} (${h.parts.join(' | ')})`)
    if (!h.parts.some((x) => x.startsWith('Out')) || !h.parts.includes('gear')) bad.push(`${w} ${kind}: a control is missing`)
  }
  assert.deepEqual(bad, [])
})
test('header: 440 px drops the zero counts and shortens the button; a count without its word still says it to a screen reader; wide keeps the words', async () => {
  const z = headerNeeds(await header(440, 'zeros'))
  assert.ok(!z.parts.some((x) => x.startsWith('0')), z.parts.join(' | '))
  assert.ok(z.parts.some((x) => /^Out · \d+$/.test(x)), z.parts.join(' | '))
  const wide = headerNeeds(await header(1600, 'zeros'))
  assert.ok(wide.parts.some((x) => /working$/.test(x)) && !wide.parts.some((x) => /failing|stuck/.test(x)), wide.parts.join(' | ')) // trouble shows only when there is some
  const p = await header(440, 'full')
  assert.match(p.run(`$('score-stuck').title`), /stuck/)
})
