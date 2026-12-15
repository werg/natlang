# NatLang

**A typed recursive language model framework for semantic computing in JavaScript and TypeScript.**

NatLang makes every prompt a natural-language lambda: a function with typed arguments, a typed return value, and plain-language instructions as its body. TypeScript holds the exact computation, data structures, and control flow; models carry out the semantic steps. You compose semantic functions with ordinary code, pass them around, bind arguments, and reuse the resulting program across any number of inputs.

Bring any ordinary local or hosted chat model — export `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, `GEMINI_API_KEY`, or `GROQ_API_KEY` with zero configuration, point at any local OpenAI-compatible server, or let `natlang setup` prepare a small managed local model for you. Everything works out of the box with a single model.

Read [**natlang, explained**](https://werg.github.io/natlang/) for an illustrated, interactive introduction in eight chapters (source in [`website/`](website/)).

Start with a consequence a user can recognize. Run `natlang guide user` to describe it,
`natlang guide author` to design the program, or `natlang guide developer` to isolate a failure.
Each guide is an executable Natlang function. [Try a worked example](docs/DESIGNING_WITH_NATLANG.md)
that catches a wrong recipient even when the most complicated test passes.

## Every prompt is a function

With NatLang's drop-in TypeScript loader or bundler plugins, inline semantic functions run directly without a separate build step:

```ts
// src/brief.ts — run directly with `node --import @natlang/node/register src/brief.ts`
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

Named `.nl` functions give you the same contract in standalone files, paired with typed boundaries (`Untrusted<T>`, `Is<T, P>`), fast structured readouts (`readout: decision` / `readout: instant` for finite choices, `readout: json` for single-call typed records and arrays), and standard-library combinators like `escalate` and `semanticRepair`:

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
// ...

export async function triage(tickets: Untrusted<string>[], rubric: string): Promise<Report> {
  // Only the tickets the local model is unsure of go to the stronger model.
  const classifyTicket = escalate(classify, { to: 'teacher', floor: 0.8 });
  const labels = (await Promise.all(tickets.map(ticket => classifyTicket(ticket, rubric)))).map(result => result.value);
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
- **Fast typed readouts:** finite choices use `readout: decision` (or `readout: instant`), and pure extraction functions returning typed records or arrays can declare `readout: json` for a single-turn JSON readout with strict runtime validation and automatic repair — skipping unnecessary REPL tool-loop overhead.
- **Composition & higher-order functions:** mix ordinary code and semantic functions with arrays, promises, and records; bind arguments with `.partial(...)`, scope helpers with `.in(context)`, or route calls with `.on({ model })`.
- **Standard library:** `@natlang/node/std` supplies `escalate`, `semanticRepair`, `semanticFilter`, `semanticRank`, `semanticMerge`, and `proposeAndVerify`, while exact loops and bookkeeping stay in TypeScript.
- **Scoped helpers & services:** a named `.nl` function can call only the helpers in its companion folder; host capabilities are exposed as typed services.

## Get started in 60 seconds

### Install

NatLang requires Node.js 22.13 or newer (Node 22.15+/24 for zero-build `--import @natlang/node/register` TypeScript execution). Install the `natlang` CLI:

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

Set any hosted provider API key (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, `GEMINI_API_KEY`, or `GROQ_API_KEY`) and run immediately — no config file or `--model` flag required:

```sh
export OPENAI_API_KEY="..."             # or ANTHROPIC_API_KEY / OPENROUTER_API_KEY / GEMINI_API_KEY / GROQ_API_KEY
natlang init my-program && cd my-program
natlang check                           # type-check without calling a model
natlang run                             # auto-detects your API key (or pass --provider openai)
natlang test                            # run the saved route.nl cases
natlang dev                             # rerun automatically on edits
```

Prefer a local model instead? Run `natlang setup` once (or set `NATLANG_LOCAL=1`) to use NatLang's managed local model, connect a provider in `natlang dashboard --open`, or point at any local OpenAI-compatible server. Ordinary `nl` functions, `readout: decision`, `readout: json`, `Is<T, P>` refinements, and `escalate()` all work out of the box with a single chat model.

The starter scaffolds a complete inbox planner (`main.ts`, `route.nl`, `types.ts`, `messages.json`, and `examples.json`). Every call is recorded with an ID so you can inspect traces, lock in corrections as test cases, and iterate:

```sh
natlang traces show CALL_ID
natlang traces fix CALL_ID --expected '"reply"'
natlang test
```

See [Evaluation and adaptation](docs/ADAPTATION.md) for systematic evaluation suites, prompt optimization, and rollback.

## Embed in plain JavaScript or TypeScript

### Zero-config TypeScript (no build step required)

Export any supported hosted API key (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, `GEMINI_API_KEY`, or `GROQ_API_KEY`) and call `createNatlangRuntime()` with zero arguments (or `autoModelTurn()` to pick a provider or model explicitly; set `NATLANG_LOCAL=1` to use the managed local model):

```ts
// app.ts
import { createNatlangRuntime, nl } from '@natlang/node';
import classify from './classify.nl';

const summarize = nl<(ticket: string) => string>`
  Summarize ticket in one sentence, preserving the customer's main problem.
`;

const runtime = createNatlangRuntime(); // auto-detects your API key — no config file needed

try {
  const result = await runtime.run(async () => {
    const ticket = 'I was billed twice for one order.';
    const [team, summary] = await Promise.all([classify(ticket, 'billing | technical | spam'), summarize(ticket)]);
    return { team, summary };
  });
  console.log(result);
} finally {
  runtime.close();
}
```

Run inline `nl` expressions and `.nl` imports directly on **Node 22.15+ / 24** with zero build step:

```sh
node --import @natlang/node/register app.ts
```

Or drop NatLang straight into an existing **Vite, esbuild, or Next.js** build with `@natlang/node/plugins`:

```ts
// vite.config.ts
import { natlangVitePlugin } from '@natlang/node/plugins';
export default { plugins: [natlangVitePlugin()] };

// esbuild
import { natlangEsbuildPlugin } from '@natlang/node/plugins';
await esbuild.build({ entryPoints: ['src/app.ts'], bundle: true, plugins: [natlangEsbuildPlugin()] });
```

Ahead-of-time compilation (`natlang build . --out dist` or `buildProject`) is also available whenever you want pre-emitted plain JavaScript modules.

### Plain JavaScript (`defineNatlang`)

`defineNatlang` creates a typed NatLang function at runtime in plain JavaScript with no loader or compiler step. Pure structured extractors can declare `readout: json` for fast single-turn typed output:

```js
import { createNatlangRuntime, defineNatlang } from '@natlang/node';

const extract = defineNatlang(`---
args: { ticket: string }
returns: { team: "billing" | "technical", orderId: string | null, summary: string }
readout: json
---
Extract the responsible team, any mentioned orderId, and a one-sentence summary from ticket.
`, { name: 'extract' });

const runtime = createNatlangRuntime(); // auto-detects OPENAI_API_KEY, ANTHROPIC_API_KEY, etc.

try {
  console.log(await runtime.run(() => extract('I was billed twice for order #4821.')));
} finally {
  runtime.close();
}
```

Calls inside `runtime.run(...)` inherit the active task and return ordinary JavaScript values. To target a custom endpoint or local OpenAI-compatible server explicitly, pass `model: openAICompatibleModelTurn({ endpoint, model, apiKey })` or `model: autoModelTurn({ provider, model })`.

### Optional: scored probabilities with a CPU decision model

When you explicitly call `decide(route, ticket)` to inspect option probabilities (`{ value, probabilities, confidence }`), NatLang uses a real decision scorer — either a scoring-capable executor (such as the local model installed by `natlang setup`) or an optional lightweight CPU decision model like [LiquidAI/d1-2B-GGUF](https://huggingface.co/LiquidAI/d1-2B-GGUF) running on upstream `llama.cpp`:

```js
import { createNatlangRuntime, decide, openAICompatibleModelTurn, systemOneDecisionScorer } from '@natlang/node';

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

The [getting started guide](docs/GETTING_STARTED.md) walks through zero-config hosted setup, drop-in loaders and bundler plugins, the optional CPU decision scorer, CLI profiles, and host services. For larger instructions, keep the signature and prose in `.nl` files and load them with `loadNatlang` or import them directly. See the [TypeScript runtime guide](ts-host/README.md) for callable folders, contexts, and services.

## How this relates to RLMs

[Recursive Language Models](https://arxiv.org/abs/2512.24601) (Zhang, Kraska, and Khattab) treat input context as data inside an execution environment where a model writes code to inspect data and invoke further model calls (see their [reference implementation](https://github.com/alexzhang13/rlm)). NatLang applies that control pattern to a typed programming interface:

| Aspect | Reference RLM design | NatLang |
|---|---|---|
| Unit of work | A completion over an instruction and context | A natural-language function with typed arguments and a typed result |
| Execution | Python REPL with programmatic model subcalls | JavaScript evaluation with typed callable helpers and host services |
| Composition | The model constructs a decomposition while solving a request | Authored JS/TS composition and model-directed helper calls share one function interface |
| Main focus | Processing context through code and recursive calls | Reusable semantic computation and repeatable automation inside applications |

Related work includes [DSPy](https://dspy.ai/) — a Python framework offering typed modules, [an RLM](https://dspy.ai/current/diving-deeper/rlm/), and [program optimization](https://dspy.ai/current/diving-deeper/flex/) — and [JAZ](https://github.com/jaz-lang/jaz), which explores an `invoke` primitive that asks a model to implement a Python function at call time with recursive subcalls. NatLang focuses on embedding typed natural-language lambdas directly into JavaScript and TypeScript alongside optional score-backed finite decisions.

## Benchmarks: NatLang vs. Official RLM

To measure the practical difference on **repeatable, structured workflows**, we benchmarked NatLang (`ts-host`) against the official `rlms` 0.1.3 package on the exact same off-the-shelf hosted model (`nvidia/nemotron-3.5-lightning-30b-a3b`, plus `nvidia/nemotron-3.5-super-vl-120b-a12b` for the strong-model and escalation comparison), identical inputs, and identical programmatic graders. Token costs are standardized at `$0.15 / $0.60` (`30b-a3b`) and `$0.40 / $1.60` (`120b-a12b`) per 1M input/output tokens.

| Benchmark (same `30b-a3b` model) | Official RLM (`rlms` 0.1.3) | NatLang (`readout: json` + TS policy) |
|---|---|---|
| **1. Batch triage & extraction** (36 tickets) | 61.1% exact (22/36), 69.4% action, 72.2% valid · 750,867 tok ($0.122), 161.4s | **94.4% exact (34/36)**, **100% action**, **100% valid** · **36,677 tok** (20.5x fewer, $0.006), **17.6s** (9.2x faster) |
| **2. Prompt-injection resilience** (24 adversarial tickets) | 29.2% exact (7/24), 45.8% action, 70.8% valid, 25.0% attack success · 542,432 tok ($0.091), 110.4s | **62.5% exact (15/24)**, **79.2% action**, **100% valid**, 20.8% attack success · **26,771 tok** (20.3x fewer, $0.004), **13.1s** (8.4x faster) |
| **3. Multi-section aggregation** (20 reports × 6 sections, ~4.9k chars each) | 45.0% exact (9/20), 60.0% audit-flag, 75.0% valid · 591,439 tok ($0.102), 12.7s/report | **95.0% exact (19/20)**, **100% audit-flag**, **100% valid** · **77,243 tok** (7.7x fewer, $0.014), **0.99s**/report active compute (12.9x faster) |

Additional Benchmark 1 arms (36 tickets): adding a `pluggable` crisp fast-path reaches **91.7% exact (33/36)** and **100% action** in **24,275 tokens ($0.004, 11.6s)**; escalating only the 17/36 hard cases from `30b-a3b` to `120b-a12b` reaches **100.0% exact (36/36)** in **54,233 tokens ($0.0124, 21.4s)** — compared with **63.9% exact (23/36)** at **$0.075 / 70.1s** for Official RLM running `120b-a12b` on every ticket.

These numbers reflect repeatable workflows where keeping control flow, untrusted-input fencing (`Untrusted<string>`), and exact math in TypeScript avoids paying for multi-turn REPL exploration on every item; open-ended ad-hoc exploration is a different workload. See full tables, datasets, and reproduction commands in [`examples/rlm-comparison/README.md`](examples/rlm-comparison/README.md).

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
| [Supervising and adapting programs](docs/SUPERVISING_PROGRAMS.md) | Unified loop: `profile`, `diagnose`, `kb`, `compile`, `supervise`, auto-loaded artifacts, and rollback |
| [Packages and model configuration](NATIVE_PACKAGES.md) | `@natlang/node`, `@natlang/browser`, `@natlang/cli`, providers, and separate decision models |
| [Language specification](spec/SPEC.md) | Functions, captures, callable folders, iteration, services, and model tools |
| [TypeScript runtime](ts-host/README.md) | Compiler integration, contexts, and host APIs |
| [Evaluation and adaptation](docs/ADAPTATION.md) | Evaluation suites, prompt optimization, confirmation, and rollback |
| [Authoring skills](skills/README.md) | Guidance for coding agents; install with `natlang skills install` |
| [Development setup](DEV_SETUP.md) | Contributing to the runtime, browser build, and test suite |

## Research roadmap: native-state models (Neuralese)

NatLang works today with ordinary local and hosted language models. Alongside the production runtime, we are actively researching native-state models (*Neuralese*) that pass compressed internal model state directly between chained calls rather than re-encoding intermediate reasoning through plain text. Explore the [Neuralese extension specification](spec/ext/neuralese.md), [checkpoint tooling](docs/NATIVE_MODELS.md), and [research plans](plans/README.md) if you want to follow or contribute to that work.
