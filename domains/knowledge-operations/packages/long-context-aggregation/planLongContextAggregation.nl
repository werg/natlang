---
description: Choose the optimal strategy for a long-context or multi-document aggregation task (exact deterministic parsing vs chunked semantic map-reduce vs multi-hop doc chaining).
args:
  question: string
  fileInventorySummary: string
  sampleRecordsPreview: string
returns: { mode: "deterministic_parse" | "coarse_batch_classify" | "chunked_map_reduce" | "multi_hop_chain"; batchPlan: string; deterministicSteps: string[]; semanticSteps: string[]; outputFormat: string }
---
Inspect `question`, `fileInventorySummary`, and `sampleRecordsPreview` to select the cleanest, highest-accuracy execution plan:

1. **Select `mode`:**
   - Use `deterministic_parse` when every filter, group key, date/month, or numeric amount is explicitly structured in pipe-delimited or JSON/CSV records (`auditRecords` / `chunkRecords.parsePipeRecords`) — count and sum strictly in code without eyeballing.
   - Use `coarse_batch_classify` when records require semantic labeling (e.g. category/topic/sentiment classification) followed by exact programmatic tallying (`chunkRecords.loadAndBatchContext` + `classifyRecordBatch.nl` + `chunkRecords.tallyCounts` / `chunkRecords.rankCounts`).
   - Use `chunked_map_reduce` when scanning large unstructured narrative files (`chunkedMapReduce`) to extract structured facts before aggregating.
   - Use `multi_hop_chain` when answering a bridge/comparison question across indexed documents (`synthesizeMultiHopChain.nl`).
2. **Specify `batchPlan`, `deterministicSteps`, `semanticSteps`, and `outputFormat`:** Bound every batch size cleanly so no record is skipped or truncated, state which tallies happen in code vs `.nl`, and specify the exact deliverable format (`answer.txt` or `answer.json`).
