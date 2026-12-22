// The gear's switch for Claude Code's own to-do lists: the one place Orbit writes outside its own storage, and only when the person flips
// it and confirms. Newer models have the task tools off; CLAUDE_CODE_ENABLE_TODO_TOOLS=1 under "env" in an account's settings.json turns
// them on. Orca has a setting for this too (Settings, Agents: environment variables for an agent), but only a person can change it: no
// plugin call or CLI command reads or writes it (checked 2026-12-22), so Orbit edits the Claude file.
//
// The edit is made in the text, not by writing the parsed object back, so key order, indentation and line ends stay. Orbit remembers
// which files it added the line to (`Added`, in its storage): only those can be switched off, so a value the person set is left alone.
import { createHash } from 'node:crypto'
import { access, chmod, lstat, open, readFile, realpath, rename, stat, unlink } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

export const TODO_KEY = 'CLAUDE_CODE_ENABLE_TODO_TOOLS'
export const TODO_LINE = `"${TODO_KEY}": "1"`

// ---------------------------------------------------------------- the edit (pure)
type Member = { key: string; keyAt: number; valueAt: number; end: number }
/** The members of the JSON object that starts at `at`, and where its closing brace is. The text has already parsed. */
function members(t: string, at: number): { list: Member[]; close: number } {
  const ws = (i: number): number => {
    while (/\s/.test(t[i] ?? '')) i++
    return i
  }
  const str = (i: number): number => {
    for (i++; t[i] !== '"'; i++) if (t[i] === '\\') i++
    return i + 1
  }
  const value = (i: number): number => {
    if (t[i] === '"') return str(i)
    if (t[i] !== '{' && t[i] !== '[') {
      while (i < t.length && !/[\s,\]}]/.test(t[i])) i++
      return i
    }
    let depth = 0
    do {
      if (t[i] === '"') {
        i = str(i)
        continue
      }
      if (t[i] === '{' || t[i] === '[') depth++
      if (t[i] === '}' || t[i] === ']') depth--
      i++
    } while (depth)
    return i
  }
  const list: Member[] = []
  let i = ws(at + 1)
  while (t[i] !== '}') {
    const keyAt = i
    i = str(i)
    const key = JSON.parse(t.slice(keyAt, i)) as string
    const valueAt = ws(ws(i) + 1)
    const end = value(valueAt)
    list.push({ key, keyAt, valueAt, end })
    i = ws(end)
    if (t[i] === ',') i = ws(i + 1)
  }
  return { list, close: i }
}
/** Adds a member at the end of the object at `at`, spaced like the one before it. `value(pad)` gets the new key's own indentation. */
function append(t: string, at: number, outer: string, key: string, value: (pad: string) => string): string {
  const { list, close } = members(t, at)
  const last = list.at(-1)
  if (!last) {
    const nl = t.includes('\r\n') ? '\r\n' : '\n'
    const pad = outer + unit(t)
    return `${t.slice(0, at)}{${nl}${pad}"${key}": ${value(nl + pad)}${nl}${outer}}${t.slice(close + 1)}`
  }
  const from = list.length > 1 ? list[list.length - 2].end : at
  const gap = /(\s*)$/.exec(t.slice(from + 1, last.keyAt))?.[1] ?? ''
  const colon = t.slice(last.keyAt + JSON.stringify(last.key).length, last.valueAt)
  return `${t.slice(0, last.end)},${gap}"${key}"${/^\s*:\s*$/.test(colon) ? colon : ': '}${value(gap)}${t.slice(last.end)}`
}
/** One step of the file's indentation: what stands before its first key. */
const unit = (t: string): string => /^\s*\{\r?\n([ \t]+)"/.exec(t)?.[1] ?? '  '
function drop(t: string, at: number, key: string): string {
  const { list, close } = members(t, at)
  const i = list.findIndex((m) => m.key === key)
  if (i < 0) return t
  if (list.length === 1) return `${t.slice(0, at)}{}${t.slice(close + 1)}`
  return i > 0 ? t.slice(0, list[i - 1].end) + t.slice(list[i].end) : t.slice(0, list[0].keyAt) + t.slice(list[1].keyAt)
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
export type Parsed = { ok: true; value: string | null; env: boolean } | { ok: false; error: string }
/** What a settings.json says of the to-do tools: the value as it stands, or null when it has none. */
export function readTodo(text: string): Parsed {
  let j: unknown
  try {
    j = JSON.parse(text)
  } catch {
    return { ok: false, error: 'it is not valid JSON' }
  }
  if (!isObj(j)) return { ok: false, error: 'it does not hold a settings object' }
  if (j.env !== undefined && !isObj(j.env)) return { ok: false, error: 'its "env" is not a list of variables' }
  const v = (j.env as Obj | undefined)?.[TODO_KEY]
  return { ok: true, value: v === undefined ? null : typeof v === 'string' ? v : JSON.stringify(v), env: j.env !== undefined }
}
export type Edit = { ok: true; text: string; madeEnv: boolean } | { ok: false; error: string }
/** The file's text with the line added (on) or taken out (off). madeEnv, for off: Orbit made the "env" block, so an empty one goes too. */
export function editTodo(text: string, on: boolean, madeEnv = false): Edit {
  const p = readTodo(text)
  if (!p.ok) return p
  if (on === (p.value !== null)) return { ok: false, error: on ? 'it already has a value' : 'the line is already gone' }
  const want = JSON.parse(text) as Obj
  const root = text.indexOf('{')
  const envs = members(text, root).list.filter((m) => m.key === 'env')
  let out: string
  let made = false
  if (on) {
    made = !p.env
    if (made) {
      want.env = { [TODO_KEY]: '1' }
      out = append(text, root, '', 'env', (pad) => (/[\r\n]/.test(pad) ? `{${pad}${unit(text)}${TODO_LINE}${pad}}` : `{${TODO_LINE}}`))
    } else {
      ;(want.env as Obj)[TODO_KEY] = '1'
      out = append(text, envs[0].valueAt, /(?:^|\n)([ \t]*)$/.exec(text.slice(0, envs[0].keyAt))?.[1] ?? '', TODO_KEY, () => '"1"')
    }
  } else {
    delete (want.env as Obj)[TODO_KEY]
    out = drop(text, envs[0].valueAt, TODO_KEY)
    if (madeEnv && Object.keys(want.env as Obj).length === 0) {
      delete want.env
      out = drop(out, root, 'env')
    }
  }
  // The proof, whatever the file looked like (a key written twice, say): what comes out parses to the same settings but for that key.
  try {
    if (envs.length <= 1 && JSON.stringify(JSON.parse(out)) === JSON.stringify(want)) return { ok: true, text: out, madeEnv: made }
  } catch {
    /* falls to the refusal */
  }
  return { ok: false, error: 'it is laid out in a way Orbit cannot change safely' }
}

// ---------------------------------------------------------------- the files
/** A Claude account on this computer: its config folder and what to call it. orca: one of Orca's own accounts, not ~/.claude. */
export type Account = { name: string; dir: string; orca: boolean }
/** The files Orbit added the line to, by real path (kept in Orbit's storage). */
export type Added = Record<string, { madeEnv: boolean }>
/** state: off, on (Orbit's line), set (a value Orbit did not write), copied (Orca copied Orbit's line from ~/.claude), or bad (unreadable). */
// on: Claude keeps lists there, whoever set it.
export type ClaudeRow = { id: string; name: string; file: string; state: 'off' | 'on' | 'set' | 'copied' | 'bad'; on: boolean; note: string }

const code = (e: unknown): string => (e as { code?: string } | null)?.code ?? ''
type Found = { file: string; text: string | null; error: string } // text null: no file yet (error ''), or it could not be read
async function look(dir: string): Promise<Found> {
  const at = join(dir, 'settings.json')
  const file = await realpath(at).catch(() => null)
  if (file === null) return { file: at, text: null, error: (await lstat(at).then(() => true, () => false)) ? 'it is a link to a file that is not there' : '' }
  return readFile(file, 'utf8').then((text) => ({ file, text, error: '' }), () => ({ file, text: null, error: 'it cannot be read' }))
}
const sha = (text: string | null): string => (text === null ? 'none' : createHash('sha256').update(text).digest('hex'))

/** One row per settings file (two accounts whose file is the same one share a row), and `added` without the files that lost the line. */
export async function claudeRows(accounts: Account[], added: Added): Promise<{ rows: ClaudeRow[]; added: Added }> {
  const rows = new Map<string, ClaudeRow>()
  const keep: Added = { ...added }
  let home = false // ~/.claude has Orbit's line: Orca copies its env to its own accounts
  for (const a of [...accounts].sort((x, y) => Number(x.orca) - Number(y.orca))) {
    const f = await look(a.dir)
    const had = rows.get(f.file)
    if (had) {
      had.name += ', ' + a.name
      continue
    }
    const row: ClaudeRow = { id: a.dir, name: a.name, file: f.file, state: 'off', on: false, note: '' }
    rows.set(f.file, row)
    const p: Parsed = f.error ? { ok: false, error: f.error } : f.text === null ? { ok: true, value: null, env: false } : readTodo(f.text)
    if (!p.ok) Object.assign(row, { state: 'bad', note: `Orbit leaves ${basename(f.file)} alone: ${p.error}.` })
    else if (p.value === null) delete keep[f.file]
    else if (keep[f.file] && p.value === '1') row.state = 'on'
    else if (a.orca && home && p.value === '1') Object.assign(row, { state: 'copied', note: 'On: Orca copied it from ~/.claude. Switch it off there.' })
    else Object.assign(row, { state: 'set', note: `You set this yourself (${p.value}), so Orbit leaves it alone.` })
    row.on = p.ok && /^(1|true|yes|on)$/i.test(p.value ?? '')
    if (!a.orca && row.state === 'on') home = true
  }
  return { rows: [...rows.values()], added: keep }
}

export type Ask = { file: string; token: string; lines: string[] }
export type Result = { ok: boolean; message: string }
/** What flipping the switch would do, in words, and a token for the file as it is now. */
export async function askSwitch(a: Account, on: boolean, others: boolean): Promise<Ask | Result> {
  const f = await look(a.dir)
  if (f.error) return { ok: false, message: `Not changed: ${f.error}.` }
  const e = on && f.text === null ? { ok: true } : editTodo(f.text ?? '', on)
  if (!e.ok) return { ok: false, message: `Not changed: ${(e as { error: string }).error}.` }
  const lines = [
    `${on ? 'Adds' : 'Removes'} one line under "env" in ${f.file}:`,
    TODO_LINE,
    f.text === null ? 'The file does not exist yet, so Orbit makes it.' : 'Nothing else in the file changes, and Orbit keeps a copy of it beside it.',
    on ? 'Only Claude sessions started after this keep a list. Agents spend some extra steps keeping it.' : 'Sessions already running keep their list until they end.'
  ]
  if (!a.orca && others) lines.push('Orca copies the "env" block of ~/.claude over the one in its own Claude accounts when it next starts them, so this reaches them too, and replaces variables set only there.')
  if (a.orca) lines.push('If "env" in ~/.claude changes later, Orca copies that over this account and this change is lost.')
  return { file: f.file, token: sha(f.text), lines }
}

/** Makes the change the person confirmed. added: saved before the file changes and again after, so a crash never leaves Orbit's own line
 * looking like the person's. stamp: names the copy kept beside the file. */
export async function applySwitch(a: Account, on: boolean, token: string, added: Added, save: (next: Added) => Promise<void>, stamp: string): Promise<Result> {
  const no = (why: string): Result => ({ ok: false, message: `Not changed: ${why}.` })
  const moved = 'the file changed while you were deciding. Try again'
  const f = await look(a.dir)
  if (f.error) return no(f.error)
  if (sha(f.text) !== token) return no(moved)
  if (!on && !added[f.file]) return no('Orbit did not add this line')
  const e: Edit = on && f.text === null ? { ok: true, text: `{\n  "env": {\n    ${TODO_LINE}\n  }\n}\n`, madeEnv: true } : editTodo(f.text ?? '', on, added[f.file]?.madeEnv)
  if (!e.ok) return no(e.error)
  const dir = dirname(f.file)
  const st = f.text === null ? null : await stat(f.file)
  if (st && st.nlink > 1) return no('the file is hard-linked to another, and replacing it would break that')
  try {
    if (st) await access(f.file, 2)
    await access(dir, 2)
  } catch {
    return no(`${st ? f.file : dir} is not writable`)
  }
  const mode = st ? st.mode & 0o7777 : 0o600
  const temp = join(dir, `.settings.json.orbit-${stamp}.tmp`)
  const copy = f.text === null ? null : `${f.file}.orbit-${stamp}.bak`
  const put = async (path: string, text: string): Promise<void> => {
    const fh = await open(path, 'wx', 0o600)
    try {
      await fh.writeFile(text)
      await fh.sync()
    } finally {
      await fh.close()
    }
    await chmod(path, mode)
  }
  const was = added
  let placed = false
  try {
    await put(temp, e.text)
    if (copy) await put(copy, f.text as string)
    if (on) await save({ ...added, [f.file]: { madeEnv: e.madeEnv } })
    const again = await look(a.dir)
    if (again.file !== f.file || again.error || sha(again.text) !== token) {
      if (on) await save(was)
      if (copy) await unlink(copy).catch(() => {})
      return no(moved)
    }
    await rename(temp, f.file)
    placed = true
    if (!on) await save(Object.fromEntries(Object.entries(added).filter(([k]) => k !== f.file)))
  } catch (err) {
    if (!placed) return no(`the write failed (${code(err) || 'unknown error'})`)
  } finally {
    if (!placed) await unlink(temp).catch(() => {})
  }
  return { ok: true, message: `${on ? 'On' : 'Off'} for ${a.name}, from the next Claude session.${copy ? ` The file as it was: ${copy}` : ''}` }
}
