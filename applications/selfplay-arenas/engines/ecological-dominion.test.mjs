import test from 'node:test'
import assert from 'node:assert/strict'
import * as engine from './ecological-dominion.mjs'
import { validateEngineFamily } from '../core/contract.mjs'
import { checkFactionDoctrine, runMatch } from '../core/harness.mjs'

test('contract validation, metadata, and 12-world catalog invariants', () => {
  const errors = validateEngineFamily(engine)
  assert.deepEqual(errors, [], `Contract errors: ${errors.join('; ')}`)

  assert.equal(engine.FAMILY_ID, 'ecological-dominion')
  assert.equal(engine.FAMILY_META.id, 'ecological-dominion')
  assert.deepEqual(engine.FAMILY_META.roles, ['forager', 'hunter', 'brood_queen'])
  assert.equal(engine.WORLDS.length, 12)

  const splitCounts = { train: 0, sanity: 0, holdout: 0 }
  engine.WORLDS.forEach((w, idx) => {
    const prefix = `eco-${String(idx + 1).padStart(2, '0')}-`
    assert.ok(w.id.startsWith(prefix), `Expected ${w.id} to start with ${prefix}`)
    assert.ok(Object.hasOwn(splitCounts, w.split), `Unexpected split ${w.split} on ${w.id}`)
    splitCounts[w.split]++
    assert.ok(w.factions.length >= 3 && w.factions.length <= 5, `${w.id} must have 3-5 factions`)

    const state = engine.createWorld(w, 101 + idx)
    assert.ok(state.habitats.length >= 16 && state.habitats.length <= 24, `${w.id} habitats out of 16-24 range`)

    // Verify undirected graph symmetry, no self-loops, and full connectivity
    const byId = new Map(state.habitats.map((h) => [h.id, h]))
    for (const h of state.habitats) {
      assert.ok(!h.neighbors.includes(h.id), `${w.id}:${h.id} has self-loop`)
      assert.ok(h.neighbors.length >= 1, `${w.id}:${h.id} is isolated`)
      for (const nid of h.neighbors) {
        const nb = byId.get(nid)
        assert.ok(nb, `${w.id}:${h.id} references unknown neighbor ${nid}`)
        assert.ok(nb.neighbors.includes(h.id), `${w.id} edge ${h.id}-${nid} not symmetric`)
      }
    }
    const visited = new Set([state.habitats[0].id])
    const q = [state.habitats[0].id]
    while (q.length) {
      const cur = byId.get(q.shift())
      for (const nid of cur.neighbors) {
        if (!visited.has(nid)) {
          visited.add(nid)
          q.push(nid)
        }
      }
    }
    assert.equal(visited.size, state.habitats.length, `${w.id} habitat graph is not connected`)
  })

  assert.deepEqual(splitCounts, { train: 10, sanity: 1, holdout: 1 })
})

test('all 5 baseline styles pass TypeScript doctrine typecheck with zero errors', () => {
  const styles = ['weak_baseline', 'balanced', 'swarm_expand', 'apex_predator', 'adaptive_migrator']
  const world = engine.WORLDS[0]
  const fid = world.factions[0].id
  for (const style of styles) {
    const cb = engine.baselineCodebase(world, fid, style)
    assert.equal(typeof cb.doctrine, 'string')
    assert.ok(cb.doctrine.includes('ctx.delegate'), `${style} doctrine should use ctx.delegate`)
    assert.equal(typeof cb.directives, 'object')
    assert.equal(typeof cb.strategy, 'string')
    const errs = checkFactionDoctrine(cb.doctrine)
    assert.deepEqual(errs, [], `Typecheck errors for style ${style}: ${errs.join('; ')}`)
  }
})

test('strict fog-of-war: occupied + adjacent only, stealth concealment, and non-leaking pheromone signals', () => {
  const world = engine.WORLDS[9] // 24-habitat Pangaea world
  const state = engine.createWorld(world, 77)
  const f0 = world.factions[0].id
  const f1 = world.factions[1].id

  const obs = engine.observeFaction(state, f0)
  const habById = new Map(state.habitats.map((h) => [h.id, h]))

  // Compute ground-truth occupied + adjacent habitats
  const occupied = new Set()
  for (const b of state.broods) {
    if (b.factionId === f0 && b.population > 0) occupied.add(b.habitatId)
  }
  for (const h of state.habitats) {
    if (h.nest?.owner === f0) occupied.add(h.id)
  }
  const expectedVisible = new Set(occupied)
  for (const hid of occupied) {
    for (const nid of habById.get(hid).neighbors) expectedVisible.add(nid)
  }

  assert.ok(expectedVisible.size < state.habitats.length, 'Test world must have hidden habitats outside vision')
  const observedIds = new Set(obs.nodes.map((n) => n.id))
  assert.deepEqual(observedIds, expectedVisible, 'Observed nodes must match occupied U adjacent exactly')

  // Every visible enemy and ally must reside in expectedVisible
  for (const e of obs.visibleEnemies) {
    assert.ok(expectedVisible.has(e.habitatId), `Leaked enemy in hidden habitat ${e.habitatId}`)
  }
  for (const a of obs.visibleAllies) {
    assert.ok(expectedVisible.has(a.habitatId), `Leaked ally in hidden habitat ${a.habitatId}`)
  }

  // Pick a strictly hidden habitat (2+ hops away) and place an enemy + strong pheromone there
  const adjacentOnly = [...expectedVisible].filter((id) => !occupied.has(id))
  let twoHopId = null
  let viaAdjId = null
  for (const adj of adjacentOnly) {
    for (const cand of habById.get(adj).neighbors) {
      if (!expectedVisible.has(cand)) {
        twoHopId = cand
        viaAdjId = adj
        break
      }
    }
    if (twoHopId) break
  }
  assert.ok(twoHopId && viaAdjId, 'Expected a 2-hop hidden habitat')

  state.broods.push({
    id: 'secret_enemy_brood',
    factionId: f1,
    habitatId: twoHopId,
    population: 25,
    burrowed: false,
    venomTicks: 0,
    enteredTick: 0,
  })
  habById.get(twoHopId).pheromones[f1] = { kind: 'rally', strength: 5, tick: 0 }
  state.eventLog.push({
    tick: 0,
    kind: 'hunt',
    habitatId: twoHopId,
    factions: [f1],
    text: `Secret battle at ${twoHopId}`,
  })

  const obs2 = engine.observeFaction(state, f0)
  assert.ok(!obs2.nodes.some((n) => n.id === twoHopId), 'Hidden 2-hop node leaked into obs.nodes')
  assert.ok(!obs2.visibleEnemies.some((e) => e.id === 'secret_enemy_brood'), 'Hidden 2-hop enemy leaked')
  assert.ok(!obs2.events.some((ev) => ev.habitatId === twoHopId), 'Hidden 2-hop event leaked')
  // Pheromone signal SHOULD be detected via adjacent node without leaking twoHopId!
  const sig = obs2.extra.pheromoneSignals.find((s) => s.viaNeighborId === viaAdjId && s.kind === 'rally')
  assert.ok(sig, 'Hive Swarm / hive_sense should detect strong 2-hop pheromone scent via adjacent node')
  assert.equal(sig.habitatId, undefined, 'Pheromone signal must not leak hidden habitatId')

  // Adjacent camouflage & burrow stealth test
  state.factions[f0].traits.hive_sense = 0
  state.factions[f1].traits.camouflage = 2
  const hiddenAdjBrood = {
    id: 'camo_adj_brood',
    factionId: f1,
    habitatId: viaAdjId,
    population: 12,
    burrowed: false,
    venomTicks: 0,
    enteredTick: 0,
  }
  state.broods.push(hiddenAdjBrood)
  const obsCamoHidden = engine.observeFaction(state, f0)
  assert.ok(!obsCamoHidden.visibleEnemies.some((e) => e.id === 'camo_adj_brood'), 'High-camouflage adjacent enemy should be concealed from hive_sense=0')

  state.factions[f0].traits.hive_sense = 2
  const obsCamoSpotted = engine.observeFaction(state, f0)
  assert.ok(obsCamoSpotted.visibleEnemies.some((e) => e.id === 'camo_adj_brood'), 'hive_sense>=2 should spot camouflaged adjacent enemy')
})

test('all 9 actions, symbiosis lifecycle, betrayal, burrow protection, and rejections work accurately', () => {
  const world = engine.WORLDS[10] // eco-11-sanity-tidepool
  const state = engine.createWorld(world, 33)
  const [f0, f1] = world.factions.map((f) => f.id)
  const habById = new Map(state.habitats.map((h) => [h.id, h]))

  const b0 = state.broods.find((b) => b.factionId === f0)
  const homeHab = habById.get(b0.habitatId)
  const adjId = homeHab.neighbors[0]
  const farHab = state.habitats.find((h) => h.id !== homeHab.id && !homeHab.neighbors.includes(h.id))

  // Give generous starting genes/biomass to exercise mutations & spawns
  state.factions[f0].genes = 40
  state.factions[f0].biomass = 120

  // 1) forage, spawn_brood, mark_pheromone, mutate_trait, form_symbiosis, message + invalid rejections
  const r1 = engine.applyFactionActions(state, f0, [
    { type: 'forage', actorId: b0.id },
    { type: 'forage', actorId: b0.id }, // should reject: same brood already acted
    { type: 'spawn_brood', target: homeHab.id, amount: 8, meta: { upgradeNest: true } },
    { type: 'mark_pheromone', target: homeHab.id, item: 'food' },
    { type: 'mutate_trait', item: 'armor' },
    { type: 'mutate_trait', item: 'invalid_trait' }, // should reject
    { type: 'form_symbiosis', target: f1 },
    { type: 'message', target: f1, message: 'Peace on the reefs!' },
  ])
  assert.equal(r1.applied, 6)
  assert.equal(r1.rejected, 2)
  assert.equal(state.factions[f0].traits.armor, 1)
  assert.equal(homeHab.pheromones[f0].kind, 'food')
  assert.equal(homeHab.nest.level, 2)
  assert.ok(state.factions[f1].mailbox.some((m) => m.text.includes('Peace on the reefs!')))

  // 2) f1 accepts symbiosis offer -> becomes active
  const rAccept = engine.applyFactionActions(state, f1, [{ type: 'form_symbiosis', target: f0 }])
  assert.equal(rAccept.applied, 1)
  const obsF0 = engine.observeFaction(state, f0)
  assert.ok(obsF0.extra.activeSymbiosis.includes(f1), 'Symbiosis pact should now be active')

  // 3) migrate split to adjacent + reject non-adjacent
  const b0Second = state.broods.find((b) => b.factionId === f0 && b.id !== b0.id)
  const rMig = engine.applyFactionActions(state, f0, [
    { type: 'migrate', actorId: b0.id, to: farHab.id }, // invalid non-adjacent -> rejected
    { type: 'migrate', actorId: b0.id, to: adjId, amount: 6 }, // valid split
    { type: 'burrow', actorId: b0Second.id },
  ])
  assert.equal(rMig.applied, 2)
  assert.equal(rMig.rejected, 1)
  assert.equal(b0Second.burrowed, true)

  // 4) Place f1 brood in same habitat as f0 and execute hunt -> triggers betrayal + prey damage + harvest
  const preyBrood = {
    id: 'test_prey',
    factionId: f1,
    habitatId: adjId,
    population: 14,
    burrowed: false,
    venomTicks: 0,
    enteredTick: 0,
  }
  state.broods.push(preyBrood)
  const hunterBrood = state.broods.find((b) => b.factionId === f0 && b.habitatId === adjId)
  const bioBefore = state.factions[f0].biomass
  const rHunt = engine.applyFactionActions(state, f0, [{ type: 'hunt', actorId: hunterBrood.id, target: preyBrood.id }])
  assert.equal(rHunt.applied, 1)
  assert.ok(preyBrood.population < 14, 'Hunt must reduce prey population')
  assert.ok(state.factions[f0].biomass > bioBefore, 'Hunt must harvest prey biomass')
  assert.ok(!engine.observeFaction(state, f0).extra.activeSymbiosis.includes(f1), 'Hunting pact partner must shatter symbiosis')
})

test('biomass, hazard, trait, and population bounds hold across every tick of harsh multi-season simulation', async () => {
  const world = engine.WORLDS[11] // eco-12-holdout-shattered-biosphere (24 habitats, 5 factions, volatile seasons)
  const state = engine.createWorld(world, 999)

  for (let t = 0; t < world.maxTicks; t++) {
    for (const fSpec of world.factions) {
      const obs = engine.observeFaction(state, fSpec.id)
      const acts = []
      if (obs.units.length) {
        const u = obs.units[0]
        acts.push({ type: 'forage', actorId: u.id })
        if (obs.resources.biomass > 25) acts.push({ type: 'spawn_brood', target: u.habitatId, amount: 10 })
      }
      engine.applyFactionActions(state, fSpec.id, acts)
    }
    const { done } = engine.stepWorld(state)

    for (const h of state.habitats) {
      assert.ok(Number.isFinite(h.biomass), `NaN biomass on ${h.id}`)
      assert.ok(h.biomass >= 0 && h.biomass <= h.maxBiomass, `${h.id} biomass ${h.biomass} out of [0, ${h.maxBiomass}]`)
      assert.ok(h.hazard >= 0 && h.hazard <= 10, `${h.id} hazard ${h.hazard} out of [0, 10]`)
      if (h.nest) {
        assert.ok(h.nest.level >= 1 && h.nest.level <= 3, `${h.id} nest level out of [1, 3]`)
      }
    }
    for (const b of state.broods) {
      assert.ok(Number.isFinite(b.population), `NaN population on ${b.id}`)
      assert.ok(b.population >= 1 && b.population <= 120, `${b.id} population ${b.population} out of bounds`)
    }
    for (const f of Object.values(state.factions)) {
      assert.ok(f.biomass >= 0 && f.biomass <= engine.MAX_BIOMASS_STORE, `${f.id} biomass out of bounds`)
      assert.ok(f.genes >= 0 && f.genes <= engine.MAX_GENES_STORE, `${f.id} genes out of bounds`)
      for (const tr of engine.TRAIT_NAMES) {
        assert.ok(f.traits[tr] >= 0 && f.traits[tr] <= engine.MAX_TRAIT_LEVEL, `${f.id} trait ${tr} out of bounds`)
      }
    }
    if (done) break
  }
})

test('determinism: identical world + seed produces identical standings, scores, telemetry, and timeline', async () => {
  const world = engine.WORLDS[4] // eco-05-golden-savanna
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
    const result = await runMatch(engine, world, { seed: 500 + i })

    assert.equal(result.worldId, world.id)
    assert.equal(result.family, 'ecological-dominion')
    assert.equal(result.standings.length, world.factions.length)
    assert.ok(result.winnerId, `${world.id} produced no winnerId`)
    assert.ok(result.standings[0].score > 0, `${world.id} winner has non-positive score`)
    assert.ok(result.ticksPlayed >= 1, `${world.id} played 0 ticks`)

    for (const f of world.factions) {
      const tel = result.telemetry[f.id]
      assert.deepEqual(tel.typeErrors, [], `${world.id}/${f.id} typeErrors: ${tel.typeErrors.join('; ')}`)
      assert.deepEqual(tel.runtimeErrors, [], `${world.id}/${f.id} runtimeErrors: ${tel.runtimeErrors.join('; ')}`)
      assert.ok(tel.delegations > 0, `${world.id}/${f.id} should delegate to weak workers`)
      assert.ok(tel.actionsApplied > 0, `${world.id}/${f.id} applied 0 actions`)
    }
  }
})

test('strong doctrines decisively outperform weak_baseline across worlds and styles', async () => {
  const testCases = [
    { worldIdx: 10, strongStyle: 'balanced' },
    { worldIdx: 0, strongStyle: 'swarm_expand' },
    { worldIdx: 4, strongStyle: 'apex_predator' },
    { worldIdx: 6, strongStyle: 'adaptive_migrator' },
  ]

  let strongWins = 0
  for (const tc of testCases) {
    const world = engine.WORLDS[tc.worldIdx]
    const strongFid = world.factions[0].id
    const codebases = {}
    for (const f of world.factions) {
      codebases[f.id] = engine.baselineCodebase(world, f.id, f.id === strongFid ? tc.strongStyle : 'weak_baseline')
    }
    const res = await runMatch(engine, world, { codebases, seed: 777 + tc.worldIdx })
    const strongRow = res.standings.find((s) => s.factionId === strongFid)
    const weakRows = res.standings.filter((s) => s.factionId !== strongFid)
    const bestWeakScore = Math.max(...weakRows.map((w) => w.score))

    assert.ok(
      strongRow.score > bestWeakScore * 1.4,
      `${world.id} (${tc.strongStyle}): strong score ${strongRow.score} should beat best weak ${bestWeakScore} by >40%`,
    )
    if (res.winnerId === strongFid) strongWins++
  }

  assert.equal(strongWins, testCases.length, 'Every strong doctrine style must win against weak_baseline opponents')
})

test('emergent world events, morale cohesion, private secret agendas, and hunt+pheromone synergy combos', () => {
  const world = engine.WORLDS[0]
  const state = engine.createWorld(world, 777)
  const [f0, f1] = world.factions.map((f) => f.id)

  // 1. Private secret agendas & morale exposed without leaking to rivals
  const obs0 = engine.observeFaction(state, f0)
  assert.ok(obs0.extra.secretAgenda && typeof obs0.extra.secretAgenda.id === 'string')
  assert.equal(obs0.extra.secretAgenda.completed, false)
  assert.ok(obs0.extra.knownFactions.every((k) => k.secretAgenda === undefined), 'Rival secret agendas must stay private')
  assert.ok(obs0.extra.morale >= 0 && obs0.extra.morale <= 100)

  // 2. Same-tick Synergy Combo: hunt + mark_pheromone in same habitat logs in tickEvents!
  const b0 = state.broods.find((b) => b.factionId === f0)
  state.broods.push({
    id: 'combo_prey',
    factionId: f1,
    habitatId: b0.habitatId,
    population: 12,
    burrowed: false,
    venomTicks: 0,
    enteredTick: 0,
  })
  state.factions[f0].biomass = 60
  const comboAct = engine.applyFactionActions(state, f0, [
    { type: 'mark_pheromone', target: b0.habitatId, item: 'danger' },
    { type: 'hunt', actorId: b0.id, target: 'combo_prey' },
  ])
  assert.equal(comboAct.applied, 2)
  assert.ok(comboAct.events.some((e) => e.kind === 'synergy_combo' && e.combo === 'hunt_mark_pheromone'))
  const stepCombo = engine.stepWorld(state)
  assert.ok(
    stepCombo.tickEvents.some((e) => e.kind === 'synergy_combo' && e.combo === 'hunt_mark_pheromone'),
    'hunt+mark_pheromone synergy combo must be logged in stepWorld tickEvents',
  )
  assert.ok(state.factions[f0].stats.synergyCombos >= 1)

  // 3. Complete secret agenda for f0 and verify bonus points & completion
  state.factions[f0].traits.armor = 3
  state.factions[f0].traits.speed = 2
  state.factions[f0].stats.huntsWon = 3
  state.factions[f0].stats.preyHarvested = 20
  state.factions[f0].stats.symbiosisTicks = 6
  state.factions[f0].stats.migrations = 6
  for (let i = 0; i < 4; i++) state.habitats[i].controller = f0
  const agStep = engine.stepWorld(state)
  assert.equal(state.factions[f0].secretAgenda.completed, true)
  assert.ok(agStep.tickEvents.some((e) => e.kind === 'secret_agenda_completed'))
  const standing0 = engine.scoreWorld(state).standings.find((s) => s.factionId === f0)
  assert.equal(standing0.secretAgendaCompleted, true)
  assert.ok(standing0.breakdown.secretAgenda > 0)

  // 4. Cascading Emergent World Events: all 3 event types trigger cleanly and preserve bounds
  const stE = engine.createWorld(world, 888)
  stE.worldEventSchedule = [
    { triggerTick: 2, kind: 'apex_migration_wave' },
    { triggerTick: 6, kind: 'symbiotic_mycelial_bloom' },
    { triggerTick: 10, kind: 'sudden_ash_winter' },
  ]
  const seenKinds = new Set()
  for (let t = 0; t < 16; t++) {
    const { tickEvents, done } = engine.stepWorld(stE)
    const obsE = engine.observeFaction(stE, f0)
    if (obsE.extra.worldEvent) seenKinds.add(obsE.extra.worldEvent.kind)
    for (const ev of tickEvents) {
      if (ev.kind === 'world_event_started') seenKinds.add(ev.eventKind)
    }
    for (const h of stE.habitats) {
      assert.ok(h.hazard >= 0 && h.hazard <= 10, `Hazard out of bounds during worldEvent: ${h.hazard}`)
      assert.ok(h.biomass >= 0 && h.biomass <= h.maxBiomass, `Biomass out of bounds during worldEvent: ${h.biomass}`)
    }
    if (done) break
  }
  assert.deepEqual([...seenKinds].sort(), ['apex_migration_wave', 'sudden_ash_winter', 'symbiotic_mycelial_bloom'])
})

test('bioField Coding API exposes Lotka-Volterra dynamics, pheromone gradients, traitFitnessMatrix, and strict fog-of-war', () => {
  const world = engine.WORLDS[9] // eco-10-pangaea-crucible (24 habitats, 5 species)
  const state = engine.createWorld(world, 616)
  const f0 = world.factions[0].id
  const obs0 = engine.observeFaction(state, f0)
  const bf = obs0.extra.bioField

  assert.ok(bf && typeof bf === 'object', 'obs.extra.bioField must exist')
  assert.equal(Object.keys(bf.habitats).length, obs0.nodes.length, 'bioField.habitats must strictly match visible fog-of-war nodes')
  assert.ok(bf.traitFitnessMatrix && Object.keys(bf.traitFitnessMatrix).length === engine.TRAIT_NAMES.length)
  assert.ok(engine.TRAIT_NAMES.includes(bf.recommendedTrait))

  const visibleIds = new Set(obs0.nodes.map((n) => n.id))
  for (const h of state.habitats) {
    if (!visibleIds.has(h.id)) {
      assert.equal(bf.habitats[h.id], undefined, `Fog leak: hidden habitat ${h.id} appeared in bioField.habitats`)
    }
  }

  for (const [hid, rec] of Object.entries(bf.habitats)) {
    assert.ok(visibleIds.has(hid))
    assert.ok(rec.carryingCapacity >= 32)
    assert.equal(typeof rec.logisticGrowthRate, 'number')
    assert.ok(Number.isFinite(rec.predatorPreyRatio) && rec.predatorPreyRatio >= 0)
    assert.ok(rec.pheromoneGradient && rec.pheromoneGradient.food && rec.pheromoneGradient.danger && rec.pheromoneGradient.rally && rec.pheromoneGradient.territory)
  }

  // Harsh frost season raises armor climateSurvivalLift in traitFitnessMatrix
  const myBrood = state.broods.find((b) => b.factionId === f0)
  const homeHab = state.habitats.find((h) => h.id === myBrood.habitatId)
  homeHab.biome = 'tundra'
  homeHab.hazard = 1
  state.season = 'temperate'
  state.nextSeason = 'temperate'
  const calmArmorLift = engine.observeFaction(state, f0).extra.bioField.traitFitnessMatrix.armor.climateSurvivalLift
  state.season = 'frost'
  homeHab.hazard = 7
  const frostArmorLift = engine.observeFaction(state, f0).extra.bioField.traitFitnessMatrix.armor.climateSurvivalLift
  assert.ok(frostArmorLift > calmArmorLift, `Frost hazard must raise armor climateSurvivalLift (${frostArmorLift} > ${calmArmorLift})`)

  // Carrying capacity headroom reflects overcrowding accurately
  const cap = bf.habitats[homeHab.id].carryingCapacity
  myBrood.population = cap + 5
  const crowded = engine.observeFaction(state, f0).extra.bioField.habitats[homeHab.id]
  assert.ok(crowded.headroom <= -5, `Overcrowded habitat headroom should be negative, got ${crowded.headroom}`)

  // Strong baseline doctrines reference bioField Lotka-Volterra & traitFitnessMatrix APIs
  const cb = engine.baselineCodebase(world, f0, 'adaptive_migrator')
  assert.ok(cb.doctrine.includes('bioField'))
  assert.ok(cb.doctrine.includes('traitFitnessMatrix'))
  assert.ok(cb.doctrine.includes('logisticGrowthRate'))
  assert.ok(cb.doctrine.includes('predatorPreyRatio'))
  assert.ok(cb.doctrine.includes('pheromoneGradient'))
  assert.deepEqual(checkFactionDoctrine(cb.doctrine), [])
})
