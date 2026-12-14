import meaning from './meaning.nl'
import { knowledge } from './knowledge.js'
import voice from './voice.nl'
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
  const facts = [
    ...(memory ? [memory] : []),
    ...(beliefs.length ? [JSON.stringify(beliefs)] : []),
    ...(evidence.length ? [JSON.stringify(evidence)] : []),
  ]
  const words = await voice(knowledge.voice, facts, role, visitor + ': ' + question + '\nYou:')
  const reply = { words, ...(await meaning(facts, question, words)) }
  if (reply.response === 'conversation') return reply
  const heard = await agreement(meeting.question, reply.words, knowledge.agreement)
  return heard.agreement === reply.response ? reply : { ...reply, response: 'conversation' as const }
}
