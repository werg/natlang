// Auto-generated strict TypeScript contract for engine family: guild-markets (Guild Markets)
// Inspected 12 world(s) and 9 simulated tick(s).

/** Legal worker specialist roles for `ctx.delegate(role, ...)` in `guild-markets`. */
type WorkerRole = 'trader' | 'caravan_master' | 'broker';

/**
 * Legal action types for `ctx.act(type, params)` in `guild-markets`:
 * - `bribe_tariff`: params(meta, target; meta: { intelOnly })
 * - `build_warehouse`: params(target)
 * - `buy`: params(actorId, amount, item, meta, target; meta: { smuggle, toWarehouse })
 * - `buy_intel`: params(target)
 * - `dispatch_caravan`: params(actorId, amount, item, meta, target, to; meta: { load, smuggle, unload })
 * - `embargo`: params(from, item, meta, target; meta: { city })
 * - `hire_escort`: params(actorId, amount)
 * - `post_contract`: params(amount, item, meta, target; meta: { contractId, deadlineTicks })
 * - `sell`: params(actorId, amount, item, meta, target; meta: { smuggle })
 * - `spread_rumor`: params(amount, item, meta, target; meta: { direction })
 * - `upgrade_guild`: params(item, meta, target; meta: { upgrade })
 * - `message`: params(message, meta, target; meta: { kind })
 */
type ActionType = 'bribe_tariff' | 'build_warehouse' | 'buy' | 'buy_intel' | 'dispatch_caravan' | 'embargo' | 'hire_escort' | 'post_contract' | 'sell' | 'spread_rumor' | 'upgrade_guild' | 'message';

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

/** Exact resource keys for `guild-markets` (no index signature: typos are compile-time errors). */
interface EngineResources {
  caravanCount: number;
  cash: number;
  contractsCompleted: number;
  heat: number;
  inventoryValue: number;
  monopolyCount: number;
  netWorth: number;
  reputation: number;
  warehouseCount: number;
  warehouseValue: number;
}

interface EngineNode {
  baseTariff: number;
  bribeActive: boolean;
  buyPrices: { alchemy?: number; glass: number; grain: number; iron: number; relics?: number; silk: number; spice?: number; timber: number };
  consumes: string[];
  effectiveTariff: number;
  embargoed: boolean;
  guardLevel: number;
  hasWarehouse: boolean;
  id: string;
  intelFreshness: number;
  name: string;
  neighbors: Array<{ banditRisk: number; distance: number; smugglerPath: boolean; to: string; weatherBlocked: boolean; weatherZone: string }>;
  observed: boolean;
  prices: { alchemy?: number; glass: number; grain: number; iron: number; relics?: number; silk: number; spice?: number; timber: number };
  produces: string[];
  quoteTick: number;
  region: string;
  sellPrices: { alchemy?: number; glass: number; grain: number; iron: number; relics?: number; silk: number; spice?: number; timber: number };
  stock: { alchemy?: number; glass: number; grain: number; iron: number; relics?: number; silk: number; spice?: number; timber: number };
  storedCargo: { spice?: number };
  storedUsed: number;
  warehouseCapacity: number;
  warehouseLevel: number;
  x: number;
  y: number;
}

interface EngineUnit {
  capacity: number;
  cargo: Record<string, number>;
  cargoUsed: number;
  city: string;
  destination: string | null;
  escortStrength: number;
  eta: number;
  id: string;
  smuggling: boolean;
  status: string;
}

interface EngineVisibleEnemy {
  factionId: string;
  name: string;
  personality: string;
  reputation: number;
  spottedCaravans: Array<{ city: string; escortStrength: number; id: string }>;
  spottedWarehouses: string[];
}

interface EngineVisibleAlly {
  expiresTick: number;
  factionId: string;
  name: string;
  personality: string;
}

interface EngineEvent {
  a?: string;
  added?: number;
  amount?: number;
  b?: string;
  caravanId?: string;
  caught?: boolean;
  cityId?: string;
  contractId?: string;
  cost?: number;
  deadlineTick?: number;
  direction?: string;
  escortStrength?: number;
  eta?: number;
  expiresTick?: number;
  factionId?: string;
  fine?: number;
  from?: string;
  item?: string;
  payout?: number;
  proceeds?: number;
  seized?: number;
  smuggle?: boolean;
  stolen?: number;
  tick: number;
  to?: string;
  type: string;
  zone?: string;
}

interface EngineExtra {
  activeCrisis: any;
  activeMarketEvent: any;
  commodities: Array<{ basePrice: number; id: string; name: string; targetBase: number; volatility: number; [k: string]: any }>;
  contracts: Array<{ amount: number; bond: number; cityId: string; createdTick: number; deadlineTick: number; holderId: string | null; id: string; item: string; kind: string; payout: number; status: string; strikePrice: number; [k: string]: any }>;
  embargoes: any[];
  guildUpgradeCosts: { armed_guards: number; broker_network: number; fast_wagons: number; shadow_ledgers: number; [k: string]: any };
  guildUpgrades: { armed_guards: number; broker_network: number; fast_wagons: number; shadow_ledgers: number; [k: string]: any };
  monopolized: string[];
  orderBook: { bestSpread: Record<string, string | number | boolean>; contractImpliedYield: Array<Record<string, string | number | boolean>>; observedSpreadMatrix: Array<Record<string, string | number | boolean>>; priceVelocity: { alchemy?: { avgSlope: number; byCity: any; item: string; observedCitiesWithHistory: number; pctSlope: number; samples: number; trend: string; [k: string]: any }; glass: { avgSlope: number; byCity: any; item: string; observedCitiesWithHistory: number; pctSlope: number; samples: number; trend: string; [k: string]: any }; grain: { avgSlope: number; byCity: any; item: string; observedCitiesWithHistory: number; pctSlope: number; samples: number; trend: string; [k: string]: any }; iron: { avgSlope: number; byCity: any; item: string; observedCitiesWithHistory: number; pctSlope: number; samples: number; trend: string; [k: string]: any }; relics?: { avgSlope: number; byCity: any; item: string; observedCitiesWithHistory: number; pctSlope: number; samples: number; trend: string; [k: string]: any }; silk: { avgSlope: number; byCity: any; item: string; observedCitiesWithHistory: number; pctSlope: number; samples: number; trend: string; [k: string]: any }; spice?: { avgSlope: number; byCity: any; item: string; observedCitiesWithHistory: number; pctSlope: number; samples: number; trend: string; [k: string]: any }; timber: { avgSlope: number; byCity: any; item: string; observedCitiesWithHistory: number; pctSlope: number; samples: number; trend: string; [k: string]: any }; [k: string]: any }; spreadMatrix: Array<Record<string, string | number | boolean>>; [k: string]: any };
  routes: Array<{ banditRisk: number; distance: number; from: string; id: string; smugglerPath: boolean; to: string; weatherBlocked: boolean; weatherZone: string; [k: string]: any }>;
  rumors: Array<{ cityId: string; direction: string; expiresTick: number; item: string; [k: string]: any }>;
  scoringWeights: { contracts: number; monopoly: number; netWorth: number; [k: string]: any };
  secretObjective: { bonusPoints: number; completed: boolean; description: string; id: string; progress: number; target: number; title: string; [k: string]: any };
  trust: Record<string, { activeDividend: number; grudgeEmbargoDiscount: boolean; score: number; stance: string; theyTrustUs: number; [k: string]: any }>;
  volumeTraded: { alchemy?: number; glass: number; grain: number; iron: number; relics?: number; silk: number; spice?: number; timber: number; [k: string]: any };
  weatherBlockades: Array<{ expiresTick: number; zone: string; [k: string]: any }>;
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
