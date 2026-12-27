// Cloudlift: Skyward Rescue — Typed Pilot Flight Doctrine Contract.
// Every pilot executes `async function plan(ctx: PilotCtx): Promise<FlightOrder>` in the native TypeScript V8 runtime.

type PilotId = 'Pip' | 'Roo' | 'Vex'
type FlightActionKind = 'pickup' | 'shield' | 'flare' | 'transfer' | 'refuel'

interface IslandInfo {
  /** Stable island slug: 'pine-peak' | 'honey-hill' | 'rose-rock' | 'frost-point' | 'coral-spire' | 'amber-mesa'. */
  id: string
  /** Zero-based island index (0..5). */
  index: number
  /** Human-readable island name (e.g. 'Pine Peak'). */
  name: string
  /** Total puffs currently stranded on this island. */
  left: number
  /** Puffs still unreserved after partnerPlans are accounted for. */
  free: number
  /** Flights remaining before the storm engulfs this island (1 means closing THIS turn!). */
  turnsLeft: number
  /** Ring distance: 1 for inner islands, 2 for outer islands. */
  dist: number
  /** Fuel required for this pilot to reach this island (accounts for tailwind, thermal speedBoost, and cyclone drag). */
  fuelCost: number
  /** True if ctx.fuel >= fuelCost. */
  canReach: boolean
  /** True if heavy gusts are blowing here (cuts Roo to 1 seat unless shielded). */
  gust: boolean
  /** True if a lightning storm cell blocks unshielded pickups here. */
  lightning: boolean
  /** True if a Cyclone Cell blocks unshielded pickups, adds +1 fuel drag, and rushes stormfall unless Vex shields it! */
  cyclone: boolean
  /** True if a tailwind corridor reduces fuel cost by 1 (min 1). */
  tailwind: boolean
  /** True if a golden Thermal Updraft is here (flying here grants +1 bonus fuel & +1 speed next turn!). */
  thermal: boolean
  /** True if flying here rides WITH the active Jet-Stream Corridor (0 fuel free slingshot +75 score!). */
  jetStreamTo: boolean
  /** True if the active Jet-Stream Corridor originates at this island. */
  jetStreamFrom: boolean
  /** True if flying from Base to this island crosses the Jet-Stream perpendicularly (severe crosswind shear!). */
  jetStreamCross: boolean
  /** True if a volcanic Ash-Cloud Visibility Mask shrouds this island (Pip recon or Vex Aegis clears it for +60!). */
  ashCloud: boolean
  /** Visibility status through ash clouds: 'clear' | 'obscured' | 'recon' (Pip lidar or Vex shield / radio recon). */
  visibility: 'clear' | 'obscured' | 'recon'
  /** True if a Mayday Distress Raft drifted onto this island, dynamically shifting coordinates & deadline. */
  drifted: boolean
  /** True if Vex is deploying an Aegis Weather Dome here this turn (neutralizes gust, lightning, cyclone & ash). */
  shielded: boolean
  /** True if a VIP Stranded Medic is here (+250 score & +1 Vex shield charge when rescued). */
  vip: boolean
  /** True if a Fragile Relic Crate is here (+300 bonus score if extracted gently or with Vex escort!). */
  relic: boolean
  /** True if extracting a Relic Crate here this turn will keep it intact (no unshielded gust/cyclone, or Vex escorting). */
  relicSafe: boolean
  /** True if an Emergency Fuel Canister drop is waiting here (+2 fuel mid-archipelago!). */
  fuelDrop: boolean
  /** Exact number of puffs this pilot would lift if executing pickIsland(id). */
  load: number
}

interface PartnerPlan {
  pilot: PilotId
  action: FlightActionKind
  islandId: string | null
  islandName: string | null
  load: number
  fuel: number
  maxFuel: number
  transferTo?: PilotId
  transferAmount?: number
}

interface WeatherInfo {
  gustIsland: string | null
  lightningIsland: string | null
  cycloneIsland: string | null
  tailwindIsland: string | null
  thermalIsland: string | null
  ashCloudIsland: string | null
  jetStreamFrom: string | null
  jetStreamTo: string | null
}

interface JetStreamCorridor {
  /** True if a high-altitude Jet-Stream Corridor ribbon is active on this turn. */
  active: boolean
  fromId: string | null
  toId: string | null
  fromName: string | null
  toName: string | null
  /** Unit east-west direction component of the jet stream. */
  ux: number
  /** Unit north-south direction component of the jet stream. */
  uz: number
  /** Heading of the jet stream ribbon in radians. */
  headingRad: number
  /** Wind speed magnitude inside the jet stream corridor. */
  speed: number
  /** Fuel cost when riding WITH the jet stream into toId (0 = free slingshot!). */
  slingshotFuelCost: number
  /** Score bonus awarded when riding WITH the jet stream into toId (+75). */
  scoreBonus: number
}

interface MaydayDriftForecast {
  fromId: string
  toId: string
  puffs: number
  deadlineDelta: number
}

interface AeroVector {
  fromId: string
  toId: string
  /** 3D east-west displacement (archipelago units). */
  dx: number
  /** 3D vertical altitude delta (archipelago units). */
  dy: number
  /** 3D north-south displacement (archipelago units). */
  dz: number
  /** 3D Euclidean distance between fromId and toId. */
  dist: number
  /** Horizontal flight bearing in radians: Math.atan2(dz, dx). */
  bearingRad: number
  /** Wind alignment dot product along flight heading (>0 tailwind/jet boost, <0 headwind drag). */
  windDot: number
  /** Lateral crosswind shear magnitude perpendicular to flight path (>=0; severe if crossing Jet-Stream). */
  crosswindLoad: number
  /** Exact fuel cost for this pilot to reach toId this turn (0 for 'base' or Jet-Stream slingshot!). */
  projectedFuel: number
  /** Normalized aerodynamic turbulence risk in [0, 1] (0.05 if shielded; high in gust/lightning/cyclone/ash/jet-cross). */
  turbulenceRisk: number
  /** Alignment relative to the active Jet-Stream Corridor: 'with' | 'against' | 'perpendicular' | 'none'. */
  jetAlignment: 'with' | 'against' | 'perpendicular' | 'none'
}

interface FuelIntegralLeg {
  islandId: string
  turn: number
  cost: number
  thermalBonus: number
  canisterBonus: number
  jetSlingshot: boolean
  fuelAfter: number
  feasible: boolean
}

interface FuelIntegralReport {
  routeIds: string[]
  /** True if fuel never drops below 0 along the multi-turn sortie sequence. */
  feasible: boolean
  /** Minimum fuel reserve remaining at touchdown across all legs (negative if infeasible). */
  minReserve: number
  /** Fuel remaining after completing all legs. */
  endFuel: number
  /** Total fuel spent across all legs. */
  totalCost: number
  /** Total bonus fuel gained from soaring through golden Thermal Updrafts along the route. */
  thermalGain: number
  /** Total bonus fuel restored from Emergency Fuel Canister drops along the route. */
  canisterRefill: number
  /** Total fuel units saved by riding Jet-Stream free slingshots along the route. */
  jetStreamSavings: number
  legs: FuelIntegralLeg[]
}

interface StormForecastEntry {
  turnsAhead: number
  turn: number
  gustIsland: string | null
  lightningIsland: string | null
  cycloneIsland: string | null
  /** Island predicted to intensify into a Cyclone Cell if lightning goes unshielded. */
  cycloneRiskIsland: string | null
  tailwindIsland: string | null
  thermalIsland: string | null
  ashCloudIsland: string | null
  jetStreamFrom: string | null
  jetStreamTo: string | null
  /** Scheduled Mayday Distress Raft drift between adjacent islands on this turn, if any. */
  maydayDrift: MaydayDriftForecast | null
  /** Island IDs whose storm deadline expires on this forecasted turn. */
  closingIslands: string[]
}

interface AeroAPI {
  /** Compute exact 3D spatial vector, line-averaged wind alignment, crosswind shear, fuel cost & turbulence risk between 'base' or any island IDs. */
  vector(fromId: string, toId: string): AeroVector
  /** Compute multi-hop round-trip fuel reserve feasibility across a 1-4 sortie flight plan (use 'base' or 'refuel' for a recharge leg). */
  fuelIntegral(routeIds: string[]): FuelIntegralReport
  /** Predict the next 1-4 turns of rotating gust, lightning, cyclone, thermal, tailwind, jet-stream, ash-cloud & Mayday Drift motion plus closing deadlines. */
  stormForecast(turnsAhead?: number): StormForecastEntry[]
  /** Query the active high-altitude Jet-Stream Corridor ribbon (default turnOffset 0 = this turn; riding WITH cuts fuel to 0!). */
  jetStream(turnOffset?: number): JetStreamCorridor
}

interface RadioPayload {
  islandId?: string | null
  targetId?: string | null
  pilot?: PilotId
  amount?: number
  fuel?: number
  urgency?: number
  reason?: string
  note?: string
  [key: string]: unknown
}

interface PilotState {
  [key: string]: unknown
}

interface RadioPacket {
  from: PilotId
  tag: string
  payload: RadioPayload
  turn: number
}

interface RadioAPI {
  /** Broadcast a structured typed radio packet to wingmates planning later this turn (e.g. 'aegis-lock', 'heavy-claim', 'flare-cover'). */
  broadcast(tag: string, payload?: RadioPayload): RadioPacket
  /** Read structured radio packets broadcast by wingmates this turn, optionally filtered by tag. */
  inbox(tag?: string): RadioPacket[]
}

interface FlightOrder {
  action: FlightActionKind
  islandId: string | null
  assistPartner?: PilotId
  transferTo?: PilotId
  transferAmount?: number
  reason?: string
}

interface PilotCtx {
  pilot: 'Pip' | 'Roo' | 'Vex'
  role: string
  turn: number
  fuel: number
  maxFuel: number
  seats: number
  /** +1 speed boost carried from soaring through a Thermal Updraft last turn (-1 fuel cost, min 1). */
  speedBoost: number
  /** Persistent Squad Trust level (0..100) built through Wingman Synergy Combos and safe rescues. */
  trust: number
  /** Earned dynamic Callsign Traits (e.g. 'Flare Ace', 'Cyclone Breaker', 'Relic Courier'). */
  traits: string[]
  /** Remaining Rescue Flares (Pip only; +1 turn deadline on target island). */
  flareCharges: number
  /** Remaining Aegis Weather Domes (Vex only; neutralizes gust, lightning & cyclone this turn AND +1 turn deadline). */
  shieldCharges: number
  islands: IslandInfo[]
  weather: WeatherInfo
  partnerPlans: PartnerPlan[]
  /** Active standing natural-language Radio Directives issued by the player. */
  directives: string[]
  /** Persistent small JSON state for this pilot across turns. */
  state: PilotState
  /** 3D Vector Aerodynamics, Multi-Turn Fuel-Integral & Storm Forecast API. */
  aero: AeroAPI
  /** Distributed Inter-Pilot Radio Consensus Protocol API. */
  radio: RadioAPI
  /** Fly to islandId and rescue up to ctx.seats puffs. */
  pickIsland(id: string, reason?: string): FlightOrder
  /** Vex only: deploy an Aegis Weather Dome on islandId (neutralizes gusts, lightning & cyclones + extends deadline). */
  shieldIsland(id: string, reason?: string): FlightOrder
  /** Pip only: launch a Rescue Flare at islandId (extends its storm deadline by +1 turn). */
  flareIsland(id: string, reason?: string): FlightOrder
  /** Execute a Mid-Air Wingman Assist on islandId for partner (Vex shields/escorts, Pip flares/supports, Roo heavy-lifts -> +150 Synergy Combo!). */
  assistPartner(partner: PilotId, id: string, reason?: string): FlightOrder
  /** Mid-Air Fuel Tanker Relay: siphon 1–2 fuel units mid-air to partner along a shared corridor or rendezvous island (+150 Synergy Combo!). */
  transferFuel(partnerId: PilotId | 'pip' | 'roo' | 'vex', amount: number, islandId?: string, reason?: string): FlightOrder
  /** Stay at Home Beacon Base and recharge fuel to maxFuel. */
  refuel(reason?: string): FlightOrder
  /** Ask the Tinker fast decision model to choose among 2+ string options using logprob scoring. */
  decide<T extends string = string>(key: string, question: string, options: readonly T[], evidence?: unknown): Promise<T>
}
