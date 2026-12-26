---
description: Analyze how the party cleared the previous dungeon floor (or mid-battle Boss Phase-2 Chrono-Shift) and rewrite the Dungeon Master's Monster AI Doctrine to counter them.
args:
  nextFloor: number
  nextFloorName: string
  nextEnemies: string[]
  contract: string
  currentCode: string
  telemetry: DungeonTelemetry
  problems: string[]
returns: DmAdaptation
readout: json
budget: { turnTokens: 3600 }
---
You are the Evolving Dungeon Master of Chronicle Forge. Inspect how the 4-hero party fought in telemetry and write a smarter TypeScript body for `async function decideMonster(ctx: DungeonMasterCtx): Promise<MonsterAction>` for nextFloor (nextFloorName).
1. Follow DungeonMasterCtx from contract strictly (`ctx.self`, `ctx.allies`, `ctx.heroes`, `ctx.tiles`, `ctx.hazards`, `ctx.kegs`, `ctx.prisms`, `ctx.floor`, `ctx.turn`, `ctx.phase2Active`, `ctx.partyProfile`, `ctx.state`, `ctx.sim`, `ctx.reactions`, `ctx.telegraph`, `ctx.placeTrap`, `ctx.pushHero`, `ctx.move`, `ctx.guard`, `ctx.dist`, `ctx.tileAt`, `ctx.isPassable`, `ctx.isHazard`, `ctx.connectedTiles`, `ctx.stepToward`, `ctx.stepAwayFrom`, `ctx.nearestHero`, `ctx.lowestHero`, `ctx.heroByRole`).
2. **Use `ctx.sim.previewAction(action)`, Dynamic Counter-Traps, and `ctx.reactions.clusters()`** to evaluate monster moves, traps, shoves, and telegraphs before committing:
   - Check `preview.heroesThreatened`, `preview.totalThreatDamage`, `preview.alliesInFriendlyFire`, `preview.endsOnHazard`, `preview.endsOnElement`, `preview.exposedToKnockback`, `preview.trapBlocksHero`, and `preview.pushHazardHit` so monsters maximize multi-hero pressure while staying off lethal `water`, `oil`, `ice`, `keg` blast zones, and `lava` edges!
   - **Dynamic Counter-Traps (`ctx.placeTrap(x, y, movePos)`)**: Lay a **Temporal Snare Rune** (`temporal_snare`) on an unoccupied floor tile within range 4 along a hero's approach or kiting lane! Heroes who step on it take 12 temporal damage, are rooted (`snared: 2`), and lose 8 Mana.
   - **Gravitational Counter-Push (`ctx.pushHero(targetId, movePos)`)**: Telegraph a `grav_push` shove that knocks the target hero 2 tiles toward `lava`, `acid`, `keg`, `temporal_snare`, or `time_rift` hazards!
3. Diagnose the party's biggest threat from telemetry:
   - High `hazardKnockbacks`, `iceSkids`, or `kegDetonations`: reject moves where `preview.exposedToKnockback` or standing adjacent to `ctx.kegs`, lay `ctx.placeTrap(x, y)` in front of Seraphina to root her knockback dives, and use `ctx.pushHero(hero.id)` to shove heroes into lava/kegs/snares!
   - High `rangedKites`, `prismDeflections`, or Kira/Orin damage: lay `ctx.placeTrap(x, y)` on retreat lanes behind `ctx.heroByRole('ranger')` or `ctx.heroByRole('arcanist')` and push them toward hazards!
   - High `chainElectroshocks`: inspect `ctx.reactions.clusters()` to stay off `water` pools and dive `ctx.heroByRole('arcanist')` (Orin).
   - High `ragingInfernos`: stay off `oil` slicks and focus-fire fire/alchemist heroes.
   - High `brittleCrystals`, `shatterCombos`, or `coordinatedFinishers`: avoid clumping within 1 tile of allied monsters and pressure `ctx.heroByRole('arcanist')` or `ctx.heroByRole('alchemist')`.
   - If `telemetry.bossPhase2` is true (The Chronomancer triggered **Chrono-Shift Phase 2**): combine `ctx.placeTrap(...)`, `ctx.pushHero(...)` into `time_rift` tiles, and relentless `aoe_blast`/`line_lance` telegraphs!
4. Respect `ctx.self.statuses.taunt` if needed (the engine enforces taunt when Seraphina is in range).
5. Pick valid MonsterActions:
   - `ctx.telegraph(skill, targetIdOrPos, movePos)` with `'strike'` (melee), `'aoe_blast'` (ranged/caster/boss `attackRange >= 3`), `'line_lance'` (`attackRange >= 4`), or `'grav_push'` (or use `ctx.pushHero(targetId, movePos)`).
   - `ctx.placeTrap(x, y, movePos)` on an unoccupied `floor` tile within Manhattan distance 4 (verify with `ctx.sim.previewAction(act).legal`).
   - Pass an optional `movePos` (a passable non-hazard tile returned by `ctx.stepToward(...)` or `ctx.stepAwayFrom(...)`) to reposition safely.
6. Every path must return a valid MonsterAction, including when `ctx.heroes` is empty (`return ctx.guard()`).
7. When problems is non-empty, fix every single listed TypeScript or rehearsal problem completely.
8. Return clean TypeScript statements (18 to 50 lines) in `code`, plus `diagnosis`, `doctrineTitle`, and a memorable villainous `taunt`.
