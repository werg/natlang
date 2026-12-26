# Ironhold Crypt of the Lich-Warden (dng-01-ironhold-crypt)

- **Engine Family**: Dungeon Lords: Asymmetric Architects vs Guild Swarms (`dungeon-lords` · Asymmetric Dungeon Strategy & Multi-Hero Tactics)
- **Your Faction**: **Crypt Architect Malakor** (`overlord_crypt`) — *calculating-necromancer*
- **Rivals**: Order of the Dawn (tactical_guild: disciplined-paladins); Cinderblade Company (delver_rush: reckless-raiders)
- **Objective**: Guilds: delve deep, extract the Vault Relic or slay Malakor while outscoring rivals. Overlord: protect the Relic and Boss through traps, curses, and attrition.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: overlord, guild

## World Lore
Beneath the ruined citadel of Ironhold, Lich-Warden Malakor guards the Sunfire Chalice behind twin ossuary wings. Two rival guilds race down separate flanks while the Overlord tightens the noose.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-01-ironhold-crypt --workspace .
```
