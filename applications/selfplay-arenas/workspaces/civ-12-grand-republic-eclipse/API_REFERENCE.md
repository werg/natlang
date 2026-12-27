# API Reference — Eclipse of the Grand Republic (`civic-chronicle`)

> **Family**: Civic Chronicle | **World**: `civ-12-grand-republic-eclipse` | **Faction**: `merchant_senate` | **Ticks**: 26
> **Scoring**: Steer the Grand Republic through multi-crisis peril and triumph in Assembly seats, coalitions, works, and agenda. Key mechanics: ward-governance, fog-of-war-rumors, council-seat-assembly, coalition-voting, civic-collapse-threshold, guild-strikes.

## 1. Live Tick-0 Observation Schema (`ctx`)
- **`ctx.resources`**: `{"treasury":64,"grain":34,"influence":28,"wardenReserve":2,"legitimacy":55,"actionPoints":3}`
- **`ctx.nodes[0]` fields** (22): `id, name, district, seats, waterfront, perimeter, intel, rumorErrorBound, controller, ownLoyalty, topRivalId, topRivalLoyalty, unrest, grain, plagueRisk, taxYield, guildSentiment, onStrike, ownWardens, wardensTotal, hasSteward, neighbors`
  - Sample: `{"id":"old_quarter","name":"Old Quarter","district":"core","seats":2,"waterfront":true,"perimeter":false,"intel":"rumor","rumorErrorBound":14,"controller":"unknown","ownLoyalty":22,"topRivalId":null,"topRivalLoyalty":null,"_moreKeys":10}`
- **`ctx.units[0]` fields** (4): `id, role, wardId, count`
  - Sample: `{"id":"warden:harbor_docks","role":"warden","wardId":"harbor_docks","count":1}`
- **`ctx.extra` keys** (26): `cityStability, stabilityDelta, collapseThreshold, lowStabilityStreak, collapsed, councilSeats, totalSeats, mySeats, coalitionSeats, nextVoteTick, activeCrises, activeEdicts, availableEdicts, publicWorks, incomingOffers, coalitionPartners, hiddenAgenda, worldEvent, reputation, trustBand, secretAgenda, synergiesTriggered, recentSynergies, parliament, contagionMatrix, api`
  - Sample: `{"cityStability":65,"stabilityDelta":0,"collapseThreshold":22,"lowStabilityStreak":0,"collapsed":false,"councilSeats":{"merchant_senate":4,"artisan_guilds":3,"iron_watch":3,"reform_assembly":4,"high_cloister":3},"totalSeats":27,"mySeats"...`
- **Core fields**: `ctx.tick`, `ctx.maxTicks`, `ctx.score`, `ctx.visibleEnemies`, `ctx.visibleAllies`, `ctx.mailbox`, `ctx.events`, `ctx.state`, `ctx.teamNotes`, `ctx.note(k, v)`.

## 2. Legal `ctx.act(type, params)` Actions (10)
- `audit_rival`: `ctx.act('audit_rival', { target: leaderEnemy.id })`
- `build_works`: `ctx.act('build_works', { target: topWork.id, amount: amt })`
- `call_strike`: `ctx.act('call_strike', { target: bestStrikeWard.id })`
- `campaign`: `ctx.act('campaign', { target: bestSwing.id, amount: amt })`
- `deploy_wardens`: `ctx.act('deploy_wardens', { target: bestWardenWard.id })`
- `form_coalition`: `ctx.act('form_coalition', { target: bestOffer.from, item: bestOffer.pactType || 'voting_bloc' })`
- `fund_relief`: `ctx.act('fund_relief', { target: bestReliefWard.id, item: bestReliefItem })`
- `pass_edict`: `ctx.act('pass_edict', { item: rescueEdict.id })`
- `quell_unrest`: `ctx.act('quell_unrest', { target: worstUnrest.id })`
- `message`: `ctx.send(rivalId, 'proposal text', 'diplomacy')`

## 3. Specialist Roles & Conditional Directives (`worker_directives.json`)
- **Roles**: `whip`, `steward`, `orator`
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
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world civ-12-grand-republic-eclipse --inspect-obs
```
- Inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` in `verify-match.mjs` JSON to eliminate illegal moves, counter winning rival phase mixes, and exploit hidden world regimes.
