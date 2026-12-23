// Nothing bunches up (the owner, 2026-12-22): the room between neighbouring planets over a full lap, with 11 projects and 15 bots. A planet, its
// name, its agents' dots and its bots' diamonds are one group (helpers/spacing.ts), and two groups keep a small planet's width apart. The
// planets of one orbit stay spread round the whole of it, so no side of the sky is left empty.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { at, edit, type Mutate } from './helpers/layout-panels.ts'
import { NOW } from './helpers/layout-sky.ts'
import { loadPanel } from './helpers/panel-vm.ts'
import { seatSky } from './helpers/seat-sky.ts'
import { closest, emptiest, emptiestHalf, groupsOf, smallPlanet } from './helpers/spacing.ts'

const LAP = 252
const STEP = 3 // s: a coarser one misses the closest moments (one shape measured 18 px at 9 s steps and 10 at 5 s)
const MOST_USED = ['Sales', 'Hub', 'Tools', 'Lectures', 'Prism', 'Notes', 'Repo two'] // the projects with agents at work, on the inner orbits

type Lap = { want: number; least: number; under: number; who: string; shares: number; half: number }
async function lap(w: number, h: number, busyInside: boolean, mutate?: Mutate): Promise<Lap> {
  const p = await loadPanel({ w, h, now: NOW, mutate })
  const s: any = seatSky(11)
  const rank = (q: any) => (MOST_USED.indexOf(q.name) + 1 || 99)
  if (busyInside) s.orbits = { order: [...s.planets].sort((a, b) => rank(a) - rank(b)).map((q) => q.id), of: 11 }
  await p.snap(s)
  const out: Lap = { want: smallPlanet(p), least: Infinity, under: 0, who: '', shares: 0, half: Infinity }
  for (let t = 0; t < LAP; t += STEP) {
    at(p, t)
    const c = closest(groupsOf(p))
    if (c.room < out.want) out.under++
    if (c.room < out.least) Object.assign(out, { least: c.room, who: `t ${t}: ${c.who}` })
    out.shares = Math.max(out.shares, ...emptiest(p).map((e) => e.shares))
    out.half = Math.min(out.half, emptiestHalf(p))
  }
  return out
}

// What the sky keeps today, in px: it may get better, never worse. Where the least is under a small planet's width (15.5 px at 440, 25.9 at
// 800, 37.2 at 1600), a name passes a neighbour, mostly the long "Seasonal reporting"; `under` is for how many of the 84 moments. (Before names kept
// their spots, test/orbits-names.test.ts, the least was 16.9, 12.1, 29.2, 20.4, 73.7 and 79.7: a name now stays where it has 14 px.)
const KEEPS = [
  { w: 440, h: 900, busyInside: false, least: 11, under: 2 },
  { w: 440, h: 900, busyInside: true, least: 12, under: 6 },
  { w: 800, h: 1000, busyInside: false, least: 26.5, under: 0 },
  { w: 800, h: 1000, busyInside: true, least: 32, under: 0 },
  { w: 1600, h: 1000, busyInside: false, least: 36, under: 1 },
  { w: 1600, h: 1000, busyInside: true, least: 61, under: 0 }
]
// The longest empty stretch of an orbit, in even shares: with 7 planets on 8 places the empty one makes 1.75, and planets making way for each
// other up to 2.11 (measured). And how many of the 11 planets the emptiest half of the sky has.
const SPREAD = 2.3
const HALF = 4
for (const k of KEEPS) test(`${k.w} px, ${k.busyInside ? 'the busy projects inside' : 'the projects as listed'}: planets with all that is theirs keep apart, and all round the star`, async () => {
  const r = await lap(k.w, k.h, k.busyInside)
  assert.ok(r.least >= k.least && r.under <= k.under, `${r.least.toFixed(1)} px at the least (keeps ${k.least}), under ${r.want.toFixed(1)} at ${r.under} moments (${k.under}); ${r.who}`)
  assert.ok(r.shares <= SPREAD, `a stretch of an orbit ${r.shares.toFixed(2)} even shares long is empty`)
  assert.ok(r.half >= HALF, `a half of the sky has ${r.half} of the 11 planets`)
})

test('bad control: planets bunched on one side with the other nearly empty, as in the picture the owner sent, are caught', async () => {
  for (const [w, h] of [[440, 900], [800, 1000], [1600, 1000]]) {
    const r = await lap(w, h, false, edit('orbits.js', '/ s.n) / s.places) % 1', '/ s.n) / s.places / 3) % 1'))
    assert.ok(r.least < r.want && r.shares > SPREAD && r.half < HALF, `${w} px: ${JSON.stringify(r)}`)
  }
})

// further apart than the times they had (225, 252 and 280 s), so that they pass within the one lap measured
test('bad control: orbits that take different times, so planets pass each other, are caught', async () => {
  for (const [w, h, least] of [[440, 900, 11], [800, 1000, 26.5], [1600, 1000, 36]]) {
    const r = await lap(w, h, false, edit('orbits.js', 'shape.map(([rx, ry]) => ({ rx, ry, T: LAP }))', 'shape.map(([rx, ry], i) => ({ rx, ry, T: [160, 252, 280][i] }))'))
    assert.ok(r.least < least, `${w} px: ${JSON.stringify(r)}`)
  }
})
