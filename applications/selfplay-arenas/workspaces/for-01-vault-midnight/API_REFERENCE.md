# API Reference — Vault at Midnight (`forensic-syndicate`)

> **Family**: Forensic Syndicate | **World**: `for-01-vault-midnight` | **Faction**: `verdict_bureau` | **Ticks**: 22
> **Scoring**: Eliminate impossible suspects using shortest-path travel times, unmask the culprit, accomplice, and method, and file an airtight indictment. Key mechanics: temporal-spatial-alibi-csp, shortest-path-feasibility-checking, contradiction-graph-deduction, unreliable-bribed-witnesses, encrypted-ledger-forensics, red-herring-disinformation.

## 1. Live Tick-0 Observation Schema (`ctx`)
- **`ctx.resources`**: `{"budget":36,"indictmentsLeft":2,"anchorsVerified":0,"ledgersDecrypted":0,"solvedFlag":0}`
- **`ctx.nodes[0]` fields** (4): `id, name, isCrimeRoom, travelTimes`
  - Sample: `{"id":"R0","name":"Vault_Core","isCrimeRoom":true,"travelTimes":{"R0":0,"R1":1,"R2":3,"R3":3,"R4":5,"R5":6}}`
- **`ctx.units[0]` fields** (4): `id, role, status, anchorsVerified`
  - Sample: `{"id":"verdict_bureau_inv","role":"investigator","status":"active","anchorsVerified":0}`
- **`ctx.extra` keys** (10): `crimeRoom, crimeTick, methods, suspects, witnesses, ledgers, casebook, verifiedAnchors, decryptedLedgers, rumors`
  - Sample: `{"crimeRoom":"R0","crimeTick":5,"methods":"[4 items]","suspects":"[5 items]","witnesses":"[6 items]","ledgers":"[6 items]","casebook":[],"verifiedAnchors":[],"decryptedLedgers":[],"rumors":[]}`
- **Core fields**: `ctx.tick`, `ctx.maxTicks`, `ctx.score`, `ctx.visibleEnemies`, `ctx.visibleAllies`, `ctx.mailbox`, `ctx.events`, `ctx.state`, `ctx.teamNotes`, `ctx.note(k, v)`.

## 2. Legal `ctx.act(type, params)` Actions (6)
- `audit_ledger`: `ctx.act('audit_ledger', { target: unauditedLedgers[i].id })`
- `file_indictment`: `ctx.act('file_indictment', { target: ctx.state.provenCulprit, to: ctx.state.provenAccomplice, item: ctx.state.provenMethod, })`
- `interview_witness`: `ctx.act('interview_witness', { target: uninterviewed[0].id })`
- `plant_red_herring`: `ctx.act('plant_red_herring', { target: innocent.id, to: 'all' })`
- `verify_alibi`: `ctx.act('verify_alibi', { target: unverifiedSuspects[i].id, meta: { tick: crimeTick } })`
- `message`: `ctx.send(rivalId, 'proposal text', 'diplomacy')`

## 3. Specialist Roles & Conditional Directives (`worker_directives.json`)
- **Roles**: `investigator`, `cryptanalyst`, `counter_fixer`
- Keep **every role directive strictly under 360 chars** and use `await ctx.delegate(role, question, options, evidence)` (max 2 delegations/tick; zero delegations fails verification).
- **Conditional playbook syntax** (evaluated against numeric/boolean keys in `evidence` + specialist-only intel cues like `hazard_imminent`, `pivot_soon`, `leader_gap`, `rival_posture`, `spam_risk`, `regime_hint`):
  - `if <key> >= <num> prioritize <option>` (supports `>=`, `<=`, `==`, `!=`, `>`, `<`, `=`)
  - `when <signal> avoid <option>` / `when <signal> prioritize <option>` / `when !signal ...`
  - Always pair `prioritize`/`prefer` anchors with `avoid`/`never` guards matching exact option tokens.
  - Example directive: `"if tick >= 18 prioritize endgame_push; when hazard_imminent prioritize defend; when spam_risk avoid repeat; prefer scout_frontier."`

## 4. Shared Tactical Library (`ctx.lib`)
- `ctx.lib.phase(ctx.tick, ctx.maxTicks)` — returns `"early" | "mid" | "late"` progress phase for timing builds vs endgame pivots.
- `ctx.lib.trackFog(ctx.state, ctx.nodes, ctx.visibleEnemies, ctx.tick)` — persists `seenNodes`, `lastSeenEnemies`, and `unexploredAdj` across fog-of-war ticks.
- `ctx.lib.rankTargets(items, scorer, limit?)` — deterministic top-K target ranking with stable tie-breaking.
- `ctx.lib.profileRivals(ctx.state, ctx.events, ctx.mailbox, ctx.factionId)` — tracks rival `{ actions, aggression, economy, lastTick }` profiles.
- `ctx.lib.safeAct(ctx, acts, proposal, maxActions?)` — guarded action push with cap, affordability (`meta.cost`), and same-tick deduplication.
- `ctx.lib.compactEvidence(obj, maxKeys?)` — trims delegation `evidence` to small high-signal numeric/boolean keys for weak workers.
- `ctx.lib.chooseDiverseAction(ctx.state, candidates, maxStreak?)` — penalizes single-action streaks to avoid hidden-regime spam decay.

## 5. Typed Runtime & Live Forensics
- `doctrine.ts` executes in NatLang's native TypeScript runtime and is strictly type-checked against **`types.d.ts`** (exact `Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, and `ctx.lib`).
- Return `ActionProposal[]` (max **12 actions/tick**); max **2 `ctx.delegate(...)` calls/tick**; guard array lookups to keep `runtimeErrors === 0`.
```sh
# Print live tick-0 observation & legal action manual JSON:
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world for-01-vault-midnight --inspect-obs
```
- Inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` in `verify-match.mjs` JSON to eliminate illegal moves, counter winning rival phase mixes, and exploit hidden world regimes.
