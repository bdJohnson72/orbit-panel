// Bots bound to a project (Orbit 1.2, "Bots belong somewhere"): the sky does not show it, the hover card and the rail say it. In the real
// panel under node (helpers/panel-vm.ts).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { loadPanel } from './helpers/panel-vm.ts'

const T = 1_000_000

const astro = (id: string, planet: string, state = 'working') => ({ id, label: 'task ' + id, state, since: T - 60_000, workspaceId: 'ws-' + id, planet, project: planet.slice(2), terminalId: 'term-' + id })
const proj = (id: string, name: string, planet: string | null = 'p:' + id) => ({ id, name, planet })
const bot = (id: string, name: string, state: string, o: { projects?: unknown[]; astronauts?: unknown[]; kind?: string } = {}) => ({
  id, name, kind: o.kind ?? 'satellite', agent: 'claude', purpose: 'stub', chats: 1, lastActivityAt: T - 5000, state, since: T - 240_000, chat: 'c-' + id, workers: [], subs: [], astronauts: o.astronauts ?? [], projects: o.projects ?? []
})
const sky = () => JSON.parse(readFileSync(new URL('./fixtures/sky-snapshot.json', import.meta.url), 'utf8'))
function bareSky(bots: unknown[]) {
  const s = sky()
  s.sun = { mode: 'none', label: '', project: '' }
  s.sunAgent = null
  s.inner = []
  s.bots = bots
  s.settings.center = 'none'
  return s
}
// The shot's cases, with invented names: Ledger bound to Beta and busy at home; Quill bound to Gamma and idle; Relay bound to Delta and
// Zeta (two projects); Rover unbound with a worker on Alpha; Probe bound only to a hidden project; two idle unbound bots.
const FLEET = () =>
  bareSky([
    bot('led', 'Ledger', 'working', { kind: 'station', projects: [proj('p-beta', 'Beta')], astronauts: [astro('w1', 'p:p-beta'), astro('w2', 'p:p-beta')] }),
    bot('qui', 'Quill', 'idle', { projects: [proj('p-gamma', 'Gamma')] }),
    bot('rel', 'Relay', 'idle', { projects: [proj('p-delta', 'Delta'), proj('p-zeta', 'Zeta')] }),
    bot('rov', 'Rover', 'working', { astronauts: [astro('w3', 'p:p-alpha')] }),
    bot('prb', 'Probe', 'idle', { projects: [proj('p-test', 'Test rig', null)] }),
    bot('i1', 'Idle one', 'idle'),
    bot('i2', 'Idle two', 'idle')
  ])
async function fleet(snap = FLEET()) {
  const p = await loadPanel({ w: 440, h: 800 })
  await p.snap(snap)
  p.frame(40)
  return p
}

test('hover card: a bot lists its bound projects under agent; one the sky does not draw says so; an unbound bot has no projects line', async () => {
  const p = await fleet()
  const rel = String(p.run(`cardHtml(S.byId.get('bot:rel'))`))
  assert.match(rel, /<dt>agent<\/dt><dd>claude<\/dd><dt>projects<\/dt><dd>Delta, Zeta<\/dd>/)
  assert.match(String(p.run(`cardHtml(S.byId.get('bot:prb'))`)), /<dt>projects<\/dt><dd>Test rig \(not in the sky\)<\/dd>/)
  assert.doesNotMatch(String(p.run(`cardHtml(S.byId.get('bot:i1'))`)), /projects/)
})

test('rail: a card says "home of <bot>" for a bot bound to that planet, and "from <bot>" for one that is not', async () => {
  const s = FLEET()
  s.bots[3].astronauts.push(astro('w6', 'p:p-beta')) // Rover also works on Ledger's home
  const p = await fleet(s)
  const lines = JSON.parse(p.run(`JSON.stringify($('rail-list').children[0].children.map(c => [c.children[1].textContent, c.children[2].children.map(n => [n.className || '', n.textContent])]))`))
  const beta = lines.find((l: any) => l[0] === 'Beta')
  assert.deepEqual(beta[1].slice(0, 3), [['home', 'home of Ledger'], ['', ' · '], ['', 'from Rover']])
  const alpha = lines.find((l: any) => l[0] === 'Alpha')
  assert.deepEqual(alpha[1][0], ['', 'from Rover'])
})
