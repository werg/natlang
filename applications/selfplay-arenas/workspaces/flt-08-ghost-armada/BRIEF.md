# Ghost Armada (flt-08-ghost-armada)

- **Engine Family**: Fleet Armada: Orbital Logistics, Stealth & Electronic Warfare (`fleet-armada` · orbital-fleet-ew-logistics)
- **Your Faction**: **Wraith Flotilla** (`wraith`) — *Silent hunter-killer wolfpacks executing synchronized torpedo strikes.*
- **Rivals**: Mirage Collective (ew_ambush: Jamming specialists masking cruisers inside nebula corridors.); Umbra Watch (balanced: Disciplined pickets holding sensor relays to unmask stealth raiders.)
- **Objective**: Outfox rival stealth squadrons with timed pings, ambush torpedoes, and jamming retreats.
- **Match Length**: 32 ticks
- **Specialist Worker Roles**: tactical_ops, ew_officer, logistics

## World Lore
Three stealth flotillas stalk each other across twin nebula belts. Every active radar ping exposes hidden hunters—while painting a target on the pinging ship.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-08-ghost-armada --workspace .
```
