export type KingdomId = 'aurelia' | 'ironhold' | 'azure' | 'sylvan'

export type TreatyKind = 'none' | 'non_aggression' | 'trade_pact' | 'alliance' | 'war'

export type SeasonName = 'Spring' | 'Summer' | 'Autumn' | 'Winter'

export type TechId = 'ironcraft' | 'cartography' | 'guild_banking' | 'siegecraft' | 'spycraft' | 'grand_concord'

export type WonderId = 'sunspire_observatory' | 'ironclad_citadel' | 'grand_bazaar'

export type EmissaryKind =
  | 'ultimatum'
  | 'coalition_warning'
  | 'royal_marriage'
  | 'secret_backstab'
  | 'tribute_demand'

export interface KingdomCard {
  id: KingdomId
  name: string
  sovereign: string
  archetype: string
  temperament: string
}

export interface DiplomaticContext {
  season: number
  seasonName: SeasonName
  playerName: string
  playerCrownPoints: number
  playerCities: number
  playerStrength: number
  playerGold: number
  playerGrain: number
  playerIron: number
  playerTechs: TechId[]
  playerWonders: WonderId[]
  rivalCrownPoints: number
  rivalCities: number
  rivalStrength: number
  rivalGold: number
  currentTreaty: TreatyKind
  relation: number
  betrayedByPlayer: boolean
  grudges: string[]
  borderProvocations: number
  recentEvents: string[]
}

export interface DiplomacyOutcome {
  reply: string
  decision: 'accept' | 'counter' | 'reject' | 'declare_war'
  treatyChange: 'keep' | 'none' | 'non_aggression' | 'trade_pact' | 'alliance' | 'war'
  relationDelta: number
  goldTransfer: number
  grainTransfer: number
  ironTransfer: number
  summary: string
}

export interface OtherRivalSummary {
  id: KingdomId
  name: string
  crownPoints: number
  treatyWithSender: TreatyKind
  treatyWithPlayer: TreatyKind
}

export interface EmissaryContext {
  season: number
  seasonName: SeasonName
  triggerReason: string
  playerCrownPoints: number
  rivalCrownPoints: number
  crownLeadByPlayer: number
  playerStrength: number
  rivalStrength: number
  playerGold: number
  playerIron: number
  playerGrain: number
  currentTreaty: TreatyKind
  relation: number
  betrayedByPlayer: boolean
  brokenTreatiesCount: number
  borderProvocations: number
  grudges: string[]
  wondersBuiltByPlayer: WonderId[]
  otherRivals: OtherRivalSummary[]
  recentEvents: string[]
}

export interface EmissaryDecree {
  kind: EmissaryKind
  title: string
  speech: string
  targetRivalId: KingdomId | null
  demandGold: number
  demandIron: number
  demandGrain: number
  proposedTreaty: 'keep' | 'non_aggression' | 'trade_pact' | 'alliance' | 'war'
  acceptSummary: string
  counterSummary: string
  defySummary: string
}

export interface DoctrineDraft {
  code: string
  note: string
}

export interface RivalAdaptationBrief {
  season: number
  seasonName: SeasonName
  reason: string
  crownRank: number
  crownGapToLeader: number
  playerStrategyObserved: string[]
  recentLosses: string[]
  grudges: string[]
  treatiesSummary: string[]
}

export interface ChronicleEntry {
  headline: string
  subline: string
  spotlightKingdom: KingdomId
}
