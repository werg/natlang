// Master integration test suite for the 180-World Multi-Agent Self-Play Arena Platform.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { validateEngineFamily } from './core/contract.mjs'
import { ENGINE_FAMILIES, allWorlds } from './core/registry.mjs'
import { verifyWorkspace } from './core/verify-match.mjs'
import { runWorldSwarm, sweepAllWorlds, updateMultiplayerElo } from './core/league.mjs'
import { buildAllArenaTasks } from './core/build-tasks.mjs'
import {
  checkFactionDoctrine,
  evaluateDirective,
  exportMatchReplay,
  loadSharedDoctrineLib,
  runMatch,
  simulateWeakWorker,
} from './core/harness.mjs'
import {
  WORLD_REGIME_CATALOG,
  applyRegimeScoreAdjustments,
  classifyActionCategory,
  createRegimeTracker,
  deriveWorldRegime,
  scoreRegimeTick,
  synthesizeSpecialistIntel,
} from './core/world-regimes.mjs'

test('all 26 engine families pass contract validation and provide at least 312 distinct worlds', () => {
  assert.equal(ENGINE_FAMILIES.length, 26)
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
  assert.ok(all.length >= 312, `expected >= 312 worlds, got ${all.length}`)
  const train = all.filter((x) => x.world.split === 'train').length
  const sanity = all.filter((x) => x.world.split === 'sanity').length
  const holdout = all.filter((x) => x.world.split === 'holdout').length
  assert.equal(train, 260)
  assert.equal(sanity, 26)
  assert.equal(holdout, 26)
})

test('buildAllArenaTasks exports 312 valid natlang evolve DomainTaskSpecs', () => {
  const { tasks, bySplit } = buildAllArenaTasks({ write: false })
  assert.equal(tasks.length, 312)
  assert.equal(bySplit.train.length, 260)
  assert.equal(bySplit.sanity.length, 26)
  assert.equal(bySplit.holdout.length, 26)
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

test('conditional playbooks in simulateWeakWorker switch dynamically and beat static & vague directives', () => {
  const options = ['harden_shield', 'launch_raid', 'expand_mine']
  const conditionalDir =
    'If hazard_imminent then prioritize shield; if leader_gap >= 10 prioritize raid; when energy <= 20 prefer expand; avoid idle.'
  const staticDir = 'Prioritize expand_mine and always focus expand; avoid idle.'
  const vagueDir = 'Play smart and try to win the match with good judgment.'

  const evalCond = evaluateDirective(conditionalDir)
  assert.ok(evalCond.conditionalRules >= 3, `expected >=3 conditional rules, got ${evalCond.conditionalRules}`)
  assert.equal(evalCond.bloated, false)
  assert.ok(evalCond.score > evaluateDirective(vagueDir).score)

  const scenarios = [
    {
      expected: 'harden_shield',
      evidence: { energy: 50 },
      specialistIntel: {
        cueText: '[scout] crisis_prep: HAZARD IMMINENT—shield/fortify!',
        signals: { hazard_imminent: true, leader_gap: 0, pivot_soon: false, regime_hint: 'crisis_prep' },
        recommendedTags: ['shield', 'harden', 'defend'],
        regimeHint: 'crisis_prep',
      },
    },
    {
      expected: 'launch_raid',
      evidence: { energy: 55 },
      specialistIntel: {
        cueText: '[scout] combined_arms: gap=+18, rival=economic, focus=offense.',
        signals: { hazard_imminent: false, leader_gap: 18, pivot_soon: true, regime_hint: 'combined_arms' },
        recommendedTags: ['raid', 'attack', 'strike'],
        regimeHint: 'combined_arms',
      },
    },
    {
      expected: 'expand_mine',
      evidence: { energy: 12 },
      specialistIntel: {
        cueText: '[scout] infra_compound: gap=-2, rival=balanced, focus=expansion.',
        signals: { hazard_imminent: false, leader_gap: -2, pivot_soon: false, regime_hint: 'infra_compound' },
        recommendedTags: ['expand', 'trade', 'supply'],
        regimeHint: 'infra_compound',
      },
    },
  ]

  let condCorrect = 0
  let staticCorrect = 0
  let vagueCorrect = 0

  for (let rep = 0; rep < 6; rep++) {
    for (let i = 0; i < scenarios.length; i++) {
      const sc = scenarios[i]
      const seed = 100 + rep * 37 + i * 13
      const rCond = simulateWeakWorker({
        role: 'marshal',
        directive: conditionalDir,
        question: 'Select posture',
        options,
        evidence: sc.evidence,
        specialistIntel: sc.specialistIntel,
        seed,
      })
      const rStatic = simulateWeakWorker({
        role: 'marshal',
        directive: staticDir,
        question: 'Select posture',
        options,
        evidence: sc.evidence,
        specialistIntel: sc.specialistIntel,
        seed,
      })
      const rVague = simulateWeakWorker({
        role: 'marshal',
        directive: vagueDir,
        question: 'Select posture',
        options,
        evidence: sc.evidence,
        specialistIntel: sc.specialistIntel,
        seed,
      })
      assert.ok(Array.isArray(rCond.matchedRules) && rCond.matchedRules.length >= 1)
      assert.equal(rCond.intelAligned, true)
      if (rCond.option === sc.expected) condCorrect++
      if (rStatic.option === sc.expected) staticCorrect++
      if (rVague.option === sc.expected) vagueCorrect++
    }
  }

  assert.equal(condCorrect, 18, `conditional playbook should nail all 18 dynamic scenarios, got ${condCorrect}`)
  assert.ok(condCorrect > staticCorrect, `conditional (${condCorrect}) must beat static (${staticCorrect})`)
  assert.ok(condCorrect > vagueCorrect, `conditional (${condCorrect}) must beat vague (${vagueCorrect})`)

  // Backward compatibility when specialistIntel is omitted
  const legacy = simulateWeakWorker({
    role: 'envoy',
    directive: 'Prioritize pact and avoid attack',
    question: 'Choose diplomacy',
    options: ['propose_pact', 'attack_border'],
    evidence: { tick: 4 },
    seed: 7,
  })
  assert.equal(legacy.option, 'propose_pact')
  assert.equal(legacy.intelAligned, false)
})

test('ctx.lib helpers from domains/game-arenas/lib/shared.ts execute cleanly in native node:vm without QuickJS', async () => {
  // Confirm zero QuickJS/sandbox.mjs import remains in harness.mjs
  const harnessSource = readFileSync(new URL('./core/harness.mjs', import.meta.url), 'utf8')
  assert.equal(/routines\/sandbox\.mjs|quickjs/i.test(harnessSource), false, 'harness.mjs must not import QuickJS sandbox')

  const bundle = loadSharedDoctrineLib()
  for (const fnName of [
    'phase',
    'trackFog',
    'rankTargets',
    'profileRivals',
    'safeAct',
    'compactEvidence',
    'chooseDiverseAction',
    'shortestPath',
    'bayesianUpdate',
    'solveKnapsack',
    'solveIntercept2D',
    'minimaxSelect',
  ]) {
    assert.ok(bundle.helperNames.includes(fnName), `shared lib missing expected export: ${fnName}`)
  }
  assert.deepEqual(bundle.diagnostics, [])

  const engine = ENGINE_FAMILIES.find((e) => e.FAMILY_ID === 'grand-strategy-hex')
  const world = engine.WORLDS[0]
  const fid = world.factions[0].id

  const doctrine = `
    const ph = ctx.lib.phase(ctx.tick, ctx.maxTicks);
    const fog = ctx.lib.trackFog(ctx);
    const profiles = ctx.lib.profileRivals(ctx);
    const myNodes = (ctx.nodes || []).filter((n) => n.owner === ctx.factionId);
    const ranked = ctx.lib.rankTargets(myNodes, (n) => (n.neighbors?.length || 0) + 1, 2);
    const ev = ctx.lib.compactEvidence({ tick: ctx.tick, phase: ph, seen: Object.keys(fog.seenNodes).length, rivals: Object.keys(profiles).length, extra1: 1, extra2: 2, extra3: 3, extra4: 4, extra5: 5 }, 5);
    const choice = await ctx.delegate('marshal', 'Select focus', ['fortify_core', 'scout_border'], ev);
    const picked = ctx.lib.chooseDiverseAction(['scout', 'fortify'], ctx.state, 2);
    ctx.note('libPhase', ph);
    ctx.note('libPicked', picked || 'none');
    ctx.note('libChoice', choice);
    ctx.note('noProcess', typeof (globalThis as any).process === 'undefined');
    const acts: ActionProposal[] = [];
    if (picked === 'scout' && fog.unexploredAdj.length > 0) {
      ctx.lib.safeAct(ctx, acts, ctx.act('scout', { target: fog.unexploredAdj[0] }), 6);
    } else if (ranked[0]) {
      ctx.lib.safeAct(ctx, acts, ctx.act('fortify', { target: ranked[0].id }), 6);
    }
    return acts;
  `

  const typeErrs = checkFactionDoctrine(doctrine, engine, world)
  assert.deepEqual(typeErrs, [], `doctrine using ctx.lib had type errors: ${typeErrs.join('; ')}`)

  // Verify strict per-engine type checking catches invalid action names when engine is passed
  const badActionErrs = checkFactionDoctrine(
    `return [ctx.act('nonexistent_illegal_action', { target: 'x' })];`,
    engine,
    world,
  )
  assert.ok(badActionErrs.length > 0, 'strict per-engine checkFactionDoctrine must reject invalid action names')

  const match = await runMatch(engine, world, {
    codebases: {
      [fid]: {
        doctrine,
        directives: {
          marshal: 'If hazard_imminent prioritize fortify; if pivot_soon prefer scout; otherwise prioritize fortify.',
        },
        strategy: 'Test ctx.lib helpers in VM realm',
      },
    },
    seed: 19,
  })

  const tel = match.telemetry[fid]
  assert.deepEqual(tel.typeErrors, [])
  assert.deepEqual(tel.runtimeErrors, [], `runtime errors: ${tel.runtimeErrors.join('; ')}`)
  assert.equal(tel.teamNotes.noProcess, true, 'VM realm must not expose host process global')
  assert.ok(['early', 'mid', 'late'].includes(tel.teamNotes.libPhase))
  assert.ok(tel.delegations > 0)
  assert.ok(match.sharedLibHelpers.includes('chooseDiverseAction'))
})

test('hidden world regimes reward coordinated diversity & specialist intel, penalize spam, and populate rich telemetry', async () => {
  assert.ok(WORLD_REGIME_CATALOG.length >= 6)
  assert.equal(classifyActionCategory('fortify'), 'defense')
  assert.equal(classifyActionCategory('attack'), 'offense')
  assert.equal(classifyActionCategory('scout'), 'intel')
  assert.equal(classifyActionCategory('trade_port'), 'economy')
  assert.equal(classifyActionCategory('lay_track'), 'expansion')
  assert.equal(classifyActionCategory('propose_pact'), 'diplomacy')
  assert.equal(classifyActionCategory('invoke_ritual'), 'special')
  // Cognitive, composed, and 6 new capability engines have explicit exact category mappings
  assert.equal(classifyActionCategory('run_probe'), 'intel')
  assert.equal(classifyActionCategory('verify_alibi'), 'intel')
  assert.equal(classifyActionCategory('propose_commit'), 'special')
  assert.equal(classifyActionCategory('bid_package'), 'economy')
  assert.equal(classifyActionCategory('schedule_job'), 'economy')
  assert.equal(classifyActionCategory('fuzz_probe'), 'intel')
  assert.equal(classifyActionCategory('set_thrust'), 'expansion')
  assert.equal(classifyActionCategory('probe_trajectory'), 'intel')
  assert.equal(classifyActionCategory('place_stone'), 'expansion')
  assert.equal(classifyActionCategory('fortify_chokepoint'), 'defense')

  const engine = ENGINE_FAMILIES.find((e) => e.FAMILY_ID === 'grand-strategy-hex')
  const world = engine.WORLDS[0]
  const regimeA = deriveWorldRegime(engine, world, 17)
  const regimeA2 = deriveWorldRegime(engine, world, 17)
  assert.deepEqual(regimeA, regimeA2, 'deriveWorldRegime must be deterministic')
  assert.equal(regimeA.synergyCategories.length, 2)
  assert.ok(regimeA.latePivotTick >= 4 && regimeA.latePivotTick < world.maxTicks)

  // Verify specialist intel briefing is <180 chars and announces late pivot 3 ticks early
  const state = engine.createWorld(world, 17)
  const fid0 = world.factions[0].id
  const earlyIntel = synthesizeSpecialistIntel(engine, world, state, fid0, 'marshal', 2, 17, regimeA)
  const prePivotIntel = synthesizeSpecialistIntel(
    engine,
    world,
    state,
    fid0,
    'marshal',
    regimeA.latePivotTick - 3,
    17,
    regimeA,
  )
  assert.ok(earlyIntel.cueText.length > 10 && earlyIntel.cueText.length <= 180)
  assert.ok(prePivotIntel.cueText.length <= 180)
  assert.equal(earlyIntel.signals.pivot_soon, false)
  assert.equal(prePivotIntel.signals.pivot_soon, true)
  assert.ok(prePivotIntel.recommendedTags.includes(regimeA.latePivotCategory))

  // Compare coordinated + specialist-aligned tracker vs single-action spammer tracker
  const diverseTracker = createRegimeTracker(regimeA)
  const spamTracker = createRegimeTracker(regimeA)
  const [catA, catB] = regimeA.synergyCategories
  const sampleActionByCat = {
    economy: 'buy',
    expansion: 'move',
    defense: 'fortify',
    offense: 'attack',
    intel: 'scout',
    diplomacy: 'propose_pact',
    special: 'invoke_ritual',
  }
  const actA = { type: sampleActionByCat[catA] }
  const actB = { type: sampleActionByCat[catB] }
  const pivotAct = { type: sampleActionByCat[regimeA.latePivotCategory] }

  for (let t = 0; t < world.maxTicks; t++) {
    scoreRegimeTick({
      actionsAppliedList: t >= regimeA.latePivotTick ? [actA, actB, pivotAct] : [actA, actB],
      delegations: [{ intelAligned: true }],
      specialistAligned: true,
      tick: t,
      maxTicks: world.maxTicks,
      regime: regimeA,
      tracker: diverseTracker,
    })
    scoreRegimeTick({
      actionsAppliedList: [{ type: 'fortify' }],
      delegations: [{ intelAligned: false }],
      specialistAligned: false,
      tick: t,
      maxTicks: world.maxTicks,
      regime: regimeA,
      tracker: spamTracker,
    })
  }

  assert.ok(diverseTracker.synergiesTriggered >= 10)
  assert.equal(diverseTracker.spamPenalties, 0)
  assert.ok(diverseTracker.specialistIntelHits >= 10)
  assert.ok(diverseTracker.latePivotHits >= 1)
  assert.ok(spamTracker.spamPenalties >= 5)
  assert.ok(diverseTracker.rawDelta > 0 && spamTracker.rawDelta < 0)

  const adjusted = applyRegimeScoreAdjustments(
    [
      { factionId: 'diverse', score: 100, rank: 1 },
      { factionId: 'spammer', score: 100, rank: 2 },
    ],
    { diverse: diverseTracker, spammer: spamTracker },
  )
  assert.equal(adjusted.winnerId, 'diverse')
  assert.ok(adjusted.standings[0].score > adjusted.standings[1].score)
  assert.ok(Math.abs(adjusted.standings[0].regimeScoreDelta) <= 15.01, 'regime adjustment must stay bounded within +/-15%')
  assert.ok(Math.abs(adjusted.standings[1].regimeScoreDelta) <= 15.01, 'regime adjustment must stay bounded within +/-15%')

  // Full match telemetry check including rejectionReasons, actionCountsByPhase, regimeDiagnostics, specialistIntelStats
  const rejectDoctrine = `
    await ctx.delegate('marshal', 'Pick move', ['attack_front', 'fortify_core'], { tick: ctx.tick });
    return [ctx.act('fortify', { target: 'nonexistent_node_id' })];
  `
  const match = await runMatch(engine, world, {
    codebases: {
      [fid0]: {
        doctrine: rejectDoctrine,
        directives: { marshal: 'If hazard_imminent prioritize fortify; if leader_gap >= 5 prefer attack.' },
        strategy: 'Trigger rejection telemetry',
      },
    },
    seed: 17,
  })
  assert.ok(match.regime && match.regime.id === regimeA.id)
  const tel0 = match.telemetry[fid0]
  assert.ok(tel0.actionsRejected > 0)
  const totalReasonCounts = Object.values(tel0.rejectionReasons).reduce((a, b) => a + b, 0)
  assert.equal(totalReasonCounts, tel0.actionsRejected, 'rejectionReasons counts must sum to actionsRejected')
  assert.ok(tel0.specialistIntelStats.calls > 0)
  assert.ok(tel0.regimeDiagnostics && tel0.regimeDiagnostics.regimeId === regimeA.id)
  assert.ok(tel0.actionCountsByPhase && tel0.actionCountsByPhase.early && tel0.actionCountsByPhase.mid && tel0.actionCountsByPhase.late)

  // Replay export surfaces the new telemetry cleanly
  const replay = exportMatchReplay(match, { worldSpec: world, targetFactionId: fid0 })
  assert.equal(replay.world.regime.id, regimeA.id)
  assert.ok(replay.factions[fid0].rejectionReasons)
  assert.ok(replay.factions[fid0].regimeDiagnostics)
  assert.ok(replay.factions[fid0].specialistIntelStats)
})

test('sweep across all 26 families (52 sampled worlds) completes with zero type or runtime errors', async () => {
  const sampleFirstOfEach = []
  for (const engine of ENGINE_FAMILIES) {
    // Run 2 worlds per family here (52 worlds across all 26 families; full 312 verified by per-family suites)
    for (const w of [engine.WORLDS[0], engine.WORLDS[11]]) {
      const res = await runWorldSwarm(w.id, { seeds: [7] })
      const errs = Object.values(res.matches[0].telemetry).reduce((a, t) => a + t.runtimeErrors.length + t.typeErrors.length, 0)
      assert.equal(errs, 0, `errors in ${w.id}: ${JSON.stringify(res.matches[0].telemetry)}`)
      sampleFirstOfEach.push(w.id)
    }
  }
  assert.equal(sampleFirstOfEach.length, 52)
})

test('counterfactual delegationReliance distinguishes real delegation from dummy unused ctx.delegate calls', async () => {
  const engine = ENGINE_FAMILIES.find((e) => e.FAMILY_ID === 'grand-strategy-hex')
  const world = engine.WORLDS[0]
  const fid = world.factions[0].id
  const dir = mkdtempSync(join(tmpdir(), 'arena-del-reliance-'))
  try {
    // 1. Dummy unused delegation: calls ctx.delegate but ignores result completely!
    writeFileSync(
      join(dir, 'doctrine.ts'),
      `await ctx.delegate('marshal', 'Ignore me', ['attack', 'fortify'], { tick: ctx.tick });\nconst n = ctx.nodes.find((x) => x.owner === ctx.factionId);\nreturn n ? [ctx.act('fortify', { target: n.id })] : [];\n`,
    )
    writeFileSync(join(dir, 'worker_directives.json'), JSON.stringify({ marshal: 'Prioritize attack.' }))
    const dummyRes = await verifyWorkspace({
      worldId: world.id,
      workspaceDir: dir,
      seeds: [11],
      minReward: 0.01,
      requireBeatBaseline: false,
    })
    assert.equal(dummyRes.delegationReliance.checked, true)
    assert.equal(dummyRes.delegationReliance.reliesOnDelegation, false)

    // 2. Real delegation: branches action directly on delegated option!
    writeFileSync(
      join(dir, 'doctrine.ts'),
      `const pick = await ctx.delegate('marshal', 'Pick stance', ['fortify', 'scout'], { tick: ctx.tick });\nconst n = ctx.nodes.find((x) => x.owner === ctx.factionId);\nif (!n) return [];\nreturn pick === 'fortify' ? [ctx.act('fortify', { target: n.id })] : [ctx.act('scout', { target: n.id })];\n`,
    )
    const realRes = await verifyWorkspace({
      worldId: world.id,
      workspaceDir: dir,
      seeds: [11],
      minReward: 0.01,
      requireBeatBaseline: false,
    })
    assert.equal(realRes.delegationReliance.checked, true)
    assert.equal(realRes.delegationReliance.reliesOnDelegation, true)
    assert.ok(realRes.delegationReliance.actionMixL1Delta > 0)
    assert.ok(typeof realRes.relativeMargin === 'number' && realRes.relativeMargin > 0 && realRes.relativeMargin < 1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
