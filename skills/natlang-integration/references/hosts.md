# Hosts and model drivers

## One runtime, ordinary calls

On a machine with natlang model profiles, take the runtime the CLI uses:

```ts
import { natlangRuntime } from '@natlang/node';
import { handle } from './app.js';

const natlang = await natlangRuntime({ programRoot: import.meta.dirname, runtime: { services: { wiki } } });
try { const report = await natlang.runtime.run(() => handle(ticket)); }
finally { await natlang.close(); }                 // ends model sessions and the servers it started
```

It selects the profile (`profile`, `NATLANG_PROFILE` or the default), runs a tuned program's active release on the
checkpoint it was tuned on and loads the release into the server, starts a native profile's server (and stops it in
`close()`), wires the profile's `escalate` teacher through the tiered engine, and writes one-line notices (tuned
binding, newer checkpoints, escalations) to `log`. An escalated root call's input joins the program's
`examples.json` when the runtime closes. `environment` replaces `process.env` for profiles and the call store.
The result also has `driver` (the selected model, for direct calls), `selection`, `executorIdentity`, `tuned` and
`prepare()`. A server natlang started without a launcher also stops when the process exits.

A native server holds its model (LFM2.5-350M: about 2.4 GiB host memory with the actor view), a prompt-prefix cache
(`native.prefixCacheGb`, default 2) and, for tuned programs, each adapter stack's effective weights (about 1 GiB per
stack for LFM2.5; `NATLANG_ADAPTER_CACHE_GB`, default 4). On a shared machine, launch it through the profile's
`native.launcher` (a memory ledger unit) and keep one server per checkpoint: every process finds it on the profile's
port, and `natlang serve` keeps it loaded between commands. A managed local profile's llama.cpp server is shared the
same way (one per model file and settings); a server belongs to the service unit of the run that started it, so on such
a machine run `natlang serve --profile NAME` as its own unit and set `NATLANG_SHARED_SERVER=attach` in the programs:
they use only that server and fail with an error naming `natlang serve` when it is not running. The records of shared
servers live in the state directory; a process that moves its state (`NATLANG_STATE_HOME`) sets
`NATLANG_SHARED_SERVER_STATE` to the machine's, or it loads its own copy of the model.

To wire the model yourself, build the runtime directly:

| Target | Package | Platform | Context propagation |
|---|---|---|---|
| Node | `@natlang/node` | `nodePlatform()` | `AsyncLocalStorage` |
| Browser | `@natlang/browser` | `browserPlatform()` | Compiled code restores the task after each `await`; `runtime.bind` for uncompiled callbacks |
| workerd | the core bundle (`natlang-core.js`) | `workerdPlatform({ realm })` | `AsyncLocalStorage` (`nodejs_compat`) |

What a runtime runs on is a `Platform` value passed to `createNatlangRuntime({ platform })`: the context store, the evaluator for a task's evals (`environment(options)`) and for callable-folder modules (`moduleRealm()`), the default call store, platform modules (`builtinModules`: `natlang:neuralese` ...), the package loader, the `bash` and `python` folder tools, and the `return_result` wording. Nothing is registered process-wide, so runtimes on different platforms coexist in one process and a platform's module instances never serve another's. `@natlang/node` and `@natlang/browser` pass their own platform when you pass none (`createNatlangRuntime`, `compileVirtualProject`, `loadVirtualNatlang`, `loadVirtualCallables`, `projectEntry` take an optional `platform`); the core's `createNatlangRuntime` requires one and fails with `NatlangPlatformUnavailableError` otherwise. Make a variant with a spread (`{ ...nodePlatform(), builtinModules }`); module state belongs to the platform value. The Node platform reads `NATLANG_CALL_STORE`, `NATLANG_SPECIALIZATION` and `NATLANG_RETURN_ERROR_TEXT`; the kernel (`runtime/`, `native/`, `calls/`, `compiler/`) reads no environment and no home directory (`machineStoreRoot`/`openMachineStore` live in `machine-store.ts`, the CLI passes `--group`/`NATLANG_FEEDBACK_GROUP` itself).

An evaluator is the shared one over a `Realm`: `realm.call(body, parameters, args, { timeoutMs? })` runs a strict-mode function body with the named parameters in the platform's global scope and returns its result. TypeScript compilation (`compileEval`), the scope snapshot, the console and the failure reports are shared. Node's realm is a `node:vm` context, the browser's the page's Function constructor, and a host's anything it can build: `constructorRealm(newFunction)` wraps `(body, name, ...parameterNames) => fn`, which is workerd's `UNSAFE_EVAL.newFunction`. `realmPlatform({ name, contextStore, realm })` makes a platform from a realm. Compiled projects (`compileVirtualProject`) and callable-folder modules run through the platform's module realm too, so a workerd host never needs `new Function`.

Compiled program code (the output of `compileVirtualProject`) reaches the runtime only through `require(specifier)` for the project's `runtimeSpecifiers` (default `@natlang/browser`, `@natlang/node`) and `NEUTRAL_RUNTIME_SPECIFIER`; the loader answers all of them with the `runtime` namespace passed to `compileVirtualProject`. A host that loads the core once per isolate passes that one module namespace, so every compiled program binds to the same instance, the same context store and the same `nl`/`iterateOn`. The core also exports the host-cell compiler (`lowerHostCell`, `declarationsForValues`) and Pi's pure request/reply translation.

```ts
import { createNatlangRuntime, fileTraceSink, openAICompatibleModelTurn } from '@natlang/node';
import { handle } from './app.js';               // compiled with natlang build

const runtime = createNatlangRuntime({
  model: openAICompatibleModelTurn({ endpoint: 'http://127.0.0.1:8080', model: 'natlang' }),
  services: { wiki },                            // host capabilities, see below
  trace: fileTraceSink('.natlang/traces'),       // optional: one JSONL per invocation
});
const report = await runtime.run(() => handle(ticket));
```

For a generic executor, pass a separate `decisionModel` to `createNatlangRuntime`: a driver/configuration, or a score-only `{ decide: cpuScorer, id: 'cpu-decisions-v1', contextTokens: 8192 }`. The score-only form runs without generated reasoning. Configured CLI runtimes read `decisionModel: 'profile-name'` from the executor profile; `NATLANG_DECISION_MODEL` and `natlangRuntime({ decisionModel: 'profile-name' })` override it. The named profile must exist and support scoring. A native CPU System One service uses an endpoint profile with `decisionProtocol: 'systemone'`; see [model configuration](https://github.com/werg/natlang/blob/main/NATIVE_PACKAGES.md#a-separate-decision-model). Keep model-specific calibration and native state with the model that owns them.

Evaluation, optimization and source-improvement APIs require a stable explicit `decisionModel.id`, or a full
`identity: { id, configuration }`, before creating saved evidence or dispatching work. If
`decision-model-identity-required` is raised, declare that identity rather than relying on a JavaScript function name.
Freeze the actual checkpoint and backend settings; change the ID, revision or identity configuration when they change.
These fields are the caller's provenance declaration, not proof that a remote provider has kept its weights fixed.
Anonymous scorers remain usable for direct `createNatlangRuntime` calls.

`models: { small: driver }` names further models: a named function whose frontmatter says `model: small` runs on that one, and on `model` when no entry has its name.

`decide(fn, ...args)` (from `@natlang/node` or `@natlang/browser`) runs a `readout: decision` function in the current task, and `runtime.decide(fn, ...args)` in a task of its own; both return `{ value, probabilities: [{ value, probability }], confidence, scored: true }`, so the host can act on probability floors. Without actual scores they throw `decision-model-required`. Configure a separate decision model when the executor cannot score; a generated answer never becomes a probability distribution.

`runtime.run(fn, { services, signal, trace, onLive, name })` creates a task: the natlang calls made anywhere inside `fn` (including in libraries and callbacks) find it. Tasks run concurrently. A nested task keeps its own services, model, signal and lifetime while linking to its actual live caller for tracing; `traceParent: false` starts an intentionally independent trace. A newly loaded TypeScript entry retains its crisp child record even when the caller belongs to another task. Causal ancestry expires with the invocation, not just the enclosing task: bind long-lived callbacks at task scope before entering an invocation, and start a new `runtime.run` after an invocation-bound callback has expired. Do not reuse a completed invocation frame or widen its service grants to recover. A natlang call with no task fails with an error naming `runtime.run` and `runtime.bind`. Model options: `model` may be a driver function or `{ driver, maxTurns, maxTokens, turnTokens, temperature, maxFailureRepairs, … }` (all optional; none is set by default); `limits`, `seed`, `workspace`, `network`, `statistics`, and `progressJudge` are runtime options.

To show a natlang function working, subscribe to live events: `onLive` on the runtime (every task) or per task. A `model_delta` event arrives for each piece of a call's model turn as it streams, `{ type: 'model_delta', taskId, callId, parentCallId, definitionId, name, turn, delta }`; `delta` is the driver's `ModelTurnDelta` (`text`, `reasoning`, a `tool_call` fragment, a written `neuralese` block, or `reset`). Show by call and turn (`callId`, `turn`; `parentCallId` nests a call under its caller); on `reset`, discard what that turn showed, since its request is sent again or failed. Live events are hints: the trace (`turn` is its `model_request` events' turn) and results are authoritative and do not change. The subscriber runs synchronously and must be quick; what it throws is ignored. Deltas come only from drivers that stream (`openAICompatibleModelTurn` does by default, the Neuralese driver when its server declares streaming); a driver receives the turn options (`(request, signal, { onDelta })`) only while someone subscribes, so a wrapping driver forwards its third argument. `call_start` and `call_end` (`outcome`, `detail`) bracket every call, and a `trace` event (`event`: the trace event, such as `model_request` with `prompt_tokens`, `action`, `scope_failure` or `model_incomplete`) arrives as each is recorded; `natlang run` uses these for its progress line and `natlang dashboard` for its live view. Without a subscriber nothing changes.

## Compile the application

`natlang build [PROJECT]` type-checks the project, plans every `nl` expression, checks callable folders, generates `foo.d.nl.ts` for each `.nl` file, and emits JavaScript. `natlang check` does the same without emitting. `buildProject({ project, runtimeModule })` and `checkProject` are the programmatic forms; `compileVirtualProject({ files }, runtimeNamespace)` compiles an in-memory project (browser pages, workers, tests). Uncompiled `nl` calls fail.

Named functions can also be loaded directly: `loadNatlang('review.nl')` (Node), `loadVirtualNatlang(files, 'review.nl')`, or `defineNatlang(nlSourceText)` for functions authored at run time (notebook cells, generated tools). `loadCallables('natlang.d')` loads a callable folder as a record. Tests that run application code importing `.nl` files under Vite or Vitest add `plugins: [natlangVitePlugin()]` (from `@natlang/node`): each `.nl` import loads as `loadNatlang` would, with the nearest `package.json` above it as the package root.

Inline `nl<T>` result annotations written in eval are checked against the eval scope's declared type names. A type alias shown only in an earlier natural-language instruction is not in that scope; `nl-undeclared-type` identifies it before the child silently becomes `unknown`. Declare the alias in scope or write the required structure in the annotation. A program alias named like a platform class (`Request`, `Response`, `URL`, `Date`, `Map`, ...) shadows the class in that program's scope, as in TypeScript; a host that wants the live built-in passes it under a type that is not redeclared. Before 2026-10-12 such an alias silently resolved to the platform class and every call mismatched (`type-mismatch, expected Request`); on an older runtime, rename the alias.

## Tool-loop eval results

A successful tool-loop eval keeps declared locals for the next eval. If a bare final expression
returns plain data too large for the bounded transcript snapshot, the runtime also keeps that
result as a fresh typed local, such as `result1`. The output names the actual local and uses it
in cutoff markers. Read the indicated variable or its fields in a later eval; do not repeat the
service call to recover the result. Existing direct bindings are reused, and generated names
avoid visible inputs, captures, locals, functions and services.

These locals are ordinary working values with the invocation's scope and lifetime, not immutable
historical transcript snapshots. The binding itself is constant; its data can be transformed as
ordinary local data. Small `transcript.entry(n).value` snapshots and output paging remain bounded.
Prefer naming important results yourself, for example `const rows = await source.read(); rows`.

An `eval-result-retention-unsupported` error means the unnamed value could not be kept using
the runtime's typed-local rules. Bind a supported value explicitly in the original eval, and
inspect completed effects before deciding whether a retry is appropriate; the error does not
undo a service operation.

## Host eval cells

A host whose agents run source cells (TSX, top-level `await`, `import`, a top-level `return`) can make `nl` ambient in every cell, with no import. Natlang plans and lowers the cell before the host's own transform (sucrase, esbuild) runs:

```ts
import { lowerHostCell, declarationsForValues } from '@natlang/core';   // compiler/host-cell.ts

const ambientDeclarations = declarationsForValues({ scope: scope.snapshot(), threshold });   // `.d.ts` text; add the host's own API declarations
const { code, plans, diagnostics, usesNl } = lowerHostCell(cellSource, { ambientDeclarations, jsx: true, services, context });
if (diagnostics.length) return reportToAgent(diagnostics);   // 1-based line and column in the cell as written
// run `code` through the host transform; `nl` is the runtime's nl, which provides `nl.__inline`
```

- **Fast path.** A cell that never writes `nl`, `iterateOn`, `Neuralese` or a call of `read` returns at once, unchanged, with `usesNl: false`; no TypeScript program is built, so ordinary cells never pay for the checker. A host whose scope holds Neuralese values passes `neuralese: true`, which analyzes every cell (a value from the ambient declarations is coerced to text with no word of natlang in the cell). A cell that writes it but only as a property, a string, or a local declaration (a parameter, a `const nl = ...`) also returns `usesNl: false` and is not lowered. `nl` resolves by symbol: a local declaration shadows the ambient one, and is not an error here (it is in a project).
- **One implementation.** Inference is the project compiler's (`analyzeInlineLambdas`): explicit `nl<T>`, contextual type, immediate call arguments, result context, typed holes; conflicting evidence, `nl<T>` annotations the code needs, tags nobody calls and run-time-built instructions are reported with the teaching messages and the natlang codes. The lowered form is the one project builds emit: `nl.__inline(plan, values, accessors, context)`, with live getter/setter accessors for captured `let`s, so a `let` the child assigns is written back to the cell. ``await nl(`...`)`` and `nl<T>("...")` are the one-shot call, as in eval.
- **Output is still the host's language.** Types and JSX are untouched, each lowered site keeps the newlines of the code it replaces (later lines stay on their line), and a cell with an error diagnostic is returned as written. Lowering is the project transformer's, so everything it lowers in a project it lowers in a cell: `nl` sites, `iterateOn` call sites (wrapped with `withCompilerSite`, site `fileName#enclosing name`), typed Neuralese readouts (string coercion, `read(x)`, `join`, `JSON.stringify`, ...), generic-result instantiations and `refine`/`assume` predicates. The lowered code reaches the runtime support functions through the binding `__natlang` (`import { __natlang } from '@natlang/node'`); the host binds it in the cell's scope beside `nl`. Output positions are exact outside lowered expressions; inside one the code is printed from the syntax tree, so its internal formatting changes.
- **Ambient names are explicit authority.** `ambientDeclarations` is a global `.d.ts` (no top-level `import`/`export`) that types the host's free variables; a name nothing declares, and every imported module, is open (`unknown`/`any`). Declared names are not captured when an instruction merely mentions them: pass them as an argument or list them in `nl.with({ scope })`. Captures of the cell's own variables work as in any natlang file (mention captures live; `nl.with` snapshots, `live(x)` for write-back). A snapshot expression in `nl.with({ rows: await db.q() })` is evaluated in the cell, where `await` is legal.
- **`declarationsForValues(values, limits?)`** writes `declare const name: Type;` from the current values, by the types natlang gives scope values (records by field, lists by item union, large keyed objects as `Record<string, T>`), read to bounded items, fields and depth, cycle-safe. Functions are `(...args: any[]) => any`, built-ins (`Date`, `Map`) are named, other live objects are `any`, and a record that holds some keeps the types of its other fields (`inferValueType(value, { liveFields: true })`).
- **`services`** declares typed host services (the declarations of a program descriptor) in the same ambient scope; `context` is the callable folder (`natlang.d`) every `nl` in the cell is bound to, embedded in each site as in project builds; `libs` supplies TypeScript library declarations where TypeScript has no install on disk (workerd).
- **Execution.** Lowered code needs only an `nl` whose `__inline` is the runtime's (`import { nl } from '@natlang/node'`, or the host's provider); run it inside `runtime.run(...)`. The plans in the result are the ones embedded in the code, for hosts that list or index sites.

## Crisp and natural-language implementations of one part

A hot part with a crisp and a natural-language implementation (validation, settlement, a scheduler's policy, an entry function the host selects) is one `pluggable` call behind a setting, not a hand-written `if`:

```ts
import { pluggable } from '@natlang/node';
const settle = pluggable({ crisp: () => reference(state, ordered), nl: () => policy(state, ordered, problem) }, settings.settle, { name: 'economy.settle' });
return settle();
```

`pluggable({ crisp, nl }, mode, { name, serve, same })` returns an async function of the shared arguments. Modes: `crisp` and `nl` run one side; `shadow` runs both concurrently on the same arguments, returns the `serve` side (default `nl`, the policy of record) and records a `pluggable_shadow` trace event (`name`, `served`, `crisp`, `nl`, `agree`), the way refinement shadow mode records `refinement_shadow`. Results agree when their canonical values are equal; pass `same(crisp, nl)` to compare only what matters (a verdict's `ok` and not its wording). A failure of the side that is not served is recorded as `agree: false` and does not fail the call; the served side's failure does. Read the events as bug reports for the crisp side and hard negatives for the natural-language one; switch the setting to `crisp` when the disagreement rate is acceptable. It is a host and application helper: model-facing instructions never name it. `applications/games` (`games/economy/settle.ts`, the validators) is the example; the `Settings` type there takes `'nl' | 'crisp' | 'shadow'`.

This is the one mechanism for "crisp or natural language": do not write a `settings.x === 'crisp'` ternary, a hand-made dispatcher or a per-service `implementation()` branch. One vocabulary: `crisp`, `nl`, `shadow`. `{ default: 'crisp' }` sets the mode for an absent setting (default `nl`). `pluggableMode(setting, fallback)` normalizes a setting without building the function. **Deprecated spellings:** `natlang` (wiki and logs settings) and `natural-language` (the build, migration, scheduling and workflow `implementation` values and policy options) are accepted wherever a mode is and mean `nl`; write `nl` in new settings and configs. Settings that appear in the signature of a `.nl` stage (`WikiSettings`, `LogSettings`) keep their old type text until the change has been measured live, because that text is model-facing; the TypeScript side accepts both. A service's `implementation(point)` is only the way the setting reaches the stage; the stage still selects through `pluggable(…, await service.implementation(point), …)`. The three modes are accepted by those services at run time, but their declaration text (shown to the stages) still says `'crisp' | 'natural-language'`.

## Built-in natlang programs

Natural-language programs that ship with the runtime (the progress judge of `iterateOn`, the stopping-condition note, the behavior-comparison judge of the call store, `view` (the summarizer, whose body is the prompt piece `view`), the game policy) are `.nl` files in `ts-host/src/builtin/`, not strings in TypeScript. `scripts/generate-builtin.mjs` embeds them as `sources.generated.ts` (run by `build:node`, checked by `npm run check`), so the same bytes reach the Node build, the npm package and the browser bundle. They load as a callable folder (same parser, type checks and policy). Runtime code resolves one by name: `builtin('progressJudge')` is the callable (`builtinNames()` lists them); `builtinDefinition(name)` is the kernel definition for the runtime's own `invokeDefinition` calls; `builtinBody` and `builtinSource` (from `src/builtin`) give the text for prompt pieces. Prompt-piece ids are unchanged, and `test/builtin-programs.test.mjs` compares the rendered prompts with a snapshot taken before the move. Edit the `.nl` file, not the generated module. A change to a built-in's text is model-facing: measure it live and log it in `plans/MODEL_FACING_CHANGES.md`. The interpreter's own prompts (`TOOLS_PROMPT` and the like) stay in TypeScript: the interpreter cannot interpret itself. Put a new judge or policy of the runtime here first.

## Services

```ts
// app types (once):
declare module 'natlang:services' { export const wiki: WikiWorkspace; }
// callable-folder code:
import { wiki } from 'natlang:services';
```

Services are ordinary objects with methods, supplied per runtime or per task. Callable-folder TypeScript imports them from `natlang:services`; in eval they are named bindings. Every method call is traced as an effect. Services are read-only bindings: the model calls methods, it does not reassign properties.

Anything that stands for the world outside the program (stores, boards, simulators, verifiers, APIs) should be a service rather than callable-folder code: the model can read and edit callable-folder code, and it will edit a system that refuses it. Tell the model what a service is with its declaration, and limit who may use it where that matters:

```ts
const runtime = createNatlangRuntime({ model, services: { records, tables },
  // What the model is shown and read_code returns: a .d.ts body, wrapped as `declare namespace records { … }`.
  serviceDeclarations: { records: '/** Look a question up in the records. */\nexport function find(question: string): string;' },
  // tables is usable only in calls of answer/table_expert.nl and the calls they make; others see who can use it.
  serviceScopes: { tables: ['answer/table_expert.nl'] } });
```

Arguments reach a service as host-realm plain data, never as eval-realm objects, so a service may persist or compare them directly. A method that is an external effect to perform once (a provider request, a payment, a sent message) is listed under `ONCE_EFFECTS` (exported by `@natlang/node`): `{ [ONCE_EFFECTS]: ['send'], send(...) {...} }`. A repeated call with the same arguments on the same service object, from a re-run eval or another call, returns the earlier result; a failed call may run again. Hand a fresh service object to each unit of work (a task phase, a request) that may repeat the effect on purpose, and never list reads.

Both options also exist per task (`runtime.run(fn, { services, serviceDeclarations, serviceScopes })`). A service without a declaration is listed by its method names only. Scopes name functions by their source path relative to the loaded program. An exact path grants only that authored NL or TS function; append `/**` to include its actual descendants. Program IDs and bound context IDs do not change these paths. Scope lookup belongs to the current invocation even when its host callbacks run outside the invocation’s async context; another invocation’s frame cannot supply grants. If a scoped service is missing, check the authored relative path and whether descendants need an explicit `/**` scope. Importable packages need no declaration: `read_code("pkg")` reads a package's exports from its own type declarations.

## Model transport

When `contextTokens` is omitted, the runtime uses a driver's `contextWindow()` (the HTTP server's metadata or the
Pi model catalog, including explicit model overrides). It reserves reply space without exceeding half of a small
window; a reported 2,048-token window therefore yields a 1,024-token prompt budget, not the 16,384-token fallback.
Use an explicit `contextTokens` setting when the service reports no reliable capacity. A context error still means
the actual prompt and reply must fit: shorten the input, decompose the work, or configure the service's real limit.

To run calls on the user's own Codex subscription through the Codex CLI, use
`chatCompletionModelTurn(codexCliTransport({ model, effort }))` from `@natlang/node`: each request is one ephemeral,
read-only `codex exec` session, and the CLI keeps its own sign-in fresh. It cannot score decisions; finite calls
generate their value unless the runtime has a separate decision model. `codex-cli-failed` means the CLI gave no
answer: run `codex login` and check access to the model.

A driver receives `{ messages, tools, temperature, seed, max_tokens }` and returns ordered tool calls plus optional text and usage:

```ts
{ calls: [['eval', { code: 'return await helper(sample)' }]], text: '', completion_tokens: 42, prompt_tokens: 700 }
// a later turn with no calls, e.g. { text: 'done' }, returns the staged value
```

A driver is an ordinary function, so it composes: wrap one to limit requests in flight, to route some calls elsewhere, or to answer a known call itself (the first pi app answered its codemode call with an `eval` of the agent's script); wrap it with `wrapDriver(driver, { turn?, decide? })` (`@natlang/node/model`), which copies the wrapped driver's properties so its decision scorer, `guidance`, `neuraleseRuntime` and `contextWindow` stay reachable (a hand-written `(request, signal) => driver(request, signal)` drops them, and a decision call then fails with `decision-model-required` unless a separate decision model is configured). `openAICompatibleModelTurn({ endpoint, model, concurrency })` caps requests in flight over its turns and its decision scorer together (pass one `requestLimit(n)` to several drivers to share a cap); profiles take `concurrency` too, or `NATLANG_CONCURRENCY` per process. Requests wait in one model scheduler per backend (`createScheduler`, `model/scheduler.ts`): it sends up to `maxConcurrent` at once, releases requests that are ready together as one batch, serves turns of calls already running before new calls, sends requests with the same system prompt next to each other, and cancels queued requests by signal. Pass it as `concurrency` (a bare number keeps the plain FIFO `requestLimit`). Profile knobs: `batching: { mode: 'server-continuous' | 'explicit-batch' | 'serial', maxConcurrent, coalesceMs, priority, scoreEndpoint }` (a managed local server defaults `maxConcurrent` to its slot count; `NATLANG_CONCURRENCY` still overrides `concurrency`), and for a managed local server `local: { parallel, contextTokens, memoryBudgetMiB, kvBytesPerToken }`: unset `parallel` is sized from memory, default KV budget min(free/2, 4 GiB) (`NATLANG_MODEL_MEMORY_BUDGET_MIB`, `NATLANG_MODEL_KV_BYTES_PER_TOKEN`; formula in `llama/slots.ts`), `contextTokens` is per slot, and requests carry `cache_prompt: true`. `natlang doctor` reports `serverSlots` and `batching`. Decision scorers expose `scoreMany(items)`; decision readouts that arrive together are scored together, and with `mode: 'explicit-batch'` plus `scoreEndpoint` through one prefix-plus-continuations request (plans/BATCHED_EXECUTION.md). Each model request's trace event records `batch_id`, `batch_size`, `in_flight` and `queue_wait_ms`; `natlang traces occupancy` summarises them. `natlang check` warns about a `for…of` that awaits one independent nl call per item (`nl-sequential-loop`) and suggests `Promise.all(items.map(...))`; loops are never parallelized silently. `openAICompatibleModelTurn` adapts an OpenAI-compatible server (aliases, retries of malformed tool calls, raw exchanges via `onExchange`). `createManagedModelSession` and `natlang setup` run the managed local llama.cpp runtime. Keep provider quirks in the driver, not in `.nl` source. If `max_tokens` is null, omit a provider field that requires an integer. A serving engine clamps `max_tokens` to the context the prompt leaves (the reply ends with `finish_reason: length` rather than decoding past the window); the native engine (`serve/engine.py`) does so after prefill, like the SGLang actor.

A custom managed GGUF needs `local.contextTokens` or `NATLANG_MODEL_CONTEXT_TOKENS` before startup; both are
positive whole-number per-slot limits. On `model-context-required`, set the actual capacity supported by that file.
Adaptation preflight checks each local executor, reflection and judge profile with its own resolved model, template, server and release. For an unavailable managed model check the named profile's file paths and server before retrying. Use setup for missing stock assets.

Stock model capacities and request defaults apply only to the selected stock model. Environment file, template,
server and context overrides resolve before defaults and identity. `resolveModelChoice(profile)` is pure with
respect to environment selection; use its optional second environment argument, or
`createManagedModelSession(profile, environment)`, when explicit environment overrides are wanted.
`createResolvedModelSession` rejects conflicting late overrides with `model-configuration-changed`: resolve the
profile again against the intended environment. The selected request's `chat_template_kwargs` are also the server
scoring defaults, shared-server identity and saved-state rendering identity. Put those switches in `request`, not
`local.args`. Named decision/escalation profiles retain their own model-file, template, context and framing settings.
An explicit `NATLANG_MODEL_PATH` also prevents tuned-program auto-binding from replacing the chosen model.

### Decision capability of any driver

Generic argument-only finite decisions use a compact tool-free opening by default. For a trained model that
expects the prior tool-shaped opening, or for a matched comparison, set `decisionOpening: 'legacy'` in the
model configuration (or `runtime.decisionOpening` in a model profile). An independent decision model has its
own setting. Native, calibrated and richer scopes keep their established opening automatically. This changes
only framing, not the complete-input or scoring contract.

A driver may carry `decide: DecisionScorer` (`Object.assign(driver, { decide })`, contracts.ts `DecisionRequest`): score a finite list of replies (`options`, each the JSON text of an allowed value) after `messages` and return `{ log_probs, tokens? }`, optionally with `scoreMany(items)` to batch. The runtime uses it for `readout: decision` functions, `decisionReadout: 'finite-returns'`, refinement judges and `decide(fn, ...)`; a driver without it, or whose scorer throws an error starting `decision-unsupported`, fails the decision with `decision-model-required`. Supply an actual scorer or configure a separate `decisionModel`; ordinary JSON generation cannot satisfy this contract. Other scorer failures also fail the call. Returned scores must be finite and complete. A missing or malformed prompt-logprob response is
a decision-score-failed error, not a capability decline: correct the scoring endpoint or choose another decision
model before retrying. HTTP failures retain their provider status; only a genuine absent native scoring endpoint
(404/405/501 without explicit score-failure evidence) permits trying prompt-logprob scoring. An already dispatched
failure retains unknown usage rather than claiming no model work.
 A gateway driver implements it by asking the service that owns the model; endpoint drivers use `prompt_logprobs` or the llama.cpp fork's score endpoint. Wrappers copy it with the driver (`wrapDriver`); `DecisionScores.prompt_tokens` is the total measured input use. A scorer may also return `work: { requests?, completion_tokens? }`: actual underlying model-serving requests and all sampled output tokens, including tokens discarded while obtaining scores. Each supplied count must be a nonnegative safe integer and cover the complete operation; omit unavailable dimensions. Invalid counts raise `decision-score-failed`; correct the adapter's receipt or omit the unknown count before retrying. Native batch HTTP calls and GPU forwards are not interchangeable with model-serving requests. Automatic reply framing sums every probe's usage while retaining the selected frame's scores. Evaluation keeps logical `modelCalls` separate from nullable `scoringRequests`, and prices actual reported tokens. Graph limits and evaluation reservations do not cap scorer-internal physical work; these are post-dispatch receipts, and physical hard caps need admission at the serving gateway. The readout's prompt is the call's opening with a short system turn (`DECISION_SYSTEM_PROMPT` plus the program's guidance), not the tool manual: the readout offers no tools. Since it cannot read its eval scope, that opening shows every argument, capture and local completely through the normal literal and Untrusted wrappers. Display-page budgets never truncate plain finite-call inputs. Cycles, structural inspection limits, opaque values, unreadable captures or an image payload the selected transport cannot carry raise `decision-input-unrepresentable` before decision generation/scoring. Pass complete representable data, explicitly reduce the input, or use a tool-capable function. For a custom record prototype or a native/image wrapper carrying extra fields, provide a plain record containing all needed data and a canonical payload value; hidden, symbolic and accessor extras cannot be omitted behind a payload sentinel. Genuine cross-realm plain records and constructor-created payloads remain supported. The serving backend remains responsible for actual token capacity, and a provider overflow is preserved without a shorter retry. An explicitly configured native compactor may supply a real state written from the whole argument plus its existing text supplement. If that state cannot be produced, or JSON would lose any part of the argument, the runtime uses complete literal input. The obsolete `NATLANG_READOUT_WHOLE_VALUES=0` flag raises migration guidance instead of restoring partial evidence. Evaluation/resume and cached call-judge identities include this rendering revision. Wrap a scorer in `coalescingScorer` (`@natlang/node/model`) so readouts of concurrent calls reach `scoreMany` together. The readout asks for each value as one bare JSON value, the form natlang's own models are trained on. A scorer for an instruction model natlang did not train should score the form that model answers in: `framedDecision(request, 'result-object')` (the Pi target exports it; managed stock models and the `decisionReply` profile setting use it) rewrites the request's last message and options to `{"result": VALUE}` and leaves any request that is not a readout alone; scores come back in the options' order. When the host does not know which form the model answers in (a GGUF, an endpoint or a checkpoint of unknown training), wrap the scorer in `autoFramedScores(request, 'auto', items => ...)`: a readout without reasoning is scored in both forms and each option alone, and the form the model puts more probability on is read (the result carries `reply_frame` and `reply_masses`); this is the default of every profile except a managed stock model (`decisionReply: 'auto'`; `value` or `NATLANG_DECISION_REPLY=value` keeps the bare value). Reasoned readouts draw their reasoning samples at the call's temperature, else at 1 (`NATLANG_DECISION_REASONING_TEMPERATURE`, `backend` for the server's default).

### Pi as an injected dependency

`@earendil-works/pi-ai` is a peer dependency of `@natlang/node`; only `@natlang/node/model/pi` imports it. `createPiModelBackend(provider, model, environment, apiKeyEnv, headers, piOptions, modelOptions, mode, piPayload, models?)` takes a Pi `Models` registry as its last argument: a host that holds its own authenticated models passes them and natlang reads no credential file. Left out, the CLI default is used (Pi's catalog over `natlang auth` credentials). The request-to-Pi and Pi-to-turn translation is pure and imports no Pi: `toPiContext(request, model)`, `piToolChoiceOptions(api, request)`, `piDeltaTranslator()` (one per turn: Pi stream events to `ModelTurnDelta`), `piAssistantContent` and `piAssistantToTurn(reply, provider)` (`@natlang/node/model`, `model/pi-translation.ts`). They are typed over structural Pi shapes, so upstream pi-ai 1.4.0 and Vibestudio's `@panticonic/pi-ai` fork both satisfy them; a gateway calls them with its own Pi instance. The one cast at the boundary is `toPiContext(...) as Context` (tool `parameters` are JSON schema where Pi types TypeBox).

For a teacher running an evaluation suite, `evaluate(prepared, { driver, executorIdentity, capture: true })` records the
actual executor identity without changing the suite's declared student identity. Each result's `modelTurns` contains
the exact executor `request` and `reply`, `invocation_id`, `parent_call_id` and per-invocation `turn`; independent judge
requests are excluded. Capture snapshots the request before dispatch and records replies before scoring. A generated-turn
collection records actual generated turns only. Finite decision readouts still require a real scorer; removing `decide`
does not turn them into generation. A capture path that cannot represent scored decisions fails explicitly; use a
score-aware collection path rather than treating scoring as a generated demonstration. An executor identity override cannot accompany an adaptation candidate: evaluate the
candidate on its bound executor. Ordinary evaluation keeps its existing behavior and omits `modelTurns`.

Live site compilation honors the same scope, task exclusions, query and support
settings for discovered and explicitly selected endpoints. Set
`NATLANG_JIT_SUPPORT_PERSIST=0` to keep support records out of durable storage,
`NATLANG_COMPILE_SITE_STATIC_QUERY=1` to omit the live argument query and
`NATLANG_COMPILE_SITE_SUPPORT_TRACES=0` to omit support examples. Authored
instructions and partially bound arguments are still visible to the compiler.

An optimization report distinguishes unchanged instructions from a selected edit.
For a rejected proposal, inspect its recorded measurements to see which stages
ran. A rejection during the initial comparison provides no validation score for
that edit. A high average can still fail an individual required gate.

When adapting a subdirectory, ambient declarations inherited from a parent package
contribute to the program fingerprint. Source export leaves those declarations in place.
Rebuild and revalidate the adaptation after changing an inherited declaration.

Evaluation fixtures read source assets relative to `context.programRoot`, the absolute authored program directory
also available as `PreparedSuite.programRoot`. Preflight, normal evaluation and source optimization pass the same
root to fresh workers. Use it for JSON, documentation and other fixture files; `import.meta.url` identifies the
emitted suite module and can point into `.natlang/`, where source assets are not copied.

Evaluation and source-optimization builds discover application files while excluding neighboring `*.test.*`,
`*.spec.*` and `__tests__/` sources, including tsconfig glob discovery and callable folders. Those tests run in their
own host's test lane. An application that explicitly imports one still reads and checks it normally; a missing
dependency in an actual imported source must be installed or removed from that application dependency graph.

### The managed llama.cpp package

`@natlang/node/llama` (`src/llama/`, one self-contained bundle entry) is the managed llama.cpp machinery with host dependencies injected as a `LlamaHost`: `environment` (the `NATLANG_*` settings and `PATH`), `directories` (runtime, models, modelHashes, warmPrefixes, state, checkoutModels, templates), `processes` (`spawn`, `run`, `freePort`), `fetch` and `log`. `nodeLlamaHost(environment, log)` is the CLI's binding. It holds runtime discovery/install/fork build (the downloaded builds are CPU or Metal only; `natlang runtime build` compiles the fork with CUDA when it finds `nvcc`, and on an NVIDIA machine a server without a GPU device is named in a notice at install and start: rebuild with the CUDA toolkit or set `NATLANG_LLAMA_SERVER`), the stock model list with download and SHA-256 verification, slot sizing (`planServerSlots`, `localSlotPlan`), the warm prompt-prefix cache (`warmOpening`, `openingOf`, `pruneWarmStates`), the shared-server record, and `createLlamaServer(host, options)`: `start()` returns the endpoint, `admit(request)` gates a turn (starts, restores or prefills the request's warm opening, counts it in flight), `plan()`, `status()`, `close()`. Who runs the process is the host's choice: the package spawns through `host.processes` (default `spawnLauncher`); a host with its own supervisor passes `launch(launch, signal)` and receives the exact command, arguments and endpoint; a host that already runs a server passes `attach` (`endpoint`, `slots`, `contextPerSlot`, `modelSha256`, `runtime`, `warm`, `renderingIdentity`) and nothing is started. `options.headers` go with the package's own requests (health, slots, warm states) for a server behind an API key. Decision scoring against that endpoint is the endpoint driver's: `openAICompatibleModelTurn({ endpoint, model, apiKey, scoreEndpoint: true, scoreAll: true }).decide` (`@natlang/node/model`). The package imports nothing from `model/`; `createResolvedModelSession` (model/local-server.ts) is the CLI composition over it.

The low-level server's `chatTemplateKwargs` option supplies its effective template switches (`null` clears them).
A custom file inherits no stock switches. Saved Node and browser prompt states are bound to template contents and
the effective switches as well as model, engine and slot layout; older states without this binding are left unused.
An attached server using `warm: true` must supply a stable `renderingIdentity` covering its exact template,
arguments and cache-affecting server settings. If `warm-rendering-identity-required` is raised, declare that identity
or use `warm: false`; cold attachments need no rendering identity. The library never guesses it by probing a prompt.

A managed session never downloads the stock model (about 1.8 GB) unasked. When it is missing, the server asks `ensureModel(release)`, an option of `createLlamaServer`, `createResolvedModelSession` and `natlangRuntime` beside `ensureRuntime`: `true` downloads it (with SHA-256 verification), `false` declines. Without the option the start fails with `model-unavailable: the ... model (N MB) is not downloaded; run natlang setup --yes ...`; recover by running `natlang setup --yes` once on the machine, by passing an `ensureModel` that asks your user, or by choosing a hosted model. A download another process is already making is awaited, not asked again.

## Folders

A directory reducer's first parameter is a `Folder` (or a `FolderHandle` from `folder.dir(path)`). Node's `openFolder(dir)` fronts a directory lazily; `saveFolder(dir, folder)` writes its committed changes back, each file atomically. A direct reducer call returns its typed value and discards file changes; `folder.apply(reducer, ...args)` keeps the committed ones.

A reducer call is a transaction: open the folder with `'overlay'` access (writes stay in memory), `apply` the reducer, and commit `await folder.diff()` yourself. `saveFolder` replaces files one by one, so for all-or-nothing durability write a log record with every changed file's new content first, then the files, and finish an interrupted commit from the last record on open (`applications/nldb`). Serialize writers; a read-only question is a direct call on an overlay, so anything it writes is discarded.

## Authority

Services, live values, and packages available to eval run with the application's authority. `workspace` selects the `package.json` whose dependencies eval and callable-folder code may import; `network` allows `fetch` in eval. A timeout or failed validation cannot undo an effect that already happened.

To initialize a soft body from text (a soft function, a soft skill, a system-prompt piece, or a standard-library body), use `initBodyInContext({ endpoint, store, text, type, render })` from the runtime package. `render(placeholder, driver)` captures the actual model request with the native-state placeholder; the native server initializes the body in that context and returns an `nzs1` artifact with source-token provenance and exact positional import receipts. The supplied archive retains the native state, and `.nz` files carry native `nzs1` and `nnt1` artifacts. The server must advertise the native text-write and contextual init-body capabilities. A missing producer capability or a render that omits the exact placeholder fails the operation; there is no text-emulation or projected-block fallback.

For a portable fixture teacher task, canonical program IR can declare an `evaluation_fixture` host frontend. The host
bundle and selected case stay outside model-owned sources; `entry.export_path` identifies the actual application
callable, whose JSON arguments must match the declared task inputs. A mismatch fails before executing that callable;
correct the input mapping or original fixture. A TypeScript wrapper may use a real NL semantic anchor without forcing
that anchor to execute. Keep source-root assets explicit with `FixtureContext.programRoot`. Schema and training-facing
evidence details are in `docs/NATIVE_RUNTIME_NOTES.md` and `plans/VIBESTUDIO_FIXTURE_IR_DECOMPOSITION.md`.


When `decide(...)` or an explicit `decisionModel` configuration lacks real scores, `decision-model-required` names the
missing capability. Configure the selected profile's `decisionModel`, set `NATLANG_DECISION_MODEL`, or pass a scorer
to the SDK; check that the named endpoint actually supports its scoring protocol. A score-only SDK role is
`{ decide: scorer, id, contextTokens }`. It never needs a chat-generation function. A model's own scoring capability
remains usable when no separate role is selected. When no scorer is available on an ordinary `readout: decision` or
`readout: instant` call, the call falls back to generating one offered JSON value (`scored: false`;
`decisionGeneration: 'tool-loop'` restores the tool-loop fallback). Pure non-finite structured extractions may declare
`readout: json` to use the same compact tool-free opening under `DECISION_SYSTEM_PROMPT`, coercing the JSON reply
against `returns`, running `Is<T, P>` / `ensures:` checks, and allowing one targeted repair turn (`json-readout-invalid`
if still invalid). OpenAI-compatible endpoints (`openAIEndpointRoot`) accept a bare root, `/v1`, or a full
`/v1/chat/completions` URL without duplicating the route. Refinements fall back to `refinement:holds` when
no scorer is available. Graph budgets meter decision requests instead of disabling scoring.

Refinement verdict keys bind the canonical value, relational context, untrusted provenance, normalized predicate,
judge system prompt, and declared model identity/revision/configuration. Anonymous runtime scorers reuse verdicts only
for the same scorer within one task.

### Discover methods on scoped Node objects

Use `interfaceMethods(declarations, "Box")` from `@natlang/node` once with a self-contained
TypeScript declaration string. Call the returned function with an array of granted method names
to obtain a serializable name-to-signature map including documentation and overloads. Include
this map in an observation to let a model discover currently available operations. Check grants
again at invocation. Descriptions alone grant no access. Fix declaration syntax errors in the
supplied string, declare the requested top-level interface, and grant only callable members
declared there or on its local bases. External imports and library files are not loaded.

## Teacher-guided local adaptation

Use `teach` from `@natlang/node/optimize` with a prepared evaluation suite, student and teacher drivers, objective, teacher identity and any judge driver and identity. Run `practice`, inspect `review()`, then `examine` once. Only call `publish` on a passing report. Always close in a finally block. See docs/ADAPTATION.md for the full lifecycle.

* Supply a stable identity for every model, memory, oracle and fitter. Bind each fitted release to a distinct identity and retain its weights separately.
* If an exercise is refused, check that the oracle reproduces declared groups, handles the input and excludes protected siblings. A reusable bank needs an intact digest and a destination oracle.
* Interventions require training cases. Select a recorded generation from a failed case. A divergent prefix needs a reproducible fixture. Scored decisions still participate in evaluation, but a case using one cannot supply a generated replay.
* Finish pending operations before the next step. For a closed, exhausted or examined session start a fresh run directory. Keep the final groups sealed when developing further changes.

### Rehearsal and guide integration

Import `guide` and `defineRehearsal` from `@natlang/node/optimize`. Read `guide('author').instructions`
offline, or use `runtime.run(() => guide('author').advise({goal,evidence}))` with a nonempty goal
and shareable data. Choose user, author or developer. Inside a campaign call `probe()` before
`advise(lab)` to use the same strategist budget. Use cloneable snapshots disconnected from live
services, derive inputs with observe and expected values independently with expected. Keep each
source family in a unique group. If observations collide, remove duplicates or model uncertainty.
Use a training ID from preview() for replay. Reserve full effect checks for the suite.

### Replay and investigation hosts

Use `experiment`, `playScenario`, `compileAlternatives` and `investigate` from `@natlang/node/optimize`. Bind explicit program, model, scoring and configuration identities. Use trusted sources and a detached JSON snapshot. Keep live effects outside replay. Supply exactly one original observation per registered training case. When replay rejects an edit, restore the receipt or record the new branch. Handle missing and ambiguous references before resolving object privileges. Use `evidenceAt` on an authorized event stream with finite observation times. Use complete quoted words for `bindQuotation` and visible indices for `bindRoles`.

Register the baseline and every runner, pass the supplied metered driver, budget each next experiment and retain its receipt in a single-writer private directory. Unknown selections require a registered experiment name. Rebuild under a new identity for changed source or checks. Recover a damaged receipt from its original copy. Query curriculum only for a completed experiment. Cross-study summaries are hints. Confirmation is separate. Report finite nonnegative external cost, human minutes and training seconds only when measured. Use the approved target report to verify transferred bundles.
