# Orbit roadmap

Design against [docs/DESIGN.md](docs/DESIGN.md): the goals, the vocabulary (still sky, fold, stay where you are, undo over ask, round, small win), the tensions and the build notes.

Published at https://github.com/bdJohnson72/orbit-panel and in Orca's community catalog. What shipped in each release is in [CHANGELOG.md](CHANGELOG.md). Items below are open work and ideas, in rough order.

## Done

- **Optional center** (`center`): none (default), a project, or an agent title, with an optional `@project`. Tested in `test/center.test.ts`.
- **Control panel**: a gear in the header opens the settings view: project checkboxes, center, label under the sun, motion, label size, and a soft "Reload plugin".
- **View angle** (`tilt`, 2026-12-12): 0° (top-down, default) to 65°, a slider in the gear panel. 0° is held to the exact pre-setting drawing by a recorded reference (`test/panel-view.test.ts`).
- **Extra scenery** (`scenery`, 2026-12-12, on by default): galaxy, nebulae, twinkle, rare meteor, asteroid belt, orbit trails, sun corona, planet air and rings. Not done: cloud motion on gas planets, and decorative moons (left out on purpose: a small round body near a planet reads as an agent, and one dot = one agent).
- **No setup of one person in the shipped files**: a scan test (`test/no-personal-strings.test.ts`) fails when a file names a project folder or agent title of one setup or a macOS home path, or a word from the author's own list outside the repo (`~/.config/orbit-panel/personal-words.txt`; see DEVELOP.md), and when a test fixture carries a dollar amount, a PR number or a home-relative path. The publisher's own name is allowed only on the manifest's author line, the repository URLs and the README's Credits. Test fixtures are synthetic.
- **Public repository, licence, cover and screenshots** (since 1.0.1): MIT, `THIRD_PARTY_NOTICES`, a 16:10 store cover and screenshots taken with invented data (`dev/store.ts`), checked by `test/cover.test.ts` because `orca plugin validate` does not check the ratio.
- **Orca bots, on by default** (2026-12-19): stations and satellites read through the `orca` command line tool; only a stored `false` turns them off. Working and waiting state from Orca's own report on each bot's folder workspace.
- **Everyone on the rim** (2026-12-20, design concept 2): every bot keeps one evenly spaced seat; waiting on you never moves it. `test/rim.test.ts`.
- **Decide now** (1.3): the drawer, a click that never moves focus, undo over ask, and a decide round from the keys with its small win.
- **Label size** (2026-12-19): small, default and large, for names, the hover card and the rail rows.
- **Still sky** (2026-12-19): a gear switch; under it, or under the system's reduced motion, nothing moves and state shows by colour and place.
- **Stuck workers, the away card, to-do beads, and "Nothing needs you" with dusk** (2026-12-19 to 2026-12-21). See the [reference](docs/REFERENCE.md).
- **CI** (1.5): `dev/ci.sh` on every push and pull request. See DEVELOP.md.
- **A light sky** (1.5): Orbit follows Orca's theme, or the Sky setting. `panel/skies.js`.
- **One layout pass** (1.5): everything with a label is placed together and nothing overlaps. `panel/layout.js`.
- **The star in the middle** (after 1.5): what waits on you as one number on a ball of fire, with longer flames when one is from before today; the amber edge tab is gone. `panel/star.js`, `panel/fire.js`.
- **Calm bots** (after 1.5): nothing moves a bot from its seat. An open ring and a name mark one at work, each worker is a diamond at its bot and by its planet, and hovering a bot lights its own. `panel/bots.js`, `test/seats.test.ts`.
- **One count** (1.5): the header, the star (the edge tab in 1.5), the drawer and the status bar say the same number waiting, one per drawer row. `src/needs.ts`.
- **The history** (1.5): what finished, counted once and kept in the plugin's storage. `src/history.ts`.
- **The needs-you tray left Orbit** (2026-12-19), and `terminal:send` with it; it lives on as a separate local-only plugin.

## Open

1. **The snapshot contract.** The worker's snapshot is the one shape the panel, the headless shots and the test fixtures all read. Write it down as a versioned type with a test that fails when a field changes without the version.
2. **Across machines.** Bots on other computers (`unreachable`) are counted and not drawn, and the bot ring and subagent moons are tested on macOS only. Make the sky honest on Windows, Linux and a second Mac.

## Later (ideas, not commitments)

- A host bots read call and capability, which would replace the command line tool.
- Click a satellite to focus its terminal.
- A "quiet" mode that shows only agents that need a person.
- The tracker summary (not just the key and branch words) on the hover card, as an optional adapter.
- The next ideas in docs/DESIGN.md: constellation of the day, dawn and lights-out, toys.
