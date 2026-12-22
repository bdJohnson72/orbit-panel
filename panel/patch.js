// Patch, not rebuild (bug 2026-12-21: "the panel keeps refreshing, I lose my place"). The worker posts a snapshot about once a second;
// the rail and the decide drawer build their nodes fresh from it as before, then OrbitPatch.patch(parent, fresh) puts them in place by
// keeping every old node that still draws the same. A kept node is never removed, so its focus, hover, scroll and open card stay.
// The rules, so a kept node never acts on stale data:
// - A node is matched to an old one by its tag, its first class and data-key, data-id, data-card, data-qi and data-act (else by order
//   among its kind).
// - An old node whose drawn form (sig: tag, class, data-*, title, type, disabled, hidden, inline style, then its children or its text)
//   equals the fresh one's is kept as it is.
// - Otherwise a plain container (no listeners of its own) is kept and patched in place: its own fields copied, its children patched.
// - A button, input or link carries listeners that close over the data it was built from, so it is kept only when it draws the same,
//   else replaced; except a node marked _live (a rail row), whose listeners read its _live data, which is copied over. A canvas's pixels
//   are not in its sig (its data-look stands in for them), so a canvas is kept only when it draws the same.
;(function () {
  const REUSE = true // false: every patch puts the fresh nodes in (what the panel did before; test/keep-place.test.ts's bad control)
  const kidsOf = (n) => Array.from((n && n.children) || [])
  const styleOf = (n) => (n.style && typeof n.style.cssText === 'string' ? n.style.cssText : JSON.stringify(n.style || {}))
  const ACTIVE = new Set(['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'A', 'CANVAS'])
  const keyOf = (n) => {
    const d = n.dataset || {}
    return [n.tagName, String(n.className || '').split(' ')[0], d.key, d.id, d.card, d.qi, d.act].join('|')
  }
  function sig(n) {
    const own = [n.tagName, n.className, JSON.stringify(Object.assign({}, n.dataset)), n.title || '', n.type || '', !!n.disabled, !!n.hidden, styleOf(n)].join('\u0001')
    const k = kidsOf(n)
    return own + '\u0002' + (k.length ? k.map(sig).join('\u0003') : String(n.textContent == null ? '' : n.textContent))
  }
  // parent's children become exactly `want`, in order, without removing a node that stays
  function place(parent, want) {
    const cur = kidsOf(parent)
    const nodes = parent.childNodes ? Array.from(parent.childNodes) : cur
    if (nodes.length === want.length && want.every((n, i) => nodes[i] === n)) return
    if (typeof parent.insertBefore !== 'function') return parent.replaceChildren(...want)
    const keep = new Set(want)
    for (const n of nodes) if (!keep.has(n)) parent.removeChild(n)
    want.forEach((n, i) => {
      const at = parent.childNodes[i]
      if (at !== n) parent.insertBefore(n, at || null)
    })
  }
  function update(o, f) {
    o.className = f.className
    const od = o.dataset
    for (const k of Object.keys(Object.assign({}, od))) if (!(k in f.dataset)) delete od[k]
    for (const k of Object.keys(Object.assign({}, f.dataset))) if (od[k] !== f.dataset[k]) od[k] = f.dataset[k]
    if ((o.title || '') !== (f.title || '')) o.title = f.title || ''
    if (o.disabled !== f.disabled && f.disabled !== undefined) o.disabled = f.disabled
    if (o.hidden !== f.hidden) o.hidden = f.hidden
    if (o.style && typeof o.style.cssText === 'string') {
      if (o.style.cssText !== f.style.cssText) o.style.cssText = f.style.cssText
    } else o.style = Object.assign({}, f.style)
    if (f._live !== undefined) o._live = f._live
    const fk = kidsOf(f)
    if (fk.length) patch(o, fk)
    else {
      if (kidsOf(o).length) place(o, [])
      if (o.textContent !== f.textContent) o.textContent = f.textContent
    }
  }
  function patch(parent, fresh) {
    if (!REUSE) return place(parent, fresh)
    const pool = new Map()
    for (const o of kidsOf(parent)) {
      const k = keyOf(o)
      if (!pool.has(k)) pool.set(k, [])
      pool.get(k).push(o)
    }
    const want = fresh.map((f) => {
      const q = pool.get(keyOf(f))
      const o = q && q.shift()
      if (!o) return f
      if (sig(o) === sig(f)) {
        if (f._live !== undefined) o._live = f._live
        return o
      }
      if (ACTIVE.has(f.tagName) && f._live === undefined) return f
      update(o, f)
      return o
    })
    place(parent, want)
  }
  window.OrbitPatch = { patch, sig }
})()
