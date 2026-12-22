// The history in the real panel (helpers/panel-vm.ts): its one line at the foot of the rail and in the sun's card, and the gear's History section with its clear.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { afterEach, test } from 'node:test'

import { cluttered } from './helpers/cluttered.ts'
import { loadPanel } from './helpers/panel-vm.ts'
import type { Panel } from './helpers/panel-vm.ts'

const TZ = process.env.TZ
afterEach(() => void (TZ === undefined ? delete process.env.TZ : (process.env.TZ = TZ)))
const NOW = new Date('2026-12-22T15:00:00').getTime()
const H = { day: '2026-12-22', today: 12, total: 340, failed: 3, since: '2026-11-02', note: '' }
const AGENT = { key: 's-cap', workspaceId: 'w', terminalId: null, sessionId: 's-cap', agent: 'claude', state: 'working', since: NOW - 60_000, title: 'Captain', phase: null, task: null, outcome: null, subs: [], todo: null }

async function sky(history: unknown, sun: Record<string, unknown> = { mode: 'project', label: 'Hub', project: 'Hub' }, sunAgent: unknown = null, now = NOW, w = 1110): Promise<Panel> {
  const p = await loadPanel({ w, h: 960, now, answer: (n) => (n === 'orbit.history.clear' ? { ok: true, message: 'History cleared.' } : undefined) })
  await p.snap({ ...cluttered(), sun, sunAgent, history })
  return p
}
const sunCard = (p: Panel): string => p.run(`cardHtml(S.byId.get('sun'))`)

test('the sun\'s card says how many finished today and since when: a project, an agent, and an agent that is not running', async () => {
  const want = '12 finished today, 340 since Nov 2'
  assert.ok(sunCard(await sky(H)).includes(want))
  assert.ok(sunCard(await sky(H, { mode: 'agent', label: 'Desk', project: 'Hub' }, AGENT)).includes(want))
  assert.ok(sunCard(await sky(H, { mode: 'agent', label: 'Desk offline', project: 'Hub' })).includes(want))
})

test('nothing recorded, or an older worker with no history: the card is as it was', async () => {
  for (const h of [null, undefined, { ...H, today: 0, total: 0, note: 'The history could not be read yet. Orbit keeps trying.' }]) assert.doesNotMatch(sunCard(await sky(h)), /finished|since|read/)
})

test('no other card gets the line', async () => {
  const p = await sky(H)
  assert.equal(p.run(`S.bodies.filter((b) => b.kind !== 'sun' && b.kind !== 'ring').some((b) => cardHtml(b).includes('finished today'))`), false)
})

test('the words: none today, all of them today, another year', async () => {
  const p = await sky(H)
  const line = (h: unknown): string => p.run(`historyLine(${JSON.stringify(h)})`)
  assert.equal(line({ ...H, today: 0 }), '340 finished since Nov 2')
  assert.equal(line({ ...H, today: 1, total: 1 }), '1 finished today')
  assert.equal(line({ ...H, since: '2025-01-09' }), '12 finished today, 340 since Jan 9, 2025')
})

test('past midnight, before a new snapshot comes, yesterday\'s count is not called today\'s (also on the 25 hour day)', async () => {
  assert.match(sunCard(await sky(H, undefined, null, new Date('2026-12-23T00:00:01').getTime())), />340 finished since Nov 2</)
  process.env.TZ = 'America/New_York'
  const late = Date.UTC(2026, 10, 2, 4, 59) // 23:59 on 2026-11-01, 24 h 59 min after its midnight
  assert.match(sunCard(await sky({ ...H, day: '2026-11-01', since: '2026-10-02' }, undefined, null, late)), />12 finished today/)
})

// By default there is no sun, so the rail's foot has the same line, under the hint: a bot's rail is there with no Center set.
const NO_SUN = { mode: 'none', label: '', project: '' }
const railLine = (p: Panel): [string, boolean] => [...p.run(`[$('rail-past').textContent, $('rail-past').hidden]`)] as [string, boolean]

test('the foot of the Out working rail says the same line, with no sun and with one, docked and in the sidebar', async () => {
  for (const sun of [NO_SUN, undefined]) assert.deepEqual(railLine(await sky(H, sun)), ['12 finished today, 340 since Nov 2', false])
  const p = await sky(H, NO_SUN, null, NOW, 440)
  assert.equal(p.run(`$('rail').hidden`), true)
  p.run(`railBtn.fire('click', {})`)
  assert.equal(p.run(`$('rail').hidden`), false)
  assert.deepEqual(railLine(p), ['12 finished today, 340 since Nov 2', false])
})

test('the rail\'s line with nothing recorded, an older worker or a read problem: nothing shown, no empty row', async () => {
  for (const h of [null, undefined, { ...H, today: 0, total: 0, note: 'The history could not be read yet. Orbit keeps trying.' }]) assert.deepEqual(railLine(await sky(h, NO_SUN)), ['', true])
})

test('the rail\'s line follows the snapshots: a finish, a clear, midnight, and a rail with no workers out', async () => {
  const p = await sky(null, NO_SUN)
  const post = (history: unknown, more = {}) => p.snap({ ...cluttered(), sun: NO_SUN, history, ...more })
  await post({ ...H, today: 1, total: 1 })
  assert.deepEqual(railLine(p), ['1 finished today', false])
  await post(null)
  assert.deepEqual(railLine(p), ['', true])
  await post(H, { bots: cluttered().bots.map((b: any) => ({ ...b, astronauts: [] })) })
  assert.match(p.run(`$('rail-list').children[0].textContent`), /No workers out/)
  assert.deepEqual(railLine(p), ['12 finished today, 340 since Nov 2', false])
  assert.deepEqual(railLine(await sky(H, NO_SUN, null, new Date('2026-12-23T00:00:01').getTime())), ['340 finished since Nov 2', false])
})

test('the rail\'s line is quiet text in the note\'s own colour, which skies.test.ts holds to 4.5 on the rail in both skies', () => {
  const html = readFileSync(new URL('../panel/index.html', import.meta.url), 'utf8')
  assert.match(html, /<p id="rail-note" class="rail-note">[^<]*<\/p>\s*<p id="rail-past" class="rail-note past" hidden><\/p>\s*<\/aside>/)
  assert.match(readFileSync(new URL('../panel/orbit.css', import.meta.url), 'utf8'), /^\.rail-note \{ color: var\(--rail-quiet\)/m)
})

const button = (p: Panel, text: string): any => p.all().filter((e) => e.tagName === 'BUTTON' && e.textContent === text).at(-1)
const clears = (p: Panel) => p.posted.filter(([n]) => n === 'orbit.history.clear')

test('the gear\'s History: the counts, and a clear that asks first; Keep sends nothing', async () => {
  const p = await sky(H)
  p.run('toggleSettings(true)')
  assert.equal(p.run('SET.history.textContent'), '12 finished today, 340 since Nov 2. 3 of them failed.')
  assert.equal(p.run('SET.historyAsk.hidden'), true)
  await p.click(button(p, 'Clear history…'))
  assert.equal(p.run('SET.historyAsk.hidden'), false)
  assert.match(p.run('SET.historyAskText.textContent'), /340/)
  assert.deepEqual(clears(p), [])
  await p.click(button(p, 'Keep it'))
  assert.equal(p.run('SET.historyAsk.hidden'), true)
  assert.deepEqual(clears(p), [])
  await p.click(button(p, 'Clear history…'))
  await p.click(button(p, 'Delete history'))
  assert.equal(JSON.stringify(clears(p)), '[["orbit.history.clear",{"confirm":true}]]')
  assert.equal(p.run('SET.historyAsk.hidden'), true)
})

test('the gear\'s History with nothing recorded has nothing to clear; with a problem it says what', async () => {
  const p = await sky(null)
  p.run('toggleSettings(true)')
  assert.equal(p.run('SET.history.textContent'), 'Nothing recorded yet.')
  assert.equal(p.run('SET.historyClear.disabled'), true)
  await p.snap({ ...cluttered(), sun: { mode: 'none', label: '', project: '' }, history: { ...H, note: 'Part of the history could not be read.' } })
  assert.match(p.run('SET.history.textContent'), /Part of the history could not be read\./)
  assert.equal(p.run('SET.historyClear.disabled'), false)
})
