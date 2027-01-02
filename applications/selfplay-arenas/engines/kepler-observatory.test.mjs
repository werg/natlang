import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { validateEngineFamily } from '../core/contract.mjs'
import { checkFactionDoctrine, runMatch } from '../core/harness.mjs'
import { checkTypedDoctrine } from '../core/engine-types.mjs'
import * as engine from './kepler-observatory.mjs'

describe('kepler-observatory engine family', () => {
  it('passes validateEngineFamily and defines 12 worlds (10 train, 1 sanity, 1 holdout)', () => {
    assert.deepEqual(validateEngineFamily(engine), [])
    assert.equal(engine.FAMILY_ID, 'kepler-observatory')
    assert.equal(engine.FAMILY_META.supportsGenericRegimes, false)
    assert.deepEqual(engine.FAMILY_META.roles, ['observer', 'modeler', 'falsifier'])
    assert.equal(engine.WORLDS.length, 12)
    const splits = { train: 0, sanity: 0, holdout: 0 }
    engine.WORLDS.forEach((w, idx) => {
      assert.ok(w.id.startsWith(`kep-${String(idx + 1).padStart(2, '0')}-`))
      splits[w.split]++
    })
    assert.deepEqual(splits, { train: 10, sanity: 1, holdout: 1 })
  })

  it('passes strict per-engine TypeScript contract checking for every baseline style', () => {
    const world = engine.WORLDS[0]
    const fid = world.factions[0].id
    for (const style of ['weak_baseline', 'balanced', 'kepler_scientist_pro']) {
      const cb = engine.baselineCodebase(world, fid, style)
      assert.ok(cb.doctrine.includes('ctx.delegate'))
      for (const role of engine.FAMILY_META.roles) {
        assert.ok(cb.directives[role] && cb.directives[role].length < 360)
      }
      assert.deepEqual(checkFactionDoctrine(cb.doctrine), [])
      assert.deepEqual(checkTypedDoctrine(cb.doctrine, engine, world), [])
    }
  })

  it('enforces fog-of-war on hidden dynamical law, sensor calibration, OOD scoring, and rival falsification', () => {
    const state = engine.createWorld(engine.WORLDS[0], 42)
    const [fA, fB] = state.factionOrder
    const obsA = engine.observeFaction(state, fA)
    assert.equal(obsA.extra.law, undefined, 'Must not leak hidden law')
    assert.equal(obsA.nodes[0].trueEndX, undefined, 'Must not leak OOD ground-truth endpoint')

    const sigmaBefore = state.factions[fA].sensorSigma
    const calRes = engine.applyFactionActions(state, fA, [{ type: 'calibrate_sensor', amount: 1 }])
    assert.equal(calRes.applied, 1)
    assert.deepEqual(calRes.appliedIndices, [0])
    assert.ok(state.factions[fA].sensorSigma < sigmaBefore * 0.5)

    // fB publishes wildly wrong law -> fA falsifies it!
    engine.applyFactionActions(state, fB, [
      { type: 'publish_law', item: 'lotka_predator_prey', meta: { p1: 3.5, p2: 0.1, p3: 2.0 } },
    ])
    const badLaw = state.publishedLaws[0]
    const fal = engine.applyFactionActions(state, fA, [{ type: 'falsify_law', target: badLaw.id, x: 2.5, y: 2.0 }])
    assert.equal(fal.applied, 1)
    assert.equal(state.factions[fA].metrics.falsificationsWon, 1)
    assert.equal(badLaw.falsified, true)
  })

  it('runs all 12 worlds cleanly and demonstrates clear weak < balanced < strong separation', async () => {
    for (let i = 0; i < engine.WORLDS.length; i++) {
      const w = engine.WORLDS[i]
      const res = await runMatch(engine, w, { seed: 700 + i })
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

    const sampleWorlds = [engine.WORLDS[0], engine.WORLDS[1], engine.WORLDS[2], engine.WORLDS[11]]
    let strongSum = 0
    let balSum = 0
    let weakSum = 0
    for (let i = 0; i < sampleWorlds.length; i++) {
      const w = sampleWorlds[i]
      const [f0, f1, f2] = w.factions.map((f) => f.id)
      const codebases = {
        [f0]: engine.baselineCodebase(w, f0, 'kepler_scientist_pro'),
        [f1]: engine.baselineCodebase(w, f1, 'balanced'),
        [f2]: engine.baselineCodebase(w, f2, 'weak_baseline'),
      }
      if (w.factions[3]) codebases[w.factions[3].id] = engine.baselineCodebase(w, w.factions[3].id, 'weak_baseline')
      const res = await runMatch(engine, w, { codebases, seed: 970 + i })
      strongSum += res.standings.find((s) => s.factionId === f0).score
      balSum += res.standings.find((s) => s.factionId === f1).score
      weakSum += res.standings.find((s) => s.factionId === f2).score
    }
    assert.ok(strongSum > balSum + 300, `Expected strong (${strongSum}) >> balanced (${balSum})`)
    assert.ok(balSum > weakSum + 80, `Expected balanced (${balSum}) > weak (${weakSum})`)
  })
})
