# The Gilded Labyrinth of Aurelius (dng-10-gilded-labyrinth)

- **Engine Family**: Dungeon Lords: Asymmetric Architects vs Guild Swarms (`dungeon-lords` · Asymmetric Dungeon Strategy & Multi-Hero Tactics)
- **Your Faction**: **Wyrm Architect Aurelius** (`overlord_gilded`) — *deceptive-hoardmaster*
- **Rivals**: Crownbreakers (tactical_guild: cautious-tacticians); Golden Coin Syndicate (delver_rush: greedy-speedrunners); Scalebane Order (balanced: balanced-dragonslayers)
- **Objective**: Guilds: unmask decoy hoards, survive Aurelius dragonfire, and extract the Sovereign Crown. Overlord: bait greedy guilds into mimic traps and incinerate survivors.
- **Match Length**: 32 ticks
- **Specialist Worker Roles**: overlord, guild

## World Lore
Dragon Tyrant Aurelius fills an 18-chamber labyrinth with glittering decoy treasure hoards rigged with mimics and fire runes. Greed kills careless guilds while perceptive Rogues strike gold.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-10-gilded-labyrinth --workspace .
```
