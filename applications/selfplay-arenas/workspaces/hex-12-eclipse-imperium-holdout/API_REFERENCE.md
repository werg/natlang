# API Reference — The Eclipse Imperium (`grand-strategy-hex`)

> **Family**: Grand Strategy Hex | **World**: `hex-12-eclipse-imperium-holdout` | **Faction**: `solar` | **Ticks**: 36
> **Scoring**: Achieve continental hegemony over 36 ticks via twin relic control, maritime supply, intelligence, and timely betrayal. Key mechanics: hex-region territory graph with 7 terrain types (plains, mountains, river-crossing, fortress, port, capital, ruin), BFS supply-line connectivity from capitals, forward depots, and maritime port links with cut-off attrition, simultaneous multi-front combat with terrain, fortification, supply, morale, and betrayal-surprise modifiers, three-resource war economy (gold, food, iron) with seasonal storms and army food upkeep, strict fog-of-war with adjacent sight, allied intel sharing, and active spymaster scouting, diplomatic mailbox, renewable pacts, living trust/grudge memory, and high-stakes pact betrayal.

## 1. Live Tick-0 Observation Schema (`ctx`)
- **`ctx.resources`**: `{"gold":48,"food":52,"iron":36}`
- **`ctx.nodes[0]` fields** (16): `id, name, q, r, terrain, owner, fortLevel, garrison, relic, supplyDepot, stormed, inSupply, yields, neighbors, visibility, defBonus`
  - Sample: `{"id":"n05","name":"Solar Imperium","q":-2,"r":-2,"terrain":"capital","owner":"solar","fortLevel":1,"garrison":0,"relic":false,"supplyDepot":true,"stormed":false,"inSupply":true,"_moreKeys":4}`
- **`ctx.units[0]` fields** (7): `id, nodeId, strength, morale, supplied, entrenched, resuppliedUntil`
  - Sample: `{"id":"u_solar_1","nodeId":"n05","strength":52,"morale":88,"supplied":true,"entrenched":true,"resuppliedUntil":-1}`
- **`ctx.extra` keys** (20): `warRoom, season, stormActive, stormTerrain, nextStormIn, capitalId, supplyRatio, reputation, victoryType, treaties, allies, trust, secretObjective, activeCrisis, doctrines, doctrineCosts, factions, scoutedNodes, knownUnseenNeighbors, ownNodeCount`
  - Sample: `{"warRoom":{"supplyCutRisk":"{n05,n06}","borderEdges":"[3 items]","lanchesterRatio":"{n05->n23,n06->n15,n06->n16}","frontlinePressure":"{n05,n06}","cutVertices":"[1 items]","mostThreatenedNodeId":"n05","_moreKeys":1},"season":"Spring","s...`
- **Core fields**: `ctx.tick`, `ctx.maxTicks`, `ctx.score`, `ctx.visibleEnemies`, `ctx.visibleAllies`, `ctx.mailbox`, `ctx.events`, `ctx.state`, `ctx.teamNotes`, `ctx.note(k, v)`.

## 2. Legal `ctx.act(type, params)` Actions (10)
- `attack`: `ctx.act('attack', { actorId: u.id, to: plan.node.id })`
- `break_pact`: `ctx.act('break_pact', { target: ..., to: ... })`
- `fortify`: `ctx.act('fortify', { target: fortCandidates[0].id })`
- `move`: `ctx.act('move', { actorId: u.id, to: friendlyNbs[0].id })`
- `propose_pact`: `ctx.act('propose_pact', { target: offer.proposer })`
- `recruit`: `ctx.act('recruit', { target: recNode.id, amount: mercAmt, meta: { mercenary: true } })`
- `research_doctrine`: `ctx.act('research_doctrine', { item: pickDoc })`
- `scout`: `ctx.act('scout', { target: unseen[ctx.tick % unseen.length] })`
- `supply`: `ctx.act('supply', { target: needy.nodeId, meta: { mode: 'convoy' } })`
- `message`: `ctx.send(rivalId, 'proposal text', 'diplomacy')`

## 3. Specialist Roles & Conditional Directives (`worker_directives.json`)
- **Roles**: `marshal`, `quartermaster`, `envoy`, `spymaster`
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
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-12-eclipse-imperium-holdout --inspect-obs
```
- Inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` in `verify-match.mjs` JSON to eliminate illegal moves, counter winning rival phase mixes, and exploit hidden world regimes.
