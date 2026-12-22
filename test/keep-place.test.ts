// A person's place survives snapshot posts (bug 2026-12-21: "the panel keeps refreshing, I lose my place"). The worker posts a snapshot
// about once a second; each one used to empty the rail and the decide drawer and build them again, so a rail row's hover card closed,
// and a focused or hovered button in the drawer was replaced by a new one. Now the rail and the drawer are patched (panel/patch.js): a
// node whose drawn form did not change is the same node after the post, and only what changed is redrawn. In real Chrome,
// dev/snapshot-churn.ts checks the same with real focus and scroll. Bad control: a patch that rebuilds every time fails these tests.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { cluttered } from './helpers/cluttered.ts'
import { loadPanel, type Panel } from './helpers/panel-vm.ts'

const T = 1_000_000 // the panel's held clock (helpers/panel-vm.ts)
const MIN = 60_000
type Mutate = (name: string, src: string) => string
const item = (id: number, text: string, state: string) => ({ id: String(id), text, state, added: null })
const list = (items: any[]) => ({ source: 'claude-tasks', items, nowSince: T - 6 * MIN, finishedAt: null })
const STEPS = [item(1, 'Read the story', 'done'), item(2, 'Writing the tests', 'now'), item(3, 'Run the tests', 'todo')]

function sky(steps = STEPS, prompt = 'Ship behind a flag?') {
  const s: any = cluttered()
  s.bots[1].astronauts[0].todo = list(steps)
  s.bots[2].state = 'needs-you'
  s.decide = {
    on: true,
    readOnly: false,
    items: [
      { key: 'k1', botId: s.bots[2].id, bot: s.bots[2].name, number: 1, title: 'One', since: T - 3 * MIN, note: null, sent: {}, questions: [{ prompt, options: ['Yes', 'No'], rec: 0 }] },
      { key: 'k2', botId: s.bots[2].id, bot: s.bots[2].name, number: 2, title: 'Two', since: T - 2 * MIN, note: null, sent: {}, questions: [{ prompt: 'Which page?', options: ['A', 'B'], rec: 1 }] }
    ]
  }
  return s
}
async function load(mutate?: Mutate): Promise<Panel> {
  const p = await loadPanel({ w: 1920, h: 1000, mutate })
  await p.snap(sky())
  p.frame(10)
  return p
}
// 20 posts of the same sky, each a fresh object (as each post from the worker is)
async function churn(p: Panel, s: () => any = () => sky()) {
  for (let i = 0; i < 20; i++) await p.snap(s())
}
const kids = (el: any): any[] => (el?.children ?? [])
const find = (el: any, cls: string): any => {
  for (const c of kids(el)) {
    if (String(c.className).split(' ').includes(cls)) return c
    const d = find(c, cls)
    if (d) return d
  }
  return null
}
const findAll = (el: any, pred: (n: any) => boolean, out: any[] = []): any[] => {
  for (const c of kids(el)) {
    if (pred(c)) out.push(c)
    findAll(c, pred, out)
  }
  return out
}
const rows = (p: Panel): any[] => p.run('[...S.railRows.values()]')
const drawer = (p: Panel) => p.run("$('decide')")
const hover = (p: Panel, id: string) => p.run(`S.railRows.get('${id}')`).fire('mouseenter', { clientX: 1700, clientY: 300 })
const cardOpen = (p: Panel) => !p.run('card.hidden')

// a patch that rebuilds every time: what the panel did before (the bad control)
const rebuild: Mutate = (name, src) => {
  if (name !== 'patch.js') return src
  assert.ok(src.includes('const REUSE = true'), 'mutation target missing in patch.js')
  return src.replace('const REUSE = true', 'const REUSE = false')
}

async function railKept(mutate?: Mutate) {
  const p = await load(mutate)
  const before = rows(p)
  hover(p, 's1')
  assert.ok(cardOpen(p), 'the row card opens on hover')
  await churn(p)
  const after = rows(p)
  return { p, sameRows: before.length === after.length && before.every((r, i) => r === after[i]), cardOpen: cardOpen(p) }
}
async function drawerKept(mutate?: Mutate) {
  const p = await load(mutate)
  p.key('d')
  assert.equal(drawer(p).hidden, false, 'the drawer opens')
  const before = findAll(drawer(p), (n) => n.tagName === 'BUTTON')
  await churn(p)
  const after = findAll(drawer(p), (n) => n.tagName === 'BUTTON')
  return { p, open: drawer(p).hidden === false, sameButtons: before.length > 0 && before.length === after.length && before.every((b, i) => b === after[i]) }
}

test('a rail row\'s hover card stays open, and every rail row is the same node, after 20 snapshot posts', async () => {
  const r = await railKept()
  assert.equal(r.cardOpen, true, 'the hover card closed on a post')
  assert.equal(r.sameRows, true, 'the rail rows were rebuilt')
})

test('the open drawer keeps every button node (so focus and hover stay put) after 20 snapshot posts', async () => {
  const r = await drawerKept()
  assert.equal(r.open, true)
  assert.equal(r.sameButtons, true, 'the drawer was rebuilt')
})

test('a change still shows: a new current step redraws in the same row node, a new question in the drawer', async () => {
  const p = await load()
  p.key('d')
  const row = p.run("S.railRows.get('s1')")
  await p.snap(sky([item(1, 'Read the story', 'done'), item(2, 'Writing the tests', 'done'), item(3, 'Run the tests', 'now')], 'Ship straight to review?'))
  assert.equal(p.run("S.railRows.get('s1')"), row, 'the row node is kept')
  assert.equal(find(row, 'step').textContent, 'Run the tests')
  assert.ok(findAll(drawer(p), (n) => n.className === 'dq').some((n) => n.textContent === 'Ship straight to review?'), 'the drawer shows the new question')
  assert.ok(!findAll(drawer(p), (n) => n.className === 'dq').some((n) => n.textContent === 'Ship behind a flag?'), 'the old question is gone')
})

test('a kept option button still picks its own option, and a kept row still opens its own worker', async () => {
  const p = await load()
  p.key('d')
  await churn(p)
  const no = findAll(drawer(p), (n) => n.dataset?.act === 'choose' && n.dataset.key === 'k1').find((b) => b.textContent === 'No')
  await p.click(no)
  assert.equal(p.run("decideUi.pending.get('k1|0') && decideUi.pending.get('k1|0').label"), 'No')
  hover(p, 's2')
  assert.match(String(p.run('card.innerHTML')), new RegExp(p.run("S.railRows.get('s2')").title.split(' · ')[0]))
})

test('bad control: a patch that rebuilds every post replaces the rail rows and the drawer\'s buttons', async () => {
  const r = await railKept(rebuild)
  assert.equal(r.sameRows, false)
  const d = await drawerKept(rebuild)
  assert.equal(d.sameButtons, false)
})

test('bad control: an apply() that does not keep a rail row\'s card closes it on the next post', async () => {
  const from = "  else if (row) showCard({ kind: 'worker', w: row._live, row }, false)\n"
  const r = await railKept((name, src) => {
    if (name !== 'orbit.js') return src
    assert.ok(src.includes(from), 'mutation target missing in orbit.js')
    return src.replace(from, '')
  })
  assert.equal(r.sameRows, true)
  assert.equal(r.cardOpen, false)
})

test('a worker that changes state redraws its astronaut: a canvas is kept only when it draws the same', async () => {
  const p = await load()
  const icon = () => p.run("S.railRows.get('s1')").children[0]
  const was = icon()
  await churn(p)
  assert.equal(icon(), was, 'the same look keeps the canvas')
  const s = sky()
  s.bots[1].astronauts[0].state = 'done'
  await p.snap(s)
  assert.notEqual(icon(), was, 'a new look draws a new canvas')
  assert.notEqual(icon().dataset.look, was.dataset.look)
})
