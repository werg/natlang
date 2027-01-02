# mmWave Frontier (spc-08-mmwave-frontier)

- **Engine Family**: Spectrum Auction House (`spectrum-auction-house` · Combinatorial Mechanism Design, Knapsack WDP & Bid Shading)
- **Your Faction**: **Apex Carriers** (`apex_carriers`) — *Aggressive national bidders probing reserve ceilings to assemble wide contiguous spectrum.*
- **Rivals**: Vickrey Syndicate (combinatorial_wdp_pro: Mechanism-design specialists avoiding winner’s curse and letting rivals overpay for contested bands.); Band Architects (balanced: Exact combinatorial subset optimizers locking adjacent synergy blocks while shading cleanly.)
- **Objective**: Use demand probing to uncover true common values and avoid negative-surplus traps.
- **Match Length**: 20 ticks
- **Specialist Worker Roles**: auction_strategist, package_solver, rival_analyst

## World Lore
Volatile mmWave bands carry extreme common-value variance; demand probes uncover which blocks are traps vs bargains.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spc-08-mmwave-frontier --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spc-08-mmwave-frontier --inspect-obs
```
