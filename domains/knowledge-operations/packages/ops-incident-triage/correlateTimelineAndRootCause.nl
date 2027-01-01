---
description: Correlate multi-service alerts, deploy timestamps, and dependency graphs to separate primary upstream root cause from downstream cascading symptoms.
args:
  alertsAndTelemetry: string
  serviceDependencyGraph: string
  recentChanges: string
returns: { primaryRootCauseService: string; timelineSummary: string[]; deduplicatedSymptomAlerts: string[]; confidence: 'high' | 'medium' | 'low' }
---
Correlate `alertsAndTelemetry`, `serviceDependencyGraph`, and `recentChanges`:

1. Order events chronologically and align recent deploys/config flips against the earliest anomalous metric.
2. Trace downstream dependency propagation so cascading timeouts are grouped under the single upstream root cause (`deduplicatedSymptomAlerts`).
3. Report `primaryRootCauseService`, `timelineSummary`, and honest `confidence`.
