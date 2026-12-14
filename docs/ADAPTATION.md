# Adaptation

Natlang has a TypeScript adaptation path for discovering instruction components, evaluating candidate instructions with a real program, running a bounded search, and binding a validated JSON artifact to a runtime. The optimizer is Ax-derived GEPA plus a reflection hill-climber. It is a focused native implementation; no Python GEPA runtime or Ax provider is loaded by inference.

The implementation follows [the adaptation implementation plan](../plans/ADAPTATION_SYSTEM_IMPLEMENTATION.md). It includes authored `.nl` and inline inventory, strict artifacts, task-scoped execution/source overlays, program guidance, fresh-worker evaluation, both strategies, persistent runs, revalidation, CLI activation and rollback, and source-patch export. Staged-package tests exercise the SDK and CLI, and the Chromium pilot consumes the same Node-generated artifact while running concurrent adapted and baseline tasks. The [three example suites](../examples/adaptation/README.md) include recorded local-model failures as well as scored results; they make no accuracy or improvement promise. The [implementation evidence](research/ADAPTATION_IMPLEMENTATION_EVIDENCE.md) maps the completed plan gates to verification and live findings.

## Portable artifact use

Import portable data contracts and validation from `@natlang/node/adaptation`:

```ts
import { bindAdaptation, loadAdaptation } from '@natlang/node/adaptation';
import { createNatlangRuntime } from '@natlang/node';

const artifact = loadAdaptation('./best.json');
const binding = bindAdaptation(artifact, programDescriptor, executorIdentity);
const runtime = createNatlangRuntime({ model, program: programDescriptor,
  executorIdentity, adaptation: binding });
const answer = await runtime.run(() => app(input));
const baselineAnswer = await runtime.run(() => app(input), { adaptation: null });
```

An artifact contains replacement values and compatibility evidence. It does not contain executable code, provider credentials, or instructions for changing the executor configuration. Binding checks its program and executor identity. A task can choose a separate validated binding or explicitly request the authored baseline with `adaptation: null`.

Configure the runtime with the inference settings and task limits used by the suite. Artifacts check these settings; they do not apply them for you. `executorIdentityForChoice()` produces a sanitized identity for a resolved model profile. Custom drivers declare an identity themselves. Reflection and judge identities are recorded separately. Profile changes, helper edits, authored guidance changes, and dependency lockfile changes require revalidation.

Use `inspectComponents(programDescriptor)` to inspect eligible components. Named `.nl` instructions and authored inline `nl` sites have stable program-qualified identities; optional `@natlangSite` labels make inline identities easier to refer to. Program guidance is selectable as a component. Captures, interpolation slots, types, and helper behavior are compatibility contracts rather than editable instruction text.

Attach a label as `/* @natlangSite urgency */ nl<string>\`...\``. One block annotation belongs to the immediately following tag; malformed or repeated labels in a file fail compilation. Keys escape delimiters, so obtain exact keys from inspection. Generated `nl`, `delegate`, Python children, and unregistered `defineNatlang` functions execute but are not independently persistent components. Generated children inherit their owning program's guidance; imported programs require explicit inclusion in `importedGuidancePrograms`.

## Evaluation and optimization

A suite is an ordinary TypeScript module. Case data may be inline or read from a JSONL path relative to the suite module. The fixture creates a fresh program instance for each case, and the scorer returns an independent quality score and optional gates:

```ts
import { defineEvaluationSuite } from '@natlang/node/evaluation';

export default defineEvaluationSuite({
  id: 'triage-v1',
  program: { root: '.', id: 'triage', entry: 'main.ts' },
  components: ['triage::classify.nl::instructions'],
  cases: './cases.jsonl',
  executorIdentity: { id: 'local-model-v1', configuration: { revision: 1 } },
  budget: { maxRollouts: 100, maxProposals: 12, maxModelCalls: 500 },
  fixture: {
    async create(testCase, context) {
      const app = await context.loadFreshProgram();
      return { async execute() { return context.runtime.run(() => app.main(testCase.input)); } };
    },
  },
  score(testCase, observation) {
    const correct = observation.result === testCase.expected;
    return { quality: correct ? 1 : 0, gates: { correct } };
  },
});
```

Prepare a suite with `prepareEvaluationSuite(suite, moduleURL)` or load one from disk with `loadEvaluationSuite(path)`. `evaluate(prepared, options)` runs selected cases using a driver. `optimize(prepared, options)` runs GEPA by default; `strategy: 'reflection'` selects the simple hill-climber. `resumeOptimization(prepared, runDirectory, options)` resumes a compatible persisted run. Separate training and validation cases are required; test cases remain locked until the candidate is selected. The optimizer writes checkpoints, evaluation records, and reports under `.natlang/adaptation/runs/` by default.

Scorers receive observations and execution outcomes. Keep expected answers in fixture/scorer code and do not pass them into the model-visible program unless that is the evaluation objective. Fixture teardown is optional. Search records usage where the driver reports it; unknown provider cost or token counts remain unknown.

Use `observe()` to project live handles into finite JSON. The default observation has `{ result, outcome }`, omitting an undefined result. A blocked call is a scored execution outcome, not an automatic infrastructure failure. `context.observations.put(key, json)` captures full service/effect payloads independently of truncated interpreter previews. `context.judge(request)` uses a separately supplied `judge` driver and the same accounting gateway; unavailable or uncertain judge decisions fail their gate. Feedback projectors must also return finite JSON and receive training results only.

Infrastructure errors expose the failed case, retry attempt and incurred ledger through `EvaluationInfrastructureError`. You may also pass an explicit `UsageGateway` into `evaluate()` to persist usage after success, cancellation or failure. A failed model request counts as a request and leaves its billed tokens/cost unknown. A driver that scores replies (`decide`, contracts.ts) answers `readout: decision` calls inside the evaluation workers; each scorer invocation is one logical metered call (`UsageGateway.score`). Actual input tokens come from `prompt_tokens`, and sampled tokens from `work.completion_tokens`, including unused output generated to obtain prompt log-probabilities. Missing counts remain unknown. `usage.scoringRequests` separately totals `work.requests` for scoring only; it is not the logical `modelCalls` count or a count of internal GPU forwards. Optional reasoning turns are separate metered requests on that same decision role. A scorer that declines (`decision-unsupported`) causes `decision-model-required`; it does not switch to a tool loop. A purely local capability decline incurs no model request, while a failed dispatched request retains its incurred or unknown usage. Build executor, reflection and judge drivers from a session with `sessionDriver(session)`, and wrap them with `wrapDriver`, so the scorer survives.

A separate decision model is passed as `decisionModel` to `evaluate()`, `optimize()`, `SourceEvaluator`, `suiteExecution()` and `improveProgram()`, and in the final options argument to `revalidateAdaptation()`. It accepts the same configured model, driver, or score-only scorer as the runtime. CLI suites may name an existing profile as `models.decision`; `--decision-model` overrides that selection, followed by `NATLANG_DECISION_MODEL` and the executor profile's `decisionModel`. The fresh worker preserves the decision role and its own context, reasoning and scoring settings. Its requests appear under `ledger.roles.decision`, including reasoning requests; the role also participates in evaluation, cache and resume identities. Keep the scorer's ID tied to its exact model revision and settings. Evaluation capture cannot substitute generated teacher answers for scored decisions; unsupported capture fails before inference.

`components` accepts exact keys, `lambda-only`, `guidance-only`, or `joint`. Local metric vectors and the final quality objective can coexist. Changed whole-program guidance cannot become the incumbent without validation coverage of the program's authored lambdas. Never-covered selections appear in the report. Optional `selection` declares quality-tie policy (`baseline`, `modelCalls`, `latency`, or `cost`) and cost/latency/request constraints; unknown cost cannot satisfy a cost constraint.

Budgets count rollouts, proposals, and logical executor/decision/reflection/judge calls, including dispatched failures and separately requested repairs. Token limits stop new work after exhaustion and report unavoidable overrun. Configure `requestBounds` to reserve token capacity before ordinary generation requests; the driver/provider must guarantee those input/output bounds. Monetary reservations additionally require `pricing` in dollars per million input/output tokens, applicable to every configured role. Output requests are bounded to the declared maximum; unknown billed usage stops further capped work. Scorer-internal fan-out and unused generated tokens are measured after dispatch, so these reservations do not establish a physical scoring token, request or monetary hard cap. A serving gateway must admit that underlying work to provide such a guarantee. Rollouts and at least one model request per test case are protected for the holdout. SDK `holdoutReservation` can reserve larger request/token/cost allowances before search.

Runs use a process lock, atomic durable files, content-addressed evidence, exact cache identities, and integrity-checked checkpoints. Resume restores the last complete decision boundary; requests outstanding at a crash retain unknown incurred usage. Cancellation or incomplete holdout writes an artifact marked `incumbent` and a report without marking promotion complete. A frozen final selection writes `selected.json` after its required locked test completes; failed test gates prevent promotion and do not choose another candidate. JSON and Markdown reports distinguish validation, locked test, coverage gaps, failures, actual usage, and original/selected instructions.

`maxPopulation` bounds search candidates (default 16), and `maxHistory` bounds checkpoint/report history (default 1000); older events remain in the durable event log. Custom model drivers receive an optional second `AbortSignal` argument and should forward it to their transport. The managed local/provider sessions and CLI forward that signal. Cancellation still records unknown incurred usage when a provider cannot report the interrupted request.

Fresh evaluation workers isolate top-level ESM globals. Callable-folder module instances are also task-local with an adaptation, explicit `isolateModules`, or a runtime revision. Compiled module code is shared through a bounded source/contract cache. Unadapted production tasks retain legacy module sharing. Allowed `edit_code` changes only a task's program view; expected revisions prevent lost updates, and trace/tool evidence records source hashes. Edits are compiled before commitment. Retained inline callables resolve revised static text while preserving their original slots and live capture cells; a changed contract requires recreating the callable. Deny code edits for fixed-instruction evaluation. Declare service signatures/scopes through `buildProject({ services })` and `suite.services`; adapted tasks reject undeclared capability additions or changed declarations. An additive application `systemPrompt` is snapshotted for adapted tasks and requires its evaluated `systemPromptHash`; use program guidance for trainable text.

## Review, revalidation, and source export

Use `loadAdaptation(path)` to read an artifact. `revalidateAdaptation(old, preparedSuite, driver, mapping?)` explicitly checks an old artifact against a newly prepared suite and emits a newly attributed artifact only after validation gates pass. Component mappings are caller supplied; identity is not guessed from names or line positions.

`exportAdaptationPatch(artifact, program, executorIdentity, projectRoot)` returns a reviewable source patch and original/updated hashes. Inspect and test that patch before adopting it. Changing source changes the program fingerprint, so the old overlay must be revalidated after source adoption.

Revalidation executes paired authored-baseline and candidate validation through one budget ledger, checks contracts, selection constraints and regression gates, and emits new provenance. Changed program guidance also requires validation coverage of every authored lambda. Explicit mappings must be one-to-one. Source export escapes static template text, preserves original interpolation expressions and frontmatter, recompiles projections, and checks contracts. Guidance export includes a separate text file and explicit build integration instructions, including when guidance is cleared to an empty string.

## CLI

```sh
natlang adapt inspect ./project --json
natlang optimize ./project/suite.ts --dry-run
natlang eval ./project/suite.ts --baseline --split validation --json
natlang optimize ./project/suite.ts --strategy gepa --out ./runs/search
natlang optimize resume ./runs/search --suite ./project/suite.ts
natlang adapt revalidate ./old.json --suite ./project/suite.ts --out ./new.json
natlang adapt export-source ./new.json --project ./project --out ./review.patch
natlang run ./project --adaptation ./new.json
natlang run ./project --no-adaptation
```

Preflight checks compilation, inventory, split/budget/profile configuration and every fixture's creation/disposal without executing paid inference. Remote provider reachability and credentials still depend on that provider when execution starts. Progress goes to stderr and command results to JSON stdout. Exit codes are 0 success (including no improvement), 2 invalid input/compatibility, 3 regression, 4 infrastructure failure, and 130 interruption. `call` and `apply` support explicit activation/rollback; unregistered ad hoc `ask` rejects adaptation flags.

## Package targets

A package target may declare `adaptation: "artifacts/best.json"`. The artifact must be included in the package archive. The target context also has optional `program`, `adaptation`, and `executorIdentity` fields for hosts that validate and supply those values. Merely declaring the path does not configure an unrelated runtime constructed by application code; the application must pass the binding into the runtime it uses.

Bundled terminal applications and the triage target use `context.runtime`, so launcher selection reaches their calls. SDK applications creating another runtime must pass the context program, binding and executor identity explicitly. Browser apps import portable binding APIs from `@natlang/browser`, load artifact JSON through their asset pipeline, and supply embedded build metadata and a matching configured driver. Browser inference contains no evaluation workers or optimizer.

## Teach a local executor

Use a compiled evaluation suite with distinct train, validation and test groups. Select a single named function through the existing component list or select several authored components together. Set the local student in `models.executor` and the controller in `models.reflection`. Supply a separate judge when the fixture uses one. Use an independent executable check for commitments, state changes or other critical outcomes.

```sh
natlang teach suite.mjs --objective "Preserve who promised what to whom" --dry-run
natlang teach suite.mjs --objective "Preserve who promised what to whom" --out lesson
```

Preflight creates and disposes fixtures without inference. A normal run writes a report and, on approval, a standard adaptation in `selected.json`. Exit 3 means no publication. Read the disposition, gate counts, coverage and paired scores. A change must preserve fully solved practice cases, beat the original under the suite's validation selection rule, and satisfy the final gates and resource limits without any drop in individual validation or test scores. Whole-program guidance requires validation coverage of every authored function. A new lesson needs a fresh directory. Publication leaves the active program unchanged.

For interactive use, pass the same prepared suite and actual model drivers.

```js
import { loadEvaluationSuite } from '@natlang/node/evaluation'
import { teach } from '@natlang/node/optimize'

const suite = await loadEvaluationSuite('suite.mjs')
const lesson = teach(suite, { student, teacher, teacherIdentity, objective })
try {
  await lesson.practice(1)
  console.log(lesson.review())
  await lesson.practice()
  const report = await lesson.examine()
  if (report.passed) await lesson.publish()
} finally {
  await lesson.close()
}
```

Each practice step spends one proposal. The controller can request a minimal contrast, retrieve an exercise, replace a failed generation turn, install examples, rewrite instruction segments, invoke a registered fitter or stop. Reserve enough suite rollouts for the baseline, each training run and replay, missing exercises on earlier candidates, validation of all eligible candidates and two final test runs. A request reservation can protect capacity until examination. Budget exhaustion ends the lesson without publication.

The optional suite field `teaching` accepts a default objective and these hooks.

* `oracle` has a stable identity, a synchronous `group(input)` reproducing every declared group and an asynchronous `expected(input)` that rejects invalid inputs. Use `await lesson.demonstrate(inputs)` before practice to add examples. Each input spends a proposal. Duplicates and protected siblings are filtered before labeling.
* `memory` supplies an identity and `retrieveInput(query, signal)` to read a prior exercise from an authorized store. The destination oracle checks the group and recreates the label. Return undefined for a miss.
* `demonstration(row)` projects the expected answer when the scorer uses a rubric. Return undefined to allow only outputs verified by executing the task. The default treats expected values as answers.

The SDK accepts host-authorized `methods` keyed by name. Each has a pinned identity and `fit` receives the objective, training cases, verified corrections, current instructions and cancellation signal. Return a driver and a fresh executor identity including a durable release digest, optionally with an asynchronous close method. The host owns fitting costs and storage. The selected artifact binds to that exact executor. No fitting service runs by default.

Practice sends training inputs, labels, feedback and generated replies to the configured teacher. Keep protected or private material out of these projections. Review is in memory. Use `--export-training` or `exportTraining: true` only with permission to retain practice data. The exam then writes a private review file and an input-only exercise bank. A later lesson can call `await lesson.reuse(path)` on the bank with its own oracle. The digest checks integrity. Establish trust in the source separately. The review file has no automatic admission to model training.

## Running a campaign

`adapt(prepared, { student, strategist, strategistIdentity, ... })` from
`@natlang/node/optimize` runs the authored campaign strategist. Model
drivers, the scoring fixture and any fitting methods come from the host.
See the [Greyvale dialogue campaign](../applications/greyvale/adapt-voice.mjs)
for a working example.

1. Supply a training oracle that recognizes source groups and a perturbation
   function that varies one relevant fact. Project generated replies onto a
   meaningful observable effect with `project(result)`. Use a local training
   scorer to keep this step free of remote calls. `campaign.probe()` measures
   these variations. `campaign.usage()` includes the initial student pass.
2. Let `campaign.run()` choose exercises or call `campaign.curriculum(indices)`
   with indices from the current `campaign.exercises()`. The session rechecks
   source eligibility, asks the independent oracle for labels and only runs
   the added cases for an unchanged candidate.
3. `campaign.diagnose()` compares student failures with the teacher. Treat
   failures shared by both as prompts for investigation. A typed boundary
   example needs matching serializable arguments and successful returns from
   both runs. The teacher can select specific calls for function-local examples.
   Local traces, corrections and exercise banks require explicit training
   export. Embedded examples become part of the published instruction text.
4. Strategy calls, interventions, transfer screens, practice and the exam
   share the suite allowance. External retrieval and training jobs need
   separate accounting. A native fit uses its configured tuning dataset,
   stages the release and evaluates with strict per-call bindings. Publishing
   a teaching artifact leaves the active native release untouched.
5. Call `confirm()` only if the strategist has yet to confirm. A single
   independent group supplies a paired difference but no uncertainty interval.
   The live table shows practice results. Use the paired validation and final
   comparisons for release decisions.
6. After `publish()`, pass a changed lambda key as the `component` field
   of `exportSkillBundle`. Only one selected destination may match the
   compiler contract. The transfer screen recompiles the template and the
   destination can deploy the resulting artifact on its original executor.
   Free-text guidance uses a driver wrapper and needs that same wrapper at
   deployment. The source campaign score measures the complete selected
   program. Confirm each transfer again at its destination.

### Generate the cases from behavior

The [design walkthrough](DESIGNING_WITH_NATLANG.md) shows how to generate related cases from
snapshots with `defineRehearsal`, replay the simpler subsets of one failure and run the executable
developer guide within the strategist's allowance. The guides are also available with `natlang guide`.

## Find the decision that changes the outcome

Use the Node optimization package for a development investigation. Keep execution on a detached snapshot. Only the application knows which parts of its state an observer may see. Record those inputs before invoking the model. Never pass a database connection, unfiltered world state, a live payment operation or an evaluator into a replay.

```js
import { experiment, summarizeTrials, compareTrials } from '@natlang/node/optimize'

const lab = experiment({
  identity: buildAndModelDigest,
  contracts: { item: { type: 'integer', minimum: -1 } },
  async execute({ words, visible }, stage) {
    const titles = visible.map(x => x.title)
    const i = await stage('item', { words, titles }, () => resolveItem(words, titles))
    if (i >= visible.length) throw Error('Choose a visible item.')
    return i < 0 ? null : visible[i].id
  },
  check: (c, actual) => ({ identified: actual === c.expected }),
})
const cases = rehearsal.training()
const samples = []
for (const c of cases) samples.push(await lab.record(c))
const evidence = summarizeTrials(cases, samples)
const debug = lab.inspect(cases[0], samples[0])
await debug.replay()
const alternative = await debug.replace(0, -1)
```

A stage takes a name, its complete JSON input and a function that computes its output. Supply contracts in the runtime's JSON Schema subset. Group parallel work into one stage. Check application-specific invariants such as ownership and index ranges at the consuming boundary. A replay verifies the case, contract, inputs, path, final output and checks. A replacement keeps the exact prefix and runs the rest again. Use `resume(i)` to sample afresh from step i. For a known successful recording of the same experiment use `diagnose(reference)` to swap matching steps in both directions. A changed input downstream makes that step ineligible for a direct swap. Rerunning stochastic work can change the outcome on its own. Repeat the unchanged suffix before attributing an effect.

Use `audit(async (input, output) => ...)` to apply an independent judge to the replayed output. The judge sees neither the expected answer nor the intermediate claims. If a form says unknown and the spoken reply invents a person, the form check can pass and the speech check can fail. Record both. The audit digest points to the original recording. A digest detects mismatches, it does not authenticate a source.

Use `playScenario(seed, script, { apply, observe, check })` for a chronological script of actions with integer watches. It clones the seed, runs each transition and checks a detached view at every step. Draw related scripts from one source family. Changes observable only to the evaluator must stay out of an actor's input. Label insufficient evidence as such.

### Search representations

1. Inspect `cognition().inventory` and `capabilitySource(name)`. Each capability is a typed Natlang function. Run `assessCapabilities()` inside the runtime for public diagnostic exercises. Record unavailable calls separately from wrong answers. The inventory covers references, roles, intent, time, perspective, commitment, exceptions, attribution and clarification. These examples are public development material.
2. Build named patches with `compileAlternatives(files, patches)`. Each patch maps relative paths to complete replacement source. An empty patch compiles the baseline. Use the resulting source digest and `load('entry.ts')`. Only execute trusted developer sources. An in-memory compiler provides no isolation for hostile JavaScript.
3. Register runners in `investigate({directory, application, goal, identity, cases, baseline, experiments, student, strategist, budget})`. Supply only training cases with group and changes from the rehearsal. Include program, exact model and tokenizer, sampling, scorer and runner configuration in identity. Each runner receives the metered driver and one case. Pass only the input to the program. Return an original recorded trial. Use a single writer per notebook. Each `next()` grants one experiment its declared allowance. The baseline runs first. The Natlang investigator chooses a remaining name, predicts an outcome and specifies a disproof. A completed study returns null. A failed invocation can consume provider resources even if no complete receipt was written.
4. `inventory()` shows completed work and the remaining alternatives. Other studies contribute aggregate counts and spend. The current frontier excludes any previously passing check that regressed, then compares cases passed, local calls and strategist calls. `curriculum(name)` returns minimal failing changes per check and simpler passing controls. Let the suite oracle verify any new exercise before calling `campaign.demonstrate`. Keep source siblings together. Store trusted receipts in a private directory. Protect raw recordings separately.
5. For a manual comparison use `compareTrials(cases, before.rows, after.rows)`. It pairs by case, counts fixes and losses, lists individual changed checks and resamples whole source groups. An interval needs at least two groups. A tiny group count warrants caution. A practice win can justify an experiment in the existing teaching ladder. It grants no promotion.
6. After one sealed confirmation, `campaign.verifyTransfer(bundle.id)` reports screening, selection and positive confirmed target lift separately. Only the selected bundle digest receives credit. Repeated reads reuse the existing report. Use a fresh target application and source families to claim cross-application transfer.

The confirmation report includes fit wall time, per-case serving calls, physical scoring requests where available, latency, role usage, raw lift and its paired interval. Supply `additionalSpend` with humanMinutes, trainingSeconds and externalCost when known. External cost covers expenses outside the metered model requests. Supply zero only for a known zero. Credited lift requires approval. Lift per thousand reflection tokens excludes judge tokens. Total cost needs provider prices and external cost. Incomplete denominators stay null. Report costs for failed attempts and prior studies alongside the final campaign.
