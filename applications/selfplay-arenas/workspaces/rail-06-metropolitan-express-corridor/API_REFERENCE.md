# API Reference — Metropolitan Express Corridor (`rail-barons`)

> **Family**: Rail Barons | **World**: `rail-06-metropolitan-express-corridor` | **Faction**: `continental_express` | **Ticks**: 26
> **Scoring**: Upgrade high-traffic corridors to interlocking and electric signals, run 2-hop express and armored mail schedules, and outlast rival rate wars. Key mechanics: transcontinental-rail-networks, sealed-bid-land-auctions, unsurveyed-terrain-fog-of-war, signal-blocks-and-congestion, multi-class-locomotives, labor-unions-and-strikes.

## 1. Live Tick-0 Observation Schema (`ctx`)
- **`ctx.resources`**: `{"cash":810,"escrowedCash":0,"steel":56,"coal":20,"unionMorale":74,"wageRate":16,"strikeTicks":0,"builtTracks":2,"controlledDepots":3}`
- **`ctx.nodes[0]` fields** (15): `id, name, kind, x, y, col, coast, supply, demand, freightYield, passengerDemand, depotOwner, weather, neighbors, inVision`
  - Sample: `{"id":"h01","name":"Abilene Stockyard","kind":"port_terminal","x":9,"y":22,"col":0,"coast":"west","supply":"mail","demand":"coal","freightYield":48,"passengerDemand":39,"depotOwner":"continental_express","_moreKeys":3}`
- **`ctx.units[0]` fields** (12): `id, trainClass, nodeId, cargo, cargoUsed, cargoCap, condition, maxCondition, revenueEarned, deliveries, acted, delayedTicks`
  - Sample: `{"id":"continental_express_express_1","trainClass":"express","nodeId":"h01","cargo":{"coal":0,"steel":0,"grain":0,"mail":0},"cargoUsed":0,"cargoCap":10,"condition":100,"maxCondition":100,"revenueEarned":0,"deliveries":0,"acted":false,"de...`
- **`ctx.extra` keys** (12): `corridors, auctions, freightContracts, myCharters, completedPublicMilestones, rivals, myCoastToCoast, weatherSeason, signalCosts, surveyCost, leaseMinFee, railOps`
  - Sample: `{"corridors":"[34 items]","auctions":"[3 items]","freightContracts":"[5 items]","myCharters":"[2 items]","completedPublicMilestones":[],"rivals":"[3 items]","myCoastToCoast":false,"weatherSeason":"spring","signalCosts":{"1":"{cash,steel}...`
- **Core fields**: `ctx.tick`, `ctx.maxTicks`, `ctx.score`, `ctx.visibleEnemies`, `ctx.visibleAllies`, `ctx.mailbox`, `ctx.events`, `ctx.state`, `ctx.teamNotes`, `ctx.note(k, v)`.

## 2. Legal `ctx.act(type, params)` Actions (10)
- `bid_freight`: `ctx.act('bid_freight', { target: bestC.id })`
- `bid_right`: `ctx.act('bid_right', { target: goodLot.lot.edgeId, amount: bidAmt })`
- `dispatch_train`: `ctx.act('dispatch_train', { actorId: train.id, to: bestTarget })`
- `lay_track`: `ctx.act('lay_track', { target: buildable.id })`
- `lease_track`: `ctx.act('lease_track', { target: rivalEdge.id, meta: { mode: 'buyout' } })`
- `negotiate_union`: `ctx.act('negotiate_union', { meta: { mode: 'bonus' } })`
- `survey_grade`: `ctx.act('survey_grade', { target: unsurveyedCand.id })`
- `undercut_rate`: `ctx.act('undercut_rate', { target: topRival.id, meta: { mode } })`
- `upgrade_signal`: `ctx.act('upgrade_signal', { target: washedOut[0].id })`
- `message`: `ctx.send(rivalId, 'proposal text', 'diplomacy')`

## 3. Specialist Roles & Conditional Directives (`worker_directives.json`)
- **Roles**: `dispatcher`, `surveyor`, `negotiator`, `union_liaison`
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
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world rail-06-metropolitan-express-corridor --inspect-obs
```
- Inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` in `verify-match.mjs` JSON to eliminate illegal moves, counter winning rival phase mixes, and exploit hidden world regimes.
