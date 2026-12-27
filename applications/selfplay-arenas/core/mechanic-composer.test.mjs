import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'
import { hashString, makeRng, validateEngineFamily } from './contract.mjs'
import { checkFactionDoctrine, simulateWeakWorker } from './harness.mjs'
import {
  AXIS_KEYS,
  MECHANIC_AXES,
  auditComposedEngine,
  composeEngine,
  listMechanicCombinations,
  materializeComposedBatch,
  sampleNovelRecipes,
} from './mechanic-composer.mjs'

/**
 * Raw unguarded simulation runner used ONLY for the cross-recipe transplant test
 * (executes a foreign doctrine directly without falling back to the target engine's baseline).
 */
async function runTransplantMatch(targetEngine, worldSpec, codebasesByFaction, seed = 17) {
  const state = targetEngine.createWorld(worldSpec, seed)
  const factionIds = worldSpec.factions.map((f) => f.id)
  const fStates = Object.fromEntries(factionIds.map((id) => [id, {}]))
  const runners = {}

  for (const fid of factionIds) {
    const cb = codebasesByFaction[fid]
    const out = ts.transpileModule(`async function planTurn(ctx) {\n${cb.doctrine}\n}\nplanTurn`, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
    })
    const vmCtx = vm.createContext({ console: { log() {}, warn() {}, error() {} } })
    const fn = new vm.Script(`"use strict";\n${out.outputText}`).runInContext(vmCtx, { timeout: 250 })
    runners[fid] = { fn, directives: cb.directives || {} }
  }

  for (let t = 0; t < worldSpec.maxTicks; t++) {
    const planned = new Map()
    for (const fid of factionIds) {
      const obs = targetEngine.observeFaction(state, fid)
      const r = runners[fid]
      const ctx = {
        ...JSON.parse(JSON.stringify(obs)),
        worldId: worldSpec.id,
        family: targetEngine.FAMILY_ID,
        factionId: fid,
        directives: r.directives,
        state: fStates[fid],
        act(type, params = {}) {
          return { type: String(type), ...(params && typeof params === 'object' ? params : {}) }
        },
        send(toFactionId, text, kind = 'diplomacy') {
          return { type: 'message', target: String(toFactionId), message: String(text), meta: { kind } }
        },
        async delegate(role, question, options, evidence) {
          const sim = simulateWeakWorker({
            role,
            directive: r.directives[role] || '',
            question,
            options,
            evidence,
            seed: seed + t * 97 + hashString(fid),
          })
          return sim.option
        },
      }
      try {
        const res = await r.fn(ctx)
        fStates[fid] = ctx.state
        planned.set(fid, Array.isArray(res) ? res : res ? [res] : [])
      } catch {
        planned.set(fid, [])
      }
    }
    for (const fid of factionIds) {
      targetEngine.applyFactionActions(state, fid, planned.get(fid) || [])
    }
    const stepped = targetEngine.stepWorld(state)
    if (stepped.done) break
  }

  return targetEngine.scoreWorld(state)
}

test('combinatorial space has exactly 1,024 distinct recipes and Latin-balanced sampling', () => {
  assert.equal(AXIS_KEYS.topology.length, 4)
  assert.equal(AXIS_KEYS.infoRegime.length, 4)
  assert.equal(AXIS_KEYS.interaction.length, 4)
  assert.equal(AXIS_KEYS.dynamics.length, 4)
  assert.equal(AXIS_KEYS.victoryRule.length, 4)
  assert.equal(Object.keys(MECHANIC_AXES).length, 5)

  const all = listMechanicCombinations()
  assert.equal(all.length, 1024)
  const uniqueIds = new Set(all.map((r) => r.recipeId))
  assert.equal(uniqueIds.size, 1024)

  // Sample 8 maximally diverse recipes: EVERY value of all 5 axes must appear EXACTLY twice!
  const sample8 = sampleNovelRecipes({ count: 8, seed: 42 })
  assert.equal(sample8.length, 8)
  assert.equal(new Set(sample8.map((r) => r.recipeId)).size, 8)

  for (const axis of ['topology', 'infoRegime', 'interaction', 'dynamics', 'victoryRule']) {
    const counts = {}
    for (const r of sample8) counts[r[axis]] = (counts[r[axis]] || 0) + 1
    assert.equal(Object.keys(counts).length, 4, `All 4 values of ${axis} must be covered`)
    for (const [val, cnt] of Object.entries(counts)) {
      assert.equal(cnt, 2, `Expected ${axis}=${val} to appear exactly 2 times in sample(8), got ${cnt}`)
    }
  }

  // Determinism & exclusion check
  const repeat = sampleNovelRecipes({ count: 8, seed: 42 })
  assert.deepEqual(
    repeat.map((r) => r.recipeId),
    sample8.map((r) => r.recipeId),
  )

  const next8 = sampleNovelRecipes({
    count: 8,
    seed: 42,
    excludeRecipeIds: sample8.map((r) => r.recipeId),
  })
  assert.equal(next8.length, 8)
  const firstSet = new Set(sample8.map((r) => r.recipeId))
  for (const r of next8) {
    assert.equal(firstSet.has(r.recipeId), false, `Excluded recipe leaked: ${r.recipeId}`)
  }
})

test('compose and audit 8 maximally diverse procedural engines covering every axis value twice', async () => {
  const recipes = sampleNovelRecipes({ count: 8, seed: 101 })
  const engines = recipes.map((r) => composeEngine(r, { worldsCount: 12, seed: 101 }))

  const actionSignatures = new Set()
  const schemaSignatures = new Set()

  for (const engine of engines) {
    // 1. Contract validation
    const contractErrors = validateEngineFamily(engine)
    assert.deepEqual(contractErrors, [], `Contract validation failed for ${engine.FAMILY_ID}: ${contractErrors.join('; ')}`)
    assert.equal(engine.WORLDS.length, 12)
    assert.equal(engine.WORLDS.filter((w) => w.split === 'train').length, 10)
    assert.equal(engine.WORLDS.filter((w) => w.split === 'sanity').length, 1)
    assert.equal(engine.WORLDS.filter((w) => w.split === 'holdout').length, 1)

    // 2. Full automated audit gate
    const audit = await auditComposedEngine(engine, { seeds: [11, 29] })
    assert.equal(
      audit.ok,
      true,
      `Audit failed for ${engine.recipe.recipeId}: ${audit.errors.join(' | ')} (weak=${audit.weakAvgScore}, bal=${audit.balancedAvgScore}, adap=${audit.adaptiveAvgScore})`,
    )
    assert.ok(audit.strongAvgScore > audit.weakAvgScore, `Expected strong > weak for ${engine.recipe.recipeId}`)
    assert.ok(audit.balancedAvgScore > audit.weakAvgScore, `Expected balanced > weak for ${engine.recipe.recipeId}`)
    assert.ok(audit.adaptiveAvgScore > audit.weakAvgScore, `Expected adaptive > weak for ${engine.recipe.recipeId}`)
    assert.ok(audit.lift > 0, `Expected positive lift for ${engine.recipe.recipeId}, got ${audit.lift}`)
    assert.ok(audit.totalDelegations > 0, `Expected active delegations for ${engine.recipe.recipeId}`)

    actionSignatures.add([...audit.legalActions].sort().join(','))
    schemaSignatures.add(`${audit.resourceKeys.join(',')}::${audit.observationExtraKeys.join(',')}`)
  }

  // All 8 distinct recipes must yield genuinely distinct action sets & observation schemas
  assert.equal(actionSignatures.size, 8, 'All 8 diverse recipes must have distinct legal action sets')
  assert.equal(schemaSignatures.size, 8, 'All 8 diverse recipes must have distinct observation schemas')
})

test('axis mechanics implement real physics and failure modes (not cosmetic multipliers)', () => {
  // 1. LMSR Order-Book Market price impact + cash/inventory accounting
  const mktEngine = composeEngine({
    topology: 'order_book_market',
    infoRegime: 'noisy_private_signals',
    interaction: 'sealed_bid_auctions',
    dynamics: 'logistic_scarcity',
    victoryRule: 'sharpe_wealth',
  })
  const mState = mktEngine.createWorld(mktEngine.WORLDS[0], 7)
  const pBefore = mState.nodes[0].price
  const capBefore = mState.factions.vanguard.resources.capital
  const buyRes = mktEngine.applyFactionActions(mState, 'vanguard', [{ type: 'buy_asset', target: 'n0', amount: 2 }])
  assert.equal(buyRes.applied, 1)
  assert.ok(mState.nodes[0].price > pBefore, 'LMSR buy_asset must increase market price for all factions')
  assert.ok(mState.factions.vanguard.resources.capital < capBefore, 'LMSR buy_asset must deduct real cash cost')
  assert.equal(mState.factions.vanguard.holdings.n0, 2)

  // Signal probing shrinks Gaussian stdErr strictly as 1/sqrt(k)
  const obsPreProbe = mktEngine.observeFaction(mState, 'vanguard')
  const errBefore = obsPreProbe.nodes[0].signalStdErr
  mktEngine.applyFactionActions(mState, 'vanguard', [{ type: 'probe_signal', target: 'n0' }])
  const obsPostProbe = mktEngine.observeFaction(mState, 'vanguard')
  assert.ok(obsPostProbe.nodes[0].signalStdErr < errBefore, 'probe_signal must reduce signalStdErr')

  // Sell lowers LMSR price
  const pAfterBuy = mState.nodes[0].price
  mktEngine.applyFactionActions(mState, 'vanguard', [{ type: 'sell_asset', target: 'n0', amount: 2 }])
  assert.ok(mState.nodes[0].price < pAfterBuy, 'LMSR sell_asset must reduce market price')

  // 2. Causal DAG Pearl do()-intervention propagates downstream causally
  const dagEngine = composeEngine({
    topology: 'causal_dag',
    infoRegime: 'fog_of_war',
    interaction: 'public_goods_threshold',
    dynamics: 'cascade_contagion',
    victoryRule: 'exact_law_deduction',
  })
  const dState = dagEngine.createWorld(dagEngine.WORLDS[0], 13)
  const sinkBefore = dState.nodes.find((n) => n.id === 'n6').activation
  // Fog of war masks distant unscouted nodes initially
  const dObs0 = dagEngine.observeFaction(dState, 'vanguard')
  assert.ok(dObs0.nodes.some((n) => n.visible === false && n.observedValue === null), 'Fog of war must mask unseen nodes')
  // Intervene on root n0 -> cascades to n3/n5 -> n6/n7/n8
  dagEngine.applyFactionActions(dState, 'vanguard', [{ type: 'intervene_node', target: 'n0', amount: 6 }])
  const sinkAfter = dState.nodes.find((n) => n.id === 'n6').activation
  assert.ok(sinkAfter > sinkBefore, 'Pearl do()-intervention on root n0 must causally increase downstream sink n6')
  assert.ok(Object.keys(dState.factions.vanguard.causalDeltas).length >= 2, 'Causal intervention must record downstream deltas')

  // Public goods collapse when no one contributes
  for (let k = 0; k < 3; k++) dagEngine.stepWorld(dState)
  assert.ok(dState.publicGoods.collapseCount >= 1, 'Underfunded public goods pool must trigger systemic collapse')

  // Contagion erupts and contain_spread immunizes node
  const infectedNode = dState.nodes.find((n) => n.contagionState === 'I')
  assert.ok(infectedNode, 'Cascade contagion must erupt across ticks')
  dagEngine.applyFactionActions(dState, 'vanguard', [{ type: 'contain_spread', target: infectedNode.id }])
  assert.equal(infectedNode.contagionState, 'R', 'contain_spread must transition infected node to immune R state')

  // Exact law deduction penalizes false hypothesis & rewards accurate claim
  const penBefore = dState.factions.vanguard.penaltyScore
  const wrongElem = ['alpha', 'beta', 'gamma', 'delta'].find((e) => e !== dState.hiddenLaw.dominantElement)
  dagEngine.applyFactionActions(dState, 'vanguard', [
    { type: 'submit_hypothesis', item: wrongElem, amount: 999, meta: { dominantElement: wrongElem, growthTier: 'wrong', meanEstimate: 999 } },
  ])
  assert.ok(dState.factions.vanguard.penaltyScore > penBefore, 'Inaccurate hypothesis must incur falsification penalty')

  const vicBefore = dState.factions.vanguard.victoryScore
  dagEngine.applyFactionActions(dState, 'vanguard', [
    {
      type: 'submit_hypothesis',
      item: dState.hiddenLaw.dominantElement,
      amount: dState.hiddenLaw.trueMeanYield,
      meta: {
        dominantElement: dState.hiddenLaw.dominantElement,
        growthTier: dState.hiddenLaw.growthTier,
        meanEstimate: dState.hiddenLaw.trueMeanYield,
      },
    },
  ])
  assert.ok(dState.factions.vanguard.victoryScore > vicBefore, 'Accurate hypothesis must award deduction score')

  // 3. Spatial Graph adjacency enforcement + Byzantine slashing + Logistic collapse
  const sgEngine = composeEngine({
    topology: 'spatial_graph',
    infoRegime: 'byzantine_contradictions',
    interaction: 'sabotage_counterintel',
    dynamics: 'logistic_scarcity',
    victoryRule: 'majority_control',
  })
  const sgState = sgEngine.createWorld(sgEngine.WORLDS[0], 23)
  // Reject non-adjacent jump (n0 is not adjacent to n5)
  const badMove = sgEngine.applyFactionActions(sgState, 'vanguard', [{ type: 'move_force', actorId: 'vanguard_u1', target: 'n5' }])
  assert.equal(badMove.rejected, 1)
  assert.ok(badMove.rejectionReasons.move_not_adjacent >= 1, 'Non-adjacent spatial_graph move must be rejected')

  // Byzantine liar node causes real slashing if harvested unverified
  const liarNode = sgState.nodes.find((n) => n.isByzantine)
  assert.ok(liarNode, 'Byzantine regime must seed hidden liar nodes')
  liarNode.owner = 'vanguard'
  const slashBefore = sgState.factions.vanguard.slashingIncidents
  sgEngine.applyFactionActions(sgState, 'vanguard', [{ type: 'harvest_region', target: liarNode.id }])
  assert.equal(sgState.factions.vanguard.slashingIncidents, slashBefore + 1, 'Blind action on liar must trigger slashing')
  // cross_verify exposes liar
  sgEngine.applyFactionActions(sgState, 'vanguard', [{ type: 'cross_verify', target: liarNode.id }])
  assert.equal(sgState.factions.vanguard.verifiedNodes[liarNode.id], 'byzantine')

  // Logistic scarcity: over-harvesting honest node permanently collapses it to stock = 0
  const honestNode = sgState.nodes.find((n) => !n.isByzantine && n.owner === 'vanguard')
  honestNode.stock = 20
  sgEngine.applyFactionActions(sgState, 'vanguard', [{ type: 'harvest_region', target: honestNode.id }])
  assert.equal(honestNode.collapsed, true, 'Over-harvesting below threshold must collapse stock permanently')
  assert.equal(honestNode.stock, 0)

  // Sabotage vs defensive ward triggers real counter-intel blowback
  const rivalNode = sgState.nodes.find((n) => n.owner === 'meridian')
  sgEngine.applyFactionActions(sgState, 'meridian', [{ type: 'ward_node', target: rivalNode.id }])
  const blowbacksBefore = sgState.factions.vanguard.blowbacksSuffered
  const caughtBefore = sgState.factions.meridian.attackersCaught
  sgEngine.applyFactionActions(sgState, 'vanguard', [{ type: 'sabotage_node', target: rivalNode.id }])
  assert.equal(sgState.factions.vanguard.blowbacksSuffered, blowbacksBefore + 1, 'Sabotaging warded node must cause blowback')
  assert.equal(sgState.factions.meridian.attackersCaught, caughtBefore + 1, 'Defender ward must catch saboteur')

  // 4. Social Coalition Ring + Hidden Rival Intents + Binding Treaties + Reaction Synergies + Coalition Survival
  const ringEngine = composeEngine({
    topology: 'social_coalition_ring',
    infoRegime: 'hidden_rival_intents',
    interaction: 'binding_treaties',
    dynamics: 'hidden_reaction_synergies',
    victoryRule: 'coalition_survival',
  })
  const rState = ringEngine.createWorld(ringEngine.WORLDS[0], 55)
  // Tracking rival 2x reveals secret target node
  ringEngine.applyFactionActions(rState, 'vanguard', [{ type: 'track_rival', target: 'meridian' }])
  ringEngine.applyFactionActions(rState, 'vanguard', [{ type: 'track_rival', target: 'meridian' }])
  const rObs = ringEngine.observeFaction(rState, 'vanguard')
  assert.ok(rObs.extra.rivalIntents.revealedTargets.meridian, 'Tracking rival twice must reveal secretTargetNodeId')

  // Binding treaties: propose -> accept -> defect -> audit_pact slashes escrow!
  ringEngine.applyFactionActions(rState, 'vanguard', [{ type: 'propose_pact', target: 'meridian' }])
  ringEngine.applyFactionActions(rState, 'meridian', [{ type: 'accept_pact', target: 'vanguard' }])
  assert.equal(rState.treaties.active.length, 1, 'Accepting pact must activate bilateral escrow treaty')
  ringEngine.applyFactionActions(rState, 'meridian', [{ type: 'defect_pact', target: 'vanguard' }])
  const merEscrowBeforeAudit = rState.factions.meridian.escrowLocked
  const merPenBeforeAudit = rState.factions.meridian.penaltyScore
  ringEngine.applyFactionActions(rState, 'vanguard', [{ type: 'audit_pact', target: 'meridian' }])
  assert.ok(rState.factions.meridian.escrowLocked < merEscrowBeforeAudit, 'audit_pact must slash defector escrow')
  assert.ok(rState.factions.meridian.penaltyScore > merPenBeforeAudit, 'audit_pact must penalize defector')

  // Hidden reaction synergies: catalyzing a hidden element pair triggers discovery & burst
  const [e1, e2] = rState.hiddenSynergyPairs[0].split('+')
  const n1 = rState.nodes.find((n) => n.element === e1)
  const n2 = rState.nodes.find((n) => n.element === e2 && n.id !== n1.id)
  const rxnBefore = rState.factions.vanguard.dynamicsScore
  ringEngine.applyFactionActions(rState, 'vanguard', [{ type: 'catalyze_pair', from: n1.id, to: n2.id }])
  assert.equal(rState.factions.vanguard.discoveredPairs.length, 1, 'Matching hidden pair must be discovered')
  assert.ok(rState.factions.vanguard.dynamicsScore > rxnBefore + 10, 'Catalyzing hidden pair must trigger nonlinear burst')

  // 5. Sealed-Bid Auction Winner's Curse + Regime Shock Inversion Hazard + Majority Control Cliff
  const aucEngine = composeEngine({
    topology: 'spatial_graph',
    infoRegime: 'fog_of_war',
    interaction: 'sealed_bid_auctions',
    dynamics: 'regime_shock_cycles',
    victoryRule: 'majority_control',
  })
  const aState = aucEngine.createWorld(aucEngine.WORLDS[0], 71)
  // Overbid well above trueLotValue on cycle 1 (first-price) -> triggers winner's curse!
  aState.factions.vanguard.resources.capital = 120
  const overbid = Math.ceil(aState.auction.trueLotValue + 25)
  aucEngine.applyFactionActions(aState, 'vanguard', [{ type: 'submit_bid', target: aState.auction.lotNodeId, amount: overbid }])
  const penPreAuc = aState.factions.vanguard.penaltyScore
  aucEngine.stepWorld(aState)
  assert.ok(aState.factions.vanguard.penaltyScore > penPreAuc, 'Overbidding above trueLotValue must trigger winner-curse penalty')

  // Regime shock inversion hazard damages unaligned faction acting on highYield node
  aState.shock.currentRegime = 'inversion'
  aState.factions.vanguard.posture = 'boom'
  const highNode = aState.nodes.find((n) => n.highYield)
  highNode.owner = 'vanguard'
  const penPreShock = aState.factions.vanguard.penaltyScore
  aucEngine.applyFactionActions(aState, 'vanguard', [{ type: 'harvest_region', target: highNode.id }])
  assert.ok(aState.factions.vanguard.penaltyScore > penPreShock, 'Unaligned action on inverted highYield node must incur shock hazard')

  // Majority control cliff (>50% owned) unlocks superlinear +85 cliff bonus
  const scoreBeforeMaj = aucEngine.scoreWorld(aState).standings.find((s) => s.factionId === 'vanguard').score
  for (let i = 0; i < 6; i++) aState.nodes[i].owner = 'vanguard'
  const scoreAfterMaj = aucEngine.scoreWorld(aState).standings.find((s) => s.factionId === 'vanguard').score
  assert.ok(scoreAfterMaj - scoreBeforeMaj >= 100, 'Crossing >50% majority control must trigger nonlinear supermajority cliff bonus')
})

test('cross-recipe strategic diversity: Recipe A adaptive doctrine fails typecheck and underperforms when transplanted onto Recipe B', async () => {
  // Case 1: Fully disjoint 5-axis recipes
  const engineA = composeEngine({
    topology: 'spatial_graph',
    infoRegime: 'fog_of_war',
    interaction: 'sealed_bid_auctions',
    dynamics: 'logistic_scarcity',
    victoryRule: 'majority_control',
  })
  const engineB = composeEngine({
    topology: 'order_book_market',
    infoRegime: 'byzantine_contradictions',
    interaction: 'public_goods_threshold',
    dynamics: 'cascade_contagion',
    victoryRule: 'exact_law_deduction',
  })

  const worldB = engineB.WORLDS[0]
  const adapA = engineA.baselineCodebase(engineA.WORLDS[0], 'vanguard', 'adaptive')
  const adapB = engineB.baselineCodebase(worldB, 'meridian', 'adaptive')
  const balB = engineB.baselineCodebase(worldB, 'kestrel', 'balanced')

  // TypeScript strict contract must reject Recipe A's doctrine on Recipe B!
  const crossTypeErrors = checkFactionDoctrine(adapA.doctrine, engineB, worldB)
  assert.ok(crossTypeErrors.length > 0, 'Recipe A doctrine must fail strict type-checking against Recipe B contract')

  // Runtime transplant: Recipe B's own adaptive doctrine must decisively beat transplanted Recipe A doctrine
  const resDisjoint = await runTransplantMatch(
    engineB,
    worldB,
    { vanguard: adapA, meridian: adapB, kestrel: balB },
    31,
  )
  const scoreTransplantA = resDisjoint.standings.find((s) => s.factionId === 'vanguard').score
  const scoreNativeB = resDisjoint.standings.find((s) => s.factionId === 'meridian').score
  assert.ok(
    scoreNativeB > scoreTransplantA + 25,
    `Expected native Recipe B adaptive (${scoreNativeB}) to decisively beat transplanted Recipe A (${scoreTransplantA})`,
  )

  // Case 2: SAME topology (spatial_graph), DIFFERENT info/interaction/dynamics/victory!
  const engineSameTopoB = composeEngine({
    topology: 'spatial_graph',
    infoRegime: 'byzantine_contradictions',
    interaction: 'public_goods_threshold',
    dynamics: 'regime_shock_cycles',
    victoryRule: 'exact_law_deduction',
  })
  const worldSameB = engineSameTopoB.WORLDS[0]
  const adapSameB = engineSameTopoB.baselineCodebase(worldSameB, 'meridian', 'adaptive')
  const balSameB = engineSameTopoB.baselineCodebase(worldSameB, 'kestrel', 'balanced')

  const resSameTopo = await runTransplantMatch(
    engineSameTopoB,
    worldSameB,
    { vanguard: adapA, meridian: adapSameB, kestrel: balSameB },
    47,
  )
  const scoreSameTransplantA = resSameTopo.standings.find((s) => s.factionId === 'vanguard').score
  const scoreSameNativeB = resSameTopo.standings.find((s) => s.factionId === 'meridian').score
  assert.ok(
    scoreSameNativeB > scoreSameTransplantA + 15,
    `Even with same topology, native adaptive (${scoreSameNativeB}) must beat transplanted doctrine (${scoreSameTransplantA})`,
  )
})

test('auditComposedEngine rejects broken, trivial/cheese, and zero-delegation engines (negative gate tests)', async () => {
  // 1. Broken contract engine
  const brokenAudit = await auditComposedEngine({ FAMILY_ID: 'broken' })
  assert.equal(brokenAudit.ok, false)
  assert.ok(brokenAudit.errors.length > 0)

  // 2. Trivial/cheese engine where weak_baseline gets the exact same doctrine as balanced/adaptive -> 0 spread!
  const goodEngine = composeEngine({
    topology: 'social_coalition_ring',
    infoRegime: 'hidden_rival_intents',
    interaction: 'binding_treaties',
    dynamics: 'hidden_reaction_synergies',
    victoryRule: 'coalition_survival',
  })
  const trivialCheeseEngine = {
    ...goodEngine,
    FAMILY_ID: `${goodEngine.FAMILY_ID}-cheese`,
    baselineCodebase(worldSpec, factionId, _style) {
      // Cheese: identical weak baseline for all styles -> no positive spread!
      return goodEngine.baselineCodebase(worldSpec, factionId, 'weak_baseline')
    },
  }
  const cheeseAudit = await auditComposedEngine(trivialCheeseEngine, { seeds: [11, 29] })
  assert.equal(cheeseAudit.ok, false, 'Audit gate must reject trivial engines with no strong > weak spread')
  assert.ok(cheeseAudit.errors.some((e) => /Non-triviality|Spread/i.test(e)))

  // 3. Zero-delegation engine
  const noDelegationEngine = {
    ...goodEngine,
    FAMILY_ID: `${goodEngine.FAMILY_ID}-nodel`,
    baselineCodebase(worldSpec, factionId, style) {
      const base = goodEngine.baselineCodebase(worldSpec, factionId, style)
      return {
        ...base,
        doctrine: 'return [];',
      }
    },
  }
  const noDelAudit = await auditComposedEngine(noDelegationEngine, { seeds: [11] })
  assert.equal(noDelAudit.ok, false, 'Audit gate must reject engines with 0 worker delegations')
  assert.ok(noDelAudit.errors.some((e) => /delegations/i.test(e)))
})

test('materializeComposedBatch writes complete audited workspaces with BRIEF.md, API_REFERENCE.md, and types.d.ts', async () => {
  const tmpDir = mkdtempSync(join(tmpdir(), 'natlang-composed-batch-'))
  try {
    const batch = await materializeComposedBatch({
      count: 2,
      seed: 77,
      outDir: tmpDir,
      auditSeeds: [11, 29],
      maxWorkspacesPerEngine: 2,
    })

    assert.equal(batch.engines.length, 2)
    assert.equal(batch.rejected.length, 0)
    assert.ok(existsSync(batch.manifestPath))

    const manifest = JSON.parse(readFileSync(batch.manifestPath, 'utf8'))
    assert.equal(manifest.materializedCount, 2)

    for (const eng of batch.engines) {
      assert.equal(eng.audit.ok, true)
      assert.ok(existsSync(join(eng.engineDir, 'engine_spec.json')))
      assert.equal(eng.workspaces.length, 2)

      for (const ws of eng.workspaces) {
        const requiredFiles = [
          'world.json',
          'BRIEF.md',
          'API_REFERENCE.md',
          'types.d.ts',
          'doctrine.ts',
          'worker_directives.json',
          'strategy.md',
        ]
        for (const f of requiredFiles) {
          const fp = join(ws.workspaceDir, f)
          assert.ok(existsSync(fp), `Missing materialized file ${f} in ${ws.workspaceDir}`)
          assert.ok(readFileSync(fp, 'utf8').trim().length > 0, `Empty materialized file ${f}`)
        }
        const dts = readFileSync(join(ws.workspaceDir, 'types.d.ts'), 'utf8')
        assert.ok(dts.includes('ActionType') && dts.includes('WorkerRole'), 'types.d.ts must define strict ActionType and WorkerRole')
        const dirs = JSON.parse(readFileSync(join(ws.workspaceDir, 'worker_directives.json'), 'utf8'))
        assert.ok(Object.keys(dirs).length >= 1)
      }
    }
  } finally {
    rmSync(tmpDir, { recursive: true, force: true })
  }
})
