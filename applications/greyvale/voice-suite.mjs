import { createNatlangRuntime } from '@natlang/node'
import { review } from './voice-review.mjs'
import { defineEvaluationSuite } from '@natlang/node/evaluation'
import { executorIdentityForChoice, loadModelConfiguration } from '@natlang/node/model'
const profile = process.env.GREYVALE_PROFILE || 'lfm-latest-gguf'
import { checkReply } from './trials.mjs'
import { cases, oracle } from './voice-lessons.mjs'
export default defineEvaluationSuite({
  id: 'greyvale-word-v5',
  program: { root: 'behaviors/company/language', id: 'greyvale-voice', entry: 'speak.ts' },
  components: 'lambda-only',
  models: { executor: profile },
  executorIdentity: executorIdentityForChoice(loadModelConfiguration(profile).choice),
  budget: { maxRollouts: 130, maxProposals: 12, maxModelCalls: 400 },
  teaching: {
    objective:
      'Honor a resident’s own promises and refusals. Make the spoken reply and immediate decision to travel, wait or carry on agree. Preserve who owes what to whom.',
    oracle,
    demonstration: () => undefined,
  },
  cases,
  fixture: {
    async create(c, ctx) {
      const app = await ctx.loadFreshProgram()
      if (typeof app.speak !== 'function') throw Error('Compile the resident voice entry.')
      const reader = createNatlangRuntime({
        model: { driver: (request) => ctx.judge(request) },
        calls: false,
      })
      return {
        execute: () => ctx.runtime.run(() => app.speak(c.input)),
        async observe(result, outcome) {
          if (outcome.kind !== 'returned') return { verdict: 'unavailable' }
          if (c.split === 'train') return { result }
          return { result, ...(await reader.run(() => review(c.input, result))) }
        },
        dispose: () => reader.close(),
      }
    },
  },
  score(c, obs, outcome) {
    const line = obs.result
    const gates = { returned: outcome.kind === 'returned', ...checkReply(c, line) }
    return {
      ...(c.split === 'train' ? {} : { judge: obs.verdict }),
      quality:
        c.split === 'train'
          ? Object.values(gates).filter(Boolean).length / 4
          : (Object.values(gates).filter(Boolean).length + Number(obs.verdict === 'accepted')) / 5,
      gates,
      feedback:
        (obs.reason ?? '') +
        ' ' +
        'Expected ' +
        JSON.stringify(c.expected) +
        ', heard ' +
        JSON.stringify(line),
    }
  },
  feedback(c, r) {
    return { meeting: c.input, answer: r.outcome.value ?? null, review: r.feedback }
  },
})
