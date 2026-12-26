export type OfficerId = 'kael' | 'voss' | 'nora' | 'lyra'

export type SectorArchetype =
  | 'trade_outpost'
  | 'ion_nebula'
  | 'derelict_hulk'
  | 'pirate_ambush'
  | 'ancient_anomaly'
  | 'distress_beacon'
  | 'hypergate_dreadnought'

export interface OfficerCard {
  id: OfficerId
  name: string
  role: string
  station: string
  temperament: string
}

export interface BridgeOrder {
  targets: OfficerId[]
  standingOrder: string
  immediateAction:
    | 'none'
    | 'red_alert'
    | 'evade'
    | 'hold_fire'
    | 'charge_jump'
    | 'vent_fires'
    | 'cool_reactor'
    | 'salvage'
    | 'deploy_decoy'
    | 'hack_weapons'
    | 'hack_shields'
    | 'counter_jam'
    | 'launch_away_team'
  acknowledgment: string
}

export interface DoctrineDraft {
  code: string
  note: string
}

export interface HailContact {
  name: string
  vessel: string
  faction: string
  disposition: 'friendly' | 'neutral' | 'cautious' | 'hostile'
  hull: number
  shields: number
  bio: string
  wants: string
}

export interface ShipSummary {
  sector: string
  hull: number
  shields: number
  maxShields: number
  fuel: number
  scrap: number
  missiles: number
  decoys: number
  weaponsLocked: boolean
  hazard: string
}

export interface HailOutcome {
  reply: string
  newDisposition: 'friendly' | 'neutral' | 'cautious' | 'hostile'
  ceaseFire: boolean
  scrapDelta: number
  fuelDelta: number
  hullDelta: number
  missilesDelta: number
  jumpBoost: number
  summary: string
}

export interface LogbookEntry {
  title: string
  entry: string
  lesson: string
}

export interface ForgedSector {
  title: string
  description: string
  anomalyNarrative: string
  derelictLog: string
  tradeBargain: string
  contactName: string
  vesselName: string
  faction: string
  disposition: 'friendly' | 'neutral' | 'cautious' | 'hostile'
  bio: string
  wants: string
  greeting: string
  salvageBonus: number
  techRewardName: string
}
