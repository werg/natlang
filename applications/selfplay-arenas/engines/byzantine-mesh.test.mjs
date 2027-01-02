import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { validateEngineFamily } from '../core/contract.mjs'
import { checkFactionDoctrine, runMatch } from '../core/harness.mjs'
import { checkTypedDoctrine } from '../core/engine-types.mjs'
import * as engine from './byzantine-mesh.mjs'

describe('byzantine-mesh cognitive engine family', () => {
  it('passes validateEngineFamily and defines 12 worlds (10 train, 1 sanity, 1 holdout)', () => {
    assert.deepEqual(validateEngineFamily(engine), [])
    assert.equal(engine.FAMILY_ID, 'byzantine-mesh')
    assert.deepEqual(engine.FAMILY_META.roles, ['consensus_lead', 'anomaly_hunter', 'net_router'])
    assert.equal(engine.WORLDS.length, 12)
    const splits = { train: 0, sanity: 0, holdout: 0 }
    engine.WORLDS.forEach((w, idx) => {
      assert.ok(w.id.startsWith(`byz-${String(idx + 1).padStart(2, '0')}-`))
      assert.ok(w.nodeCount >= 3 * w.traitorCount + 1, `${w.id} must satisfy BFT bound n >= 3f + 1`)
      splits[w.split]++
    })
    assert.deepEqual(splits, { train: 10, sanity: 1, holdout: 1 })
  })

  it('passes strict per-engine TypeScript contract checking for every baseline style', () => {
    const world = engine.WORLDS[0]
    const fid = world.factions[0].id
    for (const style of ['weak_baseline', 'balanced', 'anomaly_hunter_pro', 'mesh_architect']) {
      const cb = engine.baselineCodebase(world, fid, style)
      assert.ok(cb.doctrine.includes('ctx.delegate'))
      for (const role of engine.FAMILY_META.roles) {
        assert.ok(cb.directives[role] && cb.directives[role].length < 360)
      }
      assert.deepEqual(checkFactionDoctrine(cb.doctrine), [])
      assert.deepEqual(checkTypedDoctrine(cb.doctrine, engine, world), [])
    }
  })

  it('enforces cryptographic equivocation proofs, false-quarantine penalties, and corrupted-commit slashing', () => {
    const world = engine.WORLDS[0]
    const state = engine.createWorld(world, 55)
    const [fA, fB] = world.factions.map((f) => f.id)
    const cl = state.cluster

    // Strict fog-of-war: observeFaction must NOT leak isByzantine or validDigest
    const obsA = engine.observeFaction(state, fA)
    assert.equal(obsA.nodes[0].isByzantine, undefined)
    assert.equal(obsA.extra.validDigest, undefined)

    const traitor = cl.nodes.find((n) => n.isByzantine)
    const honest = cl.nodes.find((n) => !n.isByzantine && n.id !== 'N0')
    assert.ok(traitor && honest)

    // 1. Cross-checking honest N0 vs traitor MUST produce a genuine cryptographic proof!
    const ccRes = engine.applyFactionActions(state, fA, [{ type: 'cross_check', from: 'N0', to: traitor.id }])
    assert.equal(ccRes.applied, 1)
    assert.ok(state.factions[fA].proofSet[traitor.id], 'cross_check must cryptographically prove Byzantine traitor')

    // 2. Quarantining the proven traitor rewards fA with proof-backed bonus
    const qGood = engine.applyFactionActions(state, fA, [{ type: 'quarantine_node', target: traitor.id }])
    assert.equal(qGood.applied, 1)
    assert.equal(state.factions[fA].metrics.traitorsQuarantined, 1)
    assert.equal(state.factions[fA].metrics.proofBackedQuarantines, 1)

    // 3. False-positive quarantine of honest node penalizes fB (-30 pts) AND committing a forged digest slashes fB (-55 pts)!
    const qBad = engine.applyFactionActions(state, fB, [
      { type: 'quarantine_node', target: honest.id },
      { type: 'propose_commit', item: cl.forgedDigestA },
    ])
    assert.equal(qBad.applied, 2)
    assert.equal(state.factions[fB].metrics.falseQuarantines, 1)
    assert.equal(state.factions[fB].metrics.corruptedCommits, 1)
    assert.ok(engine.observeFaction(state, fB).score <= -85)

    // 4. Clean honest quorum commit requires a real Quorum Certificate (>= ceil(quorumSize/2) signed attestations),
    // and simultaneous same-tick honest commits are co-signed fairly (epoch advances in stepWorld, NEVER slashing honest peers)!
    const epBefore = cl.epoch
    const honestNodes = cl.nodes.filter((n) => !n.isByzantine).slice(0, 4)
    const fC = world.factions[2].id
    state.factions[fA].opsBudget = 40
    state.factions[fC].opsBudget = 40
    for (const hn of honestNodes) {
      engine.applyFactionActions(state, fA, [{ type: 'probe_node', target: hn.id }])
      engine.applyFactionActions(state, fC, [{ type: 'probe_node', target: hn.id }])
    }
    const commitGoodA = engine.applyFactionActions(state, fA, [{ type: 'propose_commit', item: cl.validDigest }])
    const commitGoodC = engine.applyFactionActions(state, fC, [{ type: 'propose_commit', item: cl.validDigest }])
    assert.equal(commitGoodA.applied, 1)
    assert.equal(commitGoodC.applied, 1)
    assert.equal(cl.epoch, epBefore, 'Epoch must stay open for simultaneous same-tick co-signers until stepWorld')
    assert.equal(state.factions[fA].metrics.cleanCommits, 1)
    assert.equal(state.factions[fA].metrics.leaderBonuses, 1)
    assert.equal(state.factions[fC].metrics.cleanCommits, 1, 'Same-tick honest co-signer must be credited, not slashed')
    assert.equal(state.factions[fC].metrics.corruptedCommits, 0, 'Same-tick honest co-signer must have 0 corruptedCommits')
    engine.stepWorld(state)
    assert.equal(cl.epoch, epBefore + 1, 'Clean certified QC commit must advance epoch on stepWorld')
  })

  it('runs all 12 worlds cleanly across seeds with zero type/runtime errors and balanced wins > 0', async () => {
    let balWins = 0
    for (let i = 0; i < engine.WORLDS.length; i++) {
      const w = engine.WORLDS[i]
      const res = await runMatch(engine, w, { seed: 500 + i })
      assert.equal(res.worldId, w.id)
      assert.equal(res.ticksPlayed, w.maxTicks)
      assert.ok(res.winnerId)
      const winnerSpec = w.factions.find((f) => f.id === res.winnerId)
      if (winnerSpec?.style === 'balanced') balWins++
      for (const f of w.factions) {
        const tel = res.telemetry[f.id]
        assert.deepEqual(tel.typeErrors, [], `${w.id}/${f.id} typeErrors`)
        assert.deepEqual(tel.runtimeErrors, [], `${w.id}/${f.id} runtimeErrors`)
        assert.ok(tel.delegations > 0)
        assert.ok(tel.actionsApplied > 0)
        const standing = res.standings.find((s) => s.factionId === f.id)
        assert.equal(standing.metrics.corruptedCommits, 0, `${w.id}/${f.id} honest baseline should never be slashed on same-tick commits`)
      }
    }
    assert.ok(balWins > 0, `Expected balanced style to win >0 of 12 worlds once same-tick slashing bug is fixed, got ${balWins}/12`)
  })

  it('equivocation-proof BFT baselines decisively beat naive majority-voting weak_baseline', async () => {
    const testWorlds = [engine.WORLDS[0], engine.WORLDS[3], engine.WORLDS[10], engine.WORLDS[11]]
    const styles = ['balanced', 'anomaly_hunter_pro', 'mesh_architect', 'balanced']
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
      const res = await runMatch(engine, w, { codebases, seed: 950 + i })
      const strongScore = res.standings.find((s) => s.factionId === strongId).score
      const weakAvg =
        res.standings.filter((s) => s.factionId !== strongId).reduce((a, s) => a + s.score, 0) / (w.factions.length - 1)
      strongSum += strongScore
      weakSum += weakAvg
      if (res.winnerId === strongId) strongWins++
    }
    assert.equal(strongWins, 4, `Expected BFT baseline to win 4/4 vs naive voter, got ${strongWins}/4 (${strongSum} vs ${weakSum})`)
    assert.ok(strongSum > weakSum + 250, `Expected decisive score gap (${strongSum} vs ${weakSum})`)
  })
})
