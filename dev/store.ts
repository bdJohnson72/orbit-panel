// The store's images and the short recording for posts, from the real panel in headless Chrome with an invented sky and a held clock, so two
// runs draw the same pixels. Every bot, project and task name here is made up for the store; keep it that way. Development only.
//   node --experimental-strip-types dev/store.ts stills [--out <dir>]    the images the manifest names, 1600 x 1000 PNG (DEVELOP.md: to JPEG)
//   node --experimental-strip-types dev/store.ts video --out <dir>       orbit.mp4 (1920 x 1080, 30 fps, about 15 s) and orbit-still.png; needs ffmpeg.
//                                                                        Keep <dir> outside the plugin: a recording is never shipped in it
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { cluttered } from '../test/helpers/cluttered.ts'
import { withNeeds } from '../test/helpers/panel-vm.ts'
import { THEMES, chrome } from './lab-chrome.ts'
import type { Page } from './lab-chrome.ts'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const arg = (k: string, d: string): string => (process.argv.includes('--' + k) ? process.argv[process.argv.indexOf('--' + k) + 1] : d)
const NOW = new Date(2026, 11, 22, 16, 40).getTime()
const MIN = 60_000
const H = 60 * MIN

// ---------------------------------------------------------------- the invented sky

const PLANETS = ['Kiosk', 'Harbor', 'Reports', 'Storefront', 'Notebook', 'Relay', 'Atlas', 'Handbook', 'Toolbox', 'Ledger', 'Archive', 'Beacon', 'Guide']
const step = (n: number, text: string, state: string, more: Record<string, unknown> = {}) => ({ id: String(n), text, state, added: null, ...more })
const list = (items: unknown[], more: Record<string, unknown> = {}) => ({ source: 'beads', items, nowSince: NOW - 6 * MIN, finishedAt: null, ...more })
const astro = (id: string, planet: string, label: string, todo: unknown) => ({ id, label, state: 'working', since: NOW - 25 * MIN, progressAt: NOW - MIN, workspaceId: 'ws-' + id, planet: 'p:' + planet, project: planet, terminalId: 'term-' + id, todo })
const bot = (id: string, name: string, kind: string, state: string, ago: number, more: Record<string, unknown> = {}) => ({ id, name, kind, agent: 'claude', purpose: '', chats: kind === 'station' ? 6 : 1, lastActivityAt: NOW - ago, state, since: NOW - ago, chat: 'c-' + id, workers: [], subs: [], astronauts: [], projects: [], ...more })
const q = (prompt: string, options: string[], rec: number | null) => ({ prompt, options, rec })
const WAITS: Array<{ id: string; bot: string; kind: string; ago: number; title: string; questions: unknown[] }> = [
  { id: 'w1', bot: 'Night shift', kind: 'station', ago: 48 * MIN, title: 'The 02:10 deploy', questions: [q('Roll back the 02:10 deploy, or hold?', ['Roll back', 'Hold'], 1), q('Tell the on-call channel now?', ['Post now', 'After the call'], 0)] },
  { id: 'w2', bot: 'Lantern', kind: 'station', ago: 21 * MIN, title: 'Meter', questions: [q('Status bar only, or a panel too?', ['Status bar only', 'Plus a panel'], 0)] },
  { id: 'w3', bot: 'Inkwell', kind: 'satellite', ago: 9 * MIN, title: 'Guide headers', questions: [q('Which header style for the guide?', ['Plain', 'Numbered'], 0)] }
]

/** waits: how many of WAITS wait on you. sun: a project in the middle. fresh: they began just now. */
function sky(waits: number, sun = false, fresh = false): any {
  const ago = (w: (typeof WAITS)[number]) => (fresh ? 0 : w.ago)
  const s: any = cluttered()
  s.at = NOW
  s.planets.forEach((p: any, i: number) => {
    p.name = PLANETS[i]
    for (const m of p.moons) for (const a of m.agents) Object.assign(a, { state: 'working', since: NOW - (4 + i) * MIN })
  })
  if (sun) {
    s.sun = { mode: 'project', label: 'Harbor', project: 'Harbor' }
    s.inner = s.planets[1].moons
    s.planets.splice(1, 1)
    s.settings.center = 'project:p-1'
  }
  Object.assign(s.settings, { tilt: 46, stuckAfter: 20 })
  s.history = { day: '2026-12-22', today: 12, total: 340, failed: 6, since: '2026-11-03', note: '' }
  s.bots = [
    bot('shop', 'Shop crew', 'station', 'working', 25 * MIN, {
      projects: [{ id: 'p-3', name: 'Storefront', planet: 'p:p-3' }],
      astronauts: [
        astro('s1', 'p-3', 'Search filters', list([step(1, 'Read the story', 'done'), step(2, 'Find the filter component', 'done'), step(3, 'Add the filters', 'done'), step(4, 'Writing the tests', 'now'), step(5, 'Run the tests', 'todo'), step(6, 'Fix lint', 'todo', { added: NOW - 4 * MIN })])),
        astro('s2', 'p-3', 'Price table', list([step(1, 'Pick the rows', 'done'), step(2, 'Write the table', 'done'), step(3, 'Check the totals', 'done'), step(4, 'Write it up', 'done')], { nowSince: null, finishedAt: NOW - 2 * MIN })),
        astro('s3', 'p-3', 'Checkout form', list([step(1, 'Map the form fields', 'now'), step(2, 'Wire the submit', 'todo')]))
      ]
    }),
    bot('guide', 'Guidebook', 'station', 'idle', 3 * H, { projects: [{ id: 'p-12', name: 'Guide', planet: 'p:p-12' }] }),
    bot('bench', 'Bench', 'satellite', 'working', 25 * MIN, { astronauts: [astro('b1', 'p-4', 'Compare the two models', list([step(1, 'Baseline run', 'done'), step(2, 'Try variant A', 'done'), step(3, 'Try variant B', 'now'), step(4, 'Compare scores', 'todo')]))] }),
    ...WAITS.map((w, i) => bot(w.id, w.bot, w.kind, i < waits ? 'needs-you' : 'idle', ago(w))),
    bot('ferry', 'Ferry', 'station', 'working', 7 * MIN),
    ...['Postmark', 'Moss', 'Tinker', 'Quill'].map((n, i) => bot('i' + i, n, i % 2 ? 'station' : 'satellite', 'idle', (2 + i) * H))
  ]
  s.decide = { on: true, readOnly: false, items: WAITS.slice(0, waits).map((w, i) => ({ key: 'k' + i, botId: w.id, bot: w.bot, number: 10 + i, title: w.title, since: NOW - ago(w), note: null, sent: {}, questions: w.questions })) }
  s.sources = { down: null }
  return withNeeds(s)
}

// ---------------------------------------------------------------- the images

const still = (name: string, theme: 'light' | 'dark', snap: any, script = ''): Page => ({ name, w: 1600, h: 1000, theme, snap, script, now: NOW })
const row = (label: string) => `{ const r = [...S.railRows.values()].find((x) => x.textContent.startsWith(${JSON.stringify(label)})); r.dispatchEvent(new MouseEvent('mouseenter')) }`
// decide: the undo window's own timer never runs, so it is still open however long the capture takes
const STILLS: Page[] = [
  still('cover', 'dark', sky(3)),
  still('light', 'light', sky(3)),
  still('decide', 'dark', sky(3), "{ const st = setTimeout; window.setTimeout = (f, ms) => (ms >= DECIDE_GRACE_MS ? 0 : st(f, ms)) } toggleDecide(true); [...document.querySelectorAll('[data-act=choose]')].find((b) => b.textContent.includes('Hold')).click()"),
  // the planets where the sun's card covers none of them: only a moving sky reads its clock, so this one moves, with the clock held
  { ...still('history', 'dark', sky(0, true), "S.clock = S.t = 100; S.gen++; holdHover({ id: 'sun' })"), motion: 'full' },
  still('todo', 'light', sky(0), row('Search filters'))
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
const SECONDS = 15.5
/** What happens, and when (seconds): Orca's theme turns dark, a bot asks, the drawer opens from its key, and an option is picked. */
const EVENTS: Array<[number, string]> = [
  [5, `document.documentElement.className = 'dark'; document.documentElement.style.cssText = ${JSON.stringify(THEMES.dark)}; LAB.on.theme({ colorScheme: 'dark' })`],
  [7.5, `LAB.snap = ${JSON.stringify(sky(1, false, true))}; LAB.on['orbit.snapshot'](LAB.snap)`],
  [9.3, "dispatchEvent(new KeyboardEvent('keydown', { key: 'd' }))"],
  [12, "dispatchEvent(new KeyboardEvent('keydown', { key: '2' }))"]
]
// The page's clocks and timers move only when a frame is stepped, so a slow capture never skips or speeds anything up.
const HOLD_CLOCKS = `
LAB.v = 0; LAB.q = []; LAB.id = 1e6
Date.now = () => ${NOW} + LAB.v
performance.now = () => 60000 + LAB.v
window.requestAnimationFrame = () => 1; window.cancelAnimationFrame = () => {}
window.setTimeout = (f, ms = 0) => { LAB.q.push({ id: ++LAB.id, at: LAB.v + ms, f }); return LAB.id }
window.clearTimeout = (id) => { LAB.q = LAB.q.filter((x) => x.id !== id) }
LAB.snap = S.raw
{ const r = orca.plugin.request; orca.plugin.request = async (n, i) => (n === 'orbit.snapshot' ? LAB.snap : r(n, i)) }
LAB.step = (ms) => {
  LAB.v += ms
  for (const x of LAB.q.filter((x) => x.at <= LAB.v)) { LAB.q = LAB.q.filter((y) => y !== x); x.f() }
  S.raf = 0; S.lastDraw = 0; frame(performance.now())
  for (const a of document.getAnimations()) { a.pause(); a.t0 ??= LAB.v; a.currentTime = LAB.v - a.t0 }
}
S.last = 0; S.t = 40; LAB.step(1)`

async function video(out: string) {
  mkdirSync(out, { recursive: true })
  const dir = mkdtempSync(join(tmpdir(), 'orbit-video-'))
  const total = Math.round(SECONDS * FPS)
  const c = await chrome(join(ROOT, 'panel'))
  const TABS = 5 // each steps through every frame, so all are in the same state, and captures its own share
  const WARM = 4 // frames a tab captures and drops before its share: its first ones come out with the rail and the drawer blank
  try {
    await Promise.all(Array.from({ length: TABS }, async (_, k) => {
      const t = await c.tab()
      await t.open({ name: 'video-' + k, w: 1280, h: 720, scale: 1.5, theme: 'light', snap: sky(0), motion: 'full', now: NOW })
      await t.run(HOLD_CLOCKS + '; 0')
      for (let i = 0; i < Math.ceil((total * (k + 1)) / TABS); i++) {
        for (const [at, code] of EVENTS) if (Math.round(at * FPS) === i) await t.run(code + '; 0')
        await t.run(`LAB.step(${1000 / FPS})`)
        const start = Math.ceil((total * k) / TABS)
        if (i < start - WARM) continue
        const { data } = await t.cdp('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true })
        if (i >= start) writeFileSync(join(dir, String(i).padStart(4, '0') + '.png'), Buffer.from(data, 'base64'))
      }
      const err = await t.run('LAB.err')
      if (err.length) (console.error(`video: ${err.join(' | ')}`), (process.exitCode = 1))
    }))
    const mp4 = join(out, 'orbit.mp4')
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', join(dir, '%04d.png'), '-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-pix_fmt', 'yuv420p', '-vf', 'scale=out_color_matrix=bt709:out_range=tv', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-movflags', '+faststart', '-map_metadata', '-1', mp4])
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', join(dir, String(Math.round(11 * FPS)).padStart(4, '0') + '.png'), '-map_metadata', '-1', join(out, 'orbit-still.png')])
    console.log(`${mp4}: ${total} frames`)
  } finally {
    await c.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

const cmd = process.argv[2]
if (cmd === 'stills') await stills(resolve(arg('out', join(ROOT, 'shots', 'store'))))
else if (cmd === 'video' && process.argv.includes('--out')) await video(resolve(arg('out', '')))
else {
  console.error('stills [--out <dir>] | video --out <dir>')
  process.exitCode = 2
}
process.exit()
