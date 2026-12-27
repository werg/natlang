/** What a dwarf knows and can do. Every read sees the hold as it is now. Every list holds only things the dwarf
 * can reach and nobody else has claimed, sorted nearest first. An empty list means there is none. A job method
 * starts the job at once and resolves when the job ends: return ctx.dig(spot) ends the routine with that job. */
interface Ctx {
  /** Day number, from 1. */
  day: number
  /** Hour of the day, 0 to 23. */
  hour: number
  /** True from hour 20 to hour 5. Crawlers come out of the crack at night. */
  night: boolean
  /** This dwarf's name. */
  name: string
  trait: string
  x: number
  y: number
  /** 0 is full, 10 is starving. */
  hunger: number
  /** 0 is fresh, 10 is exhausted. */
  rest: number
  /** 0 is miserable, 10 is content. */
  mood: number
  /** 10 is whole, 0 is dead. */
  health: number
  /** The kind of item in hand, or null. */
  carrying: keyof Stock | null
  /** 0 to 10. Higher works faster. */
  skills: Record<Skill, number>
  /** Private notes kept between calls. Set fields on it to remember things. */
  state: DwarfState
  others: Other[]
  /** Relationships with other living dwarves (positive is friendship/ally, negative is rivalry/feud). */
  bonds: Bond[]
  /** Items in the stockpile, by kind. */
  stock: Stock
  /** The steward's priorities for today, most important first. */
  priorities: Work[]
  /** Standing orders from the overseer for this dwarf or everyone, oldest first. */
  orders: string[]
  /** Rock marked for digging. */
  digs: Spot[]
  /** Items lying outside the stockpile that can be hauled to it. */
  loose: Loose[]
  /** Ripe mushrooms on moss. */
  mushrooms: Spot[]
  /** Trees on the surface. */
  trees: Spot[]
  /** Places marked for building. ready is true when the stock holds the materials. */
  sites: Site[]
  /** Built workshops that nobody is using. */
  stations: Station[]
  /** Beds nobody is using. */
  beds: Spot[]
  /** Crawlers inside the hold. */
  threats: Threat[]
  /** Short lines spoken near this dwarf lately, newest last. */
  heard: string[]
  /** Recent hold-wide rally signals sent via ctx.rally(msg), newest last. */
  signals: Signal[]
  /** Visiting subterranean merchant caravan at the surface entrance, or null. */
  merchant: Merchant | null
  /** Active emergent underground dilemma awaiting the overseer's decision, or null. */
  dilemma: ActiveDilemma | null
  /** Distributed spatial & station claim mutexes for deadlock-free work-stealing and anti-collision. */
  locks: LocksApi
  /** Real-time supply-chain bottleneck DAG analyzer across crafting recipes. */
  logistics: LogisticsApi
  /** Exact BFS tunnel flow-field distance queries (never Euclidean shortcuts through rock). */
  flow: FlowApi
  /** Structured Hold Blackboard for multi-dwarf producer/consumer coordination pipelines. */
  board: BoardApi

  dig(spot: Spot): Promise<Done>
  haul(item: Loose): Promise<Done>
  harvest(spot: Spot): Promise<Done>
  chop(tree: Spot): Promise<Done>
  build(site: Site): Promise<Done>
  /** Work a station (reload ballista with 'bolt', brew 'ale' at tavern, forge 'runegear' at enchanter). Without a recipe the first of station.canMake is made. */
  craft(station: Station, recipe?: Recipe): Promise<Done>
  /** Brew Mushroom Ale at a built tavern (shorthand for ctx.craft(tavern, 'ale')). */
  brew(tavern: Station): Promise<Done>
  /** Enchant Masterwork Runic Gear at a built enchanter (shorthand for ctx.craft(enchanter, 'runegear')). */
  enchant(enchanter: Station): Promise<Done>
  /** Eat a meal, drink mushroom ale, or eat a raw mushroom from the stockpile. */
  eat(): Promise<Done>
  /** Sleep in the bed, or on the floor without one. Sleep lasts until rested. */
  sleep(bed?: Spot): Promise<Done>
  fight(threat: Threat): Promise<Done>
  /** Run to the great hall, away from crawlers. */
  flee(): Promise<Done>
  wander(): Promise<Done>
  /** Stand still for some ticks (default 8; four ticks are one second). */
  idle(ticks?: number): Promise<Done>
  /** Say a short line aloud now. */
  say(line: string): void
  /** Broadcast a hold-wide signal to coordinate other dwarves (visible in ctx.signals). */
  rally(msg: string): void
  /** Ask your own judgment to choose one of options. Use a fixed key for each kind of question. */
  decide<T extends string = string>(key: string, question: string, options: readonly T[], evidence?: unknown): Promise<T>
}
interface DwarfState {
  digs?: number
  posted?: boolean
  locked?: string
  holder?: string | null
  first?: boolean
  refused?: string
  [key: string]: unknown
}
interface BoardPayload {
  id?: string
  kind?: string
  x?: number
  y?: number
  recipe?: Recipe
  missingInput?: keyof Stock | null
  note?: string
  [key: string]: unknown
}
type Work = 'dig' | 'haul' | 'harvest' | 'chop' | 'build' | 'craft'
type Recipe = 'meal' | 'ingot' | 'block' | 'jewel' | 'bolt' | 'ale' | 'runegear'
type Skill = 'mining' | 'hauling' | 'farming' | 'building' | 'cooking' | 'smithing' | 'masonry' | 'fighting'
interface Other {
  name: string
  x: number
  y: number
  distance: number
  /** What they are doing, such as "dig", "eat" or "idle". */
  doing: string
  hunger: number
  health: number
}
interface Bond {
  with: string
  /** From -10 (bitter feud) to +10 (sworn ally). */
  score: number
  status: 'ally' | 'friend' | 'neutral' | 'rival' | 'feud'
  lastReason?: string
}
interface Merchant {
  name: string
  x: number
  y: number
  distance: number
  wares: string[]
}
interface ActiveDilemma {
  title: string
  kicker: string
  options: string[]
}
interface Stock {
  stone: number
  ore: number
  gem: number
  wood: number
  mushroom: number
  meal: number
  ale: number
  ingot: number
  block: number
  jewel: number
  relic: number
  runegear: number
}
interface Spot {
  id: string
  x: number
  y: number
  /** Steps to get there. */
  distance: number
}
interface Loose extends Spot {
  kind: keyof Stock
}
interface Site extends Spot {
  kind: 'bed' | 'kitchen' | 'forge' | 'mason' | 'brazier' | 'ballista' | 'tavern' | 'enchanter' | 'pillar'
  ready: boolean
}
interface Station extends Spot {
  kind: 'kitchen' | 'forge' | 'mason' | 'ballista' | 'tavern' | 'enchanter'
  /** The recipes whose inputs are in stock now. For ballista, 'bolt' reloads ammo. */
  canMake: Recipe[]
  /** Remaining bolts on a ballista turret. */
  ammo?: number
}
interface Threat extends Spot {
  health: number
  kind: 'crawler' | 'stalker' | 'skitterer'
}
interface Signal {
  from: string
  msg: string
  x: number
  y: number
  distance: number
  age: number
}
/** How a job ended: ok, or why it could not be done or was cut short. */
interface Done {
  ok: boolean
  reason?: string
}
interface LocksApi {
  /** Acquire or renew a distributed mutex on `key` for `ttlTicks` ticks (4–240, default 40). Returns false if another dwarf holds it. */
  acquire(key: string, ttlTicks?: number): boolean
  /** Return the name of the dwarf currently holding `key`, or null if free. */
  heldBy(key: string): string | null
  /** Release `key` early if held by this dwarf. */
  release(key: string): boolean
}
interface Bottleneck {
  recipe: Recipe
  station: 'kitchen' | 'forge' | 'mason' | 'ballista' | 'tavern' | 'enchanter'
  /** Most starved input resource (e.g. 'ore', 'wood', 'gem', 'ingot', 'mushroom', 'stone'), or null when inputs are stocked. */
  missingInput: keyof Stock | null
  /** Net wealth gained per work tick when this recipe runs. */
  projectedWealthPerTick: number
  /** Active dwarves currently using or queued on stations for this recipe. */
  stationQueueDepth: number
  /** True when at least one built workshop exists for this recipe. */
  stationBuilt: boolean
  /** Input starvation ratio from 0 (supplied) to 1 (starved). */
  starvationRate: number
}
interface LogisticsApi {
  /** Return the highest-priority supply-chain bottleneck across all recipes right now. */
  bottleneck(): Bottleneck
  /** Return supply-chain metrics for every recipe, sorted by bottleneck priority. */
  all(): Bottleneck[]
}
interface FlowTarget {
  id: string
  kind: string
  x: number
  y: number
  /** Exact BFS tunnel steps to reach or work this target. */
  distance: number
  source: 'tile' | 'item' | 'station' | 'landmark'
}
interface InstabilitySpot {
  x: number
  y: number
  /** Roof stress at this tile, from 0 (solid) to 1 (imminent cave-in). */
  stress: number
  /** Exact flow-field path cost to reach this tile. */
  distance: number
}
interface InstabilityReport {
  /** Roof stress at the queried tile (or this dwarf's tile), from 0 (solid) to 1 (imminent cave-in). */
  local: number
  /** Peak roof stress anywhere across explored tunnels (0 to 1). */
  max: number
  /** Highest-stress explored tile needing a support pillar, or null when roofs are safe. */
  worst: InstabilitySpot | null
  /** Number of explored floor tiles with dangerous roof stress (>= 0.45). */
  unstableTiles: number
  /** Number of explored flooded floor tiles slowing movement right now. */
  floodedTiles: number
}
interface FlowApi {
  /** Exact weighted tunnel flow-field path cost from this dwarf to (x, y) (flooded tiles cost 3×), or -1 if unreachable. */
  distance(x: number, y: number): number
  /** Nearest reachable explored tile, loose item, built station, hazard ('unstable', 'flood'), or landmark ('stockpile', 'hall') of `kind`. */
  nearestByKind(kind: string): FlowTarget | null
  /** Query cavern roof stress & flood telemetry at (x, y) or the dwarf's current tile. Build 'pillar' sites to stabilize roofs and drain floods. */
  instability(x?: number, y?: number): InstabilityReport
}
interface BoardEntry {
  id: string
  channel: string
  from: string
  x: number
  y: number
  age: number
  payload: BoardPayload
}
interface BoardApi {
  /** Post a structured message onto `channel` (e.g. 'ore-drops', 'forge-queue', 'alerts') for other dwarves to consume. */
  post(channel: string, payload: BoardPayload | string | number | boolean): BoardEntry
  /** Read recent messages on `channel`, oldest first (newest last). */
  read(channel: string): BoardEntry[]
}
