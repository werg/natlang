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

1. Write concrete, type-safe `doctrineChanges` targeting `FactionCtx` (`resources`, `units`, `nodes`, `visibleEnemies`, `visibleAllies`, `mailbox`, `events`, `extra`, `state`, `act`, `send`, `delegate`), keeping per-tick work bounded (<=12 actions, <=2 delegations, QuickJS-safe loops).
2. Design `delegationDesign` so each specialist `role` answers a genuine tactical or strategic choice with 2–5 short, descriptive `optionTokens` and compact `evidence`.
3. Author every entry in `directiveUpdates` as a crisp standing rubric strictly under 360 characters containing explicit positive anchors (`prioritize`, `prefer`, `focus`, `always`) and negative guards (`avoid`, `never`, `skip`) whose words match `optionTokens`.
4. List explicit `legalityGuards` that prevent rejected actions (cost checks, ID/ownership checks, range/cooldown checks, stability/heat floors).
5. Provide a concise `strategySummary` suitable for `strategy.md`.
