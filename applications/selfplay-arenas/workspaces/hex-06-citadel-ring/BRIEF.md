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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-06-citadel-ring --workspace .
```
