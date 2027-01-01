---
description: Plan deterministic parsing versus coarse-batched semantic extraction for a knowledge-operations task so zero records are dropped and exact counts/joins are computed in code.
args:
  taskPrompt: string
  workspaceFilesAndSizes: string
  sampleRecordExcerpt: string
returns: { extractionMode: 'pure_deterministic' | 'coarse_batch_map_reduce' | 'multi_hop_retrieval'; recordDelimiterAndSchema: string; batchingPlan: string; deterministicReductionSteps: string[] }
---
Design the extraction pipeline for `taskPrompt` using `workspaceFilesAndSizes` and `sampleRecordExcerpt`:

1. **Choose `extractionMode`:** Use `'pure_deterministic'` when all needed fields are directly parseable by code; use `'coarse_batch_map_reduce'` (parallel `askBatch` over coarse batches of 20–50 items + deterministic JS/Python tallying) when semantic classification is required across many records; use `'multi_hop_retrieval'` for targeted multi-document synthesis.
2. **Schema & batching (`recordDelimiterAndSchema`, `batchingPlan`):** Define exact record boundaries, preserved unique IDs, and coarse batch sizes ensuring 100% coverage with zero serial per-record LLM loops.
3. **Reduction (`deterministicReductionSteps`):** Specify the exact deterministic JS/Python counting, filtering, date sorting, tie-breaking, and verification assertions.
