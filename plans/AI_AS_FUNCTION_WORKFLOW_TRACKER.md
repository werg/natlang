# AI-as-Function Workflow Discovery, Admission & Co-Evolution Tracker

**Started:** 2026-12-15  
**Workspace Root (raw snapshots, pilots, splits, traces):** `/home/werg/data/ai-as-function-20261215/`  
**Append-Only Discovery Ledger:** `/home/werg/data/ai-as-function-20261215/discovery_ledger.jsonl`  
**Plans:** [AI_AS_FUNCTION_COEVOLUTION_PLAN.md](AI_AS_FUNCTION_COEVOLUTION_PLAN.md), [AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md](AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md), [AI_AS_FUNCTION_USE_CASE_MINING.md](AI_AS_FUNCTION_USE_CASE_MINING.md)

---

## Target Milestones

1. **First Working Loop:** 6 train + 2 standing eval real workflows (~2,500+ real cases) + live supervisor harness check on the 4 diagnostic suites (`benchmarks/frontier-authored-eval/`).
2. **Seed 30 Library:** 20 train + 5 standing eval + 5 sealed fresh confirmation workflows (~10,000+ real cases) across all 6 channels.
3. **Co-Evolution Stages:**
   - **Stage 1:** 3–5 structurally distinct passing NatLang implementations per train workflow (preserving failed-attempt → investigation → repair traces) + immediate executor feed.
   - **Stage 2:** Teacher-likelihood segmented warmup distillation into Inkling-2-Mini (`scripts/neuralese_data/tinker_segmented_distill.py`).
   - **Stage 3:** Joint + heterogeneous E2E RL (`scripts/neuralese_data/tinker_rl_loop.py` with `--joint-selfplay-ratio`, per-case executor rewards, 50/50 gradient balance, hidden-split redaction).
   - **Stage 4:** Fresh LFM3 executor distillation strictly on `student_train` + 2×2 promotion gate.

---

## Active Acquisition Wave 1 (First 8 + Creative Discovery)

| Slot | Workflow ID | Role & Profile | Channel | Collector (Astra Medium) | 10-Sample Pilot | Rubric Calib | 5-Gate Admission | Diverse Impls (3–5) | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `entity-variant-matching` | Train · `train_fast` (focused) | Entity Resolution | Track A1 | Launching | Pending | Pending | Pending | WDC/Magellan clean 4-way split, zero contamination against `held_eval.exclusion_ids()` & prior splits |
| 2 | `movie-credit-reconciliation` | Train · `train_fast` (composed) | Dirty Data / Media | Track A1 | Launching | Pending | Pending | Pending | `sembench-movies` alternate-title & credit reconciliation, canonical IDs stripped |
| 3 | `sec-edgar-xbrl-reconcile` | Train · `train_heavy` (composed) | Messy Docs / Filings | Track A2 | Launching | Pending | Pending | Pending | Raw HTML 10-K/10-Q tables (XBRL tags stripped) joined to SEC CompanyFacts XBRL ground truth |
| 4 | `open-data-schema-migration` | Standing · `standing_eval` (composed) | Dirty Data Munging | Track A2 | Launching | Pending | Pending | N/A (standing) | Real public open-data CSV/JSON tables → strict Zod/TS schema + unit conversions |
| 5 | `github-issue-routing` | Train · `train_fast` (composed) | GitHub Ops | Track A3 | Launching | Pending | Pending | Pending | Real OSS issues + `CODEOWNERS` + policy at filing time corroborated by merged fix PRs |
| 6 | `stateful-errata-or-queue` | Train · `train_heavy` (stateful app) | Stateful Streams | Track A3 | Launching | Pending | Pending | Pending | Ordered event stream (GitHub issue queue or OpenAlex/arXiv errata/retraction supersession) |
| 7 | `legal-clause-exceptions` | Standing · `standing_eval` (composed) | Messy Docs / Legal | Track A4 | Launching | Pending | Pending | N/A (standing) | Fresh unseen-issuer legal clauses & exceptions (CUAD / public SEC exhibits) |
| 8 | `creative-discovery-leads` | Seed 30 Pipeline | Cross-Channel | Track A4 | Launching | Pending | Pending | Pending | Open-ended mining of automation catalogs + unconventional paired public feeds |

---

## Track B — Live Supervisor Workbench & Diagnostic Harness Check

- **Diagnostic suites (STRICTLY NEVER IN TRAINING):** `benchmarks/frontier-authored-eval/suites/{invoice_triage,incident_triage,catalog_clean,policy_gate}`
- **Status:** Initializing live supervisor runner check + Codex Astra/Terra head-to-head diagnostic comparison.

---

## Decision & Rejection Log

- **2026-12-15:** Fixed `scripts/ai_as_function_admission.py` to support complexity-scaled split profiles (`train_fast`, `train_heavy`, `standing_eval`, `fresh_confirm`) aligned with `AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md` §2 while preserving backward compatibility.
- **2026-12-15:** Workspace root placed on local NVMe (`/home/werg/data/ai-as-function-20261215/`, 135 GiB free) rather than `/mnt/external` (70 GiB free) to avoid crowding Wave-19 checkpoints.
