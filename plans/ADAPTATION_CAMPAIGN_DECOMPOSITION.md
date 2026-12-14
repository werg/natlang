# Sample-Efficient Adaptation Campaigns: Decomposition

Status: implementing on main 2026-12-14 (`plans/OWNER_REVIEW.md`, review after the fact).

## Goal

Unify Natlang's existing adaptation, tuning, memory, and compilation primitives into one sample-efficient, Pareto-aware campaign architecture that answers one question:

> **How much reliable, independently verified capability can Natlang install in a small local model per unit of frontier intelligence spent — and at what serving cost?**

## Architectural rule: policy is natural language; mechanism is crisp

Rather than exposing fifteen overlapping ML-ops APIs, the host supplies **five sharp, composable crisp mechanisms** and lets natural-language campaign policies (`applications/program-improver/adaptCampaign.nl` and `teachStep.nl`) decide which experiment to run next, when to probe with memory versus refactor code, when to absorb/compress down the serving-cost ladder, and when to stop.

### Core design principles

1. **Function-level bidirectional causal attribution (not raw-turn guessing).**
   - Every Natlang call already runs inside a typed `Frame` carrying its authored component key (`Frame.componentKey` in `ts-host/src/runtime/context.ts` and `kernel.ts`).
   - Evaluation workers forward `{ component, callId, kind }` to the coordinator (`worker-entry.ts` / `worker.ts`), enabling exact per-component routing for both generation turns and finite decision readouts (`EvaluateOptions.componentRouting`).
   - **Teacher-down ablation** runs the frontier teacher everywhere except swaps one authored component at a time to the local student: this immediately exposes *every* non-student-ready component even under multi-component AND-gate failures, and extracts exact typed per-function boundary unit cases (`inputs`, `teacherOutput`, `studentOutput`, `brokeTask`).
   - **Student-up rescue** runs the local student everywhere except swaps a culprit component (and minimal culprit pairs when individual swaps rescue zero tasks) to the frontier teacher to prove end-to-end rescue leverage.

2. **Zero-teacher-cost local weakness discovery.**
   - Before spending frontier calls, `probeLocalWeaknesses` runs cheap local-only **metamorphic / invariance perturbations** (caller-supplied role swaps, order shuffles, paraphrases, distractors) and **multi-sample self-consistency** checks on the student, surfacing self-contradictions and high-disagreement boundary cases at zero frontier cost.

3. **Diagnostic-probe-first Solve $\rightarrow$ Absorb $\rightarrow$ Compress ladder (including code refactors).**
   - Cheap reversible **scoped memory / contrastive demonstrations** act as a *diagnostic probe* first:
     - If demonstrations fix a component, the capability is reachable — absorb them down the cost ladder (instructions $\rightarrow$ soft prompt / hierarchical LoRA $\rightarrow$ calibrated single-pass decision $\rightarrow$ guarded crisp TypeScript fast-path) so serving cost drops back to $\le 1.0\times$.
     - If demonstrations still fail, stop wasting weight-fitting compute and escalate to **program refactoring** (decompose the function, tighten output types, add crisp helpers or postconditions), tracked on the exact same Pareto frontier ledger.

4. **Two-tier sequential screening + 3-axis Pareto frontier ledger.**
   - Candidate edits and fitted executors are screened first on the targeted failure cluster plus a deterministic canary regression slice (`screenCases`), advancing to full training/validation evaluation only when the screen clears with zero canary loss.
   - Every candidate is tracked on one Pareto table recording: `quality`, paired regressions, paired 95% bootstrap confidence interval, `servingCostMultiplier` (model calls / tokens / latency vs baseline), `frontierCalls`, `trainingMs`, and `interventionKind`.

5. **Concrete, falsifiable cross-application transfer via typed skill bundles.**
   - Reusable capabilities are packaged as portable typed bundles (`natlang.skill-bundle/1`): input/output contract fingerprint, failure-signature tags, contrastive mini-exam, and optional instructions/memory/adapter/crisp artifacts.
   - A new campaign matches candidate bundles by contract and tags, screens them cheaply on a small local slice (default 8 cases), and retains a transferred bundle only on positive paired lift with zero regressions.

## Part-by-part decomposition

| Part | Decision | Unit | Why |
| --- | --- | --- | --- |
| Propagate authored component key through `Frame` & evaluation worker | crisp | `ts-host/src/runtime/context.ts`, `kernel.ts`, `evaluation/types.ts`, `worker-entry.ts`, `worker.ts`, `runner.ts` | Exact runtime identity of every authored call; zero heuristics or prompt matching. |
| Function-level bidirectional causal attribution (teacher-down ablation + student-up rescue + pair fallback + boundary unit case extraction) | crisp | `diagnoseCausal` in `ts-host/src/optimization/causal.ts` | Exact counterfactual execution & accounting over `evaluate(..., componentRouting)`. |
| Zero-teacher-cost local weakness discovery (metamorphic/invariance pairs + sampled self-consistency) | crisp | `probeLocalWeaknesses` in `ts-host/src/optimization/causal.ts` | Exact local execution and disagreement measurement; spends zero frontier calls. |
| Two-tier sequential screening & 3-axis Pareto frontier ledger (quality, serving cost, frontier spend, paired bootstrap CI) | crisp | `ts-host/src/optimization/pareto.ts` & `teaching.ts` | Exact screening math, deterministic canary selection, bootstrap intervals, and Pareto dominance. |
| Unified silo bridge methods (scoped memory diagnostic probe, native tune pipeline, calibrated decision compile, guarded crisp fast-path promotion, structural refactor candidate) | crisp (pluggable hooks) | `ts-host/src/optimization/methods.ts` | Bridges existing `memory/experience-kb.ts`, `tune/pipeline.ts`, `tune/decision-compile.ts`, and `tune/crisp-promote.ts` under one `TeachingMethod` + ladder contract without duplicating implementations. |
| Cross-application typed skill bundles (package, index, contract-match, fast local transfer screen, zero-regression gate) | crisp | `ts-host/src/optimization/skill-bundles.ts` | Exact contract/tag matching, content-addressed bundle verification, and paired transfer gating. |
| Campaign strategist policy (choose phase/intervention: diagnose, probe, transfer, memory-probe, refactor, edit, fit, compress, confirm, stop) | fn | `applications/program-improver/adaptCampaign.nl` (bundled into `authored-source.ts`) | Semantic campaign strategy lives in natural language; bounded by crisp host verifiers and budget gateway. |
| Lesson micro-step policy (choose repair, contrast, recall, examples, edit, fit, stop) | fn | `applications/program-improver/teachStep.nl` | Already natural language; extended to read causal attribution and memory-probe signals cleanly. |
| Executable campaign orchestrator (`adapt()`) | crisp host | `ts-host/src/optimization/campaign.ts`, exported via `ts-host/src/optimization/index.ts` & CLI | Fixed durability, budget protection, frozen-exam isolation, rollback, and Pareto reporting around the `.nl` strategist. |
| Frontier adaptation skill & references | docs / skill | `skills/natlang-adaptation/SKILL.md`, `skills/README.md`, `skills/natlang-authoring/references/adaptation.md`, `ts-host/src/cli/commands.ts`, `scripts/stage-npm-package.mjs` | Teaches external frontier agents the full campaign workflow and installs cleanly via `natlang skills install`. |
| Adaptation-efficiency benchmark protocol | spec | `plans/BENCHMARK_SPEC.md` (Column 4) | Pins the matched-budget benchmark measuring verified unseen local capability installed per unit of frontier intelligence spent. |

## Review and field use in Greyvale

The campaign strategist chooses contrasting exercises by index from training probes. It sees
the changed outcomes, practice history, actual remaining allowance and prior interventions.
The lesson admits only independent labels after checking protected inputs and source groups.
Method dispatch uses the same lesson state and allowance. Arithmetic, receipt binding, weight
loading and isolation from active releases belong to the host. Selection uses held-out evidence.
Probe inputs and teacher traces stay out of portable artifacts.
