// An agent's own to-do list, for the to-do beads (design cards concept 2, picked 2026-12-19): one bead per to-do on its rail row and
// hover card. Pure: file facts go in, a small list comes out, so test/todos.test.ts runs it with no Orca and no clock. src/sources.ts
// does the reads (claudeTasksAdapter).
//
// An optional adapter: Orbit installs nothing, and turns nothing on by itself (the gear has a switch for
//  Claude's lists: claude-switch.ts). A source is a TodoAdapter; the worker asks each in turn for a
// session's list and the first that has one wins. Today there is one:
//   Claude Code's task files (read 2026-12-19, Claude Code 2.1.350): ~/.claude/tasks/<sessionId>/<n>.json, one small file per task,
//   { id, subject, description, status, blocks, blockedBy }, status pending | in_progress | completed, plus a .lock. sessionId is
//   agents.list's sessionId (Claude's own id, for chats too). The tools that write them (TaskCreate, TaskUpdate) are off by default on
//   newer models; CLAUDE_CODE_ENABLE_TODO_TOOLS=1 turns them on. Without them the folder is never written and no row shows a list.
//   Only the subject and status are kept: never the description, never the transcript.
//   Each update rewrites the file (its birth time moves), so "added later" cannot come from the files alone: TodoMemory remembers, per
//   session, the highest id when work began and when each later id was first seen. A restarted worker starts that memory again.
//   Beads (todoFromBeads, read by sources.ts beadsAdapter; asked first): when `bd` is on the PATH and the agent's workspace (or BEADS_DIR)
//   has a beads store, `bd list --json --flat --all --limit 0 --readonly` run there. The agent's list is the epic it works: its
//   in_progress bead claimed by it (assignee is one of its names: session id, title, Orca's worktree name, worktree folder or branch) and that bead's siblings
//   under the same parent; with no parent, every open bead it claimed. A step that waits on an open bead says "blocked on <title>".

export type TodoState = 'done' | 'now' | 'todo'
// added: when Orbit first saw a step created after work on the list began (the dashed bead, "added 10:40"); null for the first plan.
// blockedOn: the titles of open beads this step waits on (Beads only).
export type TodoItem = { id: string; text: string; state: TodoState; added: number | null; blockedOn?: string[] }
// nowSince: when the first current step became current (its file's last write); finishedAt: every step done, at the newest write.
export type TodoList = { source: 'claude-tasks' | 'beads'; items: TodoItem[]; nowSince: number | null; finishedAt: number | null }
// Who and where an agent is, for an adapter: its session id, the workspace path it runs in, and its names (title, worktree, branch).
export type TodoAgent = { sessionId: string; path: string | null; names: string[] }
export type TodoAdapter = { name: string; read: (agent: TodoAgent, now: number) => Promise<TodoList | null> }

/** One file in a session's tasks folder: its name, its text (null when it could not be read) and its mtime. */
export type TaskFile = { name: string; text: string | null; mtimeMs: number }
/** What the worker keeps per session between reads: the highest id when work began (null until it has), and when each later id was first seen. */
export type TodoMemory = { base: number | null; seen: Record<string, number> }

const TEXT_MAX = 80
export const TODO_MAX = 60 // steps posted per list; a longer list keeps its first ones (the beads show "+N" past a dozen anyway)
const STATE: Record<string, TodoState> = { completed: 'done', in_progress: 'now', pending: 'todo' }
const one = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '')
const cut = (s: string): string => (s.length > TEXT_MAX ? s.slice(0, TEXT_MAX - 1) + '…' : s)

export function todoFromTasks(files: TaskFile[], memo: TodoMemory | null, now: number): { list: TodoList | null; memo: TodoMemory } {
  const rows: { n: number; id: string; text: string; state: TodoState; at: number }[] = []
  for (const f of files) {
    if (!f.name.endsWith('.json') || f.text === null) continue
    let j: unknown
    try {
      j = JSON.parse(f.text)
    } catch {
      continue
    }
    const o = j && typeof j === 'object' && !Array.isArray(j) ? (j as Record<string, unknown>) : null
    const id = one(o?.id) || f.name.replace(/\.json$/, '')
    const state = STATE[one(o?.status)]
    const n = Number(id)
    if (!state || !Number.isFinite(n)) continue
    rows.push({ n, id, text: cut(one(o?.subject)) || 'to-do ' + id, state, at: f.mtimeMs })
  }
  rows.sort((a, b) => a.n - b.n)
  const m: TodoMemory = { base: memo?.base ?? null, seen: { ...(memo?.seen ?? {}) } }
  if (!rows.length) return { list: null, memo: m }
  if (m.base === null && rows.some((r) => r.state !== 'todo')) m.base = Math.max(...rows.map((r) => r.n))
  const base = m.base
  for (const r of rows) if (base !== null && r.n > base && m.seen[r.id] === undefined) m.seen[r.id] = now
  const kept = rows.slice(0, TODO_MAX)
  const cur = rows.find((r) => r.state === 'now')
  const finished = rows.every((r) => r.state === 'done')
  return {
    list: {
      source: 'claude-tasks',
      items: kept.map((r) => ({ id: r.id, text: r.text, state: r.state, added: base !== null && r.n > base ? (m.seen[r.id] ?? now) : null })),
      nowSince: cur ? cur.at : null,
      finishedAt: finished ? Math.max(...rows.map((r) => r.at)) : null
    },
    memo: m
  }
}

// ---------------------------------------------------------------- Beads
const BEAD_STATE: Record<string, TodoState> = { closed: 'done', in_progress: 'now', open: 'todo', blocked: 'todo', deferred: 'todo' }
const ms = (v: unknown): number | null => {
  const t = typeof v === 'string' ? Date.parse(v) : NaN
  return Number.isFinite(t) ? t : null
}
/** bd ids: "app-x.10" after "app-x.9" (each dotted part compared as a number when it is one). */
function byBeadId(a: string, b: string): number {
  const pa = a.split('.')
  const pb = b.split('.')
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if (pa[i] === undefined) return -1
    if (pb[i] === undefined) return 1
    const na = Number(pa[i])
    const nb = Number(pb[i])
    const c = Number.isFinite(na) && Number.isFinite(nb) ? na - nb : pa[i].localeCompare(pb[i])
    if (c) return c
  }
  return 0
}
type Bead = { id: string; title: string; status: string; parent: string | null; assignee: string; created: number | null; started: number | null; closed: number | null; updated: number | null; blocks: string[]; epic: boolean }
function beadOf(v: unknown): Bead | null {
  const o = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
  const id = one(o?.id)
  const status = one(o?.status)
  if (!o || !id || !BEAD_STATE[status]) return null
  const deps = Array.isArray(o.dependencies) ? o.dependencies : []
  const blocks: string[] = []
  let parent = one(o.parent) || null
  for (const d of deps) {
    const e = d && typeof d === 'object' ? (d as Record<string, unknown>) : {}
    const type = one(e.type) || one(e.dependency_type)
    const on = one(e.depends_on_id) || one(e.id)
    if (!on) continue
    if (type === 'blocks') blocks.push(on)
    if (type === 'parent-child' && !parent) parent = on
  }
  return { id, title: cut(one(o.title)) || id, status, parent, assignee: one(o.assignee), created: ms(o.created_at), started: ms(o.started_at), closed: ms(o.closed_at), updated: ms(o.updated_at), blocks, epic: one(o.issue_type) === 'epic' }
}
/** What the worker keeps per agent between reads: the parent of the epic it last worked, so a finished epic stays its list. */
export type BeadsMemory = { parent: string | null }
/**
 * An agent's list from a beads store's issues. who: its names (an in_progress bead counts when its assignee is one of them, case folded).
 * prev: the epic it worked at the last read: once nothing is in progress, that epic's siblings stay the list (all closed: finished).
 */
export function todoFromBeads(issues: unknown, who: string[], prev: BeadsMemory | null, now: number): { list: TodoList | null; memo: BeadsMemory } {
  const all = (Array.isArray(issues) ? issues : []).map(beadOf).filter((b): b is Bead => b !== null)
  const names = new Set(who.map((n) => n.trim().toLowerCase()).filter(Boolean))
  const mine = (b: Bead) => !!b.assignee && names.has(b.assignee.toLowerCase())
  const cur = all.filter((b) => b.status === 'in_progress' && !b.epic && mine(b)).sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0))[0]
  let parent: string | null = cur ? cur.parent : (prev?.parent ?? null)
  let steps: Bead[]
  if (cur && !cur.parent) {
    steps = all.filter((b) => mine(b) && !b.epic && b.status !== 'closed')
    parent = null
  } else if (parent) {
    steps = all.filter((b) => b.parent === parent && !b.epic)
  } else steps = []
  if (!steps.length) return { list: null, memo: { parent: null } }
  steps.sort((a, b) => byBeadId(a.id, b.id))
  const byId = new Map(all.map((b) => [b.id, b]))
  const began = Math.min(...steps.map((b) => b.started ?? Infinity))
  const now1 = steps.find((b) => b.status === 'in_progress')
  const finished = steps.every((b) => b.status === 'closed')
  const items: TodoItem[] = steps.slice(0, TODO_MAX).map((b) => {
    const open = b.blocks.map((id) => byId.get(id)).filter((x): x is Bead => !!x && x.status !== 'closed').map((x) => x.title)
    const added = Number.isFinite(began) && b.created !== null && b.created > began ? b.created : null
    return { id: b.id, text: b.title, state: BEAD_STATE[b.status], added, ...(open.length ? { blockedOn: open } : {}) }
  })
  void now
  return {
    list: { source: 'beads', items, nowSince: now1 ? (now1.started ?? now1.updated) : null, finishedAt: finished ? Math.max(...steps.map((b) => b.closed ?? b.updated ?? 0)) : null },
    memo: { parent }
  }
}
