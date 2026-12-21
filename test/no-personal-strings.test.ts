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
  ['a project folder of one person\'s setup', new RegExp(J('tech-lead', '-core'), 'i')],
  ['the agent title "xo" (as a word, or as part of an identifier such as XO_TITLE or xoTerminalId)', /(^|[^A-Za-z])[xX][oO]([^a-z]|$)/],
  ['a macOS home folder path', new RegExp(J('/Users', '/[A-Za-z0-9._-]+/'))]
]
try {
  const extra = readFileSync(join(root, 'test', 'personal-words.local.txt'), 'utf8').split('\n').map((l) => l.trim()).filter(Boolean)
  for (const w of extra) FORBIDDEN.push([`a word from test/personal-words.local.txt`, new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')])
} catch {
  /* no local list on this machine */
}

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
    const rel = relative(root, f)
    const lines = readFileSync(f, 'utf8').split('\n')
    let inCredits = false
    lines.forEach((line, i) => {
      if (/^## /.test(line)) inCredits = /^## Credits\b/.test(line)
      const listed = publisherLine(rel, line, inCredits)
      for (const [what, re] of FORBIDDEN) {
        const text = what.includes('personal-words') ? listed : line
        if (text !== null && re.test(text)) hits.push(`${rel}:${i + 1}  ${what}: ${line.trim().slice(0, 100)}`)
      }
    })
  }
  assert.deepEqual(hits, [], `\n${hits.join('\n')}`)
})

test('bad control: a local-list word outside the publisher lines still fails (the exemption is by line, not by word)', () => {
  const word = FORBIDDEN.find(([what]) => what.includes('personal-words'))
  if (!word) return // no local list on this machine: nothing to control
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
  for (const f of files(join(root, 'test', 'fixtures'))) {
    const lines = readFileSync(f, 'utf8').split('\n')
    lines.forEach((line, i) => {
      for (const [what, re] of FIXTURE_FORBIDDEN) if (re.test(line)) hits.push(`${relative(root, f)}:${i + 1}  ${what}: ${line.trim().slice(0, 100)}`)
    })
  }
  assert.deepEqual(hits, [], `\n${hits.join('\n')}`)
})
