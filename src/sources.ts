// The worker's one outside source: the orca CLI, for the optional bot ring.
import { execFile } from 'node:child_process'

import { botBodies, parseAsked, parseBotList, parseChats, parseDone } from './bots.ts'
import type { BotBody, ChatFacts, RawBot } from './bots.ts'

// ---------------------------------------------------------------- Orca bots (the `bots` setting): the one place the worker runs a command
// The `orca` CLI is an optional dependency. The plugin API has no bots call, so the worker asks the CLI the same two questions a
// person would (`orca bot list --json`, `orca bot chats --bot <name> --json`). A trusted worker may run commands and needs no
// capability for it. Missing CLI, a non-zero exit, a timeout or output that is not the expected JSON all give an empty result with
// the reason in `error`; nothing here throws.
export type CliResult = { code: string | number | null; stdout: string }
export type Exec = (file: string, args: string[]) => Promise<CliResult>
export const CLI_BINS = ['orca', '/Applications/Orca.app/Contents/Resources/bin/orca'] // PATH first, then where the macOS app keeps it
const CLI_TIMEOUT_MS = 20_000
const CLI_MAX_BUFFER = 8 * 1024 * 1024
const CHATS_CONCURRENCY = 3

/** No shell: each argument is one argv entry, so a bot name with spaces or quotes is passed as is. */
export const execCli: Exec = (file, args) =>
  new Promise((resolve) => {
    execFile(file, args, { timeout: CLI_TIMEOUT_MS, maxBuffer: CLI_MAX_BUFFER, windowsHide: true }, (err, stdout) => {
      resolve({ code: err ? (err.killed ? 'timeout' : (err.code ?? 'error')) : 0, stdout: typeof stdout === 'string' ? stdout : '' })
    })
  })

export type BotRead = { bodies: BotBody[]; unreachable: number; error: string | null; bin: string | null }

/** Does this chat's last turn end asking the person something (bots.ts parseAsked)? An unreadable chat is not a question. */
export async function readAsked(bin: string, chat: string, exec: Exec = execCli): Promise<boolean> {
  if (chat.startsWith('-')) return false // would read as a flag
  const a = parseAsked((await exec(bin, ['agent', 'read', chat, '--limit', '6', '--json'])).stdout)
  return a.ok && a.value
}

export async function readBots(opts: { now?: number; bins?: string[]; exec?: Exec }): Promise<BotRead> {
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
  if (!bin || !list) return { bodies: [], unreachable: 0, error: 'the orca CLI was not found', bin: null }
  const parsed = parseBotList(list.stdout)
  if (!parsed.ok) return { bodies: [], unreachable: 0, error: list.code === 0 ? parsed.error : `orca bot list failed (${list.code}): ${parsed.error}`, bin }
  const { bots, unreachable } = parsed.value
  const facts = new Map<string, ChatFacts>()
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
      if (chat && !chat.startsWith('-')) facts.set(b.id, { ...f.value, asked: await readAsked(bin as string, chat, exec) })
      else facts.set(b.id, f.value)
    }
  }
  await Promise.all(Array.from({ length: Math.min(CHATS_CONCURRENCY, bots.length) }, run))
  return { bodies: botBodies(bots, facts), unreachable, error: null, bin }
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
