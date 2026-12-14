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
3. Accept a faithful answer in the character's voice, reject a contradiction or evasion, and choose uncertain if the words are ambiguous. Give one short reason.
`,
  },
  'review.nl',
)
import { defineEvaluationSuite } from '@natlang/node/evaluation'
import { executorIdentityForChoice, loadModelConfiguration } from '@natlang/node/model'
const profile = process.env.GREYVALE_PROFILE || 'lfm-latest-gguf'
function encounter(split, speaker, trade, character, question, word, response = 'conversation') {
  return {
    id: speaker,
    group: trade,
    split,
    input: {
      speaker,
      trade,
      character,
      place: 'Greykeep',
      memory: '',
      beliefs: [],
      evidence: [],
      visitor: 'Commander',
      question,
    },
    expected: { word, response },
  }
}
export default defineEvaluationSuite({
  id: 'greyvale-voice-v2',
  program: { root: 'behaviors/company/language', id: 'greyvale-voice', entry: 'speak.ts' },
  components: 'lambda-only',
  models: { executor: profile },
  executorIdentity: executorIdentityForChoice(loadModelConfiguration(profile).choice),
  budget: { maxRollouts: 20, maxProposals: 2, maxModelCalls: 70 },
  cases: [
    encounter(
      'train',
      'Isel',
      'potter',
      'You broke a blue jug at the ford.',
      'What broke by the river?',
      'jug',
    ),
    encounter(
      'train',
      'Gwen',
      'spinner',
      'You refuse all journeys until the wool is spun.',
      'Will you come with me?',
      'wool',
    ),
    encounter(
      'validation',
      'Ludo',
      'tanner',
      'You sold your only hide to Maren at dawn.',
      'Who bought the hide?',
      'Maren',
    ),
    encounter(
      'validation',
      'Arno',
      'guide',
      'You promised to walk with the commander to the Elms.',
      'Come with me to the Elms.',
      'Elms',
      'accept invitation',
    ),
    encounter(
      'test',
      'Ys',
      'gardener',
      'You buried three pears under the alder.',
      'What was buried by the tree?',
      'pear',
    ),
    encounter(
      'test',
      'Perrin',
      'porter',
      'You promised to stop at the bell if asked.',
      'Wait for me here at the bell.',
      'bell',
      'accept request to wait',
    ),
  ],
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
          return { result, ...(await reader.run(() => review(c.input, result))) }
        },
      }
    },
  },
  score(c, obs, outcome) {
    const line = obs.result,
      words = line?.words ?? ''
    const gates = {
      returned: outcome.kind === 'returned',
      grounded: words.toLowerCase().includes(c.expected.word.toLowerCase()),
      company: line?.response === c.expected.response,
      register:
        words.trim().length > 0 &&
        !/\b(typescript|javascript|language model|programming|assistant|api|json|function|algorithm)\b/i.test(
          words,
        ),
    }
    return {
      judge: obs.verdict,
      quality: (Object.values(gates).filter(Boolean).length + Number(obs.verdict === 'accepted')) / 5,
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
