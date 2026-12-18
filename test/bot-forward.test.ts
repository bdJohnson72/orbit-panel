// Bot-forward layout (Designer round 3 C): a bot's place comes from its state, its workers are drawn once (since concept 3, 2026-12-18,
// as rows in the rail, with one cable per bot in the sky), and a hidden page still draws a frame. The pure rules run from panel/bots.js; the placement, the dedupe and the glide run
// in the real panel under node (helpers/panel-vm.ts). Each rule has a bad control: the same check against a copy with the rule removed fails.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'

import { loadPanel, type Panel } from './helpers/panel-vm.ts'

const BOTS_SRC = readFileSync(new URL('../panel/bots.js', import.meta.url), 'utf8')
const B = createRequire(import.meta.url)('../panel/bots.js')
/** bots.js with one edit, loaded fresh: a broken copy for a bad control. */
function botsWith(from: string, to: string) {
  assert.ok(BOTS_SRC.includes(from), `mutation target missing: ${from}`)
  const m: any = { exports: {} }
  new Function('module', 'exports', BOTS_SRC.replace(from, to))(m, m.exports)
  return m.exports
}

const T = 1_000_000
const astro = (id: string, planet: string, state = 'working', workspaceId = 'ws-' + id) => ({ id, label: 'item ' + id, state, since: T - 60_000, workspaceId, planet, project: planet.slice(2), terminalId: 'term-' + id })

// ---------------------------------------------------------------- the target place, by state

const CASES: Array<[string, any, string]> = [
  ['needs you', { state: 'needs-you', astronauts: [] }, 'clearing'],
  ['needs you with workers out (needs you wins)', { state: 'needs-you', astronauts: [astro('w1', 'p:a')] }, 'clearing'],
  ['working with a live worker', { state: 'working', astronauts: [astro('w1', 'p:a')] }, 'parked'],
  ['idle while its workers still run (out working)', { state: 'idle', astronauts: [astro('w1', 'p:a')] }, 'parked'],
  ['working, chat only', { state: 'working', astronauts: [] }, 'around'],
  ['working, its only worker done', { state: 'working', astronauts: [astro('w1', 'p:a', 'done')] }, 'around'],
  ['idle', { state: 'idle' }, 'rim'],
  ['paused, even with workers out (paused wins)', { state: 'paused', astronauts: [astro('w1', 'p:a')] }, 'rim']
]

test('placeOf: every state has its place (needs you -> clearing, workers -> parked, chat only -> around, idle and paused -> rim)', () => {
  for (const [name, bot, want] of CASES) assert.equal(B.placeOf(bot), want, name)
})

test('bad controls: placeOf with the parked rule removed, or with needs-you not first, gets a case wrong', () => {
  const noPark = botsWith("if (liveAstronauts(bot).length > 0) return 'parked'", '')
  assert.ok(CASES.some(([, bot, want]) => noPark.placeOf(bot) !== want))
  const needLast = botsWith("if (bot.state === 'needs-you') return 'clearing'\n", '')
  assert.ok(CASES.some(([, bot, want]) => needLast.placeOf(bot) !== want))
})

test('parkPlanet: the planet with the most live workers; done workers do not count; a tie goes to the first listed', () => {
  assert.equal(B.parkPlanet({ astronauts: [astro('1', 'p:a'), astro('2', 'p:b'), astro('3', 'p:b')] }), 'p:b')
  assert.equal(B.parkPlanet({ astronauts: [astro('1', 'p:a'), astro('2', 'p:b', 'done'), astro('3', 'p:b', 'done')] }), 'p:a')
  assert.equal(B.parkPlanet({ astronauts: [astro('1', 'p:a'), astro('2', 'p:b')] }), 'p:a')
  assert.equal(B.parkPlanet({ astronauts: [] }), null)
})

// ---------------------------------------------------------------- the real panel: places, spacing, dedupe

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
// The shot's mix: two bots that need you, one parked with two workers on Beta (one of them in worktree b2), one chat-only, two idle.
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
const at = (p: Panel, id: string) => p.run(`(() => { const b = S.byId.get(${JSON.stringify(id)}); return { x: b.x, y: b.y, size: b.size, scale: b.scale, where: b.where, r: Math.hypot(b.x, b.y) } })()`)

async function mixPanel(mutate?: (name: string, src: string) => string, reduced = false) {
  const p = await loadPanel({ w: 440, h: 800, mutate, reduced })
  await p.snap(MIX())
  p.frame(40)
  return p
}

test('panel: needs-you bots sit in the clearing, a bot with workers parks by their planet at 1.35x, chat-only round the clearing, idle on the rim at half size', async () => {
  const p = await mixPanel()
  for (const id of ['bot:n1', 'bot:n2']) {
    const b = at(p, id)
    assert.equal(b.where, 'clearing')
    assert.ok(b.r < 22, `${id} is ${b.r} from the middle`)
  }
  const pk = at(p, 'bot:pk')
  const beta = at(p, 'p:p-beta')
  assert.equal(pk.where, 'park')
  assert.equal(pk.scale, B.PARK_SCALE)
  // beside Beta: off its edge by the room its astronauts float in (a gap, plus one astronaut's height), no more
  const gap = Math.hypot(pk.x - beta.x, pk.y - beta.y) - beta.size - pk.size
  const room = p.run(`OrbitBots.PARK_GAP + OrbitBots.ASTRO_OUT + (ASTRO_PX * 1.2) / sxOf()`)
  assert.ok(Math.abs(gap - room) < 0.01, `parked ${gap} off Beta's edge, room ${room}`)
  const ch = at(p, 'bot:ch')
  assert.equal(ch.where, 'around')
  const clearMax = Math.max(at(p, 'bot:n1').r, at(p, 'bot:n2').r)
  assert.ok(ch.r > clearMax + 5 && ch.r < 60, `chat-only at ${ch.r}, the clearing out to ${clearMax}`) // just round the clearing, well inside the ring
  const ringR = p.run(`S.byId.get('bot:i1').orbitR`)
  for (const id of ['bot:i1', 'bot:i2']) {
    const b = at(p, id)
    assert.equal(b.where, 'rim')
    assert.ok(Math.abs(b.r - ringR) < 1e-9 && b.scale === B.RIM_SCALE, id)
  }
})

test('bad control: with placeOf always the rim (today), none of the busy bots leaves the ring', async () => {
  const p = await mixPanel((n, s) => (n === 'bots.js' ? s.replace("if (!bot || bot.state === 'paused') return 'rim'", "return 'rim'") : s))
  const ringR = p.run(`S.byId.get('bot:i1').orbitR`)
  for (const id of ['bot:n1', 'bot:n2', 'bot:pk', 'bot:ch']) assert.ok(Math.abs(at(p, id).r - ringR) < 1e-9, id)
})

// Three that need you, bunched: they must keep apart (each busy ring clear of the next) and stay in the middle, at many clocks.
const three = () => bareSky(['a', 'b', 'c'].map((k, i) => botRow('n' + k, 'Need ' + k, i === 1 ? 'satellite' : 'station', 'needs-you')))
async function worstOverlap(mutate?: (name: string, src: string) => string) {
  const p = await loadPanel({ w: 440, h: 800, mutate })
  await p.snap(three())
  let worst = Infinity
  for (let t = 0; t < 600; t += 37) {
    p.frame(t)
    worst = Math.min(worst, p.run(`(() => {
      const bs = S.bodies.filter(b => b.kind === 'bot').map(b => [b.x, b.y, OrbitBots.keepOf(b.bot.kind, b.botSize, sxOf())])
      let m = Infinity
      for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) m = Math.min(m, Math.hypot(bs[i][0] - bs[j][0], bs[i][1] - bs[j][1]) - bs[i][2] - bs[j][2])
      return m
    })()`))
  }
  return { worst, maxR: p.run(`Math.max(...S.bodies.filter(b => b.kind === 'bot').map(b => Math.hypot(b.x, b.y)))`) }
}

test('the clearing keeps 3 bots that need you apart (busy rings clear) and in the middle, at every clock', async () => {
  const r = await worstOverlap()
  assert.ok(r.worst >= 0, `rings overlap by ${-r.worst}`)
  assert.ok(r.maxR < 30, `one drifted ${r.maxR} out`)
})

test('bad control: with every clearing spot at the middle and the bots left out of the field, they pile up', async () => {
  const r = await worstOverlap((n, s) => {
    if (n === 'bots.js') return s.replace('if (n === 1 && !(base > 0)) return [{ x: 0, y: 0 }]', 'return Array.from({ length: n }, () => ({ x: 0, y: 0 }))')
    if (n === 'orbit.js') return s.replace('...inner.map((b) => ({ x: b.x, y: b.y, r: keepB(b) }))', '').replace('[...planets, ...inner].forEach', 'planets.forEach')
    return s
  })
  assert.ok(r.worst < 0)
})

test('each worker is drawn once: a row in the rail, not a dot on its planet, a moon on its bot or an astronaut in the sky; plain sessions stay dots', async () => {
  // concept 3 (2026-12-18): the astronauts moved from the sky to the rail; the sky keeps one cable per bot
  const p = await mixPanel()
  const moonletIds = p.run(`S.bodies.filter(b => b.kind === 'moonlet').map(b => b.id)`) as string[]
  assert.ok(!moonletIds.includes('a:b3'), 'the worktree b2 agent is a worker now') // b2's only agent
  for (const k of ['a:b1', 'a:b2', 'a:a1', 'a:a2']) assert.ok(moonletIds.includes(k), k) // a plain session no bot started stays a dot
  assert.equal(p.run(`S.bodies.filter(b => b.kind === 'astro').length`), 0)
  assert.deepEqual(JSON.parse(p.run(`JSON.stringify([...S.railRows.entries()].map(([id, el]) => [id, el.dataset.card]))`)), [
    ['d1', 'p:p-beta'],
    ['d2', 'p:p-beta']
  ])
  assert.deepEqual(JSON.parse(p.run(`JSON.stringify(OrbitBots.moonSubs(S.byId.get('bot:pk').bot).map(x => x.id))`)), ['s9']) // its workers are not moons; its subagent is
  // the header counts every agent dot once (10 fixture agents less the one in b2) and the workers apart
  assert.match(p.run(`$('status').textContent`), /^9 agents/)
  assert.match(p.run(`$('status').textContent`), /2 workers out/)
})

test('bad control: with the dedupe removed, the worker in b2 is also a dot', async () => {
  const p = await mixPanel((n, s) => (n === 'bots.js' ? s.replace('const keep = (moons) => (ws.size ? moons.filter((m) => !ws.has(m.id)) : moons)', 'const keep = (moons) => moons') : s))
  assert.ok((p.run(`S.bodies.filter(b => b.kind === 'moonlet').map(b => b.id)`) as string[]).includes('a:b3'))
})

test('a parked bot draws one cable from its hull to the edge of its planet, with its live workers counted on a badge on its busy ring', async () => {
  const p = await mixPanel()
  const c = JSON.parse(p.run(`JSON.stringify((() => {
    const c = S.cableAt[0], beta = S.byId.get('p:p-beta'), bot = S.byId.get('bot:pk')
    const bx = scrX(bot.x), by = scrY(bot.y), px = scrX(beta.x), py = scrY(beta.y)
    return { n: S.cableAt.length, count: c.n, planet: c.planet, fromBot: Math.hypot(c.hx - bx, c.hy - by), toPlanet: Math.hypot(c.px - px, c.py - py), r: rpx(beta.size),
      ring: Math.abs(Math.hypot(c.bx - bx, c.by - by) - OrbitBots.keepOf(bot.bot.kind, bot.botSize * bot.scale, sxOf()) / 1.2 * sxOf()) }
  })())`))
  assert.equal(c.n, 1)
  assert.equal(c.planet, 'p:p-beta')
  assert.equal(c.count, 2) // working and needs-you both count; a done one would not
  assert.ok(c.fromBot > 2, 'starts at the hull, not the hub')
  assert.ok(Math.abs(c.toPlanet - (c.r + 3)) < 1e-6, 'ends at the planet edge')
  assert.ok(c.ring < 1e-9, 'the badge sits on the bot ring')
  p.log.length = 0
  p.frame(41)
  assert.ok(p.log.some((x) => x[0] === 'fillText' && x[1] === '2'))
})

test('the planet card names its own agents and the workers out on it apart', async () => {
  const p = await mixPanel()
  const card = String(p.run(`cardHtml(S.byId.get('p:p-beta'))`))
  assert.match(card, /2 workers out/)
  assert.doesNotMatch(card, /\b4 agents/)
})

// ---------------------------------------------------------------- moving between places

// dt seconds of frames after the last (panel-vm's frame() runs with dt 0; the panel caps one frame's dt at 0.1 s).
const step = (p: Panel, t: number, dt: number) => {
  for (let k = 0; k < Math.round(dt / 0.1); k++) p.run(`S.clock = ${t}; S.t = ${t}; S.lastDraw = 0; S.last = 1000; S.raf = 0; frame(1100)`)
}
async function moveFromRim(reduced: boolean, mutate?: (name: string, src: string) => string) {
  const p = await loadPanel({ w: 440, h: 800, reduced, mutate })
  await p.snap(bareSky([botRow('m', 'Mover', 'station', 'idle')]))
  p.frame(40)
  const rim = at(p, 'bot:m').r
  await p.snap(bareSky([botRow('m', 'Mover', 'station', 'needs-you')]))
  step(p, 40, 0.8)
  return { rim, now: at(p, 'bot:m').r, mix: p.run(`S.glide.get('bot:m').mix`) }
}

test('full motion: a bot that comes to need you glides in from the rim (part way after 0.8 s)', async () => {
  const { rim, now } = await moveFromRim(false)
  assert.ok(now < rim - 10 && now > 10, `${now} of ${rim}`)
})

test('reduced motion: the same bot jumps to the middle, with no easing (only the field nudges it off the exact centre)', async () => {
  const { now, mix } = await moveFromRim(true)
  assert.equal(mix, 1)
  assert.ok(now < 2, `${now}`)
})

test('bad control: a glide that ignores reduced motion eases there too', async () => {
  const { rim, now } = await moveFromRim(true, (n, s) => (n === 'bots.js' ? s.replace('if (!prev || still) return', 'if (!prev) return') : s))
  assert.ok(now > 1 && now < rim)
})

test('glide: a change of place starts from where the bot is drawn and lands exactly on its target; still or a first sight jumps', () => {
  const a = B.glide(null, 'rim', { x: 100, y: 0 }, 0.1, false)
  assert.deepEqual([a.x, a.y], [100, 0])
  let g = B.glide(a, 'clearing', { x: 0, y: 0 }, 0.2, false)
  assert.ok(g.x < 100 && g.x > 0)
  for (let i = 0; i < 30; i++) g = B.glide(g, 'clearing', { x: 0, y: 0 }, 0.2, false)
  assert.deepEqual([g.x, g.y], [0, 0])
  assert.deepEqual([B.glide(a, 'clearing', { x: 0, y: 0 }, 0.01, true).x], [0])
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

// ---------------------------------------------------------------- labels and names keep clear (review of the 800 px shot, 2026-12-16)

const NAME_H = 15 // FONT_PLANET
// Over many clocks at both widths: [names that land on a bot's drawing, bot labels that land on a planet, frames looked at]
async function labelClashes(mutate?: (name: string, src: string) => string) {
  let names = 0
  let labels = 0
  for (const [w, h] of [[440, 900], [800, 1000]]) {
    const p = await loadPanel({ w, h, mutate })
    await p.snap(MIX())
    for (let t = 0; t < 900; t += 23) {
      p.frame(t)
      const r = p.run(`(() => {
        const box = (x, y, r) => [x - r, y - r, 2 * r, 2 * r]
        const hit = (a, q) => a[0] < q[0] + q[2] && a[0] + a[2] > q[0] && a[1] < q[1] + q[3] && a[1] + a[3] > q[1]
        const bots = S.bodies.filter(b => b.kind === 'bot' && b.where !== 'rim').map(b => box(scrX(b.x), scrY(b.y), rpx(OrbitBots.spanOf(b.bot.kind, b.botSize * b.scale))))
        const planets = S.bodies.filter(b => b.kind === 'planet').map(b => box(scrX(b.x), scrY(b.y), rpx(b.size)))
        let names = 0, labels = 0
        for (const b of S.bodies) {
          if (b.kind !== 'planet' || !(b.labA > 0.5)) continue
          const w = b.label.length * ${NAME_H} * 0.55 // the stand-in canvas measures 0.55 em a character
          const q = [b.lx - w / 2, b.ly - ${NAME_H}, w, ${NAME_H} + 4]
          if (bots.some(d => hit(q, d))) names++
        }
        for (const L of S.botLabs.values()) {
          const q = [L.x - L.pw / 2, L.y - 16, L.pw, L.ph]
          if (planets.some(d => hit(q, d))) labels++
        }
        return [names, labels]
      })()`) as number[]
      names += r[0]
      labels += r[1]
    }
  }
  return { names, labels }
}

test('a planet name never lands on a bot off the ring, out to its wing tips; a bot label keeps off the planets (two widths, 80 clocks)', async () => {
  const c = await labelClashes()
  assert.equal(c.names, 0, 'names under a bot')
  // one frame at 440 px has no clear spot within three rows of its bot, so the label takes the spot that covers least
  assert.ok(c.labels <= 1, `labels on a planet in ${c.labels} frames`)
})

test('bad controls: names that keep off only the hub, or labels that ignore planets, land on them', async () => {
  const hubOnly = await labelClashes((n, s) => (n === 'orbit.js' ? s.replace("r: b.kind === 'bot' ? rpx(OrbitBots.spanOf(b.bot.kind, b.botSize * (b.scale || 1))) : rpx(b.size) + 2", 'r: rpx(b.size) + 2') : s))
  assert.ok(hubOnly.names > 0)
  const noPlanets = await labelClashes((n, s) => (n === 'orbit.js' ? s.replace('const boxes = [...placed, ...badges, ...bodyBoxes(b)]', 'const boxes = [...placed, ...badges]') : s))
  assert.ok(noPlanets.labels > 10, `${noPlanets.labels}`)
})

// Real Orca shot, 2026-12-16: a bot's astronaut sat on the name of the planet it works by. The astronauts are in the rail now (concept 3);
// what sits by the planet is the cable's count badge, on the bot's busy ring, inside the wing span that names already keep off (a rule
// for the badge alone could not be made to fail at 440, 800 or 1920 px, so there is none; this test guards the outcome).
async function namesOnBadges(mutate?: (name: string, src: string) => string) {
  let n = 0
  for (const [w, h] of [[440, 900], [800, 1000], [1920, 1000]]) {
    const p = await loadPanel({ w, h, mutate })
    await p.snap(MIX())
    for (let t = 0; t < 900; t += 23) {
      p.frame(t)
      n += p.run(`(() => {
        const hit = (a, q) => a[0] < q[0] + q[2] && a[0] + a[2] > q[0] && a[1] < q[1] + q[3] && a[1] + a[3] > q[1]
        const badges = S.cableAt.map(c => [c.bx - BADGE_R, c.by - BADGE_R, 2 * BADGE_R, 2 * BADGE_R])
        let names = 0
        for (const b of S.bodies) {
          if (b.kind !== 'planet' || !(b.labA > 0.5)) continue
          const w = b.label.length * ${NAME_H} * 0.55
          const q = [b.lx - w / 2, b.ly - ${NAME_H}, w, ${NAME_H} + 4]
          if (badges.some(d => hit(q, d))) names++
        }
        return names
      })()`) as number
    }
  }
  return n
}

test('a planet name keeps off the cables\' count badges (three widths, 40 clocks each)', async () => {
  assert.equal(await namesOnBadges(), 0)
})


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

// Real Orca shot, 2026-12-16 (800 px): a big parked station beside a planet near the left edge was half off the panel, halo and all.
// A parked bot keeps its whole drawing inside the canvas: out to its wing tips (spanOf) and, while it works, to the edge of its halo
// sprite (bots.js drawBot: the busy ring r0, the halo 2.6 r0 at its 1.08 breathing peak). Worked out here from the drawing's numbers, not
// from the panel's own helper, so a wrong helper cannot pass itself.
const drawnPx = (kind: string, sizePx: number, working: boolean, spanPx: number) =>
  Math.max(spanPx, working ? Math.ceil(Math.max(16, sizePx * (kind === 'station' ? 1.25 : 2.1)) * 2.6) * 1.08 : 0)
// One bot parked by each fixture planet (stations big and small, one satellite, one idle with a worker out), so some planet is near an
// edge at most clocks.
const PARKED_ALL = () => {
  const planets = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta']
  return bareSky(planets.map((k, i) => ({
    ...botRow('k' + k, 'Parked ' + k, i === 3 ? 'satellite' : 'station', i === 5 ? 'idle' : 'working', [astro('w' + k, 'p:p-' + k)]),
    chats: i % 2 ? 60 : 6
  })))
}
// Over the label sweep (two widths, 80 clocks): [frames with a parked bot past an edge, the worst overflow in px, parked bots seen].
async function parkedOffCanvas(mutate?: (name: string, src: string) => string) {
  let frames = 0
  let worst = 0
  let seen = 0
  for (const [w, h] of [[440, 900], [800, 1000]]) {
    const p = await loadPanel({ w, h, mutate })
    await p.snap(PARKED_ALL())
    for (let t = 0; t < 900; t += 23) {
      p.frame(t)
      const r = JSON.parse(p.run(`JSON.stringify(S.bodies.filter(b => b.kind === 'bot' && b.where === 'park').map(b => ({
        x: scrX(b.x), y: scrY(b.y), kind: b.bot.kind, working: b.bot.state === 'working',
        size: b.botSize * sxOf() * b.scale, span: rpx(OrbitBots.spanOf(b.bot.kind, b.botSize * b.scale))
      })))`)) as Array<{ x: number; y: number; kind: string; working: boolean; size: number; span: number }>
      seen += r.length
      let off = 0
      for (const b of r) {
        const e = drawnPx(b.kind, b.size, b.working, b.span)
        off = Math.max(off, e - b.x, b.x + e - w, e - b.y, b.y + e - h)
      }
      if (off > 0.5) frames++
      worst = Math.max(worst, off)
    }
  }
  return { frames, worst, seen }
}

test('a parked bot stays inside the panel, wings and halo included (two widths, 80 clocks)', async () => {
  const r = await parkedOffCanvas()
  assert.ok(r.seen >= 600, `only ${r.seen} parked bots looked at`)
  assert.equal(r.frames, 0, `parked bot off the canvas in ${r.frames} frames, by up to ${r.worst.toFixed(1)} px`)
})

test('bad control: parking against the old round limit on the hit radius puts parked bots past the edge', async () => {
  const r = await parkedOffCanvas((n, s) => (n === 'orbit.js' ? s.replace(PARK_FITS, PARK_ROUND) : s))
  assert.ok(r.frames > 0 && r.worst > 5, `${r.frames} frames, ${r.worst}`)
})
const PARK_FITS = 'OrbitBots.parkSpot({ x: p.x, y: p.y, r: p.size }, reach, over, room)'
const PARK_ROUND = 'OrbitBots.parkSpot({ x: p.x, y: p.y, r: p.size }, reach, (x, y) => Math.hypot(x, y) + reach - (REACH + 12), room)' // before: a circle round the middle, the hit radius only

test('parkSpot: the outer side when it fits; by a wall, the smallest swing round the planet that clears it; nothing round it, a step out; nothing fits, the least over', () => {
  const p = { x: -50, y: 0, r: 5 }
  const d = 5 + 4 + 3
  const out = B.parkSpot(p, 4, () => 0, 3) // room everywhere: straight out
  assert.ok(Math.abs(out.x + 62) < 1e-9 && Math.abs(out.y) < 1e-9)
  const wall = (x: number) => -55 - x // the panel's left edge at x = -55
  const s = B.parkSpot(p, 4, wall, 3)
  assert.ok(wall(s.x) <= 0, `still past the wall at ${s.x}`)
  assert.ok(Math.abs(Math.hypot(s.x - p.x, s.y - p.y) - d) < 1e-9, 'still beside the planet')
  assert.ok(s.x < p.x, `swung further than it had to (${s.x})`) // -55 is left of the planet: a swing short of the free side does
  const least = B.parkSpot(p, 4, (x: number) => 100 + x, 3) // never fits: the spot furthest left, on the furthest step out, is the least over
  assert.ok(Math.abs(least.x - (p.x - d - B.PARK_STEPS * 4)) < 1e-9)
  // nothing clear by the planet: it steps a reach further out, on the outer side
  const ring = B.parkSpot(p, 4, (x: number, y: number) => d + 2 - Math.hypot(x - p.x, y - p.y), 3)
  assert.ok(Math.abs(ring.x - (p.x - d - 4)) < 1e-9 && Math.abs(ring.y) < 1e-9, JSON.stringify(ring))
})
