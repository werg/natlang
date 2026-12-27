// TypeScript contract for every Kingdom Sovereign / Grand Vizier & Field Marshal doctrine.
// Executed in the native V8 TypeScript runtime against an exact snapshot of the continent.

type KingdomId = 'aurelia' | 'ironhold' | 'azure' | 'sylvan'
type Biome = 'plains' | 'forest' | 'hills' | 'mountain' | 'water' | 'ruins'
type SeasonName = 'Spring' | 'Summer' | 'Autumn' | 'Winter'
type UnitKind = 'scout' | 'warden' | 'knight' | 'mercenary'
type BuildingKind = 'granary' | 'foundry' | 'citadel' | 'embassy'
type TechId = 'ironcraft' | 'cartography' | 'guild_banking' | 'siegecraft' | 'spycraft' | 'grand_concord'
type WonderId = 'sunspire_observatory' | 'ironclad_citadel' | 'grand_bazaar'
type TreatyKind = 'none' | 'non_aggression' | 'trade_pact' | 'alliance' | 'war'
type TreatyProposalKind = 'non_aggression' | 'trade_pact' | 'alliance' | 'peace' | 'war'
type SpyKind = 'scout' | 'sabotage'
type AuctionLotKind = 'relic' | 'engineer' | 'legion'
type CongressDecreeId = 'embargo_leader' | 'open_trade_charter' | 'winter_relief_compact' | 'demilitarize_passes'
type CongressVoteChoice = 'aye' | 'nay'

interface HexCoord {
  q: number
  r: number
}

interface HexTile {
  q: number
  r: number
  biome: Biome
  ownerId: KingdomId | null
  passable: boolean
  frozenPass: boolean
  hasRelic: boolean
  relicClaimed: boolean
  cityId: string | null
  armyId: string | null
  defenseBonus: number
  yieldGold: number
  yieldGrain: number
  yieldIron: number
}

interface CityView {
  id: string
  name: string
  ownerId: KingdomId | null
  q: number
  r: number
  hp: number
  maxHp: number
  level: number
  isCapital: boolean
  isFreeCity: boolean
  buildings: BuildingKind[]
  wonder: WonderId | null
  defenseBonus: number
  hasGarrison: boolean
  canRecruit: boolean
  swayCostGold: number
  swayCostInfluence: number
}

interface ArmyView {
  id: string
  ownerId: KingdomId
  kind: UnitKind
  q: number
  r: number
  strength: number
  maxStrength: number
  movesLeft: number
  maxMoves: number
}

interface KingdomSnapshot {
  id: KingdomId
  name: string
  gold: number
  grain: number
  iron: number
  influence: number
  crownPoints: number
  relics: number
  capitalId: string
  techs: TechId[]
  wonders: WonderId[]
  atWarWith: KingdomId[]
  allies: KingdomId[]
  tradePartners: KingdomId[]
}

interface RivalView {
  id: KingdomId
  name: string
  personality: string
  relation: number
  crownPoints: number
  citiesCount: number
  armiesCount: number
  totalStrength: number
  treaty: TreatyKind
  betrayedUs: boolean
  grudges: string[]
  techs: TechId[]
  wonders: WonderId[]
  capitalQ: number
  capitalR: number
}

interface TreatyView {
  a: KingdomId
  b: KingdomId
  kind: TreatyKind
  sinceSeason: number
}

interface WonderClaim {
  kingdomId: KingdomId
  cityId: string
  season: number
}

interface DiplomaticMessage {
  id: string
  season: number
  fromId: KingdomId
  toId: KingdomId
  kind: TreatyProposalKind | 'envoy'
  note: string
}

interface SeasonalEvent {
  id: string
  name: string
  seasonName: SeasonName
  seasonRule: string
  effect: string
}

interface SovereignState {
  [key: string]: unknown
}

type TurnOrder =
  | { type: 'move'; armyId: string; q: number; r: number; note?: string }
  | { type: 'recruit'; cityId: string; unitKind: 'scout' | 'warden' | 'knight'; note?: string }
  | { type: 'build'; cityId: string; building: BuildingKind; note?: string }
  | { type: 'treaty'; rivalId: KingdomId; treatyKind: TreatyProposalKind; note?: string }
  | { type: 'caravan'; fromCityId: string; toCityId: string; note?: string }
  | { type: 'spy'; rivalId: KingdomId; spyKind: SpyKind; note?: string }
  | { type: 'research'; tech: TechId; note?: string }
  | { type: 'build_wonder'; cityId: string; wonder: WonderId; note?: string }
  | { type: 'hire_mercenary'; cityId: string; note?: string }
  | { type: 'sway_city'; cityId: string; note?: string }
  | { type: 'bid_auction'; auctionId: string; goldBid: number; note?: string }
  | { type: 'vote_congress'; voteChoice: CongressVoteChoice; influenceWeight: number; note?: string }
  | { type: 'secret_pact'; rivalId: KingdomId; targetId: KingdomId; note?: string }

interface AuctionView {
  id: string
  season: number
  lotId: string
  kind: AuctionLotKind
  name: string
  description: string
  reserveGold: number
  estimatedValueGold: number
  crownPoints: number
  myBid: number | null
  bidderCount: number
}

interface AuctionResult {
  id: string
  season: number
  lotId: string
  kind: AuctionLotKind
  name: string
  winnerId: KingdomId | null
  winnerName: string | null
  winningBid: number
  bids: Record<string, number>
}

interface AuctionsApi {
  active(): AuctionView | null
  history(): AuctionResult[]
}

interface CongressProposalView {
  id: string
  season: number
  decreeId: CongressDecreeId
  name: string
  description: string
  targetKingdomId: KingdomId | null
  targetName: string | null
  myVote: { choice: CongressVoteChoice; weight: number } | null
  ayeTotal: number
  nayTotal: number
  votersCount: number
}

interface ActiveDecreeView {
  decreeId: CongressDecreeId
  name: string
  description: string
  targetKingdomId: KingdomId | null
  targetName: string | null
  enactedSeason: number
  expiresSeason: number
  ayeVotes: number
  nayVotes: number
}

interface CongressResult {
  id: string
  season: number
  decreeId: CongressDecreeId
  name: string
  targetKingdomId: KingdomId | null
  targetName: string | null
  passed: boolean
  ayeVotes: number
  nayVotes: number
}

interface CongressApi {
  proposal(): CongressProposalView | null
  activeDecree(): ActiveDecreeView | null
  history(): CongressResult[]
}

interface SecretPactView {
  id: string
  parties: KingdomId[]
  partnerId: KingdomId | null
  targetId: KingdomId
  sinceSeason: number
  expiresSeason: number
  isMine: boolean
  discoveredByIntel: boolean
}

interface DiplomacyApi {
  secretPact(rivalId: KingdomId, targetId: KingdomId): TurnOrder
  secretPacts(): SecretPactView[]
}

interface StrategyPayoff {
  strategy: 'tradePact' | 'alliance' | 'war' | 'sabotage' | 'neutrality'
  expectedCp: number
  expectedGold: number
  expectedInfluence: number
  netScore: number
  acceptanceProb: number
  risk: number
  rationale: string
}

interface PayoffMatrix {
  rivalId: KingdomId
  rivalName: string
  currentTreaty: TreatyKind
  militaryRatio: number
  relation: number
  grudgePenalty: number
  projectedCaravanYield: number
  tradePact: StrategyPayoff
  alliance: StrategyPayoff
  war: StrategyPayoff
  sabotage: StrategyPayoff
  neutrality: StrategyPayoff
  bestStrategy: 'tradePact' | 'alliance' | 'war' | 'sabotage' | 'neutrality'
  nashEquilibrium: {
    myBest: string
    rivalLikelyResponse: string
    stable: boolean
    note: string
  }
}

interface CoalitionRanking {
  id: KingdomId
  name: string
  cp: number
  cpPerSeason: number
  wonders: number
  relics: number
}

interface CoalitionThreatReport {
  leaderId: KingdomId
  leaderName: string
  leaderCp: number
  myCp: number
  gapToLeader: number
  isSelfLeading: boolean
  cpPerSeason: number
  myCpPerSeason: number
  seasonsRemaining: number
  seasonsToLeaderVictory: number
  coalitionRequired: boolean
  threatLevel: 'low' | 'moderate' | 'high' | 'critical'
  recommendedAllies: KingdomId[]
  recommendedAction: 'contain_leader' | 'sabotage_leader' | 'race_wonder' | 'protect_lead' | 'expand'
  rankings: CoalitionRanking[]
}

interface FrozenPassForecast {
  q: number
  r: number
  cityId: string | null
  ownerId: KingdomId | null
  currentlyFrozen: boolean
  armyId: string | null
}

interface ArmyWinterForecast {
  armyId: string
  kind: UnitKind
  q: number
  r: number
  strength: number
  suppliedNow: boolean
  nearestFriendlyCityId: string | null
  distToSupply: number
  turnsToReachSupply: number
  willSufferAttrition: boolean
  projectedAttrition: number
  trappedRisk: boolean
}

interface WinterForecast {
  currentSeason: number
  currentSeasonName: SeasonName
  isWinterNow: boolean
  seasonsUntilWinter: number
  nextWinterSeason: number
  attritionPerSeason: number
  frozenPasses: FrozenPassForecast[]
  armyForecasts: ArmyWinterForecast[]
  exposedArmies: string[]
  totalProjectedAttrition: number
}

interface RoiEntry {
  category: 'building' | 'tech' | 'wonder' | 'caravan'
  id: string
  label: string
  targetCityId: string | null
  toCityId: string | null
  costGold: number
  costIron: number
  costInfluence: number
  affordableNow: boolean
  horizonSeasons: number
  marginalCp6s: number
  marginalGold6s: number
  marginalInfluence6s: number
  cpPer100Cost: number
  roiScore: number
}

interface GameTheoryApi {
  payoffMatrix(rivalId: KingdomId): PayoffMatrix
  allPayoffs(): PayoffMatrix[]
  coalitionThreat(): CoalitionThreatReport
}

interface LogisticsApi {
  winterForecast(): WinterForecast
}

interface EconomicsApi {
  roiTable(): RoiEntry[]
  bestAffordable(category?: 'building' | 'tech' | 'wonder' | 'caravan'): RoiEntry | null
}

interface SovereignCtx {
  season: number
  seasonName: SeasonName
  maxSeasons: number
  event: SeasonalEvent
  kingdom: KingdomSnapshot
  hexes: HexTile[]
  cities: CityView[]
  armies: ArmyView[]
  rivals: RivalView[]
  treaties: TreatyView[]
  wondersBuilt: Record<string, WonderClaim>
  inbox: DiplomaticMessage[]
  directives: string[]
  state: SovereignState

  // Game-theoretic, coalition equilibrium, winter logistics & macro-economic ROI solvers
  gameTheory: GameTheoryApi
  logistics: LogisticsApi
  economics: EconomicsApi

  // Sealed Continental Auctions, Continental Congress & Secret Back-Channel Diplomacy
  auctions: AuctionsApi
  congress: CongressApi
  diplomacy: DiplomacyApi

  // Exact hex geometry helpers
  hexDist(q1: number, r1: number, q2: number, r2: number): number
  neighbors(q: number, r: number): HexCoord[]
  stepToward(fromQ: number, fromR: number, toQ: number, toR: number): HexCoord | null

  // Kingdom action issuers (each records the order for this season and returns it)
  moveArmy(armyId: string, q: number, r: number): TurnOrder
  recruit(cityId: string, kind: 'scout' | 'warden' | 'knight'): TurnOrder
  build(cityId: string, building: BuildingKind): TurnOrder
  research(tech: TechId): TurnOrder
  buildWonder(cityId: string, wonder: WonderId): TurnOrder
  hireMercenary(cityId: string): TurnOrder
  swayFreeCity(cityId: string): TurnOrder
  proposeTreaty(rivalId: KingdomId, kind: TreatyProposalKind, note?: string): TurnOrder
  sendCaravan(fromCityId: string, toCityId: string): TurnOrder
  spy(rivalId: KingdomId, kind: SpyKind): TurnOrder
  bidAuction(auctionId: string, goldBid: number): TurnOrder
  voteCongress(choice: CongressVoteChoice, influenceWeight: number): TurnOrder

  // NatLang scored tactical/strategic decision (suspends to Tinker Fast scorer)
  decide<T extends string = string>(key: string, question: string, options: readonly T[], evidence?: unknown): Promise<T>

  // Returns all orders issued during this turn
  orders(): TurnOrder[]
}
