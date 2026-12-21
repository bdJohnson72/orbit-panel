// Orbit 1.2, "Bots belong somewhere" (concept 2, "Docked at home", picked 2026-12-18): which projects a bot is bound to. Orca's bot
// settings write it to the bot's own bot.json as skillProjects (a list of project ids). No host call reads bots and `orca bot list --json`
// does not carry it (checked 2026-12-18 on Orca 1.4.313), so the worker reads the bot.json files: id and skillProjects only.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

import { boundProjects, parseBotJson } from '../src/bots.ts'
import { readBindings } from '../src/sources.ts'

const roots: string[] = []
after(() => roots.forEach((r) => rmSync(r, { recursive: true, force: true })))

test('parseBotJson: the bot id and its bound project ids, nothing else; no skillProjects is no binding', () => {
  const full = JSON.stringify({ id: 'b-1', name: 'Ledger', agent: 'claude', avatar: 'x', members: [{ name: 'someone' }], skillProjects: ['proj-a', 'proj-b'] })
  assert.deepEqual(parseBotJson(full), { id: 'b-1', projects: ['proj-a', 'proj-b'] })
  assert.deepEqual(parseBotJson(JSON.stringify({ id: 'b-2', name: 'Plain' })), { id: 'b-2', projects: [] })
  assert.deepEqual(parseBotJson(JSON.stringify({ id: 'b-3', skillProjects: ['p', '', 7, 'p', ' q '] })), { id: 'b-3', projects: ['p', 'q'] }) // junk and repeats dropped
  assert.equal(parseBotJson('not json'), null)
  assert.equal(parseBotJson(JSON.stringify({ name: 'no id' })), null)
  assert.equal(parseBotJson(JSON.stringify([1, 2])), null)
})

test('readBindings: every <dir>/*/bot.json by bot id (a folder name is not the bot), unreadable ones skipped', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'orbit-bots-'))
  roots.push(dir)
  const put = (folder: string, text: string) => {
    mkdirSync(join(dir, folder), { recursive: true })
    writeFileSync(join(dir, folder, 'bot.json'), text)
  }
  put('ledger', JSON.stringify({ id: 'b-1', name: 'Ledger', skillProjects: ['proj-a'] }))
  put('ledger-2', JSON.stringify({ id: 'b-2', name: 'Ledger', skillProjects: ['proj-b', 'proj-c'] }))
  put('plain', JSON.stringify({ id: 'b-3', name: 'Plain' }))
  put('broken', '{')
  mkdirSync(join(dir, 'empty-folder'))
  writeFileSync(join(dir, 'stray-file'), 'x')
  const m = await readBindings(dir)
  assert.deepEqual(Object.fromEntries(m), { 'b-1': ['proj-a'], 'b-2': ['proj-b', 'proj-c'], 'b-3': [] })
  assert.equal((await readBindings(join(dir, 'missing'))).size, 0)
})

test('boundProjects: each bound id with its name and the body it is drawn as; hidden or unknown projects have no planet', () => {
  const all = [
    { id: 'proj-a', name: 'Atlas', hidden: false },
    { id: 'proj-h', name: 'Test rig', hidden: true },
    { id: 'proj-s', name: 'Core', hidden: false }
  ]
  const planetOf = (id: string) => (id === 'proj-a' ? 'p:proj-a' : id === 'proj-s' ? 'sun' : null)
  assert.deepEqual(boundProjects(['proj-h', 'proj-a', 'gone', 'proj-s'], all, planetOf), [
    { id: 'proj-h', name: 'Test rig', planet: null },
    { id: 'proj-a', name: 'Atlas', planet: 'p:proj-a' },
    { id: 'gone', name: '', planet: null },
    { id: 'proj-s', name: 'Core', planet: 'sun' }
  ])
  assert.deepEqual(boundProjects([], all, planetOf), [])
})
