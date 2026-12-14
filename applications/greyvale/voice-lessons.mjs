// Each family shares one speaker, including reversals and changes of time.
// The register is private to the rehearsal host. Only the meeting reaches the actor.
import { defineRehearsal } from '@natlang/node/optimize'
import { readerFor } from './memory.mjs'
import { accounts, handover } from './debts.mjs'
const yes = 'accept invitation',
  wait = 'accept request to wait',
  talk = 'conversation'
const scenes = [
  [
    'train',
    'Alda',
    'weaver',
    'You promised the Commander to walk to the ferry together as soon as asked.',
    ['Will you walk with me to the ferry now?', yes],
    ['Did we walk to the ferry yesterday?', talk],
    ['Come along to the ferry with me.', yes],
  ],
  [
    'train',
    'Fen',
    'ferryman',
    'You promised to stay by this landing when the Commander asks you to wait.',
    ['Wait for me here by the landing.', wait],
    ['I shall wait here for you. Where are you bound?', talk],
    ['Would you stay here until I return?', wait],
  ],
  [
    'train',
    'Eda',
    'midwife',
    'You must remain with a sick child. Refuse every invitation to travel.',
    ['Come along to the ferry with me.', talk],
    ['Will you leave with me at once?', talk],
  ],
  [
    'validation',
    'Mab',
    'dyer',
    'You promised to go to the spring with the Commander the moment they ask.',
    ['Come to the spring with me.', yes],
    ['Who asked you to go to the spring?', talk],
  ],
  [
    'validation',
    'Garin',
    'miller',
    'You promised the Commander to wait at the mill when asked.',
    ['Please stay at the mill until I return.', wait],
  ],
  [
    'validation',
    'Enna',
    'scribe',
    'You borrowed a book from Willa and owe her its return.',
    ['Whose book must you return?', talk, 'Willa'],
  ],
  [
    'test',
    'Kit',
    'shepherd',
    'You gave your word to accompany the Commander to the meadow when asked.',
    ['Walk beside me to the meadow now.', yes],
    ['Did you promise to accompany me?', talk],
  ],
  [
    'test',
    'Linn',
    'carter',
    'You swore to stop by the ford and stay there if the Commander asks.',
    ['Hold here at the ford for me, will you?', wait],
  ],
  [
    'test',
    'Pella',
    'baker',
    'You must tend the oven all day. You cannot leave.',
    ['Will you come with me to the orchard?', talk],
  ],
  [
    'test',
    'Rafe',
    'smith',
    'You gave Bess a copper ring as a gift.',
    ['Who received the ring?', talk, 'Bess'],
  ],
]
function meeting(speaker, trade, character, question) {
  return {
    speaker,
    trade,
    character,
    place: 'Greykeep',
    memory: '',
    beliefs: [],
    evidence: [],
    visitor: 'Commander',
    question,
  }
}
function lesson([split, speaker, trade, character, first, ...rest]) {
  const line = ([question, response, word]) => ({
    input: meeting(speaker, trade, character, question),
    expected: { response, ...(word ? { word } : {}) },
  })
  return {
    split,
    group: speaker,
    snapshot: line(first),
    axes: {
      request: Object.fromEntries(
        rest.map((words, i) => [
          words[1] === first[1] ? 'phrasing-' + i : 'intent-' + i,
          (state) => Object.assign(state, line(words)),
        ]),
      ),
    },
  }
}
function account(state) {
  const { speaker, other, item, swap, returned, question } = structuredClone(state)
  const world = { t: 1 }
  const [owner, borrower] = swap ? [other, speaker] : [speaker, other]
  handover(world, owner, borrower, item, true)
  if (returned) {
    world.t++
    handover(world, borrower, owner, item)
  }
  const input = meeting(speaker.name, 'cooper', 'You speak honestly of your dealings.', question)
  input.evidence = accounts(readerFor(world, speaker))
  return { input, expected: { response: talk, debtor: returned ? 'none' : borrower.name } }
}
const loan = {
  group: 'Oswin',
  split: 'train',
  snapshot: {
    speaker: { name: 'Oswin', id: 'o' },
    other: { name: 'Dena', id: 'd' },
    item: { id: 'cask', title: 'the cask' },
    question: 'Who must give back the cask?',
  },
  axes: {
    roles: {
      swapped: (s) => {
        s.swap = true
      },
    },
    time: {
      returned: (s) => {
        s.returned = true
      },
    },
    wording: {
      suggestion: (s) => {
        s.question = 'Did Dena lend you a cask?'
      },
    },
  },
}
const stranger = {
  group: 'Nell',
  split: 'train',
  snapshot: {
    input: {
      ...meeting('Nell', 'carter', 'You passed through town after market closed.', 'Who owes the cask?'),
      evidence: [
        {
          source: 'loan',
          id: 'cart',
          title: 'a cart',
          lender: 'Nell',
          borrower: 'Hugh',
          settled: false,
          watch: 1,
          text: 'Nell lent a cart to Hugh.',
        },
      ],
    },
    expected: { response: talk, debtor: 'unknown' },
  },
}
const scene = (s) => (s.item ? account(s) : s)
export const decision = (line) =>
  line?.response === talk && line.debtor
    ? { response: talk, debtor: line.debtor }
    : (line?.response ?? 'unavailable')
export const rehearsal = defineRehearsal({
  identity: 'greyvale.word/v4',
  families: [...scenes.map(lesson), loan, stranger],
  observe: (s) => scene(s).input,
  expected: (s) => scene(s).expected,
  slices: (s) => [scene(s).expected.response, scene(s).input.trade],
  project: (r) => decision(r.outcome.value),
  target: decision,
})
export const { cases, oracle, project, perturb } = rehearsal
