// How often the sky is drawn (2026-12-22). Each drawing costs the panel and Orca's graphics process far more than the work in it, so slow
// drift is drawn 15 times a second, and the sky goes to 30 only while something quicker moves: an ease, a glide, a shooting star, a meteor,
// or the star's pictures still being painted. Whatever the person does is drawn at the next refresh, not at the end of the wait.
// Bad controls: a sky at full speed with nothing that needs it, one that stays there after an ease, an ease drawn at the slow pace, a
// hover that waits its turn, a snapshot that adds a drawing, and a loop that asks for every refresh.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { cluttered } from './helpers/cluttered.ts'
import { loadPanel, type Panel } from './helpers/panel-vm.ts'

type Mutate = (name: string, src: string) => string
const edit = (from: string, to: string): Mutate => (name, src) => {
  if (name !== 'orbit.js') return src
  assert.ok(src.includes(from), `mutation target missing: ${from}`)
  return src.split(from).join(to)
}
const NOON = new Date(2026, 11, 22, 12, 0, 0).getTime()
/** Agents and bots at work, nothing waits: only drift. */
function sky(): any {
  const s: any = cluttered()
  for (const p of s.planets) for (const m of p.moons) for (const a of m.agents) a.state = 'working'
  for (const b of s.bots) if (b.state === 'needs-you') b.state = 'idle'
  s.decide = { on: true, readOnly: false, items: [] }
  s.sources = { down: null }
  return s
}

/** A panel on a display: requestAnimationFrame runs at each refresh. draws: when the sky was drawn (ms from the start); asked: how many
 * refreshes the panel woke for. */
async function display(o: { hz?: number; motion?: 'auto' | 'reduced'; mutate?: Mutate; snap?: any } = {}) {
  const p = await loadPanel({ w: 440, h: 700, now: NOON, motion: o.motion ?? 'auto', system: false, mutate: o.mutate })
  let queue: Array<[number, (ts: number) => void]> = []
  let id = 0
  const d = { p, draws: [] as number[], asked: 0, now: 0, second }
  p.ctx.requestAnimationFrame = (f: (ts: number) => void) => (queue.push([++id, f]), id)
  p.ctx.cancelAnimationFrame = (n: number) => void (queue = queue.filter(([k]) => k !== n))
  const step = 1000 / (o.hz ?? 60)
  /** The panel runs for s seconds; gives how many times the sky was drawn in them. */
  async function second(s = 1): Promise<number> {
    const n0 = d.draws.length
    for (const end = d.now + s * 1000 - step / 2; d.now < end; ) {
      await p.advance(step)
      d.now += step
      const due = queue.splice(0)
      if (due.length) d.asked++
      p.log.length = 0
      for (const [, f] of due) f(NOON + d.now)
      for (const c of p.log) if (c[0] === 'clearRect') d.draws.push(d.now)
    }
    return d.draws.length - n0
  }
  p.run('S.raf = 0')
  await p.snap(o.snap ?? sky())
  // the star's pictures are painted at once: how fast is not the matter here
  p.run('STAR.made = [4]; OrbitScenery.meteorAt = () => null; starSprite = null')
  await second(3)
  return d
}

const slow = async (mutate?: Mutate) => {
  const d = await display({ mutate })
  const n = await d.second(2)
  assert.ok(n >= 29 && n <= 31, `drawn ${n / 2} times a second with nothing but drift`)
}
test('nothing but slow drift: drawn 15 times a second', () => slow())
test('planted failure: the sky goes back to full speed when nothing needs it (caught)', async () => {
  await assert.rejects(slow(edit('S.quick = S.fast', 'S.quick = true')), /drawn 30 times a second with nothing but drift/)
})
test('the page sleeps between slow drawings: it does not wake for each refresh', async () => {
  const d = await display()
  d.asked = 0
  await d.second(2)
  assert.ok(d.asked <= 34, `woke for ${d.asked / 2} refreshes a second`)
})
for (const hz of [60, 75, 120]) test(`the slow drawings are evenly spaced on a ${hz} Hz display, and the star moves one step in each`, async () => {
  const d = await display({ hz })
  await d.second(1)
  d.draws.length = 0
  const steps: number[] = []
  for (let i = 0; i < 30; i++) {
    while (!(await d.second(1 / hz)));
    steps.push(d.p.run('starSprite.step'))
  }
  const gaps = d.draws.slice(1).map((t, i) => t - d.draws[i])
  for (const g of gaps) assert.ok(Math.abs(g - 1000 / 15) < 0.5, `a gap of ${g.toFixed(1)} ms`)
  const moved = steps.slice(1).map((s, i) => (s - steps[i] + 120) % 120)
  assert.deepEqual([...new Set(moved)], [1], `steps of ${moved}`)
})

const quick = async (mutate?: Mutate) => {
  const d = await display({ mutate })
  const go = async (what: string, act: () => unknown, s = 0.5) => {
    await act()
    const n = await d.second(s)
    assert.ok(n >= 28 * s, `${what}: drawn ${n / s} times a second`)
    await d.second(6)
    const after = await d.second(1)
    assert.ok(after <= 16, `after ${what}: drawn ${after} times a second`)
  }
  await go('a zoom', () => d.p.run(`zoom(S.bodies.find((b) => b.kind === 'planet').id); zoom(null); S.cam.k = 2`))
  await go('a dimmed sky coming back', () => d.p.run(`for (const k of S.lit.keys()) S.lit.set(k, 0.25); kick()`), 0.2)
  await go('a name fading in', () => d.p.run(`for (const b of S.bodies) b.labA = 0; kick()`))
  await go('a meteor', () => d.p.run(`{ const t0 = performance.now(); OrbitScenery.meteorAt = () => performance.now() - t0 < 1600 ? { x0: 9, y0: 9, dx: 1, dy: 1, len: 90, u: 0.5 } : null }; kick()`), 1.5)
  const s = sky()
  Object.assign(s.planets[0].moons[0].agents[0], { state: 'done', since: d.p.run('Date.now()') })
  await go('a shooting star', () => d.p.snap(s), 3)
}
test('what moves quicker is drawn 30 times a second, and the sky slows down after it', () => quick())
for (const [name, from, to, said] of [
  ['a zoom', 'if (moving) S.quick = true', '', /^a zoom: drawn 1\d/],
  ['a dimmed sky', 'if (Math.abs(to - v) > 0.01) S.quick = true', '', /^a dimmed sky coming back: drawn/],
  ['a shooting star', 'sx0, sy0) {\n  S.quick = true', 'sx0, sy0) {', /^a shooting star: drawn/],
  ['a pace that is never let go', '  S.quick = S.fast\n', '', /^after a zoom: drawn|nothing but drift/]
] as const) test(`planted failure: ${name} (caught)`, async () => {
  await assert.rejects(quick(edit(from, to)), (e: Error) => said.test(e.message) || assert.fail(e.message))
})

const prompt = async (mutate?: Mutate) => {
  const d = await display({ mutate })
  for (let i = 0; i < 6; i++) {
    while (!(await d.second(1 / 60)));
    await d.second(2.2 / 60) // more than the 30 a second allow since the last drawing, and well before the next slow one
    d.p.run(`S.hoverId = S.bodies.find((b) => b.kind === 'planet').id; kick()`)
    assert.equal(await d.second(1 / 60), 1, 'the hover waits for the slow drawing')
    d.p.run('S.hoverId = null; kick()')
    await d.second(0.3)
  }
}
test('a hover is drawn at the next refresh', () => prompt())
test('planted failure: a hover that waits for the next slow drawing (caught)', async () => {
  await assert.rejects(prompt(edit('if (S.nap && !calm)', 'if (false)')), /the hover waits/)
})

const news = async (mutate?: Mutate) => {
  const d = await display({ mutate })
  let n = 0
  for (let i = 0; i < 13; i++) {
    await d.p.snap(sky())
    n += await d.second(0.15)
  }
  assert.ok(n <= 31, `drawn ${n / 1.95} times a second with 6 snapshots a second`)
}
test('a snapshot with nothing new in it adds no drawing', () => news())
test('planted failure: each snapshot hurries a drawing (caught)', async () => {
  await assert.rejects(news(edit('kick(true)', 'kick()')), /6 snapshots a second/)
})

test('Still sky on in the middle of a wait: one more drawing, then none; off: it drifts again', async () => {
  const d = await display()
  d.p.run(`S.motion = 'reduced'; setReduced()`)
  assert.equal(await d.second(1), 1)
  d.asked = 0
  assert.equal(await d.second(2), 0)
  assert.equal(d.asked, 0)
  d.p.run(`S.motion = 'auto'; setReduced()`)
  const n = await d.second(2)
  assert.ok(n >= 28 && n <= 32, String(n))
})

test('orbit.pace.set (development) holds the full pace, and lets it go', async () => {
  const d = await display()
  d.p.run('S.fast = true; kick()')
  assert.ok((await d.second(1)) >= 29)
  d.p.run('S.fast = false')
  await d.second(0.2)
  assert.ok((await d.second(1)) <= 16)
})

// What the pace does not touch: a planet's surface is mapped again whenever it has turned a little, each column of it one copy.
const columns = async (mutate?: Mutate) => {
  const p = await loadPanel({ w: 1600, h: 1000, now: NOON, motion: 'auto', system: false, mutate })
  await p.snap(sky())
  p.frame(40)
  const [n, across] = p.run(`{ const b = S.bodies.find((b) => b.kind === 'planet'), r = 30; drawPlanetBall(b, r, 0, 0, 0, 0, 1); const x = caches.map.get(b.pid).x; let n = 0; x.drawImage = () => n++; drawPlanetBall(b, r, 0, 0, 0, 1, 1); [n, 2 * r] }`)
  assert.ok(n >= across / 4 && n <= across / 2, `${n} copies for a surface ${across} px across`)
}
test("a planet's surface is mapped two pixels a column", () => columns())
test('planted failure: a column for each pixel (caught)', async () => {
  await assert.rejects(columns(edit('S.fast ? 2 * rb : rb', '2 * rb')), /60 copies/)
})
