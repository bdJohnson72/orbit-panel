// The agents' dots against everything else a frame drew: the pairs faults() (overlap.ts) leaves out.
import { dotsOf, MEASURE, outsideBy, overlap, PAD, type Shape } from './overlap.ts'
import type { Panel } from './panel-vm.ts'

/** Every agent dot that lies on something of another project, on a diamond or a bot, or past the edge. */
export function dotFaults(p: Panel): string[] {
  const m = JSON.parse(p.run(MEASURE)) as { shapes: Shape[]; L: number; SW: number; H: number }
  const home = JSON.parse(p.run("JSON.stringify(Object.fromEntries(S.bodies.filter((b) => b.kind === 'moonlet').map((b) => [b.id, b.parent.id])))"))
  const dots: Shape[] = dotsOf(p).map((d) => ({ id: d.id, owner: home[d.id], c: d.c }))
  const out: string[] = []
  dots.forEach((d, i) => {
    const o = outsideBy(d, m.SW, m.H, m.L)
    if (o > PAD) out.push(`${d.id} past the edge by ${o.toFixed(1)}`)
    for (const s of [...m.shapes, ...dots.slice(i + 1).filter((x) => x.owner !== d.owner)]) {
      const v = overlap(d, s)
      if (v > PAD) out.push(`dot ${d.id} on ${s.id} by ${v.toFixed(1)}`)
    }
  })
  return out
}
