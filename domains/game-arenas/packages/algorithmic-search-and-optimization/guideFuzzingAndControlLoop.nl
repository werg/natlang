---
description: Design a branch-distance-guided fuzzing loop or a Kalman-filtered continuous 2D lead-intercept control law.
args:
  engineFamily: string
  observationSummary: string
  noiseAndDynamics: string
  budgetOrFuelState: string
returns: "{ estimatorDesign: string; searchOrControlLaw: string; sensorOrProbePolicy: string; safetyFloor: string; workerDirectiveRules: string[] }"
readout: json
---
Analyze `engineFamily`, `observationSummary`, `noiseAndDynamics`, and `budgetOrFuelState` to design a tight search or feedback-control loop.

1. Specify `estimatorDesign` (Manhattan branch-distance trilateration for fuzzing, or alpha-beta Kalman state filter in `ctx.state` for noisy 2D kinematics).
2. Define exact `searchOrControlLaw` (coordinate descent / differential tracing, or wind/drag-compensated PD lead-intercept thrust).
3. Set `sensorOrProbePolicy` governing when to spend budget/fuel on `diff_trace`, `ping_lidar`, or `refuel_dock`.
4. Define `safetyFloor` preventing over-broad patches, fuel exhaustion, or capture overshoots.
5. Output crisp `<360`-char conditional `workerDirectiveRules`.
