// A handed answer (2026-12-23): Orbit gave the person's choice to the bot, and only the bot can record it. Until the bot moves the item on,
// the answer is not "waiting on you"; when nobody took it, it is again. src/needs.ts decides both, from the press and the item's last
// activity alone; the worker, the panel and the AIOS read its answer. Two planted failures: a handed answer that still counts, and an
// answer nobody took that is never heard of again.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { handedOf, waitingOn, type Need } from '../src/needs.ts'

const MIN = 60_000
const AT = 1_800_000_000_000
const q = (prompt: string) => ({ prompt, options: ['Both lines', 'None, hold'], rec: null })
const wait = (o: Record<string, unknown> = {}) => ({ key: 'b1:u1:e1', botId: 'b1', bot: 'Atlas', number: 7, title: 'Garden cleanup', since: AT - 80 * MIN, chat: null, questions: [q('Which lines?')], ...o })
const sent = (at = AT) => ({ label: 'Both lines', at })
const late = (now: number, o = {}, s: any = { 0: sent() }) => handedOf(wait(o), s, now)?.late

test('handed only when every question is answered: one of two still waits on the person', () => {
  const two = { questions: [q('Which lines?'), q('When?')] }
  assert.equal(handedOf(wait(), {}, AT), null)
  assert.equal(handedOf(wait(two), { 0: sent() }, AT), null)
  assert.deepEqual(handedOf(wait(two), { 0: sent(), 1: sent(AT + MIN) }, AT + MIN), { at: AT + MIN, late: false })
  assert.equal(handedOf(wait({ questions: [] }), {}, AT), null) // nothing to answer in Orbit: it waits
})

test('late after 7 quiet minutes; activity on the item starts them again, but never past 15 minutes from the press', () => {
  assert.equal(late(AT + 7 * MIN - 1), false)
  assert.equal(late(AT + 7 * MIN), true)
  // the bot wrote on the item 5 minutes after the press
  assert.equal(late(AT + 11 * MIN, { since: AT + 5 * MIN }), false)
  assert.equal(late(AT + 12 * MIN, { since: AT + 5 * MIN }), true)
  // a bot that keeps writing ("I will not act on this") hides the row for 15 minutes at most
  assert.equal(late(AT + 15 * MIN - 1, { since: AT + 14 * MIN }), false)
  assert.equal(late(AT + 15 * MIN, { since: AT + 14 * MIN }), true)
})

const own = (reason: Need['reason'], since: number | null): Need => ({ id: 'bot:b1', kind: 'bot', label: 'Atlas', since, reason, workspaceId: null, botId: 'b1' })
const ids = (asks: Need[], handed: { at: number; late: boolean } | null) => waitingOn(asks, [{ ...wait(), handed }]).map((n) => n.id)

test('the list: a handed answer is not in it, a late one is', () => {
  assert.deepEqual(ids([], null), ['item:b1:u1:e1'])
  assert.deepEqual(ids([], { at: AT, late: false }), [])
  assert.deepEqual(ids([], { at: AT, late: true }), ['item:b1:u1:e1'])
})

test('its bot: the question it asked in its chat before the press goes with the item; a newer one, or a live need, counts by itself', () => {
  const h = { at: AT, late: false }
  assert.deepEqual(ids([own('asked', AT - MIN)], h), [])
  assert.deepEqual(ids([own('asked', null)], h), [])
  assert.deepEqual(ids([own('asked', AT + MIN)], h), ['bot:b1'])
  assert.deepEqual(ids([own('permission', null)], h), ['bot:b1'])
  assert.deepEqual(ids([own('asked', AT + MIN)], { at: AT, late: true }), ['item:b1:u1:e1']) // one row again
})
