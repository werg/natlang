// Auto-generated strict TypeScript contract for engine family: drone-swarm-control (Drone Swarm Control)
// Inspected 12 world(s) and 9 simulated tick(s).

/** Legal worker specialist roles for `ctx.delegate(role, ...)` in `drone-swarm-control`. */
type WorkerRole = 'flight_controller' | 'kalman_tracker' | 'intercept_lead';

/**
 * Legal action types for `ctx.act(type, params)` in `drone-swarm-control`:
 * - `capture_beacon`: params(target)
 * - `deploy_jammer`
 * - `intercept_target`: params(target)
 * - `ping_lidar`
 * - `refuel_dock`
 * - `set_thrust`: params(x, y)
 * - `message`: params(actorId, message, meta, target, to; meta: { kind })
 */
type ActionType = 'capture_beacon' | 'deploy_jammer' | 'intercept_target' | 'ping_lidar' | 'refuel_dock' | 'set_thrust' | 'message';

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

/** Exact resource keys for `drone-swarm-control` (no index signature: typos are compile-time errors). */
interface EngineResources {
  arenaSize: number;
  beaconsCaptured: number;
  interceptions: number;
  maxThrust: number;
  totalFuel: number;
}

interface EngineNode {
  id: string;
  noiseSigma: number;
  obsVx: number;
  obsVy: number;
  obsX: number;
  obsY: number;
  value: number;
}

interface EngineUnit {
  fuel: number;
  hull: number;
  id: string;
  jammerTicks: number;
  lidarTicks: number;
  maxFuel: number;
  role: string;
  vx: number;
  vy: number;
  x: number;
  y: number;
}

interface EngineVisibleEnemy {
  factionId: string;
  hull: number;
  id: string;
  obsX: number;
  obsY: number;
}

interface EngineVisibleAlly {
  [k: string]: any;
}

interface EngineEvent {
  [k: string]: any;
}

interface EngineExtra {
  captureMaxSpeed: number;
  captureRadius: number;
  dockRadius: number;
  drag: number;
  homeX: number;
  homeY: number;
  interceptRadius: number;
  radarSigma: number;
  windX: number;
  windY: number;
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
