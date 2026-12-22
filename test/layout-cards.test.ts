// The hover card in the generic overlap test's skies (test/layout-overlap.test.ts): held on each body it is inside the sky and covers neither
// what it is about nor that body's label, nor lies under the open drawer. Bad control: the rule from before the layout pass goes red.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { at, edit, FEW, realPanel, SIZES, WIDTHS, type Mutate } from './helpers/layout-panels.ts'
import { labelsOf, MEASURE, outsideBy, overlap, PAD, type Shape } from './helpers/overlap.ts'

// The hover card held on each body (planets, the sun, every bot): its whole box inside the sky (left of a docked rail), never over the
// body it describes or that body's label, and never under the open drawer.
async function sweepCards(mutate?: Mutate, sizes: readonly (typeof SIZES)[number][] = SIZES, widths = WIDTHS) {
  const out: string[] = []
  let cards = 0
  for (const [w, h, sky] of widths)
    for (const size of sky === 'light' ? sizes.filter((x) => x === 'default') : sizes) // where a card goes does not turn on the sky's colours: one size checks that
      for (const drawer of [false, true]) {
        const p = await realPanel(w, h, sky, size, drawer, mutate)
        at(p, 233)
        const ids: string[] = JSON.parse(p.run(`JSON.stringify(S.bodies.filter(b => !b.hidden && (b.kind === 'planet' || b.kind === 'bot' || b.kind === 'sun')).map(b => b.id))`))
        for (const id of ids) {
          // a body under the open drawer cannot be pointed at
          if (p.run(`(() => { const b = S.byId.get(${JSON.stringify(id)}), d = $('decide'); return !d.hidden && scrX(b.x) < (parseFloat(d.style.width) || 0) && scrY(b.y) < d.offsetHeight })()`)) continue
          p.run(`holdHover({ id: ${JSON.stringify(id)} })`)
          at(p, 233)
          const m = JSON.parse(p.run(`JSON.stringify((() => {
            const l = parseFloat(card.style.left), t = parseFloat(card.style.top)
            const b = S.byId.get(${JSON.stringify(id)})
            const box = $('decide').hidden ? null : [0, 0, parseFloat($('decide').style.width) || 0, $('decide').offsetHeight]
            return { card: [l, t, l + card.offsetWidth, t + card.offsetHeight], hidden: card.hidden, SW: S.sw, H: S.h, drawer: box, name: b.name, label: b.label || null }
          })())`))
          cards++
          const tag = `${sky} ${w} ${size} drawer ${drawer ? 'open' : 'closed'} card on ${id}`
          if (m.hidden) {
            out.push(`${tag}: no card`)
            continue
          }
          const card: Shape = { id: 'card', owner: 'card', b: m.card }
          const o = outsideBy(card, m.SW, m.H)
          if (o > PAD) out.push(`${tag}: past the edge by ${o.toFixed(1)}`)
          const mine = JSON.parse(p.run(MEASURE)).shapes.filter((s: Shape) => s.id === id)
          const head = String(m.label || m.name).slice(0, 12)
          const ownLabel = labelsOf(p.log).filter((s) => s.id.slice(6).startsWith(head))
          for (const s of [...mine, ...ownLabel]) {
            const v = overlap(card, s)
            if (v > PAD) out.push(`${tag}: covers ${s.id} by ${v.toFixed(1)}`)
          }
          if (m.drawer && overlap(card, { id: 'drawer', owner: 'drawer', b: m.drawer }) > PAD) out.push(`${tag}: under the drawer`)
          p.run('holdHover(null)')
        }
      }
  return { out, cards }
}

test('the hover card on every body: inside the sky, off the body and its label, off the open drawer (440 to 1920 px, three label sizes; the light sky at the default one)', async () => {
  const r = await sweepCards()
  assert.ok(r.cards >= (4 * 3 + 3) * 28, `${r.cards} cards`)
  assert.deepEqual(r.out.slice(0, 40), [], `${r.out.length} faults`)
})

test('bad control: one old rule put back, the hover card at the pointer, flipped and clamped (before P2), covers what it is about', async () => {
  const old = edit('orbit.js', PASS_CARD, OLD_CARD)
  const r = await sweepCards(old, ['default'], FEW)
  assert.ok(r.out.some((f) => / covers p:/.test(f)), r.out.slice(0, 3).join('\n'))
})
const PASS_CARD = "const at = OrbitLayout.solve({ panel: [0, 0, skyW, box.height], fixed, items: [{ id: 'card', spots, parts: (x, y) => [{ b: [x - cw / 2, y - ch / 2, x + cw / 2, y + ch / 2] }], edge: 6, label: true }] }).get('card')"
const OLD_CARD = `const at = (() => {
    let x = S.pointer.x - box.left + 14
    let y = S.pointer.y - box.top + 14
    if (x + cw > skyW - 6) x = S.pointer.x - box.left - cw - 14
    if (y + ch > box.height - 6) y = S.pointer.y - box.top - ch - 14
    return { x: clamp(x, 6, Math.max(6, skyW - cw - 6)) + cw / 2, y: clamp(y, 6, Math.max(6, box.height - ch - 6)) + ch / 2 }
  })()`
