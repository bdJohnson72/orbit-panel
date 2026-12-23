// The skies the generic overlap test sweeps (test/layout-overlap.test.ts) and the hover card's (test/layout-cards.test.ts): the real sky
// at each width, in each sky, at each label size, with the drawer closed or open.
import assert from 'node:assert/strict'

import { NOW, realSky } from './layout-sky.ts'
import { loadPanel, type Panel } from './panel-vm.ts'

export type Mutate = (name: string, src: string) => string
export const edit = (file: string, from: string, to: string): Mutate => (name, src) => {
  if (name !== file) return src
  assert.ok(src.includes(from), `mutation target missing in ${file}: ${from}`)
  return src.split(from).join(to)
}

/** The pass with no memory of where a label was: each takes the best spot of the moment, as before 2026-12-22. */
export const forgets = edit('layout.js', '    if (!it.was) return null\n', '    return null\n')
export const both = (...m: Mutate[]): Mutate => (name, src) => m.reduce((s, f) => f(name, s), src)

/** The frame at clock t, after the second before it ran as on screen (ten frames 0.1 s apart, so a name the pass hid has faded as it
 * would), with only that frame in the canvas recording. A label drawn too faint to see (alpha under 0.15) is not a box. */
export function at(p: Panel, t: number) {
  for (let i = 10; i >= 1; i--) p.run(`S.clock = ${t} - ${i} * 0.1; S.t = S.clock; S.lastDraw = 0; S.raf = 0; S.last = 1e9; frame(1e9 + 100)`)
  p.log.length = 0
  p.run(`S.clock = ${t}; S.t = ${t}; S.lastDraw = 0; S.raf = 0; S.last = 1e9; frame(1e9 + 100)`)
}

export type Sky = 'dark' | 'light'
export const WIDTHS: Array<[number, number, Sky]> = [[1920, 1080, 'dark'], [1600, 1000, 'dark'], [800, 1000, 'dark'], [440, 900, 'dark'], [1600, 1000, 'light'], [800, 1000, 'light'], [440, 900, 'light']]
export const FEW: typeof WIDTHS = [[1920, 1080, 'dark'], [800, 1000, 'dark']] // enough for a bad control
export const SIZES = ['small', 'default', 'large'] as const
// clocks across many layout steps, on a step and between two (the pass runs per step; a frame between two must hold as well)
export const CLOCKS = [0, 0.5, 37, 37.4, 120.25, 233, 401.7, 555, 642.9, 777, 899.5]

export async function realPanel(w: number, h: number, sky: Sky, size: (typeof SIZES)[number], drawer: boolean, mutate?: Mutate) {
  const p = await loadPanel({ w, h, now: NOW, mutate })
  const s = realSky(size)
  s.settings.sky = sky
  // agents in every state: three wait on you, two failed, two finished, the rest work
  const dots = s.planets.flatMap((q: any) => q.moons.flatMap((m: any) => m.agents))
  dots.forEach((a: any, i: number) => i % 3 === 0 ? (a.state = 'blocked') : i % 4 === 1 ? Object.assign(a, { state: 'done', outcome: 'failure', since: NOW - 1000 }) : i % 5 === 2 && Object.assign(a, { state: 'done', outcome: 'success', since: NOW - 1000 }))
  await p.snap(s)
  assert.equal(p.run('SKY.id'), sky)
  if (drawer) p.run('toggleDecide(true)')
  assert.equal(p.run(`$('decide')`).hidden, !drawer)
  return p
}
