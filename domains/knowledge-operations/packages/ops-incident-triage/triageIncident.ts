/**
 * Deterministic incident triage: severity from signals, escalation from severity+confidence, routing from severity+domain.
 */

export type Severity = 'sev1' | 'sev2' | 'sev3' | 'sev4';
export type Escalation = 'page-oncall' | 'notify-team' | 'log-only';

export interface TriageSignals {
  customerFacing: boolean;
  dataLossOrSecurity: boolean;
  slaBreach: boolean;
  maintenanceWindow: boolean;
  duplicateOrFlap: boolean;
}

export interface TriageInput {
  signals: TriageSignals;
  confidence: number; // 0..1
  domain: string;
}

/**
 * Compute severity from observed signals.
 * sev1: data loss/security or customer-facing + SLA breach.
 * sev2: customer-facing or SLA breach.
 * sev3: any other signal (maintenance window, duplicate/flap).
 * sev4: no signals.
 */
export function severityFromSignals(signals: TriageSignals): Severity {
  if (signals.dataLossOrSecurity || (signals.customerFacing && signals.slaBreach)) return 'sev1';
  if (signals.customerFacing || signals.slaBreach) return 'sev2';
  if (signals.maintenanceWindow || signals.duplicateOrFlap) return 'sev3';
  return 'sev4';
}

/**
 * Decide escalation from severity and confidence.
 * sev1/sev2 with confidence >= 0.5 -> page-oncall; otherwise notify-team.
 * sev3/sev4 -> log-only.
 */
export function escalationFromSeverity(severity: Severity, confidence: number): Escalation {
  if (severity === 'sev1' || severity === 'sev2') {
    return confidence >= 0.5 ? 'page-oncall' : 'notify-team';
  }
  return 'log-only';
}

/**
 * Route the incident to the owning team based on severity and domain.
 * sev1/sev2 -> 'incident-response'; sev3 -> 'ops-team'; sev4 -> 'log'.
 * The domain is appended for traceability.
 */
export function routeIncident(severity: Severity, domain: string): string {
  const team = severity === 'sev1' || severity === 'sev2' ? 'incident-response' : severity === 'sev3' ? 'ops-team' : 'log';
  return `${team}:${domain}`;
}

/**
 * Full triage decision: severity, escalation, and routing.
 */
export function triageIncident(input: TriageInput): { severity: Severity; escalation: Escalation; route: string } {
  const severity = severityFromSignals(input.signals);
  const escalation = escalationFromSeverity(severity, input.confidence);
  const route = routeIncident(severity, input.domain);
  return { severity, escalation, route };
}
