# Astral Spire Observatory (dng-09-astral-observatory)

- **Engine Family**: Dungeon Lords: Asymmetric Architects vs Guild Swarms (`dungeon-lords` · Asymmetric Dungeon Strategy & Multi-Hero Tactics)
- **Your Faction**: **Arch-Astronomer Solarius** (`overlord_astral`) — *arcane-mastermind*
- **Rivals**: Comet Seekers (delver_rush: fast-arcane-raiders); Prism Conclave (tactical_guild: disciplined-mages); Quasar Vanguard (balanced: versatile-delvers)
- **Objective**: Guilds: navigate interconnected arcane tiers, manage mana, and claim the Star-Core or defeat Solarius. Overlord: exploit cross-links to ambush from every angle.
- **Match Length**: 32 ticks
- **Specialist Worker Roles**: overlord, guild

## World Lore
Starweaver Solarius rules a sprawling 17-chamber arcane observatory with cross-wing star bridges. Arcane traps sap spellcasters while three rival guilds clash for the Star-Core Relic.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world dng-09-astral-observatory --workspace .
```
