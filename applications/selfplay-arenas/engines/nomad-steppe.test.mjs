import test from 'node:test'
import assert from 'node:assert/strict'
import * as engine from './nomad-steppe.mjs'
import { validateEngineFamily } from '../core/contract.mjs'
import { checkFactionDoctrine, runMatch } from '../core/harness.mjs'

test('contract validation, metadata, and 12-world steppe catalog invariants', () => {
  const errors = validateEngineFamily(engine)
  assert.deepEqual(errors, [], `Contract errors: ${errors.join('; ')}`)

  assert.equal(engine.FAMILY_ID, 'nomad-steppe')
  assert.equal(engine.FAMILY_META.id, 'nomad-steppe')
  assert.deepEqual(engine.FAMILY_META.roles, ['outrider', 'herdmaster', 'khan_envoy', 'raider_captain'])
  assert.equal(engine.WORLDS.length, 12)

  const splitCounts = { train: 0, sanity: 0, holdout: 0 }
  engine.WORLDS.forEach((w, idx) => {
    const prefix = `stp-${String(idx + 1).padStart(2, '0')}-`
    assert.ok(w.id.startsWith(prefix), `Expected ${w.id} to start with ${prefix}`)
    assert.ok(Object.hasOwn(splitCounts, w.split), `Unexpected split ${w.split} on ${w.id}`)
    splitCounts[w.split]++
    assert.ok(w.factions.length >= 3 && w.factions.length <= 5, `${w.id} must have 3-5 clans`)

    const state = engine.createWorld(w, 201 + idx)
    assert.ok(state.regions.length >= 18 && state.regions.length <= 24, `${w.id} region count ${state.regions.length} out of 18-24 range`)

    // Verify graph symmetry, no self-loops, degree >= 2, and full connectivity
    const byId = new Map(state.regions.map((r) => [r.id, r]))
    for (const r of state.regions) {
      assert.ok(!r.neighbors.includes(r.id), `${w.id}:${r.id} has self-loop`)
      assert.ok(r.neighbors.length >= 2, `${w.id}:${r.id} has degree < 2`)
      for (const nid of r.neighbors) {
        const nb = byId.get(nid)
        assert.ok(nb, `${w.id}:${r.id} references unknown neighbor ${nid}`)
        assert.ok(nb.neighbors.includes(r.id), `${w.id} edge ${r.id}-${nid} not symmetric`)
      }
    }
    const visited = new Set([state.regions[0].id])
    const queue = [state.regions[0].id]
    while (queue.length) {
      const cur = byId.get(queue.shift())
      for (const nid of cur.neighbors) {
        if (!visited.has(nid)) {
          visited.add(nid)
          queue.push(nid)
        }
      }
    }
    assert.equal(visited.size, state.regions.length, `${w.id} steppe graph is not connected`)

    // Verify key steppe terrains exist on every world
    const terrains = new Set(state.regions.map((r) => r.terrain))
    for (const req of ['lush_grassland', 'winter_valley', 'salt_oasis', 'river_ford', 'silk_town', 'sacred_peak']) {
      assert.ok(terrains.has(req), `${w.id} missing required terrain ${req}`)
    }
  })

  assert.deepEqual(splitCounts, { train: 10, sanity: 1, holdout: 1 })
})

test('all 5 baseline styles pass TypeScript doctrine typecheck with zero errors and delegate to specialists', () => {
  const styles = ['weak_baseline', 'balanced', 'iron_horde', 'silk_broker', 'winter_survivor']
  const world = engine.WORLDS[0]
  const fid = world.factions[0].id
  for (const style of styles) {
    const cb = engine.baselineCodebase(world, fid, style)
    assert.equal(typeof cb.doctrine, 'string')
    assert.ok(cb.doctrine.includes('ctx.delegate'), `${style} doctrine must call ctx.delegate`)
    assert.equal(typeof cb.directives, 'object')
    assert.equal(typeof cb.strategy, 'string')
    const errs = checkFactionDoctrine(cb.doctrine)
    assert.deepEqual(errs, [], `Typecheck errors for style ${style}: ${errs.join('; ')}`)
  }
})

test('strict Outrider fog-of-war: hidden rival camps/tumens, concealed feints, and 2-hop scout_horizon reveal', () => {
  const world = engine.WORLDS[11] // 24-region holdout steppe
  const state = engine.createWorld(world, 77)
  const f0 = world.factions[0].id
  const f1 = world.factions[1].id
  const regById = new Map(state.regions.map((r) => [r.id, r]))

  const obs = engine.observeFaction(state, f0)
  const occupied = new Set(state.units.filter((u) => u.factionId === f0).map((u) => u.regionId))
  const expectedVisible = new Set(occupied)
  for (const rid of occupied) {
    for (const nid of regById.get(rid).neighbors) expectedVisible.add(nid)
  }

  assert.ok(expectedVisible.size < state.regions.length, 'Test world must have hidden regions outside vision')
  assert.deepEqual(new Set(obs.nodes.map((n) => n.id)), expectedVisible, 'obs.nodes must equal occupied U adjacent')

  for (const e of obs.visibleEnemies) {
    assert.ok(expectedVisible.has(e.regionId), `Leaked enemy in hidden region ${e.regionId}`)
  }

  // Locate a strictly 2-hop hidden region reachable via an adjacent hub
  const adjacentOnly = [...expectedVisible].filter((id) => !occupied.has(id))
  let twoHopId = null
  let viaAdjId = null
  for (const adj of adjacentOnly) {
    for (const cand of regById.get(adj).neighbors) {
      if (!expectedVisible.has(cand)) {
        twoHopId = cand
        viaAdjId = adj
        break
      }
    }
    if (twoHopId) break
  }
  assert.ok(twoHopId && viaAdjId, 'Expected a 2-hop hidden region')

  // Place a secret rival camp at 2-hop distance AND a concealed feint-ready raiding tumen at 1-hop adjacent
  state.units.push({
    id: 'secret_rival_camp',
    factionId: f1,
    kind: 'camp',
    regionId: twoHopId,
    herd: 60,
    riders: 24,
    scouts: 4,
    morale: 90,
    sheltered: false,
    feintReady: false,
    feintDir: null,
    enteredTick: 0,
  })
  state.units.push({
    id: 'concealed_feint_tumen',
    factionId: f1,
    kind: 'tumen',
    regionId: viaAdjId,
    herd: 26,
    riders: 16,
    scouts: 8,
    morale: 90,
    sheltered: false,
    feintReady: true,
    feintDir: null,
    enteredTick: 0,
  })
  state.eventLog.push({
    tick: 0,
    kind: 'graze_herd',
    regionId: twoHopId,
    factions: [f1],
    text: `Secret grazing at ${twoHopId}`,
  })

  const obsBeforeScout = engine.observeFaction(state, f0)
  assert.ok(!obsBeforeScout.nodes.some((n) => n.id === twoHopId), 'Hidden 2-hop region leaked into obs.nodes')
  assert.ok(!obsBeforeScout.visibleEnemies.some((e) => e.id === 'secret_rival_camp'), 'Hidden 2-hop rival camp leaked')
  assert.ok(!obsBeforeScout.events.some((ev) => ev.regionId === twoHopId), 'Hidden 2-hop event leaked')
  assert.ok(
    !obsBeforeScout.visibleEnemies.some((e) => e.id === 'concealed_feint_tumen'),
    'Feint-ready tumen in unscouted adjacent region must stay concealed until Outriders scout',
  )

  // Now sweep the horizon around viaAdjId using scout_horizon!
  const scoutUnit = state.units.find((u) => u.factionId === f0 && regById.get(u.regionId).neighbors.includes(viaAdjId))
  assert.ok(scoutUnit, 'Expected a friendly unit adjacent to viaAdjId')
  const rScout = engine.applyFactionActions(state, f0, [{ type: 'scout_horizon', actorId: scoutUnit.id, target: viaAdjId }])
  assert.equal(rScout.applied, 1)

  const obsAfterScout = engine.observeFaction(state, f0)
  assert.ok(obsAfterScout.nodes.some((n) => n.id === twoHopId), 'scout_horizon should reveal 2-hop horizon region')
  assert.ok(obsAfterScout.visibleEnemies.some((e) => e.id === 'secret_rival_camp'), 'scout_horizon should reveal 2-hop rival camp')
  const spottedTrap = obsAfterScout.visibleEnemies.find((e) => e.id === 'concealed_feint_tumen')
  assert.ok(spottedTrap && spottedTrap.feintReady === true, 'scout_horizon must unmask concealed feint_ambush tumen')
})

test('all 10 actions, pasture overgrazing, feigned-retreat traps, Blood Oaths & Oathbreaker brand, dzud shelter, and Kurultai work accurately', () => {
  const world = engine.WORLDS[10] // stp-11-sanity-emerald-ford
  const state = engine.createWorld(world, 33)
  const [f0, f1, f2] = world.factions.map((f) => f.id)
  const regById = new Map(state.regions.map((r) => [r.id, r]))

  const camp0 = state.units.find((u) => u.factionId === f0 && u.kind === 'camp')
  const tumen0 = state.units.find((u) => u.factionId === f0 && u.kind === 'tumen')
  const homeReg = regById.get(camp0.regionId)
  const adjId = homeReg.neighbors[0]
  const farReg = state.regions.find((r) => r.id !== homeReg.id && !homeReg.neighbors.includes(r.id))

  // 1) Dynamic pasture depletion & overgrazing degradation
  homeReg.pasture = Math.round(homeReg.maxPasture * 0.3)
  homeReg.water = 60
  const herdBefore = camp0.herd
  const rGraze = engine.applyFactionActions(state, f0, [
    { type: 'graze_herd', actorId: camp0.id },
    { type: 'graze_herd', actorId: camp0.id }, // rejected: already acted
    { type: 'message', target: f1, message: 'Drink the Blood Oath before Kurultai!' },
    { type: 'swear_oath', target: f1 },
  ])
  assert.equal(rGraze.applied, 3)
  assert.equal(rGraze.rejected, 1)
  assert.ok(camp0.herd > herdBefore, 'Grazing should grow horse herd')
  assert.ok(homeReg.overgrazedTicks > 0, 'Grazing low pasture must trigger overgrazedTicks soil degradation')
  assert.ok(state.factions[f1].mailbox.some((m) => m.text.includes('Blood Oath')))

  // 2) f1 accepts Blood Oath -> active brotherhood!
  const rAccept = engine.applyFactionActions(state, f1, [{ type: 'swear_oath', target: f0 }])
  assert.equal(rAccept.applied, 1)
  assert.ok(engine.observeFaction(state, f0).extra.activeBloodOaths.includes(f1), 'Blood Oath should now be active')

  // 3) trade_silk at a Silk Caravan Town + migrate_camp rejection on non-adjacent target + shelter_dzud
  const silkTown = state.regions.find((r) => r.terrain === 'silk_town')
  camp0.regionId = silkTown.id
  const silkBefore = state.factions[f0].silk
  const rTrade = engine.applyFactionActions(state, f0, [
    { type: 'trade_silk', actorId: camp0.id, target: silkTown.id, amount: 6 },
    { type: 'migrate_camp', actorId: camp0.id, to: farReg.id }, // invalid non-adjacent -> rejected
    { type: 'shelter_dzud', actorId: camp0.id },
  ])
  assert.equal(rTrade.applied, 2)
  assert.equal(rTrade.rejected, 1)
  assert.ok(state.factions[f0].silk > silkBefore, 'trade_silk should earn silk')
  assert.equal(camp0.sheltered, true)

  // 4) Mounted Feigned-Retreat counter-trap! f2 sets feint_ambush, f0 tumen raids f2 -> trap springs!
  const f2Tumen = state.units.find((u) => u.factionId === f2 && u.kind === 'tumen')
  f2Tumen.regionId = tumen0.regionId
  const f2Set = engine.applyFactionActions(state, f2, [{ type: 'feint_ambush', actorId: f2Tumen.id }])
  assert.equal(f2Set.applied, 1)
  // f2 was in same region as tumen0, so active feigned-retreat executed!
  assert.ok(state.factions[f2].stats.feintsTriggered >= 1, 'feint_ambush must execute feigned-retreat strike')

  // Now move f2Tumen to adjacent empty region, set concealed trap, then have tumen0 raid into it
  const trapRegionId = regById.get(tumen0.regionId).neighbors[0]
  f2Tumen.regionId = trapRegionId
  f2Tumen.riders = 16
  f2Tumen.herd = 36
  // Clear other units from trapRegionId so feint_ambush sets a primed trap
  for (const u of state.units) {
    if (u.id !== f2Tumen.id && u.regionId === trapRegionId) u.regionId = farReg.id
  }
  const rPrime = engine.applyFactionActions(state, f2, [{ type: 'feint_ambush', actorId: f2Tumen.id }])
  assert.equal(rPrime.applied, 1)
  assert.equal(f2Tumen.feintReady, true, 'feint_ambush with no enemy in region should prime concealed trap')

  const raiderRidersBefore = tumen0.riders
  const rRaidTrap = engine.applyFactionActions(state, f0, [{ type: 'raid_tribute', actorId: tumen0.id, target: f2Tumen.id }])
  assert.equal(rRaidTrap.applied, 1)
  assert.equal(f2Tumen.feintReady, false, 'Sprung trap should clear feintReady')
  assert.ok(tumen0.riders < raiderRidersBefore, 'Raider must take heavy casualties from sprung feigned-retreat trap')

  // 5) Breaking Blood Oath brands clan OATHBREAKER and blocks new oaths!
  const f1Unit = state.units.find((u) => u.factionId === f1)
  f1Unit.regionId = tumen0.regionId
  tumen0.riders = 14
  const honorBeforeBetrayal = state.factions[f0].honor
  const rBetray = engine.applyFactionActions(state, f0, [{ type: 'raid_tribute', actorId: tumen0.id, target: f1Unit.id }])
  assert.equal(rBetray.applied, 1)
  const obsOathbreaker = engine.observeFaction(state, f0)
  assert.equal(obsOathbreaker.extra.oathbreaker, true, 'Raiding Blood Oath ally must brand attacker OATHBREAKER')
  assert.ok(!obsOathbreaker.extra.activeBloodOaths.includes(f1), 'Blood Oath must shatter on betrayal')
  assert.ok(state.factions[f0].honor < honorBeforeBetrayal, 'Betrayal must penalize honor')
  const rBlockedOath = engine.applyFactionActions(state, f0, [{ type: 'swear_oath', target: f2 }])
  assert.equal(rBlockedOath.rejected, 1, 'Oathbreaker must be barred from swearing new Blood Oaths')

  // 6) Kurultai Great Assembly voting awards Banner of the Steppe!
  // Advance to open Kurultai window (interval = 6, open at tick 4 & 5, resolves when tick reaches 6)
  state.tick = 5
  state.kurultaiStatus = 'open'
  state.ticksUntilKurultai = 1
  state.factions[f1].silk = 40
  state.factions[f1].honor = 65
  const rVote = engine.applyFactionActions(state, f1, [{ type: 'vote_kurultai', target: f1, amount: 15 }])
  assert.equal(rVote.applied, 1)
  const stepped = engine.stepWorld(state)
  assert.equal(state.bannerHolder, f1, 'Highest Kurultai vote weight should claim Banner of the Steppe')
  assert.equal(state.factions[f1].stats.kurultaiWins, 1)
  assert.ok(stepped.tickEvents.some((e) => e.kind === 'kurultai_result'))

  // 7) Dzud shelter protection vs exposed grassland attrition
  state.season = 'dzud'
  const exposedGrass = state.regions.find((r) => r.terrain === 'lush_grassland')
  const shelteredCamp = {
    id: 'test_sheltered',
    factionId: f1,
    kind: 'camp',
    regionId: exposedGrass.id,
    herd: 60,
    riders: 20,
    scouts: 4,
    morale: 85,
    sheltered: true,
    feintReady: false,
    feintDir: null,
    enteredTick: state.tick,
  }
  const exposedCamp = {
    id: 'test_exposed',
    factionId: f2,
    kind: 'camp',
    regionId: exposedGrass.id,
    herd: 60,
    riders: 20,
    scouts: 4,
    morale: 85,
    sheltered: false,
    feintReady: false,
    feintDir: null,
    enteredTick: state.tick,
  }
  state.units.push(shelteredCamp, exposedCamp)
  state.factions[f1].provisions = 60
  state.factions[f2].provisions = 60
  engine.stepWorld(state)
  assert.ok(shelteredCamp.herd > exposedCamp.herd, 'Sheltered camp must lose significantly fewer horses in iron dzud than exposed camp')
})

test('pasture, water, dzud/drought, herd, rider, and clan resource invariants hold on every tick of harsh simulation', () => {
  const world = engine.WORLDS[11] // stp-12-holdout-eternal-sky (24 regions, 5 clans, 28 ticks, drought + dzud)
  const state = engine.createWorld(world, 999)

  for (let t = 0; t < world.maxTicks; t++) {
    for (const fSpec of world.factions) {
      const obs = engine.observeFaction(state, fSpec.id)
      const acts = []
      if (obs.units.length) {
        const u = obs.units[0]
        if (obs.extra.season === 'dzud' && !u.sheltered) {
          acts.push({ type: 'shelter_dzud', actorId: u.id })
        } else {
          acts.push({ type: 'graze_herd', actorId: u.id })
        }
        if (obs.extra.kurultaiStatus === 'open') {
          acts.push({ type: 'vote_kurultai', target: fSpec.id, amount: 4 })
        }
      }
      engine.applyFactionActions(state, fSpec.id, acts)
    }
    const { done } = engine.stepWorld(state)

    for (const r of state.regions) {
      assert.ok(Number.isFinite(r.pasture) && r.pasture >= 0 && r.pasture <= r.maxPasture, `${r.id} pasture out of bounds: ${r.pasture}`)
      assert.ok(Number.isFinite(r.water) && r.water >= 0 && r.water <= r.maxWater, `${r.id} water out of bounds: ${r.water}`)
      assert.ok(
        Number.isFinite(r.caravanWealth) && r.caravanWealth >= 0 && r.caravanWealth <= r.maxCaravanWealth,
        `${r.id} caravanWealth out of bounds`,
      )
      assert.ok(r.dzudIntensity >= 0 && r.dzudIntensity <= 10, `${r.id} dzudIntensity out of bounds`)
      assert.ok(r.droughtIntensity >= 0 && r.droughtIntensity <= 10, `${r.id} droughtIntensity out of bounds`)
      assert.ok(r.overgrazedTicks >= 0 && r.overgrazedTicks <= 6, `${r.id} overgrazedTicks out of bounds`)
    }
    for (const u of state.units) {
      assert.ok(Number.isFinite(u.herd) && u.herd >= 0 && u.herd <= engine.MAX_UNIT_HERD, `${u.id} herd out of bounds`)
      assert.ok(Number.isFinite(u.riders) && u.riders >= 0 && u.riders <= engine.MAX_UNIT_RIDERS, `${u.id} riders out of bounds`)
      assert.ok(Number.isFinite(u.morale) && u.morale >= 0 && u.morale <= 100, `${u.id} morale out of bounds`)
    }
    for (const f of Object.values(state.factions)) {
      assert.ok(Number.isFinite(f.provisions) && f.provisions >= 0 && f.provisions <= engine.MAX_PROVISIONS, `${f.id} provisions out of bounds`)
      assert.ok(Number.isFinite(f.silk) && f.silk >= 0 && f.silk <= engine.MAX_SILK, `${f.id} silk out of bounds`)
      assert.ok(Number.isFinite(f.honor) && f.honor >= 0 && f.honor <= engine.MAX_HONOR, `${f.id} honor out of bounds`)
    }
    if (done) break
  }
})

test('determinism: identical world + seed produces identical standings, scores, telemetry, and timeline', async () => {
  const world = engine.WORLDS[4] // stp-05-burkhan-sacred-kurultai
  const m1 = await runMatch(engine, world, { seed: 2026 })
  const m2 = await runMatch(engine, world, { seed: 2026 })

  assert.deepEqual(m1.standings, m2.standings)
  assert.equal(m1.winnerId, m2.winnerId)
  assert.equal(m1.summary, m2.summary)
  assert.deepEqual(m1.telemetry, m2.telemetry)
  assert.deepEqual(m1.timeline, m2.timeline)
})

test('all 12 worlds run cleanly end-to-end via runMatch with zero runtime/type errors and active delegations', async () => {
  for (let i = 0; i < engine.WORLDS.length; i++) {
    const world = engine.WORLDS[i]
    const result = await runMatch(engine, world, { seed: 600 + i })

    assert.equal(result.worldId, world.id)
    assert.equal(result.family, 'nomad-steppe')
    assert.equal(result.standings.length, world.factions.length)
    assert.ok(result.winnerId, `${world.id} produced no winnerId`)
    assert.ok(result.standings[0].score > 0, `${world.id} winner has non-positive score`)
    assert.ok(result.ticksPlayed >= 1, `${world.id} played 0 ticks`)

    for (const f of world.factions) {
      const tel = result.telemetry[f.id]
      assert.deepEqual(tel.typeErrors, [], `${world.id}/${f.id} typeErrors: ${tel.typeErrors.join('; ')}`)
      assert.deepEqual(tel.runtimeErrors, [], `${world.id}/${f.id} runtimeErrors: ${tel.runtimeErrors.join('; ')}`)
      assert.ok(tel.delegations > 0, `${world.id}/${f.id} must delegate to weak worker specialists`)
      assert.ok(tel.actionsApplied > 0, `${world.id}/${f.id} applied 0 actions`)
    }
  }
})

test('strong baseline styles decisively beat weak_baseline across worlds', async () => {
  const testCases = [
    { worldIdx: 10, strongStyle: 'balanced' },
    { worldIdx: 0, strongStyle: 'iron_horde' },
    { worldIdx: 3, strongStyle: 'silk_broker' },
    { worldIdx: 2, strongStyle: 'winter_survivor' },
  ]

  let strongWins = 0
  for (const tc of testCases) {
    const world = engine.WORLDS[tc.worldIdx]
    const strongFid = world.factions[0].id
    const codebases = {}
    for (const f of world.factions) {
      codebases[f.id] = engine.baselineCodebase(world, f.id, f.id === strongFid ? tc.strongStyle : 'weak_baseline')
    }
    const res = await runMatch(engine, world, { codebases, seed: 888 + tc.worldIdx })
    const strongRow = res.standings.find((s) => s.factionId === strongFid)
    const weakRows = res.standings.filter((s) => s.factionId !== strongFid)
    const bestWeakScore = Math.max(...weakRows.map((w) => w.score))

    assert.ok(
      strongRow.score > bestWeakScore * 1.35,
      `${world.id} (${tc.strongStyle}): strong score ${strongRow.score} should beat best weak ${bestWeakScore} by >35%`,
    )
    if (res.winnerId === strongFid) strongWins++
  }

  assert.equal(strongWins, testCases.length, 'Every strong style must win decisively against weak_baseline opponents')
})

test('steppeEcology Coding API exposes netPastureDelta, shelterDistance, and remountPower with strict Outrider fog-of-war', () => {
  const world = engine.WORLDS[2] // stp-03-altai-white-dzud
  const state = engine.createWorld(world, 818)
  const fid = world.factions[0].id
  const obs = engine.observeFaction(state, fid)
  const eco = obs.extra.steppeEcology

  assert.ok(eco && eco.netPastureDelta && eco.shelterDistance && eco.remountPower, 'steppeEcology API missing fields')

  // 1. Strict Outrider fog-of-war: netPastureDelta and shelterDistance.byRegion contain ONLY visible regions!
  const visibleIds = new Set(obs.nodes.map((n) => n.id))
  assert.deepEqual(new Set(Object.keys(eco.netPastureDelta)), visibleIds)
  assert.deepEqual(new Set(Object.keys(eco.shelterDistance.byRegion)), visibleIds)
  assert.ok(visibleIds.size < state.regions.length, 'Must have hidden regions excluded from steppeEcology')

  // 2. netPastureDelta accurately reflects regen vs grazing depletion and carrying capacity
  const camp = state.units.find((u) => u.factionId === fid && u.kind === 'camp')
  const campEco = eco.netPastureDelta[camp.regionId]
  assert.ok(campEco.grazingDepletion > 0, 'Occupied camp region should have positive grazingDepletion')
  assert.equal(
    Math.round((campEco.regenRateTick - campEco.grazingDepletion) * 10),
    Math.round(campEco.netDelta * 10),
  )
  assert.ok(campEco.carryingCapacity > 0)

  // 3. shelterDistance tracks 3-tick dzud warning & BFS nextHopTowardValley on visible graph
  state.season = 'autumn_gather'
  state.nextSeason = 'dzud'
  state.ticksUntilSeasonChange = 2
  const valley = state.regions.find((r) => visibleIds.has(r.id) && r.terrain === 'winter_valley')
  const obsPreDzud = engine.observeFaction(state, fid)
  assert.equal(obsPreDzud.extra.steppeEcology.shelterDistance.dzudWithin3Ticks, true)
  assert.equal(obsPreDzud.extra.steppeEcology.shelterDistance.ticksToDzud, 2)
  if (valley) {
    assert.equal(obsPreDzud.extra.steppeEcology.shelterDistance.byRegion[valley.id].hopsToWinterValley, 0)
  }

  // 4. remountPower matches exact remount-ratio combat multiplier tiers (1.2x vs 0.72x)
  camp.riders = 20
  camp.herd = 55 // ratio 2.75 -> 1.2x fresh_remounts
  const rpFresh = engine.observeFaction(state, fid).extra.steppeEcology.remountPower[camp.id]
  assert.equal(rpFresh.combatMultiplier, 1.2)
  assert.equal(rpFresh.tier, 'fresh_remounts')
  assert.equal(rpFresh.horsesToFreshRemounts, 0)

  camp.herd = 15 // ratio 0.75 -> 0.72x foot_bound
  const rpFoot = engine.observeFaction(state, fid).extra.steppeEcology.remountPower[camp.id]
  assert.equal(rpFoot.combatMultiplier, 0.72)
  assert.equal(rpFoot.tier, 'foot_bound')
  assert.ok(rpFoot.horsesToMountedTier > 0)

  // 5. Strong doctrine consumes steppeEcology API
  const cb = engine.baselineCodebase(world, fid, 'winter_survivor')
  assert.ok(cb.doctrine.includes('ctx.extra.steppeEcology'), 'Strong nomad doctrine should consume ctx.extra.steppeEcology')
})
