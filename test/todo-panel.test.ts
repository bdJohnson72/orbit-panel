// To-do beads in the real panel (helpers/panel-vm.ts; design cards concept 2 with concept 3's timing, picked 2026-12-19). A worker's
// rail row shows one bead per to-do (filled done, ringed now, empty to go, dashed added later), the current step's words and "3 done ·
// 4 to go"; with no list the row has no second line and is shorter. Its hover card folds the done steps into "✓ 3 done ▸" and gives
// the current step's time ("since 10:19 · 6m"). A finished list is a small win: soft green "all done" and one still star by the planet,
// both folding after 10 minutes. Each rule has a bad control.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { cluttered } from './helpers/cluttered.ts'
import { loadPanel, type Panel } from './helpers/panel-vm.ts'

const T = 1_000_000 // the panel's held clock (helpers/panel-vm.ts)
const MIN = 60_000
type Mutate = (name: string, src: string) => string
const edit = (file: string, from: string, to: string): Mutate => (name, src) => {
  if (name !== file) return src
  assert.ok(src.includes(from), `mutation target missing in ${file}: ${from}`)
  return src.replace(from, to)
}
const item = (id: number, text: string, state: string, added: number | null = null) => ({ id: String(id), text, state, added })
const list = (items: any[], extra: Record<string, unknown> = {}) => ({ source: 'claude-tasks', items, nowSince: T - 6 * MIN, finishedAt: null, ...extra })
const FIRST = [item(1, 'Read the story', 'done'), item(2, 'Find the component', 'done'), item(3, 'Add the bands', 'done'), item(4, 'Writing the tests', 'now'), item(5, 'Run the tests', 'todo')]
const GROWN = [...FIRST, item(6, 'Fix lint', 'todo', T - 2 * MIN), item(7, 'Update the notes', 'todo', T - 2 * MIN)]

// Sales operations' three workers (s1, s2, s3 by Sales): s1 has a list, s2 has none, s3 finished its list.
function sky(s1: any[] = FIRST, opts: { finishedAt?: number } = {}) {
  const s: any = cluttered()
  const [a1, a2, a3] = s.bots[1].astronauts
  a1.todo = list(s1)
  a2.todo = null
  a3.todo = list([item(1, 'Pick targets', 'done'), item(2, 'Run cases', 'done')], { nowSince: null, finishedAt: opts.finishedAt ?? T - 2 * MIN })
  return s
}
async function load(s: any, mutate?: Mutate, opts: { reduced?: boolean } = {}): Promise<Panel> {
  const p = await loadPanel({ w: 1920, h: 1000, mutate, ...opts })
  await p.snap(s)
  p.frame(10)
  return p
}
const kids = (el: any): any[] => (el?.children ?? [])
const find = (el: any, cls: string): any => {
  for (const c of kids(el)) {
    if (String(c.className).split(' ').includes(cls)) return c
    const d = find(c, cls)
    if (d) return d
  }
  return null
}
const row = (p: Panel, id: string) => p.run(`S.railRows.get('${id}')`)
const beads = (p: Panel, id: string) => kids(find(row(p, id), 'beads')).map((b: any) => String(b.className).replace(/^bead /, ''))

test('a row with a list: one bead per to-do in order, the current step\'s words, and "3 done · 2 to go"', async () => {
  const p = await load(sky())
  assert.deepEqual(beads(p, 's1'), ['done', 'done', 'done', 'now', 'todo'])
  assert.equal(find(row(p, 's1'), 'step').textContent, 'Writing the tests')
  assert.equal(find(row(p, 's1'), 'count').textContent, '3 done · 2 to go')
})

test('a worker with no list has a row with no second line, a shorter one, and its card says nothing of a list', async () => {
  const p = await load(sky())
  assert.equal(find(row(p, 's2'), 'beads'), null)
  assert.equal(find(row(p, 's2'), 'todo-line'), null)
  assert.match(row(p, 's2').className, /\bplain\b/)
  assert.doesNotMatch(row(p, 's1').className, /\bplain\b/)
  const h = p.run(`JSON.stringify(Object.fromEntries(OrbitRail.layout(S.rail, {}).cards.flatMap((c) => c.rows.map((r) => [r.id, r.h]))))`)
  const by = JSON.parse(h)
  assert.ok(by.s2 < by.s1, h)
  row(p, 's2').fire('mouseenter', {})
  assert.doesNotMatch(p.run(`$('card').innerHTML`), /to-do list|todo-card/)
})

test('bad control: a row that draws its bead bar with no list (an empty bar) is caught', async () => {
  const p = await load(sky(), edit('orbit.js', 'if (v) row.appendChild(todoLine(v))', "if (true) row.appendChild(todoLine(v || { beads: [], items: [], more: 0, done: 0, left: 0 }))"))
  assert.notEqual(find(row(p, 's2'), 'beads'), null)
})

test('a grown list says nothing about itself: the card keeps its click hint, and the rail has no standing hint', async () => {
  const p = await load(sky(GROWN))
  row(p, 's1').fire('mouseenter', {})
  const html = p.run(`$('card').innerHTML`)
  assert.doesNotMatch(html, /The list grew/)
  assert.match(html, /Click to /)
  assert.match(readFileSync(new URL('../panel/index.html', import.meta.url), 'utf8'), /<p id="rail-note" class="rail-note"><\/p>/)
})

test('a grown list adds dashed beads at the end; every done bead keeps its place and the count only counts up', async () => {
  const before = await load(sky(FIRST))
  const after = await load(sky(GROWN))
  const b0 = beads(before, 's1')
  const b1 = beads(after, 's1')
  assert.deepEqual(b1.slice(0, b0.length), b0, 'the first beads are unchanged')
  assert.deepEqual(b1.slice(b0.length), ['todo added', 'todo added'])
  assert.equal(find(row(after, 's1'), 'count').textContent, '3 done · 4 to go')
})

test('bad control: a grown list that puts added steps first moves the done beads back, and is caught', async () => {
  const bad = edit('rail.js', 'const items = list.items', 'const items = [...list.items.filter((x) => x.added), ...list.items.filter((x) => !x.added)]')
  const before = await load(sky(FIRST), bad)
  const after = await load(sky(GROWN), bad)
  assert.notDeepEqual(beads(after, 's1').slice(0, 5), beads(before, 's1'))
})

test('a long list shows a dozen beads and "+N"', async () => {
  const long = Array.from({ length: 20 }, (_, i) => item(i + 1, 'step ' + (i + 1), i < 3 ? 'done' : i === 3 ? 'now' : 'todo'))
  const p = await load(sky(long))
  assert.equal(beads(p, 's1').length, 12)
  assert.equal(find(row(p, 's1'), 'more').textContent, '+8')
})

test('the hover card: done steps fold to "✓ 3 done ▸", the current step with "since 10:19 · 6m", the rest in full with "added" times', async () => {
  const p = await load(sky(GROWN))
  row(p, 's1').fire('mouseenter', { clientX: 1500, clientY: 300 })
  const html = (p.run('card.innerHTML') as string).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
  assert.equal(p.run('card.hidden'), false)
  assert.match(html, /✓ 3 done ▸/)
  assert.doesNotMatch(html, /Read the story/)
  const hhmm = p.run(`fmtTime(${T - 6 * MIN})`)
  assert.match(html, new RegExp(`Writing the tests since ${hhmm} · 6m`))
  assert.match(html, /Fix lint.*added \d\d:\d\d/)
  assert.match(html, /3 done · 4 to go/)
  row(p, 's1').fire('mouseleave', {})
  assert.equal(p.run('card.hidden'), true)
})

test('an agent dot\'s card in the sky shows its list the same way', async () => {
  const s = sky()
  const a = s.planets.find((x: any) => x.name === 'Hub').moons[0].agents[0]
  a.todo = list(FIRST)
  const p = await load(s)
  const html = p.run(`cardHtml(S.bodies.find(b => b.kind === 'moonlet' && b.agent && b.agent.key === '${a.key}'))`) as string
  assert.match(html, /✓ 3 done ▸/)
  assert.match(html, /Writing the tests/)
})

test('a finished list is a small win: soft green "all done" and one still star by its planet; both fold after 10 minutes', async () => {
  const p = await load(sky())
  assert.match(row(p, 's3').className, /\bwin\b/)
  assert.equal(find(row(p, 's3'), 'step').textContent, 'all done')
  assert.deepEqual(p.run('JSON.stringify(S.stars.map(x => x.planet))'), JSON.stringify(['p:p-3']))
  const old = await load(sky(FIRST, { finishedAt: T - 11 * MIN }))
  assert.doesNotMatch(row(old, 's3').className, /\bwin\b/)
  assert.equal(find(row(old, 's3'), 'step').textContent, '✓ 2 done')
  assert.equal(old.run('S.stars.length'), 0)
  // it folds on its own, with no new snapshot
  await p.advance(9 * MIN)
  assert.doesNotMatch(row(p, 's3').className, /\bwin\b/)
  assert.equal(p.run('S.stars.length'), 0)
})

test('the star is still: no twinkle and no drift of its own (by its planet, the same size and brightness at any clock), under still sky too', async () => {
  for (const reduced of [false, true]) {
    const p = await load(sky(), undefined, { reduced })
    const at = (t: number) => {
      p.frame(t)
      return JSON.parse(p.run(`JSON.stringify(S.starAt.map((s) => ({ ...s, far: Math.hypot(s.dx, s.dy) - rpx(S.byId.get(s.planet).size) })))`))
    }
    const seen = [10, 10.4, 50, 120, 210, 333].map(at)
    const [first] = seen
    assert.equal(first.length, 1)
    assert.deepEqual(seen[1], first, 'still between two frames')
    for (const [s] of seen) assert.deepEqual([s.planet, s.sz, s.al, s.far < 36], [first[0].planet, first[0].sz, first[0].al, true], 'by its planet, the same size and brightness')
    // it moves over only when a label or a bot comes to where it is
    assert.ok(new Set(seen.map(([s]) => `${s.dx.toFixed(1)} ${s.dy.toFixed(1)}`)).size <= 3, JSON.stringify(seen))
  }
})

test('the hover card says what a blocked step waits on: "blocked on <title>"', async () => {
  const s = sky([item(1, 'One', 'now'), { ...item(2, 'Two', 'todo'), blockedOn: ['One'] }])
  const p = await load(s)
  row(p, 's1').fire('mouseenter', { clientX: 1500, clientY: 300 })
  const html = (p.run('card.innerHTML') as string).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
  assert.match(html, /Two blocked on One/)
})

test('label size: at large the rows are taller, so the name and the bead line never touch; small and default keep 54 px', async () => {
  const gap = async (labelSize: string) => {
    const s = sky()
    s.settings.labelSize = labelSize
    const p = await load(s)
    return parseFloat(row(p, 's2').style.top) - parseFloat(row(p, 's1').style.top)
  }
  assert.equal(await gap('default'), 54)
  assert.equal(await gap('small'), 54)
  assert.ok((await gap('large')) >= 64)
})

// The Beads trial (2026-12-21): a worker in a worktree whose project the sky does not draw (bots[].offSky) still has its rail row, with
// its beads, and its hover card shows the list; its card says the project is not in the sky. Bad control: a rail built from astronauts
// only (today's code before the fix) has no row for it.
function offSky() {
  const s: any = sky()
  s.bots[1].offSky = [{ id: 'w9', label: 'Beads trial', state: 'working', since: T - 4 * MIN, progressAt: T - MIN, workspaceId: 'repo-1::/x/hammerhead', planet: null, project: 'orbit-panel', terminalId: 't-9', todo: { ...list(FIRST), source: 'beads' } }]
  return s
}
test('an off-sky worker (its project not in the sky) has a rail row with its beads, a hover card with its list, and "not in the sky" on its card', async () => {
  const p = await load(offSky())
  assert.deepEqual(beads(p, 'w9'), ['done', 'done', 'done', 'now', 'todo'])
  assert.equal(find(row(p, 'w9'), 'step').textContent, 'Writing the tests')
  const text = (el: any): string => String(el?.textContent ?? '') + kids(el).map(text).join('')
  const cardOf = (el: any): any => kids(el).find((c: any) => c.className === 'rail-card' && kids(c).includes(row(p, 'w9'))) ?? kids(el).map(cardOf).find(Boolean)
  const card = cardOf(p.run(`$('rail-list')`))
  assert.match(text(card), /orbit-panel/)
  assert.match(text(card), /not in the sky/)
  row(p, 'w9').fire('mouseenter', { clientX: 1500, clientY: 300 })
  const html = (p.run('card.innerHTML') as string).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
  assert.match(html, /Beads trial/)
  assert.match(html, /3 done · 2 to go/)
})
test('bad control: a rail that reads astronauts only has no row for the off-sky worker (caught)', async () => {
  const p = await load(offSky(), (name, src) => (name === 'rail.js' ? src.replace('[...list(b), ...offList(b)]', 'list(b)') : src))
  assert.equal(row(p, 'w9'), undefined)
})
