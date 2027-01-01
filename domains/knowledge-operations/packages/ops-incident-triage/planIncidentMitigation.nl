---
description: Plan incident containment, blast-radius mitigation, escalation routing, and post-mitigation verification from triaged alert and service-dependency evidence.
args:
  incidentSummary: string
  severityAndSla: string
  dependencyGraphAndRunbook: string
returns: { immediateContainment: string[]; escalationTargets: string[]; customerImpactAssessment: string; verificationChecks: string[] }
---
Using `incidentSummary`, `severityAndSla`, and `dependencyGraphAndRunbook`:

1. **Blast radius & customer impact (`customerImpactAssessment`):** Trace upstream/downstream service dependencies to distinguish root failing components from cascading alert noise.
2. **Containment (`immediateContainment`):** Order concrete, reversible mitigation steps first (rollback, traffic drain, feature-flag disable, circuit break) grounded strictly in the runbook.
3. **Escalation (`escalationTargets`):** Select exact on-call teams and notification channels required by the severity/SLA matrix.
4. **Verification (`verificationChecks`):** Specify objective health signals (error-rate drop, latency recovery, queue drain, synthetic probe) proving mitigation succeeded.
