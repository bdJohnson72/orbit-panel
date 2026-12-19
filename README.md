# Orbit

![Orbit 1.3 on a big monitor: the decide-now drawer open on the left, the sky of project planets and bots, and the Out working rail naming every worker](assets/cover.jpg)

A calm night-sky view of your Orca agents, in Orca's right sidebar. Every project is a planet, every agent is a small light, and anything waiting on you pulses amber. It is drawn on one canvas (painterly planets lit from the middle, three drifting star layers, a smudged nebula, an aurora curtain under an agent that needs you, thin links between the agents of one project, a shooting star when an agent finishes), with optional extra scenery (a galaxy, nebula clouds, an asteroid belt, planet rings, a sun corona) and an optional view angle that tips the solar system toward you.

Out of the box nothing sits in the middle, and the only thing read from your disk is the subagents folder of each live Claude Code session (a listing, a stat of each file and one small meta file, never a transcript's text; see the Subagents line under "What you see"). The rest comes from Orca's plugin API (projects, workspaces, agent status). Everything specific to how you work is a setting.

The sky works on every platform Orca runs on. **The optional bot ring is tested on macOS only:** it looks for Orca's command line tool on the PATH and then in the macOS app's own folder, so on Windows or Linux it finds the `orca` tool only if it is on the PATH. Subagent moons look for sessions under `~/.claude/projects` and, for sessions Orca starts under a Claude profile, in the macOS app's own folder, so off macOS they cover the first only.

## Install

This is Orbit **1.3.1** ("Calm command center": the decide-now drawer, the scoreboard and the amber ring; it also ships 1.2's docked bots). What changed in each release is in [CHANGELOG.md](CHANGELOG.md).

```sh
orca plugin install <folder or git url of this repo>     # Orca lists the access it asks for and a fingerprint; re-run with --approve <fingerprint>
orca plugin open <plugin key>                           # or click the Orbit button in the right sidebar
```

Access it asks for, and why:

| capability | why |
|---|---|
| `workspace:read` | list your projects and workspaces |
| `agent:read` | list the agents in each workspace and hear when one changes state |
| `workspace:write` | focus an agent's terminal pane when you click its dot (Orca has no narrower capability for `terminal.focus`) |
| `notifications:show` | new in 1.3: one desktop notification when something new waits on you in the decide-now drawer (waits that come within a minute of each other are one notification, and none is repeated). Only with "Show Orca bots" on |
| `storage:own` | keep the settings, the last outcome of each agent, which decide-now choices were already sent and which waits you were already told about, in the plugin's own storage |

The optional bot ring runs the `orca` command line tool. A trusted worker may run commands, and Orca has no capability for that, so the list above is complete. The status bar item ("Orbit · 2 to decide") needs no capability; because Orbit now contributes one, Orca keeps its worker running while the plugin is enabled, so the 45 s bot poll (only with "Show Orca bots" on) also runs with no panel open.

## What you see

- **Planets** = every project visible in Orca's sidebar, busy or idle. The label is the project's name as the sidebar shows it. A busy planet grows with the agents orbiting it on a capped curve (radius 9 to 19 logical units), so one busy project never takes over the panel. An idle project is a small dim planet; its name shows when it does not land on another name (hover always shows it). A project keeps its ring and starting angle whether busy or idle. Projects you hide in Orca's sidebar are never drawn. Planets are projects only: a workspace with no project is not drawn (its agents still count: the header says "N agents outside any project" and a blocked one counts in "need you"), and an Orca bot's own chat folder (`.orca/bots/<bot>`, where a bot's chats run) is never a planet, with the bot ring on or off; the ring draws the bot.
- **Fills a big monitor** (1.1.0). A sidebar keeps the sky it always had: an ellipse no wider than tall, fitted to the short side. A panel 960 px or wider (or wider than tall) stretches the orbits to its own aspect instead, as seen at the view angle, so a tipped system still fills the height; bodies grow with it (planets about 1.4x on a 1920 px monitor). The fit is `panel/rail.js` `fit`, tested in `test/rail.test.ts`. The large soft glow stars are gone: at this size they read as moons.
- **One dot = one agent.** A project with one worktree: its agents orbit the planet directly. Two or more worktrees: each is a faint ring around the planet and its agents sit on its ring; the worktree name and branch show on hover. A worktree with no agent draws nothing. The header's "N agents" is the dots drawn, and "N projects" is every planet drawn, busy or idle. With nothing to draw, the panel says how to start.
- **Amber, slow breathing pulse** = an agent blocked or waiting on you; the count shows in the header. A bot that needs you wears a steady amber ring with a small dot (see "Orca bots").
- **The scoreboard** (Orbit 1.3), right-aligned in the header: how many are working, waiting on you and failing (an agent whose turn ended in failure), in grey with only the dots coloured. Hover a count to list who; click it to show only them in the sky (click it again, or Esc, for everyone; planets stay). A red phrase shows there only when a data source stops answering ("Orca CLI not answering since 09:41"). `panel/score.js`, tested in `test/score.test.ts`.
- **Soft green** = done; it fades over 10 minutes.
- **Subagents** = tiny moons on a dashed ring round the dot (or the sun, or a bot) whose session started them: a bright speck that goes round while it works, green when it finishes, gone 90 seconds later. The parent's card lists each one by its description ("Tax tables council: ux-expert") with working and its clock, or finished. A parent whose turn is over stays drawn while one of its subagents still works. Claude Code subagents (the Agent tool) are read from the session's own folder next to its transcript (`<sessionId>/subagents/agent-<id>.meta.json`: written when the subagent starts, with its description, and replaced with `"finished": true` when it ends; one that never finishes and whose transcript has been silent for 30 minutes is a dead session and is not drawn). The worker reads only that folder's listing, a stat of each file and the small meta file, never a subagent's transcript, every 10 seconds, for the sessions Orca lists that are working or were in the last 6 hours. Codex and other agents write no such folder and show no moons.
- **Hover** a dot, ring or planet for its card (task, state and clock, outcome, agent, worktree, branch, project, phase, ticket key). **Click a planet** to zoom into its system (Esc or "← all" to leave). **Click an agent dot or the sun** to focus its terminal pane; chat-mode agents have no pane, so the click pins the card instead.
- **Planet look and spin.** Each planet's look comes from a hash of its project id (`panel/look.js`, tested in `test/look.test.ts`): two hues from blue to lilac, one of four patterns (bands, craters, storm, polar caps) and a small band tilt. The same id gives the same look on every reload. Each planet turns on its own axis, one turn in 100 to 190 s.
- **View angle.** The gear panel's View angle tips the plane toward you (`panel/tilt.js`: a place y on the plane is drawn at y x cos(angle), with depth y x sin(angle); tested in `test/tilt.test.ts`). Which body is under the pointer is `panel/pick.js` (tested in `test/pick.test.ts`), and `test/panel-view.test.ts` runs the real panel under node to check that 0° draws exactly what it drew before the setting existed.
- **Extra scenery** (`panel/scenery.js`, tested in `test/scenery.test.ts`). The fixed parts are drawn once into sprites (the deep sky is baked into the backdrop), so a frame copies a few images and strokes a few arcs. Light comes from the middle, as on the planets. The green streak from a finishing agent is a different thing from the faint blue-white meteor of the scenery, which means nothing.
- **Phase and ticket.** The hover card shows a phase when an agent's terminal title reads `<Phase> · <KEY>` (for example `Testing · ABC-123`), and a ticket row when a tracker-style key (`ABC-123`) is in the title, branch, worktree or task. A key with one digit (`UTF-8`, `GPT-4`) counts only in the branch name. Orca passes the title through to `agents.list` unchanged. Both rows show only on a match.

## Settings

Click the gear in the panel header. A change applies at once and is saved in the plugin's config (`storage.json` under `<Orca user data>/plugins-data/<plugin key>/`, key `config`), which stays the source of truth.

| setting | in the gear panel | what it does |
|---|---|---|
| **Projects** (`hiddenProjects`) | one checkbox per sidebar project, "Show all" | An unchecked project is not drawn and its agents do not count in the header or the "need you" count. Default: all shown, and a project you add later is shown. A project that is the center, when unchecked, leaves the middle empty. |
| **Center** (`center`) | a list: Nothing in the middle, any project, or an agent title | `none` (default): nothing in the middle, every project is a planet. `project:<id, name or folder>`: that project is the sun; its agents orbit it and it has no planet. `<title>`: the project where an agent with that title runs is the sun, and that agent is its light (until one runs nothing is). `<title>@<project>`: the same, limited to that project. |
| **Label under the sun** (`centerLabel`) | a text box when a center is set | The words under the sun. Default: the project name, or `<project> · <title>` for an agent center (with " offline" when it does not run). |
| **Motion** | Follow the system / Reduced / Full | Reduced draws one still frame: no orbit, spin, drift, pulse or shooting star, and amber stays amber. Follow the system obeys `prefers-reduced-motion`. |
| **View angle** (`tilt`) | a slider under View, 0° (top-down) to 65° | How far the solar system is tipped away from a straight top-down view, like an orrery on a table seen from a chair. Default 0 (top-down, the picture as it always was). Orbits flatten into ellipses as the angle grows; planets, agents, the sun and the bots stay round and the same size; nearer bodies draw over farther ones and every planet name draws on top, upright. Hover and click follow the tipped places, and pick the body in front where two overlap. Saved when you let go of the slider; the sky follows while you drag. A value outside 0 to 65 is held to that range; anything that is not a number goes back to 0. |
| **Extra scenery** (`scenery`) | a checkbox under View | On by default. A distant galaxy and nebula clouds, a few twinkling stars, now and then a faint shooting star across the far sky, an asteroid belt between two planet orbits, a soft trail behind each busy planet, a corona and slow edge flares on the sun, a thin rim of air on each planet's lit side, and rings on some planets (which ones comes from the project id, so a planet keeps its ring). None of it is a project, an agent or a bot, and none of it answers a hover or a click. Off draws the plain sky. Reduced motion draws all of it as one still frame. |
| **Orca bots** (`bots`) | a checkbox | Off by default. See "Orca bots". |
| **Reload plugin** | a button | Reads the config again, clears what the worker remembers and redraws the sky and the panel. It does not restart the worker: the plugin API has no call for that. |

### Advanced

These settings have no box in the gear panel. They go through the worker: in a development plugin, `orca plugin dev request <dir> orbit.config.set --data '{"sunRoots":["/path/to/scratch-"]}'`. Each key you send replaces that key; an empty value clears it. `orbit.config.get` prints the config.

| setting | what it does |
|---|---|
| `sunRoots` | Scratch-run folders that belong to the sun, so a throwaway clone does not become a planet. A list of path prefixes, or `{ "prefix": "...", "label": "Lab" }` entries: a prefix ending in `-` or `/` matches any path that starts with it, any other prefix matches itself and what is inside. A project under a root orbits the sun as a moon named `<label> <name>` (a folder named `run-<id>` shows as `<label> run <id>`; the default label is `Experiment`). In the gear panel these projects sit in a collapsed "Scratch runs" group. Applies only when there is a sun. |

Example, a center that is the agent titled `Lead` in a project called `Hub`:

```sh
orca plugin dev request . orbit.config.set --data '{"center":"Lead@Hub","centerLabel":"Main desk"}'
```

Keys for development and screenshots are in [DEVELOP.md](DEVELOP.md).

## Orca bots (optional, off by default)

Turn on "Show Orca bots" in the gear panel (`bots`). Orca's own bots (the kind `orca bot list` prints) have chats and no project, so they do not fit a planet. They orbit on a ring of their own outside the planets:

- **A station** is a bot with two or more chats: a habitat wheel on spokes round a hub, a truss with two solar wings, a docking arm with a ship docked on it, and a few lit windows. It grows with its chats on a capped curve. **A satellite** is a bot with one chat: a small box with two solar wings, a dish, an antenna and a beacon. Both are lilac and steel, so they never read as an agent (cyan) or as needing you (amber), and both are lit from the middle like the planets, with a shadow side, turning to keep the same face to the middle as they go round (so a station's wings lie along its orbit and never stick out past the panel's edge).
- **Where a bot sits says what it is doing** (bot-forward layout). A bot bound to a project (Orbit 1.2) stays docked at that project whatever its state, and when it needs you its amber "needs you" pill shows there. An unbound bot that needs you comes into the middle of the sky, on a faint amber clearing (two or more there are kept apart by the same force field as the planets; with none, the middle is empty sky). A working bot with live workers parks beside the planet of the project where most of them are, at 1.35x its size, with its label on (an idle bot whose workers still run parks too). It parks on the planet's outer side unless that would put any of it (wings, or the halo while it works) past the panel's edge; then it swings round the planet to the free side. Two bots parked by neighbouring planets keep their drawings apart, and a parked bot keeps its wings off other planets when it can; with no clear spot round its planet it steps further out. A working bot with no worker (a turn in its chat) sits just round the clearing. Idle and paused bots rest on the outer ring at half size (hover shows their card). A bot's label always sits wholly inside the panel. With a center set, the clearing sits just outside the sun's own system. Under full motion a bot glides from one place to the next in about 2.4 s; under reduced motion it jumps. Planet names move out of the way of a bot's label.
- **Docked at home** (Orbit 1.2). A bot you bound to projects in Orca's bot settings leaves the rim and docks on a short gold arc beside its first bound project the sky draws; a second bound project gets a dotted gold lane. A bot working at home needs no cable, so a cable always means work away from home. A bot bound only to a project the sky does not draw (hidden or unchecked) stays on the rim, which holds only unbound bots. The binding is read from each bot's own `bot.json` in Orca's bots folder (`skillProjects`); only the bot id and that list are kept.
- **Workers: one cable in the sky, every name in the rail** (1.1.0). Each worker a bot started for one of its items is no longer drawn in the sky. A busy bot draws one lilac cable from its hull to the planet it parks by, with a badge on its busy ring that counts its live workers. The **Out working rail** names them: one card per project with workers out (a small planet, its name, which bots sent them and for how long), and one row per worker (an astronaut in the agent colours: cyan working, amber needs you, an agent in its worktree is blocked or waiting; green done, fading over 90 s), with the item's title and state. Click a row to focus that worker's terminal, as for an agent dot; a worker that runs as a chat has no terminal, so its row opens its workspace instead, where its chat tab is (both use `workspace:write`, which Orbit already asks for). On a panel 960 px or wider the rail is docked on the right (about 29%, 340 to 560 px) and the system fills the rest; in the sidebar it waits behind the "Out working · N" button in the header and opens over the sky. A worker is drawn once: its worktree's agents are not also dots on the planet, and it is not also a moon round the bot (its planet still grows with it). The header counts workers apart from agents ("9 agents … · 5 workers out"). The join is the bot's item link, `orca orchestration worker-list` (whose `workspace` names the worktree) and Orca's own workspace list; the worktree path stays in the worker. A worker the sky cannot place stays a moon round its bot and has no row.

  ![The Out working rail docked beside the sky on a big monitor](assets/overview.jpg)

- **Your agents keep clear of a cable.** On a planet a bot's cable runs to, your own agents (cyan dots) sit on the side away from the cable, fanned over at most 144 degrees with a slow sway, instead of going round the planet.
- **Motion.** Active: the wheel turns once a minute, the windows breathe, the beacon blinks, a soft halo breathes. Idle: still, lights on. Paused: grey and dim, no lights. Reduced motion: still, lights on, nothing blinks. The fixed parts are drawn once into sprites (`panel/bots.js`, tested in `test/bots-plan.test.ts`).
- **State.** `paused` is the bot's own flag from the CLI and wins over everything. Otherwise the state comes from Orca's own report on the folder workspace where the bot's chats run (`agents.list` and `workspace.list`): `working` while a turn runs, `needs you` (a steady amber ring with a dot, Orbit 1.3; it was a red throbbing beacon) when it is blocked, waiting, asks permission or asked a question (see "When a bot needs you"), else `idle`.
- **Hover** for its card: name, what it is for (the `specialty` field `orca bot list` reports, cut at 200 characters), which agent, chat count, last activity. **Click** to open its chat: its home chat, else its newest open chat (`orca bot chats open <chat> --bot <name> --focus`).
- **Its workers and subagents.** The Orca workers a bot started for one of its items (`orca orchestration worker-start --item <n>`) run in a worktree of their own; they are the cable and the rail's rows above (only one the sky cannot place is a lilac moon round the bot), read from `orca bot item list --bot <name> --json` (a `dispatch` link with no `settledAt` is working only while `orca orchestration worker-list --terminal-state active --json`, asked once per poll, lists it live; with no list, for 6 hours after it started). The Claude Code subagents of its chat sessions are cyan moons, as on any agent. An idle bot whose moons still work is labelled "<name> · 2 subagents working".
- **How it reads them.** The plugin API has no bots call, so the worker runs `orca bot list --json`, `orca bot chats --bot <name> --json` and `orca bot item list --bot <name> --json`, plus one `orca orchestration worker-list` (an argument list, no shell), every 45 seconds, caches the answer, and never makes a snapshot wait for it. It also reads the click chat with `orca agent read <chat> --limit 6 --json` to see whether the bot's last turn ended on a question. Of a bot's chats it keeps only the newest activity time, one chat id and that yes or no; what a bot was asked or said is dropped. Of its items it keeps only each worker link's title, start and end time; an item's text and a worker's report are dropped.
- **When a bot needs you** (amber; it was red before Orbit 1.3). Blocked, waiting or a permission prompt (Orca's own agent state) needs you until it is dealt with. A bot whose last turn ended asking you something in its chat (a final question, a line led by a red circle that holds a question mark, or a yellow line that says "waiting on you"; a red circle with no question, such as a failed check, does not count) needs you only while Orca marks its chats unread (`workspace.list` status `unread`): open the chat and it calms, the bot's next turn raises it again. If Orca gives no `unread` value, the question keeps needing you.
- **The CLI is optional.** With the setting off nothing runs. With it on and no `orca` on the PATH (or in the macOS app's own folder), a failing call, a timeout or output that is not the expected JSON, the ring stays empty, the reason shows under the checkbox and in `orca plugin logs`, and the panel does not error. Bots on other computers (`unreachable`) are counted and not drawn.

## Decide now (Orbit 1.3, with "Show Orca bots" on)

The items your bots marked as waiting on you (`needs_you` in `orca bot item list`), in a drawer on the left of the sky. Orbit stays a calm sky: the drawer is closed until you open it.

![The decide-now drawer open: one full card with its questions as buttons, two one-line rows below](assets/decide.jpg)

- **Closed**: a slim amber tab on the left edge of the sky, with the count and "to decide". No glow, no pulse. Click it or press **D** to open; D or Esc closes it. With nothing waiting there is no tab.
- **Open**: about 30% of the sky wide (never under 320 px; in the sidebar, all but a 40 px strip of sky), as tall as its content. The oldest wait is a full card; every other wait is a one-line row (the bot and its question, or "2 questions · title"). A row's button only opens that row into a full card: a choice is only ever made from a full card. A click outside the drawer closes it and does nothing else.
- **A card** shows the bot, the item's title and how long it has waited, each question with its options as buttons (★ = the recommended one), an "Open chat ↗" link by the bot's name, and a last line that says what a click does: "→ a click hands your choice to <bot>; you stay where you are".
- **Answering keeps you where you are** (1.3.1). A click on an option never opens a chat, focuses a terminal or switches a workspace, for every bot, with nothing to turn on: "Open chat ↗" on the card is the only control in the drawer that navigates (the same as a click on the bot in the sky). The per-bot opt-in from 1.3.0 (`decideSend`, "Decide now: send my choice to" in the gear panel) is gone; a stored value is ignored and dropped on the next settings change.
- **Sending**: a click reads the item again (`orca bot item show <n> --json`) and, only if it still waits on you with the same question and that option is still in the same place, hands it to the bot: `orca orchestration send --from orbit --to bot:<id> --item <n> --type handoff --subject "Orbit · choice · item <n>" --body-file -`. The body (the item, the question, the exact option label and the time, in UTC) goes on standard input, never on the command line. If the item changed or no longer waits on you, nothing is sent and the card says so. A sent choice is kept in Orbit's storage (`decide.sent`) until the item stops waiting or asks something else, so a second click, two panels or a restart never send it twice; that question's buttons go off and the card says "✓ Handed «option» to <bot> at 10:42". A failed send is not remembered and can be tried again. A handoff, not a status: a `--type status` to a bot is only recorded on the item and wakes no one, while a handoff lands in the chat that owns the item, wakes the bot and it takes the choice over. It is up to the bot to record the choice on its item and move it on.
- **Never a terminal.** The drawer never types into a terminal; Orbit asks for no `terminal:send`.
- **Status bar**: "Orbit · 2 to decide" while something waits, "Orbit" otherwise; the tooltip names them.
- **Desktop notification** for new waits: a new wait is held for a minute, every new wait in that minute joins it, and they go out as one notification. A wait is told once, ever (`decide.told` in storage); the first read after a start only notes what is already there.
- **Credit.** The read-again and send-once rules, and the message's shape, follow [Regia](https://github.com/cryptosecco/orca-regia-plugin) by cryptosecco (MIT). No Regia code is copied; `src/decide.ts` is Orbit's own.
- Code: `src/decide.ts` (pure: the waits, the read-again check, the message, the notification batching; `test/decide.test.ts`), `src/worker.ts` (`orbit.decide.choose`, the status bar and notifications; `test/decide-worker.test.ts`, against a fake CLI runner, so no test ever messages a real bot), `panel/decide.js` (`test/drawer.test.ts`).

## Motion

A force field keeps planets apart (`panel/field.js`, tested in `test/field.test.ts`): two planets stay at least rA + rB + 0.6 x the larger radius apart, a pair closer than that is pushed apart along the line between them, and it eases back as the crowd passes. The sun does not move. A planet's name tries under, above, right, then left of it to stay clear of other names and planets. Orbit periods: agents 100-135 s a lap, planets 225-280 s; nothing orbits faster than 100 s. Drawing is capped at 30 frames a second, and the panel logs its real frame time every 30 s (`orca plugin logs <plugin key>`). Screenshot and test requests (holding the clock, forcing motion) are in [DEVELOP.md](DEVELOP.md).

## Text and theme

Nothing in the panel is under 13 px (planet names 15, the center label 17, the hover card 15). The settings view uses Orca's own theme variables (`--orca-*`, light or dark); the sky, the header over it and the hover card are a fixed night sky by design.

## Develop

```sh
orca plugin types .               # typings into .orca/
orca plugin validate .
orca plugin test .                # node --experimental-strip-types --test test/*.test.ts
orca plugin dev load .            # needs --approve <fingerprint> the first time
orca plugin shot local.orbit-panel --panel orbit --width 360
```

See [DEVELOP.md](DEVELOP.md) for development keys and screenshot requests. Tests cover the pure parts (center and mapping, the settings merge, project filtering, planet look, force field, system planning, the bot mapping and ring planner, the rail and the sky fit), the CLI runner against a fake `orca` executable, a stub-driven run of the real worker (every handler the panel calls), and a scan that fails if a file names its author's own setup or a test fixture carries real text (a dollar amount, a PR number or a home-relative path).

## Credits

Orbit was inspired by [Infinitary](https://github.com/infinitary-labs/infinitary-apps), from Kun Chen, the creator of [firstmate](https://github.com/kunchenguid/firstmate). Orbit's colour palette and type choices come from Infinitary's design tokens; see [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES).

## License

MIT, see [LICENSE](LICENSE).
