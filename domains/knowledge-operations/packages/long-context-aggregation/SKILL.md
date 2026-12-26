# Long-Context Coarse-Batched Aggregation & Chunked Map-Reduce

Use `chunkRecords.ts` (`loadAndBatchContext`, `parseContextRecords`, `parsePipeRecords`, `batchRecords`, `tallyCounts`, `rankCounts`) + `classifyRecordBatch.nl` for pipe-delimited or line-per-item record lists, and `chunkedMapReduce.ts` (`splitDocumentChunks`, `mapReduceDocument`, `reduceChunkFindings`) built natively on `askBatch` + `compressOutput` for arbitrary 16k–100k+ char documents/logs.

1. **One-call parse & coarse-batch directly from `context.txt` inside `eval` (handles BOTH `Date: ... || User: ... || Instance: ...` pipe records AND plain line-per-item files with zero bash/python temp files):**
   ```ts
   const { format, totalRecords, records, batches } = await chunkRecords.loadAndBatchContext('context.txt', {
     read,
     maxBatches: 10,
     maxCharsPerBatch: 14000,
   });
   const parts = await Promise.all(batches.map((b) => classifyRecordBatch(instruction, JSON.stringify(labels), JSON.stringify(b))));
   const counts = chunkRecords.tallyCounts(parts.flatMap((p) => p.results.map((r) => r.label)));
   const ranked = chunkRecords.rankCounts(counts);
   ```
   Or pass pre-read text directly: `await chunkRecords.loadAndBatchContext(String(await read('context.txt')), { maxBatches: 10 })`, or compose `chunkRecords.parsePipeRecords` + `chunkRecords.batchRecords` manually when custom field filtering is needed.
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
4. **Aggregate and verify before finishing.** Merge batch outputs deterministically via `chunkRecords.tallyCounts` / `chunkRecords.rankCounts` or `chunkedMapReduce.reduceChunkFindings`, verify exact answer formatting (`answer.txt` or `answer.json`), and write the final answer cleanly.
