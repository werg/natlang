# AI-as-Function Use-Case & Catalog Sourcing Guide

**Status:** Active sourcing guide (revised — retired bulk web-search queue in favor of data-first & catalog-guided sourcing)  
**Date:** 2026-12-15  
**Companion to:** [AI-as-Function Data Acquisition & Reward Rubrics](AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md).

---

## Core Principle: Start From Paired Real Data, Grounded in Real Automation Demand

The bottleneck in building strong AI-as-function training and evaluation workflows is **never** inventing lists of jobs people automate—it is finding **real public input streams paired with deterministic, independent ground-truth outcomes**.

Do **not** run bulk templated web-search campaigns or scrape thousands of Reddit posts only to shoehorn casual complaints into contrived proxies (for example, turning a gym-weight note into a powerlifting CSV lookup or artificially hiding columns in a government job API). Instead, source workflows from three high-yield channels in priority order:

---

## 1. Paired Public Data Streams With Exact Oracles (Primary — 80% of Volume)

Start directly from public archives, APIs, and uncontaminated benchmark raw sources where messy decision-time text/tables naturally join to independently verified outcomes:

| Channel | High-Yield Public Sources | Natural Ground Truth |
| --- | --- | --- |
| **GitHub Engineering Ops** | Active OSS repos via GitHub API / GH Archive (`CODEOWNERS`, issues, PRs, templates, Actions logs) | Historical maintainer assignments, merged PR links, confirmed duplicate links, CI root causes |
| **Entity Resolution & Dedup** | WDC Products, Magellan/DeepMatcher, OpenAlex / Wikidata citation & entity pairs ([entity-matching](../benchmarks/entity-matching/DECOMPOSITION.md)) | Adjudicated match/cluster ground truth including hard near-variants |
| **Messy Document & Table Extraction** | SEC EDGAR raw HTML filings + XBRL facts, CUAD legal clauses, CORD/SROIE receipts, ClinicalTrials.gov | Structured XBRL values/units/periods, annotated clauses, cross-field arithmetic invariants |
| **Dirty Data Munging & Migration** | Open-data CSV/JSON feeds, movie/media metadata ([sembench-movies](../benchmarks/sembench-movies/DECOMPOSITION.md)), schema crosswalks | Strict target Zod/TS schemas, canonical IDs (stripped from inputs), unit invariants |
| **Policy-Gated Support & Guardrails** | Written policy rulebooks + deterministic tool/DB simulators + adversarial prompt-injection overlays | Exact DB state diffs, precondition checks, and silent-failure trap detection |
| **Stateful Multi-File Event Streams** | Public issue tracker histories (reopen/transfer/duplicate), arXiv/OpenAlex errata & retractions, IETF meeting update threads (only where full organizer transition history verifies) | Event-replay final state, emitted notifications, and idempotency checks |

**Fast rejection rule:** Reject any lead immediately if (a) decisive evidence wasn't available at decision time, (b) ground truth is just noisy uncorroborated historical behavior, or (c) it overlaps our held-out sets (`held_eval.exclusion_ids()`).

### Remediate-Before-Reject & Train-vs-Eval Routing Policy
Do **not** discard high-demand workflows prematurely when a clean remediation preserves honest ground truth:
1. **Prior-training exposure excludes from Eval, NOT from Train:** Sources seen in prior general training corpora (e.g., CUAD, ContractNLI, prior WDC slices) are strictly excluded from `standing_eval` and `fresh_confirm`, **but may flow into `train_fast` / `train_heavy` workflows** once verified free of `held_eval.exclusion_ids()` collisions and partitioned by disjoint source groups—embedding them inside multi-file NatLang apps with typed boundaries, KB curation, and stateful invariants teaches different skills than raw QA.
2. **Heuristic >50% → Remediate task framing before dropping:** When a domain regex solves >50% of an overly narrowed pilot (e.g., pre-sliced short excerpts or clean single-format filers), expand to realistic decision-time inputs (full messy document sections, cross-field/cross-clause interactions, diverse issuers/formats, or an exact downstream policy gate) and re-verify heuristic ≤50% rather than abandoning the domain.
3. **High-demand enterprise jobs lacking public private ledgers → Hybrid Real-Input + Deterministic Simulator (Channels 4 & 6):** Jobs like supplier payment holds, bank-change verification, inbox reopening, or incident recovery rarely publish private internal DBs online. Combine **real messy public text/filings/threads** with a **written policy rulebook, deterministic SQLite/tool simulator, and adversarial untrusted-input overlays**—preserving 100% realistic language and 100% exact deterministic verification (no LLM-as-judge).

---

## 2. Targeted Automation Catalog Review (Once Per Quarter — One Afternoon)

Instead of issuing thousands of web queries, inspect the **top 50–100 most-installed real workflow templates** directly across **n8n, Zapier, Make, and GitHub Actions** once per quarter:
1. Cluster templates by the **underlying semantic decision** (ignoring connector swaps like Slack vs. Teams or Gmail vs. Outlook): e.g., inbox/support triage, invoice/receipt extraction & reconciliation, CRM lead/company dedup, PR/release note synthesis, calendar update reconciliation, compliance/moderation gating.
2. Pick the **top 5–10 underrepresented recurring jobs** that are missing from our current library.
3. For each selected job, look directly for a clean public dataset or event stream that preserves the *real* semantic judgment. If no honest public feed exists, park the job in a short 10-line backlog rather than forcing a weak proxy.

---

## 3. Product Dogfooding & Failure-Driven Sourcing

Feed real failure patterns discovered in our own NatLang applications and the 4 diagnostic suites in [frontier-authored-eval](../benchmarks/frontier-authored-eval/DECOMPOSITION.md) (`invoice_triage`, `incident_triage`, `catalog_clean`, `policy_gate`) directly into feed selection—prioritizing real public feeds that exercise the exact failure modes our local model currently struggles with (untrusted prompt-injection boundaries, unit/currency normalization, cross-field arithmetic + prose interpretation, and stateful multi-event updates).

---

### Architectural Complexity Quota & Anti-Wrapper Steering (Post-Wave-3 Audit)

An audit of the first 30 authored NatLang apps across Tracks A1–A9 showed an average of 50 TS LOC and 1.47 `.nl` files (60% single-`.nl` wrappers; 0/30 using `.nl` `tools:`, `calls:`, `Folder` memory, or `SKILL.md`), because pre-bundled single-JSON inputs allow a flat 1-prompt wrapper to score well without genuine modular decomposition.

To ensure the library trains frontier and Inkling supervisors to author **genuinely complex, idiomatic multi-file NatLang codebases**, enforce the following Seed 30+ steering policy:

1. **Portfolio Complexity Quota (Simple-Function Cap Already Full):**
   - `simple_function` (single-step static JSON classification/matching): **≤ 25% of training portfolio** — **cap reached after Waves 1–3; do not add more simple 1-shot workflows.**
   - `tool_using_agent_app` (lazy repo/SQLite/log/catalog environments exposed only via typed `tools:` services that cannot fit in one prompt): **≥ 35% of training portfolio.**
   - `stateful_service_app` (multi-turn/multi-event transactional apps with live mutable SQLite/filesystem state, `Folder`/KB policy evolution, and idempotent effect services): **≥ 25% of training portfolio.**
   - `multi_stage_pipeline` (heterogeneous extract → normalize → cross-check → crisp invariant verifier → semantic critic/repair loop → commit): **≥ 15% of training portfolio.**
2. **Gate 6 — Anti-Wrapper Architectural Necessity (`scripts/ai_as_function_admission.py`):**
   - Every `tool_using_agent_app`, `stateful_service_app`, and `multi_stage_pipeline` workflow must pass Gate 6 (`architecture_necessity`): either `requires_external_tools_or_state: true` (lazy environment physically impossible for a 1-prompt static wrapper) **or** a measured `frontier_val_score - single_prompt_wrapper_score >= 0.15` lift over a flat 1-`.nl` baseline.
3. **Mandatory Structural & Anti-Clone Audit (`--audit-impls`):**
   - Run `scripts/ai_as_function_admission.py --audit-impls <impl_dirs...> --complexity-tier <tier>` on every training workflow's 3+ authored implementations.
   - Reject single-`.nl` collapse on complex tiers, require real multi-turn/service-using `.nl` functions (`uses:`, `budget:`, or bound runtime services — note NatLang rejects YAML `tools:`/`calls:` keys in frontmatter!) on `tool_using_agent_app`, require modular typed services (`>=3` TS modules) or `Folder` memory on `stateful_service_app`, and reject near-clone sibling implementations (`trigram_jaccard >= 0.80`).
4. **Authoring & Local-Execution Discipline:**
   - Every authoring subagent must read `skills/natlang-authoring/SKILL.md` first, construct genuinely distinct architectural topologies across the 3 implementations (e.g., Service-Driven Investigator + Crisp Verifier/Repair, Companion Callable-Folder Planner + `SKILL.md` + `readout: decision` gates, `Folder`-Backed Stateful Reducer), and verify execution against the shared local LFM3 server (`http://127.0.0.1:33069`) before claiming pass.

---

## Minimal Lead Qualification Checklist (Before Writing an Extractor)

Before investing in a full workflow package, confirm 4 facts on **10 real sample cases**:
1. **Real semantic judgment:** A 10-line heuristic/SQL query fails on at least half of the 10 samples.
2. **Clean decision-time join:** Raw decision-time inputs reconstruct cleanly without leaking future outcome fields or private IDs.
3. **Clear source-group boundary:** Cases partition cleanly by independent groups (repo, issuer, product family, lineage) with a realistic path to **≥270 cases** (heavy/stateful) or **≥500 cases** (fast/tabular).
4. **Zero contamination:** No overlap with `held_eval.exclusion_ids()` or prior training corpora.

Once all 4 hold, hand straight into Step 1 of the [3-step workflow builder loop](AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md#5-practical-3-step-workflow-builder-loop).
