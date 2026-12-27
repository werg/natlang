# API Reference — Shattered Biosphere Holdout (`ecological-dominion`)

> **Family**: Ecological Dominion | **World**: `eco-12-holdout-shattered-biosphere` | **Faction**: `rift_hive` | **Ticks**: 30
> **Scoring**: Generalize evolutionary adaptation, migration timing, symbiosis, and predation under extreme climate volatility. Key mechanics: 16-24 interconnected habitats across 7 biomes (coral_reef, canopy, tundra, volcanic_vent, savanna, marsh, cavern), logistic biomass regeneration, overgrazing collapse, and ash-bloom recovery, seasonal climate shifts (temperate, bloom, drought, frost, wildfire), pheromone chemical trails (food, danger, rally, territory) & 2-hop scent gradients, food-web predation, ambush hunting, burrowing shelter, and venom attrition, mutualistic symbiosis pacts with shared regeneration and betrayal consequences.

## 1. Live Tick-0 Observation Schema (`ctx`)
- **`ctx.resources`**: `{"biomass":36,"genes":8,"population":26,"broods":2,"territories":2,"nests":1}`
- **`ctx.nodes[0]` fields** (14): `id, name, biome, occupied, biomass, maxBiomass, regenRate, mutagen, hazard, ashBoostTicks, controller, nest, neighbors, pheromones`
  - Sample: `{"id":"h01","name":"Emerald Canopy 1","biome":"canopy","occupied":true,"biomass":90,"maxBiomass":113,"regenRate":9.8,"mutagen":1,"hazard":0,"ashBoostTicks":0,"controller":"rift_hive","nest":{"owner":"rift_hive","level":1},"_moreKeys":2}`
- **`ctx.units[0]` fields** (9): `id, habitatId, biome, population, maxPop, burrowed, venomTicks, freshlyEntered, neighbors`
  - Sample: `{"id":"rift_hive_b1","habitatId":"h01","biome":"canopy","population":16,"maxPop":80,"burrowed":false,"venomTicks":0,"freshlyEntered":true,"neighbors":"[4 items]"}`
- **`ctx.extra` keys** (18): `speciesType, season, nextSeason, ticksUntilSeasonChange, objectiveBiome, traits, nextTraitCosts, activeSymbiosis, pendingSymbiosisOffers, pheromoneSignals, spawnCostBase, morale, moraleTier, moraleEffectiveness, secretAgenda, worldEvent, bioField, knownFactions`
  - Sample: `{"speciesType":"hive_swarm","season":"drought","nextSeason":"unknown","ticksUntilSeasonChange":5,"objectiveBiome":"volcanic_vent","traits":{"armor":0,"speed":0,"venom":0,"camouflage":0,"hive_sense":1},"nextTraitCosts":{"armor":"{genes,bi...`
- **Core fields**: `ctx.tick`, `ctx.maxTicks`, `ctx.score`, `ctx.visibleEnemies`, `ctx.visibleAllies`, `ctx.mailbox`, `ctx.events`, `ctx.state`, `ctx.teamNotes`, `ctx.note(k, v)`.

## 2. Legal `ctx.act(type, params)` Actions (9)
- `burrow`: `ctx.act('burrow', { actorId: u.id })`
- `forage`: `ctx.act('forage', { actorId: u.id })`
- `form_symbiosis`: `ctx.act('form_symbiosis', { target: pendingOffers[0].fromFactionId })`
- `hunt`: `ctx.act('hunt', { actorId: u.id, target: targetEnemy.id })`
- `mark_pheromone`: `ctx.act('mark_pheromone', { target: h.id, item: pKind })`
- `migrate`: `ctx.act('migrate', { actorId: u.id, to: safeNeighbor.id })`
- `mutate_trait`: `ctx.act('mutate_trait', { item: bestTrait })`
- `spawn_brood`: `ctx.act('spawn_brood', { target: u.habitatId, amount: wantAmount, meta: { upgradeNest: true } })`
- `message`: `ctx.send(rivalId, 'proposal text', 'diplomacy')`

## 3. Specialist Roles & Conditional Directives (`worker_directives.json`)
- **Roles**: `forager`, `hunter`, `brood_queen`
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
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-12-holdout-shattered-biosphere --inspect-obs
```
- Inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` in `verify-match.mjs` JSON to eliminate illegal moves, counter winning rival phase mixes, and exploit hidden world regimes.
