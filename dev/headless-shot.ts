// Headless PNGs of the panel with invented data, no Orca needed: writes shots/orbit-shot.html (the real panel/index.html with a stub
// `orca` that answers from a fixed snapshot) and runs Chrome headless on it. Development only.
//   node --experimental-strip-types dev/headless-shot.ts [chrome path] [shot name prefix]
// Shots: drawer closed and open at 1110 and 1920 px, a card after a send, a card in its undo window (decide-undo-1110), a round from the keys (decide-round-1110)
// and its small win (decide-win-1110), the drawer closed again by a click outside it, the Label size
// small and large with the hover card held on a planet at 1110 and 520 px (headless Chrome will not make a window narrower than about
// 500 px), the still sky with and without the gear panel open, and stuck workers (the slack cable) at 1920 and 800 px, with the
// scoreboard's stuck list open on hover, and at large label size; the away card open and folded at 1920 and 800 px, and open at large.
// Everyone on the rim (concept 2): rim-rest and rim-hover at 1920 and 800 px.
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

function snapshot(sent: boolean, settings: Record<string, unknown> = {}) {
  const s: any = cluttered()
  Object.assign(s.settings, settings)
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
      { key: 'k1', botId: s.bots[1].id, bot: s.bots[1].name, number: 7, title: 'Garden guide pages', since: now - 2 * 86_400_000, note: null,
        sent: sent ? { '0': { label: 'Number 1 to n', at: now - 40_000 } } : {},
        questions: [q('How should the steps be marked?', ['Number 1 to n', 'No numbers', 'Phase numbers'], 0), q('Copy the tabs to the other pages now?', ['Copy now', 'After the review'], 0)] },
      { key: 'k2', botId: s.bots[2].id, bot: s.bots[2].name, number: 3, title: 'Lantern settings page', since: now - 60 * 60_000, note: null, sent: {},
        questions: [q('Ship behind a flag, or straight to review?', ['Behind a flag', 'Straight to review'], 0)] },
      { key: 'k3', botId: s.bots[0].id, bot: s.bots[0].name, number: 9, title: 'Meter', since: now - 14 * 60_000, note: null, sent: {},
        questions: [q('Status bar only, or a panel too?', ['Status bar only', 'Plus a panel'], 1)] }
    ]
  }
  s.sources = { down: null }
  s.needs = 3
  return s
}

// Stuck workers (the slack cable): Lead's two workers by Hub have shown no progress for 42 and 38 min (its cable goes slack), and Sales
// operations is docked at home on Sales with one of its three quiet for 31 min (the amber dot on its dock). Rail at 800 px: opened.
function stuckSnapshot(settings: Record<string, unknown> = {}) {
  const s: any = snapshot(false, settings)
  s.decide.items = []
  s.needs = 1
  s.settings.stuckAfter = 20
  const [lead, sales] = s.bots
  lead.astronauts.forEach((a: any, i: number) => Object.assign(a, { progressAt: now - (42 - i * 4) * 60_000, label: ['Nightly evals run', 'Index rebuild'][i] }))
  sales.state = 'working'
  sales.projects = [{ id: 'p-3', name: 'Sales', planet: 'p:p-3' }]
  sales.astronauts.forEach((a: any, i: number) => Object.assign(a, { progressAt: now - (i === 0 ? 31 : 2) * 60_000, label: ['Search filters', 'Price table', 'Checkout form'][i] }))
  return s
}
// To-do beads (Designer's cards concept 2): Lead's evals worker 4 steps into 6, its index worker with no list; Sales operations' search
// filters worker on "Writing the tests" (3 of 5; growing: 2 more added 10 min in, dashed), its price table finished 2 min ago (finished:
// the small win, green with a still star by Sales), its checkout form waiting on a step another bead holds.
type TodoKind = 'rest' | 'hover' | 'growing' | 'finished'
function todoSnapshot(kind: TodoKind, settings: Record<string, unknown> = {}) {
  const s: any = snapshot(false, settings)
  s.decide.items = []
  s.needs = 1
  s.bots[1].state = 'working'
  s.bots[2].state = 'idle'
  const it = (n: number, text: string, state: string, more: Record<string, unknown> = {}) => ({ id: String(n), text, state, added: null, ...more })
  const list = (items: unknown[], more: Record<string, unknown> = {}) => ({ source: 'beads', items, nowSince: now - 6 * 60_000, finishedAt: null, ...more })
  const [lead, sales] = s.bots
  lead.astronauts.forEach((a: any, i: number) => Object.assign(a, { progressAt: now - 60_000, label: ['Nightly evals run', 'Index rebuild'][i] }))
  lead.astronauts[0].todo = list([it(1, 'Read the bench config', 'done'), it(2, 'Baseline run', 'done'), it(3, 'Try prompt variant A', 'done'), it(4, 'Try prompt variant B', 'now'), it(5, 'Compare scores', 'todo'), it(6, 'Write the summary', 'todo')])
  lead.astronauts[1].todo = null
  sales.astronauts.forEach((a: any, i: number) => Object.assign(a, { progressAt: now - 60_000, label: ['Search filters', 'Price table', 'Checkout form'][i] }))
  const search = [it(1, 'Read the story and criteria', 'done'), it(2, 'Find the filter component', 'done'), it(3, 'Add the filters to the layout', 'done'), it(4, 'Writing the tests', 'now'), it(5, 'Run the tests in the scratch org', 'todo')]
  if (kind === 'growing') search.push(it(6, 'Fix lint in the filter class', 'todo', { added: now - 4 * 60_000 }), it(7, 'Update the review notes', 'todo', { added: now - 4 * 60_000 }))
  sales.astronauts[0].todo = list(search)
  sales.astronauts[1].todo = kind === 'finished'
    ? list([it(1, 'Pick the price rows', 'done'), it(2, 'Write the table', 'done'), it(3, 'Check the totals', 'done'), it(4, 'Write it up', 'done')], { nowSince: null, finishedAt: now - 2 * 60_000 })
    : list([it(1, 'Pick the price rows', 'done'), it(2, 'Write the table', 'now'), it(3, 'Check the totals', 'todo')])
  sales.astronauts[2].todo = list([it(1, 'Map the form fields', 'now'), it(2, 'Wire the submit', 'todo', { blockedOn: ['Map the form fields'] })])
  return s
}
// Everyone on the rim (Designer concept 2): 13 bots as in the Designer's mock. Sales operations is docked at home on Sales with three
// workers out, Guide desk docked idle on Guide; the other 11 sit on the rim. Six need you, oldest first 19h, 13h, 7h, 4h, 2h and 48m, each
// with an item in the drawer; Counter also has a worker out on Notes (parked there, its cable and the ring). Hover: Watch's card.
// "Nothing needs you" (Orbit 1.3): the rim sky with every wait answered and the drawer empty
function calmSnapshot() {
  const s: any = rimSnapshot()
  for (const b of s.bots) if (b.state === 'needs-you') Object.assign(b, { state: 'idle', asked: false })
  for (const p of s.planets) for (const m of p.moons) for (const a of m.agents) if (a.state === 'blocked' || a.state === 'waiting') a.state = 'working'
  s.decide = { ...s.decide, items: [] }
  s.needs = 0
  return s
}
// the calm clock moved back: quiet for `quiet` min after `day` min of deciding (panel/score.js calm), then the scoreboard and dusk redrawn
const calmScript = (quiet: number | null, day: number) => `setTimeout(() => { S.calm = { quietSince: ${quiet == null ? 'null' : `Date.now() - ${quiet * 60_000}`}, dayStart: Date.now() - ${day * 60_000} }; renderCalm(S.raw) }, 900)`
function rimSnapshot() {
  const s: any = snapshot(false)
  const H = 3_600_000
  const bot = (id: string, name: string, kind: string, state: string, ago: number, more: Record<string, unknown> = {}) => ({ id, name, kind, agent: 'claude', purpose: 'stub', chats: kind === 'station' ? 6 : 1, lastActivityAt: now - ago, state, since: now - ago, chat: 'c-' + id, workers: [], subs: [], astronauts: [], projects: [], ...more })
  const astro = (id: string, planet: string, label: string) => ({ id, label, state: 'working', since: now - 25 * 60_000, progressAt: now - 60_000, workspaceId: 'ws-' + id, planet: 'p:' + planet, project: planet, terminalId: 'term-' + id })
  const waits: Array<[string, string, string, number, string]> = [
    ['w1', 'Watch', 'station', 19 * H + 17 * 60_000, 'Roll back the 02:10 deploy or hold?'],
    ['w2', 'Painter', 'satellite', 13 * H, 'Which header style for the guide pages?'],
    ['w3', 'Maker', 'station', 7 * H, 'Status bar only, or a panel too?'],
    ['w4', 'Lead', 'station', 4 * H, 'Merge the two review queues?'],
    ['w5', 'Garden', 'satellite', 2 * H, 'Prune the stale branches now?'],
    ['w6', 'Counter', 'satellite', 48 * 60_000, 'Keep the faster model for the bench?']
  ]
  s.bots = [
    bot('sales', 'Sales operations', 'station', 'working', 2 * H, { astronauts: ['Search filters', 'Price table', 'Checkout form'].map((l, i) => astro('s' + i, 'p-3', l)), projects: [{ id: 'p-3', name: 'Sales', planet: 'p:p-3' }] }),
    bot('guide', 'Guide desk', 'station', 'idle', 5 * H, { projects: [{ id: 'p-12', name: 'Guide', planet: 'p:p-12' }] }),
    ...waits.map(([id, name, kind, ago]) => bot(id, name, kind, 'needs-you', ago, id === 'w6' ? { astronauts: [astro('c1', 'p-4', 'Run the bench hill-climb')] } : {})),
    ...['Desk', 'Keeper', 'Ops', 'Teacher', 'Medic'].map((n, i) => bot('i' + i, n, i % 2 ? 'satellite' : 'station', 'idle', (3 + i) * H))
  ]
  s.decide.items = waits.map(([id, name, , ago, ask], i) => ({ key: 'r' + i, botId: id, bot: name, number: 10 + i, title: 'An item of ' + name, since: now - ago, note: null, sent: {}, questions: [q(ask, ['Yes', 'No'], 0)] }))
  s.needs = waits.length
  return s
}
// The store cover and screenshots (Orbit 1.4, 16:10 at 1600 x 1000): the rim sky with every name invented for the store, so none is
// close to a real bot or project. Six bots wait on you (the amber ring; their items in the drawer), Ops works in its own chat in its rim
// seat, Shop crew is docked at Shop with three workers carrying to-do beads (one finished: the small win), Bench has a worker out on
// Notes. calm: every wait answered and the drawer empty, for "Nothing needs you".
function storeSnapshot(calm = false) {
  const s: any = rimSnapshot()
  const planets: Record<string, string> = { 'Embedded reporting': 'Reports', Sales: 'Shop', Vault: 'Archive', Learning: 'Docs', Proof: 'Atlas' }
  for (const p of s.planets) p.name = planets[p.name] ?? p.name
  const bots: Record<string, string> = { 'Sales operations': 'Shop crew', 'Guide desk': 'Guidebook', Watch: 'Night shift', Maker: 'Lantern', Garden: 'Pruner', Counter: 'Bench', Desk: 'Inbox' }
  for (const b of s.bots) {
    b.name = bots[b.name] ?? b.name
    for (const p of b.projects) p.name = planets[p.name] ?? p.name
  }
  const ops = s.bots.find((b: any) => b.name === 'Ops')
  Object.assign(ops, { state: 'working', since: now - 7 * 60_000 })
  const it = (n: number, text: string, state: string, more: Record<string, unknown> = {}) => ({ id: String(n), text, state, added: null, ...more })
  const list = (items: unknown[], more: Record<string, unknown> = {}) => ({ source: 'beads', items, nowSince: now - 6 * 60_000, finishedAt: null, ...more })
  const shop = s.bots.find((b: any) => b.name === 'Shop crew')
  shop.astronauts[0].todo = list([it(1, 'Read the story and criteria', 'done'), it(2, 'Find the filter component', 'done'), it(3, 'Add the filters to the layout', 'done'), it(4, 'Writing the tests', 'now'), it(5, 'Run the tests', 'todo'), it(6, 'Fix lint in the filter class', 'todo', { added: now - 4 * 60_000 })])
  shop.astronauts[1].todo = list([it(1, 'Pick the price rows', 'done'), it(2, 'Write the table', 'done'), it(3, 'Check the totals', 'done'), it(4, 'Write it up', 'done')], { nowSince: null, finishedAt: now - 2 * 60_000 })
  shop.astronauts[2].todo = list([it(1, 'Map the form fields', 'now'), it(2, 'Wire the submit', 'todo', { blockedOn: ['Map the form fields'] })])
  const bench = s.bots.find((b: any) => b.name === 'Bench')
  bench.astronauts[0].todo = list([it(1, 'Baseline run', 'done'), it(2, 'Try variant A', 'done'), it(3, 'Try variant B', 'now'), it(4, 'Compare scores', 'todo')])
  const titles = ['Rollback plan for the night deploy', 'Guide page headers', 'Meter in the status bar', 'Review queues', 'Stale branches', 'Bench model']
  s.decide.items.forEach((d: any, i: number) => Object.assign(d, { bot: bots[d.bot] ?? d.bot, title: titles[i] }))
  s.decide.items[0].questions[0] = q('Roll back the 02:10 deploy or hold?', ['Roll back', 'Hold'], 1)
  s.decide.items[0].questions.push(q('Tell the on-call channel now?', ['Post now', 'After the call'], 0))
  if (calm) {
    for (const b of s.bots) if (b.state === 'needs-you') Object.assign(b, { state: 'idle', asked: false })
    for (const p of s.planets) for (const m of p.moons) for (const a of m.agents) if (a.state === 'blocked' || a.state === 'waiting') a.state = 'working'
    s.decide = { ...s.decide, items: [] }
    s.needs = 0
  }
  return s
}
// A real hover on a rail row (the worker's card), at ms after load.
const rowHoverScript = (label: string, ms: number) => `
setTimeout(() => { const r = [...S.railRows.values()].find((x) => x.textContent.startsWith(${JSON.stringify(label)})); const b = r.getBoundingClientRect()
  r.dispatchEvent(new MouseEvent('mouseenter', { clientX: b.left + 40, clientY: b.top + b.height / 2 })) }, ms)`.replace(', ms)', ', ' + ms + ')')
const stuckScript = (hover: boolean, rail: boolean) => `
${rail ? "setTimeout(() => $('rail-btn').click(), 700)" : ''}
${hover ? "setTimeout(() => $('score-stuck').dispatchEvent(new MouseEvent('mouseenter')), 900)" : ''}`

// A real click on the option with that label, at ms after load.
const pickScript = (label: string, ms: number) => `
setTimeout(() => [...document.querySelectorAll('[data-act=choose]')].find((b) => b.textContent.replace('★ ', '') === ${JSON.stringify(label)}).click(), ${ms})`

// Real key presses at the panel, one after the other, from ms after load.
const keysScript = (keys: string[], ms: number) => `
setTimeout(() => ${JSON.stringify(keys)}.forEach((key) => dispatchEvent(new KeyboardEvent('keydown', { key }))), ${ms})`

// Since you left: away 2h 14m from 9:41. Five kinds (more than the four the mock drew), long names, and Lead's first worker still stuck,
// so it shows once, as "1 stuck", and not in the new waits too.
function awayCard(folded: boolean) {
  const from = new Date(2026, 11, 19, 9, 41).getTime()
  const line = (kind: string, keys: string[], filters: string[], labels: string[]) => ({ kind, n: keys.length, keys, filters, labels })
  const s = stuckSnapshot()
  return {
    from,
    to: from + (2 * 60 + 14) * 60_000,
    folded,
    lines: [
      line('finished', ['w:f1', 'w:f2', 'w:f3'], ['bot:sales'], ['Search filters for the long product list on the admin pages', 'Price table', 'Open review pull requests, two at a time']),
      line('failed', ['w:f4'], ['bot:sales'], ['Release build']),
      line('waits', ['d:k1', 'd:k2', 'w:' + s.bots[0].astronauts[0].id], ['bot:' + s.bots[2].id, 'bot:' + s.bots[1].id, 'bot:' + s.bots[0].id], [s.bots[2].name + ': Garden guide pages', s.bots[1].name + ': Lantern settings page', 'Nightly evals run']),
      line('idle', ['bot:' + s.bots[3].id, 'bot:' + s.bots[5].id], ['bot:' + s.bots[3].id, 'bot:' + s.bots[5].id], [s.bots[3].name, s.bots[5].name])
    ]
  }
}

function page(snap: unknown, open: boolean, outside = false, hold: unknown = null, gear = false, script = '', away: unknown = null): string {
  const html = readFileSync(join(ROOT, 'panel', 'index.html'), 'utf8')
  const stub = `<script>
window.orca = { plugin: {
  on() {},
  async request(n) {
    if (n === 'orbit.snapshot') return ${JSON.stringify(snap)}
    if (n === 'orbit.motion.get') return { motion: 'reduced' }
    if (n === 'orbit.hover.get') return { hold: ${JSON.stringify(hold)} }
    if (n === 'orbit.seen') return { away: ${JSON.stringify(away)} }
    return { ok: true }
  } } }
// Headless Chrome does not always run the first ResizeObserver callback or animation frames: size the canvas and draw frames by hand.
setTimeout(() => { resize(); setInterval(() => { S.lastDraw = 0; S.last = 0; S.raf = 0; frame(performance.now()) }, 250) }, 600)
${open ? "setTimeout(() => dispatchEvent(new KeyboardEvent('keydown', { key: 'd' })), 800)" : ''}
${gear ? 'setTimeout(() => toggleSettings(true), 900)' : ''}
${outside ? `setTimeout(() => { // a real press and click on the sky, far right of the drawer
  const r = cv.getBoundingClientRect(), o = { bubbles: true, cancelable: true, button: 0, clientX: r.right - 80, clientY: r.top + r.height / 2 }
  cv.dispatchEvent(new PointerEvent('pointerdown', o)); cv.dispatchEvent(new PointerEvent('pointerup', o)); cv.dispatchEvent(new MouseEvent('click', o))
}, 1400)` : ''}
${script}
</script>`
  return html.replace('<head>', '<head><base href="../panel/">').replace('<script src="system.js">', stub + '\n    <script src="system.js">')
}

mkdirSync(OUT, { recursive: true })
// stuck: the stuck-workers sky (stuckSnapshot); script: more stub lines (stuckScript)
type Extra = { settings?: Record<string, unknown>; hold?: unknown; gear?: boolean; stuck?: boolean; script?: string; away?: 'open' | 'folded'; todo?: TodoKind; rim?: boolean; calm?: boolean; store?: 'sky' | 'calm' }
const HUB = { name: 'Hub' } // the hover card held on a planet
const shots: Array<[string, number, number, boolean, boolean, boolean?, Extra?]> = [
  ['drawer-closed-1110', 1110, 900, false, false],
  ['drawer-open-1110', 1110, 900, true, false],
  ['drawer-closed-1920', 1920, 1080, false, false],
  ['drawer-open-1920', 1920, 1080, true, false],
  ['drawer-after-send-1110', 1110, 900, true, true],
  // undo over ask: a click on "No numbers" 300 ms after the drawer opens; the shot falls inside the 6 s grace window
  ['decide-undo-1110', 1110, 900, true, false, false, { script: pickScript('No numbers', 1100) }],
  // a decide round from the keys: the oldest wait's two questions answered (both in their undo window), → on to the next wait, numbered 1, 2
  ['decide-round-1110', 1110, 900, true, false, false, { script: keysScript(['2', '1', 'ArrowRight'], 1100) }],
  // the round's last answer: the small win line (the round's start moved 1m 40s back, as if it had taken that long)
  ['decide-win-1110', 1110, 900, true, false, false, { script: "setTimeout(() => (S.decideRound.start -= 100000), 1000)\n" + keysScript(['1', '1', 'Enter', '1', 'Enter', '2'], 1100) }],
  ['drawer-outside-open-1920', 1920, 1080, true, false],
  ['drawer-outside-closed-1920', 1920, 1080, true, false, true],
  ['labels-small-1110', 1110, 900, false, false, false, { settings: { labelSize: 'small' }, hold: HUB }],
  ['labels-large-1110', 1110, 900, false, false, false, { settings: { labelSize: 'large' }, hold: HUB }],
  ['labels-small-520', 520, 900, false, false, false, { settings: { labelSize: 'small' }, hold: HUB }],
  ['labels-large-520', 520, 900, false, false, false, { settings: { labelSize: 'large' }, hold: HUB }],
  // every shot is drawn with motion reduced (the stub's orbit.motion.get), so this is the Still sky: amber waits, no pulse; the gear shows the switch on
  ['still-sky-1110', 1110, 900, false, false, false, {}],
  ['still-sky-gear-1110', 1110, 900, false, false, false, { gear: true }],
  ['stuck-1920', 1920, 1080, false, false, false, { stuck: true }],
  ['stuck-hover-1920', 1920, 1080, false, false, false, { stuck: true, script: stuckScript(true, false) }],
  ['stuck-800', 800, 1000, false, false, false, { stuck: true, script: stuckScript(false, true) }],
  ['stuck-hover-800', 800, 1000, false, false, false, { stuck: true, script: stuckScript(true, true) }],
  ['stuck-large-1920', 1920, 1080, false, false, false, { stuck: true, settings: { labelSize: 'large' }, script: stuckScript(true, false) }],
  ['away-open-1920', 1920, 1080, false, false, false, { stuck: true, away: 'open' }],
  ['away-folded-1920', 1920, 1080, false, false, false, { stuck: true, away: 'folded' }],
  ['away-open-800', 800, 1000, false, false, false, { stuck: true, away: 'open' }],
  ['away-folded-800', 800, 1000, false, false, false, { stuck: true, away: 'folded' }],
  ['away-large-1920', 1920, 1080, false, false, false, { stuck: true, away: 'open', settings: { labelSize: 'large' } }],
  ...(['rest', 'hover', 'growing', 'finished'] as const).flatMap((k): Array<[string, number, number, boolean, boolean, boolean?, Extra?]> => {
    const hover = k === 'hover' || k === 'growing' ? rowHoverScript('Search filters', 1300) : ''
    return [
      ['todo-' + k + '-1920', 1920, 1080, false, false, false, { todo: k, script: hover }],
      ['todo-' + k + '-800', 800, 1000, false, false, false, { todo: k, script: "setTimeout(() => $('rail-btn').click(), 700)" + hover }]
    ]
  }),
  ['todo-large-1920', 1920, 1080, false, false, false, { todo: 'growing', settings: { labelSize: 'large' }, script: rowHoverScript('Search filters', 1300) }],
  // everyone on the rim (concept 2): at rest, and with Watch's card held (the oldest wait); the rail opened at 800 px
  // "Nothing needs you": the calm line after 12 min with nothing waiting (50 min of deciding: no dusk), then dusk after 1h 55m of deciding,
  // first with the calm line, then with waits still coming in (the scoreboard counts them; the warmth stays)
  ['calm-quiet-1920', 1920, 1080, false, false, false, { calm: true, script: calmScript(12, 50) }],
  ['calm-quiet-800', 800, 1000, false, false, false, { calm: true, script: calmScript(12, 50) }],
  ['calm-dusk-1920', 1920, 1080, false, false, false, { calm: true, script: calmScript(14, 129) }],
  ['calm-dusk-800', 800, 1000, false, false, false, { calm: true, script: calmScript(14, 129) }],
  ['calm-dusk-waiting-1920', 1920, 1080, false, false, false, { rim: true, script: calmScript(null, 100) }],
  ['rim-rest-1920', 1920, 1080, false, false, false, { rim: true }],
  ['rim-hover-1920', 1920, 1080, false, false, false, { rim: true, hold: { name: 'Watch' } }],
  ['rim-rest-800', 800, 1000, false, false, false, { rim: true }],
  ['rim-hover-800', 800, 1000, false, false, false, { rim: true, hold: { name: 'Watch' } }],
  // the store (16:10, 1600 x 1000; saved to assets/*.jpg as JPEG, see DEVELOP.md): the cover with the drawer open, the rim and its amber rings
  // with the oldest wait's card held, a rail row's to-do card, a pick in its undo window, and "Nothing needs you"
  ['store-cover', 1600, 1000, true, false, false, { store: 'sky' }],
  ['store-rim', 1600, 1000, false, false, false, { store: 'sky', hold: { name: 'Night shift' } }],
  ['store-todo', 1600, 1000, false, false, false, { store: 'sky', script: rowHoverScript('Search filters', 1300) }],
  ['store-decide', 1600, 1000, true, false, false, { store: 'sky', script: pickScript('Hold', 1100) }],
  ['store-calm', 1600, 1000, false, false, false, { store: 'calm', script: calmScript(12, 50) }]
]
const only = process.argv[3] // a name prefix: only those shots
for (const [name, w, h, open, sent, outside, extra] of shots) {
  if (only && !name.startsWith(only)) continue
  const file = join(OUT, name + '.html')
  const snap = extra?.store ? storeSnapshot(extra.store === 'calm') : extra?.calm ? calmSnapshot() : extra?.rim ? rimSnapshot() : extra?.todo ? todoSnapshot(extra.todo, extra.settings) : extra?.stuck ? stuckSnapshot(extra.settings) : snapshot(sent, extra?.settings)
  writeFileSync(file, page(snap, open, outside, extra?.hold ?? null, extra?.gear === true, extra?.script ?? '', extra?.away ? awayCard(extra.away === 'folded') : null))
  const png = join(OUT, name + '.png')
  // Headless Chrome now and then captures before the canvas has drawn (an empty sky, a third of the bytes): try again, up to 12 times.
  for (let i = 0; i < 12; i++) {
    execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', `--window-size=${w},${h}`, '--virtual-time-budget=4000', `--screenshot=${png}`, 'file://' + file], { stdio: 'ignore' })
    if (statSync(png).size > w * h * (extra?.gear ? 0.1 : 0.5)) break // the settings view is mostly flat colour: a smaller file
  }
  console.log(png, statSync(png).size)
}
