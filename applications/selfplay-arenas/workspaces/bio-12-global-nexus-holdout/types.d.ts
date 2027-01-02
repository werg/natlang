// Auto-generated strict TypeScript contract for engine family: bio-lab-crisis (Bio-Lab Crisis)
// Inspected 12 world(s) and 9 simulated tick(s).

/** Legal worker specialist roles for `ctx.delegate(role, ...)` in `bio-lab-crisis`. */
type WorkerRole = 'epidemiologist' | 'field_medic' | 'logistics_chief' | 'strain_architect';

/**
 * Legal action types for `ctx.act(type, params)` in `bio-lab-crisis`:
 * - `airlift_doses`: params(amount)
 * - `calm_public`
 * - `deploy_surveillance`
 * - `mutate_vector`: params(item, meta, target; meta: { vector })
 * - `quarantine_hub`: params(meta; meta: { lift, release })
 * - `resist_antiviral`
 * - `seed_transit`
 * - `sequence_strain`
 * - `share_genome`: params(target)
 * - `spike_virulence`
 * - `suppress_symptoms`
 * - `synthesize_vaccine`
 * - `message`: params(message, meta, target, to; meta: { hubId, kind, nodeId })
 */
type ActionType = 'airlift_doses' | 'calm_public' | 'deploy_surveillance' | 'mutate_vector' | 'quarantine_hub' | 'resist_antiviral' | 'seed_transit' | 'sequence_strain' | 'share_genome' | 'spike_virulence' | 'suppress_symptoms' | 'synthesize_vaccine' | 'message';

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

/** Exact resource keys for `bio-lab-crisis` (no index signature: typos are compile-time errors). */
interface EngineResources {
  biomass?: number;
  funding?: number;
  genomeCoverage?: number;
  maxBiomass?: number;
  maxFunding?: number;
  maxMutagen?: number;
  maxSupplies?: number;
  maxVaccineDoses?: number;
  mutagen?: number;
  supplies?: number;
  vaccineDoses?: number;
  vaccineProgress?: number;
}

interface EngineNode {
  adjacentAnomalyCount?: number;
  coldChainIntegrity?: number;
  compliance: number;
  corridors: Array<{ mode: string; to: string; traffic: number }>;
  deceased: number;
  hospitalCapacity: number;
  hospitalLoad: number;
  hostDensity?: number;
  id: string;
  infected?: number;
  latent: number | null;
  latentDetected?: boolean;
  mySurveillanceTicks?: number;
  name: string;
  neighbors: string[];
  outbreakDetected?: boolean;
  panic: number;
  population: number;
  quarantineTicks: number;
  quarantinedBy?: string | null;
  recovered: number;
  region: string;
  reportedInfected?: number;
  supplyStock?: number;
  surveillanceActive?: boolean;
  surveillanceDetected?: boolean;
  susceptible?: number;
  type: string;
  unguarded?: boolean;
  vaccineDosesDelivered?: number;
}

interface EngineUnit {
  homeLabId?: string;
  id: string;
  role: string;
  status: string;
}

interface EngineVisibleEnemy {
  activeQuarantines?: number;
  agencyRole?: string;
  detectedOutbreakHubs?: number;
  factionId: string;
  knownStrain?: { signature: number; vectors: { airborne: number; asymptomatic_stealth: number; drug_resistance: number; waterborne: number }; virulence: number } | null;
  name: string;
  publicTrust?: number;
  sequencedSignature?: number;
  side: string;
}

interface EngineVisibleAlly {
  agencyRole: string;
  containmentMedals: number;
  factionId: string;
  genomeCoverageGap: number;
  hasGenomeData: boolean;
  livesSaved: number;
  name: string;
  patentCredit: number;
  publicTrust: number;
  vaccineReady: boolean;
}

interface EngineEvent {
  coverage?: number;
  detail: string;
  doses?: number;
  factionId?: string;
  hubId?: string | null;
  kind: string;
  level?: number;
  minted?: number;
  progress?: number;
  tick: number;
  vector?: string;
}

interface EngineExtra {
  agencyRole?: string;
  antigenicDrift?: number;
  collapseThreshold: number;
  colonizedHubCount?: number;
  detectedOutbreakHubs?: number;
  epiModel: { R_eff: Record<string, { R_0: number; R_eff: number; R_effIfQuarantined?: number; hubId: string; quarantineDeltaR?: number; supercritical: boolean; [k: string]: any }>; coldChainFrontier?: string[]; doseImpact?: Record<string, { coldChainIntegrity: number; efficacy: number; hubId: string; immunizedPerDose: number; livesSavedPerDose: number; treatedPerDose: number; weightedPriority: number; [k: string]: any }>; escapeByHub?: Record<string, { escapeScore: number; hostDensity: number; hubId: string; quarantineTicks: number; surgeLeverage: number; surveillanceDetected: boolean; susceptibleShare: number; transitDegree: number; type: string; unguarded: boolean; [k: string]: any }>; escapeGradient?: Array<{ escapeScore: number; hostDensity: number; hubId: string; quarantineTicks: number; surgeLeverage: number; surveillanceDetected: boolean; susceptibleShare: number; transitDegree: number; type: string; unguarded: boolean; [k: string]: any }>; importationRisk?: Record<string, { corridorDegree: number; hubId: string; incomingFlux: number; outgoingFlux: number; topSourceId: string | null; [k: string]: any }>; [k: string]: any };
  genomeSignature?: number;
  globalCollapse: number;
  globalCollapsed: boolean;
  homeLabId?: string;
  infectedShare?: number;
  knownStrain?: { signature: number; vectors: { airborne: number; asymptomatic_stealth: number; drug_resistance: number; waterborne: number; [k: string]: any }; virulence: number; [k: string]: any } | null;
  metrics: Record<string, number>;
  monitoredHubCount?: number;
  overflowingHubs?: number;
  sequencedSignature?: number;
  side: string;
  suppressionTicks?: number;
  unguardedHubCount?: number;
  vaccineGeneration?: number;
  vectors?: { airborne: number; asymptomatic_stealth: number; drug_resistance: number; waterborne: number; [k: string]: any };
  virulence?: number;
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
