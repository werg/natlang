---
name: natlang-adaptation
description: Run a sample-efficient adaptation campaign to make a Natlang program reliable, fast, and cheap on a smaller local model using bidirectional causal attribution, zero-teacher local probes, and the Solve-Absorb-Compress intervention ladder.
---

# Natlang Adaptation Campaigns

Use this skill when a Natlang program works on a frontier model (or partially works on a small model) and your job is to install reliable, independently verified capability in a smaller local model with minimal frontier calls and minimal serving cost.

Keep the core metric in view at every step: **verified unseen local capability installed per unit of frontier intelligence spent, at the lowest serving cost on the Pareto frontier**.

## Discover a failure before teaching

Run `natlang guide developer` for the offline procedure. Use `defineRehearsal` from
`@natlang/node/optimize` to cross named changes on cloned snapshots and keep siblings together.
Inspect `lab.preview()` before spending calls. Pass `lab.cases` and `lab.oracle` into the suite and
`lab.perturb` and `lab.project` into `adapt`. Inspect `lab.report(await campaign.probe())`. Replay
a minimal failure with `lab.replay(id, execute, observe)`. Use `await campaign.advise(lab)` for a
budgeted frontier review of failed checks and coverage. The advice has no publication authority.

## Campaign workflow

### Phase 1 — Establish the envelope and isolate causal culprits

Choose training cases with observable outcomes. For inexpensive initial discovery use the local probes below. Use `diagnoseCausal` or `campaign.diagnose()` on the training split for targeted comparisons.

1. **Envelope separation:** Split student failures into `teacherPassingFailedCases` (observed local failures rescued by this teacher) versus `designOrOracleGaps` (cases where even the frontier model fails — inspect the program, context, oracle and teacher behavior before adapting).
2. **Bidirectional function-level attribution:**
   - **Teacher-down ablation** runs the frontier model everywhere except swaps one authored Natlang component at a time to the local student. Inspect teacher-down breaks alongside student-up rescues. For matching named JSON arguments, `boundaryUnitCases` carries the signature and actual teacher and student returns. A teacher passing the root task provides evidence for the example. Individually check it before training on it.
   - **Student-up rescue** swaps each culprit (and minimal culprit pairs when singles rescue zero tasks) to the frontier model to prove end-to-end rescue leverage.

### Phase 2 — Discover boundaries at zero frontier cost

Before spending frontier calls on large synthetic datasets, run `probeLocalWeaknesses` (or `campaign.probe()`):

- Supply domain **metamorphic / invariance perturbations** (role reversals such as lender/borrower swaps, argument reorderings, paraphrases, irrelevant distractors). Pass `project` to compare the observable decision when wording may vary. Check apparent violations against the oracle. Use a training scorer without remote judges and a local decision backend for a fully local probe. Check `campaign.usage()` for actual role totals.
- Run 2–4 cheap local replicates to surface **sampled self-disagreement** on boundary cases.
- Inspect `campaign.exercises()` and submit complementary zero-based indices through `campaign.curriculum(indices)`. The suite oracle must label valid variations and reproduce source groups. An empty pool means no eligible new inputs. Use independent families for confirmation.
- The strategist, routed teacher, transfers and teaching session share a budget. Separate fitter jobs have their own external costs. Register methods with distinct release identities. The native fitter validates a staged release without activating it. Use the existing native tuning data path to prepare its examples.

### Phase 3 — Check cheap cross-application reuse

If a shared typed skill-bundle index exists (`skillBundleIndexDir`), call `matchSkillBundles` / `campaign.transfer()` to screen contract- and tag-matched bundles on a small local slice (default 8 cases). Retain a bundle **only** on positive paired lift with zero regressions.

### Phase 4 — Run the Solve $\rightarrow$ Absorb $\rightarrow$ Compress ladder

Track every candidate on one 3-axis Pareto ledger (`quality`, `servingCostMultiplier`, `frontierCallsSpent`, `regressions`, paired 95% group-clustered bootstrap CI). Use **two-tier screening** (target failures + deterministic passing canary slice) so bad proposals fail fast without re-running the entire training suite.

1. **Diagnostic probe first (`memory-probe`):** Inject 4–8 verified contrastive lessons via scoped experience memory (`createMemoryProbeMethod`).
   - **If memory fixes the component:** check that the gain transfers to fresh situations. Do **not** stop at prompt-bloated examples — absorb them down the ladder (cleaner instructions, soft prompt, or hierarchical LoRA via `createNativeTuneMethod`) so serving cost returns to $\le 1.0\times$.
   - **If clear contrastive examples still fail:** consider **program refactoring** (`createStructuralRefactorMethod`): split an entangled function into typed stages, move exact counting/joins/bookkeeping into crisp TypeScript, tighten an output type, or add an `ensures:` postcondition.
2. **Compress winning behavior down the cost ladder:**
   - Replace multi-turn finite classifications with single-pass calibrated scored decisions (`createDecisionCompileMethod`).
   - Promote predictable high-frequency slices to guarded crisp TypeScript fast-paths under the strict 0-FP dev + confirmation gate (`createCrispPromoteMethod`), with automatic fallback to the neural function on misses or contract violations.

### Phase 5 — Confirm once and publish (or roll back)

Call `campaign.confirm()` (or `lesson.examine()`) to freeze candidates, verify zero practice regressions and full component coverage, measure on the validation split, and open the locked confirmation test split **once** with paired whole-group 95% bootstrap intervals. Publish only when confirmation passes with zero regressions; after `campaign.publish()`, pass a changed lambda key as `component` to `campaign.exportSkillBundle(...)` for a compiler-bound transfer. A receiving suite needs one matching selected contract. Narrow component selection if ambiguous. Treat free-text guidance as a fresh hypothesis. The reported gain belongs to the source campaign as a whole. Store bundles privately when instructions include examples.

## CLI entry points (project-native over `examples.json` or custom `suite.ts`)

Every project with `examples.json` works directly with zero extra suite boilerplate:

- `natlang profile .` — per-function latency, tokens, failures, silent failures (annotated `bad`/`fix`), active compiled artifacts/KB, and next recommended action.
- `natlang diagnose [DIR|SUITE] [--profile STUDENT] [--teacher TEACHER] [--replicates N] [--dry-run] [--json]` — zero-teacher local consistency probing, plus bidirectional teacher/student causal attribution when `--teacher` is given.
- `natlang kb [list|retrieve|add|curate|merge|remove|rollback|graduate] [DIR]` — manage `.natlang/kb/store.json` (auto-loaded per active call site on normal runs; `merge` unions diverged KB stores while filtering held-out exclusions; `graduate` promotes a proven lesson to `<fn>/skills/<name>/SKILL.md`).
- `natlang compile [status|decisions|crisp|clear] [DIR]` — calibrate single-pass decisions (`.natlang/compiled/decisions/`) and verify 0-FP crisp fast paths (`.natlang/compiled/crisp/`) over disjoint `dev_fit`/`dev_canary` partitions; normal `natlang run`/`call`/`test` loads all verified artifacts automatically (`--no-compiled` opts out).
- `natlang supervise [DIR|SUITE] [--supervisor PROFILE] [--campaign] [--dry-run] [--json]` — run the compact 5-verb Supervisor Workbench (with atomic rollback record on adoption) or `--campaign` for the full `adapt()` strategist.
- `natlang eval|optimize|teach [DIR|SUITE]` — run independent splits, instruction search, or interactive lessons directly on a project directory or custom suite.

Recovery for common CLI errors:
- `"no labeled scored decision traces found for this program"`: run `natlang test` on a scoring-capable model so scored `decision_readout` events are recorded in the call store, then rerun `natlang compile decisions`.
- `"need at least 2 labeled examples for ... spanning at least 2 groups"`: add labeled examples with distinct `group` values in `examples.json` before promoting a crisp fast path.
- `"crisp fast-path digest mismatch"`: the `.natlang/compiled/crisp/*.ts` file changed after verification; rerun `natlang compile crisp` to re-verify.

## Executable SDK entry points (`@natlang/node/optimize`)

- `adapt(preparedSuite, options)` — executable Natlang strategist (`adaptCampaign.nl`) over crisp primitives (`diagnose`, `probe`, `transfer`, `experiment`, `pareto`, `paretoTable`, `confirm`, `publish`, `exportSkillBundle`, `run`).
- `diagnoseCausal(preparedSuite, options)` — function-level bidirectional causal attribution and boundary unit-case extraction.
- `probeLocalWeaknesses(preparedSuite, options)` — zero-teacher-cost local invariance and self-disagreement probing.
- `createBuiltInTeachingMethods({ memoryProbe, structuralRefactor, nativeTune, decisionCompile, crispPromote })` — unified Solve-Absorb-Compress method ladder (`memoryProbe` filters `fn:<siteId>` lessons per active call site so multi-file apps never suffer cross-function prompt bloat).
- `createSupervisorWorkbench(options)` — compact 5-verb in-NatLang supervisor workbench (`checkProject`, `runDevSuite` with `dev_fit`/`dev_canary` split and content-addressed cache, `inspectTrace`, transactional `kb` overlay client, and `compile` with live 3-axis Pareto diff).
- `rebuildPreparedSuiteFromFolder(prepared, folder, buildRoot)` — hot-rebuild a `PreparedSuite` across directory-reducer edits while preserving the shared `UsageGateway` and `ParetoLedger`.
- `compileAndPersistDecisionArtifact(folder, options)` and `verifyAndPersistCrispFastPath(folder, options)` — calibrate finite decisions and verify 0-FP guarded crisp fast paths strictly over disjoint visible `devFit` and `devCanary` traces (never held-out confirmation), persisting artifacts directly into `.natlang/compiled/`.
- `packageSkillBundle`, `saveSkillBundle`, `listSkillBundles`, `matchSkillBundles`, `screenSkillTransfer` — cross-application typed skill bundles.

See [../natlang-authoring/references/adaptation.md](../natlang-authoring/references/adaptation.md) and [../natlang-authoring/references/tuning.md](../natlang-authoring/references/tuning.md) for suite authoring, identity pinning, and error recovery.

## Investigating an unfamiliar application

Start with `cognition().inventory`, the callable contracts and public diagnostic examples. Then run one real task through `experiment` with named, typed observation, judgment and effect boundaries. Use `inspect` to replay, audit, resume, replace one value or diagnose against a successful reference. A changed final effect and a changed explanation are separate observations. Compare repeated unchanged suffixes. Keep synthetic substitutions out of measured scores.

For stateful failures run `playScenario` through the application's own transitions. Give each actor only their own observations. Register a baseline and named, trusted `compileAlternatives` builds in `investigate`. Bind all relevant identities and the scorer, use a private notebook and give each `next()` its own budget. Read the recorded prediction, disproof, gate losses and local and frontier spend. Use `curriculum(name)` to inspect minimal failures alongside simpler passing controls. Cross-program summaries guide hypotheses. After the ordinary campaign confirmation use `verifyTransfer(bundle.id)` for the actual selected transfer. Report raw paired lift, group count, interval, serving costs and missing denominators. A training score never earns verified capability credit.
