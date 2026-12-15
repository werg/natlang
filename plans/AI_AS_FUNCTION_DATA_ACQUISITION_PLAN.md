# AI-as-Function Data Acquisition and Reward Rubrics

**Status:** Active plan (streamlined, data-and-oracle-first)  
**Date:** 2026-12-15  
**Companion to:** [AI-as-Function Co-Evolution Plan](AI_AS_FUNCTION_COEVOLUTION_PLAN.md), [Use-Case & Catalog Sourcing Guide](AI_AS_FUNCTION_USE_CASE_MINING.md).

Acquire recurring AI-as-function jobs together with **real messy decision-time inputs** and **deterministic, independent ground-truth outcomes**. Every workflow delivers a clean public brief, a typed application boundary, an isolated 4-way source-group split, and a verified executable rubric.

---

## 1. Core Definitions

- **One workflow:** A distinct recurring job with a typed application boundary, an observable decision or state effect, and a distinct failure mode. Renaming a domain, swapping a prompt, or adding another implementation does not create a new workflow.
- **One case:** One complete decision-time unit of work (a catalog match with its candidate pair, a filing with its tables, an entire ordered ticket/event history), including negative matches and legitimate no-action/abstention outcomes. Replays, retries, and author variants add zero cases.
- **One source group:** All related cases that could leak one another's answers (same repo/thread, same issuer/amendment chain, same connected product family, same publication lineage). Splits partition whole source groups only; no group may exceed 20% of a split.
- **One implementation:** An independently authored NatLang solution. Harvest **3–5 structurally distinct passing implementations** per training workflow (including successful trace-repair trajectories) and cap each workflow's Stage 4 sampling weight independently of its implementation count.

---

## 2. Realistic, Complexity-Aware Volume Targets

Require enough cases for statistical power and zero split leakage **without** setting inflated floors that exclude stateful multi-event apps or long-document workflows.

### Library Milestones

| Milestone | Train workflows | Standing eval | Fresh reserve | Approximate real cases |
| --- | ---: | ---: | ---: | ---: |
| **First working loop** | 6 | 2 | 0 | ~2,500+ |
| **Seed library** | 20 | 5 | 5 | ~10,000+ |
| **Expanded library** | 60–90 | 10–15 | 10–15 | ~35,000–60,000+ |

- Keep the 4 fictional suites in [frontier-authored-eval](../benchmarks/frontier-authored-eval/DECOMPOSITION.md) strictly as **diagnostics and harness-comparison benchmarks** (never in training!) until backed by qualifying real feeds.
- Cover all 6 sourcing channels at the Seed 30 milestone (at least 1 held-out workflow per channel). Do not scale past 30 until the Seed 30 co-evolution loop proves paired confirmation gains.

### Per-Workflow Split Floors (Scaled by Workflow Complexity)

| Workflow type | `dev_pool` (visible) | `student_train` (Stage 4 only) | `ctrl_val_pool` (Stage 3 only) | Standing eval | Fresh reserve | Total floor |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| **Train · heavy / stateful / long-doc** | 16–24 | 150–300 | 60–120 | 40–80 | 0 | **~270–500** |
| **Train · fast / tabular / classification** | 20–24 | 300–1,000 | 100–250 | 80–200 | 0 | **~500–1,500** |
| **Standing evaluation workflow** | 16–24 | 0 | 0 | 80–200 | 0 | **~100–220** |
| **Sealed fresh confirmation workflow** | 16–24 | 0 | 0 | 0 | 80–200 | **~100–220** |

- Across **3–5 diverse NatLang implementations**, even a 200-case stateful `student_train` split yields **600–1,000 distinct multi-file execution episodes** per workflow.
- Across **10 held-out workflows** (5 standing + 5 fresh reserve), 100–200 cases each delivers **1,000–2,000 completely unseen confirmation cases**.
- A sealed workflow opens only at generation promotion; once reused repeatedly, retire it to the standing gate and replenish from new time windows or sources.
- Keep natural class prevalence for headline reporting; ensure at least 10–15 examples of each decision-critical rare class per scored pool (or explicitly mark that rare-class claim unsupported).

---

## 3. Complexity Requirements

Classify each workflow from its brief before seeing model scores. Pure parsing, joins, arithmetic, or schema validation do not qualify; every workflow must require genuine semantic judgment paired with exact bookkeeping or state checks. Never impose minimum file/call/token counts on submitted solutions—reward clean simplification and compilation.

| Level | Required behavior | Typical NatLang shape | First 8 / Seed 30 |
| --- | --- | --- | ---: |
| **Focused function** | Resolve substantive ambiguity among plausible alternatives with an explicit exception or abstention rule | 1–2 `.nl` functions + typed host & exact validator | 2 / 6 |
| **Composed workflow** | ≥2 dependent judgments over multiple fields/sources + exception path + cross-field invariant | 3–6 `.nl`/`.ts` files + lookup/service + exact reconciliation | 4 / 15 |
| **Stateful application** | ≥3 interacting judgments across events/documents with persistent state and an observable recovery path (an earlier event must change a later correct decision) | Callable folders + SQLite/in-memory service + integration suite | 2 / 9 |

Attach 2 real neighboring cases where a material distinction flips the answer and 2 where incidental wording/format variation preserves it.

---

## 4. First Eight Concrete Acquisition Briefs (Data-and-Oracle-First)

Start immediately with real feeds that already have clean, verifiable input→outcome joins—skipping contrived proxies where a 1-line SQL lookup solves the task.

| Role & level | Recurring job & real public source | Deterministic oracle | Source group |
| --- | --- | --- | --- |
| **Train · focused** | Product variant & listing matching ([entity-matching](../benchmarks/entity-matching/DECOMPOSITION.md) WDC/Magellan) | Adjudicated pair/cluster ground truth including hard near-variants | Connected product family |
| **Train · composed** | Movie credit normalization & alternate-title reconciliation ([sembench-movies](../benchmarks/sembench-movies/DECOMPOSITION.md)) | Independently linked credits and canonical title IDs (stripped from inputs) | Work & remakes |
| **Train · composed** | SEC EDGAR financial metric reconciliation (raw HTML 10-K/10-Q tables → period, segment, scale, value) | Independently aligned XBRL structured facts (embedded tags stripped from HTML) | Issuer & amendment chain |
| **Train · composed** | GitHub issue triage & maintainer routing (raw issue + repo `CODEOWNERS` + policy at filing time) | Maintainer assignment / labels corroborated by rules and merged fix PR | Repository & issue thread |
| **Train · application** | Stateful GitHub issue queue maintenance (reopen, transfer, duplicate-link, stale-close event streams) | Event-replay integration check over queue state, emitted alerts, and idempotency | Repo & linked issue cluster |
| **Train · application** | Stateful publication/errata index maintenance (OpenAlex/arXiv corrections, retractions, version links) | Independently recorded supersession graph and final active index state | Publication lineage |
| **Standing · composed** | Legal contract clause & exception extraction (fresh CUAD / public filing slice, unseen issuers) | Exact typed clause/exception JSON + cross-field invariants | Company / contract family |
| **Standing · composed** | Dirty open-data catalog & schema migration (messy CSV/JSON tables → strict Zod/TS schema + units) | Exact validator + unit conversion & row-level invariants | Publisher / table lineage |

At the Seed 30 milestone, expand across all 6 channels (GitHub ops, entity resolution, messy document extraction, policy-gated support/guardrails with adversarial injection overlays, dirty data munging, and stateful multi-file mini-apps). See [AI_AS_FUNCTION_USE_CASE_MINING.md](AI_AS_FUNCTION_USE_CASE_MINING.md) for fast catalog-guided discovery of additional real jobs.

---

## 5. Practical 3-Step Workflow Builder Loop

Keep acquisition fast and low-ceremony—1–2 agents build, verify, and ship a complete workflow package without an 8-stage handoff bureaucracy:

1. **Step 1 — Feed, Brief & Verifier (1 builder agent):**
   - Pin a real public source snapshot and build a repeatable extractor that separates decision-time inputs from future outcomes and strips leakable IDs.
   - Partition whole source groups into the 4 splits (`dev_pool`, `student_train`, `ctrl_val_pool`, `confirm`) and check against `held_eval.exclusion_ids()` and [BENCHMARK_SPEC.md](BENCHMARK_SPEC.md#contamination-what-our-own-models-have-already-seen).
   - Write the public brief, typed host boundary, and deterministic two-layer verifier (Section 6).
2. **Step 2 — Automated Admission & Tiered Rubric Verification:**
   - Run [scripts/ai_as_function_admission.py](../scripts/ai_as_function_admission.py) to verify 4-way split hygiene (disjoint groups, ≤20% group share, `<0.8` trigram overlap, zero held collisions), the **5 admission gates** (determinism & dummy ≤0.25, heuristic ≤0.50, minimal local student ≤0.65, policy-guided frontier ≥0.80, zero leakage), and record the **latency tier** (`fast` / `standard` / `heavy` — scheduling metadata only, never an admission rejection).
   - Run the tiered competing-implementation rubric check (Section 6) before freezing the verifier.
3. **Step 3 — Multi-Implementation Authoring & Registry Publish:**
   - Author **3–5 structurally distinct passing NatLang implementations** per train workflow (keeping full investigation and repair traces), register immutable manifests and source hashes via `scripts/data_registry.py`, and feed `student_train` immediately into LFM3 training.

---

## 6. Two-Layer Reward Rubric Protocol (Bounded Freedom + Tiered Calibration)

**Give agents wide freedom over what constitutes business success; keep normalization, critical-failure dominance, efficiency incentives, and RL credit assignment strictly under one shared framework.** Implemented in [workflow_rubric.py](../training/neuralese/natlang_neuralese/rl/workflow_rubric.py) (`natlang.workflow-rubric/1`), wired into [tinker_rubrics.py](../training/neuralese/natlang_neuralese/rl/tinker_rubrics.py) and [eval_checkpoint.py](../benchmarks/frontier-authored-eval/eval_checkpoint.py).

### Two-Layer Contract

| Layer | Owner | Allowed freedom / fixed invariants |
| --- | --- | --- |
| **Business layer** (`score_case` + `aggregate_business_score`) | Task rubric (frozen per workflow) | **Wide freedom** to define obligations, canonicalization, allowed alternatives, valid abstentions, explicit `critical_violation` triggers, and authentic domain aggregation (exact match, pooled macro-F1 / F-beta, cost-weighted confusion utility, cluster F1, or bounded multi-item utility). **4 automatic invariants enforced by `validate_business_aggregator_invariants`:** (1) strictly in `[0, 1]` with dummy ≤0.25 and reference = 1.0; (2) monotonic (fixing a failure never lowers score; failed core decisions never outscore valid passes/abstentions); (3) **business outcomes only** — zero token/latency/loop leakage; (4) finite mini-batch safety on 8–24 case RL batches. |
| **Shared framework layer** (`workflow_rubric.py` / `tinker_rubrics.py`) | Shared platform code | Owns matched-batch pairing, **critical-violation disqualification** (`-0.25`, ranking strictly below every eligible attempt and disabling cost/incumbent bonuses while keeping the failed rollout in training), single-applied **silent-failure (`-0.25×`), anti-loop, overfitting-gap, pass-gated serving-cost, and incumbent-dominance** terms, plus split supervisor/executor RL credit assignment. |

### Tiered Competing-Implementation Calibration (Cost-Effective Rigor)

Always write unit tests for valid alternatives and adversarial defects (empty output, blanket escalation, wrong units, duplicate effects, right return value + wrong DB write), then calibrate the rubric against competing implementations using the right tier:

- **Tier A — Fast 3-Contender Check (for exact-oracle training workflows where ground truth is unambiguous, e.g., entity pairs, SEC XBRL, GitHub labels, exact DB state):**
  - Run 3 contenders on 15–20 pilot cases: (1) strong reference, (2) plausible-flawed / shortcut contender, (3) minimal baseline. Verify exact ordering, zero critical-defect escapes, and invariant checks.
- **Tier B — Full Competing-Implementation Blinded Calibration (for custom-utility business rubrics and ALL held-out standing/confirmation workflows):**
  - Generate **5–7 competing solutions spanning the quality spectrum** (careful reference, independent second strong decomposition, 1–2 flawed solutions, 1–2 shortcut/reward-hacking solutions, weak baseline) on 25–40 pilot cases.
  - Have a separate frontier reviewer inspect the anonymized actual outcomes and effect logs (blinded to code and rubric scores) and produce a **tiered and pairwise business ranking**.
  - Verify **zero strict inversions** and 100% critical-violation agreement (`check_rubric_rank_agreement`), repairing any rubric flaw against primary evidence.
  - **Held-out rubric validation:** Verify **1–2 newly generated competing implementations not seen during rubric repair** pass the same blinded check before freezing.

### Per-Case & Batch Scoring Rules
- **Executor learning** uses exact per-case `CaseResult` (`score_workflow_executor_case`). Retain check-level diagnostics for trace inspection without giving easy sub-fields an independent vote on a failed core business outcome.
- **Supervisor learning** evaluates all `K` competing rollouts **plus the pinned best incumbent implementation** on the exact same matched hidden batch, order, executor, and budget (`score_workflow_supervisor_batch`). Compute pooled macro-F1 / F-beta / utility from pooled counts across the batch (never averaging per-record F1).
- **Stateful streams** score the whole event sequence once; a later correction cannot erase an earlier forbidden side effect.
- **Evaluation** reports business quality, exact pass rate, critical & silent error rates, valid escalations, timeouts, serving-cost multiplier, and p50/p95 latency separately across `cold` and `adapting` modes, with paired whole-group 95% bootstrap intervals.
