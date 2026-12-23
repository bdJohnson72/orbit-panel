// Concept 3, "System plus an Out-working rail" (picked 2026-12-18). Pure: no DOM, no canvas, so test/rail.test.ts runs it
// under node. orbit.js loads it as a classic script (window.OrbitRail); node gets module.exports.
//
// A worker a bot started (the snapshot's bots[].astronauts, src/bots.ts astronautsOf) is a diamond in the sky, at its
// bot and by its planet (bots.js); the rail lists every worker by name, one card per project, and a click on a row
// focuses that worker's terminal. Agents (a person's own sessions) stay dots on the planet, on the side away from the diamonds.
;(function (root) {
  'use strict'

  const live = (a) => a && a.state !== 'done'
  const list = (b) => (b && Array.isArray(b.astronauts) ? b.astronauts : [])

  // ------------------------------------------------------------ stuck workers (2026-12-19)
  // quietOf(worker, now, afterMs): how long a working worker has gone with no progress (its progressAt, src/bots.ts: the newest write to its
  // session transcript, status change or start; an older snapshot with none: its start), when that is afterMs or more; else null.
  // A worker that needs the person (need: OrbitScore.needsOf's index of snapshot.needs) waits on them, not on itself, and done is done:
  // neither is ever stuck.
  function quietOf(w, now, afterMs, need) {
    if (!w || w.state !== 'working' || (need && need.worker(w)) || !Number.isFinite(now) || !(afterMs > 0)) return null
    const at = Number.isFinite(w.progressAt) ? w.progressAt : w.since
    if (!Number.isFinite(at)) return null
    const q = now - at
    return q >= afterMs ? q : null
  }
  // Every stuck worker with its bot, longest quiet first: the scoreboard's "N stuck" and its hover.
  function stuckBots(bots, now, afterMs, need) {
    const out = []
    for (const b of Array.isArray(bots) ? bots : []) {
      for (const a of list(b)) {
        const q = quietOf(a, now, afterMs, need)
        if (q !== null) out.push({ bot: b.id, name: b.name, id: a.id, label: a.label, planet: a.planet, quiet: q })
      }
    }
    return out.sort((x, y) => y.quiet - x.quiet)
  }

  // cards(bots, nameOf): one card per drawn project with workers out, in the order a project first shows up among the bots (they come
  // sorted by name). nameOf(planet body id) is the project's drawn name, or null when it is not drawn: those workers have no card. In a card: live workers first, then the ones that just ended, each in its bot's order.
  // since: the earliest live worker's start (null when none is live).
  // now, afterMs (optional): a stuck worker (quietOf) carries quiet and moves to the top of its card.
  // A worker in a worktree the sky does not draw (bots[].offSky, src/bots.ts offSkyOf: its project hidden in Orca's sidebar or unchecked
  // here) has no planet, so no diamond; it still gets a row, in a card named for its project, keyed 'off:<project>' and marked offSky.
  const offList = (b) => (b && Array.isArray(b.offSky) ? b.offSky : [])
  // need (optional, OrbitScore.needsOf): each row carries need, true when snapshot.needs says the worker waits on the person.
  function cards(bots, nameOf, now, afterMs, need) {
    const by = new Map()
    for (const b of Array.isArray(bots) ? bots : []) {
      for (const a of [...list(b), ...offList(b)]) {
        const off = !a.planet
        const key = off ? 'off:' + (a.project || 'other') : a.planet
        const name = off ? a.project || 'other work' : nameOf(a.planet)
        if (name == null) continue
        if (!by.has(key)) by.set(key, { planet: key, name, bots: [], workers: [], since: null, ...(off ? { offSky: true } : {}) })
        const c = by.get(key)
        if (!c.bots.includes(b.name)) c.bots.push(b.name)
        const q = quietOf(a, now, afterMs, need)
        c.workers.push({ id: a.id, label: a.label, state: a.state, ...(need ? { need: need.worker(a) } : {}), since: a.since, terminalId: a.terminalId || null, workspaceId: a.workspaceId || null, bot: b.name, botId: b.id, todo: a.todo || null, ...(a.outcome === 'failed' ? { failed: true } : {}), ...(q === null ? {} : { quiet: q }) })
      }
    }
    const out = [...by.values()]
    for (const c of out) {
      const stuck = (w) => w.quiet !== undefined
      c.workers = [...c.workers.filter(stuck), ...c.workers.filter((w) => live(w) && !stuck(w)), ...c.workers.filter((w) => !live(w))]
      for (const w of c.workers) if (live(w) && Number.isFinite(w.since) && (c.since === null || w.since < c.since)) c.since = w.since
    }
    return out
  }

  // The live workers in the cards (the header's "N workers out").
  function workersOut(cs) {
    return cs.reduce((n, c) => n + c.workers.filter(live).length, 0)
  }

  // ------------------------------------------------------------ to-do beads (design cards concept 2, 2026-12-19; src/todos.ts)
  // todoView(list, now): what a row or a hover card draws for an agent's to-do list, or null when it keeps none (then the row has no
  // second line). One bead per step in the list's own order (by id), so a grown list only adds beads at the end and a
  // done bead never moves back; past BEADS_MAX the rest is "+N". win: every step done less than WIN_MS ago (the small win: soft green
  // "all done" and a still star by the planet); after that it folds to a plain "✓ N done".
  const BEADS_MAX = 12
  const WIN_MS = 10 * 60 * 1000
  function todoView(list, now) {
    if (!list || !Array.isArray(list.items) || !list.items.length) return null
    const items = list.items
    const done = items.filter((x) => x.state === 'done').length
    const cur = items.find((x) => x.state === 'now') || null
    const finished = done === items.length
    const win = finished && Number.isFinite(list.finishedAt) && now - list.finishedAt < WIN_MS
    return {
      beads: items.slice(0, BEADS_MAX).map((x) => ({ state: x.state, added: x.added != null })),
      more: Math.max(0, items.length - BEADS_MAX),
      items,
      done,
      left: items.length - done,
      now: cur ? cur.text : null,
      nowSince: cur && Number.isFinite(list.nowSince) ? list.nowSince : null,
      finished,
      win,
      foldAt: win ? list.finishedAt + WIN_MS : null
    }
  }
  // The small wins in the sky: one still star per planet with a list finished less than WIN_MS ago (an agent dot's or a worker's).
  // lists: [{ planet, todo }]. foldAt: when the first of them folds (the panel redraws then, with no new snapshot).
  function winStars(lists, now) {
    const by = new Map()
    for (const x of lists) {
      const v = x && x.planet ? todoView(x.todo, now) : null
      if (!v || !v.win) continue
      if (!by.has(x.planet) || by.get(x.planet).foldAt > v.foldAt) by.set(x.planet, { planet: x.planet, foldAt: v.foldAt })
    }
    return [...by.values()]
  }

  // ------------------------------------------------------------ where each card and row sits (px from the top of the rail's list)
  // The panel places each card and row at these spots (absolute), so what a test checks here is what is drawn: one row per worker, at
  // its own index in its card, cards one under the other.
  const CARD_HEAD = 84 // the planet, its name and "from <bot> · working 4m"
  const ROW_H_BASE = 54 // two lines: the task and its state, then its to-do beads
  const CARD_PAD = 12
  const CARD_GAP = 14
  // opts.large: the Large label size (19 px names, 16 px bead lines) needs ROW_H_LARGE
  const ROW_H_LARGE = 66
  const ROW_H_PLAIN = 40 // a worker with no to-do list: one line, at every label size (orbit.css .rail-row.plain)
  function layout(cs, opts) {
    const ROW_H = opts && opts.large ? ROW_H_LARGE : ROW_H_BASE
    let y = 0
    const out = []
    for (const c of cs) {
      let at = y + CARD_HEAD
      const rows = c.workers.map((w) => {
        const h = todoView(w.todo, 0) ? ROW_H : ROW_H_PLAIN
        const r = { id: w.id, bot: w.bot, y: at, h }
        at += h
        return r
      })
      const h = at - y + CARD_PAD
      out.push({ planet: c.planet, y, h, rows })
      y += h + CARD_GAP
    }
    return { cards: out, h: Math.max(0, y - CARD_GAP) }
  }

  // ------------------------------------------------------------ how the sky fits the panel
  // VIEW: the logical width of the sky at zoom 1 (orbit.js). A sidebar's sky is as tall as the panel (TALL_MAX times its width
  // at most; the view angle flattens it), centred, with the rail behind a toggle. A landscape panel (RAIL_MIN px or wider, or wider than
  // tall, and short for its width: h/w x 0.84 < 1; a big monitor) fills its system box edge to edge instead: the orbits stretch to the box's aspect as the plane is seen at the view angle
  // (flat = OrbitTilt.project(0, 1, tilt).y), so a tipped plane still fills the height. From RAIL_MIN px wide, with the bot ring on, the
  // rail docks on the right (RAIL_SHARE of the width, RAIL_LO to RAIL_HI px) and the system takes the rest.
  const VIEW = 336
  const KY_MAX = 1.35
  const KY_MIN = 0.5
  const TALL_MAX = 2.6 // a sidebar's sky is as tall as the panel up to here
  const RAIL_MIN = 960
  const RAIL_SHARE = 0.29
  const RAIL_LO = 340
  const RAIL_HI = 560
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
  function fit(w, h, flat, rail) {
    const docked = !!rail && w >= RAIL_MIN
    const railW = docked ? Math.round(clamp(w * RAIL_SHARE, RAIL_LO, RAIL_HI)) : 0
    const sw = w - railW
    const cx = sw / 2
    const tall = (h / sw) * 0.84
    const landscape = w >= RAIL_MIN || w > h // a big panel, or one wider than tall; a near-square sidebar (832 x 954) is neither
    if (tall >= 1 || !landscape) {
      const ky = Math.min(TALL_MAX, Math.max(1, h / sw))
      const sx = Math.min(sw / VIEW, h / (VIEW * ky))
      return { docked, railW, cx, sx, sy: sx * ky }
    }
    const f = flat > 0.05 ? flat : 0.05
    const ky = clamp(h / (f * sw), KY_MIN, KY_MAX)
    const sx = Math.min(sw / VIEW, h / (VIEW * ky * f))
    return { docked, railW, cx, sx, sy: sx * ky }
  }

  const api = { cards, workersOut, layout, fit, quietOf, stuckBots, todoView, winStars, WIN_MS, RAIL_MIN }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.OrbitRail = api
})(typeof window !== 'undefined' ? window : globalThis)
