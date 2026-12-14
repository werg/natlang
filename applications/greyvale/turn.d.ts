type Volume = 'whisper' | 'speak' | 'shout'
type Act = 'rest' | 'drill' | 'claim' | 'load' | 'recruit'
type Motion = { person: string; distance: number; lost: 'last' | 'stop' } | { sites: string[] }
interface Book {
  id: string
  title: string
  verse: string
  body?: string
}
interface Plan {
  motion?: Motion | null
  book?: { id: string; choice: 'pass' | 'learn' | 'decline' | 'carry'; to?: string }
  title: string
  step?: string
  act?: Act
  speech?: string
  command?: string
  to?: string
  approach?: string
  interact?: { id: string; method: string; version: number; to?: string }
  volume?: Volume
  transfers?: { to: string; food: number; text: string; dispatch?: boolean }[]
  state?: Record<string, unknown>
  device?: string
  lesson?: string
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
  version: number
  enter(): Promise<Plan>
  leave(): Promise<Plan>
  visit(): Promise<Plan>
  notice?: string
  grain?: number
  inspect(): Promise<Details>
  use(): Promise<Plan>
}
interface Actor extends Person {
  remind(beats: number, text: string): Promise<void>
  surroundings(): Promise<Reference[]>
  look(): Promise<Person[]>
  listen(): Promise<Voice[]>
  say(text: string, volume?: Volume): Promise<Plan>
  travelTo(destination: string): Promise<Plan>
  decide<T extends string>(key: string, question: string, options: T[], evidence: unknown): Promise<T>
}
interface Turn {
  books: Book[]
  learned?: Record<string, Book>
  practice(id: string): Promise<ReturnType<Turn['play']> | ReturnType<Turn['wait']> | Plan[]>
  lessons: string[]
  delivery?: { book: string; site: string; reader: string }
  motion: Motion | null
  follow(person: Person, distance?: number, lost?: 'last' | 'stop'): Plan
  circuit(sites: string[]): Plan
  stop(): Plan
  self: Actor
  event: EventData
  weather: string
  wetness: number
  inside: string | null
  possessions: Letter[]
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
  adviceNow: string
  objective: string
  rules: string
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
  answer: { key: string; value: string } | null
  play(plan: Plan): { kind: 'play'; plan: Plan }
  wait(): { kind: 'wait' }
  ask(key: string, question: string, options: string[], evidence: unknown): unknown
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
interface Letter extends Reference {
  open(): Promise<string>
  pass(to: Person): Promise<Plan>
}
interface EventData {
  book?: string
  delivery?: { site: string; reader: string }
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
