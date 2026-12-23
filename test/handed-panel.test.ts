// A handed answer in the real panel (2026-12-23). Its row says that the bot has not taken it yet, below what waits, and counts nowhere; an
// answer nobody took says so and has one button, "Answer in Orca". The worker decides which (src/needs.ts, test/handed.test.ts).
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { cluttered } from './helpers/cluttered.ts'
import { loadPanel, type Panel } from './helpers/panel-vm.ts'

type Mutate = (name: string, src: string) => string
const edit = (file: string, from: string, to: string): Mutate => (name, src) => {
  if (name !== file) return src
  assert.ok(src.includes(from), `mutation target missing in ${file}: ${from}`)
  return src.split(from).join(to)
}
const NOW = 1_000_000_000
const MIN = 60_000
const item = (key: string, b: any, min: number, o: any = {}) => ({ key, botId: b.id, bot: b.name, number: 7, title: 'T ' + key, since: NOW - min * MIN, sent: {}, handed: null, note: null, questions: [{ prompt: 'Ask ' + key + '?', options: ['Both lines', 'None'], rec: null }], ...o })
const gave = (min: number, late: boolean) => ({ sent: { 0: { label: 'Both lines', at: NOW - min * MIN } }, handed: { at: NOW - min * MIN, late } })

/** The oldest item is handed (k1), a second waits (k2). */
async function open(k1: any = gave(3, false), o: { w?: number; mutate?: Mutate; only?: boolean; reply?: any } = {}): Promise<{ p: Panel; s: any }> {
  const s: any = cluttered()
  for (const b of s.bots) if (b.state === 'needs-you') b.state = 'idle'
  s.sources = { down: null }
  s.decide = { on: true, readOnly: false, items: [item('k1', s.bots[1], 90, k1), ...(o.only ? [] : [item('k2', s.bots[2], 20)])] }
  const p = await loadPanel({ w: o.w ?? 1600, h: 900, now: NOW, mutate: o.mutate, answer: o.reply } as any)
  await p.snap(s)
  p.frame(10)
  p.key('d')
  p.frame(10)
  return { p, s }
}
const tree = (e: any): any[] => [e, ...(e.children ?? []).flatMap(tree)]
const inDrawer = (p: Panel) => tree(p.run(`$('decide')`))
const rows = (p: Panel) => inDrawer(p).filter((e) => e.dataset?.card)
const row = (p: Panel, k: string) => rows(p).find((r) => r.dataset.key === k)
const words = (e: any) => tree(e).map((x) => x.textContent).filter(Boolean).join(' | ')
const buttons = (e: any) => tree(e).filter((x) => x.dataset?.act)
const counts = (p: Panel) => [parseInt(p.run(`$('score-waiting')`).textContent, 10) || 0, p.run('S.star.n'), inDrawer(p).find((e) => e.className === 'dtop-n').textContent]
const click = async (e: any) => {
  e.fire('click', { preventDefault() {}, stopPropagation() {} })
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r))
}

for (const w of [440, 1600]) test(`${w} px: a handed answer counts nowhere; its row is last and says that the bot has not taken it yet`, async () => {
  const { p, s } = await open(undefined, { w })
  assert.deepEqual(counts(p), [1, 1, '1 waiting'])
  assert.deepEqual(rows(p).map((r) => [r.dataset.key, r.dataset.card]), [['k2', 'full'], ['k1', 'handed']])
  const t = words(row(p, 'k1'))
  assert.match(t, /Ask k1\?/)
  assert.match(t, new RegExp(`Handed «Both lines» to ${s.bots[1].name} at \\d\\d:\\d\\d\\. ${s.bots[1].name} has not taken it yet\\.`))
  assert.doesNotMatch(t, /after 6 s/)
  assert.deepEqual(buttons(row(p, 'k1')), []) // nothing for you to do
  assert.equal(p.run(`NEED.bot(${JSON.stringify(s.bots[1])})`), false) // no amber ring either
})

test('only a handed answer left: nothing waits, and the drawer still opens and shows it', async () => {
  const { p } = await open(undefined, { only: true })
  assert.deepEqual(counts(p), [0, 0, 'nothing waits on you'])
  assert.equal(p.run(`$('decide')`).hidden, false)
  assert.deepEqual(rows(p).map((r) => r.dataset.card), ['handed'])
})

test('nobody took it: the row counts, says so with the minutes, and its one button opens the item in Orca', async () => {
  const { p, s } = await open(gave(8, true))
  assert.deepEqual(counts(p), [2, 2, '2 waiting'])
  const r = row(p, 'k1')
  assert.equal(r.dataset.card, 'late')
  assert.match(words(r), new RegExp(`${s.bots[1].name} has not taken «Both lines» after 8 min\\. Answer item 7 in Orca\\.`))
  assert.deepEqual(buttons(r).map((b) => b.textContent), ['Answer in Orca'])
  await click(buttons(r)[0])
  assert.deepEqual(p.posted.filter(([n]) => n === 'orbit.bot.open').map(([, d]) => JSON.parse(JSON.stringify(d))), [{ id: s.bots[1].id, key: 'k1' }])
  assert.equal(p.posted.filter(([n]) => n === 'orbit.decide.choose').length, 0)
})

test('planted failure: a panel that drops the answer nobody took is caught', async () => {
  const { p } = await open(gave(8, true), { mutate: edit('decide.js', "if (it && it.handed) return handedRow(", "if (it && it.handed) return el('i') || handedRow(") })
  assert.equal(row(p, 'k1'), undefined)
})

test('the keys pass over a handed row: the focus is the next open question', async () => {
  const { p } = await open()
  assert.equal(p.run('decideUi.focus'), 'k2')
  p.key('ArrowLeft')
  assert.equal(p.run('decideUi.focus'), 'k2')
})

test('two questions handed: both choices are named', async () => {
  const at = NOW - 2 * MIN
  const { p } = await open({ questions: [{ prompt: 'A?', options: ['x'], rec: null }, { prompt: 'B?', options: ['y'], rec: null }], sent: { 0: { label: 'x', at: at - MIN }, 1: { label: 'y', at } }, handed: { at, late: false } })
  assert.match(words(row(p, 'k1')), /Handed «x» and «y» to/)
})

test('a card whose questions are all answered no longer says what a click does; one with a question left does', async () => {
  const { p } = await open({}, { only: true })
  assert.match(words(row(p, 'k1')), /a click hands your choice/) // control
  await click(buttons(row(p, 'k1')).find((b) => b.textContent === 'Both lines'))
  assert.match(words(row(p, 'k1')), /Handing «Both lines»/)
  assert.doesNotMatch(words(row(p, 'k1')), /a click hands your choice/)
})

test('the star closes the open drawer also when only handed answers are left', async () => {
  const { p } = await open(undefined, { only: true })
  await p.run('starGo()')
  assert.equal(p.run(`$('decide')`).hidden, true)
})

test('from the click to the late row: the row never still says "Handed to <bot>." under "has not taken it"', async () => {
  const { p, s } = await open({}, { only: true, reply: (n: string, d: any) => (n === 'orbit.decide.choose' ? { mode: 'sent', message: 'Handed to it.', sent: { label: d.label, at: NOW } } : undefined) })
  await click(buttons(row(p, 'k1')).find((b) => b.textContent === 'Both lines'))
  await p.advance(6100)
  assert.match(words(row(p, 'k1')), /✓ Handed «Both lines»/)
  s.decide = { ...s.decide, items: [{ ...s.decide.items[0], ...gave(9, true) }] }
  delete s.needs
  await p.snap(s)
  assert.equal(row(p, 'k1').dataset.card, 'late')
  assert.doesNotMatch(words(row(p, 'k1')), /Handed/)
})
