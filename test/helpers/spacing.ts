// How much empty room there is between neighbours in the sky: each planet with its name, its agents' dots and its bots' diamonds is one
// group, and the room between two groups is the shortest way from anything of one to anything of the other, in px.
import { dotsOf, labelsOf, MEASURE, overlap, type Shape } from './overlap.ts'
import type { Panel } from './panel-vm.ts'

export type Group = { id: string; name: string; shapes: Shape[] }
export function groupsOf(p: Panel): Group[] {
  const { shapes } = JSON.parse(p.run(MEASURE)) as { shapes: Shape[] }
  const planets = JSON.parse(p.run("JSON.stringify(S.bodies.filter((b) => b.kind === 'planet').map((b) => ({ id: b.id, name: b.name })))")) as { id: string; name: string }[]
  const home = JSON.parse(p.run("JSON.stringify(Object.fromEntries(S.bodies.filter((b) => b.kind === 'moonlet').map((b) => [b.id, b.parent.id])))"))
  const all: Shape[] = [...shapes, ...labelsOf(p.log), ...dotsOf(p).map((d) => ({ id: d.id, owner: home[d.id], c: d.c }))]
  return planets.map((q) => ({ ...q, shapes: all.filter((s) => s.owner === q.id || s.owner === 'crew:' + q.id || s.owner === 'label:' + q.name) }))
}
/** The two groups with the least room between them. */
export function closest(groups: Group[]): { room: number; who: string } {
  let best = { room: Infinity, who: '' }
  groups.forEach((a, i) => groups.slice(i + 1).forEach((b) => {
    for (const s of a.shapes) for (const q of b.shapes) {
      const room = -overlap(s, q)
      if (room < best.room) best = { room, who: `${a.name} (${s.id}) and ${b.name} (${q.id})` }
    }
  }))
  return best
}
/** A small planet's width: an idle one, as the panel draws it, in px. */
export const smallPlanet = (p: Panel): number => 2 * (p.run("Math.min(...S.bodies.filter((b) => b.kind === 'planet').map((b) => rpx(b.size)))") as number)
/** How unevenly the planets of each orbit are spread along it: the longest empty stretch between two neighbours, in even shares (1: evenly
 * spread; 2: a whole planet's place is empty; as many as there are planets: they are all in one spot). By distance, as they are drawn. */
export function emptiest(p: Panel): { shares: number; who: string }[] {
  const planets = JSON.parse(p.run("JSON.stringify(S.bodies.filter((b) => b.kind === 'planet').map((b) => ({ name: b.name, x: b.x, y: b.y, rx: b.orbitR, ry: b.orbitRy })))")) as { name: string; x: number; y: number; rx: number; ry: number }[]
  const orbits = new Map<string, typeof planets>()
  for (const q of planets) orbits.set(q.rx.toFixed(2), [...(orbits.get(q.rx.toFixed(2)) || []), q])
  return [...orbits.values()].filter((o) => o.length > 1).map((o) => {
    const { rx, ry } = o[0]
    const N = 2000
    const length = [0]
    for (let i = 1; i <= N; i++) length.push(length[i - 1] + Math.hypot(rx * Math.sin(((i - 0.5) / N) * 2 * Math.PI), ry * Math.cos(((i - 0.5) / N) * 2 * Math.PI)))
    const along = o.map((q) => ({ name: q.name, u: length[Math.round(((Math.atan2(q.y / ry, q.x / rx) / (2 * Math.PI) + 1) % 1) * N)] / length[N] })).sort((a, b) => a.u - b.u)
    const gaps = along.map((q, i) => ({ shares: ((along[i + 1]?.u ?? along[0].u + 1) - q.u) * o.length, who: `after ${q.name}` }))
    return gaps.reduce((a, b) => (b.shares > a.shares ? b : a))
  })
}
/** How many planets the emptiest half of the sky has, whichever way the line through the star runs. */
export function emptiestHalf(p: Panel): number {
  const turns = JSON.parse(p.run("JSON.stringify(S.bodies.filter((b) => b.kind === 'planet').map((b) => Math.atan2(scrY(b.y) - scrY(0), scrX(b.x) - scrX(0))))")) as number[]
  return Math.min(...Array.from({ length: 72 }, (_, i) => turns.filter((a) => Math.cos(a - (i / 72) * 2 * Math.PI) > 0).length))
}
