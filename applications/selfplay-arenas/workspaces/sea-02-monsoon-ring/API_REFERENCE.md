# API Reference — Ring of the Monsoon (`maritime-archipelago`)

> **Family**: Maritime Archipelago | **World**: `sea-02-monsoon-ring` | **Faction**: `admiralty` | **Ticks**: 30
> **Scoring**: Exploit shifting monsoon sightlines to control outer ports, protect trade convoys, and recover storm-hidden relics. Key mechanics: shifting-trade-winds, monsoon-fog-of-war, ship-classes-and-tacking, port-arbitrage-markets, naval-blockades, letters-of-marque-privateering.

## 1. Live Tick-0 Observation Schema (`ctx`)
- **`ctx.resources`**: `{"gold":250,"timber":34,"relicsSecured":0,"tradeRevenue":0}`
- **`ctx.nodes[0]` fields** (20): `id, name, kind, x, y, neighbors, weather, spotted, specialty, demand, owner, shipyard, fortification, blockadedBy, reefRisk, myLoyalty, ownerLoyalty, market, relicHint, searched`
  - Sample: `{"id":"z01","name":"Windward Bastion","kind":"port","x":86,"y":62,"neighbors":"[4 items]","weather":"clear","spotted":true,"specialty":"spice","demand":"timber","owner":"admiralty","shipyard":true,"_moreKeys":8}`
- **`ctx.units[0]` fields** (15): `id, shipClass, nodeId, hp, maxHp, crew, maxCrew, cannons, cargoCap, cargoUsed, cargo, relicsCount, moveLeft, tackingTo, blockading`
  - Sample: `{"id":"admiralty_s1","shipClass":"frigate","nodeId":"z01","hp":112,"maxHp":112,"crew":48,"maxCrew":48,"cannons":15,"cargoCap":26,"cargoUsed":0,"cargo":{"spice":0,"rum":0,"timber":0,"silk":0},"relicsCount":0,"_moreKeys":3}`
- **`ctx.extra` keys** (18): `windDir, windVec, nextWindShiftTick, homePortId, activeMarques, knownRelicNodes, rivals, shipCosts, maxFleetSize, breakdown, worldEvent, reputation, reputationStanding, secretAgenda, synergiesTriggered, recentSynergies, navigation, api`
  - Sample: `{"windDir":"SE","windVec":{"dx":0.7071,"dy":0.7071},"nextWindShiftTick":4,"homePortId":"z01","activeMarques":[],"knownRelicNodes":[],"rivals":"[3 items]","shipCosts":{"schooner":"{gold,timber}","sloop":"{gold,timber}","frigate":"{gold,ti...`
- **Core fields**: `ctx.tick`, `ctx.maxTicks`, `ctx.score`, `ctx.visibleEnemies`, `ctx.visibleAllies`, `ctx.mailbox`, `ctx.events`, `ctx.state`, `ctx.teamNotes`, `ctx.note(k, v)`.

## 2. Legal `ctx.act(type, params)` Actions (10)
- `blockade`: `ctx.act('blockade', { actorId: ship.id, target: here.id })`
- `board_ship`: `ctx.act('board_ship', { actorId: ship.id, target: target.id })`
- `broadside`: `ctx.act('broadside', { actorId: ship.id, target: target.id })`
- `chart_search`: `ctx.act('chart_search', { actorId: ship.id })`
- `commission_ship`: `ctx.act('commission_ship', { target: buildPort.id, item: cls })`
- `issue_marque`: `ctx.act('issue_marque', { target: topRival.id })`
- `repair_port`: `ctx.act('repair_port', { actorId: ship.id })`
- `sail`: `ctx.act('sail', { actorId: ship.id, to: route.nextTarget })`
- `trade_port`: `ctx.act('trade_port', { actorId: ship.id })`
- `message`: `ctx.send(rivalId, 'proposal text', 'diplomacy')`

## 3. Specialist Roles & Conditional Directives (`worker_directives.json`)
- **Roles**: `navigator`, `gunner`, `quartermaster`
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
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world sea-02-monsoon-ring --inspect-obs
```
- Inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` in `verify-match.mjs` JSON to eliminate illegal moves, counter winning rival phase mixes, and exploit hidden world regimes.
