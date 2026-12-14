import {
  compileAlternatives,
  investigate,
  summarizeTrials,
  compareTrials,
  cognition,
} from '@natlang/node/optimize'
import { createNatlangRuntime, natlangRuntime, chatCompletionModelTurn } from '@natlang/node'
import { fingerprint } from '@natlang/node/adaptation'
import { UsageGateway } from '@natlang/node/evaluation'
import { executorIdentityForChoice, loadModelConfiguration } from '@natlang/node/model'
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { localEnvironment, residentSpeech } from './language.mjs'
import { training, speechExperiment } from './trials.mjs'
import { histories } from './histories.mjs'
import { astra, model } from './minds.mjs'
const modes = ['direct', 'scoped', 'deliberate', 'attested']
const path = join(import.meta.dirname, 'behaviors/company/language')
function compile() {
  const files = Object.fromEntries(
    readdirSync(path)
      .filter((f) => !f.endsWith('.d.nl.ts') && /\.(nl|ts)$/.test(f))
      .map((f) => [f, readFileSync(join(path, f), 'utf8')]),
  )
  return compileAlternatives(
    files,
    Object.fromEntries(
      modes.map((name) => [
        name,
        { 'edition.ts': files['edition.ts'].replace("= 'attested'\n", "= '" + name + "'\n") },
      ]),
    ),
  )
}
const print = (x) => console.log(JSON.stringify(x, null, 2))
const [action = 'inventory', mode = 'direct', id, index, value] = process.argv.slice(2)
const root = join(import.meta.dirname, '.save')
const profile = process.env.GREYVALE_PROFILE || 'lfm-latest-gguf'
const practice = (m) =>
  training.filter((c) => m !== 'scoped' || c.input.evidence.some((x) => x.source === 'loan'))
const strip = ({ rows, ...rest }) => rest
async function main() {
  if (action === 'inventory')
    return print({
      abilities: cognition().inventory,
      variants: modes,
      cases: training.map(({ id, group, changes }) => ({ id, group, changes })),
    })
  if (action === 'world') {
    const scenes = await histories()
    print({
      stories: scenes.length,
      events: scenes.flatMap((x) => x.timeline).length,
      failed: scenes.filter((x) => !x.passed),
      sample: scenes.at(-1),
    })
    if (scenes.some((x) => !x.passed)) process.exitCode = 1
    return
  }
  if (action === 'compile') {
    const builds = compile()
    return print(
      modes.map((name) => ({
        name,
        digest: builds[name].digest,
        entry: typeof builds[name].load('speak.ts').speak,
      })),
    )
  }
  if (
    !['record', 'compare', 'audit', 'inspect', 'resume', 'replace', 'next', 'assess'].includes(action) ||
    !modes.includes(mode)
  )
    throw Error('Choose an experiment and an edition from the workshop guide.')
  localEnvironment(process.env)
  const speech = await residentSpeech()
  const identity = executorIdentityForChoice(loadModelConfiguration(profile).choice)
  const signature = {
    model: fingerprint(identity),
    program: speech.program.buildHash,
    checks: fingerprint(readFileSync(join(import.meta.dirname, 'trials.mjs'), 'utf8')),
    profile,
  }
  const game = { ...speech, binding: fingerprint(signature) }
  const file = (m, c) =>
    join(process.env.GREYVALE_RECORDINGS || join(root, 'trials', game.binding), m + '-' + c.id + '.json')
  const load = (m, c) => {
    const { digest, ...body } = JSON.parse(readFileSync(file(m, c), 'utf8'))
    if (fingerprint(body) !== digest || fingerprint(body.signature) !== game.binding)
      throw Error('Use an unmodified recording with the same model, checks and program.')
    return body
  }
  const read = (m, c) => load(m, c).trial
  const offline = { run: (fn) => fn() }
  const rows = practice(mode)
  const c = rows.find((x) => x.id === id)
  if (['inspect', 'resume', 'replace'].includes(action) && !c)
    throw Error('Choose a training case in this edition.')
  if (action === 'audit') {
    const { review } = await import('./voice-review.mjs')
    if (id && !c) throw Error('Choose a training case in this edition.')
    const selected = c ? [c] : rows
    const gateway = new UsageGateway({
      maxRollouts: selected.length,
      maxModelCalls: selected.length,
      maxProposals: 0,
    })
    const judge = createNatlangRuntime({
      model: { driver: gateway.driver(chatCompletionModelTurn(astra), 'judge') },
      calls: false,
    })
    const lab = speechExperiment(game, offline, mode)
    const audits = []
    try {
      for (const test of selected) {
        gateway.reserve('rollouts')
        audits.push(
          await lab
            .inspect(test, read(mode, test))
            .audit((input, line) => judge.run(() => review(input, line))),
        )
      }
    } finally {
      judge.close()
    }
    return print({ audits, spend: gateway.snapshot() })
  }
  if (action === 'inspect') {
    const r = read(mode, c)
    await speechExperiment(game, offline, mode).inspect(c, r).replay()
    return print({ input: c.input, expected: c.expected, recording: r })
  }
  if (action === 'compare') {
    async function measure(name) {
      const lab = speechExperiment(game, offline, name),
        trials = []
      for (const test of rows) {
        const r = read(name, test)
        await lab.inspect(test, r).replay()
        trials.push(r)
      }
      return summarizeTrials(rows, trials)
    }
    const baseline = await measure('direct'),
      candidate = await measure(mode)
    const spend = (name) =>
      rows.reduce(
        (totals, c) => {
          const { usage } = load(name, c)
          for (const field of Object.keys(totals))
            totals[field] =
              totals[field] === null || usage[field] == null ? null : totals[field] + usage[field]
          return totals
        },
        { modelCalls: 0, scoringRequests: 0, inputTokens: 0, outputTokens: 0, cost: 0 },
      )
    return print({
      signature,
      spend: { baseline: spend('direct'), candidate: spend(mode) },
      baseline: strip(baseline),
      candidate: strip(candidate),
      paired: compareTrials(rows, baseline.rows, candidate.rows),
    })
  }
  const engine = await natlangRuntime({
    profile,
    program: game.program,
    weights: false,
    escalate: false,
    runtime: { calls: false },
  })
  try {
    if (action === 'assess') {
      const { assessCapabilities } = await import('@natlang/node/optimize')
      return print(await engine.runtime.run(() => assessCapabilities()))
    }
    if (action === 'next') {
      const builds = compile()
      const experiments = Object.fromEntries(
        modes.map((name) => [
          name,
          async (driver, c) => {
            const runtime = createNatlangRuntime({ model: { driver }, calls: false })
            try {
              const { perform } = builds[name].load('speak.ts')
              const { edition } = builds[name].load('edition.ts')
              if (edition !== name) throw Error('Compile the requested edition before measuring it.')
              return await speechExperiment(
                { program: { buildHash: builds[name].digest }, perform },
                runtime,
                edition,
              ).record(c)
            } finally {
              runtime.close()
            }
          },
        ]),
      )
      const notebook = investigate({
        directory: join(root, 'studies'),
        goal: 'Preserve commitments and debt direction at the lowest local cost.',
        application: 'Greyvale',
        identity: { model, signature, alternatives: modes.map((m) => builds[m].digest) },
        baseline: 'direct',
        cases: training,
        experiments,
        student: engine.driver,
        strategist: chatCompletionModelTurn(astra),
        budget: { maxProposals: 1, maxRollouts: training.length, maxModelCalls: 150 },
      })
      const result = await notebook.next()
      const curriculum = result ? notebook.curriculum(result.entry.choice.experiment).map((c) => c.id) : []
      return print({ result, inventory: notebook.inventory(), curriculum })
    }
    const lab = speechExperiment(game, engine.runtime, mode)
    if (action === 'record') {
      for (const test of rows) {
        const path = file(mode, test)
        if (existsSync(path)) {
          await lab.inspect(test, read(mode, test)).replay()
          continue
        }
        const gateway = new UsageGateway({ maxRollouts: 1, maxModelCalls: Infinity, maxProposals: 0 })
        const runtime = createNatlangRuntime({
          model: { driver: gateway.driver(engine.driver, 'executor') },
          program: game.program,
          calls: false,
        })
        let result
        try {
          result = await speechExperiment(game, runtime, mode).record(test)
        } finally {
          runtime.close()
        }
        const body = { signature, trial: result, usage: gateway.snapshot().usage }

        mkdirSync(join(path, '..'), { recursive: true, mode: 0o700 })
        writeFileSync(path, JSON.stringify({ ...body, digest: fingerprint(body) }), {
          flag: 'wx',
          mode: 0o600,
        })
        print({ case: test.id, checks: result.checks })
      }
      return
    }
    const prior = read(mode, c)
    const replay = lab.inspect(c, prior)
    const after =
      action === 'resume'
        ? await replay.resume(Number(index))
        : await replay.replace(Number(index), JSON.parse(value))
    print({ before: prior, after })
  } finally {
    await engine.close()
  }
}
await main()
