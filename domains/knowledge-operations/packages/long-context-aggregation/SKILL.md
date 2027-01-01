# Long-Context Aggregation & Multi-Hop Synthesis Playbook

Compose `planLongContextAggregation.nl`, `designDeterministicMapReduceSchema.nl`, `classifyRecordBatch.nl`, `reconcileChunkBoundaryAmbiguities.nl`, `verifyAggregateCountsAndRankings.nl`, `extractExactTimelineAndOrdering.nl`, and `synthesizeMultiHopChain.nl` with crisp helpers in `chunkRecords.ts`, `chunkedMapReduce.ts`, and `auditRecords.ts`.

## First-Principles Long-Context Engineering

1. **NEVER Eyeball Long Files — Always Compute Counts & Rankings in Code (`designDeterministicMapReduceSchema.nl`):**
   - When `context.txt` or a corpus is >10 KB or contains dozens/hundreds of labeled items, user turns, dates, or passages, parse ALL records programmatically inside `eval` (`chunkRecords.loadAndBatchContext` or custom regex/JSON parser) so **zero records are missed or double-counted**.
   - Check the exact total record count (`N`) first and assert `classified.size === N` at the end!

2. **Coarse-Batched Parallel Semantic Map + Deterministic Reduce (`classifyRecordBatch.nl`, `verifyAggregateCountsAndRankings.nl`):**
   - When the question asks for frequency/count/most-common/least-common/comparison across semantic labels (e.g., classifying each entry into an exact taxonomy of categories), group items into **coarse batches of ~25–40 numbered items** (`[id] text`) and classify batches in parallel with `askBatch(...)` returning strict JSON `{ "id": "EXACT_LABEL" }`!
   - Always validate that every returned label belongs to the exact allowed taxonomy, every batch ID was returned (retry only missing/malformed IDs!), and compute ALL final totals, comparisons (`more common than`, `exact difference`, `most frequent`, `least frequent`, `user with highest count`), and tie-breaks strictly in JS/Python code!

3. **Timelines, Filtering & Multi-Hop Chains (`extractExactTimelineAndOrdering.nl`, `synthesizeMultiHopChain.nl`, `reconcileChunkBoundaryAmbiguities.nl`):**
   - Parse dates into canonical `YYYY-MM-DD` (handling month names, `MM/DD/YYYY`, ordinal dates) before filtering "before/after/between" date windows or finding earliest/latest events.
   - Watch chunk boundaries: never split a multi-line record or user/date header across two chunks without carrying the active header metadata into the next chunk!
   - For multi-hop QA across documents, verify EVERY hop explicitly with quoted source evidence (`doc_id` / excerpt) before answering.
