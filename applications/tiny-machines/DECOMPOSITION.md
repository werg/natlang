# Republic of Tiny Machines: decomposition

A terrarium on a garden table, seen from above. The Gardener (the player) lays track, bridges cracks, plants pots and
digs wells, and may talk. Little machines live there. Each is an **actor**: a small TypeScript program of event
listeners that can act on the table, think with a model at any point, keep memories, and rewrite its own program.
The game explains its mechanics to the machines; nobody gives them rules. Whatever they do comes from their own
programs, their own thinking and what they make of what they hear.

## The world (crisp, `bench.mjs`)

The table is a grid of 40 mm squares with cracks through it. Exactness lives here, because physics and water must add
up exactly and nothing about them is a judgment.

| Part | Form | Why |
|---|---|---|
| Track, bridges, places | crisp: explicit edges; an edge touching a crack is a one-lane bridge; wells, pots, the shed | Geometry the player builds |
| Motion | crisp: routes by shortest path, two lanes on wide track, gentle arrival, a wheel reflex that stops short of anyone in the lane | Exact kinematics; the reflex is the body, not a mind |
| Actions | crisp: `goTo`, `backUp`, `pullOver`, `stop`, `fill`, `pour`, `wait`; each finishes with `{ok, reason?}`, a new one interrupts the old | The only way a program touches the table |
| News | crisp: blocked, see, bumped, heard (signals), born | Events the actors listen to |
| Garden | crisp: wells refill, pots drink and grow, flowers give seeds, every third flower brings a new machine | The economy the Gardener plays |
| Invariants | crisp: water conserved exactly; no overlaps except at the shed | Checked every step in tests |

## The actors (`terrarium.mjs`, `actor.d.ts`, `programs/`)

| Part | Form | Why |
|---|---|---|
| A machine's life | its own TypeScript program (`me.on(event, handler)`), run in a QuickJS sandbox per machine | Code is how a machine acts in interesting ways; the sandbox keeps a bad program from harming anything |
| The founders' program | one starting program (`programs/founder.tsbody`): carry water, think when stuck, consider what is heard, rewrite when the same trouble keeps coming back | Every machine starts alive; everything after is its own |
| Events to listeners | crisp plumbing: idle, blocked, see, heard, hear, bumped; async actions settle as the world finishes them | Mechanism |
| Memory | crisp store of the machine's own notes and what it heard; repeated notes count up | The program decides what to remember |
| Program check | crisp: type check against `actor.d.ts`, then a dry start that fires each listener once | An exact verifier of what the author stage produces |
| Rollback | crisp: three failures in a minute, or a failed start, returns to the previous version and leaves a note | Exact recovery |
| Hearing | crisp: the Gardener is heard everywhere; a machine within 240 mm | Physics of sound, not a judgment |

## The minds (natlang pages in `mind/`)

| Function | Page | Readout | Called when |
|---|---|---|---|
| Think, choosing | `choose.nl` | decision among the program's options, scored | a program calls `me.think(question, options)` |
| Think, open | `ponder.nl` | a short answer | `me.think(question)` with no options |
| Write my program | `author.nl` | a whole program plus one-sentence summary | a program calls `me.rewrite(reason)` |
| Name a newcomer | `newcomer.nl` | a citizen card | a machine rolls out of the shed |

Every mind call sees the machine's card, its view in plain sentences, its notes, what it heard and the mechanics
(`mind/mechanics.md`, the game's own explanation of the table). Thinking runs on the local model; writing a program
runs on the frontier tier by default (`TINY_AUTHOR=local` keeps it local). With no model, `think` returns the first
option and `rewrite` fails with a reason.

## The screen (`public/`)

A top-down table (wood, cracks, brass track, stick bridges, thimble wells, terracotta pots), machines as small cars
with a cup, a toolbox (look, track, pot, well, remove), one line to speak, and a panel for one machine: now, what it
remembers, its recent thoughts with the model's odds, and every version of its program with the reason for it.

## Findings for training and the harness

Recorded in `plans/neuralese/COGNITIVE_TRAINING_SPEC.md` (Tiny Machines section): the local model repeats the same
choice regardless of its own memory of that choice failing, and its open answers to speech are often nonsense.
