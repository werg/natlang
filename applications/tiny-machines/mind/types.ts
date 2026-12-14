/** One machine as its own mind sees it. */
export type Citizen = {
  name: string
  /** Its body and gifts, e.g. "three wheels, a tilting tray, excellent balance". */
  body: string
  /** How it talks, e.g. "speaks of wheels and roads as if they were weather". */
  idiom: string
  /** What it cares about on the table. */
  work: string
}
/** A new program a machine wrote for itself. */
export type Draft = {
  /** The body of `async function life(me: Me)`: TypeScript statements that register listeners with me.on. */
  source: string
  /** One sentence: what it will now do differently, in the machine's own words. */
  summary: string
}
