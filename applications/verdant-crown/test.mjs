import test from 'node:test'
import assert from 'node:assert/strict'

// Force deterministic offline mode for the unit/integration test suite
process.env.VERDANT_MODEL = 'off'

import {
  COLS,
  ROWS,
  KINGDOM_IDS,
  TECH_IDS,
  WONDER_IDS,
  createWorld,
  getSeasonName,
  applySeasonalMapState,
  isMountainPassTile,
  mercenaryCostFor,
  freeCitySwayCost,
  hexDist,
  hexNeighbors,
  stepTowardHex,
  executeOrder,
  advanceSeasonEconomy,
  getTreaty,
  setTreaty,
  getHex,
  computePayoffMatrix,
  computeCoalitionThreat,
  computeWinterForecast,
  computeRoiTable,
  spawnAuctionForSeason,
  resolveActiveAuction,
  buildAuctionView,
  spawnCongressForSeason,
  resolveActiveCongress,
  getActiveDecree,
  getVisibleSecretPacts,
} from './world.mjs'
import { SEED_DOCTRINES, verifyDoctrine, createGameSession } from './advisors.mjs'
import { createVerdantServer } from './server.mjs'

test('hex continent layout, geometry, and pathing around mountains', () => {
  const world = createWorld(2026)
  assert.equal(world.hexes.length, COLS * ROWS)
  assert.equal(world.cities.length, 12) // 8 kingdom cities + 4 neutral freeholds
  assert.equal(world.armies.length, 8)
  const ruins = world.hexes.filter((h) => h.biome === 'ruins' && h.hasRelic)
  assert.equal(ruins.length, 6)

  // Exact hex distance symmetry & neighbor distance === 1
  for (const n of hexNeighbors(3, 4)) {
    assert.equal(hexDist(3, 4, n.q, n.r), 1)
    assert.equal(hexDist(n.q, n.r, 3, 4), 1)
  }

  // Pathing from Aurelia (2,6) toward Ironhold (2,2) must step onto a passable hex around mountains at row 4
  const step = stepTowardHex(world.hexes, 2, 6, 2, 2)
  assert.ok(step, 'expected a valid passable step around Ironwall Spine')
  const tile = getHex(world, step.q, step.r)
  assert.equal(tile.passable, true)
  assert.equal(hexDist(2, 6, step.q, step.r), 1)
})

test('combat, terrain defense, relic claim, city capture, and betrayal trigger', () => {
  const world = createWorld(2026)
  // Place Aurelia scout adjacent to Sunstone Shrine (1,6) and claim it
  const scout = world.armies.find((a) => a.id === 'aur-2')
  const oldHex = getHex(world, scout.q, scout.r)
  oldHex.armyId = null
  scout.q = 2
  scout.r = 6
  getHex(world, 2, 6).armyId = scout.id

  const relicRes = executeOrder(world, 'aurelia', { type: 'move', armyId: 'aur-2', q: 1, r: 6 }, { isManual: true })
  assert.equal(relicRes.ok, true)
  assert.equal(world.kingdoms.aurelia.relics, 1)
  assert.equal(getHex(world, 1, 6).relicClaimed, true)

  // Manual attack against Sylvan army breaks non_aggression treaty -> betrayal & adaptation queued
  const sylArmy = world.armies.find((a) => a.ownerId === 'sylvan')
  const aurWarden = world.armies.find((a) => a.id === 'aur-1')
  getHex(world, aurWarden.q, aurWarden.r).armyId = null
  const adj = hexNeighbors(sylArmy.q, sylArmy.r).find((n) => getHex(world, n.q, n.r)?.passable && !getHex(world, n.q, n.r).armyId)
  aurWarden.q = adj.q
  aurWarden.r = adj.r
  aurWarden.movesLeft = 1
  getHex(world, adj.q, adj.r).armyId = aurWarden.id

  assert.equal(getTreaty(world, 'aurelia', 'sylvan').kind, 'non_aggression')
  const atk = executeOrder(world, 'aurelia', { type: 'move', armyId: 'aur-1', q: sylArmy.q, r: sylArmy.r }, { isManual: true })
  assert.equal(atk.ok, true)
  assert.equal(getTreaty(world, 'aurelia', 'sylvan').kind, 'war')
  assert.equal(world.kingdoms.sylvan.betrayedBy.aurelia, true)
  assert.ok(world.pendingAdaptations.some((p) => p.rivalId === 'sylvan'))
})

test('economy, buildings, recruitment, trade caravans, and espionage', () => {
  const world = createWorld(2026)
  const goldBefore = world.kingdoms.aurelia.gold
  const cpBefore = world.kingdoms.aurelia.crownPoints

  // Build Embassy in Aurelia Spire
  const bRes = executeOrder(world, 'aurelia', { type: 'build', cityId: 'aurelia-cap', building: 'embassy' }, { isManual: true })
  assert.equal(bRes.ok, true)
  assert.equal(world.kingdoms.aurelia.gold, goldBefore - 40)
  assert.ok(world.kingdoms.aurelia.crownPoints > cpBefore)

  // Recruit Ranger Scout in Sunmeadow
  const rRes = executeOrder(world, 'aurelia', { type: 'recruit', cityId: 'aurelia-sun', unitKind: 'scout' }, { isManual: true })
  assert.equal(rRes.ok, true)
  assert.ok(rRes.armyId)

  // Seal Trade Pact with Azure and dispatch Caravan
  setTreaty(world, 'aurelia', 'azure', 'trade_pact')
  const cGoldBefore = world.kingdoms.aurelia.gold
  const cRes = executeOrder(world, 'aurelia', { type: 'caravan', fromCityId: 'aurelia-cap', toCityId: 'azure-cap' }, { isManual: true })
  assert.equal(cRes.ok, true)
  assert.ok(world.kingdoms.aurelia.gold > cGoldBefore)
  assert.equal(world.kingdoms.aurelia.caravansCompleted, 1)

  // Spy -> Scout reveals Ironhold doctrine
  const sRes = executeOrder(world, 'aurelia', { type: 'spy', rivalId: 'ironhold', spyKind: 'scout' }, { isManual: true })
  assert.equal(sRes.ok, true)
  assert.ok(world.kingdoms.aurelia.scoutedRivals.ironhold)

  // Advance season updates season counter and yields
  advanceSeasonEconomy(world)
  assert.equal(world.season, 2)
})

test('all 4 kingdoms seed doctrines pass TypeScript typecheck & 5 strategic rehearsals', async () => {
  for (const id of KINGDOM_IDS) {
    const report = await verifyDoctrine(id, SEED_DOCTRINES[id])
    assert.equal(report.ok, true, `${id} seed doctrine failed: ${report.problems.join('; ')}`)
    assert.equal(report.results.length, 5)
    assert.ok(report.results.every((r) => r.ok))
  }
})

test('verifyDoctrine rejects type errors, impassable moves, and austerity overspends', async () => {
  // 1. Type error
  const badType = await verifyDoctrine('aurelia', `ctx.nonExistentMethod(123)`)
  assert.equal(badType.ok, false)
  assert.ok(badType.problems.length > 0)

  // 2. Moving onto mountain (1,4)
  const badMove = await verifyDoctrine(
    'aurelia',
    `const a = ctx.armies.find((x) => x.ownerId === ctx.kingdom.id); if (a) ctx.moveArmy(a.id, 1, 4)`,
  )
  assert.equal(badMove.ok, false)
  assert.ok(badMove.problems.some((p) => /impassable|exceeding/i.test(p)))

  // 3. Overspending in austerity scenario (building citadel with 5 gold)
  const badSpend = await verifyDoctrine(
    'aurelia',
    `const c = ctx.cities.find((x) => x.ownerId === ctx.kingdom.id); if (c) ctx.build(c.id, 'citadel')`,
  )
  assert.equal(badSpend.ok, false)
  assert.ok(badSpend.problems.some((p) => /Low-Treasury Austerity/i.test(p)))
})

test('Grand Vizier Code Forge preview -> diff -> enact -> rollback & Season execution', async () => {
  const session = createGameSession({ seed: 2026 })
  try {
    // 1. Forge directive in preview mode
    const forged = await session.forgeDirective({
      directive: 'Build a Stone Citadel, seek Trade Pacts with Azure League, and rush Ancient Ruins',
      preview: true,
    })
    assert.equal(forged.ok, true)
    assert.equal(forged.preview, true)
    assert.ok(forged.proposal.diff.length > 0)
    assert.equal(forged.proposal.rehearsal.results.length, 6) // 5 core + 1 directive rehearsal
    assert.ok(forged.proposal.rehearsal.results.every((r) => r.ok))

    // 2. Enact staged proposal -> v2
    const enacted = await session.updateDoctrine({ action: 'enact' })
    assert.equal(enacted.ok, true)
    assert.equal(enacted.revision.version, 2)

    // 3. Advance 4 seasons (verifies Native V8 execution, decisions, chronicle, and Season 4 rival adaptation)
    for (let i = 0; i < 4; i++) {
      const turn = await session.advanceSeason()
      assert.equal(turn.ok, true)
    }
    const st = session.getPublicState()
    assert.equal(st.season, 5)
    assert.ok(st.decisions.length >= 4)
    assert.ok(st.chronicle.length >= 4)
    assert.ok(Object.values(st.rivalIntel).some((r) => r.adaptedCount >= 1), 'expected a rival to adapt by season 4')

    // 4. Rollback Aurelia doctrine back to v1
    const rb = session.rollbackDoctrine(1)
    assert.equal(rb.ok, true)
    assert.equal(rb.revision.version, 1)
  } finally {
    await session.close()
  }
})

test('HTTP REST API and static frontend routes work end-to-end', async () => {
  const { server, session } = createVerdantServer({ seed: 2026 })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const base = `http://127.0.0.1:${port}`

  try {
    // Static files
    const html = await fetch(`${base}/`)
    assert.equal(html.status, 200)
    assert.ok((await html.text()).includes('Verdant Crown'))

    for (const asset of ['/style.css', '/hexmap.js', '/app.js']) {
      const r = await fetch(`${base}${asset}`)
      assert.equal(r.status, 200, `Expected 200 for ${asset}`)
    }

    // /api/health
    const healthRes = await fetch(`${base}/api/health`).then((r) => r.json())
    assert.equal(healthRes.ok, true)
    assert.equal(healthRes.game, 'verdant-crown')

    // /api/state
    const st = await fetch(`${base}/api/state`).then((r) => r.json())
    assert.equal(st.season, 1)
    assert.equal(st.hexes.length, 140)

    // /api/action (manual build + scout)
    const act = await fetch(`${base}/api/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'spy', rivalId: 'ironhold', spyKind: 'scout' }),
    }).then((r) => r.json())
    assert.equal(act.ok, true)
    assert.equal(act.state.rivalIntel.ironhold.scouted, true)
    assert.ok(act.state.rivalIntel.ironhold.code.length > 40)

    // /api/diplomacy
    const dip = await fetch(`${base}/api/diplomacy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rivalId: 'azure', message: 'We propose a mutually lucrative Trade Pact!' }),
    }).then((r) => r.json())
    assert.equal(dip.ok, true)
    assert.equal(dip.outcome.treaty, 'trade_pact')

    // /api/directive + /api/doctrine + /api/rollback
    const dir = await fetch(`${base}/api/directive`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ directive: 'Build an Embassy and scout Ironhold with spies', preview: true }),
    }).then((r) => r.json())
    assert.equal(dir.ok, true)
    assert.ok(dir.proposal)

    const enact = await fetch(`${base}/api/doctrine`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'enact' }),
    }).then((r) => r.json())
    assert.equal(enact.ok, true)
    assert.equal(enact.revision.version, 2)

    const rb = await fetch(`${base}/api/rollback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }).then((r) => r.json())
    assert.equal(rb.ok, true)
    assert.equal(rb.revision.version, 1)

    // /api/turn
    const turn = await fetch(`${base}/api/turn`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }).then((r) => r.json())
    assert.equal(turn.ok, true)
    assert.equal(turn.state.season, 2)

    // /api/new
    const fresh = await fetch(`${base}/api/new`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seed: 999 }),
    }).then((r) => r.json())
    assert.equal(fresh.ok, true)
    assert.equal(fresh.state.season, 1)
    assert.equal(fresh.state.seed, 999)
  } finally {
    await session.close()
    await new Promise((resolve) => server.close(resolve))
  }
})

test('True 4-Season World Cycle: Spring grain, Summer +1 move, Autumn caravans, Winter frozen passes & attrition', () => {
  const world = createWorld(2026)
  assert.equal(getSeasonName(world.season), 'Spring')
  const highpassHex = getHex(world, 3, 4) // Hills flanked by mountains
  assert.equal(isMountainPassTile(world, highpassHex), true)
  assert.equal(highpassHex.frozenPass, false)
  assert.equal(highpassHex.passable, true)

  // Advance Spring (S1) -> Summer (S2): armies get maxMoves + 1!
  advanceSeasonEconomy(world)
  assert.equal(getSeasonName(world.season), 'Summer')
  const aurWarden = world.armies.find((a) => a.id === 'aur-1')
  assert.equal(aurWarden.movesLeft, aurWarden.maxMoves + 1)

  // Compare Summer caravan payout vs Autumn caravan payout (+45% in Autumn!)
  setTreaty(world, 'aurelia', 'azure', 'trade_pact')
  world.kingdoms.aurelia.gold = 200
  const summerBefore = world.kingdoms.aurelia.gold
  assert.equal(executeOrder(world, 'aurelia', { type: 'caravan', fromCityId: 'aurelia-cap', toCityId: 'azure-cap' }).ok, true)
  const summerNet = world.kingdoms.aurelia.gold - summerBefore

  // Advance Summer (S2) -> Autumn (S3)
  advanceSeasonEconomy(world)
  assert.equal(getSeasonName(world.season), 'Autumn')
  world.kingdoms.aurelia.gold = 200
  const autumnBefore = world.kingdoms.aurelia.gold
  assert.equal(executeOrder(world, 'aurelia', { type: 'caravan', fromCityId: 'aurelia-cap', toCityId: 'azure-cap' }).ok, true)
  const autumnNet = world.kingdoms.aurelia.gold - autumnBefore
  assert.ok(autumnNet > summerNet, `Expected Autumn caravan net (${autumnNet}) > Summer (${summerNet})`)

  // Advance Autumn (S3) -> Winter (S4): mountain passes freeze impassable!
  advanceSeasonEconomy(world)
  assert.equal(getSeasonName(world.season), 'Winter')
  assert.equal(highpassHex.frozenPass, true)
  assert.equal(highpassHex.passable, false)

  // Place aur-1 adjacent to Highpass (3,5) and verify marching onto frozen (3,4) is blocked
  const startHex = getHex(world, aurWarden.q, aurWarden.r)
  if (startHex) startHex.armyId = null
  aurWarden.q = 3
  aurWarden.r = 5
  aurWarden.movesLeft = 2
  getHex(world, 3, 5).armyId = aurWarden.id
  const blocked = executeOrder(world, 'aurelia', { type: 'move', armyId: 'aur-1', q: 3, r: 4 }, { isManual: true })
  assert.equal(blocked.ok, false)
  assert.match(blocked.message, /frozen/i)

  // Unsupplied army far from friendly cities suffers -4 Winter attrition (at (7,5))
  getHex(world, 3, 5).armyId = null
  aurWarden.q = 7
  aurWarden.r = 5
  getHex(world, 7, 5).armyId = aurWarden.id
  const strBeforeWinterEnd = aurWarden.strength

  // Advance Winter (S4) -> Spring (S5): attrition applies & frozen passes thaw!
  advanceSeasonEconomy(world)
  assert.equal(getSeasonName(world.season), 'Spring')
  assert.equal(aurWarden.strength, strBeforeWinterEnd - 4)
  assert.equal(highpassHex.frozenPass, false)
  assert.equal(highpassHex.passable, true)
})

test('6 Royal Technologies, 3 Race-to-Build World Wonders, Mercenaries & Free City Swaying', async () => {
  const world = createWorld(2026)
  assert.equal(TECH_IDS.length, 6)
  assert.equal(WONDER_IDS.length, 3)

  const aur = world.kingdoms.aurelia
  aur.gold = 600
  aur.iron = 150
  aur.influence = 300

  // 1. Research Cartography (+1 maxMoves), Siegecraft (+45% siege), Spycraft (-40% spy), Grand Concord (+15 rel & cheaper sway)
  const warden = world.armies.find((a) => a.id === 'aur-1')
  const movesBefore = warden.maxMoves
  assert.equal(executeOrder(world, 'aurelia', { type: 'research', tech: 'cartography' }).ok, true)
  assert.equal(warden.maxMoves, movesBefore + 1)

  const ironRelBefore = world.kingdoms.ironhold.relations.aurelia
  assert.equal(executeOrder(world, 'aurelia', { type: 'research', tech: 'grand_concord' }).ok, true)
  assert.equal(world.kingdoms.ironhold.relations.aurelia, ironRelBefore + 15)

  assert.equal(executeOrder(world, 'aurelia', { type: 'research', tech: 'siegecraft' }).ok, true)
  assert.equal(executeOrder(world, 'aurelia', { type: 'research', tech: 'spycraft' }).ok, true)
  assert.equal(executeOrder(world, 'aurelia', { type: 'research', tech: 'ironcraft' }).ok, true)
  assert.equal(executeOrder(world, 'aurelia', { type: 'research', tech: 'guild_banking' }).ok, true)
  assert.equal(aur.techs.length, 6)

  // Duplicate research rejected
  assert.equal(executeOrder(world, 'aurelia', { type: 'research', tech: 'ironcraft' }).ok, false)

  // 2. Race-to-Build World Wonders (+20 CP from Wonder minus ~3 CP from spent gold/influence treasury)
  const cpBeforeWonder = aur.crownPoints
  const w1 = executeOrder(world, 'aurelia', { type: 'build_wonder', cityId: 'aurelia-cap', wonder: 'sunspire_observatory' })
  assert.equal(w1.ok, true)
  assert.ok(aur.crownPoints >= cpBeforeWonder + 15, `Expected net Wonder CP gain >= 15 (got ${aur.crownPoints - cpBeforeWonder})`)
  assert.ok(aur.scoutedRivals.ironhold, 'Sunspire Observatory permanently scouts all rivals')
  assert.ok(world.kingdoms.ironhold.memory.grudges.some((g) => /Sunspire Observatory/i.test(g)))

  // Rival cannot build an already-claimed World Wonder!
  world.kingdoms.ironhold.gold = 300
  world.kingdoms.ironhold.iron = 100
  world.kingdoms.ironhold.influence = 100
  const raceLost = executeOrder(world, 'ironhold', { type: 'build_wonder', cityId: 'ironhold-cap', wonder: 'sunspire_observatory' })
  assert.equal(raceLost.ok, false)
  assert.match(raceLost.message, /already been built/i)

  // Build Grand Bazaar -> discounts Mercenary cost by 30% (65 -> 46)
  assert.equal(mercenaryCostFor(world, 'aurelia'), 65)
  const w2 = executeOrder(world, 'aurelia', { type: 'build_wonder', cityId: 'aurelia-sun', wonder: 'grand_bazaar' })
  assert.equal(w2.ok, true)
  assert.equal(mercenaryCostFor(world, 'aurelia'), 46)

  // 3. Hire Free Company Mercenary (immediate 1 move & ironcraft bonus!)
  const goldBeforeMerc = aur.gold
  const mercRes = executeOrder(world, 'aurelia', { type: 'hire_mercenary', cityId: 'aurelia-cap' })
  assert.equal(mercRes.ok, true)
  assert.equal(aur.gold, goldBeforeMerc - 46)
  const mercArmy = world.armies.find((a) => a.id === mercRes.armyId)
  assert.equal(mercArmy.kind, 'mercenary')
  assert.equal(mercArmy.movesLeft, 1)
  assert.ok(mercArmy.strength >= 31, 'Expected base 26 + 5 Ironcraft strength')

  // 4. Sway Independent Free City peacefully with Influence + Gold
  const freeCity = world.cities.find((c) => c.id === 'free-riverford')
  const swayCost = freeCitySwayCost(world, 'aurelia', freeCity)
  assert.ok(swayCost.influence <= 18, 'Grand Concord halves Free City sway influence cost')
  const swayRes = executeOrder(world, 'aurelia', { type: 'sway_city', cityId: 'free-riverford' })
  assert.equal(swayRes.ok, true)
  assert.equal(freeCity.ownerId, 'aurelia')

  // 5. Siegecraft triggers isSiege animation during city assault
  const enemyCity = world.cities.find((c) => c.id === 'free-oakhaven')
  const adj = hexNeighbors(enemyCity.q, enemyCity.r).find((n) => getHex(world, n.q, n.r)?.passable && !getHex(world, n.q, n.r).armyId)
  getHex(world, mercArmy.q, mercArmy.r).armyId = null
  mercArmy.q = adj.q
  mercArmy.r = adj.r
  mercArmy.movesLeft = 2
  getHex(world, adj.q, adj.r).armyId = mercArmy.id
  world.animations = []
  const siegeRes = executeOrder(world, 'aurelia', { type: 'move', armyId: mercArmy.id, q: enemyCity.q, r: enemyCity.r })
  assert.equal(siegeRes.ok, true)
  assert.ok(world.animations.some((a) => a.kind === 'battle' && a.isSiege && a.hasSiegecraft))

  // 6. Programmatic doctrine using ctx.research, ctx.buildWonder, ctx.hireMercenary, ctx.swayFreeCity passes verifyDoctrine!
  const progDoctrine = `
    const me = ctx.kingdom
    let g = me.gold, ir = me.iron, inf = me.influence
    const cap = ctx.cities.find((c) => c.ownerId === me.id && c.isCapital)
    if (!me.techs.includes('ironcraft') && g >= 45 && inf >= 15) {
      ctx.research('ironcraft'); g -= 45; inf -= 15
    }
    if (cap && !cap.wonder && !ctx.wondersBuilt.ironclad_citadel && g >= 90 && ir >= 45 && inf >= 15) {
      ctx.buildWonder(cap.id, 'ironclad_citadel'); g -= 90; ir -= 45; inf -= 15
    }
    if (cap && g >= 65) {
      ctx.hireMercenary(cap.id); g -= 65
    }
    const free = ctx.cities.find((c) => c.isFreeCity && g >= c.swayCostGold && inf >= c.swayCostInfluence)
    if (free) {
      ctx.swayFreeCity(free.id); g -= free.swayCostGold; inf -= free.swayCostInfluence
    }
    const army = ctx.armies.find((a) => a.ownerId === me.id && a.movesLeft > 0)
    if (army) {
      const step = ctx.stepToward(army.q, army.r, 6, 6)
      if (step) ctx.moveArmy(army.id, step.q, step.r)
    }
  `
  const report = await verifyDoctrine('aurelia', progDoctrine)
  assert.equal(report.ok, true, `Wave 2 doctrine failed: ${report.problems.join('; ')}`)
})

test('Sovereign Grudge Memory & Unsolicited Rival Emissaries (Accept / Counter / Defy)', async () => {
  const { server, session } = createVerdantServer({ seed: 2026 })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const base = `http://127.0.0.1:${port}`

  try {
    const world = session.getWorld()

    // 1. Trigger a broken-treaty grudge with Sylvan Pact and border provocation with Ironhold
    setTreaty(world, 'aurelia', 'sylvan', 'war', { brokenBy: 'aurelia' })
    assert.equal(world.kingdoms.sylvan.memory.brokenTreaties.length, 1)
    assert.ok(world.kingdoms.sylvan.memory.grudges.length >= 1)

    // Trigger an ultimatum emissary from Sylvan Pact via REST API and DEFY it!
    const trig1 = await fetch(`${base}/api/emissary`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'trigger', rivalId: 'sylvan', reason: 'Broken Non-Aggression Pact' }),
    }).then((r) => r.json())
    assert.equal(trig1.ok, true)
    assert.equal(trig1.emissary.kind, 'ultimatum')
    assert.ok(trig1.emissary.grudges.length >= 1)

    const infBeforeDefy = world.kingdoms.aurelia.influence
    const defyRes = await fetch(`${base}/api/emissary`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ choice: 'defy' }),
    }).then((r) => r.json())
    assert.equal(defyRes.ok, true)
    assert.equal(defyRes.state.pendingEmissary, null)
    assert.equal(defyRes.state.kingdoms.aurelia.influence, infBeforeDefy + 12)

    // 2. Trigger a Royal Marriage proposal from friendly Azure League and ACCEPT it!
    world.kingdoms.azure.relations.aurelia = 30
    const trig2 = await session.triggerEmissary('azure', 'Warm dynastic friendship')
    assert.equal(trig2.ok, true)
    assert.equal(trig2.emissary.kind, 'royal_marriage')
    const cpBeforeMarriage = world.kingdoms.aurelia.crownPoints
    const accRes = session.respondEmissary('accept')
    assert.equal(accRes.ok, true)
    assert.equal(getTreaty(world, 'aurelia', 'azure').kind, 'alliance')
    assert.ok(world.kingdoms.aurelia.crownPoints > cpBeforeMarriage)
    assert.equal(world.kingdoms.aurelia.royalMarriages, 1)

    // 3. Trigger a Counter-Offer resolution on Ironhold
    const trig3 = await session.triggerEmissary('ironhold', 'Frontier tensions')
    assert.equal(trig3.ok, true)
    const counterRes = session.respondEmissary('counter')
    assert.equal(counterRes.ok, true)
    assert.equal(world.pendingEmissary, null)
    assert.ok(world.emissaryHistory.length >= 3)
  } finally {
    await session.close()
    await new Promise((resolve) => server.close(resolve))
  }
})

test('Game-Theoretic Payoff Matrix & Coalition-Equilibrium Solver (ctx.gameTheory)', async () => {
  const world = createWorld(2026)

  // 1. Payoff Matrix contains all 5 postures with coherent economics & military ratios
  const mAzure = computePayoffMatrix(world, 'aurelia', 'azure')
  assert.equal(mAzure.rivalId, 'azure')
  for (const key of ['tradePact', 'alliance', 'war', 'sabotage', 'neutrality']) {
    assert.equal(typeof mAzure[key].expectedCp, 'number')
    assert.equal(typeof mAzure[key].expectedGold, 'number')
    assert.equal(typeof mAzure[key].netScore, 'number')
    assert.ok(mAzure[key].acceptanceProb >= 0 && mAzure[key].acceptanceProb <= 1)
  }
  assert.ok(['tradePact', 'alliance', 'war', 'sabotage', 'neutrality'].includes(mAzure.bestStrategy))
  assert.ok(mAzure.nashEquilibrium && typeof mAzure.nashEquilibrium.note === 'string')

  // Betraying a rival lowers tradePact acceptanceProb and raises grudgePenalty
  const mSylvanBefore = computePayoffMatrix(world, 'aurelia', 'sylvan')
  setTreaty(world, 'aurelia', 'sylvan', 'war', { brokenBy: 'aurelia' })
  const mSylvanAfter = computePayoffMatrix(world, 'aurelia', 'sylvan')
  assert.ok(mSylvanAfter.grudgePenalty > mSylvanBefore.grudgePenalty)
  assert.ok(mSylvanAfter.tradePact.acceptanceProb < mSylvanBefore.tradePact.acceptanceProb)

  // Military superiority raises war netScore
  const mIronBefore = computePayoffMatrix(world, 'aurelia', 'ironhold')
  for (const a of world.armies) {
    if (a.ownerId === 'aurelia') a.strength = 60
    if (a.ownerId === 'ironhold') a.strength = 8
  }
  const mIronAfter = computePayoffMatrix(world, 'aurelia', 'ironhold')
  assert.ok(mIronAfter.militaryRatio > mIronBefore.militaryRatio)
  assert.ok(mIronAfter.war.netScore > mIronBefore.war.netScore)

  // 2. Coalition Threat detects runaway leader, velocity & anti-leader allies
  world.kingdoms.azure.crownPoints = 96
  world.kingdoms.azure.crownPointHistory = [
    { season: 1, cp: 46 },
    { season: 2, cp: 70 },
    { season: 3, cp: 96 },
  ]
  world.season = 3
  const threat = computeCoalitionThreat(world, 'aurelia')
  assert.equal(threat.leaderId, 'azure')
  assert.equal(threat.coalitionRequired, true)
  assert.equal(threat.threatLevel, 'critical')
  assert.ok(threat.cpPerSeason >= 20)
  assert.ok(!threat.recommendedAllies.includes('azure'), 'leader must never be in anti-leader recommendedAllies')

  // 3. Native V8 sandbox exposes ctx.gameTheory and teaches via error if self ID is passed
  const gtDoctrine = `
    const threat = ctx.gameTheory.coalitionThreat()
    const all = ctx.gameTheory.allPayoffs()
    const iron = ctx.gameTheory.payoffMatrix('ironhold')
    if (!iron.tradePact || !iron.war || !iron.sabotage || !iron.alliance || !iron.neutrality) {
      throw Error('Missing payoff matrix strategy')
    }
    if (all.length !== 3 || typeof threat.cpPerSeason !== 'number') {
      throw Error('Unexpected gameTheory shape')
    }
    const army = ctx.armies.find((a) => a.ownerId === ctx.kingdom.id && a.movesLeft > 0)
    if (army) {
      const step = ctx.stepToward(army.q, army.r, 6, 6)
      if (step) ctx.moveArmy(army.id, step.q, step.r)
    }
  `
  const okReport = await verifyDoctrine('aurelia', gtDoctrine)
  assert.equal(okReport.ok, true, `gameTheory doctrine failed: ${okReport.problems.join('; ')}`)

  const selfErrReport = await verifyDoctrine('aurelia', `ctx.gameTheory.payoffMatrix('aurelia')`)
  assert.equal(selfErrReport.ok, false)
  assert.ok(selfErrReport.problems.some((p) => /not your own/i.test(p)))
})

test('Winter Logistics Forecast (ctx.logistics.winterForecast) & 6-Season ROI Table (ctx.economics.roiTable)', async () => {
  const world = createWorld(2026)

  // 1. Exact countdown from Spring (3) -> Summer (2) -> Autumn (1) -> Winter (0)
  const wfSpring = computeWinterForecast(world, 'aurelia')
  assert.equal(wfSpring.seasonsUntilWinter, 3)
  assert.equal(wfSpring.isWinterNow, false)
  assert.ok(wfSpring.frozenPasses.some((p) => p.q === 3 && p.r === 4))
  assert.equal(wfSpring.attritionPerSeason, 4)

  // Place aur-1 far from friendly cities at (7,5) so it is unsupplied
  const aur1 = world.armies.find((a) => a.id === 'aur-1')
  getHex(world, aur1.q, aur1.r).armyId = null
  aur1.q = 7
  aur1.r = 5
  getHex(world, 7, 5).armyId = aur1.id

  // Advance to Winter (Season 4)
  advanceSeasonEconomy(world) // S2 Summer
  advanceSeasonEconomy(world) // S3 Autumn
  advanceSeasonEconomy(world) // S4 Winter
  const wfWinter = computeWinterForecast(world, 'aurelia')
  assert.equal(wfWinter.seasonsUntilWinter, 0)
  assert.equal(wfWinter.isWinterNow, true)
  assert.ok(wfWinter.frozenPasses.every((p) => p.currentlyFrozen))
  assert.ok(wfWinter.exposedArmies.includes('aur-1'))
  const aur1Winter = wfWinter.armyForecasts.find((f) => f.armyId === 'aur-1')
  assert.equal(aur1Winter.projectedAttrition, 4)
  assert.equal(wfWinter.totalProjectedAttrition, wfWinter.exposedArmies.length * 4)

  // Cartography halves projected winter attrition (4 -> 2 per exposed army)
  world.kingdoms.aurelia.techs.push('cartography')
  const wfCarto = computeWinterForecast(world, 'aurelia')
  assert.equal(wfCarto.attritionPerSeason, 2)
  assert.equal(wfCarto.armyForecasts.find((f) => f.armyId === 'aur-1').projectedAttrition, 2)
  assert.equal(wfCarto.totalProjectedAttrition, wfCarto.exposedArmies.length * 2)

  // 2. 6-Season ROI Table covers buildings, techs, wonders & caravans sorted by roiScore
  setTreaty(world, 'aurelia', 'azure', 'trade_pact')
  const roi = computeRoiTable(world, 'aurelia')
  const cats = new Set(roi.map((r) => r.category))
  assert.ok(cats.has('building'))
  assert.ok(cats.has('tech'))
  assert.ok(cats.has('wonder'))
  assert.ok(cats.has('caravan'))
  for (let i = 1; i < roi.length; i++) {
    assert.ok(roi[i - 1].roiScore >= roi[i].roiScore, 'roiTable must be sorted descending by roiScore')
  }

  // 3. Sandbox doctrine calling ctx.logistics.winterForecast() and ctx.economics.roiTable() / bestAffordable()
  const logEconDoctrine = `
    const wf = ctx.logistics.winterForecast()
    const table = ctx.economics.roiTable()
    const bestBuild = ctx.economics.bestAffordable('building')
    if (typeof wf.seasonsUntilWinter !== 'number' || !Array.isArray(wf.frozenPasses) || !Array.isArray(table)) {
      throw Error('Invalid logistics or economics response')
    }
    if (bestBuild && bestBuild.targetCityId && ctx.kingdom.gold >= bestBuild.costGold && ctx.kingdom.iron >= bestBuild.costIron) {
      ctx.build(bestBuild.targetCityId, bestBuild.id as BuildingKind)
    }
    const myCities = ctx.cities.filter((c) => c.ownerId === ctx.kingdom.id)
    for (const army of ctx.armies.filter((a) => a.ownerId === ctx.kingdom.id && a.movesLeft > 0)) {
      const af = wf.armyForecasts.find((f) => f.armyId === army.id)
      const target = wf.seasonsUntilWinter <= 1 && af && af.willSufferAttrition && af.nearestFriendlyCityId
        ? myCities.find((c) => c.id === af.nearestFriendlyCityId)
        : ctx.hexes.find((h) => h.hasRelic && !h.relicClaimed)
      if (target) {
        const step = ctx.stepToward(army.q, army.r, target.q, target.r)
        if (step) {
          ctx.moveArmy(army.id, step.q, step.r)
          break
        }
      }
    }
  `
  const rep = await verifyDoctrine('aurelia', logEconDoctrine)
  assert.equal(rep.ok, true, `logistics/economics doctrine failed: ${rep.problems.join('; ')}`)
})

test('Continuous Live Sovereign Code-Writing Loop (createLiveCodingLoop), /api/state & GET /api/coding-stream (JSON + SSE)', async () => {
  const { server, session } = createVerdantServer({ seed: 2026 })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const base = `http://127.0.0.1:${port}`

  try {
    // 1. /api/state exposes all 4 codingLoops, codingFeed, and game-theoretic analytics
    const st0 = await fetch(`${base}/api/state`).then((r) => r.json())
    for (const id of KINGDOM_IDS) {
      assert.ok(st0.codingLoops[id], `missing codingLoop for ${id}`)
      assert.equal(st0.codingLoops[id].version, 1)
    }
    assert.equal(st0.analytics.payoffs.length, 3)
    assert.ok(st0.analytics.coalitionThreat)
    assert.ok(st0.analytics.winterForecast)
    assert.ok(st0.analytics.roiTable.length > 0)

    // 2. GET /api/coding-stream (JSON mode)
    const snapJson = await fetch(`${base}/api/coding-stream`).then((r) => r.json())
    assert.equal(snapJson.ok, true)
    assert.equal(Object.keys(snapJson.codingLoops).length, 4)

    // 3. GET /api/coding-stream (SSE mode) streams initial snapshot + live coding swap event!
    const ac = new AbortController()
    const sseRes = await fetch(`${base}/api/coding-stream?stream=1`, {
      headers: { Accept: 'text/event-stream' },
      signal: ac.signal,
    })
    assert.equal(sseRes.status, 200)
    assert.match(sseRes.headers.get('content-type') || '', /text\/event-stream/i)
    const reader = sseRes.body.getReader()
    const decoder = new TextDecoder()

    const firstChunk = await reader.read()
    const firstText = decoder.decode(firstChunk.value || new Uint8Array())
    assert.match(firstText, /event: snapshot/)

    // Trigger live coding for Aurelia's Grand Vizier via POST /api/coding-trigger
    const trig = await fetch(`${base}/api/coding-trigger`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kingdomId: 'aurelia',
        triggerKind: 'winter_attrition',
        reason: 'Winter approaches with exposed field armies',
      }),
    }).then((r) => r.json())
    assert.equal(trig.ok, true)
    assert.equal(trig.version, 2)
    assert.equal(trig.coding.codingLoops.aurelia.acceptedSyntheses, 1)
    assert.ok(trig.coding.codingFeed.length >= 1)
    assert.equal(trig.coding.codingFeed[0].stage, 'swapped')
    assert.equal(trig.coding.codingFeed[0].rehearsalPassed, 5)

    // Verify SSE stream received live coding events
    let streamed = ''
    for (let i = 0; i < 4; i++) {
      const next = await reader.read()
      if (next.done) break
      streamed += decoder.decode(next.value || new Uint8Array())
      if (streamed.includes('event: coding') && streamed.includes('"swapped"')) break
    }
    assert.match(streamed, /event: coding/)
    assert.match(streamed, /swapped/)
    ac.abort()
    await reader.cancel().catch(() => {})

    // 4. Geopolitical shift (Treaty Break + Rival CP Surge) autonomously triggers Rival + Aurelia loops!
    const world = session.getWorld()
    world.season = 3 // Autumn: Winter approaches + mid-game shifts enabled
    world.kingdoms.ironhold.crownPoints = 94
    const res = await session.triggerLiveCoding(
      'ironhold',
      'Rival CP surge detected — Ironhold adapts coalition counter',
      { triggerKind: 'rival_cp_surge' },
      { force: true },
    )
    assert.equal(res.ok, true)
    assert.equal(res.rev.version, 2)
    assert.ok(session.getPublicState().codingLoops.ironhold.acceptedSyntheses >= 1)
  } finally {
    await session.close()
    await new Promise((resolve) => server.close(resolve))
  }
})

test('Sealed Continental Auctions (every 5 seasons): sealed bids, reserve check, escrow refunds, prizes & sandbox API', async () => {
  const world = createWorld(2026)

  // Advance to Season 5 -> Sealed Auction automatically opens!
  for (let i = 0; i < 4; i++) advanceSeasonEconomy(world)
  assert.equal(world.season, 5)
  assert.ok(world.activeAuction, 'Expected Sealed Continental Auction to open on Season 5')
  assert.equal(world.activeAuction.kind, 'relic')

  const aucId = world.activeAuction.id
  world.kingdoms.aurelia.gold = 120
  world.kingdoms.azure.gold = 130
  world.kingdoms.ironhold.gold = 100

  // Below-reserve bid rejected
  const lowBid = executeOrder(world, 'aurelia', { type: 'bid_auction', auctionId: aucId, goldBid: 10 })
  assert.equal(lowBid.ok, false)
  assert.match(lowBid.message, /reserve/i)

  // Sealed bids from Aurelia (65g), Azure (78g), Ironhold (52g)
  assert.equal(executeOrder(world, 'aurelia', { type: 'bid_auction', auctionId: aucId, goldBid: 65 }).ok, true)
  assert.equal(executeOrder(world, 'azure', { type: 'bid_auction', auctionId: aucId, goldBid: 78 }).ok, true)
  assert.equal(executeOrder(world, 'ironhold', { type: 'bid_auction', auctionId: aucId, goldBid: 52 }).ok, true)

  // Sealed privacy: Aurelia sees its own bid (65) and bidderCount (3), NEVER rival bid amounts!
  const aurView = buildAuctionView(world, 'aurelia').active
  assert.equal(aurView.myBid, 65)
  assert.equal(aurView.bidderCount, 3)
  assert.equal('bids' in aurView, false)

  // Escrow check before resolution
  assert.equal(world.kingdoms.aurelia.gold, 55)
  assert.equal(world.kingdoms.azure.gold, 52)
  assert.equal(world.kingdoms.ironhold.gold, 48)

  // Resolve auction: Azure wins Relic at 78g; Aurelia (65g) & Ironhold (52g) get 100% refund!
  const azureRelicsBefore = world.kingdoms.azure.relics
  const result = resolveActiveAuction(world)
  assert.equal(result.winnerId, 'azure')
  assert.equal(result.winningBid, 78)
  assert.equal(world.kingdoms.azure.relics, azureRelicsBefore + 1)
  assert.equal(world.kingdoms.azure.gold, 52) // paid 78g
  assert.equal(world.kingdoms.aurelia.gold, 120) // full refund
  assert.equal(world.kingdoms.ironhold.gold, 100) // full refund
  assert.equal(world.activeAuction, null)
  assert.equal(world.auctionHistory.length, 1)
  assert.equal(world.auctionHistory[0].bids.aurelia, 65)

  // Master Engineer lot boosts city maxHp & grants master_engineer boon
  const engAuc = spawnAuctionForSeason(world, 1)
  assert.equal(engAuc.kind, 'engineer')
  const capHpBefore = world.cities.find((c) => c.id === 'aurelia-cap').maxHp
  assert.equal(executeOrder(world, 'aurelia', { type: 'bid_auction', auctionId: engAuc.id, goldBid: 55 }).ok, true)
  const engRes = resolveActiveAuction(world)
  assert.equal(engRes.winnerId, 'aurelia')
  assert.ok(world.kingdoms.aurelia.auctionBoons.includes('master_engineer'))
  assert.equal(world.cities.find((c) => c.id === 'aurelia-cap').maxHp, capHpBefore + 20)

  // Veteran Mercenary Legion lot spawns Strength >= 36 mercenary ready to march
  const legAuc = spawnAuctionForSeason(world, 2)
  assert.equal(legAuc.kind, 'legion')
  world.kingdoms.ironhold.gold = 120
  assert.equal(executeOrder(world, 'ironhold', { type: 'bid_auction', auctionId: legAuc.id, goldBid: 68 }).ok, true)
  const legRes = resolveActiveAuction(world)
  assert.equal(legRes.winnerId, 'ironhold')
  const vetLegion = world.armies.find((a) => a.ownerId === 'ironhold' && a.isVeteran)
  assert.ok(vetLegion, 'Expected Veteran Legion to spawn for auction winner')
  assert.ok(vetLegion.strength >= 36)

  // Doctrine using ctx.auctions.active() & ctx.bidAuction() passes TypeScript + all 5 rehearsals!
  const aucDoctrine = `
    const auc = ctx.auctions.active()
    if (auc && !auc.myBid && ctx.kingdom.gold >= auc.reserveGold + 10) {
      const bid = Math.min(ctx.kingdom.gold - 5, Math.max(auc.reserveGold, Math.round(auc.estimatedValueGold * 0.75)))
      ctx.bidAuction(auc.id, bid)
    }
    const army = ctx.armies.find((a) => a.ownerId === ctx.kingdom.id && a.movesLeft > 0)
    if (army) {
      const step = ctx.stepToward(army.q, army.r, 6, 6)
      if (step) ctx.moveArmy(army.id, step.q, step.r)
    }
  `
  const rep = await verifyDoctrine('aurelia', aucDoctrine)
  assert.equal(rep.ok, true, `Auction doctrine failed: ${rep.problems.join('; ')}`)
})

test('Continental Congress Resolutions (every 4 seasons): Influence voting & real mechanical enforcement of all 4 decrees', async () => {
  const world = createWorld(2026)

  // Advance to Season 4 -> Continental Congress automatically convenes!
  for (let i = 0; i < 3; i++) advanceSeasonEconomy(world)
  assert.equal(world.season, 4)
  assert.ok(world.activeCongress, 'Expected Continental Congress to open on Season 4')

  // 1. Test Embargo Leader enforcement (blocks foreign caravans to/from leader & halves treaty gold)
  world.kingdoms.azure.crownPoints = 95
  spawnCongressForSeason(world, 'embargo_leader')
  assert.equal(world.activeCongress.targetKingdomId, 'azure')
  world.kingdoms.aurelia.influence = 40
  world.kingdoms.ironhold.influence = 40
  world.kingdoms.azure.influence = 30
  assert.equal(executeOrder(world, 'aurelia', { type: 'vote_congress', voteChoice: 'aye', influenceWeight: 18 }).ok, true)
  assert.equal(executeOrder(world, 'ironhold', { type: 'vote_congress', voteChoice: 'aye', influenceWeight: 15 }).ok, true)
  assert.equal(executeOrder(world, 'azure', { type: 'vote_congress', voteChoice: 'nay', influenceWeight: 20 }).ok, true)
  const embRes = resolveActiveCongress(world)
  assert.equal(embRes.passed, true)
  assert.equal(getActiveDecree(world).decreeId, 'embargo_leader')

  setTreaty(world, 'aurelia', 'azure', 'trade_pact')
  world.kingdoms.aurelia.gold = 100
  const blockedCaravan = executeOrder(world, 'aurelia', {
    type: 'caravan',
    fromCityId: 'aurelia-cap',
    toCityId: 'azure-cap',
  })
  assert.equal(blockedCaravan.ok, false)
  assert.match(blockedCaravan.message, /embargo/i)

  // 2. Test Open Trade Charter enforcement (caravans allowed without Trade Pact + 30% payout boost)
  const wOpen = createWorld(2026)
  wOpen.kingdoms.aurelia.gold = 100
  // Without Trade Pact with Ironhold, caravan normally fails
  assert.equal(
    executeOrder(wOpen, 'aurelia', { type: 'caravan', fromCityId: 'aurelia-cap', toCityId: 'ironhold-cap' }).ok,
    false,
  )
  spawnCongressForSeason(wOpen, 'open_trade_charter')
  assert.equal(executeOrder(wOpen, 'aurelia', { type: 'vote_congress', voteChoice: 'aye', influenceWeight: 15 }).ok, true)
  assert.equal(resolveActiveCongress(wOpen).passed, true)
  const openCaravan = executeOrder(wOpen, 'aurelia', {
    type: 'caravan',
    fromCityId: 'aurelia-cap',
    toCityId: 'ironhold-cap',
  })
  assert.equal(openCaravan.ok, true, 'Open Trade Charter should permit caravans to non-war kingdoms without Trade Pact')

  // 3. Test Winter Relief Compact enforcement (halves Winter attrition from 4 -> 2)
  const wWin = createWorld(2026)
  for (let i = 0; i < 3; i++) advanceSeasonEconomy(wWin) // S4 Winter
  spawnCongressForSeason(wWin, 'winter_relief_compact')
  assert.equal(executeOrder(wWin, 'aurelia', { type: 'vote_congress', voteChoice: 'aye', influenceWeight: 15 }).ok, true)
  assert.equal(resolveActiveCongress(wWin).passed, true)
  assert.equal(computeWinterForecast(wWin, 'aurelia').attritionPerSeason, 2)

  // Place unsupplied army and advance Winter -> Spring: loses only 2 Str instead of 4!
  const aur1 = wWin.armies.find((a) => a.id === 'aur-1')
  getHex(wWin, aur1.q, aur1.r).armyId = null
  aur1.q = 7
  aur1.r = 5
  getHex(wWin, 7, 5).armyId = aur1.id
  const strBefore = aur1.strength
  advanceSeasonEconomy(wWin)
  assert.equal(aur1.strength, strBefore - 2)

  // 4. Test Demilitarize Passes enforcement (extra -15 Influence sanction on war declaration)
  const wDemil = createWorld(2026)
  spawnCongressForSeason(wDemil, 'demilitarize_passes')
  assert.equal(executeOrder(wDemil, 'aurelia', { type: 'vote_congress', voteChoice: 'aye', influenceWeight: 10 }).ok, true)
  assert.equal(resolveActiveCongress(wDemil).passed, true)
  wDemil.kingdoms.aurelia.influence = 50
  setTreaty(wDemil, 'aurelia', 'ironhold', 'war', { brokenBy: 'aurelia' })
  assert.equal(wDemil.kingdoms.aurelia.influence, 35, 'Expected -15 Influence Congress sanction under Demilitarize Passes')

  // 5. Sandbox doctrine using ctx.congress.proposal() & ctx.voteCongress() passes verification
  const congDoctrine = `
    const prop = ctx.congress.proposal()
    if (prop && !prop.myVote && ctx.kingdom.influence >= 10) {
      const choice = prop.decreeId === 'embargo_leader' && prop.targetKingdomId === ctx.kingdom.id ? 'nay' : 'aye'
      ctx.voteCongress(choice, 8)
    }
    const army = ctx.armies.find((a) => a.ownerId === ctx.kingdom.id && a.movesLeft > 0)
    if (army) {
      const step = ctx.stepToward(army.q, army.r, 6, 6)
      if (step) ctx.moveArmy(army.id, step.q, step.r)
    }
  `
  const rep = await verifyDoctrine('aurelia', congDoctrine)
  assert.equal(rep.ok, true, `Congress doctrine failed: ${rep.problems.join('; ')}`)
})

test('Secret Back-Channel Pacts (ctx.diplomacy.secretPact): stealth, pincer bonus, scout discovery & REST endpoints', async () => {
  const { server, session } = createVerdantServer({ seed: 2026 })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const base = `http://127.0.0.1:${port}`

  try {
    const world = session.getWorld()

    // 1. Two rivals (Ironhold + Azure) seal a Secret Pact targeting House Aurelia
    world.kingdoms.aurelia.crownPoints = 90
    world.kingdoms.ironhold.influence = 40
    world.kingdoms.azure.relations.ironhold = 15
    const rivalPact = executeOrder(world, 'ironhold', {
      type: 'secret_pact',
      rivalId: 'azure',
      targetId: 'aurelia',
    })
    assert.equal(rivalPact.ok, true)
    assert.equal(rivalPact.accepted, true)

    // Stealth: hidden from House Aurelia and Sylvan Pact until scouted!
    assert.equal(getVisibleSecretPacts(world, 'aurelia').length, 0)
    assert.equal(getVisibleSecretPacts(world, 'sylvan').length, 0)
    assert.equal(getVisibleSecretPacts(world, 'ironhold').length, 1)
    assert.equal(getVisibleSecretPacts(world, 'azure').length, 1)

    const stHidden = await fetch(`${base}/api/state`).then((r) => r.json())
    assert.equal(stHidden.secretPacts.length, 0, 'Unscouted rival secret pact must stay hidden in /api/state')
    assert.ok(Array.isArray(stHidden.kingdoms.aurelia.crownPointHistory), 'Expected crownPointHistory in /api/state')

    // 2. Coordinated Pincer combat bonus: Ironhold deals higher siege damage to Aurelia with secret pact active
    const wNoPact = createWorld(2026)
    const wWithPact = createWorld(2026)
    setTreaty(wNoPact, 'ironhold', 'aurelia', 'war')
    setTreaty(wWithPact, 'ironhold', 'aurelia', 'war')
    setTreaty(wWithPact, 'azure', 'aurelia', 'war')
    wWithPact.kingdoms.azure.relations.ironhold = 20
    wWithPact.kingdoms.ironhold.influence = 40
    assert.equal(
      executeOrder(wWithPact, 'ironhold', { type: 'secret_pact', rivalId: 'azure', targetId: 'aurelia' }).accepted,
      true,
    )
    for (const wTest of [wNoPact, wWithPact]) {
      const atk = wTest.armies.find((a) => a.id === 'irn-2')
      const targetCity = wTest.cities.find((c) => c.id === 'aurelia-sun')
      const adj = hexNeighbors(targetCity.q, targetCity.r).find((n) => getHex(wTest, n.q, n.r)?.passable && !getHex(wTest, n.q, n.r).armyId)
      getHex(wTest, atk.q, atk.r).armyId = null
      atk.q = adj.q
      atk.r = adj.r
      atk.movesLeft = 2
      getHex(wTest, adj.q, adj.r).armyId = atk.id
      assert.equal(executeOrder(wTest, 'ironhold', { type: 'move', armyId: 'irn-2', q: targetCity.q, r: targetCity.r }).ok, true)
    }
    const hpNoPact = wNoPact.cities.find((c) => c.id === 'aurelia-sun').hp
    const hpWithPact = wWithPact.cities.find((c) => c.id === 'aurelia-sun').hp
    assert.ok(hpWithPact < hpNoPact, `Expected Secret Pincer Pact siege damage to leave lower HP (${hpWithPact} < ${hpNoPact})`)

    // 3. House Aurelia runs spy: scout on Ironhold -> uncovers the secret pact!
    const scoutRes = executeOrder(world, 'aurelia', { type: 'spy', rivalId: 'ironhold', spyKind: 'scout' })
    assert.equal(scoutRes.ok, true)
    assert.equal(scoutRes.uncoveredSecretPacts, 1)
    const visibleToAur = getVisibleSecretPacts(world, 'aurelia')
    assert.equal(visibleToAur.length, 1)
    assert.equal(visibleToAur[0].discoveredByIntel, true)
    assert.equal(visibleToAur[0].targetId, 'aurelia')

    // 3. REST POST /api/secret-pact lets House Aurelia seal its own Secret Pact with Sylvan against Ironhold
    world.kingdoms.aurelia.influence = 50
    const spHttp = await fetch(`${base}/api/secret-pact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rivalId: 'sylvan', targetId: 'ironhold' }),
    }).then((r) => r.json())
    assert.equal(spHttp.ok, true)
    assert.equal(spHttp.accepted, true)
    assert.equal(spHttp.state.secretPacts.length, 2) // 1 uncovered + 1 own

    // 4. REST POST /api/auction and POST /api/congress work end-to-end
    spawnAuctionForSeason(world, 0)
    world.kingdoms.aurelia.gold = 120
    const aucHttp = await fetch(`${base}/api/auction`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ auctionId: world.activeAuction.id, goldBid: 60 }),
    }).then((r) => r.json())
    assert.equal(aucHttp.ok, true)
    assert.equal(aucHttp.state.activeAuction.myBid, 60)

    spawnCongressForSeason(world, 'open_trade_charter')
    const congHttp = await fetch(`${base}/api/congress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ choice: 'aye', influenceWeight: 10 }),
    }).then((r) => r.json())
    assert.equal(congHttp.ok, true)
    assert.equal(congHttp.state.activeCongress.myVote.choice, 'aye')
    assert.equal(congHttp.state.activeCongress.myVote.weight, 10)

    // 5. Sandbox doctrine calling ctx.diplomacy.secretPact() & ctx.diplomacy.secretPacts() passes verification
    const spDoctrine = `
      const myPacts = ctx.diplomacy.secretPacts()
      if (myPacts.length === 0 && ctx.kingdom.influence >= 16) {
        const partner = ctx.rivals.find((r) => r.treaty !== 'war' && r.id !== 'ironhold')
        if (partner) ctx.diplomacy.secretPact(partner.id, 'ironhold')
      }
      const army = ctx.armies.find((a) => a.ownerId === ctx.kingdom.id && a.movesLeft > 0)
      if (army) {
        const step = ctx.stepToward(army.q, army.r, 6, 6)
        if (step) ctx.moveArmy(army.id, step.q, step.r)
      }
    `
    const rep = await verifyDoctrine('aurelia', spDoctrine)
    assert.equal(rep.ok, true, `Secret pact doctrine failed: ${rep.problems.join('; ')}`)

    // Invalid self-target teaches via error
    const badSp = await verifyDoctrine('aurelia', `ctx.diplomacy.secretPact('ironhold', 'ironhold')`)
    assert.equal(badSp.ok, false)
    assert.ok(badSp.problems.some((p) => /distinct third kingdom/i.test(p)))
  } finally {
    await session.close()
    await new Promise((resolve) => server.close(resolve))
  }
})

test('Iteration 5: quick-start preset directives forge & pass all 6 rehearsals, and frontend assets serve cleanly', async () => {
  const { server, session } = createVerdantServer({ seed: 2026 })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const base = `http://127.0.0.1:${port}`

  try {
    const presets = [
      {
        text: 'Build Anti-Leader Coalition & Bid Auctions',
        expectToken: /ctx\.auctions\.active|ctx\.gameTheory\.coalitionThreat/,
      },
      {
        text: 'Winter Logistics Fortress',
        expectToken: /ctx\.logistics\.winterForecast/,
      },
      {
        text: 'Maritime Trade Hegemony',
        expectToken: /ctx\.gameTheory\.allPayoffs|ctx\.economics\.bestAffordable/,
      },
    ]

    for (const preset of presets) {
      const res = await session.forgeDirective({ directive: preset.text, preview: true })
      assert.equal(res.ok, true, `Preset "${preset.text}" failed: ${(res.problems || []).join('; ')}`)
      assert.equal(res.proposal.rehearsal.results.length, 6)
      assert.ok(res.proposal.rehearsal.results.every((r) => r.ok))
      assert.match(res.proposal.code, preset.expectToken)
    }

    // Verify all core HTTP endpoints & static assets return 200 with Iteration 5 UX present
    const [health, st, stream, html, css, hexmap, appJs] = await Promise.all([
      fetch(`${base}/api/health`).then((r) => r.json()),
      fetch(`${base}/api/state`).then((r) => r.json()),
      fetch(`${base}/api/coding-stream`).then((r) => r.json()),
      fetch(`${base}/`).then((r) => r.text()),
      fetch(`${base}/style.css`).then((r) => r.text()),
      fetch(`${base}/hexmap.js`).then((r) => r.text()),
      fetch(`${base}/app.js`).then((r) => r.text()),
    ])

    assert.equal(health.ok, true)
    assert.equal(st.hexes.length, 140)
    assert.ok(st.knowledge && Array.isArray(st.knowledge.entries), 'Expected knowledge snapshot in /api/state')
    assert.ok(stream.codingLoops && Array.isArray(stream.codingFeed))
    assert.ok(stream.knowledge && Array.isArray(stream.knowledge.entries), 'Expected knowledge snapshot in /api/coding-stream')
    assert.ok(html.includes('btn-autonomous') && html.includes('doctrine-highlight') && html.includes('obs-knowledge-playbook') && html.includes('guide-modal'))
    assert.ok(css.includes('.ts-api-ns') && css.includes('.code-editor-shell') && css.includes('.knowledge-playbook-list'))
    assert.ok(hexmap.includes('_drawCoastalFoam') && hexmap.includes('_drawCoatOfArmsShield') && hexmap.includes('triggerGoldenShockwave') && hexmap.includes('spawnFloatingText'))
    assert.ok(appJs.includes('highlightTypeScript') && appJs.includes('toggleAutonomousMode') && appJs.includes('toggleGuideModal'))

    // Verify advancing a season + live coding populates the shared Royal Strategy Playbook
    await fetch(`${base}/api/turn`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    const stAfter = await fetch(`${base}/api/state`).then((r) => r.json())
    assert.ok(stAfter.knowledge.count >= 1, 'Expected shared Knowledge Ledger to record seasonal strategic lessons')
  } finally {
    await session.close()
    await new Promise((resolve) => server.close(resolve))
  }
})
