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

**Fast rejection rule:** Reject any lead immediately if (a) a 10-line regex/SQL lookup solves >50%, (b) decisive evidence wasn't available at decision time, (c) ground truth is just noisy uncorroborated historical behavior, or (d) it overlaps our held-out or prior-training contamination lists in [BENCHMARK_SPEC.md](BENCHMARK_SPEC.md#contamination-what-our-own-models-have-already-seen).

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

## Minimal Lead Qualification Checklist (Before Writing an Extractor)

Before investing in a full workflow package, confirm 4 facts on **10 real sample cases**:
1. **Real semantic judgment:** A 10-line heuristic/SQL query fails on at least half of the 10 samples.
2. **Clean decision-time join:** Raw decision-time inputs reconstruct cleanly without leaking future outcome fields or private IDs.
3. **Clear source-group boundary:** Cases partition cleanly by independent groups (repo, issuer, product family, lineage) with a realistic path to **≥270 cases** (heavy/stateful) or **≥500 cases** (fast/tabular).
4. **Zero contamination:** No overlap with `held_eval.exclusion_ids()` or prior training corpora.

Once all 4 hold, hand straight into Step 1 of the [3-step workflow builder loop](AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md#5-practical-3-step-workflow-builder-loop).
