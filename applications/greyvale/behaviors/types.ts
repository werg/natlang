export type Belief = { topic: string; claim: string; confidence: string; reason: string; watch: number }
/** The person making a decision, as they know themselves. */
export type Person = {
  name: string
  oath: string
  lessons: string[]
  order: string
  here: string
  watch: number
  beliefs: Belief[]
}
