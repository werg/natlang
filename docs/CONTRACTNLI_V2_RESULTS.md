# ContractNLI text workflow: v2 results

**All 144 selected development cells completed. Seventy-six returned valid deliverables, but only one was an exact document success: trained Inkling running official smolagents. Neither NatLang arm produced an exact success. This matrix does not demonstrate a NatLang advantage.** The 68 failed cells remain in every denominator. The preceding 18-cell support diagnostic had 11 valid results and no exact success. The infrastructure corrections worked on real requests; the remaining failures exposed output limits, growing agent context, code-protocol incompatibility, input rendering limits, and semantic errors.

The separately registered 104-group author-to-LFM confirmation also found no positive primary contrast: trained-author NatLang and the matched flat control each succeeded on 2/104 documents. Its full paired analysis and cost boundary are in the [confirmation report](CONTRACTNLI_CONFIRMATION_RESULTS.md). A later eight-case smoke restored complete input handling and valid outputs, without establishing task superiority.

The support case is the same `nda-91` used in the [first diagnostic](CONTRACTNLI_SUPPORT_DIAGNOSTIC.md). Development uses eight distinct source groups, in the predeclared order. These belong to the custom six-hypothesis ContractNLI text workflow plus a deterministic intake policy, not the official 17-hypothesis/evidence benchmark. The separately authored instruction comparison and its locked confirmation are distinct experiments. See [the full protocol and benchmark survey](HARNESS_BENCHMARKS.md).

## Development overview

![Exact document success and valid output for the full three-model, six-arm development matrix](benchmarks/contractnli-v2/main-v2-diagnostic.png)

Each bar uses the same eight source groups. Valid output and exact task success are deliberately separate. The nominal Wilson intervals describe this small fixed development slice; they are not a population-wide capability claim. The [sanitized 144-cell artifact](benchmarks/contractnli-v2/main-v2-results.json) preserves per-case outcomes, all failure cells, physical work, class confusion, paired diagnostics, and source/configuration identities. The [bundle guide](benchmarks/contractnli-v2/README.md) explains how to regenerate this figure without access to the private model services.

The three development batches consumed **1,806 native requests, 470,699 generated tokens and 8,590,048 reserved tokens**. Those totals exclude support, authoring, health, confirmation and the later smoke. They are operational work totals across different model backends, not a monetary or hardware-normalized comparison.

## Frozen six-arm setup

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

## Completed stock LFM3 development batch

All 48 cells finished under the frozen setup, with no retries or dropped cases. The source order was NDA 3, 7, 9, 12, 13, 15, 16, and 17; within each document, the arms ran in the table order below. Each row therefore contains eight documents and 48 correlated clause judgments.

| Arm | Valid documents | Exact documents | Correct clauses | Correct dispositions | Native calls | Generated tokens | Total cell seconds |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Direct | 0/8 | 0/8 | 0/48 | 0/8 | 8 | 32,768 | 647.6 |
| smolagents | 0/8 | 0/8 | 0/48 | 0/8 | 23 | 47,418 | 1,012.2 |
| RLM | 0/8 | 0/8 | 0/48 | 0/8 | 168 | 22,390 | 444.0 |
| Flat scored | 8/8 | 0/8 | 26/48 | 2/8 | 144 | 144 | 20.0 |
| NatLang instant | 7/8 | 0/8 | 23/48 | 2/8 | 126 | 126 | 18.8 |
| NatLang reasoned | 7/8 | 0/8 | 21/48 | 2/8 | 169 | 24,180 | 477.2 |

The batch consumed **638 native requests, 127,026 generated tokens and 2,928,695 reserved tokens**. All work was settled at completion. The 26 failed cells remain in every denominator. NatLang instant's lower total time than flat scoring includes a document that failed before scoring; it is not evidence that it completes the same work faster.

Every direct response reached its 4,096-token output ceiling without a parseable deliverable. All eight inline CodeAgent cells exceeded the next-input capacity after generated history grew. Official RLM made 21 calls per document, including its final-answer fallback, but none returned the required JSON. Those are protocol and resource outcomes under this setup, rather than six incorrect semantic decisions per failed response.

**NatLang also exposed its own input-rendering defect.** On NDA7, the flat control accepted the complete document, while the NatLang finite context contained a truncation marker. The benchmark guard refused to send that clipped evidence to scoring. Instant failed before any native work; reasoned made one 2,147-token generation before its scoring guard failed. The reasoned request itself used 6,199 prompt tokens, so this was a rendering/display-budget limitation rather than proof that the original document exceeded the model's declared context capacity. These failures are preserved. A subsequent runtime correction needs a new series and cannot be substituted into these cells.

The label balance makes the semantic limit clear: 26 gold labels are `entailed`, five `contradicted`, and 17 `not_mentioned`. None of the three finite LFM arms predicted `contradicted` on any completed judgment. The flat control's 26/48 clause score equals an always-`entailed` diagnostic on this slice; that constant also yields five correct dispositions and zero exact documents through the public policy. Typed completion alone has not established useful decision quality.

For clarity, the following confusion counts retain failed judgments. Each cell lists predictions in the order **entailed / contradicted / not_mentioned / failed**.

| Gold label | Flat scored | NatLang instant | NatLang reasoned |
| --- | --- | --- | --- |
| entailed (26) | 19 / 0 / 7 / 0 | 12 / 0 / 9 / 5 | 13 / 0 / 8 / 5 |
| contradicted (5) | 2 / 0 / 3 / 0 | 0 / 0 / 5 / 0 | 0 / 0 / 5 / 0 |
| not_mentioned (17) | 10 / 0 / 7 / 0 | 5 / 0 / 11 / 1 | 8 / 0 / 8 / 1 |

The eight documents are the independent source groups; the 48 clause judgments are not 48 independent trials. These results establish a diagnostic failure pattern, not equivalence between harnesses or a general capability estimate.

LFM development manifest ID: `3fef785f68e9e778baf6173d420747269872d44108704ce1619f7d139c0e2c7e`; manifest file SHA256: `84cd4af3e6d14c34733a83c21b8bc4478f3a19ab5668689dd97f5593e783c924`. Its final summary SHA256 is `fdc8d65c2a5064bf1ef608a8407d0774e281b36e6253bbdda15220057985e06b`. Unit `natlang-bench-dev-live-v2-lfm3` exited successfully, cleared its admission lease, and left zero unsettled native requests before the separate author-execution service took over. Part of the batch overlapped the independent base-Inkling coordinator; timestamps and the explicit concurrency receipt preserve that load context.

## Completed base Inkling development batch

Base Inkling completed the same 48 cells with no retries or exclusions. Its one valid direct response was NDA12, with five of six clauses correct; the other seven direct responses exhausted their output allowance. Every inline CodeAgent and official RLM cell failed after input context growth. These failures remain in the task denominator.

| Arm | Valid documents | Exact documents | Correct clauses | Correct dispositions | Native calls | Generated tokens | Total cell seconds |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Direct | 1/8 | 0/8 | 5/48 | 1/8 | 8 | 32,142 | 239.4 |
| smolagents | 0/8 | 0/8 | 0/48 | 0/8 | 42 | 59,301 | 364.6 |
| RLM | 0/8 | 0/8 | 0/48 | 0/8 | 69 | 80,939 | 530.6 |
| Flat scored | 8/8 | 0/8 | 28/48 | 2/8 | 144 | 0 | 387.3 |
| NatLang instant | 7/8 | 0/8 | 25/48 | 5/8 | 126 | 0 | 334.8 |
| NatLang reasoned | 7/8 | 0/8 | 23/48 | 2/8 | 169 | 62,417 | 715.1 |

The batch consumed **558 native requests, 234,799 generated tokens and 2,826,948 reserved tokens**, with 25 failed cells and no unsettled requests at completion. The NatLang arms retained the same NDA7 rendering failure. The reasoned arm consumed substantially more generation while producing fewer correct clauses than the instant and flat arms on this slice.

The paired, source-group bootstrap interval for flat minus NatLang instant clause accuracy is −8.3 to +27.1 percentage points around an observed +6.25 points. For flat minus reasoned it is −14.6 to +33.3 points around +10.4. These exploratory eight-document intervals do not establish a stable ordering. Every exact-document outcome is zero; an empirical paired bootstrap of those identical zeros has zero width and must not be interpreted as evidence of equivalence.

Base development manifest ID: `d3b4550fa1894ea60be47c4542123ca47542b706a03b048b549b7a2447ba015a`; manifest SHA256: `099d8cd10b6dbabb59861899c295d2df4a98d52fe8b77c577bf400b2733c8f6d`; final summary SHA256: `b3b71c641fba8750ce758578df8407a49218132760eb31c30e7c64355f345ef9`. Its coordinator exited successfully and cleared its lease before the trained development batch began. The base proxy was then shut down normally to flush its captures.

## Completed trained Inkling development batch

The retained step-300 sampler completed all 48 selected cells, with 31 valid outputs. Its strongest result here came from the conventional CodeAgent: six valid documents, including the sole exact success on NDA3. This is a useful diagnostic difference from base Inkling's zero valid CodeAgent results under the same frozen interface, but eight documents and one exact success are insufficient for a broad model-readiness claim.

| Arm | Valid documents | Exact documents | Correct clauses | Correct dispositions | Native calls | Generated tokens | Total cell seconds |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Direct | 3/8 | 0/8 | 12/48 | 1/8 | 8 | 27,166 | 186.8 |
| smolagents | 6/8 | 1/8 | 26/48 | 4/8 | 58 | 29,870 | 335.0 |
| RLM | 0/8 | 0/8 | 0/48 | 0/8 | 105 | 51,434 | 505.8 |
| Flat scored | 8/8 | 0/8 | 27/48 | 3/8 | 144 | 0 | 408.5 |
| NatLang instant | 7/8 | 0/8 | 24/48 | 4/8 | 126 | 0 | 341.1 |
| NatLang reasoned | 7/8 | 0/8 | 24/48 | 4/8 | 169 | 404 | 486.7 |

The trained batch consumed **610 native requests, 108,874 generated tokens and 2,834,405 reserved tokens**, with 17 task failures and no unsettled requests at completion. Five direct failures were invalid output; two CodeAgent failures exceeded input capacity. RLM had five invalid-output failures and three input-capacity failures. Both NatLang arms retained the NDA7 rendering failure.

Trained NatLang's instant and reasoned modes returned identical probability distributions on all 42 completed judgments. The extra reasoning requests therefore did not improve this slice. The finite arms still did not produce an exact document; the small CodeAgent result must not be rebranded as evidence for NatLang's harness.

Trained development manifest ID: `cdc9253d49cf1be01594ee866bb05839f6258affeed6b5f5c210dfed517d1caa`; manifest SHA256: `0eb5741047c84ea017188d0a28f4c0148e56dcc499fa84c1ef37c0491a7147ba`; final summary SHA256: `51e4724e692769398e37cabf54a8c2866fc51ef3cb299ca64108e8e91c741156`. Its coordinator exited successfully with an empty lease; all 701 cumulative backend records, including earlier health/support/author work, were settled before shutdown.

## What the support requests established

**The LFM accounting correction worked.** Official RLM reached its final assistant-role fallback call. All 21 native requests had matching reserved/canonical and observed upstream prompt counts. The earlier final-role tokenization mismatch did not recur. Both LFM and Inkling reasoned arms made exactly six generation draws plus eighteen score forwards; no generated choice or fabricated probability replaced genuine scoring.

**Longer calls helped some responses, but did not solve the workload.** Base Inkling direct completed at 2,983 generated tokens, where the 1,024-token protocol had truncated it. LFM and trained Inkling direct still exhausted 4,096 tokens without a parseable final answer. These failures should not be described as semantic misclassifications.

**Code-agent histories exceeded the declared input limit.** LFM smolagents was rejected before a third native generation because its full next input exceeded capacity. Base Inkling smolagents reached 19,129 prompt tokens; base and trained RLM reached 17,388 and 18,039 respectively. Their partial official-harness traces and all completed native work were retained. No input was silently truncated. This diagnoses performance under the stated input budget, not the maximum capability of those models or harnesses. The frozen inline CodeAgent received the solver JSON as task text, without a seeded Python context variable or section-reading tools; only the real scorer and policy helper were exposed. Repeated document literals in generated code can therefore reflect this input interface. The official `additional_args` API supports a separate context-variable arm, described in the benchmark guide, that should be measured before attributing these failures to the framework itself.

**LFM RLM had a separate code-protocol failure.** It emitted XML-style tool-call text for `rlm_query`, while the actual RLM implementation expected REPL Python and a final answer. After its action limit and final-answer request, the returned text was still not the required JSON. A later native tool-calling agent comparison can test whether that interface better fits the model; it must be a new declared arm.

**The trained sampler could use the optional decision service in a conventional harness.** Trained smolagents independently used six genuine three-option classifications and the public `apply_intake_policy` helper. It completed with three generation calls and eighteen score forwards. This is a useful scorer-enabled baseline, rather than a baseline denied NatLang's model resource. Its single semantic error remained the technical-information-only hypothesis.

**Requesting a reasoning draw does not guarantee explanatory text.** The trained NatLang reasoned support trace records six empty reasoning strings and 53 generated tokens. After normal proxy shutdown, the raw captures confirmed six final-text labels of 9, 9, 9, 9, 8 and 9 tokens, with no thinking-channel content and no parser loss. The reasoning extractor intentionally excludes final answers. Those calls were counted, but they did not provide six substantive explanations; the final judgments matched the trained instant arm. This diagnosis used saved captures and no new inference.

## Semantic errors on the support case

The flat LFM control falsely entailed the explicit-identification and technical-information-only hypotheses. Both LFM NatLang arms, both Inkling flat controls, and trained smolagents instead missed the contradiction of the technical-information-only hypothesis. These errors illustrate the difference between selecting a valid typed value and making the correct decision.

The base direct arm wrongly entailed third-party sharing. Both Inkling instant arms and the trained reasoned arm wrongly contradicted it, producing an incorrect rejection. Base reasoned corrected that sharing judgment but wrongly contradicted the retention-after-return/destruction hypothesis, preserving 5/6 clause accuracy rather than improving it. Thus identical clause counts can conceal materially different policy outcomes.

No valid arm got every clause correct. The reasoned arm did not uniformly improve the instant arm, and the flat control remained competitive. This support diagnostic justifies further measurement, not a harness superiority or trained-model readiness claim.

## Scores, correctness and label length

The saved finite traces allow a bounded confidence diagnostic without new model calls. The calculation checks that the recorded probabilities equal the softmax of the real continuation log likelihoods and that the delivered label is their maximum. It uses judgments in complete successful cells; the six judgments missing from each NatLang arm's failed NDA7 cell remain failures in the task tables above.

| Executor and arm | Completed judgments | Correct | Mean selected probability | Mean probability on wrong choices | Choices with probability ≥0.9 | Correct among those |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| LFM flat | 48 | 26 | 0.759 | 0.732 | 13 | 7 |
| LFM NatLang instant | 42 | 23 | 0.930 | 0.951 | 35 | 19 |
| LFM NatLang reasoned | 42 | 21 | 0.894 | 0.848 | 28 | 17 |
| Base Inkling flat | 48 | 28 | 0.813 | 0.783 | 17 | 13 |
| Base Inkling NatLang instant | 42 | 25 | 0.872 | 0.863 | 27 | 17 |
| Base Inkling NatLang reasoned | 42 | 23 | 0.993 | 0.998 | 41 | 22 |
| Trained Inkling flat | 48 | 27 | 0.738 | 0.681 | 12 | 10 |
| Trained Inkling NatLang instant | 42 | 24 | 0.822 | 0.743 | 21 | 17 |
| Trained Inkling NatLang reasoned | 42 | 24 | 0.822 | 0.743 | 21 | 17 |

The [sanitized saved-score diagnostic](benchmarks/contractnli-v2/finite-score-diagnostic.json) contains the 396 complete judgments' allowed labels, likelihood vectors, normalized scores, token counts, correctness and receipt hashes, without document or generated text.

These probabilities are **normalized option scores, not demonstrated probabilities that a judgment is true**. In particular, LFM instant's wrong choices average 0.951, and base Inkling reasoned's wrong choices average 0.998. The 0.9 cutoff is a descriptive check chosen after the run, not a held-data deployment threshold. Eight documents do not support a reliable calibration curve or independent-clause uncertainty estimate.

The literal alternatives also have unequal token lengths. In the actual quoted-JSON framing, LFM scores `entailed`, `contradicted`, and `not_mentioned` using four, five and six continuation tokens; Inkling uses four, five and five. Raw sequence likelihood can depend on that encoding, but these observations do not identify a causal length penalty. Inkling's two longer alternatives have equal token counts, and changing the context changes their selection substantially. No alternative labels, length normalization, rescoring or recalibration were run. A separately frozen comparison with a dedicated decision model and controlled alternative encodings is needed to test that explanation.

## Support-authored instruction pilot

A separate experiment tests the author-once boundary. Base and trained Inkling each wrote one reusable clause instruction from the same support-only material before any development execution. The instructions were frozen without retries or edits. Both the flat control and NatLang instant workflow then received the same respective instruction and used the fixed stock LFM3 scorer on the same eight development documents.

The exact generic instruction text is published as [base author](benchmarks/contractnli-v2/author-instructions/inkling-base.txt) and [trained author](benchmarks/contractnli-v2/author-instructions/inkling-trained.txt). Their SHA256 values are `31ffffbb3b8d2a1acaf3797ea2332ee03d38f24d8fd571c113d2ae412fd7a4ad` and `35fb4d506e6d11e97d9cd549a5c4a74df9cb60c22051e4fe183adba502664d92`. They contain generic guidance, with no private routes or source documents.

| Author → executor workflow | Valid documents | Exact documents | Correct clauses | Correct dispositions | Executor native calls | Executor seconds |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Base → flat | 8/8 | 0/8 | 22/48 | 3/8 | 144 | 18.5 |
| Base → NatLang instant | 7/8 | 0/8 | 20/48 | 2/8 | 126 | 18.9 |
| Trained → flat | 8/8 | 0/8 | 26/48 | 3/8 | 144 | 17.2 |
| Trained → NatLang instant | 7/8 | 0/8 | 22/48 | 2/8 | 126 | 17.8 |

The two failed NatLang cells are the pre-scoring NDA7 input-rendering failure. All four arms have zero exact successes. Trained-author NatLang minus trained-author flat clause accuracy is −8.3 percentage points, with an exploratory paired interval of −29.2 to +6.25. This pilot does not establish a harness advantage or trained-author readiness.

Author cost is separate from the table's executor work. Each author made one native generation call with 3,521 prompt tokens and reserved 7,617 tokens. Base generated 1,519 tokens in 9.63 seconds; trained generated 93 in 3.97 seconds. Both calls were reused across the two executor workflows. A deployment estimate adds its one author call to the chosen workflow's execution, then amortizes over the actual document count. Summing those author-inclusive workflow estimates would double-count the two physical author calls.

The pilot is complete and its receipts are immutable. Development manifest ID: `1ef7e71494dbdd0b30c8c07a1b8f54fe3d723725cd0a641d6a972a53c0984c7a`; final summary SHA256: `7f48ace2c4d6afec71dbc4ac53bce6e6991fca9116bbd4d2906b1a20ce6da8af`. The [registered 104-group confirmation](../plans/GENERIC_HARNESS_CONFIRMATION_20261205.md) subsequently completed all 416 cells. Its outcomes remained unopened during execution; the [terminal analysis](CONTRACTNLI_CONFIRMATION_RESULTS.md) reports no positive primary contrast, with all six rendering failures retained.

## Separate complete-input smoke

After the frozen LFM confirmation finished, a separately declared eight-case smoke exercised the corrected runtime at `7f6e59b035b7efd5ac9ed491ae84b3993c9a399d` on the same stock LFM3 weights. It used the original common clause instruction and NatLang instant mode, without repeating confirmation or changing any old result.

| NatLang instant series | Valid documents | Exact documents | Correct clauses | Correct dispositions |
| --- | ---: | ---: | ---: | ---: |
| Preserved v2 development | 7/8 | 0/8 | 23/48 | 2/8 |
| Separate complete-input smoke | 8/8 | 0/8 | 26/48 | 2/8 |

The smoke's custody check verified all 48 complete document/hypothesis inputs and all 48 normalized three-option distributions. It used 144 genuine scoring forwards, zero quality sampling, 479,232 reserved tokens, 144 server trigger tokens and 21.34 summed cell seconds. No task failure remained. This demonstrates that the input-handling defect was repaired; it does not demonstrate a harness lift. Its clause total happens to equal the old flat control's 26/48, but the code revisions differ and that is not a new paired superiority or equivalence test.

Smoke manifest SHA256: `c12386b6e6dcaea66fae710bc5615cb121142ef541fbc8eeb9eadd9565bc65e2`; summary SHA256: `a65ee18b22d61f2d48695839752e29c8da399e6e65b9d1ac50fc3955c122a61b`; custody handoff SHA256: `e333c2bb6412ec2abffbef44175a93c3b283e314c2e3b17817c23d66ff9e83a7`.

## Next comparisons and evidence

The support, development and registered confirmation series are complete and immutable. No case was retried, dropped or replaced after inspecting its outcome. The separately authored base/trained instructions were frozen using support data before development; their execution remains distinct from the main six-arm matrix.

Useful follow-ups are context-management ablations, an actual native tool-calling agent, and the actual DSPy RLM baseline. Compare the same task inputs, scorer access, and whole-call-graph budgets. Changes to context allowance, prompt format, or extraction behavior require new manifests; do not repair failed cells in place.

Evidence is under the task artifact root in `support-run-v2/manifest.json`, `summary.json`, `summary.csv`, and per-cell `runs/*/receipt.json`, predictions, and logs. The exact model/backend/source/case identities and native work are retained there. Unit `natlang-bench-support-live-v2` finished with `Result=success` and `ExecMainStatus=0` after all 18 selected cells reached a terminal result.

No README performance chart or lift claim follows from this support case.

## Reproduction boundary and input identity

The [public result bundle](benchmarks/contractnli-v2/README.md) contains sanitized outcomes, aggregate and paired metrics, physical work, source/configuration hashes, the frozen generic author instructions, and plotting files. It supports recalculating the published statistics and regenerating the diagnostic figure. The complete task directory remains local evidence. A reader without the private backend identities, trained Inkling sampler access, held-registry manifests and captured receipts cannot reproduce those private services merely from these files. No trained Inkling weights, account routes, raw documents or generated transcripts are distributed by this report.

For a new local reconstruction, use an isolated checkout of `d6906d2fffab5e2ed6bf94fc1989f91c6481c405` and the official [ContractNLI source data](https://github.com/stanfordnlp/contract-nli), retaining its CC-BY-4.0 attribution. The source builder's choices were seed `20261203`, 25 pure-training groups, 50 pure-development groups, all pure-test groups, policy `v1`, `kb` policy delivery and `structured` program mode. The text projection reuses the data and oracle, not that builder's Neuralese program.

The following are reconstruction commands, to run through the admitted CPU workflow in the [benchmark guide](HARNESS_BENCHMARKS.md). Set the task-specific variables to prepared local paths. The original measurements consumed the existing December 3 source build; this report does not claim that a fresh public reconstruction has already been executed.

```bash
"$BENCHMARK_PYTHON" scripts/rl_tasks/sources/contract_nli.py build-split \
  --out "$BENCHMARK_ARTIFACTS/source" --data-dir "$CONTRACTNLI_DATA" \
  --support-size 25 --dev-size 50 --confirm-size 0 --seed 20261203 \
  --policy v1 --policy-delivery kb --bottleneck-mode structured

"$BENCHMARK_PYTHON" scripts/benchmark_contractnli.py project \
  --benchmark-dir "$BENCHMARK_ARTIFACTS/source" --data-dir "$CONTRACTNLI_DATA" \
  --output-dir "$BENCHMARK_ARTIFACTS/text/support" --split support --limit 1 --policy-version v1

"$BENCHMARK_PYTHON" scripts/benchmark_contractnli.py project \
  --benchmark-dir "$BENCHMARK_ARTIFACTS/source" --data-dir "$CONTRACTNLI_DATA" \
  --output-dir "$BENCHMARK_ARTIFACTS/text/dev" --split dev --limit 8 --policy-version v1
```

The source builder's held-registry check is part of the local recipe and may require artifacts unavailable outside this deployment. A future public reproduction package must address that explicitly. It must not silently skip that check while claiming the original exclusion audit. Rebuilding the source also materializes its confirmation data. For any future experiment, do not use that command to open a locked confirmation split before its declared release.

The actual source and projection bytes are identified below. Rebuilt receipt JSON can differ because it includes local paths and source-file identities; compare the source data, selected order, solver/gold content hashes and configuration instead of asserting an identical receipt without checking it.

| Input or artifact | SHA256 |
| --- | --- |
| Upstream train.json | `dbceb356cd6203b35b27be94a5fa85e499a81c34c42c89ad53060b39f0257ba5` |
| Upstream dev.json | `310af7d661d2ab50ee3700169cef524c75f39fb296bbf5a515c229eb0f42e68e` |
| Upstream test.json | `460267b56052a2dc5aead98eb35eadef9e6734d5723d37b4a9790e410f812387` |
| Original source split manifest | `5ba8f85f6f50e4b02d104307c71ea0c199bd3cd1bc85931a81cd34e4d9313b37` |
| Support solver cases | `24c043a44411e267e9c402f8682a4f202a5b7b752683d1e822fcb04cbd731658` |
| Support gold | `268ce456afbdb87ad8f148ad8a5e0fce6eb90a95b7751453faada9e1cb564cf3` |
| Development solver cases | `1d24f42747487af4a5f36e0dbb184dacd8ef14f18d4b267c95d6583a89612cd8` |
| Development gold | `84f8fcdb044ff54168b64169718ee8d53e1d7855189330ea374e9a12912bba99` |

The projections were materialized before the shared JSON-writer refactor. Their receipt pins projector `e122a0f87795b7c2f6e85baf99a4bea71da2664cc13a0c6acdcce18999775cab`; the d690 projector is `e48b40675c4b12b7d03ce20fe0dae29b1f7fc4a2e57e67e0b83287008c8035a8`. The golden-file check retained identical solver/gold bytes through that refactor. The source adapter remains `3dc71d678100325b24f5ca60fcc5735209e8121afcde0a3346fd365dc45907ce`.

The development config fixes `case_indices: [0,1,2,3,4,5,6,7]`, one repetition and the table's arm order. Each model has its own identity and run manifest. The official dependency pins are smolagents 1.26.0, rlms 0.1.3 at commit `e11f1a8f8ee4490686e16dd6463233abe08a07eb`, and the resolved OpenAI client 3.65.0. The Python worker image is native arm64 Python 3.12.16, image ID `sha256:f5ebb705d755eab74aae1a83976d33fba8d116e3019f21d3b96c8bf6f5331c8c`, repository digest `python@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016`. Node was 24.0.1. The public bundle includes the frozen harness and plotting dependency lists, selected model/server/tokenizer identities, and hashes of the complete installation receipts. Full installation reports and service identities remain local evidence. This separates public statistical/plot reproduction from reconstructing a model execution environment.
