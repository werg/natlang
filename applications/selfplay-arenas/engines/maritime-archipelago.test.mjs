import test from 'node:test'
import assert from 'node:assert/strict'
import { validateEngineFamily } from '../core/contract.mjs'
import { checkFactionDoctrine, runMatch } from '../core/harness.mjs'
import * as engine from './maritime-archipelago.mjs'

test('validateEngineFamily passes and WORLDS match 12-world split & topology invariants', () => {
  const errors = validateEngineFamily(engine)
  assert.deepEqual(errors, [], `Contract validation errors: ${errors.join('; ')}`)
  assert.equal(engine.FAMILY_ID, 'maritime-archipelago')
  assert.deepEqual(engine.FAMILY_META.roles, ['navigator', 'gunner', 'quartermaster'])
  assert.equal(engine.WORLDS.length, 12)

  const splits = { train: 0, sanity: 0, holdout: 0 }
  for (let i = 0; i < engine.WORLDS.length; i++) {
    const w = engine.WORLDS[i]
    const prefix = `sea-${String(i + 1).padStart(2, '0')}-`
    assert.ok(w.id.startsWith(prefix), `World ${w.id} should start with ${prefix}`)
    assert.ok(w.factions.length >= 3 && w.factions.length <= 4, `World ${w.id} should have 3-4 factions`)
    splits[w.split] = (splits[w.split] || 0) + 1

    const state = engine.createWorld(w, 77)
    assert.ok(
      state.nodes.length >= 14 && state.nodes.length <= 20,
      `World ${w.id} expected 14-20 nodes, got ${state.nodes.length}`,
    )

    // Verify graph symmetry and full connectivity via BFS
    const visited = new Set([state.nodes[0].id])
    const queue = [state.nodes[0].id]
    while (queue.length) {
      const cur = state.nodeById[queue.shift()]
      for (const nbId of cur.neighbors) {
        const nb = state.nodeById[nbId]
        assert.ok(nb, `Missing neighbor ${nbId} in ${w.id}`)
        assert.ok(nb.neighbors.includes(cur.id), `Asymmetric edge ${cur.id} <-> ${nbId} in ${w.id}`)
        if (!visited.has(nbId)) {
          visited.add(nbId)
          queue.push(nbId)
        }
      }
    }
    assert.equal(visited.size, state.nodes.length, `Disconnected graph in ${w.id}`)
  }

  assert.equal(splits.train, 10)
  assert.equal(splits.sanity, 1)
  assert.equal(splits.holdout, 1)
})

test('all 5 baselineCodebase styles pass strict TypeScript doctrine typecheck', () => {
  const world = engine.WORLDS[0]
  const styles = ['weak_baseline', 'balanced', 'privateer', 'armada', 'merchant_prince']
  for (const style of styles) {
    const cb = engine.baselineCodebase(world, world.factions[0].id, style)
    assert.ok(typeof cb.doctrine === 'string' && cb.doctrine.length > 50)
    assert.ok(cb.directives && cb.directives.navigator && cb.directives.gunner && cb.directives.quartermaster)
    assert.ok(typeof cb.strategy === 'string' && cb.strategy.length > 20)
    const tsErrors = checkFactionDoctrine(cb.doctrine)
    assert.deepEqual(tsErrors, [], `Typecheck failed for style ${style}: ${tsErrors.join('; ')}`)
  }
})

test('wind alignment, headwind tacking, clear tailwind express sail, and monsoon wear work accurately', () => {
  const world = engine.WORLDS.find((w) => w.id === 'sea-11-emerald-lanes')
  const state = engine.createWorld(world, 101)

  // Construct deterministic geometry on nodes z01 -> z02 -> z03 going due East
  const z1 = state.nodeById.z01
  const z2 = state.nodeById.z02
  const z3 = state.nodeById.z03
  z1.x = 10
  z1.y = 50
  z2.x = 40
  z2.y = 50
  z3.x = 70
  z3.y = 50
  z1.weather = 'clear'
  z2.weather = 'clear'
  z3.weather = 'clear'
  if (!z1.neighbors.includes('z02')) z1.neighbors.push('z02')
  if (!z2.neighbors.includes('z01')) z2.neighbors.push('z01')
  if (!z2.neighbors.includes('z03')) z2.neighbors.push('z03')
  if (!z3.neighbors.includes('z02')) z3.neighbors.push('z02')

  // Wind blowing due East (index 0 = 'E')
  state.windIdx = 0
  const eastWind = engine.WIND_DIRS[0]
  const tailwindCost = engine.laneMoveCost(z1, z2, eastWind)
  const headwindCost = engine.laneMoveCost(z2, z1, eastWind)
  assert.ok(tailwindCost < 1.0, `Expected clear tailwind cost < 1, got ${tailwindCost}`)
  assert.ok(headwindCost > 1.2, `Expected headwind cost > 1.2, got ${headwindCost}`)

  // Frigate (speed 1.5) sailing 2 clear tailwind hops (0.65 + 0.65 = 1.30 <= 1.50) arrives in 1 tick!
  const frigate = state.ships.find((s) => s.factionId === 'admiralty' && s.shipClass === 'frigate')
  frigate.nodeId = 'z01'
  frigate.moveLeft = 1.5
  const expressRes = engine.applyFactionActions(state, 'admiralty', [
    { type: 'sail', actorId: frigate.id, to: 'z03' },
  ])
  assert.equal(expressRes.applied, 1)
  assert.equal(frigate.nodeId, 'z03')
  assert.ok(expressRes.events.some((e) => e.type === 'sail_express'))

  // Galleon (speed 1.0) sailing into direct headwind (z02 -> z01, cost 1.45) enters tacking, arrives next stepWorld!
  const galleon = {
    id: 'test_galleon',
    factionId: 'admiralty',
    shipClass: 'galleon',
    nodeId: 'z02',
    hp: 145,
    maxHp: 145,
    crew: 60,
    maxCrew: 60,
    cannons: 18,
    cargoCap: 72,
    cargo: { spice: 0, rum: 0, timber: 0, silk: 0 },
    relics: [],
    moveLeft: 1.0,
    tackingTo: null,
    blockading: null,
    acted: false,
    alive: true,
  }
  state.ships.push(galleon)

  const tackRes = engine.applyFactionActions(state, 'admiralty', [
    { type: 'sail', actorId: 'test_galleon', to: 'z01' },
  ])
  assert.equal(tackRes.applied, 1)
  assert.equal(galleon.nodeId, 'z02', 'Heavy galleon beating into headwind should tack first')
  assert.equal(galleon.tackingTo, 'z01')

  // Stepping the world completes tacking arrival into z01
  engine.stepWorld(state)
  assert.equal(galleon.nodeId, 'z01', 'Tacking galleon completes crossing on stepWorld')
  assert.equal(galleon.tackingTo, null)

  // Sailing into a monsoon deals storm damage
  z2.weather = 'monsoon'
  const hpBeforeStorm = galleon.hp
  const stormRes = engine.applyFactionActions(state, 'admiralty', [
    { type: 'sail', actorId: 'test_galleon', to: 'z02' },
  ])
  assert.equal(stormRes.applied, 1)
  if (galleon.tackingTo) engine.stepWorld(state)
  assert.ok(galleon.hp < hpBeforeStorm, 'Entering monsoon storm should damage hull')
})

test('strict fog-of-war hides enemies in monsoon storms and beyond adjacent clear zones', () => {
  const world = engine.WORLDS.find((w) => w.id === 'sea-11-emerald-lanes')
  const state = engine.createWorld(world, 202)

  // Clear all ships and place exact test positions on a 3-node chain: a -- b -- c
  for (const s of state.ships) s.alive = false
  for (const n of state.nodes) {
    n.owner = null
    n.weather = 'clear'
  }

  const a = state.nodes[0]
  const bId = a.neighbors[0]
  const b = state.nodeById[bId]
  const cId = b.neighbors.find((id) => id !== a.id && !a.neighbors.includes(id)) || b.neighbors.find((id) => id !== a.id)
  const c = state.nodeById[cId]

  // Place our scout ship at `a`, enemy1 at `b` (adjacent), enemy2 at `c` (2 hops away)
  const scout = state.ships.find((s) => s.factionId === 'admiralty')
  scout.alive = true
  scout.nodeId = a.id

  const enemyShips = state.ships.filter((s) => s.factionId === 'corsairs')
  const e1 = enemyShips[0]
  const e2 = enemyShips[1]
  e1.alive = true
  e1.nodeId = b.id
  e2.alive = true
  e2.nodeId = c.id

  // 1. In clear weather: adjacent enemy e1 IS spotted; 2-hop enemy e2 is NOT spotted
  let obs = engine.observeFaction(state, 'admiralty')
  assert.ok(obs.visibleEnemies.some((e) => e.id === e1.id), 'Adjacent clear-weather enemy must be visible')
  if (!a.neighbors.includes(c.id)) {
    assert.ok(!obs.visibleEnemies.some((e) => e.id === e2.id), '2-hop enemy must be hidden by fog-of-war')
  }

  // 2. When zone `b` becomes a monsoon storm: e1 is HIDDEN from adjacent scout at `a`!
  b.weather = 'monsoon'
  obs = engine.observeFaction(state, 'admiralty')
  assert.ok(!obs.visibleEnemies.some((e) => e.id === e1.id), 'Monsoon storm zone must hide ships from adjacent zones')

  // 3. If scout enters `b` (same sea zone as e1), scout spots e1 at close range,
  //    but scout inside monsoon cannot spot adjacent clear zone `c`!
  scout.nodeId = b.id
  c.weather = 'clear'
  obs = engine.observeFaction(state, 'admiralty')
  assert.ok(obs.visibleEnemies.some((e) => e.id === e1.id), 'Ships in same sea zone are spotted at close range')
  assert.ok(!obs.visibleEnemies.some((e) => e.id === e2.id), 'Ship inside monsoon cannot spot adjacent zones')
})

test('all maritime actions: trade_port, blockade, broadside, board_ship, issue_marque, chart_search, repair_port, commission_ship, message', () => {
  const world = engine.WORLDS[0]
  const state = engine.createWorld(world, 303)

  const admShip = state.ships.find((s) => s.factionId === 'admiralty' && s.shipClass === 'frigate')
  const corShip = state.ships.find((s) => s.factionId === 'corsairs' && s.shipClass === 'sloop')
  const homePort = state.nodeById[state.factions.admiralty.homePortId]
  const rivalPort = state.nodeById[state.factions.corsairs.homePortId]

  // 1. trade_port buys specialty & builds loyalty
  const goldBefore = state.factions.admiralty.gold
  const tr = engine.applyFactionActions(state, 'admiralty', [
    { type: 'trade_port', actorId: admShip.id, meta: { mode: 'auto' } },
  ])
  assert.equal(tr.applied, 1)
  assert.ok(state.factions.admiralty.gold < goldBefore, 'Auto trade at home port should buy cheap specialty cargo')

  // 2. issue_marque grants active Letter of Marque against corsairs
  const mq = engine.applyFactionActions(state, 'admiralty', [
    { type: 'issue_marque', target: 'corsairs' },
  ])
  assert.equal(mq.applied, 1)
  assert.ok(state.factions.admiralty.marques.corsairs > state.tick)

  // 3. broadside & board_ship with active Letter of Marque
  admShip.acted = false
  corShip.nodeId = admShip.nodeId
  corShip.hp = 20
  corShip.crew = 6
  const br = engine.applyFactionActions(state, 'admiralty', [
    { type: 'broadside', actorId: admShip.id, target: corShip.id },
  ])
  assert.equal(br.applied, 1)
  assert.equal(corShip.alive, false, 'Weakened sloop should sink under frigate broadside')
  assert.ok(state.factions.admiralty.privateerBounties > 0, 'Sinking under Letter of Marque awards privateer bounty')

  // Board a second weakened rival vessel to capture/plunder it
  const corShip2 = state.ships.find((s) => s.factionId === 'corsairs' && s.alive)
  corShip2.nodeId = admShip.nodeId
  corShip2.hp = 20
  corShip2.crew = 5
  admShip.acted = false
  const bd = engine.applyFactionActions(state, 'admiralty', [
    { type: 'board_ship', actorId: admShip.id, target: corShip2.id },
  ])
  assert.equal(bd.applied, 1)
  assert.ok(
    corShip2.factionId === 'admiralty' || bd.events.some((e) => e.plunderGold > 0),
    'Boarding weakened ship should capture or plunder it',
  )

  // 4. blockade rival port and step ticks until loyalty erodes & flips
  admShip.nodeId = rivalPort.id
  admShip.acted = false
  rivalPort.loyalty.corsairs = 42
  rivalPort.loyalty.admiralty = 50
  const blk = engine.applyFactionActions(state, 'admiralty', [
    { type: 'blockade', actorId: admShip.id, target: rivalPort.id },
  ])
  assert.equal(blk.applied, 1)
  assert.equal(rivalPort.blockadedBy, 'admiralty')
  engine.stepWorld(state)
  assert.equal(rivalPort.owner, 'admiralty', 'Sustained blockade should flip weakened rival port allegiance')

  // 5. chart_search recovers relic and banks it when docked at friendly port
  const relicNode = state.nodes.find((n) => n.relics.length > 0)
  assert.ok(relicNode, 'World must have at least one hidden relic node')
  admShip.nodeId = relicNode.id
  admShip.acted = false
  // Run up to 2 searches (second search is guaranteed on searchedBy)
  engine.applyFactionActions(state, 'admiralty', [{ type: 'chart_search', actorId: admShip.id }])
  if (admShip.relics.length === 0) {
    admShip.acted = false
    engine.applyFactionActions(state, 'admiralty', [{ type: 'chart_search', actorId: admShip.id }])
  }
  assert.equal(admShip.relics.length, 1, 'chart_search must recover hidden relic')

  // Dock at friendly home port & repair_port to bank relic + heal hull
  admShip.nodeId = homePort.id
  admShip.hp = 40
  admShip.acted = false
  state.factions.admiralty.gold = 400
  const rep = engine.applyFactionActions(state, 'admiralty', [
    { type: 'repair_port', actorId: admShip.id },
  ])
  assert.equal(rep.applied, 1)
  assert.ok(admShip.hp > 40, 'repair_port restores hull HP')
  assert.equal(state.factions.admiralty.relicsSecured, 1, 'Relic banked on docking at friendly port')

  // 6. commission_ship builds a new ship at friendly shipyard
  const shipsBefore = state.ships.filter((s) => s.alive && s.factionId === 'admiralty').length
  const com = engine.applyFactionActions(state, 'admiralty', [
    { type: 'commission_ship', target: homePort.id, item: 'schooner' },
  ])
  assert.equal(com.applied, 1)
  const shipsAfter = state.ships.filter((s) => s.alive && s.factionId === 'admiralty').length
  assert.equal(shipsAfter, shipsBefore + 1)

  // 7. message delivers diplomatic dispatch to rival mailbox
  const msg = engine.applyFactionActions(state, 'admiralty', [
    { type: 'message', target: 'east_isles', message: 'Propose safe passage in Spice Narrows.', meta: { kind: 'truce' } },
  ])
  assert.equal(msg.applied, 1)
  assert.ok(state.factions.east_isles.mailbox.some((m) => m.from === 'admiralty' && m.kind === 'truce'))
})

test('determinism: identical world + seed yields identical runMatch results', async () => {
  const world = engine.WORLDS.find((w) => w.id === 'sea-11-emerald-lanes')
  const r1 = await runMatch(engine, world, { seed: 2026 })
  const r2 = await runMatch(engine, world, { seed: 2026 })
  assert.deepEqual(r1.standings, r2.standings)
  assert.equal(r1.winnerId, r2.winnerId)
  assert.deepEqual(r1.timeline, r2.timeline)
  assert.deepEqual(r1.telemetry, r2.telemetry)
})

test('all 12 worlds complete cleanly via runMatch with delegations and zero runtime/type errors', async () => {
  for (let i = 0; i < engine.WORLDS.length; i++) {
    const world = engine.WORLDS[i]
    const res = await runMatch(engine, world, { seed: 42 + i * 17 })
    assert.equal(res.worldId, world.id)
    assert.equal(res.family, 'maritime-archipelago')
    assert.equal(res.standings.length, world.factions.length)
    assert.ok(res.winnerId, `World ${world.id} must produce a winnerId`)
    assert.ok(res.standings[0].score > 100, `Winner score too low in ${world.id}: ${res.standings[0].score}`)

    for (const f of world.factions) {
      const tel = res.telemetry[f.id]
      assert.deepEqual(tel.typeErrors, [], `Type errors in ${world.id}/${f.id}`)
      assert.deepEqual(tel.runtimeErrors, [], `Runtime errors in ${world.id}/${f.id}: ${tel.runtimeErrors.join('; ')}`)
      assert.ok(tel.delegations >= world.maxTicks, `Expected regular weak-worker delegations in ${world.id}/${f.id}`)
      assert.ok(tel.actionsApplied >= world.maxTicks, `Expected active gameplay actions in ${world.id}/${f.id}`)
    }
  }
})

test('strong styles (balanced, privateer, armada, merchant_prince) decisively beat weak_baseline', async () => {
  const world = engine.WORLDS.find((w) => w.id === 'sea-01-spice-strait')
  const strongStyles = ['balanced', 'privateer', 'armada', 'merchant_prince']

  for (const strongStyle of strongStyles) {
    const codebases = {
      admiralty: engine.baselineCodebase(world, 'admiralty', strongStyle),
      corsairs: engine.baselineCodebase(world, 'corsairs', 'weak_baseline'),
      east_isles: engine.baselineCodebase(world, 'east_isles', 'weak_baseline'),
      free_ports: engine.baselineCodebase(world, 'free_ports', 'weak_baseline'),
    }
    const res = await runMatch(engine, world, { codebases, seed: 555 })
    const strongRow = res.standings.find((s) => s.factionId === 'admiralty')
    const weakRows = res.standings.filter((s) => s.factionId !== 'admiralty')
    const maxWeakScore = Math.max(...weakRows.map((s) => s.score))

    assert.equal(
      res.winnerId,
      'admiralty',
      `Style ${strongStyle} (${strongRow.score}) should beat weak_baseline field (best weak: ${maxWeakScore})`,
    )
    assert.ok(
      strongRow.score >= maxWeakScore + 120,
      `Style ${strongStyle} (${strongRow.score}) should decisively outperform weak_baseline (${maxWeakScore})`,
    )
  }
})

test('cascading emergent world events (Great Monsoon Shift, Royal Treasure Fleet, Corsair Truce Summit) fire deterministically and expose obs.extra.worldEvent', () => {
  const world = engine.WORLDS[0]
  const state = engine.createWorld(world, 808)

  // Before mid-match trigger, worldEvent is null
  assert.equal(engine.observeFaction(state, 'admiralty').extra.worldEvent, null)

  // Advance deterministically until the first scheduled world event triggers
  const firstScheduledTick = state.scheduledWorldEvents[0].tick
  while (state.tick < firstScheduledTick) {
    engine.stepWorld(state)
  }
  const obsAtEvent = engine.observeFaction(state, 'admiralty')
  assert.ok(obsAtEvent.extra.worldEvent, 'Scheduled mid-match worldEvent must be exposed in obs.extra.worldEvent')
  assert.ok(
    ['great_monsoon_shift', 'royal_treasure_fleet', 'corsair_truce_summit'].includes(obsAtEvent.extra.worldEvent.id),
  )

  // Verify each of the 3 maritime world events explicitly
  const sMonsoon = engine.createWorld(world, 809)
  const windBefore = sMonsoon.windIdx
  const reefNode = sMonsoon.nodes.find((n) => n.kind === 'reef')
  const reefRiskBefore = reefNode.reefRisk
  engine.triggerMaritimeWorldEvent(sMonsoon, 'great_monsoon_shift')
  assert.equal(sMonsoon.windIdx, (windBefore + 4) % engine.WIND_DIRS.length, 'Great Monsoon Shift reverses trade winds')
  assert.ok(reefNode.reefRisk < reefRiskBefore, 'Great Monsoon Shift halves reef risk to open sheltered treasure reefs')
  assert.equal(engine.observeFaction(sMonsoon, 'admiralty').extra.worldEvent.id, 'great_monsoon_shift')

  const sFleet = engine.createWorld(world, 810)
  const fleetEv = engine.triggerMaritimeWorldEvent(sFleet, 'royal_treasure_fleet')
  assert.equal(fleetEv.id, 'royal_treasure_fleet')
  const targetSea = sFleet.nodeById[fleetEv.targetNodeId]
  assert.ok(targetSea.relics.some((r) => r.value === 260), 'Royal Treasure Fleet spawns 260-value bullion relic')
  assert.ok(sFleet.factions.admiralty.knownRelicNodes.includes(fleetEv.targetNodeId))

  const sSummit = engine.createWorld(world, 811)
  engine.triggerMaritimeWorldEvent(sSummit, 'corsair_truce_summit')
  const admShip = sSummit.ships.find((s) => s.factionId === 'admiralty' && s.shipClass === 'frigate')
  const corShip = sSummit.ships.find((s) => s.factionId === 'corsairs' && s.shipClass === 'sloop')
  corShip.nodeId = admShip.nodeId
  const repBefore = sSummit.factions.admiralty.reputation
  engine.applyFactionActions(sSummit, 'admiralty', [{ type: 'broadside', actorId: admShip.id, target: corShip.id }])
  assert.ok(sSummit.factions.admiralty.reputation <= repBefore - 5, 'Breaking Corsair Truce Summit penalizes reputation')
})

test('living reputation, fog-private secret agendas, and coordinated multi-action synergies work cleanly', () => {
  const world = engine.WORLDS[0]
  const state = engine.createWorld(world, 909)

  const obsAdm = engine.observeFaction(state, 'admiralty')
  const obsCor = engine.observeFaction(state, 'corsairs')

  // Secret agendas are distinct, populated, and strictly fog-of-war private
  assert.ok(obsAdm.extra.secretAgenda && obsAdm.extra.secretAgenda.id)
  assert.ok(obsCor.extra.secretAgenda && obsCor.extra.secretAgenda.id)
  assert.notEqual(obsAdm.extra.secretAgenda.id, obsCor.extra.secretAgenda.id)
  assert.equal(typeof obsAdm.extra.reputation, 'number')
  for (const r of obsAdm.extra.rivals) {
    assert.equal(r.secretAgenda, undefined, 'Rival secretAgenda must never leak in obs.extra.rivals')
    assert.equal(r.secretAgendaId, undefined)
  }

  // Completing secret agenda awards bonus points in scoreWorld
  state.factions.admiralty.secretAgendaId = 'monsoon_cartographer'
  const scoreBefore = engine.scoreWorld(state).standings.find((s) => s.factionId === 'admiralty').breakdown.agenda
  state.factions.admiralty.relicsSecured = 2
  const scoreAfter = engine.scoreWorld(state).standings.find((s) => s.factionId === 'admiralty').breakdown.agenda
  assert.equal(scoreBefore, 0)
  assert.equal(scoreAfter, 45, 'Fulfilling secret agenda must award +45 objective bonus')
  assert.equal(engine.observeFaction(state, 'admiralty').extra.secretAgenda.completed, true)

  // Coordinated Synergy 1: blockade + trade_port -> gunboat_diplomacy
  const admShips = state.ships.filter((s) => s.factionId === 'admiralty')
  const trader = admShips[0]
  const warship = admShips[1]
  const homePort = state.nodeById[state.factions.admiralty.homePortId]
  const rivalPort = state.nodeById[state.factions.corsairs.homePortId]
  trader.nodeId = homePort.id
  warship.nodeId = rivalPort.id
  warship.cannons = 12
  const syn1 = engine.applyFactionActions(state, 'admiralty', [
    { type: 'trade_port', actorId: trader.id, meta: { mode: 'auto' } },
    { type: 'blockade', actorId: warship.id, target: rivalPort.id },
  ])
  assert.ok(
    syn1.events.some((e) => e.type === 'synergy_combo' && e.combo === 'gunboat_diplomacy'),
    'blockade + trade_port in same tick must trigger gunboat_diplomacy synergy',
  )

  // Coordinated Synergy 2: chart_search + sail -> wind_charted_expedition
  trader.acted = false
  warship.acted = false
  const wreck = state.nodes.find((n) => n.kind === 'wreck') || state.nodes[5]
  trader.nodeId = wreck.id
  trader.moveLeft = 2.0
  const sailTarget = state.nodeById[warship.nodeId].neighbors[0]
  warship.moveLeft = 2.0
  const syn2 = engine.applyFactionActions(state, 'admiralty', [
    { type: 'chart_search', actorId: trader.id },
    { type: 'sail', actorId: warship.id, to: sailTarget },
  ])
  assert.ok(
    syn2.events.some((e) => e.type === 'synergy_combo' && e.combo === 'wind_charted_expedition'),
    'chart_search + sail in same tick must trigger wind_charted_expedition synergy',
  )
  assert.ok(engine.observeFaction(state, 'admiralty').extra.synergiesTriggered >= 2)
})

test('Iteration 3 Coding API: obs.extra.navigation & obs.extra.api expose polar-sail kinematics, reef curves, wind vector & portSpreads arbitrage matrix', () => {
  const world = engine.WORLDS[0]
  const state = engine.createWorld(world, 2027)
  const obs = engine.observeFaction(state, 'east_isles')

  assert.equal(obs.extra.api?.paradigm, 'vector-polar-sail-kinematics')
  assert.ok(obs.extra.navigation, 'obs.extra.navigation must be present')
  assert.deepEqual(obs.extra.api.navigation, obs.extra.navigation)

  const nav = obs.extra.navigation
  assert.equal(typeof nav.windVector.dx, 'number')
  assert.equal(typeof nav.windVector.dy, 'number')
  assert.equal(typeof nav.windVector.speed, 'number')
  assert.equal(typeof nav.windVector.headingRad, 'number')

  // Exact 2D zone coordinates for every zone
  assert.equal(Object.keys(nav.zones).length, state.nodes.length)
  for (const nd of state.nodes) {
    assert.equal(nav.zones[nd.id].x, nd.x)
    assert.equal(nav.zones[nd.id].y, nd.y)
    assert.equal(nav.zones[nd.id].relics, undefined, 'Navigation API must never leak hidden relics')
  }

  // Polar-sail velocity table & reef-risk curves for all 4 ship classes
  for (const cls of ['schooner', 'sloop', 'frigate', 'galleon']) {
    const p = nav.polarTable[cls]
    assert.ok(p && Array.isArray(p.curve) && p.curve.length >= 5, `Missing polar curve for ${cls}`)
    assert.ok(p.curve[0].ticksPerHop < p.curve[p.curve.length - 1].ticksPerHop, `${cls} tailwind must be faster than headwind`)
    const r = nav.reefRiskCurves[cls]
    assert.ok(r && r.byZoneKind.reef.scrapeProb > 0 && r.expectedDamageOnHit >= 3)
  }
  assert.equal(nav.polarTable.galleon.curve[nav.polarTable.galleon.curve.length - 1].requiresTacking, true)
  assert.equal(nav.polarTable.schooner.curve[0].expressTwoHopEligible, true)

  // Port-spreads arbitrage matrix
  const ports = state.nodes.filter((n) => n.kind === 'port')
  assert.equal(Object.keys(nav.portSpreads.matrix).length, ports.length)
  assert.ok(nav.portSpreads.topPairs.length > 0, 'Expected profitable arbitrage pairs in portSpreads')
  const topPair = nav.portSpreads.topPairs[0]
  assert.ok(topPair.netMarginPerUnit > 0)
  assert.equal(typeof topPair.bearingRad, 'number')
  assert.equal(typeof topPair.windDot, 'number')

  // Strong doctrine explicitly performs vector atan2/dot-product polar kinematics & triangular arbitrage
  const cb = engine.baselineCodebase(world, 'east_isles', 'merchant_prince')
  assert.ok(cb.doctrine.includes('Math.atan2'), 'Strong doctrine must use Math.atan2 vector heading math')
  assert.ok(cb.doctrine.includes('polarTable'), 'Strong doctrine must query polarTable')
  assert.ok(cb.doctrine.includes('bestTriangularTradeLeg'), 'Strong doctrine must solve triangular trade circuits')
  assert.deepEqual(checkFactionDoctrine(cb.doctrine), [])
})
