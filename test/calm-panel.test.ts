// "Nothing needs you" in the scoreboard and dusk warmth on the sky (docs/DESIGN.md, next idea 2), on the real panel with a held clock.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { cluttered } from './helpers/cluttered.ts'
import { createRequire } from 'node:module'
import { loadPanel, type Panel } from './helpers/panel-vm.ts'

const { CSS } = createRequire(import.meta.url)('../panel/skies.js') as { CSS: Record<string, [string, string]> }

const MIN = 60_000
function sky(waiting: boolean) {
  const s: any = cluttered()
  for (const p of s.planets) for (const m of p.moons) for (const a of m.agents) if (a.state === 'blocked' || a.state === 'waiting') a.state = 'working'
  for (const b of s.bots) if (b.state === 'needs-you') b.state = 'idle'
  if (waiting) s.bots[0].state = 'needs-you'
  s.decide = { on: true, items: [], readOnly: false }
  s.sources = { down: null }
  return s
}
async function load(waiting = false): Promise<Panel> {
  const p = await loadPanel({ w: 1920, h: 1000 })
  await p.snap(sky(waiting))
  p.frame(10)
  return p
}
const calmEl = (p: Panel) => p.run(`$('score-calm')`)
const waitingEl = (p: Panel) => p.run(`$('score-waiting')`)

test('nothing waiting for 10 min: the scoreboard says "Nothing needs you · 10m" in place of "0 waiting", and keeps counting with no new snapshot', async () => {
  const p = await load()
  assert.equal(calmEl(p).hidden, true) // control: at first it is the plain count
  assert.equal(waitingEl(p).hidden, false)
  assert.equal(waitingEl(p).textContent, '0 waiting')
  await p.advance(9 * MIN)
  assert.equal(calmEl(p).hidden, true, 'not yet at 9 min')
  await p.advance(1 * MIN)
  assert.equal(calmEl(p).hidden, false)
  assert.equal(calmEl(p).textContent, 'Nothing needs you · 10m')
  assert.equal(waitingEl(p).hidden, true)
  await p.advance(62 * MIN)
  assert.equal(calmEl(p).textContent, 'Nothing needs you · 1h 12m')
})

test('something waits: the plain count is back at once (control: the calm line was showing)', async () => {
  const p = await load()
  await p.advance(15 * MIN)
  assert.equal(calmEl(p).hidden, false)
  await p.snap(sky(true))
  assert.equal(calmEl(p).hidden, true)
  assert.equal(waitingEl(p).hidden, false)
  assert.equal(waitingEl(p).textContent, '1 waiting')
})

test('the calm line is grey words, no dot and no button: nothing to click, nothing to check (read from the page itself)', () => {
  const html = readFileSync(new URL('../panel/index.html', import.meta.url), 'utf8')
  assert.match(html, /<span id="score-calm" class="score-calm" hidden><\/span>/)
  const css = readFileSync(new URL('../panel/orbit.css', import.meta.url), 'utf8')
  assert.match(css, /\.score-calm \{[^}]*color: var\(--score-fg\)/)
  assert.match(CSS['score-fg'][0], /^rgba\(196, 204, 228/)
  assert.doesNotMatch(css, /\.score-calm::before/)
})

const duskEl = (p: Panel) => p.run(`$('dusk')`)
async function deciding(p: Panel, minutes: number) {
  // waits come and go every 10 min, never a break
  for (let m = 0; m < minutes; m += 10) {
    await p.snap(sky((m / 10) % 2 === 0))
    await p.advance(10 * MIN)
  }
}

test('dusk: no warmth for the first 90 min of deciding, then a gentle warm horizon (control: at 80 min it is off)', async () => {
  const p = await load(true)
  await deciding(p, 80)
  assert.equal(duskEl(p).hidden, true)
  await deciding(p, 20)
  const d = duskEl(p)
  assert.equal(d.hidden, false)
  const o = Number(d.style.opacity)
  assert.ok(o > 0 && o < 0.5, 'gentle: ' + o)
})

test('dusk folds after a 30 min break with nothing waiting', async () => {
  const p = await load(true)
  await deciding(p, 110)
  assert.equal(duskEl(p).hidden, false)
  await p.snap(sky(false))
  await p.advance(31 * MIN)
  assert.equal(duskEl(p).hidden, true)
})

test('dusk has a gear switch: off, it never shows', async () => {
  const p = await loadPanel({ w: 1920, h: 1000 })
  const s = sky(true)
  s.settings = Object.assign({}, s.settings, { dusk: false })
  await p.snap(s)
  for (let m = 0; m < 110; m += 10) {
    const t = sky((m / 10) % 2 === 0)
    t.settings = Object.assign({}, t.settings, { dusk: false })
    await p.snap(t)
    await p.advance(10 * MIN)
  }
  assert.equal(duskEl(p).hidden, true)
})

test('the gear has a Dusk switch: it shows the setting and sends { dusk } on a change', async () => {
  const p = await load()
  p.run('toggleSettings(true)')
  const box = p.run('SET.dusk')
  assert.equal(box.checked, true)
  box.checked = false
  box.fire('change', {})
  await new Promise((r) => setImmediate(r))
  assert.deepEqual(JSON.parse(JSON.stringify(p.posted.filter(([n]) => n === 'orbit.config.set').at(-1))), ['orbit.config.set', { dusk: false }])
})

test('dusk on the page: one still layer over the sky that takes no clicks, warm but not amber and never green, with no motion', () => {
  const html = readFileSync(new URL('../panel/index.html', import.meta.url), 'utf8')
  assert.match(html, /<canvas id="sky"[^>]*><\/canvas>\s*<div id="dusk" class="dusk" aria-hidden="true" hidden><\/div>/)
  const css = readFileSync(new URL('../panel/orbit.css', import.meta.url), 'utf8')
  const rule = /\.dusk \{([^}]*)\}/.exec(css)?.[1] ?? ''
  assert.match(rule, /pointer-events: none/)
  assert.match(rule, /linear-gradient\(to top, var\(--dusk-low\), var\(--dusk-mid\)/)
  for (const v of [...CSS['dusk-low'], ...CSS['dusk-mid']]) {
    const [r, g, b] = /rgba\((\d+), (\d+), (\d+)/.exec(v)!.slice(1).map(Number)
    assert.ok(r > g && g > b, 'warm: ' + [r, g, b])
    assert.ok(g < r * 0.7, 'rosier than the amber of waiting (255, 184, 92): ' + [r, g, b])
  }
  assert.doesNotMatch(rule, /transition|animation/)
})

test('an item in the decide drawer is something that needs you: no calm line while it is there (control: the same sky with the drawer empty shows it)', async () => {
  const withItem = sky(false)
  withItem.decide = { on: true, items: [{ key: 'k1', bot: 'Watch', questions: [] }], readOnly: false }
  const p = await loadPanel({ w: 1920, h: 1000 })
  await p.snap(withItem)
  await p.advance(15 * MIN)
  assert.equal(calmEl(p).hidden, true)
  const q = await load()
  await q.advance(15 * MIN)
  assert.equal(calmEl(q).hidden, false)
})
