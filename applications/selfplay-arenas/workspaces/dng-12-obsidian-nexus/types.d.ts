// Auto-generated strict TypeScript contract for engine family: dungeon-lords (Dungeon Lords: Asymmetric Architects vs Guild Swarms)
// Inspected 12 world(s) and 9 simulated tick(s).

/** Legal worker specialist roles for `ctx.delegate(role, ...)` in `dungeon-lords`. */
type WorkerRole = 'overlord' | 'guild' | 'arcanist' | 'trapmaster' | 'vanguard';

/**
 * Legal action types for `ctx.act(type, params)` in `dungeon-lords`:
 * - `advance`
 * - `arm_trap`
 * - `cast_curse`
 * - `cast_heal`
 * - `disarm_trap`
 * - `empower_boss`
 * - `fight`
 * - `lock_gate`
 * - `loot`
 * - `retreat`
 * - `sabotage_rival`
 * - `spawn_pack`
 * - `message`: params(actorId, from, item, message, meta, target, to; meta: { decoy, element, force, kind, packType })
 */
type ActionType = 'advance' | 'arm_trap' | 'cast_curse' | 'cast_heal' | 'disarm_trap' | 'empower_boss' | 'fight' | 'lock_gate' | 'loot' | 'retreat' | 'sabotage_rival' | 'spawn_pack' | 'message';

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

/** Exact resource keys for `dungeon-lords` (no index signature: typos are compile-time errors). */
interface EngineResources {
  activeMonsters?: number;
  activeShrines?: number;
  activeTraps?: number;
  blessingTicks?: number;
  bossHp?: number;
  bossMaxHp?: number;
  gold?: number;
  livingHeroes?: number;
  lockedGates?: number;
  mana: number;
  manaRegen?: number;
  maxMana?: number;
  onlineSensors?: number;
  potions?: number;
  relicsCarried?: number;
  relicsExtracted?: number;
}

interface EngineNode {
  blinded?: boolean;
  chest?: { confirmedDecoy?: boolean | null; decoyRevealed?: boolean; gold?: number; goldEstimate?: number; isDecoy?: boolean; looted: boolean } | null;
  connectedFrom?: string[];
  cursedTicks?: number;
  distFromEntrance: number;
  explored?: boolean;
  hasBoss?: boolean;
  id: string;
  kind?: string;
  lockedFrom?: string[];
  lockedNeighbors?: string[];
  monsterCount?: number;
  name?: string;
  neighbors?: string[];
  occupied?: boolean;
  relicPresent?: boolean;
  scoutedTrap?: { armed: boolean; element: string } | null;
  sensorOnline?: boolean | null;
  shrine?: { cursed: boolean; element: string; purified?: boolean } | null;
  tier: number;
  trap?: { armed: boolean; damage: number; element: string } | null;
  visibleHeroCount?: number | null;
}

interface EngineUnit {
  alive?: boolean;
  atk: number;
  carryingRelicId?: any;
  cls?: string;
  cursedTicks?: number;
  def?: number;
  element?: string;
  empoweredTicks?: number;
  hp: number;
  id: string;
  kind?: string;
  mana?: number;
  maxHp: number;
  maxMana?: number;
  name: string;
  packType?: string;
  phase?: number;
  roomId: string;
  shield?: number;
  stunnedTicks?: number;
  tier?: number;
}

interface EngineVisibleEnemy {
  atk?: number;
  carryingRelicId?: any;
  cls?: string;
  cursedTicks?: number;
  factionId?: string;
  hp: number;
  id: string;
  inSameRoom?: boolean;
  kind?: string;
  maxHp: number;
  name?: string;
  packType?: string;
  roomId: string;
  scouted?: boolean;
  tier?: number;
}

interface EngineVisibleAlly {
  alive: boolean;
  atk: number;
  carryingRelicId: any;
  cls: string;
  cursedTicks: number;
  def: number;
  hp: number;
  id: string;
  mana: number;
  maxHp: number;
  maxMana: number;
  name: string;
  roomId: string;
  stunnedTicks: number;
}

interface EngineEvent {
  affectedHeroes?: number;
  attackerFaction?: string;
  bonus?: string;
  combo?: string;
  damage?: number;
  element?: string;
  factionId?: string;
  from?: string;
  gold?: number;
  healerId?: string;
  heroId?: string;
  monsterId?: string;
  packType?: string;
  restored?: number;
  roomId?: string;
  stoleRelic?: any;
  stolenGold?: number;
  targetId?: string;
  tick: number;
  to?: string;
  type: string;
  untilTick?: number;
  victimFaction?: string;
  victimHero?: string;
}

interface EngineExtra {
  actionCosts?: { arm_decoy_trap: number; arm_trap: number; cast_curse: number; empower_boss: number; lock_gate: number; [k: string]: any };
  bossAlive: boolean;
  bossKnown?: boolean;
  bossPhase: number | null;
  bossRoomId: string | null;
  decoyRoomIds?: string[];
  exploredCount?: number;
  guildIds?: string[];
  modifiers: { bossCoopBonus: number; relicExtractBonus: number; sabotageBonus: number; sensorJamBonus: number; shrinePurifyBonus: number; [k: string]: any };
  morale: number;
  moraleEffectiveness: number;
  moraleTier: string;
  overlordId?: string;
  packCosts?: { goblins: number; golems: number; mimic: number; skeletons: number; wraiths: number; [k: string]: any };
  rivalGuildIds?: string[];
  role: string;
  secretAgenda: { bonusPoints: number; completed: boolean; completedTick: any; description: string; id: string; progress: number; target: number; title: string; [k: string]: any };
  tacticalSim: { bossPhaseThresholds: { bossHp?: number; bossShield?: number; currentPhase: number | null; hpUntilNextPhase: number | null; known?: boolean; phase2Hp?: number; phase2HpRatio: number; phase3Hp?: number; phase3HpRatio: number; [k: string]: any }; chokepointCentrality?: Record<string, { centrality: number; degree: number; distFromEntrance: number; killboxScore: number; shortestPathHits: number; unlockedDegree: number; [k: string]: any }>; escapePathLength?: Record<string, number>; expectedLootPerHpLoss?: Record<string, number>; partyDps: number; partyDpsByRoom: Record<string, number>; partyEhp: number; partyEhpByRoom: Record<string, number>; role: string; roomEncounterSim?: Record<string, { defenderDps: number; defenderHp: number; killboxAdvantage: number; partyDps: number; partyEhp: number; ticksToWipeDefenders: number; ticksToWipeHeroes: number; visibleHeroes: number; [k: string]: any }>; roomEncounters?: Record<string, { enemyDps: number; enemyHp: number; escapeHops: number; expectedHpLoss: number; expectedLootPerHpLoss: number; expectedLootValue: number; survivable: boolean; ticksToClear: number; [k: string]: any }>; roomTrapDamage: Record<string, { armed: boolean; element: string; rawDamage: number; rogueDamage: number; statusEffect: string; tankDamage: number; [k: string]: any }>; [k: string]: any };
  totalRooms?: number;
  vaultRoomIds?: string[];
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
