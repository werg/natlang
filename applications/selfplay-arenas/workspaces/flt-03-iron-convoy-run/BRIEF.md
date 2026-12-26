# The Iron Convoy Run (flt-03-iron-convoy-run)

- **Engine Family**: Fleet Armada: Orbital Logistics, Stealth & Electronic Warfare (`fleet-armada` · orbital-fleet-ew-logistics)
- **Your Faction**: **Iron Meridian Escorts** (`meridian`) — *Stalwart convoy defenders using carrier point-defense screens and frigate escorts.*
- **Rivals**: Red Nebula Corsairs (wolfpack: Merciless stealth commerce raiders striking tankers from nebula ambush lanes.)
- **Objective**: Meridian scores heavily by delivering escorted fuel convoys to shipyards; Corsairs score heavily by interdicting tankers and cutting logistics lanes.
- **Match Length**: 34 ticks
- **Specialist Worker Roles**: tactical_ops, ew_officer, logistics

## World Lore
The Iron Meridian must escort laden fuel tankers from outer deuterium refineries to Fortress Drydock while Corsair Wolfpacks prowl flanking nebulae and gravity wells to interdict the supply line.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-03-iron-convoy-run --workspace .
```
