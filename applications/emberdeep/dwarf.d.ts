/** What a dwarf knows when choosing their next job. Every list holds only things the dwarf can reach and
 * nobody else has claimed, sorted nearest first. An empty list means there is none. */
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

  dig(spot: Spot): Job
  haul(item: Loose): Job
  harvest(spot: Spot): Job
  chop(tree: Spot): Job
  build(site: Site): Job
  /** Work a station. Without a recipe the first of station.canMake is made. */
  craft(station: Station, recipe?: Recipe): Job
  /** Eat a meal from the stockpile, or a mushroom when there is no meal. */
  eat(): Job
  /** Sleep in the bed, or on the floor without one. Sleep lasts until rested. */
  sleep(bed?: Spot): Job
  fight(threat: Threat): Job
  /** Run to the great hall, away from crawlers. */
  flee(): Job
  wander(): Job
  /** Stand still for some ticks (default 8; four ticks are one second). */
  idle(ticks?: number): Job
  /** Say a short line aloud along with the next job you return. */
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
interface Job {
  do: string
}
