# Blackout Bridge (byz-05-blackout-bridge)

- **Engine Family**: Byzantine Mesh (`byzantine-mesh` · Byzantine Fault-Tolerant Consensus & Equivocation Detection)
- **Your Faction**: **Mesh Weavers** (`mesh_weavers`) — *Resilient network routers healing severed partitions to guarantee supermajority availability.*
- **Rivals**: Quorum Vanguard (balanced: Formal BFT engineers demanding cryptographic equivocation proofs before quarantining or committing.); Equivocation Hunters (anomaly_hunter_pro: Relentless anomaly hunters cross-checking peer digests to isolate traitors early.)
- **Objective**: Maintain >2/3 honest reachability under heavy link churn and avoid slashing.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: consensus_lead, anomaly_hunter, net_router

## World Lore
Heavy storm partitions repeatedly knock out backbone bridges across 10 nodes, tempting impatient operators to commit undersized or poisoned quorums.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world byz-05-blackout-bridge --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world byz-05-blackout-bridge --inspect-obs
```
