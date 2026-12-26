# Helios Gate Chokepoint (flt-01-helios-choke)

- **Engine Family**: Fleet Armada: Orbital Logistics, Stealth & Electronic Warfare (`fleet-armada` · orbital-fleet-ew-logistics)
- **Your Faction**: **Solaris Armada** (`solaris`) — *Disciplined orbital navy balancing cruiser broadsides, sensor relays, and tanker logistics.*
- **Rivals**: Vesper Syndicate (ew_ambush: Cunning electronic-warfare fleet exploiting nebula cover and directional jamming cones.)
- **Objective**: Control the Helios Jump Gate, maintain tanker fuel supply, unmask stealth raiders with active radar, and shatter the rival fleet.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: tactical_ops, ew_officer, logistics

## World Lore
Two rival orbital armadas contest the Helios Jump Gate. Flanking ionized nebulae conceal stealth corvettes while outer fuel depots feed each navy through twin sensor relays.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-01-helios-choke --workspace .
```
