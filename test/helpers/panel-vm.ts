// Runs the real panel scripts (panel/*.js, as index.html loads them) under node, against a stand-in DOM and a recording canvas.
// Nothing here draws pixels: the main canvas's 2D context records every call and property write with its numbers, so a test can
// compare where things were drawn. The clock (performance.now, Date.now) is held, so two runs of the same snapshot record the same.
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const PANEL = fileURLToPath(new URL('../../panel/', import.meta.url))
const SCRIPTS = ['skies.js', 'system.js', 'orbits.js', 'field.js', 'layout.js', 'look.js', 'tilt.js', 'pick.js', 'scenery.js', 'bots.js', 'patch.js', 'rail.js', 'score.js', 'decide.js', 'star.js', 'fire.js', 'away.js', 'orbit.js']

import { skyNeeds } from '../../src/needs.ts'

/** The snapshot with its needs list: its own when it has one, else the worker's answer for its raw states. */
export const withNeeds = (s: any): any => (s && typeof s === 'object' && !Array.isArray(s.needs) ? { ...s, needs: skyNeeds(s) } : s)

export type Call = [string, ...unknown[]]
export type Panel = {
  ctx: vm.Context
  log: Call[]
  run: (code: string) => any
  frame: (t: number) => void
  snap: (s: unknown) => Promise<void>
  posted: Array<[string, unknown]>
  /** The custom properties written on <html> (panel/skies.js). */
  vars: Record<string, string>
  /** Orca's theme changes while the panel is open: the class on <html>, then the theme event. */
  setTheme: (t: 'light' | 'dark') => void
  /** Fires a window event (keydown) at the panel's own listeners. */
  key: (key: string, extra?: Record<string, unknown>) => void
  /** A pointer click as the page dispatches it: pointerdown at the window, then click through the window's capture listeners (any may
   * stop it) and on to the target's own listeners. clientX/clientY place it for the sky's hit test. */
  click: (target: any, at?: { x: number; y: number }) => Promise<void>
  /** Every element the panel created or looked up, for finding a button by its dataset. */
  all: () => any[]
  /** Runs the setTimeout callbacks the panel queued (none run on their own), the way a hidden page still runs timers. */
  timers: () => number
  /** Moves the held clock on by ms and runs, in order, only the setTimeout callbacks that fall due by then (clearTimeout works). */
  advance: (ms: number) => Promise<void>
  /** Fires a window event (pagehide, visibilitychange) at the panel's own listeners. */
  emit: (name: string, extra?: Record<string, unknown>) => void
}

const round = (v: unknown): unknown => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v)

function recorder(log: Call[] | null, canvas: any) {
  const grad = () => ({ addColorStop() {} })
  const state: Record<string, unknown> = { globalAlpha: 1, font: '10px sans-serif' }
  const target: Record<string, unknown> = {
    canvas,
    createRadialGradient: (...a: number[]) => (log?.push(['createRadialGradient', ...a.map(round)]), grad()),
    createLinearGradient: (...a: number[]) => (log?.push(['createLinearGradient', ...a.map(round)]), grad()),
    measureText: (s: string) => {
      const px = Number(/(\d+(?:\.\d+)?)px/.exec(String(state.font))?.[1] ?? 10)
      return { width: String(s).length * px * 0.55 }
    },
    getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(Math.max(0, w * h * 4)) }),
    createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: (img: { data: Uint8ClampedArray }) => void (canvas.pixels = img.data.slice()), // a sprite made pixel by pixel (the star), for a test to read
    createPattern: () => ({}),
    isPointInPath: () => false
  }
  return new Proxy(target, {
    get(t, k: string) {
      if (k in t) return t[k]
      if (k in state) return state[k]
      return (...args: unknown[]) => {
        log?.push([k, ...args.map((a) => (a && typeof a === 'object' && 'getContext' in (a as object) ? ['img', round((a as any).cw), round((a as any).ch)] : round(a)))])
      }
    },
    set(_t, k: string, v) {
      state[k] = v
      log?.push(['=' + k, round(v)])
      return true
    }
  })
}

function element(id: string, w: number, h: number, log: Call[] | null, doc: { active: any } = { active: null }): any {
  const attrs: Record<string, string> = {}
  const listeners: Record<string, Array<(e: unknown) => void>> = {}
  const el: any = {
    id,
    hidden: false,
    style: {},
    dataset: {},
    textContent: '',
    innerHTML: '',
    value: '',
    checked: false,
    disabled: false,
    width: 0,
    height: 0,
    offsetWidth: 200,
    offsetHeight: 120,
    children: [] as unknown[],
    classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
    setAttribute: (k: string, v: unknown) => void (attrs[k] = String(v)),
    getAttribute: (k: string) => attrs[k] ?? null,
    replaceChildren(...c: unknown[]) {
      el.children = [...c]
    },
    appendChild(c: unknown) {
      el.children.push(c)
      return c
    },
    focus() {
      if (doc.active === el) return
      const was = doc.active
      doc.active = el
      was?.fire('blur', { target: was })
      el.fire('focus', { target: el })
    },
    querySelector: () => element('q', 0, 0, null),
    querySelectorAll: () => [],
    contains(o: unknown): boolean {
      return o === el || el.children.some((c: any) => c && typeof c.contains === 'function' && c.contains(o))
    },
    addEventListener(n: string, f: (e: unknown) => void) {
      ;(listeners[n] ??= []).push(f)
    },
    fire(n: string, e: unknown) {
      for (const f of listeners[n] ?? []) f(e)
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: w, height: h, right: w, bottom: h }),
    previousElementSibling: null
  }
  let ctx: unknown = null
  el.getContext = () => (ctx ??= recorder(log, el))
  return el
}

/** Loads the panel at w x h CSS px with motion full (or reduced), held at clock `now` (ms). `scripts` overrides file text (a mutation).
 * system: the OS asks for reduced motion (prefers-reduced-motion; default: reduced); motion: the stored override orbit.motion.get answers
 * (default: reduced or full). */
// hidden: the page never runs a ResizeObserver callback (as a hidden window does), so the harness does not call resize() for it.
// answer: what the worker answers a request the harness does not (orbit.seen, for the away card); undefined falls through to { ok: true }.
export async function loadPanel(opts: { theme?: 'light' | 'dark'; w?: number; h?: number; reduced?: boolean; system?: boolean; motion?: 'auto' | 'reduced' | 'full'; now?: number; hidden?: boolean; mutate?: (name: string, src: string) => string; answer?: (name: string, data: unknown) => unknown } = {}): Promise<Panel> {
  const W = opts.w ?? 360
  const H = opts.h ?? 640
  const log: Call[] = []
  const posted: Array<[string, unknown]> = []
  const doc: { active: any } = { active: null } // the element with the focus
  const els = new Map<string, any>()
  const byId = (id: string) => {
    if (!els.has(id)) els.set(id, element(id, id === 'sky' || id === 'app' ? W : 200, id === 'sky' || id === 'app' ? H : 40, id === 'sky' ? log : null, doc))
    return els.get(id)
  }
  let clockMs = opts.now ?? 1_000_000
  type Timer = { id: number; f: () => void; at: number }
  const pending: Timer[] = []
  let timerId = 0
  const handlers: Record<string, (m: unknown) => void> = {}
  const winListeners: Record<string, Array<(e: unknown) => void>> = {}
  const made: any[] = []
  let snapshot: unknown = null
  const sandbox: any = {
    console,
    Math,
    JSON,
    Map,
    Set,
    Array,
    Float32Array,
    Uint8ClampedArray,
    Number,
    String,
    Object,
    Promise,
    Proxy,
    Infinity,
    NaN,
    document: {
      getElementById: byId,
      createElement: (tag: string) => {
        const e = element(tag, 0, 0, null, doc)
        e.tagName = tag.toUpperCase()
        made.push(e)
        return e
      },
      get activeElement() {
        return doc.active
      },
      hidden: false
    },
    performance: { now: () => clockMs },
    Date: class extends Date {
      static now() {
        return clockMs
      }
    },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
    setInterval: () => 0,
    setTimeout: (f: () => void, ms = 0) => {
      pending.push({ id: ++timerId, f, at: clockMs + (Number(ms) || 0) })
      return timerId
    },
    clearTimeout(id: number) {
      const i = pending.findIndex((t) => t.id === id)
      if (i >= 0) pending.splice(i, 1)
    },
    matchMedia: () => ({ matches: opts.system ?? !!opts.reduced, addEventListener() {} }),
    ResizeObserver: class {
      observe() {}
    },
    addEventListener(n: string, f: (e: unknown) => void) {
      ;(winListeners[n] ??= []).push(f)
    },
    devicePixelRatio: 1,
    location: { reload() {} },
    orca: {
      plugin: {
        on: (n: string, f: (m: unknown) => void) => (handlers[n] = f),
        request: async (n: string, d: unknown) => {
          posted.push([n, d])
          if (n === 'orbit.snapshot') return snapshot
          if (n === 'orbit.motion.get') return { motion: opts.motion ?? (opts.reduced ? 'reduced' : 'full') }
          const a = opts.answer?.(n, d)
          if (a !== undefined) return a
          return { ok: true }
        }
      }
    }
  }
  // <html>: Orca marks its theme on it as a class, and panel/skies.js writes the sky's custom properties on it
  const vars: Record<string, string> = {}
  let theme = opts.theme ?? 'dark'
  sandbox.document.documentElement = { classList: { contains: (c: string) => c === theme }, dataset: {}, style: { setProperty: (k: string, v: string) => (vars[k] = v), colorScheme: '' } }
  sandbox.orca.on = (n: string, f: (m: unknown) => void) => ((handlers['orca:' + n] = f), { dispose() {} })
  sandbox.window = sandbox
  sandbox.globalThis = sandbox
  const ctx = vm.createContext(sandbox)
  for (const name of SCRIPTS) {
    const p = PANEL + name
    if (!existsSync(p)) continue
    let src = readFileSync(p, 'utf8')
    if (opts.mutate) src = opts.mutate(name, src)
    vm.runInContext(src, ctx, { filename: name })
  }
  const run = (code: string) => vm.runInContext(code, ctx)
  const settle = async () => {
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r))
  }
  await settle()
  if (!opts.hidden) run('resize()')
  return {
    ctx,
    log,
    vars,
    setTheme(t: 'light' | 'dark') {
      theme = t
      handlers['orca:theme']?.({ colorScheme: t })
    },
    posted,
    run,
    key(key: string, extra: Record<string, unknown> = {}) {
      for (const f of winListeners.keydown ?? []) f({ key, target: null, preventDefault() {}, ...extra })
    },
    async click(target: any, at = { x: 0, y: 0 }) {
      const base = { target, clientX: at.x, clientY: at.y, button: 0 }
      for (const f of winListeners.pointerdown ?? []) f({ ...base, preventDefault() {}, stopPropagation() {} })
      let stopped = false
      const ev = { ...base, preventDefault() {}, stopPropagation() { stopped = true }, stopImmediatePropagation() { stopped = true } }
      for (const f of winListeners.click ?? []) if (!stopped) f(ev)
      if (!stopped) target.fire('click', ev)
      await settle()
    },
    all: () => [...els.values(), ...made],
    timers() {
      const list = pending.splice(0)
      for (const t of list) t.f()
      return list.length
    },
    async advance(ms: number) {
      const until = clockMs + ms
      for (;;) {
        const due = pending.filter((t) => t.at <= until).sort((a, b) => a.at - b.at || a.id - b.id)[0]
        if (!due) break
        pending.splice(pending.indexOf(due), 1)
        clockMs = Math.max(clockMs, due.at)
        due.f()
        await settle()
      }
      clockMs = until
      await settle()
    },
    emit(name: string, extra: Record<string, unknown> = {}) {
      for (const f of winListeners[name] ?? []) f({ type: name, target: null, preventDefault() {}, ...extra })
    },
    frame(t: number) {
      // one full frame at virtual clock t (seconds), with the camera already at rest
      clockMs = (opts.now ?? 1_000_000) + t * 1000
      run(`S.clock = ${t}; S.t = ${t}; S.lastDraw = 0; S.last = 0; S.raf = 0; frame(${clockMs})`)
    },
    async snap(s0: unknown) {
      // a hand-written fixture sky carries raw states only: it gets the needs the worker would post (src/needs.ts skyNeeds), unless it
      // brings its own list (the tests that prove the panel reads snapshot.needs and nothing else)
      const s = withNeeds(s0)
      snapshot = s
      handlers['orbit.snapshot']?.(s)
      await settle()
    }
  }
}
