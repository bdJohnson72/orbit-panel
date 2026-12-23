// One generic overlap test (P2, one layout pass): whatever placed them, no two things drawn in the sky overlap and every one stays inside
// the panel. It reads what a frame drew, not how it was placed: each planet, the sun and each bot as the disc it is drawn with (a bot out to
// its wing tips, or its working or needs-you ring), each worker's diamond, each label as the text or pill the canvas was given
// (fillText and roundRect in the recording canvas), and the star in the middle. Agents (unlabelled dots that
// orbit inside their planet's system) are not boxes here.
//
// Real skies: 1920, 1600, 800 and 440 px in the dark sky and 1600, 800 and 440 in the light one, label sizes small, default and large, the decide drawer closed and open, at clocks across many layout
// steps (on a step and between two); the hover card held on every body is test/layout-cards.test.ts. Random skies: seeded, any number of projects and bots in every
// state, any view angle. Bad control: the panel with the layout pass turned off goes red.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadPanel } from './helpers/panel-vm.ts'
import { NOW, randomSky } from './helpers/layout-sky.ts'
import { faults } from './helpers/overlap.ts'
import { at, both, CLOCKS, edit, FEW, forgets, realPanel, SIZES, WIDTHS, type Mutate } from './helpers/layout-panels.ts'

async function sweepReal(mutate?: Mutate, sizes: readonly (typeof SIZES)[number][] = SIZES, widths = WIDTHS) {
  const out: string[] = []
  let frames = 0
  for (const [w, h, sky] of widths)
    for (const size of sizes)
      for (const drawer of [false, true]) {
        const p = await realPanel(w, h, sky, size, drawer, mutate)
        for (const t of CLOCKS) {
          at(p, t)
          frames++
          out.push(...faults(p).map((f) => `${sky} ${w} ${size} drawer ${drawer ? 'open' : 'closed'} t ${t}: ${f}`))
        }
      }
  return { out, frames }
}

test('the real sky: nothing overlaps and everything stays inside the panel (both skies, 440 to 1920 px, three label sizes, drawer closed and open, 11 clocks)', async () => {
  const r = await sweepReal()
  assert.equal(r.frames, WIDTHS.length * 3 * 2 * CLOCKS.length)
  assert.deepEqual(r.out.slice(0, 40), [], `${r.out.length} faults`)
})

async function sweepRandom(mutate?: Mutate) {
  const out: string[] = []
  for (let seed = 1; seed <= 24; seed++) {
    const [w, h] = seed % 3 === 0 ? [1920, 1080] : seed % 3 === 1 ? [800, 1000] : [1280, 760]
    const p = await loadPanel({ w, h, now: NOW, mutate })
    await p.snap(randomSky(seed))
    for (const t of [3.3, 211, 640.5]) {
      at(p, t)
      out.push(...faults(p).map((f) => `seed ${seed} (${w}) t ${t}: ${f}`))
    }
  }
  return out
}

test('random skies (24 seeds, three widths, any view angle and label size): nothing overlaps, everything inside the panel', async () => {
  const out = await sweepRandom()
  assert.deepEqual(out.slice(0, 40), [], `${out.length} faults`)
})

// ---------------------------------------------------------------- bad controls: each goes red

test('bad control: the layout pass turned off (every item takes its first spot, fits or not) overlaps', async () => {
  const off = both(forgets, edit('layout.js', '        if (cost <= 0) break\n', '        break\n')) // and no label keeps a spot that was clear
  const r = await sweepReal(off, ['default'], FEW)
  // (over 20 before 2026-12-22; planets spread over shared orbits leave fewer first spots taken: 17)
  assert.ok(r.out.length > 10, `${r.out.length} faults`)
})

// (The swept band has its own bad control in test/layout.test.ts: at 1 s steps the sampled clocks here do not catch its absence.)
