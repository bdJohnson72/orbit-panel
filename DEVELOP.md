# Orbit: development keys and screenshot requests

These are for working on Orbit itself. A person using Orbit never needs them, and the gear panel does not show them. Send them through the worker in a development plugin: `orca plugin dev request . orbit.config.set --data '{...}'`. Each key you send replaces that key; an empty value clears it.

## Config keys

| key | effect |
|---|---|
| `previewAgents` | pads the sun's first worktree and the first planet's first worktree with n fake working agents, to look at growth; screenshots only |
| `previewSubagents` | `{ "n": 2, "bot": "<bot name>" }` puts n fake working subagents and one finished one on the first agent drawn and on that bot (the first bot when the name is empty or unknown); a number alone is n on the first bot; 0 clears it. Screenshots only |
| `previewBots` | `{ "<bot name>": "working" \| "needs-you" }` shows those bots in that state, for a screenshot; never set otherwise |

## Requests

| request | effect |
|---|---|
| `orbit.settings.set --data '{"open":true}'` | opens or closes the gear panel without a click |
| `orbit.clock.set --data '{"t":662}'` | holds the panel's clock at t seconds (planets lined up for a screenshot); `null` lets it run again |
| `orbit.motion.set --data '{"motion":"reduced"}'` | motion override for testing: `full`, `reduced` or `auto` |
