// Every model request in Greyvale goes through one scheduler. A request has a tier (Tinker fast for
// residents/villagers with real logprob decision scoring, or Tinker architect for Mira, Marshal Vey,
// Serein, the Animus and charter authoring), a priority and an age. The most urgent request on a tier
// runs first. Idle work (people nobody is watching) never takes the last free slot of a tier.
import { readFileSync } from 'node:fs'
import {
  createNatlangRuntime,
  chatCompletionModelTurn,
  codexCliTransport,
  loadVirtualNatlang,
  natlangRuntime,
} from '@natlang/node'
import {
  tinkerFastTier,
  tinkerArchitectTier,
  probeTinkerHealth,
  decided as sharedDecided,
} from '../routines/tiers.mjs'
import { createTelemetryBus } from '../routines/harness.mjs'
import { knowledgeFor } from './knowledge.mjs'
import { convene } from './school.mjs'
import { residents } from './actors.mjs'
import { sight } from './public/valley.mjs'
import { localEnvironment, localLanguageOptions, residentSpeech, buildFolder } from './language.mjs'

export { probeTinkerHealth }

export const PLAYER = 0,
  NEAR = 1,
  SUGGEST = 2,
  STORY = 3,
  IDLE = 4

export function isModelOff() {
  return process.env.GREYVALE_MODEL === 'off' || process.env.NATLANG_GAME_MODEL === 'off'
}

export function backendMode(tier = 'local') {
  if (isModelOff()) return 'off'
  const env = process.env.GREYVALE_BACKEND || process.env.NATLANG_GAME_BACKEND || 'tinker'
  if (tier === 'frontier' && env === 'codex') return 'codex'
  if (tier === 'local' && env === 'local') return 'local'
  return 'tinker'
}

export const frontierModel = process.env.GREYVALE_FRONTIER || 'tinker-architect'
// Kept for developer workshop / voice adaptation scripts when opting into Codex CLI.
export const model = frontierModel
export const astra = codexCliTransport({
  model: process.env.GREYVALE_CODEX_MODEL || 'gpt-6.3-astra',
  effort: 'low',
})
export const localProfile = () => process.env.GREYVALE_PROFILE || 'lfm-latest-gguf'

const text = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const types = text('./behaviors/types.ts')
const councilTypes = text('./council/types.ts')
const load = (path) => {
  const name = path.split('/').at(-1)
  return loadVirtualNatlang({ 'types.ts': types, [name]: text('./behaviors/' + path) }, name)
}
// A judgment page shares one signature: (person, rule, question, evidence, lore) => string.
export const pages = {
  judgment: load('judgment.nl'),
  'bearer/read': load('bearer/read.nl'),
  'bearer/weigh': load('bearer/weigh.nl'),
}
export const incidentProgram = load('incident.nl')
export const veyProgram = loadVirtualNatlang(
  { 'types.ts': councilTypes, 'vey.nl': text('./council/vey.nl') },
  'vey.nl',
)
const plain = (path) => loadVirtualNatlang({ [path.split('/').at(-1)]: text(path) }, path.split('/').at(-1))
const reply = plain('./behaviors/company/reply.nl')
const compact = plain('./behaviors/company/compact.nl')
const reading = plain('./behaviors/company/reading.nl')

const evolveProgram = plain('./behaviors/evolve.nl')

// The function and arguments of one judgment, given the lore. Shared with the public diagnostics.
export function judgmentCall(input, lore) {
  const fn = pages[input.page] ?? pages.judgment
  return {
    fn: fn.among(input.options),
    args: [input.person, input.rule ?? '', input.question, input.evidence ?? null, lore],
  }
}

// A scored tier returns the whole distribution; an unscored one generates the value.
async function decided(tier, fn, args) {
  return sharedDecided(tier, fn, args)
}

function offlineTier(name) {
  const err = () => {
    throw Error('Model inference is disabled (GREYVALE_MODEL=off).')
  }
  const runtime = {
    run: async () => err(),
    decide: async () => err(),
    close() {},
  }
  return {
    name,
    role: name === 'frontier' ? 'architect' : 'fast',
    provider: 'off',
    mode: 'off',
    model: 'off',
    endpoint: '',
    runtime,
    voiceRuntime: runtime,
    scored: false,
    async close() {},
  }
}

// What each kind of request does on its tier. Inputs are plain data from the save.
export const kinds = {
  judgment: async (tier, input) => {
    const { fn, args } = judgmentCall(input, await knowledgeFor('ask'))
    const answer = await decided(tier, fn, args)
    if (!input.options.includes(answer.value)) throw Error('The answer was not one of the offered options.')
    return answer
  },
  // A person answers a voice addressed to them: a compact offered in person, a frontier voice, or
  // the resident speech program (speak, then read the words for any agreement).
  converse: async (tier, input) => {
    const data = JSON.parse(JSON.stringify(input))
    if (data.terms) return tier.runtime.run(() => convene(data))
    if (tier.name === 'frontier' || data.offered) return tier.runtime.run(() => reply(data))
    const { speak } = await residentSpeech()
    const { name, trade, oath, here, memory, beliefs, recollections, letters, lessons, marks, voice } = data
    const line = await (tier.voiceRuntime ?? tier.runtime).run(() =>
      speak({
        speaker: name,
        trade,
        character: oath,
        place: here,
        memory,
        beliefs,
        evidence: [...recollections, ...letters, ...lessons, ...marks],
        visitor: voice.speaker,
        question: voice.text,
      }),
    )
    const company =
      line.response === 'accept invitation' ? 'follow' : line.response === 'accept request to wait' ? 'stay' : 'unchanged'
    const belief =
      line.trust === 'unchanged'
        ? undefined
        : {
            topic: voice.speaker,
            claim: voice.speaker + ' is a reliable witness.',
            reason: here + ' · ' + voice.text,
            confidence: line.trust,
          }
    return { words: line.words, tone: line.tone, company, memory, belief }
  },
  counsel: async (tier, input) => {
    const { counsel } = await council()
    return tier.runtime.run(() => counsel(input))
  },
  evolve: async (tier, input) =>
    tier.runtime.run(() =>
      evolveProgram(input.person, input.instruction, input.manual, input.retry ?? ''),
    ),
  incident: async (tier, input) => tier.runtime.run(() => incidentProgram(input)),
  vey: async (tier, input) => tier.runtime.run(() => veyProgram(input)),
  plan: (tier, input) => tier.runtime.run(() => animus.plan(input.words, input.world)),
  arrive: (tier, input) => tier.runtime.run(() => animus.arrive(input.words, input.world)),
  suggest: (tier, input) => tier.runtime.run(() => animus.suggest(input.world, input.recent)),
}
const animus = Object.fromEntries(
  ['plan', 'arrive', 'suggest'].map((name) => {
    const file = name + '.nl'
    return [name, loadVirtualNatlang({ 'types.ts': text('./animus/types.ts'), [file]: text('./animus/' + file) }, file)]
  }),
)
let built
function council() {
  return (built ??= buildFolder('council', 'greyvale-council', 'council.js'))
}

/**
 * Frontier/architect tier:
 * - If a custom transport function is injected (tests), returns synchronously with that transport.
 * - If GREYVALE_MODEL=off or NATLANG_GAME_MODEL=off, returns an offline stub tier.
 * - If GREYVALE_BACKEND=codex (or NATLANG_GAME_BACKEND=codex), uses the optional Codex CLI transport.
 * - By default, uses Tinker Architect API (`tinkerArchitectTier` on :18711 with automatic fallback).
 */
export function frontierTier(transportOrOpts) {
  if (typeof transportOrOpts === 'function') {
    return {
      name: 'frontier',
      provider: 'custom',
      mode: 'custom',
      model: 'custom',
      runtime: createNatlangRuntime({ model: { driver: chatCompletionModelTurn(transportOrOpts) }, calls: false }),
      scored: false,
    }
  }
  if (isModelOff()) return offlineTier('frontier')
  const backend = backendMode('frontier')
  if (backend === 'codex') {
    const transport = codexCliTransport({
      model: process.env.GREYVALE_CODEX_MODEL || 'gpt-6.3-astra',
      effort: 'low',
    })
    return {
      name: 'frontier',
      provider: 'codex',
      mode: 'codex',
      model: process.env.GREYVALE_CODEX_MODEL || 'gpt-6.3-astra',
      runtime: createNatlangRuntime({ model: { driver: chatCompletionModelTurn(transport) }, calls: false }),
      scored: false,
    }
  }
  const opts = transportOrOpts && typeof transportOrOpts === 'object' ? transportOrOpts : {}
  const modelOpt = process.env.GREYVALE_FRONTIER && process.env.GREYVALE_FRONTIER.includes('tinker')
    ? { model: process.env.GREYVALE_FRONTIER }
    : {}
  return tinkerArchitectTier({ ...modelOpt, ...opts })
}

/**
 * Local/fast resident tier:
 * - If GREYVALE_MODEL=off or NATLANG_GAME_MODEL=off, returns an offline stub tier.
 * - If GREYVALE_BACKEND=local (or NATLANG_GAME_BACKEND=local), uses legacy local GGUF profile.
 * - By default, uses Tinker Fast API (`tinkerFastTier` on :18710 with real `/v1/natlang/score` logprob
 *   decision scoring and clean `voiceRuntime`).
 */
export async function localTier(opts = {}) {
  if (isModelOff()) return offlineTier('local')
  if (backendMode('local') === 'local') {
    const environment = localEnvironment()
    const { program } = await residentSpeech()
    const settings = localLanguageOptions(environment, program)
    const { runtime, close } = await natlangRuntime({
      profile: localProfile(),
      escalate: false,
      weights: false,
      ...settings,
      runtime: { calls: false },
    })
    const judging = {
      run: (fn) => runtime.run(fn, { adaptation: null }),
      decide: (...a) => runtime.decide(...a),
    }
    return {
      name: 'local',
      provider: 'local',
      mode: 'local',
      model: localProfile(),
      runtime: judging,
      scored: true,
      voiceRuntime: runtime,
      close,
    }
  }
  const tier = await tinkerFastTier(opts)
  return {
    ...tier,
    name: 'local',
    scored: Boolean(tier.scored),
    voiceRuntime: tier.runtime,
  }
}

export function createMinds({ tiers, slots = { local: 3, frontier: 3 }, log = console.error }) {
  const jobs = new Map()
  const running = { local: 0, frontier: 0 }
  const bus = createTelemetryBus(80)
  const tierInfo = { local: null, frontier: null }
  const totals = { calls: 0, decisions: 0, errors: 0, totalMs: 0, avgMs: 0, lastCallAt: null }
  let resolved = {}
  const tier = async (name) => {
    const t = tiers[name]
    if (!resolved[name]) {
      resolved[name] = Promise.resolve()
        .then(() => (typeof t === 'function' ? t() : t))
        .then((inst) => {
          if (inst) {
            tierInfo[name] = {
              name: inst.name ?? name,
              provider: inst.provider ?? 'custom',
              mode: inst.mode ?? inst.provider ?? 'custom',
              model: inst.model ?? null,
              endpoint: inst.endpoint ?? null,
              scored: Boolean(inst.scored),
              telemetry: inst.telemetry ?? null,
            }
          }
          return inst
        })
        .catch((err) => {
          // Clear failed initialization so a transient Tinker hiccup does not freeze future resident calls.
          delete resolved[name]
          throw err
        })
    }
    return resolved[name]
  }
  function pump() {
    for (const name of Object.keys(running)) {
      const queued = [...jobs.values()]
        .filter((j) => j.tier === name && j.state === 'queued')
        .sort((a, b) => a.priority - b.priority || a.since - b.since)
      for (const job of queued) {
        const free = (slots[name] ?? 1) - running[name]
        if (free <= 0 || (job.priority >= IDLE && free <= 1 && slots[name] > 1)) break
        start(job)
      }
    }
  }
  function start(job) {
    job.state = 'running'
    job.startedAt = Date.now()
    running[job.tier]++
    ;(async () => {
      try {
        const handler = kinds[job.kind]
        if (typeof handler !== 'function') throw new Error(`Unknown mind kind: ${job.kind}`)
        const resolvedTier = await tier(job.tier)
        if (!resolvedTier) throw new Error(`Model tier "${job.tier}" is unavailable.`)
        const answer = await handler(resolvedTier, job.input)
        finish(job, { answer })
      } catch (rawError) {
        const error = rawError instanceof Error ? rawError : new Error(String(rawError))
        finish(job, { error })
      }
    })()
  }
  function finish(job, outcome) {
    running[job.tier] = Math.max(0, (running[job.tier] ?? 1) - 1)
    const ms = Math.max(0, Date.now() - (job.startedAt ?? Date.now()))
    totals.calls++
    if (job.kind === 'judgment') totals.decisions++
    if (outcome.error) totals.errors++
    totals.totalMs += ms
    totals.avgMs = Math.round(totals.totalMs / totals.calls)
    totals.lastCallAt = Date.now()
    let detail = null
    if (!outcome.error && job.kind === 'judgment' && outcome.answer) {
      const top = outcome.answer.probabilities?.find((x) => x.value === outcome.answer.value)?.probability ?? null
      detail = {
        question: job.input?.question,
        chosen: outcome.answer.value,
        confidence: top,
        scored: Boolean(outcome.answer.probabilities),
      }
    }
    bus.emit(job.kind, {
      tier: job.tier,
      owner: job.owner,
      ok: !outcome.error,
      ms,
      detail,
      error: outcome.error ? outcome.error.message : null,
    })
    Object.assign(job, outcome, { state: outcome.error ? 'failed' : 'done' })
    if (outcome.error) log('Greyvale · ' + job.kind + ' · ' + outcome.error.message)
    if (job.settle) {
      jobs.delete(job.key)
      try {
        job.settle(outcome)
      } catch (err) {
        log('Greyvale · settle · ' + (err?.message || String(err)))
      }
    }
    pump()
  }
  let serial = 0
  return {
    // A request someone awaits: a person's judgment, a conversation, the commander's own counsel.
    // `owner` names whose thought it is, so attention can re-rank it while it waits.
    run(kind, input, { tier = 'frontier', priority = PLAYER, owner = null } = {}) {
      return new Promise((resolve, reject) => {
        const key = 'run-' + ++serial
        jobs.set(key, {
          key,
          kind,
          input,
          tier,
          priority,
          owner,
          since: serial,
          state: 'queued',
          settle: (o) => (o.error ? reject(o.error) : resolve(o.answer)),
        })
        pump()
      })
    },
    /** Re-rank every queued thought that has an owner by `priority(owner)`. */
    rank(priority) {
      for (const job of jobs.values()) if (job.owner && job.state === 'queued') job.priority = priority(job.owner)
      pump()
    },
    busy: (priority = NEAR) => [...jobs.values()].some((j) => j.priority <= priority && j.state !== 'done'),
    queued: () => [...jobs.values()].filter((j) => j.state === 'queued').length,
    telemetry() {
      const snapshotTier = (name) => {
        const info = tierInfo[name]
        if (!info) return { name, initialized: false, provider: backendMode(name) }
        return {
          name: info.name,
          initialized: true,
          provider: info.provider,
          mode: info.mode,
          model: info.model,
          endpoint: info.endpoint,
          scored: info.scored,
          stats: info.telemetry?.snapshot?.() ?? null,
        }
      }
      return {
        provider: backendMode('local'),
        modelOff: isModelOff(),
        inFlight: {
          local: running.local,
          frontier: running.frontier,
          total: running.local + running.frontier,
        },
        queued: [...jobs.values()].filter((j) => j.state === 'queued').length,
        tiers: {
          local: snapshotTier('local'),
          frontier: snapshotTier('frontier'),
        },
        totals: { ...totals },
        recent: bus.recent(24),
      }
    },
    async close() {
      for (const t of Object.values(resolved)) await (await t)?.close?.()
      resolved = {}
    },
  }
}

// Attention sets priority, never whether someone lives. Those the commander can see or hear come
// first, then the people the story follows; everyone else thinks only with a spare slot.
export function priorityOf(s, a) {
  const p = s.player
  if (!a || s.end) return IDLE
  const near = a.at === p.at && (!a.place || sight(p, a, s.t, s.weather) || a.inside === p.inside)
  return near ? NEAR : [...s.units, s.mira].includes(a) || a.building ? STORY : IDLE
}
export function attend(s, minds) {
  const owners = new Map([...residents(s), ...(s.fixtures ?? [])].map((a) => [a.id, a]))
  minds.rank((id) => priorityOf(s, owners.get(id)))
}
