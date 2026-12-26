# Obsidian Bastion (flt-12-obsidian-bastion)

- **Engine Family**: Fleet Armada: Orbital Logistics, Stealth & Electronic Warfare (`fleet-armada` · orbital-fleet-ew-logistics)
- **Your Faction**: **Imperium Grand Fleet** (`imperium`) — *Royal carrier fleet escorting convoys and anchoring central siege operations.*
- **Rivals**: Eclipse Shadow Navy (ew_ambush: Electronic-warfare ambushers jamming northern relays and sniping isolated capitals.); Tempest Wolfpack (wolfpack: High-tempo stealth corvette raiders interdicting enemy tankers and flanking depots.); Free Accord Navy (balanced: Adaptive coalition navy balancing shipyard expansion, convoy security, and radar nets.)
- **Objective**: Master combined-arms orbital warfare—convoys, shipyards, stealth recon, jamming cones, carrier escorts, and coalition diplomacy—to claim Obsidian Bastion.
- **Match Length**: 38 ticks
- **Specialist Worker Roles**: tactical_ops, ew_officer, logistics

## World Lore
A sprawling 22-sector grand theatre uniting every doctrine of orbital warfare: dual convoy arteries, four competing admiralties, nebula ambush belts, contestable shipyards, directional jamming lanes, and the heavily defended Obsidian Gravity Bastion at the core.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-12-obsidian-bastion --workspace .
```
