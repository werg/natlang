# Amber Clearing (orc-11-amber-clearing)

- **Engine Family**: Oracle Exchange (`oracle-exchange` · Prediction Markets, LMSR Pricing & Order-Flow Inference)
- **Your Faction**: **Kelly Syndicate** (`kelly_syndicate`) — *Disciplined fractional-Kelly quants blending private Bayesian posteriors with market order flow.*
- **Rivals**: Signal Foundry (signal_hunter: Information-hunting scouts buying private factor probes early to front-run correlated markets.); Delta Hedge Desk (risk_arb: Volatility-averse arbitrageurs exploiting price discrepancies while tightly hedging drawdown.)
- **Objective**: Achieve top risk-adjusted wealth and calibration across four correlated events.
- **Match Length**: 20 ticks
- **Specialist Worker Roles**: quant_analyst, signal_scout, risk_officer

## World Lore
Clean four-market, three-factor exchange designed for exact verification of LMSR pricing, private signals, and Brier calibration.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world orc-11-amber-clearing --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world orc-11-amber-clearing --inspect-obs
```
