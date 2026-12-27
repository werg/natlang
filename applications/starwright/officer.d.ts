// TypeScript contract for Starwright: ISV Meridian autonomous officer doctrines.
// Every officer's doctrine runs in the native V8 TypeScript runtime against this exact contract.

type OfficerId = 'kael' | 'voss' | 'nora' | 'lyra'
type RoomId = 'Bridge' | 'Reactor' | 'Shields' | 'Weapons' | 'Engines' | 'Medbay' | 'CargoAirlock'
type PowerSystem = 'shields' | 'weapons' | 'engines' | 'lifeSupport' | 'drones'
type EnemySystem = 'shields' | 'weapons' | 'engines' | 'hull'
type HackableSystem = 'shields' | 'weapons'
type HailStance = 'diplomatic' | 'bluff' | 'trade' | 'surrender'
type HazardKind = 'none' | 'ion_storm' | 'asteroids' | 'solar_flare' | 'hypergate_surge' | (string & {})
type DispositionKind = 'friendly' | 'neutral' | 'cautious' | 'hostile' | (string & {})
type SectorArchetype =
  | 'trade_outpost'
  | 'ion_nebula'
  | 'derelict_hulk'
  | 'pirate_ambush'
  | 'ancient_anomaly'
  | 'distress_beacon'
  | 'hypergate_dreadnought'
  | (string & {})

interface RoomSnapshot {
  readonly id: RoomId
  readonly integrity: number
  readonly o2: number
  readonly fire: number
  readonly breach: number
  readonly vented: boolean
  readonly sealed: boolean
  readonly doorLocked: boolean
  readonly crewPresent: boolean
}

interface PowerPlan {
  shields?: number
  weapons?: number
  engines?: number
  lifeSupport?: number
  drones?: number
}

interface TelemetryDerivatives {
  readonly dShieldsPerTick: number
  readonly dHullPerTick: number
  readonly dReactorTemp: number
  readonly roomO2Rates: Record<RoomId, number>
  readonly roomFireGrowth: Record<RoomId, number>
  readonly enemyTimeToFire: number | null
  readonly enemyMissileTimeToFire: number | null
  readonly dJumpChargePerTick: number
}

interface CanBusPayload {
  incomingMissileEta?: number | null
  eta?: number | null
  spoofed?: boolean
  authenticated?: boolean
  room?: RoomId
  system?: PowerSystem
  status?: string
  [key: string]: unknown
}

interface OfficerState {
  lastStandingOrder?: string
  [key: string]: unknown
}

interface CanBusMessage {
  readonly topic: string
  readonly payload: CanBusPayload
  readonly from: OfficerId | 'bridge' | 'ewar_spoof'
  readonly tick: number
  readonly age: number
  readonly spoofed?: boolean
}

interface BreakerState {
  readonly tripped: boolean
  readonly tripTick: number | null
  readonly cause: string | null
  readonly bypassedBy: PowerSystem | null
  readonly effectivePower: number
}

interface BypassLink {
  readonly from: PowerSystem
  readonly to: PowerSystem
  readonly sinceTick: number
  readonly ttl: number
  readonly efficiency: number
}

interface CircuitsStatus {
  readonly breakers: Record<PowerSystem, BreakerState>
  readonly tripped: readonly PowerSystem[]
  readonly bypasses: readonly BypassLink[]
  readonly resetReady: boolean
  readonly resetCooldown: number
}

interface EwarStatus {
  readonly jammed: boolean
  readonly jamTicks: number
  readonly jamSource: string | null
  readonly jamIntensity: number
  readonly spoofCount: number
  readonly lockedRooms: readonly RoomId[]
  readonly counterJamReady: boolean
  readonly counterJamCooldown: number
  readonly authenticatedTicks: number
}

interface BlackBoxSnapshot {
  readonly tick: number
  readonly hull: number
  readonly shields: number
  readonly maxShields: number
  readonly reactorTemp: number
  readonly dShieldsPerTick: number
  readonly dHullPerTick: number
  readonly dReactorTemp: number
  readonly trippedBreakers: readonly PowerSystem[]
  readonly activeBypasses: readonly string[]
  readonly ewarJammed: boolean
  readonly lockedRooms: readonly RoomId[]
  readonly allocation: Record<PowerSystem, number>
}

interface BlackBoxIncident {
  readonly id: number
  readonly tick: number
  readonly kind: 'breaker_trip' | 'hull_impact' | 'ewar_jam' | 'thermal_runaway' | 'fire_spread' | (string & {})
  readonly summary: string
  readonly cause: string
  readonly system: PowerSystem | null
  readonly room: RoomId | null
  readonly damage: number
  readonly reactorTemp: number
  readonly preSnapshot: BlackBoxSnapshot | null
}

interface PowerProjection {
  readonly allocation: {
    readonly shields: number
    readonly weapons: number
    readonly engines: number
    readonly lifeSupport: number
    readonly drones: number
  }
  readonly totalUsed: number
  readonly withinBudget: boolean
  readonly maxShields: number
  readonly shieldRegenPerTick: number
  readonly netShieldRatePerTick: number
  readonly laserChargePerTick: number
  readonly missileChargePerTick: number
  readonly evadeChance: number
  readonly jumpChargePerTick: number
  readonly o2RegenPerTick: number
  readonly droneRepairRate: number
  readonly dReactorTemp: number
}

interface BaseOfficerCtx {
  readonly now: number
  readonly officerId: OfficerId
  readonly crew: {
    readonly morale: number
    readonly stress: number
    readonly trust: number
    readonly mood: string
  }
  readonly sector: {
    readonly index: number
    readonly nodeId: string
    readonly name: string
    readonly archetype: SectorArchetype
    readonly hazard: HazardKind
    readonly salvageAvailable: number
  }
  readonly hazard: {
    readonly kind: HazardKind
    readonly active: boolean
    readonly intensity: number
    readonly warning: boolean
    readonly countdown: number
  }
  readonly ship: {
    readonly hull: number
    readonly maxHull: number
    readonly shields: number
    readonly maxShields: number
    readonly reactorTemp: number
    readonly scrap: number
    readonly fuel: number
    readonly missiles: number
    readonly decoys: number
    readonly decoyActive: boolean
    readonly decoyReady: boolean
    readonly hackReady: boolean
    readonly awayTeamActive: boolean
    readonly awayTeamReady: boolean
    readonly jumpCharge: number
    readonly evading: boolean
    readonly laserReady: boolean
    readonly missileReady: boolean
    readonly laserCharge: number
    readonly missileCharge: number
    readonly overchargeReady: boolean
    readonly coolReady: boolean
    readonly redAlert: boolean
  }
  readonly power: {
    readonly available: number
    readonly caps: {
      readonly shields: number
      readonly weapons: number
      readonly engines: number
      readonly lifeSupport: number
      readonly drones: number
    }
    readonly allocation: {
      readonly shields: number
      readonly weapons: number
      readonly engines: number
      readonly lifeSupport: number
      readonly drones: number
    }
  }
  readonly rooms: Record<RoomId, RoomSnapshot>
  readonly roomList: readonly RoomSnapshot[]
  readonly enemy: {
    readonly alive: boolean
    readonly name: string
    readonly vessel: string
    readonly shipClass: string
    readonly disposition: DispositionKind
    readonly ceaseFire: boolean
    readonly hostile: boolean
    readonly hull: number
    readonly maxHull: number
    readonly shields: number
    readonly maxShields: number
    readonly weaponImminent: boolean
    readonly missileImminent: boolean
    readonly maxWeaponCharge: number
    readonly hackedSystem: HackableSystem | null
    readonly hackTicks: number
    readonly boardable: boolean
  } | null
  readonly orders: readonly string[]
  readonly telemetry: {
    derivatives(): TelemetryDerivatives
  }
  readonly bus: {
    publish(topic: string, payload: unknown): CanBusMessage
    read(topic: string): CanBusMessage | null
    topics(): string[]
  }
  readonly sim: {
    projectPower(allocation: PowerPlan): PowerProjection
  }
  readonly circuits: {
    status(): CircuitsStatus
  }
  readonly ew: {
    status(): EwarStatus
  }
  readonly blackBox: {
    lastIncident(): BlackBoxIncident | null
    history(): readonly BlackBoxIncident[]
  }
  state: OfficerState
  say(line: string): void
  decide<T extends string = string>(key: string, question: string, options: readonly T[], evidence?: unknown): Promise<T>
}

type EngineerAction =
  | { do: 'routePower'; plan: PowerPlan; say?: string }
  | { do: 'overcharge'; say?: string }
  | { do: 'coolReactor'; say?: string }
  | { do: 'resetBreaker'; system: PowerSystem; say?: string }
  | { do: 'bypass'; fromSystem: PowerSystem; toSystem: PowerSystem; say?: string }
  | { do: 'hold'; say?: string }

type TacticalAction =
  | { do: 'fireLaser'; targetRoom?: EnemySystem; say?: string }
  | { do: 'fireMissile'; targetRoom?: EnemySystem; say?: string }
  | { do: 'targetShields'; say?: string }
  | { do: 'hackEnemy'; hackSystem: HackableSystem; say?: string }
  | { do: 'counterJam'; say?: string }
  | { do: 'holdFire'; say?: string }

type DamageControlAction =
  | { do: 'dispatchDrone'; room: RoomId; say?: string }
  | { do: 'ventRoom'; room: RoomId; say?: string }
  | { do: 'sealRoom'; room: RoomId; say?: string }
  | { do: 'launchAwayTeam'; say?: string }
  | { do: 'resetBreaker'; system: PowerSystem; say?: string }
  | { do: 'bypass'; fromSystem: PowerSystem; toSystem: PowerSystem; say?: string }
  | { do: 'standby'; say?: string }

type HelmAction =
  | { do: 'evade'; say?: string }
  | { do: 'deployDecoy'; say?: string }
  | { do: 'chargeJump'; say?: string }
  | { do: 'salvage'; say?: string }
  | { do: 'hail'; stance: HailStance; say?: string }
  | { do: 'cruise'; say?: string }

interface EngineerCtx extends BaseOfficerCtx {
  readonly circuits: {
    status(): CircuitsStatus
    resetBreaker(sys: PowerSystem): EngineerAction
    bypass(fromSys: PowerSystem, toSys: PowerSystem): EngineerAction
  }
  routePower(plan: PowerPlan): EngineerAction
  overcharge(): EngineerAction
  coolReactor(): EngineerAction
  hold(): EngineerAction
}

interface TacticalCtx extends BaseOfficerCtx {
  readonly ew: {
    status(): EwarStatus
    counterJam(): TacticalAction
  }
  fireLaser(targetRoom?: EnemySystem): TacticalAction
  fireMissile(targetRoom?: EnemySystem): TacticalAction
  targetShields(): TacticalAction
  hackEnemy(system: HackableSystem): TacticalAction
  holdFire(): TacticalAction
}

interface DamageControlCtx extends BaseOfficerCtx {
  readonly circuits: {
    status(): CircuitsStatus
    resetBreaker(sys: PowerSystem): DamageControlAction
    bypass(fromSys: PowerSystem, toSys: PowerSystem): DamageControlAction
  }
  dispatchDrone(room: RoomId): DamageControlAction
  ventRoom(room: RoomId): DamageControlAction
  sealRoom(room: RoomId): DamageControlAction
  launchAwayTeam(): DamageControlAction
  standby(): DamageControlAction
}

interface HelmCtx extends BaseOfficerCtx {
  evade(): HelmAction
  deployDecoy(): HelmAction
  chargeJump(): HelmAction
  salvage(): HelmAction
  hail(stance: HailStance): HelmAction
  cruise(): HelmAction
}
