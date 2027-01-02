import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ROOM_IDS,
  SECTORS,
  createShipState,
  generateStarChart,
  validateForgedSector,
  offlineSectorForge,
  stepShip,
  applyPowerRoute,
  triggerOvercharge,
  triggerCoolReactor,
  tripCircuitBreaker,
  resetCircuitBreaker,
  createCircuitBypass,
  effectiveSystemPower,
  snapshotCircuits,
  applyEnemyEwarJam,
  counterJamCanBus,
  snapshotEwar,
  getLastBlackBoxIncident,
  firePlayerWeapon,
  deployDecoy,
  hackEnemy,
  launchAwayTeam,
  applyIncomingHit,
  dispatchDrone,
  setRoomVent,
  applyUpgrade,
  jumpNextSector,
  triggerBridgeDebate,
  resolveBridgeDebate,
  computeShipDerivatives,
  projectPowerAllocation,
  publishCanBus,
  readCanBus,
} from './ship.mjs'
import {
  OFFICER_IDS,
  createOfficerBank,
  executeOfficer,
  applyOfficerAction,
  verifyDoctrine,
} from './officers.mjs'
import { createBridge } from './bridge.mjs'
import { createStarwrightServer } from './server.mjs'

test('ship physics: 7 compartments, power conservation, reactor damage, overcharge & cool', () => {
  const s = createShipState(42)
  assert.equal(Object.keys(s.rooms).length, 7)
  for (const id of ROOM_IDS) assert.ok(s.rooms[id])

  applyPowerRoute(s, { shields: 4, weapons: 4, engines: 4, lifeSupport: 3, drones: 3 })
  const sum = Object.values(s.power.allocation).reduce((a, b) => a + b, 0)
  assert.ok(sum <= s.power.available, `allocated ${sum} exceeds available ${s.power.available}`)

  const beforeAvail = s.power.available
  assert.equal(triggerOvercharge(s), true)
  assert.equal(s.power.available, beforeAvail + 2)

  s.rooms.Reactor.fire = 60
  assert.equal(triggerCoolReactor(s), true)
  assert.equal(s.rooms.Reactor.fire, 10)
  assert.equal(s.ship.overchargeTicks, 0)

  s.rooms.Reactor.integrity = 20
  stepShip(s)
  assert.ok(s.power.available < beforeAvail)
})

test('thermodynamics: venting drops O2 and extinguishes fire; repair drones move & extinguish', () => {
  const s = createShipState(101)
  s.rooms.CargoAirlock.fire = 55
  s.rooms.CargoAirlock.o2 = 80
  setRoomVent(s, 'CargoAirlock', true)
  for (let i = 0; i < 12; i++) stepShip(s)
  assert.equal(s.rooms.CargoAirlock.o2, 0)
  assert.ok(s.rooms.CargoAirlock.fire < 20, `expected vacuum to kill fire, got ${s.rooms.CargoAirlock.fire}`)

  const s2 = createShipState(102)
  s2.rooms.Weapons.fire = 30
  s2.rooms.Weapons.integrity = 70
  assert.equal(dispatchDrone(s2, 'Weapons'), true)
  for (let i = 0; i < 20; i++) stepShip(s2)
  assert.equal(s2.rooms.Weapons.fire, 0)
  assert.ok(s2.rooms.Weapons.integrity > 70)
})

test('combat, missiles piercing shields, enemy destruction bounty, and upgrades', () => {
  const s = createShipState(202)
  s.enemy.disposition = 'hostile'
  s.enemy.ceaseFire = false
  s.enemy.shields = 20
  s.enemy.hull = 50
  s.ship.laserCharge = 100
  s.ship.missileCharge = 100
  s.power.allocation.weapons = 3

  const m = firePlayerWeapon(s, 'missile', 'weapons')
  assert.equal(m.ok, true)
  assert.equal(s.enemy.shields, 20)
  assert.ok(s.enemy.hull < 30)

  const l = firePlayerWeapon(s, 'laser', 'shields')
  assert.equal(l.ok, true)
  assert.equal(s.enemy.shields, 0)

  s.enemy.hull = 5
  s.ship.laserCharge = 100
  const scrapBefore = s.ship.scrap
  firePlayerWeapon(s, 'laser', 'hull')
  assert.equal(s.enemy.alive, false)
  assert.ok(s.ship.scrap > scrapBefore)

  s.ship.scrap = 80
  const upg = applyUpgrade(s, 'reactor')
  assert.equal(upg.ok, true)
  assert.equal(s.upgrades.reactor, 1)
  assert.equal(s.power.reactorCapacity, 12)

  // Decoy fabrication upgrade
  const decUpg = applyUpgrade(s, 'decoys')
  assert.equal(decUpg.ok, true)
  assert.equal(s.ship.decoys, 5)
})

test('branching 6-column star chart DAG topology, selectable branch jumps, and Hypergate Victory', () => {
  const chart = generateStarChart(303)
  assert.equal(chart.columns.length, 6)
  assert.deepEqual(
    chart.columns.map((c) => c.length),
    [1, 2, 3, 3, 2, 1],
  )

  // Verify every column node connects forward and every next-column node has >=1 incoming lane
  for (let col = 0; col < 5; col++) {
    const incoming = new Set()
    for (const id of chart.columns[col]) {
      const n = chart.nodes[id]
      assert.ok(n.edges.length >= 1, `node ${id} has no outgoing edges`)
      for (const tid of n.edges) {
        assert.equal(chart.nodes[tid].column, col + 1)
        incoming.add(tid)
      }
    }
    for (const tid of chart.columns[col + 1]) {
      assert.ok(incoming.has(tid), `node ${tid} is unreachable`)
    }
  }

  // Test selectable branching jumps & rejecting unreachable nodes
  const s = createShipState(303)
  assert.equal(SECTORS.length, 6)
  s.ship.jumpCharge = 100
  const badJump = jumpNextSector(s, { nodeId: 'c3-0' })
  assert.equal(badJump.ok, false)

  // Choose the 2nd branch in column 1 explicitly
  const branchChoice = s.starChart.reachableNodeIds[1]
  assert.ok(branchChoice)
  const j1 = jumpNextSector(s, { nodeId: branchChoice })
  assert.equal(j1.ok, true)
  assert.equal(s.starChart.currentNodeId, branchChoice)
  assert.equal(s.sectorIndex, 1)
  assert.ok(s.starChart.visitedNodeIds.includes(branchChoice))

  // Continue across columns 2..5 to Homeward Hypergate Victory
  for (let idx = 1; idx < 5; idx++) {
    s.ship.jumpCharge = 100
    const nextChoice = s.starChart.reachableNodeIds[s.starChart.reachableNodeIds.length - 1]
    const res = jumpNextSector(s, { nodeId: nextChoice })
    assert.equal(res.ok, true)
    assert.equal(res.victory, false)
    assert.equal(s.sectorIndex, idx + 1)
  }
  assert.equal(s.sector.id, 'homeward-hypergate')
  s.ship.jumpCharge = 100
  const fin = jumpNextSector(s)
  assert.equal(fin.ok, true)
  assert.equal(fin.victory, true)
  assert.equal(s.status, 'victory')
})

test('sector_forge validation: accepts valid forged payloads, rejects malformed ones, clamps bounds', () => {
  const s = createShipState(707)
  const targetNode = s.starChart.nodes[s.starChart.reachableNodeIds[0]]
  const good = offlineSectorForge(targetNode)
  const okCheck = validateForgedSector(good, targetNode)
  assert.equal(okCheck.ok, true)
  assert.equal(okCheck.problems.length, 0)
  assert.ok(okCheck.value.anomalyNarrative.length > 10)
  assert.ok(okCheck.value.derelictLog.length > 10)
  assert.ok(okCheck.value.tradeBargain.length > 5)

  // Out-of-range salvageBonus gets clamped and invalid disposition flagged
  const bad = validateForgedSector({ ...good, disposition: 'chaos', salvageBonus: 999 }, targetNode)
  assert.equal(bad.ok, false)
  assert.ok(bad.problems.some((p) => /disposition/i.test(p)))
  assert.equal(bad.value.salvageBonus, 25)

  const empty = validateForgedSector(null, targetNode)
  assert.equal(empty.ok, false)
})

test('new capability 1: deployDecoy draws incoming enemy missiles completely off-course', () => {
  const s = createShipState(811)
  const decoysBefore = s.ship.decoys
  const res = deployDecoy(s)
  assert.equal(res.ok, true)
  assert.equal(s.ship.decoys, decoysBefore - 1)
  assert.equal(s.ship.decoyActive, true)

  const hullBefore = s.ship.hull
  const shieldsBefore = s.ship.shields
  const hit = applyIncomingHit(s, { kind: 'missile', damage: 22, fireChance: 0.9, source: 'Corsair Frigate' })
  assert.equal(hit.decoyed, true)
  assert.equal(hit.hullDmg, 0)
  assert.equal(s.ship.hull, hullBefore)
  assert.equal(s.ship.shields, shieldsBefore)
  assert.equal(s.stats.missilesDecoyed, 1)
  assert.ok(s.fx.some((f) => f.type === 'missile_decoyed'))
})

test('new capability 2: hackEnemy temporarily disables enemy weapons or shields via E-War', () => {
  const s = createShipState(812)
  s.enemy.disposition = 'hostile'
  s.enemy.ceaseFire = false
  s.enemy.weapons[0].charge = 80

  const hw = hackEnemy(s, 'weapons')
  assert.equal(hw.ok, true)
  assert.equal(s.enemy.hackedSystem, 'weapons')
  assert.equal(s.enemy.weapons[0].charge, 40)
  assert.equal(s.stats.systemsHacked, 1)

  // Enemy weapons remain frozen while hacked
  for (let i = 0; i < 6; i++) stepShip(s)
  assert.equal(s.enemy.weapons[0].charge, 40)

  // Test shield hack
  s.ship.hackCooldown = 0
  s.enemy.shields = 40
  s.enemy.maxShields = 60
  const hs = hackEnemy(s, 'shields')
  assert.equal(hs.ok, true)
  assert.equal(s.enemy.hackedSystem, 'shields')
  assert.ok(s.enemy.shields < 40)
  const shAfterHack = s.enemy.shields
  stepShip(s)
  assert.equal(s.enemy.shields, shAfterHack) // Shield regen halted!
})

test('new capability 3: launchAwayTeam boards derelicts / weakened ships and recovers rare tech', () => {
  const s = createShipState(813)
  // Start sector has derelict SS Halcyon -> boardable!
  const launch = launchAwayTeam(s)
  assert.equal(launch.ok, true)
  assert.equal(s.ship.awayTeam.active, true)
  assert.equal(s.ship.awayTeam.phase, 'outbound')

  // Advance through outbound -> boarding -> returning -> completion
  for (let i = 0; i < 16; i++) stepShip(s)
  assert.equal(s.ship.awayTeam.active, false)
  assert.equal(s.stats.awayMissions, 1)
  assert.ok(s.ship.rareTech.length >= 1, 'expected rare tech reward from derelict away team')

  // Rejects boarding against a full-strength hostile warship
  s.ship.awayTeamCooldown = 0
  s.sector.archetype = 'pirate_ambush'
  s.enemy.shipClass = 'frigate'
  s.enemy.disposition = 'hostile'
  s.enemy.ceaseFire = false
  s.enemy.hull = s.enemy.maxHull
  const denied = launchAwayTeam(s)
  assert.equal(denied.ok, false)
  assert.equal(denied.reason, 'target_too_strong')
})

test('living crew morale, stress, interpersonal respect & bridge debates', () => {
  const s = createShipState(814)
  s.rooms.CargoAirlock.fire = 50
  s.rooms.CargoAirlock.crewPresent = false

  const debate = triggerBridgeDebate(s, 'fire_vent_vs_reactor')
  assert.ok(debate)
  assert.equal(debate.optionA.officerId, 'nora')
  assert.equal(debate.optionB.officerId, 'kael')

  const noraMoraleBefore = s.crew.nora.morale
  const kaelRespectBefore = s.crew.kael.respect.nora

  // Captain sides with Nora -> immediately vents CargoAirlock, boosts Nora morale/trust, adjusts Kael's respect
  const res = resolveBridgeDebate(s, 'a')
  assert.equal(res.ok, true)
  assert.equal(res.sidedWith, 'nora')
  assert.equal(s.rooms.CargoAirlock.vented, true)
  assert.ok(s.crew.nora.morale > noraMoraleBefore)
  assert.ok(s.crew.kael.respect.nora < kaelRespectBefore)
  assert.equal(s.activeDebate, null)
  assert.equal(s.stats.debatesResolved, 1)
  assert.equal(s.debateHistory.length, 1)
})

test('QuickJS officer execution & ctx.decide() + new capabilities (deployDecoy, hackEnemy, launchAwayTeam)', async () => {
  const s = createShipState(404)
  const bank = createOfficerBank()

  // 1. Trigger combat + low shields so Kael and Voss exercise ctx.decide()
  s.enemy.disposition = 'hostile'
  s.enemy.ceaseFire = false
  s.enemy.shields = 45
  s.ship.shields = 15
  s.ship.laserCharge = 100
  s.ship.missileCharge = 100
  s.rooms.CargoAirlock.fire = 68

  const kaelAsk = await executeOfficer(bank.kael, s)
  assert.equal(kaelAsk.kind, 'ask')
  assert.equal(kaelAsk.key, 'reactor_crisis')
  bank.kael.decisionCache.set('reactor_crisis', { value: 'shields_first', expiresAt: s.tick + 10 })
  const kaelDone = await executeOfficer(bank.kael, s)
  assert.equal(kaelDone.kind, 'done')
  assert.equal(kaelDone.action.do, 'routePower')
  applyOfficerAction(s, bank.kael, kaelDone.action)

  const vossAsk = await executeOfficer(bank.voss, s)
  assert.equal(vossAsk.kind, 'ask')
  bank.voss.decisionCache.set('missile_doctrine', { value: 'fire_missile', expiresAt: s.tick + 10 })
  const vossDone = await executeOfficer(bank.voss, s)
  assert.equal(vossDone.kind, 'done')
  assert.equal(vossDone.action.do, 'fireMissile')

  const noraDone = await executeOfficer(bank.nora, s)
  assert.equal(noraDone.kind, 'done')
  assert.equal(noraDone.action.do, 'ventRoom')
  assert.equal(noraDone.action.room, 'CargoAirlock')

  // 2. Verify Voss executes hackEnemy('weapons') when enemy weapons are imminent
  s.enemy.weapons[0].charge = 85
  s.ship.hackCooldown = 0
  const vossHack = await executeOfficer(bank.voss, s)
  assert.equal(vossHack.kind, 'done')
  assert.equal(vossHack.action.do, 'hackEnemy')
  assert.equal(vossHack.action.hackSystem, 'weapons')
  applyOfficerAction(s, bank.voss, vossHack.action)
  assert.equal(s.enemy.hackedSystem, 'weapons')

  // 3. Verify Lyra executes deployDecoy() when enemy missiles are imminent
  const s2 = createShipState(405)
  s2.enemy.disposition = 'hostile'
  s2.enemy.ceaseFire = false
  s2.enemy.weapons = [{ id: 'm1', kind: 'missile', name: 'Breacher', charge: 80, chargeRate: 5, damage: 16, fireChance: 0.4 }]
  const lyraDecoy = await executeOfficer(bank.lyra, s2)
  assert.equal(lyraDecoy.kind, 'done')
  assert.equal(lyraDecoy.action.do, 'deployDecoy')
  applyOfficerAction(s2, bank.lyra, lyraDecoy.action)
  assert.equal(s2.ship.decoyActive, true)

  // 4. Verify Nora executes launchAwayTeam() on a healthy ship facing a derelict
  const s3 = createShipState(406)
  const noraAway = await executeOfficer(bank.nora, s3)
  assert.equal(noraAway.kind, 'done')
  assert.equal(noraAway.action.do, 'launchAwayTeam')
  applyOfficerAction(s3, bank.nora, noraAway.action)
  assert.equal(s3.ship.awayTeam.active, true)
})

test('Holodeck verifyDoctrine: seed doctrines pass, bad code fails, custom standing orders enforced', async () => {
  const bank = createOfficerBank()
  for (const id of OFFICER_IDS) {
    const res = await verifyDoctrine(id, bank[id].store.code())
    assert.equal(res.ok, true, `${id} seed failed: ${res.problems.join('; ')}`)
    assert.equal(res.results.length, 5)
  }

  const badType = await verifyDoctrine('kael', 'return ctx.notARealMethod()')
  assert.equal(badType.ok, false)
  assert.ok(badType.problems.length > 0)

  const order = 'vent any room with fire severity > 50 unless crew is inside'
  const badNora = await verifyDoctrine(
    'nora',
    `const r = ctx.roomList.find(x => x.fire > 50)
if (r) return ctx.ventRoom(r.id)
return ctx.standby()`,
    { customOrder: order },
  )
  assert.equal(badNora.ok, false)
  assert.match(badNora.problems.join(' '), /crew is inside/i)

  const goodNora = await verifyDoctrine(
    'nora',
    `const emptyFire = ctx.roomList.find(x => x.fire > 50 && !x.crewPresent && !x.vented)
if (emptyFire) return ctx.ventRoom(emptyFire.id)
const anyIssue = ctx.roomList.find(x => x.fire > 0 || x.breach > 0)
if (anyIssue) return ctx.dispatchDrone(anyIssue.id)
return ctx.standby()`,
    { customOrder: order },
  )
  assert.equal(goodNora.ok, true, goodNora.problems.join('; '))
  assert.equal(goodNora.results.length, 6)

  // Standing order check for deployDecoy on Lyra
  const decoyOrder = 'deployDecoy whenever enemy missiles are imminent'
  const goodLyra = await verifyDoctrine('lyra', bank.lyra.store.code(), { customOrder: decoyOrder })
  assert.equal(goodLyra.ok, true, goodLyra.problems.join('; '))
  assert.equal(goodLyra.results.length, 6)
})

test('bridge offline workflow: order rewrite, diff, rollback, hail diplomacy, branching jump + sector_forge + logbook', async () => {
  const bridge = createBridge({ seed: 505, offline: true })
  try {
    for (let i = 0; i < 6; i++) await bridge.tickOnce()

    const ord = await bridge.issueOrder('Kael: whenever a Solar Flare or Ion Storm hits, push shields to max and pull power from weapons')
    assert.equal(ord.ok, true)
    assert.ok(ord.parsed.targets.includes('kael'))
    assert.equal(ord.rewrites.kael.ok, true)
    assert.equal(bridge.officers.kael.store.current().version, 2)
    assert.ok(bridge.officers.kael.store.current().diff.some((d) => d.kind === 'add'))

    const rb = bridge.rollbackOfficer('kael')
    assert.equal(rb.ok, true)
    assert.equal(bridge.officers.kael.store.current().version, 1)

    const hail = await bridge.sendHail('We offer 20 scrap in trade for 2 fuel rods and cease-fire.')
    assert.equal(hail.ok, true)
    assert.equal(bridge.state.enemy.ceaseFire, true)
    assert.ok(bridge.state.stats.hailsSent >= 1)

    // Jump to an explicit reachable star-chart node -> invokes sector_forge + logbook
    bridge.state.ship.jumpCharge = 100
    const targetNodeId = bridge.state.starChart.reachableNodeIds[1]
    const jp = await bridge.jump({ nodeId: targetNodeId })
    assert.equal(jp.ok, true)
    assert.equal(bridge.state.sectorIndex, 1)
    assert.equal(bridge.state.starChart.currentNodeId, targetNodeId)
    assert.ok(jp.forged && jp.forged.anomalyNarrative)
    assert.equal(bridge.state.sector.generated, true)
    await new Promise((r) => setTimeout(r, 30))
    await bridge.tickOnce()
    assert.ok(bridge.state.logbook.length >= 1)
  } finally {
    await bridge.close()
  }
})

test('HTTP server API routes (including starChart jump, tactical capabilities, debate resolve) work end-to-end', async () => {
  const app = createStarwrightServer({ seed: 606, offline: true, autoTick: false })
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r))
  const { port } = app.server.address()
  const base = `http://127.0.0.1:${port}`
  const json = async (path, method = 'GET', body) => {
    const res = await fetch(base + path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })
    return { status: res.status, data: await res.json() }
  }
  try {
    const health = await json('/api/health')
    assert.equal(health.status, 200)
    assert.equal(health.data.game, 'starwright')

    const stateRes = await json('/api/state')
    assert.equal(stateRes.status, 200)
    assert.equal(stateRes.data.ship.name, 'ISV Meridian')
    assert.equal(Object.keys(stateRes.data.officers).length, 4)
    assert.equal(stateRes.data.starChart.columns.length, 6)

    const pause = await json('/api/pause', 'POST', { paused: true })
    assert.equal(pause.data.paused, true)
    const speed = await json('/api/speed', 'POST', { speed: 4 })
    assert.equal(speed.data.speed, 4)

    // Tactical API routes: deployDecoy, hackEnemy, launchAwayTeam
    const decoyRes = await json('/api/tactical', 'POST', { action: 'deployDecoy' })
    assert.equal(decoyRes.status, 200)
    assert.equal(decoyRes.data.state.ship.decoyActive, true)

    const hackRes = await json('/api/tactical', 'POST', { action: 'hackEnemy', system: 'weapons' })
    assert.equal(hackRes.status, 200)
    assert.equal(hackRes.data.state.enemy.hackedSystem, 'weapons')

    const awayRes = await json('/api/tactical', 'POST', { action: 'launchAwayTeam' })
    assert.equal(awayRes.status, 200)
    assert.equal(awayRes.data.state.ship.awayTeam.active, true)

    // Bridge Debate API route
    app.bridge.state.rooms.CargoAirlock.fire = 48
    triggerBridgeDebate(app.bridge.state, 'fire_vent_vs_reactor')
    const debRes = await json('/api/debate/resolve', 'POST', { choice: 'b' })
    assert.equal(debRes.status, 200)
    assert.equal(debRes.data.sidedWith, 'kael')
    assert.equal(debRes.data.state.activeDebate, null)

    const order = await json('/api/order', 'POST', {
      command: 'Nora: vent any room with fire severity > 50 unless crew is inside',
    })
    assert.equal(order.status, 200)
    assert.equal(order.data.ok, true)

    const offDetail = await json('/api/officer/nora')
    assert.equal(offDetail.status, 200)
    assert.ok(offDetail.data.officer.history.length >= 2)

    const badEdit = await json('/api/officer/nora/code', 'POST', { code: 'return ctx.explode()' })
    assert.equal(badEdit.status, 400)
    assert.equal(badEdit.data.ok, false)

    const rb = await json('/api/officer/nora/rollback', 'POST', {})
    assert.equal(rb.status, 200)
    assert.equal(rb.data.ok, true)

    const hail = await json('/api/hail', 'POST', { message: 'We come in peace.' })
    assert.equal(hail.status, 200)
    assert.equal(hail.data.ok, true)

    const upg = await json('/api/upgrade', 'POST', { kind: 'missiles' })
    assert.equal(upg.status, 200)
    assert.equal(upg.data.ok, true)

    app.bridge.state.ship.jumpCharge = 100
    const chosenNode = app.bridge.state.starChart.reachableNodeIds[0]
    const jump = await json('/api/jump', 'POST', { nodeId: chosenNode })
    assert.equal(jump.status, 200)
    assert.equal(jump.data.state.sectorIndex, 1)
    assert.equal(jump.data.state.starChart.currentNodeId, chosenNode)

    const fresh = await json('/api/new', 'POST', { seed: 777 })
    assert.equal(fresh.status, 200)
    assert.equal(fresh.data.state.sectorIndex, 0)

    // Live coding stream & CAN-bus / derivatives endpoints
    const cs = await json('/api/coding-stream')
    assert.equal(cs.status, 200)
    assert.equal(cs.data.ok, true)
    assert.equal(Object.keys(cs.data.officers).length, 4)
    assert.ok(typeof cs.data.derivatives.dShieldsPerTick === 'number')
    assert.ok(Array.isArray(cs.data.canBus.history))

    const trig = await json('/api/coding-stream/trigger', 'POST', {
      officerId: 'kael',
      triggerType: 'hull_spike',
      reason: 'API test hull spike patch',
    })
    assert.equal(trig.status, 200)
    assert.equal(trig.data.ok, true)
    assert.ok(trig.data.state.officers.kael.version >= 2)
    assert.ok(trig.data.codingStream.stream.some((e) => e.kind === 'swapped' && e.officerId === 'kael'))

    for (const file of ['/', '/style.css', '/canvas.js', '/app.js']) {
      const r = await fetch(base + file)
      assert.equal(r.status, 200, `failed to serve ${file}`)
    }
  } finally {
    await app.close()
  }
})

test('control-systems API 1: ctx.telemetry.derivatives() exact coupled dShields/dt, dHull/dt, dReactorTemp, roomO2Rates, roomFireGrowth & enemyTimeToFire', async () => {
  const s = createShipState(901)
  s.hazardState = { active: true, kind: 'ion_storm', intensity: 90, warning: true, countdown: 0, surgeTicks: 0 }
  s.power.allocation = { shields: 1, weapons: 2, engines: 2, lifeSupport: 1, drones: 1 }
  s.rooms.Shields.integrity = 40
  s.ship.shields = 12
  s.ship.overchargeTicks = 8
  s.rooms.Reactor.fire = 65
  s.rooms.CargoAirlock.fire = 50
  s.rooms.CargoAirlock.vented = true
  s.rooms.CargoAirlock.o2 = 40
  s.enemy.disposition = 'hostile'
  s.enemy.ceaseFire = false
  s.enemy.weapons = [
    { id: 'l1', kind: 'laser', name: 'Lance', charge: 86, chargeRate: 7, damage: 10, fireChance: 0.2 },
    { id: 'm1', kind: 'missile', name: 'Breacher', charge: 90, chargeRate: 5, damage: 16, fireChance: 0.4 },
  ]

  const hostD = computeShipDerivatives(s)
  assert.ok(hostD.dShieldsPerTick < 0, `expected negative dShieldsPerTick in ion storm with damaged shields, got ${hostD.dShieldsPerTick}`)
  assert.ok(hostD.dHullPerTick < 0, `expected negative dHullPerTick from >60 Reactor fire, got ${hostD.dHullPerTick}`)
  assert.ok(hostD.dReactorTemp > 0, `expected positive dReactorTemp under overcharge+fire, got ${hostD.dReactorTemp}`)
  assert.equal(hostD.roomO2Rates.CargoAirlock, -24)
  assert.equal(hostD.roomFireGrowth.Reactor, 1.5)
  assert.equal(hostD.enemyTimeToFire, 2)
  assert.equal(hostD.enemyMissileTimeToFire, 2)

  // Verify exact same derivatives inside QuickJS sandbox & Holodeck typecheck
  const bank = createOfficerBank()
  const derivDoctrine = `const d = ctx.telemetry.derivatives()
ctx.state.captured = d
if (d.dReactorTemp > 0 && ctx.ship.coolReady) return ctx.coolReactor()
return ctx.routePower({ shields: ctx.power.caps.shields, weapons: 1, engines: 2, lifeSupport: 1, drones: 2 })`
  const check = await verifyDoctrine('kael', derivDoctrine)
  assert.equal(check.ok, true, check.problems.join('; '))

  bank.kael.store.commit(derivDoctrine, { author: 'test', note: 'derivatives probe' })
  const out = await executeOfficer(bank.kael, s)
  assert.equal(out.kind, 'done')
  assert.equal(out.action.do, 'coolReactor')
  assert.deepEqual(bank.kael.state.captured, hostD)

  // Reactor coolant drops core temperature and extinguishes fire
  s.ship.reactorTemp = 90
  assert.equal(triggerCoolReactor(s), true)
  assert.ok(s.ship.reactorTemp < 65)
})

test('control-systems API 2: ctx.bus inter-officer CAN-bus messaging (Voss -> Lyra -> Kael on exact same tick)', async () => {
  const s = createShipState(902)
  const bank = createOfficerBank()
  s.enemy.disposition = 'hostile'
  s.enemy.ceaseFire = false
  s.enemy.shields = 20
  s.ship.shields = 40
  s.ship.maxShields = 100
  s.ship.hackCooldown = 10 // Force Voss to broadcast & fire instead of hacking
  s.ship.laserCharge = 100
  s.enemy.weapons = [{ id: 'm1', kind: 'missile', name: 'Breacher', charge: 90, chargeRate: 5, damage: 16, fireChance: 0.4 }]

  // 1. Voss detects missile ETA=2 and publishes to 'threat.missile' on ctx.bus
  const vossOut = await executeOfficer(bank.voss, s)
  assert.equal(vossOut.kind, 'done')
  applyOfficerAction(s, bank.voss, vossOut.action)

  const busMsg = readCanBus(s, 'threat.missile')
  assert.ok(busMsg, 'expected Voss to publish threat.missile on CAN-bus')
  assert.equal(busMsg.from, 'voss')
  assert.equal(busMsg.payload.incomingMissileEta, 2)

  // 2. Lyra reads 'threat.missile' on the exact same tick, publishes 'helm.countermeasure', and fires deployDecoy()
  const lyraOut = await executeOfficer(bank.lyra, s)
  assert.equal(lyraOut.kind, 'done')
  assert.equal(lyraOut.action.do, 'deployDecoy')
  applyOfficerAction(s, bank.lyra, lyraOut.action)
  assert.equal(s.ship.decoyActive, true)
  assert.equal(readCanBus(s, 'helm.countermeasure')?.from, 'lyra')

  // 3. Kael reads 'threat.missile' on the exact same tick and shifts power to max shields!
  const kaelOut = await executeOfficer(bank.kael, s)
  assert.equal(kaelOut.kind, 'done')
  assert.equal(kaelOut.action.do, 'routePower')
  assert.equal(kaelOut.action.plan.shields, s.power.caps.shields)
  applyOfficerAction(s, bank.kael, kaelOut.action)
  assert.equal(s.power.allocation.shields, s.power.caps.shields)
  assert.ok(s.stats.canBusMessages >= 3)

  // Verify stale bus topics expire after 16 ticks
  publishCanBus(s, 'bridge', 'test.ephemeral', { ok: true })
  assert.ok(readCanBus(s, 'test.ephemeral'))
  s.tick += 20
  assert.equal(readCanBus(s, 'test.ephemeral'), null)
})

test('control-systems API 3: ctx.sim.projectPower() pure deterministic lookahead matches ship physics without mutation', async () => {
  const s = createShipState(903)
  s.hazardState = { active: true, kind: 'ion_storm', intensity: 80, warning: true, countdown: 0, surgeTicks: 0 }
  const allocBefore = { ...s.power.allocation }
  const candidate = { shields: 4, weapons: 2, engines: 3, lifeSupport: 1, drones: 0 }
  const hostProj = projectPowerAllocation(s, candidate)

  assert.equal(hostProj.withinBudget, true)
  assert.equal(hostProj.maxShields, 100)
  assert.ok(hostProj.shieldRegenPerTick > hostProj.netShieldRatePerTick) // ion storm drain accounted for
  assert.ok(hostProj.evadeChance > 0.15)
  assert.ok(hostProj.laserChargePerTick > 8)

  const bank = createOfficerBank()
  const simDoctrine = `const defPlan = { shields: 4, weapons: 2, engines: 3, lifeSupport: 1, drones: 0 }
const offPlan = { shields: 1, weapons: 4, engines: 2, lifeSupport: 1, drones: 2 }
const defProj = ctx.sim.projectPower(defPlan)
const offProj = ctx.sim.projectPower(offPlan)
ctx.state.defProj = defProj
ctx.state.offProj = offProj
return ctx.routePower(defProj.netShieldRatePerTick > offProj.netShieldRatePerTick ? defPlan : offPlan)`
  const check = await verifyDoctrine('kael', simDoctrine)
  assert.equal(check.ok, true, check.problems.join('; '))

  bank.kael.store.commit(simDoctrine, { author: 'test', note: 'projectPower lookahead' })
  const out = await executeOfficer(bank.kael, s)
  assert.equal(out.kind, 'done')
  assert.deepEqual(bank.kael.state.defProj, hostProj)
  assert.ok(bank.kael.state.offProj.laserChargePerTick > bank.kael.state.defProj.laserChargePerTick)
  // Live state must NOT have been mutated by ctx.sim.projectPower()
  assert.deepEqual(s.power.allocation, allocBefore)
})

test('continuous live code-writing loop: hull spike, fire spread, shield penetration & new sector archetype auto-patch mid-flight', async () => {
  const bridge = createBridge({ seed: 904, offline: true, liveCoding: true, liveCodingCooldownMs: 0 })
  try {
    await bridge.ensureSeedRehearsals()
    // 1. Hull drops > 15 in 4 ticks -> Kael autonomously synthesizes & hot-swaps v2
    bridge.state.telemetryTrack.hullHistory = [100, 100, 98, 95]
    bridge.state.ship.hull = 76
    await bridge.tickOnce()
    await bridge.waitForLiveCoding()
    assert.ok(bridge.officers.kael.store.current().version >= 2, 'Kael should auto-patch on >15 hull drop in 4 ticks')
    assert.ok(bridge.state.stats.autoPatchesApplied >= 1)

    // 2. Uncontrolled fire spreads across 2 rooms -> Nora autonomously synthesizes & hot-swaps v2
    bridge.state.rooms.Weapons.fire = 42
    bridge.state.rooms.Shields.fire = 38
    await bridge.tickOnce()
    await bridge.waitForLiveCoding()
    assert.ok(bridge.officers.nora.store.current().version >= 2, 'Nora should auto-patch on uncontrolled fire spread')

    // 3. Enemy weapon penetrates shields -> Voss autonomously synthesizes & hot-swaps v2
    bridge.state.rooms.Weapons.fire = 0
    bridge.state.rooms.Shields.fire = 0
    bridge.state.ship.shields = 0
    bridge.state.ship.evading = false
    bridge.state.power.allocation.engines = 0
    bridge.state.rooms.Bridge.integrity = 20 // ensure evadeChance = 0 for deterministic hit
    applyIncomingHit(bridge.state, { kind: 'laser', damage: 10, fireChance: 0, breachChance: 0, source: 'Raider' })
    // Set penetration tick to next tick right after stepShip increments tick (or test directly via tickOnce when enemy fires)
    bridge.state.enemy.disposition = 'hostile'
    bridge.state.enemy.ceaseFire = false
    bridge.state.enemy.weapons = [{ id: 'l1', kind: 'laser', name: 'Beam', charge: 99, chargeRate: 10, damage: 8, fireChance: 0 }]
    await bridge.tickOnce()
    await bridge.waitForLiveCoding()
    assert.ok(bridge.officers.voss.store.current().version >= 2, 'Voss should auto-patch when enemy weapon penetrates shields')

    // 4. Jump into a brand-new forged sector archetype -> affected specialist auto-patches
    const patchesBeforeJump = bridge.state.stats.autoPatchesApplied
    bridge.state.ship.jumpCharge = 100
    const nextNode = bridge.state.starChart.reachableNodeIds[0]
    const jp = await bridge.jump({ nodeId: nextNode })
    assert.equal(jp.ok, true)
    await bridge.waitForLiveCoding()
    assert.ok(bridge.state.stats.autoPatchesApplied > patchesBeforeJump, 'entering brand-new forged sector archetype should trigger auto-patch')

    const stream = bridge.getCodingStream()
    assert.equal(stream.ok, true)
    assert.ok(stream.stream.filter((e) => e.kind === 'swapped').length >= 4)
    assert.ok(bridge.state.fx.some((f) => f.type === 'auto_code_flash'))
  } finally {
    await bridge.close()
  }
})

test('iteration 4.1: thermal (>88°C) & Ion-arc breaker trips, ctx.circuits.resetBreaker() & emergency bypass() + cascading fault collapse', async () => {
  // 1. Thermal overload (>88°C) trips highest-powered subsystem offline
  const s = createShipState(1401)
  s.power.allocation = { shields: 4, weapons: 2, engines: 2, lifeSupport: 1, drones: 1 }
  s.ship.reactorTemp = 91
  stepShip(s)
  const circ1 = snapshotCircuits(s)
  assert.ok(circ1.tripped.includes('shields'), `expected shields breaker to trip at >88°C, got ${circ1.tripped}`)
  assert.equal(effectiveSystemPower(s, 'shields'), 0)
  assert.equal(s.ship.maxShields, 0)
  assert.ok(s.fx.some((f) => f.type === 'breaker_trip'))

  // 2. Emergency redundant bypass from intact engines restores shields shunt power via Kael's QuickJS ctx.circuits.bypass()
  const bank = createOfficerBank()
  s.ship.coolCooldown = 10 // keep Kael focused on breaker recovery rather than coolReactor
  s.circuits.resetCooldown = 3 // reset on cooldown -> Kael must route emergency bypass!
  const kaelBypass = await executeOfficer(bank.kael, s)
  assert.equal(kaelBypass.kind, 'done')
  assert.equal(kaelBypass.action.do, 'bypass')
  assert.equal(kaelBypass.action.toSystem, 'shields')
  assert.notEqual(kaelBypass.action.fromSystem, 'shields')
  applyOfficerAction(s, bank.kael, kaelBypass.action)

  assert.ok(s.circuits.bypasses.length === 1)
  assert.ok(effectiveSystemPower(s, 'shields') >= 1, 'bypass should restore emergency shield power')
  assert.ok(s.ship.maxShields > 0, 'bypassed shields should restore maxShields > 0')

  // 3. Cascading fault: if the bypass donor trips, the bypass collapses immediately!
  const donorSys = s.circuits.bypasses[0].from
  const cascade = tripCircuitBreaker(s, donorSys, 'thermal_overload')
  assert.equal(cascade.ok, true)
  assert.equal(s.circuits.bypasses.length, 0, 'bypass must collapse when donor subsystem trips')
  assert.equal(effectiveSystemPower(s, 'shields'), 0)

  // 4. Resetting breaker via Nora's QuickJS ctx.circuits.resetBreaker() restores primary conduit
  s.circuits.resetCooldown = 0
  s.ship.reactorTemp = 74
  const noraReset = await executeOfficer(bank.nora, s)
  assert.equal(noraReset.kind, 'done')
  assert.equal(noraReset.action.do, 'resetBreaker')
  applyOfficerAction(s, bank.nora, noraReset.action)
  assert.equal(s.circuits.breakers[noraReset.action.system].tripped, false)
  assert.ok(s.stats.breakersReset >= 1)

  // 5. Enemy Ion hit arcs through Weapons conduit and trips Weapons breaker
  const sIon = createShipState(1402)
  sIon.ship.shields = 5
  sIon.power.allocation.engines = 0
  sIon.rooms.Bridge.integrity = 20 // evadeChance = 0 for deterministic ion impact
  applyIncomingHit(sIon, { kind: 'ion', damage: 16, roomId: 'Weapons', source: 'Vesper Corvette' })
  assert.equal(sIon.circuits.breakers.weapons.tripped, true)
  assert.equal(sIon.circuits.breakers.weapons.cause, 'ion_arc')
  assert.equal(effectiveSystemPower(sIon, 'weapons'), 0)

  // Direct API reset/bypass helpers + Holodeck standing order check
  const byp = createCircuitBypass(sIon, 'engines', 'weapons', 'Kael')
  assert.equal(byp.ok, true)
  assert.ok(effectiveSystemPower(sIon, 'weapons') >= 1)
  const rst = resetCircuitBreaker(sIon, 'weapons', 'Kael')
  assert.equal(rst.ok, true)
  assert.equal(sIon.circuits.breakers.weapons.tripped, false)

  const holoCheck = await verifyDoctrine('kael', bank.kael.store.code(), {
    customOrder: 'Kael: if shields breaker trips while reset is on cooldown, route an emergency bypass conduit',
  })
  assert.equal(holoCheck.ok, true, holoCheck.problems.join('; '))
})

test('iteration 4.2: adversarial enemy E-War CAN-bus spoofing, blast-door locking & Voss ctx.ew.counterJam()', async () => {
  const s = createShipState(1403)
  const bank = createOfficerBank()
  s.rooms.CargoAirlock.fire = 65
  s.rooms.CargoAirlock.crewPresent = false

  // Inject enemy E-War CAN-bus spoofing & lock CargoAirlock blast doors
  const jam = applyEnemyEwarJam(s, { source: 'INS Sovereign', duration: 14, lockRoom: 'CargoAirlock' })
  assert.equal(jam.ok, true)
  assert.equal(snapshotEwar(s).jammed, true)
  assert.equal(s.rooms.CargoAirlock.doorLocked, true)
  assert.ok(readCanBus(s, 'ewar.noise')?.spoofed === true)
  assert.ok(readCanBus(s, 'threat.missile')?.spoofed === true)

  // Blast-door lock blocks venting until counter-jammed
  assert.equal(setRoomVent(s, 'CargoAirlock', true), false)
  assert.equal(s.rooms.CargoAirlock.vented, false)

  // Nora sees doorLocked=true and dispatches drone instead of venting a locked door
  const noraOut = await executeOfficer(bank.nora, s)
  assert.equal(noraOut.kind, 'done')
  assert.equal(noraOut.action.do, 'dispatchDrone')

  // Lyra ignores spoofed threat.missile frame while jammed
  const lyraOut = await executeOfficer(bank.lyra, s)
  assert.notEqual(lyraOut.action?.do, 'deployDecoy')

  // Voss detects jamming via ctx.ew.status() and runs ctx.ew.counterJam()
  const vossOut = await executeOfficer(bank.voss, s)
  assert.equal(vossOut.kind, 'done')
  assert.equal(vossOut.action.do, 'counterJam')
  applyOfficerAction(s, bank.voss, vossOut.action)

  const ewAfter = snapshotEwar(s)
  assert.equal(ewAfter.jammed, false)
  assert.equal(ewAfter.lockedRooms.length, 0)
  assert.equal(s.rooms.CargoAirlock.doorLocked, false)
  assert.equal(readCanBus(s, 'ewar.noise'), null, 'spoofed CAN topic must be scrubbed')
  assert.equal(readCanBus(s, 'ewar.auth')?.payload?.authenticated, true)
  assert.equal(s.stats.ewarScrubbed, 1)

  // Blast doors now vent cleanly after counter-jam!
  assert.equal(setRoomVent(s, 'CargoAirlock', true), true)
  assert.equal(s.rooms.CargoAirlock.vented, true)

  // Cryptographic immunity blocks immediate re-jamming
  const blocked = applyEnemyEwarJam(s, { source: 'INS Sovereign', duration: 12 })
  assert.equal(blocked.ok, false)
  assert.equal(blocked.reason, 'bus_authenticated')

  // Verify Holodeck standing order check for counterJam
  const holoEw = await verifyDoctrine('voss', bank.voss.store.code(), {
    customOrder: 'Voss: immediately run counterJam whenever enemy E-War spoofs CAN-bus',
  })
  assert.equal(holoEw.ok, true, holoEw.problems.join('; '))
})

test('iteration 4.3: Shipboard Black-Box Fault Analyzer (ctx.blackBox.lastIncident()) & root-cause auto-coding + HTTP tactical endpoints', async () => {
  const bridge = createBridge({ seed: 1404, offline: true, liveCoding: true, liveCodingCooldownMs: 0 })
  try {
    await bridge.ensureSeedRehearsals()
    const s = bridge.state
    // 1. Trigger a thermal breaker trip on Shields at 91°C, then 1 tick later take a Missile impact!
    s.power.allocation = { shields: 4, weapons: 2, engines: 0, lifeSupport: 1, drones: 1 }
    s.rooms.Bridge.integrity = 20 // evadeChance = 0
    s.ship.reactorTemp = 91
    stepShip(s) // tick 1 -> Shields breaker trips at ~91°C
    assert.equal(s.circuits.breakers.shields.tripped, true)
    const tripTick = s.tick

    // Advance 1 tick and hit Meridian with an enemy Missile!
    s.ship.reactorTemp = 82
    stepShip(s) // tick 2
    assert.equal(s.tick, tripTick + 1)
    applyIncomingHit(s, { kind: 'missile', damage: 18, fireChance: 0, breachChance: 0, roomId: 'Shields', source: 'Corsair' })

    const inc = getLastBlackBoxIncident(s)
    assert.ok(inc, 'Black-Box must record hull_impact incident')
    assert.equal(inc.kind, 'hull_impact')
    assert.match(inc.summary, /Breaker tripped on Shields 1 tick before Missile impact at \d+°C/i)
    assert.ok(inc.preSnapshot, 'Black-Box incident must preserve pre-damage ODE snapshot')
    assert.equal(typeof inc.preSnapshot.dShieldsPerTick, 'number')

    // 2. Verify officer QuickJS sandbox reads exact same incident via ctx.blackBox.lastIncident()
    const probeCode = `const inc = ctx.blackBox.lastIncident()
ctx.state.bb = inc
return ctx.routePower({ shields: 3, weapons: 2, engines: 2, lifeSupport: 1, drones: 1 })`
    const check = await verifyDoctrine('kael', probeCode)
    assert.equal(check.ok, true, check.problems.join('; '))
    bridge.officers.kael.store.commit(probeCode, { author: 'test', note: 'blackBox probe' })
    const out = await executeOfficer(bridge.officers.kael, s)
    assert.equal(out.kind, 'done')
    assert.equal(bridge.officers.kael.state.bb.summary, inc.summary)

    // 3. Verify breaker_trip & ewar_jam trigger createLiveCodingLoop with Black-Box root-cause telemetry
    const kaelVerBefore = bridge.officers.kael.store.current().version
    tripCircuitBreaker(s, 'weapons', 'ion_arc')
    s.telemetryTrack.lastBreakerTripTick = s.tick + 1
    // Run tickOnce with fresh thermal breaker trip on a clean state tick
    s.ship.reactorTemp = 92
    s.telemetryTrack.lastBreakerTripTick = -99
    await bridge.tickOnce()
    await bridge.waitForLiveCoding()
    assert.ok(bridge.officers.kael.store.current().version > kaelVerBefore, 'breaker trip should trigger Kael live-coding patch')

    const vossVerBefore = bridge.officers.voss.store.current().version
    s.enemy.disposition = 'hostile'
    s.enemy.ceaseFire = false
    s.enemy.ewarCapable = true
    s.enemy.ewarCooldown = 1
    await bridge.tickOnce()
    await bridge.waitForLiveCoding()
    assert.ok(bridge.officers.voss.store.current().version > vossVerBefore, 'enemy E-War jam should trigger Voss live-coding counterJam patch')

    const snap = bridge.snapshot()
    assert.ok(snap.circuits && snap.ewar && snap.blackBox)
    assert.ok(snap.blackBox.incidents.length >= 2)
    assert.ok(bridge.getCodingStream().stream.some((e) => /Black-Box:/i.test(e.reason || '')))

    // 4. Verify tactical bridge API for bypass, resetBreaker, counterJam
    tripCircuitBreaker(s, 'drones', 'ion_arc')
    const bypRes = bridge.executeTactical('bypass', 'engines', 'drones')
    assert.equal(bypRes.ok, true)
    s.circuits.resetCooldown = 0
    const rstRes = bridge.executeTactical('resetBreaker', 'drones')
    assert.equal(rstRes.ok, true)
    s.ewar.counterJamCooldown = 0
    const cjRes = bridge.executeTactical('counterJam')
    assert.equal(cjRes.ok, true)
  } finally {
    await bridge.close()
  }
})

test('Bridge UX upgrade: startPaused + auto-resume on connect, Crisis Showcase, Black-Box Playbook, plain-English presets & visual juice', async () => {
  const app = createStarwrightServer({ seed: 777, offline: true, autoTick: true, startPaused: true, idleAutoPauseMs: 15000 })
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r))
  const { port } = app.server.address()
  const base = `http://127.0.0.1:${port}`
  try {
    // Starts paused before first client connects
    assert.equal(app.bridge.state.paused, true)

    // First client poll wakes bridge and exposes Black-Box Playbook knowledge
    const st = await (await fetch(base + '/api/state')).json()
    assert.equal(st.paused, false)
    assert.ok(st.knowledge && st.knowledge.count >= 1, '/api/state exposes Black-Box Playbook')

    const stream = await (await fetch(base + '/api/coding-stream')).json()
    assert.ok(stream.knowledge && stream.knowledge.count >= 1, '/api/coding-stream exposes Black-Box Playbook')

    // 1-click Crisis Bridge Showcase stages immediate red alert crisis + Holodeck auto-coding
    const showcase = await (await fetch(base + '/api/showcase', { method: 'POST' })).json()
    assert.equal(showcase.ok, true)
    assert.equal(showcase.state.ship.redAlert, true)
    assert.ok(showcase.state.rooms.Weapons.fire > 0)
    assert.ok(showcase.state.knowledge.count >= 2)

    // Frontend verification: plain-English presets (0 raw method names), syntax highlighting, shortcuts & canvas juice
    const html = await (await fetch(base + '/')).text()
    const appJs = await (await fetch(base + '/app.js')).text()
    const canvasJs = await (await fetch(base + '/canvas.js')).text()

    assert.ok(html.includes('id="showcaseBtn"') && html.includes('id="captainGuide"'))
    for (const rawName of ['counterJam', 'deployDecoy', 'hackEnemy', 'launchAwayTeam']) {
      assert.ok(!html.includes(rawName), `index.html presets must not expose raw API name ${rawName}`)
    }
    assert.ok(appJs.includes('function highlightTs(') && appJs.includes('function showToast('))
    assert.ok(appJs.includes('OFFICER_HOTKEYS') && appJs.includes("e.code === 'Space'"))
    assert.ok(canvasJs.includes('spawnSparks(') && canvasJs.includes('spawnRipple(') && canvasJs.includes('spawnPopup(') && canvasJs.includes('addShake('))
  } finally {
    await app.close()
  }
})
