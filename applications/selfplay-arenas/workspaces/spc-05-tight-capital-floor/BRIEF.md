# Tight Capital Floor (spc-05-tight-capital-floor)

- **Engine Family**: Spectrum Auction House (`spectrum-auction-house` · Combinatorial Mechanism Design, Knapsack WDP & Bid Shading)
- **Your Faction**: **Band Architects** (`band_architects`) — *Exact combinatorial subset optimizers locking adjacent synergy blocks while shading cleanly.*
- **Rivals**: Vickrey Syndicate (combinatorial_wdp_pro: Mechanism-design specialists avoiding winner’s curse and letting rivals overpay for contested bands.); Meridian Telecom (balanced: Disciplined ascending-clock bidders balancing eligibility rules against rival demand pressure.)
- **Objective**: Allocate limited capital to the highest surplus-per-dollar combinatorial bundle.
- **Match Length**: 18 ticks
- **Specialist Worker Roles**: auction_strategist, package_solver, rival_analyst

## World Lore
Constrained capital budgets mean every overbid dollar on band B0 starves your decisive late-round package bid.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spc-05-tight-capital-floor --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spc-05-tight-capital-floor --inspect-obs
```
