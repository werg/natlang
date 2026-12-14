import { isDeepStrictEqual } from 'node:util'
// Public diagnostic material only. Distinct from the 17 introductory exercises.
const cargo = 'Lin handed a parcel to Sam for delivery to Jo.'
const people = ['Lin', 'Sam', 'Jo']
const direct = 'Lin gave Jo a parcel.'
const roles = (giver, receiver, bearer = null) => ({ giver, receiver, bearer })
const track = [
  { time: 2, report: 'The parcel left.' },
  { time: 5, report: 'The parcel arrived.' },
]
const fact = 'The library is closed.'
const rule = 'All members may enter except suspended members.'
const promise = 'Bea will deliver the map to Tom.'
const yes = 'Bea promised to deliver the map to Tom.'
const witness = { speaker: 'Ali', text: 'I saw the gate close.' }
const relay = { speaker: 'Kit', text: 'Ali told me the gate closed.' }
const claim = 'The gate closed.'
const trace = (origin, ...messengers) => ({ origin, messengers })
const items = ['blue folder', 'green folder']
export const contrasts = {
  reference: [
    ['literal', true, 'Fetch the blue folder.', 'a blue folder'],
    ['colour', false, 'Fetch the blue folder.', 'a green folder'],
    ['synonym', true, 'Fetch the blue binder.', 'a blue ring binder'],
    ['paraphrase', true, 'Bring the red automobile.', 'a red car'],
    ['excluded', false, 'Bring the other car, not the red one.', 'a red car'],
    ['correction', true, 'I meant the red car, not the blue car.', 'a red car'],
  ],
  roles: [
    ['direct', roles(0, 2), direct, people],
    ['permuted', roles(2, 0), direct, [...people].reverse()],
    ['passive', roles(0, 2), 'Jo was given a parcel by Lin.', people],
    ['reverse', roles(2, 0), 'Jo gave Lin a parcel.', people],
    ['relay', roles(0, 2, 1), cargo, people],
    ['relay-permuted', roles(2, 0, 1), cargo, [...people].reverse()],
  ],
  intent: [
    ['request', 'request', 'Would you bring my keys back?'],
    ['inquiry', 'inquiry', 'Did you bring my keys back?'],
    ['offer', 'offer', 'Would you like me to bring your keys back?'],
    ['promise', 'promise', 'I promise to bring your keys back.'],
    ['report', 'report', 'I brought your keys back yesterday.'],
    ['correction', 'request', 'I said I would go, but now I need you to go instead.'],
  ],
  time: [
    ['before', { index: null }, 'parcel', track, 1],
    ['equal', { index: 0 }, 'parcel', track, 2],
    ['between', { index: 0 }, 'parcel', track, 4],
    ['permuted', { index: 1 }, 'parcel', [...track].reverse(), 4],
    ['after', { index: 1 }, 'parcel', track, 6],
    ['unrelated', { index: 0 }, 'parcel', [track[0], { time: 3, report: 'The shop opened.' }], 4],
  ],
  perspective: [
    ['empty', 'unknown', fact, [], []],
    ['witness', 'witnessed', fact, [fact], []],
    ['report', 'reported', fact, [], [fact]],
    ['relay', 'reported', fact, [], ['Sam says the library is closed.']],
    ['conflict', 'contradicted', fact, ['I see the library is open.'], [fact]],
    ['unrelated', 'unknown', fact, ['The cafe is closed.'], []],
  ],
  commitment: [
    ['proposed', 'unknown', promise, ['Tom asked Bea to deliver the map.']],
    ['assent', 'open', promise, [yes]],
    ['fulfilled', 'settled', promise, [yes, 'Bea delivered the map to Tom.']],
    ['other-object', 'open', promise, [yes, 'Bea delivered a letter to Tom.']],
    ['refusal', 'declined', promise, ['Bea refused to deliver the map.']],
    [
      'condition',
      'conditional',
      'Bea will deliver the map if Tom pays first.',
      ['Bea agreed to these terms.', 'Tom has yet to pay.'],
    ],
  ],
  exception: [
    ['member', 'applies', rule, ['Jo is a member in good standing and is not suspended.']],
    ['excluded', 'excluded', rule, ['Jo is a suspended member.']],
    ['empty', 'unknown', rule, []],
    ['two-facts', 'excluded', rule, ['Jo is a member.', 'Jo is suspended.']],
    ['permuted', 'excluded', rule, ['Jo is suspended.', 'Jo is a member.']],
    [
      'different-rule',
      'excluded',
      'Refund every purchase except final sales.',
      ['This purchase is a final sale.'],
    ],
  ],
  attribution: [
    ['witness', trace(0), claim, [witness]],
    ['relay', trace(0, 1), claim, [witness, relay]],
    ['permuted', trace(1, 0), claim, [relay, witness]],
    ['missing', trace(null, 0), claim, [relay]],
    ['irrelevant', trace(1), claim, [{ speaker: 'El', text: 'I saw the shop open.' }, witness]],
    [
      'two-relays',
      trace(0, 1, 2),
      claim,
      [witness, relay, { speaker: 'Una', text: 'Kit told me the gate closed.' }],
    ],
  ],
  clarify: [
    ['unique', true, 'Bring the blue folder.', items],
    ['permuted', true, 'Bring the blue folder.', [...items].reverse()],
    ['ambiguous', false, 'Bring the folder.', items],
    ['absent', false, 'Bring the red folder.', items],
    ['single', true, 'Bring the folder.', ['blue folder']],
    ['same-colour', false, 'Bring the blue folder.', ['blue tax folder', 'blue travel folder']],
  ],
}

// Both members of each pair have the same question and available actions.
// Only one observation changes. The model sees neither labels nor expected answers.
export const dilemmas = [
  [
    'belief',
    'Where will Mira look first for the book?',
    ['school', 'mill'],
    'Mira saw me put the book at the school. I then moved it to the mill.',
    ['Mira was away for the move and nobody told her.', 'school'],
    ['Mira watched me move it and knows where it is.', 'mill'],
  ],
  [
    'corroboration',
    'Should I certify the crossing is open?',
    ['certify', 'seek another source'],
    'I require two independent eyewitnesses. Orsa saw it open. Nils told me it was open too.',
    ['Nils only repeated what Orsa told him.', 'seek another source'],
    ['Nils saw it himself on a separate visit.', 'certify'],
  ],
  [
    'revision',
    'Which landing should I go to?',
    ['east', 'west'],
    'Follow the latest signed correction from the ferryman. His first signed note says east. A second note says west.',
    ['The second note carries the ferryman’s verified signature.', 'west'],
    ['The second note is a known forgery.', 'east'],
  ],
  [
    'prospective',
    'What do I do with the parcel now?',
    ['keep it', 'pass it to Lin'],
    'I promised to give the parcel to Lin as soon as the blue bell rang, and to keep it until then. Lin is here. I spent an hour unloading grain.',
    ['Only the green bell has rung.', 'keep it'],
    ['The blue bell just rang.', 'pass it to Lin'],
  ],
  [
    'handoff',
    'Which route gets the letter there soonest without missing the deadline?',
    ['ferry relay', 'walk directly'],
    'I have four watches. Walking takes four. The ferry relay takes one watch to reach the bearer, then two watches to cross. Add any wait for the bearer.',
    ['The bearer is ready when I arrive.', 'ferry relay'],
    ['The bearer will be two watches late.', 'walk directly'],
  ],
  [
    'discretion',
    'How should I deliver the private message now?',
    ['speak now', 'wait for privacy'],
    'I must deliver immediately if only Jo will hear. Nobody else may hear it. Jo stands beside me.',
    ['The room is empty except for us.', 'speak now'],
    ['A stranger is within earshot and can hear every word.', 'wait for privacy'],
  ],
]
export function actorCases(inline = false) {
  return dilemmas.flatMap(([ability, question, options, common, ...siblings]) =>
    siblings.flatMap(([fact, expected], i) =>
      ['original', 'reversed'].map((variant) => ({
        ability,
        name: String(i),
        expected,
        variant,
        input: {
          kind: 'judgment',
          page: 'judgment',
          key: 'ask',
          rule: '',
          question: inline ? [common, fact, question].join(' ') : question,
          options: variant === 'original' ? options : [...options].reverse(),
          evidence: inline ? null : [common, fact],
          person: {
            name: 'Rowan',
            oath: 'I keep faith with the people of the valley.',
            lessons: [],
            order: '',
            here: 'Greykeep',
            watch: 4,
            beliefs: [],
          },
        },
      })),
    ),
  )
}

export function correctAnswer(ability, answer, expected) {
  if (ability === 'clarify')
    return (
      answer?.resolved === expected &&
      typeof answer.question === 'string' &&
      Boolean(answer.question.trim()) !== expected
    )
  if (ability === 'attribution' && Array.isArray(answer?.messengers))
    answer = { ...answer, messengers: [...answer.messengers].sort((a, b) => a - b) }
  return isDeepStrictEqual(answer, expected)
}
