// The worker's outside sources: the orca CLI (the optional bot ring and each bot's workers) and the folder listing of a session's
// subagents. Read-only: nothing here writes a file.
import { execFile } from 'node:child_process'
import { open, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { botBodies, parseAsked, parseBotJson, parseBotList, parseChats, parseDone } from './bots.ts'
import type { BotBody, ChatFacts, RawBot } from './bots.ts'
import { FINISHED_SHOW_MS, STALE_MS, liveDispatches, liveWorkers, subsFromFiles, workersFromItems } from './subagents.ts'
import type { Sub, SubFile } from './subagents.ts'
import { waitsFromItems } from './decide.ts'
import type { Wait } from './decide.ts'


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
export type Exec = (file: string, args: string[], input?: string) => Promise<CliResult>
export const CLI_BINS = ['orca', '/Applications/Orca.app/Contents/Resources/bin/orca'] // PATH first, then where the macOS app keeps it
const CLI_TIMEOUT_MS = 20_000
const CLI_MAX_BUFFER = 8 * 1024 * 1024
const CHATS_CONCURRENCY = 3

/** No shell: each argument is one argv entry, so a bot name with spaces or quotes is passed as is. */
export const execCli: Exec = (file, args, input) =>
  new Promise((resolve) => {
    const child = execFile(file, args, { timeout: CLI_TIMEOUT_MS, maxBuffer: CLI_MAX_BUFFER, windowsHide: true }, (err, stdout) => {
      resolve({ code: err ? (err.killed ? 'timeout' : (err.code ?? 'error')) : 0, stdout: typeof stdout === 'string' ? stdout : '' })
    })
    child.stdin?.on('error', () => {}) // a command that exits before reading its input must not crash the worker
    child.stdin?.end(input ?? '')
  })

export type BotRead = { bodies: BotBody[]; unreachable: number; error: string | null; bin: string | null; waits: Wait[] }

/** The live Orca workers' dispatch ids, asked once per poll; null when the list cannot be read. */
export async function readLiveDispatches(bin: string, exec: Exec = execCli): Promise<Set<string> | null> {
  return liveDispatches((await exec(bin, ['orchestration', 'worker-list', '--terminal-state', 'active', '--limit', '100', '--json'])).stdout)
}
/** The same list with each live worker's workspace (subagents.ts liveWorkers); null when it cannot be read. */
export async function readLiveWorkers(bin: string, exec: Exec = execCli): Promise<Map<string, string> | null> {
  return liveWorkers((await exec(bin, ['orchestration', 'worker-list', '--terminal-state', 'active', '--limit', '100', '--json'])).stdout)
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
export async function readBots(opts: { now?: number; bins?: string[]; exec?: Exec; homes?: Map<string, string>; botsDir?: string }): Promise<BotRead> {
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
  if (!bin || !list) return { bodies: [], unreachable: 0, error: 'the orca CLI was not found', bin: null, waits: [] }
  const parsed = parseBotList(list.stdout)
  if (!parsed.ok) return { bodies: [], unreachable: 0, error: list.code === 0 ? parsed.error : `orca bot list failed (${list.code}): ${parsed.error}`, bin, waits: [] }
  const waits: Wait[] = [] // the items that wait on the person (decide.ts), from the same item list the workers come from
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
      if (chat && !chat.startsWith('-')) facts.set(b.id, { ...f.value, workers, asked: await readAsked(bin as string, chat, exec) })
      else facts.set(b.id, { ...f.value, workers })
    }
  }
  await Promise.all(Array.from({ length: Math.min(CHATS_CONCURRENCY, bots.length) }, run))
  return { bodies: botBodies(bots, facts, new Map(), await readBindings(opts.botsDir)), unreachable, error: null, bin, waits }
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
