// Since you left, the away card (Designer's since-1, picked 2026-12-19), the pure half. The person counts as away when the Orbit panel has not
// been visible for AWAY_MS or more (the panel says when it is visible with orbit.seen; src/worker.ts). While they are gone the worker keeps
// building snapshots (bot poll, agent events), and each build is turned into rows (rowsOf) and compared with the build before (changes),
// so a worker that finished and was dropped from the sky 90 s later is still in the log. On their return awayLines groups what changed
// since they were last there into one line per kind. The panel adds the stuck line itself (panel/away.js), from the same stuckBots the
// scoreboard uses, and takes a stuck worker out of the other lines, so it is listed once.
// Privacy: a row keeps a key, a state and the short label the snapshot already carries; nothing else.

export const AWAY_MS = 15 * 60 * 1000
export const AWAY_LOG_MS = 24 * 60 * 60 * 1000 // older changes are dropped from the log
export type AwayKind = 'finished' | 'failed' | 'waits' | 'idle'
export const AWAY_KINDS: AwayKind[] = ['finished', 'failed', 'waits', 'idle']

// key: what changed ('<agent key>', 'bot:<id>', 'w:<dispatch id>', 'd:<wait key>'); filter: the sky key a click on its line shows (an
// agent itself, or the bot that owns a worker or a wait)
export type AwayRow = { key: string; filter: string; label: string; state: string; outcome: string | null }
export type AwayEvent = { at: number; kind: AwayKind; key: string; filter: string; label: string }
export type AwayLine = { kind: AwayKind; n: number; keys: string[]; filters: string[]; labels: string[] }
/** What the panel gets back from orbit.seen: the absence (from, to) and its lines; folded once the person folded it or a minute passed. */
export type AwayCard = { from: number; to: number; lines: AwayLine[]; folded: boolean }

type Agent = { key: string; state: string; outcome?: string | null; title?: string | null; task?: string | null; agent?: string }
type Worker = { id: string; label: string; state: string; kind?: string; outcome?: string }
type Bot = { id: string; name: string; state: string; workers?: Worker[] }
type Snap = {
  sunAgent?: Agent | null
  inner?: { agents: Agent[] }[]
  planets?: { moons: { agents: Agent[] }[] }[]
  bots?: Bot[]
  decide?: { items?: { key: string; botId: string; bot: string; title: string }[] }
}

const needs = (s: string): boolean => s === 'blocked' || s === 'waiting' || s === 'needs-you'

/** The rows of one snapshot, in order: agents, bots, the bots' workers, decide-now waits. */
export function rowsOf(snap: Snap): AwayRow[] {
  const agents = [...(snap.sunAgent ? [snap.sunAgent] : []), ...(snap.inner ?? []).flatMap((m) => m.agents), ...(snap.planets ?? []).flatMap((p) => p.moons.flatMap((m) => m.agents))]
  const bots = snap.bots ?? []
  return [
    ...agents.map((a) => ({ key: a.key, filter: a.key, label: a.title || a.task || a.agent || 'agent', state: a.state, outcome: a.outcome ?? null })),
    ...bots.map((b) => ({ key: 'bot:' + b.id, filter: 'bot:' + b.id, label: b.name, state: b.state, outcome: null })),
    ...bots.flatMap((b) => (b.workers ?? []).filter((w) => w.kind !== 'subagent').map((w) => ({ key: 'w:' + w.id, filter: 'bot:' + b.id, label: w.label, state: w.state, outcome: w.outcome ?? null }))),
    ...(snap.decide?.items ?? []).map((w) => ({ key: 'd:' + w.key, filter: 'bot:' + w.botId, label: `${w.bot}: ${w.title}`, state: 'waiting', outcome: null }))
  ]
}

/** What changed between two builds. A first build (nothing before) and a row seen for the first time log nothing, except a decide-now
 * wait, whose appearing is the change. */
export function changes(prev: Map<string, AwayRow>, next: AwayRow[], at: number): AwayEvent[] {
  if (prev.size === 0) return []
  const out: AwayEvent[] = []
  const ev = (kind: AwayKind, r: AwayRow) => out.push({ at, kind, key: r.key, filter: r.filter, label: r.label })
  for (const r of next) {
    const p = prev.get(r.key)
    if (r.key.startsWith('d:')) {
      if (!p) ev('waits', r)
      continue
    }
    if (!p || p.state === r.state) continue
    if (r.key.startsWith('w:')) {
      if (p.state === 'working' && r.state === 'finished') ev(r.outcome === 'failed' ? 'failed' : 'finished', r)
    } else if (r.key.startsWith('bot:')) {
      if (p.state === 'working' && r.state === 'idle') ev('idle', r)
      else if (!needs(p.state) && needs(r.state)) ev('waits', r)
    } else if (r.state === 'done') ev(r.outcome === 'failure' ? 'failed' : 'finished', r)
    else if (!needs(p.state) && needs(r.state)) ev('waits', r)
  }
  return out
}

/** The changes after `since`, one line per kind (AWAY_KINDS order, empty kinds left out), each key once. A bot's own needs-you is left
 * out when one of its decide-now waits came in the same absence: that is one wait, not two. */
export function awayLines(events: AwayEvent[], since: number): AwayLine[] {
  const mine = events.filter((e) => e.at > since)
  const waitBots = new Set(mine.filter((e) => e.kind === 'waits' && e.key.startsWith('d:')).map((e) => e.filter))
  const lines: AwayLine[] = []
  for (const kind of AWAY_KINDS) {
    const line: AwayLine = { kind, n: 0, keys: [], filters: [], labels: [] }
    for (const e of mine) {
      if (e.kind !== kind || line.keys.includes(e.key)) continue
      if (kind === 'waits' && e.key.startsWith('bot:') && waitBots.has(e.key)) continue
      line.keys.push(e.key)
      line.labels.push(e.label)
      if (!line.filters.includes(e.filter)) line.filters.push(e.filter)
    }
    line.n = line.keys.length
    if (line.n) lines.push(line)
  }
  return lines
}
