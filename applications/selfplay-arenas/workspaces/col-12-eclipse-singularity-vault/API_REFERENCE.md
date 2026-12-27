# API Reference — Eclipse Singularity Vault (`colony-frontier`)

> **Family**: Colony Frontier | **World**: `col-12-eclipse-singularity-vault` | **Faction**: `umbral_drills` | **Ticks**: 40
> **Scoring**: Survive extreme eclipse cycles, adapt to asymmetric frontier resources, and secure the highest combined expedition rating. Scoring weights: prosperity=1.05, relics=1.35, dominance=1.15, survival=1.25. Key mechanics: fog-of-war-surveying, extractable-veins, power-grid-management, oxygen-heat-survival, environmental-storms-and-quakes, indigenous-wildlife-swarms.

## 1. Live Tick-0 Observation Schema (`ctx`)
- **`ctx.resources`**: `{"titanium":60,"crystal":32,"energy":50,"biomass":36,"oxygen":85,"heat":78,"relics":0}`
- **`ctx.nodes[0]` fields** (19): `id, name, zone, terrain, x, y, neighbors, explored, visible, stale, adjacentToOwned, owner, veins, relics, hazardLevel, structures, wildlife, friendlyDrones, enemyDrones`
  - Sample: `{"id":"S0","name":"Cryo Trench 01","zone":"rim","terrain":"ice_trench","x":10,"y":0,"neighbors":"[4 items]","explored":true,"visible":true,"stale":false,"adjacentToOwned":false,"owner":"umbral_drills","_moreKeys":7}`
- **`ctx.units[0]` fields** (5): `id, role, sectorId, hp, maxHp`
  - Sample: `{"id":"D1","role":"scout","sectorId":"S0","hp":16,"maxHp":16}`
- **`ctx.extra` keys** (23): `colonyName, charter, charterLabel, alive, homeSectorId, population, habitatCap, morale, moraleTier, moraleEffectiveness, secretAgenda, worldEvent, brownout, powerGen, powerUse, netPower, maxDrones, weather, rivals, incomingTrades, outgoingTrades, stats, gridSolver`
  - Sample: `{"colonyName":"Umbral Drill Syndicate","charter":"deep_core_miners","charterLabel":"Deep-Core Miners","alive":true,"homeSectorId":"S0","population":24,"habitatCap":30,"morale":75,"moraleTier":"steady","moraleEffectiveness":1,"secretAgend...`
- **Core fields**: `ctx.tick`, `ctx.maxTicks`, `ctx.score`, `ctx.visibleEnemies`, `ctx.visibleAllies`, `ctx.mailbox`, `ctx.events`, `ctx.state`, `ctx.teamNotes`, `ctx.note(k, v)`.

## 2. Legal `ctx.act(type, params)` Actions (10)
- `build_habitat`: `ctx.act('build_habitat', { target: habSite.id })`
- `build_reactor`: `ctx.act('build_reactor', { target: reactorSite.id })`
- `build_turret`: `ctx.act('build_turret', { target: turretTarget.id })`
- `mine`: `ctx.act('mine', { target: rs.id, item: 'relic' })`
- `raid`: `ctx.act('raid', { target: bestRival.id, amount: fighters.length })`
- `shield_storm`: `ctx.act('shield_storm', {})`
- `survey`: `ctx.act('survey', { target: scored[0].id })`
- `trade_offer`: `ctx.act('trade_offer', { target: offer.from, item: offer.wantItem, amount: offer.wantAmount, meta: { acceptOfferId: offer.id }, })`
- `train_drone`: `ctx.act('train_drone', { item: trainRole, target: extra.homeSectorId })`
- `message`: `ctx.send(rivalId, 'proposal text', 'diplomacy')`

## 3. Specialist Roles & Conditional Directives (`worker_directives.json`)
- **Roles**: `foreman`, `defense_ai`, `surveyor`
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
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world col-12-eclipse-singularity-vault --inspect-obs
```
- Inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` in `verify-match.mjs` JSON to eliminate illegal moves, counter winning rival phase mixes, and exploit hidden world regimes.
