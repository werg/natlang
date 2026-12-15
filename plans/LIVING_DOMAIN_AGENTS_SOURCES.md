# Living Professional NatLang Agents: Task Sources & Recipes Grab-Bag

**Status:** Practical sourcing & sanity-check catalog (companion to [LIVING_DOMAIN_AGENTS_PLAN.md](LIVING_DOMAIN_AGENTS_PLAN.md))  
**Date:** 2026-12-15

---

## Quick Rule Before Pulling Any External Source

Keep sourcing fast and pragmatic—no heavy paperwork—just do **three quick sanity checks** before wiring a dataset or hub into `natlang evolve` (and log the pinned commit/revision in `scripts/data_registry.py`):

1. **Does it actually run & reset cleanly?** Can we reset the container/worktree/DB fast enough for retries, causal swaps, and GRPO rollouts?
2. **Is the pass/fail signal real?** Quick spot-check that tests aren't flaky, trivially gameable, or writable by the agent.
3. **Holdout hygiene:** Check against `held_eval.exclusion_ids()` so anything with prior training overlap (like CUAD/ContractNLI) goes strictly into **Tinker/Train**, never into our **Clean Holdout**.

---

## 1. Environment Hubs & Protocols to Plug Into

Start with **one** fast local Docker/Harbor + git-worktree runner for Software Maintenance (Step 1), then grab the others as we add domains:

| Order | Hub / Protocol | Why It's Worth Wiring | Quick Check Needed |
| --- | --- | --- | --- |
| **1 (First)** | **Harbor / Docker Containerized SWE & CLI** | Thousands of Linux/SWE/terminal tasks with real test suites and fast container/worktree resets | Verify overlay snapshot speed & disk footprint on local host |
| **2** | **OpenEnv (Meta / PyTorch)** | Clean WebSocket `reset`/`step`/`state` API over Docker / HF Spaces; maps 1:1 to a NatLang host service | Spot-check `reset()` determinism per env |
| **3** | **Hugging Face RL Environments Hub & Prime Intellect (`Verifiers v1`)** | Big catalog of containerized SWE, terminal, security, and reasoning tasksets with family tags | Pin repo revision & check license/overlap |
| **4** | **NVIDIA NeMo Gym (`nemo-gym` HF collection)** | Great multi-tool workplace assistant, SQL, constraint-following, and rubric envs | Check local DB reset speed |
| **5** | **BrowserGym / OSWorld GUI Runner** | Real browser DOM + desktop screenshots (`Image` inputs) for Computer Use | Check VM/container RAM footprint under `memory_ledger.py` |

---

## 2. Domain Task Grab-Bag (Ready to Pull as Each Domain Comes Online)

### Step 1 — Software Maintenance & Terminal / DevOps (Flagship)
- **Primary sources to grab:** Prime Intellect `SWE-rebench-V2-Filtered-Verified`, `Multi-SWE-RL`, `SWE-Lego-Real-Data`, `Scale-SWE`, Harbor `Terminal-Bench 2+`, `Terminal-Lego-15k`, `Endless Terminals` (great for extra training/practice volume), `MiMo-V2.6` Code + Cyber Docker suites.
- **Verifier:** Isolated unit/integration test suites, build/lint checks, container state assertions.
- **Natural packages:** `lang-python`, `lang-typescript`, `lang-rust`, `lang-go`, `lang-cpp`, `fw-nextjs`, `fw-fastapi`, `fw-pytorch`, `platform-linux-docker`, `workflow-security-audit`.

### Step 2 — Finance, Spreadsheets & Structured Office Ops
- **Primary sources:**
  - **SEC EDGAR HTML+XBRL** — *already verified in-repo* across 36 diverse filers (see [AI_AS_FUNCTION_WORKFLOW_TRACKER.md](AI_AS_FUNCTION_WORKFLOW_TRACKER.md), A2: 14/14 blinded concordance, zero held overlap).
  - **SpreadsheetBench 2**, **FinanceBench / FinanceQA**, OpenEnv multi-domain finance/office mix, Prime Intellect macro-economic RLVR.
- **Verifier:** Exact XBRL facts, formula/cell assertions, accounting invariants, calibrated checklists.
- **Natural packages:** `sec-filings`, `spreadsheets`, `accounting-reconcile`, `compliance-audit`, `quant-analysis`.

### Step 2–3 — Writing, Editing, Research & Legal (Includes Early Rubric Pilot)
- **Primary sources:** NeMo Gym `CFBench` (multi-constraint instruction following), Tavily/grounded web-search synthesis envs, **CUAD / MAUD** legal policy reconciliation *(note: CUAD/ContractNLI have prior training overlap per [AI_AS_FUNCTION_WORKFLOW_TRACKER.md](AI_AS_FUNCTION_WORKFLOW_TRACKER.md) A4→A7 — use for **Tinker/Train only**, never clean holdout)*.
- **Verifier:** Hard constraints (verbatim quotes, citations, schema, length) + read-only checklists passing the dummy/shortcut check.
- **Natural packages:** `technical-docs`, `editorial-rewrite`, `research-synthesis`, `legal-clauses`, `executive-briefs`.

### Step 3 — Personal Assistant & Multi-App Ops
- **Primary sources:** NeMo Gym Workplace Assistant (5 DBs, 26 tools), `AppWorld`, $\tau^2$-bench (airline/retail/telecom with simulated users), `xLAM` function calling.
- **Verifier:** Final multi-DB state diffs, tool preconditions, policy compliance, valid abstention.
- **Natural packages:** `inbox-email`, `calendar-scheduling`, `travel-booking`, `customer-policy`, `cross-app-sync`.

### Step 3 — Computer Use, Browser & Desktop OS
- **Primary sources:** `BrowserGym` (`WebArena`, `WorkArena` ServiceNow), `OSWorld 2.0`, `MiMo-V2.6 Visual`, `ComputerRL / OpenComputer`.
- **Verifier:** OS/filesystem/DB/DOM state assertions.
- **Natural packages:** `browser-dom`, `desktop-gui`, `office-apps`, `itsm-servicenow`, `os-linux`, `os-macos`.

### Step 3 — Marketing & Customer Ops
- **Primary sources:** `UserRL` (multi-turn simulated-user gyms), `WebArena` e-commerce/CMS/forums, `Agent World Model (AWM)` (synthetic code + SQL mirror worlds).
- **Verifier:** Simulated-user goal completion, CMS/CRM DB state diffs, brand/compliance checklists.
- **Natural packages:** `campaign-copy`, `crm-ops`, `ecommerce-cms`, `customer-support`, `analytics-reporting`.

### Step 3 — Medical & Healthcare
- **Primary sources:** `HealthBench`, `InsureBench`, ClinicalTrials.gov structured workflows, simulated EHR/claim portals.
- **Verifier:** Expert clinical checklists with hard safety/hallucination vetoes + exact schema/coding checks (spot-check rubric quality before letting RL optimize aggressively).
- **Natural packages:** `clinical-triage`, `literature-synthesis`, `ehr-extraction`, `insurance-auth`, `patient-comms`.

---

## 3. Useful Late-2026 Ideas We're Borrowing Directly

We don't treat paper claims as gospel—we steal the good engineering ideas and see if they move our holdout:

1. **Repo-level self-evolving harnesses (`Harness-RSI`, arXiv:2610.18813):** Guarded continual edits to agent scaffolding with rollback on regressions.
2. **Co-evolving skill libraries (`SkillRL`, arXiv:2602.08234; `SAGE`, arXiv:2512.17102; `Skill-R1`, arXiv:2605.09359):** Distilling successes into reusable procedures and failures into concise lessons alongside RL—upgraded in NatLang with typed `.nl` functions, `SKILL.md` graduation, crisp lowering, and active deletion of obsolete scaffolding.
3. **Rubrics as Rewards (`RaR`), Step-wise Rubric Rewards (`SRaR`), and Verifiable Rubric Ranking (`RLVR²`):** Turning open-ended tasks into small verifiable checklists, attaching step-wise credit to `milestone(...)` checkpoints, and using within-group ordinal ranking so raw Likert scales don't drift.
