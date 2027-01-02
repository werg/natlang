# API Reference — Sovereign Megafoundry (`foundry-scheduler`)

> **Family**: Foundry Scheduler | **World**: `fnd-12-sovereign-foundry` | **Faction**: `silicon_forge` | **Ticks**: 28
> **Scoring**: Generalize critical-path scheduling, family batching, and congestion control to an unseen foundry layout. Key mechanics: dag-precedence-scheduling, critical-path-slack-optimization, heterogeneous-machine-bin-packing, family-changeover-setup-penalties, multi-agent-congestion-spikes, priority-slot-bidding.

## 1. Live Tick-0 Observation Schema (`ctx`)
- **`ctx.resources`**: `{"credits":46,"slaOnTime":0,"readyJobs":3,"runningJobs":0,"pendingJobs":9}`
- **`ctx.nodes[0]` fields** (10): `id, name, speed, capacity, usedSlots, freeSlots, setupPenalty, lastFamily, priorityOwner, congested`
  - Sample: `{"id":"M0","name":"LITHO_A","speed":1.5,"capacity":3,"usedSlots":0,"freeSlots":3,"setupPenalty":1,"lastFamily":"logic","priorityOwner":"","congested":false}`
- **`ctx.units[0]` fields** (4): `id, role, status, done`
  - Sample: `{"id":"silicon_forge_dag","role":"dag_planner","status":"active","done":0}`
- **`ctx.extra` keys** (3): `jobs, sharedContracts, families`
  - Sample: `{"jobs":"[12 items]","sharedContracts":"[6 items]","families":"[4 items]"}`
- **Core fields**: `ctx.tick`, `ctx.maxTicks`, `ctx.score`, `ctx.visibleEnemies`, `ctx.visibleAllies`, `ctx.mailbox`, `ctx.events`, `ctx.state`, `ctx.teamNotes`, `ctx.note(k, v)`.

## 2. Legal `ctx.act(type, params)` Actions (7)
- `bid_slot`: `ctx.act('bid_slot', { target: String(busyFast.id), amount: 4 })`
- `claim_contract`: `ctx.act('claim_contract', { target: String(bestCon.id) })`
- `expedite_critical`: `ctx.act('expedite_critical', { target: String(rj.id) })`
- `rebatch_family`: `ctx.act('rebatch_family', { target: ..., item: ... })`
- `reroute_job`: `ctx.act('reroute_job', { target: ..., to: ... })`
- `schedule_job`: `ctx.act('schedule_job', { target: String(ready[i].id), to: String(sortedBays[0].id) })`
- `message`: `ctx.send(rivalId, 'proposal text', 'diplomacy')`

## 3. Specialist Roles & Conditional Directives (`worker_directives.json`)
- **Roles**: `dag_planner`, `bin_packer`, `congestion_router`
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
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world fnd-12-sovereign-foundry --inspect-obs
```
- Inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` in `verify-match.mjs` JSON to eliminate illegal moves, counter winning rival phase mixes, and exploit hidden world regimes.
