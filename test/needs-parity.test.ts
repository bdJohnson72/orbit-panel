// Who needs the person, decided once (P3, 2026-12-21): src/needs.ts is the rule, the worker posts it as snapshot.needs, and every reader
// only reads that list. test/fixtures/needs-parity.json pins the answer. Until P1 (2026-12-21) the second screen's Python mirror ran the
// same file (2026-12-20: the second screen kept a bot red after the person had opened its chat, because its mirror had no unread flag); the second screen now
// serves this worker's own snapshot, so the fixture's bad controls below keep the cases that drift once caught.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { botBodies, botKey, liveOf } from '../src/bots.ts'
import type { Live, LiveRow } from '../src/bots.ts'
import { waitsFromItems } from '../src/decide.ts'
import { agentNeed, botNeed, skyNeeds, waitingOn, type Need } from '../src/needs.ts'

type Case = {
  name: string
  bot: { id: string; name: string; paused: boolean; chats: number }
  facts: { asked: boolean; lastActivityAt: number | null }
  rows: LiveRow[] | null
  items: unknown[]
  want: { state: string; since: number | null; waits: string[]; needs: Need[] }
}
type AgentCase = { name: string; agent: Parameters<typeof agentNeed>[0]; where: string; want: Need | null }
const FX: { cases: Case[]; agentCases: AgentCase[] } = JSON.parse(readFileSync(new URL('./fixtures/needs-parity.json', import.meta.url), 'utf8'))

const answer = (c: Case, live: (rows: LiveRow[]) => Live = liveOf) => {
  const b = { ...c.bot, agent: 'claude', purpose: '' }
  const l = c.rows ? live(c.rows) : undefined
  const lives = new Map<string, Live>(l ? [[botKey(b.name), l]] : [])
  const [body] = botBodies([b], new Map([[b.id, { lastActivityAt: c.facts.lastActivityAt, chat: 'c', asked: c.facts.asked }]]), lives)
  const ws = waitsFromItems(JSON.stringify({ ok: true, result: { items: c.items } }), b)
  const needs = waitingOn([botNeed(body, l)].filter((n): n is Need => n !== null), ws)
  return { state: body.state, since: body.since, waits: ws.map((w) => w.key), needs }
}

for (const c of FX.cases) test(`needs parity: ${c.name}`, () => assert.deepEqual(answer(c), c.want))
for (const c of FX.agentCases) test(`needs parity, an agent: ${c.name}`, () => assert.deepEqual(agentNeed(c.agent, c.where), c.want))

test('needs parity, bad control: a mirror with no unread flag (the second screen drift) or no workspace status fails the fixture', () => {
  const noUnread = (rows: LiveRow[]) => liveOf(rows.map((r) => ({ ...r, status: r.status ? { state: r.status.state } : r.status })))
  const noStatus = (rows: LiveRow[]) => liveOf(rows.map((r) => ({ agents: r.agents })))
  assert.ok(FX.cases.some((c) => c.want.state !== answer(c, noUnread).state))
  assert.ok(FX.cases.some((c) => c.want.state !== answer(c, noStatus).state))
  assert.ok(FX.cases.length >= 10 && FX.agentCases.length >= 4)
})

test('needs parity, bad control: a reason from the newest agent, not the oldest, or an item missed, fails the fixture', () => {
  const newest = (rows: LiveRow[]) => {
    const l = liveOf(rows)
    const all = rows.flatMap((r) => r.agents).filter((a) => a.state === 'blocked' || a.state === 'waiting').sort((a, b) => b.stateStartedAt - a.stateStartedAt)
    return all.length ? { ...l, why: all[0].state as 'blocked' | 'waiting' } : l
  }
  assert.ok(FX.cases.some((c) => JSON.stringify(c.want.needs) !== JSON.stringify(answer(c, newest).needs)))
  assert.ok(FX.cases.some((c) => c.want.needs.length !== answer({ ...c, items: [] }).needs.length))
})

// One count (1.5): snapshot.needs has one entry per drawer row, so its length is the number every place shows.
const need = (id: string, kind: Need['kind'], since: number | null, botId: string | null = null): Need => ({ id, kind, label: id, since, reason: kind === 'agent' ? 'blocked' : 'asked', workspaceId: null, botId })
const wait = (key: string, botId: string, since: number) => ({ key, botId, bot: botId, title: key, number: 1, uid: key, eventId: 'e', since, questions: [] }) as unknown as Parameters<typeof waitingOn>[1][number]

test('waitingOn: a bot and its own items count once per item; a bot with none keeps its own entry; agents always count', () => {
  const asks = [need('bot:b1', 'bot', 10, 'b1'), need('bot:b2', 'bot', 20, 'b2'), need('s1', 'agent', 30)]
  assert.deepEqual(waitingOn(asks, [wait('k1', 'b1', 40), wait('k2', 'b1', 5)]).map((n) => n.id), ['item:k2', 'bot:b2', 's1', 'item:k1'])
  assert.deepEqual(waitingOn(asks, []).map((n) => n.id), ['bot:b1', 'bot:b2', 's1']) // control: with no item the bot's own ask is the row
})

test('waitingOn: oldest first, no start time last, ties by id', () => {
  const asks = [need('z', 'agent', null), need('b', 'agent', 7), need('a', 'agent', 7), need('y', 'agent', null), need('c', 'agent', 3)]
  assert.deepEqual(waitingOn(asks, []).map((n) => n.id), ['c', 'a', 'b', 'y', 'z'])
})

test('a hand-written sky counts the same way, and an agent entry carries its terminal when it has one', () => {
  const agent = { key: 's1', workspaceId: 'w1', terminalId: 't1', state: 'blocked', since: 1, title: 'Planner', task: null, agent: 'claude' }
  const s = skyNeeds({ planets: [{ name: 'Shop', moons: [{ agents: [agent] }] }], bots: [{ id: 'b1', name: 'Xi', state: 'needs-you', since: 2 }], decide: { items: [wait('k1', 'b1', 3)] } })
  assert.deepEqual(s.map((n) => n.id), ['s1', 'item:k1'])
  assert.equal(s[0].terminalId, 't1')
  assert.ok(!('terminalId' in (agentNeed({ ...agent, terminalId: null }, 'Shop') as Need)))
})
