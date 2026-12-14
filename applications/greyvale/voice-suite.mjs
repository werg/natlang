import { createNatlangRuntime, loadVirtualNatlang } from '@natlang/node'
const review = loadVirtualNatlang(
  {
    'review.nl': `---
description: Read a Greyvale conversation for fidelity to the speaker's circumstances.
args:
  meeting: unknown
  reply: unknown
returns: '{ verdict:"accepted"|"rejected"|"uncertain"; reason:string }'
readout: json
---
1. Identify who did what to whom in the character's account and what the visitor wants to know.
2. Check that the resident answers from their own point of view, preserving people, relationships, commitments and direction of any exchange.
3. Read the response label as an immediate action. Require spoken assent for travel or waiting and require the matching action for an explicit acceptance. Accept a faithful answer in the character's voice, reject a contradiction or evasion, and choose uncertain if the words are ambiguous. Give one short reason.
`,
  },
  'review.nl',
)
import { defineEvaluationSuite } from '@natlang/node/evaluation'
import { executorIdentityForChoice, loadModelConfiguration } from '@natlang/node/model'
const profile = process.env.GREYVALE_PROFILE || 'lfm-latest-gguf'
import { cases, oracle } from './voice-lessons.mjs'
export default defineEvaluationSuite({
  id: 'greyvale-word-v4',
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
    const line = obs.result,
      words = line?.words ?? ''
    const gates = {
      returned: outcome.kind === 'returned',
      grounded: c.expected.debtor
        ? line?.debtor === c.expected.debtor
        : !c.expected.word || words.toLowerCase().includes(c.expected.word.toLowerCase()),
      company: line?.response === c.expected.response,
      register:
        words.trim().length > 0 &&
        !/\b(typescript|javascript|language model|programming|assistant|api|json|function|algorithm)\b/i.test(
          words,
        ),
    }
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
