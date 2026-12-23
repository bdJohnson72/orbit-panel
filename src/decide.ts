// The decide-now drawer (Orbit 1.3), the pure half. Items that wait on the person come from `orca bot item list --bot <id> --json`,
// which the bot poll already runs (sources.ts readBots). A choice is sent only after `orca bot item show <n> --json` reads the item
// again and finds the same question still waiting (checkFresh), and only once (the worker keeps a sent register). The read-again and
// send-once rules follow Regia (github.com/cryptosecco/orca-regia-plugin, MIT): the message carries the item, the question, the exact
// option label and the time, and its body goes on standard input, never on the command line.
// No imports: a test loads a mutated copy of this file from a temp folder.

export type Question = { prompt: string; options: string[]; rec: number | null }
/** One item that waits on the person. key = bot id : item uid : question event; a new question on the same item is a new wait. since: its
 * last activity. chat: the chat that owns it. */
export type Wait = { key: string; botId: string; bot: string; number: number; title: string; since: number; chat: string | null; questions: Question[] }

const MAX_QUESTIONS = 5 // Orca's own limits for an item's ask
const MAX_OPTIONS = 8
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const list = (v: unknown): any[] => (Array.isArray(v) ? v : [])

/** The questions of an item's `question`: `ask.questions` (prompt, options, recommended index) or else `decisions` (question, replies). */
export function questionsOf(q: any): Question[] {
  if (!q || typeof q !== 'object') return []
  const raw = list(q.ask?.questions).length
    ? list(q.ask.questions).map((d) => ({ prompt: d?.prompt, options: list(d?.options).map((o) => o?.label), rec: Number.isInteger(d?.recommended) ? (d.recommended as number) : -1 }))
    : list(q.decisions).map((d) => ({ prompt: d?.question, options: list(d?.replies).map((r) => r?.label), rec: list(d?.replies).findIndex((r) => r?.recommended === true) }))
  return raw
    .filter((d) => str(d.prompt).trim())
    .slice(0, MAX_QUESTIONS)
    .map((d) => {
      const opts = d.options.slice(0, MAX_OPTIONS).map((l: unknown, i: number) => ({ l: str(l), i })).filter((o: { l: string }) => o.l.trim())
      const rec = opts.findIndex((o: { i: number }) => o.i === d.rec)
      return { prompt: str(d.prompt), options: opts.map((o: { l: string }) => o.l), rec: rec >= 0 ? rec : null }
    })
}

function parse(stdout: string): any {
  try {
    return JSON.parse(stdout)
  } catch {
    return null
  }
}

const waitOf = (it: any, bot: { id: string; name: string }): Wait | null => {
  if (!it || it.status !== 'needs_you') return null
  const uid = str(it.uid)
  const event = str(it.question?.eventId)
  const number = Number(it.number)
  if (!uid || !event || !Number.isInteger(number) || number <= 0) return null
  const since = Number(it.lastActivityAt ?? it.updatedAt ?? it.createdAt)
  return { key: `${bot.id}:${uid}:${event}`, botId: bot.id, bot: bot.name, number, title: str(it.title), since: Number.isFinite(since) ? since : 0, chat: str(it.chat?.id) || null, questions: questionsOf(it.question) }
}

/** The bot's items that wait on the person, from `orca bot item list --bot <id> --json`. Unreadable output is none. */
export function waitsFromItems(stdout: string, bot: { id: string; name: string }): Wait[] {
  const items = list(parse(stdout)?.result?.items)
  return items.map((it) => waitOf(it, bot)).filter((x): x is Wait => x !== null)
}

/** Oldest first: the oldest is the drawer's open card. */
export const sortWaits = (ws: Wait[]): Wait[] => [...ws].sort((a, b) => a.since - b.since || a.key.localeCompare(b.key))

/** A choice's key in the sent register: the wait and which question. */
export const choiceKey = (waitKey: string, qi: number): string => `${waitKey}:${qi}`

/**
 * The item as Orca has it a moment before a send (`orca bot item show <n> --json`). Fresh only when it is the same item, it still
 * waits on the person, it asks the same question (same event) and `label` is still the option at that place of question qi.
 */
export function checkFresh(stdout: string, w: Wait, qi: number, label: string): { ok: true; title: string; prompt: string } | { ok: false; why: string } {
  const it = parse(stdout)?.result?.item
  if (!it) return { ok: false, why: 'Orca did not give the item back, so nothing was sent.' }
  const now = waitOf(it, { id: w.botId, name: w.bot })
  if (!now || now.key !== w.key) return { ok: false, why: it.status !== 'needs_you' ? 'This item no longer waits on you: nothing was sent.' : 'This item asks something else now: nothing was sent.' }
  const q = now.questions[qi]
  const was = w.questions[qi]
  if (!q || !was || q.prompt !== was.prompt || q.options.indexOf(label) !== was.options.indexOf(label) || !q.options.includes(label)) return { ok: false, why: 'This question changed in Orca: nothing was sent.' }
  return { ok: true, title: now.title, prompt: q.prompt }
}

/** One line, no control or direction characters (they could make one option read as another), cut to n. */
export function clean(text: unknown, n: number): string {
  const t = String(text ?? '')
    .replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return t.length <= n ? t : t.slice(0, n - 1).trimEnd() + '…'
}

export function choiceMessage(x: { number: number; title: string; prompt: string; label: string; at: number }): { subject: string; body: string } {
  const subject = `Orbit · choice · item ${x.number}`
  const body = [
    'Your owner pressed this answer with one click in Orbit, a panel in Orca: no typed text.',
    '',
    `Item: ${x.number} · ${clean(x.title, 200)}`,
    `Question: ${clean(x.prompt, 500)}`,
    `Choice: «${clean(x.label, 150)}»`,
    `Time: ${new Date(x.at).toISOString().slice(0, 16).replace('T', ' ')} UTC`,
    '',
    `Orca has not recorded it: Orbit cannot write on an item, only its bot can. If you act on it, record it on item ${x.number} as your owner's answer and move the item on.`,
    `If you will not act on it, leave item ${x.number} at Needs you with its question. Orbit then sends your owner to Orca to answer it there, and that answer Orca records itself.`,
    'A reply to this mail does not reach Orbit.'
  ].join('\n')
  return { subject, body }
}

/**
 * The one command that writes. A handoff (picked 2026-12-19): on this computer a `--type status` to a bot is only recorded on the item and
 * wakes no one (`orca orchestration send --help`), while a handoff lands in the chat that owns item n and the bot takes it over. The body
 * goes on standard input (`--body-file -`).
 */
export const sendArgs = (botId: string, number: number, subject: string): string[] => ['orchestration', 'send', '--from', 'orbit', '--to', `bot:${botId}`, '--item', String(number), '--type', 'handoff', '--subject', subject, '--body-file', '-']

export const statusText = (n: number): string => (n > 0 ? `Orbit · ${n} waiting` : 'Orbit')

// ---------------------------------------------------------------- notifications
// A new wait is held for a minute; every new wait that comes in that minute joins it, and they go out as one notification. A wait is told
// once, ever (`told`, kept in storage). The first look (told null) only notes what is already there.
export const NOTIFY_HOLD_MS = 60_000
const TOLD_MAX = 500
export type NotifyState = { told: string[] | null; pending: { keys: string[]; due: number } | null }
type Told = { key: string; bot: string; title: string; questions: Question[] }

export function notifyStep(st: NotifyState, waits: Told[], now: number): { state: NotifyState; fire: { title: string; body: string } | null } {
  const keys = waits.map((x) => x.key)
  if (st.told === null) return { state: { told: keys.slice(-TOLD_MAX), pending: null }, fire: null }
  const told = new Set(st.told)
  const held = new Set(st.pending?.keys ?? [])
  const fresh = keys.filter((k) => !told.has(k) && !held.has(k))
  let pending = st.pending
  if (fresh.length) pending = pending ? { ...pending, keys: [...pending.keys, ...fresh] } : { keys: fresh, due: now + NOTIFY_HOLD_MS }
  if (!pending || now < pending.due) return { state: { told: st.told, pending }, fire: null }
  const present = new Set(keys)
  const go = waits.filter((x) => pending.keys.includes(x.key) && present.has(x.key))
  const nextTold = [...st.told, ...go.map((x) => x.key)].slice(-TOLD_MAX)
  if (!go.length) return { state: { told: nextTold, pending: null }, fire: null }
  const title = go.length === 1 ? 'Orbit: something new waits on you' : `Orbit: ${go.length} new things wait on you`
  const body = go
    .slice(0, 3)
    .map((x) => `${x.bot}: ${clean(x.questions[0]?.prompt || x.title, 90)}`)
    .join('\n')
  return { state: { told: nextTold, pending: null }, fire: { title, body } }
}
