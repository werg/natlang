# Spatial Grand Strategy Playbook (Hex Empires, Maritime Archipelagos, Fleet Armadas)

Use this playbook whenever victory depends on map geometry, fog of war, logistics/supply lines, territory capture, sea lanes, or multi-unit combat coordination.

## 1. Fog-of-War Memory & Scouting Discipline
- Store persistent sightings in `ctx.state` (`seenNodes`, `lastEnemySightings`, `exploredIds`, `frontierQueue`) every tick so units remember rich tiles, enemy strongholds, and contested straits even after vision moves away.
- Dedicate fast/low-cost scout units in the opening ticks (`tick < maxTicks * 0.3`) to reveal unvisited neutral objectives, strategic chokepoints, and enemy fleet/army staging areas before committing main forces.

## 2. Chokepoints & Supply-Line Preservation
- Compute node degree, bridge/strait status, and distance to owned hubs/ports/supply depots in `doctrine.ts`. Seizing and fortifying high-value chokepoints multiplies defensive efficiency and denies rival expansion.
- Never march main combat stacks out of supply range or leave home hubs/ports undefended. Keep a local garrison or rapid-response unit covering critical supply links and repair/refuel harbors.

## 3. Coordinated Multi-Unit Assaults & Focus Fire
- Avoid piecemeal 1-by-1 attacks against fortified garrisons or concentrated enemy armadas. Stage units to strike the same priority target in the same tick to achieve local numerical superiority and preserve unit health.
- Prioritize finishing damaged high-DPS or flagship enemies (focus fire) and contesting scoring capitals/ports in the final third of `maxTicks` so late captures convert directly into standings.

## 4. Delegating Spatial Choices to Weak Workers
- Let `doctrine.ts` compute exact legal moves, distances, supply checks, and force ratios; delegate high-level theater posture or target class via `ctx.delegate(role, ...)` using options like `["fortify_chokepoint", "scout_unexplored", "concentrate_assault", "raid_supply"]` paired with `<360`-char directives naming the exact tokens.
