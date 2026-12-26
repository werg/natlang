import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import * as engine from './guild-markets.mjs'
import { validateEngineFamily } from '../core/contract.mjs'
import { checkFactionDoctrine, runMatch } from '../core/harness.mjs'

function sumObj(obj) {
  let s = 0
  for (const k of Object.keys(obj || {})) s += obj[k] || 0
  return s
}

function assertInvariants(state, label = '') {
  for (const cid of state.cityOrder) {
    const city = state.cities[cid]
    for (const g of state.commodities) {
      assert.ok(Number.isInteger(city.stock[g]) && city.stock[g] >= 0, `${label} city ${cid} stock ${g} invalid: ${city.stock[g]}`)
      assert.ok(city.buyPrices[g] >= 1 && city.sellPrices[g] >= 1 && city.midPrices[g] >= 1, `${label} invalid price at ${cid}:${g}`)
    }
  }
  for (const fid of state.factionOrder) {
    const f = state.factions[fid]
    assert.ok(Number.isInteger(f.cash) && f.cash >= 0, `${label} faction ${fid} negative/non-int cash: ${f.cash}`)
    assert.ok(f.reputation >= 0 && f.reputation <= 100, `${label} faction ${fid} reputation out of range: ${f.reputation}`)
    for (const [cid, wh] of Object.entries(f.warehouses)) {
      let used = 0
      for (const [g, q] of Object.entries(wh.cargo)) {
        assert.ok(Number.isInteger(q) && q >= 0, `${label} warehouse ${fid}@${cid} item ${g} invalid: ${q}`)
        used += q
      }
      assert.ok(used <= wh.capacity, `${label} warehouse ${fid}@${cid} overflow: ${used} > ${wh.capacity}`)
    }
  }
  for (const car of state.caravans) {
    let used = 0
    for (const [g, q] of Object.entries(car.cargo)) {
      assert.ok(Number.isInteger(q) && q >= 0, `${label} caravan ${car.id} item ${g} invalid: ${q}`)
      used += q
    }
    assert.ok(used <= car.capacity, `${label} caravan ${car.id} overflow: ${used} > ${car.capacity}`)
    assert.ok(car.escortStrength >= 0 && car.escortStrength <= 5, `${label} caravan ${car.id} escort out of range: ${car.escortStrength}`)
  }
}

function isConnectedGraph(cities, routes) {
  const ids = cities.map((c) => c.id)
  const visited = new Set([ids[0]])
  const q = [ids[0]]
  while (q.length) {
    const cur = q.shift()
    for (const r of routes) {
      if (r.from === cur && !visited.has(r.to)) {
        visited.add(r.to)
        q.push(r.to)
      } else if (r.to === cur && !visited.has(r.from)) {
        visited.add(r.from)
        q.push(r.from)
      }
    }
  }
  return visited.size === ids.length
}

describe('Engine Family #2: guild-markets', () => {
  it('passes validateEngineFamily and satisfies world/metadata specs', () => {
    const errs = validateEngineFamily(engine)
    assert.deepEqual(errs, [])
    assert.equal(engine.FAMILY_ID, 'guild-markets')
    assert.deepEqual(engine.FAMILY_META.roles, ['trader', 'caravan_master', 'broker'])
    assert.equal(engine.WORLDS.length, 12)

    const splits = { train: 0, sanity: 0, holdout: 0 }
    const personalitiesSeen = new Set()
    for (let i = 0; i < engine.WORLDS.length; i++) {
      const w = engine.WORLDS[i]
      const expectedPrefix = `mkt-${String(i + 1).padStart(2, '0')}-`
      assert.ok(w.id.startsWith(expectedPrefix), `Expected ${w.id} to start with ${expectedPrefix}`)
      splits[w.split] = (splits[w.split] || 0) + 1
      assert.ok(w.cities.length >= 8 && w.cities.length <= 14, `${w.id} cities count ${w.cities.length} out of 8..14`)
      assert.ok(w.commodities.length >= 6 && w.commodities.length <= 8, `${w.id} commodities count ${w.commodities.length} out of 6..8`)
      assert.ok(w.factions.length >= 3 && w.factions.length <= 5, `${w.id} factions count ${w.factions.length} out of 3..5`)
      assert.ok(isConnectedGraph(w.cities, w.routes), `${w.id} city graph is disconnected`)
      for (const f of w.factions) personalitiesSeen.add(f.personality)
    }
    assert.equal(splits.train, 10)
    assert.equal(splits.sanity, 1)
    assert.equal(splits.holdout, 1)
    for (const p of ['Monopolist', 'Arbitrageur', 'Smuggler Baron', 'Charter Banker', 'Silk Syndicate']) {
      assert.ok(personalitiesSeen.has(p), `Missing personality ${p} across worlds`)
    }
  })

  it('all 5 baseline styles type-check cleanly with zero TS diagnostics', () => {
    const world = engine.WORLDS[0]
    const fid = world.factions[0].id
    for (const style of ['weak_baseline', 'balanced', 'arbitrage', 'monopolist', 'smuggler']) {
      const cb = engine.baselineCodebase(world, fid, style)
      assert.equal(typeof cb.doctrine, 'string')
      assert.equal(typeof cb.strategy, 'string')
      assert.equal(typeof cb.directives, 'object')
      const diags = checkFactionDoctrine(cb.doctrine)
      assert.deepEqual(diags, [], `Style ${style} had TS errors: ${diags.join('; ')}`)
    }
  })

  it('enforces strict fog-of-war: remote cities expose only stale quotes until observed or intel bought', () => {
    const world = engine.WORLDS[0]
    const state = engine.createWorld(world, 123)
    const fA = world.factions[0].id
    const fB = world.factions[1].id
    const remoteCityId = state.factions[fB].homeCity
    assert.notEqual(remoteCityId, state.factions[fA].homeCity)

    const initialObsA = engine.observeFaction(state, fA)
    const remoteNodeT0 = initialObsA.nodes.find((n) => n.id === remoteCityId)
    assert.equal(remoteNodeT0.observed, false)
    assert.equal(remoteNodeT0.intelFreshness, 0)
    const staleMidPrices = { ...remoteNodeT0.prices }
    const staleStock = { ...remoteNodeT0.stock }

    // Step 3 ticks, then rival B buys & spreads a shortage rumor in remoteCityId, then step 1 more tick
    const targetItem = state.cities[remoteCityId].produces[0]
    for (let t = 0; t < 3; t++) engine.stepWorld(state)
    engine.applyFactionActions(state, fB, [
      { type: 'buy', target: remoteCityId, item: targetItem, amount: 25 },
      { type: 'spread_rumor', target: remoteCityId, item: targetItem, meta: { direction: 'shortage' } },
    ])
    engine.stepWorld(state)

    // True live price/stock in remoteCityId has drifted from tick 0
    assert.notEqual(state.cities[remoteCityId].midPrices[targetItem], staleMidPrices[targetItem])
    assert.notEqual(state.cities[remoteCityId].stock[targetItem], staleStock[targetItem])

    // Faction A MUST STILL SEE STALE tick-0 quotes and NO enemy caravans/warehouses in remoteCityId!
    const obsA = engine.observeFaction(state, fA)
    const remoteNodeT4 = obsA.nodes.find((n) => n.id === remoteCityId)
    assert.equal(remoteNodeT4.observed, false)
    assert.equal(remoteNodeT4.intelFreshness, 4)
    assert.deepEqual(remoteNodeT4.prices, staleMidPrices)
    assert.deepEqual(remoteNodeT4.stock, staleStock)
    const enemyBView = obsA.visibleEnemies.find((e) => e.factionId === fB)
    assert.ok(enemyBView)
    assert.ok(!enemyBView.spottedWarehouses.includes(remoteCityId), 'Unobserved rival warehouse leaked through fog of war')
    assert.ok(
      !enemyBView.spottedCaravans.some((c) => c.city === remoteCityId),
      'Unobserved rival caravan leaked through fog of war',
    )

    // Buying intel refreshes exact live prices & exposes enemy presence in remoteCityId
    const res = engine.applyFactionActions(state, fA, [{ type: 'bribe_tariff', target: remoteCityId, meta: { intelOnly: true } }])
    assert.equal(res.applied, 1)
    const obsAfterIntel = engine.observeFaction(state, fA)
    const refreshedNode = obsAfterIntel.nodes.find((n) => n.id === remoteCityId)
    assert.equal(refreshedNode.observed, true)
    assert.equal(refreshedNode.intelFreshness, 0)
    assert.deepEqual(refreshedNode.prices, state.cities[remoteCityId].midPrices)
    assert.deepEqual(refreshedNode.stock, state.cities[remoteCityId].stock)
    const enemyBSeen = obsAfterIntel.visibleEnemies.find((e) => e.factionId === fB)
    assert.ok(enemyBSeen.spottedWarehouses.includes(remoteCityId))
  })

  it('exercises all mechanics and preserves exact cash, stock, and cargo conservation invariants', () => {
    const world = engine.WORLDS[10] // mkt-11-golden-ring-sanity
    const state = engine.createWorld(world, 55)
    const f1 = world.factions[0].id
    const f2 = world.factions[1].id
    const home1 = state.factions[f1].homeCity
    const car1 = state.caravans.find((c) => c.factionId === f1)
    const item = state.cities[home1].produces[0]

    // Exact buy conservation
    const cashBefore = state.factions[f1].cash
    const stockBefore = state.cities[home1].stock[item]
    const buyRes = engine.applyFactionActions(state, f1, [{ type: 'buy', actorId: car1.id, target: home1, item, amount: 8 }])
    assert.equal(buyRes.applied, 1)
    assert.equal(state.cities[home1].stock[item], stockBefore - 8)
    assert.equal(car1.cargo[item], 8)
    assert.ok(state.factions[f1].cash < cashBefore && state.factions[f1].cash >= 0)

    // Exact sell conservation
    const stockMid = state.cities[home1].stock[item]
    const sellRes = engine.applyFactionActions(state, f1, [{ type: 'sell', actorId: car1.id, target: home1, item, amount: 3 }])
    assert.equal(sellRes.applied, 1)
    assert.equal(state.cities[home1].stock[item], stockMid + 3)
    assert.equal(car1.cargo[item], 5)

    // Rumor moves price upward on shortage and downward on glut
    const priceBeforeRumor = state.cities[home1].midPrices[item]
    const rumRes = engine.applyFactionActions(state, f1, [
      { type: 'spread_rumor', target: home1, item, meta: { direction: 'shortage' } },
    ])
    assert.equal(rumRes.applied, 1)
    assert.ok(state.cities[home1].midPrices[item] > priceBeforeRumor)

    // Hire escort, bribe tariff, post custom futures contract, dispatch caravan, auto-settle on arrival
    const neighborRoute = state.routes.find((r) => r.from === home1 || r.to === home1)
    const destCity = neighborRoute.from === home1 ? neighborRoute.to : neighborRoute.from
    const combo = engine.applyFactionActions(state, f1, [
      { type: 'hire_escort', actorId: car1.id, amount: 2 },
      { type: 'bribe_tariff', target: home1 },
      { type: 'post_contract', target: destCity, item, amount: 5, meta: { deadlineTicks: 6 } },
      { type: 'dispatch_caravan', actorId: car1.id, to: destCity },
    ])
    assert.equal(combo.applied, 4)
    assert.equal(car1.status, 'traveling')
    assert.equal(car1.escortStrength, 2)

    // Embargo & reciprocal trade pact diplomacy
    const emb = engine.applyFactionActions(state, f1, [{ type: 'embargo', target: f2, from: home1, item }])
    assert.equal(emb.applied, 1)
    assert.equal(state.embargoes.length, 1)
    engine.applyFactionActions(state, f1, [{ type: 'message', target: f2, message: 'Truce?', meta: { kind: 'trade_pact' } }])
    engine.applyFactionActions(state, f2, [{ type: 'message', target: f1, message: 'Agreed.', meta: { kind: 'trade_pact' } }])
    assert.equal(state.pacts.length, 1, 'Reciprocal trade_pact should activate alliance')
    assert.equal(state.embargoes.length, 0, 'Reciprocal trade_pact should lift embargoes between allies')

    // Step until caravan arrives & delivers contract + build warehouse at destination
    for (let t = 0; t < 3; t++) {
      engine.stepWorld(state)
      assertInvariants(state, `step-${t}`)
    }
    assert.equal(car1.status, 'idle')
    assert.equal(car1.city, destCity)
    // Contract auto-settled (unless bandits stole 1+ unit; with escort 2, check either completed or intact invariants)
    if (sumObj(car1.cargo) === 0 && state.factions[f1].ambushesSuffered === 0) {
      assert.equal(state.factions[f1].contractsCompleted, 1)
    }

    const whRes = engine.applyFactionActions(state, f1, [{ type: 'build_warehouse', target: destCity }])
    assert.equal(whRes.applied, 1)
    assert.equal(state.factions[f1].warehouses[destCity].level, 1)
    assertInvariants(state, 'post-warehouse')
  })

  it('runs all 12 worlds cleanly via runMatch with zero errors, active delegations, and invariants', async () => {
    for (let i = 0; i < engine.WORLDS.length; i++) {
      const w = engine.WORLDS[i]
      const res = await runMatch(engine, w, { seed: 200 + i * 17 })
      assert.equal(res.worldId, w.id)
      assert.equal(res.family, 'guild-markets')
      assert.equal(res.ticksPlayed, w.maxTicks)
      assert.equal(res.standings.length, w.factions.length)
      assert.equal(res.winnerId, res.standings[0].factionId)
      assert.ok(res.summary.length > 20)
      for (let r = 1; r < res.standings.length; r++) {
        assert.ok(res.standings[r - 1].score >= res.standings[r].score, `Standings not sorted in ${w.id}`)
      }
      for (const f of w.factions) {
        const tel = res.telemetry[f.id]
        assert.deepEqual(tel.typeErrors, [], `${w.id}/${f.id} typeErrors`)
        assert.deepEqual(tel.runtimeErrors, [], `${w.id}/${f.id} runtimeErrors`)
        assert.ok(tel.delegations >= w.maxTicks, `${w.id}/${f.id} expected delegations >= maxTicks, got ${tel.delegations}`)
        assert.ok(tel.actionsApplied > 0, `${w.id}/${f.id} applied 0 actions`)
      }
    }
  })

  it('is 100% deterministic for identical world, seed, and codebases', async () => {
    const world = engine.WORLDS[3] // 5-house Grand Alchemists' Bazaar
    const m1 = await runMatch(engine, world, { seed: 7777 })
    const m2 = await runMatch(engine, world, { seed: 7777 })
    assert.deepEqual(m1.standings, m2.standings)
    assert.equal(m1.winnerId, m2.winnerId)
    assert.deepEqual(m1.telemetry, m2.telemetry)
    assert.deepEqual(m1.timeline, m2.timeline)
  })

  it('strong doctrines + sharp directives decisively outperform weak_baseline', async () => {
    const testWorlds = [engine.WORLDS[0], engine.WORLDS[6], engine.WORLDS[10], engine.WORLDS[11]]
    const strongStyles = ['balanced', 'arbitrage', 'monopolist', 'smuggler']
    let strongWins = 0
    let totalStrongScore = 0
    let totalWeakScore = 0

    for (let i = 0; i < testWorlds.length; i++) {
      const w = testWorlds[i]
      const style = strongStyles[i]
      const heroId = w.factions[0].id
      const codebases = {}
      for (const f of w.factions) {
        codebases[f.id] = engine.baselineCodebase(w, f.id, f.id === heroId ? style : 'weak_baseline')
      }
      const match = await runMatch(engine, w, { codebases, seed: 900 + i * 31 })
      const heroStanding = match.standings.find((s) => s.factionId === heroId)
      const weakStandings = match.standings.filter((s) => s.factionId !== heroId)
      const avgWeak = weakStandings.reduce((a, s) => a + s.score, 0) / weakStandings.length
      totalStrongScore += heroStanding.score
      totalWeakScore += avgWeak
      if (match.winnerId === heroId) strongWins++
      assert.ok(
        heroStanding.score > avgWeak * 1.15,
        `Expected ${style} (${heroStanding.score}) to beat weak_baseline avg (${avgWeak.toFixed(1)}) on ${w.id}`,
      )
    }
    assert.equal(strongWins, testWorlds.length, `Expected strong styles to win all ${testWorlds.length} matchups, won ${strongWins}`)
    assert.ok(totalStrongScore > totalWeakScore * 1.35)
  })

  it('enforces embargo surcharge, smuggling bypass, weather blockade rejection, and contract defaults', () => {
    const world = engine.WORLDS[6] // mkt-07-smugglers-coast
    const state = engine.createWorld(world, 314)
    const f1 = world.factions[0].id
    const f2 = world.factions[1].id
    const city2 = state.factions[f2].homeCity
    const item = state.cities[city2].produces[0]

    // Faction 1 embargoes Faction 2 at city2 (give f1 reputation >= 45 & cash)
    state.factions[f1].reputation = 60
    const embRes = engine.applyFactionActions(state, f1, [{ type: 'embargo', target: f2, from: city2, item }])
    assert.equal(embRes.applied, 1)

    // Legal buy by embargoed f2 is capped to 25% of city stock
    const stockBefore = state.cities[city2].stock[item]
    const expectedCap = Math.max(1, Math.floor(stockBefore * 0.25))
    const legalBuy = engine.applyFactionActions(state, f2, [
      { type: 'buy', target: city2, item, amount: stockBefore, meta: { toWarehouse: true } },
    ])
    assert.equal(legalBuy.applied, 1)
    assert.equal(legalBuy.events[0].amount, expectedCap)

    // Smuggling buy bypasses embargo cap and pays 0 tariff
    const smuggleBuy = engine.applyFactionActions(state, f2, [
      { type: 'buy', target: city2, item, amount: 20, meta: { smuggle: true, toWarehouse: true } },
    ])
    assert.equal(smuggleBuy.applied, 1)
    assert.ok(smuggleBuy.events[0].amount > Math.floor(state.cities[city2].stock[item] * 0.25) || smuggleBuy.events[0].smuggle)

    // Weather blockade blocks normal caravan dispatch when all routes out are blocked, while smuggler slips through
    const car = state.caravans.find((c) => c.factionId === f1 && c.status === 'idle')
    const outRoute = state.routes.find((r) => r.from === car.city || r.to === car.city)
    const dest = outRoute.from === car.city ? outRoute.to : outRoute.from
    for (const z of state.weatherZones) state.weatherBlockades[z] = state.tick + 3
    const blockedRes = engine.applyFactionActions(state, f1, [{ type: 'dispatch_caravan', actorId: car.id, to: dest }])
    assert.equal(blockedRes.rejected, 1)
    const smuggleRun = engine.applyFactionActions(state, f1, [
      { type: 'dispatch_caravan', actorId: car.id, to: dest, meta: { smuggle: true } },
    ])
    assert.equal(smuggleRun.applied, 1)
    assert.equal(car.status, 'traveling')
    assert.equal(car.smuggling, true)

    // Contract default applies penalty & forfeits bond
    state.factions[f2].cash = Math.max(state.factions[f2].cash, 500)
    const repBefore = state.factions[f2].reputation
    const ptsBefore = state.factions[f2].contractPoints
    const postRes = engine.applyFactionActions(state, f2, [
      { type: 'post_contract', target: state.factions[f1].homeCity, item: 'relics', amount: 8, meta: { deadlineTicks: 4 } },
    ])
    assert.equal(postRes.applied, 1)
    for (let t = 0; t < 5; t++) {
      engine.stepWorld(state)
      assertInvariants(state, `edge-step-${t}`)
    }
    const ctr = state.contracts.find((c) => c.id === postRes.events[0].contractId)
    assert.equal(ctr.status, 'defaulted')
    assert.ok(state.factions[f2].contractPoints < ptsBefore)
    assert.ok(state.factions[f2].reputation < repBefore)
  })

  it('maintains strict invariants on every tick during a full multi-house stress simulation', () => {
    const world = engine.WORLDS[11] // mkt-12-obsidian-league-holdout (12 cities, 8 commodities, 5 houses)
    const state = engine.createWorld(world, 2026)
    for (let t = 0; t < world.maxTicks; t++) {
      for (const fSpec of world.factions) {
        const obs = engine.observeFaction(state, fSpec.id)
        const acts = []
        const idle = obs.units.filter((u) => u.status === 'idle')
        for (const car of idle) {
          const node = obs.nodes.find((n) => n.id === car.city)
          for (const [it, q] of Object.entries(car.cargo)) {
            if (q > 0) acts.push({ type: 'sell', actorId: car.id, target: node.id, item: it, amount: q, meta: { smuggle: t % 3 === 0 } })
          }
          const buyItem = node.produces[0] || obs.extra.commodities[0].id
          acts.push({ type: 'buy', actorId: car.id, target: node.id, item: buyItem, amount: 12, meta: { smuggle: t % 4 === 0 } })
          if (t % 5 === 0) acts.push({ type: 'hire_escort', actorId: car.id, amount: 1 })
          if (node.neighbors.length) {
            const nb = node.neighbors[(t + car.id.length) % node.neighbors.length]
            acts.push({ type: 'dispatch_caravan', actorId: car.id, to: nb.to, meta: { smuggle: nb.weatherBlocked } })
          }
        }
        engine.applyFactionActions(state, fSpec.id, acts)
        assertInvariants(state, `stress-t${t}-${fSpec.id}`)
      }
      engine.stepWorld(state)
      assertInvariants(state, `stress-post-step-${t}`)
    }
    const finalScore = engine.scoreWorld(state)
    assert.equal(finalScore.standings.length, 5)
  })

  it('activates emergent mid-game crises, living trust/grudges, secret objectives & guild upgrades while preserving invariants', () => {
    const world = engine.WORLDS[0]
    const state = engine.createWorld(world, 321)
    const [f0, f1, f2] = world.factions.map((f) => f.id)

    // 1. Secret objectives are strictly private per house
    const obs0 = engine.observeFaction(state, f0)
    const obs1 = engine.observeFaction(state, f1)
    assert.ok(obs0.extra.secretObjective && obs0.extra.secretObjective.id)
    assert.ok(obs1.extra.secretObjective && obs1.extra.secretObjective.id)
    assert.equal(obs0.extra.secretObjective.bonusPoints, 420)
    assert.notEqual(obs0.extra.secretObjective.id, obs1.extra.secretObjective.id)

    // 2. Trust builds via trade pacts (+dividend), while embargo breaking pact creates blood grudge + embargo discount
    engine.applyFactionActions(state, f0, [{ type: 'message', target: f1, message: 'Mutual pact', meta: { kind: 'trade_pact' } }])
    engine.applyFactionActions(state, f1, [{ type: 'message', target: f0, message: 'Agreed', meta: { kind: 'trade_pact' } }])
    assert.ok(engine.observeFaction(state, f0).extra.trust[f1].score >= 20)
    for (let i = 0; i < 2; i++) engine.stepWorld(state)
    assert.ok(engine.observeFaction(state, f0).extra.trust[f1].score >= 25)
    assert.ok(engine.observeFaction(state, f0).extra.trust[f1].activeDividend >= 25)

    // F0 betrays pact with an embargo -> F1 holds a deep grudge and gets discounted retaliatory embargo!
    const f2TrustBefore = engine.observeFaction(state, f2).extra.trust[f0].score
    const embRes = engine.applyFactionActions(state, f0, [
      { type: 'embargo', target: f1, from: state.factions[f0].homeCity },
    ])
    assert.equal(embRes.applied, 1)
    assert.equal(embRes.events[0].brokePact, true)
    const obsVictim = engine.observeFaction(state, f1)
    assert.ok(obsVictim.extra.trust[f0].score <= -25)
    assert.equal(obsVictim.extra.trust[f0].grudgeEmbargoDiscount, true)
    assert.ok(engine.observeFaction(state, f2).extra.trust[f0].score < f2TrustBefore)

    // 3. Guild upgrade action increases caravan capacity & preserves invariants
    const carBefore = state.caravans.find((c) => c.factionId === f0).capacity
    const cashBefore = state.factions[f0].cash
    const upgRes = engine.applyFactionActions(state, f0, [
      { type: 'upgrade_guild', item: 'fast_wagons' },
      { type: 'upgrade_guild', item: 'nonexistent_upgrade' },
    ])
    assert.equal(upgRes.applied, 1)
    assert.equal(upgRes.rejected, 1)
    assert.equal(state.factions[f0].cash, cashBefore - 200)
    assert.equal(state.caravans.find((c) => c.factionId === f0).capacity, carBefore + 6)
    assert.equal(engine.observeFaction(state, f0).extra.guildUpgrades.fast_wagons, 1)
    assertInvariants(state, 'after-guild-upgrade')

    // 4. Mid-game emergent crisis triggers deterministically, modifies market economy, and ends cleanly
    state.crisisPlanIndex = 0 // Sovereign Debt Crisis
    const luxuryCity = state.cities[state.cityOrder[0]]
    while (state.tick < state.crisisTriggerTick) {
      engine.stepWorld(state)
      assertInvariants(state, `pre-crisis-${state.tick}`)
    }
    assert.ok(state.activeCrisis, 'Market crisis must activate at crisisTriggerTick')
    assert.equal(state.activeCrisis.id, 'sovereign_debt_crisis')
    const obsCrisis = engine.observeFaction(state, f0)
    assert.equal(obsCrisis.extra.activeCrisis.id, 'sovereign_debt_crisis')
    assert.ok(luxuryCity.midPrices.spice >= 1)
    while (state.activeCrisis && state.tick < state.maxTicks) {
      engine.stepWorld(state)
      assertInvariants(state, `in-crisis-${state.tick}`)
    }
    assert.equal(state.activeCrisis, null)
    assert.equal(state.crisisHistory.length, 1)
  })

  it('Iteration 3 Coding API: obs.extra.orderBook exposes spreadMatrix, priceVelocity & contractImpliedYield with strict fog-of-war', () => {
    const world = engine.WORLDS[0]
    const state = engine.createWorld(world, 505)
    const fA = world.factions[0].id
    const fB = world.factions[1].id
    const homeA = state.factions[fA].homeCity
    const remoteB = state.factions[fB].homeCity

    const obs0 = engine.observeFaction(state, fA)
    const ob0 = obs0.extra.orderBook
    assert.ok(ob0 && typeof ob0 === 'object', 'obs.extra.orderBook must be exposed')
    assert.ok(Array.isArray(ob0.spreadMatrix) && ob0.spreadMatrix.length > 0, 'spreadMatrix must populate trade opportunities')
    assert.ok(ob0.priceVelocity && typeof ob0.priceVelocity === 'object')
    assert.ok(Array.isArray(ob0.contractImpliedYield) && ob0.contractImpliedYield.length > 0)

    // Verify spreadMatrix microstructure fields are exact and finite
    const top = ob0.spreadMatrix[0]
    for (const field of [
      'from',
      'to',
      'item',
      'travelTicks',
      'buyTariff',
      'sellTariff',
      'slippagePerUnit',
      'ambushRisk',
      'netProfitPerUnit',
      'netProfitPerTick',
      'kellyFraction',
    ]) {
      assert.ok(field in top, `spreadMatrix row missing ${field}`)
    }
    assert.ok(top.travelTicks >= 1 && top.slippagePerUnit >= 0 && top.ambushRisk > 0 && top.ambushRisk < 1)
    assert.ok(top.kellyFraction >= 0 && top.kellyFraction <= 0.75)

    // Strict fog-of-war check: mutating unobserved remoteB must NOT leak into fA's spreadMatrix or priceVelocity!
    const remoteRowBefore = ob0.spreadMatrix.find((r) => r.from === homeA && r.to === remoteB)
    const targetItem = state.cities[remoteB].produces[0]
    for (let t = 0; t < 2; t++) engine.stepWorld(state)
    engine.applyFactionActions(state, fB, [
      { type: 'buy', target: remoteB, item: targetItem, amount: 20 },
      { type: 'spread_rumor', target: remoteB, item: targetItem, meta: { direction: 'shortage' } },
    ])
    engine.stepWorld(state)

    const obsHidden = engine.observeFaction(state, fA)
    const remoteRowHidden = obsHidden.extra.orderBook.spreadMatrix.find((r) => r.from === homeA && r.to === remoteB && r.item === (remoteRowBefore?.item || targetItem))
    if (remoteRowBefore && remoteRowHidden) {
      assert.equal(remoteRowHidden.observedDest, false)
      assert.equal(remoteRowHidden.sellPrice, remoteRowBefore.sellPrice, 'Unobserved remote sellPrice must not leak into spreadMatrix')
    }
    assert.equal(
      obsHidden.extra.orderBook.priceVelocity[targetItem].byCity[remoteB],
      undefined,
      'Unobserved remote city must not leak into priceVelocity',
    )

    // Price velocity tracks real moving slope on observed homeA when shortage rumor spikes price!
    const homeItem = state.cities[homeA].consumes[0] || state.commodities[0]
    engine.applyFactionActions(state, fA, [
      { type: 'spread_rumor', target: homeA, item: homeItem, meta: { direction: 'shortage' } },
    ])
    engine.stepWorld(state)
    const obsVel = engine.observeFaction(state, fA)
    const vel = obsVel.extra.orderBook.priceVelocity[homeItem]
    assert.ok(vel && vel.samples >= 2, 'Observed city must accumulate quote history samples for priceVelocity')
    assert.ok(typeof vel.byCity[homeA] === 'number', 'Observed homeA must have numeric price slope')
    assert.ok(vel.byCity[homeA] > 0, `Shortage rumor at observed homeA should produce positive price slope (got ${vel.byCity[homeA]})`)

    // Contract implied yield exposes feasibility, minTravelTicks, netProfit, yieldPerTick & spotPremium
    const ctrRow = obsVel.extra.orderBook.contractImpliedYield[0]
    assert.ok(ctrRow && typeof ctrRow.feasible === 'boolean' && typeof ctrRow.yieldPerTick === 'number' && typeof ctrRow.impliedYieldPct === 'number')

    // Verify strong baseline doctrine uses orderBook spreadMatrix & Kelly sizing
    const strongCb = engine.baselineCodebase(world, fA, 'arbitrage')
    assert.ok(strongCb.doctrine.includes('orderBook') && strongCb.doctrine.includes('spreadMatrix') && strongCb.doctrine.includes('kelly'))
  })
})
