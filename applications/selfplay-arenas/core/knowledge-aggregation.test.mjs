// Comprehensive tests for Engine Introspection, API_REFERENCE.md, strict types.d.ts,
// verify-match.mjs (--inspect-obs, --multi-world, --opponent-pool, --lib-dir, Replay Forensics,
// Rival Autopsy, Regime & Directive Diagnostics), and Cross-World Generalization Suites.
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { ENGINE_BY_ID, ENGINE_FAMILIES } from './registry.mjs'
import {
  introspectEngine,
  renderApiReferenceMarkdown,
  renderEngineContractDts,
} from './introspect-engine.mjs'
import {
  buildDirectiveDiagnostics,
  buildRegimeDiagnostics,
  buildRejectionSummary,
  buildRivalAutopsy,
  inspectWorldObservation,
  verifyMultiWorld,
  verifyWorkspace,
} from './verify-match.mjs'
import { buildAllArenaTasks } from './build-tasks.mjs'

const VERIFY_SCRIPT = resolve(import.meta.dirname, 'verify-match.mjs')
const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..')
const TASKS_ROOT = join(REPO_ROOT, 'domains', 'game-arenas', 'tasks')
const WORKSPACES_ROOT = resolve(import.meta.dirname, '..', 'workspaces')

const EXPECTED_HOLDOUT_IDS = [
  'hex-12-eclipse-imperium-holdout',
  'mkt-12-obsidian-league-holdout',
  'flt-12-obsidian-bastion',
  'col-12-eclipse-singularity-vault',
  'spy-12-venice-masquerade',
  'dng-12-obsidian-nexus',
  'eco-12-holdout-shattered-biosphere',
  'sea-12-sovereign-reach',
  'cyb-12-continental-blackstart-holdout',
  'civ-12-grand-republic-eclipse',
  'rail-12-trans-frontier-iron-road',
  'arc-12-cataclysm-of-the-conclave',
  'orb-12-hyperion-dyson-crucible',
  'stp-12-holdout-eternal-sky',
  'bio-12-global-nexus-holdout',
]

test('introspectEngine, renderApiReferenceMarkdown, and renderEngineContractDts cover ALL 26 engine families cleanly', () => {
  assert.equal(ENGINE_FAMILIES.length, 26)
  for (const engine of ENGINE_FAMILIES) {
    const world = engine.WORLDS[0]
    const info = introspectEngine(engine, world)

    assert.equal(info.family, engine.FAMILY_ID)
    assert.ok(info.title && typeof info.title === 'string')
    assert.ok(Array.isArray(info.roles) && info.roles.length >= 2, `${engine.FAMILY_ID} missing roles`)
    assert.ok(Object.keys(info.resourcesSample).length >= 2, `${engine.FAMILY_ID} missing resourcesSample`)
    assert.ok(Array.isArray(info.nodeFields) && info.nodeFields.length >= 3, `${engine.FAMILY_ID} missing nodeFields`)
    assert.ok(Array.isArray(info.extraKeys) && info.extraKeys.length >= 3, `${engine.FAMILY_ID} missing extraKeys`)
    assert.ok(Array.isArray(info.actionTypes) && info.actionTypes.length >= 6, `${engine.FAMILY_ID} extracted too few actionTypes: ${info.actionTypes}`)
    assert.ok(info.scoringHint && info.scoringHint.length > 10)

    for (const act of info.actionTypes) {
      assert.ok(typeof info.actionExamples[act] === 'string' && info.actionExamples[act].length > 5, `${engine.FAMILY_ID} missing example for ${act}`)
    }

    const md = renderApiReferenceMarkdown(engine, world)
    const lines = md.trim().split('\n')
    assert.ok(lines.length >= 40 && lines.length <= 105, `${engine.FAMILY_ID} API_REFERENCE.md line count out of range: ${lines.length}`)
    assert.ok(md.includes('ctx.resources'))
    assert.ok(md.includes('ctx.nodes[0]'))
    assert.ok(md.includes('ctx.extra'))
    assert.ok(md.includes('ctx.lib.phase'))
    assert.ok(md.includes('ctx.lib.chooseDiverseAction'))
    assert.ok(md.includes('--inspect-obs'))
    assert.ok(md.includes('if <key> >= <num> prioritize <option>'))
    assert.ok(md.includes('types.d.ts'))
    assert.ok(!/QuickJS/i.test(md), `${engine.FAMILY_ID} API_REFERENCE.md must not mention QuickJS`)

    const dts = renderEngineContractDts(engine, world)
    assert.match(dts, /\btype ActionType\s*=/)
    assert.match(dts, /\btype WorkerRole\s*=/)
    assert.match(dts, /\binterface (?:Engine)?Resources\b/)
    assert.match(dts, /\binterface FactionCtx\b/)
  }
})

test('verify-match.mjs --inspect-obs CLI returns valid tick-0 manual JSON and exits 0', () => {
  const out = execFileSync(
    process.execPath,
    [VERIFY_SCRIPT, '--world', 'hex-01-iron-crown-heartland', '--inspect-obs'],
    { encoding: 'utf8' },
  )
  const parsed = JSON.parse(out)
  assert.equal(parsed.ok, true)
  assert.equal(parsed.family, 'grand-strategy-hex')
  assert.ok(parsed.actionTypes.includes('attack'))
  assert.ok(parsed.actionTypes.includes('fortify'))
  assert.ok(typeof parsed.resourcesSample.gold === 'number')
  assert.ok(Array.isArray(parsed.roles) && parsed.roles.includes('marshal'))

  // Programmatic helper handles mutated variant syntax too
  const mutObs = inspectWorldObservation({ worldId: 'hex-12-eclipse-imperium-holdout@mut:701' })
  assert.equal(mutObs.ok, true)
  assert.equal(mutObs.family, 'grand-strategy-hex')
})

test('verifyWorkspace returns rich replay forensics (rejectionSummary, rivalAutopsy, regimeDiagnostics, directiveDiagnostics) and respects reward=0 guards', async () => {
  const engine = ENGINE_BY_ID.get('grand-strategy-hex')
  const world = engine.WORLDS[0]
  const fid = world.factions[0].id
  const dir = mkdtempSync(join(tmpdir(), 'arena-forensics-'))
  try {
    // 1. Strong baseline emits rich forensics and passes
    const strong = engine.baselineCodebase(world, fid, 'diplomatic')
    writeFileSync(join(dir, 'doctrine.ts'), strong.doctrine)
    writeFileSync(
      join(dir, 'worker_directives.json'),
      JSON.stringify({
        marshal: 'when hazard_imminent prioritize fortify; when pivot_soon prioritize assault; prefer hold; avoid reckless.',
        quartermaster: 'if gold >= 30 prioritize supply; prefer depot; avoid starve.',
        envoy: 'when leader_gap >= 10 prioritize pact; avoid betray_early.',
        spymaster: 'when spam_risk avoid repeat; prioritize scout.',
      }),
    )
    const res = await verifyWorkspace({
      worldId: world.id,
      workspaceDir: dir,
      seeds: [11, 29],
      minReward: 0.35,
    })
    assert.equal(res.ok, true, `Expected strong codebase to pass: ${res.problems.join('; ')}`)
    assert.ok(res.reward >= 0 && res.reward <= 1)
    assert.ok(res.rejectionSummary && typeof res.rejectionSummary.totalRejected === 'number')
    assert.ok(Array.isArray(res.rejectionSummary.topReasons))
    assert.ok(res.rivalAutopsy && res.rivalAutopsy.candidate && res.rivalAutopsy.topRival)
    assert.ok(res.rivalAutopsy.candidate.actionCountsByPhase?.early)
    assert.ok(res.regimeDiagnostics && typeof res.regimeDiagnostics.synergiesTriggered === 'number')
    assert.ok(res.directiveDiagnostics && res.directiveDiagnostics.byRole.marshal)
    assert.equal(res.directiveDiagnostics.byRole.marshal.bloated, false)
    assert.ok(res.directiveDiagnostics.byRole.marshal.score >= 0.7)

    // 2. Zero delegations yields reward === 0 and ok === false
    writeFileSync(join(dir, 'doctrine.ts'), 'return [];\n')
    const zeroDelRes = await verifyWorkspace({
      worldId: world.id,
      workspaceDir: dir,
      seeds: [11],
      minReward: 0.01,
      requireBeatBaseline: false,
    })
    assert.equal(zeroDelRes.ok, false)
    assert.equal(zeroDelRes.reward, 0)
    assert.equal(zeroDelRes.totalDelegations, 0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('verifyMultiWorld evaluates one workspace across 3 worlds (including @mut holdout variants) and fails on errors or zero delegation', async () => {
  const engine = ENGINE_BY_ID.get('grand-strategy-hex')
  const trainWorlds = engine.WORLDS.filter((w) => (w.split || 'train') === 'train').slice(0, 3)
  const worldIds = trainWorlds.map((w) => w.id)
  const dir = mkdtempSync(join(tmpdir(), 'arena-multiworld-'))
  try {
    const strong = engine.baselineCodebase(trainWorlds[0], trainWorlds[0].factions[0].id, 'diplomatic')
    writeFileSync(join(dir, 'doctrine.ts'), strong.doctrine)
    writeFileSync(join(dir, 'worker_directives.json'), JSON.stringify(strong.directives))

    const multi = await verifyMultiWorld({
      worldIds,
      workspaceDir: dir,
      seeds: [11],
      minReward: 0.3,
    })
    assert.equal(multi.mode, 'multi-world')
    assert.equal(multi.worldCount, 3)
    assert.equal(multi.worlds.length, 3)
    assert.equal(multi.totalRuntimeErrors, 0)
    assert.ok(multi.totalDelegations > 0)
    assert.ok(multi.reward > 0 && multi.reward <= 1)
    assert.ok(typeof multi.legalityRate === 'number')
    assert.ok(typeof multi.improvementOverBaseline === 'number')

    // Holdout + 2 deterministic mutated variants
    const holdoutId = 'hex-12-eclipse-imperium-holdout'
    const holdoutMulti = await verifyMultiWorld({
      worldIds: [holdoutId, `${holdoutId}@mut:701`, `${holdoutId}@mut:919`],
      workspaceDir: dir,
      seeds: [11],
      minReward: 0.2,
      requireBeatBaseline: false,
    })
    assert.equal(holdoutMulti.worldCount, 3)
    assert.equal(holdoutMulti.totalRuntimeErrors, 0)
    assert.equal(holdoutMulti.worlds[1].worldId, `${holdoutId}@mut:701`)
    assert.equal(holdoutMulti.worlds[2].worldId, `${holdoutId}@mut:919`)

    // Zero delegation fails multi-world with reward = 0
    writeFileSync(join(dir, 'doctrine.ts'), 'return [];\n')
    const failMulti = await verifyMultiWorld({
      worldIds: worldIds.slice(0, 2),
      workspaceDir: dir,
      seeds: [11],
      minReward: 0.01,
      requireBeatBaseline: false,
    })
    assert.equal(failMulti.ok, false)
    assert.equal(failMulti.reward, 0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('verifyWorkspace --opponent-pool replaces rival seats deterministically with Hall-of-Fame champions and supports --lib-dir', async () => {
  const engine = ENGINE_BY_ID.get('guild-markets')
  const world = engine.WORLDS[0]
  const fid = world.factions[0].id
  const root = mkdtempSync(join(tmpdir(), 'arena-pool-'))
  const wsDir = join(root, 'candidate')
  const poolDir = join(root, 'pool')
  const champ1 = join(poolDir, 'champ-arb')
  const champ2 = join(poolDir, 'champ-mono')
  const badChamp = join(poolDir, 'champ-broken')
  const customLibDir = join(root, 'custom-lib')

  try {
    mkdirSync(wsDir, { recursive: true })
    mkdirSync(champ1, { recursive: true })
    mkdirSync(champ2, { recursive: true })
    mkdirSync(badChamp, { recursive: true })
    mkdirSync(customLibDir, { recursive: true })

    // Custom lib file proving --lib-dir forwards to harness
    writeFileSync(
      join(customLibDir, 'shared.ts'),
      'export function pingTag(): string { return "custom_lib_ok"; }\n',
    )

    const candCb = engine.baselineCodebase(world, fid, 'arbitrage')
    const wrappedDoctrine = `const _tag = ctx.lib?.pingTag ? ctx.lib.pingTag() : "none";\nctx.note?.("libTag", _tag);\n${candCb.doctrine}`
    writeFileSync(join(wsDir, 'doctrine.ts'), wrappedDoctrine)
    writeFileSync(join(wsDir, 'worker_directives.json'), JSON.stringify(candCb.directives))

    const c1 = engine.baselineCodebase(world, world.factions[1].id, 'arbitrage')
    writeFileSync(join(champ1, 'doctrine.ts'), c1.doctrine)
    writeFileSync(join(champ1, 'worker_directives.json'), JSON.stringify(c1.directives))

    const c2 = engine.baselineCodebase(world, world.factions[1].id, 'monopolist')
    writeFileSync(join(champ2, 'doctrine.ts'), c2.doctrine)
    writeFileSync(join(champ2, 'worker_directives.json'), JSON.stringify(c2.directives))

    // Broken TS champion should be safely skipped by loadOpponentPool
    writeFileSync(join(badChamp, 'doctrine.ts'), 'const broken: number = "not_a_number"; return [];')

    const res = await verifyWorkspace({
      worldId: world.id,
      workspaceDir: wsDir,
      seeds: [11, 29],
      minReward: 0.2,
      requireBeatBaseline: false,
      opponentPoolDir: poolDir,
      libDir: customLibDir,
    })

    assert.equal(res.totalRuntimeErrors, 0)
    assert.ok(res.opponentPool)
    assert.equal(res.opponentPool.championsLoaded, 2)
    assert.ok(res.opponentPool.championsUsed.length >= 1)
    assert.ok(res.matches[0].poolOpponent?.champion)
    assert.ok(res.matches[0].poolOpponent?.seat)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('forensics aggregators cleanly extract rejectionSummary, rivalAutopsy, regimeDiagnostics, and directiveDiagnostics', () => {
  const candTel = {
    actionsApplied: 18,
    actionsRejected: 4,
    delegations: 12,
    rejectionReasons: { insufficient_gold: 3, invalid_target: 1 },
    actionCounts: { fortify: 10, move: 5, attack: 3 },
    actionCountsByPhase: {
      early: { fortify: 5, move: 2 },
      mid: { fortify: 3, move: 3 },
      late: { fortify: 2, attack: 3 },
    },
    regimeDiagnostics: {
      regimeId: 'combined_arms',
      regimeName: 'Combined Arms Tempo',
      synergiesTriggered: 4,
      spamPenalties: 2,
      specialistIntelHits: 5,
      latePivotHits: 1,
      regimeScoreDelta: 12.5,
    },
    specialistIntelStats: { calls: 12, alignedHits: 5, conditionalRulesMatched: 7 },
    workerStats: {
      byRole: {
        marshal: { count: 12, avgConfidence: 0.84 },
      },
    },
  }
  const rivalTel = {
    actionsApplied: 24,
    actionsRejected: 1,
    delegations: 14,
    actionCounts: { scout: 6, attack: 12, supply: 6 },
    actionCountsByPhase: {
      early: { scout: 5, supply: 2 },
      mid: { attack: 5, supply: 4 },
      late: { attack: 7, scout: 1 },
    },
  }

  const rej = buildRejectionSummary([candTel])
  assert.equal(rej.totalRejected, 4)
  assert.equal(rej.topReasons[0].reason, 'insufficient_gold')
  assert.equal(rej.topReasons[0].count, 3)

  const autopsy = buildRivalAutopsy([
    { candTel, candScore: 62, topRivalId: 'ironmarch', topRivalTel: rivalTel, topRivalScore: 95, won: false },
  ])
  assert.equal(autopsy.winningRivalId, 'ironmarch')
  assert.equal(autopsy.actionMixGap[0].action, 'fortify')
  assert.ok(autopsy.lessons.length >= 2)
  assert.ok(autopsy.lessons.some((l) => l.includes('ironmarch')))

  const reg = buildRegimeDiagnostics([candTel])
  assert.equal(reg.synergiesTriggered, 4)
  assert.equal(reg.spamPenalties, 2)
  assert.equal(reg.specialistIntelHits, 5)
  assert.equal(reg.latePivotHits, 1)
  assert.equal(reg.avgRegimeScoreDelta, 12.5)
  assert.equal(reg.specialistIntelStats.conditionalRulesMatched, 7)

  const dirDiag = buildDirectiveDiagnostics(
    {
      marshal: 'if tick >= 18 prioritize attack; when hazard_imminent prioritize fortify; avoid spam.',
      envoy: 'Verbose rambling '.repeat(30),
    },
    [candTel],
  )
  assert.equal(dirDiag.byRole.marshal.bloated, false)
  assert.equal(dirDiag.byRole.marshal.delegations, 12)
  assert.deepEqual(dirDiag.bloatedRoles, ['envoy'])
  assert.equal(dirDiag.conditionalRulesMatched, 7)
})

test('materialized workspaces and Cross-World Generalization task suites are complete and holdout split is preserved', () => {
  const { tasks, bySplit, generalization } = buildAllArenaTasks({ write: false })
  assert.equal(tasks.length, 312)
  assert.equal(bySplit.train.length, 260)
  assert.equal(bySplit.sanity.length, 26)
  assert.equal(bySplit.holdout.length, 26)
  assert.equal(generalization.train.length, 26)
  assert.equal(generalization.holdout.length, 26)

  // Verify on-disk holdout.json preserves all original 15 holdout world IDs plus the 11 cognitive/capability holdouts (26 total)
  const holdoutDisk = JSON.parse(readFileSync(join(TASKS_ROOT, 'holdout.json'), 'utf8'))
  assert.equal(holdoutDisk.length, 26)
  const holdoutIds = new Set(holdoutDisk.map((t) => t.metadata.worldId))
  for (const wid of EXPECTED_HOLDOUT_IDS) {
    assert.ok(holdoutIds.has(wid), `original holdout world missing: ${wid}`)
  }

  // Verify on-disk generalization suites
  const genTrainDisk = JSON.parse(readFileSync(join(TASKS_ROOT, 'generalization_train.json'), 'utf8'))
  const genHoldoutDisk = JSON.parse(readFileSync(join(TASKS_ROOT, 'generalization_holdout.json'), 'utf8'))
  assert.equal(genTrainDisk.length, 26)
  assert.equal(genHoldoutDisk.length, 26)

  for (const t of genTrainDisk) {
    assert.equal(t.split, 'train')
    assert.equal(t.metadata.worldIds.length, 3)
    assert.ok(t.verifierCommand.includes('--multi-world'))
    for (const wid of t.metadata.worldIds) {
      assert.ok(!holdoutIds.has(wid), `generalization_train must not contain holdout world ${wid}`)
    }
  }
  for (const t of genHoldoutDisk) {
    assert.equal(t.split, 'holdout')
    assert.equal(t.metadata.worldIds.length, 3)
    assert.ok(holdoutIds.has(t.metadata.primaryWorldId))
    assert.ok(t.verifierCommand.includes('--multi-world'))
  }

  // Verify every static workspace has API_REFERENCE.md and types.d.ts
  for (const t of tasks) {
    const ws = join(WORKSPACES_ROOT, t.metadata.worldId)
    assert.ok(existsSync(join(ws, 'API_REFERENCE.md')), `Missing API_REFERENCE.md in ${t.metadata.worldId}`)
    assert.ok(existsSync(join(ws, 'types.d.ts')), `Missing types.d.ts in ${t.metadata.worldId}`)
  }
})
