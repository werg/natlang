# Scoring evidence and operational failures — 2026-12-05

## Scope and mechanism inventory

A finite Natlang function delegates semantic choice to a configured decision model. Parsing that model's evidence,
classifying HTTP errors and recording whether work was dispatched are exact protocol mechanisms, so this repair
belongs in the shared crisp adapters. It changes neither the prompt policy nor any model or engine release.

| Mechanism | Consumers | Repair or retained contract |
|---|---|---|
| `model/decision-scoring.ts` prompt decoder | Node OpenAI-compatible driver; dependency-free Pi bundle used by external hosts | Require real finite token evidence. Only a causal first-row null is allowed. Cancel actual shared token prefixes, preserving noisy prefix scores and valid shorter open prefixes. |
| Same module's batch decoder | HTTP batch scorer; browser wllama | Require one finite score per offered option; preserve explicit per-item failure and pre-inference capability-decline messages. |
| `model/scoring.ts` endpoint discovery | Managed and external model sessions; direct HTTP SDK | Only 404/405/501 without explicit score-failure evidence permit an alternative scoring transport. Invalid 200 responses and other HTTP errors fail, and do not permanently disable an endpoint. |
| `model/chat-completion.ts` HTTP failure decoder | Generated turns and native batch requests | Preserve status, provider code and retry metadata through one implementation. Prompt-scoring requests preserve their original dispatched failure. |
| `native/decision.ts` and `evaluation/usage.ts` | Runtime graph budgets and evaluation role ledgers | Keep local/pre-inference capability declines free. Retain one failed logical readout and unknown usage after dispatched failures; no generated choice or fabricated probability. |
| Python native/Tinker/SGLang score envelopes | The shared HTTP batch decoder above | Existing `decision-score-failed` per-item operational failures stay errors. Their incomplete usage is not promoted to complete zero-work evidence. No server, tokenizer or release change. |

This supersedes the broad client-error and malformed-success fallback behavior, not historical evaluation receipts.
The 2026-11-17 hosted-teacher finding in `neuralese/ENGINEERING_FINDINGS.md` explains the older generated-choice
fallback; the owner's current actual-score requirement is recorded in `GENERIC_DECISION_MODELS_20261205.md`.
Engine parity is a shared client decoder change: the Node, browser and Pi consumers use the same validation.

## Exact remaining accounting limitation

A successful prompt-logprob fallback sends one physical chat request per option, each requesting one output token.
The present `DecisionScores`/`decisionUsage` contract exposes one logical readout, total reported prompt tokens and
zero generated decision tokens. It does not expose all physical requests or the otherwise unused output tokens.
This patch fixes false no-work accounting on failures; it does not claim to close successful physical accounting.
The benchmark proxies keep authoritative separate physical request/completion receipts. A future general accounting
extension must carry physical work through scorer, budget and evaluation contracts together.

## Verification

Focused tests cover malformed/partial/nonfinite evidence, valid BOS null, a real shorter open prefix, preserved
provider failures and retry metadata, unknown usage after dispatch, legitimate absent-endpoint fallback and its
memoization, session recovery after invalid evidence, Node request limits, browser-compatible batch decoding and
the actual dependency-free Pi bundle.

- The first ledger unit stopped at TypeScript narrowing, before tests; a declared never-returning parser helper
  corrected the type error without changing the validation.
- natlang-score-evidence-gate-20261205b: Node build and browser types passed; 84/87 focused Node tests passed with no
  cancellations. The three failures were the Pi dependency leak described below and stale fixtures for identical
  option token sequences and the existing split-tokenization field.
- natlang-score-evidence-gate-20261205c: rebuilt Node and browser types passed; all four affected fixture/package/HTTP
  checks and all nine new evidence tests passed. Thus all 87 original focused cases are verified across the two runs.
  The source-review manifest and TypeScript quick check passed. The Python quick ratchets passed 15 cases with one
  intentional deselection, but failed the benchmark scripts' duplicate-helper ratchet; the benchmark owners are
  consolidating those helpers before the checkpoint's final quick gate. This unit exited 1, with a 1.0 GiB peak.
- No model inference, training change or GPU use was needed.

## Packaging finding during verification

The actual Pi bundle guard exposed a transport dependency leak: Pi imported the pure modelTools helper from
chat-completion, whose image-registry initialization pulled in the hashing package. The unchanged schema projection
now lives in model/tool-schema.ts, imported directly by Pi and re-exported by chat-completion for the Node/browser
and public barrel callers. No bundler exception, duplicated implementation, hash change or release change is used.
The actual no-import Pi bundle test remains the gate for this contract.

Final checkpoint gate `natlang-generic-fourth-push-gate-20261205` passed: all 17 backend tests, all 17 Python ratchets
(with one intentional deselection), source-review manifest, TypeScript checking and diff whitespace. The duplicate
helpers were consolidated without baseline growth. The helper ratchet now includes untracked nonignored Python so
new files are checked before staging. Separate actual-framework fixtures verified the network-none Unix relay,
per-case custody and resume rules, and smolagents final-answer grading. Those fixtures made no real model calls.
