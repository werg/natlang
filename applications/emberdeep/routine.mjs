// A dwarf's routine: the helpers installed in the sandbox, the founders' starting routine, the manual given
// to the model that writes routines, and the exact check of a draft (type check plus rehearsal).
import { readFileSync } from 'node:fs'
import { run, rehearse } from '../routines/sandbox.mjs'
import { typecheck } from '../routines/typecheck.mjs'
import { fresh, observe, VERBS, hash } from './world.mjs'

export const contract = readFileSync(new URL('./dwarf.d.ts', import.meta.url), 'utf8')

// Installed inside the sandbox. Every helper returns plain data; nothing reaches the host.
export function install(ctx) {
  let line = null
  const job = (o) => {
    const j = { ...o }
    if (line) ((j.say = line), (line = null))
    return j
  }
  const pick = (x, verb, list) => {
    if (x && typeof x === 'object' && typeof x.id === 'string') return x.id
    throw Error(`ctx.${verb} needs one entry of ctx.${list}, such as ctx.${list}[0]. Check that ctx.${list}.length > 0 first.`)
  }
  ctx.dig = (spot) => job({ do: 'dig', id: pick(spot, 'dig', 'digs') })
  ctx.haul = (it) => job({ do: 'haul', id: pick(it, 'haul', 'loose') })
  ctx.harvest = (spot) => job({ do: 'harvest', id: pick(spot, 'harvest', 'mushrooms') })
  ctx.chop = (tree) => job({ do: 'chop', id: pick(tree, 'chop', 'trees') })
  ctx.build = (site) => job({ do: 'build', id: pick(site, 'build', 'sites') })
  ctx.craft = (station, recipe) => job({ do: 'craft', id: pick(station, 'craft', 'stations'), ...(recipe ? { recipe } : {}) })
  ctx.eat = () => job({ do: 'eat' })
  ctx.sleep = (bed) => job({ do: 'sleep', ...(bed ? { id: pick(bed, 'sleep', 'beds') } : {}) })
  ctx.fight = (threat) => job({ do: 'fight', id: pick(threat, 'fight', 'threats') })
  ctx.flee = () => job({ do: 'flee' })
  ctx.wander = () => job({ do: 'wander' })
  ctx.idle = (ticks = 8) => job({ do: 'idle', ticks })
  ctx.say = (text) => {
    line = String(text).slice(0, 80)
  }
}

export const founders = `if (ctx.threats.length && ctx.threats[0].distance <= 6) {
  if (ctx.health > 4) { ctx.say('To me!'); return ctx.fight(ctx.threats[0]) }
  return ctx.flee()
}
if (ctx.hunger >= 7 && ctx.stock.meal + ctx.stock.mushroom > 0) return ctx.eat()
if (ctx.rest >= 8) return ctx.sleep(ctx.beds[0])
for (const work of ctx.priorities) {
  if (work === 'dig' && ctx.digs.length) return ctx.dig(ctx.digs[0])
  if (work === 'haul' && ctx.loose.length) return ctx.haul(ctx.loose[0])
  if (work === 'harvest' && ctx.mushrooms.length && ctx.stock.mushroom < 6) return ctx.harvest(ctx.mushrooms[0])
  if (work === 'chop' && ctx.trees.length && ctx.stock.wood < 6) return ctx.chop(ctx.trees[0])
  if (work === 'build') {
    const site = ctx.sites.find(s => s.ready)
    if (site) return ctx.build(site)
  }
  if (work === 'craft') {
    const station = ctx.stations.find(s => s.canMake.length > 0)
    if (station) return ctx.craft(station)
  }
}
return ctx.wander()`

/** A dwarf's whole routine: their own habits run first, in their own block, then the founders' routine. */
export const compose = (habits) => (habits?.trim() ? `{\n// ${'habits'}\n${habits.trim()}\n}\n// the founders' routine\n` : '') + founders

export const manual = `A dwarf's routine is TypeScript that runs each time the dwarf is free and returns one job.
It is the dwarf's HABITS followed by the founders' routine below. Habits are a few statements that run first:
rules of the form if (condition) return ctx.job(...). When no habit returns, the founders' routine decides.
Check that a list is not empty before taking an entry, and use only the fields and methods of the contract.
Keep private notes in ctx.state. Use await ctx.decide(key, question, options) only for a choice that needs judgment.
Call ctx.say(line) right before returning a job when it is worth saying, in at most six words.
A dwarf whose hunger reaches 10 starves.

Habits of other dwarves, to show the form:
// a dwarf who fears the dark
if (ctx.night && ctx.rest >= 4) return ctx.sleep(ctx.beds[0])
// a dwarf who hoards wood
if (ctx.stock.wood < 3 && ctx.trees.length) { ctx.say('Need timber.'); return ctx.chop(ctx.trees[0]) }
// a dwarf who keeps count of the gems they find
if (ctx.digs.length) { ctx.state.digs = (ctx.state.digs ?? 0) + 1; return ctx.dig(ctx.digs[0]) }
// a dwarf who weighs a fight
if (ctx.threats.length && ctx.threats[0].distance <= 8) {
  const choice = await ctx.decide('crawler', 'A crawler is near. Fight or run?', ['fight', 'run'], ctx.threats[0])
  return choice === 'fight' ? ctx.fight(ctx.threats[0]) : ctx.flee()
}

The founders' routine, which runs after the habits (habits hold only what this dwarf does differently):
${founders}

The contract:
${contract}`

/** Run a dwarf's routine on an observation. */
export function runRoutine(code, observation, { replies = [], seed = 0 } = {}) {
  return run(code, observation, { install, replies, seed })
}

// Rehearsal scenes are invented holds built from a fresh world, changed to test one situation each.
function scenes() {
  const s = fresh(3)
  const d = s.dwarves[0]
  const base = observe(s, d)
  const spot = (id, x, y, distance) => ({ id, x, y, distance })
  const work = {
    ...base,
    digs: [spot('t1290', 26, 23, 2), spot('t1291', 27, 23, 3)],
    loose: [{ ...spot('i90', 30, 27, 3), kind: 'stone' }],
    sites: [{ ...spot('s91', 31, 26, 4), kind: 'bed', ready: true }],
    stations: [{ ...spot('s92', 33, 25, 6), kind: 'kitchen', canMake: ['meal'] }],
  }
  return [
    { label: 'a starving dwarf with meals in stock', observation: { ...base, hunger: 9.6, stock: { ...base.stock, meal: 3 } }, starving: true },
    { label: 'a crawler two steps away at night', observation: { ...work, night: true, hour: 23, threats: [{ ...spot('c93', 28, 27, 2), health: 6 }] } },
    { label: 'a quiet day with nothing marked', observation: { ...base, digs: [], loose: [], mushrooms: [], trees: [], sites: [], stations: [], beds: [] } },
    { label: 'a working day', observation: work },
    { label: 'an exhausted dwarf with no bed', observation: { ...work, rest: 9.5, beds: [] } },
  ]
}

/** Problems with a job returned in a rehearsal scene, or null. */
export function acceptJob(job, scene) {
  const o = scene.observation
  if (!job || typeof job !== 'object' || typeof job.do !== 'string')
    return 'the routine returned no job. Return a job made by a ctx method from every path, such as return ctx.idle().'
  if (!VERBS.includes(job.do)) return `the routine returned "${job.do}", which is not a job.`
  const lists = { dig: o.digs, haul: o.loose, harvest: o.mushrooms, chop: o.trees, build: o.sites, craft: o.stations, fight: o.threats, sleep: o.beds }
  if (job.id !== undefined && lists[job.do] && !lists[job.do].some((x) => x.id === job.id))
    return `ctx.${job.do} was given something that is not in its list.`
  if (job.do === 'build' && !o.sites.find((x) => x.id === job.id)?.ready) return 'the routine tried to build a site whose materials are not in stock. Check site.ready.'
  if (job.do === 'craft' && !o.stations.find((x) => x.id === job.id)?.canMake.length) return 'the routine tried to craft at a station that can make nothing. Check station.canMake.'
  if (scene.starving && !['eat', 'fight', 'flee'].includes(job.do))
    return `hunger is 9.6 and the stockpile holds meals, but the routine chose "${job.do}". Eat before hunger reaches 10.`
  return null
}

/**
 * The exact check of a dwarf's habits: problems as sentences, none when they pass. `before` is the habits
 * they replace; `change` requires different habits (a rewrite for a trait or an order must change them).
 */
export async function check(habits, { before = '', change = false } = {}) {
  if (typeof habits !== 'string') return ['habits must be TypeScript statements as a string.']
  if (change && habits.trim() === (before ?? '').trim())
    return [before?.trim() ? 'The habits are unchanged. Change them so they carry out the request.' : 'The habits are empty. Write at least one rule.']
  if (/^\s*(async\s+)?function\b/.test(habits)) return ['Write habits as statements only, with no function header.']
  const code = compose(habits)
  const typed = typecheck(code, contract, { result: 'Job' })
  if (typed.length) return typed
  return rehearse(code, scenes(), { install, accept: acceptJob })
}

export const seedOf = (s, d) => (s.t * 31 + Math.floor(hash(d.id.charCodeAt(1)) * 1e6)) | 0
