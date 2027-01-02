# Austerity Shift (fnd-06-austerity-shift)

- **Engine Family**: Foundry Scheduler (`foundry-scheduler` · DAG Job-Shop Scheduling, Bin-Packing & Congestion Routing)
- **Your Faction**: **Silicon Forge** (`silicon_forge`) — *Precision critical-path schedulers eliminating setup penalties and SLA deadline misses.*
- **Rivals**: Wafer Guild (critical_path_pro: Throughput-maximizing bin packers racing to claim lucrative shared foundry contracts.); Clockwork Fab (balanced: Adaptive congestion routers migrating bottleneck tasks dynamically off overloaded queues.)
- **Objective**: Achieve top SLA delivery with surgical credit discipline.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: dag_planner, bin_packer, congestion_router

## World Lore
Low operating credits restrict slot bids and expedites, putting pure DAG scheduling and family affinity front and center.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world fnd-06-austerity-shift --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world fnd-06-austerity-shift --inspect-obs
```
