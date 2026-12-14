---
name: natlang-adaptation
description: Run a sample-efficient adaptation campaign to make a Natlang program reliable, fast, and cheap on a smaller local model using bidirectional causal attribution, zero-teacher local probes, and the Solve-Absorb-Compress intervention ladder.
---

# Natlang Adaptation Campaigns

Use this skill when a Natlang program works on a frontier model (or partially works on a small model) and your job is to install reliable, independently verified capability in a smaller local model with minimal frontier calls and minimal serving cost.

Keep the core metric in view at every step: **verified unseen local capability installed per unit of frontier intelligence spent, at the lowest serving cost on the Pareto frontier**.

## Campaign workflow

### Phase 1 — Establish the envelope and isolate causal culprits

Never tune blindly across a whole program. Run `diagnoseCausal` (or `campaign.diagnose()`) on the training split first:

1. **Envelope separation:** Split student failures into `teacherPassingFailedCases` (real local-model capability gaps) versus `designOrOracleGaps` (cases where even the frontier model fails — fix the program design, missing environment facts, or oracle first before adapting).
2. **Bidirectional function-level attribution:**
   - **Teacher-down ablation** runs the frontier model everywhere except swaps one authored Natlang component at a time to the local student. This exposes *every* non-student-ready function, even when multiple functions fail jointly ("AND-gates"), and automatically extracts typed per-function boundary unit cases (`boundaryUnitCases`).
   - **Student-up rescue** swaps each culprit (and minimal culprit pairs when singles rescue zero tasks) to the frontier model to prove end-to-end rescue leverage.

### Phase 2 — Discover boundaries at zero frontier cost

Before spending frontier calls on large synthetic datasets, run `probeLocalWeaknesses` (or `campaign.probe()`):

- Supply domain **metamorphic / invariance perturbations** (role reversals such as lender/borrower swaps, argument reorderings, paraphrases, irrelevant distractors). Any flip or failed postcondition is a guaranteed high-leverage bug found for **zero frontier calls**.
- Run 2–4 cheap local replicates to surface **sampled self-disagreement** on boundary cases.
- Feed only the discovered `boundaryInputs` into the independent oracle (`demonstrate()`).

### Phase 3 — Check cheap cross-application reuse

If a shared typed skill-bundle index exists (`skillBundleIndexDir`), call `matchSkillBundles` / `campaign.transfer()` to screen contract- and tag-matched bundles on a small local slice (default 8 cases). Retain a bundle **only** on positive paired lift with zero regressions.

### Phase 4 — Run the Solve $\rightarrow$ Absorb $\rightarrow$ Compress ladder

Track every candidate on one 3-axis Pareto ledger (`quality`, `servingCostMultiplier`, `frontierCallsSpent`, `regressions`, paired 95% group-clustered bootstrap CI). Use **two-tier screening** (target failures + deterministic passing canary slice) so bad proposals fail fast without re-running the entire training suite.

1. **Diagnostic probe first (`memory-probe`):** Inject 4–8 verified contrastive lessons via scoped experience memory (`createMemoryProbeMethod`).
   - **If memory fixes the component:** you have proven the capability is reachable on the local model. Do **not** stop at prompt-bloated examples — absorb them down the ladder (cleaner instructions, soft prompt, or hierarchical LoRA via `createNativeTuneMethod`) so serving cost returns to $\le 1.0\times$.
   - **If clear contrastive examples still fail:** stop spending weight-fitting compute and escalate to **program refactoring** (`createStructuralRefactorMethod`): split an entangled function into typed stages, move exact counting/joins/bookkeeping into crisp TypeScript, tighten an output type, or add an `ensures:` postcondition.
2. **Compress winning behavior down the cost ladder:**
   - Replace multi-turn finite classifications with single-pass calibrated scored decisions (`createDecisionCompileMethod`).
   - Promote predictable high-frequency slices to guarded crisp TypeScript fast-paths under the strict 0-FP dev + confirmation gate (`createCrispPromoteMethod`), with automatic fallback to the neural function on misses or contract violations.

### Phase 5 — Confirm once and publish (or roll back)

Call `campaign.confirm()` (or `lesson.examine()`) to freeze candidates, verify zero practice regressions and full component coverage, measure on the validation split, and open the locked confirmation test split **once** with paired whole-group 95% bootstrap intervals. Publish only when confirmation passes with zero regressions; optionally call `campaign.exportSkillBundle(...)` to package the verified capability for future applications.

## Executable SDK entry points (`@natlang/node/optimize`)

- `adapt(preparedSuite, options)` — executable Natlang strategist (`adaptCampaign.nl`) over crisp primitives (`diagnose`, `probe`, `transfer`, `experiment`, `pareto`, `paretoTable`, `confirm`, `publish`, `exportSkillBundle`, `run`).
- `diagnoseCausal(preparedSuite, options)` — function-level bidirectional causal attribution and boundary unit-case extraction.
- `probeLocalWeaknesses(preparedSuite, options)` — zero-teacher-cost local invariance and self-disagreement probing.
- `createBuiltInTeachingMethods({ memoryProbe, structuralRefactor, nativeTune, decisionCompile, crispPromote })` — unified Solve-Absorb-Compress method ladder.
- `packageSkillBundle`, `saveSkillBundle`, `listSkillBundles`, `matchSkillBundles`, `screenSkillTransfer` — cross-application typed skill bundles.

See [../natlang-authoring/references/adaptation.md](../natlang-authoring/references/adaptation.md) and [../natlang-authoring/references/tuning.md](../natlang-authoring/references/tuning.md) for suite authoring, identity pinning, and error recovery.
