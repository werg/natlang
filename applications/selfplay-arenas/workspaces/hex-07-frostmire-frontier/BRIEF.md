# The Frostmire Frontier (hex-07-frostmire-frontier)

- **Engine Family**: Grand Strategy Hex (`grand-strategy-hex` · 4X Continental Strategy)
- **Your Faction**: **Hearthguard Pact** (`hearthguard`) — *Winter quartermasters building supply depots before advancing.*
- **Rivals**: Glacial Raiders (aggressive: Hardened snow-warriors pushing hard before foes entrench.); Pinewood Syndicate (balanced: Resourceful frontier leaders managing timber, food, and ice crossings.)
- **Objective**: Preserve army supply integrity through brutal blizzards while seizing the geothermal vaults.
- **Match Length**: 30 ticks
- **Specialist Worker Roles**: marshal, quartermaster, envoy, spymaster

## World Lore
Perpetual winter blizzards turn unsupplied marches into death traps across frozen bogs and geothermal ruins.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-07-frostmire-frontier --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-07-frostmire-frontier --inspect-obs
```
