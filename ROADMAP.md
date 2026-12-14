# Orbit roadmap

Published at https://github.com/bdJohnson72/orbit-panel (MIT), latest release v1.0.2. Items below are ideas and open work, in rough order.

## Done

- **No needs-you tray in v1** (2026-12-13): the tray read one reply-line format and one queue-file format, and it was the only reason Orbit asked for `terminal:send` at install. It moved to its own mod; Orbit no longer types into any terminal.

- **Optional center** (`center`): none (default), a project, or an agent title, with an optional `@project`. Tested in `test/center.test.ts`.
- **Control panel**: a gear in the header opens the settings view: project checkboxes, center, label under the sun, motion, bots, and a soft "Reload plugin".
- **View angle** (`tilt`, 2026-12-12): 0° (top-down, default) to 65°, a slider in the gear panel. 0° is held to the exact pre-setting drawing by a recorded reference (`test/panel-view.test.ts`).
- **Extra scenery** (`scenery`, 2026-12-12, on by default): galaxy, nebulae, twinkle, rare meteor, asteroid belt, orbit trails, sun corona, planet air and rings. Not done: cloud motion on gas planets, and decorative moons (left out on purpose: a small round body near a planet reads as an agent, and one dot = one agent).
- **No setup of one person in the shipped files**: a scan test (`test/no-personal-strings.test.ts`) fails when a file names a macOS home path, or a word from the author's own untracked list (`test/personal-words.local.txt`), and when a test fixture carries a dollar amount, a PR number or a home-relative path. Test fixtures are synthetic.

## Open

1. **Screenshots.** Add a cover and listing screenshots taken from a demo setup.
2. **CI.** Run the test suite on every push.
3. **Orca bots as satellites and stations.** Done (setting `bots`, off by default); see the README. Bots have their own chats and no project, so they orbit as their own bodies on a ring outside the planets: a station for a bot with several chats, a small satellite for a bot with one, with a hover card (name, what it is for, agent, chat count, last activity) and a click that opens its chat.
   - **How, since the plugin host cannot read bots** (checked 2026-12-12: `bots.list`, `bots.chats`, `bot.list` and `orchestration.bots` all came back `unknown_method` from `orca.host.call`): the worker runs the `orca` command line tool, which a trusted worker may do with no capability. Confirmed with a real call from the loaded worker.
   - **Working and waiting state: done (2026-12-13).** The CLI reports only `paused` and each chat's last activity time, so the state comes from Orca's own report on the folder workspace where the bot's chats run (`agents.list`, `workspace.list`): working, needs you (blocked, waiting, permission, or a question asked and still unread) or idle. See "When a bot is red" in the README.
   - **Redrawn 2026-12-12** as a real station (wheel, spokes, hub, solar wings, docking arm, lit windows) and satellite (wings, dish, antenna, beacon), lit like the planets; judged in headless Chrome with a stubbed Orca API at 832 and 360 px. The CLI's real `bot chats open` output was never run, so its success shape is assumed to be `ok: true`.
   - **A bot's chat is never a planet** (2026-12-12): its chats run in a folder workspace of the bot's own folder (`.orca/bots/<bot>`), which Orbit now leaves out; a workspace with no project is not a planet either.
   - Revisit with a host bots read call and capability, which would replace the command line tool.
4. **Label size** setting (everything is 13 px or more today).
5. **Light-theme sky.** The settings view follows Orca's light or dark theme; the sky is a fixed night sky.

## Later (ideas, not commitments)

- Click a satellite to focus its terminal.
- A "quiet" mode that shows only agents that need a person.
- The tracker summary (not just the key and branch words) on the hover card, as an optional adapter.
