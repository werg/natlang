# Deuterium Famine (flt-11-deuterium-famine)

- **Engine Family**: Fleet Armada: Orbital Logistics, Stealth & Electronic Warfare (`fleet-armada` · orbital-fleet-ew-logistics)
- **Your Faction**: **Nomad Oiler Guild** (`nomads`) — *Fuel-thrifty logisticians prioritizing tankers, jump gates, and depot defense.*
- **Rivals**: Vulture Interdictors (wolfpack: Low-burn stealth corvettes hunting enemy tankers across barren lanes.); Bastion Reserve (ew_ambush: Cautious defensive armada trapping fuel-desperate foes with jamming cones.)
- **Objective**: Seize scarce Fuel Depots, run uninterrupted tanker supply chains, and prey on fuel-starved enemy ships.
- **Match Length**: 36 ticks
- **Specialist Worker Roles**: tactical_ops, ew_officer, logistics

## World Lore
A vast 20-sector frontier gripped by fuel scarcity. All warships start at 55% fuel and only three contested deuterium wells exist. Fleets that burn fuel recklessly drift helplessly in deep space.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-11-deuterium-famine --workspace .
```
