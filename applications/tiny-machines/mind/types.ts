/** One citizen as its own functions see it. */
export type Citizen = {
  name: string
  /** Its body and gifts, e.g. "three wheels, a tilting tray, excellent balance". */
  body: string
  /** How it talks, e.g. "speaks of wheels and roads as if they were weather". */
  idiom: string
  /** What it does on the bench. */
  work: string
}
/** A pattern of pulses and what it means to the one who holds this convention. */
export type Convention = {
  /** "." short and "-" long pulses, e.g. "..". */
  pattern: string
  meaning: string
  /** Who taught it, or the citizen's own name if it made it up. */
  from: string
}
/** A lesson in the learner's own terms. */
export type Lesson = {
  /** The situation it applies to, from the learner's view. */
  when: string
  /** What the learner should do then. */
  then: string
  /** A signal the lesson uses, written in "." and "-", or "" if none. */
  signal: string
  /** What that signal means, or "" if none. */
  meaning: string
  /** Who taught it. */
  from: string
  /** The words it was taught with. */
  words: string
}
/** A lesson as the learner writes it down, before the host adds who taught it and the words. */
export type LessonNote = {
  /** The situation it applies to, from the learner's view. */
  when: string
  /** What the learner should do then. */
  then: string
  /** A signal the lesson uses, written in "." and "-", or "" if none. */
  signal: string
  /** What that signal means, or "" if none. */
  meaning: string
}
/** A new controller edition. */
export type Draft = {
  /** The body of `async function controller(ctx)`: TypeScript statements that return one Command on every path. */
  source: string
  /** One sentence: what changed, in the citizen's own words. */
  summary: string
  /** The signal conventions this edition uses. */
  conventions: Convention[]
}
export type Teaching =
  | { kind: 'words'; words: string }
  | { kind: 'method'; words: string }
  | { kind: 'nothing'; reason: string }
