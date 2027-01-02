import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { validateEngineFamily } from '../core/contract.mjs'
import { checkFactionDoctrine, runMatch } from '../core/harness.mjs'
import { checkTypedDoctrine } from '../core/engine-types.mjs'
import * as engine from './drone-swarm-control.mjs'

describe('drone-swarm-control engine family', () => {
  it('passes validateEngineFamily and defines 12 worlds (10 train, 1 sanity, 1 holdout)', () => {
    assert.deepEqual(validateEngineFamily(engine), [])
    assert.equal(engine.FAMILY_ID, 'drone-swarm-control')
    assert.equal(engine.FAMILY_META.supportsGenericRegimes, false)
    assert.deepEqual(engine.FAMILY_META.roles, ['flight_controller', 'kalman_tracker', 'intercept_lead'])
    assert.equal(engine.WORLDS.length, 12)
    const splits = { train: 0, sanity: 0, holdout: 0 }
    engine.WORLDS.forEach((w, idx) => {
      assert.ok(w.id.startsWith(`drn-${String(idx + 1).padStart(2, '0')}-`))
      splits[w.split]++
    })
    assert.deepEqual(splits, { train: 10, sanity: 1, holdout: 1 })
  })

  it('passes strict per-engine TypeScript contract checking for every baseline style', () => {
    const world = engine.WORLDS[0]
    const fid = world.factions[0].id
    for (const style of ['weak_baseline', 'balanced', 'kalman_intercept_pro']) {
      const cb = engine.baselineCodebase(world, fid, style)
      assert.ok(cb.doctrine.includes('ctx.delegate'))
      for (const role of engine.FAMILY_META.roles) {
        assert.ok(cb.directives[role] && cb.directives[role].length < 360)
      }
      assert.deepEqual(checkFactionDoctrine(cb.doctrine), [])
      assert.deepEqual(checkTypedDoctrine(cb.doctrine, engine, world), [])
    }
  })

  it('enforces continuous kinematics, thrust clipping, lidar noise reduction, and capture envelopes', () => {
    const state = engine.createWorld(engine.WORLDS[0], 55)
    const f0 = state.factionOrder[0]
    const d0 = state.factions[f0].drones[0]
    const obsBefore = engine.observeFaction(state, f0)
    const sigmaBefore = obsBefore.extra.radarSigma

    // Lidar ping reduces radar sigma dramatically!
    const res = engine.applyFactionActions(state, f0, [
      { type: 'ping_lidar', actorId: d0.id },
      { type: 'set_thrust', actorId: d0.id, x: 50, y: 0 }, // should clip to maxThrust!
    ])
    assert.equal(res.applied, 2)
    assert.deepEqual(res.appliedIndices, [0, 1])
    assert.ok(Math.abs(d0.vx - state.maxThrust) < 0.05, 'Thrust must clip to maxThrust')
    const obsAfter = engine.observeFaction(state, f0)
    assert.ok(obsAfter.extra.radarSigma < sigmaBefore * 0.3, 'Active lidar must sharply cut radar noise')
  })

  it('runs all 12 worlds cleanly and demonstrates clear weak < balanced < strong separation', async () => {
    for (let i = 0; i < engine.WORLDS.length; i++) {
      const w = engine.WORLDS[i]
      const res = await runMatch(engine, w, { seed: 500 + i })
      assert.equal(res.worldId, w.id)
      assert.equal(res.regime, null)
      for (const f of w.factions) {
        const tel = res.telemetry[f.id]
        assert.deepEqual(tel.typeErrors, [], `${w.id}/${f.id} typeErrors`)
        assert.deepEqual(tel.runtimeErrors, [], `${w.id}/${f.id} runtimeErrors`)
        assert.ok(tel.delegations > 0)
        assert.ok(tel.actionsApplied > 0)
      }
    }

    const sampleWorlds = [engine.WORLDS[0], engine.WORLDS[1], engine.WORLDS[10], engine.WORLDS[11]]
    let strongSum = 0
    let balSum = 0
    let weakSum = 0
    for (let i = 0; i < sampleWorlds.length; i++) {
      const w = sampleWorlds[i]
      const [f0, f1, f2] = w.factions.map((f) => f.id)
      const codebases = {
        [f0]: engine.baselineCodebase(w, f0, 'kalman_intercept_pro'),
        [f1]: engine.baselineCodebase(w, f1, 'balanced'),
        [f2]: engine.baselineCodebase(w, f2, 'weak_baseline'),
      }
      if (w.factions[3]) codebases[w.factions[3].id] = engine.baselineCodebase(w, w.factions[3].id, 'weak_baseline')
      const res = await runMatch(engine, w, { codebases, seed: 850 + i })
      strongSum += res.standings.find((s) => s.factionId === f0).score
      balSum += res.standings.find((s) => s.factionId === f1).score
      weakSum += res.standings.find((s) => s.factionId === f2).score
    }
    assert.ok(strongSum > balSum + 100, `Expected strong (${strongSum}) > balanced (${balSum})`)
    assert.ok(balSum > weakSum + 120, `Expected balanced (${balSum}) > weak (${weakSum})`)
  })
})
