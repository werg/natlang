// Auto-generated strict TypeScript contract for engine family: fleet-armada (Fleet Armada: Orbital Logistics, Stealth & Electronic Warfare)
// Inspected 12 world(s) and 9 simulated tick(s).

/** Legal worker specialist roles for `ctx.delegate(role, ...)` in `fleet-armada`. */
type WorkerRole = 'tactical_ops' | 'ew_officer' | 'logistics';

/**
 * Legal action types for `ctx.act(type, params)` in `fleet-armada`:
 * - `build_ship`: params(actorId, item, target, to)
 * - `engage`: params(target)
 * - `escort`: params(target)
 * - `jam`: params(target)
 * - `jump`: params(target, to)
 * - `ping_radar`: params(target)
 * - `refuel`: params(amount, target)
 * - `repair`
 * - `stealth`: params(meta; meta: { enable })
 * - `upgrade_fleet`: params(actorId, item, meta, target; meta: { upgrade })
 * - `message`: params(message, meta, target; meta: { kind })
 */
type ActionType = 'build_ship' | 'engage' | 'escort' | 'jam' | 'jump' | 'ping_radar' | 'refuel' | 'repair' | 'stealth' | 'upgrade_fleet' | 'message';

interface ActionProposal {
  type: ActionType;
  actorId?: string;
  target?: string;
  to?: string;
  from?: string;
  x?: number;
  y?: number;
  amount?: number;
  item?: string;
  message?: string;
  meta?: Record<string, any>;
  [k: string]: any;
}

interface DelegationChoice {
  option: string;
  confidence: number;
  rationale?: string;
}

/** Exact resource keys for `fleet-armada` (no index signature: typos are compile-time errors). */
interface EngineResources {
  alloys: number;
  fuel: number;
  intel: number;
}

interface EngineNode {
  buildCooldown: number | null;
  fuelReserve: number | null;
  id: string;
  isConvoyDest: boolean;
  isConvoyOrigin: boolean;
  jammedStrength: number;
  name: string;
  neighbors: string[];
  ownShipCount: number;
  owner: string | null;
  sensed: boolean;
  strategicValue: number;
  type: string;
  visibleEnemyCount: number;
  x: number;
  y: number;
}

interface EngineUnit {
  adrift: boolean;
  cargoFuel: number;
  cargoOriginSector: string | null;
  emission: number;
  escortTargetId: string | null;
  firepower: number;
  fuel: number;
  hp: number;
  id: string;
  jamming: string | null;
  jumpFuel: number;
  maxCargoFuel: number;
  maxFuel: number;
  maxHp: number;
  name: string;
  pinging: boolean;
  pointDefense: number;
  sectorId: string;
  sensorRange: number;
  shipClass: string;
  silent: boolean;
  torpedoSalvo: number;
}

interface EngineVisibleEnemy {
  factionId: string;
  fuelStatus: string;
  hasCargo: boolean;
  hp: number;
  id: string;
  jamming: boolean;
  maxHp: number;
  pinging: boolean;
  revealedByPing: boolean;
  sectorId: string;
  shipClass: string;
  silent: boolean;
}

interface EngineVisibleAlly {
  factionId: string;
  hp: number;
  id: string;
  maxHp: number;
  sectorId: string;
  shipClass: string;
  silent: boolean;
}

interface EngineEvent {
  actorId?: string;
  attackerId?: string;
  coneSectors?: string[];
  deliveredFuel?: number;
  escorted?: boolean;
  factionId: string;
  from?: string;
  fuelUsed?: number;
  interdictedCargo?: boolean;
  revealedCount?: number;
  sectorId?: string;
  shipClass?: string;
  shipId?: string;
  source?: string;
  strength?: number;
  summary?: string;
  targetFactionId?: string | null;
  targetId?: string;
  tick: number;
  type: string;
  visibility?: string;
  vp?: number;
}

interface EngineExtra {
  activeCrisis: any;
  activeJammers: any[];
  coalitionAllies: string[];
  fleetUpgradeCosts: { advanced_sensors: { alloys: number; intel: number; [k: string]: any }; efficient_drives: { alloys: number; intel: number; [k: string]: any }; overcharged_torpedoes: { alloys: number; intel: number; [k: string]: any }; reinforced_hulls: { alloys: number; intel: number; [k: string]: any }; [k: string]: any };
  fleetUpgrades: { advanced_sensors: number; efficient_drives: number; overcharged_torpedoes: number; reinforced_hulls: number; [k: string]: any };
  incomingTorpedoes: any[];
  otherFactions: string[];
  secretObjective: { bonusPoints: number; completed: boolean; description: string; id: string; progress: number; target: number; title: string; [k: string]: any };
  sensorSuite: { fleetFuelSummary: { avgReturnMargin: number; criticalShips: any[]; strandedShips: any[]; [k: string]: any }; fuelReachability: Record<string, Record<string, any>>; salvoInterceptProb: Array<Record<string, string | number | boolean>>; snrTable: Record<string, { activePingClearsJam: boolean; activePinged: boolean; blindedByEmp: boolean; canPassivelyDetectCruiser: boolean; canPassivelyDetectSilentCorvette: boolean; effectiveNoise: number; effectiveSignal: number; jammingNoise: number; nebulaAttenuation: number; pingRecommended: boolean; rawSignal: number; relayCounterJam: number; sectorId: string; sectorType: string; snrDb: number; snrLinear: number; [k: string]: any }>; targetSalvoSummary: Record<string, { combinedExpectedDamage: number; coordinatedSalvoPower: number; maxSingleHitProb: number; pdInterceptCapacity: number; pdSaturationThreshold: number; penetratingShips: number; sectorId: string; targetId: string; [k: string]: any }>; [k: string]: any };
  shipCosts: { carrier: { alloys: number; fuel: number; [k: string]: any }; cruiser: { alloys: number; fuel: number; [k: string]: any }; frigate: { alloys: number; fuel: number; [k: string]: any }; stealth_corvette: { alloys: number; fuel: number; [k: string]: any }; tanker: { alloys: number; fuel: number; [k: string]: any }; [k: string]: any };
  trust: Record<string, { coalitionIntelBonus: boolean; grudgeCombatBonus: number; score: number; stance: string; theyTrustUs: number; [k: string]: any }>;
}

interface MailboxMessage {
  from: string;
  text: string;
  tick: number;
  kind?: string;
  [k: string]: any;
}

/** Preserves strict property checking through defensive `obj || {}` guards under strictNullChecks:false. */
type DeepPartial<T> = 0 extends (1 & T)
  ? T
  : T extends (...args: any[]) => any
    ? T
    : T extends ReadonlyArray<infer U>
      ? Array<DeepPartial<U>>
      : T extends object
        ? { [K in keyof T]?: DeepPartial<T[K]> }
        : T;

interface SharedDoctrineLib {
  phase(tick: number, maxTicks: number): 'early' | 'mid' | 'late';
  phase(ctx: FactionCtx): 'early' | 'mid' | 'late';
  trackFog(ctx?: FactionCtx, ...args: any[]): Record<string, any>;
  rankTargets<T = any>(items: T[], scorer?: (item: T, index: number) => number, limit?: number): T[];
  profileRivals(ctx?: FactionCtx, ...args: any[]): Record<string, any>;
  safeAct(ctxOrType: any, ...args: any[]): any;
  compactEvidence(obj?: Record<string, any> | null, ...args: any[]): Record<string, any>;
  chooseDiverseAction(candidates: string[], state?: Record<string, any>, ...args: any[]): string;
  shortestPath(graph: Record<string, Array<string | { to: string; weight?: number }> | Record<string, number>>, start: string, goal?: string): { distance: number; path: string[]; distMap: Record<string, number> };
  bayesianUpdate(prior: Record<string, number>, likelihoods: Record<string, number>): Record<string, number>;
  solveKnapsack<T extends { id?: string; weight: number; value: number }>(items: T[], capacity: number): { value: number; weight: number; selected: T[] };
  solveIntercept2D(pos: { x: number; y: number }, targetPos: { x: number; y: number }, targetVel: { vx: number; vy: number }, maxSpeed: number, maxTime?: number): { interceptX: number; interceptY: number; time: number; dirX: number; dirY: number };
  minimaxSelect<M, S>(moves: M[], applyMove: (move: M) => S, evalState: (state: S) => number, oppMoves?: (state: S) => S[]): { move: M | null; score: number };
  [k: string]: any;
}

interface FactionCtx {
  tick: number;
  maxTicks: number;
  worldId: string;
  family: string;
  factionId: string;
  personality: string;
  objective: string;
  resources: DeepPartial<EngineResources>;
  units: Array<DeepPartial<EngineUnit>>;
  nodes: Array<DeepPartial<EngineNode>>;
  visibleEnemies: Array<DeepPartial<EngineVisibleEnemy>>;
  visibleAllies: Array<DeepPartial<EngineVisibleAlly>>;
  mailbox: MailboxMessage[];
  events: Array<DeepPartial<EngineEvent>>;
  score: number;
  directives: Record<string, string>;
  extra: DeepPartial<EngineExtra>;
  state: Record<string, any>;
  teamNotes: Record<string, any>;
  note(key: string, value: any): void;
  lib: SharedDoctrineLib;
  act<T extends string>(type: T & ([T] extends [ActionType] ? unknown : [string] extends [T] ? unknown : ActionType), params?: Omit<ActionProposal, 'type'>): ActionProposal;
  send(toFactionId: string, text: string, kind?: string): ActionProposal;
  delegate(role: WorkerRole, question: string, options: string[], evidence?: Record<string, any> | null): Promise<string>;
}
