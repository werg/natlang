import { loadEvaluationSuite } from '@natlang/node/evaluation'
import { optimize } from '@natlang/node/optimize'
import { natlangRuntime, chatCompletionModelTurn } from '@natlang/node'
import { astra, model } from './mind.mjs'
import { join } from 'node:path'
import { localEnvironment } from './language.mjs'

const root = import.meta.dirname
// The suite loader resolves its model from the process environment.
localEnvironment(process.env)
const suite = await loadEvaluationSuite(join(root, 'voice-suite.mjs'))
const engine = await natlangRuntime({
  profile: suite.suite.models.executor,
  weights: false,
  escalate: false,
  runtime: { calls: false },
})
const readout = chatCompletionModelTurn(astra)
async function teacher(request, ...rest) {
  if (!request.tools?.length) return readout(request, ...rest)
  const reply = await astra(request)
  return JSON.parse(reply.choices[0].message.content)
}
try {
  const result = await optimize(suite, {
    executor: engine.driver,
    reflection: teacher,
    judge: readout,
    judgeIdentity: { id: model, configuration: { effort: 'low' } },
    reflectionIdentity: { id: model, configuration: { effort: 'low' } },
    strategy: 'reflection',
    out: join(root, '.save/language-runs', String(Date.now())),
    progress: (e) => console.error(JSON.stringify(e)),
  })
  console.log(JSON.stringify({ directory: result.directory, report: result.report }))
} finally {
  await engine.close()
}
