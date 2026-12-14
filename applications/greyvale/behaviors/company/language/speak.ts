import testimony from './testimony.nl'
import { bindQuotation, selectReference } from '@natlang/node'
import { edition, type Edition } from './edition.js'
import matchesTitle from './matches.nl'
import intention from './intention.nl'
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
type Stage = <T>(name: string, input: unknown, run: () => Promise<T>) => Promise<T>
const live: Stage = async (_name, _input, run) => run()
export async function speak(meeting: Meeting) {
  return perform(meeting, live, edition)
}
export async function perform(meeting: Meeting, stage: Stage, mode: Edition) {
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
  const titles = records.map((r) => r.title)
  if (mode === 'attested' && records.length) {
    const inquiry = await stage('testimony', { question }, () => testimony(question))
    if (inquiry.topic === 'account') {
      const quoted = bindQuotation(question, inquiry.subject)
      const subject =
        quoted?.words.filter((w) => !['the', 'a', 'an', 'my', 'your'].includes(w)).join(' ') ?? ''
      const resolved = await selectReference(
        records,
        (r) => r.title,
        async (title) => {
          const name = title.replace(/^(the|an?)\s+/i, '')
          return !!bindQuotation(question, name) || !!bindQuotation(title, subject)
        },
      )
      const record = resolved.kind === 'selected' ? resolved.value : null
      const lender = record?.lender === speaker ? 'I' : record?.lender
      const borrower = record?.borrower === speaker ? 'me' : record?.borrower
      const words = record
        ? lender +
          ' lent ' +
          record.title +
          ' to ' +
          borrower +
          '. ' +
          (record.settled
            ? 'It came home. The debt is paid.'
            : (borrower === 'me' ? 'I owe' : borrower + ' owes') + ' its return.')
        : resolved.kind === 'ambiguous'
          ? 'Which one do you mean?'
          : 'I have no tally for that. Whose mark does it bear?'
      return {
        words,
        debtor: record ? (record.settled ? 'none' : record.borrower) : 'unknown',
        response: 'conversation' as const,
        tone: 'plain' as const,
        trust: 'unchanged' as const,
      }
    }
  }
  const resolved =
    records.length && mode !== 'attested'
      ? await stage('reference', { question, titles }, async () => {
          if (mode === 'direct') {
            const answer = await account(question, titles)
            const found = records.filter((r) => r.title === answer.item)
            return found.length === 1 ? records.indexOf(found[0]!) : -1
          }
          const match = await selectReference(
            records,
            (r) => r.title,
            (title) => matchesTitle(question, title),
          )
          return match.kind === 'selected' ? match.index : -1
        })
      : -1
  if (!Number.isInteger(resolved) || resolved < -1 || resolved >= records.length)
    throw Error('Choose a remembered object or leave it unresolved.')
  const record = records[resolved]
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
  const choice =
    mode === 'deliberate'
      ? await stage('intention', { role, visitor, question }, () => intention(role, visitor, question))
      : undefined
  if (choice) facts.push('Your decision for this exchange is ' + choice + '. Speak accordingly.')
  const reply = await stage('voice', { custom: knowledge.voice, facts, role, visitor, question }, () =>
    voice(knowledge.voice, facts, role, visitor + ' asks you: ' + question),
  )
  const result = records.length ? { ...reply, debtor } : reply
  const proposed = choice ?? reply.response
  if (proposed === 'conversation') return { ...result, response: proposed }
  const heard = await stage('agreement', { question, words: reply.words, custom: knowledge.agreement }, () =>
    agreement(question, reply.words, knowledge.agreement),
  )
  return { ...result, response: heard.agreement === proposed ? proposed : ('conversation' as const) }
}
