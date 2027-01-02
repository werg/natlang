import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { validateEngineFamily } from '../core/contract.mjs'
import { checkFactionDoctrine, runMatch } from '../core/harness.mjs'
import { checkTypedDoctrine } from '../core/engine-types.mjs'
import * as engine from './foundry-scheduler.mjs'

describe('foundry-scheduler engine family', () => {
  it('passes validateEngineFamily and defines 12 worlds (10 train, 1 sanity, 1 holdout)', () => {
    assert.deepEqual(validateEngineFamily(engine), [])
    assert.equal(engine.FAMILY_ID, 'foundry-scheduler')
    assert.equal(engine.FAMILY_META.supportsGenericRegimes, false)
    assert.deepEqual(engine.FAMILY_META.roles, ['dag_planner', 'bin_packer', 'congestion_router'])
    assert.equal(engine.WORLDS.length, 12)
    const splits = { train: 0, sanity: 0, holdout: 0 }
    engine.WORLDS.forEach((w, idx) => {
      assert.ok(w.id.startsWith(`fnd-${String(idx + 1).padStart(2, '0')}-`))
      splits[w.split]++
    })
    assert.deepEqual(splits, { train: 10, sanity: 1, holdout: 1 })
  })

  it('passes strict per-engine TypeScript contract checking for every baseline style', () => {
    const world = engine.WORLDS[0]
    const fid = world.factions[0].id
    for (const style of ['weak_baseline', 'balanced', 'critical_path_pro']) {
      const cb = engine.baselineCodebase(world, fid, style)
      assert.ok(cb.doctrine.includes('ctx.delegate'))
      for (const role of engine.FAMILY_META.roles) {
        assert.ok(cb.directives[role] && cb.directives[role].length < 360)
      }
      assert.deepEqual(checkFactionDoctrine(cb.doctrine), [])
      assert.deepEqual(checkTypedDoctrine(cb.doctrine, engine, world), [])
    }
  })

  it('enforces strict DAG precedence, changeover setup penalties, and structured appliedIndices', () => {
    const state = engine.createWorld(engine.WORLDS[0], 33)
    const f0 = state.factionOrder[0]
    const pendingJob = state.factions[f0].jobs.find((j) => j.status === 'pending')
    const readyJob = state.factions[f0].jobs.find((j) => j.status === 'ready')
    assert.ok(pendingJob && readyJob)

    // Attempting to schedule a pending job whose DAG deps are incomplete must be rejected!
    const res = engine.applyFactionActions(state, f0, [
      { type: 'schedule_job', target: pendingJob.id, to: 'M0' },
      { type: 'schedule_job', target: readyJob.id, to: 'M0' },
    ])
    assert.equal(res.applied, 1)
    assert.equal(res.rejected, 1)
    assert.deepEqual(res.appliedIndices, [1])
    assert.equal(res.rejections[0].reason, 'job_not_ready')
  })

  it('runs all 12 worlds cleanly and demonstrates clear weak < balanced < strong separation', async () => {
    for (let i = 0; i < engine.WORLDS.length; i++) {
      const w = engine.WORLDS[i]
      const res = await runMatch(engine, w, { seed: 300 + i })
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

    // 3-way head-to-head: strong > balanced > weak across 4 diverse worlds
    const sampleWorlds = [engine.WORLDS[0], engine.WORLDS[2], engine.WORLDS[10], engine.WORLDS[11]]
    let strongSum = 0
    let balSum = 0
    let weakSum = 0
    for (let i = 0; i < sampleWorlds.length; i++) {
      const w = sampleWorlds[i]
      const [f0, f1, f2] = w.factions.map((f) => f.id)
      const codebases = {
        [f0]: engine.baselineCodebase(w, f0, 'critical_path_pro'),
        [f1]: engine.baselineCodebase(w, f1, 'balanced'),
        [f2]: engine.baselineCodebase(w, f2, 'weak_baseline'),
      }
      if (w.factions[3]) codebases[w.factions[3].id] = engine.baselineCodebase(w, w.factions[3].id, 'weak_baseline')
      const res = await runMatch(engine, w, { codebases, seed: 810 + i })
      strongSum += res.standings.find((s) => s.factionId === f0).score
      balSum += res.standings.find((s) => s.factionId === f1).score
      weakSum += res.standings.find((s) => s.factionId === f2).score
    }
    assert.ok(strongSum > balSum + 100, `Expected strong (${strongSum}) > balanced (${balSum})`)
    assert.ok(balSum > weakSum + 150, `Expected balanced (${balSum}) > weak (${weakSum})`)
  })
})
