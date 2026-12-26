# The Grand Conclave Inquisition (arc-06-grand-inquisition)

- **Engine Family**: Arcane Conclave (`arcane-conclave` · Rival Wizard Academies, Leyline Grids, Spell Research Trees, Forbidden Rituals & Magical Cataclysms)
- **Your Faction**: **Order of Silver Wardens** (`silver_wardens`) — *Orthodox Conclave inquisitors piercing hidden heresies with divination, wards, and censure.*
- **Rivals**: Spire of Aurelia (leyline_architect: Precision leyline engineers routing cascading mana highways through mirrored spires.); Veridian Astrolabe (balanced: Versatile scholars balancing conjured constructs, scrying intelligence, and Concordat pacts.); Collegium of the Obsidian Grimoire (rift_heretic: Ambition-driven rift scholars tapping forbidden paradox and stealing spells from rivals.)
- **Objective**: Control Conclave Seat leverage, forge strategic Concordats, scry and censure rival heretics, and build an unassailable prestige lead.
- **Match Length**: 20 ticks
- **Specialist Worker Roles**: archmage, wardwright, ritualist, inquisitor

## World Lore
The High Conclave meets every third tide to pass Censure decrees on reckless mages. Control of the Grand Conclave Seat and forged Concordat Treaties dictate who gets sanctioned and who claims legitimacy.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world arc-06-grand-inquisition --workspace .
```
