---
description: Evaluate standings, mailbox diplomacy, civic stability floors, and asymmetric faction roles to plan coalition alignment, betrayal timing, and tactical focus.
args:
  engineFamily: string
  standingsAndStability: string
  mailboxAndTrustLedger: string
  asymmetricRoleContext: string
  ticksRemaining: number
returns: "{ stabilityFloors: string[]; coalitionTargets: string[]; betrayalWindow: string; asymmetricTactics: string[]; diplomaticMessages: string[]; workerDelegationOptions: string[] }"
readout: json
---
Assess `engineFamily`, `standingsAndStability`, `mailboxAndTrustLedger`, `asymmetricRoleContext`, and `ticksRemaining` to build a coalition and asymmetric strategy.

1. Set non-negotiable `stabilityFloors` (civic stability, legitimacy, treasury, or boss/party survival thresholds) that override offensive or diplomatic gambles.
2. Choose `coalitionTargets` that contain the current leader while verifying rival promises in `mailboxAndTrustLedger` against observed events.
3. Specify the exact `betrayalWindow` (or hold-alliance condition) based on `ticksRemaining` and retaliation risk.
4. Tailor `asymmetricTactics` to `asymmetricRoleContext` (layered attrition and healer focus for overlord defense; recon, sustain, and focus-fire for raiding parties; institutional leverage for civic factions).
5. Draft concise `diplomaticMessages` (<=280 chars) for `ctx.send` and 3–5 snake_case `workerDelegationOptions` for diplomat/tactician workers.
