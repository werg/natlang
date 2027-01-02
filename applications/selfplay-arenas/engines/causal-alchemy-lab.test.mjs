import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { validateEngineFamily } from '../core/contract.mjs'
import { checkFactionDoctrine, runMatch } from '../core/harness.mjs'
import { checkTypedDoctrine } from '../core/engine-types.mjs'
import * as engine from './causal-alchemy-lab.mjs'

describe('causal-alchemy-lab cognitive engine family', () => {
  it('passes validateEngineFamily and defines 12 worlds (10 train, 1 sanity, 1 holdout)', () => {
    assert.deepEqual(validateEngineFamily(engine), [])
    assert.equal(engine.FAMILY_ID, 'causal-alchemy-lab')
    assert.deepEqual(engine.FAMILY_META.roles, ['experimentalist', 'theorist', 'synthesizer'])
    assert.equal(engine.WORLDS.length, 12)
    const splits = { train: 0, sanity: 0, holdout: 0 }
    engine.WORLDS.forEach((w, idx) => {
      assert.ok(w.id.startsWith(`lab-${String(idx + 1).padStart(2, '0')}-`))
      splits[w.split]++
    })
    assert.deepEqual(splits, { train: 10, sanity: 1, holdout: 1 })
  })

  it('passes strict per-engine TypeScript contract checking for every baseline style', () => {
    const world = engine.WORLDS[0]
    const fid = world.factions[0].id
    for (const style of ['weak_baseline', 'balanced', 'experimentalist_rush', 'synthesizer_pro']) {
      const cb = engine.baselineCodebase(world, fid, style)
      assert.ok(cb.doctrine.includes('ctx.delegate'))
      for (const role of engine.FAMILY_META.roles) {
        assert.ok(cb.directives[role] && cb.directives[role].length < 360, `${style}.${role} directive must be <360 chars`)
      }
      assert.deepEqual(checkFactionDoctrine(cb.doctrine), [])
      assert.deepEqual(checkTypedDoctrine(cb.doctrine, engine, world), [])
    }
  })

  it('enforces real Pearl do()-interventions, hidden confounders, falsifiable patents, and forward SCM synthesis', () => {
    const world = engine.WORLDS[0]
    const state = engine.createWorld(world, 42)
    const [fA, fB] = world.factions.map((f) => f.id)

    // Strict fog-of-war: observeFaction must NOT leak true SCM edges or confounders
    const obsA = engine.observeFaction(state, fA)
    assert.equal(obsA.extra.scm, undefined)
    assert.equal(obsA.extra.confounders, undefined)

    // Mathematical invariant: hidden confounder induces strong observational correlation with zero direct do()-effect!
    const conf = state.scm.confounders[0]
    assert.ok(conf, 'World must have at least one hidden confounder')
    const xs = []
    const ys = []
    for (let i = 0; i < 200; i++) {
      const vals = engine.simulateSCMValues(state.scm, {}, state.rng)
      xs.push(vals[conf.reagentA])
      ys.push(vals[conf.reagentB])
    }
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length
    const my = ys.reduce((a, b) => a + b, 0) / ys.length
    let num = 0, dx = 0, dy = 0
    for (let i = 0; i < xs.length; i++) {
      num += (xs[i] - mx) * (ys[i] - my)
      dx += (xs[i] - mx) ** 2
      dy += (ys[i] - my) ** 2
    }
    const corr = Math.abs(num / Math.sqrt(dx * dy))
    assert.ok(corr > 0.45, `Confounder must induce genuine observational correlation, got ${corr.toFixed(3)}`)

    // Under do(reagentA = +2) vs do(reagentA = -2), direct ATE on reagentB is ~0 if no directed path exists!
    const directEdgeExists = state.scm.edges.some((e) => e.from === conf.reagentA && e.to === conf.reagentB)
    assert.equal(directEdgeExists, false, 'Confounded pair must not have a direct causal edge')

    // Claiming a confounded pair as a direct causal edge incurs steep false-claim + confounder-trap penalty!
    const badRes = engine.applyFactionActions(state, fB, [
      { type: 'submit_law_claim', from: conf.reagentA, to: conf.reagentB, item: 'positive' },
    ])
    assert.equal(badRes.applied, 1)
    assert.equal(state.factions[fB].metrics.falseLawClaims, 1)
    assert.equal(state.factions[fB].metrics.confounderTrapsHit, 1)
    assert.ok(engine.observeFaction(state, fB).score < 0, 'False confounder claim must incur negative score')

    // Identifying the confounder truthfully + auditing fB's flawed patent rewards fA!
    const goodRes = engine.applyFactionActions(state, fA, [
      { type: 'isolate_confounder', from: conf.reagentA, to: conf.reagentB },
      { type: 'submit_law_claim', from: conf.reagentA, to: conf.reagentB, item: 'confounded' },
      { type: 'audit_patent', target: state.factions[fB].patents[0].id },
    ])
    assert.equal(goodRes.applied, 3)
    assert.equal(state.factions[fA].metrics.confoundersIdentified, 1)
    assert.equal(state.factions[fA].metrics.auditsWon, 1)

    // Direct intervention on the synthesis target variable itself must be rejected
    const tSpec = state.scm.targets[0]
    const cheatSynth = engine.applyFactionActions(state, fA, [
      { type: 'synthesize_target', target: tSpec.id, meta: { interventions: { [tSpec.targetReagent]: tSpec.minVal } } },
    ])
    assert.equal(cheatSynth.rejected, 1, 'Direct intervention on target variable itself must be rejected')

    // Catalyst parent pairs MUST be deterministically randomized per (world, seed), NOT hardcoded to (R0, R2)
    const distinctPairs = new Set()
    for (let s = 1; s <= 12; s++) {
      const st = engine.createWorld(engine.WORLDS[3], s * 17)
      for (const c of st.scm.catalysts) {
        distinctPairs.add(`${c.reagentA}+${c.reagentB}->${c.target}`)
      }
    }
    assert.ok(distinctPairs.size >= 4, `Catalyst parent pairs must vary deterministically across seeds, got only: ${[...distinctPairs].join(', ')}`)
  })

  it('runs all 12 worlds cleanly across seeds with zero type/runtime errors', async () => {
    for (let i = 0; i < engine.WORLDS.length; i++) {
      const w = engine.WORLDS[i]
      const res = await runMatch(engine, w, { seed: 200 + i })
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

  it('interventional causal-discovery baselines decisively beat naive correlational weak_baseline', async () => {
    const testWorlds = [engine.WORLDS[0], engine.WORLDS[3], engine.WORLDS[10], engine.WORLDS[11]]
    const styles = ['balanced', 'experimentalist_rush', 'synthesizer_pro', 'balanced']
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
      const res = await runMatch(engine, w, { codebases, seed: 700 + i })
      const strongScore = res.standings.find((s) => s.factionId === strongId).score
      const weakAvg =
        res.standings.filter((s) => s.factionId !== strongId).reduce((a, s) => a + s.score, 0) / (w.factions.length - 1)
      strongSum += strongScore
      weakSum += weakAvg
      if (res.winnerId === strongId) strongWins++
    }
    assert.equal(strongWins, 4, `Expected interventional baseline to win 4/4 vs naive correlational, got ${strongWins}/4 (${strongSum} vs ${weakSum})`)
    assert.ok(strongSum > weakSum + 150, `Expected decisive score gap (${strongSum} vs ${weakSum})`)
  })
})
