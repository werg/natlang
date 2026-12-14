# Developing Greyvale

How the game is built and how to change it. The player guide is [README.md](README.md); the
program design, with every part's place as a NatLang function, a TypeScript routine or crisp
code, is [DECOMPOSITION.md](DECOMPOSITION.md).

## Rules of the contest

Time runs continuously. A day has four hours of 22 seconds, and each hour closes with a contest at
the bell for whoever is claiming there. Claimants contribute three times skill plus resolve less
fatigue, plus three if fed, with a minimum of one; the Silver Leaf adds twelve. A villager counts
for the household they chose to claim for. Losing costs resolve; exhausted losers lose skill and
withdraw. A ration feeds one person for an hour. Actions take the time they take: speaking and
handing over are instant, walking takes the distance, and rest, drill, load, recruitment, writing
and binding keep a person busy for a set number of seconds.

## Attention and inference

Every person and workshop runs one long-lived TypeScript program, whether anyone watches or not.
The routine runs whenever its person is free, and event methods listen for what happens to them.
A private judgment is a real await: it suspends only the method that asked, while the person
keeps walking and their routine goes on. All model requests go
through one scheduler ([minds.mjs](minds.mjs)) with a slot count per tier: the local profile
for residents, the frontier model for Mira, Vey, Serein, the Animus and the suggestions. The
commander's own conversations go first, then people in sight or earshot, then suggestions,
then the story's people elsewhere, then everyone else, who never take a tier's last free slot.
Nobody waits for anyone else's thought. Each answer keeps its probabilities: open **Why?** beside a person to see what they weighed.

## Setup

Use the repository's built Node workspace with Node 24, a signed-in Codex CLI with access to
gpt-6.3-astra and a configured NatLang model profile for a compatible fine-tune.
From this directory on a development machine run the following.

```sh
npm ci
natlang check --json
npm test
npm start
```

The default rank-and-file profile is the local LFM3 fine-tune named `lfm-latest-gguf`.
Set `GREYVALE_PROFILE` to an existing named Inkling2 Mini or LFM3 fine-tune to change it.
Decision models must already be configured. The voice setup is separate.
See [native model setup](../../docs/NATIVE_MODELS.md). A game-specific profile can live under
`.save/config/config.json`. With that private GGUF configuration only, run `node prepare.mjs`
to disable the long thinking prelude for fast field actions and bind an explicitly selected
llama-server. Supplying GREYVALE_PROFILE uses the ordinary NatLang configuration instead.

On shared training or serving hosts use [the repository memory ledger](../../AGENTS.md) for all
commands including the server. Keep the server running for the duration of play. It listens on
loopback only. The optional PORT setting changes the port. Use one browser tab to drive the clock.
The game saves the world in `.save/river.json` and personal memories in
`.save/river.json.memory.sqlite`. Stop the server before backing up or restoring both files
together. The clock runs when the page opens unless you paused it last time.
Changing campaigns replaces this save. Pending decisions can be dispatched again after a restart.

Astra receives private instructions with your observations, direct conversations with Serein and Mira, council messages, the command-room projection and the enemy marshal's own isolated
observations through separate ephemeral Codex sessions. Keep private information out of game messages.
The game assumes a trusted local player. The save contains both armies. Only the server reads it.
The browser receives your commander's projection.

See [the generality review](GENERALITY.md), [program design](DECOMPOSITION.md) and [actor interface](life.d.ts).
Mira’s portrait was generated for Greyvale. Fonts and icons are served locally from
the locked Fontsource and Lucide packages.
## Ground and sound

The field map shows roads and carried reports. Your journal records voices within earshot.
The valley uses a fictional height field with sampled sight lines, a shorter
view after dark, uphill fatigue and extra height at watch platforms. Positions within each site
persist until someone approaches a neighbor or takes a road. People walk the distance between settlements in real time.

Whisper, speak and shout use 34, 62 and 88 game dB at one metre. Distance and intervening
terrain soften the sound. Mills and rapids raise the background. A voice at the background
level is audible. Nine more dB makes words clear. The intended listener gets no special hearing.
A named letter travels privately. A named conversation can be overheard.

Open a person's charter to inspect [the TypeScript interfaces](life.d.ts). Mira can teach a
method like this in the yard. The example uses a real semantic choice only for a new message.

```ts
const friend = (await this.look()).find(p => p.at === ctx.here && p.id === "nell")
if (!friend || friend.id === ctx.id) return
const news = (await this.listen()).find(v => v.understood && v.overheard)
if (!news || ctx.state.last === news.text) return
ctx.state.last = news.text
const reply = await this.decide("news", "How should I treat this report?",
  ["Confirm it first", "Tell Mira"], news)
if (friend.distance > 1) await friend.approach()
await friend.tell(reply, "whisper")
```

The method really waits for the answer, and nothing runs twice. The world moves on meanwhile, so
`ctx` always shows the present: check it again after an await. A new order from one's superior
restarts the program, so no unfinished thought about the old plan acts. Every action is checked
against the world as it stands and resolves with `{ ok, reason }` when it is done. The guest has no direct access to other minds or to the host. The game uses structured
observations for the text-only LFM3 profile. The contest resolves through presence and resolve.
## Personal memory

Each person can search their own past from a daily routine or a learned event method.
For example, a reader considering a commission can compare these two results.

```ts
const seen = await this.recall({ source: 'sight', at: 'mill', limit: 1 })
const heard = await this.recall({ source: 'report', person: 'Mira Vale', at: 'mill' })
```

Results come newest addition first. Check the hour on the evidence, since a letter
can arrive late. Sight identifies people by id. Voices, letters and reports use the
speaker, author or witness name. Other filters include `contains` for text and `since`
for the earliest hour. Notes written with `await this.remember(text)` are kept at once. A memory gives no access to the live person or object.

An event method can carry a whole errand in straight-line awaits: travel, write, travel back,
approach the reader and hand over. `await this.remind(seconds, text)` raises an `onTimer` event
later. See [the carrier's program](behaviors/bearer/receive.ts) for a round trip.

## Convictions

Actors can inspect their current beliefs in `ctx.beliefs`. A program can call
`await this.believe('Orsa', 'Orsa keeps a fair tally', 'likely', 'Her count matched mine')`.
A later entry for that topic replaces the current opinion. Earlier versions remain in
`await this.recall({ source: 'belief' })`. Confidence is doubtful, likely or certain.
The writer and the reader can disagree. A letter with a report lets a reader weigh
the witness against earlier accounts before committing a judgement.

## The living bindings

Open **Journal** to read the pages and inspect their code. Enter a training yard or mill to
find more. Open **Journal** inside to take or leave a copy. A field guide adds knowledge. A living script teaches both a recurring method
and a natural-language rule for its decisions. Try asking the Animus for either.

> Bind a field guide called Quiet Company about whispering and staying close to a friend.

> Bind a living script called Wayfarer. Walk a circuit between Greykeep and the Elms.
> At the end, decide from the weather and my last order whether to repeat it or wait.

Approach Iona and open a volume. Give it to her directly or enter **Rowan** and choose
**The Elms** before giving it to her. A reader can accept an errand, learn the contents,
or keep the book closed. The courier must reach the reader. A reader who has moved may
miss the delivery. There is one physical copy. Knowledge stays with its reader when it
changes hands. Look closely at *A Little Book of Quiet* before trusting its cover.

Any nearby person can carry a letter, a book or a coat. A bearer can decline, wait for
a missing recipient or abandon the trip. The same pack rules apply to Mira. Her invitation
button speaks aloud and she decides whether to come along.

*The Borrowed Road* teaches the receipt method. You can also ask for a custom event book.

> Bind a book called Second Thoughts. Teach an onGift method that remembers the giver
> and waits a few seconds before thanking them if they are still here.

The [behavior folders](behaviors) each pair a typed Natlang judgement with a TypeScript
method. A character can learn several living scripts. An event book changes only its named method. A daily book replaces the recurring routine.
Another method can run a learned routine with `await this.practice("company")`. Check
`ctx.learned` for the available volumes. Each character has private progress. A curse has
the same physical and perceptual limits as any other routine. Walking toward a visible
person can continue while another decision is pending. Lost contact can end the journey
immediately or after visiting the last known point. Characters can handle arrival, losing
contact and blocked paths in their own methods.

## Event methods and workshops

Open the **Muster roll** at the parade yard to inspect local buildings. Ask Mira to
commission a bakery or revise its methods through **Counsel with Mira**. Review
her draft before sealing. New workshops cost three crowns and start with eight grain.
Grinding consumes one grain per ration. Mills process more during rain. Village markets
deliver grain each dawn. Rain wets exposed people at different rates and mist limits sight.
Entering a building provides shelter and limits contact. Leave the room to take a road.

Try asking Mira to teach a person the following.

> When someone gives you food, remember their name and set a reminder for a few seconds later.
> When the reminder arrives, thank them quietly if they're still here. If you're uncertain
> whether to trust a message addressed to you, consider it privately while you keep working.

Each person's book shows their named methods. Hearing, being addressed, receiving a letter,
getting hungry and entering a room are separate events. A timer uses `await this.remind(2, text)`
and wakes `onTimer` with `event.text`. A method that takes no action can still update private state.
An action from an event method takes over from whatever the person was doing; while it lasts the
routine's own actions are refused with "I am busy". Every semantic call, including one in a
workshop, waits in the shared model queue. An event whose method had not finished is saved and
delivered again after a restart. Changing a workshop charter restarts its program, and leaving
ends its access to the visitor.

Use `await this.surroundings()` to list references and `await ref.methods()` to discover current
signatures. The declaration file describes the full vocabulary. Check `ref.grants` before using
an operation. A distant object exposes its description. A local building may allow entry, and
its interior exposes additional information. Owned letters can be opened or passed to someone
present. Memories are dated observations. Every proposed operation is checked on the current
scene. Mira can change event programs within the available physical operations.

Each program is one long-lived async JavaScript actor. A save keeps its private state, its
mailbox, unfinished events and timers, never a JavaScript stack.
Weather and the road network are scenario rules. Rooms have a single interior each.


## Writing a character who carries things

The [receipt method](behaviors/bearer/receive.ts) is editable through training. It finds
the received item in `ctx.possessions` by identity and version. Inspect `item.grants` and
call `await item.pass(person, {site, reader})` to ask another person for help. Omitting the
address hands it over directly. Inside a room use `await item.put()` to leave something
or `await ctx.nearbyItems[0].take()` when an item is available. Each call resolves with
`{ ok, reason }`. A stale copy must be observed again before a transfer can succeed.

Any character can use `await this.bind(title, verse, body, hook)` to propose a new volume.
Omit the hook for a daily script or both body and hook for a guide. An event method can
simply go on awaiting: `ctx` shows the present world after every await.

## Local language and shared knowledge

A learned verse is an argument of the shared judgment page, not a new program:
every reader calls the same scored decision with the verse, their own
observations, oath and memories, and the choices the question names. Ordinary residents use the same
compiled dialogue entry in the game and in evaluation. One call speaks, the
next interprets tone, trust and commitment. Proposed movement gets an additional
check of the public exchange alone.

Greyvale ships a portable edition of its shared public knowledge. Hindsight
retrieves the guidance for each subject from the Greyvale collection, including
the limits of a letter as evidence and what a living book can teach. The
retrieval keys are explicit subjects. The service receives only these keys.
Campaign memories, learned private lessons and evaluation cases stay outside
the collection.

To install the local read-only service or revise the shared edition, edit
`behaviors/company/language/lore.json` and run the following from this directory
with the checkout's Python environment and configured Hindsight dependency.

```sh
PYTHONPATH="$(git rev-parse --show-toplevel)/training/neuralese:${PYTHONPATH}" "$NATLANG_PYTHON" compile-lore.py
```

Restart the game after a build. With `.save/lore.sqlite` installed the server
starts one local Hindsight process for both model tiers, checks speech guidance
at startup and caches other subjects on first use. A database mismatch stops the
affected lookup. Rebuild and restart to bring the editions back into agreement.
Set `GREYVALE_KNOWLEDGE=portable` to use only the compiled edition. The game
can use this edition on a machine without Python or live adapter support.

A compatible Natlang site compiler can retrieve shared experience in the
`group:greyvale` scope. Set `NATLANG_COMPILE_SITE_URL` to a trusted compiler
for the selected model, or use a profile that advertises the service. Set
`NATLANG_COMPILE_SITE=0` to disable discovery. The compiler receives the
instruction text, which can include a player-authored verse. It gets no live
argument query or conversation history. The game disables support trace sharing
and persistence for these lookups. The local model still receives the actor's
own evidence. The local text edition works independently. Personal recollections remain in the campaign's SQLite
database.

### Words given

Ask a resident to walk with you or wait where they are. Ask them later what
you agreed. A resident speaks and chooses an intention together. A second
reading sees the words alone and must agree before the answer changes company.
A resident remembers what they said. Your journal records the exchange under
**Words given** only when you understood the answer. A promise records a
conversation at a place and time. It gives no access to a traveller’s current
whereabouts.

### A book can come home by another hand

Open your pack beside someone and choose **Lend**. The item bears the names of lender and borrower.
Either can recall the loan. A bearer can bring it back, leave it in a room or pass it on.
When the lender recovers it the mark clears. The people there remember what happened.
A borrower across the valley will still need the news. **Borrowed and returned** in the journal
shows your own memories. These are also available to the Animus.

### Rehearsing local dialogue

These are offline development commands. They use fictional meetings authored
for the suite. Player conversations and private saves stay out of rehearsal.

* `node adapt-voice.mjs --preview` lists the five practice meetings and twelve variations without inference.
* `node adapt-voice.mjs --replay ID` runs one practice decision and its simpler variants through
  the compiled speech function. It prints each view, full reply and the projected decision.
  Use an ID from preview. A mismatch exits with status 1. This checks the decision before movement.
* `node adapt-voice.mjs --probe` runs the full local practice set.
  The probe compares commitments across differently phrased invitations,
  reversed speakers and changes in time. No Astra access is needed.
* `node adapt-voice.mjs --review` adds a budgeted Astra review of the practice report.
  It shares the failing checks, fictional speaker, character, question, evidence, expected decision
  and observed reply with the strategist. Read the advice as a hypothesis.
* `node adapt-voice.mjs --practice` also admits the failed variations through
  the scenario oracle and asks Astra for one teaching step. The final groups
  remain sealed.
* `node adapt-voice.mjs` runs the full strategy loop including causal tests,
  curriculum selection, typed skill reuse and instruction changes. It measures
  validation on four encounters and opens five final cases for the baseline and
  winner only if a candidate qualifies. An independent Astra call checks the
  meaning of the words against the meeting and the decision on both held splits.
  The strategist and judge use the same model. Treat this as a small regression
  suite and use fresh final groups for new claims.

A resident with a loan memory uses one extra local call to match the question to a remembered
title. Only the most recent event that person witnessed for the matching object establishes
who still owes its return. A missing or ambiguous match leaves the debt unknown. The probe checks
the result of this lookup and the commitment. Reading the actual spoken answer remains essential.
A replay starts fresh and can differ from the original sample.

Results stay under `.save/language-runs`. On approval the script checks the
artifact against the actual game program. Confirmed edits are also stored in
`.save/voice-library` for fresh screening on later runs. Keep this local library
private because instruction templates may contain demonstrations. To play a
confirmed edition set `GREYVALE_VOICE_ADAPTATION` to its `selected.json` path
and restart. Unset the variable to use the authored dialogue. An older edition
with a different signature needs new evaluation. Other actor decisions always
use their own programs.

## The book bonds

Open the journal beside another person and unfold a book in your pack. Offer a bond. They can refuse. If they accept they take the physical book for four watches. Asking for its return works only within reach of its present bearer. Anyone can carry it back, including someone who never read it. Witnesses must recognize and understand both sides of the exchange to remember the promise. Someone who missed a return can still believe a loan is open.

A return on the last watch is on time. Every witness remembers whether a loan came home late or on time, and villagers weigh that when they choose whom to stand for at the bell.

At the yard, choose a book, write an imaginary situation and invite a reader to the School of the Lantern. The reader sees what the binding would teach and decides whether to take the lesson. The two practice replies use the same scene. Only the second gets the new lesson. Compare the replies in the journal and edit the reader's proposed revision. Binding it makes a separate field guide. A living routine stays in its original edition. The practice replies describe imagined actions. They never execute those actions. A consenting reader can learn a living routine at the meeting.

## The developer workshop

Run from the application directory with the usual Natlang setup. Player saves, classroom exercises and player-written books are separate from trusted developer exercises. The local profile runs without escalation. Astra is required for the strategist and the separate spoken review.

| Command after `node workshop.mjs` | What it does |
| --- | --- |
| `inventory` | List the registered training cases and reusable cognitive functions. |
| `world` | Run sixteen fictional histories through real transfers, watch deadlines, private recollection and reports. Inspect one full timeline. |
| `compile` | Build all speech editions in memory. |
| `assess` | Run the seventeen public capability exercises on the local model. |
| `record direct` and `record attested` | Save original practice trials and metered usage. Reruns verify existing trials. |
| `compare attested` | Replay both editions offline, list changed checks and compare cost and paired outcomes by source family. |
| `inspect attested ID` | Verify and print the question, expected outcome, stages and actual words. |
| `resume direct ID 0` | Keep the prefix and resample from the first stage. |
| `replace direct ID 0 -1` | On a loan lookup, substitute an unresolved reference and run the rest afresh. Values are JSON. |
| `audit attested ID` | Ask Astra to review the recorded reply without the answer key. Omit the case ID for the entire recorded practice set. |
| `next` | Run one budgeted, predicted experiment through the registered editions. Inspect the resulting comparisons and curriculum. Repeat to continue. |

Use `deliberate` to try an extra commitment decision and `scoped` to score each possible title on the loan subset. The default `attested` edition narrows factual loan replies to supported statements. Free conversation remains generative. Compare the spoken words as well as action, lookup and register. A passing check for the decision to stay put says nothing about whether a speaker invented yesterday's events.

The workshop keeps private recordings under `.save/trials` and aggregate investigation receipts under `.save/studies`. Set `GREYVALE_RECORDINGS` to a new private directory for a fresh repeat of both editions. A changed program or model requires matching new recordings. A rejected substitution needs a valid stage index and result contract. A changed branch needs a fresh recording. Workshop commands use practice inputs only. The adaptation campaign has a separate confirmation step.

### What the first workshop found

The [development receipt](practice-20261214.json) records the local LFM3 configuration, model and tokenizer fingerprints, paired measurements and public diagnostic outcomes. The run used the working tree while these changes were being developed.

| Edition | Practice passes | Local calls | Input tokens | Output tokens |
| --- | ---: | ---: | ---: | ---: |
| Direct | 16 / 17 | 30 | 16,845 | 644 |
| Attested | 17 / 17 | 21 | 10,659 | 380 |

Five source groups contributed seventeen cases. The paired change was 5.9 percentage points with a group bootstrap interval from zero to 33.3 points. One lookup recovered and no measured gate regressed. Neither path was charged a known dollar price. Timing includes shared-machine load. These scores cover the action label, debt lookup and basic register. In free conversation Alda still claimed a walk happened yesterday when only a promise was established. The independent spoken audit must check that separately.

Earlier probes isolated two different failures. Replacing a wrong intention changed Fen's spoken invitation into a promise to wait. Removing a mismatched reference from Nell's input corrected the stored debtor but left an invented merchant in her answer. This is why factual loan replies now draw names and settlement directly from the selected account. The cost is narrower expression for loan testimony. An indirect nickname can still require clarification.

The model answered ten of seventeen standalone cognitive exercises correctly. Failures covered a paraphrased reference, a three-person exchange, an event cutoff, hearsay, an exception, the origin of a report and unnecessary clarification. The public diagnostics and campaign cases have different scoring contracts. Neither establishes transfer to unseen families.

### Would a different fact change the character's mind?

[The public exercises](cognitive-cases.mjs) cover nine language abilities and six decisions at Greykeep.
A copied report and a second independent witness ought to produce different choices. Swapping the
two answers on the page ought to preserve the choice. The report checks both requirements and
replays private speech through the valley's hearing rules. It never advances a save.

Run `npm test` here for offline checks. To measure a configured local model, use the same local
profile throughout, from this directory. Follow the repository's memory ledger rules on shared hosts.
Keep separate output directories for different checkpoints.

```bash
set -e
out=$(mktemp -d)
echo "$out"
node cognitive-probe.mjs > "$out/direct.jsonl"
for mode in assist actors inline; do
  node cognitive-probe.mjs "--$mode" > "$out/$mode.jsonl"
done
node cognitive-report.mjs "$out"/{direct,assist,actors,inline}.jsonl > "$out/report.json"
```

The first run measures the shared functions, including direct decision scores with the labels in
both orders. The second uses names for people and the existing time filter for events. The last
two use the actor's question with facts either in a separate field or in the question itself.
A failed call produces a row and a nonzero exit. Keep the failed file. Complete the other modes
and include the failures in the report. An interrupted or incompatible set cannot be scored.
These public exercises are for development only. The [training proposal](../../plans/neuralese/COGNITIVE_TRAINING_SPEC.md)
explains how to check transfer on independent material.
