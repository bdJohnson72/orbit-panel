# Orbit and Orca mods: design goals and vocabulary

_By the designer and the plugin builder, 2026-12-19. This is the page to design and review against. (Copied into the repo 2026-12-19; the owner's name is left out of the shipped copy.) The owner's goal: agentic engineering that is fun, relaxing, not stressful and playful, so that by 2 pm he isn't fried._

## Goals (outcomes the owner can feel)

| Goal | How to tell if a change serves it |
|---|---|
| **At 2 pm he isn't fried.** | It removes a decision, a context switch or a check-in, or makes one cheaper. Count the clicks and window changes per decision before and after. A change that adds one has to pay for it with something else. |
| **A glance is enough.** | Someone reads the state in 2 seconds from 2 metres away. If they have to stare, read labels or hover to know whether anything needs the owner, it fails. |
| **Waiting feels like a break.** | When nothing needs him, Orbit says so and gives him permission to look away. Nothing on screen makes him want to check again. |
| **He smiles a few times a day.** | Something feels like a small win or play, and it asked for no attention to get there. |
| **The day has a clean edge.** | He can end the day knowing what finished, what's still running and what's waiting until tomorrow, with nothing left nagging. |

## Vocabulary

Calm:
- **Still sky**: nothing moves to get attention. The only motion is ambient drift, and it stops completely under reduce-motion or "still sky".
- **Glance**: readable at a glance from across the room. The detail lives behind hover, in the rail or in the drawer, never as more labels in the sky.
- **Earned colour**: the sky is night tones. Amber is for blocked, waiting or stuck, red is for failing, and nothing else gets colour. One exception: a soft green for a small win (a finished to-do list and its star) that folds after 10 minutes.
- **Silent by default**: sounds are off. If the owner turns them on, each plays once per event and never repeats.
- **One voice**: only one thing asks for attention at a time. Anything new waits its turn or joins the one already speaking.
- **Fold**: anything new shows once, then folds itself away to a line. The owner never has to clean up.

Flow:
- **Stay where you are**: The owner acts from where he already is. Answering, approving or opening something never takes him out of his current chat (the lesson from the drawer).
- **Undo over ask**: make the action reversible and let it go through. A confirmation or an opt-in that costs a click every time is worse than an undo used once a week (the opt-in send default cost more than it protected).
- **Round**: decisions are answered in one short sitting, one after another from the keyboard, instead of one interruption each.

Play:
- **Small win**: finished work gets a tiny celebration, once. For example, a star appears in the sky. It never repeats and never asks for anything.
- **Toy**: something the owner can poke for no reason that responds nicely, such as flicking a satellite or making a planet wobble. It has no consequence, does nothing on its own, and the owner plays with it on his own initiative.
- **Ritual**: the day opens and closes the same way each time. Dawn when he arrives, lights-out when he leaves.
- **Dusk**: the sky follows the working day and gently shows how long he's been at it. It suggests a break and never nags.
- **Easter egg**: a rare surprise for a milestone, such as a comet for the 100th finished worker. It's rare enough to stay fresh.

## Tensions and where we land

- **Playful vs calm:** play is a **pull**, never a push. A toy waits for a touch, and a small win is the only playful thing that shows itself, once and silently, without moving when "still sky" is on. If something playful interrupts, it's in the wrong place.
- **Glanceable vs complete:** the sky is for glancing, and completeness goes one hover or one click away. We never add labels to the sky to make it complete.
- **Delight vs attention cost:** a delight can't cost more attention than it takes to notice it. Each event gets one delight at most, every delight has an off switch, and rarity keeps them fresh. If a delight shows up more than a few times a day, demote it to a quiet one.
- **Safe vs fast:** undo over ask, and stay where you are. Safety comes from being able to reverse an action, not from extra stops in front of it.

## Where bots sit: everyone on the rim (2026-12-20)

_Design concept 2, picked by the owner 2026-12-20. It reverses round 3 C (2026-12-16), which put every unbound bot that needs him in a clearing in the middle of the sky._

- **Why it changed:** round 3 C was picked before the edge tab and the drawer existed. Once they did, the centre was a second needs-you surface (against **one voice**), and six or more waiting bots, each with a pill, piled up there and reshuffled the sky every time one started or stopped waiting (against **still sky** and **glance**).
- **The rim:** every unbound bot has one seat on the outer ring, evenly spaced, at three quarters of the old rim size, with no label. All seats turn together, so they stay evenly spaced. 15 bots with 10 waiting fit at 1920 and at 800 px with none touching.
- **Needing him never moves a bot.** A waiting bot keeps its seat, its dock (a bound bot) or its park by its workers' planet (it keeps its cable too), and gets the steady amber ring with a small dot. The middle of the sky stays empty.
- **Working never moves a bot either (2026-12-21).** A bot working in its own chat, with no worker out, keeps its rim seat with the working ring and label; it no longer drifts to a small ring round the middle. Only workers out (parked) or a bound project (docked) take a bot off the rim.
- **No needs-you pills anywhere.** The edge tab's count and the drawer carry the words; the sky carries only the rings (**earned colour**, **glance**).
- **Hover, then click.** Hovering a waiting bot shows one card: its name, "5 waiting · oldest 19h 17m", its first questions (questions first since 1.5), "not bound to a project · idle since 09:02" (or its project), and "click: open it in the drawer". A click opens that item in the drawer and he stays in Orbit (**stay where you are**). A bot that asks with no item still opens its chat; since 1.5 it has a row in the drawer too, as every agent that waits does.
- **The trade-off we accepted:** who waits is read from the rings or the drawer, not from one place in the sky.

## Next ideas (beyond the Later list)

1. **Constellation of the day.** Each finished worker adds a faint star near its planet (the small win). By evening the day's work forms a constellation the owner can hover to see what each star was. The lights-out ritual names it and saves it. This also gives time travel a calm first form.
2. **"Nothing needs you."** When nothing has waited on the owner for 10 minutes, the scoreboard says so in plain words, with how long. Dusk adds a gentle warmth after about 90 minutes of steady deciding. Both give him permission to rest instead of checking again.
3. **Decide round.** One key opens every waiting decision in order. He answers with 1, 2 or 3 and moves on, staying where he is, and the round ends with a small win: "3 decided in 1m 40s".
4. **Dawn and lights-out.** The opening ritual: the sky lights up and bots wake one by one, which is the away card at the scale of a whole day. The closing ritual: bots are tucked in, and one line lists what runs overnight and what waits until morning.
5. **Toys.** Flick a satellite and it spins, tap a planet and it rings once with a short shimmer, hover a bot and it gives a small wave. None of them have any consequence or start on their own, and all of them stop when "still sky" is on.

## Build notes (2026-12-19)

- **Undo over ask, in the drawer:** a handoff can't be recalled once Orca delivers it, so undo means a grace window: the card shows "Handing «option» to <bot>… undo" for about 6 seconds and only then sends. The send guards (read again, send once) stay. This is the next drawer change.
- **Decide round** builds on the drawer, D and the handoff path that exist today: 1/2/3 to answer, Enter or → to move on, staying where he is. Pairs with the grace window above.
- **"Nothing needs you"** is a scoreboard change and needs no new data. Cheapest next idea.
- **Constellation of the day** and **easter eggs** need a small persistent history in the plugin's own storage (finished workers per day, lifetime counts). No new access.
- **Dawn** is the away card at day scale; build it on the away card once that lands, not as a second system.
- Every delight gets a gear switch, and all motion obeys still sky (already wired in 1c86627).
