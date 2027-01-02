// Auto-generated strict TypeScript contract for engine family: tactical-board-gauntlet (Tactical Board Gauntlet)
// Inspected 12 world(s) and 9 simulated tick(s).

/** Legal worker specialist roles for `ctx.delegate(role, ...)` in `tactical-board-gauntlet`. */
type WorkerRole = 'tactician' | 'strategist' | 'endgame_arbiter';

/**
 * Legal action types for `ctx.act(type, params)` in `tactical-board-gauntlet`:
 * - `advance_piece`: params(actorId, from, x, y)
 * - `claim_tempo`: params(x, y)
 * - `evaluate_line`: params(item, x, y)
 * - `place_stone`: params(x, y)
 * - `resign_round`
 * - `shoot_blocker`: params(actorId, x, y)
 * - `message`: params(message, meta, target, to; meta: { kind })
 */
type ActionType = 'advance_piece' | 'claim_tempo' | 'evaluate_line' | 'place_stone' | 'resign_round' | 'shoot_blocker' | 'message';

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

/** Exact resource keys for `tactical-board-gauntlet` (no index signature: typos are compile-time errors). */
interface EngineResources {
  boardSize: number;
  capturesOrFlips: number;
  predictionsHit: number;
  roundsWon: number;
  tempo: number;
}

interface EngineNode {
  bonus: number;
  code: number;
  id: string;
  lockedBy: string;
  owner: string;
  x: number;
  y: number;
}

interface EngineUnit {
  id: string;
  role: string;
  status: string;
  x: number;
  y: number;
}

interface EngineVisibleEnemy {
  capturesOrFlips: number;
  id: string;
  name: string;
  roundsWon: number;
  seat: number;
}

interface EngineVisibleAlly {
  [k: string]: any;
}

interface EngineEvent {
  [k: string]: any;
}

interface EngineExtra {
  boardSize: number;
  bonusMap: { "0,0": number; "0,5"?: number; "0,6"?: number; "2,3"?: number; "3,2": number; "3,3"?: number; "5,0"?: number; "5,5"?: number; "6,0"?: number; "6,6"?: number; [k: string]: any };
  grid: number[][];
  oppCode: number;
  ownCode: number;
  pendingPredictions: Array<{ claim: string; expiresAt: number; x: number; y: number; [k: string]: any }>;
  pieces: Array<{ id: string; seat: number; x: number; y: number; [k: string]: any }>;
  positionEval: number;
  round: number;
  ruleset: string;
  seat: number;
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
