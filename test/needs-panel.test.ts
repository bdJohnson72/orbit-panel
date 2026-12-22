// Needs-you decided once (P3, 2026-12-21): the panel reads snapshot.needs (src/needs.ts) and nothing else for who needs the person. The
// scoreboard, the header count, the calm line, an agent's amber, a bot's amber ring and wait card, the rail's worker rows and the
// decide drawer all follow the list, never the raw states. The guard fails if any panel file goes back to reading a raw state.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

import { cluttered } from './helpers/cluttered.ts'
import { loadPanel, withNeeds, type Panel } from './helpers/panel-vm.ts'

const PANEL = new URL('../panel/', import.meta.url)

// ---------------------------------------------------------------- the guard
// What a panel file may not do: compare a state with blocked, waiting, needs-you or permission, read Orca's unread flag or a bot's asked
// flag, or use snapshot.needs as a number. Comments are left out (they explain the rule).
const RAW = [
  /\b(?:state|status)\s*(?:===?|!==?)\s*['"]waiting['"]/,
  /(?:===?|!==?)\s*['"](?:blocked|needs-you|needs_you|permission)['"]/,
  /['"](?:blocked|waiting|needs-you|needs_you|permission)['"]\s*(?:===?|!==?)\s*[\w.]*\b(?:state|status)\b/,
  /\b(?:isUnread|unread)\b/,
  /\.asked\b/,
  /\bneeds\s*(?:[<>+?]|\|\||&&|===?\s*\d|!==?\s*\d)/,
  /\[\s*['"](?:blocked|waiting|needs-you)['"]\s*\]|\b(?:blocked|waiting)\s*:\s*['"]|['"]needs-you['"]\s*:/
]
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.replace(/(^|[^:'"\\])\/\/.*$/, '$1'))
function rawReads(name: string, src: string): string[] {
  return code(src).flatMap((l, i) => (RAW.some((r) => r.test(l)) ? [`${name}:${i + 1}: ${l.trim().slice(0, 120)}`] : []))
}

test('guard: no panel file reads a raw needs-you state; snapshot.needs is the one answer', () => {
  const files = readdirSync(PANEL).filter((f) => f.endsWith('.js'))
  assert.ok(files.length >= 10 && files.includes('orbit.js') && files.includes('score.js'))
  const hits = files.flatMap((f) => rawReads(f, readFileSync(new URL(f, PANEL), 'utf8')))
  assert.deepEqual(hits, [])
})

test('guard, bad control: each rule the readers had before P3 is caught', () => {
  const old = [
    "const isNeed = (a) => a && (a.state === 'blocked' || a.state === 'waiting')",
    "      else if (b.state === 'needs-you') out.waiting.push(row)",
    "  if (!x || x.state !== 'needs-you') return null",
    "  const isBusy = (state) => state === 'working' || state === 'needs-you'",
    "  const seen = rows.every((r) => r.status && r.status.isUnread === false)",
    "  if (b.asked && !seen) return 'needs-you'",
    "  (snap.needs ? ' · ' + snap.needs + ' need you' : '')",
    "  st.classList.toggle('need', snap.needs > 0)",
    "const STATE_LABEL = { working: 'working', blocked: 'blocked, needs you', waiting: 'waiting, needs you', done: 'done' }",
    "const BOT_STATE = { 'needs-you': 'needs you', working: 'working' }",
    "  if ('permission' === w.status) n++",
    "const astroCol = (st) => (st === 'needs-you' ? COL.hot : COL.cyan)"
  ]
  for (const l of old) assert.equal(rawReads('old.js', l).length, 1, l)
  // and what stays legal: comments, the scoreboard's own "waiting" kind, reading the list
  for (const l of ["// a blocked agent (state === 'blocked') needs you", "const SCORE_KINDS = ['working', 'waiting', 'failing', 'stuck']", 'const n = NEED.list.length']) assert.deepEqual(rawReads('ok.js', l), [], l)
})

// ---------------------------------------------------------------- the readers follow the list
// Raw states that say "needs you" everywhere, and a needs list that names only two others: a working agent and an idle bot.
function crossed() {
  const s: any = cluttered()
  const hub = s.planets.find((p: any) => p.name === 'Hub')
  hub.moons[0].agents[0].state = 'blocked'
  s.bots[2].state = 'needs-you'
  s.bots[1].astronauts[0].state = 'needs-you'
  s.decide = { on: true, items: [], readOnly: false }
  s.sources = { down: null }
  const sales = s.planets.find((p: any) => p.name === 'Sales').moons[0].agents[0]
  s.needs = [
    { id: sales.key, kind: 'agent', label: 'Task ' + sales.key + ' · Sales', since: 500_000, reason: 'waiting', workspaceId: 'ws-s2', botId: null },
    { id: 'bot:' + s.bots[4].id, kind: 'bot', label: s.bots[4].name, since: 900_000, reason: 'asked', workspaceId: null, botId: s.bots[4].id }
  ]
  return { s, blocked: hub.moons[0].agents[0], sales, rawBot: s.bots[2], needBot: s.bots[4] }
}
async function load(s: unknown): Promise<Panel> {
  const p = await loadPanel({ w: 1920, h: 1000 })
  await p.snap(s)
  p.frame(10)
  return p
}
const json = (p: Panel, js: string) => JSON.parse(p.run(`JSON.stringify(${js})`))
const view = (p: Panel, x: ReturnType<typeof crossed>) =>
  json(p, `{
    waiting: $('score-waiting').textContent,
    status: $('sr').textContent,
    who: S.who.waiting.map(r => r.key),
    blockedAmber: isNeed(S.bodies.find(b => b.agent && b.agent.key === ${JSON.stringify(x.blocked.key)}).agent),
    salesAmber: isNeed(S.bodies.find(b => b.agent && b.agent.key === ${JSON.stringify(x.sales.key)}).agent),
    rawBotCard: cardHtml(S.bodies.find(b => b.kind === 'bot' && b.bot.id === ${JSON.stringify(x.rawBot.id)})).includes('bot-needs-you'),
    needBotCard: cardHtml(S.bodies.find(b => b.kind === 'bot' && b.bot.id === ${JSON.stringify(x.needBot.id)})).includes('bot-needs-you'),
    rails: [...S.railRows.entries()].filter(([, el]) => el.className.split(' ').includes('need')).map(([id]) => id)
  }`)

test('the panel reads snapshot.needs only: raw blocked, needs-you and a worker marked needs-you are calm; the listed two need you', async () => {
  const x = crossed()
  const v = view(await load(x.s), x)
  assert.equal(v.waiting, '2 waiting')
  assert.match(v.status, / · 2 need you/)
  assert.deepEqual(v.who, [x.sales.key, 'bot:' + x.needBot.id])
  assert.deepEqual([v.blockedAmber, v.salesAmber, v.rawBotCard, v.needBotCard], [false, true, false, true])
  // the rail: s2's worktree (ws-s2) has an agent need, so its row is amber; s1, marked needs-you raw, is not
  assert.deepEqual(v.rails, ['s2'])
})

test('bad control: the same sky with its needs worked out from the raw states draws the raw ones instead', async () => {
  const x = crossed()
  delete x.s.needs
  const v = view(await load(withNeeds(x.s)), x)
  assert.equal(v.waiting, '2 waiting') // the blocked Hub agent and the raw needs-you bot
  assert.deepEqual([v.blockedAmber, v.salesAmber, v.rawBotCard, v.needBotCard], [true, false, true, false])
  assert.deepEqual(v.rails, [])
})

test('an item in the decide drawer is in the list, so it counts in waiting, the header and the calm line (control: no item, no count)', async () => {
  const x = crossed()
  x.s.needs = [{ id: 'item:b:u:e', kind: 'item', label: 'Rim 0: Pick one', since: 990_000, reason: 'item', workspaceId: null, botId: x.s.bots[2].id }]
  const p = await load(x.s)
  assert.equal(p.run(`$('score-waiting').textContent`), '1 waiting')
  assert.deepEqual(json(p, 'S.who.waiting'), [{ key: 'bot:' + x.s.bots[2].id, label: 'Rim 0: Pick one' }])
  assert.match(p.run(`$('sr').textContent`), / · 1 need you/)
  x.s.needs = []
  await p.snap(x.s)
  assert.equal(p.run(`$('score-waiting').textContent`), '0 waiting')
  assert.doesNotMatch(p.run(`$('sr').textContent`), /need you/)
})
