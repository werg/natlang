# Improving the NatLang harness beyond decision scoring

Date: 2026-12-06. Source audit: `6db41ae0397fb9772b59558efcc2f79e64928c29`.

## Direction

NatLang's strongest opportunity is a small model executing a reusable, verified semantic program: typed natural-language functions for interpretation; ordinary code for exact transformations and control flow; retrievable data for context; and explicit evidence for completion and recovery.

The configured decision model remains required for finite semantic decisions. This review concerns the surrounding execution system. Better scoring cannot recover inaccessible tool data, propagate a discarded verifier failure, prevent an external operation being repeated after a crash, or remove the cost of rediscovering the same workflow on every invocation.

The immediate priorities are:

1. Enforce existing verification results at success and commit boundaries, and retain access to large unnamed results. Both defects were reproduced during this work and the focused repairs are described below.
2. Qualify smaller, capability-specific executor interfaces and complete data access on real tool tasks.
3. Package an authored, validated workflow for repeated execution, using the existing compiler, specializer and improvement machinery.
4. Extend existing journals and effect receipts into optional application workflow recovery.
5. Measure these mechanisms through official state-based automation grading and a separately declared repeat-workflow evaluation.

This is an engineering analysis and implementation plan. Proposed quality benefits remain hypotheses. The closed contract-review experiments remain unchanged and do not establish an end-to-end harness lift.

## What the evidence establishes

The [development comparison](../docs/CONTRACTNLI_V2_RESULTS.md) ran 144 cells across three model configurations and six harness arms. It yielded one exact-task success, from the trained Inkling CodeAgent arm. The [registered confirmation](../docs/CONTRACTNLI_CONFIRMATION_RESULTS.md) completed 416 cells over 104 source groups. The primary trained-author NatLang and flat arms each achieved 2/104 exact successes. The separate complete-input smoke repaired an input-access failure; it did not demonstrate a new quality lift.

Those measurements mainly exercise six semantic readouts and a fixed exact policy. The author experiment changes reusable instructions inside that graph. It does not evaluate arbitrary authored workflows, dependable subagent composition, durable effects, or the value of reusing compiled control flow. They are useful negative results for that projection, but insufficient evidence about these broader mechanisms.

The external harness failures also need careful attribution. In the old comparison, CodeAgent received long solver input inline rather than through its context-variable facility. RLM sometimes received model-native XML-style actions while expecting executable Python. These observations motivate better interface controls. They do not prove that the frameworks generally fail or that NatLang has the same defects. The context-seeded CodeAgent and DSPy RLM adapters have framework fixtures; this audit does not add a model-quality result for them.

Since the prior interactive review, the project qualified CPU decision-model operation and an [official AppWorld state grader](../docs/benchmarks/appworld-dev-20261206/README.md), followed by an [isolated actor/world relay](../docs/benchmarks/appworld-relay-dev-20261206/README.md). The AppWorld controls contain no model or author calls. The actual solver comparison remains to be run.

## Existing mechanisms to extend

The repository already has substantial agent infrastructure. Adding a second implementation of each concept would make it harder to maintain and compare.

| Existing mechanism | Source | Implication for the next work |
| --- | --- | --- |
| Typed JS/TS functions, captures, services, folder transactions and child calls | [runtime kernel](../ts-host/src/runtime/kernel.ts), [native runtime](../ts-host/src/native/runtime.ts) | Preserve the compositional programming model. |
| Persistent typed eval state, searchable transcript, paging and context compaction | [agent](../ts-host/src/native/agent.ts), [pages](../ts-host/src/native/pages.ts) | Improve complete retrieval and progress retention through these mechanisms. |
| Semantic collection operations and bounded check-and-fix | [convergence](../ts-host/src/std/converge.ts), [collections](../ts-host/src/std/collections.ts) | Use existing map/reduce/repair rather than adding a planner around them. |
| Verified source proposals and branch selection | [workspace combinators](../ts-host/src/std/workspace.ts) | Make acceptance results mandatory at application boundaries. |
| Rule synthesis, checking and compilation | [policy](../ts-host/src/std/policy.ts) | Expose a convenient author-once deployment lifecycle. |
| Trace specialization, shadowing, promotion and deoptimization | [specializer](../ts-host/src/calls/specializer.ts), [evidence](../ts-host/src/calls/evidence.ts), [promotion](../ts-host/src/runtime/promotion.ts) | Add task-outcome evidence to existing promotion. |
| Instruction and structural program improvement | [program improvement](../ts-host/src/improvement/program.ts), [adaptation guide](../docs/ADAPTATION.md) | Optimize context, helpers and decomposition as well as wording. |
| Delayed verified feedback | [JIT outcome handling](../ts-host/src/runtime/jit.ts) | Connect delayed outcomes to ordinary specialization evidence. |
| Effect records, offline replay and in-process deduplication | [effects](../ts-host/src/native/effects.ts), [replay](../ts-host/src/calls/replay.ts) | Extend these into optional durable application recovery. |
| Pending/done operation journal with reconciliation and revision checks | [operation journal](../ts-host/src/improvement/operations.ts) | Reuse this pattern instead of inventing another persistence mechanism. |

## 1. Make verification control the result of the workflow

### Confirmed defect

`semanticRepair` intentionally returns its best failed draft when it cannot produce a passing value. Its result includes `ok`, `value`, `problems`, attempts and history. That is useful for diagnostic and review workflows. Some consumers, however, use `.value` while ignoring `ok`.

The audit inventoried all 11 actual source call sites, including the playground template:

| Consumer | Audited handling | Required treatment |
| --- | --- | --- |
| `compileRule` | Rejects an unverified rule | Retain. |
| `proposeAndVerify` | Accepts a folder proposal only after verification | Retain. |
| Program inventor | Returns a build failure before later execution | Retain. |
| Semantic merge | Keeps failed repairs unresolved | Retain. |
| Migration leaf and driver repair, two sites | Retains a diagnostic candidate and problems; whole candidate is independently checked | Retain the diagnostic contract. |
| Release note drafting | Returns notes together with remaining problems | Retain; fix its downstream acceptance. |
| Semantic ETL mapper repair | Installs a mapper even after failed sample verification | Reject or explicitly expose failure before bulk execution. |
| Semantic ETL row repair | Returns a failed row as a clean row | Preserve failed row identity and reject acceptance. |
| Triage summary | Can return a summary that still fails its length check | Reject exhausted repair or expose an explicit incomplete result. |
| Playground release-review example | Can return a failed repaired summary normally | Teach and enforce the same acceptance rule. |

The ETL CLI also prints the conservation report and returns zero even if conservation failed. Returning a diagnostic report is useful; advertising successful command completion for a failed operation is not. The release example has an analogous orchestration gap: it ignores remaining note problems, unresolved merge results, rejected publication proposals and absence of an accepted announcement branch before saving the folder.

These are application acceptance defects. The ETL example does not itself commit an external write, so this finding must not be described as demonstrated external data corruption. The release example does have a folder-save boundary. Its later publication checker is narrower than the note checker, so it cannot substitute for preserving every upstream result.

### Implementation

Keep `Repair<T>`'s diagnostic behavior. Check its success before treating a draft as accepted, and retain stage, row or artifact identity, remaining problems and attempts on failure. Propagate nonzero CLI status where an operation fails. Save release output only after all required stages have accepted their result.

The standard authoring pattern should make this visible:

```ts
const repaired = await semanticRepair(draft, { check, fix, attempts: 2 });
if (!repaired.ok) {
  throw new Error(repaired.problems.join("; "));
}
return repaired.value;
```

The example is intentionally about an exact acceptance boundary. The checker may validate schema, totals, identifiers, preservation of existing content or observed state. A type-correct object is not automatically a correct completed task.

### Verification

Use deterministic fixtures: an unchanged bad mapper, an irreparable row, an incorrect expected total, an overlong repeated summary, missing release-note coverage, unresolved release choices and rejected folder proposals. Assert failure status and absence of publication, while keeping positive repair cases. There is no need to spend model inference to establish these control-flow properties.

## 2. Make complete data access a runtime guarantee

### Reproduced accessibility defect

The runtime already keeps named values separate from the model's conversation. It also pages many long outputs. A deterministic fixture reproduced a broken retrieval promise for a large result from an unbound final eval expression.

At the audited revision, `showValue` skips full serialization/page registration for values beyond its bounded portable-size allowance or containing live values. `record` also omits `transcript.entry(n).value` for those values. The displayed holder can still point to `transcript.entry(n).output`, whose text may contain only the preview. Successful eval persists declared bindings; a bare result is not obviously installed into a stable model-visible binding.

```ts
const rows = await service.fetchRows();
rows;
```

has a named value to inspect. The suspected case is:

```ts
await service.fetchRows();
```

with a result beyond 100,000 characters or the estimator's node limit. On the audited baseline, both an oversized string and an array beyond 4,096 nodes had no retained `transcript.entry(0).value` and no named eval binding in the next action. The modest-result and explicitly named large-result controls passed. Each fixture issued only one service call before retrieval; no model inference was involved. Host call captures may retain the response for an operator, but the fixture demonstrates that the advertised transcript-value route fails for these model actions.

### Required invariant

Every successful result needs an honest, stable retrieval route. A shortened display should identify the complete value or explain an explicit access failure. Recovering a late field should not require repeating a service request.

Prefer extending the existing transcript/result mechanism. Portable values can have bounded typed references with shape metadata, field and slice access, text ranges and child-call passing. Larger values may need spillable storage. Live values need their existing capability-aware handles and explicit lifetimes. Avoid unbounded eager serialization or cloning merely to make a preview complete.

A summary may help the model navigate; exact source data remains retrievable. Apply the same principle to tool results, inputs and recorded history.

The focused implementation uses an ordinary typed working local for an otherwise unnamed large plain result. Its preview announces the actual collision-safe name; an existing direct binding is reused. This preserves current transcript snapshot and page bounds. Working values have ordinary invocation lifetimes and mutation semantics, while small transcript values remain historical snapshots. Unsupported structures requiring automatic retention must fail explicitly before unsafe recursive preview or local inference; completed service effects remain reported. Existing native/live-handle paths and successful small shared-reference values keep their existing behavior.

This repair covers successful non-returning final expressions. A rejected explicit return or `finish` whose large value fails result validation remains a follow-on recovery boundary; this checkpoint does not claim that every possible failed-completion value is retained.

### Verification and quality experiment

A fixture should return a large object from an unbound expression, then retrieve a late field in a later eval without another service invocation. Include both character- and node-limit cases and a named-binding control. Test the actual advertised retrieval expression.

After correctness is established, compare equivalent inline and handle-based input access on retrieval-and-transform tasks. Give external harnesses their proper seeded-variable interfaces. Measure outcome accuracy, repeated reads, context overflow, copied input tokens and recovery work. On short tasks, handle indirection may add unnecessary calls; that tradeoff belongs in the measurement.

## 3. Reduce the small model's execution-interface burden

### Confirmed source findings

The [generic loop](../ts-host/src/native/agent.ts) receives a large all-purpose [TOOLS_PROMPT](../ts-host/src/native/prompt.ts), including optional native-state conventions, several child-call forms, controlled iteration, staging and completion, and extensive behavioral advice. The scope and offered services are already filtered, but the basic instructions remain broad. This consumes persistent prompt space and asks the executor to understand features a simple task may never need.

The generic [ModelTurnRequest contract](../ts-host/src/protocol/model.ts) supports `tool_choice` values `auto` and `required`; it does not express a required named tool. Stronger forced action templates are currently associated with native-state capabilities. This is a general executor-capability opportunity. It should not depend on the presence of the optional trained native-state model.

These are observed source properties. The accuracy benefit of shortening instructions or constraining actions has not been measured here.

### Proposed interface design

Use a small number of stable capability profiles:

- Core typed computation and completion.
- Core plus child calls and semantic collection operations.
- Folder and file work.
- Optional native-state operations when supported and needed.

Keep essential instructions explicit: actual argument names, how to inspect data, how to call a service, and how to finish with a typed result. Put less common details into the existing on-demand helper documentation. Stable profiles preserve useful prefix caching; this does not require rebuilding prompts on every turn.

Model adapters should declare and qualify native tool-call support, named-tool selection, strict argument schemas, typed final-output constraints and template identity. Retain generated JS/TS for models that use it well. Also support narrow native typed actions for executors that are stronger at function calls than code synthesis. Both should enter the same typed runtime and verification path.

The current [LFM3 card](https://huggingface.co/LiquidAI/LFM3-1.7B) describes native XML tool calls and recommends tool use/structured outputs while cautioning against complex agentic coding. This fits the observed protocol-mismatch hypothesis from the old external RLM traces. It is not proof that a native-action adapter will win, and the actual pinned checkpoint, server parser and chat template must be qualified together.

[RLM v3](https://arxiv.org/html/2512.24601v3) reports difficulty with coding-weak models, insufficient thinking-output allocations and transfer of the same prompt across models. Its findings support testing executor interfaces rather than assuming that a frontier-model harness transfers unchanged to a small model.

### Evaluation

First qualify argument binding, result handles, a simple branch, a recoverable tool error and terminal submission without difficult semantic interpretation. Then compare current and minimal profiles, and code versus supported native actions, with identical data access and resource ceilings.

Report first executable action, malformed or wrong tool calls, invalid completion, repair turns, task success, total prompt/generated tokens and latency. Schema validity alone is not task correctness. A smaller prompt that requires many documentation calls or omits essential behavior may be worse overall.

## 4. Turn repeated work into a reusable deployment artifact

### Existing example and missing integration

Semantic ETL already demonstrates the intended architecture: infer a mapping from samples, verify and repair it, compile an exact transform, run ordinary rows through that code, and send anomalies to semantic functions. The `mappingSpec` option allows reuse, but the option is a bare specification; caller-managed reuse does not itself carry the source family, schema/version, verifier identity, author provenance, validation evidence or drift guard. Supplying it bypasses mapper sample-checking.

The framework also has `compileRule`, structural improvement, guarded specializations and immutable artifact identities. The next step is a convenient lifecycle connecting them.

### Proposed deployment path

1. Author a typed program from support examples, public task requirements and allowed tools.
2. Use exact code for stable sequencing, parsing, joins, arithmetic, pagination and deterministic policy.
3. Keep interpretation in narrow typed natural-language functions.
4. Verify the whole program and freeze its code, contracts, helper identities and model requirements.
5. Reuse it on fresh inputs, with declared applicability guards.
6. Route changed schemas, units or other failed guards to explicit reauthoring or failure.

The stronger model can do the expensive organization once. The smaller executor then handles bounded semantic work within that program. This is a better fit for repeated workflows than asking the smaller executor to rediscover the procedure and regenerate its code on every invocation.

The artifact should contain the real executable program and its acceptance evidence. “Verified” here means that it satisfies its recorded checks and validation evidence; it does not imply correctness on every future input. An author-written prompt inside a fixed graph is a useful control, but it does not test the value of synthesizing a better graph.

For application integration, the desired experience remains an ordinary callable in JS/TS, with explicit services supplied by the host. A deployment helper should package existing mechanisms; it should not introduce an incompatible workflow language or require a separate orchestrator for a small embedded function.

### Specialization and correctness

Current [study()](../ts-host/src/calls/specializer.ts) selects completed model calls. Its [automatic train/held partition](../ts-host/src/calls/mining.ts) hashes call identity, and its [behavior comparison](../ts-host/src/calls/judge.ts) checks returned values, effects, captures and file changes. Exact equality can pass without an independent task oracle.

That is useful evidence of behavioral equivalence. It is not proof that either behavior accomplished the task. Repeated related calls can also cross an identity-based split even when a family-based split is needed for generalization claims.

Extend the existing promotion evidence to distinguish execution completion, equivalence, task-verifier success and missing evidence. Connect delayed verified feedback already supported by JIT to ordinary specialization. Allow source-group or temporal splits when promoting a reusable implementation. Keep shadowing, auditing and deoptimization in the existing lifecycle.

### Experiment

Compare a per-instance reactive agent, an author-optimized prompt, a frozen authored NatLang program, and a frozen authored external program with equivalent tools and authoring allowance. A hand-written program can serve as a diagnostic ceiling, explicitly priced and labeled.

Measure exact task outcome, invalid acceptance, model work per item, authoring cost, latency, guard coverage and drift recovery. Show total cost after 1, 10, 100 and 1,000 invocations, including failed authoring candidates. Test familiar formats, new source families and later schema/unit versions.

For authoring cost A, per-run baseline cost B and deployed workflow cost W, break-even reuse is A/(B-W) when B exceeds W and the baseline has no authoring cost. For two authored systems, compare total costs `A_N + n * W_N` and `A_B + n * W_B`; when `W_B > W_N`, the difference crosses at `(A_N - A_B) / (W_B - W_N)`. These are accounting relationships, not observed NatLang savings. Include verification, cache misses and repairs in per-run cost, and compare cost at a declared success requirement or report cost and success jointly. A cheap failing workflow is not an economic improvement.

The July 2026 [Better Harnesses, Smaller Models](https://arxiv.org/html/2607.08938v1) study directly motivates this approach: adapting context, tools and orchestration improved 16/21 tested model-task pairs, particularly for regular workflows. Its models were larger than the sub-2B LFM executor, and the authors separately counted offline optimization cost. Its numerical gains should not be transferred to NatLang.

## 5. Preserve verified progress through long tasks and interruptions

### Context compaction

NatLang preserves eval state and transcript across compaction. The semantic handover is currently a bounded narrative note, with a fallback directing the model to search the transcript. A useful extension is a typed view of facts the runtime already knows: completed and pending steps, selected artifact/value references, verified outputs, completed effects and outstanding obligations.

Copy exact identities and completion state from runtime records. Let the model select relevant evidence and supply optional commentary. This reduces the amount of bookkeeping it must reconstruct after compaction without keeping the whole transcript in the prompt.

Evaluate tasks that cross the compaction boundary and later depend on early observations. Measure lost evidence, repeated actions, recovery turns and final world state. The retained view should remain small and should not silently discard the route back to full evidence.

### Durable effects

Effect tracing and offline replay already exist. [ONCE_EFFECTS](../ts-host/src/native/effects.ts) is an in-memory cache associated with a live service object. A failed promise can be retried. The [runbook example](../applications/runbook-engine/engine.ts) similarly keeps a local map keyed by step ID; wrapping a raw service afresh on each invocation does not preserve prior results, while reusing one wrapper across different workflows with the same step ID can collide.

This is insufficient for a production promise that repeated invocations never duplicate effects. The [runbook documentation](../applications/runbook-engine/README.md) now explains the wrapper lifetime, step-ID scope, failed-call behavior and restart limitation. Durable recovery needs workflow/run/step identity, exact operation arguments and a record that survives restart.

The existing operation journal supplies a good pattern: record pending work, reconcile uncertain operations, persist completed results, and compare revisions on commit. Extend that mechanism into an optional application-level runner, starting with one real adapter and one reusable workflow.

Distinguish these outcomes:

| State | Safe next action |
| --- | --- |
| No operation dispatched | Execute under the recorded operation identity. |
| Completed and receipt retained | Reuse the verified result. |
| Dispatch may have succeeded but acknowledgement is missing | Query external state or reuse an external idempotency key before retrying. |
| External state cannot be reconciled | Expose an unknown outcome and stop dependent effects. |

A local journal cannot manufacture universal exactly-once behavior for an arbitrary remote service. The [LangGraph TypeScript fault-tolerance documentation](https://docs.langchain.com/oss/javascript/langgraph/fault-tolerance) makes the same practical distinction between replay, retries and external idempotency.

Test this without model inference by injecting failures before dispatch, after external commit but before acknowledgement, before local receipt persistence and after process restart. Grade final state, duplicate writes, skipped writes, unknown outcomes and recovery work.

## 6. Give subagents bounded evidence and explicit acceptance

Typed inputs/results, scoped services, isolated histories, child cancellation and semantic collection operations already exist. The remaining opportunity is to make the meaning of a delegated step explicit and reusable.

A child contract should carry the specific question, exact input slice or handle, entity/time scope, shared criterion, allowed services and the required result/evidence form. The parent should verify source references, exact-copy requirements, preserved fields, counts and required effects where those are checkable.

Use existing semantic mapping for independent collections. Use fixed authored decomposition for a repeated procedure whose steps are known. Allow recursive agent-chosen decomposition where it helps with genuinely variable structure. A separate context window does not itself prove execution isolation, and more children do not necessarily improve accuracy.

The comparison should include one agent, a fixed typed decomposition and agent-chosen decomposition under the same aggregate budget. Count coordinator work, duplicate retrieval, rejected children and all recursive calls. If the coordinator uses a stronger model, present that as a separately costed arm.

This also gives structural improvement a meaningful target: promote a recurring successful child into a named component with a stable contract, then validate the whole workflow. Avoid optimizing children independently against a metric that conflicts with the final task.

## 7. Optimize complete execution behavior from traces

The existing improvement machinery can change instructions and source structure; existing transformations include extracting helpers, implementing programs, repairing structure and specializing for a weaker model. The useful next search space is therefore broader than prompt wording:

- Which data is loaded, retained and retrieved.
- Which typed helpers and tool subset are available.
- Which executor protocol is used.
- Where semantic work is decomposed.
- Which exact checks drive local repair.
- Which repeated work is promoted to a reusable implementation.

Reflect on recorded failures with structured categories and exact event references. Separate inaccessible evidence, protocol error, wrong semantic result, failed invariant, uncertain effect and exhausted resources. The repair should target the failed stage; blind retries can repeat successful effects and consume the same budget without new evidence.

Compare prompt-only optimization against program/context/tool optimization with identical offline allowances. Freeze selected artifacts before fresh confirmation and preserve the original baseline. The [current DSPy Flex design](https://dspy.ai/current/diving-deeper/flex/) already makes module source an optimization parameter, so NatLang should be compared against that class of capability rather than a deliberately weak prompt-only control.

## Evaluation plan

### Three complementary tracks

| Track | Purpose | Primary result |
| --- | --- | --- |
| Deterministic execution diagnostics | Verify data access, failed-check propagation, effect identity and recovery | Correct complete retrieval; zero false acceptance or unintended repeated effects in the specified cases. |
| Official stateful automation | Connect actual NatLang and official external executors to the qualified AppWorld surface | Official task/world-state success, with every failure retained. |
| Repeated semantic workflow | Author, validate and freeze a reusable program, then execute fresh instances | Exact task success and amortized end-to-end cost, including drift and recovery. |

AppWorld is the immediate external suite because its grader and isolated world channel have already been qualified. Finish the model channel and actual executor adapters before collecting quality claims. Preserve the same public APIs and data access for each arm. The relay control task is development data, not a fresh confirmation case.

For a repeat-workflow track, prefer real tasks or public corpus-derived operations with independent outcomes. Useful workloads include record normalization with totals and schema changes, multi-application reconciliation and a runbook with observable postconditions. This is a custom task projection and should be labeled accordingly, rather than presented as an official leaderboard result. The user's requested repeat-task benchmark does not require generating a synthetic training world.

### Compare the mechanism, with competent controls

Begin with development-only protocol and data-access diagnostics. Then compare a small number of plausible bundles on stateful tasks. Once a bundle works, isolate components where attribution would affect the design: context representation, executor interface, fixed decomposition, directed repair and reusable artifacts.

External controls should use their documented strong interfaces: context-seeded CodeAgent, actual DSPy RLM, and an equivalent author-once baseline. Shared deterministic helpers and service schemas must be available to all relevant arms. Using a helper supplied by NatLang should not secretly transfer task knowledge only to the NatLang arm.

Keep identical model revisions, tool/world versions, source-group splits and aggregate resource ceilings. Count authors, retries, repair calls, recursive children, scoring forwards and failed attempts. Enforce admission before dispatch and reconcile in-flight work; a nominal shared counter can overshoot when children run concurrently. Compare both equal-budget success and cost-success curves; a one-shot control and an iterative agent are different operational points.

Runtime checks may use task requirements, public inputs, allowed service observations and declared application invariants. Keep hidden benchmark assertions, gold state and final grading feedback outside the frozen solver. Development authoring may use its declared training feedback. Learning from grading feedback across evaluation tasks is a separate continual-learning protocol and must be reported separately from a frozen deployment.

Report task success, output validity, verifier rejection, protocol errors, repeated/missing effects, context failures, uncertainty and real resource use. Distinguish cold authoring from steady-state execution. Charge authoring once per deployed artifact, while experimental totals count every physical authoring attempt once.

The consumed 104-group contract confirmation set cannot become fresh confirmation. Use new declared source groups and respect official benchmark task boundaries. Freeze author artifacts and acceptance criteria before inspecting confirmation outcomes. More valid JSON, higher verifier pass rate or lower call count does not replace final task success.

## Product positioning

“Typed RLM” remains a clear explanation of the model. It should not be a claim that NatLang uniquely has typed recursive calls: [current DSPy RLM](https://dspy.ai/current/api/modules/RLM/) has typed signatures, and the [current JAZ framework](https://github.com/jaz-lang/jaz) exposes return-type and validation hooks.

The stronger potential distinction is the combination of natural-language lambdas, native JS/TS composition, exact computation, reusable verified programs, explicit external services and recoverable execution. Those properties fit semantic computing and embedding in an existing application. Demonstrating a lower cost per correctly completed repeated task would make that product story concrete.

[JAZ's November 2026 paper revision](https://arxiv.org/html/2609.26891v3) says it matches ACE on its AppWorld setup at lower cost. Older search snippets repeat a stronger earlier claim. Its [public evaluation repository](https://github.com/jaz-lang/jaz-evals) states that it reproduces v1/v2. Pin the version when using it as a comparison; do not label a v1/v2 reproduction as a v3 result.

## Ordered implementation queue

1. Land the verifier-status and large-result repairs with their focused fixtures; retain diagnostic drafts as diagnostics. Keep the failed explicit-return recovery boundary visible for follow-up.
2. Complete real AppWorld executor/model-channel integration, using current controls as infrastructure evidence. Establish a stateful baseline.
3. Implement a minimal generic capability profile and qualify the small model's native-action versus code interface. Maintain supported engine/provider parity and exact model/template identity.
4. Package a verified reusable ETL/workflow artifact using existing compilation and improvement facilities. Add applicable schema/unit guards and outcome evidence before promotion.
5. Extend operation journals and effect receipts for one durable application workflow. Add exact fault-injection tests independently of model-quality runs.
6. Evaluate structured progress retention, explicit child evidence contracts and broader program optimization on tasks that need them.

Correctness repairs should ship with focused checks. Quality hypotheses should be tested on declared development inputs and confirmed only after freezing a selected configuration. Avoid adding a separate generic planner, an unqualified memory subsystem, or more unconstrained recursive depth without an observed need.

## Implementation and validation record

The focused runtime and workflow changes are committed in
[d9bf66be61b5dedf643e0a0b5042a4bdd23b15c2](https://github.com/werg/natlang/commit/d9bf66be61b5dedf643e0a0b5042a4bdd23b15c2).

Landed behavior:

- ETL rejects failed mapper/row repairs; its CLI returns a failing status for failed conservation while preserving the diagnostic report.
- Triage and the playground release example reject a still-invalid repaired summary.
- Release orchestration stops after failed stages and saves the folder only after all required stages succeed, including its initial seed documents.
- Proposal ranking and ETL matching retain the actual configured finite callable. Distinct equal-content proposals keep their identities; unsupported JS wrappers still fail.
- Otherwise unnamed large plain eval results acquire a usable working binding when needed; snapshot limits and existing live-value paths remain unchanged.
- Authoring/integration guidance covers acceptance, recovery and retained-result behavior. Runbook documentation describes the actual process-local deduplication scope.

Accepted focused validation:

| Check | Result |
| --- | --- |
| Node build on the final source | Passed |
| New retained-result regressions | 12 passed |
| Existing compaction coverage | 13 passed |
| Workflow, repair, ranking and positive-example checks | 27 passed |

The focused suites used low-priority memory-ledger units with a 4 GiB budget and the configured 15 GiB reserve. They used scripted fixtures and exact assertions, with zero live model calls.

Development failures were retained and corrected. The original oversized-result cases failed while their two controls passed. A later small shared-reference regression was fixed; an unsafe cyclic-preview attempt was stopped and explicitly excluded from accepted validation before the corrected 25-test runtime suite passed. Workflow coverage exposed the real comparator-wrapper defect, then obsolete scorer fixtures; the corrected 27-test suite passed. These intermediate results are regression evidence, not independent task-quality samples.

The final integration gate on the committed code completed successfully:

| Check | Result |
| --- | --- |
| Required quick gate | Source-review manifest and TypeScript checks passed; 18 ratchet tests passed with the existing one-test deselection |
| Browser type checking | Passed |
| Dependency/layering check | 156 modules; 37 cyclic edges, matching the unchanged baseline |

The first integration invocation passed the required quick checks but did not run browser checking because it named a nonexistent npm script. The accepted corrected invocation used the declared `check:browser-types` script and ended with exit status 0. No failing or interrupted run is counted as a pass.

The proposed broader architecture and quality experiments remain unmeasured. No model inference, training change or new paid resource was used for this analysis or deterministic correctness work. Existing frozen measurements remain untouched.
