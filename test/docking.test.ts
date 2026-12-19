// Orbit 1.2, "Bots belong somewhere": "Docked at home". A bound bot leaves the rim and docks on
// a short gold arc beside its first bound project; the rim holds only unbound bots. A second bound project gets a dotted gold lane. A bot
// working at home needs no cable; a cable means work away from home. A bot bound only to a project the sky does not draw stays on the rim.
// The rules run in the real panel under node (helpers/panel-vm.ts); each has a bad control that fails with the rule removed.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'

import { loadPanel, type Panel } from './helpers/panel-vm.ts'

const B = createRequire(import.meta.url)('../panel/bots.js')
const R = createRequire(import.meta.url)('../panel/rail.js')
const T = 1_000_000
type Mut = (name: string, src: string) => string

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
async function fleet(mutate?: Mut, snap = FLEET()) {
  const p = await loadPanel({ w: 440, h: 800, mutate })
  await p.snap(snap)
  p.frame(40)
  return p
}
const at = (p: Panel, id: string) => p.run(`(() => { const b = S.byId.get(${JSON.stringify(id)}); return { x: b.x, y: b.y, size: b.size, where: b.where, r: Math.hypot(b.x, b.y), orbitR: b.orbitR } })()`)
const gapTo = (p: Panel, botId: string, planetId: string) => {
  const b = at(p, botId)
  const q = at(p, planetId)
  return Math.hypot(b.x - q.x, b.y - q.y) - q.size - b.size
}

test('placeOf: a bot with a home docks there, idle, working, needs you, with workers out or paused; an unbound needs-you bot goes to the clearing; no home is as before', () => {
  assert.equal(B.placeOf({ state: 'idle' }, 'p:a'), 'docked')
  assert.equal(B.placeOf({ state: 'working' }, 'p:a'), 'docked')
  assert.equal(B.placeOf({ state: 'working', astronauts: [astro('1', 'p:b')] }, 'p:a'), 'docked')
  assert.equal(B.placeOf({ state: 'paused' }, 'p:a'), 'docked')
  assert.equal(B.placeOf({ state: 'needs-you' }, 'p:a'), 'docked')
  assert.equal(B.placeOf({ state: 'needs-you' }, null), 'clearing')
  assert.equal(B.placeOf({ state: 'idle' }, null), 'rim')
  assert.equal(B.placeOf({ state: 'idle' }), 'rim')
})

test('panel: every bound bot docks beside its first drawn project, off the rim; the rim holds only unbound bots, spread among themselves', async () => {
  const p = await fleet()
  for (const [id, planet] of [['bot:led', 'p:p-beta'], ['bot:qui', 'p:p-gamma'], ['bot:rel', 'p:p-delta']]) {
    const b = at(p, id)
    assert.equal(b.where, 'dock', id)
    assert.ok(Math.abs(b.r - b.orbitR) > 5, `${id} sits on the rim`)
    assert.ok(gapTo(p, id, planet) > 0, `${id} overlaps ${planet}`)
    const nearest = p.run(`(() => { const b = S.byId.get(${JSON.stringify(id)}); return S.bodies.filter(q => q.kind === 'planet').sort((q, r) => Math.hypot(q.x - b.x, q.y - b.y) - q.size - (Math.hypot(r.x - b.x, r.y - b.y) - r.size))[0].id })()`)
    assert.equal(nearest, planet, `${id} sits nearer ${nearest} than its home ${planet}`)
  }
  // the rim: Probe (bound to a hidden project) and the two idle unbound bots, evenly spread three ways; Rover parks by its worker
  assert.equal(at(p, 'bot:prb').where, 'rim')
  assert.equal(at(p, 'bot:rov').where, 'park')
  const rim = JSON.parse(p.run(`JSON.stringify(S.bodies.filter(b => b.kind === 'bot' && !b.home).map(b => b.bot.name))`))
  assert.deepEqual(rim.sort(), ['Idle one', 'Idle two', 'Probe', 'Rover'])
  const phases = [...(p.run(`['bot:rov', 'bot:prb', 'bot:i1', 'bot:i2'].map(id => S.byId.get(id).phase0)`) as number[])].map((x) => x - 0.6)
  assert.deepEqual(phases.map((x) => Math.round((x / (Math.PI / 2)) * 1e6) / 1e6), [0, 1, 2, 3]) // 4 unbound bots: quarter turns, the bound ones take no seat
})

test('bad control: with the dock rule removed from placeOf, a bound bot is seated on the rim and the dock check goes red', async () => {
  const p = await fleet((n, s) => {
    if (n !== 'bots.js') return s
    assert.ok(s.includes("    if (home) return 'docked'\n"), 'mutation target missing')
    return s.replace("    if (home) return 'docked'\n", '')
  })
  const b = at(p, 'bot:qui')
  assert.equal(b.where, 'rim')
  assert.ok(Math.abs(b.r - b.orbitR) < 1e-9)
})

// Picked 2026-12-18: a bound bot that needs you stays at its dock; it does not move to the clearing. The needs-you marker (its amber
// pill, "needs you") shows on the docked bot, and the clearing stays empty. An unbound bot that needs you still goes to the clearing.
const NEEDY = () => {
  const s = FLEET()
  s.bots[1].state = 'needs-you' // Quill, bound to Gamma
  return s
}
const needyCheck = (p: Panel) => {
  const b = at(p, 'bot:qui')
  assert.equal(b.where, 'dock')
  assert.ok(Math.abs(b.r - b.orbitR) > 5, 'Quill sits on the rim')
  const L = JSON.parse(p.run(`JSON.stringify(S.botLabs.get('bot:qui'))`))
  assert.equal(L.need, true)
  assert.match(L.txt, /^Quill · needs you/)
  assert.deepEqual(L.col, B.BEAM['needs-you']) // the needs-you amber, not the dock's gold
  assert.equal(p.run(`S.bodies.filter(b => b.kind === 'bot' && b.where === 'clearing').length`), 0)
}

test('a bound bot that needs you stays at its dock with the needs-you marker on it; the clearing stays empty (control: an unbound one goes to the clearing)', async () => {
  const p = await fleet(undefined, NEEDY())
  needyCheck(p)
  const s = NEEDY()
  s.bots[5].state = 'needs-you' // Idle one, unbound
  const q = await fleet(undefined, s)
  assert.equal(at(q, 'bot:i1').where, 'clearing')
  assert.equal(at(q, 'bot:qui').where, 'dock')
})

test('bad control: with needs-you checked before the home in placeOf, the bound bot is placed in the clearing and the stay-at-dock check goes red', async () => {
  const from = "    if (home && bot && bot.state === 'paused') return 'docked'\n"
  const p = await fleet((n, s) => {
    if (n !== 'bots.js') return s
    assert.ok(s.includes(from), 'mutation target missing')
    return s.replace(from, "    if (bot && bot.state === 'needs-you') return 'clearing'\n" + from)
  }, NEEDY())
  assert.equal(at(p, 'bot:qui').where, 'clearing')
  assert.throws(() => needyCheck(p), assert.AssertionError)
})

test('a bound bot whose only project is hidden falls back to the rim (control: the same bot bound to a drawn project docks)', async () => {
  const p = await fleet()
  const b = at(p, 'bot:prb')
  assert.ok(Math.abs(b.r - b.orbitR) < 1e-9 && b.where === 'rim')
  const s = FLEET()
  s.bots[4].projects = [proj('p-test', 'Test rig', null), proj('p-eta', 'Eta')]
  const q = await fleet(undefined, s)
  assert.equal(at(q, 'bot:prb').where, 'dock') // its first drawn project
  assert.equal(q.run(`S.byId.get('bot:prb').home`), 'p:p-eta')
})

test('cables: a bot at home has none (its workers are on its bound project); an unbound bot keeps one; a docked bot gets one only for work away', async () => {
  const p = await fleet()
  const cables = () => JSON.parse(p.run(`JSON.stringify(S.cables.map(c => [c.bot, c.planet, c.n]))`))
  assert.deepEqual(cables(), [['rov', 'p:p-alpha', 1]])
  const s = FLEET()
  s.bots[0].astronauts.push(astro('w4', 'p:p-theta'), astro('w5', 'p:p-theta'))
  await p.snap(s)
  p.frame(41)
  assert.deepEqual(cables(), [['led', 'p:p-theta', 2], ['rov', 'p:p-alpha', 1]]) // only the two away from home, from the dock
  assert.equal(at(p, 'bot:led').where, 'dock')
})

test('bad control: cables that ignore the binding draw one from a bot working at home', () => {
  const bots = FLEET().bots
  assert.deepEqual(R.cables(bots, () => true).map((c: any) => c.bot), ['rov'])
  const src = readFileSync(new URL('../panel/rail.js', import.meta.url), 'utf8')
  const from = 'if (live(a) && drawn(a.planet) && !home.has(a.planet))'
  assert.ok(src.includes(from))
  const m: any = { exports: {} }
  new Function('module', 'exports', src.replace(from, 'if (live(a) && drawn(a.planet))'))(m, m.exports)
  assert.deepEqual(m.exports.cables(bots, () => true).map((c: any) => c.bot), ['led', 'rov'])
})

test('the sky draws a gold dock arc for each docked bot and a dotted gold lane to a second bound project, and nothing gold with no binding', async () => {
  const p = await fleet()
  const docks = JSON.parse(p.run(`JSON.stringify(S.dockAt.map(d => [d.bot, d.planet, d.lanes.map(l => l.planet)]))`))
  assert.deepEqual(docks.sort(), [['led', 'p:p-beta', []], ['qui', 'p:p-gamma', []], ['rel', 'p:p-delta', ['p:p-zeta']]])
  p.log.length = 0
  p.frame(42)
  assert.ok(p.log.some((c) => c[0] === 'setLineDash' && Array.isArray(c[1]) && (c[1] as number[]).length > 0), 'a dashed lane was drawn')
  const q = await fleet(undefined, bareSky([bot('i1', 'Idle one', 'idle')]))
  assert.deepEqual(q.run(`S.dockAt.length`), 0)
})

test('labels: a docked idle bot shows its name; a docked busy bot its pill with a gold rim; an unbound idle bot none', async () => {
  const p = await fleet()
  const labs = JSON.parse(p.run(`JSON.stringify([...S.botLabs.entries()].map(([id, L]) => [id, L.txt, !!L.plain, !!L.dock]))`))
  const by = Object.fromEntries(labs.map((l: any[]) => [l[0], l.slice(1)]))
  assert.deepEqual(by['bot:qui'], ['Quill', true, true])
  assert.equal(by['bot:led'][0].startsWith('Ledger · working'), true)
  assert.deepEqual(by['bot:led'].slice(1), [false, true])
  assert.equal(by['bot:i1'], undefined)
  assert.deepEqual(by['bot:rov'].slice(1), [false, false])
})

test('hover card: a bot lists its bound projects under agent; one the sky does not draw says so; an unbound bot has no projects line', async () => {
  const p = await fleet()
  const rel = String(p.run(`cardHtml(S.byId.get('bot:rel'))`))
  assert.match(rel, /<dt>agent<\/dt><dd>claude<\/dd><dt>projects<\/dt><dd>Delta, Zeta<\/dd>/)
  assert.match(String(p.run(`cardHtml(S.byId.get('bot:prb'))`)), /<dt>projects<\/dt><dd>Test rig \(not in the sky\)<\/dd>/)
  assert.doesNotMatch(String(p.run(`cardHtml(S.byId.get('bot:i1'))`)), /projects/)
})

test('rail: a card says "home of <bot>" in gold for a bot bound to that planet, and "from <bot>" for one that is not', async () => {
  const s = FLEET()
  s.bots[3].astronauts.push(astro('w6', 'p:p-beta')) // Rover also works on Ledger's home
  const p = await fleet(undefined, s)
  const lines = JSON.parse(p.run(`JSON.stringify($('rail-list').children[0].children.map(c => [c.children[1].textContent, c.children[2].children.map(n => [n.className || '', n.textContent])]))`))
  const beta = lines.find((l: any) => l[0] === 'Beta')
  assert.deepEqual(beta[1].slice(0, 3), [['home', 'home of Ledger'], ['', ' · '], ['', 'from Rover']])
  const alpha = lines.find((l: any) => l[0] === 'Alpha')
  assert.deepEqual(alpha[1][0], ['', 'from Rover'])
  assert.deepEqual(R.cards(s.bots, (id: string) => id).find((c: any) => c.planet === 'p:p-beta').home, ['Ledger'])
})

test('a dock sits close: the bot drawing (wings, or halo while busy) clears its planet by PARK_GAP, with no room left for a cable it does not have', async () => {
  const p = await fleet()
  for (const id of ['bot:qui', 'bot:led']) {
    const want = p.run(`(() => { const b = S.byId.get(${JSON.stringify(id)}); const s = b.scale
      return OrbitBots.PARK_GAP + Math.max(0, OrbitBots.drawnReachOf(b.bot.kind, b.botSize * s, S.sx, OrbitBots.isBusy(b.bot.state)) - b.hit0 * s) })()`)
    const planet = id === 'bot:qui' ? 'p:p-gamma' : 'p:p-beta'
    const g = gapTo(p, id, planet)
    assert.ok(Math.abs(g - want) < 0.01, `${id}: ${g} off its planet, want ${want}`)
  }
})
