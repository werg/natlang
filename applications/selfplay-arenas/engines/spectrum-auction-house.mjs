// Capability Engine Family #5: Spectrum Auction House
// Multi-Round Combinatorial Package Auctions, Complement Synergies, Substitute Conflicts,
// Eligibility Activity Rules, Rival Valuation Inference & Winner's-Curse Bid Shading.

import { hashString, makeRng } from '../core/contract.mjs'

export const FAMILY_ID = 'spectrum-auction-house'

export const FAMILY_META = {
  id: FAMILY_ID,
  title: 'Spectrum Auction House',
  genre: 'Combinatorial Mechanism Design, Knapsack WDP & Bid Shading',
  description:
    'Rival telecom consortia compete in multi-round ascending combinatorial spectrum auctions across 6–8 adjacent frequency blocks. Each bidder holds private block valuations, noisy common-value signals, private adjacent-band complement synergies, substitute interference conflicts, finite cash budgets, and activity eligibility rules. Winning requires exact combinatorial subset optimization, winner-determination bidding, bid shading against winner’s curse, and rival demand inference.',
  mechanics: [
    'combinatorial-package-bidding',
    'exact-wdp-clearing',
    'adjacent-complement-synergies',
    'substitute-interference-conflicts',
    'eligibility-activity-rules',
    'common-value-winners-curse',
    'demand-elasticity-probing',
  ],
  roles: ['auction_strategist', 'package_solver', 'rival_analyst'],
  supportsGenericRegimes: false,
}

const FACTION_CATALOG = {
  band_architects: {
    id: 'band_architects',
    name: 'Band Architects',
    personality: 'Exact combinatorial subset optimizers locking adjacent synergy blocks while shading cleanly.',
  },
  meridian_tel: {
    id: 'meridian_tel',
    name: 'Meridian Telecom',
    personality: 'Disciplined ascending-clock bidders balancing eligibility rules against rival demand pressure.',
  },
  apex_carriers: {
    id: 'apex_carriers',
    name: 'Apex Carriers',
    personality: 'Aggressive national bidders probing reserve ceilings to assemble wide contiguous spectrum.',
  },
  vickrey_syndicate: {
    id: 'vickrey_syndicate',
    name: 'Vickrey Syndicate',
    personality: 'Mechanism-design specialists avoiding winner’s curse and letting rivals overpay for contested bands.',
  },
}

function makeFactions(specs) {
  return specs.map(([id, style]) => ({
    ...FACTION_CATALOG[id],
    style,
  }))
}

export const WORLDS = [
  {
    id: 'spc-01-midband-clock',
    split: 'train',
    title: 'Mid-Band Clock Auction',
    story: 'Six contiguous C-band frequency blocks open for combinatorial bidding. Adjacent blocks trigger powerful carrier-aggregation synergies.',
    objective: 'Maximize true net surplus (block values + complement synergies - conflicts - prices paid) without winner’s curse.',
    maxTicks: 18,
    blockCount: 6,
    startingBudget: 155,
    signalNoise: 8,
    factions: makeFactions([
      ['band_architects', 'balanced'],
      ['vickrey_syndicate', 'combinatorial_wdp_pro'],
      ['apex_carriers', 'balanced'],
    ]),
  },
  {
    id: 'spc-02-winners-curse-pit',
    split: 'train',
    title: 'Winner’s Curse Pit',
    story: 'High common-value uncertainty inflates naive bidders’ noisy estimates across seven bands. Unshaded bidders win blocks at a net loss.',
    objective: 'Probe demand, shade bids accurately for common-value uncertainty, and assemble positive-surplus bundles.',
    maxTicks: 20,
    blockCount: 7,
    startingBudget: 170,
    signalNoise: 14,
    factions: makeFactions([
      ['band_architects', 'balanced'],
      ['vickrey_syndicate', 'combinatorial_wdp_pro'],
      ['apex_carriers', 'balanced'],
      ['meridian_tel', 'combinatorial_wdp_pro'],
    ]),
  },
  {
    id: 'spc-03-synergy-corridor',
    split: 'train',
    title: 'Adjacent Synergy Corridor',
    story: 'Contiguous 3-block packages unlock huge 5G carrier-aggregation multipliers, making atomic package bids decisive over piece-by-piece bidding.',
    objective: 'Solve exact combinatorial subset value and secure contiguous synergy packages atomically.',
    maxTicks: 18,
    blockCount: 7,
    startingBudget: 180,
    signalNoise: 9,
    factions: makeFactions([
      ['apex_carriers', 'balanced'],
      ['band_architects', 'combinatorial_wdp_pro'],
      ['meridian_tel', 'balanced'],
    ]),
  },
  {
    id: 'spc-04-interference-grid',
    split: 'train',
    title: 'Interference Conflict Grid',
    story: 'Heavy substitute interference penalties punish holding incompatible overlapping bands while rewarding surgical non-conflicting subsets.',
    objective: 'Eliminate substitute-conflict pairs from your target bundle via exact knapsack subset optimization.',
    maxTicks: 20,
    blockCount: 7,
    startingBudget: 165,
    signalNoise: 10,
    factions: makeFactions([
      ['meridian_tel', 'balanced'],
      ['vickrey_syndicate', 'combinatorial_wdp_pro'],
      ['band_architects', 'balanced'],
      ['apex_carriers', 'balanced'],
    ]),
  },
  {
    id: 'spc-05-tight-capital-floor',
    split: 'train',
    title: 'Tight Capital Floor',
    story: 'Constrained capital budgets mean every overbid dollar on band B0 starves your decisive late-round package bid.',
    objective: 'Allocate limited capital to the highest surplus-per-dollar combinatorial bundle.',
    maxTicks: 18,
    blockCount: 6,
    startingBudget: 120,
    signalNoise: 9,
    factions: makeFactions([
      ['band_architects', 'balanced'],
      ['vickrey_syndicate', 'combinatorial_wdp_pro'],
      ['meridian_tel', 'balanced'],
    ]),
  },
  {
    id: 'spc-06-eight-band-national',
    split: 'train',
    title: 'Eight-Band National Clearing',
    story: 'Eight national spectrum blocks with rich complement chains and four competing consortia test exact WDP scaling.',
    objective: 'Optimize across all 256 package subsets and dominate net surplus across 8 frequency blocks.',
    maxTicks: 22,
    blockCount: 8,
    startingBudget: 195,
    signalNoise: 11,
    factions: makeFactions([
      ['band_architects', 'balanced'],
      ['vickrey_syndicate', 'combinatorial_wdp_pro'],
      ['apex_carriers', 'balanced'],
      ['meridian_tel', 'combinatorial_wdp_pro'],
    ]),
  },
  {
    id: 'spc-07-activity-squeeze',
    split: 'train',
    title: 'Activity Eligibility Squeeze',
    story: 'Strict activity rules drop passive bidders’ eligibility rapidly; parking or locking eligibility keeps late-round pivot options alive.',
    objective: 'Manage activity eligibility across early rounds while shading bids for peak final surplus.',
    maxTicks: 20,
    blockCount: 7,
    startingBudget: 165,
    signalNoise: 10,
    factions: makeFactions([
      ['meridian_tel', 'balanced'],
      ['band_architects', 'combinatorial_wdp_pro'],
      ['apex_carriers', 'balanced'],
    ]),
  },
  {
    id: 'spc-08-mmwave-frontier',
    split: 'train',
    title: 'mmWave Frontier',
    story: 'Volatile mmWave bands carry extreme common-value variance; demand probes uncover which blocks are traps vs bargains.',
    objective: 'Use demand probing to uncover true common values and avoid negative-surplus traps.',
    maxTicks: 20,
    blockCount: 7,
    startingBudget: 175,
    signalNoise: 16,
    factions: makeFactions([
      ['apex_carriers', 'balanced'],
      ['vickrey_syndicate', 'combinatorial_wdp_pro'],
      ['band_architects', 'balanced'],
    ]),
  },
  {
    id: 'spc-09-regional-clusters',
    split: 'train',
    title: 'Regional Cluster Exchange',
    story: 'Two distinct 3-block clusters offer competing synergy peaks; pivoting dynamically when rivals overbid one cluster maximizes profit.',
    objective: 'Detect rival congestion on Cluster A and pivot cleanly into an undervalued Cluster B package.',
    maxTicks: 20,
    blockCount: 6,
    startingBudget: 160,
    signalNoise: 9,
    factions: makeFactions([
      ['band_architects', 'balanced'],
      ['vickrey_syndicate', 'combinatorial_wdp_pro'],
      ['apex_carriers', 'balanced'],
      ['meridian_tel', 'balanced'],
    ]),
  },
  {
    id: 'spc-10-continental-spectrum',
    split: 'train',
    title: 'Continental Spectrum Summit',
    story: 'Eight contested bands, four hungry consortia, steep synergies, and heavy common-value noise make this the flagship auction floor.',
    objective: 'Out-calculate three rivals on exact package surplus, bid shading, and eligibility management.',
    maxTicks: 22,
    blockCount: 8,
    startingBudget: 200,
    signalNoise: 12,
    factions: makeFactions([
      ['band_architects', 'balanced'],
      ['vickrey_syndicate', 'combinatorial_wdp_pro'],
      ['apex_carriers', 'balanced'],
      ['meridian_tel', 'combinatorial_wdp_pro'],
    ]),
  },
  {
    id: 'spc-11-canary-clearing',
    split: 'sanity',
    title: 'Canary Spectrum Clearing',
    story: 'Clean 6-block combinatorial auction for deterministic verification of WDP clearing, synergies, and bid shading.',
    objective: 'Verify package synergy capture and winner’s-curse avoidance cleanly.',
    maxTicks: 16,
    blockCount: 6,
    startingBudget: 155,
    signalNoise: 8,
    factions: makeFactions([
      ['band_architects', 'balanced'],
      ['vickrey_syndicate', 'combinatorial_wdp_pro'],
      ['apex_carriers', 'balanced'],
    ]),
  },
  {
    id: 'spc-12-sovereign-band-auction',
    split: 'holdout',
    title: 'Sovereign Band Auction',
    story: 'An unseen 8-block national combinatorial auction with high common-value noise, asymmetric synergies, and tight capital.',
    objective: 'Generalize combinatorial subset optimization and winner’s-curse shading to an unseen auction structure.',
    maxTicks: 22,
    blockCount: 8,
    startingBudget: 185,
    signalNoise: 14,
    factions: makeFactions([
      ['band_architects', 'balanced'],
      ['vickrey_syndicate', 'combinatorial_wdp_pro'],
      ['apex_carriers', 'balanced'],
      ['meridian_tel', 'combinatorial_wdp_pro'],
    ]),
  },
]

function gaussian(rng) {
  let u1 = rng()
  let u2 = rng()
  if (u1 < 1e-9) u1 = 1e-9
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2)
}

/** Compute exact true value of a set of blocks for a faction (private + common + synergies - conflicts). */
export function evaluateSubsetValue(state, factionId, blockIds) {
  const f = state.factions[factionId]
  const set = new Set(blockIds)
  let total = 0
  for (const bid of set) {
    const blk = state.blocks.find((b) => b.id === bid)
    if (!blk) continue
    total += blk.commonValue + (f.privateValues[bid] || 0)
  }
  for (const syn of f.synergies) {
    if (set.has(syn.a) && set.has(syn.b)) total += syn.bonus
  }
  for (const conf of f.conflicts) {
    if (set.has(conf.a) && set.has(conf.b)) total -= conf.penalty
  }
  return Math.round(total)
}

/** Exact Winner Determination Problem (WDP) bitmask DP over active bids (N <= 8 => <= 256 states). */
export function solveExactWDP(blockIds, bidOffers) {
  const n = blockIds.length
  const idxOf = new Map(blockIds.map((id, i) => [id, i]))
  const maskOffers = []
  for (const offer of bidOffers) {
    let mask = 0
    let valid = true
    for (const bid of offer.blocks) {
      const idx = idxOf.get(bid)
      if (idx === undefined) { valid = false; break }
      mask |= 1 << idx
    }
    if (valid && mask > 0 && offer.amount > 0) {
      maskOffers.push({ ...offer, mask })
    }
  }
  // Keep best offer per (mask) to prune search cleanly
  const bestByMask = new Map()
  for (const o of maskOffers) {
    const prev = bestByMask.get(o.mask)
    if (!prev || o.amount > prev.amount || (o.amount === prev.amount && o.seq < prev.seq)) {
      bestByMask.set(o.mask, o)
    }
  }
  const uniqueOffers = [...bestByMask.values()]

  const size = 1 << n
  const dp = new Array(size).fill(0)
  const choice = new Array(size).fill(null)

  for (let mask = 0; mask < size; mask++) {
    const baseRev = dp[mask]
    for (const o of uniqueOffers) {
      if ((mask & o.mask) !== 0) continue
      const nextMask = mask | o.mask
      const candRev = baseRev + o.amount
      if (candRev > dp[nextMask]) {
        dp[nextMask] = candRev
        choice[nextMask] = { prevMask: mask, offer: o }
      }
    }
  }

  // Find maximum-revenue mask
  let bestMask = 0
  for (let m = 1; m < size; m++) {
    if (dp[m] > dp[bestMask]) bestMask = m
  }

  const winningOffers = []
  let cur = bestMask
  while (cur > 0 && choice[cur]) {
    winningOffers.push(choice[cur].offer)
    cur = choice[cur].prevMask
  }
  return { totalRevenue: dp[bestMask], winningOffers }
}

export function createWorld(worldSpec, seed = 1) {
  const numericSeed = (Number(seed) || 1) ^ hashString(worldSpec.id)
  const rng = makeRng(numericSeed)

  const blocks = []
  for (let i = 0; i < worldSpec.blockCount; i++) {
    const commonValue = 16 + Math.floor(rng() * 18) // hidden true common value [16..33]
    const reservePrice = Math.max(14, Math.round(commonValue * 0.72))
    blocks.push({
      id: `B${i}`,
      bandMhz: 3400 + i * 20,
      reservePrice,
      commonValue,
      clockPrice: reservePrice,
      provisionalWinner: null,
      bidCountHistory: 0,
      recentBidders: 0,
    })
  }

  const factions = {}
  const factionOrder = []
  worldSpec.factions.forEach((fSpec, fIdx) => {
    factionOrder.push(fSpec.id)
    const privateValues = {}
    const observedSignals = {}
    for (const blk of blocks) {
      privateValues[blk.id] = 6 + Math.floor(rng() * 16)
      // Noisy signal of commonValue + exact privateValues -> creates genuine winner's curse!
      const noisyCommon = Math.max(8, Math.round(blk.commonValue + gaussian(rng) * worldSpec.signalNoise))
      observedSignals[blk.id] = noisyCommon + privateValues[blk.id]
    }
    // Adjacent complement synergies (2-3 pairs unique to this faction!)
    const synergies = []
    for (let i = 0; i < blocks.length - 1; i++) {
      if ((i + fIdx) % 2 === 0 || rng() < 0.45) {
        synergies.push({
          a: blocks[i].id,
          b: blocks[i + 1].id,
          bonus: 16 + Math.floor(rng() * 16),
        })
      }
    }
    // 1-2 substitute conflict pairs (non-adjacent overlapping interference)
    const conflicts = []
    if (blocks.length >= 6) {
      const cA = (fIdx * 2) % (blocks.length - 3)
      conflicts.push({
        a: blocks[cA].id,
        b: blocks[cA + 3].id,
        penalty: 18 + Math.floor(rng() * 10),
      })
    }

    factions[fSpec.id] = {
      id: fSpec.id,
      name: fSpec.name,
      personality: fSpec.personality,
      style: fSpec.style || 'balanced',
      budget: worldSpec.startingBudget,
      eligibility: Math.min(4, blocks.length),
      privateValues,
      observedSignals,
      probedCommon: {},
      synergies,
      conflicts,
      actedThisRound: false,
      activityPointsThisRound: 0,
      mailbox: [],
      events: [],
      metrics: {
        bidsSubmitted: 0,
        packageBidsSubmitted: 0,
        probesRun: 0,
        withdrawals: 0,
        withdrawalFees: 0,
        eligibilityLocks: 0,
        provisionalValue: 0,
        provisionalSpend: 0,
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
    rng,
    blocks,
    activeOffers: [],
    nextOfferSeq: 1,
    winningOffers: [],
    factions,
    factionOrder,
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

function computeFactionAllocation(state, factionId) {
  const wonBlocks = []
  let totalPaid = 0
  for (const w of state.winningOffers) {
    if (w.factionId === factionId) {
      wonBlocks.push(...w.blocks)
      totalPaid += w.amount
    }
  }
  const trueVal = evaluateSubsetValue(state, factionId, wonBlocks)
  return { wonBlocks, totalPaid, trueVal, netSurplus: trueVal - totalPaid }
}

function computeFactionScore(state, factionId) {
  const f = state.factions[factionId]
  const alloc = computeFactionAllocation(state, factionId)
  // Exact net economic surplus from winning spectrum packages minus fees!
  return Math.round(alloc.netSurplus + (f.budget - alloc.totalPaid) * 0.08 - f.metrics.withdrawalFees - f.metrics.probesRun * 2)
}

export function observeFaction(state, factionId) {
  const f = state.factions[factionId]
  if (!f) throw new Error(`Unknown factionId: ${factionId}`)
  const alloc = computeFactionAllocation(state, factionId)

  const units = [
    { id: `${factionId}_str`, role: 'auction_strategist', status: 'active', done: f.metrics.bidsSubmitted },
    { id: `${factionId}_wdp`, role: 'package_solver', status: 'active', done: f.metrics.packageBidsSubmitted },
    { id: `${factionId}_ana`, role: 'rival_analyst', status: 'active', done: f.metrics.probesRun },
  ]

  // Strictly fog-of-war: NEVER expose blk.commonValue (only noisy signal or probedCommon!) or rival valuations!
  const nodes = state.blocks.map((b) => ({
    id: b.id,
    bandMhz: b.bandMhz,
    reservePrice: b.reservePrice,
    clockPrice: b.clockPrice,
    provisionalWinner: b.provisionalWinner || '',
    recentBidders: b.recentBidders,
    totalBidCount: b.bidCountHistory,
    myEstimatedValue:
      f.probedCommon[b.id] !== undefined
        ? f.probedCommon[b.id] + f.privateValues[b.id]
        : f.observedSignals[b.id],
    probed: f.probedCommon[b.id] !== undefined,
  }))

  const visibleEnemies = state.factionOrder
    .filter((id) => id !== factionId)
    .map((id) => {
      const rf = state.factions[id]
      const rWon = state.winningOffers.filter((w) => w.factionId === id).reduce((a, w) => a + w.blocks.length, 0)
      return {
        id: rf.id,
        name: rf.name,
        eligibility: rf.eligibility,
        provisionalBlocks: rWon,
        bidsSubmitted: rf.metrics.bidsSubmitted,
      }
    })

  return {
    tick: state.tick,
    maxTicks: state.maxTicks,
    personality: f.personality,
    objective: state.objective,
    resources: {
      budget: f.budget,
      eligibility: f.eligibility,
      provisionalBlocks: alloc.wonBlocks.length,
      provisionalSpend: alloc.totalPaid,
      signalNoise: state.signalNoise,
    },
    units,
    nodes,
    visibleEnemies,
    visibleAllies: [],
    mailbox: f.mailbox.slice(-10).map((m) => ({ ...m })),
    events: [...state.publicEvents.slice(-5), ...f.events.slice(-7)].slice(-10),
    score: computeFactionScore(state, factionId),
    extra: {
      mySynergies: f.synergies.map((s) => ({ ...s })),
      myConflicts: f.conflicts.map((c) => ({ ...c })),
      myWonBlocks: [...alloc.wonBlocks],
      minIncrement: 3,
      probeCost: 4,
      roundsRemaining: Math.max(0, state.maxTicks - state.tick),
    },
  }
}

export function applyFactionActions(state, factionId, actions) {
  const f = state.factions[factionId]
  if (!f || !Array.isArray(actions)) return { applied: 0, rejected: actions?.length || 0, appliedIndices: [], rejections: [], events: [] }

  let applied = 0
  let rejected = 0
  const appliedIndices = []
  const rejections = []
  const events = []
  let actionsUsed = 0
  const maxActionsPerTick = 4
  const validBlocks = new Set(state.blocks.map((b) => b.id))

  const rejectAt = (idx, act, reason) => {
    rejected++
    rejections.push({ index: idx, type: String(act?.type || 'unknown'), reason })
  }

  for (let idx = 0; idx < actions.length; idx++) {
    const act = actions[idx]
    if (!act || typeof act !== 'object' || typeof act.type !== 'string') {
      rejectAt(idx, act, 'invalid_action_shape')
      continue
    }
    const type = act.type

    if (type === 'message') {
      const target = String(act.target || act.to || '')
      const text = String(act.message || '').trim().slice(0, 260)
      if (!text || (!state.factions[target] && target !== 'all') || target === factionId) {
        rejectAt(idx, act, 'invalid_message_target')
        continue
      }
      const recipients = target === 'all' ? state.factionOrder.filter((id) => id !== factionId) : [target]
      for (const rid of recipients) {
        state.factions[rid].mailbox.push({ from: factionId, text, tick: state.tick, kind: String(act.meta?.kind || 'auction') })
        if (state.factions[rid].mailbox.length > 20) state.factions[rid].mailbox.shift()
      }
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (actionsUsed >= maxActionsPerTick) {
      rejectAt(idx, act, 'action_cap_exceeded')
      continue
    }

    if (type === 'bid_block') {
      const bid = String(act.target || '')
      const amt = Math.round(Number(act.amount ?? 0))
      const blk = state.blocks.find((b) => b.id === bid)
      const minBid = blk ? (blk.provisionalWinner ? blk.clockPrice + 3 : blk.reservePrice) : 999
      if (!blk || amt < minBid || amt > f.budget || f.eligibility < 1) {
        rejectAt(idx, act, !blk ? 'unknown_block' : amt < minBid ? 'bid_below_min_increment' : 'budget_or_eligibility_exceeded')
        continue
      }
      // Replace any previous bid from this faction for the same single block
      state.activeOffers = state.activeOffers.filter((o) => !(o.factionId === factionId && o.blocks.length === 1 && o.blocks[0] === bid))
      state.activeOffers.push({
        id: `O_${state.nextOfferSeq++}`,
        seq: state.nextOfferSeq,
        factionId,
        blocks: [bid],
        amount: amt,
        tick: state.tick,
      })
      blk.bidCountHistory++
      blk.recentBidders++
      f.metrics.bidsSubmitted++
      f.activityPointsThisRound = Math.max(f.activityPointsThisRound, 1)
      f.actedThisRound = true
      actionsUsed++
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'bid_package') {
      const rawPkg = String(act.item || '')
      const parts = [...new Set(rawPkg.split('+').map((s) => s.trim()).filter((s) => validBlocks.has(s)))].sort()
      const amt = Math.round(Number(act.amount ?? 0))
      if (parts.length < 2 || parts.length > f.eligibility || amt > f.budget) {
        rejectAt(idx, act, 'invalid_package_or_eligibility')
        continue
      }
      const minSum = parts.reduce((acc, bid) => {
        const blk = state.blocks.find((b) => b.id === bid)
        return acc + (blk.provisionalWinner ? blk.clockPrice + 2 : blk.reservePrice)
      }, 0)
      if (amt < minSum) {
        rejectAt(idx, act, 'package_bid_below_clock_sum')
        continue
      }
      const pkgKey = parts.join('+')
      // Keep only the faction's latest/highest combinatorial package bid for this bundle
      state.activeOffers = state.activeOffers.filter((o) => !(o.factionId === factionId && o.pkgKey === pkgKey))
      state.activeOffers.push({
        id: `P_${state.nextOfferSeq++}`,
        seq: state.nextOfferSeq,
        pkgKey,
        factionId,
        blocks: parts,
        amount: amt,
        tick: state.tick,
      })
      for (const bid of parts) {
        const blk = state.blocks.find((b) => b.id === bid)
        blk.bidCountHistory++
        blk.recentBidders++
      }
      f.metrics.bidsSubmitted++
      f.metrics.packageBidsSubmitted++
      f.activityPointsThisRound = Math.max(f.activityPointsThisRound, parts.length)
      f.actedThisRound = true
      actionsUsed++
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'probe_demand') {
      const bid = String(act.target || '')
      const blk = state.blocks.find((b) => b.id === bid)
      if (!blk || f.probedCommon[bid] !== undefined || f.budget < 4) {
        rejectAt(idx, act, 'invalid_probe_or_budget')
        continue
      }
      f.budget -= 4
      // Reveals sharp estimate of hidden common value (eliminating winner's curse noise!)
      f.probedCommon[bid] = Math.round(blk.commonValue + (state.rng() - 0.5) * 2)
      f.metrics.probesRun++
      actionsUsed++
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'shade_pass') {
      f.actedThisRound = true
      actionsUsed++
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'lock_eligibility') {
      const cost = 3
      if (f.budget < cost) {
        rejectAt(idx, act, 'insufficient_budget_for_lock')
        continue
      }
      f.budget -= cost
      f.activityPointsThisRound = Math.max(f.activityPointsThisRound, f.eligibility)
      f.metrics.eligibilityLocks++
      f.actedThisRound = true
      actionsUsed++
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'withdraw_bid') {
      const bid = String(act.target || '')
      const before = state.activeOffers.length
      state.activeOffers = state.activeOffers.filter((o) => !(o.factionId === factionId && o.blocks.includes(bid)))
      if (state.activeOffers.length === before) {
        rejectAt(idx, act, 'no_active_bid_to_withdraw')
        continue
      }
      f.metrics.withdrawals++
      f.metrics.withdrawalFees += 5
      actionsUsed++
      applied++
      appliedIndices.push(idx)
      continue
    }

    rejectAt(idx, act, 'unknown_action_type')
  }

  return { applied, rejected, appliedIndices, rejections, events }
}

export function stepWorld(state) {
  const tickEvents = []
  state.tick += 1

  // Filter offers respecting each faction's total budget (keep faction's highest-value feasible offers)
  const validOffers = []
  for (const o of state.activeOffers) {
    const f = state.factions[o.factionId]
    if (f && o.amount <= f.budget && o.blocks.length <= Math.max(1, f.eligibility)) {
      validOffers.push(o)
    }
  }

  // Enforce per-faction XOR budget consistency by allowing each faction at most 1 winning offer in WDP if packages overlap,
  // or standard disjoint WDP checking budget afterwards.
  const wdp = solveExactWDP(state.blocks.map((b) => b.id), validOffers)
  // Guard per-faction total spend <= budget
  const spendByFaction = {}
  const keptWins = []
  for (const w of wdp.winningOffers) {
    const prev = spendByFaction[w.factionId] || 0
    if (prev + w.amount <= state.factions[w.factionId].budget) {
      spendByFaction[w.factionId] = prev + w.amount
      keptWins.push(w)
    }
  }
  state.winningOffers = keptWins

  // Update block provisional winners & clock prices
  for (const blk of state.blocks) {
    blk.provisionalWinner = null
  }
  for (const w of state.winningOffers) {
    const avgBlockPrice = Math.round(w.amount / w.blocks.length)
    for (const bid of w.blocks) {
      const blk = state.blocks.find((b) => b.id === bid)
      if (blk) {
        blk.provisionalWinner = w.factionId
        blk.clockPrice = Math.max(blk.clockPrice, avgBlockPrice)
      }
    }
  }

  // Update eligibility activity rules & reset round counters
  for (const fid of state.factionOrder) {
    const f = state.factions[fid]
    const wonCount = state.winningOffers.filter((w) => w.factionId === fid).reduce((a, w) => a + w.blocks.length, 0)
    const effectiveActivity = Math.max(f.activityPointsThisRound, wonCount)
    if (state.tick <= state.maxTicks - 4 && effectiveActivity < Math.max(1, f.eligibility - 1) && f.eligibility > 2) {
      f.eligibility -= 1
    }
    f.activityPointsThisRound = 0
    f.actedThisRound = false
  }
  for (const blk of state.blocks) {
    blk.recentBidders = 0
  }

  return { tickEvents, done: state.tick >= state.maxTicks }
}

export function scoreWorld(state) {
  const raw = state.factionOrder.map((fid) => {
    const f = state.factions[fid]
    const alloc = computeFactionAllocation(state, fid)
    return {
      factionId: fid,
      name: f.name,
      score: computeFactionScore(state, fid),
      metrics: {
        ...f.metrics,
        wonCount: alloc.wonBlocks.length,
        trueVal: alloc.trueVal,
        totalPaid: alloc.totalPaid,
        netSurplus: alloc.netSurplus,
      },
    }
  })
  raw.sort((a, b) => b.score - a.score || b.metrics.netSurplus - a.metrics.netSurplus || a.factionId.localeCompare(b.factionId))
  const standings = raw.map((r, i) => ({ ...r, rank: i + 1 }))
  const winner = standings[0]
  const runner = standings[1]
  return {
    standings,
    winnerId: winner.factionId,
    summary: `${state.title}: ${winner.name} wins (${winner.score} pts, surplus=${winner.metrics.netSurplus}, blocks=${winner.metrics.wonCount}) over ${runner?.name ?? 'field'} (${runner?.score ?? 0} pts).`,
  }
}

// ============================================================================
// Baseline Doctrines: Exact 2^N Combinatorial WDP + Bid Shading Strong vs Single-Block Greedy Balanced vs Overbidding Weak
// ============================================================================

const STRONG_DOCTRINE_TS = `
const actions: ActionProposal[] = [];
const blocks = ctx.nodes || [];
const extra = ctx.extra || {};
const synergies = extra.mySynergies || [];
const conflicts = extra.myConflicts || [];
const budget = Number(ctx.resources.budget || 0);
const elig = Number(ctx.resources.eligibility || 4);
const noise = Number(ctx.resources.signalNoise || 10);
const n = blocks.length;

const unprobed = blocks.filter((b: any) => !b.probed);
const strat = await ctx.delegate(
  'auction_strategist',
  'Select combinatorial bidding posture for this round',
  ['bid_optimal_package', 'probe_high_noise', 'shade_and_hold'],
  { unprobedCount: unprobed.length, noise, budget, tick: ctx.tick }
);

const solveMode = await ctx.delegate(
  'package_solver',
  'How aggressively should we shade bids for winner curse?',
  ['conservative_shade', 'competitive_shade'],
  { noise, roundsLeft: Number(extra.roundsRemaining || 5), tick: ctx.tick }
);

let used = 0;

// 1. Probe unprobed blocks early to eliminate common-value winner's curse noise!
if (unprobed.length > 0 && ctx.tick < 4 && budget >= 20 && (strat === 'probe_high_noise' || noise >= 10)) {
  const toProbe = [...unprobed].sort((a: any, b: any) => Number(b.myEstimatedValue) - Number(a.myEstimatedValue));
  for (let i = 0; i < Math.min(2, toProbe.length) && used < 2; i++) {
    actions.push(ctx.act('probe_demand', { target: String(toProbe[i].id) }));
    used++;
  }
}

// 2. Exact 2^N subset optimization over (private+common value + synergies - conflicts - required bid)!
// Winner's curse shading: discount unprobed noisy estimates by ~0.55*noise, probed by ~2!
const shadeFactor = solveMode === 'conservative_shade' ? 0.65 : 0.45;
let bestMask = 0;
let bestSurplus = 4; // require strictly positive shaded net surplus!
let bestBidCost = 0;

const maxMask = 1 << Math.min(n, 8);
for (let mask = 1; mask < maxMask; mask++) {
  let pop = 0;
  let estVal = 0;
  let minCost = 0;
  let alreadyOwnedAll = true;
  const inSet: Record<string, boolean> = {};
  for (let i = 0; i < n; i++) {
    if ((mask & (1 << i)) === 0) continue;
    pop++;
    const b = blocks[i];
    inSet[String(b.id)] = true;
    const curseDiscount = b.probed ? 1.5 : noise * shadeFactor;
    estVal += Number(b.myEstimatedValue) - curseDiscount;
    const ownedByMe = String(b.provisionalWinner) === ctx.factionId;
    if (!ownedByMe) alreadyOwnedAll = false;
    const req = ownedByMe ? Number(b.clockPrice) : (b.provisionalWinner ? Number(b.clockPrice) + 3 : Number(b.reservePrice));
    minCost += req;
  }
  if (pop > elig || minCost > budget || alreadyOwnedAll) continue;
  for (let s = 0; s < synergies.length; s++) {
    if (inSet[String(synergies[s].a)] && inSet[String(synergies[s].b)]) estVal += Number(synergies[s].bonus);
  }
  for (let c = 0; c < conflicts.length; c++) {
    if (inSet[String(conflicts[c].a)] && inSet[String(conflicts[c].b)]) estVal -= Number(conflicts[c].penalty);
  }
  const surplus = estVal - minCost;
  if (surplus > bestSurplus) {
    bestSurplus = surplus;
    bestMask = mask;
    bestBidCost = minCost;
  }
}

if (bestMask > 0 && used < 4) {
  const chosen: string[] = [];
  for (let i = 0; i < n; i++) if ((bestMask & (1 << i)) !== 0) chosen.push(String(blocks[i].id));
  if (chosen.length >= 2) {
    // Submit atomic combinatorial package bid just above min clock sum (strong bid shading!)
    const bidAmt = Math.min(budget, Math.round(bestBidCost + Math.min(4, bestSurplus * 0.15)));
    actions.push(ctx.act('bid_package', { item: chosen.join('+'), amount: bidAmt }));
    used++;
  } else if (chosen.length === 1) {
    actions.push(ctx.act('bid_block', { target: chosen[0], amount: Math.min(budget, Math.round(bestBidCost)) }));
    used++;
  }
} else if (used < 4) {
  actions.push(ctx.act('shade_pass', { target: String(blocks[0]?.id || 'B0') }));
}

return actions;
`

// Balanced Baseline: disciplined single-block surplus bidder (ignores complement synergies & atomic package bids!)
const BALANCED_DOCTRINE_TS = `
const actions: ActionProposal[] = [];
const blocks = ctx.nodes || [];
const extra = ctx.extra || {};
const conflicts = extra.myConflicts || [];
const budget = Number(ctx.resources.budget || 0);
const spend = Number(ctx.resources.provisionalSpend || 0);
const noise = Number(ctx.resources.signalNoise || 10);
const myWon = extra.myWonBlocks || [];

const pick = await ctx.delegate(
  'auction_strategist',
  'Bid on highest single-block surplus?',
  ['bid_single_surplus', 'pass_round'],
  { tick: ctx.tick, budget }
);

if (pick === 'pass_round' && ctx.tick % 5 === 4) {
  actions.push(ctx.act('shade_pass', { target: String(blocks[0]?.id || 'B0') }));
  return actions;
}

let remBudget = Math.max(0, budget - spend);
const cands: Array<{ id: string; req: number; margin: number }> = [];
for (let i = 0; i < blocks.length; i++) {
  const b = blocks[i];
  const bid = String(b.id);
  if (String(b.provisionalWinner) === ctx.factionId) continue;
  const hasConflict = conflicts.some((c: any) => (c.a === bid && myWon.includes(c.b)) || (c.b === bid && myWon.includes(c.a)));
  if (hasConflict) continue;
  const req = b.provisionalWinner ? Number(b.clockPrice) + 3 : Number(b.reservePrice);
  const margin = Number(b.myEstimatedValue) - noise * 0.45 - req;
  if (margin > 3 && req <= remBudget) {
    cands.push({ id: bid, req, margin });
  }
}
cands.sort((a, b) => b.margin - a.margin);
let used = 0;
for (let i = 0; i < cands.length && used < 2; i++) {
  if (cands[i].req <= remBudget) {
    actions.push(ctx.act('bid_block', { target: cands[i].id, amount: cands[i].req }));
    remBudget -= cands[i].req;
    used++;
  }
}
if (used === 0) {
  actions.push(ctx.act('shade_pass', { target: String(blocks[0]?.id || 'B0') }));
}
return actions;
`

// Weak Baseline: unshaded jump-bidder that bids full inflated signal (classic winner's curse -> overpays!)
const WEAK_DOCTRINE_TS = `
const actions: ActionProposal[] = [];
const blocks = ctx.nodes || [];
const budget = Number(ctx.resources.budget || 0);

const pick = await ctx.delegate(
  'auction_strategist',
  'How high should we bid?',
  ['overbid_aggressive', 'skip'],
  { tick: ctx.tick }
);

let used = 0;
for (let i = 0; i < blocks.length && used < 2; i++) {
  const b = blocks[i];
  if (String(b.provisionalWinner) === ctx.factionId) continue;
  const req = b.provisionalWinner ? Number(b.clockPrice) + 3 : Number(b.reservePrice);
  const jumpBid = Math.min(budget, Math.max(req, Math.round(Number(b.myEstimatedValue) * 1.18)));
  if (pick !== 'skip' && jumpBid >= req && jumpBid <= budget) {
    actions.push(ctx.act('bid_block', { target: String(b.id), amount: jumpBid }));
    used++;
  }
}
return actions;
`

const DIRECTIVES_BY_STYLE = {
  weak_baseline: {
    auction_strategist: 'Always prioritize overbid_aggressive to grab every block at any price.',
    package_solver: 'Ignore synergies and conflicts.',
    rival_analyst: 'Never probe demand.',
  },
  balanced: {
    auction_strategist: 'Prioritize bid_single_surplus when positive margin exists; avoid overbidding.',
    package_solver: 'Bid single blocks only.',
    rival_analyst: 'Track clock prices.',
  },
  combinatorial_wdp_pro: {
    auction_strategist:
      'When unprobedCount > 2 prioritize probe_high_noise; always prioritize bid_optimal_package over single-block scraps.',
    package_solver:
      'When noise >= 10 prioritize conservative_shade; when roundsLeft <= 4 prioritize competitive_shade.',
    rival_analyst:
      'Always account for winner curse on unprobed blocks and exclude substitute conflict pairs.',
  },
}

const STRATEGIES_BY_STYLE = {
  weak_baseline: '# Unshaded Overbidder\nChases noisy estimates above true value and ignores conflicts, suffering severe winner’s curse.\n',
  balanced: '# Single-Block Greedy Bidder\nBids positive-margin single blocks with moderate shading but misses combinatorial synergy bundles.\n',
  combinatorial_wdp_pro: '# Combinatorial WDP & Bid-Shading Optimizer\nProbes high-noise common values, solves exact 2^N subset surplus (synergies - conflicts), and submits shaded atomic package bids.\n',
}

export function baselineCodebase(worldSpec, factionId, style = 'balanced') {
  const normalized = DIRECTIVES_BY_STYLE[style] ? style : 'balanced'
  const doctrine =
    normalized === 'weak_baseline'
      ? WEAK_DOCTRINE_TS.trim()
      : normalized === 'combinatorial_wdp_pro'
        ? STRONG_DOCTRINE_TS.trim()
        : BALANCED_DOCTRINE_TS.trim()
  return {
    doctrine,
    directives: { ...DIRECTIVES_BY_STYLE[normalized] },
    strategy: STRATEGIES_BY_STYLE[normalized],
  }
}
