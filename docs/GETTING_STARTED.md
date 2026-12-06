# Get started with your own models

NatLang embeds typed semantic functions in JavaScript and TypeScript. This guide walks from installation to a working single-model setup, then shows how to add an optional CPU decision scorer for `decide()` probabilities, embed NatLang in JS or TS, configure CLI profiles, and expose host services. See the [README](../README.md) for the language overview and examples.

## 1. Install NatLang

NatLang requires **Node.js 22.13 or newer** (Node **22.15+ / 24** for zero-build `node --import @natlang/node/register` TypeScript execution) and npm.

Install the published CLI and runtime:

```sh
curl -fsSL https://raw.githubusercontent.com/werg/natlang/main/scripts/install.sh | sh
```

Or build from a source checkout (recommended if you want to run the repository's applications or use the latest `main`):

```sh
git clone https://github.com/werg/natlang.git
cd natlang
scripts/setup_dev.sh --node-only
```

Follow the installer's `PATH` instruction if `natlang` is not already on your `PATH`. To embed a source checkout into an existing ESM application (`"type": "module"` in `package.json`), install the local package from your application's directory:

```sh
npm install /absolute/path/to/natlang/npm-packages/node
```

See [Development setup](../DEV_SETUP.md) for contributing to the runtime and running the test suite.

## 2. Choose your model setup

Everything in NatLang — ordinary `nl` functions, `readout: decision` / `readout: instant`, `readout: json`, `Is<T, P>` refinements, and `escalate()` — works out of the box with a single ordinary chat model.

| Role | What it does | How to configure it |
| --- | --- | --- |
| **Executor** (required) | Runs `nl` functions, `readout: json` structured extraction, tool/code steps, refinements, and generative fallback for finite decisions | Export any hosted API key (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`), point at an OpenAI-compatible local server, or run `natlang setup` |
| **Decision model** (optional) | Supplies real option probabilities when you explicitly call `decide(fn, ...)` | A scoring-capable executor (such as `natlang setup`'s managed local model) or a separate CPU scorer |
| **Escalation model** (optional) | Handles low-confidence or high-risk calls via `escalate()` | A named escalation profile (`teacher`) |

### Option A: Zero-config single-model setup (fastest)

Pick whichever fits your workflow:

1. **Hosted provider (zero config):** export any supported API key (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, `GEMINI_API_KEY`, or `GROQ_API_KEY`) and run immediately — no config file or `--model` flag required:

   ```sh
   export OPENAI_API_KEY="..."           # or ANTHROPIC_API_KEY / OPENROUTER_API_KEY / GEMINI_API_KEY / GROQ_API_KEY
   natlang init my-program && cd my-program
   natlang run                           # auto-detects your API key
   natlang run --provider openai         # or select a provider without specifying a model ID
   ```

   In embedded Node/TS code, calling `createNatlangRuntime()` with zero arguments (or `autoModelTurn()`) uses the same environment-variable auto-detection. Pass `--model` (or `autoModelTurn({ provider, model })`) whenever you want to override the default model, or point at any local OpenAI-compatible server via `OPENAI_BASE_URL` (or `EXECUTOR_URL`, `EXECUTOR_MODEL`, and `EXECUTOR_API_KEY`).

2. **Managed local model:** run `natlang setup` once (or set `NATLANG_LOCAL=1` when a hosted key is also in your environment) to prepare NatLang's pinned local `llama.cpp` runtime and stock model. Because the managed local model includes built-in decision scoring, both regular calls and `decide()` work with zero extra setup:

   ```sh
   natlang init my-program && cd my-program
   natlang setup
   natlang run
   ```

### Option B (optional): Add a separate CPU decision scorer for `decide()`

Ordinary hosted chat APIs work for regular calls (using generative fallback for `readout: decision`), but when you explicitly call `decide(fn, ...)` to get probability distributions across allowed answers, NatLang requires a real decision scorer (otherwise `decide()` raises `decision-model-required`).

You can pair any hosted or local executor with a lightweight CPU decision model such as [LiquidAI/d1-2B-GGUF](https://huggingface.co/LiquidAI/d1-2B-GGUF) running on upstream `llama.cpp` (**b11960 / v0.8.0 or newer**). Q4_K_M weights are about 1.1 GB and Q8_0 about 1.85 GB.

Install a compatible [upstream llama.cpp release](https://github.com/ggml-org/llama.cpp/releases) (or follow its [build instructions](https://github.com/ggml-org/llama.cpp/blob/master/docs/build.md)) and start a text-only CPU service using its documented [server options](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md):

```sh
llama-server --version

llama-server -hf LiquidAI/d1-2B-GGUF:Q4_K_M \
  --alias cpu-decisions --host 127.0.0.1 --port 8082 \
  --device none --n-gpu-layers 0 --parallel 1 \
  --ctx-size 8192 --batch-size 8192 --ubatch-size 8192 --no-mmproj
```

The first invocation downloads the weights. Keep `--batch-size` and `--ubatch-size` large enough for the complete decision input.

Verify the model alias and the `/v1/systemone` decision route:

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

The response should include the full option distribution. Start with small return unions such as `"billing" | "technical"`, booleans, or short lists of complete answers, and compose multiple judgments into records using ordinary JavaScript.

> Note: [d1-omni-600M](https://huggingface.co/LiquidAI/d1-omni-600M) is another small CPU-capable candidate, though its PyTorch serving setup differs from the GGUF recipe above.

A model name is the alias recognized by the server; a profile name selects local configuration. For example, `NATLANG_DECISION_MODEL=cpu-decisions` selects the **profile** named `cpu-decisions`, whose `model` field matches the server's alias.

## 3. Embed in JavaScript or TypeScript

### Zero-build TypeScript (`@natlang/node/register` and bundler plugins)

Export any supported hosted API key and call `createNatlangRuntime()` with zero arguments (or `autoModelTurn({ provider, model })` to choose a model explicitly):

```ts
// app.ts
import { createNatlangRuntime, nl } from '@natlang/node';
import extract from './extract.nl';

const summarize = nl<(text: string) => string>`Summarize text in one sentence.`;

const runtime = createNatlangRuntime(); // auto-detects OPENAI_API_KEY, ANTHROPIC_API_KEY, etc.

try {
  const result = await runtime.run(async () => {
    const fields = await extract('Billed twice for order #4821.');
    return { ...fields, summary: await summarize('Billed twice for order #4821.') };
  });
  console.log(result);
} finally {
  runtime.close();
}
```

- **Node 22.15+ / 24 direct execution:** run inline `nl` expressions and `.nl` imports straight from TypeScript with no build step:

  ```sh
  node --import @natlang/node/register app.ts
  ```

- **Vite, esbuild, or Next.js bundler plugins:** drop `natlangVitePlugin()` or `natlangEsbuildPlugin()` from `@natlang/node/plugins` into your existing build configuration so both inline `nl` expressions and `.nl` modules compile transparently:

  ```ts
  // vite.config.ts
  import { natlangVitePlugin } from '@natlang/node/plugins';
  export default { plugins: [natlangVitePlugin()] };

  // esbuild
  import { natlangEsbuildPlugin } from '@natlang/node/plugins';
  await esbuild.build({ entryPoints: ['src/app.ts'], bundle: true, plugins: [natlangEsbuildPlugin()] });
  ```

- **Ahead-of-time compilation (`natlang build`):** if you prefer pre-compiled plain JavaScript output, run `natlang build . --out dist` (or `buildProject({ project: '.', outDir: 'dist' })`) in an ESM project (`"type": "module"`). Plain `tsc`, `tsx`, or bare Node type-stripping without `--import @natlang/node/register` or a plugin does not lower inline `nl` expressions.

### Fast typed extraction with `readout: json`

For pure extraction functions that return typed records or arrays without needing tools or multi-step code execution, declare `readout: json` in front matter (alongside `readout: decision` / `readout: instant` for finite choices):

```yaml
---
args:
  ticket: Untrusted<string>
returns: { team: "billing" | "technical", orderId: string | null }
readout: json
---
Extract the responsible team and any orderId mentioned in ticket.
```

`readout: json` performs a compact single-turn JSON readout with strict runtime type validation and automatic repair, avoiding unnecessary REPL tool-loop overhead.

### Plain JavaScript (`defineNatlang`)

`defineNatlang(source)` parses a signature and instructions at runtime — no loader or compiler step required. Copy the [plain JavaScript example](../README.md#plain-javascript-definenatlang) from the README and run it directly with `node`.

Open a task with `runtime.run(() => ...)`; nested NatLang calls inside it inherit the active runtime and compose with ordinary functions, arrays, promises, and records.

When you attach a decision scorer and call `decide(route, ticket)`, pass the finite NatLang function itself (not an outer JS wrapper). Its result has `{ value, probabilities: [{ value, probability }], confidence, scored: true }`.

Close the runtime in a `finally` block (or on application shutdown in a long-lived server, reusing the runtime across separate `runtime.run` calls).

### Ahead-of-time `tsconfig.json` and scored inline lambdas

For `natlang build . --out dist` in an ESM project (`"type": "module"`), a minimal `tsconfig.json` is:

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

For an inline finite lambda such as `nl<(ticket: string) => 'billing' | 'technical'>`, a union return type alone uses the default `declared` mode. To opt eligible inline finite lambdas into scored readouts for `decide()`, enable `decisionReadout: 'finite-returns'` on the executor and attach your `decisionModel`:

```js
const runtime = createNatlangRuntime({
  model: {
    driver: openAICompatibleModelTurn({ endpoint: executorUrl, model: executorModel }),
    decisionReadout: 'finite-returns',
  },
  decisionModel: cpuDecisionModel,
});
```

Named `.nl` functions opt in explicitly with `readout: decision` (or `readout: json` for single-call typed extraction) in their front matter. For larger instructions, place the signature and prose in a `.nl` file and load it with `loadNatlang` or import it directly. See the [runtime guide](../ts-host/README.md) and [host integration reference](../skills/natlang-integration/references/hosts.md).

## 4. Configure CLI profiles

Profiles live in `config.json` inside NatLang's configuration directory (`~/.config/natlang` on Linux, or `NATLANG_CONFIG_HOME`). For a project-local config directory (keep it out of Git):

```sh
export NATLANG_CONFIG_HOME="$PWD/.natlang-config"
mkdir -p "$NATLANG_CONFIG_HOME"
```

Create `$NATLANG_CONFIG_HOME/config.json`. To use a single model, omit `decisionModel` and the `cpu-decisions` profile; include them when you want an external CPU scorer for `decide()`:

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

Keep API keys in environment variables (such as `EXECUTOR_API_KEY` or `OPENAI_API_KEY`) rather than source or config files. Then run the standard CLI loop:

```sh
natlang doctor
natlang check
natlang run
natlang test
natlang dev
```

Use `--profile NAME` or `NATLANG_PROFILE` to switch profiles, and `NATLANG_DECISION_MODEL` to override the scoring profile. See the [full configuration reference](../NATIVE_PACKAGES.md#authority-and-the-model-runtime) for provider authentication, concurrency, and precedence.

To reuse the same CLI profiles in embedded Node code, call `await natlangRuntime({ programRoot })` and `await runtime.close()` when finished.

## 5. Expose host services

Expose databases, APIs, and other application capabilities as typed host services so natural-language functions can call them directly from generated code:

```js
const runtime = createNatlangRuntime({
  model,
  services: { records },
  serviceDeclarations: {
    records: 'export function lookup(id: string): Promise<{ text: string }>;',
  },
});
```

Use service scopes to restrict which functions can call a given capability, and keep exact validation and external writes in host code. When running calls in parallel, bound concurrency to match your server's capacity (`concurrency` in your profile or `NATLANG_CONCURRENCY`).

## 6. Inspect, test, and improve

Every call is recorded with an ID so you can inspect traces, save expected outputs as regression tests, and open the visual dashboard:

```sh
natlang traces show CALL_ID
natlang traces fix CALL_ID --expected '"reply"'
natlang test
natlang dashboard --root . --open
```

For systematic evaluation and prompt optimization with held-out confirmation sets and rollback, see [Evaluation and adaptation](ADAPTATION.md). When evaluating with a decision model, give it a stable `id` and update it whenever weights, tokenizer, or serving settings change.

## Troubleshooting

| Symptom | Action |
| --- | --- |
| `decision-model-required` | `decide()` needs a real decision scorer. Use `natlang setup`'s managed local model, a scoring-capable executor, or configure a separate decision scorer (see Option B above). |
| `systemone-decision-unsupported` | The System One adapter scores complete text choices. Decompose large multi-field records into smaller finite decisions or use a backend that supports conditional field scoring. |
| `decision-model-identity-required` | Set a stable `id` on your `decisionModel` configuration before running evaluation suites or resuming saved adaptation runs. |
| `decision-input-unrepresentable` | Pass plain JSON-serializable data without circular references, opaque handles, or non-enumerable accessors (or use a tool-capable function to inspect complex objects). |
| An `nl` expression reports it is uncompiled | Run with `node --import @natlang/node/register`, add `natlangVitePlugin()` / `natlangEsbuildPlugin()` from `@natlang/node/plugins`, compile with `natlang build` / `buildProject`, or use `defineNatlang` in plain JavaScript. |
| A function reports there is no active task | Invoke NatLang functions inside `runtime.run(...)` (or bind callbacks with the task binding API). |
| Context length exceeded | Set `contextTokens` to your server's real limit, reduce or chunk inputs explicitly, or inspect large data via a tool-capable function. |
| Results change after a model or server update | Pin your model/tokenizer/backend revision and rerun `natlang test` or your evaluation suite. |
