import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isBotWorkspace, placeWorkspace, planetForProject, sunRootOf } from '../src/mapping.ts'
import type { ProjectRow, SunRoot, WorkspaceRow } from '../src/mapping.ts'

const HOME = '/home/dev'
const roots: SunRoot[] = [{ prefix: `${HOME}/experiments-`, label: 'Lab' }]
const P = (id: string, name: string, path: string): ProjectRow => ({ id, name, path })
const W = (id: string, name: string, path: string, p?: ProjectRow): WorkspaceRow => ({ id, name, path, project: p?.name ?? null, projectId: p?.id ?? null })

const hub = P('hub', 'Hub', `${HOME}/work/hub`)
const shop = P('shop', 'Shop', `${HOME}/work/shop`)
const run = P('r1', 'run-4f2a', `${HOME}/experiments-2026-12-10/run-4f2a`)
const nested = P('repo', 'repo', `${HOME}/experiments-2026-12-10/nested-run/repo`)
const plain = P('pl', 'plain-run', `${HOME}/experiments-2026-12-10/plain-run`)

test('with nothing in the middle every project is a planet, even one in a scratch folder', () => {
  assert.deepEqual(placeWorkspace(W('w1', 'main', hub.path, hub), hub, []), { kind: 'planet', id: 'hub', name: 'Hub' })
  assert.deepEqual(placeWorkspace(W('w2', 'main', run.path, run), run, []), { kind: 'planet', id: 'r1', name: 'run-4f2a' })
  assert.deepEqual(planetForProject(run, []), { id: 'r1', name: 'run-4f2a' })
})

test('a scratch run is a moon of the sun, named from the run, not a planet called run-4f2a', () => {
  assert.deepEqual(placeWorkspace(W('w1', 'trial/x', run.path, run), run, roots, 'hub'), { kind: 'sun', moonName: 'Lab run 4f2a' })
})

test('a scratch clone nested one folder deeper, and a non run-* name, also orbit the sun', () => {
  assert.deepEqual(placeWorkspace(W('w2', 'main', nested.path, nested), nested, roots, 'hub'), { kind: 'sun', moonName: 'Lab repo' })
  assert.deepEqual(placeWorkspace(W('w3', 'plain-run', plain.path, plain), plain, roots, 'hub'), { kind: 'sun', moonName: 'Lab plain-run' })
})

test('the sun project itself orbits the sun with no moon rename (so it can hold the sun agent)', () => {
  assert.deepEqual(placeWorkspace(W('w4', 'main', hub.path, hub), hub, roots, 'hub'), { kind: 'sun', moonName: null })
  const wt = W('w5', 'feature-x', `${HOME}/worktrees/hub/feature-x`, hub)
  assert.deepEqual(placeWorkspace(wt, hub, roots, 'hub'), { kind: 'sun', moonName: null })
})

test('a real project is a planet labelled with its sidebar name, whatever its worktree folder is called', () => {
  const w = W('w6', 'ticket-1234-buyer-form', `${HOME}/worktrees/shop/ticket-1234-buyer-form`, shop)
  assert.deepEqual(placeWorkspace(w, shop, roots, 'hub'), { kind: 'planet', id: 'shop', name: 'Shop' })
})

test('planets are projects only: a project-less folder workspace is not drawn (control: the same folder as a project is a planet)', () => {
  const w = W('6f1b', 'Notes', `${HOME}/scratch/notes`)
  assert.deepEqual(placeWorkspace(w, undefined, roots, 'hub'), { kind: 'none', why: 'no project' })
  assert.deepEqual(placeWorkspace(w, undefined, []), { kind: 'none', why: 'no project' })
  const notes = P('notes', 'Notes', `${HOME}/scratch/notes`)
  assert.deepEqual(placeWorkspace(W('6f1b', 'Notes', notes.path, notes), notes, roots, 'hub'), { kind: 'planet', id: 'notes', name: 'Notes' })
})

// The row shape Orca's workspace.list gives a bot's chat folder (seen 2026-12-12): kind folder, no project, no host, the bot's folder.
const botRow = (slug: string, name: string): WorkspaceRow => ({ id: `folder:${slug}`, kind: 'folder', name, path: `${HOME}/.orca/bots/${slug}`, project: null, projectId: null })

test('a bot chat folder is never a planet, with or without a sun or scratch roots', () => {
  const w = botRow('daily-notes', 'Daily notes')
  assert.equal(isBotWorkspace(w), true)
  assert.deepEqual(placeWorkspace(w, undefined, []), { kind: 'none', why: 'bot' })
  assert.deepEqual(placeWorkspace(w, undefined, roots, 'hub'), { kind: 'none', why: 'bot' })
  assert.deepEqual(placeWorkspace(w, undefined, [{ prefix: `${HOME}/`, label: 'Home' }], 'hub'), { kind: 'none', why: 'bot' }) // a root that holds it does not make it a moon
  assert.equal(isBotWorkspace({ ...w, path: w.path + '/' }), true)
  assert.equal(isBotWorkspace({ ...w, path: 'C:\\Users\\dev\\.orca\\bots\\daily-notes' }), true)
})

test('isBotWorkspace near-misses stay what they are: a project, a worktree, a folder beside or inside the bots folder', () => {
  assert.equal(isBotWorkspace({ ...botRow('x', 'X'), projectId: 'p1' }), false) // a real project that happens to live there
  assert.equal(isBotWorkspace({ ...botRow('x', 'X'), kind: 'worktree' }), false)
  assert.equal(isBotWorkspace({ ...botRow('x', 'X'), path: `${HOME}/.orca/bots` }), false) // the bots folder itself
  assert.equal(isBotWorkspace({ ...botRow('x', 'X'), path: `${HOME}/.orca/bots/x/sub` }), false)
  assert.equal(isBotWorkspace({ ...botRow('x', 'X'), path: `${HOME}/my.orca/bots/x` }), false)
  assert.equal(isBotWorkspace({ ...botRow('x', 'X'), path: `${HOME}/work/bots/x` }), false)
  const proj = P('bp', 'Bot tools', `${HOME}/.orca/bots/x`)
  assert.deepEqual(placeWorkspace({ ...botRow('x', 'X'), projectId: 'bp' }, proj, []), { kind: 'planet', id: 'bp', name: 'Bot tools' })
})

test('sunRootOf: a dash prefix matches any dated folder, a plain prefix matches only itself and what is inside', () => {
  assert.ok(sunRootOf(`${HOME}/experiments-2027-01-03/run-aaaa`, roots))
  assert.equal(sunRootOf(`${HOME}/experiments/run-aaaa`, roots), null)
  const plainRoots = [{ prefix: `${HOME}/lab`, label: 'Lab' }]
  assert.ok(sunRootOf(`${HOME}/lab`, plainRoots))
  assert.ok(sunRootOf(`${HOME}/lab/x/y`, plainRoots))
  assert.equal(sunRootOf(`${HOME}/laboratory/x`, plainRoots), null)
})

test('planetForProject: a visible real project gets a planet even when idle; the sun project and every scratch run do not', () => {
  assert.deepEqual(planetForProject(shop, roots, 'hub'), { id: 'shop', name: 'Shop' })
  assert.equal(planetForProject(hub, roots, 'hub'), null)
  assert.equal(planetForProject(run, roots, 'hub'), null)
  assert.equal(planetForProject(nested, roots, 'hub'), null)
  assert.equal(planetForProject(plain, roots, 'hub'), null)
})
