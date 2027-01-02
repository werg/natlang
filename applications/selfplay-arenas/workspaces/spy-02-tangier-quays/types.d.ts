// Auto-generated strict TypeScript contract for engine family: syndicate-espionage (Syndicate Espionage)
// Inspected 12 world(s) and 9 simulated tick(s).

/** Legal worker specialist roles for `ctx.delegate(role, ...)` in `syndicate-espionage`. */
type WorkerRole = 'handler' | 'field_agent' | 'counterintel';

/**
 * Legal action types for `ctx.act(type, params)` in `syndicate-espionage`:
 * - `burn_cover`: params(target)
 * - `forge_intel`: params(target)
 * - `infiltrate`: params(target, to)
 * - `lay_low`
 * - `plant_deaddrop`: params(amount)
 * - `retrieve_deaddrop`: params(target)
 * - `steal_dossier`: params(target)
 * - `surveil`: params(target)
 * - `turn_informant`: params(target)
 * - `message`: params(actorId, message, meta, target, to; meta: { kind })
 */
type ActionType = 'burn_cover' | 'forge_intel' | 'infiltrate' | 'lay_low' | 'plant_deaddrop' | 'retrieve_deaddrop' | 'steal_dossier' | 'surveil' | 'turn_informant' | 'message';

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

/** Exact resource keys for `syndicate-espionage` (no index signature: typos are compile-time errors). */
interface EngineResources {
  agencyHeat: number;
  crackdownThreshold: number;
  funds: number;
  intel: number;
}

interface EngineNode {
  hasInformant: boolean;
  heat: number;
  id: string;
  informantControlled: boolean;
  informantId: string | null;
  informantValue: number;
  monitored: boolean;
  name: string;
  neighbors: string[];
  patrolActive: boolean;
  rumoredActivity: string;
  security: number;
  surveilledTicks: number;
  type: string;
  visibleDeadDropCount: number;
  visibleDossiers: Array<{ cipherLevel: number; id: string; knownForged: boolean | null; plantedByMe: boolean; title: string; value: number; verified: boolean }>;
}

interface EngineUnit {
  carrying: Array<{ cipherLevel: number; id: string; knownForged: boolean; title: string; value: number; verified: boolean }>;
  carryingCount: number;
  codename: string;
  cooldownTicks: number;
  cover: number;
  districtId: string;
  districtType: string;
  exposure: number;
  id: string;
  inSafeHouse: boolean;
  role: string;
  status: string;
}

interface EngineVisibleEnemy {
  approxCover: string;
  carryingCount: number;
  districtId: string;
  exposedVia: string;
  factionId: string;
  id: string;
  isDoubleAgentForMe: boolean;
  status: string;
}

interface EngineVisibleAlly {
  [k: string]: any;
}

interface EngineEvent {
  text: string;
  tick: number;
}

interface EngineExtra {
  crackdownThreshold: number;
  crackdowns: number;
  deadDrops: Array<{ createdTick: number; districtId: string; dossierCount: number; funds: number; id: string; intel: number; isMine: boolean; ownerFactionId: string; [k: string]: any }>;
  dossiersExtracted: number;
  doubleAgentsTurned: number;
  informantsControlled: number;
  intelGraph: { cipherCorrelation: { effectiveCipherMultiplier: number; recommendedExtractionTarget: string; topEvPerHeatUnit: number; [k: string]: any }; districts: Record<string, { cipherCorrelation: any; coverDecayRate: number; districtId: string; dossierExpectedValue: number; evPerHeatUnit: number; expectedHeatCost: number; informantSuspicionPosterior: number; informationEntropy: number; nextTickPatrolProb: number; sweepProbability: number; type: string; [k: string]: any }>; heatHeadroom: number; suspicionPosterior: { agents: Record<string, number>; highestRiskAgentId: string; informants: Record<string, number>; maxAgentSuspicion: number; moleLeakActive: boolean; [k: string]: any }; [k: string]: any };
  morale: number;
  moraleEffectiveness: number;
  moraleTier: string;
  myFactionName: string;
  rivals: Array<{ approxHeatBand: string; crackdowns: number; id: string; name: string; personality: string; [k: string]: any }>;
  secretAgenda: { bonusPoints: number; completed: boolean; completedTick: any; description: string; id: string; progress: number; target: number; title: string; [k: string]: any };
  synergyCombos: number;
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
