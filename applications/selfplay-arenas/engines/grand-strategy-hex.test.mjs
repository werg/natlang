import test from 'node:test'
import assert from 'node:assert/strict'
import { validateEngineFamily } from '../core/contract.mjs'
import { checkFactionDoctrine, runMatch } from '../core/harness.mjs'
import * as engine from './grand-strategy-hex.mjs'

test('validateEngineFamily passes with 0 errors and meets 12-world metadata contract', () => {
  const errors = validateEngineFamily(engine)
  assert.deepEqual(errors, [])

  assert.equal(engine.FAMILY_ID, 'grand-strategy-hex')
  assert.equal(engine.FAMILY_META.id, 'grand-strategy-hex')
  assert.deepEqual(engine.FAMILY_META.roles, ['marshal', 'quartermaster', 'envoy', 'spymaster'])
  assert.equal(engine.WORLDS.length, 12)

  const splits = { train: 0, sanity: 0, holdout: 0 }
  engine.WORLDS.forEach((w, idx) => {
    const prefix = `hex-${String(idx + 1).padStart(2, '0')}-`
    assert.ok(w.id.startsWith(prefix), `World ${w.id} should start with ${prefix}`)
    assert.ok(w.maxTicks >= 24 && w.maxTicks <= 36, `World ${w.id} maxTicks=${w.maxTicks} out of 24..36`)
    assert.ok(w.factions.length >= 3 && w.factions.length <= 5, `World ${w.id} faction count=${w.factions.length}`)
    assert.ok(w.split in splits, `World ${w.id} unexpected split=${w.split}`)
    splits[w.split]++

    // Verify graph size (16-24 territories) and full connectivity
    const st = engine.createWorld(w, 101)
    assert.ok(st.nodes.length >= 16 && st.nodes.length <= 24, `World ${w.id} has ${st.nodes.length} nodes`)
    const visited = new Set([st.nodes[0].id])
    const q = [st.nodes[0].id]
    while (q.length) {
      const cur = st.nodeMap[q.shift()]
      for (const nb of cur.neighbors) {
        if (!visited.has(nb)) {
          visited.add(nb)
          q.push(nb)
        }
      }
    }
    assert.equal(visited.size, st.nodes.length, `World ${w.id} graph must be connected`)
  })

  assert.deepEqual(splits, { train: 10, sanity: 1, holdout: 1 })
})

test('all 5 baseline styles pass TypeScript doctrine typechecking with 0 errors', () => {
  const world = engine.WORLDS[0]
  const fid = world.factions[0].id
  for (const style of ['weak_baseline', 'balanced', 'aggressive', 'diplomatic', 'fortress']) {
    const cb = engine.baselineCodebase(world, fid, style)
    assert.ok(cb.doctrine && typeof cb.doctrine === 'string')
    assert.ok(cb.directives && typeof cb.directives === 'object')
    assert.ok(cb.strategy && typeof cb.strategy === 'string')
    const errs = checkFactionDoctrine(cb.doctrine)
    assert.deepEqual(errs, [], `Style ${style} had type errors: ${errs.join('; ')}`)
  }
})

test('strict fog-of-war hides distant enemy territories and armies, and scouting/pacts reveal them', () => {
  const world = engine.WORLDS[10] // hex-11-ashen-crown-sanity (4-corner symmetric map)
  const state = engine.createWorld(world, 7)
  const northId = world.factions[0].id
  const southId = world.factions[2].id

  const obs = engine.observeFaction(state, northId)
  // Verify FactionCtx expected fields
  for (const key of [
    'tick',
    'maxTicks',
    'personality',
    'objective',
    'resources',
    'units',
    'nodes',
    'visibleEnemies',
    'visibleAllies',
    'mailbox',
    'events',
    'score',
    'extra',
  ]) {
    assert.ok(key in obs, `observeFaction missing field: ${key}`)
  }

  const southCapId = state.factions[southId].capitalId
  assert.ok(southCapId, 'Southhold should have a capital')
  assert.equal(
    obs.nodes.some((n) => n.id === southCapId),
    false,
    'Distant enemy capital must be hidden by fog of war',
  )
  assert.equal(
    obs.visibleEnemies.some((e) => e.factionId === southId && e.nodeId === southCapId),
    false,
    'Distant enemy capital army must be hidden by fog of war',
  )

  // Scout the distant capital -> now visible!
  const scoutRes = engine.applyFactionActions(state, northId, [{ type: 'scout', target: southCapId }])
  assert.equal(scoutRes.applied, 1)
  assert.equal(scoutRes.rejected, 0)
  const obsScouted = engine.observeFaction(state, northId)
  assert.equal(
    obsScouted.nodes.some((n) => n.id === southCapId && n.visibility === 'scouted'),
    true,
    'Scouted territory should become visible',
  )
  assert.equal(
    obsScouted.visibleEnemies.some((e) => e.factionId === southId && e.nodeId === southCapId),
    true,
    'Enemy army on scouted node should become visible',
  )

  // Mutual pact with east faction shares allied intel; breaking pact revokes it and records betrayal
  const eastId = world.factions[1].id
  const eastCapId = state.factions[eastId].capitalId
  assert.equal(obsScouted.nodes.some((n) => n.id === eastCapId), false)

  const p1 = engine.applyFactionActions(state, northId, [{ type: 'propose_pact', target: eastId }])
  const p2 = engine.applyFactionActions(state, eastId, [{ type: 'propose_pact', target: northId }])
  assert.equal(p1.applied, 1)
  assert.equal(p2.applied, 1)

  const obsAllied = engine.observeFaction(state, northId)
  assert.ok(obsAllied.extra.allies.includes(eastId))
  assert.equal(
    obsAllied.nodes.some((n) => n.id === eastCapId && n.visibility === 'ally'),
    true,
    'Allied capital should be revealed via pact intel',
  )
  assert.equal(
    obsAllied.visibleAllies.some((a) => a.factionId === eastId),
    true,
    'Allied units should appear in visibleAllies',
  )

  const brk = engine.applyFactionActions(state, northId, [{ type: 'break_pact', target: eastId }])
  assert.equal(brk.applied, 1)
  assert.equal(state.factions[northId].betrayals, 1)
  assert.ok(state.factions[northId].reputation < 100)
  const obsAfterBetray = engine.observeFaction(state, northId)
  assert.equal(obsAfterBetray.extra.allies.includes(eastId), false)
  assert.equal(obsAfterBetray.nodes.some((n) => n.id === eastCapId), false)
})

test('applyFactionActions validates all 9 actions and cleanly rejects illegal orders', () => {
  const world = engine.WORLDS[0]
  const state = engine.createWorld(world, 19)
  const fid = world.factions[0].id
  const otherId = world.factions[1].id
  const ownUnits = state.units.filter((u) => u.factionId === fid)
  const capId = state.factions[fid].capitalId
  const capNode = state.nodeMap[capId]
  const ownNb = capNode.neighbors.find((id) => state.nodeMap[id].owner === fid)
  const hostileNb = state.nodeMap[ownNb].neighbors.find((id) => state.nodeMap[id].owner !== fid)
  const nonNeighbor = state.nodes.find((n) => n.id !== capId && !capNode.neighbors.includes(n.id)).id

  const res = engine.applyFactionActions(state, fid, [
    // Legal move, attack, fortify, recruit, supply, message
    { type: 'move', actorId: ownUnits[0].id, to: ownNb },
    { type: 'attack', actorId: ownUnits[1].id, to: hostileNb },
    { type: 'fortify', target: capId },
    { type: 'recruit', target: capId, amount: 14 },
    { type: 'supply', target: ownNb, meta: { mode: 'convoy' } },
    { type: 'message', target: otherId, message: 'Respect our frontier.' },
    // Illegal orders:
    { type: 'move', actorId: ownUnits[0].id, to: ownNb }, // double-order same unit
    { type: 'move', actorId: ownUnits[1].id, to: nonNeighbor }, // non-neighbor teleport
    { type: 'fortify', target: nonNeighbor }, // unowned node
    { type: 'message', target: 'nonexistent_faction', message: 'hello' },
    { type: 'teleport_cheat', target: capId }, // unknown action
  ])

  assert.equal(res.applied, 6)
  assert.equal(res.rejected, 5)
  assert.ok(state.factions[otherId].mailbox.some((m) => m.from === fid && m.text.includes('Respect')))

  // Verify supply attrition on a clean state when an army is cut off from capital/depots
  const cutState = engine.createWorld(world, 23)
  const cutUnit = cutState.units.find((u) => u.factionId === fid)
  const isolatedNode = cutState.nodes.find(
    (n) => n.owner === null && !n.neighbors.some((nb) => cutState.nodeMap[nb].owner === fid),
  )
  assert.ok(cutUnit && isolatedNode, 'Should find a unit and an isolated node')
  isolatedNode.owner = fid
  isolatedNode.garrison = 0
  cutUnit.nodeId = isolatedNode.id
  cutUnit.resuppliedUntil = -1
  const beforeStr = cutUnit.strength
  engine.stepWorld(cutState)
  const afterUnit = cutState.units.find((u) => u.id === cutUnit.id)
  assert.ok(afterUnit && afterUnit.supplied === false, 'Cut-off army should be marked unsupplied')
  assert.ok(afterUnit.strength < beforeStr, `Cut-off army should suffer supply attrition (${beforeStr} -> ${afterUnit.strength})`)

  // Emergency supply convoy restores supply and boosts strength/morale
  const preConvoyStr = afterUnit.strength
  const supRes = engine.applyFactionActions(cutState, fid, [
    { type: 'supply', target: isolatedNode.id, meta: { mode: 'convoy' } },
  ])
  assert.equal(supRes.applied, 1)
  assert.equal(afterUnit.supplied, true)
  assert.ok(afterUnit.strength > preConvoyStr)
})

test('all 12 worlds run cleanly via runMatch with deterministic seeds and active delegations', async () => {
  for (const world of engine.WORLDS) {
    const res = await runMatch(engine, world, { seed: 42 })
    assert.equal(res.worldId, world.id)
    assert.equal(res.family, 'grand-strategy-hex')
    assert.ok(res.ticksPlayed > 0 && res.ticksPlayed <= world.maxTicks)
    assert.equal(res.standings.length, world.factions.length)
    assert.ok(res.winnerId, `World ${world.id} must have a winnerId`)
    assert.ok(res.summary.length > 10)

    for (const f of world.factions) {
      const tel = res.telemetry[f.id]
      assert.deepEqual(tel.typeErrors, [], `${world.id}/${f.id} typeErrors`)
      assert.deepEqual(tel.runtimeErrors, [], `${world.id}/${f.id} runtimeErrors: ${tel.runtimeErrors.join('; ')}`)
      assert.ok(tel.delegations > 0, `${world.id}/${f.id} should delegate to workers`)
      assert.ok(tel.actionsApplied > 0, `${world.id}/${f.id} should apply valid actions`)
    }
  }

  // Determinism check on holdout world
  const holdout = engine.WORLDS[11]
  const runA = await runMatch(engine, holdout, { seed: 2026 })
  const runB = await runMatch(engine, holdout, { seed: 2026 })
  assert.deepEqual(runA.standings, runB.standings)
  assert.equal(runA.winnerId, runB.winnerId)
  assert.equal(runA.ticksPlayed, runB.ticksPlayed)
  assert.equal(runA.summary, runB.summary)
})

test('strong codebase with sharp worker directives reliably beats weak_baseline', async () => {
  const testWorlds = [engine.WORLDS[0], engine.WORLDS[4], engine.WORLDS[10], engine.WORLDS[11]]
  let strongWins = 0
  let strongTotalScore = 0
  let weakTotalScore = 0

  for (const world of testWorlds) {
    const strongFid = world.factions[0].id
    const codebases = {}
    for (const f of world.factions) {
      codebases[f.id] =
        f.id === strongFid
          ? engine.baselineCodebase(world, f.id, 'balanced')
          : engine.baselineCodebase(world, f.id, 'weak_baseline')
    }
    const res = await runMatch(engine, world, { codebases, seed: 77 })
    const strongStanding = res.standings.find((s) => s.factionId === strongFid)
    const weakAvg =
      res.standings
        .filter((s) => s.factionId !== strongFid)
        .reduce((sum, s) => sum + s.score, 0) /
      (world.factions.length - 1)

    strongTotalScore += strongStanding.score
    weakTotalScore += weakAvg
    if (res.winnerId === strongFid) strongWins++
  }

  assert.equal(strongWins, testWorlds.length, `Strong codebase should win all ${testWorlds.length} matches against weak_baseline (won ${strongWins})`)
  assert.ok(
    strongTotalScore > weakTotalScore * 1.35,
    `Strong codebase should decisively outscore weak_baseline (${strongTotalScore.toFixed(1)} vs ${weakTotalScore.toFixed(1)})`,
  )

  // Also verify directive sharpness alone helps when two factions run the same strong doctrine
  const sanity = engine.WORLDS[10]
  const sharpFid = sanity.factions[0].id
  const saboteurFid = sanity.factions[2].id
  const baseStrong = engine.baselineCodebase(sanity, sharpFid, 'balanced')
  const weakBase = engine.baselineCodebase(sanity, saboteurFid, 'weak_baseline')

  const directiveTestCodebases = {}
  for (const f of sanity.factions) {
    if (f.id === sharpFid) {
      directiveTestCodebases[f.id] = engine.baselineCodebase(sanity, f.id, 'balanced')
    } else {
      // Same strong doctrine code, but degraded/misaligned weak directives!
      directiveTestCodebases[f.id] = {
        doctrine: baseStrong.doctrine,
        directives: weakBase.directives,
        strategy: 'Strong doctrine sabotaged by poor worker directives',
      }
    }
  }
  const dirMatch = await runMatch(engine, sanity, { codebases: directiveTestCodebases, seed: 99 })
  const sharpRow = dirMatch.standings.find((s) => s.factionId === sharpFid)
  const degradedAvg =
    dirMatch.standings.filter((s) => s.factionId !== sharpFid).reduce((s, r) => s + r.score, 0) /
    (sanity.factions.length - 1)
  assert.ok(
    sharpRow.score > degradedAvg,
    `Sharp worker directives should outperform degraded directives on same doctrine (${sharpRow.score} vs ${degradedAvg.toFixed(1)})`,
  )
})

test('emergent mid-game story crises, living trust/grudges, secret objectives & doctrine research', () => {
  const world = engine.WORLDS[0]
  const state = engine.createWorld(world, 42)
  const [f0, f1, f2] = world.factions.map((f) => f.id)

  // 1. Secret objectives are strictly private per faction and deterministically assigned
  const obs0 = engine.observeFaction(state, f0)
  const obs1 = engine.observeFaction(state, f1)
  assert.ok(obs0.extra.secretObjective && obs0.extra.secretObjective.id)
  assert.ok(obs1.extra.secretObjective && obs1.extra.secretObjective.id)
  assert.equal(obs0.extra.secretObjective.bonusPoints, 35)
  assert.notEqual(obs0.extra.secretObjective.id, obs1.extra.secretObjective.id)
  assert.equal('secretObjectives' in obs0.extra, false, 'Must not leak rival secret objectives')

  // Completing a secret objective awards bonusPoints in scoreWorld
  state.factions[f0].secretObjective = {
    id: 'relic_seeker',
    title: 'Imperial Relic Seeker',
    description: 'Control at least 1 ancient Relic ruin at match end.',
    bonusPoints: 35,
    target: 1,
  }
  const relicNode = state.nodes.find((n) => n.relic)
  assert.ok(relicNode)
  const scoreBefore = engine.scoreWorld(state).standings.find((s) => s.factionId === f0)
  assert.equal(scoreBefore.metrics.secretObjectiveCompleted, false)
  relicNode.owner = f0
  const scoreAfter = engine.scoreWorld(state).standings.find((s) => s.factionId === f0)
  assert.equal(scoreAfter.metrics.secretObjectiveCompleted, true)
  assert.equal(scoreAfter.metrics.secretObjectiveBonus, 35)

  // 2. Living Trust & Grudge Web: honoring pacts builds trust & trade dividends; betrayal creates blood grudge
  assert.equal(obs0.extra.trust[f1].score, 0)
  engine.applyFactionActions(state, f0, [{ type: 'propose_pact', target: f1 }])
  engine.applyFactionActions(state, f1, [{ type: 'propose_pact', target: f0 }])
  assert.equal(engine.observeFaction(state, f0).extra.trust[f1].score, 15)
  // Step 4 ticks to grow trust >= 25 and verify activeTradeBonus
  for (let i = 0; i < 4; i++) engine.stepWorld(state)
  const obsTrusted = engine.observeFaction(state, f0)
  assert.ok(obsTrusted.extra.trust[f1].score >= 25, `Expected trust >= 25, got ${obsTrusted.extra.trust[f1].score}`)
  assert.ok(obsTrusted.extra.trust[f1].activeTradeBonus >= 3, 'Trusted pact should grant passive trade dividend')

  // Betrayal plunges victim into blood grudge & drops third-party trust in oathbreaker
  const f2TrustBefore = engine.observeFaction(state, f2).extra.trust[f0].score
  engine.applyFactionActions(state, f0, [{ type: 'break_pact', target: f1 }])
  const obsVictim = engine.observeFaction(state, f1)
  const obsThird = engine.observeFaction(state, f2)
  assert.ok(obsVictim.extra.trust[f0].score <= -25, 'Victim should hold a deep grudge after betrayal')
  assert.ok(obsVictim.extra.trust[f0].grudgeRallyBonus > 0, 'Victim should receive grudge rally combat bonus against oathbreaker')
  assert.ok(obsThird.extra.trust[f0].score < f2TrustBefore, 'Third-party realm should lose trust in oathbreaker')

  // 3. Doctrine Research tech upgrades
  state.factions[f0].resources.gold = 100
  state.factions[f0].resources.iron = 60
  const docRes = engine.applyFactionActions(state, f0, [
    { type: 'research_doctrine', item: 'shadow_network' },
    { type: 'research_doctrine', item: 'war_economy' },
    { type: 'research_doctrine', item: 'invalid_doctrine' },
  ])
  assert.equal(docRes.applied, 2)
  assert.equal(docRes.rejected, 1)
  const obsDoc = engine.observeFaction(state, f0)
  assert.equal(obsDoc.extra.doctrines.shadow_network, 1)
  assert.equal(obsDoc.extra.doctrines.war_economy, 1)
  // Shadow network Lv1 reduces scout cost from 10 -> 7 and extends duration from 4 -> 7
  const goldBeforeScout = state.factions[f0].resources.gold
  const scoutTarget = state.nodes.find((n) => n.owner !== f0).id
  engine.applyFactionActions(state, f0, [{ type: 'scout', target: scoutTarget }])
  assert.equal(state.factions[f0].resources.gold, goldBeforeScout - 7)
  assert.equal(state.factions[f0].scouts[scoutTarget], state.tick + 7)

  // 4. Mid-game Emergent Story Crises (test deterministic trigger, effects & clean thaw/resolution)
  const freezeState = engine.createWorld(world, 42)
  freezeState.crisisPlanIndex = 1 // Force Great River Freeze
  const origNeighborCounts = Object.fromEntries(freezeState.nodes.map((n) => [n.id, n.neighbors.length]))
  while (freezeState.tick < freezeState.crisisTriggerTick) {
    engine.stepWorld(freezeState)
  }
  assert.ok(freezeState.activeCrisis, 'Crisis must activate at crisisTriggerTick')
  assert.equal(freezeState.activeCrisis.id, 'great_river_freeze')
  const obsCrisis = engine.observeFaction(freezeState, f0)
  assert.equal(obsCrisis.extra.activeCrisis.id, 'great_river_freeze')
  assert.ok(obsCrisis.extra.activeCrisis.tempEdges.length > 0, 'Great River Freeze should open temporary ice-bridge corridors')
  // Step past crisis endTick -> temporary ice edges must be cleanly removed
  while (freezeState.activeCrisis && !freezeState.done) {
    engine.stepWorld(freezeState)
  }
  assert.equal(freezeState.activeCrisis, null)
  for (const n of freezeState.nodes) {
    assert.equal(n.neighbors.length, origNeighborCounts[n.id], `Temp ice edge on ${n.id} should thaw cleanly`)
  }
})

test('Iteration 3 Coding API: obs.extra.warRoom exposes cut-vertex supplyCutRisk, Lanchester force-squared ratio & frontlinePressure', () => {
  const world = engine.WORLDS[10] // hex-11-ashen-crown-sanity
  const state = engine.createWorld(world, 88)
  const northId = world.factions[0].id
  const southId = world.factions[2].id

  const obs0 = engine.observeFaction(state, northId)
  const wr0 = obs0.extra.warRoom
  assert.ok(wr0 && typeof wr0 === 'object', 'obs.extra.warRoom must be exposed')
  assert.ok(wr0.supplyCutRisk && typeof wr0.supplyCutRisk === 'object')
  assert.ok(Array.isArray(wr0.borderEdges) && wr0.borderEdges.length > 0)
  assert.ok(wr0.lanchesterRatio && typeof wr0.lanchesterRatio === 'object')
  assert.ok(wr0.frontlinePressure && typeof wr0.frontlinePressure === 'object')
  assert.ok(Array.isArray(wr0.cutVertices))

  // Verify cut-vertex detection: extend Northwatch territory along a 3-node chain capital -> bridge -> leaf
  const capId = state.factions[northId].capitalId
  const bridgeNode = state.nodes.find((n) => n.owner === northId && n.id !== capId)
  assert.ok(bridgeNode, 'Northwatch should have a starting frontier node')
  const leafId = bridgeNode.neighbors.find(
    (nid) => nid !== capId && state.nodeMap[nid].owner !== northId && !state.nodeMap[capId].neighbors.includes(nid),
  )
  assert.ok(leafId, 'Should find a 2-hop leaf node connected through bridgeNode')
  state.nodeMap[leafId].owner = northId
  state.nodeMap[leafId].garrison = 0
  state.nodeMap[leafId].supplyDepot = false
  // Recompute supply via a step or observe after setting inSupply via depot toggle check
  engine.stepWorld(state)

  const obsChain = engine.observeFaction(state, northId)
  const bridgeRisk = obsChain.extra.warRoom.supplyCutRisk[bridgeNode.id]
  assert.ok(bridgeRisk, 'bridgeNode must have supplyCutRisk entry')
  assert.equal(bridgeRisk.isCutVertex, true, 'bridgeNode must be detected as a supply cut-vertex')
  assert.ok(bridgeRisk.disconnectedNodeIds.includes(leafId), 'Removing bridgeNode must disconnect leafId')
  assert.ok(bridgeRisk.criticality > 0, 'Cut-vertex criticality must be > 0')
  assert.ok(obsChain.extra.warRoom.cutVertices.includes(bridgeNode.id))

  // Adding a forward supply depot at leafId removes bridgeNode's articulation bottleneck!
  state.nodeMap[leafId].supplyDepot = true
  const obsRedundant = engine.observeFaction(state, northId)
  assert.equal(
    obsRedundant.extra.warRoom.supplyCutRisk[bridgeNode.id].disconnectedNodeIds.includes(leafId),
    false,
    'Supply depot at leafId should eliminate bridgeNode disconnect of leafId',
  )

  // Verify Lanchester force-squared ratio scaling & terrain/fort sensitivity
  const northUnit = state.units.find((u) => u.factionId === northId && u.nodeId === bridgeNode.id) || state.units.find((u) => u.factionId === northId)
  northUnit.nodeId = bridgeNode.id
  const hostileTargetId = bridgeNode.neighbors.find((nid) => state.nodeMap[nid].owner !== northId)
  assert.ok(hostileTargetId)
  const targetNode = state.nodeMap[hostileTargetId]
  targetNode.owner = null
  targetNode.garrison = 30
  targetNode.fortLevel = 0

  northUnit.strength = 30
  const obsLan1 = engine.observeFaction(state, northId)
  const r1 = obsLan1.extra.warRoom.lanchesterRatio[`${bridgeNode.id}->${hostileTargetId}`]
  assert.ok(r1 > 0 && Number.isFinite(r1))

  northUnit.strength = 60 // Doubling attacker strength must ~quadruple Lanchester ratio (A^2 / D^2)
  const obsLan2 = engine.observeFaction(state, northId)
  const r2 = obsLan2.extra.warRoom.lanchesterRatio[`${bridgeNode.id}->${hostileTargetId}`]
  assert.ok(Math.abs(r2 / r1 - 4.0) < 0.15, `Doubling force should ~4x Lanchester ratio (r1=${r1}, r2=${r2})`)

  targetNode.fortLevel = 2 // Fortifying target lowers Lanchester ratio
  const obsLanFort = engine.observeFaction(state, northId)
  const rFort = obsLanFort.extra.warRoom.lanchesterRatio[`${bridgeNode.id}->${hostileTargetId}`]
  assert.ok(rFort < r2, `Fortification should reduce Lanchester ratio (${rFort} < ${r2})`)

  // Verify frontlinePressure detects visible adjacent enemy threat without leaking distant hidden enemies
  const southUnit = state.units.find((u) => u.factionId === southId)
  assert.ok(southUnit)
  const southCapId = state.factions[southId].capitalId
  assert.equal(
    obsLanFort.extra.warRoom.borderEdges.some((e) => e.to === southCapId),
    false,
    'Distant hidden enemy capital must never appear in warRoom.borderEdges',
  )
  southUnit.nodeId = hostileTargetId
  southUnit.strength = 70
  targetNode.owner = southId
  const obsThreat = engine.observeFaction(state, northId)
  const fp = obsThreat.extra.warRoom.frontlinePressure[bridgeNode.id]
  assert.ok(fp && fp.incomingThreat > 0 && fp.pressureRatio > 0 && fp.adjacentEnemyNodes.includes(hostileTargetId))

  // Verify strong doctrine actively computes warRoom cut-vertex & Lanchester algorithms
  const strongCb = engine.baselineCodebase(world, northId, 'balanced')
  assert.ok(strongCb.doctrine.includes('warRoom') && strongCb.doctrine.includes('supplyCutRisk') && strongCb.doctrine.includes('coordinatedLanchesterRatio'))
})
