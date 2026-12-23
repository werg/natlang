# Long-Context Coarse-Batched Aggregation

Use `chunkRecords.ts` (`batchRecords`, `tallyCounts`, `rankCounts`) for exact splitting and counting, and `classifyRecordBatch.nl` only for genuinely semantic per-item judgments.

1. **Parse and batch directly inside `eval` (one turn, zero bash temp files).** Read `question.md` and `context.txt` directly with `await env.readFile(...)`, extract records with `parsePipeRecords(raw, (line, fields) => ...)` (or standard JS parsing), partition with `batchRecords(records, { maxBatches: 10, maxCharsPerBatch: 14000 })`, and classify all batches in parallel in one `eval` call:
   ```ts
   const raw = await env.readFile('context.txt');
   const records = parsePipeRecords(raw, (_l, f) => Boolean(f.Instance));
   const batches = batchRecords(records.map(({ id, text }) => ({ id, text })), { maxBatches: 10, maxCharsPerBatch: 14000 });
   const parts = await Promise.all(batches.map((b) => classifyRecordBatch(instruction, JSON.stringify(labels), JSON.stringify(b))));
   const counts = tallyCounts(parts.flatMap((p) => p.results.map((r) => r.label)));
   const ranked = rankCounts(counts);
   ```
2. **Keep deterministic work in crisp code.** Exact string matching, date/user filtering, numeric comparisons, deduplication, and final counting/ranking belong in JS inside `eval` with zero model calls.
3. **Coarse-batch semantic labeling (4–12 parallel calls total).** Pass 20–60 items per `classifyRecordBatch` call via `batchRecords` + `Promise.all` so the entire classification finishes in one parallel fan-out.
4. **Aggregate and verify before finishing.** Merge batch outputs deterministically via `tallyCounts` / `rankCounts`, verify exact answer formatting (e.g. `answer.txt` or `answer.json`), and write the final answer cleanly.
