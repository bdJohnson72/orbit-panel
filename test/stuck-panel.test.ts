// Stuck workers, the slack cable (Designer's stuck-1, picked 2026-12-19), in the real panel (helpers/panel-vm.ts). A worker is stuck when it
// is working with no progress for the gear's "Stuck after" (20 min by default; src/bots.ts progressAt, panel/rail.js quietOf). Then its
// bot's cable sags, dashes and dims (when every worker on it is stuck) with an amber dot on its count badge (when any is); a docked bot
// with no cable gets the amber dot on its dock; the stuck row tops its rail card, dimmed, with amber "no progress 42m"; the scoreboard
// shows "N stuck" only above 0. Everything is still: no mark depends on the clock or the motion setting.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'

import { cluttered } from './helpers/cluttered.ts'
import { loadPanel, type Panel } from './helpers/panel-vm.ts'

const T = 1_000_000 // the panel's held clock (helpers/panel-vm.ts)
const MIN = 60_000
type Mutate = (name: string, src: string) => string

// Lead (parked by Hub, 2 workers) has both stuck 42 min; Sales operations is docked at Sales (no cable) with one of its 3 stuck 31 min.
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
async function load(s: any, opts: { mutate?: Mutate; reduced?: boolean } = {}): Promise<Panel> {
  const p = await loadPanel({ w: 1920, h: 1000, ...opts })
  await p.snap(s)
  p.frame(10)
  return p
}
const json = (p: Panel, code: string) => JSON.parse(p.run(`JSON.stringify(${code})`))
const cables = (p: Panel) => json(p, `S.cableAt.map(c => ({ bot: c.bot, n: c.n, stuck: c.stuck, slack: !!c.slack }))`)
const docks = (p: Panel) => json(p, `S.dockAt.map(d => ({ bot: d.bot, stuck: d.stuck || 0 }))`)
const dashes = (p: Panel) => p.log.filter((c) => c[0] === 'setLineDash' && Array.isArray(c[1]) && (c[1] as number[]).length > 0).length

test('the sky: an all-stuck bot\'s cable is slack (curved, dashed) with an amber dot on its badge; a docked bot with no cable gets the dot on its dock', async () => {
  const p = await load(sky())
  assert.deepEqual(cables(p), [{ bot: 'lead', n: 2, stuck: 2, slack: true }])
  assert.deepEqual(docks(p).find((d: any) => d.bot === 'sales'), { bot: 'sales', stuck: 1 })
  const slackDraws = p.log.filter((c) => c[0] === 'quadraticCurveTo').length
  const calm = await load(sky(false))
  assert.deepEqual(cables(calm), [{ bot: 'lead', n: 2, stuck: 0, slack: false }])
  assert.deepEqual(docks(calm).find((d: any) => d.bot === 'sales'), { bot: 'sales', stuck: 0 })
  assert.ok(dashes(p) > dashes(calm), `a slack cable is dashed: ${dashes(p)} vs ${dashes(calm)}`)
  assert.ok(slackDraws > calm.log.filter((c) => c[0] === 'quadraticCurveTo').length, 'a slack cable sags on a curve')
})

test('bad control: a cable that does not count its stuck workers stays taut, so the sky test above would fail', async () => {
  const ignore: Mutate = (name, src) => (name === 'rail.js' ? src.replace('if (quietOf(a, now, afterMs) !== null) stuck++', 'if (false) stuck++') : src)
  const p = await load(sky(), { mutate: ignore })
  assert.deepEqual(cables(p), [{ bot: 'lead', n: 2, stuck: 0, slack: false }])
})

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
  assert.deepEqual(cables(p), [{ bot: 'lead', n: 2, stuck: 0, slack: false }])
})

test('still: the slack cable draws the same at two clock times and the same under reduced motion (nothing on it moves)', async () => {
  const marks = (p: Panel, t: number) => {
    p.log.length = 0
    p.frame(t)
    const draws = p.log.filter((x) => x[0] === 'setLineDash').map((x) => JSON.stringify(x))
    return { draws }
  }
  const full = await load(sky())
  const reduced = await load(sky(), { reduced: true })
  assert.deepEqual(marks(full, 10).draws, marks(full, 47).draws)
  assert.deepEqual(marks(full, 10).draws, marks(reduced, 10).draws)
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
