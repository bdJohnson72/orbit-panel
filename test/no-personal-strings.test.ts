// Orbit is meant to be published, so nothing in it may be specific to one person's setup: no project folder, agent title or home path.
// Their setup belongs in their own plugin config file. This test reads the shipped files and fails on any of those. The patterns are
// built from pieces so this file does not match itself.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const J = (...p: string[]): string => p.join('')

// [what it is, pattern]. The shipped list is generic on purpose: a public repo must not itself carry a person's names. That person's own
// words (their name, project names, tools), one per line, case-insensitive, live outside the repo at the machine path below, so every
// checkout and worktree on the machine scans with them. The old untracked test/personal-words.local.txt is still read when the machine
// file is missing; with neither, the scan runs on the generic rules alone and says so.
const FORBIDDEN: Array<[string, RegExp]> = [
  ['a project folder of one person\'s setup', new RegExp(J('tech-lead', '-core'), 'i')],
  ['the agent title "xo" (as a word, or as part of an identifier such as XO_TITLE or xoTerminalId)', /(^|[^A-Za-z])[xX][oO]([^a-z]|$)/],
  ['a macOS home folder path', new RegExp(J('/Users', '/[A-Za-z0-9._-]+/'))]
]
const LOCAL_WORDS = 'a word from the personal-words list'
const WORD_LISTS = [
  join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'orbit-panel', 'personal-words.txt'),
  join(root, 'test', 'personal-words.local.txt')
]
const wordList = WORD_LISTS.find((p) => existsSync(p))
if (wordList) {
  const extra = readFileSync(wordList, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean)
  for (const w of extra) FORBIDDEN.push([LOCAL_WORDS, new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')])
}
const NO_LIST = `no personal-words list (looked for ${WORD_LISTS.join(' and ')}): scanning with the generic rules only`

// The publisher's own identity is public on purpose: the manifest's author line, the repository and homepage URLs, and the README's
// Credits section (which names the projects Orbit borrows from, as THIRD_PARTY_NOTICES does). Only the local-list words skip those;
// every other rule still checks them, and the same name anywhere else still fails.
const manifest = JSON.parse(readFileSync(join(root, 'orca-plugin.json'), 'utf8')) as { repository?: string; homepage?: string }
const publicUrls = [manifest.repository, manifest.homepage].filter((u): u is string => !!u)
function publisherLine(file: string, line: string, inCredits: boolean): string | null {
  if (file === 'orca-plugin.json' && /^\s*"author"\s*:/.test(line)) return null
  if (file === 'README.md' && inCredits) return null
  let out = line
  for (const u of publicUrls) out = out.split(u).join('')
  return out
}

const SCANNED = /\.(ts|js|json|html|css|md)$/
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git' || name === '.orca') continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (SCANNED.test(name)) out.push(p)
  }
  return out
}

/** The files a commit could ship: tracked ones plus untracked ones git does not ignore, so a checkout's own scratch (handoff.md,
 * .claude.local/, anything in .gitignore or .git/info/exclude) never decides the result and a fresh worktree scans what main scans.
 * Outside a git checkout (an unpacked tarball) every file under the folder is scanned. */
function shippable(dir: string): string[] {
  const r = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: dir, encoding: 'utf8' })
  if (r.status !== 0 || r.error) return walk(dir)
  const rels = [...new Set(r.stdout.split('\0').filter(Boolean))]
  return rels.map((rel) => join(dir, rel)).filter((p) => SCANNED.test(p) && existsSync(p) && !/(^|\/)(node_modules|\.orca)\//.test(relative(dir, p)))
}

test('no shipped file names the author\'s own setup', (t) => {
  if (!wordList) t.diagnostic(NO_LIST)
  const self = fileURLToPath(import.meta.url)
  const hits: string[] = []
  for (const f of shippable(root)) {
    if (f === self) continue
    const rel = relative(root, f)
    const lines = readFileSync(f, 'utf8').split('\n')
    let inCredits = false
    lines.forEach((line, i) => {
      if (/^## /.test(line)) inCredits = /^## Credits\b/.test(line)
      const listed = publisherLine(rel, line, inCredits)
      for (const [what, re] of FORBIDDEN) {
        const text = what === LOCAL_WORDS ? listed : line
        if (text !== null && re.test(text)) hits.push(`${rel}:${i + 1}  ${what}: ${line.trim().slice(0, 100)}`)
      }
    })
  }
  assert.deepEqual(hits, [], `\n${hits.join('\n')}`)
})

test('the scan reads tracked files and untracked ones git does not ignore, never ignored scratch (bad control: the old folder walk reads it)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'orbit-scan-'))
  try {
    const git = (...a: string[]) => assert.equal(spawnSync('git', a, { cwd: dir }).status, 0, `git ${a.join(' ')}`)
    git('init', '-q')
    mkdirSync(join(dir, '.claude.local'))
    writeFileSync(join(dir, '.gitignore'), '/handoff.md\n.claude.local/\n')
    for (const f of ['tracked.md', 'new.ts', 'handoff.md', '.claude.local/notes.md']) writeFileSync(join(dir, f), 'x\n')
    git('add', '.gitignore', 'tracked.md')
    const rel = (ps: string[]) => ps.map((p) => relative(dir, p)).sort()
    assert.deepEqual(rel(shippable(dir)), ['new.ts', 'tracked.md'])
    assert.deepEqual(rel(walk(dir)), ['.claude.local/notes.md', 'handoff.md', 'new.ts', 'tracked.md']) // what main used to scan
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('bad control: a local-list word outside the publisher lines still fails (the exemption is by line, not by word)', (t) => {
  const word = FORBIDDEN.find(([what]) => what === LOCAL_WORDS)
  if (!word) return t.skip(NO_LIST)
  const hit = word[1].source.replace(/\\(.)/g, '$1') // the listed word itself, unescaped
  assert.equal(word[1].test(`a line naming ${hit}`), true)
  assert.equal(publisherLine('README.md', `a line naming ${hit}`, false) !== null, true)
  assert.equal(publisherLine('test/fixtures/x.json', `"author": "${hit}"`, false) !== null, true)
})

// Test fixtures must be synthetic, never a pasted real chat or log: real text carries money, review numbers and the author's own paths.
// These rules apply only under test/fixtures/ (the README and the code name home-relative paths on purpose).
const FIXTURE_FORBIDDEN: Array<[string, RegExp]> = [
  ['a dollar amount (fixtures are synthetic)', /\$\s?\d/],
  ['a pull request number (fixtures are synthetic)', /\bPR\s*#?\d+/],
  ['a home-relative path (fixtures are synthetic)', new RegExp(J('~', '/'))]
]
test('test fixtures are synthetic: no dollar amount, PR number or home-relative path', () => {
  const hits: string[] = []
  for (const f of shippable(join(root, 'test', 'fixtures'))) {
    const lines = readFileSync(f, 'utf8').split('\n')
    lines.forEach((line, i) => {
      for (const [what, re] of FIXTURE_FORBIDDEN) if (re.test(line)) hits.push(`${relative(root, f)}:${i + 1}  ${what}: ${line.trim().slice(0, 100)}`)
    })
  }
  assert.deepEqual(hits, [], `\n${hits.join('\n')}`)
})
