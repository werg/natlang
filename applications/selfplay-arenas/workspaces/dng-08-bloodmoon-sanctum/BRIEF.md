# Bloodmoon Ritual Sanctum (dng-08-bloodmoon-sanctum)

- **Engine Family**: Dungeon Lords: Asymmetric Architects vs Guild Swarms (`dungeon-lords` · Asymmetric Dungeon Strategy & Multi-Hero Tactics)
- **Your Faction**: **Crimson Overlord Draven** (`overlord_blood`) — *sanguine-hexer*
- **Rivals**: Silver Cross Templars (tactical_guild: shrine-purifiers); Crimson Hunters (delver_rush: aggressive-slayers)
- **Objective**: Guilds: cleanse the blood shrines to starve Draven, then slay him or claim the Blood Chalice. Overlord: keep shrines corrupted and drown delvers in curses.
- **Match Length**: 28 ticks
- **Specialist Worker Roles**: overlord, guild

## World Lore
Three crimson shrines channel endless mana to Vampire Lord Draven. Unless guild Clerics and Mages purify the shrines quickly, Draven overwhelms the sanctum with wraiths and curses.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-08-bloodmoon-sanctum --workspace .
```
