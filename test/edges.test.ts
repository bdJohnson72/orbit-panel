// The layout edges (2026-12-21), each a rule of the one layout pass or of the header, in both skies:
//   label distance  a bot's label more than FAR_ROWS (1.6) rows from its bot shortens to the name and is placed again; still far, a thin
//                   line joins the two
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
  const seen = { labels: 0, short: 0, line: 0 }
  for (const sky of SKIES) for (const w of [440, 800, 1600]) for (const size of SIZES) {
    const p = await panel(w, size, { sky, mutate })
    for (const t of CLOCKS) {
      at(p, t)
      for (const l of botLabels(p)) {
        seen.labels++
        if (!l.txt.includes(' · ')) seen.short++
        if (l.line) seen.line++
        if (l.rows > FAR && (l.txt.includes(' · ') || !l.line)) bad.push(`${sky} ${w} ${size} t ${t}: "${l.txt}" is ${l.rows.toFixed(1)} rows away${l.line ? '' : ', no line'}`)
      }
    }
  }
  return { bad, seen }
}
test('label distance: a bot label more than 1.6 rows from its bot is its name alone, with a thin line to it (both skies, 440 to 1600, three sizes)', async () => {
  const r = await farLabels()
  assert.deepEqual(r.bad.slice(0, 12), [], `${r.bad.length} far labels of ${r.seen.labels}`)
  assert.ok(r.seen.short > 0 && r.seen.line > 0, JSON.stringify(r.seen)) // the crowded sidebar does need both
})
test('bad controls: no short name, and no line, each leave a far label', async () => {
  const [noShort, noLine] = await Promise.all([farLabels(edit('layout.js', 'if (!it.short || ', 'if (true || ')), farLabels(edit('orbit.js', 'if (L.lead) ', 'if (false) '))])
  assert.ok(noShort.bad.some((x) => x.includes(' · ')), 'no short name')
  assert.ok(noLine.bad.some((x) => x.endsWith('no line')), 'no line')
})
test('a label that is near keeps its full words', async () => {
  const p = await panel(1600)
  at(p, 0)
  assert.ok(botLabels(p).some((l) => l.txt.includes(' · working') && l.rows <= FAR))
})

// The ring a rim bot wears (bots.js waitRing, busyRings) at every seat angle: how far it passes the panel, the worst over a whole turn.
const RINGS = `Math.max(...S.bodies.filter((b) => b.kind === 'bot' && b.where === 'rim').flatMap((b) => {
  const size = b.botSize * OrbitBots.RIM_SCALE * S.sx
  const r = Math.max(16, size * (b.bot.kind === 'station' ? 1.25 : 2.1)) + 1.1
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
// the same rings against the decide drawer's edge tab (26 x 128 px, the middle of the left edge), whoever turns past it
const ON_TAB = `Math.max(...S.bodies.filter((b) => b.kind === 'bot' && b.where === 'rim').flatMap((b) => {
  const size = b.botSize * OrbitBots.RIM_SCALE * S.sx
  const r = Math.max(16, size * (b.bot.kind === 'station' ? 1.25 : 2.1)) + 3 // the ring with its dot
  return Array.from({ length: 360 }, (_, i) => { const a = (i * Math.PI) / 180, x = scrX(Math.cos(a) * b.orbitR), y = scrY(Math.sin(a) * b.orbitR); return r - Math.hypot(x - Math.min(x, 26), y - Math.max(S.h / 2 - 64, Math.min(y, S.h / 2 + 64))) })
}))`
async function onTab(mutate?: Mutate) {
  const bad: string[] = []
  for (const w of [360, 440, 800, 1600]) for (const tilt of [0, 50]) {
    const p = await panel(w, 'default', { tilt, mutate })
    at(p, 0)
    assert.equal(p.run(`$('decide-tab').hidden`), false)
    const v = p.run(ON_TAB) as number
    if (v > 0) bad.push(`${w} px, view angle ${tilt}: ${v.toFixed(1)} px under the tab`)
  }
  return bad
}
test('edge tab: no rim bot or its ring passes under it at any turn (360 to 1600 px)', async () => {
  assert.deepEqual(await onTab(), [])
})
test('bad control: with no room kept for the tab, bots pass under it', async () => {
  assert.ok((await onTab(edit('orbit.js', '!== false ? TAB_W : 0', '!== false ? 0 : 0'))).length > 0)
})
test('edge tab: its room is kept when the last wait is answered, so the sky does not shift', async () => {
  const p = await panel(440)
  const fit = () => JSON.stringify(p.run('[S.cx, S.sx, S.sy]'))
  const before = fit()
  const s = realSky()
  for (const b of s.bots) if (b.state === 'needs-you') b.state = 'idle'
  s.decide.items = []
  await p.snap(s)
  assert.equal(p.run(`$('decide-tab').hidden`), true)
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

test('a label that had to be short stays short for a while, so it does not switch back and forth as planets pass (control: no hold switches more)', async () => {
  const switches = async (mutate?: Mutate) => {
    const p = await panel(1600, 'default', { sky: 'light', tilt: 50, mutate })
    let prev: Record<string, boolean> = {}
    let n = 0
    for (let t = 0; t < 240; t++) {
      const cur = JSON.parse(p.run(`S.clock = ${t}; S.t = ${t}; place(0); JSON.stringify(Object.fromEntries([...S.lay.labs].map(([k, l]) => [k, l.txt.includes(' · ')])))`))
      for (const k in cur) if (k in prev && prev[k] !== cur[k]) n++
      prev = cur
    }
    return n
  }
  const [held, free] = await Promise.all([switches(), switches(edit('orbit.js', 'const SHORT_HOLD_S = 120', 'const SHORT_HOLD_S = 0'))])
  assert.ok(held * 2 < free, `${held} switches held, ${free} without`)
})
test('the hold ends with the size it was for: labels cut beside the open drawer have their words back when it closes', async () => {
  const p = await panel(1600, 'default', { sky: 'light' })
  const forms = () => p.run(`JSON.stringify([...S.lay.labs].map(([k, l]) => [k, l.txt.includes(' · ')]))`)
  at(p, 120)
  const before = forms()
  p.run('toggleDecide(true)')
  at(p, 121)
  assert.notEqual(forms(), before) // the narrower sky does cut one
  p.run('toggleDecide(false)')
  at(p, 120)
  assert.equal(forms(), before)
})
