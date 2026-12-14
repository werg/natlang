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
  carrying: string | null
  /** 0 to 10. Higher works faster. */
  skills: Record<Skill, number>
  /** Private notes kept between calls. Set fields on it to remember things. */
  state: Record<string, any>
  others: Other[]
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

  dig(spot: Spot): Promise<Done>
  haul(item: Loose): Promise<Done>
  harvest(spot: Spot): Promise<Done>
  chop(tree: Spot): Promise<Done>
  build(site: Site): Promise<Done>
  /** Work a station. Without a recipe the first of station.canMake is made. */
  craft(station: Station, recipe?: Recipe): Promise<Done>
  /** Eat a meal from the stockpile, or a mushroom when there is no meal. */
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
  /** Ask your own judgment to choose one of options. Use a fixed key for each kind of question. */
  decide(key: string, question: string, options: string[], evidence?: unknown): Promise<string>
}
type Work = 'dig' | 'haul' | 'harvest' | 'chop' | 'build' | 'craft'
type Recipe = 'meal' | 'ingot' | 'block' | 'jewel'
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
interface Stock {
  stone: number
  ore: number
  gem: number
  wood: number
  mushroom: number
  meal: number
  ingot: number
  block: number
  jewel: number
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
  kind: 'bed' | 'kitchen' | 'forge' | 'mason'
  ready: boolean
}
interface Station extends Spot {
  kind: 'kitchen' | 'forge' | 'mason'
  /** The recipes whose inputs are in stock now. */
  canMake: Recipe[]
}
interface Threat extends Spot {
  health: number
}
/** How a job ended: ok, or why it could not be done or was cut short. */
interface Done {
  ok: boolean
  reason?: string
}
