---
description: Structure positive-sum Pareto logrolling treaties, escrow thresholds, compliance audit triggers, and tribunal enforcement actions.
args:
  valuationsSummary: string
  activeTreatiesSummary: string
  partnerReputations: string
  treasuryRemaining: number
returns: "{ proposedSwaps: string[]; acceptCriteria: string; auditTriggers: string[]; tribunalActions: string[]; defectionPolicy: string }"
readout: json
---
Analyze `valuationsSummary`, `activeTreatiesSummary`, `partnerReputations`, and `treasuryRemaining` to maximize coalition treaty welfare.

1. Construct `proposedSwaps` trading low-value concessions for high-value gains with mutually positive surplus.
2. State `acceptCriteria` enforcing minimum net gain and escrow collateral before calling `accept_treaty`.
3. Define `auditTriggers` catching silent partner breaches while avoiding wasted audit spend.
4. List `tribunalActions` invoking tribunal seizure immediately whenever compliance proof is confirmed.
5. State `defectionPolicy` weighing immediate windfall against escrow forfeiture and reputation loss.
