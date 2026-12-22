// What runs inside one agent session: Claude Code subagents (the Agent tool) and the Orca workers a bot started. Pure: file facts and CLI
// JSON text go in, small rows come out, so test/subagents.test.ts runs it with no Orca, no CLI and no clock. src/sources.ts does the reads.
//
// Claude Code subagents (read from real files 2026-12-14, Claude Code 2.1.346). Next to a session's transcript <dir>/<session>.jsonl:
//   <dir>/<session>/subagents/agent-<id>.jsonl       the subagent's own transcript (never read here: only its stat)
//   <dir>/<session>/subagents/agent-<id>.meta.json   { agentType, description, requestShape, ..., finished? }
// meta.json is written when the subagent starts, with its description and no `finished` key, and replaced (a new file) with
// "finished": true when it ends. A background subagent goes on after its parent's turn is over, so the parent can be `done` in Orca
// while its subagents still work. A crashed or killed session never writes `finished`, so an unfinished one counts as working only while
// its transcript was written in the last STALE_MS.
//
// Orca workers a bot started (`orca orchestration worker-start --item <n>`) are Orca agents in a worktree of their own, so Orbit already
// draws them on that project's planet, with nothing tying them to the bot. The tie is the bot's item: `orca bot item list --bot <name>
// --json` gives each open item's links, and a link { kind: "dispatch", ref, title, startedAt, settledAt, state } is one worker. Read on
// 2026-12-14, every link seen had ended and carried a settledAt; that a running one has none is inferred, and one dry run's link
// settled 10 days after it started, far longer than its worker can have run. So an unsettled link counts as working only while `orca orchestration worker-list
// --terminal-state active --json` lists its ref as a dispatchId with liveness "live" (a finished dry run was listed there as
// "exited"). When that list cannot be read, an unsettled link counts for WORKER_MAX_MS after it started, then not.
//
// Privacy: only a short label, a state and a time leave this file. A dispatch link's report and the item's text never do.

export const STALE_MS = 30 * 60 * 1000 // an unfinished subagent whose transcript has not moved for this long is not drawn
export const FINISHED_SHOW_MS = 90 * 1000 // a finished one is drawn as finished this long, then goes away
export const WORKER_MAX_MS = 6 * 60 * 60 * 1000 // with no worker list to check, an unsettled worker link older than this is not drawn
const LABEL_MAX = 80

export type SubState = 'working' | 'finished'
// workspace: a worker's Orca workspace as `orca orchestration worker-list` names it ("<repo id>::<worktree path>"), when known. Only the
// worker reads it (to join the worker to its project for the astronaut, bots.ts astronautsOf); it is taken off before a snapshot is posted.
// outcome: a worker whose dispatch link settled as failed (link state failed or failure), for the away card's "failed" line.
export type Sub = { id: string; label: string; state: SubState; since: number; kind: 'subagent' | 'worker'; workspace?: string; outcome?: 'failed' }
/** One agent-<id> pair in a subagents folder, as stat and a read of the small meta file saw it. */
export type SubFile = { id: string; meta: string | null; metaMtimeMs: number | null; jsonlMtimeMs: number | null; jsonlBirthMs: number | null }

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)
const str = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '')
const cut = (s: string): string => (s.length > LABEL_MAX ? s.slice(0, LABEL_MAX - 1) + '…' : s)

/** The subagents to draw for one session, working first, then by start. */
export function subsFromFiles(files: SubFile[], now: number): Sub[] {
  const out: Sub[] = []
  for (const f of files) {
    let m: Record<string, unknown> | null = null
    try {
      m = f.meta ? obj(JSON.parse(f.meta)) : null
    } catch {
      m = null
    }
    const label = cut(str(m?.description) || str(m?.agentType) || 'subagent')
    if (m?.finished === true) {
      const at = f.metaMtimeMs ?? 0
      if (now - at <= FINISHED_SHOW_MS) out.push({ id: f.id, label, state: 'finished', since: at, kind: 'subagent' })
      continue
    }
    const wrote = Math.max(f.jsonlMtimeMs ?? 0, f.metaMtimeMs ?? 0)
    if (!wrote || now - wrote > STALE_MS) continue // never finished, and silent too long: a dead session, not a working subagent
    out.push({ id: f.id, label, state: 'working', since: f.jsonlBirthMs ?? f.metaMtimeMs ?? wrote, kind: 'subagent' })
  }
  return sortSubs(out)
}

/** The dispatch ids `orca orchestration worker-list --json` reports live; null when the output is not that list (then nothing is known). */
export function liveDispatches(stdout: string): Set<string> | null {
  let j: unknown
  try {
    j = JSON.parse(stdout)
  } catch {
    return null
  }
  const o = obj(j)
  const ws = obj(o?.result)?.workers
  if (o?.ok !== true || !Array.isArray(ws)) return null
  return new Set(ws.map(obj).filter((w) => w && w.liveness === 'live' && str(w.dispatchId)).map((w) => str((w as Record<string, unknown>).dispatchId)))
}

/** The rows of `orca orchestration worker-list --json`, live ones only or all: dispatch id -> its workspace ("" when the row names none);
 * null when the output is not that list. */
function workerRows(stdout: string, liveOnly: boolean): Map<string, string> | null {
  let j: unknown
  try {
    j = JSON.parse(stdout)
  } catch {
    return null
  }
  const o = obj(j)
  const ws = obj(o?.result)?.workers
  if (o?.ok !== true || !Array.isArray(ws)) return null
  const out = new Map<string, string>()
  for (const w of ws.map(obj)) if (w && (!liveOnly || w.liveness === 'live') && str(w.dispatchId)) out.set(str(w.dispatchId), typeof w.workspace === 'string' ? w.workspace.trim() : '') // a path as is: str() would fold its spaces
  return out
}
/** The live workers. A Map answers `has` like liveDispatches' Set, so workersFromItems takes either. */
export const liveWorkers = (stdout: string): Map<string, string> | null => workerRows(stdout, true)
/** Every listed worker that names a workspace, ended ones too; empty when the list cannot be read. */
export const allWorkerHomes = (stdout: string): Map<string, string> => new Map([...(workerRows(stdout, false) ?? [])].filter(([, ws]) => ws))

/**
 * The workers a bot started, from `orca bot item list --bot <name> --json`: running ones, and ones that ended in the last FINISHED_SHOW_MS.
 * `live` is liveDispatches of the worker list (null: unknown, so the age cap decides), or liveWorkers' map, which also gives each live
 * worker's workspace. `homes` remembers workspaces from earlier polls, so a worker that has just ended (no longer listed) keeps its own.
 */
export function workersFromItems(stdout: string, now: number, live: Set<string> | Map<string, string> | null, homes?: Map<string, string>): Sub[] {
  let j: unknown
  try {
    j = JSON.parse(stdout)
  } catch {
    return []
  }
  const items = obj(obj(j)?.result)?.items
  if (!Array.isArray(items)) return []
  const out: Sub[] = []
  for (const it of items) {
    const links = obj(it)?.links
    if (!Array.isArray(links)) continue
    for (const l of links) {
      const k = obj(l)
      if (!k || k.kind !== 'dispatch') continue
      const ref = str(k.ref)
      const started = Number(k.startedAt)
      if (!ref || !Number.isFinite(started)) continue
      const label = cut(str(k.title) || 'worker')
      const settled = k.settledAt == null ? null : Number(k.settledAt)
      const ws = (live instanceof Map ? live.get(ref) : '') || homes?.get(ref) || ''
      const at = ws ? { workspace: ws } : {}
      if (settled === null) {
        if (live ? live.has(ref) : now - started <= WORKER_MAX_MS) out.push({ id: ref, label, state: 'working', since: started, kind: 'worker', ...at })
      }
      else if (Number.isFinite(settled) && now - settled <= FINISHED_SHOW_MS) {
        const failed = /^fail/i.test(str(k.state)) ? { outcome: 'failed' as const } : {}
        out.push({ id: ref, label, state: 'finished', since: settled, kind: 'worker', ...at, ...failed })
      }
    }
  }
  return sortSubs(out)
}

export function sortSubs(subs: Sub[]): Sub[] {
  return [...subs].sort((a, b) => (a.state === b.state ? a.since - b.since || a.id.localeCompare(b.id) : a.state === 'working' ? -1 : 1))
}
