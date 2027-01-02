// Auto-generated strict TypeScript contract for engine family: foundry-scheduler (Foundry Scheduler)
// Inspected 12 world(s) and 9 simulated tick(s).

/** Legal worker specialist roles for `ctx.delegate(role, ...)` in `foundry-scheduler`. */
type WorkerRole = 'dag_planner' | 'bin_packer' | 'congestion_router';

/**
 * Legal action types for `ctx.act(type, params)` in `foundry-scheduler`:
 * - `bid_slot`: params(amount, target)
 * - `claim_contract`: params(target)
 * - `expedite_critical`: params(target)
 * - `rebatch_family`: params(item, target)
 * - `reroute_job`: params(target, to)
 * - `schedule_job`: params(target, to)
 * - `message`: params(message, meta, target, to; meta: { kind })
 */
type ActionType = 'bid_slot' | 'claim_contract' | 'expedite_critical' | 'rebatch_family' | 'reroute_job' | 'schedule_job' | 'message';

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

/** Exact resource keys for `foundry-scheduler` (no index signature: typos are compile-time errors). */
interface EngineResources {
  credits: number;
  pendingJobs: number;
  readyJobs: number;
  runningJobs: number;
  slaOnTime: number;
}

interface EngineNode {
  capacity: number;
  congested: boolean;
  freeSlots: number;
  id: string;
  lastFamily: string;
  name: string;
  priorityOwner: string;
  setupPenalty: number;
  speed: number;
  usedSlots: number;
}

interface EngineUnit {
  done: number;
  id: string;
  role: string;
  status: string;
}

interface EngineVisibleEnemy {
  activeJobs: number;
  contractsCompleted: number;
  id: string;
  name: string;
  slaOnTime: number;
}

interface EngineVisibleAlly {
  [k: string]: any;
}

interface EngineEvent {
  kind: string;
  text: string;
  tick: number;
}

interface EngineExtra {
  families: string[];
  jobs: Array<{ deadline: number; deps: string[]; duration: number; expedited: boolean; family: string; footprint: number; id: string; machineId: string; remaining: number; slaValue: number; status: string; [k: string]: any }>;
  sharedContracts: Array<{ claimedBy: string; deadline: number; duration: number; family: string; footprint: number; id: string; slaValue: number; [k: string]: any }>;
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
