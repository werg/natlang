# Portfolio Risk & Execution Playbook

- **Use `riskMath.ts` for all exact sizing, impact, and Greeks math.** Never eyeball position shares, Almgren-Chriss impact, or Black-Scholes delta in prose when crisp helpers are mounted.
- **Size by risk, not raw notional:** Compute fractional Kelly or inverse-volatility weights capped by single-name, sector, and leverage ceilings.
- **Slice large footprints:** When target order quantity exceeds 2% of expected bar volume, route via `twap` or `vwap` across multiple slices instead of crossing the spread in one market sweep.
