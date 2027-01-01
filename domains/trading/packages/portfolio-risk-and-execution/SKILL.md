# Portfolio Risk, Correlation & Execution Playbook

Compose `sizeAndRouteExecution.nl` and `evaluateCorrelationAndDrawdownBudget.nl` with deterministic math in `riskMath.ts`.

## First-Principles Risk & Execution Management
1. **Volatility-Targeted & Fractional-Kelly Sizing:** Size every position inversely to realized volatility and strictly below full Kelly (typically `0.20–0.35x` Kelly), clamped inside hard single-name, sector, gross, and net leverage limits.
2. **Factor Concentration & Drawdown Budgets (`evaluateCorrelationAndDrawdownBudget.nl`):**
   - Five correlated tech or crypto longs are ONE macro bet, not five independent bets! Measure net sector/market beta and cluster exposure before adding another same-factor position.
   - Tighten gross risk automatically during drawdown regimes or volatility spikes (`kill switch` / de-risking protocol) so the portfolio preserves compounding capital.
3. **Execution Discipline (`sizeAndRouteExecution.nl`):** Match order style (`limit`, `post_only`, `twap`, `vwap`, `bracket`) to urgency vs spread/impact cost, attach stop-loss/take-profit guardrails on directional positions, and verify every pre-trade limit numerically with `riskMath`.
