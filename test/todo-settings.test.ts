// The gear's To-do lists section (2026-12-22): Beads and Claude in one place. The panel asks orbit.todo.sources when the gear opens and
// draws what comes back; it never decides a state itself.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { loadPanel, type Panel } from './helpers/panel-vm.ts'

const fixture = () => JSON.parse(readFileSync(new URL('./fixtures/sky-snapshot.json', import.meta.url), 'utf8'))
const BEADS = { on: true, bd: true, found: [{ repo: 'Lantern', store: '~/work/lantern/.beads' }], pairs: [{ repo: '~/work/kite', beads: '~/stores/kite/.beads', note: '' }, { repo: '~/work/moth', beads: '~/stores/moth', note: 'No Beads store in ~/stores/moth.' }] }
const text = (e: any): string => [e.textContent, ...(e.children ?? []).map(text)].filter(Boolean).join('\n')
const gear = async (sources: any) => {
  const p = await loadPanel({ answer: (n: string) => (n === 'orbit.todo.sources' ? sources() : undefined) })
  await p.snap(fixture())
  p.run('toggleSettings(true)')
  await tick()
  return p
}
const tick = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)) }
const sent = (p: Panel) => JSON.parse(JSON.stringify(p.posted.filter(([n]) => n === 'orbit.config.set').map(([, d]) => d)))
const said = (p: Panel) => text(p.run('SET.todoBeads'))

test('Beads: the switch, the found stores, and each pair with what is wrong with it', async () => {
  const p = await gear(() => ({ beads: BEADS, claude: [] }))
  assert.equal(p.run('SET.beads.checked'), true)
  assert.match(said(p), /Lantern/)
  assert.match(said(p), /No Beads store in ~\/stores\/moth\./)
  assert.deepEqual(JSON.parse(JSON.stringify(p.run('SET.pairs.map((r) => [r.repo.value, r.beads.value])'))), [['~/work/kite', '~/stores/kite/.beads'], ['~/work/moth', '~/stores/moth'], ['', '']])
  p.run(`SET.beads.checked = false; SET.beads.fire('change', {})`)
  await tick()
  assert.deepEqual(sent(p), [{ beads: false }])
})

test('Beads: a pair is saved when both halves are there, changed in place, and removed', async () => {
  const p = await gear(() => ({ beads: BEADS, claude: [] }))
  const [kite, moth] = BEADS.pairs.map(({ repo, beads }) => ({ repo, beads }))
  p.run(`SET.pairs[2].repo.value = ' ~/work/new '; SET.pairs[2].repo.fire('change', {})`)
  await tick()
  assert.deepEqual(sent(p), [], 'half a pair is not sent')
  p.run(`SET.pairs[2].beads.value = '~/stores/new'; SET.pairs[2].beads.fire('change', {})`)
  await tick()
  assert.deepEqual(sent(p).at(-1), { beadsStores: [kite, moth, { repo: '~/work/new', beads: '~/stores/new' }] })
  p.run(`SET.pairs[1].beads.value = '~/stores/moth/.beads'; SET.pairs[1].beads.fire('change', {})`)
  await tick()
  assert.deepEqual(sent(p).at(-1).beadsStores[1], { repo: '~/work/moth', beads: '~/stores/moth/.beads' })
  await p.click(p.run('SET.pairs[0].remove'))
  assert.deepEqual(sent(p).at(-1).beadsStores.map((x: any) => x.repo).includes('~/work/kite'), false)
})

test('Beads: a snapshot does not wipe a pair being typed', async () => {
  const p = await gear(() => ({ beads: BEADS, claude: [] }))
  p.run(`SET.pairs[2].repo.value = '~/work/half'`)
  await p.snap(fixture())
  assert.equal(p.run('SET.pairs[2].repo.value'), '~/work/half')
})

test('Beads: with bd not installed one quiet line says so, and there is no switch or pair to fill in', async () => {
  const p = await gear(() => ({ beads: { on: true, bd: false, found: [], pairs: [] }, claude: [] }))
  assert.match(said(p), /Beads \(bd\) is not installed/)
  assert.equal(p.run('SET.beads'), null)
  assert.equal(p.run('SET.pairs.length'), 0)
})

const row = (name: string, state: string, on: boolean, note = '') => ({ id: '/x/' + name, name, file: `/x/${name}/settings.json`, state, on, note })
test('Claude: a switch per account in its real state; a value the person set, a copied one and a broken file cannot be flipped', async () => {
  const p = await gear(() => ({ beads: BEADS, claude: [row('a', 'off', false), row('b', 'on', true), row('c', 'set', true, 'You set this yourself (1).'), row('d', 'copied', true), row('e', 'bad', false, 'not valid JSON')] }))
  assert.deepEqual(JSON.parse(JSON.stringify(p.run('SET.claude.map((r) => [r.input.checked, r.input.disabled])'))), [[false, false], [true, false], [true, true], [true, true], [false, true]])
  assert.match(text(p.run('SET.todoClaude')), /You set this yourself[\s\S]*not valid JSON/)
})
test('Claude: a flip only asks; "Leave it" sends nothing more; "Change the file" sends the token and says what happened', async () => {
  let on = false
  const p = await loadPanel({ answer: (n: string, d: any) => n === 'orbit.todo.sources' ? { beads: BEADS, claude: [row('a', on ? 'on' : 'off', on)] } : n !== 'orbit.todo.claude' ? undefined : d.token ? ((on = d.on), { ok: true, message: 'On for a.' }) : { file: '/x/a/settings.json', token: 'T', lines: ['Adds one line', '"K": "1"'] } })
  await p.snap(fixture())
  p.run('toggleSettings(true)')
  await tick()
  const flips = () => JSON.parse(JSON.stringify(p.posted.filter(([n]) => n === 'orbit.todo.claude').map(([, d]) => d)))
  const flip = async () => { p.run(`SET.claude[0].input.checked = true; SET.claude[0].input.fire('change', {})`); await tick() }
  await flip()
  assert.deepEqual(flips(), [{ id: '/x/a', on: true }])
  assert.equal(p.run('SET.claude[0].input.checked'), false, 'it has not moved')
  assert.match(text(p.run('SET.claude[0].ask')), /Adds one line\n"K": "1"/)
  await p.click(p.run('SET.claude[0].no'))
  assert.equal(flips().length, 1)
  await flip()
  await p.click(p.run('SET.claude[0].yes'))
  assert.deepEqual(flips().at(-1), { id: '/x/a', on: true, token: 'T' })
  assert.equal(p.run('SET.claude[0].input.checked'), true)
  assert.match(text(p.run('SET.claude[0].ask')), /On for a\./)
})

test('orbit.css: no settings paragraph keeps the browser\'s own margins, so every note sits the same gap under its row (control: .set-msg without the rule)', () => {
  const css = readFileSync(new URL('../panel/orbit.css', import.meta.url), 'utf8')
  const js = readFileSync(new URL('../panel/orbit.js', import.meta.url), 'utf8')
  const used = [...new Set([...js.matchAll(/el\('p', '(set-[a-z]+)/g)].map((m) => m[1]))]
  assert.ok(used.includes('set-msg') && used.includes('set-hint'), used.join())
  const loose = (text: string) => used.filter((c) => !new RegExp(`^\\.${c} \\{[^}]*margin: 0;`, 'm').test(text))
  assert.deepEqual(loose(css), [])
  assert.deepEqual(loose(css.replace('.set-msg { margin: 0;', '.set-msg {')), ['set-msg'])
})
