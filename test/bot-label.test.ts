// The status line's count of working bots, in the real panel under node (test/helpers/panel-vm.ts). Their labels: test/seats.test.ts.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadPanel } from './helpers/panel-vm.ts'

test('the status line counts working bots (control: none working adds nothing)', async () => {
  const p = await loadPanel({ w: 360, h: 640 })
  assert.equal(p.run(`botBusy([{ state: 'working' }, { state: 'working' }, { state: 'idle' }, { state: 'needs-you' }])`), ', 2 working')
  assert.equal(p.run(`botBusy([{ state: 'idle' }, { state: 'paused' }])`), '')
})
