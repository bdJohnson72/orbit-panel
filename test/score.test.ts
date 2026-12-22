// The quiet scoreboard (Orbit 1.3), right-aligned in the header: working, waiting and failing counts in grey with only the dots coloured.
// Hovering a count lists who; clicking it filters the sky to them; the header's one other text is trouble, in red, and only while there is some.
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
  assert.equal(p.run(`$('status').textContent`), '') // no trouble, no standing line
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

const status = (p: Panel) => p.run(`$('status').textContent`)
test('the header has no status line: its place says only trouble, and the counts stay with the screen reader', async () => {
  const p = await load()
  assert.equal(status(p), '')
  assert.match(p.run(`$('sr').textContent`), /\d+ agents · \d+ projects/)
  const s = sky()
  s.sources = { down: 'Orca CLI not answering since 09:41' }
  await p.snap(s)
  assert.equal(status(p), 'Orca CLI not answering since 09:41')
  assert.match(p.run(`$('sr').textContent`), /Orca CLI not answering since 09:41/)
  await p.snap(sky())
  assert.equal(status(p), '', 'it goes when the source answers again')
})
test('Orca out of reach: the place says so, short in a narrow panel with the whole of it one hover away, and goes with the next snapshot', async () => {
  for (const [w, text] of [[1920, "can't reach Orca: timeout"], [440, 'Orca down']] as const) {
    const p = await loadPanel({ w, h: 1000 })
    await p.snap(sky())
    p.run(`orca.plugin.request = async () => { throw { code: 'timeout' } }`)
    await p.run('resync()')
    assert.equal(status(p), text)
    assert.equal(p.run(`$('status').title`), "can't reach Orca: timeout")
    await p.snap(sky())
    assert.equal(status(p), '')
  }
})

// ---------------------------------------------------------------- "failing" counts what is marked failed: dots in the sky and rows in the rail
const worker = (id: string, more = {}) => ({ id, label: 'item ' + id, state: 'done', since: 999_000, workspaceId: 'ws-' + id, planet: 'p:p-3', project: 'p-3', terminalId: null, ...more })
const failingOnScreen = (p: Panel) => p.run(`S.bodies.filter((b) => b.kind === 'moonlet' && b.agent.state === 'done' && b.agent.outcome === 'failure').length + [...S.railRows.values()].filter((r) => r.className.includes(' failed')).length`)
test('failing: a failed bot worker counts, in the sky or off it, so the header always says what the dots and the rail show', async () => {
  const s = sky()
  s.bots[1].astronauts = [worker('w1', { outcome: 'failed' }), worker('w2')]
  s.bots[1].offSky = [worker('w3', { outcome: 'failed', planet: null })]
  const p = await load(s)
  assert.equal(btn(p, 'failing').textContent, '3 failing') // Builder's dot, and the rows w1 and w3
  assert.equal(failingOnScreen(p), 3)
  btn(p, 'failing').fire('mouseenter', {})
  assert.match(JSON.stringify(p.run(`$('score-list')`).children.map((c: any) => c.textContent)), /item w1 · /)
})
test("failing: one failure is one: a worker's own agent has no dot, so its row alone counts, by the row's word", async () => {
  const s = sky()
  const sales = s.planets.find((q: any) => q.name === 'Sales')
  for (const a of sales.moons[0].agents) a.workspaceId = sales.moons[0].id // as the worker posts them
  // the failed agent sits in a worker's worktree: its dot is not drawn, the rail has the row
  s.bots[1].astronauts = [worker('w1', { outcome: 'failed', workspaceId: sales.moons[0].id })]
  const p = await load(s)
  assert.equal(btn(p, 'failing').textContent, '1 failing')
  assert.equal(failingOnScreen(p), 1)
  delete s.bots[1].astronauts[0].outcome // the dispatch ended well: the row says done, and so nothing is failing
  const q = await load(s)
  assert.equal(btn(q, 'failing').hidden, true) // none failed: no count at all
  assert.equal(failingOnScreen(q), 0)
})
