import test from 'node:test'
import assert from 'node:assert/strict'
import * as engine from './orbital-megastructure.mjs'
import { validateEngineFamily } from '../core/contract.mjs'
import { checkFactionDoctrine, runMatch } from '../core/harness.mjs'

const STYLES = ['weak_baseline', 'balanced', 'swarm_builder', 'belt_logistics', 'patent_shark']
const ROLES = ['chief_engineer', 'orbital_nav', 'debris_ops', 'treaty_counsel']
const VALID_CONSORTIA = new Set([
  'helios_collective',
  'belt_miners_union',
  'horizon_foundry',
  'aegis_directorate',
  'zero_g_syndicate',
])

function assertStateInvariants(state) {
  for (const s of state.shells) {
    assert.ok(Number.isFinite(s.debris) && s.debris >= 0 && s.debris <= 100, `Debris out of [0,100] at ${s.id}: ${s.debris}`)
    assert.ok(Number.isInteger(s.collectors) && s.collectors >= 0 && s.collectors <= 6, `Invalid collectors at ${s.id}: ${s.collectors}`)
    assert.ok(Number.isFinite(s.oreReserve) && s.oreReserve >= 0, `Negative oreReserve at ${s.id}`)
    assert.ok(Number.isFinite(s.propellantReserve) && s.propellantReserve >= 0, `Negative propellantReserve at ${s.id}`)
    assert.ok(s.tetherIntegrity >= 0 && s.tetherIntegrity <= 100, `Invalid tetherIntegrity at ${s.id}`)
    assert.ok(s.shieldTicks >= 0, `Negative shieldTicks at ${s.id}`)
  }

  let sumDeliveredByFactions = 0
  let sumSharesByFactions = 0
  for (const c of Object.values(state.consortia)) {
    assert.ok(c.reputation >= 0 && c.reputation <= 100, `Reputation out of bounds for ${c.id}: ${c.reputation}`)
    assert.ok(Number.isFinite(c.ownershipShares) && c.ownershipShares >= 0, `Invalid ownershipShares for ${c.id}`)
    sumDeliveredByFactions += c.stats.modulesDelivered
    sumSharesByFactions += c.ownershipShares
    for (const [k, v] of Object.entries(c.resources)) {
      assert.ok(Number.isFinite(v) && v >= 0, `Invalid resource ${k}=${v} for ${c.id}`)
    }
    assert.ok(c.resources.energy <= 260, `Energy exceeded cap for ${c.id}`)
  }

  const sumDeliveredByPhases =
    state.megastructure.phases.reduce((a, p) => a + p.completed, 0) + state.megastructure.overdriveModules
  assert.equal(
    sumDeliveredByFactions,
    state.ledger.totalModulesDelivered,
    `Module conservation mismatch (factions ${sumDeliveredByFactions} vs ledger ${state.ledger.totalModulesDelivered})`,
  )
  assert.equal(
    sumDeliveredByPhases,
    state.ledger.totalModulesDelivered,
    `Module phase conservation mismatch (phases ${sumDeliveredByPhases} vs ledger ${state.ledger.totalModulesDelivered})`,
  )
  assert.ok(
    Math.abs(sumSharesByFactions - state.ledger.totalSharesIssued) < 0.2,
    `Ownership share conservation mismatch (${sumSharesByFactions} vs ${state.ledger.totalSharesIssued})`,
  )

  for (const t of state.tugs) {
    assert.ok(t.hp > 0 && t.hp <= t.maxHp, `Invalid tug hp ${t.hp}/${t.maxHp} for ${t.id}`)
    assert.ok(state.shellsById[t.shellId], `Tug ${t.id} in nonexistent shell ${t.shellId}`)
    assert.ok(t.cargo.alloys >= 0 && t.cargo.electronics >= 0 && t.cargo.propellant >= 0, `Negative cargo on ${t.id}`)
  }
}

test('validateEngineFamily passes and WORLDS has 12 distinct orbital worlds with required splits, 16-24 symmetric shells, and 3-5 consortia', () => {
  const errors = validateEngineFamily(engine)
  assert.deepEqual(errors, [])
  assert.equal(engine.FAMILY_ID, 'orbital-megastructure')
  assert.deepEqual(engine.FAMILY_META.roles, ROLES)
  assert.equal(engine.WORLDS.length, 12)

  const splits = { train: 0, sanity: 0, holdout: 0 }
  for (let i = 0; i < engine.WORLDS.length; i++) {
    const w = engine.WORLDS[i]
    const prefix = `orb-${String(i + 1).padStart(2, '0')}-`
    assert.ok(w.id.startsWith(prefix), `Expected ${w.id} to start with ${prefix}`)
    assert.ok(w.split in splits, `Unknown split ${w.split}`)
    splits[w.split] += 1
    assert.ok(w.shellCount >= 16 && w.shellCount <= 24, `Shell count ${w.shellCount} out of [16,24] for ${w.id}`)
    assert.ok(w.factions.length >= 3 && w.factions.length <= 5, `Expected 3-5 consortia for ${w.id}`)
    for (const f of w.factions) {
      assert.ok(VALID_CONSORTIA.has(f.id), `Unexpected consortium id ${f.id} in ${w.id}`)
    }

    const st = engine.createWorld(w, 101 + i)
    assert.equal(st.shells.length, w.shellCount)
    assertStateInvariants(st)

    // Verify all 6 orbital band types exist
    const types = new Set(st.shells.map((s) => s.type))
    for (const reqType of ['solar_ring', 'low_orbit', 'lagrange', 'radiation_vault', 'mass_driver', 'tether_dock']) {
      assert.ok(types.has(reqType), `Missing shell type ${reqType} in ${w.id}`)
    }

    // Verify full connectivity & exact symmetric delta-V edges
    const visited = new Set([st.shells[0].id])
    const queue = [st.shells[0].id]
    while (queue.length) {
      const cur = st.shellsById[queue.shift()]
      for (const nid of cur.neighbors) {
        const nb = st.shellsById[nid]
        assert.ok(nb && nb.neighbors.includes(cur.id), `Non-symmetric edge ${cur.id}-${nid} in ${w.id}`)
        assert.equal(
          cur.edgeDeltaV[nid],
          nb.edgeDeltaV[cur.id],
          `Asymmetric delta-V on ${cur.id}-${nid} in ${w.id}`,
        )
        assert.ok(cur.edgeDeltaV[nid] > 0, `Non-positive delta-V on ${cur.id}-${nid}`)
        if (!visited.has(nid)) {
          visited.add(nid)
          queue.push(nid)
        }
      }
    }
    assert.equal(visited.size, st.shells.length, `Disconnected orbital shell graph in ${w.id}`)
  }

  assert.deepEqual(splits, { train: 10, sanity: 1, holdout: 1 })
})

test('all 5 baselineCodebase styles pass checkFactionDoctrine with 0 errors and define all 4 role directives', () => {
  const world = engine.WORLDS[0]
  const fid = world.factions[0].id
  for (const style of STYLES) {
    const cb = engine.baselineCodebase(world, fid, style)
    assert.equal(typeof cb.doctrine, 'string')
    assert.equal(typeof cb.strategy, 'string')
    assert.equal(typeof cb.directives, 'object')
    for (const role of ROLES) {
      assert.ok(
        typeof cb.directives[role] === 'string' && cb.directives[role].length > 20,
        `Missing ${role} directive for ${style}`,
      )
    }
    const typeErrors = checkFactionDoctrine(cb.doctrine)
    assert.deepEqual(typeErrors, [], `Type errors in ${style} doctrine: ${typeErrors.join('; ')}`)
  }
})

test('strict fog-of-war hides rival blueprint patents, silent tug payloads, and covert debris-seeding ops until tracked by optical radar', () => {
  const world = engine.WORLDS[5] // orb-06-patent-syndicate-ring (includes zero_g_syndicate & aegis_directorate)
  const st = engine.createWorld(world, 77)
  const observerId = 'aegis_directorate'
  const covertId = 'zero_g_syndicate'

  // Give both consortia plenty of resources to exercise covert mechanics cleanly
  st.consortia[covertId].resources.research = 50
  st.consortia[covertId].resources.credits = 80
  st.consortia[covertId].resources.propellant = 80
  st.consortia[covertId].resources.alloys = 80
  st.consortia[observerId].resources.propellant = 80
  st.consortia[observerId].resources.energy = 100
  st.consortia[observerId].resources.influence = 30
  st.consortia[observerId].resources.credits = 60

  // Ensure observer does NOT start with optical radar on covertId's home shell or a distant outer shell
  const covertHome = st.shellsById[st.consortia[covertId].homeShellId]
  const obsInitial = engine.observeFaction(st, observerId)
  const farShell = obsInitial.nodes.find(
    (n) => n.radarLevel === 0 && n.id !== covertHome.id && (n.type === 'tether_dock' || n.type === 'radiation_vault'),
  )
  assert.ok(farShell, 'Should have an untracked outer shell (radarLevel === 0)')
  assert.equal(farShell.owner, undefined, 'Fog leak: owner exposed on untracked shell')
  assert.equal(farShell.oreReserve, undefined, 'Fog leak: oreReserve exposed on untracked shell')
  assert.equal(farShell.shieldTicks, undefined, 'Fog leak: shieldTicks exposed on untracked shell')

  // 1. Covert blueprint patent drafting stays strictly hidden until optical radar lock or patent_audit
  const draftRes = engine.applyFactionActions(st, covertId, [
    { type: 'claim_patent', item: 'photonic_mirror_film', meta: { covert: true } },
  ])
  assert.equal(draftRes.applied, 1)
  assert.ok(st.consortia[covertId].secretPatents.includes('photonic_mirror_film'))

  // Ensure observer has radarLevel < 2 on covertHome
  const obsAfterDraft = engine.observeFaction(st, observerId)
  assert.equal(obsAfterDraft.extra.trackedIntel.rivalBlueprints.length, 0, 'Fog leak: covert blueprint patent leaked before radar/audit')
  const rivalRow0 = obsAfterDraft.extra.rivals.find((r) => r.factionId === covertId)
  assert.equal(rivalRow0.trackedSecretPatents, undefined, 'Fog leak: secretPatents appeared in rival summary')
  assert.ok(!obsAfterDraft.events.some((e) => e.type === 'blueprint_drafted'), 'Fog leak: blueprint_drafted event leaked')

  // 2. Silent tug carrying cargo into untracked shell stays completely hidden at radar 0, unidentified at radar 1, revealed at radar 2
  const covertTug = st.tugs.find((t) => t.factionId === covertId)
  covertTug.shellId = farShell.id
  covertTug.destinationShellId = farShell.id
  covertTug.transitTicks = 0
  covertTug.stealth = true
  covertTug.mission = 'sabotage'
  covertTug.cargo = { alloys: 12, electronics: 6, propellant: 0 }

  // At radarLevel 0: completely invisible
  const obsRadar0 = engine.observeFaction(st, observerId)
  assert.ok(
    !obsRadar0.visibleEnemies.some((e) => e.shellId === farShell.id),
    'Fog leak: silent tug visible in untracked shell (radarLevel === 0)',
  )
  assert.equal(obsRadar0.extra.trackedIntel.silentTugsTracked.length, 0)

  // 3. Covert debris-seeding / tether sabotage op stays hidden when untracked!
  const sabRes = engine.applyFactionActions(st, covertId, [
    { type: 'sabotage_tether', target: farShell.id, meta: { mode: 'seed_debris' } },
  ])
  assert.equal(sabRes.applied, 1)
  const obsAfterSab = engine.observeFaction(st, observerId)
  assert.equal(obsAfterSab.extra.trackedIntel.detectedCovertOps.length, 0, 'Fog leak: covert op detected without optical radar')
  assert.ok(
    !obsAfterSab.events.some((e) => e.culpritId === covertId),
    'Fog leak: covert saboteur culpritId leaked in events without optical radar',
  )

  // Move observer tug adjacent to farShell -> radarLevel === 1 -> silent tug is unidentified blip with NO payload/owner!
  const obsTug = st.tugs.find((t) => t.factionId === observerId)
  const adjToFar = st.shellsById[farShell.id].neighbors.find((nid) => nid !== covertHome.id)
  const adjLaunch = engine.applyFactionActions(st, observerId, [
    { type: 'launch_tug', actorId: obsTug.id, to: adjToFar, meta: { rush: true } },
  ])
  assert.equal(adjLaunch.applied, 1)
  const obsRadar1 = engine.observeFaction(st, observerId)
  const farNode1 = obsRadar1.nodes.find((n) => n.id === farShell.id)
  if (farNode1.radarLevel === 1) {
    const blip = obsRadar1.visibleEnemies.find((e) => e.shellId === farShell.id)
    assert.ok(blip, 'Passive scan (radar 1) should see unidentified contact blip')
    assert.equal(blip.identified, false)
    assert.equal(blip.factionId, undefined, 'Fog leak: silent tug owner leaked at radarLevel 1')
    assert.equal(blip.payload, undefined, 'Fog leak: silent tug payload leaked at radarLevel 1')
    assert.equal(blip.mission, undefined, 'Fog leak: silent tug mission leaked at radarLevel 1')
  }

  // Now move observer tug directly onto farShell -> active optical radar lock (radarLevel === 2)!
  // Both the silent tug payload AND the covert debris-seeding op are now revealed!
  obsTug.transitTicks = 0
  const lockLaunch = engine.applyFactionActions(st, observerId, [
    { type: 'launch_tug', actorId: obsTug.id, to: farShell.id, meta: { rush: true } },
  ])
  assert.equal(lockLaunch.applied, 1)
  const obsRadar2 = engine.observeFaction(st, observerId)
  const farNode2 = obsRadar2.nodes.find((n) => n.id === farShell.id)
  assert.equal(farNode2.radarLevel, 2)
  assert.equal(farNode2.tracked, true)

  const revealedTug = obsRadar2.extra.trackedIntel.silentTugsTracked.find((t) => t.id === covertTug.id)
  assert.ok(revealedTug, 'Active optical radar (level 2) should track silent tug')
  assert.equal(revealedTug.factionId, covertId)
  assert.equal(revealedTug.mission, 'sabotage')
  assert.equal(revealedTug.payload.alloys, 12)
  assert.equal(revealedTug.payload.electronics, 6)

  const detectedOp = obsRadar2.extra.trackedIntel.detectedCovertOps.find((op) => op.shellId === farShell.id)
  assert.ok(detectedOp, 'Active optical radar (level 2) should expose covert debris-seeding op')
  assert.equal(detectedOp.culpritId, covertId)

  // Legal Treaty Patent Audit exposes covert blueprint patents!
  const auditRes = engine.applyFactionActions(st, observerId, [
    { type: 'arbitrate_treaty', item: 'patent_audit', target: covertId },
  ])
  assert.equal(auditRes.applied, 1)
  const obsAfterAudit = engine.observeFaction(st, observerId)
  const exposed = obsAfterAudit.extra.trackedIntel.rivalBlueprints.find((rb) => rb.factionId === covertId)
  assert.ok(exposed && exposed.blueprints.includes('photonic_mirror_film'), 'Patent audit should expose rival covert blueprint')

  // Next tick: submit optical radar evidence to Sabotage Tribunal and win restitution!
  engine.stepWorld(st)
  const creditsBefore = st.consortia[observerId].resources.credits
  const culpritBefore = st.consortia[covertId].resources.credits
  const tribRes = engine.applyFactionActions(st, observerId, [
    { type: 'arbitrate_treaty', item: 'sabotage_tribunal', target: covertId },
  ])
  assert.equal(tribRes.applied, 1)
  assert.ok(st.consortia[observerId].resources.credits > creditsBefore, 'Sabotage tribunal conviction must pay restitution')
  assert.equal(
    Math.round((st.consortia[observerId].resources.credits - creditsBefore) * 10),
    Math.round((culpritBefore - st.consortia[covertId].resources.credits) * 10),
    'Tribunal restitution transfer must conserve credits exactly',
  )
  assertStateInvariants(st)
})

test('Kessler cascade mechanics damage everyone, spread to neighbors, and clear_debris contains cascade; delta-V, CME shielding, milestones & royalties conserve exact totals', () => {
  const world = engine.WORLDS[1] // orb-02-kessler-gauntlet
  const st = engine.createWorld(world, 55)
  const [f0, f1] = world.factions.map((f) => f.id)

  // 1. Exact delta-V calculation & mass-driver catapult discount
  const massDriver = st.shells.find((s) => s.type === 'mass_driver')
  const mdNeighbor = st.shellsById[massDriver.neighbors[0]]
  const rawEdge = massDriver.edgeDeltaV[mdNeighbor.id]
  const catapultRoute = engine.computeTransferDeltaV(st, massDriver.id, mdNeighbor.id, f0)
  assert.ok(catapultRoute.deltaV < rawEdge, `Intact mass-driver catapult (${catapultRoute.deltaV}) must reduce delta-V below raw (${rawEdge})`)

  // 2. Kessler Cascade triggers damage to EVERYONE's assets and spills into neighbor shells!
  const targetShell = st.shellsById[st.consortia[f0].homeShellId]
  targetShell.debris = targetShell.kesslerThreshold + 12
  targetShell.kesslerCascade = true
  targetShell.shieldTicks = 0
  targetShell.collectors = 3
  // Park BOTH f0 and f1 tugs in targetShell to prove Kessler damages EVERYONE!
  const tug0 = st.tugs.find((t) => t.factionId === f0)
  const tug1 = st.tugs.find((t) => t.factionId === f1)
  tug0.shellId = targetShell.id
  tug0.transitTicks = 0
  tug1.shellId = targetShell.id
  tug1.transitTicks = 0
  const hp0Before = tug0.hp
  const hp1Before = tug1.hp
  const neighborShell = st.shellsById[targetShell.neighbors[0]]
  const nbDebrisBefore = neighborShell.debris

  engine.stepWorld(st)
  assert.ok(tug0.hp < hp0Before, 'Kessler cascade must damage owner tug')
  assert.ok(tug1.hp < hp1Before, 'Kessler cascade must damage rival tug in same shell too')
  assert.ok(neighborShell.debris > nbDebrisBefore, 'Kessler cascade must spill debris into adjacent concentric shells')
  assertStateInvariants(st)

  // 3. clear_debris reduces debris & contains cascade
  st.consortia[f0].resources.energy = 100
  st.consortia[f0].resources.propellant = 60
  targetShell.debris = targetShell.kesslerThreshold + 5
  targetShell.kesslerCascade = true
  const clearRes = engine.applyFactionActions(st, f0, [{ type: 'clear_debris', target: targetShell.id }])
  assert.equal(clearRes.applied, 1)
  assert.equal(targetShell.kesslerCascade, false, 'clear_debris should contain Kessler cascade below threshold')
  assert.ok(st.consortia[f0].stats.cascadesContained >= 1)

  // 4. Synchronized Solar Flare CME warning & harden_shield protection
  const stFlare = engine.createWorld(engine.WORLDS[3], 91) // orb-04-carrington-furnace
  const [fa, fb] = engine.WORLDS[3].factions.map((f) => f.id)
  const homeA = stFlare.shellsById[stFlare.consortia[fa].homeShellId]
  const homeB = stFlare.shellsById[stFlare.consortia[fb].homeShellId]
  stFlare.solarCycle.status = 'cme_impact'
  stFlare.solarCycle.remainingTicks = 2
  stFlare.solarCycle.intensity = 1.2
  stFlare.solarCycle.targetBands = ['solar_ring', 'low_orbit', 'lagrange']
  homeA.shieldTicks = 0
  homeB.shieldTicks = 0
  stFlare.consortia[fa].resources.energy = 80
  stFlare.consortia[fa].resources.electronics = 40
  stFlare.consortia[fb].resources.energy = 80
  const shieldRes = engine.applyFactionActions(stFlare, fa, [{ type: 'harden_shield', target: homeA.id }])
  assert.equal(shieldRes.applied, 1)
  assert.ok(homeA.shieldTicks >= 4)
  engine.stepWorld(stFlare)
  assert.ok(stFlare.consortia[fa].stats.flaresWeatheredShielded >= 1, 'Shielded consortium should record flaresWeatheredShielded')
  assert.equal(stFlare.consortia[fb].stats.flaresWeatheredShielded, 0)
  assertStateInvariants(stFlare)

  // 5. Shared Megastructure Phase completion + Patent Royalties + Tug Cargo Conservation
  const stMega = engine.createWorld(engine.WORLDS[10], 33)
  const [m0, m1] = engine.WORLDS[10].factions.map((f) => f.id)
  stMega.consortia[m0].resources.research = 50
  stMega.consortia[m0].resources.credits = 60
  stMega.consortia[m1].resources.alloys = 120
  stMega.consortia[m1].resources.electronics = 80
  stMega.consortia[m1].resources.energy = 100
  stMega.consortia[m1].resources.credits = 60

  // m0 publishes truss_autowelder patent
  const patRes = engine.applyFactionActions(stMega, m0, [{ type: 'claim_patent', item: 'truss_autowelder' }])
  assert.equal(patRes.applied, 1)
  const m0CredBefore = stMega.consortia[m0].resources.credits
  const m1CredBefore = stMega.consortia[m1].resources.credits

  // m1 delivers 2 modules -> pays conserved royalty to m0!
  const delRes = engine.applyFactionActions(stMega, m1, [
    { type: 'deliver_module', target: stMega.consortia[m1].homeShellId, amount: 2 },
  ])
  assert.equal(delRes.applied, 1)
  const royaltyReceived = Math.round((stMega.consortia[m0].resources.credits - m0CredBefore) * 10) / 10
  assert.equal(royaltyReceived, 3.5, 'Patent holder m0 must receive exact truss_autowelder royalty (3.5 credits)')
  assert.equal(stMega.consortia[m1].stats.royaltiesPaid, 3.5)
  assert.equal(stMega.consortia[m0].stats.royaltiesEarned, 3.5)
  // m1 also received +16 milestone delivery credit (+8 * 2) minus 3.5 royalty
  assert.equal(
    Math.round((stMega.consortia[m1].resources.credits - m1CredBefore) * 10) / 10,
    12.5,
    'Deliverer net credits should equal delivery dividend minus exact royalty paid',
  )

  // Tug cargo conservation across multi-hop launch + stepWorld arrival
  const m0Tug = stMega.tugs.find((t) => t.factionId === m0 && t.shellId === stMega.consortia[m0].homeShellId)
  const twoHopTarget = stMega.shells.find((s) => {
    const r = engine.computeTransferDeltaV(stMega, m0Tug.shellId, s.id, m0)
    return r && r.hops >= 2 && s.type === 'radiation_vault'
  })
  assert.ok(twoHopTarget, 'Should find a 2-hop radiation vault')
  stMega.consortia[m0].resources.propellant = 80
  stMega.consortia[m0].resources.alloys = 50
  const alloysBeforeLaunch = stMega.consortia[m0].resources.alloys
  const launchCargo = engine.applyFactionActions(stMega, m0, [
    { type: 'launch_tug', actorId: m0Tug.id, to: twoHopTarget.id, meta: { cargo: { alloys: 15 } } },
  ])
  assert.equal(launchCargo.applied, 1)
  assert.equal(m0Tug.transitTicks, 1)
  assert.equal(m0Tug.cargo.alloys, 15)
  assert.equal(stMega.consortia[m0].resources.alloys, alloysBeforeLaunch - 15)
  engine.stepWorld(stMega)
  assert.equal(m0Tug.transitTicks, 0)
  assert.equal(m0Tug.shellId, twoHopTarget.id)
  assert.equal(m0Tug.cargo.alloys, 0, 'Cargo should unload cleanly on arrival')
  assert.ok(stMega.consortia[m0].resources.alloys >= alloysBeforeLaunch, 'Unloaded cargo alloys must return to stockpile')

  // Cooperative power beaming & messaging
  const beamRes = engine.applyFactionActions(stMega, m1, [
    { type: 'beam_power', amount: 20, meta: { toFactionId: m0 } },
    { type: 'message', target: m0, message: 'Power beamed to your vault.' },
  ])
  assert.equal(beamRes.applied, 2)
  assert.ok(engine.observeFaction(stMega, m0).mailbox.some((m) => m.text.includes('Power beamed')))
  assertStateInvariants(stMega)
})

test('runMatch is strictly deterministic for identical seeds and distinct across seeds', async () => {
  const world = engine.WORLDS[10] // orb-11-orbital-proving-ring (sanity)
  const m1 = await runMatch(engine, world, { seed: 2026 })
  const m2 = await runMatch(engine, world, { seed: 2026 })
  const m3 = await runMatch(engine, world, { seed: 9099 })

  assert.deepEqual(m1.standings, m2.standings)
  assert.equal(m1.winnerId, m2.winnerId)
  assert.deepEqual(m1.telemetry, m2.telemetry)
  assert.deepEqual(m1.timeline, m2.timeline)
  assert.notDeepEqual(m1.standings, m3.standings)
})

test('all 12 orbital megastructure worlds complete cleanly via runMatch with zero runtime/type errors and active delegations', async () => {
  for (let i = 0; i < engine.WORLDS.length; i++) {
    const world = engine.WORLDS[i]
    const result = await runMatch(engine, world, { seed: 500 + i * 17 })

    assert.equal(result.worldId, world.id)
    assert.equal(result.family, 'orbital-megastructure')
    assert.ok(result.winnerId, `No winner in ${world.id}`)
    assert.equal(result.standings.length, world.factions.length)
    assert.ok(result.standings[0].score > 0, `Winner score must be positive in ${world.id}`)
    assert.ok(result.ticksPlayed >= 15, `Match ended too early in ${world.id}`)

    // Verify standings sorted descending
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
      assert.deepEqual(
        tel.runtimeErrors,
        [],
        `Runtime errors for ${f.id} in ${world.id}: ${tel.runtimeErrors.join('; ')}`,
      )
      assert.ok(tel.actionsApplied >= 20, `Too few actions applied (${tel.actionsApplied}) for ${f.id} in ${world.id}`)
      assert.ok(tel.delegations >= 20, `Too few worker delegations (${tel.delegations}) for ${f.id} in ${world.id}`)
    }
  }
})

test('every strong style (balanced, swarm_builder, belt_logistics, patent_shark) decisively beats weak_baseline', async () => {
  const testWorlds = [engine.WORLDS[0], engine.WORLDS[10], engine.WORLDS[11]] // train, sanity, holdout
  const strongStyles = ['balanced', 'swarm_builder', 'belt_logistics', 'patent_shark']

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
      strongScoreSum > weakScoreSum * 1.5,
      `Expected ${style} (${strongScoreSum.toFixed(1)}) to beat weak_baseline (${weakScoreSum.toFixed(1)}) by >50%`,
    )
  }
})

test('orbitalMechanics Coding API exposes deltaVTable, kesslerRisk, and milestoneShareEv with strict radar fog-of-war', () => {
  const world = engine.WORLDS[1] // orb-02-kessler-gauntlet
  const st = engine.createWorld(world, 717)
  const fid = world.factions[0].id
  const obs = engine.observeFaction(st, fid)
  const om = obs.extra.orbitalMechanics

  assert.ok(om && om.deltaVTable && om.kesslerRisk && om.milestoneShareEv, 'orbitalMechanics API missing fields')

  // 1. All-pairs deltaVTable covers every shell with 0 self-cost and positive multi-hop routes
  assert.equal(Object.keys(om.deltaVTable).length, st.shells.length)
  const homeId = st.consortia[fid].homeShellId
  assert.equal(om.deltaVTable[homeId][homeId].deltaV, 0)
  assert.equal(om.deltaVTable[homeId][homeId].hops, 0)
  const farTarget = st.shells.find((s) => om.deltaVTable[homeId][s.id].hops >= 2)
  assert.ok(farTarget, 'Expected multi-hop shell in deltaVTable')
  assert.ok(om.deltaVTable[homeId][farTarget.id].deltaV > 0)
  assert.ok(om.deltaVTable[homeId][farTarget.id].propCost > 0)
  assert.ok(st.shellsById[homeId].neighbors.includes(om.deltaVTable[homeId][farTarget.id].nextHop))

  // 2. kesslerRisk respects optical radar fog-of-war: untracked non-cascading shells hide debris & riskProb
  const untracked = obs.nodes.find((n) => n.radarLevel === 0 && !n.kesslerCascade)
  assert.ok(untracked, 'Expected untracked non-cascading shell')
  assert.equal(om.kesslerRisk[untracked.id].tracked, false)
  assert.equal(om.kesslerRisk[untracked.id].debris, null)
  assert.equal(om.kesslerRisk[untracked.id].cascadeProbability, null)

  // Tracked home shell reports exact margin, derivative & cascadeProbability climbing to 1.0 at cascade
  const homeShell = st.shellsById[homeId]
  homeShell.debris = homeShell.kesslerThreshold + 4
  homeShell.kesslerCascade = true
  const omHot = engine.observeFaction(st, fid).extra.orbitalMechanics
  assert.equal(omHot.kesslerRisk[homeId].tracked, true)
  assert.equal(omHot.kesslerRisk[homeId].cascadeProbability, 1.0)
  assert.ok(omHot.kesslerRisk[homeId].collectorLossProb > 0)

  // 3. milestoneShareEv accurately reports marginal shares & majority EV
  const ev = om.milestoneShareEv
  assert.ok(ev.activePhaseId)
  assert.equal(ev.baseSharesPerModule, 1.5)
  assert.ok(ev.marginalShareEvPerModule >= 1.5)
  assert.ok(ev.roiScore > 0)

  // 4. Strong doctrine consumes orbitalMechanics API (deltaVTable, kesslerRisk, milestoneShareEv)
  const cb = engine.baselineCodebase(world, fid, 'belt_logistics')
  assert.ok(cb.doctrine.includes('extra.orbitalMechanics'), 'Strong orbital doctrine should consume extra.orbitalMechanics')
  assert.ok(cb.doctrine.includes('deltaVTable') && cb.doctrine.includes('kesslerRisk') && cb.doctrine.includes('milestoneShareEv'))
})
