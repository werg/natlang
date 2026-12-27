// Global TypeScript contract for an autonomous Tribe's live Civilization Routine in Eden Protocol.
// Every tribe executes the body of `async function routine(ctx: TribeCtx): Promise<TribeAction[] | TribeAction | void>`
// in the native V8 TypeScript runtime each epoch.

type TribeId = 'solari' | 'tideborn' | 'mosskin' | 'ashwalkers'

type BiomeKind = 'deep_ocean' | 'shallows' | 'sand' | 'meadow' | 'forest' | 'mountain' | 'volcano'

type ResourceKey = 'food' | 'timber' | 'stone' | 'lore'

type FieldLayer = 'fertility' | 'moisture' | 'temperature' | 'fauna' | 'threat'

type TerraformKind = 'terrace' | 'grove' | 'canal' | 'shrine'

type LawKind = 'forest_taboo' | 'open_harbor' | 'monolith_tithe' | 'herd_sanctuary'

type WorldCycleId = 'temperate_equilibrium' | 'monsoon_age' | 'volcanic_surge' | 'ice_drift'

type TraitKey =
  | 'coldTolerance'
  | 'seafaring'
  | 'forageEfficiency'
  | 'craftsmanship'
  | 'diplomacyAffinity'

type TechName =
  | 'Fire'
  | 'Agriculture'
  | 'Canoes'
  | 'Masonry'
  | 'Writing'
  | 'Diplomacy'
  | 'Solar Monument'

type RelationStatus = 'unknown' | 'neutral' | 'trade' | 'alliance' | 'rival' | 'war'

interface TileObs {
  x: number
  y: number
  biome: BiomeKind
  elevation: number
  moisture: number
  temperature: number
  flora: number
  fertility: number
  fauna: number
  threat: number
  passable: boolean
  coastal: boolean
  habitable: boolean
  owner: TribeId | null
  hasMonolith: boolean
  monolithId: string | null
  monolithDiscovered: boolean
  stormIntensity: number
  terraform: TerraformKind | null
  terraformBy: TribeId | null
  deforestation: number
  iceBridge: boolean
  tectonicIslet: boolean
}

interface FieldGradient {
  value: number
  dx: number
  dy: number
  peak: { x: number; y: number; value: number }
}

interface NicheCriteria {
  biomes?: BiomeKind[]
  coastal?: boolean
  habitable?: boolean
  unoccupied?: boolean
  minElevation?: number
  maxElevation?: number
  minFertility?: number
  maxFertility?: number
  minMoisture?: number
  maxMoisture?: number
  minTemperature?: number
  maxTemperature?: number
  maxThreat?: number
  minFauna?: number
  nearX?: number
  nearY?: number
  maxDistance?: number
  prefer?: FieldLayer
  limit?: number
}

interface NicheResult {
  x: number
  y: number
  biome: BiomeKind
  elevation: number
  moisture: number
  temperature: number
  fertility: number
  fauna: number
  threat: number
  coastal: boolean
  habitable: boolean
  distance: number
  score: number
}

interface ClimateForecast {
  currentCycle: WorldCycleId
  cycleName: string
  sigil: string
  color: string
  season: string
  climate: string
  epochsRemaining: number
  nextCycle: WorldCycleId
  nextCycleName: string
  tempOffset: number
  moistureOffset: number
  iceBridgesActive: number
  tectonicIsletsActive: number
  advisory: string
}

interface SymbiosisEdge {
  from: string
  to: string
  relation: string
  strength: number
}

interface EcosystemHealth {
  biodiversityIndex: number
  deforestationDebt: number
  domesticatedStock: number
  domesticatedHerds: number
  wildHerds: number
  predatorPreyRatio: number
  carbonMoistureBalance: number
  sanctuaryCoverage: number
  symbiosisEdges: SymbiosisEdge[]
  status: 'thriving' | 'balanced' | 'stressed' | 'critical'
}

interface FieldAPI {
  sampleGradient(x: number, y: number, layer: FieldLayer, radius?: number): FieldGradient
  findNiche(criteria?: NicheCriteria): NicheResult[]
  climateForecast(): ClimateForecast
  ecosystemHealth(): EcosystemHealth
}

interface TribalLawObs {
  id: string
  tribeId: TribeId
  kind: LawKind
  label: string
  sigil: string
  color: string
  rule: string
  effect: string
  mythSource: string
  epoch: number
}

interface LawAPI {
  enact(kind: LawKind, rule?: string): TribeAction
  active(tribeId?: TribeId): TribalLawObs[]
}

interface Genome {
  coldTolerance: number
  seafaring: number
  forageEfficiency: number
  craftsmanship: number
  diplomacyAffinity: number
}

interface GeneticsAPI {
  readonly genome: Genome
  readonly budget: number
  readonly generation: number
  mutate(trait: TraitKey, delta: number): TribeAction
}

interface LexiconEntry {
  word: string
  concept: string
  glyph: string
  origin: TribeId
  epoch: number
  loanword?: boolean
  borrowedFrom?: TribeId | null
}

interface LanguageAPI {
  readonly lexicon: LexiconEntry[]
  coinWord(concept: string, glyph: string, word?: string): TribeAction
}

interface SettlementObs {
  id: string
  name: string
  x: number
  y: number
  tier: number
  pop: number
  coastal: boolean
  hasMonument: boolean
  biome: BiomeKind
  localFlora: number
}

interface ExplorerObs {
  id: string
  kind: 'band' | 'canoe'
  x: number
  y: number
  hp: number
  cargo: number
  isSplinter?: boolean
}

interface OtherTribeObs {
  id: TribeId
  name: string
  age: string
  population: number
  settlementCount: number
  capitalX: number
  capitalY: number
  distance: number
  relation: RelationStatus
  trust: number
  inventions: TechName[]
  food: number
  timber: number
  stone: number
  lore: number
  laws: TribalLawObs[]
}

interface MonolithObs {
  id: string
  name: string
  x: number
  y: number
  discovered: boolean
  distance: number
}

interface HerdObs {
  id: string
  species: string
  role: 'herbivore' | 'predator'
  x: number
  y: number
  size: number
  domesticatedBy: TribeId | null
  huntingPressure: number
}

interface SyncreticPactObs {
  id: string
  partnerId: TribeId
  wonderName: string
  wonderProgress: number
  wonderComplete: boolean
  sharedLoanwords: number
}

interface TechInfo {
  name: TechName
  requires: TechName[]
  loreCost: number
  foodCost: number
  timberCost: number
  stoneCost: number
  unlocked: boolean
  affordable: boolean
}

interface TribeSelfObs {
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
  inventions: TechName[]
  whispers: string[]
  monumentsBuilt: number
  genome: Genome
  lexicon: LexiconEntry[]
  laws: TribalLawObs[]
  terraformsBuilt: number
  domesticatedHerds: number
  syncreticPacts: SyncreticPactObs[]
}

interface TribeState {
  [key: string]: unknown
}

type TribeAction =
  | { type: 'forage'; settlementId: string }
  | { type: 'farm'; settlementId: string }
  | { type: 'buildSettlement'; x: number; y: number; name?: string }
  | { type: 'craftBoat'; settlementId: string }
  | { type: 'explore'; explorerId: string; x: number; y: number }
  | { type: 'tradeWith'; otherTribeId: TribeId; offer: ResourceKey; request: ResourceKey }
  | { type: 'raid'; otherTribeId: TribeId; x: number; y: number }
  | { type: 'buildMonument'; settlementId: string }
  | { type: 'invent'; tech: TechName }
  | { type: 'mutateGenome'; trait: TraitKey; delta: number }
  | { type: 'coinWord'; concept: string; glyph: string; word?: string }
  | { type: 'terraform'; x: number; y: number; kind: TerraformKind }
  | { type: 'enactLaw'; kind: LawKind; lawKind?: LawKind; rule?: string }

interface TribeCtx {
  readonly epoch: number
  readonly season: string
  readonly climate: string
  readonly activeCrisis: string | null
  readonly width: number
  readonly height: number
  readonly tribe: TribeSelfObs
  readonly settlements: SettlementObs[]
  readonly explorers: ExplorerObs[]
  readonly otherTribes: OtherTribeObs[]
  readonly monoliths: MonolithObs[]
  readonly herds: HerdObs[]
  readonly tiles: TileObs[]
  readonly fertileSites: { x: number; y: number; biome: BiomeKind; flora: number; coastal: boolean; distance: number }[]
  readonly techCatalog: TechInfo[]
  readonly field: FieldAPI
  readonly genetics: GeneticsAPI
  readonly language: LanguageAPI
  readonly law: LawAPI
  state: TribeState

  // Spatial and knowledge helpers
  dist(x1: number, y1: number, x2: number, y2: number): number
  tileAt(x: number, y: number): TileObs | null
  stepToward(fx: number, fy: number, tx: number, ty: number, canSail?: boolean): { x: number; y: number } | null
  hasTech(tech: TechName): boolean
  canAfford(tech: TechName): boolean

  // Civilization action helpers (calling any helper queues the action for this epoch)
  forage(settlementId: string): TribeAction
  farm(settlementId: string): TribeAction
  buildSettlement(x: number, y: number, name?: string): TribeAction
  craftBoat(settlementId: string): TribeAction
  explore(explorerId: string, targetX: number, targetY: number): TribeAction
  tradeWith(otherTribeId: TribeId, offer: ResourceKey, request: ResourceKey): TribeAction
  raid(otherTribeId: TribeId, targetX: number, targetY: number): TribeAction
  buildMonument(settlementId: string): TribeAction
  invent(tech: TechName): TribeAction
  terraform(x: number, y: number, kind: TerraformKind): TribeAction

  // Return all actions queued so far
  orders(): TribeAction[]

  // Suspend into Tinker's scored NatLang tribal instinct model to pick among >=2 distinct options
  decide<T extends string = string>(key: string, question: string, options: readonly T[], evidence?: unknown): Promise<T>
}
