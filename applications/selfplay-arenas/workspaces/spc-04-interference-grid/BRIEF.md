# Interference Conflict Grid (spc-04-interference-grid)

- **Engine Family**: Spectrum Auction House (`spectrum-auction-house` · Combinatorial Mechanism Design, Knapsack WDP & Bid Shading)
- **Your Faction**: **Meridian Telecom** (`meridian_tel`) — *Disciplined ascending-clock bidders balancing eligibility rules against rival demand pressure.*
- **Rivals**: Vickrey Syndicate (combinatorial_wdp_pro: Mechanism-design specialists avoiding winner’s curse and letting rivals overpay for contested bands.); Band Architects (balanced: Exact combinatorial subset optimizers locking adjacent synergy blocks while shading cleanly.); Apex Carriers (balanced: Aggressive national bidders probing reserve ceilings to assemble wide contiguous spectrum.)
- **Objective**: Eliminate substitute-conflict pairs from your target bundle via exact knapsack subset optimization.
- **Match Length**: 20 ticks
- **Specialist Worker Roles**: auction_strategist, package_solver, rival_analyst

## World Lore
Heavy substitute interference penalties punish holding incompatible overlapping bands while rewarding surgical non-conflicting subsets.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spc-04-interference-grid --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spc-04-interference-grid --inspect-obs
```
