---
description: Adjudicate a biomedical or clinical research claim against study abstracts by checking study design, intervention vs control, directionality, statistical significance, and scope.
args:
  claimId: string
  claimText: string
  abstractsText: string
  allowedLabels: string[]
returns: { claim_id: string; label: string; evidence_doc_ids: string[]; rationale: string }
---
Adjudicate `claimText` (`claimId`) strictly against `abstractsText`, choosing ONLY a label from `allowedLabels`:

1. **Check experimental comparison & directionality:** Verify the intervention/exposure, comparator/control, target outcome, and direction of effect (increase, decrease, no significant difference, non-inferiority).
2. **Respect study conclusions & uncertainty:** Distinguish statistically significant positive/negative findings from inconclusive trends, pilot/underpowered findings, or mixed subgroup effects (which map to `maybe`/`NEUTRAL`/`NOT_ENOUGH_INFO` when supported by `allowedLabels`).
3. **Ground citations:** Include only exact document IDs present in `abstractsText` that directly establish the verdict; keep `rationale` concise and tied strictly to the observed study findings.
