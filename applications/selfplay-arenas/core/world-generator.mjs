// Generative Infinite World Mutator for the Self-Play Arena Suite.
// Procedurally synthesizes novel, richly storied, mechanically valid mutated WorldSpecs
// from any base world across any engine family so evolving Commander agents in `natlang evolve`
// can never memorize fixed scenarios. Supports optional Tinker Fast (`readout: json`) lore enrichment.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { loadVirtualNatlang } from '@natlang/node'
import { tinkerFastTier } from '../../routines/tiers.mjs'
import { hashString, makeRng } from './contract.mjs'
import { introspectEngine, renderApiReferenceMarkdown, renderEngineContractDts } from './introspect-engine.mjs'

export { introspectEngine, renderApiReferenceMarkdown, renderEngineContractDts }

/**
 * Built-in mechanical & narrative mutator catalog.
 * Each mutator applies bounded, invariant-preserving changes to compatible world parameters
 * while weaving matching strategic lore and objective pressures into the WorldSpec.
 */
export const MUTATOR_CATALOG = {
  scarcity_wave: {
    id: 'scarcity_wave',
    label: 'Scarcity Wave',
    tag: 'scarcity',
    summary: 'Supply reserves tighten across the theater; lean logistics and ruthless conservation decide survival.',
    objectiveClause: 'Endure severe resource scarcity where wasted upkeep or idle assets quickly become fatal.',
    storyHook: 'A protracted supply crunch has emptied regional granaries, fuel depots, and credit reserves before the first banner even moves.',
  },
  fog_dense: {
    id: 'fog_dense',
    label: 'Dense Fog & Static',
    tag: 'fog-of-war',
    summary: 'Reconnaissance degrades under thick fog, sensor jamming, and false-positive telemetry.',
    objectiveClause: 'Navigate heightened fog-of-war and deceptive signals through disciplined scouting and counter-intel.',
    storyHook: 'Blinding atmospheric interference and planted rumors cloak rival movements in layers of static and decoy trails.',
  },
  diplomatic_powderkeg: {
    id: 'diplomatic_powderkeg',
    label: 'Diplomatic Powderkeg',
    tag: 'diplomacy',
    summary: 'Rivalries run hot, pacts are razor-thin, and opportunists wait to punish overextension.',
    objectiveClause: 'Exploit shifting rivalries and volatile coalitions without falling prey to sudden betrayal.',
    storyHook: 'Old border grudges and leaked treaties have turned every council chamber into a tinderbox of sudden alignments.',
  },
  bounty_rush: {
    id: 'bounty_rush',
    label: 'Bounty Rush',
    tag: 'high-stakes',
    summary: 'High-value relics, contracts, and dossiers flood the theater on an accelerated clock.',
    objectiveClause: 'Race rivals for surging high-value relics, contracts, and strategic objectives before the compressed deadline.',
    storyHook: 'A sudden windfall of imperial bounties, unearthed caches, and urgent charters has ignited a frantic sprint.',
  },
  storm_surge: {
    id: 'storm_surge',
    label: 'Storm Surge',
    tag: 'hazards',
    summary: 'Violent environmental hazards, monsoons, worms, or civic crises strike faster and harder.',
    objectiveClause: 'Time operations around relentless storm and crisis cycles while turning hazard windows against rivals.',
    storyHook: 'Unseasonable tempests and cascading system shocks sweep the theater at punishing intervals.',
  },
  asym_underdog: {
    id: 'asym_underdog',
    label: 'Asymmetric Underdog',
    tag: 'asymmetric',
    summary: 'Material power is skewed at the opening bell, forcing leaner factions into clever counter-play.',
    objectiveClause: 'Overcome an uneven starting balance through sharper tempo, positioning, and worker delegation.',
    storyHook: 'One rival enters the arena heavily provisioned from foreign patrons, leaving leaner contenders to win by cunning.',
  },
}

export const MUTATOR_IDS = Object.keys(MUTATOR_CATALOG)

export const TWIST_CATALOG = {
  eclipse_reckoning: {
    id: 'eclipse_reckoning',
    label: 'Eclipse Reckoning',
    preferredMutators: ['bounty_rush', 'fog_dense'],
    hook: 'An ominous eclipse compresses the campaign clock while doubling the prestige of contested prizes.',
    objectiveAddendum: 'Claim decisive ground early before the eclipse deadline locks final standings.',
  },
  shattered_truce: {
    id: 'shattered_truce',
    label: 'Shattered Truce',
    preferredMutators: ['diplomatic_powderkeg'],
    hook: 'The mediating envoy vanished on the eve of the summit, leaving every rival suspecting foul play.',
    objectiveAddendum: 'Read rival intent carefully and pivot swiftly as fragile truces fracture.',
  },
  iron_winter: {
    id: 'iron_winter',
    label: 'Iron Winter',
    preferredMutators: ['scarcity_wave', 'storm_surge'],
    hook: 'Bitter gales and frozen lanes cut throughput in half, turning every surviving supply artery into gold.',
    objectiveAddendum: 'Safeguard core logistics while outlasting attrition under punishing weather cycles.',
  },
  shadow_market: {
    id: 'shadow_market',
    label: 'Shadow Market',
    preferredMutators: ['fog_dense', 'bounty_rush'],
    hook: 'Black-ledger brokers flood the theater with forged manifests, hidden caches, and double-edged intel.',
    objectiveAddendum: 'Separate genuine opportunities from decoys and capitalize before rivals verify the truth.',
  },
  gilded_underdog: {
    id: 'gilded_underdog',
    label: 'Gilded Underdog',
    preferredMutators: ['asym_underdog', 'bounty_rush'],
    hook: 'A heavily backed incumbent expects an easy coronation, yet nimble insurgents eye the same crown.',
    objectiveAddendum: 'Punish complacent overreach and convert asymmetric openings into a late-match upset.',
  },
  crimson_tide: {
    id: 'crimson_tide',
    label: 'Crimson Tide',
    preferredMutators: ['storm_surge', 'diplomatic_powderkeg'],
    hook: 'Relentless shocks and aggressive rival doctrines turn every contested frontier into a rolling brawl.',
    objectiveAddendum: 'Balance decisive strikes with resilient defense as escalating shocks reshape the map.',
  },
}

export const TWIST_IDS = Object.keys(TWIST_CATALOG)

const INTENSITY_CONFIG = {
  low: { mutatorCount: 1, perturb: 0.12, tickDelta: 2, styleShiftProb: 0.35, nameShiftProb: 0.25 },
  medium: { mutatorCount: 2, perturb: 0.22, tickDelta: 4, styleShiftProb: 0.65, nameShiftProb: 0.5 },
  high: { mutatorCount: 3, perturb: 0.32, tickDelta: 6, styleShiftProb: 0.9, nameShiftProb: 0.75 },
}

// Known compatible styles per engine family so mutated factions always use valid baseline styles
const FAMILY_STYLES = {
  'grand-strategy-hex': ['balanced', 'fortress', 'aggressive', 'diplomatic'],
  'guild-markets': ['arbitrage', 'monopolist', 'smuggler', 'balanced'],
  'fleet-armada': ['balanced', 'ew_ambush', 'wolfpack', 'carrier_doctrine'],
  'colony-frontier': ['industrial', 'eco_fortress', 'balanced', 'raider'],
  'syndicate-espionage': ['balanced', 'ghost', 'counterspy', 'disinfo'],
  'dungeon-lords': ['overlord_attrition', 'tactical_guild', 'delver_rush', 'balanced'],
  'ecological-dominion': ['swarm_expand', 'balanced', 'apex_predator', 'adaptive_migrator'],
  'maritime-archipelago': ['armada', 'privateer', 'merchant_prince', 'balanced'],
  'cyber-grid-wars': ['balanced', 'red_blitz', 'blue_zero_trust', 'red_stealth'],
  'civic-chronicle': ['balanced', 'populist', 'authoritarian', 'technocrat'],
  'rail-barons': ['transcontinental', 'freight_cartel', 'express_monopoly', 'balanced'],
  'arcane-conclave': ['leyline_architect', 'conclave_warden', 'rift_heretic', 'balanced'],
  'orbital-megastructure': ['swarm_builder', 'belt_logistics', 'balanced', 'patent_shark'],
  'nomad-steppe': ['balanced', 'iron_horde', 'silk_broker', 'winter_survivor'],
  'bio-lab-crisis': ['balanced', 'vaccine_sprint', 'rapid_containment', 'stealth_strain'],
  'causal-alchemy-lab': ['balanced', 'experimentalist_rush', 'synthesizer_pro'],
  'forensic-syndicate': ['balanced', 'cryptanalyst_lead', 'counter_fixer_pro'],
  'oracle-exchange': ['balanced', 'signal_hunter', 'risk_arb'],
  'byzantine-mesh': ['balanced', 'anomaly_hunter_pro', 'mesh_architect'],
  'treaty-tribunal': ['balanced', 'tribunal_hawk', 'opportunist_envoy'],
}

const TITLE_ADJECTIVES = [
  'Ashen',
  'Shattered',
  'Obsidian',
  'Gilded',
  'Crimson',
  'Tempest',
  'Veiled',
  'Ironbound',
  'Sunken',
  'fractured',
  'Eclipse',
  'Restless',
  'Cobalt',
  'Hollow',
  'Stormlit',
  'Sovereign',
].map((w) => w[0].toUpperCase() + w.slice(1))

const TITLE_SUBTITLES = [
  'Reckoning',
  'Gambit',
  'Crucible',
  'Fracture',
  'Vanguard',
  'Conclave',
  'Upheaval',
  'Dominion',
  'Shatterpoint',
  'Blockade',
  'Covenant',
  'Tempest',
]

const FACTION_EPITHETS = [
  'of the Black Ledger',
  'of the Iron Vigil',
  'of the Gilded Spire',
  'of the Ashen Banner',
  'of the Storm Watch',
  'of the Shattered Seal',
  'of the Deep Compact',
  'of the Crimson Tide',
  'of the Silent Loom',
  'of the High Reach',
]

const PERSONALITY_MODIFIERS = [
  'Now hardened by recent setbacks, they prize tempo and ruthless exploitation of weak flanks.',
  'Driven by a bitter territorial vendetta, they escalate aggressively whenever rivals appear distracted.',
  'Suspicious of formal treaties, they hedge every commitment with contingency reserves and scouts.',
  'Obsessed with high-value objectives, they sacrifice peripheral safety to seize decisive prizes first.',
  'Methodical and defensive under pressure, they grind down overextended opponents through attrition.',
  'Opportunistic and fluid, they pivot rapidly between diplomacy, misdirection, and surgical strikes.',
  'Emboldened by secret patrons, they gamble early on bold logistics and unconventional routes.',
  'Scarred by earlier crises, they stockpile buffers before launching concentrated late-match pushes.',
]

const HEX_STORM_TERRAINS = ['plains', 'mountains', 'river-crossing', 'port', 'ruin']

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v))
}

function roundTo(v, digits = 3) {
  const f = 10 ** digits
  return Math.round(v * f) / f
}

function pick(rng, arr) {
  if (!arr.length) return undefined
  return arr[Math.floor(rng() * arr.length)]
}

function shuffleWithRng(rng, arr) {
  const copy = [...arr]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

function normalizeSeed(seed) {
  if (typeof seed === 'number' && Number.isFinite(seed)) {
    const u = Math.abs(Math.trunc(seed)) >>> 0
    return u || 1
  }
  const str = String(seed ?? '1').trim()
  if (/^\d+$/.test(str)) {
    const n = Number(str) >>> 0
    return n || 1
  }
  return hashString(str) || 1
}

function inferFamily(baseWorld, explicitFamily) {
  if (explicitFamily) return explicitFamily
  const id = String(baseWorld?.id || '')
  if (id.startsWith('hex-') || 'stormInterval' in baseWorld) return 'grand-strategy-hex'
  if (id.startsWith('mkt-') || ('cities' in baseWorld && 'routes' in baseWorld)) return 'guild-markets'
  if (id.startsWith('flt-') || 'sectors' in baseWorld) return 'fleet-armada'
  if (id.startsWith('col-') || 'resourceRichness' in baseWorld) return 'colony-frontier'
  if (id.startsWith('syn-') || 'crackdownThreshold' in baseWorld) return 'syndicate-espionage'
  if (id.startsWith('dng-') || 'overlordMana' in baseWorld) return 'dungeon-lords'
  if (id.startsWith('eco-') || 'habitatCount' in baseWorld) return 'ecological-dominion'
  if (id.startsWith('mar-') || (baseWorld?.config && 'windShiftPeriod' in baseWorld.config)) return 'maritime-archipelago'
  if (id.startsWith('cyb-') || 'wormSpreadRate' in baseWorld) return 'cyber-grid-wars'
  if (id.startsWith('civ-') || 'wardCount' in baseWorld) return 'civic-chronicle'
  if (id.startsWith('rail-')) return 'rail-barons'
  if (id.startsWith('arc-')) return 'arcane-conclave'
  if (id.startsWith('orb-')) return 'orbital-megastructure'
  if (id.startsWith('stp-')) return 'nomad-steppe'
  if (id.startsWith('bio-')) return 'bio-lab-crisis'
  if (id.startsWith('lab-')) return 'causal-alchemy-lab'
  if (id.startsWith('for-')) return 'forensic-syndicate'
  if (id.startsWith('orc-')) return 'oracle-exchange'
  if (id.startsWith('byz-')) return 'byzantine-mesh'
  if (id.startsWith('trt-')) return 'treaty-tribunal'
  return null
}

function compatibleStylesForFaction(faction, baseWorld, family, availableStyles) {
  // Respect asymmetric side/role invariants first!
  if (family === 'cyber-grid-wars' || faction.side === 'blue' || faction.side === 'red') {
    if (faction.side === 'blue') return ['balanced', 'blue_zero_trust']
    if (faction.side === 'red') return ['red_blitz', 'red_stealth', 'balanced']
  }
  if (family === 'bio-lab-crisis' || faction.side === 'agency' || faction.side === 'pathogen') {
    if (faction.side === 'pathogen') return ['stealth_strain', 'balanced']
    if (faction.side === 'agency') return ['balanced', 'vaccine_sprint', 'rapid_containment']
  }
  if (family === 'dungeon-lords' || faction.role === 'overlord' || faction.role === 'guild') {
    if (faction.role === 'overlord') return ['overlord_attrition', 'balanced']
    if (faction.role === 'guild') return ['tactical_guild', 'delver_rush', 'balanced']
  }
  if (Array.isArray(availableStyles) && availableStyles.length) {
    return availableStyles.filter((s) => s !== 'weak_baseline')
  }
  if (family && FAMILY_STYLES[family]) {
    return FAMILY_STYLES[family]
  }
  const fromBase = [...new Set((baseWorld.factions || []).map((f) => f.style).filter((s) => s && s !== 'weak_baseline'))]
  return fromBase.length ? fromBase : ['balanced']
}

function perturbNumber(rng, value, pct, { min = -Infinity, max = Infinity, integer = false, bias = 0 } = {}) {
  const factor = 1 + bias + (rng() * 2 - 1) * pct
  const next = clamp(value * factor, min, max)
  return integer ? Math.round(next) : roundTo(next, 3)
}

function perturbScoringWeights(rng, weights, pct, { bountyBoost = false, powderkeg = false } = {}) {
  if (!weights || typeof weights !== 'object') return
  for (const key of Object.keys(weights)) {
    if (typeof weights[key] !== 'number') continue
    let bias = 0
    if (bountyBoost && /relic|contract|monopoly|ew|control/i.test(key)) bias += 0.22
    if (powderkeg && /combat|dominance|sabotage|monopoly/i.test(key)) bias += 0.16
    weights[key] = perturbNumber(rng, weights[key], pct, { min: 0.65, max: 1.75, bias })
  }
}

function resolveTwist(twist, rng) {
  if (!twist) {
    const id = pick(rng, TWIST_IDS)
    return { ...TWIST_CATALOG[id] }
  }
  if (typeof twist === 'string') {
    const key = twist.trim().toLowerCase()
    if (TWIST_CATALOG[key]) return { ...TWIST_CATALOG[key] }
    if (MUTATOR_CATALOG[key]) {
      const m = MUTATOR_CATALOG[key]
      return {
        id: m.id,
        label: m.label,
        preferredMutators: [m.id],
        hook: m.storyHook,
        objectiveAddendum: m.objectiveClause,
      }
    }
    return {
      id: 'custom_twist',
      label: 'Custom Twist',
      preferredMutators: [],
      hook: twist.trim(),
      objectiveAddendum: `Adapt to the scenario twist: ${twist.trim()}`,
    }
  }
  if (typeof twist === 'object') {
    return {
      id: String(twist.id || 'custom_twist'),
      label: String(twist.label || 'Custom Twist'),
      preferredMutators: Array.isArray(twist.preferredMutators) ? twist.preferredMutators : [],
      hook: String(twist.hook || twist.description || 'Unexpected conditions reshape the strategic landscape.'),
      objectiveAddendum: String(twist.objectiveAddendum || 'Adapt decisively to the mutated conditions.'),
    }
  }
  const id = pick(rng, TWIST_IDS)
  return { ...TWIST_CATALOG[id] }
}

/**
 * Mutate any base WorldSpec from any engine family into a fresh, richly storied,
 * mechanically valid WorldSpec with deterministic seeding.
 *
 * @param {object} baseWorld - Any valid WorldSpec from any registered engine family.
 * @param {number|string} [seed=1] - Deterministic generation seed.
 * @param {object} [options]
 * @param {'low'|'medium'|'high'} [options.intensity='medium']
 * @param {string|object|null} [options.twist=null] - Known twist ID, mutator ID, or custom narrative twist.
 * @param {string[]|null} [options.mutators=null] - Optional explicit mutator IDs to force.
 * @param {string|null} [options.family=null] - Optional engine family ID hint.
 * @param {string[]|null} [options.availableStyles=null] - Optional style pool override.
 * @returns {object} Fresh mutated WorldSpec (never mutates `baseWorld`).
 */
export function mutateWorldSpec(
  baseWorld,
  seed = 1,
  { intensity = 'medium', twist = null, mutators: forcedMutators = null, family = null, availableStyles = null } = {},
) {
  if (!baseWorld || typeof baseWorld !== 'object' || !baseWorld.id || !Array.isArray(baseWorld.factions)) {
    throw new Error('mutateWorldSpec requires a valid baseWorld with id and factions[].')
  }
  const normSeed = normalizeSeed(seed)
  const level = INTENSITY_CONFIG[intensity] ? intensity : 'medium'
  const cfg = INTENSITY_CONFIG[level]
  const rng = makeRng((normSeed ^ hashString(`mutate:${baseWorld.id}:${level}:${String(twist ?? '')}`)) >>> 0)
  const detectedFamily = inferFamily(baseWorld, family)

  const world = structuredClone(baseWorld)
  world.id = `gen-${baseWorld.id}-${normSeed}`
  world.split = 'generated'
  world.generated = true
  world.baseWorldId = baseWorld.id
  world.generationSeed = normSeed
  world.intensity = level

  // 1. Choose twist & active mutators
  const resolvedTwist = resolveTwist(twist, rng)
  const activeMutators = []
  if (Array.isArray(forcedMutators) && forcedMutators.length) {
    for (const m of forcedMutators) {
      if (MUTATOR_CATALOG[m] && !activeMutators.includes(m)) activeMutators.push(m)
    }
  }
  if (!activeMutators.length) {
    for (const pref of resolvedTwist.preferredMutators || []) {
      if (MUTATOR_CATALOG[pref] && activeMutators.length < cfg.mutatorCount && !activeMutators.includes(pref)) {
        activeMutators.push(pref)
      }
    }
    const pool = shuffleWithRng(
      rng,
      MUTATOR_IDS.filter((id) => !activeMutators.includes(id)),
    )
    while (activeMutators.length < cfg.mutatorCount && pool.length) {
      activeMutators.push(pool.shift())
    }
  }

  const hasMut = (id) => activeMutators.includes(id)
  const scarcity = hasMut('scarcity_wave')
  const fogDense = hasMut('fog_dense')
  const powderkeg = hasMut('diplomatic_powderkeg')
  const bountyRush = hasMut('bounty_rush')
  const stormSurge = hasMut('storm_surge')
  const asymUnderdog = hasMut('asym_underdog')

  // 2. Vary maxTicks cleanly within safe mechanical bounds (>= 12)
  const baseTicks = Number.isInteger(baseWorld.maxTicks) ? baseWorld.maxTicks : 24
  let tickShift = Math.round((rng() * 2 - 1) * cfg.tickDelta)
  if (bountyRush) tickShift -= 2
  if (scarcity && !bountyRush) tickShift += 1
  const minTicks = Math.max(12, Math.round(baseTicks * 0.72))
  const maxTicks = Math.min(44, Math.max(minTicks + 4, Math.round(baseTicks * 1.32)))
  world.maxTicks = clamp(baseTicks + tickShift, minTicks, maxTicks)

  // 3. Mutate faction roster (preserving faction IDs, sides, roles, and map-bound anchors!)
  let favoredIdx = -1
  let underdogIdx = -1
  if (asymUnderdog && world.factions.length >= 2) {
    // Prefer picking a non-zero rival as the favored juggernaut so faction[0] (often the evolved protagonist) faces an underdog challenge
    favoredIdx = world.factions.length > 1 ? 1 + Math.floor(rng() * (world.factions.length - 1)) : 0
    underdogIdx = 0
    if (underdogIdx === favoredIdx) underdogIdx = (favoredIdx + 1) % world.factions.length
  }

  const usedEpithets = new Set()
  world.factions = world.factions.map((faction, idx) => {
    const f = { ...faction }
    const stylePool = compatibleStylesForFaction(f, baseWorld, detectedFamily, availableStyles)
    if (stylePool.length > 1 && rng() < cfg.styleShiftProb) {
      const altStyles = stylePool.filter((s) => s !== f.style)
      f.style = pick(rng, altStyles.length ? altStyles : stylePool)
    }

    // Mutate faction name with fresh epithet (keeps recognizable root while distinguishing mutated scenarios)
    if (rng() < cfg.nameShiftProb) {
      const candidates = FACTION_EPITHETS.filter((e) => !usedEpithets.has(e))
      const ep = pick(rng, candidates.length ? candidates : FACTION_EPITHETS)
      usedEpithets.add(ep)
      const baseName = String(f.name || f.id).replace(/\s+of the .+$/, '')
      f.name = `${baseName} ${ep}`
    }

    // Mutate personality with fresh tactical temperament & mutator reaction
    const modLine = pick(rng, PERSONALITY_MODIFIERS)
    const extraFlair =
      idx === favoredIdx
        ? ' Backed by abundant opening reserves, they press early material superiority.'
        : idx === underdogIdx
          ? ' Starting lean against a richer rival, they rely on precision tactics and opportunistic timing.'
          : powderkeg
            ? ' Quick to suspect betrayal, they leverage diplomacy as a weapon.'
            : ''
    f.personality = `${String(f.personality || '').trim()} ${modLine}${extraFlair}`.trim()

    // Apply safe resource perturbations for asymmetric/scarcity modifiers
    const asymBias = idx === favoredIdx ? 0.24 : idx === underdogIdx ? -0.14 : 0
    const resBias = (scarcity ? -0.18 : 0) + asymBias

    if (typeof f.startCash === 'number') {
      f.startCash = perturbNumber(rng, f.startCash, cfg.perturb, { min: 140, max: 1200, integer: true, bias: resBias })
    }
    if (typeof f.startTreasury === 'number') {
      f.startTreasury = perturbNumber(rng, f.startTreasury, cfg.perturb, { min: 32, max: 140, integer: true, bias: resBias })
    }
    if (typeof f.startGrain === 'number') {
      f.startGrain = perturbNumber(rng, f.startGrain, cfg.perturb, { min: 18, max: 75, integer: true, bias: resBias })
    }
    if (typeof f.startInfluence === 'number') {
      f.startInfluence = perturbNumber(rng, f.startInfluence, cfg.perturb, { min: 14, max: 60, integer: true, bias: asymBias })
    }
    if (f.startingResources && typeof f.startingResources === 'object') {
      const nextRes = { ...f.startingResources }
      for (const [k, v] of Object.entries(nextRes)) {
        if (typeof v === 'number') {
          const floor = k === 'intel' ? 5 : 20
          nextRes[k] = perturbNumber(rng, v, cfg.perturb, { min: floor, max: Math.max(floor + 20, v * 1.8), integer: true, bias: resBias })
        }
      }
      f.startingResources = nextRes
    }
    return f
  })

  if (asymUnderdog && favoredIdx >= 0 && underdogIdx >= 0) {
    world.asymmetry = {
      favoredId: world.factions[favoredIdx].id,
      underdogId: world.factions[underdogIdx].id,
    }
  }

  // 4. Engine-aware, invariant-preserving mechanical mutations
  const p = cfg.perturb

  // Shared scoringWeights (guild-markets, fleet-armada, colony-frontier)
  if (world.scoringWeights && typeof world.scoringWeights === 'object') {
    perturbScoringWeights(rng, world.scoringWeights, p, { bountyBoost: bountyRush, powderkeg })
  }

  // grand-strategy-hex
  if (typeof world.stormInterval === 'number') {
    const bias = stormSurge ? -0.32 : 0
    world.stormInterval = perturbNumber(rng, world.stormInterval, p, { min: 3, max: 9, integer: true, bias })
  }
  if (Array.isArray(world.stormTerrains) && stormSurge) {
    const missing = HEX_STORM_TERRAINS.filter((t) => !world.stormTerrains.includes(t))
    if (missing.length) world.stormTerrains = [...world.stormTerrains, pick(rng, missing)]
  }

  // guild-markets
  if (typeof world.weatherFrequency === 'number') {
    const bias = (stormSurge ? 0.35 : 0) + (fogDense ? 0.15 : 0)
    world.weatherFrequency = perturbNumber(rng, world.weatherFrequency, p, { min: 0.05, max: 0.42, bias })
  }
  if (typeof world.contractFrequency === 'number') {
    const bias = bountyRush ? -0.3 : 0
    world.contractFrequency = perturbNumber(rng, world.contractFrequency, p, { min: 2, max: 6, integer: true, bias })
  }
  if (Array.isArray(world.cities)) {
    world.cities = world.cities.map((c) => {
      const next = { ...c }
      if (typeof next.baseTariff === 'number') {
        next.baseTariff = perturbNumber(rng, next.baseTariff, p * 0.8, {
          min: 0.03,
          max: 0.22,
          bias: scarcity ? 0.18 : 0,
        })
      }
      if (typeof next.guardLevel === 'number') {
        next.guardLevel = perturbNumber(rng, next.guardLevel, p * 0.8, {
          min: 0.15,
          max: 0.88,
          bias: fogDense ? -0.15 : powderkeg ? 0.12 : 0,
        })
      }
      if (typeof next.marketDepth === 'number') {
        next.marketDepth = perturbNumber(rng, next.marketDepth, p * 0.7, {
          min: 0.72,
          max: 1.55,
          bias: scarcity ? -0.16 : bountyRush ? 0.14 : 0,
        })
      }
      return next
    })
  }
  if (Array.isArray(world.routes)) {
    world.routes = world.routes.map((r) => {
      const next = { ...r }
      if (typeof next.banditRisk === 'number') {
        next.banditRisk = perturbNumber(rng, next.banditRisk, p, {
          min: 0.04,
          max: 0.55,
          bias: (fogDense ? 0.2 : 0) + (scarcity ? 0.15 : 0),
        })
      }
      if (typeof next.weatherRisk === 'number') {
        next.weatherRisk = perturbNumber(rng, next.weatherRisk, p, {
          min: 0.04,
          max: 0.55,
          bias: stormSurge ? 0.3 : 0,
        })
      }
      return next
    })
  }

  // fleet-armada
  if (Array.isArray(world.sectors)) {
    world.sectors = world.sectors.map((s) => {
      const next = { ...s }
      if (typeof next.strategicValue === 'number') {
        next.strategicValue = perturbNumber(rng, next.strategicValue, p, {
          min: 0.8,
          max: 3.6,
          bias: bountyRush ? 0.18 : 0,
        })
      }
      return next
    })
  }

  // colony-frontier
  if (typeof world.sectorCount === 'number') {
    world.sectorCount = perturbNumber(rng, world.sectorCount, p * 0.6, { min: 16, max: 24, integer: true })
  }
  if (typeof world.relicCount === 'number' && detectedFamily === 'colony-frontier') {
    world.relicCount = perturbNumber(rng, world.relicCount, p, {
      min: 4,
      max: 12,
      integer: true,
      bias: bountyRush ? 0.3 : 0,
    })
  }
  if (world.resourceRichness && typeof world.resourceRichness === 'object') {
    const nextRich = { ...world.resourceRichness }
    for (const k of Object.keys(nextRich)) {
      if (typeof nextRich[k] === 'number') {
        nextRich[k] = perturbNumber(rng, nextRich[k], p, {
          min: 0.55,
          max: 1.65,
          bias: scarcity ? -0.22 : bountyRush ? 0.1 : 0,
        })
      }
    }
    world.resourceRichness = nextRich
  }
  if (world.hazardProfile && typeof world.hazardProfile === 'object') {
    const hz = { ...world.hazardProfile }
    if (typeof hz.cadence === 'number') {
      hz.cadence = perturbNumber(rng, hz.cadence, p, { min: 4, max: 12, integer: true, bias: stormSurge ? -0.28 : 0 })
    }
    if (typeof hz.severity === 'number') {
      hz.severity = perturbNumber(rng, hz.severity, p, { min: 0.35, max: 1.15, bias: stormSurge ? 0.25 : 0 })
    }
    world.hazardProfile = hz
  }
  if (world.wildlifeProfile && typeof world.wildlifeProfile === 'object') {
    const wl = { ...world.wildlifeProfile }
    if (typeof wl.density === 'number') {
      wl.density = perturbNumber(rng, wl.density, p, { min: 0.15, max: 0.65, bias: stormSurge ? 0.18 : 0 })
    }
    if (typeof wl.aggression === 'number') {
      wl.aggression = perturbNumber(rng, wl.aggression, p, { min: 0.15, max: 0.65, bias: powderkeg ? 0.15 : 0 })
    }
    world.wildlifeProfile = wl
  }

  // syndicate-espionage
  if (typeof world.crackdownThreshold === 'number') {
    world.crackdownThreshold = perturbNumber(rng, world.crackdownThreshold, p * 0.7, {
      min: 54,
      max: 92,
      integer: true,
      bias: powderkeg ? -0.1 : 0,
    })
  }
  if (typeof world.patrolIntensity === 'number') {
    world.patrolIntensity = perturbNumber(rng, world.patrolIntensity, p, {
      min: 0.12,
      max: 0.48,
      bias: (fogDense ? 0.2 : 0) + (stormSurge ? 0.15 : 0),
    })
  }
  if (typeof world.dossierSpawnRate === 'number') {
    world.dossierSpawnRate = perturbNumber(rng, world.dossierSpawnRate, p, {
      min: 2,
      max: 5,
      integer: true,
      bias: bountyRush ? -0.25 : 0,
    })
  }
  if (typeof world.initialDossiers === 'number') {
    world.initialDossiers = perturbNumber(rng, world.initialDossiers, p, {
      min: 4,
      max: 12,
      integer: true,
      bias: bountyRush ? 0.25 : 0,
    })
  }
  if (typeof world.startingFunds === 'number') {
    world.startingFunds = perturbNumber(rng, world.startingFunds, p, {
      min: 20,
      max: 60,
      integer: true,
      bias: scarcity ? -0.22 : 0,
    })
  }
  if (typeof world.startingIntel === 'number') {
    world.startingIntel = perturbNumber(rng, world.startingIntel, p, {
      min: 8,
      max: 26,
      integer: true,
      bias: fogDense ? -0.18 : 0,
    })
  }
  if (typeof world.cipherMultiplier === 'number') {
    world.cipherMultiplier = perturbNumber(rng, world.cipherMultiplier, p * 0.6, {
      min: 1.05,
      max: 1.55,
      bias: bountyRush ? 0.12 : 0,
    })
  }

  // dungeon-lords
  if (typeof world.overlordMana === 'number') {
    const bias = (scarcity ? -0.15 : 0) + (asymUnderdog ? 0.18 : 0)
    world.overlordMana = perturbNumber(rng, world.overlordMana, p, { min: 44, max: 90, integer: true, bias })
  }
  if (typeof world.overlordRegen === 'number') {
    world.overlordRegen = perturbNumber(rng, world.overlordRegen, p, {
      min: 10,
      max: 22,
      integer: true,
      bias: scarcity ? -0.14 : 0,
    })
  }
  if (typeof world.roomCount === 'number') {
    world.roomCount = perturbNumber(rng, world.roomCount, p * 0.5, { min: 12, max: 18, integer: true })
  }
  if (typeof world.relicCount === 'number' && detectedFamily === 'dungeon-lords') {
    world.relicCount = perturbNumber(rng, world.relicCount, p, {
      min: 1,
      max: 3,
      integer: true,
      bias: bountyRush ? 0.35 : 0,
    })
  }
  if (typeof world.decoyCount === 'number') {
    world.decoyCount = perturbNumber(rng, world.decoyCount, p, {
      min: 1,
      max: 5,
      integer: true,
      bias: fogDense ? 0.3 : 0,
    })
  }
  if (typeof world.initialTraps === 'number') {
    world.initialTraps = perturbNumber(rng, world.initialTraps, p, {
      min: 2,
      max: 7,
      integer: true,
      bias: stormSurge ? 0.25 : 0,
    })
  }
  if (world.modifiers && typeof world.modifiers === 'object') {
    const mods = { ...world.modifiers }
    for (const k of Object.keys(mods)) {
      if (typeof mods[k] === 'number') {
        const bias =
          (fogDense && /jam/i.test(k) ? 0.25 : 0) +
          (powderkeg && /sabotage/i.test(k) ? 0.25 : 0) +
          (bountyRush && /relic/i.test(k) ? 0.25 : 0)
        mods[k] = perturbNumber(rng, mods[k], p, { min: 0.7, max: 1.55, bias })
      }
    }
    world.modifiers = mods
  }

  // ecological-dominion
  if (typeof world.habitatCount === 'number') {
    world.habitatCount = perturbNumber(rng, world.habitatCount, p * 0.5, { min: 16, max: 24, integer: true })
  }
  if (typeof world.fertility === 'number') {
    world.fertility = perturbNumber(rng, world.fertility, p, {
      min: 0.72,
      max: 1.32,
      bias: scarcity ? -0.18 : bountyRush ? 0.12 : 0,
    })
  }
  if (typeof world.seasonLength === 'number') {
    world.seasonLength = perturbNumber(rng, world.seasonLength, p, {
      min: 4,
      max: 9,
      integer: true,
      bias: stormSurge ? -0.22 : 0,
    })
  }

  // maritime-archipelago
  if (world.config && typeof world.config === 'object') {
    const mc = { ...world.config }
    if (typeof mc.relicCount === 'number') {
      mc.relicCount = perturbNumber(rng, mc.relicCount, p, {
        min: 2,
        max: 7,
        integer: true,
        bias: bountyRush ? 0.3 : 0,
      })
    }
    if (typeof mc.monsoonCount === 'number') {
      mc.monsoonCount = perturbNumber(rng, mc.monsoonCount, p, {
        min: 1,
        max: 4,
        integer: true,
        bias: stormSurge ? 0.35 : 0,
      })
    }
    if (typeof mc.windShiftPeriod === 'number') {
      mc.windShiftPeriod = perturbNumber(rng, mc.windShiftPeriod, p, {
        min: 3,
        max: 8,
        integer: true,
        bias: stormSurge ? -0.25 : 0,
      })
    }
    if (typeof mc.startWindIdx === 'number') {
      mc.startWindIdx = Math.floor(rng() * 8)
    }
    if (typeof mc.startGold === 'number') {
      mc.startGold = perturbNumber(rng, mc.startGold, p, {
        min: 170,
        max: 380,
        integer: true,
        bias: scarcity ? -0.2 : 0,
      })
    }
    if (typeof mc.startTimber === 'number') {
      mc.startTimber = perturbNumber(rng, mc.startTimber, p, {
        min: 22,
        max: 56,
        integer: true,
        bias: scarcity ? -0.2 : 0,
      })
    }
    world.config = mc
  }

  // cyber-grid-wars
  if (typeof world.nodeCount === 'number') {
    world.nodeCount = perturbNumber(rng, world.nodeCount, p * 0.5, { min: 16, max: 28, integer: true })
  }
  if (typeof world.initialHoneypots === 'number') {
    world.initialHoneypots = perturbNumber(rng, world.initialHoneypots, p, {
      min: 1,
      max: 5,
      integer: true,
      bias: fogDense ? 0.25 : 0,
    })
  }
  if (typeof world.basePatchLevel === 'number') {
    world.basePatchLevel = clamp(
      Math.round(world.basePatchLevel + (stormSurge ? -1 : rng() < 0.35 ? (rng() < 0.5 ? -1 : 1) : 0)),
      0,
      3,
    )
  }
  if (typeof world.wormSpreadRate === 'number') {
    world.wormSpreadRate = perturbNumber(rng, world.wormSpreadRate, p, {
      min: 0.08,
      max: 0.52,
      bias: stormSurge ? 0.25 : 0,
    })
  }
  if (typeof world.falsePositiveRate === 'number') {
    world.falsePositiveRate = perturbNumber(rng, world.falsePositiveRate, p, {
      min: 0.06,
      max: 0.38,
      bias: fogDense ? 0.35 : 0,
    })
  }

  // civic-chronicle
  if (typeof world.startStability === 'number') {
    world.startStability = perturbNumber(rng, world.startStability, p * 0.5, {
      min: 56,
      max: 78,
      integer: true,
      bias: stormSurge || powderkeg ? -0.08 : 0,
    })
  }
  if (typeof world.collapseThreshold === 'number') {
    world.collapseThreshold = perturbNumber(rng, world.collapseThreshold, p * 0.5, {
      min: 16,
      max: 25,
      integer: true,
      bias: powderkeg ? 0.08 : 0,
    })
  }
  if (Array.isArray(world.crises)) {
    world.crises = world.crises.map((c) => {
      const next = { ...c }
      if (typeof next.severity === 'number') {
        next.severity = perturbNumber(rng, next.severity, p, {
          min: 0.7,
          max: 1.5,
          bias: stormSurge ? 0.22 : 0,
        })
      }
      if (typeof next.startTick === 'number') {
        const shifted = next.startTick + Math.round((rng() * 2 - 1) * 2)
        next.startTick = clamp(shifted, 1, Math.max(2, world.maxTicks - 4))
      }
      if (typeof next.duration === 'number') {
        next.duration = clamp(next.duration + (stormSurge ? 1 : 0), 2, Math.max(3, Math.floor(world.maxTicks / 2)))
      }
      return next
    })
  }

  // 5. Synthesize fresh title, dynamically woven story lore & objective twist
  const adj = pick(rng, TITLE_ADJECTIVES)
  const sub = pick(rng, TITLE_SUBTITLES)
  const mutLabels = activeMutators.map((id) => MUTATOR_CATALOG[id].label)
  world.title = `${baseWorld.title} — ${adj} ${sub}`

  const mutatorHooks = activeMutators.map((id) => MUTATOR_CATALOG[id].storyHook).join(' ')
  const factionSpotlight =
    world.factions.length >= 2
      ? `Foremost among the contenders, ${world.factions[0].name} squares off against ${world.factions
          .slice(1)
          .map((f) => f.name)
          .join(', ')}.`
      : ''
  world.story = [String(baseWorld.story || '').trim(), resolvedTwist.hook, mutatorHooks, factionSpotlight]
    .filter(Boolean)
    .join(' ')

  const primaryMut = MUTATOR_CATALOG[activeMutators[0]]
  world.objective = [
    String(baseWorld.objective || '').trim(),
    `[Twist: ${resolvedTwist.label}] ${resolvedTwist.objectiveAddendum}`,
    primaryMut ? `[Mutators: ${mutLabels.join(', ')}] ${primaryMut.objectiveClause}` : '',
  ]
    .filter(Boolean)
    .join(' ')

  world.mutators = activeMutators
  world.mutatorDetails = activeMutators.map((id) => ({
    id,
    label: MUTATOR_CATALOG[id].label,
    summary: MUTATOR_CATALOG[id].summary,
  }))
  world.twist = {
    id: resolvedTwist.id,
    label: resolvedTwist.label,
    hook: resolvedTwist.hook,
  }
  const existingTags = Array.isArray(baseWorld.tags) ? baseWorld.tags : []
  world.tags = [...new Set([...existingTags, 'generated', `intensity-${level}`, resolvedTwist.id, ...activeMutators])]

  return world
}

/**
 * Synthesize `count` diverse novel worlds evenly stratified across all provided engine families.
 * Guarantees unique `world.id` across the entire batch so self-play leagues & `natlang evolve`
 * can generate 60, 100, or 1000+ unseen worlds on demand with zero memorization.
 *
 * @param {Array<object>} engines - Array of engine family modules (e.g. `ENGINE_FAMILIES`).
 * @param {number} [count=30] - Number of novel worlds to synthesize.
 * @param {number} [baseSeed=1001] - Deterministic base seed for the batch.
 * @param {object} [options]
 * @param {Array<'low'|'medium'|'high'>} [options.intensities=['low','medium','high']]
 * @returns {Array<{ family: string, engine: object, world: object, baseWorldId: string, seed: number, mutators: string[], twist: object }>}
 */
export function generateNovelBatch(
  engines,
  count = 30,
  baseSeed = 1001,
  { intensities = ['low', 'medium', 'high'] } = {},
) {
  if (!Array.isArray(engines) || engines.length === 0) {
    throw new Error('generateNovelBatch requires a non-empty array of engine family modules.')
  }
  const total = Math.max(0, Math.trunc(Number(count) || 0))
  if (total === 0) return []

  const normBase = normalizeSeed(baseSeed)
  const rng = makeRng(normBase ^ 0x9e3779b9)
  const nFamilies = engines.length

  // Rotate family starting offset deterministically while keeping exact stratified counts (max diff <= 1)
  const startOffset = Math.floor(rng() * nFamilies)
  const orderedEngines = engines.map((_, i) => engines[(startOffset + i) % nFamilies])

  // Per-family shuffled base world cursor so every base world in a family is sampled evenly before repeating
  const familyCursors = new Map()
  for (const eng of orderedEngines) {
    const famRng = makeRng((normBase ^ hashString(eng.FAMILY_ID || 'fam')) >>> 0)
    const worlds = Array.isArray(eng.WORLDS) ? shuffleWithRng(famRng, eng.WORLDS) : []
    familyCursors.set(eng.FAMILY_ID, { worlds, cursor: 0 })
  }

  const validIntensities =
    Array.isArray(intensities) && intensities.length ? intensities : ['low', 'medium', 'high']
  const seenIds = new Set()
  const batch = []

  for (let i = 0; i < total; i++) {
    const engine = orderedEngines[i % nFamilies]
    const tracker = familyCursors.get(engine.FAMILY_ID)
    if (!tracker || !tracker.worlds.length) continue
    const baseWorld = tracker.worlds[tracker.cursor % tracker.worlds.length]
    tracker.cursor++

    let itemSeed = ((normBase + (i + 1) * 7919 + hashString(`${engine.FAMILY_ID}:${baseWorld.id}:${tracker.cursor}`)) >>> 0) || 1
    const intensity = validIntensities[i % validIntensities.length]
    const twistId = TWIST_IDS[(i + Math.floor(rng() * TWIST_IDS.length)) % TWIST_IDS.length]

    let world = mutateWorldSpec(baseWorld, itemSeed, {
      intensity,
      twist: twistId,
      family: engine.FAMILY_ID,
    })
    // Guarantee strict global uniqueness even under arbitrary seed collisions
    let bump = 1
    while (seenIds.has(world.id)) {
      itemSeed = ((itemSeed + bump * 104729) >>> 0) || 1
      bump++
      world = mutateWorldSpec(baseWorld, itemSeed, {
        intensity,
        twist: twistId,
        family: engine.FAMILY_ID,
      })
    }
    seenIds.add(world.id)

    batch.push({
      family: engine.FAMILY_ID,
      engine,
      world,
      baseWorldId: baseWorld.id,
      seed: itemSeed,
      mutators: world.mutators,
      twist: world.twist,
    })
  }

  return batch
}

// Lazy-loaded NatLang function (`readout: json`) for Tinker Fast world lore enrichment
let enrichWorldFn = null
function getEnrichWorldFn() {
  if (!enrichWorldFn) {
    enrichWorldFn = loadVirtualNatlang(
      {
        'types.ts': `export interface RivalryEntry {
  from: string
  to: string
  reason: string
}
export interface FactionLoreEntry {
  id: string
  backstory: string
}
export interface WorldEnrichmentResult {
  title: string
  story: string
  objectiveHook: string
  rivalries: RivalryEntry[]
  factionLore: FactionLoreEntry[]
}
`,
        'enrich_world.nl': `---
description: Invent vivid faction backstories, rivalries, and atmospheric story hooks for a procedurally mutated competitive world scenario.
args:
  worldTitle: string
  baseStory: string
  objective: string
  mutators: unknown
  twist: unknown
  factions: unknown
returns: WorldEnrichmentResult
readout: json
---
1. Read the scenario title, base story, active mutators, twist, and faction roster.
2. Invent a punchy, atmospheric scenario title (3 to 7 words) and a vivid 3-sentence story hook that weaves together the mutators, the twist, and the factions' competing ambitions.
3. Write a crisp 1-sentence objectiveHook highlighting the strategic tension.
4. Invent 2 to 3 concrete rivalries between existing faction IDs (use the exact \`id\` values from \`factions\`).
5. For each faction in \`factions\`, write a tight 1-to-2 sentence backstory matching its existing personality and style, preserving its exact \`id\`.
`,
      },
      'enrich_world.nl',
    )
  }
  return enrichWorldFn
}

async function withTimeout(promise, timeoutMs, label = 'operation') {
  let timer = null
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs)
  })
  try {
    return await Promise.race([promise, timeoutPromise])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/**
 * Optionally enrich a procedurally generated WorldSpec using Tinker Fast (`readout: json`)
 * to invent vivid faction backstories, rivalries, and story hooks without modifying mechanical parameters.
 * Falls back gracefully to deterministic enrichment if Tinker is unavailable or times out.
 *
 * @param {object} worldSpec - Mutated (or base) WorldSpec.
 * @param {object|null} [tier=null] - Optional pre-created Tinker tier (from `tinkerFastTier()`).
 * @param {object} [options]
 * @param {number} [options.timeoutMs=12000]
 * @returns {Promise<object>} Cloned WorldSpec with enriched narrative fields and `enrichment` provenance.
 */
export async function enrichWorldWithTinker(worldSpec, tier = null, { timeoutMs = 12000 } = {}) {
  if (!worldSpec || typeof worldSpec !== 'object') {
    throw new Error('enrichWorldWithTinker requires a WorldSpec object.')
  }
  const enriched = structuredClone(worldSpec)
  let ownedTier = null

  try {
    let activeTier = tier
    if (!activeTier) {
      ownedTier = await tinkerFastTier()
      activeTier = ownedTier
    }
    const fn = getEnrichWorldFn()
    const factionSummary = (enriched.factions || []).map((f) => ({
      id: f.id,
      name: f.name,
      style: f.style || 'balanced',
      personality: f.personality || '',
    }))

    const raw = await withTimeout(
      activeTier.runtime.run(() =>
        fn(
          String(enriched.title || enriched.id),
          String(enriched.story || ''),
          String(enriched.objective || ''),
          enriched.mutators || [],
          enriched.twist || null,
          factionSummary,
        ),
      ),
      timeoutMs,
      'enrichWorldWithTinker',
    )

    if (!raw || typeof raw !== 'object') {
      throw new Error('Tinker enrichment returned a non-object payload')
    }

    if (typeof raw.title === 'string' && raw.title.trim().length >= 3) {
      enriched.title = raw.title.trim().slice(0, 120)
    }
    if (typeof raw.story === 'string' && raw.story.trim().length >= 20) {
      enriched.story = raw.story.trim().slice(0, 1200)
    }
    if (typeof raw.objectiveHook === 'string' && raw.objectiveHook.trim().length >= 10) {
      const hook = raw.objectiveHook.trim().slice(0, 260)
      if (!String(enriched.objective || '').includes(hook)) {
        enriched.objective = `${String(enriched.objective || '').trim()} ${hook}`.trim()
      }
    }

    const validIds = new Set((enriched.factions || []).map((f) => f.id))
    const rivalries = Array.isArray(raw.rivalries)
      ? raw.rivalries
          .filter((r) => r && validIds.has(r.from) && validIds.has(r.to) && r.from !== r.to && typeof r.reason === 'string')
          .slice(0, 6)
          .map((r) => ({ from: r.from, to: r.to, reason: r.reason.trim().slice(0, 200) }))
      : []

    if (Array.isArray(raw.factionLore)) {
      const loreById = new Map()
      for (const entry of raw.factionLore) {
        if (entry && validIds.has(entry.id) && typeof entry.backstory === 'string' && entry.backstory.trim()) {
          loreById.set(entry.id, entry.backstory.trim().slice(0, 320))
        }
      }
      enriched.factions = enriched.factions.map((f) => {
        const backstory = loreById.get(f.id)
        if (!backstory) return f
        return {
          ...f,
          backstory,
          personality: `${String(f.personality || '').trim()} ${backstory}`.trim(),
        }
      })
    }

    enriched.rivalries = rivalries
    enriched.enrichment = {
      source: 'tinker',
      model: activeTier.model || null,
      rivalriesCount: rivalries.length,
    }
    return enriched
  } catch (err) {
    // Graceful fallback: synthesize deterministic rivalries so callers never fail hard on transient Tinker outages
    const rng = makeRng(hashString(`fallback-enrich:${enriched.id}`))
    const factions = enriched.factions || []
    const rivalries = []
    for (let i = 0; i < Math.min(3, factions.length); i++) {
      const a = factions[i]
      const b = factions[(i + 1) % factions.length]
      if (a && b && a.id !== b.id) {
        const hook = pick(rng, [
          'disputed frontier claims and sabotaged supply convoys',
          'a leaked pre-war treaty that undercut mutual trust',
          'competing bids for the theater’s highest-value prizes',
        ])
        rivalries.push({ from: a.id, to: b.id, reason: `${a.name} resents ${b.name} over ${hook}.` })
      }
    }
    enriched.rivalries = rivalries
    enriched.enrichment = {
      source: 'fallback',
      reason: err?.message || String(err),
      rivalriesCount: rivalries.length,
    }
    return enriched
  } finally {
    if (ownedTier) await ownedTier.close?.()
  }
}

/**
 * Materialize a complete starter workspace (including `API_REFERENCE.md`, `BRIEF.md`,
 * `doctrine.ts`, `worker_directives.json`, and `strategy.md`) for any mutated WorldSpec.
 */
export function materializeMutatedWorkspace(
  engine,
  worldSpec,
  workspaceDir,
  {
    factionId = null,
    verifyScript = resolve(import.meta.dirname, 'verify-match.mjs'),
    worldFile = null,
    workerMode = 'sim',
  } = {},
) {
  if (!engine || !worldSpec || !workspaceDir) {
    throw new Error('materializeMutatedWorkspace requires engine, worldSpec, and workspaceDir.')
  }
  const targetFaction =
    (factionId && worldSpec.factions.find((f) => f.id === factionId)) || worldSpec.factions[0]
  const wsDir = resolve(workspaceDir)
  mkdirSync(wsDir, { recursive: true })

  const weakBase = engine.baselineCodebase(worldSpec, targetFaction.id, 'weak_baseline')
  const verifyArgs = worldFile
    ? `node ${verifyScript} --world ${worldSpec.id} --world-file ${resolve(worldFile)} --workspace . --worker ${workerMode}`
    : `node ${verifyScript} --world ${worldSpec.id} --workspace . --worker ${workerMode}`
  const inspectArgs = worldFile
    ? `node ${verifyScript} --world ${worldSpec.id} --world-file ${resolve(worldFile)} --inspect-obs`
    : `node ${verifyScript} --world ${worldSpec.id} --inspect-obs`

  const brief = [
    `# ${worldSpec.title} (${worldSpec.id})`,
    '',
    `- **Engine Family**: ${engine.FAMILY_META.title} (\`${engine.FAMILY_ID}\` · ${engine.FAMILY_META.genre})`,
    `- **Your Faction**: **${targetFaction.name}** (\`${targetFaction.id}\`) — *${targetFaction.personality}*`,
    `- **Rivals**: ${worldSpec.factions
      .filter((f) => f.id !== targetFaction.id)
      .map((f) => `${f.name} (${f.style || 'balanced'}: ${f.personality})`)
      .join('; ')}`,
    `- **Objective**: ${worldSpec.objective}`,
    `- **Match Length**: ${worldSpec.maxTicks} ticks`,
    `- **Specialist Worker Roles**: ${(engine.FAMILY_META.roles || []).join(', ')}`,
    '',
    '## World Lore',
    worldSpec.story,
    '',
    '## Your Task',
    '1. Read `types.d.ts` and `API_REFERENCE.md` first for the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and live tick-0 observation/action examples.',
    '2. Edit `doctrine.ts` (executed per tick in NatLang\'s native TypeScript runtime, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (sharp `<360`-char conditional playbooks) so your faction beats `weak_baseline` and outperforms rivals.',
    '3. Inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` in the verifier output to eliminate illegal moves, counter winning rival phase mixes, and discover hidden world regimes.',
    '',
    'Verify or inspect tick-0 observation anytime:',
    '```sh',
    verifyArgs,
    inspectArgs,
    '```',
  ].join('\n')

  const apiRef = renderApiReferenceMarkdown(engine, worldSpec, {
    factionId: targetFaction.id,
    verifyScript,
    worldFile: worldFile ? resolve(worldFile) : null,
  })
  const contractDts = renderEngineContractDts(engine, worldSpec, { factionId: targetFaction.id })

  writeFileSync(join(wsDir, 'BRIEF.md'), brief + '\n', 'utf8')
  writeFileSync(join(wsDir, 'API_REFERENCE.md'), apiRef, 'utf8')
  writeFileSync(join(wsDir, 'types.d.ts'), contractDts, 'utf8')
  writeFileSync(join(wsDir, 'doctrine.ts'), weakBase.doctrine.trim() + '\n', 'utf8')
  writeFileSync(join(wsDir, 'worker_directives.json'), JSON.stringify(weakBase.directives || {}, null, 2) + '\n', 'utf8')
  writeFileSync(join(wsDir, 'strategy.md'), (weakBase.strategy || `# Strategy for ${worldSpec.title}\n`) + '\n', 'utf8')

  return {
    workspaceDir: wsDir,
    factionId: targetFaction.id,
    files: ['BRIEF.md', 'API_REFERENCE.md', 'types.d.ts', 'doctrine.ts', 'worker_directives.json', 'strategy.md'],
  }
}
