// The real panel under node (helpers/panel-vm.ts) with subagents in the snapshot: the parent's card lists each by its description and
// state, an idle bot whose workers still run is named as at work, its workers are diamonds, and an agent's moons are drawn (a dashed ring). Control: the same sky with no subs has none.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { marksOf } from './helpers/overlap.ts'
import { loadPanel } from './helpers/panel-vm.ts'

const T = 1_000_000
const sky = () => JSON.parse(readFileSync(new URL('./fixtures/sky-snapshot.json', import.meta.url), 'utf8'))
const subs = [
  { id: 's1', label: 'ABC-12 council: ux-expert', state: 'working', since: T - 120_000, kind: 'subagent' },
  { id: 's2', label: 'ABC-12 council: apex-expert', state: 'working', since: T - 60_000, kind: 'subagent' },
  { id: 's3', label: 'ABC-12 adversarial challenge', state: 'finished', since: T - 10_000, kind: 'subagent' }
]
const workers = [
  { id: 'ctx_1', label: 'dry run of the weekly report', state: 'working', since: T - 300_000, kind: 'worker' },
  { id: 'ctx_2', label: 'apply the approved writes', state: 'working', since: T - 30_000, kind: 'worker' }
]
function withSubs(on: boolean) {
  const s = sky()
  const a = s.planets.flatMap((p: any) => p.moons.flatMap((m: any) => m.agents))[0]
  a.subs = on ? subs : []
  s.bots[0].subs = on ? workers : []
  s.bots[0].state = 'idle'
  return { s, key: a.key, bot: s.bots[0].id }
}

for (const on of [true, false]) {
  test(on ? 'subs: the card lists them, an idle bot is labelled, the moons are drawn' : 'control, no subs: no list, no label, no ring', async () => {
    const p = await loadPanel({ w: 832, h: 954 })
    const { s, key, bot } = withSubs(on)
    await p.snap(s)
    p.run(`Date.now = () => ${T}`)
    const agentCard = String(p.run(`cardHtml(S.byId.get(${JSON.stringify('a:' + key)}))`))
    const botCard = String(p.run(`cardHtml(S.byId.get(${JSON.stringify('bot:' + bot)}))`))
    p.log.length = 0
    p.frame(40)
    const dashed = p.log.filter((c) => c[0] === 'setLineDash' && Array.isArray(c[1]) && (c[1] as unknown[]).length > 0).length
    const labels = p.log.filter((c) => c[0] === 'fillText').map((c) => String(c[1]))
    if (on) {
      for (const x of subs) assert.ok(agentCard.includes(x.label), `agent card lacks ${x.label}`)
      assert.match(agentCard, /<li class="run">.*working/)
      assert.match(agentCard, /<li class="fin">.*finished/)
      for (const x of workers) assert.ok(botCard.includes(x.label), `bot card lacks ${x.label}`)
      assert.match(botCard, /worker · working/)
      assert.equal(dashed, 1) // one ring round the agent; the bot's workers are diamonds, not moons
      assert.deepEqual(marksOf(p).map((m) => [m.where, m.kind]), [['bot:' + bot, 'working'], ['bot:' + bot, 'working']])
      assert.ok(labels.includes('Station bot'), `labels: ${labels.join(' | ')}`)
    } else {
      assert.ok(!agentCard.includes('class="subs"') && !botCard.includes('class="subs"'))
      assert.equal(dashed, 0)
      assert.deepEqual(marksOf(p), [])
      assert.ok(!labels.includes('Station bot'))
    }
  })
}
