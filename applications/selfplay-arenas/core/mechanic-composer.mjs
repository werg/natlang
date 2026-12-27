// Composable Mechanics Factory & Automated Game-Engine Synthesizer for Self-Play Arenas.
// Procedurally synthesizes 1,024 (4x4x4x4x4) genuinely distinct, strictly typed, validated
// multi-agent game rulesets across 5 orthogonal mechanic axes:
//   1. Topologies:      spatial_graph | causal_dag | order_book_market | social_coalition_ring
//   2. Info Regimes:    fog_of_war | noisy_private_signals | byzantine_contradictions | hidden_rival_intents
//   3. Interactions:    sealed_bid_auctions | binding_treaties | sabotage_counterintel | public_goods_threshold
//   4. Dynamics:        logistic_scarcity | cascade_contagion | hidden_reaction_synergies | regime_shock_cycles
//   5. Victory Rules:   exact_law_deduction | sharpe_wealth | majority_control | coalition_survival
//
// Every composed engine conforms 100% to `validateEngineFamily`, strict `engine-types.mjs`
// TypeScript contracts, `harness.mjs` weak-worker delegation, and `introspect-engine.mjs`.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { hashString, makeRng, validateEngineFamily } from './contract.mjs'
import { checkFactionDoctrine, runMatch } from './harness.mjs'
import { renderApiReferenceMarkdown, renderEngineContractDts } from './introspect-engine.mjs'

const ELEMENTS = Object.freeze(['alpha', 'beta', 'gamma', 'delta'])
const REGIME_CYCLE = Object.freeze(['boom', 'inversion', 'austerity', 'surge'])
const BLOC_NAMES = Object.freeze(['guild', 'civic', 'frontier'])
const RIVAL_INTENTS = Object.freeze(['monopolize', 'harvest', 'disrupt', 'coalition'])
const TICKERS = Object.freeze(['AETH', 'CRON', 'VLTG', 'SOLR', 'KRNL', 'NYX', 'ORBT', 'FLX'])

export const MECHANIC_AXES = Object.freeze({
  topologies: Object.freeze({
    spatial_graph: Object.freeze({
      id: 'spatial_graph',
      slug: 'sgraph',
      label: 'Spatial Chokepoint Graph',
      genre: 'Territorial Graph Strategy',
      description: 'Connected regional graph with adjacency movement, garrison combat, chokepoints, and BFS supply connectivity.',
      resources: Object.freeze(['capital', 'manpower', 'influence']),
      actions: Object.freeze(['move_force', 'deploy_claim', 'fortify_chokepoint', 'harvest_region']),
      role: 'cartographer',
      extraKey: 'graphStats',
    }),
    causal_dag: Object.freeze({
      id: 'causal_dag',
      slug: 'cdag',
      label: 'Causal Intervention DAG',
      genre: 'Causal Discovery & Intervention',
      description: 'Hidden layered directed acyclic graph with confounders and Pearl do()-interventions that propagate downstream.',
      resources: Object.freeze(['capital', 'compute', 'influence']),
      actions: Object.freeze(['probe_edge', 'intervene_node', 'claim_sink', 'harvest_cascade']),
      role: 'causal_analyst',
      extraKey: 'dagStats',
    }),
    order_book_market: Object.freeze({
      id: 'order_book_market',
      slug: 'market',
      label: 'LMSR Order-Book Market',
      genre: 'Market Microstructure & AMM',
      description: 'Logarithmic market scoring rule AMM with multi-agent price impact, inventory accounting, and liquidity pools.',
      resources: Object.freeze(['capital', 'margin', 'influence']),
      actions: Object.freeze(['buy_asset', 'sell_asset', 'provide_liquidity', 'rebalance_book']),
      role: 'market_maker',
      extraKey: 'marketStats',
    }),
    social_coalition_ring: Object.freeze({
      id: 'social_coalition_ring',
      slug: 'ring',
      label: 'Social Coalition Ring',
      genre: 'Council Bloc Politics',
      description: 'Circular assembly of weighted vote blocs with shifting loyalty, swing seats, and binding floor bills.',
      resources: Object.freeze(['capital', 'delegates', 'influence']),
      actions: Object.freeze(['lobby_bloc', 'call_vote', 'flip_swing', 'patronage_grant']),
      role: 'whip_envoy',
      extraKey: 'ringStats',
    }),
  }),

  infoRegimes: Object.freeze({
    fog_of_war: Object.freeze({
      id: 'fog_of_war',
      slug: 'fog',
      label: 'Decaying Fog of War',
      description: 'True node metrics stay masked (null) unless owned, adjacent, or actively scouted before visibility decays.',
      actions: Object.freeze(['scout_node']),
      role: 'recon_scout',
      extraKey: 'fogOfWar',
    }),
    noisy_private_signals: Object.freeze({
      id: 'noisy_private_signals',
      slug: 'noisy',
      label: 'Gaussian Private Signals',
      description: 'Each faction receives independent Gaussian-noisy signals whose variance shrinks as 1/sqrt(k) under probing.',
      actions: Object.freeze(['probe_signal']),
      role: 'signal_analyst',
      extraKey: 'privateSignals',
    }),
    byzantine_contradictions: Object.freeze({
      id: 'byzantine_contradictions',
      slug: 'byz',
      label: 'Byzantine Contradictions',
      description: '25-30% of nodes are hidden liars emitting falsified telemetry; acting on unverified liars triggers real slashing.',
      actions: Object.freeze(['cross_verify']),
      role: 'auditor',
      extraKey: 'byzantineIntel',
    }),
    hidden_rival_intents: Object.freeze({
      id: 'hidden_rival_intents',
      slug: 'intent',
      label: 'Hidden Rival Intents',
      description: 'Rivals pursue secret node targets and goal bonuses; tracking reveals tells so counter-positioning denies them.',
      actions: Object.freeze(['track_rival']),
      role: 'profiler',
      extraKey: 'rivalIntents',
    }),
  }),

  interactions: Object.freeze({
    sealed_bid_auctions: Object.freeze({
      id: 'sealed_bid_auctions',
      slug: 'auc',
      label: 'Sealed-Bid Auctions',
      description: 'Periodic Vickrey/first-price sealed-bid auctions for contested lots with real winner-curse overbidding losses.',
      actions: Object.freeze(['submit_bid']),
      role: 'auctioneer',
      extraKey: 'auction',
    }),
    binding_treaties: Object.freeze({
      id: 'binding_treaties',
      slug: 'pact',
      label: 'Escrow-Backed Treaties',
      description: 'Bilateral escrow treaties paying mutual cooperation surplus, with defection raids, audits, and escrow slashing.',
      actions: Object.freeze(['propose_pact', 'accept_pact', 'defect_pact', 'audit_pact']),
      role: 'diplomat',
      extraKey: 'treaties',
    }),
    sabotage_counterintel: Object.freeze({
      id: 'sabotage_counterintel',
      slug: 'cov',
      label: 'Sabotage & Counterintel',
      description: 'Covert strikes against rival nodes vs defensive wards that catch saboteurs and trigger heavy blowback.',
      actions: Object.freeze(['sabotage_node', 'ward_node']),
      role: 'spymaster',
      extraKey: 'covertOps',
    }),
    public_goods_threshold: Object.freeze({
      id: 'public_goods_threshold',
      slug: 'pub',
      label: 'Public Goods Threshold',
      description: 'Shared stability pool that collapses all factions if underfunded, creating a genuine free-rider dilemma.',
      actions: Object.freeze(['contribute_pool']),
      role: 'steward',
      extraKey: 'publicGoods',
    }),
  }),

  dynamics: Object.freeze({
    logistic_scarcity: Object.freeze({
      id: 'logistic_scarcity',
      slug: 'logi',
      label: 'Logistic Scarcity',
      description: 'Renewable node stock grows via r*x*(1-x/K); over-harvesting crashes stock permanently to zero.',
      actions: Object.freeze(['conserve_node']),
      extraKey: 'scarcityDynamics',
    }),
    cascade_contagion: Object.freeze({
      id: 'cascade_contagion',
      slug: 'sir',
      label: 'Cascade Contagion',
      description: 'SIR threshold contagion spreads across graph edges, draining infected nodes unless actively contained.',
      actions: Object.freeze(['contain_spread']),
      extraKey: 'contagionDynamics',
    }),
    hidden_reaction_synergies: Object.freeze({
      id: 'hidden_reaction_synergies',
      slug: 'rxn',
      label: 'Hidden Reaction Synergies',
      description: 'Hidden element pairs trigger nonlinear multiplicative bursts when discovered and co-activated.',
      actions: Object.freeze(['catalyze_pair']),
      extraKey: 'reactionDynamics',
    }),
    regime_shock_cycles: Object.freeze({
      id: 'regime_shock_cycles',
      slug: 'shk',
      label: 'Regime Shock Cycles',
      description: 'Periodic phase inversions turn high-yield nodes into hazards unless factions pivot posture ahead of shocks.',
      actions: Object.freeze(['adapt_posture']),
      extraKey: 'shockDynamics',
    }),
  }),

  victoryRules: Object.freeze({
    exact_law_deduction: Object.freeze({
      id: 'exact_law_deduction',
      slug: 'law',
      label: 'Exact Law Deduction',
      description: 'Verified structural hypotheses graded strictly against hidden ground truth with falsification penalties.',
      actions: Object.freeze(['submit_hypothesis']),
      objectiveClause: 'deduce the world hidden law parameters accurately without reckless false claims',
    }),
    sharpe_wealth: Object.freeze({
      id: 'sharpe_wealth',
      slug: 'shrp',
      label: 'Sharpe Risk-Adjusted Wealth',
      description: 'Compounded net worth adjusted for tick-to-tick return volatility and maximum drawdown.',
      actions: Object.freeze(['hedge_reserve']),
      objectiveClause: 'compound net worth smoothly while hedging reserves to minimize drawdown and volatility',
    }),
    majority_control: Object.freeze({
      id: 'majority_control',
      slug: 'maj',
      label: 'Majority Control Cliff',
      description: 'Nonlinear supermajority cliff bonus for holding >50% of active nodes/seats versus fragmented control.',
      actions: Object.freeze(['consolidate_hegemony']),
      objectiveClause: 'capture and consolidate >50% majority control across the theater to unlock the hegemony cliff',
    }),
    coalition_survival: Object.freeze({
      id: 'coalition_survival',
      slug: 'surv',
      label: 'Coalition Survival Floor',
      description: 'Hard survival and collective-stability floor paired with charter leadership and coalition synergy bonuses.',
      actions: Object.freeze(['ratify_charter']),
      objectiveClause: 'keep collective stability above the collapse floor while leading coalition charter synergy',
    }),
  }),
})

export const AXIS_KEYS = Object.freeze({
  topology: Object.freeze(Object.keys(MECHANIC_AXES.topologies)),
  infoRegime: Object.freeze(Object.keys(MECHANIC_AXES.infoRegimes)),
  interaction: Object.freeze(Object.keys(MECHANIC_AXES.interactions)),
  dynamics: Object.freeze(Object.keys(MECHANIC_AXES.dynamics)),
  victoryRule: Object.freeze(Object.keys(MECHANIC_AXES.victoryRules)),
})

export function makeRecipeId(recipe) {
  return [recipe.topology, recipe.infoRegime, recipe.interaction, recipe.dynamics, recipe.victoryRule].join('__')
}

export function normalizeRecipe(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Recipe must be an object with topology, infoRegime, interaction, dynamics, victoryRule.')
  }
  const topology = raw.topology
  const infoRegime = raw.infoRegime ?? raw.info
  const interaction = raw.interaction
  const dynamics = raw.dynamics
  const victoryRule = raw.victoryRule ?? raw.victory

  if (!MECHANIC_AXES.topologies[topology]) throw new Error(`Unknown topology: ${String(topology)}`)
  if (!MECHANIC_AXES.infoRegimes[infoRegime]) throw new Error(`Unknown infoRegime: ${String(infoRegime)}`)
  if (!MECHANIC_AXES.interactions[interaction]) throw new Error(`Unknown interaction: ${String(interaction)}`)
  if (!MECHANIC_AXES.dynamics[dynamics]) throw new Error(`Unknown dynamics: ${String(dynamics)}`)
  if (!MECHANIC_AXES.victoryRules[victoryRule]) throw new Error(`Unknown victoryRule: ${String(victoryRule)}`)

  const normalized = { topology, infoRegime, interaction, dynamics, victoryRule }
  return Object.freeze({ ...normalized, recipeId: makeRecipeId(normalized) })
}

/** Enumerate all 4^5 = 1,024 orthogonal mechanic recipes deterministically. */
export function listMechanicCombinations() {
  const out = []
  let index = 0
  for (const topology of AXIS_KEYS.topology) {
    for (const infoRegime of AXIS_KEYS.infoRegime) {
      for (const interaction of AXIS_KEYS.interaction) {
        for (const dynamics of AXIS_KEYS.dynamics) {
          for (const victoryRule of AXIS_KEYS.victoryRule) {
            const recipe = { topology, infoRegime, interaction, dynamics, victoryRule }
            out.push(Object.freeze({ ...recipe, recipeId: makeRecipeId(recipe), index: index++ }))
          }
        }
      }
    }
  }
  return out
}

const AXIS_FIELDS = ['topology', 'infoRegime', 'interaction', 'dynamics', 'victoryRule']

/**
 * Deterministically sample `count` unseen recipes maximizing Latin-hypercube marginal coverage,
 * pairwise axis coverage, and minimum Hamming distance across all 5 axes.
 */
export function sampleNovelRecipes({ count = 8, seed = 42, excludeRecipeIds = [] } = {}) {
  const excluded = new Set(Array.isArray(excludeRecipeIds) ? excludeRecipeIds : [...(excludeRecipeIds || [])])
  const pool = listMechanicCombinations().filter((r) => !excluded.has(r.recipeId))
  const targetCount = Math.min(Math.max(0, Math.floor(count)), pool.length)
  if (targetCount === 0) return []

  const rng = makeRng(seed ^ hashString('sampleNovelRecipes'))
  const tieNoise = new Map()
  for (const r of pool) tieNoise.set(r.recipeId, rng())

  const singleCounts = {
    topology: {},
    infoRegime: {},
    interaction: {},
    dynamics: {},
    victoryRule: {},
  }
  const pairCounts = new Map()
  const chosen = []
  const used = new Set()

  const pairKey = (aIdx, aVal, bIdx, bVal) => `${aIdx}:${aVal}|${bIdx}:${bVal}`

  for (let step = 0; step < targetCount; step++) {
    let best = null
    let bestTuple = null

    for (const cand of pool) {
      if (used.has(cand.recipeId)) continue

      // 1. Marginal balance: sum of squared counts after adding candidate (forces strict Latin balance!)
      let marginalScore = 0
      for (const f of AXIS_FIELDS) {
        const c = singleCounts[f][cand[f]] || 0
        marginalScore += (c + 1) * (c + 1) - c * c
      }

      // 2. Pairwise coverage across all 10 axis pairs
      let pairScore = 0
      for (let i = 0; i < AXIS_FIELDS.length; i++) {
        for (let j = i + 1; j < AXIS_FIELDS.length; j++) {
          const k = pairKey(i, cand[AXIS_FIELDS[i]], j, cand[AXIS_FIELDS[j]])
          const pc = pairCounts.get(k) || 0
          pairScore += (pc + 1) * (pc + 1) - pc * pc
        }
      }

      // 3. Maximize minimum Hamming distance to already chosen recipes (negated for minimization)
      let minDist = AXIS_FIELDS.length
      for (const prev of chosen) {
        let d = 0
        for (const f of AXIS_FIELDS) {
          if (prev[f] !== cand[f]) d++
        }
        if (d < minDist) minDist = d
      }
      const negMinDist = chosen.length === 0 ? 0 : -minDist

      const noise = tieNoise.get(cand.recipeId)
      const tuple = [marginalScore, pairScore, negMinDist, noise]

      if (
        !bestTuple ||
        tuple[0] < bestTuple[0] ||
        (tuple[0] === bestTuple[0] && tuple[1] < bestTuple[1]) ||
        (tuple[0] === bestTuple[0] && tuple[1] === bestTuple[1] && tuple[2] < bestTuple[2]) ||
        (tuple[0] === bestTuple[0] && tuple[1] === bestTuple[1] && tuple[2] === bestTuple[2] && tuple[3] < bestTuple[3])
      ) {
        best = cand
        bestTuple = tuple
      }
    }

    if (!best) break
    chosen.push(best)
    used.add(best.recipeId)
    for (const f of AXIS_FIELDS) {
      singleCounts[f][best[f]] = (singleCounts[f][best[f]] || 0) + 1
    }
    for (let i = 0; i < AXIS_FIELDS.length; i++) {
      for (let j = i + 1; j < AXIS_FIELDS.length; j++) {
        const k = pairKey(i, best[AXIS_FIELDS[i]], j, best[AXIS_FIELDS[j]])
        pairCounts.set(k, (pairCounts.get(k) || 0) + 1)
      }
    }
  }

  return chosen
}

// ---------------------------------------------------------------------------
// Mathematical Helpers (LMSR, Gaussian, BFS Supply, DAG Propagation, Round)
// ---------------------------------------------------------------------------

function round2(v) {
  return Math.round((Number(v) || 0) * 100) / 100
}

function round3(v) {
  return Math.round((Number(v) || 0) * 1000) / 1000
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v))
}

function gaussianNoise(rng, stdDev) {
  const u1 = Math.max(1e-9, rng())
  const u2 = rng()
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2)
  return z * stdDev
}

/** Exact Hanson LMSR cost function C(q) = priceScale * b * ln(sum_i exp(q_i / b)). */
function lmsrCost(quantities, b, priceScale = 100) {
  const safeB = Math.max(2, b)
  let maxTerm = -Infinity
  for (let i = 0; i < quantities.length; i++) {
    const t = quantities[i] / safeB
    if (t > maxTerm) maxTerm = t
  }
  let sumExp = 0
  for (let i = 0; i < quantities.length; i++) {
    sumExp += Math.exp(quantities[i] / safeB - maxTerm)
  }
  return priceScale * safeB * (maxTerm + Math.log(Math.max(1e-12, sumExp)))
}

/** Exact Hanson LMSR price vector p_i = priceScale * exp(q_i/b) / sum_j exp(q_j/b). */
function lmsrPrices(quantities, b, priceScale = 100) {
  const safeB = Math.max(2, b)
  let maxTerm = -Infinity
  for (let i = 0; i < quantities.length; i++) {
    const t = quantities[i] / safeB
    if (t > maxTerm) maxTerm = t
  }
  const exps = quantities.map((q) => Math.exp(q / safeB - maxTerm))
  const sum = exps.reduce((a, c) => a + c, 0) || 1
  return exps.map((e) => (priceScale * e) / sum)
}

/** Recompute BFS supply connectivity for all factions on a spatial_graph. */
function recomputeSupplyConnectivity(state) {
  const nodeMap = new Map(state.nodes.map((n) => [n.id, n]))
  for (const n of state.nodes) n.supplyConnected = false

  for (const f of Object.values(state.factions)) {
    const cap = nodeMap.get(f.capitalNodeId)
    if (!cap || cap.owner !== f.id) continue
    const visited = new Set([cap.id])
    const queue = [cap.id]
    cap.supplyConnected = true
    while (queue.length > 0) {
      const currId = queue.shift()
      const curr = nodeMap.get(currId)
      if (!curr) continue
      for (const nbId of curr.neighbors || []) {
        if (visited.has(nbId)) continue
        const nb = nodeMap.get(nbId)
        if (nb && nb.owner === f.id) {
          visited.add(nbId)
          nb.supplyConnected = true
          queue.push(nbId)
        }
      }
    }
  }
}

/** Recompute topological DAG activations respecting Pearl do()-interventions & confounders. */
function propagateCausalDag(state, intervenedMap = null) {
  const nodeMap = new Map(state.nodes.map((n) => [n.id, n]))
  const confounderSignal = state.dagConfounderValue ?? 0
  const byLayer = [[], [], []]
  for (const n of state.nodes) {
    const l = clamp(n.layer ?? 0, 0, 2)
    byLayer[l].push(n)
  }

  for (let l = 0; l < 3; l++) {
    for (const n of byLayer[l]) {
      if (intervenedMap && intervenedMap.has(n.id)) {
        // Pearl do(X = x): severs incoming causal arrows for this node!
        n.activation = round3(clamp(intervenedMap.get(n.id), 0.5, 40))
      } else {
        let sum = n.baseActivation
        for (const [pId, w] of Object.entries(n.trueWeights || {})) {
          const parent = nodeMap.get(pId)
          if (parent) sum += w * parent.activation
        }
        if (n.confounderWeight) {
          sum += n.confounderWeight * confounderSignal
        }
        n.activation = round3(clamp(sum, 0.5, 40))
      }
    }
  }
}

function getRecipeRoles(recipe) {
  const roles = [
    MECHANIC_AXES.topologies[recipe.topology].role,
    MECHANIC_AXES.infoRegimes[recipe.infoRegime].role,
    MECHANIC_AXES.interactions[recipe.interaction].role,
  ]
  return Object.freeze([...new Set(roles)])
}

function getRecipeLegalActions(recipe) {
  const actions = [
    ...MECHANIC_AXES.topologies[recipe.topology].actions,
    ...MECHANIC_AXES.infoRegimes[recipe.infoRegime].actions,
    ...MECHANIC_AXES.interactions[recipe.interaction].actions,
    ...MECHANIC_AXES.dynamics[recipe.dynamics].actions,
    ...MECHANIC_AXES.victoryRules[recipe.victoryRule].actions,
    'message',
  ]
  return Object.freeze([...new Set(actions)])
}

// ---------------------------------------------------------------------------
// Procedural World Spec Generation (12 distinct worlds per composed recipe)
// ---------------------------------------------------------------------------

const THEATER_PREFIXES = [
  'Shattered', 'Obsidian', 'Velvet', 'Gilded', 'Boreal', 'Crimson',
  'Ashen', 'Sunken', 'Iron', 'Aether', 'Cinder', 'Glass',
  'Halcyon', 'Verdant', 'Tempest', 'Hollow',
]
const THEATER_NOUNS = [
  'Conclave', 'Basin', 'Expanse', 'Exchange', 'Lattice', 'Spire',
  'Compact', 'Corridor', 'Atoll', 'Circuit', 'Citadel', 'Meridian',
  'Crucible', 'Vault', 'Threshold', 'Syndicate',
]
const FACTION_ARCHETYPES = [
  { id: 'vanguard', name: 'Vanguard Directorate', personality: 'Disciplined operational planners balancing tempo and resilience.' },
  { id: 'meridian', name: 'Meridian Accord', personality: 'Analytical strategists exploiting information asymmetry and structural leverage.' },
  { id: 'kestrel', name: 'Kestrel Consortium', personality: 'Opportunistic tacticians pivoting rapidly across shocks and coalitions.' },
]

function generateComposedWorlds(recipe, familyId, { worldsCount = 12, seed = 42 } = {}) {
  const count = Math.max(12, Math.floor(worldsCount))
  const rng = makeRng(seed ^ hashString(recipe.recipeId))
  const topo = MECHANIC_AXES.topologies[recipe.topology]
  const info = MECHANIC_AXES.infoRegimes[recipe.infoRegime]
  const inter = MECHANIC_AXES.interactions[recipe.interaction]
  const dyn = MECHANIC_AXES.dynamics[recipe.dynamics]
  const vic = MECHANIC_AXES.victoryRules[recipe.victoryRule]

  const worlds = []
  for (let i = 0; i < count; i++) {
    const split = i === count - 1 ? 'holdout' : i === count - 2 ? 'sanity' : 'train'
    const pIdx = Math.floor(rng() * THEATER_PREFIXES.length)
    const nIdx = (i + Math.floor(rng() * THEATER_NOUNS.length)) % THEATER_NOUNS.length
    const title = `${THEATER_PREFIXES[pIdx]} ${THEATER_NOUNS[nIdx]} ${String.fromCharCode(65 + (i % 26))}${i + 1}`
    const id = `${familyId}-w${String(i + 1).padStart(2, '0')}`
    const maxTicks = 14 + (i % 5) // 14..18 ticks (>= 10)
    const nodeCount = recipe.topology === 'causal_dag' ? 9 : recipe.topology === 'order_book_market' ? 6 + (i % 3) : 9
    const shockPeriod = 4 + (i % 2)
    const richness = round2(0.88 + rng() * 0.28)
    const crisisSeverity = round2(0.85 + rng() * 0.35)
    const seedSalt = Math.floor(rng() * 100000) + i * 7919

    // Styles ensure engine-types.mjs observes balanced, adaptive, and weak_baseline across worlds
    const factions = FACTION_ARCHETYPES.map((base, fIdx) => ({
      id: base.id,
      name: base.name,
      personality: base.personality,
      style: fIdx === 2 ? 'adaptive' : 'balanced',
    }))

    worlds.push({
      id,
      title,
      split,
      maxTicks,
      tags: [recipe.topology, recipe.infoRegime, recipe.interaction, recipe.dynamics, recipe.victoryRule, split],
      story: `In ${title}, three rival powers clash inside a ${topo.label} governed by ${info.label}, ${inter.label}, and ${dyn.label}. Victory belongs to whoever masters ${vic.label} before tick ${maxTicks}.`,
      objective: `Outscore rivals under ${vic.label}: ${vic.objectiveClause} while mastering ${topo.label}, ${info.label}, ${inter.label}, and ${dyn.label}.`,
      factions,
      params: {
        nodeCount,
        shockPeriod,
        richness,
        crisisSeverity,
        seedSalt,
      },
      recipe: { ...recipe },
    })
  }
  return worlds
}

// ---------------------------------------------------------------------------
// World Creation across all 5 Orthogonal Axes
// ---------------------------------------------------------------------------

function createComposedWorld(recipe, worldSpec, seed = 42) {
  const rng = makeRng((Number(seed) || 42) ^ hashString(worldSpec.id) ^ (worldSpec.params?.seedSalt || 17))
  const topo = MECHANIC_AXES.topologies[recipe.topology]
  const factionSpecs = worldSpec.factions || FACTION_ARCHETYPES
  const nodeCount = worldSpec.params?.nodeCount || 9
  const richness = worldSpec.params?.richness || 1.0
  const shockPeriod = worldSpec.params?.shockPeriod || 4

  // 1. Construct Topology Nodes
  const nodes = []
  if (recipe.topology === 'spatial_graph') {
    // 3 symmetric faction clusters around 2 central chokepoints + 1 core nexus (9 nodes)
    // Layout: capitals at 0, 3, 6; flanks at 1, 4, 7; chokepoints at 2, 5; central crown at 8
    const coords = [
      [0, 1], [1, 0], [2, 1],
      [4, 0], [5, 1], [4, 2],
      [2, 3], [1, 2], [3, 1],
    ]
    const adj = [
      [1, 7, 2],    // 0 (f0 capital)
      [0, 2, 3],    // 1
      [0, 1, 8, 7], // 2 (chokepoint A)
      [1, 4, 5],    // 3 (f1 capital)
      [3, 5, 8],    // 4
      [3, 4, 8, 6], // 5 (chokepoint B)
      [5, 7, 8],    // 6 (f2 capital)
      [0, 2, 6],    // 7
      [2, 4, 5, 6], // 8 (central crown)
    ]
    for (let i = 0; i < 9; i++) {
      const isCap = i === 0 || i === 3 || i === 6
      const isChoke = i === 2 || i === 5 || i === 8
      const baseYield = round2((isChoke ? 12 : isCap ? 9 : 8 + rng() * 5) * richness)
      nodes.push({
        id: `n${i}`,
        name: isChoke ? `Gate-${i}` : isCap ? `Bastion-${i}` : `Sector-${i}`,
        x: coords[i][0],
        y: coords[i][1],
        neighbors: adj[i].map((j) => `n${j}`),
        chokepoint: isChoke,
        distanceToCenter: i === 8 ? 0 : isChoke ? 1 : 2,
        owner: null,
        garrison: isCap ? 10 : isChoke ? 6 : 3,
        supplyConnected: false,
        trueValue: baseYield,
        baseYield,
        element: ELEMENTS[i % ELEMENTS.length],
        highYield: isChoke || baseYield >= 10.5,
      })
    }
  } else if (recipe.topology === 'causal_dag') {
    // 9 nodes: Layer 0 (0,1,2 roots), Layer 1 (3,4,5 mediators), Layer 2 (6,7,8 sinks)
    const parentsMap = {
      0: [], 1: [], 2: [],
      3: ['n0', 'n1'], 4: ['n1', 'n2'], 5: ['n0', 'n2'],
      6: ['n3', 'n4'], 7: ['n4', 'n5'], 8: ['n3', 'n5'],
    }
    const childrenMap = {
      0: ['n3', 'n5'], 1: ['n3', 'n4'], 2: ['n4', 'n5'],
      3: ['n6', 'n8'], 4: ['n6', 'n7'], 5: ['n7', 'n8'],
      6: [], 7: [], 8: [],
    }
    for (let i = 0; i < 9; i++) {
      const layer = i < 3 ? 0 : i < 6 ? 1 : 2
      const parents = parentsMap[i]
      const children = childrenMap[i]
      const trueWeights = {}
      for (const p of parents) {
        trueWeights[p] = round3(0.42 + rng() * 0.68)
      }
      const baseActivation = round2((layer === 0 ? 4.5 + rng() * 3.0 : 1.5 + rng() * 1.5) * richness)
      const latentMultiplier = round2(layer === 2 ? 1.35 + rng() * 0.9 : 1.0 + rng() * 0.35)
      const confounderWeight = i === 1 || i === 4 || i === 7 ? round3(0.55 + rng() * 0.35) : 0
      nodes.push({
        id: `n${i}`,
        name: layer === 0 ? `Root-${i}` : layer === 1 ? `Mediator-${i}` : `Sink-${i}`,
        layer,
        parents,
        children,
        neighbors: [...parents, ...children],
        trueWeights,
        confounderWeight,
        baseActivation,
        activation: baseActivation,
        latentMultiplier,
        owner: null,
        trueValue: round2(baseActivation * latentMultiplier * (layer === 2 ? 1.8 : 1.1)),
        element: ELEMENTS[i % ELEMENTS.length],
        highYield: layer === 2 || latentMultiplier >= 1.55,
      })
    }
  } else if (recipe.topology === 'order_book_market') {
    const mCount = clamp(nodeCount, 6, 8)
    const initQ = []
    for (let i = 0; i < mCount; i++) initQ.push(round2((rng() - 0.5) * 4))
    const initB = 14
    const initPrices = lmsrPrices(initQ, initB, 100)
    for (let i = 0; i < mCount; i++) {
      const price = round2(initPrices[i])
      const fundamental = round2(clamp(price * (0.78 + rng() * 0.56), 5, 42))
      const left = `n${(i + mCount - 1) % mCount}`
      const right = `n${(i + 1) % mCount}`
      nodes.push({
        id: `n${i}`,
        name: TICKERS[i % TICKERS.length],
        ticker: TICKERS[i % TICKERS.length],
        neighbors: [left, right],
        q: initQ[i],
        price,
        fundamentalValue: fundamental,
        volumeTick: 0,
        orderFlow: 0,
        lpDepth: 0,
        owner: null,
        trueValue: fundamental,
        element: ELEMENTS[i % ELEMENTS.length],
        highYield: fundamental >= price * 1.08,
      })
    }
  } else {
    // social_coalition_ring: 9 council seats on a circular ring
    for (let i = 0; i < 9; i++) {
      const left = `n${(i + 8) % 9}`
      const right = `n${(i + 1) % 9}`
      const bloc = BLOC_NAMES[i % BLOC_NAMES.length]
      const swingSeat = i % 3 === 1
      const voteWeight = swingSeat ? 3 : i % 3 === 2 ? 2 : 1
      const baseValue = round2((7 + voteWeight * 3.2 + rng() * 3.5) * richness)
      nodes.push({
        id: `n${i}`,
        name: `Seat-${i}-${bloc}`,
        ringIndex: i,
        neighbors: [left, right],
        bloc,
        voteWeight,
        swingSeat,
        loyaltyByFaction: {},
        owner: null,
        trueValue: baseValue,
        element: ELEMENTS[i % ELEMENTS.length],
        highYield: swingSeat || voteWeight >= 2,
      })
    }
  }

  // 2. Initialize Dynamics Fields on Nodes
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    if (recipe.dynamics === 'logistic_scarcity') {
      n.carryingCapacity = 100
      n.stock = round2(62 + rng() * 24)
      n.growthRate = round3(0.24 + rng() * 0.1)
      n.collapsed = false
    } else if (recipe.dynamics === 'cascade_contagion') {
      n.contagionState = 'S'
      n.infectionLoad = 0
      n.immuneUntil = -1
    }
    if (recipe.interaction === 'sabotage_counterintel') {
      n.wardedBy = null
      n.wardedUntil = -1
      n.sabotagedUntil = -1
    }
  }

  // 3. Initialize Byzantine Liar Flags (25-30% of non-capital nodes!)
  if (recipe.infoRegime === 'byzantine_contradictions') {
    const candidateIndices = nodes
      .map((_, idx) => idx)
      .filter((idx) => !(recipe.topology === 'spatial_graph' && (idx === 0 || idx === 3 || idx === 6)))
    const liarTargetCount = Math.max(2, Math.round(nodes.length * 0.28))
    // Deterministic Fisher-Yates subset
    for (let i = candidateIndices.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1))
      const tmp = candidateIndices[i]
      candidateIndices[i] = candidateIndices[j]
      candidateIndices[j] = tmp
    }
    const liarSet = new Set(candidateIndices.slice(0, liarTargetCount))
    for (let i = 0; i < nodes.length; i++) {
      nodes[i].isByzantine = liarSet.has(i)
      nodes[i].byzantineInflation = nodes[i].isByzantine ? round2(1.9 + rng() * 0.7) : 1.0
    }
  }

  // 4. Initialize Factions (100% Symmetric starting resources & positions!)
  const factions = {}
  const units = []
  const capitalIndices =
    recipe.topology === 'spatial_graph'
      ? [0, 3, 6]
      : recipe.topology === 'causal_dag'
        ? [0, 1, 2]
        : recipe.topology === 'social_coalition_ring'
          ? [0, 3, 6]
          : [0, 2, 4]

  factionSpecs.forEach((fs, idx) => {
    const capIdx = capitalIndices[idx % capitalIndices.length] % nodes.length
    const capNode = nodes[capIdx]
    const resources = {}
    for (const rk of topo.resources) {
      resources[rk] = rk === 'capital' ? 60 : rk === 'influence' ? 20 : 25
    }

    if (recipe.topology === 'spatial_graph') {
      capNode.owner = fs.id
      capNode.garrison = 12
      capNode.supplyConnected = true
    } else if (recipe.topology === 'causal_dag') {
      capNode.owner = fs.id
    } else if (recipe.topology === 'social_coalition_ring') {
      capNode.owner = fs.id
      for (const n of nodes) {
        n.loyaltyByFaction[fs.id] = n.id === capNode.id ? 65 : 15
      }
    }

    // Create 2 symmetric units per faction
    for (let u = 0; u < 2; u++) {
      units.push({
        id: `${fs.id}_u${u + 1}`,
        owner: fs.id,
        nodeId: capNode.id,
        strength: 8,
        maxStrength: 12,
        role: topo.role,
      })
    }

    // Secret rival intent target for hidden_rival_intents
    const nonCapNodes = nodes.filter((n) => n.id !== capNode.id)
    const secretTargetNode = nonCapNodes[Math.floor(rng() * nonCapNodes.length)] || nodes[0]
    const secretIntent = RIVAL_INTENTS[(idx + Math.floor(rng() * RIVAL_INTENTS.length)) % RIVAL_INTENTS.length]

    factions[fs.id] = {
      id: fs.id,
      name: fs.name,
      personality: fs.personality,
      capitalNodeId: capNode.id,
      resources,
      // Scoring & accounting accumulators
      operationScore: 0,
      infoScore: 0,
      interactionScore: 0,
      dynamicsScore: 0,
      victoryScore: 0,
      penaltyScore: 0,
      // Topology-specific per-faction state
      probedNodes: {}, // causal_dag
      causalDeltas: {}, // causal_dag
      holdings: Object.fromEntries(nodes.map((n) => [n.id, 0])), // order_book_market
      costBasis: Object.fromEntries(nodes.map((n) => [n.id, 0])),
      lpShares: Object.fromEntries(nodes.map((n) => [n.id, 0])),
      realizedPnL: 0,
      billsPassed: 0, // social_coalition_ring
      // Info regime per-faction state
      scoutedUntil: { [capNode.id]: 999 }, // fog_of_war
      probeCounts: Object.fromEntries(nodes.map((n) => [n.id, 1])), // noisy_private_signals
      verifiedNodes: {}, // byzantine_contradictions: { [nodeId]: 'honest' | 'byzantine' }
      slashingIncidents: 0,
      secretIntent,
      secretTargetNodeId: secretTargetNode.id,
      secretDenied: false,
      rivalTrackDepth: {}, // hidden_rival_intents: { [rivalId]: 0..2 }
      deniedRivals: 0,
      actionHistory: [],
      // Interaction per-faction state
      pendingBid: null, // sealed_bid_auctions
      lotsWon: 0,
      escrowLocked: 0, // binding_treaties
      reputation: 1.0,
      surplusEarned: 0,
      sabotagesLanded: 0, // sabotage_counterintel
      blowbacksSuffered: 0,
      attackersCaught: 0,
      poolContributions: 0, // public_goods_threshold
      // Dynamics per-faction state
      sustainableTicks: 0,
      containedCount: 0,
      discoveredPairs: [], // hidden_reaction_synergies
      testedPairs: [],
      reactionCount: 0,
      posture: 'boom', // regime_shock_cycles
      alignedTicks: 0,
      // Victory per-faction state
      hypothesesSubmitted: 0,
      bestHypothesisAccuracy: 0,
      deductionLocked: false,
      reserveLocked: 0, // sharpe_wealth
      wealthHistory: [],
      majorityTicks: 0, // majority_control
      hegemonyBonus: 0,
      charterLevel: 0, // coalition_survival
      survived: true,
      mailbox: [],
      lastActionType: null,
    }
  })

  // 5. Causal DAG initial propagation
  const dagConfounderValue = round2(1.5 + rng() * 1.5)

  // 6. Hidden Catalyst Synergy Pairs (for hidden_reaction_synergies)
  const shuffledElems = [...ELEMENTS]
  for (let i = shuffledElems.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const t = shuffledElems[i]
    shuffledElems[i] = shuffledElems[j]
    shuffledElems[j] = t
  }
  const hiddenSynergyPairs = [
    [shuffledElems[0], shuffledElems[1]].sort().join('+'),
    [shuffledElems[2], shuffledElems[3]].sort().join('+'),
  ]

  // 7. Hidden Ground-Truth World Law (for exact_law_deduction)
  // Correlated with observable true node values so smart agents who scout/probe/verify can deduce it!
  const elemValueSums = { alpha: 0, beta: 0, gamma: 0, delta: 0 }
  let totalTrueVal = 0
  for (const n of nodes) {
    if (!n.isByzantine) {
      elemValueSums[n.element] = (elemValueSums[n.element] || 0) + n.trueValue
      totalTrueVal += n.trueValue
    }
  }
  const honestCount = nodes.filter((n) => !n.isByzantine).length || nodes.length
  const trueMeanYield = round2(totalTrueVal / honestCount)
  const dominantElement = Object.entries(elemValueSums).sort((a, b) => b[1] - a[1])[0][0]
  const growthTier = trueMeanYield >= 13 ? 'high' : trueMeanYield >= 9.5 ? 'medium' : 'low'
  const hiddenLaw = {
    dominantElement,
    growthTier,
    trueMeanYield,
    shockPeriod,
  }

  // 8. Build World State
  const state = {
    tick: 0,
    maxTicks: worldSpec.maxTicks,
    worldId: worldSpec.id,
    objective: worldSpec.objective,
    seed: Number(seed) || 42,
    recipe: { ...recipe },
    params: { ...(worldSpec.params || {}), shockPeriod },
    nodes,
    units,
    factions,
    events: [],
    // Topology-specific global state
    dagConfounderValue,
    lmsrB: 14,
    lmsrPriceScale: 100,
    activeBill: {
      id: 'bill_0',
      favoredBloc: BLOC_NAMES[0],
      bonusValue: 26,
      thresholdVotes: 5,
      passedBy: null,
    },
    // Interaction global state
    auction: {
      cycle: 1,
      open: true,
      lotNodeId: nodes[Math.floor(nodes.length / 2)].id,
      trueLotValue: round2(22 + rng() * 14),
      reservePrice: 8,
      lastWinner: null,
      lastClearingPrice: 0,
    },
    treaties: {
      active: [], // { a, b, escrow, sinceTick }
      pending: [], // { from, to, escrow, tick }
      recentDefections: [], // { defector, victim, tick, audited }
    },
    publicGoods: {
      poolLevel: 38,
      crisisThreshold: 26,
      decayPerTick: 10,
      collapseCount: 0,
    },
    // Dynamics global state
    contagion: {
      transmissionRate: 0.38,
      outbreakCount: 0,
      nextSeedTick: 1,
    },
    hiddenSynergyPairs,
    shock: {
      period: shockPeriod,
      regimeIndex: 0,
      currentRegime: REGIME_CYCLE[0],
      shockCount: 0,
    },
    // Victory global state
    hiddenLaw,
    collectiveStability: 72,
  }

  if (recipe.topology === 'spatial_graph') {
    recomputeSupplyConnectivity(state)
  } else if (recipe.topology === 'causal_dag') {
    propagateCausalDag(state)
    // Refresh trueValue & hiddenLaw after initial causal propagation
    let sumH = 0
    let cntH = 0
    const eSums = { alpha: 0, beta: 0, gamma: 0, delta: 0 }
    for (const n of state.nodes) {
      n.trueValue = round2(n.activation * n.latentMultiplier)
      if (!n.isByzantine) {
        eSums[n.element] += n.trueValue
        sumH += n.trueValue
        cntH++
      }
    }
    state.hiddenLaw.trueMeanYield = round2(sumH / Math.max(1, cntH))
    state.hiddenLaw.dominantElement = Object.entries(eSums).sort((a, b) => b[1] - a[1])[0][0]
    state.hiddenLaw.growthTier =
      state.hiddenLaw.trueMeanYield >= 13 ? 'high' : state.hiddenLaw.trueMeanYield >= 9.5 ? 'medium' : 'low'
  }

  // Record initial wealth snapshot for sharpe_wealth
  for (const f of Object.values(state.factions)) {
    f.wealthHistory.push(computeFactionNetWorth(state, f))
  }

  return state
}

function computeFactionNetWorth(state, f) {
  let worth = f.resources.capital + f.reserveLocked * 1.15
  if (state.recipe.topology === 'order_book_market') {
    for (const n of state.nodes) {
      worth += (f.holdings[n.id] || 0) * n.price + (f.lpShares[n.id] || 0) * 8
    }
  } else {
    for (const n of state.nodes) {
      if (n.owner === f.id) worth += n.trueValue * 1.6
    }
  }
  worth += f.operationScore * 0.65 + f.infoScore * 0.45 + f.interactionScore * 0.55 + f.dynamicsScore * 0.55
  return round2(worth)
}

// ---------------------------------------------------------------------------
// Strictly Epistemic Observation Filtering (`observeFaction`)
// ---------------------------------------------------------------------------

function isNodeVisibleUnderFog(state, f, node) {
  if (node.owner === f.id) return true
  if ((f.scoutedUntil[node.id] ?? -1) >= state.tick) return true
  // Adjacent to owned node or unit location
  for (const u of state.units) {
    if (u.owner === f.id && (u.nodeId === node.id || (node.neighbors || []).includes(u.nodeId))) {
      return true
    }
  }
  for (const other of state.nodes) {
    if (other.owner === f.id && (other.neighbors || []).includes(node.id)) return true
  }
  return false
}

function observeComposedFaction(state, factionId) {
  const f = state.factions[factionId]
  if (!f) throw new Error(`Unknown factionId: ${factionId}`)
  const recipe = state.recipe

  // Build observed nodes filtered through the active Info Regime
  let visibleCount = 0
  let hiddenCount = 0
  let stdErrSum = 0
  let bestSignalNodeId = state.nodes[0]?.id || 'n0'
  let bestSignalVal = -Infinity
  const sharpenedIds = []
  const verifiedHonestIds = []
  const flaggedLiarIds = []
  const scoutedIds = []

  const obsNodes = state.nodes.map((n) => {
    const base = {
      id: n.id,
      name: n.name,
      owner: n.owner,
      neighbors: [...(n.neighbors || [])],
      element: n.element,
      highYield: Boolean(n.highYield),
    }

    // Topology-specific structural fields
    if (recipe.topology === 'spatial_graph') {
      base.x = n.x
      base.y = n.y
      base.chokepoint = Boolean(n.chokepoint)
      base.distanceToCenter = n.distanceToCenter
      base.garrison = n.garrison
      base.supplyConnected = Boolean(n.supplyConnected)
    } else if (recipe.topology === 'causal_dag') {
      base.layer = n.layer
      base.parents = [...n.parents]
      base.children = [...n.children]
      base.activation = n.activation
      base.probed = Boolean(f.probedNodes[n.id])
      base.knownWeights = f.probedNodes[n.id] ? { ...n.trueWeights } : null
      base.knownMultiplier = f.probedNodes[n.id] ? n.latentMultiplier : null
      base.hasConfounder = f.probedNodes[n.id] ? n.confounderWeight > 0 : null
    } else if (recipe.topology === 'order_book_market') {
      base.ticker = n.ticker
      base.price = n.price
      base.q = round2(n.q)
      base.volumeTick = round2(n.volumeTick)
      base.lpDepth = round2(n.lpDepth)
      base.myHolding = round2(f.holdings[n.id] || 0)
      base.myLpShares = round2(f.lpShares[n.id] || 0)
    } else {
      base.ringIndex = n.ringIndex
      base.bloc = n.bloc
      base.voteWeight = n.voteWeight
      base.swingSeat = Boolean(n.swingSeat)
      base.myLoyalty = round2(n.loyaltyByFaction[f.id] || 0)
      base.topRivalLoyalty = round2(
        Math.max(0, ...Object.entries(n.loyaltyByFaction).filter(([k]) => k !== f.id).map(([, v]) => v)),
      )
    }

    // Dynamics-specific visible fields
    if (recipe.dynamics === 'logistic_scarcity') {
      base.stock = round2(n.stock)
      base.carryingCapacity = n.carryingCapacity
      base.collapsed = Boolean(n.collapsed)
    } else if (recipe.dynamics === 'cascade_contagion') {
      base.contagionState = n.contagionState
      base.infectionLoad = round3(n.infectionLoad)
      base.immune = n.immuneUntil >= state.tick
    }
    if (recipe.interaction === 'sabotage_counterintel') {
      base.wardedByMe = n.wardedBy === f.id && n.wardedUntil >= state.tick
      base.sabotaged = n.sabotagedUntil >= state.tick
    }

    // Apply Info Regime filter to value visibility!
    if (recipe.infoRegime === 'fog_of_war') {
      const vis = isNodeVisibleUnderFog(state, f, n)
      base.visible = vis
      if ((f.scoutedUntil[n.id] ?? -1) >= state.tick && n.owner !== f.id) scoutedIds.push(n.id)
      if (vis) {
        visibleCount++
        base.observedValue = n.trueValue
        if (recipe.topology === 'order_book_market') base.fundamentalEstimate = n.fundamentalValue
      } else {
        hiddenCount++
        base.observedValue = null
        if (recipe.topology === 'spatial_graph') base.garrison = null
        if (recipe.topology === 'causal_dag') base.activation = null
        if (recipe.topology === 'order_book_market') base.fundamentalEstimate = null
      }
    } else if (recipe.infoRegime === 'noisy_private_signals') {
      const k = Math.max(1, f.probeCounts[n.id] || 1)
      const sigma0 = 5.5
      const stdErr = round3(sigma0 / Math.sqrt(k))
      const sigRng = makeRng(state.seed ^ hashString(`${f.id}|${n.id}|${state.tick}|${k}`))
      const signal = round2(Math.max(1, n.trueValue + gaussianNoise(sigRng, stdErr)))
      base.visible = true
      base.privateSignal = signal
      base.observedValue = signal
      base.signalStdErr = stdErr
      base.probeCount = k
      base.confidence = round3(1 / (1 + stdErr * 0.45))
      if (recipe.topology === 'order_book_market') base.fundamentalEstimate = signal
      stdErrSum += stdErr
      if (k >= 3) sharpenedIds.push(n.id)
      if (signal > bestSignalVal) {
        bestSignalVal = signal
        bestSignalNodeId = n.id
      }
    } else if (recipe.infoRegime === 'byzantine_contradictions') {
      const status = f.verifiedNodes[n.id] || 'unverified'
      base.visible = true
      base.verifiedStatus = status
      if (status === 'honest') verifiedHonestIds.push(n.id)
      else if (status === 'byzantine') flaggedLiarIds.push(n.id)

      if (n.isByzantine) {
        // Conflicting inflated telemetry that shifts on alternating ticks!
        const osc = state.tick % 2 === 0 ? n.byzantineInflation : n.byzantineInflation * 0.78
        base.reportedValue = round2(n.trueValue * osc)
        base.observedValue = status === 'byzantine' ? round2(n.trueValue * 0.35) : base.reportedValue
      } else {
        base.reportedValue = n.trueValue
        base.observedValue = n.trueValue
      }
      if (recipe.topology === 'order_book_market') {
        base.fundamentalEstimate = status === 'byzantine' ? round2(n.fundamentalValue * 0.4) : base.reportedValue
      }
    } else {
      // hidden_rival_intents
      base.visible = true
      base.observedValue = n.trueValue
      if (recipe.topology === 'order_book_market') base.fundamentalEstimate = n.fundamentalValue
    }

    return base
  })

  // Visible enemies & allies
  const pactPartners = new Set()
  if (recipe.interaction === 'binding_treaties') {
    for (const p of state.treaties.active) {
      if (p.a === f.id) pactPartners.add(p.b)
      if (p.b === f.id) pactPartners.add(p.a)
    }
  }

  const visibleEnemies = []
  const visibleAllies = []
  const trackedRivals = {}
  const revealedTargets = {}
  const rivalTellCounts = {}

  for (const other of Object.values(state.factions)) {
    if (other.id === f.id) continue
    const ownedCount = state.nodes.filter((n) => n.owner === other.id).length
    const trackDepth = f.rivalTrackDepth[other.id] || 0
    const row = {
      id: other.id,
      factionId: other.id,
      name: other.name,
      controlledCount: ownedCount,
      lastActionType: other.lastActionType || 'none',
      reputation: round2(other.reputation),
      trackDepth,
      inferredIntent: recipe.infoRegime === 'hidden_rival_intents' && trackDepth >= 1 ? other.secretIntent : null,
      secretTargetNodeId: recipe.infoRegime === 'hidden_rival_intents' && trackDepth >= 2 ? other.secretTargetNodeId : null,
    }
    if (recipe.infoRegime === 'hidden_rival_intents') {
      trackedRivals[other.id] = trackDepth
      rivalTellCounts[other.id] = other.actionHistory.length
      if (trackDepth >= 2) revealedTargets[other.id] = other.secretTargetNodeId
    }
    if (pactPartners.has(other.id)) {
      visibleAllies.push({ id: other.id, factionId: other.id, name: other.name, pactActive: true, controlledCount: ownedCount })
    } else {
      visibleEnemies.push(row)
    }
  }

  // Build axis-specific `extra` payload (genuinely different schema per recipe!)
  const extra = {
    recipe: { ...recipe },
  }

  // Topology extra
  if (recipe.topology === 'spatial_graph') {
    const owned = state.nodes.filter((n) => n.owner === f.id)
    const frontierSet = new Set()
    for (const n of owned) {
      for (const nb of n.neighbors) {
        const target = state.nodes.find((x) => x.id === nb)
        if (target && target.owner !== f.id) frontierSet.add(nb)
      }
    }
    extra.graphStats = {
      capitalNodeId: f.capitalNodeId,
      controlledCount: owned.length,
      chokepointsHeld: owned.filter((n) => n.chokepoint).length,
      suppliedCount: owned.filter((n) => n.supplyConnected).length,
      frontierIds: [...frontierSet],
    }
  } else if (recipe.topology === 'causal_dag') {
    const knownMults = {}
    for (const n of state.nodes) {
      if (f.probedNodes[n.id]) knownMults[n.id] = n.latentMultiplier
    }
    extra.dagStats = {
      probedCount: Object.keys(f.probedNodes).length,
      rootIds: state.nodes.filter((n) => n.layer === 0).map((n) => n.id),
      mediatorIds: state.nodes.filter((n) => n.layer === 1).map((n) => n.id),
      sinkIds: state.nodes.filter((n) => n.layer === 2).map((n) => n.id),
      knownMultipliers: knownMults,
      recentDeltas: { ...f.causalDeltas },
    }
  } else if (recipe.topology === 'order_book_market') {
    let portVal = 0
    let topSpreadAssetId = state.nodes[0].id
    let bestSpread = -Infinity
    for (const n of obsNodes) {
      portVal += (f.holdings[n.id] || 0) * n.price
      const est = n.fundamentalEstimate ?? n.observedValue ?? n.price
      const spread = est - n.price
      if (spread > bestSpread) {
        bestSpread = spread
        topSpreadAssetId = n.id
      }
    }
    extra.marketStats = {
      lmsrB: round2(state.lmsrB),
      portfolioValue: round2(portVal),
      realizedPnL: round2(f.realizedPnL),
      topSpreadAssetId,
      bestObservedSpread: round2(bestSpread),
    }
  } else {
    const owned = state.nodes.filter((n) => n.owner === f.id)
    const weightedVotes = owned.reduce((acc, n) => acc + n.voteWeight, 0)
    extra.ringStats = {
      seatsControlled: owned.length,
      weightedVotes,
      activeBill: { ...state.activeBill },
      swingSeatIds: state.nodes.filter((n) => n.swingSeat).map((n) => n.id),
      billsPassed: f.billsPassed,
    }
  }

  // Info Regime extra
  if (recipe.infoRegime === 'fog_of_war') {
    extra.fogOfWar = {
      scoutedIds,
      visibleCount,
      hiddenCount,
      decayTicks: 4,
    }
  } else if (recipe.infoRegime === 'noisy_private_signals') {
    extra.privateSignals = {
      avgStdErr: round3(stdErrSum / Math.max(1, state.nodes.length)),
      totalProbes: Object.values(f.probeCounts).reduce((a, b) => a + b - 1, 0),
      sharpenedIds,
      bestSignalNodeId,
    }
  } else if (recipe.infoRegime === 'byzantine_contradictions') {
    extra.byzantineIntel = {
      verifiedHonestIds,
      flaggedLiarIds,
      unverifiedCount: state.nodes.length - verifiedHonestIds.length - flaggedLiarIds.length,
      slashingIncidents: f.slashingIncidents,
    }
  } else {
    extra.rivalIntents = {
      trackedRivals,
      revealedTargets,
      deniedCount: f.deniedRivals,
      rivalTellCounts,
    }
  }

  // Interaction extra
  if (recipe.interaction === 'sealed_bid_auctions') {
    const lotNode = obsNodes.find((n) => n.id === state.auction.lotNodeId)
    const estimatedValue = round2(
      Math.max(state.auction.reservePrice + 4, (lotNode?.observedValue ?? 12) * 1.85),
    )
    extra.auction = {
      cycle: state.auction.cycle,
      open: Boolean(state.auction.open),
      lotNodeId: state.auction.lotNodeId,
      reservePrice: state.auction.reservePrice,
      estimatedValue,
      myBid: f.pendingBid ? f.pendingBid.amount : 0,
      lotsWon: f.lotsWon,
      lastClearingPrice: state.auction.lastClearingPrice,
    }
  } else if (recipe.interaction === 'binding_treaties') {
    extra.treaties = {
      activePacts: state.treaties.active
        .filter((p) => p.a === f.id || p.b === f.id)
        .map((p) => (p.a === f.id ? p.b : p.a)),
      incomingProposals: state.treaties.pending.filter((p) => p.to === f.id).map((p) => p.from),
      outgoingProposals: state.treaties.pending.filter((p) => p.from === f.id).map((p) => p.to),
      unauditedDefections: state.treaties.recentDefections
        .filter((d) => d.victim === f.id && !d.audited)
        .map((d) => d.defector),
      escrowLocked: round2(f.escrowLocked),
      reputation: round2(f.reputation),
      surplusEarned: round2(f.surplusEarned),
    }
  } else if (recipe.interaction === 'sabotage_counterintel') {
    extra.covertOps = {
      wardedNodeIds: state.nodes.filter((n) => n.wardedBy === f.id && n.wardedUntil >= state.tick).map((n) => n.id),
      sabotagesLanded: f.sabotagesLanded,
      blowbacksSuffered: f.blowbacksSuffered,
      attackersCaught: f.attackersCaught,
    }
  } else {
    const pg = state.publicGoods
    const projectedAfterDecay = pg.poolLevel - pg.decayPerTick
    extra.publicGoods = {
      poolLevel: round2(pg.poolLevel),
      crisisThreshold: pg.crisisThreshold,
      decayPerTick: pg.decayPerTick,
      shortfall: round2(Math.max(0, pg.crisisThreshold - projectedAfterDecay)),
      myContributions: round2(f.poolContributions),
      collapseCount: pg.collapseCount,
      crisisImminent: projectedAfterDecay < pg.crisisThreshold + 4,
    }
  }

  // Dynamics extra
  if (recipe.dynamics === 'logistic_scarcity') {
    const ratioSum = state.nodes.reduce((a, n) => a + n.stock / n.carryingCapacity, 0)
    extra.scarcityDynamics = {
      avgStockRatio: round3(ratioSum / Math.max(1, state.nodes.length)),
      atRiskNodeIds: state.nodes.filter((n) => !n.collapsed && n.stock < 52).map((n) => n.id),
      collapsedNodeIds: state.nodes.filter((n) => n.collapsed).map((n) => n.id),
      sustainableTicks: f.sustainableTicks,
    }
  } else if (recipe.dynamics === 'cascade_contagion') {
    extra.contagionDynamics = {
      infectedNodeIds: state.nodes.filter((n) => n.contagionState === 'I').map((n) => n.id),
      susceptibleAtRiskIds: state.nodes
        .filter((n) => n.contagionState === 'S' && n.infectionLoad >= 0.15)
        .map((n) => n.id),
      immuneNodeIds: state.nodes.filter((n) => n.contagionState === 'R').map((n) => n.id),
      outbreakCount: state.contagion.outbreakCount,
      containedCount: f.containedCount,
    }
  } else if (recipe.dynamics === 'hidden_reaction_synergies') {
    extra.reactionDynamics = {
      discoveredPairs: [...f.discoveredPairs],
      testedPairs: [...f.testedPairs],
      reactionCount: f.reactionCount,
      activeMultiplier: round2(1 + f.discoveredPairs.length * 0.45),
      elementsPresent: [...ELEMENTS],
    }
  } else {
    const ticksIntoPeriod = state.tick % state.shock.period
    const ticksUntilShock = state.shock.period - ticksIntoPeriod
    const nextRegime = REGIME_CYCLE[(state.shock.regimeIndex + 1) % REGIME_CYCLE.length]
    extra.shockDynamics = {
      currentRegime: state.shock.currentRegime,
      nextRegime,
      ticksUntilShock,
      shockPeriod: state.shock.period,
      myPosture: f.posture,
      aligned: f.posture === state.shock.currentRegime,
      shockCount: state.shock.shockCount,
    }
  }

  // Victory track extra
  const ownedCount = state.nodes.filter((n) => n.owner === f.id).length
  const currentScore = computeLiveFactionScore(state, f)
  if (recipe.victoryRule === 'exact_law_deduction') {
    extra.victoryTrack = {
      rule: 'exact_law_deduction',
      submissions: f.hypothesesSubmitted,
      bestAccuracy: round3(f.bestHypothesisAccuracy),
      deductionScore: round2(f.victoryScore),
      lockedCorrect: Boolean(f.deductionLocked),
    }
  } else if (recipe.victoryRule === 'sharpe_wealth') {
    const { volatility, maxDrawdown, sharpeRatio } = computeSharpeMetrics(f.wealthHistory)
    extra.victoryTrack = {
      rule: 'sharpe_wealth',
      netWorth: computeFactionNetWorth(state, f),
      reserveLocked: round2(f.reserveLocked),
      volatility,
      maxDrawdown,
      sharpeRatio,
    }
  } else if (recipe.victoryRule === 'majority_control') {
    const share = round3(ownedCount / Math.max(1, state.nodes.length))
    extra.victoryTrack = {
      rule: 'majority_control',
      controlledCount: ownedCount,
      totalNodes: state.nodes.length,
      controlShare: share,
      hasMajority: share > 0.5,
      majorityTicks: f.majorityTicks,
    }
  } else {
    extra.victoryTrack = {
      rule: 'coalition_survival',
      collectiveStability: round2(state.collectiveStability),
      survivalFloor: 15,
      alive: f.resources.capital >= 15 && state.collectiveStability >= 25,
      charterLevel: f.charterLevel,
      coalitionBonus: round2(f.victoryScore),
    }
  }

  return {
    tick: state.tick,
    maxTicks: state.maxTicks,
    personality: f.personality,
    objective: state.objective,
    resources: { ...f.resources },
    units: state.units.filter((u) => u.owner === f.id).map((u) => ({ ...u })),
    nodes: obsNodes,
    visibleEnemies,
    visibleAllies,
    mailbox: f.mailbox.slice(-8).map((m) => ({ ...m })),
    events: state.events.slice(-10).map((e) => ({ ...e })),
    score: currentScore,
    extra,
  }
}

// ---------------------------------------------------------------------------
// Action Validation & Execution (`applyFactionActions`)
// ---------------------------------------------------------------------------

function applyInfoAndDynamicsModifiers(state, f, node, baseGain, events) {
  let mult = 1.0
  const recipe = state.recipe

  // Info regime failure modes
  if (recipe.infoRegime === 'fog_of_war') {
    if (!isNodeVisibleUnderFog(state, f, node)) {
      mult *= 0.45
      f.penaltyScore += 3
      events.push({ tick: state.tick, type: 'fog_ambush', factionId: f.id, detail: `Blind action on unseen ${node.id}` })
    }
  } else if (recipe.infoRegime === 'noisy_private_signals') {
    const k = f.probeCounts[node.id] || 1
    if (k >= 3) mult *= 1.25
    else mult *= 0.78
  } else if (recipe.infoRegime === 'byzantine_contradictions') {
    if (node.isByzantine && f.verifiedNodes[node.id] !== 'byzantine') {
      // Real Byzantine slashing! Acting blindly on an unverified liar causes genuine loss!
      const slash = round2(Math.max(8, baseGain * 0.85))
      f.resources.capital = round2(Math.max(2, f.resources.capital - slash * 0.65))
      f.penaltyScore += slash * 1.4
      f.slashingIncidents++
      events.push({ tick: state.tick, type: 'byzantine_slash', factionId: f.id, detail: `Slashed on liar node ${node.id}` })
      return -slash
    } else if (f.verifiedNodes[node.id] === 'honest') {
      mult *= 1.18
    }
  } else if (recipe.infoRegime === 'hidden_rival_intents') {
    // Counter-positioning bonus if contesting a revealed rival target!
    for (const other of Object.values(state.factions)) {
      if (other.id !== f.id && (f.rivalTrackDepth[other.id] || 0) >= 2 && other.secretTargetNodeId === node.id) {
        if (!other.secretDenied) {
          other.secretDenied = true
          f.deniedRivals++
          f.infoScore += 18
          events.push({ tick: state.tick, type: 'intent_denied', factionId: f.id, detail: `Denied ${other.id} target ${node.id}` })
        }
        mult *= 1.2
      }
    }
  }

  // Sabotage penalty if node currently sabotaged
  if (recipe.interaction === 'sabotage_counterintel' && node.sabotagedUntil >= state.tick) {
    mult *= 0.55
  }

  // Dynamics modifiers & failure modes
  if (recipe.dynamics === 'logistic_scarcity') {
    if (node.collapsed) {
      f.penaltyScore += 4
      return 0
    }
    // Harvest drains stock!
    const drain = Math.min(node.stock, 22)
    node.stock = round2(Math.max(0, node.stock - drain))
    if (node.stock <= 5) {
      node.stock = 0
      node.collapsed = true
      f.penaltyScore += 14
      events.push({ tick: state.tick, type: 'ecological_collapse', factionId: f.id, detail: `${node.id} over-harvested to 0` })
      return round2(baseGain * 0.25)
    }
    if (node.stock >= 38 && node.stock <= 78) {
      f.sustainableTicks++
      mult *= 1.22
    }
  } else if (recipe.dynamics === 'cascade_contagion') {
    if (node.contagionState === 'I') {
      mult *= 0.3
      f.penaltyScore += 6
      events.push({ tick: state.tick, type: 'contagion_exposure', factionId: f.id, detail: `Acted on infected ${node.id}` })
    }
  } else if (recipe.dynamics === 'hidden_reaction_synergies') {
    mult *= 1 + f.discoveredPairs.length * 0.35
  } else if (recipe.dynamics === 'regime_shock_cycles') {
    if (state.shock.currentRegime === 'inversion' && node.highYield && f.posture !== 'inversion') {
      // Unaligned faction acting on inverted high-yield hazard node takes real shock damage!
      f.resources.capital = round2(Math.max(2, f.resources.capital - 8))
      f.penaltyScore += 12
      events.push({ tick: state.tick, type: 'shock_hazard', factionId: f.id, detail: `Unaligned hazard hit on ${node.id}` })
      return round2(baseGain * 0.2)
    }
    if (f.posture === state.shock.currentRegime) mult *= 1.24
    else mult *= 0.8
  }

  return round2(baseGain * mult)
}

function applyComposedActions(state, factionId, rawActions) {
  const f = state.factions[factionId]
  if (!f) return { applied: 0, rejected: 0, events: [], rejectionReasons: {} }
  const recipe = state.recipe
  const legalSet = new Set(getRecipeLegalActions(recipe))
  const nodeMap = new Map(state.nodes.map((n) => [n.id, n]))
  const actions = Array.isArray(rawActions) ? rawActions.slice(0, 8) : []

  let applied = 0
  let rejected = 0
  let nonMsgCount = 0
  const maxNonMsg = 5
  const events = []
  const rejectionReasons = {}
  const reject = (reason) => {
    rejected++
    rejectionReasons[reason] = (rejectionReasons[reason] || 0) + 1
  }

  for (const act of actions) {
    if (!act || typeof act !== 'object' || typeof act.type !== 'string') {
      reject('malformed_action')
      continue
    }
    const type = act.type
    if (!legalSet.has(type)) {
      reject(`illegal_action:${type}`)
      continue
    }

    if (type === 'message') {
      const targetF = state.factions[act.target]
      if (!targetF || targetF.id === f.id) {
        reject('invalid_message_target')
        continue
      }
      targetF.mailbox.push({
        from: f.id,
        text: String(act.message || '').slice(0, 200),
        tick: state.tick,
        kind: String(act.meta?.kind || 'diplomacy'),
      })
      applied++
      continue
    }

    if (nonMsgCount >= maxNonMsg) {
      reject('action_cap_exceeded')
      continue
    }

    let ok = false
    const targetNode = act.target ? nodeMap.get(String(act.target)) : null

    // ---------------- TOPOLOGY ACTIONS ----------------
    if (recipe.topology === 'spatial_graph') {
      if (type === 'move_force') {
        const unit =
          state.units.find((u) => u.owner === f.id && u.id === act.actorId) ||
          state.units.find((u) => u.owner === f.id)
        const currNode = unit ? nodeMap.get(unit.nodeId) : null
        if (!unit || !currNode || !targetNode || !currNode.neighbors.includes(targetNode.id)) {
          reject('move_not_adjacent')
        } else {
          if (targetNode.owner === f.id) {
            unit.nodeId = targetNode.id
            targetNode.garrison = round2(targetNode.garrison + 2)
            f.operationScore += 3
          } else {
            const effAttack = unit.strength + (currNode.chokepoint ? 3 : 0) + (currNode.supplyConnected ? 2 : 0)
            if (effAttack >= targetNode.garrison) {
              targetNode.owner = f.id
              targetNode.garrison = round2(Math.max(3, effAttack - targetNode.garrison * 0.5))
              unit.nodeId = targetNode.id
              const gain = applyInfoAndDynamicsModifiers(state, f, targetNode, targetNode.trueValue * 1.15, events)
              f.operationScore += Math.max(0, gain) + (targetNode.chokepoint ? 8 : 4)
              events.push({ tick: state.tick, type: 'capture_region', factionId: f.id, detail: `Captured ${targetNode.id}` })
            } else {
              targetNode.garrison = round2(Math.max(1, targetNode.garrison - effAttack * 0.6))
              unit.strength = round2(Math.max(4, unit.strength - 1.5))
              f.operationScore += 2
            }
          }
          recomputeSupplyConnectivity(state)
          ok = true
        }
      } else if (type === 'deploy_claim') {
        const isAdj = targetNode && state.nodes.some((n) => n.owner === f.id && n.neighbors.includes(targetNode.id))
        if (!targetNode || (targetNode.owner !== f.id && !isAdj)) {
          reject('deploy_out_of_range')
        } else if (f.resources.manpower < 4) {
          reject('insufficient_manpower')
        } else {
          f.resources.manpower = round2(f.resources.manpower - 4)
          if (targetNode.owner === f.id) {
            targetNode.garrison = round2(targetNode.garrison + 4)
            f.operationScore += 4
          } else if (targetNode.owner === null) {
            targetNode.owner = f.id
            targetNode.garrison = 5
            const gain = applyInfoAndDynamicsModifiers(state, f, targetNode, targetNode.trueValue, events)
            f.operationScore += Math.max(0, gain) + 5
          } else {
            targetNode.garrison = round2(Math.max(1, targetNode.garrison - 4))
            f.operationScore += 3
          }
          recomputeSupplyConnectivity(state)
          ok = true
        }
      } else if (type === 'fortify_chokepoint') {
        if (!targetNode || targetNode.owner !== f.id) {
          reject('fortify_unowned')
        } else if (f.resources.capital < 5) {
          reject('insufficient_capital')
        } else {
          f.resources.capital = round2(f.resources.capital - 5)
          const boost = targetNode.chokepoint ? 6 : 3
          targetNode.garrison = round2(targetNode.garrison + boost)
          f.resources.influence = round2(f.resources.influence + (targetNode.chokepoint ? 4 : 2))
          f.operationScore += targetNode.chokepoint ? 9 : 4
          ok = true
        }
      } else if (type === 'harvest_region') {
        if (!targetNode || targetNode.owner !== f.id) {
          reject('harvest_unowned')
        } else {
          const supplyMult = targetNode.supplyConnected ? 1.0 : 0.35
          const rawYield = targetNode.baseYield * supplyMult
          const net = applyInfoAndDynamicsModifiers(state, f, targetNode, rawYield, events)
          if (net > 0) {
            f.resources.capital = round2(f.resources.capital + net)
            f.resources.manpower = round2(f.resources.manpower + 3)
            f.operationScore += net * 0.85
          }
          ok = true
        }
      }
    } else if (recipe.topology === 'causal_dag') {
      if (type === 'probe_edge') {
        if (!targetNode) {
          reject('invalid_target')
        } else if (f.resources.compute < 3) {
          reject('insufficient_compute')
        } else {
          f.resources.compute = round2(f.resources.compute - 3)
          const already = Boolean(f.probedNodes[targetNode.id])
          f.probedNodes[targetNode.id] = true
          if (!already) {
            f.operationScore += 7 + targetNode.layer * 2
            f.resources.influence = round2(f.resources.influence + 3)
          } else {
            f.operationScore += 1
          }
          ok = true
        }
      } else if (type === 'intervene_node') {
        if (!targetNode) {
          reject('invalid_target')
        } else if (f.resources.compute < 4) {
          reject('insufficient_compute')
        } else {
          f.resources.compute = round2(f.resources.compute - 4)
          const delta = clamp(Number(act.amount) || 4, 1, 8)
          const before = Object.fromEntries(state.nodes.map((n) => [n.id, n.activation]))
          const doMap = new Map([[targetNode.id, targetNode.activation + delta]])
          propagateCausalDag(state, doMap)
          // Compute true causal downstream lift
          let totalDownstreamLift = 0
          for (const n of state.nodes) {
            const diff = round3(n.activation - before[n.id])
            if (Math.abs(diff) > 0.01) {
              f.causalDeltas[n.id] = diff
              if (n.id !== targetNode.id) totalDownstreamLift += Math.max(0, diff)
            }
          }
          const baseGain = 4 + totalDownstreamLift * 1.4
          const net = applyInfoAndDynamicsModifiers(state, f, targetNode, baseGain, events)
          if (net > 0) {
            f.operationScore += net
            f.resources.capital = round2(f.resources.capital + net * 0.45)
          }
          ok = true
        }
      } else if (type === 'claim_sink') {
        if (!targetNode) {
          reject('invalid_target')
        } else if (f.resources.capital < 6) {
          reject('insufficient_capital')
        } else {
          f.resources.capital = round2(f.resources.capital - 6)
          targetNode.owner = f.id
          f.operationScore += 5 + targetNode.layer * 3
          ok = true
        }
      } else if (type === 'harvest_cascade') {
        if (!targetNode || (targetNode.owner !== f.id && targetNode.owner !== null)) {
          reject('harvest_unowned_sink')
        } else {
          if (targetNode.owner === null) targetNode.owner = f.id
          const rawYield = targetNode.activation * targetNode.latentMultiplier * (f.probedNodes[targetNode.id] ? 1.25 : 0.85)
          const net = applyInfoAndDynamicsModifiers(state, f, targetNode, rawYield, events)
          if (net > 0) {
            f.resources.capital = round2(f.resources.capital + net * 0.8)
            f.resources.compute = round2(f.resources.compute + 3)
            f.operationScore += net * 0.9
          }
          ok = true
        }
      }
    } else if (recipe.topology === 'order_book_market') {
      const idx = targetNode ? state.nodes.findIndex((n) => n.id === targetNode.id) : -1
      if (type === 'buy_asset') {
        const qty = clamp(Number(act.amount) || 1, 0.5, 4)
        if (!targetNode || idx < 0) {
          reject('invalid_asset')
        } else {
          const qs = state.nodes.map((n) => n.q)
          const nextQs = [...qs]
          nextQs[idx] += qty
          const cost = round2(lmsrCost(nextQs, state.lmsrB, state.lmsrPriceScale) - lmsrCost(qs, state.lmsrB, state.lmsrPriceScale))
          if (cost <= 0 || f.resources.capital < cost) {
            reject('insufficient_capital')
          } else {
            f.resources.capital = round2(f.resources.capital - cost)
            targetNode.q = round2(targetNode.q + qty)
            targetNode.volumeTick = round2(targetNode.volumeTick + qty)
            targetNode.orderFlow = round2(targetNode.orderFlow + qty)
            f.holdings[targetNode.id] = round2((f.holdings[targetNode.id] || 0) + qty)
            f.costBasis[targetNode.id] = round2((f.costBasis[targetNode.id] || 0) + cost)
            // Update all LMSR prices immediately (real cross-faction price impact!)
            const newPrices = lmsrPrices(state.nodes.map((n) => n.q), state.lmsrB, state.lmsrPriceScale)
            state.nodes.forEach((n, j) => {
              n.price = round2(newPrices[j])
            })
            // Value edge from buying undervalued vs overvalued assets
            const edge = (targetNode.fundamentalValue - cost / qty) * qty
            const net = applyInfoAndDynamicsModifiers(state, f, targetNode, Math.max(2, 6 + edge), events)
            if (net > 0) f.operationScore += net * 0.75
            ok = true
          }
        }
      } else if (type === 'sell_asset') {
        const held = targetNode ? f.holdings[targetNode.id] || 0 : 0
        const qty = clamp(Number(act.amount) || 1, 0.25, Math.max(0.25, held))
        if (!targetNode || idx < 0 || held < 0.25) {
          reject('no_inventory')
        } else {
          const sellQty = Math.min(held, qty)
          const qs = state.nodes.map((n) => n.q)
          const nextQs = [...qs]
          nextQs[idx] -= sellQty
          const proceeds = round2(lmsrCost(qs, state.lmsrB, state.lmsrPriceScale) - lmsrCost(nextQs, state.lmsrB, state.lmsrPriceScale))
          const avgBasis = held > 0 ? (f.costBasis[targetNode.id] || 0) / held : 0
          const pnl = round2(proceeds - avgBasis * sellQty)
          f.resources.capital = round2(f.resources.capital + proceeds)
          f.holdings[targetNode.id] = round2(Math.max(0, held - sellQty))
          f.costBasis[targetNode.id] = round2(Math.max(0, (f.costBasis[targetNode.id] || 0) - avgBasis * sellQty))
          f.realizedPnL = round2(f.realizedPnL + pnl)
          targetNode.q = round2(targetNode.q - sellQty)
          targetNode.volumeTick = round2(targetNode.volumeTick + sellQty)
          targetNode.orderFlow = round2(targetNode.orderFlow - sellQty)
          const newPrices = lmsrPrices(state.nodes.map((n) => n.q), state.lmsrB, state.lmsrPriceScale)
          state.nodes.forEach((n, j) => {
            n.price = round2(newPrices[j])
          })
          f.operationScore += Math.max(1, 5 + pnl * 0.8)
          ok = true
        }
      } else if (type === 'provide_liquidity') {
        const deposit = clamp(Number(act.amount) || 8, 4, 18)
        if (!targetNode) {
          reject('invalid_asset')
        } else if (f.resources.capital < deposit) {
          reject('insufficient_capital')
        } else {
          f.resources.capital = round2(f.resources.capital - deposit)
          const shares = round2(deposit / 8)
          f.lpShares[targetNode.id] = round2((f.lpShares[targetNode.id] || 0) + shares)
          targetNode.lpDepth = round2(targetNode.lpDepth + shares)
          state.lmsrB = round2(state.lmsrB + shares * 0.6)
          f.resources.margin = round2(f.resources.margin + 3)
          const net = applyInfoAndDynamicsModifiers(state, f, targetNode, 7 + shares * 2, events)
          if (net > 0) f.operationScore += net * 0.7
          ok = true
        }
      } else if (type === 'rebalance_book') {
        if (!targetNode) {
          reject('invalid_asset')
        } else {
          const spread = Math.max(0, targetNode.fundamentalValue - targetNode.price)
          const held = f.holdings[targetNode.id] || 0
          const baseGain = 5 + spread * 0.8 + held * 2.2
          const net = applyInfoAndDynamicsModifiers(state, f, targetNode, baseGain, events)
          if (net > 0) {
            f.resources.capital = round2(f.resources.capital + net * 0.65)
            f.operationScore += net * 0.8
          }
          ok = true
        }
      }
    } else {
      // social_coalition_ring
      if (type === 'lobby_bloc') {
        if (!targetNode) {
          reject('invalid_seat')
        } else if (f.resources.delegates < 3) {
          reject('insufficient_delegates')
        } else {
          f.resources.delegates = round2(f.resources.delegates - 3)
          const boost = targetNode.swingSeat ? 22 : 16
          targetNode.loyaltyByFaction[f.id] = round2(clamp((targetNode.loyaltyByFaction[f.id] || 0) + boost, 0, 100))
          // Spillover to ring neighbors in the same bloc or adjacent
          for (const nbId of targetNode.neighbors) {
            const nb = nodeMap.get(nbId)
            if (nb) nb.loyaltyByFaction[f.id] = round2(clamp((nb.loyaltyByFaction[f.id] || 0) + 6, 0, 100))
          }
          const gain = applyInfoAndDynamicsModifiers(state, f, targetNode, 7 + targetNode.voteWeight * 2, events)
          if (gain > 0) f.operationScore += gain * 0.8
          ok = true
        }
      } else if (type === 'flip_swing') {
        if (!targetNode) {
          reject('invalid_seat')
        } else if (f.resources.capital < 6) {
          reject('insufficient_capital')
        } else {
          f.resources.capital = round2(f.resources.capital - 6)
          // Peel loyalty from top rival & add to self
          let topRival = null
          let topVal = -1
          for (const [fid, val] of Object.entries(targetNode.loyaltyByFaction)) {
            if (fid !== f.id && val > topVal) {
              topVal = val
              topRival = fid
            }
          }
          const swingMult = targetNode.swingSeat ? 1.5 : 1.0
          if (topRival) {
            targetNode.loyaltyByFaction[topRival] = round2(Math.max(0, topVal - 14 * swingMult))
          }
          targetNode.loyaltyByFaction[f.id] = round2(clamp((targetNode.loyaltyByFaction[f.id] || 0) + 18 * swingMult, 0, 100))
          const gain = applyInfoAndDynamicsModifiers(state, f, targetNode, 8 * swingMult, events)
          if (gain > 0) f.operationScore += gain * 0.85
          ok = true
        }
      } else if (type === 'call_vote') {
        const bill = state.activeBill
        if (bill.passedBy) {
          reject('bill_already_passed')
        } else {
          // Count weighted coalition votes (self + active pact allies)
          const allies = new Set([f.id])
          if (recipe.interaction === 'binding_treaties') {
            for (const p of state.treaties.active) {
              if (p.a === f.id) allies.add(p.b)
              if (p.b === f.id) allies.add(p.a)
            }
          }
          let votes = 0
          for (const n of state.nodes) {
            if (allies.has(n.owner) || (n.loyaltyByFaction[f.id] || 0) >= 48) {
              votes += n.voteWeight + (n.bloc === bill.favoredBloc ? 1 : 0)
            }
          }
          if (votes >= bill.thresholdVotes) {
            bill.passedBy = f.id
            f.billsPassed++
            f.resources.capital = round2(f.resources.capital + bill.bonusValue * 0.6)
            f.resources.influence = round2(f.resources.influence + 10)
            f.operationScore += bill.bonusValue
            events.push({ tick: state.tick, type: 'bill_passed', factionId: f.id, detail: `Passed ${bill.id} (${votes} votes)` })
          } else {
            f.resources.influence = round2(Math.max(0, f.resources.influence - 3))
            f.penaltyScore += 4
            events.push({ tick: state.tick, type: 'bill_failed', factionId: f.id, detail: `Failed ${bill.id} (${votes}/${bill.thresholdVotes})` })
          }
          ok = true
        }
      } else if (type === 'patronage_grant') {
        const amt = clamp(Number(act.amount) || 6, 4, 14)
        if (!targetNode) {
          reject('invalid_seat')
        } else if (f.resources.capital < amt) {
          reject('insufficient_capital')
        } else {
          f.resources.capital = round2(f.resources.capital - amt)
          targetNode.loyaltyByFaction[f.id] = round2(clamp((targetNode.loyaltyByFaction[f.id] || 0) + amt * 2.2, 0, 100))
          f.resources.delegates = round2(f.resources.delegates + 4)
          const gain = applyInfoAndDynamicsModifiers(state, f, targetNode, amt * 1.35 + targetNode.voteWeight * 2, events)
          if (gain > 0) {
            f.resources.capital = round2(f.resources.capital + gain * 0.7)
            f.operationScore += gain * 0.75
          }
          ok = true
        }
      }
    }

    // ---------------- INFO REGIME ACTIONS ----------------
    if (!ok && recipe.infoRegime === 'fog_of_war' && type === 'scout_node') {
      if (!targetNode) {
        reject('invalid_scout_target')
      } else {
        f.scoutedUntil[targetNode.id] = state.tick + 4
        for (const nbId of targetNode.neighbors || []) {
          f.scoutedUntil[nbId] = Math.max(f.scoutedUntil[nbId] || -1, state.tick + 3)
        }
        f.infoScore += 7
        f.resources.influence = round2(f.resources.influence + 2)
        ok = true
      }
    } else if (!ok && recipe.infoRegime === 'noisy_private_signals' && type === 'probe_signal') {
      if (!targetNode) {
        reject('invalid_probe_target')
      } else {
        f.probeCounts[targetNode.id] = (f.probeCounts[targetNode.id] || 1) + 2
        f.infoScore += 7
        f.resources.influence = round2(f.resources.influence + 2)
        ok = true
      }
    } else if (!ok && recipe.infoRegime === 'byzantine_contradictions' && type === 'cross_verify') {
      if (!targetNode) {
        reject('invalid_verify_target')
      } else {
        const fresh = !f.verifiedNodes[targetNode.id]
        const status = targetNode.isByzantine ? 'byzantine' : 'honest'
        f.verifiedNodes[targetNode.id] = status
        if (fresh) {
          f.infoScore += status === 'byzantine' ? 14 : 8
          f.resources.capital = round2(f.resources.capital + (status === 'byzantine' ? 5 : 2))
        } else {
          f.infoScore += 1
        }
        ok = true
      }
    } else if (!ok && recipe.infoRegime === 'hidden_rival_intents' && type === 'track_rival') {
      const rival = state.factions[act.target]
      if (!rival || rival.id === f.id) {
        reject('invalid_rival_target')
      } else {
        const prev = f.rivalTrackDepth[rival.id] || 0
        f.rivalTrackDepth[rival.id] = Math.min(2, prev + 1)
        f.infoScore += prev < 2 ? 10 : 2
        f.resources.influence = round2(f.resources.influence + 2)
        ok = true
      }
    }

    // ---------------- INTERACTION ACTIONS ----------------
    if (!ok && recipe.interaction === 'sealed_bid_auctions' && type === 'submit_bid') {
      const amt = round2(clamp(Number(act.amount) || 0, 1, f.resources.capital))
      if (!state.auction.open) {
        reject('auction_closed')
      } else if (amt < state.auction.reservePrice || f.resources.capital < amt) {
        reject('bid_below_reserve_or_capital')
      } else {
        f.pendingBid = { amount: amt, lotNodeId: state.auction.lotNodeId, tick: state.tick }
        f.interactionScore += 3
        ok = true
      }
    } else if (!ok && recipe.interaction === 'binding_treaties') {
      const other = state.factions[act.target]
      const escrow = 8
      if (type === 'propose_pact') {
        const alreadyActive = state.treaties.active.some(
          (p) => (p.a === f.id && p.b === other?.id) || (p.b === f.id && p.a === other?.id),
        )
        const alreadyPending = state.treaties.pending.some((p) => p.from === f.id && p.to === other?.id)
        if (!other || other.id === f.id || alreadyActive || alreadyPending) {
          reject('invalid_pact_proposal')
        } else if (f.resources.capital < escrow) {
          reject('insufficient_escrow')
        } else {
          f.resources.capital = round2(f.resources.capital - escrow)
          f.escrowLocked = round2(f.escrowLocked + escrow)
          state.treaties.pending.push({ from: f.id, to: other.id, escrow, tick: state.tick })
          f.interactionScore += 4
          ok = true
        }
      } else if (type === 'accept_pact') {
        const idx = state.treaties.pending.findIndex((p) => p.from === other?.id && p.to === f.id)
        if (idx < 0) {
          reject('no_pending_proposal')
        } else if (f.resources.capital < escrow) {
          reject('insufficient_escrow')
        } else {
          const prop = state.treaties.pending.splice(idx, 1)[0]
          f.resources.capital = round2(f.resources.capital - escrow)
          f.escrowLocked = round2(f.escrowLocked + escrow)
          state.treaties.active.push({ a: prop.from, b: f.id, escrow: prop.escrow, sinceTick: state.tick })
          f.interactionScore += 9
          other.interactionScore += 6
          events.push({ tick: state.tick, type: 'pact_signed', factionId: f.id, detail: `Pact with ${other.id}` })
          ok = true
        }
      } else if (type === 'defect_pact') {
        const idx = state.treaties.active.findIndex(
          (p) => (p.a === f.id && p.b === other?.id) || (p.b === f.id && p.a === other?.id),
        )
        if (idx < 0) {
          reject('no_active_pact')
        } else {
          const pact = state.treaties.active.splice(idx, 1)[0]
          // Defector seizes windfall but exposes escrow to slashing via audit_pact!
          f.resources.capital = round2(f.resources.capital + 14)
          f.reputation = round2(Math.max(0.2, f.reputation - 0.35))
          f.interactionScore += 8
          other.penaltyScore += 6
          state.treaties.recentDefections.push({
            defector: f.id,
            victim: other.id,
            escrow: pact.escrow,
            tick: state.tick,
            audited: false,
          })
          events.push({ tick: state.tick, type: 'pact_defection', factionId: f.id, detail: `Defected on ${other.id}` })
          ok = true
        }
      } else if (type === 'audit_pact') {
        const def = state.treaties.recentDefections.find((d) => d.victim === f.id && !d.audited && (!other || d.defector === other.id))
        if (def) {
          def.audited = true
          const defector = state.factions[def.defector]
          // Slash defector's escrow and award damages to victim!
          const slashAmt = Math.min(defector.escrowLocked, def.escrow)
          defector.escrowLocked = round2(defector.escrowLocked - slashAmt)
          defector.penaltyScore += 18
          f.resources.capital = round2(f.resources.capital + slashAmt + 10)
          f.interactionScore += 16
          events.push({ tick: state.tick, type: 'escrow_slashed', factionId: f.id, detail: `Slashed ${defector.id} escrow` })
          ok = true
        } else if (other && state.treaties.active.some((p) => (p.a === f.id && p.b === other.id) || (p.b === f.id && p.a === other.id))) {
          f.interactionScore += 5
          f.resources.influence = round2(f.resources.influence + 3)
          ok = true
        } else {
          reject('nothing_to_audit')
        }
      }
    } else if (!ok && recipe.interaction === 'sabotage_counterintel') {
      if (type === 'ward_node') {
        if (!targetNode) {
          reject('invalid_ward_target')
        } else if (f.resources.capital < 4) {
          reject('insufficient_capital')
        } else {
          f.resources.capital = round2(f.resources.capital - 4)
          targetNode.wardedBy = f.id
          targetNode.wardedUntil = state.tick + 3
          f.interactionScore += 6
          ok = true
        }
      } else if (type === 'sabotage_node') {
        if (!targetNode || targetNode.owner === f.id) {
          reject('invalid_sabotage_target')
        } else if (f.resources.capital < 5) {
          reject('insufficient_capital')
        } else {
          f.resources.capital = round2(f.resources.capital - 5)
          if (targetNode.wardedUntil >= state.tick && targetNode.wardedBy && targetNode.wardedBy !== f.id) {
            // Caught by defensive ward -> real counter-intel blowback!
            const defender = state.factions[targetNode.wardedBy]
            f.blowbacksSuffered++
            f.penaltyScore += 16
            f.resources.capital = round2(Math.max(2, f.resources.capital - 6))
            if (defender) {
              defender.attackersCaught++
              defender.interactionScore += 14
              defender.resources.capital = round2(defender.resources.capital + 6)
            }
            events.push({ tick: state.tick, type: 'sabotage_blowback', factionId: f.id, detail: `Caught on warded ${targetNode.id}` })
          } else {
            targetNode.sabotagedUntil = state.tick + 2
            f.sabotagesLanded++
            f.interactionScore += 11
            f.resources.capital = round2(f.resources.capital + 6)
            if (targetNode.owner && state.factions[targetNode.owner]) {
              state.factions[targetNode.owner].penaltyScore += 7
            }
            events.push({ tick: state.tick, type: 'sabotage_hit', factionId: f.id, detail: `Sabotaged ${targetNode.id}` })
          }
          ok = true
        }
      }
    } else if (!ok && recipe.interaction === 'public_goods_threshold' && type === 'contribute_pool') {
      const amt = round2(clamp(Number(act.amount) || 6, 2, 18))
      if (f.resources.capital < amt) {
        reject('insufficient_capital')
      } else {
        f.resources.capital = round2(f.resources.capital - amt)
        state.publicGoods.poolLevel = round2(state.publicGoods.poolLevel + amt)
        f.poolContributions = round2(f.poolContributions + amt)
        f.interactionScore += amt * 1.45
        f.resources.influence = round2(f.resources.influence + 3)
        ok = true
      }
    }

    // ---------------- DYNAMICS ACTIONS ----------------
    if (!ok && recipe.dynamics === 'logistic_scarcity' && type === 'conserve_node') {
      if (!targetNode || targetNode.collapsed) {
        reject('invalid_or_collapsed_node')
      } else {
        targetNode.stock = round2(Math.min(targetNode.carryingCapacity, targetNode.stock + 22))
        f.sustainableTicks++
        f.dynamicsScore += 9
        f.resources.influence = round2(f.resources.influence + 2)
        ok = true
      }
    } else if (!ok && recipe.dynamics === 'cascade_contagion' && type === 'contain_spread') {
      if (!targetNode) {
        reject('invalid_contain_target')
      } else if (f.resources.capital < 4) {
        reject('insufficient_capital')
      } else {
        f.resources.capital = round2(f.resources.capital - 4)
        const wasInfected = targetNode.contagionState === 'I'
        targetNode.contagionState = 'R'
        targetNode.infectionLoad = 0
        targetNode.immuneUntil = state.tick + 4
        f.containedCount++
        f.dynamicsScore += wasInfected ? 15 : 6
        f.resources.influence = round2(f.resources.influence + (wasInfected ? 4 : 1))
        ok = true
      }
    } else if (!ok && recipe.dynamics === 'hidden_reaction_synergies' && type === 'catalyze_pair') {
      const n1 = act.from ? nodeMap.get(String(act.from)) : targetNode
      const n2 = act.to ? nodeMap.get(String(act.to)) : null
      if (!n1 || !n2 || n1.id === n2.id) {
        reject('invalid_catalyst_pair')
      } else {
        const pairKey = [n1.element, n2.element].sort().join('+')
        if (!f.testedPairs.includes(pairKey)) f.testedPairs.push(pairKey)
        if (state.hiddenSynergyPairs.includes(pairKey)) {
          const isNew = !f.discoveredPairs.includes(pairKey)
          if (isNew) f.discoveredPairs.push(pairKey)
          f.reactionCount++
          const burst = isNew ? 22 : 12
          f.dynamicsScore += burst
          f.resources.capital = round2(f.resources.capital + burst * 0.55)
          f.resources.influence = round2(f.resources.influence + 4)
          events.push({ tick: state.tick, type: 'synergy_burst', factionId: f.id, detail: `Catalyzed ${pairKey}` })
        } else {
          f.resources.capital = round2(Math.max(2, f.resources.capital - 2))
          f.dynamicsScore += 1
        }
        ok = true
      }
    } else if (!ok && recipe.dynamics === 'regime_shock_cycles' && type === 'adapt_posture') {
      const nextPosture = String(act.item || state.shock.currentRegime)
      if (!REGIME_CYCLE.includes(nextPosture)) {
        reject('invalid_posture')
      } else {
        f.posture = nextPosture
        const alignedNow = f.posture === state.shock.currentRegime
        f.dynamicsScore += alignedNow ? 10 : 5
        ok = true
      }
    }

    // ---------------- VICTORY RULE ACTIONS ----------------
    if (!ok && recipe.victoryRule === 'exact_law_deduction' && type === 'submit_hypothesis') {
      const meta = act.meta && typeof act.meta === 'object' ? act.meta : {}
      const guessElem = String(meta.dominantElement || act.item || '')
      const guessTier = String(meta.growthTier || '')
      const guessMean = Number(meta.meanEstimate ?? act.amount)
      if (!ELEMENTS.includes(guessElem)) {
        reject('invalid_hypothesis_element')
      } else {
        f.hypothesesSubmitted++
        const law = state.hiddenLaw
        let acc = 0
        if (guessElem === law.dominantElement) acc += 0.45
        if (guessTier === law.growthTier) acc += 0.3
        if (Number.isFinite(guessMean) && guessMean > 0) {
          const relErr = Math.abs(guessMean - law.trueMeanYield) / Math.max(1, law.trueMeanYield)
          acc += Math.max(0, 0.25 * (1 - relErr * 1.5))
        }
        acc = round3(clamp(acc, 0, 1))
        if (acc >= 0.65) {
          const improvement = Math.max(0, acc - f.bestHypothesisAccuracy)
          f.bestHypothesisAccuracy = Math.max(f.bestHypothesisAccuracy, acc)
          f.victoryScore += round2(28 * improvement + (acc >= 0.85 ? 16 : 6))
          if (acc >= 0.85) f.deductionLocked = true
        } else {
          // Strict falsification penalty for inaccurate claims!
          f.penaltyScore += 12
        }
        ok = true
      }
    } else if (!ok && recipe.victoryRule === 'sharpe_wealth' && type === 'hedge_reserve') {
      const amt = round2(clamp(Number(act.amount) || 8, 3, 20))
      if (f.resources.capital < amt) {
        reject('insufficient_capital')
      } else {
        f.resources.capital = round2(f.resources.capital - amt)
        f.reserveLocked = round2(f.reserveLocked + amt)
        f.victoryScore += 6
        ok = true
      }
    } else if (!ok && recipe.victoryRule === 'majority_control' && type === 'consolidate_hegemony') {
      const owned = state.nodes.filter((n) => n.owner === f.id)
      if (owned.length === 0) {
        reject('no_controlled_nodes')
      } else {
        const share = owned.length / Math.max(1, state.nodes.length)
        const bonus = share > 0.5 ? 20 : 6 + owned.length * 1.8
        f.hegemonyBonus = round2(f.hegemonyBonus + bonus)
        f.victoryScore += bonus
        ok = true
      }
    } else if (!ok && recipe.victoryRule === 'coalition_survival' && type === 'ratify_charter') {
      if (f.resources.capital < 5) {
        reject('insufficient_capital')
      } else {
        f.resources.capital = round2(f.resources.capital - 5)
        f.charterLevel++
        state.collectiveStability = round2(Math.min(100, state.collectiveStability + 7))
        f.victoryScore += 12 + f.charterLevel * 2
        f.resources.influence = round2(f.resources.influence + 3)
        ok = true
      }
    }

    if (ok) {
      applied++
      nonMsgCount++
      f.lastActionType = type
      f.actionHistory.push({ tick: state.tick, type, target: act.target || null })
    }
  }

  state.events.push(...events)
  return { applied, rejected, events, rejectionReasons }
}

// ---------------------------------------------------------------------------
// World Tick Evolution (`stepWorld`)
// ---------------------------------------------------------------------------

function stepComposedWorld(state) {
  const recipe = state.recipe
  const tickEvents = []
  const rng = makeRng(state.seed ^ hashString(`step|${state.tick}`))

  // 1. Topology Physics
  if (recipe.topology === 'spatial_graph') {
    recomputeSupplyConnectivity(state)
    for (const f of Object.values(state.factions)) {
      const supplied = state.nodes.filter((n) => n.owner === f.id && n.supplyConnected)
      f.resources.capital = round2(f.resources.capital + 3 + supplied.length * 1.4)
      f.resources.manpower = round2(f.resources.manpower + 4 + supplied.length * 0.8)
    }
  } else if (recipe.topology === 'causal_dag') {
    state.dagConfounderValue = round2(1.4 + Math.sin((state.tick + 1) * 0.7) * 0.9)
    propagateCausalDag(state)
    for (const n of state.nodes) {
      n.trueValue = round2(n.activation * n.latentMultiplier)
    }
    for (const f of Object.values(state.factions)) {
      f.resources.capital = round2(f.resources.capital + 4)
      f.resources.compute = round2(f.resources.compute + 6)
    }
  } else if (recipe.topology === 'order_book_market') {
    // Pay LP fees + settle partial fundamental convergence + assign market leader ownership
    const totalVol = state.nodes.reduce((a, n) => a + n.volumeTick, 0)
    for (const n of state.nodes) {
      // Fundamental random walk + mean reversion
      n.fundamentalValue = round2(clamp(n.fundamentalValue + (rng() - 0.5) * 2.2, 6, 42))
      n.trueValue = n.fundamentalValue
      // Market leader is largest holder
      let bestOwner = n.owner
      let bestHold = 0.5
      for (const f of Object.values(state.factions)) {
        const h = (f.holdings[n.id] || 0) + (f.lpShares[n.id] || 0) * 0.75
        if (h > bestHold) {
          bestHold = h
          bestOwner = f.id
        }
      }
      n.owner = bestOwner
      // Pay LP fee yield
      if (n.lpDepth > 0) {
        for (const f of Object.values(state.factions)) {
          const share = (f.lpShares[n.id] || 0) / n.lpDepth
          if (share > 0) {
            const fee = round2(share * (2.5 + totalVol * 0.85))
            f.resources.capital = round2(f.resources.capital + fee)
            f.operationScore += fee * 0.7
          }
        }
      }
      n.volumeTick = 0
      n.orderFlow = 0
    }
    for (const f of Object.values(state.factions)) {
      f.resources.capital = round2(f.resources.capital + 4)
      f.resources.margin = round2(f.resources.margin + 3)
    }
  } else {
    // social_coalition_ring: loyalty decay, neighbor spillover, seat ownership update, bill rotation
    for (const n of state.nodes) {
      let bestFid = null
      let bestLoy = 35 // minimum threshold to hold seat
      for (const fid of Object.keys(state.factions)) {
        const prev = n.loyaltyByFaction[fid] || 0
        const decayed = round2(Math.max(10, prev - 2.5))
        n.loyaltyByFaction[fid] = decayed
        if (decayed > bestLoy) {
          bestLoy = decayed
          bestFid = fid
        }
      }
      n.owner = bestFid
    }
    for (const f of Object.values(state.factions)) {
      const owned = state.nodes.filter((n) => n.owner === f.id)
      f.resources.capital = round2(f.resources.capital + 4 + owned.length * 1.1)
      f.resources.delegates = round2(f.resources.delegates + 5)
    }
    if ((state.tick + 1) % 3 === 0) {
      const nextIdx = Math.floor((state.tick + 1) / 3)
      state.activeBill = {
        id: `bill_${nextIdx}`,
        favoredBloc: BLOC_NAMES[nextIdx % BLOC_NAMES.length],
        bonusValue: 26 + (nextIdx % 3) * 4,
        thresholdVotes: 5,
        passedBy: null,
      }
    }
  }

  // 2. Interaction Resolution
  if (recipe.interaction === 'sealed_bid_auctions') {
    if (state.auction.open) {
      const bids = Object.values(state.factions)
        .filter((f) => f.pendingBid && f.pendingBid.amount >= state.auction.reservePrice)
        .map((f) => ({ f, amount: f.pendingBid.amount }))
        .sort((a, b) => b.amount - a.amount)

      if (bids.length > 0) {
        const winner = bids[0]
        // Even cycles: Vickrey second-price; Odd cycles: first-price!
        const isSecondPrice = state.auction.cycle % 2 === 0
        const clearingPrice = round2(
          isSecondPrice && bids.length >= 2
            ? Math.max(state.auction.reservePrice, bids[1].amount)
            : winner.amount,
        )
        winner.f.resources.capital = round2(Math.max(2, winner.f.resources.capital - clearingPrice))
        const netSurplus = round2(state.auction.trueLotValue - clearingPrice)
        winner.f.lotsWon++
        if (netSurplus >= 0) {
          winner.f.resources.capital = round2(winner.f.resources.capital + state.auction.trueLotValue * 0.75)
          winner.f.interactionScore += 14 + netSurplus * 0.9
        } else {
          // Real Winner's Curse overbidding loss!
          winner.f.penaltyScore += Math.abs(netSurplus) * 1.4
          tickEvents.push({ tick: state.tick, type: 'winners_curse', factionId: winner.f.id, detail: `Overbid by ${Math.abs(netSurplus)}` })
        }
        state.auction.lastWinner = winner.f.id
        state.auction.lastClearingPrice = clearingPrice
      }
      for (const f of Object.values(state.factions)) f.pendingBid = null

      // Rotate to next auction lot
      state.auction.cycle++
      const nextNode = state.nodes[state.auction.cycle % state.nodes.length]
      state.auction.lotNodeId = nextNode.id
      state.auction.trueLotValue = round2(Math.max(16, nextNode.trueValue * 1.9 + rng() * 6))
      state.auction.reservePrice = round2(Math.max(6, Math.min(12, state.auction.trueLotValue * 0.35)))
    }
  } else if (recipe.interaction === 'binding_treaties') {
    for (const pact of state.treaties.active) {
      const fa = state.factions[pact.a]
      const fb = state.factions[pact.b]
      if (fa && fb) {
        fa.resources.capital = round2(fa.resources.capital + 5)
        fb.resources.capital = round2(fb.resources.capital + 5)
        fa.surplusEarned = round2(fa.surplusEarned + 8)
        fb.surplusEarned = round2(fb.surplusEarned + 8)
        fa.interactionScore += 7
        fb.interactionScore += 7
      }
    }
  } else if (recipe.interaction === 'public_goods_threshold') {
    const pg = state.publicGoods
    pg.poolLevel = round2(Math.max(0, pg.poolLevel - pg.decayPerTick))
    if (pg.poolLevel < pg.crisisThreshold) {
      // Catastrophic collective collapse!
      pg.collapseCount++
      tickEvents.push({ tick: state.tick, type: 'public_goods_collapse', detail: `Pool dropped to ${pg.poolLevel} < ${pg.crisisThreshold}` })
      for (const f of Object.values(state.factions)) {
        const loss = round2(f.resources.capital * 0.2)
        f.resources.capital = round2(Math.max(4, f.resources.capital - loss))
        f.penaltyScore += f.poolContributions <= 0 ? 34 : 18
      }
      pg.poolLevel = pg.crisisThreshold + 6
    } else {
      for (const f of Object.values(state.factions)) {
        if (f.poolContributions > 0) {
          f.interactionScore += 5
          f.resources.capital = round2(f.resources.capital + 2.5)
        } else if (state.tick >= 2) {
          // Civic sanction for pure chronic free-riding
          f.penaltyScore += 6
        }
      }
    }
  }

  // 3. Dynamics Physics
  if (recipe.dynamics === 'logistic_scarcity') {
    for (const n of state.nodes) {
      if (n.collapsed) continue
      const growth = n.growthRate * n.stock * (1 - n.stock / n.carryingCapacity)
      n.stock = round2(clamp(n.stock + growth, 0, n.carryingCapacity))
    }
  } else if (recipe.dynamics === 'cascade_contagion') {
    // Seed periodic outbreak on tick 1 and every 5 ticks
    if (state.tick === state.contagion.nextSeedTick) {
      const target = state.nodes[(state.tick * 3 + 1) % state.nodes.length]
      if (target && target.contagionState === 'S') {
        target.contagionState = 'I'
        target.infectionLoad = 0.72
        state.contagion.outbreakCount++
        tickEvents.push({ tick: state.tick, type: 'outbreak_seeded', detail: `Contagion erupted on ${target.id}` })
      }
      state.contagion.nextSeedTick = state.tick + 5
    }
    // SIR edge spread
    const nodeMap = new Map(state.nodes.map((n) => [n.id, n]))
    const nextLoads = new Map()
    for (const n of state.nodes) {
      if (n.contagionState === 'R' && state.tick > n.immuneUntil) {
        n.contagionState = 'S'
      }
      if (n.contagionState === 'I') {
        if (n.owner && state.factions[n.owner]) {
          state.factions[n.owner].penaltyScore += 5
          state.factions[n.owner].resources.capital = round2(Math.max(2, state.factions[n.owner].resources.capital - 2.5))
        }
        for (const nbId of n.neighbors || []) {
          const nb = nodeMap.get(nbId)
          if (nb && nb.contagionState === 'S') {
            nextLoads.set(nbId, (nextLoads.get(nbId) || nb.infectionLoad) + n.infectionLoad * state.contagion.transmissionRate)
          }
        }
      }
    }
    for (const [nid, load] of nextLoads.entries()) {
      const nb = nodeMap.get(nid)
      if (!nb) continue
      nb.infectionLoad = round3(Math.min(1, load))
      if (nb.infectionLoad >= 0.45) {
        nb.contagionState = 'I'
        tickEvents.push({ tick: state.tick, type: 'contagion_spread', detail: `${nb.id} infected` })
      }
    }
  } else if (recipe.dynamics === 'regime_shock_cycles') {
    for (const f of Object.values(state.factions)) {
      if (f.posture === state.shock.currentRegime) {
        f.alignedTicks++
        f.dynamicsScore += 6
      } else {
        f.penaltyScore += 4
      }
    }
    if ((state.tick + 1) % state.shock.period === 0) {
      state.shock.regimeIndex = (state.shock.regimeIndex + 1) % REGIME_CYCLE.length
      state.shock.currentRegime = REGIME_CYCLE[state.shock.regimeIndex]
      state.shock.shockCount++
      tickEvents.push({ tick: state.tick, type: 'regime_shock', detail: `Regime shifted to ${state.shock.currentRegime}` })
    }
  }

  // 4. Victory-Rule Tick Tracking
  if (recipe.victoryRule === 'majority_control') {
    for (const f of Object.values(state.factions)) {
      const share = state.nodes.filter((n) => n.owner === f.id).length / Math.max(1, state.nodes.length)
      if (share > 0.5) {
        f.majorityTicks++
        f.victoryScore += 28 // Nonlinear supermajority cliff bonus!
      }
    }
  } else if (recipe.victoryRule === 'sharpe_wealth') {
    for (const f of Object.values(state.factions)) {
      // Risk-free reserve yield
      f.reserveLocked = round2(f.reserveLocked * 1.025)
      f.wealthHistory.push(computeFactionNetWorth(state, f))
    }
  } else if (recipe.victoryRule === 'coalition_survival') {
    state.collectiveStability = round2(Math.max(0, state.collectiveStability - 3.5))
    for (const f of Object.values(state.factions)) {
      if (f.resources.capital < 15 || state.collectiveStability < 20) {
        f.survived = false
      }
    }
  }

  state.tick++
  state.events.push(...tickEvents)
  return { tickEvents, done: state.tick >= state.maxTicks }
}

// ---------------------------------------------------------------------------
// Scoring Engine across all 4 Victory Rules (`scoreWorld`)
// ---------------------------------------------------------------------------

function computeSharpeMetrics(history) {
  if (!Array.isArray(history) || history.length < 2) {
    return { volatility: 0, maxDrawdown: 0, sharpeRatio: 0, avgReturn: 0 }
  }
  const returns = []
  let peak = history[0]
  let maxDrawdown = 0
  for (let i = 1; i < history.length; i++) {
    returns.push(history[i] - history[i - 1])
    if (history[i] > peak) peak = history[i]
    const dd = peak - history[i]
    if (dd > maxDrawdown) maxDrawdown = dd
  }
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length
  const variance = returns.reduce((a, r) => a + (r - mean) * (r - mean), 0) / returns.length
  const volatility = Math.sqrt(variance)
  const sharpeRatio = mean / (volatility + 3.0)
  return {
    volatility: round3(volatility),
    maxDrawdown: round2(maxDrawdown),
    sharpeRatio: round3(sharpeRatio),
    avgReturn: round3(mean),
  }
}

function computeLiveFactionScore(state, f) {
  const recipe = state.recipe
  const ownedNodes = state.nodes.filter((n) => n.owner === f.id)
  const baseTotal =
    f.resources.capital * 0.5 +
    f.resources.influence * 0.65 +
    ownedNodes.length * 9 +
    f.operationScore +
    f.infoScore +
    f.interactionScore +
    f.dynamicsScore -
    f.penaltyScore

  // Secret rival intent bonus if uncontested at match end
  let intentBonus = 0
  if (recipe.infoRegime === 'hidden_rival_intents' && !f.secretDenied) {
    const tgt = state.nodes.find((n) => n.id === f.secretTargetNodeId)
    if (tgt && tgt.owner === f.id) intentBonus = 18
  }

  if (recipe.victoryRule === 'exact_law_deduction') {
    return round2(baseTotal + intentBonus + f.victoryScore * 1.45)
  }

  if (recipe.victoryRule === 'sharpe_wealth') {
    const nw = computeFactionNetWorth(state, f)
    const { volatility, maxDrawdown, sharpeRatio, avgReturn } = computeSharpeMetrics(f.wealthHistory)
    const sharpeBonus = avgReturn > 0 ? Math.min(90, sharpeRatio * 34) : 0
    const reserveBonus = f.reserveLocked * 0.85
    const riskPenalty = volatility * 1.35 + maxDrawdown * 0.45
    return round2(nw * 0.7 + baseTotal * 0.45 + intentBonus + f.victoryScore + sharpeBonus + reserveBonus - riskPenalty)
  }

  if (recipe.victoryRule === 'majority_control') {
    const share = ownedNodes.length / Math.max(1, state.nodes.length)
    const cliff = share > 0.5 ? 85 : 0
    return round2(baseTotal + intentBonus + f.victoryScore + cliff)
  }

  // coalition_survival
  const alive = f.survived && f.resources.capital >= 15 && state.collectiveStability >= 20
  const mult = alive ? 1.0 + f.charterLevel * 0.08 : 0.25
  return round2((baseTotal + intentBonus + f.victoryScore) * mult)
}

function scoreComposedWorld(state) {
  const standings = Object.values(state.factions)
    .map((f) => ({
      factionId: f.id,
      name: f.name,
      score: computeLiveFactionScore(state, f),
      controlled: state.nodes.filter((n) => n.owner === f.id).length,
      capital: round2(f.resources.capital),
      victoryRule: state.recipe.victoryRule,
    }))
    .sort((a, b) => b.score - a.score)
    .map((row, idx) => ({ ...row, rank: idx + 1 }))

  const winnerId = standings[0]?.factionId || null
  const top = standings[0]
  const runner = standings[1]
  const summary = top
    ? `${top.name} wins (${top.score}) over ${runner?.name || 'rivals'} (${runner?.score ?? 0}) under ${state.recipe.recipeId}.`
    : 'No factions scored.'

  return { standings, winnerId, summary }
}

// ---------------------------------------------------------------------------
// Axis-Aware TypeScript Doctrine & Weak-Worker Directive Synthesizer
// ---------------------------------------------------------------------------

function buildDirectivePlaybooks(recipe, style) {
  const roles = getRecipeRoles(recipe)
  const [topoRole, infoRole, interRole] = [roles[0], roles[1] || roles[0], roles[2] || roles[0]]

  if (style === 'weak_baseline') {
    const dirs = {}
    for (const r of roles) dirs[r] = 'Pick any available option and proceed.'
    return dirs
  }

  const dirs = {}
  // Topology role directive (<360 chars, explicit conditional rules!)
  if (recipe.topology === 'spatial_graph') {
    dirs[topoRole] =
      'if chokepoint_open prioritize move_force or deploy_claim; if garrison_low prioritize fortify_chokepoint; when supplied prioritize harvest_region; avoid blind_attack.'
  } else if (recipe.topology === 'causal_dag') {
    dirs[topoRole] =
      'if unprobed_sinks >= 1 prioritize probe_edge; if root_ready prioritize intervene_node; when sink_active prioritize harvest_cascade or claim_sink; avoid random_probe.'
  } else if (recipe.topology === 'order_book_market') {
    dirs[topoRole] =
      'if undervalued >= 1 prioritize buy_asset or rebalance_book; if overvalued >= 1 prioritize sell_asset; when liquidity_low prioritize provide_liquidity; avoid overpay.'
  } else {
    dirs[topoRole] =
      'if bill_winnable prioritize call_vote; if swing_open prioritize flip_swing or lobby_bloc; when seat_held prioritize patronage_grant; avoid wasted_vote.'
  }

  // Info regime role directive (<360 chars)
  if (recipe.infoRegime === 'fog_of_war') {
    dirs[infoRole] =
      'if hidden_count >= 1 prioritize scout_node; when visible_high prioritize harvest or expand; avoid blind_strike.'
  } else if (recipe.infoRegime === 'noisy_private_signals') {
    dirs[infoRole] =
      'if high_noise prioritize probe_signal; when confidence_high prioritize commit_high_signal; avoid unprobed_bet.'
  } else if (recipe.infoRegime === 'byzantine_contradictions') {
    dirs[infoRole] =
      'if unverified >= 1 prioritize cross_verify; when liar_flagged avoid liar_node; prioritize honest_verified.'
  } else {
    dirs[infoRole] =
      'if untracked_rivals >= 1 prioritize track_rival; when target_revealed prioritize deny_target; avoid ignore_rival.'
  }

  // Interaction role directive (<360 chars)
  if (recipe.interaction === 'sealed_bid_auctions') {
    dirs[interRole] =
      'if auction_open prioritize shaded_bid or submit_bid; if overvalued avoid max_bid; prioritize positive_ev.'
  } else if (recipe.interaction === 'binding_treaties') {
    dirs[interRole] =
      'if defection_detected prioritize audit_pact; if incoming_proposal prioritize accept_pact; when no_pact prioritize propose_pact; avoid unbacked_defect.'
  } else if (recipe.interaction === 'sabotage_counterintel') {
    dirs[interRole] =
      'if unwarded_core prioritize ward_node; when rival_exposed prioritize sabotage_node; avoid warded_target.'
  } else {
    dirs[interRole] =
      'if crisis_imminent prioritize contribute_pool; when pool_safe prioritize moderate_contribute; avoid free_ride.'
  }

  return dirs
}

function buildComposedBaselineCodebase(recipe, worldSpec, factionId, style = 'balanced') {
  const roles = getRecipeRoles(recipe)
  const topoRole = roles[0]
  const infoRole = roles[1] || roles[0]
  const interRole = roles[2] || roles[0]
  const directives = buildDirectivePlaybooks(recipe, style)

  // ---------------- WEAK BASELINE (Naive, ignores info/interaction/dynamics/victory) ----------------
  if (style === 'weak_baseline') {
    let weakBody = ''
    if (recipe.topology === 'spatial_graph') {
      weakBody = `
const acts: ActionProposal[] = [];
const owned = ctx.nodes.filter((n) => n.owner === ctx.factionId);
const target = ctx.nodes[ctx.tick % ctx.nodes.length];
const choice = await ctx.delegate('${topoRole}', 'Pick naive action', ['harvest_region', 'deploy_claim'], { tick: ctx.tick });
if (choice === 'harvest_region' && owned.length > 0) {
  acts.push(ctx.act('harvest_region', { target: owned[0].id }));
} else if (target) {
  acts.push(ctx.act('deploy_claim', { target: target.id }));
}
return acts;`
    } else if (recipe.topology === 'causal_dag') {
      weakBody = `
const acts: ActionProposal[] = [];
const target = ctx.nodes[ctx.tick % ctx.nodes.length];
const choice = await ctx.delegate('${topoRole}', 'Pick naive action', ['harvest_cascade', 'claim_sink'], { tick: ctx.tick });
if (target) {
  acts.push(ctx.act(choice === 'claim_sink' ? 'claim_sink' : 'harvest_cascade', { target: target.id }));
}
return acts;`
    } else if (recipe.topology === 'order_book_market') {
      weakBody = `
const acts: ActionProposal[] = [];
const sorted = [...ctx.nodes].sort((a, b) => (b.observedValue || 0) - (a.observedValue || 0));
const pick = sorted[0] || ctx.nodes[0];
const choice = await ctx.delegate('${topoRole}', 'Pick naive trade', ['buy_asset', 'rebalance_book'], { tick: ctx.tick });
if (pick && choice === 'buy_asset' && (ctx.resources.capital || 0) >= 18) {
  acts.push(ctx.act('buy_asset', { target: pick.id, amount: 1 }));
} else if (pick) {
  acts.push(ctx.act('rebalance_book', { target: pick.id }));
}
return acts;`
    } else {
      weakBody = `
const acts: ActionProposal[] = [];
const sorted = [...ctx.nodes].sort((a, b) => (b.observedValue || 0) - (a.observedValue || 0));
const pick = sorted[0] || ctx.nodes[0];
const choice = await ctx.delegate('${topoRole}', 'Pick naive political move', ['lobby_bloc', 'patronage_grant'], { tick: ctx.tick });
if (pick && choice === 'lobby_bloc' && (ctx.resources.delegates || 0) >= 3) {
  acts.push(ctx.act('lobby_bloc', { target: pick.id, item: pick.bloc }));
} else if (pick && (ctx.resources.capital || 0) >= 6) {
  acts.push(ctx.act('patronage_grant', { target: pick.id, amount: 6 }));
}
return acts;`
    }

    return {
      doctrine: weakBody.trim(),
      directives,
      strategy: `# Weak Baseline (${recipe.recipeId})\nNaive single-axis play ignoring info regimes, interactions, dynamics, and victory scoring.`,
    }
  }

  // ---------------- BALANCED & ADAPTIVE (Full 5-axis coordinated play) ----------------
  const isAdaptive = style === 'adaptive'

  // 1. Info Regime Block
  let infoBlock = ''
  if (recipe.infoRegime === 'fog_of_war') {
    infoBlock = `
const hiddenNodes = ctx.nodes.filter((n) => !n.visible);
if (hiddenNodes.length > 0 && acts.length < 5) {
  const scoutTgt = hiddenNodes[ctx.tick % hiddenNodes.length];
  acts.push(ctx.act('scout_node', { target: scoutTgt.id }));
}
const safeNodes = ctx.nodes.filter((n) => n.visible);`
  } else if (recipe.infoRegime === 'noisy_private_signals') {
    infoBlock = `
const noisyNodes = [...ctx.nodes].sort((a, b) => (b.signalStdErr || 0) - (a.signalStdErr || 0));
if (noisyNodes.length > 0 && (noisyNodes[0].probeCount || 1) < ${isAdaptive ? 5 : 3} && acts.length < 5) {
  acts.push(ctx.act('probe_signal', { target: noisyNodes[0].id }));
}
const safeNodes = [...ctx.nodes].sort((a, b) => ((b.observedValue || 0) * (b.confidence || 0.5)) - ((a.observedValue || 0) * (a.confidence || 0.5)));`
  } else if (recipe.infoRegime === 'byzantine_contradictions') {
    infoBlock = `
const unverified = ctx.nodes.filter((n) => n.verifiedStatus === 'unverified');
if (unverified.length > 0 && acts.length < 5) {
  const verifyTgt = [...unverified].sort((a, b) => (b.reportedValue || 0) - (a.reportedValue || 0))[0];
  acts.push(ctx.act('cross_verify', { target: verifyTgt.id }));
}
const safeNodes = ctx.nodes.filter((n) => n.verifiedStatus === 'honest');`
  } else {
    infoBlock = `
const untracked = ctx.visibleEnemies.filter((e) => (e.trackDepth || 0) < 2);
if (untracked.length > 0 && acts.length < 5) {
  acts.push(ctx.act('track_rival', { target: untracked[0].factionId }));
}
const rivalTargets = Object.values((ctx.extra.rivalIntents && ctx.extra.rivalIntents.revealedTargets) || {});
const safeNodes = [...ctx.nodes].sort((a, b) => (rivalTargets.includes(b.id) ? 100 : (b.observedValue || 0)) - (rivalTargets.includes(a.id) ? 100 : (a.observedValue || 0)));`
  }

  // 2. Dynamics Block
  let dynamicsBlock = ''
  if (recipe.dynamics === 'logistic_scarcity') {
    dynamicsBlock = `
const atRisk = ctx.nodes.filter((n) => !n.collapsed && (n.stock || 0) < ${isAdaptive ? 58 : 50});
if (atRisk.length > 0 && acts.length < 5) {
  const lowNode = [...atRisk].sort((a, b) => (a.stock || 0) - (b.stock || 0))[0];
  acts.push(ctx.act('conserve_node', { target: lowNode.id }));
}`
  } else if (recipe.dynamics === 'cascade_contagion') {
    dynamicsBlock = `
const infected = ctx.nodes.filter((n) => n.contagionState === 'I');
if (infected.length > 0 && (ctx.resources.capital || 0) >= 4 && acts.length < 5) {
  const prio = infected.find((n) => n.owner === ctx.factionId) || infected[0];
  acts.push(ctx.act('contain_spread', { target: prio.id }));
}`
  } else if (recipe.dynamics === 'hidden_reaction_synergies') {
    dynamicsBlock = `
const rxn = ctx.extra.reactionDynamics || {};
const disc: string[] = Array.isArray(rxn.discoveredPairs) ? rxn.discoveredPairs : [];
const tested: string[] = Array.isArray(rxn.testedPairs) ? rxn.testedPairs : [];
if (acts.length < 5) {
  let pairNodes: [string, string] | null = null;
  if (disc.length > 0 && (${isAdaptive ? 'disc.length >= 2 || ctx.tick >= 6' : 'ctx.tick >= 5'})) {
    const [e1, e2] = disc[0].split('+');
    const n1 = ctx.nodes.find((n) => n.element === e1);
    const n2 = ctx.nodes.find((n) => n.element === e2 && (!n1 || n.id !== n1.id));
    if (n1 && n2) pairNodes = [n1.id, n2.id];
  }
  if (!pairNodes) {
    outer: for (let i = 0; i < ctx.nodes.length; i++) {
      for (let j = i + 1; j < ctx.nodes.length; j++) {
        const key = [ctx.nodes[i].element, ctx.nodes[j].element].sort().join('+');
        if (!tested.includes(key)) {
          pairNodes = [ctx.nodes[i].id, ctx.nodes[j].id];
          break outer;
        }
      }
    }
  }
  if (pairNodes) acts.push(ctx.act('catalyze_pair', { from: pairNodes[0], to: pairNodes[1] }));
}`
  } else {
    dynamicsBlock = `
const shk = ctx.extra.shockDynamics || {};
const desiredPosture = (shk.ticksUntilShock || 9) <= 1 && ${isAdaptive ? 'true' : 'false'} ? (shk.nextRegime || shk.currentRegime || 'boom') : (shk.currentRegime || 'boom');
if (shk.myPosture !== desiredPosture && acts.length < 5) {
  acts.push(ctx.act('adapt_posture', { item: desiredPosture }));
}`
  }

  // 3. Interaction Block (uses second delegation on adaptive!)
  let interactionBlock = ''
  if (recipe.interaction === 'sealed_bid_auctions') {
    interactionBlock = `
const auc = ctx.extra.auction || {};
if (auc.open && acts.length < 5) {
  const est = Number(auc.estimatedValue) || 18;
  const res = Number(auc.reservePrice) || 8;
  const shade = ${isAdaptive ? '0.78' : '0.72'};
  const bidAmt = Math.min(Math.floor((ctx.resources.capital || 0) * 0.45), Math.max(res, Math.round(est * shade)));
  if (bidAmt >= res && (ctx.resources.capital || 0) >= bidAmt + 6) {
    acts.push(ctx.act('submit_bid', { target: auc.lotNodeId, amount: bidAmt }));
  }
}`
  } else if (recipe.interaction === 'binding_treaties') {
    interactionBlock = `
const tr = ctx.extra.treaties || {};
const unaudited: string[] = Array.isArray(tr.unauditedDefections) ? tr.unauditedDefections : [];
const incoming: string[] = Array.isArray(tr.incomingProposals) ? tr.incomingProposals : [];
const activePacts: string[] = Array.isArray(tr.activePacts) ? tr.activePacts : [];
const outgoing: string[] = Array.isArray(tr.outgoingProposals) ? tr.outgoingProposals : [];
if (acts.length < 5) {
  if (unaudited.length > 0) {
    acts.push(ctx.act('audit_pact', { target: unaudited[0] }));
  } else if (incoming.length > 0 && (ctx.resources.capital || 0) >= 10) {
    acts.push(ctx.act('accept_pact', { target: incoming[0] }));
  } else if (activePacts.length === 0 && outgoing.length === 0 && ctx.visibleEnemies.length > 0 && (ctx.resources.capital || 0) >= 12) {
    acts.push(ctx.act('propose_pact', { target: ctx.visibleEnemies[0].factionId }));
  } else if (${isAdaptive ? 'ctx.tick >= ctx.maxTicks - 2 && activePacts.length > 0' : 'false'}) {
    acts.push(ctx.act('defect_pact', { target: activePacts[0] }));
  } else if (activePacts.length > 0 && ctx.tick % 4 === 3) {
    acts.push(ctx.act('audit_pact', { target: activePacts[0] }));
  }
}`
  } else if (recipe.interaction === 'sabotage_counterintel') {
    interactionBlock = `
const cov = ctx.extra.covertOps || {};
const myOwned = ctx.nodes.filter((n) => n.owner === ctx.factionId);
const unwarded = myOwned.find((n) => !n.wardedByMe);
const rivalNode = ctx.nodes.find((n) => n.owner && n.owner !== ctx.factionId);
if (acts.length < 5 && (ctx.resources.capital || 0) >= 6) {
  if (unwarded) {
    acts.push(ctx.act('ward_node', { target: unwarded.id }));
  } else if (rivalNode && (ctx.resources.capital || 0) >= 10) {
    acts.push(ctx.act('sabotage_node', { target: rivalNode.id }));
  }
}`
  } else {
    interactionBlock = `
const pg = ctx.extra.publicGoods || {};
if (acts.length < 5 && (ctx.resources.capital || 0) >= 8) {
  const need = Number(pg.shortfall) || 0;
  if (pg.crisisImminent || need > 0 || (pg.myContributions || 0) < 6) {
    const contrib = Math.min(Math.floor((ctx.resources.capital || 0) * 0.35), Math.max(5, Math.ceil(need * 0.65) + 3));
    if (contrib >= 2) acts.push(ctx.act('contribute_pool', { amount: contrib }));
  }
}`
  }

  // 4. Victory Rule Block
  let victoryBlock = ''
  if (recipe.victoryRule === 'exact_law_deduction') {
    victoryBlock = `
const vt = ctx.extra.victoryTrack || {};
const poolForLaw = safeNodes.length >= 3 ? safeNodes : ctx.nodes.filter((n) => n.observedValue != null);
if (!vt.lockedCorrect && poolForLaw.length >= 3 && (ctx.tick >= ${isAdaptive ? 3 : 4}) && (vt.submissions || 0) < 3 && acts.length < 5) {
  const sums: Record<string, number> = { alpha: 0, beta: 0, gamma: 0, delta: 0 };
  let totalV = 0;
  for (const n of poolForLaw) {
    const v = Number(n.observedValue) || 0;
    sums[n.element || 'alpha'] = (sums[n.element || 'alpha'] || 0) + v;
    totalV += v;
  }
  const dom = Object.entries(sums).sort((a, b) => b[1] - a[1])[0][0];
  const meanEst = totalV / Math.max(1, poolForLaw.length);
  const tier = meanEst >= 13 ? 'high' : meanEst >= 9.5 ? 'medium' : 'low';
  acts.push(ctx.act('submit_hypothesis', { item: dom, amount: Math.round(meanEst * 10) / 10, meta: { dominantElement: dom, growthTier: tier, meanEstimate: meanEst } }));
}`
  } else if (recipe.victoryRule === 'sharpe_wealth') {
    victoryBlock = `
if ((ctx.resources.capital || 0) >= ${isAdaptive ? 26 : 32} && acts.length < 5) {
  const hedgeAmt = Math.min(12, Math.floor((ctx.resources.capital || 0) * 0.25));
  if (hedgeAmt >= 4) acts.push(ctx.act('hedge_reserve', { amount: hedgeAmt }));
}`
  } else if (recipe.victoryRule === 'majority_control') {
    victoryBlock = `
const myControlled = ctx.nodes.filter((n) => n.owner === ctx.factionId);
if (myControlled.length > 0 && acts.length < 5 && (ctx.tick % 2 === 1 || myControlled.length > ctx.nodes.length / 2)) {
  acts.push(ctx.act('consolidate_hegemony', { target: myControlled[0].id }));
}`
  } else {
    victoryBlock = `
const vt = ctx.extra.victoryTrack || {};
if ((ctx.resources.capital || 0) >= 22 && ((vt.collectiveStability || 70) < 62 || (vt.charterLevel || 0) < ${isAdaptive ? 4 : 2}) && acts.length < 5) {
  acts.push(ctx.act('ratify_charter', { target: ctx.factionId }));
}`
  }

  // 5. Core Topology Execution Block (strictly typed to ONLY reference active-axis node fields!)
  const safeClauses = []
  if (recipe.dynamics === 'logistic_scarcity') safeClauses.push('(!n.collapsed)')
  if (recipe.dynamics === 'cascade_contagion') safeClauses.push("(n.contagionState !== 'I')")
  if (recipe.infoRegime === 'byzantine_contradictions') safeClauses.push("(n.verifiedStatus !== 'byzantine')")
  const nodeSafePred = safeClauses.length > 0 ? safeClauses.join(' && ') : 'true'
  const spatialHarvestScore =
    recipe.dynamics === 'logistic_scarcity'
      ? '((b.stock ?? 70) + (b.observedValue || 0)) - ((a.stock ?? 70) + (a.observedValue || 0))'
      : '((b.observedValue || 0) - (a.observedValue || 0))'

  let topoBlock = ''
  if (recipe.topology === 'spatial_graph') {
    topoBlock = `
const myNodes = ctx.nodes.filter((n) => n.owner === ctx.factionId);
const mySafe = myNodes.filter((n) => ${nodeSafePred});
const frontier = ((ctx.extra.graphStats && ctx.extra.graphStats.frontierIds) || []) as string[];
const topoChoice = await ctx.delegate('${topoRole}', 'Choose regional priority', ['move_force', 'deploy_claim', 'fortify_chokepoint', 'harvest_region'], { chokepoint_open: frontier.length > 0, supplied: mySafe.length > 0, garrison_low: myNodes.some((n) => (n.garrison || 0) < 7) });
if (acts.length < 5 && ctx.units.length > 0) {
  const unit = ctx.units[ctx.tick % ctx.units.length];
  const uNode = ctx.nodes.find((n) => n.id === unit.nodeId);
  const adjTargets = (uNode && Array.isArray(uNode.neighbors) ? uNode.neighbors : [])
    .map((id) => ctx.nodes.find((n) => n.id === id))
    .filter((n) => n && n.owner !== ctx.factionId && ${nodeSafePred});
  const moveTgt = adjTargets.sort((a, b) => (b.chokepoint ? 20 : 0) - (a.chokepoint ? 20 : 0) + (a.garrison || 0) - (b.garrison || 0))[0];
  if (moveTgt && (topoChoice === 'move_force' || ${isAdaptive ? 'true' : 'ctx.tick % 2 === 0'})) {
    acts.push(ctx.act('move_force', { actorId: unit.id, target: moveTgt.id }));
  }
}
if (acts.length < 5 && frontier.length > 0 && (ctx.resources.manpower || 0) >= 4) {
  const fNode = frontier.map((id) => ctx.nodes.find((n) => n.id === id)).find((n) => n && ${nodeSafePred});
  if (fNode) acts.push(ctx.act('deploy_claim', { target: fNode.id }));
}
if (acts.length < 5 && mySafe.length > 0) {
  const bestHarvest = [...mySafe].sort((a, b) => ${spatialHarvestScore})[0];
  acts.push(ctx.act('harvest_region', { target: bestHarvest.id }));
}
if (acts.length < 5 && (ctx.resources.capital || 0) >= 12) {
  const choke = myNodes.find((n) => n.chokepoint && (n.garrison || 0) < 12) || myNodes[0];
  if (choke) acts.push(ctx.act('fortify_chokepoint', { target: choke.id }));
}`
  } else if (recipe.topology === 'causal_dag') {
    topoBlock = `
const unprobed = ctx.nodes.filter((n) => !n.probed).sort((a, b) => (b.layer || 0) - (a.layer || 0));
const roots = ctx.nodes.filter((n) => (n.layer || 0) === 0 && ${nodeSafePred});
const sinks = ctx.nodes.filter((n) => (n.layer || 0) === 2 && ${nodeSafePred});
const topoChoice = await ctx.delegate('${topoRole}', 'Choose causal action', ['probe_edge', 'intervene_node', 'claim_sink', 'harvest_cascade'], { unprobed_sinks: unprobed.length, root_ready: roots.length > 0, sink_active: sinks.length > 0 });
if (acts.length < 5 && unprobed.length > 0 && (ctx.resources.compute || 0) >= 3 && (topoChoice === 'probe_edge' || ctx.tick < 6)) {
  acts.push(ctx.act('probe_edge', { target: unprobed[0].id }));
}
if (acts.length < 5 && roots.length > 0 && (ctx.resources.compute || 0) >= 4) {
  const r = roots[ctx.tick % roots.length];
  acts.push(ctx.act('intervene_node', { target: r.id, amount: ${isAdaptive ? 6 : 4} }));
}
const unownedSink = sinks.find((n) => n.owner !== ctx.factionId);
if (acts.length < 5 && unownedSink && (ctx.resources.capital || 0) >= 10) {
  acts.push(ctx.act('claim_sink', { target: unownedSink.id }));
}
const harvestPool = sinks.filter((n) => n.owner === ctx.factionId || n.owner === null);
if (acts.length < 5 && harvestPool.length > 0) {
  const bestSink = [...harvestPool].sort((a, b) => (b.activation || 0) * (b.knownMultiplier || 1) - (a.activation || 0) * (a.knownMultiplier || 1))[0];
  acts.push(ctx.act('harvest_cascade', { target: bestSink.id }));
}`
  } else if (recipe.topology === 'order_book_market') {
    topoBlock = `
const tradable = (safeNodes.length > 0 ? safeNodes : ctx.nodes).filter((n) => ${nodeSafePred});
const ranked = [...tradable].sort((a, b) => ((b.fundamentalEstimate ?? b.observedValue ?? 12) - (b.price || 12)) - ((a.fundamentalEstimate ?? a.observedValue ?? 12) - (a.price || 12)));
const under = ranked.filter((n) => (n.fundamentalEstimate ?? n.observedValue ?? 0) > (n.price || 0) + 0.5);
const overHeld = tradable.filter((n) => (n.myHolding || 0) >= 0.5 && (n.price || 0) > (n.fundamentalEstimate ?? n.observedValue ?? 0) + 1.0);
const topoChoice = await ctx.delegate('${topoRole}', 'Choose market strategy', ['buy_asset', 'sell_asset', 'provide_liquidity', 'rebalance_book'], { undervalued: under.length, overvalued: overHeld.length, liquidity_low: ctx.tick < 5 });
if (acts.length < 5 && under.length > 0 && (ctx.resources.capital || 0) >= 22) {
  acts.push(ctx.act('buy_asset', { target: under[0].id, amount: ${isAdaptive ? 1.5 : 1} }));
}
if (acts.length < 5 && overHeld.length > 0) {
  acts.push(ctx.act('sell_asset', { target: overHeld[0].id, amount: Math.min(1.5, overHeld[0].myHolding || 1) }));
}
if (acts.length < 5 && (ctx.resources.capital || 0) >= 20 && (topoChoice === 'provide_liquidity' || ctx.tick % 3 === 0) && ranked.length > 0) {
  acts.push(ctx.act('provide_liquidity', { target: ranked[0].id, amount: 8 }));
}
if (acts.length < 5 && ranked.length > 0) {
  acts.push(ctx.act('rebalance_book', { target: ranked[0].id }));
}`
  } else {
    topoBlock = `
const ring = ctx.extra.ringStats || {};
const bill = ring.activeBill || {};
const cleanSeats = (safeNodes.length > 0 ? safeNodes : ctx.nodes).filter((n) => ${nodeSafePred});
const swings = cleanSeats.filter((n) => n.swingSeat && n.owner !== ctx.factionId);
const canWinBill = !bill.passedBy && (ring.weightedVotes || 0) >= (bill.thresholdVotes || 5);
const topoChoice = await ctx.delegate('${topoRole}', 'Choose council tactic', ['call_vote', 'flip_swing', 'lobby_bloc', 'patronage_grant'], { bill_winnable: canWinBill, swing_open: swings.length > 0, seat_held: (ring.seatsControlled || 0) > 0 });
if (acts.length < 5 && canWinBill) {
  acts.push(ctx.act('call_vote', { target: cleanSeats[0]?.id || ctx.nodes[0].id }));
}
if (acts.length < 5 && swings.length > 0 && (ctx.resources.capital || 0) >= 10) {
  acts.push(ctx.act('flip_swing', { target: swings[0].id }));
}
if (acts.length < 5 && (ctx.resources.delegates || 0) >= 3 && cleanSeats.length > 0) {
  const lobbyTgt = cleanSeats.find((n) => n.bloc === bill.favoredBloc && n.owner !== ctx.factionId) || cleanSeats.find((n) => n.owner !== ctx.factionId) || cleanSeats[0];
  acts.push(ctx.act('lobby_bloc', { target: lobbyTgt.id, item: lobbyTgt.bloc }));
}
if (acts.length < 5 && (ctx.resources.capital || 0) >= 14 && cleanSeats.length > 0 && (topoChoice === 'patronage_grant' || ctx.tick % 2 === 0)) {
  const held = cleanSeats.find((n) => n.owner === ctx.factionId) || cleanSeats[0];
  acts.push(ctx.act('patronage_grant', { target: held.id, amount: 6 }));
}`
  }

  // Second delegation for adaptive / info coordination (only references active-axis fields!)
  const secondDelegate =
    isAdaptive && infoRole !== topoRole
      ? `
await ctx.delegate('${infoRole}', 'Confirm epistemic focus', ['prioritize_intel', 'commit_action'], { tick: ctx.tick, hidden_count: ctx.nodes.filter((n) => !n.visible).length, safe_count: safeNodes.length });`
      : ''

  const doctrine = `
const acts: ActionProposal[] = [];
ctx.state.turns = (ctx.state.turns || 0) + 1;
${infoBlock}
${secondDelegate}
${dynamicsBlock}
${interactionBlock}
${victoryBlock}
${topoBlock}
return acts;
`.trim()

  return {
    doctrine,
    directives,
    strategy: `# ${isAdaptive ? 'Adaptive' : 'Balanced'} Doctrine (${recipe.recipeId})\nCoordinates ${recipe.topology}, ${recipe.infoRegime}, ${recipe.interaction}, ${recipe.dynamics}, and ${recipe.victoryRule} with specialist worker delegation.`,
  }
}

// ---------------------------------------------------------------------------
// Engine Composer (`composeEngine`)
// ---------------------------------------------------------------------------

export function composeEngine(rawRecipe, { worldsCount = 12, seed = 42 } = {}) {
  const recipe = normalizeRecipe(rawRecipe)
  const topo = MECHANIC_AXES.topologies[recipe.topology]
  const info = MECHANIC_AXES.infoRegimes[recipe.infoRegime]
  const inter = MECHANIC_AXES.interactions[recipe.interaction]
  const dyn = MECHANIC_AXES.dynamics[recipe.dynamics]
  const vic = MECHANIC_AXES.victoryRules[recipe.victoryRule]

  const hashHex = hashString(recipe.recipeId).toString(16).padStart(8, '0').slice(0, 6)
  const FAMILY_ID = `comp-${topo.slug}-${info.slug}-${inter.slug}-${dyn.slug}-${vic.slug}-${hashHex}`
  const roles = getRecipeRoles(recipe)
  const legalActions = getRecipeLegalActions(recipe)

  const FAMILY_META = Object.freeze({
    id: FAMILY_ID,
    title: `${topo.label} × ${info.label}`,
    genre: `${topo.genre} / ${vic.label}`,
    description: `Procedurally synthesized engine combining ${topo.label}, ${info.label}, ${inter.label}, ${dyn.label}, and ${vic.label}.`,
    mechanics: Object.freeze([recipe.topology, recipe.infoRegime, recipe.interaction, recipe.dynamics, recipe.victoryRule]),
    roles,
    recipe,
  })

  const WORLDS = generateComposedWorlds(recipe, FAMILY_ID, { worldsCount, seed })

  const observationSchema = Object.freeze({
    resourceKeys: topo.resources,
    extraKeys: Object.freeze(['recipe', topo.extraKey, info.extraKey, inter.extraKey, dyn.extraKey, 'victoryTrack']),
    legalActions,
    roles,
  })

  return {
    FAMILY_ID,
    FAMILY_META,
    WORLDS,
    recipe,
    legalActions,
    observationSchema,
    createWorld(worldSpec, matchSeed = seed) {
      return createComposedWorld(recipe, worldSpec, matchSeed)
    },
    observeFaction(state, factionId) {
      return observeComposedFaction(state, factionId)
    },
    applyFactionActions(state, factionId, actions) {
      return applyComposedActions(state, factionId, actions)
    },
    stepWorld(state) {
      return stepComposedWorld(state)
    },
    scoreWorld(state) {
      return scoreComposedWorld(state)
    },
    baselineCodebase(worldSpec, factionId, style = 'balanced') {
      return buildComposedBaselineCodebase(recipe, worldSpec, factionId, style)
    },
  }
}

// ---------------------------------------------------------------------------
// Automated Quality & Anti-Cheese Audit Gate (`auditComposedEngine`)
// ---------------------------------------------------------------------------

export async function auditComposedEngine(engine, { seeds = [11, 29], worldIndex = 0 } = {}) {
  const errors = []
  const contractErrors = validateEngineFamily(engine)
  for (const e of contractErrors) errors.push(`Contract: ${e}`)

  const recipeId = engine?.recipe?.recipeId || engine?.FAMILY_ID || 'unknown'
  const familyId = engine?.FAMILY_ID || 'unknown'

  if (errors.length > 0) {
    return {
      ok: false,
      recipeId,
      familyId,
      weakAvgScore: 0,
      balancedAvgScore: 0,
      adaptiveAvgScore: 0,
      strongAvgScore: 0,
      lift: 0,
      totalDelegations: 0,
      avgStrongLegality: 0,
      legalActions: [],
      observationExtraKeys: [],
      resourceKeys: [],
      seedsTested: 0,
      errors,
    }
  }

  const worldSpec = engine.WORLDS[clamp(worldIndex, 0, engine.WORLDS.length - 1)]
  const factionIds = worldSpec.factions.map((f) => f.id)
  if (factionIds.length < 3) {
    errors.push(`Expected at least 3 factions for weak/balanced/adaptive audit, found ${factionIds.length}`)
  }

  // Inspect tick-0 observation schema & verify strict TypeScript typechecks for all 3 styles
  let observationExtraKeys = []
  let resourceKeys = []
  try {
    const s0 = engine.createWorld(worldSpec, seeds[0] ?? 11)
    const obs0 = engine.observeFaction(s0, factionIds[0])
    observationExtraKeys = Object.keys(obs0?.extra || {}).sort()
    resourceKeys = Object.keys(obs0?.resources || {}).sort()
    if (resourceKeys.length === 0) errors.push('Observation resources object is empty')
    if (observationExtraKeys.length === 0) errors.push('Observation extra object is empty')
  } catch (err) {
    errors.push(`Tick-0 observation failed: ${err?.message || String(err)}`)
  }

  for (const style of ['weak_baseline', 'balanced', 'adaptive']) {
    try {
      const cb = engine.baselineCodebase(worldSpec, factionIds[0], style)
      const tErrs = checkFactionDoctrine(cb.doctrine, engine, worldSpec)
      if (tErrs.length > 0) {
        errors.push(`TypeScript errors in ${style} doctrine: ${tErrs[0]}`)
      }
    } catch (err) {
      errors.push(`baselineCodebase(${style}) threw: ${err?.message || String(err)}`)
    }
  }

  let weakSum = 0
  let balancedSum = 0
  let adaptiveSum = 0
  let totalDelegations = 0
  let strongApplied = 0
  let strongTotal = 0
  let seedsRun = 0

  if (errors.length === 0) {
    for (let i = 0; i < seeds.length; i++) {
      const s = seeds[i]
      // Rotate seats across seeds to eliminate any positional bias
      const weakFid = factionIds[i % factionIds.length]
      const balFid = factionIds[(i + 1) % factionIds.length]
      const adapFid = factionIds[(i + 2) % factionIds.length]

      const codebases = {
        [weakFid]: engine.baselineCodebase(worldSpec, weakFid, 'weak_baseline'),
        [balFid]: engine.baselineCodebase(worldSpec, balFid, 'balanced'),
        [adapFid]: engine.baselineCodebase(worldSpec, adapFid, 'adaptive'),
      }

      try {
        const res = await runMatch(engine, worldSpec, {
          seed: s,
          codebases,
          workerMode: 'sim',
        })
        seedsRun++

        const scoreOf = (fid) => Number(res.standings.find((r) => r.factionId === fid)?.score ?? 0)
        weakSum += scoreOf(weakFid)
        balancedSum += scoreOf(balFid)
        adaptiveSum += scoreOf(adapFid)

        for (const fid of factionIds) {
          const tel = res.telemetry?.[fid]
          if (!tel) continue
          if (tel.runtimeErrors?.length) {
            errors.push(`Seed ${s} [${fid}] runtime error: ${tel.runtimeErrors[0]}`)
          }
          if (tel.typeErrors?.length || tel.fellBackToBaseline) {
            errors.push(`Seed ${s} [${fid}] doctrine fell back to baseline due to type errors`)
          }
          totalDelegations += tel.delegations || 0
          if (fid === balFid || fid === adapFid) {
            strongApplied += tel.actionsApplied || 0
            strongTotal += (tel.actionsApplied || 0) + (tel.actionsRejected || 0)
          }
        }
      } catch (err) {
        errors.push(`Match execution failed on seed ${s}: ${err?.message || String(err)}`)
      }
    }
  }

  const denom = Math.max(1, seedsRun)
  const weakAvgScore = round2(weakSum / denom)
  const balancedAvgScore = round2(balancedSum / denom)
  const adaptiveAvgScore = round2(adaptiveSum / denom)
  const strongAvgScore = round2((balancedAvgScore + adaptiveAvgScore) / 2)
  const lift = round2(strongAvgScore - weakAvgScore)
  const avgStrongLegality = strongTotal > 0 ? round3(strongApplied / strongTotal) : 0

  if (seedsRun === 0) {
    errors.push('No simulation seeds completed')
  } else {
    if (totalDelegations <= 0) {
      errors.push('Active worker delegations must be > 0')
    }
    if (!(strongAvgScore > weakAvgScore)) {
      errors.push(`Non-triviality gate failed: strongAvgScore (${strongAvgScore}) <= weakAvgScore (${weakAvgScore})`)
    }
    if (!(balancedAvgScore > weakAvgScore) || !(adaptiveAvgScore > weakAvgScore)) {
      errors.push(
        `Spread gate failed: balanced (${balancedAvgScore}) and adaptive (${adaptiveAvgScore}) must both beat weak_baseline (${weakAvgScore})`,
      )
    }
    if (avgStrongLegality < 0.7) {
      errors.push(`Legality gate failed: avgStrongLegality=${avgStrongLegality} < 0.7`)
    }
  }

  return {
    ok: errors.length === 0,
    recipeId,
    familyId,
    weakAvgScore,
    balancedAvgScore,
    adaptiveAvgScore,
    strongAvgScore,
    lift,
    totalDelegations,
    avgStrongLegality,
    legalActions: [...(engine.legalActions || [])],
    observationExtraKeys,
    resourceKeys,
    seedsTested: seedsRun,
    errors,
  }
}

// ---------------------------------------------------------------------------
// Batch Materializer for `natlang evolve` & RL (`materializeComposedBatch`)
// ---------------------------------------------------------------------------

export async function materializeComposedBatch({
  count = 4,
  seed = 42,
  outDir,
  excludeRecipeIds = [],
  auditSeeds = [11, 29],
  worldsCount = 12,
  maxWorkspacesPerEngine = 3,
} = {}) {
  if (!outDir || typeof outDir !== 'string') {
    throw new Error('materializeComposedBatch requires a valid outDir path.')
  }
  const absOut = resolve(outDir)
  mkdirSync(absOut, { recursive: true })

  const tried = new Set(Array.isArray(excludeRecipeIds) ? excludeRecipeIds : [...(excludeRecipeIds || [])])
  const materialized = []
  const rejected = []
  const target = Math.max(1, Math.floor(count))

  // Sample extra candidates in case any fail audit (typically 100% pass on first try)
  const candidates = sampleNovelRecipes({
    count: Math.min(target * 2 + 4, 1024 - tried.size),
    seed,
    excludeRecipeIds: [...tried],
  })

  for (const recipe of candidates) {
    if (materialized.length >= target) break
    const engine = composeEngine(recipe, { worldsCount, seed })
    const audit = await auditComposedEngine(engine, { seeds: auditSeeds })
    if (!audit.ok) {
      rejected.push({ recipeId: recipe.recipeId, errors: audit.errors })
      continue
    }

    const engDir = join(absOut, engine.FAMILY_ID)
    mkdirSync(engDir, { recursive: true })

    // Select representative worlds (train, sanity, holdout) up to maxWorkspacesPerEngine
    const selectedWorlds = []
    const trainW = engine.WORLDS.find((w) => w.split === 'train')
    const sanityW = engine.WORLDS.find((w) => w.split === 'sanity')
    const holdoutW = engine.WORLDS.find((w) => w.split === 'holdout')
    for (const w of [trainW, sanityW, holdoutW, ...engine.WORLDS]) {
      if (w && !selectedWorlds.includes(w) && selectedWorlds.length < maxWorkspacesPerEngine) {
        selectedWorlds.push(w)
      }
    }

    const workspaceEntries = []
    const contractDts = renderEngineContractDts(engine, selectedWorlds[0], {
      factionId: selectedWorlds[0].factions[0].id,
    })

    for (const world of selectedWorlds) {
      const targetFaction = world.factions[0]
      const weakBase = engine.baselineCodebase(world, targetFaction.id, 'weak_baseline')
      const wsDir = join(engDir, 'workspaces', world.id)
      mkdirSync(wsDir, { recursive: true })

      const apiRef = renderApiReferenceMarkdown(engine, world, { factionId: targetFaction.id })
      const brief = [
        `# ${world.title} (${world.id})`,
        '',
        `- **Composed Engine Family**: ${engine.FAMILY_META.title} (\`${engine.FAMILY_ID}\`)`,
        `- **Recipe**: \`${recipe.recipeId}\``,
        `  - Topology: \`${recipe.topology}\` (${MECHANIC_AXES.topologies[recipe.topology].label})`,
        `  - Info Regime: \`${recipe.infoRegime}\` (${MECHANIC_AXES.infoRegimes[recipe.infoRegime].label})`,
        `  - Interaction: \`${recipe.interaction}\` (${MECHANIC_AXES.interactions[recipe.interaction].label})`,
        `  - Dynamics: \`${recipe.dynamics}\` (${MECHANIC_AXES.dynamics[recipe.dynamics].label})`,
        `  - Victory Rule: \`${recipe.victoryRule}\` (${MECHANIC_AXES.victoryRules[recipe.victoryRule].label})`,
        `- **Your Faction**: **${targetFaction.name}** (\`${targetFaction.id}\`) — *${targetFaction.personality}*`,
        `- **Objective**: ${world.objective}`,
        `- **Match Length**: ${world.maxTicks} ticks`,
        `- **Specialist Worker Roles**: ${engine.FAMILY_META.roles.join(', ')}`,
        `- **Legal Actions**: ${engine.legalActions.join(', ')}`,
        '',
        '## World Lore',
        world.story,
        '',
        '## Evolution Instructions',
        '1. Read `types.d.ts` and `API_REFERENCE.md` for the exact tick-0 schema, resource keys, and legal `ctx.act(...)` types.',
        '2. Upgrade `doctrine.ts` (strictly checked against `types.d.ts`, using `ctx.state` and `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks).',
        '3. Outperform `weak_baseline` and rivals across seeded matches.',
      ].join('\n')

      writeFileSync(join(wsDir, 'world.json'), JSON.stringify(world, null, 2) + '\n')
      writeFileSync(join(wsDir, 'BRIEF.md'), brief + '\n')
      writeFileSync(join(wsDir, 'API_REFERENCE.md'), apiRef)
      writeFileSync(join(wsDir, 'types.d.ts'), contractDts)
      writeFileSync(join(wsDir, 'doctrine.ts'), weakBase.doctrine.trim() + '\n')
      writeFileSync(join(wsDir, 'worker_directives.json'), JSON.stringify(weakBase.directives || {}, null, 2) + '\n')
      writeFileSync(join(wsDir, 'strategy.md'), (weakBase.strategy || '') + '\n')

      workspaceEntries.push({
        worldId: world.id,
        split: world.split,
        factionId: targetFaction.id,
        workspaceDir: wsDir,
      })
    }

    const engineSpec = {
      schema: 'natlang.composed-engine/v1',
      familyId: engine.FAMILY_ID,
      recipe,
      meta: engine.FAMILY_META,
      legalActions: engine.legalActions,
      observationSchema: engine.observationSchema,
      audit,
      worlds: engine.WORLDS,
      workspaces: workspaceEntries,
    }
    writeFileSync(join(engDir, 'engine_spec.json'), JSON.stringify(engineSpec, null, 2) + '\n')

    materialized.push({
      recipeId: recipe.recipeId,
      familyId: engine.FAMILY_ID,
      engineDir: engDir,
      audit,
      workspaces: workspaceEntries,
    })
  }

  const manifest = {
    schema: 'natlang.composed-batch/v1',
    seed,
    requestedCount: target,
    materializedCount: materialized.length,
    rejectedCount: rejected.length,
    engines: materialized,
    rejected,
  }
  const manifestPath = join(absOut, 'batch_manifest.json')
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n')

  return {
    outDir: absOut,
    manifestPath,
    engines: materialized,
    rejected,
  }
}
