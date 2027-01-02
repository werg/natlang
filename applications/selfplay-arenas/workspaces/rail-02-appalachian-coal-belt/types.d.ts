// Auto-generated strict TypeScript contract for engine family: rail-barons (Rail Barons)
// Inspected 12 world(s) and 9 simulated tick(s).

/** Legal worker specialist roles for `ctx.delegate(role, ...)` in `rail-barons`. */
type WorkerRole = 'dispatcher' | 'surveyor' | 'negotiator' | 'union_liaison';

/**
 * Legal action types for `ctx.act(type, params)` in `rail-barons`:
 * - `bid_freight`: params(target)
 * - `bid_right`: params(amount)
 * - `dispatch_train`: params(actorId, target, to)
 * - `lay_track`
 * - `lease_track`: params(amount, meta; meta: { mode })
 * - `negotiate_union`: params(meta; meta: { mode })
 * - `survey_grade`
 * - `undercut_rate`: params(meta, target; meta: { mode })
 * - `upgrade_signal`
 * - `message`: params(message, meta, target; meta: { kind })
 */
type ActionType = 'bid_freight' | 'bid_right' | 'dispatch_train' | 'lay_track' | 'lease_track' | 'negotiate_union' | 'survey_grade' | 'undercut_rate' | 'upgrade_signal' | 'message';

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

/** Exact resource keys for `rail-barons` (no index signature: typos are compile-time errors). */
interface EngineResources {
  builtTracks: number;
  cash: number;
  coal: number;
  controlledDepots: number;
  escrowedCash: number;
  steel: number;
  strikeTicks: number;
  unionMorale: number;
  wageRate: number;
}

interface EngineNode {
  coast: string;
  col: number;
  demand: string;
  depotOwner: string | null;
  freightYield: number;
  id: string;
  inVision: boolean;
  kind: string;
  name: string;
  neighbors: string[];
  passengerDemand: number;
  supply: string;
  weather: string;
  x: number;
  y: number;
}

interface EngineUnit {
  acted: boolean;
  cargo: { coal: number; grain: number; mail: number; steel: number };
  cargoCap: number;
  cargoUsed: number;
  condition: number;
  delayedTicks: number;
  deliveries: number;
  id: string;
  maxCondition: number;
  nodeId: string;
  revenueEarned: number;
  trainClass: string;
}

interface EngineVisibleEnemy {
  cargo: { coal: number; grain: number; mail: number; steel: number } | null;
  cargoManifestHidden: boolean;
  cargoUsed: number | null;
  condition: number;
  factionId: string;
  id: string;
  nodeId: string;
  trainClass: string;
}

interface EngineVisibleAlly {
  [k: string]: any;
}

interface EngineEvent {
  bidderCount?: number;
  bonus?: number;
  buyoutPrice?: number;
  cashCost?: number;
  charterId?: string;
  charterTitle?: string;
  commodity?: string;
  congested?: boolean;
  contractId?: string;
  deliveredTons?: number;
  destId?: string;
  edgeId?: string;
  factionId?: string;
  fee?: number;
  freightEarned?: number;
  grade?: number;
  hops?: number;
  hubId?: string;
  lotId?: string;
  nodeId?: string;
  ownerId?: string;
  paxEarned?: number;
  payout?: number;
  previousOwner?: string;
  public: boolean;
  quantity?: number;
  signalLevel?: number;
  signalName?: string;
  steelUsed?: number;
  terrain?: string;
  tick: number;
  to?: string;
  trainClass?: string;
  trainId?: string;
  trueCost?: number;
  trueSteel?: number;
  type: string;
  untilTick?: number;
  winnerId?: string;
  winningBid?: number;
}

interface EngineExtra {
  auctions: Array<{ bidderCount: number; closesAtTick: number; edgeId: string; lotId: string; myBid: number | null; reservePrice: number; [k: string]: any }>;
  completedPublicMilestones: Array<{ factionId: string; milestone: string; tick: number; [k: string]: any }>;
  corridors: Array<Record<string, string | number | boolean | number[] | null>>;
  freightContracts: Array<{ bidFee: number; commodity: string; deadlineTick: number; delivered: number; destId: string; id: string; mine: boolean; originId: string; payout: number; penalty: number; quantity: number; status: string; [k: string]: any }>;
  leaseMinFee: number;
  myCharters: Array<{ bonus: number; completed: boolean; description: string; id: string; progress: number; title: string; [k: string]: any }>;
  myCoastToCoast: boolean;
  railOps: { auctionShadowPrice: Record<string, { bidderCount: number; closesInTicks: number; edgeId: string; intrinsicValue: number; lotId: string; maxProfitableBid: number; netSurplus: number; recommendedBid: number; reservePrice: number; shadeFactor: number; [k: string]: any }>; congestionMatrix: Record<string, { capacity: number; currentLoad: number; delayCurve: any[]; edgeId: string; fareBonus: number; headroom: number; jamProof: boolean; signalLevel: number; trackOwner: string; upgradeRoi: number; washoutTicks: number; [k: string]: any }>; corridorRoi: Record<string, { a: string; annualizedRevenue: number; b: string; built: boolean; connectsFrontier: boolean; edgeId: string; estCapex: number; irr: number; paybackTicks: number; surveyValue: number; surveyed: boolean; [k: string]: any }>; topExpansionIds: string[]; [k: string]: any };
  rivals: Array<{ builtTracks: number; controlledDepots: number; id: string; intelLeaked: boolean; myRateWarActive: boolean; name: string; onStrike: boolean; personality: string; rateWarAgainstMe: boolean; signalTotal: number; [k: string]: any }>;
  signalCosts: { "1": { cash: number; steel: number; [k: string]: any }; "2": { cash: number; steel: number; [k: string]: any }; "3": { cash: number; steel: number; [k: string]: any }; [k: string]: any };
  surveyCost: number;
  weatherSeason: string;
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
