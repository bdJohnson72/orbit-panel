// The two skies' colours, in one place: the night sky and Daylight (design light concept 1, 2026-12-21), side by side as [dark, light].
// Pure tables and a few functions, no canvas of its own, so test/skies.test.ts reads the same values the panel draws with. index.html
// loads it in <head>, before the first paint; node gets module.exports.
//
//   CSS     every colour orbit.css uses, as a custom property (orbit.css holds no colour of its own; test/skies.test.ts guards that)
//   COL     the canvas's roles (working, needs you, done, failed, inks, lines); now.col is the drawn sky's
//   the rest of a sky (now): how strong its lines are, its bot metal, its ground and stars, and ink
//   ink     false: things are lit. Marks glow, light adds up, a planet's far side is black.
//           true:  things are drawn on paper-bright air. No glow, no black: marks are solid ink with a white rim, names wear a thin halo of
//           sky, a planet's far side fades into the sky like a daytime moon. State shows by shape too: working is a solid dot, waiting is
//           amber in a steady ring, done is hollow. Failed is a red disc with a cross in both skies.
// What only the night sky paints (nebulae, the galaxy, the sun's corona, the aurora) keeps its paint where it is drawn (orbit.js, scenery.js).
//
//   pick(setting, theme)  which sky: the Sky setting ('light' | 'dark'), else (auto) Orca's theme
//   use(id, theme)        makes it the drawn sky (now) and writes its custom properties on <html>
;(function (root) {
  'use strict'

  const NONE = 'transparent'
  // ------------------------------------------------------------ orbit.css: name -> [dark, light]
  const CSS = {
    // grounds: the page, the header and footer strip, cards and popups, a hovered control
    'bg-0': ['#05070d', '#dfeaf7'],
    'bg-1': ['#0a0e18', '#dfeaf7'],
    'bg-2': ['#0f1424', '#ffffff'],
    'bg-3': ['#161c30', '#e8ebf1'],
    strip: [NONE, '#f6f9fd'],
    'strip-line': [NONE, 'rgba(90, 111, 154, 0.3)'],
    // text, strongest first
    'fg-1': ['#e9eef8', '#14213d'],
    'fg-2': ['#98a4bd', '#33425f'],
    'fg-3': ['#7a86a0', '#435270'],
    empty: ['#bec8dc', '#33425f'], // the one line on the open sky when there is nothing to draw
    // state words, then the marks (dots, rings, bars) of the same states: on paper a mark can be lighter than a word
    accent: ['#7fdcff', '#33425f'],
    hot: ['#ffa257', '#7a3d00'],
    done: ['#8fe3b4', '#125a35'],
    amber: ['rgb(255, 184, 92)', '#7a3d00'],
    bad: ['rgb(255, 128, 128)', '#a3170f'],
    'hot-mark': ['#ffa257', '#a65200'],
    'amber-mark': ['rgb(255, 184, 92)', '#a65200'],
    'bad-mark': ['rgb(255, 110, 110)', '#a3170f'],
    'bad-cross': ['#0a0c1c', '#ffffff'], // on a bad-mark disc
    'accent-glow': ['rgba(127, 220, 255, 0.35)', NONE],
    'hot-glow': ['rgba(255, 148, 66, 0.35)', NONE],
    'done-glow': ['rgba(143, 227, 180, 0.4)', NONE],
    // lines, faint to strong
    'line-1': ['rgba(150, 180, 255, 0.2)', 'rgba(90, 111, 154, 0.42)'],
    'line-card': ['rgba(190, 200, 240, 0.16)', 'rgba(90, 111, 154, 0.3)'],
    'line-rail': ['rgba(190, 200, 240, 0.14)', 'rgba(90, 111, 154, 0.3)'],
    'line-in': ['rgba(150, 164, 189, 0.18)', 'rgba(90, 111, 154, 0.3)'],
    'line-pop': ['rgba(190, 200, 240, 0.25)', 'rgba(90, 111, 154, 0.42)'],
    'line-away': ['rgba(190, 200, 240, 0.22)', 'rgba(90, 111, 154, 0.42)'],
    'line-hover': ['rgba(190, 200, 240, 0.3)', 'rgba(51, 66, 95, 0.5)'],
    'line-on': ['rgba(190, 200, 240, 0.45)', '#33425f'],
    'line-opt': ['rgba(200, 208, 232, 0.35)', '#435270'],
    'line-expand': ['rgba(200, 208, 232, 0.3)', '#435270'],
    'shadow-card': ['0 12px 40px -16px rgba(0, 0, 0, 0.65), 0 1px 0 rgba(150, 180, 255, 0.06) inset', '0 10px 28px -14px rgba(24, 34, 70, 0.42), 0 1px 2px rgba(24, 34, 70, 0.1)'],
    // the header: its counts, and a count that is zero
    'score-fg': ['rgba(196, 204, 228, 0.72)', '#33425f'],
    'score-fold': ['rgba(196, 204, 228, 0.78)', '#33425f'],
    'dot-none': ['rgba(150, 156, 180, 0.5)', '#435270'],
    'dot-away': ['rgba(150, 156, 180, 0.6)', '#435270'],
    // the rail
    rail: ['rgba(9, 12, 28, 0.66)', '#f6f9fd'],
    'rail-over': ['rgba(9, 12, 28, 0.94)', '#f6f9fd'],
    'rail-card': ['rgba(18, 22, 44, 0.85)', '#ffffff'],
    'rail-home': ['rgba(233, 238, 248, 0.85)', '#14213d'],
    'rail-quiet': ['#828ea8', '#435270'], // its counts and its note: a hair over fg-3, which falls under 4.5 on the night rail
    'rail-hover': ['rgba(127, 220, 255, 0.08)', 'rgba(90, 111, 154, 0.1)'],
    'rail-stuck': ['rgba(255, 184, 92, 0.07)', '#f5ece3'],
    'rail-win': ['rgba(143, 227, 180, 0.06)', '#eef4f1'],
    'rail-failed': ['rgba(255, 110, 110, 0.1)', '#f8ecec'],
    'rail-btn': ['#d6c4ff', '#14213d'],
    'rail-btn-line': ['rgba(190, 168, 250, 0.45)', '#435270'],
    'rail-btn-on': ['rgba(190, 168, 250, 0.12)', 'rgba(90, 111, 154, 0.14)'],
    'bot-working': ['#d6c4ff', '#14213d'],
    // to-do beads
    'bead-done': ['rgba(206, 212, 234, 0.75)', '#33425f'],
    'bead-todo': ['rgba(190, 198, 228, 0.45)', '#435270'],
    'bead-added': ['rgba(206, 212, 234, 0.6)', '#435270'],
    // the legend's little pictures
    'key-moon': ['rgba(233, 238, 248, 0.6)', '#33425f'],
    'key-speck': ['#eef3ff', '#14213d'],
    'key-dock': ['rgba(233, 238, 248, 0.6)', '#33425f'],
    'key-cable': ['rgba(214, 200, 255, 0.85)', '#33425f'],
    'key-slack': ['rgba(214, 200, 255, 0.5)', '#33425f'],
    'key-badge': ['#dff7ff', '#14213d'],
    'key-badge-line': ['rgba(127, 220, 255, 0.9)', '#33425f'],
    // the decide drawer and its edge tab
    tab: ['rgba(26, 20, 12, 0.88)', '#ffffff'],
    'tab-line': ['rgba(255, 184, 92, 0.55)', '#a65200'],
    'tab-word': ['rgba(255, 184, 92, 0.8)', '#7a3d00'],
    drawer: ['rgba(9, 12, 28, 0.95)', '#f6f9fd'],
    'drawer-line': ['rgba(255, 184, 92, 0.3)', 'rgba(90, 111, 154, 0.3)'],
    'drawer-n': ['rgba(255, 184, 92, 0.85)', '#7a3d00'],
    'drawer-of': ['rgba(255, 184, 92, 0.75)', '#7a3d00'],
    dcard: ['rgba(20, 24, 46, 0.94)', '#ffffff'],
    drow: ['rgba(20, 24, 46, 0.9)', '#ffffff'],
    'dcard-bar': ['rgba(255, 184, 92, 0.7)', '#a65200'],
    'dcard-dot': ['rgba(255, 184, 92, 0.95)', '#a65200'],
    'dcard-focus': ['rgba(127, 220, 255, 0.45)', '#33425f'],
    dopt: ['rgba(255, 255, 255, 0.03)', '#ffffff'],
    'dopt-rec': ['rgba(255, 184, 92, 0.16)', '#f5ece3'],
    'dopt-rec-line': ['rgba(255, 184, 92, 0.8)', '#a65200'],
    'dopt-hover': ['rgba(255, 184, 92, 0.22)', '#efe0d1'],
    'dopt-key': ['rgba(127, 220, 255, 0.14)', '#e4e8ef'],
    'dopt-key-fg': ['rgb(127, 220, 255)', '#14213d'],
    undo: ['rgb(127, 220, 255)', '#14213d'],
    note: ['rgb(255, 196, 140)', '#7a3d00'],
    sends: ['rgba(127, 220, 255, 0.8)', '#33425f'],
    'expand-hover': ['rgba(255, 255, 255, 0.06)', '#e8ebf1'],
    // popups over the sky
    sheet: ['rgba(10, 14, 24, 0.97)', '#ffffff'],
    pop: ['rgba(14, 17, 36, 0.97)', '#ffffff'],
    away: ['rgba(18, 22, 44, 0.92)', '#ffffff'],
    'away-fold': ['rgba(18, 22, 44, 0.8)', '#ffffff'],
    // dusk: a rose warmth at the bottom of the night, a low sun's peach by day
    'dusk-low': ['rgba(226, 132, 112, 0.16)', 'rgba(232, 120, 84, 0.3)'],
    'dusk-mid': ['rgba(226, 132, 112, 0.05)', 'rgba(232, 120, 84, 0.1)']
  }
  // The settings sheet is Orca's own material: its --orca-* colour while the sky and Orca's theme agree, else (a light sky tried under a
  // dark theme) the sky's own, so the sheet never sits dark in a light sky. name -> [Orca's variable, the sky's own]
  const SHEET = {
    'set-bg': ['--orca-card', 'bg-2'],
    'set-fg': ['--orca-card-foreground', 'fg-1'],
    'set-line': ['--orca-border', 'line-1'],
    'set-muted': ['--orca-muted-foreground', 'fg-2'],
    'set-tag': ['--orca-muted-foreground', 'fg-3'],
    'set-input-line': ['--orca-input', 'line-1'],
    'set-hover': ['--orca-muted', 'bg-3'],
    'set-btn-hover': ['--orca-muted', 'bg-2'],
    'set-check': ['--orca-primary', 'accent'],
    'set-input-fg': ['--orca-foreground', 'fg-1'],
    'set-input': ['--orca-secondary', 'bg-3'],
    'set-ring': ['--orca-ring', 'accent'],
    'set-bad': ['--orca-destructive', 'hot']
  }

  // ------------------------------------------------------------ the canvas: role -> [dark, light]
  const COL = {
    cyan: [[127, 220, 255], [51, 66, 95]], // working
    hot: [[255, 162, 87], [166, 82, 0]], // needs you, stuck
    grn: [[150, 235, 172], [18, 90, 53]], // done, a small win
    bad: [[255, 124, 124], [163, 23, 15]], // failed
    fg1: [[233, 238, 248], [20, 33, 61]],
    fg2: [[152, 164, 189], [51, 66, 95]],
    line: [[150, 180, 255], [90, 111, 154]],
    lilac: [[190, 168, 250], [51, 66, 95]],
    home: [[233, 238, 248], [51, 66, 95]], // a bot's home: its dock arc, the lane to a second bound project, its name. fg1 at low strength: gold read as amber
    bezel: [[152, 164, 189], [90, 111, 154]],
    pill: [[6, 8, 20], [255, 255, 255]], // a bot label's ground, and its words
    pillInk: [[236, 228, 255], [20, 33, 61]],
    badge: [[10, 12, 28], [255, 255, 255]], // a cable's count
    badgeInk: [[223, 247, 255], [20, 33, 61]],
    pick: [[127, 220, 255], [20, 33, 61]] // the ring round what is hovered
  }

  // ------------------------------------------------------------ what else differs, a sky at a time
  const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t))
  const AIR = [96, 118, 176] // the blue every planet takes a little of by day
  const SKIES = {
    dark: {
      ink: false,
      ground: ['#060a17', '#080d1e', '#04060c'], // the sky from top to bottom
      star: { col: [225, 235, 255], n: 1, a: 1, k: 1 }, // colour (null: as given), how many, how strong, how large
      halo: null,
      shade: null,
      look: (l) => l,
      idleDim: 0.55, // an idle planet
      nameA: 0.82, // a planet's name; an idle one's again by idleName
      idleName: 0.905, // 0.75 until Daylight: 3.7 on the brightest nebula, under the 4.5 a word needs
      ring: { idle: 0.04, busy: 0.085, sub: 0.06, tree: 0.14, treeHot: 0.5 }, // orbit lines and worktree rings
      bezel: { line: 0.3, big: 0.4, small: 0.2 },
      link: 0.34,
      cable: { slack: 0.42 },
      pill: { a: 0.82, line: 0.85, home: 0.45, w: 1.2 }, // home: the rim of a docked bot's label
      badgeA: 0.92,
      homeName: 0.76, // a docked bot's name, as an idle planet's
      home: { arc: 0.5, lane: 0.34, land: 0.55 }, // its dock arc, its lanes and where they land
      sunName: 0.9,
      lead: 0.75, // the thin line from a bot to a label that had to sit away from it
      pick: { a: 0.8, w: 1 },
      belt: { haze: [150, 140, 190, 0.05], lo: [96, 90, 124], hi: [206, 198, 232], glint: [236, 232, 255, 0.35] },
      planetRing: { tint: [214, 214, 232], step: 0.15, tone: null },
      trail: { col: null, a: 0.34 }, // null: the planet's own colour
      meteor: { head: [230, 242, 255], tail: [150, 180, 255], a: 0.7 },
      shot: { head: [235, 255, 240], tail: [150, 235, 172], tip: [245, 255, 248] },
      bot: {
        hullHi: [236, 232, 252], hull: [176, 166, 222], hullLo: [84, 76, 138], seam: [52, 46, 96], cellLo: [26, 28, 78], cell: [52, 50, 136], cellHi: [128, 120, 232], frame: [150, 142, 210],
        working: [214, 196, 255], need: [255, 184, 92],
        idle: 0.6, paused: 0.5, // how strongly a bot at rest is drawn
        halo: [0.6, 0.22], ripple: 1.9, rippleA: 0.8, ring: { w: 2.6, a: 0.9 }, wait: { w: 1.8, a: 0.85 }, casing: [6, 10, 24, 0.92], // casing: under the amber ring of a bot that works, so it reads on its halo
       
        shadow: { far: 1, mid: 0.65, wheel: [0.5, 0.85] }, // the far side, against the night's
        light: [[190, 168, 250, 0.35], [190, 168, 250, 0]], // a lit window's fall-off
        astroGlow: 0.22
      }
    },
    light: {
      ink: true,
      ground: ['#c8dcf2', '#dfeaf7', '#f0f4fa'],
      star: { col: [255, 255, 255], n: 0.45, a: 1.5, k: 1.15 },
      halo: [230, 239, 249, 0.9], // the thin edge of sky round a name
      shade: { sky: [207, 223, 242], spot: 0.45, rim: 0.32 }, // a planet: its far side fades to this
      look: (l) => ({ ...l, base: mix(l.base, AIR, 0.16), second: mix(l.second, AIR, 0.16), dark: mix(l.dark, AIR, 0.16) }),
      idleDim: 0.72,
      nameA: 1,
      idleName: 1, // an idle name is a lighter ink (fg2), never a fainter one
      ring: { idle: 0.13, busy: 0.24, sub: 0.22, tree: 0.34, treeHot: 0.8 },
      bezel: { line: 0.5, big: 0.5, small: 0.3 },
      link: 0.45,
      cable: { slack: 0.7 },
      pill: { a: 1, line: 1, home: 1, w: 1.1 },
      badgeA: 1,
      homeName: 1,
      home: { arc: 0.62, lane: 0.42, land: 0.72 },
      sunName: 1,
      lead: 0.9,
      pick: { a: 1, w: 1.6 },
      belt: { haze: [90, 111, 154, 0.06], lo: [90, 111, 154], hi: [156, 169, 196], glint: [255, 255, 255, 0.6] },
      planetRing: { tint: [90, 111, 154], step: 0.35, tone: 'second' },
      trail: { col: [51, 66, 95], a: 0.4 },
      meteor: { head: [255, 255, 255], tail: [255, 255, 255], a: 0.8 },
      shot: { head: [18, 90, 53], tail: [18, 90, 53], tip: [18, 90, 53] },
      bot: {
        hullHi: [255, 255, 255], hull: [195, 205, 226], hullLo: [85, 100, 140], seam: [46, 59, 96], cellLo: [35, 48, 87], cell: [60, 79, 134], cellHi: [124, 144, 196], frame: [70, 86, 128],
        working: [51, 66, 95], need: [166, 82, 0],
        idle: 0.9, paused: 0.6,
        halo: [0.1, 0.06], ripple: 0.75, rippleA: 0.55, ring: { w: 2.2, a: 1 }, wait: { w: 2.2, a: 1 }, casing: [255, 255, 255, 0.95],
       
        shadow: { far: 0.6, mid: 0.35, wheel: [0.25, 0.45] },
        light: [[255, 255, 255, 0.3], [255, 255, 255, 0]],
        astroGlow: 0.08
      }
    }
  }
  const nth = (id) => (id === 'light' ? 1 : 0)
  const column = (table, i) => Object.fromEntries(Object.entries(table).map(([k, v]) => [k, v[i]]))
  for (const id of ['dark', 'light']) Object.assign(SKIES[id], { id, col: column(COL, nth(id)), css: column(CSS, nth(id)) })

  const pick = (setting, theme) => (setting === 'light' || setting === 'dark' ? setting : theme === 'light' ? 'light' : 'dark')
  /** The settings sheet's properties under Orca's theme (see SHEET). */
  const sheetOf = (id, theme) => Object.fromEntries(Object.entries(SHEET).map(([k, [orcas, own]]) => [k, id === theme ? 'var(' + orcas + ', ' + SKIES[id].css[own] + ')' : SKIES[id].css[own]]))

  const el = () => (root.document && root.document.documentElement) || null
  // Orca marks its theme on <html> as a class (and sends the `theme` event after it changed it)
  const themeNow = () => (el() && el().classList && el().classList.contains('light') ? 'light' : 'dark')
  function use(id, theme) {
    api.now = SKIES[id]
    const h = el()
    if (h && h.style && h.style.setProperty) {
      for (const [k, v] of Object.entries({ ...SKIES[id].css, ...sheetOf(id, theme) })) h.style.setProperty('--' + k, v)
      h.dataset.sky = id
      // checkboxes, selects and scrollbars follow the sky; a sky that agrees with Orca leaves that to Orca
      h.style.colorScheme = id === theme ? '' : id
    }
    return api.now
  }

  const api = { CSS, COL, SHEET, SKIES, pick, use, sheetOf, themeNow, now: SKIES.dark }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else {
    root.OrbitSkies = api
    use(pick('auto', themeNow()), themeNow()) // before the first paint; the Sky setting comes with the first snapshot
  }
})(typeof window !== 'undefined' ? window : globalThis)
