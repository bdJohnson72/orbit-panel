// Concept 3 in the real panel (helpers/panel-vm.ts): on a big monitor the system fills the left and the "Out working" rail docks on the
// right; in the sidebar the rail waits behind a toggle. Workers are rows in the rail, never astronauts in the sky; the sky shows one cable
// per busy bot with a count, and a person's own agents sit on the far side of the planet from that cable. Each rule has a bad control.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'

import { cluttered } from './helpers/cluttered.ts'
import { loadPanel, type Panel } from './helpers/panel-vm.ts'

type Mutate = (name: string, src: string) => string
const edit = (file: string, from: string, to: string): Mutate => (name, src) => {
  if (name !== file) return src
  assert.ok(src.includes(from), `mutation target missing in ${file}: ${from}`)
  return src.replace(from, to)
}

async function sky(w: number, h: number, mutate?: Mutate): Promise<Panel> {
  const p = await loadPanel({ w, h, mutate })
  await p.snap(cluttered())
  p.frame(40)
  return p
}
const BIG = [1920, 1000] as const
const SIDE = [440, 900] as const
const json = (p: Panel, code: string) => JSON.parse(p.run(`JSON.stringify(${code})`))

// ---------------------------------------------------------------- the big monitor

test('big monitor: the rail docks on the right, and every planet, bot and planet name stays in the system box left of it (40 clocks)', async () => {
  const p = await sky(...BIG)
  assert.equal(p.run('S.docked'), true)
  assert.equal(p.run(`$('rail').hidden`), false)
  const sw = p.run('S.w - S.railW') as number
  assert.ok(sw > 1920 * 0.6 && sw < 1920 * 0.76, `${sw}`)
  for (let t = 0; t < 900; t += 23) {
    p.frame(t)
    const out = json(p, `S.bodies.filter(b => b.kind === 'planet' || (b.kind === 'bot' && b.where !== 'rim')).flatMap(b => {
      const x = scrX(b.x), r = b.kind === 'planet' ? rpx(b.size) : OrbitBots.drawnReachOf(b.bot.kind, b.botSize * b.scale, sxOf(), OrbitBots.isBusy(b.bot.state)) * sxOf()
      const bad = []
      if (x + r > ${sw} + 0.5 || x - r < -0.5) bad.push(b.id + ' at ' + Math.round(x) + '±' + Math.round(r))
      if (b.kind === 'planet' && b.labA > 0.02) { const tw = b.label.length * FONT_PLANET * 0.55; if (b.lx + tw / 2 > ${sw} + 0.5) bad.push(b.id + ' name') }
      return bad
    })`)
    assert.deepEqual(out, [], `t=${t}`)
  }
})

test('big monitor at the 50 degree view: the tipped system fills its box top to bottom (bezel over 85% of the half-height); bad control: the old short-side fit leaves it under 60%', async () => {
  const fillOf = (p: Panel) => p.run('ryOf(REACH) / (S.h / 2)') as number
  assert.ok(fillOf(await sky(...BIG)) > 0.85, `${fillOf(await sky(...BIG))}`)
  const shortSide: Mutate = (name, src) => (name === 'rail.js' ? edit('rail.js', 'if (tall >= 1 || !landscape) {', 'if (true) {')(name, src) : src)
  const old = await sky(...BIG, shortSide)
  assert.ok(fillOf(old) < 0.6, `${fillOf(old)}`)
})

// ---------------------------------------------------------------- workers: the rail, not the sky

test('no worker is an astronaut in the sky: each busy bot draws one cable to its planet with its live count on a badge', async () => {
  const p = await sky(...BIG)
  assert.deepEqual(json(p, `S.bodies.filter(b => b.kind === 'astro').length`), 0)
  assert.deepEqual(json(p, `S.cables.map(c => [c.bot, c.planet, c.n])`), [
    ['lead', 'p:p-1', 2],
    ['sales', 'p:p-3', 3]
  ])
  p.log.length = 0
  p.frame(41)
  const texts = p.log.filter((c) => c[0] === 'fillText').map((c) => c[1])
  assert.ok(texts.includes('2') && texts.includes('3'), 'the two count badges')
})

test('the rail: one card per busy project, one row per worker at its own spot; a click on a row focuses that worker', async () => {
  const p = await sky(...BIG)
  const rows = json(p, `[...S.railRows.entries()].map(([id, el]) => [id, el.style.top, el.dataset.card])`) as string[][]
  assert.deepEqual(rows.map((r) => r[0]).sort(), ['l1', 'l2', 's1', 's2', 's3'])
  const spots = rows.map((r) => r[2] + '@' + r[1])
  assert.equal(new Set(spots).size, spots.length, `two rows share a spot: ${spots}`)
  assert.match(p.run(`$('status').textContent`), /5 workers out/)
  p.run(`S.railRows.get('s2').fire('click', {})`)
  await new Promise((r) => setImmediate(r))
  assert.deepEqual(JSON.parse(JSON.stringify(p.posted.filter(([n]) => n === 'orbit.focus').pop())), ['orbit.focus', { terminalId: 'term-s2' }])
})

// A worker with no terminal pane still takes you to it: its workspace (where its chat tab is) when Orbit knows one, otherwise its bot's
// chat; a workspace Orca no longer lists falls back to the bot's chat too. The row's hint says which before the click.
async function noPane(mutate?: Mutate, reveal: { opened: boolean } = { opened: true }) {
  const s = cluttered()
  const sales = s.bots.find((b: any) => b.id === 'sales')
  sales.astronauts[1].terminalId = null // s2: a chat worker in its own workspace
  sales.astronauts[2].terminalId = null // s3: a chat worker Orbit has no workspace for
  sales.astronauts[2].workspaceId = ''
  const p = await loadPanel({ w: BIG[0], h: BIG[1], mutate })
  p.run(`orca.plugin.request = ((req) => async (n, d) => n === 'orbit.reveal' ? (await req(n, d), ${JSON.stringify(reveal)}) : req(n, d))(orca.plugin.request)`)
  await p.snap(s)
  p.frame(40)
  const click = async (id: string) => {
    p.posted.length = 0
    p.run(`S.railRows.get('${id}').fire('click', {})`)
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r))
    return JSON.parse(JSON.stringify(p.posted.filter(([n]) => n.startsWith('orbit.') && n !== 'orbit.snapshot')))
  }
  const hint = (id: string) => p.run(`S.railRows.get('${id}').title`) as string
  return { p, click, hint }
}
test('rail, no terminal pane: the click shows the worker\'s workspace, or else opens its bot\'s chat; the row\'s hint says which', async () => {
  const { p, click, hint } = await noPane()
  assert.match(hint('s1'), /terminal pane/)
  assert.match(hint('s2'), /workspace/)
  assert.match(hint('s3'), /Sales operations's chat/)
  assert.deepEqual(await click('s1'), [['orbit.focus', { terminalId: 'term-s1' }]])
  assert.deepEqual(await click('s2'), [['orbit.reveal', { workspaceId: 'ws-s2' }]])
  assert.match(p.run(`$('rail-note').textContent`), /workspace/)
  assert.deepEqual(await click('s3'), [['orbit.bot.open', { id: 'sales' }]])
  assert.match(p.run(`$('rail-note').textContent`), /Sales operations's chat/)
})
test('rail, no terminal pane: a workspace Orca does not show falls back to the bot\'s chat', async () => {
  const { click } = await noPane(undefined, { opened: false })
  assert.deepEqual(await click('s2'), [['orbit.reveal', { workspaceId: 'ws-s2' }], ['orbit.bot.open', { id: 'sales' }]])
})
test('bad control: a rail that only says "no terminal pane" for a worker with no workspace (caught)', async () => {
  const { click } = await noPane(edit('orbit.js', 'return openWorkerBot(w)', "return void ($('rail-note').textContent = w.label + ' has no terminal pane to focus.')"))
  assert.notDeepEqual(await click('s3'), [['orbit.bot.open', { id: 'sales' }]])
})

test('bad control: rows laid out without their index land on one spot (caught)', async () => {
  const p = await sky(...BIG, edit('rail.js', 'y: y + CARD_HEAD + i * ROW_H', 'y: y + CARD_HEAD'))
  const spots = (json(p, `[...S.railRows.values()].map(el => el.dataset.card + '@' + el.style.top)`) as string[])
  assert.ok(new Set(spots).size < spots.length)
})

test('bad control: a rail keyed by bot misses workers (caught)', async () => {
  const p = await sky(...BIG, edit('rail.js', "c.workers.push({", "if (!c.workers.some((w) => w.bot === b.name)) c.workers.push({"))
  assert.notDeepEqual((json(p, `[...S.railRows.keys()]`) as string[]).sort(), ['l1', 'l2', 's1', 's2', 's3'])
})

// ---------------------------------------------------------------- agents away from the cable

// For each planet with a cable, the least angle between the cable's direction and any of its own agents, over 40 clocks.
function closest(p: Panel): number {
  let least = Math.PI
  for (let t = 0; t < 900; t += 23) {
    p.frame(t)
    least = Math.min(least, p.run(`Math.min(...S.cables.flatMap(c => {
      const pl = S.byId.get(c.planet), bot = S.byId.get('bot:' + c.bot)
      const toward = Math.atan2(bot.y - pl.y, bot.x - pl.x)
      return S.bodies.filter(b => b.kind === 'moonlet' && rootOf(b) === pl).map(b => {
        const d = Math.abs(Math.atan2(b.y - pl.y, b.x - pl.x) - toward) % (2 * Math.PI)
        return Math.min(d, 2 * Math.PI - d)
      })
    }))`) as number)
  }
  return least
}
test('a busy planet keeps its own agents on the side away from the bot cable (2 and 3 agents, 40 clocks)', async () => {
  const p = await sky(...BIG)
  assert.ok(closest(p) > Math.PI / 2, `${closest(p)}`)
})
test('bad control: agents left on their orbit wander under the cable', async () => {
  const p = await sky(...BIG, edit('orbit.js', 'if (away.size) awayFromCables(away)', ''))
  assert.ok(closest(p) < Math.PI / 2)
})

// ---------------------------------------------------------------- the sidebar

test('sidebar (440 px): the rail waits behind a toggle that names the count, and opens over the sky', async () => {
  const p = await sky(...SIDE)
  assert.equal(p.run('S.docked'), false)
  assert.equal(p.run(`$('rail').hidden`), true)
  assert.equal(p.run(`$('rail-btn').hidden`), false)
  assert.match(p.run(`$('rail-btn').textContent`), /5/)
  p.run(`$('rail-btn').fire('click', {})`)
  assert.equal(p.run(`$('rail').hidden`), false)
  assert.equal((json(p, `[...S.railRows.keys()]`) as string[]).length, 5)
  p.run(`$('rail-btn').fire('click', {})`)
  assert.equal(p.run(`$('rail').hidden`), true)
})

// ---------------------------------------------------------------- legend and sky

test('the legend names workers, agents and subagent moons in words', () => {
  const html = readFileSync(new URL('../panel/index.html', import.meta.url), 'utf8')
  const t = (/<footer id="legend">([\s\S]*?)<\/footer>/.exec(html)?.[1] ?? '').replace(/<[^>]+>/g, ' ')
  for (const w of ['agent', 'subagent moon', 'worker', 'away from home', 'bound to']) assert.ok(t.includes(w), `${w} in ${t}`)
})

test('no large soft glow stars in the sky (they read as moons at this size)', async () => {
  const p = await sky(...BIG)
  assert.equal(p.run('back.near'), undefined)
})

// The first real shot (2026-12-18, 1599 px): a parked bot sat so close to its planet that the cable was a stub and its badge sat on the
// bot's hub, touching the planet. The badge sits on the bot's busy ring where the cable leaves it (the Designer's mock), and bare cable
// shows between the badge and the planet.
async function badgeFaults(w: number, h: number, mutate?: Mutate): Promise<{ onPlanet: number; offRing: number }> {
  const p = await sky(w, h, mutate)
  let onPlanet = -Infinity
  let offRing = 0
  for (let t = 0; t < 900; t += 23) {
    p.frame(t)
    const r = p.run(`S.cableAt.map(c => {
      const ring = OrbitBots.keepOf(c.o.bot.kind, c.o.botSize * c.o.scale, sxOf()) / 1.2 * sxOf()
      return [rpx(c.p.size) + BADGE_R + 4 - Math.hypot(c.bx - scrX(c.p.x), c.by - scrY(c.p.y)), Math.abs(Math.hypot(c.bx - scrX(c.o.x), c.by - scrY(c.o.y)) - ring)]
    })`) as number[][]
    for (const [a, b] of r) {
      onPlanet = Math.max(onPlanet, a)
      offRing = Math.max(offRing, b)
    }
  }
  return { onPlanet, offRing }
}
test('a cable badge sits on its bot ring, with bare cable between it and the planet (1920 and 440 px, 40 clocks)', async () => {
  for (const [w, h] of [BIG, SIDE]) {
    const f = await badgeFaults(w, h)
    assert.ok(f.onPlanet <= 0 && f.offRing < 1e-6, `${w}: ${JSON.stringify(f)}`)
  }
})
test('bad controls: the old room (an astronaut height) runs the badge into the planet; a badge half way along leaves the ring', async () => {
  assert.ok((await badgeFaults(...BIG, edit('orbit.js', CABLE_ROOM, 'return OrbitBots.ASTRO_OUT + (ASTRO_PX * 1.2) / u'))).onPlanet > 0)
  assert.ok((await badgeFaults(...BIG, edit('orbit.js', 'bx: ox + ux * ring, by: oy + uy * ring', 'bx: (hx + ex) / 2, by: (hy + ey) / 2'))).offRing > 1)
})
const CABLE_ROOM = 'return Math.max(OrbitBots.ASTRO_OUT + (ASTRO_PX * 1.2) / u, need - p.size - b.hit0 * scale)'

// ---------------------------------------------------------------- a quiet sky with no bots

test('bots on with no bots (no orca CLI, or none made yet): no rail and no "Out working" button, at 1920 or in the sidebar; control: one bot brings the rail back', async () => {
  for (const [w, h] of [BIG, SIDE]) {
    const p = await loadPanel({ w, h })
    const s = cluttered()
    s.bots = []
    s.settings.bots = true
    await p.snap(s)
    p.frame(40)
    assert.deepEqual([p.run('S.docked'), p.run(`$('rail').hidden`), p.run(`$('rail-btn').hidden`)], [false, true, true], `${w}`) // bad control: the old panel docked an empty rail
  }
  const p = await sky(...BIG)
  assert.equal(p.run(`$('rail').hidden`), false)
})
