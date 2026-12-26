import test from 'node:test'
import assert from 'node:assert/strict'

import * as engine from './civic-chronicle.mjs'
import { validateEngineFamily } from '../core/contract.mjs'
import { checkFactionDoctrine, runMatch } from '../core/harness.mjs'

test('validateEngineFamily passes and WORLDS has 12 distinct city-state worlds with 10 train / 1 sanity / 1 holdout', () => {
  const errors = validateEngineFamily(engine)
  assert.deepEqual(errors, [], `Contract validation failed: ${errors.join('; ')}`)
  assert.equal(engine.FAMILY_ID, 'civic-chronicle')
  assert.equal(engine.FAMILY_META.id, 'civic-chronicle')
  assert.deepEqual(engine.FAMILY_META.roles, ['whip', 'steward', 'orator'])
  assert.equal(engine.WORLDS.length, 12)

  const splits = { train: 0, sanity: 0, holdout: 0 }
  for (let i = 0; i < engine.WORLDS.length; i++) {
    const w = engine.WORLDS[i]
    const prefix = `civ-${String(i + 1).padStart(2, '0')}-`
    assert.ok(w.id.startsWith(prefix), `World ${w.id} should start with ${prefix}`)
    assert.ok(w.split in splits, `Unexpected split ${w.split} on ${w.id}`)
    splits[w.split]++
    assert.ok(w.wardCount >= 10 && w.wardCount <= 16, `${w.id} wardCount ${w.wardCount} out of 10..16`)
    assert.ok(w.factions.length >= 3 && w.factions.length <= 5, `${w.id} faction count ${w.factions.length} out of 3..5`)

    const st = engine.createWorld(w, 77)
    assert.equal(st.wards.length, w.wardCount)
  }
  assert.deepEqual(splits, { train: 10, sanity: 1, holdout: 1 })
})

test('all 5 baselineCodebase styles pass TypeScript typecheck cleanly', () => {
  const world = engine.WORLDS[0]
  const fid = world.factions[0].id
  for (const style of ['weak_baseline', 'balanced', 'populist', 'technocrat', 'authoritarian']) {
    const cb = engine.baselineCodebase(world, fid, style)
    assert.equal(typeof cb.doctrine, 'string')
    assert.equal(typeof cb.strategy, 'string')
    assert.equal(typeof cb.directives, 'object')
    assert.ok(cb.directives.whip && cb.directives.steward && cb.directives.orator)
    const errs = checkFactionDoctrine(cb.doctrine)
    assert.deepEqual(errs, [], `Type errors in style ${style}: ${errs.join('; ')}`)
  }
})

test('strict fog-of-war hides unobserved ward internals, rival hidden agendas, and third-party messages', () => {
  const world = engine.WORLDS[5] // 16-ward 5-faction conclave
  const state = engine.createWorld(world, 101)
  const [f1, f2, f3] = world.factions.map((f) => f.id)

  // Private message from f2 -> f3 must NOT appear in f1's mailbox
  const msgRes = engine.applyFactionActions(state, f2, [
    { type: 'message', target: f3, message: 'Secret pact against Merchant Senate', meta: { kind: 'diplomacy' } },
  ])
  assert.equal(msgRes.applied, 1)

  const obs1 = engine.observeFaction(state, f1)
  const obs3 = engine.observeFaction(state, f3)

  assert.equal(obs1.mailbox.length, 0, 'f1 must not see messages sent between f2 and f3')
  assert.equal(obs3.mailbox.length, 1)
  assert.equal(obs3.mailbox[0].from, f2)

  // Own hidden agenda is visible; rival hidden agendas & treasuries are NOT visible before audit
  assert.ok(obs1.extra.hiddenAgenda.id)
  for (const enemy of obs1.visibleEnemies) {
    assert.equal(enemy.audited, false)
    assert.equal(enemy.auditedIntel, null)
    assert.equal(enemy.treasury, undefined)
    assert.equal(enemy.agendaId, undefined)
  }

  // Exact intel in controlled/stewarded wards vs rumor intel in distant wards
  const exactNodes = obs1.nodes.filter((n) => n.intel === 'exact')
  const rumorNodes = obs1.nodes.filter((n) => n.intel === 'rumor')
  assert.ok(exactNodes.length >= 1, 'Expected at least 1 exact-intel home ward')
  assert.ok(rumorNodes.length >= 6, 'Expected unobserved distant wards under rumor fog-of-war')

  for (const rn of rumorNodes) {
    assert.equal(rn.topRivalLoyalty, null)
    assert.equal(rn.topRivalId, null)
    assert.equal(rn.wardensTotal, null)
    assert.equal(rn.rumorErrorBound, 14)
  }

  // Deploying wardens into a rumored ward upgrades it to exact intel
  const targetWard = rumorNodes[0]
  const dep = engine.applyFactionActions(state, f1, [{ type: 'deploy_wardens', target: targetWard.id }])
  assert.equal(dep.applied, 1)
  const obs1After = engine.observeFaction(state, f1)
  const upgraded = obs1After.nodes.find((n) => n.id === targetWard.id)
  assert.equal(upgraded.intel, 'exact')
  const truth = state.wards.find((w) => w.id === targetWard.id)
  assert.equal(upgraded.unrest, Math.round(truth.unrest))
  assert.equal(upgraded.grain, Math.round(truth.grain))
  assert.equal(upgraded.plagueRisk, Math.round(truth.plagueRisk))
})

test('all 10 actions execute mechanics cleanly and enforce AP caps & validation', () => {
  const world = engine.WORLDS[0]
  const state = engine.createWorld(world, 202)
  const [f1, f2, f3] = world.factions.map((f) => f.id)

  // Give generous resources to test every action path cleanly
  state.factions[f1].treasury = 160
  state.factions[f1].influence = 80
  state.factions[f1].grain = 60
  state.factions[f2].corruptionFlags = 2

  const targetWard = state.wards.find((w) => w.controller === f2) || state.wards[2]
  targetWard.unrest = 65
  targetWard.grain = 25
  targetWard.plagueRisk = 58
  const workId = state.publicWorks[0].id

  // 1. campaign, fund_relief, build_works + 2 free messages (3 AP + 2 messages = 5 applied; 4th AP rejected)
  const r1 = engine.applyFactionActions(state, f1, [
    { type: 'message', target: f2, message: 'Negotiate grain shipment' },
    { type: 'message', target: f3, message: 'Share assembly notes' },
    { type: 'message', target: f2, message: 'Third message exceeds per-tick cap' },
    { type: 'campaign', target: targetWard.id, amount: 1 },
    { type: 'fund_relief', target: targetWard.id, item: 'grain' },
    { type: 'build_works', target: workId, amount: 24 },
    { type: 'deploy_wardens', target: targetWard.id }, // 4th main action -> rejected
  ])
  assert.equal(r1.applied, 5)
  assert.equal(r1.rejected, 2)
  assert.ok(state.publicWorks[0].progress >= 24)
  assert.ok(targetWard.grain > 25)

  // 2. pass_edict, call_strike, quell_unrest
  const strikeWard = state.wards.find((w) => w.id !== targetWard.id && w.controller === f2) || state.wards[3]
  strikeWard.guildSentiment = 35
  const r2 = engine.applyFactionActions(state, f1, [
    { type: 'pass_edict', item: 'grain_rationing' },
    { type: 'call_strike', target: strikeWard.id },
    { type: 'quell_unrest', target: targetWard.id },
  ])
  assert.equal(r2.applied, 3)
  assert.ok(state.activeEdicts.some((e) => e.id === 'grain_rationing'))
  assert.equal(strikeWard.onStrike, true)

  // 3. audit_rival reveals rival resources & agenda clue; deploy_wardens works; unknown action rejected
  const r3 = engine.applyFactionActions(state, f1, [
    { type: 'audit_rival', target: f2 },
    { type: 'deploy_wardens', target: targetWard.id },
    { type: 'bogus_action', target: targetWard.id },
  ])
  assert.equal(r3.applied, 2)
  assert.equal(r3.rejected, 1)

  const obs1 = engine.observeFaction(state, f1)
  const auditedEnemy = obs1.visibleEnemies.find((e) => e.id === f2)
  assert.equal(auditedEnemy.audited, true)
  assert.equal(auditedEnemy.auditedIntel.agendaClue, state.factions[f2].agendaId)
})

test('coalition formation, shared fog-of-war intel, pooled Council Assembly voting, and betrayal', () => {
  const world = engine.WORLDS[10] // civ-11-citadel-quorum (3 factions, voteInterval=4)
  const state = engine.createWorld(world, 303)
  const [f1, f2, f3] = world.factions.map((f) => f.id)

  // Give f3 solo lead (5 seats), while f1 (3 seats) + f2 (3 seats) = 6 seats via coalition!
  for (const w of state.wards) {
    for (const fid of [f1, f2, f3]) w.loyalty[fid] = 10
    w.stewards[f1] = 0
    w.stewards[f2] = 0
    w.stewards[f3] = 0
    w.wardens[f1] = 0
    w.wardens[f2] = 0
    w.wardens[f3] = 0
  }
  // f3 holds 3 wards (6 seats total), f1 holds 2 wards (4 seats), f2 holds 2 wards (4 seats) => f1+f2 = 8 > 6!
  state.wards[0].loyalty[f1] = 65 // 2 seats
  state.wards[1].loyalty[f1] = 65 // 2 seats
  state.wards[2].loyalty[f2] = 65 // 2 seats
  state.wards[3].loyalty[f2] = 65 // 2 seats
  state.wards[4].loyalty[f3] = 65 // 2 seats
  state.wards[5].loyalty[f3] = 65 // 3 seats
  state.wards[6].loyalty[f3] = 65 // 2 seats (total 7 for f3, 8 for f1+f2)

  // Before coalition, f1 does not have exact intel on f2's ward[2]
  assert.equal(engine.observeFaction(state, f1).nodes.find((n) => n.id === state.wards[2].id).intel, 'rumor')

  // f1 proposes coalition to f2 -> private offer lands in f2's mailbox & incomingOffers, invisible to f3
  engine.applyFactionActions(state, f1, [{ type: 'form_coalition', target: f2, item: 'voting_bloc' }])
  assert.equal(engine.observeFaction(state, f2).extra.incomingOffers.length, 1)
  assert.equal(engine.observeFaction(state, f3).extra.incomingOffers.length, 0)
  assert.equal(engine.observeFaction(state, f3).mailbox.length, 0)

  // f2 accepts -> coalition ratified!
  const rat = engine.applyFactionActions(state, f2, [{ type: 'form_coalition', target: f1, item: 'voting_bloc' }])
  assert.ok(rat.events.some((e) => e.type === 'coalition_ratified'))

  // Now f1 gets exact intel on f2's ward[2]!
  assert.equal(engine.observeFaction(state, f1).nodes.find((n) => n.id === state.wards[2].id).intel, 'exact')

  // Advance to tick 4 (scheduled Council Assembly vote)
  let voteEvent = null
  for (let i = 0; i < 4; i++) {
    const res = engine.stepWorld(state)
    const found = res.tickEvents.find((e) => e.type === 'council_vote')
    if (found) voteEvent = found
  }
  assert.ok(voteEvent, 'Expected a scheduled council_vote event at tick 4')
  assert.equal(voteEvent.isCoalition, true)
  assert.ok(voteEvent.winningBloc.includes(f1) && voteEvent.winningBloc.includes(f2))
  assert.ok(state.factions[f1].stats.coalitionVotePoints > 0)
  assert.ok(state.factions[f2].stats.coalitionVotePoints > 0)
  assert.equal(state.factions[f3].stats.assemblyWins, 0)

  // Auditing a coalition partner breaks the coalition
  state.factions[f1].influence = 40
  state.factions[f1].treasury = 40
  const betray = engine.applyFactionActions(state, f1, [{ type: 'audit_rival', target: f2 }])
  assert.ok(betray.events.some((e) => e.type === 'coalition_broken'))
  assert.equal(engine.observeFaction(state, f1).extra.coalitionPartners.length, 0)
})

test('civic collapse terminates match early on sustained threshold breach or zero stability and causes everyone to lose', () => {
  const world = engine.WORLDS[0]
  const state = engine.createWorld(world, 404)

  // Moderate-severe crisis pressure pushes stability below collapseThreshold (20) without hitting 0 on tick 1
  state.cityStability = 20
  for (let i = 0; i < 4; i++) {
    state.wards[i].grain = 12
    state.wards[i].unrest = 68
    state.wards[i].plagueRisk = 65
  }

  let stepped = engine.stepWorld(state)
  assert.ok(state.cityStability > 0 && state.cityStability <= state.collapseThreshold)
  assert.equal(state.collapsed, false, 'First low-stability tick issues collapse warning')
  assert.ok(stepped.tickEvents.some((e) => e.type === 'collapse_warning'))

  stepped = engine.stepWorld(state)
  assert.equal(state.collapsed, true, 'Second consecutive low-stability tick triggers civic collapse')
  assert.equal(stepped.done, true)
  assert.ok(stepped.tickEvents.some((e) => e.type === 'civic_collapse'))

  const finalScore = engine.scoreWorld(state)
  assert.equal(finalScore.collapsed, true)
  assert.equal(finalScore.winnerId, null, 'Nobody wins when the city collapses')
  assert.match(finalScore.summary, /CIVIC COLLAPSE/i)
  for (const s of finalScore.standings) {
    assert.equal(s.collapsed, true)
    assert.ok(s.score < 0, `Collapsed faction ${s.factionId} should have negative score, got ${s.score}`)
  }

  // Also verify immediate collapse when stability hits 0
  const stateZero = engine.createWorld(world, 405)
  stateZero.cityStability = 6
  for (const w of stateZero.wards) {
    w.grain = 5
    w.unrest = 88
    w.plagueRisk = 80
    w.onStrike = true
  }
  const zeroStep = engine.stepWorld(stateZero)
  assert.equal(stateZero.collapsed, true)
  assert.equal(zeroStep.done, true)
  assert.equal(engine.scoreWorld(stateZero).winnerId, null)
})

test('completing a Public Work grants lasting city benefits and contributor prestige bonuses', () => {
  const world = engine.WORLDS[0]
  const state = engine.createWorld(world, 406)
  const [f1, f2] = world.factions.map((f) => f.id)
  state.factions[f1].treasury = 120
  state.factions[f2].treasury = 120

  const work = state.publicWorks.find((p) => p.id === 'granary_vaults')
  assert.ok(work)
  const avgGrainBefore = state.wards.reduce((s, w) => s + w.grain, 0) / state.wards.length
  const stabBefore = state.cityStability

  engine.applyFactionActions(state, f1, [{ type: 'build_works', target: work.id, amount: 26 }])
  engine.applyFactionActions(state, f2, [{ type: 'build_works', target: work.id, amount: 20 }])
  const finish = engine.applyFactionActions(state, f1, [{ type: 'build_works', target: work.id, amount: 18 }])

  assert.equal(work.completed, true)
  assert.ok(finish.events.some((e) => e.type === 'build_works' && e.completed === true))
  const avgGrainAfter = state.wards.reduce((s, w) => s + w.grain, 0) / state.wards.length
  assert.ok(avgGrainAfter > avgGrainBefore + 8, 'Granary Vaults should boost citywide grain')
  assert.ok(state.cityStability > stabBefore, 'Completed public work should boost city stability')
  assert.ok(state.factions[f1].stats.worksPoints > state.factions[f2].stats.worksPoints)
  assert.ok(state.factions[f2].stats.worksPoints > 10)
})

test('deterministic runMatch produces identical results for identical seeds', async () => {
  const world = engine.WORLDS[10] // civ-11-citadel-quorum
  const m1 = await runMatch(engine, world, { seed: 999 })
  const m2 = await runMatch(engine, world, { seed: 999 })

  assert.deepEqual(m1.standings, m2.standings)
  assert.equal(m1.winnerId, m2.winnerId)
  assert.equal(m1.ticksPlayed, m2.ticksPlayed)
  assert.equal(m1.summary, m2.summary)
  assert.deepEqual(m1.telemetry, m2.telemetry)
})

test('all 12 worlds run cleanly via runMatch with zero type/runtime errors and active delegation', async () => {
  for (let i = 0; i < engine.WORLDS.length; i++) {
    const world = engine.WORLDS[i]
    const res = await runMatch(engine, world, { seed: 1000 + i * 17 })
    assert.equal(res.worldId, world.id)
    assert.equal(res.family, 'civic-chronicle')
    assert.equal(res.standings.length, world.factions.length)
    assert.ok(res.ticksPlayed >= 4, `${world.id} played too few ticks (${res.ticksPlayed})`)

    let totalDelegations = 0
    let totalActions = 0
    for (const f of world.factions) {
      const tel = res.telemetry[f.id]
      assert.deepEqual(tel.typeErrors, [], `${world.id}/${f.id} typeErrors: ${tel.typeErrors}`)
      assert.deepEqual(tel.runtimeErrors, [], `${world.id}/${f.id} runtimeErrors: ${tel.runtimeErrors}`)
      totalDelegations += tel.delegations
      totalActions += tel.actionsApplied
    }
    assert.ok(totalDelegations >= world.factions.length * 6, `${world.id} expected active weak-worker delegations`)
    assert.ok(totalActions >= world.factions.length * 8, `${world.id} expected meaningful applied actions`)
    assert.ok(res.winnerId !== null, `${world.id} strong baselines should prevent civic collapse; summary=${res.summary}`)
  }
})

test('strong styles decisively outperform weak_baseline across sanity and crisis worlds', async () => {
  const sanityWorld = engine.WORLDS.find((w) => w.split === 'sanity')
  const holdoutWorld = engine.WORLDS.find((w) => w.split === 'holdout')

  for (const style of ['balanced', 'populist', 'technocrat', 'authoritarian']) {
    const heroId = sanityWorld.factions[0].id
    const codebases = {}
    for (const f of sanityWorld.factions) {
      codebases[f.id] = engine.baselineCodebase(sanityWorld, f.id, f.id === heroId ? style : 'weak_baseline')
    }
    const match = await runMatch(engine, sanityWorld, { codebases, seed: 555 })
    assert.equal(
      match.winnerId,
      heroId,
      `Expected ${style} (${heroId}) to beat weak_baseline on ${sanityWorld.id}, got ${match.winnerId} (${JSON.stringify(match.standings.map((s) => [s.factionId, s.score]))})`,
    )
    const heroScore = match.standings.find((s) => s.factionId === heroId).score
    const bestWeakScore = Math.max(...match.standings.filter((s) => s.factionId !== heroId).map((s) => s.score))
    assert.ok(
      heroScore > bestWeakScore + 15,
      `Expected ${style} (${heroScore}) to beat best weak_baseline (${bestWeakScore}) by >15 pts`,
    )
  }

  // Also test on the 16-ward 5-faction holdout world (2 strong vs 3 weak_baseline)
  const strongIds = new Set([holdoutWorld.factions[0].id, holdoutWorld.factions[3].id])
  const holdoutCbs = {}
  for (const f of holdoutWorld.factions) {
    holdoutCbs[f.id] = engine.baselineCodebase(
      holdoutWorld,
      f.id,
      strongIds.has(f.id) ? (f.id === holdoutWorld.factions[0].id ? 'balanced' : 'technocrat') : 'weak_baseline',
    )
  }
  const holdoutMatch = await runMatch(engine, holdoutWorld, { codebases: holdoutCbs, seed: 777 })
  assert.ok(strongIds.has(holdoutMatch.winnerId), `Expected a strong faction to win holdout, got ${holdoutMatch.winnerId}`)
  const avgStrong =
    holdoutMatch.standings.filter((s) => strongIds.has(s.factionId)).reduce((a, b) => a + b.score, 0) / strongIds.size
  const avgWeak =
    holdoutMatch.standings.filter((s) => !strongIds.has(s.factionId)).reduce((a, b) => a + b.score, 0) /
    (holdoutWorld.factions.length - strongIds.size)
  assert.ok(avgStrong > avgWeak + 20, `Expected avgStrong (${avgStrong}) > avgWeak (${avgWeak}) + 20 on holdout`)
})

test('cascading emergent world events (Royal Envoy Inspection, Merchant Bank Run, Broadsheet Scandal) fire deterministically and affect gameplay', () => {
  const world = engine.WORLDS[0]
  const state = engine.createWorld(world, 812)
  const [f1, f2] = world.factions.map((f) => f.id)

  assert.equal(engine.observeFaction(state, f1).extra.worldEvent, null)

  // Step deterministically until scheduled mid-match world event activates
  const firstTick = state.scheduledWorldEvents[0].tick
  while (state.tick < firstTick) {
    engine.stepWorld(state)
  }
  const evObs = engine.observeFaction(state, f1).extra.worldEvent
  assert.ok(evObs, 'Expected deterministic mid-match worldEvent in obs.extra.worldEvent')
  assert.ok(
    ['royal_envoy_inspection', 'merchant_bank_run', 'underground_broadsheet_scandal'].includes(evObs.id),
  )

  // 1. Royal Envoy Inspection doubles Public Works prestige points
  const sEnvoy = engine.createWorld(world, 813)
  const sNormal = engine.createWorld(world, 813)
  sEnvoy.factions[f1].treasury = 100
  sNormal.factions[f1].treasury = 100
  engine.triggerCivicWorldEvent(sEnvoy, 'royal_envoy_inspection')
  const workId = sEnvoy.publicWorks[0].id
  engine.applyFactionActions(sEnvoy, f1, [{ type: 'build_works', target: workId, amount: 20 }])
  engine.applyFactionActions(sNormal, f1, [{ type: 'build_works', target: workId, amount: 20 }])
  assert.ok(
    sEnvoy.factions[f1].stats.worksPoints >= sNormal.factions[f1].stats.worksPoints * 2,
    'Royal Envoy Inspection must at least double Public Works prestige',
  )

  // 2. Merchant Bank Run drains hoarded treasuries & rewards relief stabilization
  const sBank = engine.createWorld(world, 814)
  sBank.factions[f2].treasury = 90
  engine.triggerCivicWorldEvent(sBank, 'merchant_bank_run')
  assert.ok(sBank.factions[f2].treasury < 90, 'Merchant Bank Run drains hoarded treasury')

  // 3. Underground Broadsheet Scandal penalizes corrupt factions and rewards clean ones
  const sScandal = engine.createWorld(world, 815)
  sScandal.factions[f1].corruptionFlags = 2
  sScandal.factions[f2].corruptionFlags = 0
  const rep1Before = sScandal.factions[f1].reputation
  const rep2Before = sScandal.factions[f2].reputation
  engine.triggerCivicWorldEvent(sScandal, 'underground_broadsheet_scandal')
  assert.ok(sScandal.factions[f1].reputation < rep1Before, 'Scandal penalizes corrupt faction reputation')
  assert.ok(sScandal.factions[f2].reputation > rep2Before, 'Scandal boosts clean faction reputation')
})

test('living reputation, fog-private secret agendas, and coordinated multi-action synergies work cleanly', () => {
  const world = engine.WORLDS[5] // 5-faction conclave
  const state = engine.createWorld(world, 915)
  const [f1, f2] = world.factions.map((f) => f.id)

  const obs1 = engine.observeFaction(state, f1)
  const obs2 = engine.observeFaction(state, f2)
  assert.ok(obs1.extra.secretAgenda?.id)
  assert.ok(obs2.extra.secretAgenda?.id)
  assert.notEqual(obs1.extra.secretAgenda.id, obs2.extra.secretAgenda.id)
  assert.equal(typeof obs1.extra.reputation, 'number')

  // Rival secretAgenda must never leak even after audit_rival
  state.factions[f1].influence = 60
  state.factions[f1].treasury = 120
  state.factions[f1].grain = 60
  engine.applyFactionActions(state, f1, [{ type: 'audit_rival', target: f2 }])
  const obs1Audited = engine.observeFaction(state, f1)
  for (const e of obs1Audited.visibleEnemies) {
    assert.equal(e.secretAgenda, undefined, 'Rival secretAgenda must remain strictly fog-private')
    assert.equal(e.auditedIntel?.secretAgenda, undefined)
  }

  // Completing secret agenda awards +12 bonus in scoreWorld
  state.factions[f1].secretAgendaId = 'public_benefactor'
  state.factions[f1].stats.reliefCount = 3
  state.factions[f1].stats.worksBacked = 2
  const scoreRow = engine.scoreWorld(state).standings.find((s) => s.factionId === f1)
  assert.equal(scoreRow.breakdown.secretAgendaBonus, 12)
  assert.equal(engine.observeFaction(state, f1).extra.secretAgenda.completed, true)

  // Synergy 1: fund_relief + campaign -> bread_and_ballots
  const targetWard = state.wards[0]
  const syn1 = engine.applyFactionActions(state, f1, [
    { type: 'fund_relief', target: targetWard.id, item: 'grain' },
    { type: 'campaign', target: targetWard.id, amount: 1 },
  ])
  assert.ok(
    syn1.events.some((e) => e.type === 'synergy_combo' && e.combo === 'bread_and_ballots'),
    'fund_relief + campaign must trigger bread_and_ballots synergy',
  )

  // Synergy 2: form_coalition + pass_edict -> parliamentary_mandate
  const syn2 = engine.applyFactionActions(state, f1, [
    { type: 'form_coalition', target: f2, item: 'voting_bloc' },
    { type: 'pass_edict', item: 'grain_rationing' },
  ])
  assert.ok(
    syn2.events.some((e) => e.type === 'synergy_combo' && e.combo === 'parliamentary_mandate'),
    'form_coalition + pass_edict must trigger parliamentary_mandate synergy',
  )
  assert.ok(engine.observeFaction(state, f1).extra.synergiesTriggered >= 2)
})

test('Iteration 3 Coding API: obs.extra.parliament, obs.extra.contagionMatrix & obs.extra.api expose Banzhaf pivot math, edict elasticities & 2-step stability derivative', () => {
  const world = engine.WORLDS[2] // civ-03-crimson-fever (plague crisis)
  const state = engine.createWorld(world, 5050)
  const [f1, f2] = world.factions.map((f) => f.id)

  // Step 1 tick so Crimson Fever plague crisis activates
  engine.stepWorld(state)
  const obs1 = engine.observeFaction(state, f1)

  assert.equal(obs1.extra.api?.paradigm, 'coalition-seat-power-and-contagion-ode')
  assert.deepEqual(obs1.extra.api.parliament, obs1.extra.parliament)
  assert.deepEqual(obs1.extra.api.contagionMatrix, obs1.extra.contagionMatrix)

  const parl = obs1.extra.parliament
  assert.equal(parl.totalSeats, obs1.extra.totalSeats)
  assert.ok(parl.majorityThreshold >= 1)
  assert.equal(Object.keys(parl.factions).length, world.factions.length)

  // Verify Banzhaf power indices sum to ~1 and rival hidden agendas/treasuries never leak
  let banzhafSum = 0
  for (const pf of Object.values(parl.factions)) {
    assert.ok(pf.banzhafPowerIndex >= 0 && pf.banzhafPowerIndex <= 1)
    assert.equal(pf.agendaId, undefined)
    assert.equal(pf.treasury, undefined)
    banzhafSum += pf.banzhafPowerIndex
  }
  assert.ok(Math.abs(banzhafSum - 1.0) < 0.02, `Banzhaf indices should sum to ~1, got ${banzhafSum}`)

  assert.ok(Array.isArray(parl.pivotSwingThreshold.pivotPartners))
  assert.equal(parl.pivotSwingThreshold.pivotPartners.length, world.factions.length - 1)
  assert.ok(parl.voteElasticityByEdict.quarantine_charter.plagueDeltaPerTick < 0)
  assert.ok(parl.voteElasticityByEdict.civic_amnesty.stabilityPerTick > 0)

  // Verify contagionMatrix respects fog-of-war (rumor wards match observed rumor values, not raw hidden state)
  const cm = obs1.extra.contagionMatrix
  assert.equal(Object.keys(cm.wards).length, state.wards.length)
  for (const on of obs1.nodes) {
    assert.equal(cm.wards[on.id].plagueRisk, on.plagueRisk)
    assert.equal(cm.wards[on.id].grain, on.grain)
    assert.equal(cm.wards[on.id].unrest, on.unrest)
  }
  assert.equal(typeof cm.stabilityDerivative.dStabilityDt, 'number')
  assert.equal(typeof cm.stabilityDerivative.projectedStability1Tick, 'number')
  assert.equal(typeof cm.stabilityDerivative.projectedStability2Tick, 'number')
  assert.equal(typeof cm.famineElasticity.stabilityLossPerStarvingWard, 'number')

  // Passing quarantine_charter must measurably reduce plague transmission rates in contagionMatrix.adjacencyRates
  const hotWard = state.wards.find((w) => w.controller === f1) || state.wards[0]
  hotWard.plagueRisk = 72
  const beforeObs = engine.observeFaction(state, f1)
  const nbId = hotWard.neighbors[0]
  const rateBefore = beforeObs.extra.contagionMatrix.adjacencyRates[hotWard.id][nbId].plagueTransmissionRate
  assert.ok(rateBefore >= 0.4, `Expected high plague transmission rate >= 0.4 before quarantine, got ${rateBefore}`)

  state.factions[f1].influence = 40
  state.factions[f1].treasury = 40
  engine.applyFactionActions(state, f1, [{ type: 'pass_edict', item: 'quarantine_charter' }])
  const afterObs = engine.observeFaction(state, f1)
  const rateAfter = afterObs.extra.contagionMatrix.adjacencyRates[hotWard.id][nbId].plagueTransmissionRate
  assert.ok(rateAfter < rateBefore * 0.5, `Quarantine Charter should slash plagueTransmissionRate (${rateBefore} -> ${rateAfter})`)

  // Passing civic_amnesty must increase dStabilityDt forecast
  const dStabBefore = afterObs.extra.contagionMatrix.stabilityDerivative.dStabilityDt
  engine.applyFactionActions(state, f1, [{ type: 'pass_edict', item: 'civic_amnesty' }])
  const dStabAfter = engine.observeFaction(state, f1).extra.contagionMatrix.stabilityDerivative.dStabilityDt
  assert.ok(dStabAfter > dStabBefore + 2.5, `Civic Amnesty should raise dStabilityDt (${dStabBefore} -> ${dStabAfter})`)

  // Strong doctrine uses parliament winning-set pivot arithmetic & 2-step stability derivative forecasting
  const cb = engine.baselineCodebase(world, f2, 'technocrat')
  assert.ok(cb.doctrine.includes('scorePivotPartner') && cb.doctrine.includes('banzhafPowerIndex'))
  assert.ok(cb.doctrine.includes('projectedStability2Tick') && cb.doctrine.includes('adjacencyRates'))
  assert.deepEqual(checkFactionDoctrine(cb.doctrine), [])
})
