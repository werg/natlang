export type DistrictId = 'foundry' | 'exchange' | 'dockyards' | 'spire' | 'underworks' | 'alchemist'

export type ResourceId = 'aether' | 'brass' | 'clockwork' | 'elixirs' | 'influence'

export type GuildId = 'meridian' | 'ironwrights' | 'velvet' | 'soot'

export type OperativeRole = 'foreman' | 'broker' | 'fixer'

export type PactKind = 'none' | 'truce' | 'cartel' | 'rivalry'

export interface GuildProfile {
  id: GuildId
  name: string
  leader: string
  title: string
  archetype: string
  temperament: string
}

export interface DoctrineDraft {
  code: string
  note: string
}

export interface ParleyContext {
  day: number
  shift: string
  playerGuildName: string
  playerStanding: number
  playerCrowns: number
  playerHeat: number
  playerWorkshops: number
  rivalStanding: number
  rivalCrowns: number
  rivalHeat: number
  rivalWorkshops: number
  currentPact: PactKind
  relation: number
  activeDecree: string
  tariffRate: number
  contrabandBan: boolean
  recentEvents: string[]
}

export interface ParleyOutcome {
  reply: string
  decision: 'accept' | 'counter' | 'reject' | 'hostile'
  pactChange: 'keep' | 'none' | 'truce' | 'cartel' | 'rivalry'
  relationDelta: number
  crownsTransfer: number
  resourceGift: 'none' | ResourceId
  resourceAmount: number
  summary: string
}

export type GazetteEventKind =
  | 'aether_surge'
  | 'brass_shortage'
  | 'foundry_unrest'
  | 'watchman_sweep'
  | 'skyrail_boom'
  | 'tariff_hike'
  | 'alchemical_craze'
  | 'grand_exposition'

export interface GazetteEdition {
  headline: string
  subline: string
  rumor: string
  eventKind: GazetteEventKind
  focusDistrict: DistrictId
  spotlightGuild: GuildId
}
