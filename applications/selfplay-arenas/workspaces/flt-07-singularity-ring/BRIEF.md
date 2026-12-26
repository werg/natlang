# The Singularity Ring (flt-07-singularity-ring)

- **Engine Family**: Fleet Armada: Orbital Logistics, Stealth & Electronic Warfare (`fleet-armada` · orbital-fleet-ew-logistics)
- **Your Faction**: **Hyperion Starfleet** (`hyperion`) — *Disciplined carrier fleet advancing step-by-step with tanker replenishment.*
- **Rivals**: Kronos Ironclads (balanced: Heavy cruisers anchoring defensive gravity wells and contesting the fuel core.); Lyra Freebooters (wolfpack: Low-fuel-burn stealth corvettes slipping between gravity wells to raid enemy oilers.)
- **Objective**: Manage fuel reserves across high-gravity wells, control the central fuel nexus, and sink stalled rivals.
- **Match Length**: 34 ticks
- **Specialist Worker Roles**: tactical_ops, ew_officer, logistics

## World Lore
Six brutal gravity wells encircle a rich central deuterium collector. Jumping out of a gravity well burns steep extra fuel—fleets without tanker discipline quickly stall adrift in the ring.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-07-singularity-ring --workspace .
```
