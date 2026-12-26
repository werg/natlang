---
description: Analyze heat/exposure telemetry, suspected honeypots, defensive vulnerabilities, and rival covert signals to plan safe covert operations and counter-intelligence posture.
args:
  engineFamily: string
  exposureAndAssetSummary: string
  suspectedTrapsOrIntrusions: string
  rivalSignals: string
returns: "{ heatGates: string[]; covertSequence: string[]; counterIntelActions: string[]; disinformationMoves: string[]; workerDelegationOptions: string[] }"
readout: json
---
Inspect `engineFamily`, `exposureAndAssetSummary`, `suspectedTrapsOrIntrusions`, and `rivalSignals` to design a disciplined stealth and info-warfare plan.

1. Define hard `heatGates` specifying exact exposure/trace thresholds that force immediate cooldown, log-scrubbing, or route rotation before a crackdown hits.
2. Order `covertSequence` as recon -> foothold -> surgical exfil/sabotage -> cleanup while blacklisting known traps from `suspectedTrapsOrIntrusions`.
3. Specify `counterIntelActions` for hardening crown-jewel assets, running sweeps, and placing honeypots where rival raids are most likely.
4. Propose targeted `disinformationMoves` via `ctx.send` only when misdirection shifts rival pressure away from your active targets.
5. Output 3–5 concise snake_case `workerDelegationOptions` for espionage/cyber specialist workers.
