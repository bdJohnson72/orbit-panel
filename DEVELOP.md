# Orbit: development keys and screenshot requests

These are for working on Orbit itself. A person using Orbit never needs them, and the gear panel does not show them. Send them through the worker in a development plugin: `orca plugin dev request . orbit.config.set --data '{...}'`. Each key you send replaces that key; an empty value clears it.

## Config keys

| key | effect |
|---|---|
| `previewAgents` | pads the sun's first worktree and the first planet's first worktree with n fake working agents, to look at growth; screenshots only |
| `previewSubagents` | `{ "n": 2, "bot": "<bot name>" }` puts n fake working subagents and one finished one on the first agent drawn and on that bot (the first bot when the name is empty or unknown); a number alone is n on the first bot; 0 clears it. Screenshots only |
| `previewBots` | `{ "<bot name>": "working" \| "needs-you" }` shows those bots in that state, for a screenshot; never set otherwise. `{ "<bot name>": { "state": "working", "workers": 2, "project": "<project name>" } }` also gives that bot n fake working astronauts (1-4) on that project (empty or unknown: the first planet with agents); `state` may also be `idle` |

## Requests

| request | effect |
|---|---|
| `orbit.settings.set --data '{"open":true}'` | opens or closes the gear panel without a click |
| `orbit.clock.set --data '{"t":662}'` | holds the panel's clock at t seconds (planets lined up for a screenshot); `null` lets it run again |
| `orbit.pace.set --data '{"fast":true}'` | draws the sky as before 2026-12-22, 30 times a second all the time and each planet's surface a column a pixel (its trail stays one sprite), to measure what the change saves (below); `false`, or a reload, puts it back |
| `orbit.motion.set --data '{"motion":"reduced"}'` | the motion setting: `reduced` (the gear panel's Still sky on), `auto` (off: follow the system) or `full` (move even when the system asks for reduced motion; not in the gear panel) |

## What the moving sky costs

A drawing takes under 1 ms of the panel's own time (`orbit.perf`, in the plugin's log every 30 s with how often the sky was drawn), and several times that in Chromium and Orca's graphics process, which put the whole window together again for each one, whatever is in it. So the cost is the number of drawings, and the pace is what to keep low: `SLOW_FPS` while everything only drifts, `FPS` while something sets `S.quick`. Whatever new thing moves quicker than the drift (about 12 px a second at 1600 px) must set it in the drawing that moves it, and only then; `test/pace.test.ts` holds both sides. The star's loop has one step for each slow drawing (`LOOP.fps` in `panel/fire.js`): change the two together.

One cost does not follow the pace: a planet's surface is mapped again each time it has turned a third of a pixel (`remap`), about 30 times a second for a dozen planets, one copy for each column. `orbit.perf` does not show it, for the work is in the graphics process. So a column is two pixels wide.

Measured 2026-12-22 in headless Chrome, the whole panel before and after in turns: 0.59 and 0.66 of the old cost at 722 px, 0.64 and 0.62 at 1600 px, on the median of 20 pairs each. Tried and left out, for the gain did not show: a planet's glow and air as one sprite (0 to 4%), an opaque or desynchronized canvas, and ImageBitmap sprites.

To measure in Orca, add up the CPU time of the panel's process and of Orca's graphics process, with `orbit.pace.set` true and false in turns, both orders, and read the median of many pairs.

## Headless shots

`node --experimental-strip-types dev/headless-shot.ts [chrome path]` writes the real `panel/index.html` with a stub `orca` and invented data to `shots/` and saves PNGs with headless Chrome: the decide-now drawer closed and open at 1110 and 1920 px, a card after a send, a card in its undo window (`decide-undo-1110`), a round from the keys and its small win (`decide-round-1110`, `decide-win-1110`), an answer its bot has not taken yet and one no bot took (`decide-handed-*`, `decide-late-*`: 1110, `light-1110` and 520), and stuck workers (`stuck-1920`, `stuck-800`, and `stuck-hover-*` with the scoreboard's stuck list open) and the away card (`away-open-*`, `away-folded-*`, five kinds of change and long names; `away-large-1920` at the large Label size). A second argument, a name prefix (`stuck`, `away`, `decide-`), takes only those shots. `stuck-large-1920` is the stuck sky at the large Label size. To-do beads: `todo-rest-*`, `todo-hover-*` (a row's card), `todo-growing-*` (two steps added, dashed) and `todo-finished-*` (the small win and its star) at 1920 and 800, and `todo-large-1920` (prefix `todo-`). Everyone on the rim (concept 2): `rim-rest-*` and `rim-hover-*` (the oldest wait's card held) at 1920 and 800, 13 bots with six that need you (prefix `rim-`). The layout pass's real sky (13 projects, 15 bots with 10 that need you, as `test/layout-overlap.test.ts`): `layout-rest-*` and `layout-large-*` at 1920 and 800, `layout-hover-800` (a card held on Hub) and `layout-drawer-1920` (prefix `layout-`). Nothing needs you: `calm-quiet-*` (the calm line after 12 min), `calm-dusk-*` (dusk after 2h 9m of deciding, with the calm line) at 1920 and 800, and `calm-dusk-waiting-1920` (dusk while bots still wait) (prefix `calm-`). Headless Chrome sometimes captures before the canvas draws (an empty sky); the script tries again.

## Store images and the recording

`dev/store.ts` draws both from the real panel with an invented sky and a held clock. Every bot, project and task name in it is made up for the store; keep it that way.

```sh
node --experimental-strip-types dev/store.ts stills --out shots/store    # cover, light, decide, crew, todo: 1600 x 1000 PNG
for n in cover light decide crew todo; do sips -s format jpeg -s formatOptions 85 shots/store/$n.png --out assets/$n.jpg; done
node --experimental-strip-types dev/store.ts video --out <a folder outside this repo>    # orbit.mp4 (1920 x 1080) and orbit-4x5.mp4 (1080 x 1350, for phones), 15 s each, with a still each; needs ffmpeg; --only wide or tall makes one
```

The manifest's `cover` and `screenshots` name the images; `test/cover.test.ts` checks every one is 16:10, at least 800 x 500 for the cover (at most 1 MB) and 1280 x 800 for a screenshot (at most 1.5 MB), because `orca plugin validate` does not check the ratio. A picture with a card open holds the clock where the card cuts no planet and no name; choose that moment again when the sky's layout changes. Look at each image at full size before you ship it. The recording is for posts and never ships in the plugin.

## Both skies in one Chrome

`node --experimental-strip-types dev/sky-lab.ts <what>` runs the real panel in one headless Chrome (CDP) with invented data and a held clock, so two runs draw the same pixels; `--panel <dir>` points it at another copy (`git archive main panel | tar -x -C <dir>`) for a before and after.

- `shots [--out <dir>] [--only <prefix>]`: every surface in both skies at 1600, 800 and 440 px (about 100 PNGs). `--only dark-star` or `light-star` takes the star's: nothing waits (`star0`), 3 and 12 wait (`star3`, `star12`), one from yesterday (`starold`), and the same with a sun set (`starsun`; `starsun0` with nothing waiting). `--only dark-seat` or `light-seat` takes the bots at work: in their seats (`seat`), and one hovered (`seathover`).
- `shots --only dark-orbits` or `light-orbits` takes the planets' orbits: 12 projects (`orbits`), with a sun set (`orbitssun`), 1 and 5 projects (`orbits1`, `orbits5`) and 4 with no bots (`orbitsbare`). `--only` is the start of the whole name; one that matches nothing still says it is done.
- `cost --against <panel dir> [--runs n] [--widths 440,800]`: how long the layout pass takes over a lap with 12 projects, this panel and the other taking turns in one Chrome; exits 1 when the slowest 5% is over 16 ms and over the other's.
- `contrast`: every text node's ratio on what is behind it, over the drawn backdrop's own darkest and lightest pixels; exits 1 under 4.5. Rail rows that a hovered bot dims are printed as `dimmed:` and do not fail it. `test/skies.test.ts` checks the same from the colour tables alone, and covers the canvas's words and marks.
- `fire`: the star's painting (`panel/fire.js`) in a fresh page, each state and size at device pixel ratio 1 and 2: the first picture, the longest slice, the whole loop and the memory it holds; exits 1 over 16 ms or 10 MB.
- `drift [--seconds n] [--rounds n] [--w px] [--modes still,drift]`: the CPU Chrome uses with the star still, drifting and painted live, taking turns in one page, in points of one core. Other work on the machine moves single rounds by several points: read the median and the middle half.
- `loop [--out <dir>] [--only <prefix>]`: the drift's 120 steps as PNGs (`waiting`, `old`, `calm`, `calmday`), the rest of the sky held. A GIF: `ffmpeg -framerate 15 -i waiting/%03d.png -vf "split[a][b];[a]palettegen[p];[b][p]paletteuse" waiting.gif`.
- `star [--only <prefix>] [--scale 2]`: the canvas's text on and round the star (its number on the bare ball and on its outline, the sun's name, the planet names within 6 star radii) on the pixels under it, at eight clocks, each a second further round the star's loop; exits 1 under 4.5. `--scale 2` (for `shots` of the star's pages too) is a device pixel ratio of 2. `starsun0`, a sun at rest in its own bloom, is printed but never fails it: it was low before the star came.
- `header`: the header's controls from 360 to 800 px, with full counts, the calm line and the zoom's way back; exits 1 when one is cut or cannot be clicked.
- `perf [--seconds n]`: frame time in light against dark on the crowded sky, one page changing sky every few frames.

A new colour goes in `panel/skies.js` as a [dark, light] pair and into the test's table of where it lies.

## Decide now: a click never moves focus

An option click on a decide-now card goes to `orbit.decide.choose` and only ever hands the choice to the bot (read again, sent once), for every bot with no setting. It never opens a chat, focuses a terminal or switches a workspace. The card's "Open chat ↗" (`data-act="open"`, `orbit.bot.open`) and "Answer in Orca" on a late row (`data-act="answer"`, `orbit.bot.open` with the item's `key`) are the item controls that navigate. Both rules have a bad control: `test/decide-worker.test.ts` (a worker that also opens the chat on a choice) and `test/drawer.test.ts` (an option button that also opens the chat). `decideSend` is gone; `mergeConfig` drops an old stored value.

Undo over ask: a pick waits `DECIDE_GRACE_MS` (6000, `panel/orbit.js`) before `orbit.decide.choose`; undo in the window sends nothing, `pagehide` sends what is still waiting. `test/decide-undo.test.ts` runs the panel's timers on a held clock (`advance(ms)` in `test/helpers/panel-vm.ts`, where `clearTimeout` works), with two bad controls: a send that goes inside the window, and an undo that hides the line but leaves the send queued.

A round: `decideKey` in `panel/orbit.js` takes 1-9, → / Enter and ← only while the drawer is open (Enter on a focused button stays the button's). The small win folds after `DECIDE_WIN_MS` (8000). `test/decide-round.test.ts`; its bad control is a key (Enter) that also opens the focused bot's chat. Headless shots: `decide-undo-1110`, `decide-round-1110` and `decide-win-1110` (prefix `decide-`).

A handed answer: `handedOf` in `src/needs.ts` says whether it is late (`TAKE_MS` 7 min, `TAKE_MAX_MS` 15 min), `waitingOn` leaves it out until then, and `decide.items` keeps it with `handed: { at, late }`. `test/handed.test.ts`, `test/decide-worker.test.ts` and `test/handed-panel.test.ts`; the bad controls are a handed answer that still counts, and an answer nobody took that disappears without a word. Headless shots: `decide-handed-*`, `decide-late-*`.

## The history: `src/history.ts` and `src/finishes.ts`

`src/finishes.ts` decides who finished and which sightings are one finish (its header has the rules and the gaps); `src/history.ts` keeps the record (its header has the stored keys and the safety rules). The worker feeds both from every build and every bot poll. Neither throws at its caller.

- **To read it** (the constellation, the comet): `history.day('2026-12-22')` is that local day's finishes, oldest first, `{ id, at, outcome, title, project: { id, name }, bot: { id, name } }`, for the last `DETAIL_DAYS` (30) days; `history.counts()` is `[done, failed]` per day for `COUNT_DAYS`; `history.summary()` has the lifetime count, and `history.record()` returns the finishes that were new. The panel asks `orbit.history.get` (`{ "day": "2026-12-22" }` for the items); the snapshot carries only the summary, as `history`.
- **To clear it**: `orbit.history.clear` with `{ "confirm": true }`.
- **To change the stored shape**: raise `VERSION` and add the step from the old one to `STEPS`; a day's value has the same version, so step those in `readDay` too. A record with a higher version than the code is left alone.
- **Orca's limits** (read from the app's own code 2026-12-22, the CLI and typings do not say): 262,144 bytes of JSON a value, 5,242,880 bytes for the whole file as written (indented, so an array of objects costs far more than its JSON), 1024 keys; every `set` rewrites the file. `test/helpers/orca-store.ts` refuses what Orca refuses. A year of 100 finishes a day (an illustrative load) with the longest titles comes to about 485 KB, 14 KB for the biggest value (`test/history.test.ts` prints it).
- **What storage cannot protect**: Orca reads a `storage.json` that is not valid JSON as empty, so the next write of any key replaces all of it, settings too. Orbit guards against a damaged value, a refused write and a store that cannot be read, not against that.

## The live Orbit moves only when you deploy

Orca reloads a development plugin, panel and worker, on every file change in its folder (`orca plugin dev load --help`), and a reload loses the person's place: an open drawer, a card, a scroll. So the folder Orca loads is not the main checkout, which changes all day: every merge, and every `bd` call, even `bd list --readonly`, writes the beads store in `.beads/` there. Orbit's own worker runs that read for each agent in an Orbit worktree (`src/sources.ts` beadsAdapter), so a panel loaded from the main checkout reloaded itself about once a second (2026-12-21: `orca plugin list --json` gave `devChangeCount` 22433 and +145 in 30 idle seconds; a scratch copy reloaded and restarted its worker on each write to `.beads/`, and not on a write to `.orca/`).

The live Orbit is its own checkout beside the main one, `<main checkout>-live` (or `ORBIT_LIVE`), a git worktree of this repo on a detached HEAD. It has the tracked files of `.beads/` but no database, so `bd` there, as in any worktree, uses the main checkout's store and writes nothing in the live folder. It moves only by `dev/deploy-live.sh`:

```sh
dev/deploy-live.sh            # fast-forward live to main (or a ref you name), then one `orca plugin dev reload` of it
dev/deploy-live.sh --switch   # once: unload the main checkout, load live; exit 3 prints the fingerprint, then:
dev/deploy-live.sh --switch --approve <fingerprint>
```

It refuses a live checkout with local changes and a ref that is not a fast-forward. `orca plugin dev reload <dir>` adds a folder Orca does not load yet, so the script reloads only after `--switch` has written `.orca/live-loaded` in the live checkout (`.orca/` is ignored by git and by Orca's watch). Merging to main no longer touches what Orca runs; deploy when you want the person to see it.

A snapshot post never rebuilds the panel either: the rail and the decide drawer are patched (`panel/patch.js`), so a node that draws the same stays, with its focus, hover and scroll. `test/keep-place.test.ts` (bad controls: a patch that rebuilds, an `apply()` that drops a rail row's card) and, in real headless Chrome, `node --experimental-strip-types dev/snapshot-churn.ts` (opens the drawer, focuses a button, hovers a rail row, scrolls both, posts 20 snapshots; exits 1 when any of it was lost).

## Release: `git archive main` is the public build

A release is what `git archive main` unpacks, committed in the public repo: every tracked file but the ones `.gitattributes` marks `export-ignore`. Those are the beads store (`.beads/`) and the agent files (`CLAUDE.md`, `AGENTS.md`, `.claude/`), which carry names and addresses. **Never push this repo's own branches to the public one**: git history does not honour `export-ignore`. Everything else tracked here ships, so nothing else personal or optional-but-intrusive may be tracked.

```sh
dev/ci.sh                    # here, and again in the unpacked archive
git archive main | tar -x -C <the public checkout, emptied of its tracked files>
# then, in the public checkout, once that is committed:
orca plugin inspect .        # the access it asks for: no terminal:send
orca plugin release-entry .  # the releases entry for HEAD: run here it would hash the files that never ship
```

The catalog lists the newest `vX.Y.Z` tag of the public repo, so pushing the tag is what puts a release in the store. Push the commit first, let CI pass, then the tag.

`test/archive-leak.test.ts` fails if `git archive HEAD` would ship a beads or agent file (bad control: the same files with no `export-ignore`). In an unpacked archive it checks the folder itself.

`test/public-build.test.ts` holds the line: it fails if the manifest asks for `terminal:send`, or if `src/`, `panel/`, `dev/` or the manifest name terminal typing (`sendText`), the needs-you tray, its handlers (`orbit.answer`, `orbit.decisions`), its settings or its parser. Its bad control feeds it the tray's old lines and a manifest with `terminal:send` and checks they are caught. The one allowed mention is `GONE_KEYS` in `src/config.ts`, the list of old tray keys `mergeConfig` drops from a stored config.

The needs-you tray (an agent's 🔴 `[a | b]` reply lines and a queue file, answered by typing into that agent's terminal) left Orbit on 2026-12-19. It lives on as a separate, local-only plugin with its own manifest and its own `terminal:send`, outside this repo; loading it never changes Orbit.

## CI

`.github/workflows/ci.yml` runs `dev/ci.sh` on every branch push and pull request, on Ubuntu, with a read-only token, no secrets and actions pinned to commit SHAs. `dev/ci.sh` runs `orca plugin validate`, `tsc`, `orca plugin test` and `orca plugin check`, and needs `orca`, node 22.6 or newer and a global `typescript`.

- **A skip fails CI**, because a skipped test leaves the suite green. Two skips are allowed. The personal-words bad control skips when the machine has no list, and the script prints `SKIPPED: the personal-words check`; so run it on the machine that has the list before a release. The suite's tsc test skips on a fresh machine (`npx --no-install` looks only in npx's cache under HOME), and the script has run `tsc` itself by then.
- **Orca comes from its own GitHub release**: the `.deb`, checked against a sha256 in the workflow and unpacked, not installed. The smaller server tarball has the CLI but not the plugin test kit or typings. To move to a newer Orca, change `ORCA_VERSION` and `ORCA_SHA256` together; `gh api repos/stablyai/orca/releases/tags/v<version> --jq '.assets[] | select(.name | endswith("_amd64.deb")) | .digest'` prints the hash.
- **Not in CI**: the headless Chrome scripts (`dev/headless-shot.ts`, `dev/snapshot-churn.ts`), and anything that needs a running Orca app. CI also runs on Linux only.

### No private email address in the public repo

`.github/email-guard.py` fails when a commit author, committer or tagger is not a GitHub noreply address, or when an address outside its short allow list is in a file, a file name, or a commit or tag message. It reads the whole history and every tag, and prints where an address is, never the address. `.github/workflows/email-guard.yml` runs it on every push, pull request and tag, after `.github/email-guard-test.sh` has shown that it still refuses planted ones.

CI only sees a leak once it is public, so the same script is also a pre-push hook. Git does not clone hooks: **run this once in each fresh clone of the public repo**, and again when the script changes:

```sh
python3 .github/email-guard.py --install
git config user.email '<id>+<login>@users.noreply.github.com'   # yours is at github.com/settings/emails
```

A contributor's commit with their own address fails too; ask them to use their noreply one. In a private source repo whose old commits carry an address, the full check fails by design: it is meant for what goes public.

## Tests run the same in every checkout

A fresh clone or worktree runs `orca plugin validate . && orca plugin test . && orca plugin check .` exactly as the main checkout does, with nothing to copy in first:

- **Your personal words** (your names, project words, tools; one per line, case-insensitive) live outside the repo at `~/.config/orbit-panel/personal-words.txt` (`$XDG_CONFIG_HOME/orbit-panel/` when that is set), so every checkout on the machine scans with them. The old untracked `test/personal-words.local.txt` is read only when the machine file is missing. With neither, `test/no-personal-strings.test.ts` prints `no personal-words list (looked for ...)` and skips its list bad control, so a stranger's clone still passes on the generic rules.
- **The scan reads what a commit could ship**: `git ls-files --cached --others --exclude-standard`, so tracked files and untracked ones git does not ignore. A checkout's own scratch (`handoff.md`, `.claude.local/`, anything in `.gitignore` or `.git/info/exclude`) is never scanned; a new file you have not yet added is. Its bad control builds a temp repo where the old folder walk reads the ignored scratch and the new scan does not.
- **`.orca/`** is ignored by git, so tests that need it make it: `test/decide-worker.test.ts` creates `.orca/` for its mutated copies, and the tsc test in `test/worker.test.ts` runs `orca plugin types .` when `.orca/types/tsconfig.json` is missing (skipped, with the reason, when that cannot run).
