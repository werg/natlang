# Training proposal for the next local Natlang model

**Decision for the trainer.** Add a small curriculum of student mistakes repaired by a stronger teacher, then test whether the next checkpoint learns a new rule from fewer local examples. Keep the current run unchanged. This is a proposed experiment. No improvement is claimed.

## What to teach

A resident says “I lent Anwen the cart until dawn.” Ask who owes a return. Then swap the lender and borrower. Keep the object and time fixed. A word check can pass both replies when the model gets the relationship backwards. Score the lender, borrower, object, deadline and spoken answer separately. Include cases where the speaker heard only a fragment and the right answer expresses uncertainty.

Use three families for the pilot.

* Conversations about invitations, obligations, negation, hearsay and changing commitments. Require the answer to agree with the structured interpretation.
* Small office tasks where a user reverses an earlier request or where a handoff changes who may approve it. Check the resulting records.
* Nested Natlang functions where a child supplies an observation, a caller uses it, and an external fixture checks the resulting state. Include cases where an early action should be left alone.

For each family author a generator with a latent situation and an executable oracle. Give each source situation, all paraphrases, translations, role reversals and alternate renderings a common group. Assign groups to training, development and sealed confirmation before generating variants. Reserve entire new function implementations and one further domain for transfer. Check overlap against the protected registry before any request to a teacher, knowledge store or fitter. Reuse the repository’s lineage and admission process.

## Collection and loss

1. Freeze a student checkpoint and tokenizer. Start with 64 training groups per family and a pair per group. Include clean successes so preserving correct behavior matters. Run the student with the same tools, context limits, model roles and sampling law used at deployment.
2. On a failure, ask the controller to identify the earliest decision that explains it. Replay the prefix in a fresh fixture. Replace one turn, return control to the student and score the entire outcome. Keep divergent, declined and unsuccessful repairs in the failure counts. Compare these single interventions with the existing longer teacher continuations in the tuning pipeline.
3. Treat the optional teaching export as a **review queue**. Reconstruct the original request, check the teacher reply against the actual tool schema, replay under the root oracle, confirm the changed decision matters on its contrast, and apply normal native row admission. Require the exact program, student, teacher, tokenizer, scorer, sampling, split and request identities. Quarantine missing evidence, unsupported actions, untrusted text and judge-only labels. Never ingest the session history, judge text or whole export as supervised answers.
4. Render through the existing native training path. Mask the complete student prefix, tool results and environment text. Put loss only on admitted teacher actions. Balance by group so lengthy retries carry no extra weight. Start with one corrected example, one matched successful student example and two ordinary native rows per block. Maintain the normal replay mixture outside these blocks. Include episodes with zero, one and several in-context demonstrations. Randomize their order, names and surface form within the training partition.
5. For a controller training set, keep a separate record of each available move, its prior training evidence and its cost. Label a move from its measured effect on fresh **training-only** sibling tasks. Include stopping when solved, asking for an informative contrast and reverting a harmful edit. Omit validation and confirmation outcomes from these labels. Keep the controller and student targets separate.

## Evaluation and release

Compare the existing recipe and the proposed mixture at matched tokens and compute. For each checkpoint compare unaided execution, examples alone, existing instruction optimization and teaching. Use 0, 1, 2, 4 and 8 labeled support examples per new task with identical support pools, independent query groups and equal allowances for model calls, tokens, elapsed time and external oracle queries. Include a teacher-only reference. Fix all other roles, seeds, engines, scoring and benchmark versions. Track external fitting cost separately.

Select the recipe on development data. Lock it before opening confirmation once. Use at least 100 independent confirmation groups per family for the pilot and publish raw paired counts, failures, abstentions, both-members-correct rate, regressions on previously correct cases, task success by support size and a paired 95% bootstrap interval resampling whole groups. Report median and p95 latency, calls and tokens per solved task, peak memory and the fraction of proposals rejected at each stage. Include a clean-context transfer evaluation with the knowledge store empty.

Advance only with a positive lower bound on paired end-to-end gain at the prespecified four-example point, no new failures on required regression gates, and compliance with the serving budget. An inconclusive pilot needs fresh groups. Record the revision and dirty state, immutable split and artifact hashes, model and tokenizer identities, engine settings, exact budgets, seeds and complete receipts. Keep the previous release selectable.
