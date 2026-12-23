// A setting Orbit no longer has (2026-12-22: workingMark, the development key that drew working bots as before) may still be in a person's
// stored config, and an older worker may still post it. Neither may stop Orbit: the worker reads the rest and drops the key on the next
// write, and the panel draws what it draws without it. The planted failures are strict readers, one on each side, that refuse the key.
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { mergeConfig } from '../src/config.ts'
import activate, { deactivate } from '../src/worker.ts'
import { at, edit, type Mutate } from './helpers/layout-panels.ts'
import { NOW } from './helpers/layout-sky.ts'
import { loadPanel } from './helpers/panel-vm.ts'
import { seatSky } from './helpers/seat-sky.ts'

const SRC = fileURLToPath(new URL('../src/', import.meta.url))
const ends: (() => void)[] = [deactivate]
after(() => ends.forEach((f) => f()))

/** The worker with one line of worker.ts changed, from a copy inside the plugin folder (.orca/ is not in git). */
async function planted(from: string, to: string): Promise<typeof activate> {
  mkdirSync(join(SRC, '..', '.orca'), { recursive: true })
  const dir = mkdtempSync(join(SRC, '..', '.orca', 'mut-'))
  ends.push(() => rmSync(dir, { recursive: true, force: true }))
  cpSync(SRC, dir, { recursive: true })
  const src = readFileSync(join(dir, 'worker.ts'), 'utf8')
  assert.ok(src.includes(from), `mutation target missing: ${from}`)
  writeFileSync(join(dir, 'worker.ts'), src.replace(from, to))
  const m = await import(pathToFileURL(join(dir, 'worker.ts')).href)
  ends.push(m.deactivate)
  return m.default
}

/** Starts the worker on a stored config that still has the key, reads the sky, then changes another setting. */
async function run(act = activate) {
  const store = new Map<string, unknown>([['config', { workingMark: 'old', tilt: 30, bots: false }]])
  const handlers = new Map<string, (i: unknown) => Promise<any>>()
  const lists: Record<string, unknown> = { 'project.list': { projects: [] }, 'workspace.list': { workspaces: [] }, 'agents.list': { agents: [] } }
  act({
    log() {},
    storage: { get: async (k: string) => store.get(k) ?? null, set: async (k: string, v: unknown) => void store.set(k, v), delete: async (k: string) => void store.delete(k), keys: async () => [...store.keys()] },
    host: { call: async (m: string) => lists[m] ?? {} },
    events: { on() {} },
    panels: { handle: (n: string, h: any) => void handlers.set(n, h), post() {} }
  } as any, { claudeAccounts: async () => [], botBins: ['no-orca'], botExec: async () => ({ code: 'ENOENT', stdout: '' }) } as any)
  const { settings } = await handlers.get('orbit.snapshot')!({ full: true })
  await handlers.get('orbit.config.set')!({ labelSize: 'large' })
  return { settings, stored: store.get('config') }
}

test('a stored config that still has workingMark loads: the other settings stand, the panel is not told of it, and the next write drops it', async () => {
  const { settings, stored } = await run()
  assert.equal(settings.tilt, 30)
  assert.ok(!('workingMark' in settings))
  assert.deepEqual(stored, { tilt: 30, bots: false, labelSize: 'large' })
  assert.deepEqual(mergeConfig({}, { workingMark: 'old' }), {})
})
test('planted failure: a worker that refuses a setting it does not know does not load', async () => {
  const strict = await planted('config = v as Config', "{ if ('workingMark' in v) throw new Error('unknown setting: workingMark'); config = v as Config }")
  await assert.rejects(run(strict), /unknown setting: workingMark/)
})

/** Every canvas call of one drawing, and the legend's state, with the key in the snapshot or not. */
async function drawn(key: boolean, mutate?: Mutate) {
  const p = await loadPanel({ w: 1600, h: 1000, now: NOW, mutate })
  const s = seatSky(12)
  if (key) s.settings.workingMark = 'old'
  await p.snap(s)
  at(p, 40)
  assert.ok(p.log.length > 500)
  return JSON.stringify(p.log)
}
test('a snapshot from an older worker that still has workingMark draws the very same sky', async () => {
  assert.equal(await drawn(true), await drawn(false))
})
test('planted failure: a panel that refuses a setting it does not know draws nothing', async () => {
  await assert.rejects(drawn(true, edit('orbit.js', '  const view = snap.settings || {}\n', "  const view = snap.settings || {}\n  if ('workingMark' in view) throw new Error('unknown setting: workingMark')\n")), /unknown setting: workingMark/)
})
