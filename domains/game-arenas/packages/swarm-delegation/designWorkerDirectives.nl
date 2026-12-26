---
description: Design concise <360-character worker_directives.json rubrics and cleanly tokenized ctx.delegate option menus so weaker worker models make reliable tactical choices under fog of war.
args:
  roles: string[]
  decisionPoints: string[]
  currentDirectives: string
  observedDelegationIssues: string
returns: "{ directives: Record<string, string>; delegationSpecs: { role: string; question: string; options: string[]; evidenceKeys: string[] }[]; noiseMitigations: string[] }"
readout: json
---
Given specialist `roles`, tactical `decisionPoints`, `currentDirectives`, and `observedDelegationIssues`, produce a high-signal delegation design for weaker worker models.

1. For each role in `roles`, write a concise standing rubric in `directives` that is strictly under 360 characters and uses explicit positive anchors (`prioritize`, `prefer`, `always`, `focus`, `favor`) and negative guards (`avoid`, `never`, `skip`) directly preceding exact option keywords.
2. For each entry in `delegationSpecs`, define one short `question`, 2–5 semantically descriptive snake_case `options` whose tokens align with the role's directive, and minimal `evidenceKeys` needed to separate the options cleanly.
3. Ensure the combined turn design never exceeds 2 `ctx.delegate` calls per tick and includes deterministic fallback handling in `noiseMitigations` so noisy weak-worker outputs never trigger rejected actions or runtime errors.
