# Frostfang Permafrost Basin (eco-03-frostfang-tundra)

- **Engine Family**: Ecological Dominion (`ecological-dominion` · Evolutionary Biome Strategy & Food-Web Competition)
- **Your Faction**: **Whitefang Pack** (`frost_pack`) — *Apex Pack*
- **Rivals**: Mammoth Grazers (balanced: Symbiotic Grazer); Boreal Flock (adaptive_migrator: Migratory Flock)
- **Objective**: Survive relentless frost waves by securing volcanic vents and evolving armor and hibernation habits.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: forager, hunter, brood_queen

## World Lore
Biting permafrost sweeps a stark tundra expanse punctuated by glowing volcanic vents and frost-sheltered caverns. Only species that evolve thick armor, burrow against blizzards, or seize thermal vents endure.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-03-frostfang-tundra --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world eco-03-frostfang-tundra --inspect-obs
```
