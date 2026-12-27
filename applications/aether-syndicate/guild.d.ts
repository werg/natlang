// Contract for live Guild doctrines in Aether Syndicate: Living Clockwork Metropolis.
// Doctrines run in the native V8 TypeScript runtime as:
//   async function routine(ctx: GuildCtx): Promise<GuildAction | GuildAction[] | void>

type DistrictId = 'foundry' | 'exchange' | 'dockyards' | 'spire' | 'underworks' | 'alchemist'
type ResourceId = 'aether' | 'brass' | 'clockwork' | 'elixirs' | 'influence'
type GuildId = 'meridian' | 'ironwrights' | 'velvet' | 'soot'
type OperativeRole = 'foreman' | 'broker' | 'fixer'
type WorkshopKind = 'aether_tap' | 'brass_foundry' | 'clockwork_mill' | 'elixir_alembic' | 'guild_salon'
type CouncilProposal = 'lower_tariffs' | 'lift_ban' | 'skyrail_subsidy' | 'civic_charter' | 'bribe_council' | 'monopoly_freeze'
type PactKind = 'none' | 'truce' | 'cartel' | 'rivalry'
type OrderSide = 'buy' | 'sell'
type BankRegime = 'easy_credit' | 'neutral' | 'tight_crunch'

interface ResourceMap {
  aether: number
  brass: number
  clockwork: number
  elixirs: number
  influence: number
}

interface WorkshopView {
  id: string
  guildId: GuildId
  districtId: DistrictId
  kind: WorkshopKind
  level: number
  active: boolean
  output: ResourceId
  input: ResourceId | null
}

interface DistrictMarketView {
  buy: number
  sell: number
  stock: number
  demand: number
  trend: number
  midPrice: number
  spreadBps: number
  vwap6: number
  slope: number
  history: number[]
}

interface DistrictView {
  id: DistrictId
  name: string
  specialty: ResourceId
  unrest: number
  strike: boolean
  watchmen: number
  prosperity: number
  guardsByGuild: Record<GuildId, number>
  neighbors: DistrictId[]
  market: Record<ResourceId, DistrictMarketView>
  workshops: WorkshopView[]
}

interface AirshipView {
  id: string
  guildId: GuildId
  from: DistrictId
  to: DistrictId
  resource: ResourceId
  qty: number
  shiftsLeft: number
  contraband: boolean
}

interface OrderBookLevel {
  price: number
  qty: number
  guildQty: number
}

interface OrderBookView {
  districtId: DistrictId
  resource: ResourceId
  bestBid: number
  bestAsk: number
  midPrice: number
  spread: number
  spreadBps: number
  vwap6: number
  slope: number
  imbalance: number
  bidDepth: number
  askDepth: number
  bids: OrderBookLevel[]
  asks: OrderBookLevel[]
  history: number[]
}

interface LimitOrderView {
  id: string
  guildId: GuildId
  districtId: DistrictId
  resource: ResourceId
  side: OrderSide
  qty: number
  remainingQty: number
  limitPrice: number
  ttlShifts: number
}

interface ArbitrageRouteView {
  fromDistrict: DistrictId
  toDistrict: DistrictId
  resource: ResourceId
  buyPrice: number
  sellPrice: number
  hops: number
  effectiveShifts: number
  corridorCongested: boolean
  airshipFee: number
  tariffRate: number
  lotQty: number
  netProfit: number
  profitPerCrown: number
  profitPerShift: number
  smuggleRisk: number
  smuggleRiskAdjustedEV: number
  mode: 'spot' | 'airship' | 'smuggle'
}

interface FutureContractView {
  id: string
  writerGuildId: GuildId
  holderGuildId: GuildId | 'exchange'
  resource: ResourceId
  qty: number
  strikePrice: number
  dueDay: number
  daysLeft: number
  postedMargin: number
  markPrice: number
  unrealizedPnl: number
  coveredByInventory: boolean
  shortfall: number
  shortSqueezeRisk: number
  isMine: boolean
  status: 'open' | 'settled'
}

interface SkyRailCorridorView {
  id: string
  from: DistrictId
  to: DistrictId
  status: 'clear' | 'congested'
  delayMult: number
  cause: 'none' | 'storm' | 'strike' | 'sabotage'
  shiftsLeft: number
  insured: boolean
  insuredBy: GuildId[]
  insuranceCost: number
}

interface FactoryDagMarginView {
  pipelineId: string
  kind: WorkshopKind
  name: string
  bestDistrictId: DistrictId
  stages: string[]
  inputResource: ResourceId | null
  inputCost: number
  upkeep: number
  outputResource: ResourceId
  outputQty: number
  outputRevenue: number
  netMarginPerTick: number
  marginPerCrown: number
  standingPerTick: number
  buildCostCrowns: number
  paybackTicks: number
  canAffordBuild: boolean
  strikeBlocked: boolean
}

interface CouncilBillForecast {
  billId: string
  billTitle: string
  daysUntilVote: number
  yesVotes: number
  noVotes: number
  totalSeats: number
  voteMargin: number
  likelyToPass: boolean
  proposedTariffRate: number
  proposedContrabandBan: boolean
  proposedSkyRailSubsidy: boolean
  minLobbySpendToSwing: number
  recommendedProposal: CouncilProposal
  estimatedTariffDelta: number
  swayableWithBudget: boolean
}

interface SpreadBacktestView {
  resource: ResourceId
  districtId: DistrictId
  sampleShifts: number
  meanPrice: number
  stdDev: number
  currentMid: number
  zScore: number
  meanReversionScore: number
  sharpeProxy: number
  optimalBuyBand: number
  optimalSellBand: number
  simulatedPnl: number
  winRate: number
  signal: 'buy' | 'sell' | 'neutral'
}

interface TakeoverTargetView {
  rivalId: GuildId
  districtId: DistrictId
  workshopId: string
  kind: WorkshopKind
  workshopName: string
  baseValuation: number
  minTotalCost: number
  recommendedPremium: number
  rivalCrowns: number
  districtStrike: boolean
  underCapitalized: boolean
  vulnerable: boolean
  monopolyFreezeActive: boolean
}

interface CentralBankView {
  name: string
  marginRate: number
  interestRate: number
  regime: BankRegime
  regimeLabel: string
  lastShiftDay: number
  nextShiftDay: number
  daysUntilShift: number
  marginCallMultiple: number
}

interface CouncilView {
  decreeTitle: string
  tariffRate: number
  contrabandBan: boolean
  skyRailSubsidy: boolean
  daysLeft: number
  mayorLeader: GuildId
  monopolyFreezeDays: number
  monopolyFreezeActive: boolean
  billForecast(): CouncilBillForecast
  whistleblow(rivalId: GuildId): GuildAction
  proposeCartel(rivalId: GuildId, resource: ResourceId): GuildAction
}

interface MarketApi {
  orderBook(districtId: DistrictId, resource: ResourceId): OrderBookView
  backtestSpread(resource: ResourceId, districtId?: DistrictId): SpreadBacktestView
  arbitrageRoutes(): ArbitrageRouteView[]
  placeLimitOrder(
    districtId: DistrictId,
    resource: ResourceId,
    side: OrderSide,
    qty: number,
    limitPrice: number,
  ): GuildAction
  openOrders(): LimitOrderView[]
  writeFuture(resource: ResourceId, qty: number, strikePrice: number, dueDay: number): GuildAction
  futures(): FutureContractView[]
  railStatus(): SkyRailCorridorView[]
  insureCorridor(fromDistrict: DistrictId, toDistrict: DistrictId): GuildAction
}

interface FactoryApi {
  dagMargins(): FactoryDagMarginView[]
  takeoverTargets(): TakeoverTargetView[]
  hostileBid(rivalId: GuildId, districtId: DistrictId, premiumCrowns: number): GuildAction
}

interface SelfGuildView {
  id: GuildId
  name: string
  crowns: number
  standing: number
  heat: number
  councilFavor: number
  marginLocked: number
  futuresPnl: number
  inventory: ResourceMap
  workshopCount: number
  airshipCount: number
  pacts: Record<GuildId, PactKind>
  relations: Record<GuildId, number>
}

interface RivalGuildView {
  id: GuildId
  name: string
  standing: number
  crowns: number
  heat: number
  workshopCount: number
  pact: PactKind
  relation: number
}

interface GuildState {
  [key: string]: unknown
}

type GuildAction =
  | { type: 'buy'; role?: OperativeRole; districtId: DistrictId; resource: ResourceId; qty: number }
  | { type: 'sell'; role?: OperativeRole; districtId: DistrictId; resource: ResourceId; qty: number }
  | {
      type: 'placeLimitOrder'
      role?: OperativeRole
      districtId: DistrictId
      resource: ResourceId
      side: OrderSide
      qty: number
      limitPrice: number
    }
  | {
      type: 'writeFuture'
      role?: OperativeRole
      resource: ResourceId
      qty: number
      strikePrice: number
      dueDay: number
    }
  | { type: 'insureCorridor'; role?: OperativeRole; fromDistrict: DistrictId; toDistrict: DistrictId }
  | { type: 'whistleblow'; role?: OperativeRole; targetGuildId: GuildId }
  | { type: 'hostileBid'; role?: OperativeRole; targetGuildId: GuildId; districtId: DistrictId; premiumCrowns: number }
  | { type: 'proposeCartel'; role?: OperativeRole; targetGuildId: GuildId; resource: ResourceId }
  | { type: 'buildWorkshop'; role?: OperativeRole; districtId: DistrictId; kind: WorkshopKind }
  | {
      type: 'dispatchAirship'
      role?: OperativeRole
      fromDistrict: DistrictId
      toDistrict: DistrictId
      resource: ResourceId
      qty: number
    }
  | { type: 'lobbyCouncil'; role?: OperativeRole; proposal: CouncilProposal; spend?: number }
  | { type: 'smuggle'; role?: OperativeRole; districtId: DistrictId; resource: ResourceId; qty: number }
  | { type: 'hireGuard'; role?: OperativeRole; districtId: DistrictId; count?: number }
  | { type: 'sabotage'; role?: OperativeRole; targetGuildId: GuildId; districtId: DistrictId }

interface GuildCtx {
  now: number
  day: number
  maxDays: number
  shiftIndex: number
  shiftName: string
  victoryStanding: number
  me: SelfGuildView
  rivals: RivalGuildView[]
  districts: DistrictView[]
  council: CouncilView
  centralBank: CentralBankView
  airships: AirshipView[]
  limitOrders: LimitOrderView[]
  workshopCosts: Record<WorkshopKind, { crowns: number; brass: number; aether: number }>
  guardCost: number
  sabotageCost: number
  airshipCost: number
  whistleblowCost: number
  railInsuranceCost: number
  cartelFee: number
  standingOrders: string[]
  latestHeadline: string
  state: GuildState

  // Quantitative Microstructure, Arbitrage & Manufacturing DAG APIs
  market: MarketApi
  factory: FactoryApi

  // Query helpers
  district(districtId: DistrictId): DistrictView | null
  price(districtId: DistrictId, resource: ResourceId, side?: 'buy' | 'sell'): number
  bestBuyDistrict(resource: ResourceId): { districtId: DistrictId; price: number; stock: number }
  bestSellDistrict(resource: ResourceId): { districtId: DistrictId; price: number; demand: number }
  myWorkshops(districtId?: DistrictId): WorkshopView[]
  budget(): number
  orders(): GuildAction[]

  // Guild operative actions (Foreman, Broker, Fixer)
  buy(districtId: DistrictId, resource: ResourceId, qty: number): GuildAction
  sell(districtId: DistrictId, resource: ResourceId, qty: number): GuildAction
  buildWorkshop(districtId: DistrictId, kind: WorkshopKind): GuildAction
  dispatchAirship(fromDistrict: DistrictId, toDistrict: DistrictId, resource: ResourceId, qty: number): GuildAction
  lobbyCouncil(proposal: CouncilProposal, spend?: number): GuildAction
  smuggle(districtId: DistrictId, resource: ResourceId, qty: number): GuildAction
  hireGuard(districtId: DistrictId, count?: number): GuildAction
  sabotage(targetGuildId: GuildId, districtId: DistrictId): GuildAction

  // NatLang / Tinker scored strategic decisions
  decide<T extends string = string>(key: string, question: string, options: readonly T[], evidence?: unknown): Promise<T>
  delegate<T extends string = string>(role: OperativeRole, question: string, options: readonly T[], evidence?: unknown): Promise<T>
}
