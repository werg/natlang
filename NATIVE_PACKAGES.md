# natlang packages and executables

The npm packages run repeatable automation programs with ordinary local or hosted
models. Configure an executor and a real decision model for finite judgments;
[model setup](#authority-and-the-model-runtime) covers both roles. `natlang run`
builds and runs source directories directly. This document also covers the
optional `.nlpkg` archive workflow. To work on natlang itself, start with
[DEV_SETUP.md](DEV_SETUP.md).

For instruction adaptation APIs and their current implementation status, see
[ADAPTATION.md](docs/ADAPTATION.md).

## npm packages

| Package | Contents |
|---|---|
| `@natlang/cli` | The `natlang` executable |
| `@natlang/node` | Node runtime and compiler, terminal utilities, model session, package APIs; `@natlang/node/llama` is the managed llama.cpp machinery with injected host dependencies |
| `@natlang/browser` | Browser runtime and in-page compiler, local model loader, WASM assets |

`@natlang/node` lists `@earendil-works/pi-ai` as a peer dependency: only the Pi backend
(`@natlang/node/model/pi`) loads it, and a host that passes its own Pi `Models` or
uses the translation functions in `@natlang/node/model` needs no particular copy.
`@natlang/cli` depends on it, so `natlang` itself installs it.

Hosts that vendor natlang instead of installing it (Vibestudio) get generated ESM bundles from one commit:
`ts-host/scripts/stage-vibestudio.mjs --out DIR` writes the platform-neutral core for workerd
(`core/natlang-core.js`, run with `nodejs_compat`), the llama package (`llama/natlang-llama.js`) and the
evaluation APIs (`eval/natlang-eval.js` with its worker), each with declarations, the dashboard's embeddable page modules (`dashboard/`), and `natlang-pin.json`
(commit, SHA-256 of every file). npm packages stay external; `--check DIR` verifies a vendored copy.

The browser package carries the 35 MB inference bundle, so it is separate from
Node installs. The checkout builds both from one implementation. `npm pack` in
each directory under `npm-packages/` stages and packs the build
(`scripts/stage-npm-package.mjs`). `@natlang/node` also ships the coding-agent
skills (`skills/`) that `natlang skills install` copies.

Releases: pushing a tag `vX.Y.Z` that matches the packages' version runs
`.github/workflows/release.yml`. It packs `@natlang/node` and `@natlang/cli`, checks
that `scripts/install.sh` installs a working `natlang` from them, attaches them to
the tag's GitHub release as `natlang-node.tgz` and `natlang-cli.tgz`, and publishes
both to npm when the repository has an `NPM_TOKEN` secret. `scripts/install.sh`
(`curl -fsSL https://raw.githubusercontent.com/werg/natlang/main/scripts/install.sh | sh`)
installs the newest such release with `npm install --global`; `NATLANG_VERSION`,
`NATLANG_FROM` (a directory or URL with the two tarballs), `NATLANG_PACKAGE` (an npm
spec such as `@natlang/cli`) and `NATLANG_PREFIX` override what and where it
installs. `ts-host/test/cli-install.test.mjs` runs that path against the staged
packages. Public registry publication still requires the project owner to choose
a license and supply credentials.

## Package an application

An application is a TypeScript project with a `natlang.json` manifest (schema
[package-manifest.schema.json](spec/package-manifest.schema.json)). Paths are
relative to the package root; `include` is explicit. Each target names an entry
module and the exported function (default `main`) that receives the target
context:

```json
{
  "schema": "natlang.package/v2",
  "name": "@example/reviewer",
  "version": "1.0.0",
  "include": ["review.ts", "console.ts", "assess.nl", "tsconfig.json"],
  "targets": {
    "review": {
      "entry": "console.ts",
      "description": "Review a folder of notes.",
      "authority": ["filesystem:workspace"],
      "commands": ["git"]
    }
  },
  "engines": { "natlang": ">=0.1.0", "node": ">=22.13.0" }
}
```

```ts
import type { TargetContext } from '@natlang/node';
export async function main(context: TargetContext): Promise<number> {
  const report = await context.runtime.run(() => review(context.args[0]!));
  context.io.output.write(JSON.stringify(report) + '\n');
  return 0;
}
```

The context carries `args`, `arguments`, `io`, `workspace`, `stateDirectory`,
`traceDirectory`, the configured `model`, a `runtime` using it, and the package
and dependency identities.

A target declares its command-line arguments in order, each with a natlang type:
the same type text `.nl` signatures use, with the program's `types.ts` aliases
in scope:

```json
"arguments": [
  { "name": "file", "type": "string", "path": "file", "description": "A JSON file of tickets" },
  { "name": "rubric", "type": "string", "default": "billing; technical; spam" },
  { "name": "tickets", "type": "Ticket[]", "description": "Tickets to triage instead of a file" },
  { "name": "mode", "type": "\"fast\" | \"careful\"", "required": true }
]
```

`natlang run` reads the words after `--` into `context.arguments` by name,
checked against their types before anything is built or a model starts. Words
fill the arguments in order, or name one: `-- --rubric "billing; spam"` or
`--count=3`; `natlang inspect` prints a target's signature and usage. An
argument whose type is text (`string`, string literals, `Is<string, "…">`) is
written as is; any other type is written as JSON (`3`, `true`,
`'[{"title": "Refund"}]'`). An empty or absent optional argument takes its
`default`, or is left out of `context.arguments`. A `path` argument (`"file"` or
`"folder"`, type `string`) must name an existing file or folder in the workspace
and arrives as an absolute path. A wrong argument stops the run with its problem
and the usage line, for example
`tickets/0/priority: expected 1 | 2 | 3, got 5`. `context.args` keeps the words
as given.

The dashboard's Run panel builds a form from the same types: text fields that
grow to several lines, numbers, switches, choices for literal unions, records
with the field doc comments of `types.ts`, lists and dictionaries, variants of a
union, a file browser for paths and a value-kind chooser for open types. Every
field shows its type, drafts are checked by the same reader as `natlang run`,
problems appear at the field they name, and the equivalent command line can be
copied. Structured data can be imported from a file and edited through its
fields; no serialized-data editor is required.

Build, verify, install, inspect, and run:

```bash
natlang package pack natlang.json --out reviewer-1.0.0.nlpkg
natlang package verify reviewer-1.0.0.nlpkg --json
natlang package install reviewer-1.0.0.nlpkg
natlang inspect @example/reviewer@1.0.0#review --json
natlang run @example/reviewer@1.0.0#review --workspace . -- --application-option value
```

Packaging is unnecessary during authoring: `natlang run path/to/application`
builds the project into `.natlang/build` and runs it against this CLI's runtime.
An installed package is built into its state directory on first run. Discover
applications and follow the highest installed version interactively:

```bash
natlang apps
natlang packages
natlang run reviewer -- --application-option value
```

`natlang run NAME` accepts the full package name or an unambiguous final name
component and selects a sole target automatically; use `--target` or the exact
`NAME@VERSION#TARGET` form in automation. Install archives that depend on each
other in one command; the installer validates the whole set first:

```bash
natlang package install library-2.1.0.nlpkg app-1.0.0.nlpkg
```

Dependency ranges accept exact versions, `*`, `latest`, caret, tilde, and `>=`.
Resolution is offline over installed packages and supplied archives.

## Archive and store guarantees

An archive is canonical JSON with a sorted file list. Every file is base64
encoded and records its byte length and SHA-256 digest, so text and binary
assets follow one rule. The archive digest covers the normalized manifest and
all file records. Verification rejects traversal, absolute paths, symbolic
links, duplicate paths, changed bytes, and noncanonical file order.

Installation writes an immutable content object, then atomically publishes a
`name@version` reference. The same version may be installed repeatedly only
with the same digest. There are no lifecycle scripts. Dependency constraints
are checked before a batch is installed. Each reference pins the selected
dependency versions and content digests; later installations cannot silently
change an existing application's graph. Cycles are rejected. JSON references
work across systems that do not support symbolic links.

`NATLANG_HOME`, `NATLANG_CONFIG_HOME`, `NATLANG_STATE_HOME`, and
`NATLANG_CACHE_HOME` override the platform package, configuration, application
state, and cache roots. `NATLANG_RUNTIME_HOME` overrides the managed native
runtime root.

## Authority and the model runtime

Entry modules are trusted application code. The manifest's `authority` and
`commands` fields make native access inspectable and let `natlang doctor` check
engines and executables; they are declarations, not a sandbox.

Model profiles in the platform config directory select an ordinary local model,
an OpenAI-compatible endpoint, or a hosted provider. For a generic executor,
configure an existing scoring model with `decisionModel`; see the
[complete executor and CPU decision-service example](#a-separate-decision-model).
A model with its own supported scorer can fill both roles. A missing or
unsupported scorer raises `decision-model-required`.

Without a profile, the CLI checks explicit, managed, and PATH llama.cpp
executables against its tested version range. If none is compatible, an
interactive run asks before installing the pinned official archive under the
user data directory; downloads are checked against a static byte length and
SHA-256 digest and never alter a system installation. `natlang setup` does this
ahead of time (`--yes` for unattended installs), and `natlang runtime status
--json` explains resolution. A run starts an owned server when its first model
turn needs one and closes it with the command.

Adaptation uses `executorIdentityForChoice(choice)` from `@natlang/node/model`
to record the resolved executor configuration without authentication material.
Bindings reject a different identity or evaluated inference policy. Reflection
and judge identities are recorded separately. Custom model drivers declare
their own identity and may accept an optional second `AbortSignal` argument.
These identities are compatibility metadata; they do not certify that a remote
provider keeps its weights unchanged. See [adaptation](docs/ADAPTATION.md) for
evaluation, revalidation, activation, and rollback.

The same profile resolution is used by `run`, `call`, `ask`, `setup`, and
`doctor`. Choose a profile with `--profile`, then `NATLANG_PROFILE`, then
`defaultProfile`. `--provider` or `NATLANG_PROVIDER` selects a Pi backend;
otherwise `NATLANG_SERVER` selects an OpenAI-compatible endpoint. `--model`
then `NATLANG_MODEL` override the profile's model ID. Provider selection takes
precedence over `NATLANG_SERVER`. Switching backend through an override drops
settings specific to the previous backend; shared `headers`, `apiKeyEnv`, and
`runtime` settings remain. A model ID without a provider or endpoint is invalid;
the managed local profile uses its selected GGUF. `NATLANG_MODEL_PATH`,
`NATLANG_TEMPLATE`, `NATLANG_LLAMA_SERVER` and `NATLANG_MODEL_CONTEXT_TOKENS`
customize managed local execution before defaults and compatibility identity are
computed. Secrets remain in environment variables.

| Profile field | Managed local | OpenAI-compatible endpoint | Pi provider |
| --- | --- | --- | --- |
| Selection | Neither `endpoint` nor `provider` | `endpoint`; optional `model` | `provider` and `model` |
| Credentials | None | `apiKeyEnv` (defaults to `NATLANG_API_KEY`) | Pi's provider environment variables, saved login, or `apiKeyEnv` |
| Request controls | `headers`, `request`, `local` | `headers`, `request` | `headers`, `piOptions`, `piPayload`, `piMode`, `modelOptions` |
| Natlang controls | `runtime`, `concurrency` | `runtime`, `concurrency` | `runtime` |

`request` adds fields to the OpenAI-compatible chat completion body. `local`
configures natlang's managed llama-server. `runtime` configures natlang's own
generation loop, independent of the backend. `concurrency` (or
`NATLANG_CONCURRENCY`) caps the model requests one process has in flight,
turns and decision scoring together, for a server shared with other work; it is
not part of the executor identity. Decision readouts require actual scoring: the
selected model's scorer or a separate `decisionModel` profile. An endpoint can use
`prompt_logprobs` or Natlang's native scoring API; an explicitly configured System One
decision profile uses `/v1/systemone`. Missing or unsupported scoring raises
`decision-model-required`; calls never fall back to generated JSON or a tool loop.
Pi's JSON fields cannot specify JavaScript callbacks or SDK clients.

### A separate decision model

For a generic executor, name an existing decision-model profile with `decisionModel`.
The referenced service must provide actual scoring for the allowed options.
`NATLANG_DECISION_MODEL` or `natlangRuntime({ decisionModel: 'cpu-decisions' })`
overrides that selection. Ordinary generation stays on the executor; finite decision
readouts use the scoring model's own settings, context limit and calibration.
A score-only service needs no text-generation route.

For example, point a generic executor at an independently running CPU decision service:

```json
{
  "defaultProfile": "executor",
  "profiles": {
    "executor": {
      "endpoint": "http://127.0.0.1:8081",
      "model": "YOUR_EXECUTOR_MODEL",
      "decisionModel": "cpu-decisions"
    },
    "cpu-decisions": {
      "endpoint": "http://127.0.0.1:8082",
      "model": "cpu-decisions",
      "decisionProtocol": "systemone",
      "runtime": { "decisionSamples": 0, "contextTokens": 8192 }
    }
  }
}
```

`systemone` selects the native decision API (`POST /v1/systemone`), not chat completions.
Use a server that supports that API and an actual decision checkpoint, such as
[LiquidAI/d1-2B-GGUF](https://huggingface.co/LiquidAI/d1-2B-GGUF). Its official card
documents CPU support with current upstream llama.cpp; compatibility of an existing
Natlang-managed binary is not implied. The external server's model alias must match
`model`. This configuration does not install weights or start the external service.
Set the context limit to the capacity actually configured on that service.

The adapter preserves the option probability vector and checks its schema; it does
not turn arbitrary generated answers into confidence. Errors name missing scoring or
unsupported inputs. Calibrate confidence thresholds on independent examples for the
intended workflow. The retired `decisionGeneration` setting is rejected: remove it
and configure scoring instead.

SDK and browser hosts can pass `decisionModel: { decide: cpuScorer, id: 'cpu-decisions-v1',
contextTokens: 8192 }` to `createNatlangRuntime`, or pass a model driver/configuration.
`cpuScorer` must implement the existing `DecisionScorer` contract. The score-only form
runs instant decisions and never requests generated reasoning.

### Hosted generation providers

For a provider with a native API or a supported subscription, set `provider`
and `model` instead of `endpoint`. This example also configures the required
scorer for finite decisions, using an independently running CPU service:

```json
{
  "defaultProfile": "hosted",
  "profiles": {
    "hosted": { "provider": "anthropic", "model": "MODEL_ID", "decisionModel": "cpu-decisions" },
    "cpu-decisions": {
      "endpoint": "http://127.0.0.1:8082",
      "model": "cpu-decisions",
      "decisionProtocol": "systemone",
      "runtime": { "decisionSamples": 0, "contextTokens": 8192 }
    }
  }
}
```

`natlang models` lists Pi providers; `natlang models PROVIDER` lists their
model IDs. `natlang auth login PROVIDER` starts a supported OAuth sign-in,
and `natlang auth status` and `natlang auth logout PROVIDER` inspect or remove it.
API-key providers can use their usual environment variables, or set `apiKeyEnv`
on the profile. Natlang stores sign-in credentials under its platform config
directory and Pi refreshes expiring tokens. The Pi catalog in this version
supports subscription sign-in for `anthropic` (Claude Pro/Max), `openai-codex`
(ChatGPT Plus/Pro), `github-copilot`, `kimi-coding`, `xai`, and `meta`. Other
providers may offer OAuth without a subscription; `natlang auth login PROVIDER`
reports when a provider has no login flow. Availability of a particular model
depends on the provider account.

`natlang run`, `call`, `ask`, `setup`, and `doctor` also accept `--provider ID`
and `--model ID` for a single invocation.

Profiles can also set `piOptions` (Pi request options), `modelOptions` (catalog
model overrides), and `runtime` (natlang generation controls). The following
profile reuses the `cpu-decisions` profile above:

```json
{
  "profiles": {
    "reasoning": {
      "provider": "openai-codex",
      "model": "MODEL_ID",
      "decisionModel": "cpu-decisions",
      "piOptions": {
        "reasoningEffort": "high",
        "reasoningSummary": "auto",
        "cacheRetention": "long",
        "transport": "sse",
        "timeoutMs": 120000,
        "maxRetries": 1,
        "samplingParams": { "top_p": 0.9 }
      },
      "modelOptions": { "contextWindow": 128000, "maxTokens": 16384 },
      "runtime": {
        "temperature": 0,
        "turnTokens": 4096,
        "contextTokens": 120000,
        "maxTurns": 24,
        "seed": { "mode": "backend" }
      }
    }
  }
}
```

`piOptions` passes JSON request settings to Pi, including provider-specific
reasoning, cache, transport, metadata, regional and sampling settings. Its
`maxTokens` caps natlang's per-turn allowance. Natlang's configured temperature
overrides `piOptions.temperature`, and its seed overrides
`piOptions.samplingParams.seed` unless `runtime.seed.mode` is `backend`.
The OpenAI Codex Responses route rejects temperature, so natlang omits its
runtime temperature there.
`piOptions.env` supplies provider environment values for that profile. Top-level
`headers` take precedence over `piOptions.headers`. Per-request callbacks,
SDK `fetch` implementations, and direct API keys are unavailable in JSON
profiles; use the environment, `apiKeyEnv`, or the programmatic Pi backend.
Set `piMode` to `"simple"` to use Pi's provider-neutral `reasoning` and
`thinkingBudgets` options; the default `"native"` mode accepts each provider's
own options, such as `reasoningEffort` for OpenAI or `thinkingEnabled` for
Anthropic. Required-tool turns use the native mode in either case. Deferred
responses are not supported by natlang's synchronous turn contract.
`piPayload` shallowly merges JSON fields into Pi's formatted provider request
body for protocol experiments. It is applied after Pi builds the body, so fields
such as `messages` or `tools` can replace natlang's generated values if set.
`modelOptions` can override Pi catalog metadata such as `baseUrl`, `headers`,
`compat`, `samplingParams`, `contextWindow` and `maxTokens`; it cannot change the
selected model's `id`, `provider` or `api`. `natlang models PROVIDER --json`
shows the full catalog entry; `--refresh` refreshes dynamic catalogs.
For a model ID absent from Pi's catalog, set `modelOptions.inherit` to a listed
model from the same provider with the same API protocol. Natlang sends the new
`model` ID while using the template's protocol and capability defaults; override
its differing limits in `modelOptions`.
`runtime` accepts `maxTurns`, `maxTokens`, `turnTokens`, `temperature`,
`contextTokens` (or `null` to disable context compaction), `maxSeconds`,
`maxFailureRepairs`, `review`, and `seed`. Seed modes are `compatibility`,
`derived`, and `backend`; a numeric `seed.root` can be set when applicable.
These runtime settings apply to CLI `run`, `call`, and `ask` commands using that
profile. `runtime.review.driver` can only be supplied programmatically.

### A custom local GGUF

Managed local profiles can set `local.modelPath`, an optional `local.template`
(the GGUF's embedded template is used when omitted), `local.modelId`, and an
optional `local.server` executable. A stock profile instead names `local.stock`
or uses the pinned default. Model-file, template, executable and context environment
overrides are resolved before stock request defaults are merged, so a custom file
never inherits the stock model's temperature, template switches or decision framing.
Replacing a configured file also drops that file's template and model alias unless
the replacement explicitly supplies its own template. Explicit `request` settings
remain the user's settings.

A custom file requires `local.contextTokens` or `NATLANG_MODEL_CONTEXT_TOKENS`
before startup. Set the positive whole-number per-slot capacity supported by that
model; Natlang does not assume the stock model's capacity for an arbitrary GGUF.
`model-context-required` means this setting is missing. Stock models continue to
use their catalog capacity when no explicit limit is configured. The environment
value overrides `local.contextTokens`. `natlang doctor --json` and `natlang setup`
inspect the same effective files, executable and capacity as execution.

```json
{
  "local": {
    "modelPath": "/path/to/model.gguf",
    "contextTokens": 8192,
    "parallel": 1
  },
  "request": { "chat_template_kwargs": { "enable_thinking": false } }
}
```

Only include template switches supported by the selected model. The resolved
`request.chat_template_kwargs` also becomes the server's rendering default for
decision scoring. It participates in shared-server and warm-state identity, so a
server or saved prompt state cannot be reused under different template contents
or switches. `local.args` cannot override `--chat-template-kwargs`; use the
request setting. Other local settings include `gpuLayers`, `cacheRamMiB`,
`memoryBudgetMiB`, `kvBytesPerToken` and extra llama-server `args`.

In the SDK, `resolveModelChoice(profile)` is deterministic and ignores ambient
model-selection variables. Pass `resolveModelChoice(profile, environment)` when
the environment should customize the profile, or use
`createManagedModelSession(profile, environment)`. A choice already passed to
`createResolvedModelSession(choice, environment)` is authoritative:
`model-configuration-changed` means a late environment override would change it.
Resolve again with the intended environment instead of reusing the old choice.
Named decision and escalation profiles keep their own model, template, context
and decision framing; initial-executor selectors do not rewrite these roles.
A tuned program's automatic native-checkpoint selection also respects an explicit
`NATLANG_MODEL_PATH`.

The same `runtime` controls apply. Endpoint profiles also accept `request` for
raw chat-completion body fields.

The Pi backend translates natlang's model turns and tool calls to provider
formats. Natlang still owns planning, guided tool selection, retries, execution,
and tracing. The managed local and endpoint backends retain direct access to raw
request fields and chat-completion wire behavior. The adapter maps natlang's
required-tool turns to Pi's native tool-choice option for APIs that provide one.
Sampling parameters, including seeds, only reach provider APIs that support
them. Profile JSON cannot carry callbacks or SDK client instances; those remain
programmatic integration points through `@natlang/node/model/pi`.

## Included packages

Four applications in `applications/` ship as packages:

- `@natlang/evidence-console` (`applications/evidence/`): citation-checked answers over local documents;
- `@natlang/log-console` (`applications/logs/`): a JSONL event stream folded into incident state;
- `@natlang/notebook-console` (`applications/notebook/`): dependency-ordered cell execution over SQLite and JavaScript cells (the order among ready cells is a pluggable, crisp by default);
- `@natlang/semantic-terminal` (`applications/terminal/`): natural-language requests mapped to exact workspace recipes.

Each opens with useful starter state; `/help` lists its commands, and file flags
and stdin stay available for scripted use.

## Experimental checkpoint tooling

`natlang setup --native SOURCE` can prepare profiles for research checkpoints and
exports; see [native model tooling and evidence](docs/NATIVE_MODELS.md). Neuralese
training and native-state experiments remain research work. An export or working
server does not establish accuracy, calibration, or readiness for an automation
workflow; qualify a checkpoint on independent tasks before presenting it as ready.
