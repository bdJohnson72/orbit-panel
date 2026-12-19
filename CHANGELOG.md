# Changelog

## 1.3.1 (2026-12-19)

- **Answering keeps you where you are.** A click on an option in the decide-now drawer now hands your choice to the bot for every bot, with nothing to turn on, and never opens a chat, focuses a terminal or switches a workspace. Each card has an "Open chat ↗" link by the bot's name, the drawer's only control that navigates. The choice is still read again first and sent once.
- The per-bot "Decide now: send my choice to" setting (`decideSend`) is gone; a stored value is ignored and dropped on the next settings change.
- Roadmap: "since you left", stuck-worker detection, four worker states and a still-sky switch join Next ahead of the light-theme sky; sound cues are now one once-per-wait chime, off by default.

Access is unchanged from 1.3.0. 333 tests pass.

## 1.3.0 "Calm command center" (2026-12-19)

This release also carries 1.2 "Bots belong somewhere", which was not published on its own.

New in 1.3:

- **Decide now.** With "Show Orca bots" on, the items your bots marked as waiting on you sit in a drawer on the left of the sky. Closed, it is a slim amber tab with the count (no glow, no pulse); click it or press D to open, D or Esc to close, and a click outside closes it without doing anything else. The oldest wait is a full card with each question's options as buttons (★ = recommended); every other wait is a one-line row whose button only opens it into a card.
- **Your choice goes to the bot, only if you say so.** By default a click opens the bot's chat. Tick a bot under "Decide now: send my choice to" in the gear panel and a click instead reads the item again and, only if the same question still waits with that option in the same place, hands your choice to the bot as an Orca handoff (`orca orchestration send --type handoff --item <n>`, body on standard input), which wakes the bot in the chat that owns the item. Each question is sent once, across clicks, panels and restarts; a failed send can be tried again.
- **A quiet scoreboard** in the header: working, waiting and failing counts in grey with only the dots coloured. Hover a count to list who; click it to show only them in the sky. A red phrase appears only when a data source stops answering.
- **A bot that needs you wears a steady amber ring with a small dot**, instead of a red throbbing beacon.
- **Status bar and notifications.** A status bar item says "Orbit · 2 to decide" while something waits. New waits are batched into one desktop notification a minute at most, and a wait is told once, ever.
- **Credit.** The read-again and send-once rules and the message's shape follow [Regia](https://github.com/cryptosecco/orca-regia-plugin) by cryptosecco (MIT). No Regia code is copied.

New in 1.2:

- **Docked at home.** A bot you bound to projects in Orca's bot settings leaves the rim and docks on a short gold arc beside its first bound project, with a dotted gold lane to a second. A bound bot that needs you stays at its dock with its amber pill. The rim holds only unbound bots, and a cable now always means work away from home. The binding is read from each bot's `bot.json` (`skillProjects`); only the bot id and that list are kept.

Access: one new capability, `notifications:show`, for the batched desktop notification. The status bar item needs none, but because Orbit now contributes one, Orca keeps its worker running while the plugin is enabled, so the bot poll (only with "Show Orca bots" on) also runs with no panel open. The needs-you tray stays out, so Orbit still types into no terminal and asks for no `terminal:send`; the drawer sends only through the `orca` command line tool, and only for bots you ticked.

For development: `dev/headless-shot.ts` takes headless PNGs of the real panel with a stub `orca` and invented data, for checks (DEVELOP.md). 328 tests pass.

## 1.1.0 "Big sky" (2026-12-18)

New:

- **The Out working rail.** Every Orca worker a bot sent out for one of its items is named in a rail: one card per project with workers out (which bots sent them, for how long) and one row per worker (an astronaut in the agent colours, the item's title and its state). Click a row to focus that worker's terminal; a worker that runs as a chat, with no terminal, opens its workspace instead. On a panel 960 px or wider the rail is docked on the right; in the sidebar it waits behind an "Out working · N" button in the header and opens over the sky.
- **Workers leave the sky.** A busy bot now draws one lilac cable to the planet its workers are on, with a badge counting them, instead of a dot per worker on the planet and a moon per worker round the bot. A worker is drawn once, in the rail. The header counts workers apart from agents. Your own agents on that planet keep to the side away from the cable.
- **Where a bot sits says what it is doing.** A bot that needs you moves into the middle of the sky; a working bot with workers out parks beside their planet at a larger size, label on; a bot working in its own chat sits near the middle; idle and paused bots rest small on the outer ring. Bots glide between places (they jump under reduced motion).
- **The system fills a big monitor.** A panel 960 px or wider (or wider than tall) stretches the orbits to its own shape, and bodies grow with it. The sidebar keeps the sky it had.

Fixed:

- Parked bots keep apart from each other and stay wholly inside the panel, wings and halo included; bot labels always sit inside the panel, and planet names move out of their way.
- The hover card stays inside the sky, beside the rail rather than over it, and a bot card's long worker lines end in an ellipsis inside the card instead of being cut off at its edge.
- The large soft glow stars are gone: on a big monitor they read as moons.

Unchanged: Orbit asks for the same access as 1.0.2 (`agent:read`, `workspace:read`, `workspace:write`, `storage:own`). The needs-you tray stays out, so Orbit still types into no terminal and needs no `terminal:send`. The bot ring and the rail stay off until you turn on the `bots` setting, and they are tested on macOS only (see the README).

For development: `orbit.hover.set` holds a hover card open for a screenshot, and `previewBots` can give a bot fake workers (DEVELOP.md). The no-personal-strings scan now lets the publisher's own name, repository URL and the README's Credits through, and only there. 273 tests pass.

## 1.0.2 (2026-12-14)

- Subagents orbit their parent as tiny moons on a dashed ring: a bright speck while working, green when finished, gone 90 seconds later. The parent's card lists each one by its description. Claude Code subagents are read from the session's own subagents folder (a listing, a stat of each file and the small meta file, never a transcript).

## 1.0.1 (2026-12-14)

- A store cover and three screenshots, taken from invented demo projects.

## 1.0.0 (2026-12-14)

- First release: a night-sky view of your Orca agents, a planet per project, a dot per agent, an optional sun in the middle, and anything waiting on you pulsing amber.
