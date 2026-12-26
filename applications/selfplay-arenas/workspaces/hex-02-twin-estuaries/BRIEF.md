# Twin Estuaries of Vael (hex-02-twin-estuaries)

- **Engine Family**: Grand Strategy Hex (`grand-strategy-hex` · 4X Continental Strategy)
- **Your Faction**: **Tidal Compact** (`tidal`) — *Maritime negotiators leveraging port relays and mutual pacts.*
- **Rivals**: Bridgebreakers (aggressive: Shock engineers eager to storm crossings before fortresses rise.); Saltmarsh Barony (fortress: Tenacious marsh lords who turn every bridgehead into a killzone.); Golden Estuary (balanced: Balanced river-princes combining trade wealth with disciplined levies.)
- **Objective**: Dominate the river crossings and coastal ports to control trade gold and choke rival supply chains.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: marshal, quartermaster, envoy, spymaster

## World Lore
Navigable river estuaries split the rich delta into fortified pockets linked by narrow bridges and monsoon-swept ports.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-02-twin-estuaries --workspace .
```
