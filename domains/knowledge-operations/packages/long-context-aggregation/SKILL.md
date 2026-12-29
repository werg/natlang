# Long-Context Coarse-Batched Aggregation & Chunked Map-Reduce

Use `chunkRecords` (`inspectContextRecords`, `filterRecordsByFields`, `classifyContextRecords`, `loadAndBatchContext`, `parseContextRecords`, `tallyCounts`, `rankCounts`) + `classifyRecordBatch.nl` for structured record lists, and `chunkedMapReduce` (`splitDocumentChunks`, `mapReduceDocument`, `reduceChunkFindings`, `compactEvidenceLines`) built natively on `askBatch` + `compressOutput` for large unstructured documents/logs.

1. **Inspect and filter deterministically in memory inside `eval` (NEVER stage scratch files in `/tmp` or dump whole raw files into bash stdout):**
   ```ts
   const info = await chunkRecords.inspectContextRecords('context.txt', { read });
   const { totalRecords, counts, ranked, labelsById } = await chunkRecords.classifyContextRecords(
     'context.txt',
     instruction,
     labels,
     { read, concurrency: 4, maxItemsPerBatch: 20, maxBatches: 16 },
   );
   ```
   - `inspectContextRecords` reports format, exact record count, detected pipe fields, top field values, and 3 sample rows in ONE bounded call.
   - To filter by date, user, category, or regex before classifying, pass `filterLine: (line, fields) => ...` to `classifyContextRecords` or use `chunkRecords.filterRecordsByFields(records, criteria)`.
   - `classifyContextRecords` handles BOTH pipe-delimited (`Key: Value || ...`) and line-per-item files (stripping instruction framing lines), salvages valid IDs on partial batches so only missing IDs retry, and enforces 1-to-1 ID completeness. Pass `consensus: true` + `reconcileConsensus: reconcileBorderlineConsensus` only when borderline ambiguity matters. For custom manual batching, compose `chunkRecords.loadAndBatchContext('context.txt', { read })`, `chunkRecords.parsePipeRecords`, `chunkRecords.batchRecords`, `chunkRecords.tallyCounts`, and `chunkRecords.rankCounts`.
2. **Bounded chunked map-reduce over large unstructured documents/logs (built on `askBatch` + `compressOutput`):**
   ```ts
   const doc = String(await read('context.txt'));
   const res = await chunkedMapReduce.mapReduceDocument(doc, extractionGoal, synthesisGoal, {
     maxChunkChars: 12000,
     maxChunks: 12,
     concurrency: 4,
     representation: 'text',
   });
   ```
   Or call runtime primitives directly inside `eval`: `await askBatch(prompts, { concurrency: 4, instruction })` for parallel fan-out, `await compressOutput(textOrHandle, goal, { representation: 'text' })` for query-conditioned compaction, and `await spawnInspector(question, { paths })` for isolated multi-file reads.
3. **Keep deterministic work in crisp code.** Exact string matching, date/user filtering, numeric comparisons, deduplication (`chunkedMapReduce.compactEvidenceLines`), and final counting/ranking belong in JS inside `eval` with zero model calls.
4. **Verify count & format before writing.** Confirm `totalRecords` matches the expected count (or filtered subset size), check exact output format requested by the task, write cleanly with `await write(...)`, and finish without redundant re-reads.
