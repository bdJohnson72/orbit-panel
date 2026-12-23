// The decide-now drawer (Orbit 1.3, concept 5 with one change picked 2026-12-18). Closed, the star in the middle of
// the sky has the count (star.js). Open, the oldest wait is a full card and every other wait is a one-line row. A row's only button expands it into a
// full card: a choice is only ever made from a full card, never from a row. A card shows the bot, the item's title and its age, each
// question with its options as buttons (the recommended one starred), and a last line that says what a click does. A click on an option
// hands the choice to the bot (src/worker.ts choose: read again first, sent once) and never moves the person's focus (2026-12-19).
// Undo over ask: a click first shows "Handing «option» to <bot>… undo" for the grace window (orbit.js DECIDE_GRACE_MS), and only then
// sends; undo in the window sends nothing.
// One row is one entry of snapshot.needs (1.5): an agent that waits, or a bot that asks with no item, has a plain row with nothing to pick,
// only "Open chat".
// The card's "Open chat ↗" and a plain row's "Open chat" are the only controls in the drawer that navigate.
// Plain DOM, no innerHTML: every text from a bot goes in as textContent.
;(function () {
  const AGE = (ms) => {
    const m = Math.max(0, Math.round(ms / 60000))
    if (m < 60) return m + 'm'
    const h = Math.round(m / 60)
    return h < 48 ? h + 'h' : Math.round(h / 24) + 'd'
  }
  const hhmm = (ms) => {
    const d = new Date(ms)
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
  }
  function el(tag, cls, text, parent) {
    const n = document.createElement(tag)
    if (cls) n.className = cls
    if (text !== undefined && text !== null) n.textContent = text
    if (parent) parent.appendChild(n)
    return n
  }
  const oldestFirst = (items) => items.slice().sort((a, b) => (a.since || 0) - (b.since || 0) || String(a.key).localeCompare(String(b.key)))

  // One full card. busy: the key of a click in flight (its buttons are off until the worker answers); msg: what the last click said.
  function card(it, ui, act, readOnly, now) {
    const focus = !readOnly && ui.focus === it.key
    const c = el('article', 'dcard' + (focus ? ' focus' : ''))
    c.dataset.card = 'full'
    c.dataset.key = it.key
    if (focus) c.dataset.focus = '1'
    // in a round, the keys 1, 2, 3… pick on the focused card's first open question
    const isOpen = (qi) => !(it.sent && it.sent[String(qi)]) && !(ui.pending && ui.pending.has(it.key + '|' + qi)) && !(ui.handed && ui.handed.has(it.key + '|' + qi)) && !(ui.flying && ui.flying.has(it.key + '|' + qi))
    const keyQi = focus ? it.questions.findIndex((_, qi) => isOpen(qi)) : -1
    const head = el('div', 'dhead', null, c)
    el('i', 'ddot', null, head)
    el('b', 'dbot', it.bot, head)
    el('span', 'dtitle', '· ' + it.title, head)
    el('span', 'dage', AGE(now - (it.since || now)), head)
    if (!readOnly) {
      const go = el('button', 'dgo', 'Open chat ↗', head)
      go.type = 'button'
      go.title = "Open " + it.bot + "'s chat"
      go.dataset.act = 'open'
      go.dataset.key = it.key
      go.addEventListener('click', () => act.open(it))
    }
    const n = it.questions.length
    it.questions.forEach((q, qi) => {
      if (n > 1) el('div', 'dof', qi + 1 + ' of ' + n, c)
      el('p', 'dq', q.prompt, c)
      const sent = (it.sent && it.sent[String(qi)]) || (ui.handed && ui.handed.get(it.key + '|' + qi))
      const pend = !readOnly && ui.pending && ui.pending.get(it.key + '|' + qi)
      if (!readOnly) {
        const opts = el('div', 'dopts', null, c)
        q.options.forEach((o, oi) => {
          const b = el('button', 'dopt' + (oi === q.rec ? ' rec' : ''), (oi === q.rec ? '★ ' : '') + o, opts)
          b.type = 'button'
          b.dataset.act = 'choose'
          b.dataset.key = it.key
          b.dataset.qi = String(qi)
          b.disabled = !!sent || !!pend || ui.busy === it.key
          if (qi === keyQi && oi < 9) {
            b.dataset.n = String(oi + 1)
            b.title = 'Key ' + (oi + 1)
          }
          b.addEventListener('click', () => act.choose(it, qi, o))
        })
      } else {
        el('p', 'dro', q.options.map((o, oi) => (oi === q.rec ? '★ ' : '') + o).join('  ·  '), c)
      }
      if (sent) el('p', 'dsent', '✓ Handed «' + sent.label + '» to ' + it.bot + ' at ' + hhmm(sent.at), c)
      else if (pend) {
        // undo over ask: the grace window before the pick goes out
        const line = el('p', 'dpend', null, c)
        el('span', null, 'Handing «' + pend.label + '» to ' + it.bot + '… ', line)
        const u = el('button', 'dundo', 'undo', line)
        u.type = 'button'
        u.title = 'Take this choice back; nothing has been sent'
        u.dataset.act = 'undo'
        u.dataset.key = it.key
        u.dataset.qi = String(qi)
        u.addEventListener('click', () => act.undo(it, qi))
      }
    })
    const msg = (ui.msg && ui.msg[it.key]) || it.note
    if (msg) el('p', 'dnote', msg, c)
    if (!readOnly && !it.questions.some((_, qi) => isOpen(qi)) && n) return c // nothing left to click here
    const foot = readOnly ? 'Answer in Orca: this view only shows what waits' : '→ a click hands your choice to ' + it.bot + ' after 6 s (undo till then); you stay where you are'
    el('p', 'dfoot' + (readOnly ? '' : ' sends'), foot, c)
    return c
  }

  // The shape of every row: what is asked, bold, on up to two lines at the row's full width; below it who asks, small, and one button.
  function rowOf(kind, key, ask, who, more) {
    const r = el('div', 'drow')
    r.dataset.card = kind
    r.dataset.key = key
    el('b', 'drow-q', ask, r)
    const by = el('div', 'drow-by', null, r)
    el('i', 'ddot', null, by)
    el('span', 'drow-bot', who, by)
    if (more) el('span', 'drow-more', '· ' + more, by)
    return { r, by }
  }
  function rowBtn(by, text, act, key, onclick) {
    const b = el('button', 'dexpand', text, by)
    b.type = 'button'
    b.dataset.act = act
    b.dataset.key = key
    b.dataset.row = '1'
    b.addEventListener('click', onclick)
  }

  // A decide item's row; its button expands it into a card.
  function row(it, act, now) {
    const { r, by } = rowOf('row', it.key, (it.questions[0] && it.questions[0].prompt) || it.title, it.bot, it.questions.length > 1 ? it.questions.length + ' questions' : '')
    rowBtn(by, 'Open · ' + AGE(now - (it.since || now)), 'expand', it.key, () => act.expand(it))
    return r
  }

  // An answered item whose bot has not moved it on (it.handed, the worker's word: src/needs.ts handedOf). Until it is late there is nothing
  // for the person to do, so no button. Late, the answer pressed in Orca is the one Orca records itself: that is the one button.
  function handedRow(it, ui, act, readOnly, now) {
    const late = it.handed.late
    const labels = it.questions.map((_, qi) => '«' + it.sent[String(qi)].label + '»').join(' and ')
    const { r, by } = rowOf(late ? 'late' : 'handed', it.key, it.questions.length > 1 ? it.title : it.questions[0].prompt, it.bot, '')
    el('p', late ? 'dnote' : 'dgave', late ? it.bot + ' has not taken ' + labels + ' after ' + Math.floor((now - it.handed.at) / 60000) + ' min. Answer item ' + it.number + ' in Orca.' : 'Handed ' + labels + ' to ' + it.bot + ' at ' + hhmm(it.handed.at) + '. ' + it.bot + ' has not taken it yet.', r)
    if (late && !readOnly) rowBtn(by, 'Answer in Orca', 'answer', it.key, () => act.answer(it))
    const msg = late && ui.msg && ui.msg[it.key]
    if (msg) el('p', 'dnote', msg, r)
    return r
  }

  // what a bot that asks with no item wants, from its snapshot.needs entry (its hover card says it too)
  const askText = (n) => (n.reason === 'asked' ? 'Asked you something in its chat' : 'Waits for you in its chat')

  // One plain row: n is a snapshot.needs entry with no item behind it. What waits, who, and the way there.
  function plain(n, ui, act, readOnly, now) {
    const agent = n.kind === 'agent'
    const { r, by } = rowOf('plain', n.id, agent ? n.label : n.kind === 'bot' ? askText(n) : n.label, agent ? 'agent' : n.kind === 'bot' ? n.label : 'bot', agent ? n.reason : '')
    const age = n.since ? AGE(now - n.since) : ''
    if (readOnly) el('span', 'dage', age, by)
    else rowBtn(by, 'Open chat' + (age ? ' · ' + age : ''), 'chat', n.id, () => act.chat(n))
    const msg = ui.msg && ui.msg[n.id]
    if (msg) el('p', 'dnote', msg, r)
    return r
  }

  // root: the drawer element. payload: { rows, n, readOnly }, rows in the order of snapshot.needs, each { item } (a decide item) or { need }
  // (a plain row), then the handed items that wait on their bot. n: how many wait on the person. ui: { expanded: Set of keys, busy, msg, pending: Map 'key|qi' -> { label },
  // handed: Map 'key|qi' -> { label, at } (sent, the snapshot not yet caught up), focus: the round's key, win: the small win line or null,
  // still: the sky is still (the win line does not rise) }. act: { close(), expand(it), choose(it, qi, label), undo(it, qi), open(it), chat(need), answer(it) }.
  function render(root, payload, ui, act, now) {
    const rows = (payload && payload.rows) || []
    const first = rows.findIndex((r) => r.item && !r.item.handed) // the oldest item with something to answer is always a full card
    const readOnly = !!(payload && payload.readOnly)
    const kids = []
    const head = el('div', 'dtop')
    el('span', 'dtop-title', 'Decide now', head)
    el('span', 'dtop-n', payload && payload.n ? payload.n + ' waiting' : 'nothing waits on you', head)
    const x = el('button', 'dclose', '◂', head)
    x.type = 'button'
    x.title = 'Close (D)'
    x.setAttribute('aria-label', 'Close the decide drawer')
    x.addEventListener('click', () => act.close())
    kids.push(head)
    // the small win at the end of a round: one quiet line, folded by orbit.js after a few seconds; it rises once unless the sky is still
    if (ui.win) kids.push(el('p', 'dwin' + (ui.still ? '' : ' rise'), ui.win))
    // only the list scrolls: the head and the keys line stay
    const list = el('div', 'dlist')
    const draw = ({ item: it, need }, i) => {
      if (it && it.handed) return handedRow(it, ui, act, readOnly, now)
      if (!it) return plain(need, ui, act, readOnly, now)
      return i === first || ui.expanded.has(it.key) || (!readOnly && ui.focus === it.key) ? card(it, ui, act, readOnly, now) : row(it, act, now)
    }
    rows.forEach((r, i) => list.appendChild(draw(r, i)))
    kids.push(list)
    if (!readOnly && first >= 0) kids.push(el('p', 'dkeys', '1 2 3 pick · → next · ← back · Esc close · 6 s to undo'))
    // patched, not rebuilt (panel/patch.js): a button that draws the same is the same node, so a post never moves focus or hover
    if (window.OrbitPatch) window.OrbitPatch.patch(root, kids)
    else if (root.replaceChildren) root.replaceChildren(...kids)
    else {
      root.textContent = ''
      kids.forEach((k) => root.appendChild(k))
    }
  }

  window.OrbitDecide = { render, oldestFirst, askText, AGE }
})()
