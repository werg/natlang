// Auto-generated strict TypeScript contract for engine family: nomad-steppe (Nomad Steppe)
// Inspected 12 world(s) and 9 simulated tick(s).

/** Legal worker specialist roles for `ctx.delegate(role, ...)` in `nomad-steppe`. */
type WorkerRole = 'outrider' | 'herdmaster' | 'khan_envoy' | 'raider_captain';

/**
 * Legal action types for `ctx.act(type, params)` in `nomad-steppe`:
 * - `feint_ambush`: params(target, to)
 * - `graze_herd`
 * - `migrate_camp`: params(amount, meta, target, to; meta: { splitTumen })
 * - `raid_tribute`: params(target, to)
 * - `scout_horizon`: params(target, to)
 * - `shelter_dzud`: params(meta; meta: { unshelter })
 * - `swear_oath`: params(target)
 * - `trade_silk`: params(amount, item, meta, target; meta: { mode })
 * - `vote_kurultai`: params(amount, target)
 * - `message`: params(message, meta, target; meta: { kind })
 */
type ActionType = 'feint_ambush' | 'graze_herd' | 'migrate_camp' | 'raid_tribute' | 'scout_horizon' | 'shelter_dzud' | 'swear_oath' | 'trade_silk' | 'vote_kurultai' | 'message';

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

/** Exact resource keys for `nomad-steppe` (no index signature: typos are compile-time errors). */
interface EngineResources {
  herd: number;
  honor: number;
  provisions: number;
  regions: number;
  riders: number;
  silk: number;
}

interface EngineNode {
  caravanWealth: number;
  controller: string | null;
  droughtIntensity: number;
  dzudIntensity: number;
  id: string;
  isKurultaiSite: boolean;
  maxCaravanWealth: number;
  maxPasture: number;
  maxWater: number;
  name: string;
  neighbors: string[];
  occupied: boolean;
  overgrazedTicks: number;
  pasture: number;
  regenRate: number;
  scouted: boolean;
  shelter: number;
  terrain: string;
  water: number;
}

interface EngineUnit {
  feintReady: boolean;
  herd: number;
  id: string;
  kind: string;
  morale: number;
  mountRatio: number;
  neighbors: string[];
  regionId: string;
  riders: number;
  scouts: number;
  sheltered: boolean;
  terrain: string;
}

interface EngineVisibleEnemy {
  bloodOathAlly: boolean;
  clanType: string;
  factionId: string;
  feintReady: boolean;
  herd: number;
  id: string;
  inMyRegion: boolean;
  kind: string;
  oathbreaker: boolean;
  personality: string;
  regionId: string;
  riders: number;
  sheltered: boolean;
  terrain: string;
}

interface EngineVisibleAlly {
  bloodOathAlly: boolean;
  clanType: string;
  factionId: string;
  feintReady: boolean;
  herd: number;
  id: string;
  inMyRegion: boolean;
  kind: string;
  oathbreaker: boolean;
  personality: string;
  regionId: string;
  riders: number;
  sheltered: boolean;
  terrain: string;
}

interface EngineEvent {
  kind: string;
  regionId: string | null;
  text: string;
  tick: number;
}

interface EngineExtra {
  activeBloodOaths: string[];
  activeScoutRegions: string[];
  bannerHolder: any;
  clanType: string;
  knownClans: Array<{ clanType: string; id: string; isBannerHolder: boolean; name: string; oathbreaker: boolean; [k: string]: any }>;
  kurultaiStatus: string;
  merchantGoodwill: number;
  myKurultaiVote: { candidateId: string; silkPledged: number; [k: string]: any } | null;
  myKurultaiWeight: number;
  nextSeason: string;
  oathbreaker: boolean;
  oathbreakerUntilTick: number;
  pendingOathOffers: Array<{ fromFactionId: string; offeredTick: number; [k: string]: any }>;
  season: string;
  steppeEcology: { netPastureDelta: Record<string, { carryingCapacity: number; grazingDepletion: number; maxPasture: number; netDelta: number; pasture: number; regenRateTick: number; regionId: string; sustainable: boolean; terrain: string; ticksToOvergraze: number | null; utilizationRatio: number; visibleHerdTotal: number; [k: string]: any }>; remountPower: Record<string, { combatMultiplier: number; effectivePower: number; herd: number; horsesToFreshRemounts: number; horsesToMountedTier: number; kind: string; mountRatio: number; regionId: string; riders: number; tier: string; unitId: string; [k: string]: any }>; shelterDistance: { byRegion: Record<string, any>; dzudWithin3Ticks: boolean; ticksToDzud: any; visibleWinterValleys: string[]; [k: string]: any }; [k: string]: any };
  ticksUntilKurultai: number;
  ticksUntilSeasonChange: number;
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
