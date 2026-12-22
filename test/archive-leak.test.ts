// A release is `git archive main` unpacked into the public repo, and this repo also tracks what is only for the people who build Orbit:
// the beads store's export (.beads/, whose rows carry names and addresses) and the agent files (CLAUDE.md, AGENTS.md, .claude/ and the
// like). .gitattributes marks each `export-ignore`; this test fails if an archive would ship one.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))

const PRIVATE = /(^|\/)(\.beads|\.dolt|\.claude|\.claude\.local|\.codex|\.cursor|\.agents|\.gemini)(\/|$)|(^|\/)(CLAUDE|AGENTS|GEMINI)(\.local)?\.md$|(^|\/)issues\.jsonl$/i

const git = (dir: string, ...a: string[]): Buffer => {
  const r = spawnSync('git', a, { cwd: dir, maxBuffer: 1 << 28 })
  assert.equal(r.status, 0, `git ${a.join(' ')}: ${r.stderr}`)
  return r.stdout
}

/** The paths `git archive HEAD` ships, read back from the tar itself. */
function archived(dir: string): string[] {
  const r = spawnSync('tar', ['-tf', '-'], { input: git(dir, 'archive', '--format=tar', 'HEAD'), encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout.split('\n').filter(Boolean)
}

/** Is `dir` the top of its own git checkout? An unpacked archive is not (it may sit inside another repo). */
function isCheckout(dir: string): boolean {
  const r = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: dir, encoding: 'utf8' })
  return r.status === 0 && realpathSync(r.stdout.trim()) === realpathSync(dir)
}

const leaks = (paths: string[]): string[] => paths.filter((p) => PRIVATE.test(p))

test('git archive ships no beads and no agent files', () => {
  // In an unpacked archive the folder is the release: look at what is in it (its top level is where these files live).
  const paths = isCheckout(root) ? archived(root) : readdirSync(root)
  assert.equal(paths.includes('orca-plugin.json'), true, 'the listing is Orbit\'s')
  assert.deepEqual(leaks(paths), [], 'mark these export-ignore in .gitattributes')
})

test('bad control: the same files with no export-ignore are caught, and with Orbit\'s .gitattributes they are not', () => {
  const dir = mkdtempSync(join(tmpdir(), 'orbit-archive-'))
  try {
    const files = ['.beads/issues.jsonl', '.beads/config.yaml', '.claude/settings.json', 'CLAUDE.md', 'AGENTS.md', 'orca-plugin.json']
    for (const f of files) {
      mkdirSync(dirname(join(dir, f)), { recursive: true })
      writeFileSync(join(dir, f), 'x\n')
    }
    const commit = (m: string): void => {
      git(dir, 'add', '-A', '-f')
      git(dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '--no-verify', '-m', m)
    }
    git(dir, 'init', '-q')
    commit('no attributes')
    assert.deepEqual(leaks(archived(dir)).filter((p) => !p.endsWith('/')).sort(), files.filter((f) => f !== 'orca-plugin.json').sort())
    const attributes = spawnSync('git', ['show', 'HEAD:.gitattributes'], { cwd: root, encoding: 'utf8' })
    if (isCheckout(root)) {
      writeFileSync(join(dir, '.gitattributes'), attributes.stdout)
      commit('Orbit\'s attributes')
      assert.deepEqual(archived(dir), ['.gitattributes', 'orca-plugin.json'])
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
