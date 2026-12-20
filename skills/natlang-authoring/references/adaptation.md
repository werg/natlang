# Adaptation and evaluation

Use the installed `@natlang/node` declarations and CLI help to confirm the APIs below.
Adaptation discovers authored components, evaluates actual natlang execution, and
searches immutable instruction overlays with Ax-derived GEPA or a reflection
hill-climber. Search runs in Node; compatible artifacts can be consumed in Node or
a browser. In a checkout, `docs/ADAPTATION.md` has additional API and deployment detail,
and `examples/adaptation/` contains complete suites and recorded live evidence.

Use adaptation when the callable contracts and decomposition are sound and the task is
to improve instructions or program guidance against explicit scenarios. Fix missing
capabilities, types, capture names or helper structure in source first: adaptation
changes static instruction text, not those contracts. Ordinary authoring needs no
optimization run.

## Choose the editable boundary

Named `.nl` instructions and authored inline `nl` static template segments are
eligible. Program guidance is a separate selectable system layer. Types, frontmatter,
interpolation expressions, capture accessors and mutability, helpers, and capabilities
remain fixed. Improve those structures through normal source edits when needed.
Preserve exact capture names in replacement instructions. Inline interpolation is
evaluated at its original creation point; live captures remain live at invocation.

Inspect component keys with `natlang adapt inspect ./project --json` or
`inspectComponents(programDescriptor)` from `@natlang/node/adaptation`; do not guess
keys from filenames. Label an authored inline site immediately before its tag:

```ts
const decide = /* @natlangSite urgency */ nl<string>`Classify message ${message}.`;
```

Labels must be valid and unique within the file. Runtime-generated children,
`delegate`, and unregistered ad hoc callables are not independently persistent
components. Generated children inherit owning-program guidance; imported programs
need explicit guidance inclusion. Stored native guidance can be scoped: a list of
`natlang.memetic-program-guidance/1` bindings of one program, at most one without
`function` (program-wide) and at most one per `function` (the `.nl` file stem).
Each call imports exactly one: its own function's binding, else the program-wide
one, else none. Inline children import the program-wide binding. A function
binding's text must already contain the program-wide part, since it replaces it. Component selection accepts exact keys,
`lambda-only`, `guidance-only`, or `joint`.

## Preserve the decision model

Finite decision readouts and refinement judgments require a real scorer. For a generic executor, configure a separate existing model profile with `decisionModel`, `NATLANG_DECISION_MODEL`, or the evaluation CLI's `--decision-model`. A suite can set `models.decision`. The SDK passes `decisionModel` explicitly to evaluation and optimization APIs; fresh workers preserve its own settings, requests are charged to the `decision` role, and its identity participates in cache and resume checks. A missing or unsupported scorer is an error, never a generated answer with synthetic confidence. Capture workflows that cannot preserve scored evidence fail before inference.

An SDK decision role used in evaluation or optimization must declare a stable `id` or full
`identity: { id, configuration }`. `decision-model-identity-required` means that declaration is missing: add it before
retrying, and keep it bound to the frozen checkpoint and backend configuration. Change the ID, revision or configuration
when the underlying scorer changes. Function names and anonymous callbacks cannot identify cached evidence or a resumed
run. Direct runtime calls can still use an anonymous scorer.

## Define independent evidence

Use typed cases grouped by source family into training, validation and locked test
splits. Related variants stay in one split. Keep expected answers and oracle state
outside callable folders and model inputs. Define gates for required behavior and a
quality objective for selection; local helper metrics can coexist with final quality.

```ts
import { defineEvaluationSuite } from '@natlang/node/evaluation';

export default defineEvaluationSuite({
  id: 'triage-v1',
  program: { root: '.', id: 'triage', entry: 'main.ts' },
  components: 'lambda-only',
  cases: './cases.jsonl',
  executorIdentity: { id: 'my-executor', configuration: { revision: 1 } },
  budget: { maxRollouts: 100, maxProposals: 12, maxModelCalls: 500 },
  fixture: {
    async create(testCase, context) {
      const app = await context.loadFreshProgram();
      return {
        async execute() {
          return context.runtime.run(() => app.main(testCase.input));
        },
      };
    },
  },
  score(testCase, observation) {
    const correct = observation.result === testCase.expected;
    return { quality: correct ? 1 : 0, gates: { correct } };
  },
});
```

Each case has a fresh worker and fixture. Use `context.runtime` so candidate selection
reaches actual calls, and create private folders, services and mutable state per case.
Use fixture teardown for resources. Supply `observe()` for state/effect assertions and
project handles into finite JSON; default observations contain `result` and `outcome`,
omitting an undefined result. `context.observations.put(key, json)` retains full effect
payloads; `context.judge()` uses a separately configured, accounted judge. Treat
uncertain judgments as failed gates.

A blocked result can be an expected semantic outcome. Provider outages, worker
failures and malformed scoring are infrastructure errors; do not score them as
incorrect answers. `EvaluationInfrastructureError` exposes the case, attempt and
incurred ledger. An explicit `UsageGateway` passed to `evaluate()` retains usage on
success, failure or cancellation. A `readout: decision` function is scored by the executor
driver's `decide` or the explicitly configured decision model inside the evaluation and counted as a model request.
Preserve the scorer with `wrapDriver`, or pass the separate decision role and its identity. Missing or unsupported
scoring raises `decision-model-required`; it never switches the case to generated choices.

If helper behavior is part of the objective, exercise and observe those helpers;
correct final answers alone do not prove local behavior. Changed guidance requires
validation coverage of all authored lambdas before becoming the incumbent. Deny
runtime code edits for fixed-instruction evaluation, or declare the intended deployment
edit policy explicitly and keep it consistent. Record executor/reflection identities,
sampling, seeds, runtime limits and service declarations.

## Search and review

```sh
natlang optimize ./project/suite.ts --dry-run
natlang eval ./project/suite.ts --baseline --split validation --json
natlang optimize ./project/suite.ts --strategy reflection --out ./runs/reflection
natlang optimize ./project/suite.ts --strategy gepa --out ./runs/gepa
natlang optimize resume ./runs/gepa --suite ./project/suite.ts
```

Preflight compiles, inspects configuration and creates/disposes fixtures without
paid inference. SDK entry points are `loadEvaluationSuite`, `prepareEvaluationSuite`
and `evaluate` from `@natlang/node/evaluation`, and `optimize` and
`resumeOptimization` from `@natlang/node/optimize`.

Choose allowances appropriate to the task and authorized model usage. Compare
strategies under matched allowances and report actual spend separately. Request
budgets count executor, reflection and judge calls, including repairs and failures.
Unknown billed tokens or pricing remain unknown. Token/elapsed limits can overrun
on work already running; hard cost caps require guaranteed request bounds and pricing
for every role. Forward the driver's optional `AbortSignal` to its transport.

Inspect JSON/Markdown reports for quality, gates, coverage gaps, local metrics,
instruction changes, usage, failures and holdout status. Resume requires compatible
fingerprints and restores the last committed decision boundary. Preserve ledgers from
interrupted requests. A retained baseline is valid; do not promise improvement —
`natlang improve` / `improveDirectory` requires measurable gain by default
(`requireImprovement: true`; pass `requireImprovement: false` to opt out), and
`natlang kb graduate` removes the graduated lesson from the KB by default (`--keep-in-kb`
or `removeFromKb: false` opts out).
Repeat fresh baseline/finalist evaluations to report sample counts and uncertainty.
Validation may select a candidate; the locked test cannot trigger reselection.
`selected.json` is written after the required holdout completes and passes gates;
an interrupted `incumbent` artifact is not a completed promotion.

## Adopt or roll back explicitly

```ts
import { loadAdaptation, bindAdaptation } from '@natlang/node/adaptation';
import { createNatlangRuntime } from '@natlang/node';

const artifact = loadAdaptation('./runs/gepa/selected.json');
const adaptation = bindAdaptation(artifact, programDescriptor, executorIdentity);
const runtime = createNatlangRuntime({ model, program: programDescriptor,
  executorIdentity, adaptation });
const selected = await runtime.run(() => app(input));
const baseline = await runtime.run(() => app(input), { adaptation: null });
```

Supply the compiled descriptor and matching model/settings/limits; artifacts check
compatibility and do not configure a model for you. Custom drivers declare an identity;
managed profiles can use `executorIdentityForChoice()` from `@natlang/node/model`.
Concurrent tasks may choose separate bindings. Effective source inspection and traces
follow the same task selection.

CLI activation uses `natlang run ./project --adaptation ./selected.json`; rollback
uses `--no-adaptation`. `call` and `apply` support these flags too. For a browser,
import portable binding APIs from `@natlang/browser`, load artifact JSON through the
asset pipeline, and supply matching embedded build metadata and driver identity.
Use the existing application's runtime; creating an unrelated runtime loses selection.

After source, helper, contract, model or relevant configuration changes, let strict
binding reject stale artifacts. Use `natlang adapt revalidate ./old.json --suite
./project/suite.ts --out ./new.json` for explicit paired baseline/candidate validation
and new provenance. Component mappings must be explicit and one-to-one.
`natlang adapt export-source ./new.json --project ./project --out ./review.patch`
produces a reviewable, compiled patch without overwriting source. Review and test it
before adoption, then revalidate: adopting source changes its fingerprint. Guidance
export includes separate text and explicit build integration instructions.

## Teaching sessions

Use `natlang teach SUITE --objective TEXT --dry-run` to check a local student's suite before practice. Set the teacher through `models.reflection`. Supply distinct training, validation and test inputs grouped by source. If expected values are rubrics, project an answer with `teaching.demonstration` or return undefined to require a verified execution. Keep training feedback safe for the teacher to see.

Run again without the dry run in a fresh output directory. If no edit qualifies, inspect the report for lost practice cases, uncovered functions, missing gains, resource limits or failed final gates. Improve the training exercises with an independent oracle. Use fresh confirmation groups after examining results. See docs/ADAPTATION.md for optional memory, fitting and export.

## Adaptation campaigns, causal attribution and unified methods

For full local-model adaptation campaigns, install and follow the companion [`natlang-adaptation`](../../natlang-adaptation/SKILL.md) skill. All CLI commands (`natlang eval`, `natlang optimize`, `natlang teach`, `natlang diagnose`, `natlang supervise`) accept either a custom `suite.ts` module or an ordinary project directory using `examples.json`, and `natlang kb` / `natlang compile` manage project-local KB lessons, calibrated decisions, and 0-FP crisp fast paths that ordinary `natlang run`/`call`/`test` auto-load (`--no-compiled` opts out). `@natlang/node/optimize` exports the composable campaign stack:

- `diagnoseCausal(prepared, options)` runs bidirectional function-level attribution (teacher-down ablation + student-up rescue + automatic pair fallback for joint failures) and extracts typed per-function boundary unit cases. Error `"Causal diagnosis requires training cases."`: pass only `train` split case IDs; validation and test cases cannot receive teacher interventions.
- `probeLocalWeaknesses(prepared, options)` runs zero-teacher-cost local invariance perturbations and multi-sample self-consistency checks. Error `"Local weakness probing requires at least one training case."`: include at least one `train` case.
- `createBuiltInTeachingMethods({ memoryProbe, structuralRefactor, nativeTune, decisionCompile, crispPromote })` bridges scoped experience memory (with per-site `fn:<siteId>` Stage-A filtering), structural refactors, native tuning (`natlang tune`), calibrated single-pass decision compilation, and 0-FP guarded crisp promotion directly into `teach()` and `adapt()`.
- `createSupervisorWorkbench`, `rebuildPreparedSuiteFromFolder`, `compileAndPersistDecisionArtifact`, and `verifyAndPersistCrispFastPath` connect codebase-authoring directory reducers directly to `dev_fit`/`dev_canary` execution caching, transactional KB overlays, and persistent compiled artifacts. Recovery: if `verifyAndPersistCrispFastPath` rejects overlapping `devFit`/`devCanary` case IDs, partition visible dev cases by source group with `splitDevFitAndCanary` before promoting.
  - Error `"Decision compilation requires a student driver that supports scored decisions (.decide)."`: supply a scoring-capable student driver or decision backend before compiling a finite decision.
  - Error `"Crisp fast-path rejected by 0-FP verifier: ..."`: tighten the crisp fast-path guard so false positives and errors are zero on both dev and confirmation partitions and coverage meets `minCoverage`.
- `adapt(prepared, options)` wraps `teach()`, causal attribution, local probing, cross-application typed skill bundles (`packageSkillBundle`, `matchSkillBundles`, `screenSkillTransfer`), two-tier screening, and a live 3-axis Pareto frontier ledger (`quality`, `servingCostMultiplier`, `frontierCallsSpent`, paired 95% group-clustered bootstrap CI) behind the Natlang strategist `adaptCampaign.nl`. Error `"Adaptation method <name> is not registered."`: register the requested method in `options.methods` or via `createBuiltInTeachingMethods`.

### Generate related cases

Use `defineRehearsal({identity,families,observe,expected,target,project})` from `@natlang/node/optimize`.
A family has a unique group, split, cloneable snapshot and optional axes of named edits, for example
`axes: {time: {returned: s => { s.returned = true }}}`. Apply edits synchronously to their private fork.
If a base is illegal, supply a lawful snapshot. If two observations collide, merge equivalent cases
or allow uncertainty when the observer cannot tell. Pass the returned cases and oracle into the suite,
and perturb and project into adapt. Inspect preview() for training IDs. replay(id, execute, observe)
calls the async entry on each simpler view and compares its projection to target(expected). For an
unregistered observation, regenerate it from the family. For a missing review, run campaign.probe()
before campaign.advise(lab) and start a fresh campaign after confirmation.

For a developer review that needs specific evidence, call
`campaign.probe({describeFailure: (c, value) => ({expected:c.expected, observed:value})})`
only with shareable training data. Return undefined to omit a case. Return finite JSON to keep a
selected excerpt in the report and send it to the strategist on `campaign.advise(lab)`. Omit the
callback for a review based on coverage and failed checks alone.

### Investigate a wrong result

Use `cognition().inventory` and `capabilitySource(name)` from `@natlang/node/optimize` for typed, reusable judgments. Choose a registered name. Run public diagnostics with `runtime.run(() => assessCapabilities())`. Measure task effects independently.

Import `selectReference`, `bindRoles`, `bindQuotation` and `evidenceAt` from the runtime. Pass only visible candidates, a safe projection and an async boolean predicate. Handle selected, missing and ambiguous separately. Bind role indices to the same snapshot, using null when unknown. An invalid index means the caller must supply a visible reference or abstain. A quotation returns normalized whole tokens and their start position or null. Use local event times and a finite cutoff. Supply newest-first order for ties. Count unique original sources, even when several messengers repeat a report. A role index or a matching quote alone never establishes authority.

For behavior over time, `playScenario` requires a nonempty chronological script. Validate every actor view and effect. Use `experiment` for finite staged interventions. Put concurrent calls inside one stage, name all outputs and check their contracts. If replay diverges, record the missing effect or recapture the case under the current identity. Use original observed rows for comparison. Check words separately with an independent audit.
