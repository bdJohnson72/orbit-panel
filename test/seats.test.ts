// Working bots stay in their seats (2026-12-22, docs/DESIGN.md). Whatever a bot does it keeps its rim seat at its normal size, a bot bound
// to a project too: nothing parks, docks or drifts. Working is an open ring and the bot's name. Its workers are diamonds, in the ring's
// opening and beside the planet each works on: solid at work, hollow amber stuck, solid amber in a ring when one waits on you, red with a
// cross when it failed; above four at one place, one diamond with the number. Hovering a bot lights its workers' planets and rail rows.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { at, edit, type Mutate } from './helpers/layout-panels.ts'
import { NOW } from './helpers/layout-sky.ts'
import { faults, marksOf } from './helpers/overlap.ts'
import { loadPanel, type Panel } from './helpers/panel-vm.ts'
import { seatSky } from './helpers/seat-sky.ts'

const WIDTHS: [number, number][] = [[440, 900], [800, 1000], [1600, 1000]]
const load = async (snap: any, w = 1600, h = 1000, mutate?: Mutate) => {
  const p = await loadPanel({ w, h, now: NOW, mutate })
  await p.snap(snap)
  return p
}
const json = (p: Panel, code: string) => JSON.parse(p.run(`JSON.stringify(${code})`))
const id = (name: string) => `S.bodies.find((b) => b.kind === 'bot' && b.name === ${JSON.stringify(name)})`

// ---------------------------------------------------------------- the seat
const astro = (n: number, planet = 'p:p-1', more = {}) => Array.from({ length: n }, (_, i) => ({ id: 'x' + i, label: 'x', state: 'working', since: NOW - 60_000, progressAt: NOW - 1000, workspaceId: 'wx' + i, planet, project: 'Hub', terminalId: null, ...more }))
const STATES: [string, Record<string, unknown>][] = [
  ['idle', {}], ['working', { state: 'working' }], ['one worker out', { state: 'working', astronauts: astro(1) }], ['six workers out', { state: 'working', astronauts: astro(6) }],
  ['idle, its workers still out', { astronauts: astro(2) }], ['a stuck worker', { state: 'working', astronauts: astro(2, 'p:p-1', { progressAt: NOW - 3_600_000 }) }],
  ['waiting', { state: 'needs-you' }], ['waiting and working', { state: 'working', wait: true, astronauts: astro(1) }], ['a failed worker', { astronauts: astro(1, 'p:p-1', { state: 'done', outcome: 'failed' }) }],
  ['paused', { state: 'paused' }], ['idle again', {}]
]
/** Every bot whose place, seat or size changes while one bot, bound to a project or not, goes through the run of states. */
async function moved(mutate?: Mutate) {
  const out: string[] = []
  for (const [w, h] of WIDTHS) for (const bound of [false, true]) for (const tilt of [0, 40]) {
    const base = () => {
      const s = seatSky(12)
      s.settings.tilt = tilt
      s.decide.items = []
      Object.assign(s.bots[5], { state: 'idle', astronauts: [], projects: bound ? [{ id: 'p-1', name: 'Hub', planet: 'p:p-1' }] : [] })
      return s
    }
    const p = await load(base(), w, h, mutate)
    let was: any = null
    for (const [name, o] of STATES) {
      const s = base()
      const { wait, ...bot } = o as any
      Object.assign(s.bots[5], bot)
      if (wait) s.decide.items = [{ key: 'z', botId: s.bots[5].id, bot: s.bots[5].name, number: 1, title: 'x', since: NOW, sent: {}, note: null, questions: [{ prompt: 'x?', options: ['a', 'b'], rec: 0 }] }]
      await p.snap(s)
      at(p, 300)
      const now = json(p, "S.bodies.filter((b) => b.kind === 'bot').map((b) => ({ n: b.name, x: scrX(b.x), y: scrY(b.y), k: b.scale }))")
      if (was) for (const b of now) {
        const a = was.find((q: any) => q.n === b.n)
        if (Math.hypot(a.x - b.x, a.y - b.y) > 1e-6 || a.k !== b.k) out.push(`${w} px, ${bound ? 'bound' : 'unbound'}, ${name}: ${b.n} moved ${Math.hypot(a.x - b.x, a.y - b.y).toFixed(1)} px, size ${a.k} -> ${b.k}`)
      }
      was = now
    }
  }
  return out
}
// as before 2026-12-22: a bot with a worker out sits by the planet the worker is on
const PARKS = edit('orbit.js', '    b.x = Math.cos(ang) * b.orbitR\n    b.y = Math.sin(ang) * b.orbitR\n', '    const by = S.byId.get(((b.bot.astronauts || [])[0] || {}).planet)\n    b.x = by ? by.x + 20 : Math.cos(ang) * b.orbitR\n    b.y = by ? by.y : Math.sin(ang) * b.orbitR\n')
test('no bot changes its seat or its size when its state changes, bound or not (a run of 11 states, 440 to 1600 px, two view angles)', async () => {
  assert.deepEqual(await moved(), [])
})
test('planted failure: a working bot that parks by its planet, as before, is caught', async () => {
  const out = await moved(PARKS)
  assert.ok(out.some((x) => x.includes('one worker out')), out.slice(0, 4).join('\n'))
})
test('a scoreboard filter leaves every bot it shows in its own seat', async () => {
  const p = await load(seatSky(12))
  at(p, 300)
  const where = () => Object.fromEntries(json(p, "S.bodies.filter((b) => b.kind === 'bot').map((b) => [b.name, [b.x, b.y].map((v) => Math.round(v * 1e6))])"))
  const all = where()
  p.run("filterSky('working')")
  at(p, 300)
  const few = where()
  assert.ok(Object.keys(few).length < Object.keys(all).length && few.Medic)
  for (const [n, q] of Object.entries(few)) assert.deepEqual(q, all[n], n)
})

// ---------------------------------------------------------------- the look
type Arc = { r: number; sweep: number; col: string; w: number }
/** The arcs stroked round a bot's middle in the last frame: radius, how much of a turn, colour. */
function arcs(p: Panel, name: string): Arc[] {
  const [x, y] = json(p, `(() => { const b = ${id(name)}; return [scrX(b.x), scrY(b.y)] })()`)
  const out: Arc[] = []
  let [ox, oy, col, w] = [0, 0, '', 1] as [number, number, string, number]
  let cur: Arc | null = null
  for (const c of p.log) {
    if (c[0] === 'translate') [ox, oy] = [Number(c[1]), Number(c[2])]
    else if (c[0] === 'restore') [ox, oy] = [0, 0]
    else if (c[0] === '=strokeStyle') col = String(c[1])
    else if (c[0] === '=lineWidth') w = Number(c[1])
    else if (c[0] === 'beginPath') cur = null
    else if (c[0] === 'arc' && Math.hypot(Number(c[1]) + ox - x, Number(c[2]) + oy - y) < 0.01) cur = { r: Number(c[3]), sweep: Number(c[5]) - Number(c[4]), col: '', w: 0 }
    else if (c[0] === 'stroke' && cur) out.push({ ...cur, col, w })
  }
  return out
}
const TAU = Math.PI * 2
/** What tells a working bot from an idle one across the room: a wide-open ring in the working colour, at least 2 px thick, and its name. */
function working(p: Panel, name: string) {
  const [lilac] = [String(p.run("OrbitBots.BEAM.working.join(',')"))]
  const ring = arcs(p, name).filter((a) => a.col.startsWith(`rgba(${lilac},`) && a.r >= 15 && a.w >= 2)
  const label = p.log.some((c) => c[0] === 'fillText' && c[1] === name)
  return { open: ring.some((a) => a.sweep > TAU * 0.5 && a.sweep < TAU * 0.9), rings: ring.length, label }
}
async function looks(mutate?: Mutate) {
  const out: string[] = []
  for (const [w, h] of WIDTHS) for (const sky of ['dark', 'light']) {
    const s = seatSky(12)
    s.settings.sky = sky
    const p = await load(s, w, h, mutate)
    at(p, 40)
    for (const n of ['Medic', 'Counter', 'Builder', 'Scout', 'Seller']) {
      const k = working(p, n)
      if (!k.open || k.rings !== 1 || !k.label) out.push(`${sky} ${w}: ${n} works and looks idle ${JSON.stringify(k)}`)
    }
    for (const n of ['Watch', 'Garden', 'Lead', 'Clerk']) {
      const k = working(p, n)
      if (k.rings || k.label) out.push(`${sky} ${w}: ${n} is at rest and looks at work ${JSON.stringify(k)}`)
    }
  }
  return out
}
test('a working bot wears one open ring and its name, in both skies at every width; one at rest or waiting wears neither', async () => {
  assert.deepEqual(await looks(), [])
})
test('planted failure: a working bot drawn as an idle one is caught', async () => {
  const out = await looks(edit('bots.js', 'busy: works || live > 0', 'busy: false'))
  assert.ok(out.length >= 5 * 6, out.join('\n'))
})
test('that is all it wears: no second ring round it, no pill, and no words but its name', async () => {
  const p = await load(seatSky(12))
  at(p, 40)
  assert.equal(p.log.filter((c) => c[0] === 'roundRect').length, 0)
  assert.equal(arcs(p, 'Scout').length, 1)
  for (const L of json(p, '[...S.botLabs.values()].map((l) => l.txt)')) assert.doesNotMatch(L, /·|working|worker/)
})
test('waiting is one closed amber ring; a bot that waits and works wears both, the amber one outside', async () => {
  const p = await load(seatSky(12))
  at(p, 40)
  const full = (n: string) => arcs(p, n).filter((a) => Math.abs(a.sweep - TAU) < 1e-6)
  assert.equal(full('Lead').length, 1)
  assert.ok(full('Lead')[0].col.startsWith(`rgba(${p.run("OrbitBots.BEAM.need.join(',')")},`), full('Lead')[0].col)
  const both = arcs(p, 'Seller')
  assert.equal(both.length, 2)
  const [open, amber] = [both.find((a) => a.sweep < TAU - 0.1)!, both.find((a) => a.sweep > TAU - 1e-6)!]
  assert.ok(amber.r > open.r + 3 && amber.col !== open.col, JSON.stringify(both))
})

// ---------------------------------------------------------------- the workers
test('each worker is a diamond in its bot\'s opening and one by its planet, by its state; above four at one place, one with the number', async () => {
  for (const sky of ['dark', 'light']) {
    const s = seatSky(12)
    s.settings.sky = sky
    const p = await load(s)
    at(p, 40)
    const m = marksOf(p)
    const kinds = (where: string) => m.filter((q) => q.where === where).map((q) => q.kind + (q.n ? ' ' + q.n : '')).sort()
    const bot = (n: string) => kinds('bot:' + s.bots.find((b: any) => b.name === n).id)
    assert.deepEqual(bot('Medic'), ['working', 'working'])
    assert.deepEqual(bot('Counter'), ['failed', 'stuck', 'working'])
    assert.deepEqual(bot('Builder'), ['count 6'])
    assert.deepEqual(bot('Scout'), [])
    assert.deepEqual(kinds('p:p-1'), ['count 5'])
    assert.deepEqual(kinds('p:p-4'), ['stuck', 'working'])
    assert.deepEqual(kinds('p:p-3'), ['failed', 'working'])
    assert.deepEqual(kinds('p:p-6'), ['working'])
  }
})
test('a stuck or failed worker among more than four keeps its own diamond beside the number', async () => {
  const s = seatSky(12)
  const b = s.bots.find((q: any) => q.name === 'Builder')
  b.astronauts[2].progressAt = NOW - 3_600_000
  Object.assign(b.astronauts[3], { state: 'done', outcome: 'failed' })
  const p = await load(s)
  at(p, 40)
  assert.deepEqual(marksOf(p).filter((m) => m.where === 'bot:' + b.id).map((m) => m.kind).sort(), ['count', 'failed', 'stuck'])
})
test('every state of a worker has its own drawing, not only its own colour', async () => {
  const s = seatSky(12)
  s.settings.sky = 'light'
  const c = s.bots.find((q: any) => q.name === 'Counter')
  c.astronauts.push({ ...c.astronauts[0], id: 'c4', workspaceId: 'ws-c4' })
  s.needs = [{ id: 'q', kind: 'agent', label: 'x', since: NOW, reason: 'blocked', workspaceId: 'ws-c4', botId: null }]
  const p = await load(s)
  const kinds = ['working', 'stuck', 'need', 'failed']
  const shape = (kind: string) => {
    p.log.length = 0
    p.run(`OrbitBots.drawMark(g, 100, 100, { kind: '${kind}', s: 5, r: 5 }, 1)`)
    return p.log.filter((q) => !String(q[0]).startsWith('=')).map((q) => q[0]).join()
  }
  assert.equal(new Set(kinds.map(shape)).size, 4, kinds.map((k) => k + ': ' + shape(k)).join('\n'))
  at(p, 40)
  assert.ok(marksOf(p).some((m) => m.where === 'bot:' + c.id && m.kind === 'need'))
})
test('a worker that finished well has no diamond, one the sky has no planet for is in its bot\'s opening, and none is a round moon', async () => {
  const s = seatSky(12)
  const m = s.bots.find((q: any) => q.name === 'Medic')
  m.astronauts[0].state = 'done'
  m.offSky = [{ ...m.astronauts[1], id: 'off', planet: null, project: 'Hidden' }]
  m.subs = [{ id: 'm2', label: 'x', state: 'working', since: NOW, kind: 'worker' }, { id: 'off', label: 'x', state: 'working', since: NOW, kind: 'worker' }, { id: 'lost', label: 'x', state: 'working', since: NOW, kind: 'worker' }, { id: 'sub', label: 'x', state: 'working', since: NOW, kind: 'subagent' }]
  const p = await load(s)
  at(p, 40)
  assert.equal(marksOf(p).filter((q) => q.where === 'bot:' + m.id).length, 3)
  assert.deepEqual(json(p, `OrbitBots.moonsIn(${id('Medic')}.bot).map((x) => x.id)`), ['sub'])
})
test('your own agents sit across the planet from the diamonds', async () => {
  const p = await load(seatSky(12))
  for (const t of [0, 120, 555]) {
    at(p, t)
    const m = marksOf(p)
    for (const planet of ['p:p-1', 'p:p-3']) {
      const [x, y] = json(p, `(() => { const b = S.byId.get('${planet}'); return [scrX(b.x), scrY(b.y)] })()`)
      const mine = m.filter((q) => q.where === planet)
      for (const d of json(p, `S.bodies.filter((b) => b.kind === 'moonlet' && b.parent.id === '${planet}').map((b) => [scrX(b.x), scrY(b.y)])`)) for (const q of mine) {
        const dot = (d[0] - x) * (q.x - x) + (d[1] - y) * (q.y - y)
        assert.ok(dot < 0 || Math.hypot(d[0] - q.x, d[1] - q.y) > 20, `${planet} t ${t}: a dot beside a diamond`)
      }
    }
  }
})

// ---------------------------------------------------------------- nothing overlaps
async function sweep(mutate?: Mutate, projects = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
  const out: string[] = []
  for (const [w, h] of WIDTHS) for (const n of projects) {
    const p = await load(seatSky(n), w, h, mutate)
    for (const t of [0, 37.4, 75, 112.5, 150, 187.5, 225, 262.5, 401.7, 899.5]) { // a whole turn of the rim is 300 s
      at(p, t)
      out.push(...faults(p).map((f) => `${w} px, ${n} projects, t ${t}: ${f}`))
    }
  }
  return out
}
test('15 bots, five working, 1 to 12 projects: no label, diamond, ring, bot or planet lies on another, at 440, 800 and 1600 px, all round the rim\'s turn', async () => {
  const out = await sweep()
  assert.deepEqual(out.slice(0, 30), [], `${out.length} faults`)
})
test('bad control: diamonds the layout pass is not asked about land on something', async () => {
  const out = await sweep(edit('layout.js', '        if (cost <= 0) break\n', '        break\n'), [12])
  assert.ok(out.some((x) => x.includes('mark')), out.slice(0, 6).join('\n'))
})
test('the diamonds hold their side of the planet: in ten minutes of the sky\'s clock they change it seldom', async () => {
  const p = await load(seatSky(12), 440, 900)
  let hops = 0
  let was: any = null
  for (let t = 0; t < 600; t++) {
    p.run(`S.clock = S.t = ${t}; place(0)`)
    const now = json(p, '[...S.lay.crew]')
    if (was) for (const [k, a] of now) if (Math.abs(a - new Map<string, number>(was).get(k)!) > 1e-6) hops++
    was = now
  }
  assert.ok(hops <= 30, hops + ' changes of side')
})

// ---------------------------------------------------------------- hover, cards, the rail
const alphaOf = (p: Panel, code: string) => p.run(`dimOf(${code})`) as number
test('hovering a bot lights its workers\' planets and rail rows, and dims the rest; what waits on you dims least; letting go lights all', async () => {
  const p = await loadPanel({ w: 1600, h: 1000, now: NOW, reduced: true })
  await p.snap(seatSky(12))
  at(p, 40)
  p.run("holdHover({ name: 'Medic' })")
  at(p, 40)
  for (const lit of ["S.byId.get('p:p-0')", "S.byId.get('p:p-7')", id('Medic'), "S.byId.get('sun')"]) assert.equal(alphaOf(p, lit), 1, lit)
  for (const dim of ["S.byId.get('p:p-3')", id('Watch')]) assert.ok(alphaOf(p, dim) <= 0.35, dim)
  assert.ok(alphaOf(p, id('Lead')) >= 0.5)
  const rows = () => json(p, "[...S.railRows.values()].filter((r) => r.dataset.lit).map((r) => r._live.id)")
  assert.deepEqual(rows().sort(), ['m1', 'm2'])
  assert.equal(p.run("$('rail').dataset.lit"), 'on')
  p.run('holdHover(null)')
  at(p, 40)
  assert.equal(alphaOf(p, "S.byId.get('p:p-3')"), 1)
  assert.deepEqual(rows(), [])
  assert.equal(p.run("$('rail').dataset.lit"), undefined)
  p.run("holdHover({ name: 'Scout' })") // works alone: nothing to light, so nothing dims
  at(p, 40)
  assert.equal(alphaOf(p, "S.byId.get('p:p-3')"), 1)
})
test('the hover card has what the pill and the arc said: how long, each worker with its project and state, and the project it belongs to', async () => {
  const p = await load(seatSky(12))
  at(p, 40)
  const text = (n: string) => String(p.run(`cardHtml(${n.startsWith('p:') ? `S.byId.get('${n}')` : id(n)})`)).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
  const c = text('Counter')
  assert.match(c, /working · 50m/)
  assert.match(c, /Tidy the notes worker · Notes · working 50m/)
  assert.match(c, /Check links worker · Notes · no progress 42m/)
  assert.match(c, /Release build worker · Sales · failed/)
  assert.match(c, /projects Notes/)
  assert.match(text('Seller'), /Checkout form worker · Sales · working/) // a bot that waits lists them too
  assert.match(text('p:p-4'), /home of Counter/)
  assert.match(text('p:p-0'), /home of Garden/)
})
test('the card never lies on the bot it is about, its ring and diamonds included, at any width all round the rim', async () => {
  const out: string[] = []
  for (const [w, h] of WIDTHS) {
    const p = await load(seatSky(12), w, h)
    p.run("card.offsetWidth = 290; card.offsetHeight = 260; cv.getBoundingClientRect = () => ({ left: 0, top: 38, right: S.w, bottom: 38 + S.h, width: S.w, height: S.h })") // as under the real header
    for (const t of [0, 40, 75, 112.5, 150, 187.5, 225, 262.5]) for (const n of ['Medic', 'Counter', 'Builder', 'Scout', 'Seller', 'Lead']) {
      p.run('holdHover(null)')
      at(p, t)
      p.run(`holdHover({ name: '${n}' })`)
      const [x, y, r, l, top] = json(p, `(() => { const b = ${id(n)}; return [scrX(b.x), scrY(b.y) + 38, Math.max(9, wornPx(b)), parseFloat(card.style.left), parseFloat(card.style.top)] })()`)
      if (Math.hypot(Math.max(l - x, 0, x - l - 290), Math.max(top - y, 0, y - top - 260)) < r) out.push(`${w} px, t ${t}: ${n} is under its card`)
    }
  }
  assert.deepEqual(out, [])
})
test('a bot\'s ring answers the pointer, not only its body', async () => {
  const p = await load(seatSky(12))
  at(p, 40)
  const [x, y] = json(p, `(() => { const b = ${id('Scout')}; return [scrX(b.x), scrY(b.y)] })()`)
  assert.equal(p.run(`(hitTest(${x + 14}, ${y}) || {}).name`), 'Scout')
})

test('the light comes and goes in steps under full motion, and a worker on the sun\'s project does not light every bot', async () => {
  const s = seatSky(12)
  s.bots.find((b: any) => b.name === 'Medic').astronauts[0].planet = 'sun'
  const p = await load(s)
  at(p, 40)
  p.run(`S.hoverId = ${id('Medic')}.id; lightUp(1 / 30)`)
  const first = alphaOf(p, id('Watch'))
  assert.ok(first < 1 && first > 0.6, String(first))
  p.run('for (let i = 0; i < 60; i++) lightUp(1 / 30)')
  assert.ok(alphaOf(p, id('Watch')) < 0.26)
  assert.equal(alphaOf(p, id('Medic')), 1)
  assert.ok(alphaOf(p, "S.byId.get('p:p-0')") < 0.26) // its worker there is on the sun now
  assert.equal(p.run("crewDim(S.byId.get('sun'), 'working')"), 1)
})
test('planted failure: a hover that lights nothing is caught by what the test reads', async () => {
  const p = await loadPanel({ w: 1600, h: 1000, now: NOW, reduced: true, mutate: edit('orbit.js', "const b = S.byId.get(S.pinnedId || S.hoverId)", 'const b = null') })
  await p.snap(seatSky(12))
  p.run("holdHover({ name: 'Medic' })")
  at(p, 40)
  assert.equal(alphaOf(p, id('Watch')), 1)
  assert.equal(p.run("[...S.railRows.values()].filter((r) => r.dataset.lit).length"), 0)
})
test('a post while a bot is hovered keeps its rows lit; the rail names every bot a project is home to, at rest too', async () => {
  const p = await loadPanel({ w: 1600, h: 1000, now: NOW, reduced: true })
  await p.snap(seatSky(12))
  p.run("holdHover({ name: 'Medic' })")
  at(p, 40)
  await p.snap(seatSky(12))
  assert.deepEqual(json(p, "[...S.railRows.values()].filter((r) => r.dataset.lit).map((r) => r._live.id)").sort(), ['m1', 'm2'])
  const from = json(p, "$('rail-list').children[0].children.map((c) => [c.dataset.card, c.children[2].children.map((n) => n.textContent).join('')])") as [string, string][]
  assert.match(new Map(from).get('p:p-0')!, /^home of Garden · from Medic · working/)
})
test('the legend and the gear say the marks that are drawn, and no cable, dock or halo', async () => {
  const html = readFileSync(new URL('../panel/index.html', import.meta.url), 'utf8')
  assert.equal(html.match(/class="ring-key/g)?.length, 2)
  assert.equal(html.match(/class="crew-key/g)?.length, 5) // working, number, stuck, needs you, failed
  assert.doesNotMatch(html, /cable|dock-key|halo/)
  const p = await load(seatSky(12))
  p.run('toggleSettings(true)')
  const hints = p.all().filter((e) => e.className === 'set-hint').map((e) => e.textContent).join('\n')
  assert.match(hints, /its diamond turns hollow and amber/)
  assert.doesNotMatch(hints, /cable|ripple/)
})
