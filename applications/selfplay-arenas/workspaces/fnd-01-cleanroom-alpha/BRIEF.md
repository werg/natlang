# Cleanroom Alpha (fnd-01-cleanroom-alpha)

- **Engine Family**: Foundry Scheduler (`foundry-scheduler` · DAG Job-Shop Scheduling, Bin-Packing & Congestion Routing)
- **Your Faction**: **Silicon Forge** (`silicon_forge`) — *Precision critical-path schedulers eliminating setup penalties and SLA deadline misses.*
- **Rivals**: Litho Syndicate (critical_path_pro: Aggressive slot bidders seizing priority lanes on fast machines during congestion waves.); Wafer Guild (balanced: Throughput-maximizing bin packers racing to claim lucrative shared foundry contracts.)
- **Objective**: Complete dependent DAG jobs ahead of SLA deadlines while minimizing changeover setup delays and congestion.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: dag_planner, bin_packer, congestion_router

## World Lore
Three fabs share four heterogeneous lithography and etch bays. Mixed job families trigger steep changeover penalties unless batched.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world fnd-01-cleanroom-alpha --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world fnd-01-cleanroom-alpha --inspect-obs
```
