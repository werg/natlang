# Mechanism Design & Negotiation Playbook (`spectrum-auction-house`, `oracle-exchange`, `treaty-tribunal`)

Use this playbook whenever victory requires exact economic/game-theoretic reasoning: combinatorial package auctions, winner's-curse shading, LMSR prediction markets, proper Brier calibration, or Pareto multi-issue logrolling under binding escrow enforcement.

## 1. Combinatorial Package Auctions & Winner's Curse (`spectrum-auction-house`)
- Never bid raw unshaded noisy signals: when multiple bidders hold noisy estimates of a common value, the highest estimator systematically overestimates true value (**winner's curse**).
- Probe high-noise bands (`probe_demand`) early to collapse common-value variance, and shade unprobed valuations by `~0.5 * signalNoise`.
- Solve exact `2^N` subset surplus (`sum(shadedVal) + sum(complementSynergies) - sum(substituteConflicts) - requiredCost`) subject to `budget` and `eligibility`, submitting atomic `bid_package` bids for high-synergy contiguous bundles rather than chasing fragmented single blocks.

## 2. LMSR Markets, Order Flow & Proper Calibration (`oracle-exchange`)
- Treat rival LMSR price moves as public information: blend your private Bayesian posterior (`ctx.lib.bayesianUpdate`) with market prices instead of fighting informed order flow recklessly.
- Size trades with fractional Kelly discipline relative to `lmsrB` depth to avoid steep market-impact slippage, hedge concentrated factor risk (`hedge_portfolio`), and submit calibrated forecasts (`submit_forecast`) aligned with your fused posterior to maximize proper Brier scoring.

## 3. Pareto Logrolling & Escrow Enforcement (`treaty-tribunal`)
- Asymmetric multi-issue valuations mean giving away your low-value issue in exchange for your high-value issue creates huge positive-sum surplus for both partners.
- Propose and accept only strictly positive-surplus binding treaties with sufficient escrow collateral, audit partner compliance when anomalies appear (`audit_compliance`), and immediately file `invoke_tribunal` on proven defectors to seize their escrow deposit.

## 4. Pure Proper-Scoring Focus
- These engines disable generic regime warping (`supportsGenericRegimes: false`): optimize exact economic surplus, calibration, and coalition welfare cleanly.
