// Every model request in Greyvale goes through one scheduler. A request has a tier (the local
// profile or the frontier model), a priority and an age. The most urgent request on a tier runs
// first. Idle work (people nobody is watching) never takes the last free slot of a tier.
import { readFileSync } from 'node:fs'
import {
  createNatlangRuntime,
  chatCompletionModelTurn,
  codexCliTransport,
  loadVirtualNatlang,
  natlangRuntime,
} from '@natlang/node'
import { knowledgeFor } from './knowledge.mjs'
import { convene } from './school.mjs'
import { residents } from './actors.mjs'
import { sight } from './public/valley.mjs'
import { localEnvironment, localLanguageOptions, residentSpeech, buildFolder } from './language.mjs'

export const PLAYER = 0,
  NEAR = 1,
  SUGGEST = 2,
  STORY = 3,
  IDLE = 4
export const frontierModel = process.env.GREYVALE_FRONTIER || 'gpt-6.3-astra'
// The developer workshop and voice adaptation use the same frontier transport.
export const model = frontierModel
export const astra = codexCliTransport({ model: frontierModel, effort: 'low' })
export const localProfile = () => process.env.GREYVALE_PROFILE || 'lfm-latest-gguf'

const text = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const types = text('./behaviors/types.ts')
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
const plain = (path) => loadVirtualNatlang({ [path.split('/').at(-1)]: text(path) }, path.split('/').at(-1))
const reply = plain('./behaviors/company/reply.nl')
const compact = plain('./behaviors/company/compact.nl')
const reading = plain('./behaviors/company/reading.nl')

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
  if (tier.scored)
    try {
      const d = await tier.runtime.run(() => tier.runtime.decide(fn, ...args))
      return { value: d.value, probabilities: d.probabilities }
    } catch (error) {
      if (!String(error?.message).startsWith('decision-model-required')) throw error
      tier.scored = false
    }
  return { value: await tier.runtime.run(() => fn(...args)), probabilities: null }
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
  plan: (tier, input) => tier.runtime.run(() => animus.plan(input.words, input.world)),
  arrive: (tier, input) => tier.runtime.run(() => animus.arrive(input.words, input.world)),
  suggest: (tier, input) => tier.runtime.run(() => animus.suggest(input.world, input.recent)),
}
const animus = Object.fromEntries(['plan','arrive','suggest'].map(name=>{
  const file=name+'.nl'
  return [name,loadVirtualNatlang({'types.ts':text('./animus/types.ts'), [file]:text('./animus/'+file)},file)]
}))
let built
function council() {
  return (built ??= buildFolder('council', 'greyvale-council', 'council.js'))
}

export function frontierTier(transport = astra) {
  return {
    name: 'frontier',
    runtime: createNatlangRuntime({ model: { driver: chatCompletionModelTurn(transport) }, calls: false }),
    scored: false,
  }
}
// The local profile serves residents. Speech runs with its selected adaptation; judgments without.
export async function localTier() {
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
  return { name: 'local', runtime: judging, scored: true, voiceRuntime: runtime, close }
}

export function createMinds({ tiers, slots = { local: 3, frontier: 3 }, log = console.error }) {
  const jobs = new Map()
  const running = { local: 0, frontier: 0 }
  let resolved = {}
  const tier = async (name) => {
    const t = tiers[name]
    return (resolved[name] ??= typeof t === 'function' ? t() : t)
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
    running[job.tier]++
    ;(async () => kinds[job.kind](await tier(job.tier), job.input))().then(
      (answer) => finish(job, { answer }),
      (error) => finish(job, { error }),
    )
  }
  function finish(job, outcome) {
    running[job.tier]--
    Object.assign(job, outcome, { state: outcome.error ? 'failed' : 'done' })
    if (outcome.error) log('Greyvale · ' + job.kind + ' · ' + outcome.error.message)
    if (job.settle) {
      jobs.delete(job.key)
      job.settle(outcome)
    }
    pump()
  }
  let serial = 0
  return {
    // Ask once per key; a later request for the same key only raises its priority.
    request(key, kind, input, { tier = 'local', priority = STORY, since = 0 } = {}) {
      const job = jobs.get(key)
      if (job) {
        if (job.state === 'queued') job.priority = Math.min(job.priority, priority)
      } else jobs.set(key, { key, kind, input, tier, priority, since, state: 'queued' })
      pump()
    },
    // A request someone awaits directly: the player's own conversations.
    run(kind, input, { tier = 'frontier', priority = PLAYER } = {}) {
      return new Promise((resolve, reject) => {
        const key = 'run-' + ++serial
        jobs.set(key, {
          key, kind, input, tier, priority, since: -1, state: 'queued',
          settle: (o) => (o.error ? reject(o.error) : resolve(o.answer)),
        })
        pump()
      })
    },
    // Finished outcomes, removed from the scheduler.
    take(filter = () => true) {
      const out = new Map()
      for (const [key, job] of jobs)
        if (!job.settle && (job.state === 'done' || job.state === 'failed') && filter(key)) {
          out.set(key, job.state === 'done' ? { answer: job.answer } : { error: job.error })
          jobs.delete(key)
        }
      return out
    },
    state: (key) => jobs.get(key)?.state,
    busy: (priority = NEAR) =>
      [...jobs.values()].some(
        (j) => !j.settle && j.priority <= priority && (j.state === 'queued' || j.state === 'running'),
      ),
    // Drop queued requests nobody waits for. A running request finishes and is dropped on take.
    retain(keys) {
      for (const [key, job] of jobs) if (!job.settle && !keys.has(key) && job.state === 'queued') jobs.delete(key)
    },
    clear() {
      for (const [key, job] of jobs) if (!job.settle && job.state !== 'running') jobs.delete(key)
    },
    queued: () => [...jobs.values()].filter((j) => j.state === 'queued').length,
    async close() {
      for (const t of Object.values(resolved)) await (await t)?.close?.()
      resolved = {}
    },
  }
}

// Every private judgment waiting in the valley: routines, event methods and workshops.
export function inquiries(s) {
  const buildings = (s.fixtures ?? []).filter((o) => o.events?.length)
  return [...residents(s), ...buildings].flatMap((a) => [
    ...(a.pending ? [{ owner: a, pending: a.pending }] : []),
    ...(a.events ?? []).filter((t) => t.pending).map((t) => ({ owner: a, pending: t.pending })),
  ])
}
// Attention sets priority, never whether someone lives. Those the commander can see or hear come
// first, then the people the story follows; everyone else thinks only with a spare slot.
export function attend(s, minds) {
  const live = new Set()
  if (s.end) return minds.retain(live)
  const p = s.player
  const story = new Set([...s.units, s.mira])
  for (const { owner: a, pending } of inquiries(s)) {
    live.add(pending.key)
    const near = a.at === p.at && (!a.place || sight(p, a, s.t, s.weather) || a.inside === p.inside)
    minds.request(pending.key, 'judgment', pending.input, {
      tier: a.frontier ? 'frontier' : 'local',
      priority: near ? NEAR : story.has(a) || a.building ? STORY : IDLE,
      since: pending.since,
    })
  }
  minds.retain(live)
}
// Whether someone the commander can see is still thinking: the beat may wait for them.
export const thinkingInSight = (minds) => minds.busy(NEAR)
