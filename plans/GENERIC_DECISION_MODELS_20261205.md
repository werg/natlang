# Generic executors with explicit decision models

Date: 2026-12-05. Owner direction: generic models must use an existing decision model; configure one or fail. Small CPU decision models are useful deployment choices.

## Behavior and decomposition

A Natlang program continues to express a judgment as a typed natural-language function. Its declared finite return type supplies the alternatives. The runtime routes that judgment to an actual scorer and checks the result; routing, capability checks, accounting and transport are exact mechanisms, so these changes belong in crisp runtime code. No new natural-language policy is needed.

- Ordinary generation and tool execution use the selected executor.
- A decision readout uses an explicitly configured decision model, or the selected model's existing scoring capability.
- A missing or unsupported scorer is an error with configuration guidance. A generated answer never substitutes for a distribution.
- Public `decide` returns actual scored evidence or throws. Confidence-based standard helpers inherit this contract.
- A score-only model needs no text-generation implementation. Its readouts run without reasoning generation.
- The decision model owns its context limit, reply frame, calibration, adapter and settings. Executor-trained state must not silently cross to a different model.
- Named model overrides and escalation retain their intended model identity; routing must not send an escalated decision straight back to the original decision model.
- Evaluation workers preserve the separate role and charge its actual requests and usage. Resource limits do not disable scoring or re-enable generation fallback.

## Shared mechanism inventory

| Component | Scope |
| --- | --- |
| `ts-host/src/runtime/runtime.ts` | Decision role/type, normalization, public `decide`, refinement judges. |
| `ts-host/src/runtime/kernel.ts` | Thread the chosen role through the common invocation mechanism. |
| `ts-host/src/native/agent.ts` | Mandatory scoring, reasoning/instant selection, errors, per-call model budget. |
| `ts-host/src/model/config.ts`, `ts-host/src/configured-runtime.ts`, `ts-host/src/model/local-server.ts` | Named profile resolution, distinct session lifecycle, scoring settings and sanitized identity. |
| `ts-host/src/contracts.ts`, `ts-host/src/runtime/driver.ts` | Scorer capabilities and wrappers, without fabricated confidence. |
| `ts-host/src/evaluation/*`, optimization callers | Fresh-worker transport of decision role, role accounting, reproducible identity. |
| `ts-host/src/std/policy.ts`, `collections.ts` | Confidence consumers use the mandatory `decide` contract. |
| `ts-host/src/model/system-one.ts` (new) | Thin HTTP adapter for an explicitly selected, externally managed System One decision service. |
| Node, browser, workerd | Share runtime/kernel/agent; score-only driver injection works without a Node-only dependency. |
| Managed llama-server, in-page wllama, Python native engine, SGLang | Existing `DecisionScorer` wire contract remains intact; no model/engine fork change in this work. |
| `spec/SPEC.md`, `NATIVE_PACKAGES.md`, `docs/ADAPTATION.md`, authoring/integration skill references | Mandatory scoring, role configuration, error recovery and changed evaluation behavior. |

## CPU model integration

LiquidAI's public d1 models are purpose-built decision models. Upstream llama.cpp serves supported decision checkpoints through `/v1/systemone`, a different API from chat completions. A profile must explicitly select that protocol; generic chat endpoints are not assumed to implement it. A current external CPU service can be used without replacing Natlang's pinned managed runtime or changing a training process. No weights are downloaded or served as part of this implementation.

The adapter preserves option identity and order, validates a complete probability vector, accounts for reported input usage and zero generated output, and refuses unsupported context or protocol features explicitly. Public model accuracy/calibration claims do not replace measurement on the target Natlang workload.

Primary references:

- https://huggingface.co/LiquidAI/d1-2B-GGUF
- https://huggingface.co/LiquidAI/d1-omni-600M
- https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md

## Verification

Targeted checks cover a generic executor plus a separate scored model, absent/unsupported scorer errors, score-only execution with no generation, model-specific setting isolation, evaluation worker/accounting preservation, confidence helpers and the System One HTTP contract. Tests and builds use the shared host's memory ledger and no GPU inference. The quick main gate precedes publication.

Checkpoint verification: the Node build passed; 170 focused runtime/configuration/refinement/protocol tests and 12 evaluation/source-worker tests passed; 150 Python root-resolution, memory-ledger and model-call-inventory tests passed. Browser type checking and gallery JavaScript syntax checks passed. The required quick push gate passed (source-review manifest, 16 ratchet tests and TypeScript check). The actual local roots and 15 GiB unified-memory reserve remained unchanged. No model was downloaded or queried.

A separate layering check found architectural dependency issues; its core platform graph passed, while its directory-cycle ratchet needs follow-up. This checkpoint does not claim that check passes. The README's typed-RLM presentation and the remaining cleanup continue after the checkpoint.

A preliminary pre-change CPU run passed 53 tests before the memory ledger stopped it when free memory fell below the reserved floor; it was an interrupted run, not a passed suite.
