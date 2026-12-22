// Who finished, once each, for the history (src/history.ts). One finish is seen many ways: by every snapshot while the agent is still
// listed as done, by every bot poll while the worker's item is open, again after a restart, and twice over when a bot's worker is also
// an agent Orca lists. So each has one id that outlives a restart:
//   a bot's worker  'w:<dispatch id>', from its item's link, which keeps when it settled and how
//   an agent        'a:<Orca session id>' (with no session id, its terminal), once however many turns it takes
// An agent that ends in a worktree while a bot's worker runs there, or within SAME_MS of that worker's end, is that worker: only the
// worker counts, and the agent's session is noted beside it, so a later turn of it is not counted either. Orca names no session for a
// dispatch, so the worktree and the time are the join. Later than that it is somebody else's agent and counts by itself.
//
// While Orbit's worker is not running it sees nothing. At the next start it finds, with their own times: every bot's worker (Orca keeps
// each item's links, closed items too) and every agent Orca still lists as done. It cannot find an agent closed meanwhile, how an
// agent's turn ended meanwhile (it counts as done), or an ending that was followed by another turn (the later one counts).
import { pathOf } from './bots.ts'
import type { Finish, History, Ref } from './history.ts'

const WAIT_MS = 10 * 60 * 1000 // how long an agent's finish waits for a bot poll that could say it is a bot's worker
const SAME_MS = 10 * 60 * 1000 // a worker reports, then its turn ends: seconds later in practice
const PENDING_MS = 48 * 60 * 60 * 1000 // a closed item's unsettled link younger than this may still settle
const LINKS_MAX = 5000

export type WorkerLink = { id: string; title: string; startedAt: number; settledAt: number | null; state: string; bot: Ref; home?: string }
export type SeenAgent = { id: string; at: number; path: string; outcome: string | null; title: string; project: Ref | null }

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

/** The dispatch links of one page of `orca bot item list --json`. closed: the bot's closed item counts, which change when one closes;
 * oldest: when the page's oldest item last changed. null when the output is not that list. */
export function linksFromItems(stdout: string, bot: Ref): { links: WorkerLink[]; closed: string; next: string | null; oldest: number } | null {
  let j: unknown
  try {
    j = JSON.parse(stdout)
  } catch {
    return null
  }
  const r = obj(obj(j)?.result)
  if (!r || !Array.isArray(r.items)) return null
  const links: WorkerLink[] = []
  let oldest = Infinity
  for (const it of r.items) {
    const at = Number(obj(it)?.updatedAt)
    if (at < oldest) oldest = at
    const ls = obj(it)?.links
    for (const l of Array.isArray(ls) ? ls : []) {
      const k = obj(l)
      if (!k || k.kind !== 'dispatch' || !str(k.ref) || typeof k.startedAt !== 'number') continue
      links.push({ id: str(k.ref), title: str(k.title) || 'worker', startedAt: k.startedAt, settledAt: typeof k.settledAt === 'number' ? k.settledAt : null, state: str(k.state), bot })
    }
  }
  const c = obj(r.counts)
  return { links, closed: c ? `${Number(c.done) || 0}/${Number(c.canceled) || 0}` : '', next: str(r.nextCursor) || null, oldest }
}
export const mayStillSettle = (l: WorkerLink, now: number): boolean => l.settledAt === null && now - l.startedAt < PENDING_MS

/** How a worker ended; null while it runs, and when it was stopped (that is no finish). */
const workerEnd = (l: WorkerLink): Finish['outcome'] | null => (l.settledAt === null || /^(stop|cancel|abandon|missing)/i.test(l.state) ? null : /^fail/i.test(l.state) ? 'failed' : 'done')
/** How an agent's turn ended; null when a person or a newer turn cut it off. An outcome Orbit did not hear is a plain finish. */
const agentEnd = (outcome: string | null): Finish['outcome'] | null => (outcome === 'failure' ? 'failed' : outcome === 'cancellation' || outcome === 'interruption' || outcome === 'superseded' ? null : 'done')

export type Finishes = ReturnType<typeof openFinishes>
export function openFinishes(history: History, opts: { now: () => number; projectOf: (workspace: string) => Ref | null; changed: () => void }) {
  const links = new Map<string, WorkerLink>()
  const waiting = new Map<string, SeenAgent & { seen: number }>()
  let polledAt = -Infinity // when the last good bot poll began
  let bots = false // a bot poll is coming that may explain an agent's finish
  let tail: Promise<unknown> = Promise.resolve()

  const workerOf = (a: SeenAgent): WorkerLink | null => {
    let best: WorkerLink | null = null
    for (const l of links.values()) if (l.home && pathOf(l.home) === a.path && l.startedAt <= a.at && (l.settledAt === null ? mayStillSettle(l, opts.now()) : a.at <= l.settledAt + SAME_MS) && (!best || l.startedAt > best.startedAt)) best = l
    return best
  }
  const ended = (l: WorkerLink): Finish | null => {
    const outcome = workerEnd(l)
    return outcome && { id: 'w:' + l.id, at: l.settledAt as number, outcome, title: l.title, project: l.home ? opts.projectOf(l.home) : null, bot: l.bot }
  }
  // whole: after a poll or on its timer, the workers too, and another try at what the store refused; else only the agents of one build
  async function step(whole: boolean): Promise<void> {
    await history.load()
    if (!history.ready()) return // what was seen is kept here until the record can be read
    const before = JSON.stringify(history.summary())
    if (whole) await history.record([...links.values()].map(ended).filter((f): f is Finish => f !== null))
    const done: Finish[] = []
    for (const [id, a] of [...waiting]) {
      const outcome = agentEnd(a.outcome)
      const w = history.knows(id) ? null : workerOf(a)
      if (outcome && !history.knows(id) && !w && bots && a.at >= polledAt && opts.now() - a.seen < WAIT_MS) continue
      waiting.delete(id)
      if (w) await history.alias('w:' + w.id, id)
      else if (outcome) done.push({ id, at: a.at, outcome, title: a.title, project: a.project, bot: null })
    }
    await history.record(done)
    if (whole) await history.flush()
    if (JSON.stringify(history.summary()) !== before) opts.changed()
  }
  const settle = (whole: boolean): Promise<void> => {
    const p = tail.then(() => step(whole))
    tail = p.catch(() => {})
    return p
  }

  return {
    /** A finished bot poll: every link it saw, and when it began. */
    workers(list: WorkerLink[], began: number): Promise<void> {
      for (const l of list) {
        links.delete(l.id) // newest last
        links.set(l.id, l)
      }
      while (links.size > LINKS_MAX) links.delete(links.keys().next().value as string)
      polledAt = began
      return settle(true)
    },
    /** A build: every agent listed as done now. botsComing: a poll is due that may say one is a bot's worker. */
    agents(list: SeenAgent[], botsComing: boolean): Promise<void> {
      bots = botsComing
      for (const a of list) waiting.set(a.id, { ...a, seen: waiting.get(a.id)?.seen ?? opts.now() })
      return settle(false)
    },
    /** Looks again at what waits, and writes what could not be written. botsComing as above. */
    again(botsComing: boolean): Promise<void> {
      bots = botsComing
      return settle(true)
    },
    /** Is this worker's finish worth a lookup of its worktree: it ended, it is not in the record, and it belongs there. */
    wanted: (l: WorkerLink): boolean => workerEnd(l) !== null && (l.settledAt as number) >= history.since() && !history.knows('w:' + l.id)
  }
}
