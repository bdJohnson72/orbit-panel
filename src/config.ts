// The plugin's one config object (storage key `config`) and the one place that changes it. Pure, so test/config.test.ts runs it
// under node. The file is the source of truth: the control panel and `orbit.config.set` both go through mergeConfig.
import { centerValue, parseCenter } from './center.ts'
import type { SunRoot } from './mapping.ts'

export type Config = {
  center?: string // none | project:<id, name or folder> | <agent title> | <agent title>@<project>; absent = none
  centerLabel?: string // the words under the sun, instead of "<project> · <agent title>"
  hiddenProjects?: string[] // project ids the person unchecked; absent = every project shown, so a new project is shown
  sunRoots?: SunRoot[] // scratch-run folders that belong to the sun (a prefix ending in "-" or "/" matches any path that starts with it)
  bots?: boolean // false = no Orca bots; absent (or a true stored before 1.3) = on: bots orbit as stations and satellites when an orca CLI lists any
  tilt?: number // the view angle in whole degrees, 1..VIEW_ANGLE_MAX: the solar system tipped toward the viewer; absent = 0, top-down
  scenery?: false // false = the extra scenery is off; absent = on (the default)
  dusk?: false // false = no dusk warmth after a long stretch of deciding; absent = on (the default)
  labelSize?: 'small' | 'large' // the Label size setting; absent = default (today's sizes)
  sky?: 'light' | 'dark' // the Sky setting: draw this sky whatever Orca's theme; absent = auto, follow the theme
  stuckAfter?: number // minutes a working worker may go with no progress before it counts as stuck; absent = STUCK_AFTER_MIN
  beads?: false // false = Orbit never runs bd (the Beads switch); absent = on: a store it finds is read
  beadsStores?: BeadsPair[] // where a repo's Beads store is when it is outside the repo
  previewAgents?: number // dev: pad with n fake agents to look at growth
  previewBots?: Record<string, PreviewBot> // dev: show these bots (by name) in this state, for a screenshot; never set otherwise
  previewSubagents?: { n: number; bot: string } // dev: n fake working subagents and one finished one on the first agent and on that bot (by name; empty: the first), for a screenshot
}

/** A repo folder (its main checkout or any worktree of it) and the Beads folder it uses; both may start with ~. sources.ts beadsStoreOf. */
export type BeadsPair = { repo: string; beads: string }

// A previewBots entry: a state, or a state with n fake astronaut workers (1-4) in a project (by name; empty: the first busy planet).
export type PreviewBot = 'working' | 'needs-you' | { state: 'working' | 'needs-you' | 'idle'; workers: number; project: string }
const previewBot = (v: unknown): PreviewBot | null => {
  if (v === 'working' || v === 'needs-you') return v
  const o = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
  if (!o || !(o.state === 'working' || o.state === 'needs-you' || o.state === 'idle')) return null
  const n = Math.floor(Number(o.workers))
  return { state: o.state, workers: Number.isFinite(n) ? Math.max(0, Math.min(4, n)) : 0, project: typeof o.project === 'string' ? o.project.trim() : '' }
}

// "Stuck after" (2026-12-19): whole minutes, STUCK_AFTER_LO..STUCK_AFTER_HI; the default is no setting.
export const STUCK_AFTER_MIN = 20
const STUCK_AFTER_LO = 5
const STUCK_AFTER_HI = 240
const stuckAfter = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  if (!Number.isFinite(n)) return undefined
  const m = Math.round(Math.min(STUCK_AFTER_HI, Math.max(STUCK_AFTER_LO, n)))
  return m === STUCK_AFTER_MIN ? undefined : m
}

export const VIEW_ANGLE_MAX = 65 // degrees; panel/tilt.js MAX_DEG is the same number (tested)

// A view angle from a slider or the command line: a number or a numeric string, held to 0..VIEW_ANGLE_MAX and rounded to a whole
// degree. 0 is the default, so it is "no setting"; anything that is not a number clears the key too.
const angle = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  if (!Number.isFinite(n)) return undefined
  const d = Math.round(Math.min(VIEW_ANGLE_MAX, Math.max(0, n)))
  return d === 0 ? undefined : d
}

const text = (v: unknown): string | undefined => {
  if (v === null || v === undefined) return undefined
  const s = String(v).trim()
  return s === '' ? undefined : s
}
const ids = (v: unknown): string[] | undefined => {
  if (!Array.isArray(v)) return undefined
  const out = [...new Set(v.map((x) => String(x)).filter((x) => x !== ''))]
  return out.length ? out : undefined
}
// A root is a bare prefix string or { prefix, label }; the label names the moons ("<label> run d902").
const roots = (v: unknown): SunRoot[] | undefined => {
  if (!Array.isArray(v)) return undefined
  const out: SunRoot[] = []
  for (const x of v) {
    if (typeof x === 'string' && x) out.push({ prefix: x, label: 'Experiment' })
    else if (x && typeof x === 'object' && typeof (x as SunRoot).prefix === 'string' && (x as SunRoot).prefix) out.push({ prefix: (x as SunRoot).prefix, label: text((x as SunRoot).label) ?? 'Experiment' })
  }
  return out.length ? out : undefined
}

// Both halves, or it is no pair; a trailing slash goes, and a repo named twice keeps its last store.
const pairs = (v: unknown): BeadsPair[] | undefined => {
  if (!Array.isArray(v)) return undefined
  const path = (x: unknown): string => (typeof x === 'string' ? x.trim().replace(/(.)[\\/]+$/, '$1') : '')
  const out = new Map<string, string>()
  for (const x of v) {
    const repo = path((x as BeadsPair | null)?.repo)
    const beads = path((x as BeadsPair | null)?.beads)
    if (repo && beads) out.set(repo, beads)
  }
  return out.size ? [...out].map(([repo, beads]) => ({ repo, beads })) : undefined
}

const GONE_KEYS = ['tray', 'queuePath', 'answerTitle', 'answerTerminalId', 'testTerminalId', 'submit', 'workingMark']

/** `input` is what a caller sent; keys it does not name keep their value, a key it names with an empty value is cleared. */
export function mergeConfig(cur: Config, input: unknown): Config {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const next: Config = { ...cur }
  delete (next as Record<string, unknown>).decideSend // gone 2026-12-19 (every bot gets the decide-now choice): an old stored list is dropped
  // Gone 2026-12-19: the needs-you adapter left Orbit for its own local plugin, so its old stored keys are dropped. workingMark (the old drawing of working bots) went 2026-12-22.
  for (const k of GONE_KEYS) delete (next as Record<string, unknown>)[k]
  if ('sunRoots' in i) next.sunRoots = roots(i.sunRoots)
  if ('centerLabel' in i) next.centerLabel = text(i.centerLabel)
  if ('previewAgents' in i) next.previewAgents = Number(i.previewAgents) > 0 ? Number(i.previewAgents) : undefined
  if ('previewSubagents' in i) {
    const ps = i.previewSubagents && typeof i.previewSubagents === 'object' ? (i.previewSubagents as Record<string, unknown>) : { n: i.previewSubagents }
    const n = Math.min(6, Math.floor(Number(ps.n)))
    next.previewSubagents = n > 0 ? { n, bot: typeof ps.bot === 'string' ? ps.bot : '' } : undefined
  }
  if ('previewBots' in i) {
    const pb = i.previewBots && typeof i.previewBots === 'object' && !Array.isArray(i.previewBots) ? (i.previewBots as Record<string, unknown>) : {}
    const keep = Object.entries(pb).map(([k, v]) => [k, previewBot(v)] as const).filter((e): e is [string, PreviewBot] => e[1] !== null)
    next.previewBots = keep.length ? Object.fromEntries(keep) : undefined
  }
  if ('center' in i) {
    const c = parseCenter(i.center)
    next.center = c.kind === 'none' ? undefined : centerValue(c) // none is the default, so it is "no setting"
  }
  if ('hiddenProjects' in i) next.hiddenProjects = ids(i.hiddenProjects)
  const one = i.projectShown
  if (one && typeof one === 'object') {
    const { id, shown } = one as { id?: unknown; shown?: unknown }
    const key = text(id)
    if (key !== undefined && typeof shown === 'boolean') {
      const rest = (next.hiddenProjects ?? []).filter((x) => x !== key)
      next.hiddenProjects = shown ? rest : [...rest, key]
      if (next.hiddenProjects.length === 0) next.hiddenProjects = undefined
    }
  }
  if (i.bots === false) next.bots = false
  else if (i.bots === true) next.bots = undefined // on is the default
  if ('tilt' in i) next.tilt = angle(i.tilt)
  if ('stuckAfter' in i) next.stuckAfter = stuckAfter(i.stuckAfter)
  if ('beadsStores' in i) next.beadsStores = pairs(i.beadsStores)
  if (i.beads === false) next.beads = false
  else if (i.beads === true) next.beads = undefined // on is the default
  if (i.scenery === false) next.scenery = false
  else if (i.scenery === true) next.scenery = undefined // on is the default
  if (i.dusk === false) next.dusk = false
  else if (i.dusk === true) next.dusk = undefined // on is the default
  if (i.labelSize === 'small' || i.labelSize === 'large') next.labelSize = i.labelSize
  else if (i.labelSize === 'default') next.labelSize = undefined // default is no setting
  if (i.sky === 'light' || i.sky === 'dark') next.sky = i.sky
  else if (i.sky === 'auto') next.sky = undefined // auto is no setting
  return JSON.parse(JSON.stringify(next)) as Config // drops cleared (undefined) keys: a storage value must be JSON
}
