import assert from 'node:assert/strict'
import { test } from 'node:test'

import { mergeConfig } from '../src/config.ts'

test('an empty input changes nothing, and junk input is ignored', () => {
  assert.deepEqual(mergeConfig({ bots: true, center: 'Lead' }, {}), { bots: true, center: 'Lead' })
  assert.deepEqual(mergeConfig({ bots: true }, null), { bots: true })
  assert.deepEqual(mergeConfig({ bots: true }, 'x'), { bots: true })
})

test('center: a value is stored trimmed; "none", an empty string or a project with no ref clears the key (none is the default)', () => {
  assert.deepEqual(mergeConfig({}, { center: 'project:abc' }), { center: 'project:abc' })
  assert.deepEqual(mergeConfig({}, { center: ' Lead ' }), { center: 'Lead' })
  assert.deepEqual(mergeConfig({}, { center: 'Lead@Hub' }), { center: 'Lead@Hub' })
  assert.deepEqual(mergeConfig({ center: 'Lead' }, { center: 'none' }), {})
  assert.deepEqual(mergeConfig({ center: 'Lead' }, { center: ' None ' }), {})
  assert.deepEqual(mergeConfig({ center: 'Lead' }, { center: '' }), {})
  assert.deepEqual(mergeConfig({ center: 'Lead' }, { center: 'project:' }), {})
})

test('the label and the dev settings: text is trimmed, an empty value clears the key', () => {
  assert.deepEqual(mergeConfig({}, { centerLabel: ' Main desk ', previewAgents: 3 }), { centerLabel: 'Main desk', previewAgents: 3 })
  assert.deepEqual(mergeConfig({ centerLabel: 'Main desk', previewAgents: 3 }, { centerLabel: ' ', previewAgents: 0 }), {})
})

test('the old tray keys are not settings any more: an input naming them stores nothing (control: a key stored before is left as it was)', () => {
  assert.deepEqual(mergeConfig({}, { tray: true, queuePath: '/x/q.md', answerTitle: 'Lead', answerTerminalId: 't1', testTerminalId: 't2', submit: true }), {})
  assert.deepEqual(mergeConfig({ tray: true, answerTitle: 'Lead' } as never, { bots: true }), { tray: true, answerTitle: 'Lead', bots: true })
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
  assert.deepEqual(mergeConfig({ center: 'Lead', bots: true }, { bots: false }), { center: 'Lead' })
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

test('bots: only true is stored; off is the default and clears the key (control: bots and scenery do not touch each other)', () => {
  assert.deepEqual(mergeConfig({}, { bots: true }), { bots: true })
  assert.deepEqual(mergeConfig({ bots: true }, { bots: false }), {})
  assert.deepEqual(mergeConfig({ bots: true }, { bots: 'no' }), { bots: true }) // not a boolean: ignored
  assert.deepEqual(mergeConfig({}, { bots: 'yes' }), {}) // not a boolean: bots stay off
  assert.deepEqual(mergeConfig({ scenery: false }, { bots: true }), { scenery: false, bots: true })
  assert.deepEqual(mergeConfig({ scenery: false, bots: true }, { scenery: true }), { bots: true })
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

test('decideSend: one bot on or off at a time; the last one off clears the key (off is the default)', () => {
  let c = mergeConfig({}, { decideSend: { id: 'bot-a', on: true } })
  assert.deepEqual(c, { decideSend: ['bot-a'] })
  c = mergeConfig(c, { decideSend: { id: 'bot-b', on: true } })
  c = mergeConfig(c, { decideSend: { id: 'bot-a', on: false } })
  assert.deepEqual(c, { decideSend: ['bot-b'] })
  assert.deepEqual(mergeConfig(c, { decideSend: { id: 'bot-b', on: false } }), {})
  assert.deepEqual(mergeConfig(c, { decideSend: { id: 'bot-c', on: 'yes' } }), c) // not a boolean: no change
  assert.deepEqual(mergeConfig(c, { decideSend: null }), {})
})
