# ContractNLI support diagnostic: first live protocol

**The first live comparison completed all 15 selected cells. It does not establish a NatLang advantage.** Most generative arms ran out of output allowance before returning a final answer, and one RLM cell exposed a backend accounting fault. These are findings to correct before a development comparison.

This is one support document, `nda-91`, from the custom six-hypothesis ContractNLI text workflow plus the deterministic intake policy. It is not the official 17-hypothesis ContractNLI score. The eight preselected development source groups and locked confirmation set were not evaluated in this series. See [the benchmark protocol and primary sources](HARNESS_BENCHMARKS.md).

## Frozen setup and custody

The run used code commit `54b80892e88249b3d4cd33e0b4530d6c1f4b19bb` and manifest `f4c451cd3a81a2df769234c1e2307442988134b2a57243bca5c31ef9a040974c`. Model identities were frozen stock LFM3-1.7B, base Inkling-2-Mini, and the retained trained Inkling sampler at step 300. Baselines used the actual smolagents 1.26.0 and official RLM 0.1.3, the latter pinned to commit `e11f1a8f8ee4490686e16dd6463233abe08a07eb`.

All arms received the same full document sections, hypotheses, output schema, and public policy. Agent arms could call the same genuine scorer and exact policy helper. Direct prompting was the generation-only ablation. The two finite arms made six immediate decisions without generated reasoning; the NatLang arm was a typed authored workflow, not an experiment isolating recursive-runtime benefit.

The declared limits were 20 agent steps, 1,024 generated tokens per call, 4,096 generated tokens per case, 32 native calls per case, 500,000 reserved tokens per case, and a 600-second wall deadline. Generated-code workers ran with no network, a private Unix relay restricted to their assigned model routes, and no gold or source-repository mounts. Gold stayed in the parent grader. Runtime call collection was disabled.

## Observed results

Failed cells remain in the denominator and receive zero task credit.

| Model | Arm | Valid result | Correct clauses | Correct disposition | Exact document | Native calls | Generated tokens | Seconds |
| --- | --- | --- | ---: | --- | --- | ---: | ---: | ---: |
| LFM3 stock | Direct | No | 0/6 | No | No | 1 | 1,024 | 17.8 |
| LFM3 stock | smolagents | No | 0/6 | No | No | 4 | 4,096 | 69.6 |
| LFM3 stock | RLM | No | 0/6 | No | No | 21 | 565 | 12.5 |
| LFM3 stock | Flat scored | Yes | 4/6 | No | No | 18 | 18 | 2.0 |
| LFM3 stock | NatLang instant | Yes | 5/6 | Yes | No | 18 | 18 | 2.6 |
| Inkling base | Direct | No | 0/6 | No | No | 1 | 1,024 | 10.9 |
| Inkling base | smolagents | No | 0/6 | No | No | 4 | 4,096 | 49.0 |
| Inkling base | RLM | No | 0/6 | No | No | 8 | 3,295 | 43.6 |
| Inkling base | Flat scored | Yes | 5/6 | Yes | No | 18 | 0 | 49.0 |
| Inkling base | NatLang instant | Yes | 5/6 | No | No | 18 | 0 | 51.7 |
| Inkling trained | Direct | No | 0/6 | No | No | 1 | 1,024 | 26.4 |
| Inkling trained | smolagents | Yes | 6/6 | Yes | Yes | 7 | 2,538 | 43.9 |
| Inkling trained | RLM | No | 0/6 | No | No | 4 | 3,148 | 27.3 |
| Inkling trained | Flat scored | Yes | 5/6 | Yes | No | 18 | 0 | 50.2 |
| Inkling trained | NatLang instant | Yes | 5/6 | No | No | 18 | 0 | 50.2 |

The quality cells used **159 native requests, 20,846 generated tokens, and 635,295 reserved tokens**, with no unsettled requests at completion. Health checks are separate. LFM scoring produces one unused server token per option; those physical tokens are included. Reserved tokens are capacity reservations, not monetary charges or unique computation. Latencies here are individual observations on different backends, not a cross-model speed claim.

## What failed and what to change

**The per-call generation allowance was too small for this diagnostic.** All three direct responses reached the 1,024-token limit while reasoning. LFM returned empty final content. Inkling's incomplete native thinking channel fell back to raw decoding, leaving channel markers in the text. Backend inspection confirmed canonical sampling framing; incomplete reasoning was not a final JSON answer.

LFM and base Inkling smolagents consumed the full 4,096-token case allowance. Both Inkling RLM cells were rejected with some allowance left because the next requested 1,024-token output cap exceeded the remainder: base had used 3,295 tokens, trained 3,148. A new protocol should allow longer individual responses and atomically clamp a request to the actual remaining output and context capacity.

**The LFM RLM cell found a real accounting mismatch.** Official RLM's final-answer request ends with an assistant-role message. SGLang rewrites that role to user by default, while the bridge's local token counter retained assistant. The first 20 calls matched; the final request was counted locally as 2,444 prompt tokens and upstream as 2,369. The next protocol must use the actual upstream tokenization path before further quality comparisons.

**Successful finite protocol execution did not imply correct task judgments.** LFM's flat control wrongly marked the explicit-identification and technical-information-only hypotheses as entailed. Its NatLang instant arm and both Inkling flat controls missed the contradiction of the technical-information-only hypothesis. Both Inkling NatLang instant arms incorrectly marked third-party sharing as contradicted, causing an incorrect rejection. These semantic errors motivate testing the normal reasoned readout alongside the instant ablation.

**The trained sampler completed an ordinary tool-agent case.** Trained Inkling with official smolagents returned all six judgments and the disposition correctly, using four generation calls and one three-option score call. That is evidence it can execute this protocol on this support case. One support case cannot establish held generalization, training benefit, or model readiness; prior source exposure is not excluded.

On an exception, the worker retained native usage, errors, and tool records but lost some partial official-harness trace. Preserving that trace is another diagnostic correction for the next protocol.

## Follow-up and evidence

Keep this series immutable. The proposed next series uses 4,096 tokens per call and 16,384 per case, the same native-request/reservation/wall limits, corrected accounting and remaining-budget admission, and an additional NatLang arm with one reasoning draw followed by real conditional scoring. Run a fresh 18-cell support check before the fixed eight-case development comparison. Use separate model configs so all LFM development cells can finish within its fixed server window.

Evidence is retained under the task artifact root in `support-run-v1/manifest.json`, `summary.json`, `summary.csv`, and the per-cell `runs/*/receipt.json`, `prediction.json`, and logs. Those receipts contain exact source/case/model/backend identities. The memory-ledger unit `natlang-bench-support-live-v1` exited successfully after every selected cell reached a terminal result.

Do not publish a performance chart or README lift claim from this support diagnostic.
