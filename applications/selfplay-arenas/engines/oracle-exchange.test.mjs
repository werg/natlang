import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { validateEngineFamily } from '../core/contract.mjs'
import { checkFactionDoctrine, runMatch } from '../core/harness.mjs'
import { checkTypedDoctrine } from '../core/engine-types.mjs'
import * as engine from './oracle-exchange.mjs'

describe('oracle-exchange cognitive engine family', () => {
  it('passes validateEngineFamily and defines 12 worlds (10 train, 1 sanity, 1 holdout)', () => {
    assert.deepEqual(validateEngineFamily(engine), [])
    assert.equal(engine.FAMILY_ID, 'oracle-exchange')
    assert.deepEqual(engine.FAMILY_META.roles, ['quant_analyst', 'signal_scout', 'risk_officer'])
    assert.equal(engine.WORLDS.length, 12)
    const splits = { train: 0, sanity: 0, holdout: 0 }
    engine.WORLDS.forEach((w, idx) => {
      assert.ok(w.id.startsWith(`orc-${String(idx + 1).padStart(2, '0')}-`))
      splits[w.split]++
    })
    assert.deepEqual(splits, { train: 10, sanity: 1, holdout: 1 })
  })

  it('passes strict per-engine TypeScript contract checking for every baseline style', () => {
    const world = engine.WORLDS[0]
    const fid = world.factions[0].id
    for (const style of ['weak_baseline', 'balanced', 'signal_hunter', 'risk_arb']) {
      const cb = engine.baselineCodebase(world, fid, style)
      assert.ok(cb.doctrine.includes('ctx.delegate'))
      for (const role of engine.FAMILY_META.roles) {
        assert.ok(cb.directives[role] && cb.directives[role].length < 360)
      }
      assert.deepEqual(checkFactionDoctrine(cb.doctrine), [])
      assert.deepEqual(checkTypedDoctrine(cb.doctrine, engine, world), [])
    }
  })

  it('enforces exact LMSR AMM cost/price math, private signal isolation, and public order-flow impact', () => {
    // 1. Exact LMSR analytical math checks
    const b = 20
    const p0 = engine.lmsrPriceYes(0, 0, b)
    assert.ok(Math.abs(p0 - 0.5) < 1e-9, 'Initial symmetric LMSR price must be 0.5')
    const cBuy5 = engine.lmsrBuyCost(0, 0, b, 'YES', 5, 10)
    const expectedC = 10 * b * (Math.log(Math.exp(5 / b) + 1) - Math.log(2))
    assert.ok(Math.abs(cBuy5 - expectedC) < 1e-9, `Exact LMSR buy cost mismatch (${cBuy5} vs ${expectedC})`)
    assert.ok(cBuy5 > 5 * 5, 'Convex LMSR cost must exceed pre-trade marginal price * qty')
    const pAfter = engine.lmsrPriceYes(5, 0, b)
    assert.ok(pAfter > 0.5 && pAfter < 1, 'Buying YES must strictly raise LMSR YES price')

    // 2. World state fog-of-war + private signal slices + live order-flow recording
    const world = engine.WORLDS[0]
    const state = engine.createWorld(world, 99)
    const [fA, fB] = world.factions.map((f) => f.id)
    const obsA = engine.observeFaction(state, fA)
    const obsB = engine.observeFaction(state, fB)

    // True latent factors and true outcomes must NEVER leak
    assert.equal(obsA.extra.factors, undefined)
    assert.equal(obsA.nodes[0].trueProb, undefined)
    assert.equal(obsA.nodes[0].trueOutcome, undefined)
    // Distinct private initial signal slices
    assert.notEqual(obsA.extra.privateSignals[0].factorId, obsB.extra.privateSignals[0].factorId)

    // Executing buy_yes deducts exact LMSR cost and pushes to public orderFlow
    const cashBefore = state.factions[fA].cash
    const m0 = state.markets[0]
    const exactCost = engine.lmsrBuyCost(m0.qYes, m0.qNo, m0.b, 'YES', 4, 10)
    const tradeRes = engine.applyFactionActions(state, fA, [{ type: 'buy_yes', target: m0.id, amount: 4 }])
    assert.equal(tradeRes.applied, 1)
    assert.ok(Math.abs(cashBefore - state.factions[fA].cash - exactCost) < 0.01)
    const obsBAfter = engine.observeFaction(state, fB)
    assert.equal(obsBAfter.extra.orderFlow.length, 1)
    assert.ok(obsBAfter.nodes[0].priceYes > 0.5, 'Rival must observe live LMSR price impact')
  })

  it('runs all 12 worlds cleanly across seeds with zero type/runtime errors', async () => {
    for (let i = 0; i < engine.WORLDS.length; i++) {
      const w = engine.WORLDS[i]
      const res = await runMatch(engine, w, { seed: 400 + i })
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

  it('Bayesian + order-flow Kelly quant baselines decisively beat naive over-leveraged weak_baseline', async () => {
    const testWorlds = [engine.WORLDS[0], engine.WORLDS[2], engine.WORLDS[10], engine.WORLDS[11]]
    const styles = ['balanced', 'signal_hunter', 'risk_arb', 'balanced']
    let strongWins = 0
    let strongSum = 0
    let weakSum = 0

    for (let i = 0; i < testWorlds.length; i++) {
      const w = testWorlds[i]
      const strongId = w.factions[0].id
      const codebases = {}
      for (const f of w.factions) {
        codebases[f.id] = engine.baselineCodebase(w, f.id, f.id === strongId ? styles[i] : 'weak_baseline')
      }
      const res = await runMatch(engine, w, { codebases, seed: 900 + i })
      const strongScore = res.standings.find((s) => s.factionId === strongId).score
      const weakAvg =
        res.standings.filter((s) => s.factionId !== strongId).reduce((a, s) => a + s.score, 0) / (w.factions.length - 1)
      strongSum += strongScore
      weakSum += weakAvg
      if (res.winnerId === strongId) strongWins++
    }
    assert.ok(strongWins >= 3, `Expected Bayesian Kelly baseline to win >=3/4 vs naive trader, got ${strongWins}/4 (${strongSum} vs ${weakSum})`)
    assert.ok(strongSum > weakSum + 100, `Expected clear score advantage (${strongSum} vs ${weakSum})`)
  })
})
