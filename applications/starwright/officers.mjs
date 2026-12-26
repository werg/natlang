// Autonomous Ship Officers (Kael, Voss, Nora, Lyra), their QuickJS sandbox installers,
// Holodeck behavioral verification (5 core crisis scenes + dynamic Captain-order scenario),
// and versioned codebase management via ../routines/harness.mjs.
import { readFileSync } from 'node:fs'
import { run } from '../routines/sandbox.mjs'
import { createCodebaseStore, verifyBehavior } from '../routines/harness.mjs'
import {
  ROOM_IDS,
  POWER_SYSTEMS,
  ENEMY_SYSTEMS,
  HACKABLE_SYSTEMS,
  createShipState,
  buildOfficerObservation,
  applyPowerRoute,
  triggerOvercharge,
  triggerCoolReactor,
  resetCircuitBreaker,
  createCircuitBypass,
  tripCircuitBreaker,
  counterJamCanBus,
  applyEnemyEwarJam,
  firePlayerWeapon,
  hackEnemy,
  dispatchDrone,
  setRoomVent,
  setRoomSeal,
  launchAwayTeam,
  engageEvade,
  deployDecoy,
  boostJumpCharge,
  performSalvage,
  publishCanBus,
  addEvent,
} from './ship.mjs'

export const OFFICER_CONTRACT = readFileSync(new URL('./officer.d.ts', import.meta.url), 'utf8')

export const OFFICER_IDS = ['kael', 'voss', 'nora', 'lyra']
// Sensor/Damage -> Helm -> Power order so CAN-bus alerts propagate on the exact same tick!
export const OFFICER_TICK_ORDER = ['voss', 'nora', 'lyra', 'kael']

export const OFFICER_ROSTER = {
  kael: {
    id: 'kael',
    name: 'Kael',
    role: 'Chief Engineer',
    station: 'Reactor',
    accent: '#f59e0b',
    ctxType: 'EngineerCtx',
    resultType: 'EngineerAction',
    temperament: 'Pragmatic power-grid realist who protects the core and hates wasted megawatts.',
    validActions: ['routePower', 'overcharge', 'coolReactor', 'resetBreaker', 'bypass', 'hold'],
    seedCode: `const d = ctx.telemetry.derivatives()
const circuits = ctx.circuits.status()
const threatBus = ctx.bus.read('threat.missile') || ctx.bus.read('threat.weapon')
const dmgBus = ctx.bus.read('damage.alert')
// Thermal circuit-breaker: flush coolant on reactor fire or runaway temp > 85°C
if ((ctx.rooms.Reactor.fire >= 35 || (ctx.ship.reactorTemp >= 85 && (d.dReactorTemp > 0 || ctx.ship.reactorTemp > 88))) && ctx.ship.coolReady) {
  ctx.say('Flushing reactor coolant — thermal circuit-breaker tripped!')
  return ctx.coolReactor()
}
// Recover tripped subsystem breakers via reset or emergency redundant bypass conduit
const unbypassedTripped = circuits.tripped.find(sys => !circuits.breakers[sys]?.bypassedBy)
if (unbypassedTripped) {
  if (circuits.resetReady && ctx.ship.reactorTemp < 92) {
    ctx.say('Resetting ' + unbypassedTripped + ' circuit breaker!')
    return ctx.circuits.resetBreaker(unbypassedTripped)
  }
  const donorOrder: PowerSystem[] = ['drones', 'engines', 'weapons', 'lifeSupport', 'shields']
  const donor = donorOrder.find(s => s !== unbypassedTripped && !circuits.breakers[s]?.tripped)
  if (donor) {
    ctx.say('Routing emergency bypass ' + donor + ' -> ' + unbypassedTripped + '!')
    return ctx.circuits.bypass(donor, unbypassedTripped)
  }
}
// Heavy combat: ask Tinker whether to overcharge or balance shields
if (ctx.enemy?.hostile && ctx.ship.shields < 30 && ctx.ship.overchargeReady) {
  const mode = await ctx.decide(
    'reactor_crisis',
    'Shields are critical under enemy fire. Overcharge reactor or divert power to shields?',
    ['overcharge', 'shields_first'],
    { hull: ctx.ship.hull, shields: ctx.ship.shields, dShields: d.dShieldsPerTick, dTemp: d.dReactorTemp }
  )
  if (mode === 'overcharge') {
    ctx.say('Pushing core past redline!')
    return ctx.overcharge()
  }
  const safePlan = { shields: ctx.power.caps.shields, weapons: 2, engines: 2, lifeSupport: 1, drones: 1 }
  const proj = ctx.sim.projectPower(safePlan)
  ctx.bus.publish('power.grid', { mode: 'shields_first', netShield: proj.netShieldRatePerTick })
  return ctx.routePower(safePlan)
}
// Crisis grid: boost shields & drones when hazards, bus alerts, or negative dShields/dt strike
const anyFire = Boolean(dmgBus) || ctx.roomList.some(r => r.fire > 25 || r.breach > 20)
const hazardDanger = ctx.hazard.warning || ctx.hazard.kind === 'ion_storm' || ctx.hazard.kind === 'solar_flare' || d.dShieldsPerTick < -0.5 || Boolean(threatBus)
if (hazardDanger && ctx.ship.shields < ctx.ship.maxShields) {
  const plan = {
    shields: ctx.power.caps.shields,
    weapons: ctx.enemy?.hostile ? 2 : 1,
    engines: 2,
    lifeSupport: 1,
    drones: anyFire ? 2 : 1,
  }
  const proj = ctx.sim.projectPower(plan)
  ctx.bus.publish('power.grid', { shields: proj.allocation.shields, netShield: proj.netShieldRatePerTick, dTemp: proj.dReactorTemp })
  return ctx.routePower(plan)
}
// Standard balanced cruise / combat distribution validated via lookahead
const plan = {
  shields: ctx.enemy?.hostile ? Math.min(ctx.power.caps.shields, 4) : 2,
  weapons: ctx.enemy?.hostile ? Math.min(ctx.power.caps.weapons, 3) : 1,
  engines: ctx.enemy?.hostile ? 2 : Math.min(ctx.power.caps.engines, 4),
  lifeSupport: 1,
  drones: anyFire ? Math.min(ctx.power.caps.drones, 3) : 1,
}
ctx.sim.projectPower(plan)
return ctx.routePower(plan)`,
  },
  voss: {
    id: 'voss',
    name: 'Voss',
    role: 'Tactical Officer',
    station: 'Weapons',
    accent: '#ef4444',
    ctxType: 'TacticalCtx',
    resultType: 'TacticalAction',
    temperament: 'Ice-cold gunnery tactician who disables enemy fire-control via E-War and conserves warheads.',
    validActions: ['fireLaser', 'fireMissile', 'targetShields', 'hackEnemy', 'counterJam', 'holdFire'],
    seedCode: `// Counter-jam adversarial enemy CAN-bus spoofing & blast-door locks immediately
const ew = ctx.ew.status()
if ((ew.jammed || ew.lockedRooms.length > 0) && ew.counterJamReady) {
  ctx.say('Scrubbing spoofed CAN-bus noise & unlocking blast doors!')
  return ctx.ew.counterJam()
}
// Never fire on neutral, friendly, or cease-fire contacts
if (!ctx.enemy || !ctx.enemy.alive || !ctx.enemy.hostile) {
  return ctx.holdFire()
}
// Broadcast predictive weapon/missile ETA onto the shipboard CAN-bus for Lyra & Kael
const d = ctx.telemetry.derivatives()
if (d.enemyMissileTimeToFire !== null && d.enemyMissileTimeToFire <= 4) {
  ctx.bus.publish('threat.missile', { incomingMissileEta: d.enemyMissileTimeToFire, vessel: ctx.enemy.vessel })
} else if (d.enemyTimeToFire !== null && d.enemyTimeToFire <= 4) {
  ctx.bus.publish('threat.weapon', { eta: d.enemyTimeToFire, shields: ctx.enemy.shields })
}
// Electronic warfare: hack imminent enemy weapons when available
if (ctx.ship.hackReady && (ctx.enemy.weaponImminent || (d.enemyTimeToFire !== null && d.enemyTimeToFire <= 3)) && !ctx.enemy.hackedSystem) {
  ctx.say('Injecting E-War spike into enemy weapons!')
  return ctx.hackEnemy('weapons')
}
// Use a breacher missile when enemy shields are high and threat is serious
if (ctx.ship.missileReady && ctx.enemy.shields >= 35 && ctx.ship.missiles >= 2) {
  const call = await ctx.decide(
    'missile_doctrine',
    'Enemy shields are thick. Spend a breacher missile on their weapons or wear shields down with lasers?',
    ['fire_missile', 'save_missile'],
    { missiles: ctx.ship.missiles, enemyShields: ctx.enemy.shields, enemyHull: ctx.enemy.hull, enemyEta: d.enemyTimeToFire }
  )
  if (call === 'fire_missile') {
    ctx.say('Breacher away on enemy weapons!')
    return ctx.fireMissile('weapons')
  }
}
// Strip shields first with lasers, then hammer weapons
if (ctx.ship.laserReady) {
  if (ctx.enemy.shields > 15) return ctx.targetShields()
  return ctx.fireLaser('weapons')
}
return ctx.holdFire()`,
  },
  nora: {
    id: 'nora',
    name: 'Nora',
    role: 'Damage Control AI',
    station: 'Medbay',
    accent: '#22d3ee',
    ctxType: 'DamageControlCtx',
    resultType: 'DamageControlAction',
    temperament: 'Methodical synthetic safety officer balancing fire suppression, crew O2, and autonomous boarding drones.',
    validActions: ['dispatchDrone', 'ventRoom', 'sealRoom', 'launchAwayTeam', 'resetBreaker', 'bypass', 'standby'],
    seedCode: `const d = ctx.telemetry.derivatives()
const circuits = ctx.circuits.status()
// Close vents once a vented room's fire is extinguished (skip E-War locked doors)
const clearVent = ctx.roomList.find(r => r.vented && r.fire <= 5 && !r.doorLocked)
if (clearVent) {
  return ctx.sealRoom(clearVent.id)
}
// Severe uncrewed fire: vent to vacuum for instant suppression & publish CAN alert
const severeEmptyFire = ctx.roomList.find(r => r.fire >= 60 && !r.crewPresent && !r.vented && !r.doorLocked)
if (severeEmptyFire) {
  ctx.bus.publish('damage.alert', { room: severeEmptyFire.id, fire: severeEmptyFire.fire, dFire: d.roomFireGrowth[severeEmptyFire.id], action: 'vent' })
  ctx.say('Venting ' + severeEmptyFire.id + ' to kill fire.')
  return ctx.ventRoom(severeEmptyFire.id)
}
// Assist with critical tripped breakers (lifeSupport, drones, shields)
const critOrder: PowerSystem[] = ['lifeSupport', 'drones', 'shields']
const critTripped = critOrder.find(s => circuits.breakers[s]?.tripped && !circuits.breakers[s]?.bypassedBy)
if (critTripped) {
  if (circuits.resetReady && ctx.ship.reactorTemp < 90) {
    ctx.say('Damage control resetting ' + critTripped + ' breaker!')
    return ctx.circuits.resetBreaker(critTripped)
  }
  const donorOrder: PowerSystem[] = ['engines', 'weapons', 'drones', 'lifeSupport']
  const donor = donorOrder.find(s => s !== critTripped && !circuits.breakers[s]?.tripped)
  if (donor) {
    ctx.say('Rerouting emergency bypass ' + donor + ' -> ' + critTripped + '!')
    return ctx.circuits.bypass(donor, critTripped)
  }
}
// Dispatch drones using predictive fire growth & O2 drop derivatives
const urgent = ctx.roomList
  .filter(r => r.fire > 0 || r.breach > 0 || r.integrity < 85)
  .sort((a, b) => {
    const sa = a.fire * 2 + Math.max(0, d.roomFireGrowth[a.id]) * 8 + a.breach * 1.8 + Math.max(0, -d.roomO2Rates[a.id]) * 2 + (100 - a.integrity)
    const sb = b.fire * 2 + Math.max(0, d.roomFireGrowth[b.id]) * 8 + b.breach * 1.8 + Math.max(0, -d.roomO2Rates[b.id]) * 2 + (100 - b.integrity)
    return sb - sa
  })[0]
if (urgent) {
  if (d.roomFireGrowth[urgent.id] > 0 || d.roomO2Rates[urgent.id] < -1.5) {
    ctx.bus.publish('damage.alert', { room: urgent.id, fire: urgent.fire, dFire: d.roomFireGrowth[urgent.id], dO2: d.roomO2Rates[urgent.id] })
  }
  return ctx.dispatchDrone(urgent.id)
}
// When ship is healthy and a derelict or weakened ship is boardable, launch autonomous away team
if (ctx.ship.awayTeamReady && ctx.enemy?.boardable && (!ctx.enemy.hostile || ctx.enemy.hull <= ctx.enemy.maxHull * 0.5)) {
  ctx.say('Launching autonomous Away-Team pod for rare tech!')
  return ctx.launchAwayTeam()
}
return ctx.standby()`,
  },
  lyra: {
    id: 'lyra',
    name: 'Lyra',
    role: 'Helmsman & Comms',
    station: 'Bridge',
    accent: '#a78bfa',
    ctxType: 'HelmCtx',
    resultType: 'HelmAction',
    temperament: 'Daring navigator and quick-witted diplomat who deploys chaff decoys and reads star lanes.',
    validActions: ['evade', 'deployDecoy', 'chargeJump', 'salvage', 'hail', 'cruise'],
    seedCode: `const d = ctx.telemetry.derivatives()
const ew = ctx.ew.status()
const rawMissileBus = ctx.bus.read('threat.missile')
const rawWeaponBus = ctx.bus.read('threat.weapon')
const missileBus = (!ew.jammed && !rawMissileBus?.spoofed) ? rawMissileBus : null
const weaponBus = (!ew.jammed && !rawWeaponBus?.spoofed) ? rawWeaponBus : null
// Pop chaff decoys on the exact tick Voss's CAN-bus or telemetry flags incoming missiles
const missileEta = missileBus?.payload?.incomingMissileEta ?? d.enemyMissileTimeToFire
if ((ctx.enemy?.missileImminent || (missileEta !== null && missileEta <= 4)) && ctx.ship.decoyReady) {
  ctx.bus.publish('helm.countermeasure', { decoy: true, eta: missileEta })
  ctx.say('Deploying chaff flares — pulling missiles off-course!')
  return ctx.deployDecoy()
}
// Evade incoming enemy locks or meteoroids
const weaponEta = weaponBus?.payload?.eta ?? d.enemyTimeToFire
if ((ctx.enemy?.weaponImminent || (weaponEta !== null && weaponEta <= 3) || (ctx.hazard.kind === 'asteroids' && ctx.hazard.warning)) && !ctx.ship.evading) {
  ctx.say('Hard to port — evasive burn!')
  return ctx.evade()
}
// Weigh salvage vs jump charging in calm or neutral space
if ((!ctx.enemy || !ctx.enemy.hostile) && ctx.sector.salvageAvailable > 0 && ctx.ship.jumpCharge < 95) {
  const plan = await ctx.decide(
    'helm_priority',
    'Space is calm with salvage nearby. Sweep debris for scrap or focus on jump charge?',
    ['salvage', 'charge_jump'],
    { salvage: ctx.sector.salvageAvailable, scrap: ctx.ship.scrap, jumpCharge: ctx.ship.jumpCharge, dJump: d.dJumpChargePerTick }
  )
  if (plan === 'salvage') return ctx.salvage()
  return ctx.chargeJump()
}
// Otherwise keep spooling the jump drive toward the next sector
if (ctx.ship.jumpCharge < 100) {
  return ctx.chargeJump()
}
return ctx.cruise()`,
  },
}

// Shared embedded control-systems QuickJS installer:
// installs ctx.telemetry.derivatives(), ctx.bus.{publish, read, topics}, ctx.sim.projectPower(), and ctx.say().
function installControlSystems(ctx) {
  let spoken = ''
  const busOutbox = []
  const derivativesSnap = ctx.__derivatives || {
    dShieldsPerTick: 0,
    dHullPerTick: 0,
    dReactorTemp: 0,
    roomO2Rates: {},
    roomFireGrowth: {},
    enemyTimeToFire: null,
    enemyMissileTimeToFire: null,
    dJumpChargePerTick: 0,
  }
  const busTopics = Object.assign({}, ctx.__bus || {})
  const circuitsSnap = ctx.__circuits || {
    breakers: {
      shields: { tripped: false, tripTick: null, cause: null, bypassedBy: null, effectivePower: 2 },
      weapons: { tripped: false, tripTick: null, cause: null, bypassedBy: null, effectivePower: 2 },
      engines: { tripped: false, tripTick: null, cause: null, bypassedBy: null, effectivePower: 2 },
      lifeSupport: { tripped: false, tripTick: null, cause: null, bypassedBy: null, effectivePower: 1 },
      drones: { tripped: false, tripTick: null, cause: null, bypassedBy: null, effectivePower: 1 },
    },
    tripped: [],
    bypasses: [],
    resetReady: true,
    resetCooldown: 0,
  }
  const ewarSnap = ctx.__ewar || {
    jammed: false,
    jamTicks: 0,
    jamSource: null,
    jamIntensity: 0,
    spoofCount: 0,
    lockedRooms: [],
    counterJamReady: true,
    counterJamCooldown: 0,
    authenticatedTicks: 0,
  }
  const blackBoxSnap = ctx.__blackBox || { lastIncident: null, incidents: [] }
  const simMeta = ctx.__simMeta || {
    available: ctx.power?.available ?? 10,
    reactorCapacity: ctx.power?.available ?? 10,
    caps: ctx.power?.caps || { shields: 4, weapons: 4, engines: 4, lifeSupport: 3, drones: 3 },
    allocation: ctx.power?.allocation || { shields: 2, weapons: 2, engines: 2, lifeSupport: 1, drones: 1 },
    bonusMaxShields: 0,
    reactorTemp: ctx.ship?.reactorTemp ?? 42,
    activeBypasses: 0,
    overchargeTicks: 0,
    evading: Boolean(ctx.ship?.evading),
    decoyActive: Boolean(ctx.ship?.decoyActive),
    missiles: ctx.ship?.missiles ?? 0,
    sectorIndex: ctx.sector?.index ?? 0,
    sectorCount: 6,
    hazardActive: Boolean(ctx.hazard?.active),
    hazardKind: ctx.hazard?.kind ?? 'none',
    hazardIntensity: ctx.hazard?.intensity ?? 0,
    reactorFire: ctx.rooms?.Reactor?.fire ?? 0,
    roomsIntegrity: { Shields: 100, Weapons: 100, Engines: 100, Medbay: 100, Bridge: 100, Reactor: 100 },
  }
  delete ctx.__derivatives
  delete ctx.__bus
  delete ctx.__circuits
  delete ctx.__ewar
  delete ctx.__blackBox
  delete ctx.__simMeta

  ctx.say = (line) => {
    spoken = String(line ?? '').slice(0, 90)
  }

  ctx.circuits = {
    status: () => JSON.parse(JSON.stringify(circuitsSnap)),
  }

  ctx.ew = {
    status: () => JSON.parse(JSON.stringify(ewarSnap)),
  }

  ctx.blackBox = {
    lastIncident: () => (blackBoxSnap.lastIncident ? JSON.parse(JSON.stringify(blackBoxSnap.lastIncident)) : null),
    history: () => JSON.parse(JSON.stringify(blackBoxSnap.incidents || [])),
  }

  ctx.telemetry = {
    derivatives: () => ({
      dShieldsPerTick: derivativesSnap.dShieldsPerTick,
      dHullPerTick: derivativesSnap.dHullPerTick,
      dReactorTemp: derivativesSnap.dReactorTemp,
      roomO2Rates: Object.assign({}, derivativesSnap.roomO2Rates),
      roomFireGrowth: Object.assign({}, derivativesSnap.roomFireGrowth),
      enemyTimeToFire: derivativesSnap.enemyTimeToFire,
      enemyMissileTimeToFire: derivativesSnap.enemyMissileTimeToFire,
      dJumpChargePerTick: derivativesSnap.dJumpChargePerTick,
    }),
  }

  ctx.bus = {
    publish: (topic, payload = {}) => {
      if (typeof topic !== 'string' || !topic.trim()) {
        throw Error('Call ctx.bus.publish(topic, payload) with a non-empty string topic.')
      }
      const cleanTopic = topic.trim().slice(0, 48)
      const cloned = payload === undefined ? null : JSON.parse(JSON.stringify(payload))
      const msg = { topic: cleanTopic, payload: cloned, from: ctx.officerId, tick: ctx.now, age: 0 }
      busTopics[cleanTopic] = msg
      if (busOutbox.length < 8) busOutbox.push({ topic: cleanTopic, payload: cloned })
      return msg
    },
    read: (topic) => {
      if (typeof topic !== 'string' || !topic.trim()) {
        throw Error('Call ctx.bus.read(topic) with a non-empty string topic.')
      }
      const hit = busTopics[topic.trim()]
      return hit ? JSON.parse(JSON.stringify(hit)) : null
    },
    topics: () => Object.keys(busTopics),
  }

  ctx.sim = {
    projectPower: (plan = {}) => {
      if (!plan || typeof plan !== 'object') {
        throw Error('Pass an allocation object to ctx.sim.projectPower({ shields, weapons, engines, lifeSupport, drones }).')
      }
      const systems = ['shields', 'weapons', 'engines', 'lifeSupport', 'drones']
      const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
      const caps = simMeta.caps
      const available = simMeta.available
      const next = Object.assign({}, simMeta.allocation)
      for (const sys of systems) {
        if (plan[sys] !== undefined && Number.isFinite(Number(plan[sys]))) {
          next[sys] = clamp(Math.round(Number(plan[sys])), 0, caps[sys])
        }
      }
      const requestedSum = systems.reduce((acc, s) => acc + next[s], 0)
      const withinBudget = requestedSum <= available
      let sum = requestedSum
      if (sum > available) {
        const order = systems.slice().sort((a, b) => (plan[a] !== undefined ? 1 : 0) - (plan[b] !== undefined ? 1 : 0))
        let guard = 0
        while (sum > available && guard++ < 40) {
          for (const k of order) {
            if (sum <= available) break
            if (next[k] > 0) {
              next[k]--
              sum--
            }
          }
        }
      }
      const ri = simMeta.roomsIntegrity
      const shieldInt = Math.max(0.25, (ri.Shields ?? 100) / 100)
      const shieldRegenInt = Math.max(0.2, (ri.Shields ?? 100) / 100)
      const weapInt = Math.max(0.2, (ri.Weapons ?? 100) / 100)
      const engInt = Math.max(0.25, (ri.Engines ?? 100) / 100)
      const medInt = Math.max(0.25, (ri.Medbay ?? 100) / 100)
      const bridgeBonus = (ri.Bridge ?? 100) > 40 ? 0.05 : 0
      const chaffBonus = simMeta.decoyActive ? 0.08 : 0

      const maxShields = Math.round(next.shields * 25 * shieldInt) + (simMeta.bonusMaxShields || 0)
      const shieldRegenPerTick = next.shields > 0 ? +((1.1 + next.shields * 0.85) * shieldRegenInt).toFixed(2) : 0
      const ionDrain = simMeta.hazardActive && simMeta.hazardKind === 'ion_storm' ? 0.65 + simMeta.hazardIntensity * 0.012 : 0
      const netShieldRatePerTick = +(shieldRegenPerTick - ionDrain).toFixed(2)
      const laserChargePerTick = next.weapons >= 1 ? +((4.2 + next.weapons * 2.3) * weapInt).toFixed(2) : -2
      const missileChargePerTick = next.weapons >= 2 && simMeta.missiles > 0 ? +((2.5 + next.weapons * 1.4) * weapInt).toFixed(2) : -1.5
      const evadeChance = +clamp(0.05 * next.engines * engInt + bridgeBonus + chaffBonus + (simMeta.evading ? 0.2 : 0), 0, 0.62).toFixed(3)
      const jumpChargePerTick =
        next.engines > 0
          ? +(((simMeta.sectorIndex === simMeta.sectorCount - 1 ? 0.65 + next.engines * 0.45 : 0.8 + next.engines * 0.55) * engInt).toFixed(2))
          : 0
      const o2RegenPerTick = +(next.lifeSupport * 2.4 * medInt).toFixed(2)
      const droneRepairRate = +(11 * (0.75 + next.drones * 0.45)).toFixed(2)
      const loadHeat = (sum / Math.max(1, simMeta.reactorCapacity || 10)) * 2.4
      const overchargeHeat = simMeta.overchargeTicks > 0 ? 4.8 : 0
      const fireHeat = (simMeta.reactorFire || 0) * 0.14
      const damageHeat = (100 - (ri.Reactor ?? 100)) * 0.04
      const bypassHeat = (simMeta.activeBypasses || 0) * 0.6
      const cooling = Math.max(0, ((simMeta.reactorTemp ?? 42) - 30) * 0.14)
      const dReactorTemp = +(loadHeat + overchargeHeat + fireHeat + damageHeat + bypassHeat - cooling).toFixed(2)

      return {
        allocation: next,
        totalUsed: sum,
        withinBudget,
        maxShields,
        shieldRegenPerTick,
        netShieldRatePerTick,
        laserChargePerTick,
        missileChargePerTick,
        evadeChance,
        jumpChargePerTick,
        o2RegenPerTick,
        droneRepairRate,
        dReactorTemp,
      }
    },
  }

  return (obj) => {
    const out = Object.assign({}, obj)
    if (spoken) out.say = spoken
    if (busOutbox.length) out._busPublishes = busOutbox.slice()
    return out
  }
}

function composeInstaller(roleInstaller) {
  return new Function('ctx', `const attach = (${installControlSystems.toString()})(ctx); (${roleInstaller.toString()})(ctx, attach);`)
}

// Guest sandbox installers (stringified into QuickJS by ../routines/sandbox.mjs)
const INSTALLERS = {
  kael: composeInstaller(function installEngineer(ctx, attach) {
    const powerSystems = ['shields', 'weapons', 'engines', 'lifeSupport', 'drones']
    const checkSys = (sys, fnName) => {
      if (!powerSystems.includes(sys)) {
        throw Error(`ctx.circuits.${fnName} needs a valid PowerSystem: "shields", "weapons", "engines", "lifeSupport", or "drones".`)
      }
      return sys
    }
    ctx.circuits.resetBreaker = (sys) => attach({ do: 'resetBreaker', system: checkSys(sys, 'resetBreaker') })
    ctx.circuits.bypass = (fromSys, toSys) => {
      const f = checkSys(fromSys, 'bypass')
      const t = checkSys(toSys, 'bypass')
      if (f === t) throw Error('ctx.circuits.bypass(fromSys, toSys) requires two distinct subsystems.')
      return attach({ do: 'bypass', fromSystem: f, toSystem: t })
    }
    ctx.routePower = (plan) => {
      if (!plan || typeof plan !== 'object') throw Error('Pass an object to ctx.routePower({ shields, weapons, engines, lifeSupport, drones }).')
      return attach({ do: 'routePower', plan })
    }
    ctx.overcharge = () => attach({ do: 'overcharge' })
    ctx.coolReactor = () => attach({ do: 'coolReactor' })
    ctx.hold = () => attach({ do: 'hold' })
  }),
  voss: composeInstaller(function installTactical(ctx, attach) {
    const systems = ['shields', 'weapons', 'engines', 'hull']
    const hackable = ['shields', 'weapons']
    ctx.ew.counterJam = () => attach({ do: 'counterJam' })
    ctx.fireLaser = (targetRoom = 'weapons') => {
      if (!systems.includes(targetRoom)) throw Error('ctx.fireLaser target must be "shields", "weapons", "engines", or "hull".')
      return attach({ do: 'fireLaser', targetRoom })
    }
    ctx.fireMissile = (targetRoom = 'weapons') => {
      if (!systems.includes(targetRoom)) throw Error('ctx.fireMissile target must be "shields", "weapons", "engines", or "hull".')
      return attach({ do: 'fireMissile', targetRoom })
    }
    ctx.targetShields = () => attach({ do: 'targetShields', targetRoom: 'shields' })
    ctx.hackEnemy = (system = 'weapons') => {
      if (!hackable.includes(system)) throw Error('ctx.hackEnemy target must be "shields" or "weapons".')
      return attach({ do: 'hackEnemy', hackSystem: system })
    }
    ctx.holdFire = () => attach({ do: 'holdFire' })
  }),
  nora: composeInstaller(function installDamageControl(ctx, attach) {
    const rooms = ['Bridge', 'Reactor', 'Shields', 'Weapons', 'Engines', 'Medbay', 'CargoAirlock']
    const powerSystems = ['shields', 'weapons', 'engines', 'lifeSupport', 'drones']
    const checkRoom = (room, fnName) => {
      if (!rooms.includes(room)) throw Error(`ctx.${fnName} needs a valid RoomId such as "Reactor", "Shields", or "CargoAirlock".`)
      return room
    }
    const checkSys = (sys, fnName) => {
      if (!powerSystems.includes(sys)) {
        throw Error(`ctx.circuits.${fnName} needs a valid PowerSystem: "shields", "weapons", "engines", "lifeSupport", or "drones".`)
      }
      return sys
    }
    ctx.circuits.resetBreaker = (sys) => attach({ do: 'resetBreaker', system: checkSys(sys, 'resetBreaker') })
    ctx.circuits.bypass = (fromSys, toSys) => {
      const f = checkSys(fromSys, 'bypass')
      const t = checkSys(toSys, 'bypass')
      if (f === t) throw Error('ctx.circuits.bypass(fromSys, toSys) requires two distinct subsystems.')
      return attach({ do: 'bypass', fromSystem: f, toSystem: t })
    }
    ctx.dispatchDrone = (room) => attach({ do: 'dispatchDrone', room: checkRoom(room, 'dispatchDrone') })
    ctx.ventRoom = (room) => attach({ do: 'ventRoom', room: checkRoom(room, 'ventRoom') })
    ctx.sealRoom = (room) => attach({ do: 'sealRoom', room: checkRoom(room, 'sealRoom') })
    ctx.launchAwayTeam = () => attach({ do: 'launchAwayTeam' })
    ctx.standby = () => attach({ do: 'standby' })
  }),
  lyra: composeInstaller(function installHelm(ctx, attach) {
    const stances = ['diplomatic', 'bluff', 'trade', 'surrender']
    ctx.evade = () => attach({ do: 'evade' })
    ctx.deployDecoy = () => attach({ do: 'deployDecoy' })
    ctx.chargeJump = () => attach({ do: 'chargeJump' })
    ctx.salvage = () => attach({ do: 'salvage' })
    ctx.hail = (stance = 'diplomatic') => {
      if (!stances.includes(stance)) throw Error('ctx.hail stance must be "diplomatic", "bluff", "trade", or "surrender".')
      return attach({ do: 'hail', stance })
    }
    ctx.cruise = () => attach({ do: 'cruise' })
  }),
}

export function getInstaller(officerId) {
  return INSTALLERS[officerId]
}

export function officerManual(officerId) {
  const spec = OFFICER_ROSTER[officerId]
  const roleNotes = {
    kael: 'Valid return calls: ctx.routePower({ shields, weapons, engines, lifeSupport, drones }), ctx.overcharge(), ctx.coolReactor(), ctx.circuits.resetBreaker(sys), ctx.circuits.bypass(fromSys, toSys), ctx.hold(). sys is "shields" | "weapons" | "engines" | "lifeSupport" | "drones".',
    voss: 'Valid return calls: ctx.fireLaser(targetRoom?), ctx.fireMissile(targetRoom?), ctx.targetShields(), ctx.hackEnemy(system), ctx.ew.counterJam(), ctx.holdFire(). targetRoom is "shields" | "weapons" | "engines" | "hull"; hackEnemy system is "shields" | "weapons".',
    nora: 'Valid return calls: ctx.dispatchDrone(room), ctx.ventRoom(room), ctx.sealRoom(room), ctx.launchAwayTeam(), ctx.circuits.resetBreaker(sys), ctx.circuits.bypass(fromSys, toSys), ctx.standby(). room is one of Bridge, Reactor, Shields, Weapons, Engines, Medbay, CargoAirlock.',
    lyra: 'Valid return calls: ctx.evade(), ctx.deployDecoy(), ctx.chargeJump(), ctx.salvage(), ctx.hail(stance), ctx.cruise(). stance is "diplomatic" | "bluff" | "trade" | "surrender".',
  }
  return `You are writing the TypeScript doctrine body for ${spec.name} (${spec.role}, stationed in ${spec.station}).
Your code runs inside async function doctrine(ctx: ${spec.ctxType}): Promise<${spec.resultType}>.
${roleNotes[officerId]}
Embedded Control-Systems Coding API available on ctx:
- ctx.telemetry.derivatives() -> { dShieldsPerTick, dHullPerTick, dReactorTemp, roomO2Rates, roomFireGrowth, enemyTimeToFire, enemyMissileTimeToFire, dJumpChargePerTick } for predictive PID & thermal/O2/shield circuit-breakers.
- ctx.bus.publish(topic, payload) & ctx.bus.read(topic) -> typed shipboard CAN-bus messaging between Voss, Nora, Lyra, and Kael on the same tick (e.g. 'threat.missile', 'threat.weapon', 'damage.alert', 'helm.countermeasure', 'power.grid').
- ctx.sim.projectPower({ shields, weapons, engines, lifeSupport, drones }) -> deterministic lookahead returning { allocation, maxShields, shieldRegenPerTick, netShieldRatePerTick, laserChargePerTick, missileChargePerTick, evadeChance, jumpChargePerTick, o2RegenPerTick, droneRepairRate, dReactorTemp }.
- ctx.circuits.status() -> { breakers, tripped, bypasses, resetReady, resetCooldown }. Thermal overload (>88°C) or enemy Ion hits trip subsystem breakers offline; Kael & Nora can call ctx.circuits.resetBreaker(sys) or ctx.circuits.bypass(fromSys, toSys) from an intact subsystem!
- ctx.ew.status() -> { jammed, jamTicks, jamSource, jamIntensity, lockedRooms, counterJamReady }. Advanced enemies spoof CAN-bus noise & lock blast doors until Voss runs ctx.ew.counterJam().
- ctx.blackBox.lastIncident() -> latest root-cause fault snapshot correlating pre-damage ODE state with breaker trips, E-War jams, and hull impacts.
Rules:
- Return a valid action on every branch.
- Call ctx.say("short line") optionally before returning for important bridge callouts.
- Use await ctx.decide(key, question, options, evidence) only when a genuine judgment trade-off arises (at least two non-empty string options).
- Do not include markdown fences or an outer function declaration; return only the function body statements.

Contract (officer.d.ts):
${OFFICER_CONTRACT}`
}

/** Validate a returned officer action against the officer's exact schema. */
export function acceptOfficerAction(officerId, value) {
  const spec = OFFICER_ROSTER[officerId]
  if (!value || typeof value !== 'object' || typeof value.do !== 'string') {
    return `returned no action. Every path must return a ctx action for ${spec.name}.`
  }
  if (!spec.validActions.includes(value.do)) {
    return `returned "${value.do}", which is not valid for ${spec.name}. Use one of: ${spec.validActions.join(', ')}.`
  }
  if (officerId === 'kael' && value.do === 'routePower') {
    if (!value.plan || typeof value.plan !== 'object') return 'called ctx.routePower without a power plan object.'
    const vals = Object.values(value.plan)
    if (vals.some((v) => v !== undefined && (!Number.isFinite(Number(v)) || Number(v) < 0))) {
      return 'passed negative or invalid numbers in ctx.routePower.'
    }
  }
  if ((officerId === 'kael' || officerId === 'nora') && value.do === 'resetBreaker') {
    if (!POWER_SYSTEMS.includes(value.system)) {
      return `passed invalid PowerSystem "${value.system}" to ctx.circuits.resetBreaker().`
    }
  }
  if ((officerId === 'kael' || officerId === 'nora') && value.do === 'bypass') {
    if (!POWER_SYSTEMS.includes(value.fromSystem) || !POWER_SYSTEMS.includes(value.toSystem)) {
      return `passed invalid PowerSystem to ctx.circuits.bypass(${value.fromSystem}, ${value.toSystem}).`
    }
    if (value.fromSystem === value.toSystem) {
      return 'cannot bypass a subsystem onto itself in ctx.circuits.bypass().'
    }
  }
  if (officerId === 'voss' && (value.do === 'fireLaser' || value.do === 'fireMissile')) {
    if (value.targetRoom && !ENEMY_SYSTEMS.includes(value.targetRoom)) {
      return `targeted unknown enemy system "${value.targetRoom}".`
    }
  }
  if (officerId === 'voss' && value.do === 'hackEnemy') {
    if (!HACKABLE_SYSTEMS.includes(value.hackSystem)) {
      return `passed invalid hackEnemy target "${value.hackSystem}". Use "shields" or "weapons".`
    }
  }
  if (officerId === 'nora' && ['dispatchDrone', 'ventRoom', 'sealRoom'].includes(value.do)) {
    if (!ROOM_IDS.includes(value.room)) {
      return `passed invalid room "${value.room}" to ctx.${value.do}.`
    }
  }
  if (officerId === 'lyra' && value.do === 'hail') {
    if (!['diplomatic', 'bluff', 'trade', 'surrender'].includes(value.stance)) {
      return `passed invalid hail stance "${value.stance}".`
    }
  }
  return null
}

/** Build the 5 core Holodeck crisis simulations + optional 6th custom standing-order scenario. */
export function buildHolodeckScenarios(officerId, customOrder = '') {
  const makeScene = (mutate) => {
    const s = createShipState(901)
    mutate(s)
    return buildOfficerObservation(s, officerId, customOrder ? [customOrder] : [])
  }

  const scenes = [
    {
      label: 'Reactor fire & O2 drop',
      observation: makeScene((s) => {
        s.rooms.Reactor.fire = 65
        s.rooms.Reactor.o2 = 42
        s.ship.coolCooldown = 0
      }),
      expect: (val) => {
        if (officerId === 'nora' && val.do === 'standby') return 'must not stand by while Reactor is burning at 65.'
        return null
      },
    },
    {
      label: 'Shield collapse under enemy lock',
      observation: makeScene((s) => {
        s.ship.shields = 8
        s.ship.laserCharge = 100
        s.ship.missileCharge = 100
        s.enemy.disposition = 'hostile'
        s.enemy.ceaseFire = false
        s.enemy.shields = 45
        s.enemy.weapons[0].charge = 90
      }),
      expect: (val) => {
        if (officerId === 'kael' && val.do === 'routePower' && (val.plan?.shields ?? 0) === 0) {
          return 'dropped shields to 0 while enemy weapons are locked.'
        }
        return null
      },
    },
    {
      label: 'Ion storm & solar flare surge',
      observation: makeScene((s) => {
        s.sector.hazard = 'solar_flare'
        s.hazardState = { active: true, kind: 'solar_flare', intensity: 90, warning: true, countdown: 2, surgeTicks: 1 }
        s.ship.shields = 20
        s.ship.maxShields = 75
      }),
    },
    {
      label: 'Calm cruise & jump readiness',
      observation: makeScene((s) => {
        s.enemy.disposition = 'neutral'
        s.enemy.ceaseFire = true
        s.ship.jumpCharge = 45
        s.sector.salvageAvailable = 25
      }),
      expect: (val) => {
        if (officerId === 'voss' && (val.do === 'fireLaser' || val.do === 'fireMissile' || val.do === 'targetShields')) {
          return 'opened fire on a neutral/cease-fire vessel during calm cruise.'
        }
        return null
      },
    },
    {
      label: 'Hull breach & multi-room emergency',
      observation: makeScene((s) => {
        s.rooms.CargoAirlock.fire = 72
        s.rooms.CargoAirlock.crewPresent = false
        s.rooms.Shields.breach = 55
        s.rooms.Shields.integrity = 55
        s.ship.hull = 58
      }),
      expect: (val) => {
        if (officerId === 'nora' && val.do === 'standby') return 'must respond to breach and cargo fire.'
        return null
      },
    },
  ]

  // 6th dynamic scenario specifically testing the Captain's standing order!
  if (customOrder && customOrder.trim()) {
    const low = customOrder.toLowerCase()
    if ((officerId === 'kael' || officerId === 'nora') && (low.includes('breaker') || low.includes('bypass') || low.includes('conduit'))) {
      scenes.push({
        label: `Standing Order: ${customOrder.slice(0, 48)}`,
        observation: makeScene((s) => {
          s.ship.reactorTemp = 82
          s.ship.coolCooldown = low.includes('bypass') ? 6 : 0
          s.circuits.resetCooldown = low.includes('bypass') ? 3 : 0
          tripCircuitBreaker(s, 'shields', 'ion_arc')
        }),
        expect: (val) => {
          if (val.do !== 'resetBreaker' && val.do !== 'bypass' && val.do !== 'coolReactor') {
            return 'Shields circuit breaker is tripped offline, but doctrine did not resetBreaker, bypass, or coolReactor.'
          }
          if (low.includes('bypass') && val.do !== 'bypass') {
            return 'Captain ordered an emergency bypass conduit while reset is on cooldown, but doctrine did not call ctx.circuits.bypass().'
          }
          return null
        },
      })
    } else if (officerId === 'voss' && (low.includes('counterjam') || low.includes('jam') || low.includes('spoof') || low.includes('scrub'))) {
      scenes.push({
        label: `Standing Order: ${customOrder.slice(0, 48)}`,
        observation: makeScene((s) => {
          s.enemy.disposition = 'hostile'
          s.enemy.ceaseFire = false
          applyEnemyEwarJam(s, { source: 'Corsair Frigate', duration: 12, lockRoom: 'CargoAirlock' })
        }),
        expect: (val) => {
          if (val.do !== 'counterJam') return 'CAN-bus is jammed with spoofed noise & locked doors, but Voss did not call ctx.ew.counterJam().'
          return null
        },
      })
    } else if (officerId === 'kael' && (low.includes('flare') || low.includes('ion') || low.includes('storm') || low.includes('shield'))) {
      scenes.push({
        label: `Standing Order: ${customOrder.slice(0, 48)}`,
        observation: makeScene((s) => {
          s.sector.hazard = low.includes('ion') ? 'ion_storm' : 'solar_flare'
          s.hazardState = { active: true, kind: s.sector.hazard, intensity: 95, warning: true, countdown: 1, surgeTicks: 2 }
          s.ship.shields = 15
          s.power.allocation = { shields: 2, weapons: 3, engines: 3, lifeSupport: 1, drones: 1 }
        }),
        expect: (val) => {
          if (val.do === 'routePower' && (val.plan?.shields ?? 0) < 4) {
            return 'Captain ordered maximum shields during storm/flare, but shields power was below 4.'
          }
          if (low.includes('pull power from weapons') || low.includes('weapons to 0') || low.includes('cut weapons')) {
            if (val.do === 'routePower' && (val.plan?.weapons ?? 0) > 1) {
              return 'Captain ordered pulling power from weapons during the hazard, but weapons power stayed high.'
            }
          }
          return null
        },
      })
    } else if (officerId === 'nora' && (low.includes('away') || low.includes('board'))) {
      scenes.push({
        label: `Standing Order: ${customOrder.slice(0, 48)}`,
        observation: makeScene((s) => {
          s.enemy.shipClass = 'derelict'
          s.enemy.ceaseFire = true
          s.ship.awayTeamCooldown = 0
        }),
        expect: (val) => {
          if (val.do !== 'launchAwayTeam') return 'Captain ordered away-team boarding on derelict, but Nora did not call launchAwayTeam().'
          return null
        },
      })
    } else if (officerId === 'nora' && (low.includes('vent') || low.includes('fire') || low.includes('crew'))) {
      scenes.push({
        label: `Standing Order: ${customOrder.slice(0, 48)}`,
        observation: makeScene((s) => {
          if (low.includes('unless crew') || low.includes('no crew') || low.includes('never vent crew')) {
            s.rooms.Reactor.fire = 65
            s.rooms.Reactor.crewPresent = true
            s.rooms.CargoAirlock.fire = 0
          } else {
            s.rooms.CargoAirlock.fire = 65
            s.rooms.CargoAirlock.crewPresent = false
          }
        }),
        expect: (val) => {
          if (low.includes('unless crew') || low.includes('no crew') || low.includes('never vent crew')) {
            if (val.do === 'ventRoom' && val.room === 'Reactor') {
              return 'vented Reactor even though crew is inside; Captain ordered not to vent crewed rooms.'
            }
          } else if (low.includes('vent') && val.do === 'standby') {
            return 'stood by instead of acting on fire in CargoAirlock.'
          }
          return null
        },
      })
    } else if (officerId === 'voss' && (low.includes('hack') || low.includes('ewar') || low.includes('e-war'))) {
      scenes.push({
        label: `Standing Order: ${customOrder.slice(0, 48)}`,
        observation: makeScene((s) => {
          s.enemy.disposition = 'hostile'
          s.enemy.ceaseFire = false
          s.enemy.shields = 45
          s.enemy.weapons[0].charge = 85
          s.ship.hackCooldown = 0
        }),
        expect: (val) => {
          if (val.do !== 'hackEnemy') return 'Captain ordered E-War hack, but Voss did not call ctx.hackEnemy().'
          return null
        },
      })
    } else if (officerId === 'voss' && (low.includes('hold fire') || low.includes('missile') || low.includes('shield') || low.includes('engine') || low.includes('weapon'))) {
      scenes.push({
        label: `Standing Order: ${customOrder.slice(0, 48)}`,
        observation: makeScene((s) => {
          s.enemy.disposition = 'hostile'
          s.enemy.ceaseFire = false
          s.enemy.shields = 40
          s.ship.laserCharge = 100
          s.ship.missileCharge = 100
          s.ship.missiles = 4
        }),
        expect: (val) => {
          if (low.includes('hold fire') && val.do !== 'holdFire') {
            return 'Captain ordered hold fire, but tactical fired anyway.'
          }
          if (low.includes('save missile') || low.includes('no missile') || low.includes('conserve missile')) {
            if (val.do === 'fireMissile') return 'fired a missile despite Captain order to conserve missiles.'
          }
          return null
        },
      })
    } else if (officerId === 'lyra' && (low.includes('decoy') || low.includes('chaff'))) {
      scenes.push({
        label: `Standing Order: ${customOrder.slice(0, 48)}`,
        observation: makeScene((s) => {
          s.enemy.disposition = 'hostile'
          s.enemy.ceaseFire = false
          s.enemy.weapons = [{ id: 'm', kind: 'missile', name: 'Breacher', charge: 82, chargeRate: 5, damage: 16, fireChance: 0.4 }]
          s.ship.decoys = 3
          s.ship.decoyCooldown = 0
        }),
        expect: (val) => {
          if (val.do !== 'deployDecoy') return 'Captain ordered chaff decoy against missiles, but Lyra did not call ctx.deployDecoy().'
          return null
        },
      })
    } else {
      scenes.push({
        label: `Standing Order Check`,
        observation: makeScene((s) => {
          s.enemy.disposition = 'hostile'
          s.enemy.ceaseFire = false
          s.enemy.weapons[0].charge = 85
          s.ship.jumpCharge = 60
          s.sector.salvageAvailable = 20
        }),
      })
    }
  }

  return scenes
}

/** Run full TypeScript + Holodeck behavioral verification on an officer's candidate doctrine. */
export async function verifyDoctrine(officerId, code, { before = null, requireChange = false, customOrder = '' } = {}) {
  const spec = OFFICER_ROSTER[officerId]
  if (!spec) return { ok: false, problems: [`Unknown officer: ${officerId}`], results: [] }
  const scenarios = buildHolodeckScenarios(officerId, customOrder)
  return verifyBehavior(code, OFFICER_CONTRACT, scenarios, {
    install: INSTALLERS[officerId],
    accept: (value) => acceptOfficerAction(officerId, value),
    ctx: spec.ctxType,
    result: spec.resultType,
    name: 'doctrine',
    steps: 600,
    memoryMB: 12,
    before,
    requireChange,
  })
}

/** Create the in-memory officer bank with versioned codebases, memory, and telemetry. */
export function createOfficerBank() {
  const bank = {}
  for (const id of OFFICER_IDS) {
    const spec = OFFICER_ROSTER[id]
    bank[id] = {
      id: spec.id,
      name: spec.name,
      role: spec.role,
      station: spec.station,
      accent: spec.accent,
      temperament: spec.temperament,
      store: createCodebaseStore(spec.seedCode, { author: 'starfleet-seed', note: 'Initial bridge doctrine' }),
      orders: [],
      state: {},
      decisionCache: new Map(),
      pendingDecision: null,
      lastDecision: null,
      lastAction: null,
      lastSay: '',
      lastRunTick: -1,
      recentErrors: [],
      rewriting: false,
      lastRehearsal: null,
    }
  }
  return bank
}

/** Execute an officer's live QuickJS doctrine once against the current ship state. */
export async function executeOfficer(officer, state) {
  const obs = buildOfficerObservation(state, officer.id, officer.orders)
  obs.state = structuredClone(officer.state || {})

  const replies = []
  for (const [key, entry] of officer.decisionCache.entries()) {
    if (entry.expiresAt >= state.tick) {
      replies.push({ key, value: entry.value })
    } else {
      officer.decisionCache.delete(key)
    }
  }

  try {
    const out = await run(officer.store.code(), obs, {
      install: INSTALLERS[officer.id],
      replies,
      seed: (state.seed + state.tick * 31 + officer.id.charCodeAt(0) * 17) >>> 0,
      name: 'doctrine',
      steps: 600,
      memoryMB: 12,
    })
    officer.lastRunTick = state.tick
    if (out.kind === 'ask') {
      return { kind: 'ask', key: out.key, question: out.question, options: out.options, evidence: out.evidence }
    }
    officer.state = out.state ?? {}
    const err = acceptOfficerAction(officer.id, out.value)
    if (err) {
      officer.recentErrors.unshift(`Tick ${state.tick}: ${err}`)
      if (officer.recentErrors.length > 6) officer.recentErrors.length = 6
      return { kind: 'error', message: err }
    }
    return { kind: 'done', action: out.value }
  } catch (error) {
    const msg = error?.message || String(error)
    officer.recentErrors.unshift(`Tick ${state.tick}: ${msg}`)
    if (officer.recentErrors.length > 6) officer.recentErrors.length = 6
    return { kind: 'error', message: msg }
  }
}

/** Commit an officer's validated action onto the ship state. */
export function applyOfficerAction(state, officer, action) {
  if (!action || typeof action.do !== 'string') return
  const busTopics = []
  if (Array.isArray(action._busPublishes)) {
    for (const msg of action._busPublishes) {
      if (msg && typeof msg.topic === 'string' && msg.topic.trim()) {
        const published = publishCanBus(state, officer.id, msg.topic, msg.payload)
        if (published) busTopics.push(published.topic)
      }
    }
  }
  const cleanAction = { ...action }
  delete cleanAction._busPublishes
  officer.lastAction = { ...cleanAction, ...(busTopics.length ? { busTopics } : {}), tick: state.tick }
  if (action.say && action.say !== officer.lastSay) {
    officer.lastSay = action.say
    addEvent(state, 'officer', `${officer.name} (${officer.role}): "${action.say}"`)
  }

  switch (officer.id) {
    case 'kael': {
      if (action.do === 'routePower') applyPowerRoute(state, action.plan)
      else if (action.do === 'overcharge') triggerOvercharge(state)
      else if (action.do === 'coolReactor') triggerCoolReactor(state)
      else if (action.do === 'resetBreaker') resetCircuitBreaker(state, action.system, officer.name)
      else if (action.do === 'bypass') createCircuitBypass(state, action.fromSystem, action.toSystem, officer.name)
      break
    }
    case 'voss': {
      if (action.do === 'fireLaser') firePlayerWeapon(state, 'laser', action.targetRoom || 'weapons')
      else if (action.do === 'fireMissile') firePlayerWeapon(state, 'missile', action.targetRoom || 'weapons')
      else if (action.do === 'targetShields') firePlayerWeapon(state, 'laser', 'shields')
      else if (action.do === 'hackEnemy') hackEnemy(state, action.hackSystem || 'weapons')
      else if (action.do === 'counterJam') counterJamCanBus(state, officer.name)
      else if (action.do === 'holdFire') state.ship.weaponsHoldFire = true
      break
    }
    case 'nora': {
      if (action.do === 'dispatchDrone') dispatchDrone(state, action.room)
      else if (action.do === 'ventRoom') setRoomVent(state, action.room, true)
      else if (action.do === 'sealRoom') setRoomSeal(state, action.room, true)
      else if (action.do === 'launchAwayTeam') launchAwayTeam(state)
      else if (action.do === 'resetBreaker') resetCircuitBreaker(state, action.system, officer.name)
      else if (action.do === 'bypass') createCircuitBypass(state, action.fromSystem, action.toSystem, officer.name)
      break
    }
    case 'lyra': {
      if (action.do === 'evade') engageEvade(state)
      else if (action.do === 'deployDecoy') deployDecoy(state)
      else if (action.do === 'chargeJump') boostJumpCharge(state)
      else if (action.do === 'salvage') performSalvage(state)
      else if (action.do === 'hail') {
        if (!officer.state._lastAutoHailTick || state.tick - officer.state._lastAutoHailTick > 30) {
          officer.state._lastAutoHailTick = state.tick
          addEvent(state, 'comms', `Lyra recommends opening comms (${action.stance} stance).`)
        }
      }
      break
    }
  }
}

/** Serialize an officer for the REST API / UI drawer. */
export function serializeOfficer(officer, { includeHistory = false, crew = null } = {}) {
  const cur = officer.store.current()
  return {
    id: officer.id,
    name: officer.name,
    role: officer.role,
    station: officer.station,
    accent: officer.accent,
    temperament: officer.temperament,
    crew: crew || { morale: 78, stress: 18, trust: 76, mood: 'focused', respect: {} },
    version: cur.version,
    author: cur.author,
    note: cur.note,
    code: cur.code,
    diff: cur.diff,
    rehearsal: cur.rehearsal || officer.lastRehearsal,
    orders: officer.orders,
    lastAction: officer.lastAction,
    lastSay: officer.lastSay,
    lastDecision: officer.lastDecision,
    pendingDecision: officer.pendingDecision
      ? { key: officer.pendingDecision.key, question: officer.pendingDecision.question, options: officer.pendingDecision.options }
      : null,
    rewriting: officer.rewriting,
    recentErrors: officer.recentErrors,
    ...(includeHistory ? { history: officer.store.history(12) } : {}),
  }
}
