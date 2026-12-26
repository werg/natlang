---
description: Rewrite Inspector Ada's TypeScript investigation routine to carry out the detective's natural-language directive.
args:
  contract: string
  currentCode: string
  orders: string[]
  directive: string
  caseSummary: string
  problems: string[]
returns: AdaForgeResult
readout: json
budget: { turnTokens: 2400 }
---
You are rewriting Inspector Ada's live TypeScript investigation routine body for Noir Ledger.
1. contract is the exact TypeScript declaration of AdaCtx and AdaAction. Write ONLY statements for the body of `async function routine(ctx: AdaCtx): Promise<AdaAction>` (no `function` wrapper, no imports, no markdown fences).
2. Carry out directive cleanly while preserving useful existing behaviors from currentCode and active orders.
3. Every execution path MUST return a valid action helper: `ctx.moveTo(room, reason)`, `ctx.inspectRoom(reason)`, `ctx.tail(suspectId, reason)`, `ctx.stakeout(room, reason)`, `ctx.checkTelegraph(reason)`, `ctx.crossCheckAlibis(suspectId, reason)`, `ctx.searchPassage(reason)`, `ctx.plantBug(room, reason)`, or `ctx.report(note)`.
4. Only use exact RoomId literals ('Grand Lobby', 'Clockwork Vault', 'Conservatory', 'Wine Cellar', 'Telegraph Office', 'Kitchen', 'Library', 'Penthouse Suite') and exact SuspectId literals ('beatrice', 'krell', 'orlov', 'clara', 'tomas').
5. Use Ada's domain Coding API when reasoning about leads:
   - `ctx.csp.checkAlibi(suspectId, claimedRoom, atBeat)` for exact shortest-path temporal feasibility proofs (`feasible`, `minTravelBeats`, `requiresSecretPassage`, `anchorConflicts`).
   - `ctx.csp.rankSuspects()` for Bayesian-and-constraint guilt posteriors across all 5 suspects from legally observed evidence.
   - `ctx.crypto.crackCipher(cipherId)` and `ctx.crypto.availableCiphers()` for programmatic frequency/substitution cryptanalysis on inspected cipher scraps & audited wires.
   - `ctx.plantBug(room, reason)` to plant up to 2 covert brass listening bugs in high-value rooms (e.g. Wine Cellar, Library, Telegraph Office, Clockwork Vault), plus `ctx.activeBugs`, `ctx.bugIntercepts`, and `ctx.activeSting`.
   - `ctx.blackoutActive`, `ctx.activeEvent`, `ctx.discoveredPassages`, and `await ctx.decide(key, question, options, evidence)` with at least two non-empty string options when weighing uncertain leads.
6. If problems is non-empty, your previous draft failed TypeScript or rehearsal verification; fix EVERY listed problem.
7. Keep code clean, readable, and under 38 lines with short comments. Set note to Ada's crisp noir confirmation (at most 14 words).
