// The sky of the "very cluttered" real Orca shot (2026-12-16), with generic names: 13 planets, Hub and Sales neighbours, a bot parked by
// each (2 and 3 workers out), and 8 idle or paused bots on the outer ring (one runs a subagent). test/declutter.test.ts sweeps it.
import { readFileSync } from 'node:fs'

const T = 1_000_000
const agent = (key: string, state = 'working') => ({ key, workspaceId: 'w', terminalId: 'term-' + key, sessionId: key, agent: 'claude', state, since: 500_000, title: null, phase: null, task: 'Task ' + key, outcome: null })
const planet = (id: string, name: string, n: number) => ({ id, name, moons: n ? [{ id: id + '-m', name: id + '-m', branch: 'feature/' + id, agents: Array.from({ length: n }, (_, i) => agent(id + i)) }] : [], live: n > 0 })
const astro = (id: string, planetId: string) => ({ id, label: 'item ' + id, state: 'working', since: T - 60_000, workspaceId: 'ws-' + id, planet: 'p:' + planetId, project: planetId, terminalId: 'term-' + id })
const bot = (id: string, name: string, kind: string, state: string, astronauts: unknown[] = [], subs: unknown[] = []) => ({ id, name, kind, agent: 'claude', purpose: 'stub', chats: kind === 'station' ? 6 : 1, lastActivityAt: T - 5000, state, since: T - 240_000, chat: 'c-' + id, workers: [], subs, astronauts })

/** The shot's sky: 13 planets, Hub and Sales neighbours, a bot parked by each (2 and 3 workers), and 8 idle or paused bots on the rim. */
export function cluttered() {
  const s = JSON.parse(readFileSync(new URL('../fixtures/sky-snapshot.json', import.meta.url), 'utf8'))
  const names = ['Tools', 'Hub', 'Seasonal reporting', 'Sales', 'Notes', 'Repo one', 'Prism', 'Lectures', 'Shared parts', 'Repo two', 'Attic', 'Repo three', 'Guide']
  s.planets = names.map((n, i) => planet('p-' + i, n, n === 'Hub' ? 2 : n === 'Sales' ? 3 : i % 3 === 0 ? 1 : 0))
  s.sun = { mode: 'none', label: '', project: '' }
  s.sunAgent = null
  s.inner = []
  s.settings.center = 'none'
  s.settings.tilt = 50
  s.bots = [
    bot('lead', 'Lead', 'station', 'working', [astro('l1', 'p-1'), astro('l2', 'p-1')]),
    bot('sales', 'Sales operations', 'station', 'idle', [astro('s1', 'p-3'), astro('s2', 'p-3'), astro('s3', 'p-3')]),
    ...Array.from({ length: 8 }, (_, i) =>
      bot('r' + i, 'Rim ' + i, i % 2 ? 'satellite' : 'station', i === 3 ? 'paused' : 'idle', [], i === 2 ? [{ id: 'sub' + i, label: 'a subagent', state: 'working', since: T - 60_000, kind: 'subagent' }] : [])
    )
  ]
  return s
}

