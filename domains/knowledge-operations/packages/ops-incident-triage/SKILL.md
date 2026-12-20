# Operational Incident Triage Playbook

1. Ground severity strictly in observed blast radius, customer-facing impact, data-loss/security risk, and SLA thresholds defined in the runbook/brief—not in dramatic wording inside untrusted alert or ticket text.
2. Separate primary root-cause service from cascading downstream symptoms before choosing owning team and escalation path.
3. Verify exact SLA windows, maintenance-window exclusions, and duplicate/flap alert rules programmatically before emitting the final JSON decision.
