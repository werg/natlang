import test from 'node:test'
import assert from 'node:assert/strict'
import * as engine from './dungeon-lords.mjs'
import { validateEngineFamily } from '../core/contract.mjs'
import { checkFactionDoctrine, runMatch } from '../core/harness.mjs'

const ALL_STYLES = ['weak_baseline', 'balanced', 'delver_rush', 'tactical_guild', 'overlord_attrition']

test('contract validation, metadata, and 12-world split & topology invariants', () => {
  assert.equal(engine.FAMILY_ID, 'dungeon-lords')
  assert.equal(engine.FAMILY_META.id, 'dungeon-lords')
  const errors = validateEngineFamily(engine)
  assert.deepEqual(errors, [], `Engine validation errors: ${errors.join('; ')}`)

  assert.equal(engine.WORLDS.length, 12)
  const splits = { train: 0, sanity: 0, holdout: 0 }
  for (let i = 0; i < engine.WORLDS.length; i++) {
    const w = engine.WORLDS[i]
    const prefix = `dng-${String(i + 1).padStart(2, '0')}-`
    assert.ok(w.id.startsWith(prefix), `Expected ${w.id} to start with ${prefix}`)
    assert.ok(w.split in splits, `Invalid split ${w.split} on ${w.id}`)
    splits[w.split]++

    const overlords = w.factions.filter((f) => f.role === 'overlord')
    const guilds = w.factions.filter((f) => f.role === 'guild')
    assert.equal(overlords.length, 1, `${w.id} must have exactly 1 overlord`)
    assert.ok(guilds.length >= 2 && guilds.length <= 3, `${w.id} must have 2-3 guilds`)

    // Verify graph size (12-18 chambers across 3 depth tiers) and full connectivity from r0
    const state = engine.createWorld(w, 101 + i)
    assert.ok(state.rooms.length >= 12 && state.rooms.length <= 18, `${w.id} room count ${state.rooms.length} out of 12..18`)
    const tiers = new Set(state.rooms.map((r) => r.tier))
    for (const t of [0, 1, 2, 3]) assert.ok(tiers.has(t), `${w.id} missing tier ${t}`)
    for (const r of state.rooms) {
      assert.ok(r.distFromEntrance < 99, `${w.id} room ${r.id} unreachable from entrance r0`)
    }
    assert.ok(state.roomsById[state.bossRoomId].kind === 'boss_lair')
    assert.ok(state.vaultRoomIds.length >= 1)
  }

  assert.deepEqual(splits, { train: 10, sanity: 1, holdout: 1 })
})

test('all 5 baseline styles type-check cleanly for both Guild and Overlord roles', () => {
  const world = engine.WORLDS[0]
  const overlord = world.factions.find((f) => f.role === 'overlord')
  const guild = world.factions.find((f) => f.role === 'guild')

  for (const style of ALL_STYLES) {
    for (const fac of [overlord, guild]) {
      const cb = engine.baselineCodebase(world, fac.id, style)
      assert.equal(typeof cb.doctrine, 'string')
      assert.ok(cb.directives && typeof cb.directives === 'object')
      assert.ok(cb.directives.vanguard && cb.directives.arcanist && cb.directives.trapmaster)
      assert.equal(typeof cb.strategy, 'string')

      const errs = checkFactionDoctrine(cb.doctrine)
      assert.deepEqual(errs, [], `Typecheck failed for ${fac.role}/${style}: ${errs.join('; ')}`)
    }
  }
})

test('strict asymmetric faction action legality', () => {
  const world = engine.WORLDS[0]
  const state = engine.createWorld(world, 7)
  const overlordId = state.overlordId
  const guildId = state.guildIds[0]
  const t1Room = state.roomsById.r0.neighbors[0]

  // Guild attempting Overlord-only actions must be 100% rejected
  const illegalGuild = engine.applyFactionActions(state, guildId, [
    { type: 'spawn_pack', to: t1Room, item: 'goblins' },
    { type: 'arm_trap', to: t1Room, item: 'fire' },
    { type: 'lock_gate', from: 'r0', to: t1Room },
    { type: 'empower_boss' },
    { type: 'cast_curse', to: t1Room },
    { type: 'unknown_action' },
  ])
  assert.equal(illegalGuild.applied, 0)
  assert.equal(illegalGuild.rejected, 6)

  // Overlord attempting Guild-only actions must be 100% rejected
  const illegalOverlord = engine.applyFactionActions(state, overlordId, [
    { type: 'advance', to: t1Room },
    { type: 'disarm_trap', target: t1Room },
    { type: 'fight' },
    { type: 'cast_heal' },
    { type: 'loot' },
    { type: 'sabotage_rival', target: guildId },
    { type: 'retreat' },
  ])
  assert.equal(illegalOverlord.applied, 0)
  assert.equal(illegalOverlord.rejected, 7)

  // Both factions can legally send diplomatic messages
  const msgGuild = engine.applyFactionActions(state, guildId, [{ type: 'message', target: overlordId, message: 'We are coming.' }])
  const msgOverlord = engine.applyFactionActions(state, overlordId, [{ type: 'message', target: guildId, message: 'Enter at your peril.' }])
  assert.equal(msgGuild.applied, 1)
  assert.equal(msgOverlord.applied, 1)
  assert.equal(state.factions[overlordId].mailbox.length, 1)
  assert.equal(state.factions[guildId].mailbox.length, 1)
})

test('strict bidirectional fog-of-war: guild exploration & rogue sensor jamming blinds overlord', () => {
  const world = engine.WORLDS[4] // dng-05-shadowveil-catacombs
  const state = engine.createWorld(world, 99)
  const guildId = state.guildIds[0]
  const overlordId = state.overlordId

  // Initially guild has only explored r0 and sees ONLY r0 + adjacent r0 neighbors
  const gObs0 = engine.observeFaction(state, guildId)
  const expectedVisible = new Set(['r0', ...state.roomsById.r0.neighbors])
  const actualVisible = new Set(gObs0.nodes.map((n) => n.id))
  assert.deepEqual(actualVisible, expectedVisible)
  assert.equal(gObs0.extra.bossKnown, false)
  assert.equal(gObs0.extra.bossRoomId, null)

  // Unexplored adjacent rooms must NOT leak chest, relicPresent, shrine, or kind
  for (const n of gObs0.nodes) {
    if (!n.explored) {
      assert.equal(n.kind, undefined)
      assert.equal(n.chest, undefined)
      assert.equal(n.relicPresent, undefined)
      assert.equal(n.shrine, undefined)
    }
  }

  // Deep monsters & Boss must NOT appear in guild's visibleEnemies from r0
  assert.equal(
    gObs0.visibleEnemies.some((e) => e.kind === 'boss'),
    false,
    'Boss must not be visible from Entrance r0',
  )

  // Move guild Rogue into a monster-free Tier 1 room
  const safeT1 = state.roomsById.r0.neighbors.find(
    (rid) => Object.values(state.monsters).every((m) => !m.alive || m.roomId !== rid),
  )
  assert.ok(safeT1, 'Expected at least one monster-free Tier 1 room adjacent to r0')
  const rogueId = `${guildId}_rogue`
  const moveRes = engine.applyFactionActions(state, guildId, [{ type: 'advance', actorId: rogueId, to: safeT1 }])
  assert.equal(moveRes.applied, 1)

  // Before jamming sensor: Overlord SEES Rogue in safeT1
  const ovObsBefore = engine.observeFaction(state, overlordId)
  assert.ok(
    ovObsBefore.visibleEnemies.some((e) => e.id === rogueId && e.roomId === safeT1),
    'Overlord should see hero when room sensor is online',
  )

  // Advance one tick so Rogue can act again and jam sensor via sabotage_rival(target: 'sensor')
  engine.stepWorld(state)
  const jamRes = engine.applyFactionActions(state, guildId, [{ type: 'sabotage_rival', actorId: rogueId, target: 'sensor' }])
  assert.equal(jamRes.applied, 1)

  // After jamming sensor: Overlord is BLIND to that room and CANNOT see Rogue!
  const ovObsAfter = engine.observeFaction(state, overlordId)
  const jammedNode = ovObsAfter.nodes.find((n) => n.id === safeT1)
  assert.equal(jammedNode.sensorOnline, false)
  assert.equal(jammedNode.blinded, true)
  assert.equal(jammedNode.visibleHeroCount, null)
  assert.equal(
    ovObsAfter.visibleEnemies.some((e) => e.id === rogueId),
    false,
    'Overlord must NOT see heroes inside a sensor-jammed monster-free room',
  )

  // Decoy chest secrecy: non-Rogue guild exploring a decoy vault sees kind='treasure' & confirmedDecoy=null
  const decoyId = state.decoyRoomIds[0]
  assert.ok(decoyId)
  const guild2 = state.guildIds[1]
  state.roomsById[decoyId].exploredBy[guild2] = true
  const g2Obs = engine.observeFaction(state, guild2)
  const dNode = g2Obs.nodes.find((n) => n.id === decoyId)
  assert.equal(dNode.kind, 'treasure')
  assert.equal(dNode.chest.decoyRevealed, false)
  assert.equal(dNode.chest.confirmedDecoy, null)
})

test('deep mechanics: decoy ambush vs rogue defuse, cleric revive, relic extraction, boss phases & co-op kill', () => {
  const world = engine.WORLDS[0]
  const state = engine.createWorld(world, 123)
  const g1 = state.guildIds[0]
  const g2 = state.guildIds[1]

  // 1. Decoy ambush when looted without Rogue spawns a Mimic and damages hero
  const decoyId = state.decoyRoomIds[0]
  const g1Tank = state.heroes[`${g1}_tank`]
  g1Tank.roomId = decoyId
  const beforeMonsters = Object.keys(state.monsters).length
  const decoyRes = engine.applyFactionActions(state, g1, [{ type: 'loot', actorId: g1Tank.id }])
  assert.equal(decoyRes.applied, 1)
  assert.ok(g1Tank.hp < g1Tank.maxHp, 'Reckless decoy loot should injure hero')
  assert.ok(Object.keys(state.monsters).length > beforeMonsters, 'Sprung decoy should spawn a Mimic')
  assert.equal(state.factions[state.overlordId].stats.decoysSprung, 1)

  // 2. Cleric revives downed ally in same room
  const g1Mage = state.heroes[`${g1}_mage`]
  const g1Cleric = state.heroes[`${g1}_cleric`]
  g1Mage.hp = 0
  g1Mage.alive = false
  g1Mage.roomId = 'r0'
  g1Cleric.roomId = 'r0'
  const revRes = engine.applyFactionActions(state, g1, [{ type: 'cast_heal', actorId: g1Cleric.id, target: g1Mage.id }])
  assert.equal(revRes.applied, 1)
  assert.equal(g1Mage.alive, true)
  assert.ok(g1Mage.hp > 0)

  // 3. Vault Relic claim & extraction at r0
  const vaultId = state.vaultRoomIds[0]
  const g2Rogue = state.heroes[`${g2}_rogue`]
  g2Rogue.roomId = vaultId
  const claimRes = engine.applyFactionActions(state, g2, [{ type: 'loot', actorId: g2Rogue.id }])
  assert.equal(claimRes.applied, 1)
  assert.ok(g2Rogue.carryingRelicId)
  // Step directly adjacent to r0 and retreat to r0 to extract
  engine.stepWorld(state)
  g2Rogue.roomId = state.roomsById.r0.neighbors[0]
  const extRes = engine.applyFactionActions(state, g2, [{ type: 'retreat', actorId: g2Rogue.id, to: 'r0' }])
  assert.equal(extRes.applied, 1)
  assert.equal(g2Rogue.roomId, 'r0')
  assert.equal(g2Rogue.carryingRelicId, null)
  assert.equal(state.factions[g2].extractedRelics.length, 1)

  // 4. Cooperative multi-phase Boss fight across both guilds
  const bossRoom = state.bossRoomId
  for (const h of Object.values(state.heroes)) {
    h.alive = true
    h.hp = h.maxHp
    h.roomId = bossRoom
    h.stunnedTicks = 0
  }
  let sawPhase2 = false
  let sawPhase3 = false
  for (let step = 0; step < 10 && state.boss.alive; step++) {
    engine.stepWorld(state)
    engine.applyFactionActions(state, g1, [{ type: 'fight', target: 'boss' }])
    engine.applyFactionActions(state, g2, [{ type: 'fight', target: 'boss' }])
    if (state.boss.phase >= 2) sawPhase2 = true
    if (state.boss.phase >= 3) sawPhase3 = true
  }
  assert.equal(state.boss.alive, false, 'Combined two guilds should slay the Boss')
  assert.ok(sawPhase2, 'Boss should transition through Phase 2')
  assert.ok(sawPhase3, 'Boss should transition through Phase 3')
  assert.ok((state.boss.damageByFaction[g1] || 0) > 0)
  assert.ok((state.boss.damageByFaction[g2] || 0) > 0)
})

test('determinism: identical world and seed produce identical match outcomes', async () => {
  const world = engine.WORLDS[10] // dng-11-citadel-trial
  const m1 = await runMatch(engine, world, { seed: 2026 })
  const m2 = await runMatch(engine, world, { seed: 2026 })
  assert.deepEqual(m1.standings, m2.standings)
  assert.equal(m1.winnerId, m2.winnerId)
  assert.equal(m1.ticksPlayed, m2.ticksPlayed)
  assert.deepEqual(m1.telemetry, m2.telemetry)
  assert.deepEqual(m1.timeline, m2.timeline)
})

test('all 12 worlds run cleanly end-to-end via runMatch with zero errors and active delegation', async () => {
  for (let i = 0; i < engine.WORLDS.length; i++) {
    const w = engine.WORLDS[i]
    const res = await runMatch(engine, w, { seed: 500 + i })
    assert.equal(res.worldId, w.id)
    assert.equal(res.family, 'dungeon-lords')
    assert.equal(res.standings.length, w.factions.length)
    assert.ok(res.winnerId, `${w.id} missing winnerId`)
    assert.ok(res.ticksPlayed > 0 && res.ticksPlayed <= w.maxTicks)

    for (const f of w.factions) {
      const tel = res.telemetry[f.id]
      assert.deepEqual(tel.typeErrors, [], `${w.id}/${f.id} had type errors`)
      assert.deepEqual(tel.runtimeErrors, [], `${w.id}/${f.id} had runtime errors: ${tel.runtimeErrors.join('; ')}`)
      assert.ok(tel.actionsApplied > 0, `${w.id}/${f.id} applied 0 actions`)
      assert.ok(tel.delegations > 0, `${w.id}/${f.id} made 0 worker delegations`)
    }
  }
})

test('strong doctrines decisively outperform weak_baseline for both Guilds and Overlords', async () => {
  // 1. Guild comparison: tactical_guild vs weak_baseline across 4 seeds on sanity & crypt worlds
  const guildWorld = engine.WORLDS[10] // dng-11-citadel-trial (tactical_guild vs weak_baseline)
  const strongGuildId = 'guild_vanguard'
  const weakGuildId = 'guild_scout'
  let strongGuildSum = 0
  let weakGuildSum = 0
  for (const seed of [11, 22, 33, 44]) {
    const res = await runMatch(engine, guildWorld, { seed })
    const sScore = res.standings.find((s) => s.factionId === strongGuildId).score
    const wScore = res.standings.find((s) => s.factionId === weakGuildId).score
    strongGuildSum += sScore
    weakGuildSum += wScore
  }
  assert.ok(
    strongGuildSum > weakGuildSum * 1.35,
    `Expected tactical_guild (${strongGuildSum.toFixed(1)}) to clearly beat weak_baseline guild (${weakGuildSum.toFixed(1)})`,
  )

  // 2. Overlord comparison: overlord_attrition vs weak_baseline against identical strong Guilds
  const ovWorld = engine.WORLDS[0] // dng-01-ironhold-crypt
  const ovId = ovWorld.factions.find((f) => f.role === 'overlord').id
  let strongOvSum = 0
  let weakOvSum = 0
  for (const seed of [17, 29, 41, 53]) {
    const strongRes = await runMatch(engine, ovWorld, {
      seed,
      codebases: { [ovId]: engine.baselineCodebase(ovWorld, ovId, 'overlord_attrition') },
    })
    const weakRes = await runMatch(engine, ovWorld, {
      seed,
      codebases: { [ovId]: engine.baselineCodebase(ovWorld, ovId, 'weak_baseline') },
    })
    strongOvSum += strongRes.standings.find((s) => s.factionId === ovId).score
    weakOvSum += weakRes.standings.find((s) => s.factionId === ovId).score
  }
  assert.ok(
    strongOvSum > weakOvSum * 1.15,
    `Expected overlord_attrition (${strongOvSum.toFixed(1)}) to clearly beat weak_baseline overlord (${weakOvSum.toFixed(1)})`,
  )
})

test('emergent world events (blood moon, vault collapse shortcuts, bounty), morale, secret agendas, and synergy combos', () => {
  const world = engine.WORLDS[0]
  const state = engine.createWorld(world, 321)
  const ovId = state.overlordId
  const g1 = state.guildIds[0]
  const g2 = state.guildIds[1]

  // 1. Private secret agendas & morale exposed for both Overlord and Guilds
  const obsOv = engine.observeFaction(state, ovId)
  const obsG1 = engine.observeFaction(state, g1)
  const obsG2 = engine.observeFaction(state, g2)
  assert.ok(obsOv.extra.secretAgenda && typeof obsOv.extra.secretAgenda.id === 'string')
  assert.ok(obsG1.extra.secretAgenda && typeof obsG1.extra.secretAgenda.id === 'string')
  assert.ok(obsG2.extra.secretAgenda && typeof obsG2.extra.secretAgenda.id === 'string')
  assert.ok(obsOv.extra.morale >= 0 && obsOv.extra.morale <= 100)
  assert.ok(obsG1.extra.morale >= 0 && obsG1.extra.morale <= 100)

  // 2. Guild same-tick Synergy Combo: disarm_trap + loot in same room!
  const roomWithChest = state.rooms.find((r) => r.chest && !r.chest.isDecoy && !r.chest.looted)
  assert.ok(roomWithChest)
  roomWithChest.trap = { element: 'fire', damage: 12, armed: true, triggeredCount: 0 }
  const rogue = state.heroes[`${g1}_rogue`]
  const tank = state.heroes[`${g1}_tank`]
  rogue.roomId = roomWithChest.id
  tank.roomId = roomWithChest.id
  const goldBefore = state.factions[g1].gold
  const gCombo = engine.applyFactionActions(state, g1, [
    { type: 'disarm_trap', actorId: rogue.id, target: roomWithChest.id },
    { type: 'loot', actorId: tank.id, target: 'chest' },
  ])
  assert.equal(gCombo.applied, 2)
  assert.ok(gCombo.events.some((e) => e.type === 'synergy_combo' && e.combo === 'disarm_loot'))
  assert.ok(state.factions[g1].gold >= goldBefore + roomWithChest.chest.gold + 24)

  // Overlord same-tick Synergy Combo: arm_trap + spawn_pack in same room!
  const t2Room = state.rooms.find((r) => r.tier === 2 && (!r.trap || !r.trap.armed))
  assert.ok(t2Room)
  state.factions[ovId].mana = 90
  const ovCombo = engine.applyFactionActions(state, ovId, [
    { type: 'arm_trap', to: t2Room.id, item: 'frost' },
    { type: 'spawn_pack', to: t2Room.id, item: 'skeletons' },
  ])
  assert.equal(ovCombo.applied, 2)
  assert.ok(ovCombo.events.some((e) => e.type === 'synergy_combo' && e.combo === 'killbox_fortify_spawn'))

  const stepRes = engine.stepWorld(state)
  assert.ok(stepRes.tickEvents.some((e) => e.type === 'synergy_combo' && e.combo === 'disarm_loot'))
  assert.ok(stepRes.tickEvents.some((e) => e.type === 'synergy_combo' && e.combo === 'killbox_fortify_spawn'))

  // 3. Complete secret agenda and verify completion & morale boost
  state.factions[g1].stats.chestsLooted = 5
  state.factions[g1].stats.trapsDisarmed = 5
  state.factions[g1].stats.bossDamage = 80
  state.factions[g1].stats.monstersKilled = 5
  const agStep = engine.stepWorld(state)
  assert.equal(state.factions[g1].secretAgenda.completed, true)
  assert.ok(agStep.tickEvents.some((e) => e.type === 'secret_agenda_completed' && e.factionId === g1))

  // 4. Cascading Emergent World Events including Ancient Vault Collapse preserving symmetric graph!
  const stE = engine.createWorld(world, 654)
  // Force all 3 events into schedule so we verify every single event kind cleanly
  stE.worldEventSchedule = [
    { triggerTick: 2, kind: 'blood_moon' },
    { triggerTick: 6, kind: 'ancient_vault_collapse' },
    { triggerTick: 10, kind: 'rival_bounty_contract' },
  ]
  const seenKinds = new Set()
  let edgesBeforeCollapse = stE.rooms.reduce((s, r) => s + r.neighbors.length, 0)
  for (let t = 0; t < 15; t++) {
    const { tickEvents, done } = engine.stepWorld(stE)
    const obsE = engine.observeFaction(stE, ovId)
    if (obsE.extra.worldEvent) seenKinds.add(obsE.extra.worldEvent.kind)
    for (const ev of tickEvents) {
      if (ev.type === 'world_event_started') seenKinds.add(ev.kind)
    }
    if (done) break
  }
  assert.deepEqual([...seenKinds].sort(), ['ancient_vault_collapse', 'blood_moon', 'rival_bounty_contract'])
  const edgesAfterCollapse = stE.rooms.reduce((s, r) => s + r.neighbors.length, 0)
  assert.ok(edgesAfterCollapse > edgesBeforeCollapse, 'Ancient Vault Collapse should open new shortcut edges')
  // Verify graph remains symmetric after shortcut creation
  for (const r of stE.rooms) {
    for (const nb of r.neighbors) {
      assert.ok(stE.roomsById[nb].neighbors.includes(r.id), `Asymmetric edge ${r.id}-${nb} after vault collapse`)
    }
  }
})

test('tacticalSim Coding API exposes asymmetric minimax / EHP-vs-DPS parameters with strict bidirectional fog-of-war', () => {
  const world = engine.WORLDS[4] // dng-05-shadowveil-catacombs
  const state = engine.createWorld(world, 412)
  const ovId = state.overlordId
  const g1 = state.guildIds[0]

  // 1. Overlord tacticalSim: chokepointCentrality, partyDps, partyEhp, roomTrapDamage, bossPhaseThresholds
  const ovObs0 = engine.observeFaction(state, ovId)
  const ovSim0 = ovObs0.extra.tacticalSim
  assert.equal(ovSim0.role, 'overlord')
  assert.equal(typeof ovSim0.partyDps, 'number')
  assert.equal(typeof ovSim0.partyEhp, 'number')
  assert.ok(ovSim0.bossPhaseThresholds && ovSim0.bossPhaseThresholds.phase2HpRatio === 0.6 && ovSim0.bossPhaseThresholds.phase3HpRatio === 0.25)
  assert.equal(Object.keys(ovSim0.chokepointCentrality).length, state.rooms.length)
  assert.equal(Object.keys(ovSim0.roomTrapDamage).length, state.rooms.length)
  for (const c of Object.values(ovSim0.chokepointCentrality)) {
    assert.ok(c.centrality >= 0 && c.centrality <= 1)
    assert.equal(typeof c.killboxScore, 'number')
  }

  // Bidirectional fog-of-war check: move Rogue into monster-free room and jam sensor -> Overlord partyDps/Ehp in that room must vanish!
  const safeT1 = state.roomsById.r0.neighbors.find((rid) => Object.values(state.monsters).every((m) => !m.alive || m.roomId !== rid))
  assert.ok(safeT1)
  const rogueId = `${g1}_rogue`
  engine.applyFactionActions(state, g1, [{ type: 'advance', actorId: rogueId, to: safeT1 }])
  const ovBeforeJam = engine.observeFaction(state, ovId).extra.tacticalSim
  assert.ok((ovBeforeJam.partyDpsByRoom[safeT1] || 0) > 0, 'Overlord should estimate hero DPS when sensor is online')
  engine.stepWorld(state)
  engine.applyFactionActions(state, g1, [{ type: 'sabotage_rival', actorId: rogueId, target: 'sensor' }])
  const ovAfterJam = engine.observeFaction(state, ovId).extra.tacticalSim
  assert.equal(ovAfterJam.partyDpsByRoom[safeT1], undefined, 'Sensor-jammed hero DPS must NOT leak to Overlord tacticalSim')
  assert.equal(ovAfterJam.partyEhpByRoom[safeT1], undefined, 'Sensor-jammed hero EHP must NOT leak to Overlord tacticalSim')

  // 2. Guild tacticalSim: partyDps, partyEhp, expectedLootPerHpLoss, escapePathLength, bossPhaseThresholds (fog-respecting)
  const gObs = engine.observeFaction(state, g1)
  const gSim = gObs.extra.tacticalSim
  assert.equal(gSim.role, 'guild')
  assert.ok(gSim.partyDps > 0 && gSim.partyEhp > 0)
  assert.equal(gSim.escapePathLength.r0, 0)
  assert.equal(gSim.escapePathLength[safeT1], 1)
  assert.equal(gSim.bossPhaseThresholds.known, false, 'Unexplored Boss must stay hidden in Guild tacticalSim')
  assert.equal(gSim.bossPhaseThresholds.hpUntilNextPhase, null)
  assert.ok(Object.keys(gSim.expectedLootPerHpLoss).length === gObs.nodes.length)
  assert.equal(gSim.expectedLootPerHpLoss[state.bossRoomId], undefined, 'Unexplored deep Boss room must NOT leak into Guild expectedLootPerHpLoss')

  // 3. Strong baseline doctrines reference tacticalSim APIs and typecheck cleanly
  const guildCb = engine.baselineCodebase(world, g1, 'tactical_guild')
  const ovCb = engine.baselineCodebase(world, ovId, 'overlord_attrition')
  assert.ok(guildCb.doctrine.includes('tacticalSim'))
  assert.ok(guildCb.doctrine.includes('expectedLootPerHpLoss'))
  assert.ok(guildCb.doctrine.includes('escapePathLength'))
  assert.ok(ovCb.doctrine.includes('tacticalSim'))
  assert.ok(ovCb.doctrine.includes('chokepointCentrality'))
  assert.deepEqual(checkFactionDoctrine(guildCb.doctrine), [])
  assert.deepEqual(checkFactionDoctrine(ovCb.doctrine), [])
})
