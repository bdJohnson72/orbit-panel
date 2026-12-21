// Which bot needs the person: test/fixtures/needs-parity.json pins Orbit's answer, and the AIOS Python mirror (memory scripts/board-server
// test_panels OrbitSnapshotTests) runs the same file, so the two go red when they disagree (2026-12-20: AIOS kept a bot red after the
// person had opened its chat, because its mirror had no unread flag).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { botBodies, botKey, liveOf } from '../src/bots.ts'
import type { Live, LiveRow } from '../src/bots.ts'
import { waitsFromItems } from '../src/decide.ts'

type Case = {
  name: string
  bot: { id: string; name: string; paused: boolean; chats: number }
  facts: { asked: boolean; lastActivityAt: number | null }
  rows: LiveRow[] | null
  items: unknown[]
  want: { state: string; since: number | null; waits: string[] }
}
const FX: { cases: Case[] } = JSON.parse(readFileSync(new URL('./fixtures/needs-parity.json', import.meta.url), 'utf8'))

const answer = (c: Case, live: (rows: LiveRow[]) => Live = liveOf) => {
  const b = { ...c.bot, agent: 'claude', purpose: '' }
  const lives = new Map<string, Live>(c.rows ? [[botKey(b.name), live(c.rows)]] : [])
  const [body] = botBodies([b], new Map([[b.id, { lastActivityAt: c.facts.lastActivityAt, chat: 'c', asked: c.facts.asked }]]), lives)
  const waits = waitsFromItems(JSON.stringify({ ok: true, result: { items: c.items } }), b).map((w) => w.key)
  return { state: body.state, since: body.since, waits }
}

for (const c of FX.cases) test(`needs parity: ${c.name}`, () => assert.deepEqual(answer(c), c.want))

test('needs parity, bad control: a mirror with no unread flag (the AIOS drift) or no workspace status fails the fixture', () => {
  const noUnread = (rows: LiveRow[]) => liveOf(rows.map((r) => ({ ...r, status: r.status ? { state: r.status.state } : r.status })))
  const noStatus = (rows: LiveRow[]) => liveOf(rows.map((r) => ({ agents: r.agents })))
  assert.ok(FX.cases.some((c) => c.want.state !== answer(c, noUnread).state))
  assert.ok(FX.cases.some((c) => c.want.state !== answer(c, noStatus).state))
  assert.ok(FX.cases.length >= 10)
})
