# API Reference — The Obsidian League (`guild-markets`)

> **Family**: Guild Markets | **World**: `mkt-12-obsidian-league-holdout` | **Faction**: `obsidian_bank` | **Ticks**: 34
> **Scoring**: Prove full-spectrum economic mastery on an unseen 12-city federation combining arbitrage, monopoly control, futures contracts, embargo warfare, and smuggling risk. Scoring weights: netWorth=1.05, monopoly=1.2, contracts=1.2. Key mechanics: dynamic_supply_demand, caravan_logistics, fog_of_war_quotes, warehouses_and_factors, tariffs_and_bribes, banditry_and_escorts.

## 1. Live Tick-0 Observation Schema (`ctx`)
- **`ctx.resources`**: `{"cash":1000,"inventoryValue":0,"warehouseValue":120,"netWorth":1420,"warehouseCount":1,"caravanCount":3,"contractsCompleted":0,"monopolyCount":0,"reputation":50,"heat":0}`
- **`ctx.nodes[0]` fields** (25): `id, name, region, x, y, observed, quoteTick, intelFreshness, produces, consumes, baseTariff, effectiveTariff, embargoed, bribeActive, guardLevel, buyPrices, sellPrices, prices, stock, hasWarehouse, warehouseLevel, warehouseCapacity, storedCargo, storedUsed, neighbors`
  - Sample: `{"id":"obs_spire","name":"Obsidian Spire","region":"Core","x":50,"y":48,"observed":true,"quoteTick":0,"intelFreshness":0,"produces":"[2 items]","consumes":"[3 items]","baseTariff":0.16,"effectiveTariff":0.128,"_moreKeys":13}`
- **`ctx.units[0]` fields** (10): `id, city, status, destination, eta, capacity, cargo, cargoUsed, escortStrength, smuggling`
  - Sample: `{"id":"obsidian_bank_car_1","city":"obs_spire","status":"idle","destination":null,"eta":0,"capacity":28,"cargo":{},"cargoUsed":0,"escortStrength":0,"smuggling":false}`
- **`ctx.extra` keys** (16): `orderBook, commodities, routes, weatherBlockades, contracts, embargoes, rumors, scoringWeights, monopolized, volumeTraded, activeMarketEvent, activeCrisis, trust, secretObjective, guildUpgrades, guildUpgradeCosts`
  - Sample: `{"orderBook":{"spreadMatrix":"[64 items]","observedSpreadMatrix":[],"priceVelocity":"{grain,timber,iron,glass,...}","contractImpliedYield":"[3 items]","bestSpread":"{from,to,item,observedOrigin,...}"},"commodities":"[8 items]","routes":"...`
- **Core fields**: `ctx.tick`, `ctx.maxTicks`, `ctx.score`, `ctx.visibleEnemies`, `ctx.visibleAllies`, `ctx.mailbox`, `ctx.events`, `ctx.state`, `ctx.teamNotes`, `ctx.note(k, v)`.

## 2. Legal `ctx.act(type, params)` Actions (12)
- `bribe_tariff`: `ctx.act('bribe_tariff', { target: highTariffCity.id })`
- `build_warehouse`: `ctx.act('build_warehouse', { target: c.id })`
- `buy`: `ctx.act('buy', { actorId: car.id, target: origin.id, item: trade.item, amount: maxQty, meta: { smuggle: useSmuggle } })`
- `buy_intel`: `ctx.act('buy_intel', { target: ... })`
- `dispatch_caravan`: `ctx.act('dispatch_caravan', { actorId: car.id, to: destId, meta: { smuggle: smuggleRoute } })`
- `embargo`: `ctx.act('embargo', { target: rival.factionId, from: myWhCity.id, item: monopolyItem })`
- `hire_escort`: `ctx.act('hire_escort', { actorId: car.id, amount: 1 })`
- `post_contract`: `ctx.act('post_contract', { meta: { contractId: bestCtr.contractId } })`
- `sell`: `ctx.act('sell', { actorId: car.id, target: city.id, item, amount: qty, meta: { smuggle: useSmuggle } })`
- `spread_rumor`: `ctx.act('spread_rumor', { target: city.id, item, meta: { direction: 'shortage' } })`
- `upgrade_guild`: `ctx.act('upgrade_guild', { item: pickUpg })`
- `message`: `ctx.send(rivalId, 'proposal text', 'diplomacy')`

## 3. Specialist Roles & Conditional Directives (`worker_directives.json`)
- **Roles**: `trader`, `caravan_master`, `broker`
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
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world mkt-12-obsidian-league-holdout --inspect-obs
```
- Inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` in `verify-match.mjs` JSON to eliminate illegal moves, counter winning rival phase mixes, and exploit hidden world regimes.
