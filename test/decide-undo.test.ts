// Undo over ask in the decide-now drawer (docs/DESIGN.md, 2026-12-19). A click on an option does not send at once: the card says
// "Handing «option» to <bot>… undo" for a 6 second grace window, and only then hands the choice over through the existing path
// (orbit.decide.choose: read again, send once). Undo inside the window sends nothing and gives the buttons back. Closing the drawer or
// the panel inside the window still sends: it is a grace window, not a draft. Each rule has a bad control.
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

const NOW = 1_000_000
const GRACE = 6000
const q = (prompt: string, options: string[], rec: number | null) => ({ prompt, options, rec })
const items = () => [
  { key: 'b1:u1:e1', botId: 'b1', bot: 'Atlas', number: 7, title: 'Garden guide pages', since: NOW - 2 * 86_400_000, sent: {}, note: null, questions: [q('How should the steps be marked?', ['Number 1 to n', 'No numbers'], 0), q('Copy the tabs now?', ['Copy now', 'After the review'], 1)] },
  { key: 'b2:u2:e2', botId: 'b2', bot: 'Sage', number: 3, title: 'Lantern settings page', since: NOW - 14 * 60_000, sent: {}, note: null, questions: [q('Ship behind a flag, or straight to review?', ['Behind a flag', 'Straight to review'], 0)] }
]
const snapWith = (decide: unknown) => ({ ...cluttered(), decide, sources: { down: null } })

async function open(mutate?: Mutate): Promise<Panel> {
  const p = await loadPanel({ w: 1920, h: 1000, now: NOW, mutate })
  await p.snap(snapWith({ on: true, items: items(), readOnly: false }))
  p.frame(10)
  p.key('d')
  return p
}
const tree = (e: any): any[] => [e, ...(e.children ?? []).flatMap(tree)]
const inDrawer = (p: Panel) => tree(p.run(`$('decide')`))
const buttons = (p: Panel, act: string) => inDrawer(p).filter((e) => e.dataset?.act === act)
const option = (p: Panel, label: string) => buttons(p, 'choose').find((b) => b.textContent.replace('★ ', '') === label)
const click = async (e: any) => {
  e.fire('click', { preventDefault() {}, stopPropagation() {} })
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r))
}
const chooses = (p: Panel) => JSON.parse(JSON.stringify(p.posted.filter(([n]) => n === 'orbit.decide.choose').map(([, d]) => d)))
const text = (p: Panel) => inDrawer(p).map((e) => e.textContent).filter(Boolean).join(' | ')

test('undo over ask: a click shows "Handing «option» to <bot>… undo" and sends nothing until the 6 s window ends, then sends once', async () => {
  const p = await open()
  await click(option(p, 'No numbers'))
  assert.deepEqual(chooses(p), [], 'nothing goes out on the click itself')
  assert.match(text(p), /Handing «No numbers» to Atlas…\s*\| undo/)
  assert.equal(buttons(p, 'undo').length, 1)
  assert.ok(buttons(p, 'choose').filter((b) => b.dataset.qi === '0' && b.dataset.key === 'b1:u1:e1').every((b) => b.disabled), 'that question\'s buttons are off in the window')
  await p.advance(GRACE - 100)
  assert.deepEqual(chooses(p), [], 'still inside the window')
  await p.advance(200)
  assert.deepEqual(chooses(p), [{ key: 'b1:u1:e1', qi: 0, label: 'No numbers' }])
  await p.advance(GRACE * 3)
  assert.equal(chooses(p).length, 1, 'sent once')
  assert.doesNotMatch(text(p), /Handing/)
})

test('bad control: a send that fires before the window ends is caught', async () => {
  for (const early of [edit('orbit.js', 'const DECIDE_GRACE_MS = 6000', 'const DECIDE_GRACE_MS = 1000'), edit('orbit.js', 'const timer = setTimeout(() => fireDecide(pk), DECIDE_GRACE_MS)', 'const timer = (sendDecide(it.key, qi, label), 0)')]) {
    const p = await open(early)
    await click(option(p, 'No numbers'))
    await p.advance(GRACE - 100)
    assert.equal(chooses(p).length, 1, 'the mutant sends inside the window, which the test above forbids')
  }
})

test('undo inside the window sends nothing, ever, and gives the buttons back', async () => {
  const p = await open()
  await click(option(p, 'No numbers'))
  await p.advance(3000)
  await click(buttons(p, 'undo')[0])
  assert.doesNotMatch(text(p), /Handing/)
  assert.equal(buttons(p, 'undo').length, 0)
  assert.ok(buttons(p, 'choose').every((b) => !b.disabled), 'every button is back')
  await p.advance(GRACE * 3)
  assert.deepEqual(chooses(p), [])
  await click(option(p, 'Number 1 to n')) // a new pick runs its own full window
  await p.advance(GRACE - 100)
  assert.deepEqual(chooses(p), [])
  await p.advance(200)
  assert.deepEqual(chooses(p), [{ key: 'b1:u1:e1', qi: 0, label: 'Number 1 to n' }])
})

test('bad control: an undo that only hides the line and leaves the send queued is caught', async () => {
  // the send is queued on its own (not through the pending map) and undo only drops the line
  const queued = edit('orbit.js', 'setTimeout(() => fireDecide(pk), DECIDE_GRACE_MS)', 'setTimeout(() => sendDecide(it.key, qi, label), DECIDE_GRACE_MS)')
  const hides = edit('orbit.js', '  decideUi.pending.delete(pk)\n  clearTimeout(p.timer)\n  const R', '  decideUi.pending.delete(pk)\n  const R')
  const p = await open((n, src) => hides(n, queued(n, src)))
  await click(option(p, 'No numbers'))
  await click(buttons(p, 'undo')[0])
  await p.advance(GRACE * 2)
  assert.equal(chooses(p).length, 1, 'the mutant still sends after an undo')
})

test('a grace window, not a draft: closing the drawer (Esc) inside the window still sends when it ends', async () => {
  const p = await open()
  await click(option(p, 'No numbers'))
  p.key('Escape')
  assert.equal(p.run(`$('decide')`).hidden, true)
  await p.advance(GRACE + 100)
  assert.equal(chooses(p).length, 1)
})

test('a grace window, not a draft: closing the panel (pagehide) inside the window sends at once, before the page goes', async () => {
  const p = await open()
  await click(option(p, 'No numbers'))
  p.emit('pagehide')
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r))
  assert.deepEqual(chooses(p), [{ key: 'b1:u1:e1', qi: 0, label: 'No numbers' }])
  await p.advance(GRACE * 2)
  assert.equal(chooses(p).length, 1, 'and not again when the timer would have run')
})

test('two picks on two cards each run their own window and both go out, one after the other', async () => {
  const p = await open()
  await click(buttons(p, 'expand').find((b) => b.dataset.key === 'b2:u2:e2'))
  await click(option(p, 'No numbers'))
  await p.advance(2000)
  await click(option(p, 'Straight to review'))
  assert.match(text(p), /Handing «No numbers» to Atlas…/)
  assert.match(text(p), /Handing «Straight to review» to Sage…/)
  await p.advance(GRACE - 2000 + 100)
  assert.deepEqual(chooses(p), [{ key: 'b1:u1:e1', qi: 0, label: 'No numbers' }])
  await p.advance(2000)
  assert.deepEqual(chooses(p), [{ key: 'b1:u1:e1', qi: 0, label: 'No numbers' }, { key: 'b2:u2:e2', qi: 0, label: 'Straight to review' }])
})

test('the card\'s last line names the window: "a click hands your choice to <bot> after 6 s (undo till then); you stay where you are"', async () => {
  const p = await open()
  assert.match(text(p), /→ a click hands your choice to Atlas after 6 s \(undo till then\); you stay where you are/)
})
