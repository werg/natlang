// Cognitive Engine Family #3: Oracle Exchange
// Exact LMSR Automated Market Maker, Correlated Hidden Latent Factors, Order-Flow Inference & Brier Calibration.
// Implements the unified Competitive Multi-Agent Self-Play Arena Contract.

import { hashString, makeRng } from '../core/contract.mjs'

export const FAMILY_ID = 'oracle-exchange'

export const FAMILY_META = {
  id: FAMILY_ID,
  title: 'Oracle Exchange',
  genre: 'Prediction Markets, LMSR Pricing & Order-Flow Inference',
  description:
    'Rival quantitative desks trade correlated binary event contracts on an exact Logarithmic Market Scoring Rule (LMSR) automated market maker. True event probabilities depend on hidden global latent factors, and each desk observes a different private noisy signal slice. Winners must fuse private Bayesian inference with public order-flow price signals, size bets with Kelly discipline, hedge drawdown risk, and submit calibrated probability forecasts.',
  mechanics: [
    'exact-lmsr-amm',
    'correlated-hidden-latent-factors',
    'private-signal-slices',
    'public-order-flow-inference',
    'mid-match-bayesian-resolutions',
    'sharpe-drawdown-risk-penalty',
    'proper-brier-calibration-scoring',
  ],
  roles: ['quant_analyst', 'signal_scout', 'risk_officer'],
  supportsGenericRegimes: false,
}

const FACTION_CATALOG = {
  kelly_syndicate: {
    id: 'kelly_syndicate',
    name: 'Kelly Syndicate',
    personality: 'Disciplined fractional-Kelly quants blending private Bayesian posteriors with market order flow.',
  },
  signal_foundry: {
    id: 'signal_foundry',
    name: 'Signal Foundry',
    personality: 'Information-hunting scouts buying private factor probes early to front-run correlated markets.',
  },
  delta_hedge: {
    id: 'delta_hedge',
    name: 'Delta Hedge Desk',
    personality: 'Volatility-averse arbitrageurs exploiting price discrepancies while tightly hedging drawdown.',
  },
  oracle_guild: {
    id: 'oracle_guild',
    name: 'Oracle Guild',
    personality: 'Calibration-focused forecasters combining cross-market Bayesian updates with clean risk limits.',
  },
}

function makeFactions(specs) {
  return specs.map(([id, style]) => ({
    ...FACTION_CATALOG[id],
    style,
  }))
}

const FACTOR_NAMES = ['Macro_Shock', 'Supply_Bottleneck', 'Tech_Breakthrough', 'Regulatory_Tilt']
const MARKET_TITLES = [
  'Central Rate Cut',
  'Freight Index Surge',
  'Fusion Grid Milestone',
  'Antitrust Ruling',
  'Chip Yield Breakout',
  'Energy Reserve Release',
]

export const WORLDS = [
  {
    id: 'orc-01-brentwood-pit',
    split: 'train',
    title: 'Brentwood Pit',
    story: 'Four correlated macro contracts trade on a liquid LMSR book driven by three hidden global factors. Each desk starts with only one noisy slice of the world.',
    objective: 'Aggregate private signals and rival order flow into risk-adjusted wealth and sharp Brier calibration.',
    maxTicks: 22,
    factorCount: 3,
    marketCount: 4,
    lmsrB: 22,
    signalNoise: 0.45,
    startingCash: 160,
    signalCost: 10,
    factions: makeFactions([
      ['kelly_syndicate', 'balanced'],
      ['signal_foundry', 'signal_hunter'],
      ['delta_hedge', 'risk_arb'],
    ]),
  },
  {
    id: 'orc-02-thin-liquidity',
    split: 'train',
    title: 'Thin Liquidity Floor',
    story: 'Low LMSR depth means large reckless orders suffer severe slippage and broadcast private information immediately to sharp observers.',
    objective: 'Size positions cleanly under steep LMSR market impact and read rival order flow.',
    maxTicks: 24,
    factorCount: 3,
    marketCount: 5,
    lmsrB: 15,
    signalNoise: 0.45,
    startingCash: 160,
    signalCost: 10,
    factions: makeFactions([
      ['delta_hedge', 'risk_arb'],
      ['kelly_syndicate', 'balanced'],
      ['signal_foundry', 'signal_hunter'],
      ['oracle_guild', 'balanced'],
    ]),
  },
  {
    id: 'orc-03-four-factor-storm',
    split: 'train',
    title: 'Four-Factor Storm',
    story: 'Six tightly coupled contracts depend on four orthogonal hidden factors. Two early contracts resolve mid-match, giving Bayesians a live update on the remaining book.',
    objective: 'Update latent factor beliefs after mid-match resolutions and capture mispriced late contracts.',
    maxTicks: 26,
    factorCount: 4,
    marketCount: 6,
    lmsrB: 26,
    signalNoise: 0.48,
    startingCash: 180,
    signalCost: 11,
    factions: makeFactions([
      ['kelly_syndicate', 'balanced'],
      ['signal_foundry', 'signal_hunter'],
      ['delta_hedge', 'risk_arb'],
      ['oracle_guild', 'balanced'],
    ]),
  },
  {
    id: 'orc-04-noisy-wire',
    split: 'train',
    title: 'Noisy Wire Exchange',
    story: 'Initial private signals are unusually noisy. Desks that over-bet raw single probes suffer heavy variance unless they buy confirmations or weight market prices.',
    objective: 'Combine multi-probe Bayesian shrinkage with rival price signals to control drawdown.',
    maxTicks: 24,
    factorCount: 3,
    marketCount: 5,
    lmsrB: 24,
    signalNoise: 0.72,
    startingCash: 170,
    signalCost: 9,
    factions: makeFactions([
      ['signal_foundry', 'signal_hunter'],
      ['kelly_syndicate', 'balanced'],
      ['delta_hedge', 'risk_arb'],
    ]),
  },
  {
    id: 'orc-05-deep-book-arb',
    split: 'train',
    title: 'Deep Book Arbitrage',
    story: 'Generous market depth rewards desks that assemble complete factor views quickly and deploy disciplined size before prices converge.',
    objective: 'Acquire missing factor signals rapidly and harvest positive-EV LMSR edges.',
    maxTicks: 24,
    factorCount: 4,
    marketCount: 5,
    lmsrB: 34,
    signalNoise: 0.42,
    startingCash: 190,
    signalCost: 10,
    factions: makeFactions([
      ['kelly_syndicate', 'balanced'],
      ['signal_foundry', 'signal_hunter'],
      ['oracle_guild', 'risk_arb'],
    ]),
  },
  {
    id: 'orc-06-expensive-intel',
    split: 'train',
    title: 'Expensive Intel Pit',
    story: 'Private probes are costly, forcing desks to infer rival signals from LMSR price movements instead of buying every factor outright.',
    objective: 'Extract maximum value from order-flow inference while conserving capital.',
    maxTicks: 24,
    factorCount: 3,
    marketCount: 5,
    lmsrB: 20,
    signalNoise: 0.45,
    startingCash: 145,
    signalCost: 16,
    factions: makeFactions([
      ['delta_hedge', 'risk_arb'],
      ['kelly_syndicate', 'balanced'],
      ['oracle_guild', 'signal_hunter'],
    ]),
  },
  {
    id: 'orc-07-correlated-cascade',
    split: 'train',
    title: 'Correlated Cascade',
    story: 'Six binary events share heavy cross-factor loadings so an unhedged directional bet risks catastrophic correlated drawdown.',
    objective: 'Balance correlated exposures via hedging and maintain high Sharpe-adjusted wealth.',
    maxTicks: 26,
    factorCount: 4,
    marketCount: 6,
    lmsrB: 24,
    signalNoise: 0.46,
    startingCash: 175,
    signalCost: 10,
    factions: makeFactions([
      ['delta_hedge', 'risk_arb'],
      ['kelly_syndicate', 'balanced'],
      ['signal_foundry', 'signal_hunter'],
      ['oracle_guild', 'balanced'],
    ]),
  },
  {
    id: 'orc-08-midnight-auction',
    split: 'train',
    title: 'Midnight Clearing',
    story: 'A tight 20-tick session with sharp price discovery and early midpoint resolution of two bellwether contracts.',
    objective: 'Re-price remaining contracts immediately after early resolution and lock calibrated forecasts.',
    maxTicks: 20,
    factorCount: 3,
    marketCount: 5,
    lmsrB: 20,
    signalNoise: 0.44,
    startingCash: 160,
    signalCost: 9,
    factions: makeFactions([
      ['kelly_syndicate', 'balanced'],
      ['signal_foundry', 'signal_hunter'],
      ['delta_hedge', 'risk_arb'],
    ]),
  },
  {
    id: 'orc-09-sovereign-book',
    split: 'train',
    title: 'Sovereign Oracle Book',
    story: 'Six high-stakes geopolitical contracts driven by four hidden factors with wide dispersion and four active trading desks.',
    objective: 'Out-trade and out-calibrate three competing desks across six correlated markets.',
    maxTicks: 28,
    factorCount: 4,
    marketCount: 6,
    lmsrB: 28,
    signalNoise: 0.5,
    startingCash: 185,
    signalCost: 11,
    factions: makeFactions([
      ['kelly_syndicate', 'balanced'],
      ['signal_foundry', 'signal_hunter'],
      ['delta_hedge', 'risk_arb'],
      ['oracle_guild', 'balanced'],
    ]),
  },
  {
    id: 'orc-10-panic-hedging',
    split: 'train',
    title: 'Panic Hedging Floor',
    story: 'High factor volatility and slim depth punish over-leveraged gamblers while rewarding careful Bayesian calibration and hedging.',
    objective: 'Avoid ruin penalties and compound steady positive-EV positions.',
    maxTicks: 24,
    factorCount: 3,
    marketCount: 5,
    lmsrB: 17,
    signalNoise: 0.52,
    startingCash: 155,
    signalCost: 10,
    factions: makeFactions([
      ['delta_hedge', 'risk_arb'],
      ['kelly_syndicate', 'balanced'],
      ['signal_foundry', 'signal_hunter'],
    ]),
  },
  {
    id: 'orc-11-amber-clearing',
    split: 'sanity',
    title: 'Amber Clearing',
    story: 'Clean four-market, three-factor exchange designed for exact verification of LMSR pricing, private signals, and Brier calibration.',
    objective: 'Achieve top risk-adjusted wealth and calibration across four correlated events.',
    maxTicks: 20,
    factorCount: 3,
    marketCount: 4,
    lmsrB: 22,
    signalNoise: 0.42,
    startingCash: 160,
    signalCost: 10,
    factions: makeFactions([
      ['kelly_syndicate', 'balanced'],
      ['signal_foundry', 'signal_hunter'],
      ['delta_hedge', 'risk_arb'],
    ]),
  },
  {
    id: 'orc-12-babel-exchange',
    split: 'holdout',
    title: 'Babel Exchange',
    story: 'An unseen six-market, four-factor exchange with steep signal noise and asymmetric liquidity across four desks.',
    objective: 'Combine Bayesian factor inference, order-flow reading, and risk discipline on held-out markets.',
    maxTicks: 26,
    factorCount: 4,
    marketCount: 6,
    lmsrB: 23,
    signalNoise: 0.54,
    startingCash: 175,
    signalCost: 11,
    factions: makeFactions([
      ['kelly_syndicate', 'balanced'],
      ['signal_foundry', 'signal_hunter'],
      ['delta_hedge', 'risk_arb'],
      ['oracle_guild', 'balanced'],
    ]),
  },
]

const CONTRACT_PAYOUT = 10

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v
}

function round4(v) {
  return Math.round(v * 10000) / 10000
}

function sigmoid(x) {
  if (x >= 0) {
    const z = Math.exp(-x)
    return 1 / (1 + z)
  }
  const z = Math.exp(x)
  return z / (1 + z)
}

function gaussian(rng) {
  let u1 = rng()
  let u2 = rng()
  if (u1 < 1e-9) u1 = 1e-9
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2)
}

/** Exact numerically-stable LMSR cost function scaled by contract payout. */
export function lmsrCost(qYes, qNo, b, payout = CONTRACT_PAYOUT) {
  const a = qYes / b
  const c = qNo / b
  const m = Math.max(a, c)
  return payout * b * (m + Math.log(Math.exp(a - m) + Math.exp(c - m)))
}

/** Exact marginal YES price in (0, 1) for LMSR AMM. */
export function lmsrPriceYes(qYes, qNo, b) {
  return sigmoid((qYes - qNo) / b)
}

/** Exact LMSR cost to buy `qty` shares of `side` ('YES' | 'NO'). */
export function lmsrBuyCost(qYes, qNo, b, side, qty, payout = CONTRACT_PAYOUT) {
  const before = lmsrCost(qYes, qNo, b, payout)
  const after = side === 'YES' ? lmsrCost(qYes + qty, qNo, b, payout) : lmsrCost(qYes, qNo + qty, b, payout)
  return after - before
}

/** Exact LMSR proceeds when selling/hedging `qty` shares back to the AMM (with small 2% bid-ask fee). */
export function lmsrSellProceeds(qYes, qNo, b, side, qty, payout = CONTRACT_PAYOUT) {
  const before = lmsrCost(qYes, qNo, b, payout)
  const after = side === 'YES' ? lmsrCost(qYes - qty, qNo, b, payout) : lmsrCost(qYes, qNo - qty, b, payout)
  return Math.max(0, (before - after) * 0.98)
}

function generateMarketWorld(worldSpec, rng) {
  const factors = []
  for (let k = 0; k < worldSpec.factorCount; k++) {
    // Draw strong latent factor values so true probabilities move meaningfully away from 0.5
    let z = gaussian(rng) * 1.25
    if (Math.abs(z) < 0.35) z = z >= 0 ? 0.55 : -0.55
    factors.push({
      id: `Z${k}`,
      name: FACTOR_NAMES[k] || `Factor_${k}`,
      trueValue: round4(clamp(z, -2.6, 2.6)),
    })
  }

  const midResolveTick = Math.max(6, Math.floor(worldSpec.maxTicks * 0.5))
  const markets = []
  for (let m = 0; m < worldSpec.marketCount; m++) {
    const loadings = {}
    let lin = round4((rng() - 0.5) * 0.3)
    const intercept = lin
    for (let k = 0; k < factors.length; k++) {
      // Every market loads heavily on 2 factors so correlations are strong & structured
      const primary = k === m % factors.length || k === (m + 1) % factors.length
      const w = primary ? round4((rng() < 0.65 ? 1 : -1) * (0.85 + rng() * 0.65)) : round4((rng() - 0.5) * 0.35)
      loadings[factors[k].id] = w
      lin += w * factors[k].trueValue
    }
    const trueProb = round4(clamp(sigmoid(lin), 0.06, 0.94))
    const trueOutcome = rng() < trueProb ? 1 : 0
    markets.push({
      id: `M${m}`,
      title: MARKET_TITLES[m] || `Event_${m}`,
      intercept,
      loadings,
      b: worldSpec.lmsrB,
      qYes: 0,
      qNo: 0,
      volume: 0,
      resolveTick: m < Math.max(1, Math.floor(worldSpec.marketCount / 3)) ? midResolveTick : worldSpec.maxTicks,
      resolved: false,
      outcome: null,
      trueProb,
      trueOutcome,
    })
  }

  return { factors, markets }
}

export function createWorld(worldSpec, seed = 1) {
  const numericSeed = (Number(seed) || 1) ^ hashString(worldSpec.id)
  const rng = makeRng(numericSeed)
  const { factors, markets } = generateMarketWorld(worldSpec, rng)

  const factions = {}
  const factionOrder = []
  worldSpec.factions.forEach((fSpec, idx) => {
    factionOrder.push(fSpec.id)
    // Give each faction a DIFFERENT initial noisy private signal slice!
    const primaryFactor = factors[idx % factors.length]
    const initObs = round4(primaryFactor.trueValue + gaussian(rng) * worldSpec.signalNoise)
    const positions = {}
    const forecasts = {}
    for (const m of markets) {
      positions[m.id] = { yes: 0, no: 0 }
      forecasts[m.id] = 0.5
    }
    factions[fSpec.id] = {
      id: fSpec.id,
      name: fSpec.name,
      personality: fSpec.personality,
      style: fSpec.style || 'balanced',
      cash: worldSpec.startingCash,
      startingCash: worldSpec.startingCash,
      peakEquity: worldSpec.startingCash,
      maxDrawdown: 0,
      overLeverageTicks: 0,
      positions,
      forecasts,
      privateSignals: [
        {
          tick: 0,
          factorId: primaryFactor.id,
          value: initObs,
          noiseStd: worldSpec.signalNoise,
        },
      ],
      mailbox: [],
      events: [],
      metrics: {
        tradesExecuted: 0,
        signalsBought: 0,
        hedgesExecuted: 0,
        forecastsSubmitted: 0,
        brierSum: 0,
        resolvedCount: 0,
        realizedPayouts: 0,
      },
    }
  })

  return {
    family: FAMILY_ID,
    worldId: worldSpec.id,
    title: worldSpec.title,
    objective: worldSpec.objective,
    tick: 0,
    maxTicks: worldSpec.maxTicks,
    signalNoise: worldSpec.signalNoise,
    signalCost: worldSpec.signalCost,
    rng,
    factors,
    markets,
    factions,
    factionOrder,
    orderFlow: [],
    publicEvents: [],
  }
}

function recordEvent(state, factionId, kind, text) {
  const ev = { tick: state.tick, kind, text }
  if (factionId) {
    const f = state.factions[factionId]
    if (f) {
      f.events.push(ev)
      if (f.events.length > 24) f.events.shift()
    }
  } else {
    state.publicEvents.push(ev)
    if (state.publicEvents.length > 24) state.publicEvents.shift()
  }
}

function computeEquity(state, f) {
  let eq = f.cash
  for (const m of state.markets) {
    if (m.resolved) continue
    const pos = f.positions[m.id]
    const pYes = lmsrPriceYes(m.qYes, m.qNo, m.b)
    eq += pos.yes * pYes * CONTRACT_PAYOUT + pos.no * (1 - pYes) * CONTRACT_PAYOUT
  }
  return eq
}

function computeFactionScore(state, factionId) {
  const f = state.factions[factionId]
  const equity = computeEquity(state, f)
  const pnl = equity - f.startingCash
  const brierBonus = f.metrics.brierSum * 28
  // Sharpe-like drawdown & over-leverage risk penalty
  const drawdownRatio = f.maxDrawdown / Math.max(1, f.startingCash)
  const drawdownPenalty = drawdownRatio > 0.2 ? (drawdownRatio - 0.2) * 140 : 0
  const leveragePenalty = f.overLeverageTicks * 2.5
  return Math.round(pnl * 1.4 + brierBonus - drawdownPenalty - leveragePenalty)
}

export function observeFaction(state, factionId) {
  const f = state.factions[factionId]
  if (!f) throw new Error(`Unknown factionId: ${factionId}`)

  const equity = round4(computeEquity(state, f))
  const units = [
    { id: `${factionId}_quant`, role: 'quant_analyst', status: 'active', trades: f.metrics.tradesExecuted },
    { id: `${factionId}_scout`, role: 'signal_scout', status: 'active', trades: f.metrics.signalsBought },
    { id: `${factionId}_risk`, role: 'risk_officer', status: 'active', trades: f.metrics.hedgesExecuted },
  ]

  // Public markets with exact live LMSR prices & known structural factor loadings (NEVER trueProb or trueOutcome!)
  const nodes = state.markets.map((m) => {
    const pYes = round4(lmsrPriceYes(m.qYes, m.qNo, m.b))
    const pos = f.positions[m.id]
    return {
      id: m.id,
      title: m.title,
      intercept: m.intercept,
      loadings: { ...m.loadings },
      lmsrB: m.b,
      priceYes: pYes,
      priceNo: round4(1 - pYes),
      volume: round4(m.volume),
      resolveTick: m.resolveTick,
      resolved: m.resolved,
      outcome: m.resolved ? m.outcome : -1,
      myYes: pos.yes,
      myNo: pos.no,
      myForecast: f.forecasts[m.id],
    }
  })

  const visibleEnemies = state.factionOrder
    .filter((id) => id !== factionId)
    .map((id) => {
      const rf = state.factions[id]
      return {
        id: rf.id,
        name: rf.name,
        tradesExecuted: rf.metrics.tradesExecuted,
        signalsBought: rf.metrics.signalsBought,
      }
    })

  return {
    tick: state.tick,
    maxTicks: state.maxTicks,
    personality: f.personality,
    objective: state.objective,
    resources: {
      cash: round4(f.cash),
      equity,
      maxDrawdown: round4(f.maxDrawdown),
      signalCost: state.signalCost,
      signalsHeld: f.privateSignals.length,
    },
    units,
    nodes,
    visibleEnemies,
    visibleAllies: [],
    mailbox: f.mailbox.slice(-12).map((m) => ({ ...m })),
    events: [...state.publicEvents.slice(-5), ...f.events.slice(-7)].slice(-10),
    score: computeFactionScore(state, factionId),
    extra: {
      factorIds: state.factors.map((fac) => fac.id),
      signalNoiseStd: state.signalNoise,
      contractPayout: CONTRACT_PAYOUT,
      privateSignals: f.privateSignals.map((s) => ({ ...s })),
      orderFlow: state.orderFlow.slice(-24).map((o) => ({ ...o })),
    },
  }
}

export function applyFactionActions(state, factionId, actions) {
  const f = state.factions[factionId]
  if (!f || !Array.isArray(actions)) return { applied: 0, rejected: actions?.length || 0, events: [], rejections: [] }

  let applied = 0
  let rejected = 0
  const events = []
  const rejections = []
  const reject = (reason) => {
    rejected++
    rejections.push(reason)
  }
  let actionsUsed = 0
  const maxActionsPerTick = 4

  for (const act of actions) {
    if (!act || typeof act !== 'object' || typeof act.type !== 'string') {
      reject('invalid_action: missing type')
      continue
    }
    const type = act.type

    if (type === 'message') {
      const target = String(act.target || act.to || '')
      const text = String(act.message || '').trim().slice(0, 260)
      if (!text || (!state.factions[target] && target !== 'all') || target === factionId) {
        reject('message: need non-empty text and rival factionId or "all"')
        continue
      }
      const recipients = target === 'all' ? state.factionOrder.filter((id) => id !== factionId) : [target]
      for (const rid of recipients) {
        state.factions[rid].mailbox.push({ from: factionId, text, tick: state.tick, kind: String(act.meta?.kind || 'market') })
        if (state.factions[rid].mailbox.length > 20) state.factions[rid].mailbox.shift()
      }
      applied++
      continue
    }

    if (actionsUsed >= maxActionsPerTick) {
      reject(`${type}: exceeded maxActionsPerTick (${maxActionsPerTick})`)
      continue
    }

    if (type === 'buy_yes' || type === 'buy_no') {
      const mid = String(act.target || '')
      const m = state.markets.find((x) => x.id === mid && !x.resolved)
      const qty = clamp(Math.round(Number(act.amount ?? 1)), 1, 8)
      if (!m || qty <= 0) {
        reject(`${type}: target must be an open marketId with amount >= 1`)
        continue
      }
      const side = type === 'buy_yes' ? 'YES' : 'NO'
      const priceBefore = round4(lmsrPriceYes(m.qYes, m.qNo, m.b))
      const cost = lmsrBuyCost(m.qYes, m.qNo, m.b, side, qty)
      if (f.cash < cost) {
        reject(`${type}: insufficient cash`)
        continue
      }
      f.cash = round4(f.cash - cost)
      if (side === 'YES') {
        m.qYes += qty
        f.positions[m.id].yes += qty
      } else {
        m.qNo += qty
        f.positions[m.id].no += qty
      }
      m.volume += qty
      const priceAfter = round4(lmsrPriceYes(m.qYes, m.qNo, m.b))
      state.orderFlow.push({
        tick: state.tick,
        marketId: m.id,
        side,
        qty,
        priceBefore,
        priceAfter,
      })
      if (state.orderFlow.length > 80) state.orderFlow.shift()
      f.metrics.tradesExecuted++
      actionsUsed++
      applied++
      continue
    }

    if (type === 'hedge_portfolio') {
      const mid = String(act.target || '')
      const m = state.markets.find((x) => x.id === mid && !x.resolved)
      const pos = m ? f.positions[m.id] : null
      if (!m || !pos) {
        reject('hedge_portfolio: target must be an open marketId')
        continue
      }
      const side = pos.yes >= pos.no ? 'YES' : 'NO'
      const held = side === 'YES' ? pos.yes : pos.no
      const qty = clamp(Math.round(Number(act.amount ?? Math.ceil(held / 2))), 1, held)
      if (held <= 0 || qty <= 0) {
        reject('hedge_portfolio: no held YES/NO shares on target market')
        continue
      }
      const priceBefore = round4(lmsrPriceYes(m.qYes, m.qNo, m.b))
      const proceeds = lmsrSellProceeds(m.qYes, m.qNo, m.b, side, qty)
      f.cash = round4(f.cash + proceeds)
      if (side === 'YES') {
        m.qYes -= qty
        pos.yes -= qty
      } else {
        m.qNo -= qty
        pos.no -= qty
      }
      m.volume += qty
      const priceAfter = round4(lmsrPriceYes(m.qYes, m.qNo, m.b))
      state.orderFlow.push({
        tick: state.tick,
        marketId: m.id,
        side: side === 'YES' ? 'SELL_YES' : 'SELL_NO',
        qty,
        priceBefore,
        priceAfter,
      })
      f.metrics.hedgesExecuted++
      actionsUsed++
      applied++
      continue
    }

    if (type === 'buy_signal') {
      const fid = String(act.target || '')
      const fac = state.factors.find((x) => x.id === fid)
      if (!fac) {
        reject('buy_signal: target must be a valid factorId')
        continue
      }
      if (f.cash < state.signalCost) {
        reject('buy_signal: insufficient cash for signalCost')
        continue
      }
      f.cash = round4(f.cash - state.signalCost)
      const obsVal = round4(fac.trueValue + gaussian(state.rng) * state.signalNoise)
      f.privateSignals.push({
        tick: state.tick,
        factorId: fac.id,
        value: obsVal,
        noiseStd: state.signalNoise,
      })
      f.metrics.signalsBought++
      recordEvent(state, factionId, 'signal', `Acquired private probe on ${fac.name}: ${obsVal}.`)
      actionsUsed++
      applied++
      continue
    }

    if (type === 'submit_forecast') {
      const mid = String(act.target || '')
      const m = state.markets.find((x) => x.id === mid && !x.resolved)
      const prob = clamp(Number(act.amount ?? 0.5), 0.05, 0.95)
      if (!m || !Number.isFinite(prob)) {
        reject('submit_forecast: target must be open marketId with probability amount')
        continue
      }
      f.forecasts[m.id] = round4(prob)
      f.metrics.forecastsSubmitted++
      actionsUsed++
      applied++
      continue
    }

    reject(`unknown_action:${type}`)
  }

  return { applied, rejected, events, rejections }
}

export function stepWorld(state) {
  const tickEvents = []
  state.tick += 1

  // Resolve any markets whose resolveTick === state.tick
  for (const m of state.markets) {
    if (!m.resolved && state.tick >= m.resolveTick) {
      m.resolved = true
      m.outcome = m.trueOutcome
      const msg = `MARKET RESOLVED: ${m.title} (${m.id}) settled ${m.outcome === 1 ? 'YES' : 'NO'} (final LMSR p=${round4(lmsrPriceYes(m.qYes, m.qNo, m.b))}).`
      tickEvents.push(msg)
      recordEvent(state, null, 'resolution', msg)

      for (const fid of state.factionOrder) {
        const f = state.factions[fid]
        const pos = f.positions[m.id]
        const payout = (m.outcome === 1 ? pos.yes : pos.no) * CONTRACT_PAYOUT
        f.cash = round4(f.cash + payout)
        f.metrics.realizedPayouts += payout
        // Score proper Brier calibration for this market
        const pHat = clamp(Number(f.forecasts[m.id] ?? 0.5), 0.05, 0.95)
        const brierScore = 1 - (pHat - m.outcome) ** 2
        f.metrics.brierSum = round4(f.metrics.brierSum + brierScore)
        f.metrics.resolvedCount++
      }
    }
  }

  // Update drawdown & over-leverage risk tracking per faction
  for (const fid of state.factionOrder) {
    const f = state.factions[fid]
    const eq = computeEquity(state, f)
    if (eq > f.peakEquity) f.peakEquity = eq
    const dd = Math.max(0, f.peakEquity - eq)
    if (dd > f.maxDrawdown) f.maxDrawdown = dd
    // Over-leverage check: spending >75% of startingCash into unhedged positions
    const openExposure = Math.max(0, eq - f.cash)
    if (openExposure > Math.max(40, eq * 0.72)) {
      f.overLeverageTicks++
    }
  }

  return { tickEvents, done: state.tick >= state.maxTicks }
}

export function scoreWorld(state) {
  const raw = state.factionOrder.map((fid) => {
    const f = state.factions[fid]
    const equity = round4(computeEquity(state, f))
    const avgBrier = f.metrics.resolvedCount > 0 ? round4(f.metrics.brierSum / f.metrics.resolvedCount) : 0
    return {
      factionId: fid,
      name: f.name,
      score: computeFactionScore(state, fid),
      metrics: {
        ...f.metrics,
        cash: round4(f.cash),
        equity,
        maxDrawdown: round4(f.maxDrawdown),
        overLeverageTicks: f.overLeverageTicks,
        avgBrier,
      },
    }
  })
  raw.sort(
    (a, b) =>
      b.score - a.score ||
      b.metrics.equity - a.metrics.equity ||
      b.metrics.avgBrier - a.metrics.avgBrier ||
      a.factionId.localeCompare(b.factionId),
  )
  const standings = raw.map((r, i) => ({ ...r, rank: i + 1 }))
  const winner = standings[0]
  const runner = standings[1]
  return {
    standings,
    winnerId: winner.factionId,
    summary: `${state.title}: ${winner.name} wins (${winner.score} pts, equity=${winner.metrics.equity}, brier=${winner.metrics.avgBrier}, dd=${winner.metrics.maxDrawdown}) over ${runner?.name ?? 'field'} (${runner?.score ?? 0} pts).`,
  }
}

// ============================================================================
// Baseline Doctrines (Bayesian Factor + Order-Flow Kelly Quant vs Naive Gambler)
// ============================================================================

const STRONG_DOCTRINE_TS = `
const actions: ActionProposal[] = [];
const markets = ctx.nodes || [];
const extra = ctx.extra || {};
const factorIds: string[] = (extra.factorIds || []) as string[];
const privSignals = extra.privateSignals || [];
const orderFlow = extra.orderFlow || [];
const noiseStd = Number(extra.signalNoiseStd || 0.45);
let cash = Number(ctx.resources.cash || 0);
const equity = Number(ctx.resources.equity || cash);
const signalCost = Number(ctx.resources.signalCost || 10);

// Persistent Gaussian Bayesian posterior over hidden latent factors Z_k ~ N(0, 1.25^2)
const priorVar = 1.5625;
const noiseVar = noiseStd * noiseStd;
const mu: Record<string, number> = {};
const postVar: Record<string, number> = {};
const signalCounts: Record<string, number> = {};
for (let i = 0; i < factorIds.length; i++) {
  const fid = factorIds[i];
  const obs = privSignals.filter((s: any) => s.factorId === fid);
  signalCounts[fid] = obs.length;
  if (obs.length === 0) {
    mu[fid] = 0;
    postVar[fid] = priorVar;
  } else {
    let sum = 0;
    for (let j = 0; j < obs.length; j++) sum += Number(obs[j].value || 0);
    const prec = 1 / priorVar + obs.length / noiseVar;
    postVar[fid] = 1 / prec;
    mu[fid] = (sum / noiseVar) / prec;
  }
}

// Mid-match Bayesian update from resolved markets!
for (let i = 0; i < markets.length; i++) {
  const m = markets[i];
  if (!m.resolved) continue;
  const y = Number(m.outcome);
  const loadings: Record<string, number> = (m.loadings || {}) as Record<string, number>;
  let lin = Number(m.intercept || 0);
  for (let k = 0; k < factorIds.length; k++) lin += Number(loadings[factorIds[k]] || 0) * mu[factorIds[k]];
  const p = 1 / (1 + Math.exp(-lin));
  const err = y - p;
  for (let k = 0; k < factorIds.length; k++) {
    const fk = factorIds[k];
    const beta = Number(loadings[fk] || 0);
    mu[fk] += postVar[fk] * beta * err * 0.45;
  }
}

// Compute blended posterior per open market: fuse private Bayesian model + LMSR order-flow price!
const openMarkets = markets.filter((m: any) => !m.resolved);
const marketEval: Array<{ m: any; pModel: number; pBlend: number; pMkt: number; edge: number }> = [];
for (let i = 0; i < openMarkets.length; i++) {
  const m = openMarkets[i];
  const loadings: Record<string, number> = (m.loadings || {}) as Record<string, number>;
  let lin = Number(m.intercept || 0);
  let uncVar = 0;
  for (let k = 0; k < factorIds.length; k++) {
    const fk = factorIds[k];
    const beta = Number(loadings[fk] || 0);
    lin += beta * mu[fk];
    uncVar += beta * beta * postVar[fk];
  }
  // Probit-approximation attenuation under posterior uncertainty
  const pModel = 1 / (1 + Math.exp(-lin / Math.sqrt(1 + 0.36 * uncVar)));
  const pMkt = Number(m.priceYes || 0.5);
  // Weight our private Bayesian model higher when we have more factor coverage, while incorporating rival order flow!
  const coveredFactors = factorIds.filter((fk) => signalCounts[fk] > 0).length;
  const infoWeight = Math.min(0.84, 0.48 + (coveredFactors / Math.max(1, factorIds.length)) * 0.36);
  const flowCount = orderFlow.filter((o: any) => o.marketId === m.id).length;
  const mktWeight = flowCount > 0 ? 1 - infoWeight : 0.15;
  const pBlend = (1 - mktWeight) * pModel + mktWeight * pMkt;
  marketEval.push({ m, pModel, pBlend, pMkt, edge: pBlend - pMkt });
}
marketEval.sort((a, b) => Math.abs(b.edge) - Math.abs(a.edge));

const uncovered = factorIds.filter((fk) => signalCounts[fk] === 0);
const maxEdge = marketEval.length ? Math.abs(marketEval[0].edge) : 0;
const exposureRatio = Math.max(0, equity - cash) / Math.max(1, equity);

const deskMode = await ctx.delegate(
  'quant_analyst',
  'Choose primary quantitative desk action',
  ['trade_edge', 'buy_factor_signal', 'calibrate_forecasts', 'hedge_risk'],
  {
    uncoveredFactors: uncovered.length,
    maxEdge: Math.round(maxEdge * 100),
    exposurePct: Math.round(exposureRatio * 100),
    cash: Math.round(cash),
    tick: ctx.tick,
  }
);

const secondRole = uncovered.length > 0 && cash >= signalCost + 35 ? 'signal_scout' : 'risk_officer';
const secondPick = await ctx.delegate(
  secondRole,
  secondRole === 'signal_scout' ? 'Should we buy a private factor probe now?' : 'Choose risk management posture',
  secondRole === 'signal_scout' ? ['buy_probe', 'rely_on_orderflow'] : ['hold_kelly', 'trim_exposure', 'aggressive_size'],
  {
    uncoveredFactors: uncovered.length,
    exposurePct: Math.round(exposureRatio * 100),
    maxDrawdown: Math.round(Number(ctx.resources.maxDrawdown || 0)),
    cash: Math.round(cash),
    signalCost,
    tick: ctx.tick,
  }
);
const scoutPick = secondRole === 'signal_scout' ? secondPick : 'rely_on_orderflow';
const riskMode = secondRole === 'risk_officer' ? secondPick : 'hold_kelly';

let used = 0;

// 1. Acquire missing latent factor signals early for massive cross-market information gain!
if (uncovered.length > 0 && cash >= signalCost + 35 && used < 4 && (scoutPick === 'buy_probe' || deskMode === 'buy_factor_signal')) {
  actions.push(ctx.act('buy_signal', { target: uncovered[0] }));
  cash -= signalCost;
  used++;
}

// 2. Submit calibrated probability forecasts on open markets (proper Brier scoring!)
for (let i = 0; i < marketEval.length && used < 4; i++) {
  const ev = marketEval[i];
  const prevF = Number(ev.m.myForecast || 0.5);
  if (Math.abs(ev.pBlend - prevF) >= 0.04 || ctx.tick >= ctx.maxTicks - 3) {
    actions.push(ctx.act('submit_forecast', { target: ev.m.id, amount: Math.round(ev.pBlend * 1000) / 1000 }));
    used++;
    if (used >= 2 && maxEdge >= 0.06) break;
  }
}

// 3. Risk officer trims exposure if approaching leverage limit
if ((riskMode === 'trim_exposure' || exposureRatio > 0.62) && used < 4) {
  const biggest = openMarkets
    .map((m: any) => ({ m, pos: Math.max(Number(m.myYes || 0), Number(m.myNo || 0)) }))
    .sort((a: any, b: any) => b.pos - a.pos)[0];
  if (biggest && biggest.pos >= 4) {
    actions.push(ctx.act('hedge_portfolio', { target: biggest.m.id, amount: Math.max(1, Math.floor(biggest.pos / 3)) }));
    used++;
  }
}

// 4. Fractional-Kelly trading on positive-EV mispriced markets
if (exposureRatio < 0.60 && used < 4) {
  for (let i = 0; i < marketEval.length && used < 4; i++) {
    const ev = marketEval[i];
    if (Math.abs(ev.edge) < 0.055) continue;
    const buyYes = ev.edge > 0;
    const price = buyYes ? ev.pMkt : 1 - ev.pMkt;
    const kellyFrac = Math.abs(ev.edge) / Math.max(0.15, 1 - price);
    const maxBudget = Math.min(cash * 0.22, equity * 0.16);
    const rawQty = Math.floor((kellyFrac * maxBudget) / Math.max(1.5, price * 10));
    const qty = Math.max(1, Math.min(riskMode === 'aggressive_size' ? 4 : 3, rawQty || 1));
    if (cash >= qty * price * 10 + 18) {
      actions.push(ctx.act(buyYes ? 'buy_yes' : 'buy_no', { target: ev.m.id, amount: qty }));
      cash -= qty * price * 10;
      used++;
    }
  }
}

return actions;
`

// Naive Uncalibrated Trader: ignores latent factor loadings, ignores order flow, over-bets max size blindly, ruins Sharpe!
const WEAK_DOCTRINE_TS = `
const actions: ActionProposal[] = [];
const openMarkets = (ctx.nodes || []).filter((m: any) => !m.resolved);
let cash = Number(ctx.resources.cash || 0);

const pick = await ctx.delegate(
  'quant_analyst',
  'What trade should we place?',
  ['yolo_yes', 'yolo_no', 'hold'],
  { tick: ctx.tick }
);

if (openMarkets.length > 0 && cash >= 45) {
  const m = openMarkets[ctx.tick % openMarkets.length];
  // Blindly slams max size (7-8 shares) paying huge LMSR market impact and triggering over-leverage drawdown penalties!
  const side = (pick === 'yolo_yes' || (ctx.tick % 2 === 0)) ? 'buy_yes' : 'buy_no';
  actions.push(ctx.act(side, { target: m.id, amount: 7 }));
  // Submits extreme uncalibrated 0.90/0.10 forecasts that get destroyed by Brier score!
  actions.push(ctx.act('submit_forecast', { target: m.id, amount: side === 'buy_yes' ? 0.92 : 0.08 }));
}
return actions;
`

const DIRECTIVES_BY_STYLE = {
  weak_baseline: {
    quant_analyst: 'Always yolo_yes or yolo_no with big bets without checking factor loadings or market prices.',
    signal_scout: 'Never bother buying signals.',
    risk_officer: 'Ignore drawdown and leverage limits.',
  },
  balanced: {
    quant_analyst:
      'When uncoveredFactors > 0 prioritize buy_factor_signal; when maxEdge >= 6 prioritize trade_edge; when exposurePct >= 62 prioritize hedge_risk.',
    signal_scout:
      'When uncoveredFactors > 0 prioritize buy_probe; when uncoveredFactors == 0 prioritize rely_on_orderflow.',
    risk_officer:
      'When exposurePct >= 62 prioritize trim_exposure; when exposurePct < 62 prioritize hold_kelly.',
  },
  signal_hunter: {
    quant_analyst:
      'When uncoveredFactors > 0 always prioritize buy_factor_signal first; when maxEdge >= 5 prioritize trade_edge and calibrate_forecasts.',
    signal_scout:
      'When cash >= 50 always prioritize buy_probe to achieve full latent factor visibility early.',
    risk_officer:
      'When exposurePct >= 60 prioritize trim_exposure; otherwise prioritize hold_kelly.',
  },
  risk_arb: {
    quant_analyst:
      'When exposurePct >= 55 prioritize hedge_risk; when maxEdge >= 7 prioritize trade_edge; favor calibrate_forecasts.',
    signal_scout:
      'When uncoveredFactors >= 2 prioritize buy_probe; when uncoveredFactors < 2 prioritize rely_on_orderflow.',
    risk_officer:
      'When exposurePct >= 52 always prioritize trim_exposure to keep drawdown near zero; otherwise prioritize hold_kelly.',
  },
}

const STRATEGIES_BY_STYLE = {
  weak_baseline: '# Naive Over-Leveraged Gambler\nSlams huge blind bets into LMSR price impact with extreme uncalibrated forecasts.\n',
  balanced: '# Bayesian Order-Flow Quant\nMaintains Gaussian posteriors over hidden factors, fuses rival order flow, trades fractional Kelly, and calibrates Brier forecasts.\n',
  signal_hunter: '# Signal Foundry Scout\nBuys missing latent factor probes early to achieve full cross-market visibility before prices move.\n',
  risk_arb: '# Delta-Hedged Arbitrageur\nPreserves low drawdown via proactive hedging while harvesting order-flow and calibration edges.\n',
}

export function baselineCodebase(worldSpec, factionId, style = 'balanced') {
  const normalized = DIRECTIVES_BY_STYLE[style] ? style : 'balanced'
  return {
    doctrine: normalized === 'weak_baseline' ? WEAK_DOCTRINE_TS.trim() : STRONG_DOCTRINE_TS.trim(),
    directives: { ...DIRECTIVES_BY_STYLE[normalized] },
    strategy: STRATEGIES_BY_STYLE[normalized],
  }
}
