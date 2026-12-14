import { judgment } from './books.mjs'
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
      purpose === 'reply'
        ? readFileSync(join(root, 'behaviors/company/reply.nl'), 'utf8')
        : purpose === 'ask'
          ? judgment(scene).replace(
              /^returns:.*$/m,
              () =>
                'returns: ' +
                JSON.stringify('{ choice: ' + options.map((o) => JSON.stringify(o)).join(' | ') + ' }'),
            )
          : localSource(a, options)
    const fn = loadVirtualNatlang({ 'choose.nl': source }, 'choose.nl')
    return runtime.run(() => fn(JSON.parse(JSON.stringify(scene))))
  }
  return {
    label: profile,
    async close() {
      if (engine) await (await engine).close()
    },
    reply: (input) => decide(null, input, [], 'reply'),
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
