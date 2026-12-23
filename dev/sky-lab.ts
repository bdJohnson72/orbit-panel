// Both skies in one headless Chrome (CDP, no Orca): the real panel/index.html with a stub `orca`, invented data and a held clock, so two
// runs draw the same pixels. Development only. Needs Google Chrome and node 22 or newer (WebSocket).
//   node --experimental-strip-types dev/sky-lab.ts shots    [--panel <dir>] [--out <dir>] [--only <name prefix>]   PNGs of every surface
//   node --experimental-strip-types dev/sky-lab.ts contrast [--panel <dir>]   every text node's ratio on what is behind it, and the real
//                                                           backdrop's darkest and lightest pixels; exits 1 under 4.5 (rail rows a hovered bot dims are printed, not failed on)
//   node --experimental-strip-types dev/sky-lab.ts header   [--panel <dir>]   where the header's controls sit at narrow widths; exits 1 when one is cut
//   node --experimental-strip-types dev/sky-lab.ts star     [--panel <dir>] [--only <name prefix>] [--scale 2]   the canvas text on and round the star in the middle (its number, the
//                                                           sun's name, the planet names near it) against the pixels under it; exits 1 under 4.5
//   node --experimental-strip-types dev/sky-lab.ts fire     [--panel <dir>]   the star's painting in a fresh page: the first picture, the longest slice, the whole loop and its
//                                                           memory, each state and size at device pixel ratio 1 and 2; exits 1 over 16 ms or 10 MB
//   node --experimental-strip-types dev/sky-lab.ts drift    [--panel <dir>] [--seconds <n>] [--rounds <n>] [--w <px>] [--modes still,drift]   the CPU the star's drift costs, against the star still and painted live
//   node --experimental-strip-types dev/sky-lab.ts loop     [--panel <dir>] [--out <dir>] [--only <name prefix>]   the star's 120 steps as PNGs, waiting, old and calm
//   node --experimental-strip-types dev/sky-lab.ts perf     [--panel <dir>] [--seconds <n>]   frame time under full motion, light against
//                                                           dark on the crowded sky, taking turns so the machine's load hits both alike
//   node --experimental-strip-types dev/sky-lab.ts cost     --against <dir> [--runs <n>] [--tilt 0,50]   how long the layout pass takes over a lap, this panel and the one in dir
//                                                           taking turns second by second in one Chrome, n runs with the tabs made in each order; exits 1 when the slowest 5% is over 16 ms and over the other's
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { dayOf } from '../src/history.ts'
import { NOW, realSky } from '../test/helpers/layout-sky.ts'
import { seatSky } from '../test/helpers/seat-sky.ts'
import { chrome } from './lab-chrome.ts'
import type { Page, Sky } from './lab-chrome.ts'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const arg = (k: string, d: string): string => (process.argv.includes('--' + k) ? process.argv[process.argv.indexOf('--' + k) + 1] : d)
const PANEL = resolve(arg('panel', join(ROOT, 'panel')))
const OUT = resolve(arg('out', join(ROOT, 'shots', 'lab')))


// ---------------------------------------------------------------- invented skies

/** The crowded sky (13 projects, 15 bots with 10 that need you) with every other mark on it too: a finished, a failed and a waiting
 * agent, subagent moons, a failed and a stuck worker, to-do beads and a small win. */
function full(size: 'small' | 'default' | 'large' = 'default', settings: Record<string, unknown> = {}): any {
  const s: any = realSky(size)
  s.history = { day: dayOf(NOW), today: 12, total: 340, failed: 3, since: '2026-01-09', note: '' }
  Object.assign(s.settings, { stuckAfter: 20, tilt: 40 }, settings)
  const dots = s.planets.flatMap((p: any) => p.moons.flatMap((m: any) => m.agents))
  Object.assign(dots[0], { state: 'blocked' })
  Object.assign(dots[1], { state: 'done', outcome: 'failure', since: NOW - 30_000 })
  Object.assign(dots[2], { state: 'done', outcome: 'success', since: NOW - 30_000 })
  dots[3].subs = [{ id: 's1', label: 'Read the notes', state: 'working', since: NOW - 60_000, kind: 'subagent' }, { id: 's2', label: 'Check links', state: 'finished', since: NOW - 10_000, kind: 'subagent' }]
  const it = (n: number, text: string, state: string, more = {}) => ({ id: String(n), text, state, added: null, ...more })
  const list = (items: unknown[], more = {}) => ({ source: 'beads', items, nowSince: NOW - 360_000, finishedAt: null, ...more })
  const seller = s.bots[11]
  const [a, b, c] = seller.astronauts
  Object.assign(a, { label: 'Search filters', progressAt: NOW - 60_000, todo: list([it(1, 'Read the story', 'done'), it(2, 'Writing the tests', 'now'), it(3, 'Run the tests', 'todo'), it(4, 'Fix lint', 'todo', { added: NOW - 9000 }), it(5, 'Ship', 'todo', { blockedOn: ['Fix lint'] })]) })
  Object.assign(b, { label: 'Price table', progressAt: NOW - 60_000, todo: list([it(1, 'Pick rows', 'done'), it(2, 'Write it up', 'done')], { nowSince: null, finishedAt: NOW - 60_000 }) })
  Object.assign(c, { label: 'Checkout form', since: NOW - 3_000_000, progressAt: NOW - 42 * 60_000, todo: list([it(1, 'Map the fields', 'now'), it(2, 'Wire it', 'todo')]) })
  seller.astronauts.push({ ...a, id: 'q9', label: 'Release build', state: 'done', outcome: 'failed', since: NOW - 20_000, workspaceId: 'ws-q9', todo: null }, { ...a, id: 'q8', label: 'Tidy the docs', state: 'done', since: NOW - 20_000, workspaceId: 'ws-q8', todo: null })
  return s
}
/** Bots that work while items of their own wait: every bot that needs you works too, and one holds five. */
const held = (s: any) => {
  const asks = s.bots.filter((b: any) => b.state === 'needs-you')
  for (const b of asks.slice(0, 6)) Object.assign(b, { state: 'working', since: NOW - 9000 })
  const one = s.decide.items.find((x: any) => x.botId === asks[0].id) ?? s.decide.items[0]
  for (let i = 0; i < 4; i++) s.decide.items.push({ ...one, key: one.key + i, title: 'More ' + i, since: NOW - (i + 1) * 3_600_000 })
  return s
}
const withSun = (s: any) => ({ ...s, sun: { mode: 'project', label: 'Operations', project: 'Operations' } })
const calm = (s: any) => {
  for (const b of s.bots) if (b.state === 'needs-you') b.state = 'idle'
  for (const p of s.planets) for (const m of p.moons) for (const a of m.agents) if (a.state === 'blocked') a.state = 'working'
  s.decide.items = []
  return s
}
/** n questions wait, all from this morning, or the first from yesterday (old); no other mark is amber. */
const waiting = (n: number, o: { old?: boolean; sun?: boolean } = {}) => {
  const s = calm(realSky())
  s.settings.tilt = 0
  s.decide.items = Array.from({ length: n }, (_, i) => {
    const b = s.bots[i % 10]
    return { key: 'w' + i, botId: b.id, bot: b.name, number: i + 1, title: 'An item of ' + b.name, since: NOW - (i === 0 ? (o.old ? 26 : 3) * 3_600_000 : (60 - i) * 60_000), sent: {}, note: null, questions: [{ prompt: 'Ship it or hold?', options: ['Ship', 'Hold'], rec: 0 }] }
  })
  for (const it of s.decide.items) s.bots.find((b: any) => b.id === it.botId).state = 'needs-you'
  return o.sun ? withSun(s) : s
}
const starPages = (theme: Sky): Page[] => [1600, 800, 440].flatMap((w) => ([['star0', waiting(0)], ['star3', waiting(3)], ['star12', waiting(12)], ['starold', waiting(3, { old: true })], ['starsun', waiting(3, { old: true, sun: true })], ['starsun0', waiting(0, { sun: true })]] as const).map(([name, snap]) => ({ name: `${theme}-${name}-${w}`, w, h: w > 1000 ? 1000 : 900, theme, snap, scale: Number(arg('scale', '1')) })))
/** Five of 15 bots at work in their seats, over 12 projects (test/helpers/seat-sky.ts). */
const seats = () => seatSky(12)
const AT40 = 'S.clock = S.t = 40; '
const seatPages = (theme: Sky): Page[] => {
  const P = (name: string, w: number, snap: any, script = ''): Page => ({ name: `${theme}-${name}-${w}`, w, h: w > 1000 ? 1000 : 900, theme, snap, script: AT40 + script })
  return [
    ...[1600, 800, 440].map((w) => P('seat', w, seats())),
    P('seathover', 1600, seats(), "holdHover({ name: 'Counter' })")
  ]
}
/** The orbits: n projects in an invented order of use (Sales most), bots at work, 3 questions wait. sun: the project in the middle, 3 agents of its own. */
const USED = ['Sales', 'Hub', 'Tools', 'Lectures', 'Prism', 'Notes', 'Repo two']
const orbitSky = (n: number, o: { sun?: boolean; quiet?: boolean } = {}) => {
  const s = seatSky(n)
  const at = (name: string) => (USED.includes(name) ? USED.indexOf(name) : USED.length)
  s.orbits = { order: [...s.planets].sort((a: any, b: any) => at(a.name) - at(b.name)).map((p: any) => p.id), of: n }
  if (o.quiet) (s.bots = [], (s.settings.bots = false), (s.decide.items = []))
  if (!o.sun) return s
  const agents = [0, 1, 2].map((i) => ({ ...s.planets.find((p: any) => p.moons.length).moons[0].agents[0], key: 'sun' + i, sessionId: 'sun' + i, terminalId: 'tsun' + i, state: 'working' }))
  return { ...withSun(s), inner: [{ id: 'sun-m', name: 'main', branch: 'main', agents }] }
}
const orbitPages = (theme: Sky): Page[] => [1600, 800, 440].flatMap((w) => ([['orbits', orbitSky(12)], ['orbitssun', orbitSky(12, { sun: true })], ['orbits1', orbitSky(1)], ['orbits5', orbitSky(5)], ['orbitsbare', orbitSky(4, { quiet: true })]] as const).map(([name, snap]) => ({ name: `${theme}-${name}-${w}`, w, h: w > 1000 ? 1000 : 900, theme, snap, script: AT40 })))
const AWAY = (folded: boolean) => ({
  from: NOW - 8_040_000, to: NOW, folded,
  lines: [['finished', 3, ['Search filters', 'Price table']], ['failed', 1, ['Release build']], ['waits', 2, ['Garden: guide pages']], ['idle', 2, ['Desk', 'Ops']]].map(([kind, n, labels]) => ({ kind, n, labels, keys: ['x'], filters: ['x'] }))
})

// The gear's To-do lists section, with invented accounts and folders.
const acct = (name: string, state: string, on: boolean, note = '') => ({ id: name, name, file: '', state, on, note })
const TODO = {
  'orbit.todo.sources': {
    beads: { on: true, bd: true, found: [{ repo: 'Lantern', store: '' }, { repo: 'Garden', store: '' }], pairs: [{ repo: '~/work/kite', beads: '~/stores/kite/.beads', note: '' }, { repo: '~/work/moth', beads: '~/stores/moth', note: 'No Beads store in ~/stores/moth.' }] },
    claude: [acct('~/.claude', 'off', false), acct('Orca account kim@example.com', 'on', true), acct('Orca account sam@example.com', 'set', true, 'You set this yourself (1), so Orbit leaves it alone.')]
  },
  'orbit.todo.claude': { token: 'x', file: '', lines: ['Adds one line under "env" in /home/kim/.claude/settings.json:', '"CLAUDE_CODE_ENABLE_TODO_TOOLS": "1"', 'Nothing else in the file changes, and Orbit keeps a copy of it beside it.', 'Only Claude sessions started after this keep a list. Agents spend some extra steps keeping it.', 'Orca copies the "env" block of ~/.claude over the one in its own Claude accounts when it next starts them, so this reaches them too, and replaces variables set only there.'] }
}
const TODO_OPEN = "toggleSettings(true); setTimeout(() => { %; SET.todoBeads.parentElement.scrollIntoView({ block: '@' }) }, 60)"

function pages(theme: Sky): Page[] {
  const P = (name: string, w: number, snap: any, more: Partial<Page> = {}): Page => ({ name: `${theme}-${name}-${w}`, w, h: w > 1000 ? 1000 : 900, theme, snap, ...more })
  const drawer = 'toggleDecide(true)'
  return [
    ...starPages(theme), ...seatPages(theme), ...orbitPages(theme),
    ...[1600, 800, 440].flatMap((w) => [P('rest', w, full()), P('drawer', w, full(), { script: drawer }), P('large', w, full('large')), P('small', w, full('small'))]),
    P('real', 1600, realSky()), P('real', 800, realSky()), P('real', 440, realSky()),
    P('sun', 1600, withSun(full())),
    P('sunhover', 1600, withSun(full()), { script: "holdHover({ id: 'sun' })" }),
    ...[1600, 440].map((w) => P('history', w, withSun(full()), { script: "toggleSettings(true); SET.historyClear.click(); SET.historyAsk.scrollIntoView({ block: 'center' })" })),
    ...[1600, 800, 440].flatMap((w) => [P('held', w, held(full())), P('heldcard', w, held(full()), { script: "holdHover({ id: 'bot:' + S.snap.decide.items[S.snap.decide.items.length - 1].botId })" })]),
    P('zoomstar', 800, waiting(3, { old: true }), { script: "zoom('p:' + S.snap.planets[0].id); S.cam = { ...camTarget() }; kick()", scale: 2 }),
    P('zoom', 1600, full(), { script: "zoom('p:p-1'); S.cam = { ...camTarget() }; kick()" }),
    P('hover', 1600, full(), { script: "holdHover({ name: 'Hub' })" }),
    P('hoverbot', 1600, full(), { script: "holdHover({ name: 'Watch' })" }),
    P('row', 1600, full(), { script: "{ const r = [...S.railRows.values()].find((x) => x.textContent.startsWith('Search')); r.dispatchEvent(new MouseEvent('mouseenter')) }" }),
    P('rail', 440, full(), { script: "$('rail-btn').click()" }),
    P('settings', 1600, full(), { script: 'toggleSettings(true)' }), P('settings', 440, full(), { script: 'toggleSettings(true)' }),
    P('todo', 440, full(), { answer: TODO, script: TODO_OPEN.replace('%', '').replace('@', 'start') }),
    P('todoask', 440, full(), { answer: TODO, script: TODO_OPEN.replace('%', "SET.claude[0].input.click(); setTimeout(() => SET.claude[0].yes.scrollIntoView({ block: 'end' }), 60)").replace('@', 'start') }),
    P('away', 1600, full(), { away: AWAY(false) }), P('awayfold', 1600, full(), { away: AWAY(true) }), P('away', 440, full(), { away: AWAY(false) }),
    P('awayfold', 440, full(), { away: AWAY(true) }), P('awayfold', 800, full(), { away: AWAY(true) }),
    ...[1600, 800, 440].map((w) => P('legend', w, full(), { script: "document.getElementById('help')?.click()" })),
    ...[1600, 440].map((w) => P('filter', w, full(), { script: "filterSky('waiting'); if (!S.docked) $('rail-btn').click()" })),
    ...[1600, 440].map((w) => P('down', w, { ...full(), sources: { down: 'Orca CLI not answering since 09:41' } })),
    P('dusk', 1600, calm(full()), { script: 'S.calm = { quietSince: Date.now() - 14 * 60000, dayStart: Date.now() - 129 * 60000 }; renderCalm(S.raw)' }),
    P('scorelist', 1600, full(), { script: "$('score-stuck').dispatchEvent(new MouseEvent('mouseenter'))" }),
    P('pick', 1600, full(), { script: drawer + "; document.querySelector('[data-act=choose]').click()" }),
    P('forced', 1600, full('default', { sky: theme === 'light' ? 'dark' : 'light' }), { script: 'toggleSettings(true)' })
  ]
}

/** Runs f over every page, a few tabs at a time. */
async function each(list: Page[], f: (t: Awaited<ReturnType<Awaited<ReturnType<typeof chrome>>['tab']>>, p: Page) => Promise<void>) {
  const c = await chrome(PANEL)
  const queue = [...list]
  try {
    await Promise.all(Array.from({ length: 4 }, async () => {
      const t = await c.tab()
      for (let p = queue.shift(); p; p = queue.shift()) {
        await t.open(p)
        await f(t, p)
        const err = await t.run('LAB.err')
        if (err.length) (console.log(`${p.name}: PAGE ERROR ${err.join(' | ')}`), (process.exitCode = 1))
      }
    }))
  } finally {
    await c.close()
  }
}

// ---------------------------------------------------------------- what it reads in the page

const CONTRAST = `(() => {
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }, L = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2])
  const cr = (a, b) => { const x = L(a), y = L(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
  const pc = document.createElement('canvas'); pc.width = pc.height = 1; const px = pc.getContext('2d', { willReadFrequently: true })
  const parse = (s) => { px.clearRect(0, 0, 1, 1); px.fillStyle = s; px.fillRect(0, 0, 1, 1); const d = px.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255] }
  const over = (f, b) => [0, 1, 2].map((i) => f[i] * f[3] + b[i] * (1 - f[3]))
  // the sky's own pixels, darkest and lightest (what a see-through surface over the canvas may have behind it); the lightest
  // and darkest 0.5% are left out: single stars, not a ground
  const c = back.bg, d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const all = []
  for (let i = 0; i < d.length; i += 4 * 211) { const q = [d[i], d[i + 1], d[i + 2]]; all.push(Object.assign(q, { l: L(q) })) }
  all.sort((a, b) => a.l - b.l); const lo = all[Math.floor(all.length * 0.005)], hi = all[Math.floor(all.length * 0.995)]
  const grounds = (e) => { const st = []; let solid = false; for (let n = e; n && n !== app; n = n.parentElement) { const k = parse(getComputedStyle(n).backgroundColor); if (k[3] > 0) st.push(k); if (k[3] >= 0.999) { solid = true; break } }
    const base = solid ? [[0, 0, 0]] : e.closest('.stage') ? [lo, hi] : [parse(getComputedStyle(document.body).backgroundColor).slice(0, 3)]
    return base.map((b) => st.reverse().reduce((b, k) => over(k, b), b)) }
  const out = {}
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (w.nextNode()) { const n = w.currentNode, e = n.parentElement; if (!n.textContent.trim() || /SCRIPT|STYLE|OPTION/.test(e.tagName) || e.closest('[hidden],.sr')) continue
    const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue
    let op = 1; for (let q = e; q; q = q.parentElement) op *= +getComputedStyle(q).opacity
    if (e.closest(':disabled') || !op) continue
    const f = parse(getComputedStyle(e).color); f[3] *= op
    const v = Math.min(...grounds(e).map((b) => cr(over(f, b), b))), k = (e.closest('.rail[data-lit]') && !e.closest('.rail-row[data-lit]') && op < 1 ? 'dimmed: ' : '') + (e.id ? '#' + e.id : e.className ? e.tagName.toLowerCase() + '.' + e.className : (e.parentElement.className || e.parentElement.tagName) + ' > ' + e.tagName.toLowerCase())
    if (!(k in out) || v < out[k]) out[k] = +v.toFixed(2) }
  return { sky: [lo, hi], text: out }
})()`
const HEADER = `[...document.querySelectorAll('header > *, #score > *')].filter((e) => e.getClientRects().length && getComputedStyle(e).display !== 'none').map((e) => { const r = e.getBoundingClientRect(); return { id: e.id || e.className, l: r.left, r: r.right, over: e.scrollWidth - e.clientWidth, hit: !e.matches('button') || (() => { const h = document.elementFromPoint(r.right - 3, (r.top + r.bottom) / 2); return !!h && (h === e || e.contains(h)) })(), text: e.textContent.trim().slice(0, 40) } })`

// Every text the sky draws within 6 star radii of the middle, at eight clocks: its colour on the canvas pixels under its box just before it is
// drawn (its own halo or shadow is there by then). v: the ratio on the pixel worse than all but 5% of them, so a thin orbit line is not a ground.
const STAR = `(() => {
  S.reduced = false
  const fire = typeof starDrift === 'function' && (S.star.n > 0 || S.byId.get('sun').hidden)
  // the whole loop first, in one go: a window behind another is hidden (it paints none) and its timers run once a second
  Object.defineProperty(document, 'hidden', { value: false, configurable: true })
  window.requestIdleCallback = (f) => f()
  while (fire && starSprite.keys.length < OrbitFire.LOOP.keys) (starSprite.queued = false), starFire(starSprite.key.split(',')[0])
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }, L = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2])
  const cr = (a, b) => { const x = L(a), y = L(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
  const pc = document.createElement('canvas'); pc.width = pc.height = 1; const px = pc.getContext('2d', { willReadFrequently: true })
  const parse = (s) => { px.clearRect(0, 0, 1, 1); px.fillStyle = s; px.fillRect(0, 0, 1, 1); const d = px.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255] }
  const out = [], names = new Map(S.bodies.filter((b) => b.kind === 'planet').map((b) => [b.label, 'planet name']))
  const R = () => (typeof starR === 'function' ? starR() : rpx(S.byId.get('sun').size)) // a panel from before the star has none
  let at = 0
  const real = g.fillText, line = g.strokeText
  // the number twice: on the bare ball, just before its pale outline goes under it, and on the outline
  g.strokeText = function (txt, x, y) {
    if (S.star && txt === String(S.star.n) && Math.hypot(x - scrX(0), y - scrY(0)) < 3) { const f = g.fillStyle; g.fillStyle = rgba(COL.starInk, 1); see('number, bare', txt, x, y); g.fillStyle = f }
    return line.call(g, txt, x, y)
  }
  g.fillText = function (txt, x, y) {
    const kind = S.star && txt === String(S.star.n) && Math.hypot(x - scrX(0), y - scrY(0)) < 3 ? 'number' : txt === S.byId.get('sun').label ? 'sun name' : names.get(txt)
    const shadow = String(g.fillStyle).startsWith('rgba(4, 7, 16')
    if (kind && !shadow) see(kind, txt, x, y)
    return real.call(g, txt, x, y)
  }
  function see(kind, txt, x, y) {
      const m = g.measureText(txt), l = x - m.actualBoundingBoxLeft, r = x + m.actualBoundingBoxRight, t = y - m.actualBoundingBoxAscent, b = y + m.actualBoundingBoxDescent
      const away = Math.hypot(Math.max(l - scrX(0), 0, scrX(0) - r), Math.max(t - scrY(0), 0, scrY(0) - b)) / R()
      if (away < 6) {
        const f = parse(g.fillStyle); f[3] *= g.globalAlpha
        const k = S.dpr, d = g.getImageData(Math.round(l * k), Math.round(t * k), Math.max(1, Math.round((r - l) * k)), Math.max(1, Math.round((b - t) * k))).data, v = []
        for (let i = 0; i < d.length; i += 4) { const q = [d[i], d[i + 1], d[i + 2]]; v.push(cr([0, 1, 2].map((j) => f[j] * f[3] + q[j] * (1 - f[3])), q)) }
        v.sort((a, b) => a - b)
        out.push({ kind, txt, at, away: +away.toFixed(1), v: +v[Math.floor(v.length * 0.05)].toFixed(2), mid: +v[v.length >> 1].toFixed(2) })
      }
  }
  const phase = (k) => { if (fire) starSprite.from = S.t - k } // each clock a second further round the star's loop
  let turn = 0
  for (at of [0, 37, 120, 233, 401, 555, 777, 940]) { S.clock = S.t = at; phase(turn++); S.lastDraw = 0; S.raf = 0; S.last = 0; place(0); for (let i = 0; i < 2; i++) { if (i === 0) out.mark = out.length; else out.length = out.mark; S.lastDraw = 0; S.last = 1e9; frame(1e9 + 100) } cancelAnimationFrame(S.raf) }
  return out
})()`

const BOTH: Sky[] = ['light', 'dark']
const cmd = process.argv[2]
if (cmd === 'shots') {
  mkdirSync(OUT, { recursive: true })
  const only = arg('only', '')
  await each(BOTH.flatMap(pages).filter((p) => p.name.startsWith(only)), async (t, p) => {
    const { data } = await t.cdp('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(OUT, p.name + '.png'), Buffer.from(data, 'base64'))
  })
  console.log('shots in ' + OUT)
} else if (cmd === 'contrast') {
  const worst: Record<Sky, Map<string, [number, string]>> = { light: new Map(), dark: new Map() }
  const sky: Record<Sky, unknown> = { light: null, dark: null }
  await each(BOTH.flatMap(pages), async (t, p) => {
    const r = await t.run(CONTRAST)
    const drawn: Sky = await t.run("document.documentElement.dataset.sky || 'dark'")
    sky[drawn] = r.sky
    for (const [k, v] of Object.entries(r.text) as [string, number][]) if (!worst[drawn].has(k) || worst[drawn].get(k)![0] > v) worst[drawn].set(k, [v, p.name])
  })
  for (const s of BOTH) {
    const rows = [...worst[s]].sort((a, b) => a[1][0] - b[1][0])
    console.log(`${s}: ${rows.length} kinds of text, sky pixels ${JSON.stringify(sky[s])}`)
    for (const [k, [v, at]] of rows.slice(0, 14)) console.log(`  ${v < 4.5 ? 'LOW ' : '    '}${v}  ${k}  (${at})`)
    // a rail row a hovered bot has dimmed on purpose, back when the pointer leaves: printed, not failed on
    if (rows.some(([k, [v]]) => v < 4.5 && !k.startsWith('dimmed: '))) process.exitCode = 1
  }
} else if (cmd === 'star') {
  const worst = new Map<string, { v: number; mid: number; note: string; n: number; low: number }>()
  const only = arg('only', '')
  await each(BOTH.flatMap(starPages).filter((p) => p.name.startsWith(only)), async (t, p) => {
    for (const r of await t.run(STAR)) {
      const k = `${p.theme} ${p.name.split('-')[1].padEnd(8)} ${r.kind}`
      const w = worst.get(k) ?? { v: Infinity, mid: 0, note: '', n: 0, low: 0 }
      w.n++
      if (r.v < 4.5) w.low++
      if (r.v < w.v) Object.assign(w, { v: r.v, mid: r.mid, note: `${r.txt}, ${p.w} px, clock ${r.at}, ${r.away} star radii out` })
      worst.set(k, w)
    }
  })
  for (const [k, w] of [...worst].sort()) console.log(`${w.v < 4.5 ? 'LOW ' : '    '}${k.padEnd(28)} ${w.v} (middle pixel ${w.mid}), ${w.low} of ${w.n} low  ${w.note}`)
  // starsun0, a sun at rest in its old bloom, was low before the star came (orbit-6es): printed, not failed on
  if ([...worst].some(([k, w]) => w.v < 4.5 && !k.includes('starsun0'))) process.exitCode = 1
} else if (cmd === 'fire') {
  // In a fresh page, as a person meets it: the picture a new state shows at once, then the loop's keys painted in slices while the sky runs.
  // A slice is timed as the page's own idle task, whole; the wall clock counts a slice the machine took away from Chrome too.
  const c = await chrome(PANEL)
  try {
    const t = await c.tab()
    for (const scale of [1, 2]) for (const size of [19, 29, 36]) for (const state of ['calm', 'burn', 'old']) {
      await t.open({ name: 'fire', w: size === 19 ? 440 : 800, h: 900, theme: 'dark', snap: waiting(0, { sun: true }), scale }) // a sun at rest: no fire painted yet
      const m = await t.run(`(async () => {
        const slices = [], ask = requestIdleCallback
        window.requestIdleCallback = (f, o) => ask((d) => { const a = performance.now(); f(d); slices.push(performance.now() - a) }, o)
        STAR.made = [${size}]; S.reduced = false
        const a = performance.now(); starFire('${state}').all.getContext('2d'); const first = performance.now() - a
        while (starSprite.keys.length < OrbitFire.LOOP.keys && performance.now() - a < 60000) { starFire('${state}'); await new Promise((r) => setTimeout(r, 0)) }
        const all = [...starSprite.keys, starSprite.all, starSprite.ball].filter(Boolean)
        slices.sort((x, y) => x - y)
        return { first, long: slices.at(-1), p99: slices[Math.floor(slices.length * 0.99)], n: slices.length, sum: slices.reduce((x, y) => x + y, 0), mb: all.reduce((n, k) => n + k.width * k.height * 4, 0) / 1e6 } })()`)
      const long = Math.max(m.first, m.long)
      console.log(`${state.padEnd(5)} ${size} px at ${scale}x: first ${m.first.toFixed(1)} ms, longest slice ${m.long.toFixed(1)} (99% under ${m.p99.toFixed(1)}), ${m.n} slices, ${Math.round(m.sum)} ms in all, ${m.mb.toFixed(1)} MB${long > 16 ? '  OVER 16 ms' : ''}${m.mb > 10 ? '  OVER 10 MB' : ''}`)
      if (long > 16 || m.mb > 10) process.exitCode = 1
    }
  } finally {
    await c.close()
  }
} else if (cmd === 'loop') {
  // The drift itself, all 120 steps, 2x, the rest of the sky held: PNG frames of the middle of the sky, for a GIF (DEVELOP.md has the ffmpeg line).
  const c = await chrome(PANEL)
  try {
    const t = await c.tab()
    for (const [name, snap, theme] of [['waiting', waiting(3), 'dark'], ['old', waiting(9, { old: true }), 'dark'], ['calm', waiting(0), 'dark'], ['calmday', waiting(0), 'light']] as const) {
      if (!name.startsWith(arg('only', ''))) continue
      mkdirSync(join(OUT, name), { recursive: true })
      await t.open({ name: 'loop', w: 800, h: 900, theme, snap, scale: 2 })
      const at = await t.run(`(async () => { S.reduced = false; S.clock = S.t = 40; kick(); while (starSprite.keys.length < OrbitFire.LOOP.keys) await new Promise((r) => setTimeout(r, 30))
        const b = cv.getBoundingClientRect(); return { x: b.left + scrX(0) - 117, y: b.top + scrY(0) - 117 } })()`)
      for (let f = 0; f < 120; f++) {
        await t.run(`starSprite.from = S.t - (${f} + 0.5) / 15; S.lastDraw = 0; frame(performance.now()); starSprite.step === ${f} || Promise.reject(new Error('step ' + starSprite.step))`)
        const { data } = await t.cdp('Page.captureScreenshot', { format: 'png', clip: { ...at, width: 234, height: 234, scale: 1 } })
        writeFileSync(join(OUT, name, String(f).padStart(3, '0') + '.png'), Buffer.from(data, 'base64'))
      }
      console.log(`${name}: 120 frames in ${join(OUT, name)}`)
    }
  } finally {
    await c.close()
  }
} else if (cmd === 'drift') {
  // What the drift costs: Chrome's whole CPU time (page, GPU and browser processes) with the star still, drifting, and painted live at half
  // its size, taking turns in one page, so the machine's load hits all alike. Points are of one core.
  const secs = Number(arg('seconds', '4'))
  const rounds = Number(arg('rounds', '6'))
  const w = Number(arg('w', '1600'))
  const c = await chrome(PANEL)
  try {
    const { gpu } = await c.browser('SystemInfo.getInfo')
    console.log(`canvas: ${gpu.featureStatus['2d_canvas']}, ${gpu.devices[0]?.deviceString}`)
    const t = await c.tab()
    const cpu = async () => (await c.browser('SystemInfo.getProcessInfo')).processInfo.reduce((n: number, p: any) => n + p.cpuTime, 0)
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
    for (const [name, snap] of [['old', waiting(3, { old: true })], ['calm', waiting(0)]] as const) {
      await t.open({ name: 'drift', w, h: 1000, theme: 'dark', snap, motion: 'full', scale: 2 })
      await t.run(`(async () => { while (!starSprite || starSprite.keys.length < OrbitFire.LOOP.keys) await new Promise((r) => setTimeout(r, 50))
        window.real = { drift: starDrift, frame }; window.times = []
        window.live = (fps) => (s) => { const f = Math.floor(S.t * fps); if (s.liveAt === f) return; s.liveAt = f
          const R = Math.round(s.R / 2), st = s.key.split(',')[0], n = OrbitFire.side(R, st), c = s.small ??= makeCanvas(n, n), i = new ImageData(n, n), x = s.all.getContext('2d')
          OrbitFire.paint(R, st, i.data, (f / fps) % 8); c.getContext('2d').putImageData(i, 0, 0); x.clearRect(0, 0, s.film.side, s.film.side); x.drawImage(c, 0, 0, s.film.side, s.film.side); starBall(s) }
        window.modes = { still: () => {}, drift: real.drift, 'live 12': live(12), 'live 6': live(6) }
        frame = (ts) => { const a = performance.now(); real.frame(ts); if (S.lastDraw === ts) times.push(performance.now() - a) } })()`)
      const names = arg('modes', 'still,drift,live 12,live 6').split(',') // still first: the others are counted from it
      const got: Record<string, { cpu: number[]; ms: number[]; long: number; fps: number[] }> = Object.fromEntries(names.map((n) => [n, { cpu: [], ms: [], long: 0, fps: [] }]))
      for (let k = 0; k < rounds; k++) for (const m of k % 2 ? [...names].reverse() : names) {
        await t.run(`starDrift = modes['${m}']; starSprite.step = null; starSprite.liveAt = null; 0`)
        await wait(300)
        await t.run('times = []; 0')
        const [a, a0] = [await cpu(), performance.now()]
        await wait(secs * 1000)
        const [b, b0] = [await cpu(), performance.now()]
        const ms: number[] = await t.run('times')
        got[m].cpu.push(((b - a) * 100000) / (b0 - a0))
        got[m].fps.push((ms.length * 1000) / (b0 - a0))
        got[m].ms.push(...ms)
        got[m].long = Math.max(got[m].long, ...ms)
      }
      const mid = (v: number[]) => [...v].sort((x, y) => x - y)[v.length >> 1]
      const f1 = (v: number) => v.toFixed(1)
      for (const m of names) {
        const g = got[m]
        const extra = g.cpu.map((v, i) => v - got.still.cpu[i])
        console.log(`${name} ${m.padEnd(7)} CPU ${f1(mid(g.cpu))}% of a core (${g.cpu.map(f1).join(' ')}), over still ${f1(mid(extra))} points (middle half ${f1([...extra].sort((x, y) => x - y)[extra.length >> 2])} to ${f1([...extra].sort((x, y) => x - y)[(extra.length * 3) >> 2])}); frame ${mid(g.ms).toFixed(2)} ms, longest ${f1(g.long)}, over 16 ms ${g.ms.filter((v) => v > 16).length} of ${g.ms.length}; ${f1(mid(g.fps))} fps`)
      }
    }
  } finally {
    await c.close()
  }
} else if (cmd === 'header') {
  const list = BOTH.flatMap((theme) => [360, 400, 440, 520, 620, 700, 800].flatMap((w): Page[] => [{ name: `h-${theme}-${w}`, w, h: 700, theme, snap: full() }, { name: `hc-${theme}-${w}`, w, h: 700, theme, snap: calm(full()), script: 'S.calm = { quietSince: Date.now() - 740 * 60000, dayStart: null }; renderCalm(S.raw)' }, { name: `hz-${theme}-${w}`, w, h: 700, theme, snap: full(), script: "zoom('p:p-1')" }]))
  const lines: string[] = []
  await each(list, async (t, p) => {
    const parts = await t.run(HEADER)
    const cut = parts.filter((x: any) => x.id !== 'status' && x.id !== 'score' && (x.l < 0 || x.r > p.w + 0.5 || x.over > 1 || !x.hit))
    if (cut.length) process.exitCode = 1
    lines.push(`${p.name}: ${cut.length ? 'CUT ' + cut.map((x: any) => `${x.id} ${Math.round(x.l)}-${Math.round(x.r)}`).join(', ') : 'fits'}  | ${parts.filter((x: any) => x.id !== 'score' && x.id !== 'status').map((x: any) => x.text || x.id).join(' | ')}`)
  })
  console.log(lines.sort().join('\n'))
} else if (cmd === 'perf') {
  // One page that changes sky every few frames, so both skies meet the same load. script: the time frame() takes, as the panel's own
  // orbit.perf reports it. paint: the same frame with a pixel read after it, the canvas held to the CPU, so its drawing is finished and counted
  // (on the GPU a read makes Chrome move the canvas between the two and the numbers mean nothing).
  const secs = Number(arg('seconds', '40'))
  for (const mode of ['script', 'paint'] as const) {
    const c = await chrome(PANEL, mode === 'paint' ? ['--disable-accelerated-2d-canvas'] : [])
    const t = await c.tab()
    await t.open({ name: 'perf-' + mode, w: 1600, h: 1000, theme: 'dark', snap: full(), motion: 'full' })
    const ms: Record<Sky, number[]> = await t.run(`(async () => {
      const out = { light: [], dark: [] }, end = performance.now() + ${(secs * 1000) / 2}
      const pause = () => new Promise((r) => setTimeout(r, 0))
      const once = () => { S.lastDraw = 0; S.last = performance.now() - 33; const a = performance.now(); frame(performance.now()); ${mode === 'paint' ? 'g.getImageData(0, 0, 1, 1);' : ''} const b = performance.now() - a; cancelAnimationFrame(S.raf); return b }
      for (let k = 0; performance.now() < end; k++) for (const sky of k % 2 ? ['light', 'dark'] : ['dark', 'light']) {
        document.documentElement.className = sky; LAB.on.theme({ colorScheme: sky }); await pause()
        for (let i = 0; i < 6; i++) (once(), await pause()) // its sprites are drawn once: not a frame's cost
        const part = []
        for (let i = 0; i < 24; i++) (part.push(once()), await pause())
        out[sky].push(part.sort((x, y) => x - y)[12])
      }
      return out })()`)
    await c.close()
    const n = Math.min(ms.light.length, ms.dark.length)
    const mid = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1]
    const pairs = Array.from({ length: n }, (_, i) => ms.light[i] / ms.dark[i])
    console.log(`${mode}: light ${mid(ms.light).toFixed(2)} ms, dark ${mid(ms.dark).toFixed(2)} ms a frame; light/dark ${mid(pairs).toFixed(3)} (median of ${n} pairs of 24 frames, the middle half ${[...pairs].sort((x, y) => x - y).filter((_, i) => i === Math.floor(n / 4) || i === Math.floor((n * 3) / 4)).map((x) => x.toFixed(2)).join(' to ')})`)
  }
} else if (cmd === 'cost') {
  const c = await chrome(PANEL)
  const panels = { new: PANEL, old: resolve(arg('against', PANEL)) }
  const pct = (a: number[], q: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))]
  const f = (n: number) => n.toFixed(1)
  for (const tilt of arg('tilt', '0,50').split(',').map(Number)) for (const w of arg('widths', '1600,800,440').split(',').map(Number)) {
    const got: Record<string, { runs: number[][]; tails: string[] }> = { new: { runs: [], tails: [] }, old: { runs: [], tails: [] } }
    for (const order of [['new', 'old'], ['old', 'new']] as const) { // the tab made first can be the slow one, whatever is in it
      const tabs: { k: 'new' | 'old'; t: any }[] = []
      for (const k of order) {
        const t = await c.tab()
        const snap = orbitSky(12)
        snap.settings.tilt = tilt
        await t.open({ name: `cost-${k}-${w}`, w, h: w > 1000 ? 1000 : 900, theme: 'dark', snap, panel: panels[k] })
        await t.run('S.reduced = false; cancelAnimationFrame(S.raf); S.raf = 1; for (let t = 0; t < 40; t++) { S.clock = S.t = 900 + t; place(0) } 0') // compiled before it is timed
        tabs.push({ k, t })
      }
      for (let run = 0; run < Number(arg('runs', '4')); run++) {
        const ms: Record<string, number[]> = { new: [], old: [] }
        for (let s = 0; s < 252; s += 4) for (const { k, t } of s % 8 ? tabs : [...tabs].reverse()) ms[k].push(...(await t.run(`[0, 1, 2, 3].map((i) => { S.clock = S.t = ${s} + i; const a = performance.now(); place(0); return performance.now() - a })`)))
        for (const { k } of tabs) (got[k].runs.push(ms[k]), got[k].tails.push(f(pct(ms[k], 0.95))))
      }
      for (const { t } of tabs) await t.close()
    }
    const all = { new: got.new.runs.flat(), old: got.old.runs.flat() }
    for (const k of ['new', 'old'] as const) {
      // each second of the lap at its median over the runs: a slow second of the code is slow in every run, a slow moment of the Mac is not
      const own = got[k].runs[0].map((_, s) => pct(got[k].runs.map((r) => r[s]), 0.5))
      console.log(`${w} px, ${tilt} degrees, ${k}: median ${f(pct(all[k], 0.5))} ms, slowest 5% from ${f(pct(all[k], 0.95))} ms (by run ${got[k].tails.join(', ')}; the second half with its tab made ${k === 'new' ? 'last' : 'first'}), most ${f(Math.max(...all[k]))}; the same second over all runs: slowest 5% from ${f(pct(own, 0.95))}, most ${f(Math.max(...own))}`)
    }
    if (pct(all.new, 0.95) > 16 && pct(all.new, 0.95) > pct(all.old, 0.95)) process.exitCode = 1
  }
  await c.close()
} else {
  console.error('shots | contrast | star | fire | drift | loop | header | perf | cost')
  process.exitCode = 2
}
process.exit() // Chrome's helpers can hold its pipe open after it ends
