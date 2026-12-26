import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import * as engine from './cyber-grid-wars.mjs'
import { validateEngineFamily } from '../core/contract.mjs'
import { checkFactionDoctrine, runMatch } from '../core/harness.mjs'

describe('cyber-grid-wars engine family contract & topology', () => {
  it('passes validateEngineFamily and exports 12 properly split worlds', () => {
    const errors = validateEngineFamily(engine)
    assert.deepEqual(errors, [], `Contract validation errors: ${errors.join('; ')}`)
    assert.equal(engine.FAMILY_ID, 'cyber-grid-wars')
    assert.equal(engine.FAMILY_META.id, 'cyber-grid-wars')
    assert.ok(Array.isArray(engine.FAMILY_META.mechanics) && engine.FAMILY_META.mechanics.length >= 4)
    assert.deepEqual(engine.FAMILY_META.roles, ['soc_lead', 'exploit_dev', 'netops'])

    assert.equal(engine.WORLDS.length, 12)
    const splits = { train: 0, sanity: 0, holdout: 0 }
    engine.WORLDS.forEach((w, idx) => {
      const prefix = `cyb-${String(idx + 1).padStart(2, '0')}-`
      assert.ok(w.id.startsWith(prefix), `World ${w.id} should start with ${prefix}`)
      splits[w.split] = (splits[w.split] || 0) + 1
    })
    assert.equal(splits.train, 10)
    assert.equal(splits.sanity, 1)
    assert.equal(splits.holdout, 1)
  })

  it('builds 16-28 connected nodes reachable from edge gateways for every world', () => {
    for (const w of engine.WORLDS) {
      const state = engine.createWorld(w, 101)
      assert.ok(state.nodes.length >= 16 && state.nodes.length <= 28, `${w.id} node count ${state.nodes.length}`)
      const edges = state.nodes.filter((n) => n.type === 'edge_gateway')
      assert.ok(edges.length >= 2, `${w.id} should have at least 2 edge gateways`)

      // BFS from all edge gateways must reach every node in the grid
      const visited = new Set(edges.map((e) => e.id))
      const queue = [...visited]
      while (queue.length) {
        const cur = state.nodesById[queue.shift()]
        for (const nb of cur.neighbors) {
          if (!visited.has(nb)) {
            visited.add(nb)
            queue.push(nb)
          }
        }
      }
      assert.equal(visited.size, state.nodes.length, `${w.id} has disconnected nodes`)
    }
  })

  it('type-checks baselineCodebase cleanly for all 5 styles on both Blue and Red roles', () => {
    const world = engine.WORLDS[0]
    const blueId = world.factions.find((f) => f.side === 'blue').id
    const redId = world.factions.find((f) => f.side !== 'blue').id
    const styles = ['weak_baseline', 'balanced', 'blue_zero_trust', 'red_stealth', 'red_blitz']

    for (const style of styles) {
      for (const fid of [blueId, redId]) {
        const cb = engine.baselineCodebase(world, fid, style)
        assert.ok(cb.doctrine && typeof cb.doctrine === 'string')
        assert.ok(cb.directives && typeof cb.directives === 'object')
        assert.ok(cb.strategy && typeof cb.strategy === 'string')
        assert.ok(cb.doctrine.includes('ctx.delegate'), `${fid}/${style} must use ctx.delegate`)
        const errs = checkFactionDoctrine(cb.doctrine)
        assert.deepEqual(errs, [], `Type errors in ${fid}/${style}: ${errs.join('; ')}`)
      }
    }
  })
})

describe('cyber-grid-wars strict fog-of-war & honeypot mechanics', () => {
  it('enforces strict topology fog-of-war and disguises honeypots from attackers', () => {
    const world = engine.WORLDS.find((w) => w.id === 'cyb-05-honeypot-labyrinth')
    const state = engine.createWorld(world, 77)
    const redId = 'red_apt'

    const obs0 = engine.observeFaction(state, redId)
    const allEdges = state.nodes.filter((n) => n.type === 'edge_gateway')
    assert.equal(obs0.nodes.length, allEdges.length, 'Attacker must initially see ONLY edge gateways')
    assert.ok(obs0.nodes.every((n) => n.type === 'edge_gateway'))

    // Deep non-edge assets must NOT be visible before recon
    const deepNodes = state.nodes.filter((n) => n.type !== 'edge_gateway')
    for (const dn of deepNodes) {
      assert.ok(!obs0.nodes.some((n) => n.id === dn.id), `Deep node ${dn.id} leaked before recon!`)
    }

    // Recon edge gateways to discover adjacent nodes (including at least one honeypot)
    for (const e of allEdges) {
      engine.applyFactionActions(state, redId, [{ type: 'recon', target: e.id }])
    }
    const obs1 = engine.observeFaction(state, redId)
    assert.ok(obs1.nodes.length > obs0.nodes.length, 'Recon should expand discovered topology')

    // Any discovered honeypot must appear disguised, NEVER as type 'honeypot' or isHoneypot=true
    const discoveredHps = state.nodes.filter((n) => n.isHoneypot && obs1.nodes.some((on) => on.id === n.id))
    assert.ok(discoveredHps.length >= 1, 'At least one honeypot should be reachable from edge recon in labyrinth')
    for (const hp of discoveredHps) {
      const seen = obs1.nodes.find((on) => on.id === hp.id)
      assert.notEqual(seen.type, 'honeypot', 'Undiscovered honeypot leaked its true type!')
      assert.equal(seen.isHoneypot, undefined, 'Attacker observation must never include isHoneypot!')
      assert.equal(seen.burnedHoneypot, false)
      assert.ok(seen.dataRemaining >= 75, 'Honeypot should present tempting decoy dataRemaining')
    }
  })

  it('hides undetected stealth implants from Blue until scan_node and hides false-positive flags', () => {
    const world = engine.WORLDS.find((w) => w.id === 'cyb-02-silent-vault-apt')
    const state = engine.createWorld(world, 99)
    const blueId = 'blue_ir'
    const redId = 'red_apt'

    // Plant a high-stealth APT implant directly on an internal data_lake
    const lake = state.nodes.find((n) => n.type === 'data_lake')
    lake.implants[redId] = {
      factionId: redId,
      accessLevel: 2,
      stealth: 88,
      backdoor: true,
      wormStrain: false,
      plantedTick: 0,
      detectedBy: [],
      exfiltrated: 0,
    }

    // Add a false-positive alert on another clean node
    const cleanNode = state.nodes.find((n) => n.type === 'core_router')
    cleanNode.alerts.push({
      id: 'al_fp_test',
      tick: 0,
      nodeId: cleanNode.id,
      kind: 'siem_anomaly',
      severity: 3,
      confirmed: false,
      falsePositive: true,
      suspectedFaction: null,
      detail: 'Traffic anomaly',
    })

    const blueObsBefore = engine.observeFaction(state, blueId)
    const lakeObsBefore = blueObsBefore.nodes.find((n) => n.id === lake.id)
    assert.equal(lakeObsBefore.detectedImplants.length, 0, 'Undetected stealth implant must NOT leak to Blue')
    assert.equal(blueObsBefore.visibleEnemies.length, 0, 'Unspotted APT must NOT appear in visibleEnemies')

    const fpAlert = blueObsBefore.extra.alerts.find((a) => a.id === 'al_fp_test')
    assert.ok(fpAlert, 'Blue should see unverified SIEM alert')
    assert.equal(fpAlert.falsePositive, undefined, 'falsePositive flag must be hidden from Blue')

    // Scanning the clean node clears the false positive
    engine.applyFactionActions(state, blueId, [{ type: 'scan_node', target: cleanNode.id }])
    const blueObsAfterCleanScan = engine.observeFaction(state, blueId)
    assert.equal(
      blueObsAfterCleanScan.extra.alerts.find((a) => a.id === 'al_fp_test'),
      undefined,
      'scan_node should clear false-positive alert',
    )

    // Repeated deep scanning on the compromised lake shreds stealth and exposes the APT!
    engine.applyFactionActions(state, blueId, [
      { type: 'scan_node', target: lake.id },
      { type: 'scan_node', target: lake.id },
    ])
    const blueObsAfterHunt = engine.observeFaction(state, blueId)
    const lakeObsAfterHunt = blueObsAfterHunt.nodes.find((n) => n.id === lake.id)
    assert.equal(lakeObsAfterHunt.detectedImplants.length, 1, 'Deep scans should reveal stealth implant')
    assert.equal(lakeObsAfterHunt.detectedImplants[0].factionId, redId)
    assert.ok(blueObsAfterHunt.visibleEnemies.some((e) => e.factionId === redId))
  })

  it('triggers honeypot trap, exposes pivot foothold, awards Blue bonus, and penalizes attacker', () => {
    const world = engine.WORLDS.find((w) => w.id === 'cyb-05-honeypot-labyrinth')
    const state = engine.createWorld(world, 55)
    const blueId = 'blue_soc'
    const redId = 'red_ransom'

    const hp = state.nodes.find((n) => n.isHoneypot)
    const pivotId = hp.neighbors[0]
    const pivot = state.nodesById[pivotId]

    // Give attacker a stealth foothold on the neighbor of the honeypot and discovery of hp
    pivot.implants[redId] = {
      factionId: redId,
      accessLevel: 2,
      stealth: 80,
      backdoor: false,
      wormStrain: false,
      plantedTick: 0,
      detectedBy: [],
      exfiltrated: 0,
    }
    if (!state.factions[redId].discoveredNodes.includes(pivotId)) state.factions[redId].discoveredNodes.push(pivotId)
    if (!state.factions[redId].discoveredNodes.includes(hp.id)) state.factions[redId].discoveredNodes.push(hp.id)

    const blueScoreBefore = engine.observeFaction(state, blueId).score
    const res = engine.applyFactionActions(state, redId, [{ type: 'lateral_move', from: pivotId, target: hp.id }])
    assert.equal(res.applied, 1)
    assert.equal(hp.implants[redId], undefined, 'Honeypot must NOT grant a foothold')
    assert.equal(state.stats.totalHoneypotTraps, 1)
    assert.equal(state.factions[redId].metrics.honeypotHitsTaken, 1)
    assert.equal(state.factions[blueId].metrics.honeypotTrapsSprung, 1)

    // Attacker now sees the honeypot as burned; Blue sees confirmed alert AND exposed pivot foothold!
    const redObs = engine.observeFaction(state, redId)
    const seenHp = redObs.nodes.find((n) => n.id === hp.id)
    assert.equal(seenHp.burnedHoneypot, true)
    assert.equal(seenHp.type, 'honeypot')

    const blueObs = engine.observeFaction(state, blueId)
    assert.ok(blueObs.score > blueScoreBefore, 'Blue score should increase after springing honeypot trap')
    const seenPivot = blueObs.nodes.find((n) => n.id === pivotId)
    assert.equal(seenPivot.detectedImplants.length, 1, 'Honeypot counter-intel should expose pivot foothold!')
    assert.ok(blueObs.extra.alerts.some((a) => a.kind === 'honeypot_trip' && a.confirmed))
  })

  it('supports worm propagation, isolation containment, dynamic honeypots, and coalition intel sharing', () => {
    const world = engine.WORLDS.find((w) => w.id === 'cyb-03-orbital-relay-crisis')
    const state = engine.createWorld(world, 202)
    state.wormSpreadRate = 0.99

    const edge = state.nodes.find((n) => n.type === 'edge_gateway')
    edge.patchLevel = 0
    edge.implants.red_state = {
      factionId: 'red_state',
      accessLevel: 2,
      stealth: 30,
      backdoor: false,
      wormStrain: true,
      plantedTick: 0,
      detectedBy: ['blue_soc'],
      exfiltrated: 0,
    }

    // Coalition intel share via Blue message transfers confirmed detection to blue_ir
    const irBefore = engine.observeFaction(state, 'blue_ir').nodes.find((n) => n.id === edge.id)
    assert.equal(irBefore.detectedImplants.length, 0)
    engine.applyFactionActions(state, 'blue_soc', [
      { type: 'message', target: 'blue_ir', message: `Confirmed worm on ${edge.id}`, meta: { kind: 'intel', nodeId: edge.id } },
    ])
    const irAfter = engine.observeFaction(state, 'blue_ir').nodes.find((n) => n.id === edge.id)
    assert.equal(irAfter.detectedImplants.length, 1, 'Coalition message should share confirmed detection with Blue ally')

    // Deploy dynamic honeypot linked to edge
    const nodesBefore = state.nodes.length
    const hpRes = engine.applyFactionActions(state, 'blue_soc', [{ type: 'deploy_honeypot', target: edge.id }])
    assert.equal(hpRes.applied, 1)
    assert.equal(state.nodes.length, nodesBefore + 1)

    // Isolating edge blocks worm spread during stepWorld
    engine.applyFactionActions(state, 'blue_ir', [{ type: 'isolate_node', target: edge.id }])
    assert.equal(edge.isolated, true)
    engine.stepWorld(state)
    assert.equal(state.stats.totalWormSpreads, 0, 'Isolating infected node must halt worm propagation')

    // Releasing isolation allows worm spread on next step
    engine.applyFactionActions(state, 'blue_ir', [{ type: 'isolate_node', target: edge.id, meta: { release: true } }])
    for (const nbId of edge.neighbors) {
      const nb = state.nodesById[nbId]
      if (!nb.isHoneypot) nb.patchLevel = 0
    }
    engine.stepWorld(state)
    assert.ok(
      state.stats.totalWormSpreads >= 1 || state.stats.totalHoneypotTraps >= 1,
      'Unisolated worm should either spread or hit an adjacent honeypot',
    )
  })
})

describe('cyber-grid-wars full runMatch across all 12 worlds, determinism & strength separation', () => {
  it('is strictly deterministic for identical worldSpec, seed, and codebases', async () => {
    const world = engine.WORLDS.find((w) => w.id === 'cyb-11-canary-grid-sanity')
    const m1 = await runMatch(engine, world, { seed: 31415 })
    const m2 = await runMatch(engine, world, { seed: 31415 })

    assert.deepEqual(m1.standings, m2.standings)
    assert.equal(m1.winnerId, m2.winnerId)
    assert.equal(m1.summary, m2.summary)
    assert.deepEqual(m1.telemetry, m2.telemetry)
    assert.deepEqual(m1.timeline, m2.timeline)
  })

  it('runs all 12 worlds cleanly via runMatch with zero errors and active worker delegations', async () => {
    for (let i = 0; i < engine.WORLDS.length; i++) {
      const world = engine.WORLDS[i]
      const res = await runMatch(engine, world, { seed: 1000 + i * 17 })

      assert.equal(res.worldId, world.id)
      assert.equal(res.family, 'cyber-grid-wars')
      assert.ok(res.ticksPlayed >= 1 && res.ticksPlayed <= world.maxTicks)
      assert.equal(res.standings.length, world.factions.length)
      assert.ok(world.factions.some((f) => f.id === res.winnerId))

      for (const f of world.factions) {
        const t = res.telemetry[f.id]
        assert.deepEqual(t.typeErrors, [], `${world.id}/${f.id} had type errors`)
        assert.deepEqual(t.runtimeErrors, [], `${world.id}/${f.id} had runtime errors: ${t.runtimeErrors.join('; ')}`)
        assert.ok(t.delegations > 0, `${world.id}/${f.id} should delegate to weak workers`)
        assert.ok(t.actionsApplied > 0, `${world.id}/${f.id} should apply actions`)
      }
    }
  })

  it('strong styles (blue_zero_trust, red_stealth, red_blitz) clearly outperform weak_baseline', async () => {
    const seeds = [11, 22, 33, 44]

    // 1. Blue strong (blue_zero_trust) vs Blue weak_baseline against the same Red stealth opponent
    const wVault = engine.WORLDS.find((w) => w.id === 'cyb-02-silent-vault-apt')
    let blueStrongTotal = 0
    let blueWeakTotal = 0
    for (const seed of seeds) {
      const strongRes = await runMatch(engine, wVault, {
        seed,
        codebases: {
          blue_ir: engine.baselineCodebase(wVault, 'blue_ir', 'blue_zero_trust'),
          red_apt: engine.baselineCodebase(wVault, 'red_apt', 'red_stealth'),
        },
      })
      const weakRes = await runMatch(engine, wVault, {
        seed,
        codebases: {
          blue_ir: engine.baselineCodebase(wVault, 'blue_ir', 'weak_baseline'),
          red_apt: engine.baselineCodebase(wVault, 'red_apt', 'red_stealth'),
        },
      })
      blueStrongTotal += strongRes.standings.find((s) => s.factionId === 'blue_ir').score
      blueWeakTotal += weakRes.standings.find((s) => s.factionId === 'blue_ir').score
    }
    assert.ok(
      blueStrongTotal > blueWeakTotal * 1.15,
      `Expected blue_zero_trust (${blueStrongTotal.toFixed(1)}) to clearly outperform weak_baseline (${blueWeakTotal.toFixed(1)})`,
    )

    // 2. Red stealth & Red blitz vs Red weak_baseline against the same balanced Blue opponent
    const wGrid = engine.WORLDS.find((w) => w.id === 'cyb-01-metro-power-grid')
    let redBlitzTotal = 0
    let redStealthTotal = 0
    let redWeakTotal = 0
    for (const seed of seeds) {
      const blitzRes = await runMatch(engine, wGrid, {
        seed,
        codebases: {
          blue_soc: engine.baselineCodebase(wGrid, 'blue_soc', 'balanced'),
          red_ransom: engine.baselineCodebase(wGrid, 'red_ransom', 'red_blitz'),
        },
      })
      const stealthRes = await runMatch(engine, wGrid, {
        seed,
        codebases: {
          blue_soc: engine.baselineCodebase(wGrid, 'blue_soc', 'balanced'),
          red_ransom: engine.baselineCodebase(wGrid, 'red_ransom', 'red_stealth'),
        },
      })
      const weakRes = await runMatch(engine, wGrid, {
        seed,
        codebases: {
          blue_soc: engine.baselineCodebase(wGrid, 'blue_soc', 'balanced'),
          red_ransom: engine.baselineCodebase(wGrid, 'red_ransom', 'weak_baseline'),
        },
      })
      redBlitzTotal += blitzRes.standings.find((s) => s.factionId === 'red_ransom').score
      redStealthTotal += stealthRes.standings.find((s) => s.factionId === 'red_ransom').score
      redWeakTotal += weakRes.standings.find((s) => s.factionId === 'red_ransom').score
    }
    assert.ok(
      redBlitzTotal > redWeakTotal * 1.5,
      `Expected red_blitz (${redBlitzTotal.toFixed(1)}) to clearly outperform weak_baseline (${redWeakTotal.toFixed(1)})`,
    )
    assert.ok(
      redStealthTotal > redWeakTotal * 1.5,
      `Expected red_stealth (${redStealthTotal.toFixed(1)}) to clearly outperform weak_baseline (${redWeakTotal.toFixed(1)})`,
    )
  })
})

describe('cyber-grid-wars world events, secret agendas, reputation & synergies', () => {
  it('triggers cascading emergent world events deterministically and exposes obs.extra.worldEvent', () => {
    const world = engine.WORLDS[0]
    const state = engine.createWorld(world, 606)
    assert.equal(engine.observeFaction(state, 'blue_soc').extra.worldEvent, null)

    const t1 = state.scheduledWorldEvents[0].tick
    while (state.tick < t1) {
      engine.stepWorld(state)
    }
    const blueEv = engine.observeFaction(state, 'blue_soc').extra.worldEvent
    const redEv = engine.observeFaction(state, 'red_ransom').extra.worldEvent
    assert.ok(blueEv && redEv, 'Both Blue and Red must observe active worldEvent')
    assert.equal(blueEv.id, redEv.id)
    assert.ok(
      ['zero_day_disclosure_wave', 'threat_intel_amnesty_drop', 'power_grid_peak_load_surge'].includes(blueEv.id),
    )

    // Verify Zero-Day Disclosure Wave raises vulnSurface on unpatched edge/auth nodes and rewards fast patching
    const sZd = engine.createWorld(world, 607)
    const edge = sZd.nodes.find((n) => n.type === 'edge_gateway')
    edge.patchLevel = 1
    const vulnBefore = edge.vulnSurface
    engine.triggerCyberWorldEvent(sZd, 'zero_day_disclosure_wave')
    assert.ok(edge.vulnSurface > vulnBefore, 'Zero-Day Disclosure Wave must raise edge vulnerability surface')
    const repBefore = sZd.factions.blue_soc.reputation
    engine.applyFactionActions(sZd, 'blue_soc', [{ type: 'patch_node', target: edge.id }])
    assert.ok(sZd.factions.blue_soc.reputation >= repBefore + 2, 'Zero-day patching should boost Blue reputation')

    // Verify Threat-Intel Amnesty Drop grants honeyKit/exploit & compute
    const sAm = engine.createWorld(world, 608)
    sAm.factions.blue_soc.resources.compute = 8
    sAm.factions.red_ransom.resources.exploits = 1
    engine.triggerCyberWorldEvent(sAm, 'threat_intel_amnesty_drop')
    assert.equal(sAm.factions.blue_soc.resources.compute, 11)
    assert.equal(sAm.factions.red_ransom.resources.exploits, 2)

    // Verify Power-Grid Peak Load Surge strains SCADA/core integrity
    const sPk = engine.createWorld(world, 609)
    const scada = sPk.nodes.find((n) => n.type === 'scada_grid')
    const intBefore = scada.integrity
    engine.triggerCyberWorldEvent(sPk, 'power_grid_peak_load_surge')
    assert.equal(scada.integrity, intBefore - 6)
  })

  it('tracks living reputation, enforces fog-private secret agendas, and awards synergy combos', () => {
    const world = engine.WORLDS.find((w) => w.id === 'cyb-03-orbital-relay-crisis')
    const state = engine.createWorld(world, 707)

    const blueObs = engine.observeFaction(state, 'blue_soc')
    const redObs = engine.observeFaction(state, 'red_state')
    assert.ok(blueObs.extra.secretAgenda?.id)
    assert.ok(redObs.extra.secretAgenda?.id)
    assert.equal(typeof blueObs.extra.reputation, 'number')
    for (const e of blueObs.visibleEnemies) {
      assert.equal(e.secretAgenda, undefined, 'Rival secretAgenda must never leak to Blue')
    }
    for (const e of redObs.visibleEnemies) {
      assert.equal(e.secretAgenda, undefined, 'Defender secretAgenda must never leak to Red')
    }

    // Completing secret agenda boosts score
    state.factions.blue_soc.secretAgendaId = 'clean_sweep_responder'
    state.factions.blue_soc.reputation = 68
    const s0 = engine.observeFaction(state, 'blue_soc').score
    state.factions.blue_soc.metrics.purges = 2
    const agAfter = engine.observeFaction(state, 'blue_soc').extra.secretAgenda
    assert.equal(agAfter.completed, true)
    assert.ok(engine.observeFaction(state, 'blue_soc').score > s0 + 10)

    // Blue Synergy: scan_node + purge_implant -> hunt_and_eradicate
    const edge = state.nodes.find((n) => n.type === 'edge_gateway')
    edge.implants.red_state = {
      factionId: 'red_state',
      accessLevel: 1,
      stealth: 30,
      backdoor: false,
      wormStrain: true,
      plantedTick: 0,
      detectedBy: ['blue_soc'],
      exfiltrated: 0,
    }
    state.factions.blue_soc.resources.compute = 16
    const blueSyn = engine.applyFactionActions(state, 'blue_soc', [
      { type: 'scan_node', target: edge.id },
      { type: 'purge_implant', target: edge.id },
    ])
    assert.ok(
      blueSyn.events.some((e) => e.includes('Hunt & Eradicate')),
      'scan_node + purge_implant in same tick must trigger Hunt & Eradicate synergy',
    )
    assert.ok(engine.observeFaction(state, 'blue_soc').extra.synergiesTriggered >= 1)

    // Red Synergy: recon + exploit -> recon_to_breach
    edge.patchLevel = 0
    edge.vulnSurface = 95
    state.factions.red_state.resources.compute = 16
    state.factions.red_state.resources.exploits = 3
    const redSyn = engine.applyFactionActions(state, 'red_state', [
      { type: 'recon', target: edge.id },
      { type: 'exploit', target: edge.id },
    ])
    assert.ok(
      redSyn.events.some((e) => e.includes('Recon-to-Breach Chain')),
      'recon + exploit in same tick must trigger Recon-to-Breach synergy',
    )
    assert.ok(engine.observeFaction(state, 'red_state').extra.synergiesTriggered >= 1)
  })
})

describe('cyber-grid-wars Iteration 3 Coding API: telemetryStream, attackGraph, firewall rules & polymorphic payloads', () => {
  it('exposes fog-safe telemetryStream and attackGraph (CVSS, pivotLatencyMs, betweenness & blast-radius centrality) inside obs.extra and obs.extra.api', () => {
    const world = engine.WORLDS.find((w) => w.id === 'cyb-05-honeypot-labyrinth')
    const state = engine.createWorld(world, 3030)
    const blueObs = engine.observeFaction(state, 'blue_soc')
    const redObs = engine.observeFaction(state, 'red_apt')

    assert.equal(blueObs.extra.api?.paradigm, 'packet-signature-firewall-and-forensic-graph')
    assert.deepEqual(blueObs.extra.api.telemetryStream, blueObs.extra.telemetryStream)
    assert.deepEqual(blueObs.extra.api.attackGraph, blueObs.extra.attackGraph)
    assert.ok(Array.isArray(blueObs.extra.telemetryStream) && blueObs.extra.telemetryStream.length >= 4)

    for (const fl of blueObs.extra.telemetryStream) {
      assert.equal(typeof fl.src, 'string')
      assert.equal(typeof fl.dst, 'string')
      assert.equal(typeof fl.port, 'number')
      assert.equal(typeof fl.entropy, 'number')
      assert.equal(typeof fl.bytes, 'number')
      assert.equal(typeof fl.signed, 'boolean')
      assert.equal(typeof fl.anomalyHint, 'string')
      assert.equal(fl.falsePositive, undefined, 'telemetryStream must never leak falsePositive')
      assert.equal(fl.factionId, undefined, 'telemetryStream must never leak attacker factionId')
    }

    // Blue attackGraph covers full grid with CVSS vectors, pivot latencies, and centralities
    assert.equal(blueObs.extra.attackGraph.nodeCount, state.nodes.length)
    for (const n of Object.values(blueObs.extra.attackGraph.nodes)) {
      assert.ok(n.cvss.vector.startsWith('CVSS:3.1/'))
      assert.ok(n.cvss.baseScore >= 1.0 && n.cvss.baseScore <= 10.0)
      assert.ok(n.pivotLatencyMs >= 10)
      assert.ok(n.betweennessCentrality >= 0 && n.betweennessCentrality <= 1)
      assert.ok(n.blastRadiusCentrality >= 0 && n.blastRadiusCentrality <= 1)
    }

    // Red attackGraph strictly enforces topology fog-of-war & honeypot disguise!
    const allEdges = state.nodes.filter((n) => n.type === 'edge_gateway')
    assert.equal(redObs.extra.attackGraph.nodeCount, allEdges.length, 'Red attackGraph must only include discovered nodes')
    for (const n of Object.values(redObs.extra.attackGraph.nodes)) {
      assert.equal(n.firewallRule, undefined, 'Blue firewallRule config must not leak to Red')
    }
  })

  it('supports declarative deploy_rule for Blue and polymorphic payload shaping (obfuscate + targetPort) for Red', () => {
    const world = engine.WORLDS[0]
    const state = engine.createWorld(world, 4040)
    const edge = state.nodes.find((n) => n.type === 'edge_gateway')
    edge.patchLevel = 1
    edge.vulnSurface = 75

    // Blue programs a declarative firewall/IDS rule blocking port 80 and flagging entropy > 6.2
    const ruleRes = engine.applyFactionActions(state, 'blue_soc', [
      { type: 'deploy_rule', target: edge.id, meta: { maxEntropy: 6.2, blockPort: 80, alertThreshold: 2 } },
    ])
    assert.equal(ruleRes.applied, 1)
    assert.equal(edge.firewallRule.maxEntropy, 6.2)
    assert.equal(edge.firewallRule.blockPort, 80)
    assert.equal(edge.firewallRule.alertThreshold, 2)

    // Standard un-obfuscated Red exploit on default port 80 trips Blue's firewall rule!
    state.factions.red_ransom.resources.compute = 20
    const rawRes = engine.applyFactionActions(state, 'red_ransom', [{ type: 'exploit', target: edge.id }])
    assert.equal(rawRes.applied, 1)
    assert.ok(state.factions.blue_soc.metrics.ruleBlocks >= 1, 'Firewall rule must trigger on blocked port / high entropy')
    assert.ok(
      edge.alerts.some((a) => a.kind === 'firewall_port_block' || a.kind === 'ids_entropy_alert'),
      'Firewall/IDS rule must emit alert on match',
    )

    // Polymorphic payload shaping (obfuscate: true, targetPort: 443) lowers entropy and bypasses port 80 block!
    const blocksBefore = state.factions.blue_soc.metrics.ruleBlocks
    const polyRes = engine.applyFactionActions(state, 'red_ransom', [
      { type: 'exploit', target: edge.id, meta: { obfuscate: true, targetPort: 443 } },
    ])
    assert.equal(polyRes.applied, 1)
    assert.equal(state.factions.red_ransom.metrics.polymorphicOps, 1)
    assert.equal(
      state.factions.blue_soc.metrics.ruleBlocks,
      blocksBefore,
      'Polymorphic obfuscated payload on port 443 must evade maxEntropy=6.2 / blockPort=80 rule',
    )
    const polyFlow = state.telemetryLog[state.telemetryLog.length - 1]
    assert.equal(polyFlow.port, 443)
    assert.ok(polyFlow.entropy <= 6.2, `Expected obfuscated flow entropy <= 6.2, got ${polyFlow.entropy}`)

    // Verify upgraded Blue & Red doctrines use attackGraph centrality, telemetryStream entropy, deploy_rule, and obfuscate
    const blueCb = engine.baselineCodebase(world, 'blue_soc', 'blue_zero_trust')
    const redCb = engine.baselineCodebase(world, 'red_ransom', 'red_stealth')
    assert.ok(blueCb.doctrine.includes('deploy_rule') && blueCb.doctrine.includes('betweennessCentrality') && blueCb.doctrine.includes('telemetryStream'))
    assert.ok(redCb.doctrine.includes('obfuscate') && redCb.doctrine.includes('targetPort') && redCb.doctrine.includes('blastRadiusCentrality'))
    assert.deepEqual(checkFactionDoctrine(blueCb.doctrine), [])
    assert.deepEqual(checkFactionDoctrine(redCb.doctrine), [])
  })
})
