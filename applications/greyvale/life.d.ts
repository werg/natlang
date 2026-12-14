// A person's program in Greyvale. Each method body runs as `async function (this: Me, event: EventData)` with
// `ctx: Scene` in scope. Act by awaiting `this` (also `me`) or a reference's methods; each action changes the
// world at once and resolves with a Done when it is finished. Return when there is nothing more to do.
type Volume = 'whisper' | 'speak' | 'shout'
type Household = 'blue' | 'red'
interface Done {
  ok: boolean
  /** Why the action did not happen or did not finish. */
  reason?: string
  [key: string]: unknown
}
interface Reference {
  id: string
  name: string
  at: string
  scope: 'local' | 'distant' | 'owned' | 'inside'
  /** Only operations named here exist in this observation. */
  grants: Record<string, string>
  describe(): Promise<string>
  methods(): Promise<Record<string, string>>
}
interface Person extends Reference {
  rank: string
  superior: string | null
  side: string
  food?: number
  distance: number
  /** Walk to stand beside them. */
  approach(): Promise<Done>
  /** Speak to them directly. */
  tell(text: string, volume?: Volume): Promise<Done>
}
interface Details {
  id: string
  name: string
  kind: string
  act?: 'rest' | 'drill' | 'claim' | 'load' | 'recruit'
  remaining?: number
  lift?: number
  noise?: number
  yield?: number
  market?: number
  recovery?: number
  score?: number
  practice?: number
}
interface Fixture extends Details, Reference {
  version: number
  notice?: string
  grain?: number
  approach(): Promise<Done>
  enter(): Promise<Done>
  leave(): Promise<Done>
  visit(): Promise<Done>
  inspect(): Promise<Details>
  /** Do what this place is for (its act), for as long as that takes. */
  use(): Promise<Done>
}
interface Address {
  site: string
  reader: string
}
interface Possession extends Reference {
  kind: 'book' | 'letter' | 'coat'
  presence?: number
  version: number
  title: string
  open?(): Promise<string>
  request?: { site: string; returnTo: string; author: string }
  report?: { at: string; t: number; witness: string }
  from?: string
  study?(): Promise<Done>
  put?(): Promise<Done>
  take?(): Promise<Done>
  loan?: { owner: string; lender: string; borrower: string; hour: number }
  lend?(to: Person): Promise<Done>
  pass?(to: Person, delivery?: Address): Promise<Done>
}
interface Voice {
  hour: number
  speaker: string
  side: string
  text: string
  db: number
  volume: Volume
  understood: boolean
  direct: boolean
  overheard: boolean
}
interface Episode {
  source: 'sight' | 'report' | 'letter' | 'voice' | 'note' | 'lesson' | 'belief' | 'gift' | 'promise' | 'compact'
  hour: number
  person?: string | null
  text: string
  at?: string
}
interface Belief {
  topic: string
  claim: string
  confidence: 'doubtful' | 'likely' | 'certain'
  reason: string
  hour: number
}
interface Book {
  id: string
  title: string
  verse: string
  hook?: string
  body?: string
}
type Motion =
  { fixture: string } | { person: string; distance: number; lost: 'last' | 'stop' } | { sites: string[] }
interface Me extends Reference {
  /** Private variables; they survive a save. */
  state: Record<string, any>
  // Acting. Each resolves when the action is finished; a new physical action interrupts the one under way.
  say(text: string, volume?: Volume): Promise<Done>
  /** Speak an order: your direct reports who hear and understand it take it as theirs. */
  command(words: string, volume?: Volume): Promise<Done>
  /** Walk to a mapped place; resolves on arrival. */
  travelTo(place: string): Promise<Done>
  follow(person: Person, distance?: number, lost?: 'last' | 'stop'): Promise<Done>
  /** Walk through mapped places in order; resolves at the last. */
  circuit(places: string[]): Promise<Done>
  stop(): Promise<Done>
  rest(): Promise<Done>
  drill(): Promise<Done>
  /** Fill your pack with rations from the store here. */
  load(): Promise<Done>
  recruit(): Promise<Done>
  /** At the bell: stand for a household (your own by default) until this hour's contest; resolves with its outcome. */
  claim(household?: Household): Promise<Done>
  /** Hand bread (and a written note, or a report of a place you have seen) to an ally beside you. */
  give(person: Person, food: number, note?: string, report?: string): Promise<Done>
  write(text: string, site?: string): Promise<Done>
  bind(title: string, verse: string, body?: string, hook?: string): Promise<Done>
  wait(seconds: number): Promise<Done>
  // Thinking and memory.
  decide<T extends string>(key: string, question: string, options: T[], evidence: unknown): Promise<T>
  believe(topic: string, claim: string, confidence: Belief['confidence'], reason: string): Promise<void>
  remember(text: string): Promise<void>
  recall(query?: {
    source?: Episode['source']
    person?: string
    at?: string
    since?: number
    contains?: string
    limit?: number
  }): Promise<Episode[]>
  /** onTimer runs after this many seconds with event.text. */
  remind(seconds: number, text: string): Promise<void>
  look(): Promise<Person[]>
  listen(): Promise<Voice[]>
  surroundings(): Promise<Reference[]>
  /** Run a living script learned from a book. */
  practice(book: string, event?: EventData): Promise<void>
}
/** What a person perceives now. Every read is current. */
interface Scene {
  objective: string
  objectiveSite: string
  here: string
  home: string
  inside: string | null
  inTown: boolean
  motion: Motion | null
  /** What I am doing now, if anything: travel, rest, drill, load, recruit, claim, write, bind, wait. */
  doing: string | null
  id: string
  name: string
  side: string
  rank: string
  superior: string | null
  /** The order I was last given. */
  sealed: string
  hour: number
  /** dawn, noon, dusk or night */
  daypart: string
  /** Seconds until this hour's bell contest. */
  untilBell: number
  weather: string
  wetness: number
  food: number
  fatigue: number
  morale: number
  skill: number
  foes: number
  stock: number
  training: boolean
  state: Record<string, any>
  beliefs: Belief[]
  lessons: string[]
  learned?: Record<string, Book>
  places: Record<string, string>
  roads: Record<string, string>
  /** The next place on the shortest road to each destination. */
  next: Record<string, string>
  /** What I can do here now. */
  acts: string[]
  objects: Fixture[]
  possessions: Possession[]
  nearbyItems: Possession[]
  memories: { name: string; id: string; at: string; hour: number }[]
  visible: Person[]
  sounds: { kind: string; db: number; hour: number }[]
  voices: Voice[]
  letters: { from: string; text: string }[]
  receipts: unknown[]
  memory: string
  bells: number[]
  /** The households that contend for the bell. */
  households: { id: Household; name: string }[]
  /** What this person has witnessed of each household (villagers only): bread given, loans kept or broken, promises. */
  regard: { witnessed: number; digest: string; promises: string[]; [household: string]: unknown }
  elevation: number
  noise: number
}
interface EventData {
  name: string
  hour: number
  item?: string
  version?: number
  delivery?: Address
  person?: string
  voice?: Voice
  sound?: { kind: string; db: number }
  from?: string
  food?: number
  text?: string
  weather?: string
  at?: string
  visitor?: string
  [key: string]: unknown
}
/** A workshop's methods run with this as Workshop. */
interface Workshop {
  decide: Me['decide']
  id: string
  name: string
  state: Record<string, any>
  grain: number
  weather: string
  grind(amount: number): Promise<void>
  post(text: string): Promise<void>
  /** Dry the visitor of this event. */
  dry(): Promise<void>
}
/** In every method body: the present scene, and the person (also `this`). */
declare const ctx: Scene
declare const me: Me
