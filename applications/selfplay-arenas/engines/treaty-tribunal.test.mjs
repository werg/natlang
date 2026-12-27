import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { validateEngineFamily } from '../core/contract.mjs'
import { checkFactionDoctrine, runMatch } from '../core/harness.mjs'
import { checkTypedDoctrine } from '../core/engine-types.mjs'
import * as engine from './treaty-tribunal.mjs'

describe('treaty-tribunal cognitive engine family', () => {
  it('passes validateEngineFamily and defines 12 worlds (10 train, 1 sanity, 1 holdout)', () => {
    assert.deepEqual(validateEngineFamily(engine), [])
    assert.equal(engine.FAMILY_ID, 'treaty-tribunal')
    assert.deepEqual(engine.FAMILY_META.roles, ['negotiator', 'arbiter', 'intelligence_aid'])
    assert.equal(engine.WORLDS.length, 12)
    const splits = { train: 0, sanity: 0, holdout: 0 }
    engine.WORLDS.forEach((w, idx) => {
      assert.ok(w.id.startsWith(`trt-${String(idx + 1).padStart(2, '0')}-`))
      splits[w.split]++
    })
    assert.deepEqual(splits, { train: 10, sanity: 1, holdout: 1 })
  })

  it('passes strict per-engine TypeScript contract checking for every baseline style', () => {
    const world = engine.WORLDS[0]
    const fid = world.factions[0].id
    for (const style of ['weak_baseline', 'balanced', 'tribunal_hawk', 'opportunist_envoy']) {
      const cb = engine.baselineCodebase(world, fid, style)
      assert.ok(cb.doctrine.includes('ctx.delegate'))
      for (const role of engine.FAMILY_META.roles) {
        assert.ok(cb.directives[role] && cb.directives[role].length < 360)
      }
      assert.deepEqual(checkFactionDoctrine(cb.doctrine), [])
      assert.deepEqual(checkTypedDoctrine(cb.doctrine, engine, world), [])
    }
  })

  it('enforces asymmetric Pareto logrolling, escrow locking, covert defection jitter, audit proof, and tribunal seizure', () => {
    const world = engine.WORLDS[0]
    const state = engine.createWorld(world, 88)
    const [fA, fB] = world.factions.map((f) => f.id)

    // Strict fog-of-war: observeFaction must NOT expose rival secretPriorities!
    const obsA = engine.observeFaction(state, fA)
    assert.equal(obsA.visibleEnemies[0].secretPriorities, undefined)

    // Pick a genuine Pareto-improving pair of issues between fA and fB
    const pA = state.factions[fA].secretPriorities
    const pB = state.factions[fB].secretPriorities
    const issues = Object.keys(pA)
    let bestDeal = null
    for (const give of issues) {
      for (const want of issues) {
        if (give === want) continue
        const sA = engine.computeTreatySurplus(pA, want, give)
        const sB = engine.computeTreatySurplus(pB, give, want)
        if (sA > 5 && sB > 5) {
          bestDeal = { give, want, sA, sB }
          break
        }
      }
      if (bestDeal) break
    }
    assert.ok(bestDeal, 'World must have genuine mutually positive Pareto logrolling pairs')

    // Propose & accept binding treaty -> locks exact escrow from BOTH treasuries
    const cashABefore = state.factions[fA].treasury
    const cashBBefore = state.factions[fB].treasury
    const propRes = engine.applyFactionActions(state, fA, [
      { type: 'propose_treaty', to: fB, from: bestDeal.give, target: bestDeal.want, amount: 15, meta: { duration: 5 } },
    ])
    assert.equal(propRes.applied, 1)
    const tid = state.treaties[0].id
    const accRes = engine.applyFactionActions(state, fB, [{ type: 'accept_treaty', target: tid }])
    assert.equal(accRes.applied, 1)
    assert.equal(state.factions[fA].treasury, cashABefore - 15)
    assert.equal(state.factions[fB].treasury, cashBBefore - 15)
    assert.equal(state.factions[fA].lockedEscrow, 15)
    assert.equal(state.factions[fB].lockedEscrow, 15)

    // Step 1 clean tick -> both factions collect positive Pareto surplus
    engine.stepWorld(state)
    assert.ok(state.factions[fA].metrics.treatySurplusEarned > 5)
    assert.ok(state.factions[fB].metrics.treatySurplusEarned > 5)

    // fB covertly defects -> complianceJitter spikes, audit by fA proves breach, tribunal seizes fB's escrow!
    const defRes = engine.applyFactionActions(state, fB, [{ type: 'defect_clause', target: tid }])
    assert.equal(defRes.applied, 1)
    assert.ok(state.treaties[0].complianceJitter >= 0.4, 'Defection must raise observable complianceJitter')

    const audRes = engine.applyFactionActions(state, fA, [{ type: 'audit_compliance', target: tid }])
    assert.equal(audRes.applied, 1)
    assert.equal(state.treaties[0].breachProvenBy[fA], true)

    const cashABeforeTrib = state.factions[fA].treasury
    const tribRes = engine.applyFactionActions(state, fA, [{ type: 'invoke_tribunal', target: tid }])
    assert.equal(tribRes.applied, 1)
    assert.equal(state.factions[fA].metrics.tribunalWins, 1)
    assert.equal(state.factions[fB].metrics.tribunalLosses, 1)
    assert.ok(state.factions[fA].treasury > cashABeforeTrib + 20, 'Tribunal win must seize partner escrow')
    assert.ok(state.factions[fB].trustScore < 50, 'Tribunal conviction must slash defector trustScore')
  })

  it('runs all 12 worlds cleanly across seeds with zero type/runtime errors', async () => {
    for (let i = 0; i < engine.WORLDS.length; i++) {
      const w = engine.WORLDS[i]
      const res = await runMatch(engine, w, { seed: 600 + i })
      assert.equal(res.worldId, w.id)
      assert.equal(res.ticksPlayed, w.maxTicks)
      assert.ok(res.winnerId)
      for (const f of w.factions) {
        const tel = res.telemetry[f.id]
        assert.deepEqual(tel.typeErrors, [], `${w.id}/${f.id} typeErrors`)
        assert.deepEqual(tel.runtimeErrors, [], `${w.id}/${f.id} runtimeErrors`)
        assert.ok(tel.delegations > 0)
        assert.ok(tel.actionsApplied > 0)
      }
    }
  })

  it('logrolling + compliance-auditing diplomats decisively beat passive isolationist weak_baseline', async () => {
    const testWorlds = [engine.WORLDS[0], engine.WORLDS[1], engine.WORLDS[10], engine.WORLDS[11]]
    const styles = ['balanced', 'tribunal_hawk', 'opportunist_envoy', 'balanced']
    let strongWins = 0
    let strongSum = 0
    let weakSum = 0

    for (let i = 0; i < testWorlds.length; i++) {
      const w = testWorlds[i]
      // Put 2 strong diplomats vs remaining weak_baseline isolationists so Pareto logrolling has a willing coalition partner!
      const strongA = w.factions[0].id
      const strongB = w.factions[1].id
      const codebases = {}
      for (const f of w.factions) {
        const st = f.id === strongA ? styles[i] : f.id === strongB ? 'balanced' : 'weak_baseline'
        codebases[f.id] = engine.baselineCodebase(w, f.id, st)
      }
      const res = await runMatch(engine, w, { codebases, seed: 980 + i })
      const topStrong = Math.max(
        res.standings.find((s) => s.factionId === strongA).score,
        res.standings.find((s) => s.factionId === strongB).score,
      )
      const weakScores = res.standings.filter((s) => s.factionId !== strongA && s.factionId !== strongB).map((s) => s.score)
      const weakAvg = weakScores.reduce((a, b) => a + b, 0) / Math.max(1, weakScores.length)
      strongSum += topStrong
      weakSum += weakAvg
      if (res.winnerId === strongA || res.winnerId === strongB) strongWins++
    }
    assert.equal(strongWins, 4, `Expected logrolling diplomats to win 4/4 vs isolationist weak_baseline, got ${strongWins}/4 (${strongSum} vs ${weakSum})`)
    assert.ok(strongSum > weakSum + 180, `Expected decisive Pareto logrolling advantage (${strongSum} vs ${weakSum})`)
  })
})
