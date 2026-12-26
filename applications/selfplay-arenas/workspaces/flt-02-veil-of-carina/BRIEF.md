# Veil of Carina (flt-02-veil-of-carina)

- **Engine Family**: Fleet Armada: Orbital Logistics, Stealth & Electronic Warfare (`fleet-armada` · orbital-fleet-ew-logistics)
- **Your Faction**: **Auriga Recon Fleet** (`auriga`) — *Aggressive stealth wolfpack using corvette ambushes and frigate picket screens.*
- **Rivals**: Nyx Phantom Flotilla (ew_ambush: Silent-running jamming specialists who blind enemy sensors before torpedo volleys.)
- **Objective**: Hunt enemy ships inside the Carina nebulae using coordinated radar pings and silent ambushes while securing the central relays.
- **Match Length**: 32 ticks
- **Specialist Worker Roles**: tactical_ops, ew_officer, logistics

## World Lore
Six dense ionized dust clouds cloak the Carina Archipelago. Passive sensors go nearly blind inside the veil; only disciplined active radar sweeps, stealth corvette hunter-killers, and relay control pierce the fog.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-02-veil-of-carina --workspace .
```
