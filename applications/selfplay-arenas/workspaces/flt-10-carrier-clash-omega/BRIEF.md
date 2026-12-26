# Carrier Clash at Omega Reach (flt-10-carrier-clash-omega)

- **Engine Family**: Fleet Armada: Orbital Logistics, Stealth & Electronic Warfare (`fleet-armada` · orbital-fleet-ew-logistics)
- **Your Faction**: **Valkyrie Strike Group** (`valkyrie`) — *Disciplined carrier battlegroup fighting behind interlocking point-defense screens.*
- **Rivals**: Leviathan Armada (balanced: Combined-arms capital fleet pairing carrier strike power with flanking corvettes.)
- **Objective**: Protect your Fleet Carrier with frigate escorts, focus torpedo salvos to sink enemy capitals, and control Omega gates.
- **Match Length**: 34 ticks
- **Specialist Worker Roles**: tactical_ops, ew_officer, logistics

## World Lore
Full battle groups led by twin Fleet Carriers clash across Omega Reach. Heavy torpedo broadsides can obliterate unescorted capitals—frigate point-defense umbrellas and tanker replenishment decide capital survival.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-10-carrier-clash-omega --workspace .
```
