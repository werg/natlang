# Republic of Tiny Machines: decomposition, part by part

The game specification is [plans/REPUBLIC_OF_TINY_MACHINES_SPEC.md](../../plans/REPUBLIC_OF_TINY_MACHINES_SPEC.md).
Its §0 review sets the architecture. This file records, for every part of Gate A (one crossing, two minds, one
minute), whether it is:

- **fn**: its own natlang function with a typed contract;
- **inline**: one instruction inside a function;
- **resident**: code a citizen owns, runs and may rewrite (a controller edition);
- **crisp**: exact host code, with the reason.

## Three layers

| Layer | Runs | Changes the world by |
| --- | --- | --- |
| Bench (`bench.mjs`) | a fixed 30 Hz step, exact kinematics, seeded noise | being the world: one state, one event journal |
| Controllers (`controllers/*.ts`, run in `../routines/sandbox.mjs`) | 10 Hz per body, a pure method `(ctx) => Command` | returning one command a step applies or refuses |
| Minds (`minds.mjs` over `mind/*.nl`) | one actor per citizen, one message at a time | installing a controller edition, writing a note its controllers read, signalling, speaking |

A controller never waits for a model. When it meets something it cannot handle, it returns a safe command with
`ask`. The question goes to its mind's mailbox. The mind's handler awaits real natlang calls, and its answers become
notes (`ctx.memory`) or a new controller edition. A model answer is bound to the request, the edition and the
observation it was asked about. It is recorded with them, so a restart replays recorded answers rather than asking
again.

## Parts

| Part | Decision | Why |
| --- | --- | --- |
| Road geometry: banks with two lanes, a single-lane ruler, bay and wick spans | crisp | exact positions and overlap tests; the world's physics |
| Motion: speed limits, acceleration, braking, contact | crisp | exact kinematics; a contact stops both bodies and may slosh a cup |
| Water: well refill, filling, pouring, slosh, bed drainage, flooding | crisp | conserved counts; every drop is in the well, a cup, the bed, the floor or the wick |
| Sound: pulse timing, travel delay, noise masking, recognition into a pattern | crisp | the physical layer of language (§0.5); meaning is not here |
| Light: lamp flashes in the direction a body faces | crisp | the same as sound, with a line of sight instead of loudness |
| Objects: silk, the brass ring, scraps, thread; custody; marks on bodies | crisp | custody is exact; what a mark means is not in the engine |
| Building: a passing notch (three scraps), a wick (one spool of thread) | crisp | material accounting and the geometry they change; no solution flags |
| Service ledger: delivered, spilled (where it landed), waiting per body and bank, bed moisture band | crisp | exact measures of §17 Gate A |
| Transfer ledger: who taught whom, which words, which edition, which copy | crisp | lineage for the second ribbon |
| A body's perception (`sense`) | crisp | projection of the state from the body's place: who is ahead, what it carries, what was heard |
| Crossing policy: when to go, yield, back up, signal | resident | the citizen's controller; rewriting it is how a lesson becomes behaviour |
| Founders' carrier controller (shuttle well ↔ bed, collision reflex, back up when blocked) | resident | the starting edition (`controllers/carrier.ts`); its synchronized backing up is the opening joke |
| What to do about a controller's question at the passage | fn `mind/heed.nl` (decision) | options are the acts this body can take now: wait, back up, go ahead, signal a known pattern, speak to the other; it also sees what it already chose at this meeting, since a repeated ask means that choice did not get the water moving |
| What a heard pattern means | fn `mind/interpret.nl` (decision) | among this listener's own conventions for that pattern, plus "unknown" |
| How to take words: as a lesson, a question or a refusal | fn `mind/understand.nl` (decision) | scored among the takes the host offers; a machine's question carries an asking mark (it came from an asking intent) and is answered without judging; the Hand's words offer "answer" only when they end in a question mark |
| Writing the lesson down in the listener's own terms | fn `mind/lesson.nl` (`readout: json`, a flat record of four strings) | one job a small model can finish; the host adds who taught it and the words |
| The listener's reply or its clarifying question | fn `mind/say.nl` with the intent set by the decision | speech is one function |
| Writing a controller edition from a lesson | fn `mind/author.nl` (typed: TypeScript source plus a summary) | checked by `../routines/typecheck.mjs` against `body.d.ts` and rehearsed on invented crossings; one retry with the problems |
| Accepting a draft: type check, rehearsal scenes and their acceptance tests | crisp | an exact verifier of what the function produced |
| Choosing what to pass on to a stranger | fn `mind/teach.nl` (typed) | words, a copy of the method, or nothing |
| Whether to adopt a copied method | inline in `understand.nl` | a copy arrives as words with source; it is installed only if it passes the same verification |
| A short spoken line | fn `mind/say.nl` | speech from the speaker's evidence, intent and idiom (§3.5) |
| Mailbox order, one handler at a time, obsolete-answer binding | crisp | actor plumbing; the policy is in the functions above |
| Model request scheduling (tiers, priorities, slots) | crisp: `../routines/scheduler.mjs` | shared with Emberdeep |
| Tier construction and scored decisions | crisp: `../routines/tiers.mjs` | shared helper; Emberdeep and Greyvale each have an older copy |
| Journal, save and replay | crisp | exact durability (§10.6) |
| Rendering, the Listening Glass strips, pointing | crisp (`public/`) | presentation of exact records; a gloss appears only when a mind has recorded one |
| The chapter: objective (12 drops to the bed), win, loss (bed dry for 60 s), drops per carrier | crisp (`chapter()` in `republic.mjs`) | an exact measure on the ledger; any way of getting water there counts, so it is no solution flag |
| What the founders' code alone would have delivered | crisp (`baseline()`: the same seed, no minds) | a measured comparison for the end card, not a claim |
| Hints, story captions and payoff notes | crisp (`public/app.js`) | presentation keyed to recorded events (a lesson, an installed edition, an arrival); they quote only what a machine actually wrote or said |

A first version had one `understand.nl` return a union (lesson, question or refusal, with a nested lesson). The
1.7B local model could not shape that result and failed four times in a row. The split above is what runs. The
generating pages (`lesson`, `say`, `teach`, `author`) use `readout: json`: they are pure, need no tools, and the small
model answers them in one compact turn.

A newly written or copied controller must also pass the convention test (`meetsItself`). Two carriers both run it
in the opening's crossing, one full and one empty, and a drop must reach the bed within 40 s. This test is exact and
crisp: it is the verifier of what the authoring stage produces. It catches a lesson written down from the wrong side,
where both carriers give way or both go.

Only citizens have minds; the First Hand is the player, so nothing it hears is routed to a mind.

Machine-to-machine talk ends structurally. A reply that accepts or declines is not forwarded to the other mind. A
clarifying question is forwarded one level deeper, and an exchange ends after `MAX_DEPTH` (3) levels. Without this,
two machines thanked each other forever.

## Live results

The scripted opening (`TINY_AUTHOR` unset: frontier authoring, local judgments on the shared GPU server) teaches both
carriers at 12 s: "A cup with any water in it goes first. When your cup is empty and a cup with water is coming onto
the ruler, back off the ruler and click twice, '..', so it knows the road is clear." In 200 simulated seconds the
founders alone deliver 0 drops. With the lesson, both carriers wrote and installed their own editions by about 50 s,
the empty one backed off and clicked, and 21 drops reached the bed (9 spilled, 4 bumps), with Tack arriving at 90 s.
Weak spots seen live: the small model's lines sometimes restate its view instead of speaking, and lessons passed
between machines can be garbled ("the signal is a drop"), which then drives a worse edition.

## Model tiers

Judgments (`heed`, `interpret`) and speech (`say`, `understand`, `teach`) run on the local profile, natlang's shared
llama-server for the model file on this machine's GPU. Controller authoring (`author`) runs on the frontier tier by
default (`TINY_AUTHOR=local` keeps it local), because code writing by the small local model ran away in Emberdeep. Live
play requires a working harness. `TINY_MODEL=off` runs only the mechanical lane: controllers run and questions stay
unanswered. That is labelled in the interface and used by tests.

## What Gate A does not include

There is no 3D, no general rigid bodies, no fluid flow and no voice. These are deferred by the spec's §0.1 until a
playtest shows a solution they block. The playtest studio follows Gate A, built on the same journal.
