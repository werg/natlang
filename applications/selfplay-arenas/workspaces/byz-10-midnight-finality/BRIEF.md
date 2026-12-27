# Midnight Finality (byz-10-midnight-finality)

- **Engine Family**: Byzantine Mesh (`byzantine-mesh` · Byzantine Fault-Tolerant Consensus & Equivocation Detection)
- **Your Faction**: **Quorum Vanguard** (`quorum_vanguard`) — *Formal BFT engineers demanding cryptographic equivocation proofs before quarantining or committing.*
- **Rivals**: Equivocation Hunters (anomaly_hunter_pro: Relentless anomaly hunters cross-checking peer digests to isolate traitors early.); Mesh Weavers (mesh_architect: Resilient network routers healing severed partitions to guarantee supermajority availability.); Sentinel Ring (balanced: Conservative consensus monitors refusing to commit until parent hashes and quorums align.)
- **Objective**: Re-verify attestations across epochs and dominate clean finality commitments.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: consensus_lead, anomaly_hunter, net_router

## World Lore
High-tempo consensus race across 10 validators with 2 adaptive traitors switching between equivocation and parent forgery every epoch.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world byz-10-midnight-finality --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world byz-10-midnight-finality --inspect-obs
```
