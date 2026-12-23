// The decide-now drawer's pure half (src/decide.ts): which items wait on the person, the read-again check before a send, the message,
// the status bar text and the notification batching. Fixtures are invented (test/fixtures/decide.ts).
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { checkFresh, choiceMessage, notifyStep, sendArgs, statusText, waitsFromItems } from '../src/decide.ts'
import type { NotifyState } from '../src/decide.ts'
import { T0, atlasItem, listOut, plannedItem, sageItem, showOut } from './fixtures/decide.ts'

test('waits: only needs_you items, each question with its option labels and the recommended one; oldest first across bots', () => {
  const a = waitsFromItems(listOut('bot-atlas', 'Atlas', [atlasItem()]), { id: 'bot-atlas', name: 'Atlas' })
  const s = waitsFromItems(listOut('bot-sage', 'Sage', [sageItem(), plannedItem()]), { id: 'bot-sage', name: 'Sage' })
  assert.equal(s.length, 1) // the in_progress item does not wait on anyone
  assert.deepEqual(a[0], {
    key: 'bot-atlas:u-atlas-7:e40',
    botId: 'bot-atlas',
    bot: 'Atlas',
    number: 7,
    title: 'Garden guide pages',
    since: T0 - 2 * 86_400_000,
    chat: 'chat-atlas',
    questions: [
      { prompt: 'How should the steps be marked?', options: ['Number 1 to n', 'No numbers', 'Phase numbers'], rec: 0 },
      { prompt: 'Copy the tabs to the other pages now?', options: ['Copy now', 'After the review'], rec: 1 }
    ]
  })
  assert.deepEqual(s[0].questions, [{ prompt: 'Ship behind a flag, or straight to review?', options: ['Behind a flag', 'Straight to review'], rec: 0 }])
})

test('waits: output that is not the expected JSON is no waits, never a throw', () => {
  for (const bad of ['', 'garbage', '{"ok":false}', JSON.stringify({ result: { items: [{ status: 'needs_you' }] } })]) assert.deepEqual(waitsFromItems(bad, { id: 'b', name: 'B' }), [])
})

test('read again: the same item, still waiting, same question event, same label at that place is fresh', () => {
  const w = waitsFromItems(listOut('bot-sage', 'Sage', [sageItem()]), { id: 'bot-sage', name: 'Sage' })[0]
  const r = checkFresh(showOut(sageItem()), w, 0, 'Behind a flag')
  assert.deepEqual(r, { ok: true, title: 'Lantern settings page', prompt: 'Ship behind a flag, or straight to review?' })
})

test('read again: anything changed is not fresh, with a reason (control above: unchanged is fresh)', () => {
  const w = waitsFromItems(listOut('bot-sage', 'Sage', [sageItem()]), { id: 'bot-sage', name: 'Sage' })[0]
  const cases: Array<[string, string]> = [
    ['no longer waits', showOut(sageItem({ status: 'in_progress' }))],
    ['asks something new', showOut(sageItem({ question: { ...sageItem().question, eventId: 'e13' } }))],
    ['another item', showOut(sageItem({ uid: 'u-other' }))],
    ['label moved', showOut(sageItem({ question: { eventId: 'e12', decisions: [{ question: 'Ship behind a flag, or straight to review?', replies: [{ label: 'Straight to review' }, { label: 'Behind a flag' }] }] } }))],
    ['unreadable', 'garbage']
  ]
  for (const [label, out] of cases) {
    const r = checkFresh(out, w, 0, 'Behind a flag')
    assert.equal(r.ok, false, label)
    assert.match((r as { why: string }).why, /nothing was sent/i, label)
  }
})

test('the message: item, question, the exact option label and the time; the command has no shell text and no body on it', () => {
  const m = choiceMessage({ number: 3, title: 'Lantern settings page', prompt: 'Ship behind a flag, or straight to review?', label: 'Behind a flag', at: T0 })
  assert.equal(m.subject, 'Orbit · choice · item 3')
  assert.match(m.body, /Item: 3 · Lantern settings page/)
  assert.match(m.body, /Question: Ship behind a flag, or straight to review\?/)
  assert.match(m.body, /Choice: «Behind a flag»/)
  assert.match(m.body, new RegExp('Time: ' + new Date(T0).toISOString().slice(0, 10)))
  assert.deepEqual(sendArgs('bot-sage', 3, m.subject), ['orchestration', 'send', '--from', 'orbit', '--to', 'bot:bot-sage', '--item', '3', '--type', 'handoff', '--subject', 'Orbit · choice · item 3', '--body-file', '-'])
})

test('the mail tells a careful bot the truth: Orca has not recorded this, a reply is lost, and what to do when it will not act', () => {
  const { body } = choiceMessage({ number: 3, title: 'T', prompt: 'P?', label: 'L', at: T0 })
  assert.match(body, /one click in Orbit/)
  assert.match(body, /Orca has not recorded it/)
  assert.match(body, /If you act on it, record it on item 3 as your owner's answer/)
  assert.match(body, /If you will not act on it, leave item 3 at Needs you with its question/)
  assert.match(body, /A reply to this mail does not reach Orbit/)
})

test('status bar text', () => {
  assert.equal(statusText(0), 'Orbit')
  assert.equal(statusText(2), 'Orbit · 2 waiting')
})

const w = (key: string, bot = 'Atlas') => ({ key, bot, title: 'T ' + key, questions: [{ prompt: 'Q ' + key + '?', options: [], rec: null }] })

test('notifications: the first look only notes what waits; waits within a minute of the first new one are one notification; none repeats', () => {
  let st: NotifyState = { told: null, pending: null }
  let r = notifyStep(st, [w('a')], T0)
  assert.equal(r.fire, null) // first look: already there, not news
  st = r.state
  r = notifyStep(st, [w('a'), w('b')], T0 + 1000)
  assert.equal(r.fire, null) // held, in case more come within the minute
  r = notifyStep(r.state, [w('a'), w('b'), w('c', 'Sage')], T0 + 40_000)
  assert.equal(r.fire, null)
  r = notifyStep(r.state, [w('a'), w('b'), w('c', 'Sage')], T0 + 61_000)
  assert.deepEqual(r.fire, { title: 'Orbit: 2 new things wait on you', body: 'Atlas: Q b?\nSage: Q c?' })
  r = notifyStep(r.state, [w('a'), w('b'), w('c', 'Sage')], T0 + 200_000)
  assert.equal(r.fire, null) // never repeated
  // gone and back: still told, never again
  r = notifyStep(r.state, [w('a')], T0 + 300_000)
  r = notifyStep(r.state, [w('a'), w('b')], T0 + 400_000)
  r = notifyStep(r.state, [w('a'), w('b')], T0 + 500_000)
  assert.equal(r.fire, null)
})

test('notifications: one new wait alone fires a minute later, and one that is gone before then is not told (control: it fires when it stays)', () => {
  const st: NotifyState = { told: [], pending: null }
  let r = notifyStep(st, [w('x')], T0)
  r = notifyStep(r.state, [], T0 + 30_000)
  r = notifyStep(r.state, [], T0 + 61_000)
  assert.equal(r.fire, null)
  r = notifyStep(st, [w('x')], T0)
  r = notifyStep(r.state, [w('x')], T0 + 61_000)
  assert.deepEqual(r.fire, { title: 'Orbit: something new waits on you', body: 'Atlas: Q x?' })
})
