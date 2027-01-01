# Long-Context Aggregation & Multi-Hop Synthesis Playbook

Compose the `.nl` thinking procedures (`planLongContextAggregation.nl`, `classifyRecordBatch.nl`, `synthesizeMultiHopChain.nl`) with the crisp engines in `chunkRecords.ts`, `chunkedMapReduce.ts`, and `auditRecords.ts`:

1. **Choose the right execution mode first (`planLongContextAggregation.nl`):**
   - **Structured records (deterministic counts/filters/sums):** Parse via `auditRecords.parseAuditRecords` or `chunkRecords.parsePipeRecords` and aggregate strictly in code.
   - **Coarse-batched semantic classification + exact tallying:** Load and batch in one call via `await chunkRecords.loadAndBatchContext("context.txt", { read })` (or `chunkRecords.parsePipeRecords` + `chunkRecords.batchRecords`), classify each batch with `classifyRecordBatch.nl`, and aggregate deterministically with `chunkRecords.tallyCounts` and `chunkRecords.rankCounts`.
   - **Large unstructured documents:** Use `chunkedMapReduce` (`splitDocumentChunks`, `mapReduceDocument`) built on `askBatch` and `compressOutput` so every chunk is covered without blowing the context window.
   - **Multi-hop / deep-research QA:** Read `docs/index.json` or `corpus/index.json`, retrieve candidate documents, chain every bridge fact verbatim with `synthesizeMultiHopChain.nl`, and verify exact answer granularity via `answer-writer` before emitting `answer.json`.
2. **Always count and rank in code:** Use `chunkRecords.tallyCounts` and `chunkRecords.rankCounts` for exact frequencies, argmax/argmin, and tie handling instead of mental counting.
3. **Never drop tail chunks:** Check `totalRecords` against classified/processed counts before finalizing `answer.txt` or `answer.json`.
