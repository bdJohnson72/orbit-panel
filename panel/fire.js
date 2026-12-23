// The burning star's picture (the look the owner picked, "Steady burn", 2026-12-22): noise on a ball for its surface, and flames round its edge. Pure: no
// DOM, no canvas and no clock, so test/fire.test.ts runs it under node. orbit.js loads this as a classic script (window.OrbitFire), paints
// the loop's key pictures once and copies them; node gets module.exports.
//
// The noise comes from fixed numbers, never Math.random, so the star looks the same after every refresh.
//
//   calm  nothing waits: white-hot, a faint surface, almost no flames
//   burn  something waits: a pale hot middle under the count, a churning orange surface, a darker edge, short flames
//   old   one has waited since before today: the same ball with longer flames
//
// It drifts (approved 2026-12-22): an 8 s loop in every state, so movement never means that something waits. Painting is far too slow for a live
// frame (30 ms), so LOOP.keys moments of the loop are painted ahead, a few ms at a time (film), and any moment is two of them blended (at).
// Half a second between keys differs from painting each frame by less than one frame differs from the next.
//
// paint(r, state, out, T) fills out (RGBA, side(r, state) px square) with a star of radius r device px, T seconds into
// the drift (0: the still star). Its colours run orange to yellow,
// never red: red is failing.
;(function (root) {
  'use strict'

  // reach: how far the picture goes, in star radii; tall: how long the flames grow; near: how fast the light at the edge falls off
  const STATES = {
    calm: { reach: 1.5, tall: 0.14, near: 5.5, nearA: 0.35, zoom: 2, base: 0.5, churn: 0.45, vein: 0.12, core: 0.2, flame: 0.6 },
    burn: { reach: 1.9, tall: 0.46, near: 5.5, nearA: 0.5, zoom: 2.7, base: 0.1, churn: 1.25, vein: 0.5, core: 0.36, flame: 0.24 },
    old: { reach: 2.5, tall: 0.95, near: 3.2, nearA: 0.5, zoom: 2.7, base: 0.1, churn: 1.25, vein: 0.5, core: 0.36, flame: 0.24 }
  }
  // s: how long the loop is; fade: its last seconds fade into the ones before its start, so it has no jump; fps: steps shown a second;
  // keys: pictures painted
  const LOOP = { s: 8, fade: 2, fps: 15, keys: 16 }
  // Under the count's digits (this box, half its sides in star radii, eased off over `off`) what is cooler than `warm` is drawn part of the
  // way up to it. The drift carries dark patches there, and without it two digits fell to 4.2 contrast (test/fire.test.ts).
  const COUNT = { x: 0.7, y: 0.32, off: 0.18, warm: 0.44, lift: 0.4 }
  // heat 0 to 1 -> colour
  const HOT = [[0, 150, 48, 6], [0.3, 214, 84, 10], [0.52, 247, 130, 28], [0.72, 255, 178, 62], [0.88, 255, 218, 122], [1, 255, 245, 208]]
  const CALM = [[0, 150, 166, 226], [0.35, 190, 202, 246], [0.6, 222, 230, 255], [0.8, 242, 246, 255], [1, 255, 255, 255]]
  const STEPS = 1023
  function ramp(stops) {
    const out = new Float32Array((STEPS + 1) * 3)
    let k = 1
    for (let i = 0; i <= STEPS; i++) {
      const t = i / STEPS
      while (t > stops[k][0]) k++
      const [a, b] = [stops[k - 1], stops[k]]
      for (let c = 0; c < 3; c++) out[i * 3 + c] = a[c + 1] + ((b[c + 1] - a[c + 1]) * (t - a[0])) / (b[0] - a[0])
    }
    return out
  }
  const RAMPS = { hot: ramp(HOT), calm: ramp(CALM) }
  const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v)
  const heat = (t) => Math.round(clamp(t) * STEPS) * 3

  // value noise on a lattice: a fixed hash of the 8 corners, blended
  const SEED = [374761393, 668265263, 2147483647 ^ 0x5bd1e995]
  function corner(h) {
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295
  }
  function noise(x, y, z) {
    const X = Math.floor(x)
    const Y = Math.floor(y)
    const Z = Math.floor(z)
    let u = x - X
    let v = y - Y
    let w = z - Z
    u = u * u * (3 - 2 * u)
    v = v * v * (3 - 2 * v)
    w = w * w * (3 - 2 * w)
    const x0 = Math.imul(X, SEED[0])
    const x1 = Math.imul(X + 1, SEED[0])
    const y0 = Math.imul(Y, SEED[1])
    const y1 = Math.imul(Y + 1, SEED[1])
    const z0 = Math.imul(Z, SEED[2])
    const z1 = Math.imul(Z + 1, SEED[2])
    const a = corner(x0 ^ y0 ^ z0)
    const b = corner(x0 ^ y1 ^ z0)
    const c = corner(x0 ^ y0 ^ z1)
    const d = corner(x0 ^ y1 ^ z1)
    const p = a + (corner(x1 ^ y0 ^ z0) - a) * u
    const q = b + (corner(x1 ^ y1 ^ z0) - b) * u
    const r = c + (corner(x1 ^ y0 ^ z1) - c) * u
    const s = d + (corner(x1 ^ y1 ^ z1) - d) * u
    const near = p + (q - p) * v
    return near + (r + (s - r) * v - near) * w
  }
  /** Three (or four) octaves of it, 0 to 1. */
  const three = (x, y, z) => (0.5 * noise(x, y, z) + 0.25 * noise(x * 2.05, y * 2.05, z * 2.05) + 0.125 * noise(x * 4.2025, y * 4.2025, z * 4.2025)) / 0.875
  const four = (x, y, z) => (0.875 * three(x, y, z) + 0.0625 * noise(x * 8.615125, y * 8.615125, z * 8.615125)) / 0.9375

  /** Half the picture's side, and its side, in device px, for a star of radius r device px. */
  const half = (r, state) => Math.ceil(r * STATES[state].reach)
  const side = (r, state) => 2 * half(r, state)

  /** Rows from to to - 1 of the picture, into out from its row 0. */
  function rows(r, state, out, T, from, to) {
    const o = STATES[state]
    const colours = state === 'calm' ? RAMPS.calm : RAMPS.hot
    const mid = half(r, state)
    const n = 2 * mid
    for (let j = from, k = 0; j < to; j++) {
      const y = (j + 0.5 - mid) / r
      for (let i = 0; i < n; i++, k += 4) {
        const x = (i + 0.5 - mid) / r
        const d = Math.hypot(x, y)
        if (d >= o.reach) continue
        const ball = clamp((1 - d) * r + 0.5) // how much of this px the ball covers: its edge is smooth
        let at = 0
        if (ball > 0) {
          const z = Math.sqrt(Math.max(0, 1 - d * d))
          const [qx, qy, qz] = [x * o.zoom, y * o.zoom, z * o.zoom]
          const wx = three(qx + 7, qy, qz + T * 0.05)
          const wy = three(qx, qy + 19, qz)
          const churn = four(qx + wx * 2.4, qy + wy * 2.4, qz + 3 + T * 0.16)
          const vein = 1 - Math.abs(2 * three(qx * 1.5 + wy * 2, qy * 1.5 + wx * 2, qz + 11 + T * 0.12) - 1)
          const hot = o.base + 0.32 * z + (churn - 0.5) * o.churn + (vein - 0.75) * o.vein + o.core * Math.exp(-(d * d) / 0.26)
          const lift = hot < COUNT.warm ? COUNT.lift * clamp(1 - Math.max(Math.abs(x) - COUNT.x, Math.abs(y) - COUNT.y) / COUNT.off) : 0
          at = heat(hot + (COUNT.warm - hot) * lift)
          if (ball === 1) {
            out[k] = colours[at]
            out[k + 1] = colours[at + 1]
            out[k + 2] = colours[at + 2]
            out[k + 3] = 255
            continue
          }
        }
        // a flame: its length by the angle, licked and torn further out; and the light close to the edge
        const e = Math.max(0, d - 1)
        const ux = x / d
        const uy = y / d
        const swirl = three(ux * 2.2 + 3, uy * 2.2, e * 1.5)
        const len = Math.max(0.05, o.tall * Math.pow(three(ux * 2.6 + swirl, uy * 2.6 + 5, 1.7 + T * 0.07) * 1.75, 2.1))
        let flame = 0
        if (e < len) flame = Math.pow(1 - e / len, 1.25) * Math.min(1, 0.35 + three(ux * 6.5 + swirl * 1.6, uy * 6.5 + swirl * 1.6, e * 2.4 + 9 - T * 0.34) * 1.1)
        const a = Math.max(flame, Math.exp(-e * o.near) * o.nearA) * clamp((o.reach - d) / 0.3)
        const to = heat(o.flame + 0.5 * flame)
        for (let c = 0; c < 3; c++) out[k + c] = colours[at + c] * ball + colours[to + c] * (1 - ball)
        out[k + 3] = (ball + (1 - ball) * a) * 255
      }
    }
    return out
  }
  const paint = (r, state, out, T = 0) => rows(r, state, out, T, 0, side(r, state))

  /** The loop's key pictures, painted a slice at a time. work(out, spent) paints rows of the next one into out until spent() says the time is
   * up; true: out holds a whole picture, number done - 1. */
  function film(r, state) {
    const n = side(r, state)
    const lead = new Uint8ClampedArray(n * 4) // a row of the seconds before the start
    let row = 0
    const f = { side: n, done: 0, work }
    function work(out, spent) {
      const k = f.done
      const at = k * LOOP.s / LOOP.keys
      const fade = Math.max(0, (at - (LOOP.s - LOOP.fade)) / LOOP.fade)
      while (row < n) {
        const line = out.subarray(row * n * 4, (row + 1) * n * 4)
        rows(r, state, line, at, row, row + 1)
        if (fade) mix(line, rows(r, state, lead, at - LOOP.s, row, row + 1), fade)
        row++
        if (row < n && spent()) return false
      }
      row = 0
      f.done++
      return true
    }
    return f
  }
  /** b over a by w, with each px's cover taken in, so a clear px lends no colour. */
  function mix(a, b, w) {
    for (let k = 0; k < a.length; k += 4) {
      const p = a[k + 3] * (1 - w)
      const q = b[k + 3] * w
      if (!(p + q)) continue
      for (let c = 0; c < 3; c++) a[k + c] = (a[k + c] * p + b[k + c] * q) / (p + q)
      a[k + 3] = p + q
    }
  }
  /** The loop t seconds in, on its step: key a, and key b over it by w. */
  function at(t) {
    const step = Math.floor((((t % LOOP.s) + LOOP.s) % LOOP.s) * LOOP.fps + 1e-6) % (LOOP.s * LOOP.fps)
    const x = (step * LOOP.keys) / (LOOP.s * LOOP.fps)
    const a = Math.floor(x)
    return { step, a, b: (a + 1) % LOOP.keys, w: x - a }
  }

  const api = { STATES, LOOP, half, side, paint, film, at }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.OrbitFire = api
})(typeof window !== 'undefined' ? window : globalThis)
