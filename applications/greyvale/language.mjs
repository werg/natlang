import { knowledgeFor } from './knowledge.mjs'
import { existsSync } from 'node:fs'
import { Worker } from 'node:worker_threads'
import * as host from '@natlang/node'
import { loadAdaptation } from '@natlang/node/adaptation'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'

// Build with the same program identity and entry as the local evaluation workers.
// Keep host imports on the running SDK instance so each call sees the right task.
let compiled
export function residentSpeech() {
  return (compiled ??= buildSpeech())
}
async function buildSpeech() {
  const project = join(import.meta.dirname, 'behaviors/company/language')
  const outDir = join(project, '.natlang', 'runtime')
  const url = import.meta.resolve('@natlang/node')
  const result = host.buildProject({
    project,
    programId: 'greyvale-voice',
    outDir,
    write: true,
    writeDeclarations: false,
    runtimeModule: { specifiers: ['@natlang/node'], url, types: fileURLToPath(new URL('./index.d.ts', url)) },
  })
  if (!result.ok) throw Error(host.formatDiagnostics(result.diagnostics))
  const { speak, perform } = await import(pathToFileURL(join(outDir, 'speak.js')).href)
  return { speak, perform, program: result.manifest.adaptation }
}

// Every site has its own identity, including a new edition of a learned verse.
// Compile only the authored Natlang definition. Actor TypeScript remains inside QuickJS.
let worker
const pending = new Map()
function compileEdition(key, source) {
  if (pending.has(key)) return pending.get(key).promise
  if (!worker) {
    const thread = (worker = new Worker(new URL('./language-worker.mjs', import.meta.url)))
    thread.on('message', ({ key, product, error }) => {
      const job = pending.get(key)
      pending.delete(key)
      if (!pending.size) thread.unref()
      if (error) job.reject(Error(error))
      else job.resolve(product)
    })
    function failed(error) {
      if (worker !== thread) return
      worker = undefined
      for (const job of pending.values()) job.reject(error)
      pending.clear()
    }
    thread.on('error', failed)
    thread.on('exit', (code) => failed(Error('Language worker stopped with status ' + code)))
  }
  const job = Promise.withResolvers()
  pending.set(key, job)
  worker.ref()
  worker.postMessage({ key, source })
  return job.promise
}
export function customJudgements() {
  const sites = new Map()
  return async (role, source) => {
    source += '\n' + (await knowledgeFor(role))
    const key = createHash('sha256').update(role).update('\0').update(source).digest('hex')
    if (!sites.has(key)) {
      const build = compileEdition(key, source).then((product) => {
        const app = host.instantiateVirtualProjectProduct(product, host, { platform: host.nodePlatform() })
        return app.require('main.ts').default
      })
      sites.set(key, build)
      build.catch(() => sites.delete(key))
    }
    return sites.get(key)
  }
}
export function localEnvironment(environment = { ...process.env }) {
  const path = join(import.meta.dirname, '.save/config')
  environment.NATLANG_SHARED_SERVER = 'off'
  if (!environment.GREYVALE_PROFILE && existsSync(join(path, 'config.json')))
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
  return environment
}

export function localLanguageOptions(environment, program) {
  const path = environment.GREYVALE_VOICE_ADAPTATION
  const adaptation = path ? loadAdaptation(path) : undefined
  if (adaptation?.provenance.promotion === 'incumbent')
    throw Error('Choose a selected or revalidated voice adaptation, or unset GREYVALE_VOICE_ADAPTATION.')
  return {
    program,
    adaptation,
    compileSiteScopes: ['group:greyvale'],
    environment: {
      ...environment,
      NATLANG_COMPILE_SITE_STATIC_QUERY: '1',
      NATLANG_COMPILE_SITE_SUPPORT_TRACES: '0',
      NATLANG_JIT_SUPPORT_PERSIST: '0',
    },
  }
}
