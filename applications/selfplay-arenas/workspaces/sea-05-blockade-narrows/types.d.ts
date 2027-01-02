// Auto-generated strict TypeScript contract for engine family: maritime-archipelago (Maritime Archipelago)
// Inspected 12 world(s) and 9 simulated tick(s).

/** Legal worker specialist roles for `ctx.delegate(role, ...)` in `maritime-archipelago`. */
type WorkerRole = 'navigator' | 'gunner' | 'quartermaster';

/**
 * Legal action types for `ctx.act(type, params)` in `maritime-archipelago`:
 * - `blockade`: params(actorId, target)
 * - `board_ship`: params(actorId, target)
 * - `broadside`: params(actorId, target)
 * - `chart_search`: params(actorId)
 * - `commission_ship`: params(item, meta, target; meta: { shipClass })
 * - `issue_marque`: params(target)
 * - `repair_port`: params(actorId)
 * - `sail`: params(actorId, target, to)
 * - `trade_port`: params(actorId, amount, item, meta; meta: { mode })
 * - `message`: params(message, meta, target; meta: { kind })
 */
type ActionType = 'blockade' | 'board_ship' | 'broadside' | 'chart_search' | 'commission_ship' | 'issue_marque' | 'repair_port' | 'sail' | 'trade_port' | 'message';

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

/** Exact resource keys for `maritime-archipelago` (no index signature: typos are compile-time errors). */
interface EngineResources {
  gold: number;
  relicsSecured: number;
  timber: number;
  tradeRevenue: number;
}

interface EngineNode {
  blockadedBy: any;
  demand: string | null;
  fortification: number;
  id: string;
  kind: string;
  market: { rum: { buyPrice: number; sellPrice: number; stock: number | null }; silk: { buyPrice: number; sellPrice: number; stock: number | null }; spice: { buyPrice: number; sellPrice: number; stock: number | null }; timber: { buyPrice: number; sellPrice: number; stock: number | null } } | null;
  myLoyalty: number;
  name: string;
  neighbors: string[];
  owner: string | null;
  ownerLoyalty: number;
  reefRisk: number;
  relicHint: boolean;
  searched: boolean;
  shipyard: boolean;
  specialty: string | null;
  spotted: boolean;
  weather: string;
  x: number;
  y: number;
}

interface EngineUnit {
  blockading: any;
  cannons: number;
  cargo: { rum: number; silk: number; spice: number; timber: number };
  cargoCap: number;
  cargoUsed: number;
  crew: number;
  hp: number;
  id: string;
  maxCrew: number;
  maxHp: number;
  moveLeft: number;
  nodeId: string;
  relicsCount: number;
  shipClass: string;
  tackingTo: any;
}

interface EngineVisibleEnemy {
  blockading: any;
  cannons: number;
  carryingRelic: boolean;
  crew: number;
  factionId: string;
  hp: number;
  id: string;
  maxHp: number;
  nodeId: string;
  shipClass: string;
  tackingTo: any;
}

interface EngineVisibleAlly {
  [k: string]: any;
}

interface EngineEvent {
  bonusPoints?: number;
  boughtCost?: number;
  bounty?: number;
  captured?: boolean;
  combo?: string;
  damage?: number;
  detail?: string;
  expiresTick?: number;
  factionId: string;
  from?: string;
  gold?: number;
  label?: string;
  loyaltyGain?: number;
  nodeId?: string;
  plunderGold?: number;
  public?: boolean;
  relicName?: string;
  relicsStolen?: number;
  retaliation?: number;
  shipClass?: string;
  shipId?: string;
  soldGold?: number;
  sunk?: boolean;
  targetFactionId?: string;
  targetShipId?: string;
  tick: number;
  to?: string;
  type: string;
  value?: number;
  via?: string;
  windCost?: number;
}

interface EngineExtra {
  activeMarques: Array<{ expiresTick: number; target: string; [k: string]: any }>;
  api: { navigation: { polarTable: { frigate: any; galleon: any; schooner: any; sloop: any; [k: string]: any }; portSpreads: { matrix: any; topPairs: any[]; [k: string]: any }; reefRiskCurves: { frigate: any; galleon: any; schooner: any; sloop: any; [k: string]: any }; windVector: { dx: number; dy: number; headingRad: number; id: string; knots: number; nextShiftTick: number; speed: number; [k: string]: any }; zones: Record<string, any>; [k: string]: any }; paradigm: string; version: string; [k: string]: any };
  breakdown: { agenda: number; fleet: number; ports: number; reputation: number; synergy: number; trade: number; treasure: number; [k: string]: any };
  homePortId: string;
  knownRelicNodes: any[];
  maxFleetSize: number;
  navigation: { polarTable: { frigate: { cargoCap: number; curve: any[]; shipClass: string; speed: number; weatherCostAdd: any; [k: string]: any }; galleon: { cargoCap: number; curve: any[]; shipClass: string; speed: number; weatherCostAdd: any; [k: string]: any }; schooner: { cargoCap: number; curve: any[]; shipClass: string; speed: number; weatherCostAdd: any; [k: string]: any }; sloop: { cargoCap: number; curve: any[]; shipClass: string; speed: number; weatherCostAdd: any; [k: string]: any }; [k: string]: any }; portSpreads: { matrix: Record<string, any>; topPairs: any[]; [k: string]: any }; reefRiskCurves: { frigate: { byZoneKind: any; expectedDamageOnHit: number; monsoonDamage: number; reefArmor: number; scrapeProbPerUnitRisk: number; shipClass: string; [k: string]: any }; galleon: { byZoneKind: any; expectedDamageOnHit: number; monsoonDamage: number; reefArmor: number; scrapeProbPerUnitRisk: number; shipClass: string; [k: string]: any }; schooner: { byZoneKind: any; expectedDamageOnHit: number; monsoonDamage: number; reefArmor: number; scrapeProbPerUnitRisk: number; shipClass: string; [k: string]: any }; sloop: { byZoneKind: any; expectedDamageOnHit: number; monsoonDamage: number; reefArmor: number; scrapeProbPerUnitRisk: number; shipClass: string; [k: string]: any }; [k: string]: any }; windVector: { dx: number; dy: number; headingRad: number; id: string; knots: number; nextShiftTick: number; speed: number; [k: string]: any }; zones: Record<string, { blockadedBy: any; demand: string | null; id: string; kind: string; name: string; neighbors: string[]; owner: string | null; reefRisk: number; specialty: string | null; weather: string; x: number; y: number; [k: string]: any }>; [k: string]: any };
  nextWindShiftTick: number;
  recentSynergies: Array<{ bonusPoints: number; combo: string; label: string; tick: number; [k: string]: any }>;
  reputation: number;
  reputationStanding: string;
  rivals: Array<{ hasMarqueAgainstMe: boolean; hasMyMarque: boolean; id: string; name: string; portsControlled: number; reputation: number; reputationStanding: string; [k: string]: any }>;
  secretAgenda: { bonus: number; completed: boolean; description: string; id: string; progress: number; reward: number; target: number; title: string; [k: string]: any };
  shipCosts: { frigate: { gold: number; timber: number; [k: string]: any }; galleon: { gold: number; timber: number; [k: string]: any }; schooner: { gold: number; timber: number; [k: string]: any }; sloop: { gold: number; timber: number; [k: string]: any }; [k: string]: any };
  synergiesTriggered: number;
  windDir: string;
  windVec: { dx: number; dy: number; [k: string]: any };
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
