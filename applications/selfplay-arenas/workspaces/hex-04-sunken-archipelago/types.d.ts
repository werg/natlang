// Auto-generated strict TypeScript contract for engine family: grand-strategy-hex (Grand Strategy Hex)
// Inspected 12 world(s) and 9 simulated tick(s).

/** Legal worker specialist roles for `ctx.delegate(role, ...)` in `grand-strategy-hex`. */
type WorkerRole = 'marshal' | 'quartermaster' | 'envoy' | 'spymaster';

/**
 * Legal action types for `ctx.act(type, params)` in `grand-strategy-hex`:
 * - `attack`
 * - `break_pact`: params(target, to)
 * - `fortify`: params(nodeId)
 * - `move`
 * - `propose_pact`: params(target, to)
 * - `recruit`: params(amount, meta, nodeId; meta: { mercenary, split })
 * - `research_doctrine`: params(item, meta, target; meta: { doctrine })
 * - `scout`: params(nodeId)
 * - `supply`: params(meta, nodeId; meta: { mode })
 * - `message`: params(message, meta, target, to; meta: { kind })
 */
type ActionType = 'attack' | 'break_pact' | 'fortify' | 'move' | 'propose_pact' | 'recruit' | 'research_doctrine' | 'scout' | 'supply' | 'message';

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
  nodeId?: any;
  [k: string]: any;
}

interface DelegationChoice {
  option: string;
  confidence: number;
  rationale?: string;
}

/** Exact resource keys for `grand-strategy-hex` (no index signature: typos are compile-time errors). */
interface EngineResources {
  food: number;
  gold: number;
  iron: number;
}

interface EngineNode {
  defBonus: number;
  fortLevel: number;
  garrison: number;
  id: string;
  inSupply?: boolean;
  name: string;
  neighbors: string[];
  owner: string | null;
  q: number;
  r: number;
  relic: boolean;
  stormed: boolean;
  supplyDepot: boolean;
  terrain: string;
  visibility: string;
  yields: { food: number; gold: number; iron: number };
}

interface EngineUnit {
  entrenched: boolean;
  id: string;
  morale: number;
  nodeId: string;
  resuppliedUntil: number;
  strength: number;
  supplied: boolean;
}

interface EngineVisibleEnemy {
  entrenched: boolean;
  factionId: string;
  id: string;
  morale: number;
  nodeId: string;
  strength: number;
  terrain: string;
}

interface EngineVisibleAlly {
  [k: string]: any;
}

interface EngineEvent {
  kind: string;
  nodeId?: string;
  text: string;
  tick: number;
}

interface EngineExtra {
  activeCrisis: any;
  allies: any[];
  capitalId: string;
  doctrineCosts: { logistics_corps: { gold: number; iron: number; [k: string]: any }; shadow_network: { gold: number; iron: number; [k: string]: any }; siege_craft: { gold: number; iron: number; [k: string]: any }; war_economy: { gold: number; iron: number; [k: string]: any }; [k: string]: any };
  doctrines: { logistics_corps: number; shadow_network: number; siege_craft: number; war_economy: number; [k: string]: any };
  factions: Array<{ id: string; name: string; reputation: number; style: string; [k: string]: any }>;
  knownUnseenNeighbors: string[];
  nextStormIn: number;
  ownNodeCount: number;
  reputation: number;
  scoutedNodes: any[];
  season: string;
  secretObjective: { bonusPoints: number; completed: boolean; description: string; id: string; progress: number; target: number; title: string; [k: string]: any };
  stormActive: boolean;
  stormTerrain: any;
  supplyRatio: number;
  treaties: any[];
  trust: Record<string, { activeTradeBonus: number; grudgeRallyBonus: number; score: number; stance: string; theyTrustUs: number; [k: string]: any }>;
  victoryType: string;
  warRoom: { bestLanchesterEdge: Record<string, string | number | boolean | string[] | null>; borderEdges: Array<Record<string, string | number | boolean | string[] | null>>; cutVertices: string[]; frontlinePressure: Record<string, { adjacentEnemyNodes: string[]; compositeThreat: number; incomingThreat: number; isCutVertex: boolean; localDefensePower: number; nodeId: string; pressureRatio: number; supplyCutRisk: number; [k: string]: any }>; lanchesterRatio: Record<string, number>; mostThreatenedNodeId: string; supplyCutRisk: Record<string, { adjacentThreat: number; criticality: number; disconnectedCount: number; disconnectedNodeIds: string[]; disconnectedStrength: number; exposedBorder: boolean; isAnchor: boolean; isCutVertex: boolean; nodeId: string; ownStrengthHere: number; [k: string]: any }>; [k: string]: any };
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
