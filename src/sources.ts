// Read-only sources: Claude Code transcript folders (a stat, or a small meta.json), Beads stores and the orca CLI. The plugin never
// writes a transcript; the one Claude file it can change is a settings.json, in claude-switch.ts.
import { execFile } from 'node:child_process'
import { open, readdir, readFile, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, dirname, isAbsolute, join, resolve } from 'node:path'

import { botBodies, parseAsked, parseBotJson, parseBotList, parseChats, parseDone } from './bots.ts'
import type { BotBody, ChatFacts, RawBot } from './bots.ts'
import { FINISHED_SHOW_MS, STALE_MS, allWorkerHomes, liveDispatches, liveWorkers, subsFromFiles, workersFromItems } from './subagents.ts'
import type { Sub, SubFile } from './subagents.ts'
import { waitsFromItems } from './decide.ts'
import { linksFromItems, mayStillSettle } from './finishes.ts'
import type { WorkerLink } from './finishes.ts'
import { todoFromBeads, todoFromTasks } from './todos.ts'
import type { BeadsMemory, TaskFile, TodoAdapter, TodoAgent, TodoList, TodoMemory } from './todos.ts'
import type { Wait } from './decide.ts'
import type { BeadsPair } from './config.ts'
import type { Account } from './claude-switch.ts'

export type FileStamp = { mtimeMs: number; size: number } | null
export const stampOf = async (path: string): Promise<FileStamp> => {
  try {
    const s = await stat(path)
    return { mtimeMs: s.mtimeMs, size: s.size }
  } catch {
    return null
  }
}

// A session transcript is <projects root>/<project dir>/<sessionId>.jsonl. The project dir name is Claude Code's own encoding of
// the folder, so find it by session id. Two roots hold transcripts: ~/.claude/projects and, for sessions Orca starts under a
// profile, <Orca user data>/claude-profiles/<id>/home/projects. The newest hit wins.
const found = new Map<string, string>()
const missed = new Map<string, number>() // a session with no transcript (another agent kind, or not written yet) is looked for again after a minute
const MISS_RETRY_MS = 60_000
async function roots(): Promise<string[]> {
  const out = [join(homedir(), '.claude', 'projects')]
  const profiles = join(homedir(), 'Library', 'Application Support', 'orca', 'claude-profiles')
  try {
    for (const id of await readdir(profiles)) out.push(join(profiles, id, 'home', 'projects'))
  } catch {
    /* no Orca profiles on this machine */
  }
  return out
}
// ---------------------------------------------------------------- to-do lists (src/todos.ts): Claude Code's task files
// <root>/<sessionId>/<n>.json, where a root is ~/.claude/tasks or an Orca profile's home/tasks (on this machine those are symlinks to the
// first). A listing and a stat of each file every poll; a file is read again only when its mtime or size changed. Never the transcript.
async function taskRoots(): Promise<string[]> {
  const out = [join(homedir(), '.claude', 'tasks')]
  const profiles = join(homedir(), 'Library', 'Application Support', 'orca', 'claude-profiles')
  try {
    for (const id of await readdir(profiles)) out.push(join(profiles, id, 'home', 'tasks'))
  } catch {
    /* no Orca profiles on this machine */
  }
  return out
}
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/
/** The Claude Code task-files adapter. rootsIn: where to look (tests); by default ~/.claude/tasks and Orca's profile homes. */
export function claudeTasksAdapter(rootsIn?: string[]): TodoAdapter {
  const files = new Map<string, Map<string, { mtimeMs: number; size: number; text: string | null }>>()
  const memos = new Map<string, TodoMemory>()
  return {
    name: 'claude-tasks',
    async read(agent: TodoAgent, now: number): Promise<TodoList | null> {
      const sessionId = agent.sessionId
      if (!SESSION_ID.test(sessionId) || sessionId.includes('..')) return null
      for (const root of rootsIn ?? (await taskRoots())) {
        const dir = join(root, sessionId)
        let names: string[]
        try {
          names = (await readdir(dir)).filter((n) => n.endsWith('.json'))
        } catch {
          continue
        }
        const had = files.get(sessionId) ?? new Map()
        const next = new Map<string, { mtimeMs: number; size: number; text: string | null }>()
        const out: TaskFile[] = []
        for (const n of names) {
          const st = await stampOf(join(dir, n))
          if (!st) continue
          const old = had.get(n)
          let text = old && old.mtimeMs === st.mtimeMs && old.size === st.size ? old.text : null
          if (text === null && st.size <= 64 * 1024) {
            try {
              const fh = await open(join(dir, n), 'r')
              try {
                text = await fh.readFile('utf8')
              } finally {
                await fh.close()
              }
            } catch {
              text = null
            }
          }
          next.set(n, { ...st, text })
          out.push({ name: n, text, mtimeMs: st.mtimeMs })
        }
        files.set(sessionId, next)
        const r = todoFromTasks(out, memos.get(sessionId) ?? null, now)
        memos.set(sessionId, r.memo)
        return r.list
      }
      return null
    }
  }
}

// ---------------------------------------------------------------- to-do lists (src/todos.ts): Beads, asked before the task files
// Only when `bd` is on the PATH (or in Homebrew's or Go's usual folder) and the agent's workspace has a beads store: BEADS_DIR when set,
// else <workspace>/.beads, else, for a git worktree, .beads in the main checkout (bd finds that one too, through the git common dir), else
// the store the person paired with the repo in the gear (beadsStores), for one kept outside the repo: nothing in the repo names it, and
// Beads' own pointers are BEADS_DIR, which Orbit cannot see in an agent's environment, and .beads/redirect, a file in the repo.
// In a repo that tracks its beads every worktree has a .beads folder with no database in it; that one is not a store, the main checkout's is.
// With no store nothing runs. Then `bd list --json --flat --all --limit 0 --readonly`, at most once per store every BEADS_MS whatever the
// number of agents, an argument list with no shell; titles and states are kept (todos.ts), descriptions dropped. bd is told the store by
// -C <workspace> for one in the repo, by BEADS_DIR for one that was named: -C overrides BEADS_DIR (bd 1.4.0), so a named store gets no -C
// and runs beside the store, never in the repo.
const BEADS_MS = 10_000
// A run costs about 0.3 s of CPU and 125 MB, so an embedded store that nothing wrote since Orbit's own last run is not listed again. bd writes
// a few of the store's files even on a read, so the stamp is taken after the run; a change in the moment between the two would be missed,
// so after BEADS_MAX_MS it runs anyway. A store that lives elsewhere (a server, a redirect) shows no change here and is listed every time.
const BEADS_MAX_MS = 60_000
const BD_DIRS = ['/opt/homebrew/bin', '/usr/local/bin', join(homedir(), '.local', 'bin'), join(homedir(), 'go', 'bin')]
async function findBd(): Promise<string | null> {
  for (const d of [...(process.env.PATH ?? '').split(delimiter).filter(Boolean), ...BD_DIRS]) {
    const p = join(d, 'bd')
    const st = await stat(p).catch(() => null)
    if (st && st.isFile()) return p
  }
  return null
}
const isDir = async (p: string): Promise<boolean> => !!(await stat(p).catch(() => null))?.isDirectory()
/** What a .beads folder holds, beyond the files git tracks, when its store is there (a database, or where to find one). */
const STORE_PARTS = ['embeddeddolt', 'dolt', 'proxieddb', 'redirect', 'http_target.json']
const hasStore = async (beads: string): Promise<boolean> => {
  for (const name of STORE_PARTS) if (await stat(join(beads, name)).catch(() => null)) return true
  return false
}
/** The name, size and mtime of every file in an embedded store; null when the store is of another kind or cannot be read. */
async function storeStamp(beads: string): Promise<string | null> {
  for (const name of STORE_PARTS) if (name !== 'embeddeddolt' && (await stat(join(beads, name)).catch(() => null))) return null
  const out: string[] = []
  const walk = async (dir: string): Promise<void> => {
    for (const n of (await readdir(dir)).sort()) {
      const s = await stat(join(dir, n))
      if (s.isDirectory()) await walk(join(dir, n))
      else out.push(`${join(dir, n)} ${s.size} ${s.mtimeMs}`)
    }
  }
  try {
    await walk(join(beads, 'embeddeddolt'))
  } catch {
    return null
  }
  return out.length ? out.join('\n') : null
}
type Env = Record<string, string | undefined>
const fromHome = (p: string, env: Env): string => (/^~(?=$|[\\/])/.test(p) ? join(env.HOME ?? homedir(), p.slice(1)) : p)
const real = (p: string): Promise<string> => realpath(p).catch(() => resolve(p))
/** The git folder a checkout shares with its worktrees; null when the folder is not the top of a checkout. */
async function gitCommon(path: string): Promise<string | null> {
  if (await isDir(join(path, '.git'))) return join(path, '.git')
  // a git worktree: .git is a file "gitdir: <main>/.git/worktrees/<name>", whose commondir file names <main>/.git
  const m = /^gitdir:\s*(.+)$/m.exec(await readFile(join(path, '.git'), 'utf8').catch(() => ''))
  if (!m) return null
  const gitdir = isAbsolute(m[1].trim()) ? m[1].trim() : resolve(path, m[1].trim())
  const common = (await readFile(join(gitdir, 'commondir'), 'utf8').catch(() => '')).trim()
  return common ? resolve(gitdir, common) : dirname(dirname(gitdir))
}
/** The store in the folder the person named: the folder itself, or the .beads in it. */
async function namedStore(dir: string, env: Env): Promise<string | null> {
  const at = fromHome(dir, env)
  for (const p of [join(at, '.beads'), at]) if ((await isDir(p)) && (await hasStore(p))) return p
  return null
}
/** What to tell the person about a pair that cannot work; '' when both folders are there. */
export async function beadsNote(pair: BeadsPair, env: Env = process.env): Promise<string> {
  for (const p of [pair.repo, pair.beads]) if (!(await isDir(fromHome(p, env)))) return `No folder at ${p}.`
  return (await namedStore(pair.beads, env)) ? '' : `No Beads store in ${pair.beads}.`
}
type Store = { dir: string; named: boolean } // named: by BEADS_DIR or a pair, so bd has to be told
async function findStore(path: string, env: Env, pairs: BeadsPair[]): Promise<Store | null> {
  if (env.BEADS_DIR && (await isDir(env.BEADS_DIR))) return { dir: env.BEADS_DIR, named: true }
  if (!path) return null
  const common = await gitCommon(path)
  const inRepo: string[] = []
  for (const p of common ? [path, dirname(common)] : [path]) if (await isDir(join(p, '.beads'))) inRepo.push(join(p, '.beads'))
  for (const dir of inRepo) if (await hasStore(dir)) return { dir, named: false }
  if (pairs.length) {
    const same = async (p: string): Promise<string> => real((await gitCommon(p)) ?? p)
    const mine = await same(path)
    for (const p of pairs) {
      if ((await same(fromHome(p.repo, env))) !== mine) continue
      const dir = await namedStore(p.beads, env)
      if (dir) return { dir, named: true }
    }
  }
  const last = inRepo.at(-1) // a .beads folder with no database Orbit knows: bd may still find one
  return last ? { dir: last, named: false } : null
}
/** The beads store an agent's workspace uses, or null when it has none (then bd is never run for it). */
export const beadsStoreOf = async (path: string, env: Env = process.env, pairs: BeadsPair[] = []): Promise<string | null> => (await findStore(path, env, pairs))?.dir ?? null
// on, stores: the gear's Beads switch and its pairs, asked at each read so a change needs no restart.
export type BeadsDeps = { exec?: Exec; bin?: string | null; env?: Env; on?: () => boolean; stores?: () => BeadsPair[] }
export function beadsAdapter(deps: BeadsDeps = {}): TodoAdapter {
  const exec = deps.exec ?? execCli
  let bin: Promise<string | null> | null = deps.bin !== undefined ? Promise.resolve(deps.bin) : null
  type Read = { at: number; ran: number; stamp: string | null; issues: Promise<unknown> } // at: last looked at; ran: last listed by bd
  const reads = new Map<string, Read>() // by store
  const memos = new Map<string, BeadsMemory>() // by session
  return {
    name: 'beads',
    async read(agent: TodoAgent, now: number): Promise<TodoList | null> {
      if (!agent.path || deps.on?.() === false) return null
      const store = await findStore(agent.path, deps.env ?? process.env, deps.stores?.() ?? [])
      if (!store) return null
      bin ??= findBd()
      const bd = await bin
      if (!bd) return null
      const key = await real(store.dir)
      let r = reads.get(key)
      if (!r || now - r.at >= BEADS_MS) {
        const was = r
        const list = ['list', '--json', '--flat', '--all', '--limit', '0', '--readonly']
        const mine: Read = { at: now, ran: now, stamp: null, issues: Promise.resolve(null) }
        mine.issues = (async () => {
          if (was?.stamp && now - was.ran < BEADS_MAX_MS && (await storeStamp(key)) === was.stamp) {
            mine.ran = was.ran
            mine.stamp = was.stamp
            return was.issues
          }
          const x = await (store.named ? exec(bd, list, undefined, { env: { BEADS_DIR: store.dir }, cwd: dirname(store.dir) }) : exec(bd, ['-C', agent.path as string, ...list]))
          if (x.code !== 0) return null
          try {
            const issues = JSON.parse(x.stdout) as unknown
            mine.stamp = await storeStamp(key)
            return issues
          } catch {
            return null
          }
        })()
        r = mine
        reads.set(key, r)
      }
      const issues = await r.issues
      if (!Array.isArray(issues)) return null
      const out = todoFromBeads(issues, [agent.sessionId, ...agent.names], memos.get(agent.sessionId) ?? null, now)
      memos.set(agent.sessionId, out.memo)
      return out.list
    }
  }
}
/** What the gear's To-do lists section says of Beads: is bd here, which projects have a store of their own, and what is wrong with a pair. */
export type BeadsSetup = { on: boolean; bd: boolean; found: { repo: string; store: string }[]; pairs: (BeadsPair & { note: string })[] }
export async function beadsSetup(o: { on: boolean; pairs: BeadsPair[]; projects: { name: string; path: string }[]; bin?: string | null; env?: Env }): Promise<BeadsSetup> {
  const env = o.env ?? process.env
  const found: BeadsSetup['found'] = []
  for (const p of o.projects) {
    const store = await findStore(p.path, { ...env, BEADS_DIR: undefined }, [])
    if (store && (await hasStore(store.dir)) && !found.some((f) => f.store === store.dir)) found.push({ repo: p.name, store: store.dir })
  }
  const pairs = await Promise.all(o.pairs.map(async (p) => ({ ...p, note: await beadsNote(p, env) })))
  return { on: o.on, bd: (o.bin !== undefined ? o.bin : await findBd()) !== null, found, pairs }
}

/** The Claude accounts on this computer (claude-switch.ts): ~/.claude and each of Orca's own, named by the email `orca account list` gives;
 * with no answer in 3 s, by the start of its id. */
export async function claudeAccounts(exec: Exec = execCli, bins: string[] = CLI_BINS): Promise<Account[]> {
  const out: Account[] = []
  if (await isDir(join(homedir(), '.claude'))) out.push({ name: '~/.claude', dir: join(homedir(), '.claude'), orca: false })
  const profiles = join(homedir(), 'Library', 'Application Support', 'orca', 'claude-profiles')
  const ids: string[] = []
  for (const id of await readdir(profiles).catch(() => [] as string[])) if (await isDir(join(profiles, id, 'home'))) ids.push(id)
  if (!ids.length) return out
  const ask = async (): Promise<Map<string, string>> => {
    for (const b of bins) {
      const r = await exec(b, ['account', 'list', '--json'])
      if (r.code !== 'ENOENT' && r.code !== 'EACCES') return accountNames(r.stdout)
    }
    return new Map()
  }
  const names = await Promise.race([ask(), new Promise<Map<string, string>>((done) => void setTimeout(() => done(new Map()), 3000))])
  for (const id of ids) out.push({ name: `Orca account ${names.get(id) ?? id.slice(0, 8)}`, dir: join(profiles, id, 'home'), orca: true })
  return out
}
/** `orca account list --json`: each Claude account's email by its id, and nothing else of it. */
export function accountNames(stdout: string): Map<string, string> {
  const out = new Map<string, string>()
  try {
    const j = JSON.parse(stdout) as { result?: { claude?: { accounts?: unknown } }; claude?: { accounts?: unknown } }
    const list = (j.result ?? j).claude?.accounts
    for (const a of Array.isArray(list) ? (list as { id?: unknown; email?: unknown }[]) : []) if (typeof a?.id === 'string' && typeof a.email === 'string') out.set(a.id, a.email)
  } catch {
    /* another shape, or no answer: the ids stand in */
  }
  return out
}

/** Claude Code's folder name for a working directory: every character that is not a letter or digit becomes '-'. */
export const projectDirOf = (path: string): string => path.replace(/[^A-Za-z0-9]/g, '-')
/** When anything last wrote a Claude Code transcript for this working directory: the newest mtime of the .jsonl files directly in its
 * project folder under each root (a listing and a stat of each, never a read); null when there is none. For a bot's worker: a chat worker's Orca session id names no transcript, but its worktree's project folder holds it. */
export async function folderActiveAt(path: string, rootsIn?: string[]): Promise<number | null> {
  if (!path) return null
  let best: number | null = null
  for (const root of rootsIn ?? (await roots())) {
    const dir = join(root, projectDirOf(path))
    let names: string[] = []
    try {
      names = await readdir(dir)
    } catch {
      continue
    }
    for (const n of names) {
      if (!n.endsWith('.jsonl')) continue
      const st = await stampOf(join(dir, n))
      if (st && (best === null || st.mtimeMs > best)) best = st.mtimeMs
    }
  }
  return best
}
export async function findTranscript(sessionId: string): Promise<string | null> {
  const hit = found.get(sessionId)
  if (hit && (await stampOf(hit))) return hit
  const miss = missed.get(sessionId)
  if (miss && Date.now() - miss < MISS_RETRY_MS) return null
  let best: { path: string; mtimeMs: number } | null = null
  for (const root of await roots()) {
    let dirs: string[] = []
    try {
      dirs = await readdir(root)
    } catch {
      continue
    }
    for (const d of dirs) {
      const p = join(root, d, `${sessionId}.jsonl`)
      const st = await stampOf(p)
      if (st && (!best || st.mtimeMs > best.mtimeMs)) best = { path: p, mtimeMs: st.mtimeMs }
    }
  }
  if (best) found.set(sessionId, best.path)
  else missed.set(sessionId, Date.now())
  return best ? best.path : null
}

/**
 * The Claude Code subagents of the session whose transcript is `transcriptPath` (src/subagents.ts says what the files are). Reads the
 * folder listing, a stat of each file, and only the small meta.json of a pair that could still be drawn; never a subagent's transcript.
 */
export async function readSubagents(transcriptPath: string, now: number): Promise<Sub[]> {
  const dir = join(transcriptPath.replace(/\.jsonl$/, ''), 'subagents')
  let names: string[]
  try {
    names = await readdir(dir)
  } catch {
    return [] // no subagent ever ran in this session
  }
  const files: SubFile[] = []
  for (const n of names) {
    const m = /^agent-([A-Za-z0-9_-]+)\.meta\.json$/.exec(n)
    if (!m) continue
    const id = m[1] as string
    const ms = await stampOf(join(dir, n))
    let js: { mtimeMs: number; birthtimeMs: number } | null = null
    try {
      js = await stat(join(dir, `agent-${id}.jsonl`))
    } catch {
      js = null
    }
    const newest = Math.max(ms?.mtimeMs ?? 0, js?.mtimeMs ?? 0)
    if (now - newest > Math.max(STALE_MS, FINISHED_SHOW_MS)) continue // too old to draw either way: skip the read
    let meta: string | null = null
    try {
      const fh = await open(join(dir, n), 'r')
      try {
        meta = await fh.readFile('utf8')
      } finally {
        await fh.close()
      }
    } catch {
      meta = null
    }
    files.push({ id, meta, metaMtimeMs: ms?.mtimeMs ?? null, jsonlMtimeMs: js?.mtimeMs ?? null, jsonlBirthMs: js?.birthtimeMs ?? null })
  }
  return subsFromFiles(files, now)
}

// ---------------------------------------------------------------- Orca bots (the `bots` setting): the one place the worker runs a command
// The `orca` CLI is an optional dependency. The plugin API has no bots call, so the worker asks the CLI the same two questions a
// person would (`orca bot list --json`, `orca bot chats --bot <name> --json`). A trusted worker may run commands and needs no
// capability for it. Missing CLI, a non-zero exit, a timeout or output that is not the expected JSON all give an empty result with
// the reason in `error`; nothing here throws.
export type CliResult = { code: string | number | null; stdout: string }
// input: text for the command's standard input (the one command that writes takes its message body there, never on the command line).
// opts: variables added to the worker's own environment, and the folder to run in.
export type Exec = (file: string, args: string[], input?: string, opts?: { env: Record<string, string>; cwd: string }) => Promise<CliResult>
export const CLI_BINS = ['orca', '/Applications/Orca.app/Contents/Resources/bin/orca'] // PATH first, then where the macOS app keeps it
const CLI_TIMEOUT_MS = 20_000
const CLI_MAX_BUFFER = 8 * 1024 * 1024
const CHATS_CONCURRENCY = 3

/** No shell: each argument is one argv entry, so a bot name with spaces or quotes is passed as is. */
export const execCli: Exec = (file, args, input, opts) =>
  new Promise((resolve) => {
    const child = execFile(file, args, { timeout: CLI_TIMEOUT_MS, maxBuffer: CLI_MAX_BUFFER, windowsHide: true, ...(opts ? { cwd: opts.cwd, env: { ...process.env, ...opts.env } } : {}) }, (err, stdout) => {
      resolve({ code: err ? (err.killed ? 'timeout' : (err.code ?? 'error')) : 0, stdout: typeof stdout === 'string' ? stdout : '' })
    })
    child.stdin?.on('error', () => {}) // a command that exits before reading its input must not crash the worker
    child.stdin?.end(input ?? '')
  })

/** absent: no orca CLI here, or one too old to know `bot list` (it prints "Unknown command: bot list"). Not a failure: there are no bots. */
// links: every bot's worker links seen on this read, for the history (finishes.ts), each with its worktree when known.
export type BotRead = { bodies: BotBody[]; unreachable: number; error: string | null; bin: string | null; waits: Wait[]; links: WorkerLink[]; absent?: boolean }

/** The live Orca workers' dispatch ids, asked once per poll; null when the list cannot be read. */
export async function readLiveDispatches(bin: string, exec: Exec = execCli): Promise<Set<string> | null> {
  return liveDispatches((await exec(bin, ['orchestration', 'worker-list', '--terminal-state', 'active', '--limit', '100', '--json'])).stdout)
}
/** The same list with each live worker's workspace (subagents.ts liveWorkers); null when it cannot be read. */
export async function readLiveWorkers(bin: string, exec: Exec = execCli): Promise<Map<string, string> | null> {
  return liveWorkers((await exec(bin, ['orchestration', 'worker-list', '--terminal-state', 'active', '--limit', '100', '--json'])).stdout)
}
/** The newest 100 workers' worktrees by dispatch id, ended ones too: for a finish whose worker Orbit never saw running. */
export async function readWorkerHomes(bin: string, exec: Exec = execCli): Promise<Map<string, string>> {
  return allWorkerHomes((await exec(bin, ['orchestration', 'worker-list', '--limit', '100', '--json'])).stdout)
}
// A bot's item list leaves out closed items, so a worker whose item closed since the last poll (or while no Orbit ran) is on the closed
// ones only. They are read when the bot's closed count changed, newest change first, back to the last read (an hour over), and again
// while one of them still has a worker out. `seen` is the caller's, by bot id; `since` is how far back a first read goes.
export type ClosedReads = { seen: Map<string, { closed: string; at: number }>; since: number }
const CLOSED_OVERLAP_MS = 60 * 60 * 1000
const CLOSED_PAGES = 20
async function readClosed(bin: string, bot: { id: string; name: string }, closed: string, c: ClosedReads, now: number, exec: Exec): Promise<WorkerLink[]> {
  const was = c.seen.get(bot.id)
  if (!closed || closed === '0/0' || was?.closed === closed) return []
  const floor = was ? was.at - CLOSED_OVERLAP_MS : c.since
  const out: WorkerLink[] = []
  let cursor: string | null = null
  for (let n = 0; n < CLOSED_PAGES; n++) {
    const p = linksFromItems((await exec(bin, ['bot', 'item', 'list', '--bot', bot.name, '--status', 'done,canceled', '--limit', '100', ...(cursor ? ['--cursor', cursor] : []), '--json'])).stdout, bot)
    if (!p) return out // not remembered as read, so the next poll tries again
    out.push(...p.links)
    if (!p.next || p.oldest < floor) break
    cursor = p.next
  }
  if (!out.some((l) => mayStillSettle(l, now))) c.seen.set(bot.id, { closed, at: now })
  return out
}
const HOMES_MAX = 400 // workspaces remembered for workers that have ended (newest kept)

/** Does this chat's last turn end asking the person something (bots.ts parseAsked)? An unreadable chat is not a question. */
export async function readAsked(bin: string, chat: string, exec: Exec = execCli): Promise<boolean> {
  if (chat.startsWith('-')) return false // would read as a flag
  const a = parseAsked((await exec(bin, ['agent', 'read', chat, '--limit', '6', '--json'])).stdout)
  return a.ok && a.value
}

// homes: a map the caller keeps across polls, dispatch id -> workspace. A live worker's workspace is noted in it, so once its link settles
// and the worker leaves the active list, its astronaut still knows its project for the 90 s it shows as done.
// botsDir: where the bots' bot.json files are (readBindings; tests point it at a temp folder).
export async function readBots(opts: { now?: number; bins?: string[]; exec?: Exec; homes?: Map<string, string>; botsDir?: string; closed?: ClosedReads }): Promise<BotRead> {
  const exec = opts.exec ?? execCli
  const bins = opts.bins && opts.bins.length ? opts.bins : CLI_BINS
  let bin: string | null = null
  let list: { code: string | number | null; stdout: string } | null = null
  for (const b of bins) {
    const r = await exec(b, ['bot', 'list', '--json'])
    if (r.code === 'ENOENT' || r.code === 'EACCES') continue // not here: try the next place
    bin = b
    list = r
    break
  }
  if (!bin || !list) return { bodies: [], unreachable: 0, error: 'the orca CLI was not found', bin: null, waits: [], links: [], absent: true }
  if (list.code !== 0 && /unknown command/i.test(list.stdout)) return { bodies: [], unreachable: 0, error: 'this orca CLI has no `bot list`', bin, waits: [], links: [], absent: true }
  const parsed = parseBotList(list.stdout)
  if (!parsed.ok) return { bodies: [], unreachable: 0, error: list.code === 0 ? parsed.error : `orca bot list failed (${list.code}): ${parsed.error}`, bin, waits: [], links: [] }
  const waits: Wait[] = [] // the items that wait on the person (decide.ts), from the same item list the workers come from
  const links: WorkerLink[] = []
  const { bots, unreachable } = parsed.value
  const facts = new Map<string, ChatFacts>()
  const live = bots.length ? await readLiveWorkers(bin, exec) : null
  const homes = opts.homes ?? new Map<string, string>()
  if (live) for (const [id, ws] of live) if (ws) homes.delete(id), homes.set(id, ws) // newest last
  while (homes.size > HOMES_MAX) homes.delete(homes.keys().next().value as string)
  let next = 0
  const run = async (): Promise<void> => {
    while (next < bots.length) {
      const b: RawBot = bots[next++] as RawBot
      if (b.name.startsWith('-')) continue // would read as a flag; such a bot is drawn with no chat to open
      const r = await exec(bin as string, ['bot', 'chats', '--bot', b.name, '--json'])
      const f = parseChats(r.stdout)
      if (!f.ok) continue
      // Did its last turn end asking the person something (bots.ts parseAsked)? Read from the chat a click opens.
      const chat = f.value.chat
      const itemsOut = (await exec(bin as string, ['bot', 'item', 'list', '--bot', b.name, '--json'])).stdout
      const workers = workersFromItems(itemsOut, opts.now ?? Date.now(), live, homes)
      waits.push(...waitsFromItems(itemsOut, { id: b.id, name: b.name }))
      const open = opts.closed ? linksFromItems(itemsOut, { id: b.id, name: b.name }) : null
      if (opts.closed && open) links.push(...(await readClosed(bin as string, { id: b.id, name: b.name }, open.closed, opts.closed, opts.now ?? Date.now(), exec)), ...open.links)
      if (chat && !chat.startsWith('-')) facts.set(b.id, { ...f.value, workers, asked: await readAsked(bin as string, chat, exec) })
      else facts.set(b.id, { ...f.value, workers })
    }
  }
  await Promise.all(Array.from({ length: Math.min(CHATS_CONCURRENCY, bots.length) }, run))
  return { bodies: botBodies(bots, facts, new Map(), await readBindings(opts.botsDir)), unreachable, error: null, bin, waits, links: links.map((l) => (homes.has(l.id) ? { ...l, home: homes.get(l.id) } : l)) }
}

/** Each bot's bound project ids (bots.ts parseBotJson), by bot id, from <dir>/<folder>/bot.json; Orca keeps a bot in ~/.orca/bots/<folder>
 * (`orca bot list --help`), and the folder is not always its name (a second bot named Scout lives in scout-2), so the id joins it to the
 * CLI's list. A folder with no readable bot.json is skipped; a missing dir is no bindings. */
export const BOTS_DIR = join(homedir(), '.orca', 'bots')
export async function readBindings(dir: string = BOTS_DIR): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>()
  let names: string[]
  try {
    names = await readdir(dir)
  } catch {
    return out
  }
  for (const n of names) {
    let text: string
    try {
      const fh = await open(join(dir, n, 'bot.json'), 'r')
      try {
        text = await fh.readFile('utf8')
      } finally {
        await fh.close()
      }
    } catch {
      continue
    }
    const b = parseBotJson(text)
    if (b) out.set(b.id, b.projects)
  }
  return out
}

/** A click on a bot: `orca bot chats open <chat> --bot <name> --focus`. The chat id and name come from the last read, never from the panel. */
export async function openBotChat(opts: { bin: string; chat: string; name: string; exec?: Exec }): Promise<{ ok: boolean; message: string }> {
  if (opts.chat.startsWith('-') || opts.name.startsWith('-')) return { ok: false, message: 'That chat id or bot name cannot be passed to the CLI.' }
  const r = await (opts.exec ?? execCli)(opts.bin, ['bot', 'chats', 'open', opts.chat, '--bot', opts.name, '--focus', '--json'])
  if (r.code === 'ENOENT') return { ok: false, message: 'The orca CLI was not found.' }
  const done = parseDone(r.stdout)
  if (done.ok) return { ok: true, message: 'Opened its chat.' }
  return { ok: false, message: r.code === 0 || r.stdout.trim() ? done.error : `The CLI failed (${r.code}).` }
}

/** "Answer in Orca": the item itself, with its question's buttons, by Orca's own link (`orca://bot/<bot id>?botItem=<n>`; seen to land there
 * 2026-12-23). The CLI has no command for it, so macOS opens the link; elsewhere, or when it does not open, the chat that owns the item. */
export async function openBotItem(opts: { bin: string; botId: string; number: number; chat: string | null; name: string; exec?: Exec }): Promise<{ ok: boolean; message: string }> {
  if (process.platform === 'darwin') {
    const r = await (opts.exec ?? execCli)('/usr/bin/open', [`orca://bot/${encodeURIComponent(opts.botId)}?botItem=${opts.number}`])
    if (r.code === 0) return { ok: true, message: `Opened item ${opts.number}.` }
  }
  if (!opts.chat) return { ok: false, message: `Orca did not open item ${opts.number}: open it from ${opts.name}'s chat.` }
  return openBotChat({ bin: opts.bin, chat: opts.chat, name: opts.name, exec: opts.exec })
}
