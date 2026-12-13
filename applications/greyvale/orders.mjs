import { readFileSync } from 'node:fs'
import { devices } from './mind.mjs'
const base = readFileSync(new URL('choose.nl', import.meta.url), 'utf8')
const union = (opts) => opts.map((k) => JSON.stringify(k)).join(' | ')
export function localSource(a, options) {
  const signature =
    '{ move: ' +
    union(options) +
    '; speech: string; remember: string; lesson: string; emblem: ' +
    union(['keep', ...devices]) +
    ' }'
  return (
    base.replace(/^returns:.*$/m, () => 'returns: ' + JSON.stringify(signature)) +
    '\nYour oath: ' +
    a.oath +
    '\nLessons: ' +
    a.lessons.join('\n')
  )
}
export async function choices(a, v, decide) {
  const opts = {}
  if (!v.training) {
    for (const x of v.steps.filter((x) => x !== v.here)) opts['walk to ' + x] = { step: x }
    for (const act of v.acts.filter((x) => x !== 'give')) opts[act] = { act }
    for (const id of v.receivers)
      if (v.acts.includes('give')) opts['share with ' + id] = { act: 'give', recipient: id }
    v.plans.forEach((plan, i) => {
      opts['plan ' + i] = { plan: i }
    })
  } else opts['train'] = { act: 'rest' }
  const { syntax, device, advice, receipts, plans, acts, steps, receivers, rules, objective, ...obs } = v
  const input = { ...obs, choices: Object.keys(opts), programs: plans.map((p) => p.title) }
  const { move, speech, remember, lesson, emblem } = await decide(a, input, Object.keys(opts))
  if (!Object.hasOwn(opts, move)) throw Error('Choose a listed move.')
  const report = v.here + ' · ' + v.visible.map((x) => x.name).join(', ') + ' · ' + move
  return {
    step: a.at,
    act: 'rest',
    recipient: '',
    speech,
    report,
    memory: remember,
    advice,
    device: emblem === 'keep' ? device : JSON.stringify(emblem),
    lesson,
    ...opts[move],
  }
}
