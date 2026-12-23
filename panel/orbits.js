// The planets' orbits round the star (picked 2026-12-22, docs/DESIGN.md): a few faint ones with every planet on one of them, the most used
// projects inside. Pure: no DOM, no canvas, no clock, so test/orbits.test.ts runs it under node. orbit.js loads this as a classic script
// (window.OrbitOrbits); node gets module.exports.
//
// plan({ order, of, wide, inner }) -> { rings: [{ rx, ry, T }], at: Map id -> { ring, u } }
//   order  the day's order of the projects, most used first (src/orbits.ts), hidden ones too: a hidden one leaves its place empty
//   of     how many of them the day began with. They alone say how many orbits there are and how full; the ones after them came during the
//          day and go on the outer orbit, each in its widest gap, so nobody else moves
//   wide   up to 3 orbits; else (the sidebar) 2
//   inner  how far out the inner orbit must be, for a sun with agents of its own round it (0)
//   rx, ry an orbit's half width and half height, as parts of the ring the bots' seats turn on; T: seconds a lap, the same for all, so no planet ever passes one of another orbit
//   u      where along its orbit a planet starts, 0 to 1 from the top, by distance and not by angle: all planets of one orbit share its T, so
//          they stay evenly spread on it at any time
// angleAt(aspect, u) -> the angle (radians, unwrapped) of the point a share u of the way round an ellipse aspect times as tall as wide.
;(function (root) {
  'use strict'

  const TAU = Math.PI * 2
  // By how many orbits there are. In the sidebar the outer one is narrow and tall, so its names clear the bots at the sides.
  const SHAPES = {
    wide: [[[0.5, 0.48]], [[0.38, 0.36], [0.74, 0.72]], [[0.31, 0.31], [0.545, 0.545], [0.78, 0.78]]],
    side: [[[0.46, 0.42]], [[0.42, 0.46], [0.72, 0.78]]]
  }
  const EXTRA = { wide: [0.78, 0.78], side: [0.74, 0.8] } // the second orbit of a day that began with one
  const LAP = 252 // s, every orbit's: planets that never pass each other never bunch up
  const FIRST = 0.12 // where the first planet of all starts
  const ONE = 3 // up to this many share a single orbit

  // How many of n planets go on each orbit, and how many even places it has. A place on one orbit is always beside a gap on the next: the
  // two inner orbits of three have as many each, half a step apart, and the outer one twice as many, a step of its own halfway between those.
  // Of a wide sky's two orbits, or the sidebar's, the outer has twice the places of the inner.
  function split(n, wide) {
    if (n <= ONE) return n ? [{ n, places: n, from: 0 }] : []
    if (!wide || n <= 7) {
      const a = wide ? ONE : Math.max(2, Math.ceil(n / 3))
      const b = n - a
      return b === a ? [{ n: a, places: a, from: 0 }, { n: b, places: a, from: 0.5 / a }] : [{ n: a, places: a, from: 0 }, { n: b, places: 2 * a, from: 0.25 / a }]
    }
    const a = Math.max(ONE, Math.ceil(n / 4))
    return [{ n: a, places: a, from: 0 }, { n: a, places: a, from: 0.5 / a }, { n: n - 2 * a, places: 2 * a, from: 0.25 / a }]
  }

  // The middle of the widest gap between the places taken on an orbit.
  function widestGap(us, start) {
    if (!us.length) return start
    const s = [...us].sort((a, b) => a - b)
    let best = [0, -1]
    s.forEach((u, i) => {
      const gap = i + 1 < s.length ? s[i + 1] - u : s[0] + 1 - u
      if (gap > best[1] + 1e-9) best = [u, gap]
    })
    return (best[0] + best[1] / 2) % 1
  }

  function plan(o) {
    const kind = o.wide ? 'wide' : 'side'
    const of = Math.min(o.of || 0, o.order.length)
    const sizes = split(of, o.wide)
    const shape = sizes.length ? SHAPES[kind][sizes.length - 1].map((k) => [...k]) : []
    const extra = o.order.slice(of)
    if (extra.length && sizes.length < 2) {
      shape.push(EXTRA[kind])
      sizes.push({ n: 0, places: 1, from: 0.5 / Math.max(1, of) })
    }
    // the inner orbit moves out for a sun's agents, and the ones between it and the outer one spread again
    const last = shape.length - 1
    if (o.inner && last >= 0 && o.inner > shape[0][0]) {
      const from = [o.inner, Math.max(shape[0][1], o.inner)]
      const to = shape[last]
      for (let i = 0; i <= last; i++) shape[i] = [0, 1].map((a) => (last ? from[a] + ((to[a] - from[a]) * i) / last : from[a]))
    }
    const rings = shape.map(([rx, ry]) => ({ rx, ry, T: LAP }))
    const at = new Map()
    let i = 0
    sizes.forEach((s, ring) => {
      for (let k = 0; k < s.n; k++) at.set(o.order[i++], { ring, u: (FIRST + s.from + Math.floor((k * s.places) / s.n) / s.places) % 1 })
    })
    for (const id of extra) at.set(id, { ring: last, u: widestGap([...at.values()].filter((a) => a.ring === last).map((a) => a.u), (FIRST + sizes[last].from) % 1) })
    return { rings, at }
  }

  const N = 720
  const tables = new Map()
  // The share of the way round at each of N even angles from the top.
  function table(aspect) {
    const key = aspect.toFixed(3)
    let t = tables.get(key)
    if (t) return t
    if (tables.size > 40) tables.clear()
    t = new Float64Array(N + 1)
    for (let i = 1; i <= N; i++) {
      const a = ((i - 0.5) / N) * TAU
      t[i] = t[i - 1] + Math.hypot(Math.cos(a), aspect * Math.sin(a)) // the step's length at its middle; a is from the top, where x moves
    }
    for (let i = 1; i <= N; i++) t[i] /= t[N]
    tables.set(key, t)
    return t
  }
  function angleAt(aspect, u) {
    const t = table(aspect)
    const turns = Math.floor(u)
    const f = u - turns
    let lo = 0
    let hi = N
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (t[mid] <= f) lo = mid
      else hi = mid
    }
    return -Math.PI / 2 + TAU * (turns + (lo + (f - t[lo]) / (t[hi] - t[lo])) / N)
  }

  const api = { plan, angleAt }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.OrbitOrbits = api
})(typeof window !== 'undefined' ? window : globalThis)
