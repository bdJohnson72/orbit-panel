// Orca bots as bodies in the sky (the `bots` setting, on by default). Pure: the CLI's JSON text goes in, bodies come out, so
// test/bots.test.ts runs it with no Orca and no CLI. src/sources.ts runs the CLI; this file never does.
//
// What `orca bot list --json` and `orca bot chats --bot <name> --json` report (read from their --help and a real call):
//   list:  { ok, result: { bots: [{ id, name, agent, paused, linked, specialty, chats: { count, home } }], unreachable: [...] } }
//   chats: { ok, result: { bot, chats: [{ id, title, lastActivityAt, lastAsked, lastSaid, home, self, closed }] } }
// The CLI reports no working or waiting flag, and a chat's lastActivityAt is when a message was last sent, not whether a turn is running
// (2026-12-13: one bot's stayed put for minutes while Orca showed it working). So the state comes from Orca itself: each bot's chats run
// in a folder workspace of its own (mapping.ts isBotWorkspace), and the mod API reports that workspace's agents and status:
//   agents.list:    state working | blocked | waiting | done; "blocked and waiting both mean the agent needs a person"
//                   (.orca/types/orca-host/index.d.ts:134)
//   workspace.list: status.state working | permission | done | active | inactive (same file :167)
// liveOf reads those into needs-you / working / idle; `paused` is still the CLI's own flag and wins. A bot whose folder workspace
// Orca does not list is idle.
// "Asked a question in prose and stopped" is a finished turn (done) in Orca, so it is read from the chat itself: `orca agent read <chat>
// --json` ("Reads the conversation ... a chat's history ... reading never starts it", from its --help; a bot's chat id is the Orca session
// id it takes). parseAsked says yes when the turn is over and the newest message is the bot's and has a red-marker line with a question
// mark, a "waiting on you" line, or ends with a question; it says no once a person's message is newer. (`orca bot chats` lastSaid is cut at 200 characters
// from the start, and a red line comes at the end, so it cannot say this.)
// A question counts only while it is unread: workspace.list status.unread (index.d.ts:167) is false on every folder workspace of the bot once
// the person has opened its chats, and then the bot is calm (liveOf `seen`, used by stateOf on the idle branch only). The bot's next turn
// raises unread again. Blocked, waiting and permission are red whether or not the chat was opened.
//
// Privacy: a chat row carries what the bot was asked and said. Only the newest activity time and one chat id leave parseChats, and
// only a yes or no leaves parseAsked.

export const STATION_MIN_CHATS = 2 // one chat = a satellite; more = a station
const PURPOSE_MAX = 200

export type BotState = 'needs-you' | 'working' | 'idle' | 'paused'
export type RawBot = { id: string; name: string; agent: string; paused: boolean; purpose: string; chats: number }
import type { Sub } from './subagents.ts'
import type { TodoList } from './todos.ts'

// chat = the one a click opens; asked = parseAsked of that chat; workers = the Orca workers it started (subagents.ts workersFromItems)
export type ChatFacts = { lastActivityAt: number | null; chat: string | null; asked?: boolean; workers?: Sub[] }
export type BotBody = {
  id: string
  name: string
  kind: 'station' | 'satellite'
  agent: string
  purpose: string
  chats: number
  lastActivityAt: number | null
  state: BotState
  asked: boolean // its last turn ended asking a person something (parseAsked)
  since: number | null // when the current needs-you or working state began (Orca's stateStartedAt), for the elapsed time
  chat: string | null
  workers: Sub[] // Orca workers it started that are running or just ended (from the CLI poll)
  subs: Sub[] // what the sky draws round it: those workers and the Claude Code subagents of its chat sessions (set on each build)
  offSky?: OffSky[] // its workers in worktrees the sky does not draw (offSkyOf): rail rows only
  astronauts?: Astronaut[] // its workers joined to the project they work in (astronautsOf, set on each build); the sky draws each once, there
  projects: BotProject[] // the projects it is bound to (bot.json skillProjects), in order; name and planet are filled on each build (boundProjects)
}

// ---------------------------------------------------------------- astronauts (Designer round 3 C, 2026-12-16)
// A worker a bot started is an astronaut on a tether out of the bot, floating by the planet of the project its worktree is in. The join:
// the worker's dispatch id -> its workspace (worker-list's "<repo id>::<path>", Sub.workspace) -> the workspace.list row with that id or
// path -> where the sky draws that workspace (a planet, the sun, or nowhere) and the agents Orca lists in it (their state, and the
// terminal a click focuses). A worker with no workspace, or one in a workspace the sky does not draw, is no astronaut: it stays a moon.
export type AstroState = 'working' | 'needs-you' | 'done'
// progressAt (the slack cable, 2026-12-19): the newest sign the worker moved, for "stuck" (no progress for the gear's "Stuck after" while
// working). The plugin API gives no output time per terminal, `orca bot work list` and `worker-list` carry no note or activity time, and
// a worktree's own lastActivityAt did not move while its worker ran (checked 2026-12-19). What moves is the worker's Claude Code session
// transcript: every message and tool call is written to it, so its mtime (a stat; the file is never read) is the progress signal, with
// the agent's status change time (agents.list stateStartedAt) and the dispatch start as floors. A dispatched worker runs as a chat whose
// Orca session id names no transcript (seen 2026-12-19), so the worker also stats its worktree's Claude project folder (the home's
// activeAt, sources.ts folderActiveAt). An agent with no transcript found (Codex) falls back to the floors only.
export type Astronaut = { id: string; label: string; state: AstroState; since: number; progressAt: number; workspaceId: string; planet: string; project: string; terminalId: string | null; todo?: TodoList | null }
/** One workspace as the build placed it: planet is the panel body id ('p:<id>', or 'sun'), null when it is not drawn. An agent's since is
 * its stateStartedAt and activeAt its session transcript's mtime (null when not found); the home's activeAt is the newest transcript in
 * its folder's Claude Code project folder (sources.ts folderActiveAt), which a chat worker's session id cannot find. */
export type WsHome = { id: string; path: string; planet: string | null; project: string; activeAt?: number | null; agents: { state: string; terminalId: string | null; since?: number; activeAt?: number | null; todo?: TodoList | null }[] }

export const pathOf = (ws: string): string => {
  const i = ws.indexOf('::')
  return i >= 0 ? ws.slice(i + 2) : ws
}
/** The home a worker's workspace is: worker-list's "<repo id>::<path>" is the workspace.list id, or else its path. */
export const homeOf = <H extends { id: string; path: string }>(ws: string, homes: H[]): H | undefined => {
  const path = pathOf(ws)
  return homes.find((w) => w.id === ws) ?? homes.find((w) => !!path && w.path === path)
}
function walkerOf(x: Sub, h: WsHome): Omit<Astronaut, 'planet'> {
  const need = h.agents.find((a) => a.state === 'blocked' || a.state === 'waiting')
  const state: AstroState = x.state === 'finished' ? 'done' : need ? 'needs-you' : 'working'
  const terminalId = (need ?? h.agents.find((a) => a.terminalId))?.terminalId ?? null
  const progressAt = Math.max(x.since, h.activeAt ?? 0, ...h.agents.flatMap((a) => [a.since ?? 0, a.activeAt ?? 0]))
  // its to-do list (src/todos.ts): the list of the agent in its worktree that keeps one, the one needing the person first
  const todo = (need?.todo ? need : h.agents.find((a) => a.todo))?.todo ?? null
  return { id: x.id, label: x.label, state, since: x.since, progressAt, workspaceId: h.id, project: h.project, terminalId, todo }
}
/** A bot's workers as astronauts, in the order of its subs (working first). needs-you when an agent in the worktree is blocked or waiting. */
export function astronautsOf(subs: Sub[], homes: WsHome[]): Astronaut[] {
  const out: Astronaut[] = []
  for (const x of subs) {
    if (x.kind !== 'worker' || !x.workspace) continue
    const h = homeOf(x.workspace, homes)
    if (!h || !h.planet) continue
    out.push({ ...walkerOf(x, h), planet: h.planet })
  }
  return out
}
// A worker in a worktree the sky does not draw (its project hidden in Orca's sidebar or unchecked in Orbit; the Beads trial of
// 2026-12-21) is no astronaut and no planet appears for it, but the rail still names it, with its to-do beads: bots[].offSky, the
// astronaut's shape with planet null and project the hidden project's name.
export type OffSky = Omit<Astronaut, 'planet'> & { planet: null }
export function offSkyOf(subs: Sub[], homes: WsHome[]): OffSky[] {
  const out: OffSky[] = []
  for (const x of subs) {
    if (x.kind !== 'worker' || !x.workspace) continue
    const h = homeOf(x.workspace, homes)
    if (!h || h.planet) continue
    out.push({ ...walkerOf(x, h), planet: null })
  }
  return out
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string }

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

/** The CLI's `{ ok, result }` envelope, or why it is not one. */
function envelope(stdout: string): Parsed<Record<string, unknown>> {
  let j: unknown
  try {
    j = JSON.parse(stdout)
  } catch {
    return { ok: false, error: 'the CLI did not print JSON' }
  }
  const o = obj(j)
  if (!o) return { ok: false, error: 'the CLI printed JSON of an unexpected shape' }
  if (o.ok === false) return { ok: false, error: `the CLI refused: ${str(obj(o.error)?.message).slice(0, 120) || 'no reason given'}` }
  const result = obj(o.result)
  return result ? { ok: true, value: result } : { ok: false, error: 'the CLI printed JSON of an unexpected shape' }
}

export function parseBotList(stdout: string): Parsed<{ bots: RawBot[]; unreachable: number }> {
  const e = envelope(stdout)
  if (!e.ok) return e
  if (!Array.isArray(e.value.bots)) return { ok: false, error: 'the CLI printed JSON of an unexpected shape' }
  const bots: RawBot[] = []
  for (const x of e.value.bots) {
    const b = obj(x)
    const id = str(b?.id)
    const name = str(b?.name)
    if (!b || !id || !name) continue // a row with no id or name cannot be drawn or opened
    const n = Number(obj(b.chats)?.count)
    bots.push({ id, name, agent: str(b.agent) || 'agent', paused: b.paused === true, purpose: str(b.specialty).slice(0, PURPOSE_MAX), chats: Number.isFinite(n) && n > 0 ? Math.floor(n) : 0 })
  }
  return { ok: true, value: { bots, unreachable: Array.isArray(e.value.unreachable) ? e.value.unreachable.length : 0 } }
}

/** From one bot's chats: the newest activity time, and the chat a click opens (its home chat, else the newest open one). */
export function parseChats(stdout: string): Parsed<ChatFacts> {
  const e = envelope(stdout)
  if (!e.ok) return e
  if (!Array.isArray(e.value.chats)) return { ok: false, error: 'the CLI printed JSON of an unexpected shape' }
  let last: number | null = null
  let newest: { id: string; at: number } | null = null
  let home: string | null = null
  for (const x of e.value.chats) {
    const c = obj(x)
    const id = str(c?.id)
    if (!c || !id || c.closed === true) continue
    const at = typeof c.lastActivityAt === 'number' && Number.isFinite(c.lastActivityAt) ? c.lastActivityAt : null
    if (at !== null && (last === null || at > last)) last = at
    if (c.home === true && !home) home = id
    if (!newest || (at ?? -Infinity) > newest.at) newest = { id, at: at ?? -Infinity }
  }
  return { ok: true, value: { lastActivityAt: last, chat: home ?? newest?.id ?? null } }
}

const RED = '\u{1F534}'
const YELLOW = '\u{1F7E1}'
/** One line with its list bullet, number or bold opener taken off. */
const bare = (line: string): string => line.trim().replace(/^(?:[-*\u2022>|]\s*|\d+[.)]\s*)+/, '').replace(/^\*\*/, '').trim()
/** Does this message ask the person something: a red-marker line that holds a question, a "waiting on you" line, or a question at its end.
 * A red line with no question mark is not an ask: many bots use a red circle for an error or a failed check. */
export function asksPerson(text: string): boolean {
  const lines = text.split('\n').map(bare).filter(Boolean)
  if (lines.some((l) => (l.startsWith(RED) && l.includes('?')) || (l.startsWith(YELLOW) && /waiting on you/i.test(l)))) return true
  const lastLine = lines[lines.length - 1] ?? ''
  return /\?[*_)`"'\u201d\s]*$/.test(lastLine)
}
/** From `orca agent read <chat> --json`: did the bot's last turn end asking the person something, with no newer message from them. */
export function parseAsked(stdout: string): Parsed<boolean> {
  const e = envelope(stdout)
  if (!e.ok) return e
  if (e.value.state === 'working') return { ok: true, value: false } // mid-turn: the bot is not waiting yet
  if (!Array.isArray(e.value.entries)) return { ok: false, error: 'the CLI printed JSON of an unexpected shape' }
  for (let i = e.value.entries.length - 1; i >= 0; i--) {
    const m = obj(e.value.entries[i])
    if (!m || m.kind !== 'message' || (m.role !== 'assistant' && m.role !== 'user')) continue // tools and system lines do not count
    return { ok: true, value: m.role === 'assistant' && typeof m.text === 'string' && asksPerson(m.text) }
  }
  return { ok: true, value: false }
}

/** A command that prints nothing but `{ ok }` (the chat-open call): did the CLI say it worked. */
export function parseDone(stdout: string): Parsed<true> {
  let j: unknown
  try {
    j = JSON.parse(stdout)
  } catch {
    return { ok: false, error: 'the CLI did not print JSON' }
  }
  if (obj(j)?.ok === true) return { ok: true, value: true } // the shape of `result` is not read: a success is `ok: true` on its own
  const e = envelope(stdout) // anything else: the same wording the other parsers give
  return e.ok ? { ok: false, error: 'the CLI did not say it worked' } : e
}

// ---------------------------------------------------------------- where a bot belongs (Orbit 1.2, concept 2 "Docked at home", 2026-12-18)
// Orca's bot settings write a bot's bound projects to its own bot.json as skillProjects, a list of project ids. No plugin host call reads
// bots and `orca bot list --json` does not carry it (both checked 2026-12-18 on Orca 1.4.313), so src/sources.ts readBindings reads the
// bot.json files. Only the id and skillProjects leave parseBotJson: the rest of the file (members, avatar) is never kept.
export function parseBotJson(text: string): { id: string; projects: string[] } | null {
  let j: unknown
  try {
    j = JSON.parse(text)
  } catch {
    return null
  }
  const o = obj(j)
  const id = str(o?.id)
  if (!o || !id) return null
  const projects: string[] = []
  for (const p of Array.isArray(o.skillProjects) ? o.skillProjects : []) {
    const v = str(p)
    if (v && !projects.includes(v)) projects.push(v)
  }
  return { id, projects }
}
/** A bound project as the snapshot posts it: planet is the body the panel draws it as ('p:<id>' or 'sun'), null when it is not drawn
 * (hidden in Orca's sidebar, unchecked in Orbit, or no longer a project). The panel docks a bot at its first project with a planet. */
export type BotProject = { id: string; name: string; planet: string | null }
export function boundProjects(ids: string[], all: { id: string; name: string }[], planetOf: (id: string) => string | null): BotProject[] {
  return ids.map((id) => ({ id, name: all.find((p) => p.id === id)?.name ?? '', planet: planetOf(id) }))
}

/** What Orca reports for one bot's folder workspace: its agents (agents.list) and its status (workspace.list). */
export type LiveRow = { agents: { state: string; stateStartedAt: number }[]; status?: { state: string; unread?: boolean } | null }
// seen: Orca says the person has opened this bot's chats since its last turn ended (workspace.list status.unread === false on every
// folder workspace of the bot; orca-host/index.d.ts:167). It is only ever present as true: no status, or unread, is "unknown", not "seen".
export type Live = { state: 'needs-you' | 'working' | 'idle'; since: number | null; seen?: true }

/** needs-you if any agent is blocked or waiting or the workspace asks permission; else working if any agent works; else idle. */
export function liveOf(rows: LiveRow[]): Live {
  const pick = (want: (s: string) => boolean): number | null => {
    let at: number | null = null
    for (const r of rows) for (const a of r.agents) if (want(a.state) && Number.isFinite(a.stateStartedAt) && (at === null || a.stateStartedAt < at)) at = a.stateStartedAt
    return at
  }
  const seen = rows.length > 0 && rows.every((r) => r.status?.unread === false) ? ({ seen: true } as const) : {}
  const need = pick((s) => s === 'blocked' || s === 'waiting')
  if (need !== null || rows.some((r) => r.status?.state === 'permission')) return { state: 'needs-you', since: need, ...seen }
  const work = pick((s) => s === 'working')
  if (work !== null || rows.some((r) => r.status?.state === 'working')) return { state: 'working', since: work, ...seen }
  return { state: 'idle', since: null, ...seen }
}

/** The bot a folder workspace belongs to: its name is the bot's name (its folder is not: a bot named Scout may live in scout-2). */
export const botKey = (name: string): string => name.trim().toLowerCase()

export function stateOf(paused: boolean, live: Live | undefined, asked = false): BotState {
  if (paused) return 'paused'
  const s = live?.state ?? 'idle'
  // A chat question is needs-you while it is unread: once Orca says the person has opened the bot's chats (live.seen), they have seen
  // it and it is no longer red; the bot's next question ends a new turn, Orca marks the workspace unread again, and it is red again.
  // Only this branch reads `seen`: blocked, waiting and permission (live.state) stay red whether or not the chat was opened, and a
  // running turn wins over a question it asked before.
  return s === 'idle' && asked && live?.seen !== true ? 'needs-you' : s
}
/** The state and when it began: Orca's start time for a live state, the chat's last message time for a question asked. */
function settle(paused: boolean, live: Live | undefined, asked: boolean, lastActivityAt: number | null): [BotState, number | null] {
  const state = stateOf(paused, live, asked)
  if (state === 'paused' || state === 'idle') return [state, null]
  return [state, live && live.state !== 'idle' ? live.since : lastActivityAt]
}

/** `facts` maps a bot id to what its chats showed; a bot whose chats could not be read has no entry and has no chat to open. */
export function botBodies(bots: RawBot[], facts: Map<string, ChatFacts>, live: Map<string, Live> = new Map(), bindings: Map<string, string[]> = new Map()): BotBody[] {
  return bots
    .map((b): BotBody => {
      const f = facts.get(b.id)
      const l = live.get(botKey(b.name))
      const asked = f?.asked === true
      const at = f?.lastActivityAt ?? null
      const [state, since] = settle(b.paused, l, asked, at)
      return { id: b.id, name: b.name, kind: b.chats >= STATION_MIN_CHATS ? 'station' : 'satellite', agent: b.agent, purpose: b.purpose, chats: b.chats, lastActivityAt: at, state, asked, since, chat: f?.chat ?? null, workers: f?.workers ?? [], subs: f?.workers ?? [], projects: (bindings.get(b.id) ?? []).map((id) => ({ id, name: '', planet: null })) }
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}

/** The cached bodies (read on the slow CLI poll) with the state Orca reports now: a snapshot calls this on every build. */
export function withLive(bodies: BotBody[], live: Map<string, Live>): BotBody[] {
  return bodies.map((b) => {
    if (b.state === 'paused') return b
    const [state, since] = settle(false, live.get(botKey(b.name)), b.asked, b.lastActivityAt)
    return { ...b, state, since }
  })
}
