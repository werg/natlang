# Orbital Drydock Siege (flt-06-drydock-siege)

- **Engine Family**: Fleet Armada: Orbital Logistics, Stealth & Electronic Warfare (`fleet-armada` · orbital-fleet-ew-logistics)
- **Your Faction**: **Vulcan Foundry Fleet** (`vulcan`) — *Industrial war machine emphasizing shipyard capture, hull repair, and steady fleet expansion.*
- **Rivals**: Titan Forge Armada (carrier_doctrine: Capital-ship builders aiming to dominate drydocks with carriers and heavy escorts.)
- **Objective**: Capture neutral shipyards, build fresh warships, repair damaged hulls, and sustain your armada with tanker logistics.
- **Match Length**: 36 ticks
- **Specialist Worker Roles**: tactical_ops, ew_officer, logistics

## World Lore
Two industrial powers race to claim two derelict mid-sector Orbital Shipyards. High alloy reserves enable rapid warship construction and drydock repairs for whichever fleet secures fuel and shipyards.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-06-drydock-siege --workspace .
```
