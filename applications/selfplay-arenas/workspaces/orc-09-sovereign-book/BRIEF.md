# Sovereign Oracle Book (orc-09-sovereign-book)

- **Engine Family**: Oracle Exchange (`oracle-exchange` · Prediction Markets, LMSR Pricing & Order-Flow Inference)
- **Your Faction**: **Kelly Syndicate** (`kelly_syndicate`) — *Disciplined fractional-Kelly quants blending private Bayesian posteriors with market order flow.*
- **Rivals**: Signal Foundry (signal_hunter: Information-hunting scouts buying private factor probes early to front-run correlated markets.); Delta Hedge Desk (risk_arb: Volatility-averse arbitrageurs exploiting price discrepancies while tightly hedging drawdown.); Oracle Guild (balanced: Calibration-focused forecasters combining cross-market Bayesian updates with clean risk limits.)
- **Objective**: Out-trade and out-calibrate three competing desks across six correlated markets.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: quant_analyst, signal_scout, risk_officer

## World Lore
Six high-stakes geopolitical contracts driven by four hidden factors with wide dispersion and four active trading desks.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world orc-09-sovereign-book --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world orc-09-sovereign-book --inspect-obs
```
