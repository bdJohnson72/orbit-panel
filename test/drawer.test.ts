// The decide-now drawer in the real panel (helpers/panel-vm.ts): closed, a slim amber edge
// tab on the left of the sky (count and "to decide"); D toggles it. Open, the oldest wait is a full card and the rest are one-line rows. A
// row's button only expands it into a full card: a choice is only ever made from a full card. Each rule has a bad control.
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
const items = () => [
  { key: 'b1:u1:e1', botId: 'b1', bot: 'Atlas', number: 7, title: 'Garden guide pages', since: NOW - 2 * 86_400_000, send: false, sent: {}, note: null, questions: [q('How should the steps be marked?', ['Number 1 to n', 'No numbers'], 0), q('Copy the tabs now?', ['Copy now', 'After the review'], 1)] },
  { key: 'b2:u2:e2', botId: 'b2', bot: 'Sage', number: 3, title: 'Lantern settings page', since: NOW - 14 * 60_000, send: true, sent: {}, note: null, questions: [q('Ship behind a flag, or straight to review?', ['Behind a flag', 'Straight to review'], 0)] },
  { key: 'b3:u3:e3', botId: 'b3', bot: 'Quill', number: 9, title: 'Meter', since: NOW - 60 * 60_000, send: false, sent: {}, note: null, questions: [q('Status bar only, or a panel too?', ['Status bar only', 'Plus a panel'], 1)] }
]
const snapWith = (decide: unknown) => ({ ...cluttered(), decide, sources: { down: null } })

async function open(w = 1920, h = 1000, mutate?: Mutate, decide: unknown = { on: true, items: items(), readOnly: false }): Promise<Panel> {
  const p = await loadPanel({ w, h, now: NOW, mutate })
  await p.snap(snapWith(decide))
  p.frame(10)
  return p
}
const tree = (e: any): any[] => [e, ...(e.children ?? []).flatMap(tree)]
const inDrawer = (p: Panel) => tree(p.run(`$('decide')`))
const buttons = (p: Panel, act: string) => inDrawer(p).filter((e) => e.dataset?.act === act)
const click = async (e: any) => {
  e.fire('click', { preventDefault() {}, stopPropagation() {} })
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r))
}
const chooses = (p: Panel) => p.posted.filter(([n]) => n === 'orbit.decide.choose')
const text = (p: Panel) => inDrawer(p).map((e) => e.textContent).filter(Boolean).join(' | ')

test('closed: a slim edge tab with the count and "to decide"; D opens the drawer and D closes it (control: no waits, no tab)', async () => {
  const p = await open()
  const tab = p.run(`$('decide-tab')`)
  assert.equal(tab.hidden, false)
  assert.equal(p.run(`$('decide-n')`).textContent, '3')
  assert.equal(p.run(`$('decide')`).hidden, true)
  p.key('d')
  assert.equal(p.run(`$('decide')`).hidden, false)
  p.key('D')
  assert.equal(p.run(`$('decide')`).hidden, true)
  p.key('d', { metaKey: true }) // a shortcut with a modifier is not ours
  assert.equal(p.run(`$('decide')`).hidden, true)
  const none = await open(1920, 1000, undefined, { on: true, items: [], readOnly: false })
  assert.equal(none.run(`$('decide-tab')`).hidden, true)
  none.key('d')
  assert.equal(none.run(`$('decide')`).hidden, true)
})

test('open: the oldest wait is a full card with every option (recommended starred); the others are rows with no option button', async () => {
  const p = await open()
  p.key('d')
  const cards = inDrawer(p).filter((e) => e.dataset?.card === 'full')
  const rows = inDrawer(p).filter((e) => e.dataset?.card === 'row')
  assert.deepEqual(cards.map((c) => c.dataset.key), ['b1:u1:e1'])
  assert.deepEqual(rows.map((c) => c.dataset.key), ['b3:u3:e3', 'b2:u2:e2']) // oldest first
  assert.deepEqual(buttons(p, 'choose').map((b) => b.textContent), ['★ Number 1 to n', 'No numbers', 'Copy now', '★ After the review'])
  assert.equal(buttons(p, 'expand').length, 2)
  assert.match(text(p), /↗ a click opens Atlas's chat/)
  assert.match(text(p), /Atlas/)
  assert.match(text(p), /Garden guide pages/)
  assert.match(text(p), /2d/)
})

test('a row\'s button expands it into a full card and sends nothing; the choice is then made on the card', async () => {
  const p = await open()
  p.key('d')
  const row = buttons(p, 'expand').find((b) => b.dataset.key === 'b2:u2:e2')
  await click(row)
  assert.equal(chooses(p).length, 0, 'a row must never send')
  const card = inDrawer(p).filter((e) => e.dataset?.card === 'full').map((c) => c.dataset.key)
  assert.ok(card.includes('b2:u2:e2'))
  assert.match(text(p), /→ a click sends your choice to Sage/)
  const opt = buttons(p, 'choose').find((b) => b.dataset.key === 'b2:u2:e2' && b.textContent === '★ Behind a flag')
  await click(opt)
  assert.deepEqual(JSON.parse(JSON.stringify(chooses(p).map(([, d]) => d))), [{ key: 'b2:u2:e2', qi: 0, label: 'Behind a flag' }])
})

test('bad control: a row whose button chooses its recommended option sends without expanding (caught)', async () => {
  const rowChooses: Mutate = (name, src) =>
    edit('decide.js', `act.expand(it))`, `act.choose(it, 0, it.questions[0].options[it.questions[0].rec || 0]))`)(name, edit('decide.js', `b.dataset.act = 'expand'`, `b.dataset.act = 'choose'`)(name, src))
  const p = await open(1920, 1000, rowChooses)
  p.key('d')
  const row = buttons(p, 'choose').find((b) => b.dataset.key === 'b2:u2:e2' && b.dataset.row === '1')
  assert.ok(row, 'the mutated row carries a choose button')
  await click(row)
  assert.equal(chooses(p).length, 1)
})

test('a card after a send: the choice is marked sent with the time, and that question\'s buttons are off', async () => {
  const it = items()
  it[0] = { ...it[0], send: true, sent: { '0': { label: 'Number 1 to n', at: NOW - 60_000 } } }
  const p = await open(1920, 1000, undefined, { on: true, items: it, readOnly: false })
  p.key('d')
  assert.match(text(p), /✓ Handed «Number 1 to n» to Atlas at \d\d:\d\d/)
  const b = buttons(p, 'choose').filter((x) => x.dataset.key === 'b1:u1:e1')
  assert.deepEqual(b.map((x) => [x.textContent, x.disabled]), [['★ Number 1 to n', true], ['No numbers', true], ['Copy now', false], ['★ After the review', false]])
})

test('a note from the worker (a stale item) shows on its card', async () => {
  const it = items()
  it[0] = { ...it[0], note: 'This item no longer waits on you: nothing was sent.' }
  const p = await open(1920, 1000, undefined, { on: true, items: it, readOnly: false })
  p.key('d')
  assert.match(text(p), /no longer waits on you: nothing was sent/)
})

test('read-only (the AIOS tab): no button that acts, and the card says to answer in Orca', async () => {
  const p = await open(1920, 1000, undefined, { on: true, items: items(), readOnly: true })
  p.key('d')
  assert.equal(buttons(p, 'choose').length, 0)
  assert.match(text(p), /answer in Orca/i)
  assert.doesNotMatch(text(p), /a click sends/)
})

test('width: 30% of the sky on a 1920 px panel, 320 px at least (1110 px), and the sidebar keeps a 40 px strip of sky', async () => {
  const width = async (w: number) => {
    const p = await open(w, 1000)
    p.key('d')
    return [parseFloat(p.run(`$('decide')`).style.width), p.run('S.docked ? S.sw : S.w') as number]
  }
  const [big, bigSky] = await width(1920)
  assert.ok(Math.abs(big - bigSky * 0.3) < 2, `${big} vs ${bigSky}`)
  const [mid, midSky] = await width(1110)
  assert.equal(mid, 320)
  assert.ok(mid / midSky > 0.3 && mid / midSky < 0.45, `${mid / midSky}`)
  const p = await open(440, 900)
  p.key('d')
  assert.equal(parseFloat(p.run(`$('decide')`).style.width), 400)
})

test('gear: sending is turned on per bot; each bot has its own box, off by default (control: a ticked bot sends its id on)', async () => {
  const s: any = snapWith({ on: true, items: items(), readOnly: false })
  s.settings = { ...s.settings, bots: true, decideSend: [s.bots[1].id] }
  const p = await loadPanel({ w: 1920, h: 1000, now: NOW })
  await p.snap(s)
  p.run('toggleSettings(true)')
  const boxes = tree(p.run(`$('settings')`)).filter((e) => e.dataset?.sendBot)
  assert.equal(boxes.length, s.bots.length)
  assert.deepEqual(boxes.filter((b) => b.checked).map((b) => b.dataset.sendBot), [s.bots[1].id])
  const first = boxes.find((b) => b.dataset.sendBot === s.bots[0].id)
  first.checked = true
  first.fire('change', {})
  await new Promise((r) => setImmediate(r))
  const sent = p.posted.filter(([n]) => n === 'orbit.config.set').map(([, d]) => JSON.parse(JSON.stringify(d)))
  assert.deepEqual(sent.pop(), { decideSend: { id: s.bots[0].id, on: true } })
})

test('read-only (the AIOS tab): the gear shows no send boxes either (control above: the plugin shows one per bot)', async () => {
  const s: any = snapWith({ on: true, items: items(), readOnly: true })
  s.settings = { ...s.settings, bots: true, decideSend: [] }
  const p = await loadPanel({ w: 1920, h: 1000, now: NOW })
  await p.snap(s)
  p.run('toggleSettings(true)')
  const t = tree(p.run(`$('settings')`))
  assert.equal(t.filter((e) => e.dataset?.sendBot).length, 0)
  assert.ok(t.some((e) => /set in Orca/i.test(e.textContent ?? '')))
})

// Outside click (2026-12-19): the drawer closes as easily as it opens. A click anywhere in the panel outside the drawer (and its edge tab)
// only closes it: that click never also reaches the sky, so a stray close does not open a bot's chat or focus a terminal.
const botAt = (p: Panel) => p.run(`(() => { const b = S.bodies.find((x) => x.kind === 'bot' && !x.hidden); return { x: scrX(b.x), y: scrY(b.y), id: b.bot.id } })()`)
const acts = (p: Panel) => p.posted.filter(([n]) => n === 'orbit.bot.open' || n === 'orbit.focus')

test('outside click: a click on a bot in the sky closes the open drawer and does nothing else (control: drawer closed, the same click opens the chat)', async () => {
  const p = await open()
  p.key('d')
  assert.equal(p.run(`$('decide')`).hidden, false)
  const at = botAt(p)
  await p.click(p.run('cv'), at)
  assert.equal(p.run(`$('decide')`).hidden, true, 'an outside click closes the drawer')
  assert.equal(acts(p).length, 0, 'the closing click must not also act on the sky')
  await p.click(p.run('cv'), at) // drawer now closed: the same click is the sky's again
  assert.deepEqual(acts(p).map(([n, d]) => [n, (d as any).id]), [['orbit.bot.open', at.id]])
})

test('bad control: an outside click that closes the drawer but still passes through to the sky opens the bot\'s chat (caught)', async () => {
  const passThrough = edit('orbit.js', 'ev.stopPropagation()', 'void 0')
  const p = await open(1920, 1000, passThrough)
  p.key('d')
  await p.click(p.run('cv'), botAt(p))
  assert.equal(p.run(`$('decide')`).hidden, true)
  assert.equal(acts(p).length, 1, 'the mutant lets the closing click through, which the test above forbids')
})

test('inside click: cards, rows, option buttons and the expand control keep the drawer open; Escape closes it', async () => {
  const p = await open()
  p.key('d')
  const box = p.run(`$('decide')`)
  await p.click(inDrawer(p).find((e) => e.dataset?.card === 'full'))
  await p.click(inDrawer(p).find((e) => e.dataset?.card === 'row'))
  assert.equal(box.hidden, false, 'a click on a card or a row is inside')
  await p.click(buttons(p, 'expand').find((b) => b.dataset.key === 'b2:u2:e2'))
  assert.equal(box.hidden, false, 'the expand control is inside')
  assert.ok(inDrawer(p).some((e) => e.dataset?.card === 'full' && e.dataset.key === 'b2:u2:e2'))
  await p.click(buttons(p, 'choose').find((b) => b.dataset.key === 'b2:u2:e2'))
  assert.equal(box.hidden, false, 'an option button is inside')
  assert.equal(chooses(p).length, 1)
  p.key('Escape')
  assert.equal(box.hidden, true)
})
