// Auto-generated strict TypeScript contract for engine family: byzantine-mesh (Byzantine Mesh)
// Inspected 12 world(s) and 9 simulated tick(s).

/** Legal worker specialist roles for `ctx.delegate(role, ...)` in `byzantine-mesh`. */
type WorkerRole = 'consensus_lead' | 'anomaly_hunter' | 'net_router';

/**
 * Legal action types for `ctx.act(type, params)` in `byzantine-mesh`:
 * - `cross_check`: params(from, target, to)
 * - `heal_link`: params(from, target, to)
 * - `probe_node`: params(target)
 * - `propose_commit`: params(item, target)
 * - `quarantine_node`: params(target)
 * - `message`: params(message, meta, target, to; meta: { kind })
 */
type ActionType = 'cross_check' | 'heal_link' | 'probe_node' | 'propose_commit' | 'quarantine_node' | 'message';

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

/** Exact resource keys for `byzantine-mesh` (no index signature: typos are compile-time errors). */
interface EngineResources {
  epoch: number;
  opsBudget: number;
  proofsHeld: number;
  quorumSize: number;
  reachableCount: number;
}

interface EngineNode {
  hasProofAgainst: boolean;
  id: string;
  name: string;
  quarantinedByMe: boolean;
  reachable: boolean;
}

interface EngineUnit {
  id: string;
  opsDone: number;
  role: string;
  status: string;
}

interface EngineVisibleEnemy {
  cleanCommits: number;
  corruptedCommits: number;
  id: string;
  name: string;
  quarantinedCount: number;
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
  attestationLog: Array<{ digest: string; epoch: number; nodeId: string; parentHash: string; signature: string; source: string; [k: string]: any }>;
  epoch: number;
  lastCommittedDigest: string;
  links: Array<{ from: string; healthy: boolean; id: string; to: string; [k: string]: any }>;
  nodeCount: number;
  proofs: Array<{ digestA: string; digestB: string; epoch: number; offenderId: string; proofType: string; [k: string]: any }>;
  quorumSize: number;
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
