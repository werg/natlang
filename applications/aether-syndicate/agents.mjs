// Programmatic Guild Codebase Harness, 5+1 Urban Rehearsal Gate, and Tinker API Orchestrator
// for Aether Syndicate: Living Clockwork Metropolis.

import { readFileSync } from 'node:fs'
import { loadVirtualNatlang } from '@natlang/node'
import { semanticRepair } from '@natlang/node/std'
import { run } from '../routines/sandbox.mjs'
import {
  createCodebaseStore,
  verifyBehavior,
  diffLines as computeLineDiff,
  createTelemetryBus,
  createLiveCodingLoop,
  createKnowledgeLedger,
} from '../routines/harness.mjs'
import { createScheduler, URGENT, NEAR, STORY } from '../routines/scheduler.mjs'
import { tinkerFastTier, tinkerArchitectTier, decided, probeTinkerHealth } from '../routines/tiers.mjs'
import {
  DISTRICT_IDS,
  RESOURCE_IDS,
  GUILD_IDS,
  RIVAL_IDS,
  DISTRICT_META,
  RESOURCE_META,
  GUILD_META,
  WORKSHOP_SPECS,
  GUARD_COST,
  SABOTAGE_COST,
  AIRSHIP_COST,
  WHISTLEBLOW_COST,
  RAIL_INSURANCE_COST,
  CARTEL_FEE,
  FUTURE_MARGIN_RATE,
  SKY_RAIL_EDGES,
  createCity,
  buildGuildObservation,
  executeGuildAction,
  advanceCityShift,
  applyGazetteEvent,
  computeOrderBook,
  computeSpreadBacktest,
  computeAllBacktests,
  computeTakeoverTargets,
  shiftCentralBankRate,
  getBankMarginRate,
  computeArbitrageRoutes,
  computeFactoryDagMargins,
  computeCouncilBillForecast,
  computeFuturesViews,
  computeRailStatus,
  disruptRailCorridor,
  getDiplomacy,
  setPact,
  recomputeStandingLeader,
  recomputeMarketPrices,
  pushLog,
  pushFloatingEvent,
  clamp,
} from './city.mjs'

const readText = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

export const GUILD_CONTRACT = readText('./guild.d.ts')

const mindTypes = readText('./mind/types.ts')
const loadNl = (name) =>
  loadVirtualNatlang({ 'types.ts': mindTypes, [name + '.nl']: readText(`./mind/${name}.nl`) }, name + '.nl')

export const mindFns = {
  decision: loadNl('decision'),
  doctrine_forge: loadNl('doctrine_forge'),
  guildmaster: loadNl('guildmaster'),
  gazette: loadNl('gazette'),
}

export function isModelDisabled() {
  const v = String(process.env.AETHER_MODEL ?? process.env.NATLANG_GAME_MODEL ?? '').toLowerCase()
  return v === 'off' || v === '0' || v === 'false' || v === 'none'
}

export function cleanDoctrineCode(raw) {
  let text = String(raw || '').trim()
  const fence = text.match(/```(?:ts|typescript|js|javascript)?\s*([\s\S]*?)```/i)
  if (fence) text = fence[1].trim()
  const fnMatch = text.match(/^(?:export\s+)?async\s+function\s+\w+\s*\([^)]*\)(?:\s*:\s*[^{]+)?\s*\{([\s\S]*)\}\s*$/)
  if (fnMatch) text = fnMatch[1].trim()
  return text
}

export function composeDoctrine(body) {
  return `const __explicit: any = await (async () => {\n${body}\n})();\nconst __queued = ctx.orders();\nreturn __queued.length ? __queued : (Array.isArray(__explicit) ? __explicit : __explicit ? [__explicit] : []);`
}

// Guest helpers installed inside Native V8 — 100% self-contained, zero outer closures.
export function installGuildHelpers(ctx) {
  const byId = new Map()
  for (const d of ctx.districts || []) byId.set(d.id, d)
  const queue = []
  let crownsBudget = Number(ctx.me?.crowns || 0)
  const push = (action, deltaCrowns = 0) => {
    crownsBudget += deltaCrowns
    queue.push(action)
    return action
  }

  ctx.budget = () => Math.max(0, Math.floor(crownsBudget))

  ctx.district = (id) => byId.get(String(id)) || null
  ctx.price = (districtId, resource, side = 'buy') => {
    const d = byId.get(String(districtId))
    const m = d && d.market && d.market[String(resource)]
    if (!m) return 0
    return side === 'sell' ? m.sell : m.buy
  }
  ctx.bestBuyDistrict = (resource) => {
    let best = { districtId: 'underworks', price: 9999, stock: 0 }
    for (const d of ctx.districts || []) {
      const m = d.market && d.market[resource]
      if (m && m.stock > 0 && m.buy < best.price) {
        best = { districtId: d.id, price: m.buy, stock: m.stock }
      }
    }
    return best
  }
  ctx.bestSellDistrict = (resource) => {
    let best = { districtId: 'spire', price: 0, demand: 0 }
    for (const d of ctx.districts || []) {
      const m = d.market && d.market[resource]
      if (m && m.sell > best.price) {
        best = { districtId: d.id, price: m.sell, demand: m.demand }
      }
    }
    return best
  }
  ctx.myWorkshops = (districtId) => {
    const out = []
    for (const d of ctx.districts || []) {
      if (districtId && d.id !== districtId) continue
      for (const w of d.workshops || []) {
        if (w.guildId === ctx.me.id) out.push(w)
      }
    }
    return out
  }

  ctx.buy = (districtId, resource, qty = 2) => {
    const unit = ctx.price(districtId, resource, 'buy') || 15
    return push({ type: 'buy', role: 'broker', districtId: String(districtId), resource: String(resource), qty: Number(qty) }, -unit * Number(qty))
  }
  ctx.sell = (districtId, resource, qty = 2) => {
    const unit = ctx.price(districtId, resource, 'sell') || 12
    const avail = Number(ctx.me?.inventory?.[resource] || 0)
    const sold = Math.min(Number(qty), avail)
    return push({ type: 'sell', role: 'broker', districtId: String(districtId), resource: String(resource), qty: Number(qty) }, unit * sold)
  }
  ctx.buildWorkshop = (districtId, kind) => {
    const cost = Number(ctx.workshopCosts?.[kind]?.crowns || 140)
    return push({ type: 'buildWorkshop', role: 'foreman', districtId: String(districtId), kind: String(kind) }, -cost)
  }
  ctx.dispatchAirship = (fromDistrict, toDistrict, resource, qty = 2) => {
    const fee = ctx.council?.skyRailSubsidy ? Math.round((ctx.airshipCost || 16) * 0.5) : (ctx.airshipCost || 16)
    return push(
      {
        type: 'dispatchAirship',
        role: 'broker',
        fromDistrict: String(fromDistrict),
        toDistrict: String(toDistrict),
        resource: String(resource),
        qty: Number(qty),
      },
      -fee,
    )
  }
  ctx.lobbyCouncil = (proposal, spend = 55) =>
    push({ type: 'lobbyCouncil', role: 'fixer', proposal: String(proposal), spend: Number(spend) }, -Number(spend))
  ctx.smuggle = (districtId, resource, qty = 2) =>
    push({ type: 'smuggle', role: 'fixer', districtId: String(districtId), resource: String(resource), qty: Number(qty) }, 0)
  ctx.hireGuard = (districtId, count = 1) =>
    push({ type: 'hireGuard', role: 'foreman', districtId: String(districtId), count: Number(count) }, -(ctx.guardCost || 28) * Number(count))
  ctx.sabotage = (targetGuildId, districtId) =>
    push({ type: 'sabotage', role: 'fixer', targetGuildId: String(targetGuildId), districtId: String(districtId) }, -(ctx.sabotageCost || 48))
  ctx.orders = () => queue.slice()

  // Quantitative Market Microstructure, Arbitrage, Limit Order Book, Manufacturing DAG & Council Forecast APIs
  const quant = ctx._quant || {}
  ctx.market = {
    orderBook(districtId, resource) {
      const dKey = String(districtId)
      const rKey = String(resource)
      const pre = quant.orderBooks && quant.orderBooks[dKey] && quant.orderBooks[dKey][rKey]
      if (pre) {
        return {
          ...pre,
          bids: (pre.bids || []).map((l) => ({ ...l })),
          asks: (pre.asks || []).map((l) => ({ ...l })),
          history: (pre.history || []).slice(),
        }
      }
      const d = byId.get(dKey)
      const m = d && d.market && d.market[rKey]
      const bid = m ? m.sell : 0
      const ask = m ? m.buy : 0
      const mid = Number(((bid + ask) / 2).toFixed(2))
      const spread = Math.max(0, ask - bid)
      return {
        districtId: dKey,
        resource: rKey,
        bestBid: bid,
        bestAsk: ask,
        midPrice: mid,
        spread,
        spreadBps: mid > 0 ? Math.round((spread / mid) * 10000) : 0,
        vwap6: m && m.vwap6 !== undefined ? m.vwap6 : mid,
        slope: m && m.slope !== undefined ? m.slope : 0,
        imbalance: 0,
        bidDepth: m ? Math.max(1, Math.round(m.demand * 0.5)) : 0,
        askDepth: m ? Math.max(1, Math.round(m.stock * 0.5)) : 0,
        bids: bid > 0 ? [{ price: bid, qty: m ? Math.max(1, Math.round(m.demand * 0.3)) : 1, guildQty: 0 }] : [],
        asks: ask > 0 ? [{ price: ask, qty: m ? Math.max(1, Math.round(m.stock * 0.3)) : 1, guildQty: 0 }] : [],
        history: m && Array.isArray(m.history) ? m.history.slice() : [mid],
      }
    },
    backtestSpread(resource, districtId) {
      const rKey = String(resource || 'clockwork')
      const dKey = districtId ? String(districtId) : 'exchange'
      const byDist = quant.backtestsByDistrict && quant.backtestsByDistrict[dKey] && quant.backtestsByDistrict[dKey][rKey]
      if (byDist) return { ...byDist }
      const exPre = quant.backtests && quant.backtests[rKey]
      if (exPre) return { ...exPre }
      const d = byId.get(dKey) || byId.get('exchange')
      const m = d && d.market && d.market[rKey]
      const mid = m ? Number(((m.buy + m.sell) / 2).toFixed(2)) : 20
      return {
        resource: rKey,
        districtId: dKey,
        sampleShifts: 6,
        meanPrice: mid,
        stdDev: 1,
        currentMid: mid,
        zScore: 0,
        meanReversionScore: 0.55,
        sharpeProxy: 0.6,
        optimalBuyBand: Math.max(4, Math.floor(mid - 2)),
        optimalSellBand: Math.ceil(mid + 2),
        simulatedPnl: 0,
        winRate: 0.55,
        signal: 'neutral',
      }
    },
    arbitrageRoutes() {
      return (quant.arbitrageRoutes || []).map((r) => ({ ...r }))
    },
    placeLimitOrder(districtId, resource, side, qty, limitPrice) {
      const s = String(side || 'buy').toLowerCase() === 'sell' ? 'sell' : 'buy'
      const q = Math.max(1, Math.min(12, Math.floor(Number(qty) || 1)))
      const px = Math.max(4, Math.round(Number(limitPrice) || ctx.price(districtId, resource, s) || 12))
      const reserveDelta = s === 'buy' ? -px * q : 0
      return push(
        {
          type: 'placeLimitOrder',
          role: 'broker',
          districtId: String(districtId),
          resource: String(resource),
          side: s,
          qty: q,
          limitPrice: px,
        },
        reserveDelta,
      )
    },
    openOrders() {
      return (ctx.limitOrders || [])
        .filter((o) => o.guildId === ctx.me?.id)
        .map((o) => ({ ...o }))
    },
    writeFuture(resource, qty = 2, strikePrice = 24, dueDay = (ctx.day || 1) + 2) {
      const rKey = String(resource)
      const q = Math.max(1, Math.min(10, Math.floor(Number(qty) || 2)))
      const px = Math.max(5, Math.round(Number(strikePrice) || ctx.price('exchange', rKey, 'buy') || 20))
      const minDue = Math.min(ctx.maxDays || 16, (ctx.day || 1) + 1)
      const dd = Math.max(minDue, Math.min(ctx.maxDays || 16, Math.floor(Number(dueDay) || minDue)))
      const rate = Number(ctx.centralBank?.marginRate ?? 0.25)
      const margin = Math.max(12, Math.round(px * q * rate))
      return push(
        {
          type: 'writeFuture',
          role: 'broker',
          resource: rKey,
          qty: q,
          strikePrice: px,
          dueDay: dd,
        },
        -margin,
      )
    },
    futures() {
      return (quant.futures || []).map((f) => ({ ...f }))
    },
    railStatus() {
      return (quant.railStatus || []).map((c) => ({ ...c, insuredBy: (c.insuredBy || []).slice() }))
    },
    insureCorridor(fromDistrict, toDistrict) {
      return push(
        {
          type: 'insureCorridor',
          role: 'broker',
          fromDistrict: String(fromDistrict),
          toDistrict: String(toDistrict),
        },
        -(ctx.railInsuranceCost || 18),
      )
    },
  }

  ctx.factory = {
    dagMargins() {
      const liveBudget = ctx.budget()
      return (quant.dagMargins || []).map((m) => {
        const specCost = ctx.workshopCosts && ctx.workshopCosts[m.kind]
        const ownHere = ctx.myWorkshops(m.bestDistrictId).length
        const canAfford =
          ownHere < 2 &&
          liveBudget >= (specCost ? specCost.crowns : m.buildCostCrowns) &&
          Number(ctx.me?.inventory?.brass || 0) >= (specCost ? specCost.brass : 0) &&
          Number(ctx.me?.inventory?.aether || 0) >= (specCost ? specCost.aether : 0)
        return { ...m, stages: (m.stages || []).slice(), canAffordBuild: canAfford }
      })
    },
    takeoverTargets() {
      return (quant.takeoverTargets || []).map((t) => ({ ...t }))
    },
    hostileBid(rivalId, districtId, premiumCrowns = 40) {
      const rId = String(rivalId)
      const dId = String(districtId)
      const prem = Math.max(20, Math.min(220, Math.round(Number(premiumCrowns) || 40)))
      const match = (quant.takeoverTargets || []).find((t) => t.rivalId === rId && t.districtId === dId)
      const estCost = match ? match.baseValuation + prem : 110 + prem
      return push(
        {
          type: 'hostileBid',
          role: 'fixer',
          targetGuildId: rId,
          districtId: dId,
          premiumCrowns: prem,
        },
        -estCost,
      )
    },
  }

  if (ctx.council) {
    ctx.council.billForecast = () => {
      const f = quant.billForecast || {
        billId: 'open_skies',
        billTitle: ctx.council.decreeTitle,
        daysUntilVote: ctx.council.daysLeft || 1,
        yesVotes: 6,
        noVotes: 5,
        totalSeats: 11,
        voteMargin: 1,
        likelyToPass: true,
        proposedTariffRate: ctx.council.tariffRate,
        proposedContrabandBan: ctx.council.contrabandBan,
        proposedSkyRailSubsidy: ctx.council.skyRailSubsidy,
        minLobbySpendToSwing: 55,
        recommendedProposal: 'civic_charter',
        estimatedTariffDelta: 0,
      }
      return { ...f, swayableWithBudget: ctx.budget() >= f.minLobbySpendToSwing }
    }
    ctx.council.whistleblow = (rivalId) =>
      push(
        {
          type: 'whistleblow',
          role: 'fixer',
          targetGuildId: String(rivalId),
        },
        -(ctx.whistleblowCost || 22),
      )
    ctx.council.proposeCartel = (rivalId, resource) =>
      push(
        {
          type: 'proposeCartel',
          role: 'fixer',
          targetGuildId: String(rivalId),
          resource: String(resource || 'clockwork'),
        },
        -(ctx.cartelFee || 24),
      )
  }

  ctx.delegate = (role, question, options, evidence) => {
    const r = String(role || 'broker').toLowerCase()
    const key = 'delegate:' + r + ':' + String(question || '').slice(0, 32)
    return ctx.decide(key, '[' + r.toUpperCase() + '] ' + String(question || ''), options, evidence ?? null)
  }
}

// Distinct TypeScript seed doctrines for House Meridian + 3 Rival Guilds
export const SEED_DOCTRINES = {
  meridian: `// House Meridian — Quant Order-Book Market Maker, Futures Hedger, Rail Strategist & Whistleblower
const struck = ctx.districts.find((d) => d.strike && ctx.myWorkshops(d.id).length > 0);
if (struck && ctx.budget() >= ctx.guardCost) {
  ctx.hireGuard(struck.id, 1);
}

// Whistleblower Desk: expose high-heat rival smugglers to the High Council Watch
const hotRival = ctx.rivals.find((r) => r.heat >= 36);
if (hotRival && ctx.budget() >= ctx.whistleblowCost + 55) {
  ctx.council.whistleblow(hotRival.id);
}

// Sky-Rail Disruption Defense: insure congested Exchange corridor if uninsured
const badRail = ctx.market.railStatus().find((c) => c.status === 'congested' && !c.insured && (c.from === 'exchange' || c.to === 'exchange'));
if (badRail && ctx.budget() >= ctx.railInsuranceCost + 85) {
  ctx.market.insureCorridor(badRail.from, badRail.to);
}

// Microstructure + Quant Backtest Bands + Futures Hedging
const clkBt = ctx.market.backtestSpread('clockwork');
const myFutures = ctx.market.futures().filter((f) => f.isMine);
if (ctx.me.inventory.clockwork >= 2) {
  const best = ctx.bestSellDistrict('clockwork');
  const book = ctx.market.orderBook(best.districtId, 'clockwork');
  if (ctx.budget() < 75 || book.bestBid >= Math.max(book.vwap6, clkBt.optimalSellBand - 1)) {
    ctx.sell(best.districtId, 'clockwork', 2);
  } else if (myFutures.length === 0 && ctx.centralBank.marginRate <= 0.28 && ctx.day < ctx.maxDays - 1 && ctx.budget() >= 90) {
    ctx.market.writeFuture('clockwork', 2, Math.max(book.bestBid + 2, clkBt.optimalSellBand), Math.min(ctx.maxDays, ctx.day + 2));
  } else if (ctx.me.airshipCount < 2 && ctx.budget() >= ctx.airshipCost + 25 && best.districtId !== 'exchange') {
    ctx.dispatchAirship('exchange', best.districtId, 'clockwork', 2);
  } else {
    ctx.market.placeLimitOrder(best.districtId, 'clockwork', 'sell', 2, Math.max(book.bestBid + 1, clkBt.optimalSellBand));
  }
} else if (ctx.me.inventory.elixirs >= 2) {
  ctx.sell(ctx.bestSellDistrict('elixirs').districtId, 'elixirs', 2);
}

// Order-book + backtestSpread mean-reversion band buy on Underworks aether
const aetherBt = ctx.market.backtestSpread('aether', 'underworks');
const aetherBook = ctx.market.orderBook('underworks', 'aether');
if (aetherBook.bestAsk > 0 && aetherBook.bestAsk <= Math.max(14, aetherBt.optimalBuyBand) && ctx.budget() >= aetherBook.bestAsk * 3 + 45) {
  ctx.buy('underworks', 'aether', 3);
} else if (ctx.market.openOrders().length < 2 && ctx.budget() >= 95 && aetherBt.meanReversionScore >= 0.4) {
  const limitBid = Math.max(6, Math.min(aetherBook.bestAsk - 1, aetherBt.optimalBuyBand));
  if (ctx.budget() >= limitBid * 2 + 45) ctx.market.placeLimitOrder('underworks', 'aether', 'buy', 2, limitBid);
}

// Hostile Workshop Tender on strike-hit / under-capitalized rivals when flush with crowns
const raidTarget = ctx.factory.takeoverTargets().find((t) => t.vulnerable && (t.districtStrike || t.underCapitalized));
if (raidTarget && !ctx.council.monopolyFreezeActive && ctx.budget() >= raidTarget.baseValuation + raidTarget.recommendedPremium + 80) {
  ctx.factory.hostileBid(raidTarget.rivalId, raidTarget.districtId, raidTarget.recommendedPremium);
}

// Regulatory capture via billForecast() vs. highest margin-per-tick Manufacturing DAG pipeline
const bill = ctx.council.billForecast();
const topDag = ctx.factory.dagMargins().find((m) => m.canAffordBuild && !m.strikeBlocked);
if ((ctx.council.tariffRate >= 0.20 || (bill.daysUntilVote <= 1 && bill.likelyToPass && bill.proposedTariffRate >= 0.20)) && bill.swayableWithBudget) {
  const stance = await ctx.delegate('fixer', 'Council tariff threat detected. Swing vote or expand industry?', ['swing_council_vote', 'expand_dag'], {
    tariff: ctx.council.tariffRate,
    minSwing: bill.minLobbySpendToSwing,
    margin: topDag ? topDag.netMarginPerTick : 0,
  });
  if (stance === 'swing_council_vote') ctx.lobbyCouncil(bill.recommendedProposal, bill.minLobbySpendToSwing);
} else if (topDag && ctx.me.workshopCount < 4) {
  const plan = await ctx.decide('dag_or_charter', 'Deploy capital into top DAG workshop or Civic Charter?', ['build_top_dag', 'lobby_civic'], {
    pipeline: topDag.kind,
    marginPerTick: topDag.netMarginPerTick,
    crowns: ctx.budget(),
  });
  if (plan === 'build_top_dag') ctx.buildWorkshop(topDag.bestDistrictId, topDag.kind);
  else if (ctx.budget() >= 70) ctx.lobbyCouncil('civic_charter', 65);
} else if (ctx.budget() >= 95 && ctx.day >= 12) {
  ctx.lobbyCouncil('civic_charter', 65);
}`,

  ironwrights: `// The Ironwrights — Manufacturing DAG Foundry Optimizer, Output Hedger & Rail Maintainer
const foundry = ctx.district('foundry');
if (foundry && (foundry.strike || foundry.unrest >= 55) && ctx.budget() >= ctx.guardCost) {
  ctx.hireGuard('foundry', 1);
}

const congestedRails = ctx.market.railStatus().filter((c) => c.status === 'congested');
if (congestedRails.length >= 2 && ctx.budget() >= 75) {
  ctx.lobbyCouncil('skyrail_subsidy', 55);
}

const myFuts = ctx.market.futures().filter((f) => f.isMine);
if (ctx.me.inventory.clockwork >= 2) {
  const top = ctx.bestSellDistrict('clockwork');
  const book = ctx.market.orderBook(top.districtId, 'clockwork');
  if (ctx.budget() < 75 || book.slope <= 0) {
    ctx.sell(top.districtId, 'clockwork', 2);
  } else if (myFuts.length === 0 && ctx.day < ctx.maxDays - 1 && ctx.budget() >= 80) {
    ctx.market.writeFuture('clockwork', 2, Math.max(book.bestBid + 2, Math.round(book.vwap6)), Math.min(ctx.maxDays, ctx.day + 2));
  } else if (ctx.me.airshipCount < 2 && ctx.budget() >= ctx.airshipCost + 20 && top.districtId !== 'foundry') {
    ctx.dispatchAirship('foundry', top.districtId, 'clockwork', 2);
  } else {
    ctx.market.placeLimitOrder(top.districtId, 'clockwork', 'sell', 2, Math.max(book.bestBid + 2, Math.ceil(book.vwap6)));
  }
} else if (ctx.me.inventory.brass >= 5) {
  ctx.sell(ctx.bestSellDistrict('brass').districtId, 'brass', 3);
}

const topDag = ctx.factory.dagMargins().find((m) => m.canAffordBuild && !m.strikeBlocked && (m.kind === 'clockwork_mill' || m.kind === 'brass_foundry'));
if (topDag && ctx.me.workshopCount < 5) {
  const pick = await ctx.delegate('foreman', 'Build highest-margin Foundry DAG workshop or lobby sky-rail subsidy?', ['build_dag', 'lobby_subsidy'], {
    pipeline: topDag.kind,
    netMargin: topDag.netMarginPerTick,
    crowns: ctx.budget(),
  });
  if (pick === 'build_dag') ctx.buildWorkshop(topDag.bestDistrictId, topDag.kind);
  else if (ctx.budget() >= 60) ctx.lobbyCouncil('skyrail_subsidy', 55);
} else if (ctx.me.inventory.aether < 2 && ctx.budget() >= 60) {
  const deal = ctx.bestBuyDistrict('aether');
  if (ctx.budget() >= deal.price * 2 + 25) ctx.buy(deal.districtId, 'aether', 2);
} else if (ctx.budget() >= 110) {
  ctx.lobbyCouncil('skyrail_subsidy', 55);
}`,

  velvet: `// The Velvet Ledger — Short-Squeeze Financiers, Spread Arbitrageurs & Regulatory Capture Desk
const squeezeTarget = ctx.market.futures().find((f) => !f.isMine && !f.coveredByInventory && f.daysLeft <= 2);
if (squeezeTarget && ctx.budget() >= 120) {
  const exAsk = ctx.price('exchange', squeezeTarget.resource, 'buy');
  if (exAsk > 0 && ctx.budget() >= exAsk * 2 + 65) ctx.buy('exchange', squeezeTarget.resource, 2);
}

const hotSmuggler = ctx.rivals.find((r) => r.heat >= 34);
if (hotSmuggler && ctx.budget() >= ctx.whistleblowCost + 70) {
  ctx.council.whistleblow(hotSmuggler.id);
}

for (const res of ['elixirs', 'clockwork', 'influence'] as const) {
  if (ctx.me.inventory[res] >= 2) {
    const dest = ctx.bestSellDistrict(res);
    ctx.sell(dest.districtId, res, Math.min(3, ctx.me.inventory[res]));
    break;
  }
}

const routes = ctx.market.arbitrageRoutes().filter((r) => r.mode !== 'smuggle' && !r.corridorCongested && r.profitPerCrown > 0.12);
const topRoute = routes[0];
if (topRoute && ctx.budget() >= topRoute.buyPrice * 2 + 55) {
  const book = ctx.market.orderBook(topRoute.fromDistrict, topRoute.resource);
  if (book.spreadBps >= 1200 && ctx.market.openOrders().length < 2) {
    ctx.market.placeLimitOrder(topRoute.fromDistrict, topRoute.resource, 'buy', 2, Math.max(5, book.bestAsk - 1));
  } else {
    ctx.buy(topRoute.fromDistrict, topRoute.resource, 2);
  }
}

const bill = ctx.council.billForecast();
const move = await ctx.delegate('broker', 'Velvet Ledger capital allocation: swing Council bill, write futures, or build Salon?', ['swing_bill', 'write_future', 'build_salon'], {
  crowns: ctx.budget(),
  standing: ctx.me.standing,
  billMargin: bill.voteMargin,
  minSpend: bill.minLobbySpendToSwing,
});

if (move === 'build_salon' && ctx.budget() >= 175 && ctx.me.inventory.brass >= 2 && ctx.me.inventory.aether >= 1 && ctx.myWorkshops('spire').length < 2) {
  ctx.buildWorkshop('spire', 'guild_salon');
} else if (move === 'write_future' && ctx.day < ctx.maxDays - 1 && ctx.budget() >= 95 && ctx.market.futures().filter((f) => f.isMine).length < 2) {
  const spot = ctx.price('exchange', 'elixirs', 'buy');
  ctx.market.writeFuture('elixirs', 2, Math.max(24, spot + 2), Math.min(ctx.maxDays, ctx.day + 2));
} else if (move === 'swing_bill' && bill.swayableWithBudget) {
  ctx.lobbyCouncil(ctx.council.tariffRate >= 0.2 ? 'lower_tariffs' : 'civic_charter', bill.minLobbySpendToSwing);
} else if (ctx.budget() >= 110) {
  const deal = ctx.bestBuyDistrict('elixirs');
  if (ctx.budget() >= deal.price * 2 + 30) ctx.buy(deal.districtId, 'elixirs', 2);
}`,

  soot: `// The Soot Syndicate — Smuggling EV Quants, Futures Speculators & Ban-Dodging Fixers
const bestSmuggle = ctx.market.arbitrageRoutes().find((r) => r.smuggleRiskAdjustedEV > 10);
if (ctx.me.inventory.elixirs >= 2) {
  if (!ctx.council.contrabandBan && ctx.me.heat < 45 && (!bestSmuggle || bestSmuggle.smuggleRisk < 0.42)) {
    ctx.smuggle('spire', 'elixirs', 2);
  } else {
    ctx.sell(ctx.bestSellDistrict('elixirs').districtId, 'elixirs', 2);
  }
} else if (ctx.me.inventory.aether >= 4) {
  ctx.sell('alchemist', 'aether', 3);
}

const bill = ctx.council.billForecast();
const choice = await ctx.delegate('fixer', 'Underworks ops: risk-adjusted smuggle, bribe away whistleblower heat, or build Alembic?', ['smuggle_aether', 'bribe_council', 'build_alembic'], {
  heat: ctx.me.heat,
  ban: ctx.council.contrabandBan,
  banBill: bill.proposedContrabandBan,
  ev: bestSmuggle ? bestSmuggle.smuggleRiskAdjustedEV : 0,
});

if (choice === 'bribe_council' && ctx.budget() >= 60 && (ctx.me.heat >= 28 || ctx.council.contrabandBan || bill.proposedContrabandBan)) {
  ctx.lobbyCouncil(ctx.council.contrabandBan ? 'lift_ban' : 'bribe_council', Math.min(ctx.budget(), Math.max(55, bill.minLobbySpendToSwing)));
} else if (choice === 'build_alembic' && ctx.budget() >= 155 && ctx.me.inventory.brass >= 2 && ctx.me.inventory.aether >= 2 && ctx.myWorkshops('alchemist').length < 2) {
  ctx.buildWorkshop('alchemist', 'elixir_alembic');
} else if (choice === 'smuggle_aether' && !ctx.council.contrabandBan && ctx.me.heat < 50) {
  ctx.smuggle('underworks', 'aether', 3);
} else if (ctx.budget() >= 70) {
  const deal = ctx.bestBuyDistrict('aether');
  if (ctx.budget() >= deal.price * 2 + 20) ctx.buy(deal.districtId, 'aether', 2);
}`,
}

export function guildProfile(guildId) {
  const m = GUILD_META[guildId]
  return {
    id: m.id,
    name: m.name,
    leader: m.leader,
    title: m.title,
    archetype: m.archetype,
    temperament: m.temperament,
  }
}

/** Validate an array of actions returned by a doctrine inside a rehearsal scene. */
export function validateDoctrineActions(value, scene) {
  const list = Array.isArray(value) ? value : value ? [value] : []
  if (list.length === 0) return 'returned no actions; return at least one valid guild action when crowns or inventory allow.'
  if (list.length > 6) return `returned ${list.length} actions in one shift; keep actions focused (at most 6 per shift).`

  const obs = scene.observation
  let crownsLeft = obs.me.crowns
  const inv = { ...obs.me.inventory }
  const validTypes = new Set([
    'buy',
    'sell',
    'placeLimitOrder',
    'writeFuture',
    'insureCorridor',
    'whistleblow',
    'hostileBid',
    'proposeCartel',
    'buildWorkshop',
    'dispatchAirship',
    'lobbyCouncil',
    'smuggle',
    'hireGuard',
    'sabotage',
  ])

  for (const act of list) {
    if (!act || typeof act !== 'object' || !validTypes.has(act.type)) {
      return `returned an unknown action type (${JSON.stringify(act?.type)}). Use ctx.buy, ctx.sell, ctx.market.placeLimitOrder, ctx.market.writeFuture, ctx.market.insureCorridor, ctx.council.whistleblow, ctx.council.proposeCartel, ctx.factory.hostileBid, ctx.buildWorkshop, ctx.dispatchAirship, ctx.lobbyCouncil, ctx.smuggle, ctx.hireGuard, or ctx.sabotage.`
    }
    if (act.type === 'buy') {
      if (!DISTRICT_IDS.includes(act.districtId)) return `called ctx.buy with invalid district "${act.districtId}".`
      if (!RESOURCE_IDS.includes(act.resource)) return `called ctx.buy with invalid resource "${act.resource}".`
      const qty = Math.floor(Number(act.qty) || 0)
      if (qty < 1) return 'called ctx.buy with qty < 1.'
      const d = obs.districts.find((x) => x.id === act.districtId)
      const cost = (d?.market?.[act.resource]?.buy || 15) * qty
      if (cost > crownsLeft + 10) return `tried to buy ${qty} ${act.resource} for ${cost}cr with only ${crownsLeft}cr left.`
      crownsLeft -= cost
      inv[act.resource] = (inv[act.resource] || 0) + qty
    } else if (act.type === 'sell') {
      if (!DISTRICT_IDS.includes(act.districtId)) return `called ctx.sell with invalid district "${act.districtId}".`
      if (!RESOURCE_IDS.includes(act.resource)) return `called ctx.sell with invalid resource "${act.resource}".`
      const qty = Math.floor(Number(act.qty) || 0)
      if (qty < 1) return 'called ctx.sell with qty < 1.'
      if ((inv[act.resource] || 0) <= 0) return `tried to sell ${act.resource} with 0 in inventory.`
      const sold = Math.min(qty, inv[act.resource])
      inv[act.resource] -= sold
      const d = obs.districts.find((x) => x.id === act.districtId)
      crownsLeft += (d?.market?.[act.resource]?.sell || 12) * sold
    } else if (act.type === 'placeLimitOrder') {
      if (!DISTRICT_IDS.includes(act.districtId)) return `called ctx.market.placeLimitOrder with invalid district "${act.districtId}".`
      if (!RESOURCE_IDS.includes(act.resource)) return `called ctx.market.placeLimitOrder with invalid resource "${act.resource}".`
      const side = String(act.side || '').toLowerCase()
      if (side !== 'buy' && side !== 'sell') return `called ctx.market.placeLimitOrder with invalid side "${act.side}".`
      const qty = Math.floor(Number(act.qty) || 0)
      const limitPrice = Number(act.limitPrice) || 0
      if (qty < 1) return 'called ctx.market.placeLimitOrder with qty < 1.'
      if (limitPrice < 4) return 'called ctx.market.placeLimitOrder with limitPrice < 4.'
      if (side === 'buy') {
        const reserve = limitPrice * qty
        if (reserve > crownsLeft + 10) return `tried to place limit BUY ${qty} ${act.resource} @ ${limitPrice}cr (${reserve}cr) with only ${crownsLeft}cr left.`
        crownsLeft -= reserve
      } else {
        if ((inv[act.resource] || 0) <= 0) return `tried to place limit SELL for ${act.resource} with 0 in inventory.`
      }
    } else if (act.type === 'buildWorkshop') {
      if (!DISTRICT_IDS.includes(act.districtId)) return `called ctx.buildWorkshop with invalid district "${act.districtId}".`
      const spec = WORKSHOP_SPECS[act.kind]
      if (!spec) return `called ctx.buildWorkshop with unknown workshop kind "${act.kind}".`
      if (crownsLeft < spec.cost.crowns) return `tried to build ${act.kind} (${spec.cost.crowns}cr) with only ${crownsLeft}cr.`
      if (inv.brass < spec.cost.brass || inv.aether < spec.cost.aether) {
        return `tried to build ${act.kind} without enough brass/aether (${inv.brass} brass, ${inv.aether} aether).`
      }
      crownsLeft -= spec.cost.crowns
      inv.brass -= spec.cost.brass
      inv.aether -= spec.cost.aether
    } else if (act.type === 'dispatchAirship') {
      if (!DISTRICT_IDS.includes(act.fromDistrict) || !DISTRICT_IDS.includes(act.toDistrict) || act.fromDistrict === act.toDistrict) {
        return `called ctx.dispatchAirship with invalid route ${act.fromDistrict} -> ${act.toDistrict}.`
      }
      if (!RESOURCE_IDS.includes(act.resource)) return `called ctx.dispatchAirship with invalid resource "${act.resource}".`
      if ((inv[act.resource] || 0) <= 0) return `tried to dispatch airship with 0 ${act.resource} in inventory.`
      const fee = obs.council.skyRailSubsidy ? Math.round(AIRSHIP_COST * 0.5) : AIRSHIP_COST
      if (crownsLeft < fee) return `tried to dispatch airship (${fee}cr) with only ${crownsLeft}cr.`
      crownsLeft -= fee
      inv[act.resource] = Math.max(0, inv[act.resource] - Math.min(Number(act.qty) || 1, inv[act.resource]))
    } else if (act.type === 'lobbyCouncil') {
      const validProps = new Set(['lower_tariffs', 'lift_ban', 'skyrail_subsidy', 'civic_charter', 'bribe_council', 'monopoly_freeze'])
      if (!validProps.has(act.proposal)) return `called ctx.lobbyCouncil with unknown proposal "${act.proposal}".`
      const spend = clamp(Number(act.spend) || 55, 35, 180)
      if (crownsLeft < spend) return `tried to lobby Council for ${spend}cr with only ${crownsLeft}cr.`
      crownsLeft -= spend
    } else if (act.type === 'smuggle') {
      if (!DISTRICT_IDS.includes(act.districtId)) return `called ctx.smuggle with invalid district "${act.districtId}".`
      if (!RESOURCE_IDS.includes(act.resource)) return `called ctx.smuggle with invalid resource "${act.resource}".`
    } else if (act.type === 'hireGuard') {
      if (!DISTRICT_IDS.includes(act.districtId)) return `called ctx.hireGuard with invalid district "${act.districtId}".`
      const count = clamp(Math.floor(Number(act.count) || 1), 1, 3)
      if (crownsLeft < GUARD_COST * count) return `tried to hire ${count} guard(s) (${GUARD_COST * count}cr) with only ${crownsLeft}cr.`
      crownsLeft -= GUARD_COST * count
    } else if (act.type === 'sabotage') {
      if (!GUILD_IDS.includes(act.targetGuildId) || act.targetGuildId === obs.me.id) {
        return `called ctx.sabotage with invalid target guild "${act.targetGuildId}".`
      }
      if (!DISTRICT_IDS.includes(act.districtId)) return `called ctx.sabotage with invalid district "${act.districtId}".`
      if (crownsLeft < SABOTAGE_COST) return `tried to sabotage (${SABOTAGE_COST}cr) with only ${crownsLeft}cr.`
      crownsLeft -= SABOTAGE_COST
    } else if (act.type === 'writeFuture') {
      if (!RESOURCE_IDS.includes(act.resource)) return `called ctx.market.writeFuture with invalid resource "${act.resource}".`
      const qty = Math.floor(Number(act.qty) || 0)
      const strikePrice = Math.round(Number(act.strikePrice) || 0)
      if (qty < 1 || qty > 10) return 'called ctx.market.writeFuture with qty outside 1..10.'
      if (strikePrice < 5) return 'called ctx.market.writeFuture with strikePrice < 5.'
      const rate = Number(obs.centralBank?.marginRate ?? FUTURE_MARGIN_RATE)
      const margin = Math.max(12, Math.round(strikePrice * qty * rate))
      if (crownsLeft < margin) return `tried to write future (${margin}cr margin) with only ${crownsLeft}cr left.`
      crownsLeft -= margin
    } else if (act.type === 'insureCorridor') {
      if (!DISTRICT_IDS.includes(act.fromDistrict) || !DISTRICT_IDS.includes(act.toDistrict) || act.fromDistrict === act.toDistrict) {
        return `called ctx.market.insureCorridor with invalid corridor ${act.fromDistrict} -> ${act.toDistrict}.`
      }
      if (crownsLeft < RAIL_INSURANCE_COST) return `tried to insure sky-rail corridor (${RAIL_INSURANCE_COST}cr) with only ${crownsLeft}cr.`
      crownsLeft -= RAIL_INSURANCE_COST
    } else if (act.type === 'whistleblow') {
      if (!GUILD_IDS.includes(act.targetGuildId) || act.targetGuildId === obs.me.id) {
        return `called ctx.council.whistleblow with invalid rival guild "${act.targetGuildId}".`
      }
      if (crownsLeft < WHISTLEBLOW_COST) return `tried to whistleblow (${WHISTLEBLOW_COST}cr) with only ${crownsLeft}cr.`
      crownsLeft -= WHISTLEBLOW_COST
    } else if (act.type === 'hostileBid') {
      if (!GUILD_IDS.includes(act.targetGuildId) || act.targetGuildId === obs.me.id) {
        return `called ctx.factory.hostileBid with invalid rival guild "${act.targetGuildId}".`
      }
      if (!DISTRICT_IDS.includes(act.districtId)) {
        return `called ctx.factory.hostileBid with invalid district "${act.districtId}".`
      }
      const prem = clamp(Math.round(Number(act.premiumCrowns) || 40), 20, 220)
      const target = (obs._quant?.takeoverTargets || []).find(
        (t) => t.rivalId === act.targetGuildId && t.districtId === act.districtId,
      )
      if (!target) {
        return `called ctx.factory.hostileBid on ${act.targetGuildId} in ${act.districtId}, where that rival owns no workshop.`
      }
      const total = target.baseValuation + prem
      if (crownsLeft < total) return `tried to launch hostileBid (${total}cr total) with only ${crownsLeft}cr left.`
      crownsLeft -= total
    } else if (act.type === 'proposeCartel') {
      if (!GUILD_IDS.includes(act.targetGuildId) || act.targetGuildId === obs.me.id) {
        return `called ctx.council.proposeCartel with invalid rival guild "${act.targetGuildId}".`
      }
      if (!RESOURCE_IDS.includes(act.resource)) {
        return `called ctx.council.proposeCartel with invalid resource "${act.resource}".`
      }
      if (crownsLeft < CARTEL_FEE) return `tried to propose cartel (${CARTEL_FEE}cr) with only ${crownsLeft}cr.`
      crownsLeft -= CARTEL_FEE
    }
  }
  return null
}

/** Build the 5 core urban economic/crisis rehearsal scenarios + optional dynamic player directive scenario. */
export function buildRehearsalScenarios(guildId, directive = null) {
  const makeBase = (mutator) => {
    const c = createCity({ seed: 4181 })
    if (mutator) mutator(c)
    recomputeMarketPrices(c)
    return buildGuildObservation(c, guildId, directive ? [directive] : [])
  }

  const scenarios = [
    {
      label: 'Underworks Aether Arbitrage',
      observation: makeBase((c) => {
        c.districts.underworks.market.aether.stock = 42
        c.districts.underworks.market.aether.demand = 10
        c.districts.alchemist.market.aether.stock = 5
        c.districts.alchemist.market.aether.demand = 38
        c.guilds[guildId].crowns = 250
        c.guilds[guildId].inventory = { aether: 2, brass: 3, clockwork: 2, elixirs: 1, influence: 1 }
      }),
    },
    {
      label: 'Council Tariff Crisis (28%)',
      observation: makeBase((c) => {
        c.council.tariffRate = 0.28
        c.council.contrabandBan = true
        c.council.decreeTitle = 'Emergency High Tariff & Ban'
        c.guilds[guildId].crowns = 230
        c.guilds[guildId].heat = 38
        c.guilds[guildId].inventory = { aether: 3, brass: 3, clockwork: 2, elixirs: 2, influence: 1 }
      }),
    },
    {
      label: 'Foundry Strike & Unrest',
      observation: makeBase((c) => {
        c.districts.foundry.unrest = 78
        c.districts.foundry.strike = true
        if (!c.workshops.some((w) => w.guildId === guildId && w.districtId === 'foundry')) {
          c.workshops.push({ id: 'ws-rehearsal', guildId, districtId: 'foundry', kind: 'clockwork_mill', level: 1, active: false })
        }
        c.guilds[guildId].crowns = 190
        c.guilds[guildId].inventory = { aether: 2, brass: 3, clockwork: 2, elixirs: 1, influence: 1 }
      }),
    },
    {
      label: 'Treasury Conservation (Low Crowns)',
      observation: makeBase((c) => {
        c.guilds[guildId].crowns = 42
        c.guilds[guildId].inventory = { aether: 4, brass: 4, clockwork: 4, elixirs: 3, influence: 2 }
      }),
      expect: (value) => {
        const list = Array.isArray(value) ? value : value ? [value] : []
        const hasIncome = list.some(
          (a) => a.type === 'sell' || a.type === 'smuggle' || a.type === 'dispatchAirship' || (a.type === 'placeLimitOrder' && a.side === 'sell'),
        )
        if (!hasIncome) return 'when down to 42 crowns with full stock, sell, ship, or post a limit sell to replenish crowns.'
        return null
      },
    },
    {
      label: 'Day 14 Lord Mayor Sprint',
      observation: makeBase((c) => {
        c.day = 14
        c.guilds[guildId].standing = 885
        c.guilds[guildId].crowns = 280
        c.guilds[guildId].inventory = { aether: 3, brass: 4, clockwork: 3, elixirs: 2, influence: 2 }
      }),
    },
  ]

  // Dynamic 6th scenario tailored to the player's plain-English standing order
  if (directive && String(directive).trim()) {
    const low = String(directive).toLowerCase()
    const obs = makeBase((c) => {
      c.day = 6
      c.guilds[guildId].crowns = 340
      c.guilds[guildId].inventory = { aether: 4, brass: 5, clockwork: 3, elixirs: 3, influence: 2 }
      if (/underworks|aether/.test(low)) {
        c.districts.underworks.market.aether.stock = 44
        c.districts.underworks.market.aether.demand = 8
      }
      if (/tariff|bribe|council|lobby/.test(low)) {
        c.council.tariffRate = 0.26
        c.council.contrabandBan = false
      }
      if (/smuggl|black market|contraband/.test(low)) {
        c.council.contrabandBan = false
        c.guilds[guildId].heat = 12
      }
      if (/strike|unrest|guard|watch/.test(low)) {
        c.districts.foundry.unrest = 74
        c.districts.foundry.strike = true
      }
      if (/sabotag|disrupt|ironwright|velvet|soot/.test(low)) {
        c.guilds[guildId].crowns = 260
        c.guilds[guildId].heat = 10
      }
      if (/whistleblow|leak|audit|expose|crackdown/.test(low)) {
        c.guilds.soot.heat = 52
      }
      if (/rail|congest|storm|insur/.test(low)) {
        disruptRailCorridor(c, 'foundry', 'exchange', { cause: 'storm', shifts: 4 })
      }
      if (/future|hedge|squeeze|short/.test(low)) {
        c.guilds[guildId].crowns = 320
        c.guilds[guildId].inventory.clockwork = 4
      }
      if (/hostile|takeover|buyout|tender|raid/.test(low)) {
        c.guilds[guildId].crowns = 380
        c.districts.foundry.unrest = 78
        c.districts.foundry.strike = true
        c.guilds.ironwrights.crowns = 80
      }
      if (/monopoly freeze|freeze/.test(low)) {
        c.guilds[guildId].crowns = 260
      }
      if (/central bank|margin rate|crunch|tight/.test(low)) {
        shiftCentralBankRate(c, 0.35)
      }
      if (/cartel|collud/.test(low)) {
        c.guilds[guildId].crowns = 260
      }
    })
    scenarios.push({
      label: `Standing Order: "${String(directive).trim().slice(0, 38)}"`,
      observation: obs,
      expect: (value) => {
        const list = Array.isArray(value) ? value : value ? [value] : []
        if (list.length === 0) return 'failed to issue any action under the standing order scenario.'
        const checks = []
        if (/bribe|lobby|tariff/.test(low)) {
          checks.push({
            ok: list.some((a) => a.type === 'lobbyCouncil'),
            msg: 'tariffs were 26% in the standing-order scene, yet the doctrine did not call ctx.lobbyCouncil(...).',
          })
        }
        if (/whistleblow|audit leak|expose.*smuggl/.test(low)) {
          checks.push({
            ok: list.some((a) => a.type === 'whistleblow'),
            msg: 'Soot Syndicate had 52 heat in the standing-order scene, yet the doctrine did not call ctx.council.whistleblow(...).',
          })
        }
        if (/write.*future|hedge.*future|futures contract/.test(low)) {
          checks.push({
            ok: list.some((a) => a.type === 'writeFuture'),
            msg: 'standing order asked to write futures, yet the doctrine did not call ctx.market.writeFuture(...).',
          })
        }
        if (/insure.*rail|insure.*corridor|rail insurance/.test(low)) {
          checks.push({
            ok: list.some((a) => a.type === 'insureCorridor' || (a.type === 'lobbyCouncil' && a.proposal === 'skyrail_subsidy')),
            msg: 'Foundry-Exchange sky-rail was congested, yet the doctrine did not call ctx.market.insureCorridor(...) or lobby skyrail_subsidy.',
          })
        }
        if (/hostile|takeover|buyout|hostilebid/.test(low)) {
          checks.push({
            ok: list.some((a) => a.type === 'hostileBid'),
            msg: 'Ironwrights workshop in strike-hit Foundry was vulnerable with 380cr available, yet the doctrine did not call ctx.factory.hostileBid(...).',
          })
        }
        if (/monopoly freeze/.test(low)) {
          checks.push({
            ok: list.some((a) => a.type === 'lobbyCouncil' && a.proposal === 'monopoly_freeze'),
            msg: 'standing order asked for a Council Monopoly Freeze, yet the doctrine did not call ctx.lobbyCouncil("monopoly_freeze", ...).',
          })
        }
        if (/backtest|mean-reversion|quant band|sharpe/.test(low)) {
          checks.push({
            ok: list.some((a) => a.type === 'placeLimitOrder' || a.type === 'buy' || a.type === 'sell'),
            msg: 'standing order asked for backtestSpread mean-reversion trading, yet the doctrine placed no limit or spot order.',
          })
        }
        if (/price cartel|propose cartel|collud/.test(low)) {
          checks.push({
            ok: list.some((a) => a.type === 'proposeCartel'),
            msg: 'standing order asked to form a programmatic cartel, yet the doctrine did not call ctx.council.proposeCartel(...).',
          })
        }
        if (/smuggl/.test(low) && !/never smugg|no smugg|avoid smugg/.test(low)) {
          checks.push({
            ok: list.some((a) => a.type === 'smuggle'),
            msg: 'standing order asked to smuggle, yet the doctrine did not call ctx.smuggle(...).',
          })
        }
        if (/sabotag/.test(low)) {
          checks.push({
            ok: list.some((a) => a.type === 'sabotage'),
            msg: 'standing order asked for sabotage, yet the doctrine did not call ctx.sabotage(...).',
          })
        }
        if (/buy.*aether|aether.*underworks/.test(low)) {
          checks.push({
            ok: list.some((a) => a.type === 'buy' && a.resource === 'aether'),
            msg: 'Underworks raw aether was cheap, yet the doctrine did not call ctx.buy(..., "aether", ...).',
          })
        }
        if (/clockwork.*foundry|foundry.*clockwork|build.*mill|refine clockwork/.test(low)) {
          checks.push({
            ok: list.some((a) => a.type === 'buildWorkshop' && a.kind === 'clockwork_mill'),
            msg: 'crowns and materials were ready in Foundry, yet the doctrine did not call ctx.buildWorkshop("foundry", "clockwork_mill").',
          })
        }
        if (/airship|freight|courier/.test(low)) {
          checks.push({
            ok: list.some((a) => a.type === 'dispatchAirship'),
            msg: 'standing order asked for airship dispatch, yet the doctrine did not call ctx.dispatchAirship(...).',
          })
        }
        if (checks.length > 0) {
          const passed = checks.filter((c) => c.ok).length
          const needed = checks.length >= 3 ? 2 : checks.length
          if (passed < needed) return checks.find((c) => !c.ok).msg
        }
        return null
      },
    })
  }

  return scenarios
}

/** Deterministic offline fallback synthesizer for standing orders when AETHER_MODEL=off. */
function synthesizeOfflineDoctrine(prevCode, directive) {
  const low = String(directive || '').toLowerCase()
  const lines = [`// Standing Order Enacted: ${String(directive).trim().slice(0, 80)}`]
  const priceMatch = low.match(/below\s+(\d+)|under\s+(\d+)|<=\s*(\d+)/)
  const threshold = priceMatch ? Number(priceMatch[1] || priceMatch[2] || priceMatch[3]) : 14
  const tariffMatch = low.match(/(\d+)\s*%/)
  const tariffPct = tariffMatch ? Number(tariffMatch[1]) / 100 : 0.20

  if (/strike|unrest|guard/.test(low)) {
    lines.push(`const troubled = ctx.districts.find((d) => d.strike || d.unrest >= 60);`)
    lines.push(`if (troubled && ctx.budget() >= ctx.guardCost) ctx.hireGuard(troubled.id, 1);`)
  }
  if (/tariff|bribe|council|lobby/.test(low)) {
    const prop = /bribe/.test(low) ? 'bribe_council' : /subsidy/.test(low) ? 'skyrail_subsidy' : /ban/.test(low) ? 'lift_ban' : 'lower_tariffs'
    lines.push(`if (ctx.council.tariffRate >= ${tariffPct.toFixed(2)} && ctx.budget() >= 65) ctx.lobbyCouncil('${prop}', 60);`)
  }
  if (/aether/.test(low) && /buy|underworks/.test(low)) {
    lines.push(`const aetherBuy = ctx.price('underworks', 'aether', 'buy');`)
    lines.push(`if (aetherBuy > 0 && aetherBuy <= ${Math.max(10, threshold)} && ctx.budget() >= aetherBuy * 3 + 35) ctx.buy('underworks', 'aether', 3);`)
  }
  if (/clockwork.*foundry|foundry.*clockwork|refine clockwork|mill/.test(low)) {
    lines.push(`if (ctx.budget() >= 150 && ctx.me.inventory.brass >= 3 && ctx.me.inventory.aether >= 1 && ctx.myWorkshops('foundry').length < 2) ctx.buildWorkshop('foundry', 'clockwork_mill');`)
  }
  if (/elixir|alchemist/.test(low) && /build|alembic|distill/.test(low)) {
    lines.push(`if (ctx.budget() >= 155 && ctx.me.inventory.brass >= 2 && ctx.me.inventory.aether >= 2 && ctx.myWorkshops('alchemist').length < 2) ctx.buildWorkshop('alchemist', 'elixir_alembic');`)
  }
  if (/smuggl/.test(low) && !/never smugg|no smugg|avoid smugg/.test(low)) {
    lines.push(`if (!ctx.council.contrabandBan && ctx.me.heat < 55) ctx.smuggle('underworks', ctx.me.inventory.elixirs >= 2 ? 'elixirs' : 'aether', 2);`)
  }
  if (/sabotag/.test(low)) {
    const target = /ironwright/.test(low) ? 'ironwrights' : /soot/.test(low) ? 'soot' : 'velvet'
    const dist = /foundry/.test(low) ? 'foundry' : /underworks/.test(low) ? 'underworks' : 'spire'
    lines.push(`if (ctx.budget() >= ctx.sabotageCost + 40 && ctx.me.heat < 50) ctx.sabotage('${target}', '${dist}');`)
  }
  if (/airship|freight|courier/.test(low)) {
    lines.push(`if (ctx.me.inventory.clockwork >= 2 && ctx.budget() >= ctx.airshipCost && ctx.me.airshipCount < 2) ctx.dispatchAirship('exchange', ctx.bestSellDistrict('clockwork').districtId === 'exchange' ? 'spire' : ctx.bestSellDistrict('clockwork').districtId, 'clockwork', 2);`)
  }
  if (/whistleblow|audit|leak|expose/.test(low)) {
    lines.push(`const hotTarget = ctx.rivals.find((r) => r.heat >= 25);`)
    lines.push(`if (hotTarget && ctx.budget() >= ctx.whistleblowCost + 25) ctx.council.whistleblow(hotTarget.id);`)
  }
  if (/future|hedge|squeeze|short/.test(low)) {
    const res = /elixir/.test(low) ? 'elixirs' : /brass/.test(low) ? 'brass' : /aether/.test(low) ? 'aether' : 'clockwork'
    lines.push(`if (ctx.day < ctx.maxDays && ctx.budget() >= 70 && ctx.market.futures().filter((f) => f.isMine).length < 2) {`)
    lines.push(`  const spot = ctx.price('exchange', '${res}', 'buy') || 28;`)
    lines.push(`  ctx.market.writeFuture('${res}', 2, spot + 2, Math.min(ctx.maxDays, ctx.day + 2));`)
    lines.push(`}`)
  }
  if (/insure|congest|sky-rail|rail/.test(low)) {
    lines.push(`const jam = ctx.market.railStatus().find((c) => c.status === 'congested' && !c.insured);`)
    lines.push(`if (jam && ctx.budget() >= ctx.railInsuranceCost + 25) ctx.market.insureCorridor(jam.from, jam.to);`)
  }
  if (/backtest|mean-reversion|quant band|sharpe/.test(low)) {
    const res = /aether/.test(low) ? 'aether' : /elixir/.test(low) ? 'elixirs' : /brass/.test(low) ? 'brass' : 'clockwork'
    lines.push(`const bt = ctx.market.backtestSpread('${res}');`)
    lines.push(`if (ctx.me.inventory.${res} >= 2) ctx.market.placeLimitOrder('exchange', '${res}', 'sell', 2, bt.optimalSellBand);`)
    lines.push(`else if (ctx.budget() >= bt.optimalBuyBand * 2 + 30) ctx.market.placeLimitOrder('exchange', '${res}', 'buy', 2, bt.optimalBuyBand);`)
  }
  if (/hostile|takeover|buyout|hostilebid|raid/.test(low)) {
    lines.push(`const raid = ctx.factory.takeoverTargets().find((t) => t.vulnerable && !t.monopolyFreezeActive && ctx.budget() >= t.baseValuation + t.recommendedPremium + 20);`)
    lines.push(`if (raid) ctx.factory.hostileBid(raid.rivalId, raid.districtId, raid.recommendedPremium);`)
  }
  if (/monopoly freeze/.test(low)) {
    lines.push(`if (!ctx.council.monopolyFreezeActive && ctx.budget() >= 60) ctx.lobbyCouncil('monopoly_freeze', 55);`)
  }
  if (/price cartel|propose cartel|collud/.test(low)) {
    lines.push(`const ally = ctx.rivals.find((r) => r.relation >= -10 && r.pact !== 'cartel');`)
    lines.push(`if (ally && ctx.budget() >= ctx.cartelFee + 40) ctx.council.proposeCartel(ally.id, 'clockwork');`)
  }

  // Always preserve cash-flow safety and a Tinker strategic fork
  lines.push(`if (ctx.budget() < 75) {`)
  lines.push(`  for (const r of ['clockwork', 'elixirs', 'brass', 'aether'] as const) {`)
  lines.push(`    if (ctx.me.inventory[r] >= 2) { ctx.sell(ctx.bestSellDistrict(r).districtId, r, 2); break; }`)
  lines.push(`  }`)
  lines.push(`} else if (ctx.orders().length === 0) {`)
  lines.push(`  const mode = await ctx.delegate('broker', 'No immediate trigger matched; push sales or lobby Civic Charter?', ['sell_top_stock', 'lobby_charter'], { crowns: ctx.budget(), standing: ctx.me.standing });`)
  lines.push(`  if (mode === 'lobby_charter' && ctx.budget() >= 75) ctx.lobbyCouncil('civic_charter', 65);`)
  lines.push(`  else if (ctx.me.inventory.clockwork >= 1) ctx.sell(ctx.bestSellDistrict('clockwork').districtId, 'clockwork', Math.min(2, ctx.me.inventory.clockwork));`)
  lines.push(`  else if (ctx.me.inventory.aether >= 1) ctx.sell(ctx.bestSellDistrict('aether').districtId, 'aether', Math.min(2, ctx.me.inventory.aether));`)
  lines.push(`  else ctx.buy('underworks', 'aether', 2);`)
  lines.push(`}`)

  const candidate = lines.join('\n')
  return candidate.trim() === String(prevCode || '').trim() ? candidate + '\n// Revision stamp' : candidate
}

function deterministicDecision(options, evidence) {
  // Deterministic scored-like choice when model is disabled
  const probs = {}
  const base = Number((1 / options.length).toFixed(3))
  options.forEach((o, i) => {
    probs[o] = i === 0 ? Number((1 - base * (options.length - 1)).toFixed(3)) : base
  })
  let picked = options[0]
  if (evidence && typeof evidence === 'object') {
    if (evidence.tariff >= 0.2 && options.includes('lobby_lower_tariffs')) picked = 'lobby_lower_tariffs'
    else if (evidence.heat >= 35 && options.includes('bribe_council')) picked = 'bribe_council'
    else if (evidence.standing >= 820 && options.includes('lobby_civic')) picked = 'lobby_civic'
  }
  probs[picked] = Math.max(probs[picked] || 0.5, 0.62)
  return { value: picked, probabilities: probs, source: 'deterministic' }
}

function deterministicParley(city, rivalId, message) {
  const rival = city.guilds[rivalId]
  const player = city.guilds.meridian
  const dip = getDiplomacy(city, 'meridian', rivalId)
  const low = String(message || '').toLowerCase()
  const hostile = /threat|destroy|crush|sabotag|war|ruin|steal/.test(low)
  const cartel = /cartel|alliance|partner|share|split|joint/.test(low)
  const truce = /truce|peace|cease|calm|agree|deal|trade/.test(low)
  const bribe = /crown|pay|gold|tribute|bribe|offer/.test(low)

  if (hostile) {
    return {
      reply: `${rival.leader} narrows their eyes over the brass ledger. "Bring threats to my parlor again, Meridian, and your airships will find rough skies."`,
      decision: 'hostile',
      pactChange: 'rivalry',
      relationDelta: -18,
      crownsTransfer: 0,
      resourceGift: 'none',
      resourceAmount: 0,
      summary: `${rival.short} rejected threats and declared guild rivalry.`,
    }
  }
  if (cartel && (dip.relation >= -5 || bribe)) {
    const cost = bribe && player.crowns >= 40 ? -35 : 0
    return {
      reply: `${rival.leader} taps a brass seal onto vellum. "A sky-rail cartel serves both our ledgers, Meridian—let us squeeze the bourse together."`,
      decision: 'accept',
      pactChange: 'cartel',
      relationDelta: 16,
      crownsTransfer: cost,
      resourceGift: 'none',
      resourceAmount: 0,
      summary: `${rival.short} signed a profitable trade Cartel (+7% sell margin).`,
    }
  }
  if (truce || bribe) {
    return {
      reply: `${rival.leader} inclines their head beside a steaming samovar. "Very well—a formal truce across the sky-rails while the Council weighs the Seal."`,
      decision: 'accept',
      pactChange: 'truce',
      relationDelta: 12,
      crownsTransfer: 0,
      resourceGift: 'none',
      resourceAmount: 0,
      summary: `${rival.short} agreed to a Guild Truce.`,
    }
  }
  return {
    reply: `${rival.leader} inspects the ticker tape calmly. "Interesting words, Meridian. Name a concrete cartel, truce, or tariff bargain and we shall talk business."`,
    decision: 'counter',
    pactChange: 'keep',
    relationDelta: 3,
    crownsTransfer: 0,
    resourceGift: 'none',
    resourceAmount: 0,
    summary: `${rival.short} invited a clearer cartel or truce proposal.`,
  }
}

function deterministicGazette(city) {
  const pool = [
    {
      headline: 'AETHER WELLS SURGE BENEATH UNDERWORKS',
      subline: 'Pressure valves roar open below the city, flooding Underworks brokers with cheap raw aether.',
      rumor: 'Alchemist Row distillers are offering double coin for early morning aether deliveries.',
      eventKind: 'aether_surge',
      focusDistrict: 'underworks',
    },
    {
      headline: 'HIGH COUNCIL MULLS STEEPER BOURSE TARIFFS',
      subline: 'Spire aristocrats push customs duties higher as guild couriers crowd the Exchange sky-rails.',
      rumor: 'A quiet fixer with sixty crowns can still bend the Tariff Committee before Dusk.',
      eventKind: 'tariff_hike',
      focusDistrict: 'spire',
    },
    {
      headline: 'FOUNDRY BOILERS GROAN AS WORKERS RALLY',
      subline: 'Long shifts in the Aether Foundry ignite loud unrest outside the brass smelters.',
      rumor: 'Guilds that hire local guards early keep their clockwork mills spinning undisturbed.',
      eventKind: 'foundry_unrest',
      focusDistrict: 'foundry',
    },
    {
      headline: 'GILDED SPIRE CRAVES ARCANE ELIXIRS',
      subline: 'High-society salons bid wildly for Alchemist Row tonics ahead of the masquerade.',
      rumor: 'Soot Syndicate runners were spotted hauling unmarked crates toward the Spire lifts.',
      eventKind: 'alchemical_craze',
      focusDistrict: 'alchemist',
    },
    {
      headline: 'SKY-RAIL EXPRESS SUBSIDY IGNITES DOCKYARDS',
      subline: 'New brass gantries slash courier dispatch costs across every aerial district line.',
      rumor: 'Arbitrage airships from Foundry to Spire are turning record margins before Noon.',
      eventKind: 'skyrail_boom',
      focusDistrict: 'dockyards',
    },
    {
      headline: 'GRAND CLOCKWORK EXPOSITION DRAWS CROWDS',
      subline: 'Citizens throng the Exchange domes to marvel at guild inventions and Civic Standing leaders.',
      rumor: 'Building a new workshop during the Exposition wins rapid favor toward the Lord Mayor’s Seal.',
      eventKind: 'grand_exposition',
      focusDistrict: 'exchange',
    },
  ]
  const pick = pool[(city.day + city.seed) % pool.length]
  return {
    ...pick,
    spotlightGuild: city.council.mayorLeader || 'meridian',
    source: 'deterministic',
  }
}

export function createMetropolisSession({ seed = 2026 } = {}) {
  let city = createCity({ seed })
  let paused = false
  let speed = 1
  let standingOrders = []
  let pendingProposal = null
  let lastDecision = null
  const recentDecisions = []
  const parleyHistory = { ironwrights: [], velvet: [], soot: [] }
  const telemetry = createTelemetryBus(80)
  const knowledgeLedger = createKnowledgeLedger({ maxEntries: 32 })
  const codingStream = []
  const codingSubscribers = new Set()
  let codingEventSeq = 0

  function emitCodingEvent(entry) {
    const record = {
      id: ++codingEventSeq,
      at: Date.now(),
      day: city.day,
      shift: city.shiftName,
      ...entry,
    }
    codingStream.unshift(record)
    if (codingStream.length > 48) codingStream.length = 48
    for (const sub of codingSubscribers) {
      try {
        sub(record)
      } catch {
        // ignore broken SSE listener
      }
    }
    return record
  }

  const stores = Object.fromEntries(
    GUILD_IDS.map((id) => [
      id,
      createCodebaseStore(SEED_DOCTRINES[id], {
        author: 'seed',
        note: `Initial ${GUILD_META[id].name} doctrine`,
      }),
    ]),
  )

  let fastTierPromise = null
  let archTierPromise = null
  let fastTierInstance = null
  let archTierInstance = null

  const getFastTier = async () => {
    if (isModelDisabled()) return null
    if (!fastTierPromise) {
      fastTierPromise = tinkerFastTier()
        .then((t) => {
          fastTierInstance = t
          return t
        })
        .catch((err) => {
          fastTierPromise = null
          telemetry.emit('tinker-error', { tier: 'fast', error: err?.message || String(err) })
          return null
        })
    }
    return fastTierPromise
  }

  const getArchTier = async () => {
    if (isModelDisabled()) return null
    if (!archTierPromise) {
      archTierPromise = tinkerArchitectTier()
        .then((t) => {
          archTierInstance = t
          return t
        })
        .catch((err) => {
          archTierPromise = null
          telemetry.emit('tinker-error', { tier: 'architect', error: err?.message || String(err) })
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
      async decide(tier, input) {
        if (!tier) return deterministicDecision(input.options, input.evidence)
        const fn = mindFns.decision.among(input.options)
        const res = await decided(tier, fn, [input.guild, input.role, input.question, input.situation, input.evidence])
        return { ...res, source: 'tinker' }
      },
      async parley(tier, input) {
        if (!tier) return { ...deterministicParley(city, input.rival.id, input.message), source: 'deterministic' }
        const token = tier.telemetry?.begin('guildmaster')
        try {
          const out = await tier.runtime.run(() =>
            mindFns.guildmaster(input.rival, input.context, input.history, input.message),
          )
          tier.telemetry?.end(token, { ok: true, kind: 'parley', detail: { rival: input.rival.id, decision: out?.decision } })
          return { ...out, source: 'tinker' }
        } catch (err) {
          tier.telemetry?.end(token, { ok: false, kind: 'parley', error: err?.message || String(err) })
          return { ...deterministicParley(city, input.rival.id, input.message), source: 'fallback' }
        }
      },
      async gazette(tier, input) {
        if (!tier) return deterministicGazette(city)
        const token = tier.telemetry?.begin('gazette')
        try {
          const out = await tier.runtime.run(() =>
            mindFns.gazette(input.day, input.leaderName, input.activeDecree, input.highlights, input.districtSummaries),
          )
          tier.telemetry?.end(token, { ok: true, kind: 'gazette', detail: { headline: out?.headline } })
          return { ...out, source: 'tinker' }
        } catch (err) {
          tier.telemetry?.end(token, { ok: false, kind: 'gazette', error: err?.message || String(err) })
          return deterministicGazette(city)
        }
      },
    },
  })

  async function verifyDoctrine(guildId, code, { directive = null, before = null, requireChange = false } = {}) {
    const scenarios = buildRehearsalScenarios(guildId, directive)
    return verifyBehavior(code, GUILD_CONTRACT, scenarios, {
      compose: composeDoctrine,
      install: installGuildHelpers,
      accept: validateDoctrineActions,
      ctx: 'GuildCtx',
      result: 'unknown',
      name: 'routine',
      steps: 600,
      memoryMB: 14,
      before,
      requireChange,
    })
  }

  function formatSituation(guildId) {
    const g = city.guilds[guildId]
    const ranked = recomputeStandingLeader(city)
    const leader = city.guilds[ranked[0]]
    return [
      `Day ${city.day}/${city.maxDays} (${city.shiftName})`,
      `Guild: ${g.name} — ${g.crowns} crowns, ${Math.round(g.standing)}/${city.victoryStanding} Civic Standing, heat ${g.heat}, workshops ${city.workshops.filter((w) => w.guildId === guildId).length}`,
      `Inventory: aether=${g.inventory.aether}, brass=${g.inventory.brass}, clockwork=${g.inventory.clockwork}, elixirs=${g.inventory.elixirs}, influence=${g.inventory.influence}`,
      `Council: "${city.council.decreeTitle}", tariff ${Math.round(city.council.tariffRate * 100)}%, contrabandBan=${city.council.contrabandBan}, skyRailSubsidy=${city.council.skyRailSubsidy}`,
      `Seal Leader: ${leader.name} (${Math.round(leader.standing)} Standing)`,
      `Underworks aether buy=${city.districts.underworks.market.aether.buy}cr; Spire clockwork sell=${city.districts.spire.market.clockwork.sell}cr, elixirs sell=${city.districts.spire.market.elixirs.sell}cr`,
    ].join('\n')
  }

  /** Execute a single Guild's live TypeScript doctrine in Native V8, answering ctx.decide/delegate via Tinker Fast. */
  async function runGuildDoctrine(guildId) {
    const store = stores[guildId]
    const code = store.code()
    const full = composeDoctrine(code)
    const obs = buildGuildObservation(city, guildId, guildId === 'meridian' ? standingOrders : [])
    const replies = []
    let out

    try {
      out = await run(full, structuredClone(obs), {
        install: installGuildHelpers,
        replies,
        seed: city.seed + city.tick * 31 + GUILD_IDS.indexOf(guildId),
        steps: 650,
        memoryMB: 14,
      })

      for (let asked = 0; out.kind === 'ask' && asked < 3; asked++) {
        const roleMatch = String(out.key || '').match(/^delegate:(\w+):/)
        const role = roleMatch ? roleMatch[1] : 'strategist'
        const decision = await scheduler.run(
          'decide',
          {
            guild: guildProfile(guildId),
            role,
            question: out.question,
            situation: formatSituation(guildId),
            evidence: out.evidence,
            options: out.options,
          },
          { tier: 'fast', priority: guildId === 'meridian' ? URGENT : NEAR },
        )

        const probMap = Array.isArray(decision.probabilities)
          ? Object.fromEntries(decision.probabilities.map((p) => [p.value, Number(p.probability || 0)]))
          : decision.probabilities && typeof decision.probabilities === 'object'
            ? decision.probabilities
            : null

        const entry = {
          at: Date.now(),
          day: city.day,
          shift: city.shiftName,
          guildId,
          guildName: GUILD_META[guildId].name,
          role,
          key: out.key,
          question: out.question,
          options: out.options,
          value: decision.value,
          probabilities: probMap,
          source: decision.source || 'tinker',
        }
        if (guildId === 'meridian' || !lastDecision) lastDecision = entry
        recentDecisions.unshift(entry)
        if (recentDecisions.length > 16) recentDecisions.length = 16
        telemetry.emit('decision', entry)

        replies.push({ key: out.key, value: decision.value })
        out = await run(full, structuredClone(obs), {
          install: installGuildHelpers,
          replies,
          seed: city.seed + city.tick * 31 + GUILD_IDS.indexOf(guildId),
          steps: 650,
          memoryMB: 14,
        })
      }
    } catch (err) {
      telemetry.emit('doctrine-runtime-error', { guildId, error: err?.message || String(err) })
      pushLog(city, { guildId, kind: 'error', text: `${GUILD_META[guildId].name} doctrine error: ${err?.message || err}` })
      return []
    }

    if (out.kind !== 'done') return []
    const actions = Array.isArray(out.value) ? out.value : out.value ? [out.value] : []
    const receipts = []
    for (const action of actions.slice(0, 5)) {
      const res = executeGuildAction(city, guildId, action)
      if (res.ok) {
        receipts.push(res)
      }
    }
    city.guilds[guildId].lastActions = receipts.map((r) => ({ role: r.role, summary: r.summary }))
    if (receipts.length) {
      city.guilds[guildId].recentHighlights.unshift(`D${city.day} ${city.shiftName}: ${receipts[0].summary}`)
      if (city.guilds[guildId].recentHighlights.length > 8) city.guilds[guildId].recentHighlights.length = 8
    }
    return receipts
  }

  /** Publish a fresh City Gazette edition for the new day using Tinker Fast (or deterministic fallback). */
  async function publishDailyGazette() {
    const ranked = recomputeStandingLeader(city)
    const leaderName = city.guilds[ranked[0]].name
    const highlights = city.activityLog.slice(0, 6).map((l) => l.text)
    const districtSummaries = DISTRICT_IDS.map((id) => {
      const d = city.districts[id]
      return `${d.name}: aether=${d.market.aether.buy}cr, clockwork=${d.market.clockwork.sell}cr, unrest=${d.unrest}%${d.strike ? ' (STRIKE)' : ''}`
    })

    const raw = await scheduler.run(
      'gazette',
      {
        day: city.day,
        leaderName,
        activeDecree: `${city.council.decreeTitle} (tariff ${Math.round(city.council.tariffRate * 100)}%, ban=${city.council.contrabandBan})`,
        highlights,
        districtSummaries,
      },
      { tier: 'fast', priority: STORY },
    )

    const validKinds = new Set([
      'aether_surge',
      'brass_shortage',
      'foundry_unrest',
      'watchman_sweep',
      'skyrail_boom',
      'tariff_hike',
      'alchemical_craze',
      'grand_exposition',
    ])
    const edition = {
      headline: String(raw?.headline || 'CLOCKWORK METROPOLIS STIRS AT DAWN').toUpperCase().slice(0, 88),
      subline: String(raw?.subline || 'Sky-rail freight shifts across the six districts as guilds vie for Civic Standing.').slice(0, 180),
      rumor: String(raw?.rumor || 'Underworks lanterns flicker with rumors of fresh aether shipments.').slice(0, 150),
      eventKind: validKinds.has(raw?.eventKind) ? raw.eventKind : 'skyrail_boom',
      focusDistrict: DISTRICT_IDS.includes(raw?.focusDistrict) ? raw.focusDistrict : 'exchange',
      spotlightGuild: GUILD_IDS.includes(raw?.spotlightGuild) ? raw.spotlightGuild : ranked[0],
      source: raw?.source || 'tinker',
    }
    applyGazetteEvent(city, edition)
    telemetry.emit('gazette', edition)
    return edition
  }

  function synthesizeRegimeDoctrine(guildId, prevCode, reason, context = {}) {
    const guild = city.guilds[guildId]
    const low = String(reason || '').toLowerCase()
    const stamp = `// Live Quant Rewrite D${city.day} ${city.shiftName} [${reason}] — ${guild.short}`
    const lines = [stamp]

    if (low.includes('strike')) {
      const struckId = context.districtId || 'foundry'
      lines.push(`// Strike-response & alternative DAG routing`)
      lines.push(`const struck = ctx.districts.find((d) => d.strike || d.unrest >= 60);`)
      lines.push(`if (struck && ctx.budget() >= ctx.guardCost) ctx.hireGuard(struck.id, 1);`)
      lines.push(`const safeDag = ctx.factory.dagMargins().find((m) => !m.strikeBlocked && m.canAffordBuild && m.bestDistrictId !== '${struckId}');`)
      lines.push(`if (safeDag && ctx.me.workshopCount < 5) ctx.buildWorkshop(safeDag.bestDistrictId, safeDag.kind);`)
    } else if (low.includes('ban') || low.includes('contraband')) {
      lines.push(`// Contraband Ban Pivot — lobby lift_ban & shift to legal order-book spreads`)
      lines.push(`const bill = ctx.council.billForecast();`)
      lines.push(`if ((ctx.council.contrabandBan || bill.proposedContrabandBan) && bill.swayableWithBudget) {`)
      lines.push(`  ctx.lobbyCouncil('lift_ban', bill.minLobbySpendToSwing);`)
      lines.push(`}`)
      lines.push(`const legalArb = ctx.market.arbitrageRoutes().find((r) => r.mode !== 'smuggle' && r.profitPerCrown > 0.08);`)
      lines.push(`if (legalArb && ctx.budget() >= legalArb.buyPrice * 2 + 45) {`)
      lines.push(`  const bk = ctx.market.orderBook(legalArb.fromDistrict, legalArb.resource);`)
      lines.push(`  ctx.market.placeLimitOrder(legalArb.fromDistrict, legalArb.resource, 'buy', 2, Math.max(5, Math.min(bk.bestAsk, Math.round(bk.vwap6))));`)
      lines.push(`}`)
    } else if (low.includes('arb') || low.includes('spread')) {
      lines.push(`// High-Frequency Arbitrage & VWAP Limit-Book Capture`)
      lines.push(`const topArb = ctx.market.arbitrageRoutes().find((r) => r.mode !== 'smuggle') || ctx.market.arbitrageRoutes()[0];`)
      lines.push(`if (topArb && ctx.budget() >= topArb.buyPrice * 2 + 40) {`)
      lines.push(`  const bk = ctx.market.orderBook(topArb.fromDistrict, topArb.resource);`)
      lines.push(`  if (bk.bestAsk <= bk.vwap6) ctx.buy(topArb.fromDistrict, topArb.resource, 2);`)
      lines.push(`  else ctx.market.placeLimitOrder(topArb.fromDistrict, topArb.resource, 'buy', 2, Math.max(5, Math.floor(bk.vwap6)));`)
      lines.push(`}`)
    } else if (low.includes('squeeze') || low.includes('future')) {
      lines.push(`// Short-Squeeze Defense & Exchange Futures Hedging`)
      lines.push(`const exposedShort = ctx.market.futures().find((f) => !f.isMine && !f.coveredByInventory && f.daysLeft <= 2);`)
      lines.push(`if (exposedShort && ctx.budget() >= 110) {`)
      lines.push(`  const ask = ctx.price('exchange', exposedShort.resource, 'buy');`)
      lines.push(`  if (ask > 0 && ctx.budget() >= ask * 2 + 55) ctx.buy('exchange', exposedShort.resource, 2);`)
      lines.push(`}`)
      lines.push(`if (ctx.me.inventory.clockwork >= 2 && ctx.day < ctx.maxDays && ctx.budget() >= 75 && ctx.market.futures().filter((f) => f.isMine).length < 2) {`)
      lines.push(`  const spot = ctx.price('exchange', 'clockwork', 'buy') || 34;`)
      lines.push(`  ctx.market.writeFuture('clockwork', 2, spot + 2, Math.min(ctx.maxDays, ctx.day + 2));`)
      lines.push(`}`)
    } else if (low.includes('rail') || low.includes('congest') || low.includes('storm')) {
      lines.push(`// Sky-Rail Supply Shock Response — Insure Corridor or Lobby Subsidy`)
      lines.push(`const badCorridor = ctx.market.railStatus().find((c) => c.status === 'congested' && !c.insured);`)
      lines.push(`if (badCorridor && ctx.budget() >= ctx.railInsuranceCost + 40) {`)
      lines.push(`  ctx.market.insureCorridor(badCorridor.from, badCorridor.to);`)
      lines.push(`} else if (ctx.market.railStatus().filter((c) => c.status === 'congested').length >= 2 && ctx.budget() >= 65) {`)
      lines.push(`  ctx.lobbyCouncil('skyrail_subsidy', 55);`)
      lines.push(`}`)
    } else if (low.includes('whistleblow') || low.includes('crackdown')) {
      lines.push(`// Whistleblower Audit Counterplay & Heat Cooling`)
      lines.push(`const hotRival = ctx.rivals.find((r) => r.heat >= 25);`)
      lines.push(`if (hotRival && ctx.budget() >= ctx.whistleblowCost + 45) ctx.council.whistleblow(hotRival.id);`)
      lines.push(`if (ctx.me.heat >= 28 && ctx.budget() >= 65) ctx.lobbyCouncil('bribe_council', 55);`)
    } else if (low.includes('bank') || low.includes('credit') || low.includes('crunch') || low.includes('rate')) {
      lines.push(`// Central Bank Aether-Reserve Rate Shift — Stat-Arb Backtest Bands & Margin Leverage Rebalance`)
      lines.push(`const bt = ctx.market.backtestSpread('clockwork');`)
      lines.push(`if (ctx.centralBank.marginRate <= 0.20 && ctx.me.inventory.clockwork >= 2 && ctx.day < ctx.maxDays && ctx.budget() >= 65) {`)
      lines.push(`  ctx.market.writeFuture('clockwork', 2, bt.optimalSellBand, Math.min(ctx.maxDays, ctx.day + 2));`)
      lines.push(`} else if (ctx.me.inventory.clockwork >= 2) {`)
      lines.push(`  ctx.market.placeLimitOrder('exchange', 'clockwork', 'sell', 2, bt.optimalSellBand);`)
      lines.push(`}`)
      lines.push(`const aetBt = ctx.market.backtestSpread('aether', 'underworks');`)
      lines.push(`if (ctx.budget() >= aetBt.optimalBuyBand * 2 + 45) {`)
      lines.push(`  ctx.market.placeLimitOrder('underworks', 'aether', 'buy', 2, aetBt.optimalBuyBand);`)
      lines.push(`}`)
    } else if (low.includes('takeover') || low.includes('hostile') || low.includes('raid')) {
      lines.push(`// Hostile Takeover Defense (Monopoly Freeze) & Counter-Buyout Opportunism`)
      lines.push(`if (!ctx.council.monopolyFreezeActive && ctx.budget() >= 65) {`)
      lines.push(`  ctx.lobbyCouncil('monopoly_freeze', 55);`)
      lines.push(`}`)
      lines.push(`const raid = ctx.factory.takeoverTargets().find((t) => t.vulnerable && ctx.budget() >= t.baseValuation + t.recommendedPremium + 40);`)
      lines.push(`if (raid && !ctx.council.monopolyFreezeActive) ctx.factory.hostileBid(raid.rivalId, raid.districtId, raid.recommendedPremium);`)
    } else if (low.includes('corner') || low.includes('clockwork')) {
      lines.push(`// Counter-Corner Manufacturing DAG & Clockwork Liquidity Defense`)
      lines.push(`const topDag = ctx.factory.dagMargins().find((m) => m.canAffordBuild && !m.strikeBlocked);`)
      lines.push(`if (topDag && ctx.me.workshopCount < 5) ctx.buildWorkshop(topDag.bestDistrictId, topDag.kind);`)
      lines.push(`const clkBook = ctx.market.orderBook('exchange', 'clockwork');`)
      lines.push(`if (ctx.me.inventory.clockwork >= 2) {`)
      lines.push(`  ctx.market.placeLimitOrder('spire', 'clockwork', 'sell', 2, Math.max(clkBook.bestBid, Math.round(clkBook.vwap6)));`)
      lines.push(`}`)
    } else {
      lines.push(`// Council Forecast Regulatory Capture & Dynamic DAG/Order-Book Rebalance`)
      lines.push(`const bill = ctx.council.billForecast();`)
      lines.push(`if ((ctx.council.tariffRate >= 0.20 || (bill.likelyToPass && bill.proposedTariffRate >= 0.20)) && bill.swayableWithBudget) {`)
      lines.push(`  ctx.lobbyCouncil(bill.recommendedProposal, bill.minLobbySpendToSwing);`)
      lines.push(`}`)
      lines.push(`const topDag = ctx.factory.dagMargins().find((m) => m.canAffordBuild && !m.strikeBlocked);`)
      lines.push(`if (topDag && ctx.me.workshopCount < 5) ctx.buildWorkshop(topDag.bestDistrictId, topDag.kind);`)
    }

    // Cashflow, inventory liquidation, and Tinker strategic fork safeguard
    lines.push(`if (ctx.budget() < 75) {`)
    lines.push(`  for (const r of ['clockwork', 'elixirs', 'brass', 'aether', 'influence'] as const) {`)
    lines.push(`    if (ctx.me.inventory[r] >= 1) { ctx.sell(ctx.bestSellDistrict(r).districtId, r, Math.min(2, ctx.me.inventory[r])); break; }`)
    lines.push(`  }`)
    lines.push(`} else if (ctx.orders().length < 2) {`)
    lines.push(`  const bestDag = ctx.factory.dagMargins()[0];`)
    lines.push(`  const topArb = ctx.market.arbitrageRoutes()[0];`)
    lines.push(`  const mode = await ctx.delegate('broker', 'Quant allocation: express arbitrage, limit-book bid, or Civic Charter?', ['arb_trade', 'limit_bid', 'civic_charter'], {`)
    lines.push(`    roi: topArb ? topArb.profitPerCrown : 0,`)
    lines.push(`    dagMargin: bestDag ? bestDag.netMarginPerTick : 0,`)
    lines.push(`    crowns: ctx.budget(),`)
    lines.push(`  });`)
    lines.push(`  if (mode === 'civic_charter' && ctx.budget() >= 75) ctx.lobbyCouncil('civic_charter', 65);`)
    lines.push(`  else if (mode === 'limit_bid' && topArb && ctx.budget() >= topArb.buyPrice * 2 + 30) ctx.market.placeLimitOrder(topArb.fromDistrict, topArb.resource, 'buy', 2, Math.max(5, topArb.buyPrice - 1));`)
    lines.push(`  else if (ctx.me.inventory.clockwork >= 1) ctx.sell(ctx.bestSellDistrict('clockwork').districtId, 'clockwork', Math.min(2, ctx.me.inventory.clockwork));`)
    lines.push(`  else if (ctx.me.inventory.elixirs >= 1) ctx.sell(ctx.bestSellDistrict('elixirs').districtId, 'elixirs', Math.min(2, ctx.me.inventory.elixirs));`)
    lines.push(`  else if (ctx.me.inventory.aether >= 1) ctx.sell(ctx.bestSellDistrict('aether').districtId, 'aether', Math.min(2, ctx.me.inventory.aether));`)
    lines.push(`  else ctx.buy('underworks', 'aether', 2);`)
    lines.push(`}`)
    let candidate = lines.join('\n')
    if (candidate.trim() === String(prevCode || '').trim()) {
      candidate += `\n// Tick ${city.tick} calibration`
    }
    return candidate
  }

  function makeLiveCodingLoopForGuild(guildId) {
    return createLiveCodingLoop({
      agentId: guildId,
      store: stores[guildId],
      cooldownMs: isModelDisabled() ? 0 : 4500,
      telemetryBus: telemetry,
      knowledgeLedger,
      contract: GUILD_CONTRACT,
      async synthesize({ reason, currentCode, context }) {
        const guild = city.guilds[guildId]
        const topArb = computeArbitrageRoutes(city, guildId)[0]
        const topDag = computeFactoryDagMargins(city, guildId)[0]
        const bill = computeCouncilBillForecast(city, guildId)
        const congestedRails = computeRailStatus(city, guildId).filter((c) => c.status === 'congested').length
        const openFutures = computeFuturesViews(city, guildId).length
        const clkBt = computeSpreadBacktest(city, 'clockwork', 'exchange')
        const bankRatePct = Math.round(getBankMarginRate(city) * 100)
        const quantBrief = [
          `Trigger: ${reason}`,
          `Central Bank: ${bankRatePct}% (${city.centralBank?.regime || 'neutral'})`,
          `Backtest CLK: MR=${clkBt.meanReversionScore} Sharpe=${clkBt.sharpeProxy} Bands=[${clkBt.optimalBuyBand}-${clkBt.optimalSellBand}]`,
          topArb ? `Top Arb: ${topArb.fromDistrict}->${topArb.toDistrict} ${topArb.resource} ROI=${(topArb.profitPerCrown * 100).toFixed(1)}% mode=${topArb.mode}` : '',
          topDag ? `Top DAG: ${topDag.kind}@${topDag.bestDistrictId} +${topDag.netMarginPerTick}cr/tick` : '',
          `Futures: ${openFutures} open, Congested Rails: ${congestedRails}`,
          `Council Bill: ${bill.billTitle} (${bill.yesVotes}-${bill.noVotes}, swing=${bill.minLobbySpendToSwing}cr)`,
        ]
          .filter(Boolean)
          .join(' | ')

        emitCodingEvent({
          guildId,
          guildName: guild.name,
          color: guild.color,
          stage: 'coding',
          reason,
          note: quantBrief.slice(0, 140),
          version: stores[guildId].current().version,
        })

        const directive = `Live Market Shift (${reason}): ${quantBrief}. Rewrite ${guild.name}'s TypeScript doctrine using ctx.market.backtestSpread, ctx.market.orderBook, ctx.market.arbitrageRoutes, ctx.market.placeLimitOrder, ctx.market.writeFuture, ctx.market.futures, ctx.market.railStatus, ctx.market.insureCorridor, ctx.factory.dagMargins, ctx.factory.takeoverTargets, ctx.factory.hostileBid, ctx.centralBank, ctx.council.billForecast, ctx.council.proposeCartel, and ctx.council.whistleblow to capture edge and accelerate toward 1,000 Civic Standing.`
        const archTier = await getArchTier()
        if (archTier) {
          const token = archTier.telemetry?.begin('live-code')
          try {
            const repaired = await archTier.runtime.run(async () => {
              const draft = async (codeSoFar, problems) => {
                try {
                  const res = await mindFns.doctrine_forge(
                    guildProfile(guildId),
                    GUILD_CONTRACT,
                    directive,
                    codeSoFar,
                    guildId === 'meridian' ? [...standingOrders, directive].slice(-6) : [directive],
                    [quantBrief, ...guild.recentHighlights.slice(0, 3)],
                    problems,
                  )
                  return {
                    code: cleanDoctrineCode(res?.code ?? codeSoFar),
                    note: String(res?.note || `${guild.short} adapted for ${reason}`).trim().slice(0, 120),
                  }
                } catch (err) {
                  if (err?.reason === 'budget-exhausted') return { code: codeSoFar, note: `${guild.short} live rewrite` }
                  throw err
                }
              }
              const first = await draft(currentCode, [])
              return semanticRepair(first, {
                attempts: 2,
                identity: (v) => cleanDoctrineCode(v?.code),
                check: async (v) => {
                  const report = await verifyDoctrine(guildId, v?.code ?? '', { before: currentCode, requireChange: true })
                  return report.problems
                },
                fix: (v, problems) => draft(v?.code ?? currentCode, problems),
              })
            })
            archTier.telemetry?.end(token, { ok: Boolean(repaired.ok), kind: 'live-code', detail: { guildId, reason } })
            if (repaired.ok) {
              return {
                code: cleanDoctrineCode(repaired.value.code),
                note: repaired.value.note || `${guild.short} adapted (${reason})`,
                source: 'tinker-architect',
              }
            }
          } catch (err) {
            archTier.telemetry?.end(token, { ok: false, kind: 'live-code', error: err?.message || String(err) })
          }
        }

        const code = synthesizeRegimeDoctrine(guildId, currentCode, reason, context)
        return {
          code,
          note: `${guild.short} quant rewrite: ${reason.replace(/_/g, ' ')}`,
          source: archTier ? 'verified-fallback' : 'quant-synthesizer',
        }
      },
      async verify(code, { before }) {
        return verifyDoctrine(guildId, code, { before, requireChange: true })
      },
      onSwap(rev, draft) {
        const guild = city.guilds[guildId]
        guild.doctrineVersion = rev.version
        const addedLines = (rev.diff || []).filter((d) => d.kind === 'add').length
        const removedLines = (rev.diff || []).filter((d) => d.kind === 'del').length
        const results = Array.isArray(rev.rehearsal) ? rev.rehearsal : rev.rehearsal?.results || []
        const passed = results.filter((r) => r.ok).length
        emitCodingEvent({
          guildId,
          guildName: guild.name,
          color: guild.color,
          stage: 'swapped',
          reason: liveCodingLoops[guildId]?.status?.().lastReason || 'market_shift',
          version: rev.version,
          note: rev.note,
          source: draft?.source || rev.author,
          addedLines,
          removedLines,
          rehearsalPassed: passed,
          rehearsalTotal: results.length || 5,
          diffPreview: (rev.diff || []).filter((d) => d.kind !== 'same').slice(0, 8),
        })
        pushLog(city, {
          guildId,
          kind: 'doctrine',
          text: `${guild.name} hot-swapped live doctrine v${rev.version} (+${addedLines}/-${removedLines} lines): ${rev.note}`,
        })
      },
      onReject(rev, problems) {
        const guild = city.guilds[guildId]
        emitCodingEvent({
          guildId,
          guildName: guild.name,
          color: guild.color,
          stage: 'rejected',
          reason: liveCodingLoops[guildId]?.status?.().lastReason || 'market_shift',
          version: stores[guildId].current().version,
          note: rev.note,
          problems: (problems || []).slice(0, 3),
        })
      },
    })
  }

  let liveCodingLoops = Object.fromEntries(GUILD_IDS.map((id) => [id, makeLiveCodingLoopForGuild(id)]))

  async function triggerLiveCoding(guildId, reason, context = {}, { force = false } = {}) {
    const loop = liveCodingLoops[guildId]
    if (!loop) return { ok: false, error: `Unknown guild "${guildId}".` }
    return loop.trigger(reason, context, { force })
  }

  /** Autonomous rival Guild doctrine evolution via createLiveCodingLoop. */
  async function adaptRivalDoctrine(rivalId, reason) {
    if (!RIVAL_IDS.includes(rivalId)) return null
    const res = await liveCodingLoops[rivalId].trigger(reason || `Day ${city.day} market review`, { day: city.day }, { force: true })
    if (res?.ok && res.rev) {
      telemetry.emit('rival-adapted', { guildId: rivalId, version: res.rev.version, note: res.rev.note })
      return res.rev
    }
    return null
  }

  /** Detect live market microstructure / regulatory / strike regime shifts that warrant live guild code synthesis. */
  function detectLiveCodingTriggers(prev) {
    const triggers = []
    // 1. Council contraband ban enacted
    if (!prev.contrabandBan && city.council.contrabandBan) {
      triggers.push({ guildId: 'soot', reason: 'contraband_ban_passed', context: { tariffRate: city.council.tariffRate } })
      triggers.push({ guildId: 'meridian', reason: 'contraband_ban_passed', context: { tariffRate: city.council.tariffRate } })
    }
    // 2. District strike crash
    for (const id of DISTRICT_IDS) {
      if (!prev.strikes[id] && city.districts[id].strike) {
        for (const gId of GUILD_IDS) {
          if (city.workshops.some((w) => w.guildId === gId && w.districtId === id)) {
            triggers.push({ guildId: gId, reason: 'district_strike_crash', context: { districtId: id } })
          }
        }
      }
    }
    // 3. Arbitrage spread spike
    const topArb = computeArbitrageRoutes(city, 'meridian')[0]
    if (topArb && topArb.profitPerCrown >= 0.55 && prev.topArbRoi < 0.55) {
      triggers.push({ guildId: 'meridian', reason: 'arbitrage_spread_spike', context: { route: topArb } })
      triggers.push({ guildId: 'velvet', reason: 'arbitrage_spread_spike', context: { route: topArb } })
    }
    // 4. Rival corners clockwork
    for (const rId of RIVAL_IDS) {
      const clockStock = city.guilds[rId].inventory.clockwork
      const clockMills = city.workshops.filter((w) => w.guildId === rId && w.kind === 'clockwork_mill').length
      if ((clockStock >= 6 || clockMills >= 2) && prev.rivalClockwork[rId] < 6 && prev.rivalClockMills[rId] < 2) {
        triggers.push({ guildId: 'meridian', reason: 'rival_cornered_clockwork', context: { rivalId: rId, clockStock } })
      }
    }
    // 5. Tariff hike / imminent harmful bill
    if (prev.tariffRate < 0.22 && city.council.tariffRate >= 0.22) {
      triggers.push({ guildId: 'meridian', reason: 'tariff_spike_capture', context: { tariffRate: city.council.tariffRate } })
    }
    // 6. Short squeeze liquidation event
    if ((city.shortSqueezes || []).length > (prev.shortSqueezeCount || 0)) {
      const latestSqz = city.shortSqueezes[0]
      triggers.push({ guildId: 'meridian', reason: 'short_squeeze_alert', context: latestSqz })
      if (latestSqz?.writerGuildId && latestSqz.writerGuildId !== 'meridian') {
        triggers.push({ guildId: latestSqz.writerGuildId, reason: 'short_squeeze_alert', context: latestSqz })
      }
    }
    // 7. Sky-rail corridor disruption shock
    const congestedNow = computeRailStatus(city, 'meridian').filter((c) => c.status === 'congested').length
    if (congestedNow > (prev.congestedRails || 0)) {
      triggers.push({ guildId: 'meridian', reason: 'skyrail_disruption', context: { congestedNow } })
    }
    // 8. Grand Clockwork Bank Aether-Reserve Margin Rate shift
    const curBankRate = getBankMarginRate(city)
    if (prev.bankMarginRate !== undefined && curBankRate !== prev.bankMarginRate) {
      const bankReason = curBankRate > prev.bankMarginRate ? 'central_bank_tight_crunch' : 'central_bank_easy_credit'
      triggers.push({ guildId: 'meridian', reason: bankReason, context: { fromRate: prev.bankMarginRate, toRate: curBankRate } })
      triggers.push({ guildId: 'velvet', reason: bankReason, context: { fromRate: prev.bankMarginRate, toRate: curBankRate } })
    }
    // 9. Hostile Takeover Defense trigger
    if ((city.hostileTakeovers || []).length > (prev.takeoverCount || 0)) {
      const latestTo = city.hostileTakeovers[0]
      if (latestTo?.targetId) {
        triggers.push({ guildId: latestTo.targetId, reason: 'hostile_takeover_defense', context: latestTo })
      }
    }
    return triggers
  }

  /** Step the Living Metropolis by one shift (all 4 Guilds execute doctrines, then exact city economy advances). */
  async function stepShift() {
    if (city.winner) {
      return { ok: true, finished: true, winner: city.winner, winReason: city.winReason, state: getPublicState() }
    }

    const prevSnapshot = {
      contrabandBan: city.council.contrabandBan,
      tariffRate: city.council.tariffRate,
      bankMarginRate: getBankMarginRate(city),
      takeoverCount: (city.hostileTakeovers || []).length,
      strikes: Object.fromEntries(DISTRICT_IDS.map((id) => [id, city.districts[id].strike])),
      topArbRoi: computeArbitrageRoutes(city, 'meridian')[0]?.profitPerCrown || 0,
      shortSqueezeCount: (city.shortSqueezes || []).length,
      congestedRails: computeRailStatus(city, 'meridian').filter((c) => c.status === 'congested').length,
      rivalClockwork: Object.fromEntries(RIVAL_IDS.map((id) => [id, city.guilds[id].inventory.clockwork])),
      rivalClockMills: Object.fromEntries(
        RIVAL_IDS.map((id) => [id, city.workshops.filter((w) => w.guildId === id && w.kind === 'clockwork_mill').length]),
      ),
    }

    // Run all 4 Guild doctrines in Native V8
    for (const gId of GUILD_IDS) {
      await runGuildDoctrine(gId)
    }

    const { newDay, victory } = advanceCityShift(city)

    if (newDay && !victory.winner) {
      await publishDailyGazette()
      // Every 3 days, one rival guild evolves its codebase via createLiveCodingLoop
      if (city.day % 3 === 0) {
        const targetRival = RIVAL_IDS[(Math.floor(city.day / 3) - 1) % RIVAL_IDS.length]
        if (isModelDisabled()) {
          await adaptRivalDoctrine(targetRival, `day_${city.day}_quant_review`)
        } else {
          adaptRivalDoctrine(targetRival, `day_${city.day}_quant_review`).catch(() => {})
        }
      }
    }

    // Continuous autonomous live code-writing triggered by live market I/O shifts
    if (!victory.winner) {
      const liveTriggers = detectLiveCodingTriggers(prevSnapshot)
      // Cap to 2 autonomous triggers per shift to keep compute crisp
      for (const trig of liveTriggers.slice(0, 2)) {
        if (isModelDisabled()) {
          await liveCodingLoops[trig.guildId].trigger(trig.reason, trig.context)
        } else {
          liveCodingLoops[trig.guildId].trigger(trig.reason, trig.context).catch(() => {})
        }
      }
    }

    return { ok: true, newDay, victory, state: getPublicState() }
  }

  /**
   * Forge a new House Meridian TypeScript doctrine from a plain-English Standing Order.
   * Uses Tinker Architect + semanticRepair + verifyBehavior across 5+1 urban scenarios.
   */
  async function submitStandingOrder({ order, apply = true } = {}) {
    const clean = String(order || '').trim()
    if (!clean) return { ok: false, error: 'Please provide a plain-English Standing Order.' }

    const prevCode = stores.meridian.code()
    const nextOrders = [...standingOrders, clean].slice(-6)
    let candidateCode = null
    let note = `Enacted: ${clean.slice(0, 72)}`
    let lastReport = null
    let source = 'deterministic'

    const archTier = await getArchTier()
    if (archTier) {
      const token = archTier.telemetry?.begin('doctrine-forge')
      try {
        const repaired = await archTier.runtime.run(async () => {
          const draft = async (codeSoFar, problems) => {
            try {
              const res = await mindFns.doctrine_forge(
                guildProfile('meridian'),
                GUILD_CONTRACT,
                clean,
                codeSoFar,
                nextOrders,
                city.guilds.meridian.recentHighlights.slice(0, 5),
                problems,
              )
              return {
                code: cleanDoctrineCode(res?.code ?? codeSoFar),
                note: String(res?.note || note).trim().slice(0, 120),
              }
            } catch (err) {
              if (err?.reason === 'budget-exhausted') return { code: codeSoFar, note }
              throw err
            }
          }
          const first = await draft(prevCode, [])
          return semanticRepair(first, {
            attempts: 2,
            identity: (v) => cleanDoctrineCode(v?.code),
            check: async (v) => {
              const report = await verifyDoctrine('meridian', v?.code ?? '', {
                directive: clean,
                before: prevCode,
                requireChange: true,
              })
              lastReport = report
              return report.problems
            },
            fix: (v, problems) => draft(v?.code ?? prevCode, problems),
          })
        })
        if (repaired.ok) {
          candidateCode = cleanDoctrineCode(repaired.value.code)
          note = repaired.value.note || note
          source = 'tinker-architect'
        } else {
          stores.meridian.reject(cleanDoctrineCode(repaired.value?.code || prevCode), lastReport?.problems || ['Verification failed.'], {
            author: 'tinker-architect',
            note: `Rejected draft for: ${clean.slice(0, 50)}`,
            rehearsal: lastReport,
          })
        }
        archTier.telemetry?.end(token, { ok: Boolean(repaired.ok), kind: 'doctrine-forge', detail: { order: clean.slice(0, 48) } })
      } catch (err) {
        archTier.telemetry?.end(token, { ok: false, kind: 'doctrine-forge', error: err?.message || String(err) })
      }
    }

    if (!candidateCode) {
      candidateCode = synthesizeOfflineDoctrine(prevCode, clean)
      lastReport = await verifyDoctrine('meridian', candidateCode, {
        directive: clean,
        before: prevCode,
        requireChange: true,
      })
      source = archTier ? 'verified-fallback' : 'deterministic'
    }

    const diff = computeLineDiff(prevCode, candidateCode)
    if (!lastReport?.ok) {
      const rev = stores.meridian.reject(candidateCode, lastReport?.problems || ['Rehearsal check failed.'], {
        author: source,
        note,
        rehearsal: lastReport,
      })
      telemetry.emit('order-rejected', { order: clean, problems: lastReport?.problems || [] })
      return {
        ok: false,
        order: clean,
        code: candidateCode,
        note,
        diff,
        rehearsal: lastReport,
        revision: rev,
        source,
        state: getPublicState(),
      }
    }

    standingOrders = nextOrders
    if (apply) {
      const rev = stores.meridian.commit(candidateCode, { author: source, note, rehearsal: lastReport })
      city.guilds.meridian.doctrineVersion = rev.version
      pendingProposal = null
      telemetry.emit('order-enacted', { version: rev.version, order: clean, note, source })
      const addedLines = (rev.diff || []).filter((d) => d.kind === 'add').length
      const removedLines = (rev.diff || []).filter((d) => d.kind === 'del').length
      const results = lastReport?.results || []
      emitCodingEvent({
        guildId: 'meridian',
        guildName: city.guilds.meridian.name,
        color: city.guilds.meridian.color,
        stage: 'swapped',
        reason: 'standing_order',
        version: rev.version,
        note,
        source,
        addedLines,
        removedLines,
        rehearsalPassed: results.filter((r) => r.ok).length,
        rehearsalTotal: results.length || 6,
        diffPreview: (rev.diff || []).filter((d) => d.kind !== 'same').slice(0, 8),
      })
      pushLog(city, { guildId: 'meridian', kind: 'doctrine', text: `Syndicate Code Forge hot-swapped House Meridian v${rev.version}: ${note}` })
      return {
        ok: true,
        enacted: true,
        order: clean,
        code: candidateCode,
        note,
        diff,
        rehearsal: lastReport,
        revision: rev,
        source,
        state: getPublicState(),
      }
    } else {
      pendingProposal = { order: clean, code: candidateCode, note, diff, rehearsal: lastReport, source, at: Date.now() }
      telemetry.emit('order-previewed', { order: clean, note, source })
      return {
        ok: true,
        enacted: false,
        proposal: pendingProposal,
        diff,
        rehearsal: lastReport,
        source,
        state: getPublicState(),
      }
    }
  }

  /** Manual TypeScript doctrine update or enacting a previewed proposal via /api/code. */
  async function updateCode({ code = null, note = '', enactProposal = false } = {}) {
    const prevCode = stores.meridian.code()
    const targetCode = enactProposal && pendingProposal ? pendingProposal.code : cleanDoctrineCode(code ?? '')
    const targetNote = enactProposal && pendingProposal ? pendingProposal.note : String(note || 'Manual Syndicate Forge edit').trim()

    if (!targetCode) return { ok: false, error: 'No TypeScript doctrine code provided.' }
    const report = await verifyDoctrine('meridian', targetCode, { before: prevCode, requireChange: false })
    const diff = computeLineDiff(prevCode, targetCode)

    if (!report.ok) {
      const rev = stores.meridian.reject(targetCode, report.problems, { author: 'player', note: targetNote, rehearsal: report })
      return { ok: false, problems: report.problems, rehearsal: report, diff, revision: rev, state: getPublicState() }
    }

    const rev = stores.meridian.commit(targetCode, {
      author: enactProposal && pendingProposal ? pendingProposal.source : 'player',
      note: targetNote,
      rehearsal: report,
    })
    city.guilds.meridian.doctrineVersion = rev.version
    pendingProposal = null
    telemetry.emit('code-committed', { version: rev.version, note: rev.note })
    pushLog(city, { guildId: 'meridian', kind: 'doctrine', text: `House Meridian doctrine v${rev.version} verified & deployed: ${rev.note}` })
    return { ok: true, revision: rev, diff, rehearsal: report, state: getPublicState() }
  }

  function rollbackCode(version) {
    const rev = stores.meridian.rollback(version !== undefined && version !== null ? Number(version) : undefined)
    if (!rev) return { ok: false, error: 'No earlier accepted doctrine version to roll back to.' }
    city.guilds.meridian.doctrineVersion = rev.version
    pendingProposal = null
    telemetry.emit('code-rollback', { version: rev.version, note: rev.note })
    pushLog(city, { guildId: 'meridian', kind: 'doctrine', text: `House Meridian rolled back to doctrine v${rev.version} (${rev.note}).` })
    return { ok: true, revision: rev, state: getPublicState() }
  }

  /** Live Guildmaster Parley via mind/guildmaster.nl on Tinker Fast. */
  async function parleyWithGuild({ rivalId, message } = {}) {
    const id = String(rivalId || '')
    if (!RIVAL_IDS.includes(id)) return { ok: false, error: `Unknown rival guild "${id}". Choose ironwrights, velvet, or soot.` }
    const text = String(message || '').trim()
    if (!text) return { ok: false, error: 'Write a message to send to the Guildmaster.' }

    const player = city.guilds.meridian
    const rival = city.guilds[id]
    const dip = getDiplomacy(city, 'meridian', id)

    const context = {
      day: city.day,
      shift: city.shiftName,
      playerGuildName: player.name,
      playerStanding: Math.round(player.standing),
      playerCrowns: player.crowns,
      playerHeat: player.heat,
      playerWorkshops: city.workshops.filter((w) => w.guildId === 'meridian').length,
      rivalStanding: Math.round(rival.standing),
      rivalCrowns: rival.crowns,
      rivalHeat: rival.heat,
      rivalWorkshops: city.workshops.filter((w) => w.guildId === id).length,
      currentPact: dip.pact,
      relation: dip.relation,
      activeDecree: city.council.decreeTitle,
      tariffRate: city.council.tariffRate,
      contrabandBan: city.council.contrabandBan,
      recentEvents: city.activityLog.slice(0, 5).map((l) => l.text),
    }

    const raw = await scheduler.run(
      'parley',
      {
        rival: guildProfile(id),
        context,
        history: parleyHistory[id].slice(-6),
        message: text,
      },
      { tier: 'fast', priority: URGENT },
    )

    const validDecisions = new Set(['accept', 'counter', 'reject', 'hostile'])
    const validPacts = new Set(['keep', 'none', 'truce', 'cartel', 'rivalry'])
    const decision = validDecisions.has(raw?.decision) ? raw.decision : 'counter'
    const pactChange = validPacts.has(raw?.pactChange) ? raw.pactChange : 'keep'
    const relationDelta = clamp(Math.round(Number(raw?.relationDelta) || 0), -30, 30)
    let crownsTransfer = clamp(Math.round(Number(raw?.crownsTransfer) || 0), -80, 80)
    if (crownsTransfer < 0) crownsTransfer = -Math.min(player.crowns, Math.abs(crownsTransfer))
    if (crownsTransfer > 0) crownsTransfer = Math.min(rival.crowns, crownsTransfer)

    const resourceGift = RESOURCE_IDS.includes(raw?.resourceGift) ? raw.resourceGift : 'none'
    const resourceAmount = resourceGift === 'none' ? 0 : clamp(Math.round(Number(raw?.resourceAmount) || 0), 0, 8)

    player.crowns += crownsTransfer
    rival.crowns = Math.max(0, rival.crowns - crownsTransfer)
    if (resourceGift !== 'none' && resourceAmount > 0 && rival.inventory[resourceGift] >= resourceAmount) {
      rival.inventory[resourceGift] -= resourceAmount
      player.inventory[resourceGift] += resourceAmount
    }
    if (pactChange === 'cartel') player.standing += 15
    else if (pactChange === 'truce') player.standing += 8

    const reply = String(raw?.reply || `${rival.leader} nods slowly over the steam-lit ledger.`).trim()
    const summary = String(raw?.summary || `${rival.short}: ${decision}`).trim()

    setPact(city, 'meridian', id, pactChange, relationDelta, summary)
    parleyHistory[id].push(`You: ${text}`)
    parleyHistory[id].push(`${rival.leader}: ${reply}`)
    if (parleyHistory[id].length > 16) parleyHistory[id] = parleyHistory[id].slice(-16)

    const record = {
      at: Date.now(),
      day: city.day,
      rivalId: id,
      rivalName: rival.name,
      leader: rival.leader,
      message: text,
      reply,
      decision,
      pactChange,
      relationDelta,
      crownsTransfer,
      resourceGift,
      resourceAmount,
      summary,
      source: raw?.source || 'tinker',
    }
    telemetry.emit('parley', record)
    pushLog(city, { guildId: id, kind: 'parley', text: `PARLEY (${rival.short}): ${summary}` })
    pushFloatingEvent(city, {
      districtId: rival.homeDistrict,
      text: pactChange !== 'keep' ? `🤝 ${pactChange.toUpperCase()}` : `💬 Parley`,
      color: rival.color,
      guildId: id,
    })

    return { ok: true, outcome: record, state: getPublicState() }
  }

  function setPaused(value) {
    paused = value === undefined ? !paused : Boolean(value)
    return { ok: true, paused, speed }
  }

  function setSpeed(nextSpeed) {
    const allowed = [0.5, 1, 2, 4]
    const num = Number(nextSpeed)
    speed = allowed.includes(num) ? num : clamp(num || 1, 0.5, 4)
    return { ok: true, paused, speed }
  }

  function resetCity({ seed: nextSeed } = {}) {
    const s = nextSeed !== undefined ? Number(nextSeed) || Date.now() % 100000 : (city.seed + 17) % 99991
    city = createCity({ seed: s })
    paused = false
    standingOrders = []
    pendingProposal = null
    lastDecision = null
    recentDecisions.length = 0
    parleyHistory.ironwrights = []
    parleyHistory.velvet = []
    parleyHistory.soot = []
    for (const id of GUILD_IDS) {
      stores[id] = createCodebaseStore(SEED_DOCTRINES[id], {
        author: 'seed',
        note: `Initial ${GUILD_META[id].name} doctrine`,
      })
    }
    codingStream.length = 0
    liveCodingLoops = Object.fromEntries(GUILD_IDS.map((id) => [id, makeLiveCodingLoopForGuild(id)]))
    telemetry.clear()
    telemetry.emit('city-reset', { seed: s })
    return { ok: true, state: getPublicState() }
  }

  function getCodingStream() {
    const loops = Object.fromEntries(GUILD_IDS.map((id) => [id, liveCodingLoops[id].status()]))
    return {
      ok: true,
      tick: city.tick,
      day: city.day,
      shift: city.shiftName,
      loops,
      stream: codingStream.slice(0, 32),
      knowledge: knowledgeLedger.snapshot(16),
      activeLimitOrders: (city.limitOrders || []).slice(0, 24),
      recentFills: (city.recentFills || []).slice(0, 12),
      futures: computeFuturesViews(city, 'meridian'),
      recentSettlements: (city.recentSettlements || []).slice(0, 12),
      shortSqueezes: (city.shortSqueezes || []).slice(0, 8),
      centralBank: city.centralBank,
      backtests: computeAllBacktests(city, 'exchange'),
      takeoverTargets: computeTakeoverTargets(city, 'meridian'),
      hostileTakeovers: (city.hostileTakeovers || []).slice(0, 10),
      railCorridors: computeRailStatus(city, 'meridian'),
      tickerEvents: (city.tickerEvents || []).slice(0, 20),
      topArbitrage: computeArbitrageRoutes(city, 'meridian').slice(0, 6),
      topDagMargins: computeFactoryDagMargins(city, 'meridian'),
      billForecast: computeCouncilBillForecast(city, 'meridian'),
    }
  }

  function subscribeCodingStream(listener) {
    codingSubscribers.add(listener)
    return () => codingSubscribers.delete(listener)
  }

  function getPublicState() {
    const ranked = recomputeStandingLeader(city)
    const orderBooks = Object.fromEntries(
      DISTRICT_IDS.map((id) => [
        id,
        Object.fromEntries(RESOURCE_IDS.map((r) => [r, computeOrderBook(city, id, r)])),
      ]),
    )
    const arbitrageRoutes = computeArbitrageRoutes(city, 'meridian').slice(0, 8)
    const dagMargins = computeFactoryDagMargins(city, 'meridian')
    const billForecast = computeCouncilBillForecast(city, 'meridian')
    const codingLoops = Object.fromEntries(GUILD_IDS.map((id) => [id, liveCodingLoops[id].status()]))
    const codebases = Object.fromEntries(
      GUILD_IDS.map((id) => [
        id,
        {
          current: stores[id].current(),
          history: stores[id].history(10).map((r) => ({
            version: r.version,
            at: r.at,
            author: r.author,
            note: r.note,
            accepted: r.accepted,
            problems: r.problems,
            diff: r.diff,
            rehearsal: r.rehearsal
              ? {
                  ok: r.rehearsal.ok,
                  results: (r.rehearsal.results || []).map((x) => ({ label: x.label, ok: x.ok, problem: x.problem })),
                }
              : null,
          })),
        },
      ]),
    )

    return {
      paused,
      speed,
      seed: city.seed,
      tick: city.tick,
      day: city.day,
      maxDays: city.maxDays,
      shiftIndex: city.shiftIndex,
      shiftName: city.shiftName,
      victoryStanding: city.victoryStanding,
      winner: city.winner,
      winReason: city.winReason,
      rankings: ranked,
      skyRails: SKY_RAIL_EDGES,
      resources: RESOURCE_META,
      workshopSpecs: WORKSHOP_SPECS,
      districts: DISTRICT_IDS.map((id) => ({
        ...city.districts[id],
        workshops: city.workshops.filter((w) => w.districtId === id),
      })),
      guilds: GUILD_IDS.map((id) => {
        const g = city.guilds[id]
        const dip = id === 'meridian' ? null : getDiplomacy(city, 'meridian', id)
        return {
          ...g,
          standing: Math.round(g.standing),
          workshopCount: city.workshops.filter((w) => w.guildId === id).length,
          airshipCount: city.airships.filter((a) => a.guildId === id).length,
          pactWithPlayer: dip ? dip.pact : 'self',
          relationWithPlayer: dip ? dip.relation : 100,
          parleyLog: id === 'meridian' ? [] : parleyHistory[id].slice(-8),
        }
      }),
      workshops: city.workshops,
      airships: city.airships,
      limitOrders: city.limitOrders || [],
      recentFills: (city.recentFills || []).slice(0, 12),
      futures: computeFuturesViews(city, 'meridian'),
      recentSettlements: (city.recentSettlements || []).slice(0, 12),
      shortSqueezes: (city.shortSqueezes || []).slice(0, 8),
      centralBank: city.centralBank,
      backtests: computeAllBacktests(city, 'exchange'),
      backtestsByDistrict: Object.fromEntries(DISTRICT_IDS.map((id) => [id, computeAllBacktests(city, id)])),
      takeoverTargets: computeTakeoverTargets(city, 'meridian'),
      hostileTakeovers: (city.hostileTakeovers || []).slice(0, 10),
      cartelPacts: Object.values(city.cartelPacts || {}),
      railCorridors: computeRailStatus(city, 'meridian'),
      tickerEvents: (city.tickerEvents || []).slice(0, 24),
      orderBooks,
      arbitrageRoutes,
      dagMargins,
      billForecast,
      codingLoops,
      codingStream: codingStream.slice(0, 24),
      knowledge: knowledgeLedger.snapshot(16),
      trams: city.trams,
      council: city.council,
      gazettes: city.gazettes,
      floatingEvents: city.floatingEvents.slice(0, 14),
      activityLog: city.activityLog.slice(0, 40),
      standingOrders,
      pendingProposal,
      codebases,
      lastDecision,
      recentDecisions: recentDecisions.slice(0, 10),
      telemetry: {
        modelDisabled: isModelDisabled(),
        fast: fastTierInstance ? fastTierInstance.telemetry?.snapshot?.() : null,
        architect: archTierInstance ? archTierInstance.telemetry?.snapshot?.() : null,
        events: telemetry.recent(18),
      },
    }
  }

  async function health() {
    const tinker = isModelDisabled()
      ? { provider: 'disabled', ok: true, mode: 'off' }
      : await probeTinkerHealth()
    return {
      ok: true,
      game: 'aether-syndicate',
      title: 'Aether Syndicate: Living Clockwork Metropolis',
      port: Number(process.env.PORT) || 4181,
      day: city.day,
      shift: city.shiftName,
      paused,
      speed,
      modelDisabled: isModelDisabled(),
      tinker,
      tiers: {
        fast: fastTierInstance ? fastTierInstance.telemetry?.snapshot?.() : null,
        architect: archTierInstance ? archTierInstance.telemetry?.snapshot?.() : null,
      },
    }
  }

  async function close() {
    await scheduler.close()
  }

  async function runShowcase() {
    paused = false
    const mRes = await triggerLiveCoding('meridian', 'showcase_stat_arb_cartel', {}, { force: true })
    const rRes = await triggerLiveCoding('velvet', 'showcase_rival_counter', {}, { force: true })
    knowledgeLedger.record({
      key: `showcase:metropolis:day${city.day}`,
      category: 'market',
      rule: 'Exploit Underworks-to-Exchange aether spreads, hedge with clockwork futures, and bid on strike-distressed rival workshops.',
      evidence: `Day ${city.day} ${city.shiftName} Live Metropolis Showcase`,
      scoreDelta: 3,
      author: 'meridian',
      outcome: 'verified',
      tags: ['showcase', 'arbitrage'],
    })
    if (city.tick === 0) {
      await stepShift()
    }
    return {
      ok: true,
      meridianSwapped: Boolean(mRes?.ok),
      rivalSwapped: Boolean(rRes?.ok),
      state: getPublicState(),
    }
  }

  return {
    get city() {
      return city
    },
    stores,
    knowledgeLedger,
    get codingLoops() {
      return liveCodingLoops
    },
    verifyDoctrine,
    stepShift,
    submitStandingOrder,
    updateCode,
    rollbackCode,
    parleyWithGuild,
    adaptRivalDoctrine,
    triggerLiveCoding,
    runShowcase,
    getCodingStream,
    subscribeCodingStream,
    publishDailyGazette,
    setPaused,
    setSpeed,
    resetCity,
    getPublicState,
    health,
    close,
  }
}
