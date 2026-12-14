import { knowledge } from './knowledge.js'
import voice from './voice.nl'
import account from './account.nl'
import agreement from './agreement.nl'

type Meeting = {
  speaker: string
  trade: string
  place: string
  character: string
  memory: string
  beliefs: unknown[]
  evidence: unknown[]
  visitor: string
  question: string
}
export async function speak(meeting: Meeting) {
  const { speaker, trade, place, character, memory, beliefs, evidence, visitor, question } = meeting
  const role = 'You are ' + speaker + ', ' + trade + ' at ' + place + '. ' + character
  const records = evidence.filter(
    (e): e is { source: 'loan'; text: string } =>
      typeof e === 'object' &&
      e !== null &&
      'source' in e &&
      e.source === 'loan' &&
      'text' in e &&
      typeof e.text === 'string',
  )
  const history = records.length
    ? await account(speaker, question, records.map((e) => e.text).reverse())
    : undefined
  const facts = [
    ...(memory ? [memory] : []),
    ...(beliefs.length ? [JSON.stringify(beliefs)] : []),
    ...(evidence.length ? [JSON.stringify(evidence)] : []),
    ...(history ? [history.recollection] : []),
  ]
  const reply = await voice(knowledge.voice, facts, role, visitor + ' asks you: ' + question)
  if (reply.response === 'conversation') return history ? { ...reply, debtor: history.debtor } : reply
  const heard = await agreement(meeting.question, reply.words, knowledge.agreement)
  return heard.agreement === reply.response ? reply : { ...reply, response: 'conversation' as const }
}
