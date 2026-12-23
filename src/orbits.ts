// Which projects sit nearest the star: the most used on the inner orbit (panel/orbits.js turns this order into orbits).
//
// Use is what Orbit already records: every worker and agent that finished in a project in the last USE_DAYS days (src/history.ts). Equal
// use, as on the first day with no history: the project Orca saw active most recently, then by name.
//
// The order is worked out once per local day, at the day's first look, and then holds: over new finishes, refreshes and restarts. Within
// the day a project that is new goes last, on the outer orbit, and one that is hidden keeps its place for when it comes back. The panel
// cuts the orbits by `of`, how many the day began with, so neither moves anybody else.
//
// Stored in the plugin's own storage under 'orbits': { v, day, order, of }. The stored order for today always wins over one worked out in
// this run, so a start that could not read the store never replaces it. A record from a newer Orbit is left alone.
import { addDays, dayOf } from './history.ts'
import type { History, HistoryStore } from './history.ts'

export const USE_DAYS = 14
const VERSION = 1
const KEY = 'orbits'

/** order: project ids, most used first, then the ones that came during the day. of: how many of them the day began with. */
export type OrbitOrder = { order: string[]; of: number }
type Held = OrbitOrder & { day: string }
export type Used = { id: string; name: string; activeAt: number }

function read(raw: unknown): Held | null {
  const o = raw as (Partial<Held> & { v?: number }) | null
  if (!o || typeof o !== 'object' || o.v !== VERSION || typeof o.day !== 'string' || !Array.isArray(o.order) || !Number.isInteger(o.of)) return null
  const order = [...new Set(o.order.filter((x) => typeof x === 'string'))]
  return { day: o.day, order, of: Math.min(Math.max(0, o.of as number), order.length) }
}

export function openOrbits(store: Pick<HistoryStore, 'get' | 'set'>, history: Pick<History, 'load' | 'day'>, opts: { now: () => number; log: (m: string) => void }) {
  let held: Held | null = null
  let stored = false // the store has what is held
  let newer = false
  let trouble = ''
  const fail = (e: unknown): void => {
    const m = `orbits: ${String((e as Error)?.message ?? e)}`
    if (m !== trouble) opts.log(m)
    trouble = m
  }

  /** Most used first. `list` comes sorted by name, and the sort keeps that for what is equal. */
  async function rank(list: Used[], day: string): Promise<string[]> {
    await history.load()
    const use = new Map<string, number>()
    for (let i = 0; i < USE_DAYS; i++) for (const f of history.day(addDays(day, -i))) if (f.project) use.set(f.project.id, (use.get(f.project.id) ?? 0) + 1)
    const of = (p: Used): number => use.get(p.id) ?? 0
    return [...list].sort((a, b) => of(b) - of(a) || b.activeAt - a.activeAt).map((p) => p.id)
  }

  return {
    /** Today's order, with every project of `list` in it. Never throws. */
    async today(list: Used[]): Promise<OrbitOrder> {
      const day = dayOf(opts.now())
      if (!stored && !newer) {
        try {
          const raw = (await store.get(KEY)) as { v?: number } | null
          newer = Number(raw?.v) > VERSION
          const was = read(raw)
          if (was?.day === day) held = was
        } catch (e) {
          fail(e)
        }
      }
      let changed = false
      if (held?.day !== day) {
        if (!list.length) return { order: [], of: 0 } // Orca has not named its projects yet: the day is not worked out from nothing
        const order = await rank(list, day)
        held = { day, order, of: order.length }
        changed = true
      }
      const now = held as Held
      const added = list.map((p) => p.id).filter((id) => !now.order.includes(id))
      if (added.length) {
        now.order.push(...added)
        changed = true
      }
      if ((changed || !stored) && !newer) {
        try {
          await store.set(KEY, { v: VERSION, ...now } as never)
          stored = true
          trouble = ''
        } catch (e) {
          stored = false
          fail(e)
        }
      }
      return { order: [...now.order], of: now.of }
    }
  }
}
