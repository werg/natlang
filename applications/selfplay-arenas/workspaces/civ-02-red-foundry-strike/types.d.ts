// Auto-generated strict TypeScript contract for engine family: civic-chronicle (Civic Chronicle)
// Inspected 12 world(s) and 9 simulated tick(s).

/** Legal worker specialist roles for `ctx.delegate(role, ...)` in `civic-chronicle`. */
type WorkerRole = 'whip' | 'steward' | 'orator';

/**
 * Legal action types for `ctx.act(type, params)` in `civic-chronicle`:
 * - `audit_rival`: params(target, to)
 * - `build_works`: params(amount, item, target)
 * - `call_strike`: params(target, to)
 * - `campaign`: params(amount, target, to)
 * - `deploy_wardens`: params(target, to)
 * - `form_coalition`: params(item, message, meta, target, to; meta: { pactType })
 * - `fund_relief`: params(item, meta, target, to; meta: { mode })
 * - `pass_edict`: params(item, meta, target; meta: { edict })
 * - `quell_unrest`: params(target, to)
 * - `message`: params(message, meta, target, to; meta: { kind })
 */
type ActionType = 'audit_rival' | 'build_works' | 'call_strike' | 'campaign' | 'deploy_wardens' | 'form_coalition' | 'fund_relief' | 'pass_edict' | 'quell_unrest' | 'message';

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

/** Exact resource keys for `civic-chronicle` (no index signature: typos are compile-time errors). */
interface EngineResources {
  actionPoints: number;
  grain: number;
  influence: number;
  legitimacy: number;
  treasury: number;
  wardenReserve: number;
}

interface EngineNode {
  controller: string | null;
  district: string;
  grain: number;
  guildSentiment: number;
  hasSteward: boolean;
  id: string;
  intel: string;
  name: string;
  neighbors: string[];
  onStrike: boolean;
  ownLoyalty: number;
  ownWardens: number;
  perimeter: boolean;
  plagueRisk: number;
  rumorErrorBound?: number;
  seats: number;
  taxYield: number;
  topRivalId: string | null;
  topRivalLoyalty: number | null;
  unrest: number;
  wardensTotal: number | null;
  waterfront: boolean;
}

interface EngineUnit {
  count?: number;
  id: string;
  role: string;
  ticksLeft?: number;
  wardId: string;
}

interface EngineVisibleEnemy {
  audited: boolean;
  auditedIntel: any;
  id: string;
  inCoalitionWith: string[];
  legitimacyBand: string;
  name: string;
  publicSeats: number;
  trustBand: string;
}

interface EngineVisibleAlly {
  audited: boolean;
  auditedIntel: any;
  expiresTick: number;
  id: string;
  inCoalitionWith: string[];
  legitimacyBand: string;
  name: string;
  pactType: string;
  publicSeats: number;
  trustBand: string;
}

interface EngineEvent {
  a?: string;
  actualDrop?: number;
  added?: number;
  b?: string;
  bonusPoints?: number;
  brokeStrike?: boolean;
  combo?: string;
  completed?: boolean;
  count?: number;
  crisisId?: string;
  crisisType?: string;
  detail?: string;
  edictId?: string;
  envoyBoost?: boolean;
  factionId?: string;
  gain?: number;
  grainGain?: number;
  hasMajority?: boolean;
  label?: string;
  mode?: string;
  name?: string;
  pactType?: string;
  plagueDrop?: number;
  projectId?: string;
  tick: number;
  type: string;
  unrestDrop?: number;
  wardId?: string;
}

interface EngineExtra {
  activeCrises: Array<{ districts: string[]; id: string; name: string; severity: number; ticksRemaining: number; type: string; [k: string]: any }>;
  activeEdicts: Array<{ id: string; name: string; proposer: string; ticksRemaining: number; [k: string]: any }>;
  api: { contagionMatrix: { adjacencyRates: Record<string, any>; famineElasticity: { criticalThreshold: number; criticalUnrestPerTick: number; grainDepletionPerTick: number; projectedStarvingIn2Ticks: number; projectedStarvingNextTick: number; stabilityLossPerStarvingWard: number; starvationThreshold: number; unrestPerStarvingTick: number; wardsAtRisk: string[]; [k: string]: any }; stabilityDerivative: { collapseThreshold: number; crisisDragPerTick: number; currentStability: number; d2StabilityDt2: number; dStabilityDt: number; edictBoostPerTick: number; epidemicDrag: number; projectedStability1Tick: number; projectedStability2Tick: number; starvingDrag: number; strikeDrag: number; ticksUntilCollapse: any; unrestDrag: number; [k: string]: any }; wards: Record<string, any>; [k: string]: any }; paradigm: string; parliament: { claimedSeats: number; edictMajorityThreshold: number; factions: Record<string, any>; majorityThreshold: number; nextVoteTick: number; pivotSwingThreshold: { leadingBlocSeats: number; myBlocSeats: number; myCurrentSeats: number; pivotPartners: any[]; seatsNeededForEdictMajority: number; seatsNeededForMajority: number; seatsNeededToLead: number; [k: string]: any }; ticksToVote: number; totalSeats: number; unclaimedSeats: number; voteElasticityByEdict: { civic_amnesty: any; emergency_levy: any; grain_rationing: any; guild_concession: any; harbor_tariff: any; quarantine_charter: any; sanitation_mandate: any; watch_curfew: any; [k: string]: any }; [k: string]: any }; version: string; [k: string]: any };
  availableEdicts: string[];
  cityStability: number;
  coalitionPartners: string[];
  coalitionSeats: number;
  collapseThreshold: number;
  collapsed: boolean;
  contagionMatrix: { adjacencyRates: Record<string, Record<string, any>>; famineElasticity: { criticalThreshold: number; criticalUnrestPerTick: number; grainDepletionPerTick: number; projectedStarvingIn2Ticks: number; projectedStarvingNextTick: number; stabilityLossPerStarvingWard: number; starvationThreshold: number; unrestPerStarvingTick: number; wardsAtRisk: string[]; [k: string]: any }; stabilityDerivative: { collapseThreshold: number; crisisDragPerTick: number; currentStability: number; d2StabilityDt2: number; dStabilityDt: number; edictBoostPerTick: number; epidemicDrag: number; projectedStability1Tick: number; projectedStability2Tick: number; starvingDrag: number; strikeDrag: number; ticksUntilCollapse: any; unrestDrag: number; [k: string]: any }; wards: Record<string, { contagionOutRisk: number; dGrainDt: number; dPlagueDt: number; dUnrestDt: number; district: string; grain: number; guildSentiment: number; id: string; intel: string; onStrike: boolean; plagueRisk: number; seats: number; unrest: number; [k: string]: any }>; [k: string]: any };
  councilSeats: Record<string, number>;
  hiddenAgenda: { id: string; label: string; [k: string]: any };
  incomingOffers: Array<{ expiresTick: number; from: string; pactType: string; tick: number; [k: string]: any }>;
  lowStabilityStreak: number;
  mySeats: number;
  nextVoteTick: number;
  parliament: { claimedSeats: number; edictMajorityThreshold: number; factions: Record<string, { banzhafPowerIndex: number; currentBlocSeats: number; currentSeats: number; id: string; inCoalitionWith: string[]; isPivotForMe: boolean; projectedSeats: number; [k: string]: any }>; majorityThreshold: number; nextVoteTick: number; pivotSwingThreshold: { leadingBlocSeats: number; myBlocSeats: number; myCurrentSeats: number; pivotPartners: any[]; seatsNeededForEdictMajority: number; seatsNeededForMajority: number; seatsNeededToLead: number; [k: string]: any }; ticksToVote: number; totalSeats: number; unclaimedSeats: number; voteElasticityByEdict: { civic_amnesty: { active: boolean; clearsStrikes: boolean; crisisSynergyTypes: string[]; duration: number; emergencyExtraInfluence: number; grainDeltaPerTick: number; id: string; influenceCost: number; myEffectiveInfluenceCost: number; plagueDeltaPerTick: number; stabilityPerTick: number; taxMultiplier: number; treasuryCost: number; unrestDeltaPerTick: number; [k: string]: any }; emergency_levy: { active: boolean; clearsStrikes: boolean; crisisSynergyTypes: any[]; duration: number; emergencyExtraInfluence: number; grainDeltaPerTick: number; id: string; influenceCost: number; myEffectiveInfluenceCost: number; plagueDeltaPerTick: number; stabilityPerTick: number; taxMultiplier: number; treasuryCost: number; unrestDeltaPerTick: number; [k: string]: any }; grain_rationing: { active: boolean; clearsStrikes: boolean; crisisSynergyTypes: string[]; duration: number; emergencyExtraInfluence: number; grainDeltaPerTick: number; id: string; influenceCost: number; myEffectiveInfluenceCost: number; plagueDeltaPerTick: number; stabilityPerTick: number; taxMultiplier: number; treasuryCost: number; unrestDeltaPerTick: number; [k: string]: any }; guild_concession: { active: boolean; clearsStrikes: boolean; crisisSynergyTypes: string[]; duration: number; emergencyExtraInfluence: number; grainDeltaPerTick: number; id: string; influenceCost: number; myEffectiveInfluenceCost: number; plagueDeltaPerTick: number; stabilityPerTick: number; taxMultiplier: number; treasuryCost: number; unrestDeltaPerTick: number; [k: string]: any }; harbor_tariff: { active: boolean; clearsStrikes: boolean; crisisSynergyTypes: any[]; duration: number; emergencyExtraInfluence: number; grainDeltaPerTick: number; id: string; influenceCost: number; myEffectiveInfluenceCost: number; plagueDeltaPerTick: number; stabilityPerTick: number; taxMultiplier: number; treasuryCost: number; unrestDeltaPerTick: number; [k: string]: any }; quarantine_charter: { active: boolean; clearsStrikes: boolean; crisisSynergyTypes: string[]; duration: number; emergencyExtraInfluence: number; grainDeltaPerTick: number; id: string; influenceCost: number; myEffectiveInfluenceCost: number; plagueDeltaPerTick: number; stabilityPerTick: number; taxMultiplier: number; treasuryCost: number; unrestDeltaPerTick: number; [k: string]: any }; sanitation_mandate: { active: boolean; clearsStrikes: boolean; crisisSynergyTypes: string[]; duration: number; emergencyExtraInfluence: number; grainDeltaPerTick: number; id: string; influenceCost: number; myEffectiveInfluenceCost: number; plagueDeltaPerTick: number; stabilityPerTick: number; taxMultiplier: number; treasuryCost: number; unrestDeltaPerTick: number; [k: string]: any }; watch_curfew: { active: boolean; clearsStrikes: boolean; crisisSynergyTypes: string[]; duration: number; emergencyExtraInfluence: number; grainDeltaPerTick: number; id: string; influenceCost: number; myEffectiveInfluenceCost: number; plagueDeltaPerTick: number; stabilityPerTick: number; taxMultiplier: number; treasuryCost: number; unrestDeltaPerTick: number; [k: string]: any }; [k: string]: any }; [k: string]: any };
  publicWorks: Array<{ benefit: string; completed: boolean; cost: number; id: string; myContribution: number; name: string; progress: number; [k: string]: any }>;
  recentSynergies: Array<{ bonusPoints: number; combo: string; label: string; tick: number; [k: string]: any }>;
  reputation: number;
  secretAgenda: { bonus: number; completed: boolean; description: string; id: string; progress: number; reward: number; target: number; title: string; [k: string]: any };
  stabilityDelta: number;
  synergiesTriggered: number;
  totalSeats: number;
  trustBand: string;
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
