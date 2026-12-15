# AI-as-Function Workflow Discovery, Admission & Co-Evolution Tracker

**Updated:** 2026-12-15 20:39 CET  
**Workspace Root (raw snapshots, pilots, splits, traces):** `/home/werg/data/ai-as-function-20261215/`  
**Master Discovery Ledger:** `/home/werg/data/ai-as-function-20261215/discovery_ledger.jsonl` (**170+ verified cards** across A1–A16)  
**Plans:** [AI_AS_FUNCTION_COEVOLUTION_PLAN.md](AI_AS_FUNCTION_COEVOLUTION_PLAN.md), [AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md](AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md), [AI_AS_FUNCTION_USE_CASE_MINING.md](AI_AS_FUNCTION_USE_CASE_MINING.md)

---

## Admitted & Active Workflows — **SEED 30 COMPLETE (30/30)!**

**Current Scoreboard:** **30 Admitted Real Workflows** (**20/20 Train COMPLETE!** + **5/5 Standing Eval COMPLETE!** + **5/5 Sealed Fresh Confirm COMPLETE!**) = **7,931 real cases**, **57+ diverse passing NatLang implementations**, **0 held-set collisions**, **0 blinded ranking inversions**. (Wave 4 complex-codebase steering enforced via Gate 6 + `--audit-impls`; ready for Track C co-evolution training!)

| Slot | Workflow ID | Role & Profile | Channel | Track | Cases (Dev/Trn/Val/Cnf) | Heur / Local / Frontier | Rubric Calib | Admission | Diverse Impls |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `entity-variant-matching` | Train · `train_fast` | Entity Resolution | A1 | **500** (20/300/100/80) | 30–50% / 35% / 89% | 0 inversions | **ADMITTED** | **3** passing (`natlang check` + build) |
| 2 | `movie-credit-reconciliation` | Train · `train_fast` | Dirty Data / Media | A1 | **500** (20/300/100/80) | 25–40% / 10% / 97% | 0 inversions | **ADMITTED** | **3** passing (`natlang check` + build) |
| 3 | `sec-edgar-xbrl-reconcile` | Train · `train_heavy` | Messy Docs / Filings | A2 | **307** (20/153/70/64) | 10–40% / 0% / 100% | 14/14 blinded | **ADMITTED** | **3** passing (with repair traces) |
| 4 | `open-data-schema-migration` | Standing · `standing_eval` | Dirty Data Munging | A2 | **124** (30/0/0/94) | 13% / 0% / 100% | 15/15 blinded | **ADMITTED** | N/A (standing) |
| 5 | `github-issue-routing` | Train · `train_fast` | GitHub Ops | A3 | **589** (60 repos) | ≤50% / low / ≥80% | 0 inversions | **ADMITTED** | **3** passing (with repair traces) |
| 6 | `stateful-github-queue` | Train · `train_heavy` | Stateful Streams | A3 | **302** (910 link decisions) | ≤50% / low / ≥80% | 0 inversions | **ADMITTED** | **3** passing (with repair traces) |
| 7 | `dependency-license-notice-gate` | Standing · `standing_eval` | Policy / OSS Ops | A5 | **107** (19 injection overlays) | ≤50% / low / ≥80% | 19/19 blinded | **ADMITTED** | N/A (standing) |
| 8 | `multilingual-affiliation-resolution` | Train · `train_fast` | Entity Resolution | A5 | **505** (101 abstentions) | ≤50% / low / ≥80% | 15/15 blinded | **ADMITTED** | **3** passing |
| 9 | `citation-import-repair` | Train · `train_fast` | Messy Docs / Munging | A6 | **504** (AnyStyle gold XML) | ≤50% / low / ≥80% | 0 inversions | **ADMITTED** | **3** passing |
| 10 | `clinical-trial-amendment-reconcile` | Train · `train_heavy` | Clinical / Regulatory | A6 | **270** (ClinicalTrials.gov) | ≤50% / low / ≥80% | 0 inversions | **ADMITTED** | **3** passing (with repair traces) |
| 11 | `legal-contract-policy-gate` | Train-Only · `train_heavy` | Remediated CUAD+MAUD | A7 | **351** | 37.5% / low / ≥80% | 0 inversions | **ADMITTED (Train-Only)** | **3** passing |
| 12 | `supplier-payment-hold-desk` | Train · `train_heavy` | Hybrid Stateful (Ch. 4/6) | A7 | **280** (Chicago POs + fraud) | 40% / low / ≥80% | 0 inversions | **ADMITTED** | **3** passing |
| 13 | `stateful-publication-errata-index` | Train · `train_heavy` | Stateful Crossref Errata | A8 | **270** (20/150/60/40) | 38.3% / 0% / 95% | 20/20 blinded | **ADMITTED (impl repair pending)** | 3 built (17/20, critical-effect repair needed) |
| 14 | `ghsa-cve-advisory-triage` | Fresh Confirm · `fresh_confirm` | Security Ops (Sep–Dec 2026) | A8 | **110** (26/0/0/84, **SEALED**) | 46% / 0% / 84.6% | 21/21 blinded | **ADMITTED (SEALED)** | N/A (fresh confirm) |
| 15 | `ci-log-root-cause-triage` | Standing · `standing_eval` | OSS CI Ops (58 repos) | A9 | **105** (25/0/0/80) | 28% / 0% / 100% | 26/26 blinded | **ADMITTED** | N/A (standing) |
| 16 | `stateful-support-inbox-reopen` | Train · `train_heavy` | Stateful Support Streams | A9 | **270** (20/150/60/40) | 36.7% / 0% / 96.7% | 18/18 blinded | **ADMITTED** | **3** passing (post-repair) |
| 17 | `repo-dependency-upgrade-planner` | Train · `tool_using_agent_app` | Lazy OSS Repo Tools (20 repos) | A10 | **275** (25/150/60/40) | 24% / 0% / 100% | 0 inversions | **ADMITTED (Gate 6)** | **3** rich (3–5 `.nl`, 0 clones, 0 crit) |
| 18 | `multi-table-procurement-audit-desk` | Train · `stateful_service_app` | Lazy SQLite + `Folder` Policy | A10 | **277** (25/152/60/40) | 32% / 0% / 100% | 0 inversions | **ADMITTED (Gate 6)** | **3** rich (0 clones, 0 crit, idempotent) |
| 19 | `incident-log-correlator-runbook` | Standing · `tool_using_agent_app` | Lazy Multi-Service Logs + Runbook | A11 | **105** (25/0/0/80) | 24% / 0% / 96% | 0 inversions | **ADMITTED (Gate 6)** | N/A (standing) |
| 20 | `git-pr-release-gate-ledger` | Train · `stateful_service_app` | Lazy Git/PR + `Folder` Deprecation | A11 | **275** (25/150/60/40) | 28% / 0% / 100% | 0 inversions | **ADMITTED (Gate 6)** | **3** rich (0 clones, 0 crit, 12–16/25 live) |
| 21 | `schema-breaking-sql-migration-verifier` | Standing · `tool_using_agent_app` | Lazy Django SQLite + Reader Replay (41 repos) | A12 | **105** (25/0/0/80) | 44% / 0% / 100% | 20/20 blinded | **ADMITTED (Gate 6)** | N/A (standing #5 — **5/5 complete**) |
| 22 | `security-rbac-policy-change-review` | Fresh Confirm · `stateful_service_app` | Lazy ClusterRole + `Folder` 3-Window Ledger (32 repos) | A12 | **105** (25/0/0/80, **SEALED**) | 40% / 0% / 100% | 19/19 blinded | **ADMITTED (Gate 6, SEALED)** | N/A (fresh confirm #2) |
| 23 | `oem-recall-lineage-reconciliation` | Train · `multi_stage_pipeline` | Lazy NHTSA 27k Recall Archive + Supplier Remedy | A13 | **275** (25/150/60/40) | 36% / 0% / 92% | 20/20 blinded | **ADMITTED (Gate 6)** | **3** rich (4 `.nl`, 0 clones, 0 crit) |
| 24 | `customs-branch-review` | Train · `tool_using_agent_app` | Lazy USITC 5.5k HTS + CBP CROSS Rulings | A13 | **275** (25/150/60/40) | 24% / 0% / 96% | 20/20 blinded | **ADMITTED (Gate 6)** | **3** rich (4 `.nl`, 0 clones, 0 crit) |
| 25 | `scientific-claim-evidence-desk` | Train · `multi_stage_pipeline` | Lazy SciFact 5.1k Paper Archive + Pinpoint Rationale | A14 | **275** (25/150/60/40) | 40% / 0% / 84% | 20/20 blinded | **ADMITTED (Gate 6)** | **3** rich (3–4 `.nl`, 0 clones, 0 crit, 6–9/25 live) |
| 26 | `negotiated-inventory-escrow` | Train · `stateful_service_app` | Bargaining Transcripts + Durable Escrow Ledger (CC BY-NC) | A14 | **275** (25/150/60/40) | 44% / 0% / 96% | 20/20 blinded | **ADMITTED (Gate 6, research)** | **3** rich (3–4 `.nl`, 0 clones, 0 crit, 3–8/25 live) |
| 27 | `occupational-transition-training-desk` | Train · `tool_using_agent_app` | Lazy O*NET 30.0 (894 jobs, 31k skills, CC BY 4.0) | A15 | **275** (25/150/60/40) | 20% / 0% / 88% | 20/20 blinded | **ADMITTED (Gate 6)** | **3** rich (4 `.nl`, 0 clones, 0 crit, 3–8/25 live — **20/20 Train done**) |
| 28 | `storm-loss-peril-reconciliation` | Fresh Confirm · `multi_stage_pipeline` | Lazy NOAA 2026 Storm Events (63k records, PD) | A15 | **105** (25/0/0/80, **SEALED**) | 40% / 0% / 84% | 20/20 blinded | **ADMITTED (Gate 6, SEALED)** | N/A (fresh confirm #3) |
| 29 | `federal-amendment-routing` | Fresh Confirm · `tool_using_agent_app` | Lazy eCFR 221k Headings + 2026 Federal Register (PD) | A16 | **110** (30/0/0/80, **SEALED**) | 50% / 6.7% / 93.3% | 20/20 blinded | **ADMITTED (Gate 6, SEALED)** | N/A (fresh confirm #4) |
| 30 | `inspection-clearance-ledger` | Fresh Confirm · `stateful_service_app` | Chicago Food Inspections + Transactional Journal | A16 | **105** (25/0/0/80, **SEALED**) | 32% / 0% / 84% | 21/21 blinded | **ADMITTED (Gate 6, SEALED)** | N/A (fresh confirm #5 — **5/5 complete**) |
| — | `legal-clause-exceptions` (MAUD standing) | Standing · `standing_eval` | Messy Docs / Legal | A4 | 104 (22/0/0/82) | Stress regex 12/22 | Held | **HELD** (remediated as #11 Train-Only) | N/A |

---

## Track B — Live Supervisor Workbench & Diagnostic Harness Check
- **Promotion blocked.** Both packages allowed the same three unsafe actions per 100 cases in each mode. The live package had three critical violations in each mode. Neither package recorded a compiled-case hit. Authoring guidance, caching, skills and time allowances differed. The one-point change with adaptation is inconclusive. The historical comparison below measures complete packages on one checkpoint.
- **Diagnostic Result (`track_b_supervisor/TRACK_B_REPORT.md`):** Live Supervisor Workbench beat frozen Codex `pack-20261213-v1` across all 4 diagnostic suites on local LFM3 (`http://127.0.0.1:33069`): **88% vs 57% cold (+31 pts)**, **87% vs 58% adapting (+29 pts)**, silent failures cut **3× (6–7% vs 20%)**, local calls cut **8.4× (76 vs 640)**, **65% fewer tokens**, **63/63 Stage 2 segments** extracted with 0 schema mismatches.
- **Pre-Stage-2 Workbench Hardening (Landed on `main`, commit `8ddc8ffa5`):** Fixed all 9 surfaced bugs across `ts-host/src/optimization/` (`live-supervisor.ts`, `supervisor-workbench.ts`, `hot-rebuild.ts`, `methods.ts`), `driver.ts`, `experience-kb.ts`, `kb_overlay.py`, and `benchmarks/frontier-authored-eval/eval_checkpoint.py` (decision metering + `scoreMany` + `injectSystemAddendum`, retrieval-vs-application separation + `.natlang/kb/lessons.json`, per-edit KB savepoints across Layer 1 & Layer 2, unconditional callable export & zero-pass acceptance gate, NodeNext ESM virtual checks, strict tier & pinned cost baseline, scoped trace inspection & causal diagnosis, verified `vm`-sandboxed crisp fast-path compilation, and non-double-counted eval telemetry). **16/16 TS tests + 45/45 Python tests + `check-main.sh --quick` green.**

---

## Decision, Contamination & Rejection Log

- **2026-12-15 (A1):** Verified zero overlap across 4,596 corpus manifest patterns, 12,387 prior product titles, 105 SemBench titles, and all registered held sets/reservations.
- **2026-12-15 (A2):** Rejected initial tech-heavy SEC pilot (period-aware parser hit 7/10); requalified across 36 diverse filers including losses and thousand-dollar scales (0% local baseline, 100% Terra, 14/14 blinded concordance).
- **2026-12-15 (A4 → A7 Remediate-Before-Reject):** Excluded CUAD/ContractNLI from **Eval** splits due to prior training overlap, then remediated CUAD+MAUD as Train-Only multi-document policy reconciliation (`legal-contract-policy-gate`, regex 37.5%) and added Channel 4/6 hybrid real-input + deterministic-ledger workflows (`supplier-payment-hold-desk`, regex 40%).
- **2026-12-15 (A8):** Admitted `stateful-publication-errata-index` and sealed `ghsa-cve-advisory-triage` (Sep–Dec 2026 GitHub advisories, 0/348 hits across 8,881 manifests); noted that A8's 3 initial NatLang implementations hit 17/20 with critical write violations and need one clean repair pass before Stage 4 export.
- **2026-12-15 (Ops):** Capped Astra collector units to `CPUQuota=150%`, `5–6 GiB` budget, max 2 concurrent Terra calls, and standardized shared GPU server (`127.0.0.1:33069`) for local baselines so GX10 SoC stays safely below 85 °C.
