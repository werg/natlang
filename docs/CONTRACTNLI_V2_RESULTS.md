# ContractNLI text workflow: v2 results

**The corrected support protocol completed all 18 cells, with 11 valid results and no exact document successes. It does not demonstrate a NatLang advantage or model readiness.** The infrastructure corrections worked on real requests. The remaining failures expose output limits, growing agent context, code-protocol incompatibility, and semantic errors.

This is the same single support document, `nda-91`, used in the [first diagnostic](CONTRACTNLI_SUPPORT_DIAGNOSTIC.md). It belongs to the custom six-hypothesis ContractNLI text workflow plus a deterministic intake policy, not the official 17-hypothesis/evidence benchmark. The fixed eight-source-group development stage and locked confirmation stage are separate experiments. See [the full protocol and benchmark survey](HARNESS_BENCHMARKS.md).

## Frozen support setup

Code revision: `d6906d2fffab5e2ed6bf94fc1989f91c6481c405`. Support run manifest: `7eff2acac9945450a0b57d1b9847d36bebb59e12077b9d46b6e00d2f267cedee`.

The models were the same frozen stock LFM3-1.7B, base Inkling-2-Mini, and retained trained Inkling sampler at step 300. LFM3 used stock snapshot `40ebe0aa6662c9d40389c2f5d565b6a2c6aebacd`, served in BF16 through SGLang on a GPU; this run provides no CPU/GGUF performance measurement. The external harnesses were actual smolagents 1.26.0 and official RLM 0.1.3, the latter pinned to `e11f1a8f8ee4490686e16dd6463233abe08a07eb`. DSPy was not part of this series.

Every arm received the same full document sections, six hypotheses, output schema, and public policy. Agent baselines could call the same genuine scorer and exact policy helper. The flat control and NatLang instant arm made six decisions without generated reasoning. The additional NatLang reasoned arm requested one generation draw per clause before genuine conditional scoring. These are authored finite workflows; this experiment does not isolate a benefit from recursive execution.

The declared limits were 20 agent steps, 4,096 generated tokens per call, 16,384 generated tokens per case, a 16,384-token input limit, 32 native calls per case, 500,000 reserved tokens per case, and a 600-second wall deadline. The direct control makes only one call, so it cannot use the larger multi-call output allowance. It is a cheap one-shot control, not an equal-total-compute comparator.

Generated-code workers had no external network, no gold or repository mount, and a private Unix relay restricted to their assigned model routes. The host retained gold and graded all selected cells, including failures. Runtime call collection was disabled. The prior series and its usage receipts were preserved.

## Support results

A valid result means a parsed deliverable; it does not mean the judgments were correct. Failed cells receive zero task credit.

| Model | Arm | Valid result | Correct clauses | Correct disposition | Exact document | Native calls | Generated tokens | Seconds |
| --- | --- | --- | ---: | --- | --- | ---: | ---: | ---: |
| LFM3 stock | Direct | No | 0/6 | No | No | 1 | 4,096 | 66.8 |
| LFM3 stock | smolagents | No | 0/6 | No | No | 2 | 6,050 | 101.4 |
| LFM3 stock | RLM | No | 0/6 | No | No | 21 | 565 | 12.9 |
| LFM3 stock | Flat scored | Yes | 4/6 | No | No | 18 | 18 | 2.0 |
| LFM3 stock | NatLang instant | Yes | 5/6 | Yes | No | 18 | 18 | 2.8 |
| LFM3 stock | NatLang reasoned | Yes | 5/6 | Yes | No | 24 | 2,028 | 35.3 |
| Inkling base | Direct | Yes | 5/6 | Yes | No | 1 | 2,983 | 25.3 |
| Inkling base | smolagents | No | 0/6 | No | No | 7 | 7,304 | 65.5 |
| Inkling base | RLM | No | 0/6 | No | No | 9 | 10,788 | 109.9 |
| Inkling base | Flat scored | Yes | 5/6 | Yes | No | 18 | 0 | 49.2 |
| Inkling base | NatLang instant | Yes | 5/6 | No | No | 18 | 0 | 47.9 |
| Inkling base | NatLang reasoned | Yes | 5/6 | Yes | No | 24 | 3,768 | 97.3 |
| Inkling trained | Direct | No | 0/6 | No | No | 1 | 4,096 | 25.2 |
| Inkling trained | smolagents | Yes | 5/6 | Yes | No | 21 | 7,053 | 111.4 |
| Inkling trained | RLM | No | 0/6 | No | No | 4 | 12,364 | 47.9 |
| Inkling trained | Flat scored | Yes | 5/6 | Yes | No | 18 | 0 | 47.7 |
| Inkling trained | NatLang instant | Yes | 5/6 | No | No | 18 | 0 | 49.8 |
| Inkling trained | NatLang reasoned | Yes | 5/6 | No | No | 24 | 53 | 64.6 |

The quality cells consumed **247 native requests, 61,184 generated tokens, and 1,160,451 reserved tokens**, with no unsettled requests at completion. Health and prompt-authoring calls are separate. LFM scoring produces one unused server token per option; those physical tokens are included. Reserved tokens are capacity reservations, not monetary charges or unique computation. Observed seconds on different backends are not a cross-model speed comparison.

Four of the six gold labels on this support document are `not_mentioned`. An always-`not_mentioned` diagnostic would score 4/6 clauses and, through the public policy, the correct disposition, while still failing exact-document grading. Clause accuracy alone is therefore insufficient. Development reporting needs label balance and confusion matrices alongside validity, exact success, and cost.

## What the real requests established

**The LFM accounting correction worked.** Official RLM reached its final assistant-role fallback call. All 21 native requests had matching reserved/canonical and observed upstream prompt counts. The earlier final-role tokenization mismatch did not recur. Both LFM and Inkling reasoned arms made exactly six generation draws plus eighteen score forwards; no generated choice or fabricated probability replaced genuine scoring.

**Longer calls helped some responses, but did not solve the workload.** Base Inkling direct completed at 2,983 generated tokens, where the 1,024-token protocol had truncated it. LFM and trained Inkling direct still exhausted 4,096 tokens without a parseable final answer. These failures should not be described as semantic misclassifications.

**Code-agent histories exceeded the declared input limit.** LFM smolagents was rejected before a third native generation because its full next input exceeded capacity. Base Inkling smolagents reached 19,129 prompt tokens; base and trained RLM reached 17,388 and 18,039 respectively. Their partial official-harness traces and all completed native work were retained. No input was silently truncated. This diagnoses performance under the stated input budget, not the maximum capability of those models or harnesses. The frozen inline CodeAgent received the solver JSON as task text, without a seeded Python context variable or section-reading tools; only the real scorer and policy helper were exposed. Repeated document literals in generated code can therefore reflect this input interface. The official `additional_args` API supports a separate context-variable arm, described in the benchmark guide, that should be measured before attributing these failures to the framework itself.

**LFM RLM had a separate code-protocol failure.** It emitted XML-style tool-call text for `rlm_query`, while the actual RLM implementation expected REPL Python and a final answer. After its action limit and final-answer request, the returned text was still not the required JSON. A later native tool-calling agent comparison can test whether that interface better fits the model; it must be a new declared arm.

**The trained sampler could use the optional decision service in a conventional harness.** Trained smolagents independently used six genuine three-option classifications and the public `apply_intake_policy` helper. It completed with three generation calls and eighteen score forwards. This is a useful scorer-enabled baseline, rather than a baseline denied NatLang's model resource. Its single semantic error remained the technical-information-only hypothesis.

**Requesting a reasoning draw does not guarantee explanatory text.** The trained NatLang reasoned trace records six empty reasoning strings, with only 8–9 generated tokens per draw and 53 total. Those generation calls were counted. The arm is accurately described as requesting one draw; the receipt does not support a claim that it produced six substantive explanations. Its final judgments matched the trained instant arm on this support case.

## Semantic errors among valid outputs

The flat LFM control falsely entailed the explicit-identification and technical-information-only hypotheses. Both LFM NatLang arms, both Inkling flat controls, and trained smolagents instead missed the contradiction of the technical-information-only hypothesis. These errors illustrate the difference between selecting a valid typed value and making the correct decision.

The base direct arm wrongly entailed third-party sharing. Both Inkling instant arms and the trained reasoned arm wrongly contradicted it, producing an incorrect rejection. Base reasoned corrected that sharing judgment but wrongly contradicted the retention-after-return/destruction hypothesis, preserving 5/6 clause accuracy rather than improving it. Thus identical clause counts can conceal materially different policy outcomes.

No valid arm got every clause correct. The reasoned arm did not uniformly improve the instant arm, and the flat control remained competitive. This support diagnostic justifies further measurement, not a harness superiority or trained-model readiness claim.

## Next comparisons and evidence

Keep this support series immutable. Execute the already declared eight development source groups without dropping difficult cases or editing prompts from their outputs. Separate model configs allow LFM work to finish within its frozen server window. The separately authored base/trained instructions were frozen using support data before development; their execution and locked-confirmation protocol are separate from these six-arm results.

Useful follow-ups are context-management ablations, an actual native tool-calling agent, and the actual DSPy RLM baseline. Compare the same task inputs, scorer access, and whole-call-graph budgets. Changes to context allowance, prompt format, or extraction behavior require new manifests; do not repair failed cells in place.

Evidence is under the task artifact root in `support-run-v2/manifest.json`, `summary.json`, `summary.csv`, and per-cell `runs/*/receipt.json`, predictions, and logs. The exact model/backend/source/case identities and native work are retained there. Unit `natlang-bench-support-live-v2` finished with `Result=success` and `ExecMainStatus=0` after all 18 selected cells reached a terminal result.

No README performance chart or lift claim follows from this support case.
