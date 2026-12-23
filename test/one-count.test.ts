// One honest count (1.5, 2026-12-22): the scoreboard, the star and the drawer's head all say "waiting" with the same number, and it is
// the number of rows in the drawer. A bot and its own open item count once. A blocked agent, or a bot that asks with no item, has a plain
// row with "Open chat". src/needs.ts waitingOn makes the list; the status bar's half is in decide-worker.test.ts.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { cluttered } from './helpers/cluttered.ts'
import { loadPanel, type Panel } from './helpers/panel-vm.ts'

type Mutate = (name: string, src: string) => string
const NOW = 1_000_000
const MIN = 60_000
const item = (key: string, b: any, since: number, prompt = 'Behind a flag?') => ({ key, botId: b.id, bot: b.name, number: 1, title: 'T ' + key, since, sent: {}, note: null, questions: [{ prompt, options: ['Yes', 'No'], rec: 0 }] })

/** Bot 1 works and holds two items; bot 2 asks with one item; bot 3 asks with none; one agent is blocked, in a terminal. Five rows. */
function sky(on = true) {
  const s: any = cluttered()
  const [, b1, b2, b3] = s.bots
  Object.assign(b1, { state: 'working', since: NOW - 9000 })
  Object.assign(b2, { state: 'needs-you', since: NOW - 3 * MIN })
  Object.assign(b3, { state: 'needs-you', since: NOW - 5 * MIN })
  const a = s.planets.find((p: any) => p.name === 'Hub').moons[0].agents[0]
  Object.assign(a, { state: 'blocked', since: NOW - 7 * MIN, title: 'Fix the till', terminalId: 't-9' })
  s.decide = { on, readOnly: false, items: on ? [item('k1', b1, NOW - 8 * MIN), item('k2', b1, NOW - 6 * MIN), item('k3', b2, NOW - 4 * MIN)] : [] }
  s.sources = { down: null }
  if (!on) {
    s.bots = []
    s.settings = { ...s.settings, bots: false }
  }
  return { s, a, b1, b2, b3 }
}
async function load(s: any, w = 1600, theme: 'light' | 'dark' = 'dark', mutate?: Mutate): Promise<Panel> {
  const p = await loadPanel({ w, h: 900, now: NOW, theme, mutate })
  await p.snap(s)
  p.frame(10)
  return p
}
const tree = (e: any): any[] => [e, ...(e.children ?? []).flatMap(tree)]
const inDrawer = (p: Panel) => tree(p.run(`$('decide')`))
const rows = (p: Panel) => inDrawer(p).filter((e) => e.dataset?.card)
const words = (e: any) => tree(e).map((x) => x.textContent).filter(Boolean).join(' | ')
/** The number on the star, as the last frame drew it: the bold text in the middle of the sky. */
const starSays = (p: Panel) => Number(p.log.filter((c) => c[0] === 'fillText' && Math.hypot(Number(c[2]) - p.run('S.cx'), Number(c[3]) - p.run('S.h / 2')) < 1.5).at(-1)?.[1])
const counts = (p: Panel) => ({
  score: parseInt(p.run(`$('score-waiting')`).textContent, 10),
  star: starSays(p),
  head: inDrawer(p).find((e) => e.className === 'dtop-n').textContent,
  rows: rows(p).length
})
const click = async (e: any) => {
  e.fire('click', { preventDefault() {}, stopPropagation() {} })
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r))
}

for (const theme of ['dark', 'light'] as const) for (const w of [440, 800, 1600]) test(`one count, ${theme} ${w} px: scoreboard, star and drawer head say the number of rows`, async () => {
  const p = await load(sky().s, w, theme)
  p.key('d')
  p.frame(10)
  assert.deepEqual(counts(p), { score: 5, star: 5, head: '5 waiting', rows: 5 })
})

test('order: oldest first, plain rows among the items; the oldest item is the full card and the focus', async () => {
  const x = sky()
  const p = await load(x.s)
  p.key('d')
  assert.deepEqual(rows(p).map((r) => [r.dataset.key, r.dataset.card]), [['k1', 'full'], [x.a.key, 'plain'], ['k2', 'row'], ['bot:' + x.b3.id, 'plain'], ['k3', 'row']])
  assert.equal(p.run('decideUi.focus'), 'k1')
  p.key('ArrowRight') // the keys go from item to item; a plain row has nothing to pick
  assert.equal(p.run('decideUi.focus'), 'k2')
})

test('a plain row says who and what, and its Open chat goes there: a bot\'s chat, an agent\'s terminal, else its workspace', async () => {
  const x = sky()
  const p = await load(x.s)
  p.key('d')
  const row = (k: string) => rows(p).find((r) => r.dataset.key === k)
  assert.match(words(row('bot:' + x.b3.id)), /Asked you something in its chat/)
  assert.ok(words(row('bot:' + x.b3.id)).includes(x.b3.name))
  assert.match(words(row(x.a.key)), /Fix the till · Hub/)
  const go = (k: string) => tree(row(k)).find((e) => e.dataset?.act === 'chat')
  assert.equal(go(x.a.key).textContent, 'Open chat · 7m')
  await click(go('bot:' + x.b3.id))
  await click(go(x.a.key))
  assert.deepEqual(JSON.parse(JSON.stringify(p.posted.filter(([n]) => /^orbit\.(bot\.open|focus|reveal)$/.test(n)))), [['orbit.bot.open', { id: x.b3.id }], ['orbit.focus', { terminalId: 't-9' }]])
  const y = sky()
  y.a.terminalId = null
  const q = await load(y.s)
  q.key('d')
  await click(tree(rows(q).find((r) => r.dataset.key === y.a.key)).find((e) => e.dataset?.act === 'chat'))
  assert.deepEqual(q.posted.filter(([n]) => n === 'orbit.reveal').map(([, d]: any) => d.workspaceId), [y.a.workspaceId])
})

test('read-only (the second screen): a plain row counts and shows, with no Open chat', async () => {
  const x = sky()
  x.s.decide.readOnly = true
  const p = await load(x.s)
  p.key('d')
  assert.equal(counts(p).rows, 5)
  assert.ok(!inDrawer(p).some((e) => e.dataset?.act === 'chat'))
})

for (const w of [440, 800, 1600]) test(`bots off, ${w} px: a blocked agent is on the star and has a plain row (control: nothing waits, no number, and the sky fits as before)`, async () => {
  const x = sky(false)
  const p = await load(x.s, w)
  p.key('d')
  p.frame(10)
  assert.deepEqual(counts(p), { score: 1, star: 1, head: '1 waiting', rows: 1 })
  assert.equal(inDrawer(p).filter((e) => e.className === 'dkeys').length, 0) // no item, nothing for 1 2 3 to pick
  p.key('1') // and no key throws
  p.key('ArrowRight')
  p.key('Escape')
  const fit = p.run('[S.cx, S.sx, S.sy].join()')
  x.a.state = 'working'
  const q = await load(x.s, w)
  assert.ok(Number.isNaN(starSays(q)))
  assert.equal(q.run('[S.cx, S.sx, S.sy].join()'), fit)
})

test('a working bot that holds an item counts as working and as waiting', async () => {
  const x = sky()
  const p = await load(x.s)
  const who = JSON.parse(p.run('JSON.stringify(S.who)'))
  assert.ok(who.working.some((r: any) => r.key === 'bot:' + x.b1.id))
  assert.equal(who.waiting.filter((r: any) => r.key === 'bot:' + x.b1.id).length, 2)
})

const cardOf = (p: Panel, id: string) => String(p.run(`cardHtml(S.bodies.find((b) => b.kind === 'bot' && b.bot.id === ${JSON.stringify(id)}))`)).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
test('hover card: the questions lead ("N waiting · oldest <age>", three of them, "+N more"), then what the bot does now, then the click', async () => {
  const x = sky()
  for (const [i, k] of ['k4', 'k5', 'k6'].entries()) x.s.decide.items.push(item(k, x.b1, NOW - i * 1000, 'Question ' + k + '?'))
  const p = await load(x.s)
  const t = cardOf(p, x.b1.id)
  assert.match(t, new RegExp(`^${x.b1.name} 5 waiting · oldest 8m`))
  const at = ['5 waiting', /Behind a flag\?/, /Question k6\?/, /\+2 more/, /working · \d+s/, 'click: open them in the drawer'].map((w) => t.search(w))
  assert.ok(at.every((v, i) => v >= 0 && (i === 0 || v > at[i - 1])), `${at} in ${t}`)
  assert.doesNotMatch(t, /idle since/)
  assert.match(cardOf(p, x.b2.id), /1 waiting · 4m.*click: open it in the drawer/)
  assert.match(cardOf(p, x.b3.id), /1 waiting · 5m Asked you something in its chat/) // no item: the chat is where it asks
})

for (const theme of ['dark', 'light'] as const) for (const w of [440, 800, 1600]) test(`a click on a working bot that holds items opens the drawer at its oldest, in view, ${theme} ${w} px (control: one that asks with no item opens its chat)`, async () => {
  const x = sky()
  const p = await load(x.s, w, theme)
  const hit = async (id: string) => p.click(p.run('cv'), p.run(`(() => { const b = S.byId.get('bot:' + ${JSON.stringify(id)}); return { x: scrX(b.x), y: scrY(b.y) } })()`))
  p.run(`globalThis.__seen = []; seeFocus = ((f) => () => (__seen.push(decideUi.focus), f()))(seeFocus)`)
  await hit(x.b1.id)
  assert.equal(p.run(`$('decide').hidden`), false)
  assert.equal(p.run('decideUi.focus'), 'k1')
  assert.deepEqual([...p.run('__seen')], ['k1'])
  assert.equal(p.posted.filter(([n]) => n === 'orbit.bot.open').length, 0)
  p.key('Escape')
  p.frame(10)
  await hit(x.b3.id)
  assert.equal(p.run(`$('decide').hidden`), true)
  assert.deepEqual(p.posted.filter(([n]) => n === 'orbit.bot.open').map(([, d]: any) => d.id), [x.b3.id])
})

// ---------------------------------------------------------------- a drawer he can read: rows, pinned keys, the fade
const CSS = readFileSync(new URL('../panel/orbit.css', import.meta.url), 'utf8')
const rule = (sel: string) => CSS.split('\n').filter((l) => l.startsWith(sel + ' {')).join(' ')
test('a row: the question first, the bot small below it with the button; two lines at most, bold (plain rows the same)', async () => {
  const x = sky()
  x.s.decide.items[1].questions.push({ prompt: 'And the second?', options: ['A', 'B'], rec: null })
  const p = await load(x.s)
  p.key('d')
  for (const k of ['k2', 'k3', x.a.key, 'bot:' + x.b3.id]) {
    const r = rows(p).find((e) => e.dataset.key === k)
    assert.deepEqual(r.children.map((c: any) => c.className), ['drow-q', 'drow-by'], k)
    assert.ok(tree(r.children[1]).some((e) => e.tagName === 'BUTTON'), k)
  }
  const k2 = rows(p).find((e) => e.dataset.key === 'k2')
  assert.equal(k2.children[0].textContent, 'Behind a flag?')
  assert.match(words(k2.children[1]), new RegExp(`${x.b1.name}.*2 questions.*Open · 6m`))
  assert.match(rule('.drow-q'), /font-weight: 600/)
  assert.match(rule('.drow-q'), /-webkit-line-clamp: 2/)
})

for (const w of [440, 800, 1600]) test(`the keys line is outside the list that scrolls, and the bottom fades only while more is below, ${w} px`, async () => {
  const p = await load(sky().s, w)
  p.key('d')
  const box = p.run(`$('decide')`)
  assert.deepEqual(box.children.map((c: any) => c.className), ['dtop', 'dlist', 'dkeys'])
  assert.ok(tree(box.children[1]).filter((e) => e.dataset?.card).length === 5)
  assert.equal(box.dataset.more, undefined) // control: all of it shows
  const list = box.children[1]
  Object.assign(list, { scrollHeight: 900, clientHeight: 400, scrollTop: 0 })
  box.fire('scroll', {})
  assert.equal(box.dataset.more, '1')
  await p.snap(sky().s) // a post keeps the list, and the fade
  assert.equal(p.run(`$('decide')`).children[1], list)
  assert.equal(box.dataset.more, '1')
  list.scrollTop = 500 // the end
  box.fire('scroll', {})
  assert.equal(box.dataset.more, undefined)
})
test('orbit.css: the list scrolls, not the drawer; the fade is on the list and only with data-more', () => {
  assert.doesNotMatch(rule('.decide'), /overflow-y/)
  assert.match(rule('.dlist'), /overflow-y: auto/)
  assert.match(CSS, /\.decide\[data-more\] \.dlist \{[^}]*mask-image: linear-gradient/)
})

test('bad control: a drawer that lists only the items shows fewer rows than the scoreboard says', async () => {
  const p = await load(sky().s, 1600, 'dark', (n, src) => {
    if (n !== 'orbit.js') return src
    const from = 'const waitingRows = () => NEED.list'
    assert.ok(src.includes(from))
    return src.replace(from, "const waitingRows = () => NEED.list.filter((n) => n.kind === 'item')")
  })
  p.key('d')
  const c = counts(p)
  assert.ok(c.rows < c.score)
})
