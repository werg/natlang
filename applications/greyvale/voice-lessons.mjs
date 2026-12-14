// Each family shares one speaker, including reversals and changes of time.
// The register is private to the rehearsal host. Only the meeting reaches the actor.
import { isDeepStrictEqual } from 'node:util'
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
    'train',
    'Oswin',
    'cooper',
    'You lent Dena a cask. Dena must give it back tomorrow.',
    ['Who must give back the cask?', talk, 'Dena'],
    ['Did Dena lend you a cask?', talk, 'Dena'],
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
const rows = scenes.flatMap(([split, speaker, trade, character, ...lines]) =>
  lines.map(([question, response, word], index) => ({
    id: speaker + '-' + index,
    group: speaker,
    split,
    index,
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
    expected: { response, ...(word ? { word } : {}) },
    slices: [response, trade],
  })),
)
export const cases = rows.filter((r) => r.split !== 'train' || !r.index).map(({ index, ...row }) => row)
export const oracle = {
  identity: 'greyvale.word/v1',
  group: (input) => input.speaker,
  async expected(input) {
    const row = rows.find((r) => r.split === 'train' && isDeepStrictEqual(r.input, input))
    if (!row) throw Error('Choose an authored rehearsal.')
    return row.expected
  },
}
export const project = (r) => r.outcome.value?.response ?? 'unavailable'
export function perturb(c) {
  return rows
    .filter((r) => r.split === 'train' && r.group === c.group && r.index)
    .map((r) => ({
      label: r.id,
      input: r.input,
      expectSame: r.expected.response === c.expected.response,
      invariant: (_, after) => project(after) === r.expected.response && after.gates.grounded === true,
    }))
}
