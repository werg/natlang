# The Sunken Reliquary (Twin Vaults) (dng-07-sunken-reliquary)

- **Engine Family**: Dungeon Lords: Asymmetric Architects vs Guild Swarms (`dungeon-lords` · Asymmetric Dungeon Strategy & Multi-Hero Tactics)
- **Your Faction**: **Tidekeeper Thalassa** (`overlord_abyss`) — *territorial-leviathan*
- **Rivals**: Tidebreaker Corsairs (delver_rush: aggressive-racers); Coral Guard (tactical_guild: cohesive-squad); Brinewalkers (balanced: adaptable-scavengers)
- **Objective**: Guilds: seize and extract one of two Vault Relics or slay Thalassa. Overlord: defend twin deep vaults and intercept escaping carriers.
- **Match Length**: 30 ticks
- **Specialist Worker Roles**: overlord, guild

## World Lore
Two priceless Abyssal Relics rest in opposite deep vaults guarded by Kraken-Lord Thalassa. Three guilds split across flooded wings, racing to extract relics before rivals intercept them.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-07-sunken-reliquary --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-07-sunken-reliquary --inspect-obs
```
