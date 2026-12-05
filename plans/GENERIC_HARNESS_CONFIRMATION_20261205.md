# Frozen author-to-LFM confirmation: full 104-source-group protocol

Series date: 2026-12-05. Status: amended preregistration prepared for commit; confirmation remains locked. This plan authorizes no data materialization or model call by itself. The amendment adds a deterministic timing-only fallback to the already declared primary two arms, always on all 104 groups. The earlier proposal, template and integrity record are preserved byte-for-byte in a private archive.

## Question and primary comparison

Does the instant NatLang workflow improve exact document success over the flat scored workflow when both execute the **same frozen instruction produced by trained Inkling**, on the same frozen stock LFM3 executor?

The single primary contrast is `trained-author-natlang0` minus `trained-author-flat` on exact document success across **all 104 confirmation source groups**. The two base-author arms, clause accuracy, disposition accuracy, author effects, costs, and latency are secondary. Only the predeclared timing rule below may omit the two secondary base-author arms. No development outcome may select a prompt, author, arm, policy, subset, metric, direction, or new hypothesis for this confirmation.

This registration was prepared before development outcomes were viewed by its author. The benchmark coordinator separately reported that no v2 development cell had yet been dispatched or graded, and no confirmation had been materialized or opened by that coordinator, and reconfirmed that state immediately before this timing-only amendment. Record the registration commit and the exposure cutoff in the private launch receipt. A failure to preserve that cutoff must be disclosed; do not describe an outcome-informed revision as this preregistration.

## Frozen execution and authors

Execution code remains pinned to `d6906d2fffab5e2ed6bf94fc1989f91c6481c405`. Committing this plan does not change the execution pin. Use the existing pinned Node runtime, coordinator, workers, scoring bridge, renderer, dependency manifest, and grading implementation. No source change, prompt correction, new sample, reasoning mode, or scoring variant is introduced into this series.

The executor is the already running stock `LiquidAI/LFM3-1.7B`, snapshot `40ebe0aa6662c9d40389c2f5d565b6a2c6aebacd`, BF16 with no quantization. Its recorded weights SHA256 is `135922caef64e81e52af88ede8b7c3ddaa9d6da220a9737fb3065275dbfb4330`. The existing SGLang server commit is `17e3458c2e16da9db31016441caf2f34045b9268`, with runtime Python tree SHA256 `b536283758d618d87f00d8856188f941527562267a3ee354088f9f93d6a578b1`. Verify the original serving receipt and process before launch. Do not use a changing training actor, replace weights, restart the GPU server, or extend its original lifetime.

The frozen author artifacts were each obtained by one successful, support-only author call with a 4096-token cap. They are reused without editing or further author calls:

| Author | Frozen instruction SHA256 |
|---|---|
| Base Inkling | `31ffffbb3b8d2a1acaf3797ea2332ee03d38f24d8fd571c113d2ae412fd7a4ad` |
| Trained Inkling, RL step 300 | `35fb4d506e6d11e97d9cd549a5c4a74df9cb60c22051e4fe183adba502664d92` |

The trained author is the frozen step-300 sampler identified by its private author manifest and the instruction hash above; its checkpoint URI and account routing remain outside Git. The author base was the fixed serving session of `thinkingmachines/Inkling-2-Mini:peft:65536:free`; that base model ID is provider-managed. Author manifests and response/usage receipts retain these qualifications.

The eligible four arms and their fixed within-document order are:

1. `base-author-flat`: base instruction, `flat-scored`.
2. `base-author-natlang`: base instruction, `natlang-finite`, `decision_samples=0`.
3. `trained-author-flat`: trained instruction, `flat-scored`.
4. `trained-author-natlang0`: trained instruction, `natlang-finite`, `decision_samples=0`.

The preferred `all-four` branch runs all four entries. The fallback `primary-only` branch runs entries 3 and 4, preserving their original order: trained-author flat, then trained-author NatLang0. Both branches retain the same registered primary contrast. Select exactly one branch before opening confirmation inputs/gold; do not add the omitted secondary arms later.

Both workflows make the same six three-option decisions, ordinarily **18 native scoring forwards per document**. The NatLang arms request no generated executor reasoning. The flat arm is also genuinely scored; it is not a one-call generation control. Policy application remains the existing deterministic helper. The author instruction, complete document, hypotheses, policy, permitted output values, and real scoring capability are fixed for the corresponding pair.

## Confirmation population and locked-data boundary

Use all **104 documents from 104 distinct source groups**, in the original immutable confirmation order, with one repetition. The preferred four-arm branch has **416 quality cells**; the timing-only primary branch has **208 quality cells**. Both contain all 104 primary pairs. No case is excluded because of difficulty, length, model failure, time, or a previous result. There is no prefix-only or selected-subset headline.

Metadata verification, without opening confirmation case rows or gold, established:

- Source split manifest SHA256: `5ba8f85f6f50e4b02d104307c71ea0c199bd3cd1bc85931a81cd34e4d9313b37`.
- Recorded confirmation case-file SHA256: `84ce9f0deca5a69f4ff18615325da66bd5533edd982f5b3f0d9732eca03633ad`.
- Ordered confirmation IDs SHA256: `1cb26bca392be15b7092dd537182402981b208b0598c0ec5a6fdf5c4b0f5a927`, over UTF-8 compact JSON with sorted object keys and `ensure_ascii=False`.
- Counts: 25 support, 50 development, 104 confirmation; the three source-group sets are disjoint. The pilots use the already selected first support document and first eight development groups.

Do not rebuild or resample the source split. After this protocol is committed and root explicitly releases confirmation, the pinned `scripts/benchmark_contractnli.py project` may project `--split confirm --limit 104 --policy-version v1 --allow-confirmation` from that exact source manifest into a fresh output directory. Machine-specific roots are supplied from local configuration; the private template resolves their actual paths.

The projector checks its confirmation lock before loading case rows. It then verifies source hashes, count, ID order, upstream raw-data hashes, and source-group membership, and separates solver cases from host-only gold. Use those checks unchanged. Do not inspect `confirm/cases.jsonl`, raw test answers, the generated gold, or the source `policies.json` as a planning shortcut; the latter can contain confirmation answer summaries.

Only the selected solver case and the frozen instruction enter a worker. Gold and manifests stay with the host grader. Official workers retain network isolation and the private per-cell relay; the bridge retains exact-case admission and private upstream authentication. No extra inference endpoint, alternate episode key, fallback scorer, input truncation, or retry may evade accounting.

## Budgets and actual work

Keep the v2 per-case configuration: 20 steps, 4096 output tokens per call, 16384 context tokens, 24 score options, 32 native calls, 500000 reserved tokens, 16384 generated tokens, 600 seconds per case, 120 seconds per request, and temperature 0. Keep the existing sampling seed and tokenizer/template behavior recorded by the frozen bridge. No generated reasoning is added to a finite arm.

Launch a **separate confirmation CPU bridge**, with its own immutable identity, usage ledger, and admission file, capped at **8000 native calls and 125000000 reserved tokens**. It uses the same existing authenticated GPU server. Do not reset the pilot or main-series ledgers.

The pinned score bridge requires the full prompt, continuation, and one trigger token to fit within 16384 tokens. The predeclared branches therefore have these fixed-work bounds:

| Branch | Quality cells | Quality forwards | Reservation ceiling | Calls including four health calls |
|---|---:|---:|---:|---:|
| `all-four` | 416 | 7,488 | 122,683,392 | 7,492 |
| `primary-only` | 208 | 3,744 | 61,341,696 | 3,748 |

The service cap remains **8000 calls / 125000000 reserved tokens for either branch**; choosing the primary branch does not authorize a new use for the unused allowance. These are planning bounds, not actual cost claims. Preserve actual dispatch, failure, completion, prompt, output, and reservation records; include the unused SGLang trigger token for every option. Unexpected extra work remains charged against the same caps.

## Timing admission and explicit deferral

The existing GPU server's original deadline is Unix `1796519597.5484147`, or **2026-12-06 01:13:17.548 UTC**. The deadline is fixed. Only the declared timing fallback from four arms to the primary two arms is allowed. No extension, replacement server, larger budget, partial case subset, or relaxed timeout is an allowed response to a failed admission check.

Admission happens only after the six main LFM support cells, all 48 main LFM development cells, and the four author-executor arms on support/development (4 support and 32 development cells) are terminal. Require settled native requests, unchanged identities, valid real scoring, correct canonical token accounting, preserved isolation/admission, and no unresolved transport, template, or accounting defect. Task-level failures remain ordinary failures; they are not removed from the timing or quality records. The timing preflight reads operational timing/custody fields, not correctness outcomes to choose a protocol.

For each of the four unchanged author-executor arms, let `t_arm` be the **maximum terminal cell wall time** among its one support and eight development documents, including task failures/timeouts. All nine timing receipts per arm must exist. Define for each eligible arm set `S`:

- Predicted execution time: `T[S]  = 104 * sum(t_arm for arms in S)`.
- Required remaining window: `W[S]  = 1.5 * T[S] + 240 + 600` seconds.
- The 240 seconds cover bridge setup, bounded health, and final accounting; the additional 600 seconds are a finish margin. The 1.5 factor allows for longer contexts and service variability. This is a conservative prediction from observed pilots, not a guaranteed wall-time bound.

At admission, compute remaining time from the original deadline and current host time. Apply this deterministic priority rule, with no correctness-outcome input:

1. Choose `all-four` if `remaining >= W[all-four]`.
2. Otherwise choose `primary-only` if `remaining >= W[primary-only]`, using only the two trained-author arm maxima in that sum.
3. Otherwise record deferral and leave confirmation locked.

Record the four observed maxima, both predicted requirements, remaining time, chosen arm-set ID, and the exact chosen configuration hash in the root release receipt **before materialization**. All other prerequisites still apply. The private registry contains both frozen configurations, with identical inputs/order/limits and the same original model/server deadline.

Once the choice is released, it cannot change based on timing discovered after data unlock, model outputs, scores, or spare capacity. If the chosen run no longer fits before dispatch, defer instead of switching branches after opening inputs. Recheck the deadline immediately before the first quality cell. The bridge and coordinator must not be allowed to continue past the original server deadline. No mid-run quality peeking or outcome-based stopping is allowed; operational integrity, resource caps, and the original deadline can stop execution.

If admission fails, record **deferred: full confirmation did not fit the remaining original GPU window**, keep confirmation inputs/gold locked, and retain only explicitly labeled pilot evidence. Do not start a partial run for a headline. If an unforeseeable operational failure interrupts an admitted run, preserve every receipt, mark the confirmation incomplete, and make no complete-confirmation headline from the completed subset. Do not renew the server or silently retry cells to finish this series.

## Primary outcome and paired uncertainty

Use the existing pinned grader's `exact` field. Exact success requires the correct NDA identifier, all six clause verdicts with no extra or missing verdict keys, and the correct disposition. A failed, timed-out, or missing prediction receives the existing failure grade. Every planned group stays in the denominator of 104; all cells in the selected branch (416 or 208) must be terminal and accounted for before a complete confirmation result is asserted.

For group `i`, let `N_i` and `F_i` be exact success for trained-author NatLang and trained-author flat. The primary estimate is `mean(N_i - F_i)`, reported in percentage points with the four paired counts: both succeed, NatLang only, flat only, neither succeeds. Let `b` and `c` be the NatLang-only and flat-only counts.

Use a two-sided exact McNemar test, equivalently an exact binomial test on the `b+c` discordant pairs under probability 0.5. If there are no discordant pairs, set `p=1`. Also report the paired 95% source-group bootstrap interval using the pinned coordinator's 2000 resamples and seed `20261205`. Resample complete paired groups, not individual clauses. The exact test can be computed offline from the frozen paired counts without any model calls or access by the solver.

Evidence for a positive primary contrast requires a positive estimated difference, exact two-sided `p < 0.05`, and a paired 95% interval wholly above zero, with complete valid provenance and accounting. Otherwise report the result as no demonstrated positive contrast, with its interval and failure counts; do not switch to a secondary result as the registered headline. Statistical evidence in this projection is not a general readiness guarantee.

Secondary reporting includes each executed arm's exact success out of 104, disposition correctness out of 104, clause correctness out of 624, completion/failure categories, paired base-author harness differences, trained-versus-base author differences within each workflow, and the harness-by-author interaction. If the primary-only branch is selected, label both base-author confirmation arms as not run under the predeclared timing rule; do not impute scores or treat them as model failures. Secondary comparisons are descriptive; they do not create extra confirmatory claims or prompt-selection rules. Do not treat 624 correlated clause decisions as 624 independent documents.

## End-to-end and physical cost reporting

Retain the already completed author costs: base has one call, 3521 prompt and 1519 generated tokens; trained has one call, 3521 prompt and 93 generated tokens. Each reserved 7617 tokens. These original receipts remain the source of truth; no author is invoked again.

For each deployment-arm row, report executor-only work, then the end-to-end total `one author cost + all 104 executor-document costs`, and that total divided by 104. Keep the eight-document pilot deployment estimate separately labeled; do not replace its denominator with 104 after seeing results. Include actual prompt work across all option forwards, physical generated tokens including score triggers, native requests, failed/dispatched work, reserved tokens, and observed wall time. Report hosted author work separately from local GPU executor work. Reservations are not billed tokens, and dollar cost requires a real pricing or billing basis.

Each executed arm-level deployment estimate conceptually includes its author once. The physical experiment produced only **two unique author calls**, reused across both workflows and across pilot/confirmation phases. Physical cumulative cost deduplicates those original author records; incremental confirmation author inference cost is zero. Do not sum author-inclusive arm rows as the physical total. Show confirmation health/setup overhead separately and never charge away incomplete or failed work.

## Interpretation and publication boundary

This is a custom six-hypothesis-plus-disposition projection, **not the official ContractNLI score**. Pretraining exposure to ContractNLI is unknown for the author and executor models. ContractNLI also appeared in prior local training; source-group separation within this benchmark and the recorded held-registry exclusion do not establish that these confirmation examples were absent from all earlier model training. State that limitation even if the primary contrast is positive.

A README claim or chart requires the full paired result, its uncertainty, all denominators and failures, the full author/executor cost boundary, frozen model/code/data identities, and these exposure/projection limitations. Describe the measured contrast specifically; do not turn it into a general small-model automation advantage, an official benchmark ranking, or proof that the trained author is deployment-ready.

## Private preparation and repository policy

The amended private locked template is named `author-confirmation-comparison-v2.template.json`, SHA256 `7d79f649e5e5659d88b627ac68e89d4e359e8f4ca772573e347f59627c324e4c`. Its wrapper schema is deliberately unsupported by the coordinator. Its `arm_sets` registry contains the frozen `all-four` and `primary-only` configuration objects and their canonical hashes. After recorded time-only selection and release, copy exactly the selected configuration object to a fresh executable config and record that file's hash. Do not invent a serving identity or projected-data hash before those artifacts exist. The private freeze receipt binds this plan's bytes, the amended template/arm-set registry, original metadata, instruction hashes, renewed zero-development-exposure attestation, and release conditions. The previous plan/template/receipt are preserved byte-for-byte under `archive-confirmation-proposal-v1`, with original and replacement hashes in its archive receipt.

This plan follows the paired-evidence, provenance, resource, and held-data principles in [Research operations](../docs/RESEARCH_OPERATIONS.md) and [repository instructions](../AGENTS.md). The existing [v2 pilot protocol](GENERIC_HARNESS_BENCHMARK_V2.md) keeps confirmation locked; this separately committed registration plus root's explicit release is the narrow next gate, not permission to inspect answers during planning. Root owns the cross-link/run-log append, required push gate, commit, and release. No execution-source or model-facing change is part of this document.
