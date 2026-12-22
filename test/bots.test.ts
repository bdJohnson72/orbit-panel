// CLI JSON -> bot bodies. Every test pairs the case with its control (the near-miss input that must come out the other way), so a
// mapping that ignored the field under test would fail one of the two.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { asksPerson, botBodies, liveOf, parseAsked, parseBotList, parseChats, parseDone, stateOf, STATION_MIN_CHATS, withLive } from '../src/bots.ts'
import type { ChatFacts, RawBot } from '../src/bots.ts'

const NOW = 1_800_000_000_000
const bot = (o: Record<string, unknown> = {}) => ({ id: 'b1', name: 'Alpha', agent: 'claude', paused: false, linked: [], specialty: 'Does a job.', chats: { count: 1, home: true }, ...o })
const listJson = (bots: unknown[], unreachable: unknown[] = []) => JSON.stringify({ id: 'x', ok: true, result: { bots, unreachable }, _meta: {} })
const chat = (o: Record<string, unknown> = {}) => ({ id: 'c1', title: 'Home', lastActivityAt: NOW - 1000, lastAsked: 'private question', lastSaid: 'private answer', home: false, self: false, closed: false, ...o })
const chatsJson = (chats: unknown[]) => JSON.stringify({ id: 'x', ok: true, result: { bot: 'Alpha', chats } })
const raw = (o: Partial<RawBot> = {}): RawBot => ({ id: 'b1', name: 'Alpha', agent: 'claude', paused: false, purpose: '', chats: 1, ...o })
const facts = (o: Record<string, ChatFacts>) => new Map(Object.entries(o))

test('one chat is a satellite, more is a station (control: the count next to the threshold goes the other way)', () => {
  const kind = (chats: number) => botBodies([raw({ chats })], new Map())[0].kind
  assert.equal(STATION_MIN_CHATS, 2)
  assert.equal(kind(0), 'satellite')
  assert.equal(kind(1), 'satellite')
  assert.equal(kind(2), 'station')
  assert.equal(kind(148), 'station')
})

test('the chat count comes from the list: a bad number is zero, not NaN', () => {
  const r = parseBotList(listJson([bot({ chats: { count: 148, home: true } }), bot({ id: 'b2', name: 'Beta', chats: { count: 'many' } }), bot({ id: 'b3', name: 'Gamma', chats: null })]))
  assert.ok(r.ok)
  assert.deepEqual(r.value.bots.map((b) => b.chats), [148, 0, 0])
})

const ag = (state: string, stateStartedAt = NOW - 1000) => ({ state, stateStartedAt })

test('liveOf: blocked or waiting is needs-you (control: the same agent working is working, done is idle)', () => {
  assert.deepEqual(liveOf([{ agents: [ag('blocked', 5)] }]), { state: 'needs-you', since: 5, why: 'blocked' })
  assert.deepEqual(liveOf([{ agents: [ag('waiting', 6)] }]), { state: 'needs-you', since: 6, why: 'waiting' })
  assert.deepEqual(liveOf([{ agents: [ag('working', 7)] }]), { state: 'working', since: 7 })
  assert.deepEqual(liveOf([{ agents: [ag('done', 8)] }]), { state: 'idle', since: null })
  assert.deepEqual(liveOf([]), { state: 'idle', since: null })
})

test('liveOf: needs-you beats working across chats; working is the earliest start (control: two working agents, no waiting one)', () => {
  assert.equal(liveOf([{ agents: [ag('working', 1), ag('waiting', 9)] }]).state, 'needs-you')
  assert.equal(liveOf([{ agents: [ag('working', 1)] }, { agents: [ag('blocked', 9)] }]).state, 'needs-you')
  assert.deepEqual(liveOf([{ agents: [ag('working', 30), ag('working', 10)] }]), { state: 'working', since: 10 })
})

test('liveOf: the workspace status permission is needs-you and working is working, with no agents listed (control: done/inactive is idle)', () => {
  assert.equal(liveOf([{ agents: [], status: { state: 'permission' } }]).state, 'needs-you')
  assert.equal(liveOf([{ agents: [ag('working')], status: { state: 'permission' } }]).state, 'needs-you')
  assert.equal(liveOf([{ agents: [], status: { state: 'working' } }]).state, 'working')
  assert.equal(liveOf([{ agents: [], status: { state: 'done' } }]).state, 'idle')
  assert.equal(liveOf([{ agents: [ag('done')], status: { state: 'inactive' } }]).state, 'idle')
})

test('a recent chat message alone is not working: the old two-minute window is gone (2026-12-13 root cause)', () => {
  const [b] = botBodies([raw()], facts({ b1: { lastActivityAt: NOW - 5000, chat: 'c1' } }))
  assert.equal(b.state, 'idle')
  assert.equal(b.lastActivityAt, NOW - 5000) // still shown on the card
})

test('paused wins over a live state (control: the same bot unpaused takes the live state)', () => {
  const live = { state: 'needs-you' as const, since: 3 }
  assert.equal(stateOf(true, live), 'paused')
  assert.equal(stateOf(false, live), 'needs-you')
  assert.equal(stateOf(false, undefined), 'idle')
  const [p] = botBodies([raw({ paused: true })], new Map(), new Map([['alpha', live]]))
  assert.deepEqual([p.state, p.since], ['paused', null])
})

test('the live map is keyed by the bot name, any case (control: another name does not match)', () => {
  const live = new Map([['alpha', { state: 'working' as const, since: 42 }]])
  assert.deepEqual(botBodies([raw({ name: 'Alpha' })], new Map(), live).map((b) => [b.state, b.since]), [['working', 42]])
  assert.deepEqual(botBodies([raw({ name: 'Beta' })], new Map(), live).map((b) => [b.state, b.since]), [['idle', null]])
})

test('withLive re-states cached bodies on each snapshot and keeps paused (control: a bot that stopped goes back to idle)', () => {
  const bodies = botBodies([raw({ id: 'a', name: 'Alpha' }), raw({ id: 'p', name: 'Pip', paused: true })], new Map())
  const on = withLive(bodies, new Map([['alpha', { state: 'working', since: 1 }], ['pip', { state: 'working', since: 1 }]]))
  assert.deepEqual(on.map((b) => b.state), ['working', 'paused'])
  assert.deepEqual(withLive(on, new Map()).map((b) => [b.state, b.since]), [['idle', null], ['paused', null]])
})

test('the body carries name, agent, purpose, chat count, last activity and the chat to open', () => {
  const r = parseBotList(listJson([bot({ id: 'b9', name: 'Gamma', agent: 'codex', specialty: '  Sorts the mail.  ', chats: { count: 3, home: true } })]))
  assert.ok(r.ok)
  const [b] = botBodies(r.value.bots, facts({ b9: { lastActivityAt: NOW - 60_000, chat: 'home-chat' } }), new Map([['gamma', { state: 'working' as const, since: NOW - 30_000 }]]))
  assert.deepEqual(b, { id: 'b9', name: 'Gamma', kind: 'station', agent: 'codex', purpose: 'Sorts the mail.', chats: 3, lastActivityAt: NOW - 60_000, state: 'working', asked: false, since: NOW - 30_000, chat: 'home-chat', workers: [], subs: [], projects: [] })
})

test('a bot whose chats could not be read is still drawn: idle, nothing to open', () => {
  const [b] = botBodies([raw({ chats: 5 })], new Map())
  assert.equal(b.state, 'idle')
  assert.equal(b.chat, null)
  assert.equal(b.lastActivityAt, null)
  assert.equal(b.kind, 'station')
})

test('bodies come out sorted by name, so a bot keeps its slot', () => {
  const out = botBodies([raw({ id: 'z', name: 'Zed' }), raw({ id: 'a', name: 'Alpha' }), raw({ id: 'm', name: 'Mid' })], new Map())
  assert.deepEqual(out.map((b) => b.name), ['Alpha', 'Mid', 'Zed'])
})

test('the click target is the home chat, even when another chat is newer (control: no home chat means the newest)', () => {
  const withHome = parseChats(chatsJson([chat({ id: 'new', lastActivityAt: NOW }), chat({ id: 'home', home: true, lastActivityAt: NOW - 9000 })]))
  assert.ok(withHome.ok)
  assert.equal(withHome.value.chat, 'home')
  assert.equal(withHome.value.lastActivityAt, NOW)
  const noHome = parseChats(chatsJson([chat({ id: 'old', lastActivityAt: NOW - 9000 }), chat({ id: 'new', lastActivityAt: NOW })]))
  assert.ok(noHome.ok)
  assert.equal(noHome.value.chat, 'new')
})

test('a closed chat is neither opened nor counted as activity (control: the same row open is both)', () => {
  const closed = parseChats(chatsJson([chat({ id: 'gone', closed: true, home: true, lastActivityAt: NOW })]))
  assert.ok(closed.ok)
  assert.deepEqual(closed.value, { lastActivityAt: null, chat: null })
  const open = parseChats(chatsJson([chat({ id: 'here', closed: false, home: true, lastActivityAt: NOW })]))
  assert.ok(open.ok)
  assert.deepEqual(open.value, { lastActivityAt: NOW, chat: 'here' })
})

test('no chats at all: no activity, no chat to open', () => {
  const r = parseChats(chatsJson([]))
  assert.ok(r.ok)
  assert.deepEqual(r.value, { lastActivityAt: null, chat: null })
})

test('what a bot was asked or said never leaves parseChats', () => {
  const r = parseChats(chatsJson([chat({ id: 'c', home: true, lastAsked: 'SECRET-ASK', lastSaid: 'SECRET-SAID', title: 'SECRET-TITLE' })]))
  assert.ok(r.ok)
  assert.deepEqual(Object.keys(r.value).sort(), ['chat', 'lastActivityAt'])
  assert.equal(JSON.stringify(r.value).includes('SECRET'), false)
  // control: the same text is in the input, so the check above can fail
  assert.equal(chatsJson([chat({ lastAsked: 'SECRET-ASK' })]).includes('SECRET'), true)
})

test('unreachable bots are counted, never drawn (control: reachable ones are drawn)', () => {
  const r = parseBotList(listJson([bot()], [{ name: 'Remote', reason: 'offline' }, 'x']))
  assert.ok(r.ok)
  assert.equal(r.value.unreachable, 2)
  assert.equal(r.value.bots.length, 1)
  assert.equal(botBodies(r.value.bots, new Map()).length, 1)
  const none = parseBotList(listJson([bot()]))
  assert.ok(none.ok)
  assert.equal(none.value.unreachable, 0)
})

test('a row with no id or no name is dropped, the rest stay', () => {
  const r = parseBotList(listJson([bot({ id: '' }), bot({ id: 'b2', name: '' }), null, 'junk', bot({ id: 'b3', name: 'Kept' })]))
  assert.ok(r.ok)
  assert.deepEqual(r.value.bots.map((b) => b.name), ['Kept'])
})

test('a long purpose is cut so a hover card stays small', () => {
  const r = parseBotList(listJson([bot({ specialty: 'x'.repeat(900) })]))
  assert.ok(r.ok)
  assert.equal(r.value.bots[0].purpose.length, 200)
})

test('bad output is an error value, never a throw: not JSON, wrong shape, ok:false, empty', () => {
  for (const text of ['', 'not json', '[]', 'null', '42', '{}', '{"ok":true}', '{"ok":true,"result":{}}', '{"ok":true,"result":{"bots":"x"}}']) {
    for (const parse of [parseBotList, parseChats]) {
      const r = parse(text)
      assert.equal(r.ok, false, `${parse.name}(${JSON.stringify(text)})`)
    }
  }
  const refused = parseBotList(JSON.stringify({ ok: false, error: { code: 'x', message: 'no runtime' } }))
  assert.deepEqual(refused, { ok: false, error: 'the CLI refused: no runtime' })
  // control: well-formed output of the same two shapes parses
  assert.equal(parseBotList(listJson([])).ok, true)
  assert.equal(parseChats(chatsJson([])).ok, true)
})

test('an open succeeds on `ok: true` whatever `result` holds (its real shape was never seen); anything else is a failure', () => {
  for (const text of ['{"ok":true}', '{"ok":true,"result":{}}', '{"ok":true,"result":"opened"}', '{"ok":true,"result":null}', '{"id":"x","ok":true,"result":{"opened":true},"_meta":{}}']) {
    assert.deepEqual(parseDone(text), { ok: true, value: true }, text)
  }
  for (const text of ['', 'nope', '[]', '{}', '{"ok":false,"error":{"message":"No such chat"}}', '{"ok":"true"}']) assert.equal(parseDone(text).ok, false, text)
  assert.deepEqual(parseDone('{"ok":false,"error":{"message":"No such chat"}}'), { ok: false, error: 'the CLI refused: No such chat' })
})

const RED = '\u{1F534}'
const readJson = (state: string, entries: unknown[]) => JSON.stringify({ id: 'x', ok: true, result: { state, entries } })
const msg = (role: string, text: string) => ({ kind: 'message', role, text })

test('asksPerson: a red line with a question (bulleted, numbered or bold), a waiting-on-you line, or a question at the end (control: green lines, a mid-text question, a red line with no question)', () => {
  assert.equal(asksPerson(`done.\n\n${RED} tidy-up \u203a close it? [close | leave]`), true)
  assert.equal(asksPerson(`- ${RED} Workbook \u203a did you finish? [yes | no]`), true)
  assert.equal(asksPerson(`1. **${RED} x \u203a y?**`), true)
  assert.equal(asksPerson('\u{1F7E1} tidy-up \u203a waiting on you \u203a close it? [close | leave]'), true)
  assert.equal(asksPerson('Which project should I use?'), true)
  assert.equal(asksPerson('Which one do you want?**'), true)
  assert.equal(asksPerson('\u{1F7E2} tidy-up \u203a close it? \u2192 close\n\u{1F7E1} sweep \u203a running'), false)
  // a red circle used for an error or a failed check, with no question, is not an ask (S8)
  assert.equal(asksPerson(`${RED} build \u203a 2 tests failed\nAll other checks passed.`), false)
  assert.equal(asksPerson(`- ${RED} deploy failed: timeout`), false)
  assert.equal(asksPerson('Should I? I did it anyway.\nAll done.'), false)
  assert.equal(asksPerson(''), false)
})

test('parseAsked: the newest message decides (control: a person message after the question clears it; a running turn is not waiting)', () => {
  const q = msg('assistant', `${RED} pick? [a | b]`)
  assert.deepEqual(parseAsked(readJson('done', [msg('user', 'go'), q, { kind: 'tool', name: 'Bash' }])), { ok: true, value: true })
  assert.deepEqual(parseAsked(readJson('done', [q, msg('user', 'a')])), { ok: true, value: false })
  assert.deepEqual(parseAsked(readJson('working', [q])), { ok: true, value: false })
  assert.deepEqual(parseAsked(readJson('done', [msg('assistant', 'All done.')])), { ok: true, value: false })
  assert.equal(parseAsked('garbage').ok, false)
})

test('an asked question makes an idle bot needs-you from its last message, but a running turn or paused wins (control: not asked is idle)', () => {
  const f = facts({ b1: { lastActivityAt: NOW - 9000, chat: 'c1', asked: true } })
  assert.deepEqual(botBodies([raw()], f).map((b) => [b.state, b.since]), [['needs-you', NOW - 9000]])
  assert.deepEqual(botBodies([raw()], f, new Map([['alpha', { state: 'working' as const, since: 5 }]])).map((b) => [b.state, b.since]), [['working', 5]])
  assert.equal(botBodies([raw({ paused: true })], f)[0].state, 'paused')
  assert.equal(botBodies([raw()], facts({ b1: { lastActivityAt: NOW - 9000, chat: 'c1', asked: false } }))[0].state, 'idle')
  // withLive keeps the question across snapshots, and drops it while a turn runs
  const [b] = botBodies([raw()], f)
  assert.equal(withLive([b], new Map())[0].state, 'needs-you')
  assert.equal(withLive([b], new Map([['alpha', { state: 'working', since: 1 }]]))[0].state, 'working')
})

// ---- Opening a bot's chat clears its chat-question red (2026-12-13). Orca's workspace.list status.unread (orca-host/index.d.ts:167) is the
// "person has seen it" signal: needs-you from a chat question = asked AND unread. Only an explicit unread === false counts as seen.
const row = (unread: boolean | undefined, state = 'inactive', agents: { state: string; stateStartedAt: number }[] = []) => ({ agents, status: unread === undefined ? { state } : { state, unread } })
test('liveOf: seen only when every folder workspace says unread === false (control: unread, unknown, a missing status, no rows, one unread of two)', () => {
  assert.equal(liveOf([row(false)]).seen, true)
  assert.equal(liveOf([row(false), row(false)]).seen, true)
  assert.equal(liveOf([row(true)]).seen, undefined)
  assert.equal(liveOf([row(undefined)]).seen, undefined) // the field is absent: unknown is not seen
  assert.equal(liveOf([{ agents: [] }]).seen, undefined) // no status row (Orca left it out)
  assert.equal(liveOf([{ agents: [], status: null }]).seen, undefined)
  assert.equal(liveOf([]).seen, undefined)
  assert.equal(liveOf([row(false), row(true)]).seen, undefined)
  assert.deepEqual(liveOf([row(false)]), { state: 'idle', since: null, seen: true })
})

test('asked + unread is red; asked + read is not; a new ask after the read is red again (control: not asked is calm either way)', () => {
  const f = facts({ b1: { lastActivityAt: NOW - 9000, chat: 'c1', asked: true } })
  const live = (unread: boolean) => new Map([['alpha', liveOf([row(unread)])]])
  assert.deepEqual(botBodies([raw()], f, live(true)).map((b) => [b.state, b.since]), [['needs-you', NOW - 9000]]) // asked, unread
  const [read] = botBodies([raw()], f, live(false))
  assert.deepEqual([read.state, read.since, read.asked], ['idle', null, true]) // asked, read: calm (the question is still the chat's last message)
  // the bot's next question ends a turn, Orca marks the workspace unread again, and the same cached body goes red with no new CLI read
  assert.equal(withLive([read], live(true))[0].state, 'needs-you')
  assert.equal(withLive([read], live(false))[0].state, 'idle')
  // control: a bot whose last message did not ask is calm whether or not it is unread
  const calm = facts({ b1: { lastActivityAt: NOW - 9000, chat: 'c1', asked: false } })
  assert.equal(botBodies([raw()], calm, live(true))[0].state, 'idle')
  assert.equal(botBodies([raw()], calm, live(false))[0].state, 'idle')
})

test('unknown is not read: asked with no workspace row, no status or no unread field stays red (control: only an explicit false clears it)', () => {
  const f = facts({ b1: { lastActivityAt: NOW - 9000, chat: 'c1', asked: true } })
  assert.equal(botBodies([raw()], f)[0].state, 'needs-you') // Orca lists no folder workspace for the bot
  assert.equal(botBodies([raw()], f, new Map([['alpha', liveOf([{ agents: [] }])]]))[0].state, 'needs-you') // a row with no status
  assert.equal(botBodies([raw()], f, new Map([['alpha', liveOf([row(undefined)])]]))[0].state, 'needs-you') // a status with no unread
  assert.equal(botBodies([raw()], f, new Map([['alpha', liveOf([row(false)])]]))[0].state, 'idle')
})

test('read does not silence Orca\'s own needs-you: blocked, waiting and permission stay red, and a running turn still shows working (control: the same read bot idle is calm)', () => {
  const f = facts({ b1: { lastActivityAt: NOW - 9000, chat: 'c1', asked: true } })
  const st = (r: ReturnType<typeof row>) => botBodies([raw()], f, new Map([['alpha', liveOf([r])]]))[0].state
  assert.equal(st(row(false, 'inactive', [ag('blocked', 5)])), 'needs-you')
  assert.equal(st(row(false, 'inactive', [ag('waiting', 6)])), 'needs-you')
  assert.equal(st(row(false, 'permission')), 'needs-you')
  assert.equal(st(row(false, 'working')), 'working')
  assert.equal(st(row(false, 'inactive', [ag('done', 7)])), 'idle')
  // the same with no chat question at all: blocked + read is still red
  const none = facts({ b1: { lastActivityAt: NOW - 9000, chat: 'c1', asked: false } })
  assert.equal(botBodies([raw()], none, new Map([['alpha', liveOf([row(false, 'inactive', [ag('blocked', 5)])])]]))[0].state, 'needs-you')
  // paused still wins over everything
  assert.equal(botBodies([raw({ paused: true })], f, new Map([['alpha', liveOf([row(true)])]]))[0].state, 'paused')
})

// ---- Chat endings, read exactly as the poll reads them. The fixtures are synthetic chats in the three shapes real bot chats end in: a
// lowercase report that ends on a red decision line, a long piece of work with a bulleted red question and a yellow line after it, and a
// reply to a person's question that ends on a red decision (then the person answers, then a turn runs).
// "-asked" is the chat while the question was open; "-answered" is the same chat after the person replied. Each pair is a control for
// the other: a parser that said no to all of them, or yes to all of them, would fail one half.
import { readFileSync } from 'node:fs'
const fixture = (n: string): string => readFileSync(new URL(`./fixtures/chats/${n}.json`, import.meta.url), 'utf8')
test('chat endings: a bot that ended on an open decision line is asked; once the person has answered, the same chat is not', () => {
  for (const bot of ['reporter', 'tutor', 'keeper']) {
    assert.deepEqual(parseAsked(fixture(`${bot}-asked`)), { ok: true, value: true }, `${bot} asked`)
    assert.deepEqual(parseAsked(fixture(`${bot}-answered`)), { ok: true, value: false }, `${bot} answered`)
  }
  assert.deepEqual(parseAsked(fixture('keeper-answered-running')), { ok: true, value: false }) // the answer started a turn: running is not waiting
})

test('chat endings: the closing report after an answer is not an ask (green and yellow lines, a sign-off, no red)', () => {
  // These two were read as needs-you while their question was open. The reply that follows must read no, whatever its list says.
  for (const bot of ['reporter', 'tutor']) {
    const entries = JSON.parse(fixture(`${bot}-answered`)).result.entries
    const last = entries[entries.length - 1].text as string
    assert.equal(asksPerson(last), false, bot)
    assert.match(last, /\u{1F7E2}/u, `${bot}: the fixture carries the list the rule reads`)
  }
})

// ---- astronautsOf: a bot's workers joined to where the sky draws their worktree
import { astronautsOf } from '../src/bots.ts'
import type { WsHome } from '../src/bots.ts'
const homesFx: WsHome[] = [
  { id: 'w-shop', path: '/dev/trees/shop/x', planet: 'p:shop', project: 'Shop', agents: [{ state: 'working', terminalId: 't-1' }] },
  { id: 'w-blocked', path: '/dev/trees/shop/y', planet: 'p:shop', project: 'Shop', agents: [{ state: 'working', terminalId: 't-2' }, { state: 'blocked', terminalId: 't-3' }] },
  { id: 'w-hidden', path: '/dev/trees/gone', planet: null, project: '', agents: [] }
]
const wk = (id: string, workspace: string | undefined, state: 'working' | 'finished' = 'working') => ({ id, label: 'item ' + id, state, since: 5, kind: 'worker' as const, ...(workspace ? { workspace } : {}) })
test('astronautsOf: joins by path or by id; blocked or waiting in the worktree is needs-you with that terminal; a finished worker is done', () => {
  const r = astronautsOf([wk('a', 'repo::/dev/trees/shop/x'), wk('b', 'w-blocked'), wk('c', 'repo::/dev/trees/shop/x', 'finished')], homesFx)
  assert.deepEqual(r.map((a) => [a.id, a.planet, a.state, a.terminalId, a.workspaceId]), [
    ['a', 'p:shop', 'working', 't-1', 'w-shop'],
    ['b', 'p:shop', 'needs-you', 't-3', 'w-blocked'],
    ['c', 'p:shop', 'done', 't-1', 'w-shop']
  ])
})
test('astronautsOf, controls: no workspace, an unknown one, an undrawn one, or a subagent is no astronaut', () => {
  const sub = { ...wk('s', 'repo::/dev/trees/shop/x'), kind: 'subagent' as const }
  assert.deepEqual(astronautsOf([wk('a', undefined), wk('b', 'repo::/dev/other'), wk('c', 'repo::/dev/trees/gone'), sub], homesFx), [])
})

// ---- stuck workers (the slack cable, 2026-12-19): an astronaut's progressAt is the newest sign it moved: its dispatch start, a status
// change of an agent in its worktree (agents.list stateStartedAt) or a write to that agent's session transcript (its mtime, activeAt)
test('astronautsOf: progressAt is the newest of the dispatch start, an agent status change and a transcript write in its worktree', () => {
  const homes: WsHome[] = [
    { id: 'w-1', path: '/dev/trees/a', planet: 'p:a', project: 'A', agents: [{ state: 'working', terminalId: 't', since: 1_000, activeAt: 9_000 }] },
    { id: 'w-2', path: '/dev/trees/b', planet: 'p:a', project: 'A', agents: [{ state: 'working', terminalId: 't', since: 4_000, activeAt: null }] },
    { id: 'w-3', path: '/dev/trees/c', planet: 'p:a', project: 'A', agents: [] }
  ]
  const w = (id: string, ws: string, since: number) => ({ id, label: id, state: 'working' as const, since, kind: 'worker' as const, workspace: ws })
  const r = astronautsOf([w('x', 'w-1', 500), w('y', 'w-2', 2_000), w('z', 'w-3', 7_000)], homes)
  assert.deepEqual(r.map((a) => [a.id, a.progressAt]), [['x', 9_000], ['y', 4_000], ['z', 7_000]])
})
