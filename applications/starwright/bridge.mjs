// Bridge Orchestrator for Starwright: ISV Meridian.
// Wires ship.mjs physics, branching star chart, officers.mjs Native V8 doctrines & Holodeck verification,
// mind/*.nl NatLang functions (including sector_forge.nl), ../routines/scheduler.mjs, and Tinker API tiers.
import { readFileSync } from 'node:fs'
import { loadVirtualNatlang } from '@natlang/node'
import { semanticRepair } from '@natlang/node/std'
import { createScheduler, URGENT, NEAR, STORY } from '../routines/scheduler.mjs'
import { tinkerFastTier, tinkerArchitectTier, decided, probeTinkerHealth } from '../routines/tiers.mjs'
import { createTelemetryBus, createKnowledgeLedger, createLiveCodingLoop } from '../routines/harness.mjs'
import {
  ROOM_IDS,
  SECTORS,
  UPGRADE_COSTS,
  createShipState,
  stepShip,
  applyUpgrade,
  jumpNextSector,
  applyHailOutcome,
  triggerCoolReactor,
  resetCircuitBreaker,
  createCircuitBypass,
  counterJamCanBus,
  engageEvade,
  deployDecoy,
  hackEnemy,
  launchAwayTeam,
  boostJumpCharge,
  performSalvage,
  setRoomVent,
  offlineSectorForge,
  validateForgedSector,
  resolveBridgeDebate,
  triggerBridgeDebate,
  computeShipDerivatives,
  snapshotCanBus,
  snapshotCircuits,
  snapshotEwar,
  snapshotBlackBox,
  getLastBlackBoxIncident,
  emitFx,
  addEvent,
  shipSummaryForMind,
} from './ship.mjs'
import {
  OFFICER_IDS,
  OFFICER_TICK_ORDER,
  OFFICER_ROSTER,
  createOfficerBank,
  executeOfficer,
  applyOfficerAction,
  verifyDoctrine,
  officerManual,
  serializeOfficer,
} from './officers.mjs'

const readLocal = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')
const MIND_TYPES = readLocal('./mind/types.ts')
const loadMindFn = (name) =>
  loadVirtualNatlang({ 'types.ts': MIND_TYPES, [`${name}.nl`]: readLocal(`./mind/${name}.nl`) }, `${name}.nl`)

export const mindFns = Object.fromEntries(
  ['judgment', 'order', 'doctrine', 'hail', 'logbook', 'sector_forge'].map((name) => [name, loadMindFn(name)]),
)

export function isOfflineModel() {
  return process.env.STARWRIGHT_MODEL === 'off' || process.env.NATLANG_GAME_MODEL === 'off'
}

function stripCodeFences(raw) {
  let s = String(raw ?? '').trim()
  if (s.startsWith('```')) {
    s = s.replace(/^```(?:ts|typescript|js|javascript)?\s*\n?/i, '').replace(/\n?```\s*$/i, '').trim()
  }
  return s
}

function officerCard(officer) {
  return {
    id: officer.id,
    name: officer.name,
    role: officer.role,
    station: officer.station,
    temperament: officer.temperament,
  }
}

function situationText(state) {
  const fires = ROOM_IDS.filter((id) => state.rooms[id].fire > 0).map((id) => `${id}(fire:${Math.round(state.rooms[id].fire)})`)
  const breaches = ROOM_IDS.filter((id) => state.rooms[id].breach > 0).map((id) => `${id}(breach:${Math.round(state.rooms[id].breach)})`)
  const circ = snapshotCircuits(state)
  const ew = snapshotEwar(state)
  const enemyStr = state.enemy?.alive
    ? `${state.enemy.vessel} [${state.enemy.disposition}${state.enemy.ceaseFire ? ', cease-fire' : ''}${state.enemy.hackedSystem ? `, hacked:${state.enemy.hackedSystem}` : ''}] hull ${Math.round(state.enemy.hull)}/${state.enemy.maxHull}, shields ${Math.round(state.enemy.shields)}/${state.enemy.maxShields}`
    : 'no active enemy'
  return `Col ${state.sectorIndex + 1}/${state.sectorCount} ${state.sector.name} [${state.sector.archetype}] (${state.sector.hazardLabel}, intensity ${state.hazardState.intensity}). Hull ${Math.round(state.ship.hull)}/100, Shields ${Math.round(state.ship.shields)}/${state.ship.maxShields}, Core ${Math.round(state.ship.reactorTemp ?? 42)}°C, Power ${state.power.available}, Missiles ${state.ship.missiles}, Decoys ${state.ship.decoys}, Jump ${Math.round(state.ship.jumpCharge)}%. Tripped breakers: ${circ.tripped.join(', ') || 'none'}. E-War jammed: ${ew.jammed ? `YES (${ew.jamSource})` : 'no'}. Fires: ${fires.join(', ') || 'none'}. Breaches: ${breaches.join(', ') || 'none'}. Contact: ${enemyStr}.`
}

function officerReport(state, officer) {
  const lines = []
  const d = computeShipDerivatives(state)
  lines.push(
    `Derivatives: dShields=${d.dShieldsPerTick}/t, dHull=${d.dHullPerTick}/t, dTemp=${d.dReactorTemp}°C/t (core ${Math.round(state.ship.reactorTemp ?? 42)}°C), enemyETA=${d.enemyTimeToFire ?? 'none'}, missileETA=${d.enemyMissileTimeToFire ?? 'none'}.`,
  )
  const circ = snapshotCircuits(state)
  if (circ.tripped.length) {
    lines.push(
      `Tripped breakers: ${circ.tripped.map((s) => `${s}(${circ.breakers[s].cause || 'fault'}${circ.breakers[s].bypassedBy ? `, bypassed<-${circ.breakers[s].bypassedBy}` : ', OFFLINE'})`).join(', ')}.`,
    )
  }
  const ew = snapshotEwar(state)
  if (ew.jammed || ew.lockedRooms.length) {
    lines.push(
      `ENEMY E-WAR ACTIVE: jammed=${ew.jammed} (${ew.jamSource || 'hostile'}), lockedDoors=[${ew.lockedRooms.join(', ') || 'none'}], counterJamReady=${ew.counterJamReady}.`,
    )
  }
  const inc = getLastBlackBoxIncident(state)
  if (inc) {
    lines.push(`Black-Box Root Cause [T${inc.tick}]: ${inc.summary}`)
  }
  const bus = snapshotCanBus(state)
  const activeTopics = Object.values(bus.topics).slice(0, 4)
  if (activeTopics.length) {
    lines.push(`CAN-Bus active: ${activeTopics.map((m) => `${m.from}->${m.topic}:${JSON.stringify(m.payload)}`).join('; ')}`)
  }
  if (officer.recentErrors.length) lines.push(...officer.recentErrors.slice(0, 3))
  const fires = ROOM_IDS.filter((id) => state.rooms[id].fire > 20)
  if (fires.length) lines.push(`Active fires in: ${fires.map((id) => `${id}(fire:${Math.round(state.rooms[id].fire)}, dFire:${d.roomFireGrowth[id]})`).join(', ')}.`)
  const breaches = ROOM_IDS.filter((id) => state.rooms[id].breach > 15)
  if (breaches.length) lines.push(`Active breaches in: ${breaches.map((id) => `${id}(breach:${Math.round(state.rooms[id].breach)}, dO2:${d.roomO2Rates[id]})`).join(', ')}.`)
  if (state.ship.hull < 60) lines.push(`Ship hull is damaged (${Math.round(state.ship.hull)}/100).`)
  if (state.hazardState.active) lines.push(`Current sector hazard: ${state.sector.hazardLabel}.`)
  const c = state.crew[officer.id]
  if (c) lines.push(`Crew telemetry: morale ${Math.round(c.morale)}, stress ${Math.round(c.stress)}, mood ${c.mood}.`)
  return lines
}

// --- Offline deterministic implementations (used when STARWRIGHT_MODEL=off) ---
function offlineOrderParse(command) {
  const low = String(command || '').toLowerCase()
  const targets = []
  if (low.includes('all hands') || low.includes('everyone')) targets.push(...OFFICER_IDS)
  else {
    if (low.includes('kael') || low.includes('power') || low.includes('reactor') || low.includes('breaker') || low.includes('bypass') || (low.includes('shield') && !low.includes('hack')) || low.includes('flare') || low.includes('ion')) targets.push('kael')
    if (low.includes('voss') || low.includes('hack') || low.includes('ewar') || low.includes('e-war') || low.includes('counterjam') || low.includes('jam') || low.includes('spoof') || low.includes('scrub') || (low.includes('fire') && (low.includes('hold') || low.includes('missile') || low.includes('laser') || low.includes('target') || low.includes('weapon')))) targets.push('voss')
    if (low.includes('nora') || low.includes('vent') || low.includes('drone') || low.includes('breach') || low.includes('oxygen') || low.includes('o2') || low.includes('extinguish') || low.includes('away') || low.includes('board')) targets.push('nora')
    if (low.includes('lyra') || low.includes('evade') || low.includes('decoy') || low.includes('chaff') || low.includes('jump') || low.includes('salvage') || low.includes('hail') || low.includes('helm')) targets.push('lyra')
  }
  const unique = [...new Set(targets)]
  if (!unique.length) unique.push('kael')
  let immediateAction = 'none'
  if (low.includes('hold fire')) immediateAction = 'hold_fire'
  else if (low.includes('counterjam') || low.includes('scrub can') || low.includes('unscramble')) immediateAction = 'counter_jam'
  else if (low.includes('decoy') || low.includes('chaff')) immediateAction = 'deploy_decoy'
  else if (low.includes('hack') && low.includes('shield')) immediateAction = 'hack_shields'
  else if (low.includes('hack')) immediateAction = 'hack_weapons'
  else if (low.includes('away team') || low.includes('launch away')) immediateAction = 'launch_away_team'
  else if (low.includes('evade')) immediateAction = 'evade'
  else if (low.includes('cool reactor')) immediateAction = 'cool_reactor'
  else if (low.includes('charge jump')) immediateAction = 'charge_jump'
  else if (low.includes('salvage')) immediateAction = 'salvage'
  return {
    targets: unique,
    standingOrder: String(command).trim(),
    immediateAction,
    acknowledgment: `Aye Captain — routing standing order to ${unique.map((id) => OFFICER_ROSTER[id].name).join(', ')}.`,
  }
}

function offlineDoctrineRewrite(officerId, currentCode, orders, context = {}) {
  const latest = orders[orders.length - 1] || 'optimize bridge response'
  const low = latest.toLowerCase()
  const triggerType = context?.triggerType || ''
  const patchStamp = `// Auto-patch [${triggerType || 'order'}] T${context?.tick ?? 0} v+${(context?.version ?? 1) + 1}: ${latest.slice(0, 64)}\n`
  let patch = ''

  if (triggerType === 'breaker_trip' || triggerType === 'ewar_jam' || triggerType === 'hull_spike' || triggerType === 'new_sector_archetype' || triggerType === 'fire_spread' || triggerType === 'shield_penetration') {
    if (officerId === 'kael') {
      const code = `${patchStamp}const d = ctx.telemetry.derivatives()
const circuits = ctx.circuits.status()
const inc = ctx.blackBox.lastIncident()
const threatBus = ctx.bus.read('threat.missile') || ctx.bus.read('threat.weapon')
if ((ctx.rooms.Reactor.fire >= 35 || (ctx.ship.reactorTemp >= 82 && (d.dReactorTemp > 0 || ctx.ship.reactorTemp > 88))) && ctx.ship.coolReady) {
  ctx.say('Thermal circuit-breaker — flushing coolant!')
  return ctx.coolReactor()
}
const tripped = circuits.tripped.find(s => !circuits.breakers[s]?.bypassedBy)
if (tripped) {
  if (circuits.resetReady && ctx.ship.reactorTemp < 90) {
    ctx.bus.publish('power.breaker', { action: 'reset', system: tripped, cause: inc?.summary || 'fault' })
    return ctx.circuits.resetBreaker(tripped)
  }
  const donorOrder: PowerSystem[] = ['drones', 'engines', 'weapons', 'lifeSupport', 'shields']
  const donor = donorOrder.find(s => s !== tripped && !circuits.breakers[s]?.tripped)
  if (donor) {
    ctx.bus.publish('power.breaker', { action: 'bypass', from: donor, to: tripped })
    return ctx.circuits.bypass(donor, tripped)
  }
}
const anyFire = ctx.roomList.some(r => r.fire > 20 || r.breach > 15)
if (d.dHullPerTick < -1.5 || d.dShieldsPerTick < -0.5 || Boolean(threatBus) || ctx.hazard.warning || ctx.hazard.kind === 'ion_storm' || ctx.hazard.kind === 'solar_flare') {
  const shieldMax = { shields: ctx.power.caps.shields, weapons: ctx.enemy?.hostile ? 1 : 0, engines: 2, lifeSupport: 1, drones: anyFire ? 2 : 1 }
  const proj = ctx.sim.projectPower(shieldMax)
  ctx.bus.publish('power.circuit_breaker', { trigger: ${JSON.stringify(triggerType)}, netShield: proj.netShieldRatePerTick, dTemp: proj.dReactorTemp })
  ctx.say('Circuit-breaker active: routing max power to shields!')
  return ctx.routePower(shieldMax)
}
const balanced = {
  shields: ctx.enemy?.hostile ? Math.min(ctx.power.caps.shields, 4) : 2,
  weapons: ctx.enemy?.hostile ? Math.min(ctx.power.caps.weapons, 3) : 1,
  engines: ctx.enemy?.hostile ? 2 : Math.min(ctx.power.caps.engines, 4),
  lifeSupport: 1,
  drones: anyFire ? Math.min(ctx.power.caps.drones, 3) : 1,
}
ctx.sim.projectPower(balanced)
return ctx.routePower(balanced)`
      return { code, note: `Patched predictive breaker/bypass & thermal PID (${triggerType})` }
    }
    if (officerId === 'nora') {
      const code = `${patchStamp}const d = ctx.telemetry.derivatives()
const circuits = ctx.circuits.status()
const clearVent = ctx.roomList.find(r => r.vented && r.fire <= 5 && !r.doorLocked)
if (clearVent) return ctx.sealRoom(clearVent.id)
const growingEmpty = ctx.roomList.find(r => r.fire >= 45 && (d.roomFireGrowth[r.id] > 0 || r.fire >= 60) && !r.crewPresent && !r.vented && !r.doorLocked)
if (growingEmpty) {
  ctx.bus.publish('damage.containment', { room: growingEmpty.id, dFire: d.roomFireGrowth[growingEmpty.id], mode: 'vent' })
  ctx.say('Predictive vent on ' + growingEmpty.id + ' (dFire=' + d.roomFireGrowth[growingEmpty.id] + ')!')
  return ctx.ventRoom(growingEmpty.id)
}
const critOrder: PowerSystem[] = ['lifeSupport', 'drones', 'shields']
const tripped = critOrder.find(s => circuits.breakers[s]?.tripped && !circuits.breakers[s]?.bypassedBy)
if (tripped) {
  if (circuits.resetReady && ctx.ship.reactorTemp < 90) return ctx.circuits.resetBreaker(tripped)
  const donorOrder: PowerSystem[] = ['engines', 'weapons', 'drones', 'lifeSupport']
  const donor = donorOrder.find(s => s !== tripped && !circuits.breakers[s]?.tripped)
  if (donor) return ctx.circuits.bypass(donor, tripped)
}
const urgent = ctx.roomList
  .filter(r => r.fire > 0 || r.breach > 0 || r.integrity < 85)
  .sort((a, b) => (b.fire * 2 + Math.max(0, d.roomFireGrowth[b.id]) * 12 + b.breach * 2 + Math.max(0, -d.roomO2Rates[b.id]) * 3 + (100 - b.integrity)) - (a.fire * 2 + Math.max(0, d.roomFireGrowth[a.id]) * 12 + a.breach * 2 + Math.max(0, -d.roomO2Rates[a.id]) * 3 + (100 - a.integrity)))[0]
if (urgent) {
  ctx.bus.publish('damage.alert', { room: urgent.id, fire: urgent.fire, dFire: d.roomFireGrowth[urgent.id], dO2: d.roomO2Rates[urgent.id] })
  return ctx.dispatchDrone(urgent.id)
}
if (ctx.ship.awayTeamReady && ctx.enemy?.boardable && (!ctx.enemy.hostile || ctx.enemy.hull <= ctx.enemy.maxHull * 0.5)) {
  return ctx.launchAwayTeam()
}
return ctx.standby()`
      return { code, note: `Patched predictive dFire/dt, door-lock & breaker support (${triggerType})` }
    }
    if (officerId === 'voss') {
      const code = `${patchStamp}const ew = ctx.ew.status()
if ((ew.jammed || ew.lockedRooms.length > 0) && ew.counterJamReady) {
  ctx.say('Auto-patched counter-jammer scrubbing CAN-bus!')
  return ctx.ew.counterJam()
}
if (!ctx.enemy || !ctx.enemy.alive || !ctx.enemy.hostile) return ctx.holdFire()
const d = ctx.telemetry.derivatives()
if (d.enemyMissileTimeToFire !== null && d.enemyMissileTimeToFire <= 5) {
  ctx.bus.publish('threat.missile', { incomingMissileEta: d.enemyMissileTimeToFire, vessel: ctx.enemy.vessel, urgent: true })
}
if (d.enemyTimeToFire !== null && d.enemyTimeToFire <= 5) {
  ctx.bus.publish('threat.weapon', { eta: d.enemyTimeToFire, shields: ctx.enemy.shields })
}
if (ctx.ship.hackReady && !ctx.enemy.hackedSystem && (ctx.enemy.weaponImminent || (d.enemyTimeToFire !== null && d.enemyTimeToFire <= 5))) {
  ctx.say('Auto-patched E-War intercept on enemy fire-control!')
  return ctx.hackEnemy('weapons')
}
if (ctx.ship.laserReady) {
  return ctx.enemy.shields > 15 ? ctx.targetShields() : ctx.fireLaser('weapons')
}
return ctx.holdFire()`
      return { code, note: `Patched CAN-bus counter-jam & E-War intercept (${triggerType})` }
    }
    if (officerId === 'lyra') {
      const code = `${patchStamp}const d = ctx.telemetry.derivatives()
const ew = ctx.ew.status()
const rawMissileBus = ctx.bus.read('threat.missile')
const missileBus = (!ew.jammed && !rawMissileBus?.spoofed) ? rawMissileBus : null
const missileEta = missileBus?.payload?.incomingMissileEta ?? d.enemyMissileTimeToFire
if ((ctx.enemy?.missileImminent || (missileEta !== null && missileEta <= 5)) && ctx.ship.decoyReady) {
  ctx.bus.publish('helm.countermeasure', { decoy: true, eta: missileEta, trigger: ${JSON.stringify(triggerType)} })
  ctx.say('Auto-patched chaff intercept on missile ETA ' + missileEta + '!')
  return ctx.deployDecoy()
}
if ((d.dHullPerTick < -1.5 || ctx.enemy?.weaponImminent || (d.enemyTimeToFire !== null && d.enemyTimeToFire <= 4) || (ctx.hazard.kind === 'asteroids' && ctx.hazard.warning)) && !ctx.ship.evading) {
  ctx.bus.publish('helm.evasion', { dHull: d.dHullPerTick, eta: d.enemyTimeToFire })
  return ctx.evade()
}
if (ctx.ship.jumpCharge < 100) return ctx.chargeJump()
return ctx.cruise()`
      return { code, note: `Patched spoof-safe missile decoy & evasion loop (${triggerType})` }
    }
  }

  if ((officerId === 'kael' || officerId === 'nora') && (low.includes('breaker') || low.includes('bypass') || low.includes('conduit'))) {
    patch = `// Standing Order: ${latest.slice(0, 72)}
const _c = ctx.circuits.status()
const _trip = _c.tripped.find(s => !_c.breakers[s]?.bypassedBy)
if (_trip) {
  const _donorOrder: PowerSystem[] = ['drones', 'engines', 'weapons', 'lifeSupport', 'shields']
  const _donor = _donorOrder.find(s => s !== _trip && !_c.breakers[s]?.tripped)
  if (${low.includes('bypass') ? 'true' : '!_c.resetReady'} && _donor) return ctx.circuits.bypass(_donor, _trip)
  if (_c.resetReady) return ctx.circuits.resetBreaker(_trip)
  if (_donor) return ctx.circuits.bypass(_donor, _trip)
}\n`
  } else if (officerId === 'voss' && (low.includes('counterjam') || low.includes('jam') || low.includes('spoof') || low.includes('scrub'))) {
    patch = `// Standing Order: ${latest.slice(0, 72)}
const _ew = ctx.ew.status()
if ((_ew.jammed || _ew.lockedRooms.length > 0) && _ew.counterJamReady) {
  ctx.say('Counter-jamming spoofed CAN-bus per standing order!')
  return ctx.ew.counterJam()
}\n`
  } else if (officerId === 'kael' && (low.includes('flare') || low.includes('ion') || low.includes('storm') || low.includes('shield'))) {
    const code = `// Emergency reactor fire suppression
if (ctx.rooms.Reactor.fire >= 35 && ctx.ship.coolReady) {
  ctx.say('Flushing reactor coolant!')
  return ctx.coolReactor()
}
// Standing Order: ${latest.slice(0, 72)}
const anyFire = ctx.roomList.some(r => r.fire > 25 || r.breach > 20)
if (ctx.hazard.kind === 'solar_flare' || ctx.hazard.kind === 'ion_storm' || ctx.hazard.warning) {
  ctx.say('Maxing shields for hazard!')
  return ctx.routePower({ shields: ctx.power.caps.shields, weapons: 0, engines: 2, lifeSupport: 1, drones: anyFire ? 2 : 1 })
}
return ctx.routePower({
  shields: ctx.enemy?.hostile ? Math.min(ctx.power.caps.shields, 4) : 2,
  weapons: ctx.enemy?.hostile ? Math.min(ctx.power.caps.weapons, 3) : 1,
  engines: ctx.enemy?.hostile ? 2 : Math.min(ctx.power.caps.engines, 4),
  lifeSupport: 1,
  drones: anyFire ? Math.min(ctx.power.caps.drones, 3) : 1,
})`
    return { code, note: `Updated doctrine for standing order: ${latest.slice(0, 50)}` }
  } else if (officerId === 'nora' && (low.includes('away') || low.includes('board'))) {
    patch = `// Standing Order: ${latest.slice(0, 72)}
if (ctx.ship.awayTeamReady && ctx.enemy?.boardable && !ctx.roomList.some(r => r.fire > 35 || r.breach > 30)) {
  ctx.say('Launching away team per standing order!')
  return ctx.launchAwayTeam()
}\n`
  } else if (officerId === 'nora' && (low.includes('vent') || low.includes('fire'))) {
    const m = low.match(/(\d+)/)
    const thresh = m ? Number(m[1]) : 50
    const safeCrew = low.includes('unless crew') || low.includes('no crew') || low.includes('never vent crew')
    patch = `// Standing Order: ${latest.slice(0, 72)}
const ventTarget = ctx.roomList.find(r => r.fire > ${thresh} && !r.vented${safeCrew ? ' && !r.crewPresent' : ''})
if (ventTarget) {
  ctx.say('Venting ' + ventTarget.id + ' per standing order.')
  return ctx.ventRoom(ventTarget.id)
}\n`
  } else if (officerId === 'voss' && (low.includes('hack') || low.includes('ewar') || low.includes('e-war'))) {
    const targetSys = low.includes('shield') ? 'shields' : 'weapons'
    patch = `// Standing Order: ${latest.slice(0, 72)}
if (ctx.enemy?.alive && ctx.enemy.hostile && ctx.ship.hackReady && !ctx.enemy.hackedSystem) {
  ctx.say('Executing E-War hack on enemy ${targetSys}!')
  return ctx.hackEnemy('${targetSys}')
}\n`
  } else if (officerId === 'voss' && low.includes('hold fire')) {
    patch = `// Standing Order: ${latest.slice(0, 72)}
return ctx.holdFire()\n`
  } else if (officerId === 'voss' && (low.includes('save missile') || low.includes('conserve missile') || low.includes('no missile'))) {
    patch = `// Standing Order: ${latest.slice(0, 72)}
if (ctx.enemy?.alive && ctx.enemy.hostile && ctx.ship.laserReady) {
  return ctx.enemy.shields > 10 ? ctx.targetShields() : ctx.fireLaser('weapons')
}
return ctx.holdFire()\n`
  } else if (officerId === 'lyra' && (low.includes('decoy') || low.includes('chaff'))) {
    patch = `// Standing Order: ${latest.slice(0, 72)}
if ((ctx.enemy?.missileImminent || ctx.enemy?.weaponImminent) && ctx.ship.decoyReady) {
  ctx.say('Popping chaff decoys per standing order!')
  return ctx.deployDecoy()
}\n`
  } else {
    patch = `// Standing Order: ${latest.slice(0, 72)}\nctx.state.lastStandingOrder = ${JSON.stringify(latest.slice(0, 60))}\n`
  }
  return {
    code: patch + currentCode,
    note: `Updated doctrine for standing order: ${latest.slice(0, 50)}`,
  }
}

function offlineHailReply(contact, ship, captainMessage) {
  const low = String(captainMessage || '').toLowerCase()
  if (low.includes('trade') || low.includes('buy') || low.includes('fuel') || low.includes('repair') || (low.includes('scrap') && (low.includes('for') || low.includes('offer') || low.includes('pay') || low.includes('tribute')))) {
    const spend = Math.min(ship.scrap, 20)
    if (low.includes('fuel')) {
      return {
        reply: `${contact.vessel} acknowledges. Transferring 2 refined fuel rods for ${spend} scrap. Safe lanes, Meridian.`,
        newDisposition: 'friendly',
        ceaseFire: true,
        scrapDelta: -spend,
        fuelDelta: 2,
        hullDelta: 0,
        missilesDelta: 0,
        jumpBoost: 10,
        summary: `Traded ${spend} scrap for +2 fuel and cease-fire.`,
      }
    }
    if (low.includes('repair') || low.includes('hull')) {
      return {
        reply: `${contact.vessel} repair skiffs dispatched. Hull plated (+20) for ${spend} scrap.`,
        newDisposition: 'friendly',
        ceaseFire: true,
        scrapDelta: -spend,
        fuelDelta: 0,
        hullDelta: 20,
        missilesDelta: 0,
        jumpBoost: 0,
        summary: `Traded ${spend} scrap for +20 hull repair.`,
      }
    }
    return {
      reply: `Payment of ${spend} scrap received. ${contact.vessel} stands down — clear to pass.`,
      newDisposition: 'neutral',
      ceaseFire: true,
      scrapDelta: -spend,
      fuelDelta: 0,
      hullDelta: 0,
      missilesDelta: 0,
      jumpBoost: 15,
      summary: `Paid ${spend} scrap for safe passage.`,
    }
  }
  if (low.includes('bluff') || low.includes('weapons') || low.includes('fleet') || low.includes('stand down') || low.includes('surrender')) {
    if (ship.shields >= 30 || ship.weaponsLocked) {
      return {
        reply: `Tch... your weapons signatures check out, Meridian. ${contact.vessel} is breaking off — take the lane.`,
        newDisposition: 'cautious',
        ceaseFire: true,
        scrapDelta: 0,
        fuelDelta: 0,
        hullDelta: 0,
        missilesDelta: 0,
        jumpBoost: 15,
        summary: `Successful bluff forced ${contact.vessel} to stand down.`,
      }
    }
    return {
      reply: `Nice try, Captain — our sensors read your weak shields. Powering weapons!`,
      newDisposition: 'hostile',
      ceaseFire: false,
      scrapDelta: 0,
      fuelDelta: 0,
      hullDelta: 0,
      missilesDelta: 0,
      jumpBoost: 0,
      summary: `Bluff failed; ${contact.vessel} remains hostile.`,
    }
  }
  if (contact.disposition === 'cautious' || contact.disposition === 'neutral') {
    return {
      reply: `${contact.name} copies, Meridian. We share telemetry and grant salvage clearance.`,
      newDisposition: 'friendly',
      ceaseFire: true,
      scrapDelta: 15,
      fuelDelta: 1,
      hullDelta: 0,
      missilesDelta: 0,
      jumpBoost: 15,
      summary: `Friendly comms yielded +15 scrap, +1 fuel, and jump telemetry.`,
    }
  }
  return {
    reply: `${contact.vessel} hears you, Meridian, but words alone will not clear this sector. Offer scrap, a trade, or show strength.`,
    newDisposition: contact.disposition,
    ceaseFire: false,
    scrapDelta: 0,
    fuelDelta: 0,
    hullDelta: 0,
    missilesDelta: 0,
    jumpBoost: 0,
    summary: `${contact.vessel} awaits a concrete offer or show of force.`,
  }
}

function normalizeProbabilities(probs, options, chosen) {
  if (Array.isArray(probs) && probs.length) {
    const map = {}
    for (const item of probs) {
      if (item && typeof item.value === 'string' && Number.isFinite(Number(item.probability))) {
        map[item.value] = Number(item.probability)
      }
    }
    if (Object.keys(map).length) return map
  }
  if (probs && typeof probs === 'object' && !Array.isArray(probs)) return probs
  if (Array.isArray(options) && options.length) {
    return Object.fromEntries(options.map((opt) => [opt, opt === chosen ? 1 : 0]))
  }
  return null
}

// --- Live Tinker request kinds ---
function createLiveKinds(telemetry) {
  return {
    judgment: async (tier, { officer, question, options, situation, evidence }) => {
      const answer = await decided(tier, mindFns.judgment.among(options), [officer, question, situation, evidence])
      const chosen = options.includes(answer.value) ? answer.value : options[0]
      return { value: chosen, probabilities: normalizeProbabilities(answer.probabilities, options, chosen) }
    },
    order: async (tier, { command, roster, situation }) => {
      const tok = tier?.telemetry?.begin('order')
      try {
        const res = await tier.runtime.run(() => mindFns.order(command, roster, situation))
        tier?.telemetry?.end(tok, { ok: true, kind: 'call', detail: { targets: res?.targets } })
        return res
      } catch (err) {
        tier?.telemetry?.end(tok, { ok: false, kind: 'call', error: err?.message })
        throw err
      }
    },
    doctrine: async (tier, { officer, officerId, currentCode, orders, report, customOrder }) => {
      const tok = tier?.telemetry?.begin('doctrine')
      const manual = officerManual(officerId)
      let lastReceipt = null
      try {
        const write = async (draft, problems) => {
          const out = await mindFns.doctrine(officer, manual, draft, orders, report, problems)
          return {
            code: stripCodeFences(out?.code || draft),
            note: String(out?.note || 'Doctrine revised.').slice(0, 120),
          }
        }
        const first = await tier.runtime.run(() => write(currentCode, []))
        const repaired = await tier.runtime.run(() =>
          semanticRepair(first, {
            check: async (val) => {
              const res = await verifyDoctrine(officerId, val?.code, {
                before: currentCode,
                requireChange: true,
                customOrder,
              })
              lastReceipt = res
              return res.problems
            },
            fix: (val, problems) => write(val?.code || currentCode, problems),
            attempts: 3,
            identity: (val) => String(val?.code || ''),
          }),
        )
        const finalCheck = await verifyDoctrine(officerId, repaired.value?.code, {
          before: currentCode,
          requireChange: true,
          customOrder,
        })
        lastReceipt = finalCheck
        tier?.telemetry?.end(tok, { ok: finalCheck.ok, kind: 'call', detail: { officerId, passed: finalCheck.ok } })
        telemetry.emit('holodeck', { officerId, ok: finalCheck.ok, checks: finalCheck.results.length })
        return {
          code: repaired.value?.code || currentCode,
          note: repaired.value?.note || 'Doctrine updated.',
          receipt: finalCheck,
          attempts: repaired.attempts ?? 1,
        }
      } catch (err) {
        tier?.telemetry?.end(tok, { ok: false, kind: 'call', error: err?.message })
        return {
          code: currentCode,
          note: '',
          receipt: lastReceipt || { ok: false, problems: [String(err?.message || err)], results: [] },
          error: String(err?.message || err),
        }
      }
    },
    hail: async (tier, { contact, ship, history, captainMessage }) => {
      const tok = tier?.telemetry?.begin('hail')
      try {
        const res = await tier.runtime.run(() => mindFns.hail(contact, ship, history, captainMessage))
        tier?.telemetry?.end(tok, { ok: true, kind: 'call', detail: { disposition: res?.newDisposition, ceaseFire: res?.ceaseFire } })
        return res
      } catch (err) {
        tier?.telemetry?.end(tok, { ok: false, kind: 'call', error: err?.message })
        throw err
      }
    },
    logbook: async (tier, { sectorName, outcome, ship, recentEvents }) => {
      const tok = tier?.telemetry?.begin('logbook')
      try {
        const res = await tier.runtime.run(() => mindFns.logbook(sectorName, outcome, ship, recentEvents))
        tier?.telemetry?.end(tok, { ok: true, kind: 'call', detail: { title: res?.title } })
        return res
      } catch (err) {
        tier?.telemetry?.end(tok, { ok: false, kind: 'call', error: err?.message })
        throw err
      }
    },
    sector_forge: async (tier, { node, ship, visitedNames }) => {
      const tok = tier?.telemetry?.begin('sector_forge')
      try {
        const raw = await tier.runtime.run(() =>
          mindFns.sector_forge(node.archetype, node.column, node.name, node.factionHint, node.hazardLabel, ship, visitedNames),
        )
        const checked = validateForgedSector(raw, node)
        tier?.telemetry?.end(tok, { ok: checked.ok, kind: 'call', detail: { title: checked.value?.title, archetype: node.archetype } })
        return checked.value || offlineSectorForge(node)
      } catch (err) {
        tier?.telemetry?.end(tok, { ok: false, kind: 'call', error: err?.message })
        return offlineSectorForge(node)
      }
    },
  }
}

function createOfflineKinds() {
  return {
    judgment: async (_tier, { options }) => {
      const probs = {}
      options.forEach((opt, i) => {
        probs[opt] = i === 0 ? 0.72 : +(0.28 / Math.max(1, options.length - 1)).toFixed(2)
      })
      return { value: options[0], probabilities: probs }
    },
    order: async (_tier, { command }) => offlineOrderParse(command),
    doctrine: async (_tier, { officerId, currentCode, orders, customOrder, context }) => {
      const draft = offlineDoctrineRewrite(officerId, currentCode, orders, context)
      const receipt = await verifyDoctrine(officerId, draft.code, {
        before: currentCode,
        requireChange: true,
        customOrder,
      })
      return { code: draft.code, note: draft.note, receipt, attempts: 1 }
    },
    hail: async (_tier, { contact, ship, captainMessage }) => offlineHailReply(contact, ship, captainMessage),
    logbook: async (_tier, { sectorName, outcome, ship }) => ({
      title: `Transit Log: ${sectorName}`,
      entry: `ISV Meridian completed ${sectorName} (${outcome}) with hull at ${ship.hull}% and ${ship.scrap} scrap remaining.`,
      lesson: 'Maintain balanced shield routing, chaff decoys, and proactive drone suppression in upcoming sectors.',
    }),
    sector_forge: async (_tier, { node }) => {
      const forged = offlineSectorForge(node)
      const checked = validateForgedSector(forged, node)
      return checked.value
    },
  }
}

export function createBridge({
  seed = 2077,
  offline = isOfflineModel(),
  liveCoding = true,
  liveCodingCooldownMs = offline ? 1200 : 8000,
  log = console.error,
} = {}) {
  const telemetry = createTelemetryBus(80)
  let state = createShipState(seed)
  let officers = createOfficerBank()
  let tierRefs = { fast: null, architect: null }
  let liveCodingEnabled = Boolean(liveCoding)
  let codingStream = []
  let nextCodingEventId = 1
  let seenArchetypes = new Set([state.sector.archetype])
  let lastHullSpikeTick = -10
  let lastFireSpreadTriggerTick = -10
  let lastPenetrationTriggerTick = -10
  let lastBreakerTriggerTick = -10
  let lastEwarTriggerTick = -10
  let liveCoders = {}
  const pendingLivePromises = new Set()

  const tiers = offline
    ? { fast: {}, architect: {} }
    : {
        fast: async () => {
          tierRefs.fast = await tinkerFastTier({ concurrency: 6 })
          return tierRefs.fast
        },
        architect: async () => {
          tierRefs.architect = await tinkerArchitectTier({ concurrency: 3 })
          return tierRefs.architect
        },
      }

  const scheduler = createScheduler({
    kinds: offline ? createOfflineKinds() : createLiveKinds(telemetry),
    tiers,
    slots: { fast: 4, architect: 2 },
    log,
  })

  const knowledgeLedger = createKnowledgeLedger({ maxEntries: 32 })
  const seedKnowledge = () => {
    knowledgeLedger.record({
      key: 'bridge:seed:sop',
      category: 'blackbox',
      rule: 'Reinforce shields ahead of enemy salvos, vent uncrewed fires early, scrub jammed comms, and decoy inbound missiles.',
      evidence: 'ISV Meridian Standing Bridge SOP',
      scoreDelta: 2,
      author: 'Black-Box',
      outcome: 'verified',
      tags: ['sop', 'bridge'],
    })
  }
  seedKnowledge()

  const streamSubscribers = new Set()
  function pushCodingStream(entry) {
    const item = { id: nextCodingEventId++, at: Date.now(), tick: state.tick, ...entry }
    codingStream.unshift(item)
    if (codingStream.length > 50) codingStream.length = 50
    for (const fn of streamSubscribers) {
      try {
        fn(item)
      } catch {
        // ignore closed subscriber
      }
    }
    return item
  }

  function subscribeCodingStream(fn) {
    streamSubscribers.add(fn)
    return () => streamSubscribers.delete(fn)
  }

  function buildLiveCoders() {
    const map = {}
    for (const id of OFFICER_IDS) {
      const off = officers[id]
      let activeCtx = {}
      map[id] = createLiveCodingLoop({
        agentId: id,
        store: off.store,
        cooldownMs: liveCodingCooldownMs,
        telemetryBus: telemetry,
        knowledgeLedger,
        synthesize: async ({ agentId, reason, currentCode, context, knowledgeDigest }) => {
          activeCtx = context || {}
          off.rewriting = true
          pushCodingStream({
            kind: 'coding',
            officerId: agentId,
            officerName: off.name,
            accent: off.accent,
            triggerType: activeCtx.triggerType || 'live_io',
            reason,
            version: off.store.current().version,
            note: `Synthesizing patch for ${activeCtx.triggerType || 'live I/O'}...`,
          })
          try {
            const directive = activeCtx.directive || reason
            const orders = [...off.orders, directive].slice(-6)
            const report = [
              ...officerReport(state, off),
              `LIVE I/O SPIKE (${activeCtx.triggerType || 'telemetry'}): ${reason}`,
              ...(knowledgeDigest ? [knowledgeDigest] : []),
            ]
            const res = await scheduler.run(
              'doctrine',
              {
                officer: officerCard(off),
                officerId: agentId,
                currentCode,
                orders,
                report,
                customOrder: activeCtx.customOrder || '',
                context: {
                  ...activeCtx,
                  tick: state.tick,
                  version: off.store.current().version,
                },
              },
              { tier: 'architect', priority: NEAR },
            )
            return {
              code: res?.code || '',
              note: res?.note || reason,
              lesson: res?.note || `Verified ${off.name} adaptation for ${activeCtx.triggerType || 'bridge event'}`,
              category: activeCtx.triggerType || 'blackbox',
            }
          } finally {
            off.rewriting = false
          }
        },
        verify: async (candidateCode, { before, context }) => {
          const check = await verifyDoctrine(id, candidateCode, {
            before,
            requireChange: true,
            customOrder: context?.customOrder || '',
          })
          off.lastRehearsal = check
          return check
        },
        onSwap: (rev, draft) => {
          rev.rehearsal = off.lastRehearsal
          state.stats.doctrinesRewritten++
          state.stats.autoPatchesApplied = (state.stats.autoPatchesApplied || 0) + 1
          if (state.crew[id]) {
            state.crew[id].trust = Math.min(100, state.crew[id].trust + 2)
          }
          const checksTotal = off.lastRehearsal?.results?.length || 5
          const checksPassed = off.lastRehearsal?.results?.filter((r) => r.ok).length ?? checksTotal
          const diffCount = (rev.diff || []).filter((d) => d.kind !== 'same').length
          emitFx(state, 'auto_code_flash', {
            officerId: id,
            room: off.station,
            version: rev.version,
            note: draft?.note || rev.note,
            ttl: 16,
          })
          addEvent(
            state,
            'doctrine',
            `⚡ AUTO-PATCH: ${off.name} synthesized & hot-swapped v${rev.version} (Holodeck ${checksPassed}/${checksTotal} PASS): ${rev.note}`,
          )
          pushCodingStream({
            kind: 'swapped',
            officerId: id,
            officerName: off.name,
            accent: off.accent,
            triggerType: activeCtx.triggerType || 'live_io',
            reason: activeCtx.reason || rev.note,
            version: rev.version,
            note: rev.note,
            diffCount,
            checksPassed,
            checksTotal,
          })
        },
        onReject: (rev, problems) => {
          rev.rehearsal = off.lastRehearsal
          addEvent(state, 'alert', `⚡ AUTO-PATCH rejected for ${off.name}: ${problems[0] || 'Holodeck check failed'}`)
          pushCodingStream({
            kind: 'rejected',
            officerId: id,
            officerName: off.name,
            accent: off.accent,
            triggerType: activeCtx.triggerType || 'live_io',
            reason: activeCtx.reason || rev.note,
            version: rev.version,
            note: rev.note,
            problems: problems.slice(0, 3),
          })
        },
      })
    }
    return map
  }

  liveCoders = buildLiveCoders()

  function triggerLiveCoding(officerId, reason, context = {}, opts = {}) {
    const coder = liveCoders[officerId]
    if (!coder) return Promise.resolve({ skipped: true, reason: 'unknown_officer' })
    const p = coder.trigger(reason, { ...context, reason }, opts)
    pendingLivePromises.add(p)
    p.finally(() => pendingLivePromises.delete(p))
    return p
  }

  function detectAndTriggerLiveCoding() {
    if (!liveCodingEnabled || state.status !== 'active') return
    const deriv = computeShipDerivatives(state)
    const lastInc = getLastBlackBoxIncident(state)
    const rootCauseNote = lastInc ? ` [Black-Box: ${lastInc.summary}]` : ''

    // 1. Hull drops > 15 in 4 ticks -> Kael synthesizes predictive shield/power circuit-breaker
    const hist = state.telemetryTrack?.hullHistory || []
    if (hist.length >= 2) {
      const refHull = hist[Math.max(0, hist.length - 5)]
      if (refHull - state.ship.hull > 15 && state.tick - lastHullSpikeTick >= 4) {
        lastHullSpikeTick = state.tick
        void triggerLiveCoding(
          'kael',
          `Hull dropped ${Math.round(refHull - state.ship.hull)} in 4 ticks — patching shield/power circuit-breaker${rootCauseNote}`,
          {
            triggerType: 'hull_spike',
            blackBoxIncident: lastInc,
            directive:
              'Use ctx.telemetry.derivatives(), ctx.circuits.status(), ctx.blackBox.lastIncident(), and ctx.sim.projectPower() to reinforce shields and recover tripped breakers whenever dHullPerTick < -1.5 or shields bleed.',
          },
        )
      }
    }

    // 2. Uncontrolled fire spreads -> Nora synthesizes predictive dFire/dt & dO2/dt suppression loop
    const fireSpreadNow = state.telemetryTrack?.lastFireSpreadTick === state.tick
    const multiGrowingFires = ROOM_IDS.filter((rid) => state.rooms[rid].fire >= 30 && deriv.roomFireGrowth[rid] > 0).length >= 2
    if ((fireSpreadNow || multiGrowingFires) && state.tick - lastFireSpreadTriggerTick >= 6) {
      lastFireSpreadTriggerTick = state.tick
      void triggerLiveCoding(
        'nora',
        (fireSpreadNow
          ? 'Uncontrolled fire spread across bulkheads — patching predictive dFire/dt containment'
          : 'Multiple compartments with rising dFire/dt — patching predictive O2/vent/drone control') + rootCauseNote,
        {
          triggerType: 'fire_spread',
          blackBoxIncident: lastInc,
          directive:
            'Use ctx.telemetry.derivatives().roomFireGrowth and roomO2Rates to vent uncrewed fast-growing fires early (skipping doorLocked rooms) and publish damage.alert on ctx.bus.',
        },
      )
    }

    // 3. Enemy weapon penetrates shields -> Voss or Lyra patches CAN-bus intercept & countermeasure loop
    if (state.telemetryTrack?.lastShieldPenetrationTick === state.tick && state.tick - lastPenetrationTriggerTick >= 6) {
      lastPenetrationTriggerTick = state.tick
      const kind = state.telemetryTrack.lastShieldPenetrationKind || 'laser'
      const targetOfficer = kind === 'missile' ? 'lyra' : 'voss'
      void triggerLiveCoding(
        targetOfficer,
        `Enemy ${kind} penetrated shields — patching CAN-bus threat ETA & countermeasure intercept${rootCauseNote}`,
        {
          triggerType: 'shield_penetration',
          blackBoxIncident: lastInc,
          directive:
            targetOfficer === 'lyra'
              ? 'Read threat.missile on ctx.bus (checking ctx.ew.status().jammed) and ctx.telemetry.derivatives().enemyMissileTimeToFire to deployDecoy and evade before impact.'
              : 'Publish enemyTimeToFire / enemyMissileTimeToFire onto ctx.bus and fire hackEnemy("weapons") before enemy weapons penetrate shields.',
        },
      )
    }

    // 4. Subsystem circuit breaker tripped -> Kael synthesizes thermal/ion breaker reset & emergency bypass loop
    if (state.telemetryTrack?.lastBreakerTripTick === state.tick && state.tick - lastBreakerTriggerTick >= 6) {
      lastBreakerTriggerTick = state.tick
      const trippedSys = state.telemetryTrack.lastBreakerTripSystem || 'shields'
      void triggerLiveCoding(
        'kael',
        `Circuit breaker tripped on ${trippedSys}${rootCauseNote}`,
        {
          triggerType: 'breaker_trip',
          blackBoxIncident: lastInc,
          directive:
            'Inspect ctx.circuits.status() and ctx.blackBox.lastIncident(): flush coolant when reactorTemp > 85°C, call ctx.circuits.resetBreaker(sys) when ready, or route ctx.circuits.bypass(fromSys, toSys) from an intact subsystem!',
        },
      )
    }

    // 5. Adversarial Enemy E-War CAN-bus jam -> Voss synthesizes cryptographic counter-jammer loop
    if (state.telemetryTrack?.lastEwarJamTick === state.tick && state.tick - lastEwarTriggerTick >= 6) {
      lastEwarTriggerTick = state.tick
      void triggerLiveCoding(
        'voss',
        `Enemy E-War spoofed CAN-bus / locked doors${rootCauseNote}`,
        {
          triggerType: 'ewar_jam',
          blackBoxIncident: lastInc,
          directive:
            'Check ctx.ew.status() at top of doctrine and immediately call ctx.ew.counterJam() whenever jammed or lockedRooms is non-empty to scrub spoofed CAN-bus frames and unlock blast doors.',
        },
      )
    }
  }

  let stepping = false
  let seedVerified = false

  async function ensureSeedRehearsals() {
    if (seedVerified) return
    seedVerified = true
    await Promise.all(
      OFFICER_IDS.map(async (id) => {
        const off = officers[id]
        const res = await verifyDoctrine(id, off.store.code())
        off.lastRehearsal = res
        off.store.current().rehearsal = res
      }),
    )
  }

  function settleBackgroundJobs() {
    for (const [key, outcome] of scheduler.take()) {
      const [kind, id] = key.split(':')
      if (kind === 'decide') {
        const off = officers[id]
        if (!off || !off.pendingDecision || off.pendingDecision.key !== key) continue
        const pd = off.pendingDecision
        off.pendingDecision = null
        const chosen = outcome.answer?.value && pd.options.includes(outcome.answer.value) ? outcome.answer.value : pd.options[0]
        const probs = outcome.answer?.probabilities || null
        const record = {
          at: Date.now(),
          tick: state.tick,
          decisionKey: pd.decisionKey,
          question: pd.question,
          options: pd.options,
          value: chosen,
          probabilities: probs,
          ms: outcome.ms ?? null,
        }
        off.lastDecision = record
        off.decisionCache.set(pd.decisionKey, { ...record, expiresAt: state.tick + 22 })
        telemetry.emit('decision', {
          officerId: id,
          officer: off.name,
          question: pd.question,
          value: chosen,
          probabilities: probs,
          ms: outcome.ms ?? null,
        })
      } else if (kind === 'logbook' && outcome.answer) {
        const entry = {
          id: state.logbook.length + 1,
          tick: state.tick,
          at: Date.now(),
          ...outcome.answer,
        }
        state.logbook.unshift(entry)
        if (state.logbook.length > 12) state.logbook.length = 12
        addEvent(state, 'logbook', `Captain's Log — ${entry.title}: ${entry.entry}`)
        telemetry.emit('logbook', { title: entry.title })
      }
    }
  }

  async function tickOnce() {
    if (stepping || state.paused || state.status !== 'active') return state
    stepping = true
    try {
      await ensureSeedRehearsals()
      settleBackgroundJobs()
      stepShip(state)

      if (state.tick === 1 || state.tick % 2 === 0) {
        for (const id of OFFICER_TICK_ORDER) {
          const off = officers[id]
          const res = await executeOfficer(off, state)
          if (res.kind === 'done') {
            applyOfficerAction(state, off, res.action)
          } else if (res.kind === 'ask') {
            if (!off.pendingDecision) {
              const schedKey = `decide:${id}:${state.tick}`
              off.pendingDecision = {
                key: schedKey,
                decisionKey: res.key,
                question: res.question,
                options: res.options,
                evidence: res.evidence,
              }
              scheduler.request(
                schedKey,
                'judgment',
                {
                  officer: officerCard(off),
                  question: res.question,
                  options: res.options,
                  situation: situationText(state),
                  evidence: res.evidence,
                },
                { tier: 'fast', priority: NEAR, since: state.tick },
              )
            }
          }
        }
      }
      detectAndTriggerLiveCoding()
      settleBackgroundJobs()
      return state
    } finally {
      stepping = false
    }
  }

  async function evolveOfficerDoctrine(officerId, { standingOrder = '', author = 'tinker-architect' } = {}) {
    const off = officers[officerId]
    if (!off) return { ok: false, error: `Unknown officer: ${officerId}` }
    if (standingOrder && standingOrder.trim()) {
      const clean = standingOrder.trim()
      if (!off.orders.includes(clean)) off.orders.push(clean)
      if (off.orders.length > 6) off.orders.shift()
    }
    const customOrder = standingOrder?.trim() || off.orders[off.orders.length - 1] || ''
    off.rewriting = true
    telemetry.emit('doctrine_start', { officerId, officer: off.name, order: customOrder })

    try {
      const currentCode = off.store.code()
      const res = await scheduler.run(
        'doctrine',
        {
          officer: officerCard(off),
          officerId,
          currentCode,
          orders: off.orders.length ? off.orders : ['Optimize bridge crisis response and protect the Meridian.'],
          report: officerReport(state, off),
          customOrder,
        },
        { tier: 'architect', priority: URGENT },
      )

      off.lastRehearsal = res.receipt
      if (res.receipt?.ok && res.code) {
        const rev = off.store.commit(res.code, {
          author,
          note: res.note || `Updated for: ${customOrder.slice(0, 60)}`,
          rehearsal: res.receipt,
        })
        state.stats.doctrinesRewritten++
        if (state.crew[officerId]) {
          state.crew[officerId].trust = Math.min(100, state.crew[officerId].trust + 4)
        }
        addEvent(state, 'doctrine', `${off.name} hot-swapped doctrine v${rev.version} (Holodeck ${res.receipt.results.length}/${res.receipt.results.length} PASS): ${rev.note}`)
        telemetry.emit('doctrine_commit', {
          officerId,
          officer: off.name,
          version: rev.version,
          note: rev.note,
          checks: res.receipt.results.length,
        })
        return { ok: true, revision: rev, receipt: res.receipt }
      }

      const problems = res.receipt?.problems || [res.error || 'Holodeck verification failed.']
      const rej = off.store.reject(res.code || currentCode, problems, {
        author,
        note: `Rejected: ${customOrder.slice(0, 50)}`,
        rehearsal: res.receipt,
      })
      addEvent(state, 'alert', `${off.name} doctrine update failed Holodeck checks — kept v${off.store.current().version}.`)
      telemetry.emit('doctrine_reject', { officerId, officer: off.name, problems })
      return { ok: false, revision: rej, problems, receipt: res.receipt }
    } finally {
      off.rewriting = false
    }
  }

  async function issueOrder(command, { officerId = null } = {}) {
    const clean = String(command || '').trim()
    if (!clean) return { ok: false, error: 'Enter a Captain order.' }
    addEvent(state, 'captain', `Captain: "${clean}"`)

    let parsed
    if (officerId && OFFICER_IDS.includes(officerId)) {
      parsed = {
        targets: [officerId],
        standingOrder: clean,
        immediateAction: 'none',
        acknowledgment: `Aye Captain — ${OFFICER_ROSTER[officerId].name} updating doctrine.`,
      }
    } else {
      const roster = OFFICER_IDS.map((id) => officerCard(officers[id]))
      try {
        parsed = await scheduler.run(
          'order',
          { command: clean, roster, situation: situationText(state) },
          { tier: 'fast', priority: URGENT },
        )
      } catch {
        parsed = offlineOrderParse(clean)
      }
    }

    const targets = Array.isArray(parsed?.targets)
      ? [...new Set(parsed.targets.filter((id) => OFFICER_IDS.includes(id)))]
      : []
    if (!targets.length) targets.push('kael')

    const standingOrder = String(parsed?.standingOrder || clean).trim()
    const ack = String(parsed?.acknowledgment || `Standing order logged for ${targets.join(', ')}.`)
    addEvent(state, 'officer', ack)
    telemetry.emit('order', { command: clean, targets, standingOrder, immediateAction: parsed?.immediateAction || 'none' })

    switch (parsed?.immediateAction) {
      case 'hold_fire':
        state.ship.weaponsHoldFire = true
        break
      case 'evade':
        engageEvade(state)
        break
      case 'deploy_decoy':
        deployDecoy(state)
        break
      case 'hack_weapons':
        hackEnemy(state, 'weapons')
        break
      case 'hack_shields':
        hackEnemy(state, 'shields')
        break
      case 'counter_jam':
        counterJamCanBus(state, 'Voss')
        break
      case 'launch_away_team':
        launchAwayTeam(state)
        break
      case 'charge_jump':
        boostJumpCharge(state)
        break
      case 'cool_reactor':
        triggerCoolReactor(state)
        break
      case 'salvage':
        performSalvage(state)
        break
      case 'vent_fires':
        for (const id of ROOM_IDS) {
          if (state.rooms[id].fire > 25 && !state.rooms[id].crewPresent) setRoomVent(state, id, true)
        }
        break
      default:
        break
    }

    const rewrites = {}
    for (const id of targets) {
      rewrites[id] = await evolveOfficerDoctrine(id, { standingOrder })
    }

    return { ok: true, parsed: { ...parsed, targets, standingOrder, acknowledgment: ack }, rewrites }
  }

  async function sendHail(message) {
    const clean = String(message || '').trim()
    if (!clean) return { ok: false, error: 'Enter a transmission message.' }
    const enemy = state.enemy
    if (!enemy || !enemy.alive) return { ok: false, error: 'No active vessel on subspace comms.' }

    const contact = {
      name: enemy.name,
      vessel: enemy.vessel,
      faction: enemy.faction,
      disposition: enemy.disposition,
      hull: Math.round(enemy.hull),
      shields: Math.round(enemy.shields),
      bio: enemy.bio,
      wants: enemy.wants,
    }
    const history = enemy.hailHistory.slice(-8).map((h) => `${h.from}: ${h.text}`)
    const outcome = await scheduler.run(
      'hail',
      { contact, ship: shipSummaryForMind(state), history, captainMessage: clean },
      { tier: 'fast', priority: URGENT },
    )
    const applied = applyHailOutcome(state, clean, outcome)
    telemetry.emit('hail', {
      vessel: enemy.vessel,
      disposition: enemy.disposition,
      ceaseFire: enemy.ceaseFire,
      summary: outcome.summary,
    })
    return { ok: true, outcome, applied: applied.applied }
  }

  /** Jump to a selected reachable node on the branching Star Chart, dynamically forging unexplored nodes via Tinker's sector_forge.nl! */
  async function jump({ nodeId = null, force = false } = {}) {
    if (state.status !== 'active') return { ok: false, error: 'Voyage has already ended.' }
    if (!force && state.ship.jumpCharge < 100) {
      return { ok: false, error: `Jump drive is only ${Math.round(state.ship.jumpCharge)}% charged.` }
    }
    if (!force && state.ship.fuel < 1 && state.sectorIndex < state.sectorCount - 1) {
      return { ok: false, error: 'Insufficient fuel for sector jump. Hail a trader or salvage.' }
    }

    const recentEvents = state.events.slice(0, 8).map((e) => e.text)
    let forged = null
    let targetNodeId = nodeId

    if (state.sectorIndex < state.sectorCount - 1) {
      const chart = state.starChart
      const curNode = chart.nodes[chart.currentNodeId]
      targetNodeId = nodeId || curNode.edges[0]
      const targetNode = chart.nodes[targetNodeId]
      if (!targetNode) return { ok: false, error: `Unknown star chart node: ${targetNodeId}` }
      if (!force && !curNode.edges.includes(targetNodeId)) {
        return { ok: false, error: `Node ${targetNodeId} is not reachable from ${curNode.id}.` }
      }
      if (!targetNode.generated) {
        const visitedNames = chart.visitedNodeIds.map((id) => chart.nodes[id]?.name).filter(Boolean)
        try {
          forged = await scheduler.run(
            'sector_forge',
            { node: targetNode, ship: shipSummaryForMind(state), visitedNames },
            { tier: 'fast', priority: URGENT },
          )
          telemetry.emit('sector_forge', {
            nodeId: targetNode.id,
            archetype: targetNode.archetype,
            title: forged?.title || targetNode.name,
          })
        } catch {
          forged = offlineSectorForge(targetNode)
        }
      }
    }

    const res = jumpNextSector(state, { nodeId: targetNodeId, force, forged })
    if (!res.ok) return res
    telemetry.emit('jump', { from: res.completedSector, to: res.nextSector || 'HYPERGATE', nodeId: res.nodeId, victory: res.victory })
    // 4. Brand-new forged sector archetype -> affected specialist autonomously adapts doctrine!
    if (liveCodingEnabled && !res.victory && state.sector?.archetype && !seenArchetypes.has(state.sector.archetype)) {
      seenArchetypes.add(state.sector.archetype)
      const arch = state.sector.archetype
      const specialist =
        arch === 'ion_nebula' || arch === 'ancient_anomaly'
          ? 'kael'
          : arch === 'pirate_ambush' || arch === 'hypergate_dreadnought'
            ? 'voss'
            : arch === 'derelict_hulk'
              ? 'nora'
              : 'lyra'
      void triggerLiveCoding(
        specialist,
        `Entered new forged sector archetype [${arch}] (${state.sector.name}) — adapting control doctrine`,
        {
          triggerType: 'new_sector_archetype',
          archetype: arch,
          directive: `Adapt ${OFFICER_ROSTER[specialist].name}'s control loop for newly encountered ${arch} (${state.sector.hazardLabel}) using ctx.telemetry.derivatives(), ctx.bus, and ctx.sim.projectPower().`,
        },
      )
    }
    const logKey = `logbook:${state.sectorIndex}:${state.tick}`
    scheduler.request(
      logKey,
      'logbook',
      {
        sectorName: res.completedSector,
        outcome: res.victory ? 'Hypergate Victory' : `Jumped safely to ${res.nextSector}`,
        ship: shipSummaryForMind(state),
        recentEvents,
      },
      { tier: 'fast', priority: STORY, since: state.tick },
    )
    return { ...res, forged }
  }

  /** Resolve active Bridge Debate by siding with an officer or dismissing. */
  function resolveDebate(choice) {
    const res = resolveBridgeDebate(state, choice)
    if (res.ok) {
      telemetry.emit('debate', {
        sidedWith: res.sidedWith || 'dismissed',
        overruled: res.overruled || null,
      })
    }
    return res
  }

  /** Optional direct Captain tactical override for Decoy / E-War Hack / Counter-Jam / Circuits / Away Team. */
  function executeTactical(action, system = 'weapons', extra = null) {
    if (action === 'deployDecoy') return deployDecoy(state)
    if (action === 'hackEnemy') return hackEnemy(state, system)
    if (action === 'counterJam') return counterJamCanBus(state, 'Captain')
    if (action === 'resetBreaker') return resetCircuitBreaker(state, system, 'Captain')
    if (action === 'bypass') return createCircuitBypass(state, system, extra, 'Captain')
    if (action === 'launchAwayTeam') return launchAwayTeam(state)
    if (action === 'triggerDebate') {
      const d = triggerBridgeDebate(state, system || null)
      return d ? { ok: true, debate: d } : { ok: false, error: 'No crisis active for a bridge debate.' }
    }
    return { ok: false, error: `Unknown tactical action: ${action}` }
  }

  async function submitOfficerCode(officerId, { code, evolve = false, note = '' } = {}) {
    const off = officers[officerId]
    if (!off) return { ok: false, error: `Unknown officer: ${officerId}` }
    if (evolve) {
      return evolveOfficerDoctrine(officerId, { standingOrder: note || '' })
    }
    const clean = stripCodeFences(code)
    const receipt = await verifyDoctrine(officerId, clean, {
      before: off.store.code(),
      requireChange: false,
      customOrder: off.orders[off.orders.length - 1] || '',
    })
    off.lastRehearsal = receipt
    if (!receipt.ok) {
      const rej = off.store.reject(clean, receipt.problems, { author: 'captain', note: note || 'Manual edit failed checks', rehearsal: receipt })
      return { ok: false, problems: receipt.problems, receipt, revision: rej }
    }
    const rev = off.store.commit(clean, { author: 'captain', note: note || 'Captain manual doctrine edit', rehearsal: receipt })
    knowledgeLedger.record({
      key: `bridge:manual:${officerId}:v${rev.version}`,
      category: 'doctrine',
      rule: rev.note,
      evidence: `${off.name} v${rev.version} · ${receipt.results.filter((r) => r.ok).length}/${receipt.results.length} Holodeck checks`,
      scoreDelta: 3,
      author: off.name,
      outcome: 'verified',
      tags: ['holodeck', officerId],
    })
    addEvent(state, 'doctrine', `Captain installed ${off.name} doctrine v${rev.version} (Holodeck PASS).`)
    telemetry.emit('doctrine_commit', { officerId, officer: off.name, version: rev.version, note: rev.note, checks: receipt.results.length })
    return { ok: true, revision: rev, receipt }
  }

  function rollbackOfficer(officerId, version) {
    const off = officers[officerId]
    if (!off) return { ok: false, error: `Unknown officer: ${officerId}` }
    const rev = off.store.rollback(version)
    if (!rev) return { ok: false, error: 'No earlier accepted doctrine version to roll back to.' }
    addEvent(state, 'doctrine', `Rolled ${off.name} doctrine back to v${rev.version}.`)
    telemetry.emit('doctrine_rollback', { officerId, officer: off.name, version: rev.version })
    return { ok: true, revision: rev }
  }

  function upgrade(kind) {
    const res = applyUpgrade(state, kind)
    if (res.ok) telemetry.emit('upgrade', { kind, cost: res.cost })
    return res
  }

  function reset(newSeed = Math.floor(Math.random() * 90000) + 1000) {
    state = createShipState(newSeed)
    officers = createOfficerBank()
    seedVerified = false
    codingStream = []
    seenArchetypes = new Set([state.sector.archetype])
    lastHullSpikeTick = -10
    lastFireSpreadTriggerTick = -10
    lastPenetrationTriggerTick = -10
    lastBreakerTriggerTick = -10
    lastEwarTriggerTick = -10
    knowledgeLedger.clear()
    seedKnowledge()
    liveCoders = buildLiveCoders()
    telemetry.clear()
    telemetry.emit('voyage_new', { seed: newSeed })
    return state
  }

  /**
   * 1-click Crisis Bridge Showcase: stages an immediate high-drama red-alert encounter
   * (hostile contact firing, minor fire in Weapons, elevated reactor core temp, live Holodeck auto-patching)
   * so captains immediately experience Starwright's live bridge visuals and officer code evolution.
   */
  async function startCrisisShowcase() {
    reset(4049)
    await ensureSeedRehearsals()
    state.paused = false
    state.speed = 1
    state.ship.redAlert = true
    state.ship.reactorTemp = 79
    state.ship.shields = Math.max(24, Math.round(state.ship.maxShields * 0.52))
    state.ship.hull = Math.max(76, state.ship.maxHull - 14)
    if (state.rooms.Weapons) {
      state.rooms.Weapons.fire = 36
      state.rooms.Weapons.integrity = Math.max(68, state.rooms.Weapons.integrity - 18)
    }
    if (state.enemy) {
      state.enemy.alive = true
      state.enemy.vessel = 'Corsair Dreadnought VEX-7'
      state.enemy.disposition = 'hostile'
      state.enemy.ceaseFire = false
      state.enemy.shields = 28
      state.enemy.maxShields = 30
      state.enemy.hull = 58
      state.enemy.maxHull = 65
      state.enemy.weaponCharge = 75
    }
    emitFx(state, 'laser_enemy', { room: 'Weapons', shieldAbsorb: 12, hullDmg: 8, ttl: 10 })
    emitFx(state, 'shield_hit', { room: 'Shields', amount: 12, ttl: 10 })
    emitFx(state, 'hull_hit', { room: 'Weapons', amount: 8, ttl: 10 })
    addEvent(
      state,
      'alert',
      '⚡ CRISIS BRIDGE SHOWCASE ENGAGED — Corsair Dreadnought VEX-7 ambushed ISV Meridian! Officers are live-adapting doctrines in the Holodeck.',
    )
    knowledgeLedger.record({
      key: 'bridge:showcase:crisis',
      category: 'blackbox',
      rule: 'Under sudden corsair ambush with Weapons fire and 79°C core, reinforce shields, cool reactor, and vent or douse Weapons immediately.',
      evidence: 'Crisis Bridge Showcase · T0',
      scoreDelta: 4,
      author: 'Captain',
      outcome: 'verified',
      tags: ['crisis', 'showcase'],
    })
    void triggerLiveCoding(
      'kael',
      'Crisis ambush: reinforce shields & guard thermal redline',
      {
        triggerType: 'hull_spike',
        directive:
          'Reinforce shields to max and cool reactor whenever core temperature approaches 85°C under corsair ambush.',
      },
      { force: true },
    ).catch(() => {})
    void triggerLiveCoding(
      'nora',
      'Crisis fire outbreak in Weapons bay',
      {
        triggerType: 'fire_spread',
        directive: 'Prioritize extinguishing and repairing Weapons bay fire before it spreads to adjacent decks.',
      },
      { force: true },
    ).catch(() => {})
    return state
  }

  function getCodingStream() {
    return {
      ok: true,
      tick: state.tick,
      enabled: liveCodingEnabled,
      officers: Object.fromEntries(OFFICER_IDS.map((id) => [id, liveCoders[id]?.status?.() || null])),
      stream: codingStream.slice(0, 30),
      canBus: snapshotCanBus(state),
      circuits: snapshotCircuits(state),
      ewar: snapshotEwar(state),
      blackBox: snapshotBlackBox(state),
      knowledge: knowledgeLedger.snapshot(16),
      derivatives: computeShipDerivatives(state),
    }
  }

  function serializeStarChart(chart) {
    const nodes = {}
    for (const [id, n] of Object.entries(chart.nodes)) {
      nodes[id] = {
        id: n.id,
        column: n.column,
        row: n.row,
        x: n.x,
        y: n.y,
        name: n.name,
        archetype: n.archetype,
        archetypeLabel: n.archetypeLabel,
        icon: n.icon,
        factionIcon: n.factionIcon,
        theme: n.theme,
        hazard: n.hazard,
        hazardLabel: n.hazardLabel,
        threat: n.threat,
        description: n.description,
        anomalyNarrative: n.anomalyNarrative,
        derelictLog: n.derelictLog,
        tradeBargain: n.tradeBargain,
        techRewardName: n.techRewardName,
        factionHint: n.factionHint,
        edges: n.edges,
        visited: n.visited,
        generated: n.generated,
      }
    }
    return {
      columns: chart.columns,
      nodes,
      currentNodeId: chart.currentNodeId,
      visitedNodeIds: chart.visitedNodeIds,
      reachableNodeIds: chart.reachableNodeIds,
    }
  }

  function snapshot() {
    return {
      ...state,
      starChart: serializeStarChart(state.starChart),
      sectors: SECTORS.map((s) => ({
        index: s.index,
        id: s.id,
        name: s.name,
        hazard: s.hazard,
        hazardLabel: s.hazardLabel,
        theme: s.theme,
      })),
      upgradeCatalog: Object.entries(UPGRADE_COSTS).map(([id, spec]) => {
        const level = state.upgrades[id] ?? 0
        return {
          id,
          label: spec.label,
          level,
          maxLevel: spec.maxLevel,
          cost: spec.baseCost + level * spec.step,
          canAfford: state.ship.scrap >= spec.baseCost + level * spec.step && level < spec.maxLevel,
        }
      }),
      officers: Object.fromEntries(OFFICER_IDS.map((id) => [id, serializeOfficer(officers[id], { crew: state.crew[id] })])),
      derivatives: computeShipDerivatives(state),
      canBus: snapshotCanBus(state),
      circuits: snapshotCircuits(state),
      ewar: snapshotEwar(state),
      blackBox: snapshotBlackBox(state),
      knowledge: knowledgeLedger.snapshot(16),
      liveCoding: {
        enabled: liveCodingEnabled,
        officers: Object.fromEntries(OFFICER_IDS.map((id) => [id, liveCoders[id]?.status?.() || null])),
        stream: codingStream.slice(0, 24),
      },
      telemetry: {
        offline,
        pending: scheduler.pending(),
        events: telemetry.recent(24),
        fast: tierRefs.fast?.telemetry?.snapshot?.() || null,
        architect: tierRefs.architect?.telemetry?.snapshot?.() || null,
      },
    }
  }

  function getOfficerDetail(officerId) {
    const off = officers[officerId]
    if (!off) return null
    return serializeOfficer(off, { includeHistory: true, crew: state.crew[officerId] })
  }

  async function health() {
    const tinker = offline ? { provider: 'offline', ok: true, mode: 'offline' } : await probeTinkerHealth()
    return {
      ok: true,
      game: 'starwright',
      ship: state.ship.name,
      tick: state.tick,
      offline,
      tinker,
      tiers: {
        fast: tierRefs.fast?.telemetry?.snapshot?.() || null,
        architect: tierRefs.architect?.telemetry?.snapshot?.() || null,
      },
    }
  }

  return {
    get state() {
      return state
    },
    get officers() {
      return officers
    },
    scheduler,
    telemetry,
    knowledgeLedger,
    ensureSeedRehearsals,
    tickOnce,
    issueOrder,
    evolveOfficerDoctrine,
    sendHail,
    jump,
    resolveDebate,
    executeTactical,
    upgrade,
    submitOfficerCode,
    rollbackOfficer,
    triggerLiveCoding,
    subscribeCodingStream,
    getCodingStream,
    startCrisisShowcase,
    async waitForLiveCoding() {
      if (pendingLivePromises.size) await Promise.allSettled([...pendingLivePromises])
    },
    setPaused(v) {
      state.paused = v === undefined ? !state.paused : Boolean(v)
      return state.paused
    },
    setSpeed(s) {
      const n = Number(s)
      state.speed = [1, 2, 4].includes(n) ? n : 1
      return state.speed
    },
    reset,
    snapshot,
    getOfficerDetail,
    health,
    async close() {
      liveCodingEnabled = false
      if (pendingLivePromises.size) await Promise.allSettled([...pendingLivePromises])
      await scheduler.close()
    },
  }
}
