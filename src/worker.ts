// Orbit worker. The panel only draws: this file reads the Orca plugin API (D2: project.list,
// workspace.list, agents.list, agent.status.changed, workspace.*), builds one snapshot and posts
// it. It also lists each live agent session's subagents folder (src/subagents.ts: a stat of each file and the small meta.json, never
// a transcript), so the subagents an agent or bot started orbit it. The `bots` setting (on unless switched off) runs the orca CLI
// (src/sources.ts).
import type { OrcaWorkerApi } from 'orca/worker'

import { parseCenter, sameTitle, sunLabel, sunSpec } from './center.ts'
import { mergeConfig, STUCK_AFTER_MIN, type Config } from './config.ts'
import { applyVisibility, projectChoices, type ProjectChoice } from './filter.ts'
import { isBotWorkspace, placeWorkspace, planetForProject } from './mapping.ts'
import { astronautsOf, botKey, boundProjects, homeOf, liveOf, offSkyOf, withLive } from './bots.ts'
import type { Astronaut, BotBody, Live, LiveRow, WsHome } from './bots.ts'
import { checkFresh, choiceKey, choiceMessage, notifyStep, sendArgs, sortWaits, statusText } from './decide.ts'
import type { NotifyState, Wait } from './decide.ts'
import { agentNeed, botNeed, handedOf, waitingOn, skyNeeds, type Handed, type Need } from './needs.ts'
import { CLI_BINS, beadsAdapter, beadsSetup, claudeAccounts, claudeTasksAdapter, execCli, findTranscript, folderActiveAt, openBotChat, openBotItem, readAsked, readBots, readSubagents, readWorkerHomes, stampOf } from './sources.ts'
import { sortSubs } from './subagents.ts'
import { openFinishes } from './finishes.ts'
import type { SeenAgent } from './finishes.ts'
import { openHistory } from './history.ts'
import type { HistorySummary, Ref } from './history.ts'
import { openOrbits } from './orbits.ts'
import type { OrbitOrder } from './orbits.ts'
import { AWAY_LOG_MS, AWAY_MS, awayLines, changes, rowsOf } from './away.ts'
import type { AwayCard, AwayEvent, AwayRow } from './away.ts'
import type { Sub } from './subagents.ts'
import { applySwitch, askSwitch, claudeRows } from './claude-switch.ts'
import type { Account, Added } from './claude-switch.ts'
import type { TodoAdapter, TodoAgent, TodoList } from './todos.ts'
import type { BotRead, ClosedReads, Exec } from './sources.ts'

const DONE_FADE_MS = 10 * 60 * 1000 // D9: a done agent fades over 10 min, then is not drawn
const OUTCOME_KEEP_MS = 3 * 60 * 60 * 1000
const FETCH_CONCURRENCY = 5
const DEBOUNCE_MS = 400
const BOT_POLL_MS = 45 * 1000 // how often the orca CLI is asked about bots (never faster than BOT_POLL_MIN_MS)
const BOT_POLL_MIN_MS = 30 * 1000
const ABSENT_RETRY_MS = 10 * 60 * 1000 // no orca CLI, or one with no `bot list`: ask again this often, not every poll
const NO_BOTS_NOTE = 'No Orca bots on this computer.'
// A bot's chats are chat sessions; agent.status.changed is documented for terminal panes (orca-host index.d.ts:314), so an open panel
// re-reads the bot folders' agents on this timer too (agents.list on those folders only, no CLI), and never shows a stale bot state.
const BOT_STATE_MS = 15 * 1000
// Subagents change no Orca state, so their folders are re-listed on this timer; a change posts a new snapshot.
const SUBS_MS = 10 * 1000
const SUBS_SESSION_MS = 6 * 60 * 60 * 1000 // a session done longer than this is not looked at (a background subagent outlives its parent's turn)

type State = 'working' | 'blocked' | 'waiting' | 'done'
type Outcome = 'success' | 'failure' | 'cancellation' | 'superseded' | 'interruption' | 'unconfirmed'
type RawAgent = {
  terminalId: string | null
  title: string | null
  agent: string | null
  state: State
  stateStartedAt: number
  sessionId?: string | null
  task?: { title: string } | null
}
type OrbitAgent = {
  key: string
  workspaceId: string
  terminalId: string | null
  sessionId: string | null
  agent: string
  state: State
  since: number
  title: string | null
  phase: string | null
  task: string | null
  outcome: Outcome | null
  subs: Sub[] // its Claude Code subagents: running ones, and ones that just finished (src/subagents.ts)
  todo: TodoList | null // its own to-do list (src/todos.ts, an optional adapter); null when it keeps none
}
type OrbitMoon = { id: string; name: string; branch: string | null; agents: OrbitAgent[] }
type OrbitPlanet = { id: string; name: string; moons: OrbitMoon[]; live: boolean }
// What sits in the middle (the `center` setting): the panel draws `label`, and draws nothing when mode is 'none'.
type SunInfo = { mode: 'agent' | 'project' | 'none'; label: string; project: string }
type OrbitSnapshot = {
  at: number
  sun: SunInfo
  sunAgent: OrbitAgent | null // the agent that lights the sun, when there is one
  inner: OrbitMoon[] // the sun project's worktrees: inner moons around the sun
  planets: OrbitPlanet[]
  orbits: OrbitOrder // today's order of the projects, most used first (src/orbits.ts): which orbit each planet is on
  bots: BotBody[] // Orca bots (the `bots` setting): stations and satellites on their own ring; empty when the setting is off or the CLI is not there
  needs: Need[] // who waits on the person, decided once (src/needs.ts): every reader counts and colours from this alone
  notes: string[] // truncation and other honest caveats
  projects: ProjectChoice[] // every sidebar project, for the control panel's checkboxes
  decide: DecidePayload // the decide-now drawer (Orbit 1.3): what waits on the person, oldest first
  history: HistorySummary | null // the lifetime counts (src/history.ts); null when nothing is recorded and nothing is wrong
  sources: { down: string | null } // a data source that stopped answering, in words; null while every source answers
  settings: { center: string; centerLabel: string; centerHidden: boolean; bots: boolean; botsNote: string; tilt: number; scenery: boolean; dusk: boolean; labelSize: 'small' | 'default' | 'large'; sky: 'auto' | 'light' | 'dark'; stuckAfter: number }
}

// One wait as the drawer shows it: sent = question index -> what went out;
// handed = every question went out and the bot has not moved the item on (needs.ts handedOf decides whether that waits on the person);
// note = why the last click sent nothing. readOnly: the panel shows no buttons that act (the second screen's shim sets it).
type DecideItem = Wait & { sent: Record<string, { label: string; at: number }>; handed: Handed | null; note: string | null }
type DecidePayload = { on: boolean; items: DecideItem[]; readOnly: boolean }
type ChooseResult = { mode: 'sent' | 'already' | 'stale' | 'failed' | 'gone' | 'off'; message: string; sent?: { label: string; at: number } }

/** An agent the sky does not draw (outside any project, or a worker's worktree in a hidden project): its needs entry, keyed as a drawn one. */
function pushAgentNeed(out: Need[], a: RawAgent, wsId: string, idx: number, where: string): void {
  const n = agentNeed({ key: a.sessionId ?? `${wsId}:${a.terminalId ?? 'x'}:${idx}`, workspaceId: wsId, terminalId: a.terminalId, state: a.state, since: a.stateStartedAt, title: a.title, task: a.task?.title ?? null, agent: a.agent ?? 'agent' }, where)
  if (n) out.push(n)
}

/** "Testing · ABC-123" -> "Testing". Claude Code's own titles carry no " · ", so no phase. */
function phaseOf(title: string | null): string | null {
  if (!title) return null
  const i = title.indexOf(' · ')
  if (i < 1) return null
  const left = title.slice(0, i).trim()
  return left.length > 0 && left.length <= 24 ? left : null
}

const hhmm = (ms: number): string => {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

let botTimer: ReturnType<typeof setInterval> | null = null
let botStateTimer: ReturnType<typeof setInterval> | null = null
let subsTimer: ReturnType<typeof setInterval> | null = null
let notifyTimer: ReturnType<typeof setTimeout> | null = null
export function deactivate(): void {
  if (notifyTimer) clearTimeout(notifyTimer)
  if (subsTimer) clearInterval(subsTimer)
  if (botTimer) clearInterval(botTimer)
  if (botStateTimer) clearInterval(botStateTimer)
}

// Test seams. Orca calls activate(orca) with no second argument; a test passes a fake CLI runner (and where to look for the CLI).
export type WorkerDeps = { now?: () => number; botsDir?: string; botExec?: Exec; botBins?: string[]; botPollMs?: number; botStateMs?: number; findTranscript?: (sessionId: string) => Promise<string | null>; subsMs?: number; projectRoots?: string[]; tasksRoots?: string[]; todoAdapters?: TodoAdapter[]; claudeAccounts?: () => Promise<Account[]>; bdBin?: string | null; bdExec?: Exec }

export default function activate(orca: OrcaWorkerApi, deps?: WorkerDeps): void {
  const dp: WorkerDeps = deps && typeof deps === 'object' ? deps : {}
  const clock = dp.now ?? Date.now
  const agentCache = new Map<string, RawAgent[]>()
  const dirty = new Set<string>()
  let fullDirty = true
  let outcomes: Record<string, { outcome: Outcome; at: number }> = {}
  let outcomesLoaded: Promise<void> | null = null
  let asks: Need[] = [] // the last build's waiting agents and bots, before a bot is joined to its own items (needs.ts waitingOn)
  let last: OrbitSnapshot | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let building: Promise<OrbitSnapshot> | null = null
  let botWsIds: string[] = [] // the bot folder workspaces the last build saw (the bot state timer re-reads their agents)
  // Each live session's subagents, by Orca's sessionId (what agent.resume takes, which is the transcript's own id).
  const subCache = new Map<string, Sub[]>()
  let subSessions: string[] = [] // the sessions the last build looked at
  const findT = dp.findTranscript ?? findTranscript
  // Each live session's transcript mtime (a stat, never a read): the progress signal for a bot's workers (bots.ts progressAt, "stuck").
  const activeAt = new Map<string, number>()
  // ...and, for a chat worker whose Orca session id names no transcript, the newest transcript in its worktree's Claude Code project
  // folder (sources.ts folderActiveAt), by worktree path, re-read at most every SUBS_MS.
  const folderAt = new Map<string, { at: number | null; read: number }>()
  let workerPaths: string[] = []
  const readFolders = async (paths: string[], now: number): Promise<void> => {
    await mapLimit(paths.filter((p) => !folderAt.has(p) || now - (folderAt.get(p) as { read: number }).read >= (dp.subsMs ?? SUBS_MS)), async (p) => {
      folderAt.set(p, { at: await folderActiveAt(p, dp.projectRoots).catch(() => null), read: now })
    })
  }
  const readSubsOf = async (id: string, now: number): Promise<Sub[]> => {
    const path = await findT(id)
    if (!path) return []
    const st = await stampOf(path)
    if (st) activeAt.set(id, st.mtimeMs)
    return readSubagents(path, now)
  }
  const sessionsOf = (agents: RawAgent[], now: number): string[] =>
    agents.filter((a) => a.sessionId && (a.state !== 'done' || now - a.stateStartedAt < SUBS_SESSION_MS)).map((a) => a.sessionId as string)
  const subsOf = (id: string | null | undefined): Sub[] => (id ? (subCache.get(id) ?? []) : [])
  // Each live session's to-do list (src/todos.ts), read on the same timer as its subagents. The first adapter with a list wins; Claude
  // Beads first (when bd and a store are there), then Claude Code's task files.
  const todoAdapters: TodoAdapter[] = dp.todoAdapters ?? [beadsAdapter({ bin: dp.bdBin, exec: dp.bdExec, on: () => config.beads !== false, stores: () => config.beadsStores ?? [] }), claudeTasksAdapter(dp.tasksRoots)]
  const todoCache = new Map<string, TodoList | null>()
  const todoWho = new Map<string, TodoAgent>() // by session: where it runs and its names (set on each build)
  const readTodoOf = async (id: string, now: number): Promise<TodoList | null> => {
    const who = todoWho.get(id) ?? { sessionId: id, path: null, names: [] }
    for (const ad of todoAdapters) {
      const l = await ad.read(who, now).catch(() => null)
      if (l) return l
    }
    return null
  }
  const todoOf = (id: string | null | undefined): TodoList | null => (id ? (todoCache.get(id) ?? null) : null)


  // ---------------------------------------------------------------- settings (the `config` key in storage)
  let config: Config = {}
  let configLoaded: Promise<void> | null = null
  const loadConfig = (): Promise<void> => {
    configLoaded ??= Promise.all([orca.storage.get('config'), orca.storage.get('decide.sent'), orca.storage.get('decide.told')]).then(([v, ds, dt]) => {
      // The decide drawer's sent register: a restart must never send the same choice again.
      if (ds && typeof ds === 'object' && !Array.isArray(ds)) for (const [k, val] of Object.entries(ds as Record<string, { label: string; at: number }>)) decideSent.set(k, val)
      notify.told = Array.isArray(dt) ? (dt as string[]) : null
      if (v && typeof v === 'object' && !Array.isArray(v)) config = v as Config
    })
    return configLoaded
  }
  // Dev only (orbit.config.set {previewAgents: n}): pads the sun's first worktree and the first planet's first worktree with
  // n fake working agents, to look at how bodies grow. Never set outside a screenshot.
  // Dev only (orbit.config.set {previewBots: {"<bot name>": "working" | "needs-you"}}): shows those bots in that state, started four
  // minutes ago, to shoot the look while no bot is in it. Never set outside a screenshot.
  // An entry with workers ({ state, workers: n, project }) also gives that bot n fake working astronauts by that project's planet (by name;
  // empty or unknown: the first planet with agents, else the first planet), so one shot shows a bot at work with its workers.
  function padded(s0: OrbitSnapshot): OrbitSnapshot {
    const pb = config.previewBots
    const t = Date.now()
    const fakeAstros = (botId: string, n: number, project: string): { astronauts: Astronaut[]; workers: Sub[] } => {
      const p = s0.planets.find((q) => !!project && sameTitle(q.name, project)) ?? s0.planets.find((q) => q.moons.length > 0) ?? s0.planets[0]
      if (!p || n <= 0) return { astronauts: [], workers: [] }
      const ids = Array.from({ length: n }, (_, i) => `preview-${botId}-w${i}`)
      return {
        astronauts: ids.map((id, i): Astronaut => ({ id, label: `preview worker ${i + 1}`, state: 'working', since: t - (i + 2) * 60_000, progressAt: t - 60_000, workspaceId: `preview-ws-${id}`, planet: `p:${p.id}`, project: p.name, terminalId: null })),
        workers: ids.map((id, i): Sub => ({ id, label: `preview worker ${i + 1}`, state: 'working', since: t - (i + 2) * 60_000, kind: 'worker' }))
      }
    }
    const preview = (b: BotBody): BotBody => {
      const v = pb?.[b.name]
      if (!v) return b
      if (typeof v === 'string') return { ...b, state: v, since: t - 4 * 60_000 }
      const f = fakeAstros(b.id, v.workers, v.project)
      return { ...b, state: v.state, since: v.state === 'idle' ? null : t - 4 * 60_000, astronauts: [...(b.astronauts ?? []), ...f.astronauts], workers: [...b.workers, ...f.workers], subs: sortSubs([...b.subs, ...f.workers]) }
    }
    let s = pb ? { ...s0, bots: s0.bots.map(preview) } : s0
    // a previewed bot's needs entry follows its previewed state (needs-you: a question asked, unread, from its preview start)
    if (pb) s = { ...s, needs: [...s.needs.filter((n) => n.kind !== 'bot' || !s0.bots.some((b) => pb[b.name] && n.botId === b.id)), ...skyNeeds({ bots: s.bots.filter((b) => pb[b.name]) })] }
    if (config.previewSubagents) s = previewSubs(s, config.previewSubagents.n, config.previewSubagents.bot)
    const n = Math.min(40, Math.floor(config.previewAgents ?? 0))
    if (n <= 0) return s
    const fake = (m: OrbitMoon): OrbitMoon => ({
      ...m,
      agents: [...m.agents, ...Array.from({ length: n }, (_, i): OrbitAgent => ({ key: `preview-${m.id}-${i}`, workspaceId: m.id, terminalId: null, sessionId: null, agent: 'preview', state: 'working', since: Date.now(), title: null, phase: null, task: `preview agent ${i + 1}`, outcome: null, subs: [], todo: null }))]
    })
    return {
      ...s,
      inner: s.inner.map((m, i) => (i === 0 ? fake(m) : m)),
      planets: s.planets.map((p) => (p === s.planets.find((q) => q.moons.length > 0) ? { ...p, moons: p.moons.map((m, j) => (j === 0 ? fake(m) : m)) } : p))
    }
  }
  // Dev (previewSubagents { n, bot }): n working subagents and one finished one on the first drawn agent and on that bot (the first bot
  // when bot is empty or not found), for a screenshot.
  function previewSubs(s: OrbitSnapshot, n: number, botName: string): OrbitSnapshot {
    const t = Date.now()
    const fake = (who: string): Sub[] => [
      ...Array.from({ length: n }, (_, i): Sub => ({ id: `preview-${who}-${i}`, label: `preview subagent ${i + 1}`, state: 'working', since: t - (i + 1) * 60_000, kind: 'subagent' })),
      { id: `preview-${who}-done`, label: 'preview subagent (finished)', state: 'finished', since: t - 20_000, kind: 'subagent' }
    ]
    let done = false
    const onAgent = (a: OrbitAgent): OrbitAgent => (done ? a : ((done = true), { ...a, subs: [...a.subs, ...fake(a.key)] }))
    const moons = (ms: OrbitMoon[]): OrbitMoon[] => ms.map((m) => ({ ...m, agents: m.agents.map(onAgent) }))
    const inner = moons(s.inner)
    const planets = s.planets.map((p) => ({ ...p, moons: moons(p.moons) }))
    const at = Math.max(0, s.bots.findIndex((b) => sameTitle(b.name, botName)))
    const bots = s.bots.map((b, i) => (i === at ? { ...b, subs: [...b.subs, ...fake(b.id)] } : b))
    return { ...s, inner, planets, bots }
  }
  // The decide items and the history are read at post time (a send or a finish changes them with no new build), so the needs are joined to
  // the items here too: the list, the drawer's rows and the status bar can never say different numbers.
  const withDecide = (s: OrbitSnapshot): OrbitSnapshot => {
    const decide = decidePayload()
    const q = padded({ ...s, needs: asks })
    const needs = waitingOn(q.needs, decide.items)
    void updateBar(needs)
    return { ...q, needs, decide, history: historyNow() }
  }

  // ---------------------------------------------------------------- the persistent history (src/history.ts, src/finishes.ts)
  // Fed by every build (the agents listed as done) and every bot poll (the workers' links), panel open or not. A build never waits for it,
  // and it never throws: with a store that fails, the sky is as it was.
  const history = openHistory(orca.storage, { now: clock, log: (m) => orca.log(m) })
  const orbits = openOrbits(orca.storage, history, { now: clock, log: (m) => orca.log(m) })
  const historyNow = (): HistorySummary | null => {
    const h = history.summary()
    return h.total || h.note ? h : null
  }
  let lists: { projects: Ref[]; workspaces: { id: string; path: string; projectId?: string | null }[] } | null = null // as the last build read them
  /** The project a worker ran in: its worktree's, or once that is gone the one its workspace id names ("<project id>::<path>"). */
  const projectOf = (workspace: string): Ref | null => {
    const id = homeOf(workspace, lists?.workspaces ?? [])?.projectId ?? workspace.split('::')[0]
    const p = lists?.projects.find((q) => q.id === id)
    return p ? { id: p.id, name: p.name } : null
  }
  const postLast = (): void => {
    if (last) orca.panels.post('orbit.snapshot', withDecide(last) as never)
  }
  const finishes = openFinishes(history, { now: clock, projectOf, changed: postLast })
  const closedReads: ClosedReads['seen'] = new Map()
  const botsComing = (): boolean => botsOn() && botCache.absentUntil <= clock()
  const quietly = (p: Promise<unknown>): Promise<void> => p.then(() => {}, (e) => orca.log(`history: ${String(e)}`))
  // One day's finishes (the constellation's stars), or with no day only the counts of every day.
  orca.panels.handle('orbit.history.get', async (input: any) => {
    await quietly(finishes.again(botsComing()))
    return { summary: history.summary(), days: Object.fromEntries(history.counts()), items: typeof input?.day === 'string' ? history.day(input.day) : [] } as never
  })
  // The gear's Clear history, after its own confirm step; without `confirm` nothing is cleared.
  orca.panels.handle('orbit.history.clear', async (input: any) => {
    if (input?.confirm !== true) return { ok: false, message: 'Clearing the history needs a confirmation.' } as never
    const ok = await history.clear()
    orca.log(ok ? 'history: cleared' : 'history: could not be cleared')
    postLast()
    return { ok, message: ok ? 'History cleared.' : 'Orca did not take the change: the history may not be fully cleared. Try again.' } as never
  })

  // ---------------------------------------------------------------- Orca bots (the `bots` setting, on by default)
  const botsOn = (): boolean => config.bots !== false // only a stored false is off; unset, or a true stored before the default flipped, is on
  // Bots are read by running the orca CLI (readBots in sources.ts) on a slow timer, and cached here. A snapshot never waits for it:
  // build() copies the cache. Off, a missing CLI, a failing CLI and bad output all leave the cache empty and never throw. Bots are on by
  // default and Orbit is public, so no orca CLI, or one with no `bot list` (r.absent), is a quiet sky: no "not answering", a plain note,
  // and the CLI is asked again only every ABSENT_RETRY_MS (or at once when the setting is switched).
  const botCache = { waits: [] as Wait[], downSince: null as number | null, items: [] as BotBody[], note: '', bin: null as string | null, started: false, polling: false, sig: '', logged: '', absentUntil: 0, inflight: null as Promise<void> | null }
  const workerHomes = new Map<string, string>() // dispatch id -> workspace, kept across polls (readBots homes)
  const botsReset = (): void => {
    Object.assign(botCache, { waits: [], downSince: null, items: [], note: '', bin: null, started: false, sig: '', logged: '', absentUntil: 0 })
  }
  const botNote = (r: BotRead): string => (r.absent ? NO_BOTS_NOTE : r.error ? `Not shown: ${r.error}.` : `${r.bodies.length} shown${r.unreachable ? `, ${r.unreachable} unreachable` : ''}.`)
  async function pollBotsOnce(): Promise<void> {
    try {
      await loadConfig()
      if (!botsOn()) {
        if (botCache.items.length) schedule()
        botsReset()
        return
      }
      if (botCache.absentUntil > clock()) return // no CLI with bots here: asked again later, not every tick
      await quietly(history.load())
      const began = clock()
      const r = await readBots({ now: Date.now(), bins: dp.botBins ?? CLI_BINS, exec: dp.botExec, homes: workerHomes, botsDir: dp.botsDir, closed: { seen: closedReads, since: history.since() } })
      if (!botsOn()) return // switched off while the CLI ran
      if ((r.error ?? '') !== botCache.logged) {
        botCache.logged = r.error ?? ''
        if (r.error) orca.log(`bots: ${r.error}`) // once per change of reason, not every poll
      }
      const note = botNote(r)
      botCache.absentUntil = r.absent ? clock() + ABSENT_RETRY_MS : 0
      botCache.downSince = r.error && !r.absent && !r.bodies.length ? (botCache.downSince ?? clock()) : null
      if (!r.error) {
        botCache.waits = sortWaits(r.waits)
        pruneSent(botCache.waits)
      }
      await noteWorkers(r, began)
      await afterDecide()
      // a handed answer turns late by the clock alone, so that is in the signature too
      const sig = JSON.stringify([r.bodies, note, botCache.waits, botCache.downSince, decidePayload().items.map((w) => w.handed?.late)])
      botCache.bin = r.bin
      if (sig === botCache.sig) return
      botCache.sig = sig
      botCache.items = r.bodies
      botCache.note = note
      schedule()
    } catch (e) {
      orca.log(`bots poll failed: ${String(e)}`)
    }
  }
  // The history's half of a good poll: what each worker link says, with its project (its worktree looked up when it was never seen live).
  async function noteWorkers(r: BotRead, began: number): Promise<void> {
    if (r.error || !r.bin) return
    try {
      const lost = r.links.filter((l) => !l.home && finishes.wanted(l))
      if (lost.length) {
        const homes = await readWorkerHomes(r.bin, dp.botExec)
        for (const l of lost) l.home = homes.get(l.id)
      }
      if (r.links.length && !lists) await readLists()
      await finishes.workers(r.links, began)
    } catch (e) {
      orca.log(`history: ${String(e)}`)
    }
  }
  // A bot is red because its newest chat message asked something (BotBody.asked, read by the 45 s poll). Once the person answers, that
  // flag is stale, and the panel would keep it red until the next poll (and Orca's live state does not help: a short turn is over
  // before the state timer sees it working). So each state tick re-reads only the chats of bots that are asked, one CLI call each,
  // and drops the flag the moment the chat shows an answer. It never raises one: a new question waits for the poll.
  let rechecking = false
  async function recheckAsked(): Promise<void> {
    if (rechecking || botCache.inflight || !botCache.bin) return
    const bin = botCache.bin
    const items = botCache.items
    const open = items.filter((b) => b.asked && b.chat)
    if (!open.length) return
    rechecking = true
    try {
      const still = await Promise.all(open.map((b) => readAsked(bin, b.chat as string, dp.botExec)))
      if (!botsOn() || botCache.items !== items) return // switched off, or a poll replaced the list while the CLI ran
      const cleared = new Set(open.filter((_, i) => !still[i]).map((b) => b.id))
      if (!cleared.size) return
      botCache.items = items.map((b) => (cleared.has(b.id) ? { ...b, asked: false } : b))
      botCache.sig = JSON.stringify([botCache.items, botCache.note])
      schedule()
    } catch (e) {
      orca.log(`bots recheck failed: ${String(e)}`)
    } finally {
      rechecking = false
    }
  }
  // ---------------------------------------------------------------- the decide-now drawer (Orbit 1.3)
  // What waits on the person comes with the bot poll (botCache.waits). A click on an option of a full card comes here as
  // orbit.decide.choose { key, qi, label }, for every bot with no opt-in (2026-12-19: answering never moves the person's focus, so a
  // choice never opens a chat, focuses a terminal or switches a workspace; the card's own "Open chat ↗", and "Answer in Orca" on an answer nobody took, go to orbit.bot.open). The
  // item is read again (`orca bot item show`), and only if the same question still waits does one handoff go to bot:<id> --item <n>,
  // which wakes the bot in the chat that owns the item (decide.ts sendArgs, the body on stdin). Each question is answered once: the sent register is kept in storage. The drawer never types
  // into a terminal.
  const decideSent = new Map<string, { label: string; at: number }>() // choiceKey -> what went out
  const decideNotes = new Map<string, string>() // wait key -> why the last click sent nothing
  const inflight = new Map<string, Promise<ChooseResult>>()
  const notify: NotifyState = { told: null, pending: null }
  let barSig = ''
  const saveDecideSent = (): Promise<void> => orca.storage.set('decide.sent', Object.fromEntries(decideSent) as never)
  // A choice is remembered until its item stops waiting or asks something else; only a good read forgets (pollBotsOnce).
  function pruneSent(waits: Wait[]): void {
    const live = new Set(waits.map((w) => w.key))
    let gone = false
    for (const k of [...decideSent.keys()]) if (!live.has(k.slice(0, k.lastIndexOf(':')))) (decideSent.delete(k), (gone = true))
    for (const k of [...decideNotes.keys()]) if (!live.has(k)) decideNotes.delete(k)
    if (gone) void saveDecideSent()
  }
  function decidePayload(): DecidePayload {
    if (!botsOn()) return { on: false, items: [], readOnly: false }
    const items = botCache.waits.map((w): DecideItem => {
      const sent: DecideItem['sent'] = {}
      w.questions.forEach((_, qi) => {
        const v = decideSent.get(choiceKey(w.key, qi))
        if (v) sent[String(qi)] = v
      })
      return { ...w, sent, handed: handedOf(w, sent, clock()), note: decideNotes.get(w.key) ?? null }
    })
    return { on: true, items, readOnly: false }
  }
  // The status bar: the same list the panel is posted. Orca is told only when it reads differently.
  async function updateBar(needs: Need[]): Promise<void> {
    const bar = {
      id: 'decide',
      text: statusText(needs.length),
      tone: needs.length ? ('warning' as const) : ('neutral' as const),
      tooltip: (needs.length ? 'Waiting on you: ' + needs.map((n) => n.label).join('; ') : 'Nothing waits on you.').slice(0, 256)
    }
    const sig = JSON.stringify(bar)
    if (sig === barSig) return
    barSig = sig // before the call: an Orca with no status bar says so once, and two posts in a row send one update
    try {
      await orca.host.call('statusBar.update', bar)
    } catch (e) {
      orca.log(`status bar: ${String((e as Error).message ?? e)}`)
    }
  }
  // The status bar count and the desktop notification, after each bot poll (the worker keeps running with no panel open). The notification is
  // for bot items only.
  async function afterDecide(): Promise<void> {
    await loadConfig()
    await updateBar(waitingOn(asks, decidePayload().items))
    if (!botsOn()) return
    const waits = botCache.waits
    const was = JSON.stringify(notify.told)
    const r = notifyStep(notify, waits, clock())
    notify.told = r.state.told
    notify.pending = r.state.pending
    if (JSON.stringify(notify.told) !== was) void orca.storage.set('decide.told', notify.told as never)
    if (r.fire) {
      try {
        await orca.host.call('notifications.show', r.fire)
      } catch (e) {
        orca.log(`notification: ${String((e as Error).message ?? e)}`)
      }
    }
    if (notifyTimer) clearTimeout(notifyTimer)
    notifyTimer = null
    if (notify.pending) {
      notifyTimer = setTimeout(() => void afterDecide(), Math.max(1000, notify.pending.due - clock() + 50))
      ;(notifyTimer as { unref?: () => void }).unref?.()
    }
  }
  async function choose(key: string, qi: number, label: string): Promise<ChooseResult> {
    await loadConfig()
    if (!botsOn()) return { mode: 'off', message: 'Bots are off in the settings.' }
    const w = botCache.waits.find((x) => x.key === key)
    if (!w) return { mode: 'gone', message: 'This no longer waits on you.' }
    if (!w.questions[qi]?.options.includes(label)) return { mode: 'gone', message: 'That option is not on the card.' }
    const ck = choiceKey(w.key, qi)
    const done = decideSent.get(ck)
    if (done) return { mode: 'already', message: `Already handed to ${w.bot}.`, sent: done }
    const fly = inflight.get(ck)
    if (fly) return fly
    const p = sendChoice(w, qi, label, ck).finally(() => inflight.delete(ck))
    inflight.set(ck, p)
    return p
  }
  async function sendChoice(w: Wait, qi: number, label: string, ck: string): Promise<ChooseResult> {
    const bin = botCache.bin
    if (!bin) return { mode: 'failed', message: 'The orca CLI was not found: nothing was sent.' }
    const exec = dp.botExec ?? execCli
    const shown = await exec(bin, ['bot', 'item', 'show', String(w.number), '--json'])
    const fresh = checkFresh(shown.stdout, w, qi, label)
    if (!fresh.ok) {
      decideNotes.set(w.key, fresh.why)
      schedule()
      return { mode: 'stale', message: fresh.why }
    }
    const at = clock()
    const m = choiceMessage({ number: w.number, title: fresh.title, prompt: fresh.prompt, label, at })
    const r = await exec(bin, sendArgs(w.botId, w.number, m.subject), m.body)
    if (r.code !== 0) {
      const why = `Orca did not take the message (${r.code}): nothing was sent. Try again.`
      decideNotes.set(w.key, why)
      schedule()
      orca.log(`decide: send to ${w.bot} failed (${r.code})`)
      return { mode: 'failed', message: why }
    }
    const sent = { label, at }
    decideSent.set(ck, sent)
    await saveDecideSent()
    decideNotes.delete(w.key)
    orca.log(`decide: choice handed to ${w.bot}: item ${w.number}, question ${qi + 1}`)
    schedule()
    return { mode: 'sent', message: `Handed to ${w.bot}.`, sent }
  }
  orca.panels.handle('orbit.decide.choose', async (input: any) => (await choose(String(input?.key ?? ''), Number(input?.qi), String(input?.label ?? ''))) as never)
  // Reads the bots now (the panel's refresh; a test's clock step). The status bar and notifications follow the read.
  orca.panels.handle('orbit.decide.poll', async () => {
    await loadConfig()
    if (botsOn()) await pollBots()
    return decidePayload() as never
  })

  function pollBots(): Promise<void> {
    if (botCache.inflight) return botCache.inflight // never two CLI polls at once
    botCache.polling = true
    const p = pollBotsOnce().finally(() => {
      botCache.polling = false
      botCache.inflight = null
    })
    botCache.inflight = p
    return p
  }
  if (botTimer) clearInterval(botTimer) // an activate() after another must not leave the old timer running
  botTimer = setInterval(() => void pollBots().then(() => quietly(finishes.again(botsComing()))), Math.max(BOT_POLL_MIN_MS, dp.botPollMs ?? BOT_POLL_MS))
  if (botStateTimer) clearInterval(botStateTimer)
  botStateTimer = setInterval(() => {
    if (!botsOn()) return
    void recheckAsked() // a question answered since the last 45 s poll must not stay red until the next one
    if (botWsIds.length === 0) return
    for (const id of botWsIds) dirty.add(id)
    schedule()
  }, dp.botStateMs ?? BOT_STATE_MS)
  // The cached bots and the last poll's note, after any poll in flight (a person's click reads the same list the panel drew).
  orca.panels.handle('orbit.bots.get', async () => {
    await loadConfig()
    if (botsOn() && !botCache.started) {
      botCache.started = true
      void pollBots()
    }
    await botCache.inflight
    return { on: botsOn(), items: botsOn() ? botCache.items : [], note: botsOn() ? botCache.note : '' } as never
  })
  // A click on a bot: open its chat with `orca bot chats open <chat> --bot <name> --focus`. The chat comes from the cache, never from the panel.
  orca.panels.handle('orbit.bot.open', async (input: any) => {
    await loadConfig()
    if (!botsOn()) return { ok: false, message: 'Bots are off in the settings.' } as never
    const b = botCache.items.find((x) => x.id === String(input?.id))
    if (!b) return { ok: false, message: 'That bot is no longer in the list.' } as never
    if (typeof input?.key === 'string') {
      // "Answer in Orca" on an answer nobody took: that item, not the bot's home chat
      const w = botCache.waits.find((x) => x.key === input.key && x.botId === b.id)
      if (!w || !botCache.bin) return { ok: false, message: 'This no longer waits on you.' } as never
      return (await openBotItem({ bin: botCache.bin, botId: b.id, number: w.number, chat: w.chat, name: b.name, exec: dp.botExec })) as never
    }
    if (!b.chat || !botCache.bin) return { ok: false, message: 'This bot has no open chat to show.' } as never
    const r = await openBotChat({ bin: botCache.bin, chat: b.chat, name: b.name, exec: dp.botExec })
    orca.log(`bot chat open: ${r.ok ? 'opened' : 'failed'}`)
    return r as never
  })

  // Subagents start and end with no Orca event: re-list the folders of the sessions the last build looked at, and rebuild on a change.
  let subsBusy = false
  async function pollSubs(): Promise<void> {
    if (subsBusy || (!subSessions.length && !workerPaths.length)) return
    subsBusy = true
    try {
      const now = Date.now()
      let changed = false
      const before = new Map<string, number | null>([...[...activeAt].map(([k, v]) => [k, v] as const), ...workerPaths.map((p) => [p, folderAt.get(p)?.at ?? null] as const)])
      await mapLimit([...subSessions], async (id) => {
        const next = await readSubsOf(id, now).catch(() => [] as Sub[])
        if (JSON.stringify(next) !== JSON.stringify(subCache.get(id) ?? [])) changed = true
        subCache.set(id, next)
        const todo = await readTodoOf(id, now)
        if (JSON.stringify(todo) !== JSON.stringify(todoCache.get(id) ?? null)) changed = true
        todoCache.set(id, todo)
      })
      await readFolders(workerPaths, now)
      // a worker that had gone quiet long enough to be (nearly) stuck wrote again: post, so the panel never keeps a busy worker stuck.
      // A write from a worker that was busy anyway posts nothing (transcripts change every few seconds).
      const near = (config.stuckAfter ?? STUCK_AFTER_MIN) * 60_000 - 2 * (dp.subsMs ?? SUBS_MS)
      const after = [...[...activeAt].map(([k, v]) => [k, v] as const), ...workerPaths.map((p) => [p, folderAt.get(p)?.at ?? null] as const)]
      for (const [k, v] of after) {
        const was = before.get(k)
        if (v !== null && was != null && v > was && now - was >= near) changed = true
      }
      if (changed) schedule()
    } finally {
      subsBusy = false
    }
  }
  if (subsTimer) clearInterval(subsTimer)
  subsTimer = setInterval(() => void pollSubs(), dp.subsMs ?? SUBS_MS)

  orca.panels.handle('orbit.config.set', async (input: any) => {
    await loadConfig()
    config = mergeConfig(config, input)
    if (!botsOn()) botsReset()
    await orca.storage.set('config', config as never)
    // Live: rebuild the sky from the new config and post it, so the panel changes without a reload.
    fullDirty = true
    const s = await snapshot(true)
    orca.panels.post('orbit.snapshot', withDecide(s) as never)
    return { config } as never
  })
  // What the gear's To-do lists section draws. Asked when the gear opens and after a change there, so no snapshot looks for a store.
  orca.panels.handle('orbit.todo.sources', async () => {
    await loadConfig()
    const { projects } = (await orca.host.call('project.list', {})) as { projects: { name: string; path: string; hidden?: boolean }[] }
    const beads = await beadsSetup({ on: config.beads !== false, pairs: config.beadsStores ?? [], projects: projects.filter((p) => !p.hidden && p.path), bin: dp.bdBin })
    const got = await claudeRows(await accountsOf(), await addedNow())
    await orca.storage.set(ADDED, got.added as never)
    return { beads, claude: got.rows } as never
  })
  // A flip of a Claude switch, in two calls: with no token, what it would change (the confirm); with the confirm's token, the change.
  const ADDED = 'todo.claude' // the files Orbit added its line to
  const accountsOf = dp.claudeAccounts ?? (() => claudeAccounts())
  const addedNow = async (): Promise<Added> => ((await orca.storage.get(ADDED)) as Added | null) ?? {}
  orca.panels.handle('orbit.todo.claude', async (input: any) => {
    const all = await accountsOf()
    const a = all.find((x) => x.dir === input?.id)
    if (!a || typeof input?.on !== 'boolean') return { ok: false, message: 'Not changed: no such account.' } as never
    if (typeof input.token !== 'string') return (await askSwitch(a, input.on, all.some((x) => x.orca))) as never
    const stamp = new Date(clock()).toISOString().replace(/[-:.]/g, '')
    return (await applySwitch(a, input.on, input.token, await addedNow(), (next) => orca.storage.set(ADDED, next as never) as Promise<void>, stamp)) as never
  })
  // Holds the panel's virtual clock at t seconds (a screenshot of planets lined up); t null or missing lets it run again.
  orca.panels.handle('orbit.clock.set', async (input: any) => {
    const t = typeof input?.t === 'number' && Number.isFinite(input.t) ? input.t : null
    orca.panels.post('orbit.clock', { t } as never)
    return { t } as never
  })
  // Development only: fast draws the sky as often as before 2026-12-22, so what the slow pace saves can be measured in one running panel.
  orca.panels.handle('orbit.pace.set', async (input: any) => {
    const fast = input?.fast === true
    orca.panels.post('orbit.pace', { fast } as never)
    return { fast } as never
  })
  // Holds the hover card open on a body (a screenshot: `orca plugin shot` cannot hover an html panel). Kept in storage so a panel the shot
  // opens fresh gets it; { hold: null } lets go. hold: { id?, name?, x?: number | 'rail', y?: number }.
  orca.panels.handle('orbit.hover.set', async (input: any) => {
    const h = input?.hold
    let hold: Record<string, string | number> | null = null // plain JSON only: storage refuses a value with undefined in it
    if (h && typeof h === 'object' && (typeof h.id === 'string' || typeof h.name === 'string')) {
      hold = {}
      if (typeof h.id === 'string') hold.id = h.id
      if (typeof h.name === 'string') hold.name = h.name
      if (h.x === 'rail' || (typeof h.x === 'number' && Number.isFinite(h.x))) hold.x = h.x
      if (typeof h.y === 'number' && Number.isFinite(h.y)) hold.y = h.y
    }
    await orca.storage.set('hover', hold)
    orca.panels.post('orbit.hover', { hold } as never)
    return { hold } as never
  })
  orca.panels.handle('orbit.hover.get', async () => ({ hold: ((await orca.storage.get('hover')) as unknown) ?? null }) as never)
  // Opens or closes the settings view from outside (a screenshot); a person clicks the gear.
  orca.panels.handle('orbit.settings.set', async (input: any) => {
    orca.panels.post('orbit.settings', { open: input?.open !== false } as never)
    return { ok: true } as never
  })
  // "Reload plugin". The plugin API has no call that restarts a worker, so this is a soft reload: read the config file again, drop
  // every cache (agents, bots), rebuild the sky and post it. The panel then reloads its own page.
  orca.panels.handle('orbit.reload', async () => {
    config = {}
    configLoaded = null
    await loadConfig()
    agentCache.clear()
    botsReset()
    fullDirty = true
    const s = await snapshot(true)
    orca.panels.post('orbit.snapshot', withDecide(s) as never)
    orca.log('soft reload: config re-read, caches cleared, snapshot rebuilt')
    return { ok: true } as never
  })
  orca.panels.handle('orbit.config.get', async () => {
    await loadConfig()
    return { config } as never
  })

  function loadOutcomes(): Promise<void> {
    outcomesLoaded ??= orca.storage.get('outcomes').then((v) => {
      if (v && typeof v === 'object' && !Array.isArray(v)) outcomes = v as typeof outcomes
    })
    return outcomesLoaded
  }

  async function mapLimit<T>(items: T[], fn: (item: T) => Promise<void>): Promise<void> {
    let next = 0
    const run = async (): Promise<void> => {
      while (next < items.length) {
        const item = items[next++] as T
        await fn(item)
      }
    }
    await Promise.all(Array.from({ length: Math.min(FETCH_CONCURRENCY, items.length) }, run))
  }

  async function readLists() {
    const [pl, wl] = await Promise.all([
      orca.host.call('project.list', {}),
      orca.host.call('workspace.list', { includeStatus: true })
    ])
    lists = { projects: pl.projects, workspaces: wl.workspaces }
    return [pl, wl] as const
  }

  async function build(full: boolean): Promise<OrbitSnapshot> {
    await loadOutcomes()
    await loadConfig()
    if (botsOn() && !botCache.started) {
      botCache.started = true
      void pollBots() // not awaited: the snapshot is built from the cache, and a finished poll posts a new one
    }
    const now = Date.now()
    const notes: string[] = []
    const [pl, wl] = await readLists()
    if (pl.truncated) notes.push('project list truncated by Orca')
    if (wl.truncated) notes.push('workspace list truncated by Orca')
    const sidebarProjects = pl.projects.filter((p) => !p.hidden) // hidden in Orca's sidebar: never drawn (D7)
    const hiddenIds = new Set(pl.projects.filter((p) => p.hidden).map((p) => p.id))
    // A bot's chat folder is never a planet (the bot ring draws the bot): its agents are read in their own pass below, for the bot's state.
    const sidebarWorkspaces = wl.workspaces.filter((w) => !(w.projectId && hiddenIds.has(w.projectId)) && !isBotWorkspace(w))
    const botWorkspaces = botsOn() ? wl.workspaces.filter((w) => isBotWorkspace(w)) : []
    botWsIds = botWorkspaces.map((w) => w.id)
    // The control panel's checkboxes: an unchecked project is treated as if it did not exist (filter.ts). If it is the center
    // project, the middle stays empty (center none) rather than showing a sun that reads "offline".
    let center = parseCenter(config.center)
    const parsedCenter = center
    const first = sunSpec(center, sidebarProjects, null, config.sunRoots ?? [])
    const vis = applyVisibility(sidebarProjects, sidebarWorkspaces, { hidden: config.hiddenProjects ?? [], sunProjectId: first.projectId, roots: first.roots })
    if (vis.centerHidden) center = { kind: 'none' }
    const projects = vis.projects
    const workspaces = vis.workspaces

    // A bot's worker in a worktree the sky does not draw (its project hidden in Orca's sidebar or unchecked here) is still read: its agent's
    // to-do list and state give the worker its rail row (bots[].offSky, bots.ts offSkyOf). Its agents count nowhere else.
    const skyIds = new Set(workspaces.map((w) => w.id))
    const workerWs = botsOn() ? botCache.items.flatMap((b) => b.workers).filter((x) => x.kind === 'worker' && !!x.workspace).map((x) => x.workspace as string) : []
    const offSkyWorkspaces = workerWs.length ? wl.workspaces.filter((w) => !skyIds.has(w.id) && !isBotWorkspace(w) && workerWs.some((x) => homeOf(x, [w]))) : []
    const read = [...workspaces, ...botWorkspaces, ...offSkyWorkspaces]
    const live = new Set(read.map((w) => w.id))
    for (const id of [...agentCache.keys()]) if (!live.has(id)) agentCache.delete(id)
    const wanted = read.filter((w) => full || fullDirty || dirty.has(w.id) || !agentCache.has(w.id))
    fullDirty = false
    dirty.clear()
    await mapLimit(wanted, async (w) => {
      try {
        const r = await orca.host.call('agents.list', { workspaceId: w.id })
        agentCache.set(w.id, r.agents as RawAgent[])
      } catch {
        agentCache.delete(w.id)
      }
    })

    void quietly(finishes.agents(workspaces.flatMap((w) => doneAgents(w, agentCache.get(w.id) ?? [], projects)), botsComing()))

    // Subagents: the sessions not read yet are read now; the subs timer re-reads the rest.
    subSessions = [...new Set(read.flatMap((w) => sessionsOf(agentCache.get(w.id) ?? [], now)))]
    const keepSubs = new Set(subSessions)
    todoWho.clear()
    for (const w of read) {
      // Its names for a claimed bead: the terminal title, Orca's name for the worktree (a display name once renamed, "Fix live todo
      // beads"), its folder (what BEADS_ACTOR=<worktree name> gives: "hammerhead") and its branch.
      const names = [...new Set([w.name, (w.path ?? '').replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? '', typeof w.branch === 'string' ? w.branch.replace(/^refs\/heads\//, '') : ''])]
      for (const a of agentCache.get(w.id) ?? []) {
        if (a.sessionId) todoWho.set(a.sessionId, { sessionId: a.sessionId, path: w.path || null, names: [...new Set([a.title, ...names])].filter((x): x is string => typeof x === 'string' && x.trim() !== '') })
      }
    }
    for (const id of [...subCache.keys()]) if (!keepSubs.has(id)) subCache.delete(id)
    for (const id of [...activeAt.keys()]) if (!keepSubs.has(id)) activeAt.delete(id)
    for (const id of [...todoCache.keys()]) if (!keepSubs.has(id)) todoCache.delete(id)
    await mapLimit(subSessions.filter((id) => !subCache.has(id)), async (id) => {
      try {
        subCache.set(id, await readSubsOf(id, now))
      } catch {
        subCache.set(id, [])
      }
    })
    await mapLimit(subSessions.filter((id) => !todoCache.has(id)), async (id) => void todoCache.set(id, await readTodoOf(id, now)))

    const projectById = new Map(projects.map((p) => [p.id, p]))
    // The center (setting `center`): which project is the sun and which agent lights it. An agent-title center with no project named finds
    // its project from the agents just fetched (the first visible workspace where an agent has that title); until one runs nothing is the sun.
    let agentProjectId: string | null = null
    if (center.kind === 'agent' && !center.project) {
      for (const w of workspaces) {
        if (w.projectId && (agentCache.get(w.id) ?? []).some((a) => sameTitle(a.title, center.title))) {
          agentProjectId = w.projectId
          break
        }
      }
    }
    const spec = sunSpec(center, projects, agentProjectId, config.sunRoots ?? [])
    const roots = spec.roots
    const sunProject = spec.projectId ? projectById.get(spec.projectId) : undefined
    const planets = new Map<string, OrbitPlanet>()
    const inner: OrbitMoon[] = []
    let sunAgent: OrbitAgent | null = null
    const needs: Need[] = []
    let outside = 0 // agents in a workspace with no project: not drawn (planets are projects only), but counted in the header
    const homes: WsHome[] = [] // where each visible workspace is drawn, for the bots' astronauts (bots.ts astronautsOf)
    const projectName = new Map(pl.projects.map((p) => [p.id, p.name]))
    for (const w of offSkyWorkspaces) {
      const raw = agentCache.get(w.id) ?? []
      homes.push({ id: w.id, path: w.path, activeAt: folderAt.get(w.path)?.at ?? null, planet: null, project: (w.projectId && projectName.get(w.projectId)) || w.name, agents: raw.map((a) => ({ state: a.state, terminalId: a.terminalId, since: a.stateStartedAt, activeAt: (a.sessionId && activeAt.get(a.sessionId)) || null, todo: todoOf(a.sessionId) })) })
      // a bot's worker in a hidden project's worktree is not drawn, but its rail row is (bots[].offSky): a blocked one needs the person
      raw.forEach((a, idx) => pushAgentNeed(needs, a, w.id, idx, (w.projectId && projectName.get(w.projectId)) || w.name))
    }
    // the worktrees a bot's live workers run in (their Claude project folders say when each last wrote; the subs timer re-reads them)
    const wsPaths = new Set(workspaces.map((w) => w.path))
    workerPaths = botsOn() ? [...new Set(botCache.items.flatMap((b) => b.workers).filter((x) => x.kind === 'worker' && x.state === 'working' && x.workspace).map((x) => (x.workspace as string).replace(/^.*?::/, '')))].filter((p) => wsPaths.has(p)) : []
    await readFolders(workerPaths, now)

    for (const w of workspaces) {
      const raw = agentCache.get(w.id) ?? []
      const proj = w.projectId ? projectById.get(w.projectId) : undefined
      // D18: the planet is the project the sidebar shows; a scratch run belongs to the sun by path.
      const place = placeWorkspace(w, proj, roots, spec.projectId)
      homes.push({ id: w.id, path: w.path, activeAt: folderAt.get(w.path)?.at ?? null, planet: place.kind === 'sun' ? 'sun' : place.kind === 'none' ? null : `p:${place.id}`, project: place.kind === 'sun' ? (sunProject?.name ?? '') : place.kind === 'none' ? '' : place.name, agents: raw.map((a) => ({ state: a.state, terminalId: a.terminalId, since: a.stateStartedAt, activeAt: (a.sessionId && activeAt.get(a.sessionId)) || null, todo: todoOf(a.sessionId) })) })
      if (place.kind === 'none') {
        // Planets are projects only, so a workspace with no project is not drawn. Its agents still count: a blocked one there needs the
        // person as much as one on a planet, so it is in "need you", and the header says how many agents are outside any project.
        if (place.why === 'no project') {
          for (const a of raw) {
            if (a.state === 'done' && now - a.stateStartedAt > DONE_FADE_MS) continue
            outside++
          }
          raw.forEach((a, idx) => !(a.state === 'done' && now - a.stateStartedAt > DONE_FADE_MS) && pushAgentNeed(needs, a, w.id, idx, ''))
        }
        continue
      }
      const inSun = place.kind === 'sun'
      // Only the sun's own project can hold the sun agent: an agent with the sun's title inside a scratch run never becomes the sun.
      const isSunProject = inSun && place.moonName === null
      const drawn: OrbitAgent[] = []
      raw.forEach((a, idx) => {
        // The sun's agent never fades out of the snapshot: one idle at its prompt is `done`, and dropping it would put the sun out.
        const lights = isSunProject && !!spec.title && sameTitle(a.title, spec.title) && !sunAgent
        const keep = lights
        // A background subagent goes on after its parent's turn: the parent stays drawn while one works, so it has something to orbit.
        const working = subsOf(a.sessionId).some((x) => x.state === 'working')
        if (!keep && !working && a.state === 'done' && now - a.stateStartedAt > DONE_FADE_MS) return
        const o = a.sessionId ? outcomes[a.sessionId] : undefined
        const oa: OrbitAgent = {
          key: a.sessionId ?? `${w.id}:${a.terminalId ?? 'x'}:${idx}`,
          workspaceId: w.id,
          terminalId: a.terminalId,
          sessionId: a.sessionId ?? null,
          agent: a.agent ?? 'agent',
          state: a.state,
          since: a.stateStartedAt,
          title: a.title,
          phase: phaseOf(a.title),
          task: a.task?.title ?? null,
          outcome: a.state === 'done' && o ? o.outcome : null,
          subs: subsOf(a.sessionId),
          todo: todoOf(a.sessionId)
        }
        if (lights) {
          sunAgent = oa
          return
        }
        drawn.push(oa)
      })
      if (sunAgent && drawn.length === 0 && !!spec.title && raw.some((a) => sameTitle(a.title, spec.title))) continue
      if (drawn.length === 0) continue // an emptied worktree moon is not drawn (D9), and a project with no live agent is not drawn (D7)
      const moon: OrbitMoon = { id: w.id, name: place.kind === 'sun' && place.moonName ? place.moonName : w.name, branch: w.branch, agents: drawn }
      if (place.kind === 'sun') inner.push(moon)
      else {
        let planet = planets.get(place.id)
        if (!planet) {
          planet = { id: place.id, name: place.name, moons: [], live: true }
          planets.set(place.id, planet)
        }
        planet.moons.push(moon)
      }
    }
    const drawnNeeds = [
      ...[sunAgent, ...inner.flatMap((m) => m.agents)].map((a) => a && agentNeed(a, '')),
      ...[...planets.values()].flatMap((p) => p.moons.flatMap((m) => m.agents.map((a) => agentNeed(a, p.name))))
    ].filter((n): n is Need => n !== null)
    needs.unshift(...drawnNeeds)
    // Each bot's state, from its folder workspace's agents and status (bots.ts liveOf); the workspace's name is the bot's name.
    const botRows = new Map<string, LiveRow[]>()
    for (const w of botWorkspaces) {
      const k = botKey(w.name)
      const rows = botRows.get(k) ?? []
      rows.push({ agents: agentCache.get(w.id) ?? [], status: (w as { status?: { state: string; unread?: boolean } }).status ?? null })
      botRows.set(k, rows)
    }
    const botLive = new Map<string, Live>([...botRows].map(([k, rows]) => [k, liveOf(rows)]))
    // A bot's subs: the workers it started (CLI poll) and the subagents of its chat sessions (its folder workspaces' agents).
    const botSubs = new Map<string, Sub[]>()
    for (const w of botWorkspaces) {
      const k = botKey(w.name)
      botSubs.set(k, [...(botSubs.get(k) ?? []), ...sessionsOf(agentCache.get(w.id) ?? [], now).flatMap((id) => subsOf(id))])
    }
    // A worker's workspace only joins it to its project here (astronautsOf); the path is not posted to the panel.
    const bare = (x: Sub): Sub => {
      const { workspace: _w, ...rest } = x
      return rest
    }
    // A bound project's planet (bots.ts boundProjects): the sun when it is the sun's project, its planet when it is drawn as one, else none
    // (hidden in Orca's sidebar or unchecked in Orbit: the bot stays on the rim).
    const visible = new Set(projects.map((p) => p.id))
    const planetOf = (id: string): string | null => {
      if (spec.projectId === id) return 'sun'
      const p = visible.has(id) ? projectById.get(id) : undefined
      return p && planetForProject(p, roots, spec.projectId) ? `p:${id}` : null
    }
    const bots = botsOn() ? withLive(botCache.items, botLive).map((b) => ({ ...b, workers: b.workers.map(bare), astronauts: astronautsOf(b.workers, homes), offSky: offSkyOf(b.workers, homes), subs: sortSubs([...b.workers.map(bare), ...(botSubs.get(botKey(b.name)) ?? [])]), projects: boundProjects(b.projects.map((p) => p.id), pl.projects, planetOf) })) : []
    for (const b of bots) {
      const n = botNeed(b, botLive.get(botKey(b.name)))
      if (n) needs.push(n)
    }
    const decide = decidePayload()
    asks = needs
    // D7: every sidebar-visible project is a planet, busy or idle. Hidden projects were
    // dropped above; the sun's project and scratch runs are not planets (D18). An idle one is drawn small and dim, in the slot its name sorts to.
    for (const p of projects) {
      if (planets.has(p.id)) continue
      const pf = planetForProject(p, roots, spec.projectId)
      if (pf) planets.set(p.id, { id: pf.id, name: pf.name, moons: [], live: false })
    }
    if (outside > 0) notes.push(`${outside} ${outside === 1 ? 'agent' : 'agents'} outside any project`)
    const all = [...planets.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    const lastActive = new Map<string, number>()
    for (const w of workspaces) if (w.projectId) lastActive.set(w.projectId, Math.max(lastActive.get(w.projectId) ?? 0, w.status?.lastActivityAt ?? 0))
    const sun: SunInfo = {
      mode: center.kind,
      label: sunLabel(center, { projectName: sunProject?.name ?? null, running: !!sunAgent, override: config.centerLabel }),
      project: sunProject?.name ?? ''
    }
    const snap: OrbitSnapshot = {
      at: now,
      sun,
      sunAgent,
      inner,
      planets: all,
      orbits: await orbits.today(all.map((p) => ({ id: p.id, name: p.name, activeAt: lastActive.get(p.id) ?? 0 }))),
      bots,
      needs: waitingOn(needs, decide.items),
      notes,
      projects: projectChoices(sidebarProjects, config.hiddenProjects ?? [], config.sunRoots ?? []),
      // a project given by name or folder is shown as its id, so the gear list's select finds the option
      decide,
      history: historyNow(),
      sources: { down: botsOn() && botCache.downSince !== null ? `Orca CLI not answering since ${hhmm(botCache.downSince)}` : null },
      settings: { center: parsedCenter.kind === 'project' && first.projectId ? `project:${first.projectId}` : (config.center ?? 'none'), centerLabel: config.centerLabel ?? '', centerHidden: vis.centerHidden, bots: botsOn(), botsNote: botsOn() ? botCache.note : '', tilt: config.tilt ?? 0, scenery: config.scenery !== false, dusk: config.dusk !== false, labelSize: config.labelSize ?? 'default', sky: config.sky ?? 'auto', stuckAfter: config.stuckAfter ?? STUCK_AFTER_MIN }
    }
    last = snap
    noteChanges(snap)
    return snap
  }

  /** A workspace's agents that ended their turn, for the history: how (only an outcome heard since that turn began), and the card's title. */
  function doneAgents(w: { id: string; path: string; projectId?: string | null }, agents: RawAgent[], projects: Ref[]): SeenAgent[] {
    const p = projects.find((q) => q.id === w.projectId)
    return agents.flatMap((a) => {
      const id = a.sessionId ?? a.terminalId
      if (a.state !== 'done' || !id) return []
      const o = a.sessionId ? outcomes[a.sessionId] : undefined
      return [{ id: 'a:' + id, at: a.stateStartedAt, path: w.path, outcome: o && o.at >= a.stateStartedAt ? o.outcome : null, title: a.task?.title || a.title || `${a.agent ?? 'agent'} agent`, project: p ? { id: p.id, name: p.name } : null }]
    })
  }

  // ---------------------------------------------------------------- since you left (the away card, src/away.ts)
  // Each build is compared with the one before and what changed is logged, panel open or not (the status bar item keeps this worker
  // running). orbit.seen is the panel saying it is visible: after AWAY_MS or more with no word from it, the changes since then are the
  // card. The card stays (folded once the person folds it) until the next absence replaces it.
  let awayRows = new Map<string, AwayRow>()
  let awayLog: AwayEvent[] = []
  let lastSeen: number | null = null
  let away: AwayCard | null = null
  function noteChanges(snap: OrbitSnapshot): void {
    const at = clock()
    const rows = rowsOf(snap)
    awayLog = [...awayLog.filter((e) => at - e.at < AWAY_LOG_MS), ...changes(awayRows, rows, at)]
    awayRows = new Map(rows.map((r) => [r.key, r]))
  }
  orca.panels.handle('orbit.seen', async (input: any) => {
    const now = clock()
    if (input?.fold === true && away) away = { ...away, folded: true }
    if (lastSeen !== null && now - lastSeen >= AWAY_MS) {
      const lines = awayLines(awayLog, lastSeen)
      away = lines.length ? { from: lastSeen, to: now, lines, folded: false } : null
    }
    lastSeen = now
    return { away } as never
  })

  // One build at a time and at most one waiting: a build reads everything that changed up to its start, so whoever asks while one waits is
  // answered by that one. With no such limit, builds slower than the events came queued without end, and an opened panel waited for them all.
  let queued: { full: boolean; run: Promise<OrbitSnapshot> } | null = null
  function snapshot(full: boolean): Promise<OrbitSnapshot> {
    if (queued) {
      queued.full ||= full
      return queued.run
    }
    const job = { full, run: null as unknown as Promise<OrbitSnapshot> }
    const run = (building ?? Promise.resolve(null as unknown as OrbitSnapshot)).catch(() => null).then(() => {
      queued = null
      return build(job.full)
    })
    job.run = run
    queued = job
    building = run
    const clear = (): void => {
      if (building === run) building = null
    }
    run.then(clear, clear) // handles the rejection too: an unhandled one would crash the worker
    return run
  }

  let posting: Promise<OrbitSnapshot> | null = null // the build the last scheduled post waits for
  function schedule(): void {
    if (timer) return
    timer = setTimeout(() => {
      timer = null
      const run = snapshot(false)
      if (run === posting) return // that build still waits to start, and is posted once
      posting = run
      run
        .then(async (s) => {
          orca.panels.post('orbit.snapshot', withDecide(s) as never)
          orca.log(`posted snapshot after event (${s.needs.length} need you)`)
        })
        .catch((e) => orca.log(`snapshot failed: ${String(e)}`))
    }, DEBOUNCE_MS)
  }

  orca.events.on('agent.status.changed', async (p) => {
    try {
    const outcome = p.mainAgent?.outcome
    if (outcome && p.sessionId) {
      await loadOutcomes()
      outcomes[p.sessionId] = { outcome, at: Date.now() }
      const cutoff = Date.now() - OUTCOME_KEEP_MS
      for (const [k, v] of Object.entries(outcomes)) if (v.at < cutoff) delete outcomes[k]
      void orca.storage.set('outcomes', outcomes as never)
    }
    // Only workspaceListId matches the ids workspace.list gives; without it, resync everything.
    if (p.workspaceListId) dirty.add(p.workspaceListId)
    else fullDirty = true
    schedule()
    } catch (e) {
      orca.log(`status event failed: ${String(e)}`)
    }
  })
  orca.events.on('workspace.created', () => {
    fullDirty = true
    schedule()
  })
  orca.events.on('workspace.removed', () => {
    fullDirty = true
    schedule()
  })

  orca.panels.handle('orbit.snapshot', async (input: any) => {
    const s = input?.full || !last ? await snapshot(true) : last
    return withDecide(s) as never
  })
  // D5: a moonlet in a terminal pane focuses that pane; otherwise the panel shows its card only.
  orca.panels.handle('orbit.focus', async (input: any) => {
    const r = await orca.host.call('terminal.focus', { terminalId: String(input?.terminalId) })
    return r as never
  })
  // A click on a rail row whose worker runs as a chat: Orca lists no terminal for it, so show its workspace, where its chat tab is. Only a
  // workspace Orca lists now is opened.
  orca.panels.handle('orbit.reveal', async (input: any) => {
    const id = typeof input?.workspaceId === 'string' ? input.workspaceId : ''
    if (!id) return { opened: false, message: 'Orbit does not know that worker\'s workspace: open it from its bot\'s chat.' } as never
    const wl = await orca.host.call('workspace.list', {})
    if (!wl.workspaces.some((w) => w.id === id)) return { opened: false, message: 'That workspace is no longer in Orca: the worker may have ended.' } as never
    const r = await orca.host.call('workspace.open', { workspaceId: id })
    return { opened: r.opened === true } as never
  })
  // The panel reports its own real frame time now and then; it lands in `orca plugin logs`.
  orca.panels.handle('orbit.perf', async (input: any) => {
    orca.log(`panel frame time: mean ${Number(input?.mean).toFixed(2)} ms (planet surfaces ${Number(input?.ball).toFixed(2)} ms), p95 ${Number(input?.p95).toFixed(2)} ms over ${input?.frames} frames, drawn ${Number(input?.rate).toFixed(1)} times a second, canvas ${input?.w}x${input?.h} at ${input?.dpr}x, reduced motion ${input?.reduced}`)
    return { ok: true } as never
  })
  orca.panels.handle('orbit.motion.get', async () => ({ motion: ((await orca.storage.get('motion')) as string | null) ?? 'auto' }) as never)
  orca.panels.handle('orbit.motion.set', async (input: any) => {
    const motion = input?.motion === 'reduced' || input?.motion === 'full' ? input.motion : 'auto'
    await orca.storage.set('motion', motion)
    orca.panels.post('orbit.motion', { motion } as never)
    return { motion } as never
  })
  // One build at the start, so the status bar counts an agent that already waits before any panel opens or any agent changes, bots on or off.
  schedule()
}
