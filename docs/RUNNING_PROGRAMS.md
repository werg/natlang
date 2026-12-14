# Running natlang programs

Run repeatable automation with ordinary local or hosted models: TypeScript handles the workflow and exact steps,
natural-language functions handle focused judgments, and a configured decision model scores finite choices.
This guide covers model setup, running and inspecting programs, compiled programs, and the dashboard.

## Describe the result you need

Run `natlang guide user` for questions you can answer before writing code. For a tailored brief,
save a JSON object with a `goal` and optional `evidence` and run `natlang guide user --inputs brief.json`.
This sends those fields to the configured model. [See the design walkthrough](DESIGNING_WITH_NATLANG.md)
for the author and developer views, offline replay and local probing.

## First result and first edit

Choose an executor and a real decision model first; see [model setup](#model-setup). Then, from the root of a natlang
clone after `scripts/setup_dev.sh --node-only` (see the [README](../README.md#install)):

```sh
natlang run examples/hello
natlang dashboard --root examples --open
```

The hello example is what `natlang init` writes: it routes three bundled messages with one scored decision each. In the
dashboard, choose a program and click **Run**. Output opens alongside **Execution**,
with startup messages under **Log**. The run
form explains the selected model and any required download before execution.

Execution shows the current lambda, what it is doing, elapsed time, and
counts of running and finished calls. Inline lambdas show their source file and
line; nested calls appear under their caller. Expand a lambda, then a step to
inspect incremental model output, generated code, step results, and any retry or
failure. Model reasoning and token statistics are inside those details. A draft
is labeled as model output; the program's actual output remains alongside it.
Providers that return complete responses still show call progress, then their
complete step when it arrives.

Structured results appear as summaries, labeled facts, counts, lists, and tables.
Large collections reveal more rows on demand; nested details stay collapsed until
opened. Inputs, expected results, and trace corrections use field controls,
including a value-kind chooser for open types. **Import data** loads a data file
into those controls; explicit copy and download actions preserve the original
data. Partial structured output shows a receiving status until it can be read.

Open sections and typed input stay in place during updates. Scroll back through
program output without being pulled to the bottom; **Follow output** resumes
following it. **Pause updates** freezes the execution display while the program
keeps running and **Resume updates** catches up. **Stop** stops the actual program.
If the dashboard loses contact, it shows a reconnecting status and resumes from
its last event offset. Completed runs retain the same expandable execution view.

To create your own, in an empty directory outside the clone:

```sh
natlang init my-program
cd my-program
natlang check                                     # the program, without a model
natlang run                                       # plan the bundled messages.json
natlang call route.nl '{"from":"a@b","subject":"Invoice","body":"Can you resend it?"}'
natlang dev
```

A new program is an inbox planner: `types.ts` (the data, with `Untrusted<string>` on the message body and an
`Is<string, "...">` reply), `route.nl` (a typed decision, `readout: decision`), `main.ts` (maps `route` over the
messages with `decide(route, message)` and drafts replies with an inline `nl<Reply>`; `main` is the run target),
`messages.json` (the sample input), `natlang.json` (its `main` target, whose `messages` argument takes your own
messages as JSON), `examples.json` (the `route.nl` cases), `README.md`, `AGENTS.md` and `CLAUDE.md` for coding agents,
`tsconfig.json`, `.gitignore` and `package.json`. The bundled messages need no reply, so the first run is three scored decisions; a message of your own that asks
something (`natlang run . -- '[{...}]'`) also gets a drafted reply. Its latency depends on the selected executor,
settings and hardware.
`natlang init DIR --template classifier` writes the one-function program instead (`answer.nl` with its sample input
as the target's default). Edit any file while `dev` runs; it stops the previous run
before starting a replacement and ignores generated files. Ctrl+C stops both
the watcher and its current run. Successive runs reuse the loaded local model
(see "One loaded model for every run").

`natlang check` checks the source without a model. `natlang test` runs real
calls for the `{ function, inputs, expected }` cases in `examples.json` and
compares outputs exactly. A mismatch prints expected and received values and
exits with code 1; an unavailable model exits with 3 and names the next step (see below). From a dashboard function form, enter an expected
result using its typed controls and choose **Save test**, then **Run tests**.
Changing an existing input's expectation replaces that test. Tests measure the selected model;
they do not establish correctness on unseen inputs.

Programs use their declared model or the machine default, with command-line
and environment overrides taking precedence. `natlang doctor` now distinguishes
configuration from connection checks: an external model catalog must respond
successfully, while provider credentials and local files are checked without
an inference request. **Models → Test** executes a real request.

## Model setup

Choose an ordinary executor for text and tool calls and an existing decision model for finite judgments.
A generic executor names its scoring profile with `decisionModel`; a model with its own supported scorer can fill
both roles. See the [complete configuration example](../NATIVE_PACKAGES.md#a-separate-decision-model) for an
external executor plus a CPU decision service. Missing or unsupported scoring raises `decision-model-required`.
A returned probability is a model score; evaluate its accuracy and calibrate thresholds on independent examples.

With no profile selected, the managed local option is the stock instruction model `LiquidAI/LFM3-1.7B` (Q8_0, 1.8 GB)
on natlang's llama.cpp server, which provides scoring as well as generation:

```sh
natlang setup --yes     # natlang's llama.cpp build (natlang-b12092) and the model, verified by SHA-256
natlang doctor          # inspect configuration and availability; not a model-quality evaluation
```

Other choices are model profiles in `~/.config/natlang/config.json`, edited by hand or on the dashboard's Models page:

| Profile | Example |
|---|---|
| Another stock quantization | `{ "local": { "stock": "lfm3-1.7b-q4_k_m" } }` (Q4_K_M, Q5_K_M, Q6_K, Q8_0, BF16) |
| A GGUF of your own | `{ "local": { "modelPath": "/models/x.gguf" } }` (served with the template it carries) |
| A GPU build of llama.cpp | `{ "local": { "server": "/opt/llama.cpp/build/bin/llama-server" } }` |
| An API provider | `{ "provider": "anthropic", "model": "MODEL_ID", "decisionModel": "cpu-decisions" }` (configure the referenced scoring profile) |
| An OpenAI-compatible server | `{ "endpoint": "http://127.0.0.1:8080", "model": "m", "apiKeyEnv": "MY_KEY", "decisionModel": "cpu-decisions" }` (configure the referenced scoring profile) |

`--profile NAME`, `--provider ID --model ID`, `NATLANG_PROFILE`, `NATLANG_SERVER` and `NATLANG_PROVIDER` select one
for a single command.

A local profile's `request` refines the stock model's serving settings (greedy decoding, reasoning kept in the
history) field by field. On the managed stock generation path, `"request": { "thinking_budget_tokens": 256 }` caps
each turn's reasoning (0 turns it off); the dashboard's profile editor sets it as **Thinking**. Unlimited is the
default. Measure the effect of this setting on your workflow. A separately configured decision model has its own
settings; a score-only CPU service makes finite decisions without generating reasoning.

## Running

```sh
natlang run examples/triage                       # an application (natlang.json target)
natlang call examples/triage/classify.nl "My printer is on fire" "technical, billing or spam"   # arguments in parameter order
natlang call examples/triage/classify.nl --inputs inputs.json
natlang ask "Summarize the input in one sentence." < notes.txt
```

While calls run, a terminal shows one status line: the function, its turn, prompt, cached and generated tokens, and
the elapsed time (`--progress line` prints a line every 15 seconds instead, `--progress off` nothing). A call that
fails is always reported, even when the program catches the error. A call whose model repeats the same failing action
four times in a row ends as `model_incomplete: repeated_failed_action` rather than running on without end.

`natlang call` prints the result on stdout (with `--json`, the bare result JSON) and the call's ID on stderr:
`natlang: call CALL_ID (natlang traces show CALL_ID)`. `natlang traces show CALL_ID` shows its inputs, turns, code and
output; `natlang traces fix CALL_ID --expected JSON` saves the right answer as an example in the program's
`examples.json`, which `natlang test` then checks. A unique prefix of a call ID is enough, and `natlang traces list`
inside a program lists that program's calls (`--all` for the whole machine).

`check`, `call`, `test` and `run` exit with 0 on success, 1 when the program is wrong (diagnostics, failed examples, a
call that failed for model-work reasons), 2 on a usage error (bad flags, arguments or paths) and 3 when the model or
runtime is unavailable (not installed, endpoint unreachable, missing credentials). `natlang check --json` prints
`{ ok, diagnostics: [{ file, line, column, code, message, hint? }], functions: [{ source, signature }] }` (the full
manifest with `--manifest`); with `--json`, `natlang test` gives each result its `call_id`, and a model that is
unavailable is `{ ok: false, error: { kind: "model-unavailable", message, next } }`.

Additional review, profiling, and run-driven improvement commands:

- `natlang check --idiom` (or `--idiom-strict`): runs the model-backed idiom reviewer (`applications/idiom-reviewer`) on
  `.nl` files, reporting `idiom-review-*` warnings (mechanism in prose, guard-for-type, redundant steps, prose
  interpreters, cue-word rules, and external text typed as trusted); `--idiom-strict` turns findings with confidence
  `>= 0.8` into errors.
- `natlang profile [DIR]`: aggregates the call store per function (calls, p50 latency, average tokens, compiled crisp
  share, decision confidence p10/p50, escalation rate, failure classes) and reports the recommended next optimization.
- `natlang improve DIR --model MODEL`: diagnoses failures, escalations, disagreements, postcondition repairs, and fixed
  traces from the call store, rewrites only `.nl` instructions (keeping front matter byte-identical), gates on
  deterministic `support`/`dev`/`confirmation` splits, and installs with a rollback record (`--proposal FILE` checks a
  manual patch; `natlang improve adopt-call CALL_ID` checks and installs a single call's `edit_code` fix).

## A compiled program carries its model and a warm start

A program states what it runs on in `natlang.json`. This example uses the managed stock model and its scorer;
external executors can instead name a profile with its configured decision model:

```json
{
  "model": { "stock": "lfm3-1.7b-q8_0" },
  "warmup": [
    { "name": "outage ticket", "function": "classify.nl",
      "inputs": { "ticket": "Checkout fails with a 500 error for every customer.", "rubric": "billing: ...; technical: ..." } }
  ]
}
```

`model` takes a profile name, a stock model, a provider and model, or an endpoint, with `request`, `contextTokens` and
`parallel`; the command's own selection still wins. `natlang build` writes `.natlang/build/natlang.lock.json`: the
model (stock release pinned by repository revision and SHA-256, or the profile), the llama.cpp build, the active tuning
release and base checkpoint, and the program's functions.

`natlang build --warm` is the ahead-of-time tracing run. Each `warmup` call runs on that model, with its traces kept
under `.natlang/build/warm/traces` and in the call store; the lock records each call's outcome, time and tokens.

For the managed LFM3 generation path, the warm start matters because calls open with the same long system prompt and tool list (about 4,300 LFM3
tokens), and llama.cpp cannot reuse a hybrid model's cached prefix in the ordinary way: it restores LFM3's recurrent
and sliding-window state only from a checkpoint at least 256 tokens before the point where two prompts differ, and it
creates none there. Without help each call prefills the whole opening again, minutes on a CPU. The managed server
therefore prefills each distinct opening once, saves that slot state (whose checkpoints are early enough) in the machine
cache (`warm-prefixes/`, keyed by the exact opening, model file, llama.cpp build and slot layout, since a slot state
restores only into a server with the same slots; the 24 most recent are kept), and
restores it into every slot before the first call that sends it. Later calls in a warm slot keep reusing it, and later
runs start warm. The warm build fills this cache ahead of time and lists the openings in the lock. Measured on four CPU
cores with Q4_K_M, a first call reused 2,923 of its 3,439 opening tokens after a 0.07 s restore.

The system prompt and tool list are the same for every call except the last tool, `return_result`, whose value schema
is the function's return type; the paragraphs that concern one call (its guidance, its own code, its folder) come after
its signature in its first message. A new opening is therefore built on a shared base, the opening without its last
tool line, saved once (`*.base.slot`) and restored for every opening: a function with a new return type prefills about
300 tokens instead of 4,500 (3 s instead of 120 s on a loaded 16-core CPU). `natlang setup` prepares the base
and one function's opening (the classifier template's `answer.nl`) while it sets up the model, so the first `natlang run` after
`natlang init` starts warm. `NATLANG_WARM_PREFIXES=off` turns warming off; states are not used while tuned LoRA
adapters or native states are loaded.

## One loaded model for every run

The managed server sizes its slots from the model's measured context memory (LFM3 1.7B: about 12.5 KiB per token, so
the default 4 GiB budget holds 8 slots of 32,768 tokens). Every natlang process on the machine shares one server per
model file, llama.cpp build, chat template and configured server settings: the first run that needs it starts it under a
small detached supervisor, later runs (dev reruns, `natlang test`, other terminals, evals, the dashboard) use it with
no load time, its warm slots and one copy of the model in memory, and runs warm openings on it only while all its slots
are idle. A run whose server goes away (stopped, or ended with the service unit of the process that started it) joins or
starts the next one at its next turn. Each run holds a lease while it uses the server; the supervisor stops the server after
`NATLANG_SHARED_SERVER_IDLE_S` seconds (default 300) with no lease and idle slots. The slot count is the first run's
unless the profile fixes it (`local.parallel`). The records are under the state directory (`model-servers/`, with each
server's log), or under `NATLANG_SHARED_SERVER_STATE` when it is set: a run that moves its state elsewhere sets it to
the machine's state directory (a checkout's development CLI does), since processes that read different records load the
model twice. The dashboard's **Loaded models** lists the servers and how many processes use each; **Keep loaded**
holds a lease from the dashboard, and **Stop now** stops a server. Runs with tuned LoRA adapters or native states
(a release's exports, loaded at server start) share a server with runs of the same adapters and states, compared by
artifact ID and file; such a server stops at most 30 s after its last run, since the next release brings new ones.
`NATLANG_SHARED_SERVER=off` gives a run its own server that stops with it. `natlang serve --profile NAME` holds a
lease from a terminal or a service, so the server stays loaded until the command stops. Under a service manager (systemd
units, a memory ledger) a server belongs to the unit of the run that started it and stops with that unit: run
`natlang serve` as its own service and give the programs `NATLANG_SHARED_SERVER=attach`, which uses only a running
shared server and fails, naming `natlang serve`, when none runs. Sharing never
changes what a run computes, only its wall time, since runs on one server share its slots.

## llama.cpp

The managed runtime is a release of natlang's llama.cpp fork
[managed llama.cpp runtime](https://github.com/werg/llama.cpp-neuralese), currently natlang-b12092 (llama.cpp 0.8.0):
prebuilt CPU builds for Linux and Windows (x64, arm64) and Metal builds for macOS, checked by SHA-256. The release also
carries the Vulkan, ROCm and Windows CUDA builds that Vibestudio's local-models engine installs; natlang's pin selects
the CPU or Metal archive of each platform from the release manifest's `os`, `arch` and `backends`. The fork adds
decision scoring, guided generation (whose reasoning streams live), and backend sampling. It also contains experimental
native-state and training-capture extensions; their presence does not establish trained-model readiness.
Ordinary text programs can use another server; decision functions require its scoring capability or a separately
configured `decisionModel`. Missing scoring is an error. CPU decision checkpoints served through upstream llama.cpp's
`/v1/systemone` use an endpoint profile with `decisionProtocol: 'systemone'` (see [configuration](../NATIVE_PACKAGES.md#a-separate-decision-model)). Its `natlang-runtime` workflow publishes a release and
`node scripts/update_llama_runtime.mjs --fork natlang-bNNNN` pins it. For a GPU, or a fork commit newer than the
release, `natlang runtime build` compiles the commit this natlang pins (`ts-host/src/llama/fork-source.ts`; it needs
git, cmake and a C++ compiler, and uses CUDA when it finds `nvcc` on PATH, under `CUDA_HOME` or `CUDA_PATH`, or in
`/usr/local/cuda`; `--cuda` requires it) into the runtime directory, and managed sessions prefer that build from then on;
the System page has the same button and says which build runs. On a Linux machine with an NVIDIA GPU, starting or
installing a server that lists no GPU device prints a notice naming the binary: the model is running on the CPU. Run
`natlang runtime build` (with the CUDA toolkit installed) or point `NATLANG_LLAMA_SERVER` at a CUDA build. `NATLANG_LLAMA_SERVER`
(or a profile's `local.server`) still selects any other binary.

## The dashboard

```sh
natlang dashboard --open          # http://127.0.0.1:8780, for the programs under the current directory
natlang dashboard --root ~/work --port 9000
```

It binds to loopback; the printed URL carries a session token that every request must present. Pages:

- **Overview**: the selected model, runtime, call store and machine; the kept-loaded model; recent runs; the busiest
  functions.
- **Programs**: every `natlang.json` under the root. Create or open programs. Run a target with typed inputs when declared,
  restoring the last successful inputs and profile. Edit `.nl` source (concurrent disk changes are detected), save expected
  results as tests, and call any `.nl` function
  from a form generated from its signature, build or build warm, and see the lock and warm-up results.
- **Runs**: every run, call, ask, build, setup, tuning and specializer job, live: the tree of calls, each turn's
  reasoning, code and failures, token counts, the program's output with an input box for interactive programs, and the
  log. Jobs are ordinary CLI processes; their records stay under the state directory (`dashboard/jobs/`).
- **Traces**: the machine's call records with filters; a call's inputs, output, evals, service calls, child calls,
  annotations and full event trace; mark it good, bad, or fix it with the expected result (adds a tuning example).
- **Playground**: one `natlang ask` with an instruction, input, result type and profile; **Save as program** preserves
  instructions, input and return type in a runnable project.
- **Models**: profiles (local stock model, API provider with its key, OpenAI-compatible server), the default profile,
  stock model downloads with progress, and a one-click test of each profile.
- **System**: the llama.cpp runtime (upstream or natlang's fork) and its installation, call-store specialization mode,
  the saved warm prompt openings, paths.

### Embedding the dashboard pages

Each page is a module under `ts-host/dashboard/pages/` that draws into an element it is given and returns the function
that disposes everything it started (timers, listeners, dialogs, run watchers); `app.js` is only the standalone shell
(rail, hash router, token from the page) around them. A host mounts the same pages with its own data and navigation:

```js
import { availablePages, httpDashboardApi, httpRunHost, inProcessRunHost } from './dashboard/pages.js';
const host = { api, runs, navigate: route => router.go(route), toast: (text, isError) => notify(text, isError) };
const page = availablePages(host).find(item => item.id === 'runs');
const dispose = page.mount(element, { ...host, arg: runId });   // dispose() when the host navigates away
```

- `api` is a `DashboardApi` (`dashboard/types.d.ts`): groups `status`, `models`, `programs`, `traces`, `system` and `jobs`, each
  a set of named async methods. `httpDashboardApi({ baseUrl, token })` is the implementation for natlang's own dashboard
  server. A host may supply a subset; `availablePages` offers only pages whose groups (and `runs`) are present, so a host can
  leave out `models` (provider sign-in and keys stay in the host's own settings) or `traces`.
- `runs` is a `RunHost`: `start(spec)`, `watch(id, observer)`, `list()`, `subscribe(listener)`, `stop`, `remove`, `input`, and
  `kinds`, the run kinds it starts (`run`, `call`, `ask`, `test`, `build`, `setup`, `runtime-build`, `tune`, `specialize`);
  pages offer only buttons for those. `httpRunHost(api)` follows the server's CLI-subprocess jobs by output offsets;
  `inProcessRunHost(runtime, executors)` runs each spec as `runtime.run(() => executors[kind](spec, io), { onLive, signal })`
  and delivers the runtime's live events and the executor's output the same way, so the Runs page cannot tell them apart.
- `navigate(route)` receives `page` or `page-ARG` (a program directory, a run id, `call-ID` for a trace) and must mount
  that page again, even when it is the current one. `href(route)` (default `#route`) builds the links pages show.
- `style.css` applies only under a `.nl-dash` root (a mounted page makes its element one when no ancestor is) and sits in
  the `natlang` cascade layer, so a host's own unlayered rules win and the dashboard's never reach the host. Theme it by
  overriding the custom properties on `.nl-dash`.

`npm run test:dashboard-embed` (in `ts-host`) mounts every page into a bare element with fixtures and an in-process run host,
checks that disposing leaves no interval, pending timer, document listener, run watcher or dialog, and that a host without
a capability is not offered the pages that need it.

## Experimental research checkpoints

`natlang setup --native SOURCE` prepares checkpoint profiles and exports for research use; see
[native model tooling and evidence](NATIVE_MODELS.md). Neuralese model training remains experimental. Runtime support,
a saved checkpoint, or a successful export is not a qualification result for repeatable automation.
