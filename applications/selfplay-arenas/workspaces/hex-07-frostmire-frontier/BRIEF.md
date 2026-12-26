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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-07-frostmire-frontier --workspace .
```
