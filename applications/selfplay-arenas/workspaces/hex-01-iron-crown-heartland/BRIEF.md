# The Shattered Heartland (hex-01-iron-crown-heartland)

- **Engine Family**: Grand Strategy Hex (`grand-strategy-hex` · 4X Continental Strategy)
- **Your Faction**: **Aurelian Crown** (`aurelia`) — *Disciplined imperial heirs valuing logistics and steady conquest.*
- **Rivals**: Ironmarch Wardens (fortress: Mountain-forged bastion builders who grind foes against stone.); Redspear Horde (aggressive: Relentless vanguard raiders seeking rapid encirclements.); Silverleaf League (diplomatic: Cunning merchant diplomats who strike alliances to isolate rivals.)
- **Objective**: Seize Solspire Seat and expand a supplied continental empire while outmaneuvering rival claimants.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: marshal, quartermaster, envoy, spymaster

## World Lore
Four successor kingdoms march on the ruined Imperial Seat of Solspire across fertile plains ringed by fortified passes.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-01-iron-crown-heartland --workspace .
```
