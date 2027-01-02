import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { validateEngineFamily } from '../core/contract.mjs'
import { checkFactionDoctrine, runMatch } from '../core/harness.mjs'
import { checkTypedDoctrine } from '../core/engine-types.mjs'
import * as engine from './spectrum-auction-house.mjs'

describe('spectrum-auction-house engine family', () => {
  it('passes validateEngineFamily and defines 12 worlds (10 train, 1 sanity, 1 holdout)', () => {
    assert.deepEqual(validateEngineFamily(engine), [])
    assert.equal(engine.FAMILY_ID, 'spectrum-auction-house')
    assert.equal(engine.FAMILY_META.supportsGenericRegimes, false)
    assert.deepEqual(engine.FAMILY_META.roles, ['auction_strategist', 'package_solver', 'rival_analyst'])
    assert.equal(engine.WORLDS.length, 12)
    const splits = { train: 0, sanity: 0, holdout: 0 }
    engine.WORLDS.forEach((w, idx) => {
      assert.ok(w.id.startsWith(`spc-${String(idx + 1).padStart(2, '0')}-`))
      splits[w.split]++
    })
    assert.deepEqual(splits, { train: 10, sanity: 1, holdout: 1 })
  })

  it('passes strict per-engine TypeScript contract checking for every baseline style', () => {
    const world = engine.WORLDS[0]
    const fid = world.factions[0].id
    for (const style of ['weak_baseline', 'balanced', 'combinatorial_wdp_pro']) {
      const cb = engine.baselineCodebase(world, fid, style)
      assert.ok(cb.doctrine.includes('ctx.delegate'))
      for (const role of engine.FAMILY_META.roles) {
        assert.ok(cb.directives[role] && cb.directives[role].length < 360)
      }
      assert.deepEqual(checkFactionDoctrine(cb.doctrine), [])
      assert.deepEqual(checkTypedDoctrine(cb.doctrine, engine, world), [])
    }
  })

  it('enforces exact WDP clearing, fog-of-war on common values, and combinatorial package bids', () => {
    const wdp = engine.solveExactWDP(['B0', 'B1', 'B2'], [
      { id: '1', seq: 1, factionId: 'a', blocks: ['B0', 'B1'], amount: 50 },
      { id: '2', seq: 2, factionId: 'b', blocks: ['B0'], amount: 22 },
      { id: '3', seq: 3, factionId: 'c', blocks: ['B1'], amount: 22 },
      { id: '4', seq: 4, factionId: 'b', blocks: ['B2'], amount: 20 },
    ])
    assert.equal(wdp.totalRevenue, 70, 'Exact WDP must select {B0,B1}=50 + {B2}=20 = 70')

    const state = engine.createWorld(engine.WORLDS[0], 42)
    const f0 = state.factionOrder[0]
    const obs0 = engine.observeFaction(state, f0)
    assert.equal(obs0.nodes[0].commonValue, undefined, 'Hidden commonValue must not leak under fog-of-war')
    const res = engine.applyFactionActions(state, f0, [
      { type: 'bid_package', item: 'B0+B1', amount: 40 },
    ])
    assert.equal(res.applied, 1)
    assert.deepEqual(res.appliedIndices, [0])
  })

  it('runs all 12 worlds cleanly and demonstrates clear weak < balanced < strong separation', async () => {
    for (let i = 0; i < engine.WORLDS.length; i++) {
      const w = engine.WORLDS[i]
      const res = await runMatch(engine, w, { seed: 600 + i })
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

    const sampleWorlds = [engine.WORLDS[0], engine.WORLDS[2], engine.WORLDS[10], engine.WORLDS[11]]
    let strongSum = 0
    let balSum = 0
    let weakSum = 0
    for (let i = 0; i < sampleWorlds.length; i++) {
      const w = sampleWorlds[i]
      const [f0, f1, f2] = w.factions.map((f) => f.id)
      const codebases = {
        [f0]: engine.baselineCodebase(w, f0, 'combinatorial_wdp_pro'),
        [f1]: engine.baselineCodebase(w, f1, 'balanced'),
        [f2]: engine.baselineCodebase(w, f2, 'weak_baseline'),
      }
      if (w.factions[3]) codebases[w.factions[3].id] = engine.baselineCodebase(w, w.factions[3].id, 'weak_baseline')
      const res = await runMatch(engine, w, { codebases, seed: 940 + i })
      strongSum += res.standings.find((s) => s.factionId === f0).score
      balSum += res.standings.find((s) => s.factionId === f1).score
      weakSum += res.standings.find((s) => s.factionId === f2).score
    }
    assert.ok(strongSum > balSum + 40, `Expected strong (${strongSum}) > balanced (${balSum})`)
    assert.ok(balSum > weakSum + 40, `Expected balanced (${balSum}) > weak (${weakSum})`)
  })
})
