// Auto-generated strict TypeScript contract for engine family: orbital-megastructure (Orbital Megastructure)
// Inspected 12 world(s) and 9 simulated tick(s).

/** Legal worker specialist roles for `ctx.delegate(role, ...)` in `orbital-megastructure`. */
type WorkerRole = 'chief_engineer' | 'orbital_nav' | 'debris_ops' | 'treaty_counsel';

/**
 * Legal action types for `ctx.act(type, params)` in `orbital-megastructure`:
 * - `arbitrate_treaty`: params(item, target)
 * - `beam_power`: params(amount, from, meta, target; meta: { toFactionId })
 * - `build_collector`: params(target)
 * - `claim_patent`: params(item, meta, target; meta: { covert })
 * - `clear_debris`: params(target)
 * - `deliver_module`: params(amount, target)
 * - `harden_shield`: params(target)
 * - `launch_tug`: params(actorId, from, meta, target, to; meta: { commission, mission, rush, stealth })
 * - `sabotage_tether`: params(meta, target; meta: { mode })
 * - `message`: params(message, meta, target, to; meta: { kind })
 */
type ActionType = 'arbitrate_treaty' | 'beam_power' | 'build_collector' | 'claim_patent' | 'clear_debris' | 'deliver_module' | 'harden_shield' | 'launch_tug' | 'sabotage_tether' | 'message';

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

/** Exact resource keys for `orbital-megastructure` (no index signature: typos are compile-time errors). */
interface EngineResources {
  alloys: number;
  credits: number;
  electronics: number;
  energy: number;
  influence: number;
  propellant: number;
  research: number;
}

interface EngineNode {
  adjacentToOwned: boolean;
  beamedEnergyBonus?: number;
  canAssemble: boolean;
  cmeVulnerability: number;
  collectors?: number;
  debris?: number;
  detectedSabotage?: boolean;
  edgeDeltaV: Record<string, number>;
  hardening?: number;
  id: string;
  kesslerCascade: boolean;
  kesslerThreshold?: number;
  name: string;
  neighbors: string[];
  orbitalRadius: number;
  oreReserve?: number;
  owner?: string | null;
  propellantReserve?: number;
  radarLevel: number;
  researchYield?: number;
  ringIndex: number;
  shieldTicks?: number;
  solarFlux: number;
  tetherIntegrity?: number;
  tracked: boolean;
  type: string;
}

interface EngineUnit {
  cargo: { alloys: number; electronics: number; propellant: number };
  destinationShellId: string;
  hp: number;
  id: string;
  maxHp: number;
  mission: string;
  shellId: string;
  stealth: boolean;
  transitTicks: number;
}

interface EngineVisibleEnemy {
  destinationShellId?: string;
  factionId?: string;
  id?: string;
  identified: boolean;
  kind: string;
  mission?: string;
  payload?: { alloys: number; electronics: number; propellant: number };
  shellId: string;
  stealth: boolean;
}

interface EngineVisibleAlly {
  [k: string]: any;
}

interface EngineEvent {
  amount?: number;
  cleared?: number;
  collectors?: number;
  delivered?: number;
  deltaV?: number;
  etaTicks?: number;
  factionId?: string;
  intensity?: number;
  majorityWinner?: string;
  patentId?: string;
  phaseId?: string;
  public: boolean;
  remainingDebris?: number;
  shellId?: string;
  stealth?: boolean;
  targetBands?: string[];
  targetFactionId?: string;
  tick: number;
  treatyId?: string;
  type: string;
}

interface EngineExtra {
  activeTreaties: Array<{ id: string; name: string; proposerId: string; remainingTicks: number; [k: string]: any }>;
  homeShellId: string;
  kesslerSummary: { avgDebris: number; cascadeCount: number; cascadingShellIds: any[]; kesslerLockIn: boolean; [k: string]: any };
  megastructure: { activePhase: { completed: number; id: string; myContribution: number; name: string; remaining: number; requiredModules: number; topContribution: number; topContributor: string | null; [k: string]: any }; completedPhases: number; currentPhaseIndex: number; overdriveModules: number; totalPhases: number; [k: string]: any };
  myDebrisCaused: number;
  myDebrisCleared: number;
  myOwnershipShares: number;
  myReputation: number;
  myRoyaltiesEarned: number;
  orbitalMechanics: { deltaVTable: Record<string, Record<string, any>>; kesslerRisk: Record<string, { cascadeProbability: number | null; cascading: boolean; collectorLossProb: number | null; debris: number | null; kesslerThreshold: number | null; marginToThreshold: number | null; netDebrisDerivative: number | null; shellId: string; ticksToCascade: number | null; tracked: boolean; [k: string]: any }>; milestoneShareEv: { activePhaseId: string; baseSharesPerModule: number; canFinishPhaseNow: boolean; contributorDividendPerModule: number; gapToMajority: number; majorityBonusShares: number; marginalCreditDividend: number; marginalShareEvPerModule: number; moduleAlloyCost: number; moduleElecCost: number; moduleEnergyCost: number; myContribution: number; phaseRemaining: number; roiScore: number; topContribution: number; topContributor: string | null; [k: string]: any }; [k: string]: any };
  patents: { available: Array<{ creditCost: number; id: string; name: string; researchCost: number; royaltyFee: number; triggerAction: string; [k: string]: any }>; myPublished: string[]; mySecretBlueprints: any[]; published: Array<{ ownerId: string; patentId: string; royaltiesCollected: number; [k: string]: any }>; [k: string]: any };
  rivals: Array<{ alive: boolean; debrisCaused: number; factionId: string; modulesDelivered: number; name: string; ownershipShares: number; publishedPatents: string[]; reputation: number; [k: string]: any }>;
  solarCycle: { durationTicks: number; etaTicks: number; flaresOccurred: number; intensity: number; remainingTicks: number; status: string; targetBands: string[]; [k: string]: any };
  trackedIntel: { detectedCovertOps: any[]; rivalBlueprints: any[]; silentTugsTracked: Array<{ destinationShellId: string; factionId: string; id: string; identified: boolean; kind: string; mission: string; payload: any; shellId: string; stealth: boolean; [k: string]: any }>; [k: string]: any };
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
