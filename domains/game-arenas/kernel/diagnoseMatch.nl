---
description: Diagnose a competitive multi-agent match replay, verifier telemetry, doctrine, and worker directives to produce a focused root-cause diagnosis and mutation plan.
args:
  briefSummary: string
  verifierReport: string
  currentDoctrine: string
  currentDirectives: string
returns: "{ primaryFailureMode: 'type_error' | 'runtime_error' | 'legality' | 'fog_of_war' | 'economy' | 'delegation' | 'coordination' | 'diplomacy'; rootCauses: string[]; doctrineMutations: string[]; directiveMutations: string[]; expectedRewardLift: string }"
readout: json
---
Inspect `briefSummary`, `verifierReport`, `currentDoctrine`, and `currentDirectives` to diagnose why the faction underperformed and plan the highest-leverage improvements.

1. Classify `primaryFailureMode` by inspecting telemetry in strict priority order:
   - `"type_error"` if `doctrine.ts` fails strict `types.d.ts` TypeScript checking or `worker_directives.json` is invalid JSON.
   - `"runtime_error"` if `totalRuntimeErrors > 0` or the doctrine hits V8 VM timeout or per-tick delegation caps (`<= 2` delegations/tick).
   - `"legality"` if `legalityRate < 0.85` or `rejectionSummary.totalRejected` is high due to unguarded IDs, costs, or invalid targets.
   - `"delegation"` if `totalDelegations === 0`, `delegationReliance.reliesOnDelegation === false` (dummy unused `ctx.delegate` call), directives exceed 360 chars (`directiveDiagnostics.bloatedRoles`), or option tokens fail to match conditional `if`/`when`/`prioritize`/`avoid` anchors.
   - `"fog_of_war"`, `"economy"`, `"coordination"`, or `"diplomacy"` based on `rivalAutopsy`, `regimeDiagnostics`, `matches[].summary`, and score trajectories.
2. Ground every entry in `rootCauses` in concrete metrics or code lines from `verifierReport`, `currentDoctrine`, and `currentDirectives`.
3. Provide ordered, concrete edits in `doctrineMutations` (strictly typed legality guards, `ctx.state` memory, `ctx.lib` algorithmic helpers, phase transitions, objective conversion, and <=2/tick `ctx.delegate` calls whose outputs directly control branching decisions) and `directiveMutations` (<360-char conditional role playbooks aligned to option tokens).
4. Summarize the expected gain in win rate, `relativeMargin`, or legality in `expectedRewardLift`.
