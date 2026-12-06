# NatLang

**A typed recursive language model framework for semantic computing in JavaScript and TypeScript.**

NatLang makes every prompt a natural-language lambda: a function with arguments, a return type and instructions as
its body. Inspired by functional programming, it lets you compose semantic operations with ordinary code, pass
functions around, bind arguments and reuse the resulting program across many inputs.

A small decision model can choose among a finite set of answers. NatLang extends that programming model to functions
that can execute JavaScript, inspect data and call other natural-language functions before returning a typed result.
A callable function can therefore be a single judgment, a reusable transformation or a small agent with its own
helpers. TypeScript holds the exact computation and the workflow; models carry out its semantic steps.

Bring ordinary local or hosted models. Finite decisions require an existing real decision model, either the
executor's supported scorer or a separately configured scorer. Missing or unsupported scoring is an error.

## Every prompt is a function

With NatLang's TypeScript compiler, semantic operations look like this:

```ts
// src/brief.ts — compile with natlang build before importing it into a host.
import { nl } from '@natlang/node';

const summarize = nl<(text: string) => string>`Summarize text in one sentence.`;
const combine = nl<(summaries: string[]) => string>`
  Combine summaries into a short briefing. Group related points and preserve disagreements.
`;

export async function brief(documents: string[]): Promise<string> {
  const summaries = await Promise.all(documents.map(document => summarize(document)));
  return combine(summaries);
}
```

Each `nl` expression creates an asynchronous function. Its type states the interface; its body describes the
semantic work. The compiler plans arguments, return types and captured variables before execution. The runtime
checks returned values and records each invocation, including code execution and child calls.

The functional programming inspiration is practical:

- **Composition:** combine ordinary functions and semantic functions with the same calls, arrays and records.
- **Higher-order functions:** pass semantic functions to other functions; `.partial(...)` binds initial arguments,
  `.in(context)` binds a callable context, and `.on({ model })` selects another configured model.
- **Typed boundaries:** use unions and records for decisions, `Untrusted<T>` for outside data, and `Is<T, P>` for
  properties checked by the runtime. Type checks establish shape; model judgments still need evaluation.
- **Reusable operations:** the standard library provides semantic mapping, filtering, ranking, merging, repair and
  escalation. Exact loops and data handling stay in JavaScript or TypeScript.

A named `.nl` function uses the same model: a typed signature followed by prose. Its companion folder declares
which semantic and exact helpers it can call. An executing lambda can generate code and invoke those helpers;
the host exposes outside capabilities as typed services. These calls compose into a program you can inspect,
test and run again.

## How this relates to RLMs

[Recursive Language Models, by Zhang, Kraska and Khattab](https://arxiv.org/abs/2512.24601), treat input context as
data in an execution environment. A model writes code to inspect and decompose that data and invoke further model
calls. The authors' [reference implementation](https://github.com/alexzhang13/rlm) supplies a Python REPL and
programmatic LM and RLM subcalls.

NatLang applies that control pattern to a typed programming interface:

| Aspect | Reference RLM design | NatLang |
|---|---|---|
| Unit of work | A completion over an instruction and context | A natural-language function with typed arguments and a typed result |
| Execution | Python REPL with programmatic model subcalls | JavaScript evaluation with typed callable helpers and host services |
| Composition | The model constructs a decomposition while solving a request | Authored JS/TS composition and model-directed helper calls share one function interface |
| Main focus | Processing context through code and recursive calls | Reusable semantic computation and repeatable automation inside applications |

“Typed RLM” describes this design relationship. NatLang has its own compiler, runtime and rules for call structure
and termination. The RLM paper's long-context and quality results are evidence for that evaluated system; NatLang's
models and workflows require their own measurements.

[DSPy](https://dspy.ai/) is also a relevant comparison: its Python framework offers typed modules,
[an RLM](https://dspy.ai/current/diving-deeper/rlm/) and
[optimization of program structure](https://dspy.ai/current/diving-deeper/flex/). NatLang emphasizes
natural-language lambdas embedded directly in JS/TS and a strict contract for score-backed finite decisions.
The [benchmark guide](docs/HARNESS_BENCHMARKS.md) separates these architectural and decision-model comparisons.

[JAZ](https://github.com/jaz-lang/jaz) explores a closely related language primitive: `invoke` asks a model to
provide a function's implementation at call time, with inputs and interaction history available as Python
variables and recursive calls available from code. These projects make useful comparisons for semantic
programming; the [benchmark guide](docs/HARNESS_BENCHMARKS.md) records their different evaluation settings.

## Install

The examples below target current `main`. Build the checkout once with Node.js 22.13 or newer:

```sh
git clone https://github.com/werg/natlang.git
cd natlang
scripts/setup_dev.sh --node-only
```

This builds the Node package and installs the checkout's `natlang` command. It prepares no model weights.
Follow the installer's `PATH` instruction if the command is not already available.

You can run the JavaScript example below directly from this checkout, where npm's workspace resolves `@natlang/node`.
To embed the built package in an existing application, run this from that application's directory, replacing the
path with your checkout:

```sh
npm install /absolute/path/to/natlang/npm-packages/node
```

This source-install path includes the current decision-model APIs. See [package distribution](NATIVE_PACKAGES.md)
for packaged releases and [development setup](DEV_SETUP.md) for contributing to the runtime. On a machine shared
with training or serving, follow its [memory-ledger setup](DEV_SETUP.md#shared-training-hosts) for builds and checks.

## Embed a callable agent in plain JavaScript

`defineNatlang` constructs a function from `.nl` source at runtime. It works in ordinary JavaScript without a
NatLang compiler step. The example uses an executor for the summary and a separate decision service for routing.
Both endpoints must already be running, and the model names must match their configured aliases:

```sh
export EXECUTOR_URL="http://127.0.0.1:8081"
export EXECUTOR_MODEL="your-executor"
export DECISION_URL="http://127.0.0.1:8082"
export DECISION_MODEL="cpu-decisions"
```

Save this as `agent.mjs` in the checkout or your application:

```js
import {
  createNatlangRuntime, defineNatlang, decide,
  openAICompatibleModelTurn, systemOneDecisionScorer,
} from '@natlang/node';

const route = defineNatlang(`---
args: { ticket: string }
returns: "billing" | "technical"
readout: decision
---
Choose billing for payment or invoice questions and technical for product failures.
`, { name: 'route' });

const summarize = defineNatlang(`---
args: { ticket: string }
returns: string
---
Summarize ticket in one sentence, preserving the customer's main problem.
`, { name: 'summarize' });

const runtime = createNatlangRuntime({
  model: openAICompatibleModelTurn({
    endpoint: process.env.EXECUTOR_URL,
    model: process.env.EXECUTOR_MODEL,
    apiKey: process.env.EXECUTOR_API_KEY,
  }),
  decisionModel: {
    id: 'cpu-decisions-v1',
    contextTokens: 8192,
    decide: systemOneDecisionScorer({
      endpoint: process.env.DECISION_URL,
      model: process.env.DECISION_MODEL,
      apiKey: process.env.DECISION_API_KEY,
    }),
  },
});

export async function supportAgent(ticket) {
  const routing = await decide(route, ticket);
  return {
    team: routing.value,
    probabilities: routing.probabilities,
    summary: await summarize(ticket),
  };
}

try {
  console.log(await runtime.run(() => supportAgent('I was billed twice for one order.')));
} finally {
  runtime.close();
}
```

```sh
node agent.mjs
```

Your application calls `supportAgent` inside `runtime.run(...)`; nested NatLang calls inherit that task. The result
is an ordinary JavaScript object. `decide` receives the actual finite NatLang function and returns its real option
scores. Call the orchestration function normally; its result can combine several independently scored decisions.

The decision endpoint in this example uses `POST /v1/systemone`, supported by CPU-capable decision checkpoints such
as [LiquidAI/d1-2B-GGUF](https://huggingface.co/LiquidAI/d1-2B-GGUF) on a compatible upstream llama.cpp server. Set
`contextTokens` to the service's actual configured capacity. This code does not install or start either service.
The [practical setup guide](docs/GETTING_STARTED.md#2-choose-the-model-roles) includes a CPU server launch, connection checks, profiles and troubleshooting.
A compatible scoring model can also use NatLang's native scoring API or prompt log-probabilities; see
[decision-model configuration](NATIVE_PACKAGES.md#a-separate-decision-model). Probabilities and escalation thresholds
need evaluation and calibration on independent examples for the intended workflow.

## Use inline lambdas in TypeScript

The `src/brief.ts` example above is compiler syntax. Compile it with `natlang build` or the programmatic
`buildProject` API; plain `tsc`, `tsx` or Node's TypeScript stripping does not lower `nl` expressions.

In an ESM application (`"type": "module"` in `package.json`), a minimal `tsconfig.json` for that example is:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "skipLibCheck": true,
    "rootDir": "src",
    "outDir": "dist"
  },
  "include": ["src/**/*.ts"]
}
```

```sh
natlang build . --out dist
```

Then use the compiled function from the same configured JavaScript host:

```js
import { brief } from './dist/brief.js';

const report = await runtime.run(() => brief(documents));
```

For an inline finite lambda used with `decide`, enable `decisionReadout: 'finite-returns'` in the executor's model
configuration and retain the configured decision scorer. A union return type alone does not declare a scored
readout. The [setup guide](docs/GETTING_STARTED.md#inline-typescript-lambdas) shows the configuration; named `.nl`
functions can opt in with `readout: decision`.

For larger functions, keep the instructions in `.nl` files and load them with `loadNatlang`, or import them from
compiled TypeScript. The [runtime guide](ts-host/README.md) covers callable contexts, services and embedding APIs.

## Run and improve a repeatable workflow

The CLI supplies a program scaffold, source checking, saved examples and run inspection. Configure the executor and
decision model before running; the [complete profile example](NATIVE_PACKAGES.md#a-separate-decision-model) pairs
an ordinary endpoint with a CPU scorer. `natlang setup` is another option: it prepares the managed stock local
model and its supported scorer.

```sh
natlang init my-program
cd my-program
natlang check
natlang run
natlang test
natlang dev
```

The starter routes inbox messages with a typed decision and drafts replies where needed. It separates the workflow
in `main.ts`, instructions in `route.nl`, input in `messages.json`, and expected decisions in `examples.json`.
`natlang check` checks source without inference; `run` and `test` use the configured models.

Every model call is recorded. For a wrong routing result in the starter, inspect the call, save an expected
answer and rerun the program's cases:

```sh
natlang traces show CALL_ID
natlang traces fix CALL_ID --expected '"reply"'
natlang test
```

For systematic improvement, [evaluation and adaptation](docs/ADAPTATION.md) provide suites, prompt/program
optimization, separate development and confirmation data, usage accounting and rollback. Repeated automation
should be measured on new instances of the workflow, with authoring cost and execution cost recorded separately.
Passing saved cases establishes those results; it does not establish accuracy on unseen inputs.

## Current evaluation

We completed [comparisons of stock LFM3, base Inkling and a retained trained Inkling sampler](docs/CONTRACTNLI_V2_RESULTS.md)
with direct generation, official smolagents and RLM, flat scoring, and NatLang workflows. The
[registered author-to-LFM confirmation](docs/CONTRACTNLI_CONFIRMATION_RESULTS.md) found **2/104 exact successes for both
NatLang and its matched flat control**, with no demonstrated exact-success lift. A separate complete-input follow-up
restored valid outputs from 7/8 to 8/8 documents while exact success remained 0/8. The [full report and diagnostic
chart](docs/CONTRACTNLI_V2_RESULTS.md#development-overview) retain failures, costs and protocol limits; these results
are evidence for improving the implementation, not a general automation-readiness claim.

## Read next

| Guide or example | What it covers |
|---|---|
| [Getting started with your own models](docs/GETTING_STARTED.md) | Installation, CPU scorer, JS/TS embedding, profiles, services and troubleshooting |
| [Running programs](docs/RUNNING_PROGRAMS.md) | Model roles, profiles, execution, traces and the dashboard |
| [Packages and model configuration](NATIVE_PACKAGES.md) | Embedding APIs, providers, independent decision models and distribution |
| [Language specification](spec/SPEC.md) | Functions, captures, callable folders, iteration, services and model tools |
| [TypeScript runtime](ts-host/README.md) | Compiler integration, contexts and host APIs |
| [Evaluation and adaptation](docs/ADAPTATION.md) | Evaluation suites, GEPA/reflection, confirmation and deployment |
| [Harness benchmarks](docs/HARNESS_BENCHMARKS.md) and [measured results](docs/CONTRACTNLI_V2_RESULTS.md) | External suites, real harness comparisons, authoring costs, failures and current limits |
| [Authoring skills](skills/README.md) | Guidance for coding agents; install with `natlang skills install` |
| [Triage](examples/triage/) | Scored labels, escalation, exact counts and a refined summary |
| [Review](examples/review/) | Semantic and exact helper functions in one callable folder |
| [Semantic ETL](applications/semantic-etl/) | Reuse a verified transform across many rows; semantic work at schema changes |
| [Runbook engine](applications/runbook-engine/) | Repeated operational workflows with exact dependency execution |

## Experimental research

Repository-trained checkpoints and native-state research remain experimental. A checkpoint, export or serving
endpoint is not evidence that a model is ready for an automation workflow. [Checkpoint tooling and evidence](docs/NATIVE_MODELS.md),
[research operations](docs/RESEARCH_OPERATIONS.md) and [research plans](plans/README.md) document that work.
