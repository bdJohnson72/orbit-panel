import assert from 'node:assert/strict'
import { test } from 'node:test'

import { centerValue, findProject, parseCenter, sunLabel, sunSpec } from '../src/center.ts'
import { placeWorkspace, planetForProject } from '../src/mapping.ts'
import type { ProjectRow, SunRoot, WorkspaceRow } from '../src/mapping.ts'

const HOME = '/home/dev'
const roots: SunRoot[] = [{ prefix: `${HOME}/experiments-`, label: 'Lab' }]
const P = (id: string, name: string, path: string): ProjectRow => ({ id, name, path })
const W = (id: string, name: string, path: string, p?: ProjectRow): WorkspaceRow => ({ id, name, path, project: p?.name ?? null, projectId: p?.id ?? null })

const hub = P('hub-1', 'Hub', `${HOME}/work/control-room`)
const shop = P('shop-1', 'Shop', `${HOME}/work/shop`)
const run = P('r1', 'run-d902', `${HOME}/experiments-2026-12-10/run-d902`)
const projects = [hub, shop, run]

test('parseCenter: nothing, an empty string, "none" and junk are none (the default)', () => {
  for (const v of [undefined, null, '', '  ', 'none', ' None ', 42, {}]) assert.deepEqual(parseCenter(v), { kind: 'none' })
})

test('parseCenter: project:<ref>, an agent title, and a title limited to a project', () => {
  assert.deepEqual(parseCenter('project:abc-123'), { kind: 'project', ref: 'abc-123' })
  assert.deepEqual(parseCenter('project: Shop '), { kind: 'project', ref: 'Shop' })
  assert.deepEqual(parseCenter('project:'), { kind: 'none' }) // names no project
  assert.deepEqual(parseCenter('Captain'), { kind: 'agent', title: 'Captain', project: null })
  assert.deepEqual(parseCenter('Captain@Hub'), { kind: 'agent', title: 'Captain', project: 'Hub' })
  assert.deepEqual(parseCenter('Captain@'), { kind: 'agent', title: 'Captain@', project: null })
})

test('centerValue is the inverse of parseCenter', () => {
  for (const v of ['none', 'project:abc', 'Captain', 'Captain@Hub']) assert.equal(centerValue(parseCenter(v)), v)
})

test('findProject: by id, then name (any case), then folder name', () => {
  assert.equal(findProject(projects, 'shop-1')?.id, 'shop-1')
  assert.equal(findProject(projects, 'shop')?.id, 'shop-1')
  assert.equal(findProject(projects, 'CONTROL-ROOM')?.id, 'hub-1')
  assert.equal(findProject(projects, 'nothing'), undefined)
})

test('center none: nothing is the sun, every project is a planet, scratch runs too, and no roots apply', () => {
  const s = sunSpec({ kind: 'none' }, projects, null, roots)
  assert.deepEqual(s, { projectId: null, title: null, roots: [] })
  assert.deepEqual(placeWorkspace(W('w', 'x', hub.path, hub), hub, s.roots, s.projectId), { kind: 'planet', id: 'hub-1', name: 'Hub' })
  assert.deepEqual(placeWorkspace(W('w', 'x', run.path, run), run, s.roots, s.projectId), { kind: 'planet', id: 'r1', name: 'run-d902' })
  assert.deepEqual(planetForProject(hub, s.roots, s.projectId), { id: 'hub-1', name: 'Hub' })
})

test('center project:<ref>: that project is the sun (it has no planet), the others are planets, runs orbit it by path', () => {
  const s = sunSpec(parseCenter('project:shop'), projects, null, roots)
  assert.equal(s.projectId, 'shop-1')
  assert.equal(s.title, null) // a project center has no sun agent
  assert.deepEqual(placeWorkspace(W('w', 'x', shop.path, shop), shop, s.roots, s.projectId), { kind: 'sun', moonName: null })
  assert.equal(planetForProject(shop, s.roots, s.projectId), null)
  assert.deepEqual(placeWorkspace(W('w', 'x', hub.path, hub), hub, s.roots, s.projectId), { kind: 'planet', id: 'hub-1', name: 'Hub' })
  assert.deepEqual(placeWorkspace(W('w', 'x', run.path, run), run, s.roots, s.projectId), { kind: 'sun', moonName: 'Lab run d902' })
})

test('center project:<ref> that matches no project: nothing is the sun', () => {
  assert.equal(sunSpec(parseCenter('project:gone'), projects, null, roots).projectId, null)
})

test('center agent title: the project where that agent runs is the sun; before the agent exists nothing is', () => {
  const found = sunSpec(parseCenter('Captain'), projects, 'shop-1', roots)
  assert.equal(found.title, 'Captain')
  assert.deepEqual(placeWorkspace(W('w', 'x', shop.path, shop), shop, found.roots, found.projectId), { kind: 'sun', moonName: null })
  const missing = sunSpec(parseCenter('Captain'), projects, null, roots)
  assert.deepEqual(placeWorkspace(W('w', 'x', shop.path, shop), shop, missing.roots, missing.projectId), { kind: 'planet', id: 'shop-1', name: 'Shop' })
})

test('center title@project: the project is the one named, whatever project an agent with that title runs in', () => {
  const s = sunSpec(parseCenter('Captain@hub'), projects, 'shop-1', roots)
  assert.equal(s.projectId, 'hub-1')
  assert.equal(s.title, 'Captain')
  assert.equal(sunSpec(parseCenter('Captain@gone'), projects, 'shop-1', roots).projectId, null)
})

test('sunLabel: project name, "<project> · <title>" with offline when it does not run, the override wins, none has no label', () => {
  const o = { projectName: 'Shop', running: true }
  assert.equal(sunLabel({ kind: 'none' }, o), '')
  assert.equal(sunLabel({ kind: 'project', ref: 'shop' }, o), 'Shop')
  assert.equal(sunLabel({ kind: 'project', ref: 'shop' }, { ...o, running: false }), 'Shop') // a project is never "offline"
  assert.equal(sunLabel({ kind: 'project', ref: 'gone' }, { projectName: null, running: false }), 'gone')
  assert.equal(sunLabel(parseCenter('Captain'), o), 'Shop · Captain')
  assert.equal(sunLabel(parseCenter('Captain'), { ...o, running: false }), 'Shop · Captain offline')
  assert.equal(sunLabel(parseCenter('Captain'), { projectName: null, running: false }), 'Captain offline')
  assert.equal(sunLabel(parseCenter('Captain'), { ...o, override: 'Mission control' }), 'Mission control')
  assert.equal(sunLabel({ kind: 'none' }, { ...o, override: 'x' }), '')
})
