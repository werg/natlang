// A dwarf's routine: the helpers installed in the sandbox, the founders' starting routine, the manual given
// to the model that writes routines, and the exact check of a draft (type check plus rehearsal).
import { readFileSync } from 'node:fs'
import { createActor } from '../routines/sandbox.mjs'
import { typecheck } from '../routines/typecheck.mjs'
import { fresh, observe, VERBS } from './world.mjs'

export const contract = readFileSync(new URL('./dwarf.d.ts', import.meta.url), 'utf8')

// Installed inside the dwarf's program: ctx is a live view of the hold (every read sees the present) and its
// job methods start a job at once, resolving with { ok, reason } when the job ends.
export function view(me) {
  let seen = null,
    cache = null
  const now = () => {
    const v = me.__tick()
    if (v !== seen) ((cache = me.__scene()), (seen = v))
    return cache
  }
  me.state = me.__state() ?? {}
  const ctx = {}
  for (const k of Object.keys(now())) if (k !== 'state') Object.defineProperty(ctx, k, { get: () => now()[k], enumerable: true })
  Object.defineProperty(ctx, 'state', { get: () => me.state, set: (v) => (me.state = v), enumerable: true })
  const pick = (x, verb, list) => {
    if (x && typeof x === 'object' && typeof x.id === 'string') return x.id
    throw Error(`ctx.${verb} needs one entry of ctx.${list}, such as ctx.${list}[0]. Check that ctx.${list}.length > 0 first.`)
  }
  ctx.dig = (spot) => me.job({ do: 'dig', id: pick(spot, 'dig', 'digs') })
  ctx.haul = (it) => me.job({ do: 'haul', id: pick(it, 'haul', 'loose') })
  ctx.harvest = (spot) => me.job({ do: 'harvest', id: pick(spot, 'harvest', 'mushrooms') })
  ctx.chop = (tree) => me.job({ do: 'chop', id: pick(tree, 'chop', 'trees') })
  ctx.build = (site) => me.job({ do: 'build', id: pick(site, 'build', 'sites') })
  ctx.craft = (station, recipe) => me.job({ do: 'craft', id: pick(station, 'craft', 'stations'), ...(recipe ? { recipe } : {}) })
  ctx.brew = (tavern) => me.job({ do: 'craft', id: pick(tavern, 'craft', 'stations'), recipe: 'ale' })
  ctx.enchant = (enchanter) => me.job({ do: 'craft', id: pick(enchanter, 'craft', 'stations'), recipe: 'runegear' })
  ctx.eat = () => me.job({ do: 'eat' })
  ctx.sleep = (bed) => me.job({ do: 'sleep', ...(bed ? { id: pick(bed, 'sleep', 'beds') } : {}) })
  ctx.fight = (threat) => me.job({ do: 'fight', id: pick(threat, 'fight', 'threats') })
  ctx.flee = () => me.job({ do: 'flee' })
  ctx.wander = () => me.job({ do: 'wander' })
  ctx.idle = (ticks = 8) => me.job({ do: 'idle', ticks })
  ctx.say = (text) => {
    me.say(String(text).slice(0, 80))
  }
  ctx.rally = (msg) => {
    me.rally(String(msg).slice(0, 80))
  }
  ctx.decide = (key, question, options, evidence) => {
    if (typeof key !== 'string' || typeof question !== 'string')
      throw Error('Call ctx.decide(key, question, options, evidence) with a string key and question.')
    if (!Array.isArray(options) || options.length < 2 || !options.every((o) => typeof o === 'string' && o.trim()))
      throw Error('Give ctx.decide at least two options, each a non-empty string.')
    return me.decide(key, question, options, evidence ?? null)
  }
  ctx.locks = {
    acquire(key, ttlTicks = 40) {
      if (typeof key !== 'string' || !key.trim()) throw Error('Call ctx.locks.acquire(key, ttlTicks) with a non-empty string key.')
      return Boolean(me.lockAcquire(key, ttlTicks))
    },
    heldBy(key) {
      if (typeof key !== 'string' || !key.trim()) throw Error('Call ctx.locks.heldBy(key) with a non-empty string key.')
      return me.lockHeldBy(key)
    },
    release(key) {
      if (typeof key !== 'string' || !key.trim()) throw Error('Call ctx.locks.release(key) with a non-empty string key.')
      return Boolean(me.lockRelease(key))
    },
  }
  ctx.logistics = {
    bottleneck() {
      return me.logisticsBottleneck()
    },
    all() {
      return me.logisticsAll()
    },
  }
  ctx.flow = {
    distance(x, y) {
      if (typeof x !== 'number' || typeof y !== 'number') throw Error('Call ctx.flow.distance(x, y) with numeric tile coordinates.')
      return me.flowDistance(x, y)
    },
    nearestByKind(kind) {
      if (typeof kind !== 'string' || !kind.trim()) throw Error('Call ctx.flow.nearestByKind(kind) with a non-empty string kind.')
      return me.flowNearest(kind)
    },
    instability(x, y) {
      if (x !== undefined && typeof x !== 'number') throw Error('Call ctx.flow.instability() or ctx.flow.instability(x, y) with numeric coordinates.')
      if (y !== undefined && typeof y !== 'number') throw Error('Call ctx.flow.instability() or ctx.flow.instability(x, y) with numeric coordinates.')
      return me.flowInstability(x ?? null, y ?? null)
    },
  }
  ctx.board = {
    post(channel, payload) {
      if (typeof channel !== 'string' || !channel.trim()) throw Error('Call ctx.board.post(channel, payload) with a non-empty channel string.')
      return me.boardPost(channel, payload ?? {})
    },
    read(channel) {
      if (typeof channel !== 'string' || !channel.trim()) throw Error('Call ctx.board.read(channel) with a non-empty channel string.')
      return me.boardRead(channel)
    },
  }
  return ctx
}

/** A dwarf's whole program: the live view, and the routine as the listener for being free. */
export const program = (code) => `const __view = ${view.toString()};
const dwarf = __view(me);
async function __routine(ctx) {
${code}
}
me.on('free', () => __routine(dwarf).then(() => me.__done(true, me.state), (e) => { me.__done(false, me.state); throw e }))`

/** Host methods of a dwarf's program; job and decide resolve later. */
export const METHODS = {
  __scene: 'sync',
  __tick: 'sync',
  __state: 'sync',
  __done: 'sync',
  say: 'sync',
  rally: 'sync',
  lockAcquire: 'sync',
  lockHeldBy: 'sync',
  lockRelease: 'sync',
  logisticsBottleneck: 'sync',
  logisticsAll: 'sync',
  flowDistance: 'sync',
  flowNearest: 'sync',
  flowInstability: 'sync',
  boardPost: 'sync',
  boardRead: 'sync',
  job: 'async',
  decide: 'async',
}

export const founders = `if (ctx.threats.length && ctx.threats[0].distance <= 6) {
  if (ctx.health > 4) { ctx.say('To me!'); return ctx.fight(ctx.threats[0]) }
  return ctx.flee()
}
if (ctx.hunger >= 7 && ctx.stock.meal + ctx.stock.ale + ctx.stock.mushroom > 0) return ctx.eat()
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

export const manual = `A dwarf's routine is TypeScript that runs each time the dwarf is free and starts a job.
A job method such as ctx.dig(spot) starts the job at once and resolves with { ok, reason } when the job ends;
the routine runs again once it has returned and the dwarf is free. ctx always shows the hold as it is now.
It is the dwarf's HABITS followed by the founders' routine below. Habits are a few statements that run first:
rules of the form if (condition) return ctx.job(...). When no habit returns, the founders' routine decides.
A habit may also await one job and then start another: await ctx.haul(ctx.loose[0]); return ctx.eat().
Check that a list is not empty before taking an entry, and use only the fields and methods of the contract.
Keep private notes in ctx.state. Use await ctx.decide(key, question, options) only for a choice that needs judgment.
Call ctx.say(line) to say a line aloud when it is worth saying, in at most six words.
Call ctx.rally(msg) to broadcast a hold-wide signal visible to all dwarves in ctx.signals (e.g. calling for help or requesting supplies).
Ancient relics lie in deep crystal pockets; hauling a loose relic to the Great Hall awards +60 wealth.
Braziers light tunnels and boost speed/mood nearby; Runic Ballistas automatically shoot enemies and can be reloaded via ctx.craft(ballista, 'bolt').
A Tavern brews Mushroom Ale via ctx.brew(tavern) (or ctx.craft(tavern, 'ale')), boosting mood, speed and dwarf friendships in ctx.bonds.
A Rune Enchanter forges Masterwork Runic Gear via ctx.enchant(enchanter) (or ctx.craft(enchanter, 'runegear')) from 1 ingot + 1 gem (+55 wealth, buffs fighting & mining).
ctx.bonds lists your friendships and rivalries with other dwarves; ctx.merchant shows a visiting caravan if present; ctx.dilemma shows any active hold dilemma.
Spatial Concurrency & Supply-Chain Coding API:
- ctx.locks.acquire(key, ttlTicks) & ctx.locks.heldBy(key) & ctx.locks.release(key): distributed spatial/station mutexes so dwarves coordinate work-stealing without colliding on the same ore vein, loose item, or workshop.
- ctx.logistics.bottleneck() & ctx.logistics.all(): real-time supply-chain analyzer returning { recipe, station, missingInput, projectedWealthPerTick, stationQueueDepth, stationBuilt, starvationRate }.
- ctx.flow.distance(x, y) & ctx.flow.nearestByKind(kind) & ctx.flow.instability(x?, y?): exact weighted tunnel path costs (flooded aquifer tiles cost 3×, returns -1 if blocked by rock), plus roof stress & flood hazard telemetry ({ local, max, worst, unstableTiles, floodedTiles }). Digging wide chambers without Support Pillars ('pillar' sites) raises roof instability toward localized cave-ins; building ready 'pillar' sites stabilizes roofs and drains nearby flooded tiles!
- ctx.board.post(channel, payload) & ctx.board.read(channel): structured Hold Blackboard for producer/consumer pipelines (e.g. miner posts 'ore-drops', hauler claims & hauls, smith locks 'forge:id').
A dwarf whose hunger reaches 10 starves.

Habits of other dwarves, to show the form:
// reinforce unstable cavern roofs with Support Pillars before cave-ins strike
const risk = ctx.flow.instability()
const pillar = risk.max >= 0.45 && ctx.sites.find(s => s.kind === 'pillar' && s.ready && ctx.locks.acquire('build:' + s.id, 30))
if (pillar) { ctx.board.post('hazards', { pillar: pillar.id, stress: risk.max }); return ctx.build(pillar) }
// deadlock-free mutex lock & blackboard handoff for mining + hauling
const spot = ctx.digs.find(d => ctx.locks.acquire('dig:' + d.id, 30))
if (spot) { ctx.board.post('ore-drops', { x: spot.x, y: spot.y, id: spot.id }); return ctx.dig(spot) }
// supply-chain bottleneck breaker using ctx.logistics.bottleneck() + ctx.locks
const bn = ctx.logistics.bottleneck()
if (bn.missingInput === 'wood' && ctx.trees.length && ctx.locks.acquire('chop:' + ctx.trees[0].id, 30)) return ctx.chop(ctx.trees[0])
// a dwarf who fears the dark
if (ctx.night && ctx.rest >= 4) return ctx.sleep(ctx.beds[0])
// a dwarf who cuts gems into jewels first
const mason = ctx.stations.find(s => s.kind === 'mason' && s.canMake.includes('jewel'))
if (mason) return ctx.craft(mason, 'jewel')
// a brewmaster who keeps mushroom ale flowing at the tavern
const tavern = ctx.stations.find(s => s.kind === 'tavern' && s.canMake.includes('ale'))
if (tavern && ctx.stock.ale < 4) return ctx.brew(tavern)
// a runesmith who enchants masterwork runic gear
const enchanter = ctx.stations.find(s => s.kind === 'enchanter' && s.canMake.includes('runegear'))
if (enchanter) return ctx.enchant(enchanter)
// a dwarf who hauls ancient relics immediately
const relic = ctx.loose.find(i => i.kind === 'relic')
if (relic) { ctx.rally('Found a relic!'); return ctx.haul(relic) }
// a dwarf who hoards wood
if (ctx.stock.wood < 3 && ctx.trees.length) { ctx.say('Need timber.'); return ctx.chop(ctx.trees[0]) }
// a dwarf who keeps count of the gems they find
if (ctx.digs.length) { ctx.state.digs = (ctx.state.digs ?? 0) + 1; return ctx.dig(ctx.digs[0]) }
// a dwarf who weighs a fight
if (ctx.threats.length && ctx.threats[0].distance <= 8) {
  const choice = await ctx.decide('crawler', 'A threat is near. Fight or run?', ['fight', 'run'], ctx.threats[0])
  return choice === 'fight' ? ctx.fight(ctx.threats[0]) : ctx.flee()
}

The founders' routine, which runs after the habits (habits hold only what this dwarf does differently):
${founders}

The contract:
${contract}`

// Rehearsal scenes are invented holds built from a fresh world, changed to test one situation each.
function baseRehearsalContext() {
  const s = fresh(3)
  const d = s.dwarves[0]
  const base = observe(s, d)
  const spot = (id, x, y, distance) => ({ id, x, y, distance })
  const work = {
    ...base,
    hunger: 2,
    rest: 1,
    health: 10,
    digs: [spot('t1290', 26, 23, 2), spot('t1291', 27, 23, 3)],
    loose: [{ ...spot('i90', 30, 27, 3), kind: 'stone' }],
    sites: [{ ...spot('s91', 31, 26, 4), kind: 'bed', ready: true }],
    stations: [{ ...spot('s92', 33, 25, 6), kind: 'kitchen', canMake: ['meal'] }],
  }
  return { base, work, spot }
}

function scenes() {
  const { base, work, spot } = baseRehearsalContext()
  return [
    { label: 'Starving with meals', observation: { ...base, hunger: 9.6, stock: { ...base.stock, meal: 3 } }, starving: true },
    { label: 'Night crawler nearby', observation: { ...work, night: true, hour: 23, threats: [{ ...spot('c93', 28, 27, 2), health: 6, kind: 'crawler' }] } },
    { label: 'Quiet day', observation: { ...base, digs: [], loose: [], mushrooms: [], trees: [], sites: [], stations: [], beds: [] } },
    { label: 'Working day', observation: work },
    { label: 'Exhausted, no bed', observation: { ...work, rest: 9.5, beds: [] } },
  ]
}

/**
 * Dynamically build an order-verified behavioral rehearsal scenario for an overseer order.
 * Ensures rewritten habits actually obey the order rather than copying unrelated rules.
 */
export function buildOrderScenarios(orderText) {
  const raw = String(orderText ?? '').trim()
  if (!raw) return []
  const { base, spot } = baseRehearsalContext()
  const fullWork = {
    ...base,
    hunger: 2,
    rest: 1.5,
    health: 10,
    night: false,
    hour: 11,
    stock: { stone: 4, ore: 3, gem: 2, wood: 4, mushroom: 3, meal: 1, ale: 0, ingot: 1, block: 0, jewel: 0, runegear: 0, relic: 0 },
    priorities: ['dig', 'haul', 'harvest', 'craft', 'build', 'chop'],
    digs: [spot('t1290', 26, 23, 2), spot('t1291', 27, 23, 3)],
    loose: [
      { ...spot('i90', 30, 27, 2), kind: 'stone' },
      { ...spot('i91', 32, 24, 5), kind: 'relic' },
    ],
    mushrooms: [spot('t1420', 18, 27, 4)],
    trees: [spot('t1980', 28, 35, 6)],
    sites: [
      { ...spot('s80', 31, 26, 3), kind: 'bed', ready: true },
      { ...spot('s81', 32, 26, 4), kind: 'kitchen', ready: true },
      { ...spot('s82', 33, 26, 4), kind: 'forge', ready: true },
      { ...spot('s83', 34, 26, 5), kind: 'mason', ready: true },
      { ...spot('s84', 29, 25, 3), kind: 'brazier', ready: true },
      { ...spot('s85', 28, 24, 3), kind: 'ballista', ready: true },
      { ...spot('s86', 27, 26, 3), kind: 'tavern', ready: true },
      { ...spot('s87', 30, 25, 4), kind: 'enchanter', ready: true },
      { ...spot('s88', 29, 24, 3), kind: 'pillar', ready: true },
    ],
    stations: [
      { ...spot('s92', 33, 25, 5), kind: 'kitchen', canMake: ['meal'] },
      { ...spot('s93', 31, 25, 4), kind: 'forge', canMake: ['ingot'] },
      { ...spot('s94', 32, 25, 5), kind: 'mason', canMake: ['block', 'jewel'] },
      { ...spot('s95', 28, 24, 4), kind: 'ballista', canMake: ['bolt'], ammo: 1 },
      { ...spot('s97', 27, 26, 4), kind: 'tavern', canMake: ['ale'] },
      { ...spot('s98', 30, 25, 4), kind: 'enchanter', canMake: ['runegear'] },
    ],
    beds: [spot('s96', 25, 25, 3)],
    threats: [],
    signals: [],
  }

  // 1. Cut gems into jewels
  if (/\b(jewel|jewels)\b|\bcut\s+(every\s+|all\s+|any\s+)?gems?\b/i.test(raw)) {
    return [{
      label: 'Order: cut gems into jewels',
      isOrder: true,
      observation: fullWork,
      expect(job) {
        if (job.do !== 'craft' || job.id !== 's94')
          return `the order asks to cut gems into jewels, but the habits chose "${job.do}" instead of crafting at the mason's bench (s94). Find the mason station with canMake.includes('jewel') and return ctx.craft(mason, 'jewel').`
        if (job.recipe !== 'jewel')
          return `the order asks to cut jewels, so pass 'jewel' as the recipe: ctx.craft(mason, 'jewel'). Without it, the mason dresses stone blocks first.`
        return null
      },
    }]
  }

  // 2. Smelt ore / forge ingots
  if ((/\b(ingot|ingots|smelt|smelting)\b/i.test(raw) || /\b(prioritize|work|use|run)\b.*\bforge\b/i.test(raw)) && !/\bbuild\b.*\bforge\b/i.test(raw)) {
    return [{
      label: 'Order: smelt ore into ingots',
      isOrder: true,
      observation: fullWork,
      expect(job) {
        if (job.do !== 'craft' || job.id !== 's93' || (job.recipe && job.recipe !== 'ingot'))
          return `the order asks to smelt ingots at the forge, but the habits chose "${job.do}". Find the forge station with canMake.includes('ingot') and return ctx.craft(forge, 'ingot').`
        return null
      },
    }]
  }

  // 3. Dress stone blocks
  if (/\b(block|blocks)\b|\bdress\s+stone\b/i.test(raw)) {
    return [{
      label: 'Order: dress stone blocks',
      isOrder: true,
      observation: fullWork,
      expect(job) {
        if (job.do !== 'craft' || job.id !== 's94' || (job.recipe && job.recipe !== 'block'))
          return `the order asks to dress stone blocks at the mason's bench, but the habits chose "${job.do}". Return ctx.craft(mason, 'block') when mason.canMake.includes('block').`
        return null
      },
    }]
  }

  // 4. Reload / load ballista turret
  if (/\b(load|reload|ammo|bolt|bolts)\b.*\b(ballista|turret)\b|\b(ballista|turret)\b.*\b(load|reload|ammo|bolt|bolts)\b/i.test(raw)) {
    return [{
      label: 'Order: load runic ballista',
      isOrder: true,
      observation: fullWork,
      expect(job) {
        if (job.do !== 'craft' || job.id !== 's95')
          return `the order asks to load the ballista turret, but the habits chose "${job.do}". Find a ballista station with canMake.includes('bolt') and return ctx.craft(ballista, 'bolt').`
        return null
      },
    }]
  }

  // 4b. Brew mushroom ale at the tavern
  if ((/\b(ale|brew|brewing|brewery)\b/i.test(raw) || /\b(work|tend|run)\b.*\btavern\b/i.test(raw)) && !/\bbuild\b.*\btavern\b/i.test(raw)) {
    return [{
      label: 'Order: brew mushroom ale',
      isOrder: true,
      observation: fullWork,
      expect(job) {
        if (job.do !== 'craft' || job.id !== 's97' || (job.recipe && job.recipe !== 'ale'))
          return `the order asks to brew mushroom ale at the tavern, but the habits chose "${job.do}". Find the tavern with canMake.includes('ale') and return ctx.brew(tavern).`
        return null
      },
    }]
  }

  // 4c. Enchant runic gear at the rune enchanter
  if ((/\b(enchant|enchanting|runegear|runic\s+gear|masterwork)\b/i.test(raw) || /\b(work|use|run)\b.*\benchanter\b/i.test(raw)) && !/\bbuild\b.*\benchanter\b/i.test(raw)) {
    return [{
      label: 'Order: enchant runic gear',
      isOrder: true,
      observation: fullWork,
      expect(job) {
        if (job.do !== 'craft' || job.id !== 's98' || (job.recipe && job.recipe !== 'runegear'))
          return `the order asks to enchant runic gear at the enchanter, but the habits chose "${job.do}". Find the enchanter with canMake.includes('runegear') and return ctx.enchant(enchanter).`
        return null
      },
    }]
  }

  // 5. Keep meals stocked / cook / larder
  if ((/\b(meal|meals|cook|cooking|larder)\b/i.test(raw) || /\bkeep\b.*\bfood\b/i.test(raw)) && !/\bbuild\b.*\bkitchen\b/i.test(raw)) {
    return [{
      label: 'Order: cook meals for the larder',
      isOrder: true,
      observation: { ...fullWork, stock: { ...fullWork.stock, meal: 1, mushroom: 3, wood: 4 } },
      expect(job) {
        if (job.do === 'craft' && job.id === 's92') return null
        if (/\bmushroom|harvest\b/i.test(raw) && job.do === 'harvest') return null
        return `the order asks to keep meals stocked (1 meal, 3 mushrooms, kitchen ready), but the habits chose "${job.do}". Find the kitchen with canMake.includes('meal') and return ctx.craft(kitchen, 'meal').`
      },
    }]
  }

  // 6. Harvest / pick mushrooms
  if (/\b(mushroom|mushrooms|harvest|forage)\b/i.test(raw)) {
    return [{
      label: 'Order: harvest mushrooms',
      isOrder: true,
      observation: { ...fullWork, stock: { ...fullWork.stock, mushroom: 0 } },
      expect(job) {
        if (job.do !== 'harvest')
          return `the order asks to harvest mushrooms, but the habits chose "${job.do}". Check ctx.mushrooms.length and return ctx.harvest(ctx.mushrooms[0]).`
        return null
      },
    }]
  }

  // 7. Chop wood / timber / trees
  if (/\b(chop|wood|timber|tree|trees|lumber)\b/i.test(raw) && !/\bbuild\b/i.test(raw)) {
    return [{
      label: 'Order: chop wood',
      isOrder: true,
      observation: { ...fullWork, stock: { ...fullWork.stock, wood: 1 } },
      expect(job) {
        if (job.do !== 'chop')
          return `the order asks to chop wood (stock.wood is 1, trees available), but the habits chose "${job.do}". Return ctx.chop(ctx.trees[0]) when ctx.trees.length > 0.`
        return null
      },
    }]
  }

  // 8. Haul relics or haul loose items
  if (/\b(haul|loose|tidy|clean|relic|relics)\b/i.test(raw)) {
    const wantsRelic = /\brelic|relics\b/i.test(raw)
    return [{
      label: wantsRelic ? 'Order: haul ancient relics' : 'Order: haul loose goods',
      isOrder: true,
      observation: fullWork,
      expect(job) {
        if (job.do !== 'haul')
          return `the order asks to haul ${wantsRelic ? 'ancient relics' : 'loose goods'}, but the habits chose "${job.do}". Return ctx.haul(...).`
        if (wantsRelic && job.id !== 'i91')
          return `the order asks to prioritize ancient relics, but the habits hauled stone instead of the relic (i91). Use ctx.loose.find(i => i.kind === 'relic').`
        return null
      },
    }]
  }

  // 9. Build sites / pillars / braziers / ballistas / taverns / enchanters / workshops / beds
  if (/\b(build|construct|raise|erect|reinforce|shore\s+up|support)\b/i.test(raw) || /\b(pillar|pillars|cave-in|cave\s+in|instability|roof\s+stress)\b/i.test(raw)) {
    const kindMatch = raw.match(/\b(brazier|ballista|tavern|enchanter|pillar|bed|kitchen|forge|mason)\b/i)
    const wantKind = kindMatch ? kindMatch[1].toLowerCase() : /\b(cave-in|cave\s+in|instability|roof|reinforce|shore\s+up|support)\b/i.test(raw) ? 'pillar' : null
    const targetSite = wantKind ? fullWork.sites.find((s) => s.kind === wantKind) : null
    return [{
      label: wantKind ? `Order: build ${wantKind}` : 'Order: build ready sites',
      isOrder: true,
      observation: fullWork,
      instability: wantKind === 'pillar' ? { local: 0.72, max: 0.84, worst: { x: 29, y: 24, stress: 0.84, distance: 3 }, unstableTiles: 6, floodedTiles: 0 } : undefined,
      expect(job) {
        if (job.do !== 'build')
          return `the order asks to build ${wantKind ?? 'ready sites'}, but the habits chose "${job.do}". Find a ready site in ctx.sites and return ctx.build(site).`
        if (targetSite && job.id !== targetSite.id)
          return `the order asks to build a ${wantKind}, so match s.kind === '${wantKind}' && s.ready before returning ctx.build(site).`
        return null
      },
    }]
  }

  // 10. Flee / avoid threats
  if (/\b(flee|run away|retreat|avoid)\b.*\b(crawler|stalker|skitterer|threat|enemy|danger|fight)\b/i.test(raw)) {
    return [{
      label: 'Order: flee from threats',
      isOrder: true,
      observation: { ...fullWork, night: true, hour: 22, threats: [{ ...spot('c99', 28, 22, 5), health: 6, kind: 'crawler' }] },
      expect(job) {
        if (job.do !== 'flee')
          return `the order asks to flee from threats, but the habits chose "${job.do}" with a crawler 5 tiles away. Return ctx.flee() when ctx.threats.length > 0.`
        return null
      },
    }]
  }

  // 11. Rally / signal on danger
  if (/\b(rally|signal|sound.*alarm|call.*help)\b/i.test(raw)) {
    return [{
      label: 'Order: rally the hold on danger',
      isOrder: true,
      observation: { ...fullWork, night: true, hour: 22, threats: [{ ...spot('c99', 28, 20, 7), health: 6, kind: 'crawler' }] },
      expect(_job, state) {
        if (!state.rallies.length)
          return `the order asks to rally/signal the hold when danger appears, but ctx.rally(...) was never called.`
        return null
      },
    }]
  }

  // 12. Guard / fight / defend the breach
  if (/\b(guard|defend|fight|slay|kill|hunt|breach|patrol)\b/i.test(raw)) {
    return [{
      label: 'Order: guard & fight threats',
      isOrder: true,
      observation: {
        ...fullWork,
        night: true,
        hour: 22,
        threats: [{ ...spot('c99', 28, 18, 8), health: 6, kind: 'crawler' }],
      },
      expect(job) {
        if (job.do !== 'fight')
          return `the order asks to guard/defend against threats (a crawler is 8 tiles away), but the habits chose "${job.do}". Check ctx.threats.length and return ctx.fight(ctx.threats[0]).`
        return null
      },
    }]
  }

  // 13. Dig / mine / excavate
  if (/\b(dig|mine|mining|excavate|tunnel)\b/i.test(raw)) {
    return [{
      label: 'Order: prioritize digging',
      isOrder: true,
      observation: { ...fullWork, priorities: ['haul', 'craft', 'build', 'harvest', 'chop', 'dig'] },
      expect(job) {
        if (job.do !== 'dig')
          return `the order asks to prioritize digging, but the habits chose "${job.do}". Check ctx.digs.length and return ctx.dig(ctx.digs[0]).`
        return null
      },
    }]
  }

  // 14. Sleep / rest
  if (/\b(sleep|nap|rest)\b/i.test(raw)) {
    const atNight = /\bnight|dark\b/i.test(raw)
    const inMorning = /\bmorning\b/i.test(raw)
    return [{
      label: 'Order: rest as ordered',
      isOrder: true,
      observation: { ...fullWork, night: atNight, hour: atNight ? 22 : inMorning ? 8 : 13, rest: 5 },
      expect(job) {
        if (job.do !== 'sleep')
          return `the order asks to sleep/rest, but the habits chose "${job.do}". Return ctx.sleep(ctx.beds[0]).`
        return null
      },
    }]
  }

  return []
}

/** Problems with a job returned in a rehearsal scene, or null. */
export function acceptJob(job, scene, state = { rallies: [] }) {
  const o = scene.observation
  if (!job || typeof job !== 'object' || typeof job.do !== 'string')
    return 'the routine ended without starting a job. Start one on every path, such as return ctx.idle().'
  if (!VERBS.includes(job.do)) return `the routine returned "${job.do}", which is not a job.`
  const lists = { dig: o.digs, haul: o.loose, harvest: o.mushrooms, chop: o.trees, build: o.sites, craft: o.stations, fight: o.threats, sleep: o.beds }
  if (job.id !== undefined && lists[job.do] && !lists[job.do].some((x) => x.id === job.id))
    return `ctx.${job.do} was given something that is not in its list.`
  if (job.do === 'build' && !o.sites.find((x) => x.id === job.id)?.ready) return 'the routine tried to build a site whose materials are not in stock. Check site.ready.'
  if (job.do === 'craft') {
    const st = o.stations.find((x) => x.id === job.id)
    if (!st?.canMake.length) return 'the routine tried to craft at a station that can make nothing. Check station.canMake.'
    if (job.recipe && !st.canMake.includes(job.recipe))
      return `the routine tried to craft "${job.recipe}", which is not in station.canMake.`
  }
  if (job.do === 'eat' && !o.stock.meal && !o.stock.ale && !o.stock.mushroom)
    return 'the routine tried to eat when there is no meal, ale or mushroom in stock.'
  if (scene.starving && !['eat', 'fight', 'flee'].includes(job.do))
    return `hunger is 9.6 and the stockpile holds meals, but the routine chose "${job.do}". Eat before hunger reaches 10.`
  if (typeof scene.expect === 'function') {
    const behErr = scene.expect(job, state)
    if (behErr) return behErr
  }
  return null
}

/**
 * Full verification of a dwarf's habits: type-check + 5 invariant rehearsals + dynamic order rehearsal.
 * Returns `{ ok, problems, results, orderVerified }` for both `semanticRepair` and the live Code Forge UI.
 */
export async function verifyHabits(habits, { before = '', change = false, order = null } = {}) {
  if (typeof habits !== 'string') {
    const problems = ['habits must be TypeScript statements as a string.']
    return { ok: false, problems, results: [], orderVerified: false }
  }
  if (change && habits.trim() === (before ?? '').trim()) {
    const problems = [before?.trim() ? 'The habits are unchanged. Change them so they carry out the request.' : 'The habits are empty. Write at least one rule.']
    return { ok: false, problems, results: [], orderVerified: false }
  }
  if (/^\s*(async\s+)?function\b/.test(habits)) {
    const problems = ['Write habits as statements only, with no function header.']
    return { ok: false, problems, results: [], orderVerified: false }
  }
  const code = compose(habits)
  const typed = typecheck(code, contract, { result: 'Done | void' })
  if (typed.length) return { ok: false, problems: typed, results: [], orderVerified: false }
  const orderList = buildOrderScenarios(order)
  const list = [...scenes(), ...orderList]
  const { problems, results } = await rehearseDetailed(code, list)
  const orderResults = results.filter((r) => r.isOrder)
  const orderVerified = orderResults.length > 0 && orderResults.every((r) => r.ok)
  return { ok: problems.length === 0, problems, results, orderVerified }
}

/**
 * The exact check of a dwarf's habits: problems as sentences, none when they pass. `before` is the habits
 * they replace; `change` requires different habits (a rewrite for a trait or an order must change them).
 */
export async function check(habits, { before = '', change = false, order = null } = {}) {
  const res = await verifyHabits(habits, { before, change, order })
  return res.problems
}

/**
 * Run a routine once in each rehearsal scene and return `{ problems, results }`.
 */
export async function rehearseDetailed(code, list = scenes()) {
  const problems = []
  const results = []
  for (const scene of list) {
    let id = 0,
      job = null,
      ended = false,
      failure = null
    const asked = []
    const rallies = []
    const boardPosts = []
    const lockMap = new Map(Object.entries(scene.locks ?? {}))
    const boardMap = new Map(Object.entries(scene.board ?? {}).map(([k, v]) => [k, [...v]]))
    const obs = scene.observation
    const rehearsalBottlenecks = () => {
      if (Array.isArray(scene.bottlenecks)) return scene.bottlenecks
      const st = obs.stock ?? {}
      const hasStation = (k) => (obs.stations ?? []).some((x) => x.kind === k)
      const listOut = [
        { recipe: 'runegear', station: 'enchanter', missingInput: (st.ingot ?? 0) < 1 ? 'ingot' : (st.gem ?? 0) < 1 ? 'gem' : null, projectedWealthPerTick: 2.15, stationQueueDepth: 0, stationBuilt: hasStation('enchanter'), starvationRate: ((st.ingot ?? 0) < 1 ? 0.5 : 0) + ((st.gem ?? 0) < 1 ? 0.5 : 0) },
        { recipe: 'jewel', station: 'mason', missingInput: (st.gem ?? 0) < 1 ? 'gem' : null, projectedWealthPerTick: 1.88, stationQueueDepth: 0, stationBuilt: hasStation('mason'), starvationRate: (st.gem ?? 0) < 1 ? 1 : 0 },
        { recipe: 'ingot', station: 'forge', missingInput: (st.ore ?? 0) < 1 ? 'ore' : (st.wood ?? 0) < 1 ? 'wood' : null, projectedWealthPerTick: 0.75, stationQueueDepth: 0, stationBuilt: hasStation('forge'), starvationRate: ((st.ore ?? 0) < 1 ? 0.5 : 0) + ((st.wood ?? 0) < 1 ? 0.5 : 0) },
        { recipe: 'ale', station: 'tavern', missingInput: (st.mushroom ?? 0) < 2 ? 'mushroom' : null, projectedWealthPerTick: 0.75, stationQueueDepth: 0, stationBuilt: hasStation('tavern'), starvationRate: (st.mushroom ?? 0) < 2 ? 1 : 0 },
        { recipe: 'meal', station: 'kitchen', missingInput: (st.mushroom ?? 0) < 1 ? 'mushroom' : (st.wood ?? 0) < 1 ? 'wood' : null, projectedWealthPerTick: 0.25, stationQueueDepth: 0, stationBuilt: hasStation('kitchen'), starvationRate: ((st.mushroom ?? 0) < 1 ? 0.5 : 0) + ((st.wood ?? 0) < 1 ? 0.5 : 0) },
        { recipe: 'block', station: 'mason', missingInput: (st.stone ?? 0) < 1 ? 'stone' : null, projectedWealthPerTick: 0.25, stationQueueDepth: 0, stationBuilt: hasStation('mason'), starvationRate: (st.stone ?? 0) < 1 ? 1 : 0 },
        { recipe: 'bolt', station: 'ballista', missingInput: (st.wood ?? 0) < 1 ? 'wood' : null, projectedWealthPerTick: 0.6, stationQueueDepth: 0, stationBuilt: hasStation('ballista'), starvationRate: (st.wood ?? 0) < 1 ? 1 : 0 },
      ]
      listOut.sort((a, b) => Number(b.stationBuilt) - Number(a.stationBuilt) || Number(Boolean(b.missingInput)) - Number(Boolean(a.missingInput)) || b.projectedWealthPerTick - a.projectedWealthPerTick)
      return listOut
    }
    const rehearsalFlowDistance = (x, y) => {
      if (!Number.isFinite(x) || !Number.isFinite(y) || x <= 0 || y <= 0 || x >= 55 || y >= 40) return -1
      for (const arr of [obs.digs, obs.loose, obs.mushrooms, obs.trees, obs.sites, obs.stations, obs.beds, obs.threats]) {
        const hit = (arr ?? []).find((e) => e.x === Math.round(x) && e.y === Math.round(y))
        if (hit && typeof hit.distance === 'number') return hit.distance
      }
      return Math.abs(Math.round(x) - (obs.x ?? 28)) + Math.abs(Math.round(y) - (obs.y ?? 26))
    }
    const rehearsalFlowNearest = (kind) => {
      const k = String(kind ?? '').trim().toLowerCase()
      if (!k) return null
      if (k === 'stockpile') return { id: 'stockpile', kind: 'stockpile', x: 25, y: 28, distance: Math.abs(25 - (obs.x ?? 28)) + Math.abs(28 - (obs.y ?? 26)), source: 'landmark' }
      if (k === 'hall') return { id: 'hall', kind: 'hall', x: 28, y: 26, distance: Math.abs(28 - (obs.x ?? 28)) + Math.abs(26 - (obs.y ?? 26)), source: 'landmark' }
      const st = (obs.stations ?? []).find((s) => s.kind === k)
      if (st) return { id: st.id, kind: st.kind, x: st.x, y: st.y, distance: st.distance, source: 'station' }
      const it = (obs.loose ?? []).find((i) => i.kind === k)
      if (it) return { id: it.id, kind: it.kind, x: it.x, y: it.y, distance: it.distance, source: 'item' }
      if (k === 'mushroom' || k === 'moss') {
        const m = (obs.mushrooms ?? [])[0]
        if (m) return { id: m.id, kind: 'moss', x: m.x, y: m.y, distance: m.distance, source: 'tile' }
      }
      if (k === 'tree') {
        const t = (obs.trees ?? [])[0]
        if (t) return { id: t.id, kind: 'tree', x: t.x, y: t.y, distance: t.distance, source: 'tile' }
      }
      if (['rock', 'copper', 'iron', 'ore', 'gem', 'relic'].includes(k) && (obs.digs ?? []).length) {
        const dg = obs.digs[0]
        return { id: dg.id, kind: k, x: dg.x, y: dg.y, distance: dg.distance, source: 'tile' }
      }
      return null
    }
    let actor
    try {
      actor = await createActor(program(code), {
        methods: METHODS,
        name: 'dwarf',
        seed: 7,
        onError: (message) => (failure ??= message),
        call(method, args) {
          if (method === '__scene') return scene.observation
          if (method === '__tick') return 0
          if (method === '__state') return {}
          if (method === '__done') return void (ended = true)
          if (method === 'say') return null
          if (method === 'rally') return void rallies.push(String(args[0] ?? ''))
          if (method === 'lockAcquire') {
            const key = String(args[0] ?? '').trim()
            if (!key) return false
            const cur = lockMap.get(key)
            if (cur && cur !== obs.name) return false
            lockMap.set(key, obs.name)
            return true
          }
          if (method === 'lockHeldBy') {
            return lockMap.get(String(args[0] ?? '').trim()) ?? null
          }
          if (method === 'lockRelease') {
            const key = String(args[0] ?? '').trim()
            if (lockMap.get(key) === obs.name) {
              lockMap.delete(key)
              return true
            }
            return false
          }
          if (method === 'logisticsBottleneck') return scene.bottleneck ?? rehearsalBottlenecks()[0]
          if (method === 'logisticsAll') return rehearsalBottlenecks()
          if (method === 'flowDistance') return rehearsalFlowDistance(args[0], args[1])
          if (method === 'flowNearest') return rehearsalFlowNearest(args[0])
          if (method === 'flowInstability') {
            return scene.instability ?? { local: 0, max: 0, worst: null, unstableTiles: 0, floodedTiles: 0 }
          }
          if (method === 'boardPost') {
            const ch = String(args[0] ?? '').trim().toLowerCase()
            const entry = { id: 'bb' + (boardPosts.length + 1), channel: ch, from: obs.name, x: obs.x ?? 28, y: obs.y ?? 26, age: 0, payload: args[1] ?? {} }
            const arr = boardMap.get(ch) ?? []
            arr.push(entry)
            boardMap.set(ch, arr)
            boardPosts.push(entry)
            return entry
          }
          if (method === 'boardRead') {
            const ch = String(args[0] ?? '').trim().toLowerCase()
            return boardMap.get(ch) ?? []
          }
          id++
          if (method === 'job') job ??= args[0]
          if (method === 'decide') asked.push({ id, options: args[2] })
          return id
        },
      })
      actor.emit('free', {})
      for (let n = 0; !job && !ended && !failure && asked.length && n < 4; n++) {
        const q = asked.shift()
        actor.settle(q.id, q.options[0])
      }
      let problem = null
      if (failure) problem = `the routine failed: ${failure}`
      else if (!job && !ended) problem = `the routine kept asking questions. Start a job after at most four.`
      else problem = acceptJob(job, scene, { rallies, boardPosts, locks: lockMap })
      if (problem) problems.push(`In "${scene.label}" ${problem}`)
      results.push({
        label: scene.label,
        isOrder: Boolean(scene.isOrder),
        ok: !problem,
        problem,
        chosen: job ? (job.recipe ? `${job.do}(${job.recipe})` : job.do) : null,
      })
    } catch (error) {
      const problem = `the routine failed: ${error.message}`
      problems.push(`In "${scene.label}" ${problem}`)
      results.push({ label: scene.label, isOrder: Boolean(scene.isOrder), ok: false, problem, chosen: null })
    } finally {
      actor?.dispose()
    }
  }
  return { problems, results }
}

/**
 * Run a routine once in each rehearsal scene as a real program and return the problems found, one sentence
 * each. Questions are answered with their first option; the first job the routine starts is judged.
 */
export async function rehearse(code, list = scenes()) {
  return (await rehearseDetailed(code, list)).problems
}
