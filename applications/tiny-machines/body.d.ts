// The contract of a carrier's controller: `async function controller(ctx: Ctx): Promise<Command>`.
// It runs ten times a second. Distances are millimetres along the road (left is smaller x), speeds mm/s.

/** Another body this one can see on the road. */
interface Seen {
  id: string
  name: string
  /** Signed distance from me: positive means it is to my right. */
  dx: number
  /** Its speed, positive to the right. */
  speed: number
  /** Drops in its cup, or null if it carries no cup. */
  drops: number | null
  /** What is tied to or written on it, e.g. "red silk". */
  marks: string[]
  /** What it holds, e.g. "brass ring", or null. */
  holding: string | null
  /** Which part of the road it is on; the First Hand drives beside the road and blocks nobody. */
  on: 'left bank' | 'ruler' | 'notch' | 'right bank' | 'beside the road'
}
/** A pattern of pulses this body recognized: "." short, "-" long, in order. */
interface Heard {
  pattern: string
  kind: 'sound' | 'light'
  /** Who sent it, if this body could see the sender; otherwise null. */
  from: string | null
  /** Seconds ago. */
  age: number
}
interface Sense {
  /** Game seconds. */
  now: number
  x: number
  speed: number
  on: 'left bank' | 'ruler' | 'notch' | 'right bank'
  drops: number
  capacity: number
  holding: string | null
  marks: string[]
  /** Distance to the well (fill there) and to the bed (pour there); negative means to the left. */
  well: number
  bed: number
  /** Where the ruler starts and ends, and the notch where two can pass, if one was built. */
  ruler: { from: number; to: number }
  notch: { from: number; to: number } | null
  /** Bodies within 150 mm, nearest first. */
  seen: Seen[]
  /** Patterns recognized in the last five seconds, newest first. */
  heard: Heard[]
  /** Objects within reach (12 mm) that could be taken. */
  reach: string[]
}
interface Ctx {
  sense: Sense
  /** Notes this citizen's mind wrote: conventions, plans, answers. Read-only here. */
  memory: Record<string, unknown>
  /** This controller's own state, kept between calls. Keep it small. */
  state: Record<string, unknown>
}
interface Command {
  /** Target speed, positive to the right; clamped to this body's limit. */
  drive?: number
  /** Stop as fast as the wheels allow (a full cup may slosh). */
  brake?: boolean
  /** Emit a pattern of at most six pulses: "." short, "-" long. */
  signal?: string
  /** Signal with sound (default) or with the lamp. */
  by?: 'sound' | 'light'
  /** Fill the cup at the well or pour it into the bed; works when stopped within 8 mm. */
  fill?: boolean
  pour?: boolean
  /** Pull into the notch, when on it, so another can pass. */
  pullIn?: boolean
  /** Take an object in reach by name, or put down what is held. */
  take?: string
  putDown?: boolean
  /** Ask this citizen's mind a question; it answers later through ctx.memory. */
  ask?: string
}
