// Auto-generated strict TypeScript contract for engine family: ecological-dominion (Ecological Dominion)
// Inspected 12 world(s) and 9 simulated tick(s).

/** Legal worker specialist roles for `ctx.delegate(role, ...)` in `ecological-dominion`. */
type WorkerRole = 'forager' | 'hunter' | 'brood_queen';

/**
 * Legal action types for `ctx.act(type, params)` in `ecological-dominion`:
 * - `burrow`: params(meta; meta: { unburrow })
 * - `forage`
 * - `form_symbiosis`: params(target)
 * - `hunt`: params(target, to)
 * - `mark_pheromone`: params(item, meta, target; meta: { kind })
 * - `migrate`: params(amount, target, to)
 * - `mutate_trait`: params(item, target)
 * - `spawn_brood`: params(amount, meta, target, to; meta: { upgradeNest })
 * - `message`: params(message, meta, target; meta: { kind })
 */
type ActionType = 'burrow' | 'forage' | 'form_symbiosis' | 'hunt' | 'mark_pheromone' | 'migrate' | 'mutate_trait' | 'spawn_brood' | 'message';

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

/** Exact resource keys for `ecological-dominion` (no index signature: typos are compile-time errors). */
interface EngineResources {
  biomass: number;
  broods: number;
  genes: number;
  nests: number;
  population: number;
  territories: number;
}

interface EngineNode {
  ashBoostTicks: number;
  biomass: number;
  biome: string;
  controller: string | null;
  hazard: number;
  id: string;
  maxBiomass: number;
  mutagen: number;
  name: string;
  neighbors: string[];
  nest: { level: number; owner: string } | null;
  occupied: boolean;
  pheromones: Record<string, { kind: string; strength: number }>;
  regenRate: number;
}

interface EngineUnit {
  biome: string;
  burrowed: boolean;
  freshlyEntered: boolean;
  habitatId: string;
  id: string;
  maxPop: number;
  neighbors: string[];
  population: number;
  venomTicks: number;
}

interface EngineVisibleEnemy {
  biome: string;
  burrowed: boolean;
  factionId: string;
  habitatId: string;
  id: string;
  inMyHabitat: boolean;
  personality: string;
  population: number;
  speciesType: string;
  symbiotic: boolean;
}

interface EngineVisibleAlly {
  biome: string;
  burrowed: boolean;
  factionId: string;
  habitatId: string;
  id: string;
  inMyHabitat: boolean;
  personality: string;
  population: number;
  speciesType: string;
  symbiotic: boolean;
}

interface EngineEvent {
  habitatId: string | null;
  kind: string;
  text: string;
  tick: number;
}

interface EngineExtra {
  activeSymbiosis: string[];
  bioField: { habitats: Record<string, { biomassUtilization: number; biome: string; carryingCapacity: number; habitatId: string; headroom: number; logisticGrowthRate: number; lvEquilibrium: string; netBiomassDelta: number; observedPopulation: number; occupied: boolean; pheromoneGradient: any; predatorPreyRatio: number; saturationRatio: number; sustainableYieldBand: boolean; [k: string]: any }>; nextSeason: string; recommendedTrait: string; season: string; traitFitnessMatrix: { armor: { affordable: boolean; climateSurvivalLift: number; competitorMatchupLift: number; cost: any; currentLevel: number; liftPerGeneCost: number; marginalFitnessLift: number; maxLevel: number; trait: string; [k: string]: any }; camouflage: { affordable: boolean; climateSurvivalLift: number; competitorMatchupLift: number; cost: any; currentLevel: number; liftPerGeneCost: number; marginalFitnessLift: number; maxLevel: number; trait: string; [k: string]: any }; hive_sense: { affordable: boolean; climateSurvivalLift: number; competitorMatchupLift: number; cost: any; currentLevel: number; liftPerGeneCost: number; marginalFitnessLift: number; maxLevel: number; trait: string; [k: string]: any }; speed: { affordable: boolean; climateSurvivalLift: number; competitorMatchupLift: number; cost: any; currentLevel: number; liftPerGeneCost: number; marginalFitnessLift: number; maxLevel: number; trait: string; [k: string]: any }; venom: { affordable: boolean; climateSurvivalLift: number; competitorMatchupLift: number; cost: any; currentLevel: number; liftPerGeneCost: number; marginalFitnessLift: number; maxLevel: number; trait: string; [k: string]: any }; [k: string]: any }; [k: string]: any };
  knownFactions: Array<{ id: string; personality: string; speciesType: string; [k: string]: any }>;
  morale: number;
  moraleEffectiveness: number;
  moraleTier: string;
  nextSeason: string;
  nextTraitCosts: { armor: { biomass: number; genes: number; nextLevel: number; [k: string]: any }; camouflage: { biomass: number; genes: number; nextLevel: number; [k: string]: any }; hive_sense: { biomass: number; genes: number; nextLevel: number; [k: string]: any }; speed: { biomass: number; genes: number; nextLevel: number; [k: string]: any }; venom: { biomass: number; genes: number; nextLevel: number; [k: string]: any }; [k: string]: any };
  objectiveBiome: string;
  pendingSymbiosisOffers: Array<{ fromFactionId: string; offeredTick: number; [k: string]: any }>;
  pheromoneSignals: Array<{ intensity: number; kind: string; ownTrail: boolean; viaNeighborId: string; [k: string]: any }>;
  season: string;
  secretAgenda: { bonusPoints: number; completed: boolean; completedTick: number | null; description: string; id: string; progress: number; target: number; title: string; [k: string]: any };
  spawnCostBase: number;
  speciesType: string;
  ticksUntilSeasonChange: number;
  traits: { armor: number; camouflage: number; hive_sense: number; speed: number; venom: number; [k: string]: any };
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
