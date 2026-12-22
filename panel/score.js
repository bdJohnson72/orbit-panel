// The quiet scoreboard (Orbit 1.3): who is working, who waits on the person, who failed, from the snapshot alone. Pure, so the panel
// tests run it under node. orbit.js draws it right-aligned in the header and filters the sky with `only`.
;(function (root) {
  const label = (a) => a.title || a.task || a.agent || 'agent'
  const agentsOf = (snap) => [
    ...(snap.sunAgent ? [snap.sunAgent] : []),
    ...(snap.inner || []).flatMap((m) => m.agents),
    ...(snap.planets || []).flatMap((p) => p.moons.flatMap((m) => m.agents.map((a) => ({ a, where: p.name }))).map((x) => Object.assign({}, x.a, { _where: x.where })))
  ]
  // Who needs the person is the worker's answer, snapshot.needs (src/needs.ts): [{ id, kind, label, since, reason, workspaceId, botId }].
  // Nothing in the panel works it out again from the raw states; every reader asks this index. need: the list's entry for an id, or null.
  function needsOf(snap) {
    const list = snap && Array.isArray(snap.needs) ? snap.needs : []
    const by = new Map(list.map((n) => [n.id, n]))
    const held = new Set(list.map((n) => n.botId).filter(Boolean)) // bots with an ask of their own or an open item
    const ws = new Set(list.filter((n) => n.kind === 'agent' && n.workspaceId).map((n) => n.workspaceId))
    return {
      list,
      need: (id) => by.get(id) || null,
      agent: (a) => !!a && by.has(a.key),
      bot: (b) => !!b && held.has(b.id),
      // a bot's worker (an astronaut or rail row) needs the person when an agent in its worktree does, until it is done
      worker: (w) => !!w && w.state !== 'done' && ws.has(w.workspaceId)
    }
  }
  // A bot that works while an item of its own waits is in both. { working, waiting, failing }: each a list of { key, label } (agents by their key, bots as 'bot:<id>'). waiting is snapshot.needs in
  // its order: an item in the decide drawer is keyed by its bot, so a click shows that bot.
  function who(snap) {
    const out = { working: [], waiting: [], failing: [] }
    const nx = needsOf(snap)
    const crew = new Set((snap.bots || []).flatMap((b) => (b.astronauts || []).map((w) => w.workspaceId)))
    for (const n of nx.list) out.waiting.push({ key: n.kind === 'agent' ? n.id : 'bot:' + n.botId, label: n.label + (n.kind === 'bot' ? ' (bot)' : '') })
    for (const a of agentsOf(snap)) {
      if (nx.agent(a)) continue
      const row = { key: a.key, label: label(a) + (a._where ? ' · ' + a._where : '') }
      if (a.state === 'working') out.working.push(row)
      else if (a.state === 'done' && a.outcome === 'failure' && !crew.has(a.workspaceId)) out.failing.push(row)
    }
    // Failing is what is marked failed on screen: a dot, or a bot's worker's row. A worker's worktree has no dots (bots.js withoutAstronauts):
    // its row speaks for the agent in it, so one failure counts once and the header never says other than the rail.
    for (const b of snap.bots || []) for (const w of [...(b.astronauts || []), ...(b.offSky || [])]) if (w.state === 'done' && w.outcome === 'failed') out.failing.push({ key: 'bot:' + b.id, label: w.label + ' · ' + b.name })
    for (const b of snap.bots || []) if (b.state === 'working') out.working.push({ key: 'bot:' + b.id, label: b.name + ' (bot)' })
    return out
  }
  // The snapshot with only the agents and bots in `keys`; planets stay, so the sky keeps its shape.
  function only(snap, keys) {
    const keep = (ms) => ms.map((m) => Object.assign({}, m, { agents: m.agents.filter((a) => keys.has(a.key)) }))
    return Object.assign({}, snap, {
      inner: keep(snap.inner || []),
      planets: (snap.planets || []).map((p) => Object.assign({}, p, { moons: keep(p.moons) })),
      // a bot's workers ('w:<id>', the away card): when any of its own are named, only those stay in the rail
      bots: (snap.bots || []).filter((b) => keys.has('bot:' + b.id)).map((b) => {
        const named = (b.astronauts || []).filter((a) => keys.has('w:' + a.id))
        return named.length ? Object.assign({}, b, { astronauts: named }) : b
      })
    })
  }
  // "Nothing needs you" and dusk (docs/DESIGN.md, next idea 2), from the waiting count alone: no new data. quietSince is when the last wait
  // ended (or when the panel first saw nothing waiting); dayStart is the first wait after a break of BREAK_MS or more with nothing waiting.
  const MIN = 60000
  const CALM = { QUIET_MS: 10 * MIN, DUSK_MS: 90 * MIN, DUSK_FULL_MS: 120 * MIN, BREAK_MS: 30 * MIN }
  function calm(prev, waiting, now) {
    const s = prev || { quietSince: null, dayStart: null }
    if (waiting > 0) {
      const rested = s.quietSince != null && now - s.quietSince >= CALM.BREAK_MS
      return { quietSince: null, dayStart: s.dayStart == null || rested ? now : s.dayStart }
    }
    return { quietSince: s.quietSince == null ? now : s.quietSince, dayStart: s.dayStart }
  }
  // { quiet: ms nothing has waited (null under QUIET_MS), dusk: 0..1, 0 before DUSK_MS of deciding, 1 by DUSK_FULL_MS, 0 after a break }
  function calmView(s, now) {
    if (!s) return { quiet: null, dusk: 0 }
    const q = s.quietSince == null ? null : now - s.quietSince
    const rested = q != null && q >= CALM.BREAK_MS
    const day = s.dayStart == null || rested ? 0 : now - s.dayStart
    const dusk = Math.max(0, Math.min(1, (day - CALM.DUSK_MS) / (CALM.DUSK_FULL_MS - CALM.DUSK_MS)))
    return { quiet: q != null && q >= CALM.QUIET_MS ? q : null, dusk: day >= CALM.DUSK_MS ? dusk : 0 }
  }
  // What the header says in w px, "Out working" and the gear always whole. o: { counts: [{ k, n, on }], quiet (how long, or null), out (the
  // button's count, null: no button), back (the zoom's way back shows), down (trouble in words, or null), w }; measure(text) is its width at 13 px. The first level that fits:
  // Trouble keeps its words at level 0 and is DOWN_SHORT from 1 (the whole of it is its hover text).
  //   0  "9 working" "0 waiting", "Out working · 4"
  //   1  no zero counts, "Out · 4"
  //   2  counts as numbers beside their dots
  //   3  no "Orbit", "Quiet · 12m"
  //   4  the button is "Out"
  //   5  the way back is its arrow, the quiet line one word (its hover text has how long)
  // counts[k] is the text, or null when it is not shown (waiting gives way to the quiet line; failing and stuck show only above zero; one that
  // filters the sky stays, so it can be clicked off).
  const HEAD = { pad: 24, gap: 8, title: 9.1, count: 28, countGap: 4, quiet: 16, btn: 20, back: 18, gear: 28, help: 28, spare: 6 } // px, as orbit.css; title: its letter spacing
  const DOWN_SHORT = 'Orca down'
  function header(o, measure) {
    let last = null
    for (let level = 0; level <= 5; level++) {
      const counts = {}
      for (const { k, n, on } of o.counts) counts[k] = (k === 'waiting' && o.quiet) || (!n && !on && (level > 0 || k === 'stuck' || k === 'failing')) ? null : level > 1 ? String(n) : n + ' ' + k
      const quiet = o.quiet ? (level > 4 ? 'Quiet' : (level > 2 ? 'Quiet · ' : 'Nothing needs you · ') + o.quiet) : null
      const out = o.out == null ? null : (level > 0 ? 'Out' : 'Out working') + (o.out && level < 4 ? ' · ' + o.out : '')
      const texts = Object.values(counts).filter((t) => t !== null)
      const down = o.down ? (level > 0 ? DOWN_SHORT : o.down) : null
      let need = HEAD.pad + HEAD.help + HEAD.gap + HEAD.gear + HEAD.gap * 2 + HEAD.spare // trouble's place is empty with none; its gap stays
      if (down) need += measure(down)
      if (level < 3) need += measure('ORBIT') + HEAD.title + HEAD.gap
      need += texts.reduce((s, t) => s + measure(t) + HEAD.count + HEAD.countGap, 0)
      if (quiet) need += measure(quiet) + HEAD.quiet + HEAD.countGap
      if (out) need += measure(out) + HEAD.btn + HEAD.gap
      const back = level < 5 ? '← all' : '←'
      if (o.back) need += measure(back) + HEAD.back + HEAD.gap
      last = { level, counts, quiet, out, down, back, need }
      if (need <= o.w) break
    }
    return last
  }
  const api = { needsOf, header, who, only, calm, calmView, CALM }
  if (typeof module === 'object' && module.exports) module.exports = api
  else root.OrbitScore = api
})(typeof window !== 'undefined' ? window : globalThis)
