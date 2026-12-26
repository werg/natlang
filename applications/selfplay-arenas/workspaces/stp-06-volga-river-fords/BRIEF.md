# Braided Fords of the Great River (stp-06-volga-river-fords)

- **Engine Family**: Nomad Steppe (`nomad-steppe` · Migratory Clan Ecology, Mounted Raiding & Kurultai Diplomacy)
- **Your Faction**: **Kipchak Hawks** (`kipchak_hawks`) — *Steppe Hawk Outriders*
- **Rivals**: Volga Oath-Riders (balanced: Kurultai Oath-Riders); Astrakhan Brokers (silk_broker: Silk Road Khans); Ural Herders (winter_survivor: Frost Valley Herders)
- **Objective**: Master river-ford feigned retreats and Outrider screens while rotating herds across fertile river meadows.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: outrider, herdmaster, khan_envoy, raider_captain

## World Lore
Broad grasslands split by winding river fords invite feigned retreats and horse-archer encirclements. Outrider screens decide whether a crossing becomes a glorious ambush or a slaughter.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world stp-06-volga-river-fords --workspace .
```
