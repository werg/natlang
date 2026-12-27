# Market, Colony, Rail & Ecological Economy Playbook

Use this playbook for `guild-markets`, `colony-frontier`, `ecological-dominion`, and `rail-barons` arenas where compounding production, price arbitrage, corridor networks, resource/power equilibrium, and crisis resilience decide the winner.

## 1. Ground Everything in `types.d.ts` & `API_REFERENCE.md`
- Read `types.d.ts` and `API_REFERENCE.md` (or run `verify-match.mjs --world <id> --inspect-obs`) first so you use the exact `ctx.resources` keys, `ctx.nodes[0]`/`ctx.units[0]` fields, `ctx.extra` order-book/contract/corridor keys, and legal `ActionType` names.
- Use `ctx.lib.safeAct(ctx, acts, proposal)` with affordability checks so `rejectionSummary.totalRejected` stays near zero.

## 2. Track Price History, Flow Rates & Fog Memory in `ctx.state`
- Record rolling moving averages of market prices, per-tick net production/upkeep, power/oxygen/water margins, track congestion, and biome regeneration rates in `ctx.state`.
- Use `ctx.lib.trackFog(ctx.state, ctx.nodes, ctx.visibleEnemies, ctx.tick)` to map unexplored frontier sectors, routes, and rich habitats, and `ctx.lib.rankTargets(...)` to sort highest-ROI builds, routes, or trades deterministically.

## 3. Hard Safety Buffers & Hidden Regime Synergies
- Enforce strict deterministic floors in `doctrine.ts` before discretionary spending: positive net power/life-support margin, emergency reserve cash/food/coal to survive shocks, and ecological regeneration headroom so harvesting never collapses yields.
- Check `regimeDiagnostics` in `verify-match.mjs`: combine complementary actions (e.g., survey/intel + build/dispatch + contract fulfillment) via `ctx.lib.chooseDiverseAction(...)` to trigger `synergiesTriggered` and avoid `spamPenalties`.

## 4. Compounding Early, Converting Late
- **Early (`ctx.lib.phase(ctx.tick, ctx.maxTicks) === 'early'`)**: Prioritize high-ROI generators, chokepoint tracks/warehouses, and upgrades whose payback finishes well before `maxTicks`.
- **Mid (`'mid'`)**: Exploit spread arbitrage, fulfill high-value contracts, and use `ctx.lib.profileRivals(...)` + `rivalAutopsy` to contest rival monopolies before they lock scoring multipliers.
- **Late (`'late'`)**: Stop slow-payback builds; liquidate depreciating inventory and pivot into direct victory scoring to capture `latePivotHits`.

## 5. Conditional `<360`-Char Playbooks & Specialist Intel
- Keep exact ROI, cost, and affordability math crisp in `doctrine.ts`.
- Delegate regime/commodity/route choices via `ctx.delegate(role, question, options, ctx.lib.compactEvidence(...))` with `<360`-char conditional playbooks reacting to specialist cues (`hazard_imminent`, `pivot_soon`, `spam_risk`, `regime_hint`):
  `"when hazard_imminent prioritize buffer_crisis; when pivot_soon prioritize liquidate_score; if cash >= 250 prioritize expand_production; avoid panic_sell."`
