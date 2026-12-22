// Skies for the generic overlap test (test/layout-overlap.test.ts): the real one (13 projects, 15 bots with 10 that need you, parked,
// docked, working and paused ones, and the decide drawer's items) and seeded random ones. Generic names only.
import { cluttered } from './cluttered.ts'

export const NOW = 1_000_000_000
const agent = (key: string, state = 'working') => ({ key, workspaceId: 'w', terminalId: 'term-' + key, sessionId: key, agent: 'claude', state, since: NOW - 500_000, title: null, phase: null, task: 'Task ' + key, outcome: null })
const astro = (id: string, planet: string) => ({ id, label: 'item ' + id, state: 'working', since: NOW - 60_000, workspaceId: 'ws-' + id, planet, project: planet.slice(2), terminalId: 'term-' + id })
const bot = (id: string, name: string, kind: string, state: string, astronauts: unknown[] = [], projects: unknown[] = []) => ({ id, name, kind, agent: 'claude', purpose: 'stub', chats: kind === 'station' ? 6 : 1, lastActivityAt: NOW - 3_600_000, state, since: NOW - 7_500_000, chat: 'c-' + id, workers: [], subs: [], astronauts, projects })
const waitOf = (botId: string, name: string) => ({ key: botId + ':u:e', botId, bot: name, number: 3, title: 'An item of ' + name, since: NOW - 7_200_000, sent: {}, note: null, questions: [{ prompt: 'Ship it or hold?', options: ['Ship', 'Hold'], rec: 0 }] })

export const BOT_NAMES = ['Lead', 'Desk', 'Watch', 'Guide', 'Keeper', 'Painter', 'Counter', 'Garden', 'Ops', 'Teacher', 'Builder', 'Seller', 'Medic', 'Scout', 'Clerk']

/** The real sky: the cluttered shot's 13 projects, and 15 bots. Ten need you (one of them with a worker out, so parked, and one bound to a
 * project, so docked); the rest: working in its chat (rim, labelled), working with three workers out (parked), docked at rest, docked and
 * working, paused. Every bot that needs you has an item in the decide drawer. */
export function realSky(labelSize: 'small' | 'default' | 'large' = 'default') {
  const s: any = cluttered()
  const at = (i: number) => 'p:p-' + i
  const proj = (i: number) => [{ planet: at(i), id: 'p-' + i, name: s.planets[i].name }]
  s.bots = BOT_NAMES.map((n, i) => {
    const kind = i % 2 ? 'satellite' : 'station'
    if (i === 6) return bot('k' + i, n, kind, 'needs-you', [astro('q1', at(4))])
    if (i === 8) return bot('k' + i, n, kind, 'needs-you', [], proj(7))
    if (i < 10) return bot('k' + i, n, kind, 'needs-you')
    if (i === 10) return bot('k' + i, n, kind, 'working')
    if (i === 11) return bot('k' + i, n, kind, 'working', [astro('q2', at(3)), astro('q3', at(3)), astro('q4', at(3))])
    if (i === 12) return bot('k' + i, n, kind, 'idle', [], proj(1))
    if (i === 13) return bot('k' + i, n, kind, 'working', [], proj(5))
    return bot('k' + i, n, kind, 'paused')
  })
  s.decide = { on: true, readOnly: false, items: s.bots.filter((b: any) => b.state === 'needs-you').map((b: any) => waitOf(b.id, b.name)) }
  s.sources = { down: null }
  s.settings = { ...s.settings, labelSize }
  return s
}

/** A seeded random sky: 1 to 13 projects (some busy), 0 to 15 bots in every state (some parked, some docked), any view angle and centre. */
export function randomSky(seed: number) {
  let x = seed * 2654435761 >>> 0
  const r = () => ((x = (x * 1664525 + 1013904223) >>> 0) / 4294967296)
  const pick = <T,>(a: T[]): T => a[Math.floor(r() * a.length)]
  const s: any = cluttered()
  const n = 1 + Math.floor(r() * 13)
  const words = ['Atlas', 'Beacon', 'Cobalt', 'Delta', 'Ember', 'Fable', 'Granite', 'Harbor', 'Indigo', 'Juniper', 'Kestrel', 'Lumen', 'Meridian reporting suite']
  s.planets = Array.from({ length: n }, (_, i) => {
    const k = r() < 0.5 ? 0 : 1 + Math.floor(r() * 5)
    return { id: 'p-' + i, name: words[i], moons: k ? [{ id: 'p-' + i + '-m', name: 'm', branch: 'feature/x', agents: Array.from({ length: k }, (_, j) => agent('p' + i + 'a' + j)) }] : [], live: k > 0 }
  })
  const sun = r() < 0.4 && n > 1
  if (sun) {
    s.sun = { mode: 'project', label: words[0], project: 'p-0' }
    s.inner = s.planets[0].moons
    s.planets = s.planets.slice(1)
    s.settings.center = 'project:p-0'
  }
  s.settings.tilt = pick([0, 0, 30, 50, 70])
  s.settings.labelSize = pick(['small', 'default', 'large'])
  const nb = Math.floor(r() * 16)
  const planetIds = s.planets.map((p: any) => 'p:' + p.id)
  s.bots = Array.from({ length: nb }, (_, i) => {
    const state = pick(['idle', 'idle', 'working', 'needs-you', 'needs-you', 'paused'])
    const out = planetIds.length && r() < 0.3 ? Array.from({ length: 1 + Math.floor(r() * 3) }, (_, j) => astro('b' + i + 'w' + j, pick(planetIds))) : []
    const home = planetIds.length && r() < 0.2 ? pick(planetIds) : null
    const projects = home ? [{ planet: home, id: home.slice(2), name: 'x' }] : []
    return bot('b' + i, pick(BOT_NAMES) + ' ' + i, r() < 0.5 ? 'station' : 'satellite', state, out, projects)
  })
  s.decide = { on: true, readOnly: false, items: [] } // as the worker posts it while bots are on
  return s
}
