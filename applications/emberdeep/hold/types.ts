/** One dwarf as the hold's functions see them. */
export type Dwarf = {
  name: string
  /** A short line about who they are, such as "a night owl who sleeps through the morning". */
  trait: string
}
export type Work = 'dig' | 'haul' | 'harvest' | 'chop' | 'build' | 'craft'
export type Direction = 'here' | 'north' | 'south' | 'east' | 'west' | 'northeast' | 'northwest' | 'southeast' | 'southwest'
export type Structure = 'none' | 'bed' | 'kitchen' | 'forge' | 'mason'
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
