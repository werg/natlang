# The Amber Silk Corridor (hex-08-amber-corridor)

- **Engine Family**: Grand Strategy Hex (`grand-strategy-hex` · 4X Continental Strategy)
- **Your Faction**: **Amber Guilds** (`amberguild`) — *Wealthy port merchants leveraging gold and treaties.*
- **Rivals**: Dune Lancers (aggressive: Fast desert raiders cutting the central corridor.); Gatekeepers of Kael (fortress: Iron-clad mountain wardens guarding eastern tollgates.); Meridian Realm (balanced: Central river-lords balancing trade, depots, and expansion.)
- **Objective**: Seize the Amber Caravanserai and toll fortresses to dominate continental trade gold and supply routes.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: marshal, quartermaster, envoy, spymaster

## World Lore
An elongated trade highway links western ports to eastern mountain vaults, flanked by desert raiders and river courts.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-08-amber-corridor --workspace .
```
