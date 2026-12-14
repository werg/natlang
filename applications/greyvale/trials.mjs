import { experiment } from '@natlang/node/optimize'
import { rehearsal } from './voice-lessons.mjs'
export const training = rehearsal.training()
const action = { enum: ['conversation', 'accept invitation', 'accept request to wait'] }
const object = (properties) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
})
export const contracts = {
  testimony: object({ topic: { enum: ['account', 'ordinary'] }, subject: { type: 'string' } }),
  reference: { type: 'integer', minimum: -1 },
  intention: action,
  voice: object({
    response: action,
    words: { type: 'string' },
    tone: { enum: ['warm', 'plain', 'urgent', 'solemn'] },
    trust: { enum: ['unchanged', 'likely', 'doubtful'] },
  }),
  agreement: object({ agreement: action }),
}
export function checkReply(c, line) {
  const words = line?.words ?? ''
  return {
    company: line?.response === c.expected.response,
    grounded: c.expected.debtor
      ? line?.debtor === c.expected.debtor
      : !c.expected.word || words.toLowerCase().includes(c.expected.word.toLowerCase()),
    register:
      words.trim().length > 0 &&
      !/\b(typescript|javascript|language model|programming|assistant|api|json|function|algorithm)\b/i.test(
        words,
      ),
  }
}
export function speechExperiment(game, runtime, mode) {
  return experiment({
    identity: (game.binding ?? game.program.buildHash) + '-' + mode,
    contracts,
    execute: (input, stage) => runtime.run(() => game.perform(input, stage, mode)),
    check: checkReply,
  })
}
