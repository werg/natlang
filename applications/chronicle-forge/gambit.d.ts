// Chronicle Forge — Native TypeScript Runtime Contract for Hero Gambits & Dungeon Master AI Doctrines.
// Every hero Gambit is the body of: async function decideTurn(ctx: GambitCtx): Promise<GambitAction>
// Every DM doctrine is the body of: async function decideMonster(ctx: DungeonMasterCtx): Promise<MonsterAction>

type HeroId = 'seraphina' | 'orin' | 'kira' | 'bram'
type HeroRole = 'paladin' | 'arcanist' | 'ranger' | 'alchemist'
interface GambitState {
  [key: string]: unknown
}

type TileKind =
  | 'floor'
  | 'wall'
  | 'pillar'
  | 'lava'
  | 'acid'
  | 'water'
  | 'oil'
  | 'ice'
  | 'keg'
  | 'prism'
  | 'time_rift'
  | 'shrine'
  | 'chest'
  | 'snare'
  | 'temporal_snare'

interface Pos {
  x: number
  y: number
}

interface StatusEffects {
  frozen?: number
  acid?: number
  burn?: number
  taunt?: number
  shield?: number
  smoke?: number
  snared?: number
  blind?: number
  shocked?: number
  brittle?: number
}

interface HeroInfo {
  id: 'seraphina' | 'orin' | 'kira' | 'bram'
  name: string
  role: 'paladin' | 'arcanist' | 'ranger' | 'alchemist'
  x: number
  y: number
  hp: number
  maxHp: number
  mana: number
  maxMana: number
  ap: number
  armor: number
  attackPower: number
  attackRange: number
  moveRange: number
  alive: boolean
  cooldowns: Record<string, number>
  statuses: StatusEffects
  relics: string[]
  unlockedSkills: string[]
  upgradedSkills: string[]
}

interface MinibossTraitInfo {
  id: string
  name: string
  mechanic: string
  description: string
}

interface EnemyInfo {
  id: string
  kind: string
  name: string
  x: number
  y: number
  hp: number
  maxHp: number
  armor: number
  attackPower: number
  attackRange: number
  moveRange: number
  boss: boolean
  elite?: boolean
  phase?: number
  trait?: MinibossTraitInfo | null
  alive: boolean
  statuses: StatusEffects
  intent: TelegraphInfo | null
}

interface TileInfo {
  x: number
  y: number
  kind: TileKind
  hp?: number
  charges?: number
  opened?: boolean
}

interface HazardInfo {
  x: number
  y: number
  kind: 'lava' | 'acid' | 'snare' | 'temporal_snare' | 'time_rift'
}

interface PartySetupIntent {
  id: string
  heroId: 'seraphina' | 'orin' | 'kira' | 'bram'
  heroName: string
  /** Tactical setup kind: e.g. 'freeze', 'acid', 'oil', 'keg_push', 'prism_line', 'knockback', 'shock', 'burn'. */
  kind: string
  targetId?: string | null
  tile: Pos
  turn: number
  consumedBy?: string | null
}

interface PartyComboApi {
  /** Post a structured Setup Intent so later-acting heroes can search for exact 2-Hero Combo Finishers (+30% dmg + Bond XP). */
  declareSetup(kind: string, targetId?: string | null, tile?: Pos | null): PartySetupIntent
  /** Inspect active unconsumed Setup Intents posted by OTHER heroes (optionally filtered by kind). */
  setups(kind?: string): PartySetupIntent[]
}

interface KegPreview {
  x: number
  y: number
  blastTiles: Pos[]
  enemiesInBlast: Array<{ id: string; name: string; x: number; y: number; pushTo: Pos; pushHit: string }>
  heroesInBlast: Array<{ id: string; name: string; x: number; y: number }>
  chainKegs: Pos[]
}

interface PrismRayPreview {
  dx: number
  dy: number
  tiles: Pos[]
  hitEnemies: Array<{ id: string; name: string; x: number; y: number }>
  hitKegs: Pos[]
}

interface PrismPreview {
  prism: Pos
  entryTiles: Pos[]
  rays: PrismRayPreview[]
  enemiesHit: Array<{ id: string; name: string; x: number; y: number }>
  kegsHit: Pos[]
}

interface TelegraphInfo {
  sourceId: string
  sourceName: string
  skill: string
  damage: number
  effect?: string | null
  tiles: Pos[]
  targetHeroId?: string | null
}

interface ChestInfo {
  x: number
  y: number
  opened: boolean
}

interface ShrineInfo {
  x: number
  y: number
  charges: number
}

interface BondInfo {
  id: string
  name: string
  heroes: [string, string]
  count: number
  level: number
  perk: string
  bonusDamage: number
}

type HeroSkillName =
  | 'taunt_guard'
  | 'shield_bash'
  | 'radiant_aegis'
  | 'solar_flare'
  | 'frost_nova'
  | 'arcane_bolt'
  | 'blink_step'
  | 'chain_lightning'
  | 'piercing_arrow'
  | 'snare_trap'
  | 'volley'
  | 'frost_arrow'
  | 'healing_elixir'
  | 'acid_flask'
  | 'smoke_bomb'
  | 'alchemist_fire'

type GambitAction =
  | { kind: 'move'; x: number; y: number }
  | { kind: 'attack'; targetId?: string; x?: number; y?: number }
  | { kind: 'skill'; name: HeroSkillName; targetId?: string; x?: number; y?: number }
  | { kind: 'use_shrine' }
  | { kind: 'open_chest' }
  | { kind: 'guard' }

interface ActionPreview {
  /** Whether the candidate action is currently legal (in range, off cooldown, enough mana, passable). */
  legal: boolean
  reason?: string
  /** Exact total damage dealt to enemies (including Shatter, Corrosive, Brittle, Ice Skid 2x, Chain Shock, Inferno, hazard push). */
  totalDamage: number
  /** Number of enemies slain by this action. */
  kills: number
  /** Total HP healed on self or allies. */
  healingDone: number
  /** Total shield gained by self and allies. */
  shieldGained: number
  /** Named elemental / synergy reactions triggered (e.g. 'CHAIN_SHOCK', 'RAGING_INFERNO', 'ICE_SKID', 'BRITTLE_CRYSTAL', 'SHATTER', 'CORROSIVE_BARRAGE', 'VAPOR_BLAST', 'KEG_DOMINO', 'PRISM_DEFLECT', 'COORDINATED_FINISHER'). */
  reactionsTriggered: string[]
  /** Number of Alchemical Kegs detonated (including chain dominoes!). */
  kegsDetonated: number
  /** Number of Arcane Reflector Prism 90-degree beam deflections triggered. */
  prismDeflections: number
  /** Number of 2-Hero Coordinated Setup -> Finisher combos (+30% dmg + Bond XP) triggered. */
  coordinatedFinishers: number
  /** Number of enemies hit by friendly fire from a shifted enemy telegraph! */
  friendlyFireHits: number
  /** Hazards or collision targets struck by knockback/movement (e.g. 'lava', 'acid', 'keg', 'prism', 'pillar', 'wall', 'unit', 'oil', 'time_rift', 'snare', 'temporal_snare'). */
  hazardsHit: string[]
  /** Number of enemy telegraphs shifted or redirected by knockback/taunt. */
  telegraphsShifted: number
  /** Number of enemy telegraphs cancelled via freeze or kill. */
  telegraphsCancelled: number
  /** Expected incoming telegraph + standing hazard damage on self after this action resolves. */
  selfDangerAfter: number
  /** Change in expected incoming telegraph damage across allies (negative means allies became safer). */
  allyDangerDelta: number
  /** Self position after this action. */
  endPos: Pos
  /** Predicted knockback / ice-skid trajectory tiles if this action pushes an enemy. */
  skidPath: Pos[]
  /** Connected elemental tiles lit up if this action triggers Chain Electroshock or Raging Inferno. */
  chainTiles: Pos[]
  /** Deflected 90-degree beam tiles if this action shoots an Arcane Reflector Prism. */
  prismRays: Pos[]
}

interface ElementalCluster {
  id: string
  kind: 'water' | 'oil' | 'ice' | 'acid'
  tiles: Pos[]
  size: number
  center: Pos
  /** Living enemies currently standing on a tile in this cluster. */
  enemiesInside: Array<{ id: string; name: string; x: number; y: number; hp: number }>
  /** Living heroes currently standing on a tile in this cluster. */
  heroesInside: Array<{ id: string; name: string; x: number; y: number }>
  /** Living enemies outside the cluster who can be pushed into it with a single cardinal knockback. */
  enemiesOnePushAway: Array<{
    enemyId: string
    enemyName: string
    x: number
    y: number
    pushFrom: Pos
    entryTile: Pos
    stepsNeeded: number
  }>
  /** Hero skills that trigger this cluster's elemental reaction. */
  triggerSkills: HeroSkillName[]
  reactionName: string
}

interface TelegraphShiftOpportunity {
  enemyId: string
  enemyName: string
  skill: string
  damage: number
  /** Tile adjacent to the enemy where a hero stands to push them along (dx, dy). */
  pushFrom: Pos
  dx: number
  dy: number
  /** Predicted landing position of the pushed enemy (including Frictionless Ice Skid). */
  landPos: Pos
  /** Whether the push slides across frictionless ice. */
  skid: boolean
  skidPath: Pos[]
  hazardHit: 'lava' | 'acid' | 'oil' | 'keg' | 'prism' | 'time_rift' | 'pillar' | 'wall' | 'unit' | 'snare' | 'temporal_snare' | 'none'
  /** Enemy telegraph tiles after the push delta is applied. */
  shiftedTiles: Pos[]
  /** Other monsters that will be struck by the redirected telegraph (friendly fire!). */
  friendlyFireTargets: Array<{ id: string; name: string; x: number; y: number }>
  /** Allied heroes (or self) saved from the original telegraph by this shift. */
  alliesCleared: Array<{ id: string; name: string; x: number; y: number }>
  /** Allied heroes newly placed in danger by this shift (avoid!). */
  alliesEndangered: Array<{ id: string; name: string; x: number; y: number }>
  /** True if self is already standing on pushFrom and can Shield Bash right now. */
  canExecuteNow: boolean
  /** Heuristic score ranking the value of this shift opportunity. */
  score: number
}

interface HeroSimApi {
  /** Exact 1-ply deterministic forward-model simulation of any legal GambitAction. */
  previewAction(action: GambitAction): ActionPreview
  /** Alias of previewAction(action) for multi-step utility search planners. */
  simulate(action: GambitAction): ActionPreview
  /** Enumerate high-value legal candidate actions for argmax-utility / beam-search planning. */
  legalActions(): GambitAction[]
}

interface ReactionsApi {
  /** Enumerate connected elemental clusters (water, oil, ice, acid) with enemies inside or 1 push away. */
  clusters(): ElementalCluster[]
}

interface TelegraphsApi {
  /** List exact knockback vectors that redirect an enemy's telegraph onto another monster or clear an endangered ally. */
  shiftOpportunities(): TelegraphShiftOpportunity[]
}

interface GambitCtx {
  /** The acting hero. */
  self: HeroInfo
  /** Living allied heroes (excluding self). */
  allies: HeroInfo[]
  /** Living enemies in the chamber. */
  enemies: EnemyInfo[]
  /** 11x9 chamber tile list. */
  tiles: TileInfo[]
  /** Active damaging hazard tiles (lava, acid, snare, time_rift). */
  hazards: HazardInfo[]
  /** Telegraphed enemy attacks landing on the upcoming enemy phase, plus .shiftOpportunities() knockback solver. */
  telegraphs: TelegraphInfo[] & TelegraphsApi
  /** Unopened treasure chests in the chamber. */
  chests: ChestInfo[]
  /** Active healing shrines with remaining charges. */
  shrines: ShrineInfo[]
  /** Active Alchemical Keg coordinates in the chamber (detonate for 3x3 oil+fire blast + outward push dominoes!). */
  kegs: Pos[]
  /** Active Arcane Reflector Prism coordinates in the chamber (90-degree beam split for arcane_bolt & piercing_arrow!). */
  prisms: Pos[]
  /** Active Party Synergy Bonds and levels. */
  bonds: BondInfo[]
  /** Current party elemental/synergy combo streak counter. */
  comboCounter: number
  /** Current dungeon floor (1..5). */
  floor: number
  /** Current round number (1+). */
  turn: number
  /** Persistent JSON scratchpad kept across turns for this hero. */
  state: GambitState

  /** Deterministic 1-ply forward-model physics simulator for combinatorial search & argmax-utility planning. */
  sim: HeroSimApi
  /** Connected elemental cluster reaction-graph analyzer (water, oil, ice, acid). */
  reactions: ReactionsApi
  /** Shared 2-Ply Party Combo Board: post Setup Intents & search allies' setups for +30% Coordinated Finishers + Bond XP. */
  party: PartyComboApi

  // Action constructors — return one of these from decideTurn(ctx)
  move(x: number, y: number): GambitAction
  /** Attack an enemy by targetId, or shoot/strike an Alchemical Keg by `{ x, y }` tile position! */
  attack(targetIdOrPos: string | Pos): GambitAction
  /** Cast a hero skill by name. Pass a target entity id or a `{ x, y }` tile coordinate (including Kegs or Prisms, or omit for self-centered skills). */
  skill(name: HeroSkillName, targetIdOrPos?: string | Pos): GambitAction
  useShrine(): GambitAction
  openChest(): GambitAction
  guard(): GambitAction

  /** Ask the Tinker Fast tactical cortex to choose among 2+ named options. */
  decide<T extends string = string>(key: string, question: string, options: readonly T[], evidence?: unknown): Promise<T>

  // Tactical geometry & query helpers
  dist(a: Pos, b: Pos): number
  tileAt(x: number, y: number): TileInfo | null
  isPassable(x: number, y: number): boolean
  isHazard(x: number, y: number): boolean
  inTelegraph(x: number, y: number): boolean
  /** Return all 4-connected tiles of `kind` starting from (x, y) — useful for water Chain Shock and oil Inferno pools. */
  connectedTiles(x: number, y: number, kind: TileKind): Pos[]
  /** Return a single reachable tile up to self.moveRange steps closer to (tx, ty), avoiding hazards when possible. */
  stepToward(tx: number, ty: number, avoidHazards?: boolean): Pos | null
  /** Return a reachable tile moving away from (tx, ty) and out of telegraphs/hazards. */
  stepAwayFrom(tx: number, ty: number): Pos | null
  /** Predict where `target` lands (and what it hits, including Frictionless Ice Skid or Alchemical Kegs!) if pushed `steps` tiles away from `from`. */
  knockbackPreview(
    from: Pos,
    target: Pos,
    steps?: number,
  ): { x: number; y: number; hit: 'lava' | 'acid' | 'oil' | 'keg' | 'prism' | 'time_rift' | 'pillar' | 'wall' | 'unit' | 'none'; skid?: boolean }
  /** Preview the 3x3 blast radius, outward domino pushes, and secondary chain kegs of an Alchemical Keg at `pos`. */
  kegPreview(pos: Pos): KegPreview | null
  /** Preview the 90-degree beam split rays, enemies hit around pillars, and kegs detonated when firing from `from` into an Arcane Prism at `prismPos`. */
  prismPreview(from: Pos, prismPos: Pos): PrismPreview | null
  nearestEnemy(): EnemyInfo | null
  lowestEnemy(): EnemyInfo | null
  /** Lowest HP-ratio living ally (optionally including self when includeSelf is true). */
  lowestAlly(includeSelf?: boolean): HeroInfo | null
  /** Check if skill is owned (starter or unlocked in Arcane Library), off cooldown, and hero has enough mana. */
  canUse(name: HeroSkillName): boolean
}

type MonsterAction =
  | { kind: 'telegraph'; skill: string; targetId?: string; x?: number; y?: number; moveX?: number; moveY?: number }
  | { kind: 'place_trap'; x: number; y: number; moveX?: number; moveY?: number }
  | { kind: 'move'; x: number; y: number }
  | { kind: 'guard' }

interface DmActionPreview {
  legal: boolean
  reason?: string
  heroesThreatened: number
  totalThreatDamage: number
  alliesInFriendlyFire: number
  telegraphTiles: Pos[]
  endsOnHazard: boolean
  endsOnElement: TileKind
  exposedToKnockback: boolean
  /** True when placing a Temporal Snare Rune threatens/blocks a hero's approach or kiting lane. */
  trapBlocksHero: boolean
  /** Hazard/keg/snare that a `grav_push` telegraph would shove a target hero into. */
  pushHazardHit: string
  endPos: Pos
}

interface DmSimApi {
  /** Exact 1-ply deterministic forward-model simulation of a MonsterAction. */
  previewAction(action: MonsterAction): DmActionPreview
  /** Alias of previewAction(action). */
  simulate(action: MonsterAction): DmActionPreview
}

interface DungeonMasterCtx {
  /** The monster currently planning its movement and next-turn telegraph. */
  self: EnemyInfo
  /** Living ally monsters (excluding self). */
  allies: EnemyInfo[]
  /** Living player heroes. */
  heroes: HeroInfo[]
  /** 11x9 chamber tile list. */
  tiles: TileInfo[]
  /** Active hazards. */
  hazards: HazardInfo[]
  /** Current floor (1..5). */
  floor: number
  /** Current round number. */
  turn: number
  /** True when The Chronomancer has entered Phase 2 Chrono-Shift with time_rift tiles. */
  phase2Active?: boolean
  /** Party pattern summary observed by the Dungeon Master from earlier floors. */
  partyProfile: {
    topDamageHero: string | null
    hazardKnockbacks: number
    healingDone: number
    freezeCount: number
    acidCombos: number
    elementalReactions?: number
    kegDetonations?: number
    prismDeflections?: number
    coordinatedFinishers?: number
    rangedKites?: number
  }
  /** Active Alchemical Keg coordinates (avoid standing next to kegs!). */
  kegs: Pos[]
  /** Active Arcane Reflector Prism coordinates. */
  prisms: Pos[]
  /** Persistent JSON scratchpad for the Dungeon Master. */
  state: GambitState

  /** Deterministic 1-ply forward-model simulator for MonsterAction evaluation. */
  sim: DmSimApi
  /** Connected elemental cluster analyzer (avoid standing on water/oil/ice traps!). */
  reactions: ReactionsApi

  /** Move (optional moveX/moveY) and lock a telegraphed attack/skill ('strike', 'aoe_blast', 'line_lance', or 'grav_push') against a target hero or tile. */
  telegraph(skill: string, targetIdOrPos?: string | Pos, movePos?: Pos | null): MonsterAction
  /** Lay a Temporal Snare Rune (`temporal_snare`) on an unoccupied floor tile within range 4 (roots & drains Mana from kiting/rushing heroes!). */
  placeTrap(x: number, y: number, movePos?: Pos | null): MonsterAction
  /** Telegraph a Gravitational Shove (`grav_push`) that knocks a target hero 2 tiles toward lava, acid, kegs, temporal snares, or time rifts! */
  pushHero(targetId: string, movePos?: Pos | null): MonsterAction
  move(x: number, y: number): MonsterAction
  guard(): MonsterAction

  dist(a: Pos, b: Pos): number
  tileAt(x: number, y: number): TileInfo | null
  isPassable(x: number, y: number): boolean
  isHazard(x: number, y: number): boolean
  connectedTiles(x: number, y: number, kind: TileKind): Pos[]
  stepToward(tx: number, ty: number, avoidHazards?: boolean): Pos | null
  stepAwayFrom(tx: number, ty: number): Pos | null
  nearestHero(): HeroInfo | null
  lowestHero(): HeroInfo | null
  heroByRole(role: 'paladin' | 'arcanist' | 'ranger' | 'alchemist'): HeroInfo | null
}
