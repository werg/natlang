// Auto-generated strict TypeScript contract for engine family: colony-frontier (Colony Frontier)
// Inspected 12 world(s) and 9 simulated tick(s).

/** Legal worker specialist roles for `ctx.delegate(role, ...)` in `colony-frontier`. */
type WorkerRole = 'foreman' | 'defense_ai' | 'surveyor';

/**
 * Legal action types for `ctx.act(type, params)` in `colony-frontier`:
 * - `build_habitat`: params(target)
 * - `build_reactor`: params(target)
 * - `build_turret`: params(target)
 * - `mine`: params(actorId, item, target)
 * - `raid`: params(amount, target)
 * - `shield_storm`: params(target)
 * - `survey`: params(actorId, target)
 * - `trade_offer`: params(amount, item, meta, target; meta: { acceptOfferId, want, wantAmount })
 * - `train_drone`: params(item, target)
 * - `message`: params(message, meta, target; meta: { kind })
 */
type ActionType = 'build_habitat' | 'build_reactor' | 'build_turret' | 'mine' | 'raid' | 'shield_storm' | 'survey' | 'trade_offer' | 'train_drone' | 'message';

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

/** Exact resource keys for `colony-frontier` (no index signature: typos are compile-time errors). */
interface EngineResources {
  biomass: number;
  crystal: number;
  energy: number;
  heat: number;
  oxygen: number;
  relics: number;
  titanium: number;
}

interface EngineNode {
  adjacentToOwned: boolean;
  enemyDrones?: number;
  explored: boolean;
  friendlyDrones?: number;
  hazardLevel?: number;
  id: string;
  lastSeenTick?: number;
  name: string;
  neighbors: string[];
  owner?: string | null;
  relics?: number;
  stale?: boolean;
  structures?: { habitats: number; reactors: number; shieldTicks: number; turrets: number };
  terrain: string;
  veins?: { biomass: number; crystal: number; geothermal: number; titanium: number };
  visible: boolean;
  wildlife?: { species: string; strength: number };
  x: number;
  y: number;
  zone: string;
}

interface EngineUnit {
  hp: number;
  id: string;
  maxHp: number;
  role: string;
  sectorId: string;
}

interface EngineVisibleEnemy {
  combatDrones?: number;
  factionId: string;
  habitats?: number;
  hp?: number;
  id?: string;
  kind: string;
  reactors?: number;
  relics?: number;
  role?: string;
  sectorId: string;
  totalDrones?: number;
  turrets?: number;
}

interface EngineVisibleAlly {
  [k: string]: any;
}

interface EngineEvent {
  agendaId?: string;
  amount?: number;
  bonusPoints?: number;
  captured?: boolean;
  droneId?: string;
  etaTicks?: number;
  factionId?: string;
  item?: string;
  kind?: string;
  label?: string;
  loot?: { crystal: number; titanium: number };
  lootBiomass?: number;
  newlyDiscovered?: boolean;
  public: boolean;
  remainingWildlife?: number;
  role?: string;
  sectorId?: string;
  targetFactionId?: string;
  tick: number;
  type: string;
}

interface EngineExtra {
  alive: boolean;
  brownout: boolean;
  charter: string;
  charterLabel: string;
  colonyName: string;
  gridSolver: { busTopology: Array<{ marginalReactorGain: number; netBusFlow: number; owned: boolean; oxygenDelta: number; powerDraw: number; powerGen: number; sectorId: string; shieldTicksRemaining: number; stormImpactForecast: any[]; thermalLoad: number; veinDepletionRate: any; zone: string; [k: string]: any }>; capacityBudget: { droneSlotsLeft: number; energyHeadroom2Tick: number; habitatCost: { biomass: number; titanium: number; [k: string]: any }; habitatPopHeadroom: number; reactorCost: { crystal: number; titanium: number; [k: string]: any }; shieldColonyCost: { crystal: number; energy: number; [k: string]: any }; turretCost: { crystal: number; titanium: number; [k: string]: any }; [k: string]: any }; netPowerFlow: number; oxygenDelta: { bioBurn: number; currentOxygen: number; hypoxiaThreshold: number; netOxygenDelta: number; o2Prod: number; o2Use: number; [k: string]: any }; powerDraw: number; powerGen: number; stormImpactForecast: Array<{ affectedZone: string; brownoutRisk: boolean; exposedRatio: number; oxygenDeficitRisk: boolean; projectedEnergy: number; projectedHeat: number; projectedHeatDrop: number; projectedOxygen: number; projectedOxygenDrop: number; stormActive: boolean; thermalDeficitRisk: boolean; tickOffset: number; unshieldedSectors: number; weatherStatus: string; [k: string]: any }>; thermalLoad: { ambientCool: number; currentHeat: number; freezeThreshold: number; heatGen: number; netThermalDelta: number; [k: string]: any }; veinDepletionRate: { biomassPerMine: number; crystalPerMine: number; sectorRates: Record<string, any>; titaniumPerMine: number; [k: string]: any }; [k: string]: any };
  habitatCap: number;
  homeSectorId: string;
  incomingTrades: any[];
  maxDrones: number;
  morale: number;
  moraleEffectiveness: number;
  moraleTier: string;
  netPower: number;
  outgoingTrades: any[];
  population: number;
  powerGen: number;
  powerUse: number;
  rivals: Array<{ alive: boolean; charter: string; factionId: string; name: string; [k: string]: any }>;
  secretAgenda: { bonusPoints: number; completed: boolean; completedTick: number | null; description: string; id: string; progress: number; target: number; title: string; [k: string]: any };
  stats: { brownoutTicks: number; freezeTicks: number; hypoxiaTicks: number; minedTotal: number; raidsLost: number; raidsWon: number; sectorsSurveyed: number; stormsShielded: number; stormsSurvived: number; synergyCombos: number; tradesCompleted: number; wildlifeCleared: number; [k: string]: any };
  weather: { affectedZone: string; etaTicks: number; kind: string; label: string; remainingTicks: number; severity: number; status: string; [k: string]: any };
  worldEvent: any;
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
