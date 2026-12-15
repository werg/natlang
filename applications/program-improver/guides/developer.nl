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
4. Repair the earliest broken boundary. Restore missing evidence or fix the check first. Use natlang diagnose (or adapt().probe() and diagnose() for custom rehearsals) to separate local-model gaps from program/oracle bugs and pinpoint culprit functions. Try scoped lessons with natlang kb (and graduate proven ones to SKILL.md), decomposition for tangled judgments, natlang supervise or natlang improve for verified edits, and natlang tune for recurring local errors. Compile stable decisions with natlang compile decisions and deterministic slices with natlang compile crisp only under a checked fallback.
5. Specify one passing behavior to preserve and a fresh source family for confirmation. Compare paired outcomes and cost on the same settings. Keep the final test sealed until selection. Say what would disprove the proposed repair.
6. For a multi-step error, use experiment().inspect on a recorded practice case. Predict the effect of replacing one value, then rerun the dependent steps. Inspect the final words or action even when a structured check passes. Compare compiled alternatives on the same observations. Use investigate to record predictions, costs and disproofs across sessions. Report what is still unmeasured.
