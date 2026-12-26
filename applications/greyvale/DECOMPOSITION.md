# Greyvale · decomposition

Greyvale is a valley of people who each run their own program. Every decision that interprets
words, weighs evidence or writes something is a typed Natlang function. Crisp code owns bodies,
space, sound, possessions, stocks, memory storage, scheduling and the all-or-nothing commit of each action.

See [exploration and arrival decisions](EXPLORATION_DECOMPOSITION.md) for private waymarks, outdoor custody, shrine books and the Animus.

## Building blocks

| Block | What it is | Form |
| --- | --- | --- |
| Body | position, room, walking, sight and hearing | crisp (motion.mjs, public/paths.mjs, public/valley.mjs) |
| Thing | one physical copy with a holder and a version (book, letter, coat, leaf) | crisp (possessions.mjs) |
| Stock | divisible food, grain and crowns with capacity and conservation | crisp (world.mjs) |
| Word | an utterance projected separately to each listener | crisp acoustics; the words are Natlang |
| Memory | a private dated record with a source | crisp SQLite store (memory.mjs) |
| Belief | a topic, claim, confidence and reason held by one person | crisp record; written by programs and judgments |
| Promise | a witnessed undertaking (a loan due back, company on the road) | crisp record (compacts.mjs); kept or broken is observed |
| Regard | what one person has witnessed of a household: bread given, promises kept or broken | derived from that person's own memories, never stored |

Nothing else is social state. A court, a guild or a reputation score would be a second copy of
what witnesses remember.

## Time

The valley runs continuously. There are no turns, no beats and no limit on how much a person does: things
take the time they take. Speaking and handing something over are instant. Walking takes the distance.
Resting, drilling, loading, recruiting, writing and binding each keep a person busy for a set number of
seconds (`DURATION` in deeds.mjs). Nothing waits for a model: a person whose listener is thinking keeps
walking and keeps their routine, and everyone else carries on.

The day still has four hours (dawn, noon, dusk, night), 22 seconds each, and the campaign lasts sixteen of
them. The hour is a calendar, not a turn. At the end of each hour the bell contest at the bridge is decided
for whoever is claiming there, everyone on duty eats a ration, weather turns, promises fall due, and every
fourth hour is market day. (crisp: these are the scenario's timed rules)

## People

Everyone who acts is a person with the same parts: a routine, named event methods, judgment pages, an
oath, lessons, a pack and private memory. Residents, soldiers, Mira, Marshal Vey and the villagers differ
only in their programs, their starting things and their model tier. Workshops are actors of the same kind
with a smaller set of powers.

| Part | Form | Why |
| --- | --- | --- |
| Actor | each person's program runs in its own long-lived sandbox (routines/sandbox.mjs `createActor`, the same mechanism as Tiny Machines) | one implementation of agent-written actors across the apps |
| Program | the routine and the event methods, stored as method bodies; compiled into one program whose methods become listeners | Mira, books and the yard keep writing the same pieces |
| Mailbox | events wait in the person's saved mailbox until their listener takes them: hear, addressed, gift, receive, arrival, timer, hour, weather and others | an event is never lost across a save |
| Routine | runs whenever the person is free: no action under way and the routine not already running; after a run that did nothing it rests three seconds | replaces "called each beat until it acts" |
| Who acts | every call is tagged with its caller, the routine or one listener; while a listener's action is under way the routine's bodily actions are refused with "I am busy", and a listener's action interrupts whatever is under way | a thought about an event outranks the daily round, and neither blocks the other |
| Orders | a new order from one's superior (spoken or sealed) restarts the hearer's program: its unfinished awaits about the old plan never act | an order changes the plan, so no stale thought may act on it |
| Actions | `await me.travelTo(...)`, `me.say(...)`, `bell.use()`, `book.lend(person)` and the rest change the world at once, checked against the current state, and resolve with `{ ok, reason }` when done | the world applies one action at a time, all or nothing per action |
| Thinking | `await me.decide(key, question, options, evidence)` waits for the model while everyone else carries on; nothing re-runs | real awaits instead of replay |
| Scene | `ctx` is a live view: every read sees the present (where I am, what I carry, who I can see) | no stale snapshot after an await |
| Recovery | a failing listener is reported in the yard; a saved valley restarts each program with its private state and mailbox, and redelivers the events whose listeners had not finished | in-flight awaits are not saved; their events are; a replaced program (new code, a learned book, training) drops them and stops moving |

1. **Judgments** are `.nl` pages with one signature: the person, the guiding rule, the question and
   the evidence, `returns: string` with `readout: decision`. The program names the options and the
   host calls `page.among(options)`, so the local model scores exactly those options. A book's verse
   is the rule for its own decisions. The probabilities are kept as the person's recent thoughts.
   (function)
2. **Speech** in reply to a voice is the resident speech program (`behaviors/company/language`):
   resolve a remembered object, speak, then read the words for any agreement. (function folder)
3. **Tier** is scenario data. By default both tiers run through the shared Tinker API module
   (`../routines/tiers.mjs` / `tinker.mjs`): `localTier()` uses `tinkerFastTier()` (local Tinker
   proxy `:18710` with real `/v1/natlang/score` logprob scoring and direct API fallback) for
   residents, and `frontierTier()` uses `tinkerArchitectTier()` (local Tinker architect proxy
   `:18711` with direct API fallback) for Mira, Vey, Serein, the Animus, suggestions, and
   interactive Mind Inspector evolution. `GREYVALE_MODEL=off` / `NATLANG_GAME_MODEL=off` cleanly
   disables inference for offline play and tests; `GREYVALE_BACKEND=local` or `codex` remain
   explicit opt-ins.
4. **Mind Lens & Program Inspector** (`GET /api/health`, `GET /api/mind/:id`, `POST /api/mind/:id/evolve`)
   expose live Tinker telemetry, each resident's active TypeScript routine, event listeners, oath,
   beliefs, memories, promises, and scored `decide()` probability distributions directly in the UI,
   with sandboxed fictional-yard rehearsal (`rehearse`) and line-diffed (`diffLines`) hot-swap.

A new order interrupts what its hearer is doing, so their routine runs again with the order in hand.
A sealed charter, a recruit or a learned routine starts after an hour of training in the yard.

## Attention and inference

All people exist from the start and live all the time; nobody is frozen. One scheduler (minds.mjs)
holds every model request with a priority, re-ranked as the commander moves:

1. the player's own exchange (a reply, Mira, the Animus);
2. people the player can see or hear;
3. suggestions for the player;
4. people elsewhere who are awake to the story (soldiers, Mira, workshops);
5. everyone else, admitted only when a tier has a free slot and nothing more urgent waits.

Thinking is drawn above the person. The clock never waits for it.
(crisp policy: it is a scheduling mechanism, not a decision about the story)

## The bell and allegiance

The bell contest is a scenario rule. Each claimant adds `3·skill + resolve − fatigue (+3 fed)`
for the household they stand for. Soldiers stand for their own household. A villager stands for
whichever household their allegiance judgment chooses from their own regard, beliefs and promises;
the judgment runs only when their memories have changed. Bread, kept loans, broken promises,
letters and testimony therefore change who walks to the bridge. Items may carry scenario presence
(the Silver Leaf) that counts only for the claimant who carries it.

## Mira

`council/` is a Natlang program. `council.ts` orchestrates typed stages:

| Stage | Form | Why |
| --- | --- | --- |
| intent | `intent.nl`, decision among advice, order, hire, copy, revise, workshop | a finite choice |
| advice | `advise.nl` | conversation only |
| order | `order.nl` picks a present person and the exact words | narrow input: who is present and what they are doing |
| charter | `charter.nl` writes a name, oath, routine and event methods | receives the actor manual only here |
| workshop | `workshop.nl` writes a building's methods | receives the workshop manual only here |
| verify | crisp: compile every body and rehearse the routine on a fictional yard | exact check; one more attempt carries the problem back |

The commander's seal is the acceptance of the verified proposal.

## The Animus

`animus/plan.nl` turns a private request into typed steps (`go`, `say`, `kindle`, `hand`, ...).
The steps are data checked against the field before each one runs; there is no generated code.
`animus/suggest.nl` proposes three things the player might say or ask next, from the player's
own field, whenever the scene changes. Binding a book still carries method text, which is the
book's content.

## Onboarding

A short guide in the quest panel follows the first five things a commander does: walk, speak
with Mira, ask the Animus for something, kindle a lantern stone and claim the bell. Each step is
derived from the save (server.mjs `guide`). Suggestions fill the empty input.

## Local language and shared experience

Build the resident voice as a named Natlang program once. One compiled definition
can accept many different meetings. Bind an instruction adaptation only to the same
program and executor it was evaluated on. The local language suite uses invented
speakers and facts, with separate sources for development, validation and final checks.
Score observable obligations (answer spans, company, register) mechanically. The
speaker chooses the words and judgement. No line of actual campaign dialogue is a
training case. The live site compiler can retrieve Greyvale guidance by scope when
configured. Player text and private evidence stay out of shared support records.

A proposed change of company gets a separate reading of the public exchange. A
typed function identifies what both people agreed to do. The entry applies only
a matching change. This keeps a stray movement
label on a reminiscence from silently sending a villager away.

A book's verse is an argument of the shared judgment page, not a new program, so
learning a book compiles nothing. In the attested speech edition the host binds
the quoted name to one remembered loan; the voice then speaks from that fact,
and an ambiguous or unknown reference becomes a fact asking which one is meant.
The direct edition's lookup is a scored choice among the remembered titles.

A word match accepted a reversal of buyer and seller. In the second speech
suite a separate Natlang judge reads the speaker's situation, the request and
the reply. It checks meaning and perspective. The fixture keeps the expected
answer and judgement out of the resident's call. A missing verdict fails the
case. The earlier word-only scores belong to the first suite.

## Portable shared knowledge

The editor supplies public guidance and assigns subjects to calls. Compile each
subject through Natlang's scoped Hindsight text retrieval once. Exact subject
keys keep different lessons separate. No scene, speaker history, game save or
test conversation enters this build. The compiler emits the retrieved paragraphs
as a module alongside the dialogue entry so the runtime and evaluation load the
same revision, even on a machine without Python. Dynamic judgements include their
subject's paragraphs before hashing the edition. Actor policy stays in Natlang.

On a prepared host the server starts one read-only Hindsight process shared by
both model tiers. It receives subject names only. Check every answer against
the compiled edition before caching it. A mismatch or missing requested service
stops that decision. The portable build is selected on hosts without the local
database. No gameplay action writes to the shared collection.

The speaker and visitor used to appear beside one another in a flat argument
object. Give the small model a role, the resident's evidence and then the
visitor's words as separate inputs. Empty private collections add no claims.
Preserve the typed meeting on the public entry and pass every nonempty source.

Separate the spoken line from interpretation. The small model has copied a
speaker's name or a request into an otherwise perfectly typed reply. First
complete a dialogue as the resident. Then interpret the exchange and the
resident's private evidence for tone, trust and commitment. Check a proposed
movement against the public exchange alone. This costs a second small call
on ordinary speech and a third on movement.

## Giving one's word

A resident decides what to say and what they intend in one natural-language turn, grounded
in their own oath and memories. Another reading of the words identifies what the visitor
could reasonably take as a promise. Only a matching promise can change company. The host
maps those typed commitments to the same in-world actions during evaluation and play.
A rehearsal suite changes who asks whom, when the promise applies, and the resident's
obligations. Its authored scenarios determine the expected actions. Comparison, grouping,
binding a selected edition and switching the local release are mechanical.

## Debts and rehearsal

The same handover records a loan in play and in imaginary practice. Physical custody travels with the object.
The original parties remember the terms. A return is witnessed by the people at the handover.
A resident interprets requests and speaks from their recollections in voice.nl. A typed account of an exchange
lets rehearsal check direction independently of phrasing. An outside reader checks held dialogue.
The workshop builds independent snapshots and supplies public rehearsal evidence to the upstream developer
guide. The workshop has no connection to the player's save. Guide advice has no authority to publish changes.

### Separate recollection from speech

A live replay exposed empty speech when every dialogue had to produce an account of a loan.
Select personal loan records by their existing source and give them in chronological order
to account.nl. That function decides relevance, borrower and settlement from the records.
Pass its finding to voice.nl as private recollection. Ordinary speakers retain the original
dialogue contract. A stranger with only an unrelated transaction must distinguish missing
evidence from repayment. A fresh reversal uses a known lender and a named borrower.

### Preserve witnessed roles

In the first separated rehearsal the small model reconstructed only one of nine loan accounts.
Store witnessed roles and settlement with the personal SQL event. Reduce events by physical item
identity, newest first. The model resolves the visitor's reference against remembered titles.
The host looks up the selected record, rejecting ambiguous titles. The resident still decides
what to say. The scorer independently derives expected obligations from the imagined transaction.

### Preserve independent observations

Keep the loan lookup attached to the result across every agreement outcome. The agreement
check can change only the proposed action. Replay projects the action and available lookup
together, so a failed movement check cannot erase the evidence for the relationship check.

## The College of Living Ink

Speech, object resolution and agreement are separate observable decisions. Keep a direct speech
edition and a decomposed one. A rehearsal intercepts these same decisions before effects, then
replays a witnessed loan, changes of custody, settlement, delayed questions and false reports.
The host checks local evidence, party identity and whether effects really happened.
A resident can accept a conditional undertaking. Physical exchanges and witnessed fulfilment
create personal records. Reports carry origin separately from bearer. A guild, school and court
are local services of existing buildings and people. Lessons are ordinary books. A student
chooses whether to study, practises from an invented scene and can bind a revised lesson.
The local model owns speech, willingness, interpretation and writing. The game checks reach,
cost, versions and consent at commit. Player books never enter trusted developer evidence.

## Public cognitive diagnostics

The existing nine typed judgments own interpretation. Fixed hand-written contrasts vary one
part of an observation, with literal outputs or a checked answer shape. The diagnostic host
records outputs, errors, scorer metadata and the exact source digest. It can reverse declared
decision labels without changing a question. Additional fictional episodes test whether
separate judgments jointly justify an effect. All examples are public development checks,
permanently excluded from training and confirmation.

For the role intervention a second typed function names the visible people instead of
computing array offsets. The host checks membership and compares to the same semantic parties
using the original index oracle. For time, the existing library can filter and sort the
observer's events before the question. Project the selected object back to its original index.
Keep these assisted paths separate from raw scores. Compare identical cases.

The scorekeeper verifies the case matrix and receipt identities, then counts individual
success, simultaneous success on opposite states, and stability under a presentation change.
A constant answer can have perfect stability and zero paired success. Unavailable answers
remain failures in the denominator. The scorekeeper has no model or training authority.

For the privacy exercise, replay the proposed first utterance through the existing hearing
simulation at Greykeep. The host counts understood words and missed opportunities. It
does not invent a later delivery on behalf of a character who chose to wait.
