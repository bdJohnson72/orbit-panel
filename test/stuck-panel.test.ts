// Stuck workers (picked 2026-12-19) outside the sky's diamonds (those: test/seats.test.ts), in the real panel (helpers/panel-vm.ts). A worker
// is stuck when it is working with no progress for the gear's "Stuck after" (20 min by default; src/bots.ts progressAt, panel/rail.js
// quietOf). Its row tops its rail card, dimmed, with amber "no progress 42m"; the scoreboard shows "N stuck" only above 0.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'

import { cluttered } from './helpers/cluttered.ts'
import { loadPanel, type Panel } from './helpers/panel-vm.ts'

const T = 1_000_000 // the panel's held clock (helpers/panel-vm.ts)
const MIN = 60_000

// Lead (2 workers on Hub) has both stuck 42 min; Sales operations, bound to Sales, has one of its 3 there stuck 31 min.
function sky(stuck = true) {
  const s: any = cluttered()
  s.settings.stuckAfter = 20
  const lead = s.bots[0]
  const sales = s.bots[1]
  for (const a of [...lead.astronauts, ...sales.astronauts]) a.progressAt = T - 2 * MIN
  if (stuck) {
    for (const a of lead.astronauts) a.progressAt = T - 42 * MIN
    sales.astronauts[2].progressAt = T - 31 * MIN
  }
  sales.projects = [{ id: 'p-3', name: 'Sales', planet: 'p:p-3' }]
  return s
}
async function load(s: any): Promise<Panel> {
  const p = await loadPanel({ w: 1920, h: 1000 })
  await p.snap(s)
  p.frame(10)
  return p
}
const json = (p: Panel, code: string) => JSON.parse(p.run(`JSON.stringify(${code})`))

test('the rail: the stuck row tops its card, marked stuck, with "no progress 31m"; the others keep their state', async () => {
  const p = await load(sky())
  const card = json(p, `S.rail.find(c => c.planet === 'p:p-3').workers.map(w => w.id)`)
  assert.deepEqual(card, ['s3', 's1', 's2'])
  const row = p.run(`S.railRows.get('s3')`)
  assert.match(row.className, /\bstuck\b/)
  assert.equal(row.children.find((c: any) => c.className === 'state').textContent, 'no progress 31m')
  assert.equal(p.run(`S.railRows.get('s1')`).children.find((c: any) => c.className === 'state').textContent, 'working')
})

test('the scoreboard: "3 stuck" only when some are, and its hover lists who with the bot and how long', async () => {
  const p = await load(sky())
  const b = p.run(`$('score-stuck')`)
  assert.equal(b.hidden, false)
  assert.equal(b.textContent, '3 stuck')
  b.fire('mouseenter', {})
  const text = JSON.stringify(p.run(`$('score-list')`).children.map((c: any) => c.textContent))
  assert.match(text, /item l1 · Lead · 42m/)
  assert.match(text, /item s3 · Sales operations · 31m/)
  const calm = await load(sky(false))
  assert.equal(calm.run(`$('score-stuck')`).hidden, true)
})

test('"Stuck after" moves the line: at 45 min nobody above is stuck', async () => {
  const s = sky()
  s.settings.stuckAfter = 45
  const p = await load(s)
  assert.equal(p.run(`$('score-stuck')`).hidden, true)
})

test('gear: "Stuck after" shows the setting in minutes and a change sends it as stuckAfter', async () => {
  const s = sky()
  s.settings.bots = true
  s.settings.stuckAfter = 30
  const p = await load(s)
  p.run('toggleSettings(true)')
  const box = p.run('SET.stuckAfter')
  assert.equal(box.value, '30')
  box.value = '45'
  box.fire('change', {})
  await new Promise((r) => setImmediate(r))
  assert.deepEqual(JSON.parse(JSON.stringify(p.posted.filter(([n]) => n === 'orbit.config.set').at(-1))), ['orbit.config.set', { stuckAfter: 45 }])
})

test('Label size: the stuck row\'s "no progress 42m" grows with the large size and never goes under 13 px at small (orbit.css)', async () => {
  const css = readFileSync(new URL('../panel/orbit.css', import.meta.url), 'utf8')
  const size = (sel: string) => Number(new RegExp(sel.replace(/[[\]."=]/g, '\\$&') + '\\s*\\{[^}]*font-size:\\s*(\\d+)px').exec(css)?.[1])
  assert.equal(size('.rail-row .state'), 13)
  assert.equal(size('[data-labels="small"] .rail-row .state'), 13)
  assert.equal(size('[data-labels="large"] .rail-row .state'), 17)
})
