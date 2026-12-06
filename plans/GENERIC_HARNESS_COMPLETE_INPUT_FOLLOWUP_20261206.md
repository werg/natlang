# Complete-input development follow-up — 2026-12-06

**Status:** prepared; execution requires a separately recorded root release and the final tested, pushed code revision. This follow-up must wait until the registered confirmation run is terminal. It does not change that confirmation's code, instructions, data, or interpretation.

## Purpose and scope

Check whether the corrected finite-readout path supplies complete input evidence and preserves genuine finite scoring on the **same eight development documents** already used in the generic-harness pilot. Report their task outcomes and costs descriptively alongside the preserved pilot. This is a diagnostic development comparison, not another confirmation test or a new superiority claim.

Use the first eight cases, in their original order, from the existing `contractnli-text-workflow-v1` development projection with policy `v1`. Do not reproject, resample, replace failed cases, open new held data, or choose cases based on results. The projected case-file SHA256 is `1d24f42747487af4a5f36e0dbb184dacd8ef14f18d4b267c95d6583a89612cd8`; the original source split manifest SHA256 is `5ba8f85f6f50e4b02d104307c71ea0c199bd3cd1bc85931a81cd34e4d9313b37`.

There is one arm: **NatLang instant**, with zero reasoning samples. Use the existing default instruction carried by those actor files, unchanged. No authored instruction is substituted, and no author model is invoked. Use the same frozen stock `LiquidAI/LFM3-1.7B` snapshot, `40ebe0aa6662c9d40389c2f5d565b6a2c6aebacd`, with the existing tokenizer, BF16 weights, server revision and sampling configuration.

The baseline is the preserved eight-document NatLang-instant arm from execution revision `d6906d2fffab5e2ed6bf94fc1989f91c6481c405`. The follow-up must use a fresh immutable pin of the final tested and pushed complete-input implementation, including its `complete-values/v2` evidence identity. Record the exact new revision, clean state, source/runtime hashes, instruction hashes and model/server identity before dispatch. The final revision is deliberately not invented here.

## Operational assertions

For each successful scored cell, verify these properties from the captured requests and authoritative backend receipts:

- Every one of the six clause readouts contains the complete reconstructed document and that clause's complete hypothesis. Preserve instruction and actor-file custody; shortening is not an allowed repair.
- Quality execution issues no sampled generation or reasoning requests. The six readouts each score the three declared choices using the actual configured scorer. There is no generated-label substitute, alternate scorer, retry, or prompt revision.
- Each resulting distribution has three finite probabilities in `[0, 1]`, sums to one within numerical tolerance, and is derived from the recorded genuine scores. Do not treat a confidence label as scoring evidence.
- All native requests are accounted for. On the existing causal scoring bridge, a successful cell uses 18 option forwards. Its one-token scoring triggers remain visible in physical generated-token totals even though the quality arm samples no prose.
- Leases, process identities, isolation and token accounting remain valid. No other model route or case key may be used.

An explicit capacity or representation failure is retained as a failed cell with its actual consumed work. A partially dispatched failure retains all earlier work. Do not remove failures, silently shorten the document, substitute a model, or rerun a case to improve its result. Distinguish an honest failure from a successful score made with missing evidence.

## Resource and release boundary

Use a separate CPU bridge and fresh identity, usage and admission files. Its aggregate caps are **300 native requests and 5,000,000 reserved tokens**. A four-request health check is separate setup work; eight successful quality cells need 144 score forwards. Unused allowance does not authorize extra cases or retries.

Keep the original per-case settings: 32 native calls, 500,000 reserved tokens, 16,384 generated tokens, 16,384 context tokens, 24 score options, 4,096 output tokens per call, 600 seconds per case, 120 seconds per request, temperature zero, and the same recorded seeds. Preserve the existing shared-machine admission reserve.

The existing GPU server's original deadline remains **2026-12-06 01:13:17.548 UTC**, Unix `1796519597.5484147`. Do not restart, replace or extend it for this follow-up. Root must record the available window and release this bounded run after confirmation is terminal. Bind the new bridge and coordinator to that original absolute deadline. If the run cannot be admitted, defer it. If an admitted run is interrupted, preserve every receipt and report it as incomplete; do not renew or retry it to finish.

## Reporting

Report all eight outcomes, failures and costs, including actual prompt work across option forwards, trigger tokens, reserved tokens and wall time. Compare them descriptively with the preserved default-instruction pilot. Keep the two implementations' input-capacity behavior visible. This small, already-used development set does not establish a general automation advantage.

ContractNLI exposure during model pretraining is unknown, and ContractNLI appeared in prior local training. The six-hypothesis-plus-disposition projection is not the official ContractNLI score. The earlier [confirmation registration](GENERIC_HARNESS_CONFIRMATION_20261205.md) remains unchanged, with its own complete paired result and interpretation.

The private config wrapper is intentionally unexecutable until the final code pin and root release are recorded. Machine routes, local paths and credentials remain outside this public plan. Follow [Research operations](../docs/RESEARCH_OPERATIONS.md) for admission, provenance and held-data custody.
