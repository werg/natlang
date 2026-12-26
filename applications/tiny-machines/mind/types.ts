export type PilotName = 'Pip' | 'Roo' | 'Vex'

export type SkyTheme =
  | 'morning'
  | 'golden'
  | 'indigo'
  | 'amber'
  | 'storm'
  | 'crimson'
  | 'volcanic'
  | 'blizzard'

export type WeatherParticle = 'clear' | 'rain' | 'snow' | 'embers'

export type Pickup = {
  name: string
  free: number
  load: number
  flights: number
  vip?: boolean
  relic?: boolean
  relicSafe?: boolean
  fuelDrop?: boolean
  gust?: boolean
  lightning?: boolean
  cyclone?: boolean
  thermal?: boolean
  jetStreamTo?: boolean
  ashCloud?: boolean
  shielded?: boolean
  fuelCost?: number
}

export type PilotProfile = {
  name: PilotName
  role: string
  seats: number
  maxFuel: number
  special: string
  trust?: number
  traits?: string[]
}

export type DoctrineDraft = {
  /** Complete TypeScript body for `async function plan(ctx: PilotCtx): Promise<FlightOrder>`. */
  code: string
  /** Pilot's short in-character radio acknowledgment of the updated doctrine (max 14 words). */
  note: string
}

export type PlannedLeg = {
  pilot: PilotName
  action: 'pickup' | 'shield' | 'flare' | 'transfer' | 'refuel'
  island: string | null
  load: number
  fuel: number
  maxFuel: number
  reason: string
  vip?: boolean
  relic?: boolean
  fuelDrop?: boolean
  thermal?: boolean
  jetStream?: boolean
  ashCloud?: boolean
  transferTo?: string
  transferAmount?: number
  shielded?: boolean
  synergy?: boolean
  traits?: string[]
}

export type RadioLine = {
  pilot: PilotName
  line: string
}

export type RadioChatter = {
  /** One crisp in-character radio callout per pilot (max 14 words each), grounded in their planned leg. */
  lines: RadioLine[]
}

export type SortieSnapshot = {
  mission: string
  turn: number
  saved: number
  total: number
  lost: number
  vipSaved: number
  relicsSaved?: number
  synergyCombos?: number
  thermalsRidden?: number
  jetStreamsRidden?: number
  fuelTransfers?: number
  cyclonesBroken?: number
  shieldCharges: number
  flareCharges: number
  fuel: Record<string, number>
  missedIslands: string[]
  lastTurnSummary: string
}

export type DebriefReport = {
  /** One-sentence root-cause diagnosis of what went wrong or nearly failed. */
  diagnosis: string
  /** Which pilot's doctrine should be upgraded to prevent this failure. */
  targetPilot: PilotName
  /** A crisp actionable Radio Directive to teach targetPilot. */
  proposedDirective: string
  /** Short tactical coaching tip for the player (max 18 words). */
  tip: string
}

export type PilotMemorySummary = {
  pilot: PilotName
  role: string
  trust: number
  traits: string[]
  sorties: number
  saves: number
  synergies: number
  closeCalls: number
  stormHits: number
  thermals: number
  recentMemories: string[]
  standingDirectives: string[]
}

export type PilotProposalDraft = {
  /** Pilot making the autonomous self-upgrade request. */
  pilot: PilotName
  /** Short in-character pitch referencing their lived memories/traits (max 22 words). */
  pitch: string
  /** Concrete Radio Directive to compile into TypeScript doctrine code. */
  directive: string
  /** Tactical reason this tweak improves wing performance (max 20 words). */
  rationale: string
}

export type IslandSpec = {
  id: string
  name: string
  dist: number
  biome: string
}

export type ForgedIslandBed = {
  /** Island slug: 'pine-peak' | 'honey-hill' | 'rose-rock' | 'frost-point' | 'coral-spire' | 'amber-mesa'. */
  islandId: string
  /** Stranded puffs on this island (0..4; total across all islands should be 8..16). */
  puffs: number
  /** Last safe turn before stormfall (1..8; inner islands >= 1, outer islands >= 2). */
  deadline: number
  /** True if a VIP Stranded Medic is here (+1 Aegis Dome charge when rescued). */
  vip: boolean
  /** True if a Fragile Relic Crate is here (+300 score when lifted gently or escorted by Vex). */
  relic: boolean
  /** True if an Emergency Fuel Canister drop (+2 fuel) is staged here (best on outer islands). */
  fuelDrop: boolean
}

export type ForgedMissionDraft = {
  /** Dramatic bespoke mission title (2-5 words). */
  name: string
  /** Concise 1-sentence tactical subtitle describing the weather & cargo challenge. */
  subtitle: string
  /** Vivid 1-2 sentence Mission Control briefing matching the player's prompt. */
  briefing: string
  /** Sky palette theme: 'morning' | 'golden' | 'indigo' | 'amber' | 'storm' | 'crimson' | 'volcanic' | 'blizzard'. */
  theme: SkyTheme
  /** Ambient weather particles: 'clear' | 'rain' | 'snow' | 'embers'. */
  weatherParticle: WeatherParticle
  /** Starting Vex Aegis Dome charges (1..4). */
  shieldCharges: number
  /** Starting Pip Rescue Flare charges (1..3). */
  flareCharges: number
  /** All 6 island cargo configurations. */
  beds: ForgedIslandBed[]
  /** Rotating gust island slugs per turn (length 6..8, or empty). */
  gust: (string | null)[]
  /** Rotating lightning island slugs per turn (length 6..8, or empty). */
  lightning: (string | null)[]
  /** Rotating Cyclone Cell island slugs per turn (length 6..8, use nulls on calm turns so mission stays solvable). */
  cyclone: (string | null)[]
  /** Rotating tailwind island slugs per turn (length 6..8). */
  tailwind: (string | null)[]
  /** Rotating golden Thermal Updraft island slugs per turn (length 6..8). */
  thermal: (string | null)[]
}
