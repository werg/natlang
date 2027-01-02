# Congestion Storm (fnd-02-congestion-storm)

- **Engine Family**: Foundry Scheduler (`foundry-scheduler` · DAG Job-Shop Scheduling, Bin-Packing & Congestion Routing)
- **Your Faction**: **Silicon Forge** (`silicon_forge`) — *Precision critical-path schedulers eliminating setup penalties and SLA deadline misses.*
- **Rivals**: Litho Syndicate (critical_path_pro: Aggressive slot bidders seizing priority lanes on fast machines during congestion waves.); Wafer Guild (balanced: Throughput-maximizing bin packers racing to claim lucrative shared foundry contracts.); Clockwork Fab (critical_path_pro: Adaptive congestion routers migrating bottleneck tasks dynamically off overloaded queues.)
- **Objective**: Route around crowded machines, bid priority slots strategically, and deliver high-value SLA chains.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: dag_planner, bin_packer, congestion_router

## World Lore
Four fabs cram deep 12-node DAGs into four tight-capacity bays. Naive scheduling triggers severe multi-agent queue stalls.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world fnd-02-congestion-storm --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world fnd-02-congestion-storm --inspect-obs
```
