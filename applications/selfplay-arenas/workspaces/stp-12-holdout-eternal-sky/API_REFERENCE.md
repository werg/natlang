# API Reference — Under the Eternal Blue Sky (`nomad-steppe`)

> **Family**: Nomad Steppe | **World**: `stp-12-holdout-eternal-sky` | **Faction**: `eternal_banner` | **Ticks**: 28
> **Scoring**: Unite every nomadic discipline—ecology, horse logistics, feigned retreats, Blood Oaths, and Kurultai leadership—to claim the Eternal Banner. Key mechanics: 18-24 migratory steppe regions across 7 terrains (lush_grassland, salt_oasis, river_ford, winter_valley, sacred_peak, silk_town, scorched_waste), dynamic pasture & water depletion, overgrazing degradation, and seasonal regeneration, continuous camp migration ahead of dzud blizzards and summer droughts with felt windbreak sheltering, horse logistics: mounted remount ratios governing mobility, scouting reach, and cavalry power, mounted feigned-retreat tactics (feint_ambush) and Outrider horizon scouting screens (scout_horizon), Silk Road caravan trade vs. tribute raiding with merchant goodwill dynamics.

## 1. Live Tick-0 Observation Schema (`ctx`)
- **`ctx.resources`**: `{"provisions":44,"silk":24,"honor":32,"herd":70,"riders":32,"regions":2}`
- **`ctx.nodes[0]` fields** (19): `id, name, terrain, occupied, scouted, pasture, maxPasture, regenRate, water, maxWater, overgrazedTicks, caravanWealth, maxCaravanWealth, dzudIntensity, droughtIntensity, shelter, isKurultaiSite, controller, neighbors`
  - Sample: `{"id":"r01","name":"Orkhon Steppe","terrain":"lush_grassland","occupied":true,"scouted":false,"pasture":113,"maxPasture":141,"regenRate":13,"water":66,"maxWater":84,"overgrazedTicks":0,"caravanWealth":12,"_moreKeys":7}`
- **`ctx.units[0]` fields** (12): `id, kind, regionId, terrain, herd, riders, scouts, mountRatio, morale, sheltered, feintReady, neighbors`
  - Sample: `{"id":"eternal_banner_camp1","kind":"camp","regionId":"r01","terrain":"lush_grassland","herd":48,"riders":18,"scouts":4,"mountRatio":2.7,"morale":86,"sheltered":false,"feintReady":false,"neighbors":"[4 items]"}`
- **`ctx.extra` keys** (17): `clanType, season, nextSeason, ticksUntilSeasonChange, kurultaiStatus, ticksUntilKurultai, bannerHolder, myKurultaiWeight, myKurultaiVote, activeBloodOaths, pendingOathOffers, oathbreaker, oathbreakerUntilTick, merchantGoodwill, activeScoutRegions, knownClans, steppeEcology`
  - Sample: `{"clanType":"oath_riders","season":"spring_thaw","nextSeason":"unknown","ticksUntilSeasonChange":5,"kurultaiStatus":"recess","ticksUntilKurultai":6,"bannerHolder":null,"myKurultaiWeight":74,"myKurultaiVote":null,"activeBloodOaths":[],"pe...`
- **Core fields**: `ctx.tick`, `ctx.maxTicks`, `ctx.score`, `ctx.visibleEnemies`, `ctx.visibleAllies`, `ctx.mailbox`, `ctx.events`, `ctx.state`, `ctx.teamNotes`, `ctx.note(k, v)`.

## 2. Legal `ctx.act(type, params)` Actions (10)
- `feint_ambush`: `ctx.act('feint_ambush', { actorId: u.id, target: enemyInRange.id, to: retreatNb || undefined })`
- `graze_herd`: `ctx.act('graze_herd', { actorId: u.id })`
- `migrate_camp`: `ctx.act('migrate_camp', { actorId: u.id, to: curShelter.nextHopTowardValley })`
- `raid_tribute`: `ctx.act('raid_tribute', { actorId: u.id, target: enemyInRange.id })`
- `scout_horizon`: `ctx.act('scout_horizon', { actorId: u.id, target: scoutHub })`
- `shelter_dzud`: `ctx.act('shelter_dzud', { actorId: u.id })`
- `swear_oath`: `ctx.act('swear_oath', { target: pendingOaths[0].fromFactionId })`
- `trade_silk`: `ctx.act('trade_silk', { actorId: u.id, target: marketNode.id, amount: 10, meta: { mode: 'buy_provisions' } })`
- `vote_kurultai`: `ctx.act('vote_kurultai', { target: ctx.factionId, amount: Math.max(0, pledge) })`
- `message`: `ctx.send(rivalId, 'proposal text', 'diplomacy')`

## 3. Specialist Roles & Conditional Directives (`worker_directives.json`)
- **Roles**: `outrider`, `herdmaster`, `khan_envoy`, `raider_captain`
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
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-12-holdout-eternal-sky --inspect-obs
```
- Inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` in `verify-match.mjs` JSON to eliminate illegal moves, counter winning rival phase mixes, and exploit hidden world regimes.
