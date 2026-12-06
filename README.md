# NatLang

**A typed recursive language model framework for semantic computing in JavaScript and TypeScript.**

NatLang makes every prompt a natural-language lambda: a function with typed arguments, a typed return value, and plain-language instructions as its body. TypeScript holds the exact computation, data structures, and control flow; models carry out the semantic steps. You compose semantic functions with ordinary code, pass them around, bind arguments, and reuse the resulting program across any number of inputs.

Bring any ordinary local or hosted chat model — OpenAI, Anthropic, Google, or a local OpenAI-compatible server — or let `natlang setup` prepare a small managed local model for you. Everything works out of the box with a single model.

Read [**natlang, explained**](https://werg.github.io/natlang/) for an illustrated, interactive introduction in eight chapters (source in [`website/`](website/)).

## Every prompt is a function

With NatLang's TypeScript compiler, inline semantic functions look like this:

```ts
// src/brief.ts — compile with `natlang build` before importing into a host.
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

Each `nl` expression creates an async function. The compiler plans its arguments, return type, and captured variables before the model runs; the runtime checks every returned value and records a trace of each call.

Named `.nl` functions give you the same contract in standalone files, paired with typed boundaries (`Untrusted<T>`, `Is<T, P>`) and standard-library combinators like `escalate` and `semanticRepair`:

<!-- from: examples/triage/classify.nl -->
```yaml
---
description: Label one ticket using the rubric.
args:
  ticket: Untrusted<string>
  rubric: string
returns: Label
readout: decision
---
Pick the label from rubric that fits ticket.
```

<!-- from: examples/triage/types.ts -->
```ts
export type Label = "billing" | "technical" | "spam";
/** What the report says about the urgent tickets. */
export type Summary = Is<string, "one paragraph that names the most severe problem first">;
```

<!-- from: examples/triage/triage.ts -->
```ts
import { nl } from '@natlang/node';
import { escalate, semanticRepair } from '@natlang/node/std';
import classify from './classify.nl';
import isUrgent from './is_urgent.nl';

export async function triage(tickets: Untrusted<string>[], rubric: string): Promise<Report> {
  // Only tickets the local model is unsure of go to the stronger model.
  const classifyTicket = escalate(classify, { to: 'teacher', floor: 0.8 });
  const labels = (await Promise.all(tickets.map(ticket => classifyTicket(ticket, rubric)))).map(r => r.value);
  const real = tickets.filter((_, i) => labels[i] !== 'spam');
  const flags = await Promise.all(real.map(ticket => isUrgent(ticket)));
  const urgent = real.filter((_, i) => flags[i]);
  const by_label: Record<string, number> = {};
  for (const label of labels) by_label[label] = (by_label[label] ?? 0) + 1;
  return { urgent: urgent.length, by_label, summary: urgent.length ? await summarize(urgent) : 'Nothing urgent today.' };
}
```

In [`examples/triage`](examples/triage/):

- **Typed boundaries:** external ticket text is `Untrusted<string>` (always fenced as data, never interpolated into instructions), and `Summary` uses `Is<string, "...">` so the runtime checks every draft against the property before returning.
- **Composition & higher-order functions:** mix ordinary code and semantic functions with arrays, promises, and records; bind arguments with `.partial(...)`, scope helpers with `.in(context)`, or route calls with `.on({ model })`.
- **Standard library:** `@natlang/node/std` supplies `escalate`, `semanticRepair`, `semanticFilter`, `semanticRank`, `semanticMerge`, and `proposeAndVerify`, while exact loops and bookkeeping stay in TypeScript.
- **Scoped helpers & services:** a named `.nl` function can call only the helpers in its companion folder; host capabilities are exposed as typed services.

## Get started in 60 seconds

### Install

NatLang requires Node.js 22.13 or newer. Install the `natlang` CLI:

```sh
curl -fsSL https://raw.githubusercontent.com/werg/natlang/main/scripts/install.sh | sh
```

The script installs `@natlang/node` and `@natlang/cli` from the latest release into your global npm prefix (or `~/.local` if that is not writable) and prints a `PATH` export if needed. `natlang doctor` verifies the installation.

To run the repository's full examples and applications or work from `main`, install from a clone instead:

```sh
git clone https://github.com/werg/natlang.git && cd natlang
scripts/setup_dev.sh --node-only
```

### Run your first program

Create a starter project and run it with either the managed local model or any hosted/local model you already have:

```sh
natlang init my-program && cd my-program
natlang check                          # type-check without calling a model
natlang setup                          # optional: download the managed local stock model once
natlang run                            # run on the bundled messages.json
natlang test                           # run the saved route.nl cases
natlang dev                            # rerun automatically on edits
```

Prefer your own model instead of `natlang setup`? Pass `--provider` and `--model` (for example OpenAI, Anthropic, or Google), connect a provider in `natlang dashboard --open`, or point a profile at any local OpenAI-compatible server. Ordinary `nl` functions, `readout: decision`, `Is<T, P>` refinements, and `escalate()` all work out of the box with a single chat model.

The starter scaffolds a complete inbox planner (`main.ts`, `route.nl`, `types.ts`, `messages.json`, and `examples.json`). Every call is recorded with an ID so you can inspect traces, lock in corrections as test cases, and iterate:

```sh
natlang traces show CALL_ID
natlang traces fix CALL_ID --expected '"reply"'
natlang test
```

See [Evaluation and adaptation](docs/ADAPTATION.md) for systematic evaluation suites, prompt optimization, and rollback.

## Embed in plain JavaScript or TypeScript

### Plain JavaScript (`defineNatlang`)

`defineNatlang` creates a typed NatLang function at runtime with no compiler step. Start with a single OpenAI-compatible or hosted model:

```js
import {
  createNatlangRuntime, defineNatlang, openAICompatibleModelTurn,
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
    endpoint: process.env.OPENAI_BASE_URL ?? 'https://api.openai.com',
    model: process.env.OPENAI_MODEL ?? 'gpt-4o-mini',
    apiKey: process.env.OPENAI_API_KEY,
  }),
});

export async function supportAgent(ticket) {
  const [team, summary] = await Promise.all([route(ticket), summarize(ticket)]);
  return { team, summary };
}

try {
  console.log(await runtime.run(() => supportAgent('I was billed twice for one order.')));
} finally {
  runtime.close();
}
```

Calls inside `runtime.run(...)` inherit the active task and return ordinary JavaScript values.

### Optional: scored probabilities with a CPU decision model

When you explicitly call `decide(route, ticket)` to inspect option probabilities (`{ value, probabilities, confidence }`), NatLang uses a real decision scorer — either a scoring-capable executor (such as the local model installed by `natlang setup`) or an optional lightweight CPU decision model like [LiquidAI/d1-2B-GGUF](https://huggingface.co/LiquidAI/d1-2B-GGUF) running on upstream `llama.cpp`:

```js
import { decide, systemOneDecisionScorer } from '@natlang/node';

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
      endpoint: 'http://127.0.0.1:8082',
      model: 'cpu-decisions',
    }),
  },
});

const routing = await runtime.run(() => decide(route, 'I was billed twice for one order.'));
// { value: 'billing', probabilities: [...], confidence: 0.94, scored: true }
```

The [getting started guide](docs/GETTING_STARTED.md) walks through single-model setup, launching the optional CPU decision scorer, CLI profiles, and host services.

### Inline TypeScript lambdas

Inline `nl` expressions (like `src/brief.ts` at the top) are lowered by `natlang build` (or the programmatic `buildProject` API) rather than plain `tsc` or `tsx`. In an ESM project (`"type": "module"`):

```sh
natlang build . --out dist
```

Then import the compiled module and call it inside `runtime.run(...)`:

```js
import { brief } from './dist/brief.js';

const report = await runtime.run(() => brief(documents));
```

For larger instructions, keep the signature and prose in `.nl` files and load them with `loadNatlang` or import them from compiled TypeScript. See the [TypeScript runtime guide](ts-host/README.md) for callable folders, contexts, and services.

## How this relates to RLMs

[Recursive Language Models](https://arxiv.org/abs/2512.24601) (Zhang, Kraska, and Khattab) treat input context as data inside an execution environment where a model writes code to inspect data and invoke further model calls (see their [reference implementation](https://github.com/alexzhang13/rlm)). NatLang applies that control pattern to a typed programming interface:

| Aspect | Reference RLM design | NatLang |
|---|---|---|
| Unit of work | A completion over an instruction and context | A natural-language function with typed arguments and a typed result |
| Execution | Python REPL with programmatic model subcalls | JavaScript evaluation with typed callable helpers and host services |
| Composition | The model constructs a decomposition while solving a request | Authored JS/TS composition and model-directed helper calls share one function interface |
| Main focus | Processing context through code and recursive calls | Reusable semantic computation and repeatable automation inside applications |

Related work includes [DSPy](https://dspy.ai/) — a Python framework offering typed modules, [an RLM](https://dspy.ai/current/diving-deeper/rlm/), and [program optimization](https://dspy.ai/current/diving-deeper/flex/) — and [JAZ](https://github.com/jaz-lang/jaz), which explores an `invoke` primitive that asks a model to implement a Python function at call time with recursive subcalls. NatLang focuses on embedding typed natural-language lambdas directly into JavaScript and TypeScript alongside optional score-backed finite decisions.

## Examples and guides

### Examples and applications

Each program below shows the paradigm in working code (run them from a clone with `natlang run <path>`):

| Program | What it shows |
|---|---|
| [`examples/hello`](examples/hello/) | The `natlang init` inbox planner: `readout: decision` with `decide`, `Untrusted<string>`, `Is<string, "...">`, inline `nl<Reply>` |
| [`examples/triage`](examples/triage/) | Scored labels with `escalate` on unsure tickets, exact counts, and a refined summary shortened with `semanticRepair` |
| [`examples/pr-review`](examples/pr-review/) | Automated PR review on untrusted diffs: `ensures:` verbatim quote checks, per-rule `withContext`, `semanticMap`, debiased `semanticRank`, asymmetric `escalate` |
| [`examples/review`](examples/review/) | A named function whose callable folder runs parallel assessments and exact counts in TS while the `.nl` root synthesizes the conclusion |
| [`examples/refunds`](examples/refunds/) | One verdict function bound per shop with `.in(context)` and `escalate`, a `pluggable` rule, a reply revised until a natural-language check holds, and a folder transaction |
| [`examples/release`](examples/release/) | `@natlang/node/std` convergence & workspaces: `semanticRepair`, `fixedPoint`, `semanticMerge`, `proposeAndVerify`, and `branchAndSelect` |
| [`examples/screening`](examples/screening/) | Higher-order semantic functions: `meets.partial(req)` and a `.nl` function that returns a typed judgment function |
| [`examples/outline`](examples/outline/) | Bottom-up structural recursion (`recursive: structural`) with relational `ensures:` contracts |
| [`applications/pr-shepherd`](applications/pr-shepherd/) | Pull-request review: crisp routine-hunk skipping, scored finite-record decisions, quote verification, debiased ranking, asymmetric escalation, verified doc-fix transactions |
| [`applications/semantic-etl`](applications/semantic-etl/) | Drifting vendor feed ETL: synthesizes a verified crisp transform once per drift, bulk TS rows with leaf `.nl` anomaly fallback, `semanticMatch` entity linking |
| [`applications/sem-sheet`](applications/sem-sheet/) | Reactive spreadsheet mixing crisp formulas with concurrent semantic columns, scored decision columns, tree summaries, `pluggable` promotion, and `semanticMerge` |
| [`applications/inbox-pilot`](applications/inbox-pilot/) | Email and notification triage: zero-token `pluggable` header fast-path, `Untrusted<string>` boundaries, standing prose rules |
| [`applications/ci-doctor`](applications/ci-doctor/) | CI failure triage: crisp flake fast-path, confidence-gated `semanticPartition`, `semanticMatch` root-cause clustering, and verified candidate fixes |
| [`applications/sem-merge`](applications/sem-merge/) | Intent-preserving three-way file merging: deterministic TS merge for clean hunks, key-by-key `semanticMerge` for structured conflicts |
| [`applications/runbook-engine`](applications/runbook-engine/) | Markdown operational runbooks: exact DAG execution with asymmetric `escalate` safety gates and health-check convergence |
| [`applications/nldb`](applications/nldb/) | Natural-language database & semantic grep over a documented folder format: schema changes, transactional edits, and queries |
| [`applications/migration`](applications/migration/) | Repository codemods in natural language: survey, classify, patch, verify, and bounded repair against repository checks |
| [`applications/diligence`](applications/diligence/) | Technical & vendor diligence: recursive `digestSection.nl` with verbatim citation postconditions, rubric verdicts, and debiased ranking |
| [`applications/notebook`](applications/notebook/) | A dependency graph run one ready cell per step under a measure, with checked citations |
| [`applications/helpdesk`](applications/helpdesk/) | Per-ticket event loops whose policies are natural-language functions behind settings |

The authoring skill's [composition reference](skills/natlang-authoring/references/composition.md) walks through these patterns in detail.

### Guides

| Guide | What it covers |
|---|---|
| [Getting started with your own models](docs/GETTING_STARTED.md) | Single-model setup, optional CPU decision scorer, JS/TS embedding, profiles, services, and troubleshooting |
| [Running programs](docs/RUNNING_PROGRAMS.md) | Model roles, profiles, execution, traces, and the dashboard |
| [Packages and model configuration](NATIVE_PACKAGES.md) | `@natlang/node`, `@natlang/browser`, `@natlang/cli`, providers, and separate decision models |
| [Language specification](spec/SPEC.md) | Functions, captures, callable folders, iteration, services, and model tools |
| [TypeScript runtime](ts-host/README.md) | Compiler integration, contexts, and host APIs |
| [Evaluation and adaptation](docs/ADAPTATION.md) | Evaluation suites, prompt optimization, confirmation, and rollback |
| [Authoring skills](skills/README.md) | Guidance for coding agents; install with `natlang skills install` |
| [Development setup](DEV_SETUP.md) | Contributing to the runtime, browser build, and test suite |

## Research roadmap: native-state models (Neuralese)

NatLang works today with ordinary local and hosted language models. Alongside the production runtime, we are actively researching native-state models (*Neuralese*) that pass compressed internal model state directly between chained calls rather than re-encoding intermediate reasoning through plain text. Explore the [Neuralese extension specification](spec/ext/neuralese.md), [checkpoint tooling](docs/NATIVE_MODELS.md), and [research plans](plans/README.md) if you want to follow or contribute to that work.
