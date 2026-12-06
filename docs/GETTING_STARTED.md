# Get started with your own models

NatLang embeds semantic functions in JavaScript and TypeScript. This guide takes you from a checkout to a configured
application, then covers the practical controls for repeatable work. The [README](../README.md) explains the typed-RLM
design and contains complete executable examples.

## 1. Install the current runtime

Use Node.js **22.13 or newer** and npm:

```sh
git clone https://github.com/werg/natlang.git
cd natlang
scripts/setup_dev.sh --node-only
```

Follow the installer's PATH instruction. This builds the current Node package and installs the checkout's
`natlang` command. The new independent decision-model APIs are in current source; do not assume an older published
package contains them.

For an existing ESM application, install the built local package from that application's directory:

```sh
npm install /absolute/path/to/natlang/npm-packages/node
```

Use `"type": "module"` in the application's package.json. Ordinary JavaScript can import `defineNatlang` and
`createNatlangRuntime` immediately. Inline TypeScript `nl` expressions require `natlang build`, as described below.
The [development guide](../DEV_SETUP.md) covers contributing and builds on machines shared with training.

## 2. Choose the model roles

| Role | Required capability | How you configure it |
| --- | --- | --- |
| Executor | Text generation and the tool/code protocol needed by your functions | A local or hosted endpoint, a supported provider, or your own model driver |
| Decision model | Actual scores for every allowed finite answer | The executor's supported scorer, a separate scoring profile, or an SDK `DecisionScorer` |
| Optional stronger model | The operations you delegate or escalate to it | A named model or escalation profile with its own declared capabilities |

An executor that only generates JSON does not supply decision probabilities. A missing or unsupported scorer raises
`decision-model-required`. The two roles may use the same existing model if its serving backend really supports
scoring. Otherwise configure a separate decision service.

A model name is the alias recognized by the service; a profile name selects local configuration. For example,
`NATLANG_DECISION_MODEL=cpu-decisions` selects the **profile** named `cpu-decisions`, whose `model` field identifies
the service's actual model.

### A CPU decision service

[LiquidAI/d1-2B-GGUF](https://huggingface.co/LiquidAI/d1-2B-GGUF) is a practical starting candidate with published CPU
support. Its card requires upstream llama.cpp **b11960 / v0.8.0 or newer**. Q4_K_M weights are about 1.1 GB and Q8_0
about 1.85 GB; runtime memory also includes model state, working buffers and context. NatLang has not established
your machine's latency, memory requirement or task accuracy. A [measured CPU qualification](benchmarks/systemone-cpu-dev-20261206/README.md)
used Q4_K_M and four CPU threads: both typed and flat scoring worked on 12 short synthetic decisions;
the typed path used more prompt tokens and time. This is not a workload-wide accuracy or calibration result.

Install a compatible [upstream llama.cpp release](https://github.com/ggml-org/llama.cpp/releases) or follow its
[build instructions](https://github.com/ggml-org/llama.cpp/blob/master/docs/build.md), then start a text-only CPU
service. The command below uses the documented [server options](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md):

```sh
llama-server --version

llama-server -hf LiquidAI/d1-2B-GGUF:Q4_K_M \
  --alias cpu-decisions --host 127.0.0.1 --port 8082 \
  --device none --n-gpu-layers 0 --parallel 1 \
  --ctx-size 8192 --batch-size 8192 --ubatch-size 8192 --no-mmproj
```

The first invocation can download weights. The batch sizes must accommodate the complete decision input. The public
model card is authoritative for supported engine versions and modalities; NatLang's System One adapter currently
handles complete text choices. A pre-existing NatLang-managed binary is not automatically compatible with this
upstream protocol.

Check the alias and the actual decision route:

```sh
curl --fail http://127.0.0.1:8082/v1/models

curl --fail http://127.0.0.1:8082/v1/systemone \
  -H 'Content-Type: application/json' \
  -d '{
    "model": "cpu-decisions",
    "state": "Please correct the duplicate invoice charge.",
    "questions": {
      "team": {
        "type": "choice",
        "instructions": "Choose the responsible support team.",
        "criteria": {"billing": "Invoices and payments", "technical": "Product faults"}
      }
    }
  }'
```

The decision response should contain the complete option distribution. This connectivity check is not a calibration
test. Choose escalation thresholds using independent examples from your own workflow.

Start with a small return union such as `"billing" | "technical"`, a boolean, or another short list of complete
answers. Compose several such judgments into a record using ordinary JavaScript. The System One adapter supports
complete text alternatives; a large record domain that needs conditional, field-by-field scoring requires a
compatible scorer or an explicit decomposition into smaller functions. It does not silently drop alternatives.

[d1-omni-600M](https://huggingface.co/LiquidAI/d1-omni-600M) is another smaller CPU-capable model to investigate.
Its published PyTorch/custom-code deployment differs from the GGUF recipe above; verify its serving interface before
using it as a drop-in service. The d1-2B recipe is the documented System One setup here.

### Your executor

Start your chosen executor with its own supported server, or use an existing hosted service. For an OpenAI-compatible
server, obtain its base URL and exact model alias from `GET /v1/models`. It must implement the tool calls needed by
NatLang's executing functions. An OpenAI-compatible URL alone does not establish scoring support.

The README's JavaScript example uses:

```sh
export EXECUTOR_URL="http://127.0.0.1:8081"
export EXECUTOR_MODEL="your-executor"
export DECISION_URL="http://127.0.0.1:8082"
export DECISION_MODEL="cpu-decisions"
```

Set `EXECUTOR_API_KEY` and `DECISION_API_KEY` in the process environment if those services require authentication.
The example passes them to the SDK; keep keys out of source, prompts and result files.

## 3. Embed it in JavaScript or TypeScript

### Plain JavaScript

Copy the complete [agent.mjs example](../README.md#embed-a-callable-agent-in-plain-javascript). It defines a typed
routing lambda and a summary lambda, configures both roles, and exposes a normal asynchronous `supportAgent(ticket)`
function. Execute it with:

```sh
node agent.mjs
```

`defineNatlang(source)` parses a signature and instructions at runtime. There is no separate NatLang compilation
step for that API. The application opens a task with `runtime.run(() => ...)`; calls inside it inherit the runtime
and can be composed with ordinary functions, arrays, promises and records.

`decide(route, ticket)` takes the actual finite NatLang callable. Its result has
`value`, `probabilities: [{ value, probability }]`, `confidence` for the chosen value, and `scored: true`.
Call a JavaScript orchestration wrapper normally rather than passing that wrapper to `decide`.

Close the direct runtime in a `finally` block. In a long-lived application, reuse a runtime for separate
`runtime.run` tasks, then close it when the application shuts down. External model services have their own lifecycle.

### Inline TypeScript lambdas

Use `nl<(text: string) => string>` for a typed lambda with prose as its body. The README supplies a complete
`src/brief.ts`, NodeNext tsconfig and calling host.

```sh
natlang build . --out dist
```

Import the emitted `dist/brief.js` from your application and call it inside `runtime.run`. Plain `tsc`, `tsx`
or Node TypeScript stripping cannot lower the `nl` intrinsic. The programmatic equivalent is
`buildProject({ project: '.', outDir: 'dist' })`.

For an inline finite lambda such as `nl<(ticket: string) => 'billing' | 'technical'>`, a union return type alone
does not opt into a scored readout. To use it with `decide`, enable finite-return inference in the executor's
model configuration and keep the real `decisionModel` configuration:

```js
const runtime = createNatlangRuntime({
  model: {
    driver: openAICompatibleModelTurn({ endpoint: executorUrl, model: executorModel }),
    decisionReadout: 'finite-returns',
  },
  decisionModel: cpuDecisionModel,
});
```

Here `executorUrl`, `executorModel` and `cpuDecisionModel` are the configured values from your host. This mode
applies to eligible finite functions without helpers or live values; an open `string` result still uses generation.
The default mode is `declared`. `decide` observes the target function's actual scores and errors when there is no
scored readout; it does not turn an ordinary finite-returning function into a decision. A `.nl` function can instead
opt in explicitly with `readout: decision`, as the README's plain-JavaScript routing example does.

For larger instructions, put the signature and prose in a `.nl` file. Load it directly with `loadNatlang`, or import
it from compiled TypeScript. A companion callable folder exposes only the helper functions available to that lambda.
See the [runtime guide](../ts-host/README.md) and [host integration reference](../skills/natlang-integration/references/hosts.md).

## 4. Configure the CLI

Create a project with `natlang init my-program` and work inside it. Profiles are read from `config.json` in the
NatLang configuration directory. For an explicit project-local configuration directory:

```sh
export NATLANG_CONFIG_HOME="$PWD/.natlang-config"
mkdir -p "$NATLANG_CONFIG_HOME"
```

Create or merge the following into `$NATLANG_CONFIG_HOME/config.json`. Replace the executor alias with the service's
actual name:

```json
{
  "defaultProfile": "executor",
  "profiles": {
    "executor": {
      "endpoint": "http://127.0.0.1:8081",
      "model": "your-executor",
      "apiKeyEnv": "EXECUTOR_API_KEY",
      "decisionModel": "cpu-decisions"
    },
    "cpu-decisions": {
      "endpoint": "http://127.0.0.1:8082",
      "model": "cpu-decisions",
      "apiKeyEnv": "DECISION_API_KEY",
      "decisionProtocol": "systemone",
      "runtime": { "decisionSamples": 0, "contextTokens": 8192 }
    }
  }
}
```

Keep project-local machine configuration out of Git. The System One profile is score-only and uses instant readouts.
For other scoring backends, choose a supported native scoring API or prompt log-probabilities.

```sh
natlang doctor
natlang check
natlang run
natlang test
natlang dev
```

`check` validates source without inference. `run` and `test` call the configured models; the starter's saved
routing cases are in `examples.json`. `dev` reruns after edits. Use `--profile NAME` or `NATLANG_PROFILE` to
choose a profile, and `NATLANG_DECISION_MODEL` to override the selected scoring profile. The
[full configuration reference](../NATIVE_PACKAGES.md#authority-and-the-model-runtime) explains provider authentication,
request fields, concurrency, managed models and precedence.

To embed those same profiles, use `await natlangRuntime({ programRoot })`, call through the returned `runtime`,
and `await` its `close()` when finished. This is the profile-aware counterpart to configuring
`createNatlangRuntime` with drivers yourself.

## 5. Expose useful application capabilities

Expose databases, APIs and other outside operations as host services. The host supplies the actual implementation
and its type declaration; a natural-language function can call it from generated code:

```js
const runtime = createNatlangRuntime({
  model,
  decisionModel,
  services: { records },
  serviceDeclarations: {
    records: 'export function lookup(id: string): Promise<{ text: string }>;',
  },
});
```

Here `model`, `decisionModel` and `records` are your configured objects. Use service scopes to limit which functions
may invoke a capability. Keep exact validation and committing external changes in host code. Types check the returned
shape; workflow tests establish whether judgments and effects are correct.

Ordinary JS/TS composition is useful for repeated work: collect inputs once, call a focused semantic function for each
relevant item, and reuse exact transformations and the verified program. Bound parallel calls to match the server's
capacity; configured endpoint profiles support `concurrency` / `NATLANG_CONCURRENCY`. Include scorer requests when
sizing capacity.

## 6. Inspect, test and improve

```sh
natlang traces show CALL_ID
natlang traces fix CALL_ID --expected '"reply"'
natlang test
natlang dashboard --root . --open
```

The correction above uses the starter router's `reply` label. Use a value allowed by your own function's return type.
A saved correction joins your test cases; it does not change model weights automatically.

Keep support examples, development cases and final confirmation inputs separate. Record the executor/scorer identity,
prompt/program version, token and request use, failures, latency and external effects. Evaluation and optimization
require a stable decision-model ID or full identity: change it when weights, tokenizer or relevant serving settings
change. See [evaluation and adaptation](ADAPTATION.md) for frozen artifacts, confirmation, activation and rollback.

## Troubleshooting

| Symptom | Action |
| --- | --- |
| `decision-model-required` | Configure a real scorer, or use a backend with supported scoring; verify the score route and model alias. |
| `systemone-decision-unsupported` | Use complete text choices on this adapter; select a compatible backend for unsupported state, media or partial-record scoring. |
| `decision-model-identity-required` | Declare a stable ID/revision or full configuration identity before evaluation or resuming saved work. |
| `decision-input-unrepresentable` | Pass complete ordinary data or a supported payload. Remove cycles, opaque handles or hidden/accessor fields, or use a tool-capable function to inspect them. Finite readouts cannot recover omitted evidence. Remove the obsolete `NATLANG_READOUT_WHOLE_VALUES=0` setting. |
| An `nl` expression reports it is uncompiled | Build with `natlang build` / `buildProject`, or use `defineNatlang` in plain JavaScript. |
| A function reports there is no active task | Call it inside `runtime.run`; use the documented binding API for callbacks. |
| The context is too long | Use the actual serving capacity, explicitly reduce/decompose the input, and inspect what was sent. Finite decisions send complete values; provider overflow is an error, with no shortened retry. Tool-capable functions can inspect paged values. Unknown capacity needs an explicit setting. |
| Results change after an endpoint update | Freeze the model/tokenizer/backend revision and rerun evaluation; the same URL is not the same model identity. |
| A test fails despite well-formed output | Inspect its trace and external outcome. Passing a type check does not establish a correct semantic judgment. |

For a repeat-workflow study, [harness benchmarks](HARNESS_BENCHMARKS.md) describes the external suites, fair controls,
authoring costs and evidence needed before claiming an improvement.
