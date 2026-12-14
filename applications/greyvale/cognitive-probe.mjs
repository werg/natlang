import { readFileSync } from 'node:fs'
import { cognition, capabilitySource } from '@natlang/node/optimize'
import { decide, natlangRuntime, loadVirtualNatlang } from '@natlang/node'
import { fingerprint } from '@natlang/node/adaptation'
import { executorIdentityForChoice, loadModelConfiguration } from '@natlang/node/model'
import { localEnvironment } from './language.mjs'
import { judgmentCall } from './minds.mjs'
import { knowledge } from './behaviors/company/language/knowledge.ts'
import { contrasts, actorCases, correctAnswer } from './cognitive-cases.mjs'
import { resolve } from 'node:path'
export function suite(mode) {
  if (!['assist', 'direct', 'actors', 'inline'].includes(mode))
    throw Error('Choose one probe mode from --inline, --actors or --assist, or omit it for direct scoring.')
  const inline = mode === 'inline'
  const actors = inline || mode === 'actors'
  const assist = mode === 'assist'
  const library = cognition()
  const { calls, inventory } = library
  const cases = []
  if (assist) {
    const text = readFileSync(new URL('./diagnostics/roleNames.nl', import.meta.url), 'utf8')
    const bind = loadVirtualNatlang({ 'roles.nl': text }, 'roles.nl')
    for (const [name, indices, ...args] of contrasts.roles) {
      const expected = Object.fromEntries(
        Object.entries(indices).map(([k, i]) => [k, i === null ? null : args[1][i]]),
      )
      cases.push({
        ability: 'roles',
        name,
        expected,
        variant: 'names',
        source: fingerprint(text),
        fn: bind,
        args,
        scored: false,
      })
    }
    for (const [name, expected, ...args] of contrasts.time) {
      const fn = async (subject, events, t) => {
        const value = await library.time(subject, events, t)
        return { index: value === null ? null : events.indexOf(value) }
      }
      cases.push({
        ability: 'time',
        name,
        expected,
        variant: 'visible',
        source: fingerprint(capabilitySource('time')),
        fn,
        args,
        scored: false,
      })
    }
  } else if (actors) {
    for (const { input, ...row } of actorCases(inline)) {
      const { fn, args } = judgmentCall(input, knowledge.ask)
      cases.push({ ...row, args, fn, scored: true, source: fingerprint(readFileSync(new URL('./behaviors/judgment.nl', import.meta.url), 'utf8')) })
    }
  } else
    for (const [ability, rows] of Object.entries(contrasts)) {
      const source = capabilitySource(ability)
      const scored = source.includes('readout: decision')
      for (const variant of scored ? ['original', 'reversed'] : ['original']) {
        const text =
          variant === 'original'
            ? source
            : source.replace(
                /returns: '(.+)'/,
                (_, union) => "returns: '" + union.split(' | ').reverse().join(' | ') + "'",
              )
        const fn =
          variant === 'original'
            ? calls[ability]
            : loadVirtualNatlang({ [ability + '.nl']: text }, ability + '.nl')
        for (const [name, expected, ...args] of rows)
          cases.push({ ability, name, expected, args, fn, variant, scored, source: fingerprint(text) })
      }
    }

  return { cases, actors, inventory, inputs: fingerprint(actors ? actorCases(inline) : contrasts) }
}
if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const mode =
    process.argv.length === 2
      ? 'direct'
      : process.argv.length === 3 && /^--(assist|actors|inline)$/.exec(process.argv[2])?.[1]
  const { cases, actors, inventory, inputs } = suite(mode)
  localEnvironment(process.env)
  // Compare literal order under direct scoring, without independent sampled reasoning.
  process.env.NATLANG_DECISION_SAMPLES = '0'
  const profile = process.env.GREYVALE_PROFILE || 'lfm-latest-gguf'
  const model = fingerprint(executorIdentityForChoice(loadModelConfiguration(profile).choice))
  const engine = await natlangRuntime({ profile, weights: false, escalate: false, runtime: { calls: false } })
  try {
    console.log(
      JSON.stringify({
        profile,
        model,
        decisionSamples: 0,
        inventory,
        inputs,
        count: cases.length,
      }),
    )
    for (let i = 0; i < cases.length; i += 4) {
      const batch = await Promise.all(
        cases.slice(i, i + 4).map(async ({ fn, args, scored, ...row }) => {
          try {
            const result = await engine.runtime.run(() => (scored ? decide(fn, ...args) : fn(...args)))
            const answer = scored ? result.value : result
            const correct = correctAnswer(row.ability, answer, row.expected)
            return { ...row, answer, correct, ...(scored ? { probabilities: result.probabilities } : {}) }
          } catch (e) {
            process.exitCode = 1
            return { ...row, error: String(e), correct: false }
          }
        }),
      )
      batch.forEach((r) => console.log(JSON.stringify(r)))
    }
  } finally {
    await engine.close()
  }
}
