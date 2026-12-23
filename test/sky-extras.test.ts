// Two things drawn over the sky that used to lie on it (2026-12-22): the folded "Since 9:41 · ..." line in a panel with no docked rail
// covered bots, rings and labels in the corner, and the green star of a finished list landed on labels. Both keep off everything now, at
// every place the bots turn through, in both skies. Bad controls: the old fixed places go red.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { at } from './helpers/layout-panels.ts'
import { NOW, realSky } from './helpers/layout-sky.ts'
import { faults } from './helpers/overlap.ts'
import { loadPanel, type Panel } from './helpers/panel-vm.ts'

type Mutate = (name: string, src: string) => string
type Sky = 'light' | 'dark'
const edit = (from: string, to: string): Mutate => (name, src) => {
  if (name !== 'orbit.js') return src
  assert.ok(src.includes(from), `mutation target missing: ${from}`)
  return src.replace(from, to)
}
const CARD = { from: NOW - 8_040_000, to: NOW, folded: true, lines: [['finished', 3], ['failed', 1], ['waits', 2], ['idle', 2]].map(([kind, n]) => ({ kind, n, labels: ['a'], keys: ['x'], filters: ['x'] })) }
const CLOCKS = Array.from({ length: 12 }, (_, i) => i * 123.4) // the rim turns by, a seat at a time

/** The panel with the folded line; its height follows its width as wrapped text does (13 px letters, 18 px lines). */
async function folded(w: number, h: number, sky: Sky, size = 'default', mutate?: Mutate): Promise<Panel> {
  const s: any = realSky(size as any)
  s.settings.sky = sky
  const p = await loadPanel({ w, h, now: NOW, mutate, answer: (n) => (n === 'orbit.seen' ? { away: CARD } : undefined) })
  const px = size === 'large' ? 16 : 13
  p.run(`(() => { const e = $('away'), txt = (n) => (n.children.length ? n.children.map(txt).join('') : n.textContent || '')
    Object.defineProperty(e, 'offsetHeight', { get: () => 16 + ${px * 1.4} * Math.ceil((txt(e).length * ${px * 0.55}) / Math.max(1, parseFloat(e.style.width) - 26)) }) })()`)
  await p.snap(s)
  await p.run('seen()')
  return p
}
const sweep = (p: Panel, what: RegExp) => {
  const out: string[] = []
  for (const t of CLOCKS) {
    at(p, t)
    out.push(...faults(p).filter((f) => what.test(f)).map((f) => `t ${t}: ${f}`))
  }
  return out
}

for (const [w, h] of [[440, 900], [440, 620], [800, 760], [900, 560]]) for (const sky of ['light', 'dark'] as const) test(`the folded Since line at ${w} x ${h} (${sky}) covers no bot, ring or label, at any clock`, async () => {
  for (const size of w === 900 ? ['default', 'large'] : ['default']) {
    const p = await folded(w, h, sky, size)
    assert.ok(p.run(`parseFloat($('away').style.width)`) >= 160)
    assert.deepEqual(sweep(p, /away-fold/), [], size)
  }
})
test('beside a docked rail (1600 px) the folded line stays on the rail, as wide as it', async () => {
  const p = await folded(1600, 1000, 'dark')
  assert.equal(p.run(`$('away').style.width`), p.run('S.railW') - 28 + 'px')
})
test('with the list open over the sky the line sits on top of the list; closed again, it is back in its place', async () => {
  const p = await folded(440, 900, 'dark')
  const own = p.run(`$('away').style.width`)
  await p.click(p.run(`$('rail-btn')`))
  assert.equal(p.run(`$('away').style.width`), 380 - 28 + 'px')
  assert.ok(parseFloat(p.run(`$('rail').style.paddingTop`)) > 14)
  p.key('Escape')
  assert.equal(p.run(`$('away').style.width`), own)
})
test('the sky gives way only while the line is there', async () => {
  const p = await folded(900, 560, 'dark')
  const small = p.run('S.sx')
  p.run('setAway(null)')
  assert.ok(p.run('S.sx') >= small)
  const q = await loadPanel({ w: 900, h: 560, now: NOW })
  await q.snap(realSky())
  assert.equal(p.run('S.sx'), q.run('S.sx'))
})
test('bad control: the line at its old fixed width lies on the sky (caught)', async () => {
  const p = await folded(900, 560, 'dark', 'default', edit('  fitAway()\n', ''))
  assert.ok(sweep(p, /away-fold/).length > 0)
})

// ---------------------------------------------------------------- the green star
async function starred(w: number, h: number, sky: Sky, mutate?: Mutate): Promise<Panel> {
  const s: any = realSky()
  s.settings.sky = sky
  const done = { source: 'beads', items: [{ id: '1', text: 'Only step', state: 'done', added: null }], nowSince: null, finishedAt: NOW - 60_000 }
  for (const pl of s.planets) for (const m of pl.moons) for (const a of m.agents) a.todo = done
  for (const b of s.bots) for (const a of b.astronauts) a.todo = done
  const p = await loadPanel({ w, h, now: NOW, mutate })
  await p.snap(s)
  return p
}
for (const w of [440, 800, 1600]) for (const sky of ['light', 'dark'] as const) test(`a finished list's star never lands on a label, a bot or a planet, ${w} px (${sky})`, async () => {
  const p = await starred(w, w > 1000 ? 1000 : 900, sky)
  assert.deepEqual(sweep(p, /star:/), [])
  assert.ok(p.run('S.starAt.length') > 0, 'control: there are stars to see')
})
test('a star moves no label: names and pills lie where they lie without it', async () => {
  const a = await starred(800, 900, 'dark')
  const b = await starred(800, 900, 'dark')
  b.run('S.stars = []')
  for (const t of [30, 60, 90, 120, 150]) {
    for (const p of [a, b]) at(p, t)
    assert.equal(a.run('JSON.stringify([[...S.lay.names], [...S.lay.labs]])'), b.run('JSON.stringify([[...S.lay.names], [...S.lay.labs]])'), `clock ${t}`)
  }
})
