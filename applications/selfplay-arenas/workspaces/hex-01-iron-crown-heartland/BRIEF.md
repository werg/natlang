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
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-01-iron-crown-heartland --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-01-iron-crown-heartland --inspect-obs
```
