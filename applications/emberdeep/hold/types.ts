/** One dwarf as the hold's functions see them. */
export type Dwarf = {
  name: string
  /** A short line about who they are, such as "a night owl who sleeps through the morning". */
  trait: string
}
export type Work = 'dig' | 'haul' | 'harvest' | 'chop' | 'build' | 'craft'
export type Direction = 'here' | 'north' | 'south' | 'east' | 'west' | 'northeast' | 'northwest' | 'southeast' | 'southwest'
export type Structure = 'none' | 'bed' | 'kitchen' | 'forge' | 'mason' | 'brazier' | 'ballista' | 'tavern' | 'enchanter' | 'pillar'
/** A place the overseer named, relative to a landmark. */
export type Place = {
  /** Exactly one of the offered landmark names. */
  landmark: string
  /** Which way from the landmark; "here" for the landmark itself. */
  direction: Direction
  /** Tiles from the landmark, 0 for the landmark itself. */
  distance: number
  /** Width of the area in tiles, 1 for a single tile or a tunnel. */
  width: number
  /** Height of the area in tiles. */
  height: number
  /** What to build there, or "none" for digging. */
  structure: Structure
}
/** A dwarf's habits and the line they say when they take over. */
export type Charter = {
  /** TypeScript statements that run before the founders' routine, each rule of the form if (condition) return ctx.job(...). */
  habits: string
  /** What the dwarf says about the change, in their own voice, at most ten words. */
  note: string
}
/** What the hold looks like at dawn. */
export type Census = {
  day: number
  /** The last day of the charter. */
  lastDay: number
  wealth: number
  goal: number
  dwarves: number
  /** Items in the stockpile, by kind. */
  stock: Record<string, number>
  /** Built stations, by kind. */
  stations: Record<string, number>
  /** Sites waiting to be built. */
  sites: number
  /** Rock tiles marked for digging. */
  marked: number
  /** Items lying outside the stockpile. */
  loose: number
  /** Ripe mushrooms. */
  mushrooms: number
  /** What happened in the night and yesterday, one sentence each. */
  news: string[]
}
export type Plan = {
  /** The work kinds, most important first. Include each kind at most once. */
  priorities: Work[]
  /** One short sentence for the hold. */
  note: string
}

/** A visiting subterranean caravan merchant as seen by the barter agent. */
export type MerchantInfo = {
  name: string
  title: string
  day: number
  /** Wares the merchant currently carries and wants to trade. */
  wares: string[]
  /** Standard example trades the merchant offered on arrival. */
  offers: string[]
}

/** The outcome of a plain-English barter negotiation with a visiting merchant. */
export type BarterDeal = {
  /** True when the merchant agrees to the trade; false when refusing or countering. */
  accepted: boolean
  /** The merchant's spoken reply in character, at most 25 plain words. */
  reply: string
  /** Items the hold hands over (keys from stone, ore, gem, wood, mushroom, meal, ale, ingot, block, jewel, relic, runegear; positive integer counts). Empty object when accepted is false. */
  give: Record<string, number>
  /** Items the merchant hands to the hold (same valid keys; positive integer counts). Empty object when accepted is false. */
  receive: Record<string, number>
  /** Optional custom habit scroll (one short directive sentence for a dwarf) if bartered for, otherwise empty string. */
  scroll: string
}

/** Snapshot of the hold's living society given to the generative dilemma director. */
export type HoldChronicle = {
  day: number
  wealth: number
  goal: number
  dwarves: { name: string; trait: string; mood: number; health: number }[]
  /** Notable friendships or rivalries in the hold, e.g. "Kesh & Bodil (allies, +4.2)". */
  bonds: string[]
  stock: Record<string, number>
  stations: string[]
  losses: number
  recentNews: string[]
  pastDilemmas: string[]
}

/** Concrete world effect applied when a dilemma option is chosen. */
export type DilemmaEffect = {
  /** Stockpile changes by resource name (positive grants, negative spends). Valid keys: stone, ore, gem, wood, mushroom, meal, ale, ingot, block, jewel, relic, runegear. */
  stock: Record<string, number>
  /** Mood shift for all living dwarves, between -3 and 3. */
  moodDelta: number
  /** Social bond shift across dwarves, between -3 and 3. */
  bondDelta: number
  /** Optional world event: "none", "new_dwarf", "spawn_threat", "reveal_vein", "heal_all", or "grant_scroll". */
  special: 'none' | 'new_dwarf' | 'spawn_threat' | 'reveal_vein' | 'heal_all' | 'grant_scroll'
  /** Trait text for new_dwarf or directive text for grant_scroll; empty string otherwise. */
  detail: string
}

export type DilemmaOption = {
  /** Short action label, 2 to 6 words. */
  label: string
  /** One short sentence hinting at the risk or reward. */
  hint: string
  /** One-sentence chronicle entry when chosen. */
  outcome: string
  effect: DilemmaEffect
}

/** An emergent, non-scripted underground dilemma tailored to the hold. */
export type Dilemma = {
  /** Dramatic title, 2 to 6 words. */
  title: string
  /** Short category badge such as "Asylum", "Discovery", "Tavern", "Omen", or "Rivalry". */
  kicker: string
  /** Two or three vivid sentences grounded in the hold's actual dwarves, wealth, stations and bonds. */
  description: string
  /** Two or three concrete choices with distinct world effects. */
  options: DilemmaOption[]
}
