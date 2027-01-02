// The hold's mind: every model request goes through one scheduler, and every answer is applied between
// ticks. Routines run here when a dwarf is free; their questions, the morning's plan, reviews and
// rewrites, and the overseer's words are typed Natlang functions in hold/.
import { readFileSync } from 'node:fs'
import { loadVirtualNatlang } from '@natlang/node'
import { semanticRepair } from '@natlang/node/std'
import { createScheduler, URGENT, NEAR, STORY, IDLE } from '../routines/scheduler.mjs'
import {
  decided,
  frontierTier as sharedFrontierTier,
  localEnvironment as sharedLocalEnvironment,
  localTier as sharedLocalTier,
  probeTinkerHealth,
} from '../routines/tiers.mjs'
import {
  diffLines,
  createTelemetryBus,
  createCodebaseStore,
  createKnowledgeLedger,
  createLiveCodingLoop,
} from '../routines/harness.mjs'
import { founders, manual, verifyHabits, compose } from './routine.mjs'
import { livesOf } from './dwarves.mjs'
import {
  speak, chronicle, addPopup, item, landmarks, markRect, markTunnel, placeSite, stockOf, wealth,
  dayOf, hourOf, isNight, GOAL, W, H, SURFACE, DAY, bondsOf, getBond, adjustBond, guildRoleOf, nearTavern,
  executeBarter, setDilemma, resolveDilemma,
  activeLocks, locksOfDwarf, analyzeBottleneck, analyzeBottlenecks, boardSnapshot,
  maxRoofStress, unstableTilesSnapshot, floodTilesSnapshot,
} from './world.mjs'

export { probeTinkerHealth, resolveDilemma }

const text = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const types = text('./hold/types.ts')
const load = (name) => loadVirtualNatlang({ 'types.ts': types, [name + '.nl']: text(`./hold/${name}.nl`) }, name + '.nl')
export const fns = Object.fromEntries(
  ['judgment', 'hear', 'whom', 'mark', 'charter', 'review', 'steward', 'answer', 'merchant', 'dilemma', 'mentor'].map((name) => [name, load(name)]),
)

const card = (d) => ({ name: d.name, trait: d.trait })

// --- tiers ----------------------------------------------------------------------------------------------
export const mode = () => {
  if (process.env.EMBERDEEP_MODEL === 'off' || process.env.NATLANG_GAME_MODEL === 'off') return 'off'
  return process.env.EMBERDEEP_MODEL ?? 'tinker'
}
// Fast tactical decisions (judgment, hear, whom, review, answer) run on localTier() -> Tinker Fast (:18710)
// with real /v1/natlang/score decision probabilities. Code authoring + strategic planning (charter, steward, mark)
// run on frontierTier() -> Tinker Architect (:18711). Both fall back cleanly to the direct Tinker OpenAI API.
const configDir = new URL('./.save/config', import.meta.url).pathname
export const localEnvironment = () => sharedLocalEnvironment(configDir, process.env.EMBERDEEP_PROFILE)
export const localTier = () => sharedLocalTier({ configDir, profile: process.env.EMBERDEEP_PROFILE })
export const frontierTier = () => sharedFrontierTier({ model: process.env.EMBERDEEP_FRONTIER || undefined })

// --- request kinds --------------------------------------------------------------------------------------
export const kinds = {
  judgment: async (tier, { dwarf, question, options, situation, evidence }) => {
    const answer = await decided(tier, fns.judgment.among(options), [dwarf, question, situation, evidence])
    if (!options.includes(answer.value)) throw Error('The answer was not one of the offered options.')
    return answer
  },
  hear: (tier, { words, names }) => decided(tier, fns.hear, [words, names]),
  whom: (tier, { words, names }) => decided(tier, fns.whom.among([...new Set([...names, 'everyone'])]), [words]),
  mark: (tier, { words, landmarks }) => tier.runtime.run(() => fns.mark(words, landmarks)),
  review: (tier, { dwarf, report, orders }) => decided(tier, fns.review, [dwarf, report, orders]),
  steward: (tier, { census }) => tier.runtime.run(() => fns.steward(census)),
  answer: (tier, { dwarf, doing, needs, routine, report, question }) =>
    tier.runtime.run(() => fns.answer(dwarf, doing, needs, routine, report, question)),
  merchant: (tier, { merchant, stock, wealth: w, offer }) =>
    tier.runtime.run(() => fns.merchant(merchant, stock, w, offer)),
  dilemma: (tier, { hold }) =>
    tier.runtime.run(() => fns.dilemma(hold)),
  // Write a dwarf's habits and check them exactly (type-check + 5 invariant rehearsals + order behavioral rehearsal);
  // a failed check goes back to the architect writer with its exact problems.
  charter: (tier, { dwarf, request, habits, orders, report, order = null }) =>
    tier.runtime.run(async () => {
      let lastRehearsal = null
      const write = async (draft, problems) => {
        try {
          return await fns.charter(dwarf, manual, request, draft, orders, report, problems)
        } catch (error) {
          if (error?.reason !== 'budget-exhausted') throw error
          return { habits: draft, note: '' }
        }
      }
      const first = await write(habits, [])
      const repaired = await semanticRepair(first, {
        check: async (value) => {
          const ver = await verifyHabits(value?.habits, { before: habits, change: true, order })
          lastRehearsal = { results: ver.results, orderVerified: ver.orderVerified, order }
          return ver.problems
        },
        fix: (value, problems) => write(value?.habits ?? habits, problems),
        attempts: 2,
        identity: (value) => String(value?.habits),
      })
      return { ...repaired, rehearsal: lastRehearsal }
    }),
  // Distill a master dwarf's verified concurrency & logistics habit patterns into a bonded apprentice's codebase.
  mentor: (tier, { master, masterHabits, apprentice, apprenticeHabits, orders, order = null }) =>
    tier.runtime.run(async () => {
      let lastRehearsal = null
      const write = async (draft, problems) => {
        try {
          return await fns.mentor(master, masterHabits, apprentice, draft, manual, orders, problems)
        } catch (error) {
          if (error?.reason !== 'budget-exhausted') throw error
          return { habits: draft, note: '' }
        }
      }
      const first = await write(apprenticeHabits, [])
      const repaired = await semanticRepair(first, {
        check: async (value) => {
          const ver = await verifyHabits(value?.habits, { before: apprenticeHabits, change: true, order })
          lastRehearsal = { results: ver.results, orderVerified: ver.orderVerified, order }
          return ver.problems
        },
        fix: (value, problems) => write(value?.habits ?? apprenticeHabits, problems),
        attempts: 2,
        identity: (value) => String(value?.habits),
      })
      return { ...repaired, rehearsal: lastRehearsal }
    }),
}

// Without a model: questions take their first option and routines keep their code.
const offline = {
  judgment: async (tier, { options }) => ({ value: options[0], probabilities: null }),
  steward: async (tier, { census }) => ({ priorities: stewardRule(census), note: '' }),
  merchant: async (tier, { merchant, stock, offer }) => barterOffline(merchant, stock, offer),
  dilemma: async (tier, { hold }) => fallbackDilemma(hold),
}

const TRADE_VAL = { stone: 2, mushroom: 2, wood: 3, ore: 4, meal: 4, block: 5, ale: 7, gem: 12, ingot: 14, jewel: 30, runegear: 55, relic: 60 }
const RESOURCE_ALIAS = {
  stones: 'stone', rocks: 'stone', rock: 'stone',
  ores: 'ore', copper: 'ore', iron: 'ore',
  gems: 'gem', crystals: 'gem', crystal: 'gem',
  woods: 'wood', timber: 'wood', logs: 'wood',
  mushrooms: 'mushroom', shrooms: 'mushroom',
  meals: 'meal', food: 'meal',
  ales: 'ale', beer: 'ale', brew: 'ale',
  ingots: 'ingot', bars: 'ingot',
  blocks: 'block',
  jewels: 'jewel',
  relics: 'relic',
  runegears: 'runegear', gear: 'runegear', runic: 'runegear',
}
const normRes = (w) => {
  const k = String(w ?? '').toLowerCase().trim()
  if (TRADE_VAL[k]) return k
  return RESOURCE_ALIAS[k] ?? null
}

/** Crisp offline barter parser for testing and offline mode. */
export function barterOffline(merchant, stock, offerText) {
  const raw = String(offerText ?? '').trim()
  const parts = raw.split(/\bfor\b/i)
  const parseSide = (str) => {
    const out = {}
    const cleaned = String(str || '')
      .replace(/\bstone\s+blocks?\b/gi, 'block')
      .replace(/\bmushroom\s+ales?\b/gi, 'ale')
      .replace(/\brunic\s+(?:gear|relics?)\b/gi, 'runegear')
      .replace(/\bancient\s+relics?\b/gi, 'relic')
    const re = /(\d+)\s+([a-z]+)/gi
    let m
    while ((m = re.exec(cleaned))) {
      const res = normRes(m[2])
      if (res) out[res] = (out[res] ?? 0) + Number(m[1])
    }
    return out
  }
  const wantsScroll = /\bscroll\b/i.test(parts[1] ?? '')
  const give = parseSide(parts[0])
  const receive = parseSide(parts[1])
  if (!Object.keys(give).length || (!Object.keys(receive).length && !wantsScroll)) {
    return {
      accepted: false,
      reply: `Speak plainly, overseer! Try "trade 2 blocks for 4 wood" or pick a caravan offer.`,
      give: {},
      receive: {},
      scroll: '',
    }
  }
  for (const [k, n] of Object.entries(give)) {
    if ((stock[k] ?? 0) < n) {
      return { accepted: false, reply: `Your stockpile only holds ${stock[k] ?? 0} ${k}, not ${n}.`, give: {}, receive: {}, scroll: '' }
    }
  }
  const valOf = (obj) => Object.entries(obj).reduce((sum, [k, n]) => sum + (TRADE_VAL[k] ?? 4) * n, 0)
  const giveVal = valOf(give)
  const recVal = valOf(receive) + (wantsScroll ? 12 : 0)
  if (giveVal < recVal * 0.72) {
    return {
      accepted: false,
      reply: `Too steep for ${merchant?.name || 'my caravan'}! Sweeten the pot with more goods.`,
      give: {},
      receive: {},
      scroll: '',
    }
  }
  return {
    accepted: true,
    reply: `You drive a sturdy bargain, overseer. Load the crates!`,
    give,
    receive,
    scroll: wantsScroll ? 'Prioritize crafting high-value jewels, ingots, and runic gear whenever stations are free.' : '',
  }
}

/** Contextual emergent dilemma fallback used offline or if Tinker fails to respond. */
export function fallbackDilemma(hold) {
  const d0 = hold.dwarves?.[0]?.name ?? 'Kesh Ironmantle'
  const d1 = hold.dwarves?.[1]?.name ?? 'Bodil Ashcomb'
  const past = new Set(hold.pastDilemmas ?? [])
  const pool = [
    {
      title: 'An Exiled Runesmith at the Gate',
      kicker: 'Asylum',
      description: `At dusk, a soot-stained exiled smith knocks at the entrance seeking asylum from deep-road hunters. ${d0} warns that taking them in will cost timber and ale, yet their runesmithing could transform a hold sitting at ${hold.wealth} wealth.`,
      options: [
        {
          label: 'Grant Asylum & Hearth',
          hint: 'Spend 2 meals & 2 wood to welcome a skilled newcomer dwarf.',
          outcome: 'The exiled runesmith swears allegiance to Emberdeep and unpacks their hammer.',
          effect: { stock: { meal: -2, wood: -2 }, moodDelta: 1, bondDelta: 1, special: 'new_dwarf', detail: 'an exiled runesmith who prioritizes enchanting runic gear and forging ingots' },
        },
        {
          label: 'Trade Shelter for Gems',
          hint: 'Refuse asylum, but accept 2 uncut gems and 2 ingots for one night of safety.',
          outcome: 'The wanderer departs before dawn, leaving a velvet pouch of gems and ingots on the hall table.',
          effect: { stock: { gem: 2, ingot: 2 }, moodDelta: -1, bondDelta: 0, special: 'none', detail: '' },
        },
        {
          label: 'Turn Them Away',
          hint: 'Keep the hold sealed and preserve supplies, dampening morale slightly.',
          outcome: `${d0} bolts the entrance arch; the hold stays quiet, though spirits cool.`,
          effect: { stock: {}, moodDelta: -1, bondDelta: -1, special: 'none', detail: '' },
        },
      ],
    },
    {
      title: 'The Whispering Crystal Fissure',
      kicker: 'Discovery',
      description: `While tapping the north stone, ${d0} hears a musical hum behind a thin seam of glowing quartz. ${d1} urges caution — cracking the fissure could expose an ancient vein or wake whatever sleeps near the magma.`,
      options: [
        {
          label: 'Crack the Fissure Wide',
          hint: 'Expose a hidden crystal & iron vein and claim a gem, but stir a northern threat.',
          outcome: 'Violet light floods the shaft as a rich crystal vein cracks open — and something snarls in the dark!',
          effect: { stock: { gem: 2 }, moodDelta: 1, bondDelta: 1, special: 'reveal_vein', detail: '' },
        },
        {
          label: 'Channel the Resonance',
          hint: 'Harvest 1 Masterwork Runic Gear directly, risking a threat awakening.',
          outcome: 'Arcane sparks coalesce into gleaming runic gear, while footsteps echo from the northern breach.',
          effect: { stock: { runegear: 1 }, moodDelta: 0, bondDelta: 0, special: 'spawn_threat', detail: '' },
        },
        {
          label: 'Seal It with Stone',
          hint: 'Gain 3 dressed stone blocks and steady everyone’s nerves.',
          outcome: 'The dwarves mortar the seam shut and salvage fine dressed stone for the hold.',
          effect: { stock: { block: 3 }, moodDelta: 1, bondDelta: 0, special: 'heal_all', detail: '' },
        },
      ],
    },
    {
      title: 'Tavern Toast & Old Rivalry',
      kicker: 'Society',
      description: `After a long shift, ${d0} and ${d1} lock horns over who carries the clan’s burden toward ${hold.goal} wealth. The rest of the hold watches over their mugs to see how the overseer settles the pride of the clan.`,
      options: [
        {
          label: 'Pour a Clan Feast',
          hint: 'Gift 3 mushroom ale and rally the dwarves into warmer bonds & morale.',
          outcome: 'Mugs clink across the great hall; old grudges melt into raucous dwarven song.',
          effect: { stock: { ale: 3 }, moodDelta: 2, bondDelta: 2, special: 'heal_all', detail: '' },
        },
        {
          label: 'Declare a Craft Wager',
          hint: 'Issue a Guild Habit Scroll pushing masterwork crafting, with slight rivalry.',
          outcome: `${d0} and ${d1} clasp gauntlets on a friendly craft wager to out-forge one another.`,
          effect: { stock: { ore: 2, gem: 1 }, moodDelta: 1, bondDelta: -1, special: 'grant_scroll', detail: 'Compete to smelt ingots, cut jewels, and enchant runic gear whenever possible.' },
        },
      ],
    },
  ]
  return pool.find((d) => !past.has(d.title)) ?? pool[hold.day % pool.length]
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
  const isOffline = m === 'off'
  const resolved = { local: null, frontier: null }
  const bus = createTelemetryBus(60)

  const wrapFactory = (slot, factory) =>
    typeof factory === 'function'
      ? async () => {
          const t = await factory()
          resolved[slot] = t
          return t
        }
      : ((resolved[slot] = factory), factory)

  const effectiveTiers = isOffline
    ? { local: {} }
    : tiers
      ? Object.fromEntries(Object.entries(tiers).map(([k, v]) => [k, wrapFactory(k, v)]))
      : { local: wrapFactory('local', localTier), frontier: wrapFactory('frontier', frontierTier) }

  const hasFrontier = Boolean(effectiveTiers.frontier)
  const coder = hasFrontier ? (process.env.EMBERDEEP_CODER || 'frontier') : 'local'
  const architect = hasFrontier ? (process.env.EMBERDEEP_ARCHITECT || 'frontier') : 'local'

  const baseKinds = isOffline ? offline : kinds
  const trackedKinds = Object.fromEntries(
    Object.entries(baseKinds).map(([name, fn]) => [
      name,
      async (tier, input) => {
        const started = Date.now()
        try {
          const out = await fn(tier, input)
          const ms = Date.now() - started
          bus.emit(name, {
            ok: true,
            ms,
            tier: tier?.role || tier?.name || (name === 'charter' || name === 'steward' || name === 'mark' || name === 'merchant' || name === 'dilemma' ? architect : 'local'),
            model: tier?.model || null,
            dwarf: input?.dwarf?.name || null,
            question: input?.question || null,
            value: typeof out?.value === 'string' ? out.value : out?.value?.note ?? null,
            probabilities: out?.probabilities ?? null,
            orderVerified: out?.rehearsal?.orderVerified ?? null,
          })
          return out
        } catch (error) {
          bus.emit(name, {
            ok: false,
            ms: Date.now() - started,
            tier: tier?.role || tier?.name || 'local',
            model: tier?.model || null,
            dwarf: input?.dwarf?.name || null,
            error: error?.message || String(error),
          })
          throw error
        }
      },
    ]),
  )

  const scheduler = createScheduler({ kinds: trackedKinds, tiers: effectiveTiers, slots: { local: 4, frontier: 2 }, log })

  function telemetry() {
    const pend = scheduler.pending()
    const snap = (t, fallback) =>
      t?.telemetry?.snapshot?.() ?? {
        name: fallback.name,
        provider: isOffline ? 'off' : (t?.provider || 'tinker'),
        mode: isOffline ? 'off' : (t?.mode || 'proxy'),
        model: isOffline ? 'offline' : (t?.model || fallback.model),
        scored: isOffline ? false : Boolean(t?.scored ?? true),
        calls: 0,
        decisions: 0,
        errors: 0,
        inFlight: 0,
        avgMs: 0,
        lastLatencyMs: null,
        recent: [],
      }
    const recentAll = bus.recent(32)
    const avgFor = (matchTier, fallbackMs) => {
      if (fallbackMs > 0) return fallbackMs
      const hits = recentAll.filter((e) => e.ok && e.ms > 0 && matchTier(e))
      return hits.length ? Math.round(hits.reduce((a, b) => a + b.ms, 0) / hits.length) : 0
    }
    const fastSnap = snap(resolved.local, { name: 'tinker-fast', model: 'inkling2-mini-evolve-rl-v13-step63' })
    const archSnap = snap(resolved.frontier, { name: 'tinker-architect', model: 'inkling2-mini-evolve-rl-v13-step63-arch' })
    fastSnap.avgMs = avgFor((e) => e.tier === 'fast' || e.tier === 'local', fastSnap.avgMs)
    archSnap.avgMs = avgFor((e) => e.tier === 'architect' || e.tier === 'frontier', archSnap.avgMs)
    return {
      provider: isOffline ? 'off' : 'tinker',
      offline: isOffline,
      coder,
      architect,
      fast: fastSnap,
      architectTier: archSnap,
      inFlight: pend.filter((p) => p.state === 'running').length,
      queued: pend.filter((p) => p.state === 'queued').length,
      pending: pend.slice(0, 8),
      recent: recentAll.slice(0, 16),
    }
  }

  return { scheduler, offline: isOffline, coder, architect, telemetry, bus }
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
  if (report.collisions) out.push(`Collided ${report.collisions} times on claimed tiles or workshops (use ctx.locks.acquire).`)
  for (const e of report.errors) out.push('The routine failed: ' + e)
  for (const r of report.rejected) out.push('A job was refused: ' + r)
  if (d?.unheeded?.length) out.push('Orders not yet in the routine: ' + d.unheeded.join(' / '))
  return out
}
export const troubled = (report, d) =>
  report.hungry > 40 || report.idle > 120 || report.errors.length > 0 || report.rejected.length >= 2 || report.wounds >= 3 || (report.collisions ?? 0) >= 2 || (d?.unheeded?.length ?? 0) > 0

function census(s) {
  const stations = {}
  for (const st of s.stations) if (st.built) stations[st.kind] = (stations[st.kind] ?? 0) + 1
  // Milestone lines are the interface's (server.mjs notices them); the steward reads only what happened.
  const news = s.log.filter((l) => l.t > s.t - 360 && l.kind !== 'dawn' && l.kind !== 'milestone').map((l) => l.text).slice(-6)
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

export function holdChronicle(s) {
  const living = s.dwarves.filter((d) => !d.dead)
  const bondLines = []
  for (let i = 0; i < living.length; i++) {
    const bList = bondsOf(s, living[i])
    for (const b of bList) {
      if (living[i].name < b.with && Math.abs(b.score) >= 1.2) {
        bondLines.push(`${living[i].name.split(' ')[0]} & ${b.with.split(' ')[0]} (${b.status}, ${b.score > 0 ? '+' : ''}${b.score})`)
      }
    }
  }
  const stations = [...new Set(s.stations.filter((st) => st.built).map((st) => st.kind))]
  const recentNews = s.log.filter((l) => l.t > s.t - 540 && l.kind !== 'dawn').map((l) => l.text).slice(-6)
  return {
    day: dayOf(s.t),
    wealth: wealth(s),
    goal: GOAL.wealth,
    dwarves: living.map((d) => ({ name: d.name, trait: d.trait, mood: Math.round(d.mood * 10) / 10, health: Math.round(d.health * 10) / 10 })),
    bonds: bondLines.slice(0, 8),
    stock: stockOf(s),
    stations,
    losses: s.dwarves.filter((d) => d.dead).length,
    recentNews,
    pastDilemmas: [...(s.pastDilemmas ?? [])],
  }
}

/** Trigger Tinker's Hold Storyteller to generate an emergent underground dilemma. */
export function triggerDilemma(s, mind, { force = false } = {}) {
  if (s.dilemma && !force) return false
  const day = s.dilemmaDue ?? dayOf(s.t)
  s.dilemmaDue = null
  const hold = holdChronicle(s)
  if (mind.offline) {
    setDilemma(s, fallbackDilemma(hold))
    return true
  }
  const key = `dilemma:all:${day}:${(s.dilSeq = (s.dilSeq ?? 0) + 1)}`
  s.dilemmaPending = key
  mind.scheduler.request(key, 'dilemma', { hold }, { tier: mind.architect ?? mind.coder ?? 'local', priority: STORY, since: s.t })
  return true
}

/** Negotiate a plain-English barter offer (or execute a quick caravan preset) with the visiting merchant. */
export async function barter(s, offerText, mind, { offerId = null } = {}) {
  if (!s.merchant?.active) return { ok: false, error: 'No merchant caravan is visiting right now.' }
  if (offerId) {
    const preset = (s.merchant.offers ?? []).find((o) => o.id === offerId)
    if (!preset) return { ok: false, error: 'That caravan offer is no longer available.' }
    return executeBarter(s, {
      accepted: true,
      reply: `A stout deal! Enjoy your ${preset.label.toLowerCase()}, overseer.`,
      give: preset.give,
      receive: preset.receive,
      scroll: preset.scroll ?? '',
    })
  }
  const cleanOffer = String(offerText ?? '').trim().slice(0, 300)
  if (!cleanOffer) return { ok: false, error: 'Write what you wish to trade.' }
  const info = {
    name: s.merchant.name,
    title: s.merchant.title,
    day: s.merchant.day,
    wares: s.merchant.wares ?? [],
    offers: (s.merchant.offers ?? []).map((o) => o.desc),
  }
  const stock = stockOf(s)
  let deal
  if (mind.offline) {
    deal = barterOffline(info, stock, cleanOffer)
  } else {
    try {
      deal = await mind.scheduler.run('merchant', { merchant: info, stock, wealth: wealth(s), offer: cleanOffer }, { tier: mind.architect ?? mind.coder ?? 'local' })
    } catch {
      deal = barterOffline(info, stock, cleanOffer)
    }
  }
  return executeBarter(s, deal)
}

// --- continuous autonomous live code-writing (createLiveCodingLoop) -------------------------------------
const liveCodersMap = new WeakMap()

function summarizeDiff(diff = []) {
  const added = diff.filter((x) => x.kind === 'add').length
  const removed = diff.filter((x) => x.kind === 'del').length
  const compact = diff.filter((x) => x.kind !== 'same').slice(0, 14)
  return { added, removed, compact }
}

function getCoderRegistry(s) {
  let reg = liveCodersMap.get(s)
  if (!reg) {
    const ledger = createKnowledgeLedger({ maxEntries: 32 })
    ledger.record({
      key: 'hold:seed:safety',
      category: 'hold',
      rule: 'Coordinate work across dwarves and keep food, timber, and cavern supports steady before pushing deep.',
      evidence: 'Hold Charter · Day 1',
      scoreDelta: 2,
      author: 'Steward',
      outcome: 'verified',
      tags: ['charter'],
    })
    reg = {
      perDwarf: new Map(), // dwarfId -> { store, loop, startedAt, lastTrigger }
      ledger,
      stream: [],
      seq: 0,
      listeners: new Set(),
      maxConcurrent: 2,
    }
    liveCodersMap.set(s, reg)
  }
  return reg
}

/** Shared cross-dwarf Hold Playbook ledger for this hold instance. */
export function knowledgeLedgerOf(s) {
  return getCoderRegistry(s).ledger
}

export function pushCodingEvent(s, entry) {
  const reg = getCoderRegistry(s)
  const ev = { id: ++reg.seq, at: Date.now(), t: s.t, day: dayOf(s.t), hour: hourOf(s.t), ...entry }
  reg.stream.unshift(ev)
  if (reg.stream.length > 48) reg.stream.length = 48
  for (const fn of reg.listeners) {
    try {
      fn(ev)
    } catch {}
  }
  return ev
}

export function subscribeCodingStream(s, fn) {
  const reg = getCoderRegistry(s)
  reg.listeners.add(fn)
  return () => reg.listeners.delete(fn)
}

/**
 * Inspect live runtime I/O for a dwarf and detect triggers that warrant autonomous mid-day code synthesis:
 * claim collisions, runtime errors/refused jobs, crawler wounds, supply-chain recipe starvation,
 * rival bond friction, or prolonged idle streaks.
 */
export function detectLiveCodingTrigger(s, d) {
  if (!d || d.dead) return null
  const r = d.report ?? {}
  const marks = (d._lcMarks ??= { collisions: 0, idle: 0, wounds: 0, errors: 0, lastBottleneckTick: -999, lastRivalTick: -999 })
  const bn = analyzeBottleneck(s)
  const locks = activeLocks(s)
  const lockHint = locks.length ? `Active locks: ${locks.slice(0, 4).map((l) => `${l.key} (${l.ownerName.split(' ')[0]})`).join(', ')}.` : ''

  // 1. Claim collision — immediately introduce ctx.locks mutexes & work-stealing
  if ((r.collisions ?? 0) > marks.collisions) {
    return {
      trigger: 'claim_collision',
      detail: `Claim collision #${r.collisions}`,
      mark: () => (marks.collisions = r.collisions),
      request: `Mid-day live-code fix: ${d.name.split(' ')[0]} collided on a claimed tile or workshop (${r.collisions} collisions). Add deadlock-free ctx.locks.acquire(key, ttl) and ctx.locks.heldBy(key) checks so they steal free work instead of colliding. ${lockHint}`,
    }
  }

  // 2. Runtime errors or refused jobs — self-heal immediately
  const errCount = (r.errors?.length ?? 0) + (r.rejected?.length ?? 0)
  if (errCount > marks.errors) {
    const sample = r.errors?.at(-1) || r.rejected?.at(-1) || 'job refused'
    return {
      trigger: 'runtime_error',
      detail: sample.slice(0, 64),
      mark: () => (marks.errors = errCount),
      request: `Mid-day live-code self-heal: ${d.name.split(' ')[0]} hit runtime I/O error "${sample}". Guard list access and station readiness, and use ctx.locks.acquire(...) to prevent claim conflicts.`,
    }
  }

  // 3. Crawler wounds — coordinate defense via ctx.board & ctx.rally
  if ((r.wounds ?? 0) > marks.wounds) {
    knowledgeLedgerOf(s).record({
      key: `raid:wounds:${d.id}:day${dayOf(s.t)}`,
      category: 'raid',
      rule: `${d.name.split(' ')[0]} took crawler wounds; rally allies and retreat to heal when injured.`,
      evidence: `Day ${dayOf(s.t)} · ${r.wounds} wounds`,
      scoreDelta: 2,
      author: d.name.split(' ')[0],
      outcome: 'verified',
      tags: ['raid', 'combat'],
    })
    return {
      trigger: 'crawler_wounds',
      detail: `Wounded ${r.wounds}× by crawlers`,
      mark: () => (marks.wounds = r.wounds),
      request: `Mid-day live-code combat adaptation: ${d.name.split(' ')[0]} was wounded by crawlers. Post threat coordinates to ctx.board.post('alerts', { x, y, hp }) and use ctx.flow.distance(...) to fight when healthy (> 5) or flee to the hall when wounded.`,
    }
  }

  // 3b. Unstable cavern roof hazard — check ctx.flow.instability() and build ready Support Pillars
  const peakStress = maxRoofStress(s)
  const hasPillarSite = s.stations.some((st) => !st.built && st.kind === 'pillar')
  if ((peakStress >= 0.55 || (r.hazards ?? 0) > (marks.hazards ?? 0)) && hasPillarSite && s.t - (marks.lastHazardTick ?? -999) >= 80) {
    return {
      trigger: 'roof_instability',
      detail: `Roof stress ${Math.round(peakStress * 100)}% — pillar needed`,
      mark: () => ((marks.hazards = r.hazards ?? 0), (marks.lastHazardTick = s.t)),
      request: `Mid-day engineering safety upgrade: cavern roof instability reached ${Math.round(peakStress * 100)}%. Query ctx.flow.instability(), acquire a lock with ctx.locks.acquire('build:' + site.id, 30), and build ready 'pillar' sites to prevent cave-ins.`,
    }
  }

  // 3c. Pressurized aquifer flood — route via weighted ctx.flow.distance(x, y) & drain with pillar/brazier
  const floodedCount = Object.keys(s.flood ?? {}).length
  if (floodedCount >= 2 && s.t - (marks.lastFloodTick ?? -999) >= 100) {
    return {
      trigger: 'aquifer_flood',
      detail: `${floodedCount} flooded tiles slowing movement`,
      mark: () => (marks.lastFloodTick = s.t),
      request: `Mid-day flood routing upgrade: ${floodedCount} tunnel tiles are flooded (3× flow cost). Use ctx.flow.distance(x, y) to prefer dry paths and build nearby ready 'pillar' or 'brazier' sites to drain flooded tiles.`,
    }
  }

  // 4. Supply-chain recipe starvation — break the top DAG bottleneck
  if (bn?.stationBuilt && bn.missingInput && bn.starvationRate >= 0.5 && s.t - marks.lastBottleneckTick >= 90) {
    const hasWork =
      (bn.missingInput === 'wood' && s.tiles.includes('tree')) ||
      (bn.missingInput === 'mushroom' && s.ripe.some(Boolean)) ||
      s.marks.some(Boolean) ||
      s.items.some((it) => !it.holder && it.kind === bn.missingInput)
    if (hasWork) {
      return {
        trigger: 'recipe_starvation',
        detail: `${bn.recipe} starved for ${bn.missingInput}`,
        mark: () => (marks.lastBottleneckTick = s.t),
        request: `Mid-day live-code supply-chain fix: ${bn.recipe} at the ${bn.station} is starved for ${bn.missingInput} (+${bn.projectedWealthPerTick} wealth/tick). Query ctx.logistics.bottleneck(), acquire a mutex via ctx.locks.acquire(...), locate supply via ctx.flow.nearestByKind('${bn.missingInput}'), and coordinate drops on ctx.board.post('supply', ...).`,
      }
    }
  }

  // 5. Rival bond friction — partition space with ctx.locks & ctx.board
  const rival = bondsOf(s, d).find((b) => b.score <= -1.5)
  if (rival && s.t - marks.lastRivalTick >= 120) {
    return {
      trigger: 'rival_friction',
      detail: `${rival.status} with ${rival.with.split(' ')[0]} (${rival.score})`,
      mark: () => (marks.lastRivalTick = s.t),
      request: `Mid-day live-code social coordination: ${d.name.split(' ')[0]} has ${rival.status} friction with ${rival.with}. Check ctx.locks.heldBy(...) and ctx.board.read('claims') to partition tasks away from rivals and avoid colliding on the same tiles or stations.`,
    }
  }

  // 6. Idle streak while work exists — add reactive work-stealing
  if ((r.idle ?? 0) - marks.idle >= 36) {
    const workExists = s.marks.some(Boolean) || s.stations.length > 0 || s.ripe.some(Boolean)
    if (workExists) {
      return {
        trigger: 'idle_streak',
        detail: `Idle ${r.idle - marks.idle} ticks`,
        mark: () => (marks.idle = r.idle),
        request: `Mid-day live-code work-stealing upgrade: ${d.name.split(' ')[0]} was idle for ${r.idle - marks.idle} ticks while the hold has work. Inspect ctx.board.read('ore-drops') and ctx.logistics.bottleneck(), lock an unclaimed task with ctx.locks.acquire(...), and execute the nearest reachable work via ctx.flow.`,
      }
    }
  }

  return null
}

function ensureDwarfLiveCoder(s, d, mind, { cooldownMs = 12000, synthesize = null } = {}) {
  const reg = getCoderRegistry(s)
  let entry = reg.perDwarf.get(d.id)
  if (entry) {
    // Keep store synced if habits changed via overseer Code Forge, rollback, or dawn charter
    const curHabits = d.routine?.habits ?? ''
    if (entry.store.code() !== curHabits) {
      entry.store.commit(curHabits, { author: 'sync', note: 'Synced current habits' })
    }
    return entry
  }

  const store = createCodebaseStore(d.routine?.habits ?? '', { author: 'seed', note: 'Initial habits' })
  const loop = createLiveCodingLoop({
    agentId: d.id,
    store,
    cooldownMs,
    telemetryBus: mind.bus ?? null,
    knowledgeLedger: reg.ledger,
    synthesize: async ({ agentId, reason, currentCode, context, knowledgeDigest }) => {
      const customSynth = synthesize ?? mind.liveSynthesize ?? null
      if (typeof customSynth === 'function') {
        return customSynth({ s, dwarf: d, agentId, reason, currentCode, context, knowledgeDigest })
      }
      if (mind.offline) return null
      const orders = [...s.orders, ...d.orders].sort((a, b) => a.t - b.t).map((o) => o.text)
      const baseRequest =
        context?.request ||
        `Autonomous mid-day upgrade (${reason}): improve ${d.name.split(' ')[0]}'s concurrency & supply-chain habits using ctx.locks, ctx.logistics.bottleneck(), ctx.flow, and ctx.board.`
      const request = knowledgeDigest ? `${baseRequest}\n\n${knowledgeDigest}` : baseRequest
      const res = await mind.scheduler.run(
        'charter',
        { dwarf: card(d), request, habits: currentCode, orders, report: sentences(d.report, d), order: context?.order ?? null },
        { tier: mind.coder ?? 'local', priority: STORY },
      )
      if (!res?.ok || !res?.value?.habits) return null
      return {
        code: res.value.habits,
        note: res.value.note || `Live fix: ${reason}`,
        lesson: res.value.note || `Verified live adaptation for ${reason.replace(/_/g, ' ')}`,
        category: reason === 'crawler_wounds' ? 'raid' : 'evolution',
        rehearsal: res.rehearsal ?? null,
        trigger: reason,
      }
    },
    verify: async (candidateCode, { before, context }) => {
      const ver = await verifyHabits(candidateCode, { before, change: true, order: context?.order ?? null })
      return { ok: ver.ok, problems: ver.problems, results: ver.results, orderVerified: ver.orderVerified }
    },
    onSwap: (rev, draft) => {
      if (d.dead) return
      const before = d.routine?.habits ?? ''
      const version = (d.history?.length ?? 0) + 1
      const diff = diffLines(before, rev.code)
      const trigger = draft?.trigger || entry.lastTrigger || 'live-code'
      const rehearsal = draft?.rehearsal ?? { results: rev.rehearsal ?? [], orderVerified: false, order: null }
      const historyRev = {
        version,
        t: s.t,
        day: dayOf(s.t),
        author: 'tinker-live',
        accepted: true,
        failed: false,
        habits: rev.code,
        before,
        diff,
        note: rev.note,
        reason: `live:${trigger}`,
        order: null,
        attempts: 1,
        rehearsal,
      }
      d.history.push(historyRev)
      d.routine = { habits: rev.code, code: compose(rev.code), since: s.t, version }
      d.state = {}
      const { added, removed, compact } = summarizeDiff(diff)
      d.liveCodingFlash = { t: s.t, kind: 'swap', trigger, version, added, removed, note: rev.note }
      speak(s, d, rev.note)
      addPopup(s, `⚙ Live Code v${version} (+${added}/-${removed})`, d.x, d.y, 'code')
      chronicle(s, `${d.name} hot-swapped live habits (${trigger}): “${rev.note}”`, 'routine')
      pushCodingEvent(s, {
        kind: 'swap',
        stage: 'swapped',
        dwarfId: d.id,
        dwarfName: d.name,
        color: d.color,
        trigger,
        version,
        note: rev.note,
        added,
        removed,
        diff: compact,
        rehearsalPassed: rehearsal.results?.filter((x) => x.ok).length ?? 0,
        rehearsalTotal: rehearsal.results?.length ?? 0,
      })
    },
    onReject: (rev, problems) => {
      if (d.dead) return
      const before = d.routine?.habits ?? ''
      const version = (d.history?.length ?? 0) + 1
      const diff = diffLines(before, rev.code)
      const trigger = entry.lastTrigger || 'live-code'
      d.history.push({
        version,
        t: s.t,
        day: dayOf(s.t),
        author: 'tinker-live',
        accepted: false,
        failed: true,
        habits: rev.code,
        before,
        diff,
        problems,
        reason: `live:${trigger}`,
        order: null,
        rehearsal: rev.rehearsal ? { results: rev.rehearsal, orderVerified: false, order: null } : null,
      })
      const { added, removed, compact } = summarizeDiff(diff)
      pushCodingEvent(s, {
        kind: 'reject',
        stage: 'rejected',
        dwarfId: d.id,
        dwarfName: d.name,
        color: d.color,
        trigger,
        version,
        problems: (problems ?? []).slice(0, 2),
        added,
        removed,
        diff: compact,
      })
    },
  })

  entry = { store, loop, lastTrigger: null, startedAt: 0 }
  reg.perDwarf.set(d.id, entry)
  return entry
}

/**
 * Trigger a dwarf's `createLiveCodingLoop` mid-day synthesis (non-blocking if caller does not await).
 */
export function triggerLiveCoding(s, d, mind, reason, { detail = '', request = '', force = false, cooldownMs = 12000, synthesize = null } = {}) {
  if (!d || d.dead) return Promise.resolve({ skipped: true, reason: 'unavailable' })
  const hasSynth = typeof (synthesize ?? mind?.liveSynthesize) === 'function'
  if (mind?.offline && !hasSynth) return Promise.resolve({ skipped: true, reason: 'offline' })
  if (d.writing) return Promise.resolve({ skipped: true, reason: 'charter_busy' })
  const reg = getCoderRegistry(s)
  const activeCount = [...reg.perDwarf.values()].filter((e) => e.loop.isBusy()).length
  if (!force && activeCount >= reg.maxConcurrent) return Promise.resolve({ skipped: true, reason: 'concurrency_cap' })

  const entry = ensureDwarfLiveCoder(s, d, mind, { cooldownMs, synthesize })
  if (entry.loop.isBusy()) return Promise.resolve({ skipped: true, reason: 'busy' })
  entry.lastTrigger = reason
  entry.startedAt = Date.now()
  pushCodingEvent(s, {
    kind: 'start',
    stage: 'coding',
    dwarfId: d.id,
    dwarfName: d.name,
    color: d.color,
    trigger: reason,
    detail: detail || reason,
  })
  return entry.loop.trigger(reason, { detail, request }, { force })
}

/** Status of a specific dwarf's continuous live-coding loop. */
export function liveCoderStatusOf(s, dwarfId) {
  const reg = liveCodersMap.get(s)
  const entry = reg?.perDwarf.get(dwarfId)
  if (!entry) return { active: false, stage: 'idle', lastReason: null, totalSyntheses: 0, acceptedSyntheses: 0, rejectedSyntheses: 0 }
  return entry.loop.status()
}

/** Full Coding Observatory & Logistics snapshot for `/api/coding-stream` and `/api/state`. */
export function codingStreamOf(s, limit = 24) {
  const reg = getCoderRegistry(s)
  const loops = s.dwarves
    .filter((d) => !d.dead)
    .map((d) => {
      const st = liveCoderStatusOf(s, d.id)
      return {
        dwarfId: d.id,
        name: d.name,
        color: d.color,
        active: Boolean(st.active || d.writing),
        stage: d.writing ? 'coding' : st.stage,
        lastReason: d.writing ? d.writingReason : st.lastReason,
        totalSyntheses: st.totalSyntheses,
        acceptedSyntheses: st.acceptedSyntheses,
        rejectedSyntheses: st.rejectedSyntheses,
        locks: locksOfDwarf(s, d.id),
      }
    })
  const locks = activeLocks(s)
  const bottlenecks = analyzeBottlenecks(s)
  return {
    t: s.t,
    day: dayOf(s.t),
    hour: hourOf(s.t),
    events: reg.stream.slice(0, limit),
    loops,
    activeCoders: loops.filter((l) => l.active).length,
    locks,
    bottleneck: bottlenecks.find((r) => r.stationBuilt && r.missingInput) ?? bottlenecks.find((r) => r.missingInput) ?? bottlenecks[0],
    bottlenecks: bottlenecks.slice(0, 5),
    board: boardSnapshot(s, 14),
    lineages: (s.lineages ?? []).slice(-12),
    telemetry: (s.telemetry ?? []).slice(-36),
    knowledge: reg.ledger.snapshot(16),
    hazards: {
      maxStress: maxRoofStress(s),
      unstableCount: unstableTilesSnapshot(s).length,
      floodedCount: floodTilesSnapshot(s).length,
      caveIns: s.caveIns ?? 0,
    },
  }
}

// --- master-apprentice code mentorship & guild code lineages --------------------------------------------
const PATTERN_MATCHERS = [
  ['ctx.locks', /\bctx\.locks\b/],
  ['ctx.logistics', /\bctx\.logistics\b/],
  ['ctx.flow.instability', /\bctx\.flow\.instability\b/],
  ['ctx.flow', /\bctx\.flow\b/],
  ['ctx.board', /\bctx\.board\b/],
  ['pillar-support', /['"]pillar['"]/],
  ['ctx.rally', /\bctx\.rally\b/],
  ['ctx.brew', /\bctx\.brew\b|['"]ale['"]/],
  ['ctx.enchant', /\bctx\.enchant\b|['"]runegear['"]/],
  ['relic-haul', /['"]relic['"]/],
]

export function extractHabitPatterns(code = '') {
  const src = String(code ?? '')
  const out = []
  for (const [label, re] of PATTERN_MATCHERS) {
    if (re.test(src)) out.push(label)
  }
  return out
}

export function evaluateDwarfPerformance(d) {
  if (!d || d.dead) return { jobsDone: 0, errors: 0, collisions: 0, hasHabits: false, cleanVerified: false, highPerforming: false, score: 0 }
  const done = d.report?.done ?? {}
  const jobsDone = Object.entries(done)
    .filter(([k]) => !['idle', 'wander'].includes(k))
    .reduce((sum, [, n]) => sum + (Number(n) || 0), 0)
  const errors = (d.report?.errors?.length ?? 0) + (d.report?.rejected?.length ?? 0)
  const collisions = d.report?.collisions ?? 0
  const hasHabits = Boolean(d.routine?.habits?.trim())
  const patterns = extractHabitPatterns(d.routine?.habits ?? '')
  const cleanVerified = hasHabits && errors === 0 && collisions === 0
  const highPerforming = cleanVerified && jobsDone >= 3
  const score = (cleanVerified ? 20 : 0) + jobsDone * 4 + patterns.length * 3 - errors * 10 - collisions * 8
  return { jobsDone, errors, collisions, hasHabits, patterns, cleanVerified, highPerforming, score }
}

/**
 * Find the best mentorship partner for `dwarfId` (or validate explicit master/apprentice IDs).
 * Requires a friendship bond >= 4 and a verified master codebase with 0 errors and 0 collisions.
 */
export function resolveMentorPair(s, dwarfId, { masterId = null, apprenticeId = null, auto = false } = {}) {
  const alive = s.dwarves.filter((d) => !d.dead)
  if (masterId && apprenticeId) {
    const master = alive.find((d) => d.id === masterId)
    const apprentice = alive.find((d) => d.id === apprenticeId)
    if (!master || !apprentice || master.id === apprentice.id) return { ok: false, error: 'Choose two distinct living dwarves.' }
    const bond = getBond(s, master.id, apprentice.id)
    if (bond < 4) return { ok: false, error: `${master.name} and ${apprentice.name} need a bond of at least +4 (currently ${bond}).` }
    const perf = evaluateDwarfPerformance(master)
    if (!perf.hasHabits) return { ok: false, error: `${master.name} has no custom habits to teach yet.` }
    if (perf.errors > 0 || perf.collisions > 0) return { ok: false, error: `${master.name}’s habits must have 0 errors and 0 collisions before mentoring.` }
    if (auto && !perf.highPerforming) return { ok: false, error: `${master.name} needs at least 3 completed jobs today for automatic mentorship.` }
    return { ok: true, master, apprentice, bond, perf }
  }
  const focus = alive.find((d) => d.id === dwarfId)
  if (!focus) return { ok: false, error: 'Dwarf not found.' }
  const allies = alive
    .filter((o) => o.id !== focus.id && getBond(s, focus.id, o.id) >= 4)
    .map((o) => ({ d: o, bond: getBond(s, focus.id, o.id), perf: evaluateDwarfPerformance(o) }))
    .sort((a, b) => b.bond - a.bond || b.perf.score - a.perf.score)
  if (!allies.length) return { ok: false, error: `${focus.name} has no sworn ally (bond >= 4) to hold a mentorship session with.` }
  const focusPerf = evaluateDwarfPerformance(focus)
  // If focus is a clean master and an ally can learn from them (different habits), focus mentors that ally.
  if (focusPerf.cleanVerified && (!auto || focusPerf.highPerforming)) {
    const pupil = allies.find((a) => (a.d.routine?.habits ?? '').trim() !== (focus.routine?.habits ?? '').trim())
    if (pupil && (focusPerf.score >= pupil.perf.score || !pupil.perf.cleanVerified)) {
      return { ok: true, master: focus, apprentice: pupil.d, bond: pupil.bond, perf: focusPerf }
    }
  }
  // Otherwise, check if a bonded ally can mentor focus.
  const teacher = allies.find((a) => a.perf.cleanVerified && (!auto || a.perf.highPerforming) && (a.d.routine?.habits ?? '').trim() !== (focus.routine?.habits ?? '').trim())
  if (teacher) {
    return { ok: true, master: teacher.d, apprentice: focus, bond: teacher.bond, perf: teacher.perf }
  }
  return { ok: false, error: `Neither ${focus.name} nor their bonded allies have a distinct clean habit codebase (0 errors/collisions) to share.` }
}

/** Lightweight mentorship readiness summary for a dwarf's card UI. */
export function mentorPartnerSummary(s, d) {
  if (!d || d.dead) return null
  const res = resolveMentorPair(s, d.id, { auto: false })
  if (!res.ok) return null
  const isMaster = res.master.id === d.id
  return {
    role: isMaster ? 'master' : 'apprentice',
    masterId: res.master.id,
    masterName: res.master.name,
    apprenticeId: res.apprentice.id,
    apprenticeName: res.apprentice.name,
    bond: res.bond,
    patterns: res.perf.patterns ?? [],
    jobsDone: res.perf.jobsDone,
  }
}

/** Deterministic offline/fallback distillation of a master dwarf's verified patterns into an apprentice's habits. */
export function distillMentorHabits(master, apprentice) {
  const mHabits = String(master?.routine?.habits ?? '').trim()
  const aHabits = String(apprentice?.routine?.habits ?? '').trim()
  const firstMaster = String(master?.name ?? 'Master').split(' ')[0]
  const survival = 'if (ctx.hunger >= 9 && ctx.stock.meal + ctx.stock.ale + ctx.stock.mushroom > 0) return ctx.eat()'
  const lines = [`// Guild lineage mentored by ${firstMaster}`]
  if (!mHabits.includes('ctx.hunger >= 9')) lines.push(survival)
  const mLines = mHabits.split('\n').filter((l) => l.trim().length > 0)
  for (const line of mLines) {
    if (lines.length < 16) lines.push(line)
  }
  // Append non-duplicate short guard lines from apprentice if room remains
  if (aHabits && aHabits !== mHabits && lines.length < 14) {
    const existing = new Set(lines.map((l) => l.trim()))
    const extra = aHabits
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('//') && !existing.has(l))
    if (extra.length && lines.length + extra.length <= 18) {
      lines.push(`// ${String(apprentice?.name ?? 'Apprentice').split(' ')[0]}'s own craft`)
      for (const l of extra) lines.push(l)
    }
  }
  return lines.join('\n')
}

/**
 * Hold a Tavern Mentorship Session: distill `master`'s verified concurrency/logistics habit patterns into
 * `apprentice`'s codebase via Tinker (or deterministic fallback offline) + full TypeScript & behavioral rehearsal,
 * recording a visible Guild Code Lineage.
 */
export async function mentorSession(s, master, apprentice, mind, { auto = false } = {}) {
  const checkPair = resolveMentorPair(s, master?.id, { masterId: master?.id, apprenticeId: apprentice?.id, auto })
  if (!checkPair.ok) return { ok: false, error: checkPair.error }
  const { bond } = checkPair
  if (apprentice.mentoring) return { ok: false, error: `${apprentice.name} is already in a mentorship session.` }
  apprentice.mentoring = true
  try {
    const masterHabits = String(master.routine?.habits ?? '').trim()
    const before = String(apprentice.routine?.habits ?? '').trim()
    const orders = [...s.orders, ...apprentice.orders].sort((a, b) => a.t - b.t).map((o) => o.text)
    const activeOrder = orders.at(-1) ?? null

    let candidateHabits = ''
    let note = ''
    let rehearsal = null

    if (typeof mind?.mentorSynthesize === 'function') {
      const custom = await mind.mentorSynthesize({ s, master, apprentice, masterHabits, apprenticeHabits: before, orders })
      candidateHabits = String(custom?.habits ?? custom?.code ?? '').trim()
      note = String(custom?.note ?? '').trim()
    } else if (!mind?.offline && mind?.scheduler) {
      try {
        const res = await mind.scheduler.run(
          'mentor',
          {
            master: card(master),
            masterHabits,
            apprentice: card(apprentice),
            apprenticeHabits: before,
            orders,
            order: activeOrder,
          },
          { tier: mind.coder ?? 'local', priority: auto ? STORY : URGENT },
        )
        if (res?.ok && res?.value?.habits) {
          candidateHabits = String(res.value.habits).trim()
          note = String(res.value.note ?? '').trim()
          rehearsal = res.rehearsal ?? null
        }
      } catch {
        // Fall through to verified deterministic distillation if Tinker call errors
      }
    }

    if (!candidateHabits) {
      candidateHabits = distillMentorHabits(master, apprentice)
      note = `Learned ${master.name.split(' ')[0]}’s guild craft over ale.`
    }

    const ver = await verifyHabits(candidateHabits, { before, change: false, order: activeOrder })
    if (!ver.ok) {
      // Fall back to direct master habits (already verified) if distilled merge tripped an edge case
      const fallback = distillMentorHabits(master, { name: apprentice.name, routine: null })
      const verFb = await verifyHabits(fallback, { before, change: false, order: activeOrder })
      if (!verFb.ok) {
        return { ok: false, error: ver.problems[0] || 'Mentored habits failed behavioral rehearsal.', problems: ver.problems }
      }
      candidateHabits = fallback
      rehearsal = { results: verFb.results, orderVerified: verFb.orderVerified, order: activeOrder }
    } else if (!rehearsal) {
      rehearsal = { results: ver.results, orderVerified: ver.orderVerified, order: activeOrder }
    }

    const diff = diffLines(before, candidateHabits)
    const version = (apprentice.history?.length ?? 0) + 1
    const patterns = extractHabitPatterns(candidateHabits)
    const generation = (master.lineage?.generation ?? 0) + 1
    const cleanNote = (note || `Learned ${master.name.split(' ')[0]}’s guild craft.`).slice(0, 80)

    const rev = {
      version,
      t: s.t,
      day: dayOf(s.t),
      author: 'mentorship',
      accepted: true,
      failed: false,
      habits: candidateHabits,
      before,
      diff,
      note: cleanNote,
      reason: 'mentorship',
      mentorId: master.id,
      mentorName: master.name,
      patterns,
      generation,
      order: activeOrder,
      attempts: 1,
      rehearsal,
    }
    apprentice.history.push(rev)
    apprentice.routine = { habits: candidateHabits, code: compose(candidateHabits), since: s.t, version }
    apprentice.state = {}
    apprentice.writing = null
    apprentice.lineage = {
      masterId: master.id,
      masterName: master.name,
      masterColor: master.color,
      masterVersion: master.routine?.version ?? 1,
      guildTitle: guildRoleOf(master).title,
      generation,
      patterns,
      mentoredAt: s.t,
      day: dayOf(s.t),
    }
    ;(apprentice._mentoredBy ??= {})[master.id] = s.t

    // Skill apprenticeship transfer + social camaraderie boost
    const topMasterSkill = guildRoleOf(master).skill
    if (topMasterSkill && apprentice.skills?.[topMasterSkill] != null) {
      apprentice.skills[topMasterSkill] = Math.min(10, Math.round((apprentice.skills[topMasterSkill] + 0.4) * 10) / 10)
    }
    adjustBond(s, master, apprentice, 0.8, 'tavern mentorship session')

    const edge = {
      id: 'lin' + ++s.serial,
      masterId: master.id,
      masterName: master.name,
      masterColor: master.color,
      apprenticeId: apprentice.id,
      apprenticeName: apprentice.name,
      apprenticeColor: apprentice.color,
      bond,
      patterns,
      generation,
      version,
      note: cleanNote,
      t: s.t,
      day: dayOf(s.t),
    }
    ;(s.lineages ??= []).push(edge)
    if (s.lineages.length > 32) s.lineages.splice(0, s.lineages.length - 32)

    const { added, removed, compact } = summarizeDiff(diff)
    speak(s, apprentice, cleanNote)
    addPopup(s, `★ Mentored by ${master.name.split(' ')[0]}!`, apprentice.x, apprentice.y, 'code')
    chronicle(
      s,
      `Tavern Mentorship: ${master.name} mentored ${apprentice.name} (Gen ${generation}${patterns.length ? ` · ${patterns.slice(0, 3).join(', ')}` : ''}) — “${cleanNote}”`,
      'routine',
    )
    pushCodingEvent(s, {
      kind: 'swap',
      stage: 'swapped',
      dwarfId: apprentice.id,
      dwarfName: apprentice.name,
      color: apprentice.color,
      trigger: `mentorship:${master.name.split(' ')[0]}`,
      version,
      note: cleanNote,
      added,
      removed,
      diff: compact,
      rehearsalPassed: rehearsal.results?.filter((x) => x.ok).length ?? 0,
      rehearsalTotal: rehearsal.results?.length ?? 0,
    })
    return { ok: true, master: master.name, apprentice: apprentice.name, bond, patterns, generation, lineage: apprentice.lineage, edge, revision: rev, diff, rehearsal }
  } finally {
    apprentice.mentoring = false
  }
}

// --- living ---------------------------------------------------------------------------------------------
/** Apply answers that arrived, start the morning when it is due, monitor live coding triggers, and let every dwarf's program run. */
export async function live(s, mind) {
  const { scheduler } = mind
  const lives = livesOf(s, {
    ask(d, { question, options, evidence }) {
      const key = `ask:${d.id}:${s.t}:${(s.asked = (s.asked ?? 0) + 1)}`
      d.pondering.key = key
      scheduler.request(key, 'judgment', { dwarf: card(d), question, options, situation: situation(s, d), evidence }, { priority: NEAR, since: s.t })
    },
  })
  for (const [key, outcome] of scheduler.take()) settle(s, key, outcome, mind)
  if (s.dawn) morning(s, mind)
  if (s.dilemmaDue && !s.dilemma && !s.dilemmaPending) triggerDilemma(s, mind)
  for (const id of s.arrivals ?? []) rewrite(s, s.dwarves.find((d) => d.id === id), mind, STORY, 'arrival')
  s.arrivals = []
  // Continuous autonomous mid-day live code-writing monitor (non-blocking, rate-limited per dwarf)
  if ((!mind.offline || typeof mind.liveSynthesize === 'function') && s.t % 12 === 0) {
    for (const d of s.dwarves) {
      if (d.dead || d.writing) continue
      const trig = detectLiveCodingTrigger(s, d)
      if (!trig) continue
      trig.mark()
      void triggerLiveCoding(s, d, mind, trig.trigger, {
        detail: trig.detail,
        request: trig.request,
        cooldownMs: mind.liveCooldownMs ?? 12000,
      }).catch(() => {})
      break // trigger at most one new live synthesis per monitor beat
    }
  }
  // Automatic Tavern Mentorship Sessions: bonded allies (>= 4) near a built tavern distill high-performing habits
  if (s.t % 36 === 0 && s.stations.some((st) => st.built && st.kind === 'tavern')) {
    const alive = s.dwarves.filter((d) => !d.dead && !d.writing && !d.mentoring)
    let startedMentor = false
    for (const master of alive) {
      const perf = evaluateDwarfPerformance(master)
      if (!perf.highPerforming) continue
      if (!nearTavern(s, master.x, master.y, 8)) continue
      for (const apprentice of alive) {
        if (apprentice === master) continue
        if (getBond(s, master.id, apprentice.id) < 4) continue
        if (!nearTavern(s, apprentice.x, apprentice.y, 8)) continue
        if ((apprentice.routine?.habits ?? '').trim() === (master.routine?.habits ?? '').trim()) continue
        const last = apprentice._mentoredBy?.[master.id] ?? -9999
        if (s.t - last < DAY) continue
        void mentorSession(s, master, apprentice, mind, { auto: true }).catch(() => {})
        startedMentor = true
        break
      }
      if (startedMentor) break
    }
  }
  await lives.step()
}

function settle(s, key, outcome, mind) {
  const [kind, id] = key.split(':')
  const d = s.dwarves.find((x) => x.id === id)
  if (kind === 'ask') {
    if (!d || d.pondering?.key !== key) return
    livesOf(s).answer(d, outcome.answer?.value ?? d.pondering.options[0], outcome.answer?.probabilities ?? null)
    return
  }
  if (kind === 'dilemma') {
    if (s.dilemmaPending === key) s.dilemmaPending = null
    if (!s.dilemma) {
      const dil = outcome.error || !outcome.answer?.title ? fallbackDilemma(holdChronicle(s)) : outcome.answer
      setDilemma(s, dil)
    }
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
    if (d.writing !== key) return
    d.writing = null
    const order = d.writingOrder ?? null
    d.writingOrder = null
    const before = d.routine?.habits ?? ''
    const version = (d.history?.length ?? 0) + 1
    const result = outcome.answer
    if (outcome.error || !result?.ok) {
      const why = outcome.error?.message ?? result?.problems?.[0] ?? 'no routine'
      if (d.writingReason !== 'first routine') unique(d.report.errors, 'The rewrite did not pass its checks: ' + why)
      const draft = result?.value?.habits ?? ''
      d.history.push({
        version,
        t: s.t,
        day: dayOf(s.t),
        author: 'tinker',
        accepted: false,
        failed: true,
        habits: draft,
        before,
        diff: draft ? diffLines(before, draft) : [],
        problems: result?.problems ?? [why],
        reason: d.writingReason,
        order,
        rehearsal: result?.rehearsal ?? null,
      })
      knowledgeLedgerOf(s).record({
        key: `rehearsal:reject:${d.id}:${String(why).slice(0, 40)}`,
        category: 'rehearsal',
        rule: `Avoid rehearsal failure: ${String(why).slice(0, 150)}`,
        evidence: `Day ${dayOf(s.t)} · ${d.name.split(' ')[0]}`,
        scoreDelta: -1,
        author: d.name.split(' ')[0],
        outcome: 'rejected',
        tags: ['rehearsal'],
      })
      return
    }
    const newHabits = result.value.habits
    const diff = diffLines(before, newHabits)
    d.history.push({
      version,
      t: s.t,
      day: dayOf(s.t),
      author: 'tinker',
      accepted: true,
      failed: false,
      habits: newHabits,
      before,
      diff,
      note: result.value.note,
      reason: d.writingReason,
      order,
      attempts: result.attempts,
      rehearsal: result.rehearsal ?? null,
    })
    const passedChecks = result.rehearsal?.results?.filter((x) => x.ok).length ?? 0
    knowledgeLedgerOf(s).record({
      key: `rehearsal:charter:${d.id}:v${version}`,
      category: d.writingReason === 'review' ? 'dawn' : 'rehearsal',
      rule: result.value.note || `Verified charter update for ${d.name.split(' ')[0]}`,
      evidence: `v${version} · ${passedChecks} rehearsal checks passed`,
      scoreDelta: result.rehearsal?.orderVerified ? 4 : 2,
      author: d.name.split(' ')[0],
      outcome: 'verified',
      tags: [d.writingReason || 'charter'],
    })
    d.routine = { habits: newHabits, code: compose(newHabits), since: s.t, version }
    d.state = {}
    d.unheeded = []
    const { added, removed, compact } = summarizeDiff(diff)
    pushCodingEvent(s, {
      kind: 'swap',
      stage: 'swapped',
      dwarfId: d.id,
      dwarfName: d.name,
      color: d.color,
      trigger: d.writingReason || 'charter',
      version,
      note: result.value.note,
      added,
      removed,
      diff: compact,
      rehearsalPassed: result.rehearsal?.results?.filter((x) => x.ok).length ?? 0,
      rehearsalTotal: result.rehearsal?.results?.length ?? 0,
    })
    speak(s, d, result.value.note)
    chronicle(s, `${d.name} takes up a new routine: “${result.value.note}”`, 'routine')
    return
  }
  if (kind === 'answer') {
    if (outcome.answer) speak(s, d, outcome.answer)
  }
}

export function rewrite(s, d, mind, priority, reason, customPrompt = null) {
  if (!d || d.dead || mind.offline || d.writing) return false
  const key = `charter:${d.id}:${s.t}:${(s.rewrote = (s.rewrote ?? 0) + 1)}`
  d.writing = key
  d.writingReason = reason
  const orders = [...s.orders, ...d.orders].sort((a, b) => a.t - b.t).map((o) => o.text)
  const orderText = customPrompt ? String(customPrompt).trim() : reason === 'order' ? (orders.at(-1) ?? null) : null
  d.writingOrder = orderText
  const baseRequest = customPrompt
    ? `Carry out this directive: "${orderText}".`
    : reason === 'order'
      ? `Carry out the newest order: "${orderText}".`
      : reason === 'review'
        ? 'Yesterday went badly, as report shows. Change the habits so it does not happen again.'
        : reason === 'evolve'
          ? `Improve ${d.name.split(' ')[0]}'s habits for their trait (${d.trait}) and current hold conditions.`
          : `Write ${d.name.split(' ')[0]}'s first habits: two to four rules that show their trait, ${d.trait}.`
  const playbook = knowledgeLedgerOf(s).digest(420)
  const request = playbook ? `${baseRequest}\n\n${playbook}` : baseRequest
  mind.scheduler.request(
    key,
    'charter',
    { dwarf: card(d), request, habits: d.routine?.habits ?? '', orders, report: sentences(d.report, d), order: orderText },
    { tier: mind.coder, priority, since: s.t },
  )
  return true
}

/**
 * Direct Code Forge editor / rehearsal endpoint logic: type-checks and runs all 5 base rehearsals + order check.
 * When `dryRun` is true, returns the full verification report & diff without modifying the dwarf.
 */
export async function applyHabits(s, d, habits, { note = 'Habits forged by the overseer.', order = null, author = 'overseer', dryRun = false } = {}) {
  if (!d || d.dead) return { ok: false, problems: ['Dwarf is not available.'], rehearsal: null, diff: [] }
  const before = d.routine?.habits ?? ''
  const trimmed = String(habits ?? '').trim()
  const activeOrder = order ?? ([...s.orders, ...d.orders].sort((a, b) => a.t - b.t).at(-1)?.text ?? null)
  const ver = await verifyHabits(trimmed, { before, change: false, order: activeOrder })
  const diff = diffLines(before, trimmed)
  const rehearsal = { results: ver.results, orderVerified: ver.orderVerified, order: activeOrder }
  if (dryRun || !ver.ok) {
    if (!ver.ok && !dryRun) {
      knowledgeLedgerOf(s).record({
        key: `rehearsal:forge-reject:${d.id}:${String(ver.problems[0] || '').slice(0, 40)}`,
        category: 'rehearsal',
        rule: `Rehearsal rejected draft: ${String(ver.problems[0] || 'check failed').slice(0, 150)}`,
        evidence: `Code Forge · ${d.name.split(' ')[0]}`,
        scoreDelta: -1,
        author: d.name.split(' ')[0],
        outcome: 'rejected',
        tags: ['rehearsal', 'forge'],
      })
    }
    return { ok: ver.ok, problems: ver.problems, rehearsal, diff }
  }
  const version = (d.history?.length ?? 0) + 1
  const cleanNote = String(note || 'Habits forged by the overseer.').trim().slice(0, 80)
  const rev = {
    version,
    t: s.t,
    day: dayOf(s.t),
    author,
    accepted: true,
    failed: false,
    habits: trimmed,
    before,
    diff,
    note: cleanNote,
    reason: 'forge',
    order: activeOrder,
    attempts: 1,
    rehearsal,
  }
  d.history.push(rev)
  d.routine = { habits: trimmed, code: compose(trimmed), since: s.t, version }
  d.state = {}
  d.writing = null
  if (ver.orderVerified || !activeOrder) d.unheeded = []
  const passedCount = rehearsal.results?.filter((x) => x.ok).length ?? 0
  knowledgeLedgerOf(s).record({
    key: `rehearsal:forge:${d.id}:v${version}`,
    category: 'rehearsal',
    rule: cleanNote,
    evidence: `v${version} · ${passedCount}/${rehearsal.results?.length ?? 0} rehearsals passed`,
    scoreDelta: ver.orderVerified ? 4 : 2,
    author: d.name.split(' ')[0],
    outcome: 'verified',
    tags: ['rehearsal', author],
  })
  const { added, removed, compact } = summarizeDiff(diff)
  pushCodingEvent(s, {
    kind: 'swap',
    stage: 'swapped',
    dwarfId: d.id,
    dwarfName: d.name,
    color: d.color,
    trigger: author === 'overseer' ? 'code-forge' : author,
    version,
    note: cleanNote,
    added,
    removed,
    diff: compact,
    rehearsalPassed: rehearsal.results?.filter((x) => x.ok).length ?? 0,
    rehearsalTotal: rehearsal.results?.length ?? 0,
  })
  speak(s, d, cleanNote)
  chronicle(s, `${d.name} takes up a new routine: “${cleanNote}”`, 'routine')
  return { ok: true, revision: rev, rehearsal, diff }
}

/** Roll back a dwarf's habits to a specific accepted version, or the previous accepted revision (or founders). */
export function rollbackHabits(s, d, targetVersion = null) {
  if (!d || d.dead) return { ok: false, error: 'Dwarf is not available.' }
  const accepted = (d.history ?? []).filter((h) => !h.failed && h.habits !== undefined)
  let target = null
  if (targetVersion != null) {
    target = accepted.find((h) => h.version === Number(targetVersion))
    if (!target) return { ok: false, error: `Version ${targetVersion} not found.` }
  } else {
    const currentHabits = d.routine?.habits ?? ''
    // Pick the most recent accepted revision whose habits differ from current, or revert to founders if only one exists.
    for (let i = accepted.length - 1; i >= 0; i--) {
      if (accepted[i].habits !== currentHabits) {
        target = accepted[i]
        break
      }
    }
  }
  const before = d.routine?.habits ?? ''
  const restoredHabits = target ? target.habits : ''
  const version = (d.history?.length ?? 0) + 1
  const note = target ? `Rolled back to v${target.version ?? '?'}.` : 'Returned to the founders’ ways.'
  const rev = {
    version,
    t: s.t,
    day: dayOf(s.t),
    author: 'rollback',
    accepted: true,
    failed: false,
    habits: restoredHabits,
    before,
    diff: diffLines(before, restoredHabits),
    note,
    reason: 'rollback',
    restoredFrom: target?.version ?? 0,
    attempts: 1,
    rehearsal: target?.rehearsal ?? null,
  }
  d.history.push(rev)
  d.routine = restoredHabits ? { habits: restoredHabits, code: compose(restoredHabits), since: s.t, version } : null
  d.state = {}
  d.writing = null
  speak(s, d, note)
  chronicle(s, `${d.name} reverted their habits (${note})`, 'routine')
  return { ok: true, habits: restoredHabits, version, revision: rev }
}

function morning(s, mind) {
  const { day, reports } = s.dawn
  s.dawn = null
  const ledger = knowledgeLedgerOf(s)
  let totalWounds = 0
  let totalCollisions = 0
  for (const d of s.dwarves) {
    const r = reports[d.id]
    if (r) {
      totalWounds += r.wounds ?? 0
      totalCollisions += r.collisions ?? 0
    }
    if (d._lcMarks) {
      d._lcMarks.collisions = 0
      d._lcMarks.idle = 0
      d._lcMarks.wounds = 0
      d._lcMarks.errors = 0
    }
  }
  const bn = analyzeBottleneck(s)
  if (totalWounds > 0) {
    ledger.record({
      key: `dawn:raid:day${day}`,
      category: 'raid',
      rule: 'Post crawler alerts early and group defenders near lit braziers and ballistas before nightfall.',
      evidence: `Dawn ${day} debrief · ${totalWounds} wounds overnight`,
      scoreDelta: 3,
      author: 'Steward',
      outcome: 'verified',
      tags: ['dawn', 'raid'],
    })
  }
  if (totalCollisions > 0) {
    ledger.record({
      key: `dawn:locks:day${day}`,
      category: 'dawn',
      rule: 'Partition veins and workshops across dwarves to avoid crowded dig tiles and stalled hauls.',
      evidence: `Dawn ${day} debrief · ${totalCollisions} collisions`,
      scoreDelta: 2,
      author: 'Steward',
      outcome: 'verified',
      tags: ['dawn', 'logistics'],
    })
  }
  if (bn?.stationBuilt && bn.missingInput) {
    ledger.record({
      key: `dawn:supply:${bn.recipe}:${bn.missingInput}`,
      category: 'dawn',
      rule: `Keep ${bn.station} stocked with ${bn.missingInput} so ${bn.recipe} production keeps flowing.`,
      evidence: `Dawn ${day} · wealth ${wealth(s)}`,
      scoreDelta: 3,
      author: 'Steward',
      outcome: 'verified',
      tags: ['dawn', 'supply'],
    })
  } else {
    ledger.record({
      key: `dawn:progress:day${day}`,
      category: 'dawn',
      rule: `Hold reached ${wealth(s)} wealth entering Day ${day}; keep relics, ale, and runic gear moving.`,
      evidence: `Dawn ${day} census`,
      scoreDelta: 2,
      author: 'Steward',
      outcome: 'verified',
      tags: ['dawn'],
    })
  }
  const c = census(s)
  if (mind.offline) s.plan = { priorities: stewardRule(c), note: '' }
  else mind.scheduler.request(`steward:all:${day}`, 'steward', { census: c }, { tier: mind.architect ?? mind.coder ?? 'local', priority: STORY, since: s.t })
  for (const d of s.dwarves) {
    const report = reports[d.id]
    if (d.dead || !report || !troubled(report, d) || mind.offline) continue
    d.yesterday = sentences(report, d)
    mind.scheduler.request(`review:${d.id}:${day}`, 'review', { dwarf: card(d), report: d.yesterday, orders: [...s.orders, ...d.orders].map((o) => o.text) }, { tier: 'local', priority: STORY, since: s.t })
  }
}

/** The founders write their own routines from their traits once the hold opens. */
export function awaken(s, mind) {
  for (const d of s.dwarves) if (!d.routine && !d.dead) rewrite(s, d, mind, IDLE, 'first routine')
}

const SHOWCASE_HABITS = [
  {
    note: 'Mutex-locked vein mining & roof-stress pillar watch.',
    habits: `// Mutex-locked vein mining & structural safety watch
if (ctx.hunger < 8 && ctx.threats.length === 0) {
  const inst = ctx.flow.instability()
  const pillar = ctx.sites.find((s) => s.kind === 'pillar' && s.ready)
  if (pillar && ctx.locks.acquire('site:' + pillar.id, 36)) {
    ctx.board.post('hazards', { pillar: pillar.id, stress: inst.max })
    return ctx.build(pillar)
  }
  for (const spot of ctx.digs) {
    if (ctx.locks.acquire('dig:' + spot.id, 32)) {
      ctx.board.post('mining', { tile: spot.id, dist: ctx.flow.distance(spot.x, spot.y) })
      return ctx.dig(spot)
    }
  }
}`,
  },
  {
    note: 'Bottleneck-driven crafting & tavern ale pipeline.',
    habits: `// Supply-chain bottleneck crafter with workshop mutexes
if (ctx.hunger < 8 && ctx.threats.length === 0) {
  const bn = ctx.logistics.bottleneck()
  const st = ctx.stations.find((x) => x.kind === bn.station && x.canMake.includes(bn.recipe))
  if (st && ctx.locks.acquire('station:' + st.id, 40)) {
    ctx.board.post('forge-queue', { recipe: bn.recipe, rate: bn.projectedWealthPerTick })
    return ctx.craft(st, bn.recipe)
  }
  const tav = ctx.stations.find((x) => x.kind === 'tavern' && x.canMake.includes('ale'))
  if (tav && ctx.stock.ale < 2 && ctx.locks.acquire('station:' + tav.id, 36)) return ctx.brew(tav)
}`,
  },
  {
    note: 'Priority relic, gem & ore hauling via the hold blackboard.',
    habits: `// Priority relic, gem & ore hauling with spatial locks
if (ctx.hunger < 8 && ctx.threats.length === 0) {
  const prio = ctx.loose.find((it) => it.kind === 'relic' || it.kind === 'gem' || it.kind === 'ore')
  if (prio && ctx.locks.acquire('haul:' + prio.id, 28)) {
    ctx.board.post('haul-drops', { kind: prio.kind, dist: ctx.flow.distance(prio.x, prio.y) })
    return ctx.haul(prio)
  }
}`,
  },
]

/**
 * Configure a fresh hold into an immediately active Autonomous Showcase:
 * digs marked into rich veins, core workshops built, starter goods stocked, sworn-ally bonds ready for
 * Tavern Mentorship, verified ctx.locks/ctx.logistics/ctx.flow/ctx.board habits applied, and live coding engaged.
 */
export async function setupShowcaseHold(s, mind) {
  // Mark rich dig seams east, north, and west of the Great Hall
  markRect(s, 32, 24, 37, 27, true)
  markRect(s, 27, 17, 29, 23, true)
  markRect(s, 18, 25, 21, 27, true)

  // Place & pre-build core Great Hall workshops plus a ready Support Pillar site
  for (const [kind, x, y, built] of [
    ['mason', 29, 25, true],
    ['forge', 31, 25, true],
    ['kitchen', 24, 25, true],
    ['tavern', 27, 25, true],
    ['brazier', 28, 27, true],
    ['pillar', 28, 24, false],
  ]) {
    const st = placeSite(s, kind, x, y)
    if (st && built) st.built = true
  }

  // Stock starter crafting inputs and drop nearby loose veins so haulers & crafters jump straight in
  const dropPile = (kind, n) => {
    for (let k = 0; k < n; k++) item(s, kind, 23 + (k % 4), 27 + (Math.floor(k / 4) % 3))
  }
  dropPile('stone', 4)
  dropPile('ore', 3)
  dropPile('gem', 2)
  dropPile('wood', 4)
  dropPile('mushroom', 4)
  item(s, 'ore', 30, 26)
  item(s, 'gem', 31, 26)

  // Seed sworn-ally friendship so Tavern Mentorship is ready to watch
  if (s.dwarves[0] && s.dwarves[1]) {
    adjustBond(s, s.dwarves[0], s.dwarves[1], 4.5, 'sworn guild partners')
  }

  // Apply verified concurrency & logistics starter habits (populates Observatory + Code Forge diffs immediately)
  const applied = []
  for (let i = 0; i < SHOWCASE_HABITS.length && i < s.dwarves.length; i++) {
    const d = s.dwarves[i]
    const spec = SHOWCASE_HABITS[i]
    const res = await applyHabits(s, d, spec.habits, { note: spec.note, author: 'showcase' })
    applied.push({ id: d.id, ok: res.ok })
  }

  s.did = { dig: true, mason: true, forge: true, speak: true }
  chronicle(s, 'Autonomous Hold Showcase activated — Live Coding & Logistics Observatory online.', 'milestone')

  // Kick off live Tinker synthesis on the 4th dwarf if model is online
  const coder = s.dwarves[3] ?? s.dwarves[0]
  if (coder && !mind?.offline) {
    void triggerLiveCoding(s, coder, mind, 'supply_bottleneck', {
      detail: 'Showcase live synthesis: optimize crafting & mutex mining',
      request: 'Write concise habits using ctx.locks, ctx.logistics.bottleneck(), and ctx.board to coordinate jewel/ingot production and avoid claim collisions.',
      force: true,
    }).catch(() => {})
  }
  return { ok: true, applied, liveCoding: Boolean(coder && !mind?.offline), focusDwarfId: coder?.id ?? s.dwarves[0]?.id ?? null }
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
    const place = await scheduler.run('mark', { words, landmarks: Object.keys(landmarks(s, cursor)) }, { tier: mind.architect ?? mind.coder ?? 'local' })
    const r = resolvePlace(s, place, cursor)
    if (route === 'build' || place.structure !== 'none') {
      const kind = place.structure === 'none' ? 'bed' : place.structure
      const st = placeSite(s, kind, r.cx, r.cy)
      return st ? { kind: 'build', text: `A ${kind} site is marked near ${place.landmark}.`, at: [st.x, st.y] } : { kind: 'build', text: 'There is no open floor there.' }
    }
    const n = markRect(s, r.x0, r.y0, r.x1, r.y1) + markTunnel(s, r.cx, r.cy)
    return { kind: 'dig', text: n ? `${n} tiles marked ${place.direction === 'here' ? 'at' : place.direction + ' of'} ${place.landmark}.` : 'There is no rock to dig there.', at: [r.cx, r.cy] }
  }
  if (!alive.length) return { kind: 'unheard', text: 'No dwarf is left to hear you.' }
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
  if (!d) return { kind: 'unheard', text: 'No dwarf is left to answer.' }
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
