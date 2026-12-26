# Emberdeep · decomposition

A small hold of dwarves under a mountain. Each dwarf lives by a short TypeScript routine that a model
wrote for them and rewrites when their days go badly. The world is exact code. Every semantic decision is a
typed Natlang function. The dwarves do things. They talk little and plainly.

## What the models are asked to do

Emberdeep runs on the **Tinker API across the board** (`applications/routines/tiers.mjs` & `tinker.mjs`):
- **Tinker Fast (`localTier()`, local proxy `:18710`)** handles tactical judgments and fast routing (`judgment`,
  `hear`, `whom`, `review`, `answer`) with real `/v1/natlang/score` logprob decision scoring.
- **Tinker Architect (`frontierTier()`, local proxy `:18711`)** handles code authoring and strategic planning
  (`charter`, `steward`, `mark`). Both tiers fall back cleanly to the direct Thinking Machines Tinker OpenAI API.

The models do three kinds of work:

1. **Write code.** A dwarf's routine is their own *habits* followed by the founders' routine, TypeScript
   against a small contract (`dwarf.d.ts`). Habits are a few `if (…) return ctx.job(…)` rules that run first,
   in their own block. Tinker Architect writes and rewrites only the habits, gated by TypeScript typechecking,
   5 invariant rehearsal holds, and **dynamic order-verified behavioral rehearsals**.
2. **Choose from a list.** A routine may `await ctx.decide(key, question, options, evidence)`. The host scores
   exactly those options via Tinker Fast's `/v1/natlang/score` endpoint and surfaces the real probability
   distribution in the Live Tinker Brain & Code Forge UI.
3. **Read the player's words into typed values.** These cover a kind of request, an addressee, a place
   relative to a named landmark (including braziers, ballistas, and buried relics), or a standing order to
   fold into someone's code.

## Building blocks

| Block | What it is | Form |
| --- | --- | --- |
| Map | a 56×40 grid of rock, ore, gem, buried **Ancient Relics**, moss, water, grass, trees, magma crack and dug floor; fog until breached | crisp (world.mjs) |
| Item | physical goods (stone, ore, gem, wood, mushroom, meal, ingot, block, jewel, **relic**) | crisp |
| Station | bed, kitchen, forge, mason's bench, **brazier beacon** (light + speed/mood aura), **runic ballista turret** (automated bolt defense, reloaded with wood) | crisp |
| Enemies | **Crawlers**, armored **Stone Stalkers** (deep breach, high HP, drop gems), and fast **Shadow Skitterers** (night waves targeting stockpiles) | crisp |
| Job | one verb with a target (dig, haul, harvest, chop, build, craft, eat, sleep, fight, flee, wander, idle) | crisp record; chosen by the routine |
| Signals | hold-wide coordination via `ctx.rally(msg)` and `ctx.signals` so routines can call for help or request supplies | crisp |
| Needs | hunger, rest, mood, health from 0 to 10 | crisp |
| Routine | the dwarf's habits plus the founders' routine, its private `state`, versioned diffs, rehearsal receipts and rollback history | habits written by `charter.nl` or edited via the Code Forge |
| Day report | what happened to one dwarf today: jobs done, idle beats, hunger, errors, rejected jobs, threats | crisp, derived from the event log |
| Orders | the player's standing words, kept per dwarf or for everyone | text; folded into code by `charter.nl` and behaviorally verified |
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
| `merchant.nl` | json | caravan profile, stock, wealth, player offer | `{ accepted, reply, give, receive, scroll }` | evaluates plain-English caravan haggling and rare strategy scrolls |
| `dilemma.nl` | json | hold telemetry, dwarves, recent events | `{ title, kicker, description, options }` | generates contextual underground dilemmas with exact world effects |
| `mentor.nl` | json | master/apprentice habits, manual, orders, problems | `{ habits, note }` | distills verified master patterns into a bonded apprentice's Guild Code Lineage |

`charter.nl` runs inside `semanticRepair` from the standard library using `verifyHabits()`. The check is exact:

1. A rewrite must change the habits (a newcomer's must not be empty). `request` says what the rewrite is for:
   a trait, the newest order, an evolution directive, or yesterday's trouble.
2. Type-check habits plus founders' routine against `dwarf.d.ts`. Problems carry line numbers.
3. Rehearse on five invariant invented holds: starving with food in stock, a crawler two steps away at night,
   nothing to do, a working day, and exhausted with no bed. Each must return a valid job (a starving dwarf
   must eat, fight or flee) within the sandbox limits.
4. **Order-verified behavioral rehearsal (`buildOrderScenarios`)**: when rewriting for an order (e.g. cut gems
   into jewels, smelt ingots, keep meals stocked, chop wood, haul ancient relics, build braziers/ballistas,
   reload turrets, guard/fight threats, or rally on danger), dynamically constructs a hold with competing tasks
   and verifies that the compiled habits actually choose the ordered action/recipe before accepting the rewrite.

Every accepted or rejected revision stores its inline line diff (`diffLines`), structured rehearsal badges
(5 base checks + order check), and version number for inspection and 1-click rollback in the Live Code Forge
(`POST /api/dwarf/:id/code`, `POST /api/dwarf/:id/evolve`, `POST /api/dwarf/:id/rollback`).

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
1. the player's words and the rewrites they cause (`URGENT`);
2. questions asked by routines (`NEAR`, a dwarf is standing still);
3. the morning's steward, reviews and rewrites (`STORY`);
4. migrants' first routines (`IDLE`).

All functions run on the **Tinker API** by default:
- `local` tier (`localTier()` -> `tinkerFastTier()` on `:18710`): `judgment`, `hear`, `whom`, `review`, `answer` (with real `/v1/natlang/score` decision scoring).
- `frontier` tier (`frontierTier()` -> `tinkerArchitectTier()` on `:18711`): `charter`, `steward`, `mark`.
- `GET /api/health` reports Tinker proxy health and live tier telemetry; `/api/state` streams model identity, latency, in-flight count, and scored decisions to the HUD's Tinker Brain drawer.
- `EMBERDEEP_MODEL=off` or `NATLANG_GAME_MODEL=off` disables model calls for deterministic offline tests.

## Rendering, Audio, Observatory & Code Forge (`public/`)

A three.js cutaway of the hold with atmospheric depth fog, warm lantern & cyan live-coder bounce lighting, bloom,
glowing magma cracks at the north breach, pulsing faceted amethyst & emerald crystal clusters on gem tiles, radiant
golden-cyan crystal shrines on buried relics, flickering brazier beacons, tavern hearths, arcane enchanter violet
rune rings, support pillars with stabilization runes, glowing amber roof-stress fractures, shimmering aquifer flood
ripples, runic ballista turrets with shared-geometry energy bolts, distinct 3D models for Crawlers, armored Stone
Stalkers and Shadow Skitterers, visiting merchant caravan & pack-mule, floating cavern dust motes, hit-flash &
camera shake, floating world popups, radial work-progress rings, diegetic intent paths, smooth cubic-eased camera
presets (`Great Hall`, `Deep Breach`, `Follow Active Coder`), and clean GPU resource disposal.

A responsive zero-overlap HUD (tested across `1440×900` desktop and `1024×768` laptop viewports) pairs a clickable
**Tactical Minimap** and **Logistics & Live Coding Observatory** (wealth/bottleneck sparklines, Guild Code Lineages,
active `ctx.locks`, `ctx.board` messages, and a clickable live-coding stream that flies to the dwarf and opens their
diff) with a 1-click **Watch Autonomous Hold (Live Coding ON)** showcase preset (`POST /api/showcase`) and a
zero-dependency **Procedural Web Audio** engine (`public/audio.mjs`).

Clicking any dwarf or Observatory coding event opens the **Live Code Forge**, featuring a single-pass TypeScript
syntax highlighter (distinct styling for `ctx.locks`/`ctx.logistics`/`ctx.flow`/`ctx.board` calls, keywords,
strings, numbers, and comments) in both active habits and inline `+`/`-` diffs, 5+1 rehearsal verification badges,
live Tinker logprob bars, direct edit & dry-run rehearsal, 1-click **Evolve via Tinker**, Tavern Mentorship, and
1-click revision **Rollback**.

## Resolved & Open

- **Resolved (Order-Verified Behavioral Rehearsal):** Previously, rewritten habits could ignore a player order
  while still passing the 5 invariant checks. `buildOrderScenarios()` + `verifyHabits()` now dynamically
  construct a behavioral rehearsal hold matching the order (e.g. a gem in stock and a built mason's bench with
  competing digs) and reject any candidate that does not choose the exact ordered job and recipe, feeding the
  exact mismatch back into `semanticRepair`.
- **Goal tuning:** The goal of 400 worked wealth by day 12 (with +60 per Ancient Relic hauled to the Great Hall)
  remains tunable from live play sessions.
