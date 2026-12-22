import assert from 'node:assert/strict'
import { test } from 'node:test'

import { applyVisibility, projectChoices } from '../src/filter.ts'
import type { ProjectRow, SunRoot } from '../src/mapping.ts'

const HOME = '/home/dev'
const roots: SunRoot[] = [{ prefix: `${HOME}/experiments-`, label: 'Lab' }]
const P = (id: string, name: string, path: string): ProjectRow => ({ id, name, path })
const hub = P('hub', 'Hub', `${HOME}/work/hub`)
const shop = P('shop', 'Shop', `${HOME}/work/shop`)
const violet = P('v', 'Violet', `${HOME}/violet`)
const run = P('r1', 'run-aa', `${HOME}/experiments-2026-12-10/run-aa`)
const projects = [hub, shop, violet, run]
const W = (id: string, projectId: string | null) => ({ id, projectId })
const workspaces = [W('w1', 'hub'), W('w2', 'shop'), W('w3', 'shop'), W('w4', 'v'), W('w5', 'r1'), W('w6', null)]
const base = { hidden: [] as string[], sunProjectId: 'hub' as string | null, roots }

test('nothing unchecked: every project and every workspace stays', () => {
  const v = applyVisibility(projects, workspaces, base)
  assert.deepEqual(v.projects.map((p) => p.id), ['hub', 'shop', 'v', 'r1'])
  assert.equal(v.workspaces.length, 6)
  assert.equal(v.centerHidden, false)
})

test('an unchecked project is gone with all its workspaces, so its agents are never fetched or counted', () => {
  const v = applyVisibility(projects, workspaces, { ...base, hidden: ['shop'] })
  assert.deepEqual(v.projects.map((p) => p.id), ['hub', 'v', 'r1'])
  assert.deepEqual(v.workspaces.map((w) => w.id), ['w1', 'w4', 'w5', 'w6'])
})

test('a project-less folder workspace has no project to uncheck and stays', () => {
  const v = applyVisibility(projects, workspaces, { ...base, hidden: ['hub', 'shop', 'v', 'r1'] })
  assert.deepEqual(v.workspaces.map((w) => w.id), ['w6'])
})

test('an id that names no project is ignored', () => {
  const v = applyVisibility(projects, workspaces, { ...base, hidden: ['gone'] })
  assert.equal(v.projects.length, 4)
  assert.equal(v.workspaces.length, 6)
})

test('the center project unchecked: the center is reported hidden and the scratch runs that orbit it go too (not a pile of planets)', () => {
  const v = applyVisibility(projects, workspaces, { ...base, hidden: ['hub'] })
  assert.equal(v.centerHidden, true)
  assert.deepEqual(v.projects.map((p) => p.id), ['shop', 'v'])
  assert.deepEqual(v.workspaces.map((w) => w.id), ['w2', 'w3', 'w4', 'w6'])
})

test('another project unchecked while the center stays: scratch runs stay too', () => {
  const v = applyVisibility(projects, workspaces, { ...base, hidden: ['shop'] })
  assert.equal(v.centerHidden, false)
  assert.ok(v.projects.some((p) => p.id === 'r1'))
})

test('no center: unchecking a project never reports a hidden center', () => {
  const v = applyVisibility(projects, workspaces, { hidden: ['hub'], sunProjectId: null, roots: [] })
  assert.equal(v.centerHidden, false)
  assert.equal(v.projects.length, 3)
})

test('projectChoices: one row per project sorted by name, shown unless unchecked, scratch runs marked', () => {
  const rows = projectChoices(projects, ['shop'], roots)
  assert.deepEqual(rows.map((r) => [r.id, r.shown, r.run]), [
    ['hub', true, false],
    ['r1', true, true],
    ['shop', false, false],
    ['v', true, false]
  ])
  assert.ok(projectChoices(projects, [], []).every((r) => !r.run)) // with no roots configured nothing is a scratch run
})
