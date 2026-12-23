// The generic overlap measure (test/layout-overlap.test.ts): every disc and box a frame drew, read from the panel's drawn state and the
// recording canvas, and every pair that overlaps or anything past the panel's edge. It knows nothing of how things were placed.
import type { Panel } from './panel-vm.ts'

export type Shape = { id: string; owner: string; c?: [number, number, number]; b?: [number, number, number, number] }
export const PAD = 0.5 // px of rounding a touch may have

// Every box and disc the last frame drew, and the panel they must stay inside ([L, SW] x [0, H]: left of a docked rail, right of a drawer
// open beside a docked sky).
export const MEASURE = `JSON.stringify((() => {
  const out = []
  const u = sxOf()
  for (const b of S.bodies) {
    if (b.hidden) continue
    const x = scrX(b.x), y = scrY(b.y)
    if (b.kind === 'planet') out.push({ id: b.id, owner: b.id, c: [x, y, rpx(b.size)] })
    if (b.kind === 'bot') {
      // from bots.js drawBot's numbers: the ring (busy or waiting, with its line or dot), the station's wheel and docking arm (1.7 R) or the
      // satellite's dish and whip (2.45 S), and each solar wing (a station's from 1.22 to 2.75 R, 0.66 R either side of the truss; a
      // satellite's from 1.25 to 3.4 S, 0.58 S either side) as discs that cover it, across the line to the sun as drawBot turns it
      const s = b.botSize * (b.scale || 1) * u
      const st = b.bot.kind === 'station'
      const look = OrbitBots.lookOf(b.bot.state, NEED.bot(b.bot))
      const r0 = Math.max(16, s * (st ? 1.25 : 2.1))
      const ring = look === 'need' ? r0 + Math.max(3, r0 * 0.16) : look === 'working' ? r0 + 1.3 : 0
      // in its seat: the open ring while it works (its chat, a worker or a subagent), and 7 px outside it the amber one when it also waits
      const seat = S.seats.get(b.id).busy ? (NEED.bot(b.bot) ? r0 + 8.1 : r0 + 1.3) : ring
      out.push({ id: b.id, owner: b.id, c: [x, y, Math.max(seat, s * (st ? 1.7 : 2.45))] })
      const light = Math.atan2(scrY(0) - y, scrX(0) - x)
      const ax = -Math.sin(light), ay = Math.cos(light)
      for (const sgn of [-1, 1]) for (const d of st ? [1.6, 2.4] : [1.7, 2.35, 3.0]) out.push({ id: b.id + ' wing', owner: b.id, c: [x + ax * sgn * d * s, y + ay * sgn * d * s, s * (st ? 0.8 : 0.75)] })
    }
  }
  for (const m of S.marksAt || []) out.push({ id: 'mark ' + m.kind + ' ' + m.where, owner: m.where.startsWith('bot:') ? m.where : 'crew:' + m.where, c: [m.x, m.y, m.r] })
  // the star in the middle, or the sun when one is set (its count is on it)
  out.push({ id: 'star', owner: 'star', c: [scrX(0), scrY(0), starR()] })
  // the folded "Since ..." line over a sky with no docked rail (orbit.css .away: 12 px down, 14 px from the right), as wide as it was given
  const away = $('away')
  if (S.away && !S.awayOpen && !S.docked && !S.railOpen) out.push({ id: 'away-fold', owner: 'chrome', b: [S.w - 14 - parseFloat(away.style.width), 12, S.w - 14, 12 + away.offsetHeight] })
  // a finished list's star
  for (const st of S.starAt || []) { const b = S.byId.get(st.planet); if (st.al > 0.15) out.push({ id: 'star:' + st.planet, owner: 'star:' + st.planet, c: [scrX(b.x) + st.dx, scrY(b.y) + st.dy, st.sz] }) }
  return { shapes: out, L: S.dl || 0, SW: S.sw, H: S.h }
})())`

/** The workers' diamonds as the last frame drew them, by a bot ('bot:<id>') or a planet (its id). */
export type Mark = { where: string; kind: 'working' | 'stuck' | 'need' | 'failed' | 'count'; n?: number; x: number; y: number; r: number }
export const marksOf = (p: Panel): Mark[] => JSON.parse(p.run('JSON.stringify(S.marksAt || [])'))

export type Dot = { id: string; kind: 'amber' | 'red' | 'plain'; c: [number, number, number] }
/** Every agent dot as drawn: its disc, and an amber one's ring (by day a steady ring 5 px out, at night one that breathes to 11 px). */
export const dotsOf = (p: Panel): Dot[] => JSON.parse(p.run(`JSON.stringify(S.bodies.filter((b) => b.kind === 'moonlet').map((b) => {
  const a = b.agent, need = isNeed(a), failed = !need && a.state === 'done' && a.outcome === 'failure', s = rpx(b.size)
  const r = need ? Math.max(11.5, s * 1.1, s + 5.9) : failed ? Math.max(5.5, s * 0.86) + 0.7 : Math.max(2.8, s) + 0.7
  return { id: b.id, kind: need ? 'amber' : failed ? 'red' : 'plain', c: [scrX(b.x), scrY(b.y), r] }
}))`))
/** The thin lines from a body to its far label, as the canvas drew them (1 px wide: links and ticks are not). */
export function leadsOf(log: Panel['log']): [number, number, number, number][] {
  const out: [number, number, number, number][] = []
  log.forEach((c, i) => {
    if (c[0] === '=lineWidth' && c[1] === 1 && log[i + 1]?.[0] === 'beginPath' && log[i + 2]?.[0] === 'moveTo' && log[i + 3]?.[0] === 'lineTo' && log[i + 4]?.[0] === 'stroke') out.push([...(log[i + 2].slice(1) as [number, number]), ...(log[i + 3].slice(1) as [number, number])])
  })
  return out
}
/** Every agent dot this frame that a name, a label, a joining line or the star covers. */
export function covered(p: Panel): { kind: Dot['kind']; what: string }[] {
  const out: { kind: Dot['kind']; what: string }[] = []
  const labels = labelsOf(p.log)
  const lines = leadsOf(p.log)
  const star = (JSON.parse(p.run(MEASURE)) as { shapes: Shape[] }).shapes.filter((s) => s.id === 'star')
  for (const d of dotsOf(p)) {
    const shape: Shape = { id: d.id, owner: d.id, c: d.c }
    const by = [...labels, ...star].map((s) => [s.id, overlap(shape, s)] as const).filter(([, v]) => v > PAD)
    for (const [x0, y0, x1, y1] of lines) {
      const t = Math.max(0, Math.min(1, ((d.c[0] - x0) * (x1 - x0) + (d.c[1] - y0) * (y1 - y0)) / ((x1 - x0) ** 2 + (y1 - y0) ** 2 || 1)))
      const v = d.c[2] - Math.hypot(d.c[0] - x0 - t * (x1 - x0), d.c[1] - y0 - t * (y1 - y0))
      if (v > PAD) by.push(['a line', v])
    }
    if (by.length) out.push({ kind: d.kind, what: `${d.kind} ${d.id} under ${by.map(([k, v]) => `${k} by ${v.toFixed(1)}`).join(', ')}` })
  }
  return out
}

/** Labels as drawn this frame, from the recording canvas: a pill (roundRect) with its text, or plain centred text. Shadows (the same
 * text 0.8 px down and right), the count badges' digits (inside their badge) and text too faint to see (a name fading out, alpha under
 * 0.15) are not boxes of their own. */
export function labelsOf(log: Panel['log']): Shape[] {
  let font = 14
  let base = 'alphabetic'
  let align = 'start'
  let alpha = 1
  let pill: [number, number, number, number] | null = null
  const out: Shape[] = []
  const seen: Array<[string, number, number]> = []
  for (const c of log) {
    if (c[0] === '=font') font = Number(/(\d+(?:\.\d+)?)px/.exec(String(c[1]))?.[1] ?? 14)
    else if (c[0] === '=textBaseline') base = String(c[1])
    else if (c[0] === '=textAlign') align = String(c[1])
    else if (c[0] === '=fillStyle') alpha = Number(/rgba\([^)]*,\s*([\d.]+)\)/.exec(String(c[1]))?.[1] ?? 1)
    else if (c[0] === 'roundRect') {
      const [x, y, w, h] = c.slice(1) as number[]
      pill = [x, y, x + w, y + h]
    } else if (c[0] === 'fillText') {
      const [txt, x, y] = c.slice(1) as [string, number, number]
      if (base === 'middle') continue // a badge's count, inside its badge
      if (alpha < 0.15) continue // faded out: not there to see
      if (seen.some(([t, sx, sy]) => t === txt && Math.abs(x - sx - 0.8) < 1e-3 && Math.abs(y - sy - 0.8) < 1e-3)) continue // its shadow, drawn first
      const w = String(txt).length * font * 0.55 // the recording canvas's measureText
      const l = align === 'center' ? x - w / 2 : x
      const box: [number, number, number, number] = pill && x > pill[0] && x < pill[2] && y > pill[1] && y < pill[3] + 2 ? pill : [l, y - font, l + w, y + font * 0.25]
      pill = null
      // a later fillText of the same text 0.8 px up and left is the text over its shadow: replace the shadow's box
      const sh = out.findIndex((o) => o.id === 'label:' + txt && o.b && Math.abs(o.b[0] - 0.8 - box[0]) < 1e-3 && Math.abs(o.b[1] - 0.8 - box[1]) < 1e-3)
      if (sh >= 0) out.splice(sh, 1)
      seen.push([String(txt), x, y])
      out.push({ id: 'label:' + txt, owner: 'label:' + txt, b: box })
    }
  }
  return out
}

const boxOfCircle = ([x, y, r]: [number, number, number]): [number, number, number, number] => [x - r, y - r, x + r, y + r]
export function overlap(a: Shape, b: Shape): number {
  if (a.c && b.c) return a.c[2] + b.c[2] - Math.hypot(a.c[0] - b.c[0], a.c[1] - b.c[1])
  if (a.b && b.b) return Math.min(a.b[2] - b.b[0], b.b[2] - a.b[0], a.b[3] - b.b[1], b.b[3] - a.b[1])
  const [c, q] = a.c ? [a.c, b.b!] : [b.c!, a.b!]
  const nx = Math.max(q[0], Math.min(c[0], q[2]))
  const ny = Math.max(q[1], Math.min(c[1], q[3]))
  const inside = c[0] > q[0] && c[0] < q[2] && c[1] > q[1] && c[1] < q[3]
  return inside ? c[2] + Math.min(c[0] - q[0], q[2] - c[0], c[1] - q[1], q[3] - c[1]) : c[2] - Math.hypot(c[0] - nx, c[1] - ny)
}
export function outsideBy(s: Shape, SW: number, H: number, L = 0): number {
  const b = s.b ?? boxOfCircle(s.c!)
  return Math.max(L - b[0], -b[1], b[2] - SW, b[3] - H)
}

/** Every fault in this frame: two shapes that overlap (but a badge on its own bot), or a shape past the
 * panel's edge. */
export function faults(p: Panel, extra: Shape[] = []): string[] {
  const m = JSON.parse(p.run(MEASURE)) as { shapes: Shape[]; L: number; SW: number; H: number }
  const all = [...m.shapes, ...labelsOf(p.log), ...extra]
  const out: string[] = []
  for (let i = 0; i < all.length; i++) {
    const o = outsideBy(all[i], m.SW, m.H, m.L)
    if (o > PAD) out.push(`${all[i].id} past the edge by ${o.toFixed(1)}`)
    for (let j = i + 1; j < all.length; j++) {
      if (all[i].owner === all[j].owner) continue
      const v = overlap(all[i], all[j])
      if (v > PAD) out.push(`${all[i].id} on ${all[j].id} by ${v.toFixed(1)}`)
    }
  }
  return out
}

