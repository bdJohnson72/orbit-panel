// The real panel under node (test/helpers/panel-vm.ts): a working or needs-you bot carries a label with its name, state and elapsed
// time, at every view angle, 13 px or larger; an idle or paused bot has none. Bad control: the same snapshot with the bots idle.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { loadPanel } from './helpers/panel-vm.ts'

const CLOCK = 1_000_000 // panel-vm holds Date.now here
const sky = () => JSON.parse(readFileSync(new URL('./fixtures/sky-snapshot.json', import.meta.url), 'utf8'))
const withBots = (states: string[], settings: Record<string, unknown> = {}) => {
  const s = sky()
  s.bots = s.bots.map((b: any, i: number) => ({ ...b, state: states[i] ?? 'idle', since: states[i] === 'idle' ? null : CLOCK - 4 * 60_000 - 5000 }))
  Object.assign(s.settings, settings)
  return s
}
async function texts(snap: unknown) {
  const p = await loadPanel({ w: 832, h: 954 }) // room for the whole label (a narrow sky may cut it to the name: test/edges.test.ts)
  await p.snap(snap)
  p.log.length = 0
  p.frame(40)
  let font = ''
  const out: Array<{ text: string; px: number }> = []
  for (const c of p.log) {
    if (c[0] === '=font') font = String(c[1])
    if (c[0] === 'fillText') out.push({ text: String(c[1]), px: Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1]) })
  }
  return out
}

test('a working bot carries a label with the elapsed time; a needs-you bot carries none (no pill since concept 2), at 0 and 55 degrees (control: idle bots carry none)', async () => {
  const [a, b] = sky().bots.map((x: any) => x.name)
  for (const tilt of [0, 55]) {
    const got = await texts(withBots(['working', 'needs-you'], { tilt }))
    const w = got.find((t) => t.text.startsWith(a + ' · working'))
    assert.ok(w && /4m$/.test(w.text), `tilt ${tilt}: ${JSON.stringify(got.map((t) => t.text))}`)
    assert.ok(w.px >= 13)
    assert.equal(got.filter((t) => t.text.startsWith(b) || / · needs you/.test(t.text)).length, 0, `tilt ${tilt}: ${JSON.stringify(got.map((t) => t.text))}`)
    const idle = await texts(withBots(['idle', 'paused'], { tilt }))
    assert.equal(idle.filter((t) => / · (working|needs you)/.test(t.text)).length, 0, `tilt ${tilt}`)
  }
})

test('the status line counts working bots (control: none working adds nothing)', async () => {
  const p = await loadPanel({ w: 360, h: 640 })
  assert.equal(p.run(`botBusy([{ state: 'working' }, { state: 'working' }, { state: 'idle' }, { state: 'needs-you' }])`), ', 2 working')
  assert.equal(p.run(`botBusy([{ state: 'idle' }, { state: 'paused' }])`), '')
})
