# AI-as-Function Authoring, Distillation & Co-Evolution Plan

**Status:** Proposed execution plan (revised with Supervisor Workbench + Joint/Heterogeneous E2E RL & Inkling→LFM3 Segmented Distillation)  
**Date:** 2026-12-15  
**Scope:** In-NatLang supervisor workbench (codebase authoring, trace inspection, knowledge-base feeding, compilation/specialization), frontier harness comparison (GPT Terra vs. Codex), segmented teacher-likelihood warmup for Inkling-2-Mini, mixed joint + heterogeneous end-to-end RL, and Inkling→LFM3 segmented distillation + whole-graph GRPO co-evolution.  
**Related specs:** [Data Acquisition & Reward Rubrics Plan](AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md), [Benchmark Spec](BENCHMARK_SPEC.md), [Frontier-Authored Eval Decomposition](../benchmarks/frontier-authored-eval/DECOMPOSITION.md), [Cognitive Training Spec](neuralese/COGNITIVE_TRAINING_SPEC.md), [Research Operations](../docs/RESEARCH_OPERATIONS.md).

---

## Implementation review · 15 December 2026

The current implementation provides components with local tests. Track end-to-end readiness separately.

| Area | Available | Next proof required |
| --- | --- | --- |
| Discovery and admission | Open-ended provenance fetcher, schema-flexible evidence ledger, dataset matcher & 10-sample join verifier ([discovery_kit.py](../training/neuralese/natlang_neuralese/data/discovery_kit.py), [ai_as_function_discovery.py](../scripts/ai_as_function_discovery.py)) + [4-way split & 5-gate admission checker](../scripts/ai_as_function_admission.py) | Run collector processes on the first 2 real-feed pilots from [AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md](AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md) §4 and register admitted feeds in the corpus registry. |
| Authoring | [Supervisor workbench](../ts-host/src/optimization/supervisor-workbench.ts) + [live application runner](../ts-host/src/optimization/live-supervisor.ts) wiring real `compileVirtualProject`, live executor calls, canary-guarded KB rollback, artifact-persisting compilation, and shipped skills into a live directory reducer (tested end-to-end in [live-supervisor.test.mjs](../ts-host/test/live-supervisor.test.mjs)). | Run GPT Terra head-to-head on the 4 diagnostic suites in `benchmarks/frontier-authored-eval/` vs. Codex. |
| Distillation | [Live two-pass segmented teacher-likelihood trainer](../scripts/neuralese_data/tinker_segmented_distill.py) with live `sample` + `compute_logprobs` E-step, spread filtering, broken-edit masking, anti-echo penalty, two-pass `gspo` + `cross_entropy` M-step, and sampler refresh. | Run live warmup on Tinker over Stage 1 harvested supervisor traces and verify live unseen workflow pass rate. |
| Joint training | [Tinker RL loop](../scripts/neuralese_data/tinker_rl_loop.py) + [GRPO datum builder](../scripts/neuralese_data/tinker_natlang.py) now capture per-case executor tags (`executor_case_id` / `executor_split`), assign individual per-record oracle rewards (`reward_scope='executor_case'`), balance supervisor/executor gradient mass 50/50, and redact hidden `ctrl_val`/`confirm` executor turns before student replay. | Run a live Stage 3 Gen 1 mixed 50/50 joint + heterogeneous training run. |
| Promotion | [Two-layer reward & 2×2 generation gate](../training/neuralese/natlang_neuralese/rl/workflow_rubric.py) verifies business invariants, competing-implementation rankings (including held-out contenders), and 2×2 fixed-codebase executor isolation. | Pair with whole-group bootstrap CIs across both cold and adapting confirmation suites at Gen 1 promotion. |

## 1. Core Thesis

NatLang's strongest real-world wedge is **AI-as-a-function**: typed natural-language functions, callable folders, services, knowledge bases, and compiled artifacts embedded inside real applications performing **high-volume repeat semantic work** (triage, extraction, matching, policy enforcement, diff/log review, stateful app loops) where semantic judgment must pair with exact bookkeeping and untrusted-input boundaries.

Today's training pools (~75k tasks) skew heavily toward wrapped academic QA/table benchmarks and isolated single-snippet tasks, while under-training the two-part loop that matters in production:

1. **Supervisor (Architect, Investigator & Adapter):** Reads the application repo, policy, and a visible dev split; builds a clean multi-file NatLang codebase (`*.nl`, typed TS host, services); inspects execution traces and causal failure points; feeds and prunes the app's knowledge base; and drives NatLang's compilation system (`readout: decision`, guarded crisp fast paths, specialization) so a **small local student** executes it accurately and cheaply across unseen records.
2. **Executor (Fast Local Student):** Executes those real multi-file apps reliably across hundreds/thousands of unseen messy records in both `cold` and `adapting` modes, leveraging Neuralese compaction, knowledge base retrieval, skills, and compiled decisions.

Rather than running slow, unstable synchronous bilevel RL, we combine **alternating two-timescale co-evolution** with a **joint end-to-end RL wrinkle**: during Stage 3, our Tinker-tuned `Inkling-2-Mini` runs **both** heterogeneous episodes (supervising frozen local `LFM3`) **and** joint self-play episodes (supervising *itself* as executor, with per-record exact credit assignment). Winning `Inkling` executor trajectories—especially on portability-gap cases where `Inkling` succeeds and `LFM3` fails on the same authored app—feed **segmented reasoning distillation into `LFM3`** inside `LFM3`'s own native Neuralese + knowledge base + compilation runtime:

```mermaid
flowchart TD
    D["Curated AI-as-Function Workflow Library\n(Built on frontier-authored-eval + real repos/docs\nStrict 4-way splits: dev / student_train / ctrl_val / confirm)"]
    H["Harness Comparison (GPT Terra)\n(Matched token/cost budget: In-NatLang Supervisor Workbench\nvs. Native Codex Harness)"]
    S1["Stage 1: Frontier Harvest & Workbench Iteration\n(Build/adapt apps via traces + KB + compilation,\nharvest verified apps + schema-matched traces)"]
    S2["Stage 2: Segmented Teacher-Likelihood Warmup RL\n(Inkling-2-Mini on Tinker: sample on-policy thoughts,\nGSPO on think + masked EM NLL on teacher action)"]
    S3["Stage 3: Mixed Joint + Heterogeneous E2E RL\n(Inkling-2-Mini in tinker_rl_loop.py:\n~50% Joint Inkling->Inkling + ~50% Inkling->Frozen LFM3\nSplit credit: episode val for supervisor, per-record for executor)"]
    S4["Stage 4: Inner LFM3 Co-Evolution\n(1. Best-of-k + Portability-Gap Inkling->LFM3 Segmented\nReasoning Distillation inside Neuralese + KB + Compilation\n2. Priority-Pool Whole-Graph Neuralese GRPO on student_train)"]
    SW["Student Swap & Generation Gate\n(Paired cold/adapting + silent-failure + cost gate\non unseen confirmation workflows + held-v3)"]

    D --> H
    H --> S1
    S1 -->|"Reasoning-stripped, schema-matched traces"| S2
    S1 -->|"Verified multi-file NatLang apps"| S4
    S2 -->|"Active-band supervisor checkpoint"| S3
    S3 -->|"Harvested diverse apps + scalar gap ranking\n(distillation traces collected strictly on student_train)"| S4
    S4 --> SW
    SW -->|"2x2 gated upgrade: frozen LFM3"| S3
```

---

## 2. In-NatLang Supervisor Workbench & Frontier Harness Comparison

### 2.1 Reuse What Already Ships ("One Implementation Per Concept")
`ts-host` and `training/neuralese` **already implement** almost all of the underlying engines for authoring, adaptation, knowledge bases, and compilation—arranged in two clean layers (keeping product code free of unconditional Neuralese dependencies per `AGENTS.md`):

- **Layer 1 — Universal Product Authoring, Adaptation & Execution Compilation (`ts-host` — works on GPT Terra, Inkling, and LFM3):**
  - **Transactional directory-reducer file tools & combinators:** `list_files`, `search_files`, `read_file`, `write_file`, `edit_file`, `diff_files`, `editor`, `delegate`, `FolderHandle`/`FileHandle` (`ts-host/src/native/scoped-fs.ts`, `runtime.ts`), and `proposeAndVerify` / `branchAndSelect` (`ts-host/src/std/workspace.ts`).
  - **In-memory checking & isolated suite execution:** `SourceEvaluator.check(folder)` and `suiteExecution(...)` (`ts-host/src/improvement/host.ts`, `suite-execution.ts`).
  - **Sample-efficient local adaptation engine (`ts-host/src/optimization/`):** `adapt()` (`campaign.ts`, executable `adaptCampaign.nl` strategist over a shared `UsageGateway` budget and 3-axis Pareto ledger), bidirectional function-level attribution (`diagnoseCausal` in `causal.ts`), zero-teacher metamorphic/self-disagreement probing (`probeLocalWeaknesses` / `rehearsal.ts`), trace inspection (`trace-view.ts`, `investigation.ts`), cross-application typed skill bundles (`skill-bundles.ts`), progressive skill disclosure (`ts-host/src/skills/disclosure.ts`), and the Solve-Absorb-Compress teaching ladder (`methods.ts`: `memory-probe`, `structural-refactor`, `decision-compile`, `crisp-promote`, plus `specializer.ts`).
  - **Experience-KB policies & Stage-A formatting:** `ts-host/src/memory/experience-kb.ts` (pluggable `whichScopes` / `worthRemembering` policies over `natlang:global | group:<domain> | repo:<sha> | fn:<siteId>` and Stage-A text formatting).
- **Layer 2 — Native LFM3 Neural Knowledge Base & Compiled-Site Acceleration (`training/neuralese/natlang_neuralese/compiler/` + `ts-host/src/tune/`):**
  - **Single-source-of-truth Knowledge Base (`ScopedExperienceKB` in `hkb_bridge.py`):** SQLite/hindsight-kb store with fail-closed `HeldAdmission` and pre-top-k `exclude_tasks` filtering.
  - **Discrete + Bayesian KB Curator (`NatlangLibrarian` in `librarian.py`):** 1-call `SKIP | ADD_NEW | MERGE:<i> | REPLACE:<i>` decisions with closed-form Bayesian product-of-Gaussians fusion on `(mu, log_sigma, key)` and live empirical outcome telemetry (`uses`, `observed_lift`).
  - **Per-call Neural Compiler (`PerCallNeuralHKBCompiler` in `per_call_hkb.py`):** One-pass `[z_site, z_kb]` + enclosing scope cores → cached compiled-site release (`.nzs` header state + `xs` cores), plus optional weight/KB fitting (`native-tune` in `ts-host/src/tune/pipeline.ts` and `train_kb_only_rl.py`).

### 2.2 Required System Tweaks (KB + Adaptation + Compact Supervisor Workbench)
Auditing the live code reveals **8 specific gaps/tweaks** required in the KB, adaptation engine, and supervisor surface so this plan actually works end to end (keeping authoring policy in natural language with a `DECOMPOSITION.md` for the supervisor reducer, and keeping the supervisor surface compact—existing file tools + 5 core verbs + progressively disclosed skills):

#### A. Knowledge Base Tweaks (connecting `ts-host` cleanly to `ScopedExperienceKB` + `NatlangLibrarian`)
1. **Transactional branch/overlay bridge to `ScopedExperienceKB`:** Expose a scoped KB service endpoint (with ephemeral copy-on-write overlays per folder proposal) so a supervisor or `adapt()` run can call `retrieve`, `curate` (`SKIP | ADD_NEW | MERGE | REPLACE` via `NatlangLibrarian`), `recordOutcome` (updating `uses`/`observed_lift`), and `commit`/`rollback`—never mutating the shared persistent KB during speculative proposals or RL episodes.
2. **Dual-view curation & writer-space provenance:** Every accepted `NatlangLibrarian` edit writes **both** a clean Stage-A text lesson (consumed by Inkling / generic models / auditability) **and** its Stage-C variational `(mu, log_sigma, key)` encoding via the active KB writer (consumed at zero prompt bloat by LFM3's `PerCallNeuralHKBCompiler`). On every generation swap (`LFM3_g → LFM3_{g+1}`), verify writer/key-space identity compatibility and re-encode stored text lessons if the writer changed.
3. **Strict scope & `exclude_tasks` hygiene:** Tag every supervisor-authored `dev` lesson with its `repo:<sha>` / `fn:<siteId>` scope and source `task_ids` so `exclude_tasks` prevents self-retrieval on the same dev record. Keep Stage 3 RL KB writes strictly isolated to per-episode ephemeral KBs; promote generalizable lessons to `group:<domain>` / `natlang:global` only after confirmation passes.

#### B. Sample-Efficient Local Adaptation Tweaks (`ts-host/src/optimization/`)
4. **Hot-rebuild `PreparedSuite` across directory-reducer edits:** Currently `adapt(prepared, options)` assumes a fixed `PreparedSuite` compiled before the campaign starts, and `structural-refactor` expects a caller-supplied driver. Add a crisp helper that recompiles a valid edited folder snapshot into a refreshed `PreparedSuite` while preserving the shared `UsageGateway` budget and 3-axis Pareto ledger—seamlessly uniting codebase authoring with `diagnoseCausal`, `probeLocalWeaknesses`, `memory-probe`, `decision-compile`, and `crisp-promote`.
5. **Fix per-site scope filtering in `createMemoryProbeMethod` (`methods.ts`):** Currently `createMemoryProbeMethod` prepends all retrieved/boundary lessons globally to *every* model turn's system prompt regardless of `scope: fn:<component>`, bloating multi-file apps. Filter injected Stage-A lessons strictly by the active call site (`natlang:global` + `group:<domain>` + `repo:<sha>` + matching `fn:<siteId>`), and allow `memory-probe` to hand off winning lessons into Stage-C `ScopedExperienceKB` slots instead of leaving them in prompts.
6. **Make `decision-compile` and `crisp-promote` supervisor-callable & artifact-persisting:** Currently `methods.ts` expects caller-supplied JS closures/calibration samples and wraps only an in-memory `ModelDriver`. Add supervisor-callable wrappers that automatically collect calibration samples / trace partitions from `dev_fit` and `dev_canary` (**strictly never touching held-out confirmation**), enforce the 0-FP verifier on `crisp-promote`, and persist calibrated `CompiledDecisionArtifact` and guarded TypeScript fast-path modules directly inside the project's committed folder.
7. **Separate Fast RL Adaptation Rungs from Full Campaign Rungs:** Compose `adapt()`'s existing primitives directly inside the supervisor (never building a second parallel adaptation engine). In fast Stage 3 RL episodes (seconds per episode), expose zero-weight-training rungs (`diagnoseCausal`, `probeLocalWeaknesses`, `transfer`, `memory-probe` / KB curation, `structural-refactor`, `decision-compile`, `crisp-promote`, `specializer`). In full Stage 1 / production adaptation campaigns, also enable the heavier fitting rungs (`native-tune` hierarchical LoRA / soft prompt and `train_kb_only_rl.py`) on the exact same 3-axis Pareto ledger.

#### C. Compact Supervisor Workbench Surface (File Tools + 5 Core Verbs + Progressive Skill Disclosure)
8. **Expose one lean surface over the tweaked modules:**
   - **Workspace file tools (+ `delete_file`):** Existing directory-reducer file tools plus direct `delete_file(path)` for clean structural refactors.
   - **`checkProject`:** Wraps `SourceEvaluator.check(folder)` for structured compiler/type/skill/contract diagnostics with one-sentence recovery guidance.
   - **`runDevSuite`:** Wraps `suiteExecution` + `rehearsal.ts` on the visible `dev` split (internally partitioned into `dev_fit` and `dev_canary`) with content-addressed caching keyed by `(program_digest, kb_digest, compilation_digest, record_id, executor_id)`, two-tier screening (failures + small canary first), optional zero-teacher local perturbation probes, and strict isolation from `student_train`/`ctrl_val_pool`/`confirm`.
   - **`inspectTrace`:** Wraps `trace-view.ts` and `causal.ts` (`diagnoseCausal`) to show failing call trees, per-function inputs/outputs, retrieved KB entries, verifier rejections vs. silent failures, per-function cost, and single-function causal attribution.
   - **`kb`:** Wraps the transactional `ScopedExperienceKB` + `NatlangLibrarian` bridge (`retrieve`, `curate` via `SKIP/ADD_NEW/MERGE/REPLACE`, `recordOutcome`, canary regression check, rollback).
   - **`compile`:** Wraps artifact-persisting `decision-compile`, 0-FP `crisp-promote` (over `dev_fit` + `dev_canary`), `specializer.ts`, and (in full campaigns) `PerCallNeuralHKBCompiler` / `native-tune`, returning a live 3-axis Pareto diff.
   - **External/built-in skill binding:** Wire `ts-host/src/skills/disclosure.ts` so the supervisor binds `natlang-authoring`, `natlang-integration`, and `natlang-adaptation` via `read_code("skills.<name>")` without copying docs into the target workspace. Keep turn/time budgets strictly in the RL/experiment harness, never in NatLang reducer semantics.

### 2.3 Timeboxed Frontier Harness Comparison (GPT Terra: NatLang Supervisor vs. Codex)
Testing a strong frontier model (such as GPT Terra) answers whether our structured trace/KB/compilation workbench matches or beats Codex—without letting harness tuning delay RL indefinitely:

- **Step A (Immediate diagnostic on 4 existing suites):** Run GPT Terra in the NatLang supervisor workbench on the 4 suites in `benchmarks/frontier-authored-eval/` (`invoice_triage`, `incident_triage`, `catalog_clean`, `policy_gate`), comparing directly against the Codex baseline (`pack-20261213-v1` + matched GPT Terra Codex run). Fix every real missing affordance or confusing error message surfaced.
- **Step B (Controlled 8–10 workflow head-to-head):**
  - **Held constant:** Exact same frontier model (GPT Terra), exact same skill documents, exact same workflow workspace & visible `dev` split, exact same local executor endpoint, **matched total frontier token/cost and wall-clock budget** (not raw turn count), and exact same untouched confirmation split.
  - **Decision metrics (matching `plans/BENCHMARK_SPEC.md`):**
    1. Unseen local-student confirmation score in both **`cold`** and **`adapting`** modes (primary).
    2. **Silent failure rate** (exit 0 + schema-valid output that violates ground truth or falls for an injection/trap).
    3. Local executor **serving-cost multiplier** (tokens, calls, latency p50/p95 per record).
    4. Frontier authoring cost (total tokens, wall time, attempt-1 validity).
    5. **Trace transferability to Stage 2:** Exact schema fidelity for Inkling-2-Mini warmup.
- **Decision rule (timeboxed—no endless GPT-specific tweaking):**
  - If the NatLang supervisor is within **≥95%** of Codex (or beats it, especially on serving cost / silent failures via compilation & KB), adopt it directly across Stages 1–3.
  - If Codex leads by >5 points purely due to frontier shell-tool familiarity after real NatLang affordance gaps are fixed, we can still keep Codex-authored apps in the app bank for LFM3 while using the NatLang supervisor harness (plus schema-canonicalized/replayed traces where needed) as Inkling-2-Mini's native RL environment.

---

## 3. Curating a Strong, Contamination-Safe AI-as-Function Workflow Library

See the [data acquisition plan](AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md) for feed sizes, application complexity, harvesting agents and the proposed execution rubric.

Extend `benchmarks/frontier-authored-eval/`, `benchmarks/entity-matching/`, and `benchmarks/sembench-movies/` rather than creating a separate benchmark silo.

### 3.1 Required Properties & Strict 4-Way Split (Zero Gen 2+ Co-Evolution Leakage)
Every workflow must provide a real embedded application boundary (typed TS/Node or Python host + mock services/DB where stateful), **complexity-appropriate real volume** (**~270–500 cases** for heavy/stateful/long-doc workflows; **~500–1,500 cases** for fast tabular/classification workflows; see [AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md](AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md) §2), and a **deterministic, competing-implementation-calibrated executable rubric** (never an LLM-as-judge). Keep the 4 fictional suites in `benchmarks/frontier-authored-eval/` strictly as **diagnostics and harness-comparison benchmarks** (never in training!) until backed by qualifying real feeds.

Each train workflow is partitioned strictly by **source group** (distinct repo/author/time window, company/document cluster, product brand, or intent family; no group >20% of a split) into **4 disjoint splits** (aligned with `AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md` §2):
1. **`dev_pool` (16–24 visible cases):** Each authoring/RL episode draws 8–16 visible records (split internally into `dev_fit` + `dev_canary` and rotated across episodes so the controller cannot memorize fixed dev IDs).
2. **`student_train` (150–300 heavy / 300–1,000 fast cases):** Used **exclusively** by Stage 4 inner LFM3 training (multiplied across 3–5 diverse implementations = 450–5,000 real execution episodes per workflow); never visible to the supervisor.
3. **`ctrl_val_pool` (60–120 heavy / 100–250 fast cases):** Hidden from **both** supervisor inspection **and** Stage 4 LFM3 training! Each Stage 3 RL episode draws a fresh stratified batch from `ctrl_val_pool`, preventing both single-slice Goodharting and Gen 2+ student memorization of the controller's reward split.
4. **`confirm` (split into two tiers to prevent repeated confirmation-set exhaustion):**
   - **Standing Progress Gate** (40–200 standing cases on train workflows + dedicated standing workflows of 80–200 cases + core `held-v3`): Used for routine checkpoint evaluation, regression diagnosis, and pre-promotion screening.
   - **Fresh Confirmation Reserve** (sealed workflows of 16–24 dev + 80–200 confirmation cases, replenished as the library scales): Opened **only** for generation promotions and major milestone claims, retiring into the standing progress gate once reused repeatedly.

All splits, rubrics, and manifests are registered in `training/corpora/` via `scripts/data_registry.py` with immutable SHA-256 hashes.

### 3.2 Contamination Audit & Six Automated Admission Gates
Before admission, verify every candidate source against `held_eval.exclusion_ids()`, `training/corpus-manifests/`, and `plans/BENCHMARK_SPEC.md` §Contamination (`WorkflowEvals`, `oolong-synth`, `BIRD`/`Spider`, `BrowseComp-Plus`, `LongBench-v2`, `TAT-QA`, and prior `entity-matching` training splits are **strictly excluded** from held-out confirmation workflows).

Every workflow must pass **5 automated admission gates** (scored with **macro-F1 / exact full-record match**, not raw accuracy, so imbalanced triage/fraud tasks are judged honestly), plus receive a **latency tier** for RL scheduling:
1. **Oracle determinism & sanity:** 100% deterministic; empty/dummy/constant-majority outputs fail.
2. **Heuristic ceiling ≤ 50%:** Trivial regex/keyword/majority baseline fails.
3. **Minimal local-student baseline ≤ 65%:** Clear headroom for NatLang decomposition, KB, and compilation.
4. **Policy-guided frontier ceiling ≥ 80% on `ctrl_val`:** Proves labels and rules are coherent and learnable.
5. **Zero leakage & contamination:** Disjoint source groups, non-overlapping time windows, `<0.8` trigram overlap across all 4 splits, and zero collision with `held_eval.exclusion_ids()`.
6. **Latency tiering (scheduling metadata, NOT an admission rejection):** Verify bounded non-hanging execution and tag each workflow as `fast` (≤10s for 16–24 records), `standard` (10–30s), or `heavy` (>30s, e.g., stateful multi-event apps or long-doc extraction). Never exclude NatLang's highest-value stateful/long-doc workflows for being slower—instead, schedule Stage 3 RL batch sizes by tier (`fast`: 16–24 records, `standard`/`heavy`: 6–12 records or async scoring) while keeping all tiers active in Stage 1, Stage 2, Stage 4, and confirmation evaluation.

### 3.3 Six Sourcing Channels & Vertical-Slice Phasing

| Channel | Concrete Workflows | Real Public / Fresh Sources | Oracle |
|---|---|---|---|
| **1. GitHub Engineering Ops** | Issue triage, PR policy/breaking-change review, CI failure root-cause (`incident_triage`), changelog categorization | Fresh OSS repos (split by time window/author) + `incident_triage` | Exact historical labels, merged tags, linked fix commit/file |
| **2. Entity Resolution & Dedup** | Product matching (`benchmarks/entity-matching/`), CRM/company dedup, citation linking, vendor normalization | WDC Products, Magellan/DeepMatcher, Wikidata/OpenAlex pairs | Exact pair/cluster ground truth + schema invariants |
| **3. Messy Document & Schema Extraction** | Legal clause & exception extraction, SEC KPI extraction, invoice reconciliation (`invoice_triage`), clinical screening | Fresh EDGAR/CUAD/CORD-v2/ClinicalTrials slices (no contaminated TAT-QA) + `invoice_triage` | Exact typed JSON schema + arithmetic/cross-field invariants |
| **4. Policy-Gated Support & Guardrails** | Refund/cancellation enforcement, prompt-injection action gateway (`policy_gate`), booking desk with tool preconditions | Fresh policy rulebooks + adversarial injection overlays + `policy_gate` | Exact DB state diff + policy/silent-failure trap checks |
| **5. Dirty Data Munging & Migration** | Vendor catalog cleaning (`catalog_clean`), CSV/JSON log normalization, schema migration & payload repair | Open-gov/GitHub messy tables + `catalog_clean` + `sembench-movies` | Deterministic Zod/TS validator + exact & unit invariants |
| **6. Stateful Multi-File Mini-Apps** | Helpdesk inbox router, PR review bot backend, expense approval desk, scheduling coordinator | Compact TS/Node app stubs with SQLite/in-memory DB and event streams | Integration suite checking final DB state, emitted effects & idempotency |

- **Phase 0 — First Working Loop (6 train + 2 standing real workflows, ~2,500+ cases):** Execute the first 8 real-feed acquisition briefs in [AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md](AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md) §4 (entity matching, SemBench movies, SEC EDGAR HTML+XBRL, GitHub issue routing, stateful GitHub issue queue, stateful publication errata, CUAD legal clauses, dirty open-data migration), while using the 4 existing fictional `frontier-authored-eval` suites strictly for Day-1 diagnostic/harness testing (never training). Run the GPT Terra Harness Comparison and complete one full Stage 1 → Stage 4 loop before scaling.
- **Phase A — Seed 30 Library (20 train / 5 standing / 5 sealed reserve, ~10,000+ cases):** Cover all 6 channels with at least 1 held-out workflow per channel.
- **Phase B — Expanded Library (60–90 train / 10–15 standing / 10–15 sealed reserve, ~35,000–60,000+ cases):** Scale only after Seed 30 proves paired confirmation gains, using parameterized real-source extractors behind the 5 admission gates, tiered rubric calibration, latency tiering, and corpus registry.
- **Beyond 120.** Target 300–500 or more verified training workflows plus separate evaluation sets. Scale from measured acquisition yield and coverage gaps. Preserve the same feed, scoring and exposure checks.

---

## 4. Stage 1 — Frontier Harvest, Diverse Implementations & Guide Iteration

Run the frontier teacher (GPT Terra, optionally complemented by a second frontier family or varied decompositions) across the train workflows:
1. Supply the workflow repo, the 3 NatLang skills, a visible `dev` slice, the workbench (`checkProject`, `runDevSuite`, `inspectTrace`, `kb`, `compile`), and the frozen local executor.
2. Direct it to build and adapt the codebase down the **Solve → Absorb → Compress** ladder (typed `.nl` functions, crisp TS bookkeeping, `Untrusted<T>`, curated KB lessons, calibrated `readout: decision`, guarded crisp fast paths).
3. **Generate multiple independent implementations per workflow (3–5 structurally distinct winners):** Vary decomposition style, instruction phrasing, compiled-decision vs. multi-stage structure, and KB layout (via diverse prompts, `branchAndSelect`, or multiple frontier models) so LFM3 learns to execute *general* NatLang codebases rather than memorizing one author's template. Deduplicate near-identical implementations and balance per-workflow sampling weights in Stage 4.
4. **Preserve full investigation & repair trajectories:** Keep winning episodes that experienced compiler errors, dev-suite failures, trace inspections, and successful repairs—do **not** restrict harvesting to spotless attempt-1 passes.
5. Score every finished app on `ctrl_val` (logging pass rate, 5-category failure taxonomy, silent-failure rate, and serving-cost multiplier) and keep only verified winners (≥+15 pts lift over minimal baseline or ≥80% on `ctrl_val`, low silent-failure rate, zero leakage).
6. Audit the first 8–10 runs to immediately fix compiler/runtime papercuts, error messages, and skills, then re-verify failed workflows.
7. **Outputs:** (a) Diverse verified multi-file app bank immediately feeding Stage 4 on `student_train` (starting in parallel with M1 using already-verified frontier apps); (b) **schema-matched, reasoning-stripped multi-turn supervisor traces** `(system, observable_h_t, a_t^*, tool_result, turn_outcome, val_score)` with frontier `<think>` blocks removed so Stage 2 matches test-time context exactly.

---

## 5. Stage 2 — Segmented Teacher-Likelihood Warmup RL for Inkling-2-Mini

Warm-start from our latest NatLang-trained Inkling-2-Mini checkpoint on Tinker (with 1 brief action-only warmup pass if newly added workbench tool names start near-zero probability — never training on frontier reasoning tokens, per `docs/RESEARCH_OPERATIONS.md`):

1. **Segmentation & repair-turn hygiene:** Split verified winning supervisor traces (including repaired multi-attempt trajectories) into single-turn segments `(h_t, a_t^*)` with frontier reasoning stripped from `h_t`.
   - **Preserve failures as context, train on repairs:** Keep failed edits, compiler diagnostics, and failing `inspectTrace` outputs inside the conditioning history `h_t`, and train (and prioritize) the subsequent **investigation, diagnosis, and successful repair actions** `a_t^*`. Mask out / exclude earlier broken edit turns that immediately triggered syntax/type errors from the supervised action-NLL target so Inkling learns how to *recover* from errors rather than how to *cause* them.
2. **On-policy thought sampling (E-step):** Sample `K = 4..8` on-policy reasoning traces `r_t^{(1..K)}` from Inkling-2-Mini given `h_t` (capped at 512–1,024 tokens).
3. **Dense teacher-likelihood reward (via Tinker `compute_logprobs`):**
   $$R(r_t^{(k)}) = \frac{1}{|a_t^*|} \log P_\theta(a_t^* \mid h_t, r_t^{(k)}) - \lambda_{\text{len}} \cdot \text{excess\_len}(r_t^{(k)}) - \lambda_{\text{echo}} \cdot \text{overlap}(r_t^{(k)}, a_t^*)$$
4. **Automatic leverage filtering:** Drop segments where within-group spread $\max_k R_k - \min_k R_k < \epsilon$ or `|a_t^*|` is trivially short (e.g., boilerplate `list_files`), focusing updates on high-leverage turns (architecture design, trace diagnosis, KB curation, compilation choices, error recovery).
5. **Two-Pass Masked Tinker M-step:** Because Tinker takes one `loss_fn` per `forward_backward` call, accumulate two passes before each `optim_step`:
   - **Pass 1 (`loss_fn="gspo"`):** Group-normalized advantages with nonzero weights **only on `<think>` tokens** (`0.0` on `a_t^*`), light KL anchor to prior checkpoint.
   - **Pass 2 (`loss_fn="cross_entropy"`):** Masked NLL **only on `a_t^*` tokens** (`0.0` on `h_t` and `<think>`) conditioned on top-1/top-2 highest-reward sampled thoughts `r_t^{(*)}`, gently scaled (`w_act = 0.25–0.5×`).
6. **Exit gate to Stage 3:** Live evaluation every 20–50 steps on 4–5 held-out workflows reaches **≥85% valid `natlang check`** and **25–55% active-band workflow pass rate** with zero format collapse.

---

## 6. Stage 3 — Mixed Joint + Heterogeneous End-to-End RL on Inkling-2-Mini

Extend `scripts/neuralese_data/tinker_rl_loop.py` and `natlang_neuralese/rl/tinker_rubrics.py` (`--worker-endpoint`, `compute_logprobs`, `--rl-think-weight`, `TrajectoryRecorder`, `program_authoring` rubric).

### 6.1 Mixed Executor Schedule (The Joint E2E RL Wrinkle)
Every Stage 3 RL step mixes two episode modes across the batch so co-evolution happens *both* instantaneously within Tinker and anchored to our real local model:
- **~50% Joint Self-Play Episodes (`Inkling-2-Mini` supervisor → `Inkling-2-Mini` executor):**
  - Both supervisor turns (building/adapting code, KB, and compilations) and hidden `ctrl_val` executor turns run on the current Tinker `Inkling-2-Mini` policy — **zero local GPU contention**.
  - Use a compact stratified `ctrl_val` batch (8–12 records) to keep Tinker sampling cost bounded, prioritizing workflows where Inkling-executor is in the `0.2–0.8` active band or under strong serving-cost/compilation pressure so the supervisor cannot coast on Inkling's raw intelligence.
  - **Split Credit Assignment (critical!):**
    - **Supervisor turns** receive the **episode-level `ctrl_val` reward** (normalized across the `K` competing supervisor attempts for that workflow).
    - **Each executor turn on validation record *j*** receives **record *j*'s own exact oracle outcome** (`1.0` pass / `0.0` fail minus silent-failure/loop penalties, zeroed if the authored app failed `natlang check`), normalized across the batch/group.
    - **Balanced role weighting:** Explicitly normalize supervisor vs. executor gradient share (e.g., 50/50 per step) so 60 executor turns never drown out 15 supervisor turns.
  - **Leakage-free portability-gap discovery (~20% of winning joint apps):** Asynchronously compute the **aggregate scalar gap** `score(Inkling) - score(LFM3)` on `ctrl_val` to identify *which authored apps* show the largest portability gap—**never** exporting any `ctrl_val` record or trajectory to Stage 4! Stage 4 then runs Inkling and frozen LFM3 independently on those flagged apps' **`student_train` records** to harvest actual portability-gap distillation trajectories with **zero `ctrl_val` leakage**.
- **~50% Heterogeneous Episodes (`Inkling-2-Mini` supervisor → frozen local `LFM3` executor):**
  - Keeps the supervisor permanently grounded in `LFM3`'s real capacity limits, Neuralese compaction, KB behavior, and compilation payoff—preventing "private language" drift where Inkling only writes apps for itself.
  - Scores on a latency-tier-sized stratified `ctrl_val` batch (`fast`: 16–24 records; `standard`/`heavy`: 6–12 records) served deterministically (`temperature=0`) on one dedicated GPU engine under `scripts/memory_ledger.py`, accelerated by content-addressed caching.

### 6.2 Two-Layer Reward Contract & Competing-Implementation Training
Follow the two-layer contract in [AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md](AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md) §6 so agents have wide freedom over **business success** while the shared framework controls **normalization, critical-violation dominance, efficiency incentives, and RL credit assignment**:

- **Agent-authored business score (`val_business_score ∈ [0, 1]`):** Frozen per workflow after competing-implementation calibration (5–7 calibration solutions + 1–2 held-out unseen solutions, zero unresolved rank inversions against blinded frontier outcome reviews). Encodes authentic domain business utility (exact match, pooled macro-F1 / F-beta, cost-weighted confusion utility, cluster F1) with zero embedded cost/loop terms.
- **Shared framework supervisor reward (applied identically across every workflow):**
  $$R_{\text{sup}} = \begin{cases} -0.25 & \text{if any } \texttt{critical\_violation} \text{ occurred (disqualified; ranks below every eligible attempt)} \\ \underbrace{\text{val\_business\_score}(\text{exec}, \text{app})}_{\in [0, 1]} + \mathbb{I}[\text{eligible \& passes floor}] \cdot 0.10 \cdot \text{cost\_bonus} - \text{penalties} & \text{otherwise} \end{cases}$$
- **Training against competing implementations (head-to-head incumbent anchor):** Within each Stage 3 RL group, evaluate all `K` competing rollouts **plus the pinned best incumbent implementation** (strongest verified frontier or prior-generation solution) on the **exact same matched `ctrl_val` batch, case order, executor, and allowance**. Include the incumbent's score as an explicit comparison anchor (e.g., pass-gated dominance bonus when a rollout beats the incumbent on business quality or matches quality at meaningfully lower serving cost with zero critical/silent regressions), ensuring Inkling learns to genuinely beat strong competing implementations rather than only winning weak intra-group comparisons.
- **`cost_bonus` (strictly pass-gated, disabled on critical violations):** Rewards lower executor **serving-cost multiplier** (tokens + calls relative to minimal baseline), driving the supervisor down the Solve → Absorb → Compress ladder (concise instructions, clean KB entries, `readout: decision`, crisp TS fast paths) rather than stuffing huge prompts.
- **Hard penalties (applied once by the shared framework):**
  - `natlang check` failure, timeout, or budget exhaustion → **0.0** (or `-0.15`; never dropped from advantage groups).
  - **Critical violation (duplicate payment, unauthorized state mutation, policy breach):** Disqualifies the program on the batch (`-0.25`, strictly below every eligible attempt, cost bonus disabled, rollout retained in training).
  - **Silent-failure penalty (`-0.25 × silent_failure_rate`):** Penalizes confident exit-0 wrong answers / prompt-injection compromises far more harshly than safe verifier rejections or valid escalations.
  - **Anti-loop penalty:** Penalize failing or bloated trajectories with `repeated_actions >= 4`.
  - **Overfitting-gap attenuation:** Attenuate reward when `dev_score - val_score > 0.35`.
  - **Anti-cheat gate:** Network-blocked sandbox + unseen `ctrl_val` source groups + lightweight ID/entity perturbations (defeating dev lookup hardcoding cleanly without penalizing legitimate crisp TS helpers).

---

## 7. Stage 4 — Inner LFM3 Co-Evolution & Alternating Student Swap

Run clean alternating generations (`Gen 1`, `Gen 2`, `Gen 3`, ...) so Tinker outer/joint RL and local/TPU inner LFM3 training reinforce each other without resource contention or split leakage.

### 7.1 Corpus Packaging (`student_train` ONLY — Zero `ctrl_val` / `confirm` Leakage)
From Stage 1 and Stage 3, collect:
1. **Harvested multi-file apps + `student_train` records (80–350+ per workflow):** Registered via `scripts/data_registry.py`; strictly excludes `ctrl_val_pool` and `confirm` so `LFM3_{g+1}` never memorizes next-generation controller reward splits.
2. **Winning Inkling executor trajectories (collected strictly on `student_train`):** For high-portability-gap apps identified during Stage 3 (plus diverse winning Stage 1/3 apps), run Inkling and current `LFM3_g` independently on **`student_train` records** and harvest the verified multi-file execution traces where Inkling succeeds and `LFM3_g` fails (filtering out monolithic mega-actions beyond 1.7B single-turn capacity). Zero `ctrl_val` or `confirm` trajectories ever enter Stage 4.

### 7.2 Two-Step Inner LFM3 Training (Native Neuralese + KB + Compilation Harness)
1. **Expert Iteration & Inkling→LFM3 Segmented Reasoning Distillation:**
   - Follow our proven trajectory hierarchy (`docs/RESEARCH_OPERATIONS.md`): `LFM3`'s own best-of-k verified successes on `student_train` first, then **segmented reasoning distillation from Inkling's winning executor trajectories** (replaying each turn's observable history through **`LFM3`'s own Neuralese + knowledge base + compilation runtime**, sampling `LFM3`'s own on-policy thoughts/compaction, and rewarding them for raising the likelihood of Inkling's verified tool call / typed answer + gentle masked action NLL and calibrated `readout: decision` logprob targets — never training `LFM3` on foreign Inkling reasoning tokens).
   - Target the exact failure categories surfaced by `eval_checkpoint.py` (`schema_type_rejection`, `decision_miscalibration`, `semantic_error`, `verifier_rejection`, `timeout_crash`).
2. **Priority-Pool Whole-Graph Neuralese GRPO (`grpo.py` on Colab TPU / training host):**
   - Segmented single-turn distillation cannot optimize multi-step producer→consumer Neuralese gradients directly; whole-graph pass-through GRPO on `student_train` closes that loop end to end!
   - Feed harvested multi-file apps via `--priority-pool` (preventing dilution inside the 75k flat pool) with `--rl-post-think-share 0.50` / `--rl-think-weight 0.20` and our anti-loop guards:
     - **~50–60%** newly harvested multi-file AI-as-function apps (active-band `0.1–0.9` on `student_train`, exercising skills, KB, and compiled decisions),
     - **~20%** scaled 8-axis cognitive-contrast tasks grounded in realistic app scenarios,
     - **~20–30%** core long-context / Neuralese / multi-doc / general NatLang tasks.

### 7.3 Student Swap & 2×2 Factorial Generation Gate (`Gen g → Gen g+1`)
Before promoting `LFM3_{g+1}` behind the local student endpoint for `Gen g+1`:
1. **Separate routine evaluation from fresh confirmation:** Screen candidate checkpoints routinely on the **Standing Progress Gate** + core `held-v3`. Open the **Fresh Confirmation Reserve** only for actual generation promotion decisions (and retire/replenish reserve workflows over time so confirmation never exhausts).
2. **Run the full 2×2 factorial matrix** across held-out workflows (in both **`cold`** and **`adapting`** modes, reusing `Inkling_g`'s already-frozen confirmation codebases so no extra old-supervisor calls are needed):
   - `(Inkling_g, LFM3_g)` — baseline pair.
   - `(Inkling_g, LFM3_{g+1})` — **isolates pure executor gain** on fixed codebases (accompanied by fixed frozen frontier-authored reference apps such as `pack-20261213-v1` and `held-v3`).
   - `(Inkling_{g+1}, LFM3_g)` — **isolates pure supervisor gain** against the fixed prior executor.
   - `(Inkling_{g+1}, LFM3_{g+1})` — **measures combined co-evolution gain & synergy**.
3. **Strict promotion rule (prevents a stronger supervisor from masking a deteriorating executor):**
   - Promoting `LFM3_{g+1}` requires **non-regression (and positive or cost-adjusted paired lift, 95% whole-group bootstrap CI) on fixed codebases** `(Inkling_g, LFM3_{g+1})` vs `(Inkling_g, LFM3_g)` and fixed frontier-authored apps, non-increasing silent-failure rate, and zero regression on `held-v3`.
   - Promoting `Inkling_{g+1}` requires positive paired lift (or meaningfully lower serving-cost multiplier at equal accuracy) on `(Inkling_{g+1}, LFM3_g)` vs `(Inkling_g, LFM3_g)`.
4. Archive immutable manifests, code revisions, and checkpoint provenance; promote the verified checkpoint(s); record the full 2×2 table in `plans/neuralese/DECISIONS.md`; start `Gen g+1`.

---

## 8. Concrete Execution Roadmap (Two Parallel Tracks from Day 1)

**Sourcing input to both tracks.** Use the [data-first sourcing guide](AI_AS_FUNCTION_USE_CASE_MINING.md) (paired public data streams first, plus a focused quarterly review of top n8n/Zapier/Make/GitHub Actions templates and product dogfooding) to replenish real workflows cleanly. Keep [agent-designed games and simulations](AI_AS_FUNCTION_GAMES_AND_SIMULATIONS.md) strictly as an independent runtime/showcase track decoupled from data acquisition and training pools.

Per `docs/RESEARCH_OPERATIONS.md` ("coding never holds back training"), **Track A (Immediate Executor Training)** runs from Day 1 in parallel with **Track B (Supervisor Workbench & Co-Evolution)** instead of waiting for M1/M2 to finish:

| Milestone | Track | Deliverable | Target Verification |
|---|---|---|---|
| **M0 — Immediate Executor Feed (Day 1)** | Track A | Package real-feed verified frontier-authored apps (`entity-matching` + `sembench-movies` + first real train feeds from `AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md` §4 with 3–5 diverse implementations per train workflow) on separate `student_train` records and feed into LFM3 priority-pool training immediately (keeping fictional diagnostic suites and confirmation splits 100% out of training). | Registered `student_train` pools live in LFM3 EI/SFT + priority-pool GRPO; zero leakage into confirmation or fictional diagnostic suites. |
| **M1 — KB & Adaptation Tweaks + In-NatLang Supervisor Workbench** | Track B | Write supervisor-reducer `DECOMPOSITION.md`; land the KB tweaks (ephemeral branch/overlay bridge to `ScopedExperienceKB` + `NatlangLibrarian`, dual-view Stage-A/Stage-C curation, strict `exclude_tasks`) and adaptation tweaks (hot-rebuilding `PreparedSuite` across edits, per-site `fn:<siteId>` filtering in `createMemoryProbeMethod`, artifact-persisting `decision-compile`/`crisp-promote` over `dev_fit`+`dev_canary`); wire the compact workbench (`delete_file` + `checkProject`, `runDevSuite`, `inspectTrace`, `kb`, `compile`) + external skill binding via `disclosure.ts`; update `skills/natlang-authoring` & `skills/natlang-adaptation`. | Targeted `ts-host` & KB-bridge unit/integration tests; `scripts/check-main.sh --quick` green. |
| **M2 — First Working Loop (6 Train + 2 Standing Real Workflows) & GPT Terra Harness Comparison** | Track B | Execute the first 8 real-feed acquisition briefs in `AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md` §4 (~2,500+ real cases, 4-way split, 5 admission gates + latency tiering, tiered competing-implementation rubric calibration with zero rank inversions). Run timeboxed GPT Terra comparison (NatLang Workbench vs. Codex: 4 existing diagnostic suites first, then the 8 real workflows). | All 8 workflows pass all 5 admission gates, contamination checks, and rubric rank-agreement; side-by-side `cold`/`adapting` score, silent/critical-failure rate, serving cost, and trace-quality table recorded in `DECISIONS.md`. |
| **M3 — Stage 1 Diverse Harvest** | Track A+B | Harvest 3–5 structurally distinct verified multi-file apps per train workflow + schema-matched, reasoning-stripped supervisor traces (preserving full investigation/repair turns) across the slice and expanding toward Seed 30 (20 train / 10 held-out split across Progress Gate + Confirmation Reserve). Fix top runtime/skill friction surfaced in audit. | ≥30–60 diverse verified multi-file apps feeding LFM3 `student_train` (balanced per workflow); ≥200–400 multi-turn supervisor traces including verified repair sequences. |
| **M4 — Stage 2 Segmented Likelihood Warmup** | Track B | Implement two-pass Tinker trainer (`gspo` on `<think>` + masked `cross_entropy` on `a_t^*` with spread filtering, anti-echo guard, and broken-edit masking so failures serve as `h_t` context while repairs are trained) in `scripts/neuralese_data/tinker_segmented_distill.py`; warm up Inkling-2-Mini from latest NatLang checkpoint. | Inkling-2-Mini hits ≥85% valid `natlang check` and 25–55% live unseen workflow pass rate with zero format collapse. |
| **M5 — Stage 3 Mixed Joint/Heterogeneous RL ↔ Stage 4 LFM3 Co-Evolution (Gen 1)** | Track A+B | Wire multi-file workflow environments (latency-tiered batches), 50/50 joint + heterogeneous executor scheduling, split supervisor/executor credit assignment, and scalar-only portability-gap ranking into `tinker_rl_loop.py`; collect Inkling→LFM3 portability-gap distillation traces strictly on `student_train` → train LFM3 inside its Neuralese + KB + compilation harness + whole-graph priority-pool GRPO → gate promotion with the **2×2 factorial matrix** on Fresh Confirmation Reserve + `held-v3`. | Verified 2×2 paired lift (fixed-codebase executor gain AND fixed-executor supervisor gain, `cold` & `adapting`), non-increasing silent-failure rate, lower serving-cost multiplier, and `held-v3` non-regression. |
| **M6 — Scale Library (30 → 120 → 300–500+ training workflows) & Gen 2+** | Track A+B | Parameterize real-source harvesters across all 6 channels behind the 5 admission gates, latency tiering, and `data_registry.py`; replenish the Fresh Confirmation Reserve as generations advance. | Continuous 2×2 confirmation gains across generations with zero split leakage or confirmation exhaustion. |

---

## 9. Key Risks & Mitigations

- **Co-evolution `val` leakage in Gen 2+ (including via portability-gap distillation):** Eliminated structurally by the **4-way split** — `ctrl_val` yields only an aggregate scalar portability-gap ranking per app, while Stage 4 collects all distillation trajectories and runs all GRPO training strictly on `student_train` (never touching `ctrl_val_pool` or `confirm`).
- **Combined evaluation masking a regressing executor or exhausting confirmation workflows:** Mitigated by the **2×2 factorial gate** (`old/new supervisor × old/new executor` + fixed frontier-authored reference apps) and splitting held-out workflows into a **Standing Progress Gate** vs. a replenished **Fresh Confirmation Reserve**.
- **Scoring-time gate excluding NatLang's highest-value stateful/long-doc apps:** Avoided by treating scoring speed as **latency-tier scheduling metadata** (`fast` / `standard` / `heavy`) rather than an admission rejection.
- **Overfitting LFM3 to one codebase template or starving repair behavior:** Mitigated by harvesting **3–5 structurally distinct implementations per workflow** (balanced per workflow in Stage 4) and keeping **failed edits + trace inspections as `h_t` context** while training on the subsequent **investigation and successful repair turns** (masking out broken edit turns from action-NLL targets).
- **Supervisor tool bloat hurting RL exploration:** Mitigated by the compact **5-verb workbench** with deeper adaptation workflows progressively disclosed through bound skills.
- **KB/writer key-space drift or cross-episode KB pollution:** Mitigated by ephemeral copy-on-write KB overlays during speculative proposals and Stage 3 RL, dual-view text + variational slot curation under `NatlangLibrarian` with writer-space compatibility checks and re-encoding on generation swaps, and fail-closed `HeldAdmission` + pre-top-k `exclude_tasks`.
- **Multi-file prompt bloat or non-persisting adaptation wrappers:** Mitigated by per-site (`fn:<siteId>`) filtering in `createMemoryProbeMethod`, hot-rebuilding `PreparedSuite` across structural refactors on one shared Pareto ledger, and persisting calibrated decision and crisp fast-path artifacts directly into the committed project folder.
- **Joint self-play "private language" drift or executor-turn gradient washout:** Mitigated by **50/50 mixed joint + heterogeneous (LFM3) episodes**, **split credit assignment** (episode reward for supervisor, per-record exact oracle reward for each executor turn, 50/50 role loss weighting), compact 8–12 record joint batches, and strong serving-cost/compilation pressure.
- **Single-turn Inkling→LFM3 distillation missing latent Neuralese or overflowing 1.7B single-turn capacity:** Mitigated by prioritizing LFM3's own best-of-k successes + `student_train` portability-gap wins, filtering mega-actions, replaying inside LFM3's live Neuralese + KB + compilation runtime, and polishing with **whole-graph Neuralese pass-through GRPO**.
- **Overfitting KB entries / crisp fast paths to small dev slices:** Mitigated by internal `dev_fit` / `dev_canary` splits inside `runDevSuite`, 0-FP promotion gates, rotating `dev_pool` draws, `dev - val` gap attenuation, and heavy silent-failure penalties on `ctrl_val`.
- **Stage 2 `<think>` echo hacking & trivial-turn noise:** Mitigated by `λ_echo` overlap penalty, thought-sensitivity spread filtering (`max - min >= ε`), reasoning-stripped schema-matched `h_t`, thought length cap, KL anchor, and two-pass GSPO + masked EM NLL.
- **Prior-training contamination & imbalanced-task gate bugs:** Mitigated by `held_eval.exclusion_ids()` and corpus-registry checks before admission, clean held-out confirmation workflows, and macro-F1 / exact full-record gating.

---

## 10. Scaling to Primary Training: Native Neuralese, Seesaw KB Co-Training & Sample-Efficient Adaptation

When shifting the bulk of LFM3 and Inkling training onto this pipeline, three native NatLang capabilities must remain first-class defaults (each with an explicit opt-out switch):

### 10.1 Native Neuralese Throughout & Idiomatic NatLang
- **Executor native-state execution & pass-gated Neuralese bonus:** All Stage 3 heterogeneous episodes (`Inkling → LFM3`) and Stage 4 LFM3 training run in `native-state` mode with learned compaction enabled (`neuralese_variant_share = 0.30` on `student_train` episodes). `score_workflow_executor_case` awards a pass-gated `+0.05` bonus (opt-out `neuralese_bonus=0.0`) only when a case passes cleanly with zero silent/critical violations using native Neuralese or learned compaction.
- **On-policy Neuralese distillation + multi-file compaction replay:** Stage 4 Inkling→LFM3 distillation never copies Inkling's plain-English `<think>` verbatim; LFM3 samples its own native-Neuralese `<think>` and compaction steps conditioned on Inkling's verified tool-call/result targets, while keeping `compact-params`/`compact-value` operator replay active and harvesting new cross-call compaction chains from real multi-file apps.
- **Pass-gated Idiomatic NatLang supervisor signal:** `extract_idiomatic_app_signals` and `score_workflow_supervisor_batch` award a bounded `+0.04` bonus (opt-out `idiomatic_bonus_weight=0.0`, strictly gated on passing the quality floor with ≤5% silent failure and zero critical violations) for clean NatLang structure: typed `.nl` + `.d.nl.ts` imports, `Untrusted<T>` taint boundaries, `readout: decision`, and crisp deterministic invariants—while rejecting monolithic prompt dumps and never imposing file/token count floors.

### 10.2 Seesaw Dual-View KB & Compiler Integration
The AI-as-function library provides hundreds of real calls per `.nl` site across disjoint source groups—the exact regime where Seesaw (`run_t2.py` + `train_kb_only_rl.py` + `PerCallNeuralHKBCompiler`) thrives:
- **Live Seesaw writer in transactional overlays:** `build_live_writer_encoder` in `kb_overlay.py` plugs the live Seesaw neural KB writer into `TransactionalKBOverlay`, so every supervisor `kb.curate` writes both Stage-A text and Stage-C variational `(key, mu, log_sigma)` slots with tracked writer provenance (and automatic re-encoding via `reencode_for_writer` whenever `LFM3` or the writer advances a generation).
- **Forward-only variational KB-RL feed (`SeesawKBRolloutExporter`):** During `student_train` execution (failing closed on `ctrl_val_pool` and `confirm`), `SeesawKBRolloutExporter` logs `(scope, record_id, group, reward, z_sample, old_log_q, retrieval logprobs)` directly into `scripts/neuralese_data/train_kb_only_rl.py` to refine KB posteriors and retrieval keys with zero 1.7B backprop.
- **Alternating Seesaw T2 refresh per generation:** Each generation alternates (A) freezing `LFM3` and updating the Seesaw KB writer + `CompiledSiteHead` + `LearnedBankBasis` + FO-MAML on verified `student_train` app calls (with mandatory shuffled-KB and `null_kb_prob` restraint checks), and (B) freezing the KB writer/compiler while training `LFM3` to exploit live neural KB + compiled site headers.
- **Supervisor KB net-lift & bloat guard:** `score_workflow_supervisor_batch` compares hidden `ctrl_val` score with curated KB vs. `kb_baseline_score` (rewarding positive net lift up to `+0.05` and penalizing KB bloat/poisoning that degrades hidden validation).

### 10.3 Driving Sample-Efficient Adaptation (`adapt()` & Cold → Adapting Lift)
- **Multi-budget adaptation curriculum in Stage 3:** Alternate cold-authoring episodes with **incumbent-repair / adaptation episodes** (starting from an imperfect/slow codebase + failure traces) across rotating `(dev_examples_k ∈ {2, 4, 8, 16}, max_supervisor_calls)` budgets so the supervisor masters causal diagnosis (`inspectTrace`), minimal targeted refactors, compact KB curation, and `compile` (`decision-compile` / `crisp-promote`) rather than blind rewrites.
- **Adaptation-efficiency & `adapting > cold` reward:** `score_workflow_supervisor_batch` rewards verified unseen lift over the starting codebase normalized by dev examples and supervisor calls spent, plus verified `adapting > cold` lift on unseen streams (up to `+0.08`, strictly pass-gated and zeroed on critical violations).
- **Fast student adaptation meta-training:** Keep Seesaw's FO-MAML (`--meta-every`) active across multi-file app sites and mix online few-shot KB absorption episodes (2–4 solved source groups → ephemeral KB → unseen source group) into Stage 4 so `LFM3` rapidly absorbs new lessons without catastrophic forgetting.
