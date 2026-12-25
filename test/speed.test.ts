// What keeps Orbit from holding Orca up (2026-12-25). Each test names what went wrong before it: builds queued without end, a panel that
// waited for every workspace before it drew anything, bd run again on a store nobody touched, and blurs as large as the whole panel.
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

import { beadsAdapter } from '../src/sources.ts'
import activate, { deactivate } from '../src/worker.ts'
import { NOW, realSky } from './helpers/layout-sky.ts'
import { loadPanel } from './helpers/panel-vm.ts'

after(() => deactivate())
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

test('builds never pile up: with a slow Orca and a stream of events, one runs, one waits, and each is posted once', async () => {
  const handlers = new Map<string, (i: unknown) => Promise<any>>()
  const events = new Map<string, (p: unknown) => unknown>()
  let started = 0
  let posts = 0
  const asked: string[] = []
  const orca: any = {
    log() {},
    storage: { get: async () => null, set: async () => {}, delete: async () => {}, keys: async () => [] },
    host: {
      call: async (m: string, p: any) => {
        if (m === 'project.list') return { projects: [{ id: 'p', name: 'Lantern', path: '/x/p', hidden: false }] }
        if (m === 'workspace.list') {
          started++
          await sleep(1500) // slower than the 400 ms between two scheduled builds
          return { workspaces: ['a', 'b'].map((id) => ({ id, name: id, path: '/x/p/' + id, projectId: 'p', branch: id })) }
        }
        if (m === 'agents.list') return (asked.push(p.workspaceId), { agents: [] })
        return {}
      }
    },
    events: { on: (n: string, f: (p: unknown) => unknown) => void events.set(n, f) },
    panels: { handle: (n: string, f: any) => void handlers.set(n, f), post: (n: string) => void (n === 'orbit.snapshot' && posts++) }
  }
  activate(orca, { botBins: ['none'], botExec: async () => ({ code: 'ENOENT', stdout: '' }), findTranscript: async () => null, projectRoots: [], todoAdapters: [], claudeAccounts: async () => [] })
  await handlers.get('orbit.snapshot')!({ full: true })
  await sleep(1800) // the build activate() asks for itself is over
  started = posts = asked.length = 0
  for (let i = 0; i < 30; i++) {
    events.get('agent.status.changed')!({ workspaceListId: 'a' })
    await sleep(100)
  }
  // a full read asked for while one waits is that one, made full: both workspaces are read again
  asked.length = 0
  const t = Date.now()
  await handlers.get('orbit.snapshot')!({ full: true })
  assert.ok(Date.now() - t < 3400, `the panel waited ${Date.now() - t} ms: more than the running build and its own`)
  assert.ok(asked.includes('b'), 'the full read was lost')
  await sleep(100)
  const at = started
  assert.ok(at <= 5, `${at} builds for 3 s of events, at 1.5 s each`) // it was one for each 400 ms: 8
  assert.ok(posts <= at, `${posts} posts of ${at} builds`)
  deactivate()
})

test('the panel first asks for what the worker has already, then for everything', async () => {
  const p = await loadPanel()
  await sleep(20)
  const asks = p.posted.filter(([n]) => n === 'orbit.snapshot').map(([, d]) => d)
  assert.deepEqual(JSON.parse(JSON.stringify(asks.slice(0, 2))), [{ full: false }, { full: true }])
})

test('bd: an embedded store nobody wrote is not listed again; a write, 60 s, or a store that lives elsewhere is', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'orbit-bd-'))
  try {
    const db = join(dir, '.beads', 'embeddeddolt', 'app')
    mkdirSync(db, { recursive: true })
    writeFileSync(join(db, 'journal'), 'one')
    let runs = 0
    const ad = beadsAdapter({ bin: '/fake/bd', env: {}, exec: async () => {
      runs++
      appendFileSync(join(db, 'journal'), 'r') // bd writes its store on a read too
      return { code: 0, stdout: JSON.stringify([{ id: 'app-1', title: 'Step ' + runs, status: 'in_progress', assignee: 'finch' }]) }
    } })
    const read = async (now: number) => (await ad.read({ sessionId: 's', path: dir, names: ['finch'] }, now))?.items[0].text
    assert.equal(await read(0), 'Step 1')
    assert.equal(await read(10_000), 'Step 1')
    assert.deepEqual(await Promise.all([read(20_000), read(20_000)]), ['Step 1', 'Step 1'])
    assert.equal(runs, 1)
    appendFileSync(join(db, 'journal'), 'a person closed a bead')
    assert.equal(await read(30_000), 'Step 2')
    assert.equal(await read(80_000), 'Step 2')
    assert.equal(await read(90_000), 'Step 3', 'after 60 s it runs whatever the files say')
    writeFileSync(join(dir, '.beads', 'redirect'), '../elsewhere')
    await read(100_000)
    assert.equal(await read(110_000), 'Step 5', 'a redirected store is listed every time')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('every blurred shape of the backdrop is clipped to its own surroundings, in the sidebar and in a wide panel', () => {
  const S = createRequire(import.meta.url)('../panel/scenery.js')
  const rng = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (const [W, H] of [[1470, 2140], [3520, 2320]]) for (const [name, paint] of [['deepSky', (x: any) => S.deepSky(x, W / 2, H / 2, rng)], ['daySky', (x: any) => S.daySky(x, W / 2, H / 2, rng, true)]] as const) {
    let st = { filter: 'none', clip: W * H, m: [2, 0, 0, 2, 0, 0] }
    const stack: Array<typeof st> = []
    let box = 0
    let area = 0
    let shapes = 0
    let width = 1
    const mark = () => st.filter !== 'none' && ((area += st.clip), shapes++)
    const mul = (n: number[]) => {
      const [a, b, c, d, e, f] = st.m
      st.m = [a * n[0] + c * n[1], b * n[0] + d * n[1], a * n[2] + c * n[3], b * n[2] + d * n[3], a * n[4] + c * n[5] + e, b * n[4] + d * n[5] + f]
    }
    const own: Record<string, any> = {
      save: () => stack.push({ ...st }), restore: () => (st = stack.pop()!), fill: mark, stroke: mark, fillRect: mark,
      rect: (_x: number, _y: number, w: number, h: number) => (box = w * h), clip: () => (st.clip = box),
      getTransform: () => Object.fromEntries('abcdef'.split('').map((k, i) => [k, st.m[i]])), setTransform: (...m: number[]) => (st.m = m),
      translate: (x: number, y: number) => mul([1, 0, 0, 1, x, y]), scale: (x: number, y: number) => mul([x, 0, 0, y, 0, 0]),
      rotate: (t: number) => mul([Math.cos(t), Math.sin(t), -Math.sin(t), Math.cos(t), 0, 0]), createRadialGradient: () => ({ addColorStop() {} })
    }
    paint(new Proxy({}, { get: (_t, k: string) => (k === 'filter' ? st.filter : k === 'lineWidth' ? width : (own[k] ?? (() => {}))), set: (_t, k: string, v) => (k === 'filter' ? (st.filter = v) : k === 'lineWidth' && (width = v), true) }))
    assert.ok(shapes > 80, `${name} drew ${shapes} blurred shapes`)
    // whole-panel layers, one a shape, were 100%
    assert.ok(area / shapes < 0.2 * W * H, `${name} at ${W} x ${H}: a blur covers ${Math.round((100 * area) / shapes / (W * H))}% of the panel on average`)
  }
  assert.doesNotMatch(readFileSync(new URL('../panel/orbit.js', import.meta.url), 'utf8'), /\.filter = 'blur/, 'orbit.js blurs through OrbitScenery only')
})

// ------------------------------------------------------------ dragging the panel's edge: Orca sets a new width on every animation frame
const sizeTo = (w: number, h = 900) => `$('sky').getBoundingClientRect = $('app').getBoundingClientRect = () => ({ left: 0, top: 0, width: ${w}, height: ${h}, right: ${w}, bottom: ${h} }); __observed.forEach((f) => f())`
// the panel, with what its ResizeObservers run at hand, and a count of its backdrops and drawings
const dragged = async (w: number) => {
  const p = await loadPanel({ w, h: 900, now: NOW, mutate: (n, s) => (n === 'orbit.js' ? `globalThis.__observed = []; ResizeObserver = class { constructor(f) { __observed.push(f) } observe() {} }\n` + s + `\nglobalThis.__n = { back: 0, draw: 0 }; { const b = buildBackdrop, r = render; buildBackdrop = () => (__n.back++, b()); render = (t) => (__n.draw++, r(t)) }` : s) })
  await p.snap(realSky('default'))
  p.frame(40)
  p.run('__n.back = __n.draw = 0')
  return p
}
// what one frame at a held clock draws, sprites by their size
const picture = (p: Awaited<ReturnType<typeof loadPanel>>) => {
  p.log.length = 0
  p.frame(40)
  return JSON.stringify(p.log, (k, v) => (v && v.getContext ? `canvas ${v.width}x${v.height}` : v))
}

test('a new size is drawn before it is shown: in the observer, not in a later animation frame', async () => {
  const p = await dragged(575)
  for (let i = 1; i <= 5; i++) {
    p.run(sizeTo(575 + i * 4)) // the harness runs no animation frame of its own
    assert.equal(p.run('__n.draw'), i, `size ${i}: the canvas was cleared and left empty`)
  }
  p.run('__observed.forEach((f) => f())')
  assert.equal(p.run('__n.draw'), 5, 'the same size again draws nothing')
})

test('a drag of the edge paints the backdrop once, at rest, and ends in the picture a panel opened at that size draws', async () => {
  const p = await dragged(575)
  for (let i = 1; i <= 20; i++) {
    p.run(sizeTo(575 + i * 9))
    await p.advance(16)
  }
  await p.advance(300)
  assert.equal(p.run('__n.back'), 0, 'no backdrop while the size changes, nor when the hand rests a moment')
  await p.advance(700)
  assert.equal(p.run('__n.back'), 1)
  assert.deepEqual(JSON.parse(p.run('JSON.stringify([back.w, back.h, back.bg.cw, back.bg.ch])')), [755, 900, 915, 1060])
  assert.equal(picture(p), picture(await dragged(755)))
})

test('a sky changed during a drag is painted at once, and the drag owes no other', async () => {
  const p = await dragged(575)
  p.run(sizeTo(600))
  p.run('setScenery(false)')
  assert.equal(p.run('__n.back'), 1)
  await p.advance(700)
  assert.equal(p.run('__n.back'), 1)
  p.run(`devicePixelRatio = 2; ${sizeTo(640)}`)
  assert.equal(p.run('__n.back'), 2, 'another pixel ratio is not stretched')
})
