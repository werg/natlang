# Frozen author-to-LFM confirmation: no demonstrated exact-task advantage

**The registered primary comparison was negative: trained-author NatLang instant and the matched flat scored control each completed exactly 2 of 104 documents correctly.** The estimated difference is **0.00 percentage points**, with a paired 95% bootstrap interval of **−2.88 to +2.88 points** and a two-sided exact McNemar **p = 1.0**. The predeclared positive-contrast criterion was not met. These results do not support a README lift claim or a deployment-readiness claim.

All **416 planned cells across all 104 source groups** reached a terminal result. No difficult case was dropped, retried or replaced. Six NatLang input-rendering failures remain in the denominator. This is a custom six-hypothesis ContractNLI projection with a deterministic intake policy, not the official 17-hypothesis/evidence benchmark score.

The [sanitized public artifact](benchmarks/contractnli-v2/author-confirmation-results.json) contains every case's grade and work, all four arm aggregates, paired results, class confusion, author costs, and provenance hashes. The [aggregate CSV](benchmarks/contractnli-v2/author-confirmation-metrics.csv) is a compact view. The [development report](CONTRACTNLI_V2_RESULTS.md) covers the separate three-model/six-harness diagnostic and the later input-handling smoke.

## What was fixed before execution

The [confirmation protocol](../plans/GENERIC_HARNESS_CONFIRMATION_20261205.md) was committed at `bd8995a27985683741dd7d43871cbf401a829b12` before any v2 development dispatch. Its SHA256 is `f7de4ae34fe00de88c7157b8aed1de18c88df33e0e4a042e415d42f0552aa8d4`. Confirmation outcomes remained unopened until the complete run and custody checks were terminal.

Execution stayed at `d6906d2fffab5e2ed6bf94fc1989f91c6481c405`. The executor was stock **LiquidAI/LFM3-1.7B**, snapshot `40ebe0aa6662c9d40389c2f5d565b6a2c6aebacd`, served in BF16 on the same GPU throughout. The model weights, server, tokenizer, score framing, resource limits, source order and grading oracle were fixed. There was no GPU-server restart or extension of its original deadline.

Base and trained Inkling each produced one support-only instruction before development. Those exact texts were frozen and reused. For each author, both execution workflows received the same instruction, full document, six hypotheses, output values, public policy and genuine scoring service. NatLang used six instant typed readouts; the flat control used six directly authored scoring contexts. Neither requested generated executor reasoning. The author stage writes reusable instruction text inside a fixed six-clause/policy graph; it is not unrestricted NatLang program synthesis. This comparison tests a finite typed workflow and its prompt framing, without isolating a benefit from recursive execution.

The fixed within-document order was base-author flat, base-author NatLang, trained-author flat, trained-author NatLang. The all-four branch was selected by the registered timing rule before confirmation materialization, without using correctness outcomes. All source groups were included. The observed four-arm timing requirement was 2,736.19 seconds; the final pre-dispatch check had 3,231.71 seconds remaining on the original server window.

## Registered primary result

Exact success requires the correct document identifier, all six clause verdicts with no missing or extra keys, and the correct disposition. A failed cell gets zero task credit.

| Paired outcome on the same source group | Count |
| --- | ---: |
| Both workflows succeed | 1 |
| Trained-author NatLang only succeeds | 1 |
| Trained-author flat only succeeds | 1 |
| Neither succeeds | 101 |
| Total paired source groups | 104 |

Each arm therefore has 2/104 exact successes, or 1.92%. The exact two-sided test uses the two discordant groups, one in each direction. The paired interval uses the pinned coordinator's 2,000 source-group resamples with seed `20261205`; it resamples documents, not individual clause judgments.

The protocol required a positive difference, exact p < 0.05, and an interval wholly above zero. None is established. The interval also does not establish equivalence: this result means no demonstrated positive contrast under the registered rule.

## All four arms and secondary outcomes

| Frozen author → workflow | Valid documents | Exact documents | Correct clauses | Correct dispositions | Task failures |
| --- | ---: | ---: | ---: | ---: | ---: |
| Base → flat scored | 104/104 | 0/104 | 232/624 | 28/104 | 0 |
| Base → NatLang instant | 101/104 | 1/104 | 288/624 | 45/104 | 3 |
| Trained → flat scored | 104/104 | 2/104 | 261/624 | 32/104 | 0 |
| Trained → NatLang instant | 101/104 | 2/104 | 286/624 | 44/104 | 3 |

Clause and disposition outcomes were registered as secondary. They help diagnose behavior but do not replace the exact-document primary result.

Base-author NatLang exceeds its flat control by **8.97 percentage points** in clause accuracy, with a paired interval of **4.33 to 13.62 points**. Trained-author NatLang exceeds its flat control by **4.01 points**, with a paired interval displayed as **0.00 to 8.17 points**. The stored near-zero endpoint is floating-point roundoff, approximately `4e-18` after reversing the saved contrast; it is not evidence of a strictly positive lower bound.

Changing from the base to the trained author raises the flat workflow's clause count from 232 to 261, but changes NatLang's count from 288 to 286. Exact-success differences between the authors are small: +2 documents in flat and +1 in NatLang. The descriptive exact-success interaction is −0.96 percentage points, with an interval of −3.85 to +1.92. These secondary observations do not establish that the trained author is generally better. Each author supplied only one frozen instruction, so document-level uncertainty does not account for variability across possible author generations.

## Failure analysis and class balance

The six failures are the same three source documents in both NatLang arms: NDA58, NDA521 and NDA546. The benchmark detected a truncated argument in the old runtime's rendered scoring context and failed **before any native scoring forward** for those cells. The matching flat cells completed. No incomplete evidence was silently scored; all six failures retain zero task credit.

The independent terminal custody check audited all **1,212 successful NatLang scoring requests**, finding the complete document and hypothesis and three finite option scores in every one. It found no foreign request, failed native forward, unsettled work, prompt-accounting mismatch or input-custody defect. The rendering failure is an implementation defect retained in this frozen series, not a reason to discard those cases. A subsequent code revision repaired complete-input handling in a separately labeled eight-case smoke; confirmation was not rerun.

The gold labels comprise **215 entailed, 152 contradicted and 257 not-mentioned judgments**. The disposition balance is 25 approve, 26 reject and 53 redline. The 624 clauses are correlated within 104 source groups.

Contradiction detection is a concrete semantic weakness. Correct contradiction judgments out of 152 were only **4, 3, 6 and 0**, respectively, in the table's arm order. Trained-author NatLang never selected `contradicted` on any of its 606 completed judgments. This is an observed selection pattern; the experiment does not identify whether model ability, instruction framing, literal label likelihoods or some combination caused it.

As a post hoc class-balance diagnostic, always choosing `not_mentioned` would match 257/624 clause labels and all six labels on two documents. That diagnostic was not a registered competitor and is excluded from the primary test. It reinforces why typed validity and aggregate clause accuracy alone are insufficient evidence of useful automation quality.

## Executor work and author-inclusive cost

Every completed finite document ordinarily requires six three-way score calls, or **18 native option forwards**. The three pre-scoring failures in each NatLang arm explain its 54 fewer forwards. Lower request counts for those arms therefore do not imply that they completed the same work more efficiently. Both NatLang arms still reserved more tokens than their flat counterparts. Every successful document uses 18 scorer forwards in either workflow.

| Author → workflow | Executor forwards | Physical prompt tokens | Physical output tokens | Reserved tokens | Summed cell seconds |
| --- | ---: | ---: | ---: | ---: | ---: |
| Base → flat | 1,872 | 4,535,958 | 1,872 | 4,537,830 | 389.72 |
| Base → NatLang | 1,818 | 4,627,620 | 1,818 | 4,629,438 | 413.99 |
| Trained → flat | 1,872 | 4,313,190 | 1,872 | 4,315,062 | 375.93 |
| Trained → NatLang | 1,818 | 4,411,278 | 1,818 | 4,413,096 | 403.39 |

The output tokens in this table are the SGLang scorer's one unused trigger token per option, not generated executor reasoning. Prompt work counts each physical forward, including repeated prefixes; it is not a count of unique document tokens.

Quality execution totals are **7,380 native forwards, 17,888,046 physical prompt tokens, 7,380 trigger tokens and 17,895,426 reserved tokens**. There are zero failed or unsettled native requests. Health is separate: four native calls, 100 prompt tokens, five generated tokens and 167 reserved tokens. The complete confirmation bridge therefore recorded 7,384 native calls, all settled.

The two author calls were made earlier and reused without regeneration:

| Author | Native calls | Prompt tokens | Generated tokens | Reserved tokens | Seconds |
| --- | ---: | ---: | ---: | ---: | ---: |
| Base Inkling | 1 | 3,521 | 1,519 | 7,617 | 9.63 |
| Trained Inkling | 1 | 3,521 | 93 | 7,617 | 3.97 |

For a deployment of one selected workflow to 104 documents, adding its author once gives:

| Deployment | Author + executor calls | Author + physical prompt tokens | Author + physical output tokens | Reserved tokens | Reserved tokens per document | Author + summed cell seconds |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Base → flat | 1,873 | 4,539,479 | 3,391 | 4,545,447 | 43,706.22 | 399.35 |
| Base → NatLang | 1,819 | 4,631,141 | 3,337 | 4,637,055 | 44,587.07 | 423.62 |
| Trained → flat | 1,873 | 4,316,711 | 1,965 | 4,322,679 | 41,564.22 | 379.90 |
| Trained → NatLang | 1,819 | 4,414,799 | 1,911 | 4,420,713 | 42,506.86 | 407.36 |

Those are separate deployment estimates. Summing them would count each author twice. The physical experiment produced only two unique author calls, reused across pilot and confirmation; **incremental confirmation author inference was zero**. Hosted author work and local GPU executor work remain distinct. Reserved tokens are capacity reservations, not monetary charges.

Summed cell seconds exclude coordinator startup, verification and idle overhead. The first-to-last quality native-request span was **2,626.87 seconds** (43.78 minutes), which includes gaps between cells but still is not the full authoring-plus-job latency. No cross-hardware speed or dollar-cost claim is made.

## Provenance and public reproduction

| Artifact | Identity |
| --- | --- |
| Execution commit | `d6906d2fffab5e2ed6bf94fc1989f91c6481c405` |
| Confirmation manifest ID | `2d5c567159fd021c93df527c24368113348dbcde3acb9bcddb09483b81b2c05a` |
| Manifest file SHA256 | `3198238958072e0e15cccf78503544acad224bde118271e9ca94231ebd923a03` |
| Final summary SHA256 | `d44087a39db20b27a133b56f4826610fe034384f127aba23c01100018aadc0d7` |
| Final native ledger SHA256 | `e51b680026be15d2625d5f82f975135dd05cdc837519803596163f0d8d8a7194` |
| Terminal custody handoff SHA256 | `6f4b521d1c7acbe31aa2acad94126cef32e4f7144f268ff49e26a0f8b7dea3d3` |
| Public confirmation JSON SHA256 | `bf5157dcbae27b1524b21077e523b531aad36931e4b2ea34fd924901a3228b65` |

The [bundle guide](benchmarks/contractnli-v2/README.md) contains public statistical and plotting reproduction instructions. The generic author instructions are published verbatim with hashes. The model/server/code/data identities and selection rules are preserved in the registration, development report and public artifact. Full local receipts, private trained-sampler access, account routes and raw documents are not distributed.

Source-group separation within this benchmark does not certify training cleanliness. ContractNLI appeared in prior local training, and complete pretraining exposure is unknown. This qualification applies even to positive secondary observations. The result is a specific controlled measurement on this projection, with useful failure analysis; it is not an official leaderboard result or evidence that the trained model is ready for general automated contract review.
