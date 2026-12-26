# The Shattered Peninsula (hex-09-shattered-peninsula)

- **Engine Family**: Grand Strategy Hex (`grand-strategy-hex` · 4X Continental Strategy)
- **Your Faction**: **Isthmus Ironclads** (`ironclads`) — *Armored engineers defending narrow stone bottlenecks.*
- **Rivals**: Crimson Fleet (aggressive: Aggressive amphibious raiders flanking across ports.); Verdigris Republic (diplomatic: Calculating coastal republicans seeking alliances to split foes.)
- **Objective**: Break the Blood Isthmus chokepoint and crush rival strongholds while keeping your capital supplied.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: marshal, quartermaster, envoy, spymaster

## World Lore
Three powers collide across a razor-thin fortified isthmus where a single breach unravels an entire coastline.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-09-shattered-peninsula --workspace .
```
