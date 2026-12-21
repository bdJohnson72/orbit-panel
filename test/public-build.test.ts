// The tracked tree is the public build: a release pushes it as it is, with no strip step. So nothing that types into a terminal may be
// in it. The needs-you adapter (read an agent's reply lines, type the answer into its terminal with terminal.sendText) left Orbit on
// 2026-12-19 for its own local plugin; this test fails if it, or the terminal:send capability it needed, comes back.
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))

// The one line allowed to name the adapter's old keys: the list mergeConfig drops from an old stored config.
const ALLOWED = /^const GONE_KEYS = /
const FORBIDDEN: Array<[string, RegExp]> = [
  ['the terminal:send capability', /terminal:send/],
  ['typing into a terminal (terminal.sendText)', /sendText/],
  ['the needs-you tray', /\btray/i],
  ['the adapter\'s answer handler or its posts', /orbit\.(answer|decisions)\b/],
  ['the adapter\'s settings', /\b(answerTitle|queuePath|answerTerminalId|testTerminalId)\b/],
  ['the adapter\'s readers', /\b(readQueue|readReplyDecisions|decisionsFromTranscript|parseQueue|answerText)\b/],
  ['the adapter\'s parser module', /decisions\.ts/]
]

/** Every hit of a forbidden pattern in these files, as "path:line  what: text". */
function scan(files: Array<{ path: string; text: string }>): string[] {
  const hits: string[] = []
  for (const f of files) {
    f.text.split('\n').forEach((line, i) => {
      if (ALLOWED.test(line.trim())) return
      for (const [what, re] of FORBIDDEN) if (re.test(line)) hits.push(`${f.path}:${i + 1}  ${what}: ${line.trim().slice(0, 100)}`)
    })
  }
  return hits
}

/** The capability kinds a manifest asks for. */
const capabilities = (manifest: string): string[] => (JSON.parse(manifest).capabilities ?? []).map((c: { kind: string }) => c.kind)

// The code Orca loads (the manifest, the worker, the panel) and the dev scripts that ship beside it.
function shipped(): Array<{ path: string; text: string }> {
  const out: Array<{ path: string; text: string }> = []
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name)
      if (statSync(p).isDirectory()) walk(p)
      else if (/\.(ts|js|json|html|css)$/.test(name)) out.push({ path: relative(root, p), text: readFileSync(p, 'utf8') })
    }
  }
  for (const d of ['src', 'panel', 'dev']) walk(join(root, d))
  out.push({ path: 'orca-plugin.json', text: readFileSync(join(root, 'orca-plugin.json'), 'utf8') })
  return out
}

test('the manifest does not ask for terminal:send (Orbit never types into a terminal)', () => {
  const caps = capabilities(readFileSync(join(root, 'orca-plugin.json'), 'utf8'))
  assert.equal(caps.includes('terminal:send'), false)
  assert.deepEqual(caps, ['agent:read', 'workspace:read', 'workspace:write', 'notifications:show', 'storage:own'])
})

test('no needs-you tray code in the shipped files', () => {
  const hits = scan(shipped())
  assert.deepEqual(hits, [], `\n${hits.join('\n')}`)
  assert.equal(existsSync(join(root, 'src', 'decisions.ts')), false, 'src/decisions.ts is the tray\'s parser')
})

// Bad control: the scan and the capability check do catch what they are for. These are the lines the tray had before it left.
test('bad control: the old tray lines and a manifest with terminal:send are caught', () => {
  const old = [
    { path: 'src/worker.ts', text: "const send = (): Promise<{ accepted: boolean }> => orca.host.call('terminal.sendText', { terminalId, text, enter: submit })" },
    { path: 'src/worker.ts', text: "  orca.panels.handle('orbit.answer', async (input: any) => (await answer(String(input?.id), String(input?.option))) as never)" },
    { path: 'panel/orbit.js', text: "const trayEl = $('tray')" },
    { path: 'src/config.ts', text: '  queuePath?: string' },
    { path: 'src/sources.ts', text: "import { decisionsFromTranscript, parseQueue } from './decisions.ts'" }
  ]
  assert.equal(scan(old).length >= old.length, true)
  for (const f of old) assert.notDeepEqual(scan([f]), [], f.text)
  assert.deepEqual(scan([{ path: 'src/config.ts', text: "const GONE_KEYS = ['tray', 'queuePath']" }]), []) // the one allowed line
  const bad = JSON.stringify({ capabilities: [{ kind: 'agent:read' }, { kind: 'terminal:send' }] })
  assert.equal(capabilities(bad).includes('terminal:send'), true)
  assert.notDeepEqual(scan([{ path: 'orca-plugin.json', text: bad }]), [])
})
