# API Reference — Holdout Finale: The Obsidian Nexus (`dungeon-lords`)

> **Family**: Dungeon Lords: Asymmetric Architects vs Guild Swarms | **World**: `dng-12-obsidian-nexus` | **Faction**: `overlord_nexus` | **Ticks**: 34
> **Scoring**: Guilds: master every dungeon discipline—scouting, disarming, shrine purification, relic extraction, sabotage, and cooperative boss slaying. Overlord: defend the Nexus against all three guilds. Key mechanics: asymmetric-overlord-vs-guilds, multi-tier-dungeon-graph, bidirectional-fog-of-war, rogue-sensor-jamming-and-scouting, multi-phase-cooperative-boss, decoy-treasure-and-vault-relic-extraction.

## 1. Live Tick-0 Observation Schema (`ctx`)
- **`ctx.resources`**: `{"mana":74,"maxMana":115,"manaRegen":26,"activeTraps":6,"activeMonsters":5,"lockedGates":4,"activeShrines":3,"onlineSensors":18,"bossHp":215,"bossMaxHp":215}`
- **`ctx.nodes[0]` fields** (17): `id, name, tier, kind, distFromEntrance, neighbors, lockedNeighbors, sensorOnline, blinded, trap, chest, relicPresent, shrine, cursedTicks, monsterCount, hasBoss, visibleHeroCount`
  - Sample: `{"id":"r0","name":"Dungeon Entrance","tier":0,"kind":"entrance","distFromEntrance":0,"neighbors":"[3 items]","lockedNeighbors":[],"sensorOnline":true,"blinded":false,"trap":null,"chest":null,"relicPresent":false,"_moreKeys":5}`
- **`ctx.units[0]` fields** (11): `id, kind, name, roomId, hp, maxHp, shield, atk, phase, element, empoweredTicks`
  - Sample: `{"id":"boss","kind":"boss","name":"Obsidian Dreadlord Morvath","roomId":"r13","hp":215,"maxHp":215,"shield":0,"atk":20,"phase":1,"element":"shadow","empoweredTicks":0}`
- **`ctx.extra` keys** (16): `role, bossRoomId, bossPhase, bossAlive, vaultRoomIds, decoyRoomIds, guildIds, packCosts, actionCosts, modifiers, morale, moraleTier, moraleEffectiveness, secretAgenda, worldEvent, tacticalSim`
  - Sample: `{"role":"overlord","bossRoomId":"r13","bossPhase":1,"bossAlive":true,"vaultRoomIds":"[2 items]","decoyRoomIds":"[3 items]","guildIds":"[3 items]","packCosts":{"goblins":14,"skeletons":18,"mimic":20,"wraiths":24,"golems":30},"actionCosts"...`
- **Core fields**: `ctx.tick`, `ctx.maxTicks`, `ctx.score`, `ctx.visibleEnemies`, `ctx.visibleAllies`, `ctx.mailbox`, `ctx.events`, `ctx.state`, `ctx.teamNotes`, `ctx.note(k, v)`.

## 2. Legal `ctx.act(type, params)` Actions (13)
- `advance`: `ctx.act('advance', { actorId: h.id, to: dest })`
- `arm_trap`: `ctx.act('arm_trap', { to: trapTarget.id, item: elem })`
- `cast_curse`: `ctx.act('cast_curse', { to: curseTarget.id })`
- `cast_heal`: `ctx.act('cast_heal', { actorId: cleric.id, target: downedHere.id })`
- `disarm_trap`: `ctx.act('disarm_trap', { actorId: rogue.id, target: trappedNb })`
- `empower_boss`: `ctx.act('empower_boss', {})`
- `fight`: `ctx.act('fight', { actorId: h.id, target: targetId })`
- `lock_gate`: `ctx.act('lock_gate', { from: exitNb, to: rRoom.id })`
- `loot`: `ctx.act('loot', { actorId: h.id })`
- `retreat`: `ctx.act('retreat', { actorId: carrier.id })`
- `sabotage_rival`: `ctx.act('sabotage_rival', { actorId: rogue.id, target: rTarget.id })`
- `spawn_pack`: `ctx.act('spawn_pack', { to: rRoom.id, item: 'wraiths' })`
- `message`: `ctx.send(rivalId, 'proposal text', 'diplomacy')`

## 3. Specialist Roles & Conditional Directives (`worker_directives.json`)
- **Roles**: `overlord`, `guild`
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
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-12-obsidian-nexus --inspect-obs
```
- Inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` in `verify-match.mjs` JSON to eliminate illegal moves, counter winning rival phase mixes, and exploit hidden world regimes.
