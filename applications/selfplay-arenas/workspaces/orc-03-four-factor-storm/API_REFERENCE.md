# API Reference — Four-Factor Storm (`oracle-exchange`)

> **Family**: Oracle Exchange | **World**: `orc-03-four-factor-storm` | **Faction**: `kelly_syndicate` | **Ticks**: 26
> **Scoring**: Update latent factor beliefs after mid-match resolutions and capture mispriced late contracts. Key mechanics: exact-lmsr-amm, correlated-hidden-latent-factors, private-signal-slices, public-order-flow-inference, mid-match-bayesian-resolutions, sharpe-drawdown-risk-penalty.

## 1. Live Tick-0 Observation Schema (`ctx`)
- **`ctx.resources`**: `{"cash":180,"equity":180,"maxDrawdown":0,"signalCost":11,"signalsHeld":1}`
- **`ctx.nodes[0]` fields** (14): `id, title, intercept, loadings, lmsrB, priceYes, priceNo, volume, resolveTick, resolved, outcome, myYes, myNo, myForecast`
  - Sample: `{"id":"M0","title":"Central Rate Cut","intercept":-0.118,"loadings":{"Z0":1.1269,"Z1":1.0783,"Z2":-0.1555,"Z3":-0.0369},"lmsrB":26,"priceYes":0.5,"priceNo":0.5,"volume":0,"resolveTick":13,"resolved":false,"outcome":-1,"myYes":0,"_moreKey...`
- **`ctx.units[0]` fields** (4): `id, role, status, trades`
  - Sample: `{"id":"kelly_syndicate_quant","role":"quant_analyst","status":"active","trades":0}`
- **`ctx.extra` keys** (5): `factorIds, signalNoiseStd, contractPayout, privateSignals, orderFlow`
  - Sample: `{"factorIds":"[4 items]","signalNoiseStd":0.48,"contractPayout":10,"privateSignals":"[1 items]","orderFlow":[]}`
- **Core fields**: `ctx.tick`, `ctx.maxTicks`, `ctx.score`, `ctx.visibleEnemies`, `ctx.visibleAllies`, `ctx.mailbox`, `ctx.events`, `ctx.state`, `ctx.teamNotes`, `ctx.note(k, v)`.

## 2. Legal `ctx.act(type, params)` Actions (6)
- `buy_no`: `ctx.act('buy_no', { target: ..., amount: ... })`
- `buy_signal`: `ctx.act('buy_signal', { target: uncovered[0] })`
- `buy_yes`: `ctx.act('buy_yes', { target: nodeId })`
- `hedge_portfolio`: `ctx.act('hedge_portfolio', { target: biggest.m.id, amount: Math.max(1, Math.floor(biggest.pos / 3)) })`
- `submit_forecast`: `ctx.act('submit_forecast', { target: ev.m.id, amount: Math.round(ev.pBlend * 1000) / 1000 })`
- `message`: `ctx.send(rivalId, 'proposal text', 'diplomacy')`

## 3. Specialist Roles & Conditional Directives (`worker_directives.json`)
- **Roles**: `quant_analyst`, `signal_scout`, `risk_officer`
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
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world orc-03-four-factor-storm --inspect-obs
```
- Inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` in `verify-match.mjs` JSON to eliminate illegal moves, counter winning rival phase mixes, and exploit hidden world regimes.
