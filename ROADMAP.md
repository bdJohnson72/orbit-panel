# Orbit roadmap

Published at https://github.com/bdJohnson72/orbit-panel (MIT), latest release v1.3.1. Items below are ideas and open work, in rough order.

## Done

- **1.3.0 "Calm command center"** (2026-12-19): Orbit stays a calm sky and becomes the place where you act on what waits for you. A decide-now drawer on the left of the sky (closed it is a slim amber tab; D toggles it) lists the items your bots marked as waiting on you, oldest first as a full card with its options as buttons. A click on an option hands your choice to the bot (`orca orchestration send --type handoff`), after reading the item again so a changed question is never answered, and only once per question; answering never moves your focus, and each card's "Open chat ↗" is the only control that navigates (1.3.1; 1.3.0 opened the chat unless you ticked the bot in the gear panel). A quiet scoreboard in the header (working, waiting, failing; hover to list who, click to filter the sky; a red phrase only when a data source stops answering). A bot that needs you wears a steady amber ring with a dot instead of a red throbbing beacon. A status bar item ("Orbit · 2 to decide") and one batched desktop notification for new waits, the only new access (`notifications:show`). Ideas borrowed, with thanks, from [Regia](https://github.com/cryptosecco/orca-regia-plugin) by cryptosecco (MIT): reading an item again before sending, sending each choice once, and the shape of the message. No Regia code is copied.
- **1.2 "Bots belong somewhere"** (2026-12-18, shipped in 1.3.0): a bot bound to projects in Orca's bot settings docks on a short gold arc beside its first bound project, with a dotted gold lane to a second; a bound bot that needs you stays at its dock; the rim holds only unbound bots; a cable now always means work away from home.
- **1.1.0 "Big sky"** (2026-12-18): the Out-working rail names every worker a bot sent out (one card per project, one row per worker, a click focuses its terminal), docked on a panel 960 px or wider and behind the "Out working · N" button in the sidebar; workers are astronauts with one cable from their bot instead of dots and moons; the system fills a big monitor; the declutter work (parked bots keep apart and inside the panel, labels inside the panel, a quiet rim); and the hover card stays inside the sky. The needs-you tray stays out, so Orbit still needs no `terminal:send`.
- **No needs-you tray in v1** (2026-12-13): the tray read one reply-line format and one queue-file format, and it was the only reason Orbit asked for `terminal:send` at install. It moved to its own mod; Orbit no longer types into any terminal.

- **Optional center** (`center`): none (default), a project, or an agent title, with an optional `@project`. Tested in `test/center.test.ts`.
- **Control panel**: a gear in the header opens the settings view: project checkboxes, center, label under the sun, motion, bots, and a soft "Reload plugin".
- **View angle** (`tilt`, 2026-12-12): 0° (top-down, default) to 65°, a slider in the gear panel. 0° is held to the exact pre-setting drawing by a recorded reference (`test/panel-view.test.ts`).
- **Extra scenery** (`scenery`, 2026-12-12, on by default): galaxy, nebulae, twinkle, rare meteor, asteroid belt, orbit trails, sun corona, planet air and rings. Not done: cloud motion on gas planets, and decorative moons (left out on purpose: a small round body near a planet reads as an agent, and one dot = one agent).
- **No setup of one person in the shipped files**: a scan test (`test/no-personal-strings.test.ts`) fails when a file names a macOS home path, or a word from the author's own untracked list (`test/personal-words.local.txt`), and when a test fixture carries a dollar amount, a PR number or a home-relative path. Test fixtures are synthetic.

## Next

- **The rail click when a worker has no terminal pane.** Today such a row only says it has no terminal pane to focus; it should still take you to the worker (its workspace, or its bot's chat).
- **"Since you left."** Coming back to the panel, a short line of what finished, failed or started waiting while you were away.
- **Stuck-worker detection.** A worker that has been silent far longer than usual is flagged, so a hung worker does not look like a busy one.
- **Worker states capped at four** (working, needs you, done, failed), with colour only on blocked and failing; everything else stays grey.
- **Still sky.** Respect the system's reduce-motion setting everywhere, plus a "still sky" switch that stops all motion whatever the system says.
- **A host bots read call.** Re-check whether the plugin host now offers one that could replace the `orca` command line tool (see open item 3).
- **Label size** setting (open item 4).
- **Light-theme sky** (open item 5).
- **The tracker summary on hover cards** (not just the key and branch words), as an optional adapter.
- **Sound cues**: optional and off by default: one soft chime, once per wait, when something needs you, so a wall monitor running Orbit can be heard from across the room. No worker-finished tone.

## Platform

- **CI** on every push (open item 2).
- **One snapshot contract** shared with outside hosts, so a host other than this panel can draw the same sky.

## Open

1. **Screenshots.** Done: a cover and listing screenshots from a demo setup (1.0.1), retaken with the rail for 1.1.0.
2. **CI.** Run the test suite on every push. Planned under Platform.
3. **Orca bots as satellites and stations.** Done (setting `bots`, off by default); see the README. Bots have their own chats and orbit as their own bodies on a ring outside the planets: a station for a bot with several chats, a small satellite for a bot with one, with a hover card (name, what it is for, agent, chat count, last activity) and a click that opens its chat. A bot bound to a project in Orca's bot settings docks by that project (1.2); an unbound idle bot rests on the ring.
   - **How, since the plugin host cannot read bots** (checked 2026-12-12: `bots.list`, `bots.chats`, `bot.list` and `orchestration.bots` all came back `unknown_method` from `orca.host.call`): the worker runs the `orca` command line tool, which a trusted worker may do with no capability. Confirmed with a real call from the loaded worker.
   - **Working and waiting state: done (2026-12-13).** The CLI reports only `paused` and each chat's last activity time, so the state comes from Orca's own report on the folder workspace where the bot's chats run (`agents.list`, `workspace.list`): working, needs you (blocked, waiting, permission, or a question asked and still unread) or idle. See "When a bot needs you" in the README.
   - **Redrawn 2026-12-12** as a real station (wheel, spokes, hub, solar wings, docking arm, lit windows) and satellite (wings, dish, antenna, beacon), lit like the planets; judged in headless Chrome with a stubbed Orca API at 832 and 360 px. The CLI's real `bot chats open` output was never run, so its success shape is assumed to be `ok: true`.
   - **A bot's chat is never a planet** (2026-12-12): its chats run in a folder workspace of the bot's own folder (`.orca/bots/<bot>`), which Orbit now leaves out; a workspace with no project is not a planet either.
   - Revisit with a host bots read call and capability, which would replace the command line tool.
4. **Label size** setting (everything is 13 px or more today). Planned under Next.
5. **Light-theme sky.** The settings view follows Orca's light or dark theme; the sky is a fixed night sky. Planned under Next.

## Later (ideas, not commitments)

- Click a satellite to focus its terminal.
- **Time travel**: scrub back through the day.
- **Handoff comets**: when a choice or a worker is handed to a bot, a small comet crosses the sky to it.
- **Ambient sky audio**: an optional calm drone that goes with the scenery setting, off by default, played only after a click.
- **Orbit as a control room.** This collides with the no-`terminal:send` rule above and needs its own decision before any work.
