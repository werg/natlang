export type BotRole = 'vanguard' | 'striker' | 'tactician'
export type Team = 'blue' | 'red'
export type MechModule = 'cloak' | 'mine' | 'turret' | 'reflect'

/** Identity and capabilities of a single arena combat bot. */
export type BotProfile = {
  id: string
  name: string
  team: Team
  role: BotRole
  /** Currently equipped programmatic mech module, if any. */
  module: MechModule | null
  /** Short summary of role weapons, abilities, and equipped module. */
  kit: string
}

/** One bot's performance metrics from a round or live match snapshot. */
export type BotStats = {
  id: string
  name: string
  team: Team
  role: BotRole
  module: MechModule | null
  hp: number
  maxHp: number
  alive: boolean
  damageDealt: number
  damageTaken: number
  shotsFired: number
  shotsHit: number
  accuracy: number
  leadShots: number
  bankShotHits: number
  crossfireHits: number
  dodgesTriggered: number
  healingDone: number
  empLanded: number
  shieldAbsorbed: number
  moduleUses: number
  shotsReflected: number
  mineHits: number
  turretDamage: number
  cloakCrits: number
  portalWarps: number
  conduitBursts: number
  coverTicks: number
  beaconTicks: number
  overchargeTicks: number
  kills: number
  deaths: number
  errors: string[]
}

/** Compact match telemetry shared with coaches and the code forge. */
export type MatchTelemetry = {
  round: number
  tier: number
  tierName: string
  arenaId: string
  arenaName: string
  tick: number
  winner: Team | 'draw' | null
  reason: string
  score: { blue: number; red: number; goal: number }
  beaconOwner: Team | null
  intactPillars: number
  blueStrategyNotes: string[]
  blue: BotStats[]
  red: BotStats[]
  highlights: string[]
}

/** A targeted rewrite instruction for one bot in a squad. */
export type BotRewriteTask = {
  /** Exact bot id (e.g. "blue-vanguard", "blue-striker", or "blue-tactician"). */
  botId: string
  /** Concrete tactical behavior this bot's script should implement. */
  directive: string
}

/** Coach's translation of a player's natural-language order into bot rewrites. */
export type CoachPlan = {
  /** One to three concrete bot rewrite tasks addressing the player's order. */
  tasks: BotRewriteTask[]
  /** Punchy squad radio callout confirming the tactical adjustment, at most 14 words. */
  callout: string
}

/** Result of forging a bot's TypeScript decideAction body. */
export type ForgedCode = {
  /** Complete TypeScript body for async function decideAction(ctx: BotCtx): Promise<BotAction>. */
  code: string
  /** Short tactical label for the changelog (e.g. "Cloak ambush + portal flank on Cipher"), at most 12 words. */
  summary: string
  /** One-sentence battle cry or status line from the bot, at most 14 words. */
  voiceLine: string
}

/** Rival Coach's between-round counter-evolution plan and rewritten TypeScript body. */
export type RivalEvolution = {
  /** Exact Crimson bot id to evolve: "red-vanguard", "red-striker", or "red-tactician". */
  botId: string
  /** Short diagnosis of how Blue pressured Crimson in the previous round, at most 18 words. */
  diagnosis: string
  /** Counter-strategy summary for the HUD evolution card, at most 14 words. */
  counterSummary: string
  /** Sharp in-character taunt from the Crimson Rival Captain referencing Blue's actual tactic or loadout, at most 18 words. */
  taunt: string
  /** Complete TypeScript body for async function decideAction(ctx: BotCtx): Promise<BotAction>. */
  code: string
}

/** Arena broadcast commentary line. */
export type CommentatorLine = {
  /** Energetic single-sentence cyber-colosseum broadcast callout, at most 20 words. */
  line: string
  /** Intensity tag for UI styling. */
  tone: 'hype' | 'tactical' | 'dramatic'
}

/** Generative Custom Arena layout synthesized by mind/arena_forge.nl. */
export type ArenaPillarSpec = {
  x: number
  y: number
  radius: number
  hp: number
}

export type ArenaPadSpec = {
  label: string
  x: number
  y: number
  radius: number
}

export type ArenaPortalPairSpec = {
  label: string
  ax: number
  ay: number
  bx: number
  by: number
}

export type ArenaConduitSpec = {
  x: number
  y: number
}

export type ArenaBeamSpec = {
  pivotX: number
  pivotY: number
  length: number
  startAngle: number
  angularSpeed: number
  cycleTicks: number
  activeTicks: number
}

export type ArenaSpec = {
  /** Short memorable colosseum name (2 to 4 words). */
  name: string
  /** Visual flavor tag (e.g. "cyber", "crimson", "volt", "void", "solar"). */
  theme: 'cyber' | 'crimson' | 'volt' | 'void' | 'solar'
  /** One-sentence tactical summary of the arena layout, at most 20 words. */
  description: string
  /** Center or offset Relay Beacon position (keep x in 300..660, y in 160..440). */
  beacon: { x: number; y: number; radius: number }
  /** 3 to 8 destructible cover pillars (keep x in 200..760, y in 75..525, radius 20..34). */
  pillars: ArenaPillarSpec[]
  /** 1 to 3 Overcharge pads (keep x in 240..720, y in 70..530, radius 36..48). */
  pads: ArenaPadSpec[]
  /** 0 to 2 paired Portal Teleporters (ax,ay <-> bx,by; keep x in 190..770, y in 75..525, at least 180u apart). */
  portalPairs: ArenaPortalPairSpec[]
  /** 0 to 4 Energy Conduits (shoot to trigger chain lightning; keep x in 230..730, y in 85..515). */
  conduits: ArenaConduitSpec[]
  /** 0 to 2 sweeping plasma hazard beams. */
  beams: ArenaBeamSpec[]
  /** Tick (350..800) when the shrinking Overtime Storm begins closing inward. */
  stormStartTick: number
}
