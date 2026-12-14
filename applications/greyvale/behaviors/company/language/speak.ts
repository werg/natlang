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
    (e): e is { source: 'loan'; title: string; lender: string; borrower: string; settled: boolean } =>
      typeof e === 'object' &&
      e !== null &&
      'source' in e &&
      e.source === 'loan' &&
      'title' in e &&
      typeof e.title === 'string' &&
      'lender' in e &&
      typeof e.lender === 'string' &&
      'borrower' in e &&
      typeof e.borrower === 'string' &&
      'settled' in e &&
      typeof e.settled === 'boolean',
  )
  const reference = records.length
    ? await account(
        question,
        records.map((r) => r.title),
      )
    : undefined
  const matches = records.filter((r) => r.title === reference?.item)
  const record = matches.length === 1 ? matches[0] : undefined
  const debtor = record ? (record.settled ? 'none' : record.borrower) : 'unknown'
  const facts = [
    ...(memory ? [memory] : []),
    ...(beliefs.length ? [JSON.stringify(beliefs)] : []),
    ...evidence
      .filter((e) => !(typeof e === 'object' && e !== null && 'source' in e && e.source === 'loan'))
      .map((e) => JSON.stringify(e)),
    ...(record
      ? [
          record.lender +
            ' lent ' +
            record.title +
            ' to ' +
            record.borrower +
            '. ' +
            (record.settled
              ? 'It was returned. The debt is paid.'
              : record.borrower + ' still owes its return.'),
        ]
      : []),
  ]
  const reply = await voice(knowledge.voice, facts, role, visitor + ' asks you: ' + question)
  const result = reference ? { ...reply, debtor } : reply
  if (reply.response === 'conversation') return result
  const heard = await agreement(meeting.question, reply.words, knowledge.agreement)
  return heard.agreement === reply.response ? result : { ...result, response: 'conversation' as const }
}
