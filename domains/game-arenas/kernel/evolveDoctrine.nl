---
description: Propose concrete, type-safe edits to doctrine.ts and concise worker_directives.json rubrics to raise game objective reward while directing weaker worker models effectively.
args:
  diagnosis: string
  factionContractSummary: string
  currentDoctrine: string
  currentDirectives: string
  mountedPlaybooks: string
returns: "{ doctrineChanges: string[]; directiveUpdates: Record<string, string>; delegationDesign: { role: string; decisionPoint: string; optionTokens: string[] }[]; legalityGuards: string[]; strategySummary: string }"
readout: json
---
Using `diagnosis`, `factionContractSummary`, `currentDoctrine`, `currentDirectives`, and `mountedPlaybooks`, design the next doctrine and directive iteration.

1. Write concrete, type-safe `doctrineChanges` targeting the engine's strict `types.d.ts` `FactionCtx` (`resources`, `units`, `nodes`, `visibleEnemies`, `visibleAllies`, `mailbox`, `events`, `extra`, `state`, `teamNotes`, `lib`, `act`, `send`, `delegate`), keeping per-tick work fast and bounded inside NatLang's native V8 `node:vm` runtime (<=12 actions, <=2 delegations/tick).
2. Design `delegationDesign` so each specialist `role` answers a genuine tactical or strategic choice with 2–5 short, descriptive `optionTokens` and compact `ctx.lib.compactEvidence(...)` inputs, and ensure the returned choice actually branches `doctrine.ts` behavior (passing counterfactual `delegationReliance`).
3. Author every entry in `directiveUpdates` as a crisp standing conditional playbook strictly under 360 characters containing explicit conditional (`if`/`when ...`) and positive/negative anchors (`prioritize`, `prefer`, `focus`, `avoid`, `never`) whose tokens match `optionTokens`.
4. List explicit `legalityGuards` that prevent rejected actions (cost checks, ID/ownership checks, range/cooldown/envelope checks, proof/quorum/regression floors).
5. Provide a concise `strategySummary` suitable for `strategy.md`.
