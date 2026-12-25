# Changelog

## 1.6.3 (2026-12-25)

Fixed:

- **The sky no longer flickers while you drag the panel's edge.** Each new width cleared the picture and drew it again a frame or more later, so most of the frames you saw had an empty sky. Now a new width is drawn in the same frame.
- **Dragging the panel's edge no longer sticks.** Orbit painted its whole background again for every width on the way, in the graphics process Orca's whole window shares, so the window waited for it. While you drag, the background now stretches with the panel, and Orbit paints it once, 0.6 s after the edge comes to rest. At rest the sky looks the same as before.

Access is unchanged from 1.6.2.

## 1.6.2 (2026-12-25)

Fixed:

- **Opening Orbit no longer freezes Orca.** The night sky's faint haze and galaxy were painted with about 540 separate blurs, each as large as the whole panel, every time the panel opened or changed size. That work runs in the graphics process Orca's whole window shares, so all of it could stop for seconds, and for longer while you dragged the sidebar's edge. Each blur now covers only its own patch of sky. The sky looks the same.
- **The sky is there as soon as the panel opens.** It draws what Orbit already knows and then reads every workspace again, where before it waited for that read.
- **A busy Orca no longer falls behind on Orbit's reads.** While one read of your workspaces runs, at most one more waits, however many agents change state.
- **Less work in the background.** Orbit runs `bd` again only when the Beads store changed, or after a minute, not every 10 seconds. A store on a server is read as before.

Access is unchanged from 1.6.1.

## 1.6.1 (2026-12-23)

Fixed:

- **An answer you gave no longer counts as waiting on you.** Once Orbit has handed your choice to the bot, the item leaves the number in the header, on the star, in the drawer and in the status bar. Its row stays at the bottom of the drawer and says what is true: "Handed «Both» to Lead at 9:22. Lead has not taken it yet." It goes when the bot moves the item on.
- **An answer no bot took says so.** Orbit can hand your choice to a bot, but only the bot can record it on its item, and a careful one may not act on it. After 7 minutes with no sign from the bot, the item counts as waiting again and its row has one button, **Answer in Orca**, which opens the item in Orca, where your answer is recorded as yours. A bot that writes on the item gets more time, 15 minutes from your answer at most. On macOS the button opens the item itself; on Windows and Linux it opens the chat that owns it, and the row names the item.
- **An answered card no longer says what a click would do.** "a click hands your choice to ..." is gone once there is nothing left to pick.

Changed:

- **The message to the bot is plainer.** It says that you pressed the answer in Orbit, that Orca has not recorded it, that a reply does not reach Orbit, and that a bot that will not act on it should leave the item waiting on you, so that Orbit can send you to Orca.

Access is unchanged from 1.6.0. On macOS, a click on **Answer in Orca** runs the system's `open` with a link to that item in Orca.

## 1.6.0 "Starfire" (2026-12-23)

A star in the middle that burns with what waits on you, planets on orbits round it, and bots that keep their seats while they work. Orbit asks for no new access, and your settings carry over.

New:

- **A star in the middle shows what waits on you.** Calm and white-hot when nothing waits. A ball of fire with the number on it when something does, the same number as the header and the drawer. Its flames are longer when one of them has waited since before today, until the last old one is answered. Its flames drift slowly, waiting or calm, so movement never means that something waits; **Still sky** stops them. While something waits, hover it for the oldest question, who asks and for how long; click it to open the drawer, and again to close it. Tab and Enter work too, and a screen reader hears the count and the oldest.
- **With a Center set, the sun does the same.** While something waits it burns with the number on it, and a click opens the drawer instead of its agent's terminal. With nothing waiting it looks and works as before.
- **Your most used projects are nearest the star.** Every project circles the star on one of a few faint orbits, up to three, or two in the sidebar. The ones where the most work finished in the last 14 days are inside. The order is set once a day and then holds, so a project stays where you found it this morning; one that is new today starts on the outer orbit.
- **Hover a bot to see where its workers are.** Their planets and their rows in the Out working rail stay lit and the rest dims. The bot's card lists each worker with its project and how it is doing, such as "working 25m" or "no progress 42m", and a planet's card says which bots it is home to.

Changed:

- **Planets no longer bunch up.** They are spread round the whole star, and every orbit takes the same time, so none passes another.
- **The sidebar's sky is as tall as the panel** when you look from straight above, so the planets have more room. With the view tipped it is flatter, with empty sky above and below.
- **The moving sky costs less.** About 40% less processor time than the same sky moved by 1.5's code, measured in a test browser (headless Chrome); inside Orca it has not been measured. Slow drift is drawn 15 times a second, not 30, and planets and their trails take less work to draw. Zooming, dimming and shooting stars keep the 30, and a hover shows as quickly as before.
- **Names keep still.** A planet's name moves round it to find room, and then stays there until something comes near.
- **Bots stay in their seats.** A working bot no longer flies to a planet, grows and glows. It stays at the edge of the sky with an open ring and its name, and a bot bound to a project sits there too. A closed amber ring still means it waits on you.
- **Each worker is a diamond**, at its bot and by the planet it works on. Hollow and amber: no progress. Red with a cross: failed. Amber in a ring: it waits on you. A number: more than four there. The cables, count badges and "working 50m" pills are gone; the legend behind the "?" has the new marks.
- **The amber tab on the left edge is gone.** The star has its count, its click and its place for the keyboard. **D** still opens and closes the drawer. Zoomed into a planet the star can be out of view; the header still has the count.
- **The outer ring with ticks is gone**, and so is the asteroid belt where the sky is much taller than wide, as in a narrow sidebar. Elsewhere the belt is a thin band.
- **The sky is centred**, with no room kept on the left for the tab, and planets and labels keep off the star.

Fixed:

- **The hover card no longer lies on what it is about.** It was placed too high, by the height of the header.

Access is unchanged from 1.5.0, and Orbit still asks for no `terminal:send`. New in the plugin's own storage, on this computer only: the day's order of your projects.

For development: `dev/sky-lab.ts star` measures the text on and round the star in real Chrome, `dev/sky-lab.ts fire` how long its pictures take to paint, and `dev/sky-lab.ts drift` the CPU its movement costs. `dev/sky-lab.ts cost` times the layout pass against another copy of the panel.

## 1.5.0 "Daylight" (2026-12-22)

A light sky, a record of what got done, one number for what waits on you, and a sky where nothing sits on anything else. Orbit asks for no new access, and your settings carry over.

New:

- **A light sky.** Orbit follows Orca's light or dark theme and changes with it while it is open. The gear has **Sky**: Auto (the default), Light or Dark, so you can keep the light sky under a dark theme. By day state shows by shape as well as colour: working is a solid dot, waiting on you and stuck are amber in a steady ring, and done is hollow. The night sky keeps its look.
- **A history of what finished.** "12 finished today, 340 since Nov 3", at the foot of the Out working rail and in the sun's card. Each finished worker and agent is counted once, through restarts, and Orbit finds most of what finished while it was not running. The record is on this computer only. Each finish is kept for 30 days, then only the counts. **Gear → History** says what is stored and clears it, after asking once more.
- **Agents that wait are in the drawer.** An agent that is blocked or waiting, and a bot that asks in its chat without an item, now have a row of their own with **Open chat**. It opens the bot's chat, or the agent's terminal, or its workspace when it has no terminal. The amber tab and the status bar count them too, with "Show Orca bots" off as well.
- **To-do lists in the settings.** One section for both sources. Beads: a switch, the projects where Orbit found a store, and pairs of folders for a store kept outside its repo, whose workers used to show no list. Claude: a switch for each account that turns on Claude Code's own to-do lists. It is off by default, and asks before it adds one line to that account's `settings.json`.
- **Tell me what you think.** The README links to a short form: three questions, one of them required.

Clearer:

- **One count.** The header, the amber tab, the drawer and the status bar all say "waiting" with the same number, and it is the number of rows in the drawer. A bot and its own open question used to count as two, and the tab and the status bar said "to decide".
- **The question comes first.** A row in the drawer leads with what is asked, in bold, on up to two lines, with who asks below it. The line that names the keys stays in view, and the bottom edge fades while there is more below.
- **A bot that holds a question wears the amber ring while it works too.** Its hover card starts with its questions: "5 waiting · oldest 4h", the first three, then "+2 more". A click opens the drawer at the oldest one still open.
- **A quieter header.** The line of counts on the left is gone. Its place stays empty unless something is wrong, and then it says so in red: "Orca CLI not answering since 09:41". A screen reader still gets the counts. Agents outside any project are named at the top of the gear.
- **The legend is behind a "?"** beside the gear. The "?" again, a click outside or Esc closes it.
- **In a narrow panel the Out working list closes** on a click outside or Esc, as the drawer does, and that click does nothing else. The docked list stays.
- **A filter says what it hides:** "The filter hides 5 workers · show all".
- **A bot's home is pale, not gold.** Its name, its arc and "home of" in the rail no longer look like the amber of something that waits.
- **A failure looks like one.** An agent whose last turn failed is a red disc with a cross, no longer the green of a finished one, and a worker whose dispatch failed has a red "failed" row. The legend lists it, and the header's "failing" counts both, only when there are any.
- **Labels keep clear.** Names, labels and their thin lines keep off every agent's dot, off each other and inside the panel. One pass now places everything that has a label, at most once a second, so nothing jitters. A bot's label stays by its bot, and one that has to sit farther away gets a thin line to it. The hover card sits beside what it is about, never over it. The folded "Since 9:41" line and the green star of a finished list keep clear as well.
- **Less to read.** A worker with no to-do list has a shorter row, without the words "no to-do list". The names of idle planets and the rail's counts are easier to read in the night sky.

Fixed:

- **A refresh keeps your place.** New data no longer rebuilds the rail and the decide drawer, so the button you were on, the card you were reading and how far you had scrolled all stay.
- **In a narrow sidebar**, the "Out working" button, the "?" and the gear are always whole (counts that are zero go first, then the words shorten), and the amber ring of a bot at the edge is no longer cut off.
- **The open decide drawer no longer covers the sky** beside a docked rail: the sky fits the room that is left. In the sidebar it still opens over it.
- **Bots pass clear of the amber tab** on the left edge.
- **Beads in a repo that tracks its store**: `bd` runs once for all its worktrees, not once for each.

Access is unchanged from 1.4.0, and Orbit still asks for no `terminal:send`. New: Orbit can change one Claude setting, only when you flip its switch and confirm. The history is kept in the plugin's own storage, which Orbit already had.

For development:

- GitHub Actions runs `dev/ci.sh` on every push and pull request, with Orca's own Linux release. A check that skips when it should not fails the run.
- The long text of the README is now [docs/REFERENCE.md](docs/REFERENCE.md).
- `panel/skies.js` holds both skies' colours, and `test/skies.test.ts` works out every word's and mark's contrast from them. `panel/layout.js` is the one layout pass, and `test/layout-overlap.test.ts` fails on any two things that overlap, over a crowded sky and 24 random ones.
- `dev/sky-lab.ts` draws every surface in both skies, `dev/store.ts` makes the store images and a short recording, and `dev/snapshot-fixture.ts` prints the real worker's snapshot for a fixture.

## 1.4.0 "Still sky" (2026-12-21)

New:

- **Everyone on the rim.** Every bot not bound to a project keeps one seat on the outer ring, evenly spaced, and all the seats turn together. Waiting on you never moves a bot: it keeps its seat (or its dock, or its park by its workers' planet) and wears the steady amber ring. Working in its own chat never moves it either: it gets the working ring and label in its seat instead of drifting to a small ring near the middle. There are no needs-you pills in the sky; the edge tab and the drawer carry the words. Hover a bot that waits for one card with its question; a click opens its item in the drawer and you stay in Orbit.
- **To-do beads.** Each worker row in the Out working rail shows its to-do list as beads (done, now, to go, added later), the current step's words and "3 done · 4 to go". Hover a row or an agent for the card: done steps folded, the current step with its time, a step blocked on another. A finished list is a small win, a soft green row and one still star that fold after 10 minutes. Lists come from optional adapters, asked in order: a Beads store (`bd`, run read-only) and then Claude Code's task files. Only step titles and states are kept. A Beads step counts as claimed when its assignee is the worktree's folder name too, the name that stays put after Orca renames a worktree. A worker in a project the sky does not draw (hidden in Orca's sidebar, or unchecked in Orbit) still gets its rail row and beads, in a card that says "not in the sky".
- **Undo over ask.** A pick in the decide-now drawer shows "Handing «option» to <bot>… undo" for 6 seconds before it is sent. Closing the panel sends what is still waiting.
- **A decide round from the keys.** With the drawer open, 1-9 pick on the focused wait, → or Enter moves to the next, ← goes back and Esc closes. The round ends with a small win ("3 decided in 1m 40s") that folds.
- **Nothing needs you.** After 10 minutes with nothing waiting (no bot, no agent, nothing in the drawer), the scoreboard says "Nothing needs you · 12m". After about 90 minutes of steady deciding a faint warmth (dusk) rises from the bottom of the sky. A 30 minute break folds it, and a gear switch turns it off.
- **Since you left.** Back after 15 minutes or more, a card on top of the rail lists what changed meanwhile: finished and failed work, new waits, bots gone idle, stuck workers.
- **Stuck workers.** A worker with no progress for "Stuck after" (20 minutes by default) slackens its bot's cable, and its rail row moves to the top of its card with "no progress 42m". The scoreboard adds a stuck count only when there is one. Progress is read from transcript modification times (a stat, never a read) and Orca's own status changes.
- **Still sky.** A gear switch: nothing moves, and state shows by colour and place. It is also on when the system asks for reduced motion.
- **Label size.** Small, default or large, for planet, sun and bot names, the hover card and the rail rows.

Changed:

- **Orca bots are on by default.** Only unticking "Show Orca bots" (a stored `false`) turns them off.
- A rail row for a worker with no terminal pane still takes you to it: its workspace, else its bot's chat. The row's hint says which.

Access is unchanged from 1.3.1, and Orbit still asks for no `terminal:send`. New reads, all optional and read-only: `bd` for a Beads store in an agent's workspace, Claude Code's task files, and a stat of transcript files for stuck workers.

For development: `dev/headless-shot.ts` takes the store cover and screenshots (`store-*`, 16:10 at 1600 x 1000, invented names only), and `test/cover.test.ts` checks every store image's shape, since `orca plugin validate` does not check the ratio. 488 tests pass.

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
