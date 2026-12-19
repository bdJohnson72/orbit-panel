// Invented bots, items and questions for the decide-now drawer (Orbit 1.3). The shapes are the ones `orca bot item list --json` and
// `orca bot item show <n> --json` print; every word is made up.
export const T0 = 1_800_000_000_000

export const atlasItem = (o: Record<string, unknown> = {}) => ({
  uid: 'u-atlas-7',
  number: 7,
  owner: { botId: 'bot-atlas', name: 'Atlas' },
  title: 'Garden guide pages',
  status: 'needs_you',
  chat: { id: 'chat-atlas', kind: 'chat', title: 'Guides' },
  question: {
    eventId: 'e40',
    text: 'Two choices on the guide pages.',
    gist: 'Two choices',
    ask: {
      questions: [
        { prompt: 'How should the steps be marked?', options: [{ label: 'Number 1 to n' }, { label: 'No numbers' }, { label: 'Phase numbers' }], recommended: 0 },
        { prompt: 'Copy the tabs to the other pages now?', options: [{ label: 'Copy now' }, { label: 'After the review' }], recommended: 1 }
      ]
    }
  },
  createdAt: T0 - 3 * 86_400_000,
  updatedAt: T0 - 2 * 86_400_000,
  lastActivityAt: T0 - 2 * 86_400_000,
  ...o
})

export const sageItem = (o: Record<string, unknown> = {}) => ({
  uid: 'u-sage-3',
  number: 3,
  owner: { botId: 'bot-sage', name: 'Sage' },
  title: 'Lantern settings page',
  status: 'needs_you',
  chat: { id: 'chat-sage', kind: 'chat', title: 'Lantern' },
  question: {
    eventId: 'e12',
    text: 'Ship behind a flag?',
    decisions: [{ question: 'Ship behind a flag, or straight to review?', replies: [{ label: 'Behind a flag', recommended: true }, { label: 'Straight to review' }] }]
  },
  createdAt: T0 - 20 * 60_000,
  updatedAt: T0 - 14 * 60_000,
  lastActivityAt: T0 - 14 * 60_000,
  ...o
})

export const plannedItem = () => ({ ...sageItem(), uid: 'u-sage-4', number: 4, status: 'in_progress', question: null })

export const listOut = (botId: string, name: string, items: unknown[]) => JSON.stringify({ id: 'x', ok: true, result: { botId, botName: name, items, counts: {} } })
export const showOut = (item: unknown) => JSON.stringify({ id: 'x', ok: true, result: { item, events: [] } })
