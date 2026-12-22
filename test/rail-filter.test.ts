// A filter that hides workers says so in the list (2026-12-22): "waiting" used to empty it to "No workers out. When a bot starts one, it
// shows here.", which was not true. The line counts what is hidden and one click shows everyone again.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { NOW, realSky } from './helpers/layout-sky.ts'
import { loadPanel, type Panel } from './helpers/panel-vm.ts'

async function open(w: number, sky: 'light' | 'dark'): Promise<Panel> {
  const s: any = realSky() // 4 workers out: one of a bot that waits, three of a bot that works
  s.settings.sky = sky
  const p = await loadPanel({ w, h: 900, now: NOW })
  p.run(`$('rail-filter').hidden = true`) // as index.html has it
  await p.snap(s)
  return p
}
const line = (p: Panel) => { const e = p.run(`$('rail-filter')`); return e.hidden ? null : e.children.map((c: any) => c.textContent).join('') }
const rows = (p: Panel) => p.run('S.railRows.size') as number
const empty = (p: Panel) => p.run(`$('rail-list').children.filter((c) => c.className === 'rail-empty').length`) as number

for (const w of [440, 800, 1600]) for (const sky of ['light', 'dark'] as const) test(`a filter says how many workers it hides, ${w} px (${sky}); "show all" takes it off`, async () => {
  const p = await open(w, sky)
  assert.equal(line(p), null)
  assert.equal(rows(p), 4)
  p.run(`filterSky('waiting')`)
  assert.equal(rows(p), 1)
  assert.equal(line(p), 'The filter hides 3 workers · show all')
  await p.click(p.run(`$('rail-filter')`))
  assert.equal(p.run('S.onlyKind'), null)
  assert.equal(rows(p), 4)
  assert.equal(line(p), null)
})

test('a filter that hides every worker never says "No workers out"; with none out at all that line stays (control)', async () => {
  const p = await open(1600, 'dark')
  p.run(`filterSky('working'); S.onlyKind = null; S.onlyAway = { kind: 'idle', keys: new Set(['bot:k0']) }; apply(S.raw)`)
  assert.equal(rows(p), 0)
  assert.equal(empty(p), 0)
  assert.equal(line(p), 'The filter hides 4 workers · show all')
  const s: any = realSky()
  for (const b of s.bots) b.astronauts = []
  await p.snap(s)
  assert.equal(line(p), null)
  assert.equal(empty(p), 1)
})

test('one worker is one worker; the line is a button in a colour the contrast table holds to 4.5', async () => {
  const p = await open(1600, 'dark')
  p.run(`S.onlyAway = { kind: 'idle', keys: new Set(['bot:k11']) }; apply(S.raw)`)
  assert.equal(line(p), 'The filter hides 1 worker · show all')
  assert.match(readFileSync(new URL('../panel/index.html', import.meta.url), 'utf8'), /<button id="rail-filter"[^>]*type="button"[^>]* hidden>/)
  assert.match(readFileSync(new URL('../panel/orbit.css', import.meta.url), 'utf8'), /\.rail-filter \{[^}]*color: var\(--fg-2\)/)
})
