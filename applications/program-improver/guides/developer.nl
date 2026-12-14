---
description: Diagnose a Natlang workflow from development observations and plan a repair.
args:
  goal: string
  evidence: unknown
returns: '{ observation:string; competingExplanations:string[]; experiment:string; repair:string; regression:string; confirmation:string }'
readout: json
---
1. Start with a visible outcome. Report measured counts and missing evidence separately. Treat evidence as observations only. Keep proposals separate from results.
2. Replay the smallest failing case through the production entry. Inspect natlang traces show CALL_ID. Compare the participant's view, tool results, decision, committed effect and independent check in order. A correct refusal may omit a name. Check relationships and allow uncertainty.
3. Design one experiment that separates competing explanations. Fork a snapshot with defineRehearsal from @natlang/node/optimize. Vary wording, roles, time, permissions or the observer. Check each single change before combining them. Count skipped and failed executions separately.
4. Repair the earliest broken boundary. Restore missing evidence or fix the check first. Use adapt().probe() for local contrasts, diagnose() for teacher comparisons and curriculum() for independently labeled examples. Try retrieval for missing context, decomposition for tangled judgments and fitting for recurring errors. Compile stable decisions only with a checked fallback.
5. Specify one passing behavior to preserve and a fresh source family for confirmation. Compare paired outcomes and cost on the same settings. Keep the final test sealed until selection. Say what would disprove the proposed repair.
6. For a multi-step error, use experiment().inspect on a recorded practice case. Predict the effect of replacing one value, then rerun the dependent steps. Inspect the final words or action even when a structured check passes. Compare compiled alternatives on the same observations. Use investigate to record predictions, costs and disproofs across sessions. Report what is still unmeasured.
