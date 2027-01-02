// Auto-generated strict TypeScript contract for engine family: cyber-grid-wars (Cyber Grid Wars)
// Inspected 12 world(s) and 9 simulated tick(s).

/** Legal worker specialist roles for `ctx.delegate(role, ...)` in `cyber-grid-wars`. */
type WorkerRole = 'soc_lead' | 'exploit_dev' | 'netops';

/**
 * Legal action types for `ctx.act(type, params)` in `cyber-grid-wars`:
 * - `cover_tracks`
 * - `ddos`
 * - `deploy_honeypot`
 * - `deploy_rule`: params(meta; meta: { alertThreshold, blockPort, maxEntropy })
 * - `exfiltrate`: params(meta; meta: { obfuscate, targetPort })
 * - `exploit`: params(meta; meta: { obfuscate, targetPort })
 * - `isolate_node`: params(meta; meta: { release, unisolate })
 * - `lateral_move`: params(from, meta; meta: { obfuscate, targetPort, worm })
 * - `patch_node`
 * - `plant_backdoor`: params(meta; meta: { worm })
 * - `purge_implant`: params(meta; meta: { factionId })
 * - `recon`
 * - `restore_service`
 * - `scan_node`
 * - `message`: params(message, meta, target, to; meta: { kind, nodeId })
 */
type ActionType = 'cover_tracks' | 'ddos' | 'deploy_honeypot' | 'deploy_rule' | 'exfiltrate' | 'exploit' | 'isolate_node' | 'lateral_move' | 'patch_node' | 'plant_backdoor' | 'purge_implant' | 'recon' | 'restore_service' | 'scan_node' | 'message';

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

/** Exact resource keys for `cyber-grid-wars` (no index signature: typos are compile-time errors). */
interface EngineResources {
  compute: number;
  exploits?: number;
  honeyKits?: number;
  intel: number;
  maxCompute: number;
}

interface EngineNode {
  alertCount?: number;
  alertLevel?: number;
  burnedHoneypot?: boolean;
  compromised?: boolean;
  criticality: number;
  dataRemaining: number;
  ddosLoad: number;
  detectedImplants?: Array<{ accessLevel: number; backdoor: boolean; factionId: string; wormStrain: boolean }>;
  honeypotTrips?: number;
  id: string;
  integrity: number;
  isHoneypot?: boolean;
  isolated: boolean;
  lastScannedTick?: number;
  myImplant?: { accessLevel: number; backdoor: boolean; detectedLikely: boolean; stealth: number; wormStrain: boolean } | null;
  name: string;
  neighbors: string[];
  patchLevel: number;
  tier: number;
  type: string;
  unknownNeighborCount?: number;
  uptime: number;
  visibleRivals?: Array<{ accessLevel: number; factionId: string }>;
  vulnSurface: number;
}

interface EngineUnit {
  id: string;
  name: string;
  role: string;
  status: string;
}

interface EngineVisibleEnemy {
  backdoors?: number;
  factionId: string;
  knownNodes?: string[];
  name?: string;
  role: string;
  side?: string;
}

interface EngineVisibleAlly {
  compute: number;
  factionId: string;
  name: string;
  role: string;
}

interface EngineEvent {
  amount?: number;
  anchorId?: string;
  bonusPoints?: number;
  combo?: string;
  detail: string;
  exposedNodes?: string[];
  factionId?: string;
  firewallTriggered?: boolean;
  found?: number;
  from?: string;
  kind: string;
  label?: string;
  newlyFound?: string[];
  nodeId?: string;
  obfuscated?: boolean;
  patchLevel?: number;
  port?: number;
  purgedCount?: number;
  rule?: { alertThreshold: number; blockPort: number; deployedBy: string; maxEntropy: number; tick: number };
  stealth?: number;
  tick: number;
}

interface EngineExtra {
  activeRulesCount?: number;
  alerts?: Array<{ confirmed: boolean; detail: string; id: string; kind: string; nodeId: string; severity: number; suspectedFaction: string | null; tick: number; [k: string]: any }>;
  api: { attackGraph: { edges: any[]; nodeCount: number; nodes: Record<string, any>; [k: string]: any }; paradigm: string; polymorphicMetaFields: string[]; supportedRuleFields: string[]; telemetryStream: Array<{ anomalyHint: string; bytes: number; dst: string; entropy: number; id: string; port: number; signed: boolean; src: string; tick: number; timestamp: string; [k: string]: any }>; version: string; [k: string]: any };
  attackGraph: { edges: Array<{ from: string; pivotLatencyMs: number; to: string; [k: string]: any }>; nodeCount: number; nodes: Record<string, { betweennessCentrality: number; blastRadiusCentrality: number; criticality: number; cvss: any; firewallRule?: any; id: string; pivotLatencyMs: number; ruleObserved?: boolean; servicePorts: number[]; tier: number; type: string; [k: string]: any }>; [k: string]: any };
  burnedHoneypots?: string[];
  cohesionBand: string;
  dataExfiltrated?: number;
  discoveredCount?: number;
  gridUptime?: number;
  honeypotCount?: number;
  recentSynergies: Array<{ bonusPoints: number; combo: string; label: string; tick: number; [k: string]: any }>;
  reputation: number;
  role: string;
  secretAgenda: { bonus: number; completed: boolean; description: string; id: string; progress: number; reward: number; target: number; title: string; [k: string]: any };
  side: string;
  synergiesTriggered: number;
  telemetryStream: Array<{ anomalyHint: string; bytes: number; dst: string; entropy: number; id: string; port: number; signed: boolean; src: string; tick: number; timestamp: string; [k: string]: any }>;
  totalExfiltrated?: number;
  vaultBonus?: number;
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
