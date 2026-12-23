// The store's images and the short recording for posts, from the real panel in headless Chrome with an invented sky and a held clock, so two
// runs draw the same pixels. Every bot, project and task name here is made up for the store; keep it that way. Development only.
//   node --experimental-strip-types dev/store.ts stills [--out <dir>]    the images the manifest names, 1600 x 1000 PNG (DEVELOP.md: to JPEG)
//   node --experimental-strip-types dev/store.ts video --out <dir> [--only wide|tall]
//                                                                        orbit.mp4 (1920 x 1080) and orbit-4x5.mp4 (1080 x 1350), 15 s at 30 fps, each with
//                                                                        a still; needs ffmpeg. Keep <dir> outside the plugin: a recording is never shipped in it
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { cluttered } from '../test/helpers/cluttered.ts'
import { withNeeds } from '../test/helpers/panel-vm.ts'
import { chrome } from './lab-chrome.ts'
import type { Page } from './lab-chrome.ts'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const arg = (k: string, d: string): string => (process.argv.includes('--' + k) ? process.argv[process.argv.indexOf('--' + k) + 1] : d)
const NOW = new Date(2026, 11, 22, 16, 40).getTime()
const MIN = 60_000
const H = 60 * MIN

// ---------------------------------------------------------------- the invented sky

const PLANETS = ['Kiosk', 'Harbor', 'Reports', 'Storefront', 'Notebook', 'Relay', 'Atlas', 'Handbook', 'Toolbox', 'Ledger', 'Archive', 'Beacon', 'Guide']
const FEW = ['Kiosk', 'Harbor', 'Storefront', 'Notebook', 'Atlas', 'Ledger', 'Guide']
const step = (n: number, text: string, state: string, more: Record<string, unknown> = {}) => ({ id: String(n), text, state, added: null, ...more })
const list = (items: unknown[], more: Record<string, unknown> = {}) => ({ source: 'beads', items, nowSince: NOW - 6 * MIN, finishedAt: null, ...more })
const astro = (id: string, planet: string, label: string, todo: unknown) => ({ id, label, state: 'working', since: NOW - 25 * MIN, progressAt: NOW - MIN, workspaceId: 'ws-' + id, planet: 'p:' + planet, project: PLANETS[Number(planet.slice(2))], terminalId: 'term-' + id, todo })
const bot = (id: string, name: string, kind: string, state: string, ago: number, more: Record<string, unknown> = {}) => ({ id, name, kind, agent: 'claude', purpose: '', chats: kind === 'station' ? 6 : 1, lastActivityAt: NOW - ago, state, since: NOW - ago, chat: 'c-' + id, workers: [], subs: [], astronauts: [], projects: [], ...more })
const q = (prompt: string, options: string[], rec: number | null) => ({ prompt, options, rec })
const WAITS: Array<{ id: string; bot: string; kind: string; ago: number; title: string; questions: unknown[] }> = [
  { id: 'w1', bot: 'Night shift', kind: 'station', ago: 48 * MIN, title: 'Deploy', questions: [q('Roll back the 02:10 deploy, or hold?', ['Roll back', 'Hold'], 1)] },
  { id: 'w2', bot: 'Lantern', kind: 'station', ago: 21 * MIN, title: 'Meter', questions: [q('Status bar only, or a panel too?', ['Status bar only', 'Plus a panel'], 0)] },
  { id: 'w3', bot: 'Inkwell', kind: 'satellite', ago: 9 * MIN, title: 'Guide headers', questions: [q('Which header style for the guide?', ['Plain', 'Numbered'], 0)] }
]

/** waits: how many of WAITS wait on you. few: a smaller sky, for the recording. without: a planet left out. began: when the waits did, in ms after NOW (the recording's). answered: the first of WAITS works on what you chose. tilt: the view angle. */
function sky(waits: number, { few = false, without = '', began = null as number | null, answered = false, tilt = 46 } = {}): any {
  const ago = (w: (typeof WAITS)[number]) => (began === null ? w.ago : -began)
  const s: any = cluttered()
  s.at = NOW
  s.planets.forEach((p: any, i: number) => {
    p.name = PLANETS[i]
    for (const m of p.moons) for (const a of m.agents) Object.assign(a, { state: 'working', since: NOW - (4 + i) * MIN })
  })
  s.planets = s.planets.filter((p: any) => (few ? FEW.includes(p.name) : p.name !== without))
  Object.assign(s.settings, { tilt, stuckAfter: 20 })
  s.history = { day: '2026-12-22', today: 12, total: 340, failed: 6, since: '2026-11-03', note: '' }
  s.bots = [
    bot('guide', 'Guidebook', 'station', 'idle', 3 * H, { projects: [{ id: 'p-12', name: 'Guide', planet: 'p:p-12' }] }),
    bot('bench', 'Bench', 'satellite', 'working', 25 * MIN, { astronauts: [astro('b1', 'p-4', 'Compare the two models', list([step(1, 'Baseline run', 'done'), step(2, 'Try variant A', 'done'), step(3, 'Try variant B', 'now'), step(4, 'Compare scores', 'todo')]))] }),
    ...WAITS.map((w, i) => bot(w.id, w.bot, w.kind, i < waits ? 'needs-you' : answered && i === 0 ? 'working' : 'idle', i < waits || answered ? ago(w) : w.ago)),
    bot('ferry', 'Ferry', 'station', 'working', 7 * MIN),
    ...['Postmark', 'Moss', 'Tinker', 'Quill'].slice(few ? 2 : 0).map((n, i) => bot('i' + i, n, i % 2 ? 'station' : 'satellite', 'idle', (2 + i) * H)),
    bot('shop', 'Shop crew', 'station', 'working', 25 * MIN, {
      projects: [{ id: 'p-3', name: 'Storefront', planet: 'p:p-3' }],
      astronauts: [
        astro('s1', 'p-3', 'Search filters', list([step(1, 'Read the story', 'done'), step(2, 'Find the filter component', 'done'), step(3, 'Add the filters', 'done'), step(4, 'Write tests', 'now'), step(5, 'Run them all', 'todo'), step(6, 'Fix lint', 'todo', { added: NOW - 4 * MIN })])),
        astro('s2', 'p-3', 'Price table', list([step(1, 'Pick the rows', 'done'), step(2, 'Write the table', 'done'), step(3, 'Check the totals', 'done'), step(4, 'Write it up', 'done')], { nowSince: null, finishedAt: NOW - 2 * MIN })),
        astro('s3', 'p-6', 'Checkout form', list([step(1, 'Map the form fields', 'now'), step(2, 'Wire the submit', 'todo')]))
      ]
    }) // last: its seat is on the right, where its card is clear of the star
  ]
  s.decide = { on: true, readOnly: false, items: WAITS.slice(0, waits).map((w, i) => ({ key: 'k' + i, botId: w.id, bot: w.bot, number: 10 + i, title: w.title, since: NOW - ago(w), note: null, sent: {}, questions: w.questions })) }
  s.sources = { down: null }
  return withNeeds(s)
}

// ---------------------------------------------------------------- the images

// 1280 x 800 at 1.25: 1600 x 1000 pixels with the words a quarter larger, for the store shows them small
const still = (name: string, theme: 'light' | 'dark', snap: any, script = ''): Page => ({ name, w: 1280, h: 800, scale: 1.25, theme, snap, script, now: NOW })
const row = (label: string) => `{ const r = [...S.railRows.values()].find((x) => x.textContent.startsWith(${JSON.stringify(label)})); r.dispatchEvent(new MouseEvent('mouseenter')) }`
// t: where the planets are when no card, and no name, is half under another (only a moving sky reads its clock, so it moves, with the clock held)
const at = (t: number, script: string) => `S.clock = S.t = ${t}; S.gen++; ${script}`
const hover = (h: unknown) => `holdHover(${JSON.stringify(h)})`
const moving = (p: Page): Page => ({ ...p, motion: 'full' })
// decide: the undo window's own timer never runs, so it is still open however long the capture takes
export const STILLS: Page[] = [
  moving(still('cover', 'dark', sky(3, { without: 'Archive' }), at(130, hover({ id: 'sun' })))),
  moving(still('light', 'light', sky(3), at(151, hover({ name: 'Night shift' })))),
  still('decide', 'dark', sky(3), "{ const st = setTimeout; window.setTimeout = (f, ms) => (ms >= DECIDE_GRACE_MS ? 0 : st(f, ms)) } toggleDecide(true); [...document.querySelectorAll('[data-act=choose]')].find((b) => b.textContent.includes('Hold')).click()"),
  moving(still('crew', 'dark', sky(0), at(259, hover({ name: 'Shop crew' })))),
  moving(still('todo', 'light', sky(0), at(199, row('Search filters'))))
]

async function stills(out: string) {
  mkdirSync(out, { recursive: true })
  const c = await chrome(join(ROOT, 'panel'))
  try {
    await Promise.all(STILLS.map(async (p) => {
      const t = await c.tab()
      await t.open(p)
      if (p.motion === 'full') await new Promise((r) => setTimeout(r, 1500)) // open() draws the frames of a held sky only
      await t.cdp('Page.captureScreenshot', { format: 'png' }) // thrown away: on a busy Mac the first one can miss a layer (a blank drawer, 2026-12-22)
      await new Promise((r) => setTimeout(r, 300))
      const { data } = await t.cdp('Page.captureScreenshot', { format: 'png' })
      writeFileSync(join(out, p.name + '.png'), Buffer.from(data, 'base64'))
      const err = await t.run('LAB.err')
      if (err.length) (console.error(`${p.name}: ${err.join(' | ')}`), (process.exitCode = 1))
    }))
  } finally {
    await c.close()
  }
  console.log('images in ' + out)
}

// ---------------------------------------------------------------- the recording

const FPS = 30
const SECONDS = 15
/** wide: under 960 px the rail is not docked, so the drawer opens over a sky that stays where it is (docked, the sky fits what is left in one frame: a jump). tall: the sidebar, for phones, seen from straight above, which fills its height. t: the sky's clock at the start, where the star's card will cut no planet and no name. */
const SHAPES = {
  wide: { file: 'orbit', w: 944, h: 531, px: [1920, 1080], tilt: 46, t: 61, from: [620, 470], rest: [700, 480] },
  tall: { file: 'orbit-4x5', w: 540, h: 675, px: [1080, 1350], tilt: 0, t: 262, from: [330, 560], rest: [130, 560] }
}
type Shape = (typeof SHAPES)[keyof typeof SHAPES]
/** What happens, and when (seconds): calm; a bot asks; the pointer goes to the star, reads its card and clicks; it picks Hold and closes the
 * drawer, which cancels nothing; the 6 seconds to undo pass in full; the bot has the answer and works, and the star is calm again. (In Orca that
 * last step comes when the bot has taken the answer and Orbit has read it, up to 45 seconds later.) */
const T = { ask: 2.2, toStar: 2.8, onStar: 3.6, clickStar: 4.8, toPick: 5.4, onPick: 6.1, clickPick: 6.6, toClose: 7.6, onClose: 8.3, clickClose: 8.6, away: 9, gone: 9.8, calm: 12.8, still: 4.4 }
const STAR_AT = "(() => { const r = $('star').getBoundingClientRect(); return [r.left + r.width * 0.78, r.top + r.height * 0.8] })()" // its lower right, so the pointer leaves the number in view
const HOLD_AT = "(() => { const r = [...document.querySelectorAll('[data-act=choose]')].find((b) => b.textContent.includes('Hold')).getBoundingClientRect(); return [r.left + r.width * 0.8, r.top + r.height * 0.7] })()"
const CLOSE_AT = "(() => { const r = document.querySelector('.dclose').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] })()"
// Everything the page times by itself (timers, intervals, idle work, animations) moves only when a frame is stepped: a slow capture never
// skips or speeds anything up, and every tab is in the same state at the same frame.
const HOLD_INTERVALS = 'LAB.v = 0; LAB.iv = []; window.setInterval = (f, ms) => LAB.iv.push({ f, ms, at: ms }); window.clearInterval = () => {}'
const HOLD_CLOCKS = `
LAB.q = []; LAB.idle = []; LAB.id = 1e6
Date.now = () => ${NOW} + LAB.v
performance.now = () => 60000 + LAB.v
window.requestAnimationFrame = () => 1; window.cancelAnimationFrame = () => {}
window.requestIdleCallback = (f) => LAB.idle.push(f)
window.setTimeout = (f, ms = 0) => { LAB.q.push({ id: ++LAB.id, at: LAB.v + ms, f }); return LAB.id }
window.clearTimeout = (id) => { LAB.q = LAB.q.filter((x) => x.id !== id) }
LAB.snap = S.raw
{ const r = orca.plugin.request; orca.plugin.request = async (n, i) => (n === 'orbit.snapshot' ? LAB.snap : r(n, i)) }
LAB.post = (snap) => { LAB.snap = snap; LAB.on['orbit.snapshot'](snap) }
LAB.draw = () => { S.raf = 0; S.lastDraw = 0; frame(performance.now()); const f = LAB.idle.splice(0); for (const g of f) g() }
LAB.step = (ms) => {
  LAB.v += ms
  for (const x of LAB.q.filter((x) => x.at <= LAB.v)) { LAB.q = LAB.q.filter((y) => y !== x); x.f() }
  for (const x of LAB.iv) if (x.at <= LAB.v) { x.at += x.ms; x.f() }
  LAB.draw()
  for (const a of document.getAnimations()) { a.pause(); a.t0 ??= LAB.v; a.currentTime = LAB.v - a.t0 }
}
{ const p = document.createElement('div'); LAB.ptr = p
  p.style.cssText = 'position:fixed;left:0;top:0;z-index:99;pointer-events:none;opacity:0;width:0;height:0'
  p.innerHTML = '<i style="position:absolute;left:-17px;top:-17px;width:34px;height:34px;box-sizing:border-box;border:2px solid #fff;border-radius:50%;opacity:0"></i><svg width="20" height="26" viewBox="0 0 20 26" style="position:absolute;left:-2px;top:-2px;filter:drop-shadow(0 1px 2px rgba(0,0,0,.6))"><path d="M2 2v19l5-4.6 3.2 7.2 3.4-1.5-3.2-7.1H17z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>'
  document.body.append(p) }
LAB.point = (x, y, o, ring) => { LAB.ptr.style.transform = 'translate(' + x + 'px,' + y + 'px)'; LAB.ptr.style.opacity = o; const i = LAB.ptr.firstChild; i.style.opacity = ring < 1 ? 1 - ring : 0; i.style.transform = 'scale(' + (0.4 + 0.8 * ring) + ')' }
// Not Chrome's own mouse (Input.dispatchMouseEvent): after a layout change it says the pointer moved, at half its place on a 2x page, and what
// lies there opens. The star has the focus once the drawer closes; after a mouse's click Chrome draws no ring round it, so none here.
LAB.mouse = (type, x, y) => document.elementFromPoint(x, y).dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true }))
{ const st = document.createElement('style'); st.textContent = '.star:focus-visible { outline: none }'; document.head.append(st) }
S.last = 0; for (let i = 0; i < 20; i++) LAB.draw(); LAB.step(1)`

const ease = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u))
async function record(c: Awaited<ReturnType<typeof chrome>>, s: Shape, out: string) {
  const dir = mkdtempSync(join(tmpdir(), 'orbit-video-'))
  const total = Math.round(SECONDS * FPS)
  const TABS = 5 // each steps through every frame, so all are in the same state, and captures its own share
  const WARM = 4 // frames a tab captures and drops before its share: its first ones come out with the rail and the drawer blank
  const look = { few: true, tilt: s.tilt }
  try {
    await Promise.all(Array.from({ length: TABS }, async (_, k) => {
      const t = await c.tab()
      await t.open({ name: s.file + k, w: s.w, h: s.h, scale: s.px[0] / s.w, theme: 'dark', snap: sky(0, look), motion: 'full', now: NOW, before: HOLD_INTERVALS, answer: { 'orbit.decide.choose': { ok: true, sent: { label: 'Hold', at: NOW }, message: '' } } })
      await t.run(`S.t = ${s.t}; ` + HOLD_CLOCKS + '; 0')
      let at = s.from // where the pointer is, and where it goes
      let to = s.from
      const mouse = (...types: string[]) => t.run(types.map((e) => `LAB.mouse('${e}', ${at[0]}, ${at[1]})`).join('; ') + '; 0')
      const start = Math.ceil((total * k) / TABS)
      const end = Math.ceil((total * (k + 1)) / TABS)
      for (let i = 0; i < end; i++) {
        const on = (sec: number) => Math.round(sec * FPS) === i
        const sec = i / FPS
        if (on(T.ask)) await t.run(`LAB.post(${JSON.stringify(sky(1, { ...look, began: T.ask * 1000 }))}); 0`)
        if (on(T.toStar)) to = await t.run(STAR_AT)
        if (on(T.toPick)) to = await t.run(HOLD_AT)
        if (on(T.toClose)) to = await t.run(CLOSE_AT)
        if (on(T.away)) to = s.rest
        // the page hears of the pointer where it stops, not on the way, so no other card opens as it passes
        if (on(T.onStar) || on(T.onPick) || on(T.onClose)) (at = to), await mouse('pointermove')
        if (on(T.clickStar) || on(T.clickPick) || on(T.clickClose)) await mouse('pointerdown', 'pointerup', 'click')
        if (on(T.gone)) at = to
        if (on(T.calm)) await t.run(`LAB.post(${JSON.stringify(sky(0, { ...look, began: T.calm * 1000, answered: true }))}); 0`)
        const leg = sec < T.onStar ? [T.toStar, T.onStar] : sec < T.onPick ? [T.toPick, T.onPick] : sec < T.onClose ? [T.toClose, T.onClose] : [T.away, T.gone]
        const u = ease((sec - leg[0]) / (leg[1] - leg[0]))
        const shown = sec < T.onStar ? ease((sec - T.toStar) / 0.3) : 1 - ease((sec - T.gone + 0.4) / 0.4)
        const ring = Math.min(1, ...[T.clickStar, T.clickPick, T.clickClose].map((q) => (sec >= q ? (sec - q) / 0.4 : 1)))
        await t.run(`LAB.point(${at[0] + (to[0] - at[0]) * u}, ${at[1] + (to[1] - at[1]) * u}, ${shown}, ${ring}); LAB.step(${1000 / FPS})`)
        if (i < start - WARM) continue
        const { data } = await t.cdp('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true })
        if (i >= start) writeFileSync(join(dir, String(i).padStart(4, '0') + '.png'), Buffer.from(data, 'base64'))
      }
      const err = await t.run('LAB.err')
      if (err.length) (console.error(`video: ${err.join(' | ')}`), (process.exitCode = 1))
      await t.close()
    }))
    const mp4 = join(out, s.file + '.mp4')
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', join(dir, '%04d.png'), '-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-pix_fmt', 'yuv420p', '-vf', `scale=${s.px.join(':')}:out_color_matrix=bt709:out_range=tv`, '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-movflags', '+faststart', '-map_metadata', '-1', mp4])
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', join(dir, String(Math.round(T.still * FPS)).padStart(4, '0') + '.png'), '-vf', `scale=${s.px.join(':')}`, '-map_metadata', '-1', join(out, s.file + '-still.png')])
    console.log(`${mp4}: ${total} frames`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
async function video(out: string) {
  mkdirSync(out, { recursive: true })
  const c = await chrome(join(ROOT, 'panel'))
  try {
    for (const [name, s] of Object.entries(SHAPES)) if (arg('only', name) === name) await record(c, s, out)
  } finally {
    await c.close()
  }
}

const cmd = process.argv[2]
if (cmd === 'stills') await stills(resolve(arg('out', join(ROOT, 'shots', 'store'))))
else if (cmd === 'video' && process.argv.includes('--out')) await video(resolve(arg('out', '')))
else {
  console.error('stills [--out <dir>] | video --out <dir> [--only wide|tall]')
  process.exitCode = 2
}
process.exit()
