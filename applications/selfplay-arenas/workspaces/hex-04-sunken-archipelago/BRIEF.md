# The Sunken Archipelago (hex-04-sunken-archipelago)

- **Engine Family**: Grand Strategy Hex (`grand-strategy-hex` · 4X Continental Strategy)
- **Your Faction**: **Corsair Synod** (`corsair`) — *Bold sea-raiders seizing exposed harbors and relics.*
- **Rivals**: Coral Thalassocracy (diplomatic: Maritime diplomats securing peaceful sea-lanes while hoarding relics.); Beacon Wardens (fortress: Lighthouse garrison commanders guarding sea chokepoints.); Pelagic Crown (balanced: Adaptive fleet marshals shifting between trade and naval landings.)
- **Objective**: Maintain unbroken port supply networks and secure the Sunken Sanctuary and Deep Vault relics.
- **Match Length**: 30 ticks
- **Specialist Worker Roles**: marshal, quartermaster, envoy, spymaster

## World Lore
Scattered island realms project naval supply across port sea-lanes to plunder sunken coral sanctuaries.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-04-sunken-archipelago --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world hex-04-sunken-archipelago --inspect-obs
```
