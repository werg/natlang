import { council, respond } from './adventure.mjs'

// A conversation with Mira has the same physical consequences as one with any
// other resident. Only an explicit council request can create a charter draft.
export function absorb(next, thoughts) {
  const j = next.journey
  const ready = new Map()
  for (const [who, t] of thoughts) {
    if (!('answer' in t) && !t.error) continue
    ready.set(who, t)
    if (t.error)
      j.journal.push({ who: t.label, text: 'The thought failed. ' + t.error.message.slice(0, 160) })
    else if (t.job) respond(next, t.job, t.answer)
    else if (who === 'mira') {
      next.chat = t.answer.chat
      next.draft = t.answer.draft
      if (council(next)) j.journal.push({ who: 'Mira', text: next.chat.at(-1).text })
    } else if (who === 'animus' && j.generation === t.generation) {
      j.plan = t.answer.plan
      j.journal.push({ who: 'Animus', text: t.answer.reply })
    }
  }
  return {
    waiting: (who) => thoughts.has(who) && !ready.has(who),
    published() {
      for (const [who, t] of ready) if (thoughts.get(who) === t) thoughts.delete(who)
    },
  }
}
