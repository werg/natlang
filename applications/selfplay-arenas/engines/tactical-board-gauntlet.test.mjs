import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { validateEngineFamily } from '../core/contract.mjs'
import { checkFactionDoctrine, runMatch } from '../core/harness.mjs'
import { checkTypedDoctrine } from '../core/engine-types.mjs'
import * as engine from './tactical-board-gauntlet.mjs'

describe('tactical-board-gauntlet engine family', () => {
  it('passes validateEngineFamily and defines 12 worlds (10 train, 1 sanity, 1 holdout)', () => {
    assert.deepEqual(validateEngineFamily(engine), [])
    assert.equal(engine.FAMILY_ID, 'tactical-board-gauntlet')
    assert.equal(engine.FAMILY_META.supportsGenericRegimes, false)
    assert.deepEqual(engine.FAMILY_META.roles, ['tactician', 'strategist', 'endgame_arbiter'])
    assert.equal(engine.WORLDS.length, 12)
    const splits = { train: 0, sanity: 0, holdout: 0 }
    const rulesets = new Set()
    engine.WORLDS.forEach((w, idx) => {
      assert.ok(w.id.startsWith(`tbg-${String(idx + 1).padStart(2, '0')}-`))
      splits[w.split]++
      rulesets.add(w.ruleset)
    })
    assert.deepEqual(splits, { train: 10, sanity: 1, holdout: 1 })
    assert.equal(rulesets.size, 4, 'Must cover all 4 combinatorial board rulesets')
  })

  it('passes strict per-engine TypeScript contract checking for every baseline style', () => {
    const world = engine.WORLDS[0]
    const fid = world.factions[0].id
    for (const style of ['weak_baseline', 'balanced', 'alpha_beta_pro']) {
      const cb = engine.baselineCodebase(world, fid, style)
      assert.ok(cb.doctrine.includes('ctx.delegate'))
      for (const role of engine.FAMILY_META.roles) {
        assert.ok(cb.directives[role] && cb.directives[role].length < 360)
      }
      assert.deepEqual(checkFactionDoctrine(cb.doctrine), [])
      assert.deepEqual(checkTypedDoctrine(cb.doctrine, engine, world), [])
    }
  })

  it('enforces exact Hex 0-1 BFS, legal moves, structured appliedIndices/rejections, and fog-of-war', () => {
    const state = engine.createWorld(engine.WORLDS[0], 42)
    const [f0, f1] = state.factionOrder
    const obs0 = engine.observeFaction(state, f0)
    assert.equal(obs0.visibleEnemies[0].tempo, undefined, 'Opponent tempo must remain hidden under fog-of-war')

    const res = engine.applyFactionActions(state, f0, [
      { type: 'place_stone', x: 99, y: 99 },
      { type: 'place_stone', x: 2, y: 2 },
    ])
    assert.equal(res.applied, 1)
    assert.equal(res.rejected, 1)
    assert.deepEqual(res.appliedIndices, [1])
    assert.equal(res.rejections[0].index, 0)
    assert.equal(state.board.grid[2][2], 1)

    // Verify Hex 0-1 BFS detects completed bridge cleanly
    const g = Array.from({ length: 4 }, () => [0, 0, 0, 0])
    for (let y = 0; y < 4; y++) g[y][1] = 1
    assert.equal(engine.hexConnectionDistance(g, 4, 0), 0)
    assert.equal(engine.hexConnectionDistance(g, 4, 1), 999)
    void f1
  })

  it('runs all 12 worlds cleanly with zero type/runtime errors and clear weak < balanced < strong separation', async () => {
    for (let i = 0; i < engine.WORLDS.length; i++) {
      const w = engine.WORLDS[i]
      const res = await runMatch(engine, w, { seed: 200 + i })
      assert.equal(res.worldId, w.id)
      assert.equal(res.regime, null, 'supportsGenericRegimes=false must disable generic regime warping by default')
      for (const f of w.factions) {
        const tel = res.telemetry[f.id]
        assert.deepEqual(tel.typeErrors, [], `${w.id}/${f.id} typeErrors`)
        assert.deepEqual(tel.runtimeErrors, [], `${w.id}/${f.id} runtimeErrors`)
        assert.ok(tel.delegations > 0)
        assert.ok(tel.actionsApplied > 0)
      }
    }

    // Verify weak < balanced < strong across all 4 rulesets!
    const sampleWorlds = [engine.WORLDS[0], engine.WORLDS[1], engine.WORLDS[2], engine.WORLDS[3]]
    let strongBeatsBal = 0
    let balBeatsWeak = 0
    for (let i = 0; i < sampleWorlds.length; i++) {
      const w = sampleWorlds[i]
      const [f0, f1] = w.factions.map((f) => f.id)
      const mSB = await runMatch(engine, w, {
        codebases: {
          [f0]: engine.baselineCodebase(w, f0, 'alpha_beta_pro'),
          [f1]: engine.baselineCodebase(w, f1, 'balanced'),
        },
        seed: 701 + i,
      })
      if (mSB.winnerId === f0) strongBeatsBal++

      const mBW = await runMatch(engine, w, {
        codebases: {
          [f0]: engine.baselineCodebase(w, f0, 'balanced'),
          [f1]: engine.baselineCodebase(w, f1, 'weak_baseline'),
        },
        seed: 701 + i,
      })
      if (mBW.winnerId === f0) balBeatsWeak++
    }
    assert.ok(strongBeatsBal >= 3, `Expected 2-ply strong to beat 1-ply balanced on >=3/4 rulesets, got ${strongBeatsBal}/4`)
    assert.ok(balBeatsWeak >= 3, `Expected 1-ply balanced to beat weak on >=3/4 rulesets, got ${balBeatsWeak}/4`)
  })
})
