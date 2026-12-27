# Brentwood Pit (orc-01-brentwood-pit)

- **Engine Family**: Oracle Exchange (`oracle-exchange` · Prediction Markets, LMSR Pricing & Order-Flow Inference)
- **Your Faction**: **Kelly Syndicate** (`kelly_syndicate`) — *Disciplined fractional-Kelly quants blending private Bayesian posteriors with market order flow.*
- **Rivals**: Signal Foundry (signal_hunter: Information-hunting scouts buying private factor probes early to front-run correlated markets.); Delta Hedge Desk (risk_arb: Volatility-averse arbitrageurs exploiting price discrepancies while tightly hedging drawdown.)
- **Objective**: Aggregate private signals and rival order flow into risk-adjusted wealth and sharp Brier calibration.
- **Match Length**: 22 ticks
- **Specialist Worker Roles**: quant_analyst, signal_scout, risk_officer

## World Lore
Four correlated macro contracts trade on a liquid LMSR book driven by three hidden global factors. Each desk starts with only one noisy slice of the world.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world orc-01-brentwood-pit --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world orc-01-brentwood-pit --inspect-obs
```
