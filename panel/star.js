// The star in the middle of the sky: what waits on the person, in one mark (picked 2026-12-22; it took the place of the amber tab on the
// left edge). Pure: no DOM, no canvas, and the clock comes in, so test/star.test.ts runs it under node. orbit.js loads this as a classic
// script (window.OrbitStar) and draws it; node gets module.exports.
//
//   nothing waits    a calm white-hot star in a wide soft light, no number
//   something waits  a ball of fire (fire.js) with the count: snapshot.needs' length, the one number the header and the drawer show
//   one is old       the same star with longer flames. Old: waiting since before today, the person's local day. One level: no growth, no
//                    pulse, gone when the last old one is answered. A question with no known start time never does it.
//
// view(needs, now, opts) -> { n, old, title, oldest, does, stuck, label }
//   opts: ask(need) -> { text, who }, age(ms) -> "3h", readOnly, stuck (how many workers are)
;(function (root) {
  'use strict'

  /** The start of the local day now lies in. */
  function dayStart(now) {
    const d = new Date(now)
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  }
  function view(needs, now, opts) {
    const o = opts || {}
    const n = needs.length
    const today = dayStart(now)
    const old = needs.some((q) => q.since > 0 && q.since < today) // no start time is null, or 0 for an item (src/decide.ts)
    const known = needs.filter((q) => q.since > 0).sort((a, b) => a.since - b.since)
    const first = known[0] || needs[0]
    const stuck = o.stuck ? o.stuck + (o.stuck === 1 ? ' worker is stuck' : ' workers are stuck') : ''
    if (!n) return { n, old: false, title: 'Nothing waits on you', oldest: null, does: '', stuck, label: 'Nothing waits on you.' + (stuck ? ' ' + stuck + '.' : '') }
    const title = n + (n === 1 ? ' question waits on you' : ' questions wait on you')
    const oldest = { ...(o.ask ? o.ask(first) : { text: first.label, who: '' }), since: first.since > 0 ? first.since : null }
    const does = (o.readOnly ? 'see ' : 'answer ') + (n === 1 ? 'it' : 'them')
    const by = [oldest.who, oldest.since && o.age ? o.age(now - oldest.since) : ''].filter(Boolean).join(', ')
    const said = oldest.text + (/[.?!…]$/.test(oldest.text) ? '' : '.') + (by ? ' ' + by + '.' : '')
    return { n, old, title, oldest, does, stuck: '', label: title + '. Oldest: ' + said + (old ? ' Waiting since before today.' : '') + ' Press to ' + does + '.' }
  }

  const api = { view, dayStart }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.OrbitStar = api
})(typeof window !== 'undefined' ? window : globalThis)
