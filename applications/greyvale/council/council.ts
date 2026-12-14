import intent from './intent.nl'
import advise from './advise.nl'
import order from './order.nl'
import charter from './charter.nl'
import workshop from './workshop.nl'
import type { Room, Proposal } from './types.js'

// Mira hears the request, then one stage answers it with only the evidence that stage needs.
// A retry after a failed check goes straight back to the stage that drafted it, with the problem.
export async function counsel(room: Room): Promise<Proposal> {
  const kind = room.retry?.kind ?? (await intent(room.request, room.history))
  const problem = room.retry?.problem ?? ''
  if (kind === 'order') {
    const o = await order(room.request, room.history, room.present)
    return { kind, reply: o.reply, pupil: o.person, words: o.words }
  }
  if (kind === 'hire' || kind === 'copy' || kind === 'revise') {
    const c = await charter(kind, room.request, room.history, room.pupils, room.manual, room.terms, problem)
    return { kind, ...c }
  }
  if (kind === 'workshop') {
    const w = await workshop(room.request, room.history, room.workshops, room.workshopManual, problem)
    return { kind, reply: w.reply, workshop: w.workshop, name: w.name, handlers: w.handlers }
  }
  const a = await advise(room.request, room.history, room.situation)
  return { kind: 'advice', reply: a.reply }
}
