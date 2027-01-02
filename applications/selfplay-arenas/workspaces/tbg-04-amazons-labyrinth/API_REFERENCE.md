# API Reference — Amazons Labyrinth (`tactical-board-gauntlet`)

> **Family**: Tactical Board Gauntlet | **World**: `tbg-04-amazons-labyrinth` | **Faction**: `ivory_arbiter` | **Ticks**: 22
> **Scoring**: Maximize Voronoi reachable territory and seal opponent pieces through coordinated movement and blocking arrows. Key mechanics: adversarial-combinatorial-search, hex-connection-bridges, breakthrough-column-race, territory-flip-with-hazards, blocking-amazons-voronoi, tempo-initiative-control.

## 1. Live Tick-0 Observation Schema (`ctx`)
- **`ctx.resources`**: `{"tempo":8,"roundsWon":0,"capturesOrFlips":0,"predictionsHit":0,"boardSize":6}`
- **`ctx.nodes[0]` fields** (7): `id, x, y, owner, code, bonus, lockedBy`
  - Sample: `{"id":"C_0_0","x":0,"y":0,"owner":"empty","code":0,"bonus":2,"lockedBy":""}`
- **`ctx.units[0]` fields** (5): `id, role, x, y, status`
  - Sample: `{"id":"Q0_a","role":"tactician","x":1,"y":0,"status":"active"}`
- **`ctx.extra` keys** (11): `ruleset, round, seat, boardSize, ownCode, oppCode, grid, pieces, bonusMap, pendingPredictions, positionEval`
  - Sample: `{"ruleset":"blocking_amazons","round":1,"seat":0,"boardSize":6,"ownCode":1,"oppCode":2,"grid":"[6 items]","pieces":"[4 items]","bonusMap":{"3,3":2,"2,3":2,"3,2":2,"0,0":2,"5,5":2,"0,5":2,"_moreKeys":1},"pendingPredictions":[],"positionEv...`
- **Core fields**: `ctx.tick`, `ctx.maxTicks`, `ctx.score`, `ctx.visibleEnemies`, `ctx.visibleAllies`, `ctx.mailbox`, `ctx.events`, `ctx.state`, `ctx.teamNotes`, `ctx.note(k, v)`.

## 2. Legal `ctx.act(type, params)` Actions (7)
- `advance_piece`: `ctx.act('advance_piece', { actorId: best.id, x: best.x, y: best.y })`
- `claim_tempo`: `ctx.act('claim_tempo', { x: topCand[1].x, y: topCand[1].y })`
- `evaluate_line`: `ctx.act('evaluate_line', { x: topCand[1].x, y: topCand[1].y, item: 'contest_cell' })`
- `place_stone`: `ctx.act('place_stone', { x: best[0], y: best[1] })`
- `resign_round`: `ctx.act('resign_round', { target: nodeId })`
- `shoot_blocker`: `ctx.act('shoot_blocker', { actorId: String(q.id), x: Number(q.x), y: Number(q.y) })`
- `message`: `ctx.send(rivalId, 'proposal text', 'diplomacy')`

## 3. Specialist Roles & Conditional Directives (`worker_directives.json`)
- **Roles**: `tactician`, `strategist`, `endgame_arbiter`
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
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world tbg-04-amazons-labyrinth --inspect-obs
```
- Inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` in `verify-match.mjs` JSON to eliminate illegal moves, counter winning rival phase mixes, and exploit hidden world regimes.
