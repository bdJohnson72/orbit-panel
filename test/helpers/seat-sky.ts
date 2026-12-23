// Skies for the working bots in their seats (test/seats.test.ts, dev/sky-lab.ts): 15 bots, five of them working, over 1 to 12 projects.
// Invented names only.
import { BOT_NAMES, NOW, realSky } from './layout-sky.ts'

type Worker = { id: string; at: number; stuck?: boolean; failed?: boolean; label?: string }
const worker = (w: Worker) => ({ id: w.id, label: w.label ?? 'Task ' + w.id, state: w.failed ? 'done' : 'working', since: NOW - 50 * 60_000, progressAt: w.stuck ? NOW - 42 * 60_000 : NOW - 60_000, workspaceId: 'ws-' + w.id, planet: 'p:p-' + w.at, project: 'p-' + w.at, terminalId: 'term-' + w.id, ...(w.failed ? { outcome: 'failed' } : {}) })

/** n projects, 15 bots: Medic works with two workers out, Counter with three (one stuck, one failed), Builder with six, Scout alone in its
 * chat, Seller with one while an item of its own waits; Lead and Desk wait; Garden is bound to the first project and at rest. */
export function seatSky(n: number, labelSize: 'small' | 'default' | 'large' = 'default'): any {
  const s: any = realSky(labelSize)
  s.settings.tilt = 0
  s.settings.stuckAfter = 20
  s.planets = s.planets.slice(0, n)
  const at = (i: number) => i % n
  const name = (i: number) => s.planets[at(i)].name
  const home = (i: number) => [{ id: 'p-' + at(i), name: name(i), planet: 'p:p-' + at(i) }]
  const set = (bot: string, o: Record<string, unknown>) => Object.assign(s.bots.find((b: any) => b.name === bot), o)
  for (const b of s.bots) Object.assign(b, { state: 'idle', astronauts: [], projects: [], since: NOW - 3_000_000 })
  const out = (list: Worker[]) => ({ state: 'working', astronauts: list.map((w) => ({ ...worker({ ...w, at: at(w.at) }), project: name(w.at) })) })
  set('Medic', out([{ id: 'm1', at: 0, label: 'Build script' }, { id: 'm2', at: 7, label: 'Lecture index' }]))
  set('Counter', out([{ id: 'c1', at: 4, label: 'Tidy the notes' }, { id: 'c2', at: 4, stuck: true, label: 'Check links' }, { id: 'c3', at: 3, failed: true, label: 'Release build' }]))
  set('Builder', out([1, 2, 3, 4, 5, 6].map((i) => ({ id: 'b' + i, at: i < 6 ? 1 : 6 }))))
  set('Scout', { state: 'working' })
  set('Seller', out([{ id: 's1', at: 3, label: 'Checkout form' }]))
  set('Lead', { state: 'needs-you' })
  set('Desk', { state: 'needs-you' })
  set('Garden', { projects: home(0) })
  set('Counter', { projects: home(4) })
  set('Clerk', { state: 'paused' })
  s.decide.items = ['Lead', 'Desk', 'Seller'].map((q, i) => {
    const b = s.bots[BOT_NAMES.indexOf(q)]
    return { key: b.id + ':u:e', botId: b.id, bot: q, number: i + 1, title: 'An item of ' + q, since: NOW - (i + 1) * 3_600_000, sent: {}, note: null, questions: [{ prompt: 'Ship it or hold?', options: ['Ship', 'Hold'], rec: 0 }] }
  })
  return s
}
