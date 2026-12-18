# Orbit roadmap

Published at https://github.com/bdJohnson72/orbit-panel (MIT), latest release v1.1.0. Items below are ideas and open work, in rough order.

## Done

- **1.1.0 "Big sky"** (2026-12-18): the Out-working rail names every worker a bot sent out (one card per project, one row per worker, a click focuses its terminal), docked on a panel 960 px or wider and behind the "Out working · N" button in the sidebar; workers are astronauts with one cable from their bot instead of dots and moons; the system fills a big monitor; the declutter work (parked bots keep apart and inside the panel, labels inside the panel, a quiet rim); and the hover card stays inside the sky. The needs-you tray stays out, so Orbit still needs no `terminal:send`.
- **No needs-you tray in v1** (2026-12-13): the tray read one reply-line format and one queue-file format, and it was the only reason Orbit asked for `terminal:send` at install. It moved to its own mod; Orbit no longer types into any terminal.

- **Optional center** (`center`): none (default), a project, or an agent title, with an optional `@project`. Tested in `test/center.test.ts`.
- **Control panel**: a gear in the header opens the settings view: project checkboxes, center, label under the sun, motion, bots, and a soft "Reload plugin".
- **View angle** (`tilt`, 2026-12-12): 0° (top-down, default) to 65°, a slider in the gear panel. 0° is held to the exact pre-setting drawing by a recorded reference (`test/panel-view.test.ts`).
- **Extra scenery** (`scenery`, 2026-12-12, on by default): galaxy, nebulae, twinkle, rare meteor, asteroid belt, orbit trails, sun corona, planet air and rings. Not done: cloud motion on gas planets, and decorative moons (left out on purpose: a small round body near a planet reads as an agent, and one dot = one agent).
- **No setup of one person in the shipped files**: a scan test (`test/no-personal-strings.test.ts`) fails when a file names a macOS home path, or a word from the author's own untracked list (`test/personal-words.local.txt`), and when a test fixture carries a dollar amount, a PR number or a home-relative path. Test fixtures are synthetic.

## Next: 1.2 "Bots belong somewhere"

- **A bot bound to a project sits by that planet.** Orca's bot settings can bind a bot to a project; read that binding and park the bot by its planet instead of on the outer ring.
- **The rail click when a worker has no terminal pane.** Today such a row only says it has no terminal pane to focus; it should still take you to the worker (its workspace, or its bot's chat).
- **Worker states richer than "working".** A worker row says working, needs you or done; show more of what the worker is doing.
- **A host bots read call.** Re-check whether the plugin host now offers one that could replace the `orca` command line tool (see open item 3).

## Then: 1.3 "Glanceable from across the room"

- **Quiet mode**: show only what needs a person.
- **Label size** setting (open item 4).
- **Light-theme sky** (open item 5).
- **The tracker summary on hover cards** (not just the key and branch words), as an optional adapter.
- **Sound cues**: an optional, off by default, soft chime when a bot needs you and a low tone when a worker finishes, so a wall monitor running Orbit can be heard from across the room.

## Platform

- **CI** on every push (open item 2).
- **One snapshot contract** shared with outside hosts, so a host other than this panel can draw the same sky.

## Open

1. **Screenshots.** Done: a cover and listing screenshots from a demo setup (1.0.1), retaken with the rail for 1.1.0.
2. **CI.** Run the test suite on every push. Planned under Platform.
3. **Orca bots as satellites and stations.** Done (setting `bots`, off by default); see the README. Bots have their own chats and orbit as their own bodies on a ring outside the planets: a station for a bot with several chats, a small satellite for a bot with one, with a hover card (name, what it is for, agent, chat count, last activity) and a click that opens its chat. A bot can now be bound to a project in Orca's bot settings; Orbit does not read that binding yet (planned for 1.2), so an idle bot still rests on the ring.
   - **How, since the plugin host cannot read bots** (checked 2026-12-12: `bots.list`, `bots.chats`, `bot.list` and `orchestration.bots` all came back `unknown_method` from `orca.host.call`): the worker runs the `orca` command line tool, which a trusted worker may do with no capability. Confirmed with a real call from the loaded worker.
   - **Working and waiting state: done (2026-12-13).** The CLI reports only `paused` and each chat's last activity time, so the state comes from Orca's own report on the folder workspace where the bot's chats run (`agents.list`, `workspace.list`): working, needs you (blocked, waiting, permission, or a question asked and still unread) or idle. See "When a bot is red" in the README.
   - **Redrawn 2026-12-12** as a real station (wheel, spokes, hub, solar wings, docking arm, lit windows) and satellite (wings, dish, antenna, beacon), lit like the planets; judged in headless Chrome with a stubbed Orca API at 832 and 360 px. The CLI's real `bot chats open` output was never run, so its success shape is assumed to be `ok: true`.
   - **A bot's chat is never a planet** (2026-12-12): its chats run in a folder workspace of the bot's own folder (`.orca/bots/<bot>`), which Orbit now leaves out; a workspace with no project is not a planet either.
   - Revisit with a host bots read call and capability, which would replace the command line tool.
4. **Label size** setting (everything is 13 px or more today). Planned for 1.3.
5. **Light-theme sky.** The settings view follows Orca's light or dark theme; the sky is a fixed night sky. Planned for 1.3.

## Later (ideas, not commitments)

- Click a satellite to focus its terminal.
- **Time travel**: scrub back through the day.
- **Ambient sky audio**: an optional calm drone that goes with the scenery setting, off by default, played only after a click.
- **Orbit as a control room.** This collides with the no-`terminal:send` rule above and needs its own decision before any work.
