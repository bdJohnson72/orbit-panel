// A force field around each planet (2026-12-11). Pure math, no DOM, no canvas, so test/field.test.ts can run it under node.
// orbit.js loads this as a classic script (window.OrbitField); node gets module.exports.
//
// Planets sit on their own orbits at their own periods, so now and then two or three line up and land on top of each other.
// Each planet owns a keep-out circle: its drawn radius. Two planets must stay at least
//     D = rA + rB + GAP * max(rA, rB)
// apart (centre to centre). When they would be closer, both are pushed apart along the line between their centres, half each.
// The push is a function of the pair's distance alone, with no state, so the same clock gives the same positions, a planet
// glides out as another closes in, and springs back to its orbit slot as the crowd passes:
//     g(d) = D + sm(d - D),   sm(u) = 0 for u <= -W, (u + W)^2 / (4W) for |u| < W, u for u >= W
// g is the separation a pair ends with. It is never below D, equals d from D + W on, and is smooth (C1) in between, so the
// push starts gently W before the circles touch. A cluster of three or more gets the sum of its pair pushes, then a few hard
// passes (max(d, D)) for what the sum left over. A lone planet has no pair and does not move.
//
// separate(bodies, opts) -> [{ dx, dy }, ...] one offset per body, in the same units as the input
//   bodies: [{ x, y, r, fixed }] centre and drawn radius, world units; fixed: it never moves (a bot's rim seat), the other body takes
//                              the whole push
//   core: true  the star in the middle: it never moves, and a body with it keeps its whole system (out: how far its agents reach) off
//               it, with no gap and little easing, so nothing moves that was clear of it
//   sys: how far a planet's system reaches (its agents, a bot's workers by it). Two bodies that both have one stay sysA + sysB apart as well,
//               with little easing, so a planet leaves its orbit's line only as another passes
//   opts:   { gap, soft, ky, passes, center }
//     gap     GAP above (0.6)
//     soft    W as a fraction of D (0.4)
//     ky      the sky is drawn taller than wide: a world y is ky times longer on screen than a world x. Distances are
//             measured on screen so a keep-out circle is a circle (1)
//     passes  hard passes after the smooth one (24)
//     center  {x, y} the sun; when two planets sit on the same spot they part along this line (0, 0)
;(function (root) {
  'use strict'

  const GAP = 0.6
  const SOFT = 0.4
  const CORE_SOFT = 0.1
  const SYS_SOFT = 0.12
  const PASSES = 24
  const EPS = 1e-9

  // the separation a pair ends with, given its distance d, its keep-out distance D and its soft width W
  function sepOf(d, D, W) {
    const u = d - D
    if (u >= W) return d
    if (u <= -W) return D
    return D + ((u + W) * (u + W)) / (4 * W)
  }

  function separate(bodies, opts) {
    const o = opts || {}
    const gap = o.gap == null ? GAP : o.gap
    const soft = o.soft == null ? SOFT : o.soft
    const ky = o.ky == null ? 1 : o.ky
    const passes = o.passes == null ? PASSES : o.passes
    const cx = o.center ? o.center.x : 0
    const cy = (o.center ? o.center.y : 0) * ky
    const n = bodies.length
    const px = bodies.map((b) => b.x)
    const py = bodies.map((b) => b.y * ky) // screen-proportional space
    const x0 = px.slice()
    const y0 = py.slice()
    if (n < 2) return bodies.map(() => ({ dx: 0, dy: 0 }))

    // the unit vector from body i to body j; when they coincide, along the sun's line (i is the inner one), else along x
    const dirOf = (i, j) => {
      let vx = px[j] - px[i]
      let vy = py[j] - py[i]
      let d = Math.hypot(vx, vy)
      if (d > EPS) return [vx / d, vy / d, d]
      vx = px[i] - cx
      vy = py[i] - cy
      d = Math.hypot(vx, vy)
      return d > EPS ? [vx / d, vy / d, 0] : [1, 0, 0]
    }
    const isCore = (i, j) => bodies[i].core || bodies[j].core
    const reach = (b) => (b.core || !b.out ? b.r : Math.max(b.r, b.out))
    const keep = (i, j) => (isCore(i, j) ? reach(bodies[i]) + reach(bodies[j]) : bodies[i].r + bodies[j].r + gap * Math.max(bodies[i].r, bodies[j].r))
    const systems = (i, j) => (bodies[i].sys && bodies[j].sys ? bodies[i].sys + bodies[j].sys : 0)
    // a fixed body (a rim seat) never moves: the other takes the whole push; two fixed ones are left as they are
    const shareOf = (i, j) => {
      const wi = bodies[i].fixed || bodies[i].core ? 0 : 1
      const wj = bodies[j].fixed || bodies[j].core ? 0 : 1
      return wi + wj ? [wi / (wi + wj), wj / (wi + wj)] : null
    }

    // pass 1: the smooth pair pushes, all from the positions the orbits gave
    const ax = new Array(n).fill(0)
    const ay = new Array(n).fill(0)
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const sh = shareOf(i, j)
        if (!sh) continue
        const D = keep(i, j)
        const [ux, uy, d] = dirOf(i, j)
        const S = systems(i, j)
        const push = Math.max(sepOf(d, D, (isCore(i, j) ? CORE_SOFT : soft) * D), S ? sepOf(d, S, SYS_SOFT * S) : 0) - d
        if (push <= 0) continue
        ax[i] -= ux * push * sh[0]
        ay[i] -= uy * push * sh[0]
        ax[j] += ux * push * sh[1]
        ay[j] += uy * push * sh[1]
      }
    }
    for (let i = 0; i < n; i++) {
      px[i] += ax[i]
      py[i] += ay[i]
    }

    // passes 2..: hard clearance for whatever a cluster's summed pushes left overlapping
    for (let k = 0; k < passes; k++) {
      let moved = false
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          const sh = shareOf(i, j)
          if (!sh) continue
          const D = Math.max(keep(i, j), systems(i, j))
          const [ux, uy, d] = dirOf(i, j)
          if (d >= D) continue
          const push = D - d
          px[i] -= ux * push * sh[0]
          py[i] -= uy * push * sh[0]
          px[j] += ux * push * sh[1]
          py[j] += uy * push * sh[1]
          moved = true
        }
      }
      if (!moved) break
    }
    return bodies.map((_, i) => ({ dx: px[i] - x0[i], dy: (py[i] - y0[i]) / ky }))
  }

  const api = { separate, sepOf, GAP, SOFT }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.OrbitField = api
})(typeof window !== 'undefined' ? window : globalThis)
