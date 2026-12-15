# Living Domain-Expert NatLang Codebases: General Agentic RL, Composable Packages & Four-Channel Co-Evolution

**Status:** Proposed architecture and execution plan  
**Date:** 2026-12-15  
**Companion plans:** [AI-as-Function Co-Evolution Plan](AI_AS_FUNCTION_COEVOLUTION_PLAN.md), [AI-as-Function Data Acquisition & Reward Rubrics](AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md), [The Natlang Compiler](NATLANG_COMPILER.md), [Supervising and Adapting Programs](../docs/SUPERVISING_PROGRAMS.md).

---

## 1. Core Thesis

Our AI-as-function work targets repeatable, bounded workflows embedded inside applications (triage, extraction, matching, policy gates, stateful mini-apps). This plan expands that foundation into **general agentic work across full professional domains**—software development, computer use, finance, marketing, writing and editing, personal assistance, and medicine—by making **living, modular NatLang codebases** the central artifact that agents author, maintain, execute, adapt, and train on.

Instead of building a throwaway script per task or evolving an untyped markdown prompt harness, we maintain **one living NatLang superagent codebase per domain** that draws on **composable capability packages**:

- **Software Development superagent:** A core planning/debugging/verification kernel that dynamically mounts typed NatLang packages per **programming language** (Python, TypeScript, Rust, Go, C++), **framework** (React/Next.js, PyTorch, FastAPI, Postgres), **target platform** (Linux/Docker, macOS, browser, cloud), and **workflow** (bugfix, refactor, migration, security audit, SRE/DevOps).
- **Parallel living superagent codebases across domains:**
  - **Computer Use & Desktop/Web Automation** (OS platforms, browser DOM, office suites, enterprise web apps)
  - **Finance & Quantitative Operations** (SEC filings/XBRL, spreadsheets, accounting reconciliation, compliance/audit)
  - **Personal Assistant & Multi-App Operations** (inbox, calendar, travel, multi-DB workplace tools)
  - **Marketing & Customer Operations** (campaign copy/positioning, CRM hygiene, multi-turn customer interaction)
  - **Writing, Editing & Research** (grounded synthesis, citation verification, technical docs, legal/policy review)
  - **Medical & Healthcare** (clinical intake, literature synthesis, insurance/prior-auth, safety/privacy vetoes)

### Why NatLang Has a Structural Advantage Over Plain Prompt Harnesses

In ordinary agent frameworks, a domain harness is an untyped mix of prose prompts, brittle scripts, and raw trajectory dumps. In NatLang:
1. **Procedures are typed functions** (`.nl` signatures, `Untrusted<T>` taint boundaries, `Is<T, P>` refinements, `ensures:` postconditions, `readout: decision` calibrated choices, and scoped callable folders).
2. **Exact work stays in TypeScript** (file/shell/DOM wrappers, parsers, arithmetic, state invariants, and read-only verifiers), while semantic judgment stays in concise natural-language functions.
3. **Every failure can be diagnosed causally at function or package granularity** (bidirectional teacher/student swaps, zero-teacher local probes, hierarchical milestone traces).
4. **Winning behavior compiles down a cost ladder** (scoped Experience KB → readable package `SKILL.md` → calibrated single-pass decisions → 0-false-positive guarded TypeScript fast paths → few-shot latent refinement and hierarchical scoped weight adapters).

### The Core Loop

For each incoming task (or cluster of tasks from a task family):
1. **Master Architect / Superagent Maintainer** inspects the living domain codebase, its mounted packages, and prior failure evidence; designs what an agent genuinely needs for this *class* of task; and edits, extends, or reorganizes the NatLang codebase, packages, and (where needed) verifiable task rubrics.
2. **NatLang Executor Agent** runs that living codebase inside the real containerized or simulated task environment, emitting full call graphs, service journals, milestones, and outcomes.
3. **Targeted Sample-Efficient Adaptation** activates when the local/student executor struggles: causal diagnosis pinpoints the failing function or package, and the Solve → Absorb → Compress ladder adapts the agent with minimal frontier calls and zero regressions.
4. **Continual Generalization Admission** merges codebase or package updates only when they pass target lift, **unseen family-sibling transfer**, and a **standing domain regression canary**—preventing one-off task hacks.
5. **Four Compounding Training Flywheels** harvest the resulting traces simultaneously to train the **Master Architect**, the **Executor Agent**, the **Meta-Learner / Neural Compiler / Adaptation Engine**, and the **Scoped Knowledge Base & Bayesian Librarian**.

---

## 2. General Agentic RL Task Sources & Late-2026 Recipes

### 2.1 Standardized RL Environment Hubs (Plug in Once, Ingest Thousands of Tasks)

Rather than building bespoke runners per benchmark, integrate directly with the standardized containerized RL environment protocols that matured in mid-to-late 2026:

| Standard / Hub | Protocol & Distribution | Why It Fits NatLang |
| --- | --- | --- |
| **Hugging Face RL Environments Hub** | Native dataset repositories bundling task specs, verifiers, family metadata, and container pointers across Harbor, Verifiers, OpenEnv, and NeMo Gym | Single discovery and provenance layer with explicit split/family tags |
| **OpenEnv (Meta / PyTorch)** | Standardized Gymnasium-style WebSocket API (`reset`, `step`, `state`) over Docker / HF Spaces | Clean 1:1 mapping into a replayable, journaled NatLang host service |
| **Prime Intellect Environments Hub (`Verifiers v1`)** | Thousands of verified containerized tasksets + Harbor adapters with explicit metadata splits | Massive SWE, terminal, security, and reasoning coverage with execution verifiers |
| **NVIDIA NeMo Gym (`nemo-gym` HF collection)** | Production-scale algorithmic & rubric-verified RL environments | Strong multi-tool workplace assistant, coding, SQL, constraint-following, and safety suites |
| **Harbor / Terminal-Bench** | Standardized containerized Linux/CLI task directories + automated test verifiers | Clean parallel rollouts for systems, DevOps, security, and multi-language SWE |

### 2.2 Multi-Domain Task Catalog (With Task-Family Metadata)

Every ingested task carries normalized family metadata (`domain`, `sub_family`, `language_or_platform`, `tool_surface`, `verifier_kind`, `latency_tier`, `source_group`) so splits stay leak-free and package routing can be measured cleanly:

| Domain | Primary Open 2026 Sources | Primary Verification Signal | Natural Package Axes |
| --- | --- | --- | --- |
| **Software Engineering & Terminal / DevOps** | Prime Intellect `SWE-rebench-V2-Filtered-Verified`, `Multi-SWE-RL`, `SWE-Lego-Real-Data`, `Scale-SWE`, `Terminal-Lego-15k`, Harbor `Terminal-Bench 2+`, **Endless Terminals** (autonomous verified terminal task pipeline), **MiMo-V2.6** (Code + Cyber Docker suites) | Unit/integration test suites, build/lint checks, container state assertions | Language (`python`, `ts`, `rust`, `go`, `cpp`), framework (`nextjs`, `fastapi`, `pytorch`, `postgres`), OS/container, task type (`bugfix`, `refactor`, `migration`, `security`, `devops`) |
| **Computer Use, Browser & Desktop OS** | **OSWorld 2.0** (Ubuntu/Windows/macOS long-horizon workflows, 300+ actions), **BrowserGym** (wrapping **WebArena** + **WorkArena** ServiceNow), **MiMo-V2.6 Visual**, **ComputerRL / OpenComputer** | OS/filesystem/DB state checks, DOM/application state assertions | OS (`linux`, `macos`, `windows`), surface (`browser-dom`, `desktop-gui`, `office-apps`, `itsm-servicenow`) |
| **Finance & Quantitative Office Work** | **SEC EDGAR HTML+XBRL** (from our existing [data plan](AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md)), **FinanceBench / FinanceQA**, **SpreadsheetBench 2**, **OpenEnv-Arena-MultiDomain-RL-Mix** (finance/office), Prime Intellect macro-economic RLVR | Exact XBRL facts, formula/cell assertions, cross-field accounting invariants, calibrated financial rubrics | `sec-filings`, `spreadsheets`, `accounting-reconcile`, `compliance-audit`, `quant-analysis` |
| **Personal Assistant & Multi-App Ops** | **NeMo Gym Workplace Assistant** (5 databases, 26 tools), **AppWorld**, **$\tau^2$-bench** (airline/retail/telecom with simulated users), **xLAM** function calling | Exact final multi-DB state diffs, tool preconditions, policy compliance, valid abstention | `inbox-email`, `calendar-scheduling`, `travel-booking`, `customer-policy`, `cross-app-sync` |
| **Marketing & Customer Operations** | **UserRL** (gym environments paired with simulated users for multi-turn persuasion/support), **WebArena** e-commerce/CMS/forums, **Agent World Model (AWM)** (code + SQL synthetic mirror worlds) | Simulated-user goal outcomes, CMS/CRM DB state diffs, brand/compliance checklists | `campaign-copy`, `crm-ops`, `ecommerce-cms`, `customer-support`, `analytics-reporting` |
| **Medical & Healthcare** | **HealthBench**, **InsureBench**, ClinicalTrials.gov structured workflows, simulated EHR/claim portals | Expert clinical checklists with strict safety/hallucination vetoes, exact coding/schema checks | `clinical-triage`, `literature-synthesis`, `ehr-extraction`, `insurance-auth`, `patient-comms` |
| **Writing, Editing, Research & Legal** | **NeMo Gym CFBench** (multi-constraint instruction following) + Tavily web search envs, **CUAD** legal clauses, RaR/SRaR rubric-graded writing & research suites | Hard constraints (verbatim quotes, citations, schema, length) + calibrated semantic checklists | `technical-docs`, `editorial-rewrite`, `research-synthesis`, `legal-clauses`, `executive-briefs` |

### 2.3 Late-2026 Research Recipes Adopted Directly

1. **Self-Evolving Agent Harness (`Harness-RSI`, arXiv:2610.18813):** Continual PAC-learning admission rules and safety boundaries for evolving repo-level agent scaffolding without silent regressions across prior task families.
2. **Co-Evolving Skill Libraries (`SkillRL`, arXiv:2602.08234; `SAGE`, arXiv:2512.17102; `Skill-R1`, arXiv:2605.09359):** Distilling verified successes into reusable strategic procedures and failures into concise lessons, then co-evolving the library alongside RL across sequential task chains.
3. **Rubrics as Rewards (`RaR`), Step-wise Rubric Rewards (`SRaR`), and Verifiable Rubric Ranking (`RLVR²`):** Decomposing open-ended domain tasks into fine-grained verifiable checklists, attributing criteria to specific intermediate steps (separating process from outcome credit), and aggregating via within-group ordinal ranking to eliminate raw Likert scale drift and reward hacking.

### 2.4 Family-Level Contamination & Split Discipline

Every domain partitions **whole task families and source groups** (never splitting sibling issues of the same repo, same app template, or same clinical/financial source across splits) into 4 strictly disjoint pools, verified against `held_eval.exclusion_ids()` and [BENCHMARK_SPEC.md](BENCHMARK_SPEC.md):

| Pool | Visible to Master Architect? | Used for Executor RL? | Purpose |
| --- | --- | --- | --- |
| **`evolve_train`** | Yes (streamed in small clusters) | Yes (primary RL & adaptation pool) | Drives living codebase evolution, package authoring, KB curation, and executor RL |
| **`sibling_transfer`** | Scores only (raw details withheld during admission) | Held out from same-cluster edits | Gates whether an architectural edit generalizes within the same task family |
| **`standing_canary`** | Aggregate pass/regression counts only | Never edited against directly | Stratified sample across all previously solved families in the domain; blocks regressions |
| **`sealed_domain_confirm`** | Never | Never | Completely unseen task families opened once per generation swap for paired cold & adapting confirmation |

---

## 3. Five-Layer Composable Domain Package Architecture

Each living domain superagent is a standard multi-package NatLang workspace:

```text
domains/
  software-engineering/
    natlang.json                    # Domain kernel manifest + package router config
    kernel/                         # Domain-wide planner, milestone tracker, generic verification loop
      solve.nl
      solve/
        routePackages.nl            # readout: decision + crisp detectors -> mounted package list
        plan.nl
        execute.nl
        verify.nl
    packages/
      lang-python/                  # Package manifest + .nl procedures + TS helpers + SKILL.md + KB + compiled/
      lang-typescript/
      lang-rust/
      fw-nextjs/
      fw-pytorch/
      platform-linux-docker/
      workflow-security-audit/
    rubrics/                        # Frozen, read-only domain & milestone rubric modules
    .natlang/
      compiled/                     # Auto-loaded calibrated decisions & 0-FP crisp fast paths
      kb/                           # Scoped Experience KB (domain + package + function lessons)
      tune/                         # Optional hierarchical weight & soft-state releases
```

### Unified Five-Tier Scope Hierarchy

Extend NatLang's existing 4-tier scope model (`natlang:global | group:<domain> | repo:<sha> | fn:<siteId>`) into a clean **5-tier compositional hierarchy** shared by the **Experience KB**, **compiled artifacts**, and **hierarchical weight stacks**:

| Scope | Key Format | What Lives Here | Composition Behavior |
| --- | --- | --- | --- |
| **1. Global** | `natlang:global` | Cross-domain tool idioms, untrusted-input discipline, error recovery | Always mounted |
| **2. Domain** | `domain:<domain>` | Domain mental models (e.g., SWE debugging protocol, clinical safety vetoes) | Mounted for that domain superagent |
| **3. Package** | `pkg:<name>` | Language/framework/platform/workflow procedures, skills, lessons, calibrated decisions, fast paths, adapters | Mounted dynamically by the Package Router only when relevant |
| **4. Workspace / Repo** | `repo:<sha>` | Target codebase conventions, schemas, local build commands | Scoped to one repo/world; never leaks across repos |
| **5. Function** | `fn:<siteId>` | Site-specific contrastive lessons, calibrated decisions, 0-FP fast paths, Tier-1.5/2 adapters | Bound strictly to the active call site |

On native local models ([NATLANG_COMPILER.md](NATLANG_COMPILER.md) §4.4), weight-space compilation composes linearly across the exact same scopes:
$$C_{\ell,\text{call}} = C_{\ell,\text{global}} + C_{\ell,\text{domain}} + \sum_{p \in \text{mounted}} C_{\ell,\text{pkg}(p)} + C_{\ell,\text{repo}} + C_{\ell,\text{fn}}$$

On generic hosted or local models, the exact same package boundaries filter Stage-A KB lessons, `SKILL.md` progressive disclosure, calibrated decisions, and verified crisp fast paths so mounting 15 packages in a monorepo causes zero prompt bloat on unrelated tasks.

---

## 4. The Living Evolution Loop

```mermaid
flowchart TD
    T["Task Cluster from evolve_train\n(with family metadata & sandbox)"] --> R["Package Router\n(crisp detectors + readout: decision)"]
    R --> E0["Dispatch Executor Agent\n(Current Living Domain Codebase + Mounted Packages)"]
    E0 -->|"Passes cleanly & cheaply"| H["Harvest Executor + KB Telemetry"]
    E0 -->|"Fails or high cost"| D["Hierarchical Trace Fold & Causal Diagnosis\n(Function + Package Swaps + Local Probes)"]
    D --> M["Master Architect (Directory Reducer)\nEdit/Extend Packages, .nl Procedures, TS Helpers, Rubrics, KB"]
    M --> A["Targeted Sample-Efficient Adaptation\n(KB Probe -> Refactor -> Decision Cal -> Crisp Fast Path -> Latent TTT/Tune)"]
    A --> G{"3-Gate Continual Admission\n1. Target Lift\n2. Unseen Sibling Transfer\n3. Standing Canary (0 Regressions) + Cost"}
    G -->|"Reject"| RB["Atomic Copy-on-Write Rollback\n(Record negative evidence for Architect & Librarian)"]
    G -->|"Pass"| MG["Merge into Living Domain Repo\n(Atomic Commit + Provenance Receipt)"]
    MG --> F["4 Compounding Training Channels\n1. Architect  2. Executor RL  3. Meta-Learner  4. Librarian/KB"]
    MG -.->|"Every N Tasks"| C["Consolidation ('Sleep') Pass\nDeduplicate, Extract Shared Packages, Graduate KB -> SKILL.md, Prune"]
```

### Online Task-Cluster Evolution vs. Periodic Consolidation

1. **Online Task-Cluster Evolution:**
   - Process 2–3 tasks from a family together so the Master Architect sees shared structure rather than overfitting to one idiosyncratic prompt.
   - Enforce the **3-Gate Continual Admission Rule** before merging any codebase edit into the living domain repo:
     - **Gate 1 (Target lift):** Solves or measurably improves the target task cluster.
     - **Gate 2 (Sibling transfer):** Holds or improves on **unseen sibling tasks from the same family** (`sibling_transfer`), blocking task-specific hacks (`if (prompt.includes("..."))`).
     - **Gate 3 (Standing domain canary + parsimony):** Zero regressions on a stratified canary slice drawn from all previously solved families in the domain, plus no unjustified increase in serving tokens/cost or critical violations.
2. **Periodic Consolidation ("Sleep") Passes:**
   - Every $N$ admitted updates (e.g., every 10–20 tasks in a domain), run a dedicated refactoring pass with no new tasks:
     - Extract repeated patterns from specific handlers up into shared language/framework/domain packages.
     - Merge overlapping `.nl` functions and eliminate dead branches.
     - Graduate high-use, positive-lift KB entries into readable package `SKILL.md` files or crisp TypeScript helpers (`natlang kb graduate`), and prune low-lift/stale entries.
     - Re-verify calibrated decisions and 0-FP crisp fast paths across the updated domain snapshot.

---

## 5. Required NatLang Primitives, Runtime Changes & Affordances

Every addition below extends an existing repository mechanism (`AGENTS.md`: *"one implementation per concept"*, *"policy is natural language; mechanism is crisp"*, and zero unconditional Neuralese dependency in product code).

### 5.1 First-Class Verifiable `Rubric` & `milestone(...)` Primitives (Making Agent-Defined RL Rewards Safe)

To let a Master Architect define task rewards and intermediate process rewards for RL **without reward hacking**, add a portable `@natlang/node/rubric` module integrated with [workflow_rubric.py](../training/neuralese/natlang_neuralese/rl/workflow_rubric.py):

- **Declarative `Rubric` artifact (`natlang.rubric/1`):**
  - Combines **exact TypeScript assertions** (`check`: exit codes, DB/file diffs, arithmetic, schema, verbatim quote grounding, forbidden actions) with **narrow `readout: decision` semantic predicates** (`predicate`: boolean or finite-level criteria judged independently).
  - Every criterion declares `weight`, optional `critical: true` (a critical veto disqualifies the entire rollout and ranks below every eligible attempt), and optional `milestone` binding (enabling **Step-wise Rubric Rewards / SRaR**).
- **Four Mandatory Anti-Goodhart Safeguards:**
  1. **Read-only verifier isolation:** Master-authored rubrics compile into a frozen verifier scope outside the executor's writable folder and invisible to the executor prompt (extending `protect:` and `SourceEvaluator` isolation).
  2. **Environment-anchored ceiling:** Whenever an external environment verifier exists (SWE unit tests, container checks, OSWorld/WebArena/$\tau^2$ state verifiers), agent-defined milestones and rubrics act **strictly as bounded process shaping**—they never outrank a true environment pass and cannot award positive total reward when the environment verifier fails critically.
  3. **Automated adversarial rubric stress-test before RL admission:** Before an agent-authored rubric (for writing, marketing, medical, or open-ended work) can emit RL rewards, an automated gate runs it on: (a) an empty/dummy response, (b) a plausible-shortcut/sycophantic response, and (c) reference/flawed contenders (reusing our Tier-A/B calibration protocol in [AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md](AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md) §6). Any rubric that fails monotonicity or rewards dummy/shortcut outputs is rejected with a diagnostic.
  4. **Within-group ordinal ranking (`RLVR²`) for multi-criteria rubrics:** When running GRPO across $K$ rollouts on soft multi-criteria rubrics, compute group advantages from ordinal/Pareto dominance over rubric vectors (with critical-violation disqualification first) rather than raw unweighted sums—preventing one noisy criterion from dominating RL gradients.
- **`milestone(name, evidence)` runtime hook:**
  - Lightweight runtime primitive available inside `.nl` functions and TS helpers (`ts-host/src/runtime/`) that emits typed, timestamped checkpoint events into the execution graph and call store (e.g., `reproduced_failure`, `isolated_root_cause`, `verified_citations`, `draft_checked`).
  - Powers both **step-wise RL credit assignment** and **hierarchical trace folding** for 100–300 step trajectories.

### 5.2 Composable Domain Package Manifests & Dynamic Mounting

Extend `natlang.json` (`natlang.package/v2`), `Context`, `project-kb.ts`, `compiled-artifacts.ts`, and `adaptation/weights/`:

- **Capability manifest (`provides` + `matches`):** A NatLang package declares its exported `.nl` procedures, TS helpers, `SKILL.md` playbooks, KB scope (`pkg:<name>`), compiled artifacts, and lightweight crisp/semantic match detectors (e.g., `files: ["Cargo.toml"]`, `domain: "swe"`, `tags: ["rust"]`).
- **Dynamic package mounting (`mountPackages(domainRoot, names)`):** Resolves a selected subset of packages into one bound `Context` + scoped `compiler` overlay (merging only those packages' calibrated decisions, verified crisp fast paths, KB scopes, and weight bindings) without loading unmounted packages into prompts or memory.
- **5-tier scope support (`domain:<name>` and `pkg:<name>`):** Extend scope validation and filtering in [experience-kb.ts](../ts-host/src/memory/experience-kb.ts), [project-kb.ts](../ts-host/src/memory/project-kb.ts), [kb_overlay.py](../training/neuralese/natlang_neuralese/compiler/kb_overlay.py), and [hkb_bridge.py](../training/neuralese/natlang_neuralese/compiler/hkb_bridge.py).

### 5.3 Universal `EnvironmentService` Bridge (Sandboxes, Desktops, Browsers, Simulated Users)

Add a clean host service adapter (`ts-host/src/environments/`) wrapping external RL environment protocols behind typed, journaled NatLang services:

- **Supported transports:** OpenEnv WebSocket (`reset`/`step`/`state`), Harbor / Docker terminal containers, BrowserGym / OSWorld GUI sessions (emitting typed `Image` screenshots + DOM/accessibility trees + grounded click/type actions), MCP tool servers, and UserRL / $\tau^2$ simulated-user conversation services.
- **Security by construction:** Every external observation string (web DOM, terminal stdout from untrusted repos, customer/user messages, emails, OCR text) enters NatLang wrapped in `Untrusted<string>` so prompt injections inside websites, repos, or simulated users remain fenced data.
- **Deterministic replay & on-policy repair:** Because every service call passes through NatLang's existing `recordingServices` journal, we inherit deterministic trace inspection, causal swaps, and turn-boundary teacher repair across external sandboxes automatically.

### 5.4 Multi-Package Domain Workbench & Continual Evolution CLI (`natlang evolve`)

Extend the compact 5-verb Supervisor Workbench ([supervisor-workbench.ts](../ts-host/src/optimization/supervisor-workbench.ts), [live-supervisor.ts](../ts-host/src/optimization/live-supervisor.ts)) and [supervision.ts](../ts-host/src/cli/supervision.ts):

- **Package-aware `inspectProject`:** Lists domain kernel + installed packages, dependency graph, mounted detectors, idiom warnings, and per-package compiled/KB inventory.
- **3-gate continual admission service:** Replaces single-split dev acceptance with automated evaluation on `target_cluster`, `sibling_transfer`, and `standing_canary` (with copy-on-write folder + KB savepoint rollback on any regression).
- **Consolidation verb (`natlang evolve consolidate <domain-dir>`):** Launches a no-new-task refactoring & skill-graduation pass gated by the full `standing_canary`.
- **Unified `natlang evolve <domain-dir> --source <env-spec>` CLI:** Streams task clusters from any connected HF/OpenEnv/Harbor/NeMo Gym source through the living evolution loop, writing Pareto progress, package growth, and 4-channel training datasets.

### 5.5 Hierarchical Trace Folding & Package-Level Causal Attribution

Long-horizon tasks (50–300 turns in SWE or OSWorld) cannot fit raw logs into a Master Architect's context:

- **Milestone & span folding (`ts-host/src/calls/trace-view.ts`):** Summarize long executions into a compact tree keyed by `milestone(...)` and package/callable-folder spans (showing turns, tokens, retries, tool errors, and exact milestone reached/missed), with on-demand drill-down into any single failing span.
- **Package-level causal swaps (`ts-host/src/optimization/causal.ts`):** Extend bidirectional `diagnoseCausal` to swap either an individual `.nl` function OR an entire mounted package (`pkg:lang-rust`, `pkg:browser-dom`) between student and teacher—quickly isolating whether the failure lives in the domain planner, a specific language/tool package, or the environment verifier.

### 5.6 Unified Four-Channel Training Collector

Extend our call-store & RL trajectory exporters (`scripts/neuralese_data/`) to emit four strictly schema-typed, contamination-checked streams from every evolution run:

1. `architect_trajectories` (Master Architect edits, diffs, inspection steps, and 3-gate admission outcomes),
2. `executor_trajectories` (Executor full call graphs, mounted packages, service journals, milestones, environment + step-wise rubric rewards, plus OPSD verifier-diff twins),
3. `adaptation_episodes` (causal attribution + before/after Solve-Absorb-Compress interventions + paired sibling lift + serving-cost delta), and
4. `kb_curation_episodes` (Librarian `SKIP/ADD/MERGE/REPLACE/GRADUATE/PRUNE` decisions paired with empirical counterfactual lift on subsequent tasks in the same package/domain).

---

## 6. The Four Compounding Training & Meta-Learning Flywheels

| Flywheel | Model / Component Trained | Recipe | Promotion Gate |
| --- | --- | --- | --- |
| **1. Master Architect** | Frontier-warmed supervisor model (e.g., Inkling-2-Mini) | Segmented teacher-likelihood warmup on verified multi-package evolution traces → RL rewarded by `target_lift + sibling_transfer - canary_regression - cost_bloat` | Paired lift on unseen domain task families (building reusable packages without canary regressions) |
| **2. Local Executor** | Local student (`LFM3` + future backbones) | Priority-pool whole-graph GRPO with environment ceiling + step-wise rubric rewards (`SRaR` / `RLVR²`) + local On-Policy Privileged Self-Distillation (`OPSD`) on verifier diffs + segmented distillation on portability-gap cases | Paired cold & adapting confirmation lift on `sealed_domain_confirm` + `held-v3`, zero critical-violation regression |
| **3. Meta-Learner & Compiler** | Neural one-pass compiler (`HeaderEncoder` + dual head), Tier-1.5 4K-param latent TTT, `adaptCampaign.nl` strategist, crisp/decision lowering policies | Meta-RL / FO-MAML over real cross-domain adaptation episodes; behavioral KL distillation of winning package/function adaptations | Real few-shot (1–10 example) lift on unseen task families beating uncompiled base AND shuffled-site controls |
| **4. KB & Bayesian Librarian** | `ScopedExperienceKB` writer + `NatlangLibrarian` (`SKIP / ADD / MERGE / REPLACE / GRADUATE`) | Counterfactual sibling-task lift supervision from real retrieval & canary outcomes across `domain:` and `pkg:` scopes | Real retrieved-memory lift over both bare base and shuffled-KB controls, with bounded KB size |

---

## 7. NatLang-Native Decomposition (`AGENTS.md` Compliance)

| Unit | Natural-Language Policy | Crisp Mechanism |
| --- | --- | --- |
| **Package routing** | `routePackages.nl` (`readout: decision`, choosing domain packages from task cues) | File/environment detectors, package manifest loader, `mountPackages` |
| **Master Architect loop** | `evolveDomain.nl` & `consolidateDomain.nl` (`kind: directory-reducer`) | Copy-on-write `Folder`, 3-gate continual admission runner, atomic commit/rollback |
| **Verifiable task rubrics** | Semantic `readout: decision` predicates inside a `Rubric` | Exact TS assertions, read-only verifier sandbox, adversarial dummy/shortcut gate, `RLVR²` ordinal aggregator |
| **External environments** | Domain `.nl` procedures deciding actions over typed tools | `EnvironmentService` bridge (OpenEnv/Harbor/BrowserGym/UserRL), `Untrusted<T>` tainting, service journal |
| **Causal & adaptation strategy** | `adaptCampaign.nl` + `nextOptimization.nl` (`pluggable`) | Bidirectional swap runner, milestone trace folder, 0-FP crisp verifier, temperature calibrator, Pareto ledger |
| **KB curation & graduation** | `NatlangLibrarian` discrete action policy | Transactional 5-scope KB overlay, fail-closed `HeldAdmission`, pre-top-k `exclude_tasks`, atomic `SKILL.md` writer |

---

## 8. Phased Execution Plan & Non-Negotiable Guardrails

### Phase 0 — Scope & Contamination Setup (Week 1)
- Define the normalized task-family metadata schema (`domain`, `sub_family`, `language_or_platform`, `verifier_kind`, `latency_tier`, `source_group`) and register it in `scripts/data_registry.py`.
- Audit candidate HF RL Environments Hub / OpenEnv / Harbor / NeMo Gym / Verifiers suites against `held_eval.exclusion_ids()` and create immutable 4-way family splits (`evolve_train`, `sibling_transfer`, `standing_canary`, `sealed_domain_confirm`).

### Phase 1 — Core NatLang Primitives (Weeks 1–2)
- **P1.1 Verifiable `Rubric` + `milestone(...)` primitives (`ts-host/src/rubric/` + `workflow_rubric.py` bridge):** Typed checklists, `critical` vetoes, environment-anchored shaping, automated dummy/shortcut calibration gate, and `RLVR²` / `SRaR` scoring hooks.
- **P1.2 Domain package manifests, `mountPackages`, and `domain:` / `pkg:` scopes:** Extend `natlang.json`, `project-kb.ts`, `compiled-artifacts.ts`, `kb_overlay.py`, and weight bindings cleanly.
- **P1.3 `EnvironmentService` bridge (`ts-host/src/environments/`):** First adapters for OpenEnv WebSocket, Harbor/Docker terminal containers, BrowserGym/OSWorld (with typed `Image`), and simulated users—all with `Untrusted<T>` tainting and journaled replay.

### Phase 2 — Three Anchor Living Domain Codebases & `natlang evolve` (Weeks 2–4)
- Ship `natlang evolve` (3-gate continual admission, package-aware `inspectProject`, milestone trace folding, package-level causal swaps, and consolidation passes).
- Bootstrap the first **3 anchor living domain codebases**:
  1. **Software Engineering & Terminal** (seeded from `SWE-rebench-V2`, `Terminal-Lego-15k`, `Terminal-Bench 2`, `Endless Terminals`; packages for Python, TypeScript, Rust, Linux/Docker).
  2. **Computer Use, Browser & Office** (seeded from `OSWorld 2.0`, `BrowserGym` / `WebArena` / `WorkArena`, `SpreadsheetBench 2`; packages for browser DOM, desktop GUI, spreadsheets).
  3. **Business, Finance & Personal Assistant** (seeded from `NeMo Gym Workplace Assistant`, `AppWorld`, `$\tau^2$-bench`, SEC EDGAR XBRL, `FinanceBench`; packages for filings, multi-DB ops, customer policy).
- **Proof milestone before scaling:** Demonstrate that across 50+ streamed task clusters per anchor domain, **unseen `sibling_transfer` pass rate increases while `standing_canary` stays regression-free and serving cost decreases** through package reuse, KB graduation, decision calibration, and crisp fast paths.

### Phase 3 — Expand to Full Multi-Domain Portfolio (Weeks 4–6)
- Bring online the next 4 living domain codebases using the exact same loop and rubric-calibration gates:
  4. **Marketing & Customer Operations** (`UserRL`, `WebArena` CMS/e-commerce, `AWM` CRM sims),
  5. **Writing, Editing & Research** (`CFBench`, Tavily search, grounded synthesis & citation rubrics),
  6. **Medical & Healthcare** (`HealthBench`, `InsureBench`, ClinicalTrials.gov with strict clinical-safety vetoes),
  7. **Legal & Compliance** (`CUAD` + policy-gate workflows).

### Phase 4 — Four-Channel Co-Evolution & Generation Confirmation (Ongoing)
- Harvest all 4 trajectory streams continuously and co-train: (1) Master Architect, (2) Local Executor (`LFM3` via whole-graph GRPO + SRaR/RLVR² + OPSD), (3) Neural Compiler / Tier-1.5 Meta-Learner / Adaptation Strategist, and (4) Scoped KB & Bayesian Librarian.
- Confirm every generation upgrade once on `sealed_domain_confirm` (paired cold + adapting lift, critical-violation rate, silent-failure rate, serving-cost multiplier, and whole-family 95% bootstrap intervals).

### Non-Negotiable Guardrails
1. **No one-off patch swamps:** Every living-codebase edit requires passing unseen `sibling_transfer` + zero `standing_canary` regressions; periodic consolidation passes actively prune bloat.
2. **No uncalibrated agent-defined RL rewards:** External environment verifiers remain an immutable ceiling whenever present; every open-ended agent-authored rubric must pass read-only isolation and adversarial dummy/shortcut stress tests before RL admission.
3. **Strict family-level contamination hygiene:** Whole task families stay on one side of every split; `sealed_domain_confirm` is never exposed to Master Architect, KB writes, or training.
4. **Shuffled-memory & shuffled-package ablations:** Every KB, package-adapter, or compiled-site gain must beat both bare base and shuffled/wrong-package controls on paired held tasks.
5. **Product stays generic-model friendly:** Every living domain codebase, package router, `Rubric`, `EnvironmentService`, Layer-1 KB, calibrated decision, and crisp fast path runs cleanly on ordinary hosted or local models with zero unconditional Neuralese dependency; native neural compilation, Tier-1.5 latent TTT, and hierarchical LoRA plug in as clean Layer-2 accelerators.
