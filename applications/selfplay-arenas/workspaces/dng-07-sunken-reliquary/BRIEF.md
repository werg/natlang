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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-07-sunken-reliquary --workspace .
```
