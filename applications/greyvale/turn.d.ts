type Volume = 'whisper' | 'speak' | 'shout'
type Act = 'rest' | 'drill' | 'claim' | 'load' | 'recruit'
type Motion =
  { fixture: string } | { person: string; distance: number; lost: 'last' | 'stop' } | { sites: string[] }
interface Book {
  id: string
  title: string
  verse: string
  hook?: string
  body?: string
}
interface Plan {
  write?: { text: string; site?: string }
  bind?: { title: string; verse: string; body?: string; hook?: string }
  motion?: Motion | null

  title: string
  step?: string
  act?: Act
  speech?: string
  command?: string
  to?: string
  approach?: string
  interact?: { id: string; method: string; version: number; to?: string; delivery?: Address }
  volume?: Volume
  transfers?: { to: string; food: number; text: string; dispatch?: string }[]
  state?: Record<string, unknown>
  lesson?: string
  /** With act claim: the household this person stands for at the bell (default their own). */
  for?: 'blue' | 'red'
}
interface Voice {
  watch: number
  speaker: string
  side: string
  text: string
  db: number
  volume: Volume
  understood: boolean
  direct: boolean
  overheard: boolean
}
interface Person extends Reference {
  id: string
  name: string
  at: string
  rank: string
  superior: string | null
  side: string
  food?: number
  distance: number
  approach(): Promise<Plan>
  tell(text: string, volume?: Volume): Promise<Plan>
}
interface Details {
  id: string
  name: string
  kind: string
  act?: Act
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
  approach(): Promise<Plan>
  version: number
  enter(): Promise<Plan>
  leave(): Promise<Plan>
  visit(): Promise<Plan>
  notice?: string
  grain?: number
  inspect(): Promise<Details>
  use(): Promise<Plan>
}
interface Cue {
  at?: string
  person?: string
  idle?: true
  watch?: number
}
interface Episode {
  source: 'sight' | 'report' | 'letter' | 'voice' | 'note' | 'lesson' | 'belief' | 'gift' | 'promise' | 'compact'
  watch: number
  person?: string | null
  text: string
  at?: string
}
interface Belief {
  topic: string
  claim: string
  confidence: 'doubtful' | 'likely' | 'certain'
  reason: string
  watch: number
}
interface Actor extends Person {
  believe(topic: string, claim: string, confidence: Belief['confidence'], reason: string): Promise<void>
  intend(goal: string, cue: Cue, progress: unknown): Promise<void>
  remember(text: string): Promise<void>
  recall(query?: {
    source?: Episode['source']
    person?: string
    at?: string
    since?: number
    contains?: string
    limit?: number
  }): Promise<Episode[]>
  write(text: string, site?: string): Promise<Plan>
  bind(title: string, verse: string, body?: string, hook?: string): Promise<Plan>
  resumeIn(beats: number, progress: unknown): Promise<void>
  remind(beats: number, text: string): Promise<void>
  surroundings(): Promise<Reference[]>
  look(): Promise<Person[]>
  listen(): Promise<Voice[]>
  say(text: string, volume?: Volume): Promise<Plan>
  travelTo(destination: string): Promise<Plan>
  decide<T extends string>(key: string, question: string, options: T[], evidence: unknown): Promise<T>
}
interface Turn {
  beliefs: Belief[]
  places: Record<string, string>
  learned?: Record<string, Book>
  practice(id: string): Promise<ReturnType<Turn['play']> | ReturnType<Turn['wait']>>
  lessons: string[]

  intentions: { goal: string; cue: Cue }[]
  motion: Motion | null
  inTown: boolean
  follow(person: Person, distance?: number, lost?: 'last' | 'stop'): Plan
  circuit(sites: string[]): Plan
  stop(): Plan
  self: Actor
  event: EventData
  weather: string
  wetness: number
  inside: string | null
  possessions: Possession[]
  nearbyItems: Possession[]
  memories: { name: string; id: string; at: string; watch: number }[]
  objects: Fixture[]
  visible: Person[]
  sounds: { kind: string; db: number; watch: number }[]
  voices: Voice[]
  here: string
  home: string
  objectiveSite: string
  id: string
  name: string
  side: string
  rank: string
  superior: string | null
  receipts: unknown[]
  bells: number[]
  objective: string
  /** The households that contend for the bell. */
  households: { id: 'blue' | 'red'; name: string }[]
  /** What this person has witnessed of each household (villagers only): bread given, loans kept or broken, promises. */
  regard: { witnessed: number; digest: string; promises: string[]; [household: string]: unknown }
  receivers: string[]
  elevation: number
  noise: number
  food: number
  fatigue: number
  morale: number
  foes: number
  skill: number
  beat: number
  watch: number
  stock: number
  training: boolean
  memory: string
  sealed: string
  letters: { from: string; text: string }[]
  roads: Record<string, string>
  next: Record<string, string>
  steps: string[]
  acts: string[]
  state: Record<string, any>
  play(plan: Plan): { kind: 'play'; plan: Plan }
  wait(): { kind: 'wait' }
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
  study?(): Promise<Plan>
  put?(): Promise<Plan>
  take?(): Promise<Plan>
  loan?: { owner: string; lender: string; borrower: string; watch: number }
  lend?(to: Person): Promise<Plan>
  pass?(to: Person, delivery?: Address): Promise<Plan>
}
interface EventData {
  item?: string
  version?: number
  delivery?: Address
  goal?: string
  progress?: unknown
  person?: string
  name: string
  choice?: string
  watch: number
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
interface Workshop {
  decide: Actor['decide']
  id: string
  name: string
  state: Record<string, any>
  grain: number
  weather: string
  grind(amount: number): Promise<void>
  post(text: string): Promise<void>
  dry(): Promise<void>
}
