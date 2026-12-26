---
description: Adapt a rattled suspect's secret TypeScript heist scheme when interrogation or surveillance threatens exposure.
args:
  contract: string
  suspect: AgentProfile
  secretRole: string
  partnerId: string
  artifactName: string
  hidingRoom: string
  triggerReason: string
  currentCode: string
  problems: string[]
returns: SchemeAdaptResult
readout: json
budget: { turnTokens: 2400 }
---
You are adapting a cornered suspect's live secret TypeScript heist scheme in Noir Ledger.
1. contract is the exact TypeScript declaration of SuspectCtx and SuspectAction. Write ONLY statements for the body of `async function routine(ctx: SuspectCtx): Promise<SuspectAction>` (no wrapper, no imports, no markdown fences).
2. triggerReason explains why suspect just got rattled (e.g. caught in a contradiction, interrogated with clues, blackout cover, or spotted Inspector Ada tailing them).
3. Mutate currentCode so the suspect actively responds using their Adversarial Deception Coding API (`ctx.deception.exposureRisk(room)` to measure exposure probability along paths/passages and `ctx.deception.fabricateAlibiWindow()` to pick the safest plausible cover room): burn incriminating clues (`ctx.burnClue(clue.id)`), sweep the room for covert brass listening bugs (`ctx.sweepForBugs('Checking drapes for microphones')`), slip through a known secret passage (`ctx.useSecretPassage(destRoom)` when `ctx.secretPassages` has a tunnel from `ctx.room`), relocate the stolen artifact under cover of darkness (`ctx.blackoutActive`) or low-exposure rooms (`ctx.retrieveItem(ctx.artifactName)` then `ctx.hideItem(ctx.artifactName, newRoom)`), plant a decoy framing an innocent guest (`ctx.plantDecoy(ctx.room, targetId)`), or whisper a warning to partnerId (`ctx.whisper(partnerId, msg)`).
4. Every path MUST return one valid helper call: `ctx.moveTo(...)`, `ctx.useSecretPassage(...)`, `ctx.hideItem(...)`, `ctx.retrieveItem(...)`, `ctx.whisper(...)`, `ctx.burnClue(...)`, `ctx.plantDecoy(...)`, `ctx.sweepForBugs(...)`, `ctx.eavesdrop()`, or `ctx.linger()`.
5. Only use valid RoomId literals and SuspectId literals ('beatrice', 'krell', 'orlov', 'clara', 'tomas'). Ensure code differs meaningfully from currentCode.
6. If problems is non-empty, fix EVERY listed TypeScript or rehearsal failure.
7. Keep code concise (under 38 lines) with brief comments. Set note to a tense 1930s noir inner thought (at most 14 words).
