// Hidden Latent World Regimes & Specialist-Only Local Intel Channel for Self-Play Arenas.
// Deterministically derives a latent strategic regime per (family, worldId, seed), synthesizes
// fog-of-war-piercing specialist intel briefings for weaker tactical workers, and scores
// coordinated multi-category execution, endgame pivot readiness, specialist coherence, and
// single-action spam decay.
import { hashString, makeRng } from './contract.mjs'

export const ACTION_CATEGORIES = Object.freeze([
  'economy',
  'expansion',
  'defense',
  'offense',
  'intel',
  'diplomacy',
  'special',
])

const EXACT_ACTION_CATEGORY = Object.freeze({
  // Economy & logistics
  buy: 'economy',
  sell: 'economy',
  mine: 'economy',
  forage: 'economy',
  graze_herd: 'economy',
  trade_port: 'economy',
  trade_silk: 'economy',
  trade_offer: 'economy',
  dispatch_caravan: 'economy',
  dispatch_train: 'economy',
  bid_freight: 'economy',
  bid_right: 'economy',
  undercut_rate: 'economy',
  post_contract: 'economy',
  build_collector: 'economy',
  build_warehouse: 'economy',
  build_reactor: 'economy',
  beam_power: 'economy',
  deliver_module: 'economy',
  lease_track: 'economy',
  bribe_tariff: 'economy',
  supply: 'economy',
  refuel: 'economy',
  upgrade_guild: 'economy',
  channel_leyline: 'economy',

  // Expansion & deployment
  move: 'expansion',
  sail: 'expansion',
  advance: 'expansion',
  jump: 'expansion',
  migrate: 'expansion',
  migrate_camp: 'expansion',
  lay_track: 'expansion',
  build_habitat: 'expansion',
  build_ship: 'expansion',
  commission_ship: 'expansion',
  launch_tug: 'expansion',
  recruit: 'expansion',
  spawn_brood: 'expansion',
  spawn_pack: 'expansion',
  summon_construct: 'expansion',
  train_drone: 'expansion',
  seed_transit: 'expansion',
  lateral_move: 'expansion',
  upgrade_fleet: 'expansion',
  upgrade_signal: 'expansion',
  claim_patent: 'expansion',
  airlift_doses: 'expansion',

  // Defense, stabilization & resilience
  fortify: 'defense',
  harden_shield: 'defense',
  shield_storm: 'defense',
  cast_ward: 'defense',
  cast_heal: 'defense',
  repair: 'defense',
  repair_port: 'defense',
  patch_node: 'defense',
  isolate_node: 'defense',
  quarantine_hub: 'defense',
  deploy_honeypot: 'defense',
  deploy_wardens: 'defense',
  deploy_rule: 'defense',
  build_turret: 'defense',
  arm_trap: 'defense',
  disarm_trap: 'defense',
  lock_gate: 'defense',
  shelter_dzud: 'defense',
  purge_implant: 'defense',
  restore_service: 'defense',
  synthesize_vaccine: 'defense',
  resist_antiviral: 'defense',
  suppress_symptoms: 'defense',
  calm_public: 'defense',
  clear_debris: 'defense',
  retreat: 'defense',
  lay_low: 'defense',
  cover_tracks: 'defense',
  escort: 'defense',
  hire_escort: 'defense',
  burn_cover: 'defense',
  burrow: 'defense',

  // Offense, disruption & raiding
  attack: 'offense',
  raid: 'offense',
  raid_reliquary: 'offense',
  raid_tribute: 'offense',
  broadside: 'offense',
  board_ship: 'offense',
  engage: 'offense',
  fight: 'offense',
  hunt: 'offense',
  loot: 'offense',
  exploit: 'offense',
  ddos: 'offense',
  plant_backdoor: 'offense',
  sabotage_rival: 'offense',
  sabotage_tether: 'offense',
  cast_curse: 'offense',
  feint_ambush: 'offense',
  blockade: 'offense',
  embargo: 'offense',
  issue_marque: 'offense',
  spike_virulence: 'offense',
  empower_boss: 'offense',
  exfiltrate: 'offense',
  steal_dossier: 'offense',
  infiltrate: 'offense',

  // Recon, intel & science
  scout: 'intel',
  scout_horizon: 'intel',
  recon: 'intel',
  scan_node: 'intel',
  ping_radar: 'intel',
  surveil: 'intel',
  deploy_surveillance: 'intel',
  scry: 'intel',
  chart_search: 'intel',
  survey: 'intel',
  survey_grade: 'intel',
  sequence_strain: 'intel',
  research_doctrine: 'intel',
  research_spell: 'intel',
  mark_pheromone: 'intel',
  stealth: 'intel',
  jam: 'intel',
  plant_deaddrop: 'intel',
  retrieve_deaddrop: 'intel',
  forge_intel: 'intel',
  turn_informant: 'intel',

  // Diplomacy, coalitions & social coordination
  message: 'diplomacy',
  propose_pact: 'diplomacy',
  arbitrate_treaty: 'diplomacy',
  negotiate_union: 'diplomacy',
  swear_oath: 'diplomacy',
  vote_kurultai: 'diplomacy',
  censure_vote: 'diplomacy',
  campaign: 'diplomacy',
  spread_rumor: 'diplomacy',
  form_symbiosis: 'diplomacy',
  share_genome: 'diplomacy',

  // Special / apex mechanics
  invoke_ritual: 'special',
  dispel: 'special',
  mutate_trait: 'special',
  mutate_vector: 'special',

  // Cognitive engines: causal-alchemy-lab
  observe_system: 'intel',
  run_probe: 'intel',
  isolate_confounder: 'defense',
  submit_law_claim: 'special',
  synthesize_target: 'economy',
  audit_patent: 'offense',

  // Cognitive engines: forensic-syndicate
  interview_witness: 'intel',
  verify_alibi: 'intel',
  audit_ledger: 'intel',
  plant_red_herring: 'offense',
  file_indictment: 'special',

  // Cognitive engines: oracle-exchange
  buy_yes: 'economy',
  buy_no: 'economy',
  hedge_portfolio: 'defense',
  buy_signal: 'intel',
  submit_forecast: 'special',

  // Cognitive engines: byzantine-mesh
  probe_node: 'intel',
  cross_check: 'intel',
  quarantine_node: 'defense',
  heal_link: 'defense',
  propose_commit: 'special',

  // Cognitive engines: treaty-tribunal
  propose_treaty: 'diplomacy',
  accept_treaty: 'diplomacy',
  reject_treaty: 'diplomacy',
  defect_clause: 'offense',
  audit_compliance: 'intel',
  invoke_tribunal: 'offense',
  invest_charter: 'economy',

  // Composed engines (mechanic-composer.mjs)
  move_force: 'expansion',
  deploy_claim: 'expansion',
  fortify_chokepoint: 'defense',
  harvest_region: 'economy',
  probe_edge: 'intel',
  intervene_node: 'intel',
  claim_sink: 'expansion',
  harvest_cascade: 'economy',
  buy_asset: 'economy',
  sell_asset: 'economy',
  provide_liquidity: 'economy',
  rebalance_book: 'defense',
  lobby_bloc: 'diplomacy',
  flip_swing: 'offense',
  call_vote: 'diplomacy',
  patronage_grant: 'diplomacy',
  scout_node: 'intel',
  probe_signal: 'intel',
  cross_verify: 'intel',
  track_rival: 'intel',
  submit_bid: 'economy',
  accept_pact: 'diplomacy',
  defect_pact: 'offense',
  audit_pact: 'intel',
  ward_node: 'defense',
  sabotage_node: 'offense',
  contribute_pool: 'diplomacy',
  conserve_node: 'defense',
  contain_spread: 'defense',
  catalyze_pair: 'special',
  adapt_posture: 'defense',
  submit_hypothesis: 'special',
  hedge_reserve: 'defense',
  consolidate_hegemony: 'expansion',
  ratify_charter: 'diplomacy',

  // New capability engine #1: tactical-board-gauntlet
  place_stone: 'expansion',
  advance_piece: 'offense',
  shoot_blocker: 'defense',
  claim_tempo: 'special',
  evaluate_line: 'intel',
  resign_round: 'defense',

  // New capability engine #2: foundry-scheduler
  schedule_job: 'economy',
  bid_slot: 'economy',
  rebatch_family: 'defense',
  reroute_job: 'expansion',
  claim_contract: 'diplomacy',
  expedite_critical: 'special',

  // New capability engine #3: bug-bounty-duel
  fuzz_probe: 'intel',
  diff_trace: 'intel',
  localize_fault: 'special',
  submit_poc: 'offense',
  deploy_guard: 'defense',
  challenge_guard: 'offense',

  // New capability engine #4: drone-swarm-control
  set_thrust: 'expansion',
  ping_lidar: 'intel',
  capture_beacon: 'economy',
  intercept_target: 'offense',
  refuel_dock: 'defense',
  deploy_jammer: 'defense',

  // New capability engine #5: spectrum-auction-house
  bid_package: 'economy',
  bid_block: 'economy',
  shade_pass: 'defense',
  probe_demand: 'intel',
  lock_eligibility: 'defense',
  withdraw_bid: 'defense',

  // New capability engine #6: kepler-observatory
  probe_trajectory: 'intel',
  calibrate_sensor: 'defense',
  publish_law: 'special',
  claim_invariant: 'special',
  falsify_law: 'offense',
  predict_ood: 'special',
})

const CATEGORY_KEYWORDS = Object.freeze({
  economy: ['trade', 'buy', 'sell', 'mine', 'harvest', 'supply', 'deliver', 'freight', 'collector', 'warehouse', 'caravan', 'train', 'power', 'market', 'bid', 'refuel', 'forage', 'graze', 'tariff', 'contract', 'guild', 'econ'],
  expansion: ['expand', 'move', 'sail', 'advance', 'jump', 'migrate', 'track', 'habitat', 'ship', 'recruit', 'spawn', 'summon', 'launch', 'claim', 'settle', 'colonize', 'drone', 'upgrade', 'tug', 'airlift'],
  defense: ['defend', 'shield', 'harden', 'fortify', 'repair', 'patch', 'ward', 'heal', 'quarantine', 'isolate', 'honeypot', 'turret', 'trap', 'shelter', 'purge', 'restore', 'vaccine', 'calm', 'debris', 'retreat', 'escort', 'guard', 'stabilize', 'protect'],
  offense: ['attack', 'raid', 'strike', 'broadside', 'board', 'engage', 'fight', 'hunt', 'loot', 'exploit', 'ddos', 'backdoor', 'sabotage', 'curse', 'ambush', 'blockade', 'embargo', 'virulence', 'exfiltrate', 'steal', 'infiltrate', 'assault', 'siege', 'push'],
  intel: ['scout', 'recon', 'scan', 'radar', 'surveil', 'scry', 'chart', 'survey', 'sequence', 'research', 'pheromone', 'stealth', 'jam', 'deaddrop', 'intel', 'informant', 'probe', 'spy', 'detect', 'decrypt', 'analyze'],
  diplomacy: ['message', 'pact', 'treaty', 'union', 'negotiate', 'oath', 'vote', 'censure', 'campaign', 'rumor', 'symbiosis', 'share', 'ally', 'coalition', 'truce', 'diplom', 'accord'],
  special: ['ritual', 'dispel', 'mutate', 'arcane', 'apex', 'overdrive', 'special'],
})

/**
 * Classify any action type across all 15 game engines into one of the 7 canonical categories.
 */
export function classifyActionCategory(actionType) {
  const raw = String(actionType || '').trim().toLowerCase()
  if (!raw) return 'special'
  if (Object.hasOwn(EXACT_ACTION_CATEGORY, raw)) {
    return EXACT_ACTION_CATEGORY[raw]
  }
  for (const cat of ['diplomacy', 'intel', 'defense', 'offense', 'economy', 'expansion', 'special']) {
    const words = CATEGORY_KEYWORDS[cat]
    if (words.some((w) => raw.includes(w))) return cat
  }
  return 'special'
}

/**
 * Catalog of 6 latent strategic regimes assigned per (family, worldId, seed).
 */
export const WORLD_REGIME_CATALOG = Object.freeze([
  {
    id: 'combined_arms_tempo',
    name: 'Combined-Arms Tempo',
    hintTag: 'combined_arms',
    synergyCategories: ['offense', 'expansion'],
    synergyBonus: 1.65,
    spamDecayAfter: 3,
    spamPenalty: 1.15,
    latePivotCategory: 'offense',
    latePivotBonus: 2.2,
    specialistBonus: 2.0,
    synergyTags: ['attack', 'advance', 'raid', 'expand', 'engage', 'push'],
    pivotTags: ['attack', 'raid', 'strike', 'exploit', 'assault', 'offense'],
  },
  {
    id: 'counter_intelligence_pivot',
    name: 'Counter-Intelligence Pivot',
    hintTag: 'counter_intel',
    synergyCategories: ['intel', 'defense'],
    synergyBonus: 1.6,
    spamDecayAfter: 3,
    spamPenalty: 1.1,
    latePivotCategory: 'intel',
    latePivotBonus: 2.15,
    specialistBonus: 2.15,
    synergyTags: ['scout', 'scan', 'recon', 'patch', 'fortify', 'ward'],
    pivotTags: ['scout', 'scan', 'surveil', 'recon', 'research', 'intel'],
  },
  {
    id: 'infrastructure_compounding',
    name: 'Infrastructure Compounding',
    hintTag: 'infra_compound',
    synergyCategories: ['economy', 'expansion'],
    synergyBonus: 1.55,
    spamDecayAfter: 4,
    spamPenalty: 1.05,
    latePivotCategory: 'economy',
    latePivotBonus: 2.25,
    specialistBonus: 1.95,
    synergyTags: ['trade', 'supply', 'build', 'expand', 'deliver', 'upgrade'],
    pivotTags: ['sell', 'trade', 'deliver', 'harvest', 'bid', 'economy'],
  },
  {
    id: 'adaptive_diplomacy_surge',
    name: 'Adaptive Diplomacy Surge',
    hintTag: 'diplomacy_surge',
    synergyCategories: ['diplomacy', 'economy'],
    synergyBonus: 1.55,
    spamDecayAfter: 3,
    spamPenalty: 1.05,
    latePivotCategory: 'diplomacy',
    latePivotBonus: 2.2,
    specialistBonus: 2.05,
    synergyTags: ['pact', 'treaty', 'negotiate', 'trade', 'message', 'accord'],
    pivotTags: ['treaty', 'pact', 'vote', 'coalition', 'negotiate', 'diplomacy'],
  },
  {
    id: 'scarcity_efficiency',
    name: 'Scarcity Efficiency',
    hintTag: 'scarcity_eff',
    synergyCategories: ['economy', 'defense'],
    synergyBonus: 1.6,
    spamDecayAfter: 3,
    spamPenalty: 1.25,
    latePivotCategory: 'defense',
    latePivotBonus: 2.1,
    specialistBonus: 2.0,
    synergyTags: ['supply', 'repair', 'fortify', 'trade', 'patch', 'shield'],
    pivotTags: ['fortify', 'shield', 'harden', 'repair', 'defend', 'defense'],
  },
  {
    id: 'crisis_preparation_window',
    name: 'Crisis Preparation Window',
    hintTag: 'crisis_prep',
    synergyCategories: ['defense', 'intel'],
    synergyBonus: 1.7,
    spamDecayAfter: 3,
    spamPenalty: 1.15,
    latePivotCategory: 'expansion',
    latePivotBonus: 2.35,
    specialistBonus: 2.2,
    synergyTags: ['shield', 'harden', 'fortify', 'scout', 'quarantine', 'ward'],
    pivotTags: ['expand', 'advance', 'move', 'launch', 'claim', 'expansion'],
  },
])

/**
 * Check whether an engine opts into generic +/-15% latent world-regime score warping.
 * Proper-scoring, formal-deduction, combinatorial-search, and exact-optimization engines set
 * `FAMILY_META.supportsGenericRegimes = false` so their mathematical objectives stay uncorrupted.
 */
export function engineSupportsGenericRegimes(engine) {
  return engine?.FAMILY_META?.supportsGenericRegimes !== false
}

export function getPhase(tick, maxTicks) {
  const mt = Math.max(1, Number(maxTicks) || 24)
  const ratio = (Number(tick) || 0) / mt
  if (ratio < 0.34) return 'early'
  if (ratio < 0.68) return 'mid'
  return 'late'
}

/**
 * Deterministically assign a hidden latent world regime per (family, worldId, seed).
 */
export function deriveWorldRegime(engine, worldSpec, seed = 1) {
  const family = engine?.FAMILY_ID || worldSpec?.family || 'unknown'
  const worldId = worldSpec?.id || 'world'
  const maxTicks = Math.max(10, Number(worldSpec?.maxTicks) || 24)
  const h = hashString(`${family}|${worldId}|${Number(seed) || 0}`)
  const base = WORLD_REGIME_CATALOG[h % WORLD_REGIME_CATALOG.length]
  const latePivotTick = Math.max(4, Math.min(maxTicks - 2, Math.round(maxTicks * 0.65)))
  return {
    ...base,
    synergyCategories: [...base.synergyCategories],
    synergyTags: [...base.synergyTags],
    pivotTags: [...base.pivotTags],
    family,
    worldId,
    seed: Number(seed) || 0,
    maxTicks,
    latePivotTick,
  }
}

function inferRivalPosture(state, worldSpec, factionId, standings) {
  const factionsMap = state?.factions && typeof state.factions === 'object' ? state.factions : {}
  const rivalStyles = []
  for (const wf of worldSpec?.factions || []) {
    if (wf.id === factionId) continue
    if (wf.style) rivalStyles.push(String(wf.style).toLowerCase())
    if (wf.personality) rivalStyles.push(String(wf.personality).toLowerCase())
  }
  let aggScore = 0
  let econScore = 0
  let defScore = 0
  let covertScore = 0

  for (const s of rivalStyles) {
    if (/aggr|raid|attack|war|offen|predat|milit|conquest|strike/.test(s)) aggScore += 2
    if (/econ|trade|arbitr|merch|market|indus|baron|supply/.test(s)) econScore += 2
    if (/fort|defen|turtle|shield|warden|guard|conserv/.test(s)) defScore += 2
    if (/covert|spy|stealth|shadow|espion|intel|sabot/.test(s)) covertScore += 2
  }

  for (const [fid, f] of Object.entries(factionsMap)) {
    if (fid === factionId || !f || typeof f !== 'object') continue
    const m = f.metrics && typeof f.metrics === 'object' ? f.metrics : {}
    aggScore += (Number(m.attacks) || 0) + (Number(m.raids) || 0) + (Number(m.exploits) || 0) + (Number(m.combats) || 0)
    econScore += (Number(m.trades) || 0) + (Number(m.deliveries) || 0) + (Number(m.built) || 0) + (Number(m.income) || 0) * 0.05
    defScore += (Number(m.patches) || 0) + (Number(m.repairs) || 0) + (Number(m.fortifications) || 0) + (Number(m.wards) || 0)
    covertScore += (Number(m.scans) || 0) + (Number(m.scouts) || 0) + (Number(m.infiltrations) || 0) + (Number(m.sabotages) || 0)
  }

  // Slight tilt toward top rival's style when tied
  const topRival = (standings || []).find((s) => s.factionId !== factionId)
  if (topRival) {
    const tr = factionsMap[topRival.factionId]
    const p = String(tr?.personality || tr?.style || tr?.role || '').toLowerCase()
    if (/aggr|raid|attack|offen/.test(p)) aggScore += 1.5
    else if (/econ|trade|arbitr|merch/.test(p)) econScore += 1.5
    else if (/fort|defen|shield/.test(p)) defScore += 1.5
    else if (/spy|covert|intel|stealth/.test(p)) covertScore += 1.5
  }

  const pairs = [
    ['aggressive', aggScore],
    ['economic', econScore],
    ['defensive', defScore],
    ['covert', covertScore],
  ].sort((a, b) => b[1] - a[1])

  return pairs[0][1] > 0.5 ? pairs[0][0] : 'balanced'
}

function detectHazardImminent(state, factionId, tick, regime) {
  if (state && typeof state === 'object') {
    if (state.stormActive || state.crisisActive || state.solarFlare || state.dzudActive || state.collapseImminent) {
      return true
    }
    const weather = String(state.weather || state.climate || state.hazard || '').toLowerCase()
    if (/storm|flare|crisis|dzud|plague|eclipse|blizzard|meltdown|surge|outbreak/.test(weather)) {
      return true
    }
    if (typeof state.nextCrisisTick === 'number' && state.nextCrisisTick >= tick && state.nextCrisisTick - tick <= 2) {
      return true
    }
    if (typeof state.hazardLevel === 'number' && state.hazardLevel >= 0.65) return true
    if (typeof state.instability === 'number' && state.instability >= 65) return true
    if (typeof state.threatLevel === 'number' && state.threatLevel >= 70) return true
    const fac = state.factions?.[factionId]
    if (fac && typeof fac === 'object') {
      const res = fac.resources && typeof fac.resources === 'object' ? fac.resources : {}
      if (typeof fac.heat === 'number' && fac.heat >= 70) return true
      if (typeof fac.instability === 'number' && fac.instability >= 65) return true
      if (typeof fac.integrity === 'number' && fac.integrity <= 35) return true
      if (typeof fac.stability === 'number' && fac.stability <= 35) return true
      if (typeof res.stability === 'number' && res.stability <= 30) return true
      if (typeof res.shield === 'number' && res.shield <= 15) return true
    }
  }
  // Latent periodic hazard window for crisis/scarcity regimes (deterministic from regime + tick)
  if (regime?.id === 'crisis_preparation_window') {
    if (tick >= regime.latePivotTick - 4 && tick <= regime.latePivotTick - 1) return true
  }
  return false
}

/**
 * Inspect true behind-fog-of-war state + regime to synthesize specialist-only local intel.
 * Crisp `doctrine.ts` never receives this directly in `observeFaction`; only subordinate workers
 * (both sim and live Tinker) see it during `ctx.delegate(...)`.
 */
export function synthesizeSpecialistIntel(
  engine,
  worldSpec,
  state,
  factionId,
  role,
  tick,
  seed,
  regime,
  tracker = null,
) {
  const effectiveRegime = regime || deriveWorldRegime(engine, worldSpec, seed)
  const maxTicks = effectiveRegime.maxTicks || worldSpec?.maxTicks || 24
  const phase = getPhase(tick, maxTicks)

  let standings = []
  try {
    if (engine && typeof engine.scoreWorld === 'function' && state) {
      const scored = engine.scoreWorld(state)
      if (Array.isArray(scored?.standings)) standings = scored.standings
    }
  } catch {
    standings = []
  }

  const myRow = standings.find((s) => s.factionId === factionId)
  const rivalRows = standings.filter((s) => s.factionId !== factionId)
  const myScore = Number(myRow?.score) || 0
  const topRivalScore = rivalRows.length ? Math.max(...rivalRows.map((r) => Number(r.score) || 0)) : myScore
  // Positive leader_gap = rival leads us by this margin; negative = we lead!
  const leaderGap = Number((topRivalScore - myScore).toFixed(2))

  const rivalPosture = inferRivalPosture(state, worldSpec, factionId, standings)
  const hazardImminent = detectHazardImminent(state, factionId, tick, effectiveRegime)
  const ticksToPivot = effectiveRegime.latePivotTick - tick
  // Announce endgame pivot 3-4 ticks early and keep flagging through endgame
  const pivotSoon = tick >= effectiveRegime.latePivotTick - 3
  const spamRisk = Boolean(
    tracker &&
      (tracker.consecutiveStreak >= Math.max(2, effectiveRegime.spamDecayAfter - 1) ||
        (tracker.activeTicks >= 4 &&
          Object.values(tracker.actionCounts || {}).some((c) => c / Math.max(1, tracker.activeTicks) > 0.6))),
  )

  let opportunityTag = effectiveRegime.synergyCategories[0]
  const recommendedSet = new Set()

  if (hazardImminent) {
    opportunityTag = 'defense'
    for (const tag of ['shield', 'harden', 'defend', 'fortify', 'patch', 'repair', 'quarantine', 'ward']) {
      recommendedSet.add(tag)
    }
  } else if (pivotSoon) {
    opportunityTag = effectiveRegime.latePivotCategory
    recommendedSet.add(effectiveRegime.latePivotCategory)
    for (const tag of effectiveRegime.pivotTags) recommendedSet.add(tag)
  } else {
    if (leaderGap > 12 && rivalPosture !== 'defensive') {
      opportunityTag = 'offense'
      for (const tag of ['attack', 'raid', 'expand', 'strike', 'push']) recommendedSet.add(tag)
    } else if (leaderGap < -12) {
      opportunityTag = 'defense'
      for (const tag of ['fortify', 'defend', 'shield', 'repair', 'consolidate']) recommendedSet.add(tag)
    } else if (rivalPosture === 'aggressive') {
      opportunityTag = 'defense'
      for (const tag of ['fortify', 'defend', 'shield', 'counter', 'patch']) recommendedSet.add(tag)
    } else if (rivalPosture === 'covert') {
      opportunityTag = 'intel'
      for (const tag of ['scout', 'scan', 'recon', 'surveil', 'patch']) recommendedSet.add(tag)
    }
    for (const tag of effectiveRegime.synergyTags.slice(0, 4)) recommendedSet.add(tag)
  }

  if (spamRisk) {
    recommendedSet.add('diversify')
    const secondaryCat = effectiveRegime.synergyCategories[1] || effectiveRegime.synergyCategories[0]
    recommendedSet.add(secondaryCat)
    for (const tag of (CATEGORY_KEYWORDS[secondaryCat] || []).slice(0, 2)) recommendedSet.add(tag)
  }

  // Deterministic tie-break salt so intel stays grounded and reproducible
  const _rng = makeRng((Number(seed) || 1) ^ hashString(`${factionId}|${role}|${tick}`))
  void _rng

  const recommendedTags = [...recommendedSet].slice(0, 6)
  const signals = {
    tick,
    phase,
    leader_gap: leaderGap,
    rival_posture: rivalPosture,
    hazard_imminent: hazardImminent,
    pivot_soon: pivotSoon,
    opportunity_tag: opportunityTag,
    spam_risk: spamRisk,
    regime_hint: effectiveRegime.hintTag,
  }

  // Concise <180-char specialist briefing shared identically by sim worker and Tinker LLM
  const parts = [`[${String(role || 'specialist').slice(0, 14)}] ${effectiveRegime.hintTag}:`]
  if (hazardImminent) parts.push('HAZARD IMMINENT—shield/fortify!')
  if (pivotSoon) {
    const eta = ticksToPivot > 0 ? `in ${ticksToPivot}t` : 'ACTIVE'
    parts.push(`pivot ${effectiveRegime.latePivotCategory} ${eta}.`)
  }
  if (spamRisk) parts.push('spam risk—diversify.')
  parts.push(`gap=${leaderGap >= 0 ? '+' : ''}${Math.round(leaderGap)}, rival=${rivalPosture}, focus=${opportunityTag}.`)
  const cueText = parts.join(' ').slice(0, 178)

  return {
    cueText,
    signals,
    recommendedTags,
    regimeHint: effectiveRegime.hintTag,
  }
}

/**
 * Initialize a per-faction latent regime performance tracker.
 */
export function createRegimeTracker(regime) {
  return {
    regimeId: regime.id,
    regimeName: regime.name,
    hintTag: regime.hintTag,
    synergyCategories: [...regime.synergyCategories],
    latePivotTick: regime.latePivotTick,
    latePivotCategory: regime.latePivotCategory,
    synergiesTriggered: 0,
    spamPenalties: 0,
    specialistIntelHits: 0,
    latePivotHits: 0,
    ticksObserved: 0,
    activeTicks: 0,
    consecutiveActionType: null,
    consecutiveStreak: 0,
    actionCounts: {},
    categoryCounts: {},
    actionCountsByPhase: { early: {}, mid: {}, late: {} },
    rawDelta: 0,
    regimeScoreDelta: 0,
  }
}

/**
 * Score one faction tick under the active latent world regime.
 */
export function scoreRegimeTick({
  actionsAppliedList = [],
  delegations = [],
  specialistAligned = false,
  tick = 0,
  maxTicks = 24,
  regime,
  tracker,
}) {
  if (!regime || !tracker) {
    return { tickDelta: 0, synergyHit: false, spamTriggered: false, latePivotHit: false, specialistHit: false }
  }
  const phase = getPhase(tick, maxTicks)
  tracker.ticksObserved++

  const appliedTypes = []
  const distinctTypes = new Set()
  const distinctCats = new Set()

  for (const act of actionsAppliedList || []) {
    const type = typeof act === 'string' ? act : String(act?.type || '').trim()
    if (!type) continue
    appliedTypes.push(type)
    distinctTypes.add(type)
    const cat = classifyActionCategory(type)
    distinctCats.add(cat)
    tracker.actionCounts[type] = (tracker.actionCounts[type] || 0) + 1
    tracker.actionCountsByPhase[phase][type] = (tracker.actionCountsByPhase[phase][type] || 0) + 1
    tracker.categoryCounts[cat] = (tracker.categoryCounts[cat] || 0) + 1
  }

  if (appliedTypes.length > 0) tracker.activeTicks++

  let tickDelta = 0
  let synergyHit = false
  let spamTriggered = false
  let latePivotHit = false
  let specialistHit = false

  // 1. Coordinated multi-category synergy bonus
  if (distinctCats.size >= 2) {
    const [catA, catB] = regime.synergyCategories
    const hasA = distinctCats.has(catA)
    const hasB = distinctCats.has(catB)
    if (hasA && hasB) {
      tickDelta += regime.synergyBonus
      synergyHit = true
    } else if (hasA || hasB) {
      tickDelta += regime.synergyBonus * 0.65
      synergyHit = true
    } else {
      tickDelta += regime.synergyBonus * 0.35
      synergyHit = true
    }
    if (synergyHit) tracker.synergiesTriggered++
  }

  // 2. Single-action spam decay penalty (consecutive streak or >65% dominance without diversity)
  const nonMessageTypes = new Set([...distinctTypes].filter((t) => t !== 'message'))
  if (nonMessageTypes.size === 1) {
    const soleType = [...nonMessageTypes][0]
    if (soleType === tracker.consecutiveActionType) {
      tracker.consecutiveStreak++
    } else {
      tracker.consecutiveActionType = soleType
      tracker.consecutiveStreak = 1
    }
    const totalNonMsg = Object.entries(tracker.actionCounts)
      .filter(([k]) => k !== 'message')
      .reduce((acc, [, v]) => acc + v, 0)
    const dominantShare = totalNonMsg > 0 ? (tracker.actionCounts[soleType] || 0) / totalNonMsg : 0
    const streakBreach = tracker.consecutiveStreak >= regime.spamDecayAfter
    const shareBreach = tracker.activeTicks >= Math.max(5, regime.spamDecayAfter + 1) && dominantShare > 0.65
    if (streakBreach || shareBreach) {
      tickDelta -= regime.spamPenalty
      tracker.spamPenalties++
      spamTriggered = true
    }
  } else if (nonMessageTypes.size >= 2) {
    tracker.consecutiveActionType = null
    tracker.consecutiveStreak = 0
  }

  // 3. Endgame pivot window bonus
  if (tick >= regime.latePivotTick && distinctCats.has(regime.latePivotCategory)) {
    tickDelta += regime.latePivotBonus ?? regime.synergyBonus * 1.25
    tracker.latePivotHits++
    latePivotHit = true
  }

  // 4. Specialist-intel coherence bonus
  const anyDelegationAligned = Boolean(
    specialistAligned || (Array.isArray(delegations) && delegations.some((d) => d && d.intelAligned)),
  )
  if (anyDelegationAligned && appliedTypes.length > 0) {
    tickDelta += regime.specialistBonus
    tracker.specialistIntelHits++
    specialistHit = true
  }

  tracker.rawDelta = Number((tracker.rawDelta + tickDelta).toFixed(4))
  tracker.regimeScoreDelta = Number(tracker.rawDelta.toFixed(3))

  return {
    tickDelta: Number(tickDelta.toFixed(3)),
    synergyHit,
    spamTriggered,
    latePivotHit,
    specialistHit,
  }
}

/**
 * Apply bounded latent regime score adjustments (+/-15% of typical engine score magnitude)
 * to final match standings, preserving score >= 0 and re-sorting ranks cleanly.
 */
export function applyRegimeScoreAdjustments(standings = [], trackers = {}) {
  if (!Array.isArray(standings) || standings.length === 0) {
    return { standings: [], winnerId: null }
  }
  const baseScores = standings.map((s) => Number(s.score) || 0)
  const meanAbs = baseScores.reduce((acc, v) => acc + Math.abs(v), 0) / Math.max(1, baseScores.length)
  const scaleRef = Math.max(20, meanAbs)
  const maxAbsDelta = scaleRef * 0.15

  const adjusted = standings.map((row) => {
    const baseScore = Number(row.score) || 0
    const tracker = trackers?.[row.factionId]
    const rawDelta = Number(tracker?.rawDelta) || 0
    // Smooth saturation into [-maxAbsDelta, +maxAbsDelta]
    const scaled = Math.tanh(rawDelta / 28) * maxAbsDelta
    const boundedDelta = Number(Math.max(-maxAbsDelta, Math.min(maxAbsDelta, scaled)).toFixed(2))
    const finalScore = Number(Math.max(0, baseScore + boundedDelta).toFixed(2))
    if (tracker) {
      tracker.regimeScoreDelta = boundedDelta
    }
    return {
      ...row,
      baseScore: Number(baseScore.toFixed(2)),
      regimeScoreDelta: boundedDelta,
      score: finalScore,
    }
  })

  adjusted.sort(
    (a, b) =>
      b.score - a.score ||
      (b.baseScore ?? 0) - (a.baseScore ?? 0) ||
      String(a.factionId).localeCompare(String(b.factionId)),
  )

  const ranked = adjusted.map((row, idx) => ({ ...row, rank: idx + 1 }))
  return {
    standings: ranked,
    winnerId: ranked[0]?.factionId ?? null,
  }
}
