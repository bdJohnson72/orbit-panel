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
- **The rim:** every bot has one seat on the outer ring, evenly spaced, at one size, bound to a project or not. At rest it has no name in the sky. All seats turn together, so they stay evenly spaced. 15 bots with 10 waiting fit at 1920 and at 800 px with none touching.
- **Needing him never moves a bot.** A waiting bot keeps its seat and gets the steady amber ring with a small dot. No bot sits in the middle of the sky: since 2026-12-22 the star is there (below).
- **Working never moves a bot either.** Since 2026-12-22 that has no exceptions: a bot with workers out no longer parks by their planet, and a bound bot no longer docks at its own. Bots that rushed to the middle, grew and wore a halo were the loudest thing in the sky, and said only "working" (against **still sky** and **glance**).
- **At work is an open ring and a name.** The ring is open where its workers are, so it never reads as the closed amber one. It replaces the halo and ripples, the cable with its count, and the pill. The time it has worked is one hover away.
- **A worker is a diamond, in two places:** at its bot and by the planet it works on. State shows by shape as well as colour: filled, hollow (stuck), in a ring (waits on him), crossed (failed). Above four in one place they become one diamond with a number, but trouble keeps its own.
- **Which worker is whose is one hover away.** Hovering a bot lights its workers' planets and their rows and dims the rest; what waits on him dims least. No line ever joins them.
- **No needs-you pills anywhere.** The star's count and the drawer carry the words; the bots carry only the rings (**earned colour**, **glance**).
- **Hover, then click.** Hovering a waiting bot shows one card: its name, "5 waiting · oldest 19h 17m", its first questions (questions first since 1.5), "not bound to a project · idle since 09:02" (or its project), and "click: open it in the drawer". A click opens that item in the drawer and he stays in Orbit (**stay where you are**). A bot that asks with no item still opens its chat; since 1.5 it has a row in the drawer too, as every agent that waits does.
- **The trade-off we accepted:** who waits is read from the rings or the drawer, not from one place in the sky. How many wait has one place: the star.

## The star in the middle (2026-12-22)

_Picked by the owner 2026-12-22, over a planet in the middle ("my only concern is losing our solar system effect") and over a star that says nothing ("If it is in the app it should have some value as far as conveying information"). It took the place of the amber tab on the left edge._

- **It says one thing: what waits on him.** Nothing waits: a calm, white-hot star in a wide soft light, no number. Something waits: a ball of fire with the count, the same number as the header and the drawer (**one voice**).
- **Its flames are longer when one is old.** A wait from before today, his local day, gives the fire longer flames and a wider light. One level: it never grows further and never pulses, and it goes when the last old one is answered. A wait with no known start time never does it.
- **It is a ball of fire** (picked 2026-12-22, "Steady burn", in place of a flat amber disc; bigger flames were shown and not picked). A pale hot middle under the count, a churning orange surface, a darker edge, short flames. Orange to yellow, never red: red is failing. The count is dark brown with a pale outline, the same in both skies.
- **Its flames drift, slowly, in every state** (approved 2026-12-22, in place of a still star). An 8 second loop with no jump; no flicker, no pulse. The calm star drifts too, so movement never means that something needs him. Still sky and the system's reduced motion stop it. With no colour to go by, the number tells waiting from calm.
- **No ring, in any state.** Pieces of a ring for each wait were tried and dropped ("I think those bars are just noise").
- **A click opens the drawer** at the oldest, and he stays in Orbit (**stay where you are**). The keyboard and a screen reader reach it as a button.
- **With a center set, the sun does the same.** While something waits it burns with the number on it, without its own blue-green glow, and its click opens the drawer, not its agent's terminal. With nothing waiting it looks and clicks as before.
- **Bodies keep off it.** A planet whose path would cross the star is pushed out with its agents, and no label sits on the star.
- **The trade-off we accepted:** zoomed into a planet, the star can be out of view. The header's count and D still work there.

## The planets' orbits (2026-12-22)

_Picked by the owner 2026-12-22 with the star. His worry: "my only concern is losing our solar system effect". His rule for the result: "We need to stop things from bunching up"._

- **No project sits in the middle.** The star is there, or the sun when a center is set. Every other project circles it on one of a few faint orbits: up to three in a panel 800 px or wider, two in the sidebar. Up to three projects share a single orbit.
- **The most used project is nearest the star.** Use is how many workers and agents finished in a project in the last 14 days, from the history Orbit already keeps. Equal use: the one active last, then by name.
- **The order is set once a day and then holds**, over refreshes and restarts, so he learns where a project is (**stay calm**: nothing trades places while he watches). A project that is new today goes on the outer orbit; a hidden one leaves its place empty until it is back.
- **The sky fills the panel's shape.** Seen from straight above, the sidebar's orbits are as tall as the panel and narrow, not a small circle. Tipping the view flattens them, so a tipped sidebar has empty sky above and below: that is the view angle he set, not a fault.
- **Nothing bunches up.** Every orbit takes the same time, so no planet ever passes another; the places of one orbit are beside the gaps of the next; and each planet with its name, dots and diamonds aims to keep a small planet's width from its neighbours. Real orbits turn faster inside; here that is what made them crowd.
- **A name keeps its spot.** It moves round its planet only when something comes to it, or when another spot has clearly more room, and it picks one that will stay free. A name that takes the best spot of every moment hops about.
- **The trade-off we accepted:** in a full sidebar a long name still passes a neighbour closer than that now and then, about 11 px at the least from straight above and 4 px with the view at 50 degrees, and never on it.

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
