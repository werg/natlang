# Twelve-Node Lattice (byz-04-twelve-node-lattice)

- **Engine Family**: Byzantine Mesh (`byzantine-mesh` · Byzantine Fault-Tolerant Consensus & Equivocation Detection)
- **Your Faction**: **Quorum Vanguard** (`quorum_vanguard`) — *Formal BFT engineers demanding cryptographic equivocation proofs before quarantining or committing.*
- **Rivals**: Equivocation Hunters (anomaly_hunter_pro: Relentless anomaly hunters cross-checking peer digests to isolate traitors early.); Mesh Weavers (mesh_architect: Resilient network routers healing severed partitions to guarantee supermajority availability.); Sentinel Ring (balanced: Conservative consensus monitors refusing to commit until parent hashes and quorums align.)
- **Objective**: Run peer cross-checks across all 12 validators to prove and isolate all 3 traitors.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: consensus_lead, anomaly_hunter, net_router

## World Lore
Twelve validators span a dense cross-linked mesh concealing 3 coordinated traitors that equivocate selectively across peers.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world byz-04-twelve-node-lattice --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world byz-04-twelve-node-lattice --inspect-obs
```
