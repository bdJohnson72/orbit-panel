// A worker a bot started often runs as a chat (`orca terminal show` on its handle: "is a chat worker, not a terminal"), so Orca lists no
// terminal for it and a click on its rail row has no pane to focus. The click then shows the worker's workspace, where its chat tab is
// (orbit.reveal -> workspace.open), and the note says so. One with a terminal still focuses it (rail-panel.test.ts).
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { cluttered } from './helpers/cluttered.ts'
import { loadPanel } from './helpers/panel-vm.ts'

async function railWith(edit: (a: any) => void) {
  const p = await loadPanel({ w: 1920, h: 1000 })
  const s: any = cluttered()
  for (const b of s.bots) for (const a of b.astronauts ?? []) edit(a)
  await p.snap(s)
  p.frame(40)
  return p
}
const settle = () => new Promise((r) => setImmediate(r))

test('a click on a chat worker (no terminal) asks the worker to show its workspace, and the note says where its chat is', async () => {
  const p = await railWith((a) => {
    if (a.id === 's2') a.terminalId = null
  })
  p.run(`S.railRows.get('s2').fire('click', {})`)
  await settle()
  await settle()
  const asked = p.posted.filter(([n]) => n === 'orbit.focus' || n === 'orbit.reveal')
  assert.deepEqual(JSON.parse(JSON.stringify(asked)), [['orbit.reveal', { workspaceId: 'ws-s2' }]])
  const note = p.run(`$('rail-note').textContent`) as string
  assert.match(note, /chat/i)
  assert.doesNotMatch(note, /no terminal pane to focus/)
})

test('a worker with neither a terminal nor a workspace says plainly what to do', async () => {
  const p = await railWith((a) => {
    if (a.id === 's2') {
      a.terminalId = null
      a.workspaceId = ''
    }
  })
  p.run(`S.railRows.get('s2').fire('click', {})`)
  await settle()
  assert.equal(p.posted.filter(([n]) => n === 'orbit.focus' || n === 'orbit.reveal').length, 0)
  assert.match(p.run(`$('rail-note').textContent`) as string, /open it from its bot's chat/i)
})
