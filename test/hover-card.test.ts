// The hover card in the real panel (helpers/panel-vm.ts): wherever the pointer is in the sky, the card's whole box stays inside the sky,
// so with the Out-working rail docked it never runs across the rail. The harness draws every element 200 x 120 px (offsetWidth/Height).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'

import { cluttered } from './helpers/cluttered.ts'
import { loadPanel, type Panel } from './helpers/panel-vm.ts'

type Mutate = (name: string, src: string) => string
const edit = (file: string, from: string, to: string): Mutate => (name, src) => {
  if (name !== file) return src
  assert.ok(src.includes(from), `mutation target missing in ${file}: ${from}`)
  return src.replace(from, to)
}

async function sky(w: number, h: number, opts: { bots?: boolean; mutate?: Mutate } = {}): Promise<Panel> {
  const p = await loadPanel({ w, h, mutate: opts.mutate })
  const snap: any = cluttered()
  if (opts.bots === false) snap.settings = { ...snap.settings, bots: false }
  await p.snap(snap)
  p.frame(40)
  return p
}

// The card's box once placed for a pointer at (x, y): left, top, right, bottom in px of the panel.
function boxAt(p: Panel, x: number, y: number) {
  return JSON.parse(
    p.run(`(() => {
      S.pointer = { x: ${x}, y: ${y} }
      card.hidden = false
      placeCard()
      const l = parseFloat(card.style.left), t = parseFloat(card.style.top)
      return JSON.stringify({ l, t, r: l + card.offsetWidth, b: t + card.offsetHeight })
    })()`)
  ) as { l: number; t: number; r: number; b: number }
}

// Pointer spots: beside the rail's left edge (the reported case), each edge and corner of the sky, and its middle.
function spots(skyW: number, h: number): Array<[string, number, number]> {
  return [
    ['beside the rail', skyW - 20, h / 2],
    ['on the rail edge', skyW - 1, h / 3],
    ['top right', skyW - 4, 4],
    ['bottom right', skyW - 4, h - 4],
    ['left edge', 4, h / 2],
    ['top left', 4, 4],
    ['bottom left', 4, h - 4],
    ['middle', skyW / 2, h / 2]
  ]
}

function assertInside(p: Panel, skyW: number, h: number) {
  for (const [name, x, y] of spots(skyW, h)) {
    const b = boxAt(p, x, y)
    assert.ok(b.l >= 0 && b.t >= 0 && b.r <= skyW && b.b <= h, `${name} (${x}, ${y}): card ${JSON.stringify(b)} leaves the sky 0..${skyW} x 0..${h}`)
  }
}

for (const [w, h] of [[1110, 960], [1920, 1000]] as const) {
  test(`${w} px panel, rail docked: the hover card's box stays in the sky, left of the rail, wherever the pointer is`, async () => {
    const p = await sky(w, h)
    assert.equal(p.run('S.docked'), true)
    const skyW = p.run('S.sw') as number
    assert.ok(skyW < w - 300, `${skyW}`)
    assertInside(p, skyW, h)
  })
}

test('bots off (no rail): the hover card uses the whole panel and still stays inside it', async () => {
  const p = await sky(1110, 960, { bots: false })
  assert.equal(p.run('S.docked'), false)
  assertInside(p, 1110, 960)
})

test('sidebar with the rail behind its toggle: the hover card stays inside the panel', async () => {
  const p = await sky(440, 900)
  assert.equal(p.run('S.docked'), false)
  assertInside(p, 440, 900)
})

test('bad control: a card clamped to the whole panel instead of the sky crosses the rail\'s left edge (caught)', async () => {
  const p = await sky(1110, 960, { mutate: edit('orbit.js', 'const skyW = S.docked ? Math.min(box.width, S.sw) : box.width', 'const skyW = box.width') })
  const skyW = p.run('S.sw') as number
  const b = boxAt(p, skyW - 20, 480)
  assert.ok(b.r > skyW, `the mutated card should cross the rail: ${JSON.stringify(b)} vs rail at ${skyW}`)
  assert.throws(() => assertInside(p, skyW, 960), /beside the rail/)
})

test('the card is never wider than the sky, and no wider than its usual 290 px', async () => {
  const big = await sky(1920, 1000)
  boxAt(big, 100, 100)
  assert.equal(big.run('card.style.maxWidth'), '290px')
  const narrow = await sky(220, 600, { bots: false })
  boxAt(narrow, 50, 50)
  assert.equal(narrow.run('card.style.maxWidth'), 220 - 12 + 'px')
})

// The browser does the wrapping, so this pins the CSS that makes it: a task line in a flex row only ends in an ellipsis when it may
// shrink (min-width: 0); the screenshot of 2026-12-18 shows lines cut at the card's edge because it could not.
test('orbit.css: every line of the card wraps or ellipsizes inside it', () => {
  const css = readFileSync(new URL('../panel/orbit.css', import.meta.url), 'utf8')
  const rule = (sel: string) => {
    const m = css.match(new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}'))
    assert.ok(m, `no rule for ${sel}`)
    return m![1]
  }
  // The list is a grid: an auto track is at least as wide as a row's min-content, which for a row of nowrap text is the whole line, so
  // without a 0 minimum the track (and every line) runs past the card however .d is set. Seen in the real Orca shot after the first fix.
  assert.ok(rule('.card ul.subs').includes('grid-template-columns: minmax(0, 1fr)'), 'the list track may shrink below its lines')
  assert.ok(rule('.card ul.subs li').includes('min-width: 0'), 'a row may shrink below its line')
  const d = rule('.card ul.subs li .d')
  for (const want of ['min-width: 0', 'overflow: hidden', 'text-overflow: ellipsis', 'white-space: nowrap']) assert.ok(d.includes(want), `.d lacks ${want}`)
  assert.ok(rule('.card ul.subs li .w').includes('flex: none'), 'the state keeps its width')
  assert.ok(rule('.card .st').includes('flex-wrap: wrap'), 'the state line wraps')
  assert.ok(rule('.card .note').includes('overflow-wrap: anywhere'), 'the note wraps a long word')
})

// Screenshots only (orbit.hover.set): `orca plugin shot` cannot move a pointer over an html panel, so a held hover opens the card on a
// named body with the pointer just left of the rail, and keeps it open across snapshots, until it is let go.
test('a held hover opens the card on a named bot beside the rail, keeps it across a snapshot, and lets go on null', async () => {
  const p = await sky(1110, 960)
  p.run(`holdHover({ name: 'Sales operations', x: 'rail', y: 300 })`)
  assert.equal(p.run('card.hidden'), false)
  assert.equal(p.run('S.hoverId'), 'bot:sales')
  const skyW = p.run('S.sw') as number
  const r = parseFloat(p.run('card.style.left') as string) + 200
  assert.ok(r <= skyW, `${r} vs ${skyW}`)
  await p.snap(cluttered())
  assert.equal(p.run('card.hidden'), false)
  p.run('holdHover(null)')
  await p.snap(cluttered())
  assert.equal(p.run('card.hidden'), true)
})
