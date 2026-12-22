// Measures for the layout edges (test/edges.test.ts), read from what a frame drew, not from how it was placed, so the same code measures
// the panel before and after a rule: how far each bot's label is from its bot in rows, whether a line joins them, and how wide the
// header's controls are.
import type { Panel } from './panel-vm.ts'
import { labelsOf, MEASURE, type Shape } from './overlap.ts'

export type Lab = { bot: string; name: string; txt: string; rows: number; line: boolean }

/** Each bot label the last frame drew: rows is how far its middle line is from the bot's drawing (hub, ring and wings), in rows of the
 * label's own height; line: a stroke ran from the bot to the label. */
export function botLabels(p: Panel): Lab[] {
  const shapes = (JSON.parse(p.run(MEASURE)) as { shapes: Shape[] }).shapes
  const drawn = labelsOf(p.log)
  // every straight stroke of the frame: a moveTo followed by a lineTo
  const lines: number[][] = []
  p.log.forEach((c, i) => c[0] === 'moveTo' && p.log[i + 1]?.[0] === 'lineTo' && lines.push([...(c.slice(1) as number[]), ...(p.log[i + 1].slice(1) as number[])]))
  const font = p.run('FONT_BOT') as number
  const row = font + 9
  const out: Lab[] = []
  for (const b of p.run(`S.bodies.filter((b) => b.kind === 'bot' && S.lay.labs.has(b.id)).map((b) => ({ id: b.id, name: b.name, txt: S.lay.labs.get(b.id).txt }))`) as { id: string; name: string; txt: string }[]) {
    const text = drawn.find((s) => s.id === 'label:' + b.txt)?.b
    if (!text) continue
    // a bare name's box is its letters, a pill's its whole row: both are taken as one row about their middle
    const mid = (text[1] + text[3]) / 2
    const box = [text[0], mid - row / 2, text[2], mid + row / 2]
    const parts = shapes.filter((s) => s.owner === b.id && s.c && !s.id.startsWith('badge')).map((s) => s.c!)
    const gap = Math.min(...parts.map(([x, y, r]) => Math.hypot(x - Math.max(box[0], Math.min(x, box[2])), y - Math.max(box[1], Math.min(y, box[3]))) - r))
    const [hx, hy] = parts[0]
    const near = (x: number, y: number, m: number) => x > box[0] - m && x < box[2] + m && y > box[1] - m && y < box[3] + m
    out.push({ bot: b.id, name: b.name, txt: b.txt, rows: (Math.max(0, gap) + row / 2) / row, line: lines.some(([x0, y0, x1, y1]) => Math.hypot(x0 - hx, y0 - hy) < parts[0][2] + 2 && near(x1, y1, 2)) })
  }
  return out
}

/** The header's controls as they would lie in a row at 13 px (0.55 em a letter, as the recording canvas measures): the px they need. */
export function headerNeeds(p: Panel): { need: number; parts: string[] } {
  return p.run(`(() => {
    const w = (s) => String(s || '').length * 13 * 0.55
    const parts = []
    const seen = (id) => { const e = $(id); return !e.hidden && !(e.style && e.style.display === 'none') ? e : null }
    let need = 24 // the header's padding
    const add = (name, px) => (parts.push(name), (need += px + 8)) // 8: the gap after it
    if (!(Number(app.dataset.head) > 2)) add('Orbit', 5 * (13 * 0.68 + 1.8))
    const down = $('status').textContent
    if (down) add(down, w(down)); else need += 8 // no trouble: an empty place, its gap stays
    for (const k of ['working', 'calm', 'waiting', 'failing', 'stuck']) { const e = seen('score-' + k); if (e && e.textContent) { parts.push(e.textContent); need += w(e.textContent) + (k === 'calm' ? 16 : 28) + 4 } }
    const btn = seen('rail-btn'); if (btn) add(btn.textContent, w(btn.textContent) + 20)
    if (!$('back').hidden) add($('back').textContent, w($('back').textContent) + 18)
    add('help', 28)
    add('gear', 28)
    return { need: need - 8, parts }
  })()`)
}
