// Auto-generated strict TypeScript contract for engine family: causal-alchemy-lab (Causal Alchemy Lab)
// Inspected 12 world(s) and 9 simulated tick(s).

/** Legal worker specialist roles for `ctx.delegate(role, ...)` in `causal-alchemy-lab`. */
type WorkerRole = 'experimentalist' | 'theorist' | 'synthesizer';

/**
 * Legal action types for `ctx.act(type, params)` in `causal-alchemy-lab`:
 * - `audit_patent`: params(target)
 * - `isolate_confounder`: params(from, item, target, to)
 * - `observe_system`
 * - `run_probe`: params(amount, meta, target; meta: { secondAmount, secondTarget })
 * - `submit_law_claim`: params(from, item, meta, to; meta: { catalystPartner, strengthBand })
 * - `synthesize_target`: params(meta, target; meta: { interventions })
 * - `message`: params(message, meta, target, to; meta: { kind })
 */
type ActionType = 'audit_patent' | 'isolate_confounder' | 'observe_system' | 'run_probe' | 'submit_law_claim' | 'synthesize_target' | 'message';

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

/** Exact resource keys for `causal-alchemy-lab` (no index signature: typos are compile-time errors). */
interface EngineResources {
  falseLawClaims: number;
  labBudget: number;
  obsSamplesTaken: number;
  probesRun: number;
  shieldTokens: number;
  trueLawClaims: number;
}

interface EngineNode {
  id: string;
  index: number;
  isSynthesisTarget: boolean;
  name: string;
  publicPatentsTouching: number;
}

interface EngineUnit {
  id: string;
  probesRun: number;
  role: string;
  shieldTokens: number;
  status: string;
}

interface EngineVisibleEnemy {
  id: string;
  name: string;
  patentCount: number;
  probesRun: number;
  targetsSynthesized: number;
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
  isolatedConfounders: any[];
  labLog: Array<{ amount: number; isolated: boolean; kind: string; secondAmount: number; secondTarget: string; target: string; tick: number; values: Record<string, number>; [k: string]: any }>;
  myPatents: Array<{ audited: boolean; claimType: string; from: string; id: string; to: string; verified: boolean; [k: string]: any }>;
  noiseStdHint: number;
  publicPatents: Array<{ audited: boolean; claimType: string; from: string; id: string; ownerId: string; to: string; [k: string]: any }>;
  reagentCount: number;
  targets: Array<{ alreadyClaimed: boolean; id: string; maxInterventions: number; maxVal: number; minVal: number; name: string; synthesizedByMe: boolean; targetReagent: string; [k: string]: any }>;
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
