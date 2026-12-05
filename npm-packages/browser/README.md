# `@natlang/browser`

The browser runtime and in-page compiler for natlang, with the local WebGPU/WASM
model loader (`loadBrowserLocalModel`), `EventLoop`, `BrowserDomRenderer`, and
playground project utilities. Serve `natlang.js` with its sibling `wllama.wasm`,
`wllama-compat.js`, and `wllama-compat.wasm` from the same origin.

Use an ordinary model driver for generation and a real decision model for finite
judgments. A driver with supported scoring can fill both roles, or a host can
supply `decisionModel: { decide, id, contextTokens }` to `createNatlangRuntime`.
Missing or unsupported scoring raises `decision-model-required`. An external
scoring service must be reachable from the browser and allow the application's
origin; see [decision-model setup](https://github.com/werg/natlang/blob/main/NATIVE_PACKAGES.md#a-separate-decision-model).

## Adaptation

Import `parseAdaptation` and `bindAdaptation` from the browser root, supply embedded
program metadata and an explicit executor identity, and select a binding through
the runtime or task options. `adaptation: null` restores authored instructions.
The browser includes portable artifact consumption; optimization and evaluation
workers are Node APIs. See the [adaptation guide](../../docs/ADAPTATION.md).
