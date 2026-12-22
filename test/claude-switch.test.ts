// The gear's switch for Claude Code's to-do tools (src/claude-switch.ts). Every file here is made in a temp folder; no test reads or
// writes a real Claude settings file.
import assert from 'node:assert/strict'
import { chmodSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { applySwitch, askSwitch, claudeRows, editTodo, readTodo, TODO_KEY, type Account, type Added, type Ask } from '../src/claude-switch.ts'

const add = (t: string) => { const e = editTodo(t, true); assert.ok(e.ok, JSON.stringify(e)); return e }
const LAYOUTS: Record<string, [string, string]> = {
  'an env block with a key': ['{\n  "model": "x",\n  "env": {\n    "B": "2"\n  },\n  "a": [1, {"q": "}"}]\n}\n', '{\n  "model": "x",\n  "env": {\n    "B": "2",\n    "CLAUDE_CODE_ENABLE_TODO_TOOLS": "1"\n  },\n  "a": [1, {"q": "}"}]\n}\n'],
  'no env block': ['{\n  "z": 1,\n  "a": "\\"{"\n}\n', '{\n  "z": 1,\n  "a": "\\"{",\n  "env": {\n    "CLAUDE_CODE_ENABLE_TODO_TOOLS": "1"\n  }\n}\n'],
  'an empty env block': ['{\n  "env": {},\n  "a": 1\n}', '{\n  "env": {\n    "CLAUDE_CODE_ENABLE_TODO_TOOLS": "1"\n  },\n  "a": 1\n}'],
  'tabs': ['{\n\t"env": {\n\t\t"A": "1"\n\t}\n}\n', '{\n\t"env": {\n\t\t"A": "1",\n\t\t"CLAUDE_CODE_ENABLE_TODO_TOOLS": "1"\n\t}\n}\n'],
  'tabs, no env': ['{\n\t"a": 1\n}\n', '{\n\t"a": 1,\n\t"env": {\n\t\t"CLAUDE_CODE_ENABLE_TODO_TOOLS": "1"\n\t}\n}\n'],
  'four spaces, empty env': ['{\n    "env": {}\n}\n', '{\n    "env": {\n        "CLAUDE_CODE_ENABLE_TODO_TOOLS": "1"\n    }\n}\n'],
  'Windows line ends': ['{\r\n  "env": {\r\n    "A": "1"\r\n  }\r\n}\r\n', '{\r\n  "env": {\r\n    "A": "1",\r\n    "CLAUDE_CODE_ENABLE_TODO_TOOLS": "1"\r\n  }\r\n}\r\n'],
  'one line': ['{"a":1,"env":{"A":"1"}}', '{"a":1,"env":{"A":"1","CLAUDE_CODE_ENABLE_TODO_TOOLS":"1"}}'],
  'one line, no env': ['{"a":1}', '{"a":1,"env":{"CLAUDE_CODE_ENABLE_TODO_TOOLS": "1"}}'],
  'an empty object': ['{}\n', '{\n  "env": {\n    "CLAUDE_CODE_ENABLE_TODO_TOOLS": "1"\n  }\n}\n']
}
for (const [name, [before, after]] of Object.entries(LAYOUTS)) {
  test(`the edit adds one line and keeps the rest, and off gives the same bytes back: ${name}`, () => {
    const e = add(before)
    assert.equal(e.text, after)
    assert.deepEqual(editTodo(e.text, false, e.madeEnv), { ok: true, text: before, madeEnv: false })
  })
}
test('off takes out only that key: one the person added after it stays, and so does an env block that is not Orbit\'s', () => {
  const t = '{\n  "env": {\n    "CLAUDE_CODE_ENABLE_TODO_TOOLS": "1",\n    "MINE": "x"\n  }\n}\n'
  assert.equal((editTodo(t, false, true) as any).text, '{\n  "env": {\n    "MINE": "x"\n  }\n}\n')
  assert.equal((editTodo('{"env":{"CLAUDE_CODE_ENABLE_TODO_TOOLS":"1"}}', false, false) as any).text, '{"env":{}}')
})
test('the edit refuses what it cannot change safely', () => {
  for (const [t, why] of [['', /not valid JSON/], ['{ // note\n}', /not valid JSON/], ['[]', /settings object/], ['{"env":[]}', /"env"/], ['{"env":{},"env":{"A":"1"}}', /safely/]] as const) assert.match((editTodo(t, true) as any).error, why, t)
  assert.equal(editTodo(`{"env":{"${TODO_KEY}":"0"}}`, true).ok, false, 'a value that is there is never written over')
  assert.deepEqual(readTodo(`{"env":{"${TODO_KEY}":"0"}}`), { ok: true, value: '0', env: true })
})

const TEXT = '{\n  "model": "x",\n  "env": {\n    "A": "1"\n  }\n}\n'
async function lab(f: (o: { root: string; acct: (n: string, text?: string | null, orca?: boolean) => Account; file: (a: Account) => string; added: () => Added; flip: (a: Account, on: boolean, between?: () => void) => Promise<any> }) => Promise<void>) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'orbit-claude-')))
  let added: Added = {}
  let n = 0
  try {
    await f({
      root,
      acct: (name, text = TEXT, orca = false) => {
        mkdirSync(join(root, name))
        if (text !== null) writeFileSync(join(root, name, 'settings.json'), text)
        return { name, dir: join(root, name), orca }
      },
      file: (a) => join(a.dir, 'settings.json'),
      added: () => added,
      flip: async (a, on, between) => {
        const q = await askSwitch(a, on, false)
        if (!('token' in q)) return q
        between?.()
        return applySwitch(a, on, q.token, added, async (x) => void (added = x), 't' + ++n)
      }
    })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}
const read = (p: string) => readFileSync(p, 'utf8')

test('on then off: the file ends byte for byte as it was, its permissions stay, each change keeps a copy, no temp file is left', () => lab(async (o) => {
  const a = o.acct('home')
  chmodSync(o.file(a), 0o640)
  const r = await o.flip(a, true)
  assert.equal(r.ok, true, r.message)
  assert.equal(JSON.parse(read(o.file(a))).env[TODO_KEY], '1')
  assert.equal(statSync(o.file(a)).mode & 0o777, 0o640)
  assert.equal(read(o.file(a) + '.orbit-t1.bak'), TEXT)
  assert.equal(statSync(o.file(a) + '.orbit-t1.bak').mode & 0o777, 0o640)
  assert.deepEqual((await claudeRows([a], o.added())).rows.map((x) => x.state), ['on'])
  assert.equal((await o.flip(a, false)).ok, true)
  assert.equal(read(o.file(a)), TEXT)
  assert.deepEqual(o.added(), {})
  assert.deepEqual(readdirSync(a.dir).sort(), ['settings.json', 'settings.json.orbit-t1.bak', 'settings.json.orbit-t2.bak'])
}))

test('a symlink stays a symlink: the file it names is changed; two accounts with one file are one row', () => lab(async (o) => {
  const a = o.acct('home')
  const b = o.acct('orca', null, true)
  symlinkSync(o.file(a), o.file(b))
  const { rows } = await claudeRows([b, a], {})
  assert.deepEqual(rows.map((r) => [r.name, r.file, r.state]), [['home, orca', o.file(a), 'off']])
  assert.equal((await o.flip(b, true)).ok, true)
  assert.ok(lstatSync(o.file(b)).isSymbolicLink())
  assert.equal(JSON.parse(read(o.file(a))).env[TODO_KEY], '1')
}))

test('it refuses, and changes nothing: bad JSON, changed while the confirm was open, not writable, hard-linked, a dead link', () => lab(async (o) => {
  const bad = o.acct('bad', '{ "a": 1, }')
  assert.match((await o.flip(bad, true)).message, /not valid JSON/)
  assert.equal(read(o.file(bad)), '{ "a": 1, }')
  const moved = o.acct('moved')
  assert.match((await o.flip(moved, true, () => writeFileSync(o.file(moved), '{"b":2}'))).message, /changed while you were deciding/)
  assert.equal(read(o.file(moved)), '{"b":2}')
  if (process.getuid?.() !== 0) {
    const ro = o.acct('ro')
    chmodSync(o.file(ro), 0o444)
    assert.match((await o.flip(ro, true)).message, /not writable/)
    const dir = o.acct('dir')
    chmodSync(dir.dir, 0o555)
    assert.match((await o.flip(dir, true)).message, /not writable/)
    chmodSync(dir.dir, 0o755)
    assert.equal(read(o.file(ro)) + read(o.file(dir)), TEXT + TEXT)
  }
  const hard = o.acct('hard')
  linkSync(o.file(hard), join(o.root, 'other.json'))
  assert.match((await o.flip(hard, true)).message, /hard-linked/)
  const dead = o.acct('dead', null)
  symlinkSync(join(o.root, 'nowhere.json'), o.file(dead))
  assert.match((await o.flip(dead, true)).message, /not there/)
  for (const a of [bad, moved, hard, dead]) assert.deepEqual(readdirSync(a.dir), ['settings.json'], a.name)
  assert.deepEqual(o.added(), {})
}))

test('a change that lands between the check and the write is seen: nothing is written, no copy or temp file is left', () => lab(async (o) => {
  const a = o.acct('home')
  const q = (await askSwitch(a, true, false)) as Ask
  const saves: Added[] = []
  const r = await applySwitch(a, true, q.token, {}, async (x) => { if (!saves.length) writeFileSync(o.file(a), '{"late":1}'); saves.push(x) }, 't')
  assert.match(r.message, /changed while you were deciding/)
  assert.equal(read(o.file(a)), '{"late":1}')
  assert.deepEqual(saves.at(-1), {}, 'the note that Orbit added a line is taken back')
  assert.deepEqual(readdirSync(a.dir), ['settings.json'])
}))

test('a value the person set is shown and left alone; one they change after Orbit added it is theirs too', () => lab(async (o) => {
  const a = o.acct('home', `{"env":{"${TODO_KEY}":"1"}}`)
  const { rows } = await claudeRows([a], {})
  assert.deepEqual([rows[0].state, rows[0].note], ['set', 'You set this yourself (1), so Orbit leaves it alone.'])
  assert.match((await o.flip(a, false)).message, /did not add/)
  assert.equal((await claudeRows([a], { [o.file(a)]: { madeEnv: false } })).rows[0].state, 'on', 'control: the same file, once Orbit added it')
  writeFileSync(o.file(a), `{"env":{"${TODO_KEY}":"0"}}`)
  assert.equal((await claudeRows([a], { [o.file(a)]: { madeEnv: false } })).rows[0].state, 'set')
  writeFileSync(o.file(a), '{}')
  assert.deepEqual((await claudeRows([a], { [o.file(a)]: { madeEnv: false } })).added, {}, 'the line is gone: so is the claim to it')
}))

test('Orca copies ~/.claude\'s env to its accounts: such a line is "copied", with where to switch it off', () => lab(async (o) => {
  const a = o.acct('home')
  const b = o.acct('orca', `{"env":{"${TODO_KEY}":"1"}}`, true)
  assert.equal((await claudeRows([b, a], {})).rows[1].state, 'set', 'control: with none in ~/.claude it is the person\'s')
  await o.flip(a, true)
  assert.deepEqual((await claudeRows([b, a], o.added())).rows.map((r) => r.state), ['on', 'copied'])
}))

test('no settings.json yet: off, and switching on makes one only the person can read', () => lab(async (o) => {
  const a = o.acct('new', null)
  assert.equal((await claudeRows([a], {})).rows[0].state, 'off')
  assert.match(((await askSwitch(a, true, false)) as Ask).lines.join(' '), /does not exist yet/)
  assert.equal((await o.flip(a, true)).ok, true)
  assert.equal(statSync(o.file(a)).mode & 0o777, 0o600)
  assert.equal((await o.flip(a, false)).ok, true)
  assert.deepEqual(JSON.parse(read(o.file(a))), {})
}))

test('the confirm names the file and the line, that only new sessions pick it up, the extra steps, and what Orca does with it', () => lab(async (o) => {
  const a = o.acct('home')
  const said = ((await askSwitch(a, true, true)) as Ask).lines.join('\n')
  for (const x of [o.file(a), '"CLAUDE_CODE_ENABLE_TODO_TOOLS": "1"', 'started after this', 'extra steps', 'keeps a copy', 'replaces variables']) assert.ok(said.includes(x), x)
  assert.equal(read(o.file(a)), TEXT, 'asking changes nothing')
}))
