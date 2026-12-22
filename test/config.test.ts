import assert from 'node:assert/strict'
import { test } from 'node:test'

import { mergeConfig } from '../src/config.ts'

test('an empty input changes nothing, and junk input is ignored', () => {
  assert.deepEqual(mergeConfig({ bots: true, center: 'Captain' }, {}), { bots: true, center: 'Captain' })
  assert.deepEqual(mergeConfig({ bots: true }, null), { bots: true })
  assert.deepEqual(mergeConfig({ bots: true }, 'x'), { bots: true })
})

test('center: a value is stored trimmed; "none", an empty string or a project with no ref clears the key (none is the default)', () => {
  assert.deepEqual(mergeConfig({}, { center: 'project:abc' }), { center: 'project:abc' })
  assert.deepEqual(mergeConfig({}, { center: ' Captain ' }), { center: 'Captain' })
  assert.deepEqual(mergeConfig({}, { center: 'Captain@Hub' }), { center: 'Captain@Hub' })
  assert.deepEqual(mergeConfig({ center: 'Captain' }, { center: 'none' }), {})
  assert.deepEqual(mergeConfig({ center: 'Captain' }, { center: ' None ' }), {})
  assert.deepEqual(mergeConfig({ center: 'Captain' }, { center: '' }), {})
  assert.deepEqual(mergeConfig({ center: 'Captain' }, { center: 'project:' }), {})
})

test('dev settings: text is trimmed, an empty value clears the key', () => {
  assert.deepEqual(mergeConfig({}, { centerLabel: ' Mission control ', previewAgents: 3 }), { centerLabel: 'Mission control', previewAgents: 3 })
  assert.deepEqual(mergeConfig({ centerLabel: 'x', previewAgents: 3 }, { centerLabel: ' ', previewAgents: 0 }), {})
})

// The needs-you adapter left Orbit for its own local plugin (2026-12-19). Its keys are not taken, and an old stored set is dropped on the
// next write. Control: the same write keeps a key Orbit still has.
test('the needs-you adapter is gone: its keys are not taken, and old stored ones are dropped on the next write', () => {
  const gone = { tray: true, queuePath: '/x/q.md', answerTitle: 'Lead', answerTerminalId: 't1', testTerminalId: 't2', submit: true }
  assert.deepEqual(mergeConfig({}, gone), {})
  assert.deepEqual(mergeConfig({ ...gone, bots: true } as never, { tilt: 10 }), { bots: true, tilt: 10 })
})

test('sunRoots: a bare prefix gets the label "Experiment"; { prefix, label } keeps its label; junk is dropped; an empty list clears the key', () => {
  assert.deepEqual(mergeConfig({}, { sunRoots: ['/a-', 7, '', { prefix: '/b/', label: 'Lab' }, { prefix: '/c-' }, { label: 'x' }] }), {
    sunRoots: [
      { prefix: '/a-', label: 'Experiment' },
      { prefix: '/b/', label: 'Lab' },
      { prefix: '/c-', label: 'Experiment' }
    ]
  })
  assert.deepEqual(mergeConfig({ sunRoots: [{ prefix: '/a-', label: 'Lab' }] }, { sunRoots: [] }), {})
})

test('a key the input does not name keeps its value', () => {
  assert.deepEqual(mergeConfig({ center: 'Captain', bots: true }, { tilt: 10 }), { center: 'Captain', bots: true, tilt: 10 })
})

test('hiddenProjects: the list is replaced as sent, de-duplicated, and keeps only ids', () => {
  assert.deepEqual(mergeConfig({}, { hiddenProjects: ['a', 'b', 'a', '', 7] }), { hiddenProjects: ['a', 'b', '7'] })
  assert.deepEqual(mergeConfig({ hiddenProjects: ['a'] }, { hiddenProjects: [] }), {}) // none unchecked = no key = every project shown
  assert.deepEqual(mergeConfig({ hiddenProjects: ['a'] }, { hiddenProjects: 'a' }), {}) // not a list: cleared, never a half value
})

test('projectShown toggles one project without touching the others (two quick clicks cannot overwrite each other)', () => {
  assert.deepEqual(mergeConfig({}, { projectShown: { id: 'a', shown: false } }), { hiddenProjects: ['a'] })
  assert.deepEqual(mergeConfig({ hiddenProjects: ['a'] }, { projectShown: { id: 'b', shown: false } }), { hiddenProjects: ['a', 'b'] })
  assert.deepEqual(mergeConfig({ hiddenProjects: ['a', 'b'] }, { projectShown: { id: 'a', shown: true } }), { hiddenProjects: ['b'] })
  assert.deepEqual(mergeConfig({ hiddenProjects: ['a'] }, { projectShown: { id: 'a', shown: false } }), { hiddenProjects: ['a'] }) // idempotent
  assert.deepEqual(mergeConfig({ hiddenProjects: ['a'] }, { projectShown: { id: 'a', shown: true } }), {}) // last one back: the key goes
  assert.deepEqual(mergeConfig({}, { projectShown: { id: '', shown: false } }), {})
  assert.deepEqual(mergeConfig({}, { projectShown: 'a' }), {})
})

test('bots: on is the default; only false is stored, and true clears the key; a stored true still means on (control: bots and scenery do not touch each other)', () => {
  assert.deepEqual(mergeConfig({}, { bots: false }), { bots: false }) // bad control: the old off-by-default merge drops this to {}
  assert.deepEqual(mergeConfig({ bots: false }, { bots: true }), {})
  assert.deepEqual(mergeConfig({}, { bots: true }), {})
  assert.deepEqual(mergeConfig({ bots: true }, { tilt: 10 }), { bots: true, tilt: 10 }) // a stored true is kept as is: it already means on
  assert.deepEqual(mergeConfig({ bots: true }, { bots: false }), { bots: false })
  assert.deepEqual(mergeConfig({ bots: false }, { bots: 'no' }), { bots: false }) // not a boolean: ignored
  assert.deepEqual(mergeConfig({}, { bots: 'no' }), {}) // not a boolean: bots stay on (the default)
  assert.deepEqual(mergeConfig({ scenery: false }, { bots: false }), { scenery: false, bots: false })
  assert.deepEqual(mergeConfig({ scenery: false, bots: false }, { scenery: true }), { bots: false })
})

test('view angle (tilt): absent is 0 (top-down); held to 0..65 and rounded to a whole degree; 0 clears the key', () => {
  assert.deepEqual(mergeConfig({}, {}), {})
  assert.deepEqual(mergeConfig({}, { tilt: 35 }), { tilt: 35 })
  assert.deepEqual(mergeConfig({}, { tilt: '55' }), { tilt: 55 }) // a numeric string, as a form sends it
  assert.deepEqual(mergeConfig({}, { tilt: 34.6 }), { tilt: 35 })
  assert.deepEqual(mergeConfig({}, { tilt: 90 }), { tilt: 65 })
  assert.deepEqual(mergeConfig({}, { tilt: 65.4 }), { tilt: 65 })
  assert.deepEqual(mergeConfig({ tilt: 30 }, { tilt: -10 }), {})
  assert.deepEqual(mergeConfig({ tilt: 30 }, { tilt: 0 }), {})
  assert.deepEqual(mergeConfig({ tilt: 30 }, { center: 'none' }), { tilt: 30 }) // not named: kept
})

test('view angle: a bad value (not a number) clears it back to top-down, like other bad values', () => {
  for (const bad of ['abc', '', ' ', NaN, Infinity, null, {}, [], true]) assert.deepEqual(mergeConfig({ tilt: 30 }, { tilt: bad }), {}, String(bad))
  assert.deepEqual(mergeConfig({ tilt: 30 }, { tilt: '40' }), { tilt: 40 }) // control: a good value in the same shape is kept
})

test('extra scenery: absent is on; only false is stored; true clears it; a non-boolean leaves it as it was', () => {
  assert.deepEqual(mergeConfig({}, { scenery: false }), { scenery: false })
  assert.deepEqual(mergeConfig({ scenery: false }, { scenery: true }), {})
  assert.deepEqual(mergeConfig({}, { scenery: true }), {})
  for (const bad of ['no', 0, null, 'false']) {
    assert.deepEqual(mergeConfig({ scenery: false }, { scenery: bad }), { scenery: false }, String(bad))
    assert.deepEqual(mergeConfig({}, { scenery: bad }), {}, String(bad))
  }
})

test('dusk: absent is on; only false is stored; true clears it; a non-boolean leaves it as it was (control: scenery untouched)', () => {
  assert.deepEqual(mergeConfig({}, { dusk: false }), { dusk: false })
  assert.deepEqual(mergeConfig({ dusk: false, scenery: false }, { dusk: true }), { scenery: false })
  for (const bad of ['no', 0, null]) assert.deepEqual(mergeConfig({ dusk: false }, { dusk: bad }), { dusk: false }, String(bad))
})

test('previewBots keeps only working or needs-you by bot name, and an empty value clears it (control: a bad state is dropped)', () => {
  assert.deepEqual(mergeConfig({}, { previewBots: { 'Scout One': 'needs-you', Beacon: 'working', Other: 'asleep' } }).previewBots, { 'Scout One': 'needs-you', Beacon: 'working' })
  assert.equal(mergeConfig({ previewBots: { A: 'working' } }, { previewBots: {} }).previewBots, undefined)
  assert.equal(mergeConfig({}, { previewBots: ['working'] }).previewBots, undefined)
})

test('previewSubagents (dev) keeps n (1-6) and a bot name; a number alone means the first bot; 0 or empty clears it', () => {
  assert.deepEqual(mergeConfig({}, { previewSubagents: { n: 2, bot: 'Desk' } }), { previewSubagents: { n: 2, bot: 'Desk' } })
  assert.deepEqual(mergeConfig({}, { previewSubagents: 9 }), { previewSubagents: { n: 6, bot: '' } })
  assert.deepEqual(mergeConfig({ previewSubagents: { n: 2, bot: 'Desk' } }, { previewSubagents: 0 }), {})
  assert.deepEqual(mergeConfig({ previewSubagents: { n: 2, bot: 'Desk' } }, { previewSubagents: '' }), {})
})

test('previewBots also takes { state, workers, project } (workers held to 0-4; idle allowed there); a bad state is dropped', () => {
  assert.deepEqual(mergeConfig({}, { previewBots: { A: { state: 'working', workers: 9, project: ' Hub ' }, B: { state: 'idle', workers: 1 }, C: { state: 'asleep', workers: 2 }, D: 'working' } }).previewBots, {
    A: { state: 'working', workers: 4, project: 'Hub' },
    B: { state: 'idle', workers: 1, project: '' },
    D: 'working'
  })
})

test('decideSend is gone (2026-12-19: every bot gets the choice): a new value is not taken and an old stored one is dropped on the next write', () => {
  assert.deepEqual(mergeConfig({}, { decideSend: { id: 'bot-a', on: true } }), {})
  assert.deepEqual(mergeConfig({}, { decideSend: ['bot-a'] }), {})
  assert.deepEqual(mergeConfig({ decideSend: ['bot-a'], bots: true } as never, { tilt: 10 }), { bots: true, tilt: 10 })
})

test('beadsStores: pairs of repo folder and Beads folder, trimmed; a half pair is dropped, the last pair for a repo wins, an empty list clears the key', () => {
  const pair = { repo: '~/work/lantern', beads: '~/stores/lantern/.beads' }
  assert.deepEqual(mergeConfig({}, { beadsStores: [{ repo: ' ~/work/lantern/ ', beads: ' ~/stores/lantern/.beads ' }] }).beadsStores, [pair])
  assert.deepEqual(mergeConfig({}, { beadsStores: [{ repo: '~/work/lantern', beads: '~/old' }, pair, { repo: '~/x' }, { beads: '~/y' }, null, 'z', { repo: 3, beads: 4 }] }).beadsStores, [pair])
  assert.deepEqual(mergeConfig({ beadsStores: [pair] }, { tilt: 10 }).beadsStores, [pair], 'a call that does not name it keeps it')
  for (const none of [[], null, '']) assert.ok(!('beadsStores' in mergeConfig({ beadsStores: [pair] }, { beadsStores: none })))
})

test('beads: only off is stored; on is the default', () => {
  assert.deepEqual(mergeConfig({}, { beads: false }), { beads: false })
  assert.deepEqual(mergeConfig({ beads: false }, { beads: true }), {})
  assert.deepEqual(mergeConfig({ beads: false }, { beads: 'x' }), { beads: false })
})
