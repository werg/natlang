# Matched stateful automation and authored reusable programs

Status: protocol and implementation checkpoint; live measurements follow in separately frozen private manifests. This plan implements the owner's 2026-12-06 request for a matched stateful comparison, followed by an authored reusable-workflow comparison measuring correctness and amortized cost.

## Questions and scope

1. With the same fixed executor model, task, initial application state, API access and physical inference allowance, does NatLang's actual typed runtime complete more stateful automation tasks than the actual official smolagents CodeAgent?
2. Does a support-authored executable program improve those outcomes or reduce execution work enough to repay its one-time authoring cost?

The first stage uses three official AppWorld development families. The second uses six separate official `test_normal` families, with one instance per family. This is a small selected-family pilot, not the complete official AppWorld score or scenario generalization score. Each final within-model contrast has six paired source families, regardless of the total number of execution cells.

The authored primary tests reusable agent policy/program transfer across different task families. It does not by itself establish the benefit of learning a family-specific procedure and running it repeatedly on new instances of that same procedure. Shared discovery, pagination, exact data manipulation, semantic helper calls and public postcondition checks are plausible reusable mechanisms. Actual artifact structure must be reported, including when a program only delegates to the ordinary agent.

## Selection frozen before outcomes

Selection uses installed official split metadata only. Families are task ID prefixes before the instance suffix; every sibling stays in its declared role.

| Role | Official split | Selected first instances |
| --- | --- | --- |
| Author support | train | `82e2fac_1`, `692c77d_1`, `2a163ab_1` |
| Development | dev | `4ec8de5_1`, `b119b1f_1`, `d4e9306_1` |
| Confirmation | test_normal | `3d9a636_1`, `fd1f8fa_1`, `325d6ec_1`, `29a7b7e_1`, `21abae1_1`, `634f342_1` |
| Previously consumed controls | dev | Families `50e1ac9`, `530b157`, `fac291d`; excluded from fresh confirmation |

The three consumed control families had trusted reference solutions inspected while qualifying the grader. They cannot be treated as fresh evidence. New confirmation tasks and task-wise reports are not opened for manual inspection or error analysis. Automated runners receive the public task instruction as required for execution; humans consume aggregate confirmation results. Public reports contain source/protocol identities and aggregate measurements, not plaintext task data or code extracted from the AppWorld bundles.

A separately labeled **seen-family, fresh-instance train diagnostic** may use `82e2fac_2` and `82e2fac_3` if the frozen artifact shows a plausible reuse mechanism and the original session budget remains sufficient. It would run both models, both harnesses, and both per-instance/authored forms without further authoring or repair. Its 16 cells are exploratory, grouped by the single source family, and never enter the primary confirmation estimate. If omitted, record that it did not run.

## Fixed models and actual harnesses

The primary models are the original retained Inkling RL step-300 sampler on Tinker account two and stock `LiquidAI/LFM3-1.7B`, revision `40ebe0aa6662c9d40389c2f5d565b6a2c6aebacd`, served on the already available Pop GPU. The mutable training actor is not a fixed comparison model. Existing training continues unchanged; no paid/cloud allocation or new training is part of this experiment.

The Inkling identity resolves the explicit retained checkpoint against the approved free-tier base. The base weights are provider managed; the checkpoint URI, renderer, tokenizer implementation and client versions are recorded. LFM3 records its weight/tokenizer/template hashes, BF16 unquantized configuration and actual SGLang source identity. Fresh service units and fresh absolute deadlines are used; old benchmark services and deadlines remain closed.

Both harness arms are their actual implementations:

- **NatLang executor:** public `createNatlangRuntime`/`defineNatlang` or the frozen virtual natural-language module. Public APIs are a typed service. Working state, typed calls, local execution and child calls run through the normal runtime. A real decision model is explicitly configured; missing scoring remains an error. Network, code edits and specialization are disabled for the actor. Native proxy accounting covers the entire model-call graph.
- **smolagents-context:** official smolagents 1.26 CodeAgent and OpenAIServerModel, with task context passed through its supported `additional_args`. Python code can perform exact orchestration and invoke the same public API tool. An authored Python program can call the actual CodeAgent through `run_agent`; it is not a handwritten simulation of the external harness.

Both receive the same public greeting and API-discovery instructions. They can discover app/API descriptions and the supervisor profile through the metered public API. Neither gets hidden state, expected answers, reference solutions, a grader, credentials, the Docker socket, host home, or unrestricted network access. The actor process and world process are separate network-disabled, non-root containers, connected by the existing bounded JSON-lines world relay. A private Unix model relay permits only current-case chat/model/real-score routes.

The new code composes existing world, model transport and native-accounting mechanisms. It does not add a competing execution framework. Task semantics remain in natural-language callables or the matched external agent; source-family selection, transport restrictions, exact API plumbing, hashing, accounting, compilation validation and official state assertions are crisp host operations.

## Matched budgets

Each executor cell starts with a fresh world and a unique never-reused case identity. Arm ordering rotates across families/models. Temperature is zero. The initial limits are:

| Limit | Value |
| --- | ---: |
| Actor steps | 16 |
| Physical model forwards, including scoring/children/failures | 32 |
| Reserved rendered prompt plus output allowance | 200,000 tokens |
| Generated tokens | 16,384 |
| Actor output per generation | 2,048 tokens |
| Proxy output ceiling, including authoring | 4,096 tokens |
| Actor context-view setting | 12,000 tokens |
| Public API attempts, including rejected requests | 180 |
| Request frame | 65,536 bytes |
| Full API response | 1,048,576 bytes |
| Actor/world deadline | 600 seconds |
| Model request deadline | 120 seconds |

These are ceilings, not mandatory spending targets. NatLang's logical token-reservation accounting is not substituted for the shared native physical budget. There are no hidden additional child allowances or free retries. Failures are retained and never selectively rerun under the same identity.

Within each model, harnesses have the same provider configuration. Cross-model tokenizers and context rules differ: Inkling permits 12,000 input tokens plus up to 4,096 output; LFM3 has 16,384 total native context and clamps output to remaining space. Full rendered input is never silently truncated. The shared context-view setting does not imply identical native token counts. Hosting latency also differs, so the primary harness comparisons are within each model.

The whole fresh session is bounded at 1,400 physical forwards, nine million reserved tokens, and 400,000 generated tokens, across both models and all phases. The coordinator requires a whole next case's headroom before starting it. Unknown output after a failed request retains its full output reservation for admission. Authors reserve their full per-attempt allowance. Individual proxy limits are secondary guards; they are not additive session allowances. The immutable operational record supplies a common absolute expiry, enforced by outer service timeouts as well as native deadlines.

The initial resource envelope is one serial six-GiB coordinator/world/actor group on the main host, two two-GiB CPU proxy services there, and an eight-GiB host/seven-GiB CUDA service on Pop. All jobs use the resource ledger and explicit environments. The main host's 15-GiB reserve is preserved. Container names are declared to the ledger and checked for preexisting use before launch. Only newly owned resources are stopped.

## Authoring and frozen execution

After the development phase and any explicitly recorded development fixes, both artifacts use the **same retained Inkling author**, the same three train support inputs, and equal maximum author allowances. This separates author quality from executor portability.

The author sees public train instructions, the public API-discovery contract, and the relevant executable artifact contract. It receives no development or confirmation task content, state grade, reference solution, hidden difficulty, or final-case feedback. It may produce reusable exact helpers, typed semantic helpers and control flow. Delegation is permitted for both harnesses; the report must describe what was actually authored rather than requiring arbitrary helper counts.

Each artifact gets one initial sample of at most 4,096 generated tokens and at most one repair sample with the same ceiling. A repair can consume only machine-generated artifact-contract or isolated compile diagnostics tied to the exact candidate hash. It cannot consume execution scores or test-case hints. Initial and repair attempts have distinct immutable case identities, and every physical attempt is charged.

The shared artifact envelope is `natlang.appworld-program/1`. NatLang files contain a typed natural-language root and optional exact/semantic helpers. The external artifact exports `run_workflow(task, call_api, run_agent)` and may call official CodeAgent. Both are loaded only in the isolated actor, never as host Python/JavaScript. Compilation checks are not semantic correctness tests.

The freeze receipt binds the program hash, harness, support IDs/families and projection hashes, author model identity, source identity, compile receipt and complete author lineage/native usage. An exhausted invalid authoring chain produces an unavailable artifact receipt and no fallback program. Its authored cells remain failures in the planned denominator, and its author cost remains included.

The final matrix is six cases × two executor models × four arms: per-instance NatLang, per-instance smolagents, authored NatLang, authored smolagents. That is 48 execution cells. The 12 development cells are separate. No final result changes an artifact or replaces an earlier attempt.

## Correctness, cost and uncertainty

The primary outcome requires valid end-to-end harness completion **and every official AppWorld state assertion passing**. Official state success is also reported separately, so a correct state followed by a protocol failure is visible. The grader runs after the actor terminates and does not send its reports back to the actor. An actor error may still save partial state for independent grading, but it does not become a valid end-to-end success.

All planned cells remain in the denominator: model failures, invalid programs, timeouts, budget/context errors, interrupted work and deadline-blocked cells. Coverage is reported separately. An incomplete matrix is described as incomplete, even if a conservative failure-inclusive percentage is available. A stale owned admission after a coordinator crash requires explicit evidence-based recovery; it is not blindly cleared on resume.

Primary contrasts, within each executor model, are:

1. Per-instance NatLang versus per-instance smolagents.
2. Authored NatLang versus authored smolagents.
3. Each authored harness versus its own per-instance form.

Report paired wins/losses/ties and denominators, percentage-point differences, a source-family paired bootstrap interval, and exact discordance tests. A small or degenerate interval from six observed pairs does not establish equivalence. One success changes a six-family rate by 16.7 percentage points. Additional contrasts are exploratory; this pilot does not establish general model readiness or a broad harness advantage.

Native cost metrics are physical forwards, repeatedly rendered prompt tokens, known generated tokens, reserved prompt-plus-output tokens, unknown generated-output reservations, API attempts/dispatches and end-to-end wall time. Failed/interrupted work is reconciled from the authoritative backend ledger even without an actor receipt. Reserved work is a budget measure; it is not an observed billed token count. Known generated work is a lower bound if a failed request has no trustworthy completion count. No dollar price is inferred.

For deployment at N uses, report `author_cost / N + mean_execution_cost`, at N = 1, 10, 100, and 1,000. These larger-N values are projections from the observed task distribution, not execution measurements at those workload sizes. Author cost is charged in full for each separately presented deployment. The experiment ledger deduplicates the physical author work reused across the two executor models.

Cost break-even exists only when execution work is lower; report the author cost divided by the observed per-task saving, rounded up. Put correctness beside it. A fast failure is not an economic improvement. Also report total failed-and-successful execution work divided by successful tasks when any succeed; with zero successes the measure is undefined. One-time engineering, dependency installation and fixture work are not included in inference-work amortization; compilation and orchestration timing should be identified separately where recorded.

## Reproducibility and publication

Commit the qualified runner and this protocol before live inference; build an immutable source pin through the existing pin utility. Frozen manifests include source/built-runtime hashes, native identities, dependency receipts, opaque hashes of every selected task's files and common API/base-database data, and the official split metadata. Hashing confirmation bytes does not expose their contents to authors or human reviewers. The prior control-data manifest does not cover these new task families and must not be presented as if it did.

Keep raw task/world/model/author material and per-case confirmation traces private. Publish aggregate JSON, a readable report and exact provenance needed to reproduce the selection and bounds. If the results support a benefit, show paired correctness and amortized-work charts with sample counts. If they do not, say so plainly and use development/support evidence for subsequent fixes; do not mine final task-wise reports to tune the next attempt.

Runner commands are `benchmark_appworld_compare.py prepare`, `run`, and `summarize`; the configuration supplies explicit local paths and immutable identities rather than hardcoded machine assumptions. `benchmark_appworld_author.py project`, `author`, and `freeze` implement the support-only artifact lifecycle. Actor `--validate-only` performs isolated compilation. Every live invocation uses the memory ledger and declares its owned containers. Detailed invocation receipts stay beside the private results.

The final report will link the source commits, development findings, confirmation aggregates, model/account readiness, artifact structure and remaining limitations. Ordinary incremental pushes preserve the existing history.
