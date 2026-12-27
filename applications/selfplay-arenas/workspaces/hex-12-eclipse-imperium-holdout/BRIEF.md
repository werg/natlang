# The Eclipse Imperium (hex-12-eclipse-imperium-holdout)

- **Engine Family**: Grand Strategy Hex (`grand-strategy-hex` · 4X Continental Strategy)
- **Your Faction**: **Solar Imperium** (`solar`) — *Grand continental strategists synchronizing logistics and offensives.*
- **Rivals**: Umbral Pact (diplomatic: Shadow diplomats combining maritime pacts, espionage, and betrayal.); Dreadforge (aggressive: Relentless iron legions overwhelming neighboring fronts.); Bastion of Dawn (fortress: Stalwart fortress commanders holding key southern gateways.); Astral Freeholders (balanced: Adaptive port-and-frontier freeholders exploiting shifting storms.)
- **Objective**: Achieve continental hegemony over 36 ticks via twin relic control, maritime supply, intelligence, and timely betrayal.
- **Match Length**: 36 ticks
- **Specialist Worker Roles**: marshal, quartermaster, envoy, spymaster

## World Lore
Five rival empires clash across a supercontinent of twin Eclipse Relics, linked maritime ports, and shifting eclipse tempests.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-12-eclipse-imperium-holdout --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-12-eclipse-imperium-holdout --inspect-obs
```
