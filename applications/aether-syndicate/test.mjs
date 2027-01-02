// Comprehensive test suite for Aether Syndicate: Living Clockwork Metropolis.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DISTRICT_IDS,
  RESOURCE_IDS,
  GUILD_IDS,
  createCity,
  executeGuildAction,
  advanceCityShift,
  applyGazetteEvent,
  checkVictory,
  recomputeMarketPrices,
  matchRestingLimitOrders,
  computeOrderBook,
  computeSpreadBacktest,
  computeAllBacktests,
  computeTakeoverTargets,
  shiftCentralBankRate,
  computeArbitrageRoutes,
  computeFactoryDagMargins,
  computeCouncilBillForecast,
  computeFuturesViews,
  computeRailStatus,
  disruptRailCorridor,
  settleDueFutures,
  buildGuildObservation,
} from './city.mjs'
import { SEED_DOCTRINES, createMetropolisSession, installGuildHelpers, composeDoctrine } from './agents.mjs'
import { run } from '../routines/sandbox.mjs'
import { createAetherServer } from './server.mjs'

// Ensure unit tests run deterministically offline unless explicitly overridden
process.env.AETHER_MODEL ??= 'off'

test('1. Exact city engine: 6 districts, 5 resources, trade, workshops, airships, lobbying, guards & sabotage', () => {
  const city = createCity({ seed: 4181 })
  assert.equal(Object.keys(city.districts).length, 6)
  for (const id of DISTRICT_IDS) assert.ok(city.districts[id])
  assert.equal(RESOURCE_IDS.length, 5)
  assert.equal(GUILD_IDS.length, 4)

  // Buy cheap aether in Underworks
  const beforeCrowns = city.guilds.meridian.crowns
  const buyRes = executeGuildAction(city, 'meridian', { type: 'buy', districtId: 'underworks', resource: 'aether', qty: 3 })
  assert.equal(buyRes.ok, true)
  assert.ok(city.guilds.meridian.crowns < beforeCrowns)
  assert.equal(city.guilds.meridian.inventory.aether, 6)

  // Sell clockwork in Spire
  const sellRes = executeGuildAction(city, 'meridian', { type: 'sell', districtId: 'spire', resource: 'clockwork', qty: 1 })
  assert.equal(sellRes.ok, true)
  assert.ok(sellRes.deltaCrowns > 0)

  // Dispatch courier airship & settle arrival
  const shipRes = executeGuildAction(city, 'meridian', {
    type: 'dispatchAirship',
    fromDistrict: 'exchange',
    toDistrict: 'spire',
    resource: 'clockwork',
    qty: 1,
  })
  assert.equal(shipRes.ok, true)
  assert.equal(city.airships.length, 1)
  advanceCityShift(city)
  assert.equal(city.airships.length, 0)

  // Build Clockwork Mill in Foundry
  city.guilds.meridian.crowns = 300
  city.guilds.meridian.inventory.brass = 5
  city.guilds.meridian.inventory.aether = 3
  const buildRes = executeGuildAction(city, 'meridian', { type: 'buildWorkshop', districtId: 'foundry', kind: 'clockwork_mill' })
  assert.equal(buildRes.ok, true)
  assert.ok(city.workshops.some((w) => w.guildId === 'meridian' && w.districtId === 'foundry' && w.kind === 'clockwork_mill'))

  // Strike & guard stabilization
  city.districts.foundry.unrest = 76
  city.districts.foundry.strike = true
  const guardRes = executeGuildAction(city, 'meridian', { type: 'hireGuard', districtId: 'foundry', count: 2 })
  assert.equal(guardRes.ok, true)
  assert.equal(city.districts.foundry.strike, false)

  // Lobby High Council to lower tariffs
  city.council.tariffRate = 0.28
  const lobbyRes = executeGuildAction(city, 'meridian', { type: 'lobbyCouncil', proposal: 'lower_tariffs', spend: 60 })
  assert.equal(lobbyRes.ok, true)
  assert.ok(city.council.tariffRate < 0.28)

  // Sabotage rival guild
  city.guilds.meridian.crowns = 120
  const sabRes = executeGuildAction(city, 'meridian', { type: 'sabotage', targetGuildId: 'velvet', districtId: 'spire' })
  assert.equal(sabRes.ok, true)
  assert.ok(city.guilds.meridian.heat > 0)

  // Gazette event application
  const prevStock = city.districts.underworks.market.aether.stock
  applyGazetteEvent(city, {
    headline: 'AETHER SURGE',
    subline: 'Wells overflow.',
    rumor: 'Cheap aether!',
    eventKind: 'aether_surge',
    focusDistrict: 'underworks',
    spotlightGuild: 'meridian',
  })
  assert.ok(city.districts.underworks.market.aether.stock >= prevStock)
})

test('2. Win conditions: 1,000 Civic Standing and Day 16 Lord Mayor Seal', () => {
  const c1 = createCity({ seed: 100 })
  c1.guilds.meridian.standing = 1005
  const v1 = checkVictory(c1)
  assert.equal(v1.winner, 'meridian')

  const c2 = createCity({ seed: 101 })
  c2.day = 17
  c2.guilds.velvet.standing = 740
  c2.guilds.meridian.standing = 690
  const v2 = checkVictory(c2)
  assert.equal(v2.winner, 'velvet')
})

test('3. All 4 Guild seed doctrines pass TypeScript check + all 5 core urban rehearsals in Native V8', async () => {
  const session = createMetropolisSession({ seed: 4181 })
  try {
    for (const guildId of GUILD_IDS) {
      const report = await session.verifyDoctrine(guildId, SEED_DOCTRINES[guildId])
      assert.equal(report.ok, true, `${guildId} seed failed: ${report.problems.join('; ')}`)
      assert.equal(report.results.length, 5)
      assert.ok(report.results.every((r) => r.ok))
    }

    // Rejects syntax / type errors
    const badType = await session.verifyDoctrine('meridian', `ctx.nonExistentMethod(123);`)
    assert.equal(badType.ok, false)
    assert.ok(badType.problems.length > 0)

    // Rejects overdrafting crowns
    const badOverdraft = await session.verifyDoctrine('meridian', `ctx.buy('spire', 'influence', 12);`)
    assert.equal(badOverdraft.ok, false)

    // Rejects unchanged code when requireChange=true
    const unchanged = await session.verifyDoctrine('meridian', SEED_DOCTRINES.meridian, {
      before: SEED_DOCTRINES.meridian,
      requireChange: true,
    })
    assert.equal(unchanged.ok, false)
  } finally {
    await session.close()
  }
})

test('4. Standing Order Forge, 5+1 Rehearsals, Diff, Rollback, Parley & Multi-Day Progression', async () => {
  const session = createMetropolisSession({ seed: 555 })
  try {
    // Standing order matching the showcase scenario
    const orderText =
      'Buy raw aether in Underworks whenever below 14 crowns, refine clockwork in Foundry, and bribe the Council if tariffs exceed 20%'
    const forged = await session.submitStandingOrder({ order: orderText, apply: true })
    assert.equal(forged.ok, true, `Order failed: ${JSON.stringify(forged.rehearsal?.problems)}`)
    assert.equal(forged.enacted, true)
    assert.equal(forged.revision.version, 2)
    assert.equal(forged.rehearsal.results.length, 6)
    assert.ok(forged.rehearsal.results.every((r) => r.ok))
    assert.ok(forged.diff.some((d) => d.kind === 'add'))

    // Preview + enact flow
    const preview = await session.submitStandingOrder({
      order: 'Smuggle elixirs in Underworks when contraband ban is off',
      apply: false,
    })
    assert.equal(preview.ok, true)
    assert.equal(preview.enacted, false)
    const enacted = await session.updateCode({ enactProposal: true })
    assert.equal(enacted.ok, true)
    assert.equal(enacted.revision.version, 3)

    // Rollback to v1
    const rb = session.rollbackCode(1)
    assert.equal(rb.ok, true)
    assert.equal(rb.revision.version, 1)

    // Live Parley with Ironwrights & Velvet Ledger
    const p1 = await session.parleyWithGuild({
      rivalId: 'ironwrights',
      message: 'Let us sign a sky-rail trade cartel and share Foundry brass margins.',
    })
    assert.equal(p1.ok, true)
    assert.equal(p1.outcome.pactChange, 'cartel')

    const p2 = await session.parleyWithGuild({
      rivalId: 'velvet',
      message: 'We will crush and sabotage your Spire operations!',
    })
    assert.equal(p2.ok, true)
    assert.equal(p2.outcome.pactChange, 'rivalry')

    // Advance 8 shifts (2 full days -> Day 3 triggers Gazette + Rival adaptation!)
    for (let i = 0; i < 8; i++) {
      const step = await session.stepShift()
      assert.equal(step.ok, true)
    }
    const pub = session.getPublicState()
    assert.equal(pub.day, 3)
    assert.ok(pub.gazettes.length >= 3, 'Should have published daily gazettes')
    assert.ok(pub.recentDecisions.length > 0, 'Should have recorded ctx.decide / ctx.delegate decisions')
    assert.ok(
      pub.codebases.ironwrights.current.version >= 2,
      'Ironwrights should have adapted its TypeScript doctrine on Day 3',
    )
  } finally {
    await session.close()
  }
})

test('5. HTTP server integration: all API routes & static frontend assets', async () => {
  const { server, shutdown } = createAetherServer({ seed: 777, autoTick: false })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const base = `http://127.0.0.1:${port}`

  try {
    const req = async (path, method = 'GET', body = null) => {
      const res = await fetch(base + path, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined,
      })
      return { status: res.status, text: await res.text(), ct: res.headers.get('content-type') || '' }
    }

    const health = await req('/api/health')
    assert.equal(health.status, 200)
    assert.equal(JSON.parse(health.text).game, 'aether-syndicate')

    const state = await req('/api/state')
    assert.equal(state.status, 200)
    assert.equal(JSON.parse(state.text).districts.length, 6)

    const pause = await req('/api/pause', 'POST', { paused: true })
    assert.equal(pause.status, 200)
    assert.equal(JSON.parse(pause.text).paused, true)

    const speed = await req('/api/speed', 'POST', { speed: 4 })
    assert.equal(speed.status, 200)
    assert.equal(JSON.parse(speed.text).speed, 4)

    const step = await req('/api/step', 'POST', {})
    assert.equal(step.status, 200)
    assert.equal(JSON.parse(step.text).state.tick, 1)

    const order = await req('/api/order', 'POST', {
      order: 'Buy raw aether in Underworks below 14 crowns and lobby the Council when tariffs exceed 20%',
      apply: true,
    })
    assert.equal(order.status, 200)
    assert.equal(JSON.parse(order.text).revision.version, 2)

    const parley = await req('/api/parley', 'POST', {
      rivalId: 'soot',
      message: 'Let us strike a truce in Underworks.',
    })
    assert.equal(parley.status, 200)
    assert.equal(JSON.parse(parley.text).ok, true)

    const codeEdit = await req('/api/code', 'POST', {
      code: SEED_DOCTRINES.meridian + '\n// verified manual edit',
      note: 'Manual verification',
    })
    assert.equal(codeEdit.status, 200)
    assert.equal(JSON.parse(codeEdit.text).revision.version, 3)

    const rollback = await req('/api/rollback', 'POST', { version: 1 })
    assert.equal(rollback.status, 200)
    assert.equal(JSON.parse(rollback.text).revision.version, 1)

    const reset = await req('/api/new', 'POST', { seed: 999 })
    assert.equal(reset.status, 200)
    assert.equal(JSON.parse(reset.text).state.seed, 999)

    // Static assets
    for (const [asset, expected] of [
      ['/', 'AETHER SYNDICATE'],
      ['/style.css', '--brass'],
      ['/city.js', 'MetropolisRenderer'],
      ['/app.js', '/api/order'],
    ]) {
      const r = await req(asset)
      assert.equal(r.status, 200, `Failed to fetch ${asset}`)
      assert.ok(r.text.includes(expected), `${asset} missing expected content`)
    }
  } finally {
    await shutdown()
    await new Promise((resolve) => server.close(resolve))
  }
})

test('6. Market Microstructure & Limit Order Book: orderBook(), VWAP-6, slope & automatic resting limit-order matching', async () => {
  const city = createCity({ seed: 4181 })
  // Advance a few shifts to build multi-tick VWAP & momentum slope history
  for (let i = 0; i < 4; i++) advanceCityShift(city)

  const bookBefore = computeOrderBook(city, 'underworks', 'aether')
  assert.equal(bookBefore.districtId, 'underworks')
  assert.equal(bookBefore.resource, 'aether')
  assert.ok(bookBefore.bids.length >= 3 && bookBefore.asks.length >= 3)
  assert.ok(bookBefore.midPrice > 0)
  assert.ok(bookBefore.spreadBps >= 0)
  assert.ok(bookBefore.vwap6 > 0)
  assert.equal(typeof bookBefore.slope, 'number')

  // Post a resting BUY limit order strictly below current ask so it rests on the book
  const restPrice = Math.max(4, bookBefore.bestAsk - 3)
  const placeRes = executeGuildAction(city, 'meridian', {
    type: 'placeLimitOrder',
    districtId: 'underworks',
    resource: 'aether',
    side: 'buy',
    qty: 2,
    limitPrice: restPrice,
  })
  assert.equal(placeRes.ok, true)
  assert.equal(city.limitOrders.length, 1)

  // Verify resting guild order is merged into orderBook() depth
  const bookWithOrder = computeOrderBook(city, 'underworks', 'aether')
  const level = bookWithOrder.bids.find((l) => l.price === restPrice)
  assert.ok(level && level.guildQty >= 2, 'Resting limit order should appear in orderBook bids with guildQty')

  // Crash Underworks aether price across restPrice -> automatic matching fills the resting order!
  const beforeInv = city.guilds.meridian.inventory.aether
  city.districts.underworks.market.aether.buy = restPrice - 1
  const fills = matchRestingLimitOrders(city)
  assert.equal(fills.length, 1)
  assert.equal(fills[0].side, 'buy')
  assert.equal(fills[0].qty, 2)
  assert.equal(city.guilds.meridian.inventory.aether, beforeInv + 2)
  assert.equal(city.limitOrders.length, 0)

  // Verify ctx.market.orderBook() & ctx.market.placeLimitOrder() inside the Native V8 sandbox
  const obs = buildGuildObservation(city, 'meridian', [])
  const script = composeDoctrine(`
    const bk = ctx.market.orderBook('underworks', 'aether');
    if (!bk || bk.midPrice <= 0 || bk.vwap6 <= 0 || bk.bids.length < 3 || bk.asks.length < 3) {
      throw new Error('Invalid orderBook');
    }
    const bidPx = Math.max(5, bk.bestAsk - 1);
    ctx.market.placeLimitOrder('underworks', 'aether', 'buy', 2, bidPx);
  `)
  const out = await run(script, obs, { install: installGuildHelpers, steps: 600, memoryMB: 14 })
  assert.equal(out.kind, 'done')
  assert.equal(out.value.length, 1)
  assert.equal(out.value[0].type, 'placeLimitOrder')
  assert.equal(out.value[0].side, 'buy')
})

test('7. Arbitrage Routes, Factory DAG Margins & Council Bill Forecast inside Native V8 + regulatory lobbying swing', async () => {
  const city = createCity({ seed: 4181 })
  const routes = computeArbitrageRoutes(city, 'meridian')
  assert.ok(routes.length > 20)
  assert.ok(routes[0].profitPerCrown >= routes[routes.length - 1].profitPerCrown)
  assert.equal(typeof routes[0].smuggleRiskAdjustedEV, 'number')

  const margins = computeFactoryDagMargins(city, 'meridian')
  assert.equal(margins.length, 5)
  assert.ok(margins[0].netMarginPerTick >= margins[margins.length - 1].netMarginPerTick)
  assert.ok(margins.some((m) => m.kind === 'clockwork_mill' && m.stages.includes('clockwork') && m.stages.includes('influence')))
  assert.ok(margins.some((m) => m.kind === 'elixir_alembic' && m.stages.includes('aether') && m.stages.includes('elixirs')))

  const forecastBefore = computeCouncilBillForecast(city, 'meridian')
  assert.equal(forecastBefore.totalSeats, 11)
  assert.ok(forecastBefore.minLobbySpendToSwing >= 35)
  assert.equal(forecastBefore.yesVotes + forecastBefore.noVotes, 11)

  // Lobby against the upcoming High Foundry Tariff Act to swing vote margin downward
  city.guilds.meridian.crowns = 300
  const lobbyRes = executeGuildAction(city, 'meridian', {
    type: 'lobbyCouncil',
    proposal: forecastBefore.recommendedProposal,
    spend: forecastBefore.minLobbySpendToSwing,
  })
  assert.equal(lobbyRes.ok, true)
  const forecastAfter = computeCouncilBillForecast(city, 'meridian')
  assert.ok(forecastAfter.yesVotes < forecastBefore.yesVotes, 'Lobbying should reduce YES votes on tariff hike bill')

  // Verify ctx.market.arbitrageRoutes(), ctx.factory.dagMargins(), and ctx.council.billForecast() in Native V8
  const obs = buildGuildObservation(city, 'meridian', [])
  const script = composeDoctrine(`
    const arbs = ctx.market.arbitrageRoutes();
    const dags = ctx.factory.dagMargins();
    const bill = ctx.council.billForecast();
    if (!arbs.length || !dags.length || bill.totalSeats !== 11) throw new Error('Missing quant APIs');
    const top = arbs[0];
    if (ctx.budget() >= bill.minLobbySpendToSwing) {
      ctx.lobbyCouncil(bill.recommendedProposal, bill.minLobbySpendToSwing);
    }
    if (ctx.budget() >= top.buyPrice * 2) {
      ctx.buy(top.fromDistrict, top.resource, 2);
    }
  `)
  const out = await run(script, obs, { install: installGuildHelpers, steps: 600, memoryMB: 14 })
  assert.equal(out.kind, 'done')
  assert.ok(out.value.some((a) => a.type === 'lobbyCouncil'))
  assert.ok(out.value.some((a) => a.type === 'buy'))
})

test('8. Continuous Live Coding Loop (createLiveCodingLoop), regime triggers & /api/coding-stream HTTP route', async () => {
  const { server, session, shutdown } = createAetherServer({ seed: 888, autoTick: false })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const base = `http://127.0.0.1:${port}`

  try {
    // Direct live coding loop trigger for House Meridian on contraband ban regime shift
    const trig = await session.triggerLiveCoding('meridian', 'contraband_ban_passed', { tariffRate: 0.24 }, { force: true })
    assert.equal(trig.ok, true)
    assert.equal(trig.rev.version, 2)
    assert.ok(session.stores.meridian.code().includes('ctx.council.billForecast'))
    assert.ok(session.codingLoops.meridian.status().acceptedSyntheses >= 1)

    // Trigger via HTTP POST /api/coding-trigger for Velvet Ledger on arbitrage spike
    const postRes = await fetch(`${base}/api/coding-trigger`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ guildId: 'velvet', reason: 'arbitrage_spread_spike' }),
    })
    assert.equal(postRes.status, 200)
    const postJson = await postRes.json()
    assert.equal(postJson.ok, true)
    assert.ok(postJson.state.codebases.velvet.current.version >= 2)

    // Verify GET /api/coding-stream JSON payload
    const streamRes = await fetch(`${base}/api/coding-stream`)
    assert.equal(streamRes.status, 200)
    const streamJson = await streamRes.json()
    assert.equal(streamJson.ok, true)
    assert.ok(streamJson.stream.length >= 2)
    assert.ok(streamJson.topArbitrage.length >= 1)
    assert.ok(streamJson.topDagMargins.length === 5)
    assert.equal(streamJson.billForecast.totalSeats, 11)
    assert.ok(streamJson.loops.meridian.acceptedSyntheses >= 1)
    assert.ok(streamJson.loops.velvet.acceptedSyntheses >= 1)

    // Verify GET /api/state includes all Iteration 2 trading terminal & coding stream fields
    const stateRes = await fetch(`${base}/api/state`)
    assert.equal(stateRes.status, 200)
    const stateJson = await stateRes.json()
    assert.ok(stateJson.orderBooks.exchange.clockwork.vwap6 > 0)
    assert.ok(Array.isArray(stateJson.arbitrageRoutes) && stateJson.arbitrageRoutes.length > 0)
    assert.ok(Array.isArray(stateJson.dagMargins) && stateJson.dagMargins.length === 5)
    assert.ok(stateJson.billForecast && stateJson.billForecast.totalSeats === 11)
    assert.ok(Array.isArray(stateJson.codingStream) && stateJson.codingStream.length >= 2)
  } finally {
    await shutdown()
    await new Promise((resolve) => server.close(resolve))
  }
})

test('9. Exchange Futures Contracts, Credit Margin, Hedged Delivery & Short-Squeeze Liquidation', async () => {
  const city = createCity({ seed: 4181 })

  // 1. Covered / hedged future delivery by House Meridian
  city.guilds.meridian.crowns = 260
  city.guilds.meridian.inventory.clockwork = 4
  const writeHedge = executeGuildAction(city, 'meridian', {
    type: 'writeFuture',
    resource: 'clockwork',
    qty: 2,
    strikePrice: 38,
    dueDay: 2,
  })
  assert.equal(writeHedge.ok, true)
  assert.equal(city.futures.length, 1)
  assert.ok(city.guilds.meridian.marginLocked >= 12)

  const fViews = computeFuturesViews(city, 'meridian')
  assert.equal(fViews.length, 1)
  assert.equal(fViews[0].coveredByInventory, true)
  assert.equal(fViews[0].shortSqueezeRisk, 0)

  // Advance to Day 2 -> settle covered future cleanly
  const crownsBeforeSettle = city.guilds.meridian.crowns
  const standingBeforeSettle = city.guilds.meridian.standing
  city.day = 2
  const settledHedge = settleDueFutures(city)
  assert.equal(settledHedge.length, 1)
  assert.equal(settledHedge[0].shortSqueeze, false)
  assert.equal(city.guilds.meridian.inventory.clockwork, 2)
  assert.equal(city.guilds.meridian.marginLocked, 0)
  assert.ok(city.guilds.meridian.crowns > crownsBeforeSettle)
  assert.ok(city.guilds.meridian.standing > standingBeforeSettle)

  // 2. Uncovered naked short by Soot Syndicate -> cornered market triggers SHORT SQUEEZE!
  city.day = 2
  city.guilds.soot.crowns = 220
  city.guilds.soot.standing = 180
  city.guilds.soot.inventory.elixirs = 0
  city.guilds.velvet.inventory.elixirs = 5 // Velvet becomes long counterparty
  const writeNaked = executeGuildAction(city, 'soot', {
    type: 'writeFuture',
    resource: 'elixirs',
    qty: 3,
    strikePrice: 36,
    dueDay: 3,
  })
  assert.equal(writeNaked.ok, true)

  // Corner elixirs in Exchange/Spire so spot surges well above strikePrice
  city.districts.exchange.market.elixirs.stock = 3
  city.districts.exchange.market.elixirs.demand = 42
  recomputeMarketPrices(city)

  const preSqueezeViews = computeFuturesViews(city, 'soot')
  assert.equal(preSqueezeViews[0].coveredByInventory, false)
  assert.ok(preSqueezeViews[0].shortSqueezeRisk > 0.4)

  const velvetCrownsBefore = city.guilds.velvet.crowns
  const sootStandingBefore = city.guilds.soot.standing
  city.day = 3
  const settledSqueeze = settleDueFutures(city)
  assert.equal(settledSqueeze.length, 1)
  assert.equal(settledSqueeze[0].shortSqueeze, true)
  assert.ok(settledSqueeze[0].writerPnl < 0)
  assert.ok(city.guilds.soot.standing < sootStandingBefore, 'Short squeeze must slash writer standing')
  assert.ok(city.guilds.velvet.crowns > velvetCrownsBefore, 'Long counterparty should collect squeeze windfall')
  assert.ok(city.shortSqueezes.length >= 1)
  assert.ok(city.tickerEvents.some((e) => e.kind === 'short_squeeze'))

  // 3. Verify ctx.market.writeFuture() and ctx.market.futures() inside Native V8 sandbox
  city.guilds.meridian.crowns = 250
  city.guilds.meridian.inventory.clockwork = 3
  const obs = buildGuildObservation(city, 'meridian', [])
  const script = composeDoctrine(`
    const open = ctx.market.futures();
    if (!Array.isArray(open)) throw new Error('futures() not array');
    const spot = ctx.price('exchange', 'clockwork', 'buy');
    ctx.market.writeFuture('clockwork', 2, spot + 2, Math.min(ctx.maxDays, ctx.day + 2));
  `)
  const out = await run(script, obs, { install: installGuildHelpers, steps: 600, memoryMB: 14 })
  assert.equal(out.kind, 'done')
  assert.equal(out.value.length, 1)
  assert.equal(out.value[0].type, 'writeFuture')
  assert.equal(out.value[0].resource, 'clockwork')
})

test('10. Sky-Rail Line Disruptions (3x delay), Guild Freight Insurance & Council Subsidy Repair', async () => {
  const city = createCity({ seed: 4181 })
  city.guilds.meridian.crowns = 300
  city.guilds.meridian.inventory.clockwork = 6

  // Disrupt direct corridor foundry <-> exchange
  const corr = disruptRailCorridor(city, 'foundry', 'exchange', { cause: 'storm', shifts: 4 })
  assert.equal(corr.status, 'congested')
  assert.equal(corr.delayMult, 3)

  const rails = computeRailStatus(city, 'meridian')
  assert.equal(rails.length, 10)
  assert.equal(rails[0].status, 'congested')
  assert.equal(rails[0].delayMult, 3)

  // Uninsured airship across congested corridor suffers tripled 3-shift delay!
  const slowShip = executeGuildAction(city, 'meridian', {
    type: 'dispatchAirship',
    fromDistrict: 'foundry',
    toDistrict: 'exchange',
    resource: 'clockwork',
    qty: 2,
  })
  assert.equal(slowShip.ok, true)
  assert.equal(slowShip.shiftsLeft, 3, 'Congested direct corridor must triple freight delay from 1 to 3 shifts')
  assert.equal(slowShip.congestedDelay, true)

  // Purchase Guild Freight Insurance on foundry <-> exchange -> bypasses congestion + storm indemnity!
  const insRes = executeGuildAction(city, 'meridian', {
    type: 'insureCorridor',
    fromDistrict: 'foundry',
    toDistrict: 'exchange',
  })
  assert.equal(insRes.ok, true)
  const fastShip = executeGuildAction(city, 'meridian', {
    type: 'dispatchAirship',
    fromDistrict: 'foundry',
    toDistrict: 'exchange',
    resource: 'clockwork',
    qty: 2,
  })
  assert.equal(fastShip.ok, true)
  assert.equal(fastShip.shiftsLeft, 1, 'Insured corridor should bypass 3x congestion delay')
  assert.equal(fastShip.congestedDelay, false)

  // Council skyrail_subsidy lobbying repairs all congested corridors city-wide
  const repairRes = executeGuildAction(city, 'meridian', {
    type: 'lobbyCouncil',
    proposal: 'skyrail_subsidy',
    spend: 55,
  })
  assert.equal(repairRes.ok, true)
  assert.ok(computeRailStatus(city, 'meridian').every((c) => c.status === 'clear'))

  // Verify ctx.market.railStatus() & ctx.market.insureCorridor() inside Native V8 sandbox
  disruptRailCorridor(city, 'exchange', 'spire', { cause: 'sabotage', shifts: 4 })
  const obs = buildGuildObservation(city, 'meridian', [])
  const script = composeDoctrine(`
    const jam = ctx.market.railStatus().find((c) => c.status === 'congested' && !c.insured);
    if (!jam) throw new Error('Expected congested rail');
    ctx.market.insureCorridor(jam.from, jam.to);
  `)
  const out = await run(script, obs, { install: installGuildHelpers, steps: 600, memoryMB: 14 })
  assert.equal(out.kind, 'done')
  assert.equal(out.value[0].type, 'insureCorridor')
})

test('11. Whistleblower & Audit Leaks, Watchman Crackdown, Standing Order Forge & Iteration 3 API/UI', async () => {
  const city = createCity({ seed: 4181 })
  city.guilds.meridian.crowns = 240
  city.guilds.soot.heat = 52
  city.guilds.soot.standing = 200
  city.guilds.soot.crowns = 200
  const watchBefore = city.districts.underworks.watchmen

  // High-heat whistleblower leak slashes rival standing & triggers Watch crackdown
  const leak = executeGuildAction(city, 'meridian', { type: 'whistleblow', targetGuildId: 'soot' })
  assert.equal(leak.ok, true)
  assert.equal(leak.exposed, true)
  assert.ok(city.guilds.soot.standing < 160)
  assert.ok(city.guilds.soot.crowns < 200)
  assert.ok(city.districts.underworks.watchmen > watchBefore)
  assert.equal(city.council.contrabandBan, true)
  assert.ok(city.tickerEvents.some((e) => e.kind === 'whistleblow'))

  // Weak dossier against low-heat rival backfires slightly
  city.guilds.ironwrights.heat = 6
  const weak = executeGuildAction(city, 'meridian', { type: 'whistleblow', targetGuildId: 'ironwrights' })
  assert.equal(weak.ok, true)
  assert.equal(weak.exposed, false)

  // Verify ctx.council.whistleblow() inside Native V8 sandbox
  city.guilds.soot.heat = 48
  const obs = buildGuildObservation(city, 'meridian', [])
  const script = composeDoctrine(`
    const hot = ctx.rivals.find((r) => r.heat >= 25);
    if (!hot) throw new Error('Expected high-heat rival');
    ctx.council.whistleblow(hot.id);
  `)
  const out = await run(script, obs, { install: installGuildHelpers, steps: 600, memoryMB: 14 })
  assert.equal(out.kind, 'done')
  assert.equal(out.value[0].type, 'whistleblow')
  assert.equal(out.value[0].targetGuildId, 'soot')

  // Verify Standing Order Forge + HTTP state & UI assets include Iteration 3 features
  const { server, session, shutdown } = createAetherServer({ seed: 909, autoTick: false })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const base = `http://127.0.0.1:${port}`
  try {
    const forged = await session.submitStandingOrder({
      order: 'Write clockwork futures contracts, whistleblow on high-heat rivals, and insure congested sky-rail corridors',
      apply: true,
    })
    assert.equal(forged.ok, true, `Forge failed: ${JSON.stringify(forged.rehearsal?.problems)}`)
    assert.equal(forged.rehearsal.results.length, 6)
    assert.ok(forged.rehearsal.results.every((r) => r.ok))

    const stateRes = await fetch(`${base}/api/state`)
    const stateJson = await stateRes.json()
    assert.ok(Array.isArray(stateJson.futures))
    assert.ok(Array.isArray(stateJson.railCorridors) && stateJson.railCorridors.length === 10)
    assert.ok(Array.isArray(stateJson.tickerEvents) && stateJson.tickerEvents.length >= 1)

    const html = await (await fetch(`${base}/`)).text()
    assert.ok(html.includes('tickerTapeTrack'))
    assert.ok(html.includes('futuresLedger'))
    assert.ok(html.includes('railStatusStrip'))
  } finally {
    await shutdown()
    await new Promise((resolve) => server.close(resolve))
  }
})

test('12. Quant Backtest Simulator (backtestSpread 6-shift replay) & Programmatic Cartel Collusion', async () => {
  const city = createCity({ seed: 4181 })

  // 1. Deterministic 6-shift replay invariants
  const bt1 = computeSpreadBacktest(city, 'clockwork', 'exchange')
  const bt2 = computeSpreadBacktest(city, 'clockwork', 'exchange')
  assert.deepEqual(bt1, bt2, 'backtestSpread must be 100% deterministic')
  assert.equal(bt1.sampleShifts, 6)
  assert.ok(bt1.meanReversionScore >= 0.05 && bt1.meanReversionScore <= 0.99)
  assert.equal(typeof bt1.sharpeProxy, 'number')
  assert.ok(bt1.optimalBuyBand >= 4)
  assert.ok(bt1.optimalSellBand > bt1.optimalBuyBand)

  // 2. Oscillating mean-reverting series yields higher meanReversionScore than monotonic trend
  city.districts.exchange.market.aether.tape = [
    { tick: 1, price: 12, volume: 10 },
    { tick: 2, price: 18, volume: 12 },
    { tick: 3, price: 12, volume: 11 },
    { tick: 4, price: 18, volume: 13 },
    { tick: 5, price: 12, volume: 10 },
    { tick: 6, price: 18, volume: 12 },
  ]
  const meanRevBt = computeSpreadBacktest(city, 'aether', 'exchange')

  city.districts.exchange.market.brass.tape = [
    { tick: 1, price: 14, volume: 10 },
    { tick: 2, price: 16, volume: 10 },
    { tick: 3, price: 18, volume: 10 },
    { tick: 4, price: 20, volume: 10 },
    { tick: 5, price: 22, volume: 10 },
    { tick: 6, price: 24, volume: 10 },
  ]
  const trendBt = computeSpreadBacktest(city, 'brass', 'exchange')
  assert.ok(
    meanRevBt.meanReversionScore > trendBt.meanReversionScore,
    `Oscillating series (${meanRevBt.meanReversionScore}) should score higher mean reversion than trend (${trendBt.meanReversionScore})`,
  )

  // 3. Programmatic Cartel formation boosts sell revenue on colluded resource
  city.guilds.meridian.crowns = 260
  city.guilds.meridian.inventory.clockwork = 4
  const cartelRes = executeGuildAction(city, 'meridian', {
    type: 'proposeCartel',
    targetGuildId: 'ironwrights',
    resource: 'clockwork',
  })
  assert.equal(cartelRes.ok, true)
  assert.ok(cartelRes.floorPrice >= 4)
  assert.ok(city.tickerEvents.some((e) => e.kind === 'cartel'))

  // 4. Verify ctx.market.backtestSpread() & ctx.council.proposeCartel() inside Native V8 sandbox
  const obs = buildGuildObservation(city, 'meridian', [])
  const script = composeDoctrine(`
    const bt = ctx.market.backtestSpread('clockwork');
    if (bt.sampleShifts !== 6 || bt.optimalSellBand <= bt.optimalBuyBand) throw new Error('Bad backtestSpread');
    ctx.market.placeLimitOrder('exchange', 'clockwork', 'sell', 2, bt.optimalSellBand);
    ctx.council.proposeCartel('ironwrights', 'clockwork');
  `)
  const out = await run(script, obs, { install: installGuildHelpers, steps: 600, memoryMB: 14 })
  assert.equal(out.kind, 'done')
  assert.equal(out.value[0].type, 'placeLimitOrder')
  assert.equal(out.value[0].limitPrice, bt1.optimalSellBand)
  assert.equal(out.value[1].type, 'proposeCartel')
})

test('13. Hostile Workshop Tender (hostileBid), Emergency Cash Defense & Council Monopoly Freeze', async () => {
  const city = createCity({ seed: 4181 })

  // A. Under-capitalized + strike-hit rival workshop gets acquired!
  city.guilds.meridian.crowns = 400
  city.guilds.ironwrights.crowns = 65
  city.districts.foundry.strike = true
  city.districts.foundry.unrest = 80

  const targetsBefore = computeTakeoverTargets(city, 'meridian')
  const foundryTarget = targetsBefore.find((t) => t.rivalId === 'ironwrights' && t.districtId === 'foundry')
  assert.ok(foundryTarget && foundryTarget.vulnerable && foundryTarget.districtStrike)

  const stBefore = city.guilds.meridian.standing
  const raidOk = executeGuildAction(city, 'meridian', {
    type: 'hostileBid',
    targetGuildId: 'ironwrights',
    districtId: 'foundry',
    premiumCrowns: 45,
  })
  assert.equal(raidOk.ok, true)
  assert.equal(raidOk.acquired, true)
  assert.ok(city.workshops.some((w) => w.guildId === 'meridian' && w.districtId === 'foundry' && w.kind === 'brass_foundry'))
  assert.ok(city.guilds.meridian.standing > stBefore)
  assert.equal(city.hostileTakeovers.length, 1)
  assert.ok(city.tickerEvents.some((e) => e.kind === 'takeover'))

  // B. Well-capitalized rival defends with emergency cash reserves (poison pill)!
  city.guilds.meridian.crowns = 420
  city.guilds.velvet.crowns = 380
  city.districts.spire.strike = false
  const velvetCrownsBefore = city.guilds.velvet.crowns
  const raidDefended = executeGuildAction(city, 'meridian', {
    type: 'hostileBid',
    targetGuildId: 'velvet',
    districtId: 'spire',
    premiumCrowns: 50,
  })
  assert.equal(raidDefended.ok, true)
  assert.equal(raidDefended.acquired, false)
  assert.equal(raidDefended.defended, true)
  assert.ok(city.guilds.velvet.crowns < velvetCrownsBefore, 'Defending rival must burn emergency cash reserves')
  assert.ok(city.workshops.some((w) => w.guildId === 'velvet' && w.districtId === 'spire'), 'Velvet keeps its Spire Salon')

  // C. High Council Monopoly Freeze blocks hostile bids city-wide!
  city.guilds.soot.crowns = 120
  const freezeRes = executeGuildAction(city, 'soot', { type: 'lobbyCouncil', proposal: 'monopoly_freeze', spend: 55 })
  assert.equal(freezeRes.ok, true)
  assert.equal(city.council.monopolyFreezeDays, 3)

  city.guilds.soot.crowns = 40 // Now under-capitalized, yet protected by Monopoly Freeze!
  const raidFrozen = executeGuildAction(city, 'meridian', {
    type: 'hostileBid',
    targetGuildId: 'soot',
    districtId: 'underworks',
    premiumCrowns: 40,
  })
  assert.equal(raidFrozen.ok, true)
  assert.equal(raidFrozen.acquired, false)
  assert.equal(raidFrozen.blockedByFreeze, true)
  assert.ok(city.workshops.some((w) => w.guildId === 'soot' && w.districtId === 'underworks'))

  // D. Verify ctx.factory.takeoverTargets() & ctx.factory.hostileBid() inside Native V8 sandbox
  city.council.monopolyFreezeDays = 0
  city.guilds.meridian.crowns = 360
  const obs = buildGuildObservation(city, 'meridian', [])
  const script = composeDoctrine(`
    const targets = ctx.factory.takeoverTargets();
    const t = targets.find((x) => x.rivalId === 'soot' && x.districtId === 'underworks' && x.vulnerable);
    if (!t) throw new Error('Expected vulnerable soot target');
    ctx.factory.hostileBid(t.rivalId, t.districtId, t.recommendedPremium);
  `)
  const out = await run(script, obs, { install: installGuildHelpers, steps: 600, memoryMB: 14 })
  assert.equal(out.kind, 'done')
  assert.equal(out.value[0].type, 'hostileBid')
  assert.equal(out.value[0].targetGuildId, 'soot')
  assert.equal(out.value[0].districtId, 'underworks')
})

test('14. Central Bank Aether-Reserve Rate Shifts (4-day cycle), Margin Leverage Shock, Autonomous Rewrites & UI', async () => {
  const city = createCity({ seed: 4181 })
  assert.equal(city.centralBank.marginRate, 0.25)

  // 1. Easy Credit (15%) posts lower futures margin than Tight Crunch (35%)
  shiftCentralBankRate(city, 0.15)
  assert.equal(city.centralBank.regime, 'easy_credit')
  assert.equal(city.centralBank.marginCallMultiple, 1.55)
  city.guilds.meridian.crowns = 300
  const easyFut = executeGuildAction(city, 'meridian', {
    type: 'writeFuture',
    resource: 'clockwork',
    qty: 4,
    strikePrice: 40,
    dueDay: 4,
  })
  assert.equal(easyFut.ok, true)
  const easyMargin = Math.abs(easyFut.deltaCrowns)
  assert.equal(easyMargin, Math.round(40 * 4 * 0.15))

  // 2. Tight Credit Crunch (35%) raises futures margin & triggers forced margin-call earlier (1.25x)!
  shiftCentralBankRate(city, 0.35)
  assert.equal(city.centralBank.regime, 'tight_crunch')
  assert.equal(city.centralBank.marginCallMultiple, 1.25)
  city.guilds.soot.crowns = 300
  city.guilds.soot.inventory.elixirs = 0
  const tightFut = executeGuildAction(city, 'soot', {
    type: 'writeFuture',
    resource: 'elixirs',
    qty: 3,
    strikePrice: 40,
    dueDay: 6,
  })
  assert.equal(tightFut.ok, true)
  assert.equal(Math.abs(tightFut.deltaCrowns), Math.round(40 * 3 * 0.35))

  // Spot rises to 1.30x strike (52cr): would NOT trigger at 1.45x neutral, DOES trigger forced margin call at 1.25x Tight Crunch!
  city.districts.exchange.market.elixirs.buy = 52
  city.districts.exchange.market.elixirs.sell = 50
  const forcedSqz = settleDueFutures(city)
  assert.ok(forcedSqz.some((s) => s.writerGuildId === 'soot' && s.shortSqueeze && s.forcedMarginCall))

  // 3. Stepping across Day 4 triggers automatic Central Bank rate shift + autonomous Guild live-coding rewrites!
  const { server, session, shutdown } = createAetherServer({ seed: 404, autoTick: false })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const base = `http://127.0.0.1:${port}`
  try {
    const initialRate = session.city.centralBank.marginRate
    assert.equal(initialRate, 0.25)

    // Advance 12 shifts (3 full days -> reaches Day 4 Dawn!)
    for (let i = 0; i < 12; i++) {
      await session.stepShift()
    }
    const afterDay4 = session.getPublicState()
    assert.equal(afterDay4.day, 4)
    assert.notEqual(afterDay4.centralBank.marginRate, initialRate, 'Grand Clockwork Bank must adjust marginRate on Day 4')
    assert.ok(
      afterDay4.codingStream.some((e) => String(e.reason || '').startsWith('central_bank_')),
      'Central Bank rate shift must trigger autonomous Guild live-coding rewrite',
    )

    // Standing Order Forge with backtestSpread + hostileBid passes 6/6 rehearsals!
    const forged = await session.submitStandingOrder({
      order: 'Use backtestSpread mean-reversion quant bands for clockwork limit orders and launch hostileBid on strike-hit rival workshops',
      apply: true,
    })
    assert.equal(forged.ok, true, `Forge failed: ${JSON.stringify(forged.rehearsal?.problems)}`)
    assert.equal(forged.rehearsal.results.length, 6)
    assert.ok(forged.rehearsal.results.every((r) => r.ok))

    // HTTP state & UI assets include all Iteration 4 features
    const stateRes = await fetch(`${base}/api/state`)
    const stateJson = await stateRes.json()
    assert.ok(stateJson.centralBank && typeof stateJson.centralBank.marginRate === 'number')
    assert.ok(stateJson.backtests && stateJson.backtests.clockwork.sampleShifts === 6)
    assert.ok(Array.isArray(stateJson.takeoverTargets))
    assert.ok(Array.isArray(stateJson.hostileTakeovers))

    const html = await (await fetch(`${base}/`)).text()
    assert.ok(html.includes('hudBankRate'))
    assert.ok(html.includes('takeoverBanner'))
    assert.ok(html.includes('quantBacktestHeatmap'))
  } finally {
    await shutdown()
    await new Promise((resolve) => server.close(resolve))
  }
})

test('15. Start-paused presence + 15s idle auto-pause, Market & Cartel Knowledge Ledger, Showcase CTA, Bottom Preset Chips & TS Highlighting', async () => {
  const { server, session, shutdown, checkIdlePause, setSeenAtForTest } = createAetherServer({
    seed: 515,
    autoTick: false,
    idlePauseMs: 400,
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const base = `http://127.0.0.1:${port}`

  try {
    // 1. Starts paused until first player client connects (/api/health must not unpause)
    assert.equal(session.getPublicState().paused, true)
    const h = await (await fetch(`${base}/api/health`)).json()
    assert.equal(h.paused, true)

    // 2. First /api/state connects -> auto-resumes & exposes shared knowledge ledger
    const st1 = await (await fetch(`${base}/api/state`)).json()
    assert.equal(st1.paused, false)
    assert.ok(st1.seenAt > 0)
    assert.ok(st1.knowledge && Array.isArray(st1.knowledge.entries))

    // 3. Idle beyond idlePauseMs -> auto-pauses cleanly
    setSeenAtForTest(Date.now() - 1500)
    assert.equal(checkIdlePause(), true)
    assert.equal(session.getPublicState().paused, true)

    // 4. 1-click Live Metropolis Showcase unpauses, sparks live coding & populates Market & Cartel Playbook
    const sc = await fetch(`${base}/api/showcase`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then((r) => r.json())
    assert.equal(sc.ok, true)
    assert.equal(sc.state.paused, false)
    assert.ok(sc.state.knowledge.count >= 2, 'Expected Market & Cartel Playbook to populate on showcase')

    // 5. Frontend assets include bottom quick-order chips, guide modal, TS highlighter, toast & burst fx
    const [html, appJs, cityJs] = await Promise.all([
      fetch(`${base}/`).then((r) => r.text()),
      fetch(`${base}/app.js`).then((r) => r.text()),
      fetch(`${base}/city.js`).then((r) => r.text()),
    ])
    assert.ok(html.includes('bottomPresetChips') && html.includes('btnShowcase') && html.includes('guideModal') && html.includes('knowledgePlaybookList'))
    assert.ok(appJs.includes('highlightTs') && appJs.includes('showToast') && appJs.includes('renderKnowledgePlaybook'))
    assert.ok(cityJs.includes('triggerMarketBurst') && cityJs.includes('unlockOnGesture'))
  } finally {
    await shutdown()
    await new Promise((resolve) => server.close(resolve))
  }
})
