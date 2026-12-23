// A bot's workers are drawn once each (as rows in the rail and diamonds in the sky, never also as a dot on their planet or a moon on their
// bot), and a hidden page still draws a frame. The dedupe runs in the real panel under node (helpers/panel-vm.ts); the astronaut the rail
// shows runs from panel/bots.js. Each rule has a bad control: the same check against a copy with the rule removed fails.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'

import { loadPanel } from './helpers/panel-vm.ts'

const B = createRequire(import.meta.url)('../panel/bots.js')

const T = 1_000_000
const astro = (id: string, planet: string, state = 'working', workspaceId = 'ws-' + id) => ({ id, label: 'item ' + id, state, since: T - 60_000, workspaceId, planet, project: planet.slice(2), terminalId: 'term-' + id })

// ---------------------------------------------------------------- the real panel: each worker once

const sky = () => JSON.parse(readFileSync(new URL('./fixtures/sky-snapshot.json', import.meta.url), 'utf8'))
const botRow = (id: string, name: string, kind: string, state: string, astronauts: unknown[] = [], subs: unknown[] = []) => ({ id, name, kind, agent: 'claude', purpose: 'stub', chats: kind === 'station' ? 6 : 1, lastActivityAt: T - 5000, state, since: T - 240_000, chat: 'c-' + id, workers: [], subs, astronauts })
/** No sun (the default), the fixture's planets, and the given bots. */
function bareSky(bots: unknown[]) {
  const s = sky()
  s.sun = { mode: 'none', label: '', project: '' }
  s.sunAgent = null
  s.inner = []
  s.bots = bots
  s.settings.center = 'none'
  return s
}
// The shot's mix: two bots that need you, one at work with two workers on Beta (one of them in worktree b2), one chat-only, two idle.
const MIX = () =>
  bareSky([
    botRow('n1', 'Alpha desk', 'station', 'needs-you'),
    botRow('n2', 'Beta desk', 'satellite', 'needs-you'),
    botRow('pk', 'Builder', 'station', 'working', [astro('d1', 'p:p-beta', 'working', 'b2'), astro('d2', 'p:p-beta', 'needs-you')], [
      { id: 'd1', label: 'item d1', state: 'working', since: T - 60_000, kind: 'worker' },
      { id: 'd2', label: 'item d2', state: 'working', since: T - 60_000, kind: 'worker' },
      { id: 's9', label: 'a subagent', state: 'working', since: T - 60_000, kind: 'subagent' }
    ]),
    botRow('ch', 'Chatter', 'station', 'working'),
    botRow('i1', 'Idle one', 'satellite', 'idle'),
    botRow('i2', 'Idle two', 'station', 'idle')
  ])
async function mixPanel(mutate?: (name: string, src: string) => string) {
  const p = await loadPanel({ w: 440, h: 800, mutate })
  await p.snap(MIX())
  p.frame(40)
  return p
}

test('each worker is drawn once: a row in the rail, not a dot on its planet, a moon on its bot or an astronaut in the sky; plain sessions stay dots', async () => {
  // concept 3 (2026-12-18): the astronauts moved from the sky to the rail
  const p = await mixPanel()
  const moonletIds = p.run(`S.bodies.filter(b => b.kind === 'moonlet').map(b => b.id)`) as string[]
  assert.ok(!moonletIds.includes('a:b3'), 'the worktree b2 agent is a worker now') // b2's only agent
  for (const k of ['a:b1', 'a:b2', 'a:a1', 'a:a2']) assert.ok(moonletIds.includes(k), k) // a plain session no bot started stays a dot
  assert.equal(p.run(`S.bodies.filter(b => b.kind === 'astro').length`), 0)
  assert.deepEqual(JSON.parse(p.run(`JSON.stringify([...S.railRows.entries()].map(([id, el]) => [id, el.dataset.card]))`)), [
    ['d1', 'p:p-beta'],
    ['d2', 'p:p-beta']
  ])
  assert.deepEqual(JSON.parse(p.run(`JSON.stringify(OrbitBots.moonsIn(S.byId.get('bot:pk').bot).map(x => x.id))`)), ['s9']) // its workers are not moons; its subagent is
  // the header counts every agent dot once (10 fixture agents less the one in b2) and the workers apart
  assert.match(p.run(`$('sr').textContent`), /^9 agents/)
  assert.match(p.run(`$('sr').textContent`), /2 workers out/)
})

test('bad control: with the dedupe removed, the worker in b2 is also a dot', async () => {
  const p = await mixPanel((n, s) => (n === 'bots.js' ? s.replace('const keep = (moons) => (ws.size ? moons.filter((m) => !ws.has(m.id)) : moons)', 'const keep = (moons) => moons') : s))
  assert.ok((p.run(`S.bodies.filter(b => b.kind === 'moonlet').map(b => b.id)`) as string[]).includes('a:b3'))
})

test('the planet card names its own agents and the workers out on it apart', async () => {
  const p = await mixPanel()
  const card = String(p.run(`cardHtml(S.byId.get('p:p-beta'))`))
  assert.match(card, /2 workers out/)
  assert.doesNotMatch(card, /\b4 agents/)
})

// ---------------------------------------------------------------- a hidden page still draws

test('a hidden page (no animation frame and no ResizeObserver ever runs) still draws the sky: a timer draws one frame after a snapshot', async () => {
  const p = await loadPanel({ w: 440, h: 800, hidden: true })
  await p.snap(MIX())
  p.log.length = 0
  p.timers()
  assert.ok(p.log.some((c) => c[0] === 'drawImage'), 'the backdrop was drawn')
  assert.ok(p.log.some((c) => c[0] === 'fillText'), 'names were drawn')
})

test('bad control: with no first resize from a snapshot, a hidden page never gets a size and draws nothing', async () => {
  const p = await loadPanel({ w: 440, h: 800, hidden: true, mutate: (n, s) => (n === 'orbit.js' ? s.replace('  if (!S.w) resize()\n', '') : s) })
  await p.snap(MIX())
  p.log.length = 0
  p.timers()
  assert.equal(p.log.filter((c) => c[0] === 'drawImage').length, 0)
})

test('bad control: without the wake timer the canvas of a hidden page stays empty (the shot bug)', async () => {
  const p = await loadPanel({ w: 440, h: 800, mutate: (n, s) => (n === 'orbit.js' ? s.replace('  setTimeout(() => {\n    if (S.ranAt >= asked) return', '  if (0) setTimeout(() => {\n    if (S.ranAt >= asked) return') : s) })
  await p.snap(MIX())
  p.log.length = 0
  p.timers()
  assert.equal(p.log.filter((c) => c[0] === 'drawImage').length, 0)
})

// ---------------------------------------------------------------- the astronaut drawing

function rec() {
  const log: unknown[][] = []
  const g: any = new Proxy({}, {
    get: (_t, k: string) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : (...a: unknown[]) => void log.push([k, ...a])),
    set: (_t, k: string, v) => (log.push(['=' + k, v]), true)
  })
  return { g, log }
}
test('drawAstronaut: two seeds give two poses; the same seed the same pose', () => {
  const draw = (seed: number) => {
    const r = rec()
    B.drawAstronaut(r.g, 50, 50, 16, 0.4, [127, 220, 255], 1, true, seed)
    return JSON.stringify(r.log)
  }
  assert.notEqual(draw(1), draw(98765))
  assert.equal(draw(7), draw(7))
})

test('drawAstronaut: under 20 px takes the small path (seam outline, no chest box); 20 and over has the chest box', () => {
  const calls = (px: number) => {
    const r = rec()
    B.drawAstronaut(r.g, 50, 50, px, 0, [255, 162, 87], 0, true, 3)
    return r.log
  }
  const seam = (log: unknown[][]) => log.some((c) => c[0] === '=strokeStyle' && c[1] === 'rgba(52,46,96,0.9)')
  const box = (log: unknown[][]) => log.filter((c) => c[0] === 'arcTo').length
  assert.equal(B.ASTRO_SMALL_PX, 20)
  assert.ok(seam(calls(16)) && !seam(calls(24)))
  assert.ok(box(calls(24)) > box(calls(16)))
  assert.ok(!seam(calls(20)), '20 px is the large path')
  // the state colour reaches the drawing
  assert.ok(calls(24).some((c) => String(c[1]).includes('255,162,87')))
})

// ---------------------------------------------------------------- the aurora

test('the aurora under an agent that needs you: every strand fades out at its own top (no hard stepped edge)', async () => {
  const strands = async (mutate?: (name: string, src: string) => string) => {
    const p = await loadPanel({ w: 800, h: 1000, mutate })
    p.log.length = 0
    p.run('amber(100, 100, 1, 12.3, 0.5, false, 1)')
    const grads = p.log.filter((c) => c[0] === 'createLinearGradient')
    const tops = p.log.filter((c) => c[0] === 'lineTo' && (c[2] as number) < 0).map((c) => c[2] as number)
    return { grads, tops }
  }
  const ok = await strands()
  assert.equal(ok.grads.length, 28)
  // each strand's gradient ends at that strand's top (the two corners of its top edge share the y)
  ok.grads.forEach((gr, i) => assert.ok(Math.abs((gr[4] as number) - ok.tops[2 * i]) < 1e-6, `strand ${i}`))
  const bad = await strands((n, s) => (n === 'orbit.js' ? s.replace('g.createLinearGradient(0, 0, lean, -h)', 'g.createLinearGradient(0, 0, 0, -70)') : s))
  assert.ok(bad.grads.some((gr, i) => Math.abs((gr[4] as number) - bad.tops[2 * i]) > 1))
})
