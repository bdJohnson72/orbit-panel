# Orbit

**See every agent you have running in Orca, and which one needs you, at a glance.**

![Orbit at night: planets are projects, the lights round them agents, amber rings mark three bots waiting for an answer, and a rail lists who is out working](assets/cover.jpg)

Orbit is a panel for Orca's right sidebar. Every project is a planet and every agent is a small light going round it. Anything that waits on you turns amber, one number says how many, and when nothing needs you it says so.

- **Answer without leaving.** Everything that waits on you is a row in one drawer. For a question from an Orca bot, pick an option, take it back within 6 seconds, stay where you are. For an agent that is blocked, open its chat from there.
- **See who is out working.** Each worker a bot started has a row with its to-do list and how far it is. One that has gone quiet moves to the top.
- **Day or night.** The sky follows Orca's light or dark theme, or holds the one you choose.
- **Know what got done.** "12 finished today, 340 since Nov 3", counted across restarts.

[More pictures](#pictures) · [Everything it shows and every setting](docs/REFERENCE.md) · [What changed](CHANGELOG.md)

## Install

In Orca, open **Settings → Plugins**, search for **Orbit** and choose **Install**. (No results? Add the community catalog once, with **Add marketplace**: `https://github.com/stablyai/orca-community-plugins.git`, ref `main`.) Or from a terminal:

```sh
orca plugin install https://github.com/bdJohnson72/orbit-panel
```

Orca lists the access below and prints the same command with `--approve <fingerprint>`; run that one to install. Then click the globe in the right sidebar. It needs Orca 1.4.259 or newer and nothing to set up: your projects are there when it opens. The gear holds the settings.

The sky works wherever Orca runs. The bots need Orca's `orca` command line tool; Orbit finds it by itself on macOS, and on Windows and Linux when it is on the PATH.

## What it asks access for

| Orca asks you to allow | because Orbit |
|---|---|
| `workspace:read` | lists your projects and workspaces |
| `agent:read` | lists the agents and hears when one changes state |
| `workspace:write` | brings an agent's terminal to the front when you click it (Orca has nothing narrower for that) |
| `notifications:show` | tells you once when a bot has something new for you to decide |
| `storage:own` | keeps its settings and history |

Orca also calls it **full access**, because Orbit has a worker that runs as a normal program on your computer. That worker runs `orca` to read your bots and hand them your choices, runs `bd` (read-only) when a project keeps its to-dos in [Beads](https://github.com/gastownhall/beads), and looks at Claude Code's own files for subagents, to-do lists and signs of life; it checks when a conversation file last changed and never reads what is in it. To see whether a bot ended on a question it reads that bot's last few messages through `orca`, keeps yes or no, and drops the words. It never types into a terminal.

It can change one file that is not its own, and only when you flip a switch in the settings and confirm: one line in a Claude account's `settings.json` that turns on Claude Code's own to-do lists. It keeps a copy of the file beside it, and the same switch takes the line out again. The details are in the [reference](docs/REFERENCE.md#access).

## What it stores, and where

Orbit has no server, no account and no tracking, and no code that talks to the network. What it keeps for itself is one file on your computer, `storage.json` in `<Orca user data>/plugins-data/<plugin key>/`:

- your settings
- the history: each finished worker or agent with its title, project, bot, time, and done or failed. After 30 days only the counts stay. **Gear → History** clears it
- the last result of each recent agent, the choices you already sent, and the waits you were already told about, so nothing is sent or announced twice
- which Claude `settings.json` files it added its line to, so the switch takes out only its own

## Tell me what you think

**[Tell me what you think](https://github.com/bdJohnson72/orbit-panel/issues/new?template=feedback.yml)**: three short questions, one of them required. You need a GitHub account, and the answer is public.

## Pictures

| | |
|---|---|
| ![The light sky, with the same planets, bots and rail on a pale blue day](assets/light.jpg) | ![The decide drawer open: Hold is picked for the oldest question, with an undo link, and two more bots wait below](assets/decide.jpg) |
| The light sky | Decide: pick, undo for 6 seconds, stay where you are |
| ![The sun's card and the foot of the rail both say 12 finished today, 340 since Nov 3](assets/history.jpg) | ![A worker's card: three steps done, the current step with its time, and the steps to go](assets/todo.jpg) |
| The history line, on the sun and under the rail | A worker's to-do list |

Every name in the pictures is made up.

## Develop

[DEVELOP.md](DEVELOP.md) has the checks (`dev/ci.sh`), the development requests and how a release is made; [docs/DESIGN.md](docs/DESIGN.md) has the design goals and [ROADMAP.md](ROADMAP.md) what is next.

## Credits

Orbit was inspired by [Infinitary](https://github.com/infinitary-labs/infinitary-apps), from Kun Chen, the creator of [firstmate](https://github.com/kunchenguid/firstmate). Orbit's colour palette and type choices come from Infinitary's design tokens; see [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES). The decide-now drawer's read-again and send-once rules follow [Regia](https://github.com/cryptosecco/orca-regia-plugin) by cryptosecco (MIT); no Regia code is copied.

## License

MIT, see [LICENSE](LICENSE).
