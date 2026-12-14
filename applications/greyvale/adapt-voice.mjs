import { loadEvaluationSuite } from '@natlang/node/evaluation'
import { adapt, listSkillBundles } from '@natlang/node/optimize'
import { natlangRuntime, chatCompletionModelTurn } from '@natlang/node'
import { bindAdaptation } from '@natlang/node/adaptation'
import { astra, model } from './minds.mjs'
import { join } from 'node:path'
import { localEnvironment, residentSpeech } from './language.mjs'
import { decision, rehearsal, perturb, project } from './voice-lessons.mjs'

if (process.argv.includes('--preview')) {
  console.log(JSON.stringify(rehearsal.preview(), null, 2))
  process.exit(0)
}
const root = import.meta.dirname
localEnvironment(process.env)
const suite = await loadEvaluationSuite(join(root, 'voice-suite.mjs'))
const game = await residentSpeech()
if (game.program.buildHash !== suite.program.buildHash)
  throw Error('Rebuild the same voice edition for rehearsal and play.')
const engine = await natlangRuntime({
  profile: suite.suite.models.executor,
  weights: false,
  escalate: false,
  runtime: { calls: false },
  ...(process.argv.includes('--replay') ? { program: game.program } : {}),
})
const library = join(root, '.save', 'voice-library')
const strategist = chatCompletionModelTurn(astra)
const identity = { id: model, configuration: { effort: 'low' } }
try {
  if (process.argv.includes('--replay')) {
    const id = process.argv[process.argv.indexOf('--replay') + 1]
    const results = await rehearsal.replay(
      id,
      async (input) => {
        const line = await engine.runtime.run(() => game.speak(input))
        console.log(JSON.stringify({ input, line }))
        return line
      },
      decision,
    )
    console.log(JSON.stringify(results, null, 2))
    if (results.some((r) => !r.passed)) process.exitCode = 1
  } else {
    const campaign = adapt(suite, {
      student: engine.driver,
      strategist,
      strategistIdentity: identity,
      judge: strategist,
      judgeIdentity: identity,
      perturb,
      project,
      probeReplicates: 1,
      skillBundles: listSkillBundles(library).filter((b) => b.payload.instruction),
      skillQuery: { tags: ['greyvale', 'giving-word'] },
      out: join(root, '.save/language-runs', String(Date.now())),
    })
    try {
      console.log(campaign.directory)
      const review = process.argv.includes('--review')
      const probe = await campaign.probe(
        review
          ? {
              describeFailure: ({ input, expected }, reply) => ({
                speaker: input.speaker,
                character: input.character,
                question: input.question,
                evidence: input.evidence,
                expected,
                reply,
              }),
            }
          : {},
      )
      const findings = rehearsal.report(probe)
      console.log(JSON.stringify({ practice: campaign.pareto(), findings, probe, usage: campaign.usage() }))
      if (review) {
        const advice = await campaign.advise(rehearsal)
        console.log(JSON.stringify({ advice, usage: campaign.usage() }))
      } else if (process.argv.includes('--practice')) {
        if (campaign.exercises().length) await campaign.curriculum(campaign.exercises().map((_, i) => i))
        const result = await campaign.experiment({ kind: 'practice', steps: 1 })
        console.log(JSON.stringify({ result, review: campaign.review(), usage: campaign.usage() }))
      } else if (!process.argv.includes('--probe')) {
        const result = await campaign.run()
        const report = result.confirmed ?? (await campaign.confirm())
        console.log(JSON.stringify({ moves: result.history.map((h) => h.decision), report }))
        if (report.passed) {
          const artifact = await campaign.publish()
          bindAdaptation(artifact, game.program, suite.suite.executorIdentity)
          for (const c of artifact.components) {
            const d = game.program.components.find((x) => x.key === c.key)
            if (
              c.value.kind !== 'lambda.instructions' ||
              JSON.stringify(d.baseline.template.segments) === JSON.stringify(c.value.template.segments)
            )
              continue
            campaign.exportSkillBundle({
              id: artifact.digest + '-' + d.source.path,
              name: 'Greyvale · ' + d.source.path,
              component: c.key,
              indexDir: library,
              contract: {
                inputShape: JSON.stringify(d.contract.parameters),
                outputShape: JSON.stringify(d.contract.returns),
                tags: ['greyvale', 'giving-word'],
                componentKinds: [c.value.kind],
              },
            })
          }
          console.log(
            'Confirmed voice edition for GREYVALE_VOICE_ADAPTATION=' +
              join(campaign.directory, 'selected.json'),
          )
        }
      }
    } finally {
      await campaign.close()
    }
  }
} finally {
  await engine.close()
}
