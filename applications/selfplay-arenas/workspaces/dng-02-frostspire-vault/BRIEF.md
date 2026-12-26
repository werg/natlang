# Frostspire Glacial Vault (dng-02-frostspire-vault)

- **Engine Family**: Dungeon Lords: Asymmetric Architects vs Guild Swarms (`dungeon-lords` · Asymmetric Dungeon Strategy & Multi-Hero Tactics)
- **Your Faction**: **Glacial Sovereign** (`overlord_frost`) — *patient-cryomancer*
- **Rivals**: Aurora Wardens (tactical_guild: methodical-explorers); Ironpick Brotherhood (balanced: stubborn-delvers)
- **Objective**: Guilds: breach frozen gates, shatter frost traps, claim the Glacier Heart or fell Glacius. Overlord: stall and freeze guild parties in glacial killboxes.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: overlord, guild

## World Lore
Frozen portcullises and blizzard-glyph traps guard the Glacier Heart beneath Frostspire. Frost Wyrm Glacius chills careless intruders while locked ice gates force tactical lockpicking.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-02-frostspire-vault --workspace .
```
