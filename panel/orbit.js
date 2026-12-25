// Orbit panel renderer. Data comes only from the worker's snapshot (plugin API, D2).
// The sun is optional (the `center` setting): a project, or the agent that runs in one, with the project's own worktrees and agents orbiting it directly (D4). With no center, the middle is empty sky: a bot that needs you keeps its rim seat (bots.js seatOf).
// Other projects are planets. Only agents are dots (D21, 2026-12-11): a worktree is never a body. One worktree: its agents orbit the
// planet directly. Two or more: each worktree is a faint ring and its agents sit on it. Planning lives in system.js (tested under node).
//
// Look: mockup D (orbit-mockups.html, direction D, "the mix"): C's painterly base (pre-shaded planets lit by the sun with a
// shadow side, three star layers drifting at different depths, a smudged nebula, an aurora curtain hung from an agent that
// needs you), plus B's thin links between the agents of one project, and A's shooting star
// when an agent finishes. Sans labels only. The drawing is ported from that file's initC(mix) with real data.
//
// Motion (D13): every orbit period is 100-280 s (agents 100-135, planets 225-280); the star layers drift on 140-190 s sines; the amber breath is a 5 s glow
// fade, not an orbit. Reduced motion (the OS setting or the plugin's own override) draws one still frame and runs no
// animation: no orbit, no drift, no pulse, no shooting star; amber stays amber (a fixed-strength aurora and glow).
'use strict'

const DONE_FADE_MS = 10 * 60 * 1000
const RESYNC_MS = 30 * 1000
const VIEW = 336 // logical width of the whole sky at zoom 1 (orbits and sizes are in these units)
const TAU = Math.PI * 2
const FPS = 30 // the mockup's frame budget: the sky while something quick moves (S.quick)
const SLOW_FPS = 15 // the sky while everything only drifts: under a pixel a drawing. A drawing costs Orca far more to show than to make
const SHOT_MS = 3500 // a shooting star flies for this long after an agent finishes
// Orbit periods in seconds (D13, slowed 1.6x on 2026-12-11): agents 100-135, planets 225-280; nothing is faster than 100.
// Label sizes in px (2026-12-11): planet names 15, the sun's 17, a bot's 14; the rest of the panel's text is 13 or more (orbit.css).
// The "Label size" setting (labelSize) picks a row of LABEL_SIZES; default is those sizes exactly. Small keeps 13 px as the floor.
const LABEL_SIZES = { small: { planet: 13, sun: 15, bot: 13 }, default: { planet: 15, sun: 17, bot: 14 }, large: { planet: 19, sun: 21, bot: 18 } }
let FONT_PLANET = 15
const IDLE_SIZE = 5.5 // an idle project's planet: small (and dim: skies.js idleDim)
const PLANET_MIN = 7.5 // a busy one grows from here to PLANET_MAX with its agents: small enough to pass a planet on the next orbit
const PLANET_MAX = 13.5
const PLANET_NARROW = 1.15 // in the sidebar, where a world unit is about a px, every planet is this much larger
const SUN_ROOM = 6 // world units the inner orbit's systems keep off the sun's own agents
const SYSTEM_ROOM = 22 // a middling planet's reach with an agent on its orbit
const INNER_MAX = 0.5 // of the seats' ring: the furthest a sun pushes the inner orbit out
const DOT_SIZE = 2.9 // an agent's dot
const NEAR = 2 // px a world unit: in a larger sky an agent's dot and its distance from its planet stop growing, so neighbours can pass
const SYS_ROOM = IDLE_SIZE * 1.4 // of clear sky each system keeps round it: two of them stay a small planet's width apart where there is room
const NO_RIM = 1.13 // with no bots round it the orbits take their room too
const BELT_W = 7 // the belt's width at most, so it stays a thin band between two orbits
const BELT_TALL = 1.35 // a sky taller for its width than this (the sidebar) has no belt: it would stretch the rocks into dashes
let FONT_SUN = 17
let FONT_BOT = 14 // a busy bot's label
const LABEL_EDGE = 6 // px every label keeps inside the canvas edge (a host's rounded corner or border can cover the last few)
const MOON_T0 = 100
const MOON_TV = 36
// The plane is seen from above by default. The view angle (the `tilt` setting, tilt.js) tips it toward the viewer: places on the
// plane are projected (orbits become ellipses), bodies stay round and the same size, and nearer ones draw over farther ones.
const REACH = 152 // world radius of the sky inside the bots' ring
const SANS = '"Space Grotesk","Avenir Next","Helvetica Neue",system-ui,sans-serif'

const $ = (id) => document.getElementById(id)
const cv = $('sky')
const g = cv.getContext('2d')
const card = $('card')
const app = $('app')

const S = {
  snap: null,
  motion: 'auto', // auto | reduced | full (storage override, so a screenshot can show both)
  reduced: false,
  bodies: [],
  byId: new Map(),
  rings: [],
  zoomId: null,
  hoverId: null,
  hold: null, // screenshots only (orbit.hover.set): a body whose hover card is held open
  pinnedId: null,
  star: OrbitStar.view([], 0), // what the star in the middle says (star.js), and whether the keyboard is on it with its card open
  starFocus: false,
  cam: { x: 0, y: 0, k: 1 },
  tilt: 0, // the view angle in radians (tilt.js); 0 = top-down
  scenery: true, // the extra scenery (the `scenery` setting, scenery.js)
  tiltDragging: false, // the slider is held: the local value wins over the snapshot's until it is let go
  t: 0, // virtual seconds; stops while a body is hovered or pinned so targets hold still
  clock: null, // screenshots only (orbit.clock.set): when a number, the virtual clock is held at it
  last: 0,
  dt: 0,
  lastDraw: 0,
  raf: 0,
  nap: 0, // the timer to the next slow drawing, while no refresh is asked for (napOn)
  due: 0, // when that drawing is due, in the refresh's own time; 0 = at the next one
  fast: false, // development only (orbit.pace.set): FPS all the time and a surface column a pixel, as before 2026-12-22, to measure what the two save
  quick: false, // something moves that needs FPS: set by what moves it, anew each drawing
  pointer: { x: 0, y: 0 },
  w: 0,
  h: 0,
  dpr: 1,
  sx: 1,
  sy: 1,
  ox: 0,
  oy: 0,
  shots: new Map(), // agent key -> world position where its shooting star started
  perf: { ring: new Float32Array(150), ball: new Float32Array(150), ballT: 0, n: 0, n0: 0 }, // ball = ms a frame spent drawing the planets' turning surfaces
  settingsOpen: false,
  ranAt: -1, // performance.now() of the last frame that ran (kick's wake timer)
  // Concept 3 (rail.js): the system's box is the canvas less the docked rail on the right; cx is its middle on screen
  railOn: false, // the bot ring is on, so there is a rail
  docked: false,
  railW: 0,
  railOpen: false, // the sidebar's toggle
  legendOpen: false, // the ? by the gear
  awayBox: null, // the folded away line's box over the sky, or null (fitAway)
  awayH: new Map(), // its height by width (awayHeight)
  down: null, // trouble in words, or null (fitHeader)
  sw: 0,
  cx: 0,
  dl: 0, // the strip the open decide drawer takes off the left of a docked sky (refit)
  seats: new Map(), // bot id -> what it wears in its seat: { busy, marks } (bots.js seatOf)
  crew: new Map(), // planet (or sun) id -> the marks of the bots' workers there
  lit: new Map(), // body id (and 'crew:' + planet id) -> how lit it is, 0.25 to 1 (lightUp)
  litBot: null, // the bot whose workers' rail rows are lit now
  railRows: new Map(), // worker id -> its row element in the rail
  gen: 0, // a new layout (a snapshot): the layout pass runs again
  lay: null // the layout pass's last run (runPass)
}

const { hash, rng } = OrbitLook // seeded hash and generator, shared with look.js (tested under node)
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
// Who needs the person: snapshot.needs, read through OrbitScore.needsOf (score.js) and set on each snapshot in apply(). The worker decides
// (src/needs.ts); nothing in the panel reads a raw state for it (test/needs-panel.test.ts guards that).
let NEED = OrbitScore.needsOf(null)
const isNeed = (a) => NEED.agent(a)
const BOT_STATE = { working: 'working', idle: 'idle', paused: 'paused' }
// Subagents (src/subagents.ts): the Claude Code subagents a session started and the Orca workers a bot started. Each is a tiny moon
// on a faint ring round the dot or bot that started it: a working one is a bright speck that goes round, a finished one turns green and
// fades over SUB_FADE_MS, then the worker stops sending it. The card of the parent lists them by description.
const SUB_T = 24 // seconds a lap (the fastest thing in the sky, so it reads as busy; a still sky leaves them where they are)
const SUB_FADE_MS = 90 * 1000 // src/subagents.ts FINISHED_SHOW_MS
const SUB_MAX_DRAWN = 8 // more than this draws 8 and the card says how many
// The rail draws each of a bot's workers as an astronaut (bots.js drawAstronaut), this many px high.
const RAIL_ASTRO = 26
// a rail row's look: need (snapshot.needs, rail.js cards), done or working; and its colour
// failed: its dispatch settled as failed (rail.js cards)
const rowLook = (w) => (w.need ? 'need' : w.state === 'done' ? (w.failed ? 'failed' : 'done') : 'working')
// an agent whose last turn ended in a failure (agents' outcome, src/worker.ts)
const isFailed = (a) => a.state === 'done' && a.outcome === 'failure' && !isNeed(a)
const astroCol = (w) => (w.need ? COL.hot : rowLook(w) === 'failed' ? COL.bad : w.state === 'done' ? COL.grn : COL.cyan) // the agent colours: working, needs you, done

// ---------------------------------------------------------------- colour

// The drawn sky (skies.js: the night sky or Daylight) and its canvas colours. setSky changes both, and drops every sprite drawn in the old one.
let SKY = OrbitSkies.now
let COL = SKY.col
const rgba = (c, a) => 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'
const mixc = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t))
const darkOf = (c) => mixc(c, [12, 20, 60], 0.78) // the shadow side of a planet

// A body grows with the things orbiting it on a gentle, capped curve: 1 thing = 22% of the way from RMIN to RMAX, 2 = 39%, 4 = 63%, 8 = 86%, never past RMAX.
const grow = (n, rmin, rmax) => rmin + (rmax - rmin) * (1 - Math.exp(-n / 4))

// ---------------------------------------------------------------- sprites (drawn once, then copied)

let caches = { glow: new Map(), surf: new Map(), shade: new Map(), map: new Map() }
function sprite(w, h, fn) {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.ceil(w * S.dpr))
  c.height = Math.max(1, Math.ceil(h * S.dpr))
  const x = c.getContext('2d')
  x.scale(S.dpr, S.dpr)
  fn(x)
  c.cw = w
  c.ch = h
  return c
}
function makeCanvas(w, h) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}
const GLOW_PX = 48e6 // pixels the glow sprites may hold together: more than twice what a wide panel's sun needs at rest
function glow(r, col, peak) {
  const key = r + '|' + col.join(',') + '|' + peak
  let s = caches.glow.get(key)
  if (s) return s
  s = sprite(2 * r, 2 * r, (x) => {
    const gr = x.createRadialGradient(r, r, 0, r, r, r)
    gr.addColorStop(0, rgba(col, peak))
    gr.addColorStop(0.3, rgba(col, peak * 0.4))
    gr.addColorStop(0.65, rgba(col, peak * 0.1))
    gr.addColorStop(1, rgba(col, 0))
    x.fillStyle = gr
    x.fillRect(0, 0, 2 * r, 2 * r)
  })
  s.r = r
  caches.glow.set(key, s)
  // a drag of the panel's edge makes one for each size on its way: the oldest go
  let px = 0
  for (const c of caches.glow.values()) px += c.width * c.height
  for (const [k, c] of caches.glow) {
    if (px <= GLOW_PX || c === s) break
    px -= c.width * c.height
    caches.glow.delete(k)
  }
  return s
}
function putGlow(s, x, y, scale, alpha) {
  const d = s.r * 2 * scale
  g.globalAlpha = alpha
  g.drawImage(s, x - d / 2, y - d / 2, d, d)
  g.globalAlpha = 1
}
// A planet is two layers (2026-12-11, variety + spin): a surface strip that turns, and a shade sprite that does not.
// The strip is one texture of the planet's marks (look.js) laid out by longitude and by height up the sphere. Each frame it is mapped
// onto the disc two pixel columns at a time (longitude = asin of the column's offset from the center), so a mark slows and squashes
// toward the edge like a real turning ball. The shade (lit side, terminator, rim) is drawn over it, turned toward the sun.
const SURF_W = 1.5 // the strip is 1.5 turns wide (the first half repeated), so a column's source never has to wrap
function makeSurface(look, r) {
  const th = 2 * r // strip height = the ball's height; the strip is a turn (pi * th) wide, so a mark is round at the equator
  const tw = Math.PI * th
  const s = sprite(tw * SURF_W, th, (x) => {
    const tone = { second: look.second, light: look.light, dark: look.dark }
    x.fillStyle = rgba(look.base, 1)
    x.fillRect(0, 0, tw * SURF_W, th)
    for (let k = -1; k < 2; k++) {
      // each mark is drawn at its place, one turn on and one turn back, so the strip is seamless where a mark crosses either join
      const ox = k * tw
      for (const m of look.marks) {
        x.fillStyle = rgba(tone[m.tone], m.a)
        if (m.type === 'band') {
          if (k === 0) x.fillRect(0, th / 2 + (m.y - m.h / 2) * (th / 2), tw * SURF_W, m.h * (th / 2))
        } else if (m.type === 'cap') {
          if (k === 0) {
            const e = (th / 2) * m.edge
            x.beginPath()
            if (m.side > 0) x.rect(0, 0, tw * SURF_W, th / 2 - e)
            else x.rect(0, th / 2 + e, tw * SURF_W, th / 2 - e)
            x.fill()
          }
        } else {
          const cx = m.x * tw + ox
          const cy = th / 2 + m.y * (th / 2)
          const rx = m.rx * (th / 2)
          const ry = m.ry * (th / 2)
          x.beginPath()
          x.ellipse(cx, cy, rx, ry, 0, 0, TAU)
          x.fill()
          if (m.ring) {
            x.strokeStyle = rgba(look.light, Math.min(0.9, m.a + 0.2))
            x.lineWidth = Math.max(0.6, th / 60)
            x.beginPath()
            x.ellipse(cx - rx * 0.12, cy - ry * 0.12, rx, ry, 0, Math.PI * 0.95, Math.PI * 1.9)
            x.stroke()
          }
        }
      }
    }
  })
  s.tw = tw
  s.th = th
  return s
}
// The ball's light as an overlay: a highlight toward the sun, a dark limb, the terminator and a thin rim. It is drawn lit from +x and
// turned toward the sun when used (ported from the old makeBall, whose gradient was a flat colour).
function makeShade(r, base, rim) {
  const dark = darkOf(base)
  const pad = Math.ceil(r * 0.5)
  const s = sprite(2 * (r + pad), 2 * (r + pad), (x) => {
    const c = r + pad
    x.save()
    x.beginPath()
    x.arc(c, c, r, 0, TAU)
    x.clip()
    if (SKY.shade) return (dayShade(x, c, r), x.restore(), dayRim(x, c, r))
    const gr = x.createRadialGradient(c + r * 0.5, c - r * 0.1, r * 0.05, c + r * 0.15, c, r * 1.3)
    gr.addColorStop(0, 'rgba(255,255,255,0.34)')
    gr.addColorStop(0.49, 'rgba(255,255,255,0)')
    gr.addColorStop(0.5, rgba(dark, 0))
    gr.addColorStop(1, rgba(dark, 1))
    x.fillStyle = gr
    x.fillRect(0, 0, 2 * c, 2 * c)
    const tg = x.createLinearGradient(c + r, 0, c - r, 0)
    tg.addColorStop(0, 'rgba(2,4,10,0)')
    tg.addColorStop(0.42, 'rgba(2,4,10,0)')
    tg.addColorStop(0.72, 'rgba(2,4,10,0.6)')
    tg.addColorStop(1, 'rgba(2,4,10,0.94)')
    x.fillStyle = tg
    x.fillRect(0, 0, 2 * c, 2 * c)
    x.restore()
    if (rim) {
      x.strokeStyle = rgba(mixc(base, [255, 255, 255], 0.4), 0.55)
      x.lineWidth = 1.2
      x.beginPath()
      x.arc(c, c, r - 0.6, -1.05, 1.05)
      x.stroke()
    }
  })
  s.c = r + pad
  s.r0 = r
  return s
}
// Daylight's: a daytime moon. A soft highlight toward the sun, the far side fading into the sky, and a thin ink rim to hold its edge.
function dayShade(x, c, r) {
  const { sky, spot } = SKY.shade
  const hl = x.createRadialGradient(c + r * 0.42, c - r * 0.12, 0, c + r * 0.42, c - r * 0.12, r * 0.75)
  hl.addColorStop(0, rgba([255, 255, 255], spot))
  hl.addColorStop(1, rgba([255, 255, 255], 0))
  x.fillStyle = hl
  x.fillRect(0, 0, 2 * c, 2 * c)
  const far = x.createLinearGradient(c + r, 0, c - r, 0)
  for (const [at, a] of [[0, 0], [0.45, 0], [0.8, 0.72], [1, 0.9]]) far.addColorStop(at, rgba(sky, a))
  x.fillStyle = far
  x.fillRect(0, 0, 2 * c, 2 * c)
}
function dayRim(x, c, r) {
  x.strokeStyle = rgba(COL.fg1, SKY.shade.rim)
  x.lineWidth = 1
  x.beginPath()
  x.arc(c, c, r - 0.6, 0, TAU)
  x.stroke()
}
// Radius in px is bucketed (strip: steps of 4, shade: even) so a zoom does not build a sprite for every frame.
function planetSprites(id, look, r) {
  const bs = Math.max(4, Math.round(r / 4) * 4)
  const bh = Math.max(3, Math.round(r / 2) * 2)
  const ks = id + '|' + bs
  const kh = id + '|' + bh
  let surf = caches.surf.get(ks)
  if (!surf) {
    if (caches.surf.size > 60) caches.surf.clear()
    surf = makeSurface(look, bs)
    caches.surf.set(ks, surf)
  }
  let shade = caches.shade.get(kh)
  if (!shade) {
    if (caches.shade.size > 160) caches.shade.clear()
    shade = makeShade(bh, look.base, true)
    caches.shade.set(kh, shade)
  }
  return { surf, shade }
}
// The strip mapped onto the disc at one turn, tilted, into the planet's own small canvas (b.map). The map is redrawn only when the
// turn has moved a third of a pixel at the equator (a planet turns 1 px in 1.6 to 6 s, so that is every 0.5 s or so), not every frame;
// the other frames copy it with one drawImage. spin is in radians.
function remap(b, surf, rb, idx, step) {
  const pad = 1
  const size = 2 * rb + 2 * pad
  let m = caches.map.get(b.pid) // keyed by project id, not on the body: layout() rebuilds the bodies on every snapshot
  const px = Math.ceil(size * S.dpr)
  if (!m || m.cv.width !== px) {
    m = { cv: document.createElement('canvas'), rb: 0, idx: NaN }
    m.cv.width = px
    m.cv.height = px
    m.x = m.cv.getContext('2d')
    caches.map.set(b.pid, m)
  }
  const x = m.x
  const cols = Math.max(12, Math.round(S.fast ? 2 * rb : rb)) // one column for two CSS pixels: a dozen planets are mapped about 30 times a second between them, whatever the pace of the sky, and each column is a copy
  const pw = surf.width / surf.cw // strip pixels per logical unit
  const turnPx = surf.tw * pw // one turn of the strip, in its pixels
  const spin = idx * step
  x.setTransform(S.dpr, 0, 0, S.dpr, 0, 0)
  x.clearRect(0, 0, size, size)
  x.save()
  x.translate(rb + pad, rb + pad)
  x.rotate(b.look.tilt)
  x.beginPath()
  x.arc(0, 0, rb, 0, TAU)
  x.clip()
  let l0 = -Math.PI / 2
  for (let i = 0; i < cols; i++) {
    const l1 = Math.asin(-1 + (2 * (i + 1)) / cols)
    // minus: the face turns left to right, like a planet turning prograde seen with north up
    const sx = (((((l0 - spin) / TAU) % 1) + 1) % 1) * turnPx
    const sw = ((l1 - l0) / TAU) * turnPx
    x.drawImage(surf, sx, 0, sw, surf.height, -rb + (2 * rb * i) / cols, -rb, (2 * rb) / cols + 0.6, 2 * rb) // +0.6: columns overlap, so no seams show
    l0 = l1
  }
  x.restore()
  m.rb = rb
  m.idx = idx
  return m
}
// One planet: the turning surface, then the shade turned toward the sun.
function drawPlanetBall(b, r, x, y, sunAng, spin, alpha) {
  const tb = performance.now()
  const { surf, shade } = planetSprites(b.pid, b.look, r)
  const rb = Math.max(4, Math.round(r / 2) * 2)
  const step = 0.35 / rb
  const idx = Math.floor(spin / step)
  let m = caches.map.get(b.pid)
  if (!m || m.rb !== rb || m.idx !== idx || m.cv.width !== Math.ceil((2 * rb + 2) * S.dpr)) m = remap(b, surf, rb, idx, step)
  const k = r / rb
  g.save()
  g.globalAlpha = alpha
  g.translate(x, y)
  g.drawImage(m.cv, -(rb + 1) * k, -(rb + 1) * k, (2 * rb + 2) * k, (2 * rb + 2) * k)
  g.rotate(sunAng)
  const ks = r / shade.r0
  g.drawImage(shade, -shade.c * ks, -shade.c * ks, shade.cw * ks, shade.ch * ks)
  g.restore()
  g.globalAlpha = 1
  S.perf.ballT += performance.now() - tb
}

// ---------------------------------------------------------------- backdrop: nebula and three star layers

let back = null // the backdrop's three layers, with the size (w, h) they were painted for
let backTimer = 0 // a backdrop owed to a panel whose size is still changing (settle)
function starLayer(n, szMin, szMax, aMin, aMax, pad, seed, tint) {
  const r = rng(seed)
  return sprite(S.w + 2 * pad, S.h + 2 * pad, (x) => {
    for (let i = 0; i < n; i++) {
      const px = r() * (S.w + 2 * pad)
      const py = r() * (S.h + 2 * pad)
      const sz = (szMin + r() * (szMax - szMin)) * SKY.star.k
      const c = r() < 0.18 && !SKY.ink ? tint : SKY.star.col
      x.fillStyle = rgba(c, Math.min(1, (aMin + r() * (aMax - aMin)) * SKY.star.a))
      x.beginPath()
      x.arc(px, py, sz, 0, TAU)
      x.fill()
    }
  })
}
function buildBackdrop() {
  clearTimeout(backTimer) // this one is painted for the size as it is now
  backTimer = 0
  const W = S.w
  const H = S.h
  const area = (W * H) / (500 * 760)
  const bg = sprite(W + 160, H + 160, (x) => {
    const gr = x.createLinearGradient(0, 0, 0, H + 160)
    gr.addColorStop(0, SKY.ground[0])
    gr.addColorStop(0.55, SKY.ground[1])
    gr.addColorStop(1, SKY.ground[2])
    x.fillStyle = gr
    x.fillRect(0, 0, W + 160, H + 160)
    if (SKY.ink) return OrbitScenery.daySky(x, W + 160, H + 160, rng, S.scenery) // the nebulae become high cloud
    const r = rng(21)
    const haze = Math.round(26 * Math.max(0.6, W / 500))
    x.globalCompositeOperation = 'screen'
    const pal = [[185, 154, 255], [127, 220, 255], [90, 110, 230], [255, 162, 87], [70, 160, 200]]
    for (let i = 0; i < 46; i++) {
      const c = pal[Math.floor(r() * (i % 9 === 0 ? 5 : 3))]
      const px = r() * (W + 160)
      const py = r() * (H + 160)
      x.fillStyle = rgba(c, 0.035 + r() * 0.045)
      OrbitScenery.blurredEllipse(x, haze, px, py, (50 + r() * 120) * (W / 500), (14 + r() * 36) * (W / 500), -0.5 + r() * 0.5)
    }
    x.globalCompositeOperation = 'source-over'
    for (let i = 0; i < 9000 * area; i++) {
      x.fillStyle = 'rgba(255,255,255,' + r() * 0.035 + ')'
      x.fillRect(r() * (W + 160), r() * (H + 160), 1, 1)
    }
    if (S.scenery) OrbitScenery.deepSky(x, W + 160, H + 160, rng) // a distant galaxy and nebula clouds (the extra scenery)
  })
  const far = starLayer(Math.round(260 * area * SKY.star.n), 0.3, 0.6, 0.2, 0.45, 14, 31, COL.cyan)
  const mid = starLayer(Math.round(80 * area * SKY.star.n), 0.6, 1.05, 0.4, 0.75, 30, 32, COL.lilac)
  // No near layer of large soft glow stars any more (concept 3, 2026-12-18): on a big monitor they read as moons.
  back = { w: W, h: H, bg, far, mid, twinkle: OrbitScenery.twinkleStars(W + 60, H + 60, rng) }
}

// ---------------------------------------------------------------- size and projection

// Orca sets a new width on every animation frame while the panel's edge is dragged, so this runs up to 60 times a second. The backdrop is far
// too much for that (it is painted in the graphics process that Orca's whole window shares, and the window waited for it), so while the size
// changes the one there is stretches to fit, and a new one is painted once the size has held for SETTLE_MS. The first one, and one for another
// pixel ratio, is painted at once. Returns true when the size changed.
const SETTLE_MS = 600 // longer than a hand rests in the middle of a drag
function resize() {
  const r = cv.getBoundingClientRect()
  const a = app.getBoundingClientRect()
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const w = Math.max(80, Math.round(r.width))
  const h = Math.max(80, Math.round(r.height))
  S.ox = r.left - a.left
  S.oy = r.top - a.top
  if (w === S.w && h === S.h && dpr === S.dpr) return false
  const sharp = back && dpr === S.dpr
  S.w = w
  S.h = h
  S.dpr = dpr
  cv.width = Math.round(w * dpr)
  cv.height = Math.round(h * dpr)
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  if (refit() && S.snap) showRail()
  relayout()
  fitHeader()
  markMore() // the drawer is as tall as the panel at most
  clearTimeout(backTimer)
  if (sharp) backTimer = setTimeout(settle, SETTLE_MS)
  else settle()
  kick()
  return true
}
// The size has come to rest: the sprites of the sizes on the way go, and the backdrop is painted for this one.
function settle() {
  dropSprites()
  buildBackdrop()
  kick()
}
// A new size clears the canvas, and an observer runs after the frame's animation callbacks and before its paint: a drawing left to the next
// frame would show an empty sky in this one. So it draws here, past the frame cap.
function onResize() {
  if (!resize()) return
  if (S.raf) cancelAnimationFrame(S.raf)
  S.raf = 0
  S.due = 0
  S.lastDraw = 0
  frame(performance.now())
}
// every sprite drawn once and copied: gone when the pixel ratio, the size or the sky's colours change
function dropSprites() {
  caches = { glow: new Map(), surf: new Map(), shade: new Map(), map: new Map() }
  OrbitScenery.clearCache()
  OrbitBots.clearCache()
}
// How the sky fits (rail.js fit): a tall sidebar keeps its old ellipse, taller than wide (the mockup's K = 1.28), and the rail behind a
// toggle; a landscape panel fills its system box at the view angle, with the rail docked on the right from RAIL_MIN px. Runs on a resize,
// a new view angle, the bot ring turning on or off, and the decide drawer opening or closing. Returns true when the rail docked or undocked.
// Two edges: with the rail docked the open drawer takes its own strip and the sky fits what is left (in the sidebar the drawer opens over
// the sky, which has no room to give); and with bots on the rim the sky is no larger than keeps every seat's ring in the panel (layout.js inset).
const SEAT_R = REACH + OrbitBots.OUTSIDE
const ORBITS_3 = 800 // px: from this wide the planets have up to three orbits, below it two (orbits.js)
function refit() {
  if (!S.w) return false
  const flat = OrbitTilt.project(0, 1, S.tilt).y
  const f = OrbitRail.fit(S.w, S.h, flat, S.railOn)
  const moved = f.docked !== S.docked
  S.docked = f.docked
  S.railW = f.railW
  S.sw = S.w - f.railW
  S.dl = drawerStrip()
  const q = S.dl ? OrbitRail.fit(S.sw - S.dl, S.h, flat, false) : f
  S.cx = S.dl + q.cx
  S.sx = q.sx
  S.sy = q.sy
  if (S.railOn) {
    const reach = OrbitBots.rimReachOf(q.sx)
    S.sx = OrbitLayout.inset(q.sx, (S.sw - S.dl) / 2, SEAT_R, reach)
    S.sy = OrbitLayout.inset(q.sy * flat, S.h / 2, SEAT_R, reach) / flat
  }
  fitAway()
  return moved
}
// The folded "Since 9:41 · ..." line with no docked rail lies over the sky's top right corner. It takes the widest form (it wraps) that
// clears the whole ring the rim's seats turn through, so no bot ever passes under it; when none does, the sky gets a little smaller until
// one does. S.awayBox is its box, or null: a fixed thing in the layout pass, so no label lands on it either.
const AWAY_AT = { top: 12, right: 14, max: 352, min: 160, step: 24, gap: 6 } // px; top and right as orbit.css .away
function fitAway() {
  S.awayBox = null
  if (!S.away || S.awayOpen || S.docked) return placeAway()
  const flat = OrbitTilt.project(0, 1, S.tilt).y
  const [R, reach] = S.railOn ? [SEAT_R, OrbitBots.rimReachOf(S.sx)] : [REACH, 0]
  const r = S.w - AWAY_AT.right
  const forms = []
  for (let w = Math.min(AWAY_AT.max, r - AWAY_AT.right); w >= AWAY_AT.min; w -= AWAY_AT.step) forms.push({ b: [r - w, AWAY_AT.top, r, AWAY_AT.top + awayHeight(w)] })
  const clear = (box, k) => {
    for (let i = 0; i < 120; i++) {
      const a = (i / 120) * TAU
      const c = [S.cx + Math.cos(a) * R * S.sx * k, S.h / 2 + Math.sin(a) * R * S.sy * flat * k, reach + AWAY_AT.gap]
      if (OrbitLayout.depth({ c }, box) > 0) return false
    }
    return true
  }
  for (let k = 1; k > 0.5 && !S.awayBox; k -= 0.02) {
    const f = forms.find((x) => clear(x, k))
    if (!f) continue
    S.awayBox = f.b
    S.sx *= k
    S.sy *= k
  }
  placeAway()
}
const sxOf = () => S.sx * S.cam.k
const syOf = () => S.sy * S.cam.k
const scrX = (x) => S.cx + (x - S.cam.x) * sxOf()
const scrY = (y) => S.h / 2 + OrbitTilt.project(0, y - S.cam.y, S.tilt).y * syOf()
const ryOf = (r) => OrbitTilt.project(0, r, S.tilt).y * syOf() // an orbit's half-height on screen
const ringRy = (r) => ryOf(r.kind === 'ring' ? r.r * roundY() : r.ry) // a ring's: a worktree's round its planet, or an orbit's
const depthOf = (b) => OrbitTilt.project(b.x, b.y, S.tilt).z // larger is nearer the viewer
const rpx = (size) => size * sxOf() // a size in px; circles stay circles
// The star in the middle (star.js): its radius in px at the zoom k. A sun that is set has its own size, never under the star's, so the
// count fits it too.
const STAR = { px: 29, small: 19, narrow: 600, light: { calm: 5, burn: 3.4, old: 5 }, made: [19, 29, 36] } // narrow: the sidebar, px; light: how far it reaches, in star radii; made: the sizes its picture is painted at
const starR = (k = S.cam.k) => Math.max(S.w < STAR.narrow ? STAR.small : STAR.px, S.byId.get('sun').size * S.sx) * k

// ---------------------------------------------------------------- layout

const grownBy = () => (S.w < STAR.narrow ? PLANET_NARROW : 1)
const nearK = () => Math.min(1, NEAR / S.sx)
const sizeClass = () => (S.w >= ORBITS_3) + '|' + (S.w < STAR.narrow) + '|' + nearK().toFixed(2) // what of the panel's size the layout itself depends on
/** After the sky fits again: laid out again when that asks for another number of orbits, or other sizes. */
function relayout() {
  if (!S.snap || sizeClass() === S.sizeClass) return
  layout(S.snap)
  place() // else a click before the next frame finds every body in the middle
}
function layout(snap) {
  S.gen++
  S.sizeClass = sizeClass()
  S.bodies = []
  S.byId = new Map()
  S.rings = []

  const add = (b) => {
    S.bodies.push(b)
    S.byId.set(b.id, b)
    return b
  }
  const near = nearK()
  const wtRings = [] // worktree rings (kind 'ring'): hoverable, never a dot
  // Turn one planSystem result into bodies: one dot per agent, on its ring or straight round the parent.
  const addSystem = (parent, plan, project) => {
    const ringOf = new Map()
    for (const r of plan.rings) {
      const ring = { id: r.id, kind: 'ring', parent, r: r.orbitR, name: r.name, branch: r.branch, project, agents: r.agents, x: 0, y: 0, size: 0 }
      ringOf.set(r.id, ring)
      wtRings.push(ring)
      S.byId.set(ring.id, ring)
    }
    for (const d of plan.dots) {
      const a = d.agent
      const id = 'a:' + a.key
      const b = { id, kind: 'moonlet', parent, size: DOT_SIZE * near, agent: a, name: a.task || a.title || a.agent, branch: d.branch, worktree: d.worktree, project, ring: d.ring ? ringOf.get(d.ring) : null, x: 0, y: 0 }
      b.phase0 = (d.slot / d.n) * TAU + ((hash(id) % 100) / 100) * 0.3
      b.orbitR = d.orbitR
      b.T = MOON_T0 + (hash(id) % MOON_TV)
      add(b)
    }
  }

  // The sun (when there is one). It grows with its own agents, on the same capped curve as the planets.
  // The center is a setting (snap.sun): the label comes from the worker, and with mode 'none' the sun is only an undrawn anchor at 0,0
  // (size 0, never hit-tested) so every planet still has something to orbit.
  const sunInfo = snap.sun || { mode: 'none', label: '', project: '' }
  const noSun = sunInfo.mode === 'none'
  // A worker a bot started is drawn once, as an astronaut by its planet (bots.js withoutAstronauts): its worktree is not also dots here.
  // The planet still grows with it, so the astronauts count toward its size.
  const own = OrbitBots.withoutAstronauts(snap.planets, snap.inner, snap.bots)
  const innerN = own.inner.reduce((n, m) => n + m.agents.length, 0) + (own.extra.get('sun') || 0)
  const sunSize = noSun ? 0 : grow(innerN, 11, 21)
  const sun = add({ id: 'sun', kind: 'sun', hidden: noSun, mode: sunInfo.mode, parent: null, size: sunSize, agent: snap.sunAgent, name: sunInfo.label, label: sunInfo.label, project: sunInfo.project, branch: null, x: 0, y: 0, orbitR: 0, T: 1, phase0: 0, count: innerN })

  // the sun project's agents orbit the sun directly (one worktree) or on one ring per worktree (D21)
  const sunPlan = OrbitSystem.planSystem(own.inner, sunSize + 8, near) // +8: clear of the sun's bloom, so the dots read
  addSystem(sun, sunPlan, sunInfo.project)

  // planets: every sidebar-visible project (D7, changed 2026-12-11), busy or idle, each on one of a few orbits round the star, the most
  // used inside (orbits.js). A project keeps its orbit and its place on it all day, busy or idle.
  // An idle one is small and dim and has no dots; a busy one grows with its agents.
  // The orbits are cut by the day's order over every project there is, so a scoreboard filter moves nobody either (an older worker sends no
  // order: then as listed).
  const all = S.raw || snap
  const ids = all.planets.map((p) => p.id)
  const today = all.orbits && all.orbits.order.length ? all.orbits : { order: ids, of: ids.length }
  const day = { of: today.of, order: [...new Set([...today.order, ...ids])] } // every planet the snapshot has is drawn, named in the order or not
  const wide = S.w >= ORBITS_3
  const R = S.railOn ? SEAT_R : SEAT_R * NO_RIM
  const sunOut = noSun ? 0 : Math.max(starR(1) / S.sx, sunPlan.outerR + SUN_ROOM)
  const orbits = OrbitOrbits.plan({ order: day.order, of: day.of, wide, inner: noSun ? 0 : Math.min(INNER_MAX, (sunOut + SYSTEM_ROOM) / R) })
  const grown = grownBy()
  own.planets.forEach((p) => {
    const agents = p.moons.reduce((s, m) => s + m.agents.length, 0) + (own.extra.get('p:' + p.id) || 0)
    const idle = !p.live
    const size = grown * (idle ? IDLE_SIZE : grow(agents, PLANET_MIN, PLANET_MAX))
    const { ring, u } = orbits.at.get(p.id)
    const { rx, ry, T } = orbits.rings[ring]
    const look = SKY.look(OrbitLook.planetLook(p.id)) // colours, pattern, tilt and spin from a hash of the project id (look.js)
    const planet = add({ id: 'p:' + p.id, kind: 'planet', parent: sun, size, name: p.name, idle, rank: day.order.indexOf(p.id), look, color: look.base, pid: p.id, count: agents, orbit: ring, orbitR: rx * R, orbitRy: ry * R, T, u, x: 0, y: 0 })
    // a live planet with no agent plans no dot and no ring: it is drawn live-but-quiet (rule 4)
    const plan = OrbitSystem.planSystem(p.moons, size, near)
    planet.outerR = plan.outerR
    addSystem(planet, plan, p.name)
  })

  // Orca bots (the `bots` setting): stations and satellites on one ring outside the planets' orbits. snap.bots is
  // missing while the worker and the panel are on different versions, and empty when the setting is off: then nothing is added.
  // Every bot keeps a seat (docs/DESIGN.md, "Where bots sit"), bound or not, and the seats are dealt over every bot there is, so
  // a scoreboard filter leaves those it shows where they were.
  const botPlan = OrbitBots.planBots((S.raw || snap).bots, REACH, hash)
  const botById = new Map((snap.bots || []).map((x) => [x.id, x]))
  // Its seat is orbitR and phase0 below; every seat turns with one period, RIM_T, so they stay evenly spaced. place() puts it there each frame.
  for (const it of botPlan.items) {
    const bot = botById.get(it.id)
    if (!bot) continue // a filter hides it: its seat stays empty
    add({ id: 'bot:' + it.id, kind: 'bot', parent: sun, size: it.hit, hit0: it.hit, botSize: it.size, scale: OrbitBots.RIM_SCALE, bot, name: bot.name, orbitR: it.orbitR, T: OrbitBots.RIM_T, phase0: (it.slot / it.n) * TAU + 0.6, x: 0, y: 0 })
  }
  const drawn = (id) => {
    const at = id === 'sun' ? (noSun ? null : sun) : S.byId.get(id)
    return !!at && (at.kind === 'planet' || at.kind === 'sun')
  }
  // stuck workers: working with no progress for the gear's "Stuck after" (rail.js quietOf), judged when a snapshot lands
  // and again each STUCK_TICK_MS (a worker can go quiet with no new snapshot)
  const now = Date.now()
  const after = stuckAfterMs(snap)
  // each bot's marks in its seat, and each planet's: every worker is a diamond in both places (bots.js seatOf, crewSpots)
  const markOf = (w) => (NEED.worker(w) ? 'need' : w.state === 'done' || w.state === 'finished' ? (w.outcome === 'failed' ? 'failed' : null) : Number.isFinite(w.progressAt) && OrbitRail.quietOf(w, now, after, NEED) !== null ? 'stuck' : 'working')
  S.markOf = markOf // the hover card says the same of each worker (workerLine)
  S.seats = new Map((snap.bots || []).map((x) => ['bot:' + x.id, OrbitBots.seatOf(x, markOf)]))
  const kindsAt = new Map()
  for (const w of (snap.bots || []).flatMap((x) => (Array.isArray(x.astronauts) ? x.astronauts : []))) if (drawn(w.planet)) kindsAt.set(w.planet, [...(kindsAt.get(w.planet) || []), markOf(w)])
  S.crew = new Map([...kindsAt].map(([id, kinds]) => [id, OrbitBots.marksFor(kinds)]).filter(([, m]) => m.length))
  const cardsOf = (bots) => OrbitRail.cards(bots, (id) => (drawn(id) ? (id === 'sun' ? sun.name || 'the sun' : S.byId.get(id).name) : null), now, after, NEED)
  S.rail = cardsOf(snap.bots)
  // how many workers a filter leaves out of the list (renderRail says so)
  const rowsOf = (cs) => cs.reduce((n, c) => n + c.workers.length, 0)
  S.railHid = S.raw && snap !== S.raw ? rowsOf(cardsOf(S.raw.bots)) - rowsOf(S.rail) : 0
  S.stuck = OrbitRail.stuckBots(snap.bots, now, after, NEED)
  // to-do beads: a list finished less than 10 minutes ago is a small win, one still star by its planet (rail.js winStars)
  S.winLists = [
    ...(snap.inner || []).flatMap((m) => m.agents.map((a) => ({ planet: 'sun', todo: a.todo }))),
    ...(snap.planets || []).flatMap((p) => p.moons.flatMap((m) => m.agents.map((a) => ({ planet: 'p:' + p.id, todo: a.todo })))),
    ...(snap.bots || []).flatMap((x) => (Array.isArray(x.astronauts) ? x.astronauts : []).map((a) => ({ planet: a.planet, todo: a.todo })))
  ].filter((x) => x.todo && drawn(x.planet))
  S.stars = OrbitRail.winStars(S.winLists, now)

  // faint rings: the planets' own orbits round the sun, and the worktree rings added by addSystem
  const seen = new Set()
  for (const b of S.bodies) {
    if (b.kind !== 'planet') continue
    const key = b.parent.id + '|' + b.orbitR
    if (seen.has(key)) continue
    seen.add(key)
    S.rings.push({ id: 'o:' + b.id, kind: 'orbit', parent: b.parent, r: b.orbitR, ry: b.orbitRy })
  }
  S.rings.push(...wtRings)
  if (botPlan.ring) S.rings.push({ id: 'o:bots', kind: 'orbit', parent: sun, r: botPlan.ring.r, ry: botPlan.ring.r })

  // constellation links: the agents of one project (the sun's system counts as one), in order
  S.links = []
  const sysOf = (root) => S.bodies.filter((b) => b.kind === 'moonlet' && rootOf(b) === root)
  for (const root of [sun, ...S.bodies.filter((b) => b.kind === 'planet')]) {
    const list = sysOf(root)
    for (let i = 0; i < list.length - 1; i++) S.links.push([list[i], list[i + 1], root])
  }
  announce(snap)
}
function rootOf(b) {
  // the planet a moonlet belongs to, or the sun for the sun project's own agents
  for (let p = b; p; p = p.parent) if (p.kind === 'planet') return p
  return S.byId.get('sun')
}

// ---------------------------------------------------------------- frame

// A planet's angle on its orbit at clock t: every planet of one orbit goes at one speed by the distance it covers, so they stay evenly spread
// however tall or wide the sky is (orbits.js).
const planetAngle = (b, t) => OrbitOrbits.angleAt((b.orbitRy * S.sy * OrbitTilt.project(0, 1, S.tilt).y) / (b.orbitR * S.sx), b.u + (S.reduced ? 0 : t / b.T))
// How much a planet's own system is stretched up and down against the sky's plane, so its agents go round it in a circle (or close to it),
// clear of the planet, however tall or wide the sky is.
const ROUND_MIN = 0.85
const roundY = () => {
  const sky = (S.sy * OrbitTilt.project(0, 1, S.tilt).y) / S.sx
  return clamp(sky, ROUND_MIN, 1) / sky
}
// Where every agent's dot is at clock t, given where the bodies are (at(id) -> { x, y } in world units): on its orbit round its planet or the
// sun; but a planet with a bot's workers by it has its own agents across from their diamonds (crew: planet id -> the diamonds' angle on
// screen), so a person's sessions and a bot's crew never mix: they fan over at most AWAY_SPAN there, each on its own orbit radius (its worktree ring, if any), with a slow sway under full motion.
// The frame (place) and the layout pass (runPass) both ask this, so the pass knows where a dot will be drawn.
const AWAY_SPAN = Math.PI * 0.8
function agentSpots(t, at, crew) {
  const out = new Map()
  const ry = roundY()
  const groups = new Map()
  for (const b of S.bodies) {
    if (b.kind !== 'moonlet') continue
    if (crew.has(b.parent.id)) {
      if (!groups.has(b.parent.id)) groups.set(b.parent.id, [])
      groups.get(b.parent.id).push(b)
      continue
    }
    const p = at(b.parent.id)
    const ang = b.phase0 + (S.reduced ? 0 : (TAU * t) / b.T)
    out.set(b.id, { x: p.x + Math.cos(ang) * b.orbitR, y: p.y + Math.sin(ang) * b.orbitR * ry })
  }
  for (const [id, list] of groups) {
    const p = at(id)
    // the angle across from the diamonds, from the screen back to the plane
    const base = Math.atan2(-Math.sin(crew.get(id)) / (OrbitTilt.project(0, 1, S.tilt).y * S.sy * ry), -Math.cos(crew.get(id)) / S.sx)
    const n = list.length
    const span = Math.min(AWAY_SPAN, 0.6 * (n - 1))
    const sway = S.reduced ? 0 : 0.12 * Math.sin((TAU * t) / 40 + (hash(id) % 100) / 16)
    list.forEach((b, i) => {
      const a = base + sway + (n === 1 ? 0 : -span / 2 + (i * span) / (n - 1))
      out.set(b.id, { x: p.x + Math.cos(a) * b.orbitR, y: p.y + Math.sin(a) * b.orbitR * ry })
    })
  }
  return out
}
// How far an agent's mark reaches from its middle in px, its dot size px across the radius: the dot, a failed one's disc, or an amber one's
// ring (by day 5 px outside the dot, at night breathing to 11 px). The larger of the two skies, so a change of sky moves nothing.
const dotReach = (a, size) => (isNeed(a) ? Math.max(11.5, size * 1.1, size + 5.9) : isFailed(a) ? Math.max(5.5, size * 0.86) + 0.7 : Math.max(2.8, size) + 0.7)

// ---------------------------------------------------------------- the layout pass (layout.js)
// Where every labelled thing goes (planets, the diamonds by them, bot labels, planet names, the sun's name, the hover card) is decided
// together by one pass, OrbitLayout.solve, with one test: inside the panel, on nothing placed before it. It runs when the layout changes
// (a snapshot, the panel's size, the view angle, the label size, a hover, a zoom) and once per layout step
// (STEP_S of the sky's clock), never per frame, so nothing hops between spots from one frame to the next.
// Why a step and not a reserved orbit band: a planet sweeps its whole orbit, so reserving the band would keep every label off every orbit
// and leave nowhere to put one. Per step, the pass places everything at the step's start and checks each shape over the band it sweeps
// until the step's end, relative to every other moving shape (layout.js swept), so what fits at the start fits at every frame of the
// step, and a label changes spot at most once a step. Between two runs a frame only moves things: each planet goes along the straight
// line between its places at the step's two ends (over one second an orbit's arc is within a hundredth of a px of that line), and every
// bot and label keeps its offset from what it is anchored to.
const STEP_S = 1
const LABEL_GAP = 2 // px a label keeps off everything else
const NAME_ROOM = [20, 17, 14, 11, 8, 5] // px a planet's name keeps off its neighbours, with their names, dots and diamonds: the most it has a spot for
const NAME_GOOD = 2 // the step of NAME_ROOM (14 px) at which a name stays where it is
const NAME_HOP = 6 // px a name's offset changes in one step before it counts as a move and not a slide along the panel's edge
const NAME_BACK_S = 12 // seconds before a planet's name may go back to the spot it left, so it is never seen to hop to and fro
const FAR_ROWS = 1.6 // rows (of a bot label's height) its middle line may sit from its bot's drawing and still read as that bot's
const DOT_URGENT = 1000 // how bad it is to cover an amber or red dot, and a plain one, against 1 for anything else (layout.js weight)
const DOT_PLAIN = 0.02
const DOT_ROOM = 6 // px past the ring its agents are on that a planet keeps off the star: a dot, and a little sky
const STAR_CLEAR = 2.2 // star radii that names and labels keep off the star while they can, so none lies in its brightest light

// Where the planets are at clock t, in world units: each on its orbit, then the force field
// (field.js) keeps their keep-out circles apart, and off the rim seats and the star in the middle, which never move for them.
function bodiesAt(t, seats) {
  const at = new Map([['sun', { x: 0, y: 0 }]])
  const ang = (b) => b.phase0 + (S.reduced ? 0 : (TAU * t) / b.T)
  const planets = S.bodies.filter((b) => b.kind === 'planet')
  // how far a planet's system reaches: its agents' dots, and its bots' diamonds
  const reach = (b) => Math.max(b.outerR ? b.outerR + DOT_ROOM / S.sx : b.size, S.crew.has(b.id) ? OrbitBots.crewReach(S.crew.get(b.id), b.size * S.sx, crewPx(S.sx)) / S.sx : 0)
  const grown = grownBy()
  const pts = planets.map((b) => {
    const a = planetAngle(b, t)
    return { x: Math.cos(a) * b.orbitR, y: Math.sin(a) * b.orbitRy, r: b.size, out: Math.max(b.size + DOT_ROOM / S.sx, reach(b)), sys: reach(b) + SYS_ROOM * grown }
  })
  const rim = seats.map((b) => ({ x: Math.cos(ang(b)) * b.orbitR, y: Math.sin(ang(b)) * b.orbitR, r: b.wide / S.sx, fixed: true }))
  const ky = OrbitTilt.project(0, S.sy / S.sx, S.tilt).y // the field measures on screen, so its circles are circles
  const star = { x: 0, y: 0, r: starR(1) / S.sx, core: true }
  const all = [...pts, ...rim, star]
  const push = OrbitField.separate(all, { ky, center: { x: 0, y: 0 } })
  ;[...planets, ...seats].forEach((b, i) => at.set(b.id, { x: all[i].x + push[i].dx, y: all[i].y + push[i].dy }))
  return at
}

const CREW_ROOM = 12 // px of spare sky round a planet's diamonds when they take a new side
// Half a plain diamond's height by a planet, in px: about an agent's dot, never too small to tell its shape.
const crewPx = (u) => clamp(2.9 * u * 0.85, 4.4, 8)
// The run's inputs that are not the clock: when one changes, the pass runs again.
function passKey(k) {
  return [k, S.gen, S.w, S.h, S.sw, S.dl, S.sx, S.sy, S.cx, S.tilt, FONT_PLANET, FONT_SUN, FONT_BOT, S.hoverId, S.pinnedId, String(S.awayBox), (S.stars || []).map((s) => s.planet).join(), S.zoomId, S.reduced, S.scenery].join('|')
}

// A bot's label: its name while it is at work, else null (the amber ring, the star and the drawer say one waits). How long and what on are
// in the hover card and the rail.
function botLabelOf(b) {
  if (!S.seats.get(b.id).busy) return null
  return b.name.length > 18 ? b.name.slice(0, 17) + '…' : b.name
}

// One run of the pass for layout step k. Returns where each body is at the step's two ends, and where each label goes
// (a px offset from what it labels), for place() and render() to use until the next run.
function runPass(k, key) {
  const t0 = k * STEP_S
  const t1 = S.reduced ? t0 : t0 + STEP_S
  // a label's hold on its spot is for a sky that runs on: another size (a resize, the drawer) or a jump of the clock starts afresh
  const fitNow = [S.sx, S.sy, S.cx, S.zoomId, FONT_BOT].join('|')
  const starWas = S.passFit === fitNow && S.lay ? S.lay.stars : new Map() // a star keeps its spot while it is clear, so it does not hop
  const runsOn = !!S.lay && S.passFit === fitNow && Math.abs(t0 - S.lay.t0) <= 5 * STEP_S
  // where a label was from its bot or planet in the last run (a box's middle): it keeps that spot while it can (layout.js was)
  const labWas = runsOn ? S.lay.labs : new Map()
  const nameWas = runsOn ? S.lay.names : new Map()
  const wasAt = (o, x, y) => (o ? [x + o.ox, y + (o.mid == null ? o.oy : o.mid)] : undefined)
  S.passFit = fitNow
  const sun = S.byId.get('sun')
  const bots = S.bodies.filter((b) => b.kind === 'bot')
  const seatPx = (b) => b.botSize * OrbitBots.RIM_SCALE * S.sx
  for (const b of bots) b.wide = OrbitBots.seatReach(b.bot.kind, seatPx(b), S.seats.get(b.id), NEED.bot(b.bot)) // px round its seat that are its own
  const A0 = bodiesAt(t0, bots)
  const A1 = bodiesAt(t1, bots)
  const fy = OrbitTilt.project(0, 1, S.tilt).y
  // screen at the zoom kz (1: the whole sky). Bodies are placed on the whole sky, so a zoom never moves a planet's diamonds; labels are
  // placed at the zoom the camera is going to (a zoomed sky crops on purpose: no panel edge then).
  const zk = S.zoomId ? camTarget().k : 1
  const view = (kz) => (x, y) => [S.cx + x * S.sx * kz, S.h / 2 + y * fy * S.sy * kz]
  const moveOf = (to, id) => {
    const a = A0.get(id)
    const b = A1.get(id)
    const p = to(a.x, a.y)
    const q = to(b.x, b.y)
    return [q[0] - p[0], q[1] - p[1]]
  }
  const seatAt = (b, t) => {
    const a = b.phase0 + (S.reduced ? 0 : (TAU * t) / b.T)
    return { x: Math.cos(a) * b.orbitR, y: Math.sin(a) * b.orbitR }
  }
  for (const b of bots) {
    A0.set(b.id, seatAt(b, t0))
    A1.set(b.id, seatAt(b, t1))
  }
  const chrome = S.awayBox ? [{ b: S.awayBox, owner: 'chrome' }] : []
  const panel = [S.dl, 0, S.sw, S.h]
  // a bot's drawing at (x, y) px on the whole sky, as discs (bots.js seatParts: the hub or its ring, each wing, its diamonds), turned to the sun
  const sun1 = view(1)(0, 0)
  const solidOf = (b) => (x, y) => OrbitBots.seatParts(b.bot.kind, seatPx(b), S.seats.get(b.id), NEED.bot(b.bot), x, y, Math.atan2(sun1[1] - y, sun1[0] - x))
  // the bodies on their orbits and seats, as discs at the zoom kz
  const fixedAt = (kz) => {
    const to = view(kz)
    const out = []
    out.push({ c: [...to(0, 0), starR(kz)], owner: 'sun' }, { c: [...to(0, 0), starR(kz) * STAR_CLEAR], owner: 'sun', only: 'labels', weight: DOT_PLAIN })
    for (const b of S.bodies) {
      if (b.kind === 'planet') out.push({ c: [...to(A0.get(b.id).x, A0.get(b.id).y), b.size * S.sx * kz], v: moveOf(to, b.id), owner: b.id, group: b.id })
      else if (b.kind === 'bot') {
        const at = to(A0.get(b.id).x, A0.get(b.id).y)
        const v = moveOf(to, b.id)
        if (kz === 1) for (const q of solidOf(b)(...at)) out.push({ ...q, v, owner: b.id })
        else out.push({ c: [...at, b.wide * kz], v, owner: b.id })
      }
    }
    return out
  }

  // 1. What sits by a planet, on the whole sky.
  const to1 = view(1)
  const items = []
  // The bots' workers by each planet: on the side they were on while that is clear, so they seldom cross it; else on its right, then ever
  // wider turns both ways, first where there is CREW_ROOM to spare, so the next thing to pass does not move them again. A spot is a point
  // toward the middle of their arc: ROOMY px out when it asks for that room, CLOSE when not. Their owner is their planet: crewSpots keeps them off it.
  const [ROOMY, CLOSE] = [100, 50]
  const crewWas = runsOn ? S.lay.crew : new Map()
  const crewAt = (id, a, kz) => {
    const p = S.byId.get(id)
    const [x, y] = view(kz)(A0.get(id).x, A0.get(id).y)
    return OrbitBots.crewSpots(S.crew.get(id), x, y, p.kind === 'sun' ? starR(kz) : p.size * S.sx * kz, crewPx(S.sx * kz), a)
  }
  const CREW_TURNS = [0, ...Array.from({ length: 12 }, (_, i) => ((i + 1) * Math.PI) / 12).flatMap((a) => (a > 3.14 ? [a] : [a, -a]))]
  for (const id of S.crew.keys()) {
    const [x, y] = to1(A0.get(id).x, A0.get(id).y)
    const toward = (d) => (a) => [x + Math.cos(a) * d, y + Math.sin(a) * d]
    const spots = [...(crewWas.has(id) ? [toward(CLOSE)(crewWas.get(id))] : []), ...CREW_TURNS.map(toward(ROOMY))]
    items.push({ id: 'crew:' + id, owner: id, spots, more: CREW_TURNS.map(toward(CLOSE)), parts: (sx, sy) => crewAt(id, Math.atan2(sy - y, sx - x), 1).map((m) => ({ c: [m.x, m.y, m.r + (Math.hypot(sx - x, sy - y) > (ROOMY + CLOSE) / 2 ? CREW_ROOM : 0)] })), v: moveOf(to1, id), gap: LABEL_GAP })
  }
  const bodies = OrbitLayout.solve({ panel, fixed: [...fixedAt(1), ...chrome], items })
  const crew = new Map()
  for (const id of S.crew.keys()) {
    const r = bodies.get('crew:' + id)
    const [x, y] = to1(A0.get(id).x, A0.get(id).y)
    const a = Math.atan2(r.y - y, r.x - x)
    crew.set(id, crewWas.has(id) && Math.abs(Math.sin((a - crewWas.get(id)) / 2)) < 1e-6 ? crewWas.get(id) : a) // the very same number while it stays
  }

  // 2. Labels, at the zoom the camera goes to, over every body above: the sun's name, then each bot's label, then the planets' names
  // (busy ones first, then the rest in sorted order). A busy planet's name always shows; an idle one's only where it fits (hover shows it).
  const to = view(zk)
  const fixed = [...fixedAt(zk), ...chrome]
  for (const [id, a] of crew) for (const m of crewAt(id, a, zk)) fixed.push({ c: [m.x, m.y, m.r], v: moveOf(to, id), owner: 'crew:' + id, group: id })
  // the agents' dots: no name, label or line may cover one. When a crowded sidebar has no clear spot, a plain dot gives way first (DOT_PLAIN),
  // then another label or a planet, and an amber or red one never while anything else can (DOT_URGENT).
  const d0 = agentSpots(t0, (id) => A0.get(id), crew)
  const d1 = agentSpots(t1, (id) => A1.get(id), crew)
  for (const b of S.bodies) {
    if (b.kind !== 'moonlet') continue
    const p = to(d0.get(b.id).x, d0.get(b.id).y)
    const q = to(d1.get(b.id).x, d1.get(b.id).y)
    fixed.push({ c: [...p, dotReach(b.agent, b.size * S.sx * zk)], v: [q[0] - p[0], q[1] - p[1]], owner: b.id, group: b.parent.id, only: 'labels', dot: true, weight: isNeed(b.agent) || isFailed(b.agent) ? DOT_URGENT : DOT_PLAIN })
  }
  const labels = []
  const meta = new Map()
  const box = (w, h) => (x, y) => [{ b: [x - w / 2, y - h / 2, x + w / 2, y + h / 2] }]
  const lab = { panel: S.zoomId ? null : panel, edge: LABEL_EDGE, gap: LABEL_GAP, label: true }
  // a name's spots round a body at (x, y) of radius r: under it, above it, to its right, to its left; then slid half or a whole width
  // either way; then rows further down or up (the middles of a w x h box whose baseline is font - h / 2 below its middle)
  const nameSpots = (x, y, r, w, h, font) => {
    const under = y + r + 6 + h / 2
    const over = y - r - 4 - h / 2
    const side = y + font / 3 - (font - h / 2)
    const rows = [under, over, under + h + 4, over - h - 4, under + 2 * (h + 4), over - 2 * (h + 4)]
    return [[x, under], [x, over], [x + r + 6 + w / 2, side], [x - r - 6 - w / 2, side], ...rows.flatMap((yy, i) => (i < 2 ? [] : [[x, yy]]).concat([-w / 2, w / 2, -w, w].map((dx) => [x + dx, yy])))]
  }
  // when those leave no spot, or none with room to the neighbours (roomy): all the way round the body, then the same a row further out, and again
  const nameRound = (x, y, r, w, h) => [0, 1, 2, 3].flatMap((k) => Array.from({ length: 16 }, (_, i) => {
    const a = Math.PI / 2 + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * (TAU / 16) // from under it, turning out both ways
    return [x + Math.cos(a) * (r + 6 + w / 2 + k * h), y + Math.sin(a) * (r + 5 + h / 2 + k * (h + 4))]
  }))
  if (!sun.hidden) {
    g.font = '500 ' + FONT_SUN + 'px ' + SANS
    const w = g.measureText(sun.label).width
    const [x, y] = to(0, 0)
    const h = FONT_SUN + 4
    labels.push({ ...lab, rank: 0, id: 'name:sun', owner: 'sun', spots: nameSpots(x, y, starR(zk), w, h, FONT_SUN), parts: box(w, h) })
    meta.set('name:sun', { of: 'sun', at: [x, y], base: FONT_SUN - h / 2, label: sun.label })
  }
  for (const b of bots) {
    const txt = botLabelOf(b)
    if (!txt) continue
    g.font = '500 ' + FONT_BOT + 'px ' + SANS
    const ph = FONT_BOT + 9
    const [x, y] = to(A0.get(b.id).x, A0.get(b.id).y)
    const r = Math.max(b.hit0 * OrbitBots.RIM_SCALE * S.sx * 1.9, solidOf(b)(0, 0)[0].c[2]) * zk // clear of its hub and ring (the pass keeps it off the wings)
    // under the bot, above it, slid left or right, and rows further down or up
    const below = y + r + 2 + ph / 2
    const above = y - r - 2 - ph / 2
    // nearest first (a step sideways counts a little less than one down, as a wide name still reads as its bot's), under before over
    const ys = [0, 1, 2, 3, 4, 5].flatMap((i) => [below + i * (ph + 4), above - i * (ph + 4)])
    const near = ([sx, sy]) => Math.hypot((sx - x) * 0.6, sy - (sy > y ? below : above)) + (sy > y ? 0 : 0.5)
    const pw = g.measureText(txt).width + 4
    const spots = ys.flatMap((yy) => [0, -0.4, 0.4, -0.8, 0.8, -1.2, 1.2, -1.6, 1.6].map((dx) => [x + dx * pw, yy])).sort((p, q) => near(p) - near(q))
    // past FAR_ROWS from its bot's drawing a label no longer reads as that bot's: it gets a thin line to its bot
    const [x1, y1] = view(1)(A0.get(b.id).x, A0.get(b.id).y)
    const ofBot = solidOf(b)(x1, y1).map(({ c }) => ({ c: [x + (c[0] - x1) * zk, y + (c[1] - y1) * zk, c[2] * zk] }))
    labels.push({ ...lab, rank: 1, id: 'lab:' + b.id, spots, parts: box(pw, ph), v: moveOf(to, b.id), was: wasAt(labWas.get(b.id), x, y), near: { of: ofBot, px: (FAR_ROWS - 0.5) * ph, from: ofBot[0].c } })
    meta.set('lab:' + b.id, { of: b.id, at: [x, y], txt, pw, ph, r0: ofBot[0].c[2] })
  }
  g.font = '500 ' + FONT_PLANET + 'px ' + SANS
  const planetsByPrio = S.bodies.filter((b) => b.kind === 'planet').sort((p, q) => (q.idle ? 0 : 1) - (p.idle ? 0 : 1) || p.rank - q.rank)
  for (const b of planetsByPrio) {
    const label = b.name.length > 22 ? b.name.slice(0, 21) + '…' : b.name
    const w = g.measureText(label).width
    const h = FONT_PLANET + 4
    const [x, y] = to(A0.get(b.id).x, A0.get(b.id).y)
    const r = b.size * S.sx * zk
    const mid = FONT_PLANET - h / 2 // from the box's middle down to the baseline
    labels.push({ ...lab, rank: b.idle ? 3 : 2, id: 'name:' + b.id, spots: nameSpots(x, y, r, w, h, FONT_PLANET), more: nameRound(x, y, r, w, h), roomy: { of: b.id, px: NAME_ROOM, good: NAME_GOOD }, was: nameWas.has(b.id) && nameWas.get(b.id).shown ? wasAt(nameWas.get(b.id), x, y) : undefined, left: nameWas.has(b.id) && t0 - nameWas.get(b.id).since < NAME_BACK_S ? wasAt(nameWas.get(b.id).from, x, y) : undefined, near: { of: [{ c: [x, y, r] }], px: (FAR_ROWS - 0.5) * h, from: [x, y, r] }, parts: box(w, h), v: moveOf(to, b.id), optional: b.idle && b.id !== S.hoverId })
    meta.set('name:' + b.id, { of: b.id, at: [x, y], base: mid, label })
  }
  // a finished list's star, last and only where there is room: up and to the right of its planet, else round it, on no label, dot or body
  for (const st of S.stars || []) {
    const b = S.byId.get(st.planet)
    if (!b || b.hidden || !A0.has(b.id) && b !== sun) continue
    const [x, y] = b === sun ? to(0, 0) : to(A0.get(b.id).x, A0.get(b.id).y)
    const r = b === sun ? starR(zk) : b.size * S.sx * zk
    const was = starWas.get(st.planet)
    const spots = [...(was ? [[x + was[0], y + was[1]]] : []), [x + r * 0.95 + 4, y - r * 1.05 - 4]]
    for (const out of [8, 16, 26]) for (let i = 0; i < 16; i++) {
      const a = -Math.PI / 4 + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * (TAU / 16) // from the same corner, turning out both ways
      spots.push([x + Math.cos(a) * (r + out), y + Math.sin(a) * (r + out)])
    }
    labels.push({ ...lab, gap: 1, rank: 4, last: true, id: 'star:' + st.planet, spots, parts: (sx, sy) => [{ c: [sx, sy, STAR_R] }], v: b === sun ? [0, 0] : moveOf(to, b.id), optional: true })
    meta.set('star:' + st.planet, { of: st.planet, at: [x, y] })
  }
  const placed = OrbitLayout.solve({ panel: lab.panel, fixed, items: labels })
  // each label as an offset from what it labels: the box's middle for a bot's, the text's baseline for a name
  const labs = new Map()
  const names = new Map()
  const stars = new Map()
  for (const [id, r] of placed) {
    const m = meta.get(id)
    if (id.startsWith('star:')) {
      if (r.shown) stars.set(m.of, [r.x - m.at[0], r.y - m.at[1]])
      continue
    }
    if (id.startsWith('lab:')) labs.set(m.of, { txt: m.txt, pw: m.pw, ph: m.ph, ox: r.x - m.at[0], oy: r.y - m.at[1], lead: r.far ? m.r0 : 0 })
    else {
      const q = nameWas.get(m.of)
      const same = q && q.shown === r.shown && Math.hypot(q.ox - (r.x - m.at[0]), q.mid - (r.y - m.at[1])) < NAME_HOP
      names.set(m.of, { since: same ? q.since : q ? t0 : -Infinity, from: same ? q.from : q && { ox: q.ox, oy: q.oy, mid: q.mid }, label: m.label, shown: r.shown, lead: r.far, pw: r.shown ? r.parts[0].b[2] - r.parts[0].b[0] : 0, ph: r.shown ? r.parts[0].b[3] - r.parts[0].b[1] : 0, mid: r.y - m.at[1], ox: r.x - m.at[0], oy: r.y + m.base - m.at[1] })
    }
  }
  // misses: what found no spot that fits (it took the one that lands least, or an idle name is not shown); tests and dev checks read it
  const misses = [...bodies, ...placed].filter(([, r]) => !r.clear).map(([id, r]) => id + (r.shown ? '' : ' (hidden)'))
  return { key, k, t0, A0, A1, labs, names, stars, crew, misses }
}

// Every body's place for this clock: the pass's last run for this step (runPass), moved along by the clock. The sun stays the fixed
// center (D17). A bot turns with its seat.
function place() {
  const k = S.reduced ? 0 : Math.floor(S.t / STEP_S)
  const key = passKey(k)
  if (!S.lay || S.lay.key !== key) S.lay = runPass(k, key)
  const L = S.lay
  const f = S.reduced ? 0 : clamp((S.t - L.t0) / STEP_S, 0, 1)
  const lerp = (id) => {
    const a = L.A0.get(id)
    const b = L.A1.get(id)
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }
  }
  for (const b of S.bodies) if (b.kind === 'planet') Object.assign(b, lerp(b.id))
  for (const b of S.bodies) {
    if (b.kind !== 'bot') continue
    const ang = b.phase0 + (S.reduced ? 0 : (TAU * S.t) / b.T)
    b.x = Math.cos(ang) * b.orbitR
    b.y = Math.sin(ang) * b.orbitR
    b.size = b.hit0 * b.scale
  }
  for (const [id, p] of agentSpots(S.t, (k) => S.byId.get(k), L.crew)) Object.assign(S.byId.get(id), p)
}

function opacityOf(b, now) {
  if (b.kind === 'moonlet') {
    const a = b.agent
    return a.state === 'done' ? clamp(1 - (now - a.since) / DONE_FADE_MS, 0.12, 1) : 1
  }
  if (b.kind === 'ring') {
    // a worktree ring fades with its agents
    let m = 0
    for (const c of S.bodies) if (c.ring === b) m = Math.max(m, opacityOf(c, now))
    return m || 1
  }
  return 1
}

function inSystem(b, root) {
  for (let p = b; p; p = p.parent) if (p === root) return true
  return b.id === 'sun'
}

// A frame is asked of requestAnimationFrame, which a hidden page never runs: Orca's headless `plugin shot` captures the panel in a hidden
// window, so the DOM header filled in but the canvas stayed empty sky (with apply's first resize(), which the ResizeObserver never gave). If no frame has run WAKE_MS after a kick, a timer draws one
// (timers still run, throttled, in a hidden page). A visible panel's frame always comes first, so the timer then does nothing.
// calm: nobody is waiting for it (a snapshot), so a slow sky that is due within 1 / SLOW_FPS anyway keeps its pace.
const WAKE_MS = 200
function kick(calm) {
  const asked = performance.now()
  if (S.nap && !calm) {
    endNap()
    S.raf = requestAnimationFrame(frame)
  } else if (!S.raf && !S.nap) {
    S.last = 0
    S.raf = requestAnimationFrame(frame)
  }
  if (!calm) S.due = 0
  setTimeout(() => {
    if (S.ranAt >= asked) return
    if (S.raf) cancelAnimationFrame(S.raf)
    S.raf = 0
    S.due = 0
    S.lastDraw = 0 // past the frame cap: this frame must draw
    frame(performance.now())
  }, WAKE_MS)
}

function endNap() {
  clearTimeout(S.nap)
  S.nap = 0
}
/** Asks for the next slow drawing. A timer sleeps until just before it is due, so the page does not wake for the refreshes between. */
const NAP_EARLY = 12 // ms: less than one refresh at 60 Hz
function napOn(ts) {
  S.due = ts + 1000 / SLOW_FPS
  S.nap = setTimeout(() => {
    S.nap = 0
    S.raf = requestAnimationFrame(frame)
  }, S.due - NAP_EARLY - performance.now())
}

function frame(ts) {
  S.raf = 0
  endNap()
  if (!S.snap || !S.w) return // nothing laid out yet
  const target = camTarget()
  const moving = Math.abs(target.k - S.cam.k) > 0.001 || Math.abs(target.x - S.cam.x) > 0.01 || Math.abs(target.y - S.cam.y) > 0.01
  // Full motion draws at FPS while something quick moves, else at SLOW_FPS; a still frame draws only while something changed.
  if (!S.reduced && S.lastDraw && (ts - S.lastDraw < 1000 / FPS - 3 || ts < S.due - 3)) {
    S.raf = requestAnimationFrame(frame)
    return
  }
  const dt = S.last ? Math.max(0, Math.min(0.1, (ts - S.last) / 1000)) : 0
  S.last = ts
  S.lastDraw = ts
  S.ranAt = performance.now() // a frame that draws (one held back by the frame cap does not count for kick's wake timer)
  S.dt = dt
  S.due = 0
  S.quick = S.fast
  if (moving) S.quick = true
  const t0 = performance.now()
  S.perf.ballT = 0
  const frozen = S.hoverId || S.pinnedId
  if (!S.reduced && !frozen && S.clock == null) S.t += dt
  place()
  lightUp(dt)

  const c = S.cam
  const a = S.reduced ? 1 : 1 - Math.exp(-dt * 5)
  c.x += (target.x - c.x) * a
  c.y += (target.y - c.y) * a
  c.k += (target.k - c.k) * a

  render(performance.now() / 1000)
  const P = S.perf
  P.ball[P.n % 150] = P.ballT
  P.ring[P.n++ % 150] = performance.now() - t0

  if (S.reduced) {
    if (moving) S.raf = requestAnimationFrame(frame)
  } else if (S.quick) {
    S.raf = requestAnimationFrame(frame)
  } else napOn(ts)
  if (S.hoverId || S.pinnedId || S.starFocus) placeCard()
}

// Whose workers are these: hovering or pinning a bot with workers out lights it, the planets they work on (with their diamonds) and their
// rail rows; the rest of the sky dims as a zoom dims it (DIM), what waits on you no lower than DIM_NEED, the star not at all. A bot with
// none out has nothing to point at, so nothing dims. It eases, or jumps under reduced motion (and for a held hover: a screenshot has one frame).
const DIM = 0.25
const DIM_NEED = 0.5
const LIT_RATE = 10 // per second
function spotBot() {
  const b = S.byId.get(S.pinnedId || S.hoverId)
  return b && b.kind === 'bot' && S.seats.get(b.id).marks.length ? b : null
}
const litPlanets = (bot) => (Array.isArray(bot.bot.astronauts) ? bot.bot.astronauts : []).filter(S.markOf).map((w) => w.planet)
function lightUp(dt) {
  const bot = spotBot()
  const on = bot && new Set([bot.id, ...litPlanets(bot)])
  const k = S.reduced || S.hold ? 1 : 1 - Math.exp(-dt * LIT_RATE)
  const was = S.lit
  S.lit = new Map()
  const ease = (id, to) => {
    const v = was.has(id) ? was.get(id) + (to - was.get(id)) * k : to
    if (Math.abs(to - v) > 0.01) S.quick = true
    S.lit.set(id, v)
  }
  for (const b of S.bodies) {
    const mine = !on || on.has(b.kind === 'bot' ? b.id : rootOf(b).id)
    const waits = b.kind === 'bot' ? NEED.bot(b.bot) : b.kind === 'moonlet' && isNeed(b.agent)
    ease(b.id, mine || b.kind === 'sun' ? 1 : waits ? DIM_NEED : DIM)
    if (b.kind === 'planet' || b.kind === 'sun') ease('crew:' + b.id, mine ? 1 : DIM)
  }
  if (S.litBot !== (bot ? bot.bot.id : null)) lightRail()
}
// How strongly a body is drawn: a zoom dims what is outside its system, a hovered bot what is not its own.
const zoomDim = (b) => (S.zoomId && S.byId.has(S.zoomId) && !inSystem(b, S.byId.get(S.zoomId)) ? DIM : 1)
const dimOf = (b) => zoomDim(b) * (S.lit.has(b.id) ? S.lit.get(b.id) : 1)
const crewDim = (p, kind) => zoomDim(p) * Math.max(kind === 'need' ? DIM_NEED : 0, S.lit.has('crew:' + p.id) ? S.lit.get('crew:' + p.id) : 1)

function camTarget() {
  const z = S.zoomId && S.byId.get(S.zoomId)
  return z ? { x: z.x, y: z.y, k: z.kind === 'planet' && z.count > 0 ? 3.2 : 2.4 } : { x: 0, y: 0, k: 1 }
}

// A name on the open sky, in the font set. At night over a soft shadow (strength shadeA), so it reads over stars; by day in a thin halo of
// sky, so it reads over an orbit line or a cloud.
function skyText(txt, x, y, col, a, shadeA) {
  if (SKY.halo) {
    g.lineJoin = 'round'
    g.lineWidth = 4
    g.strokeStyle = rgba(SKY.halo, SKY.halo[3] * a)
    g.strokeText(txt, x, y)
  } else {
    g.fillStyle = 'rgba(4,7,16,' + shadeA + ')'
    g.fillText(txt, x + 0.8, y + 0.8)
  }
  g.fillStyle = rgba(col, a)
  g.fillText(txt, x, y)
}

function drift(t, amp, per, ph) {
  return S.reduced ? 0 : amp * Math.sin((TAU * t) / per + ph)
}

function render(t) {
  const W = S.w
  const H = S.h
  const z = S.zoomId && S.byId.get(S.zoomId)
  const now = Date.now()
  const still = S.reduced
  const u = (sxOf() / 1.49) // px scale relative to the mockup's 500 px canvas
  g.clearRect(0, 0, W, H)
  g.globalAlpha = 1
  g.globalCompositeOperation = 'source-over'
  if (back) {
    g.drawImage(back.bg, -80 + drift(t, 10, 160, 0), -80 + drift(t, 8, 190, 2), W + 160, H + 160)
    g.drawImage(back.far, -14 + drift(t, 6, 150, 0), -14 + drift(t, 4, 170, 1), W + 28, H + 28)
    g.drawImage(back.mid, -30 + drift(t, 14, 150, 1), -30 + drift(t, 9, 170, 0), W + 60, H + 60)
    if (S.scenery) {
      OrbitScenery.twinkle({ g, make: makeCanvas, dpr: S.dpr, stars: back.twinkle, kx: (W + 60) / (back.w + 60), ky: (H + 60) / (back.h + 60), dx: -30 + drift(t, 14, 150, 1), dy: -30 + drift(t, 9, 170, 0), t, still: S.reduced })
      const m = S.reduced ? null : OrbitScenery.meteorAt(S.clock != null ? S.clock : t, W, H, hash) // a held clock (screenshots) holds it too
      if (m) {
        S.quick = true
        OrbitScenery.meteor(g, m)
      }
    }
  }
  const pulse = still ? 0.6 : 0.5 + 0.5 * Math.sin((TAU * t) / 5)
  const breathe = still ? 0 : Math.sin((TAU * t) / 10)
  const dimmed = dimOf

  const sun = S.byId.get('sun')
  const sx0 = scrX(sun.x)
  const sy0 = scrY(sun.y)

  // faint orbits
  g.lineWidth = 1
  for (const r of S.rings) {
    if (r.kind === 'ring') {
      // a worktree ring (D21): faint, fades with its agents, brightens while it or one of its agents is hovered or pinned
      const hot = S.hoverId === r.id || S.pinnedId === r.id || [S.hoverId, S.pinnedId].some((id) => id && S.byId.get(id) && S.byId.get(id).ring === r)
      g.strokeStyle = rgba(COL.line, (hot ? SKY.ring.treeHot : SKY.ring.tree) * opacityOf(r, now) * dimmed(r.parent))
      g.lineWidth = hot ? 1.2 : 1
    } else {
      g.strokeStyle = rgba(COL.line, SKY.ring.orbit)
      g.lineWidth = 1
    }
    ell(scrX(r.parent.x), scrY(r.parent.y), r.r * sxOf(), ringRy(r))
    g.stroke()
  }
  if (S.scenery) {
    // an asteroid belt between two planet orbits, and a soft trail behind each busy planet, both on the plane
    const onOrbit = S.bodies.filter((b) => b.kind === 'planet')
    const bt = OrbitScenery.beltOf(onOrbit.map((b) => b.orbitR))
    const by = OrbitScenery.beltOf(onOrbit.map((b) => b.orbitRy)) // an orbit has a height of its own
    const flat = bt && by ? ryOf(by.r) / (bt.r * sxOf()) : Infinity
    if (flat <= BELT_TALL) OrbitScenery.belt({ g, make: makeCanvas, dpr: S.dpr, cx: sx0, cy: sy0, R: bt.r * sxOf(), W: Math.min(BELT_W, bt.w) * sxOf(), flat, t: S.t, still: S.reduced, alpha: z ? 0.35 : 1 })
    for (const b of S.bodies) {
      if (b.kind !== 'planet' || b.idle) continue
      OrbitScenery.trail({ g, make: makeCanvas, dpr: S.dpr, cx: sx0, cy: sy0, rx: b.orbitR * sxOf(), ry: ryOf(b.orbitRy), ang: planetAngle(b, S.t), col: b.color, alpha: dimmed(b) })
    }
  }
  g.lineWidth = 1

  // Draw order. Top-down: the sun, the links, then planets, agents and bots, each planet's name with it. At a view angle the plane
  // has a near and a far side: the links, then every body (the sun too) from far to near, then every name over all of them.
  const tilted = S.tilt > 0
  const bodies = S.bodies.filter((b) => b.kind !== 'sun')
  const drawBody = (b) => {
    if (b.kind === 'planet') {
      drawPlanet(b)
      if (!tilted) drawName(b)
    } else if (b.kind === 'moonlet') drawMoonlet(b)
    else if (b.kind === 'bot') drawBotBody(b)
    else if (b.kind === 'sun') drawSun()
  }

  // Labels: where the layout pass put them (runPass), each at its offset from what it labels this frame.
  const botLabs = new Map()
  S.botLabs = botLabs // where they went this frame (tests read it): x the name's middle, y its text's baseline
  for (const [id, L] of S.lay.labs) {
    const b = S.byId.get(id)
    const x = scrX(b.x) + L.ox
    const y = scrY(b.y) + L.oy - L.ph / 2 + FONT_BOT + 2
    botLabs.set(id, { txt: L.txt, x, y, pw: L.pw, ph: L.ph, col: COL.lead, al: dimmed(b), lead: L.lead, bx: scrX(b.x), by: scrY(b.y) })
  }
  // Planet names: a busy planet's name always shows; an idle one's where the pass found it room
  for (const b of S.bodies) {
    if (b.kind !== 'planet') continue
    const N = S.lay.names.get(b.id)
    b.label = N.label
    b.lx = scrX(b.x) + N.ox
    b.ly = scrY(b.y) + N.oy
    // it fades in; a name the pass hid goes at once (fading out where it was, it would sit on what took its room)
    const dk = still ? 1 : 1 - Math.exp(-S.dt * 2.5)
    b.labA = !N.shown ? 0 : b.labA == null ? 1 : b.labA + (1 - b.labA) * dk
    if (N.shown && b.labA < 0.98) S.quick = true
  }
  // planets: atmosphere, then the lit ball turned toward the sun (the name is drawName)
  const drawPlanet = (b) => {
    const x = scrX(b.x)
    const y = scrY(b.y)
    const r = rpx(b.size)
    const al = dimmed(b) * (b.idle ? SKY.idleDim : 1)
    if (!SKY.ink) {
      g.globalCompositeOperation = 'lighter'
      putGlow(glow(Math.round(r * 1.9), b.color, b.idle ? 0.2 : 0.3), x, y, 1, al)
      g.globalCompositeOperation = 'source-over'
    }
    // each planet turns on its own axis, one turn in 100 s or slower (look.period); reduced motion draws it still, textured
    const spin = b.look.spin0 + (S.reduced ? 0 : (TAU * S.t) / b.look.period)
    const light = Math.atan2(sy0 - y, sx0 - x)
    const ring = S.scenery && b.look.ring ? { g, make: makeCanvas, dpr: S.dpr, id: b.pid, ring: b.look.ring, r, x, y, tilt: b.look.tilt, tones: { light: b.look.light, second: b.look.second }, alpha: al } : null
    if (ring) OrbitScenery.ring({ ...ring, front: false })
    if (S.scenery && !SKY.ink) OrbitScenery.air({ g, make: makeCanvas, dpr: S.dpr, x, y, r, col: b.look.light, light, alpha: al * (b.idle ? 0.6 : 0.85) })
    drawPlanetBall(b, r, x, y, light, spin, al)
    if (ring) OrbitScenery.ring({ ...ring, front: true })
  }
  const drawName = (b) => {
    const la = dimmed(b) * b.labA * (b.idle ? SKY.idleName : 1)
    if (la < 0.02) return
    g.font = '500 ' + FONT_PLANET + 'px ' + SANS
    g.textAlign = 'center'
    g.textBaseline = 'alphabetic'
    skyText(b.label, b.lx, b.ly, SKY.ink && b.idle ? COL.fg2 : COL.fg1, SKY.nameA * la, 0.55 * la)
  }
  // a parent's subagents: tiny moons on a faint ring of radius r px round x, y (see SUB_T)
  const drawSubs = (x, y, r, subs, al, seed) => {
    if (!subs || !subs.length) return
    const list = subs.slice(0, SUB_MAX_DRAWN)
    const n = list.length
    g.strokeStyle = rgba(COL.fg1, 0.4 * al) // a dashed ring: reads on the night sky and on the sun's bloom alike
    g.lineWidth = 1
    g.setLineDash([2, 3])
    g.beginPath()
    g.arc(x, y, r, 0, TAU)
    g.stroke()
    g.setLineDash([])
    const spin = still ? 0 : (TAU * S.t) / SUB_T
    list.forEach((sub, i) => {
      const ang = spin + seed + (i / n) * TAU
      const px = x + Math.cos(ang) * r
      const py = y + Math.sin(ang) * r
      const done = sub.state === 'finished'
      const fa = done ? Math.max(0, 1 - (now - sub.since) / SUB_FADE_MS) : 1
      if (fa <= 0) return
      const col = done ? COL.grn : sub.kind === 'worker' ? COL.lilac : COL.cyan
      if (SKY.ink) return daySpeck(px, py, done, al * fa)
      g.globalCompositeOperation = 'lighter'
      putGlow(glow(8, col, 0.8), px, py, 1, (done ? 0.45 : 0.75 + (still ? 0 : 0.2 * pulse)) * al * fa)
      g.globalCompositeOperation = 'source-over'
      g.fillStyle = rgba(mixc(col, [255, 255, 255], done ? 0.3 : 0.6), al * fa)
      g.strokeStyle = rgba([8, 12, 32], 0.85 * al * fa) // a dark rim, so a speck never melts into a bright glow behind it
      g.lineWidth = 1.2
      g.beginPath()
      g.arc(px, py, done ? 2 : 2.6, 0, TAU)
      g.fill()
      g.stroke()
    })
  }
  // by day a moon is a solid speck, and a finished one hollow, as the agents are
  const daySpeck = (x, y, done, al) => {
    g.beginPath()
    g.arc(x, y, done ? 2.4 : 2.6, 0, TAU)
    g.fillStyle = rgba(done ? COL.pill : COL.cyan, al)
    g.fill()
    g.strokeStyle = rgba(done ? COL.cyan : COL.pill, al)
    g.lineWidth = 1.2
    g.stroke()
  }
  // A failed agent, in both skies: a red disc with a cross, so it is told from a finished one by shape as well as colour.
  const failedDot = (b, x, y, al) => {
    const r = Math.max(5.5, rpx(b.size) * 0.86)
    g.fillStyle = rgba(COL.bad, al)
    g.beginPath()
    g.arc(x, y, r, 0, TAU)
    g.fill()
    const q = r * 0.4
    g.strokeStyle = rgba(COL.pill, al)
    g.lineWidth = Math.max(1.3, r * 0.26)
    g.lineCap = 'round'
    g.beginPath()
    g.moveTo(x - q, y - q)
    g.lineTo(x + q, y + q)
    g.moveTo(x + q, y - q)
    g.lineTo(x - q, y + q)
    g.stroke()
    g.lineCap = 'butt'
  }
  // Daylight's agent: its state by shape as well as colour. Working is a solid ink dot, waiting on you amber in a steady ring, done hollow,
  // failed failedDot's red disc with a cross. A thin white rim keeps a solid dot off the planet or line behind it. Nothing glows, breathes or hangs a curtain.
  const dayDot = (b, x, y, need, al) => {
    const a = b.agent
    if (isFailed(a)) return failedDot(b, x, y, al)
    const r = Math.max(2.8, rpx(b.size) * (need ? 1 : 0.86))
    if (need) steadyRing(x, y, r + 5, al)
    g.beginPath()
    g.arc(x, y, r, 0, TAU)
    const hollow = !need && a.state === 'done'
    g.fillStyle = rgba(need ? COL.hot : hollow ? COL.pill : COL.cyan, al)
    g.fill()
    g.strokeStyle = rgba(hollow ? COL.cyan : COL.pill, al)
    g.lineWidth = hollow ? 1.6 : 1.4
    g.stroke()
  }
  const steadyRing = (x, y, r, al) => {
    g.strokeStyle = rgba(COL.hot, al)
    g.lineWidth = 1.8
    g.beginPath()
    g.arc(x, y, r, 0, TAU)
    g.stroke()
  }
  // agents: small lit orbs; amber ones hang an aurora curtain; a finishing one throws a shooting star
  const drawMoonlet = (b) => {
    const a = b.agent
    const x = scrX(b.x)
    const y = scrY(b.y)
    const need = isNeed(a)
    const failed = isFailed(a)
    const col = need ? COL.hot : a.state === 'done' ? COL.grn : COL.cyan
    const al = opacityOf(b, now) * dimmed(b)
    if (SKY.ink) dayDot(b, x, y, need, al)
    else {
      g.globalCompositeOperation = 'lighter'
      const gl = need ? glow(30, COL.hot, 0.9) : failed ? glow(14, COL.bad, 0.85) : a.state === 'done' ? glow(14, COL.grn, 0.85) : glow(14, COL.cyan, 0.8)
      putGlow(gl, x, y, (need ? 0.8 + 0.4 * pulse : 1) * Math.max(0.8, u), need ? (0.5 + 0.4 * pulse) * al : 0.7 * al)
      g.globalCompositeOperation = 'source-over'
      if (need) {
        amber(x, y - 3, Math.max(1, u * 1.35), t, pulse, still, al)
        g.strokeStyle = rgba(COL.hot, (0.55 - pulse * 0.25) * al) // a soft ring that reads against the sun's bloom
        g.lineWidth = 1
        g.beginPath()
        g.arc(x, y, 6 + 5 * pulse, 0, TAU)
        g.stroke()
      }
      if (failed) failedDot(b, x, y, al)
      else {
        g.fillStyle = rgba(mixc(col, [255, 255, 255], 0.5), al)
        g.beginPath()
        g.arc(x, y, Math.max(2.2, rpx(b.size) * (need ? 1.1 : 1)), 0, TAU)
        g.fill()
      }
    }
    if (!still && a.state === 'done' && !failed && now - a.since < SHOT_MS) shootingStar(b, x, y, (now - a.since) / SHOT_MS, sx0, sy0)
    else if (a.state !== 'done') S.shots.delete(b.agent.key)
    drawSubs(x, y, Math.max(2.2, rpx(b.size)) + 5, a.subs, opacityOf(b, now) * dimmed(b), (hash(b.id) % 100) / 16)
  }
  // an Orca bot: a station (several chats) or a satellite (one chat), lit from the middle like the planets (bots.js)
  const drawBotBody = (b) => {
    const x = scrX(b.x)
    const y = scrY(b.y)
    const d = OrbitBots.drawBot(g, { seat: S.seats.get(b.id), x, y, u: sxOf() * b.scale, kind: b.bot.kind, state: b.bot.state, need: NEED.bot(b.bot), chats: b.bot.chats, alpha: dimmed(b), pulse, t: S.t, still, light: Math.atan2(sy0 - y, sx0 - x), make: makeCanvas, dpr: S.dpr })
    S.marksAt.push(...d.marks.map((m) => ({ where: b.id, ...m })))
    drawSubs(x, y, Math.max(10, rpx(b.size) * 1.25), OrbitBots.moonsIn(b.bot), dimmed(b), (hash(b.id) % 100) / 16) // its workers are diamonds, not moons
  }
  // the bots' workers by each planet, over every body and under every label
  S.marksAt = [] // every diamond this frame drew, at a bot or a planet (tests read it)
  const drawCrew = () => {
    for (const [id, a] of S.lay.crew) {
      const p = S.byId.get(id)
      for (const m of OrbitBots.crewSpots(S.crew.get(id), scrX(p.x), scrY(p.y), p.kind === 'sun' ? sr : rpx(p.size), crewPx(sxOf()), a)) {
        OrbitBots.drawMark(g, m.x, m.y, m, crewDim(p, m.kind))
        S.marksAt.push({ where: id, ...m })
      }
    }
  }
  // A bot at work carries its name, over every body, so nothing hides it, at any view angle. Placed by botLabs above.
  const drawBotLabel = (b) => {
    const L = botLabs.get(b.id)
    if (!L) return
    g.font = '500 ' + FONT_BOT + 'px ' + SANS
    g.textAlign = 'center'
    g.textBaseline = 'alphabetic'
    skyText(L.txt, L.x, L.y + 1, COL.fg1, SKY.botName * L.al, 0.55 * L.al)
  }
  // a label that had to sit away from its bot, or a name from its planet: a thin line from the body's edge to the nearest point of it, so
  // it is not read as a neighbour's; under every label
  const drawLead = (L) => {
    if (L.lead) {
      const top = L.y - FONT_BOT - 2
      const [x0, y0, x1, y1] = OrbitLayout.lead([L.bx, L.by, L.lead], [L.x - L.pw / 2, top, L.x + L.pw / 2, top + L.ph])
      g.strokeStyle = rgba(L.col, SKY.lead * L.al)
      g.lineWidth = 1
      g.beginPath()
      g.moveTo(x0, y0)
      g.lineTo(x1, y1)
      g.stroke()
    }
  }
  // thin links between the agents of one project; a finishing agent's link fades with it
  const drawLinks = () => {
    for (const [a, b, root] of S.links) {
      const f = Math.min(a.agent.state === 'done' ? opacityOf(a, now) : 1, b.agent.state === 'done' ? opacityOf(b, now) : 1)
      const col = root.kind === 'planet' && !SKY.ink ? root.color : COL.cyan
      g.strokeStyle = rgba(col, SKY.link * f * dimmed(a))
      g.lineWidth = 0.7
      g.beginPath()
      g.moveTo(scrX(a.x), scrY(a.y))
      g.lineTo(scrX(b.x), scrY(b.y))
      g.stroke()
    }
  }

  // The middle: the star, or the sun when one is set. Something waits: a ball of fire (fire.js) in its own light, with longer flames and
  // more light when one is old; the ball again with the count over every line that crosses the middle (drawCount). A zoomed sky does not
  // dim it then: it still says so. Nothing waits: the white-hot star in its wide light, or the sun with its bloom, core and long soft flare.
  const sr = starR()
  const waits = S.star.n > 0
  const fireState = !waits ? 'calm' : S.star.old ? 'old' : 'burn'
  const sa = waits ? 1 : dimmed(sun)
  const lightOut = (col, a, k) => {
    const lit = g.createRadialGradient(sx0, sy0, sr, sx0, sy0, sr * k)
    lit.addColorStop(0, rgba(col, a))
    lit.addColorStop(1, rgba(col, 0))
    g.fillStyle = lit
    g.fillRect(sx0 - sr * k, sy0 - sr * k, sr * 2 * k, sr * 2 * k)
  }
  const drawCount = () => {
    if (!waits) return
    g.drawImage(starFire(fireState).ball, sx0 - sr, sy0 - sr, sr * 2, sr * 2)
    const txt = String(S.star.n)
    g.font = '700 ' + Math.min(sr * 0.8, (sr * 2.3) / txt.length) + 'px ' + SANS // two digits fit at full size; three are smaller
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.lineJoin = 'round'
    g.lineWidth = sr * 0.14
    g.strokeStyle = STAR_EDGE
    g.strokeText(txt, sx0, sy0 + sr * 0.03)
    g.fillStyle = rgba(COL.starInk, 1)
    g.fillText(txt, sx0, sy0 + sr * 0.03)
    g.textBaseline = 'alphabetic'
  }
  const drawStar = () => {
    const fire = starFire(fireState)
    const R = sr * fire.reach
    lightOut(SKY.wait[fireState], SKY.wait[fireState][3] * sa, STAR.light[fireState])
    g.globalAlpha = sa
    g.drawImage(fire.all, sx0 - R, sy0 - R, R * 2, R * 2)
    g.globalAlpha = 1
  }
  const drawSun = () => {
    if (waits) {
      drawStar()
      if (sun.agent) drawSubs(sx0, sy0, sr * 1.35 + 6, sun.agent.subs, sa, 0)
      return
    }
    if (sun.hidden) return drawStar()
    if (SKY.ink) return drawDaySun()
    g.globalCompositeOperation = 'lighter'
    putGlow(glow(Math.round(sr * 13), COL.cyan, 0.34), sx0, sy0, 1 + 0.05 * breathe, 0.9 * sa)
    putGlow(glow(Math.round(sr * 5.5), [215, 246, 255], 0.75), sx0, sy0, 1 + 0.04 * breathe, sa)
    g.save()
    g.translate(sx0, sy0)
    g.scale(1, 0.055)
    putGlow(glow(Math.round(sr * 12), [190, 235, 255], 0.5), 0, 0, 1.5 + 0.06 * breathe, 0.55 * sa)
    g.restore()
    g.globalCompositeOperation = 'source-over'
    if (S.scenery) OrbitScenery.corona({ g, make: makeCanvas, dpr: S.dpr, x: sx0, y: sy0, sr, t: S.t, still, alpha: sa })
    const core = sunCore(sr)
    g.globalAlpha = sa
    g.drawImage(core, sx0 - sr, sy0 - sr, sr * 2, sr * 2)
    g.globalAlpha = 1
    if (sun.agent) drawSubs(sx0, sy0, sr * 1.35 + 6, sun.agent.subs, sa, 0)
  }

  // by day the sun is a white disc with a thin edge in its own bright haze
  const drawDaySun = () => {
    const R = sr * 4.2
    const haze = g.createRadialGradient(sx0, sy0, sr * 0.9, sx0, sy0, R)
    haze.addColorStop(0, rgba(COL.pill, 0.95 * sa))
    haze.addColorStop(1, rgba(COL.pill, 0))
    g.fillStyle = haze
    g.fillRect(sx0 - R, sy0 - R, 2 * R, 2 * R)
    g.globalAlpha = sa
    g.drawImage(sunCore(sr), sx0 - sr, sy0 - sr, sr * 2, sr * 2)
    g.globalAlpha = 1
    g.strokeStyle = rgba(COL.fg1, 0.35 * sa)
    g.lineWidth = 1.2
    g.beginPath()
    g.arc(sx0, sy0, sr, 0, TAU)
    g.stroke()
    if (sun.agent) drawSubs(sx0, sy0, sr * 1.35 + 6, sun.agent.subs, sa, 0)
  }

  if (!tilted) {
    drawSun()
    drawLinks()
    bodies.filter((b) => b.kind === 'planet').forEach(drawBody)
    for (const kind of ['moonlet', 'bot']) bodies.filter((b) => b.kind === kind).forEach(drawBody)
  } else {
    drawLinks()
    // the bodies far to near; a stable sort keeps the kind order (planet, agent, bot) among bodies at one depth
    const order = { sun: 0, planet: 1, moonlet: 2, bot: 3 }
    const list = S.bodies.filter((b) => b.kind in order).sort((p, q) => order[p.kind] - order[q.kind])
    list.map((b) => [b, depthOf(b)]).sort((p, q) => p[1] - q[1]).forEach(([b]) => drawBody(b))
    bodies.filter((b) => b.kind === 'planet').forEach(drawName)
  }
  drawCount()
  drawCrew()
  botLabs.forEach(drawLead)
  for (const b of bodies) {
    const N = b.kind === 'planet' && b.labA > 0.02 && S.lay.names.get(b.id)
    if (N && N.lead) drawLead({ lead: rpx(b.size), bx: scrX(b.x), by: scrY(b.y), x: b.lx, y: scrY(b.y) + N.mid - N.ph / 2 + FONT_BOT + 2, pw: N.pw, ph: N.ph, col: COL.fg2, al: dimmed(b) * b.labA })
  }
  bodies.filter((b) => b.kind === 'bot').forEach(drawBotLabel)
  drawWinStars(dimmed)

  if (!sun.hidden) {
    g.font = '500 ' + FONT_SUN + 'px ' + SANS
    g.textAlign = 'center'
    g.textBaseline = 'alphabetic'
    const sunTxt = sun.label
    const sunW = g.measureText(sunTxt).width
    const N = S.lay.names.get('sun')
    const sunX = sx0 + N.ox
    const sunY = sy0 + N.oy // its baseline
    if ((S.scenery || waits) && !SKY.ink) {
      // the corona, or the star's flames and light, reach under the name: a soft dark backing keeps it readable (the plain sky never needed one)
      const sh = glow(40, [3, 5, 12], 1)
      g.save()
      g.translate(sunX, sunY - FONT_SUN + FONT_SUN * 0.62)
      g.scale((sunW + 40) / 52, (FONT_SUN + 12) / 52) // the sprite's dense middle (about 52 of its 80 px) spans the name
      g.globalAlpha = sa
      g.drawImage(sh, -40, -40, 80, 80)
      g.restore()
      g.globalAlpha = 1
    }
    skyText(sunTxt, sunX, sunY, COL.fg1, SKY.sunName * sa, 0.6 * sa)
  }

  // hover and pinned ring
  const hit = S.byId.get(S.pinnedId || S.hoverId)
  if (hit && hit.kind !== 'ring') {
    g.strokeStyle = rgba(COL.pick, SKY.pick.a)
    g.lineWidth = SKY.pick.w
    g.beginPath()
    g.arc(scrX(hit.x), scrY(hit.y), Math.max(5, (hit.kind === 'sun' ? starR() : rpx(hit.size)) + 3, wornPx(hit) + 2), 0, TAU)
    g.stroke()
  }
  placeStar()
}
const STUCK_TICK_MS = 30 * 1000
const stuckAfterMs = (snap) => {
  const m = Number(snap && snap.settings && snap.settings.stuckAfter)
  return (Number.isFinite(m) && m > 0 ? m : 20) * 60 * 1000
}
const ell = (x, y, rx, ry) => {
  g.beginPath()
  g.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, TAU)
}
// The burning star's pictures (fire.js): the key pictures of its 8 s drift for one state, size and pixel ratio; the ones before are let go.
// They are painted at the smallest of STAR.made that is no smaller than the star at rest, and the copy fits it, so a zoom, a resize or a large
// sun never paints new ones each frame and the painting has a longest time. The sky does not matter: its light on the sky is drawn apart.
//   keys  LOOP.keys pictures, painted when the page is idle, STAR_SLICE ms at most for each frame drawn; the star is still until they are all there
//   all   what shows now, the ball and its flames, reach star radii to each side: two keys blended, made again at each step of the loop (15 a second, one for each slow drawing)
//   ball  the ball alone, for over the lines that cross the middle; none when calm
// A new state shows at once, painted at one px a px (a fifth of the time on a sharp screen), and is sharp a moment later.
const STAR_EDGE = 'rgba(255,236,190,.85)' // the pale outline of the count
const STAR_SLICE = 5 // ms
const whenIdle = window.requestIdleCallback ? (f) => requestIdleCallback(f, { timeout: 250 }) : (f) => setTimeout(f, 0)
let starSprite = null
function starFire(state) {
  const rest = starR(1)
  const r = STAR.made.find((v) => v >= rest - 0.01) || STAR.made[STAR.made.length - 1]
  const key = [state, r, S.dpr].join()
  if (!starSprite || starSprite.key !== key) {
    if (starSprite) for (const c of [starSprite.all, starSprite.ball, ...starSprite.keys]) if (c) c.width = 0 // its memory goes now, not when the page next cleans up
    const R = Math.round(r * S.dpr)
    const film = OrbitFire.film(R, state)
    const n = film.side
    starSprite = { key, R, film, all: makeCanvas(n, n), ball: state === 'calm' ? null : makeCanvas(2 * R, 2 * R), keys: [], reach: n / 2 / R, step: null, from: null, img: null, queued: false }
    const m = OrbitFire.side(r, state)
    const first = makeCanvas(m, m)
    const x = first.getContext('2d')
    const img = x.createImageData(m, m)
    OrbitFire.paint(r, state, img.data)
    x.putImageData(img, 0, 0)
    const w = (m * R) / r
    starSprite.all.getContext('2d').drawImage(first, (n - w) / 2, (n - w) / 2, w, w)
    starBall(starSprite)
  }
  starDrift(starSprite)
  return starSprite
}
function starBall(s) {
  if (!s.ball) return
  const y = s.ball.getContext('2d')
  y.globalCompositeOperation = 'copy'
  y.drawImage(s.all, s.R - s.film.side / 2, s.R - s.film.side / 2)
  y.globalCompositeOperation = 'destination-in'
  y.beginPath()
  y.arc(s.R, s.R, s.R, 0, TAU)
  y.fill()
}
/** Puts the loop's step for now into s.all, when it is another than the one there. */
function starDrift(s) {
  const still = S.reduced
  const whole = s.film.done === OrbitFire.LOOP.keys
  if (!whole) S.quick = true // it is painted a slice for each drawing
  if (!s.keys.length || (!whole && !still && !document.hidden)) starPaint(s)
  if (!s.keys.length) return
  if (still) s.from = null
  else if (whole && s.from == null) s.from = S.t - 0.5 / OrbitFire.LOOP.fps // it moves off from the still picture; half a step in, so a drawing a moment early or late never skips a step
  const at = OrbitFire.at(s.from == null ? 0 : S.t - s.from)
  if (at.step === s.step) return
  s.step = at.step
  const x = s.all.getContext('2d')
  x.clearRect(0, 0, s.film.side, s.film.side)
  x.globalCompositeOperation = 'lighter' // a and b add up to a whole
  x.globalAlpha = 1 - at.w
  x.drawImage(s.keys[at.a], 0, 0)
  if (at.w) {
    x.globalAlpha = at.w
    x.drawImage(s.keys[at.b], 0, 0)
  }
  x.globalAlpha = 1
  starBall(s)
}
/** Paints the next few rows of the next key when the page is idle. The first key goes on by itself: a still sky draws no next frame to ask. */
function starPaint(s) {
  if (s.queued) return
  s.queued = true
  whenIdle(() => {
    s.queued = false
    if (starSprite !== s) return
    const n = s.film.side
    if (!s.img) s.img = s.all.getContext('2d').createImageData(n, n)
    const end = performance.now() + STAR_SLICE
    if (s.film.work(s.img.data, () => performance.now() >= end)) {
      const c = makeCanvas(n, n)
      c.getContext('2d').putImageData(s.img, 0, 0)
      s.keys.push(c)
      if (s.film.done === OrbitFire.LOOP.keys) s.img = null
      if (s.keys.length === 1) kick()
    } else if (!s.keys.length) starPaint(s)
  })
}
let sunSprite = null
function sunCore(r) {
  const b = Math.max(8, Math.round(r / 2) * 2)
  if (sunSprite && sunSprite.b === b && sunSprite.sky === SKY.id) return sunSprite
  sunSprite = sprite(b * 2, b * 2, (x) => {
    const gr = x.createRadialGradient(b, b, 0, b, b, b - 1)
    gr.addColorStop(0, '#ffffff')
    gr.addColorStop(SKY.ink ? 0.72 : 0.5, SKY.ink ? '#ffffff' : '#e3f8ff')
    gr.addColorStop(1, SKY.ink ? '#e9eef6' : '#7fdcff')
    x.fillStyle = gr
    x.beginPath()
    x.arc(b, b, b - 1, 0, TAU)
    x.fill()
  })
  sunSprite.b = b
  sunSprite.sky = SKY.id
  return sunSprite
}
// The aurora curtain: about 28 gradient strips leaning and swaying above an agent that needs you.
// The aurora curtain hung from an agent that needs you: 28 thin strands that sway. Each strand fades out at its own top (its own
// gradient, 0 to -h): with one shared gradient to a fixed height, a short strand ended while still bright, and the strand tops made a
// hard stepped edge that read as a broken sprite (2026-12-16). Strands overlap a little, so no dark gaps stripe the curtain.
function amber(x, y, scale, t, pulse, still, alpha) {
  const al = alpha == null ? 1 : alpha
  g.save()
  g.globalCompositeOperation = 'lighter'
  g.translate(x, y)
  g.scale(scale, scale)
  for (let i = 0; i < 28; i++) {
    const w = still ? 0 : Math.sin(t * 0.8 + i * 0.3) + 0.6 * Math.sin(t * 0.5 + i * 0.5)
    const h = 36 + 16 * w + 8 * Math.sin(i * 0.38)
    const lean = still ? 0 : 4 * Math.sin(t * 0.6 + i * 0.25)
    const x0 = (i - 14) * 2.4
    const gr = g.createLinearGradient(0, 0, lean, -h)
    gr.addColorStop(0, 'rgba(255,196,120,.85)')
    gr.addColorStop(0.4, 'rgba(255,120,80,.38)')
    gr.addColorStop(1, 'rgba(185,154,255,0)')
    g.fillStyle = gr
    g.globalAlpha = Math.min(1, (0.42 + (still ? 0.08 : 0.12 * Math.sin(t * 0.7 + i * 0.5))) * (1 - Math.abs(i - 13.5) / 16) * al * 0.8)
    g.beginPath()
    g.moveTo(x0 - 1.7, 0)
    g.lineTo(x0 + 1.7, 0)
    g.lineTo(x0 + 2.4 + lean, -h)
    g.lineTo(x0 - 2.4 + lean, -h)
    g.fill()
  }
  g.restore()
}
// A shooting star leaves a finishing agent, away from the sun, for its first 3.5 s (not drawn under reduced motion).
function shootingStar(b, x, y, u, sx0, sy0) {
  S.quick = true
  let s0 = S.shots.get(b.agent.key)
  if (!s0) {
    s0 = [x, y]
    S.shots.set(b.agent.key, s0)
  }
  let dx = s0[0] - sx0
  let dy = s0[1] - sy0
  const L = Math.hypot(dx, dy) || 1
  dx /= L
  dy /= L
  const rx = dx * Math.cos(0.4) - dy * Math.sin(0.4)
  const ry = dx * Math.sin(0.4) + dy * Math.cos(0.4)
  const k = S.sx / 1.49
  const d = 210 * k * (1 - (1 - u) * (1 - u))
  const hx = s0[0] + rx * d
  const hy = s0[1] + ry * d
  const tl = 54 * k * (1 - u * 0.5)
  const lg = g.createLinearGradient(hx, hy, hx - rx * tl, hy - ry * tl)
  lg.addColorStop(0, rgba(SKY.shot.head, 0.95 * (1 - u)))
  lg.addColorStop(1, rgba(SKY.shot.tail, 0))
  g.strokeStyle = lg
  g.lineWidth = 2
  g.lineCap = 'round'
  g.beginPath()
  g.moveTo(hx, hy)
  g.lineTo(hx - rx * tl, hy - ry * tl)
  g.stroke()
  g.fillStyle = rgba(SKY.shot.tip, 1 - u)
  g.beginPath()
  g.arc(hx, hy, 1.9, 0, TAU)
  g.fill()
}

// ---------------------------------------------------------------- the small win's star (to-do beads, rail.js winStars)
// One still star, soft green, up and to the right of a planet (or the nearest spot round it that is on no label or bot: runPass) whose agent or worker finished its to-do list less than 10 minutes ago.
// It has no label (the sky gets no more words: the rail and the hover card say which list) and no motion of its own: no twinkle, no
// pulse, the same size and brightness at any clock; it rides with its planet like the planet's name. S.starAt: what the last frame drew,
// relative to the planet, for the tests.
const STAR_R = 6.5 // px
function drawWinStars(dimmed) {
  S.starAt = []
  for (const st of S.stars || []) {
    const b = st.planet === 'sun' ? S.byId.get('sun') : S.byId.get(st.planet)
    const at = S.lay.stars.get(st.planet)
    if (!b || b.hidden || !at) continue
    const [dx, dy] = at
    const sz = STAR_R
    const x = scrX(b.x) + dx
    const y = scrY(b.y) + dy
    const al = dimmed(b)
    g.fillStyle = rgba(COL.grn, 0.9 * al)
    g.beginPath()
    for (let i = 0; i < 8; i++) {
      const rr = i % 2 ? sz * 0.36 : sz
      const a = -Math.PI / 2 + (i * Math.PI) / 4
      if (i === 0) g.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr)
      else g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr)
    }
    g.closePath()
    g.fill()
    S.starAt.push({ planet: st.planet, dx, dy, sz, al })
  }
}

// ---------------------------------------------------------------- card

// ", 2 working" after the bot count in the status line (needs-you bots are in the "need you" count already)
function botBusy(bots) {
  const n = bots.filter((b) => b.state === 'working').length
  return n ? ', ' + n + ' working' : ''
}
function fmtClock(since) {
  return fmtSpan(Date.now() - since)
}
function fmtSpan(ms) {
  const s = Math.max(0, Math.floor(ms / 1000))
  if (s < 60) return s + 's'
  const m = Math.floor(s / 60)
  if (m < 60) return m + 'm'
  const h = Math.floor(m / 60)
  return h + 'h ' + (m % 60) + 'm'
}
const OUTCOME = { success: 'finished', failure: 'failed', cancellation: 'cancelled', superseded: 'superseded', interruption: 'interrupted', unconfirmed: 'finished, unconfirmed' }
const STATE_LABEL = { working: 'working', done: 'done' }

// The ticket an agent works on: the key from its title ("Testing · ABC-123"), else its branch or worktree,
// plus the words after the key in the branch ("ABC-477_complete-form" -> "ABC-477 complete form"). The tracker's summary is not read here.
// A key with one digit ("UTF-8", "GPT-4") counts only in the branch name, where a ticket key is the usual reason for it.
const STORY_KEY = /(?<![A-Za-z0-9])[A-Z][A-Z0-9]{1,9}-\d+(?!\d)/g
function storyOf(a, b) {
  for (const src of [a && a.title, b.branch, b.worktree, a && a.task]) {
    if (!src) continue
    const m = [...String(src).matchAll(STORY_KEY)].find((x) => src === b.branch || /-\d{2,}$/.test(x[0]))
    if (!m) continue
    const after = String(src).slice(m.index + m[0].length).replace(/^[\s_\-:·]+/, '')
    const slug = src === (a && a.title) || src === (a && a.task) ? '' : after.split('/')[0].replace(/[_-]+/g, ' ').trim()
    return slug ? m[0] + ' ' + slug : m[0]
  }
  return null
}

// The history (src/history.ts) in one line for the rail's foot, the sun's card and the gear: "12 finished today, 340 since Dec 22", '' with nothing
// recorded. The worker's `today` is of its own day: past midnight, until a new snapshot comes, none finished today.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
function historyLine(h) {
  if (!h || !h.total) return ''
  const d = new Date(Date.now())
  const day = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
  const today = h.day === day ? h.today : 0
  if (today === h.total) return today + ' finished today'
  const [y, m, n] = h.since.split('-').map(Number)
  const since = 'since ' + MONTHS[m - 1] + ' ' + n + (y === d.getFullYear() ? '' : ', ' + y)
  return today ? today + ' finished today, ' + h.total + ' ' + since : h.total + ' finished ' + since
}

// The bots a project is home to, by name: said in the planet's card and on the project's rail card.
const homeOf = (id) => (S.railOn && S.raw ? S.raw.bots : []).filter((b) => (b.projects || []).some((p) => p && p.planet === id)).map((b) => b.name)
// A bot's workers on its card, each a line: its task, the project and how it goes. What needs a look comes first.
const LINE_ORDER = ['need', 'stuck', 'failed', 'working']
const workersOf = (x) => {
  const at = (w) => (LINE_ORDER.indexOf(S.markOf(w)) + LINE_ORDER.length + 1) % (LINE_ORDER.length + 1) // one that finished well (no mark) last
  return OrbitBots.crewOf(x).sort((a, b) => at(a) - at(b))
}
function workerLine(w) {
  const kind = S.markOf(w)
  const quiet = kind === 'stuck' ? OrbitRail.quietOf(w, Date.now(), stuckAfterMs(S.raw), NEED) : null
  const says = kind === 'need' ? 'needs you' : quiet !== null ? 'no progress ' + fmtSpan(quiet) : kind === 'failed' ? 'failed' : kind ? 'working <span data-clock="' + w.since + '">' + fmtClock(w.since) + '</span>' : 'finished'
  return '<li class="job ' + (kind === 'need' || kind === 'stuck' || kind === 'failed' ? kind : kind ? 'run' : 'fin') + '"><span class="d">' + escHtml(w.label) + '</span> <span class="w">worker · ' + (w.project ? escHtml(w.project) + ' · ' : '') + says + '</span></li>'
}

function starCardHtml(under) {
  const v = S.star
  const stuck = v.stuck ? '<div class="where">' + v.stuck + '</div>' : ''
  if (!v.n) return (under ? '<div class="where">' + v.title + '</div>' : '<h3>' + v.title + '</h3>') + stuck
  const by = [escHtml(v.oldest.who), v.oldest.since ? OrbitDecide.AGE(Date.now() - v.oldest.since) : ''].filter(Boolean).join(' · ')
  return '<h3>' + v.title + '</h3><div class="ask">Oldest: ' + escHtml(v.oldest.text) + '</div>' + (by ? '<div class="where">' + by + '</div>' : '') + '<div class="note">Click to ' + v.does + ' (or press D)</div>'
}
function cardHtml(b, own) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
  // its subagents (and a bot's workers, workerLine), one line each: description, then working with its time, or finished
  const subsHtml = (subs) => {
    if (!subs || !subs.length) return ''
    const li = subs.map((x) => x.line || '<li class="' + (x.state === 'finished' ? 'fin' : 'run') + '"><span class="d">' + esc(x.label) + '</span> <span class="w">' + (x.kind === 'worker' ? 'worker · ' : '') + (x.state === 'finished' ? 'finished' : 'working <span data-clock="' + x.since + '">' + fmtClock(x.since) + '</span>') + '</span></li>')
    return '<ul class="subs">' + li.join('') + '</ul>'
  }
  const crewHtml = (x) => subsHtml([...workersOf(x).map((w) => ({ line: workerLine(w) })), ...OrbitBots.moonsIn(x)])
  const row = (k, v) => (v ? '<dt>' + k + '</dt><dd>' + esc(v) + '</dd>' : '')
  if (b.kind === 'worker') return workerCardHtml(b.w)
  // the star: what waits, then the sun's own card when one is set; with nothing waiting the sun's own leads
  if (b.kind === 'sun' && !own) return b.hidden ? starCardHtml() : S.star.n ? starCardHtml() + '<div class="of-sun">' + cardHtml(b, true) + '</div>' : cardHtml(b, true) + starCardHtml(true)
  if (b.kind === 'sun' || b.kind === 'moonlet') {
    const a = b.agent
    const past = b.kind === 'sun' ? historyLine(S.raw && S.raw.history) : ''
    const history = past ? '<div class="where">' + esc(past) + '</div>' : ''
    if (!a && b.kind === 'sun' && b.mode === 'project') return '<h3>' + esc(b.name) + '</h3><div class="st"><b>project</b> · ' + b.count + (b.count === 1 ? ' agent' : ' agents') + '</div>' + history
    if (!a) return '<h3>' + esc(b.kind === 'sun' ? b.name.replace(/ offline$/, '') : 'Agent') + '</h3><div class="st"><b>not running</b></div>' + history
    const need = isNeed(a)
    const st = need ? NEED.need(a.key).reason + ', needs you' : STATE_LABEL[a.state] || 'idle' // "blocked, needs you"
    let title = b.kind === 'sun' ? a.task || b.name : a.task || a.title || a.agent + ' agent'
    const story = b.kind === 'sun' ? null : storyOf(a, b)
    // A role title like "Code Reviewer" says what the agent is, not what it works on: add the ticket.
    if (story && !title.includes(story.split(' ')[0])) title = title + ' · ' + story
    let state = '<b>' + st + '</b> · <span data-clock="' + a.since + '">' + fmtClock(a.since) + '</span>'
    if (a.state === 'done') state = '<b>' + (a.outcome ? OUTCOME[a.outcome] : 'done') + '</b> · ' + '<span data-clock="' + a.since + '">' + fmtClock(a.since) + '</span> ago'
    return '<h3>' + esc(title) + '</h3><div class="st ' + (need ? 'need' : isFailed(a) ? 'failed' : a.state) + '">' + state + '</div><dl>' + row('ticket', story) + row('agent', a.agent) + row('phase', a.phase) + row('worktree', b.worktree) + row('branch', b.branch) + row('project', b.project) + '</dl>' + history + subsHtml(a.subs) + todoHtml(a.todo) + (b.pinNote ? '<div class="note">' + esc(b.pinNote) + '</div>' : '')
  }
  if (b.kind === 'bot') {
    const x = b.bot
    if (NEED.bot(x)) return waitCardHtml(b, esc, crewHtml(x))
    const look = BOT_STATE[x.state] ? x.state : 'idle' // a bot snapshot.needs does not name is not drawn as needing you
    let st = '<b>' + BOT_STATE[look] + '</b>'
    if (x.since && look === 'working') st += ' · <span data-clock="' + x.since + '">' + fmtClock(x.since) + '</span>'
    else if (look !== 'paused') st += x.lastActivityAt ? ' · last message <span data-clock="' + x.lastActivityAt + '">' + fmtClock(x.lastActivityAt) + '</span> ago' : ' · no chat activity yet'
    const n = x.chats
    const note = b.pinNote ? b.pinNote : x.chat ? 'Click to open its chat.' : 'No open chat to show.'
    return '<h3>' + esc(x.name) + '</h3><div class="st bot-' + look + '">' + st + '</div><dl>' + row('for', x.purpose) + row('agent', x.agent) + row('projects', (x.projects || []).map((q) => (q.name || 'a removed project') + (q.planet ? '' : ' (not in the sky)')).join(', ')) + row('chats', n + (n === 1 ? ' chat · satellite' : ' chats · station')) + '</dl>' + crewHtml(x) + '<div class="note">' + esc(note) + '</div>'
  }
  if (b.kind === 'ring') {
    const n = b.agents
    return '<h3>' + esc(b.name) + '</h3><div class="st"><b>worktree</b> · ' + n + (n === 1 ? ' agent' : ' agents') + '</div><dl>' + row('branch', b.branch) + row('project', b.project) + '</dl>'
  }
  if (b.kind === 'planet') {
    const homes = homeOf(b.id)
    const home = homes.length ? '<div class="where">home of ' + esc(homes.join(', ')) + '</div>' : ''
    if (b.idle) return '<h3>' + esc(b.name) + '</h3><div class="st"><b>project</b> · no live agents</div>' + home
    // its own agents (the dots) and the workers bots have out on it (the rail's card): the planet grows with both
    const card = (S.rail || []).find((c) => c.planet === b.id)
    const out = card ? card.workers.filter((w) => w.state !== 'done').length : 0
    const own = b.count - (card ? card.workers.length : 0)
    return '<h3>' + esc(b.name) + '</h3><div class="st"><b>project</b> · ' + own + (own === 1 ? ' agent' : ' agents') + (out ? ' · ' + out + (out === 1 ? ' worker' : ' workers') + ' out' : '') + '</div>' + home + '<div class="note">Click to zoom into this system.</div>'
  }
  return '<h3>' + esc(b.name) + '</h3><div class="st"><b>project</b> · no live agents</div>'
}

// A bot that needs you (concept 2, 2026-12-20; its questions first since 1.5): one card in place of a pill in the sky. Its name, "7 waiting ·
// oldest 18h", its first questions and "+4 more", then "working · 9s" when it works, "not bound to a project · idle since 09:02" (or its
// project), and what a click does.
const CARD_ASKS = 3
function waitCardHtml(b, esc, crew) {
  const x = b.bot
  const mine = botItems(x)
  const askOf = (w) => (w.questions[Math.max(0, firstOpenQi(w))] || {}).prompt || w.title
  const own = NEED.need('bot:' + x.id) // its own ask, when it holds no item
  const asks = mine.length ? mine.map(askOf) : own ? [OrbitDecide.askText(own)] : []
  const works = x.state === 'working'
  const names = (x.projects || []).map((q) => q && q.name).filter(Boolean)
  const idle = x.lastActivityAt || x.since
  const where = (names.length ? names.join(', ') : 'not bound to a project') + (idle && !works ? ' · idle since ' + fmtTime(idle) : '')
  const note = b.pinNote ? b.pinNote : mine.length ? 'click: open ' + (mine.length > 1 ? 'them' : 'it') + ' in the drawer' : x.chat ? 'Click to open its chat.' : 'No open chat to show.'
  const since = mine.length ? mine[0].since : (own && own.since) || x.since
  const clock = (ms) => '<span data-clock="' + ms + '">' + fmtClock(ms) + '</span>'
  const list = asks.slice(0, CARD_ASKS).map((q) => '<div class="ask">' + esc(q) + '</div>').join('') + (asks.length > CARD_ASKS ? '<div class="where">+' + (asks.length - CARD_ASKS) + ' more</div>' : '')
  const now = works ? '<div class="st bot-working"><b>working</b>' + (x.since ? ' · ' + clock(x.since) : '') + '</div>' : ''
  return '<h3>' + esc(x.name) + '</h3><div class="st bot-needs-you"><b>' + Math.max(1, asks.length) + ' waiting</b>' + (since ? ' · ' + (asks.length > 1 ? 'oldest ' : '') + clock(since) : '') + '</div>' + list + now + crew + '<div class="where">' + esc(where) + '</div><div class="note">' + esc(note) + '</div>'
}

// ---------------------------------------------------------------- to-do beads (design cards concept 2, rail.js todoView)
// On a card: the beads and "3 done · 4 to go", the done steps folded to "✓ 3 done ▸", the current step with when it began ("since
// 10:19 · 6m", concept 3's timing), then the steps to go, an added one with when Orbit first saw it. No list: one quiet line.
const escHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
function fmtTime(ms) {
  const d = new Date(ms)
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
}
function beadsHtml(v) {
  return '<span class="beads">' + v.beads.map((x) => '<i class="bead ' + x.state + (x.added ? ' added' : '') + '"></i>').join('') + '</span>' + (v.more ? '<span class="more">+' + v.more + '</span>' : '')
}
function todoHtml(list) {
  const v = OrbitRail.todoView(list, Date.now())
  if (!v) return ''
  const head = '<div class="todo-head">' + beadsHtml(v) + '<span class="count' + (v.win ? ' win' : '') + '">' + (v.finished ? 'all done' : v.done + ' done · ' + v.left + ' to go') + '</span></div>'
  const li = []
  if (v.done) li.push('<li class="fold">✓ ' + v.done + ' done ▸</li>')
  for (const x of v.items) {
    if (x.state === 'done') continue
    const blocked = Array.isArray(x.blockedOn) && x.blockedOn.length ? 'blocked on ' + escHtml(x.blockedOn.join(', ')) : ''
    const right = x.state === 'now' && v.nowSince ? 'since ' + fmtTime(v.nowSince) + ' · <span data-clock="' + v.nowSince + '">' + fmtClock(v.nowSince) + '</span>' : blocked || (x.added ? 'added ' + fmtTime(x.added) : '')
    li.push('<li class="' + x.state + (blocked ? ' blocked' : '') + '"><span class="m">' + (x.state === 'now' ? '●' : '○') + '</span><span class="d">' + escHtml(x.text) + '</span>' + (right ? '<span class="w">' + right + '</span>' : '') + '</li>')
  }
  return '<div class="todo-card' + (v.win ? ' win' : '') + '">' + head + '<ul class="todo">' + li.join('') + '</ul></div>'
}
// A rail row's card: the worker's task, its bot and how long, then its list.
function workerCardHtml(w) {
  const st = w.quiet !== undefined ? 'no progress ' + fmtSpan(w.quiet) : ROW_STATE[rowLook(w)]
  const note = 'Click to ' + RAIL_GO[railGo(w)](w) + '.'
  return '<h3>' + escHtml(w.label) + '</h3><div class="st ' + (w.need ? 'need' : rowLook(w)) + '"><b>' + escHtml(st) + '</b> · ' + escHtml(w.bot) + ' · worker · <span data-clock="' + w.since + '">' + fmtClock(w.since) + '</span></div>' + todoHtml(w.todo || null) + '<div class="note">' + escHtml(note) + '</div>'
}

function showCard(b, pinned) {
  S.cardRow = b.kind === 'worker' ? b.row : null // a rail row's card sits beside the rail, level with the row, never over the rail
  // written only when it changed, so a post leaves an open card's nodes (and a selection in it) alone
  const html = cardHtml(b)
  if (html !== S.cardHtml) card.innerHTML = S.cardHtml = html
  card.hidden = false
  card.classList.toggle('pinned', !!pinned)
  placeCard()
}
function hideCard() {
  card.hidden = true
}
// The card goes through the layout pass too (layout.js): beside what it is about, a body's disc (with its name or label), a rail row, or
// the pointer, never over it, with its whole box in the sky (left of a docked rail, else the whole panel: the sidebar's rail opens over
// the sky, and the card sits above it) and off the open decide drawer. It is never wider than the sky, so its lines wrap or end in an
// ellipsis inside it (orbit.css .card). The sky is still while a card shows (the clock stops on a hover), so this is one run per show.
const CARD_MAX_W = 290 // px, as orbit.css .card: the inline max-width set below replaces the stylesheet's, so it repeats the cap
const CARD_GAP = 14 // px between the card and what it is about
// How far a bot's ring and diamonds reach in px as drawn now (0: it wears none, or it is no bot in its seat).
const wornPx = (b) => (b.kind === 'bot' && S.seats.has(b.id) ? OrbitBots.wornReach(b.bot.kind, b.botSize * (b.scale || 1) * sxOf(), S.seats.get(b.id), NEED.bot(b.bot)) : 0)
function placeCard() {
  if (card.hidden) return
  const box = app.getBoundingClientRect()
  const skyW = S.docked ? Math.min(box.width, S.sw) : box.width
  card.style.maxWidth = Math.min(CARD_MAX_W, Math.max(120, skyW - 12)) + 'px'
  const cw = card.offsetWidth
  const ch = card.offsetHeight
  const oy = cv.getBoundingClientRect().top - box.top // the sky starts under the header, the card is placed from the panel's top
  const fixed = []
  let a // the box of what it is about: [l, t, r, b] in px of the panel
  let spots
  const b = S.cardRow ? null : S.byId.get(S.pinnedId || S.hoverId || (S.starFocus ? 'sun' : null))
  if (S.cardRow && typeof S.cardRow.getBoundingClientRect === 'function') {
    // a rail row's card: beside the rail, level with the row, never over the rail
    const rail = railEl.getBoundingClientRect()
    const r = S.cardRow.getBoundingClientRect()
    const x = rail.width > 0 ? rail.left - box.left - 10 - cw / 2 : S.pointer.x - box.left - CARD_GAP - cw / 2
    const y = r.height > 0 ? r.top - box.top - 8 + ch / 2 : S.pointer.y - box.top + CARD_GAP + ch / 2
    spots = [[x, y]]
  } else {
    if (b && b.kind !== 'ring') {
      const x = scrX(b.x)
      const y = scrY(b.y) + oy
      const r = b.kind === 'bot' ? OrbitBots.solidReachOf(b.bot.kind, b.botSize * (b.scale || 1), sxOf(), OrbitBots.lookOf(b.bot.state, NEED.bot(b.bot))) : Math.max(5, (b.kind === 'sun' ? starR() : rpx(b.size)) + 3)
      fixed.push({ c: [x, y, Math.max(r, wornPx(b))], owner: 'about' })
      // its own name or label is part of what it is about
      const L = S.botLabs && S.botLabs.get(b.id)
      if (L) fixed.push({ b: [L.x - L.pw / 2, oy + L.y - FONT_BOT - 2, L.x + L.pw / 2, oy + L.y - FONT_BOT - 2 + L.ph], owner: 'about' })
      if (b.kind === 'planet' && b.labA > 0.02) {
        g.font = '500 ' + FONT_PLANET + 'px ' + SANS
        const tw = g.measureText(b.label).width
        fixed.push({ b: [b.lx - tw / 2, oy + b.ly - FONT_PLANET, b.lx + tw / 2, oy + b.ly + 4], owner: 'about' })
      }
      // the card goes round all of it, and off the planets it lights (lightUp) when it can
      a = [x, y, x, y]
      for (const q of fixed) {
        const k = q.c ? [q.c[0] - q.c[2], q.c[1] - q.c[2], q.c[0] + q.c[2], q.c[1] + q.c[2]] : q.b
        a = [Math.min(a[0], k[0]), Math.min(a[1], k[1]), Math.max(a[2], k[2]), Math.max(a[3], k[3])]
      }
    } else {
      const x = S.pointer.x - box.left
      const y = S.pointer.y - box.top
      a = [x, y, x, y]
    }
    const bot = b && b === spotBot() ? b : null
    if (bot) {
      for (const q of fixed) q.weight = 20 // with no clear spot it lies on a planet it lights before the bot itself
      g.font = '500 ' + FONT_PLANET + 'px ' + SANS
      for (const id of litPlanets(bot)) {
        const p = S.byId.get(id)
        if (!p || p.kind !== 'planet') continue
        fixed.push({ c: [scrX(p.x), scrY(p.y) + oy, rpx(p.size) + 3], owner: 'lit' })
        const tw = g.measureText(p.label).width
        if (p.labA > 0.02) fixed.push({ b: [p.lx - tw / 2, oy + p.ly - FONT_PLANET, p.lx + tw / 2, oy + p.ly + 4], owner: 'lit' })
      }
    }
    // to its right, its top level with the middle; to its left; the same rising from the middle; under it; over it; then the corners
    const my = (a[1] + a[3]) / 2
    const mx = (a[0] + a[2]) / 2
    const R = a[2] + CARD_GAP + cw / 2
    const Lx = a[0] - CARD_GAP - cw / 2
    const below = a[3] + CARD_GAP + ch / 2
    const above = a[1] - CARD_GAP - ch / 2
    spots = b && b.kind !== 'ring'
      ? [[R, my + ch / 2], [Lx, my + ch / 2], [R, my - ch / 2], [Lx, my - ch / 2], [mx, below], [mx, above], [R, below], [Lx, below], [R, above], [Lx, above]]
      : [[R, below], [Lx, below], [R, above], [Lx, above]]
  }
  const drawer = $('decide')
  if (!drawer.hidden) fixed.push({ b: [0, oy, parseFloat(drawer.style.width) || drawer.offsetWidth, oy + drawer.offsetHeight], owner: 'drawer' })
  const at = OrbitLayout.solve({ panel: [0, 0, skyW, box.height], fixed, items: [{ id: 'card', spots, parts: (x, y) => [{ b: [x - cw / 2, y - ch / 2, x + cw / 2, y + ch / 2] }], edge: 6, label: true }] }).get('card')
  card.style.left = at.x - cw / 2 + 'px'
  card.style.top = at.y - ch / 2 + 'px'
}
setInterval(() => {
  if (card.hidden) return
  card.querySelectorAll('[data-clock]').forEach((n) => (n.textContent = fmtClock(Number(n.dataset.clock))))
}, 1000)

// ---------------------------------------------------------------- input

// The canvas has no elements to hit, so a pointer is matched to the nearest drawn body in screen space.
function hitTest(px, py) {
  const box = cv.getBoundingClientRect()
  const x = px - box.left
  const y = py - box.top
  const rank = { moonlet: 0, bot: 1, planet: 2, sun: 3 }
  // every body as drawn: its projected place, drawn radius and depth; pick.js passes over one that a nearer body covers here
  const cands = []
  for (const b of S.bodies) {
    const r = b.kind === 'sun' ? starR() : rpx(b.size)
    cands.push({ x: scrX(b.x), y: scrY(b.y), r, reach: Math.max(9, r + 3, wornPx(b)), rank: rank[b.kind], z: depthOf(b), ref: b })
  }
  const won = OrbitPick.pick(cands, x, y, S.tilt > 0)
  let best = won ? won.ref : null
  if (best) return best
  // no body under the pointer: a worktree ring (D21) answers within 5 px of its line, the nearest one wins
  const z = S.zoomId && S.byId.get(S.zoomId)
  let ringD = 5
  for (const r of S.rings) {
    if (r.kind !== 'ring' || (z && !inSystem(r.parent, z))) continue
    const rx = r.r * sxOf()
    const ry = ringRy(r)
    const nx = (x - scrX(r.parent.x)) / rx
    const ny = (y - scrY(r.parent.y)) / ry
    const d = Math.abs(Math.hypot(nx, ny) - 1) * Math.min(rx, ry)
    if (d < ringD) {
      best = r
      ringD = d
    }
  }
  return best
}
cv.addEventListener('pointermove', (ev) => {
  S.pointer.x = ev.clientX
  S.pointer.y = ev.clientY
  const b = hitTest(ev.clientX, ev.clientY)
  const id = b ? b.id : null
  cv.style.cursor = b ? 'pointer' : 'default'
  if (id !== S.hoverId) {
    S.hoverId = id
    if (b && !S.pinnedId) showCard(b, false)
    else if (!b && !S.pinnedId) restCard()
    kick()
  } else if (b) placeCard()
})
cv.addEventListener('pointerleave', () => {
  S.hoverId = null
  if (!S.pinnedId) restCard()
  kick()
})
cv.addEventListener('click', async (ev) => {
  const b = hitTest(ev.clientX, ev.clientY)
  S.pointer.x = ev.clientX
  S.pointer.y = ev.clientY
  if (!b) {
    if (S.pinnedId) unpin()
    else if (S.zoomId) zoom(null)
    return
  }
  if (b.kind === 'sun') return starGo()
  if (b.kind === 'bot') {
    // A bot that needs you: its item opens in the drawer, and you stay in Orbit (concept 2, 2026-12-20; stay where you are).
    const wait = botWait(b.bot)
    if (wait) return openDecideAt(wait)
    // Otherwise open the bot's chat. The worker runs `orca bot chats open` for the chat it read last; the panel only names the bot.
    try {
      const r = await orca.plugin.request('orbit.bot.open', { id: b.bot.id })
      pinCard(b, r && r.ok ? 'Opened its chat.' : (r && r.message) || 'Could not open its chat.', r && r.ok ? 1400 : 0)
    } catch (e) {
      pinCard(b, 'Could not open its chat: ' + (e.code || e.message))
    }
  } else if (b.kind === 'planet') {
    zoom(b.id)
  } else if (b.kind === 'moonlet') return agentGo(b)
  else pinCard(b, '')
})
// A click on the star, or Enter on its button. Something waits: the drawer, on the oldest (again: closed). Nothing waits: out of a zoom,
// or what a set sun does (its agent's terminal, else its card, pinned); the bare star does nothing.
function starGo() {
  if (S.star.n || S.decideOpen) return toggleDecide()
  const sun = S.byId.get('sun')
  if (S.zoomId) return zoom(null)
  if (!sun.hidden) return sun.agent ? agentGo(sun) : pinCard(sun, '')
}
async function agentGo(b) {
  if (b.agent.terminalId) {
    // D5: focus its terminal pane. terminal.focus is a worker call, so the worker makes it. A worker in the rail makes the same call.
    try {
      const r = await orca.plugin.request('orbit.focus', { terminalId: b.agent.terminalId })
      if (r && r.focused) return pinCard(b, 'Focused its terminal pane.', 1400)
      pinCard(b, 'Orca did not move to the pane (a newer focus request won).')
    } catch (e) {
      pinCard(b, 'Could not focus the pane: ' + (e.code || e.message))
    }
  } else pinCard(b, 'No terminal pane to focus: this agent runs in a chat, so the card is all there is.')
}
function pinCard(b, note, autoMs) {
  b.pinNote = note
  S.pinnedId = b.id
  showCard(b, true)
  kick()
  if (autoMs) setTimeout(() => S.pinnedId === b.id && unpin(), autoMs)
}
function unpin() {
  S.pinnedId = null
  if (!S.hoverId) hideCard()
  kick()
}
function zoom(id) {
  S.zoomId = id
  $('back').hidden = !id
  fitHeader()
  unpin()
  hideCard()
  kick()
}
$('back').addEventListener('click', () => zoom(null))
addEventListener('keydown', (e) => {
  const typing = e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || '')
  if ((e.key === 'd' || e.key === 'D') && !e.metaKey && !e.ctrlKey && !e.altKey && !typing) {
    toggleDecide()
    if (!S.decideOpen) keysToStar()
    return
  }
  if (!e.metaKey && !e.ctrlKey && !e.altKey && !typing && decideKey(e)) return e.preventDefault()
  const over = e.key === 'Escape' && OVERLAYS.find((o) => o.on())
  if (over) {
    over.close()
    // the keyboard goes back to the control that opened it
    if (over.focus) $(over.focus).focus()
    else keysToStar()
    return
  }
  if (e.key === 'Escape' && (S.onlyKind || S.onlyAway)) return filterSky(null)
  if (e.key === 'Escape' && S.settingsOpen) return toggleSettings(false)
  if (e.key === 'Escape') return S.pinnedId ? unpin() : S.zoomId && zoom(null)
})
new ResizeObserver(onResize).observe(cv)

// Real frame time of the running panel, once every 30 s, into the plugin log (orca plugin logs local.orbit-panel).
setInterval(() => {
  const P = S.perf
  const k = Math.min(P.n, 150)
  if (!k || document.hidden) return
  const a = Array.from(P.ring.subarray(0, k)).sort((x, y) => x - y)
  const mean = a.reduce((s, v) => s + v, 0) / k
  const ball = Array.from(P.ball.subarray(0, k)).reduce((s2, v) => s2 + v, 0) / k
  orca.plugin.request('orbit.perf', { mean, ball, p95: a[Math.floor(k * 0.95)], frames: k, rate: (P.n - P.n0) / 30, w: S.w, h: S.h, dpr: S.dpr, reduced: S.reduced }).catch(() => {})
  P.n0 = P.n
}, 30000)

// ---------------------------------------------------------------- dom
function el(tag, cls, text, parent) {
  const n = document.createElement(tag)
  if (cls) n.className = cls
  if (text !== undefined && text !== null) n.textContent = text
  if (parent) parent.appendChild(n)
  return n
}

// ---------------------------------------------------------------- settings (the control panel)
// Settings live in the worker's config file (orbit.config.set, orbit.motion.set); this view only sends a change and then draws what the
// next snapshot says, so the file stays the source of truth. A change applies live: the worker rebuilds the sky and posts it.

const setEl = $('settings')
const gearBtn = $('gear')
const SET = { sig: '', checks: new Map(), center: null, agent: null, label: null, hint: null, still: null, stillNote: null, stuckAfter: null, msg: null, reload: null, body: null, todoBeads: null, beads: null, pairs: [], todoClaude: null, claude: [] }
const angleText = (v) => (Math.round(Number(v) || 0) === 0 ? '0° · top-down' : Math.round(Number(v)) + '°')

function setMsg(text, bad) {
  if (!SET.msg) return
  SET.msg.textContent = text || ''
  SET.msg.classList.toggle('bad', !!bad)
}
async function sendConfig(patch) {
  try {
    await orca.plugin.request('orbit.config.set', patch)
    setMsg('')
  } catch (e) {
    setMsg('Could not save: ' + (e.code || e.message), true)
  }
}

function toggleSettings(open) {
  S.settingsOpen = open === undefined ? !S.settingsOpen : open
  setEl.hidden = !S.settingsOpen
  gearBtn.setAttribute('aria-expanded', String(S.settingsOpen))
  if (S.settingsOpen) {
    hideCard()
    SET.sig = ''
    renderSettings()
    const x = setEl.querySelector('.sheet-x')
    if (x) x.focus({ preventScroll: true })
  } else gearBtn.focus({ preventScroll: true })
}
gearBtn.addEventListener('click', () => toggleSettings())

// A text box with a visible name above it (a placeholder disappears once something is typed); hiding the box hides the name too.
const field = (parent, name, placeholder) => {
  el('span', 'set-lab', name, parent)
  const input = el('input', 'set-text', null, parent)
  input.type = 'text'
  input.placeholder = placeholder
  input.setAttribute('aria-label', name)
  return input
}
const showField = (input, on) => {
  input.hidden = !on
  if (input.previousElementSibling) input.previousElementSibling.hidden = !on
}
const centerKind = (c) => (c === 'none' || c.startsWith('project:') ? (c === 'none' ? 'none' : c) : 'agent')
function centerHint(st) {
  const c = st.center
  if (st.centerHidden) return 'The center project is unchecked above, so nothing sits in the middle.'
  if (c === 'none') return 'Nothing in the middle: every project is a planet.'
  if (c.startsWith('project:')) return 'That project is the sun. Its agents orbit it, and it has no planet.'
  return 'The project where an agent with this title runs is the sun (add @project to name the project). Until one runs, nothing is.'
}

// To-do lists: what the worker found (orbit.todo.sources), asked when the gear is built and after each change here, never per snapshot, so
// a folder being typed is left alone.
async function loadTodo() {
  let r = null
  try {
    r = await orca.plugin.request('orbit.todo.sources', {})
  } catch (e) {
    setMsg('Could not read the to-do sources: ' + (e.code || e.message), true)
  }
  if (r && r.beads && SET.todoBeads) drawBeads(r.beads)
  if (r && r.claude && SET.todoClaude) drawClaude(r.claude)
}
const saveTodo = async (patch) => {
  await sendConfig(patch)
  await loadTodo()
}
// One switch per Claude settings file. A flip changes nothing yet: the worker says what it would change, and only "Change the file" does it.
function drawClaude(rows) {
  const box = SET.todoClaude
  box.replaceChildren()
  SET.claude = rows.map((row) => {
    const part = el('div', 'set-sec', null, box)
    const lab = el('label', 'set-check', null, part)
    const input = el('input', '', null, lab)
    input.type = 'checkbox'
    input.checked = row.on
    input.disabled = row.state !== 'off' && row.state !== 'on'
    el('span', '', 'Claude lists: ' + row.name, lab)
    if (row.note) el('p', 'set-msg' + (row.state === 'bad' ? ' bad' : ''), row.note, part)
    const ask = el('div', 'set-ask', null, part)
    ask.hidden = true
    const r = { input, ask, yes: null, no: null }
    const close = () => {
      ask.hidden = true
      input.disabled = false
      input.focus({ preventScroll: true })
    }
    const send = async (more) => {
      try {
        return await orca.plugin.request('orbit.todo.claude', { id: row.id, ...more })
      } catch (e) {
        return { ok: false, message: 'Could not reach Orbit: ' + (e.code || e.message) }
      }
    }
    input.addEventListener('change', async () => {
      const on = input.checked
      input.checked = row.on // it moves only when the file has changed
      input.disabled = true
      const q = await send({ on })
      ask.replaceChildren()
      ask.hidden = false
      const button = (text, f) => {
        const b = el('button', 'set-btn', text, ask)
        b.type = 'button'
        b.addEventListener('click', f)
        return b
      }
      if (!q.token) {
        el('p', 'set-msg bad', q.message, ask)
        r.no = button('Close', close)
        return r.no.focus({ preventScroll: true })
      }
      q.lines.forEach((t, i) => el('p', i === 1 ? 'set-code' : 'set-msg', t, ask))
      r.yes = button('Change the file', async () => {
        r.yes.disabled = true
        const done = await send({ on, token: q.token })
        await loadTodo()
        const now = SET.claude.find((x) => x.id === row.id) || r
        now.ask.replaceChildren()
        now.ask.hidden = false
        el('p', 'set-msg' + (done.ok ? '' : ' bad'), done.message, now.ask).setAttribute('role', 'status')
        now.input.focus({ preventScroll: true })
      })
      r.no = button('Leave it', close)
      r.no.focus({ preventScroll: true })
    })
    return Object.assign(r, { id: row.id })
  })
}
function drawBeads(b) {
  const box = SET.todoBeads
  const half = SET.pairs.at(-1) // the empty row may hold half a pair
  const kept = half && [half.repo.value, half.beads.value]
  const at = SET.pairs.flatMap((r) => [r.repo, r.beads]).indexOf(document.activeElement)
  box.replaceChildren()
  SET.beads = null
  SET.pairs = []
  if (!b.bd) return void el('p', 'set-hint', 'Beads (bd) is not installed, so Orbit reads no Beads lists.', box)
  const lab = el('label', 'set-check', null, box)
  const on = el('input', '', null, lab)
  on.type = 'checkbox'
  on.checked = b.on
  on.addEventListener('change', () => saveTodo({ beads: on.checked }))
  el('span', '', 'Read Beads', lab)
  SET.beads = on
  el('p', 'set-hint', "Shows the beads a worker has claimed as its list. Orbit only reads: it runs bd read-only, at most every 10 seconds for a store. Off, it never runs bd.", box)
  if (!b.on) return
  el('p', 'set-msg', b.found.length ? 'Store found in ' + b.found.map((f) => f.repo).join(', ') + '.' : 'No project has a store in its own folder.', box)
  el('p', 'set-hint', 'A store kept outside its repo: name both folders. It counts for the repo and all its worktrees.', box)
  const saved = b.pairs.map(({ repo, beads }) => ({ repo, beads }))
  for (const [i, p] of [...b.pairs, { repo: '', beads: '', note: '' }].entries()) {
    const n = i < saved.length ? ' ' + (i + 1) : ', new'
    const row = el('div', 'set-pair', null, box)
    const input = (name, hint, v) => {
      const x = el('input', 'set-text', null, row)
      x.type = 'text'
      x.placeholder = hint
      x.value = v
      x.spellcheck = false
      x.setAttribute('aria-label', name + n)
      x.addEventListener('change', save)
      return x
    }
    const save = () => {
      const now = { repo: r.repo.value.trim(), beads: r.beads.value.trim() }
      if (!now.repo || !now.beads) return void (r.note.textContent = now.repo || now.beads ? 'Name both folders to save this.' : '')
      const next = [...saved]
      next[i] = now
      saveTodo({ beadsStores: next })
    }
    const r = { repo: input('Repo folder', 'Repo folder', p.repo), beads: input('Beads folder', 'Beads folder', p.beads), remove: null, note: null }
    if (i < saved.length) {
      r.remove = el('button', 'set-btn', 'Remove', row)
      r.remove.type = 'button'
      r.remove.setAttribute('aria-label', 'Remove the store for ' + p.repo)
      r.remove.addEventListener('click', () => saveTodo({ beadsStores: saved.filter((_, k) => k !== i) }))
    }
    r.note = el('p', 'set-msg' + (p.note ? ' bad' : ''), p.note, row)
    r.note.setAttribute('role', 'status')
    SET.pairs.push(r)
  }
  const last = SET.pairs.at(-1)
  if (kept && !(kept[0].trim() && kept[1].trim())) [last.repo.value, last.beads.value] = kept
  const back = at < 0 ? null : SET.pairs.flatMap((r) => [r.repo, r.beads])[at]
  if (back) back.focus({ preventScroll: true })
}

function renderSettings() {
  if (!S.settingsOpen) return
  const snap = S.snap
  if (!snap || !snap.projects || !snap.settings) {
    setEl.textContent = ''
    const head = el('div', 'sheet-head', null, setEl)
    el('h2', '', 'Settings', head)
    return void el('div', 'sheet-empty', 'Reading the settings…', setEl)
  }
  const st = snap.settings
  const rows = snap.projects
  const sig = JSON.stringify(rows.map((r) => [r.id, r.name, r.run]))
  if (sig !== SET.sig) buildSettings(rows)
  // the controls follow the snapshot, except the one a person is typing in
  for (const r of rows) {
    const box = SET.checks.get(r.id)
    if (box) box.checked = r.shown
  }
  SET.notes.textContent = (snap.notes || []).join(' · ')
  SET.notes.hidden = !SET.notes.textContent
  const ck = centerKind(st.center)
  if (SET.center.value !== ck) SET.center.value = ck
  showField(SET.agent, ck === 'agent')
  if (ck === 'agent' && document.activeElement !== SET.agent) SET.agent.value = st.center
  SET.hint.textContent = centerHint(st)
  showField(SET.label, ck !== 'none')
  if (document.activeElement !== SET.label) SET.label.value = st.centerLabel || ''
  SET.still.checked = S.motion === 'reduced'
  SET.stillNote.textContent = stillNote()
  if (!S.tiltDragging) {
    SET.tilt.value = String(Math.round(Number(st.tilt) || 0))
    SET.tiltOut.textContent = angleText(SET.tilt.value)
  }
  SET.scenery.checked = st.scenery !== false
  SET.dusk.checked = st.dusk !== false
  SET.sky.value = st.sky === 'light' || st.sky === 'dark' ? st.sky : 'auto'
  SET.labelSize.value = LABEL_SIZES[st.labelSize] ? st.labelSize : 'default'
  SET.bots.checked = !!st.bots
  if (document.activeElement !== SET.stuckAfter) SET.stuckAfter.value = String(st.stuckAfter || 20)
  SET.botsNote.textContent = st.bots ? st.botsNote || 'Reading the bots…' : ''
  const h = snap.history
  const past = historyLine(h)
  SET.history.textContent = [past ? past + '.' + (h.failed ? ' ' + h.failed + ' of them failed.' : '') : 'Nothing recorded yet.', h && h.note].filter(Boolean).join(' ')
  SET.historyClear.disabled = !h
  SET.historyAskText.textContent = 'Delete ' + (past ? 'all ' + h.total + ' recorded finishes' : 'the history') + '? This cannot be undone.'
  const shown = rows.filter((r) => r.shown).length
  SET.count.textContent = shown + ' of ' + rows.length + ' shown'
}

function buildSettings(rows) {
  const keepScroll = SET.body ? SET.body.scrollTop : 0
  SET.sig = JSON.stringify(rows.map((r) => [r.id, r.name, r.run]))
  SET.checks = new Map()
  setEl.textContent = ''
  const head = el('div', 'sheet-head', null, setEl)
  el('h2', '', 'Settings', head)
  const x = el('button', 'sheet-x', 'Close', head)
  x.type = 'button'
  x.addEventListener('click', () => toggleSettings(false))
  const body = el('div', 'set-body', null, setEl)
  SET.body = body
  SET.notes = el('p', 'set-hint', '', body) // what the sky leaves out, in words (snapshot.notes); hidden with none

  // projects
  const sp = el('div', 'set-sec', null, body)
  const ph = el('div', 'set-row', null, sp)
  el('h3', 'set-h', 'Projects', ph)
  SET.count = el('span', 'set-msg', '', ph)
  el('p', 'set-hint', 'An unchecked project is not drawn, and its agents do not count in the header.', sp)
  const all = el('button', 'set-btn', 'Show all', sp)
  all.type = 'button'
  all.addEventListener('click', () => sendConfig({ hiddenProjects: [] }))
  const box = (r, parent) => {
    const lab = el('label', 'set-check', null, parent)
    const input = el('input', '', null, lab)
    input.type = 'checkbox'
    input.checked = r.shown
    input.addEventListener('change', () => sendConfig({ projectShown: { id: r.id, shown: input.checked } }))
    el('span', '', r.name, lab)
    SET.checks.set(r.id, input)
  }
  rows.filter((r) => !r.run).forEach((r) => box(r, sp))
  const runs = rows.filter((r) => r.run)
  if (runs.length) {
    const grp = el('details', 'set-group', null, sp)
    el('summary', '', 'Scratch runs (' + runs.length + ')', grp)
    runs.forEach((r) => box(r, grp))
  }

  // center
  const sc = el('div', 'set-sec', null, body)
  el('h3', 'set-h', 'Center', sc)
  const sel = el('select', 'set-select', null, sc)
  sel.setAttribute('aria-label', 'What sits in the middle')
  const opt = (v, t) => {
    const o = el('option', '', t, sel)
    o.value = v
  }
  opt('none', 'Nothing in the middle')
  rows.filter((r) => !r.run).forEach((r) => opt('project:' + r.id, 'Project: ' + r.name))
  opt('agent', 'An agent title…')
  SET.center = sel
  const agent = field(sc, 'Agent title', 'Title, or title@project')
  showField(agent, false)
  SET.agent = agent
  const label = field(sc, 'Label under the sun', 'Optional')
  label.addEventListener('change', () => sendConfig({ centerLabel: label.value.trim() }))
  SET.label = label
  SET.hint = el('p', 'set-hint', '', sc)
  sel.addEventListener('change', () => {
    if (sel.value === 'agent') {
      showField(agent, true)
      agent.focus()
    } else sendConfig({ center: sel.value })
  })
  agent.addEventListener('change', () => sendConfig({ center: agent.value.trim() || 'none' }))

  // motion: the Still sky switch. On saves motion "reduced" (one still frame); off saves "auto" (follow the system). "full" (move even
  // when the system asks for reduced motion) is left to the orbit.motion.set request (DEVELOP.md).
  const sm = el('div', 'set-sec', null, body)
  el('h3', 'set-h', 'Motion', sm)
  const stlab = el('label', 'set-check', null, sm)
  const still = el('input', '', null, stlab)
  still.type = 'checkbox'
  still.addEventListener('change', async () => {
    await setMotion(still.checked ? 'reduced' : 'auto')
  })
  el('span', '', 'Still sky', stlab)
  el('p', 'set-hint', 'Draws one still frame: no orbits, spin, drift, twinkle, shooting stars or pulses. A new wait still turns amber and a finished agent green, where they are. Off, the sky moves unless your system asks for reduced motion.', sm)
  SET.stillNote = el('p', 'set-hint', '', sm)
  SET.still = still

  // view: the angle the plane is seen from, and the extra scenery
  const sv = el('div', 'set-sec', null, body)
  el('h3', 'set-h', 'View', sv)
  const vrow = el('div', 'set-row', null, sv)
  const vlab = el('label', 'set-lab', 'View angle', vrow)
  vlab.htmlFor = 'set-tilt'
  SET.tiltOut = el('span', 'set-msg', '', vrow)
  const tilt = el('input', 'set-range', null, sv)
  tilt.type = 'range'
  tilt.id = 'set-tilt'
  tilt.min = '0'
  tilt.max = String(OrbitTilt.MAX_DEG)
  tilt.step = '1'
  // while it is dragged the sky follows at once; the setting is saved when it is let go
  tilt.addEventListener('input', () => {
    S.tiltDragging = true
    S.tilt = OrbitTilt.radOf(tilt.value)
    refit()
    relayout()
    SET.tiltOut.textContent = angleText(tilt.value)
    tilt.setAttribute('aria-valuetext', angleText(tilt.value))
    kick()
  })
  tilt.addEventListener('change', async () => {
    await sendConfig({ tilt: Number(tilt.value) })
    S.tiltDragging = false
  })
  SET.tilt = tilt
  el('p', 'set-hint', 'Top-down at 0°. Turn it up to tip the solar system toward you, like an orrery on a table: orbits flatten into ellipses and nearer bodies pass in front.', sv)
  const slab = el('label', 'set-check', null, sv)
  const scenery = el('input', '', null, slab)
  scenery.type = 'checkbox'
  scenery.addEventListener('change', () => sendConfig({ scenery: scenery.checked }))
  el('span', '', 'Extra scenery', slab)
  el('p', 'set-hint', 'A galaxy and nebula clouds far off, an asteroid belt, planet rings and air, orbit trails, a sun corona, twinkling stars and now and then a shooting star. Off draws the plain sky.', sv)
  SET.scenery = scenery
  const dlab = el('label', 'set-check', null, sv)
  const dusk = el('input', '', null, dlab)
  dusk.type = 'checkbox'
  dusk.addEventListener('change', () => sendConfig({ dusk: dusk.checked }))
  el('span', '', 'Dusk', dlab)
  el('p', 'set-hint', 'After about 90 minutes of deciding, a faint warmth rises from the bottom of the sky, a hint that a break is fine. A 30 minute break with nothing waiting folds it. It never moves or blinks.', sv)
  SET.dusk = dusk
  const lrow = el('div', 'set-row', null, sv)
  const llab = el('label', 'set-lab', 'Label size', lrow)
  llab.htmlFor = 'set-labels'
  const ls = el('select', 'set-select', null, sv)
  ls.id = 'set-labels'
  for (const [k, t] of [['small', 'Small'], ['default', 'Default'], ['large', 'Large']]) {
    const o = el('option', '', t, ls)
    o.value = k
  }
  ls.addEventListener('change', () => sendConfig({ labelSize: ls.value }))
  el('p', 'set-hint', 'The names of planets, the sun and bots in the sky, the hover card and the rows of the Out working rail. Default is 15 px planet names; small is 13, large 19. Labels stay inside the panel at every size.', sv)
  SET.labelSize = ls

  const krow = el('div', 'set-row', null, sv)
  const klab = el('label', 'set-lab', 'Sky', krow)
  klab.htmlFor = 'set-sky'
  const sky = el('select', 'set-select', null, sv)
  sky.id = 'set-sky'
  for (const [k, t] of [['auto', "Auto (Orca's theme)"], ['light', 'Light'], ['dark', 'Dark']]) {
    const o = el('option', '', t, sky)
    o.value = k
  }
  sky.addEventListener('change', () => sendConfig({ sky: sky.value }))
  el('p', 'set-hint', "Auto follows Orca's light or dark theme and changes with it. Light is the same sky by day: working is a solid dot, waiting on you amber in a ring, done hollow, failed a red disc with a cross.", sv)
  SET.sky = sky

  // bots
  const sb = el('div', 'set-sec', null, body)
  el('h3', 'set-h', 'Bots', sb)
  const blab = el('label', 'set-check', null, sb)
  const bots = el('input', '', null, blab)
  bots.type = 'checkbox'
  bots.addEventListener('change', () => sendConfig({ bots: bots.checked }))
  el('span', '', 'Show Orca bots', blab)
  el('p', 'set-hint', 'A bot with several chats is a station, a bot with one chat a satellite, on a ring outside the planets. Click one to open its chat. On by default; untick to hide them. It asks the orca command line tool every 45 seconds or so; with no tool, or no bots, the sky stays as it is, and it looks again every 10 minutes. A working bot wears an open ring and its name, and each worker it has out is a diamond, in that opening and by the planet it works on; hover the bot for how long and what on, and to light its workers. One waiting on you wears a closed amber ring: Orca reports it blocked or waiting on a person, or its last reply ended asking you something (a red line or a question) and you have not answered yet.', sb)
  SET.botsNote = el('p', 'set-msg', '', sb)
  SET.bots = bots
  // stuck workers: how long a working worker may show no progress before it counts as stuck
  const srow = el('div', 'set-row', null, sb)
  el('label', 'set-lab', 'Stuck after', srow)
  const stuckAfter = el('input', 'set-text set-num', null, srow)
  stuckAfter.type = 'number'
  stuckAfter.min = '5'
  stuckAfter.max = '240'
  stuckAfter.step = '5'
  stuckAfter.setAttribute('aria-label', 'Stuck after, in minutes')
  stuckAfter.addEventListener('change', () => sendConfig({ stuckAfter: Number(stuckAfter.value) }))
  el('span', 'set-msg', 'min', srow)
  SET.stuckAfter = stuckAfter
  el('p', 'set-hint', 'While you were away: when Orbit has not been on screen for 15 minutes or more, a card on top of the rail says what changed meanwhile, one line per kind (finished, failed in red, new waits, went idle, and a worker still stuck, listed once). Click a line to show only those in the sky. × or a minute folds it to one line until you are next away.', sb)
  el('p', 'set-hint', 'A worker that is working but has written nothing to its session (no message, no tool call) and changed no status for this long counts as stuck: its diamond turns hollow and amber, at its bot and by its planet, its row tops its card in the rail with "no progress 42m", and the scoreboard says how many. Nothing moves or blinks. 5 to 240 minutes; 20 by default.', sb)
  el('p', 'set-hint', 'Decide now (D): a click on an option shows "Handing «option» to <bot>… undo" for 6 s, then hands your choice to that bot (Orbit reads the item again first, and sends it once) and you stay where you are. Undo in those 6 s sends nothing; closing the drawer or the panel does not cancel it. A round from the keys: with the drawer open, 1, 2, 3… pick an option on the focused wait, → or Enter moves to the next, ← back, Esc closes; no key opens a chat. "Open chat ↗" on a card opens that bot\'s chat. An answer you gave is not counted; if the bot has not taken it after 7 minutes (15 at most) it counts again, with "Answer in Orca" to open the item there. Orbit never types into a terminal.', sb)

  // to-do lists: where a worker's list comes from
  const st = el('div', 'set-sec', null, body)
  el('h3', 'set-h', 'To-do lists', st)
  SET.todoBeads = el('div', 'set-sec', null, st)
  el('p', 'set-hint', "Claude Code can keep its own list, but newer models have that off. This turns it on for an account, by adding one line to that account's settings.json. Orbit asks first and changes no other Claude file. Orca's own agent settings can set the same variable; Orbit cannot see or change it there.", st)
  SET.todoClaude = el('div', 'set-sec', null, st)
  el('p', 'set-hint', 'A worker with a list in both shows its Beads list.', st)
  void loadTodo()

  // history: what is kept, and the clear, which asks once more in place before it deletes
  const sh = el('div', 'set-sec', null, body)
  el('h3', 'set-h', 'History', sh)
  SET.history = el('p', 'set-msg', '', sh)
  el('p', 'set-hint', "Each finished worker or agent, once: when, done or failed, its title, project and bot. After 30 days only each day's count is kept. It stays on this computer, in Orbit's own storage. The sun's card shows the counts.", sh)
  const clear = el('button', 'set-btn', 'Clear history…', sh)
  clear.type = 'button'
  const ask = el('div', 'set-ask', null, sh)
  ask.hidden = true
  SET.historyAskText = el('p', 'set-msg', '', ask)
  const yes = el('button', 'set-btn', 'Delete history', ask)
  yes.type = 'button'
  const no = el('button', 'set-btn', 'Keep it', ask)
  no.type = 'button'
  const asking = (on) => {
    ask.hidden = !on
    clear.hidden = on
    ;(on ? no : clear).focus({ preventScroll: true })
  }
  clear.addEventListener('click', () => asking(true))
  no.addEventListener('click', () => asking(false))
  yes.addEventListener('click', async () => {
    yes.disabled = true
    try {
      const r = await orca.plugin.request('orbit.history.clear', { confirm: true })
      setMsg(r.message, !r.ok)
    } catch (e) {
      setMsg('Could not clear the history: ' + (e.code || e.message), true)
    }
    yes.disabled = false
    asking(false)
  })
  SET.historyClear = clear
  SET.historyAsk = ask

  // plugin
  const sg = el('div', 'set-sec', null, body)
  el('h3', 'set-h', 'Plugin', sg)
  const rl = el('button', 'set-btn', 'Reload plugin', sg)
  rl.type = 'button'
  rl.addEventListener('click', async () => {
    rl.disabled = true
    setMsg('Reloading…')
    try {
      await orca.plugin.request('orbit.reload', {})
      location.reload()
    } catch (e) {
      rl.disabled = false
      setMsg('Could not reload: ' + (e.code || e.message), true)
    }
  })
  el('p', 'set-hint', 'Reads the settings file again, clears what the worker remembers and redraws. It does not restart the worker: Orca has no call for that.', sg)
  SET.reload = rl
  SET.msg = el('p', 'set-msg', '', sg)
  SET.msg.setAttribute('role', 'status')
  body.scrollTop = keepScroll
}

// ---------------------------------------------------------------- the Out-working rail (concept 3, rail.js)
// One card per project with workers out: a small planet in its own colours, the project's name, which bots sent them and for how long,
// then one row per worker: an astronaut in its state colour, the task name and the state. A click on a row takes you to that worker
// (railGo: its terminal pane as a click on an agent dot, else its workspace, else its bot's chat). Docked on the right of a big panel; in the sidebar it opens over the sky from the header.
const railEl = $('rail')
const railBtn = $('rail-btn')
const ROW_STATE = { working: 'working', need: 'needs you', done: 'done', failed: 'failed' }
function planetThumb(id) {
  const c = document.createElement('canvas')
  c.className = 'planet-thumb'
  c.dataset.look = id + '@' + S.dpr + '@' + SKY.id // what it draws, for panel/patch.js (a canvas's pixels are not in its sig)
  const px = 52
  c.width = px * S.dpr
  c.height = px * S.dpr
  const x = c.getContext('2d')
  x.scale(S.dpr, S.dpr)
  const look = id === 'sun' ? { light: [215, 246, 255], base: SKY.ink ? [226, 232, 242] : COL.cyan } : SKY.look(OrbitLook.planetLook(id.slice(2)))
  const gr = x.createRadialGradient(px * 0.38, px * 0.36, px * 0.04, px / 2, px / 2, px * 0.46)
  gr.addColorStop(0, rgba(mixc(look.light, [255, 255, 255], 0.25), 1))
  gr.addColorStop(0.55, rgba(look.base, 1))
  gr.addColorStop(1, rgba(darkOf(look.base), 1))
  x.fillStyle = gr
  x.beginPath()
  x.arc(px / 2, px / 2, px * 0.42, 0, TAU)
  x.fill()
  return c
}
function astroIcon(w) {
  const c = document.createElement('canvas')
  c.dataset.look = astroCol(w) + '@' + S.dpr + '@' + w.id + '@' + SKY.id // what it draws, for panel/patch.js
  c.width = 26 * S.dpr
  c.height = 30 * S.dpr
  const x = c.getContext('2d')
  x.scale(S.dpr, S.dpr)
  OrbitBots.drawAstronaut(x, 13, 17, RAIL_ASTRO, 0.15 * (hash(w.id) % 2 ? 1 : -1), astroCol(w), -2.4, true, hash(w.id))
  return c
}
function showRail() {
  const out = OrbitRail.workersOut(S.rail || [])
  railBtn.hidden = !S.railOn || S.docked
  S.out = out
  fitHeader()
  railBtn.setAttribute('aria-expanded', String(S.railOpen))
  railEl.hidden = !S.railOn || !(S.docked || S.railOpen)
  railEl.classList.toggle('over', !S.docked)
  railEl.style.width = S.docked ? S.railW + 'px' : Math.min(380, Math.max(240, S.w - 24)) + 'px'
}
// A row's second line: its beads, the current step's words (soft green "all done" for a small win, "✓ N done" once it folds) and "3
// done · 4 to go". A worker with no list has no second line at all, and a shorter row (rail.js layout).
function todoLine(v) {
  const span = (cls, text) => {
    const e = document.createElement('span')
    e.className = cls
    if (text !== undefined) e.textContent = text
    return e
  }
  const line = span('todo-line')
  const beads = span('beads')
  for (const x of v.beads) beads.appendChild(span('bead ' + x.state + (x.added ? ' added' : '')))
  line.appendChild(beads)
  if (v.more) line.appendChild(span('more', '+' + v.more))
  line.appendChild(span('step', v.finished ? (v.win ? 'all done' : '✓ ' + v.done + ' done') : v.now || 'next: ' + (v.items.find((x) => x.state === 'todo') || { text: '' }).text))
  if (!v.finished) line.appendChild(span('count', v.done + ' done · ' + v.left + ' to go'))
  return line
}
// Built fresh from the snapshot, then patched into the list (panel/patch.js): a row or card that draws the same is the same node after
// a post, so its hover card, focus and the list's scroll stay. A row's listeners read row._live (its worker now), not the worker it was
// built with, so a kept row acts on the latest snapshot.
// The rail's side of a hovered bot (lightUp): its workers' rows are lit, the others dim (orbit.css [data-lit]).
function lightRail() {
  const b = spotBot()
  S.litBot = b ? b.bot.id : null
  if (b) railEl.dataset.lit = 'on'
  else delete railEl.dataset.lit
  for (const r of S.railRows.values()) {
    if (b && r._live.botId === b.bot.id) r.dataset.lit = 'on'
    else delete r.dataset.lit
  }
}
function renderRail() {
  const cs = S.rail || []
  const now = Date.now()
  let fold = null
  for (const st of S.stars || []) if (fold === null || st.foldAt < fold) fold = st.foldAt
  showRail()
  const past = $('rail-past') // the history's line: with no Center there is no sun, so no sun's card to say it
  past.textContent = historyLine(S.raw && S.raw.history)
  past.hidden = !past.textContent
  const bots = new Set(cs.flatMap((c) => c.bots))
  const out = OrbitRail.workersOut(cs)
  $('rail-sum').textContent = out ? out + (out === 1 ? ' worker' : ' workers') + ' from ' + bots.size + (bots.size === 1 ? ' bot' : ' bots') : ''
  const list = $('rail-list')
  const hid = $('rail-filter')
  hid.hidden = !S.railHid
  hid.replaceChildren(...(S.railHid ? [el('span', '', 'The filter hides ' + S.railHid + (S.railHid === 1 ? ' worker · ' : ' workers · ')), el('span', 'all', 'show all')] : []))
  if (!cs.length && S.railHid) {
    OrbitPatch.patch(list, [])
    S.railRows = new Map()
    return foldWinsAt(fold)
  }
  if (!cs.length) {
    const p = document.createElement('p')
    p.className = 'rail-empty'
    p.textContent = 'No workers out. When a bot starts one, it shows here.'
    OrbitPatch.patch(list, [p])
    S.railRows = new Map()
    return foldWinsAt(fold)
  }
  const L = OrbitRail.layout(cs, { large: app.dataset.labels === 'large' })
  const inner = document.createElement('div')
  inner.className = 'rail-in'
  inner.style.height = L.h + 'px'
  cs.forEach((c, k) => {
    const at = L.cards[k]
    const card = document.createElement('section')
    card.className = 'rail-card'
    card.dataset.card = c.planet
    card.style.top = at.y + 'px'
    card.style.height = at.h + 'px'
    card.appendChild(planetThumb(c.planet))
    const h = document.createElement('h4')
    h.textContent = c.name
    card.appendChild(h)
    // "home of <bot>" for a bot bound to this planet (Orbit 1.2), "from <bot>" for the rest, then how long
    const from = document.createElement('div')
    from.className = 'from'
    const home = homeOf(c.planet) // every bot that lives here, with a worker out or not: nothing in the sky says it
    const away = c.bots.filter((n) => !home.includes(n))
    const part = (text, cls) => {
      const s = document.createElement('span')
      if (cls) s.className = cls
      s.textContent = text
      from.appendChild(s)
    }
    if (home.length) part('home of ' + home.join(', '), 'home')
    if (home.length && away.length) part(' · ')
    if (away.length) part('from ' + away.join(', '))
    part(c.since ? ' · working ' + fmtClock(c.since) : ' · done')
    if (c.offSky) part(' · not in the sky', 'off') // its project is hidden in Orca's sidebar or unchecked here (rail.js cards)
    card.appendChild(from)
    c.workers.forEach((w, i) => {
      const row = document.createElement('button')
      row.type = 'button'
      const stuck = w.quiet !== undefined
      row.className = 'rail-row ' + rowLook(w) + (stuck ? ' stuck' : '')
      row.style.top = at.rows[i].y - at.y + 'px'
      row.dataset.card = c.planet
      row.dataset.id = w.id
      if (S.litBot === w.botId) row.dataset.lit = 'on' // as lightRail left it, so a post does not touch a lit row
      row.title = w.label + ' · from ' + w.bot + ' · click: ' + RAIL_GO[railGo(w)](w)
      row.appendChild(astroIcon(w))
      const task = document.createElement('span')
      task.className = 'task'
      task.textContent = w.label
      row.appendChild(task)
      const st = document.createElement('span')
      st.className = 'state'
      st.textContent = stuck ? 'no progress ' + fmtSpan(w.quiet) : ROW_STATE[rowLook(w)]
      row.appendChild(st)
      const v = OrbitRail.todoView(w.todo, now)
      if (v) row.appendChild(todoLine(v))
      else row.className += ' plain'
      if (v && v.win) row.className += ' win'
      if (v && v.foldAt && (fold === null || v.foldAt < fold)) fold = v.foldAt
      row._live = w
      row.addEventListener('click', () => focusWorker(row._live))
      // its card (to-do beads): the whole list one hover away, beside the rail
      row.addEventListener('mouseenter', (ev) => {
        if (S.pinnedId) return
        if (ev && Number.isFinite(ev.clientX)) S.pointer = { x: ev.clientX, y: ev.clientY }
        S.rowCard = row._live.id
        showCard({ kind: 'worker', w: row._live, row }, false)
      })
      row.addEventListener('mouseleave', () => {
        if (S.rowCard !== row._live.id) return
        S.rowCard = null
        if (!S.pinnedId) hideCard()
      })
      card.appendChild(row)
    })
    inner.appendChild(card)
  })
  OrbitPatch.patch(list, [inner])
  // the rows as they are in the list now: kept ones and new ones
  S.railRows = new Map()
  const walk = (n) => {
    for (const c of Array.from(n.children || [])) {
      if (c._live && String(c.className).split(' ').includes('rail-row')) S.railRows.set(c._live.id, c)
      else walk(c)
    }
  }
  walk(list)
  foldWinsAt(fold)
}
// A small win folds on its own after 10 minutes, with no new snapshot: the rail and the stars are drawn again then.
function foldWinsAt(at) {
  if (S.foldTimer) clearTimeout(S.foldTimer)
  S.foldTimer = null
  if (at === null) return
  S.foldTimer = setTimeout(() => {
    S.foldTimer = null
    S.stars = OrbitRail.winStars(S.winLists || [], Date.now())
    renderRail()
    kick()
  }, Math.max(0, at - Date.now()) + 50)
}
// Where a click on a rail row goes: the worker's terminal pane; with none (a chat worker: Orca lists no terminal for it) its workspace,
// where its chat tab is (orbit.reveal, workspace.open); with no workspace either, or one Orca does not show, its bot's chat
// (orbit.bot.open). The row's hint (its title) says which before the click.
const railGo = (w) => (w.terminalId ? 'pane' : w.workspaceId ? 'workspace' : 'chat')
const RAIL_GO = {
  pane: () => 'focus its terminal pane',
  workspace: () => 'show its workspace, where its chat tab is',
  chat: (w) => 'open ' + w.bot + "'s chat"
}
async function focusWorker(w) {
  const note = $('rail-note')
  if (!w.terminalId) {
    if (!w.workspaceId) return openWorkerBot(w)
    try {
      const r = await orca.plugin.request('orbit.reveal', { workspaceId: w.workspaceId })
      if (r && r.opened) return void (note.textContent = w.label + ' runs as a chat, not a terminal: showed its workspace, where its chat tab is.')
    } catch {}
    return openWorkerBot(w)
  }
  try {
    const r = await orca.plugin.request('orbit.focus', { terminalId: w.terminalId })
    note.textContent = r && r.focused ? 'Focused ' + w.label + '.' : (r && r.message) || 'Orca did not move to the pane (a newer focus request won).'
  } catch (e) {
    note.textContent = 'Could not focus the pane: ' + (e.code || e.message)
  }
}
async function openWorkerBot(w) {
  const note = $('rail-note')
  try {
    const r = await orca.plugin.request('orbit.bot.open', { id: w.botId })
    note.textContent = r && r.ok ? w.label + ' has no terminal pane or workspace to show: opened ' + w.bot + "'s chat." : (r && r.message) || 'Could not open ' + w.bot + "'s chat."
  } catch (e) {
    note.textContent = 'Could not open ' + w.bot + "'s chat: " + (e.code || e.message)
  }
}
// Open over the sky (not docked): a click outside or Esc closes it (OVERLAYS)
const railOver = () => S.railOn && S.railOpen && !S.docked
function toggleRail(open) {
  S.railOpen = open
  showRail()
  placeAway()
}
railBtn.addEventListener('click', () => toggleRail(!S.railOpen))
$('rail-filter').addEventListener('click', () => filterSky(null))

// ---------------------------------------------------------------- since you left (the away card; away.js, src/away.ts)
// The panel tells the worker it is visible (orbit.seen) when it loads, when it is shown again and every SEEN_MS while shown. After 15 min
// or more with no word from it the worker answers with the card: "While you were away · 2h 14m" on top of the rail, one line per kind of
// change; a click on a line shows only those bots and workers in the sky (again, or Esc, for everyone). × or a minute folds it to one line
// ("Since 9:41 · 3 done · 1 failed · 2 new waits") until the next absence; a click on that line opens it again. Red only on failed.
const awayEl = $('away')
const SEEN_MS = 30 * 1000
const AWAY_OPEN_MS = 60 * 1000
async function seen(extra) {
  if (document.hidden) return
  try {
    const r = await orca.plugin.request('orbit.seen', extra || {})
    if (r && 'away' in r) setAway(r.away)
  } catch (e) {
    // an older worker (or the second screen port) has no orbit.seen: no card
  }
}
function setAway(card) {
  const fresh = !!card && (!S.away || S.away.to !== card.to)
  S.away = card || null
  if (fresh) {
    S.awayOpen = !card.folded
    if (S.awayOpen) setTimeout(() => foldAway(), AWAY_OPEN_MS)
  }
  if (!card) S.onlyAway = null
  renderAway()
}
function foldAway() {
  if (!S.away || !S.awayOpen) return
  S.awayOpen = false
  seen({ fold: true })
  renderAway()
}
function filterAway(line) {
  const same = S.onlyAway && S.onlyAway.kind === line.kind
  S.onlyKind = null
  S.onlyAway = same ? null : { kind: line.kind, keys: new Set([...line.filters, ...line.keys]) }
  if (S.raw) apply(S.raw)
}
function renderAway() {
  const card = S.away
  awayEl.hidden = !card
  if (!card) {
    railEl.style.paddingTop = ''
    if (S.awayBox) fitAwaySky()
    return
  }
  const stuck = S.raw ? OrbitRail.stuckBots(S.raw.bots, Date.now(), stuckAfterMs(S.raw), NEED) : []
  const lines = OrbitAway.withStuck(card, stuck)
  const kids = []
  if (S.awayOpen) {
    const head = el('div', 'away-head')
    el('span', 'away-title', 'While you were away · ' + OrbitAway.span(card.to - card.from), head)
    kids.push(head)
    const x = el('button', 'away-x', '×')
    x.type = 'button'
    x.setAttribute('aria-label', 'Fold to one line')
    x.addEventListener('click', () => foldAway())
    kids.push(x)
    for (const l of lines) {
      const b = el('button', 'away-line ' + l.kind + (S.onlyAway && S.onlyAway.kind === l.kind ? ' on' : ''))
      b.type = 'button'
      el('b', '', String(l.n), b)
      el('span', 'what', OrbitAway.what(l), b)
      el('span', 'names', l.labels.join(', '), b)
      b.title = l.labels.join('\n')
      b.addEventListener('click', () => filterAway(l))
      kids.push(b)
    }
    kids.push(el('div', 'away-hint', S.onlyAway ? 'click the line again (or Esc) to show everyone' : 'click a line to show only those in the sky'))
  } else {
    const f = el('button', 'away-fold')
    f.type = 'button'
    f.title = 'While you were away · ' + OrbitAway.span(card.to - card.from) + ': click to open'
    OrbitAway.foldParts(lines, card.from).forEach((p, i) => {
      if (i) el('span', 'sep', ' · ', f)
      el('span', typeof p === 'string' ? 'since' : 'part ' + p.kind, typeof p === 'string' ? p : p.text, f)
    })
    el('span', 'chev', ' ›', f)
    f.addEventListener('click', () => {
      S.awayOpen = true
      renderAway()
    })
    kids.push(f)
  }
  awayEl.replaceChildren(...kids)
  awayEl.classList.toggle('folded', !S.awayOpen)
  awayEl.classList.toggle('over', !S.docked)
  S.awayH.clear() // other words: another height at the same width
  fitAwaySky()
}
// The card came, went, opened or folded: the sky fits again round it (fitAway).
function fitAwaySky() {
  const was = [S.sx, S.sy, String(S.awayBox)].join()
  refit()
  relayout()
  if (was !== [S.sx, S.sy, String(S.awayBox)].join()) kick()
}
// The folded line's height at a width, read from the page once per width and words.
function awayHeight(w) {
  const k = w + '|' + (app.dataset.labels || '')
  if (!S.awayH.has(k)) {
    awayEl.style.width = w + 'px'
    S.awayH.set(k, awayEl.offsetHeight)
  }
  return S.awayH.get(k)
}
// On top of the rail (docked, or open over the sky): as wide as the rail, whose own head moves down under it. Folded over the open sky:
// its box in the corner (fitAway).
function placeAway() {
  if (!S.away) return
  const w = S.docked ? S.railW : Math.min(380, Math.max(240, S.w - 24))
  const own = S.awayBox && !S.railOpen
  awayEl.style.width = (own ? S.awayBox[2] - S.awayBox[0] : w - 28) + 'px'
  railEl.style.paddingTop = 14 + awayEl.offsetHeight + 12 + 'px'
}
if (document.addEventListener) document.addEventListener('visibilitychange', () => seen())
setInterval(() => seen(), SEEN_MS)
seen()

// ---------------------------------------------------------------- data

function announce(snap) {
  const planets = snap.planets.length // every planet drawn, busy or idle
  // D21: the count is the dots on screen (one per agent) plus the sun's agent when it runs, never a second source
  // A bot's worker is no agent dot (concept 3): it is counted as a worker out, and named in the rail.
  const agents = S.bodies.filter((b) => b.kind === 'moonlet').length + (snap.sunAgent ? 1 : 0)
  const out = OrbitRail.workersOut(S.rail || [])
  // The screen reader's line, and only its own: on screen the dots, the counts and the gear menu (snap.notes) say it.
  const said = agents + (agents === 1 ? ' agent' : ' agents') + ' · ' + planets + (planets === 1 ? ' project' : ' projects') + (snap.bots && snap.bots.length ? ' · ' + snap.bots.length + (snap.bots.length === 1 ? ' bot' : ' bots') + botBusy(snap.bots) : '') + (out ? ' · ' + out + (out === 1 ? ' worker' : ' workers') + ' out' : '') + (NEED.list.length ? ' · ' + NEED.list.length + ' need you' : '') + (snap.notes && snap.notes.length ? ' · ' + snap.notes.join(', ') : '')
  // Nothing to draw (no project, no sun, no bot): say how to get something on the sky instead of an empty panel.
  const empty = planets === 0 && !(snap.sun && snap.sun.mode !== 'none') && !(snap.inner && snap.inner.length) && !snap.sunAgent && !(snap.bots && snap.bots.length)
  $('empty').hidden = !empty
  $('sr').textContent = said + (snap.sources && snap.sources.down ? '. ' + snap.sources.down : '') + (empty ? '. ' + $('empty').textContent : '')
}

// ---------------------------------------------------------------- the decide-now drawer (Orbit 1.3; panel/decide.js draws it)
// Closed, the star in the middle has the count (star.js). D, a click on the star or Enter on it toggles the drawer. Open: about 30% of
// the sky wide on a big panel, never under DECIDE_MIN_W (the sidebar keeps a 40 px strip of sky), as tall as its content.
const decideUi = { expanded: new Set(), busy: null, msg: {}, pending: new Map(), flying: new Set(), handed: new Map(), focus: null, win: null, still: false }
const DECIDE_MIN_W = 320 // 30% of a 1110 px panel's sky is too narrow for a card's buttons
// Undo over ask (docs/DESIGN.md): a pick waits out a grace window before it goes, so it can be taken back. A handoff cannot be recalled
// once Orca delivers it, so the window is the undo. It is not a draft: closing the drawer leaves the timer running, and closing the panel
// (pagehide) sends every pick still in its window at once.
const DECIDE_GRACE_MS = 6000
const pendKey = (key, qi) => key + '|' + qi
// Sends go one at a time through the existing path (the worker reads the item again and sends once).
let decideChain = Promise.resolve()
function sendDecide(key, qi, label) {
  const pk = pendKey(key, qi)
  decideUi.flying.add(pk) // queued or in flight: still answered, until the worker says it was not sent
  decideChain = decideChain.then(async () => {
    decideUi.busy = key
    decideUi.msg[key] = 'Reading the item again…'
    renderDecide()
    try {
      const r = await orca.plugin.request('orbit.decide.choose', { key, qi, label })
      decideUi.msg[key] = r && r.sent ? '' : (r && r.message) || '' // sent: the handed line says it, and keeps saying it truly
      if (r && r.sent) decideUi.handed.set(pendKey(key, qi), r.sent) // shown as handed before the next snapshot says so
    } catch (e) {
      decideUi.msg[key] = 'Nothing was sent: ' + (e.message || e.code || 'the worker did not answer') + '.'
    }
    decideUi.flying.delete(pk)
    decideUi.busy = null
    renderDecide()
  })
  return decideChain
}
// The window is over (or the panel is going): the pick goes out, unless it was undone.
function fireDecide(pk) {
  const p = decideUi.pending.get(pk)
  if (!p) return
  decideUi.pending.delete(pk)
  clearTimeout(p.timer)
  sendDecide(p.key, p.qi, p.label)
}
function pickDecide(it, qi, label) {
  const pk = pendKey(it.key, qi)
  if (!S.snap || !S.snap.decide || S.snap.decide.readOnly || decideUi.pending.has(pk) || (it.sent && it.sent[String(qi)])) return
  const timer = setTimeout(() => fireDecide(pk), DECIDE_GRACE_MS)
  decideUi.pending.set(pk, { key: it.key, qi, label, bot: it.bot, timer })
  decideUi.msg[it.key] = ''
  if (S.decideRound) S.decideRound.decided.set(it.key, Date.now())
  renderDecide()
}
function undoDecide(it, qi) {
  const pk = pendKey(it.key, qi)
  const p = decideUi.pending.get(pk)
  if (!p) return
  decideUi.pending.delete(pk)
  clearTimeout(p.timer)
  const R = S.decideRound
  if (R && !it.questions.some((_, i) => decideUi.pending.has(pendKey(it.key, i)) || decideUi.handed.has(pendKey(it.key, i)))) R.decided.delete(it.key)
  renderDecide()
}
// ---- a decide round (docs/DESIGN.md: round, stay where you are, small win, fold): the drawer opens on the oldest open wait; 1, 2, 3…
// pick an option of its first open question (the same undo window as a click), → or Enter the next wait, ← the one before, Esc closes.
// No key opens a chat, focuses a terminal or moves Orca's focus. When nothing in the drawer is left open the round ends with one quiet
// line, "3 decided in 1m 40s", that folds after DECIDE_WIN_MS; under still sky it does not rise.
const DECIDE_WIN_MS = 8000
const chosen = (it, qi) => !!((it.sent && it.sent[String(qi)]) || [decideUi.pending, decideUi.flying, decideUi.handed].some((m) => m.has(pendKey(it.key, qi))))
const firstOpenQi = (it) => it.questions.findIndex((_, qi) => !chosen(it, qi))
const decideList = () => OrbitDecide.oldestFirst(decideItems().filter((it) => !it.handed)) // a handed answer has nothing left to pick
const decideFocused = () => decideList().find((it) => it.key === decideUi.focus) || null
function decideMove(d) {
  const list = decideList()
  const i = list.findIndex((it) => it.key === decideUi.focus)
  const next = list[Math.max(0, Math.min(list.length - 1, i + d))]
  if (!next) return
  decideUi.focus = next.key
  renderDecide()
  seeFocus()
}
function decidePickKey(n) {
  const it = decideFocused()
  const qi = it ? firstOpenQi(it) : -1
  const label = qi >= 0 ? it.questions[qi].options[n - 1] : undefined
  if (label !== undefined) pickDecide(it, qi, label)
}
const span = (ms) => {
  const t = Math.max(0, Math.round(ms / 1000))
  const m = Math.floor(t / 60)
  return m ? m + 'm' + (t % 60 ? ' ' + (t % 60) + 's' : '') : t + 's'
}
// The small win, or null. Shown once all is answered; an undo takes it back; once folded the round is over.
function roundWin(items) {
  const R = S.decideRound
  if (!R || R.done || !R.decided.size) return null
  if (!items.every((it) => firstOpenQi(it) < 0)) {
    clearTimeout(R.foldTimer)
    R.foldTimer = null
    return null
  }
  if (!R.foldTimer) R.foldTimer = setTimeout(() => ((R.done = true), (R.foldTimer = null), renderDecide()), DECIDE_WIN_MS)
  return R.decided.size + ' decided in ' + span(Math.max(...R.decided.values()) - R.start)
}
// the round's keys, while the drawer is open (orbit.js's one keydown listener calls this first); true when the key was ours
function decideKey(e) {
  if (!S.decideOpen || (S.snap && S.snap.decide && S.snap.decide.readOnly)) return false
  if (/^[1-9]$/.test(e.key)) return decidePickKey(Number(e.key)), true
  if (e.key === 'ArrowRight' || (e.key === 'Enter' && !(e.target && e.target.tagName === 'BUTTON'))) return decideMove(1), true
  if (e.key === 'ArrowLeft') return decideMove(-1), true
  return false
}
addEventListener('pagehide', () => [...decideUi.pending.keys()].forEach(fireDecide))
// How wide the open drawer is, and the strip of sky it takes: all of it with the rail docked, none in the sidebar (it opens over the sky).
function drawerWidth() {
  const sky = S.docked ? S.sw : S.w
  const room = Math.max(0, sky - 40) // a strip of sky always shows beside the drawer
  return Math.round(S.w >= OrbitRail.RAIL_MIN || S.docked ? Math.min(room, Math.max(DECIDE_MIN_W, sky * 0.3)) : room)
}
const drawerStrip = () => (S.docked && S.decideOpen ? drawerWidth() : 0)
// The drawer opened or closed beside a docked sky: the sky fits again. What was hovered is no longer under the pointer, so it is let go.
function fitDrawer() {
  if (S.dl === drawerStrip()) return
  refit()
  relayout()
  if (!S.hold && S.hoverId) {
    S.hoverId = null
    if (!S.pinnedId) hideCard()
  }
  kick()
}
const decideItems = () => (S.snap && S.snap.decide && S.snap.decide.on !== false && S.snap.decide.items) || []
// The drawer's rows: snapshot.needs in its order, so the star, the drawer's head and the scoreboard all show this list's length. An entry
// with a decide item is that item's card or row; an agent, or a bot that asks with no item, is a plain row.
const waitingRows = () => NEED.list
// Below them, not counted: the answers handed to a bot that has not taken them yet (item.handed, and not in snapshot.needs).
function drawerRows() {
  const items = new Map(decideItems().map((it) => ['item:' + it.key, it]))
  const handed = OrbitDecide.oldestFirst(decideItems().filter((it) => it.handed && !NEED.need('item:' + it.key)))
  return [...waitingRows().map((need) => (items.has(need.id) ? { item: items.get(need.id) } : { need })), ...handed.map((item) => ({ item }))]
}
/** The bot's items that wait on the person, oldest first. */
const botItems = (x) => OrbitDecide.oldestFirst(decideItems().filter((it) => it.botId === x.id && NEED.need('item:' + it.key)))
function toggleDecide(open) {
  const want = open === undefined ? !S.decideOpen : !!open
  const was = !!S.decideOpen
  S.decideOpen = want && drawerRows().length > 0
  if (S.decideOpen && !was) {
    // a new round: on the oldest open wait (renderDecide picks it)
    S.decideRound = { start: Date.now(), decided: new Map(), done: false, foldTimer: null }
    decideUi.focus = null
    if (S.pinnedId === 'sun') unpin()
    // the star may lie under the drawer now: let go of a hover on it, which would hold the sky still
    if (!S.hold && S.hoverId === 'sun') {
      S.hoverId = null
      hideCard()
    }
  }
  if (!S.decideOpen && S.decideRound) {
    clearTimeout(S.decideRound.foldTimer)
    S.decideRound = null
  }
  renderDecide()
  // the keyboard follows it in from the star, so Enter there goes to the next question
  if (S.decideOpen && !was && document.activeElement === $('star')) $('decide').focus()
}
// ---------------------------------------------------------------- the star in the middle (star.js decides, render() draws, this is its button)
// What it says now. Worked out again on every snapshot and on the calm line's tick, so midnight makes a question old with no new snapshot.
function renderStar() {
  const items = new Map(decideItems().map((it) => ['item:' + it.key, it]))
  const ask = (need) => {
    const it = items.get(need.id)
    if (it) return { text: (it.questions[Math.max(0, firstOpenQi(it))] || {}).prompt || it.title, who: it.bot }
    return need.kind === 'bot' ? { text: OrbitDecide.askText(need), who: need.label } : { text: need.label, who: '' }
  }
  const was = S.star
  S.star = OrbitStar.view(waitingRows(), Date.now(), { ask, age: OrbitDecide.AGE, readOnly: !!(S.snap && S.snap.decide && S.snap.decide.readOnly), stuck: S.who && S.who.stuck ? S.who.stuck.length : 0 })
  const b = $('star')
  b.setAttribute('aria-label', S.star.label)
  b.setAttribute('aria-expanded', S.decideOpen ? 'true' : 'false')
  if (was.old !== S.star.old || was.n !== S.star.n) kick()
}
// The button lies on the drawn star. It is out of the tab order while the star cannot be seen: under the open drawer, or off a zoomed sky.
function placeStar() {
  const b = $('star')
  const sun = S.byId.get('sun')
  if (!sun || !S.w) return
  const r = starR() + 2
  const x = scrX(sun.x)
  const y = scrY(sun.y)
  const box = $('decide')
  const under = S.decideOpen && x - r < drawerWidth() && y - r < box.offsetHeight
  b.hidden = under || x < S.dl || x > S.sw || y < 0 || y > S.h
  const at = { left: x - r, top: y - r, width: 2 * r, height: 2 * r }
  for (const k in at) {
    const v = at[k].toFixed(1) + 'px'
    if (b.style[k] !== v) b.style[k] = v
  }
}
// The drawer closed under the keyboard: it lands on the star, or on "← all" when a zoom has the star out of view. A focus the person has
// put elsewhere stays. The star's card does not open by itself then (S.starQuiet).
function keysToStar(inside) {
  const at = document.activeElement
  if (!inside && at && at !== document.body && !$('decide').contains(at)) return
  placeStar()
  S.starQuiet = true
  $(S.byId.has('sun') && $('star').hidden ? 'back' : 'star').focus()
  S.starQuiet = false
}
const restCard = () => (S.starFocus ? showCard(S.byId.get('sun'), false) : hideCard())
$('star').addEventListener('click', starGo)
$('star').addEventListener('focus', () => {
  if (S.starQuiet || S.pinnedId || !S.byId.has('sun')) return
  S.starFocus = true
  showCard(S.byId.get('sun'), false)
})
$('star').addEventListener('blur', () => {
  if (!S.starFocus) return
  S.starFocus = false
  if (!S.pinnedId && !S.hoverId) hideCard()
})
function renderDecide() {
  const items = decideItems()
  const box = $('decide')
  if (!drawerRows().length) S.decideOpen = false
  fitDrawer()
  renderStar()
  const inside = !S.decideOpen && !box.hidden && box.contains(document.activeElement)
  box.hidden = !S.decideOpen
  if (inside) keysToStar(true)
  if (!S.decideOpen) return
  const live = new Set(items.map((i) => i.key))
  for (const k of [...decideUi.expanded]) if (!live.has(k)) decideUi.expanded.delete(k)
  for (const k of [...decideUi.handed.keys()]) if (!live.has(k.slice(0, k.lastIndexOf('|')))) decideUi.handed.delete(k)
  const list = decideList()
  if (!list.some((it) => it.key === decideUi.focus)) {
    const first = list.find((it) => firstOpenQi(it) >= 0) || list[0]
    decideUi.focus = first ? first.key : null
  }
  decideUi.win = roundWin(items)
  decideUi.still = !!S.reduced
  box.style.width = drawerWidth() + 'px'
  OrbitDecide.render(box, { rows: drawerRows(), n: waitingRows().length, readOnly: !!(S.snap.decide && S.snap.decide.readOnly) }, decideUi, {
    close: () => toggleDecide(false),
    expand: (it) => {
      decideUi.expanded.add(it.key)
      renderDecide()
    },
    choose: (it, qi, label) => pickDecide(it, qi, label),
    undo: (it, qi) => undoDecide(it, qi),
    open: (it) => openDecideChat(it),
    chat: (need) => openNeedChat(need),
    answer: (it) => openDecideChat(it, true)
  }, Date.now())
  markMore()
}
// data-more: the drawer's list has more below what shows, so its bottom edge fades (orbit.css)
function markMore() {
  const box = $('decide')
  const list = [...box.children].find((c) => c.className === 'dlist')
  if (list && list.scrollHeight - list.scrollTop - list.clientHeight > 1) box.dataset.more = '1'
  else delete box.dataset.more
}
$('decide').addEventListener('scroll', markMore, true) // the list's own scroll does not bubble
// The item a bot that needs you waits on: its oldest wait in the drawer with a question still open (else its oldest), or null. A bot
// that does not need you has none here, so a click on it opens its chat as before.
function botWait(x) {
  if (!NEED.bot(x)) return null
  const mine = botItems(x)
  return mine.find((it) => firstOpenQi(it) >= 0) || mine[0] || null
}
// A click on a bot that needs you: the drawer opens on its item, as a full card and the focus of the round; nothing navigates.
function openDecideAt(it) {
  toggleDecide(true)
  if (!S.decideOpen) return
  decideUi.focus = it.key
  hideCard()
  renderDecide()
  seeFocus()
}
// the round's card comes into view when a click in the sky or an arrow key picks it
function seeFocus() {
  const c = $('decide').querySelector('[data-focus]')
  if (c && c.scrollIntoView) c.scrollIntoView({ block: 'nearest' })
}
// the card controls that navigate, never a key: "Open chat ↗", the same call as a click on the bot in the sky,
// and "Answer in Orca" on an answer nobody took: the item itself, with Orca's own buttons (key names it)
async function openDecideChat(it, item) {
  if (!it || S.snap.decide.readOnly) return
  try {
    const r = await orca.plugin.request('orbit.bot.open', item ? { id: it.botId, key: it.key } : { id: it.botId })
    decideUi.msg[it.key] = r && r.ok ? '' : (r && r.message) || 'Could not open ' + (item ? 'it' : 'its chat') + '.'
  } catch (e) {
    decideUi.msg[it.key] = 'Could not open ' + (item ? 'it' : 'its chat') + ': ' + (e.message || e.code || 'the worker did not answer') + '.'
  }
  renderDecide()
}
// A plain row's "Open chat": the bot's chat; an agent's terminal, or its workspace when it runs as a chat (the rail's two calls).
async function openNeedChat(n) {
  const [name, data] = n.kind !== 'agent' ? ['orbit.bot.open', { id: n.botId }] : n.terminalId ? ['orbit.focus', { terminalId: n.terminalId }] : ['orbit.reveal', { workspaceId: n.workspaceId }]
  try {
    const r = await orca.plugin.request(name, data)
    decideUi.msg[n.id] = r && (r.ok || r.focused || r.opened) ? '' : (r && r.message) || 'Orca did not open it.'
  } catch (e) {
    decideUi.msg[n.id] = 'Could not open it: ' + (e.message || e.code || 'the worker did not answer') + '.'
  }
  renderDecide()
}
// The legend, behind the ? by the gear
function toggleLegend(open) {
  S.legendOpen = open
  $('legend').hidden = !open
  $('help').setAttribute('aria-expanded', String(open))
  if (open) hideCard()
}
$('help').addEventListener('click', () => toggleLegend(!S.legendOpen))
// What opens over the sky: `in` is what counts as inside it, with the control that opens it (its own click toggles). A pointer press
// anywhere else closes it. That press's click is swallowed in the capture phase, so the click that closes never also opens a bot's chat,
// focuses a terminal or presses a button: a stray close does not act. The away card lies on top of the open list, so it is inside it.
const OVERLAYS = [
  { on: () => S.decideOpen, in: ['decide'], close: () => toggleDecide(false) },
  { on: () => S.legendOpen, in: ['legend', 'help'], close: () => toggleLegend(false), focus: 'help' },
  { on: railOver, in: ['rail', 'rail-btn', 'away'], close: () => toggleRail(false), focus: 'rail-btn' }
]
let outsideSwallow = false
addEventListener('pointerdown', (ev) => {
  outsideSwallow = false
  if (ev.button > 0) return
  for (const o of OVERLAYS) {
    if (!o.on() || o.in.some((id) => $(id).contains(ev.target))) continue
    outsideSwallow = true
    o.close()
  }
}, true)
// a press that ends in a drag has no click: drop the flag once the release is done, so a later keyboard click is not eaten
addEventListener('pointerup', () => outsideSwallow && setTimeout(() => (outsideSwallow = false), 0), true)
addEventListener('click', (ev) => {
  if (!outsideSwallow) return
  outsideSwallow = false
  ev.stopPropagation()
  ev.preventDefault()
}, true)

// ---------------------------------------------------------------- the scoreboard (Orbit 1.3; panel/score.js counts)
// One quiet line, right-aligned in the header: counts in grey, only the dots coloured. Hover a count to list who; click it to show only
// them in the sky (click again, or Esc, to show everyone). The one other text is
// trouble, in red at the left, only while there is some: a data source that stopped answering (snapshot.sources), or Orca out of reach.
const SCORE_KINDS = ['working', 'waiting', 'failing', 'stuck']
function renderScore(raw) {
  S.down = (raw.sources && raw.sources.down) || null
  S.who = OrbitScore.who(raw)
  // stuck workers: "N stuck" in amber, only above 0; a click shows only their bots
  const stuck = OrbitRail.stuckBots(raw.bots, Date.now(), stuckAfterMs(raw), NEED)
  S.stuckKey = JSON.stringify(stuck.map((w) => w.id))
  S.who.stuck = stuck.map((w) => ({ key: 'bot:' + w.bot, label: w.label + ' · ' + w.name + ' · ' + fmtSpan(w.quiet) }))
  for (const k of SCORE_KINDS) {
    const b = $('score-' + k)
    const n = S.who[k].length
    b.classList.toggle('some', n > 0)
    b.classList.toggle('on', S.onlyKind === k)
    b.setAttribute('aria-pressed', S.onlyKind === k ? 'true' : 'false')
    b.setAttribute('aria-label', n + ' ' + k)
  }
  renderCalm(raw)
}
// "Nothing needs you" (docs/DESIGN.md, next idea 2): once nothing has waited for 10 min the plain words, with how long, take the place of
// "0 waiting"; grey, no dot, nothing to click. Dusk: after about 90 min of deciding a faint warm horizon comes in; a 30 min break folds it.
// From the waiting count alone (OrbitScore.calm); CALM_TICK_MS keeps the minutes current with no new snapshot.
const CALM_TICK_MS = 30 * 1000
function renderCalm(raw) {
  const now = Date.now()
  // snapshot.needs counts an item in the decide drawer too, even when its bot no longer shows as waiting
  S.calm = OrbitScore.calm(S.calm, OrbitScore.needsOf(raw).list.length, now)
  const v = OrbitScore.calmView(S.calm, now)
  const c = $('score-calm')
  c.hidden = v.quiet == null
  S.quiet = v.quiet
  fitHeader()
  renderDusk(raw, v.dusk)
}
// What the header says at this width (score.js header): every count in words when there is room; then no zero counts and a short button;
// then the counts as numbers (the dot's shape and the hint say which), so "Out working" and the gear are always whole.
const HEAD_FONT = '600 13px "Space Grotesk", system-ui, -apple-system, "Segoe UI", sans-serif' // the widest the header's text gets
function fitHeader() {
  const st = $('status')
  st.title = S.down || ''
  if (!S.who) return void (st.textContent = S.down || '') // no snapshot yet
  const quiet = S.quiet == null ? null : fmtSpan(S.quiet)
  const keep = g.font
  g.font = HEAD_FONT
  const h = OrbitScore.header({ counts: SCORE_KINDS.map((k) => ({ k, n: S.who[k].length, on: S.onlyKind === k })), quiet, out: railBtn.hidden ? null : S.out || 0, back: !!S.zoomId, down: S.down, w: S.w || 1e6 }, (t) => g.measureText(t).width)
  g.font = keep
  app.dataset.head = String(h.level)
  st.textContent = h.down || ''
  for (const k of SCORE_KINDS) {
    const b = $('score-' + k)
    b.hidden = h.counts[k] === null
    b.textContent = h.counts[k] || ''
    const n = S.who[k].length
    b.title = (h.level > 1 ? n + ' ' + k + ' · ' : '') + (n ? (S.onlyKind === k ? 'Click to show everyone' : 'Click to show only these in the sky') : 'None ' + k)
  }
  $('score-calm').textContent = h.quiet || ''
  $('score-calm').title = quiet ? 'Nothing needs you · ' + quiet : ''
  if (!railBtn.hidden) railBtn.textContent = h.out
  $('back').textContent = h.back
}
function renderDusk(raw, dusk) {
  const on = !(raw.settings && raw.settings.dusk === false) && dusk > 0
  const d = $('dusk')
  d.hidden = !on
  d.style.opacity = on ? String(Math.round(dusk * 100) / 100) : '0'
}
;(function calmTick() {
  if (S.raw) (renderCalm(S.raw), renderStar())
  setTimeout(calmTick, CALM_TICK_MS)
})()
function showScoreList(kind) {
  const list = $('score-list')
  const rows = (S.who && S.who[kind]) || []
  if (!rows.length) return hideScoreList()
  const kids = [el('div', 'score-list-head', kind === 'waiting' ? 'Waiting on you' : kind === 'failing' ? 'Failed' : kind === 'stuck' ? 'No progress for ' + Math.round(stuckAfterMs(S.raw) / 60000) + ' min or more' : 'Working')]
  for (const r of rows.slice(0, 12)) kids.push(el('div', 'score-list-row', r.label))
  if (rows.length > 12) kids.push(el('div', 'score-list-more', '+' + (rows.length - 12) + ' more'))
  kids.push(el('div', 'score-list-hint', S.onlyKind === kind ? 'click: show everyone' : 'click: show only these in the sky'))
  if (list.replaceChildren) list.replaceChildren(...kids)
  list.hidden = false
}
function hideScoreList() {
  $('score-list').hidden = true
}
function filterSky(kind) {
  S.onlyKind = S.onlyKind === kind || !kind ? null : kind
  S.onlyAway = null
  if (S.raw) apply(S.raw)
}
for (const k of SCORE_KINDS) {
  const b = $('score-' + k)
  b.addEventListener('mouseenter', () => showScoreList(k))
  b.addEventListener('focus', () => showScoreList(k))
  b.addEventListener('mouseleave', hideScoreList)
  b.addEventListener('blur', hideScoreList)
  b.addEventListener('click', () => {
    if (!(S.who && S.who[k].length) && S.onlyKind !== k) return
    filterSky(k)
    showScoreList(k)
  })
}

// A worker goes quiet with no new snapshot: look again every STUCK_TICK_MS; redraw when who is stuck changed, or to bring the minutes up to
// date while someone is.
setInterval(() => {
  if (!S.raw) return
  const ids = OrbitRail.stuckBots(S.raw.bots, Date.now(), stuckAfterMs(S.raw), NEED).map((w) => w.id)
  if (ids.length || JSON.stringify(ids) !== S.stuckKey) apply(S.raw)
}, STUCK_TICK_MS)
function apply(raw) {
  S.raw = raw
  NEED = OrbitScore.needsOf(raw)
  renderScore(raw)
  if (S.onlyKind && !S.who[S.onlyKind].length) S.onlyKind = null // nobody left to show: everyone again
  // a scoreboard count or an away-card line (S.onlyAway) shows only its own in the sky
  const keys = S.onlyAway ? S.onlyAway.keys : S.onlyKind ? new Set(S.who[S.onlyKind].map((r) => r.key)) : null
  const snap = keys ? OrbitScore.only(raw, keys) : raw
  const hoverId = S.hoverId
  const pinned = S.pinnedId
  S.snap = snap
  // A hidden page never runs the ResizeObserver (its callbacks come with a rendering update, as animation frames do), so the canvas would
  // keep no size and frame() would draw nothing: size it here on the first snapshot. A visible panel's observer keeps it up to date after.
  if (!S.w) resize()
  const view = snap.settings || {}
  if (!S.tiltDragging) S.tilt = OrbitTilt.radOf(view.tilt) // missing (an older worker) = top-down
  S.railOn = view.bots === true && Array.isArray(raw.bots) && raw.bots.length > 0 // no bots (no orca CLI, or none made yet): no empty rail
  refit() // the view angle and the bot ring both change how the sky fits
  setSky(view.sky)
  setScenery(view.scenery !== false) // missing = on
  setLabelSize(view.labelSize)
  layout(snap)
  renderRail()
  renderAway()
  // positions need a first pass before anything draws, otherwise bodies flash at 0,0
  place()
  S.hoverId = S.byId.has(hoverId) ? hoverId : null
  S.pinnedId = S.byId.has(pinned) ? pinned : null
  if (S.zoomId && !S.byId.has(S.zoomId)) zoom(null)
  renderDecide() // before the card: the star's says what waits
  const keep = S.byId.get(S.pinnedId || S.hoverId || (S.starFocus ? 'sun' : null))
  const row = !keep && S.rowCard ? S.railRows.get(S.rowCard) : null // a rail row's card stays open while its row is still there
  if (keep) showCard(keep, !!S.pinnedId)
  else if (row) showCard({ kind: 'worker', w: row._live, row }, false)
  else hideCard()
  applyHold()
  renderSettings()
  kick(true)
}

// Which sky is drawn: the Sky setting (light or dark), else (auto, or an older worker with no setting) Orca's theme. A change drops every
// sprite drawn in the old colours and rebuilds the backdrop; the caller lays out and draws again (planets take the sky's tint in layout).
let skySetting = 'auto'
let skyTheme = OrbitSkies.themeNow()
function setSky(setting) {
  skySetting = setting === 'light' || setting === 'dark' ? setting : 'auto'
  const id = OrbitSkies.pick(skySetting, skyTheme)
  OrbitSkies.use(id, skyTheme) // the settings sheet's colours follow the theme too, even when the sky stays
  if (id === SKY.id) return false
  SKY = OrbitSkies.now
  COL = SKY.col
  dropSprites()
  if (S.w) buildBackdrop()
  return true
}
// Orca's theme changed while the panel is open (orca.on('theme'): the class on <html> has already changed)
function onTheme(theme) {
  skyTheme = theme === 'light' ? 'light' : 'dark'
  if (setSky(skySetting) && S.raw) apply(S.raw)
}

// The extra scenery (the `scenery` setting, on unless set false). The deep sky is baked into the backdrop, so a change rebuilds it.
function setScenery(on) {
  if (S.scenery === on) return
  S.scenery = on
  if (S.w) buildBackdrop()
  kick()
}

// The "Label size" setting: the sky's label fonts (LABEL_SIZES), and a mark on the app (data-labels) that orbit.css sizes the hover card
// and the rail's rows by. Missing or unknown = default.
function setLabelSize(k) {
  const key = LABEL_SIZES[k] ? k : 'default'
  const f = LABEL_SIZES[key]
  if (FONT_PLANET === f.planet && FONT_SUN === f.sun && FONT_BOT === f.bot && app.dataset.labels === key) return
  FONT_PLANET = f.planet
  FONT_SUN = f.sun
  FONT_BOT = f.bot
  app.dataset.labels = key
  if (S.pinnedId || S.hoverId) placeCard()
  kick()
}

// The Still sky switch saves the motion setting; the sky stills at once, without waiting for the worker's orbit.motion post.
async function setMotion(motion) {
  try {
    const r = await orca.plugin.request('orbit.motion.set', { motion })
    S.motion = r && typeof r.motion === 'string' ? r.motion : motion
    setReduced()
    setMsg('')
  } catch (e) {
    setMsg('Could not save: ' + (e.code || e.message), true)
    setReduced() // puts the switch back as it was
  }
}
// Under the switch: why the sky is still with the switch off (the system asks), or that it moves against the system's ask ("full").
function stillNote() {
  const mq = matchMedia('(prefers-reduced-motion: reduce)').matches
  if (S.motion === 'auto' && mq) return 'Your system asks for reduced motion, so the sky is still with this off too.'
  if (S.motion === 'full' && mq) return 'Full motion is set (orbit.motion.set), so the sky moves although your system asks for reduced motion.'
  return ''
}

function setReduced() {
  const mq = matchMedia('(prefers-reduced-motion: reduce)').matches
  S.reduced = S.motion === 'reduced' || (S.motion === 'auto' && mq)
  app.classList.toggle('reduced', S.reduced)
  kick()
  if (SET.still) {
    SET.still.checked = S.motion === 'reduced'
    SET.stillNote.textContent = stillNote() // the system's ask can change while the panel is open
  }
}
matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', setReduced)

// Screenshots only (orbit.hover.set): `orca plugin shot` cannot move a pointer over an html panel, so this holds the hover card open on a
// body named by id or name, the pointer at x, y px in the sky (x 'rail': just left of the rail; missing: the body's own spot). null lets go.
function holdHover(h) {
  S.hold = h && (h.id || h.name) ? h : null
  if (!S.hold) {
    if (!S.pinnedId) hideCard()
    S.hoverId = null
  }
  applyHold()
  kick()
}
function applyHold() {
  const h = S.hold
  if (!h || S.pinnedId) return
  const b = S.bodies.find((x) => x.id === h.id || x.name === h.name || (x.bot && x.bot.name === h.name))
  if (!b) return
  const r = cv.getBoundingClientRect()
  const x = h.x === 'rail' ? (S.docked ? S.sw : S.w) - 12 : typeof h.x === 'number' ? h.x : scrX(b.x)
  S.pointer.x = r.left + x
  S.pointer.y = r.top + (typeof h.y === 'number' ? h.y : scrY(b.y))
  S.hoverId = b.id
  showCard(b, false)
}

async function resync(full = true) {
  try {
    apply(await orca.plugin.request('orbit.snapshot', { full }))
  } catch (e) {
    S.down = "can't reach Orca: " + (e.code || e.message)
    fitHeader()
  }
}

;(async () => {
  orca.plugin.on('orbit.snapshot', (snap) => apply(snap))
  if (typeof orca.on === 'function') orca.on('theme', (m) => onTheme(m && m.colorScheme))
  orca.plugin.on('orbit.settings', (m) => toggleSettings(!!m.open))
  orca.plugin.on('orbit.clock', (m) => {
    S.clock = typeof m.t === 'number' ? m.t : null
    if (S.clock != null) S.t = S.clock
    kick()
  })
  orca.plugin.on('orbit.pace', (m) => {
    S.fast = m.fast === true
    kick()
  })
  orca.plugin.on('orbit.hover', (m) => holdHover(m && m.hold))
  orca.plugin.on('orbit.motion', (m) => {
    S.motion = m.motion
    setReduced()
  })
  try {
    S.motion = (await orca.plugin.request('orbit.motion.get', {})).motion
  } catch (e) {}
  setReduced()
  await resync(false) // what the worker has already, so the sky is there at once; every workspace is read again right after
  try {
    holdHover((await orca.plugin.request('orbit.hover.get', {})).hold)
  } catch (e) {}
  await resync()
  setInterval(resync, RESYNC_MS) // slow full resync through the API, in case an event was missed
})()
