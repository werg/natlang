# API Reference — Hyperion Dyson Crucible (`orbital-megastructure`)

> **Family**: Orbital Megastructure | **World**: `orb-12-hyperion-dyson-crucible` | **Faction**: `helios_collective` | **Ticks**: 38
> **Scoring**: Prevail over four rival Orbital Consortia across 24 concentric shells while balancing megastructure shares, patents, CME defense, and Kessler containment. Scoring weights: megastructure=1.2, infrastructure=1.05, patents=1.15, stewardship=1.2. Key mechanics: concentric-orbital-shells, exact-delta-v-transfers, kessler-cascade-debris, synchronized-solar-flare-cme, shared-megastructure-milestones, ownership-shares-and-patent-royalties.

## 1. Live Tick-0 Observation Schema (`ctx`)
- **`ctx.resources`**: `{"alloys":54,"propellant":56,"energy":64,"electronics":34,"research":14,"credits":48,"influence":16}`
- **`ctx.nodes[0]` fields** (20): `id, name, ringIndex, type, orbitalRadius, solarFlux, cmeVulnerability, canAssemble, neighbors, edgeDeltaV, radarLevel, tracked, adjacentToOwned, kesslerCascade, owner, collectors, debris, kesslerThreshold, tetherIntegrity, researchYield`
  - Sample: `{"id":"SH-01","name":"Solar Collector Ring A","ringIndex":0,"type":"solar_ring","orbitalRadius":0.4,"solarFlux":2.68,"cmeVulnerability":1.35,"canAssemble":true,"neighbors":"[4 items]","edgeDeltaV":{"SH-02":3.4,"SH-03":3.4,"SH-04":4.9,"SH...`
- **`ctx.units[0]` fields** (9): `id, shellId, destinationShellId, transitTicks, hp, maxHp, stealth, mission, cargo`
  - Sample: `{"id":"TUG-1","shellId":"SH-04","destinationShellId":"SH-04","transitTicks":0,"hp":30,"maxHp":30,"stealth":false,"mission":"logistics","cargo":{"alloys":0,"electronics":0,"propellant":0}}`
- **`ctx.extra` keys** (14): `homeShellId, myOwnershipShares, myReputation, myDebrisCaused, myDebrisCleared, myRoyaltiesEarned, solarCycle, megastructure, patents, trackedIntel, activeTreaties, kesslerSummary, rivals, orbitalMechanics`
  - Sample: `{"homeShellId":"SH-04","myOwnershipShares":0,"myReputation":50,"myDebrisCaused":0,"myDebrisCleared":0,"myRoyaltiesEarned":0,"solarCycle":{"status":"quiet","etaTicks":5,"durationTicks":2,"remainingTicks":0,"intensity":1.02,"targetBands":"...`
- **Core fields**: `ctx.tick`, `ctx.maxTicks`, `ctx.score`, `ctx.visibleEnemies`, `ctx.visibleAllies`, `ctx.mailbox`, `ctx.events`, `ctx.state`, `ctx.teamNotes`, `ctx.note(k, v)`.

## 2. Legal `ctx.act(type, params)` Actions (10)
- `arbitrate_treaty`: `ctx.act('arbitrate_treaty', { item: 'sabotage_tribunal', target: unadjCovert[0].culpritId })`
- `beam_power`: `ctx.act('beam_power', { from: solarSource.id, target: beamDest.id, amount: beamAmt })`
- `build_collector`: `ctx.act('build_collector', { target: buildable[0].id })`
- `claim_patent`: `ctx.act('claim_patent', { item: mySecrets[0] })`
- `clear_debris`: `ctx.act('clear_debris', { target: sweepCandidates[0].id })`
- `deliver_module`: `ctx.act('deliver_module', { target: assemblyShell.id, amount: amt })`
- `harden_shield`: `ctx.act('harden_shield', {})`
- `launch_tug`: `ctx.act('launch_tug', { actorId: tug.id, to: dest.id, meta: { stealth: useStealth, mission: dest.type === 'tether_dock' ? 'harvest' : 'reco...})`
- `sabotage_tether`: `ctx.act('sabotage_tether', { target: ..., meta:{mode} })`
- `message`: `ctx.send(rivalId, 'proposal text', 'diplomacy')`

## 3. Specialist Roles & Conditional Directives (`worker_directives.json`)
- **Roles**: `chief_engineer`, `orbital_nav`, `debris_ops`, `treaty_counsel`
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
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world orb-12-hyperion-dyson-crucible --inspect-obs
```
- Inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` in `verify-match.mjs` JSON to eliminate illegal moves, counter winning rival phase mixes, and exploit hidden world regimes.
