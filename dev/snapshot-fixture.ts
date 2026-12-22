// The real worker's snapshot for a fixture, headless: runs src/worker.ts (activate, orbit.bots.get, orbit.snapshot) against an invented
// host and orca CLI read from a JSON file, prints the snapshot as JSON, and exits. Development and tests only; nothing here reaches Orca.
//   node --experimental-strip-types dev/snapshot-fixture.ts test/fixtures/engine-sky.json
// The fixture: config, projects, workspaces (workspace.list, status included), agentsBy (agents.list per workspace; `ago` ms before now
// is stateStartedAt), cli ("<args without --json and paging flags>" -> the result the orca CLI gives; a negative *At is ms before now) and
// bots (<folder> -> its bot.json). It is test/snapshot-fixture.test.ts's and the second screen's cross-check.
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import activate, { deactivate } from '../src/worker.ts'
import type { WorkerDeps } from '../src/worker.ts'

type Fixture = {
  config?: Record<string, unknown>
  projects: unknown[]
  workspaces: unknown[]
  agentsBy?: Record<string, Array<Record<string, unknown> & { ago?: number }>>
  cli?: Record<string, unknown>
  bots?: Record<string, unknown>
}

const PAGING = new Set(['--json', '--limit', '--terminal-state', '100', '6', 'active'])
const cliKey = (args: string[]): string => args.filter((a) => !PAGING.has(a)).join(' ')

/** A negative number under a key ending in At (or startedAt/settledAt) is that many ms before now. */
function relative<T>(v: T, now: number): T {
  if (Array.isArray(v)) return v.map((x) => relative(x, now)) as T
  if (v && typeof v === 'object') {
    const o: Record<string, unknown> = {}
    for (const [k, x] of Object.entries(v)) o[k] = typeof x === 'number' && x < 0 && /At$/.test(k) ? now + x : relative(x, now)
    return o as T
  }
  return v
}

export async function snapshotOf(fx: Fixture): Promise<unknown> {
  const now = Date.now()
  const dir = mkdtempSync(join(tmpdir(), 'orbit-engine-'))
  try {
    for (const [folder, json] of Object.entries(fx.bots ?? {})) {
      mkdirSync(join(dir, folder), { recursive: true })
      writeFileSync(join(dir, folder, 'bot.json'), JSON.stringify(json))
    }
    const cli = relative(fx.cli ?? {}, now)
    const deps: WorkerDeps = {
      botBins: ['fixture-orca'],
      botsDir: dir,
      botExec: async (_file, args) => {
        const key = cliKey(args)
        if (!(key in cli)) return Object.keys(cli).length ? { code: 1, stdout: JSON.stringify({ ok: false, error: { message: `not in the fixture: ${key}` } }) } : { code: 'ENOENT', stdout: '' }
        return { code: 0, stdout: JSON.stringify({ ok: true, result: cli[key] }) }
      },
      findTranscript: async () => null,
      projectRoots: [join(dir, 'no-projects')],
      tasksRoots: [join(dir, 'no-tasks')],
      todoAdapters: []
    }
    const store = new Map<string, unknown>([['config', fx.config ?? {}]])
    const handlers = new Map<string, (input: unknown) => Promise<unknown>>()
    const orca: any = {
      log: () => {},
      storage: { get: async (k: string) => store.get(k) ?? null, set: async (k: string, v: unknown) => void store.set(k, v), delete: async (k: string) => void store.delete(k), keys: async () => [...store.keys()] },
      host: {
        call: async (m: string, p: any) => {
          if (m === 'project.list') return { projects: fx.projects }
          if (m === 'workspace.list') return { workspaces: fx.workspaces }
          if (m === 'agents.list') {
            return { agents: (fx.agentsBy?.[p.workspaceId] ?? []).map(({ ago, ...a }) => ({ ...a, stateStartedAt: now - (ago ?? 0) })) }
          }
          throw new Error(`the fixture host has no ${m}`)
        }
      },
      events: { on() {} },
      panels: { handle: (n: string, h: (input: unknown) => Promise<unknown>) => void handlers.set(n, h), post: () => {} }
    }
    activate(orca, deps)
    const call = (n: string, i: unknown = {}) => (handlers.get(n) as (input: unknown) => Promise<unknown>)(i)
    await call('orbit.bots.get') // the bot poll, awaited, so the snapshot below has the bots
    return await call('orbit.snapshot', { full: true })
  } finally {
    deactivate()
    rmSync(dir, { recursive: true, force: true })
  }
}

// Run as a script (also through a symlinked folder: argv[1] is then the link, import.meta.url the real file).
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const path = process.argv[2]
  if (!path) {
    process.stderr.write('usage: node --experimental-strip-types dev/snapshot-fixture.ts <fixture.json>\n')
    process.exit(2)
  }
  let fx: Fixture
  try {
    fx = JSON.parse(readFileSync(path, 'utf8'))
  } catch (e) {
    process.stderr.write(`cannot read the fixture ${path}: ${String(e)}\n`)
    process.exit(1)
  }
  snapshotOf(fx).then(
    (s) => {
      process.stdout.write(JSON.stringify(s) + '\n')
      process.exit(0)
    },
    (e) => {
      process.stderr.write(`the worker failed on ${path}: ${String(e?.stack ?? e)}\n`)
      process.exit(1)
    }
  )
}
