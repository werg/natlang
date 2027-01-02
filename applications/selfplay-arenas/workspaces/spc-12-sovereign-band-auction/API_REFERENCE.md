# API Reference — Sovereign Band Auction (`spectrum-auction-house`)

> **Family**: Spectrum Auction House | **World**: `spc-12-sovereign-band-auction` | **Faction**: `band_architects` | **Ticks**: 22
> **Scoring**: Generalize combinatorial subset optimization and winner’s-curse shading to an unseen auction structure. Key mechanics: combinatorial-package-bidding, exact-wdp-clearing, adjacent-complement-synergies, substitute-interference-conflicts, eligibility-activity-rules, common-value-winners-curse.

## 1. Live Tick-0 Observation Schema (`ctx`)
- **`ctx.resources`**: `{"budget":185,"eligibility":4,"provisionalBlocks":0,"provisionalSpend":0,"signalNoise":14}`
- **`ctx.nodes[0]` fields** (9): `id, bandMhz, reservePrice, clockPrice, provisionalWinner, recentBidders, totalBidCount, myEstimatedValue, probed`
  - Sample: `{"id":"B0","bandMhz":3400,"reservePrice":14,"clockPrice":14,"provisionalWinner":"","recentBidders":0,"totalBidCount":0,"myEstimatedValue":27,"probed":false}`
- **`ctx.units[0]` fields** (4): `id, role, status, done`
  - Sample: `{"id":"band_architects_str","role":"auction_strategist","status":"active","done":0}`
- **`ctx.extra` keys** (6): `mySynergies, myConflicts, myWonBlocks, minIncrement, probeCost, roundsRemaining`
  - Sample: `{"mySynergies":"[6 items]","myConflicts":"[1 items]","myWonBlocks":[],"minIncrement":3,"probeCost":4,"roundsRemaining":22}`
- **Core fields**: `ctx.tick`, `ctx.maxTicks`, `ctx.score`, `ctx.visibleEnemies`, `ctx.visibleAllies`, `ctx.mailbox`, `ctx.events`, `ctx.state`, `ctx.teamNotes`, `ctx.note(k, v)`.

## 2. Legal `ctx.act(type, params)` Actions (7)
- `bid_block`: `ctx.act('bid_block', { target: cands[i].id, amount: cands[i].req })`
- `bid_package`: `ctx.act('bid_package', { item: chosen.join('+'), amount: bidAmt })`
- `lock_eligibility`: `ctx.act('lock_eligibility', { target: nodeId })`
- `probe_demand`: `ctx.act('probe_demand', { target: String(toProbe[i].id) })`
- `shade_pass`: `ctx.act('shade_pass', { target: String(blocks[0]?.id || 'B0') })`
- `withdraw_bid`: `ctx.act('withdraw_bid', { target: ... })`
- `message`: `ctx.send(rivalId, 'proposal text', 'diplomacy')`

## 3. Specialist Roles & Conditional Directives (`worker_directives.json`)
- **Roles**: `auction_strategist`, `package_solver`, `rival_analyst`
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
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spc-12-sovereign-band-auction --inspect-obs
```
- Inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` in `verify-match.mjs` JSON to eliminate illegal moves, counter winning rival phase mixes, and exploit hidden world regimes.
