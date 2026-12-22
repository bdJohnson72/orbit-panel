// Everyone on the rim (design concept 2, picked 2026-12-20; it reverses round 3 C's clearing). Every unbound bot keeps one seat on
// the outer rim, evenly spaced, at three quarters of the old rim size and with no label. A bot that needs you stays in its seat and
// gets the steady amber ring, so nothing moves into the centre and the sky never reshuffles. No needs-you pills anywhere: the edge tab
// and the drawer carry the words. Hovering a bot that needs you shows one card; a click opens its item in the drawer and keeps you in
// Orbit. A bound bot stays docked; a bot with workers out keeps its cable and gets the ring too. Each rule has a bad control: the same
// check against a copy of the panel with the rule undone (today's centre pile-up) goes red.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { cluttered } from './helpers/cluttered.ts'
import { loadPanel, type Panel } from './helpers/panel-vm.ts'

type Mutate = (name: string, src: string) => string
const edit = (file: string, from: string, to: string): Mutate => (name, src) => {
  if (name !== file) return src
  assert.ok(src.includes(from), `mutation target missing in ${file}: ${from}`)
  return src.split(from).join(to)
}

const NOW = 1_000_000_000
const astro = (id: string, planet: string) => ({ id, label: 'item ' + id, state: 'working', since: NOW - 60_000, workspaceId: 'ws-' + id, planet, project: planet.slice(2), terminalId: 'term-' + id })
const bot = (id: string, name: string, kind: string, state: string, astronauts: unknown[] = [], projects: unknown[] = []) => ({ id, name, kind, agent: 'claude', purpose: 'stub', chats: kind === 'station' ? 6 : 1, lastActivityAt: NOW - 3 * 3_600_000, state, since: NOW - (2 * 3_600_000 + 5 * 60_000), chat: 'c-' + id, workers: [], subs: [], astronauts, projects })
const NAMES = ['Lead', 'Desk', 'Watch', 'Guide', 'Keeper', 'Painter', 'Counter', 'Garden', 'Ops', 'Teacher', 'Builder', 'Seller', 'Medic', 'Scout', 'Clerk']

/** 15 unbound bots on the cluttered shot's sky; `need` of them need you, the 7th (Counter) with one worker out on a planet. */
function fifteen(need: number) {
  const s: any = cluttered()
  s.bots = NAMES.map((n, i) => bot('k' + i, n, i % 2 ? 'satellite' : 'station', i < need ? 'needs-you' : 'idle', i === 6 ? [astro('q1', 'p:p-4')] : []))
  return s
}
const waitOf = (botId: string, name: string, prompt: string) => ({ key: botId + ':u:e', botId, bot: name, number: 3, title: 'An item of ' + name, since: NOW - 2 * 3_600_000, sent: {}, note: null, questions: [{ prompt, options: ['Yes', 'No'], rec: 0 }] })

type Bot = { id: string; where: string; state: string; x: number; y: number; reach: number; ang: number; u: number }
/** Each bot this frame: its place, its screen spot, how far its drawing reaches on screen (wings, and the needs-you ring with its dot). */
const bots = (p: Panel): Bot[] =>
  JSON.parse(p.run(`JSON.stringify(S.bodies.filter(b => b.kind === 'bot').map(b => {
    const u = sxOf()
    const sz = b.botSize * (b.scale || 1)
    const wings = OrbitBots.spanOf(b.bot.kind, sz) * u
    const r0 = Math.max(16, sz * u * (b.bot.kind === 'station' ? 1.25 : 2.1))
    const ring = b.bot.state === 'needs-you' ? r0 + Math.max(3, r0 * 0.16) : 0
    return { id: b.id, where: b.where, state: b.bot.state, x: scrX(b.x), y: scrY(b.y), reach: Math.max(wings, ring), ang: Math.atan2(b.y, b.x), u: b.scale }
  }))`))

const WIDTHS: Array<[number, number]> = [[1920, 1080], [800, 1000]]
/** Every frame of a sweep (both widths, 40 clocks): each bot as above. */
async function sweep(need: number, mutate?: Mutate) {
  const out: Array<{ w: number; t: number; bots: Bot[] }> = []
  for (const [w, h] of WIDTHS) {
    const p = await loadPanel({ w, h, now: NOW, mutate })
    await p.snap(fifteen(need))
    for (let t = 0; t < 900; t += 23) {
      p.frame(t)
      out.push({ w, t, bots: bots(p) })
    }
  }
  return out
}
/** The worst overlap of two bots' drawings in a sweep, in px (0: none touch). */
function worstOverlap(frames: Awaited<ReturnType<typeof sweep>>) {
  let worst = 0
  let where = ''
  for (const f of frames) {
    for (let i = 0; i < f.bots.length; i++) for (let j = i + 1; j < f.bots.length; j++) {
      const a = f.bots[i]
      const b = f.bots[j]
      const o = a.reach + b.reach - Math.hypot(a.x - b.x, a.y - b.y)
      if (o > worst) (worst = o), (where = `${f.w} px, t ${f.t}: ${a.id} (${a.where}) and ${b.id} (${b.where})`)
    }
  }
  return { worst, where }
}
// every bot not in its rim seat, but Counter (k6), whose worker is out: it stays parked by that planet with its cable
const offRim = (frames: Awaited<ReturnType<typeof sweep>>) => frames.flatMap((f) => f.bots.filter((b) => b.where !== (b.id === 'bot:k6' ? 'park' : 'rim')).map((b) => `${f.w} px: ${b.id} ${b.state} in ${b.where}`))

// the old rule (round 3 C): a bot that needs you leaves its seat for the middle of the sky (here the ring round the middle, which is
// what is left of the clearing)
const CENTRE = edit('bots.js', "    if (liveAstronauts(bot).length > 0) return 'parked'", "    if (bot.state === 'needs-you') return 'around'\n    if (liveAstronauts(bot).length > 0) return 'parked'")

test('15 unbound bots, 10 needing you: every one keeps its rim seat at 1920 and at 800, at every clock; none goes to the centre', async () => {
  const frames = await sweep(10)
  assert.deepEqual(offRim(frames), [])
  for (const f of frames) for (const b of f.bots.filter((x) => x.where === 'rim')) assert.ok(Math.abs(b.u - 0.375) < 1e-9, `${b.id} drawn at ${b.u} of its size, not three quarters of the old half`)
})

test('15 unbound bots, 10 needing you: no two bots overlap at 1920 or at 800, at any clock', async () => {
  const r = await sweep(10)
  const o = worstOverlap(r)
  assert.equal(o.worst, 0, `overlap ${o.worst.toFixed(1)} px at ${o.where}`)
})

test('bad control: today\'s centre (needs you -> the clearing) takes 10 bots off the rim and piles them up in the middle', async () => {
  const frames = await sweep(10, CENTRE)
  assert.ok(offRim(frames).length > 0)
  assert.ok(worstOverlap(frames).worst > 0, 'the centre pile-up overlaps')
})

test('bad control: rim bots that each keep their own orbit period (today) drift into each other', async () => {
  const frames = await sweep(10, edit('orbit.js', 'T: OrbitBots.RIM_T,', 'T: it.T,'))
  assert.ok(worstOverlap(frames).worst > 0)
})

test('evenly spaced: 15 seats one fifteenth of a turn apart, and the same seats whether 0 or 10 of them need you (nothing reshuffles)', async () => {
  for (const [w, h] of WIDTHS) {
    const spots: Bot[][] = []
    for (const need of [0, 10]) {
      const p = await loadPanel({ w, h, now: NOW })
      await p.snap(fifteen(need))
      p.frame(300)
      spots.push(bots(p))
    }
    // every rim bot sits a whole number of fifteenths of a turn from the first (Counter's seat is empty while it is parked)
    const rim = spots[1].filter((b) => b.where === 'rim')
    assert.equal(rim.length, 14)
    const step = (2 * Math.PI) / 15
    for (const b of rim) {
      const k = (b.ang - rim[0].ang) / step
      assert.ok(Math.abs(k - Math.round(k)) < 1e-6, `${w} px: ${b.id} is ${k} seats from the first`)
    }
    assert.equal(new Set(rim.map((b) => Math.round((((b.ang - rim[0].ang) / step) % 15) + 15) % 15)).size, 14, 'one bot per seat')
    for (const b of spots[1]) {
      const a = spots[0].find((x) => x.id === b.id)!
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-6, `${w} px: ${b.id} moved ${Math.hypot(a.x - b.x, a.y - b.y)} px when it came to need you`)
    }
  }
})

test('bad control: with today\'s centre, a bot that comes to need you leaves its seat', async () => {
  const p0 = await loadPanel({ w: 800, h: 1000, now: NOW, mutate: CENTRE })
  await p0.snap(fifteen(0))
  p0.frame(300)
  const p1 = await loadPanel({ w: 800, h: 1000, now: NOW, mutate: CENTRE })
  await p1.snap(fifteen(10))
  p1.frame(300)
  const a = bots(p0).find((b) => b.id === 'bot:k0')!
  const b = bots(p1).find((b) => b.id === 'bot:k0')!
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 50)
})

test('no needs-you pills: a bot that needs you has no label; the one with a worker out stays parked with its cable, its "1 worker out" label and the ring', async () => {
  const p = await loadPanel({ w: 1920, h: 1080, now: NOW })
  await p.snap(fifteen(10))
  p.run(`(() => { const real = OrbitBots.drawBot; globalThis.__st = {}; OrbitBots.drawBot = (g, o) => (globalThis.__st[Math.round(o.x) + ',' + Math.round(o.y)] = o.state, real(g, o)) })()`)
  p.frame(40)
  const labs: Array<[string, string]> = JSON.parse(p.run(`JSON.stringify([...S.botLabs.entries()].map(([id, L]) => [id, L.txt]))`))
  assert.ok(!labs.some(([, t]) => /needs you/.test(t)), JSON.stringify(labs))
  assert.deepEqual(labs, [['bot:k6', 'Counter · 1 worker out']])
  assert.deepEqual(JSON.parse(p.run(`JSON.stringify(S.cables.map(c => c.bot))`)), ['k6'])
  const q = bots(p).find((b) => b.id === 'bot:k6')!
  assert.equal(q.where, 'park')
  assert.equal(p.run(`__st[${JSON.stringify(Math.round(q.x) + ',' + Math.round(q.y))}]`), 'needs-you', 'drawn with the amber ring')
})

test('bad control: a label for every busy bot (today) puts a needs-you pill on the sky', async () => {
  const busy = edit('orbit.js', "const busy = b.bot.state === 'working'\n", "const busy = b.bot.state === 'working' || b.bot.state === 'needs-you'\n")
  const words = edit('orbit.js', "head + ' · working'", "head + ' · ' + (b.bot.state === 'needs-you' ? 'needs you' : 'working')")
  const p = await loadPanel({ w: 1920, h: 1080, now: NOW, mutate: (n, src) => words(n, busy(n, src)) })
  await p.snap(fifteen(10))
  p.frame(40)
  assert.ok(p.run(`[...S.botLabs.values()].some(L => /needs you/.test(L.txt))`))
})

test('a bound bot that needs you stays docked by its planet, with no pill: its plain name and the amber ring', async () => {
  const s = fifteen(10)
  s.bots[0].projects = [{ id: 'p-4', name: 'Notes', planet: 'p:p-4' }]
  const p = await loadPanel({ w: 1920, h: 1080, now: NOW })
  await p.snap(s)
  p.frame(40)
  assert.equal(bots(p).find((b) => b.id === 'bot:k0')!.where, 'dock')
  assert.equal(p.run(`S.botLabs.get('bot:k0').txt`), 'Lead')
  assert.equal(p.run(`S.botLabs.get('bot:k0').plain`), true)
})

// ---------------------------------------------------------------- the card and the click

async function withWaits(mutate?: Mutate, s = fifteen(10)) {
  const p = await loadPanel({ w: 1920, h: 1080, now: NOW, mutate })
  await p.snap({ ...s, decide: { on: true, readOnly: false, items: [waitOf('k2', 'Watch', 'Roll back the 02:10 deploy or hold?'), waitOf('k4', 'Keeper', 'Keep the old notes?')] }, sources: { down: null } })
  p.frame(40)
  return p
}
const hhmm = (ms: number) => { const d = new Date(ms); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') }
const cardText = (p: Panel) => String(p.run(`card.innerHTML`)).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

test('hover a bot that needs you: one card with its name, "1 waiting · <age>", its question, "not bound to a project · idle since HH:MM", "click: open it in the drawer"', async () => {
  const p = await withWaits()
  p.run(`holdHover({ name: 'Watch' })`)
  const t = cardText(p)
  assert.match(t, /^Watch /)
  assert.ok(t.includes('1 waiting · 2h 0m'), t) // its item's age, as the drawer says it
  assert.ok(t.includes('Roll back the 02:10 deploy or hold?'), t)
  assert.ok(t.includes('not bound to a project · idle since ' + hhmm(NOW - 3 * 3_600_000)), t)
  assert.ok(t.includes('click: open it in the drawer'), t)
})

test('hover a bound bot that needs you: the card names its project in place of "not bound to a project"', async () => {
  const s = fifteen(10)
  s.bots[2].projects = [{ id: 'p-4', name: 'Notes', planet: 'p:p-4' }]
  const p = await withWaits(undefined, s)
  p.run(`holdHover({ name: 'Watch' })`)
  const t = cardText(p)
  assert.ok(t.includes('Notes · idle since ' + hhmm(NOW - 3 * 3_600_000)), t)
  assert.ok(!t.includes('not bound'), t)
})

const clickBot = async (p: Panel, id: string) => {
  const at = p.run(`(() => { const b = S.byId.get(${JSON.stringify(id)}); return { x: scrX(b.x), y: scrY(b.y) } })()`)
  await p.click(p.run('cv'), at)
}
test('a click on a bot that needs you opens its item in the drawer (focused, a full card) and keeps you in Orbit: no chat opens', async () => {
  const p = await withWaits()
  await clickBot(p, 'bot:k4')
  assert.equal(p.run(`$('decide')`).hidden, false)
  assert.equal(p.run('decideUi.focus'), 'k4:u:e')
  assert.deepEqual(p.posted.filter(([n]) => n === 'orbit.bot.open' || n === 'orbit.focus'), [])
})

test('bad control: a click that opens the bot\'s chat (today) leaves Orbit and the drawer stays shut', async () => {
  const p = await withWaits(edit('orbit.js', 'const wait = botWait(b.bot)', 'const wait = null'))
  await clickBot(p, 'bot:k4')
  assert.equal(p.run(`$('decide')`).hidden, true)
  assert.equal(p.posted.filter(([n]) => n === 'orbit.bot.open').length, 1)
})

test('a click on an idle bot (no item in the drawer) still opens its chat, as before', async () => {
  const p = await withWaits()
  await clickBot(p, 'bot:k12')
  assert.deepEqual(p.posted.filter(([n]) => n === 'orbit.bot.open').map(([, d]) => (d as any).id), ['k12'])
})

// A working bot with no workers out keeps its rim seat too (2026-12-21): a chat-only turn used to drift it to the small ring round the
// middle (AROUND_R). Only workers out (parked) or a home (docked) take a bot off the rim. Its bad control is that old rule.
const AROUND = edit('bots.js', "    if (liveAstronauts(bot).length > 0) return 'parked'\n    return 'rim'", "    if (liveAstronauts(bot).length > 0) return 'parked'\n    if (bot.state === 'working') return 'around'\n    return 'rim'")
/** fifteen(0) with the first `n` bots working in their own chat, no workers out. */
function working(n: number) {
  const s = fifteen(0)
  for (let i = 0; i < n; i++) s.bots[i].state = 'working'
  return s
}
async function seats(state: any, mutate?: Mutate, w = 800, h = 1000) {
  const p = await loadPanel({ w, h, now: NOW, mutate })
  await p.snap(state)
  p.frame(300)
  return bots(p)
}

test('a working bot with no workers keeps its rim seat at 1920 and 800, in the same spot it held when idle (nothing drifts to the centre)', async () => {
  for (const [w, h] of WIDTHS) {
    const idle = await seats(working(0), undefined, w, h)
    const busy = await seats(working(3), undefined, w, h)
    for (const id of ['bot:k0', 'bot:k1', 'bot:k2']) {
      const a = idle.find((b) => b.id === id)!
      const b = busy.find((b) => b.id === id)!
      assert.equal(b.state, 'working')
      assert.equal(b.where, 'rim', `${w} px: ${id} working went to ${b.where}`)
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-6, `${w} px: ${id} moved ${Math.hypot(a.x - b.x, a.y - b.y).toFixed(1)} px when it started working`)
      assert.ok(Math.abs(b.u - 0.375) < 1e-9, `${w} px: ${id} drawn at ${b.u}, not the rim size`)
    }
  }
})

test('bad control: with the old rule (working, no workers -> round the middle), a working bot leaves its seat for the small ring', async () => {
  const idle = await seats(working(0), AROUND)
  const busy = await seats(working(3), AROUND)
  const a = idle.find((b) => b.id === 'bot:k0')!
  const b = busy.find((b) => b.id === 'bot:k0')!
  assert.equal(b.where, 'around')
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 50)
})
