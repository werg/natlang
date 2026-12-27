# Spatial Grand Strategy Playbook (Hex Empires, Maritime Archipelagos, Fleet Armadas, Orbital Megastructures, Nomad Steppe)

Use this playbook whenever victory depends on map geometry, fog of war, logistics/supply lines, territory or orbital shell control, sea lanes, mobile camps, or multi-unit combat coordination.

## 1. Read `types.d.ts` & `API_REFERENCE.md` First
- Inspect `types.d.ts` and `API_REFERENCE.md` (or run `verify-match.mjs --world <id> --inspect-obs`) before writing movement/combat code so every coordinate, neighbor link, supply/fuel field, and `ActionType` matches the exact engine contract.
- Emit actions through `ctx.lib.safeAct(ctx, acts, proposal)` and eliminate any `rejectionSummary.topReasons` on the very first verification pass.

## 2. Fog-of-War Memory & Scouting Discipline
- Call `ctx.lib.trackFog(ctx.state, ctx.nodes, ctx.visibleEnemies, ctx.tick)` every tick to persist `seenNodes`, `lastSeenEnemies`, and `unexploredAdj` even after vision moves away.
- Dedicate fast/low-cost scouts in the `'early'` phase (`ctx.lib.phase(ctx.tick, ctx.maxTicks)`) to reveal neutral relics, chokepoints, pastures, or orbital shells before committing main forces.

## 3. Chokepoints, Supply Preservation & Coordinated Assaults
- Use `ctx.lib.rankTargets(...)` to score chokepoints, high-value relics/ports/shells, and vulnerable enemy formations deterministically without hardcoding world-specific IDs (ensuring cross-world transfer on `--multi-world`).
- Never march main stacks out of supply/fuel range or leave home hubs undefended. Stage multi-unit assaults to focus fire the same target in the same tick rather than feeding piecemeal 1-by-1 attacks.
- Use `ctx.lib.profileRivals(...)` and inspect `rivalAutopsy` from `verify-match.mjs` to detect whether winning rivals lean harder on scouting, fortification, logistics, or late-phase pushes.

## 4. Exploiting Hidden Regimes & Endgame Pivots
- Read `regimeDiagnostics` from `verify-match.mjs`: pair recon/supply/fortify with tactical strikes via `ctx.lib.chooseDiverseAction(...)` to trigger `synergiesTriggered` and avoid `spamPenalties` from repeating one command every tick.
- In the `'late'` phase (`ctx.lib.phase(ctx.tick, ctx.maxTicks) === 'late'`), convert stockpiled reserves into decisive objective captures/scoring actions to earn `latePivotHits`.

## 5. Conditional `<360`-Char Playbooks & Specialist Intel
- Let `doctrine.ts` handle exact legal moves, range, supply checks, and force ratios; delegate theater posture via `ctx.delegate(role, question, options, ctx.lib.compactEvidence(...))` with `<360`-char conditional playbooks tuned to specialist cues (`hazard_imminent`, `pivot_soon`, `rival_posture`, `spam_risk`):
  `"when hazard_imminent prioritize fortify_chokepoint; when pivot_soon prioritize concentrate_assault; if unexplored >= 3 prioritize scout_unexplored; avoid piecemeal_rush."`
