// Orca bots in the sky (the `bots` setting): where they sit and how one is drawn. No DOM of its own: the panel hands drawBot a
// canvas maker for its sprites, so test/bots-plan.test.ts runs both parts under node against a recording stand-in for a canvas.
// orbit.js loads this as a classic script (window.OrbitBots); node gets module.exports.
//
// A station is a bot with several chats, a satellite one with a single chat. They share one ring outside the planets' orbits, apart from
// the planets, and are lilac and steel, so they never read as an agent (cyan) or as needing you (amber).
//
// Look (2026-12-12): drawn like the planets, lit from the middle of the sky with a soft shadow side. Each body turns to keep the
// same face to the middle as it goes round (so its solar wings lie along its orbit and it never sticks out past the panel's edge).
//   station:   a habitat wheel (a shaded tube with joins and lit windows) on four spokes round a hub, a truss across it with two
//              solar wings of blue-violet cells, and a docking arm toward the middle with a small ship docked on it.
//   satellite: a small box with two solar wings on booms, a dish on its outer side, a whip antenna and a beacon light.
//   at work:   (2026-12-22; seatOf, seatDraw) an open ring, its opening toward the middle of the sky with a diamond in it for each worker,
//              and its name; the same diamonds sit by the planet each works on (crewSpots). The wheel turns, the windows breathe, the beacon blinks.
//   needs-you: calm (Orbit 1.3): a steady amber ring with a small amber dot on it, the same at every moment, so it never pulls the eye
//              the way the old red throb did. On a bot that also works, it lies outside the open ring. The ring, the star and the
//              drawer say it waits, concept 2, 2026-12-20.
//   idle:      still and dimmed, windows and beacon lit.   paused: grey and dimmer, no lights.
//   Reduced motion: nothing turns, breathes or blinks. Nothing ever moves a bot off its seat.
// The fixed parts are drawn once into sprites (by kind, state and size); a frame copies three or four sprites and a few lights.
;(function (root) {
  'use strict'

  const Skies = typeof module !== 'undefined' && module.exports ? require('./skies.js') : root.OrbitSkies
  const SK = () => Skies.now.bot // the drawn sky's bot colours; a change of sky clears the sprites (clearCache)

  const TAU = Math.PI * 2
  const SATELLITE_SIZE = 2.8 // world units: the satellite's body half-width; its wings reach about 3x that
  const STATION_MIN_R = 5.5 // a station's wheel radius in world units, from a 2-chat bot ...
  const STATION_MAX_R = 7.4 // ... to a very busy one (ring 159 + 7.4 leaves 1.6 units of the 168 half-width)
  const OUTSIDE = 7 // the ring sits this far outside the sky's reach (world units)
  const T0 = 300 // orbit period in seconds, slower than the planets (225-280)
  const TV = 60
  const SPIN_S = 60 // a working station's wheel: one turn a minute
  const LIT = [1, 0, 1, 1, 0, 0, 1, 0] // which modules' windows are lit, round the wheel

  const COUNT_FONT = '"Space Grotesk","Avenir Next","Helvetica Neue",system-ui,sans-serif' // as orbit.js SANS
  const GREY = [152, 164, 189]
  const BUSY_MIN_PX = 16 // a busy bot's ring radius floor in px: a satellite is only a few px across, too small to see from a distance
  // A bot's look: need when snapshot.needs names it (the caller passes that in as need; this file never decides who needs the person), else
  // its working, paused or idle state.
  const lookOf = (state, need) => (need ? 'need' : state === 'working' || state === 'paused' ? state : 'idle')
  const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t))
  const rgba = (c, a) => 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + (a == null ? 1 : Math.max(0, Math.min(1, a))) + ')'

  // The colours of one body, by state. Paused is the same drawing in grey steel, darker, with every light off.
  function palette(state) {
    const p = state === 'paused'
    const k = p ? 0.62 : 1
    const dim = (c) => c.map((v) => Math.round(v * k))
    const tone = (c) => dim(p ? mix(c, GREY, 0.85) : c)
    return {
      hullHi: tone(SK().hullHi),
      hull: tone(SK().hull),
      hullLo: tone(SK().hullLo),
      seam: tone(SK().seam),
      cellLo: tone(SK().cellLo),
      cell: tone(SK().cell),
      cellHi: tone(SK().cellHi),
      frame: tone(SK().frame),
      lights: !p
    }
  }

  // Wheel radius (stations) or body size (satellites) in world units. A station grows with its chats on a capped curve.
  function sizeOf(b) {
    if (b.kind !== 'station') return SATELLITE_SIZE
    const n = Math.max(2, Number(b.chats) || 2)
    return STATION_MIN_R + (STATION_MAX_R - STATION_MIN_R) * (1 - Math.exp(-(n - 2) / 30))
  }
  // How far a body reaches from its centre, in units of its size: the hover ring and hit test use this.
  const REACH_OF = { station: 1.05, satellite: 1.6 }

  // bots: the snapshot's bot list (already sorted by the worker); reach: the sky's radius inside their ring. Returns the one ring and one slot per bot.
  // The bots are spread evenly round the ring in list order, so a bot keeps its place while others come and go only by its rank.
  function planBots(bots, reach, hash) {
    const list = Array.isArray(bots) ? bots : []
    if (list.length === 0) return { ring: null, items: [] }
    const r = reach + OUTSIDE
    const h = typeof hash === 'function' ? hash : () => 0
    const items = list.map((b, slot) => {
      const kind = b.kind === 'station' ? 'station' : 'satellite'
      const size = sizeOf({ kind, chats: b.chats })
      return { id: b.id, kind, size, hit: size * REACH_OF[kind], orbitR: r, slot, n: list.length, T: T0 + (h(String(b.id)) % TV) }
    })
    return { ring: { r }, items }
  }

  // ------------------------------------------------------------ sprites (drawn once per kind, state and size)

  const cache = new Map()
  function sprite(make, key, w, h, dpr, fn) {
    let s = cache.get(key)
    if (s) return s
    if (cache.size > 48) cache.clear()
    const c = make(Math.max(1, Math.ceil(w * dpr)), Math.max(1, Math.ceil(h * dpr)))
    const x = c.getContext('2d')
    x.scale(dpr, dpr)
    x.translate(w / 2, h / 2)
    fn(x)
    s = { c, w, h }
    cache.set(key, s)
    return s
  }
  // Light from +x (the middle of the sky once turned): a highlight on the near side, a soft shadow on the far side, laid over what
  // is already drawn and nothing else (source-atop), like the planets' shade.
  function shade(x, r, strength) {
    x.globalCompositeOperation = 'source-atop'
    const lg = x.createLinearGradient(r, 0, -r, 0)
    lg.addColorStop(0, 'rgba(255,255,255,0.16)')
    lg.addColorStop(0.38, 'rgba(255,255,255,0)')
    lg.addColorStop(0.55, 'rgba(6,8,24,0.16)')
    lg.addColorStop(0.8, 'rgba(6,8,24,' + strength * SK().shadow.mid + ')')
    lg.addColorStop(1, 'rgba(6,8,24,' + strength * SK().shadow.far + ')')
    x.fillStyle = lg
    x.fillRect(-r * 1.2, -r * 3.2, r * 2.4, r * 6.4)
    x.globalCompositeOperation = 'source-over'
  }
  function rect(x, x0, y0, w, h) {
    x.beginPath()
    x.rect(x0, y0, w, h)
  }
  // One solar wing of cells from y0 to y1 (along the wing), w wide, centred on x = 0.
  function wing(x, P, y0, y1, w, cellsAlong) {
    const lo = Math.min(y0, y1)
    const len = Math.abs(y1 - y0)
    const g = x.createLinearGradient(-w / 2, lo, w / 2, lo + len)
    g.addColorStop(0, rgba(P.cellHi, 1))
    g.addColorStop(0.35, rgba(P.cell, 1))
    g.addColorStop(1, rgba(P.cellLo, 1))
    x.fillStyle = g
    rect(x, -w / 2, lo, w, len)
    x.fill()
    // the cell grid: one line down the middle, and a line between cells
    x.strokeStyle = rgba(P.cellLo, 0.9)
    x.lineWidth = Math.max(0.4, w * 0.05)
    x.beginPath()
    x.moveTo(0, lo)
    x.lineTo(0, lo + len)
    for (let i = 1; i < cellsAlong; i++) {
      const y = lo + (len * i) / cellsAlong
      x.moveTo(-w / 2, y)
      x.lineTo(w / 2, y)
    }
    x.stroke()
    x.strokeStyle = rgba(P.frame, 0.85)
    x.lineWidth = Math.max(0.5, w * 0.06)
    rect(x, -w / 2, lo, w, len)
    x.stroke()
  }
  function metal(x, P, x0, y0, x1, y1) {
    const g = x.createLinearGradient(x0, y0, x1, y1)
    g.addColorStop(0, rgba(P.hullHi, 1))
    g.addColorStop(0.5, rgba(P.hull, 1))
    g.addColorStop(1, rgba(P.hullLo, 1))
    return g
  }

  // Station, back layer: the truss across the wheel and the two solar wings at its ends. R = wheel radius in px.
  function stationBack(x, P, R, big) {
    const tw = Math.max(1, R * 0.11)
    x.fillStyle = metal(x, P, -tw, 0, tw, 0)
    rect(x, -tw / 2, -R * 2.75, tw, R * 5.5)
    x.fill()
    const pairs = big ? 3 : 2
    for (const sgn of [-1, 1]) {
      // each wing: two blankets side by side on the truss, from just outside the wheel to the end
      for (const dx of [-0.36, 0.36]) {
        x.save()
        x.translate(dx * R, 0)
        wing(x, P, sgn * R * 1.22, sgn * R * 2.7, R * 0.6, pairs * 2)
        x.restore()
      }
      // the joint where a wing meets the truss
      x.fillStyle = rgba(P.hull, 1)
      rect(x, -R * 0.12, sgn * R * 1.2 - R * 0.05, R * 0.24, R * 0.1)
      x.fill()
    }
    shade(x, R * 2.8, 0.8)
  }
  // Station, the wheel: a tube with its cross-section shaded, joins between modules, dark window sockets, four spokes. It turns.
  function stationWheel(x, P, R, modules) {
    const ro = R
    const ri = R * 0.7
    const g = x.createRadialGradient(0, 0, ri, 0, 0, ro)
    g.addColorStop(0, rgba(P.hullLo, 1))
    g.addColorStop(0.45, rgba(P.hullHi, 1))
    g.addColorStop(0.7, rgba(P.hull, 1))
    g.addColorStop(1, rgba(P.hullLo, 1))
    x.fillStyle = g
    x.beginPath()
    x.arc(0, 0, ro, 0, TAU)
    x.arc(0, 0, ri, 0, TAU, true)
    x.fill()
    // spokes
    const sw = Math.max(0.8, R * 0.075)
    for (let i = 0; i < 4; i++) {
      x.save()
      x.rotate((i * TAU) / 4 + TAU / 8)
      x.fillStyle = metal(x, P, 0, -sw, 0, sw)
      rect(x, R * 0.28, -sw / 2, ri - R * 0.28 + 0.5, sw)
      x.fill()
      x.restore()
    }
    // joins between the modules, and a dark socket in the middle of each module where its window light goes
    x.strokeStyle = rgba(P.seam, 0.95)
    x.lineWidth = Math.max(0.5, R * 0.035)
    x.beginPath()
    for (let i = 0; i < modules; i++) {
      const a = (i * TAU) / modules
      x.moveTo(Math.cos(a) * ri, Math.sin(a) * ri)
      x.lineTo(Math.cos(a) * ro, Math.sin(a) * ro)
    }
    x.stroke()
    x.fillStyle = rgba(P.seam, 1)
    const wr = R * 0.055
    for (let i = 0; i < modules; i++) {
      const a = ((i + 0.5) * TAU) / modules
      x.beginPath()
      x.arc(Math.cos(a) * (ri + ro) * 0.5, Math.sin(a) * (ri + ro) * 0.5, Math.max(0.6, wr), 0, TAU)
      x.fill()
    }
    // a thin bright rim on the outer edge
    x.strokeStyle = rgba(P.hullHi, 0.35)
    x.lineWidth = Math.max(0.4, R * 0.02)
    x.beginPath()
    x.arc(0, 0, ro - x.lineWidth, 0, TAU)
    x.stroke()
  }
  // The wheel's light, on the tube only: a highlight on the near side, the shadow on the far side.
  function wheelShade(x, R) {
    x.beginPath()
    x.arc(0, 0, R, 0, TAU)
    x.arc(0, 0, R * 0.7, 0, TAU, true)
    x.clip()
    const lg = x.createLinearGradient(R, 0, -R, 0)
    lg.addColorStop(0, 'rgba(255,255,255,0.14)')
    lg.addColorStop(0.4, 'rgba(255,255,255,0)')
    lg.addColorStop(0.5, 'rgba(6,8,24,0.12)')
    lg.addColorStop(0.75, 'rgba(6,8,24,' + SK().shadow.wheel[0] + ')')
    lg.addColorStop(1, 'rgba(6,8,24,' + SK().shadow.wheel[1] + ')')
    x.fillStyle = lg
    x.fillRect(-R, -R, 2 * R, 2 * R)
  }
  // Station, front layer: the hub, and the docking arm toward the middle of the sky (+x) with a small ship docked at its end.
  function stationFront(x, P, R) {
    const aw = R * 0.13
    x.fillStyle = metal(x, P, 0, -aw, 0, aw)
    rect(x, 0, -aw / 2, R * 1.32, aw)
    x.fill()
    // the docking port and the ship: a capsule across the arm's end
    x.fillStyle = rgba(P.hull, 1)
    x.beginPath()
    x.arc(R * 1.36, 0, R * 0.11, 0, TAU)
    x.fill()
    x.fillStyle = metal(x, P, R * 1.47, -R * 0.2, R * 1.47, R * 0.2)
    x.beginPath()
    x.moveTo(R * 1.44, -R * 0.2)
    x.lineTo(R * 1.62, -R * 0.13)
    x.lineTo(R * 1.62, R * 0.13)
    x.lineTo(R * 1.44, R * 0.2)
    x.closePath()
    x.fill()
    x.fillStyle = rgba(P.hullLo, 1)
    rect(x, R * 1.62, -R * 0.13, R * 0.05, R * 0.26)
    x.fill()
    // the hub: a lit dome with a ring of ports
    const hr = R * 0.3
    const hg = x.createRadialGradient(hr * 0.35, -hr * 0.2, hr * 0.1, 0, 0, hr)
    hg.addColorStop(0, rgba(P.hullHi, 1))
    hg.addColorStop(0.6, rgba(P.hull, 1))
    hg.addColorStop(1, rgba(P.hullLo, 1))
    x.fillStyle = hg
    x.beginPath()
    x.arc(0, 0, hr, 0, TAU)
    x.fill()
    x.strokeStyle = rgba(P.seam, 0.9)
    x.lineWidth = Math.max(0.5, R * 0.03)
    x.beginPath()
    x.arc(0, 0, hr * 0.62, 0, TAU)
    x.stroke()
    shade(x, R * 1.8, 0.75)
  }
  // Satellite, drawn whole: wings along y on booms, a box body, a dish on the outer side (-x), a whip antenna. S = body half-size in px.
  function satellite(x, P, S) {
    x.strokeStyle = rgba(P.hull, 1)
    x.lineWidth = Math.max(0.6, S * 0.14)
    x.beginPath()
    x.moveTo(0, -S * 3.3)
    x.lineTo(0, S * 3.3)
    x.stroke()
    for (const sgn of [-1, 1]) wing(x, P, sgn * S * 1.25, sgn * S * 3.4, S * 1.15, 4)
    // the dish on its arm, facing out
    x.strokeStyle = rgba(P.hull, 1)
    x.lineWidth = Math.max(0.5, S * 0.12)
    x.beginPath()
    x.moveTo(-S * 0.7, 0)
    x.lineTo(-S * 1.25, 0)
    x.stroke()
    const dg = x.createLinearGradient(-S * 1.9, 0, -S * 1.2, 0)
    dg.addColorStop(0, rgba(P.hullLo, 1))
    dg.addColorStop(1, rgba(P.hullHi, 1))
    x.fillStyle = dg
    x.beginPath()
    x.ellipse(-S * 1.4, 0, S * 0.42, S * 1.0, 0, Math.PI / 2, (Math.PI * 3) / 2)
    x.closePath()
    x.fill()
    x.strokeStyle = rgba(P.hullHi, 0.8)
    x.lineWidth = Math.max(0.4, S * 0.08)
    x.beginPath()
    x.moveTo(-S * 1.4, 0)
    x.lineTo(-S * 1.95, 0)
    x.stroke()
    // the body: a box with a foil band and a lid
    x.fillStyle = metal(x, P, S * 0.7, -S * 0.7, -S * 0.7, S * 0.7)
    rect(x, -S * 0.7, -S * 0.85, S * 1.4, S * 1.7)
    x.fill()
    x.fillStyle = rgba(P.hullLo, 0.85)
    rect(x, -S * 0.7, -S * 0.15, S * 1.4, S * 0.3)
    x.fill()
    x.strokeStyle = rgba(P.hullHi, 0.6)
    x.lineWidth = Math.max(0.4, S * 0.08)
    rect(x, -S * 0.7, -S * 0.85, S * 1.4, S * 1.7)
    x.stroke()
    // a whip antenna off the lit corner
    x.strokeStyle = rgba(P.hullHi, 0.9)
    x.lineWidth = Math.max(0.4, S * 0.07)
    x.beginPath()
    x.moveTo(S * 0.55, -S * 0.8)
    x.lineTo(S * 1.5, -S * 1.9)
    x.stroke()
    shade(x, S * 3.4, 0.78)
  }
  // A light: a soft round glow with a bright core, drawn once and copied with 'lighter'.
  function light(make, dpr, r) {
    return sprite(make, 'light|' + r + '|' + dpr, r * 2, r * 2, dpr, (x) => {
      const g = x.createRadialGradient(0, 0, 0, 0, 0, r)
      g.addColorStop(0, 'rgba(255,252,255,1)')
      g.addColorStop(0.18, 'rgba(236,226,255,0.9)')
      g.addColorStop(0.45, rgba(SK().light[0], SK().light[0][3]))
      g.addColorStop(1, rgba(SK().light[1], SK().light[1][3]))
      x.fillStyle = g
      x.fillRect(-r, -r, 2 * r, 2 * r)
    })
  }

  // ------------------------------------------------------------ one body, one frame

  // One station's layers onto c (the panel's context, or a sprite's): truss and wings, the wheel turned by spin, the wheel's shade,
  // hub and dock, then the lights. lit(i) gives window i's strength (null: every light off); hubA the hub's and the port's.
  function paintStation(c, P, R, big, modules, spin, lit, hubA, make, dpr, key) {
    const back = sprite(make, 'sb|' + key, R * 5.8, R * 5.8, dpr, (x) => stationBack(x, P, R, big))
    const wheel = sprite(make, 'sw|' + key + '|' + modules, R * 2.1, R * 2.1, dpr, (x) => stationWheel(x, P, R, modules))
    const ws = sprite(make, 'ws|' + key, R * 2.1, R * 2.1, dpr, (x) => wheelShade(x, R)) // turned with the light, not the wheel
    const front = sprite(make, 'sf|' + key, R * 4, R * 4, dpr, (x) => stationFront(x, P, R))
    c.drawImage(back.c, -back.w / 2, -back.h / 2, back.w, back.h)
    c.save()
    c.rotate(spin)
    c.drawImage(wheel.c, -wheel.w / 2, -wheel.h / 2, wheel.w, wheel.h)
    c.restore()
    c.drawImage(ws.c, -ws.w / 2, -ws.h / 2, ws.w, ws.h)
    c.drawImage(front.c, -front.w / 2, -front.h / 2, front.w, front.h)
    if (!lit) return
    const a0 = c.globalAlpha
    c.globalCompositeOperation = Skies.now.ink ? 'source-over' : 'lighter'
    const lr = Math.max(2, Math.round(R * 0.12))
    const L = light(make, dpr, lr)
    const rm = R * 0.85
    for (let i = 0; i < modules; i++) {
      if (!LIT[i % LIT.length]) continue // a few windows lit, not all: the tube shows between them
      const wa = ((i + 0.5) * TAU) / modules + spin
      c.globalAlpha = a0 * lit(i)
      c.drawImage(L.c, Math.cos(wa) * rm - lr, Math.sin(wa) * rm - lr, lr * 2, lr * 2)
    }
    c.globalAlpha = a0 * hubA
    const hl = Math.max(2, Math.round(R * 0.18))
    const H = light(make, dpr, hl)
    c.drawImage(H.c, -hl, -hl, hl * 2, hl * 2)
    c.drawImage(L.c, R * 1.36 - lr, -lr, lr * 2, lr * 2) // the lit docking port
    c.globalCompositeOperation = 'source-over'
    c.globalAlpha = a0
  }
  // The satellite and its beacon (on: 0..1, 0 = off).
  function paintSatellite(c, P, S, on, make, dpr, key) {
    const body = sprite(make, 'sat|' + key, S * 7.2, S * 7.2, dpr, (x) => satellite(x, P, S))
    c.drawImage(body.c, -body.w / 2, -body.h / 2, body.w, body.h)
    if (!on) return
    const a0 = c.globalAlpha
    c.globalCompositeOperation = Skies.now.ink ? 'source-over' : 'lighter'
    c.globalAlpha = a0 * on
    const lr = Math.max(2, Math.round(S * 0.42))
    const L = light(make, dpr, lr)
    c.drawImage(L.c, S * 0.45 - lr, S * 0.6 - lr, lr * 2, lr * 2)
    c.globalCompositeOperation = 'source-over'
    c.globalAlpha = a0
  }

  // ------------------------------------------------------------ one body, one frame

  // The needs-you mark: one steady amber ring and a small dot on it, up and to the right. Nothing in it depends on the clock.
  // at: the dot's angle, when it is not that.
  function waitRing(g, r0, col, a, at) {
    const dot = Math.max(3, r0 * 0.16)
    const [dx, dy] = at == null ? [r0 * 0.72, -r0 * 0.72] : [Math.cos(at) * r0, Math.sin(at) * r0]
    g.lineWidth = SK().wait.w
    g.strokeStyle = rgba(col, SK().wait.a * a)
    g.beginPath()
    g.arc(0, 0, r0, 0, TAU)
    g.stroke()
    g.fillStyle = rgba(col, 0.95 * a)
    g.beginPath()
    g.arc(dx, dy, dot, 0, TAU)
    g.fill()
  }

  // The working mark: a ring open toward ang (the middle of the sky), half its opening either side. Still.
  function openRing(g, r, half, ang, a) {
    g.lineCap = 'round'
    g.lineWidth = SK().ring.w
    g.strokeStyle = rgba(SK().working, SK().ring.a * a)
    g.beginPath()
    g.arc(0, 0, r, ang + half, ang - half + TAU)
    g.stroke()
    g.lineCap = 'butt'
  }
  const SIDE = TAU * 0.28 // where the amber dot sits on a bot that also works: to the side of the opening, clear of its diamonds and the panel's edge

  // o.seat (seatOf): what it wears, an open ring with its workers' diamonds while it works. Returns seatDraw's result, for the caller to keep.
  // o: { x, y } screen position; u: px per world unit; kind; state; chats; alpha 0..1 (dimming while a planet is zoomed);
  // pulse 0..1 (the breath); t: seconds (the wheel's turn and the beacon; fixed under reduced motion); light: the angle from the body
  // to the middle of the sky (where the planets' light comes from); still: reduced motion; make(w, h): a new canvas; dpr.
  // A body that does not move this frame (idle, paused, or anything under reduced motion) is one sprite, lights and all, drawn
  // once: a frame copies it. Only a working body under full motion is put together each frame.
  function drawBot(g, o) {
    const make = o.make
    const dpr = o.dpr || 1
    const look = lookOf(o.seat.busy && o.state === 'idle' ? 'working' : o.state, o.need) // one whose workers run is lit as at work
    const P = palette(look)
    const alpha = o.alpha == null ? 1 : o.alpha
    const a = alpha * (look === 'paused' ? SK().paused : look === 'idle' ? SK().idle : 1)
    const need = look === 'need'
    const working = o.state === 'working' // also while an item of its own waits: its wheel keeps turning
    const still = !!o.still
    const moving = working && !still // a bot that only waits is still: its body is one sprite, its mark one steady ring
    const t = o.t || 0
    const pulse = o.pulse == null ? 0.6 : o.pulse
    const size = sizeOf(o) * o.u // px: wheel radius or body half-size
    const ang = o.light || 0
    const station = o.kind === 'station'
    const big = (Number(o.chats) || 0) >= 20
    const modules = big ? 16 : 12
    const seat = seatDraw(o.kind, size, o.seat, need, o.x, o.y, ang)
    const key = o.kind + '|' + look + '|' + Math.round(size * 2) / 2 + '|' + dpr + '|' + (big ? 'b' : 's')
    g.save()
    g.globalAlpha = a
    g.translate(o.x, o.y)

    if (o.seat.busy) openRing(g, seat.r, seat.half, ang, alpha)
    if (need) seat.both ? waitRing(g, seat.both, SK().need, alpha, ang + SIDE) : waitRing(g, seat.r, SK().need, a)
    g.rotate(ang)

    if (station) {
      const R = size
      if (moving) {
        const spin = (TAU * t) / SPIN_S
        const lit = (i) => 0.55 + 0.45 * (0.5 + 0.5 * Math.sin((TAU * t) / 3 + i * 1.7)) * (0.7 + 0.3 * pulse) // each window breathes out of step
        paintStation(g, P, R, big, modules, spin, lit, 0.75 + 0.25 * pulse, make, dpr, key)
      } else {
        const lit = P.lights ? () => (working ? 0.9 : 0.85) : null
        const whole = sprite(make, 'st|' + key, R * 5.8, R * 5.8, dpr, (x) => paintStation(x, P, R, big, modules, 0, lit, 0.8, make, dpr, key))
        g.drawImage(whole.c, -whole.w / 2, -whole.h / 2, whole.w, whole.h)
      }
    } else {
      const S = size
      if (moving) {
        // the beacon blinks while working: a short flash every 1.6 s
        paintSatellite(g, P, S, P.lights ? ((t % 1.6) / 1.6 < 0.22 ? 1 : 0.18) : 0, make, dpr, key)
      } else {
        const whole = sprite(make, 'sa|' + key, S * 7.2, S * 7.2, dpr, (x) => paintSatellite(x, P, S, P.lights ? 0.8 : 0, make, dpr, key))
        g.drawImage(whole.c, -whole.w / 2, -whole.h / 2, whole.w, whole.h)
      }
    }
    g.restore()
    for (const m of seat.marks) drawMark(g, m.x, m.y, m, alpha)
    return seat
  }


  // ------------------------------------------------------------ where a bot sits (design concept 2, "Everyone on the rim", 2026-12-20)
  // Every bot has a seat on the rim and stays in it, whatever it does (2026-12-22): what it wears there says what it is doing (seatOf). Until
  // then a working bot parked beside its planet and a bound one docked at home; docs/DESIGN.md has why that went.
  const RIM_SCALE = 0.375 // a bot's drawn scale in its seat: 15 seats fit the rim at 800 px
  const RIM_T = T0 // one orbit period for every rim seat, so the seats stay evenly spaced as they turn
  // How far a body's drawing reaches from its centre (world units): a station's solar wings end 2.75 wheel radii out along its truss, a
  // satellite's 3.4 body sizes. The label placer keeps names and labels clear of that, not just of the hub.
  function spanOf(kind, size) {
    return size * (kind === 'station' ? 2.75 : 3.4)
  }
  // How far a bot's solid drawing reaches from its centre in px (size: its scaled size in world units; u: px per world unit): its wings, or
  // the ring a working bot (with its line) or one that needs you (with its dot) wears, whichever is wider. This is the disc the layout pass keeps other things off.
  function solidReachOf(kind, size, u, look) {
    const wings = spanOf(kind, size) * u
    const r0 = Math.max(BUSY_MIN_PX, size * u * (kind === 'station' ? 1.25 : 2.1))
    return Math.max(wings, look === 'need' ? r0 + Math.max(3, r0 * 0.16) : look === 'working' ? r0 + 1.3 : 0)
  }
  // How far the ring a rim bot wears reaches from its seat in px, for the largest bot there is: the panel keeps this much room round the rim
  // (orbit.js refit), whoever sits there now, so the sky does not change size when a bot starts to wait.
  // The amber ring of a bot that also works lies outside its open one.
  function rimReachOf(u) {
    const r0 = Math.max(BUSY_MIN_PX, STATION_MAX_R * RIM_SCALE * u * 1.25, SATELLITE_SIZE * RIM_SCALE * u * 2.1)
    return Math.max(r0 + Math.max(3, r0 * 0.16), r0 + BOTH_OUT + 1.1) + 1
  }
  // The same drawing as a few discs in px, closer than one disc round the wing tips: the hub (the wheel and its docking arm, or the box,
  // dish and whip; or the ring, whichever is wider) and a chain of discs along each solar wing. light: the angle from the bot to the
  // middle of the sky (drawBot turns the bot by it, so the wings lie across that line). Each wing's discs cover its whole blanket.
  function solidPartsOf(kind, size, u, look, x, y, light) {
    const s = size * u
    const station = kind === 'station'
    const r0 = Math.max(BUSY_MIN_PX, s * (station ? 1.25 : 2.1))
    const ring = look === 'need' ? r0 + Math.max(3, r0 * 0.16) : look === 'working' ? r0 + 1.3 : 0
    const out = [{ c: [x, y, Math.max(ring, s * (station ? 1.7 : 2.45))] }]
    const ax = -Math.sin(light)
    const ay = Math.cos(light)
    for (const sgn of [-1, 1]) for (const d of station ? [1.6, 2.4] : [1.7, 2.35, 3.0]) out.push({ c: [x + ax * sgn * d * s, y + ay * sgn * d * s, s * (station ? 0.8 : 0.75)] })
    return out
  }

  // ------------------------------------------------------------ a working bot in its seat (docs/DESIGN.md, 2026-12-22)
  // Working is an open ring, open toward the middle, and the bot's name (orbit.js). Each of its workers is a diamond in that opening, and one
  // beside the planet it works on: agents are round, workers are not. By state (mark kinds):
  //   working  solid, in the working colour.     stuck   hollow, amber.
  //   need     solid amber in a steady ring: it waits on you.     failed  red with a cross, a quarter larger.
  //   count    over MARKS_MAX at one place: one larger diamond with how many, and one each of stuck, need and failed when there is any.
  const MARKS_MAX = 4
  const MARK_GAP = 2.5 // px between two marks, and between a mark and the ring's ends
  const OPEN = 0.5 // half the ring's opening (radians) with no worker out
  const OPEN_MAX = 1.45 // ... and at most: more than half the ring always stands, so it reads as one; marks that need more sit further in
  const BOTH_OUT = 7 // px: how far outside its open ring a bot that also waits wears the amber one
  const ended = (w) => w.state === 'done' || w.state === 'finished'
  // Every worker of a bot, once: those by a drawn planet, those whose project the sky does not draw, and any the worker only knows by name.
  function crewOf(bot) {
    const list = (k) => (bot && Array.isArray(bot[k]) ? bot[k] : [])
    const out = [...list('astronauts'), ...list('offSky')]
    const ids = new Set(out.map((w) => w.id))
    return [...out, ...list('subs').filter((w) => w.kind === 'worker' && !ids.has(w.id))]
  }
  // What still goes round a bot as a moon: its own subagents. A worker is a diamond.
  const moonsIn = (bot) => (bot && Array.isArray(bot.subs) ? bot.subs : []).filter((x) => x.kind !== 'worker')
  // The marks for a list of kinds (null: no mark, a worker that finished well).
  function marksFor(kinds) {
    const all = kinds.filter(Boolean)
    if (all.length <= MARKS_MAX) return all.map((kind) => ({ kind }))
    return [{ kind: 'count', n: all.length }, ...['stuck', 'need', 'failed'].filter((k) => all.includes(k)).map((kind) => ({ kind }))]
  }
  // What a bot in its seat wears. kindOf(worker) is its mark's kind or null (orbit.js markOf). One whose workers or subagents still run is
  // at work, though its own chat is quiet.
  function seatOf(bot, kindOf) {
    const crew = crewOf(bot)
    const live = crew.filter((w) => !ended(w)).length + moonsIn(bot).filter((x) => x.state === 'working').length
    const works = !!bot && bot.state === 'working'
    return { busy: works || live > 0, marks: marksFor(crew.map(kindOf)) }
  }
  // A mark at size s (half a plain diamond's height, px): with its own s and r, the disc that holds all of it.
  function sized(m, s) {
    if (m.kind === 'count') {
      const k = s * (m.n > 9 ? 2.5 : 2)
      return { ...m, s: k, r: k }
    }
    if (m.kind === 'failed') return { ...m, s: s * 1.25, r: s * 1.25 }
    return { ...m, s, r: m.kind === 'need' ? s + 3.6 : m.kind === 'stuck' ? s + 1.3 : s }
  }
  // The marks side by side on an arc of radius R round 0: each with its angle a, and half: how far to either side they and their gap reach.
  function fan(marks, R) {
    const turn = (d) => 2 * Math.asin(Math.min(1, d / (2 * R)))
    let a = 0
    const out = marks.map((m, i) => {
      if (i) a += turn(marks[i - 1].r + m.r + MARK_GAP)
      return { ...m, a }
    })
    if (!out.length) return { marks: out, half: 0 }
    const lo = -turn(out[0].r + MARK_GAP)
    const hi = a + turn(out[out.length - 1].r + MARK_GAP)
    return { marks: out.map((m) => ({ ...m, a: m.a - (lo + hi) / 2 })), half: (hi - lo) / 2 }
  }
  const ringOf = (kind, s) => Math.max(BUSY_MIN_PX, s * (kind === 'station' ? 1.25 : 2.1))
  // A seated bot's ring and marks at (x, y) px: { r, half, both, marks }, half the ring's opening toward light (the way to the middle).
  // s: its body's size in px; seat: seatOf.
  function seatDraw(kind, s, seat, need, x, y, light) {
    const r = ringOf(kind, s)
    const marks = seat.marks.map((m) => sized(m, r * 0.3))
    let R = r
    let f = fan(marks, R)
    while (f.half > OPEN_MAX) f = fan(marks, ++R)
    return { r, half: Math.max(OPEN, Math.min(OPEN_MAX, f.half + 0.08)), both: seat.busy && need ? r + BOTH_OUT : 0, marks: f.marks.map((m) => ({ ...m, x: x + Math.cos(light + m.a) * R, y: y + Math.sin(light + m.a) * R })) }
  }
  // The same as discs for the layout pass, the hub or its ring first (as solidPartsOf).
  function seatParts(kind, s, seat, need, x, y, light) {
    const d = seatDraw(kind, s, seat, need, x, y, light)
    const [hub, ...wings] = solidPartsOf(kind, s, 1, need ? 'need' : seat.busy ? 'working' : 'idle', x, y, light)
    return [{ c: [x, y, Math.max(hub.c[2], d.both ? d.both + 1.1 : 0)] }, ...wings, ...d.marks.map((m) => ({ c: [m.x, m.y, m.r] }))]
  }
  // How far all of that reaches from the seat in px.
  function seatReach(kind, s, seat, need) {
    return Math.max(...seatParts(kind, s, seat, need, 0, 0, 0).map(({ c }) => Math.hypot(c[0], c[1]) + c[2]))
  }
  // How far what the bot wears reaches from its seat in px: its ring (the amber one outside it too) and its diamonds. The pointer finds it there.
  function wornReach(kind, s, seat, need) {
    const d = seatDraw(kind, s, seat, need, 0, 0, 0)
    return Math.max(seat.busy || need ? Math.max(d.r, d.both) + 1.3 : 0, ...d.marks.map((m) => Math.hypot(m.x, m.y) + m.r))
  }
  // A planet's marks (r: its radius, s: a plain mark's size, px) on its side at angle a (on screen), just outside its edge.
  const CREW_OUT = 3.5
  function crewSpots(marks, x, y, r, s, a) {
    const list = marks.map((m) => sized(m, s))
    const far = Math.max(...list.map((m) => m.r))
    return fan(list, r + CREW_OUT + far).marks.map((m) => ({ ...m, x: x + Math.cos(a + m.a) * (r + CREW_OUT + far), y: y + Math.sin(a + m.a) * (r + CREW_OUT + far) }))
  }
  const crewReach = (marks, r, s) => r + CREW_OUT + 2 * Math.max(...marks.map((m) => sized(m, s).r))
  // One mark at (x, y): { kind, s, n }. The cross and the number are the ground's colour, on the mark's own.
  function drawMark(g, x, y, m, alpha) {
    const a = alpha == null ? 1 : alpha
    const col = m.kind === 'failed' ? Skies.now.col.bad : m.kind === 'stuck' || m.kind === 'need' ? SK().need : SK().working
    const on = Skies.now.col.pill
    const s = m.s
    g.beginPath()
    g.moveTo(x, y - s)
    g.lineTo(x + s, y)
    g.lineTo(x, y + s)
    g.lineTo(x - s, y)
    g.closePath()
    if (m.kind === 'stuck') {
      g.strokeStyle = rgba(col, a)
      g.lineWidth = 1.8
      g.stroke()
      return
    }
    g.fillStyle = rgba(col, a)
    g.fill()
    if (m.kind === 'need') {
      g.strokeStyle = rgba(col, a)
      g.lineWidth = 1.5
      g.beginPath()
      g.arc(x, y, s + 2.8, 0, TAU)
      g.stroke()
    } else if (m.kind === 'failed') {
      const k = s * 0.36
      g.strokeStyle = rgba(on, a)
      g.lineWidth = 1.5
      g.beginPath()
      g.moveTo(x - k, y - k)
      g.lineTo(x + k, y + k)
      g.moveTo(x + k, y - k)
      g.lineTo(x - k, y + k)
      g.stroke()
    } else if (m.kind === 'count') {
      g.font = '700 ' + Math.round(s * (m.n > 9 ? 0.95 : 1.2)) + 'px ' + COUNT_FONT
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillStyle = rgba(on, a)
      g.fillText(String(m.n), x, y + 0.5)
      g.textBaseline = 'alphabetic'
    }
  }

  // The snapshot's worktrees less those an astronaut stands for: a worker drawn as an astronaut is not also a dot on its planet. A plain
  // session no bot started stays. extra: astronauts per planet body id ('p:<id>' or 'sun'), so a planet keeps the size its agents give it.
  function withoutAstronauts(planets, inner, bots) {
    const ws = new Set()
    const extra = new Map()
    for (const b of Array.isArray(bots) ? bots : []) {
      for (const a of Array.isArray(b.astronauts) ? b.astronauts : []) {
        ws.add(a.workspaceId)
        extra.set(a.planet, (extra.get(a.planet) || 0) + 1)
      }
    }
    const keep = (moons) => (ws.size ? moons.filter((m) => !ws.has(m.id)) : moons)
    return { planets: (planets || []).map((p) => (ws.size ? { ...p, moons: keep(p.moons) } : p)), inner: keep(inner || []), extra }
  }

  // ------------------------------------------------------------ the astronaut (design round 4, 2026-12-16)
  // drawAstronaut(ctx, x, y, size, angle, stateColor, lightDir, still, seed): one spacewalking worker. Plain canvas 2D, no sprites.
  //   x, y        the tether clip at the waist, in px: draw the tether to (x, y) first, then this, so the line meets the clip.
  //   size        the figure's height in px, helmet top to boots (16 in the sky, 20 while a planet is zoomed).
  //   angle       radians, 0 = head up: atan2(dy, dx) + PI/2 of the tether's direction at the astronaut, so the head points away from the bot.
  //   stateColor  [r, g, b] (like BEAM) or '#rrggbb': cyan working, amber needs you, green done.
  //   lightDir    the direction from the figure to the middle of the sky (drawBot's `light`).
  //   still       reduced motion. The pose is static either way; drift belongs to the caller and stops when still is true.
  //   seed        any integer (hash of the dispatch id): bends the knees and elbows and leans the torso, so two side by side are not clones.
  // Under 20 px (SMALL_PX) the suit loses its white highlight, gets a 1 px seam outline and thicker limbs, the glow is stronger and the
  // seams, chest box and glove dots are left out, so it reads as a figure at 16 px.
  const ASTRO_SMALL_PX = 20
  const HI = [236, 232, 252] // hullHi
  const MID = [176, 166, 222] // hull
  const LO = [84, 76, 138] // hullLo
  const SEAM = [52, 46, 96] // seam
  const PACK = [118, 110, 170] // backpack and boots: a step darker than the suit
  const GLASS = [16, 18, 44]

  function toRgb(c) {
    if (Array.isArray(c)) return c
    const h = String(c || '#8fe6ff').replace('#', '')
    const n = parseInt(h.length === 3 ? h.split('').map((d) => d + d).join('') : h, 16)
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  }
  function rng(seed) {
    let s = (Math.abs(seed | 0) % 2147483646) + 1
    return () => (s = (s * 16807) % 2147483647) / 2147483647
  }

  function drawAstronaut(ctx, x, y, size, angle, stateColor, lightDir, still, seed) {
    if (!(size > 0)) return
    const u = size / 23 // px per grid unit
    const small = size < ASTRO_SMALL_PX
    const col = toRgb(stateColor)
    const r = rng(seed || 0)
    const j = (k) => (r() - 0.5) * 2 * k // jitter in grid units
    const lean = j(0.09) // torso lean, radians
    const flip = (seed | 0) % 2 ? -1 : 1 // which arm reaches

    // suit tones: darker when small, so it reads as a figure, not a white bean
    const hi = small ? mix(HI, MID, 0.3) : HI
    const mid = MID
    const lo = small ? mix(LO, SEAM, 0.2) : LO
    const pack = small ? mix(PACK, SEAM, 0.2) : PACK

    ctx.save()
    // state glow: soft, the agent's colour, so it can be found at a glance (as the placeholder did)
    const gr = size * (small ? 1.05 : 0.85)
    const glow = ctx.createRadialGradient(x, y - 2 * u, 0, x, y - 2 * u, gr)
    glow.addColorStop(0, rgba(col, small && !Skies.now.ink ? 0.5 : SK().astroGlow))
    glow.addColorStop(1, rgba(col, 0))
    ctx.fillStyle = glow
    ctx.beginPath()
    ctx.arc(x, y - 2 * u, gr, 0, Math.PI * 2)
    ctx.fill()

    ctx.translate(x, y)
    ctx.rotate(angle + lean)
    ctx.scale(u, u) // from here on, grid units; the origin is the waist clip
    ctx.translate(0, -2.2) // the grid's origin sits mid-torso; the clip is 2.2 units below it

    // light in the figure's own frame
    const la = lightDir - angle - lean
    const lx = Math.cos(la), ly = Math.sin(la)
    const shade = (c0, c1, c2) => {
      const gd = ctx.createLinearGradient(lx * 7, ly * 7, -lx * 7, -ly * 7)
      gd.addColorStop(0, rgba(c0))
      gd.addColorStop(0.5, rgba(c1))
      gd.addColorStop(1, rgba(c2))
      return gd
    }
    const suit = shade(hi, mid, lo)
    const dark = shade(mix(pack, HI, 0.15), pack, mix(pack, SEAM, 0.6))
    const lw = 1 / u // 1 px in grid units
    const outline = () => { if (small) { ctx.strokeStyle = rgba(SEAM, 0.9); ctx.lineWidth = lw; ctx.stroke() } }
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'

    // limb: two segments with a joint, drawn as a thick round line (outline under it when small)
    const limb = (pts, w, fill) => {
      const path = () => { ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]) }
      if (small) { path(); ctx.strokeStyle = rgba(SEAM, 0.9); ctx.lineWidth = w + 2 * lw; ctx.stroke() }
      path(); ctx.strokeStyle = fill; ctx.lineWidth = w; ctx.stroke()
    }
    const rrect = (x0, y0, w, h, rad) => {
      ctx.beginPath()
      ctx.moveTo(x0 + rad, y0)
      ctx.arcTo(x0 + w, y0, x0 + w, y0 + h, rad)
      ctx.arcTo(x0 + w, y0 + h, x0, y0 + h, rad)
      ctx.arcTo(x0, y0 + h, x0, y0, rad)
      ctx.arcTo(x0, y0, x0 + w, y0, rad)
      ctx.closePath()
    }

    // pose: a relaxed float. Hips a little flexed, knees bent, arms loose, one reaching. The seed nudges each joint.
    const kneeA = [-2.3 + j(0.5), 6.6 + j(0.4)], footA = [-1.0 + j(0.5), 10.4 + j(0.3)]
    const kneeB = [1.9 + j(0.5), 5.9 + j(0.4)], footB = [3.1 + j(0.6), 9.6 + j(0.4)]
    const elbA = [-4.6 + j(0.4), -1.6 + j(0.5)], handA = [-3.9 + j(0.5), 1.4 + j(0.5)]
    const elbB = [4.7 + j(0.4), -2.6 + j(0.5)], handB = [6.3 + j(0.5), -0.2 + j(0.6)]
    const arm = (side) => (side * flip < 0 ? [[-2.7 * flip, -4.2], [elbA[0] * flip, elbA[1]], [handA[0] * flip, handA[1]]] : [[2.7 * flip, -4.2], [elbB[0] * flip, elbB[1]], [handB[0] * flip, handB[1]]])
    const limbW = small ? 2.2 : 1.6 // thin, but never under ~1 px at 12 px tall

    // far side first: back leg, back arm, backpack
    limb([[-1.0, 2.6], kneeA, footA], limbW, suit)
    limb(arm(-1), limbW * 0.9, suit)

    // PLSS backpack: a box on the back, wider than the shoulders, a step darker
    rrect(-4.5, -6.6, 2.6, 8.0, 0.6)
    ctx.fillStyle = dark
    ctx.fill()
    outline()

    // torso: hard upper torso, a narrower waist, a ring at the hips
    ctx.beginPath()
    ctx.moveTo(-2.7, -5.4)
    ctx.quadraticCurveTo(0, -6.3, 2.7, -5.4)
    ctx.lineTo(2.4, 0.4)
    ctx.quadraticCurveTo(2.2, 2.6, 0, 2.8)
    ctx.quadraticCurveTo(-2.2, 2.6, -2.4, 0.4)
    ctx.closePath()
    ctx.fillStyle = suit
    ctx.fill()
    outline()
    if (!small) {
      ctx.strokeStyle = rgba(SEAM, 0.55) // waist ring and the chest control box
      ctx.lineWidth = lw * 0.9
      ctx.beginPath(); ctx.moveTo(-2.3, 0.9); ctx.quadraticCurveTo(0, 1.5, 2.3, 0.9); ctx.stroke()
      rrect(-1.3, -3.6, 2.6, 1.7, 0.3)
      ctx.fillStyle = rgba(mix(pack, SEAM, 0.2))
      ctx.fill()
      ctx.fillStyle = rgba(col, 0.9) // one status light on the chest box
      ctx.beginPath(); ctx.arc(0.6, -2.75, 0.32, 0, Math.PI * 2); ctx.fill()
    }

    // near leg and boots
    limb([[1.0, 2.6], kneeB, footB], limbW, suit)
    const boot = (f, k) => {
      const a = Math.atan2(f[1] - k[1], f[0] - k[0])
      ctx.save(); ctx.translate(f[0], f[1]); ctx.rotate(a - Math.PI / 2)
      rrect(-1.05, -0.4, 2.3 + 0.6, 1.5, 0.5) // toe forward (+x before the turn)
      ctx.fillStyle = dark; ctx.fill(); outline()
      ctx.restore()
    }
    boot(footA, kneeA)
    boot(footB, kneeB)

    // near arm and gloves
    limb(arm(1), limbW * 0.9, suit)
    if (!small) {
      ctx.fillStyle = dark
      for (const p of [arm(1)[2], arm(-1)[2]]) { ctx.beginPath(); ctx.arc(p[0], p[1], 0.85, 0, Math.PI * 2); ctx.fill() }
    }

    // neck ring and helmet: smaller than the torso (diameter 4.8 vs 5.4 shoulders), with a tinted visor
    ctx.fillStyle = rgba(mix(mid, SEAM, 0.4))
    rrect(-1.6, -6.7, 3.2, 1.1, 0.4); ctx.fill()
    ctx.beginPath(); ctx.arc(0.1, -8.6, 2.4, 0, Math.PI * 2)
    ctx.fillStyle = suit; ctx.fill(); outline()
    // visor: dark glass tinted with the state colour, turned a little toward the reaching hand
    const vx = 0.55 * flip
    ctx.beginPath(); ctx.ellipse(vx, -8.5, 1.75, 1.35, 0, 0, Math.PI * 2)
    const vg = ctx.createLinearGradient(vx - 1.6, -9.8, vx + 1.6, -7.2)
    vg.addColorStop(0, rgba(mix(GLASS, col, small ? 0.75 : 0.45)))
    vg.addColorStop(1, rgba(mix(GLASS, col, small ? 0.35 : 0.12)))
    ctx.fillStyle = vg; ctx.fill()
    // glint: a small arc of the state colour, brightest on the lit side
    ctx.strokeStyle = rgba(mix(col, [255, 255, 255], 0.35), 0.95)
    ctx.lineWidth = Math.max(lw, 0.45)
    ctx.beginPath(); ctx.arc(vx, -8.5, 1.15, la - 0.7, la + 0.5); ctx.stroke()

    ctx.restore()
  }

  const api = { seatOf, crewOf, moonsIn, marksFor, seatParts, seatReach, wornReach, crewSpots, crewReach, drawMark, planBots, drawBot, drawAstronaut, spanOf, solidReachOf, solidPartsOf, rimReachOf, withoutAstronauts, RIM_SCALE, RIM_T, ASTRO_SMALL_PX, sizeOf, palette, lookOf, get BEAM() { return SK() }, get IDLE_ALPHA() { return SK().idle }, clearCache: () => cache.clear(), SATELLITE_SIZE, STATION_MIN_R, STATION_MAX_R, OUTSIDE, SPIN_S }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.OrbitBots = api
})(typeof window !== 'undefined' ? window : globalThis)
