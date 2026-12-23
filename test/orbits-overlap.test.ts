// The planets on their shared orbits, over time (docs/DESIGN.md): 1 to 12 projects and 15 bots, five of them working, at 440, 800 and
// 1600 px. Nothing drawn lies on anything else or past the panel's edge: planets, names, bots, diamonds, the star with its number
// (helpers/overlap.ts faults, covered), and the agents' dots, which that measure leaves out: no dot on another project's planet, on a dot of
// another project, on a diamond, on a bot, or past the edge.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { dotFaults } from './helpers/dot-faults.ts'
import { at, edit, type Mutate } from './helpers/layout-panels.ts'
import { NOW } from './helpers/layout-sky.ts'
import { covered, faults } from './helpers/overlap.ts'
import { loadPanel } from './helpers/panel-vm.ts'
import { seatSky } from './helpers/seat-sky.ts'

const WIDTHS: [number, number][] = [[440, 900], [800, 1000], [1600, 1000]]
// One lap of the planets (252 s, the same for every orbit) in 7 s steps, then on to nineteen minutes in longer ones: the bots' ring and the
// agents' dots turn in other times, so a later lap meets them elsewhere.
const CLOCKS = Array.from({ length: 36 }, (_, i) => i * 7).concat(Array.from({ length: 30 }, (_, i) => 263.5 + i * 30.3))

async function sweep(w: number, h: number, ns: number[], mutate?: Mutate) {
  const out: string[] = []
  for (const n of ns) {
    const p = await loadPanel({ w, h, now: NOW, mutate })
    await p.snap(seatSky(n))
    for (const t of CLOCKS) {
      at(p, t)
      for (const f of [...faults(p), ...covered(p).map((c) => c.what), ...dotFaults(p)]) out.push(`${n} projects t ${t.toFixed(1)}: ${f}`)
    }
  }
  return out
}
const ALL = Array.from({ length: 12 }, (_, i) => i + 1)

for (const [w, h] of WIDTHS) test(`${w} px, 1 to 12 projects, 15 bots with five at work: over 19 minutes nothing in the sky lies on anything else`, async () => {
  const out = await sweep(w, h, ALL)
  assert.deepEqual(out.slice(0, 40), [], `${out.length} faults`)
})

// Two rules keep neighbours apart: the staggered places (orbits.js) and the room each whole system keeps (sys, field.js). Either is enough
// for no project's things to touch another's at this width, so the control takes both away: planets in line on neighbouring orbits, with only their discs apart.
const IN_LINE = edit('orbits.js', '(FIRST + s.from + ', '(FIRST + ')
test('bad control: planets in line that keep only their own discs apart, not their agents, are caught', async () => {
  const discs = edit('orbit.js', 'sys: reach(b) + SYS_ROOM * grown }', 'sys: 0 }')
  const between = async (mutate: Mutate) => (await sweep(800, 1000, [9, 12], mutate)).filter((f) => !f.includes(' on bot:'))
  assert.deepEqual(await between(IN_LINE), [], 'in line, their systems kept apart')
  const out = await between((n, src) => discs(n, IN_LINE(n, src)))
  assert.ok(out.length >= 8 && out.every((f) => f.includes(': dot ')), `${out.length} faults: ${out.slice(0, 5).join(', ')}`)
})
