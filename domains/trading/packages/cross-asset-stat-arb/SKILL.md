# Cross-Asset Stat-Arb & Pairs Playbook

- **Never mean-revert a fundamental break:** Before entering a statistical pairs reversion on a high spread z-score (`|z| >= 2.0`), verify via the compressed news firehose and Lattice KB that neither leg just suffered a structural earnings, M&A, or regulatory shock.
- **Check half-life and borrow cost:** Require a finite, sensible mean-reversion half-life matching the chosen trade horizon and confirm short-borrow + spread costs leave comfortable net edge.
- **Dollar- or beta-neutralize legs:** Size long and short legs using the OLS hedge ratio so macro market beta cancels out.
