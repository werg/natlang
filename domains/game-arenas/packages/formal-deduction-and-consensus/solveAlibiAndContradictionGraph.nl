---
description: Construct a rigorous alibi constraint-satisfaction elimination plan cross-referencing shortest-path travel times, witness reliability, and decrypted financial ledgers.
args:
  roomGraphSummary: string
  suspectsAndAnchors: string
  casebookAndLedgers: string
  budgetRemaining: number
returns: "{ eliminatedSuspects: string[]; suspectCheckOrder: string[]; unreliableWitnesses: string[]; ledgerCrossCheckRule: string; readyToIndict: boolean }"
readout: json
---
Analyze `roomGraphSummary`, `suspectsAndAnchors`, `casebookAndLedgers`, and `budgetRemaining` to solve the forensic deduction CSP cleanly.

1. List `eliminatedSuspects` whose verified physical badge anchors make reaching `crimeRoom` at `crimeTick` mathematically impossible (`dist > dt`).
2. Order `suspectCheckOrder` for remaining unverified suspects to prove the forged alibi with minimal budget.
3. Flag `unreliableWitnesses` whose sightings contradict verified badge travel times.
4. State `ledgerCrossCheckRule` matching decrypted transfers against the CSP-proven culprit (rejecting decoy transfers involving innocent suspects).
5. Set `readyToIndict` to `true` ONLY when culprit, accomplice, method, and badge contradiction are all proven.
