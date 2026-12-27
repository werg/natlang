# API Reference — Venice Masquerade (`syndicate-espionage`)

> **Family**: Syndicate Espionage | **World**: `spy-12-venice-masquerade` | **Faction**: `shadow_directorate` | **Ticks**: 32
> **Scoring**: Master fog-of-war intelligence warfare in an unseen 15-district conclave—combining verified dossier extraction, dead-drop hijacks, informant networks, and counter-disinformation. Key mechanics: urban-district-network, dynamic-security-heat, patrol-sweeps-and-crackdowns, dead-drop-caches, cipher-dossiers, double-agent-exposure.

## 1. Live Tick-0 Observation Schema (`ctx`)
- **`ctx.resources`**: `{"funds":36,"intel":16,"agencyHeat":10,"crackdownThreshold":72}`
- **`ctx.nodes[0]` fields** (16): `id, name, type, neighbors, security, heat, patrolActive, monitored, surveilledTicks, hasInformant, informantId, informantControlled, informantValue, visibleDossiers, visibleDeadDropCount, rumoredActivity`
  - Sample: `{"id":"d0","name":"San Marco Embassy","type":"embassy","neighbors":"[4 items]","security":5,"heat":14,"patrolActive":true,"monitored":false,"surveilledTicks":0,"hasInformant":true,"informantId":"inf_d0","informantControlled":false,"_more...`
- **`ctx.units[0]` fields** (12): `id, codename, role, districtId, districtType, cover, exposure, status, cooldownTicks, carryingCount, carrying, inSafeHouse`
  - Sample: `{"id":"shadow_directorate_ag1","codename":"ROOK","role":"infiltrator","districtId":"d6","districtType":"safe_house","cover":92,"exposure":8,"status":"active","cooldownTicks":0,"carryingCount":0,"carrying":[],"inSafeHouse":true}`
- **`ctx.extra` keys** (15): `myFactionName, deadDrops, rivals, crackdownThreshold, dossiersExtracted, crackdowns, informantsControlled, doubleAgentsTurned, morale, moraleTier, moraleEffectiveness, secretAgenda, worldEvent, synergyCombos, intelGraph`
  - Sample: `{"myFactionName":"Shadow Directorate","deadDrops":[],"rivals":"[3 items]","crackdownThreshold":72,"dossiersExtracted":0,"crackdowns":0,"informantsControlled":0,"doubleAgentsTurned":0,"morale":74,"moraleTier":"steady","moraleEffectiveness...`
- **Core fields**: `ctx.tick`, `ctx.maxTicks`, `ctx.score`, `ctx.visibleEnemies`, `ctx.visibleAllies`, `ctx.mailbox`, `ctx.events`, `ctx.state`, `ctx.teamNotes`, `ctx.note(k, v)`.

## 2. Legal `ctx.act(type, params)` Actions (10)
- `burn_cover`: `ctx.act('burn_cover', { actorId: ag.id, target: enemyNear.id })`
- `forge_intel`: `ctx.act('forge_intel', { actorId: ag.id, target: hotRival.id })`
- `infiltrate`: `ctx.act('infiltrate', { actorId: ag.id, target: hop })`
- `lay_low`: `ctx.act('lay_low', { actorId: ag.id })`
- `plant_deaddrop`: `ctx.act('plant_deaddrop', { actorId: ag.id })`
- `retrieve_deaddrop`: `ctx.act('retrieve_deaddrop', { actorId: ag.id, target: rivalDropHere.id })`
- `steal_dossier`: `ctx.act('steal_dossier', { actorId: ag.id, target: cleanDossiers[0].id })`
- `surveil`: `ctx.act('surveil', { actorId: ag.id, target: ag.districtId })`
- `turn_informant`: `ctx.act('turn_informant', { actorId: ag.id, target: enemyHere.id })`
- `message`: `ctx.send(rivalId, 'proposal text', 'diplomacy')`

## 3. Specialist Roles & Conditional Directives (`worker_directives.json`)
- **Roles**: `handler`, `field_agent`, `counterintel`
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
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spy-12-venice-masquerade --inspect-obs
```
- Inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` in `verify-match.mjs` JSON to eliminate illegal moves, counter winning rival phase mixes, and exploit hidden world regimes.
