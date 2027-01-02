import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { validateEngineFamily } from '../core/contract.mjs'
import { checkFactionDoctrine, runMatch } from '../core/harness.mjs'
import { checkTypedDoctrine } from '../core/engine-types.mjs'
import * as engine from './bug-bounty-duel.mjs'

describe('bug-bounty-duel engine family', () => {
  it('passes validateEngineFamily and defines 12 worlds (10 train, 1 sanity, 1 holdout)', () => {
    assert.deepEqual(validateEngineFamily(engine), [])
    assert.equal(engine.FAMILY_ID, 'bug-bounty-duel')
    assert.equal(engine.FAMILY_META.supportsGenericRegimes, false)
    assert.deepEqual(engine.FAMILY_META.roles, ['fuzzer', 'debugger', 'patch_auditor'])
    assert.equal(engine.WORLDS.length, 12)
    const splits = { train: 0, sanity: 0, holdout: 0 }
    engine.WORLDS.forEach((w, idx) => {
      assert.ok(w.id.startsWith(`bug-${String(idx + 1).padStart(2, '0')}-`))
      splits[w.split]++
    })
    assert.deepEqual(splits, { train: 10, sanity: 1, holdout: 1 })
  })

  it('passes strict per-engine TypeScript contract checking for every baseline style', () => {
    const world = engine.WORLDS[0]
    const fid = world.factions[0].id
    for (const style of ['weak_baseline', 'balanced', 'fuzz_auditor_pro']) {
      const cb = engine.baselineCodebase(world, fid, style)
      assert.ok(cb.doctrine.includes('ctx.delegate'))
      for (const role of engine.FAMILY_META.roles) {
        assert.ok(cb.directives[role] && cb.directives[role].length < 360)
      }
      assert.deepEqual(checkFactionDoctrine(cb.doctrine), [])
      assert.deepEqual(checkTypedDoctrine(cb.doctrine, engine, world), [])
    }
  })

  it('enforces fog-of-war, branch-distance feedback, minimal vs over-broad guard scoring, and guard challenges', () => {
    const state = engine.createWorld(engine.WORLDS[0], 77)
    const [fA, fB] = state.factionOrder
    const obsA = engine.observeFaction(state, fA)
    assert.equal(obsA.nodes[0].secretX, undefined, 'Must not leak secret trigger X')
    assert.equal(obsA.nodes[0].faultClass, undefined, 'Must not leak hidden faultClass')

    const mod = state.modules[0]
    const probe = engine.applyFactionActions(state, fA, [
      { type: 'fuzz_probe', target: mod.id, x: mod.secretX, y: mod.secretY, item: mod.secretMode },
      { type: 'submit_poc', target: mod.id, x: mod.secretX, y: mod.secretY, item: mod.secretMode },
      { type: 'deploy_guard', target: mod.id, item: mod.correctGuard },
    ])
    assert.equal(probe.applied, 3)
    assert.deepEqual(probe.appliedIndices, [0, 1, 2])
    assert.equal(state.factions[fA].metrics.pocsVerified, 1)
    assert.equal(state.factions[fA].metrics.cleanGuards, 1)

    // fB deploys over-broad guard and fA challenges it cleanly!
    engine.applyFactionActions(state, fB, [{ type: 'deploy_guard', target: mod.id, item: 'block_all_inputs' }])
    assert.equal(state.factions[fB].metrics.regressionGuards, 1)
    const badGuard = state.publicGuards.find((g) => g.ownerId === fB)
    const chal = engine.applyFactionActions(state, fA, [{ type: 'challenge_guard', target: badGuard.id, x: 1, y: 1 }])
    assert.equal(chal.applied, 1)
    assert.equal(state.factions[fA].metrics.challengesWon, 1)
  })

  it('runs all 12 worlds cleanly and demonstrates clear weak < balanced < strong separation', async () => {
    for (let i = 0; i < engine.WORLDS.length; i++) {
      const w = engine.WORLDS[i]
      const res = await runMatch(engine, w, { seed: 400 + i })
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
        [f0]: engine.baselineCodebase(w, f0, 'fuzz_auditor_pro'),
        [f1]: engine.baselineCodebase(w, f1, 'balanced'),
        [f2]: engine.baselineCodebase(w, f2, 'weak_baseline'),
      }
      if (w.factions[3]) codebases[w.factions[3].id] = engine.baselineCodebase(w, w.factions[3].id, 'weak_baseline')
      const res = await runMatch(engine, w, { codebases, seed: 910 + i })
      strongSum += res.standings.find((s) => s.factionId === f0).score
      balSum += res.standings.find((s) => s.factionId === f1).score
      weakSum += res.standings.find((s) => s.factionId === f2).score
    }
    assert.ok(strongSum > balSum + 300, `Expected strong (${strongSum}) >> balanced (${balSum})`)
    assert.ok(balSum > weakSum + 80, `Expected balanced (${balSum}) > weak (${weakSum})`)
  })
})
