export type Kind = 'advice' | 'order' | 'hire' | 'copy' | 'revise' | 'workshop'
export type Line = { from: string; text: string }
/** A person standing in the keep's yard, as Mira sees them. */
export type Present = { id: string; name: string; rank: string; order: string; ready: boolean; food: number }
/** A person whose program Mira may copy or revise: their current charter. */
export type Pupil = {
  id: string
  name: string
  rank: string
  superior: string | null
  oath: string
  routine: string
  methods: Record<string, string>
  lessons: string[]
}
/** One event method. With question and options it first asks the person a private decision, passed as event.choice. */
export type Handler = { event: string; body: string; question?: string; options?: string[] }
export type Charter = {
  reply: string
  pupil: string
  name: string
  oath: string
  superior: 'commander' | 'ash'
  routine: string
  handlers: Handler[]
}
export type Workshop = { reply: string; workshop: string; name: string; handlers: Handler[] }
export type Room = {
  request: string
  history: Line[]
  situation: unknown
  present: Present[]
  pupils: Pupil[]
  workshops: unknown[]
  manual: string
  workshopManual: string
  terms: string
  retry?: { kind: Kind; problem: string }
}
export type Proposal = {
  kind: Kind
  reply: string
  pupil?: string
  words?: string
  name?: string
  oath?: string
  superior?: 'commander' | 'ash'
  routine?: string
  handlers?: Handler[]
  workshop?: string
}
/** Marshal Vey's hourly adaptive counter-order and credibility-laundering disinformation move for Redhaven. */
export type VeyDirective = {
  assessment: string
  orderTarget: 'thorn' | 'rose' | 'fox' | 'ed' | 'hugh'
  orderText: string
  destination: 'keep' | 'watch' | 'mill' | 'west' | 'bridge' | 'east' | 'red' | 'ford'
  propagandaSite: 'keep' | 'watch' | 'mill' | 'west' | 'bridge' | 'east' | 'red' | 'ford'
  propagandaRumor: string
  targetHouse: 'blue' | 'vale'
  disinfoLieutenant?: 'thorn' | 'fox' | 'rose'
  trueAnchor?: string
  fabricatedClaim?: string
}
