// Contract for a Circuit Arena combat bot routine.
// Your code is the body of: async function decideAction(ctx: BotCtx): Promise<BotAction>
// Return exactly ONE BotAction each call. Do not use infinite loops or host APIs.

type BotRole = 'vanguard' | 'striker' | 'tactician'
type Team = 'blue' | 'red'
type MechModule = 'cloak' | 'mine' | 'turret' | 'reflect'

interface Vec2 {
  x: number
  y: number
}

interface BotSnapshot {
  id: string
  name: string
  team: Team
  role: BotRole
  x: number
  y: number
  vx: number
  vy: number
  hp: number
  maxHp: number
  hpRatio: number
  alive: boolean
  radius: number
  range: number
  speed: number
  projSpeed: number
  fireCd: number
  abilityCd: number
  secondaryCd: number
  module: MechModule | null
  moduleCd: number
  shielded: number
  empSlowed: number
  overcharged: number
  cloaked: number
  reflecting: number
  portalCd: number
  hasLOS: boolean
  dist: number
}

interface PillarSnapshot {
  id: string
  x: number
  y: number
  radius: number
  hp: number
  maxHp: number
  intact: boolean
}

interface PadSnapshot {
  id: string
  label: string
  x: number
  y: number
  radius: number
  owner: Team | null
}

interface BeaconSnapshot {
  x: number
  y: number
  radius: number
  /** -100 (full red) to +100 (full blue). */
  control: number
  owner: Team | null
  contested: boolean
}

interface PortalSnapshot {
  id: string
  pairId: string
  label: string
  x: number
  y: number
  targetX: number
  targetY: number
  radius: number
}

interface ConduitSnapshot {
  id: string
  x: number
  y: number
  radius: number
  hp: number
  maxHp: number
  ready: boolean
  cooldown: number
  hasLOS: boolean
  dist: number
}

interface MineSnapshot {
  id: number
  ownerId: string
  team: Team
  x: number
  y: number
  radius: number
  armed: boolean
  ttl: number
}

interface TurretSnapshot {
  id: number
  ownerId: string
  team: Team
  x: number
  y: number
  hp: number
  maxHp: number
  range: number
  ttl: number
}

interface BeamHazardSnapshot {
  id: string
  x1: number
  y1: number
  x2: number
  y2: number
  active: boolean
  warning: boolean
  damage: number
}

interface HazardSnapshot {
  beams: BeamHazardSnapshot[]
  stormActive: boolean
  stormRadius: number
  stormCenter: Vec2
}

interface ProjectileSnapshot {
  id: number
  team: Team
  x: number
  y: number
  vx: number
  vy: number
  damage: number
  kind: 'scatter' | 'plasma' | 'rail' | 'emp' | 'turret'
  bouncesLeft?: number
  bankShot?: boolean
}

interface SignalSnapshot {
  fromId: string
  fromName: string
  tag: string
  x: number
  y: number
  tick: number
}

interface RaycastHit {
  clear: boolean
  hitKind: 'none' | 'pillar' | 'wall'
  hitId: string | null
  hitX: number
  hitY: number
  dist: number
}

interface LeadPointResult {
  targetId: string
  x: number
  y: number
  interceptTicks: number
  clearShot: boolean
  dist: number
}

interface IncomingThreat {
  id: number
  kind: 'scatter' | 'plasma' | 'rail' | 'emp' | 'turret'
  damage: number
  x: number
  y: number
  etaTicks: number
  missDist: number
  dodgeVec: { dx: number; dy: number }
}

interface CoverSpotResult {
  x: number
  y: number
  pillarId: string | null
  dist: number
  occluded: boolean
}

interface BankShotResult {
  targetId: string
  /** Fire here with ctx.fireAtPoint(bank.aimX, bank.aimY) to launch the ricochet bank-shot! */
  aimX: number
  aimY: number
  /** Exact reflection point on the arena energy barrier or intact crystal pillar. */
  bounceX: number
  bounceY: number
  surfaceKind: 'wall' | 'pillar'
  surfaceId: string
  totalDist: number
  leg1Dist: number
  leg2Dist: number
  /** True when direct line-of-sight to target is blocked by cover (ideal bank-shot opportunity). */
  directBlocked: boolean
  /** True for Rail/Plasma weapons that ricochet with +25% bonus damage. */
  supported: boolean
  /** Damage multiplier on ricochet impact (1.25). */
  bonusMultiplier: number
}

interface CrossfireResult {
  targetId: string
  /** Best angular separation in degrees (0..180) between self and an allied sightline on target. */
  angleDeg: number
  /** True when angleDeg > 75 and both self & ally hold clear flanking sightlines (+20% damage + pierces Vanguard shields!). */
  active: boolean
  /** Flanking ally id creating the widest crossfire angle, or null if solo. */
  allyId: string | null
  /** Recommended maneuver coordinate to establish a >90° crossfire pinch around target. */
  flankPoint: Vec2
  /** Damage multiplier when firing from this crossfire geometry (1.2 when active, 1.0 otherwise). */
  bonusMultiplier: number
}

interface FocusTargetResult {
  targetId: string
  name: string
  role: BotRole
  x: number
  y: number
  hp: number
  hpRatio: number
  crossfireDeg: number
  crossfireActive: boolean
  alliesInRange: number
  reason: string
}

interface EnemyPattern {
  botId: string
  name: string
  role: BotRole
  /** 0 (passive/kiting) to 1 (hyper-aggressive rusher). */
  aggressiveness: number
  /** Rolling average engagement distance in arena units. */
  avgRange: number
  /** Rolling lateral strafe tendency from -1 (counter-clockwise/left) to +1 (clockwise/right). */
  strafeBias: number
  /** True when this opponent fires predictive ballistic lead shots. */
  usesLeadShots: boolean
  /** True when this opponent prioritizes holding or contesting the Center Relay Beacon. */
  prefersBeacon: boolean
  /** Programmatic module activations per 10 seconds of combat. */
  moduleCadence: number
  /** Live kinematic behavior archetype for adaptive counter-scripts. */
  archetype: 'rusher' | 'sniper' | 'flanker' | 'anchor' | 'brawler' | 'balanced'
  /** Number of combat ticks sampled for this rival. */
  samples: number
}

interface BotGeomAPI {
  /** Exact analytical ray-pillar / ray-arena intersection from (x1, y1) to (x2, y2). */
  raycast(x1: number, y1: number, x2: number, y2: number): RaycastHit
  /** Quadratic ballistic intercept solver computing future (x, y) from target's live (vx, vy). Defaults projSpeed to ctx.self.projSpeed. */
  leadPoint(targetId: string, projSpeed?: number): LeadPointResult | null
  /** Projects active hostile projectiles along their velocity vectors to flag imminent hits & perpendicular dodge vectors. */
  incomingThreats(): IncomingThreat[]
  /** Computes optimal shadow-polygon cover point behind the nearest intact pillar occluding threatId. */
  coverSpot(threatId: string): CoverSpotResult | null
  /** Analytically solves 1-bounce mirror-image ricochet angles off outer energy barriers & intact crystal pillars (+25% dmg for Rail/Plasma). */
  bankShot(targetId: string): BankShotResult | null
}

interface BotSquadAPI {
  /** Computes live angular separation between self & allied sightlines on targetId (>75° grants +20% Crossfire Break & pierces Vanguard shields!). */
  crossfireAngle(targetId: string): CrossfireResult | null
  /** Deterministic shared squad target-locking across all living teammates. */
  focusTarget(): FocusTargetResult | null
}

interface BotIntelAPI {
  /** Real-time kinematic opponent-behavior classifier for in-match adaptive counter-scripts. */
  enemyPattern(botId: string): EnemyPattern | null
  /** All currently tracked enemy kinematic behavior profiles. */
  allPatterns(): EnemyPattern[]
}

interface BotState {
  count?: number
  mode?: string
  lastTargetId?: string | null
  [key: string]: unknown
}

type BotAction =
  | { kind: 'move'; x: number; y: number; note?: string }
  | { kind: 'fire'; targetId: string; note?: string }
  | { kind: 'firePoint'; x: number; y: number; note?: string }
  | { kind: 'dash'; x: number; y: number; note?: string }
  | { kind: 'shield'; note?: string }
  | { kind: 'heal'; allyId: string; note?: string }
  | { kind: 'emp'; targetId: string; note?: string }
  | { kind: 'cover'; threatId: string; note?: string }
  | { kind: 'cloak'; note?: string }
  | { kind: 'dropMine'; x: number; y: number; note?: string }
  | { kind: 'deployTurret'; note?: string }
  | { kind: 'reflect'; note?: string }

interface BotCtx {
  /** Arena dimensions: width 960, height 600. Blue spawns west (x ~ 110), Red spawns east (x ~ 850). */
  arena: { width: number; height: number; id: string; name: string }
  tick: number
  maxTicks: number
  round: number
  score: { blue: number; red: number; goal: number }
  self: BotSnapshot
  /** Living teammates (excluding self). */
  allies: BotSnapshot[]
  /** Living visible enemy bots (cloaked enemies beyond 115u sensor range are hidden). */
  enemies: BotSnapshot[]
  /** Destructible cover pillars (check pillar.intact before using for cover). */
  pillars: PillarSnapshot[]
  /** Overcharge pads (+40% damage and faster cooldowns while held). */
  pads: PadSnapshot[]
  /** Center Relay Beacon: holding it earns victory points and heals squad. */
  beacon: BeaconSnapshot
  /** Paired warp teleporter pads that instantly teleport bots across the arena. */
  portals: PortalSnapshot[]
  /** Energy Conduits: shoot a ready conduit with fireAt(conduit.id) to trigger an AoE chain-lightning burst. */
  conduits: ConduitSnapshot[]
  /** Active proximity plasma mines on the arena floor. */
  mines: MineSnapshot[]
  /** Active deployed mini auto-turrets. */
  turrets: TurretSnapshot[]
  /** Active sweeping plasma beams and shrinking overtime storm ring. */
  hazards: HazardSnapshot
  /** Active enemy and allied projectiles currently in flight. */
  projectiles: ProjectileSnapshot[]
  /** Recent squad pings from teammates. */
  signals: SignalSnapshot[]
  /** Persistent JSON scratchpad kept across ticks for this bot (keep small). */
  state: BotState

  // --- Action builders (return the result of one of these) ---
  moveTo(x: number, y: number, note?: string): BotAction
  /** Fire weapon at an enemy bot id OR a ready Energy Conduit id. */
  fireAt(targetId: string, note?: string): BotAction
  /** Ballistic lead-shot: fire weapon directly toward arbitrary arena coordinates (x, y). */
  fireAtPoint(x: number, y: number, note?: string): BotAction
  /** Striker Blink Dash (instant 165u dash toward x,y when abilityCd === 0). */
  dashTo(x: number, y: number, note?: string): BotAction
  /** Vanguard Shield Wall (65% damage reduction when abilityCd === 0). */
  shield(note?: string): BotAction
  /** Tactician Repair Pulse (+28 HP to ally or self within 265u when abilityCd === 0). */
  heal(allyId: string, note?: string): BotAction
  /** Tactician EMP Snare (slows enemy & slows fire rate within 315u when secondaryCd === 0). */
  emp(targetId: string, note?: string): BotAction
  /** Move behind the nearest intact cover pillar opposite the threat enemy. */
  takeCover(threatId: string, note?: string): BotAction
  /** Equipped Module ('cloak'): 2.5s invisibility + 60% ambush crit on first shot (when module === 'cloak' && moduleCd === 0). */
  cloak(note?: string): BotAction
  /** Equipped Module ('mine'): Toss a proximity plasma mine near (x,y) that snares & blasts enemies (when module === 'mine' && moduleCd === 0). */
  dropMine(x: number, y: number, note?: string): BotAction
  /** Equipped Module ('turret'): Deploy a stationary auto-turret for 8 seconds (when module === 'turret' && moduleCd === 0). */
  deployTurret(note?: string): BotAction
  /** Equipped Module ('reflect'): 1.5s phase reflector bouncing incoming projectiles back at the shooter (when module === 'reflect' && moduleCd === 0). */
  reflect(note?: string): BotAction
  /** Broadcast a non-blocking squad signal to allies (still return a BotAction afterwards). */
  ping(tag: string, x: number, y: number): void

  // --- Kinodynamic, Ballistic & Raycast Geometry API ---
  geom: BotGeomAPI
  // --- Squad Formation & Crossfire Calculus API ---
  squad: BotSquadAPI
  // --- Real-Time Opponent-Behavior Classifier API ---
  intel: BotIntelAPI

  // --- Tactical query helpers ---
  dist(a: Vec2, b: Vec2): number
  hasLOS(a: Vec2, b: Vec2): boolean
  nearestEnemy(): BotSnapshot | null
  lowestEnemy(): BotSnapshot | null
  lowestAlly(includeSelf?: boolean): BotSnapshot | null
  nearestPad(): PadSnapshot | null
  nearestPortal(): PortalSnapshot | null
  nearestConduit(): ConduitSnapshot | null

  // --- Mid-match NatLang tactical judgment (powered by fast Tinker logprob scoring) ---
  /**
   * Ask the Tinker tactical cortex to choose among 2..5 finite strategy options.
   * Use a short stable key (e.g. "stance") and compact plain-object evidence.
   */
  decide<T extends string = string>(key: string, question: string, options: readonly T[], evidence?: Record<string, unknown>): Promise<T>
}
