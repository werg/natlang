import { existsSync } from 'node:fs'
import * as host from '@natlang/node'
import { loadAdaptation } from '@natlang/node/adaptation'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

// Build a Natlang program folder with the running SDK instance, so each call sees the right task.
// The resident speech program keeps the same identity and entry as the local evaluation workers.
export async function buildFolder(folder, programId, entry) {
  const project = join(import.meta.dirname, folder)
  const outDir = join(project, '.natlang', 'runtime')
  const url = import.meta.resolve('@natlang/node')
  const result = host.buildProject({
    project,
    programId,
    outDir,
    write: true,
    writeDeclarations: false,
    runtimeModule: { specifiers: ['@natlang/node'], url, types: fileURLToPath(new URL('./index.d.ts', url)) },
  })
  if (!result.ok) throw Error(host.formatDiagnostics(result.diagnostics))
  return { ...(await import(pathToFileURL(join(outDir, entry)).href)), program: result.manifest.adaptation }
}
let compiled
export function residentSpeech() {
  return (compiled ??= buildFolder('behaviors/company/language', 'greyvale-voice', 'speak.js'))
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
