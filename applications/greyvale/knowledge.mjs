import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { existsSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, delimiter } from 'node:path'
import { knowledge } from './behaviors/company/language/knowledge.ts'

const project = join(import.meta.dirname, 'behaviors/company/language')
const digest = createHash('sha256')
  .update(readFileSync(join(project, 'lore.json')))
  .digest('hex')
if (!readFileSync(join(project, 'knowledge.ts'), 'utf8').split('\n')[0].includes(digest))
  throw Error('Recompile the changed Greyvale lore with compile-lore.py.')

function resolvePython() {
  if (process.env.NATLANG_PYTHON) return process.env.NATLANG_PYTHON
  for (const rel of ['../../.venv-neuralese/bin/python', '../../.venv/bin/python']) {
    const candidate = join(import.meta.dirname, rel)
    if (existsSync(candidate)) return candidate
  }
  return 'python3'
}

let service
function open() {
  const python = resolvePython()
  const source = join(import.meta.dirname, '../../training/neuralese')
  const child = spawn(python, [join(import.meta.dirname, 'compile-lore.py'), '--serve'], {
    env: {
      ...process.env,
      PYTHONPATH: [source, process.env.PYTHONPATH].filter(Boolean).join(delimiter),
      CUDA_VISIBLE_DEVICES: '',
    },
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  const pending = []
  const cache = new Map()
  const instance = { child, cache, pending }
  function stop(error) {
    if (service === instance) service = undefined
    for (const job of pending.splice(0)) job.reject(error)
    child.stdin.end()
  }
  child.on('error', stop)
  child.stdin.on('error', stop)
  child.on('close', () =>
    stop(Error('Greyvale knowledge stopped. Check the Python environment and rebuild with compile-lore.py.')),
  )
  createInterface({ input: child.stdout }).on('line', (line) => {
    const job = pending[0]
    try {
      const value = JSON.parse(line)
      if (!job || value !== knowledge[job.role])
        throw Error('Rebuild Greyvale knowledge with compile-lore.py and restart the game.')
      pending.shift()
      job.resolve(value)
    } catch (error) {
      stop(error)
    }
  })
  return instance
}
let live = false
export async function startKnowledge() {
  live =
    process.env.GREYVALE_KNOWLEDGE !== 'portable' &&
    existsSync(join(import.meta.dirname, '.save/lore.sqlite'))
  if (live) await Promise.all(['voice', 'agreement'].map(knowledgeFor))
  return live ? 'Hindsight' : 'compiled'
}
export function closeKnowledge() {
  service?.child.stdin.end()
  service = undefined
  live = false
}
export async function knowledgeFor(role) {
  if (role === 'decision') role = 'ask'
  if (!Object.hasOwn(knowledge, role)) throw Error('Unknown knowledge subject ' + role)
  if (!live) return knowledge[role]
  const { child, cache, pending } = (service ??= open())
  if (!cache.has(role)) {
    const job = Promise.withResolvers()
    pending.push({ ...job, role })
    cache.set(role, job.promise)
    child.stdin.write(JSON.stringify(role) + '\n')
  }
  return cache.get(role)
}
