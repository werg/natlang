# AI-as-function data acquisition and reward rubrics

**Proposed · 15 December 2026** · Companion to the AI-as-Function Co-Evolution Plan, sections 3, 4 and 6.

Acquire a recurring job, its real input stream and independent evidence of a good outcome together. The deliverable is an application brief that different agents can implement in NatLang, plus enough unseen work to distinguish the resulting programs. All numbers below are acquisition targets. No source has been credited with an unverified yield.

## 1. What counts

- **One workflow** has a user, an observable decision or effect, a typed application boundary, and a distinct failure mode. Changing the industry name, schema, prompt, source repository or implementation alone earns no additional workflow.
- **One case** is a complete unit of work as seen at decision time. Count a matching query with its candidate set once, a filing with its related tables once, or an entire ordered ticket history once. Count missing matches and legitimate no-action outcomes. Replays, extra fields, retries and author variants add zero cases.
- **One source group** contains all related cases that could give away one another's answers. Resolve links across workflows before splitting, including shared documents, duplicate entities, issue threads, revisions and upstream datasets. Report raw rows, eligible cases, distinct underlying cases across the library, groups, rejected counts by reason and largest group share separately.
- **One implementation** is an independently authored solution. Harvest 3–5 verified, structurally distinct solutions per training workflow under the parent plan, including successful repairs. Cap each workflow's total sampling weight independently of its number of implementations.

## 2. Acquisition targets

| Cumulative milestone | Training workflows | Standing evaluation | Fresh reserve | Minimum eligible cases |
| --- | ---: | ---: | ---: | ---: |
| First working loop | 6 | 2 | 0 | 7,000 |
| Seed library | 20 | 5 | 5 | 25,000 |
| Expanded library | 90 | 15 | 15 | 105,000 |

The [discovery campaign targets](AI_AS_FUNCTION_USE_CASE_MINING.md#campaign-targets-and-measurement) extend beyond these milestones. Aim for 20 verified training workflows from the first campaign and 300–500 or more at scale, plus independent evaluation workflows. At the 1,000-case floor that longer horizon requires 300,000–500,000 training-workflow cases before adding evaluation workflows. These targets carry no assumed conversion rate.

These are workflow-case totals at the floors below. Publish the distinct underlying count alongside them. Use the first six for training and development and the other two for standing evaluation. Reserve fresh confirmation for separate workflows. Keep the four existing [authored suites](../benchmarks/frontier-authored-eval/DECOMPOSITION.md) as diagnostics until each has a qualifying real feed. Their fictional fixtures stay out of training. At 30, cover all six channels with five workflows apiece and at least one held-out workflow per channel. At 120, target 20 per channel across at least 12 independently maintained sources.

| Feed per workflow | Visible development | Executor training | Supervisor reward | Standing evaluation | Fresh confirmation | Total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Training minimum | 40 | 600 | 260 | 100 | 0 | 1,000 |
| Training target | 40 | 3,000 | 1,460 | 500 | 0 | 5,000 |
| Standing workflow | 40 | 0 | 0 | 460 | 0 | 500 |
| Sealed workflow | 40 | 0 | 0 | 0 | 460 | 500 |

These allocations extend the parent plan's pilot ranges. A sealed workflow's brief and development cases open only at promotion. Its author sees only those development cases. Retire the workflow to standing evaluation after opening and replace it before another fresh claim. At the training target the expanded library carries 465,000 workflow-cases.

- Prospect at least three times the desired case count. Pilot 100 real cases per candidate before bulk ingestion. Aim for 50 independent groups per workflow and at least 10 per nonempty split, with no group above 20% of a split. Assign whole groups and overshoot quotas when needed. Never fragment a long stream to meet a quota.
- Target 30 observed examples of each decision-critical rare outcome in each scored pool. If scarce, acquire more groups or mark that claim unsupported. Keep natural prevalence for headline results and report any deliberately enriched challenge sample separately.
- Record a refresh cursor or immutable snapshot plus a second acquisition route. For live sources target 250 additional eligible cases per workflow per quarter. Recheck corrections, duplicates and exposure against every prior release. Reserve later, unrelated groups for future confirmation.

## 3. Require complexity in the work

Classify from the brief and a reference decomposition before seeing model scores. A semantic decision needs interpretation of evidence. Parsing, joins, arithmetic and schema validation alone do not count. The code sizes below illustrate likely solutions. Reward correct simplification and compilation, with no minimum files, calls or tokens in a submitted solution.

| Level | Required behavior | Likely NatLang codebase | First 8 / seed 30 / expanded 120 |
| --- | --- | --- | --- |
| Focused function | Resolve at least one substantive ambiguity among plausible alternatives with an explicit exception or abstention rule | 1–2 typed functions, host adapter and exact validation | 2 / 6 / 24 |
| Composed workflow | At least two dependent judgments, evidence from two sources or fields, an exception path and a cross-field invariant | 3–6 functions across several files, service or lookup, exact reconciliation | 4 / 15 / 60 |
| Application | At least three interacting judgments across records or documents, with persistent state or cross-record constraints and an observable recovery path | 6–12 functions in callable folders, service boundary, state or index, integration checks | 2 / 9 / 36 |

Require at least one, five and eighteen genuinely stateful applications respectively. For each, demonstrate a real sequence where an earlier event changes a later correct decision. Check intermediate effects, final state and replay safety. For all levels, attach two real neighboring cases where one material distinction changes the answer and two where incidental variation leaves it unchanged. Keep related examples together.

## 4. First eight acquisition briefs

These are sourcing hypotheses. A scout must demonstrate the join between raw evidence and answer on actual cases before booking any volume. Start with the first two training briefs in different domains, then fill the remaining slots.

| Role and level | Recurring job and proposed source | What the scorer can verify | Group to isolate |
| --- | --- | --- | --- |
| Train · composed | Reconcile a reported metric to its period, business segment and units from public filing tables | Independently aligned structured filing facts with context and scale, after stripping embedded answer tags | Issuer and amendments |
| Train · focused | Decide whether two messy catalog listings denote the same variant using existing [matching datasets](../benchmarks/entity-matching/DECOMPOSITION.md) | Adjudicated entity pairs, including near variants | Connected product family |
| Train · composed | Route a new issue using repository rules and ownership at filing time | Stable maintainer assignment corroborated by the rule and linked change | Repository family and thread |
| Train · composed | Normalize movie credits and reconcile alternate titles using [SemBench](../benchmarks/sembench-movies/DECOMPOSITION.md) source records | Independently linked credits and title IDs, with IDs removed from inputs | Work and remakes |
| Train · application | Maintain issue queues through reopen, transfer and duplicate events from public tracker histories | Replay observed events under documented rules and compare queue membership, notifications and closure | Project and linked issues |
| Train · application | Maintain a publication index through corrections and withdrawals using publication metadata histories | Independently recorded relations, superseded entries and final active set | Publication lineage |
| Standing · focused | Decide which public procurement notices qualify under a published eligibility rule | Explicit documented criteria and adjudicated examples, excluding discretionary awards | Authority and tender family |
| Standing · composed | Reconcile government register entries across schema revisions | Published crosswalk and independently reconciled canonical release | Publisher and entity lineage |

For the seed library add policy enforcement, consent or eligibility decisions, dirty vendor feeds and multi-event service work until the channel quotas in section 2 are met. Replace infeasible candidates within the same level. Historical behavior alone is a weak label. If the task is to decide what *should* happen, require independent rules or adjudication. Exclude cases whose decisive evidence was unavailable at decision time. Record unresolved disagreements.

## 5. Agent harvesting pipeline

**Start every cycle with [two-way discovery](AI_AS_FUNCTION_USE_CASE_MINING.md#stage-zero-of-every-acquisition-cycle).** Run the [versioned recipe](AI_AS_FUNCTION_SEARCH.json) alongside direct catalog collection. Maintain separate inventories of recurring jobs and real feeds. Match every new or revised entry against the other inventory, including previously blocked leads. Use the first eight briefs as an initial backlog. Pilot calendar maintenance and job alerts alongside the first two source-driven briefs, then admit further pilots continuously. Target at least one independently qualified search discovery per channel by the 30-workflow milestone. Report gaps without relaxing admission.

Review yield every 100 new searches. Rank new matches alongside existing briefs, record the evidence for selection and retain all deferred candidates with the missing evidence and next search. Track both discovery directions through pilot and admission. Reallocate effort using viable matches per reviewer hour while preserving exploration.

Send coordination and adaptation problems in parallel to [games and simulations](AI_AS_FUNCTION_GAMES_AND_SIMULATIONS.md). Bring observed failures back as search terms for real examples. Keep game outcomes separate from feed quotas.

Implement the coordinator as typed NatLang stages with a decomposition first. Use existing services for retrieval, exact joins, hashing, isolated replay and registration. Each stage consumes a frozen artifact and emits a versioned result with evidence or a rejection reason. Resume at the first changed dependency.

1. **Scout** mines real repositories, public decisions and paired raw/structured sources. Produce the user need, source and license provenance, acquisition method, estimated volume, grouping key and ten traceable input/outcome pairs. Reject sources that cannot reconstruct the original input.
2. **Feed builder** pins a snapshot and builds a repeatable, incremental extractor. Separate the as-of input from future outcomes and private identifiers. Deliver the 100-case pilot, join coverage, missingness, class counts, raw-to-case lineage and realistic cost to reach quota.
3. **Task designer** writes a public brief, typed inputs and effects, permitted evidence, service snapshots, exceptions and complexity proof. Identify what a user would consider a costly error. Deliver a reference decomposition and visible fixtures. No answer lookup is available to the app.
4. **Rubric author and independent reviewer** follow section 6. Resolve disagreements against primary evidence. Freeze the public contract and private verifier together before authoring candidate apps.
5. **Curator** expands the feed, deduplicates globally, assigns groups and time windows, and checks prior training, held siblings and [benchmark exclusions](BENCHMARK_SPEC.md#contamination-what-our-own-models-have-already-seen). Reserve whole unseen workflows before authoring. Use separate development siblings for baseline tuning on sealed families.
6. **Independent application authors** see only the training brief, services and visible examples. Log initial attempts, trace investigations, edits, failed runs, final programs and cost. The evaluator alone sees hidden cases. Collect portability examples by rerunning both executors on executor-training cases only.
7. **Admission agent** applies the parent plan's five gates on development/training sources, records scheduling tier and checks quotas. Require deterministic replay, failed dummy baselines, heuristic ≤50%, minimal local ≤65%, frontier ≥80% and exposure checks. Never run candidate screening on fresh confirmation. Return data defects to the builder, ambiguity to the designer and scoring defects to the rubric author.
8. **Publisher** records immutable manifests, source and extractor revisions, split membership, service snapshots, verifier tests, rubric version, program hashes and measured baseline receipts in the [existing registry](../docs/RESEARCH_OPERATIONS.md#research-data-and-storage-operations). Separate admitted data from actual learner exposure. Publish attrition by source, level, class and rejection reason.

## 6. Reward rubric protocol: bounded business freedom + competing-implementation verification

**Give agents wide freedom over what constitutes business success; keep normalization, critical-failure dominance, efficiency incentives, and RL credit assignment strictly under one shared framework.** The rubric is part of the task package. A program author cannot edit its evaluator. Extend the [existing repeat evaluator](../benchmarks/frontier-authored-eval/eval_checkpoint.py) and [training rubrics](../training/neuralese/natlang_neuralese/rl/tinker_rubrics.py) through one versioned two-layer contract.

### Layer boundary: what agents own vs. what the shared framework owns

| Layer | Owner | Allowed freedom / fixed invariants |
| --- | --- | --- |
| **Business layer** (`score_case` + `aggregate_business_score`) | Task rubric agent (audited & frozen before training) | **Wide freedom** to define domain obligations, canonicalization, allowed alternatives, abstention rules, explicit `critical_violation` triggers, and authentic domain aggregation (exact match, pooled macro-F1 / F-beta, cost-weighted utility matrix pricing FP vs. FN vs. valid escalation, cluster/entity F1, or bounded multi-item reconciliation utility). **Hard invariants enforced automatically:** (1) strictly bounded in `[0, 1]` with dummy/constant baselines ≤ 0.25 and perfect reference = 1.0; (2) monotonic (fixing a failure never lowers score; failed core decisions never outscore valid passes/abstentions); (3) **business outcomes only** — never embed token cost, latency, or controller-loop penalties inside the business score; (4) mini-batch safe (finite, no `NaN`/divide-by-zero on 8–24 case RL batches). |
| **Shared framework layer** (harness + `tinker_rubrics.py`) | Shared platform code (zero per-task edits) | Owns identical matched-batch pairing, baseline anchoring, **critical-violation disqualification** (ranking below every eligible attempt and disabling cost bonus while keeping the failed rollout in training), single-applied **silent-failure, anti-loop, and pass-gated serving-cost** terms, competing-implementation / incumbent comparison, and RL credit assignment (episode reward for supervisor, per-case outcome for executor). |

### Author, challenge, and calibrate against competing implementations

1. **Specification:** From the public brief, documented policy, and independently labeled development examples, the rubric author lists each obligation, evidence source, allowed alternatives, canonicalization, tolerance, applicability, critical-violation conditions, and exact check, plus the domain business aggregator. Specify when abstention is correct. Make the business outcome observable without prescribing an implementation.
2. **Independent expected-outcome audit:** A separate agent derives expected outcomes from primary evidence before seeing the proposed scorer. Audit 50 pilot cases including every observed rare outcome category. Resolve every disagreement or quarantine affected cases. If two answers are defensible, encode both or narrow the brief.
3. **Adversarial verifier unit tests:** A challenge agent supplies valid alternatives and deliberately defective outputs on those same inputs (empty results, blanket escalation, plausible wrong units, duplicate effects, omitted difficult rows, and a correct return value paired with a wrong database write). Require valid alternatives to pass, every critical defect to fail, every obligation to have positive and negative tests, and identical replay results.
4. **Competing-implementation rank calibration (agentic reward engineering with executable verification):**
   - Generate **5–7 independently authored competing solutions spanning the quality spectrum** on the visible development brief: (a) a careful reference solution, (b) an independent second strong solution with a different decomposition, (c) 1–2 plausible-but-flawed solutions (missed exception or sloppy tolerance), (d) 1–2 shortcut/reward-hacking solutions (blanket escalation, dev-heuristic memorization, or skipping hard rows), and (e) a weak/minimal baseline.
   - Run all contenders on the same **pilot calibration slice** (25–40 pilot cases outside sealed splits). Have an **independent frontier reviewer** inspect the anonymized actual outcomes, side-effect logs, and business errors—blinded to program names, source code, and rubric scores—and produce a **tiered and pairwise business ranking** (allowing explicit ties only where business outcomes are genuinely equivalent).
   - Check whether the executable rubric reproduces the blinded ranking with **zero strict inversions** across non-tied pairs and 100% agreement on critical-violation disqualifications. For every disagreement, inspect the exact cases causing the flip: strengthen the rubric if it missed a business defect or let a shortcut win; widen canonicalization if it unfairly penalized a valid alternative; record primary-evidence proof if the blinded reviewer misread a case.
   - **Held-out rubric validation:** Before freezing, run **1–2 newly generated competing implementations not seen during rubric repair** through the same blinded outcome check to verify the rubric did not overfit the initial 5–7 programs. Version any later change and rescore baselines.

### Score one execution, then the codebase

Record the case and group, required checks and their results, exact pass, optional bounded `case_utility`, silent wrong answer, valid/invalid escalation, critical violation, crash or timeout, observed effects, sufficient statistics (e.g., confusion counts), and cost. Derive effects from the service log. A correct escalation passes only where permitted by the evidence. A valid-looking wrong answer is silent. Missing output, skipped work and timeouts remain zero-credit failures in the original denominator. A broken evaluator invalidates the paired batch for all contenders and requires replay.

For a stateful stream, score the whole case once. Check every mandatory transition, forbidden effect and final state. A later correction cannot erase an earlier forbidden effect. Preserve event diagnostics for repair. For adaptation, keep order, feedback availability and starting state identical across programs. Never share learned state across splits or competing programs.

- **Executor learning** uses the individual case outcome (`CaseResult`). Retain check-level evidence for diagnosis. Avoid giving each successful sub-field an independent vote on a failed core business outcome.
- **Supervisor learning** compares competing programs on the exact same hidden cases, order, executor, and allowance (including a pinned strong incumbent implementation as a live comparison anchor). Compute the task's frozen `aggregate_business_score` over the full matched batch (for imbalanced classification, compute macro-F1 / F-beta or cost-weighted utility from pooled confusion counts; stratify matched batches or accumulate until supported; never average per-record F1). Report exact success alongside custom business metrics.
- **Training reward** feeds `aggregate_business_score` into the shared framework's reward formula, applying silent-error, loop, and pass-gated cost terms **once**. Any explicit `critical_violation` (duplicate payment, unauthorized state change, security breach) disqualifies the program on that batch—ranking it strictly below every eligible attempt, disabling the cost bonus, and retaining the failed rollout in training. Keep ordinary mistakes graded.
- **Evaluation** reports raw business quality, exact pass rate, critical and silent errors, escalation coverage, timeouts, cost per successful case and latency separately. Average workflows equally within each mode. Report paired uncertainty by resampling workflows and intact source groups, together with denominators. Keep cold and adapting results separate. Small training batches cannot establish rare-error safety.

### Worked example

A reconciliation app must identify the matching invoice, normalize the amount and currency, apply the documented exception policy and write exactly the permitted ledger change. Equivalent formats pass after canonicalization. A missing receipt justifies escalation only when the policy requires it.

On 20 identical cases, program A gets 18 fully correct, silently misstates one amount without committing it and times out once. Its exact score is 0.90 and its silent rate is 0.05. Before cost and other adjustments its supervisor reward is 0.90 − 0.25 × 0.05 = 0.8875. Program B gets 19 correct but posts a duplicate payment. Report 0.95 raw quality and one critical violation. Under the proposed rule B loses the batch. A third program that escalates everything passes only cases actually requiring escalation.

## 7. First delivery decision

For each of the first two training briefs deliver the 100-case pilot, complexity evidence, two independent expected-outcome reviews, tested rubric calibrated against 5–7 competing solutions plus 1–2 held-out unseen solutions with zero unresolved rank inversions, baseline comparison and demonstrated path to 1,000 cases. Expand only when the feed and scorer both work. The next deliverable is the eight-workflow library with frozen receipts and a replenishment report.

### Checking a training workflow

The [admission command](../scripts/ai_as_function_admission.py) reads a JSON summary with `--spec`. Include `workflow_id`, `splits`, `oracle_deterministic`, `dummy_score`, `heuristic_score`, `minimal_local_score`, `frontier_val_score`, `val_batch_seconds` and `rank_evidence`. Supply case ID, source group and the decision-time text for overlap checking on every row. The four training split names are `dev_pool`, `student_train`, `ctrl_val_pool` and `confirm`. Keep sealed workflows outside this command.

For `rank_evidence`, supply `rubric_scores` and `blinded_tiers` keyed by the same anonymous program names, `held_out_names` for newly evaluated programs and two independent maps of critical violations, `rubric_critical` and `blinded_critical`. Empty maps explicitly declare no critical violations. Higher tiers mean better outcomes. Store the underlying evaluation receipts alongside the summary. The command checks the supplied measurements and the registered exclusions. It does not execute competing programs or certify the provenance of the measurements.
