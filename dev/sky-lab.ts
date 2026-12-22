// Both skies in one headless Chrome (CDP, no Orca): the real panel/index.html with a stub `orca`, invented data and a held clock, so two
// runs draw the same pixels. Development only. Needs Google Chrome and node 22 or newer (WebSocket).
//   node --experimental-strip-types dev/sky-lab.ts shots    [--panel <dir>] [--out <dir>] [--only <name prefix>]   PNGs of every surface
//   node --experimental-strip-types dev/sky-lab.ts contrast [--panel <dir>]   every text node's ratio on what is behind it, and the real
//                                                           backdrop's darkest and lightest pixels; exits 1 under 4.5
//   node --experimental-strip-types dev/sky-lab.ts header   [--panel <dir>]   where the header's controls sit at narrow widths; exits 1 when one is cut
//   node --experimental-strip-types dev/sky-lab.ts perf     [--panel <dir>] [--seconds <n>]   frame time under full motion, light against
//                                                           dark on the crowded sky, taking turns so the machine's load hits both alike
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { dayOf } from '../src/history.ts'
import { NOW, realSky } from '../test/helpers/layout-sky.ts'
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
    ...[1600, 800, 440].flatMap((w) => [P('rest', w, full()), P('drawer', w, full(), { script: drawer }), P('large', w, full('large')), P('small', w, full('small'))]),
    P('real', 1600, realSky()), P('real', 800, realSky()), P('real', 440, realSky()),
    P('sun', 1600, withSun(full())),
    P('sunhover', 1600, withSun(full()), { script: "holdHover({ id: 'sun' })" }),
    ...[1600, 440].map((w) => P('history', w, withSun(full()), { script: "toggleSettings(true); SET.historyClear.click(); SET.historyAsk.scrollIntoView({ block: 'center' })" })),
    ...[1600, 800, 440].flatMap((w) => [P('held', w, held(full())), P('heldcard', w, held(full()), { script: "holdHover({ id: 'bot:' + S.snap.decide.items[S.snap.decide.items.length - 1].botId })" })]),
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
    const v = Math.min(...grounds(e).map((b) => cr(over(f, b), b))), k = (e.id ? '#' + e.id : e.className ? e.tagName.toLowerCase() + '.' + e.className : (e.parentElement.className || e.parentElement.tagName) + ' > ' + e.tagName.toLowerCase())
    if (!(k in out) || v < out[k]) out[k] = +v.toFixed(2) }
  return { sky: [lo, hi], text: out }
})()`
const HEADER = `[...document.querySelectorAll('header > *, #score > *')].filter((e) => e.getClientRects().length && getComputedStyle(e).display !== 'none').map((e) => { const r = e.getBoundingClientRect(); return { id: e.id || e.className, l: r.left, r: r.right, over: e.scrollWidth - e.clientWidth, hit: !e.matches('button') || (() => { const h = document.elementFromPoint(r.right - 3, (r.top + r.bottom) / 2); return !!h && (h === e || e.contains(h)) })(), text: e.textContent.trim().slice(0, 40) } })`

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
    if (rows.some(([, [v]]) => v < 4.5)) process.exitCode = 1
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
} else {
  console.error('shots | contrast | header | perf')
  process.exitCode = 2
}
process.exit() // Chrome's helpers can hold its pipe open after it ends
