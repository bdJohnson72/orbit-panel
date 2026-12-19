// The quiet scoreboard (Orbit 1.3), right-aligned in the header: working, waiting and failing counts in grey with only the dots coloured.
// Hovering a count lists who; clicking it filters the sky to them; a red phrase shows only when a data source stops answering.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { cluttered } from './helpers/cluttered.ts'
import { loadPanel, type Panel } from './helpers/panel-vm.ts'

function sky() {
  const s: any = cluttered()
  const hub = s.planets.find((p: any) => p.name === 'Hub')
  hub.moons[0].agents[0].state = 'blocked'
  hub.moons[0].agents[0].title = 'Planner'
  const sales = s.planets.find((p: any) => p.name === 'Sales')
  Object.assign(sales.moons[0].agents[0], { state: 'done', outcome: 'failure', since: 999_000, title: 'Builder' })
  s.bots[0].state = 'needs-you'
  s.decide = { on: true, items: [], readOnly: false }
  s.sources = { down: null }
  return s
}
async function load(s = sky()): Promise<Panel> {
  const p = await loadPanel({ w: 1920, h: 1000 })
  await p.snap(s)
  p.frame(10)
  return p
}
const btn = (p: Panel, kind: string) => p.run(`$('score-${kind}')`)
const moonlets = (p: Panel) => JSON.parse(p.run(`JSON.stringify(S.bodies.filter(b => b.kind === 'moonlet').map(b => b.agent.state))`)) as string[]
const bots = (p: Panel) => p.run(`S.bodies.filter(b => b.kind === 'bot').length`) as number

test('counts: working, waiting (agents blocked or waiting, bots that need you) and failing (an agent that ended in failure)', async () => {
  const p = await load()
  assert.equal(btn(p, 'working').textContent, '7 working') // 9 agents, less Planner (blocked) and Builder (failed); no bot works
  assert.equal(btn(p, 'waiting').textContent, '2 waiting') // Planner and the first bot
  assert.equal(btn(p, 'failing').textContent, '1 failing') // Builder
  assert.equal(p.run(`$('score-down')`).hidden, true)
})

test('hovering a count lists who', async () => {
  const p = await load()
  btn(p, 'waiting').fire('mouseenter', {})
  const list = p.run(`$('score-list')`)
  assert.equal(list.hidden, false)
  const text = JSON.stringify(list.children.map((c: any) => c.textContent))
  assert.match(text, /Planner/)
  assert.match(text, new RegExp(sky().bots[0].name))
  btn(p, 'waiting').fire('mouseleave', {})
  assert.equal(p.run(`$('score-list')`).hidden, true)
})

test('clicking a count filters the sky to them; clicking it again shows everyone (control: before the click every agent is drawn)', async () => {
  const p = await load()
  const before = moonlets(p)
  assert.ok(before.length > 3 && bots(p) > 3)
  btn(p, 'waiting').fire('click', {})
  assert.deepEqual(moonlets(p), ['blocked'])
  assert.equal(bots(p), 1)
  btn(p, 'waiting').fire('click', {})
  assert.deepEqual(moonlets(p), before)
})

test('a source that stops answering: a red phrase in the scoreboard (control above: none while every source answers)', async () => {
  const s = sky()
  s.sources = { down: 'Orca CLI not answering since 09:41' }
  const p = await load(s)
  const d = p.run(`$('score-down')`)
  assert.equal(d.hidden, false)
  assert.equal(d.textContent, 'Orca CLI not answering since 09:41')
})
