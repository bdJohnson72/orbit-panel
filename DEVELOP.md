# Orbit: development keys and screenshot requests

These are for working on Orbit itself. A person using Orbit never needs them, and the gear panel does not show them. Send them through the worker in a development plugin: `orca plugin dev request . orbit.config.set --data '{...}'`. Each key you send replaces that key; an empty value clears it.

## Config keys

| key | effect |
|---|---|
| `previewAgents` | pads the sun's first worktree and the first planet's first worktree with n fake working agents, to look at growth; screenshots only |
| `previewSubagents` | `{ "n": 2, "bot": "<bot name>" }` puts n fake working subagents and one finished one on the first agent drawn and on that bot (the first bot when the name is empty or unknown); a number alone is n on the first bot; 0 clears it. Screenshots only |
| `previewBots` | `{ "<bot name>": "working" \| "needs-you" }` shows those bots in that state, for a screenshot; never set otherwise. `{ "<bot name>": { "state": "working", "workers": 2, "project": "<project name>" } }` also gives that bot n fake working astronauts (1-4) by that project's planet (empty or unknown: the first planet with agents), so it parks there; `state` may also be `idle` |

## Requests

| request | effect |
|---|---|
| `orbit.settings.set --data '{"open":true}'` | opens or closes the gear panel without a click |
| `orbit.hover.set --data '{"hold":{"name":"<body name>","x":"rail","y":300}}'` | holds the hover card open on a body (by `id` or `name`), as if the pointer were at x, y px in the sky (`x: "rail"` = just left of the rail; no x, y = the body's own spot), because a shot cannot hover an html panel; `{"hold":null}` lets go. Kept in Orbit's own storage until let go |
| `orbit.clock.set --data '{"t":662}'` | holds the panel's clock at t seconds (planets lined up for a screenshot); `null` lets it run again |
| `orbit.motion.set --data '{"motion":"reduced"}'` | motion override for testing: `full`, `reduced` or `auto` |

## Headless shots

`node --experimental-strip-types dev/headless-shot.ts [chrome path]` writes the real `panel/index.html` with a stub `orca` and invented data to `shots/` and saves PNGs with headless Chrome: the decide-now drawer closed and open at 1110 and 1920 px, and a card after a send. Headless Chrome sometimes captures before the canvas draws (an empty sky); the script tries again. These are for checks only; the store screenshots come from `orca plugin shot` on the real panel.

## Decide now: a click never moves focus

An option click on a decide-now card goes to `orbit.decide.choose` and only ever hands the choice to the bot (read again, sent once), for every bot with no setting. It never opens a chat, focuses a terminal or switches a workspace. The card's "Open chat ↗" (`data-act="open"`, `orbit.bot.open`) is the drawer's only control that navigates. Both rules have a bad control: `test/decide-worker.test.ts` (a worker that also opens the chat on a choice) and `test/drawer.test.ts` (an option button that also opens the chat). `decideSend` is gone; `mergeConfig` drops an old stored value.
