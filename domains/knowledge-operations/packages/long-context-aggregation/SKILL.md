# Long-Context Coarse-Batched Aggregation & Chunked Map-Reduce

Use `chunkRecords.ts` (`classifyContextRecords`, `loadAndBatchContext`, `parseContextRecords`, `parsePipeRecords`, `batchRecords`, `tallyCounts`, `rankCounts`) + `classifyRecordBatch.nl` for pipe-delimited or line-per-item record lists, and `chunkedMapReduce.ts` (`splitDocumentChunks`, `mapReduceDocument`, `reduceChunkFindings`) built natively on `askBatch` + `compressOutput` for arbitrary 16k–100k+ char documents/logs.

1. **One-call resilient classification & counting directly from `context.txt` inside `eval` (handles BOTH `Date: ... || User: ... || Instance: ...` pipe records AND plain line-per-item files, batches <= 16 items / <= 6000 chars with concurrency 4, auto-retries mismatched batches via binary half-splitting, and enforces 1-to-1 ID completeness):**
   ```ts
   const { totalRecords, counts, ranked, labelsById } = await chunkRecords.classifyContextRecords(
     'context.txt',
     instruction,
     labels,
     { read, concurrency: 4, consensus: false, reconcileConsensus: reconcileBorderlineConsensus },
   );
   ```
   Pass `consensus: true` to run 2-pass borderline consensus reconciliation on ambiguous labels, or pass `filterLine: (line, fields) => ...` when filtering by date/user before classification. For custom manual batching, compose `chunkRecords.loadAndBatchContext('context.txt', { read })` + `chunkRecords.tallyCounts` / `chunkRecords.rankCounts`.
2. **Chunked map-reduce over large unstructured documents/logs (built on `askBatch` + `compressOutput`):**
   ```ts
   const doc = String(await read('context.txt'));
   const res = await chunkedMapReduce.mapReduceDocument(doc, extractionGoal, synthesisGoal, {
     maxChunkChars: 12000,
     concurrency: 4,
     representation: 'text',
   });
   ```
   Or call the runtime primitives directly inside `eval`: `await askBatch(prompts, { concurrency: 4, instruction })` for parallel fan-out, `await compressOutput(textOrHandle, goal, { representation: 'text' })` for lossless query-conditioned compaction, and `await spawnInspector(question, { paths })` for isolated multi-file reads.
3. **Keep deterministic work in crisp code.** Exact string matching, date/user filtering, numeric comparisons, deduplication, and final counting/ranking belong in JS inside `eval` with zero model calls.
4. **Aggregate and verify before finishing.** Confirm `totalRecords` matches expected record count, verify exact answer formatting (`answer.txt` or `answer.json`), and write the final answer cleanly.

## Graduated Experience

<!-- kb:kb_fc52ad12d22b -->
- **[pkg:long-context-aggregation | lift=0.34]** Multi-document search-and-answer: read BRIEF.md + corpus/index.json, grep/search only the docs that match the question keywords (do not cat every doc), cross-verify the answer across 2+ docs, then write the exact answer to answer.json.
