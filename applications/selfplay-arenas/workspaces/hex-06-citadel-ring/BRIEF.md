# Ring of Five Citadels (hex-06-citadel-ring)

- **Engine Family**: Grand Strategy Hex (`grand-strategy-hex` · 4X Continental Strategy)
- **Your Faction**: **Ivory Bastion** (`ivory`) — *Methodical siege-masters holding formidable walls.*
- **Rivals**: Velvet Court (diplomatic: Silver-tongued schemers who build coalitions against the leader.); Cinder Legion (aggressive: Relentless shock infantry smashing straight toward the core.); Cobalt March (balanced: Versatile imperial tacticians adapting to every flank.); Ashen Vanguard (aggressive: Opportunistic raiders exploiting weakened borders.)
- **Objective**: Break into the Starforge Core and outscore four rival citadels through shrewd pacts and timed assaults.
- **Match Length**: 32 ticks
- **Specialist Worker Roles**: marshal, quartermaster, envoy, spymaster

## World Lore
Five fortress-states encircle a shattered inner ring of star-forged ruins where alliances are vital—and temporary.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-06-citadel-ring --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-06-citadel-ring --inspect-obs
```
