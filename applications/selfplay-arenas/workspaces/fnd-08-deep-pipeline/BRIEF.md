# Deep Compiler Pipeline (fnd-08-deep-pipeline)

- **Engine Family**: Foundry Scheduler (`foundry-scheduler` · DAG Job-Shop Scheduling, Bin-Packing & Congestion Routing)
- **Your Faction**: **Clockwork Fab** (`clockwork_fab`) — *Adaptive congestion routers migrating bottleneck tasks dynamically off overloaded queues.*
- **Rivals**: Silicon Forge (critical_path_pro: Precision critical-path schedulers eliminating setup penalties and SLA deadline misses.); Litho Syndicate (balanced: Aggressive slot bidders seizing priority lanes on fast machines during congestion waves.); Wafer Guild (balanced: Throughput-maximizing bin packers racing to claim lucrative shared foundry contracts.)
- **Objective**: Solve longest-remaining-path priorities accurately across a deep 4-layer DAG.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: dag_planner, bin_packer, congestion_router

## World Lore
Long four-stage sequential chains require early launch of root tasks or leaf stages become mathematically unfinishable.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world fnd-08-deep-pipeline --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world fnd-08-deep-pipeline --inspect-obs
```
