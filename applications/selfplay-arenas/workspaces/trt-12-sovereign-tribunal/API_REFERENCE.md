# API Reference — Sovereign Tribunal (`treaty-tribunal`)

> **Family**: Treaty Tribunal | **World**: `trt-12-sovereign-tribunal` | **Faction**: `concord_envoy` | **Ticks**: 28
> **Scoring**: Lead the grand council via high-surplus coalition logrolling and airtight tribunal deterrence. Key mechanics: asymmetric-multi-issue-valuations, pareto-logrolling-surplus, binding-escrow-deposits, secret-defection-windfalls, compliance-anomaly-auditing, tribunal-escrow-seizure.

## 1. Live Tick-0 Observation Schema (`ctx`)
- **`ctx.resources`**: `{"treasury":54,"lockedEscrow":0,"trustScore":70,"activeTreatyCount":0}`
- **`ctx.nodes[0]` fields** (5): `id, name, myValuation, myInvestment, activeDealsOnIssue`
  - Sample: `{"id":"trade_tariffs","name":"Trade Tariffs","myValuation":10,"myInvestment":0,"activeDealsOnIssue":0}`
- **`ctx.units[0]` fields** (4): `id, role, status, activeTreaties`
  - Sample: `{"id":"concord_envoy_neg","role":"negotiator","status":"active","activeTreaties":0}`
- **`ctx.extra` keys** (5): `secretPriorities, defaultEscrow, defectionWindfall, tribunalPenalty, treaties`
  - Sample: `{"secretPriorities":{"arbitration_seat":13,"trade_tariffs":10,"border_security":4,"research_pool":3,"energy_quota":9},"defaultEscrow":17,"defectionWindfall":32,"tribunalPenalty":36,"treaties":[]}`
- **Core fields**: `ctx.tick`, `ctx.maxTicks`, `ctx.score`, `ctx.visibleEnemies`, `ctx.visibleAllies`, `ctx.mailbox`, `ctx.events`, `ctx.state`, `ctx.teamNotes`, `ctx.note(k, v)`.

## 2. Legal `ctx.act(type, params)` Actions (8)
- `accept_treaty`: `ctx.act('accept_treaty', { target: tr.id })`
- `audit_compliance`: `ctx.act('audit_compliance', { target: jitteryDeals[0].id })`
- `defect_clause`: `ctx.act('defect_clause', { target: targetDeal.id })`
- `invest_charter`: `ctx.act('invest_charter', { target: topWants[0] })`
- `invoke_tribunal`: `ctx.act('invoke_tribunal', { target: provenBreaches[i].id })`
- `propose_treaty`: `ctx.act('propose_treaty', { to: partner.id, from: giveIss, target: wantIss, amount: defEscrow, meta: { duration: 5 }, })`
- `reject_treaty`: `ctx.act('reject_treaty', { target: tr.id })`
- `message`: `ctx.send(rivalId, 'proposal text', 'diplomacy')`

## 3. Specialist Roles & Conditional Directives (`worker_directives.json`)
- **Roles**: `negotiator`, `arbiter`, `intelligence_aid`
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
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world trt-12-sovereign-tribunal --inspect-obs
```
- Inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` in `verify-match.mjs` JSON to eliminate illegal moves, counter winning rival phase mixes, and exploit hidden world regimes.
