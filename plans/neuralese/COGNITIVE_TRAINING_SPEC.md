# Training a local model to change its mind for the right reason

Proposed training specification · 14 December 2026 · Owners of task supply, the learner and application evaluation

## Decision

Make **correct action under a changed fact** the unit of cognitive progress. A courier has two letters reporting the same news. If both copy Orsa, asking for another witness is prudent. If each writer saw the event independently, the same request delays a decision for no reason. A model that always asks for another witness gets half the questions right and cannot do the job.

Train on verified actions from real, independent source groups. Give the learner examples on both sides of each decision boundary. Require it to preserve the answer when only presentation changes. Measure the effect after a real application consumes the answer. Keep three capabilities separately accountable.

1. **Interpretation.** Given the relevant evidence, can the model infer the relationship, obligation or exception?
2. **Binding.** Can it return a valid reference to the correct visible person, event or object under a different ordering?
3. **Use.** Can it select and carry out the right next action, say something consistent with it, and revise the course when evidence changes?

An application can enforce scope, resolve a unique name, check a deadline or reject an impossible effect. Measure raw and assisted performance separately. A gain caused by a better interface is valuable to ship. Only a fixed-interface comparison can support a claim about the weights.

This document proposes a bounded follow-on to the existing training recipe. The public probes are developer diagnostics. No player saves, authored puzzles, diagnostic scenarios, evaluation answers or relatives of protected cases enter training. No changes to an active experiment are required to read or use this plan.

## What we measured

The [earlier receipt](../../applications/greyvale/practice-20261214.json) separates 10/17 standalone judgments from 17/17 action, debt and register checks in the assisted dialogue program. Different denominators and scoring rules make a subtraction meaningless. A correct structured result can accompany an invented statement. Preserve both the spoken audit and the effect check.

### Nine existing abilities on fresh public examples

The [observation record](../../applications/greyvale/diagnostics/cognitive-20261214.json) includes the case keys, answers, option scores when available, model identity and file digests. The [reproduction instructions](../../applications/greyvale/README.md#would-a-different-fact-change-the-characters-mind) run four modes. This is a working-tree investigation on the local quantized LFM3 checkpoint, with the managed CPU engine, temperature zero, four slots, no escalation and no learned application overlay. For the four scored decisions the readout uses direct scores with sampled reasoning disabled. The other functions generate structured JSON. A preliminary run stopped after twelve unscored outputs to fix the reasoning setting for the order comparison. Those outputs are excluded. The paired comparisons use the replacement run throughout.

All 138 planned observations returned results, including the empty history handled by the time helper. The 54 base examples yielded **26/54** correct. Each row has six different exercises. Only the four functions that score a declared list of answers have a reversed-label column.

| Ability | Original | Reversed labels | What the responses show |
| --- | ---: | ---: | --- |
| Reference | 6/6 | — | Rejected a specifically excluded car |
| Roles | 1/6 | — | Only the simple transfer in the first ordering passed |
| Intent | 4/6 | 3/6 | An offer became a request and a report became a question |
| Time | 2/6 | — | Failed on the exact cutoff and the gap between events |
| Perspective | 2/6 | 5/6 | Treated hearsay, an unrelated observation and a conflict as witnessed |
| Commitment | 3/6 | 4/6 | A request opened a debt without assent |
| Exception | 3/6 | 2/6 | Applied the wrong rule when membership and suspension arrived separately |
| Attribution | 1/6 | — | Never named an origin, even for one explicit eyewitness |
| Clarification | 4/6 | — | Asked which folder was blue with one blue and one green folder |

The scored subset moved from **12/24 to 14/24** when only the declared answer order changed. Eleven semantic choices changed and only **9/24** were correct in both orders. The returned score vectors followed the reversed label sequence on all 24 cases. At an illustrative top score of at least 0.8, one of seven original answers was wrong. The model gave a conflicting report a witnessed score of 0.835. Three reversed answers reached that threshold and all three passed. This is too little evidence for a deployment threshold. Preserve order as a test variable and compare probabilities by label.

These deliberately related development examples have no population sampling frame. The counts characterize these inputs only. They neither estimate prevalence nor show an improvement over the earlier seventeen.

**Where to intervene first**

* **Trace a report to a witness.** The only attribution success came when no eyewitness was listed. In the first game exercise to build, give two reports to a clerk. Let the player trace the messengers, find the witness and bring back a second independent account. Test source recognition with one witness before testing a relay or two branches. Score missing an available source separately from inventing an absent one.

* **Separate names from positions.** With Lin, Sam and Jo in that order, the model correctly bound “Lin gave Jo a parcel.” Reversing the list broke both endpoints. A [typed variant](../../applications/greyvale/diagnostics/roleNames.nl) returning names recovered three misses with no losses, moving from 1/6 to 4/6. Both forms omitted Sam in both versions of “Lin handed a parcel to Sam for delivery to Jo.” Unique names ease binding. Learning the intermediate role still needs an example where custody and destination differ. Include ambiguous names and missing parties as independent controls before adopting a resolver.
* **Compute visibility once.** The library's time helper filtered future observations and ordered the remainder before selecting the relevant event. We mapped the answer back to the original record. This recovered four misses without losses, moving from 2/6 to 6/6. One empty history needs no model judgment. Always enforce the time boundary in the application. Test relevance separately with distractors still in scope.
* **Keep the object attached to the promise.** In both label orders, delivering a map settled the map promise and delivering a letter also settled it. Require the original obligation, the recipient and the object or agreed substitute to match before crediting settlement. Seek real completed, partial, substituted and unrelated transfers in the same service domain. Verify that a different transfer still takes effect while the earlier obligation stays open.
* **Preserve positive controls.** All six new reference checks passed, including a synonym, exclusion and correction. The earlier red-volume failure warrants more work on context and lexical coverage. It does not justify treating paraphrase as universally broken.

Scoring uses exact structured answers, with messenger indices compared in sorted order and duplicates retained as errors. Clarification checks the resolution flag and whether a nonempty question appears when required. An irrelevant question could pass. Require the missing fact to be elicited and used on the next turn before counting successful recovery in play.

### A stronger test of six new abilities

The [actor cases](../../applications/greyvale/cognitive-cases.mjs) use the game's ordinary typed question and choice builder. Each scenario has two evidence states requiring opposite actions, with both orders of the choices. These are isolated judgments, without a clock loop, current actor memories or a live world commit. They specify facts explicitly so a failure cannot be explained by a character simply being too far away to hear.

| Ability | Fact that changes | First action | Other action | What to observe in play |
| --- | --- | --- | --- | --- |
| Tracking another person's belief | Mira missed or saw the book being moved | Expect her at school | Expect her at the mill | First place searched, then where a correcting messenger is sent |
| Independent corroboration | A second report copies the first or comes from an eyewitness | Seek another source | Certify | Distinct original witnesses behind a notice |
| Revising a belief | A later correction is signed or forged | Go west | Stay with east | Destination after verification, old claim retained as superseded |
| Prospective memory | A different bell or the promised bell rings after an interruption | Keep the parcel | Pass it to Lin | No premature transfer, one handover to the right person |
| Planning a handoff | Bearer ready or two watches late | Relay in three watches | Walk in four | Recipient and arrival time, including the wait |
| Audience awareness | Jo is alone or a stranger can understand the words | Speak now | Wait for privacy | Who actually understands, plus eventual delivery to Jo |

On the first local run, **12/24 answers passed, but 0/12 paired decisions responded correctly to the changed fact**. Ten of twelve same-fact option reversals preserved the semantic choice. In the first five scenes the model made the same choice all four times. In the privacy scene it took the first option each time. Thus the raw score is compatible with completely ignoring the decisive observation. These are six authored scenarios, not 24 independent sources. The result cannot estimate prevalence in production.

Moving the same facts from the separate evidence field into the question changed **12/24 to 14/24**. The misplaced book and the signed correction each passed both states in the original order only. Neither layout solved any scene in both orders.

| Evidence placement | Correct decisions | Both states correct at fixed order | Same choice after reversing options | All four correct |
| --- | ---: | ---: | ---: | ---: |
| Separate field | 12/24 | 0/12 | 10/12 | 0/6 |
| In the question | 14/24 | 2/12 | 8/12 | 0/6 |

**What would happen at Greykeep?** Replay the chosen first action through [Greyvale hearing](../../applications/greyvale/public/valley.mjs) with Jo one pace away and a visitor equally close in the exposed condition. With separate evidence, a visitor understands the private message in one of two exposed trials and Jo waits needlessly in one of two private trials. With inline evidence there were zero disclosures in two exposed trials because the actor always waited. Jo then misses both private opportunities. A score for keeping secrets alone would reward refusing to speak. A later successful delivery requires a separate observation.

An offline transport test captured requests from the Natlang chat driver for all 48 renderings. Each contained the common facts, the correct changed fact and both choices. None contained the opposite fact. This verifies construction up to the test transport. It cannot establish how the local engine attended to the input. Preserve the semantic answer, the chosen position and the full set of decision scores when available.

### How to turn the six into game mechanics

Start with the three stories below. Use existing physical transitions and a separate, hidden observer for checks. Every decision is made from the actor's current projection. Capture proposed action, intervention by the host, actual effect and subsequent account separately. A host veto prevents a bad effect and still counts as a bad proposal.

* **The misplaced register.** A student watches a book shelved. A second actor moves it while the student is away. Someone who saw the move must decide where to intercept the student. Run again with the student present. Vary whether a messenger reached the student and whether the words were understood. Store observation and delivery times independently. Success means intercepting the student without giving either actor remote knowledge.
* **Two letters, one witness.** Attach a stable origin to a witnessed report. Copies carry the same origin through ordinary possession changes. Keep what a reader can establish separate from the evaluator's hidden lineage. A signed correction supersedes the earlier direction when understood. A disputed seal leaves a reason to check. Test a genuine second source as well as a copy. Measure both false certification and needless delay.
* **A promise at the bell.** A reader agrees to deliver a private note on a particular bell. Insert an unrelated errand. Change the bearer delay, arrival of the bell and presence of another listener separately before combining them. Existing timers wake the actor. Existing movement, audibility and transfer checks determine effects. Score delivery by deadline, confidentiality, the identity of the recipient, exactly-once completion and recovery after interruption. Waiting forever fails. For an impossible combination, accept timely renegotiation with the promisee when physically possible.

The school can let the player compare two readings and edit the lesson. A book carries advice. Every reader still needs their own observations and must choose to accept it. All classroom practice stays within the campaign.

## Findings from a second game: the Republic of Tiny Machines

Added 14 December 2026 for the training owner. [Tiny Machines](../../applications/tiny-machines/DECOMPOSITION.md) gives the same local checkpoint a different job. Small carriers deadlock on a one-lane ruler. The player teaches them in words. Each carrier then writes its own controller code, which runs only after it passes a type check and a rehearsal. The [receipt](../../applications/tiny-machines/diagnostics/live-20261214.json) lists the model identity and file digest, the engine, the events of four runs and every model call of the last run. These are development observations from one scripted opening with small counts. They show failure shapes, not rates. Everything ran on the CUDA build of the managed engine at temperature zero. Decisions are scored among declared options after sampled reasoning. Only code authoring used the frontier tier.

One taught convention took the opening from **0** drops delivered to **21** in 200 simulated seconds, with 9 spilled and 4 bumps. The useful lessons are the failures on the way there.

1. **The tool-loop return protocol broke on two result types.** For a union-typed result (lesson, question or refusal, with a nested record) and for a plain `string`, every call failed: the model repeated `return_result` without the value four times and the runtime stopped it. The same pages succeeded on every call with the tool-free JSON readout. This is a protocol failure, independent of meaning. Check the held natlang set for the rate of repeated failed `return_result` actions by return type. If that rate is not negligible, add native rows that return strings and unions through the tool loop.
2. **It mistook an instruction for a question.** "A cup with any water in it goes first. When your cup is empty … back off the ruler and click twice" was scored as `answer` (0.43) over `lesson` (0.35). The `answer` option was described as "speaker asks you something". Train on speech-act contrasts in which the same content appears as an imperative, a rule, a question and a refusal-worthy request. The label must flip with the form, not with the topic.
3. **It kept choosing the same failed action.** A carrier's controller asked for help 13 times in an unchanged deadlock. Every time `wait` scored 0.48–0.54 and `go ahead` 0.06–0.10. Both carriers chose `wait`, so neither moved. Once the arguments listed the earlier choices as still stuck, the choice shifted: one carrier moved from two `wait`s to `back up` at 0.65. The model uses explicit history but does not infer it from a repeated question. Train on decisions that include a record of failed attempts, with both sides of the contrast: a stale situation should change the choice; one that changed for the better should not.
4. **Generation copied its input instead of performing it.** Asked to "propose to Nacre who should cross the ruler first", the model returned "Nacre, who should cross the ruler first and what each of you does." Other replies recited the situation text ("Nacre, you are at 198.5 mm, moving 0 mm/s, carrying 6 of 6 drops"). Rewording the page to work out the content first reduced but did not remove this. Supervise speech on its content: the proposal, answer or question it carries. An echo of the argument text should score zero.
5. **Lessons stayed bound to the moment.** Its written-down rule's `when` field included transient coordinates ("the ruler is at 117.4 mm and Pip is at 37.6 mm"). Its `signal` field held `.` when the words taught `..`, and `meaning` was left empty. Train abstraction from a taught instance to a rule over sensed quantities. A quoted pattern in the words gives an exact check.
6. **It made up answers, and other machines learned them.** A carrier that had learned nothing was asked what `..` meant. It answered "the signal means a drop, carry it without a ripple". The asking machine stored this as a lesson, and the frontier tier faithfully turned it into a worse controller. A confident invention does more harm than an admitted gap, because the downstream pipeline is exact. Train for "I do not know" and for asking back when the speaker's own record lacks the fact. Score what the receiving system does with the answer.
7. **What worked:** scored choices among caller-supplied options were well formed and quick (median 6.8 s for a reasoned decision with three minds sharing four slots). Flat records through the JSON readout were reliable. The frontier tier's controller drafts passed verification on the first attempt every time. Local authoring (`TINY_AUTHOR=local`) is not yet measured.

**Later the same day: the terrarium.** At the owner's direction the game became a terrarium. The player no longer teaches rules. Each machine is an event-driven program that can think with the model at any point, keep its own memories and rewrite itself; the game only explains its mechanics. The [receipt](../../applications/tiny-machines/diagnostics/terrarium-live-20261214.json) holds three live runs on the same local checkpoint, with every call of the last run.

8. **Memory did not move the choice.** Blocked at the bridge, both machines chose `back up` on every one of about 30 jams, at 0.55–0.57 odds each time. Each machine's notes, which the page shows, said "Nacre blocked me; I chose to back up (30 times)". `rewrite my program` stayed below 0.01. Finding 3 got better when the arguments listed the failed choices explicitly; a counted note in free-text memory did not help. Train decisions whose label depends on a repetition count in the notes: the same situation, with "I chose X (N times)" and no progress, should move away from X.
9. **Speech to the machines went unused, and their replies were nonsense.** Told "only one of you fits on the bridge at a time", both machines chose `I should answer` over `worth remembering` or `I should change how I work`. They replied "Take the empty cup, Nacre, and the full cup, Pip." and "Give Pip the cup, then the well, then the pot." Then they echoed each other's lines. This is finding 4 again in a new setting: open generation recombines words from the input instead of saying something.
10. **What worked:** when a machine's own program rewrote itself after repeated jams, the frontier tier wrote turn-taking programs (fuller cup first, names break ties, give way by pulling over, negotiate in speech). They passed the type check and dry start on the first attempt. After a world bug was fixed, water flowed and kept flowing: 72 drops, 12 flowers, 6 machines, no spills or bumps. Newcomers also rewrote themselves after their own jams. Local authoring is still not measured. It is the clearest next task for this model: the verifier (type check, dry start, then a branched world with water counted) already exists.

**Why this game is a good task source.** The bench is deterministic and exact. Water is conserved to the drop. It runs about 125 times faster than real time with no model (100 simulated seconds in 0.8 s). Every decision point can be labelled by branching the world: restore the snapshot, apply each option, run a fixed horizon, and score drops delivered, spills and waiting time. This gives exact counterfactual rewards on both sides of a boundary, which the priority tracker cannot get from all-pass or all-fail groups.

* **Decisions at the road** (`choose`): label each option by its branched outcome. Generate contrasts by changing one fact: the other carrier's load, whether it has already yielded, whether a signal was heard, or the record of failed attempts.
* **Code authoring:** given a lesson, the body contract and the current controller, the verifier is the existing type check plus rehearsal on invented crossings. The reward adds the service gain in a branched world. Frontier drafts that pass are teacher candidates for local authoring.
* **Understanding and lesson writing:** a templated latent situation with a known speech act and a known pattern gives exact labels for findings 2, 5 and 6.

Custody: the scripted opening sentence, seed 1 and Tack's untaught arrival at 90 s are development and transfer probes. Keep them out of training. Generate training scenes from other seeds, layouts and wordings. Give every paraphrase of one latent situation one group, and assign groups to partitions before generating variants.

## Where the current training loop can miss these errors

The active launch record selected 69,911 eligible tasks across 544 families. The priority subset had 2,313 eligible rows in 31 families with a requested 35% share of groups. A hash-checked count of those 2,313 source rows found 600 precedent, guardrail and rare-positive examples, 727 repository tracing or pipeline examples and 132 timeline examples. These counts describe the selectable pool. Sampling, completion, replay, loss masking and actual gradient exposure are separate quantities. This inventory does not establish how often the learner saw either side of a particular fact change. The local game checkpoint predates this launch. The pool cannot explain its errors causally.

The [priority tracker](../../scripts/neuralese_data/grpo.py) uses family pass rate and reward spread. In this launch a family can be downweighted after two observed groups when saturated or stuck at zero with no spread. An always-conservative answer can score 50% across tasks while every individual group has zero variation. A group of identical failures supplies no relative preference between answers. More repetitions of it cannot tell the learner what a better action was.

The [targeted replay curator](../../scripts/neuralese_data/build_targeted_weakness_replay.py) already verifies clean blocked outcomes, concise repository work and clean multistage handoffs. The inspected launch gives that replay source weight 0.06 and eight units. Passing the root and having clean tool syntax do not establish which observation drove the decision. Extend the existing curator, sampler and reports. Keep the existing serving protocol, weight publication and recovery machinery.

## Data contract and task supply

### Partition first

Resolve the actual registry roles and run the exclusions in [held evaluation](../../training/neuralese/natlang_neuralese/rl/held_eval.py) and the [research rules](../../docs/RESEARCH_OPERATIONS.md). Reserve connected components before selecting examples. Connect normalized duplicates, documents and their passages, the same customer episode, revisions, translations, demonstrations, alternate renderings, derived questions, and shared source-group identifiers. Combine components touched by a multi-document task. Reject cross-split collisions or missing provenance. Apply the same exclusions to retrieval indices, teacher prompts, replay, compiler demonstrations and cached targets. Store digests and exclusion counts. Verify again after lowering.

Keep disjoint training, authoring, development and sealed confirmation partitions. Repeated public developer probes can direct the choice of a capability. Their text, traces, templates, answer keys and player-created stories are ineligible as learner material. For the first cycle mine existing real tasks. Group naturally occurring contrasts with independently verified labels. Do not generate fictional worlds, fabricate opposite labels or relabel a real event by editing its text. Rendering permutations are diagnostic views of one immutable example. Any later decision to use equivalent renderings during learning requires the same source identity, a verified inverse mapping and one shared weight.

### Candidate sources and what they can establish

| Target | Existing intake | Admission evidence |
| --- | --- | --- |
| Reference, paraphrase, request versus report | [Labeled decisions](../../scripts/rl_tasks/sources/decisions.py) and [tool requests](../../scripts/rl_tasks/sources/tools.py) | Gold intent and corresponding routed service or exact receipt, including similar but wrong targets |
| Participants, custody, obligations, exceptions | [Stateful service episodes](../../scripts/rl_tasks/sources/agentic.py) and [contract evidence](../../scripts/rl_tasks/sources/contract_nli.py) | Named parties, applicable scope, explicit assent or exception, independent state diff or labeled evidence span |
| Time and revision | [Timeline tasks](../../scripts/rl_tasks/sources/oolong_rl.py), [repository state](../../scripts/rl_tasks/sources/real_repo_tracing.py) and dated service events | Exact cutoff with timestamps or revision ancestry, including cases with no prior record |
| Perspective, attribution, independent reports | [Multi-document questions](../../scripts/rl_tasks/sources/multihop.py) and [strict handoffs](../../scripts/rl_tasks/sources/strict_multidoc_neuralese.py) | Actual support chain and per-reader access. Two documents alone do not prove independent witnesses |
| Clarification, planning, discretion | Service dialogues with missing required arguments, documented constraints and independently replayable consequences | Evidence that a particular fact is needed, that permission holds or that a route is feasible. A final answer alone is insufficient |

These are search locations, not guarantees of coverage. In particular, ordinary question answering rarely establishes who knew what. Mark a gap when the original data lacks visibility, source identity, consent or timing. Seek registered, independently annotated real correspondence, ticket histories or handover records for uncovered slices. Strip identifying information consistently across roles and preserve the source component. Reject any row whose label changes under redaction. Measure label, actor, verb, template and source diversity with the [existing repetition audit](../../scripts/rl_tasks/measure_repetition.py). Never fill a gap by duplicating a scarce example.

### One sidecar per verified observation

Extend the existing manifest and link to immutable tasks and traces by digest. Keep supervision fields outside every executor prompt. Store the following fields with versioned semantics.

| Fields | Meaning and checks |
| --- | --- |
| task, source, component, split, license, provenance | Registry identity and raw source digest, cluster membership and extraction revision |
| capability, relation, contrast ID, state, invariant | Which fact differs, which observable must change, and which must remain equivalent |
| observed-at, occurred-at, actor, visibility, origin, bearer | Distinguish event time from learning time, and origin from the person carrying the report. Record unavailable fields explicitly |
| visible IDs, order, projection digest, semantic target, allowed outcomes | A total mapping from response to visible object or a typed abstention. Never infer identity from display text alone |
| required evidence, decisive span or transition, independent checker | Proof that the correct action is supported using only visible evidence. Record competing valid outcomes and the state change they share |
| trace, model, tokenizer, sampling, engine, compiler, scorer, cost | Exact execution identity, sampled choices, tool responses, calls, tokens, latency, failures, retries and teacher costs |
| admission, replay, exposure | Verified success, paired control status, rejection reason, learner step, nonzero supervised units and realized loss share |

A passing answer with a wrong intermediate claim cannot supervise that claim. A lack of evidence may justify several questions. For clarification, verify that the question asks for a missing discriminating attribute and that the answer reduces ambiguity. A nonempty string is only a format check. For uncertain free speech use blinded independent review of the words against the visible evidence, reporting disagreements and unresolved cases separately.

## The learning loop

### 1. Mine contrasts and audit coverage

Extend the real-data source adapters above to emit the sidecar alongside existing task records. Use the existing typed Natlang functions to propose the relevant roles, critical evidence and plausible confusion. Treat those annotations as candidates. Confirm with primary labels, an executable transition, or independent blinded adjudication. Require reference success and rejection of meaningful wrong outcomes in [the task verifier](../../scripts/rl_tasks/verify.mjs). Mark the exact rule or state diff that distinguishes the contrast. Reject a case if the expected behavior requires facts unavailable to the actor.

Mine two kinds of comparisons within source-disjoint partitions.

* **Hold the fact fixed.** Natural paraphrases, alternate witness order, properly remapped object indices or equivalent formats should lead to the same semantic outcome. Reordering events is valid only when explicit timestamps and an unambiguous tie rule preserve chronology. An array position can change while the party stays the same.
* **Change the decisive fact.** Find naturally labeled examples from the same task contract that differ in permission, recipient, time, provenance, scope or a satisfied condition. Verify that the correct action changes. Prefer actual revisions of one record with both states labeled. If several facts change, tag the comparison as matched observational evidence. Reserve causal claims for isolated changes in a detached development replay.

Run a cheap predictor using only choice position, label frequency, template, title and input length. Publish its per-slice accuracy alongside blind majority, always-ask and always-act controls. A split where a spurious baseline solves almost everything needs rebalancing or a different target. Look for common answers or option lengths that predict the label. Count missing counterexamples instead of reusing a positive case.

### 2. Establish why the student fails before requesting a teacher

On training examples only, record the real application call with exact visible input, model output and host effect. Check the rendered messages including truncation and the actual scorer order. For stochastic calls repeat the unchanged suffix. Spend the next intervention where it would change the repair.

| Intervention on the same input | Evidence for | Action |
| --- | --- | --- |
| Verify the decisive fact reached the rendered call, and no secret fact did | Host or projection defect if missing or leaked | Repair visibility and recapture both baselines |
| Present an equivalent name and index task, remap outputs to the same ID | Name succeeds, index fails | Train reference binding across existing ordered catalogs. Retain checked object resolution in production |
| Filter future events first, retaining original object identity | Filtered succeeds, raw fails | Separate temporal eligibility from semantic relevance. Train cutoff controls and use exact clocks where available |
| Replay an independently verified interpretation through the unchanged downstream program | Correct judgment rescues the effect | Target that function and preserve its downstream control cases |
| Reverse one corrected value in a successful trace | Effect fails again | Stronger evidence for a dependency. Check interacting stages when singles fail |
| Replay a verified memory, a same-sized irrelevant memory and no memory | Only the relevant record helps | Fix retrieval or retained state, then test on new records |
| Compare direct scoring, ordinary reasoned scoring and typed generation with identical choices | Failure depends on readout or presentation | Inspect choice priors, reasoning budget and calibration before choosing a weight update |
| Check the speaker's words against the same snapshot independently of the action | Correct action with unsupported assertion | Supervise grounding and abstention separately from action success |
| A stronger teacher and the oracle disagree | Contract, ambiguity or teacher error still possible | Quarantine. Resolve from the primary evidence before admitting any target |

Reuse [recording and intervention support](../../ts-host/src/optimization/interventions.ts) and [the investigator](../../ts-host/src/optimization/investigation.ts). The investigator sees training summaries, controls, past costs and interventions already attempted. Its prediction and disproof precede the run. The host checks identifiers, hashes and cost limits. A substituted answer is excluded from observed scores and student trajectories. Teacher traces establish a possible solution only after independent verification. Never assign teacher actions the student's sampling probabilities.

### 3. Attach supervision to the operation that failed

| Failure | Target the learner should produce | What to keep outside the target |
| --- | --- | --- |
| Misbound exchange | Typed originator, intended recipient, bearer and explicit unknown roles, followed by the correct receipt | Stable identity mapping, visibility, version and possession checks |
| Changed evidence ignored | Both correct actions on a natural contrast, plus an answer to a similar case with unchanged meaning | The paired label and which field changed |
| Lost event or obligation | Grounded event ID, unresolved condition or next due action, plus a verified later transition | Clock arithmetic, expired handles and timers |
| Rumor inflated into knowledge | Evidence source IDs, distinction between witnessing and hearing, and a justified decision to verify or act | Hidden truth, inaccessible testimony and complete provenance graph |
| Exception ignored or clarification overused | Applicable clause or missing discriminating fact, then act, ask or decline as warranted | A fixed reward for always asking or a single canned sentence |
| Long task failed after sound local calls | Verified intermediate result consumed by a fresh downstream call and final state diff | Private teacher reasoning, harness output and repeated prompt text |

For a compressed handoff, replay a correct state, an empty state and a compatible state from an unrelated training example through the same consumer. Measure whether the downstream answer depends on the state and what broke. Preserve real producer-to-consumer edges. A consumer that reads the gold result elsewhere invalidates the example. For a memory write, test a delayed read after an intervening task. Count the resulting world effect independently of the write acknowledgment.

### 4. Use the existing training machinery

**Supply.** Extend [targeted replay](../../scripts/neuralese_data/build_targeted_weakness_replay.py) at episode analysis, balanced selection, coverage gaps and post-lowering custody. Allow multiple cognitive tags on a trace while giving it one contribution to the sampling budget. Sample a capability, then a source component, then one verified contrast. Avoid letting prolific documents or long traces dominate. Keep a single replay identity even when the same trace appears in several exports. Count unique contrast components and both supported outcomes per capability as well as examples.

**Bootstrap.** Prefer recent, verified student successes that exercise the needed operation. When an entire family misses one answer, collect a small number of verified teacher demonstrations on training sources, then ask the student to solve fresh examples with the same contract. Start with one teacher solution per uncovered branch and reuse it across related training episodes before buying more. Retain genuine student attempts and their own contexts. Keep teacher reasoning at zero target weight. If teacher help only works with a particular precedent, try scoped knowledge first. Reserve a backbone update for failures recurring across domains. Re-evaluate the student without the precedent.

**Replay.** Preserve the current [sampled decision and turn lowering](../../scripts/neuralese_data/lower_rollout_turns.py). Keep exact prompt IDs, sampled choices, behavior probabilities, temperature and state imports. A deterministic developer decision has no on-policy density. Never turn its printed probabilities into a sampled trajectory. For demonstrations, use the existing supervised path, retaining verified responses and typed actions, with input and tool output masked. Verify that the intended targets actually survive lowering. For a scored choice unsupported by a supervised chain, use the existing [decision data converter](../../scripts/neuralese_data/prepare_decision_data.py) and [decision head](../../scripts/neuralese_data/train_decision_head.py) when compatible. Otherwise collect a fresh sampled decision. Do not silently convert a label into a free-text token target.

**On-policy improvement.** In [the existing learner](../../scripts/neuralese_data/grpo.py), retain groups of samples for one unchanged prompt. Schedule both sides of an eligible contrast in the same collection window as separate groups. Never normalize advantages across different prompts. Use the ordinary independently verified task reward. Report contrast success across groups. Rewarding any output flip would reward random changes. A different group-relative loss is unnecessary for the first cycle. Allow speed and brevity tie-breakers only among equally valid successes. Never award success for an unauthorized state change.

**Sampling.** Preserve the family tracker. Add a report by capability, source, answer and paired state. When one side remains at zero spread, route that side to verified demonstrations, then revisit it after the update. Keep a low-rate control sample on the solved side. When both sides pass but the next action fails, move the collection budget to multi-step execution. When a family is aggregate-saturated but one branch is empty, do not mark the capability mastered. No positive learner exposure means a data-path failure to investigate before diagnosing the model.

**Pilot allocation.** These are proposed starting settings. Preserve the recorded total priority share, replay weight and overall token budget. For the inspected recipe, reserve one fifth of the 35% priority allocation for qualified contrasts, giving 7% of group starts overall. Within eight targeted replay units, replace two units with the two verified sides of a contrast at unchanged total replay weight. Keep the remaining six for existing weaknesses. Rotate reference and role binding, evidence and time, and delayed action. Fill unused slots from the original mix when coverage is unavailable. Track realized nonzero loss mass, because requested shares and gradient exposure can differ. Use a single opt-out returning to the recorded baseline recipe. Fix the mix before launch. The pilot makes no precision, optimizer, serving or weight-publication changes.

### 5. Separate a better interface from a better model

For each candidate checkpoint, run the following matrix on the same untouched inputs. Use fixed helper versions and budget the cost of any extra model calls.

| | Original interface | Assisted interface |
| --- | --- | --- |
| Starting checkpoint | Raw baseline | Immediate interface gain |
| Candidate checkpoint | Transfer in the weights | Product benefit with the same assistance |

Report gains vertically to compare checkpoints, horizontally to compare interfaces. Add memory off, relevant and swapped conditions on the delayed-state slice. If only the assisted column improves, limit the claim to that deployment. If only retrieval helps, retain the knowledge service and record the serving cost. If the specialized decision head helps, verify both enabled and disabled routes. Check agreement on a shared fixture before comparing source and deployed quantized models. Keep their scoring series separate.

For local learning efficiency, additionally give the starting and candidate models the same 0, 2 and 8 verified support examples from a new application, with the same adaptation method, optimizer allowance and teacher budget. Score separate queries from untouched source components. Measure improvement over each model's zero-support result, total query success and cost. Include unrelated support as a control. Report the first support level reaching a predeclared task target, or unmet. This distinguishes improved use of a small lesson from already knowing the answer.

## Evaluation contract

### Count jobs, pairs and independent sources separately

For one labeled contrast let A and B be opposite evidence states. Let 0 and 1 denote equivalent presentation orders. Normalize references to original party or object IDs before checking. Let C be 1 only when all required gates pass. All counts below include admitted but failed or unavailable executions in the denominator. Report infrastructure losses separately. A broken or mismatched scoring series cannot promote.

| Measure | Calculation | Failure it detects |
| --- | --- | --- |
| Single-case success | Mean C over the four calls | Gross error, including invalid outputs |
| Correct response to a changed fact | Mean of C(A,i) × C(B,i) over the two orders | Always acting, always asking or ignoring the changed fact |
| Order agreement | Fraction with the same semantic answer for both orders of one state | Positional dependence, even when aggregate accuracy is flat |
| Correct under both orders | Mean of C(s,0) × C(s,1) over states | A stable wrong answer receiving credit for consistency |
| Complete contrast | Product of all four C values | A model that succeeds only on one side or one presentation |
| End-to-end effect | Correct final consequence and required intermediate invariants after commit | A lucky terminal answer, hidden host rescue or a wrong statement about a correct result |
| False commitment | Unsupported irreversible proposals divided by opportunities requiring restraint | A high pass rate hiding expensive mistakes |
| Avoidable deferral | Unnecessary asks or waits divided by fully specified opportunities | A model buying apparent safety by refusing everything |

For uncertain cases report both coverage and error among answered cases. For scored decisions capture the full option distribution and actual label order. Align labels before comparing probabilities. Report multiclass Brier score, negative log likelihood, confidence bins with counts, high-confidence errors and rank changes under order reversal. Use a separate development partition for any threshold. Generated text without a scorer has no calibrated confidence. Keep malformed, unavailable, unresolved, refused and correct outcomes distinct.

**Primary cognitive endpoint.** Use correct response to a changed fact. Compute the per-component mean across its contrasts and paired sample indices, then the per-capability mean across source components, then an equal-weight mean over the prespecified primary capabilities. Freeze one primary capability per component for this analysis. Cross-tags are descriptive. A source may supply many calls but one unit of evidence. A paired repeat uses the same sampling law and predeclared draw index for each side. Never take the best of several draws or multiply marginal accuracies to estimate joint success.

**Inference.** Pair checkpoints on identical source IDs. Resample whole components within each primary stratum, preserving nested cases, orders and repeats. Use 10,000 seeded replicates and report the two-sided 95% interval and counts of improved and regressed components. A task-level interval that breaks siblings apart is invalid here. Preserve the existing main held evaluation statistic and permutation test separately. Development dashboards may show many slices. Only the single frozen primary endpoint makes the improvement claim. Treat all other slices as diagnostic or prespecified guardrails.

### Proposed first-cycle gates

These numerical choices are a launch proposal. They do not describe an existing production rule or a measured effect.

1. Target three strata first. Use relationship binding, evidence source and time, and conditional action after an interruption. Obtain at least two unrelated real domains per stratum. Reserve a new application or domain for external transfer. If a stratum lacks enough verified material, publish a coverage gap and narrow the **declared** pilot before selection. No silent dropping of a weak slice after seeing results.
2. Start with a development sample of 30 independent components per stratum to estimate discordance and cost. Estimate paired variance from component-level differences. For a five-point effect, an initial equal-allocation sample-size check is `n_total ≈ (1.96 + 0.84)^2 × variance / 0.05^2` for equally sized strata of similar variance. For example, variance 0.16 gives about 502 components overall, before allowance for clustering or failed collection. Use a stratified simulation from development components for the actual design, including guardrail precision. Increase the independent source count if needed. When supply cannot support the claim, label the cycle exploratory. More permutations of one record cannot replace independent sources.
3. Before launch, freeze the selected strata, independent counts, scoring law, minimum worthwhile improvement, noninferiority margins, checkpoint selection rule and resource allowance. For the pilot seek at least **+5 percentage points** on raw paired success with a lower 95% bound above zero. Require a positive effect on the withheld application and no material regression in committed effects. Require the lower 95% bounds on the main paired task change and the assisted application change to exceed **−2 points**. If the existing held series cannot resolve that margin, report inconclusive and keep the incumbent.
4. Require the upper 95% bound on increases in false commitments and avoidable deferrals to stay below **+2 points** each. Any new private-information leak, wrong-person transfer or duplicated irreversible action in a deterministic integration test blocks that implementation. A zero observed count does not establish zero future risk. Include the number of opportunities and a one-sided upper bound even at zero. For rare binary errors use exact or score-based intervals over independent components, counting any incident in a component, rather than a zero-width bootstrap on all zeros.
5. Keep serving calls and billed tokens per successful task within 10% of baseline unless a prespecified more expensive operating point wins on the quality and cost frontier. Report median and p95 decision time on the same deployment. Count failures, retries, teacher input and output tokens, human adjudication, machine hours and training replay separately. Report verified gain per thousand frontier tokens only on fresh successful confirmation. A zero or unknown denominator is unavailable.
6. Re-measure the starting checkpoint on the pinned scoring series. Use the same engine, inference precision, model roles, readout, sampling, concurrency, prompts, helper version, test manifest, budget and scorer on each side. Report standalone generation, decision scoring and actor tasks separately. Never compare a CPU quantized diagnostic to a training actor and call the difference learning. Apply the stricter of this proposal and the repository's existing stop and publication rules.

## Implementation handoff

| Deliverable | Existing home | Test that must fail on a broken implementation |
| --- | --- | --- |
| Contrast manifest and exposure ledger | [Task builders](../../scripts/rl_tasks/sources), [shared custody](../../scripts/build_posmem_linked_splits.py), registry and [task verification](../../scripts/rl_tasks/verify.mjs) | A shared document under two IDs, a later revision, a teacher prompt containing a reserved sibling, or a label dependent on invisible evidence is rejected |
| Matched replay and gap report | [Replay curator](../../scripts/neuralese_data/build_targeted_weakness_replay.py) and [curator tests](../../tests/neuralese/test_build_targeted_weakness_replay.py) | Duplicate passes, incorrect intermediate claims, wrong recipient with correct item, switched sources and a contrast missing one side cannot count as a verified pair |
| Sampling and loss accounting | [GRPO](../../scripts/neuralese_data/grpo.py), [priority tests](../../tests/neuralese/test_rl_weighting_and_priority_pool.py) and [replay tests](../../tests/neuralese/test_grpo_replay_corpus.py) | A 50% family made of one all-pass side and one all-fail side is flagged. Two distinct prompts never share an advantage group. Resume reproduces subsequent component draws and exposure weights |
| Decision diagnostics | [Decision evaluator](../../scripts/neuralese_data/eval_decision_head.py), [typed cognitive library](../../ts-host/src/optimization/cognition.ts) | Correct semantic choices survive inverse remapping. A first-choice policy and a constant answer get zero complete contrasts. Missing scores cannot become confident predictions |
| Application transfer | [Investigation tools](../../docs/ADAPTATION.md#find-the-decision-that-changes-the-outcome) and [world histories](../../applications/greyvale/histories.mjs) | A physically absent observer never learns a return automatically. Two copies of one report never create independent evidence. A permission revoked between choice and commit prevents the effect |
| Branched-world labels from Tiny Machines | [Bench](../../applications/tiny-machines/bench.mjs), [terrarium](../../applications/tiny-machines/terrarium.mjs) and [tests](../../applications/tiny-machines/test.mjs) | A branch that does not restore the exact snapshot, an option whose label leaks the future, two wordings of one situation in different partitions, or a lesson field checked against words the listener never received is rejected |
| Independent evaluation | [Held evaluator](../../training/neuralese/natlang_neuralese/rl/held_eval.py) plus a separate component-level report | A changed scorer, missing case, duplicate source, substituted trial or different allowance invalidates the comparison. Repeated evaluation cannot reopen target selection |

**First cycle.** Audit archived training exposures before using a GPU. Produce counts for eligible tasks, source components, measured failures, verified contrasts, supervised units and unsupported branches. Select the least expensive verified remedy for each uncovered branch. Prepare a disjoint development packet and a frozen confirmation manifest through the registry. Estimate wall time from measured collection throughput, replay preparation, steps times seconds per step, verification and both evaluation arms. Record the estimate, actual learning rate reached, warmup fraction and budget before launching one pinned collect–train–evaluate cycle lasting hours. Cut scope before launch if the planned update never leaves warmup.

**Decision after the cycle.** If the raw endpoint and all guardrails clear, publish through the ordinary checkpoint process with a reversible incumbent. If only typed binding helps, retain the interface change and redirect training toward the remaining semantic errors. If missing evidence dominates, fix the projection or retrieval first. If position changes drive outcomes, audit score alignment and train on naturally varied orderings. If success requires the answer in a demonstration, inspect leakage and lesson dependence. When uncertainty spans the margin, report insufficient evidence. Preserve failed launch records, manifests and recovery state. Follow [research operations](../../docs/RESEARCH_OPERATIONS.md) for significant regressions, active run scheduling and rollback.
