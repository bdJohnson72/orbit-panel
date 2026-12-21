// Since you left, the away card (Designer's since-1, picked 2026-12-19), in the real panel (helpers/panel-vm.ts). The worker answers
// orbit.seen with the card (src/away.ts; test/away.test.ts); the panel draws "While you were away · 2h 14m" on top of the rail, one line
// per kind, adds "N stuck" (amber) from the stuck workers it already knows and takes them out of the other lines, filters the sky to a
// line's bots and workers on a click, and folds to one line on × or after a minute. Red only on failed.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'

import { cluttered } from './helpers/cluttered.ts'
import { loadPanel, type Panel } from './helpers/panel-vm.ts'

const T = 1_000_000
const MIN = 60_000
type Mutate = (name: string, src: string) => string
const FROM = new Date(2026, 11, 19, 9, 41).getTime()
const line = (kind: string, keys: string[], filters: string[], labels = keys) => ({ kind, n: keys.length, keys, filters, labels })
// 3 finished (two of Lead's, one of Sales operations'), 1 failed, 2 new waits (one is Sales operations' worker s1, stuck now), 2 went idle
function card(extra: any[] = []) {
  return {
    from: FROM,
    to: FROM + (2 * 60 + 14) * MIN,
    folded: false,
    lines: [
      line('finished', ['w:x1', 'w:x2', 'w:x3'], ['bot:lead', 'bot:sales'], ['Search filters', 'Price table', 'Open review pull requests, two at a time']),
      line('failed', ['w:x4'], ['bot:sales'], ['Release build']),
      line('waits', ['d:k1', 'w:s1'], ['bot:r1', 'bot:sales'], ['Rim 1: Pick a name', 'item s1']),
      line('idle', ['bot:r0', 'bot:r2'], ['bot:r0', 'bot:r2'], ['Rim 0', 'Rim 2']),
      ...extra
    ]
  }
}
function sky() {
  const s: any = cluttered()
  s.settings.stuckAfter = 20
  for (const b of s.bots) for (const a of b.astronauts) a.progressAt = T - 2 * MIN
  s.bots[1].astronauts[0].progressAt = T - 42 * MIN // s1 of Sales operations: stuck
  return s
}
async function load(c: any, opts: { w?: number; mutate?: Mutate } = {}): Promise<Panel> {
  const p = await loadPanel({ w: opts.w ?? 1920, h: 1000, mutate: opts.mutate, answer: (n) => (n === 'orbit.seen' ? { away: c } : undefined) })
  await p.snap(sky())
  await p.run('seen()')
  p.frame(10)
  return p
}
const lines = (p: Panel) => p.run(`$('away')`).children.filter((c: any) => /\baway-line\b/.test(c.className))
const text = (e: any): string => (e.children?.length ? e.children.map(text).join('') : e.textContent ?? '')
const bots = (p: Panel) => JSON.parse(p.run(`JSON.stringify(S.bodies.filter(b => b.kind === 'bot').map(b => b.bot.id))`)) as string[]

test('the card: "While you were away · 2h 14m" on top of the rail, one line per kind in order, the stuck worker listed once as "1 stuck"', async () => {
  const p = await load(card())
  const box = p.run(`$('away')`)
  assert.equal(box.hidden, false)
  assert.match(text(box), /While you were away · 2h 14m/)
  assert.deepEqual(lines(p).map((l: any) => text(l.children[0]) + text(l.children[1])), ['3 finished', '1 failed', '1 new wait', '2 went idle', '1 stuck'])
  assert.deepEqual(lines(p).map((l: any) => l.className.split(' ')[1]), ['finished', 'failed', 'waits', 'idle', 'stuck'])
})

test('bad control: a card that keeps a stuck worker in its other line counts it twice ("2 new waits" and "1 stuck")', async () => {
  const twice: Mutate = (name, src) => (name === 'away.js' ? src.replace('.filter((k) => !stuck.has(k))', '') : src)
  const p = await load(card(), { mutate: twice })
  assert.deepEqual(lines(p).map((l: any) => text(l.children[0]) + text(l.children[1]))[2], '2 new waits')
})

test('a click on a line shows only those bots in the sky; a second click shows everyone (control: before, every bot is drawn)', async () => {
  const p = await load(card())
  const all = bots(p)
  assert.ok(all.length >= 10)
  lines(p)[3].fire('click', {})
  assert.deepEqual(bots(p).sort(), ['r0', 'r2'])
  lines(p)[3].fire('click', {})
  assert.deepEqual(bots(p), all)
})

test('× folds it to one line, "Since 9:41 · 3 done · 1 failed · 1 new wait · 2 idle · 1 stuck", and tells the worker', async () => {
  const p = await load(card())
  p.run(`$('away')`).children.find((c: any) => c.className === 'away-x').fire('click', {})
  const fold = p.run(`$('away')`).children.find((c: any) => /away-fold/.test(c.className))
  assert.equal(text(fold).replace(/\s+›$/, ''), 'Since 9:41 · 3 done · 1 failed · 1 new wait · 2 idle · 1 stuck')
  assert.equal(lines(p).length, 0)
  assert.ok(p.posted.some(([n, d]) => n === 'orbit.seen' && (d as any).fold === true))
})

test('after a minute it folds by itself (control: before the minute it is open)', async () => {
  const p = await load(card())
  assert.equal(lines(p).length, 5)
  p.timers()
  assert.equal(lines(p).length, 0)
})

test('no card from the worker: nothing on top of the rail', async () => {
  const p = await load(null)
  assert.equal(p.run(`$('away')`).hidden, true)
})

test('800 px: five kinds and long names fit; each line keeps its names in one cut-off span and the card is no wider than the panel', async () => {
  const long = 'An extremely long worker name that would never fit in a sidebar card at all, not even close'
  const c = card()
  c.lines[0].labels = [long, long, long]
  const p = await load(c, { w: 800 })
  const box = p.run(`$('away')`)
  assert.equal(lines(p).length, 5)
  assert.ok(parseFloat(box.style.width) <= 800 - 24, box.style.width)
  for (const l of lines(p)) assert.equal(l.children[2].className, 'names')
})

test('Label size: the card\'s title, lines and folded line grow with the large size and keep 13 px at small (orbit.css)', async () => {
  const css = readFileSync(new URL('../panel/orbit.css', import.meta.url), 'utf8')
  const size = (sel: string) => Number(new RegExp(sel.replace(/[[\]."=]/g, '\\$&') + '\\s*\\{[^}]*font-size:\\s*(\\d+)px').exec(css)?.[1])
  assert.deepEqual(['.away-title', '.away-line', '.away-fold'].map(size), [15, 14, 13])
  assert.deepEqual(['[data-labels="small"] .away-title', '[data-labels="small"] .away-line', '[data-labels="small"] .away-fold'].map(size), [14, 13, 13])
  assert.deepEqual(['[data-labels="large"] .away-title', '[data-labels="large"] .away-line', '[data-labels="large"] .away-fold'].map(size), [20, 18, 16])
})
