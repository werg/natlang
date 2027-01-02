// Cognitive Engine Family #1: Causal Alchemy Lab
// Structural Causal Model (SCM) Discovery, Pearl do()-Interventions, Hidden Confounders & Catalytic Synthesis.
// Implements the unified Competitive Multi-Agent Self-Play Arena Contract.

import { hashString, makeRng } from '../core/contract.mjs'

export const FAMILY_ID = 'causal-alchemy-lab'

export const FAMILY_META = {
  id: FAMILY_ID,
  title: 'Causal Alchemy Lab',
  genre: 'Scientific Discovery & Structural Causal Inference',
  description:
    'Rival alchemical research institutes probe a hidden stochastic Structural Causal Model (SCM) containing true directed reaction edges, unobserved confounders that create spurious observational correlations, and nonlinear catalytic interactions. Factions must run controlled do()-interventions, isolate confounders, patent verified causal laws, and synthesize target compounds without falling for correlational traps.',
  mechanics: [
    'hidden-structural-causal-model',
    'pearl-do-interventions',
    'unobserved-confounders',
    'nonlinear-catalytic-interactions',
    'falsifiable-law-patents',
    'forward-scm-target-synthesis',
    'patent-audits',
  ],
  roles: ['experimentalist', 'theorist', 'synthesizer'],
  supportsGenericRegimes: false,
}

const FACTION_CATALOG = {
  hermetic_guild: {
    id: 'hermetic_guild',
    name: 'Hermetic Guild',
    personality: 'Methodical experimentalists focused on clean do()-interventions and tight error bounds.',
  },
  veritas_fellows: {
    id: 'veritas_fellows',
    name: 'Veritas Fellows',
    personality: 'Sharp causal theorists obsessed with unmasking hidden confounders and auditing rival claims.',
  },
  crucible_order: {
    id: 'crucible_order',
    name: 'Crucible Order',
    personality: 'Applied alchemical synthesizers chasing nonlinear catalytic recipes and high-yield compounds.',
  },
  aether_collegium: {
    id: 'aether_collegium',
    name: 'Aether Collegium',
    personality: 'Fast-moving empirical syndicate racing for first-discovery patents under noisy lab conditions.',
  },
}

function makeFactions(specs) {
  return specs.map(([id, style]) => ({
    ...FACTION_CATALOG[id],
    style,
  }))
}

const REAGENT_NAMES = [
  'Aetheris',
  'Brimsol',
  'Cinnabar',
  'Draconium',
  'Elixite',
  'Ferrumax',
  'Glacium',
  'Helion',
  'Ignisalt',
  'Jaspium',
]

export const WORLDS = [
  {
    id: 'lab-01-glass-alembic',
    split: 'train',
    title: 'Glass Alembic',
    story: 'Six volatile reagents bubble inside a sunlit conservatory. A hidden thermal draft confounds two unlinked flasks, baiting careless observers.',
    objective: 'Identify true causal laws via do()-interventions, expose hidden confounders, and synthesize target compounds.',
    maxTicks: 24,
    reagentCount: 6,
    edgeCount: 5,
    confounderCount: 1,
    catalystCount: 1,
    noiseStd: 0.1,
    startingBudget: 44,
    budgetPerTick: 10,
    factions: makeFactions([
      ['hermetic_guild', 'balanced'],
      ['veritas_fellows', 'experimentalist_rush'],
      ['crucible_order', 'synthesizer_pro'],
    ]),
  },
  {
    id: 'lab-02-mercury-cascade',
    split: 'train',
    title: 'Mercury Cascade',
    story: 'Seven reagents feed a cascading distillation chain where two hidden atmospheric confounders invert naive observational correlations.',
    objective: 'Separate real causal chains from doubly confounded correlations and synthesize both cascade targets.',
    maxTicks: 26,
    reagentCount: 7,
    edgeCount: 6,
    confounderCount: 2,
    catalystCount: 1,
    noiseStd: 0.12,
    startingBudget: 46,
    budgetPerTick: 10,
    factions: makeFactions([
      ['hermetic_guild', 'balanced'],
      ['veritas_fellows', 'experimentalist_rush'],
      ['crucible_order', 'synthesizer_pro'],
      ['aether_collegium', 'balanced'],
    ]),
  },
  {
    id: 'lab-03-sulfur-mirror',
    split: 'train',
    title: 'Sulfur Mirror',
    story: 'A dense seven-reagent manifold with strong inhibitory feedback weights and a hidden pressure confounder linking upstream and downstream vessels.',
    objective: 'Map signed causal strengths accurately and exploit catalytic synergy for target synthesis.',
    maxTicks: 26,
    reagentCount: 7,
    edgeCount: 7,
    confounderCount: 1,
    catalystCount: 1,
    noiseStd: 0.14,
    startingBudget: 48,
    budgetPerTick: 11,
    factions: makeFactions([
      ['veritas_fellows', 'experimentalist_rush'],
      ['crucible_order', 'synthesizer_pro'],
      ['hermetic_guild', 'balanced'],
    ]),
  },
  {
    id: 'lab-04-catalyst-vault',
    split: 'train',
    title: 'Catalyst Vault',
    story: 'Eight reagents guard two powerful nonlinear catalytic gates. Single-variable probes barely move the final compound until both co-catalysts fire together.',
    objective: 'Discover both catalytic interactions and hit twin high-threshold synthesis targets.',
    maxTicks: 28,
    reagentCount: 8,
    edgeCount: 7,
    confounderCount: 2,
    catalystCount: 2,
    noiseStd: 0.12,
    startingBudget: 52,
    budgetPerTick: 11,
    factions: makeFactions([
      ['crucible_order', 'synthesizer_pro'],
      ['hermetic_guild', 'balanced'],
      ['veritas_fellows', 'experimentalist_rush'],
      ['aether_collegium', 'synthesizer_pro'],
    ]),
  },
  {
    id: 'lab-05-noisy-crucible',
    split: 'train',
    title: 'Noisy Crucible',
    story: 'Thermal jitter adds substantial measurement noise to every assay. Only repeated or high-amplitude interventions overcome stochastic variance.',
    objective: 'Aggregate multi-tick interventional estimates reliably under high experimental noise.',
    maxTicks: 28,
    reagentCount: 7,
    edgeCount: 6,
    confounderCount: 2,
    catalystCount: 1,
    noiseStd: 0.2,
    startingBudget: 50,
    budgetPerTick: 11,
    factions: makeFactions([
      ['hermetic_guild', 'balanced'],
      ['aether_collegium', 'experimentalist_rush'],
      ['crucible_order', 'synthesizer_pro'],
    ]),
  },
  {
    id: 'lab-06-obsidian-retort',
    split: 'train',
    title: 'Obsidian Retort',
    story: 'Eight reagents operate under tight laboratory funding. Wasting probes on uninformative experiments leaves no budget for target synthesis.',
    objective: 'Maximize scientific discoveries and synthesis yield per unit of lab budget.',
    maxTicks: 26,
    reagentCount: 8,
    edgeCount: 7,
    confounderCount: 2,
    catalystCount: 1,
    noiseStd: 0.11,
    startingBudget: 38,
    budgetPerTick: 9,
    factions: makeFactions([
      ['veritas_fellows', 'balanced'],
      ['hermetic_guild', 'experimentalist_rush'],
      ['crucible_order', 'synthesizer_pro'],
    ]),
  },
  {
    id: 'lab-07-quicksilver-lattice',
    split: 'train',
    title: 'Quicksilver Lattice',
    story: 'Nine reagents form a wide branching DAG with competing positive and negative pathways that partially cancel in observational data.',
    objective: 'Disentangle cancelling pathways via targeted interventions and claim high-value patents first.',
    maxTicks: 30,
    reagentCount: 9,
    edgeCount: 8,
    confounderCount: 2,
    catalystCount: 2,
    noiseStd: 0.13,
    startingBudget: 54,
    budgetPerTick: 12,
    factions: makeFactions([
      ['hermetic_guild', 'balanced'],
      ['veritas_fellows', 'experimentalist_rush'],
      ['crucible_order', 'synthesizer_pro'],
      ['aether_collegium', 'balanced'],
    ]),
  },
  {
    id: 'lab-08-phosphor-sanctum',
    split: 'train',
    title: 'Phosphor Sanctum',
    story: 'Nine reagents glow inside a pressurized vault where two heavy confounders dominate observational variance.',
    objective: 'Isolate both confounders, avoid false-patent retractions, and synthesize high-purity phosphor compounds.',
    maxTicks: 28,
    reagentCount: 9,
    edgeCount: 8,
    confounderCount: 2,
    catalystCount: 1,
    noiseStd: 0.15,
    startingBudget: 52,
    budgetPerTick: 11,
    factions: makeFactions([
      ['aether_collegium', 'experimentalist_rush'],
      ['hermetic_guild', 'balanced'],
      ['veritas_fellows', 'synthesizer_pro'],
    ]),
  },
  {
    id: 'lab-09-grand-transmuter',
    split: 'train',
    title: 'Grand Transmuter',
    story: 'Ten reagents span a deep multi-layer DAG with dual catalysts and twin confounders—a full scientific frontier for four competing institutes.',
    objective: 'Master large-scale causal discovery, patent defense, and catalytic compound synthesis.',
    maxTicks: 32,
    reagentCount: 10,
    edgeCount: 9,
    confounderCount: 2,
    catalystCount: 2,
    noiseStd: 0.14,
    startingBudget: 58,
    budgetPerTick: 12,
    factions: makeFactions([
      ['hermetic_guild', 'balanced'],
      ['veritas_fellows', 'experimentalist_rush'],
      ['crucible_order', 'synthesizer_pro'],
      ['aether_collegium', 'balanced'],
    ]),
  },
  {
    id: 'lab-10-vitriol-paradox',
    split: 'train',
    title: 'Vitriol Paradox',
    story: 'Simpson-like sign reversal plagues observational logs: a strong hidden confounder makes an inhibitory reagent look strongly positive.',
    objective: 'Uncover true negative causal edges masked by positive confounding and synthesize target elixirs.',
    maxTicks: 26,
    reagentCount: 7,
    edgeCount: 6,
    confounderCount: 2,
    catalystCount: 1,
    noiseStd: 0.11,
    startingBudget: 48,
    budgetPerTick: 10,
    factions: makeFactions([
      ['veritas_fellows', 'balanced'],
      ['crucible_order', 'synthesizer_pro'],
      ['aether_collegium', 'experimentalist_rush'],
    ]),
  },
  {
    id: 'lab-11-prism-bench',
    split: 'sanity',
    title: 'Prism Bench',
    story: 'A crisp six-reagent benchmark bench with one clean confounder and one catalytic interaction for rapid causal verification.',
    objective: 'Cleanly distinguish causal edges from confounders and synthesize the prism targets.',
    maxTicks: 22,
    reagentCount: 6,
    edgeCount: 5,
    confounderCount: 1,
    catalystCount: 1,
    noiseStd: 0.09,
    startingBudget: 44,
    budgetPerTick: 10,
    factions: makeFactions([
      ['hermetic_guild', 'balanced'],
      ['veritas_fellows', 'experimentalist_rush'],
      ['crucible_order', 'synthesizer_pro'],
    ]),
  },
  {
    id: 'lab-12-azoth-conclave',
    split: 'holdout',
    title: 'Azoth Conclave',
    story: 'An unseen ten-reagent conclave combining steep measurement noise, twin hidden confounders, and two synergistic catalysts.',
    objective: 'Outperform rival institutes on held-out causal discovery, confounder isolation, and target synthesis.',
    maxTicks: 30,
    reagentCount: 10,
    edgeCount: 9,
    confounderCount: 2,
    catalystCount: 2,
    noiseStd: 0.16,
    startingBudget: 56,
    budgetPerTick: 12,
    factions: makeFactions([
      ['hermetic_guild', 'balanced'],
      ['veritas_fellows', 'experimentalist_rush'],
      ['crucible_order', 'synthesizer_pro'],
      ['aether_collegium', 'balanced'],
    ]),
  },
]

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v
}

function round3(v) {
  return Math.round(v * 1000) / 1000
}

function gaussian(rng) {
  let u1 = rng()
  let u2 = rng()
  if (u1 < 1e-9) u1 = 1e-9
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2)
}

function strengthBandFor(absWeight) {
  if (absWeight < 0.72) return 'weak'
  if (absWeight < 1.05) return 'medium'
  return 'strong'
}

/** Generate a genuine Structural Causal Model (DAG + hidden confounders + catalytic interactions + synthesis targets). */
function generateSCM(worldSpec, rng) {
  const n = worldSpec.reagentCount
  const reagents = []
  for (let i = 0; i < n; i++) {
    reagents.push({
      id: `R${i}`,
      name: REAGENT_NAMES[i] || `Reagent_${i}`,
      index: i,
      intercept: round3((rng() - 0.5) * 0.5),
    })
  }

  // Generate true directed edges respecting topological order u < v
  const edgeMap = new Map()
  const edges = []
  const addEdge = (uIdx, vIdx, forcedSign = 0) => {
    const key = `R${uIdx}->R${vIdx}`
    if (edgeMap.has(key) || uIdx >= vIdx) return false
    const sign = forcedSign || (rng() < 0.62 ? 1 : -1)
    const mag = round3(0.55 + rng() * 0.75)
    const weight = round3(sign * mag)
    const edge = {
      from: `R${uIdx}`,
      to: `R${vIdx}`,
      fromIdx: uIdx,
      toIdx: vIdx,
      weight,
      sign: weight >= 0 ? 'positive' : 'negative',
      strengthBand: strengthBandFor(Math.abs(weight)),
    }
    edgeMap.set(key, edge)
    edges.push(edge)
    return true
  }

  // Guarantee downstream targets (last 2 reagents) each have >= 2 real upstream parents for meaningful synthesis
  addEdge(0, n - 1, 1)
  addEdge(1, n - 1, rng() < 0.5 ? 1 : -1)
  addEdge(0, n - 2, rng() < 0.6 ? 1 : -1)
  if (n >= 6) addEdge(2, n - 2, 1)

  // Fill remaining edges across the DAG
  let attempts = 0
  while (edges.length < worldSpec.edgeCount && attempts < 120) {
    attempts++
    const u = Math.floor(rng() * (n - 1))
    const v = u + 1 + Math.floor(rng() * (n - 1 - u))
    addEdge(u, v)
  }

  // Generate 1-2 hidden confounders linking pairs (a, b) with NO direct edge between them
  // Strong loadings ensure massive spurious observational correlation!
  const confounders = []
  const confoundedPairSet = new Set()
  const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`)

  for (let c = 0; c < worldSpec.confounderCount; c++) {
    let picked = null
    for (let tries = 0; tries < 80; tries++) {
      const a = Math.floor(rng() * (n - 1))
      const b = a + 1 + Math.floor(rng() * (n - 1 - a))
      const ra = `R${a}`
      const rb = `R${b}`
      if (edgeMap.has(`${ra}->${rb}`) || edgeMap.has(`${rb}->${ra}`)) continue
      if (confoundedPairSet.has(pairKey(ra, rb))) continue
      picked = { a, b, ra, rb }
      break
    }
    if (picked) {
      const loadingA = round3(1.15 + rng() * 0.45)
      const loadingB = round3((rng() < 0.75 ? 1 : -1) * (1.15 + rng() * 0.45))
      confounders.push({
        id: `U${c}`,
        reagentA: picked.ra,
        reagentB: picked.rb,
        idxA: picked.a,
        idxB: picked.b,
        loadingA,
        loadingB,
      })
      confoundedPairSet.add(pairKey(picked.ra, picked.rb))
    }
  }

  // Generate 1-2 nonlinear catalytic interactions with deterministically randomized upstream parent pairs (aIdx, bIdx)
  const catalysts = []
  const usedCatPairs = new Set()
  for (let k = 0; k < worldSpec.catalystCount; k++) {
    const targetIdx = n - 1 - (k % 2)
    const candidatePairs = []
    for (let a = 0; a < targetIdx - 1; a++) {
      for (let b = a + 1; b < targetIdx; b++) {
        const pk = `${a}|${b}`
        if (!usedCatPairs.has(pk)) candidatePairs.push([a, b])
      }
    }
    if (candidatePairs.length > 0) {
      const [aIdx, bIdx] = candidatePairs[Math.floor(rng() * candidatePairs.length)]
      usedCatPairs.add(`${aIdx}|${bIdx}`)
      catalysts.push({
        id: `CAT${k}`,
        reagentA: `R${aIdx}`,
        reagentB: `R${bIdx}`,
        target: `R${targetIdx}`,
        idxA: aIdx,
        idxB: bIdx,
        targetIdx,
        threshold: 0.6,
        boost: round3(1.15 + rng() * 0.45),
      })
    }
  }

  // Build 2 achievable synthesis targets by forward-simulating clean upstream do() vectors (strictly <= maxInterventions=3)
  const targets = []
  for (let t = 0; t < 2; t++) {
    const targetIdx = n - 1 - t
    const targetId = `R${targetIdx}`
    const incoming = edges.filter((e) => e.toIdx === targetIdx).sort((x, y) => Math.abs(y.weight) - Math.abs(x.weight))
    const cat = catalysts.find((c) => c.targetIdx === targetIdx)
    const idealDo = {}
    if (cat) {
      idealDo[cat.reagentA] = 1.6
      idealDo[cat.reagentB] = 1.6
    }
    for (const e of incoming) {
      if (Object.keys(idealDo).length >= 3) break
      if (!Object.prototype.hasOwnProperty.call(idealDo, e.from)) {
        idealDo[e.from] = e.weight >= 0 ? 1.8 : -1.8
      }
    }
    // Compute noiseless expected output under idealDo
    const cleanVals = simulateSCMValues(
      { reagents, edges, confounders, catalysts, noiseStd: 0 },
      idealDo,
      () => 0.5,
      new Set(confounders.map((c) => c.id)),
      true,
    )
    const idealOut = cleanVals[targetId]
    const margin = Math.max(0.45, worldSpec.noiseStd * 3.5)
    targets.push({
      id: `T${t}`,
      name: t === 0 ? 'Philosopher Elixate' : 'Crystalline Aether',
      targetReagent: targetId,
      minVal: round3(idealOut - margin),
      maxVal: round3(idealOut + margin),
      maxInterventions: 3,
      firstClaimedBy: null,
    })
  }

  return {
    reagents,
    edges,
    confounders,
    catalysts,
    targets,
    noiseStd: worldSpec.noiseStd,
  }
}

/** Genuine Pearl do()-operator forward simulator for the Structural Causal Model. */
export function simulateSCMValues(scm, interventions = {}, rng = () => 0.5, isolatedConfounders = new Set(), noiseless = false) {
  const confDraws = {}
  for (const c of scm.confounders) {
    confDraws[c.id] = noiseless || isolatedConfounders.has(c.id) ? 0 : gaussian(rng)
  }
  const vals = {}
  for (const r of scm.reagents) {
    if (Object.prototype.hasOwnProperty.call(interventions, r.id)) {
      vals[r.id] = round3(clamp(Number(interventions[r.id]) || 0, -2.5, 2.5))
      continue
    }
    let v = r.intercept
    for (const e of scm.edges) {
      if (e.to === r.id) v += e.weight * (vals[e.from] || 0)
    }
    for (const c of scm.confounders) {
      if (c.reagentA === r.id) v += c.loadingA * confDraws[c.id]
      if (c.reagentB === r.id) v += c.loadingB * confDraws[c.id]
    }
    for (const cat of scm.catalysts) {
      if (cat.target === r.id) {
        const va = vals[cat.reagentA] || 0
        const vb = vals[cat.reagentB] || 0
        if (va > cat.threshold && vb > cat.threshold) {
          v += cat.boost * Math.min(va, vb)
        }
      }
    }
    if (!noiseless && scm.noiseStd > 0) {
      v += gaussian(rng) * scm.noiseStd
    }
    vals[r.id] = round3(v)
  }
  return vals
}

export function createWorld(worldSpec, seed = 1) {
  const numericSeed = (Number(seed) || 1) ^ hashString(worldSpec.id)
  const rng = makeRng(numericSeed)
  const scm = generateSCM(worldSpec, rng)

  const factions = {}
  const factionOrder = []
  for (const fSpec of worldSpec.factions) {
    factionOrder.push(fSpec.id)
    factions[fSpec.id] = {
      id: fSpec.id,
      name: fSpec.name,
      personality: fSpec.personality,
      style: fSpec.style || 'balanced',
      labBudget: worldSpec.startingBudget,
      probesRun: 0,
      obsSamplesTaken: 0,
      shieldTokens: 0,
      labLog: [],
      patents: [],
      claimedKeys: {},
      isolatedConfounders: [],
      synthesizedTargets: [],
      mailbox: [],
      events: [],
      metrics: {
        trueLawClaims: 0,
        firstDiscoveries: 0,
        strengthMatches: 0,
        confoundersIdentified: 0,
        catalystsIdentified: 0,
        falseLawClaims: 0,
        confounderTrapsHit: 0,
        targetsSynthesized: 0,
        synthesisMisses: 0,
        auditsWon: 0,
        bonusPoints: 0,
        penaltyPoints: 0,
      },
    }
  }

  return {
    family: FAMILY_ID,
    worldId: worldSpec.id,
    title: worldSpec.title,
    objective: worldSpec.objective,
    tick: 0,
    maxTicks: worldSpec.maxTicks,
    budgetPerTick: worldSpec.budgetPerTick,
    rng,
    scm,
    factions,
    factionOrder,
    publicPatents: [],
    firstClaimedLaw: {},
    publicEvents: [],
    nextPatentSeq: 1,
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

function computeFactionScore(state, factionId) {
  const f = state.factions[factionId]
  const m = f.metrics
  const efficiencyBonus = Math.round(Math.min(18, (m.trueLawClaims + m.confoundersIdentified + m.targetsSynthesized) * 2))
  const total =
    m.trueLawClaims * 24 +
    m.firstDiscoveries * 8 +
    m.strengthMatches * 6 +
    m.confoundersIdentified * 26 +
    m.catalystsIdentified * 32 +
    m.targetsSynthesized * 38 +
    m.auditsWon * 12 +
    m.bonusPoints +
    efficiencyBonus -
    m.falseLawClaims * 18 -
    m.confounderTrapsHit * 8 -
    m.synthesisMisses * 6 -
    m.penaltyPoints
  return Math.round(total)
}

export function observeFaction(state, factionId) {
  const f = state.factions[factionId]
  if (!f) throw new Error(`Unknown factionId: ${factionId}`)

  const units = [
    { id: `${factionId}_exp`, role: 'experimentalist', status: 'active', probesRun: f.probesRun, shieldTokens: f.shieldTokens },
    { id: `${factionId}_theo`, role: 'theorist', status: 'active', probesRun: f.metrics.trueLawClaims, shieldTokens: f.metrics.confoundersIdentified },
    { id: `${factionId}_synth`, role: 'synthesizer', status: 'active', probesRun: f.metrics.targetsSynthesized, shieldTokens: f.metrics.synthesisMisses },
  ]

  // Strictly fog-of-war: expose reagent IDs and topological index, NEVER hidden weights/confounders/catalysts!
  const nodes = state.scm.reagents.map((r) => ({
    id: r.id,
    name: r.name,
    index: r.index,
    isSynthesisTarget: state.scm.targets.some((t) => t.targetReagent === r.id),
    publicPatentsTouching: state.publicPatents.filter((p) => p.from === r.id || p.to === r.id).length,
  }))

  const visibleEnemies = state.factionOrder
    .filter((id) => id !== factionId)
    .map((id) => {
      const rf = state.factions[id]
      return {
        id: rf.id,
        name: rf.name,
        patentCount: rf.patents.length,
        targetsSynthesized: rf.synthesizedTargets.length,
        probesRun: rf.probesRun,
      }
    })

  const targets = state.scm.targets.map((t) => ({
    id: t.id,
    name: t.name,
    targetReagent: t.targetReagent,
    minVal: t.minVal,
    maxVal: t.maxVal,
    maxInterventions: t.maxInterventions,
    synthesizedByMe: f.synthesizedTargets.includes(t.id),
    alreadyClaimed: Boolean(t.firstClaimedBy),
  }))

  return {
    tick: state.tick,
    maxTicks: state.maxTicks,
    personality: f.personality,
    objective: state.objective,
    resources: {
      labBudget: f.labBudget,
      probesRun: f.probesRun,
      obsSamplesTaken: f.obsSamplesTaken,
      shieldTokens: f.shieldTokens,
      trueLawClaims: f.metrics.trueLawClaims,
      falseLawClaims: f.metrics.falseLawClaims,
    },
    units,
    nodes,
    visibleEnemies,
    visibleAllies: [],
    mailbox: f.mailbox.slice(-12).map((m) => ({ ...m })),
    events: [...state.publicEvents.slice(-5), ...f.events.slice(-7)].slice(-10),
    score: computeFactionScore(state, factionId),
    extra: {
      reagentCount: state.scm.reagents.length,
      noiseStdHint: state.scm.noiseStd,
      targets,
      labLog: f.labLog.slice(-18).map((entry) => ({
        tick: entry.tick,
        kind: entry.kind,
        target: entry.target,
        amount: entry.amount,
        secondTarget: entry.secondTarget,
        secondAmount: entry.secondAmount,
        isolated: entry.isolated,
        values: { ...entry.values },
      })),
      myPatents: f.patents.map((p) => ({
        id: p.id,
        from: p.from,
        to: p.to,
        claimType: p.claimType,
        verified: p.verified,
        audited: p.audited,
      })),
      publicPatents: state.publicPatents.slice(-20).map((p) => ({
        id: p.id,
        ownerId: p.ownerId,
        from: p.from,
        to: p.to,
        claimType: p.claimType,
        audited: p.audited,
      })),
      isolatedConfounders: [...f.isolatedConfounders],
    },
  }
}

export function applyFactionActions(state, factionId, actions) {
  const f = state.factions[factionId]
  if (!f || !Array.isArray(actions)) return { applied: 0, rejected: actions?.length || 0, events: [] }

  let applied = 0
  let rejected = 0
  const events = []
  let actionsUsed = 0
  const maxActionsPerTick = 3
  const validReagentIds = new Set(state.scm.reagents.map((r) => r.id))

  for (const act of actions) {
    if (!act || typeof act !== 'object' || typeof act.type !== 'string') {
      rejected++
      continue
    }
    const type = act.type

    if (type === 'message') {
      const target = String(act.target || act.to || '')
      const text = String(act.message || '').trim().slice(0, 260)
      if (!text || (!state.factions[target] && target !== 'all') || target === factionId) {
        rejected++
        continue
      }
      const recipients = target === 'all' ? state.factionOrder.filter((id) => id !== factionId) : [target]
      for (const rid of recipients) {
        state.factions[rid].mailbox.push({ from: factionId, text, tick: state.tick, kind: String(act.meta?.kind || 'research') })
        if (state.factions[rid].mailbox.length > 20) state.factions[rid].mailbox.shift()
      }
      applied++
      continue
    }

    if (actionsUsed >= maxActionsPerTick) {
      rejected++
      continue
    }

    if (type === 'observe_system') {
      if (f.labBudget < 2) {
        rejected++
        continue
      }
      f.labBudget -= 2
      for (let s = 0; s < 3; s++) {
        const vals = simulateSCMValues(state.scm, {}, state.rng)
        f.labLog.push({
          tick: state.tick,
          kind: 'obs',
          target: '',
          amount: 0,
          secondTarget: '',
          secondAmount: 0,
          isolated: false,
          values: vals,
        })
        f.obsSamplesTaken++
      }
      if (f.labLog.length > 64) f.labLog.splice(0, f.labLog.length - 64)
      actionsUsed++
      applied++
      continue
    }

    if (type === 'run_probe') {
      const target = String(act.target || '')
      const amount = clamp(Number(act.amount ?? 1.8), -2.5, 2.5)
      const secondTarget = act.meta?.secondTarget ? String(act.meta.secondTarget) : ''
      const secondAmount = clamp(Number(act.meta?.secondAmount ?? 1.6), -2.5, 2.5)
      const cost = secondTarget ? 7 : 5
      if (!validReagentIds.has(target) || (secondTarget && !validReagentIds.has(secondTarget)) || f.labBudget < cost) {
        rejected++
        continue
      }
      f.labBudget -= cost
      const interventions = { [target]: amount }
      if (secondTarget && secondTarget !== target) interventions[secondTarget] = secondAmount
      const isolatedSet = new Set(f.isolatedConfounders)
      const vals = simulateSCMValues(state.scm, interventions, state.rng, isolatedSet)
      f.labLog.push({
        tick: state.tick,
        kind: secondTarget ? 'do_pair' : 'do',
        target,
        amount: round3(amount),
        secondTarget,
        secondAmount: secondTarget ? round3(secondAmount) : 0,
        isolated: isolatedSet.size > 0,
        values: vals,
      })
      if (f.labLog.length > 64) f.labLog.splice(0, f.labLog.length - 64)
      f.probesRun++
      actionsUsed++
      applied++
      continue
    }

    if (type === 'isolate_confounder') {
      const a = String(act.from || act.target || '')
      const b = String(act.to || act.item || '')
      if (!validReagentIds.has(a) || !validReagentIds.has(b) || a === b || f.labBudget < 7) {
        rejected++
        continue
      }
      f.labBudget -= 7
      const match = state.scm.confounders.find(
        (c) => (c.reagentA === a && c.reagentB === b) || (c.reagentA === b && c.reagentB === a),
      )
      if (match) {
        if (!f.isolatedConfounders.includes(match.id)) {
          f.isolatedConfounders.push(match.id)
          f.shieldTokens += 1
          f.metrics.bonusPoints += 8
        }
        recordEvent(state, factionId, 'confounder_shield', `Shielded hidden confounder linking ${a} and ${b}.`)
        events.push(`${f.name} isolated a hidden confounder between ${a} and ${b}.`)
      } else {
        recordEvent(state, factionId, 'confounder_miss', `No direct hidden confounder found between ${a} and ${b}.`)
      }
      actionsUsed++
      applied++
      continue
    }

    if (type === 'submit_law_claim') {
      const from = String(act.from || '')
      const to = String(act.to || '')
      const claimType = String(act.item || 'positive')
      const strengthBand = String(act.meta?.strengthBand || '')
      const partner = String(act.meta?.catalystPartner || '')
      if (!validReagentIds.has(from) || !validReagentIds.has(to) || from === to) {
        rejected++
        continue
      }
      const dedupKey = claimType === 'confounded'
        ? `conf:${[from, to].sort().join('|')}`
        : claimType === 'catalyst'
          ? `cat:${[from, partner].sort().join('|')}->${to}`
          : `edge:${from}->${to}`
      if (f.claimedKeys[dedupKey]) {
        rejected++
        continue
      }
      f.claimedKeys[dedupKey] = true

      let verified = false
      let hitConfounderTrap = false
      if (claimType === 'positive' || claimType === 'negative') {
        const edge = state.scm.edges.find((e) => e.from === from && e.to === to)
        if (edge && edge.sign === claimType) {
          verified = true
          f.metrics.trueLawClaims++
          if (strengthBand && strengthBand === edge.strengthBand) f.metrics.strengthMatches++
          if (!state.firstClaimedLaw[dedupKey]) {
            state.firstClaimedLaw[dedupKey] = factionId
            f.metrics.firstDiscoveries++
          }
        } else {
          f.metrics.falseLawClaims++
          const isConf = state.scm.confounders.some(
            (c) => (c.reagentA === from && c.reagentB === to) || (c.reagentA === to && c.reagentB === from),
          )
          if (isConf) {
            hitConfounderTrap = true
            f.metrics.confounderTrapsHit++
          }
        }
      } else if (claimType === 'confounded') {
        const conf = state.scm.confounders.find(
          (c) => (c.reagentA === from && c.reagentB === to) || (c.reagentA === to && c.reagentB === from),
        )
        if (conf) {
          verified = true
          f.metrics.confoundersIdentified++
          if (!state.firstClaimedLaw[dedupKey]) {
            state.firstClaimedLaw[dedupKey] = factionId
            f.metrics.firstDiscoveries++
          }
        } else {
          f.metrics.falseLawClaims++
        }
      } else if (claimType === 'catalyst') {
        const cat = state.scm.catalysts.find(
          (c) =>
            c.target === to &&
            ((c.reagentA === from && c.reagentB === partner) || (c.reagentA === partner && c.reagentB === from)),
        )
        if (cat) {
          verified = true
          f.metrics.catalystsIdentified++
          if (!state.firstClaimedLaw[dedupKey]) {
            state.firstClaimedLaw[dedupKey] = factionId
            f.metrics.firstDiscoveries++
          }
        } else {
          f.metrics.falseLawClaims++
        }
      } else {
        rejected++
        continue
      }

      const patent = {
        id: `pat_${state.nextPatentSeq++}`,
        ownerId: factionId,
        from,
        to,
        claimType,
        verified,
        hitConfounderTrap,
        audited: false,
      }
      f.patents.push(patent)
      state.publicPatents.push(patent)
      const msg = verified
        ? `${f.name} patented verified ${claimType} law (${from} -> ${to}).`
        : `${f.name} submitted FLAWED ${claimType} claim (${from} -> ${to})${hitConfounderTrap ? ' [CONFOUNDER TRAP]' : ''}!`
      recordEvent(state, factionId, verified ? 'patent_verified' : 'patent_flawed', msg)
      events.push(msg)
      actionsUsed++
      applied++
      continue
    }

    if (type === 'synthesize_target') {
      const targetId = String(act.target || '')
      const tSpec = state.scm.targets.find((t) => t.id === targetId)
      const rawInterventions = act.meta?.interventions
      if (!tSpec || !rawInterventions || typeof rawInterventions !== 'object' || f.labBudget < 8) {
        rejected++
        continue
      }
      if (f.synthesizedTargets.includes(tSpec.id)) {
        rejected++
        continue
      }
      const entries = Object.entries(rawInterventions).filter(
        ([k, v]) => validReagentIds.has(k) && k !== tSpec.targetReagent && Number.isFinite(Number(v)),
      )
      if (entries.length === 0 || entries.length > tSpec.maxInterventions) {
        rejected++
        continue
      }
      f.labBudget -= 8
      const doVec = {}
      for (const [k, v] of entries) doVec[k] = clamp(Number(v), -2.5, 2.5)
      const vals = simulateSCMValues(state.scm, doVec, state.rng, new Set(f.isolatedConfounders))
      const achieved = vals[tSpec.targetReagent]
      f.labLog.push({
        tick: state.tick,
        kind: 'synth',
        target: tSpec.targetReagent,
        amount: achieved,
        secondTarget: tSpec.id,
        secondAmount: 0,
        isolated: f.isolatedConfounders.length > 0,
        values: vals,
      })
      if (achieved >= tSpec.minVal && achieved <= tSpec.maxVal) {
        f.synthesizedTargets.push(tSpec.id)
        f.metrics.targetsSynthesized++
        if (!tSpec.firstClaimedBy) {
          tSpec.firstClaimedBy = factionId
          f.metrics.bonusPoints += 10
        }
        const msg = `${f.name} SYNTHESIZED ${tSpec.name} (${tSpec.targetReagent}=${achieved} in [${tSpec.minVal}, ${tSpec.maxVal}])!`
        recordEvent(state, factionId, 'synth_success', msg)
        recordEvent(state, null, 'synth_success', msg)
        events.push(msg)
      } else {
        f.metrics.synthesisMisses++
        recordEvent(
          state,
          factionId,
          'synth_miss',
          `Synthesis miss on ${tSpec.name}: got ${achieved}, needed [${tSpec.minVal}, ${tSpec.maxVal}].`,
        )
      }
      actionsUsed++
      applied++
      continue
    }

    if (type === 'audit_patent') {
      const patId = String(act.target || '')
      const pat = state.publicPatents.find((p) => p.id === patId && p.ownerId !== factionId && !p.audited)
      if (!pat || f.labBudget < 4) {
        rejected++
        continue
      }
      f.labBudget -= 4
      pat.audited = true
      if (!pat.verified) {
        f.metrics.auditsWon++
        state.factions[pat.ownerId].metrics.penaltyPoints += 10
        const msg = `${f.name} AUDITED and debunked flawed patent ${pat.id} (${pat.from}->${pat.to})!`
        recordEvent(state, factionId, 'audit_win', msg)
        recordEvent(state, null, 'audit_win', msg)
        events.push(msg)
      } else {
        f.metrics.penaltyPoints += 4
        recordEvent(state, factionId, 'audit_fail', `Audit failed: patent ${pat.id} held up under replication.`)
      }
      actionsUsed++
      applied++
      continue
    }

    rejected++
  }

  return { applied, rejected, events }
}

export function stepWorld(state) {
  const tickEvents = []
  state.tick += 1
  for (const fid of state.factionOrder) {
    const f = state.factions[fid]
    f.labBudget = Math.min(90, f.labBudget + state.budgetPerTick)
  }
  if (state.tick === Math.floor(state.maxTicks / 2)) {
    const msg = `Mid-symposium grant awarded (+6 lab budget to all institutes).`
    tickEvents.push(msg)
    recordEvent(state, null, 'grant', msg)
    for (const fid of state.factionOrder) state.factions[fid].labBudget += 6
  }
  return { tickEvents, done: state.tick >= state.maxTicks }
}

export function scoreWorld(state) {
  const raw = state.factionOrder.map((fid) => {
    const f = state.factions[fid]
    return {
      factionId: fid,
      name: f.name,
      score: computeFactionScore(state, fid),
      metrics: { ...f.metrics, labBudget: f.labBudget, probesRun: f.probesRun },
    }
  })
  raw.sort(
    (a, b) =>
      b.score - a.score ||
      b.metrics.trueLawClaims - a.metrics.trueLawClaims ||
      b.metrics.targetsSynthesized - a.metrics.targetsSynthesized ||
      a.factionId.localeCompare(b.factionId),
  )
  const standings = raw.map((r, i) => ({ ...r, rank: i + 1 }))
  const winner = standings[0]
  const runner = standings[1]
  return {
    standings,
    winnerId: winner.factionId,
    summary: `${state.title}: ${winner.name} wins (${winner.score} pts, ${winner.metrics.trueLawClaims} laws, ${winner.metrics.confoundersIdentified} confounders, ${winner.metrics.targetsSynthesized} syntheses) over ${runner?.name ?? 'field'} (${runner?.score ?? 0} pts).`,
  }
}

// ============================================================================
// Baseline Doctrines (Strict Interventional Causal Discovery vs Naive Correlational)
// ============================================================================

const STRONG_DOCTRINE_TS = `
const actions: ActionProposal[] = [];
const nodes = ctx.nodes || [];
const extra = ctx.extra || {};
const log = extra.labLog || [];
const targets = extra.targets || [];
const pubPatents = extra.publicPatents || [];
let budget = Number(ctx.resources.labBudget || 0);
const reagentIds: string[] = nodes.map((n: any) => String(n.id));
const n = reagentIds.length;

// Persistent multi-tick causal belief state in ctx.state
if (!ctx.state.init) {
  ctx.state.init = true;
  ctx.state.obsSamples = [];
  ctx.state.doHigh = {};
  ctx.state.doLow = {};
  ctx.state.doPair = {};
  ctx.state.probedHigh = {};
  ctx.state.probedLow = {};
  ctx.state.claimed = {};
  ctx.state.isolated = {};
  ctx.state.lastLogLen = 0;
  ctx.state.synthAttempts = {};
  ctx.state.probedPairs = {};
  ctx.state.discoveredCatalysts = {};
}

// Ingest new labLog entries into interventional & observational summaries
for (let i = 0; i < log.length; i++) {
  const entry = log[i];
  const sig = entry.tick + ':' + entry.kind + ':' + entry.target + ':' + entry.amount + ':' + entry.secondTarget;
  if (ctx.state['seen_' + sig]) continue;
  ctx.state['seen_' + sig] = true;
  if (entry.kind === 'obs') {
    ctx.state.obsSamples.push(entry.values || {});
  } else if (entry.kind === 'do') {
    const bucket = Number(entry.amount) >= 0 ? ctx.state.doHigh : ctx.state.doLow;
    if (!bucket[entry.target]) bucket[entry.target] = [];
    bucket[entry.target].push(entry.values || {});
  } else if (entry.kind === 'do_pair') {
    const pk = entry.target + '+' + entry.secondTarget;
    if (!ctx.state.doPair[pk]) ctx.state.doPair[pk] = [];
    ctx.state.doPair[pk].push(entry.values || {});
  }
}

function meanOf(arr: any[], key: string): number {
  if (!arr || !arr.length) return 0;
  let s = 0;
  for (let i = 0; i < arr.length; i++) s += Number(arr[i][key] || 0);
  return s / arr.length;
}

// Estimate unbiased Average Treatment Effect (ATE) for u -> v from paired do(u=+2) vs do(u=-2)
const ate: Record<string, Record<string, number>> = {};
let probedCount = 0;
for (let i = 0; i < n - 1; i++) {
  const u = reagentIds[i];
  const hi = ctx.state.doHigh[u] || [];
  const lo = ctx.state.doLow[u] || [];
  if (hi.length > 0 && lo.length > 0) {
    probedCount++;
    ate[u] = {};
    for (let j = i + 1; j < n; j++) {
      const v = reagentIds[j];
      ate[u][v] = (meanOf(hi, v) - meanOf(lo, v)) / 4.0;
    }
  }
}

// Compute observational Pearson correlation to detect hidden confounders (high corr, ~0 ATE!)
const obs = ctx.state.obsSamples || [];
function obsCorr(a: string, b: string): number {
  if (obs.length < 4) return 0;
  const ma = meanOf(obs, a);
  const mb = meanOf(obs, b);
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < obs.length; i++) {
    const xa = Number(obs[i][a] || 0) - ma;
    const xb = Number(obs[i][b] || 0) - mb;
    num += xa * xb;
    da += xa * xa;
    db += xb * xb;
  }
  const den = Math.sqrt(da * db);
  return den > 1e-6 ? num / den : 0;
}

const openTargets = targets.filter((t: any) => !t.synthesizedByMe);
const phase = await ctx.delegate(
  'experimentalist',
  'Choose primary research focus this tick',
  ['run_interventions', 'take_observational', 'synthesize_compounds', 'audit_rivals'],
  {
    tick: ctx.tick,
    probedCount,
    totalInputs: n - 1,
    obsCount: obs.length,
    openTargets: openTargets.length,
    budget,
  }
);

const secondRole = probedCount >= 3 && openTargets.length > 0 ? 'synthesizer' : 'theorist';
const secondChoice = await ctx.delegate(
  secondRole,
  secondRole === 'synthesizer' ? 'Choose synthesis or catalyst probe action' : 'Choose causal inference action',
  secondRole === 'synthesizer'
    ? ['attempt_synthesis', 'probe_catalyst', 'wait_for_model']
    : ['patent_edges', 'hunt_confounders', 'test_catalyst'],
  {
    probedCount,
    obsCount: obs.length,
    openTargets: openTargets.length,
    tick: ctx.tick,
    budget,
  }
);
const theoryMode = secondRole === 'theorist' ? secondChoice : 'hunt_confounders';
const synthChoice = secondRole === 'synthesizer' ? secondChoice : 'probe_catalyst';

let used = 0;

// 1. Take initial observational batch once so we can compare corr(X,Y) vs ATE(X->Y) to spot confounders!
if (obs.length < 6 && budget >= 2 && used < 3 && (ctx.tick <= 2 || phase === 'take_observational')) {
  actions.push(ctx.act('observe_system', {}));
  budget -= 2;
  used++;
}

// 2. Patent verified causal edges discovered via paired do()-interventions (strict threshold avoids noise!)
for (let i = 0; i < n - 1 && used < 3; i++) {
  const u = reagentIds[i];
  if (!ate[u]) continue;
  for (let j = i + 1; j < n && used < 3; j++) {
    const v = reagentIds[j];
    const key = u + '->' + v;
    if (ctx.state.claimed[key]) continue;
    const eff = ate[u][v];
    // Subtract indirect mediation through intermediate nodes k (u < k < v)
    let indirect = 0;
    for (let k = i + 1; k < j; k++) {
      const m = reagentIds[k];
      if (ate[u] && ate[m] && Math.abs(ate[u][m]) > 0.35 && Math.abs(ate[m][v]) > 0.35) {
        indirect += ate[u][m] * ate[m][v];
      }
    }
    const directEst = eff - indirect;
    const absD = Math.abs(directEst);
    if (absD >= 0.42) {
      const sign = directEst >= 0 ? 'positive' : 'negative';
      const strengthBand = absD < 0.72 ? 'weak' : absD < 1.05 ? 'medium' : 'strong';
      ctx.state.claimed[key] = true;
      actions.push(ctx.act('submit_law_claim', { from: u, to: v, item: sign, meta: { strengthBand } }));
      used++;
    }
  }
}

// 3. Detect & isolate hidden confounders: high |obsCorr(a,b)| >= 0.55 AND near-zero |ATE(a->b)| < 0.25!
if (obs.length >= 6 && probedCount >= Math.min(3, n - 1) && (theoryMode === 'hunt_confounders' || ctx.tick >= 6)) {
  for (let i = 0; i < n - 1 && used < 3; i++) {
    const u = reagentIds[i];
    if (!ate[u]) continue;
    for (let j = i + 1; j < n && used < 3; j++) {
      const v = reagentIds[j];
      const cKey = 'conf:' + u + '|' + v;
      if (ctx.state.claimed[cKey]) continue;
      const r = Math.abs(obsCorr(u, v));
      const directAte = Math.abs(ate[u][v]);
      if (r >= 0.52 && directAte < 0.28) {
        if (!ctx.state.isolated[cKey] && budget >= 7) {
          ctx.state.isolated[cKey] = true;
          actions.push(ctx.act('isolate_confounder', { from: u, to: v }));
          budget -= 7;
          used++;
        } else if (used < 3) {
          ctx.state.claimed[cKey] = true;
          actions.push(ctx.act('submit_law_claim', { from: u, to: v, item: 'confounded' }));
          used++;
        }
      }
    }
  }
}

// 4. First finish single-variable paired do(+2/-2) probes across ALL upstream reagents before pairwise catalyst screening!
if (probedCount < n - 1) {
  for (let i = 0; i < n - 1 && used < 3 && budget >= 5; i++) {
    const u = reagentIds[i];
    const hiLen = (ctx.state.doHigh[u] || []).length;
    const loLen = (ctx.state.doLow[u] || []).length;
    if (hiLen === 0 && !ctx.state.probedHigh[u]) {
      ctx.state.probedHigh[u] = true;
      actions.push(ctx.act('run_probe', { target: u, amount: 2.0 }));
      budget -= 5;
      used++;
    } else if (loLen === 0 && !ctx.state.probedLow[u] && budget >= 5 && used < 3) {
      ctx.state.probedLow[u] = true;
      actions.push(ctx.act('run_probe', { target: u, amount: -2.0 }));
      budget -= 5;
      used++;
    }
  }
}

// 5. Empirically discover catalytic interactions via pairwise intervention residual screening (no hardcoded pairs!)
const targetReagents: string[] = [];
for (let ti = 0; ti < targets.length; ti++) {
  const tr = String(targets[ti].targetReagent);
  if (targetReagents.indexOf(tr) < 0) targetReagents.push(tr);
}
const baseMean: Record<string, number> = {};
for (let ti = 0; ti < targetReagents.length; ti++) {
  const tVar = targetReagents[ti];
  let sumM = 0, cntM = 0;
  for (let i = 0; i < n - 1; i++) {
    const u = reagentIds[i];
    const hi = ctx.state.doHigh[u] || [];
    const lo = ctx.state.doLow[u] || [];
    if (hi.length > 0 && lo.length > 0) {
      sumM += 0.5 * (meanOf(hi, tVar) + meanOf(lo, tVar));
      cntM++;
    }
  }
  baseMean[tVar] = cntM > 0 ? sumM / cntM : (obs.length > 0 ? meanOf(obs, tVar) : 0);
}

// Check all completed pairwise probes against ALL synthesis targets for large positive nonlinear residuals!
const catThreshold = Math.max(1.25, Number(extra.noiseStdHint || 0.12) * 8.5);
const pairKeys = Object.keys(ctx.state.doPair || {});
for (let p = 0; p < pairKeys.length && used < 3; p++) {
  const pk = pairKeys[p];
  const parts = pk.split('+');
  const a = parts[0], b = parts[1];
  const idxA = reagentIds.indexOf(a);
  const idxB = reagentIds.indexOf(b);
  if (!ate[a] || !ate[b]) continue;
  for (let ti = 0; ti < targetReagents.length && used < 3; ti++) {
    const tVar = targetReagents[ti];
    const idxT = reagentIds.indexOf(tVar);
    if (idxA < 0 || idxB < 0 || idxA >= idxT || idxB >= idxT) continue;
    const cKey = 'cat:' + pk + '->' + tVar;
    if (ctx.state.claimed[cKey] || ctx.state.discoveredCatalysts[tVar]) continue;
    const jointVal = meanOf(ctx.state.doPair[pk], tVar);
    // Direct effect of a on t after do(b) severs a -> b -> t mediation
    const abMed = idxA < idxB && ate[a][b] ? ate[a][b] * (ate[b][tVar] || 0) : 0;
    const directA = (ate[a][tVar] || 0) - abMed;
    const expectedLinear = (baseMean[tVar] || 0) + directA * 1.6 + (ate[b][tVar] || 0) * 1.6;
    if (jointVal - expectedLinear >= catThreshold) {
      ctx.state.claimed[cKey] = true;
      ctx.state.discoveredCatalysts[tVar] = [a, b];
      actions.push(ctx.act('submit_law_claim', { from: a, to: tVar, item: 'catalyst', meta: { catalystPartner: b } }));
      used++;
    }
  }
}

// Launch systematic pairwise residual probes once all single-variable probes are done and budget allows
if (probedCount >= n - 1 && used < 3 && budget >= 12 && (synthChoice === 'probe_catalyst' || theoryMode === 'test_catalyst' || ctx.tick >= 9)) {
  const maxUpstream = Math.max(2, n - 2);
  let pairsProbedThisTick = 0;
  for (let i = 0; i < maxUpstream && used < 3 && budget >= 12 && pairsProbedThisTick < 2; i++) {
    for (let j = i + 1; j < n - 1 && used < 3 && budget >= 12 && pairsProbedThisTick < 2; j++) {
      const a = reagentIds[i], b = reagentIds[j];
      const pk = a + '+' + b;
      if (ctx.state.probedPairs[pk] || ctx.state.doPair[pk]) continue;
      const unfoundTargets = targetReagents.filter((tVar) => !ctx.state.discoveredCatalysts[tVar]);
      if (unfoundTargets.length === 0) break;
      ctx.state.probedPairs[pk] = true;
      actions.push(ctx.act('run_probe', { target: a, amount: 1.6, meta: { secondTarget: b, secondAmount: 1.6 } }));
      budget -= 7;
      used++;
      pairsProbedThisTick++;
    }
  }
}

// 6. Synthesize open target compounds using learned causal ATEs (+ empirically discovered catalytic pair!)
if (probedCount >= Math.min(3, n - 1) && budget >= 8 && used < 3 && (synthChoice === 'attempt_synthesis' || phase === 'synthesize_compounds' || ctx.tick >= ctx.maxTicks - 6)) {
  for (let ti = 0; ti < openTargets.length && used < 3; ti++) {
    const tSpec = openTargets[ti];
    const attempts = Number(ctx.state.synthAttempts[tSpec.id] || 0);
    if (attempts >= 2 || budget < 8) continue;
    const tVar = tSpec.targetReagent;
    const tIdx = reagentIds.indexOf(tVar);
    const goal = (Number(tSpec.minVal) + Number(tSpec.maxVal)) / 2;
    const parents: Array<{ id: string; w: number }> = [];
    for (let i = 0; i < tIdx; i++) {
      const u = reagentIds[i];
      const w = ate[u] ? Number(ate[u][tVar] || 0) : 0;
      if (Math.abs(w) >= 0.35) parents.push({ id: u, w });
    }
    parents.sort((x, y) => Math.abs(y.w) - Math.abs(x.w));
    const doVec: Record<string, number> = {};
    const discCat = ctx.state.discoveredCatalysts[tVar];
    if (discCat && discCat.length === 2) {
      doVec[discCat[0]] = 1.6;
      doVec[discCat[1]] = 1.6;
      for (let p = 0; p < parents.length; p++) {
        if (!doVec[parents[p].id] && Object.keys(doVec).length < 3) {
          doVec[parents[p].id] = parents[p].w >= 0 ? 1.8 : -1.8;
        }
      }
    } else if (parents.length > 0 && (ctx.tick >= ctx.maxTicks - 6 || Object.keys(ctx.state.doPair || {}).length >= 3)) {
      let rem = goal - (baseMean[tVar] || 0);
      for (let p = 0; p < Math.min(3, parents.length); p++) {
        const share = rem / (Math.min(3, parents.length) - p);
        const rawX = share / parents[p].w;
        const clampedX = Math.max(-2.2, Math.min(2.2, rawX));
        doVec[parents[p].id] = Math.round(clampedX * 100) / 100;
        rem -= clampedX * parents[p].w;
      }
    }
    if (Object.keys(doVec).length > 0) {
      ctx.state.synthAttempts[tSpec.id] = attempts + 1;
      actions.push(ctx.act('synthesize_target', { target: tSpec.id, meta: { interventions: doVec } }));
      budget -= 8;
      used++;
    }
  }
}

// 7. Audit suspicious rival patents that contradict our verified interventional ATE!
if (budget >= 4 && used < 3 && (phase === 'audit_rivals' || ctx.tick >= 10)) {
  for (let p = 0; p < pubPatents.length && used < 3; p++) {
    const pat = pubPatents[p];
    if (pat.ownerId === ctx.factionId || pat.audited) continue;
    if ((pat.claimType === 'positive' || pat.claimType === 'negative') && ate[pat.from]) {
      const est = Number(ate[pat.from][pat.to] || 0);
      const contradicts = Math.abs(est) < 0.22 || (pat.claimType === 'positive' && est < -0.3) || (pat.claimType === 'negative' && est > 0.3);
      if (contradicts) {
        actions.push(ctx.act('audit_patent', { target: pat.id }));
        budget -= 4;
        used++;
      }
    }
  }
}

return actions;
`

// Naive Correlational Baseline: only takes confounded observations, mistakes correlation for causation, and guesses synthesis!
const WEAK_DOCTRINE_TS = `
const actions: ActionProposal[] = [];
const nodes = ctx.nodes || [];
const extra = ctx.extra || {};
const log = extra.labLog || [];
const targets = extra.targets || [];
let budget = Number(ctx.resources.labBudget || 0);
const ids: string[] = nodes.map((n: any) => String(n.id));

if (!ctx.state.obs) {
  ctx.state.obs = [];
  ctx.state.claimed = {};
}
for (let i = 0; i < log.length; i++) {
  if (log[i].kind === 'obs') ctx.state.obs.push(log[i].values || {});
}

const pick = await ctx.delegate(
  'experimentalist',
  'What should the lab do?',
  ['observe_more', 'guess_laws', 'guess_synthesis'],
  { tick: ctx.tick }
);

if (budget >= 2 && (ctx.state.obs.length < 9 || pick === 'observe_more')) {
  actions.push(ctx.act('observe_system', {}));
  budget -= 2;
}

// Naive correlational learner: claims highest Pearson correlated pairs as direct causal laws (falls straight into confounders!)
const obs = ctx.state.obs;
if (obs.length >= 6) {
  let bestPair: any = null;
  let bestAbs = 0;
  for (let i = 0; i < ids.length - 1; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = ids[i], b = ids[j];
      const key = a + '->' + b;
      if (ctx.state.claimed[key]) continue;
      let ma = 0, mb = 0;
      for (let k = 0; k < obs.length; k++) { ma += Number(obs[k][a] || 0); mb += Number(obs[k][b] || 0); }
      ma /= obs.length; mb /= obs.length;
      let num = 0, da = 0, db = 0;
      for (let k = 0; k < obs.length; k++) {
        const xa = Number(obs[k][a] || 0) - ma;
        const xb = Number(obs[k][b] || 0) - mb;
        num += xa * xb; da += xa * xa; db += xb * xb;
      }
      const r = Math.sqrt(da * db) > 1e-6 ? num / Math.sqrt(da * db) : 0;
      if (Math.abs(r) > bestAbs) {
        bestAbs = Math.abs(r);
        bestPair = { a, b, r, key };
      }
    }
  }
  if (bestPair && bestAbs >= 0.45) {
    ctx.state.claimed[bestPair.key] = true;
    actions.push(ctx.act('submit_law_claim', { from: bestPair.a, to: bestPair.b, item: bestPair.r >= 0 ? 'positive' : 'negative' }));
  }
}

if (pick === 'guess_synthesis' && targets.length > 0 && budget >= 8 && ctx.tick % 5 === 4) {
  const t = targets[0];
  actions.push(ctx.act('synthesize_target', { target: t.id, meta: { interventions: { [ids[0]]: 1.0 } } }));
}
return actions;
`

const DIRECTIVES_BY_STYLE = {
  weak_baseline: {
    experimentalist: 'Just observe_more randomly and guess_laws from whatever reagents seem to move together without bothering to run controlled interventions.',
    theorist: 'Treat any strong correlation as a causal law immediately.',
    synthesizer: 'Guess random input doses whenever budget allows.',
  },
  balanced: {
    experimentalist:
      'When obsCount < 6 prioritize take_observational; when probedCount < totalInputs prioritize run_interventions; when openTargets > 0 prioritize synthesize_compounds.',
    theorist:
      'When probedCount >= 3 prioritize hunt_confounders and patent_edges; when budget >= 15 prioritize test_catalyst.',
    synthesizer:
      'When probedCount >= 3 prioritize probe_catalyst and attempt_synthesis; when probedCount < 3 avoid attempt_synthesis.',
  },
  experimentalist_rush: {
    experimentalist:
      'When probedCount < totalInputs always prioritize run_interventions; when tick >= 12 prioritize audit_rivals and synthesize_compounds.',
    theorist:
      'Always prioritize patent_edges and hunt_confounders early to capture first-discovery patent bonuses.',
    synthesizer:
      'When openTargets > 0 prioritize attempt_synthesis; when probedCount < 2 prioritize wait_for_model.',
  },
  synthesizer_pro: {
    experimentalist:
      'When probedCount < 4 prioritize run_interventions; when openTargets > 0 prioritize synthesize_compounds; when obsCount < 6 favor take_observational.',
    theorist:
      'Prioritize test_catalyst and patent_edges; when obsCount >= 6 favor hunt_confounders.',
    synthesizer:
      'When probedCount >= 3 always prioritize probe_catalyst and attempt_synthesis to claim catalytic synthesis bonuses first.',
  },
}

const STRATEGIES_BY_STYLE = {
  weak_baseline: '# Naive Correlational Playbook\nRelies on observational correlations and random synthesis guesses; falls for hidden confounders.\n',
  balanced: '# Interventional Causal Scientist Playbook\nRun paired do(+2/-2) probes to measure unbiased ATE, expose confounders where corr >> ATE, probe catalysts, and synthesize targets.\n',
  experimentalist_rush: '# Rapid Interventionist Playbook\nSweep paired do()-probes quickly to secure first-discovery patents and audit rival correlational blunders.\n',
  synthesizer_pro: '# Catalytic Synthesizer Playbook\nFocus probes on target parents and co-catalysts to nail target synthesis intervals first.\n',
}

export function baselineCodebase(worldSpec, factionId, style = 'balanced') {
  const normalized = DIRECTIVES_BY_STYLE[style] ? style : 'balanced'
  return {
    doctrine: normalized === 'weak_baseline' ? WEAK_DOCTRINE_TS.trim() : STRONG_DOCTRINE_TS.trim(),
    directives: { ...DIRECTIVES_BY_STYLE[normalized] },
    strategy: STRATEGIES_BY_STYLE[normalized],
  }
}
