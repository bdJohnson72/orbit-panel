// Headless PNGs of the panel with invented data, no Orca needed: writes shots/orbit-shot.html (the real panel/index.html with a stub
// `orca` that answers from a fixed snapshot) and runs Chrome headless on it. Development only.
//   node --experimental-strip-types dev/headless-shot.ts [chrome path]
// Shots: drawer closed and open at 1110 and 1920 px, a card after a send, and the drawer closed again by a click outside it.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

import { cluttered } from '../test/helpers/cluttered.ts'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const OUT = join(ROOT, 'shots')
const CHROME = process.argv[2] ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const now = Date.now()
const q = (prompt: string, options: string[], rec: number | null) => ({ prompt, options, rec })

function snapshot(sent: boolean) {
  const s: any = cluttered()
  s.at = now
  const fix = (o: any) => {
    if (o && typeof o === 'object') for (const k of Object.keys(o)) {
      if ((k === 'since' || k === 'lastActivityAt') && typeof o[k] === 'number') o[k] = now - (1_000_000 - o[k])
      else fix(o[k])
    }
  }
  fix(s)
  const hub = s.planets.find((p: any) => p.name === 'Hub')
  hub.moons[0].agents[0].state = 'blocked'
  s.bots[1].state = 'needs-you'
  s.bots[2].state = 'needs-you'
  s.decide = {
    on: true,
    readOnly: false,
    items: [
      { key: 'k1', botId: s.bots[1].id, bot: s.bots[1].name, number: 7, title: 'Garden guide pages', since: now - 2 * 86_400_000, send: sent, note: null,
        sent: sent ? { '0': { label: 'Number 1 to n', at: now - 40_000 } } : {},
        questions: [q('How should the steps be marked?', ['Number 1 to n', 'No numbers', 'Phase numbers'], 0), q('Copy the tabs to the other pages now?', ['Copy now', 'After the review'], 0)] },
      { key: 'k2', botId: s.bots[2].id, bot: s.bots[2].name, number: 3, title: 'Lantern settings page', since: now - 60 * 60_000, send: true, note: null, sent: {},
        questions: [q('Ship behind a flag, or straight to review?', ['Behind a flag', 'Straight to review'], 0)] },
      { key: 'k3', botId: s.bots[0].id, bot: s.bots[0].name, number: 9, title: 'Meter', since: now - 14 * 60_000, send: false, note: null, sent: {},
        questions: [q('Status bar only, or a panel too?', ['Status bar only', 'Plus a panel'], 1)] }
    ]
  }
  s.sources = { down: null }
  s.needs = 3
  return s
}

function page(snap: unknown, open: boolean, outside = false): string {
  const html = readFileSync(join(ROOT, 'panel', 'index.html'), 'utf8')
  const stub = `<script>
window.orca = { plugin: {
  on() {},
  async request(n) {
    if (n === 'orbit.snapshot') return ${JSON.stringify(snap)}
    if (n === 'orbit.motion.get') return { motion: 'reduced' }
    if (n === 'orbit.hover.get') return { hold: null }
    return { ok: true }
  } } }
// Headless Chrome does not always run the first ResizeObserver callback or animation frames: size the canvas and draw frames by hand.
setTimeout(() => { resize(); setInterval(() => { S.lastDraw = 0; S.last = 0; S.raf = 0; frame(performance.now()) }, 250) }, 600)
${open ? "setTimeout(() => dispatchEvent(new KeyboardEvent('keydown', { key: 'd' })), 800)" : ''}
${outside ? `setTimeout(() => { // a real press and click on the sky, far right of the drawer
  const r = cv.getBoundingClientRect(), o = { bubbles: true, cancelable: true, button: 0, clientX: r.right - 80, clientY: r.top + r.height / 2 }
  cv.dispatchEvent(new PointerEvent('pointerdown', o)); cv.dispatchEvent(new PointerEvent('pointerup', o)); cv.dispatchEvent(new MouseEvent('click', o))
}, 1400)` : ''}
</script>`
  return html.replace('<head>', '<head><base href="../panel/">').replace('<script src="system.js">', stub + '\n    <script src="system.js">')
}

mkdirSync(OUT, { recursive: true })
const shots: Array<[string, number, number, boolean, boolean, boolean?]> = [
  ['drawer-closed-1110', 1110, 900, false, false],
  ['drawer-open-1110', 1110, 900, true, false],
  ['drawer-closed-1920', 1920, 1080, false, false],
  ['drawer-open-1920', 1920, 1080, true, false],
  ['drawer-after-send-1110', 1110, 900, true, true],
  ['drawer-outside-open-1920', 1920, 1080, true, false],
  ['drawer-outside-closed-1920', 1920, 1080, true, false, true]
]
for (const [name, w, h, open, sent, outside] of shots) {
  const file = join(OUT, name + '.html')
  writeFileSync(file, page(snapshot(sent), open, outside))
  const png = join(OUT, name + '.png')
  // Headless Chrome now and then captures before the canvas has drawn (an empty sky, a third of the bytes): try again, up to 12 times.
  for (let i = 0; i < 12; i++) {
    execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', `--window-size=${w},${h}`, '--virtual-time-budget=4000', `--screenshot=${png}`, 'file://' + file], { stdio: 'ignore' })
    if (statSync(png).size > w * h * 0.5) break
  }
  console.log(png, statSync(png).size)
}
