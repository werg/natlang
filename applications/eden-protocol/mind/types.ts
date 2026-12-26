export type TribeId = 'solari' | 'tideborn' | 'mosskin' | 'ashwalkers'

export interface TribeGenome {
  coldTolerance: number
  seafaring: number
  forageEfficiency: number
  craftsmanship: number
  diplomacyAffinity: number
}

export interface TribeCard {
  id: TribeId
  name: string
  ethos: string
  age: string
  population: number
  food: number
  timber: number
  stone: number
  lore: number
  harmony: number
  inventions: string[]
  settlements: number
  monuments: number
  genome: TribeGenome
  lexiconCount: number
  recentWords: string[]
  terraformsBuilt?: number
  domesticatedHerds?: number
  syncreticPartners?: string[]
  activeLaws?: string[]
  worldCycle?: string
}

export interface EvolutionDraft {
  code: string
  note: string
}

export interface ContactOutcome {
  stance: 'alliance' | 'trade' | 'neutral' | 'rival' | 'war'
  trustDelta: number
  giftFromA: 'food' | 'timber' | 'stone' | 'lore' | 'none'
  giftFromB: 'food' | 'timber' | 'stone' | 'lore' | 'none'
  greeting: string
  chronicle: string
}

export interface MythEntry {
  title: string
  myth: string
  ageName: string
  epithet: string
}
