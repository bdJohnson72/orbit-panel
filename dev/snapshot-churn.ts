// Does the panel keep a person's place while snapshots arrive? Runs the real panel/index.html in headless Chrome with a stub `orca`
// whose orbit.snapshot handler this page calls by hand: it opens the decide drawer, scrolls it, focuses a button in it, opens a rail
// row's hover card and scrolls the rail, then posts 20 snapshots (as the worker does about once a second) and reads it all back.
// Development only; prints one JSON line per run and exits 1 when any of it was lost.
//   node --experimental-strip-types dev/snapshot-churn.ts [chrome path]
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

import { cluttered } from '../test/helpers/cluttered.ts'
import { withNeeds } from '../test/helpers/panel-vm.ts'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const OUT = join(ROOT, 'shots')
const CHROME = process.argv[2] ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const now = Date.now()

function sky() {
  const s: any = cluttered()
  s.at = now
  s.settings.bots = true
  for (const b of s.bots) for (const a of b.astronauts) Object.assign(a, { since: now - 60_000, progressAt: now - 30_000 })
  // enough workers that the rail scrolls, and enough waits that the drawer does
  for (let i = 0; i < 12; i++) s.bots[0].astronauts.push({ id: 'x' + i, label: 'extra worker ' + i, state: 'working', since: now - 60_000, progressAt: now - 30_000, workspaceId: 'ws-x' + i, planet: 'p:p-1', project: 'p-1', terminalId: 'term-x' + i })
  s.bots[1].state = 'needs-you'
  s.decide = { on: true, readOnly: false, items: Array.from({ length: 12 }, (_, i) => ({
    key: 'k' + i, botId: s.bots[1].id, bot: s.bots[1].name, number: i + 1, title: 'Wait ' + i, since: now - (i + 1) * 60_000, note: null, sent: {},
    questions: [{ prompt: 'Question ' + i + '? A long enough question to wrap onto a second line in the drawer.', options: ['Yes', 'No'], rec: 0 }] })) }
  s.sources = { down: null }
  return withNeeds(s)
}

const snap = sky()
const html = readFileSync(join(ROOT, 'panel', 'index.html'), 'utf8')
const stub = `<script>
const CHURN_ON = {}
window.CHURN_ERR = []
addEventListener('error', (e) => CHURN_ERR.push(String(e.message)))
window.orca = { plugin: {
  on(n, f) { CHURN_ON[n] = f },
  async request(n) {
    if (n === 'orbit.snapshot') return ${JSON.stringify(snap)}
    if (n === 'orbit.motion.get') return { motion: 'reduced' }
    return { ok: true }
  } } }
const CHURN_SNAP = ${JSON.stringify(snap)}
const churnSeen = () => {
  const box = document.getElementById('decide'), list = document.getElementById('rail-list'), card = document.querySelector('.card')
  return { drawerOpen: !box.hidden, drawerScroll: box.querySelector('.dlist').scrollTop, focus: document.activeElement && document.activeElement.dataset.key || null,
    focusInDrawer: box.contains(document.activeElement), cardOpen: !card.hidden, railScroll: list.scrollTop }
}
setTimeout(() => { resize(); S.docked = true; refit && refit(); CHURN_ON['orbit.snapshot'](CHURN_SNAP) }, 500)
setTimeout(() => { try {
  dispatchEvent(new KeyboardEvent('keydown', { key: 'd' }))
  const box = document.getElementById('decide')
  box.querySelector('.dlist').scrollTop = 200
  const btn = [...box.querySelectorAll('button[data-key]')].pop()
  btn && btn.focus()
  const list = document.getElementById('rail-list')
  list.scrollTop = 120
  const row = [...S.railRows.values()][3], r = row.getBoundingClientRect()
  row.dispatchEvent(new MouseEvent('mouseenter', { clientX: r.left + 40, clientY: r.top + r.height / 2 }))
  window.BEFORE = churnSeen()
  window.ROWS = [...S.railRows.values()]
  window.DRAWER = [...box.querySelectorAll('*')]
} catch (e) { CHURN_ERR.push('setup: ' + e) } }, 900)
for (let i = 1; i <= 20; i++) setTimeout(() => CHURN_ON['orbit.snapshot'](Object.assign(JSON.parse(JSON.stringify(CHURN_SNAP)), { at: CHURN_SNAP.at + i * 1000 })), 1000 + i * 20)
setTimeout(() => {
  let after = {}
  try {
    after = churnSeen()
    after.sameRailRows = [...S.railRows.values()].every((r, i) => r === window.ROWS[i])
    after.sameDrawerNodes = [...document.getElementById('decide').querySelectorAll('*')].every((n, i) => n === window.DRAWER[i])
  } catch (e) { CHURN_ERR.push('read: ' + e) }
  const pre = document.createElement('pre')
  pre.id = 'churn'
  pre.textContent = JSON.stringify({ before: window.BEFORE, after, errors: CHURN_ERR })
  document.body.appendChild(pre)
}, 1800)
</script>`
mkdirSync(OUT, { recursive: true })
const file = join(OUT, 'snapshot-churn.html')
writeFileSync(file, html.replace('<head>', '<head><base href="../panel/">').replace('<script src="system.js">', stub + '\n    <script src="system.js">'))
const dom = execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--allow-file-access-from-files', '--window-size=1600,520', '--virtual-time-budget=4000', '--dump-dom', 'file://' + file], { encoding: 'utf8' })
const m = /<pre id="churn">([^<]*)<\/pre>/.exec(dom)
if (!m) {
  console.error('no result in the page: the panel did not run the script')
  process.exit(2)
}
const r = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'))
console.log(JSON.stringify(r))
const b = r.before
const a = r.after
const lost = [
  a.drawerOpen !== b.drawerOpen && 'drawer closed',
  a.drawerScroll !== b.drawerScroll && `drawer scroll ${b.drawerScroll} -> ${a.drawerScroll}`,
  a.focus !== b.focus && `focus ${b.focus} -> ${a.focus}`,
  a.cardOpen !== b.cardOpen && 'rail row card closed',
  a.railScroll !== b.railScroll && `rail scroll ${b.railScroll} -> ${a.railScroll}`,
  !a.sameRailRows && 'rail rows rebuilt',
  !a.sameDrawerNodes && 'drawer rebuilt'
].filter(Boolean)
console.log(lost.length ? 'LOST: ' + lost.join('; ') : 'kept: drawer, scroll, focus, card and rail all survive 20 snapshots')
process.exit(lost.length ? 1 : 0)
