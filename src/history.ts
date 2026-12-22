// The persistent history: every finished worker or agent once, in the plugin's own storage (storage:own, nothing new asked for). The sun's
// card reads its counts; the constellation of the day and the 100th-worker comet read day() and summary(). Who finished, and which
// sightings are the same finish, is src/finishes.ts; this file keeps the record and never throws at its caller.
//
// Orca's storage (read from the app's own code, 2026-12-22) is one storage.json per plugin, rewritten whole and indented on every set:
// 256 KiB of JSON a value, 5 MiB the file, 1024 keys. So a day is a value of its own, a finish is one line of text (an object would be
// indented field by field), and only DETAIL_DAYS days keep their lines. The keys:
//   history                 { v, since, day, before: [done, failed], days: { '2026-12-22': [done, failed], ... } }  the counts of every day
//   history.<day>           { v, since, base: [done, failed], from, refs, items }  one local day's finishes; base counts what lost its line
//   history.backup          the main record as it was at the end of the last day it was written on
//   history.damaged.<what>  a value that could not be read, kept as it was found ('main' or the day)
// A day is written before the main record, and a day's own lines win over the count beside them, so a stop between the two loses nothing.
//
// Safety: `since` marks one history (a clear starts another), and nothing from before it counts. Every write reads the stored value again
// and joins it, so a start that could not read the store never replaces what is there. A value that is not a record is set aside before
// anything is written in its place. A record from a newer Orbit is left alone.

export const VERSION = 1
export const DETAIL_DAYS = 30 // local days that keep each finish; older ones are a count
export const COUNT_DAYS = 1096 // local days that keep a count of their own (3 years); older ones are in `before`
const TITLE_MAX = 80
const DAY_BYTES = 250_000 // a day's value stays under Orca's 262,144: past this its oldest titles go, never a finish
const MAIN = 'history'
const BACKUP = 'history.backup'
const DAMAGED = 'history.damaged.'
const DAY_KEY = /^history\.(\d{4}-\d{2}-\d{2})$/

export type Ref = { id: string; name: string }
// id: 'w:<dispatch id>' (a bot's worker) or 'a:<session id>' (an agent). at: when it ended, not when it was seen.
export type Finish = { id: string; at: number; outcome: 'done' | 'failed'; title: string; project: Ref | null; bot: Ref | null }
export type Count = [done: number, failed: number]
/** What the panel gets. day: the local day `today` counts (the panel's own day may have moved on). failed is part of total. */
export type HistorySummary = { day: string; today: number; total: number; failed: number; since: string; note: string }
export type HistoryStore = { get(key: string): Promise<unknown>; set(key: string, value: never): Promise<void>; delete(key: string): Promise<void>; keys(): Promise<string[]> }
type Raw = Record<string, unknown>
export type Steps = Record<number, (old: any) => unknown>
type Item = Finish & { also: string[] } // also: other ids of the same finish (a worker's own agent)
type Day = { base: Count; from: number; items: Item[] }
type Main = { since: number; day: string; before: Count; days: Map<string, Count> }

// From version n to n + 1. Version 1 is the first, so there is nothing to step yet.
const STEPS: Steps = {}

const pad = (n: number, w = 2): string => String(n).padStart(w, '0')
/** The local day a moment falls on. Read from the calendar, never from a count of 24 hours, so a 23 or 25 hour day is one day. */
export function dayOf(ms: number): string {
  const d = new Date(ms)
  return `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
/** n days on from a day's name, by the calendar alone (UTC has no clock changes). */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

const obj = (v: unknown): Raw | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : null)
const whole = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0
const count = (v: unknown): Count | null => (Array.isArray(v) && v.length === 2 && whole(v[0]) && whole(v[1]) ? [v[0], v[1]] : null)
const plus = (a: Count, b: Count): Count => [a[0] + b[0], a[1] + b[1]]
const most = (a: Count, b: Count): Count => (a[0] + a[1] >= b[0] + b[1] ? a : b)
const line = (s: string): string => s.replace(/\s+/g, ' ').trim()
const cut = (s: string): string => (s.length > TITLE_MAX ? s.slice(0, TITLE_MAX - 1) + '…' : s)
const bytes = (v: unknown): number => new TextEncoder().encode(JSON.stringify(v)).length

// ---------------------------------------------------------------- the stored shapes
function packDay(d: Day, since: number): Raw {
  const refs: string[] = []
  const ref = (r: Ref | null): string => {
    if (!r) return ''
    const s = `${line(r.id)}\t${line(r.name)}`
    const i = refs.indexOf(s)
    return String(i >= 0 ? i : refs.push(s) - 1)
  }
  const items = d.items.map((f) => [f.id, f.at, f.outcome === 'failed' ? 'f' : 'd', ref(f.project), ref(f.bot), f.also.join(','), f.title].join('\t'))
  return { v: VERSION, since, base: d.base, from: d.from, refs, items }
}
/** A stored day, with `whole` false when any part of it could not be read (the parts that could are kept); null when it is no day at all. */
function readDay(raw: unknown): (Day & { since: number; whole: boolean }) | null {
  const o = obj(raw)
  if (!o || o.v !== VERSION || !whole(o.since) || !Array.isArray(o.items)) return null
  const base = count(o.base)
  const refs = Array.isArray(o.refs) ? o.refs : []
  const ref = (s: string): Ref | null => {
    const [id, name] = s === '' || typeof refs[Number(s)] !== 'string' ? [] : (refs[Number(s)] as string).split('\t')
    return id ? { id, name: name ?? '' } : null
  }
  const items: Item[] = []
  for (const x of o.items) {
    const p = typeof x === 'string' ? x.split('\t') : []
    const at = Number(p[1])
    if (p.length !== 7 || !p[0] || !whole(at) || at === 0 || (p[2] !== 'd' && p[2] !== 'f')) continue
    items.push({ id: p[0], at, outcome: p[2] === 'f' ? 'failed' : 'done', title: p[6], project: ref(p[3]), bot: ref(p[4]), also: p[5] ? p[5].split(',') : [] })
  }
  return { since: o.since, base: base ?? [0, 0], from: whole(o.from) ? o.from : 0, items, whole: !!base && items.length === o.items.length }
}
const packMain = (m: Main): Raw => ({ v: VERSION, since: m.since, day: m.day, before: m.before, days: Object.fromEntries([...m.days].sort(([a], [b]) => (a < b ? -1 : 1))) })
function readMain(raw: unknown): Main | null {
  const o = obj(raw)
  const before = count(o?.before)
  const days = obj(o?.days)
  if (!o || o.v !== VERSION || !whole(o.since) || !before || !days) return null
  const m: Main = { since: o.since, day: typeof o.day === 'string' ? o.day : '', before, days: new Map() }
  for (const [k, v] of Object.entries(days)) {
    const c = count(v)
    if (!c || !DAY_KEY.test(`history.${k}`)) return null
    m.days.set(k, c)
  }
  return m
}
/** An older record stepped up to this version; what cannot be stepped comes back as null (damage). */
function migrate(raw: unknown, steps: Steps): unknown {
  let r = raw
  for (let n = 0; n < 100; n++) {
    const v = obj(r)?.v
    if (typeof v !== 'number' || v >= VERSION) return r
    const step = steps[v]
    if (!step) return null
    try {
      r = step(r)
    } catch {
      return null
    }
  }
  return null
}

// ---------------------------------------------------------------- the record
export type History = ReturnType<typeof openHistory>
export function openHistory(store: HistoryStore, opts: { now: () => number; log: (m: string) => void; steps?: Steps }) {
  const { now, log } = opts
  const steps = opts.steps ?? STEPS
  // unread: the store did not answer yet, finishes wait in `queue`. newer: another Orbit's record, hands off.
  let state: 'unread' | 'ready' | 'newer' = 'unread'
  let main: Main = { since: now(), day: '', before: [0, 0], days: new Map() }
  let days = new Map<string, Day>()
  let known = new Map<string, string>() // every id with a line, and its `also` ids -> its day
  let blind = false // nothing was found at the start: look again before the first write, in case the store only could not be read
  const queue = new Map<string, Finish>() // by id: the same finish is offered again on every look
  const dirty = new Set<string>() // days to write
  let mainDirty = false
  const drop = new Set<string>() // keys to delete once the main record is written
  const aside = new Map<string, unknown>() // damaged values to keep before their key is written
  let damaged = false
  let trouble = '' // the last write or read that failed, said once
  let tail: Promise<unknown> = Promise.resolve()

  const fail = (what: string, e: unknown): void => {
    const m = `history: ${what}: ${String((e as Error)?.message ?? e)}`
    if (m !== trouble) log(m)
    trouble = m
  }
  /** One operation at a time: each reads, changes and writes the same keys. */
  const run = <T>(fn: () => Promise<T>): Promise<T> => {
    const p = tail.then(fn)
    tail = p.catch(() => {})
    return p
  }
  const countOf = (d: Day): Count => d.items.reduce<Count>((c, f) => plus(c, f.outcome === 'failed' ? [0, 1] : [1, 0]), d.base)
  const know = (day: string, f: Item): void => [f.id, ...f.also].forEach((id) => void known.set(id, day))
  const changed = (day: string): void => {
    main.days.set(day, countOf(days.get(day) as Day))
    dirty.add(day)
    mainDirty = true
  }

  /** Days past their limit: a detailed one becomes its count, a very old count joins `before`. */
  function fold(): void {
    const today = dayOf(now())
    const detailFrom = addDays(today, 1 - DETAIL_DAYS)
    const countFrom = addDays(today, 1 - COUNT_DAYS)
    for (const [day, d] of [...days]) {
      if (day >= detailFrom) continue
      for (const f of d.items) for (const id of [f.id, ...f.also]) known.delete(id)
      days.delete(day)
      dirty.delete(day)
      drop.add(`history.${day}`)
      mainDirty = true
    }
    for (const [day, c] of [...main.days]) {
      if (day >= countFrom) continue
      main.before = plus(main.before, c)
      main.days.delete(day)
      mainDirty = true
    }
  }

  async function read(): Promise<void> {
    let raw: unknown
    let keys: string[]
    const values = new Map<string, unknown>()
    try {
      raw = await store.get(MAIN)
      keys = await store.keys()
      for (const k of keys) if (DAY_KEY.test(k) || k === BACKUP) values.set(k, await store.get(k))
    } catch (e) {
      return fail('could not be read', e)
    }
    const v = obj(raw)?.v
    if (typeof v === 'number' && v > VERSION) {
      state = 'newer'
      return
    }
    let m = readMain(migrate(raw, steps))
    damaged = keys.some((k) => k.startsWith(DAMAGED))
    const stored = [...values].flatMap(([k, val]) => (k === BACKUP ? [] : [{ day: (DAY_KEY.exec(k) as RegExpExecArray)[1], raw: val, d: readDay(val) }]))
    blind = raw == null && values.size === 0
    if (!m && !blind) {
      // no main record, or a damaged one: the daily copy, brought up to date by the days themselves below
      m = readMain(migrate(values.get(BACKUP) ?? null, steps)) ?? { since: Math.min(now(), ...stored.flatMap((s) => (s.d ? [s.d.since] : []))), day: '', before: [0, 0], days: new Map() }
      damaged = true
      mainDirty = true
      if (raw != null) aside.set('main', raw)
      log('history: the main record was damaged or missing and was rebuilt from its daily copy and the days')
    }
    if (!m) {
      m = { since: now(), day: '', before: [0, 0], days: new Map() }
      mainDirty = true
    } else if (obj(raw)?.v !== VERSION) mainDirty = true
    main = m
    days = new Map()
    known = new Map()
    for (const { day, raw: val, d } of stored) {
      if (d && d.since < main.since) {
        drop.add(`history.${day}`) // left over from a cleared history
        continue
      }
      const items = d?.items ?? []
      const next: Day = { base: d?.base ?? [0, 0], from: d?.from ?? 0, items }
      days.set(day, next)
      items.forEach((f) => know(day, f))
      if (!d?.whole) {
        // what lost its line stays in the count, and a finish from before now is not taken again: it may be one of those
        const had = main.days.get(day) ?? [0, 0]
        const have = countOf(next)
        next.base = plus(next.base, [Math.max(0, had[0] - have[0]), Math.max(0, had[1] - have[1])])
        next.from = now()
        aside.set(day, val)
        damaged = true
        log(`history: ${day} was damaged: ${items.length} of its finishes could be read, its count is kept`)
      }
      if (JSON.stringify(main.days.get(day)) !== JSON.stringify(countOf(next)) || !d?.whole) changed(day)
    }
    // a counted day inside the limit with no value of its own: its lines are gone, its count is not
    const detailFrom = addDays(dayOf(now()), 1 - DETAIL_DAYS)
    for (const [day, c] of main.days) if (day >= detailFrom && !days.has(day)) days.set(day, { base: c, from: now(), items: [] })
    state = 'ready'
    trouble = ''
    fold()
    const waiting = [...queue.values()]
    queue.clear()
    take(waiting)
  }

  function take(list: Finish[]): Finish[] {
    if (state !== 'ready') {
      if (state === 'unread') for (const f of list) queue.set(f.id, f)
      return []
    }
    fold()
    const t = now()
    const detailFrom = addDays(dayOf(t), 1 - DETAIL_DAYS)
    const added: Finish[] = []
    for (const f0 of list) {
      const at = Math.floor(Math.min(f0.at, t))
      if (!f0.id || !Number.isFinite(at) || at < main.since) continue
      const day = dayOf(at)
      if (day < detailFrom) continue
      const f: Item = { ...f0, id: line(f0.id), at, title: cut(line(f0.title)), also: [] }
      const was = known.get(f.id)
      if (was) {
        // the same worker or agent again: on its own day the newest ending is the one that stands, later days leave it alone
        const items = days.get(was)?.items ?? []
        const i = items.findIndex((x) => x.id === f.id)
        // (a failure can also be learned a moment late, for the same ending)
        if (i >= 0 && was === day && (at > items[i].at || (at === items[i].at && f.outcome === 'failed' && items[i].outcome === 'done'))) {
          items[i] = { ...f, also: items[i].also }
          changed(day)
        }
        continue
      }
      const d: Day = days.get(day) ?? { base: [0, 0], from: 0, items: [] }
      if (at < d.from) continue
      days.set(day, d)
      d.items.push(f)
      know(day, f)
      changed(day)
      added.push(bare(f))
    }
    return added
  }
  const bare = ({ also: _also, ...f }: Item): Finish => f

  async function keepAside(what: string): Promise<void> {
    if (!aside.has(what)) return
    if ((await store.get(DAMAGED + what)) == null) await store.set(DAMAGED + what, aside.get(what) as never)
    aside.delete(what)
  }

  async function save(): Promise<void> {
    if (state === 'unread') await read()
    if (state !== 'ready' || (!mainDirty && !dirty.size && !drop.size)) return
    try {
      const raw = await store.get(MAIN)
      if (blind) {
        if (raw != null || (await store.keys()).some((k) => DAY_KEY.test(k))) {
          // there was a history after all: read it, then add what this run saw
          for (const d of days.values()) for (const f of d.items) queue.set(f.id, bare(f))
          dirty.clear()
          state = 'unread'
          await read()
          return (state as string) === 'ready' ? await save() : undefined
        }
      }
      const old = readMain(raw)
      const v = obj(raw)?.v
      if (typeof v === 'number' && v > VERSION) {
        state = 'newer'
        return
      }
      if (raw != null && !old && !(typeof v === 'number' && v < VERSION) && !aside.has('main')) aside.set('main', raw) // damaged while running
      for (const day of [...dirty]) {
        const d = days.get(day) as Day
        const key = `history.${day}`
        const stored = await store.get(key)
        const had = readDay(stored)
        if (stored != null && !had && !aside.has(day)) aside.set(day, stored)
        if (had && had.since >= main.since) for (const f of had.items) if (!known.has(f.id)) (d.items.push(f), know(day, f))
        await keepAside(day)
        let out = packDay(d, main.since)
        if (bytes(out) > DAY_BYTES) {
          let over = bytes(out) - DAY_BYTES
          for (const f of [...d.items].sort((a, b) => a.at - b.at)) {
            if (over <= 0) break
            over -= bytes(f.title) - 2
            f.title = ''
          }
          out = packDay(d, main.since)
        }
        await store.set(key, out as never)
        main.days.set(day, countOf(d))
        dirty.delete(day)
      }
      await keepAside('main')
      const today = dayOf(now())
      if (old && old.day !== today) await store.set(BACKUP, packMain(old) as never)
      main.day = today
      await store.set(MAIN, packMain(main) as never)
      mainDirty = blind = false // only a write that worked shows the store could be read
      for (const k of [...drop]) {
        await store.delete(k)
        drop.delete(k)
      }
      trouble = ''
    } catch (e) {
      fail('not saved, kept in memory and tried again', e)
    }
  }

  return {
    /** Reads the store. Everything else reads it first too, so this only makes it early. */
    load: (): Promise<void> => run(async () => (state === 'unread' ? save() : undefined)),
    /** Adds finishes and returns the ones that were new. Never throws; what cannot be written waits for the next call or flush. */
    record: (list: Finish[]): Promise<Finish[]> =>
      run(async () => {
        if (state === 'unread') await read()
        const was = `${dirty.size}/${mainDirty}`
        const added = take(list)
        if (added.length || `${dirty.size}/${mainDirty}` !== was) await save() // nothing new: what a full store refused waits for flush
        return added
      }),
    /** `other` is one more id of the finish `id` (a worker's own agent): seen again under it, nothing is added. */
    alias: (id: string, other: string): Promise<void> =>
      run(async () => {
        const day = known.get(id)
        const f = day && days.get(day)?.items.find((x) => x.id === id)
        if (!day || !f || known.has(other)) return
        f.also.push(line(other))
        know(day, f)
        changed(day)
        await save()
      }),
    /** Tries again what is not written yet. */
    flush: (): Promise<void> => run(save),
    knows: (id: string): boolean => known.has(id),
    ready: (): boolean => state === 'ready',
    since: (): number => main.since,
    /** One local day's finishes, oldest first; empty past DETAIL_DAYS. */
    day: (day: string): Finish[] => [...(days.get(day)?.items ?? [])].sort((a, b) => a.at - b.at).map(bare),
    /** Every counted day. */
    counts: (): Map<string, Count> => new Map(main.days),
    summary: (): HistorySummary => {
      const day = dayOf(now())
      const [done, failed] = state === 'ready' ? [...main.days.values()].reduce(plus, main.before) : [0, 0]
      const t = state === 'ready' ? (main.days.get(day) ?? [0, 0]) : [0, 0]
      const note = state === 'newer' ? 'The history was written by a newer Orbit, so this one leaves it alone.' : state === 'unread' && trouble ? 'The history could not be read yet. Orbit keeps trying.' : trouble ? 'The newest finishes are not saved yet. Orbit keeps trying.' : damaged ? 'Part of the history could not be read. Its counts are kept and the damaged part is set aside.' : ''
      return { day, today: t[0] + t[1], total: done + failed, failed, since: dayOf(main.since), note }
    },
    /** Deletes the whole history, set-aside parts too, and starts a new one now. False when the store refused: then nothing was cleared. */
    clear: (): Promise<boolean> =>
      run(async () => {
        const fresh: Main = { since: now(), day: dayOf(now()), before: [0, 0], days: new Map() }
        let keys: string[]
        try {
          keys = (await store.keys()).filter((k) => k.startsWith('history.'))
          await store.set(MAIN, packMain(fresh) as never) // first: from here on the old days count as cleared, even if a delete fails
        } catch (e) {
          fail('not cleared', e)
          return false
        }
        main = fresh
        days = new Map()
        known = new Map()
        queue.clear()
        dirty.clear()
        drop.clear()
        aside.clear()
        mainDirty = damaged = blind = false
        state = 'ready'
        trouble = ''
        keys.forEach((k) => drop.add(k))
        await save()
        return drop.size === 0
      })
  }
}
