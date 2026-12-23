// What opens over the sky closes on a click outside it or Esc (2026-12-22, the owner: "If I click outside of the Out Working panel it
// should close"). That click only closes: it opens no bot and no planet under it. A docked list is no overlay, so it stays.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { NOW, realSky } from './helpers/layout-sky.ts'
import { loadPanel, type Panel } from './helpers/panel-vm.ts'

type Mutate = (name: string, src: string) => string
const edit = (from: string, to: string): Mutate => (name, src) => {
  if (name !== 'orbit.js') return src
  assert.ok(src.includes(from), `mutation target missing: ${from}`)
  return src.replace(from, to)
}
async function open(w: number, sky: 'light' | 'dark' = 'dark', mutate?: Mutate): Promise<Panel> {
  const s: any = realSky()
  s.settings.sky = sky
  for (const b of s.bots) if (b.state === 'needs-you') b.state = 'idle' // a click on a bot opens its chat
  s.decide = { on: true, items: [], readOnly: false }
  const p = await loadPanel({ w, h: 900, now: NOW, mutate })
  await p.snap(s)
  p.frame(10)
  return p
}
const rail = (p: Panel) => p.run(`$('rail')`)
const botAt = (p: Panel) => p.run(`(() => { const b = S.bodies.find((x) => x.kind === 'bot' && !x.hidden); return { x: scrX(b.x), y: scrY(b.y) } })()`)
const acts = (p: Panel) => p.posted.filter(([n]) => n === 'orbit.bot.open' || n === 'orbit.focus').length

for (const w of [440, 800]) for (const sky of ['light', 'dark'] as const) test(`the list at ${w} px (${sky}): its button toggles it, a click on a bot outside only closes it, and so does Esc`, async () => {
  const p = await open(w, sky)
  const btn = p.run(`$('rail-btn')`)
  assert.equal(rail(p).hidden, true)
  await p.click(btn)
  assert.equal(rail(p).hidden, false)
  await p.click(btn)
  assert.equal(rail(p).hidden, true, 'the button still toggles')
  await p.click(btn)
  await p.click(p.run('cv'), botAt(p))
  assert.equal(rail(p).hidden, true, 'an outside click closes it')
  assert.equal(acts(p), 0, 'and does nothing else')
  await p.click(p.run('cv'), botAt(p))
  assert.equal(acts(p), 1, 'control: with the list closed the same click opens the chat')
  await p.click(btn)
  p.key('Escape')
  assert.equal(rail(p).hidden, true, 'Esc closes it')
})

test('inside the list a click is the list\'s own, and the away card on top of it counts as inside', async () => {
  const p = await open(440)
  p.run(`$('rail').appendChild($('rail-list'))`) // as index.html nests them
  await p.click(p.run(`$('rail-btn')`))
  await p.click(p.run(`[...S.railRows.values()][0]`))
  assert.equal(rail(p).hidden, false)
  await p.click(p.run(`$('away')`))
  assert.equal(rail(p).hidden, false)
})

test('a docked list stays: a click outside goes to the sky, and Esc leaves it', async () => {
  const p = await open(1600)
  p.run('S.railOpen = true') // opened as an overlay, then the panel grew
  await p.click(p.run('cv'), botAt(p))
  assert.equal(acts(p), 1)
  p.key('Escape')
  assert.equal(rail(p).hidden, false)
})

test('Esc closes the list before it touches a filter', async () => {
  const p = await open(440)
  p.run(`filterSky('working')`)
  await p.click(p.run(`$('rail-btn')`))
  p.key('Escape')
  assert.equal(rail(p).hidden, true)
  assert.equal(p.run('S.onlyKind'), 'working')
  p.key('Escape')
  assert.equal(p.run('S.onlyKind'), null)
})

test('bad control: a closing click that passes through opens the chat (caught)', async () => {
  const p = await open(440, 'dark', edit('ev.stopPropagation()', 'void 0'))
  await p.click(p.run(`$('rail-btn')`))
  await p.click(p.run('cv'), botAt(p))
  assert.equal(acts(p), 1)
})

// ---------------------------------------------------------------- the legend, behind the ? by the gear
const HTML = readFileSync(new URL('../panel/index.html', import.meta.url), 'utf8')
test('the legend is closed until the ? is pressed: a real button by the gear, before it in tab order', () => {
  assert.match(HTML, /<footer id="legend"[^>]* hidden>/)
  assert.match(HTML, /<button id="help"[^>]*type="button"[^>]*aria-controls="legend"[^>]*>\?<\/button>\s*<button id="gear"/)
})
for (const w of [440, 800, 1600]) for (const sky of ['light', 'dark'] as const) test(`the legend at ${w} px (${sky}): ? toggles it, a click outside only closes it, Esc closes it before anything else`, async () => {
  const p = await open(w, sky)
  p.run(`$('legend').hidden = true`) // as index.html has it
  const box = p.run(`$('legend')`)
  const btn = p.run(`$('help')`)
  await p.click(btn)
  assert.equal(box.hidden, false)
  await p.click(box)
  assert.equal(box.hidden, false, 'a click inside keeps it')
  await p.click(btn)
  assert.equal(box.hidden, true)
  await p.click(btn)
  await p.click(p.run('cv'), botAt(p))
  assert.equal(box.hidden, true)
  assert.equal(acts(p), 0)
  p.run(`filterSky('working')`)
  await p.click(btn)
  p.key('Escape')
  assert.equal(box.hidden, true)
  assert.equal(p.run('S.onlyKind'), 'working')
})

test('what the header no longer says stands at the top of the gear menu, and only when there is something', async () => {
  const p = await open(800)
  p.run('toggleSettings(true)')
  assert.equal(p.run('SET.notes.hidden'), true)
  const s = p.run('S.raw')
  await p.snap({ ...s, notes: ['2 agents outside any project', 'project list truncated by Orca'] })
  assert.equal(p.run('SET.notes.hidden'), false)
  assert.equal(p.run('SET.notes.textContent'), '2 agents outside any project · project list truncated by Orca')
  assert.equal(p.run('SET.body.children[0] === SET.notes'), true)
})

test('each legend line is one picture and one run of words, so a word for one sky never lands under the pictures', () => {
  const rows = (/<footer id="legend"[^>]*>([\s\S]*?)<\/footer>/.exec(HTML)?.[1] ?? '').trim().split('\n')
  assert.ok(rows.length >= 8)
  for (const r of rows) assert.match(r.trim(), /^<span><i class="[^"]+">(<b>\d<\/b>)?<\/i><span>.*<\/span><\/span>$/)
})
