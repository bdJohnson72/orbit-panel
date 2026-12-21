// The "Label size" setting (labelSize: small | default | large; absent = default). Default keeps today's sizes exactly (the recorded
// 0 degree reference in test/panel-view.test.ts runs with labelSize: 'default' too). Small and large resize the planet, sun and bot
// labels in the sky, the hover card and the rail's worker rows, and every label still sits inside the panel at large. Each rule has a
// bad control.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { mergeConfig } from '../src/config.ts'
import { cluttered } from './helpers/cluttered.ts'
import { loadPanel, type Panel } from './helpers/panel-vm.ts'

type Mutate = (name: string, src: string) => string
const edit = (file: string, from: string, to: string): Mutate => (name, src) => {
  if (name !== file) return src
  assert.ok(src.includes(from), `mutation target missing in ${file}: ${from}`)
  return src.replace(from, to)
}
const fixture = () => JSON.parse(readFileSync(new URL('./fixtures/sky-snapshot.json', import.meta.url), 'utf8'))
const withSize = (s: any, labelSize?: string) => (labelSize === undefined ? s : (Object.assign(s.settings, { labelSize }), s))

test('config: labelSize keeps small or large; default clears it (nothing stored); anything else leaves it as it was', () => {
  assert.deepEqual(mergeConfig({}, { labelSize: 'large' }), { labelSize: 'large' })
  assert.deepEqual(mergeConfig({}, { labelSize: 'small' }), { labelSize: 'small' })
  assert.deepEqual(mergeConfig({ labelSize: 'large' }, { labelSize: 'default' }), {})
  for (const bad of ['huge', 3, null, true]) assert.deepEqual(mergeConfig({ labelSize: 'small' }, { labelSize: bad }), { labelSize: 'small' }, String(bad))
})

// the font of every name drawn in the sky: planet names, the sun's label and bot labels
async function fonts(labelSize?: string): Promise<{ planet: string[]; sun: string[]; bot: string[] }> {
  const s = withSize(cluttered(), labelSize)
  s.sun = { mode: 'project', label: 'Hub desk', project: 'Hub' }
  const p = await loadPanel({ w: 1920, h: 1000 })
  await p.snap(s)
  p.log.length = 0
  p.frame(40)
  let font = ''
  const out = { planet: new Set<string>(), sun: new Set<string>(), bot: new Set<string>() }
  const planets = new Set(p.run(`S.bodies.filter(b => b.kind === 'planet').map(b => b.label)`) as string[])
  const bots = p.run(`S.bodies.filter(b => b.kind === 'bot').map(b => b.name)`) as string[]
  for (const c of p.log) {
    if (c[0] === '=font') font = String(c[1])
    if (c[0] !== 'fillText') continue
    const t = String(c[1])
    const px = /(\d+)px/.exec(font)?.[1] ?? '?'
    if (planets.has(t)) out.planet.add(px)
    else if (t === 'Hub desk') out.sun.add(px)
    else if (bots.some((n) => t.startsWith(n.slice(0, 17)))) out.bot.add(px)
  }
  return { planet: [...out.planet], sun: [...out.sun], bot: [...out.bot] }
}
test('sky labels: default is 15 / 17 / 14 px (planet, sun, bot) as today; small 13 / 15 / 13; large 19 / 21 / 18', async () => {
  assert.deepEqual(await fonts(), { planet: ['15'], sun: ['17'], bot: ['14'] })
  assert.deepEqual(await fonts('default'), { planet: ['15'], sun: ['17'], bot: ['14'] })
  assert.deepEqual(await fonts('small'), { planet: ['13'], sun: ['15'], bot: ['13'] })
  assert.deepEqual(await fonts('large'), { planet: ['19'], sun: ['21'], bot: ['18'] })
})

test('the hover card and the rail rows follow the size: the panel marks it on the app, and orbit.css sizes both by that mark', async () => {
  const p = await loadPanel({ w: 1920, h: 1000 })
  for (const k of ['small', 'default', 'large']) {
    await p.snap(withSize(cluttered(), k))
    assert.equal(p.run(`$('app').dataset.labels`), k)
  }
  await p.snap(cluttered()) // absent = default
  assert.equal(p.run(`$('app').dataset.labels`), 'default')
  const css = readFileSync(new URL('../panel/orbit.css', import.meta.url), 'utf8')
  const size = (sel: string) => Number(new RegExp(sel.replace(/[[\]."=]/g, '\\$&') + '\\s*\\{[^}]*font-size:\\s*(\\d+)px').exec(css)?.[1])
  assert.equal(size('.card'), 15) // default: today's hover card
  assert.equal(size('[data-labels="small"] .card'), 13)
  assert.equal(size('[data-labels="large"] .card'), 19)
  assert.equal(size('[data-labels="small"] .rail-row'), 13)
  assert.equal(size('[data-labels="large"] .rail-row'), 19)
})

// every label drawn in the sky: planet names (shown ones), the sun's label and bot labels, as boxes in px
const BOXES = `(() => {
  const out = []
  for (const b of S.bodies) if (b.kind === 'planet' && b.labA > 0.02) { g.font = '500 ' + FONT_PLANET + 'px ' + SANS; const tw = g.measureText(b.label).width; out.push([b.id, b.lx - tw / 2, b.ly - FONT_PLANET, b.lx + tw / 2, b.ly + 4]) }
  return out
})()`
async function outside(w: number, h: number, snap: any, mutate?: Mutate): Promise<string[]> {
  const p = await loadPanel({ w, h, mutate })
  await p.snap(snap)
  const bad: string[] = []
  for (let t = 0; t < 900; t += 23) {
    p.frame(t)
    const sw = p.run('S.sw') as number
    for (const [id, x0, y0, x1, y1] of p.run(BOXES) as [string, number, number, number, number][]) {
      if (x0 < -0.5 || x1 > sw + 0.5 || y0 < -0.5 || y1 > h + 0.5) bad.push(`${id}@${t}: ${[x0, y0, x1, y1].map(Math.round)}`)
    }
  }
  return bad
}
const CASES: Array<[number, number, () => any]> = [
  [1920, 1000, () => cluttered()],
  [440, 900, () => cluttered()],
  [360, 640, () => fixture()],
  [832, 954, () => fixture()]
]
test('large labels stay inside the panel: every shown planet name, at four panel sizes over 40 clocks', async () => {
  for (const [w, h, snap] of CASES) assert.deepEqual(await outside(w, h, withSize(snap(), 'large')), [], `${w}x${h}`)
})
test('bad control: a planet name that ignores the panel\'s top and bottom edges runs off it at large (caught)', async () => {
  let caught = 0
  for (const [w, h, snap] of CASES) caught += (await outside(w, h, withSize(snap(), 'large'), edit('orbit.js', 'const inside = (r) => !!S.zoomId || (r[1] >= 0 && r[1] + r[3] <= H)', 'const inside = () => true'))).length
  assert.ok(caught > 0)
})

test('the gear panel has a Label size control (small, default, large) that saves labelSize', async () => {
  const p: Panel = await loadPanel()
  await p.snap(withSize(fixture(), 'large'))
  p.run('toggleSettings(true)')
  assert.equal(p.run('SET.labelSize.value'), 'large')
  assert.deepEqual(p.run('SET.labelSize.children.map(o => o.value)'), ['small', 'default', 'large'])
  p.posted.length = 0
  p.run(`SET.labelSize.value = 'small'; SET.labelSize.fire('change', {})`)
  await new Promise((r) => setImmediate(r))
  assert.deepEqual(JSON.parse(JSON.stringify(p.posted.filter(([n]) => n === 'orbit.config.set'))), [['orbit.config.set', { labelSize: 'small' }]])
})

test('bad control: a size that is saved but never applied leaves the sky at default (caught)', async () => {
  const s = withSize(cluttered(), 'large')
  const p = await loadPanel({ w: 1920, h: 1000, mutate: edit('orbit.js', 'setLabelSize(view.labelSize)', '') })
  await p.snap(s)
  assert.equal(p.run('FONT_PLANET'), 15)
})
