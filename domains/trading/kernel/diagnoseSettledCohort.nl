---
description: Diagnose a statistically significant cluster of settled multi-horizon trading losses to propose targeted living-domain procedure, sizing, or helper improvements without overfitting single-trade noise.
args:
  failureClusterSummary: string
  settledAutopsies: string
  currentDomainPlaybooks: string
returns: "{ rootCauseCategory: 'regime_mismatch' | 'catalyst_overreaction' | 'rumor_chasing' | 'excessive_sizing' | 'execution_slippage' | 'horizon_mismatch' | 'unhedged_beta'; concreteFindings: string[]; playbookEdits: string[]; crispHelperChanges: string[]; regimeKbLessons: { regime: string; horizonBucket: string; lesson: string }[] }"
readout: json
---
Using `failureClusterSummary`, `settledAutopsies`, and `currentDomainPlaybooks`, diagnose the recurring edge leak across the settled cluster.

1. Separate market-wide beta shocks from idiosyncratic thesis errors, execution slippage drag, and RMS/sizing mistakes across the cluster.
2. Identify the primary `rootCauseCategory` supported by multiple settled autopsies (never extrapolate from one outlier trade).
3. Propose concise `playbookEdits` and any crisp numerical `crispHelperChanges` that will be gated by multi-regime walk-forward replay before promotion.
4. Distill reusable, regime-scoped `regimeKbLessons` with explicit positive criteria and negative guards.
