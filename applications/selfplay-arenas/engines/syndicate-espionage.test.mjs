import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { validateEngineFamily } from '../core/contract.mjs'
import { checkFactionDoctrine, runMatch } from '../core/harness.mjs'
import * as engine from './syndicate-espionage.mjs'

describe('syndicate-espionage engine family', () => {
  it('passes validateEngineFamily and has 12 well-structured worlds (10 train, 1 sanity, 1 holdout)', () => {
    const errors = validateEngineFamily(engine)
    assert.deepEqual(errors, [], `Contract validation errors: ${errors.join('; ')}`)
    assert.equal(engine.FAMILY_ID, 'syndicate-espionage')
    assert.equal(engine.FAMILY_META.id, 'syndicate-espionage')
    assert.deepEqual(engine.FAMILY_META.roles, ['handler', 'field_agent', 'counterintel'])
    assert.equal(engine.WORLDS.length, 12)

    const splits = { train: 0, sanity: 0, holdout: 0 }
    engine.WORLDS.forEach((w, idx) => {
      const prefix = `spy-${String(idx + 1).padStart(2, '0')}-`
      assert.ok(w.id.startsWith(prefix), `Expected world ${idx + 1} id "${w.id}" to start with "${prefix}"`)
      assert.ok(w.districtCount >= 10 && w.districtCount <= 16, `${w.id} districtCount out of 10-16 range`)
      assert.ok(w.factions.length >= 3 && w.factions.length <= 4, `${w.id} should have 3-4 factions`)
      splits[w.split] = (splits[w.split] || 0) + 1
    })
    assert.deepEqual(splits, { train: 10, sanity: 1, holdout: 1 })
  })

  it('produces valid TypeScript doctrines for all 5 baseline styles', () => {
    const world = engine.WORLDS[0]
    const fid = world.factions[0].id
    for (const style of ['weak_baseline', 'balanced', 'ghost', 'counterspy', 'disinfo']) {
      const cb = engine.baselineCodebase(world, fid, style)
      assert.equal(typeof cb.doctrine, 'string')
      assert.ok(cb.doctrine.includes('ctx.delegate'), `${style} doctrine should call ctx.delegate`)
      assert.equal(typeof cb.directives, 'object')
      assert.ok(cb.directives.handler && cb.directives.field_agent && cb.directives.counterintel)
      assert.equal(typeof cb.strategy, 'string')
      const tsErrors = checkFactionDoctrine(cb.doctrine)
      assert.deepEqual(tsErrors, [], `TypeScript errors in style "${style}": ${tsErrors.join('; ')}`)
    }
  })

  it('enforces strict fog-of-war secrecy for agents, dead-drops, forged intel, and double agents', () => {
    const world = engine.WORLDS[0]
    const state = engine.createWorld(world, 101)
    const [fA, fB] = world.factions.map((f) => f.id)

    // Place fA agent in d0 and fB agent in a different, unmonitored district d5
    const agA = state.agents[state.factions[fA].agentIds[0]]
    const agB = state.agents[state.factions[fB].agentIds[0]]
    agA.districtId = 'd0'
    agB.districtId = 'd5'
    // Clear any other agents from d5 so fA has no presence there
    for (const ag of Object.values(state.agents)) {
      if (ag.factionId === fA && ag.districtId === 'd5') ag.districtId = 'd0'
    }
    state.districtMap['d5'].surveillance = {}
    if (state.districtMap['d5'].informant) state.districtMap['d5'].informant.loyaltyFactionId = null

    // 1. fB agent is hidden from fA before surveillance
    let obsA = engine.observeFaction(state, fA)
    assert.ok(!obsA.visibleEnemies.some((e) => e.id === agB.id), 'Unrevealed rival agent must be hidden')

    // 2. fB plants a dead-drop in d5 -> must remain strictly invisible to fA
    state.factions[fB].funds = 40
    const plantRes = engine.applyFactionActions(state, fB, [{ type: 'plant_deaddrop', actorId: agB.id, amount: 10 }])
    assert.equal(plantRes.applied, 1)
    obsA = engine.observeFaction(state, fA)
    assert.equal(
      obsA.extra.deadDrops.filter((dd) => dd.ownerFactionId === fB).length,
      0,
      'Rival dead-drop must be hidden before discovery',
    )

    // 3. fB plants forged intel in d5 -> looks genuine/unverified to fA if fA moves there without surveilling
    state.factions[fB].intel = 20
    const forgeRes = engine.applyFactionActions(state, fB, [{ type: 'forge_intel', actorId: agB.id, target: fA }])
    assert.equal(forgeRes.applied, 1)

    // Move fA agent into d5 (direct state move for controlled check)
    agA.districtId = 'd5'
    obsA = engine.observeFaction(state, fA)
    const d5Node = obsA.nodes.find((n) => n.id === 'd5')
    const forgedDos = d5Node.visibleDossiers.find((d) => !d.plantedByMe)
    assert.ok(forgedDos, 'Dossier should be visible when agent is in district')
    assert.equal(forgedDos.knownForged, null, 'Forged status must stay hidden until surveilled!')
    assert.ok(!obsA.visibleEnemies.some((e) => e.id === agB.id), 'Even co-located rival stays hidden without surveillance/informant')

    // 4. Now fA surveils d5 -> reveals rival agent, rival dead-drop, AND unmasks forged dossier!
    const survRes = engine.applyFactionActions(state, fA, [{ type: 'surveil', actorId: agA.id, target: 'd5' }])
    assert.equal(survRes.applied, 1)
    obsA = engine.observeFaction(state, fA)
    assert.ok(obsA.visibleEnemies.some((e) => e.id === agB.id), 'Surveillance must reveal rival agent')
    assert.equal(obsA.extra.deadDrops.filter((dd) => dd.ownerFactionId === fB).length, 1, 'Surveillance must reveal rival dead-drop')
    const d5After = obsA.nodes.find((n) => n.id === 'd5')
    assert.ok(d5After.visibleDossiers.some((d) => d.knownForged === true), 'Surveillance must expose forged dossier')

    // 5. Double-agent secrecy: turning agB does NOT expose turnedBy to fB, and leaks fB's dead-drops to fA!
    agB.turnedBy = fA
    const obsB = engine.observeFaction(state, fB)
    const unitB = obsB.units.find((u) => u.id === agB.id)
    assert.equal(unitB.turnedBy, undefined, 'Compromised operative must not reveal turnedBy to own faction')
  })

  it('exercises heat, patrol sweeps, crackdown threshold, dead-drop hijack, burn_cover, lay_low, and forged detonation', () => {
    const world = engine.WORLDS[8] // spy-09-bucharest-blackout (tight crackdown threshold 62)
    const state = engine.createWorld(world, 77)
    const [fA, fB] = world.factions.map((f) => f.id)
    const agA = state.agents[state.factions[fA].agentIds[0]]
    const agB = state.agents[state.factions[fB].agentIds[0]]

    // Place both in non-safe district d1 with a forged dossier planted by fB
    const d1 = state.districtMap['d1']
    agA.districtId = 'd1'
    agB.districtId = 'd1'
    d1.dossiers = []
    state.factions[fB].funds = 50
    state.factions[fB].intel = 30
    engine.applyFactionActions(state, fB, [{ type: 'forge_intel', actorId: agB.id, target: fA }])
    assert.equal(d1.dossiers.length, 1)
    const decoyId = d1.dossiers[0].id

    // fA steals the decoy and moves to a safe_house -> detonates disinformation penalty!
    const safeDist = state.districts.find((d) => d.type === 'safe_house')
    agA.carrying.push(d1.dossiers.pop())
    agA.districtId = safeDist.id
    engine.stepWorld(state)
    assert.equal(state.factions[fA].metrics.forgeriesFallenFor, 1, 'Victim should suffer forged dossier detonation')
    assert.equal(state.factions[fB].metrics.forgeriesTriggered, 1, 'Forger should get disinformation credit')

    // Trigger crackdown threshold on fA
    state.factions[fA].agencyHeat = state.crackdownThreshold + 2
    const stepRes = engine.stepWorld(state)
    assert.equal(state.factions[fA].metrics.crackdowns, 1, 'Exceeding crackdownThreshold must trigger crackdown')
    assert.ok(stepRes.tickEvents.some((e) => e.includes('CRACKDOWN')), 'Crackdown event should be emitted')

    // Verify burn_cover works on revealed rival and lay_low reduces heat & exposure
    const activeA = state.factions[fA].agentIds.map((id) => state.agents[id]).find((a) => a.status === 'active')
    activeA.districtId = 'd1'
    agB.districtId = 'd1'
    agB.knownTo[fA] = 3
    agB.cover = 40
    state.factions[fA].funds = 30
    state.factions[fA].intel = 20
    const burnRes = engine.applyFactionActions(state, fA, [{ type: 'burn_cover', actorId: activeA.id, target: agB.id }])
    assert.equal(burnRes.applied, 1)
    assert.equal(agB.status, 'blown', 'Burning fragile rival cover should blow the operative')
    assert.equal(state.factions[fA].metrics.coversBurned, 1)

    const heatBeforeLayLow = state.factions[fA].agencyHeat
    const activeA2 = state.factions[fA].agentIds.map((id) => state.agents[id]).find((a) => a.status === 'active' && a.id !== activeA.id)
    activeA2.exposure = 60
    const layRes = engine.applyFactionActions(state, fA, [{ type: 'lay_low', actorId: activeA2.id }])
    assert.equal(layRes.applied, 1)
    assert.ok(state.factions[fA].agencyHeat < heatBeforeLayLow, 'lay_low must reduce agencyHeat')
    assert.ok(activeA2.exposure < 60, 'lay_low must reduce exposure')
  })

  it('is strictly deterministic for identical (worldSpec, seed)', async () => {
    const world = engine.WORLDS[10] // spy-11-amsterdam-canals
    const r1 = await runMatch(engine, world, { seed: 2026 })
    const r2 = await runMatch(engine, world, { seed: 2026 })
    assert.equal(r1.winnerId, r2.winnerId)
    assert.deepEqual(r1.standings, r2.standings)
    assert.deepEqual(r1.telemetry, r2.telemetry)
  })

  it('runs all 12 worlds cleanly via runMatch with zero type or runtime errors', async () => {
    for (let i = 0; i < engine.WORLDS.length; i++) {
      const world = engine.WORLDS[i]
      const res = await runMatch(engine, world, { seed: 500 + i })
      assert.equal(res.worldId, world.id)
      assert.equal(res.family, 'syndicate-espionage')
      assert.equal(res.ticksPlayed, world.maxTicks)
      assert.equal(res.standings.length, world.factions.length)
      assert.ok(res.winnerId, `${world.id} must have a winnerId`)
      assert.ok(res.summary.length > 20, `${world.id} must have a summary`)

      for (const f of world.factions) {
        const tel = res.telemetry[f.id]
        assert.deepEqual(tel.typeErrors, [], `${world.id}/${f.id} had typeErrors`)
        assert.deepEqual(tel.runtimeErrors, [], `${world.id}/${f.id} had runtimeErrors: ${tel.runtimeErrors.join('; ')}`)
        assert.ok(tel.delegations > 0, `${world.id}/${f.id} should invoke weak-model delegations`)
        assert.ok(tel.actionsApplied > 0, `${world.id}/${f.id} should apply valid actions`)
      }
    }
  })

  it('strong styles consistently outperform weak_baseline across worlds', async () => {
    const testWorlds = [engine.WORLDS[0], engine.WORLDS[2], engine.WORLDS[10], engine.WORLDS[11]]
    const styles = ['balanced', 'ghost', 'counterspy', 'disinfo']
    let strongWins = 0
    let strongTotal = 0
    let weakTotal = 0

    for (let i = 0; i < testWorlds.length; i++) {
      const w = testWorlds[i]
      const strongStyle = styles[i % styles.length]
      const strongId = w.factions[0].id
      const codebases = {}
      for (const f of w.factions) {
        codebases[f.id] = engine.baselineCodebase(w, f.id, f.id === strongId ? strongStyle : 'weak_baseline')
      }
      const res = await runMatch(engine, w, { codebases, seed: 900 + i })
      const strongStanding = res.standings.find((s) => s.factionId === strongId)
      const weakAvg =
        res.standings.filter((s) => s.factionId !== strongId).reduce((acc, s) => acc + s.score, 0) /
        (res.standings.length - 1)
      strongTotal += strongStanding.score
      weakTotal += weakAvg
      if (res.winnerId === strongId) strongWins++
    }

    assert.ok(
      strongWins >= 3,
      `Expected strong styles to win at least 3/4 matches vs weak_baseline, got ${strongWins}/4 (strongAvg=${(strongTotal / 4).toFixed(1)}, weakAvg=${(weakTotal / 4).toFixed(1)})`,
    )
    assert.ok(
      strongTotal > weakTotal * 1.4,
      `Expected strong styles to beat weak_baseline by a clear margin (strong=${strongTotal}, weak=${weakTotal})`,
    )
  })

  it('exercises turn_informant (local + double agent leak), dead-drop relay & hijack, and diplomatic message interception', () => {
    const world = engine.WORLDS[0]
    const state = engine.createWorld(world, 314)
    const [fA, fB, fC] = world.factions.map((f) => f.id)
    const agA = state.agents[state.factions[fA].agentIds[0]]
    const agB = state.agents[state.factions[fB].agentIds[0]]
    const agC = state.agents[state.factions[fC].agentIds[0]]

    // 1. Local informant recruitment
    const infDist = state.districts.find((d) => d.informant && d.type !== 'safe_house')
    agA.districtId = infDist.id
    state.factions[fA].funds = 80
    state.factions[fA].intel = 40
    let turned = false
    for (let attempt = 0; attempt < 5 && !turned; attempt++) {
      engine.applyFactionActions(state, fA, [{ type: 'turn_informant', actorId: agA.id }])
      if (infDist.informant.loyaltyFactionId === fA) turned = true
    }
    assert.ok(turned, 'turn_informant should successfully flip a district informant')

    // 2. Own dead-drop relay bonus vs rival dead-drop hijack
    const d2 = state.districtMap['d2']
    agA.districtId = d2.id
    agA.carrying = [{ id: 'dos_test_1', title: 'Test Cipher', value: 15, cipherLevel: 1, genuine: true, plantedBy: null, inspectedBy: [fA] }]
    const plantA = engine.applyFactionActions(state, fA, [{ type: 'plant_deaddrop', actorId: agA.id }])
    assert.equal(plantA.applied, 1)
    assert.equal(agA.carrying.length, 0, 'plant_deaddrop should offload carried dossiers')
    const agA2 = state.agents[state.factions[fA].agentIds[1]]
    agA2.districtId = d2.id
    const retA = engine.applyFactionActions(state, fA, [{ type: 'retrieve_deaddrop', actorId: agA2.id }])
    assert.equal(retA.applied, 1)
    assert.equal(state.factions[fA].metrics.deadDropsRelayed, 1, 'Own dead-drop retrieval should credit relay bonus')
    assert.equal(state.factions[fA].metrics.dossiersExtracted, 1)

    // Rival plants dead-drop -> fA discovers via double-agent leak -> fA hijacks it!
    const d4 = state.districtMap['d4']
    for (const ag of Object.values(state.agents)) {
      if (ag.factionId === fA && ag.districtId === d4.id) ag.districtId = 'd0'
    }
    d4.surveillance = {}
    if (d4.informant) d4.informant.loyaltyFactionId = null
    agB.districtId = d4.id
    state.factions[fB].funds = 50
    engine.applyFactionActions(state, fB, [{ type: 'plant_deaddrop', actorId: agB.id, amount: 8 }])
    assert.equal(
      engine.observeFaction(state, fA).extra.deadDrops.filter((dd) => dd.ownerFactionId === fB).length,
      0,
      'Rival dead-drop must start hidden',
    )
    // Turn another fB agent into a double agent for fA and advance one tick -> silent leak!
    const agB2 = state.agents[state.factions[fB].agentIds[1]]
    agB2.turnedBy = fA
    engine.stepWorld(state)
    const discovered = engine.observeFaction(state, fA).extra.deadDrops.filter((dd) => dd.ownerFactionId === fB)
    assert.equal(discovered.length, 1, 'Double agent must silently leak rival dead-drop on stepWorld')

    // fA moves to d4 and hijacks fB's dead-drop
    agA.districtId = d4.id
    const hijackRes = engine.applyFactionActions(state, fA, [{ type: 'retrieve_deaddrop', actorId: agA.id, target: discovered[0].id }])
    assert.equal(hijackRes.applied, 1)
    assert.equal(state.factions[fA].metrics.deadDropsHijacked, 1)
    assert.equal(state.factions[fB].metrics.deadDropsLost, 1)

    // 3. Diplomatic message delivery + possible double-agent interception
    const msgRes = engine.applyFactionActions(state, fB, [
      { type: 'message', target: fC, message: 'Meet at the rail yard at midnight.', meta: { kind: 'truce' } },
    ])
    assert.equal(msgRes.applied, 1)
    const obsC = engine.observeFaction(state, fC)
    assert.ok(obsC.mailbox.some((m) => m.from === fB && m.text.includes('rail yard')), 'Recipient must receive diplomatic message')
    // Ensure fC agent reference used cleanly
    assert.ok(agC.id.startsWith(fC))
  })

  it('exercises cascading world events, morale effectiveness, private secret agendas, and synergy combos', () => {
    const world = engine.WORLDS[0]
    const state = engine.createWorld(world, 808)
    const [fA, fB] = world.factions.map((f) => f.id)

    // 1. Private secret agendas & morale exposed in obs.extra without leaking to rivals
    const obsA = engine.observeFaction(state, fA)
    assert.ok(obsA.extra.secretAgenda && typeof obsA.extra.secretAgenda.id === 'string')
    assert.equal(obsA.extra.secretAgenda.completed, false)
    assert.ok(obsA.extra.rivals.every((r) => r.secretAgenda === undefined), 'Rival secret agendas must stay private')
    assert.ok(obsA.extra.morale >= 0 && obsA.extra.morale <= 100)

    // Morale drop on blown cover vs inspired bonus on dossier extraction
    const agA1 = state.agents[state.factions[fA].agentIds[0]]
    const agA2 = state.agents[state.factions[fA].agentIds[1]]
    const d1 = state.districts.find((d) => d.type !== 'safe_house')
    agA1.districtId = d1.id
    agA2.districtId = d1.id
    d1.dossiers = [{ id: 'dos_combo_1', title: 'Summit Ledger', value: 18, cipherLevel: 1, genuine: true, plantedBy: null, inspectedBy: [] }]
    state.factions[fA].funds = 50
    state.factions[fA].morale = 88
    assert.equal(engine.observeFaction(state, fA).extra.moraleTier, 'inspired')

    // 2. Same-tick Synergy Combo: surveil + steal_dossier in same district logs in tickEvents!
    const comboRes = engine.applyFactionActions(state, fA, [
      { type: 'surveil', actorId: agA1.id, target: d1.id },
      { type: 'steal_dossier', actorId: agA2.id, target: 'dos_combo_1' },
    ])
    assert.equal(comboRes.applied, 2)
    // Verify combo fired if steal succeeded (or force steal to guarantee combo test deterministically)
    if (!comboRes.events.some((e) => String(e).includes('surveil_steal_dossier'))) {
      // Retry on fresh guaranteed-high-cover agent if RNG missed
      d1.dossiers = [{ id: 'dos_combo_2', title: 'Summit Ledger 2', value: 18, cipherLevel: 1, genuine: true, plantedBy: null, inspectedBy: [] }]
      d1.security = 1
      d1.patrolActive = false
      agA1.cover = 100
      agA2.cover = 100
      const retry = engine.applyFactionActions(state, fA, [
        { type: 'surveil', actorId: agA1.id, target: d1.id },
        { type: 'steal_dossier', actorId: agA2.id, target: 'dos_combo_2' },
      ])
      assert.ok(retry.events.some((e) => String(e).includes('surveil_steal_dossier')))
    }
    const stepAfterCombo = engine.stepWorld(state)
    assert.ok(
      stepAfterCombo.tickEvents.some((e) => typeof e === 'string' && e.includes('SYNERGY COMBO:surveil_steal_dossier')),
      'Synergy combo must be logged as string in stepWorld tickEvents',
    )
    assert.ok(state.factions[fA].metrics.synergyCombos >= 1)

    // 3. Complete secret agenda for fA and verify completion + bonus VP
    const agSpec = state.factions[fA].secretAgenda
    state.factions[fA].metrics.dossiersExtracted = Math.max(state.factions[fA].metrics.dossiersExtracted, 5)
    state.factions[fA].metrics.informantTicks = Math.max(state.factions[fA].metrics.informantTicks, 15)
    state.factions[fA].metrics.coversBurned = Math.max(state.factions[fA].metrics.coversBurned, 2)
    state.factions[fA].metrics.deadDropsRelayed = Math.max(state.factions[fA].metrics.deadDropsRelayed, 3)
    state.factions[fA].metrics.surveilsDone = Math.max(state.factions[fA].metrics.surveilsDone, 6)
    engine.stepWorld(state)
    assert.equal(state.factions[fA].secretAgenda.completed, true)
    assert.ok(engine.observeFaction(state, fA).extra.secretAgenda.completed)
    assert.ok(agSpec.bonusPoints > 0)

    // 4. Cascading Emergent World Events trigger deterministically over match ticks
    const seenEvents = new Set()
    const stE = engine.createWorld(world, 909)
    for (let t = 0; t < world.maxTicks; t++) {
      const { tickEvents, done } = engine.stepWorld(stE)
      const obsE = engine.observeFaction(stE, fB)
      if (obsE.extra.worldEvent) seenEvents.add(obsE.extra.worldEvent.kind)
      for (const ev of tickEvents) {
        assert.equal(typeof ev, 'string')
      }
      if (done) break
    }
    assert.ok(seenEvents.size >= 2, `Expected >=2 cascading world events in espionage match, saw ${[...seenEvents].join(', ')}`)
    for (const k of seenEvents) {
      assert.ok(['diplomatic_summit', 'mole_amnesty_leak', 'midnight_cipher_rotation'].includes(k))
    }
  })

  it('exposes Bayesian intelGraph Coding API (sweepProbability, coverDecayRate, dossierExpectedValue, suspicionPosterior, cipherCorrelation) with zero fog-of-war leaks', () => {
    const world = engine.WORLDS[0]
    const state = engine.createWorld(world, 515)
    const [fA, fB] = world.factions.map((f) => f.id)

    const obs0 = engine.observeFaction(state, fA)
    const ig = obs0.extra.intelGraph
    assert.ok(ig && typeof ig === 'object', 'obs.extra.intelGraph must exist')
    assert.ok(ig.districts && Object.keys(ig.districts).length === state.districts.length)
    assert.ok(ig.suspicionPosterior && ig.suspicionPosterior.agents)
    assert.ok(ig.cipherCorrelation && typeof ig.cipherCorrelation.effectiveCipherMultiplier === 'number')

    for (const d of Object.values(ig.districts)) {
      assert.ok(d.sweepProbability >= 0 && d.sweepProbability <= 1, `sweepProbability out of [0,1] on ${d.districtId}`)
      assert.equal(typeof d.coverDecayRate, 'number')
      assert.ok(Number.isFinite(d.dossierExpectedValue) && d.dossierExpectedValue >= 0)
      assert.ok(Number.isFinite(d.evPerHeatUnit) && d.evPerHeatUnit >= 0)
      assert.ok(d.informationEntropy >= 0 && d.informationEntropy <= 1.001)
      assert.ok(d.cipherCorrelation && typeof d.cipherCorrelation.hint === 'string')
    }

    // Strict fog-of-war: turning an operative MUST NOT directly leak into that operative's own faction suspicionPosterior!
    const agB0 = state.agents[state.factions[fB].agentIds[0]]
    const postBeforeTurn = engine.observeFaction(state, fB).extra.intelGraph.suspicionPosterior.agents[agB0.id]
    agB0.turnedBy = fA
    const postAfterHiddenTurn = engine.observeFaction(state, fB).extra.intelGraph.suspicionPosterior.agents[agB0.id]
    assert.equal(postAfterHiddenTurn, postBeforeTurn, 'Bayesian suspicionPosterior must NOT leak hidden turnedBy ground truth')

    // Legally observable compromise evidence (dead-drop lost + high exposure + low cover) MUST raise Bayesian suspicionPosterior!
    state.factions[fB].metrics.deadDropsLost += 2
    agB0.exposure = 65
    agB0.cover = 42
    const nonSafe = state.districts.find((d) => d.type !== 'safe_house')
    agB0.districtId = nonSafe.id
    const postAfterObservableSignals = engine.observeFaction(state, fB).extra.intelGraph.suspicionPosterior.agents[agB0.id]
    assert.ok(
      postAfterObservableSignals > postBeforeTurn,
      `Observable anomaly signals should raise suspicionPosterior (${postAfterObservableSignals} > ${postBeforeTurn})`,
    )

    // Strong baseline doctrine utilizes intelGraph EV-per-heat optimization & Bayesian mole-detection
    const cb = engine.baselineCodebase(world, fA, 'ghost')
    assert.ok(cb.doctrine.includes('intelGraph'))
    assert.ok(cb.doctrine.includes('evPerHeatUnit'))
    assert.ok(cb.doctrine.includes('suspicionPosterior'))
    assert.ok(cb.doctrine.includes('cipherCorrelation'))
    assert.deepEqual(checkFactionDoctrine(cb.doctrine), [])
  })
})
