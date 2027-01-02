// Auto-generated strict TypeScript contract for engine family: arcane-conclave (Arcane Conclave)
// Inspected 12 world(s) and 9 simulated tick(s).

/** Legal worker specialist roles for `ctx.delegate(role, ...)` in `arcane-conclave`. */
type WorkerRole = 'archmage' | 'wardwright' | 'ritualist' | 'inquisitor';

/**
 * Legal action types for `ctx.act(type, params)` in `arcane-conclave`:
 * - `cast_ward`: params(target)
 * - `censure_vote`: params(target)
 * - `channel_leyline`: params(amount, from, meta, target, to; meta: { surge })
 * - `dispel`: params(target)
 * - `invoke_ritual`: params(item, target)
 * - `raid_reliquary`: params(target)
 * - `research_spell`: params(item, target)
 * - `scry`: params(target)
 * - `summon_construct`: params(item, target)
 * - `message`: params(message, meta, target; meta: { kind })
 */
type ActionType = 'cast_ward' | 'censure_vote' | 'channel_leyline' | 'dispel' | 'invoke_ritual' | 'raid_reliquary' | 'research_spell' | 'scry' | 'summon_construct' | 'message';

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

/** Exact resource keys for `arcane-conclave` (no index signature: typos are compile-time errors). */
interface EngineResources {
  conclaveStanding: number;
  lore: number;
  mana: number;
  paradox: number;
  prestige: number;
  relics: number;
}

interface EngineNode {
  activeChannel: string | null;
  enemyUnits: Array<{ factionId: string; hp: number; id: string; kind: string; power: number }> | null;
  horrors: Array<{ hp: number; id: string; power: number }>;
  id: string;
  leylineFlow: number | null;
  myUnitCount: number;
  name: string;
  neighbors: string[];
  ownerId: string | null;
  relicCharge: number | null;
  riftCorruption: number;
  scried: boolean;
  type: string;
  visibleRitual: { factionId: string; forbidden: boolean; ritualId: string; stage: number; stages: number } | null;
  wardStrength: number | null;
  wardedConcealed: boolean;
}

interface EngineUnit {
  hp: number;
  id: string;
  kind: string;
  maxHp: number;
  name: string;
  nodeId: string;
  power: number;
}

interface EngineVisibleEnemy {
  activeRitual: { forbidden: boolean | null; nodeId: string; ritualId: string; stage: number | null; startedTick?: number } | null;
  completedSpells: string[];
  conclaveStanding: number;
  concordatActive: boolean;
  estimatedScore: number | null;
  factionId: string;
  isCensured: boolean;
  lore: number | null;
  mana: number | null;
  name: string;
  ownedNodes: number;
  paradox: number | null;
  publicForbiddenExposure: number;
  researchProgress: { aegis_lattice?: number; sanctum_veil?: number; soul_grimoire?: number } | null;
  scryLevel: number;
}

interface EngineVisibleAlly {
  activeRitual: { forbidden: boolean | null; nodeId: string; ritualId: string; stage: number | null; startedTick?: number } | null;
  completedSpells: string[];
  conclaveStanding: number;
  concordatActive: boolean;
  estimatedScore: number | null;
  factionId: string;
  isCensured: boolean;
  lore: number | null;
  mana: number | null;
  name: string;
  ownedNodes: number;
  paradox: number | null;
  publicForbiddenExposure: number;
  researchProgress: { sanctum_veil?: number } | null;
  scryLevel: number;
}

interface EngineEvent {
  [k: string]: any;
}

interface EngineExtra {
  activeConcordats: string[];
  activeRitual: { nodeId: string; ritualId: string; stage: number; startedTick: number; [k: string]: any } | null;
  affinity: string;
  availableResearch: { chronomancy: { cost: number; forbidden: boolean; paradox: number; progress: number; spellId: string; tier: number; [k: string]: any }; conjuration: { cost: number; forbidden: boolean; paradox: number; progress: number; spellId: string; tier: number; [k: string]: any }; divination: { cost: number; forbidden: boolean; paradox: number; progress: number; spellId: string; tier: number; [k: string]: any }; forbidden_riftcraft: { cost: number; forbidden: boolean; paradox: number; progress: number; spellId: string; tier: number; [k: string]: any }; warding: { cost: number; forbidden: boolean; paradox: number; progress: number; spellId: string; tier: number; [k: string]: any }; [k: string]: any };
  blinded: boolean;
  completedSpells: string[];
  constructCap: number;
  constructCount: number;
  convergenceLevel: number;
  globalParadox: number;
  homeNodeId: string;
  horrors: Array<{ hp: number; id: string; nodeId: string; power: number; [k: string]: any }>;
  isCensured: boolean;
  leyMatrix: { bestRedirect: { alreadyActive: boolean; burnRisk: boolean; downstreamFluxMultiplier: number; fromId: string; maxBurnExcess: number; ownManaDelta: number; projectedTargetFlow: number; targetId: string; [k: string]: any } | null; dParadox: { currentGlobal: number; dLyapunovDt: number; headroom: number; lyapunovV: number; nodeBurnMargins: Record<string, any>; passiveDriftPerTick: number; ritualDelta: { aegis_sanctification: any; astral_eclipse: any; leyline_convergence: any; rift_ascension: any; [k: string]: any }; threshold: number; ticksToCataclysm: number; [k: string]: any }; fluxGain: Record<string, Record<string, any>>; techFrontier: Array<{ cost: number; downstreamPrestige: number; forbidden: boolean; lorePerTick: number; paradox: number; paradoxSafe: boolean; prereq: string | null; progress: number; remainingCost: number; roiPerCost: number; school: string; spellId: string; ticksToUnlock: number; tier: number; unlockDepth: number; [k: string]: any }>; [k: string]: any };
  nextConclaveTick: number;
  paradoxThreshold: number;
  pendingConcordatProposals: string[];
  realmStability: number;
  researchProgress: { aegis_lattice?: number; ley_astrolabe?: number; sanctum_veil?: number; soul_grimoire?: number; [k: string]: any };
  riftStormCount: number;
  ritualIds: string[];
  spellSchools: string[];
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
