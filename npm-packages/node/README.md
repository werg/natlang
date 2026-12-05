# `@natlang/node`

The Node.js runtime and compiler for natlang: `nl`, `iterateOn`,
`createNatlangRuntime`, named `.nl` loading, `buildProject` / `checkProject`,
folders, services, traces, `EventLoop` and terminal utilities, the managed local
model session, Pi provider sessions, and `.nlpkg` package APIs. Install
`@natlang/cli` for the `natlang` command. The current adaptation APIs and
implementation status are in the [adaptation guide](../../docs/ADAPTATION.md).

The model API discovers and validates explicit, natlang-managed, and PATH
llama.cpp runtimes. Sessions stay lazy until `prepare()` or the first model turn.

`createManagedModelSession(profile)` accepts the same model profile fields as
the CLI: neither `endpoint` nor `provider` for natlang's managed local model,
`endpoint` for an OpenAI-compatible service, or `provider` and `model` for Pi.
Use `session.turn` as a `ModelDriver`, and close the session after the runtime.
For finite judgments, configure a real decision model as well; missing or
unsupported scoring raises `decision-model-required`. This example uses a hosted
executor and an independently running CPU decision service:

```ts
import { createManagedModelSession, createNatlangRuntime } from '@natlang/node';
import { systemOneDecisionScorer } from '@natlang/node/model';

const session = createManagedModelSession({ provider: 'anthropic', model: 'MODEL_ID' });
const cpuScorer = systemOneDecisionScorer({
  endpoint: 'http://127.0.0.1:8082', model: 'cpu-decisions',
});
const runtime = createNatlangRuntime({
  model: (request, signal) => session.turn(request, signal),
  decisionModel: { decide: cpuScorer, id: 'cpu-decisions-v1', contextTokens: 8192 },
});
try {
  await session.prepare();
  // await runtime.run(() => ...);
} finally {
  runtime.close();
  await session.close();
}
```

The CPU endpoint must already serve a decision checkpoint through `/v1/systemone`;
this code does not install or start it. Match the model alias and context limit to
the service, and evaluate its scores on independent examples for your workflow.
See [decision-model setup](https://github.com/werg/natlang/blob/main/NATIVE_PACKAGES.md#a-separate-decision-model).

`loadModelConfiguration`, `resolveModelChoice`, and `createResolvedModelSession`
expose the CLI's selection and validation for applications that need the same
precedence. The `@natlang/node/model/pi` subpath exposes the lower-level Pi
backend for programmatic provider hooks. See the repository's
[model configuration guide](https://github.com/werg/natlang/blob/main/NATIVE_PACKAGES.md#authority-and-the-model-runtime)
for profile fields, credentials, and option behavior.
