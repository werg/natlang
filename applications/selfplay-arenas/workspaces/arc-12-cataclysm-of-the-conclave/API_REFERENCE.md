# API Reference — Cataclysm of the Grand Conclave (`arcane-conclave`)

> **Family**: Arcane Conclave | **World**: `arc-12-cataclysm-of-the-conclave` | **Faction**: `aurelia_spire` | **Ticks**: 24
> **Scoring**: Prevail in the Grand Convergence by uniting leyline engineering, deep 3-tier spell mastery, fog-of-war scrying, ritual timing, and Conclave statecraft. Key mechanics: Dynamic Directed Leyline Conduit Flow & Graph Cascading, Mana Burn Overload & Warded Sanctum Engineering, 3-Tier Five-School Spell Research Tree & Spell Theft, Strict Fog-of-War (Warded Sanctums, Hidden Research & Secret Rituals), Multi-Stage Orthodox & Forbidden Rituals with Global Paradox Cataclysm, Rift Storms, Wandering Astral Horrors & Counter-Magic Dispel.

## 1. Live Tick-0 Observation Schema (`ctx`)
- **`ctx.resources`**: `{"mana":42,"lore":24,"relics":1,"paradox":0,"conclaveStanding":52,"prestige":0}`
- **`ctx.nodes[0]` fields** (16): `id, name, type, ownerId, neighbors, activeChannel, leylineFlow, wardStrength, wardedConcealed, scried, relicCharge, riftCorruption, myUnitCount, enemyUnits, horrors, visibleRitual`
  - Sample: `{"id":"nx_00","name":"Grand Conclave Seat","type":"grand_conclave_seat","ownerId":null,"neighbors":"[8 items]","activeChannel":"nx_05","leylineFlow":87.19,"wardStrength":28,"wardedConcealed":false,"scried":false,"relicCharge":30,"riftCor...`
- **`ctx.units[0]` fields** (7): `id, kind, name, nodeId, power, hp, maxHp`
  - Sample: `{"id":"u_1","kind":"archmage","name":"Spire of Aurelia Archmage","nodeId":"nx_01","power":28,"hp":60,"maxHp":60}`
- **`ctx.extra` keys** (22): `affinity, homeNodeId, completedSpells, researchProgress, availableResearch, activeRitual, convergenceLevel, blinded, isCensured, globalParadox, paradoxThreshold, realmStability, riftStormCount, nextConclaveTick, horrors, activeConcordats, pendingConcordatProposals, constructCap, constructCount, spellSchools, ritualIds, leyMatrix`
  - Sample: `{"affinity":"chronomancy","homeNodeId":"nx_01","completedSpells":[],"researchProgress":{},"availableResearch":{"warding":"{spellId,tier,cost,progress,...}","conjuration":"{spellId,tier,cost,progress,...}","divination":"{spellId,tier,cost...`
- **Core fields**: `ctx.tick`, `ctx.maxTicks`, `ctx.score`, `ctx.visibleEnemies`, `ctx.visibleAllies`, `ctx.mailbox`, `ctx.events`, `ctx.state`, `ctx.teamNotes`, `ctx.note(k, v)`.

## 2. Legal `ctx.act(type, params)` Actions (10)
- `cast_ward`: `ctx.act('cast_ward', { target: exposed.id })`
- `censure_vote`: `ctx.act('censure_vote', { target: voteTarget })`
- `channel_leyline`: `ctx.act('channel_leyline', { from: neutralAdj.id, target: backNb })`
- `dispel`: `ctx.act('dispel', { target: horrors[0].nodeId })`
- `invoke_ritual`: `ctx.act('invoke_ritual', { item: ritId, target: ritNode })`
- `raid_reliquary`: `ctx.act('raid_reliquary', { target: raidTarget.id })`
- `research_spell`: `ctx.act('research_spell', { item: avail[sch].spellId })`
- `scry`: `ctx.act('scry', { target: unscried.factionId })`
- `summon_construct`: `ctx.act('summon_construct', { target: hub.id, item: 'sentinel' })`
- `message`: `ctx.send(rivalId, 'proposal text', 'diplomacy')`

## 3. Specialist Roles & Conditional Directives (`worker_directives.json`)
- **Roles**: `archmage`, `wardwright`, `ritualist`, `inquisitor`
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
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world arc-12-cataclysm-of-the-conclave --inspect-obs
```
- Inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` in `verify-match.mjs` JSON to eliminate illegal moves, counter winning rival phase mixes, and exploit hidden world regimes.
