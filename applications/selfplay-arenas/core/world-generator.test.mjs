// Comprehensive test suite for the Generative Infinite World Mutator & Upgraded Swarm Delegation Harness.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ENGINE_FAMILIES, ENGINE_BY_ID } from './registry.mjs'
import {
  MUTATOR_CATALOG,
  MUTATOR_IDS,
  TWIST_IDS,
  enrichWorldWithTinker,
  generateNovelBatch,
  materializeMutatedWorkspace,
  mutateWorldSpec,
} from './world-generator.mjs'
import {
  checkFactionDoctrine,
  evaluateDirective,
  exportMatchReplay,
  runMatch,
  scoreDirectiveQuality,
} from './harness.mjs'

test('mutateWorldSpec produces deterministic, uniquely identified, richly storied worlds without mutating baseWorld', () => {
  const hexEngine = ENGINE_BY_ID.get('grand-strategy-hex')
  const baseWorld = hexEngine.WORLDS[0]
  const baseSnapshot = structuredClone(baseWorld)

  const m1 = mutateWorldSpec(baseWorld, 2026, { intensity: 'medium' })
  const m2 = mutateWorldSpec(baseWorld, 2026, { intensity: 'medium' })
  const m3 = mutateWorldSpec(baseWorld, 9001, { intensity: 'high', twist: 'iron_winter' })

  // Never mutates baseWorld
  assert.deepEqual(baseWorld, baseSnapshot)

  // Exact determinism
  assert.deepEqual(m1, m2)
  assert.equal(m1.id, `gen-${baseWorld.id}-2026`)
  assert.equal(m3.id, `gen-${baseWorld.id}-9001`)
  assert.notEqual(m1.title, baseWorld.title)
  assert.notEqual(m1.story, baseWorld.story)
  assert.notEqual(m1.objective, baseWorld.objective)
  assert.equal(m1.generated, true)
  assert.equal(m1.baseWorldId, baseWorld.id)

  // Intensity controls mutator counts
  const low = mutateWorldSpec(baseWorld, 77, { intensity: 'low' })
  assert.equal(low.mutators.length, 1)
  assert.equal(m1.mutators.length, 2)
  assert.equal(m3.mutators.length, 3)
  assert.ok(m3.mutators.includes('scarcity_wave'))
  assert.ok(m3.mutators.includes('storm_surge'))

  // Every mutator id is valid and in catalog
  for (const id of [...low.mutators, ...m1.mutators, ...m3.mutators]) {
    assert.ok(MUTATOR_CATALOG[id], `Unknown mutator id: ${id}`)
  }

  // Custom narrative twist works seamlessly
  const custom = mutateWorldSpec(baseWorld, 555, {
    intensity: 'medium',
    twist: 'The Obsidian Comet fractured the river bridges at dawn.',
  })
  assert.equal(custom.twist.id, 'custom_twist')
  assert.ok(custom.story.includes('Obsidian Comet'))
  assert.ok(custom.objective.includes('Obsidian Comet'))
})

test('mutateWorldSpec exercises all 6 built-in mutators and preserves asymmetric faction invariants', () => {
  const cyber = ENGINE_BY_ID.get('cyber-grid-wars')
  const dungeon = ENGINE_BY_ID.get('dungeon-lords')

  for (const mutId of MUTATOR_IDS) {
    const mutatedCyber = mutateWorldSpec(cyber.WORLDS[0], 100 + MUTATOR_IDS.indexOf(mutId), {
      intensity: 'medium',
      mutators: [mutId],
      family: 'cyber-grid-wars',
    })
    assert.deepEqual(mutatedCyber.mutators, [mutId])
    for (let i = 0; i < cyber.WORLDS[0].factions.length; i++) {
      const orig = cyber.WORLDS[0].factions[i]
      const mut = mutatedCyber.factions[i]
      assert.equal(mut.id, orig.id)
      assert.equal(mut.side, orig.side)
      assert.equal(mut.role, orig.role)
      if (mut.side === 'blue') assert.ok(['balanced', 'blue_zero_trust'].includes(mut.style))
      if (mut.side === 'red') assert.ok(['red_blitz', 'red_stealth', 'balanced'].includes(mut.style))
    }

    const mutatedDungeon = mutateWorldSpec(dungeon.WORLDS[0], 300 + MUTATOR_IDS.indexOf(mutId), {
      intensity: 'high',
      mutators: [mutId],
      family: 'dungeon-lords',
    })
    for (let i = 0; i < dungeon.WORLDS[0].factions.length; i++) {
      const orig = dungeon.WORLDS[0].factions[i]
      const mut = mutatedDungeon.factions[i]
      assert.equal(mut.id, orig.id)
      assert.equal(mut.role, orig.role)
      if (mut.role === 'overlord') assert.ok(['overlord_attrition', 'balanced'].includes(mut.style))
      if (mut.role === 'guild') assert.ok(['tactical_guild', 'delver_rush', 'balanced'].includes(mut.style))
    }
    if (mutId === 'asym_underdog') {
      assert.ok(mutatedDungeon.asymmetry?.favoredId)
      assert.ok(mutatedDungeon.asymmetry?.underdogId)
      assert.notEqual(mutatedDungeon.asymmetry.favoredId, mutatedDungeon.asymmetry.underdogId)
    }
  }
})

test('generateNovelBatch evenly stratifies 60 & 100 unique worlds across all 10 engine families deterministically', () => {
  const batch60A = generateNovelBatch(ENGINE_FAMILIES, 60, 4242)
  const batch60B = generateNovelBatch(ENGINE_FAMILIES, 60, 4242)
  assert.equal(batch60A.length, 60)

  // Deterministic IDs, mutators, and world specs
  assert.deepEqual(
    batch60A.map((x) => x.world),
    batch60B.map((x) => x.world),
  )

  // Exact stratification across all registered engine families (max spread <= 1)
  const counts60 = new Map()
  const ids60 = new Set()
  for (const item of batch60A) {
    counts60.set(item.family, (counts60.get(item.family) || 0) + 1)
    assert.ok(!ids60.has(item.world.id), `Duplicate generated world id: ${item.world.id}`)
    assert.ok(item.world.id.startsWith(`gen-${item.baseWorldId}-`))
    assert.ok(item.world.maxTicks >= 12)
    assert.ok(item.mutators.length >= 1)
    assert.ok(TWIST_IDS.includes(item.twist.id))
    ids60.add(item.world.id)
  }
  const nFam = ENGINE_FAMILIES.length
  const minPerFam = Math.floor(60 / nFam)
  const maxPerFam = Math.ceil(60 / nFam)
  assert.equal(counts60.size, nFam)
  for (const [fam, count] of counts60.entries()) {
    assert.ok(
      count >= minPerFam && count <= maxPerFam,
      `Expected ${minPerFam}..${maxPerFam} worlds for family ${fam}, got ${count}`,
    )
  }

  // 100-world batch also has 100 unique IDs evenly stratified
  const batch100 = generateNovelBatch(ENGINE_FAMILIES, 100, 9999)
  assert.equal(batch100.length, 100)
  assert.equal(new Set(batch100.map((x) => x.world.id)).size, 100)
})

test('generated novel worlds across ALL 26 engine families run cleanly through runMatch with 0 errors', async () => {
  // Generate 1 novel world per registered engine family across all 26 engine families
  const batch = generateNovelBatch(ENGINE_FAMILIES, ENGINE_FAMILIES.length, 7331)
  assert.equal(batch.length, ENGINE_FAMILIES.length)

  const coveredFamilies = new Set()
  for (const item of batch) {
    const res = await runMatch(item.engine, item.world, { seed: item.seed })
    coveredFamilies.add(item.family)

    assert.equal(res.worldId, item.world.id)
    assert.equal(res.family, item.family)
    assert.ok(res.ticksPlayed > 0 && res.ticksPlayed <= item.world.maxTicks)
    assert.equal(res.standings.length, item.world.factions.length)
    assert.ok(res.winnerId, `${item.world.id} must have a winnerId`)

    for (const f of item.world.factions) {
      const tel = res.telemetry[f.id]
      assert.deepEqual(tel.typeErrors, [], `${item.world.id}/${f.id} had type errors: ${tel.typeErrors.join('; ')}`)
      assert.deepEqual(
        tel.runtimeErrors,
        [],
        `${item.world.id}/${f.id} had runtime errors: ${tel.runtimeErrors.join('; ')}`,
      )
      assert.ok(tel.workerStats, `${item.world.id}/${f.id} missing workerStats`)
      assert.equal(tel.workerStats.totalDelegations, tel.delegations)
    }
  }
  assert.equal(coveredFamilies.size, ENGINE_FAMILIES.length)
})

test('enrichWorldWithTinker applies Tinker JSON lore safely and falls back gracefully on errors', async () => {
  const hex = ENGINE_BY_ID.get('grand-strategy-hex')
  const mutated = mutateWorldSpec(hex.WORLDS[0], 314, { intensity: 'medium', family: 'grand-strategy-hex' })
  const f0 = mutated.factions[0].id
  const f1 = mutated.factions[1].id

  const mockTier = {
    model: 'tinker-fast-mock',
    runtime: {
      async run() {
        return {
          title: 'Crown of Broken Lanterns',
          story: 'Three war-weary banners converge on the flooded Solspire approaches while winter gales tear apart supply bridges.',
          objectiveHook: 'Seize the high bridge before rival envoys lock the northern coalition.',
          rivalries: [{ from: f0, to: f1, reason: 'An unpaid siege debt from the previous winter.' }],
          factionLore: [{ id: f0, backstory: 'Heirs to the ruined imperial mint who fight to restore continental coinage.' }],
        }
      },
    },
  }

  const enriched = await enrichWorldWithTinker(mutated, mockTier)
  assert.equal(enriched.enrichment.source, 'tinker')
  assert.equal(enriched.enrichment.model, 'tinker-fast-mock')
  assert.equal(enriched.title, 'Crown of Broken Lanterns')
  assert.ok(enriched.story.includes('Solspire'))
  assert.ok(enriched.objective.includes('high bridge'))
  assert.equal(enriched.rivalries.length, 1)
  assert.equal(enriched.factions[0].backstory.includes('imperial mint'), true)
  // Mechanical fields are strictly preserved
  assert.equal(enriched.id, mutated.id)
  assert.equal(enriched.maxTicks, mutated.maxTicks)
  assert.deepEqual(enriched.mutators, mutated.mutators)
  assert.deepEqual(
    enriched.factions.map((f) => ({ id: f.id, style: f.style })),
    mutated.factions.map((f) => ({ id: f.id, style: f.style })),
  )

  // Graceful fallback on failure/timeout
  const failingTier = {
    model: 'tinker-down',
    runtime: {
      async run() {
        throw new Error('503 proxy busy')
      },
    },
  }
  const fallbackWorld = await enrichWorldWithTinker(mutated, failingTier)
  assert.equal(fallbackWorld.enrichment.source, 'fallback')
  assert.ok(fallbackWorld.enrichment.reason.includes('503'))
  assert.ok(fallbackWorld.rivalries.length >= 1)
  assert.equal(fallbackWorld.id, mutated.id)
})

test('directive quality scoring rewards crisp prioritize/avoid rules and penalizes bloated >360 char directives', () => {
  const crisp = 'Always prioritize fortified capitals and supplied flanks. Prefer capture over attrition. Avoid reckless charges and never split armies.'
  const vague = 'Play well and try to do good things when the opportunity arises on the map.'
  const bloated =
    'Always prioritize fortified capitals and avoid reckless charges. ' +
    'This extra commentary rambles endlessly across irrelevant lore and redundant caveats '.repeat(8)

  const crispEval = evaluateDirective(crisp)
  const vagueEval = evaluateDirective(vague)
  const bloatedEval = evaluateDirective(bloated)
  const emptyEval = evaluateDirective('')

  assert.equal(emptyEval.score, 0)
  assert.equal(crispEval.bloated, false)
  assert.ok(crispEval.priorityRules >= 2)
  assert.ok(crispEval.avoidRules >= 2)
  assert.ok(crispEval.score >= 0.9, `expected crisp score >= 0.9, got ${crispEval.score}`)
  assert.ok(crispEval.score > vagueEval.score, `crisp (${crispEval.score}) should beat vague (${vagueEval.score})`)
  assert.equal(bloatedEval.bloated, true)
  assert.ok(bloatedEval.chars > 360)
  assert.ok(crispEval.score > bloatedEval.score + 0.2, `crisp (${crispEval.score}) should strongly beat bloated (${bloatedEval.score})`)
  assert.equal(scoreDirectiveQuality(crisp), crispEval.score)
})

test('ctx.teamNotes scratchpad persists across ticks and workerStats telemetry tracks role metrics accurately', async () => {
  const hex = ENGINE_BY_ID.get('grand-strategy-hex')
  const world = mutateWorldSpec(hex.WORLDS[0], 808, { intensity: 'low', family: 'grand-strategy-hex' })
  const f0 = world.factions[0].id
  const f1 = world.factions[1].id

  const customDoctrine = `
    const seen = Number(ctx.teamNotes?.ticksLogged || 0);
    ctx.note('ticksLogged', seen + 1);
    ctx.teamNotes.lastTick = ctx.tick;
    const stance = await ctx.delegate('marshal', 'Pick opening stance', ['fortify', 'advance', 'hold'], { tick: ctx.tick });
    ctx.teamNotes.lastStance = stance;
    const eco = await ctx.delegate('quartermaster', 'Pick economy priority', ['gold', 'supply'], { res: ctx.resources });
    ctx.note('lastEco', eco);
    const cap = ctx.nodes.find((n) => n.owner === ctx.factionId);
    return cap ? [ctx.act('fortify', { target: cap.id })] : [];
  `
  const typeErrs = checkFactionDoctrine(customDoctrine)
  assert.deepEqual(typeErrs, [], `Doctrine using ctx.teamNotes should typecheck cleanly: ${typeErrs.join('; ')}`)

  const crispDirectives = {
    marshal: 'Always prioritize fortify early. Prefer hold on flanks. Avoid reckless advance.',
    quartermaster: 'Prioritize supply lines first. Avoid gold hoarding.',
  }
  const bloatedDirectives = {
    marshal:
      'Think carefully about everything on the board before doing anything at all. '.repeat(9) +
      'Maybe fortify or advance depending on feelings.',
    quartermaster: 'Consider every possible economic theory ever written in detail. '.repeat(8),
  }

  const res = await runMatch(hex, world, {
    seed: 123,
    codebases: {
      [f0]: { doctrine: customDoctrine, directives: crispDirectives, strategy: 'crisp' },
      [f1]: { doctrine: customDoctrine, directives: bloatedDirectives, strategy: 'bloated' },
    },
  })

  const tel0 = res.telemetry[f0]
  const tel1 = res.telemetry[f1]
  assert.deepEqual(tel0.runtimeErrors, [])
  assert.deepEqual(tel1.runtimeErrors, [])

  // Team scratchpad persisted every tick + recorded specialist reports
  assert.equal(tel0.teamNotes.ticksLogged, res.ticksPlayed)
  assert.equal(tel0.teamNotes.lastTick, res.ticksPlayed - 1)
  assert.ok(['fortify', 'advance', 'hold'].includes(tel0.teamNotes.lastStance))
  assert.ok(['gold', 'supply'].includes(tel0.teamNotes.lastEco))
  assert.ok(tel0.teamNotes._specialists?.marshal)
  assert.ok(tel0.teamNotes._specialists?.quartermaster)

  // Worker telemetry checks
  assert.equal(tel0.workerStats.totalDelegations, res.ticksPlayed * 2)
  assert.equal(tel0.workerStats.byRole.marshal.count, res.ticksPlayed)
  assert.equal(tel0.workerStats.byRole.quartermaster.count, res.ticksPlayed)
  assert.ok(tel0.workerStats.avgConfidence > 0 && tel0.workerStats.avgConfidence <= 1)
  assert.ok(
    tel0.workerStats.directiveEfficiency > tel1.workerStats.directiveEfficiency + 0.3,
    `Crisp directiveEfficiency (${tel0.workerStats.directiveEfficiency}) should far exceed bloated (${tel1.workerStats.directiveEfficiency})`,
  )
  assert.equal(tel0.workerStats.byRole.marshal.bloated, false)
  assert.equal(tel1.workerStats.byRole.marshal.bloated, true)
})

test('concurrentPlanning preserves bit-for-bit determinism and workerMode=tinker handles timeouts gracefully', async () => {
  const markets = ENGINE_BY_ID.get('guild-markets')
  const world = mutateWorldSpec(markets.WORLDS[0], 512, { intensity: 'medium', family: 'guild-markets' })

  const seq = await runMatch(markets, world, { seed: 77, concurrentPlanning: false })
  const conc = await runMatch(markets, world, { seed: 77, concurrentPlanning: true })
  assert.deepEqual(seq.standings, conc.standings)
  assert.equal(seq.winnerId, conc.winnerId)
  assert.equal(seq.ticksPlayed, conc.ticksPlayed)
  assert.deepEqual(seq.telemetry, conc.telemetry)

  // Mock Tinker tier that stalls on every 3rd call to verify graceful per-call timeout fallback
  let callNum = 0
  const flakyTinkerTier = {
    scored: true,
    runtime: {
      async run(thunk) {
        callNum++
        if (callNum % 3 === 0) {
          // Exceed workerTimeoutMs cleanly (timer is short so test finishes quickly)
          await new Promise((r) => setTimeout(r, 120))
        }
        return {
          value: 'hold',
          probabilities: { hold: 0.88 },
        }
      },
      async decide(_fn, ..._args) {
        return { value: 'hold', probabilities: { hold: 0.88 } }
      },
    },
  }

  // Use a short mutated world (maxTicks=12) with a doctrine that delegates with option 'hold' available
  const quickWorld = { ...world, maxTicks: 12 }
  const simpleDoc = `
    const choice = await ctx.delegate('trader', 'Pick stance', ['hold', 'buy'], { tick: ctx.tick });
    ctx.note('lastChoice', choice);
    return [];
  `
  const codebases = Object.fromEntries(
    quickWorld.factions.map((f) => [
      f.id,
      {
        doctrine: simpleDoc,
        directives: { trader: 'Prioritize hold in volatile weeks. Avoid reckless buy.' },
        strategy: 'test',
      },
    ]),
  )

  const tinkerRes = await runMatch(markets, quickWorld, {
    seed: 91,
    codebases,
    workerMode: 'tinker',
    workerTier: flakyTinkerTier,
    workerTimeoutMs: 35,
    maxDelegationsPerTick: 2,
    concurrentPlanning: true,
  })

  assert.equal(tinkerRes.ticksPlayed, 12)
  let totalTimeouts = 0
  let totalFallbacks = 0
  for (const f of quickWorld.factions) {
    const tel = tinkerRes.telemetry[f.id]
    assert.deepEqual(tel.runtimeErrors, [], `Tinker timeouts should not produce doctrine runtimeErrors: ${tel.runtimeErrors.join('; ')}`)
    assert.equal(tel.workerStats.totalDelegations, 12)
    totalTimeouts += tel.workerStats.timeouts
    totalFallbacks += tel.workerStats.fallbacks
  }
  assert.ok(totalTimeouts > 0, `Expected at least one Tinker timeout fallback, got ${totalTimeouts}`)
  assert.equal(totalFallbacks, totalTimeouts)
})

test('exportMatchReplay produces compact JSON summary with actionable diagnostics for natlang evolve', async () => {
  const hex = ENGINE_BY_ID.get('grand-strategy-hex')
  const world = mutateWorldSpec(hex.WORLDS[1], 606, { intensity: 'high', twist: 'shattered_truce', family: 'grand-strategy-hex' })
  const f0 = world.factions[0].id
  const base0 = hex.baselineCodebase(world, f0, 'balanced')
  const bloatedDirectives = Object.fromEntries(
    Object.entries(base0.directives).map(([k, v]) => [k, `${v} ${'Extra noisy boilerplate text '.repeat(16)}`]),
  )

  const matchRes = await runMatch(hex, world, {
    seed: 42,
    codebases: {
      [f0]: { ...base0, directives: bloatedDirectives },
    },
  })

  const replay = exportMatchReplay(matchRes, { worldSpec: world, targetFactionId: f0, maxEvents: 10 })
  assert.equal(replay.schema, 'natlang.selfplay-replay/v1')
  assert.equal(replay.world.id, world.id)
  assert.equal(replay.world.family, 'grand-strategy-hex')
  assert.equal(replay.world.title, world.title)
  assert.deepEqual(replay.world.mutators, world.mutators)
  assert.equal(replay.world.twist, 'shattered_truce')
  assert.equal(replay.standings.length, world.factions.length)
  assert.equal(replay.standings[0].gapToWinner, 0)
  assert.ok(replay.keyEvents.length <= 10)
  assert.ok(replay.factions[f0].workerStats.totalDelegations > 0)
  assert.ok(
    replay.diagnostics.some((d) => d.includes('>360 char') || d.includes('directiveEfficiency')),
    `Expected replay diagnostics to flag bloated directives: ${JSON.stringify(replay.diagnostics)}`,
  )

  // Verify clean JSON round-trip & compact size suitable for LLM context
  const encoded = JSON.stringify(replay)
  assert.ok(encoded.length < 16000, `Replay should stay compact (<16KB), got ${encoded.length} bytes`)
  assert.deepEqual(JSON.parse(encoded), replay)
})

test('materializeMutatedWorkspace writes API_REFERENCE.md, types.d.ts, BRIEF.md, and starter codebase', () => {
  const engine = ENGINE_BY_ID.get('rail-barons')
  const mutated = mutateWorldSpec(engine.WORLDS[0], 4242, { intensity: 'medium', family: 'rail-barons' })
  const dir = mkdtempSync(join(tmpdir(), 'arena-mut-ws-'))
  try {
    const out = materializeMutatedWorkspace(engine, mutated, dir)
    assert.deepEqual(out.files, [
      'BRIEF.md',
      'API_REFERENCE.md',
      'types.d.ts',
      'doctrine.ts',
      'worker_directives.json',
      'strategy.md',
    ])
    for (const f of out.files) {
      assert.ok(existsSync(join(dir, f)), `Missing materialized file ${f}`)
    }
    const apiMd = readFileSync(join(dir, 'API_REFERENCE.md'), 'utf8')
    assert.ok(apiMd.includes('ctx.resources'))
    assert.ok(apiMd.includes('ctx.lib.phase'))
    assert.ok(apiMd.includes('--inspect-obs'))
    assert.ok(!/QuickJS/i.test(apiMd))
    const dts = readFileSync(join(dir, 'types.d.ts'), 'utf8')
    assert.match(dts, /\btype ActionType\s*=/)
    assert.match(dts, /\binterface FactionCtx\b/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
