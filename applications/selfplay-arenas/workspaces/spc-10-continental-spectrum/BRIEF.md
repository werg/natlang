# Continental Spectrum Summit (spc-10-continental-spectrum)

- **Engine Family**: Spectrum Auction House (`spectrum-auction-house` · Combinatorial Mechanism Design, Knapsack WDP & Bid Shading)
- **Your Faction**: **Band Architects** (`band_architects`) — *Exact combinatorial subset optimizers locking adjacent synergy blocks while shading cleanly.*
- **Rivals**: Vickrey Syndicate (combinatorial_wdp_pro: Mechanism-design specialists avoiding winner’s curse and letting rivals overpay for contested bands.); Apex Carriers (balanced: Aggressive national bidders probing reserve ceilings to assemble wide contiguous spectrum.); Meridian Telecom (combinatorial_wdp_pro: Disciplined ascending-clock bidders balancing eligibility rules against rival demand pressure.)
- **Objective**: Out-calculate three rivals on exact package surplus, bid shading, and eligibility management.
- **Match Length**: 22 ticks
- **Specialist Worker Roles**: auction_strategist, package_solver, rival_analyst

## World Lore
Eight contested bands, four hungry consortia, steep synergies, and heavy common-value noise make this the flagship auction floor.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spc-10-continental-spectrum --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world spc-10-continental-spectrum --inspect-obs
```
