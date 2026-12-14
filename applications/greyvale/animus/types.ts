export type Volume = 'whisper' | 'speak' | 'shout'
/** A place the Animus may route a letter: a site id and the reader's name. */
export type Address = { site: string; reader: string }
/**
 * One thing the bearer's body does, in order. `id` is a person, object, light or site id from world;
 * `item` is an id from world.player.pack or world.nearbyItems.
 */
export type Step =
  | { op: 'go'; id: string }
  | { op: 'mark'; name: string }
  | { op: 'forget'; id: string }
  | { op: 'say'; text: string; id?: string; volume?: Volume }
  | { op: 'order'; id: string; text: string; volume?: Volume }
  | { op: 'give'; id: string; amount: number }
  | { op: 'hand'; item: string; id: string; delivery?: Address }
  | { op: 'lend'; item: string; id: string }
  | { op: 'write'; text: string; id?: string; site?: string; request?: string }
  | { op: 'bind'; title: string; verse: string; body?: string; hook?: string }
  | { op: 'kindle' | 'inspect' | 'enter' | 'leave' | 'visit' | 'load' | 'claim'; id: string }
  | { op: 'take' | 'put'; item: string }
  | { op: 'pledge'; id: string; item: string; version: number }
  | { op: 'release'; id: string; compact: string }
  | { op: 'seminar'; id: string; item: string; version: number; text: string }
  | { op: 'rest' }
  | { op: 'wait' }
  | { op: 'recall' }
/** One suggestion for the commander: what to send, in which voice. */
export type Suggestion = { label: string; mode: 'say' | 'animus' | 'mira'; text: string; to?: string }

export type Place = { id: string; name: string; x: number; z: number }
export type Item = { id: string; version: number; kind: string; title: string }
export type Outlook = {
  player: Place & { at: string; inside?: string | null; food: number; fatigue: number; pack: Item[] }
  sites: Place[]
  waymarks: (Place & { watch: number })[]
  people: (Place & { rank: string; side: string; superior?: string | null })[]
  objects: (Place & { verbs: string[]; kind: string })[]
  nearbyItems: Item[]
  council: boolean
  t: number
  weather: string
  bells: number[]
  journal: { who: string; text: string }[]
  scripts: string
}
export type Departure = Step | { op: 'explore'; id: string }
