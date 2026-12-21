// Subagents inside a session: the pure rules (src/subagents.ts) and the real folder read (src/sources.ts readSubagents) on a staged
// copy of a session folder laid out the way Claude Code writes it (read from real sessions 2026-12-14).
import assert from 'node:assert/strict'
import { after, test } from 'node:test'

import { readSubagents } from '../src/sources.ts'
import { FINISHED_SHOW_MS, STALE_MS, WORKER_MAX_MS, liveDispatches, subsFromFiles, workersFromItems } from '../src/subagents.ts'
import { stageSubagents } from './helpers/subagent-fixture.ts'

const NOW = Date.now()
const staged = stageSubagents(NOW)
after(() => staged.cleanup())

const meta = (o: Record<string, unknown>) => JSON.stringify({ agentType: 'general-purpose', description: 'job', requestShape: 'background', ...o })

test('the fixture session: 2 running and 1 just finished are drawn, with their descriptions; the crashed one and the old one are not', async () => {
  const subs = await readSubagents(staged.transcript, NOW)
  assert.deepEqual(
    subs.map((s) => [s.id, s.label, s.state, s.kind]),
    [
      ['a01', 'ABC-12 council: ux-expert', 'working', 'subagent'],
      ['a02', 'ABC-12 council: apex-expert', 'working', 'subagent'],
      ['a03', 'ABC-12 adversarial challenge', 'finished', 'subagent']
    ]
  )
})

test('a finished meta is never working, however fresh its transcript (bad control: the same meta without `finished` is working)', () => {
  const f = { id: 'x', metaMtimeMs: NOW - 1000, jsonlMtimeMs: NOW - 1000, jsonlBirthMs: NOW - 60_000 }
  assert.equal(subsFromFiles([{ ...f, meta: meta({ finished: true }) }], NOW)[0]?.state, 'finished')
  assert.equal(subsFromFiles([{ ...f, meta: meta({}) }], NOW)[0]?.state, 'working')
})

test('a finished one goes away after FINISHED_SHOW_MS; an unfinished one goes away once silent for STALE_MS', () => {
  const done = { id: 'd', meta: meta({ finished: true }), metaMtimeMs: NOW - FINISHED_SHOW_MS - 1, jsonlMtimeMs: NOW - FINISHED_SHOW_MS - 1, jsonlBirthMs: 0 }
  assert.deepEqual(subsFromFiles([done], NOW), [])
  const quiet = { id: 'q', meta: meta({}), metaMtimeMs: NOW - STALE_MS - 1, jsonlMtimeMs: NOW - STALE_MS - 1, jsonlBirthMs: 0 }
  assert.deepEqual(subsFromFiles([quiet], NOW), [])
  // control: a long silent tool call inside the window is still working
  assert.equal(subsFromFiles([{ ...quiet, jsonlMtimeMs: NOW - STALE_MS + 60_000 }], NOW)[0]?.state, 'working')
})

test('a session with no subagents folder has none, and a missing or bad meta still draws a running one as "subagent"', async () => {
  assert.deepEqual(await readSubagents(staged.transcript.replace('sess-desk', 'sess-none'), NOW), [])
  const [s] = subsFromFiles([{ id: 'b', meta: '{not json', metaMtimeMs: NOW, jsonlMtimeMs: NOW, jsonlBirthMs: NOW - 5000 }], NOW)
  assert.deepEqual([s?.label, s?.state, s?.since], ['subagent', 'working', NOW - 5000])
})

// `orca bot item list --bot <name> --json`, shaped like a real reply (2026-12-14), with synthetic text.
const items = (links: Array<Record<string, unknown>>) => JSON.stringify({ id: 'x', ok: true, result: { botId: 'b1', botName: 'Desk', items: [{ number: 7, status: 'in_progress', title: 'weekly report', links }], counts: {} } })
const dispatch = (ref: string, title: string, startedAt: number, settledAt: number | null, state: string) => ({ kind: 'dispatch', ref, latest: null, title, state, agent: 'claude', host: null, startedAt, settledAt, report: { subject: 'private', body: 'private report text' } })

test('bot workers: an unsettled link the worker list calls live is working, one settled just now is finished, an older one and other links are not drawn', () => {
  const out = workersFromItems(
    items([
      dispatch('ctx_a', 'dry run of the weekly report', NOW - 600_000, null, 'running'),
      dispatch('ctx_b', 'apply the approved writes', NOW - 300_000, NOW - 10_000, 'completed'),
      dispatch('ctx_c', 'last week', NOW - 9e6, NOW - 8e6, 'completed'),
      { kind: 'automation', ref: 'auto_1' },
      { kind: 'pr', ref: 'pr:1', startedAt: NOW }
    ]),
    NOW,
    new Set(['ctx_a'])
  )
  assert.deepEqual(out.map((w) => [w.id, w.label, w.state, w.kind]), [['ctx_a', 'dry run of the weekly report', 'working', 'worker'], ['ctx_b', 'apply the approved writes', 'finished', 'worker']])
  assert.ok(!JSON.stringify(out).includes('private'), 'a report never leaves the parser')
})

test('bot workers: CLI output that is not the expected JSON is none', () => {
  for (const bad of ['', 'nope', '{"ok":false}', '{"ok":true,"result":{"items":{}}}']) assert.deepEqual(workersFromItems(bad, NOW, null), [])
})

// A real case, 2026-12-14: one dry run's dispatch link settled 10 days after it started (started 1796052943000, settled 1796927657298),
// far longer than its worker can have run. Unsettled alone must not mean working.
const deadForDays = items([dispatch('ctx_dead', 'merge dry run (prod, no writes)', NOW - 3 * 24 * 3600_000, null, 'dispatched')])

test('a dead worker whose link never settled is not working: the worker list does not call it live (bad control: unsettled alone would draw it)', () => {
  assert.deepEqual(workersFromItems(deadForDays, NOW, new Set(['ctx_other'])), [])
  assert.deepEqual(workersFromItems(deadForDays, NOW, new Set(['ctx_dead'])).map((w) => w.state), ['working']) // control: listed live, it works
})

test('with no worker list, an unsettled link counts for WORKER_MAX_MS after it started, then not', () => {
  assert.deepEqual(workersFromItems(deadForDays, NOW, null), [])
  const fresh = items([dispatch('ctx_new', 'apply', NOW - WORKER_MAX_MS + 60_000, null, 'dispatched')])
  assert.deepEqual(workersFromItems(fresh, NOW, null).map((w) => w.state), ['working'])
})

test('liveDispatches: the live rows of `orca orchestration worker-list --json` (shape read 2026-12-14); anything else is unknown', () => {
  const out = JSON.stringify({ ok: true, result: { workers: [
    { dispatchId: 'ctx_a', taskId: 't1', state: 'ready', liveness: 'live', terminalState: 'active' },
    { dispatchId: 'ctx_b', taskId: 't2', state: 'succeeded', liveness: 'exited', terminalState: 'released' }
  ] } })
  assert.deepEqual([...(liveDispatches(out) ?? [])], ['ctx_a'])
  for (const bad of ['', '{"ok":false,"error":{"code":"run_required"}}', '{"ok":true,"result":{}}']) assert.equal(liveDispatches(bad), null)
})

import { liveWorkers } from '../src/subagents.ts'
test('liveWorkers: each live worker\'s workspace, verbatim (spaces kept); the Map answers has() for workersFromItems like the Set', () => {
  const out = JSON.stringify({ ok: true, result: { workers: [
    { dispatchId: 'ctx_1', liveness: 'live', workspace: 'r1::/dev/My  Folder/x' },
    { dispatchId: 'ctx_2', liveness: 'exited', workspace: 'r1::/dev/y' },
    { dispatchId: 'ctx_3', liveness: 'live' }
  ] } })
  const m = liveWorkers(out)!
  assert.deepEqual([...m], [['ctx_1', 'r1::/dev/My  Folder/x'], ['ctx_3', '']])
  assert.equal(liveWorkers('nope'), null)
  const items = JSON.stringify({ ok: true, result: { items: [{ links: [
    { kind: 'dispatch', ref: 'ctx_1', title: 'one', startedAt: 1000, settledAt: null },
    { kind: 'dispatch', ref: 'ctx_9', title: 'ended', startedAt: 1000, settledAt: 5000 }
  ] }] } })
  const subs = workersFromItems(items, 6000, m, new Map([['ctx_9', 'r1::/dev/z']]))
  assert.deepEqual(subs.map((x) => [x.id, x.state, x.workspace]), [['ctx_1', 'working', 'r1::/dev/My  Folder/x'], ['ctx_9', 'finished', 'r1::/dev/z']])
  // control: with no homes, the worker that has ended has no workspace (so it can not be placed)
  assert.equal(workersFromItems(items, 6000, m).find((x) => x.id === 'ctx_9')?.workspace, undefined)
})

test('a worker link that settled as failed carries outcome failed, for the away card (control: completed carries none)', () => {
  const items = JSON.stringify({ ok: true, result: { items: [{ links: [
    { kind: 'dispatch', ref: 'ok', title: 'a', startedAt: NOW - 60_000, settledAt: NOW - 1_000, state: 'completed' },
    { kind: 'dispatch', ref: 'bad', title: 'b', startedAt: NOW - 60_000, settledAt: NOW - 1_000, state: 'failed' }
  ] }] } })
  assert.deepEqual(workersFromItems(items, NOW, null).map((w) => [w.id, w.outcome ?? null]), [['bad', 'failed'], ['ok', null]])
})
