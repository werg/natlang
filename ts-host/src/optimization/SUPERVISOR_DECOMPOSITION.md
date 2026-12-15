# In-NatLang Supervisor Workbench — Decomposition

**Status:** Active implementation  
**Date:** 2026-12-15  
**Companion plans:** [AI-as-Function Co-Evolution Plan](../../../plans/AI_AS_FUNCTION_COEVOLUTION_PLAN.md), [Adaptation Campaign Decomposition](../../../plans/ADAPTATION_CAMPAIGN_DECOMPOSITION.md).

## Policy vs. Mechanism Split

Per `AGENTS.md` ("policy is natural language; mechanism is crisp"), every authoring, diagnosis, knowledge-base curation, and compilation *decision* stays in natural language (the supervisor directory reducer + progressively disclosed skills), while exact verification, isolated execution, caching, transactional overlays, and Pareto accounting stay crisp.

| Unit | Implementation | Category | Why |
| --- | --- | --- | --- |
| Supervisor authoring & adaptation loop (`SUPERVISOR_REDUCER_NL`) | Natural-language `kind: directory-reducer` function bound to `natlang-authoring`, `natlang-integration`, `natlang-adaptation` skills | Own `.nl` function | Deciding how to decompose a domain, which failures to inspect, what contrastive lesson to add, and when to compile or refactor is semantic policy. |
| File manipulation (`list_files`, `search_files`, `read_file`, `write_file`, `edit_file`, `delete_file`, `diff_files`) | Existing transactional `Folder` / directory-reducer tools (`ts-host/src/native/`) | Crisp mechanism | Exact copy-on-write filesystem semantics and proposal rollback. |
| `checkProject(folder)` | Crisp wrapper over `SourceEvaluator.check` + recovery hints (`supervisor-workbench.ts`) | Crisp verifier | Exact compiler, TypeScript, constrained-source, `SKILL.md`, and pinned-signature validation. |
| `runDevSuite(folder, options)` | Crisp wrapper over `suiteExecution` + `rehearsal.ts` with `dev_fit`/`dev_canary` split and content-addressed cache (`supervisor-workbench.ts`) | Crisp service | Exact isolation from hidden splits (`student_train`, `ctrl_val`, `confirm`), deterministic caching by `(program, kb, compilation, case, executor)`, and exact cost accounting. |
| `inspectTrace(runId, options)` | Crisp wrapper over `trace-view.ts` and `diagnoseCausal` (`supervisor-workbench.ts`) | Crisp service | Exact call-tree projection, retrieved KB attribution, per-function token/call breakdown, and causal swap attribution. |
| `kb` (`retrieve`, `curate`, `recordOutcome`, `commit`, `rollback`) | Crisp client to `TransactionalKBOverlay` (`kb_overlay.py`) with Layer-1 local in-memory transactional fallback (`supervisor-workbench.ts`) | Crisp service | Exact copy-on-write isolation, pre-top-k `exclude_tasks`, fail-closed `HeldAdmission`, dual-view Stage-A/Stage-C sync, and zero unconditional Neuralese dependency in product code. |
| `compile` (`compileDecision`, `promoteCrisp`, `paretoDiff`) | Crisp wrapper over `hot-rebuild.ts` (`compileAndPersistDecisionArtifact`, `verifyAndPersistCrispFastPath`) + `ParetoLedger` | Crisp verifier & artifact writer | Exact temperature calibration, strict 0-FP verification over disjoint `dev_fit`/`dev_canary`, persistent project artifacts, and exact 3-axis Pareto accounting. |
| External skill binding (`loadShippedAuthoringSkillFiles`, `withBoundSkillFiles`) | Crisp Node loader feeding `ts-host/src/skills/disclosure.ts` (`ts-host/src/skills/node.ts`) | Crisp plumbing | Progressive disclosure via `read_code("skills.<name>")` without copying markdown into target app workspaces. |

## Invariants
1. **No hidden split access:** `runDevSuite` accepts only visible development cases; `student_train`, `ctrl_val`, and `confirm` never enter the supervisor's folder or service scope.
2. **No premature language limits:** Turn/time budgets live strictly in the RL or experiment harness, never in NatLang directory-reducer semantics.
3. **Layer 1 independence:** Every workbench verb runs cleanly with generic models (`GPT Terra`, `Inkling`, etc.) via the built-in local transactional KB fallback; Layer 2 (`ScopedExperienceKB` + `NatlangLibrarian` + `PerCallNeuralHKBCompiler`) plugs in seamlessly when configured.
