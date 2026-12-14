// The contract of a machine's program. The program is the body of `async function life(me: Me)`: it runs once,
// registers listeners with me.on, and from then on the machine lives by them. Actions take time in the world and
// return a promise that settles when they end. A machine does one thing at a time: beginning an action ends the
// one it was doing (that promise settles with ok: false, reason "interrupted"). Thinking does not stop the wheels.

/** How an action ended. */
interface Done {
  ok: boolean
  /** Why it did not work, e.g. "interrupted", "The well is empty.", "There is no track from here to pot3." */
  reason?: string
  /** Drops in my cup afterwards (fill and pour). */
  drops?: number
  /** Where I arrived (goTo and pullOver). */
  at?: string
}
/** Another machine I can see (within 120 mm). */
interface Other {
  id: string
  name: string
  /** Along my way if it is in my lane, otherwise straight across the table. */
  distance: number
  /** In my lane ahead: if we both keep going, we touch. A bridge has one lane; wide track has one each way. */
  inMyLane: boolean
  coming: boolean
  speed: number
  drops: number | null
  onBridge: boolean
}
interface Ahead {
  distance: number
  kind: 'track' | 'bridge' | 'junction' | 'well' | 'pot' | 'shed'
  others: string[]
}
interface View {
  /** Game seconds. */
  now: number
  speed: number
  drops: number
  capacity: number
  /** The place I am stopped at, if any. */
  at: { id: string; kind: 'well' | 'pot' | 'shed' } | null
  /** The action I am doing, or null. */
  doing: 'goTo' | 'backUp' | 'pullOver' | 'fill' | 'pour' | 'wait' | null
  /** Where I am going, if I am going somewhere. */
  toward: string | null
  onBridge: boolean
  /** The next squares on my way, nearest first (at most four). */
  ahead: Ahead[]
  /** Machines within 120 mm, nearest first. */
  seen: Other[]
  /** Wells and pots I can reach, nearest first. A pot holds up to `capacity` drops and drinks one every 12 s. */
  wells: { id: string; distance: number; drops: number }[]
  pots: { id: string; distance: number; moisture: number; capacity: number; stage: number }[]
  /** The nearest square where I could pull over, as "column,row"; null if none. */
  aside: { id: string; distance: number } | null
  /** Sounds recognized in the last five seconds, newest first: "." short and "-" long pulses. */
  heard: { pattern: string; from: string | null; age: number }[]
}
interface Blocked {
  /** Who is in my lane, close ahead. */
  by: string
  coming: boolean
  onBridge: boolean
  /** How long I have been held, in seconds. Repeats every five seconds while it lasts. */
  seconds: number
  drops: number | null
}
interface Me {
  /** My name. */
  name: string
  /** Remembered while this program runs; gone when it is rewritten (use remember for what should last). */
  state: Record<string, unknown>
  /** Nothing to do: no action and no thought in progress. Fires again a little later if I still do nothing. */
  on(event: 'idle', handler: () => unknown): void
  /** My wheels stopped me short of someone in my lane, and they are still there. */
  on(event: 'blocked', handler: (e: Blocked) => unknown): void
  /** Someone came into sight. */
  on(event: 'see', handler: (e: { name: string; inMyLane: boolean; coming: boolean; drops: number | null }) => unknown): void
  /** A sound of pulses reached me; from is null if I could not see who made it. */
  on(event: 'heard', handler: (e: { pattern: string; from: string | null }) => unknown): void
  /** Words spoken within my hearing: by the Gardener (heard everywhere) or a machine nearby. to is who they were said to, or null. */
  on(event: 'hear', handler: (e: { from: string; to: string | null; words: string }) => unknown): void
  /** Someone ran into me, or I into them; a loaded cup spills a drop. */
  on(event: 'bumped', handler: (e: { by: string }) => unknown): void
  /** What I can see and hear now. */
  look(): View
  /** Drive to a place: a well or pot id, "well" (the nearest with water), "pot" (the driest), a square "column,row", or "shed". My wheels stop by themselves for anyone in my lane. */
  goTo(place: string, options?: { speed?: number }): Promise<Done>
  /** Back up to the square behind me and stop there. */
  backUp(): Promise<Done>
  /** Pull over beside the track at the nearest free square, out of everyone's way, and stop. */
  pullOver(): Promise<Done>
  /** Stop where I am. */
  stop(): Promise<Done>
  /** Fill my cup at the well I am stopped at, until it is full or the well is empty. */
  fill(): Promise<Done>
  /** Pour my cup into the pot I am stopped at, until it is empty or the pot is full. */
  pour(): Promise<Done>
  /** Stand still for a while. */
  wait(seconds: number): Promise<Done>
  /** Make a sound of one to six pulses, "." short and "-" long. Machines nearby hear it. */
  signal(pattern: string): void
  /** Say something aloud. Machines nearby hear it, and the Gardener too. */
  say(words: string, to?: string): void
  /** Think it over with my mind: returns one of options if given, otherwise a short answer in words. Takes a few seconds. */
  think(question: string, options?: string[]): Promise<string>
  /** Write a note in my memory; it lasts across rewrites. */
  remember(note: string): void
  /** My notes, oldest first. */
  recall(): string[]
  /** Have my mind write me a new program for this reason. If it checks, it replaces this one at once (nothing after this line runs); if not, the promise settles with the reason. */
  rewrite(reason: string): Promise<Done>
}
