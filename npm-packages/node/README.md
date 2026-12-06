# `@natlang/node`

The Node.js runtime and compiler for NatLang: `nl`, `defineNatlang`, `iterateOn`, `createNatlangRuntime`, named `.nl` loading, `buildProject` / `checkProject`, callable folders, host services, traces, managed local model sessions, Pi provider sessions, and `.nlpkg` package APIs. Install `@natlang/cli` for the `natlang` command.

## Quick start

Ordinary `nl` functions, `readout: decision`, `Is<T, P>` refinements, and `escalate()` work out of the box with a single hosted or local model:

```ts
import {
  createManagedModelSession, createNatlangRuntime, defineNatlang,
} from '@natlang/node';

const summarize = defineNatlang(`---
args: { text: string }
returns: string
---
Summarize text in one sentence.
`, { name: 'summarize' });

const session = createManagedModelSession({ provider: 'anthropic', model: 'MODEL_ID' });
const runtime = createNatlangRuntime({ model: (req, signal) => session.turn(req, signal) });

try {
  await session.prepare();
  console.log(await runtime.run(() => summarize('NatLang embeds typed prompts as JS/TS functions.')));
} finally {
  runtime.close();
  await session.close();
}
```

`createManagedModelSession(profile)` accepts the same model profile fields as the CLI: neither `endpoint` nor `provider` for NatLang's managed local model, `endpoint` for any OpenAI-compatible server, or `provider` and `model` for Pi providers (OpenAI, Anthropic, Google, etc.). Sessions stay lazy until `prepare()` or the first model turn.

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
