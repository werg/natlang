// The hold's mind: every model request goes through one scheduler, and every answer is applied between
// ticks. Routines run here when a dwarf is free; their questions, the morning's plan, reviews and
// rewrites, and the overseer's words are typed Natlang functions in hold/.
import { existsSync, readFileSync } from 'node:fs'
import { createNatlangRuntime, chatCompletionModelTurn, codexCliTransport, loadVirtualNatlang, natlangRuntime } from '@natlang/node'
import { semanticRepair } from '@natlang/node/std'
import { createScheduler, URGENT, NEAR, STORY, IDLE } from '../routines/scheduler.mjs'
import { founders, manual, check, compose, runRoutine, seedOf } from './routine.mjs'
import {
  assign, observe, speak, chronicle, landmarks, markRect, markTunnel, placeSite, stockOf, wealth,
  dayOf, hourOf, isNight, GOAL, W, H, SURFACE,
} from './world.mjs'

const text = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const types = text('./hold/types.ts')
const load = (name) => loadVirtualNatlang({ 'types.ts': types, [name + '.nl']: text(`./hold/${name}.nl`) }, name + '.nl')
export const fns = Object.fromEntries(
  ['judgment', 'hear', 'whom', 'mark', 'charter', 'review', 'steward', 'answer'].map((name) => [name, load(name)]),
)

const card = (d) => ({ name: d.name, trait: d.trait })

// --- tiers ----------------------------------------------------------------------------------------------
export const mode = () => process.env.EMBERDEEP_MODEL ?? 'local'
// The local profile comes from .save/config when present (a machine's own model files), else the user's config.
// Inference reuses natlang's shared server for that model file: one loaded copy for every game and run on the
// machine. To use a running endpoint instead, name a natlang profile with an endpoint in EMBERDEEP_PROFILE.
export function localEnvironment(environment = { ...process.env }) {
  const path = new URL('./.save/config', import.meta.url).pathname
  if (!environment.EMBERDEEP_PROFILE && existsSync(path + '/config.json')) environment.NATLANG_CONFIG_HOME = path
  for (const key of ['NATLANG_MODEL', 'NATLANG_PROFILE', 'NATLANG_SERVER', 'NATLANG_PROVIDER', 'NATLANG_MODEL_PATH', 'NATLANG_DECISION_MODEL', 'NATLANG_SHARED_SERVER']) delete environment[key]
  return environment
}
export async function localTier() {
  const { runtime, close } = await natlangRuntime({
    profile: process.env.EMBERDEEP_PROFILE || 'lfm-latest-gguf',
    escalate: false,
    weights: false,
    environment: localEnvironment(),
    runtime: { calls: false },
  })
  return { name: 'local', runtime, scored: true, close }
}
export function frontierTier() {
  const transport = codexCliTransport({ model: process.env.EMBERDEEP_FRONTIER || 'gpt-6.3-astra', effort: 'low' })
  return { name: 'frontier', runtime: createNatlangRuntime({ model: { driver: chatCompletionModelTurn(transport) }, calls: false }), scored: false }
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

// --- request kinds --------------------------------------------------------------------------------------
export const kinds = {
  judgment: async (tier, { dwarf, question, options, situation, evidence }) => {
    const answer = await decided(tier, fns.judgment.among(options), [dwarf, question, situation, evidence])
    if (!options.includes(answer.value)) throw Error('The answer was not one of the offered options.')
    return answer
  },
  hear: (tier, { words, names }) => decided(tier, fns.hear, [words, names]),
  whom: (tier, { words, names }) => decided(tier, fns.whom.among([...names, 'everyone']), [words]),
  mark: (tier, { words, landmarks }) => tier.runtime.run(() => fns.mark(words, landmarks)),
  review: (tier, { dwarf, report, orders }) => decided(tier, fns.review, [dwarf, report, orders]),
  steward: (tier, { census }) => tier.runtime.run(() => fns.steward(census)),
  answer: (tier, { dwarf, doing, needs, routine, report, question }) =>
    tier.runtime.run(() => fns.answer(dwarf, doing, needs, routine, report, question)),
  // Write a dwarf's habits and check them exactly; a failed check goes back to the writer with its problems.
  charter: (tier, { dwarf, request, habits, orders, report }) =>
    tier.runtime.run(async () => {
      const write = (draft, problems) => fns.charter(dwarf, manual, request, draft, orders, report, problems)
      const first = await write(habits, [])
      return semanticRepair(first, {
        check: (value) => check(value?.habits, { before: habits, change: true }),
        fix: (value, problems) => write(value?.habits ?? habits, problems),
        attempts: 2,
        identity: (value) => String(value?.habits),
      })
    }),
}

// Without a model: questions take their first option and routines keep their code.
const offline = {
  judgment: async (tier, { options }) => ({ value: options[0], probabilities: null }),
  steward: async (tier, { census }) => ({ priorities: stewardRule(census), note: '' }),
}

/** The crisp steward: food first, then whatever has work waiting. Used without a model. */
export function stewardRule(c) {
  const food = (c.stock.meal ?? 0) + (c.stock.mushroom ?? 0)
  const order = []
  if (food < c.dwarves * 2) order.push('harvest', 'craft')
  if (c.marked) order.push('dig')
  if (c.loose) order.push('haul')
  if (c.sites) order.push('build')
  if ((c.stock.wood ?? 0) < 4) order.push('chop')
  order.push('craft', 'dig', 'haul', 'harvest', 'build', 'chop')
  return [...new Set(order)]
}

export function createMind({ log = console.error, tiers } = {}) {
  const m = mode()
  tiers ??= m === 'off' ? { local: {} } : { local: localTier, ...(process.env.EMBERDEEP_CODER === 'frontier' ? { frontier: frontierTier } : {}) }
  const scheduler = createScheduler({ kinds: m === 'off' ? offline : kinds, tiers, slots: { local: 3, frontier: 2 }, log })
  return { scheduler, offline: m === 'off', coder: process.env.EMBERDEEP_CODER === 'frontier' ? 'frontier' : 'local' }
}

// --- reports --------------------------------------------------------------------------------------------
export function sentences(report, d) {
  const out = []
  const done = Object.entries(report.done).filter(([k]) => !['idle', 'wander'].includes(k))
  out.push(done.length ? 'Done: ' + done.map(([k, n]) => `${k} ×${n}`).join(', ') + '.' : 'Finished no useful work.')
  if (report.idle > 90) out.push(`Idle or wandering for ${report.idle} of 360 ticks.`)
  if (report.hungry > 40) out.push(`Hungry (8 or more) for ${report.hungry} ticks.`)
  if (report.exhausted > 40) out.push(`Exhausted for ${report.exhausted} ticks.`)
  if (report.wounds) out.push(`Wounded ${report.wounds} times by crawlers.`)
  for (const e of report.errors) out.push('The routine failed: ' + e)
  for (const r of report.rejected) out.push('A job was refused: ' + r)
  if (d?.unheeded?.length) out.push('Orders not yet in the routine: ' + d.unheeded.join(' / '))
  return out
}
export const troubled = (report, d) =>
  report.hungry > 40 || report.idle > 120 || report.errors.length > 0 || report.rejected.length >= 2 || report.wounds >= 3 || (d?.unheeded?.length ?? 0) > 0

function census(s) {
  const stations = {}
  for (const st of s.stations) if (st.built) stations[st.kind] = (stations[st.kind] ?? 0) + 1
  const news = s.log.filter((l) => l.t > s.t - 360 && l.kind !== 'dawn').map((l) => l.text).slice(-6)
  return {
    day: dayOf(s.t), lastDay: GOAL.days, wealth: wealth(s), goal: GOAL.wealth,
    dwarves: s.dwarves.filter((d) => !d.dead).length, stock: stockOf(s), stations,
    sites: s.stations.filter((st) => !st.built).length, marked: s.marks.reduce((a, b) => a + b, 0),
    loose: s.items.filter((it) => !it.holder).length - Object.values(stockOf(s)).reduce((a, b) => a + b, 0),
    mushrooms: s.ripe.reduce((a, b) => a + b, 0), news,
  }
}
const situation = (s, d) => `Hour ${hourOf(s.t)} of day ${dayOf(s.t)}${isNight(s.t) ? ', night' : ''}. Hunger ${d.hunger.toFixed(1)}, rest ${d.rest.toFixed(1)}, health ${d.health.toFixed(1)}.`
const unique = (list, item, cap = 3) => {
  if (!list.includes(item) && list.length < cap) list.push(item)
}

// --- living ---------------------------------------------------------------------------------------------
/** Apply answers that arrived, run the routines of free dwarves, and start the morning when it is due. */
export async function live(s, mind) {
  const { scheduler } = mind
  for (const [key, outcome] of scheduler.take()) settle(s, key, outcome, mind)
  if (s.dawn) morning(s, mind)
  for (const id of s.arrivals ?? []) rewrite(s, s.dwarves.find((d) => d.id === id), mind, STORY, 'arrival')
  s.arrivals = []
  for (const d of s.dwarves) {
    if (d.dead || d.job || (d.pondering && !d.pondering.ready)) continue
    await think(s, d, mind)
  }
}

export async function think(s, d, mind) {
  const replies = d.pondering?.replies ?? []
  const code = d.routine?.code ?? founders
  let out
  try {
    out = await runRoutine(code, observe(s, d), { replies, seed: seedOf(s, d) })
  } catch (error) {
    unique(d.report.errors, error.message)
    d.pondering = null
    d.lastError = { text: error.message, t: s.t }
    assign(s, d, { do: 'idle', ticks: 12 })
    d.job.confused = true
    return
  }
  if (out.kind === 'ask') {
    const key = `ask:${d.id}:${s.t}`
    d.pondering = { key, routineKey: out.key, question: out.question, options: out.options, replies, since: s.t, ready: false }
    d.report.asked++
    mind.scheduler.request(key, 'judgment', { dwarf: card(d), question: out.question, options: out.options, situation: situation(s, d), evidence: out.evidence }, { priority: NEAR, since: s.t })
    return
  }
  d.state = out.state ?? {}
  d.pondering = null
  const problem = assign(s, d, out.value)
  if (problem) {
    unique(d.report.rejected, problem)
    d.lastError = { text: problem, t: s.t }
    assign(s, d, { do: 'idle', ticks: 6 })
  }
}

function settle(s, key, outcome, mind) {
  const [kind, id] = key.split(':')
  const d = s.dwarves.find((x) => x.id === id)
  if (kind === 'ask') {
    if (!d || d.pondering?.key !== key) return
    const p = d.pondering
    const value = outcome.answer?.value ?? p.options[0]
    p.replies = [...p.replies, { key: p.routineKey, value }]
    p.answer = { value, probabilities: outcome.answer?.probabilities ?? null }
    p.ready = true
    d.thoughts = [...(d.thoughts ?? []), { t: s.t, question: p.question, options: p.options, value, probabilities: p.answer.probabilities }].slice(-6)
    return
  }
  if (kind === 'steward') {
    const plan = outcome.answer
    if (plan?.priorities?.length) {
      s.plan = { priorities: [...new Set([...plan.priorities, 'dig', 'haul', 'harvest', 'craft', 'build', 'chop'])], note: plan.note ?? '' }
      if (plan.note) chronicle(s, 'The steward: ' + plan.note, 'plan')
    }
    return
  }
  if (!d || d.dead) return
  if (kind === 'review') {
    if (outcome.answer?.value === 'revise') rewrite(s, d, mind, STORY, 'review')
    return
  }
  if (kind === 'charter') {
    d.writing = null
    const result = outcome.answer
    if (outcome.error || !result?.ok) {
      const why = outcome.error?.message ?? result?.problems?.[0] ?? 'no routine'
      if (d.writingReason !== 'first routine') unique(d.report.errors, 'The rewrite did not pass its checks: ' + why)
      d.history.push({ t: s.t, day: dayOf(s.t), failed: true, problems: result?.problems ?? [why], reason: d.writingReason })
      return
    }
    d.history.push({ t: s.t, day: dayOf(s.t), habits: result.value.habits, before: d.routine?.habits ?? '', note: result.value.note, reason: d.writingReason, attempts: result.attempts })
    d.routine = { habits: result.value.habits, code: compose(result.value.habits), since: s.t }
    d.state = {}
    d.unheeded = []
    speak(s, d, result.value.note)
    chronicle(s, `${d.name} takes up a new routine: “${result.value.note}”`, 'routine')
    return
  }
  if (kind === 'answer') {
    if (outcome.answer) speak(s, d, outcome.answer)
  }
}

export function rewrite(s, d, mind, priority, reason) {
  if (!d || d.dead || mind.offline || d.writing) return
  const key = `charter:${d.id}:${s.t}`
  d.writing = key
  d.writingReason = reason
  const orders = [...s.orders, ...d.orders].sort((a, b) => a.t - b.t).map((o) => o.text)
  const request =
    reason === 'order'
      ? `Carry out the newest order: "${orders.at(-1)}".`
      : reason === 'review'
        ? 'Yesterday went badly, as report shows. Change the habits so it does not happen again.'
        : `Write ${d.name.split(' ')[0]}'s first habits: two to four rules that show their trait, ${d.trait}.`
  mind.scheduler.request(key, 'charter', { dwarf: card(d), request, habits: d.routine?.habits ?? '', orders, report: sentences(d.report, d) }, { tier: mind.coder, priority, since: s.t })
}

function morning(s, mind) {
  const { day, reports } = s.dawn
  s.dawn = null
  const c = census(s)
  if (mind.offline) s.plan = { priorities: stewardRule(c), note: '' }
  else mind.scheduler.request(`steward:all:${day}`, 'steward', { census: c }, { priority: STORY, since: s.t })
  for (const d of s.dwarves) {
    const report = reports[d.id]
    if (d.dead || !report || !troubled(report, d) || mind.offline) continue
    d.yesterday = sentences(report, d)
    mind.scheduler.request(`review:${d.id}:${day}`, 'review', { dwarf: card(d), report: d.yesterday, orders: [...s.orders, ...d.orders].map((o) => o.text) }, { priority: STORY, since: s.t })
  }
}

/** The founders write their own routines from their traits once the hold opens. */
export function awaken(s, mind) {
  for (const d of s.dwarves) if (!d.routine && !d.dead) rewrite(s, d, mind, IDLE, 'first routine')
}

// --- the overseer's words -------------------------------------------------------------------------------
const STEP = { here: [0, 0], north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0], northeast: [1, -1], northwest: [-1, -1], southeast: [1, 1], southwest: [-1, 1] }
export function resolvePlace(s, place, cursor) {
  const marks = landmarks(s, cursor)
  const at = marks[place.landmark] ?? s.hall
  const [dx, dy] = STEP[place.direction] ?? [0, 0]
  const distance = Math.max(0, Math.min(30, Math.round(place.distance || 0)))
  const cx = Math.max(1, Math.min(W - 2, at[0] + dx * distance))
  const cy = Math.max(1, Math.min(SURFACE - 2, at[1] + dy * distance))
  const w = Math.max(1, Math.min(16, Math.round(place.width || 1)))
  const h = Math.max(1, Math.min(12, Math.round(place.height || 1)))
  return { x0: cx - Math.floor((w - 1) / 2), y0: cy - Math.floor((h - 1) / 2), x1: cx + Math.ceil((w - 1) / 2), y1: cy + Math.ceil((h - 1) / 2), cx, cy }
}

/** The overseer speaks. Returns what was understood and done, for the chronicle. */
export async function hear(s, words, mind, cursor) {
  if (mind.offline) return { kind: 'unheard', text: 'No model is running, so words go unheard. Use the tools.' }
  const { scheduler } = mind
  const alive = s.dwarves.filter((d) => !d.dead)
  const names = alive.map((d) => d.name.split(' ')[0])
  const route = (await scheduler.run('hear', { words, names })).value
  chronicle(s, `Overseer: “${words}”`, 'overseer')
  if (route === 'dig' || route === 'build') {
    const place = await scheduler.run('mark', { words, landmarks: Object.keys(landmarks(s, cursor)) })
    const r = resolvePlace(s, place, cursor)
    if (route === 'build' || place.structure !== 'none') {
      const kind = place.structure === 'none' ? 'bed' : place.structure
      const st = placeSite(s, kind, r.cx, r.cy)
      return st ? { kind: 'build', text: `A ${kind} site is marked near ${place.landmark}.`, at: [st.x, st.y] } : { kind: 'build', text: 'There is no open floor there.' }
    }
    const n = markRect(s, r.x0, r.y0, r.x1, r.y1) + markTunnel(s, r.cx, r.cy)
    return { kind: 'dig', text: n ? `${n} tiles marked ${place.direction === 'here' ? 'at' : place.direction + ' of'} ${place.landmark}.` : 'There is no rock to dig there.', at: [r.cx, r.cy] }
  }
  const who = (await scheduler.run('whom', { words, names })).value
  const target = alive.find((d) => d.name.startsWith(who + ' ') || d.name === who)
  if (route === 'order') {
    const order = { text: words, t: s.t }
    const affected = target ? [target] : alive
    if (target) target.orders = [...target.orders, order].slice(-4)
    else s.orders = [...s.orders, order].slice(-4)
    for (const d of affected) {
      d.unheeded = [...(d.unheeded ?? []), words]
      d.writing = null
      rewrite(s, d, mind, URGENT, 'order')
    }
    return { kind: 'order', text: target ? `${target.name} takes the order.` : 'The whole hold takes the order.' }
  }
  const d = target ?? alive[0]
  const answer = await scheduler.run('answer', {
    dwarf: card(d),
    doing: d.pondering ? 'pondering: ' + d.pondering.question : d.job?.do ?? 'idle',
    needs: situation(s, d),
    routine: d.routine?.code ?? founders,
    report: sentences(d.report, d),
    question: words,
  })
  speak(s, d, answer)
  return { kind: 'question', text: `${d.name}: “${answer}”` }
}
