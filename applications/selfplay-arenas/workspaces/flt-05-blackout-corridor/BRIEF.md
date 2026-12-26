# Blackout Corridor (flt-05-blackout-corridor)

- **Engine Family**: Fleet Armada: Orbital Logistics, Stealth & Electronic Warfare (`fleet-armada` · orbital-fleet-ew-logistics)
- **Your Faction**: **Spectre EW Command** (`spectre`) — *Electronic-warfare specialists projecting rolling jamming screens ahead of cruisers.*
- **Rivals**: Aegis Sentinel Corps (balanced: Methodical defense-in-depth fleet relying on sensor relays and frigate point-defense.)
- **Objective**: Dominate the electromagnetic spectrum with jamming cones and counter-pings to break through the corridor.
- **Match Length**: 32 ticks
- **Specialist Worker Roles**: tactical_ops, ew_officer, logistics

## World Lore
A narrow twin-corridor starlane laced with sensor relays and choke gates. Directional jamming cones can blind entire approaches, allowing torpedo task forces to close into lethal range unseen.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-05-blackout-corridor --workspace .
```
