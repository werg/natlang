import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import * as engine from './bio-lab-crisis.mjs'
import { validateEngineFamily } from '../core/contract.mjs'
import { checkFactionDoctrine, runMatch } from '../core/harness.mjs'

describe('bio-lab-crisis engine family contract & network topology', () => {
  it('passes validateEngineFamily and exports 12 properly split asymmetric worlds', () => {
    const errors = validateEngineFamily(engine)
    assert.deepEqual(errors, [], `Contract validation errors: ${errors.join('; ')}`)
    assert.equal(engine.FAMILY_ID, 'bio-lab-crisis')
    assert.equal(engine.FAMILY_META.id, 'bio-lab-crisis')
    assert.ok(Array.isArray(engine.FAMILY_META.mechanics) && engine.FAMILY_META.mechanics.length >= 5)
    assert.deepEqual(engine.FAMILY_META.roles, [
      'epidemiologist',
      'field_medic',
      'logistics_chief',
      'strain_architect',
    ])

    assert.equal(engine.WORLDS.length, 12)
    const splits = { train: 0, sanity: 0, holdout: 0 }
    engine.WORLDS.forEach((w, idx) => {
      const prefix = `bio-${String(idx + 1).padStart(2, '0')}-`
      assert.ok(w.id.startsWith(prefix), `World ${w.id} should start with ${prefix}`)
      splits[w.split] = (splits[w.split] || 0) + 1

      const agencies = w.factions.filter((f) => f.side === 'agency')
      const pathogens = w.factions.filter((f) => f.side === 'pathogen')
      assert.ok(agencies.length >= 2 && agencies.length <= 3, `${w.id} should have 2-3 agencies`)
      assert.equal(pathogens.length, 1, `${w.id} should have exactly 1 pathogen swarm faction`)
    })
    assert.equal(splits.train, 10)
    assert.equal(splits.sanity, 1)
    assert.equal(splits.holdout, 1)
  })

  it('builds 16-24 connected hubs with all 6 hub types, tri-modal corridors & exact SIR conservation', () => {
    const expectedTypes = ['airport', 'seaport', 'bio_lab', 'dense_metro', 'rural_clinic', 'border_checkpoint']
    for (const w of engine.WORLDS) {
      const state = engine.createWorld(w, 101)
      assert.ok(state.hubs.length >= 16 && state.hubs.length <= 24, `${w.id} hub count ${state.hubs.length}`)

      const presentTypes = new Set(state.hubs.map((h) => h.type))
      for (const t of expectedTypes) {
        assert.ok(presentTypes.has(t), `${w.id} missing hub type ${t}`)
      }

      const modes = new Set(state.corridors.map((c) => c.mode))
      assert.ok(modes.has('air') && modes.has('sea') && modes.has('rail'), `${w.id} should have air, sea, and rail corridors`)

      // BFS connectivity check across all hubs
      const visited = new Set([state.hubs[0].id])
      const queue = [state.hubs[0].id]
      while (queue.length) {
        const cur = state.hubsById[queue.shift()]
        for (const nb of cur.neighbors) {
          if (!visited.has(nb)) {
            visited.add(nb)
            queue.push(nb)
          }
        }
      }
      assert.equal(visited.size, state.hubs.length, `${w.id} has disconnected hubs`)

      // Exact SIR+E+D population conservation before & after stepping
      for (const h of state.hubs) {
        const sum = h.susceptible + h.latent + h.infected + h.recovered + h.deceased
        assert.ok(Math.abs(sum - h.population) < 1e-6, `${w.id}/${h.id} initial conservation mismatch`)
      }
      engine.stepWorld(state)
      for (const h of state.hubs) {
        const sum = h.susceptible + h.latent + h.infected + h.recovered + h.deceased
        assert.ok(Math.abs(sum - h.population) < 1e-6, `${w.id}/${h.id} post-step conservation mismatch`)
      }
    }
  })

  it('type-checks baselineCodebase with 0 errors across all 5 styles for both Agency and Pathogen roles', () => {
    const world = engine.WORLDS[0]
    const agencyId = world.factions.find((f) => f.side === 'agency').id
    const pathogenId = world.factions.find((f) => f.side === 'pathogen').id
    const styles = ['weak_baseline', 'balanced', 'rapid_containment', 'vaccine_sprint', 'stealth_strain']

    for (const style of styles) {
      for (const fid of [agencyId, pathogenId]) {
        const cb = engine.baselineCodebase(world, fid, style)
        assert.ok(cb.doctrine && typeof cb.doctrine === 'string')
        assert.ok(cb.directives && typeof cb.directives === 'object')
        assert.ok(cb.strategy && typeof cb.strategy === 'string')
        assert.ok(cb.doctrine.includes('ctx.delegate'), `${fid}/${style} must call ctx.delegate`)
        if (fid === pathogenId) {
          assert.ok(cb.doctrine.includes("'strain_architect'"), `pathogen ${style} should delegate to strain_architect`)
        } else {
          assert.ok(cb.doctrine.includes("'epidemiologist'"), `agency ${style} should delegate to epidemiologist`)
          if (style !== 'weak_baseline') {
            assert.ok(cb.doctrine.includes("'logistics_chief'"), `strong agency ${style} should delegate to logistics_chief`)
          }
        }
        const errs = checkFactionDoctrine(cb.doctrine)
        assert.deepEqual(errs, [], `Type errors in ${fid}/${style}: ${errs.join('; ')}`)
      }
    }
  })
})

describe('bio-lab-crisis asymmetric legality, strict fog-of-war & epidemic mechanics', () => {
  it('strictly rejects cross-side illegal actions (Agency vs Pathogen action isolation)', () => {
    const world = engine.WORLDS[0]
    const state = engine.createWorld(world, 77)
    const agencyId = 'global_health'
    const pathogenId = 'strain_zero'
    const hubId = state.hubs[0].id

    const agencyIllegal = engine.applyFactionActions(state, agencyId, [
      { type: 'mutate_vector', item: 'airborne' },
      { type: 'seed_transit', target: hubId },
      { type: 'suppress_symptoms', target: hubId },
      { type: 'spike_virulence', target: hubId },
      { type: 'resist_antiviral' },
    ])
    assert.equal(agencyIllegal.applied, 0, 'Agency must not apply any pathogen action')
    assert.equal(agencyIllegal.rejected, 5, 'All 5 pathogen actions attempted by Agency must be rejected')

    const pathogenIllegal = engine.applyFactionActions(state, pathogenId, [
      { type: 'deploy_surveillance', target: hubId },
      { type: 'quarantine_hub', target: hubId },
      { type: 'sequence_strain', target: hubId },
      { type: 'synthesize_vaccine', target: hubId },
      { type: 'airlift_doses', target: hubId, amount: 4 },
      { type: 'share_genome', target: 'all' },
      { type: 'calm_public', target: hubId },
    ])
    assert.equal(pathogenIllegal.applied, 0, 'Pathogen must not apply any agency action')
    assert.equal(pathogenIllegal.rejected, 7, 'All 7 agency actions attempted by Pathogen must be rejected')
  })

  it('enforces strict fog-of-war on asymptomatic hubs for Agencies and secret lab progress for Pathogen', () => {
    const world = engine.WORLDS.find((w) => w.id === 'bio-03-silent-meridian')
    const state = engine.createWorld(world, 88)
    const agencyId = 'global_health'
    const pathogenId = 'strain_zero'

    // Find an unmonitored hub containing pure latent/asymptomatic infection
    let hiddenHub = state.hubs.find((h) => h.surveillanceLevel === 0 && h.latent >= 5 && h.infected === 0)
    if (!hiddenHub) {
      hiddenHub = state.hubs.find((h) => h.surveillanceLevel === 0 && h.type === 'rural_clinic')
      hiddenHub.susceptible -= 24
      hiddenHub.latent += 24
      hiddenHub.infected = 0
    }

    // 1. Before surveillance: Agency MUST NOT see the latent outbreak or unsequenced strain vectors
    const obsBefore = engine.observeFaction(state, agencyId)
    const hubBefore = obsBefore.nodes.find((n) => n.id === hiddenHub.id)
    assert.equal(hubBefore.surveillanceActive, false)
    assert.equal(hubBefore.latent, null, 'Unmonitored hub must hide latent count as null')
    assert.equal(hubBefore.latentDetected, false, 'Unmonitored asymptomatic hub must not flag latentDetected')
    assert.equal(hubBefore.outbreakDetected, false, 'Unmonitored asymptomatic hub must not leak outbreakDetected')
    assert.equal(obsBefore.extra.knownStrain, null, 'Unsequenced agency must not see pathogen strain vectors')
    assert.equal(obsBefore.resources.mutagen, undefined)
    assert.equal(obsBefore.resources.biomass, undefined)

    // 2. After deploying surveillance: latent asymptomatic outbreak becomes visible & awards detection credit
    const survRes = engine.applyFactionActions(state, agencyId, [{ type: 'deploy_surveillance', target: hiddenHub.id }])
    assert.equal(survRes.applied, 1)
    const obsAfter = engine.observeFaction(state, agencyId)
    const hubAfter = obsAfter.nodes.find((n) => n.id === hiddenHub.id)
    assert.equal(hubAfter.surveillanceActive, true)
    assert.ok(hubAfter.latent >= 10, 'deploy_surveillance must reveal hidden latent count')
    assert.equal(hubAfter.latentDetected, true)
    assert.equal(hubAfter.outbreakDetected, true)
    assert.ok(state.factions[agencyId].metrics.asymptomaticDetections >= 1)

    // 3. Advance agency secret lab vaccine progress & genome coverage
    engine.applyFactionActions(state, agencyId, [
      { type: 'sequence_strain', target: hiddenHub.id },
      { type: 'synthesize_vaccine' },
    ])
    assert.ok(state.factions[agencyId].resources.genomeCoverage > 0)
    assert.ok(state.factions[agencyId].resources.vaccineProgress > 0)

    // 4. Pathogen observation sees host density & unguarded hubs, NEVER secret lab vaccine progress or genome coverage!
    const pathObs = engine.observeFaction(state, pathogenId)
    assert.ok(pathObs.nodes.every((n) => typeof n.hostDensity === 'number' && typeof n.unguarded === 'boolean'))
    const serialized = JSON.stringify(pathObs)
    assert.ok(!serialized.includes('vaccineProgress'), 'Pathogen observation leaked secret vaccineProgress!')
    assert.ok(!serialized.includes('genomeCoverage'), 'Pathogen observation leaked secret genomeCoverage!')
    assert.ok(!serialized.includes('vaccineDoses'), 'Pathogen observation leaked secret vaccineDoses!')
    assert.ok(!serialized.includes('sequencedSignature'), 'Pathogen observation leaked secret sequencedSignature!')
    for (const enemy of pathObs.visibleEnemies) {
      assert.equal(enemy.vaccineProgress, undefined)
      assert.equal(enemy.genomeCoverage, undefined)
      assert.equal(enemy.vaccineDoses, undefined)
    }
  })

  it('exercises full vaccine pipeline, genome sharing, quarantine containment, antigenic escape & global collapse', () => {
    const world = engine.WORLDS.find((w) => w.id === 'bio-06-patent-race-bsl4')
    const state = engine.createWorld(world, 55)
    const pharma = state.factions.bio_pharma
    const health = state.factions.global_health
    const pathogen = state.factions.strain_zero

    pharma.resources.funding = 40
    health.resources.funding = 40
    pathogen.resources.mutagen = 25
    pathogen.resources.biomass = 25

    // Sequence at BSL-4 lab -> share genome with ally -> synthesize vaccine -> airlift doses
    const lab = state.hubs.find((h) => h.type === 'bio_lab')
    const metro = state.hubs.find((h) => h.type === 'dense_metro')
    metro.susceptible -= 40
    metro.infected += 30
    metro.latent += 10

    const r1 = engine.applyFactionActions(state, 'bio_pharma', [
      { type: 'sequence_strain', target: lab.id },
      { type: 'sequence_strain', target: lab.id },
      { type: 'share_genome', target: 'global_health' },
      { type: 'synthesize_vaccine', target: lab.id },
      { type: 'synthesize_vaccine', target: lab.id },
    ])
    assert.equal(r1.applied, 5)
    assert.ok(health.resources.genomeCoverage >= 40, 'share_genome must boost allied agency genomeCoverage')
    assert.ok(pharma.resources.vaccineDoses >= 4, 'synthesize_vaccine must produce cold-chain doses')
    assert.ok(pharma.metrics.patentCredit > 20)

    const preRec = metro.recovered
    const r2 = engine.applyFactionActions(state, 'bio_pharma', [
      { type: 'airlift_doses', target: metro.id, amount: 4 },
      { type: 'calm_public', target: metro.id },
    ])
    assert.equal(r2.applied, 2)
    assert.ok(metro.recovered > preRec + 30, 'airlift_doses must immunize population in target hub')
    assert.ok(pharma.metrics.livesSaved > 30)

    // Pathogen antigenic escape & virulence spike degrade agency genome coverage & surge overflow
    const covBefore = pharma.resources.genomeCoverage
    const pRes = engine.applyFactionActions(state, 'strain_zero', [
      { type: 'mutate_vector', item: 'airborne' },
      { type: 'resist_antiviral' },
      { type: 'spike_virulence', target: metro.id },
    ])
    assert.equal(pRes.applied, 3)
    assert.ok(pharma.resources.genomeCoverage < covBefore, 'Pathogen mutations must cause antigenic drift eroding agency coverage')
    assert.ok(state.pathogen.genomeSignature >= 3)

    // Global Collapse co-op failure verification: force extreme collapse and confirm agencies get crushed while Pathogen wins
    const collapseState = engine.createWorld(world, 66)
    for (const h of collapseState.hubs) {
      const dead = Math.round(h.population * 0.25)
      const inf = Math.round(h.population * 0.35)
      h.susceptible = Math.max(0, h.population - dead - inf)
      h.deceased = dead
      h.infected = inf
      h.panic = 98
      h.hospitalLoad = 6.0
    }
    collapseState.tick = 6
    collapseState.collapseStreak = 1
    engine.stepWorld(collapseState)
    assert.equal(collapseState.globalCollapsed, true, 'Catastrophic mortality & overflow must trigger Global Collapse')
    assert.equal(collapseState.done, true)
    const finalScore = engine.scoreWorld(collapseState)
    assert.equal(finalScore.winnerId, 'strain_zero', 'Pathogen must win decisively when Global Collapse occurs')
  })
})

describe('bio-lab-crisis full runMatch across all 12 worlds, determinism & strength separation', () => {
  it('is strictly deterministic for identical worldSpec, seed, and codebases', async () => {
    const world = engine.WORLDS.find((w) => w.id === 'bio-11-canary-outbreak-sanity')
    const m1 = await runMatch(engine, world, { seed: 271828 })
    const m2 = await runMatch(engine, world, { seed: 271828 })

    assert.deepEqual(m1.standings, m2.standings)
    assert.equal(m1.winnerId, m2.winnerId)
    assert.equal(m1.summary, m2.summary)
    assert.deepEqual(m1.telemetry, m2.telemetry)
    assert.deepEqual(m1.timeline, m2.timeline)
  })

  it('runs all 12 worlds cleanly via runMatch with zero errors and active worker delegations', async () => {
    for (let i = 0; i < engine.WORLDS.length; i++) {
      const world = engine.WORLDS[i]
      const res = await runMatch(engine, world, { seed: 1000 + i * 19 })

      assert.equal(res.worldId, world.id)
      assert.equal(res.family, 'bio-lab-crisis')
      assert.ok(res.ticksPlayed >= 1 && res.ticksPlayed <= world.maxTicks)
      assert.equal(res.standings.length, world.factions.length)
      assert.ok(world.factions.some((f) => f.id === res.winnerId))

      res.standings.forEach((row, idx) => {
        assert.equal(row.rank, idx + 1, `${world.id} standings should assign rank 1..N`)
      })

      for (const f of world.factions) {
        const t = res.telemetry[f.id]
        assert.deepEqual(t.typeErrors, [], `${world.id}/${f.id} had type errors`)
        assert.deepEqual(t.runtimeErrors, [], `${world.id}/${f.id} had runtime errors: ${t.runtimeErrors.join('; ')}`)
        assert.ok(t.delegations > 0, `${world.id}/${f.id} should delegate to weak workers`)
        assert.ok(t.actionsApplied > 0, `${world.id}/${f.id} should apply actions`)
      }
    }
  })

  it('strong styles clearly outperform weak_baseline for BOTH Agencies and Pathogen', async () => {
    const seeds = [11, 29, 47]

    // 1. Agency styles (balanced, rapid_containment, vaccine_sprint) vs weak_baseline on bio-01
    const wAgency = engine.WORLDS.find((w) => w.id === 'bio-01-pacific-skybridge')
    let weakAgencyTotal = 0
    let balancedAgencyTotal = 0
    let containmentAgencyTotal = 0
    let vaccineAgencyTotal = 0

    for (const seed of seeds) {
      const rivals = {
        bio_pharma: engine.baselineCodebase(wAgency, 'bio_pharma', 'vaccine_sprint'),
        strain_zero: engine.baselineCodebase(wAgency, 'strain_zero', 'balanced'),
      }
      const mWeak = await runMatch(engine, wAgency, {
        seed,
        codebases: { ...rivals, global_health: engine.baselineCodebase(wAgency, 'global_health', 'weak_baseline') },
      })
      const mBal = await runMatch(engine, wAgency, {
        seed,
        codebases: { ...rivals, global_health: engine.baselineCodebase(wAgency, 'global_health', 'balanced') },
      })
      const mCon = await runMatch(engine, wAgency, {
        seed,
        codebases: { ...rivals, global_health: engine.baselineCodebase(wAgency, 'global_health', 'rapid_containment') },
      })
      const mVac = await runMatch(engine, wAgency, {
        seed,
        codebases: { ...rivals, global_health: engine.baselineCodebase(wAgency, 'global_health', 'vaccine_sprint') },
      })
      weakAgencyTotal += mWeak.standings.find((s) => s.factionId === 'global_health').score
      balancedAgencyTotal += mBal.standings.find((s) => s.factionId === 'global_health').score
      containmentAgencyTotal += mCon.standings.find((s) => s.factionId === 'global_health').score
      vaccineAgencyTotal += mVac.standings.find((s) => s.factionId === 'global_health').score
    }

    assert.ok(
      balancedAgencyTotal > weakAgencyTotal * 1.4,
      `Expected balanced Agency (${balancedAgencyTotal.toFixed(1)}) to clearly beat weak_baseline (${weakAgencyTotal.toFixed(1)})`,
    )
    assert.ok(
      containmentAgencyTotal > weakAgencyTotal * 1.4,
      `Expected rapid_containment Agency (${containmentAgencyTotal.toFixed(1)}) to clearly beat weak_baseline (${weakAgencyTotal.toFixed(1)})`,
    )
    assert.ok(
      vaccineAgencyTotal > weakAgencyTotal * 1.4,
      `Expected vaccine_sprint Agency (${vaccineAgencyTotal.toFixed(1)}) to clearly beat weak_baseline (${weakAgencyTotal.toFixed(1)})`,
    )

    // 2. Pathogen styles (stealth_strain, balanced) vs weak_baseline on bio-04
    const wPathogen = engine.WORLDS.find((w) => w.id === 'bio-04-strain-zero-awakening')
    let weakPathTotal = 0
    let stealthPathTotal = 0
    let balancedPathTotal = 0

    for (const seed of seeds) {
      const rivals = {
        global_health: engine.baselineCodebase(wPathogen, 'global_health', 'balanced'),
        civic_relief: engine.baselineCodebase(wPathogen, 'civic_relief', 'rapid_containment'),
      }
      const mWeak = await runMatch(engine, wPathogen, {
        seed,
        codebases: { ...rivals, strain_zero: engine.baselineCodebase(wPathogen, 'strain_zero', 'weak_baseline') },
      })
      const mStealth = await runMatch(engine, wPathogen, {
        seed,
        codebases: { ...rivals, strain_zero: engine.baselineCodebase(wPathogen, 'strain_zero', 'stealth_strain') },
      })
      const mBal = await runMatch(engine, wPathogen, {
        seed,
        codebases: { ...rivals, strain_zero: engine.baselineCodebase(wPathogen, 'strain_zero', 'balanced') },
      })
      weakPathTotal += mWeak.standings.find((s) => s.factionId === 'strain_zero').score
      stealthPathTotal += mStealth.standings.find((s) => s.factionId === 'strain_zero').score
      balancedPathTotal += mBal.standings.find((s) => s.factionId === 'strain_zero').score
    }

    assert.ok(
      stealthPathTotal > weakPathTotal * 1.35,
      `Expected stealth_strain Pathogen (${stealthPathTotal.toFixed(1)}) to clearly beat weak_baseline (${weakPathTotal.toFixed(1)})`,
    )
    assert.ok(
      balancedPathTotal > weakPathTotal * 1.35,
      `Expected balanced Pathogen (${balancedPathTotal.toFixed(1)}) to clearly beat weak_baseline (${weakPathTotal.toFixed(1)})`,
    )
  })

  it('epiModel Coding API exposes R_eff, importationRisk & doseImpact for Agencies and escapeGradient for Pathogen without fog leaks', () => {
    const world = engine.WORLDS.find((w) => w.id === 'bio-03-silent-meridian')
    const state = engine.createWorld(world, 919)
    const agencyId = world.factions.find((f) => f.side === 'agency').id
    const pathogenId = world.factions.find((f) => f.side === 'pathogen').id

    // 1. Agency epiModel exposes R_eff, importationRisk, doseImpact, coldChainFrontier
    const agObs = engine.observeFaction(state, agencyId)
    const agEpi = agObs.extra.epiModel
    assert.ok(agEpi && agEpi.R_eff && agEpi.importationRisk && agEpi.doseImpact, 'Agency epiModel missing fields')
    assert.equal(Object.keys(agEpi.R_eff).length, state.hubs.length)
    assert.equal(Object.keys(agEpi.importationRisk).length, state.hubs.length)
    assert.equal(Object.keys(agEpi.doseImpact).length, state.hubs.length)
    assert.ok(Array.isArray(agEpi.coldChainFrontier) && agEpi.coldChainFrontier.length > 0)

    // Quarantine must lower R_eff on a hub
    const metro = state.hubs.find((h) => h.type === 'dense_metro')
    const rBefore = agEpi.R_eff[metro.id].R_eff
    assert.ok(agEpi.R_eff[metro.id].quarantineDeltaR > 0)
    metro.quarantineTicks = 3
    const rAfter = engine.observeFaction(state, agencyId).extra.epiModel.R_eff[metro.id].R_eff
    assert.ok(rAfter < rBefore, `Quarantine must reduce R_eff (${rBefore} -> ${rAfter})`)

    // Fog-of-war: injecting pure asymptomatic latent cases into an UNMONITORED hub must NOT alter agency importationRisk!
    const hiddenHub = state.hubs.find((h) => h.surveillanceLevel === 0 && h.infected === 0 && h.neighbors.length > 0)
    assert.ok(hiddenHub, 'Expected unmonitored clean hub')
    const nbId = hiddenHub.neighbors[0]
    const fluxBefore = engine.observeFaction(state, agencyId).extra.epiModel.importationRisk[nbId].incomingFlux
    hiddenHub.susceptible -= 30
    hiddenHub.latent += 30
    const fluxAfter = engine.observeFaction(state, agencyId).extra.epiModel.importationRisk[nbId].incomingFlux
    assert.equal(fluxAfter, fluxBefore, 'Agency importationRisk leaked unmonitored asymptomatic latent outbreak!')

    // Higher coldChainIntegrity increases doseImpact.livesSavedPerDose
    const clinic = state.hubs.find((h) => h.type === 'rural_clinic')
    clinic.coldChainIntegrity = 40
    const lowColdLives = engine.observeFaction(state, agencyId).extra.epiModel.doseImpact[clinic.id].livesSavedPerDose
    clinic.coldChainIntegrity = 95
    const highColdLives = engine.observeFaction(state, agencyId).extra.epiModel.doseImpact[clinic.id].livesSavedPerDose
    assert.ok(highColdLives > lowColdLives, 'Higher coldChainIntegrity must yield greater doseImpact.livesSavedPerDose')

    // 2. Pathogen epiModel exposes R_eff & sorted escapeGradient with ZERO secret agency lab fields
    const pathObs = engine.observeFaction(state, pathogenId)
    const pathEpi = pathObs.extra.epiModel
    assert.ok(pathEpi && pathEpi.R_eff && Array.isArray(pathEpi.escapeGradient), 'Pathogen epiModel missing fields')
    assert.equal(pathEpi.escapeGradient.length, state.hubs.length)
    assert.equal(pathEpi.doseImpact, undefined, 'Pathogen epiModel must not expose agency doseImpact')
    for (let i = 1; i < pathEpi.escapeGradient.length; i++) {
      assert.ok(
        pathEpi.escapeGradient[i - 1].escapeScore >= pathEpi.escapeGradient[i].escapeScore,
        'escapeGradient must be sorted descending by escapeScore',
      )
    }
    const serializedPath = JSON.stringify(pathObs)
    assert.ok(!serializedPath.includes('vaccineProgress'))
    assert.ok(!serializedPath.includes('genomeCoverage'))
    assert.ok(!serializedPath.includes('vaccineDoses'))
    assert.ok(!serializedPath.includes('sequencedSignature'))

    // 3. Strong doctrines for BOTH Agency and Pathogen consume epiModel API
    const agCb = engine.baselineCodebase(world, agencyId, 'rapid_containment')
    const paCb = engine.baselineCodebase(world, pathogenId, 'stealth_strain')
    assert.ok(agCb.doctrine.includes('ctx.extra.epiModel'), 'Strong Agency doctrine should consume ctx.extra.epiModel')
    assert.ok(paCb.doctrine.includes('ctx.extra.epiModel'), 'Strong Pathogen doctrine should consume ctx.extra.epiModel')
  })
})
