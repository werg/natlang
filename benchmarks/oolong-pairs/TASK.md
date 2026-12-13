# OOLONG-Pairs Task Specification (NatLang Frozen Program)

## Objective

Build a general, reusable **NatLang** program that solves OOLONG-Pairs pairwise user aggregation queries over long contexts of dated general-knowledge questions.

Read the bundled NatLang documentation in `docs/natlang-authoring/` and `docs/natlang-integration/` before writing code.

## Public Input Format

1. **Context file (`--context <path>`)**:
   - A header followed by one dated user-question record per line in the exact format:
     ```text
     Date: Jan 12, 2024 || User: 1001 || Instance: What is the capital city of Portugal ?
     ```
   - `Date` is formatted like `Mon DD, YYYY` (e.g. `Apr 01, 2024`).
   - `User` is an integer user ID. A user may appear on multiple lines with different dates and instances.
   - `Instance` is an unlabeled general-knowledge question string (untrusted user text).
   - Every instance implicitly belongs to exactly one of six TREC coarse categories:
     - `description and abstract concept`
     - `entity`
     - `human being`
     - `numeric value`
     - `location`
     - `abbreviation`

2. **Question file (`--question <path>`)**:
   - A natural-language question asking for all distinct pairs of user IDs `(user_id_1, user_id_2)` (no duplicate pairs, lower ID first: `user_id_1 < user_id_2`) satisfying conditions over each user's labeled instances.
   - Queries may be:
     - **Symmetric** (*"where both users have ..."*), optionally with universal date constraints (*"and all instances that are `<category>` for both users must be after/before `<Month DD, YYYY>`"* — vacuously satisfied if a user has zero instances of `<category>` while satisfying the other clauses).
     - **Asymmetric** (*"such that one user has ..., and the other user has ..."*), combining minimum counts (*"at least one"*, *"at least two"*) and exact counts (*"exactly one"*, *"exactly two"*) across categories.
   - **Never dispatch on question numbers or hardcode specific questions.** Parse any natural-language question in this family into a typed predicate and validate all referenced categories, comparators, counts, and dates before executing.

## Required NatLang Architecture

Follow NatLang-native design principles:
1. **Typed `.nl` functions for semantic judgment**:
   - `parseQuestion.nl`: parses the natural-language question into a validated typed predicate structure.
   - `classifyInstance.nl` (with `readout: decision`): classifies a single `Untrusted<string>` instance into one of the six canonical TREC coarse literal labels.
   - Use `@natlang/node/std` (`semanticMap`) for concurrent classification rather than hand-rolled model loops.
2. **Crisp TypeScript for exact work**:
   - Parsing `Date || User || Instance` lines and dates.
   - Validating parsed predicates.
   - Building per-user category counts and date indexes.
   - Evaluating symmetric and asymmetric predicates and enumerating distinct pairs `(min(u, v), max(u, v))` sorted numerically (`id1` ascending, then `id2` ascending) with **zero model calls per pair**.
   - Supporting an optional `--cache <path>` JSON file storing content-addressed per-instance classifications (keyed by SHA-256 of instance text + model/instruction identity) so repeated queries over the same context can reuse judgments when `--cache` is provided, and run cold when `--cache` is omitted.

## Required CLI & Verification Contract

Create the NatLang package directly in the workspace root (`natlang.json`, `types.ts`, `.nl` files, `main.ts`, etc.) such that:

1. `natlang check --json` passes with zero errors.
2. `natlang build` succeeds cleanly.
3. Running the program:
   ```bash
   natlang run . -- --context <context.txt> --question <question.txt> --output <pairs.txt> [--cache <cache.json>]
   ```
   - Writes all matching pairs to `<pairs.txt>` in `(user_id_1, user_id_2)` format, `user_id_1 < user_id_2`, sorted numerically, one pair per line (empty file if zero pairs).
   - Prints a single JSON object to stdout containing at least:
     ```json
     {
       "pairs_count": 0,
       "model_calls": 0,
       "cache_hits": 0,
       "cache_misses": 0
     }
     ```
4. Optionally support `--mock-labels <json>` (mapping exact instance text to a TREC label) ONLY for offline structural verification in `dev_fixtures/check_dev.py` when no model server is attached. When `--mock-labels` is NOT passed, the program MUST call `classifyInstance.nl` and `parseQuestion.nl` through the NatLang runtime.

Run `python3 dev_fixtures/check_dev.py` to verify your program passes `natlang check` and the synthetic development fixture checks before finishing.
