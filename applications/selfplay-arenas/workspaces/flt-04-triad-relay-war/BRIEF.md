# Triad Relay War (flt-04-triad-relay-war)

- **Engine Family**: Fleet Armada: Orbital Logistics, Stealth & Electronic Warfare (`fleet-armada` · orbital-fleet-ew-logistics)
- **Your Faction**: **Kestrel Directorate** (`kestrel`) — *Opportunistic diplomats seeking coalition intel pacts against the strongest rival.*
- **Rivals**: Orion Vanguard (carrier_doctrine: Heavy capital fleet anchored by a fleet carrier and armored cruiser escorts.); Zephyr Marauders (ew_ambush: Mobile electronic-warfare raiders jamming central relays and ambushing isolated ships.)
- **Objective**: Leverage coalition intelligence sharing, contest the three central Sensor Relays, and outscore both rival factions.
- **Match Length**: 34 ticks
- **Specialist Worker Roles**: tactical_ops, ew_officer, logistics

## World Lore
Three orbital powers converge on a triangular ring of deep-space sensor relays guarding the Triad Gravity Singularity. Coalition pacts grant shared radar coverage—until someone turns their guns on an ally.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world flt-04-triad-relay-war --workspace .
```
