# Options & Volatility Surface Playbook

- **Never sell naked tail gamma:** Prefer defined-risk vertical spreads and iron condors so max loss is strictly bounded by wing width.
- **Compare IV to realized vol:** When IV significantly exceeds Parkinson/realized vol into a known catalyst (`earnings_shock`) or range-bound tape (`sideways_mean_revert`), harvest vol premium via defined-risk credit structures or iron condors. When IV is cheap relative to macro event risk (`macro_rate_shock`), buy convex debit spreads or protective put spreads.
- **Respect portfolio Greek ceilings:** Check aggregate dollar delta, gamma, and vega from the crisp portfolio anchor before adding options legs.
