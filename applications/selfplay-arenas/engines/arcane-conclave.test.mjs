import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import * as engine from './arcane-conclave.mjs'
import { validateEngineFamily } from '../core/contract.mjs'
import { checkFactionDoctrine, runMatch } from '../core/harness.mjs'

describe('arcane-conclave engine family contract, topology & baseline typechecks', () => {
  it('passes validateEngineFamily and exports 12 properly split worlds', () => {
    const errors = validateEngineFamily(engine)
    assert.deepEqual(errors, [], `Contract validation errors: ${errors.join('; ')}`)
    assert.equal(engine.FAMILY_ID, 'arcane-conclave')
    assert.equal(engine.FAMILY_META.id, 'arcane-conclave')
    assert.deepEqual(engine.FAMILY_META.roles, ['archmage', 'wardwright', 'ritualist', 'inquisitor'])
    assert.ok(Array.isArray(engine.FAMILY_META.mechanics) && engine.FAMILY_META.mechanics.length >= 6)

    assert.equal(engine.WORLDS.length, 12)
    const splits = { train: 0, sanity: 0, holdout: 0 }
    engine.WORLDS.forEach((w, idx) => {
      const prefix = `arc-${String(idx + 1).padStart(2, '0')}-`
      assert.ok(w.id.startsWith(prefix), `World ${w.id} should start with ${prefix}`)
      splits[w.split] = (splits[w.split] || 0) + 1
    })
    assert.equal(splits.train, 10)
    assert.equal(splits.sanity, 1)
    assert.equal(splits.holdout, 1)
  })

  it('builds 16-22 connected nexus nodes with all 6 arcane archetypes across all 12 worlds', () => {
    const requiredTypes = [
      'grand_conclave_seat',
      'mana_well',
      'astral_spire',
      'sunken_reliquary',
      'mirror_tower',
      'cursed_rift',
    ]

    for (const w of engine.WORLDS) {
      const state = engine.createWorld(w, 101)
      assert.ok(
        state.nodes.length >= 16 && state.nodes.length <= 22,
        `${w.id} nodeCount=${state.nodes.length} out of [16, 22]`,
      )
      for (const reqType of requiredTypes) {
        assert.ok(
          state.nodes.some((n) => n.type === reqType),
          `${w.id} missing required node type ${reqType}`,
        )
      }

      // BFS connectivity from Grand Conclave Seat
      const hub = state.nodes.find((n) => n.type === 'grand_conclave_seat')
      const visited = new Set([hub.id])
      const queue = [hub.id]
      while (queue.length) {
        const cur = state.nodesById[queue.shift()]
        for (const nb of cur.neighbors) {
          assert.ok(state.nodesById[nb], `${w.id} invalid neighbor ${nb}`)
          assert.ok(state.nodesById[nb].neighbors.includes(cur.id), `${w.id} asymmetric edge ${cur.id}-${nb}`)
          if (!visited.has(nb)) {
            visited.add(nb)
            queue.push(nb)
          }
        }
      }
      assert.equal(visited.size, state.nodes.length, `${w.id} has disconnected nexus nodes`)
    }
  })

  it('type-checks baselineCodebase with 0 errors for all 5 styles and delegates to archmage/wardwright/ritualist', () => {
    const world = engine.WORLDS[0]
    const fid = world.factions[0].id
    const styles = ['weak_baseline', 'balanced', 'leyline_architect', 'rift_heretic', 'conclave_warden']
    const delegateRe = /await\s+ctx\.delegate\(\s*'(archmage|wardwright|ritualist)'/

    for (const style of styles) {
      const cb = engine.baselineCodebase(world, fid, style)
      assert.ok(typeof cb.doctrine === 'string' && cb.doctrine.length > 40)
      assert.ok(cb.directives && typeof cb.directives === 'object')
      assert.ok(typeof cb.strategy === 'string' && cb.strategy.length > 20)
      assert.match(cb.doctrine, delegateRe, `${style} must await ctx.delegate('archmage' | 'wardwright' | 'ritualist', ...)`)

      const typeErrors = checkFactionDoctrine(cb.doctrine)
      assert.deepEqual(typeErrors, [], `Type errors in ${style}: ${typeErrors.join('; ')}`)
    }
  })
})

describe('arcane-conclave core mechanics: leylines, spell tree, fog-of-war, paradox & politics', () => {
  it('redirects downstream leyline flow across the graph via channel_leyline and triggers Mana Burn on overload', () => {
    const state = engine.createWorld(engine.WORLDS[0], 33)
    const fid = state.factionOrder[0]
    const well = state.nodes.find((n) => n.type === 'mana_well')
    well.ownerId = fid
    well.baseOutput = 36
    assert.ok(well.neighbors.length >= 2, 'Mana Well needs at least 2 neighbors')

    const targetA = state.nodesById[well.neighbors[0]]
    const targetB = state.nodesById[well.neighbors[1]]

    state.factions[fid].mana = 120
    const r1 = engine.applyFactionActions(state, fid, [
      { type: 'channel_leyline', from: well.id, target: targetA.id, amount: 2 },
    ])
    assert.equal(r1.applied, 1)
    const flowA_whenTargeted = targetA.leylineFlow
    const flowB_whenAway = targetB.leylineFlow

    const r2 = engine.applyFactionActions(state, fid, [
      { type: 'channel_leyline', from: well.id, target: targetB.id, amount: 2 },
    ])
    assert.equal(r2.applied, 1)
    const flowA_whenAway = targetA.leylineFlow
    const flowB_whenTargeted = targetB.leylineFlow

    assert.ok(
      flowA_whenTargeted > flowA_whenAway,
      `Redirecting away from ${targetA.id} must lower its flow (${flowA_whenTargeted} -> ${flowA_whenAway})`,
    )
    assert.ok(
      flowB_whenTargeted > flowB_whenAway,
      `Redirecting toward ${targetB.id} must raise its flow (${flowB_whenAway} -> ${flowB_whenTargeted})`,
    )

    // Trigger Mana Burn by overloading an unwarded owned node past burn threshold
    targetB.ownerId = fid
    targetB.wardStrength = 0
    targetB.baseOutput = 95
    state.factions[fid].completedSpells = []
    const burnsBefore = state.stats.totalManaBurns
    engine.stepWorld(state)
    assert.ok(state.stats.totalManaBurns > burnsBefore, 'Overloaded unwarded node should suffer Mana Burn')
    assert.ok(targetB.leylineFlow >= 0 && targetB.leylineFlow <= 120, 'leylineFlow must remain bounded [0, 120]')
  })

  it('enforces 3-tier spell prerequisites and awards forbidden paradox on Riftcraft research', () => {
    const state = engine.createWorld(engine.WORLDS[0], 19)
    const fid = state.factionOrder[2] // obsidian_grimoire
    const f = state.factions[fid]
    f.mana = 160
    f.lore = 160

    // Attempting Tier 2 before Tier 1 must be rejected!
    const bad = engine.applyFactionActions(state, fid, [{ type: 'research_spell', item: 'soul_grimoire' }])
    assert.equal(bad.applied, 0)
    assert.equal(bad.rejected, 1)

    // Research Tier 1 (void_siphon) to completion
    const paradoxBefore = f.paradox
    for (let i = 0; i < 3 && !f.completedSpells.includes('void_siphon'); i++) {
      engine.applyFactionActions(state, fid, [{ type: 'research_spell', item: 'void_siphon' }])
    }
    assert.ok(f.completedSpells.includes('void_siphon'), 'void_siphon should complete')
    assert.ok(f.paradox > paradoxBefore, 'Forbidden Riftcraft must raise personal paradox')

    // Now Tier 2 (soul_grimoire) is unlockable!
    const ok2 = engine.applyFactionActions(state, fid, [{ type: 'research_spell', item: 'soul_grimoire' }])
    assert.equal(ok2.applied, 1)
  })

  it('strictly enforces fog-of-war on hidden research, warded sanctums & secret rituals until pierced by scry', () => {
    const state = engine.createWorld(engine.WORLDS[4], 88) // Hall of Mirrors
    const wardenId = 'silver_wardens'
    const hereticId = 'obsidian_grimoire'
    const bystanderId = 'aurelia_spire'

    const heretic = state.factions[hereticId]
    const warden = state.factions[wardenId]
    heretic.mana = 120
    heretic.lore = 120
    warden.mana = 120
    warden.lore = 120

    // Set up hidden research progress, heavy Sanctum ward (>= 25), and secret Forbidden Ritual (Stage 1)
    heretic.researchProgress.void_siphon = 11
    heretic.completedSpells.push('sanctum_veil')
    const hereticHome = state.nodesById[heretic.homeNodeId]
    hereticHome.wardStrength = 65
    const ritRes = engine.applyFactionActions(state, hereticId, [
      { type: 'invoke_ritual', item: 'astral_eclipse', target: hereticHome.id },
    ])
    assert.equal(ritRes.applied, 1)
    assert.equal(heretic.activeRitual.stage, 1)

    // Private message between heretic and bystander must NOT leak to warden
    engine.applyFactionActions(state, hereticId, [
      { type: 'message', target: bystanderId, message: 'Secret pact whisper', meta: { kind: 'diplomacy' } },
    ])

    // BEFORE SCRY: strictly concealed from Warden!
    const obsBefore = engine.observeFaction(state, wardenId)
    const hereticViewBefore = obsBefore.visibleEnemies.find((e) => e.factionId === hereticId)
    assert.ok(hereticViewBefore, 'Heretic should appear in visibleEnemies')
    assert.equal(hereticViewBefore.researchProgress, null, 'Hidden researchProgress leaked before scry!')
    assert.equal(hereticViewBefore.activeRitual, null, 'Secret forbidden ritual leaked before scry!')
    assert.equal(hereticViewBefore.paradox, null, 'Exact rival paradox leaked before scry!')
    assert.ok(!hereticViewBefore.completedSpells.includes('sanctum_veil'), 'Tier 2 spell leaked before scry!')

    const nodeViewBefore = obsBefore.nodes.find((n) => n.id === hereticHome.id)
    assert.equal(nodeViewBefore.wardedConcealed, true, 'Warded rival sanctum must be concealed before scry')
    assert.equal(nodeViewBefore.relicCharge, null, 'Warded sanctum relicCharge leaked before scry!')
    assert.equal(nodeViewBefore.enemyUnits, null, 'Warded sanctum units leaked before scry!')
    assert.equal(nodeViewBefore.visibleRitual, null, 'Warded sanctum ritual leaked before scry!')
    assert.equal(obsBefore.mailbox.length, 0, 'Private rival mailbox leaked to Warden!')

    // Give Warden Mind Mirror and cast scry on Heretic + Heretic Home!
    warden.completedSpells.push('ley_astrolabe', 'mind_mirror')
    const scryRes = engine.applyFactionActions(state, wardenId, [
      { type: 'scry', target: hereticId },
      { type: 'scry', target: hereticHome.id },
    ])
    assert.equal(scryRes.applied, 2)

    // AFTER SCRY: veil pierced!
    const obsAfter = engine.observeFaction(state, wardenId)
    const hereticViewAfter = obsAfter.visibleEnemies.find((e) => e.factionId === hereticId)
    assert.equal(hereticViewAfter.scryLevel, 2)
    assert.equal(hereticViewAfter.researchProgress.void_siphon, 11, 'Scry should reveal hidden researchProgress')
    assert.equal(hereticViewAfter.activeRitual.ritualId, 'astral_eclipse', 'Scry should reveal secret forbidden ritual')
    assert.equal(hereticViewAfter.activeRitual.stage, 1)
    assert.equal(hereticViewAfter.activeRitual.forbidden, true)
    assert.ok(typeof hereticViewAfter.paradox === 'number')

    const nodeViewAfter = obsAfter.nodes.find((n) => n.id === hereticHome.id)
    assert.equal(nodeViewAfter.wardedConcealed, false)
    assert.ok(nodeViewAfter.visibleRitual && nodeViewAfter.visibleRitual.ritualId === 'astral_eclipse')
    assert.ok(Array.isArray(nodeViewAfter.enemyUnits))

    // Warden can now counter-dispel the exposed ritual!
    const disp = engine.applyFactionActions(state, wardenId, [{ type: 'dispel', target: hereticHome.id }])
    assert.equal(disp.applied, 1)
    assert.equal(heretic.activeRitual, null, 'Dispel should shatter stage-1 scried ritual')
  })

  it('triggers Paradox Cataclysm (Rift Storm + Astral Horrors), Conclave Censure, Concordats & Spell Theft within bounds', () => {
    const state = engine.createWorld(engine.WORLDS[3], 44) // Scarlet Rift Awakening
    const wardenId = 'silver_wardens'
    const hereticId = 'obsidian_grimoire'
    const loomId = 'veridian_loom'

    // 1. Concordat Treaty handshake via message
    engine.applyFactionActions(state, wardenId, [
      { type: 'message', target: loomId, message: 'Let us sign a Concordat pact.', meta: { kind: 'concordat' } },
    ])
    engine.applyFactionActions(state, loomId, [
      { type: 'message', target: wardenId, message: 'We ratify the Concordat treaty!', meta: { kind: 'concordat' } },
    ])
    assert.equal(state.stats.totalConcordatsFormed, 1)
    const obsWarden = engine.observeFaction(state, wardenId)
    assert.ok(obsWarden.visibleAllies.some((a) => a.factionId === loomId))

    // 2. Push globalParadox across paradoxThreshold -> triggers Rift Storm & spawns Astral Horror!
    state.factions[hereticId].paradox = 72
    state.factions[hereticId].mana = 90
    state.factions[hereticId].prestige = 40
    state.globalParadox = state.paradoxThreshold + 5
    const stormsBefore = state.riftStormCount
    const hereticPrestigeBefore = state.factions[hereticId].prestige

    const stepRes = engine.stepWorld(state)
    assert.equal(state.riftStormCount, stormsBefore + 1, 'Crossing paradoxThreshold must trigger a Rift Storm')
    assert.ok(
      state.factions[hereticId].prestige < hereticPrestigeBefore,
      'Rift Storm must punish reckless high-paradox casters',
    )
    assert.ok(state.horrors.length >= 1, 'Rift Storm must spawn Astral Horrors')
    assert.ok(stepRes.tickEvents.some((e) => e.includes('PARADOX CATACLYSM')))

    // 3. Banish Astral Horror via dispel
    const horrorNodeId = state.horrors[0].nodeId
    state.factions[wardenId].mana = 120
    engine.applyFactionActions(state, wardenId, [
      { type: 'dispel', target: horrorNodeId },
      { type: 'dispel', target: horrorNodeId },
    ])
    assert.ok(state.stats.totalHorrorsBanished >= 1, 'Dispel should banish Astral Horrors')

    // 4. Conclave Censure vote resolves on Conclave Session tick
    state.factions[wardenId].mana = 100
    state.factions[loomId].mana = 100
    engine.applyFactionActions(state, wardenId, [{ type: 'censure_vote', target: hereticId }])
    engine.applyFactionActions(state, loomId, [{ type: 'censure_vote', target: hereticId }])
    state.nextConclaveTick = state.tick + 1
    engine.stepWorld(state)
    assert.ok(state.stats.totalCensuresPassed >= 1, 'Majority censure vote against exposed heretic must pass')
    assert.ok(state.factions[hereticId].metrics.timesCensured >= 1)

    // 5. Spell Theft via raid_reliquary with Soul Grimoire
    const targetNode = state.nodesById[state.factions[wardenId].homeNodeId]
    const adjNode = state.nodesById[targetNode.neighbors[0]]
    adjNode.ownerId = hereticId
    state.factions[wardenId].completedSpells.push('aegis_lattice')
    state.factions[hereticId].completedSpells.push('void_siphon', 'soul_grimoire')
    state.factions[hereticId].mana = 120
    targetNode.wardStrength = 0
    // Station overwhelming Riftbinders next door to win duel decisively
    engine.applyFactionActions(state, hereticId, [
      { type: 'summon_construct', target: adjNode.id, item: 'riftbinder' },
      { type: 'summon_construct', target: adjNode.id, item: 'riftbinder' },
    ])
    // Clear defenders to guarantee clean duel victory & Spell Theft check
    state.units = state.units.filter((u) => !(u.factionId === wardenId && u.nodeId === targetNode.id))
    const raid = engine.applyFactionActions(state, hereticId, [{ type: 'raid_reliquary', target: targetNode.id }])
    assert.equal(raid.applied, 1)
    assert.ok(state.factions[hereticId].completedSpells.includes('aegis_lattice'), 'Soul Grimoire raid should execute Spell Theft')
    assert.ok(state.stats.totalSpellsStolen >= 1)

    // 6. Strict bounds check across all state fields
    assert.ok(state.globalParadox >= 0 && state.globalParadox <= 100)
    assert.ok(state.realmStability >= 0 && state.realmStability <= 100)
    for (const f of Object.values(state.factions)) {
      assert.ok(f.mana >= 0 && f.mana <= 180)
      assert.ok(f.lore >= 0 && f.lore <= 180)
      assert.ok(f.paradox >= 0 && f.paradox <= 100)
      assert.ok(f.conclaveStanding >= 0 && f.conclaveStanding <= 100)
    }
  })
})

describe('arcane-conclave full runMatch across all 12 worlds, determinism & style strength', () => {
  it('is strictly deterministic for identical worldSpec, seed, and codebases', async () => {
    const world = engine.WORLDS[11] // holdout 22-node cataclysm world
    const m1 = await runMatch(engine, world, { seed: 2026 })
    const m2 = await runMatch(engine, world, { seed: 2026 })
    assert.deepEqual(m1.standings, m2.standings)
    assert.equal(m1.winnerId, m2.winnerId)
    assert.equal(m1.summary, m2.summary)
    assert.deepEqual(m1.timeline, m2.timeline)
  })

  it('runs all 12 worlds cleanly via runMatch with zero errors, bounded scores & active delegations', async () => {
    for (const world of engine.WORLDS) {
      const match = await runMatch(engine, world, { seed: 42 })
      assert.equal(match.worldId, world.id)
      assert.equal(match.family, 'arcane-conclave')
      assert.equal(match.standings.length, world.factions.length)
      assert.ok(match.winnerId, `${world.id} must have a winnerId`)

      match.standings.forEach((row, idx) => {
        assert.equal(row.rank, idx + 1)
        assert.ok(Number.isFinite(row.score) && row.score >= 0, `${world.id} invalid score for ${row.factionId}: ${row.score}`)
        assert.ok(row.metrics.paradox >= 0 && row.metrics.paradox <= 100)
      })

      for (const f of world.factions) {
        const tel = match.telemetry[f.id]
        assert.deepEqual(tel.typeErrors, [], `${world.id}/${f.id} typeErrors`)
        assert.deepEqual(tel.runtimeErrors, [], `${world.id}/${f.id} runtimeErrors: ${tel.runtimeErrors.join('; ')}`)
        assert.ok(tel.delegations > 0, `${world.id}/${f.id} expected active worker delegations`)
        assert.ok(tel.actionsApplied > 0, `${world.id}/${f.id} expected applied actions`)
      }
    }
  })

  it('all 4 strong styles (balanced, leyline_architect, rift_heretic, conclave_warden) clearly beat weak_baseline', async () => {
    const world = engine.WORLDS[0] // arc-01-aether-confluence (3 factions)
    const testFid = world.factions[0].id
    const seeds = [11, 29, 47]
    const strongStyles = ['balanced', 'leyline_architect', 'rift_heretic', 'conclave_warden']

    // Fixed rival codebases across comparisons
    const rivalCodebases = {}
    for (const f of world.factions) {
      if (f.id === testFid) continue
      rivalCodebases[f.id] = engine.baselineCodebase(world, f.id, f.style)
    }

    const avgScoreForStyle = async (style) => {
      let total = 0
      for (const seed of seeds) {
        const m = await runMatch(engine, world, {
          seed,
          codebases: {
            ...rivalCodebases,
            [testFid]: engine.baselineCodebase(world, testFid, style),
          },
        })
        const row = m.standings.find((s) => s.factionId === testFid)
        total += row.score
      }
      return total / seeds.length
    }

    const weakAvg = await avgScoreForStyle('weak_baseline')
    for (const style of strongStyles) {
      const strongAvg = await avgScoreForStyle(style)
      assert.ok(
        strongAvg > weakAvg + 40,
        `Expected ${style} (${strongAvg.toFixed(1)}) to beat weak_baseline (${weakAvg.toFixed(1)}) by > 40 pts`,
      )
    }
  })

  it('leyMatrix Coding API exposes 3-hop fluxGain, Lyapunov dParadox, and techFrontier without fog-of-war leaks', () => {
    const world = engine.WORLDS[0]
    const state = engine.createWorld(world, 616)
    const fid = world.factions[0].id
    const rivalId = world.factions[2].id

    const obs = engine.observeFaction(state, fid)
    const ley = obs.extra.leyMatrix
    assert.ok(ley && ley.fluxGain && ley.dParadox && Array.isArray(ley.techFrontier), 'leyMatrix API missing fields')

    // 1. fluxGain covers owned nodes and every neighbor with exact 3-hop downstream multiplier > 1
    const myNodes = state.nodes.filter((n) => n.ownerId === fid)
    for (const mn of myNodes) {
      assert.ok(ley.fluxGain[mn.id], `Missing fluxGain for owned node ${mn.id}`)
      for (const nbId of mn.neighbors) {
        const rec = ley.fluxGain[mn.id][nbId]
        assert.ok(rec, `Missing fluxGain[${mn.id}][${nbId}]`)
        assert.ok(rec.downstreamFluxMultiplier > 1.0, '3-hop downstreamFluxMultiplier should exceed 1.0')
        assert.equal(typeof rec.ownManaDelta, 'number')
        assert.equal(typeof rec.burnRisk, 'boolean')
      }
    }

    // 2. dParadox tracks Lyapunov stability, ritualDelta cataclysm risk, and nodeBurnMargins
    const dp = ley.dParadox
    assert.equal(dp.threshold, state.paradoxThreshold)
    assert.ok(Number.isFinite(dp.lyapunovV) && dp.lyapunovV >= 0)
    assert.ok(Number.isFinite(dp.passiveDriftPerTick))
    assert.ok(dp.ritualDelta.rift_ascension.paradoxPerStage > 0)
    assert.ok(dp.ritualDelta.aegis_sanctification.paradoxPerStage < 0)
    assert.equal(Object.keys(dp.nodeBurnMargins).length, myNodes.length)

    // Pushing globalParadox near threshold flags wouldTriggerCataclysm on rift_ascension
    state.globalParadox = state.paradoxThreshold - 5
    const dpHigh = engine.observeFaction(state, fid).extra.leyMatrix.dParadox
    assert.equal(dpHigh.ritualDelta.rift_ascension.wouldTriggerCataclysm, true)
    assert.equal(dpHigh.ritualDelta.aegis_sanctification.wouldTriggerCataclysm, false)

    // 3. techFrontier reports all 5 schools with tier-1 unlockDepth === 3
    assert.equal(ley.techFrontier.length, 5)
    for (const tf of ley.techFrontier) {
      assert.equal(tf.tier, 1)
      assert.equal(tf.unlockDepth, 3)
      assert.ok(tf.roiPerCost > 0)
    }

    // 4. Fog-of-war: changing hidden warded rival's activeChannel must NOT alter our fluxGain!
    const rivalHome = state.nodesById[state.factions[rivalId].homeNodeId]
    rivalHome.wardStrength = 70
    rivalHome.activeChannel = rivalHome.neighbors[0]
    const fgBefore = JSON.stringify(engine.observeFaction(state, fid).extra.leyMatrix.fluxGain)
    rivalHome.activeChannel = rivalHome.neighbors[rivalHome.neighbors.length - 1]
    const fgAfter = JSON.stringify(engine.observeFaction(state, fid).extra.leyMatrix.fluxGain)
    assert.equal(fgBefore, fgAfter, 'leyMatrix.fluxGain leaked hidden activeChannel of warded rival sanctum!')

    // 5. Strong doctrines consume leyMatrix API
    for (const style of ['balanced', 'leyline_architect', 'rift_heretic', 'conclave_warden']) {
      const cb = engine.baselineCodebase(world, fid, style)
      assert.ok(cb.doctrine.includes('ctx.extra.leyMatrix'), `Style ${style} should consume ctx.extra.leyMatrix`)
    }
  })
})
