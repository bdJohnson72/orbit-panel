// Who needs the person, decided once (P3, 2026-12-21). The worker builds snapshot.needs from these, and every reader (the scoreboard,
// the sky, the bots' amber ring, the Out working rail, the decide drawer, the header count, the second-screen tab) only reads that list. Before this
// each reader worked "needs you" out of the raw states for itself and they drifted (550f3a5, 34637f2 and three fixes on the second screen).
//   an agent  blocked or waiting (agents.list: "blocked and waiting both mean the agent needs a person")
//   a bot     one of its chat agents is blocked or waiting, or its folder workspace asks permission (liveOf); else, while no turn runs,
//             its last reply asked the person something and they have not opened its chats since (asked and unread)
//   an item   an Orca bot item that waits on the person (decide.ts waitsFromItems): the decide drawer's card
// One entry is one row of the decide drawer (1.5, waitingOn): a bot with an open item is counted by the item, not a second time by itself, so
// the header, scoreboard, star, drawer and status bar all show this list's length.
// An answer handed to its bot (2026-12-23) is not in the list: the person has done their part, and only the bot can record it on the item.
// When the bot has not moved the item on in time (handedOf) it is in the list again, because the person can press the answer in Orca.
// test/fixtures/needs-parity.json pins every case. The second-screen tab no longer has a mirror of this (P1, 2026-12-21): it serves this worker's
// own orbit.snapshot.
import type { Wait } from './decide.ts'

export type NeedReason = 'blocked' | 'waiting' | 'permission' | 'asked' | 'item'
/** One thing that waits on the person. id: an agent's key, 'bot:<id>', or 'item:<wait key>'. workspaceId: the agent's workspace (the
 * rail's workers match on it); botId: the bot, for a bot or an item. since: when the wait began, null when Orca does not say. terminalId: an
 * agent's terminal, only when it has one (the drawer row's Open chat focuses it). */
export type Need = { id: string; kind: 'agent' | 'bot' | 'item'; label: string; since: number | null; reason: NeedReason; workspaceId: string | null; botId: string | null; terminalId?: string | null }

/** An agent state that waits on a person. */
export const agentWaits = (state: string): state is 'blocked' | 'waiting' => state === 'blocked' || state === 'waiting'

type Row = { agents: { state: string; stateStartedAt: number }[]; status?: { state: string; unread?: boolean } | null }
export type LiveNeed = { reason: 'blocked' | 'waiting' | 'permission'; since: number | null }
/** A bot's folder workspaces: its oldest blocked or waiting agent, else a workspace that asks permission (no start time), else none. */
export function liveNeed(rows: Row[]): LiveNeed | null {
  let oldest: { state: 'blocked' | 'waiting'; stateStartedAt: number } | null = null
  for (const r of rows) for (const a of r.agents) if (agentWaits(a.state) && Number.isFinite(a.stateStartedAt) && (oldest === null || a.stateStartedAt < oldest.stateStartedAt)) oldest = { state: a.state, stateStartedAt: a.stateStartedAt }
  if (oldest) return { reason: oldest.state, since: oldest.stateStartedAt }
  return rows.some((r) => r.status?.state === 'permission') ? { reason: 'permission', since: null } : null
}

/** What a bot's live state says (bots.ts Live): needs-you with why, working, or idle; seen when every chat folder is read. */
type LiveLike = { state: 'needs-you' | 'working' | 'idle'; since: number | null; why?: 'blocked' | 'waiting' | 'permission'; seen?: true }
/** Whether a bot needs the person, and why: paused never; a live need always (opened chat or not); a running turn wins over a question it
 * asked before; a question only while unread (a missing unread flag is unknown, so red). */
export function botNeedOf(paused: boolean, live: LiveLike | undefined, asked: boolean, lastActivityAt: number | null): { reason: NeedReason; since: number | null } | null {
  if (paused) return null
  if (live?.state === 'needs-you') return { reason: live.why ?? 'waiting', since: live.since }
  if (live?.state === 'working') return null
  return asked && live?.seen !== true ? { reason: 'asked', since: lastActivityAt } : null
}

/** A bot body's entry (the body as bots.ts built it, with the live state it was built from), or null. */
export function botNeed(b: { id: string; name: string; state: string; asked: boolean; lastActivityAt: number | null }, live: LiveLike | undefined): Need | null {
  const n = botNeedOf(b.state === 'paused', live, b.asked, b.lastActivityAt)
  return n && { id: `bot:${b.id}`, kind: 'bot', label: b.name, since: n.since, reason: n.reason, workspaceId: null, botId: b.id }
}

/** An answered item whose bot has not moved it on. at: the press (of its last question). late: nobody took it in time. */
export type Handed = { at: number; late: boolean }
// Of the 26 answers taken by 2026-12-23 half were taken within half a minute, and the slowest first sign on an item came after 5 min 57 s.
export const TAKE_MS = 7 * 60_000
// A bot that writes on the item starts the wait again, but cannot put it off past this.
export const TAKE_MAX_MS = 15 * 60_000
/** Whether every question of an item was handed to its bot, and whether that went unanswered too long. sent: question index -> what went
 * out. The item's since is Orca's lastActivityAt, so a since after the press is the bot at work on the item. */
export function handedOf(w: Wait, sent: Record<string, { at: number }>, now: number): Handed | null {
  if (!w.questions.length || !w.questions.every((_, qi) => sent[String(qi)])) return null
  const at = Math.max(...w.questions.map((_, qi) => (sent[String(qi)] as { at: number }).at))
  return { at, late: now >= Math.min(Math.max(at, w.since) + TAKE_MS, at + TAKE_MAX_MS) }
}

/** A decide-drawer wait's entry. */
export const itemNeed = (w: Wait): Need => ({ id: `item:${w.key}`, kind: 'item', label: `${w.bot}: ${w.title}`, since: w.since, reason: 'item', workspaceId: null, botId: w.botId })

/** An agent's entry, or null; where is the project it is drawn in (empty by the sun). */
export function agentNeed(a: { key: string; workspaceId: string; terminalId?: string | null; state: string; since: number; title: string | null; task: string | null; agent: string }, where: string): Need | null {
  if (!agentWaits(a.state)) return null
  const label = (a.title || a.task || a.agent || 'agent') + (where ? ` · ${where}` : '')
  return { id: a.key, kind: 'agent', label, since: a.since, reason: a.state, workspaceId: a.workspaceId, botId: null, ...(a.terminalId ? { terminalId: a.terminalId } : {}) }
}

/** The list as posted: one entry per drawer row that waits. A bot's own need counts only while it has no open item (its item says it). With a
 * handed item, what the bot asked in its chat before the press went with the answer; what it asked after, or a live need, is its own.
 * Oldest first; no start time last; ties by id. */
export function waitingOn(asks: Need[], items: (Wait & { handed?: Handed | null })[]): Need[] {
  const open = items.filter((w) => !w.handed || w.handed.late)
  const held = new Set(open.map((w) => w.botId))
  const answered = new Map<string, number>()
  for (const w of items) if (w.handed) answered.set(w.botId, Math.max(answered.get(w.botId) ?? 0, w.handed.at))
  const own = (n: Need): boolean => !held.has(n.botId as string) && !(n.reason === 'asked' && (n.since ?? 0) <= (answered.get(n.botId as string) ?? -1))
  const at = (n: Need): number => n.since ?? Infinity
  return [...asks.filter((n) => n.kind !== 'bot' || own(n)), ...open.map(itemNeed)].sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b)) || a.id.localeCompare(b.id))
}

type SkyAgent = Parameters<typeof agentNeed>[0]
type Sky = { sunAgent?: SkyAgent | null; inner?: { agents: SkyAgent[] }[]; planets?: { name: string; moons: { agents: SkyAgent[] }[] }[]; bots?: { id: string; name: string; state: string; since: number | null }[]; decide?: { on?: boolean; items?: (Wait & { handed?: Handed | null })[] } }
/** The needs of a sky that was written by hand, not built (the dev previews, headless shots and panel test fixtures): its drawn agents by
 * state, a bot drawn needs-you as a question asked from its since, and the decide drawer's items. The worker's build is the real one. */
export function skyNeeds(s: Sky): Need[] {
  const agents = [
    ...[s.sunAgent ?? null, ...(s.inner ?? []).flatMap((m) => m.agents)].map((a) => a && agentNeed(a, '')),
    ...(s.planets ?? []).flatMap((p) => p.moons.flatMap((m) => m.agents.map((a) => agentNeed(a, p.name))))
  ]
  const bots = (s.bots ?? []).map((b) => (b.state === 'needs-you' ? botNeed({ ...b, state: 'idle', asked: true, lastActivityAt: b.since }, undefined) : null))
  const items = s.decide && s.decide.on !== false ? (s.decide.items ?? []) : []
  return waitingOn([...agents, ...bots].filter((n): n is Need => n !== null), items)
}
