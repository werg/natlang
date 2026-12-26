import test from 'node:test'
import assert from 'node:assert/strict'
import * as engine from './colony-frontier.mjs'
import { validateEngineFamily } from '../core/contract.mjs'
import { checkFactionDoctrine, runMatch } from '../core/harness.mjs'

const STYLES = ['weak_baseline', 'balanced', 'industrial', 'raider', 'eco_fortress']

function assertStateInvariants(state) {
  for (const s of state.sectors) {
    assert.ok(Number.isFinite(s.veins.titanium) && s.veins.titanium >= 0, `Negative titanium vein at ${s.id}`)
    assert.ok(Number.isFinite(s.veins.crystal) && s.veins.crystal >= 0, `Negative crystal vein at ${s.id}`)
    assert.ok(Number.isFinite(s.veins.geothermal) && s.veins.geothermal >= 0, `Negative geothermal at ${s.id}`)
    assert.ok(Number.isFinite(s.veins.biomass) && s.veins.biomass >= 0, `Negative biomass vein at ${s.id}`)
    assert.ok(Number.isInteger(s.relics) && s.relics >= 0, `Invalid relics at ${s.id}`)
    assert.ok(s.structures.reactors >= 0 && s.structures.habitats >= 0 && s.structures.turrets >= 0, `Negative structure at ${s.id}`)
    assert.ok(s.structures.shieldTicks >= 0, `Negative shieldTicks at ${s.id}`)
    assert.ok(s.wildlife.strength >= 0, `Negative wildlife at ${s.id}`)
  }
  for (const c of Object.values(state.colonies)) {
    assert.ok(Number.isInteger(c.population) && c.population >= 0, `Invalid pop for ${c.id}`)
    assert.ok(c.morale >= 0 && c.morale <= 100, `Morale out of bounds for ${c.id}: ${c.morale}`)
    for (const [k, v] of Object.entries(c.resources)) {
      assert.ok(Number.isFinite(v) && v >= 0, `Invalid resource ${k}=${v} for ${c.id}`)
    }
    assert.ok(c.resources.oxygen <= 200, `Oxygen exceeded cap for ${c.id}`)
    assert.ok(c.resources.heat <= 100, `Heat exceeded cap for ${c.id}`)
  }
  for (const d of state.drones) {
    assert.ok(d.hp > 0 && d.hp <= d.maxHp, `Invalid drone hp ${d.hp}/${d.maxHp} for ${d.id}`)
    assert.ok(state.sectorsById[d.sectorId], `Drone ${d.id} in nonexistent sector ${d.sectorId}`)
  }
}

test('validateEngineFamily passes and WORLDS has 12 distinct worlds with required splits and connected maps', () => {
  const errors = validateEngineFamily(engine)
  assert.deepEqual(errors, [])
  assert.equal(engine.FAMILY_ID, 'colony-frontier')
  assert.deepEqual(engine.FAMILY_META.roles, ['foreman', 'defense_ai', 'surveyor'])
  assert.equal(engine.WORLDS.length, 12)

  const splits = { train: 0, sanity: 0, holdout: 0 }
  for (let i = 0; i < engine.WORLDS.length; i++) {
    const w = engine.WORLDS[i]
    const prefix = `col-${String(i + 1).padStart(2, '0')}-`
    assert.ok(w.id.startsWith(prefix), `Expected ${w.id} to start with ${prefix}`)
    assert.ok(w.split in splits, `Unknown split ${w.split}`)
    splits[w.split] += 1
    assert.ok(w.sectorCount >= 16 && w.sectorCount <= 24, `Sector count out of [16,24] for ${w.id}`)
    assert.ok(w.factions.length >= 3 && w.factions.length <= 4, `Expected 3-4 factions for ${w.id}`)

    // Verify graph connectivity & symmetry
    const st = engine.createWorld(w, 101 + i)
    assert.equal(st.sectors.length, w.sectorCount)
    assertStateInvariants(st)
    const visited = new Set([st.sectors[0].id])
    const queue = [st.sectors[0].id]
    while (queue.length) {
      const cur = st.sectorsById[queue.shift()]
      for (const nid of cur.neighbors) {
        const nb = st.sectorsById[nid]
        assert.ok(nb && nb.neighbors.includes(cur.id), `Non-symmetric edge ${cur.id}-${nid} in ${w.id}`)
        if (!visited.has(nid)) {
          visited.add(nid)
          queue.push(nid)
        }
      }
    }
    assert.equal(visited.size, st.sectors.length, `Disconnected sector map in ${w.id}`)
  }

  assert.deepEqual(splits, { train: 10, sanity: 1, holdout: 1 })
})

test('all 5 baselineCodebase styles typecheck cleanly and define foreman, defense_ai, and surveyor directives', () => {
  const world = engine.WORLDS[0]
  const fid = world.factions[0].id
  for (const style of STYLES) {
    const cb = engine.baselineCodebase(world, fid, style)
    assert.equal(typeof cb.doctrine, 'string')
    assert.equal(typeof cb.strategy, 'string')
    assert.equal(typeof cb.directives, 'object')
    for (const role of ['foreman', 'defense_ai', 'surveyor']) {
      assert.ok(typeof cb.directives[role] === 'string' && cb.directives[role].length > 20, `Missing ${role} directive for ${style}`)
    }
    const typeErrors = checkFactionDoctrine(cb.doctrine)
    assert.deepEqual(typeErrors, [], `Type errors in ${style} doctrine: ${typeErrors.join('; ')}`)
  }
})

test('strict fog-of-war hides unsurveyed sectors, blocks mining/raiding them, and reveals them after survey', () => {
  const world = engine.WORLDS[10] // sanity world
  const st = engine.createWorld(world, 77)
  const fid = world.factions[0].id
  const rivalId = world.factions[1].id
  const rivalHomeId = st.colonies[rivalId].homeSectorId

  const obs0 = engine.observeFaction(st, fid)
  const unexplored = obs0.nodes.filter((n) => !n.explored)
  assert.ok(unexplored.length >= 10, 'Most frontier sectors should start unexplored')

  for (const u of unexplored) {
    assert.equal(u.visible, false)
    assert.equal(u.veins, undefined, `Fog leak: veins exposed on unsurveyed ${u.id}`)
    assert.equal(u.relics, undefined, `Fog leak: relics exposed on unsurveyed ${u.id}`)
    assert.equal(u.owner, undefined, `Fog leak: owner exposed on unsurveyed ${u.id}`)
    assert.equal(u.structures, undefined, `Fog leak: structures exposed on unsurveyed ${u.id}`)
    assert.equal(u.wildlife, undefined, `Fog leak: wildlife exposed on unsurveyed ${u.id}`)
  }

  // Rival home should not leak into visibleEnemies before surveying
  assert.ok(!obs0.visibleEnemies.some((e) => e.sectorId === rivalHomeId), 'Rival home leaked through fog-of-war')

  // Pick an adjacent unexplored sector
  const adjUnexplored = obs0.nodes.find((n) => !n.explored && n.adjacentToOwned)
  assert.ok(adjUnexplored, 'Should have an adjacent unexplored frontier sector')

  // Attempting to mine or raid an unsurveyed sector must be rejected
  const blocked = engine.applyFactionActions(st, fid, [
    { type: 'mine', target: adjUnexplored.id, item: 'titanium' },
    { type: 'raid', target: adjUnexplored.id },
  ])
  assert.equal(blocked.applied, 0)
  assert.equal(blocked.rejected, 2)

  // Surveying reveals veins, relics, wildlife, owner, structures
  const survRes = engine.applyFactionActions(st, fid, [{ type: 'survey', target: adjUnexplored.id }])
  assert.equal(survRes.applied, 1)
  const obs1 = engine.observeFaction(st, fid)
  const revealed = obs1.nodes.find((n) => n.id === adjUnexplored.id)
  assert.equal(revealed.explored, true)
  assert.equal(revealed.visible, true)
  assert.ok(revealed.veins && typeof revealed.veins.titanium === 'number')
  assert.ok(typeof revealed.relics === 'number')
  assert.ok(revealed.structures && typeof revealed.structures.turrets === 'number')
  assert.ok(revealed.wildlife && typeof revealed.wildlife.strength === 'number')
})

test('power grid brownout, oxygen/heat survival attrition, storm shielding, trade synergy, raids, and messaging invariants', () => {
  const world = engine.WORLDS[1] // cryo-europa-rift (severe cryo-blizzards)
  const st = engine.createWorld(world, 55)
  const [f0, f1] = world.factions.map((f) => f.id)
  const c0 = st.colonies[f0]
  const c1 = st.colonies[f1]

  // 1. Trade offer + atomic acceptance with 15% synergy dividend
  const ti0Before = c0.resources.titanium
  const cr0Before = c0.resources.crystal
  const ti1Before = c1.resources.titanium
  const cr1Before = c1.resources.crystal

  const offerRes = engine.applyFactionActions(st, f0, [
    { type: 'trade_offer', target: f1, item: 'titanium', amount: 10, meta: { want: 'crystal', wantAmount: 10 } },
  ])
  assert.equal(offerRes.applied, 1)
  const obs1 = engine.observeFaction(st, f1)
  assert.equal(obs1.extra.incomingTrades.length, 1)

  const acceptRes = engine.applyFactionActions(st, f1, [
    { type: 'trade_offer', target: f0, item: 'crystal', amount: 10, meta: { acceptOfferId: obs1.extra.incomingTrades[0].id } },
  ])
  assert.equal(acceptRes.applied, 1)
  assert.equal(c0.resources.titanium, ti0Before - 10)
  assert.equal(c0.resources.crystal, cr0Before + 11.5)
  assert.equal(c1.resources.crystal, cr1Before - 10)
  assert.equal(c1.resources.titanium, ti1Before + 11.5)
  assert.equal(c0.stats.tradesCompleted, 1)
  assert.equal(c1.stats.tradesCompleted, 1)

  // 2. Messaging delivers to target mailbox
  const msgRes = engine.applyFactionActions(st, f0, [{ type: 'message', target: f1, message: 'Hold the eastern rift.' }])
  assert.equal(msgRes.applied, 1)
  assert.ok(engine.observeFaction(st, f1).mailbox.some((m) => m.text.includes('eastern rift')))

  // 3. Storm shielding mitigates heat/oxygen drop compared to unshielded colony
  st.weather.status = 'active'
  st.weather.remainingTicks = 2
  st.weather.affectedZone = 'all'
  c0.resources.heat = 70
  c1.resources.heat = 70
  c0.resources.energy = 60
  c0.resources.crystal = 30
  const shRes = engine.applyFactionActions(st, f0, [{ type: 'shield_storm' }])
  assert.equal(shRes.applied, 1)
  assert.ok(st.sectorsById[c0.homeSectorId].structures.shieldTicks >= 3)
  engine.stepWorld(st)
  assert.ok(c0.resources.heat > c1.resources.heat, `Shielded colony heat (${c0.resources.heat}) should exceed unshielded (${c1.resources.heat})`)

  // 4. Brownout & hypoxia/freeze attrition invariants
  const home0 = st.sectorsById[c0.homeSectorId]
  home0.structures.reactors = 0
  home0.structures.turrets = 4
  c0.resources.energy = 0
  c0.resources.oxygen = 0
  c0.resources.biomass = 0
  c0.resources.heat = 5
  const popBefore = c0.population
  engine.stepWorld(st)
  assert.equal(c0.brownout, true, 'Colony with 0 energy and power deficit must enter brownout')
  assert.ok(c0.stats.brownoutTicks >= 1)
  assert.ok(c0.population < popBefore, 'Hypoxia + freeze must cause population attrition')
  assertStateInvariants(st)

  // 5. Wildlife nest raid clears nest and grants biomass salvage
  const st2 = engine.createWorld(world, 88)
  const fa = world.factions[0].id
  const homeA = st2.sectorsById[st2.colonies[fa].homeSectorId]
  const adjSector = st2.sectorsById[homeA.neighbors[0]]
  adjSector.owner = null
  adjSector.surveyedBy[fa] = true
  adjSector.wildlife.strength = 8
  // Add extra combat drones for guaranteed win
  st2.drones.push(
    { id: 'DX1', factionId: fa, role: 'combat', sectorId: homeA.id, hp: 28, maxHp: 28, busy: false },
    { id: 'DX2', factionId: fa, role: 'combat', sectorId: homeA.id, hp: 28, maxHp: 28, busy: false },
  )
  const bioBefore = st2.colonies[fa].resources.biomass
  const raidRes = engine.applyFactionActions(st2, fa, [{ type: 'raid', target: adjSector.id }])
  assert.equal(raidRes.applied, 1)
  assert.equal(adjSector.wildlife.strength, 0)
  assert.equal(adjSector.owner, fa)
  assert.ok(st2.colonies[fa].resources.biomass > bioBefore)
  assertStateInvariants(st2)

  // 6. Rival outpost raid loots titanium/crystal and respects turret defenses
  const fb = world.factions[1].id
  const rivalOutpost = st2.sectorsById[adjSector.neighbors.find((nid) => nid !== homeA.id)]
  rivalOutpost.owner = fb
  rivalOutpost.surveyedBy[fa] = true
  rivalOutpost.structures = { reactors: 0, habitats: 0, turrets: 0, shieldTicks: 0 }
  rivalOutpost.wildlife.strength = 0
  st2.colonies[fb].resources.titanium = 50
  st2.colonies[fb].resources.crystal = 40
  const tiABefore = st2.colonies[fa].resources.titanium
  const rivalRaid = engine.applyFactionActions(st2, fa, [{ type: 'raid', target: rivalOutpost.id }])
  assert.equal(rivalRaid.applied, 1)
  assert.ok(st2.colonies[fa].stats.raidsWon >= 1)
  assert.ok(st2.colonies[fa].resources.titanium > tiABefore)
  assertStateInvariants(st2)
})

test('runMatch is strictly deterministic for identical seeds and distinct across seeds', async () => {
  const world = engine.WORLDS[10] // col-11-frontier-proving-ground
  const m1 = await runMatch(engine, world, { seed: 2026 })
  const m2 = await runMatch(engine, world, { seed: 2026 })
  const m3 = await runMatch(engine, world, { seed: 9099 })

  assert.deepEqual(m1.standings, m2.standings)
  assert.equal(m1.winnerId, m2.winnerId)
  assert.deepEqual(m1.telemetry, m2.telemetry)
  assert.deepEqual(m1.timeline, m2.timeline)
  // Different seeds should not produce identical match traces
  assert.notDeepEqual(m1.standings, m3.standings)
})

test('all 12 hostile frontier worlds complete cleanly via runMatch with zero runtime/type errors and active delegations', async () => {
  for (let i = 0; i < engine.WORLDS.length; i++) {
    const world = engine.WORLDS[i]
    const result = await runMatch(engine, world, { seed: 500 + i * 17 })

    assert.equal(result.worldId, world.id)
    assert.equal(result.family, 'colony-frontier')
    assert.ok(result.winnerId, `No winner in ${world.id}`)
    assert.equal(result.standings.length, world.factions.length)
    assert.ok(result.standings[0].score > 0, `Winner score must be positive in ${world.id}`)
    assert.ok(result.ticksPlayed >= 10, `Match ended too early in ${world.id}`)

    // Verify standings sorted descending among alive colonies
    for (let k = 1; k < result.standings.length; k++) {
      const prev = result.standings[k - 1]
      const cur = result.standings[k]
      if (prev.alive === cur.alive) {
        assert.ok(prev.score >= cur.score, `Standings not sorted in ${world.id}`)
      }
    }

    for (const f of world.factions) {
      const tel = result.telemetry[f.id]
      assert.deepEqual(tel.typeErrors, [], `Type errors for ${f.id} in ${world.id}`)
      assert.deepEqual(tel.runtimeErrors, [], `Runtime errors for ${f.id} in ${world.id}: ${tel.runtimeErrors.join('; ')}`)
      assert.ok(tel.actionsApplied >= 15, `Too few actions applied (${tel.actionsApplied}) for ${f.id} in ${world.id}`)
      assert.ok(tel.delegations >= 15, `Too few worker delegations (${tel.delegations}) for ${f.id} in ${world.id}`)
    }
  }
})

test('every strong style (balanced, industrial, raider, eco_fortress) decisively outperforms weak_baseline', async () => {
  const testWorlds = [engine.WORLDS[0], engine.WORLDS[10], engine.WORLDS[11]] // train, sanity, holdout
  const strongStyles = ['balanced', 'industrial', 'raider', 'eco_fortress']

  for (const style of strongStyles) {
    let strongScoreSum = 0
    let weakScoreSum = 0
    let strongWins = 0

    for (let wi = 0; wi < testWorlds.length; wi++) {
      const world = testWorlds[wi]
      const strongFid = world.factions[0].id
      const codebases = {}
      for (const f of world.factions) {
        codebases[f.id] = engine.baselineCodebase(world, f.id, f.id === strongFid ? style : 'weak_baseline')
      }
      const res = await runMatch(engine, world, { codebases, seed: 300 + wi * 11 })
      const strongRow = res.standings.find((s) => s.factionId === strongFid)
      const weakRows = res.standings.filter((s) => s.factionId !== strongFid)
      const avgWeak = weakRows.reduce((a, b) => a + b.score, 0) / weakRows.length

      strongScoreSum += strongRow.score
      weakScoreSum += avgWeak
      if (res.winnerId === strongFid) strongWins += 1
    }

    assert.equal(
      strongWins,
      testWorlds.length,
      `Expected ${style} to win all ${testWorlds.length} matches vs weak_baseline, won ${strongWins} (${strongScoreSum.toFixed(1)} vs ${weakScoreSum.toFixed(1)})`,
    )
    assert.ok(
      strongScoreSum > weakScoreSum * 1.4,
      `Expected ${style} (${strongScoreSum.toFixed(1)}) to beat weak_baseline (${weakScoreSum.toFixed(1)}) by >40%`,
    )
  }
})

test('emergent world events, morale effectiveness, private secret agendas, and multi-agent synergy combos', () => {
  const world = engine.WORLDS[0]
  const st = engine.createWorld(world, 404)
  const [f0, f1] = world.factions.map((f) => f.id)

  // 1. Secret agendas are assigned, private to each faction, and award bonus points on completion
  const obs0 = engine.observeFaction(st, f0)
  const obs1 = engine.observeFaction(st, f1)
  assert.ok(obs0.extra.secretAgenda && typeof obs0.extra.secretAgenda.id === 'string')
  assert.ok(obs0.extra.secretAgenda.bonusPoints > 0)
  assert.equal(obs0.extra.secretAgenda.completed, false)
  assert.equal(obs0.extra.rivals.every((r) => r.secretAgenda === undefined), true, 'Rival secret agendas must not leak')
  assert.ok(obs1.extra.secretAgenda && typeof obs1.extra.secretAgenda.id === 'string')

  // Complete f0's secret agenda and verify score boost + morale boost
  const scoreBefore = engine.scoreWorld(st).standings.find((s) => s.factionId === f0).score
  const ag0 = st.colonies[f0].secretAgenda
  if (ag0.id === 'deep_excavator') st.colonies[f0].stats.minedTotal = ag0.target + 10
  else if (ag0.id === 'frontier_apex') st.colonies[f0].stats.wildlifeCleared = ag0.target + 1
  else if (ag0.id === 'trade_architect') st.colonies[f0].population = ag0.target + 2
  else if (ag0.id === 'storm_bastion') st.colonies[f0].stats.stormsShielded = ag0.target + 1
  else if (ag0.id === 'relic_hunter') st.colonies[f0].resources.relics = ag0.target
  else if (ag0.id === 'deep_surveyor') st.colonies[f0].stats.sectorsSurveyed = ag0.target
  const agendaStep = engine.stepWorld(st)
  assert.equal(st.colonies[f0].secretAgenda.completed, true)
  assert.ok(agendaStep.tickEvents.some((e) => e.type === 'secret_agenda_completed' && e.factionId === f0))
  const scoreAfter = engine.scoreWorld(st).standings.find((s) => s.factionId === f0).score
  assert.ok(scoreAfter >= scoreBefore + ag0.bonusPoints - 5, 'Completed secret agenda should award bonus points')

  // 2. Morale / Cohesion affects mining effectiveness (inspired >= 80 vs shaken < 40)
  const stM = engine.createWorld(world, 505)
  const homeId = stM.colonies[f0].homeSectorId
  stM.sectorsById[homeId].veins.titanium = 100
  stM.colonies[f0].morale = 90
  const obsInsp = engine.observeFaction(stM, f0)
  assert.equal(obsInsp.extra.moraleTier, 'inspired')
  assert.ok(obsInsp.extra.moraleEffectiveness > 1.0)
  const tiBeforeHigh = stM.colonies[f0].resources.titanium
  engine.applyFactionActions(stM, f0, [{ type: 'mine', target: homeId, item: 'titanium' }])
  const gainHigh = stM.colonies[f0].resources.titanium - tiBeforeHigh

  const stM2 = engine.createWorld(world, 505)
  stM2.sectorsById[homeId].veins.titanium = 100
  stM2.colonies[f0].morale = 25
  const obsLow = engine.observeFaction(stM2, f0)
  assert.equal(obsLow.extra.moraleTier, 'fractured')
  assert.ok(obsLow.extra.moraleEffectiveness < 1.0)
  const tiBeforeLow = stM2.colonies[f0].resources.titanium
  engine.applyFactionActions(stM2, f0, [{ type: 'mine', target: homeId, item: 'titanium' }])
  const gainLow = stM2.colonies[f0].resources.titanium - tiBeforeLow
  assert.ok(gainHigh > gainLow, `Inspired mining (${gainHigh}) must outperform fractured morale (${gainLow})`)

  // 3. Same-tick Synergy Combo: survey + mine same sector logs in tickEvents and grants bonus
  const stC = engine.createWorld(world, 606)
  const obsC0 = engine.observeFaction(stC, f0)
  const unexp = obsC0.nodes.find((n) => !n.explored && n.adjacentToOwned)
  assert.ok(unexp)
  stC.sectorsById[unexp.id].wildlife.strength = 0
  stC.sectorsById[unexp.id].veins.titanium = 50
  stC.colonies[f0].resources.energy = 40
  const comboAct = engine.applyFactionActions(stC, f0, [
    { type: 'survey', target: unexp.id },
    { type: 'mine', target: unexp.id, item: 'titanium' },
  ])
  assert.equal(comboAct.applied, 2)
  assert.ok(comboAct.events.some((e) => e.type === 'synergy_combo' && e.combo === 'survey_mine'))
  const comboStep = engine.stepWorld(stC)
  assert.ok(
    comboStep.tickEvents.some((e) => e.type === 'synergy_combo' && e.combo === 'survey_mine'),
    'Synergy combo must be logged in stepWorld tickEvents',
  )
  assert.ok(stC.colonies[f0].stats.synergyCombos >= 1)

  // 4. Cascading Emergent World Events trigger deterministically across mid-match ticks
  const stE = engine.createWorld(world, 707)
  const seenKinds = new Set()
  for (let t = 0; t < world.maxTicks; t++) {
    const { tickEvents, done } = engine.stepWorld(stE)
    const obsE = engine.observeFaction(stE, f0)
    if (obsE.extra.worldEvent) seenKinds.add(obsE.extra.worldEvent.kind)
    for (const ev of tickEvents) {
      if (ev.type === 'world_event_started') seenKinds.add(ev.kind)
    }
    assertStateInvariants(stE)
    if (done) break
  }
  assert.ok(seenKinds.size >= 2, `Expected >=2 cascading emergent world events, saw: ${[...seenKinds].join(', ')}`)
  for (const k of seenKinds) {
    assert.ok(['geothermal_surge', 'meteor_shower', 'wildlife_migration'].includes(k))
  }
})

test('gridSolver Coding API exposes thermodynamic bus topology, 2-tick storm forecast, vein depletion, and strict fog-of-war', () => {
  const world = engine.WORLDS[1] // col-02-cryo-europa-rift (severe cryo-blizzards)
  const st = engine.createWorld(world, 909)
  const fid = world.factions[0].id

  const obs0 = engine.observeFaction(st, fid)
  const grid = obs0.extra.gridSolver
  assert.ok(grid && typeof grid === 'object', 'obs.extra.gridSolver must exist')
  assert.equal(typeof grid.powerGen, 'number')
  assert.equal(typeof grid.powerDraw, 'number')
  assert.equal(typeof grid.netPowerFlow, 'number')
  assert.ok(grid.thermalLoad && typeof grid.thermalLoad.netThermalDelta === 'number')
  assert.ok(grid.oxygenDelta && typeof grid.oxygenDelta.netOxygenDelta === 'number')
  assert.ok(grid.veinDepletionRate && typeof grid.veinDepletionRate.titaniumPerMine === 'number')
  assert.equal(grid.stormImpactForecast.length, 2, 'stormImpactForecast must provide 2-tick lookahead')
  assert.equal(grid.stormImpactForecast[0].tickOffset, 1)
  assert.equal(grid.stormImpactForecast[1].tickOffset, 2)

  // Strict fog-of-war: unsurveyed sectors must NOT leak into gridSolver.busTopology or sectorRates
  const unsurveyedIds = new Set(obs0.nodes.filter((n) => !n.explored).map((n) => n.id))
  assert.ok(unsurveyedIds.size >= 10)
  for (const bus of grid.busTopology) {
    assert.ok(!unsurveyedIds.has(bus.sectorId), `Fog leak: unsurveyed sector ${bus.sectorId} in gridSolver.busTopology`)
    assert.equal(typeof bus.powerGen, 'number')
    assert.equal(typeof bus.powerDraw, 'number')
    assert.equal(typeof bus.thermalLoad, 'number')
    assert.equal(typeof bus.oxygenDelta, 'number')
    assert.ok(bus.veinDepletionRate && typeof bus.veinDepletionRate.depletionRate === 'number')
    assert.equal(bus.stormImpactForecast.length, 2)
  }
  for (const sid of Object.keys(grid.veinDepletionRate.sectorRates)) {
    assert.ok(!unsurveyedIds.has(sid), `Fog leak: unsurveyed sector ${sid} in veinDepletionRate.sectorRates`)
  }

  // Trigger imminent storm (etaTicks=1) and verify 2-tick forecast detects unshielded impact vs shielded mitigation
  st.weather.status = 'warning'
  st.weather.etaTicks = 1
  const obsPre = engine.observeFaction(st, fid)
  const f1Unshielded = obsPre.extra.gridSolver.stormImpactForecast[0]
  assert.equal(f1Unshielded.stormActive, true)
  assert.ok(f1Unshielded.projectedHeatDrop < 0, 'Imminent storm must forecast negative heat drop')
  assert.ok(f1Unshielded.unshieldedSectors >= 1)

  // Activate colony storm shield and confirm forecast reflects mitigated heat drop & 0 unshielded sectors
  st.colonies[fid].resources.energy = 80
  st.colonies[fid].resources.crystal = 40
  engine.applyFactionActions(st, fid, [{ type: 'shield_storm' }])
  const obsShielded = engine.observeFaction(st, fid)
  const f1Shielded = obsShielded.extra.gridSolver.stormImpactForecast[0]
  assert.equal(f1Shielded.unshieldedSectors, 0)
  assert.ok(f1Shielded.projectedHeatDrop > f1Unshielded.projectedHeatDrop, 'Shielding must improve forecasted heat delta')

  // Verify strong baseline doctrine uses gridSolver thermodynamic forecasting & capacity budgeting
  const cb = engine.baselineCodebase(world, fid, 'industrial')
  assert.ok(cb.doctrine.includes('gridSolver'))
  assert.ok(cb.doctrine.includes('stormImpactForecast'))
  assert.ok(cb.doctrine.includes('marginalReactorGain'))
  assert.ok(cb.doctrine.includes('veinDepletionRate'))
  assert.deepEqual(checkFactionDoctrine(cb.doctrine), [])
})
