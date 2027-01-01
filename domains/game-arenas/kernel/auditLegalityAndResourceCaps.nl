---
description: Audit a game-arena doctrine for action legality rejections, resource/upkeep floors, action/delegation caps, optional-field null safety, and cross-world generalization.
args:
  apiReferenceExcerpt: string
  rejectionAndErrorTelemetry: string
  doctrineCode: string
returns: "{ legalityBugs: string[]; resourceFloorGuards: string[]; crossWorldHardcodingRisks: string[]; concreteCodeFixes: string[] }"
readout: json
---
Audit `doctrineCode` against `apiReferenceExcerpt` and `rejectionAndErrorTelemetry`:

1. **Zero rejections (`legalityBugs`, `resourceFloorGuards`):** Eliminate invalid target IDs, wrong ownership, out-of-range moves, unaffordable costs, action cap (`<= 12`) or delegation cap (`<= 2`) breaches, and stability/heat/upkeep floor violations using `ctx.lib.safeAct`.
2. **Generalization (`crossWorldHardcodingRisks`, `concreteCodeFixes`):** Remove any hardcoded map/node/unit IDs so the doctrine computes targets dynamically across unseen worlds and opponent pools.
