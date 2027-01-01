---
description: Verify rollback safety, stateful/schema compatibility, escalation owners, and concrete post-mitigation health checks before executing an incident mitigation plan.
args:
  proposedMitigation: string
  incidentContextAndRunbook: string
returns: { safeToExecute: boolean; blastRadiusRisks: string[]; requiredEscalations: string[]; healthVerificationMetrics: string[] }
---
Audit `proposedMitigation` against `incidentContextAndRunbook`:

1. Check irreversibility/data-loss risks (DB migrations, cache stampedes, stateful leader failover) and SLA escalation requirements (`blastRadiusRisks`, `requiredEscalations`).
2. Define exact quantitative `healthVerificationMetrics` proving recovery before closing or downgrading the incident.
