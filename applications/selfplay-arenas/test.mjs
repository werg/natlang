// Master integration test suite for the 120-World Multi-Agent Self-Play Arena Platform.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { validateEngineFamily } from './core/contract.mjs'
import { ENGINE_FAMILIES, allWorlds } from './core/registry.mjs'
import { verifyWorkspace } from './core/verify-match.mjs'
import { runWorldSwarm, sweepAllWorlds, updateMultiplayerElo } from './core/league.mjs'
import { buildAllArenaTasks } from './core/build-tasks.mjs'

test('all 15 engine families pass contract validation and provide at least 180 distinct worlds', () => {
  assert.equal(ENGINE_FAMILIES.length, 15)
  const seenIds = new Set()
  for (const engine of ENGINE_FAMILIES) {
    const errs = validateEngineFamily(engine)
    assert.deepEqual(errs, [], `${engine.FAMILY_ID} failed validation: ${errs.join('; ')}`)
    assert.ok(engine.WORLDS.length >= 12, `${engine.FAMILY_ID} has fewer than 12 worlds`)
    for (const w of engine.WORLDS) {
      assert.ok(!seenIds.has(w.id), `duplicate global world id ${w.id}`)
      seenIds.add(w.id)
    }
  }
  const all = allWorlds()
  assert.ok(all.length >= 180, `expected >= 180 worlds, got ${all.length}`)
  const train = all.filter((x) => x.world.split === 'train').length
  const sanity = all.filter((x) => x.world.split === 'sanity').length
  const holdout = all.filter((x) => x.world.split === 'holdout').length
  assert.equal(train, 150)
  assert.equal(sanity, 15)
  assert.equal(holdout, 15)
})

test('buildAllArenaTasks exports 180 valid natlang evolve DomainTaskSpecs', () => {
  const { tasks, bySplit } = buildAllArenaTasks({ write: false })
  assert.equal(tasks.length, 180)
  assert.equal(bySplit.train.length, 150)
  assert.equal(bySplit.sanity.length, 15)
  assert.equal(bySplit.holdout.length, 15)
  for (const t of tasks) {
    assert.equal(t.domain, 'game-arenas')
    assert.ok(t.sourceDir && Array.isArray(t.verifierCommand) && t.prompt)
  }
})

test('verifyWorkspace fails weak_baseline and passes strong evolved codebase across families', async () => {
  const samples = [
    { family: 'grand-strategy-hex', strongStyle: 'diplomatic' },
    { family: 'guild-markets', strongStyle: 'arbitrage' },
    { family: 'cyber-grid-wars', strongStyle: 'balanced' },
  ]
  for (const { family, strongStyle } of samples) {
    const engine = ENGINE_FAMILIES.find((e) => e.FAMILY_ID === family)
    const world = engine.WORLDS[0]
    const fid = world.factions[0].id
    const dir = mkdtempSync(join(tmpdir(), `arena-verify-${family}-`))
    try {
      const weak = engine.baselineCodebase(world, fid, 'weak_baseline')
      writeFileSync(join(dir, 'doctrine.ts'), weak.doctrine)
      writeFileSync(join(dir, 'worker_directives.json'), JSON.stringify(weak.directives))
      const weakRes = await verifyWorkspace({ worldId: world.id, workspaceDir: dir, seeds: [11, 29], minReward: 0.4 })
      assert.equal(weakRes.ok, false, `weak_baseline should not pass requireBeatBaseline on ${world.id}`)

      const strong = engine.baselineCodebase(world, fid, strongStyle)
      writeFileSync(join(dir, 'doctrine.ts'), strong.doctrine)
      writeFileSync(join(dir, 'worker_directives.json'), JSON.stringify(strong.directives))
      const strongRes = await verifyWorkspace({ worldId: world.id, workspaceDir: dir, seeds: [11, 29], minReward: 0.35 })
      assert.equal(strongRes.ok, true, `strong style ${strongStyle} should pass on ${world.id}: ${strongRes.problems.join('; ')}`)
      assert.ok(strongRes.improvementOverBaseline > 0, `expected positive lift over baseline on ${world.id}`)
      assert.ok(strongRes.totalDelegations > 0, `expected active worker delegations on ${world.id}`)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

test('multiplayer Elo ladder and swarm runner work across seeds', async () => {
  const updated = updateMultiplayerElo({ a: 1200, b: 1200, c: 1200 }, [
    { factionId: 'a', score: 90 },
    { factionId: 'b', score: 60 },
    { factionId: 'c', score: 30 },
  ])
  assert.ok(updated.a > 1200 && updated.c < 1200)
  assert.ok(Math.abs(updated.a + updated.b + updated.c - 3600) < 0.5)

  const swarm = await runWorldSwarm(ENGINE_FAMILIES[0].WORLDS[0].id, { seeds: [11, 29] })
  assert.equal(swarm.matches.length, 2)
  assert.ok(Object.keys(swarm.elo).length >= 2)
})

test('sweep across all 15 families (30 sampled worlds) completes with zero type or runtime errors', async () => {
  const sampleFirstOfEach = []
  for (const engine of ENGINE_FAMILIES) {
    // Run 2 worlds per family here (30 worlds across all 15 families; full 180 verified by per-family suites)
    for (const w of [engine.WORLDS[0], engine.WORLDS[11]]) {
      const res = await runWorldSwarm(w.id, { seeds: [7] })
      const errs = Object.values(res.matches[0].telemetry).reduce((a, t) => a + t.runtimeErrors.length + t.typeErrors.length, 0)
      assert.equal(errs, 0, `errors in ${w.id}: ${JSON.stringify(res.matches[0].telemetry)}`)
      sampleFirstOfEach.push(w.id)
    }
  }
  assert.equal(sampleFirstOfEach.length, 30)
})
