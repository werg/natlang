---
description: Plan a fast, latency-safe batched evidence audit that indexes all clauses or claims in one eval pass and avoids serial per-item nested LLM loops.
args:
  taskPrompt: string
  workspaceFiles: string[]
  itemCountAndSchema: string
returns: { indexingCallPlan: string; batchingStrategy: string; keyAdjudicationAxes: string[]; validatorToRun: string }
---
Plan a clean, fast evidence audit for `taskPrompt` given `workspaceFiles` and `itemCountAndSchema`:

1. **Single-pass indexing (`indexingCallPlan`):** Specify the exact crisp helper call (`spanCitations.buildClauseAuditPackets`, `evidenceIndex.buildClaimEvidencePacket`, or `findExcerpts`) to build compact packets for ALL items in one `eval` turn.
2. **Batching discipline (`batchingStrategy`):** Process compact packets in 1–2 batched adjudication turns (or parallel `askBatch` for large sets), explicitly avoiding slow serial per-clause/per-claim nested `.nl` loops.
3. **Adjudication & validation (`keyAdjudicationAxes`, `validatorToRun`):** Highlight the top legal/scientific traps for this task type and name the exact deterministic validator to assert before writing the output JSON.
