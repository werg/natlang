# The Mana Burn Crucible (arc-10-mana-burn-crucible)

- **Engine Family**: Arcane Conclave (`arcane-conclave` · Rival Wizard Academies, Leyline Grids, Spell Research Trees, Forbidden Rituals & Magical Cataclysms)
- **Your Faction**: **Spire of Aurelia** (`aurelia_spire`) — *Precision leyline engineers routing cascading mana highways through mirrored spires.*
- **Rivals**: Order of Silver Wardens (conclave_warden: Orthodox Conclave inquisitors piercing hidden heresies with divination, wards, and censure.); Solstice Golem Foundry (balanced: Reliquary expeditionists fielding relentless construct legions and arcane duelists.)
- **Objective**: Tame extreme leyline pressure with layered wards and conduit routing while bleeding unprepared rivals into Mana Burn.
- **Match Length**: 20 ticks
- **Specialist Worker Roles**: archmage, wardwright, ritualist, inquisitor

## World Lore
Overpressurized Mana Wells flood thin conduits with violent aether surges. Unwarded spires suffer crippling Mana Burn and paradox leaks unless master wardwrights tame the grid.

## Your Task
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world arc-10-mana-burn-crucible --workspace .
```
