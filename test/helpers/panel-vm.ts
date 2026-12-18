// Runs the real panel scripts (panel/*.js, as index.html loads them) under node, against a stand-in DOM and a recording canvas.
// Nothing here draws pixels: the main canvas's 2D context records every call and property write with its numbers, so a test can
// compare where things were drawn. The clock (performance.now, Date.now) is held, so two runs of the same snapshot record the same.
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const PANEL = fileURLToPath(new URL('../../panel/', import.meta.url))
const SCRIPTS = ['system.js', 'field.js', 'look.js', 'tilt.js', 'pick.js', 'scenery.js', 'bots.js', 'rail.js', 'orbit.js']

export type Call = [string, ...unknown[]]
export type Panel = {
  ctx: vm.Context
  log: Call[]
  run: (code: string) => any
  frame: (t: number) => void
  snap: (s: unknown) => Promise<void>
  posted: Array<[string, unknown]>
  /** Runs the setTimeout callbacks the panel queued (none run on their own), the way a hidden page still runs timers. */
  timers: () => number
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

function element(id: string, w: number, h: number, log: Call[] | null): any {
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
    setAttribute() {},
    getAttribute: () => null,
    appendChild(c: unknown) {
      el.children.push(c)
      return c
    },
    focus() {},
    querySelector: () => element('q', 0, 0, null),
    querySelectorAll: () => [],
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

/** Loads the panel at w x h CSS px with motion full (or reduced), held at clock `now` (ms). `scripts` overrides file text (a mutation). */
// hidden: the page never runs a ResizeObserver callback (as a hidden window does), so the harness does not call resize() for it.
export async function loadPanel(opts: { w?: number; h?: number; reduced?: boolean; now?: number; hidden?: boolean; mutate?: (name: string, src: string) => string } = {}): Promise<Panel> {
  const W = opts.w ?? 360
  const H = opts.h ?? 640
  const log: Call[] = []
  const posted: Array<[string, unknown]> = []
  const els = new Map<string, any>()
  const byId = (id: string) => {
    if (!els.has(id)) els.set(id, element(id, id === 'sky' || id === 'app' ? W : 200, id === 'sky' || id === 'app' ? H : 40, id === 'sky' ? log : null))
    return els.get(id)
  }
  let clockMs = opts.now ?? 1_000_000
  const pending: Array<() => void> = []
  const handlers: Record<string, (m: unknown) => void> = {}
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
      createElement: (tag: string) => element(tag, 0, 0, null),
      get activeElement() {
        return null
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
    setTimeout: (f: () => void) => (pending.push(f), pending.length),
    clearTimeout() {},
    matchMedia: () => ({ matches: !!opts.reduced, addEventListener() {} }),
    ResizeObserver: class {
      observe() {}
    },
    addEventListener() {},
    devicePixelRatio: 1,
    location: { reload() {} },
    orca: {
      plugin: {
        on: (n: string, f: (m: unknown) => void) => (handlers[n] = f),
        request: async (n: string, d: unknown) => {
          posted.push([n, d])
          if (n === 'orbit.snapshot') return snapshot
          if (n === 'orbit.motion.get') return { motion: opts.reduced ? 'reduced' : 'full' }
          return { ok: true }
        }
      }
    }
  }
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
    posted,
    run,
    timers() {
      const list = pending.splice(0)
      for (const f of list) f()
      return list.length
    },
    frame(t: number) {
      // one full frame at virtual clock t (seconds), with the camera already at rest
      clockMs = (opts.now ?? 1_000_000) + t * 1000
      run(`S.clock = ${t}; S.t = ${t}; S.lastDraw = 0; S.last = 0; S.raf = 0; frame(${clockMs})`)
    },
    async snap(s: unknown) {
      snapshot = s
      handlers['orbit.snapshot']?.(s)
      await settle()
    }
  }
}
