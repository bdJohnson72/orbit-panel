// Declutter (real Orca shot, 2026-12-16, "looking very cluttered"): two bots parked by neighbouring planets piled their stations and wings
// on each other, a bot label ran off the left edge, and eight idle bots on the outer ring were drawn at full size. The real panel under
// node (helpers/panel-vm.ts), over the same sweep as the parked-edge test (two widths, 40 clocks each). Each rule has a bad control.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { cluttered } from './helpers/cluttered.ts'
import { loadPanel } from './helpers/panel-vm.ts'

type Mutate = (name: string, src: string) => string
/** A copy of orbit.js with one edit: a bad control. Fails if the text it breaks is gone, so a control never passes by editing nothing. */
const orbitWith = (from: string, to: string): Mutate => (name, src) => {
  if (name !== 'orbit.js') return src
  assert.ok(src.includes(from), `mutation target missing: ${from}`)
  return src.replace(from, to)
}

type Frame = {
  w: number
  h: number
  bots: Array<{ id: string; where: string; state: string; x: number; y: number; reach: number; scale: number }>
  labels: Array<{ id: string; l: number; r: number; t: number; b: number }>
  drawn: Array<{ id: string; u: number; want: number }>
}
/** Every frame of the sweep: each bot's place and drawn reach on screen, each bot label's box, and the u each bot was drawn with. */
async function sweep(mutate?: Mutate): Promise<Frame[]> {
  const out: Frame[] = []
  for (const [w, h] of [[440, 900], [800, 1000]]) {
    const p = await loadPanel({ w, h, mutate })
    await p.snap(cluttered())
    p.run(`(() => {
      const real = OrbitBots.drawBot
      globalThis.__drawn = []
      OrbitBots.drawBot = (g, o) => (globalThis.__drawn.push({ x: o.x, y: o.y, u: o.u }), real(g, o))
    })()`)
    for (let t = 0; t < 900; t += 23) {
      p.run('__drawn.length = 0')
      p.frame(t)
      out.push({
        w,
        h,
        ...JSON.parse(p.run(`JSON.stringify((() => {
          const bodies = S.bodies.filter(b => b.kind === 'bot')
          const bots = bodies.map(b => ({ id: b.id, where: b.where, state: b.bot.state, x: scrX(b.x), y: scrY(b.y), scale: b.scale,
            reach: OrbitBots.drawnReachOf(b.bot.kind, b.botSize * b.scale, sxOf(), OrbitBots.isBusy(b.bot.state)) * sxOf() }))
          const labels = [...S.botLabs.entries()].map(([id, L]) => ({ id, l: L.x - L.pw / 2, r: L.x + L.pw / 2, t: L.y - FONT_BOT - 2, b: L.y - FONT_BOT - 2 + L.ph }))
          const drawn = __drawn.map(d => {
            const b = bodies.find(b => Math.abs(scrX(b.x) - d.x) < 1e-6 && Math.abs(scrY(b.y) - d.y) < 1e-6)
            return { id: b ? b.id : '?', u: d.u, want: sxOf() * (b && b.where === 'rim' ? OrbitBots.RIM_SCALE ?? 0.5 : b ? b.scale : 1) }
          })
          return { bots, labels, drawn }
        })())`))
      })
    }
  }
  return out
}

// [frames where two parked bots' drawn reach overlaps, the worst overlap in px, parked pairs seen]
function parkedOverlap(frames: Frame[]) {
  let bad = 0
  let worst = 0
  let pairs = 0
  for (const f of frames) {
    const ps = f.bots.filter((b) => b.where === 'park')
    let m = 0
    for (let i = 0; i < ps.length; i++)
      for (let j = i + 1; j < ps.length; j++) {
        pairs++
        m = Math.max(m, ps[i].reach + ps[j].reach - Math.hypot(ps[i].x - ps[j].x, ps[i].y - ps[j].y))
      }
    if (m > 0.5) bad++
    worst = Math.max(worst, m)
  }
  return { bad, worst, pairs }
}

test('two bots parked by neighbouring planets keep their drawings (wings and halo) apart (two widths, 40 clocks each)', async () => {
  const r = parkedOverlap(await sweep())
  assert.ok(r.pairs >= 70, `only ${r.pairs} parked pairs looked at`)
  assert.equal(r.bad, 0, `parked bots overlap in ${r.bad} frames, by up to ${r.worst.toFixed(1)} px`)
})

test('bad control: parking that only keeps off the panel edge piles the two stations up', async () => {
  const r = parkedOverlap(await sweep(orbitWith(PARK_CLASH, '')))
  assert.ok(r.bad > 0 && r.worst > 5, `${r.bad} frames, ${r.worst}`)
})
const PARK_CLASH = '        if (clash > 0) return PARK_HARD + clash\n'

const outside = (f: Frame) => f.labels.filter((L) => L.l < 0 || L.r > f.w || L.t < 0 || L.b > f.h)
test('every bot label stays wholly inside the canvas (two widths, 40 clocks each)', async () => {
  const frames = await sweep()
  assert.ok(frames.reduce((n, f) => n + f.labels.length, 0) >= 150, 'too few labels looked at')
  const off = frames.flatMap((f) => outside(f).map((L) => `${f.w}: ${JSON.stringify(L)}`))
  assert.deepEqual(off, [])
})

test('bad control: a label centred on its bot with no clamp runs off the edge', async () => {
  const frames = await sweep(orbitWith(LABEL_CLAMP, 'const xAt = (dx) => cx + dx'))
  assert.ok(frames.some((f) => outside(f).length > 0))
})
const LABEL_CLAMP = 'const xAt = (dx) => clamp(cx + dx, pw / 2 + LABEL_EDGE, SW - pw / 2 - LABEL_EDGE)'

test('idle and paused bots on the rim are drawn at RIM_SCALE (three quarters of the old half size, concept 2); parked bots keep their size; only a rim bot running a subagent is labelled (two widths, 40 clocks each)', async () => {
  const frames = await sweep()
  let rim = 0
  for (const f of frames) {
    for (const b of f.bots.filter((b) => b.where === 'rim')) {
      assert.ok(b.state === 'idle' || b.state === 'paused', b.id)
      assert.equal(b.scale, 0.375, b.id)
      rim++
    }
    for (const d of f.drawn) assert.ok(Math.abs(d.u - d.want) < 1e-9, `${d.id} drawn at u ${d.u}, want ${d.want}`)
    const rimIds = new Set(f.bots.filter((b) => b.where === 'rim').map((b) => b.id))
    assert.deepEqual(f.labels.filter((L) => rimIds.has(L.id)).map((L) => L.id), ['bot:r2']) // its subagent is work in flight (subagents-panel test)
    assert.ok(f.bots.filter((b) => b.where === 'park').every((b) => b.scale > 1.3))
  }
  assert.ok(rim >= 600, `${rim}`)
})

test('bad control: rim bots drawn at full size fail the rim rule', async () => {
  const full = await sweep(orbitWith(RIM_SET, RIM_FULL))
  assert.ok(full.some((f) => f.bots.some((b) => b.where === 'rim' && b.scale !== 0.375)))
  assert.ok(full.some((f) => f.drawn.some((d) => Math.abs(d.u - d.want) > 1e-9)))
})
const RIM_SET = 'OrbitBots.RIM_SCALE, dt)'
const RIM_FULL = '1, dt)'
