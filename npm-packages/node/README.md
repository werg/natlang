# `@natlang/node`

The Node.js runtime and compiler for NatLang: `nl`, `defineNatlang`, `iterateOn`, `createNatlangRuntime`, `autoModelTurn`, drop-in TypeScript loader (`@natlang/node/register`), Vite/esbuild plugins (`@natlang/node/plugins`), named `.nl` loading, `buildProject` / `checkProject`, callable folders, host services, traces, managed local model sessions, Pi provider sessions, and `.nlpkg` package APIs. Install `@natlang/cli` for the `natlang` command.

## Quick start (zero config)

Export any hosted provider API key (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, `GEMINI_API_KEY`, or `GROQ_API_KEY`) and call `createNatlangRuntime()` with zero arguments — no config file required. Ordinary `nl` functions, `readout: decision` / `readout: instant`, `readout: json`, `Is<T, P>` refinements, and `escalate()` all work out of the box with a single model:

```ts
import { createNatlangRuntime, defineNatlang } from '@natlang/node';

const extract = defineNatlang(`---
args: { text: string }
returns: { topic: string, urgent: boolean }
readout: json
---
Identify the topic and whether text is urgent.
`, { name: 'extract' });

const runtime = createNatlangRuntime(); // auto-detects your hosted API key (set NATLANG_LOCAL=1 for the managed local model)

try {
  console.log(await runtime.run(() => extract('Checkout is returning 500 errors in production.')));
} finally {
  runtime.close();
}
```

Use `autoModelTurn({ provider, model })` to select a specific provider or model explicitly, or `createManagedModelSession(profile)` for explicit session lifecycle control (`endpoint` for any OpenAI-compatible server, `provider` + `model` for Pi providers, or neither for NatLang's managed local model — sessions stay lazy until `prepare()` or the first model turn).

## Zero-build TypeScript loaders & bundler plugins

Run inline `nl` expressions and `.nl` imports directly without a separate `natlang build` step:

- **Node 22.15+ / 24 (`@natlang/node/register`):**

  ```sh
  node --import @natlang/node/register app.ts
  ```

- **Vite, esbuild, or Next.js (`@natlang/node/plugins`):**

  ```ts
  // vite.config.ts
  import { natlangVitePlugin } from '@natlang/node/plugins';
  export default { plugins: [natlangVitePlugin()] };

  // esbuild
  import { natlangEsbuildPlugin } from '@natlang/node/plugins';
  await esbuild.build({ entryPoints: ['src/app.ts'], bundle: true, plugins: [natlangEsbuildPlugin()] });
  ```

Pure extraction functions returning typed records or arrays can declare `readout: json` (alongside `readout: decision` / `readout: instant` for finite choices) for a fast single-turn JSON readout with strict runtime validation and automatic repair.

## Optional: separate decision scorer

Explicitly calling `decide(fn, ...)` to retrieve option probabilities uses a real decision scorer — either a scoring-capable executor (such as NatLang's managed local model) or a separate CPU decision service such as `LiquidAI/d1-2B-GGUF` on upstream `llama.cpp`:

```ts
import { createManagedModelSession, createNatlangRuntime } from '@natlang/node';
import { systemOneDecisionScorer } from '@natlang/node/model';

const session = createManagedModelSession({ provider: 'anthropic', model: 'MODEL_ID' });
const cpuScorer = systemOneDecisionScorer({
  endpoint: 'http://127.0.0.1:8082',
  model: 'cpu-decisions',
});
const runtime = createNatlangRuntime({
  model: (request, signal) => session.turn(request, signal),
  decisionModel: { decide: cpuScorer, id: 'cpu-decisions-v1', contextTokens: 8192 },
});

try {
  await session.prepare();
  // await runtime.run(() => decide(route, ticket));
} finally {
  runtime.close();
  await session.close();
}
```

See [Getting started](https://github.com/werg/natlang/blob/main/docs/GETTING_STARTED.md) and [separate decision-model setup](https://github.com/werg/natlang/blob/main/NATIVE_PACKAGES.md#a-separate-decision-model) for launching and configuring the CPU scorer.

## Configuration and adaptation

`loadModelConfiguration`, `resolveModelChoice`, and `createResolvedModelSession` expose the CLI's profile selection and validation for applications that want the same precedence. The `@natlang/node/model/pi` subpath exposes the lower-level Pi backend for programmatic provider hooks.

- [Model configuration guide](https://github.com/werg/natlang/blob/main/NATIVE_PACKAGES.md#authority-and-the-model-runtime) — profile fields, credentials, and runtime options
- [Adaptation guide](https://github.com/werg/natlang/blob/main/docs/ADAPTATION.md) — evaluation suites, prompt optimization, confirmation, and rollback
