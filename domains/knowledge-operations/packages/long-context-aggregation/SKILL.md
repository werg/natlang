# Long-Context Coarse-Batched Aggregation

Use `chunkRecords.ts` (`batchRecords`, `tallyCounts`, `rankCounts`) for exact splitting and counting, and `classifyRecordBatch.nl` only for genuinely semantic per-item judgments.

1. **Inspect and parse deterministically first.** Read the prompt/question and inspect the first ~40 lines and total line/byte count of `context.txt` or `corpus/` with crisp JS/Python before making any model calls. Extract record IDs, timestamps, users, and raw text with deterministic parsing.
2. **Keep deterministic work in crisp code.** Exact string matching, date filtering, numeric comparisons, deduplication, and final counting/ranking belong in JS or Python with zero LLM calls.
3. **Coarse-batch semantic labeling (4–12 calls total, never per-item loops).** When items require semantic classification (e.g. topic, sentiment, entity type, or stance), use `batchRecords(items, { maxBatches: 10, maxCharsPerBatch: 14000 })` so 20–60 items are classified per call, and run `classifyRecordBatch` across batches in parallel with `Promise.all` (or `askBatch`). Never loop `nl()` once per line or per user.
4. **Aggregate and verify before finishing.** Merge batch outputs deterministically via `tallyCounts` / `rankCounts`, double-check tie-breaking and exact answer formatting (e.g. `answer.txt` or `answer.json`), and write the final answer cleanly without extra retries.
