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
   - `"type_error"` if `doctrine.ts` fails `FactionCtx` TypeScript checking or `worker_directives.json` is invalid JSON.
   - `"runtime_error"` if `totalRuntimeErrors > 0` or the doctrine hits QuickJS step/delegation caps.
   - `"legality"` if `legalityRate < 0.85` or `actionsRejected` is high due to unguarded IDs, costs, or invalid targets.
   - `"delegation"` if `totalDelegations === 0`, directives exceed 360 chars, or option tokens fail to match explicit `prioritize`/`avoid` anchors.
   - `"fog_of_war"`, `"economy"`, `"coordination"`, or `"diplomacy"` based on score trajectory, `matches[].summary`, and `matches[].sampleEvents`.
2. Ground every entry in `rootCauses` in concrete metrics or code lines from `verifierReport`, `currentDoctrine`, and `currentDirectives`.
3. Provide ordered, concrete edits in `doctrineMutations` (crisp legality guards, `ctx.state` memory, phase transitions, objective conversion, and <=2/tick `ctx.delegate` calls) and `directiveMutations` (<360-char role rubrics with explicit `prioritize`/`avoid` keywords aligned to option tokens).
4. Summarize the expected gain in win rate, relative score, or legality in `expectedRewardLift`.
