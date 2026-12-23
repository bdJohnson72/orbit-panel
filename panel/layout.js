// One layout pass (P2, 2026-12-21): where every labelled thing in the sky goes, decided together by one rule. Pure: no DOM, no canvas,
// no clock, so test/layout.test.ts runs it under node. orbit.js loads it as a classic script (window.OrbitLayout).
//
// Before this, each kind of thing placed itself with its own nudge (planet names off bot labels, bot labels off planets, parked bots off
// the edge and off each other, the hover card flipped and clamped, ...), and every new pair collided once before it got its own rule.
// Now there is one test, fits(): a shape is inside the panel and lands on nothing placed before it. Everything goes through it.
//
// solve({ panel, fixed, items }) -> Map id -> { x, y, shown, clear, parts, far }
//   panel   [l, t, r, b] in px: what every item keeps inside (less its own edge margin); null: no edge (a zoomed sky crops on purpose)
//   fixed   shapes whose place is given (planets on their orbits, the star or sun, rim seats): items keep off them
//   items   by rank (then the one with least room first, then as given); each takes the first of its spots that fits, and is then in
//           the way of every item after it:
//     rank        a lower rank is placed first (0)
//     id, owner   owner: shapes of one owner never block each other (a bot and its label)
//     spots       [[x, y], ...] where it may go, best first (px, at the start of the step)
//     more        optional: further spots, tried only when none of spots fits (they do not count as its room)
//     parts(x, y) its shapes at that spot: [{ c: [x, y, r] }] discs and [{ b: [l, t, r, b] }] boxes
//     v           [dx, dy]: how far its anchor moves over the step. Every shape is checked over the band it sweeps relative to each other
//                 shape, so a placement that fits at the start of a step fits at every frame of it.
//     edge        px it keeps inside the panel's edge (0)
//     gap         px it keeps off other shapes (0)
//     roomy       { of, px: [most, ..., least], good }: of the spots that fit, one that also keeps the most of these px off every shape of
//                 another group goes first; of: its own group (a planet's, its dots' and its diamonds' shapes carry it as group), which it
//                 may sit close to
//                 good: the step of px at which it stays where it is, whatever else is free (0), and the room a new spot should still have
//                 LASTS seconds on
//     was         optional: [x, y], the spot it had a moment ago. It keeps it while it still fits, and with roomy until another has clearly more
//                 room (roomy.good, BETTER): a label that takes the best spot of every moment hops to and fro. Without roomy, one more
//                 than CLOSE px from what it is near looks for its nearest spot again.
//     left        optional, with roomy: [x, y], the spot it left a moment ago; it goes back there only when no other spot fits
//     label       true for text and cards: shapes with only: 'labels' (an agent's dot) block these and nothing else
//     last        true: placed once every item before it has settled, so it never moves one (a finished list's star)
//     optional    when no spot fits it is not shown (an idle planet's name); otherwise it takes the spot that lands least
//     near        { of, px }: it reads as belonging to the shapes in of while the gap to the nearest of them is px or less. A result past
//                 that says far: true (the panel joins it to its anchor with a thin line)
//                 near.from [x, y, r], optional: the disc the thin line leaves when the item lands further; the line keeps off every shape
//                 marked dot too.
// A shape: { c } or { b }, with v, owner and only as above. weight (1): how bad it is to land on it when no spot fits, so an amber or red
// dot is the last thing covered and a plain one the first. dot: true: an agent's dot, which a thin line may not cross either. A spot that crosses the panel's edge is also tried pulled back inside it, so
// nothing needs a clamp of its own.
;(function (root) {
  'use strict'

  const BIG = 1e6 // past the edge ranks behind any overlap
  const TOUCH = 0.5 // px a label may be into another shape's gap and still count as clear, as the overlap test's own rounding: a bot's wing tip 0.04 px into its
  // label's gap, or the last bit of a sum, put the label a whole row further out

  // a shape moved by d
  const shift = (s, dx, dy) => (s.c ? { ...s, c: [s.c[0] + dx, s.c[1] + dy, s.c[2]] } : { ...s, b: [s.b[0] + dx, s.b[1] + dy, s.b[2] + dx, s.b[3] + dy] })
  // the band a shape sweeps moving by d: a disc grows round the middle of its path (it holds the whole capsule), a box takes its union
  function swept(s, dx, dy) {
    if (!dx && !dy) return s
    if (s.c) return { ...s, c: [s.c[0] + dx / 2, s.c[1] + dy / 2, s.c[2] + Math.hypot(dx, dy) / 2] }
    return { ...s, b: [Math.min(s.b[0], s.b[0] + dx), Math.min(s.b[1], s.b[1] + dy), Math.max(s.b[2], s.b[2] + dx), Math.max(s.b[3], s.b[3] + dy)] }
  }
  const boxOf = (s) => (s.c ? [s.c[0] - s.c[2], s.c[1] - s.c[2], s.c[0] + s.c[2], s.c[1] + s.c[2]] : s.b)

  // How deep two shapes overlap (px); 0 or less: apart.
  const depth = (a, b) => (a.c ? discOn(a.c[0], a.c[1], a.c[2], b) : boxOn(a.b[0], a.b[1], a.b[2], a.b[3], b))
  const len = (x, y) => Math.sqrt(x * x + y * y)
  // a disc (x, y, r) on shape q
  function discOn(x, y, r, q) {
    if (q.c) return r + q.c[2] - len(x - q.c[0], y - q.c[1])
    const b = q.b
    if (x > b[0] && x < b[2] && y > b[1] && y < b[3]) return r + Math.min(x - b[0], b[2] - x, y - b[1], b[3] - y)
    return r - len(x - Math.max(b[0], Math.min(x, b[2])), y - Math.max(b[1], Math.min(y, b[3])))
  }
  // a box (l, t, r, b) on shape q
  function boxOn(l, t, r, b, q) {
    if (q.c) {
      const [x, y, rr] = q.c
      if (x > l && x < r && y > t && y < b) return rr + Math.min(x - l, r - x, y - t, b - y)
      return rr - len(x - Math.max(l, Math.min(x, r)), y - Math.max(t, Math.min(y, b)))
    }
    const k = q.b
    return Math.min(r - k[0], k[2] - l, b - k[1], k[3] - t)
  }
  // How far a box passes the panel's edge (px); 0 or less: inside.
  const outBy = (bx, panel, e) => (panel ? Math.max(panel[0] + e - bx[0], panel[1] + e - bx[1], bx[2] - (panel[2] - e), bx[3] - (panel[3] - e)) : -Infinity)
  const sweptBox = (parts, v) => parts.map((s) => boxOf(swept(s, v[0], v[1]))).reduce((m, q) => [Math.min(m[0], q[0]), Math.min(m[1], q[1]), Math.max(m[2], q[2]), Math.max(m[3], q[3])], [Infinity, Infinity, -Infinity, -Infinity])

  // The one test: how far a shape (moving by v over the step, grown by gap) lands on the shapes placed so far, each moving by its own v;
  // 0: clear. (swept and grow, inline: this runs for every spot of every item)
  // A cheap first look: the boxes the two shapes sweep on their own (q.bx, kept when it was placed) do not meet, so they never do.
  function landsOn(part, v, gap, owner, label, placed, group, steps) {
    const n = steps || 1
    const pb = boxOf(part)
    const l = Math.min(pb[0], pb[0] + v[0]) - gap
    const t = Math.min(pb[1], pb[1] + v[1]) - gap
    const r = Math.max(pb[2], pb[2] + v[0]) + gap
    const btm = Math.max(pb[3], pb[3] + v[1]) + gap
    let hit = 0
    for (const q of placed) {
      if (q.owner === owner || (q.only === 'labels' && !label) || (group && q.group === group)) continue
      const k = q.bx
      if (n === 1 && (l >= k[2] || r <= k[0] || t >= k[3] || btm <= k[1])) continue
      const dx = (v[0] - q.v[0]) * n
      const dy = (v[1] - q.v[1]) * n
      let d
      if (part.c) d = discOn(part.c[0] + dx / 2, part.c[1] + dy / 2, part.c[2] + gap + len(dx, dy) / 2, q)
      else {
        const b = part.b
        d = boxOn(Math.min(b[0], b[0] + dx) - gap, Math.min(b[1], b[1] + dy) - gap, Math.max(b[2], b[2] + dx) + gap, Math.max(b[3], b[3] + dy) + gap, q)
      }
      if (d > (label ? TOUCH : 0)) hit += d * (q.weight == null ? 1 : q.weight)
    }
    return hit
  }
  // The thin line from a body (a disc x, y, r) to the nearest point of a label's box, kept off the box's rounded ends: [x0, y0, x1, y1].
  function lead(from, b) {
    const [x, y, r] = from
    const e = Math.min((b[3] - b[1]) / 2, (b[2] - b[0]) / 2)
    const ex = Math.min(Math.max(x, b[0] + e), b[2] - e)
    const ey = Math.min(Math.max(y, b[1]), b[3])
    const d = len(ex - x, ey - y) || 1
    return [x + ((ex - x) / d) * r, y + ((ey - y) / d) * r, ex, ey]
  }
  // How far a line, moving by v, runs over the agent dots placed (weighted as landsOn)
  function lineOn(l, v, gap, placed) {
    let hit = 0
    const [x0, y0, x1, y1] = l
    const L2 = (x1 - x0) ** 2 + (y1 - y0) ** 2 || 1
    for (const q of placed) {
      if (!q.dot) continue
      const dx = q.v[0] - v[0]
      const dy = q.v[1] - v[1]
      const cx = q.c[0] + dx / 2
      const cy = q.c[1] + dy / 2
      const t = Math.max(0, Math.min(1, ((cx - x0) * (x1 - x0) + (cy - y0) * (y1 - y0)) / L2))
      const d = q.c[2] + gap + len(dx, dy) / 2 - len(cx - x0 - t * (x1 - x0), cy - y0 - t * (y1 - y0))
      if (d > TOUCH) hit += d * (q.weight == null ? 1 : q.weight)
    }
    return hit
  }
  const withBox = (s) => {
    const b = boxOf(s)
    return { ...s, bx: [Math.min(b[0], b[0] + s.v[0]), Math.min(b[1], b[1] + s.v[1]), Math.max(b[2], b[2] + s.v[0]), Math.max(b[3], b[3] + s.v[1])] }
  }
  const ROOM_CAP = 12 // counting an item's room stops here: only a cramped item needs to go first

  // Whether an item landed further from what it belongs to than it still reads as its own (near): the gap between their nearest shapes.
  const gapOf = (a, b) => Math.min(...a.flatMap((p) => b.map((q) => -depth(p, q))))
  const isFar = (it, r) => !!it.near && r.shown && gapOf(r.parts, it.near.of) > it.near.px

  function solve(input) {
    let items = input.items || []
    let out = place(input, items)
    // An item that must show and still lands on something (a busy planet's name in a crowded sidebar) goes before the rest, once; that
    // placement stands only when it lands on less (by weight), so nothing moves where everything already fits.
    const stuck = (its, o) => its.reduce((n, it) => n + (it.optional ? 0 : o.get(it.id).cost), 0)
    if (stuck(items, out) > 0) {
      const its = items.map((it) => (it.optional || out.get(it.id).clear ? it : { ...it, rank: -1 }))
      const retry = place(input, its)
      if (stuck(its, retry) < stuck(items, out)) (items = its), (out = retry)
    }
    for (const it of items) out.get(it.id).far = isFar(it, out.get(it.id))
    return out
  }

  // a placed item's part, as something in the way of the next ones
  const laid = (it, p) => withBox({ ...p, v: it.v || [0, 0], owner: it.owner == null ? it.id : it.owner, group: it.roomy ? it.roomy.of : it.group, id: it.id })
  // How far [x, y] must move for the item's shapes to be back inside the panel over the step: [dx, dy].
  function pullIn(it, x, y, panel) {
    if (!panel) return [0, 0]
    const e = it.edge || 0
    const bx = sweptBox(it.parts(x, y), it.v || [0, 0])
    const l = panel[0] + e - bx[0]
    const r = bx[2] - (panel[2] - e)
    const t = panel[1] + e - bx[1]
    const b = bx[3] - (panel[3] - e)
    return [l > 0 ? l : r > 0 ? -Math.min(r, Math.max(0, -l)) : 0, t > 0 ? t : b > 0 ? -Math.min(b, Math.max(0, -t)) : 0]
  }
  // The spot an item had, slid along the panel's edge when it now crosses it, if it fits there and reads as its own; else null.
  function kept(it, panel, placed) {
    if (!it.was) return null
    const [dx, dy] = pullIn(it, it.was[0], it.was[1], panel)
    const at = [it.was[0] + dx, it.was[1] + dy]
    const parts = it.parts(at[0], at[1])
    if (outBy(sweptBox(it.parts(at[0], at[1]), it.v || [0, 0]), panel, it.edge || 0) > 1e-6 || (it.near && gapOf(parts, it.near.of) > it.near.px)) return null
    return parts.every((p) => landsOn(p, it.v || [0, 0], it.gap || 0, it.owner == null ? it.id : it.owner, !!it.label, placed) <= 0) ? at : null
  }
  const loose = (it, parts) => !!it.near && gapOf(parts, it.near.of) > CLOSE
  // Of the spots that fit, the first with the most room to its neighbours, in the item's own steps: { at, step (0: all it asked for) }, or
  // null when no spot fits, or none has even the last step's.
  // Kept where it was (it.was) until a spot is clearly better, and then nothing else is looked at, which is most of the time.
  const LASTS = 25 // seconds a new spot should stay good, as things move now
  const CLOSE = 10 // px from what it belongs to that still looks beside it (was)
  const SAME = 6 // px between two spots that look like one
  const BETTER = 2 // steps more room another spot must have, for one that is short of that
  function roomiest(it, tries, panel, placed) {
    if (!it.left) return pick(it, tries, panel, placed)
    const near = (p) => len(p[0] - it.left[0], p[1] - it.left[1]) < SAME
    return pick(it, tries.filter((p) => !near(p)), panel, placed) || pick(it, tries.filter(near), panel, placed)
  }
  function pick(it, tries, panel, placed) {
    const good = it.roomy.good || 0
    const v = it.v || [0, 0]
    const owner = it.owner == null ? it.id : it.owner
    const clear = (parts, px, group) => parts.every((p) => landsOn(p, v, px, owner, !!it.label, placed, group) <= 0)
    const inside = (at) => outBy(sweptBox(it.parts(at[0], at[1]), v), panel, it.edge || 0) <= 0
    const fits = (at, parts) => inside(at) && !(it.near && gapOf(parts, it.near.of) > it.near.px) && clear(parts, it.gap || 0)
    let held = null
    let last = it.roomy.px.length // the steps worth looking at
    // first of all a spot with good room now that still has it LASTS seconds on, as things move now, so it need not move again soon
    const lasts = (parts) => parts.every((p) => landsOn(p, v, it.roomy.px[good], owner, !!it.label, placed, it.roomy.of, LASTS) <= 0)
    const was = kept(it, panel, placed)
    if (was) {
      const parts = it.parts(was[0], was[1])
      const step = it.roomy.px.findIndex((px) => clear(parts, px, it.roomy.of))
      held = { at: was, step: step < 0 ? last : step, held: true }
      last = held.step <= good ? 0 : held.step - BETTER + 1
      if (last <= 0) return held
    }
    let first = null
    const fit = []
    for (const at of tries) {
      const parts = it.parts(at[0], at[1])
      if (!fits(at, parts)) continue
      if (lasts(parts)) {
        const step = it.roomy.px.findIndex((px) => clear(parts, px, it.roomy.of))
        if (step < last) return { at, step }
      }
      if (!first && clear(parts, it.roomy.px[0], it.roomy.of)) first = { at, step: 0 }
      fit.push({ at, parts })
    }
    if (first) return first
    for (let step = 1; step < last; step++) {
      const f = fit.find((q) => clear(q.parts, it.roomy.px[step], it.roomy.of))
      if (f) return { at: f.at, step }
    }
    return held
  }

  function place(input, items) {
    const panel = input.panel || null
    const placed = (input.fixed || []).map((s, i) => withBox({ ...s, v: s.v || [0, 0], owner: s.owner == null ? '#' + i : s.owner }))
    const out = new Map()
    // by rank; within a rank the item with the fewest spots that fit (against the fixed shapes alone) goes first, so one with room to
    // spare does not take the only spot another had
    // one that can stay where it was goes before those: nobody takes its spot
    const room = (it) => {
      if (kept(it, panel, placed)) return -1
      let n = 0
      for (const [x, y] of it.spots) {
        if (n >= ROOM_CAP) break
        if (outBy(sweptBox(it.parts(x, y), it.v || [0, 0]), panel, it.edge || 0) > 0) continue
        if (it.parts(x, y).every((p) => landsOn(p, it.v || [0, 0], it.gap || 0, it.owner == null ? it.id : it.owner, !!it.label, placed) <= 0)) n++
      }
      return n
    }
    const order = items.map((it, i) => ({ it, i, rank: it.rank || 0, room: room(it) })).sort((a, b) => a.rank - b.rank || a.room - b.room || a.i - b.i)
    const again = []
    // One placed early may sit where a later one then had to squeeze in beside it. So with all of them down, each short of its room looks
    // again: alone, then with one neighbour also free to move, kept when the worse off of the two is better off (clearly, when that moves a
    // neighbour that could have stayed).
    const put = (a, b) => {
      const parts = a.it.parts(b.at[0], b.at[1])
      a.step = b.step
      a.held = !!b.held
      out.set(a.it.id, { x: b.at[0], y: b.at[1], shown: true, clear: true, cost: 0, parts })
      return parts.map((p) => laid(a.it, p))
    }
    const lookAgain = () => {
      for (const a of again) {
        for (const b of [null, ...again]) {
          if (a.step <= (a.held ? a.it.roomy.good || 0 : 0)) break
          if (a === b) continue
          const others = placed.filter((q) => q.id !== a.it.id && (!b || q.id !== b.it.id))
          const first = roomiest(a.it, a.tries, panel, others)
          if (!first || first.step >= a.step) continue
          const with1 = [...others, ...a.it.parts(first.at[0], first.at[1]).map((p) => laid(a.it, p))]
          const second = b && roomiest(b.it, b.tries, panel, with1)
          if (b && (!second || Math.max(first.step, second.step) > Math.max(a.step, b.step) - (b.held && !second.held ? BETTER : 1))) continue
          placed.splice(0, placed.length, ...others, ...put(a, first), ...(b ? put(b, second) : []))
        }
      }
      again.length = 0
    }
    for (const { it } of order) {
      if (it.last) lookAgain()
      const v = it.v || [0, 0]
      const owner = it.owner == null ? it.id : it.owner
      const e = it.edge || 0
      // its spots, then each one that crosses the edge pulled back inside the panel
      const tries = [...it.spots]
      if (panel) {
        for (const [x, y] of it.spots) {
          const [dx, dy] = pullIn(it, x, y, panel)
          if (dx || dy) tries.push([x + dx, y + dy])
        }
      }
      if (it.more) tries.push(...it.more)
      let best = null
      let bestCost = Infinity
      const roomy = it.roomy && roomiest(it, tries, panel, placed)
      let was = !it.roomy && kept(it, panel, placed)
      if (was && loose(it, it.parts(was[0], was[1]))) was = null // it looks for the nearest again
      for (const s of roomy ? [roomy.at] : was ? [was, ...tries] : tries) {
        const parts = it.parts(s[0], s[1])
        const o = outBy(sweptBox(parts, v), panel, e)
        let hit = 0
        for (const p of parts) hit += landsOn(p, v, it.gap || 0, owner, !!it.label, placed)
        if (it.near && it.near.from && gapOf(parts, it.near.of) > it.near.px) hit += lineOn(lead(it.near.from, boxOf(parts[0])), v, 1, placed)
        const cost = (o > 0 ? BIG + o : 0) + hit
        if (cost < bestCost) (best = s), (bestCost = cost)
        if (cost <= 0) break
      }
      const clear = bestCost <= 0
      if (!best || (!clear && it.optional)) {
        out.set(it.id, { x: it.spots[0] ? it.spots[0][0] : 0, y: it.spots[0] ? it.spots[0][1] : 0, shown: false, clear: false, cost: 0, parts: [] })
        continue
      }
      const parts = it.parts(best[0], best[1])
      for (const p of parts) placed.push(laid(it, p))
      out.set(it.id, { x: best[0], y: best[1], shown: true, clear, cost: bestCost, parts })
      if (it.roomy && clear) again.push({ it, tries, step: roomy ? roomy.step : Infinity, held: !!roomy && !!roomy.held })
    }
    lookAgain()
    return out
  }

  // How large the sky may be drawn so that every rim seat keeps the ring it wears inside the box at every turn: s is the scale along one
  // axis (px a world unit), half the box's half size, seat the seats' radius (world units) and reach the ring's radius (px, with the room
  // it keeps off the edge). Only a sky that would cut a ring is drawn smaller.
  function inset(s, half, seat, reach) {
    const over = seat * s + reach - half
    return over > 0 ? Math.max(0.1, s - over / seat) : s
  }

  // The same test for a finished layout (tests and dev checks): every pair of shapes that overlap, and every shape past the panel.
  function faults(shapes, panel) {
    const f = []
    shapes.forEach((a, i) => {
      if (panel && outBy(boxOf(a), panel, 0) > 0.5) f.push([a.id, 'edge'])
      for (const b of shapes.slice(i + 1)) if (a.owner !== b.owner && depth(a, b) > 0.5) f.push([a.id, b.id])
    })
    return f
  }

  const api = { solve, inset, lead, depth, swept, faults, shift }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.OrbitLayout = api
})(typeof window !== 'undefined' ? window : globalThis)
