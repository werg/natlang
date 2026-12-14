type Volume = 'whisper' | 'speak' | 'shout'
type Act = 'rest' | 'drill' | 'claim' | 'load' | 'recruit'
interface Plan {
  title: string
  step?: string
  act?: Act
  speech?: string
  command?: string
  to?: string
  approach?: string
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
interface Person {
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
interface Fixture extends Details {
  inspect(): Promise<Details>
  use(): Promise<Plan>
}
interface Actor extends Person {
  look(): Promise<Person[]>
  listen(): Promise<Voice[]>
  say(text: string, volume?: Volume): Promise<Plan>
  travelTo(destination: string): Promise<Plan>
  decide<T extends string>(key: string, question: string, options: T[], evidence: unknown): Promise<T>
}
interface Turn {
  self: Actor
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
