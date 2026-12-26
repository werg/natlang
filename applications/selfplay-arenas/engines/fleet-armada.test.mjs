import test from 'node:test'
import assert from 'node:assert/strict'
import * as fleetArmada from './fleet-armada.mjs'
import { validateEngineFamily } from '../core/contract.mjs'
import { checkFactionDoctrine, runMatch } from '../core/harness.mjs'

function computeTotalFuel(state) {
  let total = 0
  for (const f of Object.values(state.factions)) total += f.resources.fuel
  for (const s of Object.values(state.sectors)) total += s.fuelReserve
  for (const u of Object.values(state.ships)) {
    if (u.alive) total += u.fuel + u.cargoFuel
  }
  return total
}

function assertFuelConserved(state, label = '') {
  const actual = computeTotalFuel(state)
  const L = state.fuelLedger
  const expected = L.initialTotal + L.refined - L.burnedJump - L.burnedCombat - L.spentBuild - L.lostOnDestruction
  assert.equal(actual, expected, `Fuel conservation violated${label ? ` (${label})` : ''}: actual=${actual} expected=${expected}`)
}

test('contract validation, world splits, graph connectivity & doctrine typechecks', () => {
  const errors = validateEngineFamily(fleetArmada)
  assert.deepEqual(errors, [], `Contract errors: ${errors.join('; ')}`)
  assert.equal(fleetArmada.FAMILY_ID, 'fleet-armada')
  assert.equal(fleetArmada.WORLDS.length, 12)

  // Check world IDs flt-01-... to flt-12-... and splits (10 train, 1 sanity, 1 holdout)
  const splits = { train: 0, sanity: 0, holdout: 0 }
  fleetArmada.WORLDS.forEach((w, idx) => {
    const prefix = `flt-${String(idx + 1).padStart(2, '0')}-`
    assert.ok(w.id.startsWith(prefix), `World ${w.id} should start with ${prefix}`)
    assert.ok(w.split in splits, `World ${w.id} has invalid split ${w.split}`)
    splits[w.split]++

    // Sector count 14-22 and full bidirectional graph connectivity
    assert.ok(
      w.sectors.length >= 14 && w.sectors.length <= 22,
      `World ${w.id} has ${w.sectors.length} sectors (expected 14-22)`,
    )
    const byId = new Map(w.sectors.map((s) => [s.id, s]))
    const visited = new Set([w.sectors[0].id])
    const queue = [w.sectors[0].id]
    while (queue.length) {
      const cur = queue.shift()
      for (const nb of byId.get(cur).neighbors) {
        assert.ok(byId.get(nb).neighbors.includes(cur), `Edge ${cur}-${nb} not bidirectional in ${w.id}`)
        if (!visited.has(nb)) {
          visited.add(nb)
          queue.push(nb)
        }
      }
    }
    assert.equal(visited.size, w.sectors.length, `World ${w.id} sector graph is disconnected`)
  })

  assert.deepEqual(splits, { train: 10, sanity: 1, holdout: 1 })

  // All 5 required baseline styles must typecheck cleanly against FactionCtx
  const styles = ['weak_baseline', 'balanced', 'wolfpack', 'carrier_doctrine', 'ew_ambush']
  const sampleWorld = fleetArmada.WORLDS[0]
  for (const style of styles) {
    const cb = fleetArmada.baselineCodebase(sampleWorld, sampleWorld.factions[0].id, style)
    assert.equal(typeof cb.doctrine, 'string')
    assert.equal(typeof cb.strategy, 'string')
    assert.ok(cb.directives.tactical_ops && cb.directives.ew_officer && cb.directives.logistics)
    const tsErrors = checkFactionDoctrine(cb.doctrine)
    assert.deepEqual(tsErrors, [], `TypeScript errors in style=${style}: ${tsErrors.join('; ')}`)
  }
})

test('strict fog-of-war, nebula stealth, active ping_radar reveal & directional jam cones', () => {
  const world = fleetArmada.WORLDS[0] // flt-01-helios-choke
  const state = fleetArmada.createWorld(world, 101)

  // At start, Solaris ships (s01-s04) and Vesper ships (s11-s14) are far apart -> strict fog-of-war!
  const solObs0 = fleetArmada.observeFaction(state, 'solaris')
  const vesObs0 = fleetArmada.observeFaction(state, 'vesper')
  assert.equal(solObs0.visibleEnemies.length, 0, 'Distant enemy ships must be strictly hidden by fog-of-war')
  assert.equal(vesObs0.visibleEnemies.length, 0, 'Distant enemy ships must be strictly hidden by fog-of-war')

  // Move Vesper stealth corvette into Drift Nebula North (s04), same sector as Solaris stealth corvette, and move Solaris frigate to s04
  const solFrig = Object.values(state.ships).find((u) => u.factionId === 'solaris' && u.shipClass === 'frigate')
  const vesCorv = Object.values(state.ships).find((u) => u.factionId === 'vesper' && u.shipClass === 'stealth_corvette')
  const vesCruiser = Object.values(state.ships).find((u) => u.factionId === 'vesper' && u.shipClass === 'cruiser')
  solFrig.sectorId = 's04' // nebula
  vesCorv.sectorId = 's04' // same nebula, running silent!
  vesCorv.silent = true
  vesCruiser.sectorId = 's07' // 1 hop away from s04

  // Silent stealth corvette in same nebula MUST remain invisible until pinged!
  const beforePing = fleetArmada.observeFaction(state, 'solaris')
  assert.equal(
    beforePing.visibleEnemies.some((e) => e.id === vesCorv.id),
    false,
    'Silent stealth corvette in nebula must remain invisible without active radar ping',
  )

  // Attempting to engage an undetected enemy must be rejected!
  const blindShot = fleetArmada.applyFactionActions(state, 'solaris', [
    { type: 'engage', actorId: solFrig.id, target: vesCorv.id },
  ])
  assert.equal(blindShot.rejected, 1, 'Engaging undetected enemy must be rejected')

  // Active ping_radar unmasks the stealth corvette AND spikes the pinging frigate's signature!
  const pingRes = fleetArmada.applyFactionActions(state, 'solaris', [
    { type: 'ping_radar', actorId: solFrig.id, target: 's04' },
  ])
  assert.equal(pingRes.applied, 1)
  const afterPing = fleetArmada.observeFaction(state, 'solaris')
  assert.equal(
    afterPing.visibleEnemies.some((e) => e.id === vesCorv.id && e.revealedByPing),
    true,
    'Active ping_radar must unmask silent stealth corvette in nebula',
  )
  assert.equal(solFrig.pingingTicks, 2, 'Active ping must spike pingingTicks on the pinging ship')

  // Now test directional jamming cone: Vesper cruiser jams s07 from s10, hiding a frigate in s07 from a Solaris ship at s05
  const state2 = fleetArmada.createWorld(world, 202)
  const sFrig = Object.values(state2.ships).find((u) => u.factionId === 'solaris' && u.shipClass === 'frigate')
  const vFrig = Object.values(state2.ships).find((u) => u.factionId === 'vesper' && u.shipClass === 'frigate')
  const vCruiser = Object.values(state2.ships).find((u) => u.factionId === 'vesper' && u.shipClass === 'cruiser')
  sFrig.sectorId = 's05' // 1 hop from s07 (sensorPower = 4)
  vFrig.sectorId = 's07' // emission = 2 -> 4 + 2 = 6 >= 4 (normally visible)
  vCruiser.sectorId = 's10' // adjacent to s07

  assert.equal(
    fleetArmada.observeFaction(state2, 'solaris').visibleEnemies.some((e) => e.id === vFrig.id),
    true,
    'Unjammed enemy frigate 1 hop away should be visible',
  )
  const jamRes = fleetArmada.applyFactionActions(state2, 'vesper', [
    { type: 'jam', actorId: vCruiser.id, target: 's07' },
  ])
  assert.equal(jamRes.applied, 1)
  assert.equal(
    fleetArmada.observeFaction(state2, 'solaris').visibleEnemies.some((e) => e.id === vFrig.id),
    false,
    'Directional jamming cone (strength 4) on s07 must blind Solaris passive sensors on vFrig',
  )
})

test('exact fuel conservation invariant across jumps, refueling, convoys, shipbuilding & combat', () => {
  const world = fleetArmada.WORLDS[2] // flt-03-iron-convoy-run
  const state = fleetArmada.createWorld(world, 303)
  assertFuelConserved(state, 'initial')

  // Verify adrift ship cannot jump
  const merCruiser = Object.values(state.ships).find((u) => u.factionId === 'meridian' && u.shipClass === 'cruiser')
  const drained = merCruiser.fuel
  merCruiser.fuel = 0
  state.fuelLedger.initialTotal -= drained
  const dryJump = fleetArmada.applyFactionActions(state, 'meridian', [
    { type: 'jump', actorId: merCruiser.id, to: state.sectors[merCruiser.sectorId].neighbors[0] },
  ])
  assert.equal(dryJump.rejected, 1, 'Adrift ship (0 fuel) must not be allowed to jump')
  assertFuelConserved(state, 'after rejected dry jump')

  // Verify escorted convoy delivery awards escorted VP (+28) and preserves exact fuel conservation
  const merTanker = Object.values(state.ships).find((u) => u.factionId === 'meridian' && u.shipClass === 'tanker')
  const merFrig = Object.values(state.ships).find((u) => u.factionId === 'meridian' && u.shipClass === 'frigate')
  merTanker.sectorId = 'm11' // Fortress Drydock (convoyDest owned by meridian, loaded at m02!)
  merFrig.sectorId = 'm11'
  fleetArmada.applyFactionActions(state, 'meridian', [
    { type: 'escort', actorId: merFrig.id, target: merTanker.id },
    { type: 'refuel', actorId: merTanker.id },
  ])
  assert.equal(state.factions.meridian.stats.convoysDelivered, 1, 'Tanker delivery at shipyard must score convoy')
  assert.equal(state.factions.meridian.stats.convoyVp, 28, 'Escorted convoy delivery must award 28 VP')
  assertFuelConserved(state, 'after escorted convoy delivery')

  // Run 18 real ticks of simulation exercising jumps, refuels, pings, jams, stealth, shipbuilding, and combat
  const s2 = fleetArmada.createWorld(world, 304)
  assertFuelConserved(s2, 's2 initial')

  const fids = world.factions.map((f) => f.id)
  for (let t = 0; t < 18; t++) {
    for (const fid of fids) {
      const obs = fleetArmada.observeFaction(s2, fid)
      const acts = []
      const yard = obs.nodes.find((n) => n.type === 'shipyard' && n.owner === fid && n.buildCooldown === 0)
      if (yard && obs.resources.alloys >= 50 && obs.resources.fuel >= 15) {
        acts.push({ type: 'build_ship', target: yard.id, item: 'frigate' })
      }
      for (const u of obs.units.slice(0, 5)) {
        const cur = obs.nodes.find((n) => n.id === u.sectorId)
        if (u.shipClass === 'tanker') {
          const lowBuddy = obs.units.find((o) => o.id !== u.id && o.sectorId === u.sectorId && o.fuel < o.maxFuel)
          if (lowBuddy && u.cargoFuel > 0) acts.push({ type: 'refuel', actorId: u.id, target: lowBuddy.id })
          else if (cur.type === 'fuel_depot') acts.push({ type: 'refuel', actorId: u.id })
          else acts.push({ type: 'jump', actorId: u.id, to: cur.neighbors[t % cur.neighbors.length] })
        } else if (obs.visibleEnemies.length > 0 && obs.visibleEnemies[0].sectorId === u.sectorId) {
          acts.push({ type: 'engage', actorId: u.id, target: obs.visibleEnemies[0].id })
        } else if (t % 4 === 0 && u.shipClass === 'frigate') {
          acts.push({ type: 'ping_radar', actorId: u.id, target: u.sectorId })
        } else if (t % 4 === 1 && u.shipClass === 'cruiser') {
          acts.push({ type: 'jam', actorId: u.id, target: cur.neighbors[0] })
        } else if (t % 4 === 2 && u.shipClass === 'stealth_corvette') {
          acts.push({ type: 'stealth', actorId: u.id, meta: { enable: true } })
        } else {
          acts.push({ type: 'jump', actorId: u.id, to: cur.neighbors[t % cur.neighbors.length] })
        }
      }
      fleetArmada.applyFactionActions(s2, fid, acts)
      assertFuelConserved(s2, `tick ${t} after ${fid} actions`)
    }
    fleetArmada.stepWorld(s2)
    assertFuelConserved(s2, `tick ${t} after stepWorld`)
  }
  assert.ok(s2.fuelLedger.burnedJump > 0, 'Expected jump fuel consumption')
  assert.ok(s2.fuelLedger.refined > 0, 'Expected depot fuel refinement')
})

test('escort point-defense, repair, build_ship, convoy delivery & coalition diplomacy mechanics', () => {
  const world = fleetArmada.WORLDS[3] // flt-04-triad-relay-war (3 factions)
  const state = fleetArmada.createWorld(world, 404)

  // 1. Coalition formation via mutual messages
  fleetArmada.applyFactionActions(state, 'kestrel', [
    { type: 'message', target: 'orion', message: 'Forming coalition pact against Zephyr', meta: { kind: 'coalition_offer' } },
  ])
  const res2 = fleetArmada.applyFactionActions(state, 'orion', [
    { type: 'message', target: 'kestrel', message: 'Accepted coalition intel share', meta: { kind: 'intel_share' } },
  ])
  assert.ok(res2.events.some((e) => e.type === 'coalition_formed'), 'Mutual coalition offers must form a coalition')
  const kObs = fleetArmada.observeFaction(state, 'kestrel')
  assert.ok(kObs.extra.coalitionAllies.includes('orion'))
  assert.ok(kObs.visibleAllies.length > 0, 'Coalition partner ships must appear in visibleAllies')

  // 2. Escort point-defense + counter-fire
  const orionCarrier = Object.values(state.ships).find((u) => u.factionId === 'orion' && u.shipClass === 'carrier')
  const orionFrig = Object.values(state.ships).find((u) => u.factionId === 'orion' && u.shipClass === 'frigate')
  const zephyrCruiser = Object.values(state.ships).find((u) => u.factionId === 'zephyr' && u.shipClass === 'cruiser')
  orionFrig.sectorId = orionCarrier.sectorId
  zephyrCruiser.sectorId = orionCarrier.sectorId

  const escRes = fleetArmada.applyFactionActions(state, 'orion', [
    { type: 'escort', actorId: orionFrig.id, target: orionCarrier.id },
  ])
  assert.equal(escRes.applied, 1)
  const zephyrHpBefore = zephyrCruiser.hp
  fleetArmada.applyFactionActions(state, 'zephyr', [
    { type: 'engage', actorId: zephyrCruiser.id, target: orionCarrier.id },
  ])
  assert.ok(zephyrCruiser.hp < zephyrHpBefore, 'Escort frigate must deal counter-battery damage to attacker')
  fleetArmada.stepWorld(state)
  assert.ok(state.factions.orion.stats.torpedoesIntercepted > 0, 'Escort + Carrier PD must intercept incoming torpedoes')

  // 3. Repair at owned shipyard & build_ship
  const hpBeforeRepair = orionCarrier.hp
  assert.ok(hpBeforeRepair < orionCarrier.maxHp)
  const repRes = fleetArmada.applyFactionActions(state, 'orion', [
    { type: 'repair', actorId: orionCarrier.id },
    { type: 'build_ship', target: 't07', item: 'stealth_corvette' },
  ])
  // Note: t07 has enemy zephyrCruiser so build_ship is rejected while contested, repair succeeds!
  assert.equal(repRes.applied, 1)
  assert.ok(orionCarrier.hp > hpBeforeRepair, 'Carrier must heal at owned shipyard')
  zephyrCruiser.sectorId = 't13' // move enemy away
  const buildRes = fleetArmada.applyFactionActions(state, 'orion', [
    { type: 'build_ship', target: 't07', item: 'stealth_corvette' },
  ])
  assert.equal(buildRes.applied, 1, 'build_ship must succeed at uncontested owned shipyard')
  assertFuelConserved(state, 'after coalition/combat/repair/build')
})

test('determinism: identical seeds yield identical match results', async () => {
  const world = fleetArmada.WORLDS[0]
  const m1 = await runMatch(fleetArmada, world, { seed: 777 })
  const m2 = await runMatch(fleetArmada, world, { seed: 777 })
  assert.deepEqual(m1.standings, m2.standings)
  assert.equal(m1.winnerId, m2.winnerId)
  assert.equal(m1.ticksPlayed, m2.ticksPlayed)
  assert.deepEqual(m1.telemetry, m2.telemetry)
  assert.deepEqual(m1.timeline, m2.timeline)
})

test('all 12 worlds run cleanly end-to-end via runMatch with zero errors', async () => {
  for (let i = 0; i < fleetArmada.WORLDS.length; i++) {
    const world = fleetArmada.WORLDS[i]
    const result = await runMatch(fleetArmada, world, { seed: 1000 + i * 17 })
    assert.equal(result.worldId, world.id)
    assert.equal(result.family, 'fleet-armada')
    assert.equal(result.standings.length, world.factions.length)
    assert.ok(result.winnerId, `Expected a winner in ${world.id}`)
    assert.ok(result.ticksPlayed > 0)

    for (const f of world.factions) {
      const tel = result.telemetry[f.id]
      assert.deepEqual(tel.typeErrors, [], `${world.id}/${f.id} typeErrors: ${tel.typeErrors.join('; ')}`)
      assert.deepEqual(tel.runtimeErrors, [], `${world.id}/${f.id} runtimeErrors: ${tel.runtimeErrors.join('; ')}`)
      assert.ok(tel.delegations > 0, `${world.id}/${f.id} must delegate to weaker workers`)
      assert.ok(tel.actionsApplied > 0, `${world.id}/${f.id} must apply valid actions`)
    }
  }
})

test('strong doctrines decisively outperform weak_baseline across worlds', async () => {
  const matchups = [
    { world: fleetArmada.WORLDS[0], strongStyle: 'balanced', seed: 501 },
    { world: fleetArmada.WORLDS[1], strongStyle: 'ew_ambush', seed: 502 },
    { world: fleetArmada.WORLDS[2], strongStyle: 'carrier_doctrine', seed: 503 },
    { world: fleetArmada.WORLDS[4], strongStyle: 'wolfpack', seed: 504 },
    { world: fleetArmada.WORLDS[5], strongStyle: 'balanced', seed: 505 },
    { world: fleetArmada.WORLDS[9], strongStyle: 'carrier_doctrine', seed: 506 },
  ]

  let strongWins = 0
  let totalStrongScore = 0
  let totalWeakScore = 0

  for (const { world, strongStyle, seed } of matchups) {
    const [fStrong, fWeak] = world.factions
    const res = await runMatch(fleetArmada, world, {
      seed,
      codebases: {
        [fStrong.id]: fleetArmada.baselineCodebase(world, fStrong.id, strongStyle),
        [fWeak.id]: fleetArmada.baselineCodebase(world, fWeak.id, 'weak_baseline'),
      },
    })
    const sStrong = res.standings.find((s) => s.factionId === fStrong.id).score
    const sWeak = res.standings.find((s) => s.factionId === fWeak.id).score
    totalStrongScore += sStrong
    totalWeakScore += sWeak
    if (res.winnerId === fStrong.id) strongWins++
  }

  assert.ok(
    strongWins >= 5,
    `Strong doctrines should win at least 5/6 matchups vs weak_baseline (won ${strongWins}/6; strongAvg=${(totalStrongScore / matchups.length).toFixed(1)}, weakAvg=${(totalWeakScore / matchups.length).toFixed(1)})`,
  )
  assert.ok(
    totalStrongScore > totalWeakScore * 1.25,
    `Strong doctrines should score >25% higher than weak_baseline (strong=${totalStrongScore.toFixed(1)}, weak=${totalWeakScore.toFixed(1)})`,
  )
})

test('emergent orbital crises (EMP blackout & dreadnought salvage), trust/grudges, secret objectives & fleet upgrades', () => {
  const world = fleetArmada.WORLDS[3] // flt-04-triad-relay-war (3 factions)
  const state = fleetArmada.createWorld(world, 515)
  assertFuelConserved(state, 'initial')

  // 1. Strictly private Secret Objectives per faction
  const kObs = fleetArmada.observeFaction(state, 'kestrel')
  const oObs = fleetArmada.observeFaction(state, 'orion')
  assert.ok(kObs.extra.secretObjective && kObs.extra.secretObjective.id)
  assert.ok(oObs.extra.secretObjective && oObs.extra.secretObjective.id)
  assert.equal(kObs.extra.secretObjective.bonusPoints, 38)
  assert.notEqual(kObs.extra.secretObjective.id, oObs.extra.secretObjective.id)

  // 2. Trust & Grudge Web: coalition builds trust, betrayal plunges victim into blood grudge + combat bonus
  fleetArmada.applyFactionActions(state, 'kestrel', [
    { type: 'message', target: 'orion', message: 'Coalition pact', meta: { kind: 'coalition_offer' } },
  ])
  fleetArmada.applyFactionActions(state, 'orion', [
    { type: 'message', target: 'kestrel', message: 'Accepted intel share', meta: { kind: 'intel_share' } },
  ])
  assert.ok(fleetArmada.observeFaction(state, 'kestrel').extra.trust.orion.score >= 20)
  for (let i = 0; i < 2; i++) fleetArmada.stepWorld(state)
  assert.ok(fleetArmada.observeFaction(state, 'kestrel').extra.trust.orion.score >= 25)
  assert.equal(fleetArmada.observeFaction(state, 'kestrel').extra.trust.orion.coalitionIntelBonus, true)

  // Kestrel betrays Orion by engaging an Orion ship
  const kCruiser = Object.values(state.ships).find((u) => u.factionId === 'kestrel' && u.shipClass === 'cruiser')
  const oFrig = Object.values(state.ships).find((u) => u.factionId === 'orion' && u.shipClass === 'frigate')
  kCruiser.sectorId = oFrig.sectorId
  const zTrustBefore = fleetArmada.observeFaction(state, 'zephyr').extra.trust.kestrel.score
  fleetArmada.applyFactionActions(state, 'kestrel', [{ type: 'engage', actorId: kCruiser.id, target: oFrig.id }])
  const oAfterBetray = fleetArmada.observeFaction(state, 'orion')
  assert.ok(oAfterBetray.extra.trust.kestrel.score <= -25)
  assert.ok(oAfterBetray.extra.trust.kestrel.grudgeCombatBonus > 0)
  assert.ok(fleetArmada.observeFaction(state, 'zephyr').extra.trust.kestrel.score < zTrustBefore)
  assertFuelConserved(state, 'after coalition betrayal')

  // 3. Fleet doctrine upgrades (`reinforced_hulls` immediately adds +15 maxHp & hp and preserves fuel conservation)
  const hpBefore = oFrig.hp
  const maxHpBefore = oFrig.maxHp
  state.factions.orion.resources.alloys = 100
  state.factions.orion.resources.intel = 20
  const upgRes = fleetArmada.applyFactionActions(state, 'orion', [
    { type: 'upgrade_fleet', item: 'reinforced_hulls' },
    { type: 'upgrade_fleet', item: 'bogus_upgrade' },
  ])
  assert.equal(upgRes.applied, 1)
  assert.equal(upgRes.rejected, 1)
  assert.equal(oFrig.maxHp, maxHpBefore + 15)
  assert.equal(oFrig.hp, hpBefore + 15)
  assert.equal(fleetArmada.observeFaction(state, 'orion').extra.fleetUpgrades.reinforced_hulls, 1)
  assertFuelConserved(state, 'after upgrade_fleet')

  // 4. Solar EMP Blackout blinds passive sensors while active ping_radar still unmasks enemies!
  const empState = fleetArmada.createWorld(fleetArmada.WORLDS[0], 616)
  empState.crisisPlanIndex = 0 // Solar EMP Blackout
  while (empState.tick < empState.crisisTriggerTick) fleetArmada.stepWorld(empState)
  assert.equal(empState.activeCrisis.id, 'solar_emp_blackout')
  const sCruiser = Object.values(empState.ships).find((u) => u.factionId === 'solaris' && u.shipClass === 'cruiser')
  const vFrig = Object.values(empState.ships).find((u) => u.factionId === 'vesper' && u.shipClass === 'frigate')
  sCruiser.sectorId = 's05'
  vFrig.sectorId = 's07'
  vFrig.revealedTo = {}
  // Normally 1 hop away is visible, but Solar EMP Blackout blinds passive sensors!
  assert.equal(
    fleetArmada.observeFaction(empState, 'solaris').visibleEnemies.some((e) => e.id === vFrig.id),
    false,
    'Solar EMP Blackout must blind passive sensors',
  )
  // Active ping_radar pierces the blackout!
  fleetArmada.applyFactionActions(empState, 'solaris', [{ type: 'ping_radar', actorId: sCruiser.id, target: 's07' }])
  assert.equal(
    fleetArmada.observeFaction(empState, 'solaris').visibleEnemies.some((e) => e.id === vFrig.id),
    true,
    'Active ping_radar must still reveal contacts during Solar EMP Blackout',
  )
  assertFuelConserved(empState, 'during EMP blackout')

  // 5. Rogue Derelict Dreadnought Salvage Race conserves fuel ledger exactly!
  const salvState = fleetArmada.createWorld(fleetArmada.WORLDS[0], 617)
  salvState.crisisPlanIndex = 1 // Derelict Dreadnought Salvage
  while (salvState.tick < salvState.crisisTriggerTick) fleetArmada.stepWorld(salvState)
  assert.equal(salvState.activeCrisis.id, 'derelict_dreadnought_salvage')
  const targetSec = salvState.activeCrisis.targetSectorId
  const solShip = Object.values(salvState.ships).find((u) => u.factionId === 'solaris' && u.shipClass === 'cruiser')
  for (const u of Object.values(salvState.ships)) {
    if (u.sectorId === targetSec && u.factionId !== 'solaris') u.sectorId = 's14'
  }
  solShip.sectorId = targetSec
  fleetArmada.stepWorld(salvState)
  fleetArmada.stepWorld(salvState)
  assert.equal(salvState.activeCrisis.salvagedBy, 'solaris', 'Holding dreadnought sector 2 ticks must complete salvage')
  assert.equal(salvState.factions.solaris.stats.crisisVp, 30)
  assertFuelConserved(salvState, 'after dreadnought salvage')
})

test('Iteration 3 Coding API: obs.extra.sensorSuite exposes snrTable, salvoInterceptProb & fuelReachability', () => {
  const world = fleetArmada.WORLDS[0] // flt-01-helios-choke
  const state = fleetArmada.createWorld(world, 707)

  const obs0 = fleetArmada.observeFaction(state, 'solaris')
  const suite0 = obs0.extra.sensorSuite
  assert.ok(suite0 && typeof suite0 === 'object', 'obs.extra.sensorSuite must be exposed')
  assert.ok(suite0.snrTable && typeof suite0.snrTable === 'object')
  assert.ok(Array.isArray(suite0.salvoInterceptProb))
  assert.ok(suite0.fuelReachability && typeof suite0.fuelReachability === 'object')
  assert.ok(suite0.fleetFuelSummary && typeof suite0.fleetFuelSummary === 'object')

  // 1. Signal-processing SNR table: nebula attenuation vs clear space, jamming noise, and EMP blackout
  const nebSnr = suite0.snrTable['s04'] // Drift Nebula North
  const clearSnr = suite0.snrTable['s05'] // West Approach Gate
  assert.ok(nebSnr && clearSnr, 'Adjacent nebula and jump gate must appear in snrTable')
  assert.equal(nebSnr.nebulaAttenuation, 3)
  assert.equal(clearSnr.nebulaAttenuation, 0)
  assert.ok(nebSnr.snrDb < clearSnr.snrDb, `Nebula SNR (${nebSnr.snrDb} dB) must be lower than clear gate (${clearSnr.snrDb} dB)`)
  assert.equal(nebSnr.canPassivelyDetectSilentCorvette, false)

  // Enemy directional jam on s07 drops SNR on s07 (and must NOT leak hidden enemy ships)
  const sFrig = Object.values(state.ships).find((u) => u.factionId === 'solaris' && u.shipClass === 'frigate')
  const vCruiser = Object.values(state.ships).find((u) => u.factionId === 'vesper' && u.shipClass === 'cruiser')
  const vFrig = Object.values(state.ships).find((u) => u.factionId === 'vesper' && u.shipClass === 'frigate')
  sFrig.sectorId = 's05'
  vFrig.sectorId = 's07'
  vCruiser.sectorId = 's10'
  const snrBeforeJam = fleetArmada.observeFaction(state, 'solaris').extra.sensorSuite.snrTable['s07']
  fleetArmada.applyFactionActions(state, 'vesper', [{ type: 'jam', actorId: vCruiser.id, target: 's07' }])
  const obsJammed = fleetArmada.observeFaction(state, 'solaris')
  const snrAfterJam = obsJammed.extra.sensorSuite.snrTable['s07']
  assert.ok(snrAfterJam.jammingNoise >= 4)
  assert.ok(snrAfterJam.snrDb < snrBeforeJam.snrDb, 'Jamming must reduce sector SNR in dB')
  assert.equal(obsJammed.visibleEnemies.some((e) => e.id === vFrig.id), false, 'Jammed enemy must remain strictly hidden')

  // 2. Torpedo Intercept Kinematics & PD-Saturation Thresholds
  const state2 = fleetArmada.createWorld(world, 708)
  const solCruiser = Object.values(state2.ships).find((u) => u.factionId === 'solaris' && u.shipClass === 'cruiser')
  const solFrig = Object.values(state2.ships).find((u) => u.factionId === 'solaris' && u.shipClass === 'frigate')
  const vesCruiser = Object.values(state2.ships).find((u) => u.factionId === 'vesper' && u.shipClass === 'cruiser')
  const vesFrig = Object.values(state2.ships).find((u) => u.factionId === 'vesper' && u.shipClass === 'frigate')
  solCruiser.sectorId = 's05'
  solFrig.sectorId = 's05'
  vesCruiser.sectorId = 's07' // 1 hop away, visible, PD=12 -> interceptCap=round(12*0.55)=7
  vesFrig.sectorId = 's13' // far away initially

  const obsAlone = fleetArmada.observeFaction(state2, 'solaris')
  const cruiserVsAlone = obsAlone.extra.sensorSuite.salvoInterceptProb.find(
    (r) => r.attackerId === solCruiser.id && r.targetId === vesCruiser.id,
  )
  const frigVsAlone = obsAlone.extra.sensorSuite.salvoInterceptProb.find(
    (r) => r.attackerId === solFrig.id && r.targetId === vesCruiser.id,
  )
  assert.ok(cruiserVsAlone && frigVsAlone)
  assert.equal(cruiserVsAlone.saturatesPd, true, 'Cruiser salvo (22) must saturate unescorted cruiser PD')
  assert.ok(cruiserVsAlone.hitProbability > frigVsAlone.hitProbability, 'Cruiser salvo must have higher hit probability than frigate salvo')

  // Move visible enemy escort frigate into s07 -> escort PD aura raises pdInterceptCapacity and drops frigate hitProbability to 0!
  vesFrig.sectorId = 's07'
  const obsEscorted = fleetArmada.observeFaction(state2, 'solaris')
  const frigVsEscorted = obsEscorted.extra.sensorSuite.salvoInterceptProb.find(
    (r) => r.attackerId === solFrig.id && r.targetId === vesCruiser.id,
  )
  assert.ok(frigVsEscorted.escortAuraPd > 0, 'Visible co-located enemy frigate must add escortAuraPd')
  assert.ok(frigVsEscorted.pdInterceptCapacity > frigVsAlone.pdInterceptCapacity)
  assert.equal(frigVsEscorted.hitProbability, 0, 'Escorted cruiser PD should completely intercept lone frigate torpedo salvo (10 <= 12)')
  assert.equal(frigVsEscorted.saturatesPd, false)

  // 3. Fuel Reachability & Round-Trip Fuel-Reserve Guarantees
  solCruiser.sectorId = 's07' // 2 hops from solaris depot s02 / shipyard s01
  const reachFull = fleetArmada.observeFaction(state2, 'solaris').extra.sensorSuite.fuelReachability[solCruiser.id]
  assert.ok(reachFull && reachFull.minFuelToDepot > 0 && reachFull.returnMargin > 0)
  assert.equal(reachFull.criticalFuel, false)
  assert.ok(reachFull.roundTripSafeNeighbors.length > 0)
  assert.ok(reachFull.nextHopToDepot, 'Must provide exact min-fuel nextHopToDepot')

  // Drain fuel below minFuelToRefuel -> ship becomes criticalFuel & stranded!
  const drained = solCruiser.fuel - 2
  solCruiser.fuel = 2
  state2.fuelLedger.initialTotal -= drained
  const reachDry = fleetArmada.observeFaction(state2, 'solaris').extra.sensorSuite.fuelReachability[solCruiser.id]
  assert.equal(reachDry.criticalFuel, true)
  assert.equal(reachDry.stranded, true)
  assert.equal(reachDry.roundTripSafeNeighbors.length, 0, 'Stranded ship must have 0 round-trip safe neighbors')
  assertFuelConserved(state2, 'sensorSuite fuelReachability test')

  // 4. Verify strong baseline doctrine uses sensorSuite APIs
  const strongCb = fleetArmada.baselineCodebase(world, 'solaris', 'balanced')
  assert.ok(
    strongCb.doctrine.includes('sensorSuite') &&
      strongCb.doctrine.includes('snrTable') &&
      strongCb.doctrine.includes('salvoInterceptProb') &&
      strongCb.doctrine.includes('fuelReachability'),
  )
})
