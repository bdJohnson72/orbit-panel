// Orbit is meant to be published, so nothing in it may be specific to one person's setup: no project folder, agent title or home path.
// Their setup belongs in their own plugin config file. This test reads the shipped files and fails on any of those. The patterns are
// built from pieces so this file does not match itself.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const J = (...p: string[]): string => p.join('')

// [what it is, pattern]. The shipped list is generic on purpose: a public repo must not itself carry a person's names. Add that person's
// own words (their name, project names, tools) to test/personal-words.local.txt, one per line, case-insensitive: that file is untracked.
const FORBIDDEN: Array<[string, RegExp]> = [
  ['a macOS home folder path', new RegExp(J('/Users', '/[A-Za-z0-9._-]+/'))]
]
try {
  const extra = readFileSync(join(root, 'test', 'personal-words.local.txt'), 'utf8').split('\n').map((l) => l.trim()).filter(Boolean)
  for (const w of extra) FORBIDDEN.push([`a word from test/personal-words.local.txt`, new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')])
} catch {
  /* no local list on this machine */
}

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git' || name === '.orca') continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) files(p, out)
    else if (/\.(ts|js|json|html|css|md)$/.test(name)) out.push(p)
  }
  return out
}

test('no shipped file names the author\'s own setup', () => {
  const self = fileURLToPath(import.meta.url)
  const hits: string[] = []
  for (const f of files(root)) {
    if (f === self) continue
    const lines = readFileSync(f, 'utf8').split('\n')
    lines.forEach((line, i) => {
      for (const [what, re] of FORBIDDEN) if (re.test(line)) hits.push(`${relative(root, f)}:${i + 1}  ${what}: ${line.trim().slice(0, 100)}`)
    })
  }
  assert.deepEqual(hits, [], `\n${hits.join('\n')}`)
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
  for (const f of files(join(root, 'test', 'fixtures'))) {
    const lines = readFileSync(f, 'utf8').split('\n')
    lines.forEach((line, i) => {
      for (const [what, re] of FIXTURE_FORBIDDEN) if (re.test(line)) hits.push(`${relative(root, f)}:${i + 1}  ${what}: ${line.trim().slice(0, 100)}`)
    })
  }
  assert.deepEqual(hits, [], `\n${hits.join('\n')}`)
})
