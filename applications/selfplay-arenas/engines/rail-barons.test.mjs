import test from 'node:test'
import assert from 'node:assert/strict'
import { validateEngineFamily } from '../core/contract.mjs'
import { checkFactionDoctrine, runMatch } from '../core/harness.mjs'
import * as engine from './rail-barons.mjs'

test('validateEngineFamily passes and WORLDS satisfy 12-world split, 16-24 hub, and connectivity invariants', () => {
  const errors = validateEngineFamily(engine)
  assert.deepEqual(errors, [], `Contract validation errors: ${errors.join('; ')}`)
  assert.equal(engine.FAMILY_ID, 'rail-barons')
  assert.deepEqual(engine.FAMILY_META.roles, ['dispatcher', 'surveyor', 'negotiator', 'union_liaison'])
  assert.equal(engine.WORLDS.length, 12)

  const splits = { train: 0, sanity: 0, holdout: 0 }
  for (let i = 0; i < engine.WORLDS.length; i++) {
    const w = engine.WORLDS[i]
    const prefix = `rail-${String(i + 1).padStart(2, '0')}-`
    assert.ok(w.id.startsWith(prefix), `World ${w.id} should start with ${prefix}`)
    assert.ok(w.factions.length >= 3 && w.factions.length <= 5, `World ${w.id} should have 3-5 factions`)
    splits[w.split] = (splits[w.split] || 0) + 1

    const state = engine.createWorld(w, 91 + i)
    assert.ok(
      state.nodes.length >= 16 && state.nodes.length <= 24,
      `World ${w.id} expected 16-24 hubs, got ${state.nodes.length}`,
    )

    // Verify full undirected graph connectivity and edge symmetry via BFS
    const visited = new Set([state.nodes[0].id])
    const queue = [state.nodes[0].id]
    while (queue.length) {
      const cur = state.nodeById[queue.shift()]
      for (const nbId of cur.neighbors) {
        const nb = state.nodeById[nbId]
        assert.ok(nb, `Missing neighbor ${nbId} in ${w.id}`)
        assert.ok(nb.neighbors.includes(cur.id), `Asymmetric edge ${cur.id} <-> ${nbId} in ${w.id}`)
        const e = state.edgeById[engine.edgeIdFor(cur.id, nbId)]
        assert.ok(e, `Missing corridor edge object for ${cur.id}--${nbId} in ${w.id}`)
        if (!visited.has(nbId)) {
          visited.add(nbId)
          queue.push(nbId)
        }
      }
    }
    assert.equal(visited.size, state.nodes.length, `Disconnected hub graph in ${w.id}`)

    // Verify west and east coast hubs exist for coast-to-coast connectivity
    assert.ok(state.nodes.some((n) => n.coast === 'west'), `World ${w.id} missing west coast hubs`)
    assert.ok(state.nodes.some((n) => n.coast === 'east'), `World ${w.id} missing east coast hubs`)
  }

  assert.equal(splits.train, 10)
  assert.equal(splits.sanity, 1)
  assert.equal(splits.holdout, 1)
})

test('all 5 baselineCodebase styles pass strict TypeScript doctrine check with 0 errors', () => {
  const world = engine.WORLDS[0]
  const styles = ['weak_baseline', 'balanced', 'transcontinental', 'freight_cartel', 'express_monopoly']
  for (const style of styles) {
    const cb = engine.baselineCodebase(world, world.factions[0].id, style)
    assert.ok(typeof cb.doctrine === 'string' && cb.doctrine.length > 80)
    assert.ok(
      cb.directives?.dispatcher &&
        cb.directives?.surveyor &&
        cb.directives?.negotiator &&
        cb.directives?.union_liaison,
      `Style ${style} missing role directives`,
    )
    assert.ok(typeof cb.strategy === 'string' && cb.strategy.length > 20)
    const tsErrors = checkFactionDoctrine(cb.doctrine)
    assert.deepEqual(tsErrors, [], `Typecheck failed for style ${style}: ${tsErrors.join('; ')}`)
  }
})

test('strict fog-of-war hides secret auction bids, unsurveyed mountain costs, rival cargo manifests, and hidden charters', () => {
  const world = engine.WORLDS[0]
  const state = engine.createWorld(world, 202)
  const f1 = world.factions[0].id
  const f2 = world.factions[1].id

  // 1. Secret Auction Bids: f1 bids on an open lot; f2 must NOT see f1's bid amount!
  const openLot = state.auctions.find((a) => a.status === 'open')
  assert.ok(openLot, 'Expected initial open auction lot')
  const secretAmount = openLot.reservePrice + 137
  const bidRes = engine.applyFactionActions(state, f1, [
    { type: 'bid_right', target: openLot.edgeId, amount: secretAmount },
  ])
  assert.equal(bidRes.applied, 1)

  const obsF1 = engine.observeFaction(state, f1)
  const obsF2 = engine.observeFaction(state, f2)
  const lotF1 = obsF1.extra.auctions.find((a) => a.lotId === openLot.lotId)
  const lotF2 = obsF2.extra.auctions.find((a) => a.lotId === openLot.lotId)
  assert.equal(lotF1.myBid, secretAmount, 'Bidder should see own bid')
  assert.equal(lotF2.myBid, null, 'Rival should see null for myBid')
  assert.equal(lotF2.bidderCount, 1, 'Rival sees bidderCount only')
  assert.equal(lotF2.bids, undefined, 'Rival auction view must never expose bids map')
  assert.ok(!obsF2.events.some((e) => e.type === 'auction_bid_placed'), 'Private bid confirmation must not leak to rival')
  assert.equal(
    obsF2.extra.corridors.some((c) => c.trackOwner === f1 && c.leasedByMe),
    false,
    'Unleased rival corridor must not report leasedByMe at tick 0',
  )
  assert.equal(
    obsF2.extra.rivals.every((r) => !r.intelLeaked && !r.myRateWarActive && !r.rateWarAgainstMe),
    true,
    'No spurious tick-0 intel leaks or rate wars',
  )

  // Verify distant out-of-vision rival locomotive is completely hidden
  const distantHub = state.nodes.find((n) => !obsF1.nodes.find((on) => on.id === n.id)?.inVision)
  assert.ok(distantHub, 'Expected at least one hub outside initial vision')
  const distantRivalTrain = state.trains.find((t) => t.factionId === f2 && t.trainClass === 'express')
  distantRivalTrain.nodeId = distantHub.id
  const obsDist = engine.observeFaction(state, f1)
  assert.equal(
    obsDist.visibleEnemies.some((e) => e.id === distantRivalTrain.id),
    false,
    'Distant rival locomotive outside vision must be hidden',
  )

  // 2. Unsurveyed Mountain/Gorge Grade Costs hidden until surveyed!
  const roughEdge = state.edges.find((e) => !e.built && e.needsSurvey && !e.surveyedBy[f1])
  assert.ok(roughEdge, 'Expected unsurveyed rough-terrain corridor')
  let corrF1 = obsF1.extra.corridors.find((c) => c.id === roughEdge.id)
  assert.equal(corrF1.surveyed, false)
  assert.equal(corrF1.trueCost, null, 'Unsurveyed corridor trueCost must be redacted')
  assert.equal(corrF1.trueSteel, null, 'Unsurveyed corridor trueSteel must be redacted')
  assert.equal(corrF1.grade, null, 'Unsurveyed corridor grade must be redacted')
  assert.ok(Array.isArray(corrF1.estimatedCostRange) && corrF1.estimatedCostRange.length === 2)

  // Survey reveals exact costs to f1 ONLY, still hidden from f2!
  const survRes = engine.applyFactionActions(state, f1, [{ type: 'survey_grade', target: roughEdge.id }])
  assert.equal(survRes.applied, 1)
  corrF1 = engine.observeFaction(state, f1).extra.corridors.find((c) => c.id === roughEdge.id)
  const corrF2 = engine.observeFaction(state, f2).extra.corridors.find((c) => c.id === roughEdge.id)
  assert.equal(corrF1.surveyed, true)
  assert.equal(corrF1.trueCost, roughEdge.trueCost, 'Surveyed corridor reveals trueCost to surveyor')
  assert.equal(corrF2.surveyed, false, 'Rival must not automatically inherit survey')
  assert.equal(corrF2.trueCost, null, 'Rival still sees redacted trueCost')

  // 3. Rival Locomotive Cargo Manifest hidden until leaked via poach_shippers or survey!
  const homeF1 = state.nodeById[state.factions[f1].homeHubId]
  const adjHubId = homeF1.neighbors[0]
  const rivalTrain = state.trains.find((t) => t.factionId === f2 && t.trainClass === 'heavy_freight')
  rivalTrain.nodeId = adjHubId
  rivalTrain.cargo = { coal: 12, steel: 6, grain: 0, mail: 0 }
  // Clear any recent survey on adjHubId
  delete state.nodeById[adjHubId].recentSurveyors[f1]

  const obsBeforeLeak = engine.observeFaction(state, f1)
  const spotted = obsBeforeLeak.visibleEnemies.find((e) => e.id === rivalTrain.id)
  assert.ok(spotted, 'Rival train on adjacent hub should be spotted')
  assert.equal(spotted.cargoManifestHidden, true, 'Rival cargo manifest must be hidden before leak/scout')
  assert.equal(spotted.cargo, null, 'Rival cargo must be null when manifest hidden')

  // Poaching shippers leaks rival locomotive cargo manifest!
  const poachRes = engine.applyFactionActions(state, f1, [
    { type: 'undercut_rate', target: f2, meta: { mode: 'poach_shippers' } },
  ])
  assert.equal(poachRes.applied, 1)
  const obsAfterLeak = engine.observeFaction(state, f1)
  const spottedAfter = obsAfterLeak.visibleEnemies.find((e) => e.id === rivalTrain.id)
  assert.equal(spottedAfter.cargoManifestHidden, false)
  assert.deepEqual(spottedAfter.cargo, { coal: 12, steel: 6, grain: 0, mail: 0 })

  // 4. Hidden Milestone Charters are private to each faction
  assert.equal(obsF1.extra.myCharters.length, 2)
  assert.equal(obsF2.extra.rivals.every((r) => r.charters === undefined), true)
})

test('all 10 actions & invariants: auctions+escrow refund, track+signals+washout repair, 2-hop express, futures, leases+buyouts, union strikes, rate wars, messages', () => {
  const world = engine.WORLDS.find((w) => w.id === 'rail-11-piedmont-junction')
  const state = engine.createWorld(world, 303)
  const f1 = world.factions[0].id
  const f2 = world.factions[1].id

  // 1. Sealed-bid auction escrow & exact loser refund
  const lot = state.auctions.find((a) => a.status === 'open')
  const f1CashStart = state.factions[f1].cash
  const f2CashStart = state.factions[f2].cash
  const bid1 = lot.reservePrice + 40
  const bid2 = lot.reservePrice + 15

  engine.applyFactionActions(state, f1, [{ type: 'bid_right', target: lot.edgeId, amount: bid1 }])
  engine.applyFactionActions(state, f2, [{ type: 'bid_right', target: lot.edgeId, amount: bid2 }])
  assert.equal(state.factions[f1].cash, f1CashStart - bid1)
  assert.equal(state.factions[f1].escrowedCash, bid1)
  assert.equal(state.factions[f2].escrowedCash, bid2)

  // Step ticks until auction settles
  while (state.tick < lot.closesAtTick) {
    engine.stepWorld(state)
  }
  assert.equal(lot.status, 'settled')
  assert.equal(lot.winnerId, f1)
  assert.equal(state.edgeById[lot.edgeId].rightOwner, f1)
  assert.equal(state.factions[f1].escrowedCash, 0, 'Winner escrow cleared on settlement')
  assert.equal(state.factions[f2].escrowedCash, 0, 'Loser escrow cleared on settlement')
  assert.ok(state.factions[f2].cash > f2CashStart - bid2, 'Loser bid must be refunded')

  // 2. Survey discount & lay_track on won right-of-way
  const wonEdge = state.edgeById[lot.edgeId]
  state.factions[f1].cash = 1200
  state.factions[f1].steel = 80
  if (wonEdge.needsSurvey && !wonEdge.surveyedBy[f1]) {
    const sr = engine.applyFactionActions(state, f1, [{ type: 'survey_grade', target: wonEdge.id }])
    assert.equal(sr.applied, 1)
  }
  const layRes = engine.applyFactionActions(state, f1, [{ type: 'lay_track', target: wonEdge.id }])
  assert.equal(layRes.applied, 1)
  assert.equal(wonEdge.built, true)
  assert.equal(wonEdge.trackOwner, f1)

  // 3. Signal upgrade, washout repair, and signal_jam resistance at L2
  const ownEdge = state.edges.find((e) => e.built && e.trackOwner === f1)
  ownEdge.signalLevel = 0
  ownEdge.washoutTicks = 2
  ownEdge.condition = 55
  // First upgrade_signal repairs the washout
  const repRes = engine.applyFactionActions(state, f1, [{ type: 'upgrade_signal', target: ownEdge.id }])
  assert.equal(repRes.applied, 1)
  assert.equal(ownEdge.washoutTicks, 0)
  assert.equal(ownEdge.condition, 100)
  // Upgrade to L1 and L2
  engine.applyFactionActions(state, f1, [{ type: 'upgrade_signal', target: ownEdge.id }])
  engine.applyFactionActions(state, f1, [{ type: 'upgrade_signal', target: ownEdge.id }])
  assert.equal(ownEdge.signalLevel, 2)
  // L2 interlocking blocks signal_jam!
  state.factions[f2].cash = 500
  const jamRes = engine.applyFactionActions(state, f2, [
    { type: 'undercut_rate', target: ownEdge.id, meta: { mode: 'signal_jam' } },
  ])
  assert.equal(jamRes.applied, 1)
  assert.ok(jamRes.events.some((e) => e.type === 'signal_jam_blocked'), 'Level 2 signal must block signal_jam')
  assert.equal(ownEdge.congestion, 0)

  // 4. 2-hop Express dispatch & Freight Futures Contract fulfillment
  const express = state.trains.find((t) => t.factionId === f1 && t.trainClass === 'express')
  const heavy = state.trains.find((t) => t.factionId === f1 && t.trainClass === 'heavy_freight')
  const home = state.nodeById[state.factions[f1].homeHubId]
  const h1 = home.neighbors[0]
  const h2 = state.nodeById[h1].neighbors.find((id) => id !== home.id)
  const e1 = state.edgeById[engine.edgeIdFor(home.id, h1)]
  const e2 = state.edgeById[engine.edgeIdFor(h1, h2)]
  e1.built = true
  e1.trackOwner = f1
  e1.signalLevel = 2
  e1.washoutTicks = 0
  e2.built = true
  e2.trackOwner = f1
  e2.signalLevel = 1
  e2.washoutTicks = 0
  state.nodeById[h1].weather = 'clear'

  express.nodeId = home.id
  express.acted = false
  express.delayedTicks = 0
  const expRes = engine.applyFactionActions(state, f1, [{ type: 'dispatch_train', actorId: express.id, to: h2 }])
  assert.equal(expRes.applied, 1)
  assert.equal(express.nodeId, h2, 'Express train should complete 2-hop signaled run')
  assert.ok(expRes.events.some((e) => e.type === 'train_dispatched' && e.hops === 2))

  // Claim a freight futures contract and fulfill it with heavy freight
  const openContract = state.contracts.find((c) => c.status === 'open')
  openContract.destId = h1
  openContract.commodity = 'coal'
  openContract.quantity = 12
  const bfRes = engine.applyFactionActions(state, f1, [{ type: 'bid_freight', target: openContract.id }])
  assert.equal(bfRes.applied, 1)
  assert.equal(openContract.holder, f1)

  heavy.nodeId = home.id
  heavy.acted = false
  heavy.delayedTicks = 0
  heavy.cargo = { coal: 14, steel: 0, grain: 0, mail: 0 }
  const cashBeforeFut = state.factions[f1].cash
  const futDisp = engine.applyFactionActions(state, f1, [{ type: 'dispatch_train', actorId: heavy.id, to: h1 }])
  assert.equal(futDisp.applied, 1)
  assert.equal(openContract.status, 'completed', 'Delivering required commodity fulfills freight futures contract')
  assert.equal(state.factions[f1].futuresCompleted, 1)
  assert.ok(state.factions[f1].cash >= cashBeforeFut + openContract.payout)

  // 5. Trackage-rights lease & hostile buyout
  const rivalEdge = state.edges.find((e) => e.built && e.trackOwner === f2)
  assert.ok(rivalEdge)
  const leaseRes = engine.applyFactionActions(state, f1, [
    { type: 'lease_track', target: rivalEdge.id, amount: 55, meta: { mode: 'lease' } },
  ])
  assert.equal(leaseRes.applied, 1)
  assert.ok(rivalEdge.leases[f1] >= state.tick + 5)

  // Put f2 under strike distress and execute hostile buyout
  state.factions[f2].strikeTicks = 2
  state.factions[f1].cash = 1500
  const buyRes = engine.applyFactionActions(state, f1, [
    { type: 'lease_track', target: rivalEdge.id, meta: { mode: 'buyout' } },
  ])
  assert.equal(buyRes.applied, 1)
  assert.equal(rivalEdge.trackOwner, f1, 'Hostile buyout transfers corridor ownership')
  assert.equal(state.factions[f1].buyoutsWon, 1)

  // 6. Labor union strike blocks normal train, allows armored_mail, and negotiate_union resolves strike
  state.factions[f1].strikeTicks = 2
  const armored = state.trains.find((t) => t.factionId === f1 && t.trainClass === 'armored_mail')
  armored.nodeId = home.id
  armored.acted = false
  heavy.nodeId = home.id
  heavy.acted = false
  const blockedHeavy = engine.applyFactionActions(state, f1, [{ type: 'dispatch_train', actorId: heavy.id, to: h1 }])
  assert.equal(blockedHeavy.rejected, 1, 'Heavy freight halted during labor strike')
  const immuneArmored = engine.applyFactionActions(state, f1, [{ type: 'dispatch_train', actorId: armored.id, to: h1 }])
  assert.equal(immuneArmored.applied, 1, 'Armored mail runs through labor strike')

  const unionRes = engine.applyFactionActions(state, f1, [{ type: 'negotiate_union', meta: { mode: 'bonus' } }])
  assert.equal(unionRes.applied, 1)
  assert.equal(state.factions[f1].strikeTicks, 0, 'Union bonus resolves active strike')

  // 7. Rate war declaration & diplomatic message
  const rwRes = engine.applyFactionActions(state, f1, [{ type: 'undercut_rate', target: f2, meta: { mode: 'rate_war' } }])
  assert.equal(rwRes.applied, 1)
  assert.ok(state.factions[f1].rateWars[f2] > state.tick)

  const msgRes = engine.applyFactionActions(state, f1, [
    { type: 'message', target: f2, message: 'End the rate war over Piedmont Gorge.', meta: { kind: 'truce' } },
  ])
  assert.equal(msgRes.applied, 1)
  assert.ok(state.factions[f2].mailbox.some((m) => m.from === f1 && m.kind === 'truce'))
})

test('cash, steel, escrow, and locomotive cargo capacity invariants hold throughout full simulation', () => {
  const world = engine.WORLDS[0]
  const state = engine.createWorld(world, 404)

  for (let t = 0; t < world.maxTicks; t++) {
    for (const fid of state.factionOrder) {
      const f = state.factions[fid]
      // Exercise a mix of valid and aggressive boundary actions
      const openLot = state.auctions.find((a) => a.status === 'open')
      const openFut = state.contracts.find((c) => c.status === 'open')
      const myTrain = state.trains.find((tr) => tr.factionId === fid && tr.active)
      const myEdge = state.edges.find((e) => e.built && e.trackOwner === fid && (e.a === myTrain.nodeId || e.b === myTrain.nodeId))
      const acts = []
      if (openLot) acts.push({ type: 'bid_right', target: openLot.edgeId, amount: openLot.reservePrice + 10 })
      if (openFut) acts.push({ type: 'bid_freight', target: openFut.id })
      if (myEdge) {
        const dest = myEdge.a === myTrain.nodeId ? myEdge.b : myEdge.a
        acts.push({ type: 'dispatch_train', actorId: myTrain.id, to: dest })
      }
      engine.applyFactionActions(state, fid, acts)

      assert.ok(f.cash >= 0, `Cash went negative for ${fid}: ${f.cash}`)
      assert.ok(f.escrowedCash >= 0, `Escrow went negative for ${fid}: ${f.escrowedCash}`)
      assert.ok(f.steel >= 0, `Steel went negative for ${fid}: ${f.steel}`)
      assert.ok(f.unionMorale >= 0 && f.unionMorale <= 100, `Morale out of bounds: ${f.unionMorale}`)
    }
    for (const tr of state.trains) {
      const used = Object.values(tr.cargo).reduce((a, b) => a + b, 0)
      assert.ok(used <= tr.cargoCap, `Train ${tr.id} exceeded cargoCap (${used} > ${tr.cargoCap})`)
      for (const v of Object.values(tr.cargo)) {
        assert.ok(v >= 0 && Number.isInteger(v), `Invalid cargo qty on ${tr.id}: ${v}`)
      }
    }
    const { done } = engine.stepWorld(state)
    if (done) break
  }

  for (const fid of state.factionOrder) {
    assert.equal(state.factions[fid].escrowedCash, 0, `All escrow must settle/refund by end of match for ${fid}`)
    assert.ok(state.factions[fid].cash >= 0)
  }
})

test('determinism: identical world and seed yield identical runMatch results', async () => {
  const world = engine.WORLDS.find((w) => w.id === 'rail-11-piedmont-junction')
  const r1 = await runMatch(engine, world, { seed: 2026 })
  const r2 = await runMatch(engine, world, { seed: 2026 })
  assert.deepEqual(r1.standings, r2.standings)
  assert.equal(r1.winnerId, r2.winnerId)
  assert.deepEqual(r1.timeline, r2.timeline)
  assert.deepEqual(r1.telemetry, r2.telemetry)
})

test('all 12 worlds complete cleanly via runMatch with active delegations and zero runtime or type errors', async () => {
  for (let i = 0; i < engine.WORLDS.length; i++) {
    const world = engine.WORLDS[i]
    const res = await runMatch(engine, world, { seed: 42 + i * 19 })
    assert.equal(res.worldId, world.id)
    assert.equal(res.family, 'rail-barons')
    assert.equal(res.standings.length, world.factions.length)
    assert.ok(res.winnerId, `World ${world.id} must produce a winnerId`)
    assert.ok(res.standings[0].score > 200, `Winner score too low in ${world.id}: ${res.standings[0].score}`)

    for (const f of world.factions) {
      const tel = res.telemetry[f.id]
      assert.deepEqual(tel.typeErrors, [], `Type errors in ${world.id}/${f.id}: ${tel.typeErrors.join('; ')}`)
      assert.deepEqual(tel.runtimeErrors, [], `Runtime errors in ${world.id}/${f.id}: ${tel.runtimeErrors.join('; ')}`)
      assert.ok(tel.delegations >= world.maxTicks, `Expected regular worker delegations in ${world.id}/${f.id}`)
      assert.ok(tel.actionsApplied >= world.maxTicks, `Expected active gameplay actions in ${world.id}/${f.id}`)
    }
  }
})

test('all 4 strong styles (balanced, transcontinental, freight_cartel, express_monopoly) decisively beat weak_baseline', async () => {
  const world = engine.WORLDS.find((w) => w.id === 'rail-01-golden-spike')
  const strongStyles = ['balanced', 'transcontinental', 'freight_cartel', 'express_monopoly']

  for (const strongStyle of strongStyles) {
    const codebases = {
      iron_pacific: engine.baselineCodebase(world, 'iron_pacific', strongStyle),
      allegheny_steel: engine.baselineCodebase(world, 'allegheny_steel', 'weak_baseline'),
      continental_express: engine.baselineCodebase(world, 'continental_express', 'weak_baseline'),
      frontier_union: engine.baselineCodebase(world, 'frontier_union', 'weak_baseline'),
    }
    const res = await runMatch(engine, world, { codebases, seed: 777 })
    const strongRow = res.standings.find((s) => s.factionId === 'iron_pacific')
    const weakRows = res.standings.filter((s) => s.factionId !== 'iron_pacific')
    const maxWeakScore = Math.max(...weakRows.map((s) => s.score))

    assert.equal(
      res.winnerId,
      'iron_pacific',
      `Style ${strongStyle} (${strongRow.score}) should beat weak_baseline field (best weak: ${maxWeakScore})`,
    )
    assert.ok(
      strongRow.score >= maxWeakScore + 180,
      `Style ${strongStyle} (${strongRow.score}) should decisively outperform weak_baseline (${maxWeakScore})`,
    )
  }
})

test('railOps Coding API exposes corridorRoi, auctionShadowPrice, and congestionMatrix without leaking fog-of-war', () => {
  const world = engine.WORLDS[0]
  const state = engine.createWorld(world, 515)
  const f1 = world.factions[0].id
  const f2 = world.factions[1].id

  const lot = state.auctions.find((a) => a.status === 'open')
  assert.ok(lot, 'Expected open auction lot')
  engine.applyFactionActions(state, f1, [{ type: 'bid_right', target: lot.edgeId, amount: lot.reservePrice + 150 }])

  const obsF1 = engine.observeFaction(state, f1)
  const obsF2 = engine.observeFaction(state, f2)
  const ops1 = obsF1.extra.railOps
  const ops2 = obsF2.extra.railOps

  assert.ok(ops1 && ops1.corridorRoi && ops1.auctionShadowPrice && ops1.congestionMatrix, 'railOps API missing fields')
  assert.equal(Object.keys(ops1.corridorRoi).length, state.edges.length)
  assert.ok(Array.isArray(ops1.topExpansionIds) && ops1.topExpansionIds.length > 0)

  // Unsurveyed rough corridor ROI must NOT leak hidden trueCost (changing trueCost secretly must not alter unsurveyed estCapex!)
  const rough = state.edges.find((e) => !e.built && e.needsSurvey && !e.surveyedBy[f2])
  assert.ok(rough, 'Expected unsurveyed rough corridor')
  const capexBefore = ops2.corridorRoi[rough.id].estCapex
  assert.ok(ops2.corridorRoi[rough.id].surveyValue > 0, 'Unsurveyed rough corridor should show positive surveyValue')
  const origTrueCost = rough.trueCost
  rough.trueCost = origTrueCost + 999
  const ops2AfterMut = engine.observeFaction(state, f2).extra.railOps
  assert.equal(
    ops2AfterMut.corridorRoi[rough.id].estCapex,
    capexBefore,
    'corridorRoi leaked hidden unsurveyed trueCost!',
  )
  rough.trueCost = origTrueCost

  // Auction shadow price must shade bids below maxProfitableBid and NEVER leak rival secret bid amount
  const valF2 = ops2.auctionShadowPrice[lot.edgeId]
  assert.ok(valF2, 'Expected auctionShadowPrice entry for open lot')
  assert.ok(valF2.shadeFactor >= 0.65 && valF2.shadeFactor <= 0.94)
  assert.ok(valF2.recommendedBid <= valF2.maxProfitableBid)
  assert.equal(valF2.bids, undefined)

  // Congestion matrix delay curve reflects exact signal capacity
  const builtEdge = state.edges.find((e) => e.built && e.trackOwner === f1)
  const cm = ops1.congestionMatrix[builtEdge.id]
  assert.ok(cm && Array.isArray(cm.delayCurve) && cm.delayCurve.length === 6)
  assert.equal(cm.delayCurve[cm.capacity].delayed, false)
  assert.equal(cm.delayCurve[cm.capacity + 1].delayed, true)
  assert.ok(cm.upgradeRoi > 0, 'Owned low-signal corridor should report positive upgradeRoi')

  // Strong doctrines consume railOps API
  const cb = engine.baselineCodebase(world, f1, 'transcontinental')
  assert.ok(cb.doctrine.includes('ctx.extra.railOps'), 'Strong rail-barons doctrine should consume ctx.extra.railOps')
})
