// The star in the middle of the sky (2026-12-22): it shows how many questions wait on the person, in place of the amber tab on the left
// edge. A calm white-hot star in a wide soft light when nothing waits; a ball of fire with the shared count when something does (fire.js,
// test/fire.test.ts); longer flames and more light when one has waited since before today (local day). It does everything the tab did: click, Enter, a name for a screen reader, focus. panel/star.js
// decides, panel/orbit.js draws. Bad controls: a star that says another number, one that burns high for the wrong questions, and a calm star
// drawn as a waiting one.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'

import { cluttered } from './helpers/cluttered.ts'
import { loadPanel, type Panel } from './helpers/panel-vm.ts'
import { labelsOf, MEASURE, overlap, type Shape } from './helpers/overlap.ts'

type Mutate = (name: string, src: string) => string
const Star = createRequire(import.meta.url)('../panel/star.js')
const edit = (file: string, from: string, to: string): Mutate => (name, src) => {
  if (name !== file) return src
  assert.ok(src.includes(from), `mutation target missing in ${file}: ${from}`)
  return src.split(from).join(to)
}
const NOON = new Date(2026, 11, 22, 12, 0, 0).getTime()
const MIDNIGHT = new Date(2026, 11, 22, 0, 0, 0).getTime()
const HOUR = 3_600_000

/** n questions wait, each an item of its own bot, the first since `first`, the rest from this morning; sun: a project is the sun. */
function sky(n: number, o: { first?: number; sun?: boolean; bots?: boolean; projects?: number; tilt?: number; readOnly?: boolean } = {}) {
  const s: any = cluttered()
  for (const p of s.planets) for (const m of p.moons) for (const a of m.agents) if (a.state !== 'working') a.state = 'working'
  for (const b of s.bots) if (b.state === 'needs-you') b.state = 'idle'
  for (const b of s.bots) for (const w of b.astronauts ?? []) w.progressAt = NOON // none stuck
  const items = Array.from({ length: n }, (_, i) => ({ key: 'k' + i, botId: s.bots[i % s.bots.length].id, bot: s.bots[i % s.bots.length].name, number: i + 1, title: 'Item ' + i, since: i === 0 ? (o.first ?? NOON - 3 * HOUR) : NOON - 60_000 * (100 - i), sent: {}, note: null, questions: [{ prompt: i === 0 ? 'Ship it or hold?' : 'Question ' + i + '?', options: ['Yes', 'No'], rec: 0 }] }))
  s.decide = { on: true, readOnly: !!o.readOnly, items }
  s.sources = { down: null }
  s.settings = { ...s.settings, tilt: o.tilt ?? 0 }
  if (o.projects) s.planets = s.planets.slice(0, o.projects)
  if (o.sun) s.sun = { mode: 'project', label: 'Operations', project: 'Operations' }
  if (o.bots === false) {
    s.bots = []
    s.settings.bots = false
    s.decide = { on: false, readOnly: false, items: [] }
  }
  return s
}
async function load(s: any, o: { w?: number; h?: number; theme?: 'light' | 'dark'; now?: number; mutate?: Mutate } = {}): Promise<Panel> {
  const p = await loadPanel({ w: o.w ?? 800, h: o.h ?? 900, now: o.now ?? NOON, theme: o.theme ?? 'dark', mutate: o.mutate })
  await p.snap(s)
  draw(p)
  return p
}
const draw = (p: Panel) => {
  p.log.length = 0
  p.run('S.lastDraw = 0; S.last = 0; S.raf = 0; frame(performance.now())')
}
const at = (p: Panel) => p.run('({ x: S.cx, y: S.h / 2, r: starR() })')
/** What the star shows this frame, read from the canvas: which picture of the fire (by its reach, and its middle px's colour), the number on
 * it, the ball drawn again under the number, and its lights (their reach in star radii). */
function shown(p: Panel) {
  const { x, y, r } = at(p)
  const here = (c: unknown[]) => Math.hypot(Number(c[1]) - x, Number(c[2]) - y) < 1.5
  let fire = ''
  let ball = false
  let text: string | null = null
  let size = 0
  let font = 0
  for (const c of p.log) {
    if (c[0] === '=font') font = Number(/([\d.]+)px/.exec(String(c[1]))?.[1])
    else if (c[0] === 'drawImage' && here(['', Number(c[2]) + Number(c[4]) / 2, Number(c[3]) + Number(c[5]) / 2]) && c.length === 6) {
      const k = Number(c[4]) / 2 / r
      if (Math.abs(k - 1) < 0.001) ball = true
      else fire = Object.keys(REACH).find((s) => Math.abs(REACH[s] - k) < 0.06) ?? fire
    }
    else if (c[0] === 'fillText' && here(c.slice(1))) (text = String(c[1])), (size = font)
  }
  const lights = p.log.filter((c) => c[0] === 'createRadialGradient' && here(c) && Number(c[6]) > r * 1.5).map((c) => Math.round((Number(c[6]) / r) * 10) / 10)
  return { fire, ball, text, size, lights }
}
const REACH: Record<string, number> = { calm: 1.5, burn: 1.9, old: 2.5 }
const LIGHT = { calm: [5], burn: [3.4], old: [5] }
const plain = (html: unknown) => String(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const card = (p: Panel) => plain(p.run(`cardHtml(S.byId.get('sun'))`))
const active = (p: Panel) => p.run('document.activeElement && document.activeElement.id')

// ---------------------------------------------------------------- the count
const saysCount = async (n: number, theme: 'dark' | 'light', w: number, sun: boolean, mutate?: Mutate) => {
  const p = await load(sky(n, { sun }), { w, theme, mutate })
  const v = shown(p)
  const list = p.run('NEED.list.length')
  assert.equal(list, n)
  assert.equal(v.text, String(list), `the star says ${v.text}, ${list} wait (${theme} ${w} px)`)
  assert.equal(parseInt(p.run(`$('score-waiting')`).textContent, 10), n)
  assert.equal(v.fire, 'burn')
  assert.ok(v.ball, 'the ball lies over the lines that cross the middle, under its number')
  return { p, v }
}
for (const theme of ['dark', 'light'] as const) test(`something waits, ${theme}: a ball of fire with the shared count, one or two digits inside it, a sun set or not`, async () => {
  for (const w of [440, 800, 1600]) for (const n of [1, 3, 12]) for (const sun of [false, true]) {
    const { p, v } = await saysCount(n, theme, w, sun)
    const { r } = at(p)
    assert.ok(r >= (w < 600 ? 19 : 29), `${r}`)
    // the digits' box (the bold face is about 0.6 em a digit) inside the disc, corners too
    assert.ok(Math.hypot((String(n).length * v.size * 0.6) / 2, v.size * 0.36) < r - 1, `${n} at ${v.size} px in a star of ${r} px`)
    assert.ok(v.size >= 13)
    assert.deepEqual(v.lights, LIGHT.burn, 'all of them are from today')
  }
})
test('planted failure: a star that says anything but the shared count fails that test (items only; one more)', async () => {
  const x = sky(3)
  x.planets.find((p: any) => p.moons.length).moons[0].agents[0].state = 'blocked' // a fourth, no item
  assert.equal(shown(await load(x)).text, '4')
  assert.equal(shown(await load(x, { mutate: edit('star.js', 'const n = needs.length', "const n = needs.filter((q) => q.kind === 'item').length") })).text, '3')
  await assert.rejects(saysCount(3, 'dark', 800, false, edit('orbit.js', 'const txt = String(S.star.n)', 'const txt = String(S.star.n + 1)')), /the star says 4, 3 wait/)
})
const calmIsCalm = async (mutate?: Mutate) => {
  for (const theme of ['dark', 'light'] as const) for (const w of [440, 800, 1600]) {
    const v = shown(await load(sky(0), { w, theme, mutate }))
    assert.equal(v.text, null, 'without colour, the number tells a waiting star from a calm one')
    assert.equal(v.fire, 'calm', `nothing waits, and the star is drawn as ${v.fire}`)
    assert.deepEqual(v.lights, LIGHT.calm)
    const s = shown(await load(sky(0, { sun: true }), { w, theme, mutate }))
    assert.equal(s.text, null)
    assert.equal(s.fire, '', 'a sun at rest is the sun, not the fire')
  }
}
test('nothing waits: the calm star in a wide light, no number; with a sun set, the sun as it was', async () => calmIsCalm())
test('planted failure: calm and waiting look the same (the waiting fire drawn for both) fails that test', async () => {
  await assert.rejects(calmIsCalm(edit('orbit.js', "!waits ? 'calm' : ", '')), /drawn as burn/)
})
test('the fire is painted once and then copied: not again for the next frame, a new count, the sky\'s colours or a zoom; the old one is let go', async () => {
  const p = await load(sky(3))
  p.run('globalThis.painted = []; { const was = OrbitFire.paint; OrbitFire.paint = (r, s, o) => (painted.push(s + r), was(r, s, o)) }')
  for (let i = 0; i < 5; i++) draw(p)
  await p.snap(sky(4))
  draw(p)
  p.setTheme('light')
  draw(p)
  for (const k of [1.3, 1.9, 2.4]) (p.run(`S.cam.k = ${k}`), draw(p))
  assert.equal(p.run('painted.join()'), '')
  await p.snap(sky(4, { first: MIDNIGHT - HOUR }))
  draw(p)
  await p.snap(sky(0))
  draw(p)
  draw(p)
  assert.equal(p.run('painted.join()'), 'old29,calm29')
  assert.ok(p.run('starSprite.key').startsWith('calm,29'))
})
test('its drift (test/star-drift.test.ts) is in its flames alone: the same place, size and light at any clock, motion on', async () => {
  const p = await load(sky(3, { first: MIDNIGHT - HOUR }))
  const seen = [0, 0.4, 13, 95].map((t) => {
    p.log.length = 0
    p.frame(t)
    const { x, y } = at(p)
    return JSON.stringify([shown(p), p.log.filter((c) => (c[0] === 'drawImage' && Math.hypot(Number(c[2]) + Number(c[4]) / 2 - x, Number(c[3]) + Number(c[5]) / 2 - y) < 0.01) || (c[0] === 'createRadialGradient' && c[1] === x && c[2] === y))])
  })
  assert.equal(new Set(seen).size, 1)
})
test('bots off, and one project: a blocked agent is the count, and the empty star is there with one planet', async () => {
  const x = sky(0, { bots: false, projects: 1 })
  x.planets[0].moons = [{ id: 'm', name: 'm', branch: 'b', agents: [{ key: 'z1', workspaceId: 'w', terminalId: 't1', sessionId: 'z', agent: 'claude', state: 'blocked', since: NOON - HOUR, title: 'Fix the till', phase: null, task: null, outcome: null }] }]
  x.planets[0].live = true
  for (const w of [440, 800, 1600]) {
    const p = await load(x, { w })
    assert.equal(shown(p).text, '1')
    assert.match(card(p), /^1 question waits on you Oldest: Fix the till/)
    p.key('d')
    assert.equal(p.run(`$('decide').hidden`), false)
  }
  x.planets[0].moons[0].agents[0].state = 'working'
  const q = await load(x)
  assert.equal(shown(q).text, null)
  assert.equal(q.run(`$('star').hidden`), false)
})

// ---------------------------------------------------------------- the glow
const need = (since: number | null) => ({ id: 'a', kind: 'agent', label: 'x', since, reason: 'blocked', workspaceId: null, botId: null })
const old = (since: number | null, now = NOON) => Star.view([need(since)], now).old
test('the glow: only for a question from before today, by the local day; an unknown start gives none', () => {
  assert.equal(old(MIDNIGHT), false)
  assert.equal(old(MIDNIGHT - 1), true)
  assert.equal(old(MIDNIGHT - 9 * 24 * HOUR), true)
  for (const v of [null, undefined, 0, NaN, -1]) assert.equal(old(v as any), false, String(v)) // an item with no time is posted as 0 (src/decide.ts)
  assert.equal(Star.view([], NOON).old, false)
  assert.equal(old(MIDNIGHT - 60_000, MIDNIGHT + 60_000), true) // two minutes old, and yesterday's
  assert.equal(old(MIDNIGHT - 60_000, MIDNIGHT - 1), false)
})
/** Which fire burns, once its picture and its light agree. */
const burns = (p: Panel) => {
  const v = shown(p)
  assert.deepEqual(v.lights, LIGHT[v.fire as keyof typeof LIGHT], v.fire)
  return v.fire
}
const glowsRight = async (mutate?: Mutate) => {
  for (const theme of ['dark', 'light'] as const) for (const sun of [false, true]) {
    assert.equal(burns(await load(sky(3, { first: MIDNIGHT - HOUR, sun }), { theme, mutate })), 'old', 'one from yesterday: old')
    assert.equal(burns(await load(sky(3, { sun }), { theme, mutate })), 'burn', 'all from today: new')
    assert.equal(burns(await load(sky(3, { first: 0, sun }), { theme, mutate })), 'burn', 'one with no known start: new')
  }
}
test('the glow as drawn: with one from yesterday, not with today\'s, not with an unknown start; the same with a sun', async () => glowsRight())
test('planted failure: a star that glows for every question, never, or for an unknown start fails that test, and one where old looks like new', async () => {
  await assert.rejects(glowsRight(edit('orbit.js', "S.star.old ? 'old' : 'burn'", "'burn'")), /one from yesterday/)
  await assert.rejects(glowsRight(edit('star.js', 'q.since < today', 'q.since < now')), /all from today/)
  await assert.rejects(glowsRight(edit('star.js', 'q.since < today', 'false')), /one from yesterday/)
  await assert.rejects(glowsRight(edit('star.js', 'q.since > 0 && ', '')), /no known start/)
})
test('one level: ten old questions glow as one does; it goes when the last old one is answered', async () => {
  const s = sky(10)
  for (const it of s.decide.items) it.since = MIDNIGHT - 5 * 24 * HOUR
  const p = await load(s)
  assert.equal(burns(p), 'old')
  await p.snap(sky(2, { first: MIDNIGHT - 1 }))
  draw(p)
  assert.equal(burns(p), 'old')
  await p.snap(sky(2))
  draw(p)
  assert.equal(burns(p), 'burn')
})
test('midnight turns it over while the panel stays open, with no new snapshot and under still sky (control: the minute before)', async () => {
  const p = await load(sky(1, { first: NOON - HOUR }))
  p.run(`S.reduced = true`)
  await p.advance(12 * HOUR - 60_000)
  draw(p)
  assert.equal(burns(p), 'burn')
  p.log.length = 0
  await p.advance(61_000)
  assert.equal(burns(p), 'old', 'drawn by itself: a still sky draws only when it is asked to')
  assert.match(p.run(`$('star').getAttribute('aria-label')`), /since before today/)
})

// ---------------------------------------------------------------- what it says, and what a click does
test('hover card: how many, the oldest with its bot and age, what a click does; nothing waits: so, and the stuck workers', async () => {
  const p = await load(sky(3))
  assert.match(card(p), /^3 questions wait on you Oldest: Ship it or hold\? \S+ · 3h.* Click to answer them/)
  assert.match(card(await load(sky(1))), /^1 question waits on you .*Click to answer it/)
  assert.match(card(await load(sky(2, { readOnly: true }))), /Click to see them/)
  assert.doesNotMatch(card(await load(sky(1, { first: 0 }))), /\d+[dhm]\b/) // no known start, no age
  const q = await load(sky(0))
  assert.equal(card(q), 'Nothing waits on you')
  q.run(`S.who.stuck = [{ key: 'x', label: 'x' }]; renderStar()`)
  assert.equal(card(q), 'Nothing waits on you 1 worker is stuck')
  q.run(`S.who.stuck.push({ key: 'y', label: 'y' }); renderStar()`)
  assert.equal(card(q), 'Nothing waits on you 2 workers are stuck')
})
test('text from a bot is text in the card, never markup', async () => {
  const s = sky(1)
  s.decide.items[0].questions[0].prompt = '<img src=x onerror=alert(1)>'
  assert.doesNotMatch(String((await load(s)).run(`cardHtml(S.byId.get('sun'))`)), /<img/)
})
test('a sun\'s card keeps its own lines under what waits; with nothing waiting they lead', async () => {
  assert.match(card(await load(sky(2, { sun: true }))), /^2 questions wait on you .*Operations project/)
  assert.match(card(await load(sky(0, { sun: true }))), /^Operations project .*Nothing waits on you/)
})
for (const w of [440, 800, 1600]) for (const sun of [false, true]) test(`a click on the star opens the drawer on the oldest, ${w} px, ${sun ? 'a sun set' : 'no sun'}; hovering shows its card`, async () => {
  const p = await load(sky(3, { sun }), { w })
  const c = at(p)
  p.run('cv').fire('pointermove', { clientX: c.x, clientY: c.y })
  assert.equal(p.run('S.hoverId'), 'sun')
  assert.equal(p.run('card.hidden'), false)
  await p.click(p.run('cv'), c)
  assert.equal(p.run(`$('decide').hidden`), false)
  assert.equal(p.run('decideUi.focus'), 'k0')
  assert.equal(p.run('card.hidden'), true)
  assert.equal(p.run('S.hoverId'), null, 'the sky does not stay frozen under the drawer')
  assert.equal(p.posted.filter(([n]) => /focus|open|reveal/.test(n)).length, 0)
})
test('nothing waits: a click opens nothing and throws nothing; a sun keeps its own click (its card pinned)', async () => {
  const p = await load(sky(0))
  await p.click(p.run('cv'), at(p))
  assert.equal(p.run(`$('decide').hidden`), true)
  assert.equal(p.run('S.pinnedId'), null)
  const q = await load(sky(0, { sun: true }))
  await q.click(q.run('cv'), at(q))
  assert.equal(q.run('S.pinnedId'), 'sun')
})

// ---------------------------------------------------------------- the keyboard and the screen reader
const HTML = readFileSync(new URL('../panel/index.html', import.meta.url), 'utf8')
test('the tab is gone; the star is a real button in its place in the tab order: after the header, before the drawer', () => {
  assert.doesNotMatch(HTML, /decide-tab|decide-n\b/)
  assert.match(HTML, /<button id="star"[^>]*type="button"[^>]*aria-controls="decide"/)
  const order = ['id="gear"', 'id="star"', 'id="decide"', 'id="rail"'].map((x) => HTML.indexOf(x))
  assert.ok(order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1])), order.join())
  assert.match(HTML, /<aside id="decide"[^>]*tabindex="-1"/)
})
test('its name: the count, the oldest with bot and age; expanded says whether the drawer is open; the key is D', async () => {
  const p = await load(sky(3))
  const b = p.run(`$('star')`)
  assert.match(b.getAttribute('aria-label'), /^3 questions wait on you\. Oldest: Ship it or hold\? \S+, 3h\. Press to answer them\.$/)
  assert.equal(b.getAttribute('aria-expanded'), 'false')
  assert.match(HTML, /<button id="star"[^>]*aria-keyshortcuts="D"/)
  p.key('d')
  assert.equal(b.getAttribute('aria-expanded'), 'true')
  assert.equal((await load(sky(0))).run(`$('star').getAttribute('aria-label')`), 'Nothing waits on you.')
})
test('the button lies on the star, at every size and view angle, and leaves the pointer to the sky', async () => {
  for (const w of [440, 800, 1600]) for (const tilt of [0, 60]) {
    const p = await load(sky(3, { tilt }), { w })
    const { x, y, r } = at(p)
    const s = p.run(`$('star')`).style
    assert.ok(Math.abs(parseFloat(s.left) + parseFloat(s.width) / 2 - x) < 0.6 && Math.abs(parseFloat(s.top) + parseFloat(s.height) / 2 - y) < 0.6)
    assert.ok(parseFloat(s.width) >= 2 * r)
  }
  assert.match(readFileSync(new URL('../panel/orbit.css', import.meta.url), 'utf8'), /^\.star \{[^}]*pointer-events: none/m)
})
test('focus shows the card and leaves with it; the sky keeps moving', async () => {
  const p = await load(sky(3))
  p.run(`$('star').focus()`)
  assert.equal(p.run('card.hidden'), false)
  assert.equal(p.run('S.hoverId'), null)
  p.run(`$('gear').focus()`)
  assert.equal(p.run('card.hidden'), true)
})
for (const w of [440, 800, 1600]) test(`Enter opens the drawer and the keyboard goes into it; closed by Esc, D or its button it lands back on the star, ${w} px`, async () => {
  const p = await load(sky(3), { w })
  const star = p.run(`$('star')`)
  p.run(`$('decide').offsetHeight = 700`) // as tall as a real drawer with three questions
  for (const close of ['Escape', 'd', 'button']) {
    star.focus()
    star.fire('click', {})
    draw(p)
    assert.equal(p.run(`$('decide').hidden`), false)
    assert.equal(active(p), 'decide', 'in the drawer, so Enter goes to the next question and does not close it')
    assert.equal(p.run('card.hidden'), true)
    // in the sidebar the drawer lies over the star: it is out of the tab order until the drawer closes
    if (w === 440) assert.equal(star.hidden, true)
    if (close === 'button') p.run(`toggleDecide(false)`)
    else p.key(close)
    assert.equal(p.run(`$('decide').hidden`), true)
    assert.equal(star.hidden, false)
    assert.equal(active(p), 'star', close)
    assert.equal(p.run('card.hidden'), true, 'its card does not open by itself')
  }
})
test('the last question answered: the drawer closes by itself, and a keyboard that was in it lands on the star', async () => {
  const p = await load(sky(1))
  p.run(`$('star').focus()`)
  p.run(`$('star')`).fire('click', {})
  await p.snap(sky(0))
  assert.equal(p.run(`$('decide').hidden`), true)
  assert.equal(active(p), 'star')
})
test('zoomed in with the star out of view: it leaves the tab order, and the closed drawer hands the keyboard to "← all"', async () => {
  const p = await load(sky(3), { w: 440 })
  p.run(`zoom('p:' + S.snap.planets[S.snap.planets.length - 1].id); S.cam = { ...camTarget() }`)
  draw(p)
  assert.equal(p.run(`$('star').hidden`), true)
  p.key('d')
  p.key('Escape')
  assert.equal(active(p), 'back')
})
test('an outside click closes the drawer, the star\'s own click among them', async () => {
  const p = await load(sky(3), { w: 1600 })
  await p.click(p.run('cv'), at(p))
  draw(p)
  await p.click(p.run('cv'), at(p))
  assert.equal(p.run(`$('decide').hidden`), true)
})

// ---------------------------------------------------------------- the middle stays clear
const clash = async (mutate?: Mutate) => {
  const bad: string[] = []
  for (const w of [360, 440, 800, 1600]) for (const tilt of [0, 40, 65]) for (const sun of [false, true]) {
    const p = await loadPanel({ w, h: 900, now: NOON, mutate })
    await p.snap(sky(12, { tilt, sun }))
    for (const t of [0, 40, 95, 170, 260, 390]) {
      p.log.length = 0
      p.frame(t)
      const m = JSON.parse(p.run(MEASURE)) as { shapes: Shape[] }
      const star = m.shapes.find((s) => s.id === 'star')!
      const dots: Shape[] = JSON.parse(p.run(`JSON.stringify(S.bodies.filter((b) => b.kind === 'moonlet').map((b) => ({ id: b.id, owner: b.id, c: [scrX(b.x), scrY(b.y), rpx(b.size)] })))`))
      for (const s of [...m.shapes, ...dots]) if (s.owner !== 'star' && overlap(star, s) > 0.5) bad.push(`${w} px, ${tilt} deg, ${sun ? 'sun' : 'star'}, t ${t}: ${s.id} on it by ${overlap(star, s).toFixed(1)}`)
    }
  }
  return bad
}
test('1 to 12 projects, 440, 800 and 1600 px, a sun set or not: the drawn ball is as large as the layout and the button count, and nothing is on it', async () => {
  const all = sky(3).planets
  assert.ok(all.length > 0)
  for (const w of [440, 800, 1600]) for (const sun of [false, true]) for (let n = 1; n <= 12; n++) {
    const s = sky(3, { sun })
    s.planets = Array.from({ length: n }, (_, i) => (i < all.length ? all[i] : { ...all[i % all.length], id: 'n' + i, name: 'Project ' + i, moons: [] }))
    for (const b of s.bots) b.astronauts = [] // their planets may not be here
    const p = await load(s, { w })
    const { r } = at(p)
    assert.ok(r >= (w < 600 ? 19 : 29))
    assert.ok(shown(p).ball)
    assert.ok(Math.abs(parseFloat(p.run(`$('star')`).style.width) - 2 * (r + 2)) < 0.11)
    for (const t of [0, 95, 260]) {
      p.log.length = 0
      p.frame(t)
      const m = JSON.parse(p.run(MEASURE)) as { shapes: Shape[] }
      const star = m.shapes.find((x) => x.id === 'star')!
      assert.equal(star.c![2], r)
      const dots: Shape[] = JSON.parse(p.run(`JSON.stringify(S.bodies.filter((b) => b.kind === 'moonlet').map((b) => ({ id: b.id, owner: b.id, c: [scrX(b.x), scrY(b.y), rpx(b.size)] })))`))
      for (const x of [...m.shapes, ...labelsOf(p.log), ...dots]) if (x.owner !== 'star') assert.ok(overlap(star, x) <= 0.5, `${n} projects, ${w} px, ${sun ? 'sun' : 'star'}, t ${t}: ${x.id} on it by ${overlap(star, x).toFixed(1)}`)
    }
  }
})
const ownAgents = async (mutate?: Mutate) => {
  for (const w of [340, 360, 440, 599, 600, 800, 1600]) for (const trees of [1, 3]) {
    const s = sky(3, { sun: true })
    s.inner = Array.from({ length: trees }, (_, i) => ({ id: 'in' + i, name: 'tree ' + i, branch: 'b' + i, agents: Array.from({ length: 6 / trees }, (_, j) => ({ key: `in${i}-${j}`, workspaceId: 'in' + i, terminalId: `t-in${i}-${j}`, sessionId: 's', agent: 'claude', state: 'working', since: NOON - HOUR, title: 'Work', phase: null, task: null, outcome: null })) }))
    const p = await loadPanel({ w: 1000, h: 900, now: NOON, mutate })
    await p.snap(s)
    p.run(`cv.clientWidth = 0; $('sky').getBoundingClientRect = $('app').getBoundingClientRect = () => ({ left: 0, top: 0, width: ${w}, height: 900, right: ${w}, bottom: 900 }); resize()`) // and it follows a resize
    draw(p)
    assert.equal(p.run('S.w'), w)
    const { x, y, r } = at(p)
    const dots: number[][] = JSON.parse(p.run(`JSON.stringify(S.bodies.filter((b) => b.kind === 'moonlet' && b.parent.id === 'sun').map((b) => [scrX(b.x), scrY(b.y), rpx(b.size)]))`))
    assert.equal(dots.length, 6)
    for (const d of dots) assert.ok(Math.hypot(d[0] - x, d[1] - y) > r + d[2] + 1, `${w} px, ${trees} worktrees: an agent of the sun lies on it`)
  }
}
test('a set sun\'s own agents go round outside the ball, at every width and after a resize (control: circling closer in)', async () => {
  await ownAgents()
  await assert.rejects(ownAgents(edit('orbit.js', 'own.inner, sunSize + 8, near)', 'own.inner, sunSize - 4)')), /an agent of the sun lies on it/)
})
test('nothing lies on the number: no planet, dot or bot crosses the star, at every view angle (control: with no room kept, some do)', async () => {
  assert.deepEqual(await clash(), [])
  assert.ok((await clash(edit('orbit.js', ', ...rim, star]', ', ...rim]'))).length > 0)
})
