// Which orbit the panel draws each project on, read from the frame itself: how far out each planet is drawn against the orbits drawn round
// the star. The most used project is on the inner orbit, and a planet keeps its orbit all day: over snapshots, a hidden project, a new one,
// a scoreboard filter and a restart. Then the skies out of the ordinary: one project alone, no history yet, a project set as the sun, no
// bots, a resize across 800 px. The day's order itself is worked out in the worker (orbits-order.test.ts).
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { dotFaults } from './helpers/dot-faults.ts'
import { at, edit, type Mutate } from './helpers/layout-panels.ts'
import { NOW } from './helpers/layout-sky.ts'
import { faults } from './helpers/overlap.ts'
import { loadPanel, type Panel } from './helpers/panel-vm.ts'
import { seatSky } from './helpers/seat-sky.ts'

const WIDTHS: [number, number][] = [[440, 900], [800, 1000], [1600, 1000]]
const CLOCKS = [0, 97, 301.5, 640]
const json = (p: Panel, code: string) => JSON.parse(p.run(`JSON.stringify(${code})`))
const nameOf = (s: any, id: string) => s.planets.find((q: any) => q.id === id).name

// The day's order: Prism most used, then Hub and Repo one, which the sky lists sixth, second and eighth by name.
const USED = ['p-5', 'p-1', 'p-7']
const daySky = (n = 12): any => {
  const s = seatSky(n)
  const ids = s.planets.map((p: any) => p.id)
  const first = USED.filter((id) => ids.includes(id))
  s.orbits = { order: [...first, ...ids.filter((id: string) => !first.includes(id))], of: n }
  return s
}
async function load(s: any, w = 1600, h = 1000, mutate?: Mutate) {
  const p = await loadPanel({ w, h, now: NOW, mutate })
  await p.snap(s)
  return p
}
type Drawn = { orbits: number; on: Record<string, number>; turn: Record<string, number> }
/** The orbits drawn round the star, from the canvas (the bots' ring is not one), and for each project by name the one it is nearest to
 * (0: the inner one) and where round it it is, in turns. */
function drawn(p: Panel, t: number): Drawn {
  at(p, t)
  const m = json(p, `{ x: scrX(0), y: scrY(0), bots: (S.rings.find((r) => r.id === 'o:bots') || { r: 0 }).r * sxOf(), planets: S.bodies.filter((b) => b.kind === 'planet').map((b) => ({ n: b.name, x: scrX(b.x), y: scrY(b.y) })) }`)
  // full ellipses round the middle, each once; the glows round the star are circles smaller than any orbit
  const rings = new Map<string, [number, number]>()
  p.log.forEach((c, i) => {
    if (c[0] !== 'ellipse' || p.log[i + 1]?.[0] !== 'stroke') return
    const [x, y, rx, ry, , a0, a1] = c.slice(1) as number[]
    if (Math.hypot(x - m.x, y - m.y) < 0.01 && Math.abs(a1 - a0) > 6.28 && Math.abs(rx - m.bots) > 0.01) rings.set(rx.toFixed(1), [rx, ry])
  })
  const orbits = [...rings.values()].sort((a, b) => a[0] - b[0])
  const on: Drawn['on'] = {}
  const turn: Drawn['turn'] = {}
  for (const q of m.planets) {
    const off = orbits.map(([rx, ry]) => Math.abs(Math.hypot((q.x - m.x) / rx, (q.y - m.y) / ry) - 1) * rx)
    on[q.n] = off.indexOf(Math.min(...off))
    turn[q.n] = Math.atan2((q.y - m.y) / orbits[on[q.n]][1], (q.x - m.x) / orbits[on[q.n]][0]) / (2 * Math.PI)
  }
  return { orbits: orbits.length, on, turn }
}

// ---------------------------------------------------------------- the most used inside

async function outside(mutate?: Mutate) {
  const out: string[] = []
  for (const [w, h] of WIDTHS) for (const n of [6, 8, 12]) {
    const s = daySky(n)
    const p = await load(s, w, h, mutate)
    for (const t of CLOCKS) {
      const d = drawn(p, t)
      const want = w >= 800 && n > 7 ? 3 : 2
      if (d.orbits !== want) out.push(`${w} px, ${n} projects: ${d.orbits} orbits, not ${want}`)
      const most = nameOf(s, s.orbits.order[0])
      if (d.on[most] !== 0) out.push(`${w} px, ${n} projects, t ${t}: ${most}, used most, is on orbit ${d.on[most] + 1}`)
      const rings = s.orbits.order.map((id: string) => d.on[nameOf(s, id)])
      if (rings.some((r: number, i: number) => i && r < rings[i - 1])) out.push(`${w} px, ${n} projects, t ${t}: a project used less is further in: ${rings}`)
    }
  }
  return out
}
test('the project used most is on the inner orbit, and one used less is never further in; up to 3 orbits from 800 px, 2 in the sidebar', async () => {
  assert.deepEqual(await outside(), [])
})
test('planted failure: the most used project on an outer orbit is caught', async () => {
  const out = await outside(edit('orbit.js', 'OrbitOrbits.plan({ order: day.order,', 'OrbitOrbits.plan({ order: [...day.order].reverse(),'))
  assert.ok(WIDTHS.every(([w]) => out.some((f) => f.startsWith(`${w} px`) && f.includes('used most, is on orbit'))), out.slice(0, 5).join('\n'))
})

// ---------------------------------------------------------------- and it holds all day

const add = (s: any, id: string, name: string) => {
  s.planets = [...s.planets, { id, name, moons: [], live: false }].sort((a, b) => a.name.localeCompare(b.name))
  s.orbits.order.push(id)
}
/** Everything a day can do to a sky after its first snapshot, each on top of the last. */
const DAY: [string, (s: any) => void][] = [
  ['the same again', () => {}],
  ['a quiet project gets busy, a busy one goes quiet', (s) => {
    const [busy, quiet] = [s.planets.find((p: any) => p.moons.length), s.planets.find((p: any) => !p.moons.length)]
    Object.assign(quiet, { moons: busy.moons, live: true })
    Object.assign(busy, { moons: [], live: false })
  }],
  ['bots come to rest', (s) => s.bots.forEach((b: any) => Object.assign(b, { state: 'idle', astronauts: [] }))],
  ['the most used project hidden', (s) => (s.planets = s.planets.filter((p: any) => p.id !== 'p-5'))],
  ['a new project', (s) => add(s, 'new-1', 'Aardvark')],
  ['another', (s) => add(s, 'new-2', 'Zebra')]
]
/** Every planet drawn on another orbit, or elsewhere round it, than at the day's first frame of the same clock. */
async function strays(mutate?: Mutate) {
  const out: string[] = []
  for (const [w, h] of WIDTHS) {
    const s = daySky()
    let p = await load(s, w, h, mutate)
    const first = drawn(p, 301.5)
    const check = (what: string) => {
      const d = drawn(p, 301.5)
      for (const n of Object.keys(d.on)) {
        if (!(n in first.on)) {
          if (d.on[n] !== d.orbits - 1) out.push(`${w} px, ${what}: ${n}, new today, is on orbit ${d.on[n] + 1}`)
        } else if (d.on[n] !== first.on[n]) out.push(`${w} px, ${what}: ${n} went from orbit ${first.on[n] + 1} to ${d.on[n] + 1}`)
        else {
          const by = Math.abs(((d.turn[n] - first.turn[n] + 1.5) % 1) - 0.5) // making way for a neighbour is a few px, not a new place
          if (by > 0.03) out.push(`${w} px, ${what}: ${n} moved ${by.toFixed(3)} of a turn round its orbit`)
        }
      }
    }
    for (const [what, change] of DAY) {
      change(s)
      await p.snap(structuredClone(s))
      check(what)
    }
    p.run("filterSky('waiting')")
    assert.ok(json(p, "S.snap !== S.raw && S.bodies.every((b) => b.kind !== 'moonlet')"), 'the filter hides every agent at work')
    check('only what waits shown')
    p.run('filterSky(null)')
    check('all shown again')
    p = await load(structuredClone(s), w, h, mutate)
    check('after a restart')
  }
  return out
}
test('a planet keeps its orbit and its place on it all day: snapshots, work that comes and goes, a hidden and a new project, a filter, a restart', async () => {
  assert.deepEqual(await strays(), [])
})
test('planted failure: a planet that changes orbit during the day, by how busy its project is now, is caught', async () => {
  const live = edit('orbit.js', '  const wide = S.w >= ORBITS_3\n', "  day = { ...day, order: [...day.order].sort((a, b) => ((q) => (q(b) ? 1 : 0) - (q(a) ? 1 : 0))((id) => all.planets.some((p) => p.id === id && p.live))) }\n  const wide = S.w >= ORBITS_3\n")
  const out = await strays((n, src) => live(n, n === 'orbit.js' ? src.replace('const day = { of', 'let day = { of') : src))
  assert.ok(WIDTHS.every(([w]) => out.some((f) => f.startsWith(`${w} px`) && f.includes('went from orbit'))), out.slice(0, 5).join('\n'))
})

// ---------------------------------------------------------------- skies out of the ordinary

const clean = (p: Panel) => [...faults(p), ...dotFaults(p)]
test('one project alone: it circles the star on the one orbit there is, never in the middle, and nothing lies on anything', async () => {
  for (const [w, h] of WIDTHS) {
    const p = await load(daySky(1), w, h)
    for (const t of CLOCKS) {
      const d = drawn(p, t)
      assert.equal(d.orbits, 1)
      const far = json(p, "(() => { const b = S.bodies.find((q) => q.kind === 'planet'); return Math.hypot(scrX(b.x) - scrX(0), scrY(b.y) - scrY(0)) })()")
      assert.ok(far > Math.min(w, h) * 0.15, `${w} px: ${far} px from the star`)
      assert.deepEqual(clean(p), [], `${w} px t ${t}`)
    }
  }
})

test('no project at all: no orbit is drawn, and a first one that comes during the day gets one', async () => {
  const s = daySky(1)
  const one = s.planets
  s.planets = []
  s.bots.forEach((b: any) => Object.assign(b, { astronauts: [], projects: [] }))
  s.orbits = { order: [], of: 0 }
  const p = await load(s)
  assert.deepEqual(drawn(p, 40), { orbits: 0, on: {}, turn: {} })
  s.planets = one
  s.orbits = { order: [one[0].id], of: 0 }
  await p.snap(structuredClone(s))
  assert.deepEqual(drawn(p, 40).on, { [one[0].name]: 0 })
})

test('a project the day\'s order does not name, or no order at all (an older worker), is still drawn: on the outer orbit, or all as listed', async () => {
  const s = daySky()
  s.orbits.order = s.orbits.order.filter((id: string) => id !== 'p-3')
  s.orbits.of = 11
  const p = await load(s)
  const d = drawn(p, 40)
  assert.equal(Object.keys(d.on).length, 12)
  assert.equal(d.on[nameOf(s, 'p-3')], d.orbits - 1)
  const old = daySky()
  delete old.orbits
  const q = drawn(await load(old), 40)
  assert.equal(q.on[old.planets[0].name], 0)
  assert.equal(Object.keys(q.on).length, 12)
})

/** The most used project set as the sun, with n agents of its own. */
const sunSky = (agents: number) => {
  const s = daySky()
  const sun = s.planets.find((p: any) => p.id === 'p-5')
  s.planets = s.planets.filter((p: any) => p !== sun)
  s.orbits = { order: s.orbits.order.filter((id: string) => id !== 'p-5'), of: 11 }
  s.sun = { mode: 'project', label: sun.name, project: sun.name }
  s.settings.center = 'project:p-5'
  const one = s.planets.find((p: any) => p.moons.length).moons[0].agents[0]
  s.inner = [{ id: 'sun-m', name: 'main', branch: 'main', agents: Array.from({ length: agents }, (_, i) => ({ ...one, key: 'sun' + i, sessionId: 'sun' + i, terminalId: 'tsun' + i, state: 'working' })) }]
  for (const b of s.bots) {
    b.astronauts = (b.astronauts || []).map((a: any) => (a.planet === 'p:p-5' ? { ...a, planet: 'sun' } : a))
    b.projects = (b.projects || []).map((q: any) => (q.planet === 'p:p-5' ? { ...q, planet: 'sun' } : q))
  }
  return s
}
test('a project set as the sun is in the middle with its agents round it; the next most used are on the inner orbit, clear of them', async () => {
  for (const [w, h] of WIDTHS) for (const agents of [0, 3, 8]) {
    const s = sunSky(agents)
    const p = await load(s, w, h)
    for (const t of CLOCKS) {
      const d = drawn(p, t)
      assert.equal(d.orbits, w >= 800 ? 3 : 2)
      assert.ok(!(s.sun.label in d.on), 'the sun is on no orbit')
      assert.equal(d.on[nameOf(s, 'p-1')], 0)
      assert.deepEqual(clean(p), [], `${w} px, ${agents} agents, t ${t}`)
    }
  }
})

test('the panel made narrower than 800 px goes from three orbits to two and back, the most used inside, with no new snapshot', async () => {
  const s = daySky()
  const p = await load(s, 900, 1000)
  const to = (w: number) => p.run(`$('sky').getBoundingClientRect = $('app').getBoundingClientRect = () => ({ left: 0, top: 0, width: ${w}, height: 900, right: ${w}, bottom: 900 }); resize()`)
  assert.equal(drawn(p, 40).orbits, 3)
  for (const [w, orbits] of [[799, 2], [440, 2], [800, 3]]) {
    to(w)
    const d = drawn(p, 40)
    assert.equal(d.orbits, orbits, `${w} px`)
    assert.equal(d.on[nameOf(s, 'p-5')], 0, `${w} px`)
    assert.deepEqual(clean(p), [], `${w} px`)
  }
})

test('with no bots the orbits take the rim\'s room too, and every planet and name stays inside the panel', async () => {
  for (const [w, h] of WIDTHS) {
    const s = daySky()
    const wide = (p: Panel) => json(p, "Math.max(...S.rings.filter((r) => r.id !== 'o:bots').map((r) => r.r))")
    const withBots = wide(await load(s, w, h))
    const bare = structuredClone(s)
    Object.assign(bare, { bots: [] })
    bare.settings.bots = false
    bare.decide.items = []
    const p = await load(bare, w, h)
    assert.ok(wide(p) > withBots)
    for (const t of CLOCKS) {
      at(p, t)
      assert.deepEqual(clean(p), [], `${w} px t ${t}`)
    }
  }
})
