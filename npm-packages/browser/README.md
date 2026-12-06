# `@natlang/browser`

The browser runtime and in-page compiler for NatLang, including the local WebGPU/WASM model loader (`loadBrowserLocalModel`), `EventLoop`, `BrowserDomRenderer`, and playground project utilities. Serve `natlang.js` alongside its sibling `wllama.wasm`, `wllama-compat.js`, and `wllama-compat.wasm` from the same origin.

Ordinary model drivers work out of the box for regular calls, `readout: decision`, `Is<T, P>` refinements, and `escalate()`. When you explicitly call `decide(fn, ...)` for option probabilities, use either a scoring-capable model driver or pass `decisionModel: { decide, id, contextTokens }` to `createNatlangRuntime` (any external scoring endpoint must be reachable from the browser and allow the application's origin; see [decision-model setup](https://github.com/werg/natlang/blob/main/NATIVE_PACKAGES.md#a-separate-decision-model)).

## Adaptation

Import `parseAdaptation` and `bindAdaptation` from the browser root, supply embedded program metadata and an explicit executor identity, and select a binding through the runtime or task options (`adaptation: null` restores authored instructions). The browser package supports consuming portable adaptation artifacts; optimization and evaluation workers run in Node. See the [adaptation guide](https://github.com/werg/natlang/blob/main/docs/ADAPTATION.md).
