# Living Professional NatLang Agents: Engineering & Tinkering Plan

**Status:** Active engineering blueprint (v3 — fast, pragmatic, whatever-it-takes)  
**Date:** 2026-12-15  
**Companion docs:** [Task Sources & Grab-Bag Catalog](LIVING_DOMAIN_AGENTS_SOURCES.md), [AI-as-Function Co-Evolution Plan](AI_AS_FUNCTION_COEVOLUTION_PLAN.md), [AI-as-Function Data Acquisition & Reward Rubrics](AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md), [The Natlang Compiler](NATLANG_COMPILER.md), [Supervising and Adapting Programs](../docs/SUPERVISING_PROGRAMS.md).

---

## 1. The Goal: Build an Artificial Professional, Fast

> **Build an artificial professional in NatLang that accumulates real working expertise through doing tasks, gets faster, cheaper, and more autonomous with experience, and transfers that expertise to unfamiliar work and future models.**

What we want out of the finished system—measured in practical results, not academic papers:

1. **Compounding expertise:** The 1,000th task is noticeably easier because of the first 100.
2. **Real generalization:** Lessons from one repo, spreadsheet, or app actually help on unfamiliar ones.
3. **Growing autonomy:** Less babysitting from expensive frontier models or humans over time.
4. **Compression:** Hard, expensive multi-step work lowers into fast calibrated decisions, crisp TypeScript helpers, concise `SKILL.md` playbooks, and compact weight/latent adaptations.
5. **Model inheritance:** Because expertise lives as readable, typed NatLang packages and capabilities (not just opaque weights), swapping in a stronger local model next year immediately lifts that new model—and lets us delete workarounds it no longer needs.

### Engineering Philosophy (No Science-Project Drag)

- **Whatever-it-takes tinkering, not a controlled scientific study.** Bundle improvements that obviously help on first principles and ship them together. Do not burn weeks or 6× GPU compute running multi-arm academic ablations, formal longitudinal matrices, or waiting for statistical perfection before moving forward.
- **Rigor only where it actually pays.** We keep the exact safeguards that stop us from wasting compute or fooling ourselves—**(a)** don't let the agent grade its own final pass, **(b)** use real resettable containers/worktrees when retrying divergent actions, **(c)** keep real sandbox/permission boundaries outside the model, **(d)** don't turn shared packages into a dump of one-off hacks, and **(e)** keep one clean untouched holdout so we always know if we're actually getting better. Everything else stays fast and lightweight.

---

## 2. How Expertise Is Organized: Capabilities + Composable Packages

Packages by language or app (`lang-python`, `lang-typescript`, `spreadsheets`, `browser-dom`) are the right way to ship and mount code. Underneath them, we track a lightweight **Capability Map** (`.natlang/capabilities/graph.json`, updated automatically from real runs) of cross-domain skills that actually transfer across jobs:

- *Reproduce a reported failure*
- *Find the authoritative source of truth*
- *Make the smallest change that solves the problem*
- *Verify existing behavior didn't break*
- *Reconcile contradictory records*
- *Recover cleanly from a half-finished action*
- *Notice when required info is missing and ask/abstain*

Each entry in `graph.json` is just a small, practical scorecard: what it does, which `.nl` / TS / compiled artifacts implement it, rough pass rate, frontier-help rate, cost, and any known conflicts with other packages. That gives the Architect a quick map of **what works, what's flaky, and where tinkering pays off most**.

### Workspace Layout & 5-Tier Scopes

```text
professional/
  capabilities/                     # Shared cross-domain .nl procedures + graph.json scorecard
  domains/
    software-engineering/           # Flagship domain first; parallel dirs for Finance, OS/Browser,
      natlang.json                  # Assistant, Marketing, Writing/Research, Legal, Medical
      kernel/                       # solve.nl, routePackages.nl, plan.nl, execute.nl, verify.nl
      packages/                     # Mounted dynamically by routePackages.nl + crisp file/env detectors
        lang-python/                # natlang.json + .nl + TS helpers + SKILL.md + KB + compiled/
        lang-typescript/
        lang-rust/
        fw-nextjs/
        platform-linux-docker/
      rubrics/                      # Read-only verifier rubrics (outside agent write paths)
      .natlang/
        compiled/                   # Auto-loaded calibrated decisions & verified crisp fast paths
        kb/                         # Scoped Experience KB
        tune/                       # Optional latent-TTT & hierarchical adapter releases
```

Extend NatLang's existing 4 scopes (`natlang:global`, `group:`, `repo:`, `fn:`) cleanly to **5 scopes** across `experience-kb.ts`, `project-kb.ts`, `compiled-artifacts.ts`, `kb_overlay.py`, and `hkb_bridge.py`:

1. `natlang:global` — cross-domain core habits (always mounted)
2. `domain:<name>` — domain-level playbooks & invariants
3. `pkg:<name>` — language/framework/platform/capability packages (**mounted dynamically**, so 20 installed packages don't bloat unrelated prompts)
4. `repo:<sha>` — local one-off fixes & workspace quirks (**never leaks into shared packages**)
5. `fn:<siteId>` — call-site lessons, calibrated decisions, crisp fast paths, and site adapters

### Architecture Is Mutable (Shift Representations Freely)

The layout above is a starting point, not sacred dogma. The Architect can freely reorganize how expertise is represented whenever it makes the system better or cheaper:
- Pull a repeated trick out of two packages into a shared cross-domain capability, or split a messy package in two.
- Replace flaky shell wrangling with a clean typed TypeScript helper or service wrapper.
- Lower a hot `.nl` judgment into a `SKILL.md` guide, a calibrated single-pass `readout: decision`, a verified 0-FP crisp TypeScript fast path (with automatic fallback outside its verified scope), or a weight/latent adapter.
- **Delete whole packages or workarounds** the moment a better executor model no longer needs them.

---

## 3. The Fast Engineering Loop (Tinker → Generalize → Compress → Train)

```mermaid
flowchart TD
    T["Incoming Real Task\n(or targeted practice drill on a recurring weakness)"] --> R["Route & Mount Packages\n(crisp detectors + routePackages.nl)"]
    R --> E["Run Executor in Resettable Sandbox\n(Containers/Worktrees + Real Permission Guards)"]
    E -->|"Clean cheap pass"| H["Log Telemetry + Harvest 4 Training Streams"]
    E -->|"Struggles, fails, or expensive"| D["Folded Trace & Causal Swap\n(Resettable-world function/package swaps)"]
    D --> X["Architect Tinkers & Adapts\n1. Fix locally in repo:<sha> if one-off\n2. Or edit/add shared capability/package/TS helper/KB\n3. Or lower to calibrated decision / crisp fast path / latent TTT"]
    X --> S{"Quick Sanity Check\n- Solves target (or cuts cost/calls)\n- Zero new critical/safety failures\n- Doesn't wreck quick regression slice"}
    S -->|"Broken"| RB["Rollback & Record What Failed"]
    S -->|"Good"| MG["Commit to Living Repo\nUpdate graph.json + Harvest 4 Training Streams"]
    MG -.->|"Periodically"| C["Cleanup & Compression Pass\nGraduate KB -> SKILL.md, merge dupes, compile hot spots, delete bloat"]
```

### Three Practical Moves (No Bureaucratic 7-Stage Paperwork)

1. **Fix it locally (`repo:<sha>`):** When something breaks on a specific repo or workbook, let the agent solve it locally and save the lesson/trace—even failed attempts tell us what's weak—without polluting shared packages with repo-specific hacks.
2. **Generalize & package it (`domain:` / `pkg:`):** When a fix clearly helps a whole class of tasks (or shows up across 2+ repos/tasks), promote it into a shared capability or package, run a quick sanity check (no new critical failures, no obvious breakage on a small regression slice, no package conflict), and merge it.
3. **Compress or delete it:** Periodically clean house—graduate high-value KB lessons into `SKILL.md`, calibrate decisions, promote 0-FP crisp fast paths, check for package/adapter clashes (if linear adapter sums interfere, merge/distill or route instead of assuming additivity), and delete dead or obsolete scaffolding.

### Targeted Active Practice (Pragmatic, Not Busywork)

When real failures point to a clear recurring bottleneck (e.g., TypeScript monorepo imports, messy CSV date/decimal formats, git rebase recovery), the Architect can spin up a handful of quick, verifiable practice drills or counterexamples to nail that capability before tackling harder tasks. Keep synthetic drills out of our clean holdout set so we never fool ourselves.

---

## 4. Only the Safeguards That Actually Pay

We skip heavy experimental machinery and keep just the **five pragmatic safeguards** that prevent wasted compute and broken RL:

1. **Keep verifiers separate so the agent can't cheat its own grade:**
   - Whenever an environment has a real test suite / state verifier (SWE, terminal, spreadsheets, DBs, browsers), that verifier is the ground-truth ceiling—agent-added `milestone(...)` checkpoints are strictly for trace folding, causal pinpointing, and bounded step-wise shaping (never overriding a failed test).
   - For open-ended domains (writing, marketing, medical, legal), rubrics (`natlang.rubric/1`) live read-only outside agent write paths, run a quick automated dummy/shortcut sanity test before emitting RL rewards, and use within-group ordinal ranking (`RLVR²`) + hard `critical: true` vetoes so noisy Likert scores don't hijack RL.
2. **Real resettable worlds for retries & causal swaps:**
   - NatLang's service journal gives faithful trace inspection and replay of identical turns, *not* counterfactual execution (divergent actions rightly error in replay). So our `EnvironmentService` uses real resets/snapshots (Docker/OCI overlays, git worktree resets, DB checkpoints, OpenEnv `reset()`) whenever doing causal swaps or multi-rollout RL.
3. **Real sandbox enforcement outside the model:**
   - `Untrusted<T>` fencing helps the model keep data separate from instructions, *and* the host runtime enforces real container/filesystem/network boundaries and irreversible-action blocks independently of model judgment.
4. **Hard veto on critical failures, chill on ordinary noise:**
   - Never merge anything that introduces a new critical safety/contract violation. For ordinary stochastic pass/fail noise on long tasks, accept clear net wins without demanding impossible zero-flip perfection.
5. **Simple 3-bucket split hygiene (no 6-pool bureaucracy):**
   - **Tinker / Train pool:** Everything the Architect and Executor work on, evolve on, and train on.
   - **Quick sanity check:** A small, fast representative slice of solved tasks to catch obvious regressions and package clashes immediately.
   - **Clean untouched holdout:** Unseen repos/source groups and unseen task families (audited against `held_eval.exclusion_ids()`) that never touch training, KB writes, or Architect edits—run whenever we want an honest check on whether our living codebase, compiled paths, or new model actually got better (and to test swapping in a new executor model for Inheritance).

---

## 5. What We Need to Build in NatLang (Lean, Concrete List)

Everything extends existing NatLang mechanisms (`AGENTS.md`: *"one implementation per concept"*, *"policy is natural language; mechanism is crisp"*, zero unconditional Neuralese dependency in product code):

1. **Composable Package Manifests & 5-Tier Scopes (`ts-host/` + `training/neuralese/`):**
   - Extend `natlang.json` with `provides` / `matches` detectors and add `mountPackages(domainRoot, names)` (with basic conflict/context-budget checking).
   - Add `domain:<name>` and `pkg:<name>` scopes to `experience-kb.ts`, `project-kb.ts`, `compiled-artifacts.ts`, `kb_overlay.py`, and `hkb_bridge.py`.
   - Add a lightweight `.natlang/capabilities/graph.json` scorecard updated from call-store telemetry.
2. **Resettable `EnvironmentService` Bridge (`ts-host/src/environments/`):**
   - Start with **one fast, rock-solid Docker/Harbor + git-worktree adapter** for Software Maintenance & CLI tasks (read-only verifier mount, default-deny egress, `Untrusted<T>` observation wrapping, real container/worktree reset).
   - Add OpenEnv, NeMo Gym DB/tool worlds, spreadsheets, BrowserGym/OSWorld, and simulated-user adapters next as we plug in more domains.
3. **`milestone(name, evidence)` + Trace Folding + Package-Level Causal Swaps:**
   - Lightweight `milestone(...)` hook emitting checkpoints into the call store.
   - Compact tree viewer (`ts-host/src/calls/trace-view.ts`) so 100–300 turn runs fit cleanly in the Architect's context with drill-down on failing spans.
   - Extend `diagnoseCausal` to swap either a function or a whole mounted package on a resettable sandbox.
4. **Portable `Rubric` Module (`@natlang/node/rubric` + `workflow_rubric.py` bridge):**
   - Combines exact TypeScript checks + narrow `readout: decision` predicates + `critical: true` vetoes + milestone binding (`SRaR`) + ordinal `RLVR²` ranking + quick dummy/shortcut sanity check.
5. **Living Evolution CLI (`natlang evolve`):**
   - Streams tasks through the loop (`route → run → diagnose → edit/adapt → sanity check → commit/rollback`), supports `natlang evolve consolidate` for cleanup/compilation/retirement passes, and automatically writes all 4 training streams.
6. **Four-Channel Training Exporter (`scripts/neuralese_data/`):**
   - Automatically logs every run into four clean streams from Day 1:
     1. `architect_trajectories` (edits, refactors, consolidation, and whether they helped),
     2. `executor_trajectories` (full call graphs, mounted packages, milestones, environment + step-wise rewards, OPSD verifier-diff twins),
     3. `adaptation_episodes` (causal diagnosis + Solve-Absorb-Compress outcomes + before/after cost & pass rate),
     4. `kb_curation_episodes` (KB add/merge/graduate/retire actions paired with downstream lift).

---

## 6. Four Compounding Training Flywheels (Turn On Early, Don't Wait Months)

Start harvesting all 4 streams from the very first working runs, and start training as soon as we have enough clean traces—no artificial freeze waiting for every domain to be finished:

| Flywheel | What Gets Trained | Practical Recipe | How We Know It Worked |
| --- | --- | --- | --- |
| **1. Architect** | Frontier-warmed supervisor model | SFT warmup on winning codebase edits & refactors → RL on real task lift minus regressions & bloat | Builds better reusable packages on unseen repos/families |
| **2. Executor** | Local student (`LFM3` + future backbones) | Whole-graph GRPO (environment ceiling + bounded `SRaR`/`RLVR²`) + local `OPSD` on verifier diffs + segmented distillation where local lags frontier | Higher pass rate, fewer frontier assists, zero new critical failures on clean holdout |
| **3. Compiler & Meta-Learner** | Neural one-pass compiler, Tier-1.5 4K-param latent TTT, `adaptCampaign.nl`, crisp/decision lowering | Meta-RL / FO-MAML on real adaptation episodes + behavioral distillation of winning capabilities | Real 1–10 shot lift and actual compiled fast-path hits on unseen tasks |
| **4. KB & Librarian** | `ScopedExperienceKB` writer + `NatlangLibrarian` (`SKIP/ADD/MERGE/REPLACE/GRADUATE/RETIRE`) | Counterfactual downstream lift supervision across all 5 scopes | Retrieved memory genuinely beats bare base and stays compact |

---

## 7. Fast Execution Plan (Build One Killer Loop First, Then Fan Out & Co-Train)

### Step 1 — Ship the Living Software Maintenance Loop End-to-End (Weeks 1–2)
Build on **Software Maintenance** first because it gives fast real test verifiers, deep failure traces, and massive reuse across repos and languages:
- Build the core NatLang plumbing: package manifests + `mountPackages` + 5-tier scopes + `graph.json`, `milestone(...)` + trace folding, one fast resettable Docker/Harbor + git-worktree `EnvironmentService`, resettable-world causal swaps, and `natlang evolve`.
- Bootstrap `domains/software-engineering/` (shared capabilities + `lang-python`, `lang-typescript`, `lang-rust`, `platform-linux-docker`) and pull real verified SWE + terminal tasks from [LIVING_DOMAIN_AGENTS_SOURCES.md](LIVING_DOMAIN_AGENTS_SOURCES.md).
- Get the loop cranking through dozens → hundreds of repos, compiling hot paths (`SKILL.md`, calibrated decisions, verified crisp TS), tracking real compiled hit rates, and logging all 4 training streams.
- **Quick sanity check:** Check the clean unseen-repo holdout against a static starting snapshot—are we solving more unfamiliar repos, spending less frontier help/cost, hitting compiled fast paths, and avoiding new critical failures? Also do a quick **model swap** (drop a stronger or different executor model onto the accumulated SWE codebase) to see Inheritance in action early!

### Step 2 — Turn On Co-Evolution Training + Add Domain 2 & Rubric Pilot in Parallel (Weeks 3–4)
Don't serialize everything—run three high-leverage tracks in parallel as soon as Step 1 is flying:
- **Training track:** Kick off Generation-1 training on the harvested SWE streams (Executor GRPO + OPSD, Architect SFT/RL, Tier-1.5 latent TTT / Neural Compiler, and KB Librarian).
- **Domain 2 (Finance, Spreadsheets & Office Ops):** Plug in SEC EDGAR XBRL (already verified in-repo) + `SpreadsheetBench 2` / `FinanceBench`, sharing `capabilities/core/` from SWE so cross-domain procedures reuse immediately.
- **Rubric Pilot:** Ship `@natlang/node/rubric` and test it on grounded technical writing/docs (hard citation/quote invariants + read-only checklists + dummy/shortcut gate) so open-ended domains are ready to scale.

### Step 3 — Fan Out Across the Full Professional Portfolio (Weeks 5+)
Plug in whatever high-value task feeds give the biggest lift across the remaining domains—using the same living codebase + capability map + 4-channel training flywheel:
- **Personal Assistant & Multi-App Ops** (NeMo Gym Workplace Assistant, `AppWorld`, $\tau^2$-bench)
- **Computer Use, Browser & Desktop OS** (`BrowserGym` / `WebArena` / `WorkArena`, `OSWorld 2.0`)
- **Marketing & Customer Ops** (`UserRL`, CMS/CRM mirrors)
- **Writing, Editing, Research & Legal** (`CFBench`, grounded research, CUAD/MAUD train-only policy reconciliation)
- **Medical & Healthcare** (`HealthBench`, `InsureBench`, ClinicalTrials.gov—with strict clinical safety vetoes and an extra human/blinded spot-check before trusting automated rubrics)

---

## NatLang-Native Split (`AGENTS.md`)

| Piece | Natural-Language Policy | Crisp TypeScript Mechanism |
| --- | --- | --- |
| **Package routing** | `routePackages.nl` (`readout: decision`) | Manifest loader, file/env detectors, `mountPackages`, conflict check |
| **Architect & cleanup** | `evolveDomain.nl`, `consolidateDomain.nl`, `selectPractice.nl` (`directory-reducer`) | Copy-on-write `Folder`, quick sanity runner, atomic commit/rollback, `graph.json` updater |
| **Rubrics** | Narrow `readout: decision` predicates | Exact TS assertions, read-only mount, dummy/shortcut gate, `RLVR²` ranking |
| **External worlds** | Domain `.nl` procedures | Resettable `EnvironmentService` (Docker/git/OpenEnv/Browser/DB), `Untrusted<T>`, OS/effect sandbox |
| **Diagnosis & lowering** | `adaptCampaign.nl`, `nextOptimization.nl` (`pluggable`) | Resettable causal swapper, milestone trace folder, 0-FP crisp verifier, calibrator |
| **KB & pruning** | `NatlangLibrarian` (`SKIP/ADD/MERGE/REPLACE/GRADUATE/RETIRE`) | 5-scope KB overlay, `exclude_tasks`, atomic `SKILL.md` writer |
