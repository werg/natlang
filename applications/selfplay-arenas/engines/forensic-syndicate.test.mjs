import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { validateEngineFamily } from '../core/contract.mjs'
import { checkFactionDoctrine, runMatch } from '../core/harness.mjs'
import { checkTypedDoctrine } from '../core/engine-types.mjs'
import * as engine from './forensic-syndicate.mjs'

describe('forensic-syndicate cognitive engine family', () => {
  it('passes validateEngineFamily and defines 12 worlds (10 train, 1 sanity, 1 holdout)', () => {
    assert.deepEqual(validateEngineFamily(engine), [])
    assert.equal(engine.FAMILY_ID, 'forensic-syndicate')
    assert.deepEqual(engine.FAMILY_META.roles, ['investigator', 'cryptanalyst', 'counter_fixer'])
    assert.equal(engine.WORLDS.length, 12)
    const splits = { train: 0, sanity: 0, holdout: 0 }
    engine.WORLDS.forEach((w, idx) => {
      assert.ok(w.id.startsWith(`for-${String(idx + 1).padStart(2, '0')}-`))
      splits[w.split]++
    })
    assert.deepEqual(splits, { train: 10, sanity: 1, holdout: 1 })
  })

  it('passes strict per-engine TypeScript contract checking for every baseline style', () => {
    const world = engine.WORLDS[0]
    const fid = world.factions[0].id
    for (const style of ['weak_baseline', 'balanced', 'cryptanalyst_lead', 'counter_fixer_pro']) {
      const cb = engine.baselineCodebase(world, fid, style)
      assert.ok(cb.doctrine.includes('ctx.delegate'))
      for (const role of engine.FAMILY_META.roles) {
        assert.ok(cb.directives[role] && cb.directives[role].length < 360)
      }
      assert.deepEqual(checkFactionDoctrine(cb.doctrine), [])
      assert.deepEqual(checkTypedDoctrine(cb.doctrine, engine, world), [])
    }
  })

  it('enforces real shortest-path alibi CSP invariants, fog-of-war secrecy, and indictment scoring', () => {
    const world = engine.WORLDS[1]
    const state = engine.createWorld(world, 77)
    const [fA, fB] = world.factions.map((f) => f.id)
    const sc = state.scenario

    // Strict fog-of-war: observeFaction must NOT leak culpritId, suspect trajectories, or witness reliability
    const obsA = engine.observeFaction(state, fA)
    assert.equal(obsA.extra.culpritId, undefined)
    assert.equal(obsA.extra.suspects[0].isCulprit, undefined)
    assert.equal(obsA.extra.suspects[0].path, undefined)
    assert.equal(obsA.extra.witnesses[0].reliable, undefined)

    // Mathematical CSP invariant: every suspect trajectory respects shortest-path travel times!
    for (const s of sc.suspects) {
      for (let t = 1; t < s.path.length; t++) {
        const d = sc.dist[s.path[t - 1]][s.path[t]]
        assert.ok(d <= 1, `Suspect ${s.id} trajectory broke travel time at tick ${t} (dist=${d})`)
      }
    }

    // Culprit's forged alibi MUST mathematically violate shortest-path travel feasibility from their true crime-tick room!
    const culprit = sc.suspects.find((s) => s.id === sc.culpritId)
    const dForged = sc.dist[culprit.path[sc.crimeTick]][culprit.claimedAlibiRoom]
    assert.ok(dForged > 0, 'Culprit forged alibi must contradict true crime-tick room')

    // Innocent suspects cannot physically reach crimeRoom at crimeTick
    const innocent = sc.suspects.find((s) => !s.isCulprit && !s.isAccomplice)
    assert.ok(sc.dist[innocent.path[sc.crimeTick]][sc.crimeRoom] >= 2, 'Innocent suspect must be physically far from crimeRoom at crimeTick')

    // False indictment against an innocent incurs steep -45 penalty!
    const falseRes = engine.applyFactionActions(state, fB, [
      { type: 'file_indictment', target: innocent.id, to: sc.accompliceId, item: sc.crimeMethod },
    ])
    assert.equal(falseRes.applied, 1)
    assert.equal(state.factions[fB].metrics.falseIndictments, 1)
    assert.ok(engine.observeFaction(state, fB).score <= -45)

    // Verifying culprit's badge anchor exposes contradictsAlibi === true; decrypting ledgers reveals realistic transfer clues WITHOUT any `suspicious` giveaway flag!
    const crimeLedger = sc.ledgers.find((l) => l.isCrimeTransfer)
    const decoyLedgers = sc.ledgers.filter((l) => !l.isCrimeTransfer && l.amount >= 30000)
    assert.ok(crimeLedger, 'Scenario must contain crime transfer')
    assert.ok(decoyLedgers.length >= 2, 'Scenario must contain >=2 high-value decoy transfers to prevent ledger-only shortcuts')

    const solveRes = engine.applyFactionActions(state, fA, [
      { type: 'verify_alibi', target: sc.culpritId, meta: { tick: sc.crimeTick } },
      { type: 'audit_ledger', target: crimeLedger.id },
      { type: 'file_indictment', target: sc.culpritId, to: sc.accompliceId, item: sc.crimeMethod },
    ])
    assert.equal(solveRes.applied, 3)
    const obsAfter = engine.observeFaction(state, fA)
    assert.equal(obsAfter.extra.decryptedLedgers[0].suspicious, undefined, 'decryptedLedgers must NOT leak a suspicious giveaway flag')
    assert.equal(obsAfter.extra.decryptedLedgers[0].isCrimeTransfer, undefined, 'decryptedLedgers must NOT leak isCrimeTransfer')
    assert.equal(state.factions[fA].solved, true)
    assert.equal(state.factions[fA].metrics.proofBackedBonus, 1)
    assert.ok(obsAfter.score >= 150)
  })

  it('runs all 12 worlds cleanly across seeds with zero type/runtime errors', async () => {
    for (let i = 0; i < engine.WORLDS.length; i++) {
      const w = engine.WORLDS[i]
      const res = await runMatch(engine, w, { seed: 300 + i })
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

  it('CSP contradiction-solving baselines decisively beat naive rumor-guessing weak_baseline', async () => {
    const testWorlds = [engine.WORLDS[0], engine.WORLDS[4], engine.WORLDS[10], engine.WORLDS[11]]
    const styles = ['balanced', 'cryptanalyst_lead', 'counter_fixer_pro', 'balanced']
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
      const res = await runMatch(engine, w, { codebases, seed: 800 + i })
      const strongScore = res.standings.find((s) => s.factionId === strongId).score
      const weakAvg =
        res.standings.filter((s) => s.factionId !== strongId).reduce((a, s) => a + s.score, 0) / (w.factions.length - 1)
      strongSum += strongScore
      weakSum += weakAvg
      if (res.winnerId === strongId) strongWins++
    }
    assert.equal(strongWins, 4, `Expected CSP solver to win 4/4 vs naive guesser, got ${strongWins}/4 (${strongSum} vs ${weakSum})`)
    assert.ok(strongSum > weakSum + 300, `Expected huge margin (${strongSum} vs ${weakSum})`)
  })
})
