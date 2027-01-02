// Programmatic Kingdom Codebases, Strategic Rehearsal Harness, and Tinker API Orchestrator.
// Every kingdom (House Aurelia + 3 rivals) runs live versioned TypeScript doctrines in Native V8,
// suspending into Tinker Fast (scored logprobs) for `ctx.decide(...)` and evolving code through
// Tinker Architect + `semanticRepair` + `verifyBehavior`.

import { readFileSync } from 'node:fs'
import { loadVirtualNatlang } from '@natlang/node'
import { semanticRepair } from '@natlang/node/std'
import { run } from '../routines/sandbox.mjs'
import {
  createCodebaseStore,
  createLiveCodingLoop,
  createKnowledgeLedger,
  verifyBehavior,
  diffLines as computeLineDiff,
  createTelemetryBus,
} from '../routines/harness.mjs'
import { createScheduler, URGENT, NEAR, STORY } from '../routines/scheduler.mjs'
import { tinkerFastTier, tinkerArchitectTier, decided, probeTinkerHealth } from '../routines/tiers.mjs'
import {
  COLS,
  ROWS,
  KINGDOM_IDS,
  RIVAL_IDS,
  KINGDOM_META,
  SEASON_RULES,
  UNIT_STATS,
  BUILDING_STATS,
  TECH_CATALOG,
  TECH_IDS,
  WONDER_CATALOG,
  WONDER_IDS,
  SPY_COSTS,
  CARAVAN_COST,
  SECRET_PACT_COST,
  MERCENARY_BASE_COST,
  AUCTION_CATALOG,
  CONGRESS_CATALOG,
  createWorld,
  getSeasonName,
  mercenaryCostFor,
  spyCostFor,
  freeCitySwayCost,
  buildSovereignObservation,
  buildAuctionView,
  buildCongressView,
  getVisibleSecretPacts,
  getActiveDecree,
  spawnAuctionForSeason,
  spawnCongressForSeason,
  computePayoffMatrix,
  computeCoalitionThreat,
  computeWinterForecast,
  computeRoiTable,
  buildKingdomAnalytics,
  executeOrder,
  resolveEmissaryChoice,
  advanceSeasonEconomy,
  getTreaty,
  setTreaty,
  recomputeCrownPoints,
  checkVictory,
  clamp,
} from './world.mjs'

const readText = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

export const SOVEREIGN_CONTRACT = readText('./sovereign.d.ts')

const mindTypes = readText('./mind/types.ts')
const loadNl = (name) =>
  loadVirtualNatlang({ 'types.ts': mindTypes, [name + '.nl']: readText(`./mind/${name}.nl`) }, name + '.nl')

export const mindFns = {
  judgment: loadNl('judgment'),
  diplomacy: loadNl('diplomacy'),
  emissary: loadNl('emissary'),
  vizier_forge: loadNl('vizier_forge'),
  rival_adapt: loadNl('rival_adapt'),
  chronicle: loadNl('chronicle'),
}

export function isModelDisabled() {
  const v = String(process.env.VERDANT_MODEL ?? process.env.NATLANG_GAME_MODEL ?? '').toLowerCase()
  return v === 'off' || v === '0' || v === 'false' || v === 'none'
}

export function cleanDoctrineCode(raw) {
  let text = String(raw || '').trim()
  const fence = text.match(/```(?:ts|typescript|js|javascript)?\s*([\s\S]*?)```/i)
  if (fence) text = fence[1].trim()
  // Strip accidental function wrapper if a model emits one
  const fnMatch = text.match(/^(?:export\s+)?async\s+function\s+\w+\s*\([^)]*\)(?:\s*:\s*[^{]+)?\s*\{([\s\S]*)\}\s*$/)
  if (fnMatch) text = fnMatch[1].trim()
  return text
}

export function composeDoctrine(body) {
  return `const __explicit: any = await (async () => {\n${body}\n})();\nconst __queued = ctx.orders();\nreturn __queued.length ? __queued : (Array.isArray(__explicit) ? __explicit : __explicit ? [__explicit] : []);`
}

// Installed inside Native V8 guest — MUST stay 100% self-contained with zero outer closures!
export function installSovereignHelpers(ctx) {
  const COLS_G = 14
  const ROWS_G = 10
  const EVEN_DIRS = [
    [1, 0],
    [0, -1],
    [-1, -1],
    [-1, 0],
    [-1, 1],
    [0, 1],
  ]
  const ODD_DIRS = [
    [1, 0],
    [1, -1],
    [0, -1],
    [-1, 0],
    [0, 1],
    [1, 1],
  ]
  const byKey = new Map()
  for (const h of ctx.hexes || []) byKey.set(h.q + ',' + h.r, h)

  const hexDist = (q1, r1, q2, r2) => {
    const x1 = q1 - ((r1 - (r1 & 1)) >> 1)
    const z1 = r1
    const y1 = -x1 - z1
    const x2 = q2 - ((r2 - (r2 & 1)) >> 1)
    const z2 = r2
    const y2 = -x2 - z2
    return Math.max(Math.abs(x1 - x2), Math.abs(y1 - y2), Math.abs(z1 - z2))
  }

  const neighbors = (q, r) => {
    const dirs = (r & 1) === 1 ? ODD_DIRS : EVEN_DIRS
    const out = []
    for (let i = 0; i < dirs.length; i++) {
      const nq = q + dirs[i][0]
      const nr = r + dirs[i][1]
      if (nq >= 0 && nq < COLS_G && nr >= 0 && nr < ROWS_G) out.push({ q: nq, r: nr })
    }
    return out
  }

  const stepToward = (fromQ, fromR, toQ, toR) => {
    if (fromQ === toQ && fromR === toR) return null
    const startKey = fromQ + ',' + fromR
    const targetKey = toQ + ',' + toR
    const queue = [{ q: fromQ, r: fromR, first: null }]
    const visited = new Set([startKey])
    let best = null
    let bestD = hexDist(fromQ, fromR, toQ, toR)
    while (queue.length > 0) {
      const cur = queue.shift()
      const nbrs = neighbors(cur.q, cur.r).sort((a, b) => hexDist(a.q, a.r, toQ, toR) - hexDist(b.q, b.r, toQ, toR))
      for (let i = 0; i < nbrs.length; i++) {
        const n = nbrs[i]
        const k = n.q + ',' + n.r
        if (visited.has(k)) continue
        const tile = byKey.get(k)
        if (!tile || !tile.passable) continue
        visited.add(k)
        const first = cur.first || { q: n.q, r: n.r }
        if (k === targetKey) return first
        const d = hexDist(n.q, n.r, toQ, toR)
        if (d < bestD) {
          bestD = d
          best = first
        }
        queue.push({ q: n.q, r: n.r, first })
      }
    }
    return best
  }

  const queue = []
  const push = (order) => {
    queue.push(order)
    return order
  }

  // Deep-clone helper so doctrines cannot mutate shared analytics snapshots
  const cloneVal = (v) => JSON.parse(JSON.stringify(v))
  const analytics = ctx._analytics || null
  if (ctx._analytics !== undefined) delete ctx._analytics
  const auctionData = ctx._auctions || { active: null, history: [] }
  if (ctx._auctions !== undefined) delete ctx._auctions
  const congressData = ctx._congress || { proposal: null, activeDecree: null, history: [] }
  if (ctx._congress !== undefined) delete ctx._congress
  const secretPactsData = Array.isArray(ctx._secretPacts) ? ctx._secretPacts : []
  if (ctx._secretPacts !== undefined) delete ctx._secretPacts

  const validRivalIds = (ctx.rivals || []).map((r) => r.id)

  ctx.gameTheory = {
    payoffMatrix(rivalId) {
      const id = String(rivalId || '')
      if (id === ctx.kingdom?.id) {
        throw Error(
          `Pass a rival kingdom ID (not your own "${id}") to ctx.gameTheory.payoffMatrix(rivalId). Valid rivals: ${validRivalIds.join(', ')}.`,
        )
      }
      if (!analytics?.payoffs?.[id]) {
        throw Error(
          `Unknown rivalId "${id}" for ctx.gameTheory.payoffMatrix(rivalId). Valid rivals: ${validRivalIds.join(', ')}.`,
        )
      }
      return cloneVal(analytics.payoffs[id])
    },
    allPayoffs() {
      if (!analytics?.payoffs) return []
      return validRivalIds.map((id) => cloneVal(analytics.payoffs[id])).filter(Boolean)
    },
    coalitionThreat() {
      return cloneVal(analytics?.coalitionThreat || null)
    },
  }

  ctx.logistics = {
    winterForecast() {
      return cloneVal(analytics?.winterForecast || null)
    },
  }

  ctx.economics = {
    roiTable() {
      return cloneVal(analytics?.roiTable || [])
    },
    bestAffordable(category) {
      const rows = analytics?.roiTable || []
      const match = rows.find((r) => r.affordableNow && (!category || r.category === category))
      return match ? cloneVal(match) : null
    },
  }

  ctx.auctions = {
    active() {
      return auctionData.active ? cloneVal(auctionData.active) : null
    },
    history() {
      return cloneVal(auctionData.history || [])
    },
  }

  ctx.congress = {
    proposal() {
      return congressData.proposal ? cloneVal(congressData.proposal) : null
    },
    activeDecree() {
      return congressData.activeDecree ? cloneVal(congressData.activeDecree) : null
    },
    history() {
      return cloneVal(congressData.history || [])
    },
  }

  ctx.diplomacy = {
    secretPact(rivalId, targetId) {
      const rId = String(rivalId || '')
      const tId = String(targetId || '')
      if (!validRivalIds.includes(rId)) {
        throw Error(
          `Pass a valid rivalId to ctx.diplomacy.secretPact(rivalId, targetId). Valid rivals: ${validRivalIds.join(', ')}.`,
        )
      }
      if (!validRivalIds.includes(tId) || tId === rId) {
        throw Error(
          `Pass a distinct third kingdom as targetId to ctx.diplomacy.secretPact(rivalId, targetId); got rivalId="${rId}", targetId="${tId}".`,
        )
      }
      return push({ type: 'secret_pact', rivalId: rId, targetId: tId })
    },
    secretPacts() {
      return cloneVal(secretPactsData)
    },
  }

  ctx.hexDist = hexDist
  ctx.neighbors = neighbors
  ctx.stepToward = stepToward
  ctx.moveArmy = (armyId, q, r) => push({ type: 'move', armyId: String(armyId), q: Number(q), r: Number(r) })
  ctx.recruit = (cityId, kind) => push({ type: 'recruit', cityId: String(cityId), unitKind: String(kind) })
  ctx.build = (cityId, building) => push({ type: 'build', cityId: String(cityId), building: String(building) })
  ctx.research = (tech) => push({ type: 'research', tech: String(tech) })
  ctx.buildWonder = (cityId, wonder) => push({ type: 'build_wonder', cityId: String(cityId), wonder: String(wonder) })
  ctx.hireMercenary = (cityId) => push({ type: 'hire_mercenary', cityId: String(cityId) })
  ctx.swayFreeCity = (cityId) => push({ type: 'sway_city', cityId: String(cityId) })
  ctx.proposeTreaty = (rivalId, kind, note = '') =>
    push({ type: 'treaty', rivalId: String(rivalId), treatyKind: String(kind), note: String(note || '') })
  ctx.sendCaravan = (fromCityId, toCityId) =>
    push({ type: 'caravan', fromCityId: String(fromCityId), toCityId: String(toCityId) })
  ctx.spy = (rivalId, kind) => push({ type: 'spy', rivalId: String(rivalId), spyKind: String(kind) })
  ctx.bidAuction = (auctionId, goldBid) =>
    push({ type: 'bid_auction', auctionId: String(auctionId || ''), goldBid: Math.floor(Number(goldBid)) })
  ctx.voteCongress = (choice, influenceWeight) =>
    push({
      type: 'vote_congress',
      voteChoice: String(choice || '').toLowerCase(),
      influenceWeight: Math.floor(Number(influenceWeight)),
    })
  ctx.orders = () => queue.slice()
}

// ============================================================================
// Seed TypeScript Doctrines for all 4 Kingdoms (Game-Theoretic + Winter Logistics + ROI)
// ============================================================================

export const SEED_DOCTRINES = {
  aurelia: `// House Aurelia — Grand Vizier Game-Theoretic & Winter Logistics Doctrine
const me = ctx.kingdom
const myCities = ctx.cities.filter((c) => c.ownerId === me.id)
const myArmies = ctx.armies.filter((a) => a.ownerId === me.id && a.movesLeft > 0)
const ruins = ctx.hexes.filter((h) => h.hasRelic && !h.relicClaimed)
const freeCities = ctx.cities.filter((c) => c.ownerId === null)
const occupied = new Set(ctx.armies.filter((a) => a.ownerId === me.id).map((a) => a.q + ',' + a.r))

const threat = ctx.gameTheory.coalitionThreat()
const winter = ctx.logistics.winterForecast()
const payoffs = ctx.gameTheory.allPayoffs()
const roi = ctx.economics.roiTable()

const stance = await ctx.decide(
  'aurelia_priority',
  'What is House Aurelia main strategic thrust this season?',
  ['claim_relics', 'secure_passes', 'trade_prosperity'],
  {
    season: ctx.season,
    leader: threat.leaderId,
    coalitionRequired: threat.coalitionRequired,
    seasonsUntilWinter: winter.seasonsUntilWinter,
    exposedArmies: winter.exposedArmies.length,
    topRoi: roi[0]?.id || 'none',
    ruinsLeft: ruins.length,
  },
)

// 1. Game-Theoretic Diplomacy, Sealed Auctions, Congress & Coalition Equilibrium
let goldLeft = me.gold
let ironLeft = me.iron
let grainLeft = me.grain
let infLeft = me.influence
const builtSet = new Set()

const activeAuc = ctx.auctions.active()
if (activeAuc && !activeAuc.myBid && goldLeft >= activeAuc.reserveGold + 20) {
  const shadeBid = Math.min(goldLeft - 15, Math.max(activeAuc.reserveGold, Math.round(activeAuc.estimatedValueGold * 0.74)))
  if (shadeBid >= activeAuc.reserveGold) {
    ctx.bidAuction(activeAuc.id, shadeBid)
    goldLeft -= shadeBid
  }
}

const prop = ctx.congress.proposal()
if (prop && !prop.myVote && infLeft >= 10) {
  const voteAye =
    prop.decreeId === 'embargo_leader'
      ? prop.targetKingdomId !== me.id
      : prop.decreeId === 'open_trade_charter' || prop.decreeId === 'winter_relief_compact' || prop.decreeId === 'demilitarize_passes'
  const weight = Math.min(18, Math.max(6, Math.floor(infLeft * 0.32)))
  ctx.voteCongress(voteAye ? 'aye' : 'nay', weight)
  infLeft -= weight
}

if (threat.coalitionRequired && !threat.isSelfLeading && threat.recommendedAllies.length > 0 && infLeft >= 16) {
  const allyId = threat.recommendedAllies[0]
  const alreadyPact = ctx.diplomacy.secretPacts().some((p) => p.isMine && p.partnerId === allyId && p.targetId === threat.leaderId)
  if (!alreadyPact && allyId !== threat.leaderId) {
    ctx.diplomacy.secretPact(allyId, threat.leaderId)
    infLeft -= 12
  }
}

const bestTradeRival = payoffs
  .filter((p) => p.currentTreaty === 'none' && (p.bestStrategy === 'tradePact' || p.bestStrategy === 'alliance'))
  .sort((a, b) => b.tradePact.netScore - a.tradePact.netScore)[0]
if (bestTradeRival && infLeft >= 10 && (stance === 'trade_prosperity' || threat.coalitionRequired)) {
  ctx.proposeTreaty(bestTradeRival.rivalId, 'trade_pact', 'Aurelia payoff equilibrium favors golden commerce.')
  infLeft -= 8
}

// 2. Dispatch Top-ROI Trade Caravan when affordable
const bestCaravan = roi.find((r) => r.category === 'caravan' && r.affordableNow)
if (bestCaravan && bestCaravan.targetCityId && bestCaravan.toCityId && goldLeft >= bestCaravan.costGold + 10) {
  ctx.sendCaravan(bestCaravan.targetCityId, bestCaravan.toCityId)
  goldLeft -= bestCaravan.costGold
}

// 3. Winter-Aware Army Movement (shelter exposed forces before freeze, else claim relics/free cities)
for (const army of myArmies) {
  const af = winter.armyForecasts.find((f) => f.armyId === army.id)
  let target = null
  if (winter.seasonsUntilWinter <= 1 && af && (af.willSufferAttrition || af.trappedRisk) && af.nearestFriendlyCityId) {
    target = myCities.find((c) => c.id === af.nearestFriendlyCityId) || null
  }
  if (!target && stance === 'claim_relics' && ruins.length > 0) {
    target = [...ruins].sort((a, b) => ctx.hexDist(army.q, army.r, a.q, a.r) - ctx.hexDist(army.q, army.r, b.q, b.r))[0]
  } else if (!target && freeCities.length > 0) {
    target = [...freeCities].sort((a, b) => ctx.hexDist(army.q, army.r, a.q, a.r) - ctx.hexDist(army.q, army.r, b.q, b.r))[0]
  } else if (!target && ruins.length > 0) {
    target = [...ruins].sort((a, b) => ctx.hexDist(army.q, army.r, a.q, a.r) - ctx.hexDist(army.q, army.r, b.q, b.r))[0]
  }
  if (!target && me.atWarWith.length > 0) {
    target = ctx.armies.find((a) => me.atWarWith.includes(a.ownerId)) || null
  }
  if (target) {
    const step = ctx.stepToward(army.q, army.r, target.q, target.r)
    if (step && !occupied.has(step.q + ',' + step.r)) {
      occupied.delete(army.q + ',' + army.r)
      occupied.add(step.q + ',' + step.r)
      ctx.moveArmy(army.id, step.q, step.r)
    }
  }
}

// 4. Macro-Economic ROI Investments (Wonder -> Tech -> Building -> Muster)
const bestInvest = roi.find(
  (r) =>
    r.category !== 'caravan' &&
    goldLeft >= r.costGold &&
    ironLeft >= r.costIron &&
    infLeft >= r.costInfluence &&
    (r.category !== 'wonder' || ctx.season >= 4),
)
if (bestInvest) {
  if (bestInvest.category === 'wonder' && bestInvest.targetCityId) {
    ctx.buildWonder(bestInvest.targetCityId, bestInvest.id as WonderId)
  } else if (bestInvest.category === 'tech') {
    ctx.research(bestInvest.id as TechId)
  } else if (bestInvest.category === 'building' && bestInvest.targetCityId && !builtSet.has(bestInvest.targetCityId)) {
    ctx.build(bestInvest.targetCityId, bestInvest.id as BuildingKind)
    builtSet.add(bestInvest.targetCityId)
  }
  goldLeft -= bestInvest.costGold
  ironLeft -= bestInvest.costIron
  infLeft -= bestInvest.costInfluence
}
const recruitCity = myCities.find((c) => c.canRecruit)
if (recruitCity && myArmies.length < 4 && goldLeft >= 35 && grainLeft >= 15 && ironLeft >= 10) {
  ctx.recruit(recruitCity.id, 'warden')
}`,

  ironhold: `// Ironhold Marches — Payoff-Driven Fortress & Steel Expansion Doctrine
const me = ctx.kingdom
const myCities = ctx.cities.filter((c) => c.ownerId === me.id)
const myArmies = ctx.armies.filter((a) => a.ownerId === me.id && a.movesLeft > 0)
const freeCities = ctx.cities.filter((c) => c.ownerId === null)
const ruins = ctx.hexes.filter((h) => h.hasRelic && !h.relicClaimed)
const occupied = new Set(ctx.armies.filter((a) => a.ownerId === me.id).map((a) => a.q + ',' + a.r))

const threat = ctx.gameTheory.coalitionThreat()
const winter = ctx.logistics.winterForecast()
const aurPayoff = ctx.gameTheory.payoffMatrix('aurelia')
const roi = ctx.economics.roiTable()

const posture = await ctx.decide(
  'ironhold_posture',
  'How shall Ironhold press its iron advantage this season?',
  ['seize_highpass', 'fortify_bastions', 'raid_frontier'],
  {
    season: ctx.season,
    iron: me.iron,
    aurRatio: aurPayoff.militaryRatio,
    coalitionRequired: threat.coalitionRequired,
    seasonsUntilWinter: winter.seasonsUntilWinter,
  },
)

for (const army of myArmies) {
  const af = winter.armyForecasts.find((f) => f.armyId === army.id)
  let target = null
  if (winter.seasonsUntilWinter <= 1 && af && af.trappedRisk && af.nearestFriendlyCityId) {
    target = myCities.find((c) => c.id === af.nearestFriendlyCityId) || null
  }
  const highpass = ctx.cities.find((c) => c.id === 'free-highpass' && c.ownerId !== me.id)
  if (!target && posture === 'seize_highpass' && highpass && (highpass.ownerId === null || me.atWarWith.includes(highpass.ownerId))) {
    target = highpass
  }
  if (!target && freeCities.length > 0) {
    target = [...freeCities].sort((a, b) => ctx.hexDist(army.q, army.r, a.q, a.r) - ctx.hexDist(army.q, army.r, b.q, b.r))[0]
  }
  if (!target && me.atWarWith.length > 0) {
    target = ctx.cities.find((c) => c.ownerId && me.atWarWith.includes(c.ownerId)) || null
  }
  if (!target && ruins.length > 0) {
    target = [...ruins].sort((a, b) => ctx.hexDist(army.q, army.r, a.q, a.r) - ctx.hexDist(army.q, army.r, b.q, b.r))[0]
  }
  if (target) {
    const step = ctx.stepToward(army.q, army.r, target.q, target.r)
    if (step && !occupied.has(step.q + ',' + step.r)) {
      occupied.delete(army.q + ',' + army.r)
      occupied.add(step.q + ',' + step.r)
      ctx.moveArmy(army.id, step.q, step.r)
    }
  }
}

let goldLeft = me.gold
let ironLeft = me.iron
let infLeft = me.influence
const activeAucI = ctx.auctions.active()
if (activeAucI && !activeAucI.myBid && goldLeft >= activeAucI.reserveGold + 20) {
  const mult = activeAucI.kind === 'legion' || activeAucI.kind === 'engineer' ? 0.8 : 0.68
  const bid = Math.min(goldLeft - 15, Math.max(activeAucI.reserveGold, Math.round(activeAucI.estimatedValueGold * mult)))
  if (bid >= activeAucI.reserveGold) {
    ctx.bidAuction(activeAucI.id, bid)
    goldLeft -= bid
  }
}
const propI = ctx.congress.proposal()
if (propI && !propI.myVote && infLeft >= 10) {
  const voteAye =
    propI.decreeId === 'embargo_leader' ? propI.targetKingdomId !== me.id : propI.decreeId === 'winter_relief_compact'
  const weight = Math.min(16, Math.max(6, Math.floor(infLeft * 0.3)))
  ctx.voteCongress(voteAye ? 'aye' : 'nay', weight)
  infLeft -= weight
}
const capI = myCities.find((c) => c.isCapital) || myCities[0]
if (ctx.season >= 4 && capI && !capI.wonder && !ctx.wondersBuilt.ironclad_citadel && goldLeft >= 100 && ironLeft >= 45 && infLeft >= 15) {
  ctx.buildWonder(capI.id, 'ironclad_citadel')
  goldLeft -= 90
  ironLeft -= 45
  infLeft -= 15
} else {
  const topTech = roi.find((r) => r.category === 'tech' && goldLeft >= r.costGold + 15 && infLeft >= r.costInfluence + 5)
  if (topTech) {
    ctx.research(topTech.id as TechId)
    goldLeft -= topTech.costGold
    infLeft -= topTech.costInfluence
  }
}
const border = myCities.find((c) => !c.buildings.includes('citadel'))
if (border && goldLeft >= 50 && ironLeft >= 15) {
  ctx.build(border.id, 'citadel')
  goldLeft -= 45
  ironLeft -= 15
}
const muster = myCities.find((c) => c.canRecruit)
if (muster && goldLeft >= 50 && me.grain >= 20 && ironLeft >= 20) {
  ctx.recruit(muster.id, 'knight')
} else if (muster && goldLeft >= 35 && me.grain >= 15 && ironLeft >= 10) {
  ctx.recruit(muster.id, 'warden')
}`,

  azure: `// Azure League — Equilibrium Trade-Matrix & Intelligence ROI Doctrine
const me = ctx.kingdom
const myCities = ctx.cities.filter((c) => c.ownerId === me.id)
const myArmies = ctx.armies.filter((a) => a.ownerId === me.id && a.movesLeft > 0)
const ruins = ctx.hexes.filter((h) => h.hasRelic && !h.relicClaimed)
const freeCities = ctx.cities.filter((c) => c.ownerId === null)
const occupied = new Set(ctx.armies.filter((a) => a.ownerId === me.id).map((a) => a.q + ',' + a.r))

const threat = ctx.gameTheory.coalitionThreat()
const winter = ctx.logistics.winterForecast()
const aurMatrix = ctx.gameTheory.payoffMatrix('aurelia')
const roi = ctx.economics.roiTable()

const venture = await ctx.decide(
  'azure_venture',
  'Where should the Doge invest Azure League coffers this season?',
  ['trade_caravans', 'espionage_network', 'coastal_expansion'],
  {
    season: ctx.season,
    aurBest: aurMatrix.bestStrategy,
    caravanYield: aurMatrix.projectedCaravanYield,
    leader: threat.leaderId,
    seasonsUntilWinter: winter.seasonsUntilWinter,
  },
)

let goldLeft = me.gold
let infLeft = me.influence

// 0. Bid-shaded Sealed Auction & Continental Congress vote
const activeAucA = ctx.auctions.active()
if (activeAucA && !activeAucA.myBid && goldLeft >= activeAucA.reserveGold + 20) {
  const bid = Math.min(goldLeft - 18, Math.max(activeAucA.reserveGold, Math.round(activeAucA.estimatedValueGold * 0.78)))
  if (bid >= activeAucA.reserveGold) {
    ctx.bidAuction(activeAucA.id, bid)
    goldLeft -= bid
  }
}
const propA = ctx.congress.proposal()
if (propA && !propA.myVote && infLeft >= 10) {
  const voteAye =
    propA.decreeId === 'embargo_leader' ? propA.targetKingdomId !== me.id : propA.decreeId === 'open_trade_charter' || propA.decreeId === 'winter_relief_compact'
  const weight = Math.min(18, Math.max(6, Math.floor(infLeft * 0.32)))
  ctx.voteCongress(voteAye ? 'aye' : 'nay', weight)
  infLeft -= weight
}

// 1. Optimal ROI Caravan engine
const bestCaravan = roi.find((r) => r.category === 'caravan' && goldLeft >= r.costGold + 10)
if (bestCaravan && bestCaravan.targetCityId && bestCaravan.toCityId) {
  ctx.sendCaravan(bestCaravan.targetCityId, bestCaravan.toCityId)
  goldLeft -= bestCaravan.costGold
}

// 2. Payoff-matrix diplomacy or espionage
if (aurMatrix.currentTreaty === 'none' && aurMatrix.bestStrategy === 'tradePact' && infLeft >= 10 && venture === 'trade_caravans') {
  ctx.proposeTreaty('aurelia', 'trade_pact', 'Our ledger proves mutual sea commerce is Nash-optimal.')
  infLeft -= 8
} else if (venture === 'espionage_network' && goldLeft >= 20 && infLeft >= 12) {
  const spyTarget = threat.leaderId !== me.id ? threat.leaderId : 'aurelia'
  ctx.spy(spyTarget, 'scout')
  goldLeft -= 15
  infLeft -= 10
}

// 3. Winter-safe movement toward ruins or neutral markets
for (const army of myArmies) {
  const af = winter.armyForecasts.find((f) => f.armyId === army.id)
  let target = null
  if (winter.seasonsUntilWinter <= 1 && af && af.willSufferAttrition && af.nearestFriendlyCityId) {
    target = myCities.find((c) => c.id === af.nearestFriendlyCityId) || null
  }
  if (!target) {
    const targets = venture === 'coastal_expansion' && freeCities.length > 0 ? freeCities : ruins.length > 0 ? ruins : freeCities
    target = [...targets].sort((a, b) => ctx.hexDist(army.q, army.r, a.q, a.r) - ctx.hexDist(army.q, army.r, b.q, b.r))[0] || null
  }
  if (target) {
    const step = ctx.stepToward(army.q, army.r, target.q, target.r)
    if (step && !occupied.has(step.q + ',' + step.r)) {
      occupied.delete(army.q + ',' + army.r)
      occupied.add(step.q + ',' + step.r)
      ctx.moveArmy(army.id, step.q, step.r)
    }
  }
}

const capA = myCities.find((c) => c.isCapital) || myCities[0]
if (ctx.season >= 4 && capA && !capA.wonder && !ctx.wondersBuilt.grand_bazaar && goldLeft >= 115 && me.iron >= 15 && infLeft >= 20) {
  ctx.buildWonder(capA.id, 'grand_bazaar')
  goldLeft -= 105
  infLeft -= 20
} else if (!me.techs.includes('guild_banking') && goldLeft >= 65 && infLeft >= 25) {
  ctx.research('guild_banking')
  goldLeft -= 50
  infLeft -= 20
}
const buildCity = myCities.find((c) => !c.buildings.includes('embassy'))
if (buildCity && goldLeft >= 45) {
  ctx.build(buildCity.id, 'embassy')
  goldLeft -= 40
}
const muster = myCities.find((c) => c.canRecruit)
if (muster && goldLeft >= 25 && me.grain >= 10) {
  ctx.recruit(muster.id, 'scout')
}`,

  sylvan: `// Sylvan Pact — Coalition Sanctuary, Winter Shelter & Relic ROI Doctrine
const me = ctx.kingdom
const myCities = ctx.cities.filter((c) => c.ownerId === me.id)
const myArmies = ctx.armies.filter((a) => a.ownerId === me.id && a.movesLeft > 0)
const ruins = ctx.hexes.filter((h) => h.hasRelic && !h.relicClaimed)
const freeCities = ctx.cities.filter((c) => c.ownerId === null)
const occupied = new Set(ctx.armies.filter((a) => a.ownerId === me.id).map((a) => a.q + ',' + a.r))

const threat = ctx.gameTheory.coalitionThreat()
const winter = ctx.logistics.winterForecast()
const payoffs = ctx.gameTheory.allPayoffs()

const path = await ctx.decide(
  'sylvan_path',
  'Which oath guides the Sylvan Pact this season?',
  ['seek_relics', 'forge_alliance', 'guard_canopy'],
  {
    season: ctx.season,
    coalitionRequired: threat.coalitionRequired,
    leader: threat.leaderId,
    seasonsUntilWinter: winter.seasonsUntilWinter,
    ruinsLeft: ruins.length,
  },
)

let goldLeft = me.gold
let infLeft = me.influence

// 0. Sealed Relic Auction & Continental Congress vote
const activeAucS = ctx.auctions.active()
if (activeAucS && !activeAucS.myBid && goldLeft >= activeAucS.reserveGold + 20) {
  const mult = activeAucS.kind === 'relic' ? 0.82 : 0.7
  const bid = Math.min(goldLeft - 15, Math.max(activeAucS.reserveGold, Math.round(activeAucS.estimatedValueGold * mult)))
  if (bid >= activeAucS.reserveGold) {
    ctx.bidAuction(activeAucS.id, bid)
    goldLeft -= bid
  }
}
const propS = ctx.congress.proposal()
if (propS && !propS.myVote && infLeft >= 10) {
  const voteAye =
    propS.decreeId === 'embargo_leader' ? propS.targetKingdomId !== me.id : true
  const weight = Math.min(20, Math.max(8, Math.floor(infLeft * 0.35)))
  ctx.voteCongress(voteAye ? 'aye' : 'nay', weight)
  infLeft -= weight
}

// 1. Coalition-aware peaceful alliances with highest-payoff non-leader partner
if ((path === 'forge_alliance' || (threat.coalitionRequired && ctx.season >= 3)) && infLeft >= 10) {
  const allyCand = payoffs
    .filter(
      (p) =>
        p.currentTreaty !== 'war' &&
        p.currentTreaty !== 'alliance' &&
        p.relation >= 12 &&
        (!threat.coalitionRequired || p.rivalId !== threat.leaderId),
    )
    .sort((a, b) => b.alliance.netScore - a.alliance.netScore)[0]
  if (allyCand) {
    ctx.proposeTreaty(
      allyCand.rivalId,
      allyCand.currentTreaty === 'trade_pact' && ctx.season >= 3 ? 'alliance' : 'trade_pact',
      'The ancient canopy proposes a balanced coalition pact.',
    )
    infLeft -= 8
  }
}

// 2. Shelter exposed wardens before Winter, else rush Ancient Ruins
for (const army of myArmies) {
  const af = winter.armyForecasts.find((f) => f.armyId === army.id)
  let target = null
  if (winter.seasonsUntilWinter <= 1 && af && af.willSufferAttrition && af.nearestFriendlyCityId) {
    target = myCities.find((c) => c.id === af.nearestFriendlyCityId) || null
  }
  if (!target && ruins.length > 0) {
    target = [...ruins].sort((a, b) => ctx.hexDist(army.q, army.r, a.q, a.r) - ctx.hexDist(army.q, army.r, b.q, b.r))[0]
  } else if (!target && freeCities.length > 0) {
    target = [...freeCities].sort((a, b) => ctx.hexDist(army.q, army.r, a.q, a.r) - ctx.hexDist(army.q, army.r, b.q, b.r))[0]
  }
  if (target) {
    const step = ctx.stepToward(army.q, army.r, target.q, target.r)
    if (step && !occupied.has(step.q + ',' + step.r)) {
      occupied.delete(army.q + ',' + army.r)
      occupied.add(step.q + ',' + step.r)
      ctx.moveArmy(army.id, step.q, step.r)
    }
  }
}

// 3. Wonder, Royal Tech, Embassy, and Wardens
const capS = myCities.find((c) => c.isCapital) || myCities[0]
if (ctx.season >= 4 && capS && !capS.wonder && !ctx.wondersBuilt.sunspire_observatory && goldLeft >= 105 && me.iron >= 20 && infLeft >= 25) {
  ctx.buildWonder(capS.id, 'sunspire_observatory')
  goldLeft -= 95
  infLeft -= 25
} else if (!me.techs.includes('grand_concord') && goldLeft >= 65 && infLeft >= 38) {
  ctx.research('grand_concord')
  goldLeft -= 55
  infLeft -= 35
}
const embCity = myCities.find((c) => !c.buildings.includes('embassy'))
if (embCity && goldLeft >= 45) {
  ctx.build(embCity.id, 'embassy')
  goldLeft -= 40
}
const muster = myCities.find((c) => c.canRecruit)
if (muster && goldLeft >= 35 && me.grain >= 15 && me.iron >= 10) {
  ctx.recruit(muster.id, 'warden')
}`,
}

// ============================================================================
// Strategic Rehearsal Scenarios (5 Core Scenarios + Dynamic Directive Scenario)
// ============================================================================

function buildCoreRehearsalScenarios(kingdomId) {
  // 1. Opening Expansion & Relic Rush
  const w1 = createWorld(101)
  const s1 = {
    label: 'Opening Expansion & Relic Rush',
    observation: buildSovereignObservation(w1, kingdomId, []),
    requireNonEmpty: true,
  }

  // 2. Border Defense Crisis
  const w2 = createWorld(202)
  const enemyId = kingdomId === 'ironhold' ? 'aurelia' : 'ironhold'
  setTreaty(w2, kingdomId, enemyId, 'war')
  const myCap2 = w2.cities.find((c) => c.ownerId === kingdomId && c.isCapital) || w2.cities.find((c) => c.ownerId === kingdomId)
  if (myCap2) {
    const foeArmy = w2.armies.find((a) => a.ownerId === enemyId)
    if (foeArmy) {
      const threatQ = clamp(myCap2.q + (myCap2.q < 6 ? 1 : -1), 1, COLS - 2)
      const threatR = myCap2.r
      const destTile = w2.hexes[threatR * COLS + threatQ]
      if (destTile && destTile.passable && !destTile.armyId) {
        const old = w2.hexes[foeArmy.r * COLS + foeArmy.q]
        if (old) old.armyId = null
        foeArmy.q = threatQ
        foeArmy.r = threatR
        destTile.armyId = foeArmy.id
      }
    }
  }
  const s2 = {
    label: 'Border Defense Crisis',
    observation: buildSovereignObservation(w2, kingdomId, []),
    requireNonEmpty: true,
  }

  // 3. Trade, Prosperity & Live Sealed Continental Auction (Season 5)
  const w3 = createWorld(303)
  w3.season = 5
  const partnerId = kingdomId === 'azure' ? 'sylvan' : 'azure'
  setTreaty(w3, kingdomId, partnerId, 'trade_pact')
  w3.kingdoms[kingdomId].gold = 140
  w3.kingdoms[kingdomId].influence = 70
  spawnAuctionForSeason(w3, 0)
  const s3 = {
    label: 'Trade & Prosperity',
    observation: buildSovereignObservation(w3, kingdomId, []),
    requireNonEmpty: true,
  }

  // 4. Wartime Counterattack & Live Continental Congress Vote (Season 4)
  const w4 = createWorld(404)
  w4.season = 4
  const warFoe = kingdomId === 'sylvan' ? 'ironhold' : kingdomId === 'ironhold' ? 'sylvan' : 'ironhold'
  setTreaty(w4, kingdomId, warFoe, 'war')
  w4.kingdoms[kingdomId].gold = 110
  w4.kingdoms[kingdomId].iron = 45
  w4.kingdoms[kingdomId].grain = 60
  w4.kingdoms[kingdomId].influence = 50
  spawnCongressForSeason(w4, 'embargo_leader')
  const s4 = {
    label: 'Wartime Counterattack',
    observation: buildSovereignObservation(w4, kingdomId, []),
    requireNonEmpty: true,
  }

  // 5. Low-Treasury Austerity (must execute safely without over-spending!)
  const w5 = createWorld(505)
  w5.kingdoms[kingdomId].gold = 5
  w5.kingdoms[kingdomId].grain = 5
  w5.kingdoms[kingdomId].iron = 0
  w5.kingdoms[kingdomId].influence = 2
  const s5 = {
    label: 'Low-Treasury Austerity',
    observation: buildSovereignObservation(w5, kingdomId, []),
    requireNonEmpty: false,
  }

  return [s1, s2, s3, s4, s5]
}

function buildDirectiveScenario(kingdomId, directive) {
  const clean = String(directive || '').trim()
  if (!clean) return null
  const lower = clean.toLowerCase()
  const w = createWorld(707)
  w.kingdoms[kingdomId].gold = 135
  w.kingdoms[kingdomId].iron = 45
  w.kingdoms[kingdomId].grain = 65
  w.kingdoms[kingdomId].influence = 55

  // Configure scenario state so directive intent is naturally testable
  if (/trade\s*pact|azure/i.test(lower)) {
    setTreaty(w, kingdomId, 'azure', 'none')
    w.kingdoms.azure.relations[kingdomId] = 25
  }
  if (/caravan/i.test(lower)) {
    setTreaty(w, kingdomId, 'azure', 'trade_pact')
  }
  if (/ironhold|war|attack|fortify|pass|wonder|ironclad|citadel/i.test(lower)) {
    w.kingdoms[kingdomId].iron = 55
  }
  if (/wonder|observatory|bazaar|mercenar/i.test(lower)) {
    w.kingdoms[kingdomId].gold = 145
    w.kingdoms[kingdomId].influence = 60
  }
  if (/auction|bid/i.test(lower)) {
    w.season = 5
    w.kingdoms[kingdomId].gold = 150
    spawnAuctionForSeason(w, 0)
  }
  if (/congress|vote|decree|embargo|charter|compact|demilitarize/i.test(lower)) {
    w.season = 4
    w.kingdoms[kingdomId].influence = 65
    const decreeId = /embargo/i.test(lower)
      ? 'embargo_leader'
      : /charter|open\s*trade/i.test(lower)
        ? 'open_trade_charter'
        : /demilitarize/i.test(lower)
          ? 'demilitarize_passes'
          : 'winter_relief_compact'
    spawnCongressForSeason(w, decreeId)
  }
  if (/secret\s*pact|back-?channel|pincer/i.test(lower)) {
    w.kingdoms[kingdomId].influence = 65
    w.kingdoms.ironhold.crownPoints = 92
  }

  const obs = buildSovereignObservation(w, kingdomId, [clean])
  return {
    label: `Directive: ${clean.slice(0, 42)}`,
    observation: obs,
    requireNonEmpty: true,
    expect(orders) {
      if (!Array.isArray(orders) || orders.length === 0) {
        return 'issued no orders for the player directive scenario.'
      }
      if (/trade\s*pact/i.test(lower) && /azure/i.test(lower)) {
        const didTreaty = orders.some((o) => o.type === 'treaty' && o.rivalId === 'azure')
        if (!didTreaty) {
          return 'did not propose a treaty with Azure League despite the directive asking for Trade Pacts with Azure.'
        }
      }
      if (/spy|scout|sabotage|espionage/i.test(lower)) {
        const didSpy = orders.some((o) => o.type === 'spy')
        if (!didSpy) {
          return 'did not issue a ctx.spy(...) order despite the directive requesting espionage.'
        }
      }
      if (/citadel/i.test(lower)) {
        const didCitadel = orders.some((o) => o.type === 'build' && o.building === 'citadel')
        if (!didCitadel) {
          return 'did not build a citadel when treasury had sufficient gold and iron.'
        }
      }
      if (/embassy/i.test(lower)) {
        const didEmbassy = orders.some((o) => o.type === 'build' && o.building === 'embassy')
        if (!didEmbassy) {
          return 'did not build an embassy when treasury had sufficient gold.'
        }
      }
      if (/caravan/i.test(lower) && !/trade\s*pact/i.test(lower)) {
        const didCaravan = orders.some((o) => o.type === 'caravan')
        if (!didCaravan) {
          return 'did not dispatch a Trade Caravan despite having a trade partner and gold.'
        }
      }
      if (/research|ironcraft|cartography|guild\s*banking|siegecraft|spycraft|grand\s*concord/i.test(lower)) {
        const didTech = orders.some((o) => o.type === 'research')
        if (!didTech) {
          return 'did not research a Royal Technology despite the directive asking for research.'
        }
      }
      if (/wonder|observatory|ironclad|bazaar/i.test(lower)) {
        const didWonder = orders.some((o) => o.type === 'build_wonder')
        if (!didWonder) {
          return 'did not construct a World Wonder despite sufficient treasury and directive.'
        }
      }
      if (/mercenar/i.test(lower)) {
        const didMerc = orders.some((o) => o.type === 'hire_mercenary')
        if (!didMerc) {
          return 'did not hire a mercenary band despite the directive requesting mercenaries.'
        }
      }
      if (/sway|free\s*cit/i.test(lower)) {
        const didSway = orders.some((o) => o.type === 'sway_city')
        if (!didSway) {
          return 'did not sway a Free City despite sufficient Influence and Gold.'
        }
      }
      if (/auction|bid/i.test(lower)) {
        const didBid = orders.some((o) => o.type === 'bid_auction')
        if (!didBid) {
          return 'did not submit a sealed bid via ctx.bidAuction(...) despite an active Sealed Auction and sufficient Gold.'
        }
      }
      if (/congress|vote|decree|embargo/i.test(lower)) {
        const didVote = orders.some((o) => o.type === 'vote_congress')
        if (!didVote) {
          return 'did not cast a vote via ctx.voteCongress(...) despite an active Continental Congress resolution.'
        }
      }
      if (/secret\s*pact|back-?channel|pincer/i.test(lower)) {
        const didPact = orders.some((o) => o.type === 'secret_pact')
        if (!didPact) {
          return 'did not propose a Secret Back-Channel Pact via ctx.diplomacy.secretPact(...) despite the directive.'
        }
      }
      return null
    },
  }
}

function validateOrdersAgainstObservation(orders, scene) {
  if (!Array.isArray(orders)) {
    return 'must return an array of orders (or call ctx.moveArmy/ctx.recruit/ctx.build/etc.).'
  }
  if (scene.requireNonEmpty && orders.length === 0) {
    return 'returned zero orders when armies or treasury could act.'
  }
  const obs = scene.observation
  const me = obs.kingdom
  let gold = me.gold
  let grain = me.grain
  let iron = me.iron
  let influence = me.influence

  const hexByKey = new Map(obs.hexes.map((h) => [`${h.q},${h.r}`, h]))
  const cityById = new Map(obs.cities.map((c) => [c.id, c]))
  const armyById = new Map(obs.armies.map((a) => [a.id, { ...a }]))
  const friendlyOccupied = new Set(obs.armies.filter((a) => a.ownerId === me.id).map((a) => `${a.q},${a.r}`))
  const builtCities = new Set()
  const recruitedCities = new Set()
  const researchedTechs = new Set(me.techs || [])
  const claimedWonders = new Set(Object.keys(obs.wondersBuilt || {}))
  const wonderCities = new Set(obs.cities.filter((c) => c.wonder).map((c) => c.id))
  const swayedCities = new Set()
  const activeAuction = obs._auctions?.active || null
  const activeCongress = obs._congress?.proposal || null
  const activeDecree = obs._congress?.activeDecree || null
  let myAuctionBid = activeAuction?.myBid || 0
  let myCongressWeight = activeCongress?.myVote?.weight || 0
  const secretPactPairs = new Set(
    (obs._secretPacts || []).filter((p) => p.isMine).map((p) => `${p.partnerId}:${p.targetId}`),
  )

  const hexDistLocal = (q1, r1, q2, r2) => {
    const x1 = q1 - ((r1 - (r1 & 1)) >> 1)
    const z1 = r1
    const y1 = -x1 - z1
    const x2 = q2 - ((r2 - (r2 & 1)) >> 1)
    const z2 = r2
    const y2 = -x2 - z2
    return Math.max(Math.abs(x1 - x2), Math.abs(y1 - y2), Math.abs(z1 - z2))
  }

  for (const order of orders) {
    if (!order || typeof order !== 'object') return 'contains an invalid non-object order.'
    if (order.type === 'move') {
      const a = armyById.get(order.armyId)
      if (!a || a.ownerId !== me.id) return `tried to move unknown or non-owned army "${order.armyId}".`
      if (a.movesLeft <= 0) return `tried to move army "${a.id}" with 0 movesLeft.`
      const tile = hexByKey.get(`${order.q},${order.r}`)
      if (!tile || !tile.passable) return `tried to move army "${a.id}" onto impassable hex (${order.q},${order.r}).`
      const d = hexDistLocal(a.q, a.r, order.q, order.r)
      if (d < 1 || d > a.movesLeft) return `moved "${a.id}" distance ${d}, exceeding movesLeft ${a.movesLeft}.`
      if (friendlyOccupied.has(`${order.q},${order.r}`)) {
        return `moved "${a.id}" onto hex (${order.q},${order.r}) already occupied by a friendly army.`
      }
      friendlyOccupied.delete(`${a.q},${a.r}`)
      a.q = order.q
      a.r = order.r
      a.movesLeft -= d
      friendlyOccupied.add(`${a.q},${a.r}`)
    } else if (order.type === 'recruit') {
      const city = cityById.get(order.cityId)
      if (!city || city.ownerId !== me.id) return `tried to recruit in non-owned city "${order.cityId}".`
      if (!city.canRecruit || recruitedCities.has(city.id)) return `tried to recruit in busy/garrisoned city "${city.id}".`
      const spec = UNIT_STATS[order.unitKind]
      if (!spec) return `tried to recruit unknown unit kind "${order.unitKind}".`
      if (gold < spec.gold || grain < spec.grain || iron < spec.iron) {
        return `tried to recruit ${spec.kind} without enough gold/grain/iron (have ${gold}g/${grain}gr/${iron}ir).`
      }
      gold -= spec.gold
      grain -= spec.grain
      iron -= spec.iron
      recruitedCities.add(city.id)
    } else if (order.type === 'build') {
      const city = cityById.get(order.cityId)
      if (!city || city.ownerId !== me.id) return `tried to build in non-owned city "${order.cityId}".`
      if (builtCities.has(city.id)) return `tried to construct two buildings in "${city.id}" in one season.`
      const spec = BUILDING_STATS[order.building]
      if (!spec) return `tried to build unknown building "${order.building}".`
      if (city.buildings.includes(spec.kind)) return `tried to build duplicate ${spec.kind} in "${city.id}".`
      if (gold < spec.gold || iron < spec.iron) {
        return `tried to build ${spec.kind} without enough gold/iron (have ${gold}g/${iron}ir).`
      }
      gold -= spec.gold
      iron -= spec.iron
      builtCities.add(city.id)
    } else if (order.type === 'caravan') {
      const from = cityById.get(order.fromCityId)
      const to = cityById.get(order.toCityId)
      if (!from || from.ownerId !== me.id || !to || !to.ownerId || from.id === to.id) {
        return `issued invalid caravan route ${order.fromCityId} -> ${order.toCityId}.`
      }
      if (to.ownerId !== me.id) {
        if (
          activeDecree?.decreeId === 'embargo_leader' &&
          (activeDecree.targetKingdomId === me.id || activeDecree.targetKingdomId === to.ownerId)
        ) {
          return `sent foreign caravan blocked by active Embargo Leader decree.`
        }
        const openCharter = activeDecree?.decreeId === 'open_trade_charter' && !me.atWarWith.includes(to.ownerId)
        if (!openCharter && !me.tradePartners.includes(to.ownerId)) {
          return `sent caravan to ${to.ownerId} without an active Trade Pact or Alliance.`
        }
      }
      if (gold < CARAVAN_COST.gold) return `sent caravan without ${CARAVAN_COST.gold} gold.`
      gold -= CARAVAN_COST.gold
    } else if (order.type === 'treaty') {
      if (!KINGDOM_IDS.includes(order.rivalId) || order.rivalId === me.id) {
        return `proposed treaty to invalid rival "${order.rivalId}".`
      }
      const validKinds = ['non_aggression', 'trade_pact', 'alliance', 'peace', 'war']
      if (!validKinds.includes(order.treatyKind)) return `proposed invalid treaty kind "${order.treatyKind}".`
      if (order.treatyKind !== 'war') {
        if (influence < 8) return `proposed treaty without 8 influence (have ${influence}).`
        influence -= 8
      }
    } else if (order.type === 'spy') {
      if (!KINGDOM_IDS.includes(order.rivalId) || order.rivalId === me.id) {
        return `spied on invalid rival "${order.rivalId}".`
      }
      const base = SPY_COSTS[order.spyKind]
      if (!base) return `used invalid spy kind "${order.spyKind}".`
      const mult = researchedTechs.has('spycraft') ? 0.6 : 1
      const gCost = Math.round(base.gold * mult)
      const iCost = Math.round(base.influence * mult)
      if (gold < gCost || influence < iCost) {
        return `ran spy(${order.spyKind}) without enough gold/influence (have ${gold}g/${influence}inf).`
      }
      gold -= gCost
      influence -= iCost
    } else if (order.type === 'research') {
      const tech = TECH_CATALOG[order.tech]
      if (!tech) return `tried to research unknown tech "${order.tech}".`
      if (researchedTechs.has(tech.id)) return `tried to research already-owned tech "${tech.id}".`
      if (gold < tech.gold || influence < tech.influence) {
        return `tried to research ${tech.id} without enough gold/influence (have ${gold}g/${influence}inf).`
      }
      gold -= tech.gold
      influence -= tech.influence
      researchedTechs.add(tech.id)
    } else if (order.type === 'build_wonder') {
      const wonder = WONDER_CATALOG[order.wonder]
      if (!wonder) return `tried to build unknown wonder "${order.wonder}".`
      if (claimedWonders.has(wonder.id)) return `tried to build already-claimed wonder "${wonder.id}".`
      const city = cityById.get(order.cityId)
      if (!city || city.ownerId !== me.id) return `tried to build wonder in non-owned city "${order.cityId}".`
      if (wonderCities.has(city.id)) return `tried to build a second wonder in "${city.id}".`
      if (gold < wonder.gold || iron < wonder.iron || influence < wonder.influence) {
        return `tried to build ${wonder.id} without enough gold/iron/influence (have ${gold}g/${iron}ir/${influence}inf).`
      }
      gold -= wonder.gold
      iron -= wonder.iron
      influence -= wonder.influence
      claimedWonders.add(wonder.id)
      wonderCities.add(city.id)
    } else if (order.type === 'hire_mercenary') {
      const city = cityById.get(order.cityId)
      if (!city || city.ownerId !== me.id) return `tried to hire mercenaries at non-owned city "${order.cityId}".`
      const cost = (me.wonders || []).includes('grand_bazaar') || claimedWonders.has('grand_bazaar') && wonderCities.has(city.id)
        ? Math.round(MERCENARY_BASE_COST * 0.7)
        : MERCENARY_BASE_COST
      if (gold < cost) return `tried to hire mercenaries without ${cost} gold (have ${gold}g).`
      gold -= cost
    } else if (order.type === 'sway_city') {
      const city = cityById.get(order.cityId)
      if (!city || city.ownerId !== null || swayedCities.has(city.id)) {
        return `tried to sway non-free city "${order.cityId}".`
      }
      const gCost = city.swayCostGold ?? 20
      const iCost = city.swayCostInfluence ?? 35
      if (gold < gCost || influence < iCost) {
        return `tried to sway ${city.id} without enough gold/influence (have ${gold}g/${influence}inf).`
      }
      gold -= gCost
      influence -= iCost
      swayedCities.add(city.id)
    } else if (order.type === 'bid_auction') {
      if (!activeAuction) return `called ctx.bidAuction(...) when no Sealed Continental Auction is active.`
      if (order.auctionId && order.auctionId !== activeAuction.id) {
        return `passed auctionId "${order.auctionId}" that does not match active auction "${activeAuction.id}".`
      }
      const bid = Math.floor(Number(order.goldBid))
      if (!Number.isFinite(bid) || bid < activeAuction.reserveGold) {
        return `submitted auction bid ${bid} below reserveGold ${activeAuction.reserveGold}.`
      }
      const netNeed = bid - myAuctionBid
      if (netNeed > gold) return `submitted auction bid ${bid}g exceeding available gold (${gold + myAuctionBid}g).`
      gold -= netNeed
      myAuctionBid = bid
    } else if (order.type === 'vote_congress') {
      if (!activeCongress) return `called ctx.voteCongress(...) when no Continental Congress proposal is active.`
      if (order.voteChoice !== 'aye' && order.voteChoice !== 'nay') {
        return `passed invalid vote choice "${order.voteChoice}" to ctx.voteCongress (use "aye" or "nay").`
      }
      const weight = Math.floor(Number(order.influenceWeight))
      if (!Number.isFinite(weight) || weight < 1) {
        return `passed invalid influenceWeight ${order.influenceWeight} (must be >= 1).`
      }
      const netInf = weight - myCongressWeight
      if (netInf > influence) {
        return `voted with influenceWeight ${weight} exceeding available influence (${influence + myCongressWeight}).`
      }
      influence -= netInf
      myCongressWeight = weight
    } else if (order.type === 'secret_pact') {
      if (!KINGDOM_IDS.includes(order.rivalId) || order.rivalId === me.id) {
        return `proposed secret pact with invalid rival "${order.rivalId}".`
      }
      if (!KINGDOM_IDS.includes(order.targetId) || order.targetId === me.id || order.targetId === order.rivalId) {
        return `proposed secret pact with invalid target "${order.targetId}" (must be a distinct third kingdom).`
      }
      if (me.atWarWith.includes(order.rivalId)) {
        return `proposed secret pact with "${order.rivalId}" while at war with them.`
      }
      const key = `${order.rivalId}:${order.targetId}`
      if (secretPactPairs.has(key)) {
        return `proposed duplicate secret pact with ${order.rivalId} against ${order.targetId}.`
      }
      if (influence < SECRET_PACT_COST.influence) {
        return `proposed secret pact without ${SECRET_PACT_COST.influence} influence (have ${influence}).`
      }
      influence -= SECRET_PACT_COST.influence
      secretPactPairs.add(key)
    } else {
      return `issued unsupported order type "${order.type}".`
    }
  }
  return null
}

export async function verifyDoctrine(kingdomId, code, { directive = null, before = null, requireChange = false } = {}) {
  const scenarios = buildCoreRehearsalScenarios(kingdomId)
  const dirScene = buildDirectiveScenario(kingdomId, directive)
  if (dirScene) scenarios.push(dirScene)

  return verifyBehavior(cleanDoctrineCode(code), SOVEREIGN_CONTRACT, scenarios, {
    compose: composeDoctrine,
    install: installSovereignHelpers,
    accept: validateOrdersAgainstObservation,
    ctx: 'SovereignCtx',
    result: 'TurnOrder[]',
    name: 'plan',
    steps: 650,
    memoryMB: 14,
    before: before ? cleanDoctrineCode(before) : null,
    requireChange,
  })
}

// ============================================================================
// Main Game Session Controller (World + Codebase Stores + Tinker Scheduler)
// ============================================================================

export function createGameSession({ seed = 2026 } = {}) {
  let world = createWorld(seed)
  let autoVizier = true
  let pendingProposal = null // { directive, code, note, diff, rehearsal, latencyMs, model }

  const telemetry = createTelemetryBus(80)
  const knowledgeLedger = createKnowledgeLedger({ maxEntries: 32 })
  const decisionLog = [] // Live decisions for Crown Lens
  const directives = [] // Active player standing orders for House Aurelia
  const codingFeed = [] // Ring buffer of autonomous code-writing events across all 4 kingdoms
  const codingStreamListeners = new Set()
  const inFlightCoding = new Set()
  let lastTriggerKey = {}
  let codingEventSeq = 0

  const stores = {}
  const codingLoops = {}

  function getCodingLoopStatuses() {
    const out = {}
    for (const id of KINGDOM_IDS) {
      out[id] = codingLoops[id]
        ? {
            ...codingLoops[id].status(),
            kingdomName: KINGDOM_META[id].name,
            color: KINGDOM_META[id].color,
            isPlayer: Boolean(KINGDOM_META[id].isPlayer),
          }
        : null
    }
    return out
  }

  function buildPublicAnalytics() {
    const raw = buildKingdomAnalytics(world, 'aurelia')
    const crownPointHistory = Object.fromEntries(
      KINGDOM_IDS.map((id) => [id, [...(world.kingdoms[id].crownPointHistory || [])]]),
    )
    return {
      payoffs: RIVAL_IDS.map((rId) => raw.payoffs[rId]).filter(Boolean),
      coalitionThreat: raw.coalitionThreat,
      winterForecast: raw.winterForecast,
      roiTable: raw.roiTable.slice(0, 10),
      crownPointHistory,
    }
  }

  function getCodingStreamSnapshot() {
    return {
      ok: true,
      season: world.season,
      seasonName: getSeasonName(world.season),
      codingLoops: getCodingLoopStatuses(),
      codingFeed: codingFeed.slice(0, 24),
      knowledge: knowledgeLedger.snapshot(16),
      analytics: buildPublicAnalytics(),
    }
  }

  function broadcastCodingEvent(eventType, detail = {}) {
    const payload = {
      eventType,
      at: Date.now(),
      season: world.season,
      seasonName: getSeasonName(world.season),
      detail,
      codingLoops: getCodingLoopStatuses(),
      codingFeed: codingFeed.slice(0, 24),
      knowledge: knowledgeLedger.snapshot(16),
      analytics: buildPublicAnalytics(),
    }
    for (const listener of codingStreamListeners) {
      try {
        listener(payload)
      } catch {
        // Ignore individual broken SSE subscriber
      }
    }
  }

  function subscribeCodingStream(listener) {
    codingStreamListeners.add(listener)
    return () => codingStreamListeners.delete(listener)
  }

  const codingTelemetryBridge = {
    emit(type, data = {}) {
      const entry = telemetry.emit(type, data)
      if (type.startsWith('live_code_')) {
        broadcastCodingEvent(type, data)
      }
      return entry
    },
  }

  function initStoresAndLoops() {
    for (const id of KINGDOM_IDS) {
      stores[id] = createCodebaseStore(SEED_DOCTRINES[id], {
        author: 'seed',
        note: `${KINGDOM_META[id].name} founding doctrine`,
      })
      codingLoops[id] = createLiveCodingLoop({
        agentId: id,
        store: stores[id],
        cooldownMs: isModelDisabled() ? 0 : 2500,
        telemetryBus: codingTelemetryBridge,
        knowledgeLedger,
        contract: SOVEREIGN_CONTRACT,
        synthesize: async ({ agentId, reason, currentCode, context }) =>
          synthesizeLiveDoctrine(agentId, reason, currentCode, context),
        verify: async (code, { before }) =>
          verifyDoctrine(id, code, { before, requireChange: true }),
        onSwap: (rev, draft) => {
          const added = rev.diff.filter((d) => d.kind === 'add').length
          const removed = rev.diff.filter((d) => d.kind === 'del').length
          const rehearsalArr = Array.isArray(rev.rehearsal) ? rev.rehearsal : rev.rehearsal?.results || []
          const feedEntry = {
            id: ++codingEventSeq,
            at: rev.at,
            season: world.season,
            seasonName: getSeasonName(world.season),
            kingdomId: id,
            kingdomName: KINGDOM_META[id].name,
            color: KINGDOM_META[id].color,
            stage: 'swapped',
            version: rev.version,
            author: draft?.model || rev.author,
            triggerKind: draft?.triggerKind || 'geopolitical_shift',
            reason: draft?.reason || rev.note,
            note: rev.note,
            diffSummary: { added, removed },
            diff: rev.diff.slice(0, 48),
            rehearsalPassed: rehearsalArr.filter((r) => r.ok).length,
            rehearsalTotal: rehearsalArr.length,
          }
          codingFeed.unshift(feedEntry)
          if (codingFeed.length > 30) codingFeed.length = 30
          world.turnLog.push({
            season: world.season,
            text:
              id === 'aurelia'
                ? `LIVE VIZIER CODE: House Aurelia hot-swapped Doctrine v${rev.version} (${rev.note})`
                : `LIVE RIVAL CODE: ${KINGDOM_META[id].name} hot-swapped Doctrine v${rev.version} (${rev.note})`,
          })
          world.animations.push({
            id: world.animations.length + 1,
            season: world.season,
            kind: 'adapt',
            kingdomId: id,
            note: rev.note,
          })
          broadcastCodingEvent('swapped', feedEntry)
        },
        onReject: (rev, problems) => {
          const feedEntry = {
            id: ++codingEventSeq,
            at: rev.at,
            season: world.season,
            seasonName: getSeasonName(world.season),
            kingdomId: id,
            kingdomName: KINGDOM_META[id].name,
            color: KINGDOM_META[id].color,
            stage: 'rejected',
            version: rev.version,
            author: rev.author,
            triggerKind: 'geopolitical_shift',
            reason: rev.note,
            note: rev.note,
            problems: [...problems].slice(0, 4),
            diffSummary: { added: 0, removed: 0 },
            diff: [],
            rehearsalPassed: 0,
            rehearsalTotal: 5,
          }
          codingFeed.unshift(feedEntry)
          if (codingFeed.length > 30) codingFeed.length = 30
          broadcastCodingEvent('rejected', feedEntry)
        },
      })
    }
  }

  initStoresAndLoops()

  let fastTierPromise = null
  let archTierPromise = null

  async function getFastTier() {
    if (isModelDisabled()) return null
    if (!fastTierPromise) {
      fastTierPromise = tinkerFastTier().catch((err) => {
        fastTierPromise = null
        telemetry.emit('tinker-error', { tier: 'fast', error: err.message })
        return null
      })
    }
    return fastTierPromise
  }

  async function getArchTier() {
    if (isModelDisabled()) return null
    if (!archTierPromise) {
      archTierPromise = tinkerArchitectTier().catch((err) => {
        archTierPromise = null
        telemetry.emit('tinker-error', { tier: 'architect', error: err.message })
        return null
      })
    }
    return archTierPromise
  }

  const scheduler = createScheduler({
    tiers: {
      fast: () => getFastTier(),
      architect: () => getArchTier(),
    },
    slots: { fast: 4, architect: 2 },
    kinds: {
      async judgment(tier, { kingdomId, question, options, evidence, situation }) {
        if (!tier) {
          return offlineJudgment(kingdomId, options, evidence)
        }
        const card = kingdomCard(kingdomId)
        const fn = mindFns.judgment.among(options)
        const t0 = Date.now()
        const res = await decided(tier, fn, [card, question, situation, evidence])
        const ms = Date.now() - t0
        return {
          value: res.value,
          probabilities: res.probabilities || null,
          model: tier.model,
          scored: Boolean(tier.scored && res.probabilities),
          ms,
        }
      },
      async diplomacy(tier, { rivalId, message }) {
        const ctx = buildDiplomaticContext(world, rivalId)
        const history = world.diplomacyLog[rivalId].slice(-6).map((h) => `${h.speaker}: ${h.text}`)
        if (!tier) {
          return offlineDiplomacy(rivalId, ctx, message)
        }
        const t0 = Date.now()
        const out = await tier.runtime.run(() => mindFns.diplomacy(kingdomCard(rivalId), ctx, history, message))
        return { ...out, ms: Date.now() - t0, model: tier.model }
      },
      async emissary(tier, { rivalId, triggerReason }) {
        const ctx = buildEmissaryContext(world, rivalId, triggerReason)
        if (!tier) {
          return offlineEmissary(rivalId, ctx)
        }
        const t0 = Date.now()
        const out = await tier.runtime.run(() => mindFns.emissary(kingdomCard(rivalId), ctx))
        return { ...out, ms: Date.now() - t0, model: tier.model }
      },
      async chronicle(tier, { season, seasonName, eventName, standings, highlights }) {
        if (!tier) {
          return offlineChronicle(season, seasonName, eventName, highlights)
        }
        const t0 = Date.now()
        const out = await tier.runtime.run(() => mindFns.chronicle(season, seasonName, eventName, standings, highlights))
        return { ...out, ms: Date.now() - t0, model: tier.model }
      },
    },
  })

  function kingdomCard(id) {
    const m = KINGDOM_META[id]
    return {
      id: m.id,
      name: m.name,
      sovereign: m.sovereign,
      archetype: m.archetype,
      temperament: m.temperament,
    }
  }

  // Execute one kingdom's TypeScript doctrine inside Native V8, answering any `ctx.decide(...)` via Tinker Fast!
  async function runKingdomDoctrine(kingdomId) {
    const body = composeDoctrine(stores[kingdomId].code())
    const obs = buildSovereignObservation(world, kingdomId, kingdomId === 'aurelia' ? directives : [])
    const replies = []
    const situation = summarizeSituation(world, kingdomId)
    let out

    for (let step = 0; step < 5; step++) {
      out = await run(body, structuredClone(obs), {
        install: installSovereignHelpers,
        replies,
        seed: world.seed + world.season * 31 + KINGDOM_IDS.indexOf(kingdomId) * 7,
        name: 'plan',
        steps: 700,
        memoryMB: 14,
      })
      if (out.kind !== 'ask') break

      const choice = await scheduler.run(
        'judgment',
        {
          kingdomId,
          question: out.question,
          options: out.options,
          evidence: out.evidence,
          situation,
        },
        { tier: 'fast', priority: URGENT },
      )
      replies.push({ key: out.key, value: choice.value })

      const decEntry = {
        id: decisionLog.length + 1,
        season: world.season,
        kingdomId,
        kingdomName: KINGDOM_META[kingdomId].name,
        key: out.key,
        question: out.question,
        options: out.options,
        chosen: choice.value,
        probabilities: choice.probabilities,
        scored: choice.scored,
        model: choice.model || 'offline',
        ms: choice.ms || 0,
      }
      decisionLog.unshift(decEntry)
      if (decisionLog.length > 32) decisionLog.length = 32
      telemetry.emit('decision', decEntry)
    }

    if (!out || out.kind !== 'done') {
      telemetry.emit('doctrine-error', { kingdomId, error: 'Doctrine exceeded decision limit.' })
      return []
    }

    world.kingdoms[kingdomId].doctrineState = out.state || {}
    const orders = Array.isArray(out.value) ? out.value : out.value ? [out.value] : []
    const executed = []
    for (const ord of orders) {
      const res = executeOrder(world, kingdomId, ord, { isManual: false })
      executed.push({ order: ord, ...res })
    }
    return executed
  }

  // Advance one complete Season (all kingdoms execute doctrines, economy updates, adaptations & chronicle run)
  async function advanceSeason({ runPlayerVizier = autoVizier, awaitCoding = isModelDisabled() } = {}) {
    if (world.gameOver) {
      return { ok: false, error: 'The campaign has already concluded. Start a new campaign to play again.' }
    }
    const seasonAtStart = world.season
    const logStartIndex = world.turnLog.length
    const prevSnap = captureGeoSnapshot()
    world.animations = []

    const orderSummary = {}
    for (const id of KINGDOM_IDS) {
      if (id === 'aurelia' && !runPlayerVizier) {
        orderSummary[id] = []
        continue
      }
      try {
        orderSummary[id] = await runKingdomDoctrine(id)
      } catch (err) {
        telemetry.emit('doctrine-error', { kingdomId: id, error: err.message })
        orderSummary[id] = [{ ok: false, message: err.message }]
      }
    }

    // Collect highlights from this season before advancing season counter
    const highlights = world.turnLog.slice(logStartIndex).map((e) => e.text).slice(-6)

    // Advance economy, healing, seasonal events, and check victory
    advanceSeasonEconomy(world)

    // Run any triggered Rival Sovereign Adaptations through the live coding loop
    const adaptations = []
    if (!world.gameOver && world.pendingAdaptations.length > 0) {
      const queue = world.pendingAdaptations.splice(0, 2)
      for (const req of queue) {
        const res = await adaptRivalDoctrine(req.rivalId, req.reason)
        if (res) adaptations.push(res)
      }
    }

    // Evaluate live geopolitical I/O shifts for Aurelia's Grand Vizier & all 3 Rival Sovereigns!
    const liveCodingTriggers = !world.gameOver
      ? await evaluateGeopoliticalShifts(prevSnap, { awaitAll: awaitCoding })
      : []

    // Generate seasonal chronicle
    const standings = [...KINGDOM_IDS]
      .sort((a, b) => world.kingdoms[b].crownPoints - world.kingdoms[a].crownPoints)
      .map((id) => `${KINGDOM_META[id].name}: ${world.kingdoms[id].crownPoints} CP`)

    let chron
    try {
      chron = await scheduler.run(
        'chronicle',
        {
          season: seasonAtStart,
          seasonName: world.event.seasonName,
          eventName: world.event.name,
          standings,
          highlights: highlights.length ? highlights : ['Kingdoms consolidated borders and prepared their treasuries.'],
        },
        { tier: 'fast', priority: STORY },
      )
    } catch {
      chron = offlineChronicle(seasonAtStart, world.event.seasonName, world.event.name, highlights)
    }

    world.chronicle.unshift({
      season: seasonAtStart,
      seasonName: world.event.seasonName,
      headline: String(chron?.headline || `Season ${seasonAtStart} Concludes`).slice(0, 90),
      subline: String(chron?.subline || highlights[0] || 'The four houses weigh their next gambit.').slice(0, 180),
      spotlightKingdom: KINGDOM_IDS.includes(chron?.spotlightKingdom) ? chron.spotlightKingdom : 'aurelia',
    })
    if (world.chronicle.length > 24) world.chronicle.length = 24

    // Proactively dispatch an unsolicited Rival Emissary if conditions warrant
    let emissary = null
    if (!world.gameOver && !world.pendingEmissary) {
      emissary = await maybeDispatchEmissary()
    }

    // Record key continental strategic lessons into the shared Knowledge Aggregation Ledger
    const leaderId = [...KINGDOM_IDS].sort((a, b) => world.kingdoms[b].crownPoints - world.kingdoms[a].crownPoints)[0]
    if (leaderId) {
      const ldr = world.kingdoms[leaderId]
      knowledgeLedger.record({
        key: `season:${seasonAtStart}:leader:${leaderId}`,
        category: 'strategy',
        rule: `${KINGDOM_META[leaderId].name} leads at Season ${seasonAtStart} (${ldr.crownPoints} CP); contest Wonders, Ruins, and Congress decrees.`,
        evidence: `${getSeasonName(seasonAtStart)} standings · ${highlights[0] || 'Continental maneuvering'}`,
        scoreDelta: Math.max(1, Math.round(ldr.crownPoints / 12)),
        author: leaderId,
        outcome: 'verified',
        tags: ['crown-points', getSeasonName(seasonAtStart).toLowerCase()],
      })
    }
    for (const anim of world.animations || []) {
      if (anim.kind === 'wonder') {
        knowledgeLedger.record({
          key: `wonder:${anim.wonder || anim.label || seasonAtStart}`,
          category: 'wonder',
          rule: `World Wonder completed (${anim.label || anim.wonder || 'Monument'}) — massive Crown Point swing.`,
          evidence: `Season ${seasonAtStart} at (${anim.q},${anim.r})`,
          scoreDelta: 6,
          author: anim.ownerId || 'aurelia',
          outcome: 'verified',
          tags: ['wonder', 'milestone'],
        })
      } else if (anim.kind === 'capture') {
        knowledgeLedger.record({
          key: `capture:${seasonAtStart}:${anim.q}:${anim.r}`,
          category: 'combat',
          rule: `Border siege captured key stronghold at (${anim.q},${anim.r}); fortify frontier passes before Winter.`,
          evidence: `Season ${seasonAtStart} campaign`,
          scoreDelta: 3,
          author: anim.ownerId || 'aurelia',
          outcome: 'verified',
          tags: ['siege', 'combat'],
        })
      }
    }

    telemetry.emit('season-resolved', {
      season: seasonAtStart,
      nextSeason: world.season,
      adaptations: adaptations.map((a) => a.rivalId),
      emissary: emissary?.rivalId || null,
    })

    return {
      ok: true,
      seasonResolved: seasonAtStart,
      orders: orderSummary,
      adaptations,
      liveCodingTriggers,
      emissary,
      chronicle: world.chronicle[0],
      state: getPublicState(),
    }
  }

  async function maybeDispatchEmissary() {
    if (world.pendingEmissary || world.gameOver) return null
    const player = world.kingdoms.aurelia
    let best = null

    for (const rId of RIVAL_IDS) {
      const r = world.kingdoms[rId]
      const lead = player.crownPoints - r.crownPoints
      const broken = r.memory?.brokenTreaties?.length || 0
      const prov = r.memory?.borderProvocations || 0
      const hasGrudge = (r.memory?.grudges?.length || 0) > 0
      let score = 0
      let reason = ''

      if (r.betrayedBy.aurelia || broken > 0) {
        score = 100 + broken * 10
        reason = `House Aurelia broke a sworn treaty with ${KINGDOM_META[rId].name}`
      } else if (prov >= 1 && getTreaty(world, 'aurelia', rId).kind !== 'alliance') {
        score = 80 + prov * 8
        reason = `House Aurelia provoked ${KINGDOM_META[rId].name}'s frontier borders (${prov} times)`
      } else if (lead >= 12 || player.wonders.length > 0) {
        score = 70 + Math.max(0, lead)
        reason =
          player.wonders.length > 0
            ? `House Aurelia built a World Wonder and threatens continental hegemony (+${lead} CP lead)`
            : `House Aurelia holds a commanding +${lead} Crown Point lead over ${KINGDOM_META[rId].name}`
      } else if (world.season >= 2 && world.season - world.lastEmissarySeason >= 2) {
        const rel = r.relations.aurelia ?? 0
        score = 40 + (hasGrudge ? 12 : 0) + (rel >= 15 ? 10 : 0) + (rId === 'azure' ? 6 : 0)
        reason =
          rel >= 15
            ? `${KINGDOM_META[rId].name} seeks a dynastic Royal Marriage or grand pact in ${getSeasonName(world.season)}`
            : `${KINGDOM_META[rId].name} probes House Aurelia with an unexpected diplomatic gambit`
      }

      if (score > 0 && (!best || score > best.score)) {
        best = { rivalId: rId, score, reason }
      }
    }

    if (!best) return null
    // Rate-limit routine emissaries (urgent betrayal/provocation can fire sooner)
    if (best.score < 80 && world.season - world.lastEmissarySeason < 2) return null

    const res = await triggerEmissary(best.rivalId, best.reason)
    return res.ok ? res.emissary : null
  }

  async function triggerEmissary(rivalId, triggerReason = '') {
    if (!RIVAL_IDS.includes(rivalId)) return { ok: false, error: `Unknown rival "${rivalId}".` }
    const reason = triggerReason || `${KINGDOM_META[rivalId].name} dispatches a royal envoy in Season ${world.season}`
    let raw
    try {
      raw = await scheduler.run('emissary', { rivalId, triggerReason: reason }, { tier: 'fast', priority: NEAR })
    } catch {
      raw = offlineEmissary(rivalId, buildEmissaryContext(world, rivalId, reason))
    }

    const player = world.kingdoms.aurelia
    const validKinds = ['ultimatum', 'coalition_warning', 'royal_marriage', 'secret_backstab', 'tribute_demand']
    const validTreaties = ['keep', 'non_aggression', 'trade_pact', 'alliance', 'war']
    const otherTarget =
      raw?.targetRivalId && RIVAL_IDS.includes(raw.targetRivalId) && raw.targetRivalId !== rivalId
        ? raw.targetRivalId
        : RIVAL_IDS.find((id) => id !== rivalId) || null

    const emissary = {
      id: `em-${world.nextEmissarySerial++}`,
      season: world.season,
      seasonName: getSeasonName(world.season),
      rivalId,
      rivalName: KINGDOM_META[rivalId].name,
      sovereign: KINGDOM_META[rivalId].sovereign,
      color: KINGDOM_META[rivalId].color,
      triggerReason: reason,
      grudges: [...(world.kingdoms[rivalId].memory?.grudges || [])].slice(0, 4),
      kind: validKinds.includes(raw?.kind) ? raw.kind : 'ultimatum',
      title: String(raw?.title || `Royal Decree from ${KINGDOM_META[rivalId].name}`).slice(0, 80),
      speech: String(raw?.speech || 'Hear the words of our throne and answer before the season turns.').slice(0, 460),
      targetRivalId: otherTarget,
      demandGold: clamp(Math.round(Number(raw?.demandGold) || 0), 0, Math.min(40, player.gold)),
      demandIron: clamp(Math.round(Number(raw?.demandIron) || 0), 0, Math.min(18, player.iron)),
      demandGrain: clamp(Math.round(Number(raw?.demandGrain) || 0), 0, Math.min(20, player.grain)),
      proposedTreaty: validTreaties.includes(raw?.proposedTreaty) ? raw.proposedTreaty : 'non_aggression',
      acceptSummary: String(raw?.acceptSummary || 'Accept the envoy terms and seal the proposed pact.').slice(0, 140),
      counterSummary: String(raw?.counterSummary || 'Spend Influence to negotiate softer terms and avoid conflict.').slice(0, 140),
      defySummary: String(raw?.defySummary || 'Defy the envoy boldly for +12 Influence, risking fury or war.').slice(0, 140),
      model: raw?.model || 'offline',
      ms: raw?.ms || 0,
    }

    world.pendingEmissary = emissary
    world.lastEmissarySeason = world.season
    world.turnLog.push({
      season: world.season,
      text: `EMISSARY ARRIVES: ${emissary.sovereign} sent "${emissary.title}"!`,
    })
    telemetry.emit('emissary-dispatched', {
      rivalId,
      kind: emissary.kind,
      title: emissary.title,
      model: emissary.model,
      ms: emissary.ms,
    })
    return { ok: true, emissary, state: getPublicState() }
  }

  function respondEmissary(choice) {
    const prevSnap = captureGeoSnapshot()
    const res = resolveEmissaryChoice(world, choice)
    if (res.ok) {
      telemetry.emit('emissary-resolved', { choice: res.choice, message: res.message })
      void evaluateGeopoliticalShifts(prevSnap, { awaitAll: false })
    }
    return { ...res, state: getPublicState() }
  }

  // Grand Vizier Code Forge: rewrite House Aurelia's doctrine from plain English, verify, and preview/enact!
  async function forgeDirective({ directive, preview = true }) {
    const clean = String(directive || '').trim()
    if (!clean) throw Error('Directive cannot be empty.')
    const store = stores.aurelia
    const prevCode = store.code()
    const nextDirectives = [...directives, clean].slice(-6)
    const recentTelemetry = world.turnLog.slice(-6).map((e) => `S${e.season}: ${e.text}`)
    const t0 = Date.now()
    const tier = await getArchTier()

    let candidateCode = ''
    let candidateNote = ''
    let lastReport = null
    let attempts = 1
    let modelName = tier?.model || 'offline-vizier'

    if (!tier) {
      // Deterministic offline synthesizer for tests & offline mode
      const synth = offlineForgeDoctrine(prevCode, clean)
      candidateCode = synth.code
      candidateNote = synth.note
      lastReport = await verifyDoctrine('aurelia', candidateCode, {
        directive: clean,
        before: prevCode,
        requireChange: true,
      })
    } else {
      const repaired = await tier.runtime.run(async () => {
        const draft = async (codeSoFar, problems) => {
          try {
            const res = await mindFns.vizier_forge(
              kingdomCard('aurelia'),
              SOVEREIGN_CONTRACT,
              clean,
              codeSoFar,
              nextDirectives,
              recentTelemetry,
              problems,
            )
            return {
              code: cleanDoctrineCode(res?.code ?? codeSoFar),
              note: String(res?.note || `Grand Vizier enacted: ${clean}`).trim().slice(0, 140),
            }
          } catch (err) {
            if (err?.reason === 'budget-exhausted') return { code: codeSoFar, note: 'Holding current doctrine.' }
            throw err
          }
        }

        const first = await draft(prevCode, [])
        return semanticRepair(first, {
          attempts: 2,
          identity: (val) => cleanDoctrineCode(val?.code),
          check: async (val) => {
            const report = await verifyDoctrine('aurelia', val?.code ?? '', {
              directive: clean,
              before: prevCode,
              requireChange: true,
            })
            lastReport = report
            return report.problems
          },
          fix: (val, problems) => draft(val?.code ?? prevCode, problems),
        })
      })
      attempts = repaired.attempts || 1
      candidateCode = cleanDoctrineCode(repaired.value?.code || prevCode)
      candidateNote = repaired.value?.note || `Grand Vizier enacted: ${clean}`
    }

    const latencyMs = Date.now() - t0
    const diff = store.current().code === candidateCode ? [] : computeLineDiff(prevCode, candidateCode)

    if (!lastReport?.ok) {
      const rej = store.reject(candidateCode, lastReport?.problems || ['Verification failed'], {
        author: modelName,
        note: `Rejected directive: ${clean}`,
        rehearsal: lastReport,
      })
      telemetry.emit('forge-rejected', { directive: clean, problems: rej.problems, latencyMs, model: modelName })
      return {
        ok: false,
        preview: Boolean(preview),
        directive: clean,
        code: candidateCode,
        note: candidateNote,
        diff: rej.diff,
        rehearsal: lastReport,
        problems: rej.problems,
        latencyMs,
        model: modelName,
        attempts,
      }
    }

    if (preview) {
      pendingProposal = {
        directive: clean,
        code: candidateCode,
        note: candidateNote,
        diff,
        rehearsal: lastReport,
        latencyMs,
        model: modelName,
        attempts,
        at: Date.now(),
      }
      telemetry.emit('forge-preview', { directive: clean, note: candidateNote, latencyMs, model: modelName })
      return {
        ok: true,
        preview: true,
        enacted: false,
        proposal: pendingProposal,
      }
    }

    // Enact immediately
    directives.push(clean)
    if (directives.length > 6) directives.shift()
    const committed = store.commit(candidateCode, {
      author: modelName,
      note: candidateNote,
      rehearsal: lastReport,
    })
    pendingProposal = null
    telemetry.emit('forge-enacted', {
      version: committed.version,
      directive: clean,
      note: committed.note,
      latencyMs,
      model: modelName,
    })
    return {
      ok: true,
      preview: false,
      enacted: true,
      revision: committed,
      rehearsal: lastReport,
      latencyMs,
      model: modelName,
      attempts,
    }
  }

  // Enact pending previewed proposal OR verify & enact direct TypeScript edits from the Code Forge!
  async function updateDoctrine({ action = 'enact', code = null, note = '' } = {}) {
    const store = stores.aurelia
    if (action === 'discard') {
      pendingProposal = null
      return { ok: true, discarded: true, state: getPublicState() }
    }
    if (action === 'enact' && !code) {
      if (!pendingProposal) throw Error('No pending Grand Vizier doctrine proposal to enact.')
      directives.push(pendingProposal.directive)
      if (directives.length > 6) directives.shift()
      const committed = store.commit(pendingProposal.code, {
        author: pendingProposal.model || 'tinker-architect',
        note: pendingProposal.note || pendingProposal.directive,
        rehearsal: pendingProposal.rehearsal,
      })
      telemetry.emit('forge-enacted', {
        version: committed.version,
        directive: pendingProposal.directive,
        note: committed.note,
        model: pendingProposal.model,
      })
      pendingProposal = null
      return { ok: true, enacted: true, revision: committed, state: getPublicState() }
    }

    // Direct manual code edit (or verify-only)
    const cleaned = cleanDoctrineCode(code)
    if (!cleaned) throw Error('Doctrine code cannot be empty.')
    const prevCode = store.code()
    const report = await verifyDoctrine('aurelia', cleaned, { before: prevCode, requireChange: false })
    if (!report.ok) {
      const rej = store.reject(cleaned, report.problems, {
        author: 'player',
        note: note || 'Manual doctrine edit failed verification',
        rehearsal: report,
      })
      return { ok: false, problems: report.problems, rehearsal: report, revision: rej }
    }
    if (action === 'verify') {
      return {
        ok: true,
        verified: true,
        diff: computeLineDiff(prevCode, cleaned),
        rehearsal: report,
      }
    }
    const committed = store.commit(cleaned, {
      author: 'player',
      note: note || 'Royal edict edited directly in Code Forge',
      rehearsal: report,
    })
    pendingProposal = null
    telemetry.emit('doctrine-edited', { version: committed.version, note: committed.note })
    return { ok: true, enacted: true, revision: committed, rehearsal: report, state: getPublicState() }
  }

  function rollbackDoctrine(version) {
    const rev = stores.aurelia.rollback(version !== undefined ? Number(version) : undefined)
    if (!rev) return { ok: false, error: 'No earlier accepted doctrine revision to roll back to.' }
    pendingProposal = null
    telemetry.emit('doctrine-rollback', { version: rev.version, note: rev.note })
    return { ok: true, revision: rev, state: getPublicState() }
  }

  function captureGeoSnapshot() {
    const cpByKingdom = {}
    for (const id of KINGDOM_IDS) cpByKingdom[id] = world.kingdoms[id].crownPoints
    const treatiesByKey = {}
    for (const [k, v] of Object.entries(world.treaties)) treatiesByKey[k] = v.kind
    return {
      season: world.season,
      cpByKingdom,
      treatiesByKey,
      wondersCount: Object.keys(world.wondersBuilt || {}).length,
    }
  }

  async function synthesizeLiveDoctrine(kingdomId, reason, currentCode, context = {}) {
    const triggerKind = context.triggerKind || 'geopolitical_shift'
    const analytics = buildKingdomAnalytics(world, kingdomId)
    const threat = analytics.coalitionThreat
    const winter = analytics.winterForecast
    const topRoi = analytics.roiTable.slice(0, 4).map((r) => `${r.label} (+${r.marginalCp6s} CP / ${r.marginalGold6s}g)`)
    const tier = await getArchTier()

    if (!tier) {
      const synth = offlineLiveSynthesize(kingdomId, reason, currentCode, {
        triggerKind,
        threat,
        winter,
        payoffs: analytics.payoffs,
        roiTable: analytics.roiTable,
        season: world.season,
      })
      return { code: synth.code, note: synth.note, model: 'offline-live', triggerKind, reason }
    }

    const geoTelemetry = [
      `Trigger (${triggerKind}): ${reason}`,
      `Coalition Threat: leader=${threat.leaderName} (${threat.leaderCp} CP, ${threat.cpPerSeason} CP/s, coalitionRequired=${threat.coalitionRequired}, action=${threat.recommendedAction})`,
      `Winter Logistics: ${winter.seasonsUntilWinter} seasons until Winter, exposedArmies=${winter.exposedArmies.length}, projectedAttrition=${winter.totalProjectedAttrition}`,
      `Top 6-Season ROI: ${topRoi.join('; ')}`,
      ...world.turnLog.slice(-4).map((e) => `S${e.season}: ${e.text}`),
    ]

    if (kingdomId === 'aurelia') {
      const autoDirective = `Autonomous Grand Vizier update (${triggerKind}): ${reason}. Leverage ctx.gameTheory.payoffMatrix, ctx.gameTheory.coalitionThreat, ctx.logistics.winterForecast, and ctx.economics.roiTable to counter this shift.`
      const repaired = await tier.runtime.run(async () => {
        const draft = async (codeSoFar, problems) => {
          try {
            const res = await mindFns.vizier_forge(
              kingdomCard('aurelia'),
              SOVEREIGN_CONTRACT,
              autoDirective,
              codeSoFar,
              directives,
              geoTelemetry,
              problems,
            )
            return {
              code: cleanDoctrineCode(res?.code ?? codeSoFar),
              note: String(res?.note || `Vizier live update: ${reason}`).trim().slice(0, 140),
            }
          } catch (err) {
            if (err?.reason === 'budget-exhausted') return { code: codeSoFar, note: 'Holding current doctrine.' }
            throw err
          }
        }
        const first = await draft(currentCode, [])
        return semanticRepair(first, {
          attempts: 2,
          identity: (val) => cleanDoctrineCode(val?.code),
          check: async (val) => {
            const report = await verifyDoctrine('aurelia', val?.code ?? '', {
              before: currentCode,
              requireChange: true,
            })
            return report.problems
          },
          fix: (val, problems) => draft(val?.code ?? currentCode, problems),
        })
      })
      return {
        code: cleanDoctrineCode(repaired.value?.code || currentCode),
        note: repaired.value?.note || `Vizier live update: ${reason}`,
        model: tier.model,
        triggerKind,
        reason,
      }
    }

    // Rival Sovereign live synthesis via mind/rival_adapt.nl
    const ranked = [...KINGDOM_IDS].sort((a, b) => world.kingdoms[b].crownPoints - world.kingdoms[a].crownPoints)
    const brief = {
      season: world.season,
      seasonName: getSeasonName(world.season),
      reason: `[${triggerKind}] ${reason}`,
      crownRank: ranked.indexOf(kingdomId) + 1,
      crownGapToLeader: world.kingdoms[ranked[0]].crownPoints - world.kingdoms[kingdomId].crownPoints,
      playerStrategyObserved: [...world.playerActionHistory.slice(-4), ...geoTelemetry.slice(0, 3)],
      recentLosses: world.kingdoms[kingdomId].recentLosses.slice(-4),
      grudges: [...(world.kingdoms[kingdomId].memory?.grudges || [])].slice(0, 5),
      treatiesSummary: KINGDOM_IDS.filter((id) => id !== kingdomId).map(
        (id) => `${KINGDOM_META[id].name}: ${getTreaty(world, kingdomId, id).kind}`,
      ),
    }

    const repaired = await tier.runtime.run(async () => {
      const draft = async (codeSoFar, problems) => {
        try {
          const res = await mindFns.rival_adapt(kingdomCard(kingdomId), SOVEREIGN_CONTRACT, brief, codeSoFar, problems)
          return {
            code: cleanDoctrineCode(res?.code ?? codeSoFar),
            note: String(res?.note || `${KINGDOM_META[kingdomId].name} revised doctrine.`).trim().slice(0, 140),
          }
        } catch (err) {
          if (err?.reason === 'budget-exhausted') return { code: codeSoFar, note: 'Maintained doctrine.' }
          throw err
        }
      }
      const first = await draft(currentCode, [])
      return semanticRepair(first, {
        attempts: 2,
        identity: (val) => cleanDoctrineCode(val?.code),
        check: async (val) => {
          const report = await verifyDoctrine(kingdomId, val?.code ?? '', {
            before: currentCode,
            requireChange: true,
          })
          return report.problems
        },
        fix: (val, problems) => draft(val?.code ?? currentCode, problems),
      })
    })
    return {
      code: cleanDoctrineCode(repaired.value?.code || currentCode),
      note: repaired.value?.note || `${KINGDOM_META[kingdomId].name} adapted doctrine.`,
      model: tier.model,
      triggerKind,
      reason,
    }
  }

  function triggerLiveCoding(kingdomId, reason, context = {}, { force = false } = {}) {
    const loop = codingLoops[kingdomId]
    if (!loop) return Promise.resolve({ skipped: true, reason: 'unknown_kingdom' })
    const p = loop.trigger(reason, context, { force }).finally(() => {
      inFlightCoding.delete(p)
    })
    inFlightCoding.add(p)
    return p
  }

  async function waitForCodingLoops() {
    if (inFlightCoding.size === 0) return
    await Promise.allSettled([...inFlightCoding])
  }

  async function evaluateGeopoliticalShifts(prevSnap, { awaitAll = false } = {}) {
    if (world.gameOver) return []
    const triggered = []

    // Detect global treaty breaks & wonder race shifts since prevSnap
    const brokenPairs = []
    if (prevSnap?.treatiesByKey) {
      for (const [k, t] of Object.entries(world.treaties)) {
        const prevKind = prevSnap.treatiesByKey[k]
        if (prevKind && prevKind !== 'war' && t.kind === 'war') {
          brokenPairs.push({ a: t.a, b: t.b, prevKind })
        }
      }
    }
    const wonderJustBuilt = (prevSnap?.wondersCount ?? 0) < Object.keys(world.wondersBuilt || {}).length
    const unclaimedWonders = WONDER_IDS.filter((w) => !world.wondersBuilt?.[w]).length

    const tasks = []
    for (const id of KINGDOM_IDS) {
      const loop = codingLoops[id]
      if (!loop || loop.isBusy()) continue

      const threat = computeCoalitionThreat(world, id)
      const winter = computeWinterForecast(world, id)

      let triggerKind = null
      let reason = null

      // 1. Treaty break affecting this kingdom
      const brokenForMe = brokenPairs.find((bp) => bp.a === id || bp.b === id)
      if (brokenForMe) {
        const foeId = brokenForMe.a === id ? brokenForMe.b : brokenForMe.a
        triggerKind = 'treaty_break'
        reason = `Treaty with ${KINGDOM_META[foeId].name} shattered into War (was ${brokenForMe.prevKind.replace('_', ' ')})`
      }

      // 2. Rival CP surge / Coalition Equilibrium required (mid-game runaway threat, season >= 3)
      if (!triggerKind && world.season >= 3) {
        const surgingRival = KINGDOM_IDS.filter((other) => other !== id).find((other) => {
          const prevCp = prevSnap?.cpByKingdom?.[other]
          return (
            prevCp !== undefined &&
            world.kingdoms[other].crownPoints >= 75 &&
            world.kingdoms[other].crownPoints - prevCp >= 22
          )
        })
        if (surgingRival) {
          triggerKind = 'rival_cp_surge'
          reason = `${KINGDOM_META[surgingRival].name} surged to ${world.kingdoms[surgingRival].crownPoints} CP (${threat.cpPerSeason} CP/season)`
        } else if (!threat.isSelfLeading && threat.coalitionRequired && (threat.leaderCp >= 85 || threat.gapToLeader >= 22)) {
          triggerKind = 'rival_cp_surge'
          reason = `${threat.leaderName} threatens runaway victory (${threat.leaderCp} CP, ${threat.seasonsToLeaderVictory} seasons to 120 CP)`
        }
      }

      // 3. Winter approaching with exposed armies
      if (!triggerKind && winter.seasonsUntilWinter <= 1 && winter.exposedArmies.length > 0) {
        triggerKind = 'winter_attrition'
        reason =
          winter.seasonsUntilWinter === 0
            ? `Winter freeze active with ${winter.exposedArmies.length} exposed armies (-${winter.totalProjectedAttrition} projected Str)`
            : `Winter arrives next season with ${winter.exposedArmies.length} unsupplied/pass-exposed armies`
      }

      // 4. Wonder race triggered
      if (!triggerKind && unclaimedWonders > 0) {
        const k = world.kingdoms[id]
        const nearWonder = world.season >= 4 && k.gold >= 95 && k.influence >= 20
        if (wonderJustBuilt || nearWonder) {
          triggerKind = 'wonder_race'
          reason = wonderJustBuilt
            ? `World Wonder race escalated (${WONDER_IDS.length - unclaimedWonders}/${WONDER_IDS.length} claimed)`
            : `Treasury primed for World Wonder race (${k.gold}g / ${k.iron}ir / ${k.influence}inf)`
        }
      }

      if (!triggerKind) continue
      const dedupeKey = `${triggerKind}:${Math.floor(world.season / 2)}`
      if (lastTriggerKey[id] === dedupeKey && triggerKind !== 'treaty_break') continue
      lastTriggerKey[id] = dedupeKey

      triggered.push({ kingdomId: id, triggerKind, reason })
      const p = triggerLiveCoding(id, reason, { triggerKind }, { force: triggerKind === 'treaty_break' })
      tasks.push(p)
    }

    if (awaitAll && tasks.length > 0) {
      await Promise.allSettled(tasks)
    }
    return triggered
  }

  // Rival Sovereign Adaptation routed through the unified live coding loop
  async function adaptRivalDoctrine(rivalId, reason) {
    if (!RIVAL_IDS.includes(rivalId)) return null
    const t0 = Date.now()
    const res = await triggerLiveCoding(
      rivalId,
      reason,
      { triggerKind: /betray|broke/i.test(reason) ? 'treaty_break' : 'rival_adaptation' },
      { force: true },
    )
    const latencyMs = Date.now() - t0
    if (res?.ok && res.rev) {
      telemetry.emit('rival-adapted', {
        rivalId,
        version: res.rev.version,
        reason,
        note: res.rev.note,
        latencyMs,
      })
      return { ok: true, rivalId, version: res.rev.version, note: res.rev.note, reason, latencyMs }
    }
    return { ok: false, rivalId, reason }
  }

  // Live Diplomacy Envoy via mind/diplomacy.nl (Tinker Fast)
  async function sendDiplomacy({ rivalId, message }) {
    if (!RIVAL_IDS.includes(rivalId)) throw Error(`Unknown rival kingdom "${rivalId}".`)
    const cleanMsg = String(message || '').trim()
    if (!cleanMsg) throw Error('Envoy message cannot be empty.')

    const rival = world.kingdoms[rivalId]
    const player = world.kingdoms.aurelia
    const prevSnap = captureGeoSnapshot()
    world.diplomacyLog[rivalId].push({ season: world.season, speaker: 'House Aurelia', text: cleanMsg })

    const outcome = await scheduler.run('diplomacy', { rivalId, message: cleanMsg }, { tier: 'fast', priority: URGENT })

    // Clamp & apply concrete outcomes cleanly on the exact world engine
    const relDelta = clamp(Math.round(Number(outcome.relationDelta) || 0), -30, 30)
    rival.relations.aurelia = clamp((rival.relations.aurelia ?? 0) + relDelta, -100, 100)
    player.relations[rivalId] = clamp((player.relations[rivalId] ?? 0) + Math.round(relDelta * 0.6), -100, 100)

    const goldTx = clamp(Math.round(Number(outcome.goldTransfer) || 0), -Math.min(50, player.gold), Math.min(50, rival.gold))
    const grainTx = clamp(Math.round(Number(outcome.grainTransfer) || 0), -Math.min(25, player.grain), Math.min(25, rival.grain))
    const ironTx = clamp(Math.round(Number(outcome.ironTransfer) || 0), -Math.min(20, player.iron), Math.min(20, rival.iron))

    player.gold = Math.max(0, player.gold + goldTx)
    rival.gold = Math.max(0, rival.gold - goldTx)
    player.grain = Math.max(0, player.grain + grainTx)
    rival.grain = Math.max(0, rival.grain - grainTx)
    player.iron = Math.max(0, player.iron + ironTx)
    rival.iron = Math.max(0, rival.iron - ironTx)

    const validTreaties = ['none', 'non_aggression', 'trade_pact', 'alliance', 'war']
    let appliedTreaty = getTreaty(world, 'aurelia', rivalId).kind
    if (outcome.treatyChange && outcome.treatyChange !== 'keep' && validTreaties.includes(outcome.treatyChange)) {
      if (outcome.treatyChange === 'war' && appliedTreaty !== 'war') {
        setTreaty(world, 'aurelia', rivalId, 'war', { brokenBy: rivalId })
      } else {
        setTreaty(world, 'aurelia', rivalId, outcome.treatyChange)
      }
      appliedTreaty = outcome.treatyChange
      world.animations.push({
        id: world.animations.length + 1,
        season: world.season,
        kind: 'treaty',
        from: 'aurelia',
        to: rivalId,
        treatyKind: appliedTreaty,
        label: appliedTreaty.replace('_', ' '),
      })
    }

    const replyText = String(outcome.reply || 'We have heard your envoy and shall weigh our reply.').trim()
    const summaryText = String(outcome.summary || `${KINGDOM_META[rivalId].name} responded (${outcome.decision || 'counter'}).`).trim()

    world.diplomacyLog[rivalId].push({
      season: world.season,
      speaker: KINGDOM_META[rivalId].sovereign,
      text: replyText,
      decision: outcome.decision || 'counter',
      treaty: appliedTreaty,
      summary: summaryText,
    })
    if (world.diplomacyLog[rivalId].length > 24) world.diplomacyLog[rivalId].shift()

    world.turnLog.push({ season: world.season, text: `ENVOY (${KINGDOM_META[rivalId].name}): ${summaryText}` })
    recomputeCrownPoints(world)
    checkVictory(world)
    void evaluateGeopoliticalShifts(prevSnap, { awaitAll: false })

    telemetry.emit('diplomacy', {
      rivalId,
      decision: outcome.decision,
      treaty: appliedTreaty,
      relationDelta: relDelta,
      ms: outcome.ms || 0,
      model: outcome.model || 'offline',
    })

    return {
      ok: true,
      rivalId,
      outcome: {
        reply: replyText,
        decision: outcome.decision || 'counter',
        treaty: appliedTreaty,
        relationDelta: relDelta,
        goldTransfer: goldTx,
        grainTransfer: grainTx,
        ironTransfer: ironTx,
        summary: summaryText,
        ms: outcome.ms || 0,
        model: outcome.model || 'offline',
      },
      state: getPublicState(),
    }
  }

  function applyManualAction(order) {
    if (world.gameOver) return { ok: false, message: 'Campaign is already over.' }
    const prevSnap = captureGeoSnapshot()
    const res = executeOrder(world, 'aurelia', order, { isManual: true })
    if (res.ok) {
      checkVictory(world)
      telemetry.emit('manual-action', { order, message: res.message })
      if (order?.type === 'build_wonder' || order?.type === 'move' || order?.type === 'treaty') {
        void evaluateGeopoliticalShifts(prevSnap, { awaitAll: false })
      }
    }
    return { ...res, state: getPublicState() }
  }

  function setAutoVizier(flag) {
    autoVizier = Boolean(flag)
    return { ok: true, autoVizier }
  }

  function resetGame({ seed: newSeed } = {}) {
    world = createWorld(newSeed ?? Math.floor(Date.now() % 100000))
    pendingProposal = null
    directives.length = 0
    decisionLog.length = 0
    codingFeed.length = 0
    lastTriggerKey = {}
    initStoresAndLoops()
    telemetry.emit('new-campaign', { seed: world.seed })
    broadcastCodingEvent('reset', { seed: world.seed })
    return { ok: true, state: getPublicState() }
  }

  function getPublicState() {
    const aureliaScouted = world.kingdoms.aurelia.scoutedRivals || {}
    const rivalIntel = {}
    for (const rId of RIVAL_IDS) {
      const st = stores[rId]
      const cur = st.current()
      const scoutInfo = aureliaScouted[rId]
      const hasSunspire = world.kingdoms.aurelia.wonders.includes('sunspire_observatory')
      const isScouted = Boolean(hasSunspire || (scoutInfo && scoutInfo.expiresSeason >= world.season))
      rivalIntel[rId] = {
        id: rId,
        name: KINGDOM_META[rId].name,
        sovereign: KINGDOM_META[rId].sovereign,
        archetype: KINGDOM_META[rId].archetype,
        color: KINGDOM_META[rId].color,
        treaty: getTreaty(world, 'aurelia', rId).kind,
        relation: world.kingdoms[rId].relations.aurelia ?? 0,
        betrayedByPlayer: Boolean(world.kingdoms[rId].betrayedBy.aurelia),
        grudges: [...(world.kingdoms[rId].memory?.grudges || [])],
        borderProvocations: world.kingdoms[rId].memory?.borderProvocations || 0,
        brokenTreatiesCount: world.kingdoms[rId].memory?.brokenTreaties?.length || 0,
        techs: [...world.kingdoms[rId].techs],
        wonders: [...world.kingdoms[rId].wonders],
        version: cur.version,
        lastAdaptationNote: cur.note,
        adaptedCount: Math.max(0, st.history(20).filter((r) => r.accepted).length - 1),
        scouted: isScouted,
        code: isScouted ? cur.code : null,
        diff: isScouted ? cur.diff : [],
        history: st.history(8).map((r) => ({
          version: r.version,
          at: r.at,
          author: r.author,
          note: r.note,
          accepted: r.accepted,
        })),
      }
    }

    return {
      seed: world.seed,
      season: world.season,
      seasonName: getSeasonName(world.season),
      seasonRules: SEASON_RULES,
      maxSeasons: world.maxSeasons,
      victoryTarget: world.victoryTarget,
      event: world.event,
      gameOver: world.gameOver,
      winnerId: world.winnerId,
      winReason: world.winReason,
      autoVizier,
      meta: KINGDOM_META,
      unitStats: UNIT_STATS,
      buildingStats: BUILDING_STATS,
      techCatalog: TECH_CATALOG,
      wonderCatalog: WONDER_CATALOG,
      wondersBuilt: world.wondersBuilt,
      mercenaryCost: mercenaryCostFor(world, 'aurelia'),
      spyCosts: {
        scout: spyCostFor(world, 'aurelia', 'scout'),
        sabotage: spyCostFor(world, 'aurelia', 'sabotage'),
      },
      caravanCost: CARAVAN_COST,
      secretPactCost: SECRET_PACT_COST,
      auctionCatalog: AUCTION_CATALOG,
      congressCatalog: CONGRESS_CATALOG,
      activeAuction: buildAuctionView(world, 'aurelia').active,
      auctionHistory: buildAuctionView(world, 'aurelia').history,
      activeCongress: buildCongressView(world, 'aurelia').proposal,
      activeDecree: buildCongressView(world, 'aurelia').activeDecree,
      congressHistory: buildCongressView(world, 'aurelia').history,
      secretPacts: getVisibleSecretPacts(world, 'aurelia'),
      hexes: world.hexes,
      cities: world.cities.map((c) => {
        const sway = c.ownerId === null ? freeCitySwayCost(world, 'aurelia', c) : { gold: 0, influence: 0 }
        return {
          ...c,
          isFreeCity: c.ownerId === null,
          swayCostGold: sway.gold,
          swayCostInfluence: sway.influence,
        }
      }),
      armies: world.armies,
      kingdoms: Object.fromEntries(
        KINGDOM_IDS.map((id) => {
          const k = world.kingdoms[id]
          return [
            id,
            {
              id: k.id,
              name: k.name,
              gold: k.gold,
              grain: k.grain,
              iron: k.iron,
              influence: k.influence,
              crownPoints: k.crownPoints,
              crownPointHistory: [...(k.crownPointHistory || [])],
              relics: k.relics,
              caravansCompleted: k.caravansCompleted,
              royalMarriages: k.royalMarriages || 0,
              auctionBoons: [...(k.auctionBoons || [])],
              techs: [...k.techs],
              wonders: [...k.wonders],
              capitalId: k.capitalId,
              relations: k.relations,
            },
          ]
        }),
      ),
      treaties: Object.values(world.treaties),
      caravans: world.caravans,
      pendingEmissary: world.pendingEmissary,
      emissaryHistory: world.emissaryHistory.slice(0, 8),
      chronicle: world.chronicle.slice(0, 12),
      turnLog: world.turnLog.slice(-24),
      animations: world.animations,
      diplomacyLog: world.diplomacyLog,
      directives: [...directives],
      doctrine: {
        current: stores.aurelia.current(),
        history: stores.aurelia.history(12),
        pendingProposal,
        contract: SOVEREIGN_CONTRACT,
      },
      rivalIntel,
      codingLoops: getCodingLoopStatuses(),
      codingFeed: codingFeed.slice(0, 24),
      knowledge: knowledgeLedger.snapshot(16),
      analytics: buildPublicAnalytics(),
      decisions: decisionLog.slice(0, 18),
      telemetry: telemetry.recent(24),
      modelDisabled: isModelDisabled(),
    }
  }

  async function health() {
    const tinker = isModelDisabled() ? { provider: 'tinker', ok: false, mode: 'disabled' } : await probeTinkerHealth()
    return {
      ok: true,
      game: 'verdant-crown',
      season: world.season,
      modelDisabled: isModelDisabled(),
      tinker,
    }
  }

  async function close() {
    await waitForCodingLoops()
    codingStreamListeners.clear()
    await scheduler.close()
  }

  return {
    getWorld: () => world,
    getPublicState,
    getCodingStreamSnapshot,
    subscribeCodingStream,
    triggerLiveCoding,
    waitForCodingLoops,
    advanceSeason,
    applyManualAction,
    forgeDirective,
    updateDoctrine,
    rollbackDoctrine,
    adaptRivalDoctrine,
    sendDiplomacy,
    triggerEmissary,
    respondEmissary,
    setAutoVizier,
    resetGame,
    health,
    close,
  }
}

// ============================================================================
// Helpers & Deterministic Offline Fallbacks (for VERDANT_MODEL=off)
// ============================================================================

function summarizeSituation(world, kingdomId) {
  const k = world.kingdoms[kingdomId]
  const cities = world.cities.filter((c) => c.ownerId === kingdomId).map((c) => c.name)
  const armies = world.armies.filter((a) => a.ownerId === kingdomId).length
  const wars = KINGDOM_IDS.filter((id) => id !== kingdomId && getTreaty(world, kingdomId, id).kind === 'war')
  const standings = [...KINGDOM_IDS]
    .sort((a, b) => world.kingdoms[b].crownPoints - world.kingdoms[a].crownPoints)
    .map((id) => `${KINGDOM_META[id].name} ${world.kingdoms[id].crownPoints}CP`)
    .join(', ')
  return `Season ${world.season}/${world.maxSeasons} (${world.event.name}). ${k.name}: ${k.crownPoints} CP, ${k.gold}g/${k.grain}gr/${k.iron}ir/${k.influence}inf, ${cities.length} cities (${cities.join(', ')}), ${armies} armies, ${k.relics} relics. Wars: ${wars.length ? wars.join(', ') : 'none'}. Standings: ${standings}.`
}

function buildDiplomaticContext(world, rivalId) {
  const p = world.kingdoms.aurelia
  const r = world.kingdoms[rivalId]
  const pCities = world.cities.filter((c) => c.ownerId === 'aurelia').length
  const rCities = world.cities.filter((c) => c.ownerId === rivalId).length
  const pStr = world.armies.filter((a) => a.ownerId === 'aurelia').reduce((s, a) => s + a.strength, 0)
  const rStr = world.armies.filter((a) => a.ownerId === rivalId).reduce((s, a) => s + a.strength, 0)
  return {
    season: world.season,
    seasonName: getSeasonName(world.season),
    playerName: p.name,
    playerCrownPoints: p.crownPoints,
    playerCities: pCities,
    playerStrength: pStr,
    playerGold: p.gold,
    playerGrain: p.grain,
    playerIron: p.iron,
    playerTechs: [...p.techs],
    playerWonders: [...p.wonders],
    rivalCrownPoints: r.crownPoints,
    rivalCities: rCities,
    rivalStrength: rStr,
    rivalGold: r.gold,
    currentTreaty: getTreaty(world, 'aurelia', rivalId).kind,
    relation: r.relations.aurelia ?? 0,
    betrayedByPlayer: Boolean(r.betrayedBy.aurelia),
    grudges: [...(r.memory?.grudges || [])],
    borderProvocations: r.memory?.borderProvocations || 0,
    recentEvents: world.turnLog.slice(-5).map((e) => e.text),
  }
}

function buildEmissaryContext(world, rivalId, triggerReason) {
  const p = world.kingdoms.aurelia
  const r = world.kingdoms[rivalId]
  const pStr = world.armies.filter((a) => a.ownerId === 'aurelia').reduce((s, a) => s + a.strength, 0)
  const rStr = world.armies.filter((a) => a.ownerId === rivalId).reduce((s, a) => s + a.strength, 0)
  return {
    season: world.season,
    seasonName: getSeasonName(world.season),
    triggerReason,
    playerCrownPoints: p.crownPoints,
    rivalCrownPoints: r.crownPoints,
    crownLeadByPlayer: p.crownPoints - r.crownPoints,
    playerStrength: pStr,
    rivalStrength: rStr,
    playerGold: p.gold,
    playerIron: p.iron,
    playerGrain: p.grain,
    currentTreaty: getTreaty(world, 'aurelia', rivalId).kind,
    relation: r.relations.aurelia ?? 0,
    betrayedByPlayer: Boolean(r.betrayedBy.aurelia),
    brokenTreatiesCount: r.memory?.brokenTreaties?.length || 0,
    borderProvocations: r.memory?.borderProvocations || 0,
    grudges: [...(r.memory?.grudges || [])],
    wondersBuiltByPlayer: [...p.wonders],
    otherRivals: RIVAL_IDS.filter((id) => id !== rivalId).map((otherId) => ({
      id: otherId,
      name: KINGDOM_META[otherId].name,
      crownPoints: world.kingdoms[otherId].crownPoints,
      treatyWithSender: getTreaty(world, rivalId, otherId).kind,
      treatyWithPlayer: getTreaty(world, 'aurelia', otherId).kind,
    })),
    recentEvents: world.turnLog.slice(-5).map((e) => e.text),
  }
}

function offlineEmissary(rivalId, ctx) {
  const meta = KINGDOM_META[rivalId]
  const other = ctx.otherRivals[0] || { id: 'ironhold', name: 'Ironhold Marches' }

  if (ctx.betrayedByPlayer || ctx.brokenTreatiesCount > 0 || ctx.borderProvocations >= 1) {
    const g = Math.min(25, ctx.playerGold)
    return {
      kind: 'ultimatum',
      title: `${meta.name}'s Border Ultimatum`,
      speech: `${meta.sovereign}'s herald unrolls a crimson scroll: "We have not forgotten your broken oaths and troops crowding our frontier. Pay ${g} Gold in reparations now, or our banners march at dawn!"`,
      targetRivalId: null,
      demandGold: g,
      demandIron: Math.min(8, ctx.playerIron),
      demandGrain: 0,
      proposedTreaty: 'non_aggression',
      acceptSummary: `Pay reparations to soothe ${meta.name} and secure a Non-Aggression Pact.`,
      counterSummary: `Spend 10 Influence and partial gold to defuse hostilities diplomatically.`,
      defySummary: `Refuse boldly (+12 Influence), risking immediate War with ${meta.name}.`,
      model: 'offline',
      ms: 1,
    }
  }

  if (ctx.crownLeadByPlayer >= 12 || ctx.wondersBuiltByPlayer.length > 0) {
    const g = Math.min(20, ctx.playerGold)
    return {
      kind: 'coalition_warning',
      title: `Coalition Warning Against Aurelia`,
      speech: `${meta.sovereign} sends a grim envoy: "House Aurelia's sudden dominance alarms both ${meta.name} and ${other.name}. Share ${g} Gold in continental tribute or face a united coalition!"`,
      targetRivalId: other.id,
      demandGold: g,
      demandIron: 0,
      demandGrain: 0,
      proposedTreaty: 'trade_pact',
      acceptSummary: `Pay ${g}g tribute to placate ${meta.name} and avert a rival coalition.`,
      counterSummary: `Use 10 Influence to negotiate a balanced commercial concession.`,
      defySummary: `Defy the coalition (+12 Influence), souring relations with ${meta.name} and ${other.name}.`,
      model: 'offline',
      ms: 1,
    }
  }

  if (ctx.relation >= 15 && !ctx.betrayedByPlayer) {
    return {
      kind: 'royal_marriage',
      title: `Royal Marriage Proposal from ${meta.name}`,
      speech: `${meta.sovereign}'s chancellor bows deeply: "In this ${ctx.seasonName}, let us bind our dynasties in marriage and crown an enduring Alliance beneath the Verdant Banner."`,
      targetRivalId: null,
      demandGold: 0,
      demandIron: 0,
      demandGrain: 0,
      proposedTreaty: 'alliance',
      acceptSummary: `Seal a Royal Marriage & Alliance (+10 Influence, +6 Crown Points).`,
      counterSummary: `Offer a courteous Non-Aggression counter without dynastic obligations.`,
      defySummary: `Decline proudly (+12 Influence) at the cost of -10 Relation.`,
      model: 'offline',
      ms: 1,
    }
  }

  return {
    kind: 'secret_backstab',
    title: `Secret Pact Against ${other.name}`,
    speech: `${meta.sovereign}'s veiled courier whispers: "${other.name} grows fat and careless. Join us in striking them this ${ctx.seasonName}, and we shall fund your war chest with 25 Gold!"`,
    targetRivalId: other.id,
    demandGold: 0,
    demandIron: 0,
    demandGrain: 0,
    proposedTreaty: 'trade_pact',
    acceptSummary: `Take +25 Gold & Pact with ${meta.name}, declaring joint War on ${other.name}.`,
    counterSummary: `Decline the scheme softly for a neutral Non-Aggression understanding.`,
    defySummary: `Reject the intrigue openly (+12 Influence, -10 Relation with ${meta.name}).`,
    model: 'offline',
    ms: 1,
  }
}

function offlineJudgment(kingdomId, options, evidence) {
  let idx = 0
  if (kingdomId === 'aurelia' && evidence?.ruinsLeft > 0 && options.includes('claim_relics')) idx = options.indexOf('claim_relics')
  else if (kingdomId === 'azure' && options.includes('trade_caravans')) idx = options.indexOf('trade_caravans')
  else if (kingdomId === 'sylvan' && options.includes('seek_relics')) idx = options.indexOf('seek_relics')
  const chosen = options[idx] || options[0]
  const probs = options.map((o, i) => ({
    value: o,
    probability: i === idx ? 0.68 : Number(((1 - 0.68) / Math.max(1, options.length - 1)).toFixed(3)),
  }))
  return { value: chosen, probabilities: probs, model: 'offline', scored: false, ms: 1 }
}

function offlineDiplomacy(rivalId, ctx, message) {
  const lower = String(message || '').toLowerCase()
  const meta = KINGDOM_META[rivalId]
  if (/\b(war|crush|destroy|burn|insult|kneel)\b/i.test(lower)) {
    return {
      reply: `${meta.sovereign} rises in fury: "If House Aurelia seeks steel, steel you shall have across every pass!"`,
      decision: 'declare_war',
      treatyChange: 'war',
      relationDelta: -25,
      goldTransfer: 0,
      grainTransfer: 0,
      ironTransfer: 0,
      summary: `${meta.name} declared war after hostile envoy words.`,
      ms: 1,
      model: 'offline',
    }
  }
  if (/\b(alliance|ally|allies)\b/i.test(lower)) {
    if (!ctx.betrayedByPlayer && ctx.relation >= 15) {
      return {
        reply: `${meta.sovereign} extends a sealed parchment: "Our banners shall stand together beneath the Verdant Crown."`,
        decision: 'accept',
        treatyChange: 'alliance',
        relationDelta: 18,
        goldTransfer: 0,
        grainTransfer: 0,
        ironTransfer: 0,
        summary: `${meta.name} signed a full Alliance with House Aurelia.`,
        ms: 1,
        model: 'offline',
      }
    }
    return {
      reply: `${meta.sovereign} shakes their head: "An alliance requires deeper trust or a generous trade pact first."`,
      decision: 'counter',
      treatyChange: ctx.currentTreaty === 'none' ? 'non_aggression' : 'keep',
      relationDelta: 6,
      goldTransfer: 0,
      grainTransfer: 0,
      ironTransfer: 0,
      summary: `${meta.name} countered an Alliance with cautious diplomacy.`,
      ms: 1,
      model: 'offline',
    }
  }
  if (/trade|caravan|commerce|gold/i.test(lower)) {
    return {
      reply: `${meta.sovereign} smiles shrewdly: "Let caravans roll between our cities and fill both treasuries."`,
      decision: 'accept',
      treatyChange: 'trade_pact',
      relationDelta: 14,
      goldTransfer: 0,
      grainTransfer: 0,
      ironTransfer: 0,
      summary: `${meta.name} agreed to a lucrative Trade Pact.`,
      ms: 1,
      model: 'offline',
    }
  }
  if (/peace|truce|cease/i.test(lower)) {
    const tribute = ctx.currentTreaty === 'war' && ctx.playerGold >= 20 ? -20 : 0
    return {
      reply: `${meta.sovereign} nods gravely: "Sheathe your blades, and let a non-aggression pact restore calm."`,
      decision: 'accept',
      treatyChange: 'non_aggression',
      relationDelta: 12,
      goldTransfer: tribute,
      grainTransfer: 0,
      ironTransfer: 0,
      summary: `${meta.name} accepted peace and a Non-Aggression Pact.`,
      ms: 1,
      model: 'offline',
    }
  }
  return {
    reply: `${meta.sovereign} weighs your words carefully: "House Aurelia speaks boldly. Show us prosperity or steel."`,
    decision: 'counter',
    treatyChange: 'keep',
    relationDelta: 5,
    goldTransfer: 0,
    grainTransfer: 0,
    ironTransfer: 0,
    summary: `${meta.name} acknowledged Aurelia's envoy with measured interest.`,
    ms: 1,
    model: 'offline',
  }
}

function offlineChronicle(season, seasonName, eventName, highlights) {
  return {
    headline: `${seasonName} of Season ${season}: ${eventName}`,
    subline: highlights[0] || 'The four rival houses maneuver across mountain passes and trade lanes.',
    spotlightKingdom: 'aurelia',
  }
}

function offlineForgeDoctrine(prevCode, directive) {
  const lower = directive.toLowerCase()
  const extras = []
  if (/trade\s*pact/i.test(lower) && /azure/i.test(lower)) {
    extras.push(`// Directive: Trade Pact with Azure League
const azDip = ctx.rivals.find((r) => r.id === 'azure')
if (azDip && azDip.treaty === 'none' && ctx.kingdom.influence >= 8) {
  ctx.proposeTreaty('azure', 'trade_pact', 'Grand Vizier directive: open maritime trade!')
}`)
  }
  if (/citadel|fortify|pass/i.test(lower)) {
    extras.push(`// Directive: Fortify border & citadels
const fortCity = ctx.cities.find((c) => c.ownerId === ctx.kingdom.id && !c.buildings.includes('citadel'))
if (fortCity && ctx.kingdom.gold >= 45 && ctx.kingdom.iron >= 15) {
  ctx.build(fortCity.id, 'citadel')
}`)
  }
  if (/embassy/i.test(lower)) {
    extras.push(`// Directive: Construct Embassy
const embCityD = ctx.cities.find((c) => c.ownerId === ctx.kingdom.id && !c.buildings.includes('embassy'))
if (embCityD && ctx.kingdom.gold >= 40) {
  ctx.build(embCityD.id, 'embassy')
}`)
  }
  if (/spy|scout|espionage/i.test(lower)) {
    extras.push(`// Directive: Intelligence gathering
if (ctx.kingdom.gold >= 15 && ctx.kingdom.influence >= 10) {
  ctx.spy('ironhold', 'scout')
}`)
  }
  if (/caravan/i.test(lower)) {
    extras.push(`// Directive: Prioritize Trade Caravans
const homeC = ctx.cities.find((c) => c.ownerId === ctx.kingdom.id)
const partnerC = ctx.cities.find((c) => c.ownerId && ctx.kingdom.tradePartners.includes(c.ownerId))
if (homeC && partnerC && ctx.kingdom.gold >= 15) {
  ctx.sendCaravan(homeC.id, partnerC.id)
}`)
  }
  if (extras.length === 0) {
    extras.push(`// Standing Order enacted: ${directive.replace(/\*\//g, '').slice(0, 72)}`)
  }
  // Build clean updated doctrine avoiding double-building same city
  const header = `// Revised Doctrine: ${directive.slice(0, 80)}\n`
  const baseBody = `const me = ctx.kingdom
const myCities = ctx.cities.filter((c) => c.ownerId === me.id)
const myArmies = ctx.armies.filter((a) => a.ownerId === me.id && a.movesLeft > 0)
const ruins = ctx.hexes.filter((h) => h.hasRelic && !h.relicClaimed)
const freeCities = ctx.cities.filter((c) => c.ownerId === null)
const occupied = new Set(ctx.armies.filter((a) => a.ownerId === me.id).map((a) => a.q + ',' + a.r))
let goldLeft = me.gold
let ironLeft = me.iron
let infLeft = me.influence
const builtSet = new Set()

const directiveChoice = await ctx.decide(
  'vizier_directive',
  'Execute standing order: ${directive.replace(/['"\n\r]/g, ' ').slice(0, 70)}',
  ['enforce_order', 'claim_ruins', 'bolster_defense'],
  { season: ctx.season, gold: me.gold, iron: me.iron, ruinsLeft: ruins.length },
)

${
  /maritime|hegemony/i.test(lower)
    ? `const payoffsD = ctx.gameTheory.allPayoffs()
const bestMaritime = payoffsD
  .filter((p) => p.currentTreaty === 'none' && (p.rivalId === 'azure' || p.bestStrategy === 'tradePact' || p.bestStrategy === 'alliance'))
  .sort((a, b) => b.tradePact.netScore - a.tradePact.netScore)[0]
if (bestMaritime && infLeft >= 8) {
  ctx.proposeTreaty(bestMaritime.rivalId, 'trade_pact', 'Grand Vizier Maritime Trade Hegemony: lucrative sea lanes!')
  infLeft -= 8
}
const bestRoi = ctx.economics.bestAffordable('building')
if (bestRoi && bestRoi.targetCityId && !builtSet.has(bestRoi.targetCityId) && goldLeft >= bestRoi.costGold && ironLeft >= bestRoi.costIron) {
  ctx.build(bestRoi.targetCityId, bestRoi.id as BuildingKind)
  builtSet.add(bestRoi.targetCityId)
  goldLeft -= bestRoi.costGold
  ironLeft -= bestRoi.costIron
}`
    : /trade\s*pact/i.test(lower) && /azure/i.test(lower)
      ? `const azRival = ctx.rivals.find((r) => r.id === 'azure')
if (azRival && azRival.treaty === 'none' && infLeft >= 8) {
  ctx.proposeTreaty('azure', 'trade_pact', 'House Aurelia seeks lasting Azure commerce.')
  infLeft -= 8
}`
      : ''
}
${
  /spy|scout|sabotage|espionage/i.test(lower)
    ? `if (goldLeft >= 15 && infLeft >= 10) {
  ctx.spy('ironhold', 'scout')
  goldLeft -= 15
  infLeft -= 10
}`
    : ''
}
${
  /caravan|maritime|hegemony/i.test(lower)
    ? `const pCity = ctx.cities.find((c) => c.ownerId && me.tradePartners.includes(c.ownerId))
if (myCities.length > 0 && pCity && goldLeft >= 15) {
  ctx.sendCaravan(myCities[0].id, pCity.id)
  goldLeft -= 15
}`
    : ''
}
${
  /citadel|fortify|fortress|pass/i.test(lower)
    ? `const fortC = myCities.find((c) => !c.buildings.includes('citadel') && !builtSet.has(c.id))
if (fortC && goldLeft >= 45 && ironLeft >= 15) {
  ctx.build(fortC.id, 'citadel')
  builtSet.add(fortC.id)
  goldLeft -= 45
  ironLeft -= 15
}`
    : ''
}
${
  /winter|logistics|fortress/i.test(lower)
    ? `const winterD = ctx.logistics.winterForecast()
if (winterD.seasonsUntilWinter <= 1 && !me.techs.includes('cartography') && goldLeft >= 50 && infLeft >= 20) {
  ctx.research('cartography')
  goldLeft -= 50
  infLeft -= 20
}`
    : ''
}
${
  /embassy|maritime|hegemony/i.test(lower)
    ? `const embC = myCities.find((c) => !c.buildings.includes('embassy') && !builtSet.has(c.id))
if (embC && goldLeft >= 40) {
  ctx.build(embC.id, 'embassy')
  builtSet.add(embC.id)
  goldLeft -= 40
}`
    : ''
}
${
  /research|ironcraft|cartography|guild\s*banking|siegecraft|spycraft|grand\s*concord/i.test(lower)
    ? `const wantedTech = /ironcraft/i.test(${JSON.stringify(lower)}) ? 'ironcraft' : /siegecraft/i.test(${JSON.stringify(lower)}) ? 'siegecraft' : /spycraft/i.test(${JSON.stringify(lower)}) ? 'spycraft' : /guild/i.test(${JSON.stringify(lower)}) ? 'guild_banking' : /concord/i.test(${JSON.stringify(lower)}) ? 'grand_concord' : 'cartography'
if (!me.techs.includes(wantedTech) && goldLeft >= 55 && infLeft >= 35) {
  ctx.research(wantedTech)
  goldLeft -= 55
  infLeft -= 35
}`
    : ''
}
${
  /wonder|observatory|ironclad|bazaar|hegemony/i.test(lower)
    ? `const capW = myCities.find((c) => c.isCapital && !c.wonder) || myCities.find((c) => !c.wonder)
const wantedW = /ironclad/i.test(${JSON.stringify(lower)}) ? 'ironclad_citadel' : /bazaar|hegemony/i.test(${JSON.stringify(lower)}) ? 'grand_bazaar' : 'sunspire_observatory'
if (capW && !ctx.wondersBuilt[wantedW] && goldLeft >= 105 && ironLeft >= 45 && infLeft >= 25) {
  ctx.buildWonder(capW.id, wantedW)
  goldLeft -= 105
  ironLeft -= 45
  infLeft -= 25
}`
    : ''
}
${
  /mercenar/i.test(lower)
    ? `if (myCities.length > 0 && goldLeft >= 65) {
  ctx.hireMercenary(myCities[0].id)
  goldLeft -= 65
}`
    : ''
}
${
  /sway|free\s*cit/i.test(lower)
    ? `const swayTarget = freeCities.find((c) => goldLeft >= c.swayCostGold && infLeft >= c.swayCostInfluence)
if (swayTarget) {
  ctx.swayFreeCity(swayTarget.id)
  goldLeft -= swayTarget.swayCostGold
  infLeft -= swayTarget.swayCostInfluence
}`
    : ''
}
${
  /auction|bid/i.test(lower)
    ? `const aucD = ctx.auctions.active()
if (aucD && !aucD.myBid && goldLeft >= aucD.reserveGold) {
  const shadeBid = Math.min(goldLeft, Math.max(aucD.reserveGold, Math.round(aucD.estimatedValueGold * 0.78)))
  ctx.bidAuction(aucD.id, shadeBid)
  goldLeft -= shadeBid
}`
    : ''
}
${
  /congress|vote|decree|embargo|charter|compact|demilitarize|coalition|anti-?leader/i.test(lower)
    ? `const propD = ctx.congress.proposal()
if (propD && !propD.myVote && infLeft >= 8) {
  const voteAye = propD.decreeId === 'embargo_leader' ? propD.targetKingdomId !== me.id : true
  const wt = Math.min(18, Math.max(6, Math.floor(infLeft * 0.35)))
  ctx.voteCongress(voteAye ? 'aye' : 'nay', wt)
  infLeft -= wt
}`
    : ''
}
${
  /secret\s*pact|back-?channel|pincer|coalition|anti-?leader/i.test(lower)
    ? `const thrD = ctx.gameTheory.coalitionThreat()
const spTarget = thrD.isSelfLeading ? (ctx.rivals[0]?.id || 'ironhold') : thrD.leaderId
const spPartner = thrD.recommendedAllies[0] || ctx.rivals.find((r) => r.id !== spTarget && r.treaty !== 'war')?.id
if (spPartner && spTarget && spPartner !== spTarget && infLeft >= 12) {
  const exists = ctx.diplomacy.secretPacts().some((p) => p.isMine && p.partnerId === spPartner && p.targetId === spTarget)
  if (!exists) {
    ctx.diplomacy.secretPact(spPartner, spTarget)
    infLeft -= 12
  }
}`
    : ''
}

for (const army of myArmies) {
  let target = null
${
  /winter|logistics|fortress/i.test(lower)
    ? `  const af = winterD.armyForecasts.find((f) => f.armyId === army.id)
  if (winterD.seasonsUntilWinter <= 1 && af && (af.willSufferAttrition || af.trappedRisk) && af.nearestFriendlyCityId) {
    target = myCities.find((c) => c.id === af.nearestFriendlyCityId) || null
  }
`
    : ''
}  if (!target && ruins.length > 0 && (/ruin|relic/i.test(${JSON.stringify(lower)}) || directiveChoice === 'claim_ruins')) {
    target = [...ruins].sort((a, b) => ctx.hexDist(army.q, army.r, a.q, a.r) - ctx.hexDist(army.q, army.r, b.q, b.r))[0]
  } else if (!target && freeCities.length > 0) {
    target = [...freeCities].sort((a, b) => ctx.hexDist(army.q, army.r, a.q, a.r) - ctx.hexDist(army.q, army.r, b.q, b.r))[0]
  } else if (!target && ruins.length > 0) {
    target = [...ruins].sort((a, b) => ctx.hexDist(army.q, army.r, a.q, a.r) - ctx.hexDist(army.q, army.r, b.q, b.r))[0]
  }
  if (target) {
    const step = ctx.stepToward(army.q, army.r, target.q, target.r)
    if (step && !occupied.has(step.q + ',' + step.r)) {
      occupied.delete(army.q + ',' + army.r)
      occupied.add(step.q + ',' + step.r)
      ctx.moveArmy(army.id, step.q, step.r)
    }
  }
}

const recCity = myCities.find((c) => c.canRecruit)
if (recCity && goldLeft >= 35 && me.grain >= 15 && ironLeft >= 10) {
  ctx.recruit(recCity.id, 'warden')
}`
  return {
    code: header + baseBody,
    note: `Grand Vizier updated doctrine: ${directive.slice(0, 60)}`,
  }
}

function offlineLiveSynthesize(kingdomId, reason, prevCode, { triggerKind = 'geopolitical_shift', threat, winter, season = 1 } = {}) {
  const safeReason = String(reason || triggerKind).replace(/[\r\n]+/g, ' ').slice(0, 68)
  const metaName = KINGDOM_META[kingdomId]?.name || kingdomId
  const tag = `// Live Sovereign Synthesis [S${season} · ${triggerKind}]: ${safeReason}`

  // Generate genuinely upgraded game-theoretic TypeScript doctrine tailored to the geopolitical trigger
  if (triggerKind === 'winter_attrition') {
    const code = `${tag}
const me = ctx.kingdom
const myCities = ctx.cities.filter((c) => c.ownerId === me.id)
const myArmies = ctx.armies.filter((a) => a.ownerId === me.id && a.movesLeft > 0)
const ruins = ctx.hexes.filter((h) => h.hasRelic && !h.relicClaimed)
const occupied = new Set(ctx.armies.filter((a) => a.ownerId === me.id).map((a) => a.q + ',' + a.r))
const winter = ctx.logistics.winterForecast()
const roi = ctx.economics.roiTable()

const winterPlan = await ctx.decide(
  '${kingdomId}_winter_plan',
  'Winter logistics alert: shelter exposed armies or press strategic objectives?',
  ['shelter_armies', 'hold_passes', 'economic_build'],
  { seasonsUntilWinter: winter.seasonsUntilWinter, exposed: winter.exposedArmies.length, attrition: winter.totalProjectedAttrition },
)

for (const army of myArmies) {
  const af = winter.armyForecasts.find((f) => f.armyId === army.id)
  let target = null
  if (winter.seasonsUntilWinter <= 1 && af && (af.willSufferAttrition || af.trappedRisk) && af.nearestFriendlyCityId) {
    target = myCities.find((c) => c.id === af.nearestFriendlyCityId) || null
  }
  if (!target && ruins.length > 0) {
    target = [...ruins].sort((a, b) => ctx.hexDist(army.q, army.r, a.q, a.r) - ctx.hexDist(army.q, army.r, b.q, b.r))[0]
  }
  if (!target && myCities.length > 0) {
    const free = ctx.cities.filter((c) => c.ownerId === null)
    if (free.length > 0) target = [...free].sort((a, b) => ctx.hexDist(army.q, army.r, a.q, a.r) - ctx.hexDist(army.q, army.r, b.q, b.r))[0]
  }
  if (target) {
    const step = ctx.stepToward(army.q, army.r, target.q, target.r)
    if (step && !occupied.has(step.q + ',' + step.r)) {
      occupied.delete(army.q + ',' + army.r)
      occupied.add(step.q + ',' + step.r)
      ctx.moveArmy(army.id, step.q, step.r)
    }
  }
}

let goldLeft = me.gold
let ironLeft = me.iron
let infLeft = me.influence
if (!me.techs.includes('cartography') && goldLeft >= 40 && infLeft >= 20) {
  ctx.research('cartography')
  goldLeft -= 40
  infLeft -= 20
} else {
  const bestB = roi.find((r) => r.category === 'building' && r.targetCityId && goldLeft >= r.costGold && ironLeft >= r.costIron)
  if (bestB && bestB.targetCityId) {
    ctx.build(bestB.targetCityId, bestB.id as BuildingKind)
    goldLeft -= bestB.costGold
    ironLeft -= bestB.costIron
  }
}
const rec = myCities.find((c) => c.canRecruit)
if (rec && goldLeft >= 35 && me.grain >= 15 && ironLeft >= 10 && winterPlan !== 'economic_build') {
  ctx.recruit(rec.id, 'warden')
}`
    return { code, note: `${metaName} authored Winter-Shelter Logistics doctrine (${winter?.exposedArmies?.length || 0} exposed)` }
  }

  if (triggerKind === 'rival_cp_surge' || triggerKind === 'wonder_race') {
    const code = `${tag}
const me = ctx.kingdom
const myCities = ctx.cities.filter((c) => c.ownerId === me.id)
const myArmies = ctx.armies.filter((a) => a.ownerId === me.id && a.movesLeft > 0)
const ruins = ctx.hexes.filter((h) => h.hasRelic && !h.relicClaimed)
const freeCities = ctx.cities.filter((c) => c.ownerId === null)
const occupied = new Set(ctx.armies.filter((a) => a.ownerId === me.id).map((a) => a.q + ',' + a.r))
const threat = ctx.gameTheory.coalitionThreat()
const roi = ctx.economics.roiTable()

const gambit = await ctx.decide(
  '${kingdomId}_coalition_gambit',
  'Counter runaway leader via anti-leader coalition, sabotage, or Wonder race?',
  ['anti_leader_coalition', 'wonder_sprint', 'relic_grab'],
  { leader: threat.leaderId, leaderCp: threat.leaderCp, cpPerSeason: threat.cpPerSeason, coalitionRequired: threat.coalitionRequired },
)

let goldLeft = me.gold
let ironLeft = me.iron
let infLeft = me.influence
const builtSet = new Set()

if (threat.coalitionRequired && !threat.isSelfLeading && threat.leaderCp >= 80 && threat.recommendedAllies.length > 0 && infLeft >= 10) {
  const allyId = threat.recommendedAllies[0]
  const allyView = ctx.rivals.find((r) => r.id === allyId)
  const matrix = ctx.gameTheory.payoffMatrix(allyId)
  if (allyView && allyView.crownPoints < 90) {
    if (matrix.currentTreaty === 'none' || matrix.currentTreaty === 'non_aggression') {
      ctx.proposeTreaty(allyId, 'trade_pact', 'Unite in a game-theoretic coalition against the frontrunner!')
      infLeft -= 8
    } else if (ctx.season >= 4 && matrix.currentTreaty === 'trade_pact' && matrix.alliance.acceptanceProb >= 0.6) {
      ctx.proposeTreaty(allyId, 'alliance', 'Seal an anti-hegemony Alliance!')
      infLeft -= 8
    }
  }
}

if (!threat.isSelfLeading && gambit === 'anti_leader_coalition' && goldLeft >= 30 && infLeft >= 15) {
  const leaderMatrix = ctx.gameTheory.payoffMatrix(threat.leaderId)
  if (leaderMatrix.sabotage.netScore > leaderMatrix.neutrality.netScore) {
    ctx.spy(threat.leaderId, 'sabotage')
    goldLeft -= 30
    infLeft -= 15
  }
}

const bestEcon = roi.find(
  (r) =>
    goldLeft >= r.costGold &&
    ironLeft >= r.costIron &&
    infLeft >= r.costInfluence &&
    (r.category !== 'wonder' || ctx.season >= 4),
)
if (bestEcon) {
  if (bestEcon.category === 'wonder' && bestEcon.targetCityId) {
    ctx.buildWonder(bestEcon.targetCityId, bestEcon.id as WonderId)
  } else if (bestEcon.category === 'tech') {
    ctx.research(bestEcon.id as TechId)
  } else if (bestEcon.category === 'building' && bestEcon.targetCityId && !builtSet.has(bestEcon.targetCityId)) {
    ctx.build(bestEcon.targetCityId, bestEcon.id as BuildingKind)
    builtSet.add(bestEcon.targetCityId)
  } else if (bestEcon.category === 'caravan' && bestEcon.targetCityId && bestEcon.toCityId) {
    ctx.sendCaravan(bestEcon.targetCityId, bestEcon.toCityId)
  }
  goldLeft -= bestEcon.costGold
  ironLeft -= bestEcon.costIron
  infLeft -= bestEcon.costInfluence
}

for (const army of myArmies) {
  const targets = ruins.length > 0 ? ruins : freeCities
  const target = [...targets].sort((a, b) => ctx.hexDist(army.q, army.r, a.q, a.r) - ctx.hexDist(army.q, army.r, b.q, b.r))[0]
  if (target) {
    const step = ctx.stepToward(army.q, army.r, target.q, target.r)
    if (step && !occupied.has(step.q + ',' + step.r)) {
      occupied.delete(army.q + ',' + army.r)
      occupied.add(step.q + ',' + step.r)
      ctx.moveArmy(army.id, step.q, step.r)
    }
  }
}

const rec = myCities.find((c) => c.canRecruit)
if (rec && goldLeft >= 35 && me.grain >= 15 && ironLeft >= 10) {
  ctx.recruit(rec.id, 'warden')
}`
    return {
      code,
      note:
        triggerKind === 'wonder_race'
          ? `${metaName} prioritized 6-Season Wonder & Tech ROI sprint`
          : `${metaName} enacted Coalition-Equilibrium counter (${threat && !threat.isSelfLeading ? `vs ${threat.leaderName}` : 'defending lead'})`,
    }
  }

  // Treaty break / military retaliation / general live revision (always guarantees a distinct, valid doctrine)
  const stripped = String(prevCode || '').replace(/^\/\/ Live Sovereign Synthesis[^\n]*\n/, '')
  const code = `${tag}\n${stripped}`
  return {
    code,
    note: `${metaName} hot-swapped doctrine: ${safeReason.slice(0, 56)}`,
  }
}
