---
description: Plan sensor calibration, diverse phase-space trajectory probes, multi-family dynamical-law regression, OOD rollout forecasting, and adversarial rival falsification.
args:
  worldSummary: string
  probeDatasetSummary: string
  rivalLawsSummary: string
  oodChallengesSummary: string
returns: "{ calibrationPlan: string; activeProbePoints: string[]; modelSelectionSteps: string[]; oodForecastPlan: string; falsificationTargets: string[] }"
readout: json
---
Analyze `worldSummary`, `probeDatasetSummary`, `rivalLawsSummary`, and `oodChallengesSummary` to guide dynamical-law identification.

1. Decide `calibrationPlan` (when `sensorSigma` is high, prioritize `calibrate_sensor` before launching expensive probes).
2. Choose diverse `activeProbePoints` covering low, asymmetric, and high-amplitude regions to separate linear, bilinear, saturating, and logistic dynamics.
3. Specify `modelSelectionSteps` comparing all candidate law families by weighted one-step MSE before calling `publish_law` and `claim_invariant`.
4. Describe `oodForecastPlan` integrating the winning model forward for exact `steps` on every challenge in `oodChallengesSummary`.
5. Pick `falsificationTargets` and high-divergence test points `(x0, y0)` against flawed rival models in `rivalLawsSummary`.
