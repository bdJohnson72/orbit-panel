// Since you left, the away card (Designer's since-1, picked 2026-12-19): the pure half (src/away.ts). Each build, the worker turns the
// snapshot into rows (agents, bots, a bot's workers, decide-now waits) and logs what changed against the build before; on the person's return
// the changes since they were last there are grouped by kind. The panel (test/away-panel.test.ts) draws them and adds the stuck line.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AWAY_MS, awayLines, changes, rowsOf } from '../src/away.ts'

const agent = (key: string, state: string, outcome: string | null = null, title = 'Task ' + key) => ({ key, state, outcome, title, task: null, agent: 'claude' })
const worker = (id: string, state: 'working' | 'finished', outcome?: 'failed') => ({ id, label: 'item ' + id, state, since: 1, kind: 'worker' as const, ...(outcome ? { outcome } : {}) })
function snap(o: { agents?: any[]; bots?: any[]; waits?: any[] } = {}) {
  return {
    sunAgent: null,
    inner: [],
    planets: [{ id: 'p', name: 'Shop', moons: [{ id: 'm', name: 'm', branch: null, agents: o.agents ?? [] }], live: true }],
    bots: o.bots ?? [],
    decide: { on: true, items: o.waits ?? [], readOnly: false }
  }
}
const bot = (id: string, name: string, state: string, workers: any[] = []) => ({ id, name, state, workers })
const wait = (key: string, botId: string, bot: string, title: string) => ({ key, botId, bot, title, number: 1, since: 1, questions: [], sent: {}, note: null })
const log = (a: any, b: any, at = 5) => changes(new Map(rowsOf(a).map((r) => [r.key, r])), rowsOf(b), at)

test('away is 15 minutes', () => assert.equal(AWAY_MS, 15 * 60 * 1000))

test('changes: a worker finished or failed, an agent turn that ended (failure is failed), a bot that went idle, a new wait', () => {
  const before = snap({ agents: [agent('a1', 'working'), agent('a2', 'working'), agent('a3', 'working')], bots: [bot('b1', 'Atlas', 'working', [worker('w1', 'working'), worker('w2', 'working')]), bot('b2', 'Scout', 'working')] })
  const after = snap({
    agents: [agent('a1', 'done', 'success'), agent('a2', 'done', 'failure'), agent('a3', 'blocked')],
    bots: [bot('b1', 'Atlas', 'working', [worker('w1', 'finished'), worker('w2', 'finished', 'failed')]), bot('b2', 'Scout', 'idle')],
    waits: [wait('k1', 'b1', 'Atlas', 'Pick a name')]
  })
  const got = log(before, after).map((e) => [e.kind, e.key, e.filter, e.label])
  assert.deepEqual(got, [
    ['finished', 'a1', 'a1', 'Task a1'],
    ['failed', 'a2', 'a2', 'Task a2'],
    ['waits', 'a3', 'a3', 'Task a3'],
    ['idle', 'bot:b2', 'bot:b2', 'Scout'],
    ['finished', 'w:w1', 'bot:b1', 'item w1'],
    ['failed', 'w:w2', 'bot:b1', 'item w2'],
    ['waits', 'd:k1', 'bot:b1', 'Atlas: Pick a name']
  ])
})

test('changes, controls: a first sighting and a state that did not change log nothing', () => {
  const s = snap({ agents: [agent('a1', 'working')], bots: [bot('b1', 'Atlas', 'working', [worker('w1', 'working')])] })
  assert.deepEqual(log(snap(), s), [])
  assert.deepEqual(log(s, s), [])
})

test('awayLines: one line per kind in order, each key once; a bot that needs you because of a new decide-now wait is one wait, not two', () => {
  const ev = (at: number, kind: string, key: string, filter = key, label = key) => ({ at, kind, key, filter, label }) as any
  const events = [
    ev(1, 'finished', 'old'), // before the person left: not theirs
    ev(10, 'idle', 'bot:b2'),
    ev(11, 'finished', 'w:1', 'bot:b1'),
    ev(12, 'finished', 'w:1', 'bot:b1'), // the same worker twice: once
    ev(13, 'waits', 'd:k1', 'bot:b1'),
    ev(14, 'waits', 'bot:b1', 'bot:b1'), // the bot's own needs-you, from that wait
    ev(15, 'failed', 'a2'),
    ev(16, 'finished', 'w:2', 'bot:b1')
  ]
  const lines = awayLines(events, 5)
  assert.deepEqual(lines.map((l) => [l.kind, l.n, l.keys, l.filters]), [
    ['finished', 2, ['w:1', 'w:2'], ['bot:b1']],
    ['failed', 1, ['a2'], ['a2']],
    ['waits', 1, ['d:k1'], ['bot:b1']],
    ['idle', 1, ['bot:b2'], ['bot:b2']]
  ])
})
