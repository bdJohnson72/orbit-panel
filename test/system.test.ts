import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'

// panel/system.js is a classic browser script that also exports for node.
const { planSystem } = createRequire(import.meta.url)('../panel/system.js') as { planSystem: (moons: Moon[], base: number) => Plan }

type Agent = { key: string }
type Moon = { id: string; name: string; branch: string | null; agents: Agent[] }
type Dot = { key: string; moonId: string; ring: string | null; orbitR: number; slot: number; n: number; worktree: string; branch: string | null }
type Plan = { dots: Dot[]; rings: { id: string; moonId: string; name: string; branch: string | null; orbitR: number; agents: number }[]; outerR: number }

const M = (id: string, name: string, keys: string[]): Moon => ({ id, name, branch: `b/${name}`, agents: keys.map((key) => ({ key })) })
// What the build before D21 drew for the same input: a body for the worktree plus a body for each agent.
const oldBodies = (moons: Moon[]) => moons.length + moons.reduce((n, m) => n + m.agents.length, 0)

test('the attic case: one worktree and one agent is exactly one dot, no ring (the old build drew two bodies)', () => {
  const attic = [M('w1', 'Ingest Notes', ['s1'])]
  assert.equal(oldBodies(attic), 2) // bad control: the moon-and-moonlet model counts two for one agent
  const plan = planSystem(attic, 9)
  assert.equal(plan.dots.length, 1)
  assert.equal(plan.rings.length, 0)
  assert.equal(plan.dots[0].ring, null) // orbits the planet directly
  assert.equal(plan.dots[0].orbitR, 9 + 8)
})

test('two worktrees with one agent each: two rings, two dots, each dot on its own ring', () => {
  const plan = planSystem([M('w1', 'Ingest Notes', ['s1']), M('w2', 'Lint', ['s2'])], 9)
  assert.equal(plan.dots.length, 2)
  assert.equal(plan.rings.length, 2)
  assert.deepEqual(plan.dots.map((d) => d.ring), plan.rings.map((r) => r.id))
  assert.notEqual(plan.rings[0].orbitR, plan.rings[1].orbitR)
  for (const d of plan.dots) assert.equal(d.orbitR, plan.rings.find((r) => r.id === d.ring)!.orbitR)
  assert.deepEqual(plan.rings.map((r) => r.name), ['Ingest Notes', 'Lint']) // names ride on the ring, for hover
})

test('dots equal agents, whatever the worktrees look like', () => {
  const moons = [M('a', 'a', ['1', '2', '3']), M('b', 'b', []), M('c', 'c', ['4']), M('d', 'd', ['5', '6', '7', '8', '9'])]
  const plan = planSystem(moons, 12)
  assert.equal(plan.dots.length, 9)
  assert.equal(new Set(plan.dots.map((d) => d.key)).size, 9)
})

test('a worktree with no agent draws nothing: no ring, no dot', () => {
  const plan = planSystem([M('a', 'a', ['1']), M('b', 'empty', [])], 9)
  assert.equal(plan.dots.length, 1)
  assert.equal(plan.rings.length, 0) // one live worktree: direct orbit, and the empty one is not a ring
  const two = planSystem([M('a', 'a', ['1']), M('b', 'empty', []), M('c', 'c', ['2'])], 9)
  assert.equal(two.rings.length, 2)
  assert.ok(!two.rings.some((r) => r.name === 'empty'))
})

test('a planet with only empty worktrees plans nothing: live but quiet', () => {
  const plan = planSystem([M('a', 'a', [])], 9)
  assert.deepEqual(plan, { dots: [], rings: [], outerR: 0 })
  assert.deepEqual(planSystem([], 9), { dots: [], rings: [], outerR: 0 })
})

test('agents sit evenly on their ring; a big single worktree wraps to a second orbit, never a ring', () => {
  const plan = planSystem([M('a', 'a', ['1', '2', '3', '4']), M('b', 'b', ['5'])], 10)
  const ringA = plan.dots.filter((d) => d.moonId === 'a')
  assert.deepEqual(ringA.map((d) => [d.slot, d.n]), [[0, 4], [1, 4], [2, 4], [3, 4]])
  const big = planSystem([M('a', 'a', Array.from({ length: 10 }, (_, i) => String(i)))], 10)
  assert.equal(big.dots.length, 10)
  assert.equal(big.rings.length, 0)
  assert.equal(new Set(big.dots.map((d) => d.orbitR)).size, 2)
})

test('a dot carries its worktree name and branch for the hover card', () => {
  const plan = planSystem([M('w1', 'Ingest Notes', ['s1'])], 9)
  assert.equal(plan.dots[0].worktree, 'Ingest Notes')
  assert.equal(plan.dots[0].branch, 'b/Ingest Notes')
})
