# Adjacent Synergy Corridor (spc-03-synergy-corridor)

- **Engine Family**: Spectrum Auction House (`spectrum-auction-house` · Combinatorial Mechanism Design, Knapsack WDP & Bid Shading)
- **Your Faction**: **Apex Carriers** (`apex_carriers`) — *Aggressive national bidders probing reserve ceilings to assemble wide contiguous spectrum.*
- **Rivals**: Band Architects (combinatorial_wdp_pro: Exact combinatorial subset optimizers locking adjacent synergy blocks while shading cleanly.); Meridian Telecom (balanced: Disciplined ascending-clock bidders balancing eligibility rules against rival demand pressure.)
- **Objective**: Solve exact combinatorial subset value and secure contiguous synergy packages atomically.
- **Match Length**: 18 ticks
- **Specialist Worker Roles**: auction_strategist, package_solver, rival_analyst

## World Lore
Contiguous 3-block packages unlock huge 5G carrier-aggregation multipliers, making atomic package bids decisive over piece-by-piece bidding.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spc-03-synergy-corridor --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spc-03-synergy-corridor --inspect-obs
```
