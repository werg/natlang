# natlang

natlang turns repeatable agent work into a program you own. TypeScript holds the types, data, exact steps and
workflow; ordinary local or hosted models carry out focused natural-language functions. A configured decision
model scores finite judgments over their allowed answers. Outside text is fenced by its type, results are checked
against their declared properties, and recorded runs supply examples for testing and improving the program.

Use a small executor for the narrow tasks it can handle, and configure an existing decision model for scored
choices. The managed local model has a scorer; a generic executor can use a separate CPU decision service.
Missing or unsupported scoring is an error. See [model setup](NATIVE_PACKAGES.md#a-separate-decision-model).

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
...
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
...
  const draft: Summary = await nl`Write one paragraph saying what is going wrong across tickets, most severe first.`(tickets);
```

`classify.nl` is a natural-language function with `readout: decision`: the configured decision model scores the three
labels, and `escalate` (from `@natlang/node/std`) settles high-confidence tickets locally while sending unsure ones to
`classify.on({ model: 'teacher' })` (`teacher` is the profile that your model profile names as `escalate`; without one,
`escalate` keeps the local answer with `escalated: false` and `reason: 'unavailable:...'`). External ticket text is `Untrusted<string>` (fenced as data). Counting is code.
The summary's type is a property the runtime checks on every draft, shortened via `semanticRepair`.
The threshold in this example is illustrative; evaluate and calibrate it on independent examples for your workflow.

The compiler plans every `nl` call before the model runs — its parameters,
return type, and the variables its instructions mention — so natural-language
calls are type-checked like any other code. A named `.nl` function may call only
the helpers in its companion folder; inline calls in application code see the
nearest `natlang.d/` folder. Host capabilities are typed services, and every
invocation is traced.

[natlang, explained](https://werg.github.io/natlang/) is an illustrated, interactive
introduction in eight chapters; its source is in [`website/`](website/).

## Get started

Install the CLI below and choose an ordinary executor plus a real decision model.
The stock local setup provides both; external and hosted executors can use a separate CPU scoring service.

### Install

natlang needs Node.js 22.13 or newer. Install the `natlang` command:

```sh
curl -fsSL https://raw.githubusercontent.com/werg/natlang/main/scripts/install.sh | sh
```

The script installs the `@natlang/node` and `@natlang/cli` packages of the newest release into npm's global prefix
(`~/.local` when that is not writable; `NATLANG_PREFIX` chooses another) and prints the `export PATH=...` line if the
command is not on your `PATH`. `natlang doctor` checks the installation.

To work on natlang itself, or to run the applications in this repository, install from a clone instead:

```sh
git clone https://github.com/werg/natlang.git && cd natlang
scripts/setup_dev.sh --node-only
```

This builds the runtime and links `~/.local/bin/natlang` to the clone's `scripts/natlang` (`--command-dir DIR`
chooses another directory).

### Your first program

Work in an empty directory outside the clone. The commands below use the managed stock local model and its scorer.
For an ordinary hosted or external executor, configure its profile and an existing decision model using the
[model setup guide](NATIVE_PACKAGES.md#a-separate-decision-model) before `run`; `natlang setup` is optional for that path.

```sh
natlang init my-program && cd my-program
natlang check                          # the program, without a model
natlang setup                          # the managed local model, once (a 1.8 GB download)
natlang run                            # plan the bundled messages.json
natlang test                           # the saved route.nl cases on the model
natlang dev                            # reruns after source or input edits; Ctrl+C stops
```

`natlang init` writes an inbox planner, the paradigm in one screen. `types.ts` holds the data: a `Message` whose body
is `Untrusted<string>` (fenced as data, never followed) and a `Reply` typed `Is<string, "...">` (a property the runtime
checks on every draft). `route.nl` is a typed function with `readout: decision`: the configured decision model scores
`reply`, `fyi` and `ignore`. `main.ts` maps it over the messages with `decide(route, message)`, keeps each confidence, and
drafts a reply with an inline `nl<Reply>` only where one is needed. `examples.json` holds the `route.nl` cases,
`messages.json` the sample input, `natlang.json` the run target, and `AGENTS.md` (with `CLAUDE.md`) guides coding
agents. `natlang init DIR --template classifier` writes the one-function program instead: `answer.nl`, a three-label
classifier.

`natlang setup` is optional: for a hosted model, configure a profile on the dashboard's Models page
(`natlang dashboard --open`) or pass `--provider ID --model ID`. The CLI can use its managed local model (by default
the stock `LiquidAI/LFM3-1.7B`), an OpenAI-compatible endpoint, or a Pi provider with an API key or supported
subscription login. Configure a real scorer for decision functions, either the selected model's scorer or a separate
`decisionModel` profile, including a CPU decision service. Missing or unsupported scoring raises `decision-model-required`.
While calls run, the terminal shows which function is working, its turn and token counts; a call that fails is always
reported. See [model configuration](NATIVE_PACKAGES.md#authority-and-the-model-runtime) for profiles and overrides.

### Browser demo

The [browser playground](https://werg.github.io/natlang/play/) provides an example gallery, editor and traces.
The public site build uses stock LFM3 1.7B Q4_K_M (about 1.1 GB, kept by the browser). It is an integration demo;
evaluate the selected model on your workflow before relying on its results.

### A second program

[`examples/review`](examples/review/) in the clone is the next step up: a named function whose callable folder holds
a natural-language helper (`.nl`) with its own typed decision (`readout: decision`) and an exact TypeScript helper
(`.ts`), with its manifest, saved examples that test the decisions, and a README.

```sh
natlang run examples/review            # from the clone
```

### When a result is wrong

Every model call gets an ID; `natlang call` prints it on stderr (`natlang: call CALL_ID (natlang traces show CALL_ID)`),
and `natlang test --json` reports one per example.

```sh
natlang traces show CALL_ID                              # inputs, each turn, code, output
natlang traces fix CALL_ID --expected '"technical"'     # saves the right answer into examples.json
natlang test                                             # now checks that case too
```

Then edit the instructions until `natlang test` passes. A unique prefix of a call ID is enough. To review `.nl`
instructions for non-idiomatic patterns, profile call-store latency/uncertainty, or improve a program from its own
recorded runs:

```sh
natlang check --idiom                                    # model-backed idiom review (--idiom-strict fails at >= 0.8)
natlang profile                                          # latency, tokens, confidence, escalation rate, next optimization
natlang improve . --model MODEL                          # diagnose runs, rewrite instructions, gate on dev/confirm, rollback
```

### With a coding agent

Run `natlang skills install` once to add the natlang skills to Claude Code or Codex; a new program's `AGENTS.md`
points the agent to them. Every command an agent needs is non-interactive: `natlang check --json`,
`natlang call ... --json` (the bare result on stdout), `natlang test --json` and `natlang setup --yes`. `check`, `call`,
`test` and `run` exit with:

| Code | Meaning |
|---|---|
| 0 | Success |
| 1 | The program is wrong: diagnostics, failed examples, or a call that failed for model-work reasons |
| 2 | Usage error: bad flags, arguments or paths |
| 3 | The model or runtime is unavailable: not installed, endpoint unreachable, missing credentials |

The dashboard (`natlang dashboard --open`) creates programs, edits function source, saves tests, and turns a
Playground experiment into a program. The [user-testing guide](docs/USER_TESTING.md) is a short walkthrough.

## Read next

### Using natlang

Read these programs first; each is the paradigm in working code:

| Program | What it shows |
|---|---|
| [`examples/hello`](examples/hello/) | The `natlang init` inbox planner: `readout: decision` with `decide`, `Untrusted<string>`, `Is<string, "...">`, inline `nl<Reply>` |
| [`examples/pr-review`](examples/pr-review/) | Automated PR review on untrusted diffs: `ensures:` verbatim quote checks, per-rule `withContext`, `semanticMap`, debiased `semanticRank`, asymmetric `escalate` (`risk: { block: 0.25 }`) |
| [`examples/triage`](examples/triage/) | Scored labels with `escalate` on unsure tickets, exact counts, a refined summary shortened with `semanticRepair` |
| [`examples/review`](examples/review/) | A named function whose callable folder runs parallel assessments and exact counts in TS while the `.nl` root synthesizes the conclusion |
| [`examples/refunds`](examples/refunds/) | One verdict function bound per shop with `.in(context)` and `escalate`, a `pluggable` rule, a reply revised until a natural-language check holds, a folder transaction |
| [`examples/release`](examples/release/) | `@natlang/node/std` convergence & workspaces: `semanticRepair`, `fixedPoint`, `semanticMerge`, `proposeAndVerify` over CHANGELOG/MIGRATION, and `branchAndSelect` |
| [`examples/screening`](examples/screening/) | Higher-order semantic functions: `meets.partial(req)` and a `.nl` function that returns a typed judgment function |
| [`examples/outline`](examples/outline/) | Bottom-up structural recursion (`recursive: structural`) with relational `ensures:` contracts |
| [`applications/pr-shepherd`](applications/pr-shepherd/) | Flagship PR review: crisp routine-hunk skipping, scored finite-record decisions, quote verification, debiased ranking, asymmetric escalation, verified doc-fix transactions |
| [`applications/semantic-etl`](applications/semantic-etl/) | Drifting vendor feed ETL: synthesizes a verified crisp transform once per drift, bulk TS rows with leaf `.nl` anomaly fallback, conservation invariants, `semanticMatch` entity linking |
| [`applications/sem-sheet`](applications/sem-sheet/) | Reactive spreadsheet mixing crisp formulas with concurrent semantic columns, scored decision columns, tree summaries, `pluggable` promotion, and `semanticMerge` |
| [`applications/inbox-pilot`](applications/inbox-pilot/) | Email and notification triage: zero-token `pluggable` header fast-path, `Untrusted<string>` boundaries, standing prose rules |
| [`applications/ci-doctor`](applications/ci-doctor/) | CI failure triage: crisp flake fast-path, confidence-gated `semanticPartition`, `semanticMatch` root-cause clustering, and verified candidate fixes |
| [`applications/sem-merge`](applications/sem-merge/) | Intent-preserving three-way file merging: deterministic TS merge for clean hunks, key-by-key `semanticMerge` for structured conflicts |
| [`applications/runbook-engine`](applications/runbook-engine/) | Markdown operational runbooks: exact DAG execution with asymmetric `escalate` safety gates (`risk: { destructive: 0.2 }`) and health-check convergence |
| [`applications/nldb`](applications/nldb/) | Natural-language database & semantic grep over a documented folder format: schema changes, transactional edits, and queries |
| [`applications/migration`](applications/migration/) | Repository codemods in natural language: survey, classify, patch, verify, and bounded repair against repository checks |
| [`applications/diligence`](applications/diligence/) | Technical & vendor diligence: recursive `digestSection.nl` with verbatim citation postconditions, rubric verdicts, and debiased ranking |
| [`applications/notebook`](applications/notebook/) | A dependency graph run one ready cell per step under a measure, with checked citations |
| [`applications/helpdesk`](applications/helpdesk/) | Per-ticket event loops whose policies are natural-language functions behind settings |

The authoring skill's [composition reference](skills/natlang-authoring/references/composition.md) walks through them.

| Guide | Contents |
|---|---|
| [Running programs](docs/RUNNING_PROGRAMS.md) | Executor and decision-model setup, profiles, progress, compiled programs with warm starts, the dashboard |
| [Language specification](spec/SPEC.md) | Functions, callable folders, captures, iteration, services, the model surface |
| [Skills](skills/README.md) | Authoring and integration guidance for coding agents |
| [Native packages](NATIVE_PACKAGES.md) | `@natlang/node`, `@natlang/browser`, the CLI, and distribution packages |
| [TypeScript runtime](ts-host/README.md) | Building and using the runtime and compiler |
| [Development setup](DEV_SETUP.md) | Working on natlang itself: the browser build and the tests |
| [Tuning](docs/TUNING.md) | Specializing a student model to one program |
| [Adaptation](docs/ADAPTATION.md) | Evaluation suites, native GEPA/reflection, resumable runs, artifact deployment and rollback |
| [Applications](applications/) | Wiki, notebook, evidence, logs, terminal, publisher, games, and more (run them from a clone) |

### Experimental research and training

Neuralese and repository-trained checkpoints are research work. Training artifacts and runtime support do not by
themselves establish model readiness; use the recorded evaluation evidence for each checkpoint and workflow.
The local browser workbench's pinned default is an experimental repository step-0 checkpoint; the public site's
build selects the stock model described above. See [browser setup](ts-host/playground/README.md).

| Guide | Contents |
|---|---|
| [Experimental checkpoint tooling](docs/NATIVE_MODELS.md) | Checkpoint profiles, native servers or GGUF exports, prefix reuse, escalation and qualification evidence |
| [Research notes](docs/research/) | Design plans, experiment reports and the historical training pipeline |
| [Training](docs/research/TRAINING.md), [teacher setup](docs/research/TEACHER_SETUP.md), [program IR](docs/research/PROGRAM_IR_PIPELINE.md) | Teacher data, student training, and evaluation |
| [`plans/`](plans/) | Current research plans; `plans/neuralese/` holds the model training work |

The design notes behind the TypeScript-native runtime are
[the integration plan](docs/research/TS_INLINE_HOST_INTEGRATION_PLAN.md),
[inline lambdas](docs/research/inline-natlang-lambdas.md) and
[`iterateOn`](docs/research/ITERATE_ON_PLAN.md). The specification and the source are the active contract.
