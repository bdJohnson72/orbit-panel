// To-do beads (Designer's cards concept 2, picked 2026-12-19): an agent's own to-do list, read from Claude Code's task files
// (~/.claude/tasks/<sessionId>/<n>.json, shape read 2026-12-19 on Claude Code 2.1.350: { id, subject, description, status, blocks,
// blockedBy }, status pending | in_progress | completed). src/todos.ts turns one session's files into the list the panel draws.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { todoFromTasks, type TaskFile } from '../src/todos.ts'
import { claudeTasksAdapter } from '../src/sources.ts'

const MIN = 60_000
const T = 1_000_000_000
const task = (id: number, subject: string, status: string, mtimeMs = T): TaskFile => ({
  name: `${id}.json`,
  text: JSON.stringify({ id: String(id), subject, description: 'not read past here', status, blocks: [], blockedBy: [] }),
  mtimeMs
})

test('a list: done, now and to-go in id order (10 after 9), the current step and since when, no description kept', () => {
  const files = [task(10, 'Step ten', 'pending'), task(2, 'Step two', 'in_progress', T - 6 * MIN), task(1, 'Step one', 'completed', T - 9 * MIN), task(9, 'Step nine', 'pending')]
  const { list } = todoFromTasks(files, null, T)
  assert.deepEqual(list, {
    source: 'claude-tasks',
    items: [
      { id: '1', text: 'Step one', state: 'done', added: null },
      { id: '2', text: 'Step two', state: 'now', added: null },
      { id: '9', text: 'Step nine', state: 'todo', added: null },
      { id: '10', text: 'Step ten', state: 'todo', added: null }
    ],
    nowSince: T - 6 * MIN,
    finishedAt: null
  })
  assert.ok(!JSON.stringify(list).includes('not read past here'))
})

test('no files, only a lock, or nothing parseable: no list (null), never an empty one', () => {
  assert.equal(todoFromTasks([], null, T).list, null)
  assert.equal(todoFromTasks([{ name: '.lock', text: '', mtimeMs: T }], null, T).list, null)
  assert.equal(todoFromTasks([{ name: '1.json', text: '{not json', mtimeMs: T }], null, T).list, null)
  assert.equal(todoFromTasks([task(1, 'Gone', 'deleted')], null, T).list, null)
})

test('a grown list: steps created after work began are added (dashed) at the end, with when Orbit first saw them; done steps keep their places', () => {
  const first = todoFromTasks([task(1, 'A', 'completed'), task(2, 'B', 'in_progress'), task(3, 'C', 'pending')], null, T)
  const grown = todoFromTasks([task(1, 'A', 'completed'), task(2, 'B', 'in_progress'), task(3, 'C', 'pending'), task(4, 'D', 'pending'), task(5, 'E', 'pending')], first.memo, T + 10 * MIN)
  const items = grown.list!.items
  assert.deepEqual(items.map((x) => [x.id, x.state, x.added]), [['1', 'done', null], ['2', 'now', null], ['3', 'todo', null], ['4', 'todo', T + 10 * MIN], ['5', 'todo', T + 10 * MIN]])
  // later reads keep the first-seen time
  const again = todoFromTasks([task(1, 'A', 'completed'), task(2, 'B', 'completed'), task(3, 'C', 'in_progress'), task(4, 'D', 'pending'), task(5, 'E', 'pending')], grown.memo, T + 20 * MIN)
  assert.deepEqual(again.list!.items.map((x) => x.added), [null, null, null, T + 10 * MIN, T + 10 * MIN])
})

test('a list still being written (nothing started yet) is not "added" to: the base is fixed only once work begins', () => {
  const a = todoFromTasks([task(1, 'A', 'pending')], null, T)
  const b = todoFromTasks([task(1, 'A', 'in_progress'), task(2, 'B', 'pending'), task(3, 'C', 'pending')], a.memo, T + 10_000)
  assert.deepEqual(b.list!.items.map((x) => x.added), [null, null, null])
})

test('every step done: finished at the newest write, no current step', () => {
  const { list } = todoFromTasks([task(1, 'A', 'completed', T - 5 * MIN), task(2, 'B', 'completed', T - 2 * MIN)], null, T)
  assert.equal(list!.finishedAt, T - 2 * MIN)
  assert.equal(list!.nowSince, null)
})

test('long step text is cut to one line of 80 characters', () => {
  const { list } = todoFromTasks([task(1, 'x'.repeat(200) + '\n more', 'pending')], null, T)
  assert.equal(list!.items[0].text.length, 80)
  assert.ok(list!.items[0].text.endsWith('…'))
})

test('the Claude Code adapter reads <root>/<sessionId>/*.json and only the files that changed; a session with no folder has no list', async () => {
  const root = mkdtempSync(join(tmpdir(), 'orbit-tasks-'))
  try {
    const dir = join(root, 'sess-1')
    mkdirSync(dir)
    writeFileSync(join(dir, '.lock'), '')
    writeFileSync(join(dir, '1.json'), task(1, 'Read the story', 'completed').text!)
    writeFileSync(join(dir, '2.json'), task(2, 'Write the tests', 'in_progress').text!)
    const ad = claudeTasksAdapter([join(root, 'missing'), root])
    const who = (sessionId: string) => ({ sessionId, path: null, names: [] })
    const l1 = await ad.read(who('sess-1'), T)
    assert.deepEqual(l1!.items.map((x) => x.state), ['done', 'now'])
    assert.equal(await ad.read(who('sess-2'), T), null)
    assert.equal(await ad.read(who('../sess-1'), T), null, 'a session id is a name, never a path')
    writeFileSync(join(dir, '3.json'), task(3, 'Run them', 'pending').text!)
    utimesSync(join(dir, '3.json'), new Date(T / 1), new Date(T + 1000))
    const l2 = await ad.read(who('sess-1'), T + MIN)
    assert.deepEqual(l2!.items.map((x) => [x.id, x.added]), [['1', null], ['2', null], ['3', T + MIN]])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

// ---- Beads (bd 1.4.0, shapes read 2026-12-19 from a trial store: `bd list --json --flat --all --limit 0` rows carry id, title, status
// open | in_progress | blocked | deferred | closed, parent, assignee, created_at, started_at, closed_at, and dependencies as edges
// { issue_id, depends_on_id, type: parent-child | blocks }; `bd show --json` gives full objects with dependency_type instead).
import { todoFromBeads } from '../src/todos.ts'
const iso = (ms: number) => new Date(ms).toISOString()
const bead = (id: string, title: string, status: string, extra: Record<string, unknown> = {}) => ({
  id, title, description: 'kept at home', status, priority: 1, issue_type: 'task', created_at: iso(T - 30 * MIN), updated_at: iso(T - 5 * MIN), ...extra
})
const EPIC = bead('app-x', 'The epic', 'open', { issue_type: 'epic' })
const kid = (n: number, title: string, status: string, extra: Record<string, unknown> = {}) =>
  bead('app-x.' + n, title, status, { parent: 'app-x', dependencies: [{ issue_id: 'app-x.' + n, depends_on_id: 'app-x', type: 'parent-child' }], ...extra })
const WHO = ['worker-one']

test('beads: the epic the agent works (its in_progress bead claimed by it) gives its siblings in id order (.10 after .9), the epic itself left out', () => {
  const issues = [EPIC, kid(10, 'Ten', 'open'), kid(2, 'Two', 'in_progress', { assignee: 'worker-one', started_at: iso(T - 6 * MIN) }), kid(1, 'One', 'closed', { closed_at: iso(T - 7 * MIN) }), kid(9, 'Nine', 'open'), bead('app-y', 'Elsewhere', 'open')]
  const { list } = todoFromBeads(issues, WHO, null, T)
  assert.equal(list!.source, 'beads')
  assert.deepEqual(list!.items.map((x) => [x.id, x.text, x.state]), [['app-x.1', 'One', 'done'], ['app-x.2', 'Two', 'now'], ['app-x.9', 'Nine', 'todo'], ['app-x.10', 'Ten', 'todo']])
  assert.equal(list!.nowSince, T - 6 * MIN)
  assert.ok(!JSON.stringify(list).includes('kept at home'))
})

test('beads: an in_progress bead claimed by someone else is not this agent\'s list (bad control: ignoring the claim would draw it)', () => {
  const issues = [EPIC, kid(1, 'One', 'in_progress', { assignee: 'someone-else' }), kid(2, 'Two', 'open')]
  assert.equal(todoFromBeads(issues, WHO, null, T).list, null)
  assert.notEqual(todoFromBeads(issues, ['someone-else'], null, T).list, null)
})

test('beads: blocked steps say what they wait on ("blocked on <title>") while the blocker is not closed', () => {
  const issues = [EPIC, kid(1, 'One', 'in_progress', { assignee: 'worker-one' }), kid(2, 'Two', 'open', { dependencies: [{ issue_id: 'app-x.2', depends_on_id: 'app-x', type: 'parent-child' }, { issue_id: 'app-x.2', depends_on_id: 'app-x.1', type: 'blocks' }] }), kid(3, 'Three', 'open', { dependencies: [{ issue_id: 'app-x.3', depends_on_id: 'app-x.0', type: 'blocks' }] }), kid(0, 'Zero', 'closed')]
  const items = todoFromBeads(issues, WHO, null, T).list!.items
  assert.deepEqual(items.map((x) => [x.id, x.blockedOn ?? null]), [['app-x.0', null], ['app-x.1', null], ['app-x.2', ['One']], ['app-x.3', null]])
})

test('beads: a step created after work on the epic began is added (dashed), at its creation time', () => {
  const issues = [EPIC, kid(1, 'One', 'in_progress', { assignee: 'worker-one', started_at: iso(T - 20 * MIN), created_at: iso(T - 30 * MIN) }), kid(2, 'Two', 'open', { created_at: iso(T - 30 * MIN) }), kid(3, 'Late', 'open', { created_at: iso(T - 4 * MIN) })]
  assert.deepEqual(todoFromBeads(issues, WHO, null, T).list!.items.map((x) => x.added), [null, null, T - 4 * MIN])
})

test('beads: once every sibling is closed the same epic stays the list, finished at the last close (the small win)', () => {
  const working = [EPIC, kid(1, 'One', 'closed', { closed_at: iso(T - 9 * MIN) }), kid(2, 'Two', 'in_progress', { assignee: 'worker-one' })]
  const first = todoFromBeads(working, WHO, null, T)
  const done = [EPIC, kid(1, 'One', 'closed', { closed_at: iso(T - 9 * MIN) }), kid(2, 'Two', 'closed', { assignee: 'worker-one', closed_at: iso(T - MIN) })]
  const after = todoFromBeads(done, WHO, first.memo, T)
  assert.equal(after.list!.finishedAt, T - MIN)
  assert.equal(todoFromBeads(done, WHO, null, T).list, null, 'with no memory of the epic, nothing in progress is no list')
})

test('beads: an in_progress bead with no parent falls back to every open bead claimed by that agent', () => {
  const issues = [bead('app-a', 'Solo one', 'in_progress', { assignee: 'worker-one' }), bead('app-b', 'Solo two', 'open', { assignee: 'worker-one' }), bead('app-c', 'Not mine', 'open', { assignee: 'other' }), bead('app-d', 'Shut', 'closed', { assignee: 'worker-one' })]
  assert.deepEqual(todoFromBeads(issues, WHO, null, T).list!.items.map((x) => [x.id, x.state]), [['app-a', 'now'], ['app-b', 'todo']])
})

test('beads: output that is not a list of issues is no list', () => {
  for (const bad of [null, {}, 'x', [{ nope: 1 }]]) assert.equal(todoFromBeads(bad, WHO, null, T).list, null)
})

import { beadsAdapter, beadsStoreOf } from '../src/sources.ts'
test('beads adapter: a worktree finds the store in its main checkout; bd runs there once per store per poll, read-only; no store or no bd runs nothing', async () => {
  const root = mkdtempSync(join(tmpdir(), 'orbit-beads-'))
  try {
    const main = join(root, 'main')
    const tree = join(root, 'trees', 'one')
    const bare = join(root, 'plain')
    mkdirSync(join(main, '.beads'), { recursive: true })
    mkdirSync(join(main, '.git', 'worktrees', 'one'), { recursive: true })
    writeFileSync(join(main, '.git', 'worktrees', 'one', 'commondir'), '../..\n')
    mkdirSync(tree, { recursive: true })
    writeFileSync(join(tree, '.git'), `gitdir: ${join(main, '.git', 'worktrees', 'one')}\n`)
    mkdirSync(bare)
    assert.equal(await beadsStoreOf(tree, {}), join(main, '.beads'))
    assert.equal(await beadsStoreOf(main, {}), join(main, '.beads'))
    assert.equal(await beadsStoreOf(bare, {}), null)
    assert.equal(await beadsStoreOf(bare, { BEADS_DIR: join(main, '.beads') }), join(main, '.beads'))
    const calls: string[][] = []
    const out = JSON.stringify([EPIC, kid(1, 'One', 'closed'), kid(2, 'Two', 'in_progress', { assignee: 'one' })])
    const ad = beadsAdapter({ bin: '/bin/bd', env: {}, exec: async (_f, a) => (calls.push(a), { code: 0, stdout: out }) })
    const l = await ad.read({ sessionId: 's-1', path: tree, names: ['one'] }, T)
    assert.deepEqual(l!.items.map((x) => x.state), ['done', 'now'])
    assert.equal(await ad.read({ sessionId: 's-2', path: main, names: ['main'] }, T), null, 'same store, not claimed by it')
    assert.deepEqual(calls, [['-C', tree, 'list', '--json', '--flat', '--all', '--limit', '0', '--readonly']], 'one bd run for the store')
    assert.equal(await ad.read({ sessionId: 's-3', path: bare, names: ['one'] }, T), null)
    const none = beadsAdapter({ bin: null, env: {}, exec: async () => assert.fail('no bd: nothing runs') })
    assert.equal(await none.read({ sessionId: 's-1', path: tree, names: ['one'] }, T), null)
    assert.equal(calls.length, 1)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
