// The two skies' colours (panel/skies.js): one source, and enough contrast in both. The ratios are worked out from the values the panel
// draws with: a word on what lies behind it is at least 4.5, a mark that carries a state (a dot, a ring, a bead, a bar) at least 3
// (WCAG 1.4.3 and 1.4.11). See-through layers are laid over each other as the page does, down to the sky, at its darkest and lightest.
// Bad controls: one planted pale word and one planted pale mark go red, and so does a colour written in orbit.css.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'

import { mergeConfig } from '../src/config.ts'
import { NOW, realSky } from './helpers/layout-sky.ts'
import { loadPanel } from './helpers/panel-vm.ts'

const S = createRequire(import.meta.url)('../panel/skies.js')
const CSS = readFileSync(new URL('../panel/orbit.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
type Rgba = [number, number, number, number]
type Id = 'dark' | 'light'

function parse(v: string): Rgba {
  if (v === 'transparent') return [0, 0, 0, 0]
  const h = /^#([0-9a-f]{6})$/i.exec(v)
  if (h) return [0, 2, 4].map((i) => parseInt(h[1].slice(i, i + 2), 16)).concat(1) as Rgba
  const m = /^rgba?\(([^)]*)\)$/.exec(v)
  assert.ok(m, 'a colour: ' + v)
  const n = m[1].split(',').map(Number)
  return [n[0], n[1], n[2], n[3] ?? 1]
}
const over = (f: Rgba, b: Rgba): Rgba => [0, 1, 2].map((i) => f[i] * f[3] + b[i] * (1 - f[3])).concat(1) as Rgba
const lum = (c: Rgba) => [0, 1, 2].map((i) => c[i] / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0)
const ratio = (a: Rgba, b: Rgba) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)

// What the open sky can be behind something. Light: its deepest blue to a white cloud. Dark: its darkest stop to the brightest nebula,
// read from the drawn backdrop at 440 to 1600 px (all but the brightest 0.5% of its pixels, which are single stars); low: its bottom third,
// where dusk lies at full strength.
const skyRange = (id: Id, low = false): Rgba[] => (id === 'light' ? [parse(S.SKIES.light.ground[0]), [255, 255, 255, 1]] : [parse(S.SKIES.dark.ground[2]), low ? [48, 61, 95, 1] : [62, 81, 123, 1]])

// Surfaces, as the layers from the top one down; '@sky' is the canvas, '@page' the header, footer and page ground.
const ON: Record<string, string[]> = {
  sky: ['@sky'], strip: ['strip', '@page'], card: ['bg-2'], railhead: ['rail', '@sky'], railover: ['rail-over', '@sky'], row: ['rail-card', 'rail', '@sky'], stuck: ['rail-stuck', 'rail-card', 'rail', '@sky'],
  win: ['rail-win', 'rail-card', 'rail', '@sky'], failed: ['rail-failed', 'rail-card', 'rail', '@sky'], tab: ['tab', '@sky'], drawer: ['drawer', '@sky'], dcard: ['dcard', 'drawer', '@sky'], drow: ['drow', 'drawer', '@sky'], dopt: ['dopt', 'dcard', 'drawer', '@sky'],
  rec: ['dopt-rec', 'dcard', 'drawer', '@sky'], hover: ['dopt-hover', 'dcard', 'drawer', '@sky'], key: ['dopt-key', 'dopt', 'dcard', 'drawer', '@sky'], keyrec: ['dopt-key', 'dopt-rec', 'dcard', 'drawer', '@sky'],
  pop: ['pop', '@sky'], away: ['away', 'rail', '@sky'], fold: ['away-fold', 'rail', '@sky'], ctl: ['bg-3'], cross: ['bad-mark']
}
// every property orbit.css colours words with -> where those words lie
const TEXT: Record<string, string[]> = {
  'fg-1': ['strip', 'card', 'railhead', 'railover', 'row', 'stuck', 'win', 'failed', 'drawer', 'dcard', 'drow', 'dopt', 'pop', 'away', 'fold', 'ctl'],
  empty: ['sky'], 'fg-2': ['strip', 'card', 'railhead', 'railover', 'row', 'stuck', 'failed', 'drawer', 'dcard', 'drow'],
  'fg-3': ['strip', 'card', 'railover', 'row', 'drawer', 'dcard', 'drow', 'pop', 'away'],
  accent: ['strip', 'card', 'row'], hot: ['strip', 'card', 'row'], done: ['card', 'row', 'win', 'drawer', 'dcard'], amber: ['strip', 'card', 'row', 'stuck', 'tab', 'rec', 'hover', 'pop', 'away', 'fold'], bad: ['strip', 'card', 'row', 'failed', 'away', 'fold'],
  'bad-mark': ['strip'], 'bot-working': ['card'], 'bad-cross': ['cross'], 'rail-home': ['row'], 'rail-quiet': ['railhead', 'railover', 'row', 'stuck', 'failed', 'card'], 'rail-btn': ['strip'], 'key-badge': ['strip'], 'tab-word': ['tab'], 'drawer-n': ['drawer'], 'drawer-of': ['dcard'],
  'dopt-key-fg': ['key', 'keyrec'], undo: ['dcard'], note: ['dcard', 'drow'], sends: ['dcard'], 'score-fg': ['strip'], 'score-fold': ['fold']
}
// every property that draws a state's mark -> where the mark lies
const MARK: Record<string, string[]> = {
  accent: ['strip', 'row', 'card'], 'hot-mark': ['strip'], 'amber-mark': ['strip', 'row', 'stuck', 'away', 'fold'], 'bad-mark': ['strip', 'away'], done: ['win', 'card'], 'fg-2': ['strip'], 'bead-done': ['row', 'stuck', 'card'], 'bead-todo': ['row', 'stuck', 'card'],
  'bead-added': ['row', 'card'], 'dcard-dot': ['dcard', 'drow'], 'dcard-bar': ['dcard'], 'dopt-rec-line': ['dcard'], 'tab-line': ['tab']
}
// the canvas: role -> [strength, on what], words then marks
type Sky = { css: Record<string, string>; col: Record<string, number[]>; [k: string]: any }
const canvasWords = (s: Sky): [string, number[], number, string][] => [
  ['a planet name', s.col.fg1, s.nameA, '@sky'], ['an idle planet name', s.ink ? s.col.fg2 : s.col.fg1, s.nameA * s.idleName, '@sky'], ["the sun's name", s.col.fg1, s.sunName, '@sky'], ["a docked bot's name", s.ink ? s.col.fg1 : s.col.home, s.homeName, '@sky'],
  ["a bot label's words", s.col.pillInk, 1, 'pill'], ["a cable's count", s.col.badgeInk, 1, 'badge']
]
const canvasMarks = (s: Sky): [string, number[], number, string][] => [
  ['a working dot', s.col.cyan, 1, '@sky'], ['a waiting dot and its ring', s.col.hot, 1, '@sky'], ['a finished one', s.ink ? s.col.cyan : s.col.grn, 1, '@sky'], ['a small win star', s.col.grn, 0.9, '@sky'], ['a stuck dot on its badge', s.col.hot, 0.95, 'badge'], ['a stuck dot off it', s.col.hot, 0.95, '@sky'],
  ["a working bot's ring", s.bot.working, s.bot.ring.a, '@sky'], ["a waiting bot's ring", s.bot.need, s.bot.wait.a, '@sky'], ['the hover ring', s.col.pick, s.pick.a, '@sky'],
  ['a failed disc', s.col.bad, 1, '@sky'], ['its cross', s.col.pill, 1, 'bad'],
  ...(s.ink ? ([['the hollow of a finished one', s.col.pill, 1, 'cyan']] as [string, number[], number, string][]) : [])
]

function low(skies: Record<Id, Sky>): string[] {
  const out: string[] = []
  for (const id of ['dark', 'light'] as Id[]) {
    const s = skies[id]
    const page = [parse(s.css['bg-0']), parse(s.css['bg-2'])]
    const grounds = (layers: string[]): Rgba[] => {
      const [last, ...up] = [...layers].reverse()
      const base = last === '@sky' ? skyRange(id) : last === '@page' ? page : [parse(s.css[last])]
      return base.map((b) => up.reduce((g, l) => over(parse(s.css[l]), g), b))
    }
    const check = (what: string, c: Rgba, on: Rgba[], min: number) => {
      const r = Math.min(...on.map((g) => ratio(over(c, g), g)))
      if (r < min) out.push(`${id}: ${what} ${r.toFixed(2)} < ${min}`)
    }
    for (const [table, min] of [[TEXT, 4.5], [MARK, 3]] as const) for (const [v, ons] of Object.entries(table)) for (const o of ons) check(`--${v} on ${o}`, parse(s.css[v]), grounds(ON[o]), min)
    const at = (where: string): Rgba[] => (where === '@sky' ? skyRange(id) : skyRange(id).map((g) => over([...s.col[where], where === 'pill' ? s.pill.a : where === 'badge' ? s.badgeA : 1] as Rgba, g)))
    for (const [list, min] of [[canvasWords(s), 4.5], [canvasMarks(s), 3]] as const) for (const [what, c, a, where] of list) check(what, [...c, a] as Rgba, at(where), min)
    // the amber ring on a working bot: its casing lies on the bot's own halo (added light at night, paint by day), the ring on the casing
    for (const g of skyRange(id)) {
      const [r1, r2] = s.bot.halo as number[] // the ring sits just outside the halo's second stop; the first is brighter still
      for (const h of [r1, r2]) {
        const lit = (s.ink ? over([...s.bot.working, h] as Rgba, g) : [...[0, 1, 2].map((i) => Math.min(255, g[i] + s.bot.working[i] * h)), 1]) as Rgba
        const cased = over([...s.bot.casing] as Rgba, lit)
        const r = ratio(over([...s.bot.need, s.bot.wait.a] as Rgba, cased), cased)
        if (r < 3) out.push(`${id}: a working bot's amber ring ${r.toFixed(2)} < 3`)
      }
    }
    // dusk lies over the sky and its names alike
    const dusk = parse(s.css['dusk-low'])
    for (const g of skyRange(id, true)) { const r = ratio(over(dusk, over([...s.col.fg1, s.nameA] as Rgba, g)), over(dusk, g)); if (r < 4.5) out.push(`${id}: a planet name under full dusk ${r.toFixed(2)} < 4.5`) }
  }
  return out
}
const planted = (id: Id, f: (s: Sky) => void): Record<Id, Sky> => {
  const copy = { dark: { ...S.SKIES.dark }, light: { ...S.SKIES.light } }
  copy[id] = { ...copy[id], css: { ...copy[id].css }, col: { ...copy[id].col } }
  f(copy[id])
  return copy
}

test('contrast, both skies, from the values the panel draws with: words at least 4.5, state marks at least 3', () => {
  assert.deepEqual(low(S.SKIES), [])
})
// Amber says one thing: something waits, or is stuck. No other colour of either sky may read as it (2026-12-22: a bot's home was gold).
const AMBER = /^(hot|amber|tab|drawer-(line|n|of)|dcard-(bar|dot)|dopt-(rec|hover)|note$|rail-stuck|dusk)/
const warm = ([r, g, b]: number[]) => r > g && g - b > 20 && r - b > 40
const falseAmber = (id: Id, sky: Sky = S.SKIES[id]) => [...Object.entries(sky.css).filter(([, v]) => /^(#|rgb)/.test(v)).map(([k, v]) => [k, parse(v)] as const), ...Object.entries(sky.col)].filter(([k, c]) => !AMBER.test(k) && warm(c as number[])).map(([k]) => k)
test('amber only where something waits or is stuck: no other colour of either sky reads as it (control: a gold home)', () => {
  assert.deepEqual([falseAmber('dark'), falseAmber('light')], [[], []])
  assert.deepEqual(falseAmber('dark', planted('dark', (s) => (s.col.home = [255, 214, 150])).dark), ['home'])
})
test("a bot's home is the pale label colour at low strength, and never the lilac of a worker's cable", () => {
  const s = S.SKIES.dark
  assert.deepEqual(s.col.home, s.col.fg1)
  assert.notDeepEqual(s.col.home, s.col.lilac)
  assert.ok(s.homeName <= 0.8 && s.home.arc <= 0.5 && s.pill.home <= 0.5)
})
test('bad controls: one pale word and one pale mark, planted, each go red', () => {
  assert.ok(low(planted('light', (s) => (s.css['fg-3'] = '#8c9bb8'))).some((x) => x.startsWith('light: --fg-3')))
  assert.ok(low(planted('light', (s) => (s.col.hot = [240, 170, 90]))).some((x) => x.startsWith('light: a waiting dot')))
  for (const id of ['dark', 'light'] as Id[]) assert.ok(low(planted(id, (s) => (s.bot = { ...s.bot, casing: id === 'dark' ? [...s.bot.casing.slice(0, 3), 0] : [120, 110, 110, 1] }))).some((x) => x.startsWith(id + ": a working bot's amber")), id)
  assert.ok(low(planted('dark', (s) => (s.css['fg-2'] = '#5a6478'))).some((x) => x.startsWith('dark: --fg-2')))
})
test('the table misses nothing: every property orbit.css colours words with is checked on its surfaces', () => {
  const used = new Set([...CSS.matchAll(/(?:^|[\s;{])color: var\(--([\w-]+)\)/g)].map((m) => m[1]).filter((v) => !v.startsWith('set-')))
  assert.ok(used.size > 20)
  assert.deepEqual([...used].filter((v) => !TEXT[v]), [])
})

const LITERAL = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\(/i
test('one source: orbit.css writes no colour, uses only properties skies.js gives, and both skies give every one (control: a written colour)', () => {
  assert.doesNotMatch(CSS, LITERAL)
  assert.match(CSS + '.x { color: #fff }', LITERAL)
  const given = new Set([...Object.keys(S.CSS), ...Object.keys(S.SHEET), 'font', 'mono'])
  assert.deepEqual([...new Set([...CSS.matchAll(/var\(--([\w-]+)/g)].map((m) => m[1]))].filter((v) => !given.has(v)), [])
  for (const [k, v] of [...Object.entries(S.CSS), ...Object.entries(S.COL)] as [string, unknown[]][]) assert.equal(v.length, 2, k)
  const shape = (o: any): unknown => (o && typeof o === 'object' && !Array.isArray(o) ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, shape(v)])) : 0)
  assert.deepEqual(shape({ ...S.SKIES.dark, halo: 0, shade: 0 }), shape({ ...S.SKIES.light, halo: 0, shade: 0 }))
})
test('index.html loads the colours before the first paint, ahead of every script that draws with them', () => {
  const html = readFileSync(new URL('../panel/index.html', import.meta.url), 'utf8')
  assert.ok(html.indexOf('skies.js') < html.indexOf('</head>'))
})

// ---------------------------------------------------------------- which sky
const load = async (theme: Id, sky?: string, w = 1600) => {
  const p = await loadPanel({ w, h: 1000, now: NOW, theme })
  const s = realSky()
  if (sky) s.settings.sky = sky
  await p.snap(s)
  return p
}
test('Sky: Auto (or no setting, an older worker) follows Orca; Light and Dark hold whatever the theme', async () => {
  for (const [theme, sky, want] of [['dark', undefined, 'dark'], ['light', undefined, 'light'], ['light', 'auto', 'light'], ['dark', 'light', 'light'], ['light', 'dark', 'dark'], ['dark', 'pink', 'dark']] as const) {
    const p = await load(theme, sky)
    assert.equal(p.run('SKY.id'), want, `${theme} ${sky}`)
    assert.equal(p.vars['--fg-1'], S.SKIES[want].css['fg-1'])
  }
})
test('the theme changes while the panel is open: the sky, its sprites and the page follow at once in Auto, and stay put under Light', async () => {
  const p = await load('dark')
  p.run('S.lastDraw = 0; S.raf = 0; frame(performance.now())')
  const [back0, base0] = [p.run('back'), JSON.stringify(p.run(`S.bodies.find((b) => b.kind === 'planet').color`))]
  p.setTheme('light')
  assert.equal(p.run('SKY.id'), 'light')
  assert.equal(p.vars['--bg-2'], '#ffffff')
  assert.notEqual(p.run('back'), back0)
  assert.equal(p.run('caches.surf.size + caches.shade.size'), 0)
  assert.notEqual(JSON.stringify(p.run(`S.bodies.find((b) => b.kind === 'planet').color`)), base0)
  p.setTheme('dark')
  assert.equal(p.run('SKY.id'), 'dark')
  assert.equal(p.vars['--bg-2'], '#0f1424')
  const held = await load('dark', 'light')
  held.setTheme('light')
  held.setTheme('dark')
  assert.equal(held.run('SKY.id'), 'light')
})
test("the settings sheet is Orca's own material while sky and theme agree, and the sky's when they do not", async () => {
  assert.equal((await load('dark')).vars['--set-bg'], 'var(--orca-card, #0f1424)')
  assert.equal((await load('light')).vars['--set-bg'], 'var(--orca-card, #ffffff)')
  assert.equal((await load('dark', 'light')).vars['--set-bg'], '#ffffff')
})
test('config: sky keeps light or dark, auto clears it, anything else leaves it; the gear saves it', async () => {
  assert.deepEqual(mergeConfig({}, { sky: 'light' }), { sky: 'light' })
  assert.deepEqual(mergeConfig({ sky: 'light' }, { sky: 'auto' }), {})
  for (const bad of ['pink', null, 3]) assert.deepEqual(mergeConfig({ sky: 'dark' }, { sky: bad }), { sky: 'dark' })
  const p = await load('dark', 'light')
  p.run('toggleSettings(true)')
  assert.equal(p.run('SET.sky.value'), 'light')
  p.posted.length = 0
  p.run(`SET.sky.value = 'auto'; SET.sky.fire('change', {})`)
  await new Promise((r) => setImmediate(r))
  assert.deepEqual(JSON.parse(JSON.stringify(p.posted.filter(([n]) => n === 'orbit.config.set'))), [['orbit.config.set', { sky: 'auto' }]])
})

// ---------------------------------------------------------------- states by shape (Daylight), and what the night sky keeps
/** The canvas calls of one agent dot in state st, drawn alone (its own project's frame less the same frame without it). */
async function dot(sky: Id, st: Record<string, unknown>) {
  const s = realSky()
  s.settings.sky = sky
  s.settings.scenery = false
  s.bots = []
  s.decide.items = []
  const p0 = s.planets.find((q: any) => q.moons.length)
  p0.moons[0].agents = [{ ...p0.moons[0].agents[0], since: NOW - 1000, outcome: null, ...st }]
  p0.moons.length = 1
  s.planets = [p0]
  const p = await loadPanel({ w: 1600, h: 1000, now: NOW, reduced: true })
  await p.snap(s)
  p.log.length = 0
  p.run('S.lastDraw = 0; S.raf = 0; S.last = 0; frame(performance.now())')
  const [x, y] = p.run(`(() => { const b = S.bodies.find((q) => q.kind === 'moonlet'); return [scrX(b.x), scrY(b.y)] })()`)
  // each arc round the dot, with what followed it: filled and stroked in which colours
  const marks: { r: number; fill?: string; stroke?: string }[] = []
  let cur: (typeof marks)[number] | null = null
  let fill = ''
  let stroke = ''
  let lines = 0
  for (const c of p.log) {
    if (c[0] === '=fillStyle') fill = String(c[1])
    else if (c[0] === '=strokeStyle') stroke = String(c[1])
    else if (c[0] === 'arc') (cur = Math.hypot(Number(c[1]) - x, Number(c[2]) - y) < 0.01 ? { r: Number(c[3]) } : null), cur && marks.push(cur)
    else if (c[0] === 'beginPath') cur = null
    else if (c[0] === 'fill' && cur) cur.fill = fill
    else if (c[0] === 'stroke' && cur) cur.stroke = stroke
    if (c[0] === 'lineTo' && Math.hypot(Number(c[1]) - x, Number(c[2]) - y) < 10) lines++
  }
  return { marks, lines, glows: p.log.filter((c) => c[0] === '=globalCompositeOperation' && c[1] === 'lighter').length }
}
const css = (c: number[], a = 1) => `rgba(${c.slice(0, 3).join(',')},${a})`
test('Daylight tells the states apart by shape: working solid, waiting amber in a ring, done hollow, failed a red disc with a cross; nothing glows', async () => {
  const c = S.SKIES.light.col
  const working = await dot('light', { state: 'working' })
  assert.deepEqual([working.marks.length, working.marks[0].fill, working.lines], [1, css(c.cyan), 0])
  const need = await dot('light', { state: 'blocked' })
  assert.deepEqual(need.marks.map((m) => [m.fill, m.stroke]), [[undefined, css(c.hot)], [css(c.hot), css(c.pill)]])
  assert.ok(need.marks[0].r > need.marks[1].r + 3)
  const near = (s: string | undefined, col: number[]) => !!s && s.startsWith(`rgba(${col.join(',')},`)
  const done = await dot('light', { state: 'done', outcome: 'success' })
  assert.ok(near(done.marks[0].fill, c.pill) && near(done.marks[0].stroke, c.cyan) && done.lines === 0, JSON.stringify(done))
  const failed = await dot('light', { state: 'done', outcome: 'failure' })
  assert.ok(near(failed.marks[0].fill, c.bad) && failed.lines === 2, JSON.stringify(failed))
  for (const d of [working, need, done, failed]) assert.equal(d.glows, 0)
})
test('the night sky keeps its glow, and marks a failure as day does: a red disc with a cross, not the green of a finished one', async () => {
  const c = S.SKIES.dark.col
  const done = await dot('dark', { state: 'done', outcome: 'success' })
  const failed = await dot('dark', { state: 'done', outcome: 'failure' })
  assert.ok(done.glows > 0 && failed.glows > 0)
  assert.equal(done.lines, 0)
  assert.equal(failed.lines, 2, 'its cross')
  assert.ok(failed.marks.some((m) => m.fill?.startsWith(`rgba(${c.bad.join(',')},`)), JSON.stringify(failed))
})
test("a bot's worker whose dispatch failed is a red row that says 'failed' in both skies; one that finished says done", async () => {
  for (const sky of ['light', 'dark'] as const) {
    const s = realSky()
    s.settings.sky = sky
    Object.assign(s.bots[11].astronauts[0], { state: 'done', outcome: 'failed' })
    Object.assign(s.bots[11].astronauts[1], { state: 'done' })
    const p = await loadPanel({ w: 1600, h: 1000, now: NOW })
    await p.snap(s)
    const row = (id: string) => [...p.run(`(() => { const r = S.railRows.get('${id}'); return [r.className, r.children.find((c) => c.className === 'state').textContent] })()`)]
    assert.deepEqual(row('q2'), ['rail-row failed plain', 'failed'], sky)
    assert.deepEqual(row('q3'), ['rail-row done plain', 'done'], sky)
  }
})
test('the red row, its cross and the legend entry are for both skies (read from the page itself)', () => {
  const html = readFileSync(new URL('../panel/index.html', import.meta.url), 'utf8')
  assert.match(html, /<span><i class="dot fail"><\/i><span>failed<\/span><\/span>/)
  for (const rule of [/^\.rail-row\.failed \{[^}]*var\(--rail-failed\)/m, /^\.rail-row\.failed \.state \{[^}]*var\(--bad\)/m, /^\.rail-row\.failed \.state::before \{ content: "✕ "/m, /^\.dot\.fail::before \{ content: "✕"/m]) assert.match(CSS, rule)
})
