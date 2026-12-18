# Changelog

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
