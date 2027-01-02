# Asymmetric Turbo Bays (fnd-09-asymmetric-bays)

- **Engine Family**: Foundry Scheduler (`foundry-scheduler` · DAG Job-Shop Scheduling, Bin-Packing & Congestion Routing)
- **Your Faction**: **Litho Syndicate** (`litho_syndicate`) — *Aggressive slot bidders seizing priority lanes on fast machines during congestion waves.*
- **Rivals**: Clockwork Fab (critical_path_pro: Adaptive congestion routers migrating bottleneck tasks dynamically off overloaded queues.); Silicon Forge (balanced: Precision critical-path schedulers eliminating setup penalties and SLA deadline misses.)
- **Objective**: Balance turbo-bay priority bids against clean secondary-bay routing.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: dag_planner, bin_packer, congestion_router

## World Lore
One ultra-fast bay attracts every rival simultaneously, turning naive greedy assignment into a catastrophic congestion jam.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world fnd-09-asymmetric-bays --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world fnd-09-asymmetric-bays --inspect-obs
```
