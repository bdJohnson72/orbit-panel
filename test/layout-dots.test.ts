// Agent dots in the one layout pass: no name, label, joining line or the star covers an agent's dot (or an amber one's ring), over the
// generic overlap test's sky (13 projects, 15 bots) with agents in every state, in both skies, at each width and label size, the drawer
// closed and open. Bad controls: dots left out of the pass, and a line that is not checked, each go red.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { at, CLOCKS, edit, realPanel, SIZES, WIDTHS, type Mutate } from './helpers/layout-panels.ts'
import { covered, dotsOf } from './helpers/overlap.ts'

export async function sweep(widths = WIDTHS, sizes: readonly (typeof SIZES)[number][] = SIZES, mutate?: Mutate, clocks = CLOCKS) {
  const out: { w: number; size: string; kind: string; what: string }[] = []
  const seen = { amber: 0, red: 0, plain: 0 }
  for (const [w, h, sky] of widths) for (const size of sizes) for (const drawer of [false, true]) {
    const p = await realPanel(w, h, sky, size, drawer, mutate)
    for (const t of clocks) {
      at(p, t)
      for (const d of dotsOf(p)) seen[d.kind]++
      out.push(...covered(p).map((c) => ({ w, size, kind: c.kind, what: `${sky} ${w} ${size} drawer ${drawer ? 'open' : 'closed'} t ${t}: ${c.what}` })))
    }
  }
  return { out, seen }
}

test('no name, label, line or star covers an agent dot (both skies, 440 to 1920 px, three label sizes, drawer closed and open)', async () => {
  const r = await sweep()
  assert.ok(r.seen.amber > 500 && r.seen.red > 300 && r.seen.plain > 500, JSON.stringify(r.seen))
  const urgent = r.out.filter((x) => x.kind !== 'plain')
  assert.deepEqual(urgent.slice(0, 12).map((x) => x.what), [], `${urgent.length} amber or red dots covered`)
  const plain = r.out.filter((x) => x.kind === 'plain')
  assert.deepEqual(plain.slice(0, 12).map((x) => x.what), [], `${plain.length} of ${r.seen.plain} plain dots covered: ${JSON.stringify(Object.fromEntries([440, 800, 1600, 1920].map((w) => [w, plain.filter((x) => x.w === w).length])))}`)
})

const NARROW = WIDTHS.filter(([w, , sky]) => w === 440 && sky === 'light')
test('bad controls: the dots left out of the pass, and a line laid without looking, each cover some', async () => {
  const LINE = [27] // a clock at which a name's line has a dot in its way (names that keep their spot seldom need a line)
  const [noDots, blindLine, seeing] = await Promise.all([
    sweep(NARROW, ['default'], edit('orbit.js', "fixed.push({ c: [...p, dotReach(", "false && fixed.push({ c: [...p, dotReach(")),
    sweep(NARROW, SIZES, edit('layout.js', "hit += lineOn(", "hit += 0 * lineOn("), LINE),
    sweep(NARROW, SIZES, undefined, LINE)
  ])
  assert.ok(noDots.out.some((x) => x.kind !== 'plain' && /under label/.test(x.what)), 'no dots')
  assert.ok(blindLine.out.some((x) => /a line/.test(x.what)), 'blind line')
  assert.deepEqual(seeing.out, [], 'the pass itself, at the same clock')
})
