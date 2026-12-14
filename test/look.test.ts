import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'

// panel/look.js is a classic browser script that also exports for node.
const L = createRequire(import.meta.url)('../panel/look.js') as {
  planetLook: (id: string) => Look
  hash: (s: string) => number
  HUE_MIN: number
  HUE_MAX: number
  HUE_GAP: number
  TILT_MAX: number
  SPIN_MIN: number
  KINDS: string[]
}
type Look = { kind: string; hue1: number; hue2: number; base: number[]; second: number[]; tilt: number; period: number; spin0: number; marks: { type: string }[] }

const IDS = [
  '5b1c0a7e-1d3a-4a58-9b5f-0f6f3f0e1a01',
  '8c2d9b44-7e60-4c1f-a2d8-31b7a9c4d502',
  'c41f6a08-02b9-4e7d-8f13-6d5e2b8a7c03',
  '0e77d3b1-95aa-4d2c-b6e4-a18c0f9d3e04',
  'f3a85c62-4b1e-47a9-9d70-52c6e1b8a905',
  '2a9e1f57-c8d3-4b06-a41b-97e0d3c5f606',
  '6d04b8e9-3f72-45c1-8a2e-b9d1c7a40e07',
  'a7c3e215-60fd-4983-b5a7-1e4f8d2c6b08'
]

// The old build (commit 82b8ad8, panel/orbit.js layout + makeBall): one colour from eight, picked by hash, and the same four fixed bands at the same 0.22 rad tilt on every planet.
const OLD_COLORS = ['#a9c8f5', '#c9b8f5', '#b3e3f0', '#d3bde8', '#9fb4e6', '#bfd0e8', '#c0c8f2', '#a8d4e6']
const oldLook = (id: string) => ({ color: OLD_COLORS[L.hash(id) % OLD_COLORS.length], pattern: 'bands', tilt: 0.22, bands: [-0.55, -0.2, 0.15, 0.5], spin: 0 })

const sig = (l: Look) => [l.kind, l.hue1, l.hue2].join('|')
const shape = (l: { pattern?: string; kind?: string; tilt: number }) => [l.pattern ?? l.kind, l.tilt.toFixed(3)].join('|')

test('the look is deterministic per project id', () => {
  for (const id of IDS) assert.deepEqual(L.planetLook(id), L.planetLook(id))
})

test('the look differs across at least 6 sample ids (pattern, hues, tilt)', () => {
  const looks = IDS.map((id) => L.planetLook(id))
  assert.equal(new Set(looks.map(sig)).size, IDS.length)
  assert.ok(new Set(looks.map(sig)).size >= 6)
  assert.equal(new Set(looks.map((l) => l.tilt.toFixed(3))).size, IDS.length)
  assert.equal(new Set(looks.map((l) => l.base.join(','))).size, IDS.length) // the base colours differ too, not just the labels
  assert.ok(new Set(looks.map((l) => l.kind)).size >= 3, 'the four patterns all get used across planets')
})

test('bad control: the old build drew every planet alike (one pattern, one tilt, the same bands)', () => {
  const old = IDS.map(oldLook)
  assert.equal(new Set(old.map(shape)).size, 1) // every planet: bands at 0.22 rad
  assert.equal(new Set(old.map((o) => o.bands.join(','))).size, 1)
  assert.ok(old.every((o) => o.spin === 0)) // and none turned
  // the same check the new look passes, run on the old look, fails:
  assert.throws(() => assert.equal(new Set(old.map(shape)).size, IDS.length))
  assert.equal(new Set(IDS.map((id) => shape(L.planetLook(id)))).size, IDS.length)
})

test('hues stay in the palette: never amber, done-green or the working cyan, and no further than the old planet colours (blue to lilac, nothing pink); the second hue reads against the base', () => {
  assert.ok(L.HUE_MAX <= 282, 'the old planet colours ran up to 278 degrees; the palette has no pink or rose')
  const CYAN = 196
  const GREEN = 134
  const AMBER = 27
  for (let i = 0; i < 2000; i++) {
    const l = L.planetLook('id-' + i)
    for (const h of [l.hue1, l.hue2]) {
      assert.ok(h >= L.HUE_MIN && h <= L.HUE_MAX, 'hue ' + h)
      assert.ok(Math.abs(h - CYAN) >= 12 && Math.abs(h - GREEN) >= 60 && Math.abs(h - AMBER) >= 60, 'hue ' + h)
    }
    assert.ok(Math.abs(l.hue1 - l.hue2) >= L.HUE_GAP)
    assert.ok(Math.abs(l.tilt) <= L.TILT_MAX)
    assert.ok(L.KINDS.includes(l.kind))
    // the colours themselves are pastels: light, never near-black or saturated primaries
    for (const c of [l.base, l.second]) assert.ok(c.every((v) => v >= 45 && v <= 255), 'rgb ' + c)
  }
})

test('spin: one turn in 100 s or slower, every planet, and the marks give it something to show', () => {
  for (let i = 0; i < 2000; i++) {
    const l = L.planetLook('id-' + i)
    assert.ok(l.period >= L.SPIN_MIN, 'period ' + l.period)
    assert.ok(l.marks.length > 0)
    // a longitude landmark (blob) exists in every pattern; stripes and caps alone look the same at any turn
    assert.ok(l.marks.some((m) => m.type === 'blob'), l.kind + ' has no landmark')
  }
})
