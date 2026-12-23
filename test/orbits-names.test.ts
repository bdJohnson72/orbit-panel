// A planet's name keeps its spot (2026-12-22): how often one changes its place beside its planet over a lap, 12 projects and 15 bots, the busy
// projects inside. A change is an offset that jumps by more than 6 px from one layout step to the next; one back is to a spot it left in the last 15 s.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { forgets, type Mutate } from './helpers/layout-panels.ts'
import { NOW } from './helpers/layout-sky.ts'
import { loadPanel } from './helpers/panel-vm.ts'
import { seatSky } from './helpers/seat-sky.ts'

const MOST_USED = ['Sales', 'Hub', 'Tools', 'Lectures', 'Prism', 'Notes', 'Repo two']
async function lap(w: number, h: number, mutate?: Mutate) {
  const p = await loadPanel({ w, h, now: NOW, mutate })
  const s: any = seatSky(12)
  const rank = (q: any) => (MOST_USED.indexOf(q.name) + 1 || 99)
  s.orbits = { order: [...s.planets].sort((a, b) => rank(a) - rank(b)).map((q) => q.id), of: 12 }
  await p.snap(s)
  const at = new Map<string, [number, number]>()
  const left: { id: string; t: number; x: number; y: number }[] = []
  let back = 0
  for (let t = 0; t <= 252; t++) {
    p.run(`S.clock = S.t = ${t}; place(0)`)
    for (const [id, x, y] of JSON.parse(p.run('JSON.stringify([...S.lay.names].map(([k, n]) => [k, n.ox, n.oy]))')) as [string, number, number][]) {
      const q = at.get(id)
      if (q && Math.hypot(q[0] - x, q[1] - y) > 6) {
        if (left.some((e) => e.id === id && t - e.t <= 15 && Math.hypot(e.x - x, e.y - y) < 6)) back++
        left.push({ id, t, x: q[0], y: q[1] })
      }
      at.set(id, [x, y])
    }
  }
  return { moves: left.length, back }
}

// Measured 103, 11 and 7 moves (236, 28 and 16 with no memory), and 2, 0 and 0 back (47, 4 and 3). The sidebar has little room: about 65 of its moves are forced.
for (const [w, h, moves, back] of [[440, 900, 115, 3], [800, 900, 15, 0], [1600, 1000, 10, 0]]) test(`${w} px: names seldom change their spot over a lap, and do not hop back and forth`, async () => {
  const r = await lap(w, h)
  assert.ok(r.moves <= moves && r.back <= back, JSON.stringify(r))
  const was = await lap(w, h, forgets) // bad control: no memory
  assert.ok(was.moves > moves && was.back > back, `without its memory: ${JSON.stringify(was)}`)
})
