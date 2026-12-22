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
| `orbit.clock.set --data '{"t":662}'` | holds the panel's clock at t seconds (planets lined up for a screenshot); `null` lets it run again |
| `orbit.motion.set --data '{"motion":"reduced"}'` | the motion setting: `reduced` (the gear panel's Still sky on), `auto` (off: follow the system) or `full` (move even when the system asks for reduced motion; not in the gear panel) |

## Headless shots

`node --experimental-strip-types dev/headless-shot.ts [chrome path]` writes the real `panel/index.html` with a stub `orca` and invented data to `shots/` and saves PNGs with headless Chrome: the decide-now drawer closed and open at 1110 and 1920 px, a card after a send, a card in its undo window (`decide-undo-1110`), a round from the keys and its small win (`decide-round-1110`, `decide-win-1110`), and stuck workers (the slack cable: `stuck-1920`, `stuck-800`, and `stuck-hover-*` with the scoreboard's stuck list open) and the away card (`away-open-*`, `away-folded-*`, five kinds of change and long names; `away-large-1920` at the large Label size). A second argument, a name prefix (`stuck`, `away`, `decide-`), takes only those shots. `stuck-large-1920` is the stuck sky at the large Label size. To-do beads: `todo-rest-*`, `todo-hover-*` (a row's card), `todo-growing-*` (two steps added, dashed) and `todo-finished-*` (the small win and its star) at 1920 and 800, and `todo-large-1920` (prefix `todo-`). Everyone on the rim (concept 2): `rim-rest-*` and `rim-hover-*` (the oldest wait's card held) at 1920 and 800, 13 bots with six that need you (prefix `rim-`). Nothing needs you: `calm-quiet-*` (the calm line after 12 min), `calm-dusk-*` (dusk after 2h 9m of deciding, with the calm line) at 1920 and 800, and `calm-dusk-waiting-1920` (dusk while bots still wait) (prefix `calm-`). Headless Chrome sometimes captures before the canvas draws (an empty sky); the script tries again.

Store images: `node --experimental-strip-types dev/headless-shot.ts "<chrome>" store-` writes `shots/store-cover.png`, `store-decide`, `store-todo`, `store-rim` and `store-calm` at 1600 x 1000 (16:10) from `storeSnapshot`, whose every bot and project name is invented for the store (none close to a real bot). Turn each into the shipped JPEG with `sips -s format jpeg -s formatOptions 85 shots/store-<name>.png --out assets/<name>.jpg`. The manifest's `cover` and `screenshots` name them; `test/cover.test.ts` checks every one is 16:10, at least 800 x 500 for the cover (at most 1 MB) and 1280 x 800 for a screenshot (at most 1.5 MB), because `orca plugin validate` does not check the ratio. Look at each image before you ship it.

## Decide now: a click never moves focus

An option click on a decide-now card goes to `orbit.decide.choose` and only ever hands the choice to the bot (read again, sent once), for every bot with no setting. It never opens a chat, focuses a terminal or switches a workspace. The card's "Open chat ↗" (`data-act="open"`, `orbit.bot.open`) is the drawer's only control that navigates. Both rules have a bad control: `test/decide-worker.test.ts` (a worker that also opens the chat on a choice) and `test/drawer.test.ts` (an option button that also opens the chat). `decideSend` is gone; `mergeConfig` drops an old stored value.

Undo over ask: a pick waits `DECIDE_GRACE_MS` (6000, `panel/orbit.js`) before `orbit.decide.choose`; undo in the window sends nothing, `pagehide` sends what is still waiting. `test/decide-undo.test.ts` runs the panel's timers on a held clock (`advance(ms)` in `test/helpers/panel-vm.ts`, where `clearTimeout` works), with two bad controls: a send that goes inside the window, and an undo that hides the line but leaves the send queued.

A round: `decideKey` in `panel/orbit.js` takes 1-9, → / Enter and ← only while the drawer is open (Enter on a focused button stays the button's). The small win folds after `DECIDE_WIN_MS` (8000). `test/decide-round.test.ts`; its bad control is a key (Enter) that also opens the focused bot's chat. Headless shots: `decide-undo-1110`, `decide-round-1110` and `decide-win-1110` (prefix `decide-`).

## CI

`.github/workflows/ci.yml` runs `dev/ci.sh` on every branch push and pull request, on Ubuntu, with a read-only token, no secrets and actions pinned to commit SHAs. `dev/ci.sh` runs `orca plugin validate`, `tsc`, `orca plugin test` and `orca plugin check`, and needs `orca`, node 22.6 or newer and a global `typescript`.

- **A skip fails CI**, because a skipped test leaves the suite green. One skip is allowed: the suite's tsc test skips on a fresh machine (`npx --no-install` looks only in npx's cache under HOME), and the script has run `tsc` itself by then.
- **The personal-words check** needs `test/personal-words.local.txt`, which is untracked. Without it the generic rules still run and the script prints `SKIPPED: the personal-words check`; so run it on the machine that has the list before a release.
- **Orca comes from its own GitHub release**: the `.deb`, checked against a sha256 in the workflow and unpacked, not installed. The smaller server tarball has the CLI but not the plugin test kit or typings. To move to a newer Orca, change `ORCA_VERSION` and `ORCA_SHA256` together; `gh api repos/stablyai/orca/releases/tags/v<version> --jq '.assets[] | select(.name | endswith("_amd64.deb")) | .digest'` prints the hash.
- **Not in CI**: the headless Chrome script (`dev/headless-shot.ts`), and anything that needs a running Orca app. CI also runs on Linux only.

### No private email address in the public repo

`.github/email-guard.py` fails when a commit author, committer or tagger is not a GitHub noreply address, or when an address outside its short allow list is in a file, a file name, or a commit or tag message. It reads the whole history and every tag, and prints where an address is, never the address. `.github/workflows/email-guard.yml` runs it on every push, pull request and tag, after `.github/email-guard-test.sh` has shown that it still refuses planted ones.

CI only sees a leak once it is public, so the same script is also a pre-push hook. Git does not clone hooks: **run this once in each fresh clone of the public repo**, and again when the script changes:

```sh
python3 .github/email-guard.py --install
git config user.email '<id>+<login>@users.noreply.github.com'   # yours is at github.com/settings/emails
```

A contributor's commit with their own address fails too; ask them to use their noreply one. In a private source repo whose old commits carry an address, the full check fails by design: it is meant for what goes public.

## Release: the tracked tree is the public build

There is one Orbit repo and no strip step. Every file in git HEAD is what `orca plugin install` and `orca plugin release-entry .` hash and ship, so nothing personal or optional-but-intrusive may be tracked here. A release is: run the checks, commit, push, and print the catalog entry.

```sh
orca plugin validate . && orca plugin test . && orca plugin check .
orca plugin inspect .        # the access it asks for: no terminal:send
orca plugin release-entry .  # the releases entry for HEAD (uncommitted changes are left out, with a note)
```

`test/public-build.test.ts` holds the line: it fails if the manifest asks for `terminal:send`, or if `src/`, `panel/`, `dev/` or the manifest name terminal typing (`sendText`), the needs-you tray, its handlers (`orbit.answer`, `orbit.decisions`), its settings or its parser. Its bad control feeds it the tray's old lines and a manifest with `terminal:send` and checks they are caught. The one allowed mention is `GONE_KEYS` in `src/config.ts`, the list of old tray keys `mergeConfig` drops from a stored config.

The needs-you tray (an agent's 🔴 `[a | b]` reply lines and a queue file, answered by typing into that agent's terminal) left Orbit on 2026-12-19. It lives on as a separate, local-only plugin with its own manifest and its own `terminal:send`, outside this repo; loading it never changes Orbit. Before a release, put your own names and project words in `test/personal-words.local.txt` (untracked, one per line) so the personal-strings scan in `orca plugin test .` checks them too.
