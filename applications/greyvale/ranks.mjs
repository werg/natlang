import { decisionSource } from './books.mjs'
import { natlangRuntime, loadVirtualNatlang } from '@natlang/node'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { choices, localSource } from './orders.mjs'

const root = import.meta.dirname
export async function ranks() {
  const profile = process.env.GREYVALE_PROFILE || 'lfm-latest-gguf'
  const path = join(root, '.save/config')
  const environment = { ...process.env, NATLANG_SHARED_SERVER: 'off' }
  if (!process.env.GREYVALE_PROFILE && existsSync(join(path, 'config.json')))
    environment.NATLANG_CONFIG_HOME = path
  for (const key of [
    'NATLANG_MODEL',
    'NATLANG_PROFILE',
    'NATLANG_SERVER',
    'NATLANG_PROVIDER',
    'NATLANG_MODEL_PATH',
    'NATLANG_DECISION_MODEL',
  ])
    delete environment[key]
  let engine
  async function decide(a, scene, options, purpose) {
    engine ??= natlangRuntime({
      profile,
      escalate: false,
      weights: false,
      environment,
      runtime: { calls: false },
    })
    const { runtime } = await engine
    const source =
      purpose === 'voice'
        ? readFileSync(join(root, 'behaviors/company/voice.nl'), 'utf8')
        : purpose === 'reply'
          ? readFileSync(join(root, 'behaviors/company/reply.nl'), 'utf8')
          : purpose === 'ask'
            ? decisionSource(scene)
            : localSource(a, options)
    const fn = loadVirtualNatlang({ 'choose.nl': source }, 'choose.nl')
    return runtime.run(() => fn(JSON.parse(JSON.stringify(scene))))
  }
  return {
    label: profile,
    async close() {
      if (engine) await (await engine).close()
    },
    async reply(input) {
      if (input.offered) return decide(null, input, [], 'reply')
      const { name, trade, oath, here, memory, beliefs, recollections, letters, lessons, marks, voice } =
        input
      const line = await decide(
        null,
        {
          speaker: name,
          trade,
          character: oath,
          place: here,
          memory,
          beliefs,
          evidence: [...recollections, ...letters, ...lessons, ...marks],
          visitor: voice.speaker,
          question: voice.text,
        },
        [],
        'voice',
      )
      const company =
        line.response === 'accept invitation'
          ? 'follow'
          : line.response === 'accept request to wait'
            ? 'stay'
            : 'unchanged'
      const belief =
        line.trust !== 'unchanged'
          ? {
              topic: voice.speaker,
              claim: voice.speaker + ' is a reliable witness.',
              reason: here + ' · ' + voice.text,
              confidence: line.trust,
            }
          : undefined
      return { words: line.words, tone: line.tone, company, memory, belief }
    },
    async think(a, scene) {
      try {
        if (scene.inquiry)
          return (await decide(a, { ...scene, oath: a.oath }, scene.inquiry.options, 'ask')).choice
        return await choices(a, scene, decide)
      } catch (e) {
        engine = await recover(engine)
        console.error(e.message)
        throw Error('Foot soldier paused · ' + profile + ' · ' + e.message.slice(0, 125))
      }
    },
  }
}
async function recover(handle) {
  if (handle)
    try {
      await handle
      return handle
    } catch {}
}
