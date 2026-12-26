# The Abyssal Brink (arc-08-abyssal-brink)

- **Engine Family**: Arcane Conclave (`arcane-conclave` · Rival Wizard Academies, Leyline Grids, Spell Research Trees, Forbidden Rituals & Magical Cataclysms)
- **Your Faction**: **Order of Silver Wardens** (`silver_wardens`) — *Orthodox Conclave inquisitors piercing hidden heresies with divination, wards, and censure.*
- **Rivals**: Solstice Golem Foundry (balanced: Reliquary expeditionists fielding relentless construct legions and arcane duelists.); Spire of Aurelia (leyline_architect: Precision leyline engineers routing cascading mana highways through mirrored spires.); Collegium of the Obsidian Grimoire (rift_heretic: Ambition-driven rift scholars tapping forbidden paradox and stealing spells from rivals.)
- **Objective**: Contain or exploit wandering Astral Horrors across a vast 22-node grid while preventing catastrophic realm collapse.
- **Match Length**: 22 ticks
- **Specialist Worker Roles**: archmage, wardwright, ritualist, inquisitor

## World Lore
A sprawling 22-nexus frontier sits on the edge of a tearing astral chasm, already haunted by Astral Horrors. Only disciplined ward engineering or audacious rift mastery can prevail.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world arc-08-abyssal-brink --workspace .
```
