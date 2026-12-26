export type Belief = { topic: string; claim: string; confidence: string; reason: string; hour: number }
/** The person making a decision, as they know themselves. */
export type Person = {
  name: string
  oath: string
  lessons: string[]
  order: string
  here: string
  hour: number
  beliefs: Belief[]
}
/** An emergent incident that alters stocks, morale, memories, and rumors across Greyvale. */
export type ValleyIncident = {
  title: string
  kind: 'sabotage' | 'scribe' | 'smugglers' | 'debate' | 'shortage' | 'patronage'
  site: 'keep' | 'watch' | 'mill' | 'west' | 'bridge' | 'east' | 'red' | 'ford'
  summary: string
  rumor: string
  rumorSource: string
  stockDelta: number
  moraleDelta: number
  witnessNote: string
  scriptTitle: string
  scriptVerse: string
}
