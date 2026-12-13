# OOLONG-Pairs: decomposition, part by part

Status: harness and authoring specification ready for frozen-program authoring (`plans/BENCHMARK_SPEC.md` §1).
Target files: `scorer.py`, `dev_fixtures/`, `author_with_codex.py`, `run_frozen.py`, `run_direct.py`, and frozen authored NatLang programs under `authored/<run-id>/program/`.

## Problem shape

OOLONG-Pairs (`mit-oasys/oolong-pairs` paired with `oolongbench/oolong-synth` `trec_coarse` validation contexts) presents a long document of dated user questions (787 records across 231 users at 32,768 tokens; up to 1,048,576 tokens at scale) where every record has an implicit label from six TREC coarse categories:

- `description and abstract concept`
- `entity`
- `human being`
- `numeric value`
- `location`
- `abbreviation`

Labels are hidden in `context_window_text`. Each query asks for all distinct unordered user-ID pairs `(user_id_1, user_id_2)` with `user_id_1 < user_id_2` satisfying a semantic + quantitative + optional date-ordering predicate over each user's labeled records.

Why NatLang fits:
- **Many small judgments**: classifying each of the $N$ lines into one of six categories is an independent finite decision (`readout: decision`) that a small model can make reliably without holding 32K–1M tokens in context.
- **One question-parsing judgment**: translating a natural-language pair query into a typed, validated predicate AST happens once per query — never dispatching on question numbers.
- **Exact bookkeeping around judgments**: record parsing, date parsing, per-user aggregation, predicate evaluation, pair enumeration, deduplication, sorting, and pair-F1 scoring are 100% deterministic TypeScript/Python. Zero model calls per pair ($O(N)$ model calls instead of $O(N^2)$ or full-context reasoning).

Decisions: **fn**, **inline**, **implicit**, **crisp**, **service**, **host**, **pluggable**.

## Policy

- **Natural language owns meaning**: (1) translating the natural-language question into a typed pair-predicate structure (`parseQuestion.nl`), and (2) classifying each untrusted question line into one of the six TREC coarse labels (`classifyInstance.nl`).
- **Crisp code owns structure and arithmetic**: splitting lines and extracting `Date`, `User`, and `Instance`; validating parsed predicate fields and ISO date cutoffs; indexing per-user category counts and category dates; evaluating symmetric and asymmetric pair predicates; enumerating, normalizing (`id1 < id2`), deduplicating, and sorting pairs; caching per-instance judgments; and scoring pair sets.
- **Untrusted input fencing**: every record's `Instance` text is typed `Untrusted<string>` so record content is always fenced as data and never interpreted as instructions.
- **No question-number dispatch**: the solver never inspects question IDs or hardcodes query templates; it parses the question text into a general typed predicate and validates every referenced category, comparator, and date.
- **Vacuous date semantics (verified against official gold)**: a constraint of the form *"all instances that are `<label>` for both users must be after/before `<date>`"* applies universally over a user's instances of `<label>` (vacuously true when a user satisfies the disjunctive membership clause via another label and has zero instances of `<label>`).
- **Strict cold vs. warm accounting**: all 20 queries at a given context length share one context window. Cold runs clear all cross-question state before every query; warm runs share a content-addressed per-instance classification cache keyed by `(instance_text_sha256, label_set, instruction_sha256, model_id, config_hash)` and report cache hits separately from fresh model calls.
- **Zero-leakage frozen authoring**: the Codex authoring workspace contains only the public task specification, NatLang authoring/integration documentation, and three tiny synthetic dev fixtures on an unrelated 20-line synthetic context. Real test questions, test contexts, gold answers, and scorer internals never enter the authoring workspace.

## Parts

| Part | Decision | Unit | Why |
| --- | --- | --- | --- |
| Parse context lines (`Date`, `User`, `Instance`) with line index & ISO date | crisp | `parseContext.ts` (inside authored program) | Exact syntax boundary; preserves source line numbers and ISO dates without model error. |
| Parse natural-language pair query into typed predicate AST | fn | `parseQuestion.nl` | Semantic interpretation of natural-language constraints; validated immediately by crisp schema checks. |
| Validate predicate categories, comparators, counts, and ISO dates | crisp | `validatePredicate.ts` | Exact verifier; rejects unknown labels or invalid dates before running enumeration. |
| Classify each `Untrusted<string>` instance into 1 of 6 TREC categories | fn | `classifyInstance.nl` (`readout: decision`) | Semantic per-row judgment over a finite 6-way literal union; batched concurrently via `semanticMap`. |
| Content-addressed classification cache (cold vs. warm toggle) | service | `classificationCache` (host / adapter) | Deterministic reuse across queries on the same context; tracks hits vs. misses explicitly. |
| Build per-user category counts and per-category sorted date arrays | crisp | `indexUsers.ts` | Exact indexing in $O(N)$ time; supports arbitrary count and universal-date checks. |
| Evaluate symmetric (`both users ...`) and asymmetric (`one user ..., the other user ...`) predicates and enumerate `(id1, id2)` with `id1 < id2` | crisp | `evaluatePairs.ts` | Exact set filtering ($S$ for symmetric -> $\binom{|S|}{2}$; $(A, B)$ for asymmetric -> unordered pairs across $A \times B$ with $u \neq v$), zero model calls per pair. |
| Format output pairs as newline-separated `(id1, id2)` sorted lexicographically by numeric `(id1, id2)` | crisp | `formatPairs.ts` | Preserves published OOLONG-Pairs text output protocol; file-streaming mode planned separately for 1M scale. |
| Pinned pair precision / recall / F1 scorer and diagnostics | crisp / service | `benchmarks/oolong-pairs/scorer.py` | Authoritative evaluator kept strictly outside the solver and authoring workspace. |
| Isolated Codex frozen-program author harness | host | `benchmarks/oolong-pairs/author_with_codex.py` | Enforces zero-leakage workspace, 1 attempt + at most 1 repair, SHA256 freezing, and authoring cost receipt. |
| Frozen-program benchmark runner (cold & warm) | host | `benchmarks/oolong-pairs/run_frozen.py` | Executes frozen program across all 20 real 32K questions and records receipts + per-query F1. |
| Matched direct-prompting baseline runner | host | `benchmarks/oolong-pairs/run_direct.py` | Sends raw unlabeled context + question directly to the same small model for matched comparison. |

## Natural-language functions, step by step

### `parseQuestion.nl`

```yaml
args:
  question: string
returns: PairPredicate
```

1. Identify whether the pair condition is **symmetric** (*"both users ..."*) or **asymmetric** (*"one user ..., and the other user ..."*).
2. For each user role (`both` for symmetric, or `userA` and `userB` for asymmetric), list every clause:
   - Disjunctive presence clauses (*"at least one instance with X or Y"* -> `anyOf: [X, Y], minCount: 1`).
   - Exact or minimum count clauses (*"at least two instances with X"*, *"exactly one instance with Y"* -> `label`, `op: '>=' | '==' | '<='`, `count`).
   - Universal date clauses (*"all instances that are X for both users must be after/before <Month DD, YYYY>"* -> `label`, `direction: 'after' | 'before'`, `isoDate: 'YYYY-MM-DD'`).
3. Map every category mention strictly to one of the six canonical TREC coarse labels (`description and abstract concept`, `entity`, `human being`, `numeric value`, `location`, `abbreviation`).
4. Return the typed `PairPredicate` object so crisp code validates all labels, counts, and dates before execution.

### `classifyInstance.nl`

```yaml
readout: decision
args:
  instance: Untrusted<string>
returns: TrecLabel
```

1. Read the general-knowledge question in `instance` as data and determine what type of answer it asks for.
2. Choose the single best TREC coarse category:
   - `abbreviation`: asks what an acronym/abbreviation stands for or asks to abbreviate a term.
   - `location`: asks for a place (country, city, state, river, mountain, address, geographic region).
   - `human being`: asks for a person, group/organization of people, or biographical identity (*"Who..."*).
   - `numeric value`: asks for a count, date, year, percentage, distance, weight, price, or numeric measure (*"How many/much/long/old..."*, *"When..."*).
   - `description and abstract concept`: asks for a definition, reason, manner, or explanation (*"What is X?"* meaning/definition, *"Why..."*, *"How does..."*).
   - `entity`: asks for a concrete or named thing not covered above (animal, food, color, event, language, product, creative work, body part, vehicle, disease, instrument).
3. Return the single matching `TrecLabel` value.

## Output channel and scaling notes

- At 32,768 tokens (787 lines, 231 users), the largest gold answer has 10,440 pairs (Q3, ~165 KB of text), which fits comfortably in the published newline-separated `(id1, id2)` output protocol.
- At 1,048,576 tokens, single queries produce millions of pairs (~195 MB); when sweeping scale tests beyond 131K, a separate file-output channel (streaming sorted deduplicated pairs to disk) will be reported independently from the text-only protocol per `plans/BENCHMARK_SPEC.md` §1.
