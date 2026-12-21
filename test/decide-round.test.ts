// A decide round (docs/DESIGN.md: round, stay where you are, small win, fold, still sky). With the drawer open (D) the oldest open wait
// is focused; 1, 2, 3… pick that option of its first open question (through the same undo window as a click); → or Enter moves to the
// next wait, ← back, Esc closes. No key ever opens a chat or focuses a terminal. When the last wait is answered the round ends with one
// quiet line in the drawer, "3 decided in 1m 40s", which folds after a few seconds; under still sky it does not move. Bad control: a
// key that also opens a bot's chat.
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
const q = (prompt: string, options: string[], rec: number | null) => ({ prompt, options, rec })
// oldest first: Atlas (2 questions, 2d), Quill (1h), Sage (14m)
const items = () => [
  { key: 'b1:u1:e1', botId: 'b1', bot: 'Atlas', number: 7, title: 'Garden guide pages', since: NOW - 2 * 86_400_000, sent: {}, note: null, questions: [q('How should the steps be marked?', ['Number 1 to n', 'No numbers'], 0), q('Copy the tabs now?', ['Copy now', 'After the review'], 1)] },
  { key: 'b2:u2:e2', botId: 'b2', bot: 'Sage', number: 3, title: 'Lantern settings page', since: NOW - 14 * 60_000, sent: {}, note: null, questions: [q('Ship behind a flag, or straight to review?', ['Behind a flag', 'Straight to review'], 0)] },
  { key: 'b3:u3:e3', botId: 'b3', bot: 'Quill', number: 9, title: 'Meter', since: NOW - 60 * 60_000, sent: {}, note: null, questions: [q('Status bar only, or a panel too?', ['Status bar only', 'Plus a panel', 'Neither'], 1)] }
]
const snapWith = (decide: unknown) => ({ ...cluttered(), decide, sources: { down: null } })
// the worker answers a choice the way src/worker.ts does when it sends
const answer = (n: string, d: any) => (n === 'orbit.decide.choose' ? { mode: 'sent', message: 'Handed.', sent: { label: d.label, at: NOW } } : undefined)

async function open(opts: { mutate?: Mutate; reduced?: boolean } = {}): Promise<Panel> {
  const p = await loadPanel({ w: 1110, h: 900, now: NOW, mutate: opts.mutate, reduced: opts.reduced, answer })
  await p.snap(snapWith({ on: true, items: items(), readOnly: false }))
  p.frame(10)
  p.key('d')
  return p
}
const tree = (e: any): any[] => [e, ...(e.children ?? []).flatMap(tree)]
const inDrawer = (p: Panel) => tree(p.run(`$('decide')`))
const focused = (p: Panel) => inDrawer(p).filter((e) => e.dataset?.focus === '1').map((e) => e.dataset.key)
const chooses = (p: Panel) => JSON.parse(JSON.stringify(p.posted.filter(([n]) => n === 'orbit.decide.choose').map(([, d]) => d)))
const navigates = (p: Panel) => p.posted.filter(([n]) => n === 'orbit.bot.open' || n === 'orbit.focus' || n === 'orbit.workspace.open')
const text = (p: Panel) => inDrawer(p).map((e) => e.textContent).filter(Boolean).join(' | ')
const win = (p: Panel) => inDrawer(p).find((e) => /\bdwin\b/.test(e.className ?? ''))

test('round: D focuses the oldest wait as a full card, its first open question\'s options numbered 1, 2…', async () => {
  const p = await open()
  assert.deepEqual(focused(p), ['b1:u1:e1'])
  const numbered = inDrawer(p).filter((e) => e.dataset?.act === 'choose' && e.dataset.n)
  assert.deepEqual(numbered.map((b) => [b.dataset.n, b.dataset.qi, b.textContent]), [['1', '0', '★ Number 1 to n'], ['2', '0', 'No numbers']])
})

test('round: 1, 2… pick on the focused card through the undo window; → and Enter move on, ← goes back; nothing navigates', async () => {
  const p = await open()
  p.key('2') // Atlas, question 1
  assert.match(text(p), /Handing «No numbers» to Atlas…/)
  assert.deepEqual(chooses(p), [], 'a key pick waits out the same window as a click')
  p.key('2') // Atlas, question 2 (the first open one now)
  assert.match(text(p), /Handing «After the review» to Atlas…/)
  p.key('ArrowRight')
  assert.deepEqual(focused(p), ['b3:u3:e3'])
  p.key('ArrowLeft')
  assert.deepEqual(focused(p), ['b1:u1:e1'])
  p.key('Enter')
  assert.deepEqual(focused(p), ['b3:u3:e3'])
  p.key('9') // no ninth option: nothing
  p.key('3')
  assert.match(text(p), /Handing «Neither» to Quill…/)
  p.key('Enter')
  assert.deepEqual(focused(p), ['b2:u2:e2'])
  p.key('ArrowRight') // the last wait: stays
  assert.deepEqual(focused(p), ['b2:u2:e2'])
  await p.advance(6100)
  assert.deepEqual(chooses(p), [
    { key: 'b1:u1:e1', qi: 0, label: 'No numbers' },
    { key: 'b1:u1:e1', qi: 1, label: 'After the review' },
    { key: 'b3:u3:e3', qi: 0, label: 'Neither' }
  ])
  assert.equal(navigates(p).length, 0, 'stay where you are: no key opens a chat or focuses a terminal')
  assert.equal(p.run(`$('decide')`).hidden, false)
  p.key('Escape')
  assert.equal(p.run(`$('decide')`).hidden, true)
  p.key('1') // drawer closed: digits are not ours
  await p.advance(6100)
  assert.equal(chooses(p).length, 3)
})

test('bad control: a key that also opens the focused bot\'s chat is caught', async () => {
  const p = await open({ mutate: edit('orbit.js', 'return decideMove(1)', 'return (decideMove(1), openDecideChat(decideFocused()))') })
  p.key('Enter')
  assert.equal(navigates(p).length, 1, 'the mutant moves Orca\'s focus, which the test above forbids')
})

test('round: the last answer ends it with one small win line, "3 decided in 1m 40s", which folds after a few seconds', async () => {
  const p = await open()
  await p.advance(20_000)
  p.key('1')
  p.key('1')
  p.key('Enter')
  await p.advance(40_000)
  p.key('2')
  assert.equal(win(p), undefined, 'one wait still open: no win yet')
  p.key('Enter')
  await p.advance(40_000)
  p.key('1')
  assert.equal(win(p)?.textContent, '3 decided in 1m 40s')
  assert.equal(inDrawer(p).filter((e) => /\bdwin\b/.test(e.className ?? '')).length, 1, 'one line')
  await p.advance(3000)
  assert.ok(win(p), 'still there a moment later')
  await p.advance(10_000)
  assert.equal(win(p), undefined, 'folded')
  assert.equal(chooses(p).length, 4)
  assert.equal(navigates(p).length, 0)
})

test('round: an undo after the last answer takes the win back; a new last answer brings it', async () => {
  const p = await open()
  p.key('1'), p.key('1'), p.key('Enter'), p.key('1'), p.key('Enter')
  await p.advance(7000)
  p.key('2')
  assert.equal(win(p)?.textContent, '3 decided in 7s')
  inDrawer(p).find((e) => e.dataset?.act === 'undo').fire('click', {})
  assert.equal(win(p), undefined)
  p.key('1')
  assert.equal(win(p)?.textContent, '3 decided in 7s')
})

test('still sky: the win line does not move (no rise); with motion on it rises once', async () => {
  const still = await open({ reduced: true })
  still.key('1'), still.key('1'), still.key('Enter'), still.key('1'), still.key('Enter'), still.key('1')
  assert.ok(win(still))
  assert.doesNotMatch(win(still).className, /\brise\b/)
  const moving = await open()
  moving.key('1'), moving.key('1'), moving.key('Enter'), moving.key('1'), moving.key('Enter'), moving.key('1')
  assert.match(win(moving).className, /\brise\b/)
})

test('the drawer names the keys: "1 2 3 pick · → next · ← back · Esc close" and the undo window', async () => {
  const p = await open()
  assert.match(text(p), /1 2 3 pick · → next · ← back · Esc close · 6 s to undo/)
})
