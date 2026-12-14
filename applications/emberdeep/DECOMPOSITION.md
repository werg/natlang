# Emberdeep · decomposition

A small hold of dwarves under a mountain. Each dwarf lives by a short TypeScript routine that a model
wrote for them and rewrites when their days go badly. The world is exact code. Every semantic decision is a
typed Natlang function. The dwarves do things. They talk little and plainly.

## What the models are asked to do

The local model is small. It is not asked to emote or hold a conversation. It does three kinds of work:

1. **Write code.** A dwarf's routine is their own *habits* followed by the founders' routine, TypeScript
   against a small contract (`dwarf.d.ts`). Habits are a few `if (…) return ctx.job(…)` rules that run first,
   in their own block. The model writes and rewrites only the habits. A first live run showed that a small
   model asked to rewrite a whole routine copied it unchanged; a short, focused piece of code is something it
   does write. Each dwarf's routine runs as one long-lived program (the shared actor sandbox, the same
   mechanism as Greyvale and Tiny Machines). It runs whenever the dwarf is free; `return ctx.dig(spot)` starts
   the job and the routine ends when the job does, so a habit can also await one job and start another.
2. **Choose from a list.** A routine may `await ctx.decide(key, question, options, evidence)`. The host scores
   exactly those options with the dwarf's judgment page, and the routine goes on with the answer. Nothing is
   replayed.
3. **Read the player's words into typed values.** These cover a kind of request, an addressee, a place
   relative to a named landmark, or a standing order to fold into someone's code.

## Building blocks

| Block | What it is | Form |
| --- | --- | --- |
| Map | a 56×40 grid of rock, ore, gem, moss, water, grass, trees, a crack and dug floor; fog until breached | crisp (world.mjs) |
| Item | one physical thing on a tile or in a dwarf's hands (stone, ore, gem, wood, mushroom, meal, ingot, block, jewel) | crisp |
| Station | bed, kitchen, forge, mason's bench, built from materials at a site | crisp |
| Job | one verb with a target (dig, haul, harvest, chop, build, craft, eat, sleep, fight, flee, wander, idle) | crisp record; chosen by the routine |
| Needs | hunger, rest, mood, health from 0 to 10 | crisp |
| Routine | the dwarf's habits plus the founders' routine, its private `state` and its revision history | habits written by `charter.nl`, run in the shared sandbox |
| Day report | what happened to one dwarf today: jobs done, idle beats, hunger, errors, rejected jobs, threats | crisp, derived from the event log |
| Orders | the player's standing words, kept per dwarf or for everyone | text; folded into code by `charter.nl` |
| Plan | the steward's priorities for the day, an ordered list of job kinds | `steward.nl` |

Nothing else is social state. A dwarf's "personality" is their trait line plus the code that trait produced.

## The beat

One tick is a quarter of a second. One day is 360 ticks (90 seconds). The world advances by `tick(state)`:

1. Needs change. Mushrooms ripen on moss. Felled trees regrow. Crawlers spawn from the crack at night.
2. Every dwarf with a job advances it one step: walk one tile along a path or work one unit. A finished job
   applies its effect exactly (a tile becomes floor and drops an item; inputs become outputs; a meal lowers
   hunger).
3. Every free dwarf's program runs its routine, which reads `ctx` as the hold is now. What it can do:
   - start a job, which is validated and committed with its claims, and resolves with `{ ok, reason }` when it
     ends (done, blocked, cut short by a crawler). A refused job resolves at the next tick with its reason,
     which also goes to the report.
   - ask a question. The dwarf ponders while the hold goes on, and the routine continues with the answer. A
     crawler close by drops the thought and starts the routine over.
   - fail. The error goes to the report, and the dwarf is confused for a moment.
   - end without a job, which is reported and means a short idle.
   A new routine (an order, a review, an arrival) replaces the program; its private notes start afresh.
4. Crawlers move toward the nearest dwarf and strike. Health at zero ends a dwarf or a crawler.
5. At dawn the host collects every day report and asks the models for the morning's work (below).

Routines run only when a dwarf is free, so the programs wake a handful of times a second, not every tick.
Model calls never hold the clock. A pondering dwarf stands still while the world goes on around them.

## Natural-language functions (`hold/`)

| Function | Form | Input | Output | Why it is its own function |
| --- | --- | --- | --- | --- |
| `judgment.nl` | decision, `.among(options)` | dwarf, question, evidence | one of the options | the routine names the options; the host scores exactly those |
| `hear.nl` | decision | the player's words, the dwarf names | `dig`, `build`, `order`, `question` | a finite choice that routes the rest |
| `whom.nl` | decision, `.among(names + everyone)` | the words | an addressee | the set of names changes as migrants arrive |
| `mark.nl` | json | the words, the landmark names | `{ landmark, direction, distance, width, height, structure }` | maps words to referents; code computes tiles |
| `charter.nl` | json | dwarf, manual, request, current habits, orders, report, problems | `{ habits, note }` | writing code is the main thing the model does |
| `review.nl` | decision | dwarf, trait, report, orders | `keep` or `revise` | a cheap gate before the expensive rewrite |
| `steward.nl` | json | stock, stations, population, goal, last night | `{ priorities, note }` | one plan for the hold that every routine can read |
| `answer.nl` | text | dwarf, current job, routine, report, question | a short line | the only conversational function, and it is asked to be terse |

`charter.nl` runs inside `semanticRepair` from the standard library. The check is exact:

1. A rewrite must change the habits (a newcomer's must not be empty). `request` says what the rewrite is for:
   a trait, the newest order, or yesterday's trouble.
2. Type-check habits plus founders' routine against `dwarf.d.ts`. Problems carry line numbers.
3. Rehearse on five invented holds: starving with food in stock, a crawler two steps away at night, nothing
   to do, a working day, and exhausted with no bed. Each must return a valid job (a starving dwarf must eat,
   fight or flee) within the sandbox limits; questions are answered with their first option.

The fix is the same function given the draft and the problems. After two fixes the old routine stays, and
the report says so. The dwarf's `note` (at most ten words) is said aloud when the new routine takes over.

## Morning

At dawn, in this order and all on the scheduler:

1. `steward.nl` posts the day's priorities.
2. For each dwarf whose report has a problem (starved, idle a third of the day, errors, rejected jobs,
   wounded, an order not yet folded in), `review.nl` decides whether to keep or revise their routine.
   A crisp filter skips untroubled dwarves. Nobody revises code that is working.
3. `charter.nl` rewrites each routine marked for revision.

Wealth counts only worked goods (meals, blocks, ingots, jewels) and built workshops; raw stone, ore and gems are
worth nothing until a dwarf works them. Under the old rule, a hold left with only founders' routines and plenty of
marked rock won on day 6 without crafting anything. With worked goods only, a simulated player who never gives an order
reaches 120–215 by day 12 against a goal of 400. The goal needs live play to tune.

A migrant arrives when wealth passes a threshold. Their trait comes from a fixed table, and `charter.nl`
writes their first routine from the trait alone.

## The player's words

The player speaks from the Speak panel, to one dwarf (the panel's addressee chips; the server prefixes the name when
the words do not already name someone) or to the whole hold. Hear picks the route:

- **dig** or **build**: `mark.nl` reads the place. Code resolves the landmark to a tile, steps the direction
  and distance, and marks the rectangle. A dig also marks a one-tile tunnel from the nearest floor. A build
  places a site on the nearest floor tile.
- **order**: `whom.nl` picks the addressee. The words join that dwarf's orders (or everyone's), and
  `charter.nl` rewrites the affected routines at once with the order in hand. The note is their reply.
- **question**: `whom.nl` picks the addressee and `answer.nl` replies in a few words.

Mouse tools do the same exact things without a model: drag to dig, click to place a site, and click a dwarf
to read their code and its history.

## Scheduler and tiers

One scheduler (the shared `routines/scheduler.mjs`) holds every model request with a priority:
1. the player's words and the rewrites they cause;
2. questions asked by routines (a dwarf is standing still);
3. the morning's steward, reviews and rewrites;
4. migrants' first routines.

All functions run on the local profile by default. Inference uses natlang's shared server for the profile's
model file, so Emberdeep, Greyvale and any other run on the machine load one copy of the model. `EMBERDEEP_CODER=frontier` sends only `charter.nl` to
the frontier transport. `EMBERDEEP_MODEL=off` runs with no model: routines keep their written code, a
question takes its first option and words go unheard. This mode serves the mechanics tests and a demo.

## Shared machinery (`applications/routines/`)

Greyvale and Emberdeep both run agent-written code, schedule model work and check drafts. These pieces
live in one place:

| Piece | Improvement over Greyvale's copy |
| --- | --- |
| `sandbox.mjs` run | transpiled code is cached by body. `Math.random` is seeded per call instead of undefined, and `Date.now()` reads the game clock, so ordinary idioms work and stay deterministic. Interrupt and memory errors teach the fix in one sentence. |
| `sandbox.mjs` createActor | one long-lived program per agent with listeners, sync and async host methods and a seeded `Math.random`. Greyvale's people, Emberdeep's dwarves and Tiny Machines all run on it. |
| `typecheck.mjs` | a real TypeScript check against the contract, with lib files cached across checks. Greyvale only transpiled for syntax. Errors give a line number in the body. |
| `rehearse` | runs a body on fictional scenes and returns problems as strings, the shape `semanticRepair` expects |
| `scheduler.mjs` | Greyvale's priority scheduler with request kinds injected, so each game supplies its own |

## Rendering (`public/`)

A three.js cutaway of the hold, seen from above at an angle. Rock is instanced bevelled blocks with stone
textures generated on a canvas. Ore and gems glint through bloom, and mushrooms glow on the moss. Water
shimmers in the lake. Each dwarf carries a lantern light. The forge and kitchen flicker. Dust rises from
digging and sparks fly from the forge. Fog hides unbreached rock. Dwarves are small figures with beards
and hats that walk, swing picks and carry what they hold. A glyph above a dwarf shows thought, and a short
line shows speech. The client polls the server, interpolates motion and never decides anything.

The interface is a game's, not a dashboard's. The hold is full-bleed. The permanent HUD is the clock and day
against the deadline, wealth against the goal with a pace marker and the stock that matters, and pause and speed.
A row of portraits shows each dwarf's most urgent need and current activity. Clicking a dwarf follows them and
opens a card in plain words with Talk; the card opens a notebook of their habits, their choices with the model's
probabilities, and their rewrites with reasons. The plan, the chronicle and the controls are drawers opened on
demand. Tools show their cost, preview placement and say why a placement fails. Unreachable digs are tinted, and
a drag that nobody can reach also marks a tunnel to it from the nearest reached floor.

The game has an arc: a title card with the goal, a hold that opens paused and pauses itself when unwatched, a
few first-time hints that vanish once done, callouts that pause the hold for the first rewritten habits, a
death, a newcomer and the first crawlers of a night, dawn banners and a late-game urgency, and an end card with
the verdict and the hold's story. The server notices milestones (the first ore, block, ingot, jewel and meal,
wealth thresholds, every marked rock dug out) and writes them into the chronicle as presentation; the steward's
morning news leaves them out, so what the models read is unchanged.

## Open (14 December 2026)

- **Rewritten habits can ignore the order.** Bodil was told "always cut gems into jewels at the mason's bench before any
  other work". His habit note said so, but the code repeated a dig rule and never crafted. Tiny Machines fixed the same
  pattern with an exact behavioural check of what was taught, plus a code writer that follows the player's words over
  the citizen's notes. The analogue here is a rehearsal hold with a gem in stock and a built mason's bench, in which
  the ordered dwarf must craft. Until then, the notebook shows the mismatch to the player.
- **The goal of 400 worked wealth by day 12 is set from simulation, not live play.** Tune it once someone has played a
  full game with orders.
