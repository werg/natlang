// Engine Family #11: Rail Barons
// Transcontinental Rail Networks, Land Auctions, Signal Routing, Labor Unions & Freight Futures.
//
// Implements the unified Competitive Multi-Agent Self-Play Arena contract:
//   FAMILY_ID, FAMILY_META, WORLDS (12 worlds: 10 train, 1 sanity, 1 holdout),
//   createWorld, observeFaction, applyFactionActions, stepWorld, scoreWorld, baselineCodebase.

import { hashString, makeRng } from '../core/contract.mjs'

export const FAMILY_ID = 'rail-barons'

export const FAMILY_META = {
  id: FAMILY_ID,
  title: 'Rail Barons',
  genre: 'Transcontinental Rail Networks, Auctions & Freight Logistics',
  description:
    'Rival Gilded Age rail syndicates race across 16–24 frontier and industrial hubs through sealed-bid right-of-way land auctions, terrain grade surveys, tunnel and bridge construction, electric signal routing, multi-class train dispatching, labor union negotiations, freight futures contracts, trackage-rights leases, hostile buyouts, weather washouts, and ruthless rate wars under strict fog-of-war.',
  mechanics: [
    'transcontinental-rail-networks',
    'sealed-bid-land-auctions',
    'unsurveyed-terrain-fog-of-war',
    'signal-blocks-and-congestion',
    'multi-class-locomotives',
    'labor-unions-and-strikes',
    'freight-futures-contracts',
    'trackage-leases-and-hostile-buyouts',
    'weather-washouts-and-blizzards',
    'rate-wars-and-signal-sabotage',
    'hidden-milestone-charters',
    'diplomatic-dispatches',
  ],
  roles: ['dispatcher', 'surveyor', 'negotiator', 'union_liaison'],
}

// ---------------------------------------------------------------------------
// Domain Tables & Constants
// ---------------------------------------------------------------------------

export const HUB_TYPES = {
  coal_mine: {
    id: 'coal_mine',
    label: 'Coal Mine',
    supply: 'coal',
    demand: 'steel',
    freightYield: 36,
    passengerDemand: 10,
    hubValue: 26,
    steelPerTick: 1,
    coalPerTick: 4,
  },
  steel_mill: {
    id: 'steel_mill',
    label: 'Steel Mill',
    supply: 'steel',
    demand: 'coal',
    freightYield: 44,
    passengerDemand: 14,
    hubValue: 32,
    steelPerTick: 5,
    coalPerTick: 0,
  },
  mountain_pass: {
    id: 'mountain_pass',
    label: 'Mountain Pass',
    supply: 'coal',
    demand: 'grain',
    freightYield: 26,
    passengerDemand: 12,
    hubValue: 28,
    steelPerTick: 1,
    coalPerTick: 2,
  },
  river_gorge: {
    id: 'river_gorge',
    label: 'River Gorge',
    supply: 'grain',
    demand: 'steel',
    freightYield: 30,
    passengerDemand: 14,
    hubValue: 26,
    steelPerTick: 1,
    coalPerTick: 1,
  },
  port_terminal: {
    id: 'port_terminal',
    label: 'Port Terminal',
    supply: 'mail',
    demand: 'coal',
    freightYield: 46,
    passengerDemand: 32,
    hubValue: 36,
    steelPerTick: 2,
    coalPerTick: 1,
  },
  boomtown: {
    id: 'boomtown',
    label: 'Boomtown',
    supply: 'grain',
    demand: 'steel',
    freightYield: 38,
    passengerDemand: 28,
    hubValue: 30,
    steelPerTick: 2,
    coalPerTick: 1,
  },
  capital: {
    id: 'capital',
    label: 'Capital',
    supply: 'mail',
    demand: 'grain',
    freightYield: 42,
    passengerDemand: 48,
    hubValue: 40,
    steelPerTick: 2,
    coalPerTick: 0,
  },
}

export const TERRAIN_TYPES = {
  plains: {
    id: 'plains',
    label: 'Open Plains',
    baseCost: 85,
    costSpread: 20,
    baseSteel: 8,
    grade: 1,
    needsSurvey: false,
    hazardRisk: 0.04,
  },
  timberland: {
    id: 'timberland',
    label: 'Timberland',
    baseCost: 105,
    costSpread: 25,
    baseSteel: 10,
    grade: 2,
    needsSurvey: false,
    hazardRisk: 0.08,
  },
  foothills: {
    id: 'foothills',
    label: 'Rocky Foothills',
    baseCost: 135,
    costSpread: 45,
    baseSteel: 12,
    grade: 3,
    needsSurvey: true,
    hazardRisk: 0.14,
  },
  river_gorge: {
    id: 'river_gorge',
    label: 'River Gorge (Bridge)',
    baseCost: 170,
    costSpread: 65,
    baseSteel: 16,
    grade: 4,
    needsSurvey: true,
    hazardRisk: 0.24,
  },
  canyon: {
    id: 'canyon',
    label: 'Deep Canyon (Trestle)',
    baseCost: 185,
    costSpread: 70,
    baseSteel: 17,
    grade: 4,
    needsSurvey: true,
    hazardRisk: 0.22,
  },
  mountain_pass: {
    id: 'mountain_pass',
    label: 'Alpine Pass (Tunnel)',
    baseCost: 205,
    costSpread: 85,
    baseSteel: 20,
    grade: 5,
    needsSurvey: true,
    hazardRisk: 0.26,
  },
}

export const TRAIN_CLASSES = {
  express: {
    id: 'express',
    label: 'Express',
    maxHops: 2,
    cargoCap: 10,
    passengerMult: 1.75,
    freightMult: 0.85,
    mailMult: 1.35,
    strikeImmune: false,
    sabotageImmune: false,
    maxCondition: 100,
    preferredCargo: ['mail', 'grain'],
  },
  heavy_freight: {
    id: 'heavy_freight',
    label: 'Heavy Freight',
    maxHops: 1,
    cargoCap: 24,
    passengerMult: 0.45,
    freightMult: 1.75,
    mailMult: 0.75,
    strikeImmune: false,
    sabotageImmune: false,
    maxCondition: 120,
    preferredCargo: ['coal', 'steel', 'grain'],
  },
  armored_mail: {
    id: 'armored_mail',
    label: 'Armored Mail',
    maxHops: 2,
    cargoCap: 14,
    passengerMult: 1.15,
    freightMult: 1.15,
    mailMult: 1.85,
    strikeImmune: true,
    sabotageImmune: true,
    maxCondition: 115,
    preferredCargo: ['mail', 'steel'],
  },
}

export const COMMODITIES = ['coal', 'steel', 'grain', 'mail']

export const COMMODITY_BASE_VALUE = {
  coal: 7,
  steel: 11,
  grain: 8,
  mail: 13,
}

export const SIGNAL_LEVELS = [
  { level: 0, name: 'Manual Staff', cash: 0, steel: 0, capacity: 1, fareBonus: 1.0, jamProof: false },
  { level: 1, name: 'Semaphore', cash: 55, steel: 4, capacity: 2, fareBonus: 1.16, jamProof: false },
  { level: 2, name: 'Interlocking', cash: 90, steel: 7, capacity: 3, fareBonus: 1.3, jamProof: true },
  { level: 3, name: 'Electric Block', cash: 135, steel: 10, capacity: 5, fareBonus: 1.46, jamProof: true },
]

export const SURVEY_COST = 25
export const SURVEY_DISCOUNT = 0.22
export const UNSURVEYED_OVERRUN = 0.15
export const LEASE_FEE_MIN = 45
export const LEASE_DURATION = 7
export const LEASED_TOLL = 8
export const EMERGENCY_TOLL = 42
export const SPOT_STEEL_PRICE = 8
export const MAX_ACTIVE_CONTRACTS = 3
export const MAX_TRAINS_PER_FACTION = 6

const SYNDICATE_PRESETS = {
  iron_pacific: {
    id: 'iron_pacific',
    name: 'Iron Pacific Syndicate',
    personality:
      'Relentless transcontinental builders racing through alpine tunnels to drive the Golden Spike first.',
    defaultStyle: 'transcontinental',
    charterPool: ['golden_spike', 'bridge_baron', 'steel_monopoly'],
  },
  allegheny_steel: {
    id: 'allegheny_steel',
    name: 'Allegheny Coal & Steel Line',
    personality:
      'Heavy-haul industrial cartel dominating coal mines, steel mills, and bulk freight futures.',
    defaultStyle: 'freight_cartel',
    charterPool: ['steel_monopoly', 'futures_king', 'bridge_baron'],
  },
  continental_express: {
    id: 'continental_express',
    name: 'Continental Express Co.',
    personality:
      'Precision high-speed passenger and electric-signal monopolists linking capitals and coast ports.',
    defaultStyle: 'express_monopoly',
    charterPool: ['commuter_dominance', 'signal_titan', 'golden_spike'],
  },
  frontier_union: {
    id: 'frontier_union',
    name: 'Frontier Union Railroad',
    personality:
      'Pragmatic regional federation winning union loyalty, smart auctions, and balanced network growth.',
    defaultStyle: 'balanced',
    charterPool: ['labor_accord', 'futures_king', 'golden_spike'],
  },
  canyon_barons: {
    id: 'canyon_barons',
    name: 'Canyon Barons Trust',
    personality:
      'Ruthless gorge-monopolists wielding sealed-bid raids, rate wars, and hostile branch-line buyouts.',
    defaultStyle: 'freight_cartel',
    charterPool: ['bridge_baron', 'futures_king', 'signal_titan'],
  },
}

const CHARTER_CATALOG = {
  golden_spike: {
    id: 'golden_spike',
    title: 'Golden Spike Charter',
    description: 'Complete a continuous West-Coast to East-Coast rail link across owned or leased track.',
    bonus: 130,
  },
  steel_monopoly: {
    id: 'steel_monopoly',
    title: 'Iron & Coal Monopoly',
    description: 'Control at least 2 coal mines or steel mills and haul at least 36 tons of coal/steel.',
    bonus: 115,
  },
  commuter_dominance: {
    id: 'commuter_dominance',
    title: 'Commuter Express Dominance',
    description: 'Link at least 2 capitals/port terminals/boomtowns and earn >= 420 passenger/mail revenue.',
    bonus: 115,
  },
  futures_king: {
    id: 'futures_king',
    title: 'Freight Futures Clearinghouse',
    description: 'Settle at least 2 freight futures contracts without defaulting on more than 1.',
    bonus: 115,
  },
  signal_titan: {
    id: 'signal_titan',
    title: 'Electric Block Pioneer',
    description: 'Operate at least 5 total signal upgrade levels across your rail network.',
    bonus: 110,
  },
  bridge_baron: {
    id: 'bridge_baron',
    title: 'Gorge & Tunnel Baron',
    description: 'Construct at least 3 mountain pass, canyon, or river gorge corridors.',
    bonus: 115,
  },
  labor_accord: {
    id: 'labor_accord',
    title: 'Brotherhood Labor Accord',
    description: 'Maintain union morale >= 76 at tick >= 12 with zero strikes.',
    bonus: 105,
  },
}

function mkFaction(key, styleOverride) {
  const p = SYNDICATE_PRESETS[key]
  return {
    id: p.id,
    name: p.name,
    personality: p.personality,
    style: styleOverride || p.defaultStyle,
  }
}

// ---------------------------------------------------------------------------
// 12 Richly Authored Transcontinental Worlds (10 train, 1 sanity, 1 holdout)
// ---------------------------------------------------------------------------

export const WORLDS = [
  {
    id: 'rail-01-golden-spike',
    title: 'The Golden Spike Race',
    split: 'train',
    story:
      'Four rail syndicates surge from Pacific and Atlantic terminals across the Sierra tunnels, Red Rock gorges, and prairie boomtowns to forge the first coast-to-coast iron road.',
    objective:
      'Complete a transcontinental coast-to-coast network, win high-value pass rights at auction, settle freight futures, and lead total rail empire valuation.',
    maxTicks: 28,
    hubCount: 18,
    columns: 6,
    terrainBias: 'transcontinental',
    weatherProfile: 'alpine_seasonal',
    unionVolatility: 1.0,
    startingCash: 780,
    startingSteel: 58,
    factions: [
      mkFaction('iron_pacific', 'transcontinental'),
      mkFaction('allegheny_steel', 'freight_cartel'),
      mkFaction('continental_express', 'express_monopoly'),
      mkFaction('frontier_union', 'balanced'),
    ],
  },
  {
    id: 'rail-02-appalachian-coal-belt',
    title: 'Appalachian Coal & Steel Belt',
    split: 'train',
    story:
      'Deep anthracite seams and roaring Bessemer steel mills sit locked behind steep river gorges and militant miners’ locals. Whoever commands the ore trunks controls the continent’s steel.',
    objective:
      'Dominate coal-to-steel freight futures, keep union locals at work, and expand heavy-haul corridors across the Appalachian ridges.',
    maxTicks: 28,
    hubCount: 18,
    columns: 6,
    terrainBias: 'industrial_gorge',
    weatherProfile: 'rainy_gorge',
    unionVolatility: 1.35,
    startingCash: 760,
    startingSteel: 66,
    factions: [
      mkFaction('allegheny_steel', 'freight_cartel'),
      mkFaction('iron_pacific', 'transcontinental'),
      mkFaction('frontier_union', 'balanced'),
      mkFaction('canyon_barons', 'freight_cartel'),
    ],
  },
  {
    id: 'rail-03-great-plains-grain-rush',
    title: 'Great Plains Grain Rush',
    split: 'train',
    story:
      'Bumper harvests flood twenty frontier boomtowns and grain elevators. Commodity brokers post furious futures contracts as syndicates race to lay track before autumn storms.',
    objective:
      'Build fast prairie feeders into export port terminals and capitals while locking in high-margin grain and steel futures contracts.',
    maxTicks: 28,
    hubCount: 20,
    columns: 5,
    terrainBias: 'plains_heavy',
    weatherProfile: 'prairie_storms',
    unionVolatility: 0.9,
    startingCash: 740,
    startingSteel: 54,
    factions: [
      mkFaction('frontier_union', 'balanced'),
      mkFaction('continental_express', 'express_monopoly'),
      mkFaction('allegheny_steel', 'freight_cartel'),
      mkFaction('iron_pacific', 'transcontinental'),
    ],
  },
  {
    id: 'rail-04-cascade-blizzard-line',
    title: 'Cascade Blizzard Line',
    split: 'train',
    story:
      'Northern timber ports and icebound alpine passes punish reckless builders. Unsurveyed granite tunnels and relentless blizzards bankrupt syndicates that skip geological surveys.',
    objective:
      'Survey treacherous mountain grades before laying track, fortify key corridors with electric signals, and maintain winter deliveries.',
    maxTicks: 26,
    hubCount: 16,
    columns: 4,
    terrainBias: 'alpine_extreme',
    weatherProfile: 'severe_blizzard',
    unionVolatility: 1.15,
    startingCash: 820,
    startingSteel: 62,
    factions: [
      mkFaction('iron_pacific', 'transcontinental'),
      mkFaction('frontier_union', 'balanced'),
      mkFaction('canyon_barons', 'freight_cartel'),
    ],
  },
  {
    id: 'rail-05-mississippi-bridge-wars',
    title: 'Mississippi Bridge Wars',
    split: 'train',
    story:
      'Five rival railroads converge on a handful of river-gorge crossings. Trackage-rights leases, sealed bridge auctions, and hostile branch-line buyouts decide who crosses the Big River.',
    objective:
      'Capture strategic river-gorge crossings through auctions, leases, or buyouts while defending your network against rate wars.',
    maxTicks: 30,
    hubCount: 20,
    columns: 5,
    terrainBias: 'river_chokepoint',
    weatherProfile: 'rainy_gorge',
    unionVolatility: 1.1,
    startingCash: 800,
    startingSteel: 60,
    factions: [
      mkFaction('canyon_barons', 'freight_cartel'),
      mkFaction('iron_pacific', 'transcontinental'),
      mkFaction('allegheny_steel', 'freight_cartel'),
      mkFaction('continental_express', 'express_monopoly'),
      mkFaction('frontier_union', 'balanced'),
    ],
  },
  {
    id: 'rail-06-metropolitan-express-corridor',
    title: 'Metropolitan Express Corridor',
    split: 'train',
    story:
      'Crowded eastern capitals and deep-water port terminals demand clockwork express service. Manual signals choke under traffic while interlocking and electric blocks mint gold.',
    objective:
      'Upgrade high-traffic corridors to interlocking and electric signals, run 2-hop express and armored mail schedules, and outlast rival rate wars.',
    maxTicks: 26,
    hubCount: 16,
    columns: 4,
    terrainBias: 'metro_dense',
    weatherProfile: 'mild_coastal',
    unionVolatility: 1.05,
    startingCash: 810,
    startingSteel: 56,
    factions: [
      mkFaction('continental_express', 'express_monopoly'),
      mkFaction('frontier_union', 'balanced'),
      mkFaction('allegheny_steel', 'freight_cartel'),
      mkFaction('canyon_barons', 'freight_cartel'),
    ],
  },
  {
    id: 'rail-07-silver-canyon-boom',
    title: 'Silver Canyon Boom',
    split: 'train',
    story:
      'Rich ore strikes ignite remote canyon boomtowns. Secret locomotive bullion manifests, steep trestle grades, and rival freight poaching turn every dispatch into high-stakes warfare.',
    objective:
      'Survey canyon trestles, dispatch armored mail and heavy freight through boomtowns, and protect cargo intelligence from rivals.',
    maxTicks: 28,
    hubCount: 18,
    columns: 6,
    terrainBias: 'canyon_frontier',
    weatherProfile: 'dry_flashflood',
    unionVolatility: 1.0,
    startingCash: 790,
    startingSteel: 58,
    factions: [
      mkFaction('canyon_barons', 'freight_cartel'),
      mkFaction('iron_pacific', 'transcontinental'),
      mkFaction('continental_express', 'express_monopoly'),
      mkFaction('frontier_union', 'balanced'),
    ],
  },
  {
    id: 'rail-08-great-lakes-iron-ring',
    title: 'Great Lakes Iron Ring',
    split: 'train',
    story:
      'Twenty-two ore ports, foundries, and railheads ring the inland seas. Five syndicates juggle bulk coal-and-steel futures, congested junctions, and coordinated brotherhood strikes.',
    objective:
      'Construct an efficient industrial loop linking mines, mills, and lake ports while maintaining high labor harmony and futures fulfillment.',
    maxTicks: 30,
    hubCount: 22,
    columns: 6,
    terrainBias: 'industrial_gorge',
    weatherProfile: 'alpine_seasonal',
    unionVolatility: 1.25,
    startingCash: 830,
    startingSteel: 68,
    factions: [
      mkFaction('allegheny_steel', 'freight_cartel'),
      mkFaction('continental_express', 'express_monopoly'),
      mkFaction('iron_pacific', 'transcontinental'),
      mkFaction('frontier_union', 'balanced'),
      mkFaction('canyon_barons', 'freight_cartel'),
    ],
  },
  {
    id: 'rail-09-gulf-monsoon-freight',
    title: 'Gulf Washout Corridor',
    split: 'train',
    story:
      'Subtropical ports and bayou trestles carry cotton, coal, and overseas mail—but summer cloudbursts wash out low-grade timber bridges overnight.',
    objective:
      'Engineer resilient signaled corridors across washout-prone bayous, repair storm breaks rapidly, and capture export port tariffs.',
    maxTicks: 28,
    hubCount: 18,
    columns: 6,
    terrainBias: 'river_chokepoint',
    weatherProfile: 'gulf_washout',
    unionVolatility: 0.95,
    startingCash: 780,
    startingSteel: 60,
    factions: [
      mkFaction('frontier_union', 'balanced'),
      mkFaction('continental_express', 'express_monopoly'),
      mkFaction('allegheny_steel', 'freight_cartel'),
      mkFaction('canyon_barons', 'freight_cartel'),
    ],
  },
  {
    id: 'rail-10-continental-trust-war',
    title: 'The Great Continental Trust War',
    split: 'train',
    story:
      'Twenty-four major hubs from Pacific docks to Atlantic capitals form the grandest railroad chessboard ever built. All five syndicates clash across auctions, strikes, futures, and rate wars.',
    objective:
      'Achieve continent-wide rail supremacy across coast-to-coast connectivity, freight futures, signal modernization, and hidden charters.',
    maxTicks: 32,
    hubCount: 24,
    columns: 6,
    terrainBias: 'transcontinental',
    weatherProfile: 'alpine_seasonal',
    unionVolatility: 1.15,
    startingCash: 880,
    startingSteel: 70,
    factions: [
      mkFaction('iron_pacific', 'transcontinental'),
      mkFaction('allegheny_steel', 'freight_cartel'),
      mkFaction('continental_express', 'express_monopoly'),
      mkFaction('frontier_union', 'balanced'),
      mkFaction('canyon_barons', 'freight_cartel'),
    ],
  },
  {
    id: 'rail-11-piedmont-junction',
    title: 'Piedmont Junction',
    split: 'sanity',
    story:
      'A crisp sixteen-hub regional corridor linking mountain mines, foundry valleys, and twin coastal ports—ideal for testing disciplined surveying, signaling, and futures execution.',
    objective:
      'Outbuild and out-earn two rival syndicates through disciplined track laying, freight futures fulfillment, and steady labor relations.',
    maxTicks: 24,
    hubCount: 16,
    columns: 4,
    terrainBias: 'balanced_corridor',
    weatherProfile: 'mild_coastal',
    unionVolatility: 0.85,
    startingCash: 760,
    startingSteel: 58,
    factions: [
      mkFaction('iron_pacific', 'transcontinental'),
      mkFaction('allegheny_steel', 'freight_cartel'),
      mkFaction('frontier_union', 'balanced'),
    ],
  },
  {
    id: 'rail-12-trans-frontier-iron-road',
    title: 'Trans-Frontier Iron Road',
    split: 'holdout',
    story:
      'A sprawling twenty-two-hub frontier gauntlet across jagged continental divides, flash-flood canyons, and restless railhead unions where only adaptive syndicates survive.',
    objective:
      'Master unsurveyed mountain tunnels, volatile futures deadlines, labor unrest, and hostile track politics to claim the continental crown.',
    maxTicks: 30,
    hubCount: 22,
    columns: 6,
    terrainBias: 'alpine_extreme',
    weatherProfile: 'severe_blizzard',
    unionVolatility: 1.3,
    startingCash: 840,
    startingSteel: 64,
    factions: [
      mkFaction('iron_pacific', 'transcontinental'),
      mkFaction('allegheny_steel', 'freight_cartel'),
      mkFaction('continental_express', 'express_monopoly'),
      mkFaction('canyon_barons', 'freight_cartel'),
    ],
  },
]

// ---------------------------------------------------------------------------
// Utility Helpers
// ---------------------------------------------------------------------------

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v))
}

export function edgeIdFor(a, b) {
  return a < b ? `${a}--${b}` : `${b}--${a}`
}

function resolveEdge(state, action) {
  if (!action) return null
  if (action.target && state.edgeById[action.target]) return state.edgeById[action.target]
  if (action.from && action.to) {
    const id = edgeIdFor(String(action.from), String(action.to))
    if (state.edgeById[id]) return state.edgeById[id]
  }
  if (action.meta?.edgeId && state.edgeById[action.meta.edgeId]) {
    return state.edgeById[action.meta.edgeId]
  }
  return null
}

function sumCargo(cargo) {
  let total = 0
  for (const g of COMMODITIES) total += Math.max(0, Math.floor(cargo?.[g] || 0))
  return total
}

function pushEvent(state, ev) {
  const rec = { tick: state.tick, ...ev }
  state.events.push(rec)
  if (state.events.length > 260) state.events.splice(0, state.events.length - 260)
  return rec
}

const HUB_NAME_POOL = [
  'Pacific Terminus',
  'Sacramento Yard',
  'Cascade Crossing',
  'Sierra Summit',
  'Silverado Gulch',
  'Red Rock Gorge',
  'Cimarron Flats',
  'Cheyenne Depot',
  'Omaha Junction',
  'Prairie Crossing',
  'Ironwood Mine',
  'Bessemer Forge',
  'Riverbend Trestle',
  'St. Louis Archway',
  'Great Lakes Pier',
  'Allegheny Drift',
  'Pittsburgh Works',
  'Monongahela Cut',
  'Piedmont Station',
  'Chesapeake Wharf',
  'Potomac Capital',
  'Hudson Terminal',
  'Atlantic Harbor',
  'Bayou Causeway',
  'Granite Pass',
  'Copperhead Ridge',
  'Deadwood Spur',
  'Abilene Stockyard',
]

function chooseHubKind(col, totalCols, row, rowsInCol, terrainBias, rng) {
  if (col === 0) {
    return row === 0 ? 'port_terminal' : row === rowsInCol - 1 ? 'boomtown' : rng() < 0.55 ? 'port_terminal' : 'coal_mine'
  }
  if (col === totalCols - 1) {
    return row === 0 ? 'capital' : row === rowsInCol - 1 ? 'port_terminal' : rng() < 0.5 ? 'port_terminal' : 'steel_mill'
  }
  if (terrainBias === 'alpine_extreme' && (col === 1 || col === totalCols - 2)) {
    return rng() < 0.55 ? 'mountain_pass' : 'coal_mine'
  }
  if (terrainBias === 'river_chokepoint' && col === Math.floor(totalCols / 2)) {
    return rng() < 0.65 ? 'river_gorge' : 'boomtown'
  }
  if (terrainBias === 'industrial_gorge') {
    const pick = ['coal_mine', 'steel_mill', 'river_gorge', 'boomtown', 'capital']
    return pick[(col * 3 + row) % pick.length]
  }
  if (terrainBias === 'metro_dense') {
    const pick = ['capital', 'boomtown', 'port_terminal', 'steel_mill', 'river_gorge']
    return pick[(col * 2 + row) % pick.length]
  }
  if (terrainBias === 'canyon_frontier') {
    const pick = ['boomtown', 'mountain_pass', 'coal_mine', 'river_gorge', 'steel_mill']
    return pick[(col + row * 2) % pick.length]
  }
  const palette = ['coal_mine', 'steel_mill', 'mountain_pass', 'river_gorge', 'boomtown', 'capital']
  return palette[(col * 2 + row + Math.floor(rng() * 2)) % palette.length]
}

function chooseCorridorTerrain(u, v, terrainBias, rng) {
  if (u.kind === 'mountain_pass' || v.kind === 'mountain_pass') {
    return rng() < 0.72 ? 'mountain_pass' : 'canyon'
  }
  if (u.kind === 'river_gorge' || v.kind === 'river_gorge') {
    return rng() < 0.72 ? 'river_gorge' : 'canyon'
  }
  if (terrainBias === 'alpine_extreme') {
    const opts = ['mountain_pass', 'canyon', 'foothills', 'timberland']
    return opts[Math.floor(rng() * opts.length)]
  }
  if (terrainBias === 'canyon_frontier') {
    const opts = ['canyon', 'foothills', 'river_gorge', 'plains']
    return opts[Math.floor(rng() * opts.length)]
  }
  if (terrainBias === 'plains_heavy') {
    const opts = ['plains', 'plains', 'timberland', 'foothills', 'river_gorge']
    return opts[Math.floor(rng() * opts.length)]
  }
  if (terrainBias === 'metro_dense') {
    const opts = ['plains', 'timberland', 'river_gorge', 'foothills']
    return opts[Math.floor(rng() * opts.length)]
  }
  const opts = ['plains', 'timberland', 'foothills', 'river_gorge', 'mountain_pass', 'canyon']
  return opts[Math.floor(rng() * opts.length)]
}

function buildGraph(worldSpec, rng) {
  const hubCount = clamp(worldSpec.hubCount || 18, 16, 24)
  const cols = clamp(worldSpec.columns || 6, 4, 6)
  const basePerCol = Math.floor(hubCount / cols)
  const extra = hubCount % cols
  const colRows = []
  for (let c = 0; c < cols; c++) {
    colRows.push(basePerCol + (c < extra ? 1 : 0))
  }

  const nodes = []
  const nodeById = {}
  const grid = []
  let idx = 0
  const nameOffset = hashString(worldSpec.id) % HUB_NAME_POOL.length

  for (let c = 0; c < cols; c++) {
    const rows = colRows[c]
    const colNodes = []
    for (let r = 0; r < rows; r++) {
      idx++
      const id = `h${String(idx).padStart(2, '0')}`
      const kind = chooseHubKind(c, cols, r, rows, worldSpec.terrainBias || 'transcontinental', rng)
      const meta = HUB_TYPES[kind]
      const x = Math.round(8 + (c / Math.max(1, cols - 1)) * 84 + (rng() - 0.5) * 3)
      const y = Math.round(12 + ((r + 0.5) / rows) * 76 + (rng() - 0.5) * 4)
      const coast = c === 0 ? 'west' : c === cols - 1 ? 'east' : 'inland'
      const baseName = HUB_NAME_POOL[(nameOffset + idx - 1) % HUB_NAME_POOL.length]
      const node = {
        id,
        name: `${baseName}`,
        kind,
        col: c,
        row: r,
        x,
        y,
        coast,
        supply: meta.supply,
        demand: meta.demand,
        freightYield: meta.freightYield + Math.floor(rng() * 8),
        passengerDemand: meta.passengerDemand + Math.floor(rng() * 10),
        hubValue: meta.hubValue,
        depotOwner: null,
        weather: 'clear',
        neighbors: [],
        spotFreightStock: {
          coal: meta.supply === 'coal' ? 30 : 6,
          steel: meta.supply === 'steel' ? 26 : 6,
          grain: meta.supply === 'grain' ? 28 : 6,
          mail: meta.supply === 'mail' ? 22 : 5,
        },
        recentSurveyors: {},
      }
      nodes.push(node)
      nodeById[id] = node
      colNodes.push(node)
    }
    grid.push(colNodes)
  }

  // Ensure every world has at least 2 coal_mine, 2 steel_mill, 2 capital, 2 port_terminal, 2 mountain_pass/river_gorge
  const ensureKind = (targetKind, minCount, preferredColFn) => {
    let cur = nodes.filter((n) => n.kind === targetKind).length
    for (const n of nodes) {
      if (cur >= minCount) break
      if (n.kind === targetKind) continue
      if (preferredColFn(n.col, cols)) {
        const meta = HUB_TYPES[targetKind]
        n.kind = targetKind
        n.supply = meta.supply
        n.demand = meta.demand
        n.freightYield = meta.freightYield + 4
        n.passengerDemand = meta.passengerDemand + 4
        n.hubValue = meta.hubValue
        n.spotFreightStock[meta.supply] = 28
        cur++
      }
    }
  }
  ensureKind('port_terminal', 2, (c, C) => c === 0 || c === C - 1)
  ensureKind('capital', 2, (c, C) => c === C - 1 || c === Math.floor(C / 2))
  ensureKind('coal_mine', 2, (c, C) => c > 0 && c < C - 1)
  ensureKind('steel_mill', 2, (c, C) => c > 0 && c < C - 1)
  ensureKind('mountain_pass', 2, (c, C) => c === 1 || c === C - 2)
  ensureKind('river_gorge', 2, (c, C) => c === Math.floor(C / 2))

  const edges = []
  const edgeById = {}

  const addEdge = (u, v) => {
    if (!u || !v || u.id === v.id) return
    const id = edgeIdFor(u.id, v.id)
    if (edgeById[id]) return
    u.neighbors.push(v.id)
    v.neighbors.push(u.id)
    const terrainId = chooseCorridorTerrain(u, v, worldSpec.terrainBias || 'transcontinental', rng)
    const t = TERRAIN_TYPES[terrainId]
    const trueCost = Math.round(t.baseCost + (rng() - 0.35) * t.costSpread)
    const trueSteel = Math.max(6, Math.round(t.baseSteel + (rng() - 0.35) * 6))
    const grade = clamp(t.grade + (rng() < 0.25 ? 1 : rng() < 0.2 ? -1 : 0), 1, 5)
    const estLow = Math.max(65, Math.round(t.baseCost * 0.72))
    const estHigh = Math.round((t.baseCost + t.costSpread * 0.75) * 1.28)
    const edge = {
      id,
      a: u.id < v.id ? u.id : v.id,
      b: u.id < v.id ? v.id : u.id,
      terrain: terrainId,
      needsSurvey: t.needsSurvey,
      grade,
      trueCost,
      trueSteel,
      estimatedCostRange: [estLow, estHigh],
      hazardRisk: Number(clamp(t.hazardRisk + (rng() - 0.5) * 0.08, 0.02, 0.42).toFixed(2)),
      surveyedBy: {},
      rightOwner: null,
      trackOwner: null,
      built: false,
      signalLevel: 0,
      congestion: 0,
      condition: 100,
      washoutTicks: 0,
      leases: {},
      auctionLotId: null,
    }
    edges.push(edge)
    edgeById[id] = edge
  }

  // Connect within columns (north-south feeder lines)
  for (let c = 0; c < cols; c++) {
    const col = grid[c]
    for (let r = 0; r + 1 < col.length; r++) {
      addEdge(col[r], col[r + 1])
    }
  }

  // Connect adjacent columns (east-west mainlines + diagonal spurs)
  for (let c = 0; c + 1 < cols; c++) {
    const left = grid[c]
    const right = grid[c + 1]
    for (let r = 0; r < left.length; r++) {
      const targetR = Math.min(right.length - 1, Math.round((r / Math.max(1, left.length - 1)) * (right.length - 1)))
      addEdge(left[r], right[targetR])
      if (targetR + 1 < right.length && (r + c) % 2 === 0) {
        addEdge(left[r], right[targetR + 1])
      } else if (targetR - 1 >= 0 && (r + c) % 2 === 1) {
        addEdge(left[r], right[targetR - 1])
      }
    }
    // Guarantee every right-column node has at least one westward link
    for (let r = 0; r < right.length; r++) {
      const hasWest = right[r].neighbors.some((nbId) => nodeById[nbId].col === c)
      if (!hasWest) {
        const srcR = Math.min(left.length - 1, Math.round((r / Math.max(1, right.length - 1)) * (left.length - 1)))
        addEdge(left[srcR], right[r])
      }
    }
  }

  return { nodes, nodeById, edges, edgeById, grid }
}

// ---------------------------------------------------------------------------
// Coast-to-Coast Connectivity & Network Queries
// ---------------------------------------------------------------------------

export function canFactionTraverseEdge(state, edge, fid) {
  if (!edge || !edge.built || edge.washoutTicks > 0) return false
  if (edge.trackOwner === fid) return true
  if ((edge.leases[fid] ?? -1) >= state.tick) return true
  return false
}

export function hasCoastToCoastLink(state, fid) {
  const westStarts = state.nodes.filter((n) => n.coast === 'west')
  const eastSet = new Set(state.nodes.filter((n) => n.coast === 'east').map((n) => n.id))
  const visited = new Set()
  const queue = []

  for (const w of westStarts) {
    const touches = w.neighbors.some((nb) => {
      const e = state.edgeById[edgeIdFor(w.id, nb)]
      return canFactionTraverseEdge(state, e, fid)
    })
    if (touches) {
      visited.add(w.id)
      queue.push(w.id)
    }
  }

  while (queue.length) {
    const curId = queue.shift()
    if (eastSet.has(curId)) return true
    const cur = state.nodeById[curId]
    for (const nbId of cur.neighbors) {
      if (visited.has(nbId)) continue
      const e = state.edgeById[edgeIdFor(curId, nbId)]
      if (canFactionTraverseEdge(state, e, fid)) {
        visited.add(nbId)
        queue.push(nbId)
      }
    }
  }
  return false
}

function factionTouchesNode(state, fid, nodeId) {
  const nd = state.nodeById[nodeId]
  if (!nd) return false
  if (nd.depotOwner === fid) return true
  for (const nbId of nd.neighbors) {
    const e = state.edgeById[edgeIdFor(nodeId, nbId)]
    if (e && (e.trackOwner === fid || e.rightOwner === fid)) return true
  }
  return state.trains.some((t) => t.active && t.factionId === fid && t.nodeId === nodeId)
}

function getVisibleHubSet(state, fid) {
  const vis = new Set()
  for (const n of state.nodes) {
    if (n.depotOwner === fid) {
      vis.add(n.id)
      for (const nb of n.neighbors) vis.add(nb)
    }
  }
  for (const e of state.edges) {
    if (e.trackOwner === fid || e.rightOwner === fid || e.surveyedBy[fid]) {
      vis.add(e.a)
      vis.add(e.b)
    }
  }
  for (const t of state.trains) {
    if (t.active && t.factionId === fid) {
      vis.add(t.nodeId)
      const nd = state.nodeById[t.nodeId]
      if (nd) {
        for (const nb of nd.neighbors) vis.add(nb)
      }
    }
  }
  return vis
}

// ---------------------------------------------------------------------------
// Auction & Freight Futures Generators
// ---------------------------------------------------------------------------

function spawnAuctionLots(state, count = 3) {
  const activeLots = state.auctions.filter((a) => a.status === 'open')
  if (activeLots.length >= 4) return []
  const needed = Math.min(count, 4 - activeLots.length)
  const candidates = state.edges.filter(
    (e) => !e.built && !e.rightOwner && !e.auctionLotId,
  )
  // Prioritize mountain passes, river gorges, canyons, and edges touching capitals/ports
  candidates.sort((a, b) => {
    const scoreE = (e) => {
      const na = state.nodeById[e.a]
      const nb = state.nodeById[e.b]
      return (
        (e.needsSurvey ? 20 : 0) +
        e.grade * 6 +
        (na.kind === 'capital' || nb.kind === 'capital' ? 14 : 0) +
        (na.kind === 'port_terminal' || nb.kind === 'port_terminal' ? 10 : 0) +
        (state.rng() * 12)
      )
    }
    return scoreE(b) - scoreE(a)
  })

  const created = []
  for (let i = 0; i < needed && i < candidates.length; i++) {
    const edge = candidates[i]
    state.nextAuctionSeq++
    const lotId = `lot_${state.nextAuctionSeq}`
    const reservePrice = Math.max(30, Math.round(TERRAIN_TYPES[edge.terrain].baseCost * 0.28 + edge.grade * 6))
    const lot = {
      lotId,
      edgeId: edge.id,
      reservePrice,
      openedAtTick: state.tick,
      closesAtTick: state.tick + 2,
      bids: {},
      status: 'open',
      winnerId: null,
      winningBid: 0,
    }
    edge.auctionLotId = lotId
    state.auctions.push(lot)
    created.push(lot)
  }
  return created
}

function spawnFreightContracts(state, desiredOpen = 5) {
  const openCount = state.contracts.filter((c) => c.status === 'open').length
  if (openCount >= desiredOpen) return []
  const created = []
  const toCreate = desiredOpen - openCount

  for (let i = 0; i < toCreate; i++) {
    const commodity = COMMODITIES[(state.nextContractSeq + Math.floor(state.rng() * COMMODITIES.length)) % COMMODITIES.length]
    const origins = state.nodes.filter((n) => n.supply === commodity)
    const dests = state.nodes.filter((n) => n.demand === commodity)
    const origin = origins.length
      ? origins[Math.floor(state.rng() * origins.length)]
      : state.nodes[Math.floor(state.rng() * state.nodes.length)]
    const validDests = dests.filter((d) => d.id !== origin.id)
    const dest = validDests.length
      ? validDests[Math.floor(state.rng() * validDests.length)]
      : state.nodes.find((n) => n.id !== origin.id)
    if (!origin || !dest) continue

    state.nextContractSeq++
    const quantity = commodity === 'mail' ? 10 + Math.floor(state.rng() * 6) : 14 + Math.floor(state.rng() * 10)
    const distScale = Math.max(1, Math.abs(origin.col - dest.col))
    const baseVal = COMMODITY_BASE_VALUE[commodity]
    const payout = Math.round(quantity * baseVal * 1.45 + distScale * 28 + 65)
    const bidFee = Math.round(payout * 0.14)
    const penalty = Math.round(payout * 0.24)
    const duration = Math.min(Math.max(7, 6 + distScale * 2), Math.max(5, state.maxTicks - state.tick))

    const contract = {
      id: `fut_${state.nextContractSeq}`,
      commodity,
      originId: origin.id,
      destId: dest.id,
      quantity,
      delivered: 0,
      payout,
      bidFee,
      penalty,
      openedAtTick: state.tick,
      deadlineTick: Math.min(state.maxTicks, state.tick + duration),
      holder: null,
      status: 'open',
    }
    state.contracts.push(contract)
    created.push(contract)
  }
  return created
}

// ---------------------------------------------------------------------------
// World Creation
// ---------------------------------------------------------------------------

export function createWorld(worldSpec, seed = 1) {
  const combinedSeed = (Number(seed) || 1) ^ hashString(worldSpec.id)
  const rng = makeRng(combinedSeed)
  const { nodes, nodeById, edges, edgeById, grid } = buildGraph(worldSpec, rng)

  const factions = {}
  const factionOrder = worldSpec.factions.map((f) => f.id)

  // Choose well-separated starting hubs across coasts and interior
  const westNodes = grid[0]
  const eastNodes = grid[grid.length - 1]
  const midNodes = grid[Math.floor(grid.length / 2)]
  const candidateStarts = [
    westNodes[0],
    eastNodes[0],
    eastNodes[eastNodes.length - 1],
    westNodes[westNodes.length - 1],
    midNodes[0],
    midNodes[midNodes.length - 1],
  ].filter(Boolean)

  const usedStarts = new Set()
  const trains = []
  let trainSeq = 0

  for (let i = 0; i < worldSpec.factions.length; i++) {
    const fSpec = worldSpec.factions[i]
    const preset = SYNDICATE_PRESETS[fSpec.id] || SYNDICATE_PRESETS.frontier_union
    let home = candidateStarts.find((n) => n && !usedStarts.has(n.id))
    if (!home) home = nodes.find((n) => !usedStarts.has(n.id)) || nodes[0]
    usedStarts.add(home.id)
    home.depotOwner = fSpec.id

    // Pick 2 secret milestone charters for this syndicate
    const pool = [...preset.charterPool]
    const charterIds = pool.slice(0, 2)
    const charters = charterIds.map((cid) => ({
      id: cid,
      title: CHARTER_CATALOG[cid].title,
      description: CHARTER_CATALOG[cid].description,
      bonus: CHARTER_CATALOG[cid].bonus,
      completed: false,
      completedAtTick: null,
    }))

    factions[fSpec.id] = {
      id: fSpec.id,
      name: fSpec.name,
      personality: fSpec.personality,
      style: fSpec.style || preset.defaultStyle,
      homeHubId: home.id,
      cash: worldSpec.startingCash || 780,
      escrowedCash: 0,
      steel: worldSpec.startingSteel || 58,
      coal: 20,
      unionMorale: 74,
      wageRate: 16,
      strikeTicks: 0,
      strikeCount: 0,
      freightRevenue: 0,
      passengerRevenue: 0,
      tollRevenue: 0,
      auctionSpend: 0,
      futuresCompleted: 0,
      futuresDefaulted: 0,
      coalSteelHauled: 0,
      totalTonsDelivered: 0,
      buyoutsWon: 0,
      bonusTrainsGranted: 0,
      firstCoastToCoast: false,
      rateWars: {},
      intelLeaks: {},
      charters,
      mailbox: [],
    }

    // Build 2 starter corridors from home hub so trains can immediately dispatch on Tick 0!
    const homeEdges = home.neighbors
      .map((nbId) => edgeById[edgeIdFor(home.id, nbId)])
      .filter((e) => e && !e.built)
      .sort((a, b) => a.trueCost - b.trueCost)

    let starterBuilt = 0
    for (const e of homeEdges) {
      if (starterBuilt >= 2) break
      const otherId = e.a === home.id ? e.b : e.a
      const other = nodeById[otherId]
      if (other.depotOwner && other.depotOwner !== fSpec.id) continue
      e.built = true
      e.trackOwner = fSpec.id
      e.rightOwner = fSpec.id
      e.surveyedBy[fSpec.id] = true
      e.signalLevel = starterBuilt === 0 ? 1 : 0
      if (!other.depotOwner) other.depotOwner = fSpec.id
      starterBuilt++
    }

    // Commission 3 starting locomotives (1 express, 1 heavy_freight, 1 armored_mail)
    const starterClasses = ['express', 'heavy_freight', 'armored_mail']
    for (const cls of starterClasses) {
      trainSeq++
      const tm = TRAIN_CLASSES[cls]
      trains.push({
        id: `${fSpec.id}_${cls}_${trainSeq}`,
        factionId: fSpec.id,
        trainClass: cls,
        nodeId: home.id,
        cargo: { coal: 0, steel: 0, grain: 0, mail: 0 },
        cargoCap: tm.cargoCap,
        condition: tm.maxCondition,
        maxCondition: tm.maxCondition,
        revenueEarned: 0,
        deliveries: 0,
        acted: false,
        delayedTicks: 0,
        active: true,
      })
    }
  }

  const state = {
    worldId: worldSpec.id,
    title: worldSpec.title,
    objective: worldSpec.objective,
    seed: combinedSeed,
    rng,
    tick: 0,
    maxTicks: worldSpec.maxTicks,
    weatherProfile: worldSpec.weatherProfile || 'alpine_seasonal',
    unionVolatility: worldSpec.unionVolatility || 1.0,
    weatherSeason: 'spring',
    nodes,
    nodeById,
    edges,
    edgeById,
    factions,
    factionOrder,
    trains,
    nextTrainSeq: trainSeq,
    auctions: [],
    nextAuctionSeq: 0,
    contracts: [],
    nextContractSeq: 0,
    firstCoastToCoastWinner: null,
    publicMilestones: [],
    events: [],
  }

  spawnAuctionLots(state, 3)
  spawnFreightContracts(state, 5)
  return state
}

// ---------------------------------------------------------------------------
// Charter Progress & Scoring
// ---------------------------------------------------------------------------

function evaluateCharterProgress(state, fid, charter) {
  const f = state.factions[fid]
  const ownedEdges = state.edges.filter((e) => e.built && e.trackOwner === fid)
  const ownedNodes = state.nodes.filter((n) => n.depotOwner === fid)

  switch (charter.id) {
    case 'golden_spike': {
      const linked = hasCoastToCoastLink(state, fid)
      return { done: linked, progress: linked ? 1 : 0 }
    }
    case 'steel_monopoly': {
      const minesMills = ownedNodes.filter((n) => n.kind === 'coal_mine' || n.kind === 'steel_mill').length
      const ok = minesMills >= 2 && f.coalSteelHauled >= 36
      return { done: ok, progress: Number(Math.min(1, (Math.min(2, minesMills) / 2) * 0.5 + (Math.min(36, f.coalSteelHauled) / 36) * 0.5).toFixed(2)) }
    }
    case 'commuter_dominance': {
      const paxHubs = ownedNodes.filter((n) => n.kind === 'capital' || n.kind === 'port_terminal' || n.kind === 'boomtown').length
      const ok = paxHubs >= 2 && f.passengerRevenue >= 420
      return { done: ok, progress: Number(Math.min(1, (Math.min(2, paxHubs) / 2) * 0.4 + (Math.min(420, f.passengerRevenue) / 420) * 0.6).toFixed(2)) }
    }
    case 'futures_king': {
      const ok = f.futuresCompleted >= 2 && f.futuresDefaulted <= 1
      return { done: ok, progress: Number(Math.min(1, f.futuresCompleted / 2).toFixed(2)) }
    }
    case 'signal_titan': {
      const sigSum = ownedEdges.reduce((a, e) => a + e.signalLevel, 0)
      return { done: sigSum >= 5, progress: Number(Math.min(1, sigSum / 5).toFixed(2)) }
    }
    case 'bridge_baron': {
      const roughBuilt = ownedEdges.filter((e) => e.terrain === 'mountain_pass' || e.terrain === 'river_gorge' || e.terrain === 'canyon').length
      return { done: roughBuilt >= 3, progress: Number(Math.min(1, roughBuilt / 3).toFixed(2)) }
    }
    case 'labor_accord': {
      const ok = state.tick >= 12 && f.unionMorale >= 76 && f.strikeCount === 0
      return { done: ok, progress: Number(Math.min(1, (f.unionMorale / 76) * (f.strikeCount === 0 ? 1 : 0.3)).toFixed(2)) }
    }
    default:
      return { done: false, progress: 0 }
  }
}

export function computeFactionScoreSnapshot(state, fid) {
  const f = state.factions[fid]
  const ownedEdges = state.edges.filter((e) => e.built && e.trackOwner === fid)
  const ownedDepots = state.nodes.filter((n) => n.depotOwner === fid)
  const roughBuilt = ownedEdges.filter((e) => e.terrain === 'mountain_pass' || e.terrain === 'river_gorge' || e.terrain === 'canyon').length
  const signalTotal = ownedEdges.reduce((a, e) => a + e.signalLevel, 0)
  const coastLinked = hasCoastToCoastLink(state, fid)
  const completedCharters = f.charters.filter((c) => c.completed)

  const networkScore = ownedEdges.length * 30 + ownedDepots.length * 22 + roughBuilt * 18
  const infrastructureScore = signalTotal * 22 + f.buyoutsWon * 28
  const freightScore = Math.round(f.freightRevenue * 0.26) + f.futuresCompleted * 90 - f.futuresDefaulted * 35
  const expressScore = Math.round(f.passengerRevenue * 0.28 + f.tollRevenue * 0.25)
  const treasuryScore = Math.round((f.cash + f.escrowedCash) * 0.14 + f.steel * 1.4)
  const laborScore = Math.round(f.unionMorale * 0.75) - f.strikeCount * 22
  const milestoneScore =
    completedCharters.reduce((a, c) => a + c.bonus, 0) +
    (coastLinked ? 120 : 0) +
    (f.firstCoastToCoast ? 65 : 0)

  const total = Math.max(
    0,
    Math.round(networkScore + infrastructureScore + freightScore + expressScore + treasuryScore + laborScore + milestoneScore),
  )

  return {
    total,
    breakdown: {
      networkScore,
      infrastructureScore,
      freightScore,
      expressScore,
      treasuryScore,
      laborScore,
      milestoneScore,
    },
    metrics: {
      builtTracks: ownedEdges.length,
      controlledDepots: ownedDepots.length,
      signalTotal,
      cash: Math.round(f.cash),
      steel: Math.round(f.steel),
      freightRevenue: Math.round(f.freightRevenue),
      passengerRevenue: Math.round(f.passengerRevenue),
      futuresCompleted: f.futuresCompleted,
      futuresDefaulted: f.futuresDefaulted,
      unionMorale: Math.round(f.unionMorale),
      strikeCount: f.strikeCount,
      coastToCoast: coastLinked,
      chartersCompleted: completedCharters.length,
      trains: state.trains.filter((t) => t.active && t.factionId === fid).length,
    },
  }
}

// ---------------------------------------------------------------------------
// Strict Fog-of-War Observation
// ---------------------------------------------------------------------------

function computeRailOpsApi(state, factionId, corridors, auctions) {
  const f = state.factions[factionId]
  const horizon = Math.max(5, state.maxTicks - state.tick)

  const myNodeSet = new Set()
  for (const n of state.nodes) {
    if (n.depotOwner === factionId) myNodeSet.add(n.id)
  }
  for (const e of state.edges) {
    if (e.built && e.trackOwner === factionId) {
      myNodeSet.add(e.a)
      myNodeSet.add(e.b)
    }
  }
  for (const t of state.trains) {
    if (t.active && t.factionId === factionId) myNodeSet.add(t.nodeId)
  }

  const corridorById = {}
  for (const c of corridors) corridorById[c.id] = c

  const corridorRoi = {}
  const congestionMatrix = {}
  const frontierCandidates = []

  for (const e of state.edges) {
    const c = corridorById[e.id]
    const na = state.nodeById[e.a]
    const nb = state.nodeById[e.b]
    const tm = TERRAIN_TYPES[e.terrain]
    const connectsFrontier = Boolean(e.rightOwner === factionId || myNodeSet.has(e.a) || myNodeSet.has(e.b))

    // STRICT FOG-OF-WAR: never use hidden e.trueCost / e.trueSteel on unsurveyed rough terrain!
    let baseCash
    let estSteel
    if (c.surveyed) {
      const eff = effectiveTrackCost(e, factionId)
      baseCash = eff.cash
      estSteel = eff.steel
    } else {
      const midEst = Math.round((c.estimatedCostRange[0] + c.estimatedCostRange[1]) / 2)
      baseCash = Math.round(midEst * (1 + UNSURVEYED_OVERRUN) * (e.rightOwner === factionId ? 0.9 : 1.0))
      estSteel = tm.baseSteel
    }
    const steelShortfall = Math.max(0, estSteel - f.steel)
    const estCapex = Math.max(1, baseCash + steelShortfall * SPOT_STEEL_PRICE)

    const hma = HUB_TYPES[na.kind]
    const hmb = HUB_TYPES[nb.kind]
    let depotBonus = 0
    if (!na.depotOwner) depotBonus += hma.hubValue * 0.45 + hma.steelPerTick * SPOT_STEEL_PRICE
    if (!nb.depotOwner) depotBonus += hmb.hubValue * 0.45 + hmb.steelPerTick * SPOT_STEEL_PRICE
    const transcontBonus = na.col !== nb.col ? 10 : 0
    const coastBonus = na.coast !== 'inland' || nb.coast !== 'inland' ? 6 : 0
    const annualizedRevenue =
      Math.round(
        ((na.freightYield + nb.freightYield) * 0.42 +
          (na.passengerDemand + nb.passengerDemand) * 0.36 +
          depotBonus +
          transcontBonus +
          coastBonus) *
          100,
      ) / 100

    const paybackTicks = Math.round((estCapex / Math.max(1, annualizedRevenue)) * 100) / 100
    const irr = Math.round((((annualizedRevenue * horizon - estCapex) / estCapex) * 100) * 100) / 100

    let surveyValue = 0
    if (!e.built && e.needsSurvey && !c.surveyed) {
      const midEst = (c.estimatedCostRange[0] + c.estimatedCostRange[1]) / 2
      const cashSaved = midEst * (SURVEY_DISCOUNT + UNSURVEYED_OVERRUN)
      const steelSaved = Math.round(tm.baseSteel * 0.12) * SPOT_STEEL_PRICE
      surveyValue = Math.round((cashSaved + steelSaved - SURVEY_COST) * 100) / 100
    }

    corridorRoi[e.id] = {
      edgeId: e.id,
      a: e.a,
      b: e.b,
      built: e.built,
      surveyed: c.surveyed,
      connectsFrontier,
      estCapex,
      annualizedRevenue,
      paybackTicks,
      irr,
      surveyValue,
    }

    if (!e.built && connectsFrontier && (!e.rightOwner || e.rightOwner === factionId)) {
      frontierCandidates.push({ edgeId: e.id, irr })
    }

    if (e.built) {
      const sigSpec = SIGNAL_LEVELS[e.signalLevel]
      const capacity = sigSpec.capacity
      const delayCurve = []
      for (let load = 0; load <= 5; load++) {
        const delayed = load > capacity
        const effFareBonus = delayed
          ? Math.round((sigSpec.fareBonus / (1 + 0.35 * (load - capacity))) * 100) / 100
          : sigSpec.fareBonus
        delayCurve.push({
          load,
          delayed,
          delayTicks: delayed ? 1 : 0,
          effFareBonus,
        })
      }
      let upgradeRoi = 0
      if (e.trackOwner === factionId && e.signalLevel < 3 && e.washoutTicks === 0) {
        const nextSpec = SIGNAL_LEVELS[e.signalLevel + 1]
        const upCost = nextSpec.cash + Math.max(0, nextSpec.steel - f.steel) * SPOT_STEEL_PRICE
        const gain = (nextSpec.fareBonus - sigSpec.fareBonus) * annualizedRevenue * horizon
        upgradeRoi = Math.round(((gain / Math.max(1, upCost)) * 100) * 100) / 100
      }
      congestionMatrix[e.id] = {
        edgeId: e.id,
        trackOwner: e.trackOwner,
        signalLevel: e.signalLevel,
        capacity,
        currentLoad: e.congestion,
        headroom: Math.max(0, capacity - e.congestion),
        fareBonus: sigSpec.fareBonus,
        jamProof: sigSpec.jamProof,
        washoutTicks: e.washoutTicks,
        delayCurve,
        upgradeRoi,
      }
    }
  }

  // Sealed-bid auction valuation & first-price shading (strictly zero rival bid leakage!)
  const auctionShadowPrice = {}
  for (const lot of auctions) {
    const roi = corridorRoi[lot.edgeId]
    if (!roi) continue
    const closesInTicks = Math.max(1, lot.closesAtTick - state.tick)
    const intrinsicValue = Math.round(
      roi.annualizedRevenue * Math.min(horizon, 10) * 0.32 +
        (roi.connectsFrontier ? 36 : 12) +
        roi.estCapex * 0.1,
    )
    const shadeFactor =
      Math.round(clamp(0.68 + 0.08 * Math.min(4, lot.bidderCount) + (closesInTicks <= 1 ? 0.06 : 0), 0.65, 0.94) * 100) /
      100
    const maxProfitableBid = Math.max(0, intrinsicValue)
    const recommendedBid =
      intrinsicValue >= lot.reservePrice
        ? Math.max(lot.reservePrice, Math.min(maxProfitableBid, Math.round(intrinsicValue * shadeFactor)))
        : 0
    const netSurplus = Math.round(intrinsicValue - (recommendedBid > 0 ? recommendedBid : lot.reservePrice))
    auctionShadowPrice[lot.edgeId] = {
      lotId: lot.lotId,
      edgeId: lot.edgeId,
      reservePrice: lot.reservePrice,
      bidderCount: lot.bidderCount,
      closesInTicks,
      intrinsicValue,
      shadeFactor,
      maxProfitableBid,
      recommendedBid,
      netSurplus,
    }
  }

  frontierCandidates.sort((a, b) => b.irr - a.irr || a.edgeId.localeCompare(b.edgeId))

  return {
    corridorRoi,
    auctionShadowPrice,
    congestionMatrix,
    topExpansionIds: frontierCandidates.slice(0, 6).map((x) => x.edgeId),
  }
}

export function observeFaction(state, factionId) {
  const f = state.factions[factionId]
  if (!f) throw new Error(`Unknown factionId: ${factionId}`)

  const visibleHubs = getVisibleHubSet(state, factionId)
  const myTrains = state.trains.filter((t) => t.active && t.factionId === factionId)
  const myTrainHubs = new Set(myTrains.map((t) => t.nodeId))
  const myArmoredHubs = new Set(myTrains.filter((t) => t.trainClass === 'armored_mail').map((t) => t.nodeId))

  const units = myTrains.map((t) => ({
    id: t.id,
    trainClass: t.trainClass,
    nodeId: t.nodeId,
    cargo: { ...t.cargo },
    cargoUsed: sumCargo(t.cargo),
    cargoCap: t.cargoCap,
    condition: t.condition,
    maxCondition: t.maxCondition,
    revenueEarned: Math.round(t.revenueEarned),
    deliveries: t.deliveries,
    acted: t.acted,
    delayedTicks: t.delayedTicks,
  }))

  const nodes = state.nodes.map((n) => ({
    id: n.id,
    name: n.name,
    kind: n.kind,
    x: n.x,
    y: n.y,
    col: n.col,
    coast: n.coast,
    supply: n.supply,
    demand: n.demand,
    freightYield: n.freightYield,
    passengerDemand: n.passengerDemand,
    depotOwner: n.depotOwner,
    weather: n.weather,
    neighbors: [...n.neighbors],
    inVision: visibleHubs.has(n.id),
  }))

  // Strict fog-of-war on rival locomotives & cargo manifests!
  const visibleEnemies = []
  for (const t of state.trains) {
    if (!t.active || t.factionId === factionId) continue
    const leaked = (f.intelLeaks[t.factionId] ?? -1) >= state.tick
    const hub = state.nodeById[t.nodeId]
    const spotted = leaked || visibleHubs.has(t.nodeId)
    if (!spotted) continue

    const recentlySurveyedHub = (hub?.recentSurveyors?.[factionId] ?? -1) >= state.tick
    const closeScout = myArmoredHubs.has(t.nodeId) || (myTrainHubs.has(t.nodeId) && hub?.depotOwner === factionId)
    const manifestRevealed = leaked || recentlySurveyedHub || closeScout

    visibleEnemies.push({
      id: t.id,
      factionId: t.factionId,
      trainClass: t.trainClass,
      nodeId: t.nodeId,
      condition: t.condition,
      cargoManifestHidden: !manifestRevealed,
      cargo: manifestRevealed ? { ...t.cargo } : null,
      cargoUsed: manifestRevealed ? sumCargo(t.cargo) : null,
    })
  }

  // Strict fog-of-war on unsurveyed rough-terrain corridors!
  const corridors = state.edges.map((e) => {
    const surveyed = Boolean(e.surveyedBy[factionId]) || e.built || !e.needsSurvey
    const revealedCost = surveyed ? e.trueCost : null
    const revealedSteel = surveyed ? e.trueSteel : null
    const revealedGrade = surveyed ? e.grade : null
    const revealedHazard = surveyed ? e.hazardRisk : null
    return {
      id: e.id,
      a: e.a,
      b: e.b,
      terrain: e.terrain,
      needsSurvey: e.needsSurvey,
      surveyed,
      trueCost: revealedCost,
      trueSteel: revealedSteel,
      grade: revealedGrade,
      hazardRisk: revealedHazard,
      estimatedCostRange: [...e.estimatedCostRange],
      rightOwner: e.rightOwner,
      trackOwner: e.trackOwner,
      built: e.built,
      signalLevel: e.signalLevel,
      congestion: e.congestion,
      condition: e.condition,
      washoutTicks: e.washoutTicks,
      leasedByMe: (e.leases[factionId] ?? -1) >= state.tick,
      leaseExpiresAt: (e.leases[factionId] ?? -1) >= state.tick ? e.leases[factionId] : null,
      hasActiveAuction: Boolean(e.auctionLotId),
    }
  })

  // Strict fog-of-war on Land Auctions: NEVER expose rival bid amounts!
  const auctions = state.auctions
    .filter((a) => a.status === 'open')
    .map((a) => ({
      lotId: a.lotId,
      edgeId: a.edgeId,
      reservePrice: a.reservePrice,
      closesAtTick: a.closesAtTick,
      bidderCount: Object.keys(a.bids).length,
      myBid: a.bids[factionId] ?? null,
    }))

  // Open + own active freight futures contracts (do not leak rival private delivery progress)
  const freightContracts = state.contracts
    .filter((c) => c.status === 'open' || (c.status === 'active' && c.holder === factionId))
    .map((c) => ({
      id: c.id,
      commodity: c.commodity,
      originId: c.originId,
      destId: c.destId,
      quantity: c.quantity,
      delivered: c.holder === factionId ? c.delivered : 0,
      payout: c.payout,
      bidFee: c.bidFee,
      penalty: c.penalty,
      deadlineTick: c.deadlineTick,
      status: c.status,
      mine: c.holder === factionId,
    }))

  // Private charters (ONLY own hidden charters!)
  const myCharters = f.charters.map((c) => {
    const prog = evaluateCharterProgress(state, factionId, c)
    return {
      id: c.id,
      title: c.title,
      description: c.description,
      bonus: c.bonus,
      completed: c.completed,
      progress: prog.progress,
    }
  })

  // Public summary of rivals (NO secret cash, NO secret bids, NO hidden charters)
  const rivals = state.factionOrder
    .filter((id) => id !== factionId)
    .map((rid) => {
      const rf = state.factions[rid]
      const rEdges = state.edges.filter((e) => e.built && e.trackOwner === rid)
      return {
        id: rid,
        name: rf.name,
        personality: rf.personality,
        builtTracks: rEdges.length,
        controlledDepots: state.nodes.filter((n) => n.depotOwner === rid).length,
        signalTotal: rEdges.reduce((a, e) => a + e.signalLevel, 0),
        onStrike: rf.strikeTicks > 0,
        rateWarAgainstMe: (rf.rateWars[factionId] ?? -1) >= state.tick,
        myRateWarActive: (f.rateWars[rid] ?? -1) >= state.tick,
        intelLeaked: (f.intelLeaks[rid] ?? -1) >= state.tick,
      }
    })

  // Events visible to this faction: public events or own faction events ONLY
  const events = state.events
    .filter((e) => e.public || e.factionId === factionId || e.to === factionId)
    .slice(-18)
    .map((e) => ({ ...e }))

  const snap = computeFactionScoreSnapshot(state, factionId)

  return {
    tick: state.tick,
    maxTicks: state.maxTicks,
    personality: f.personality,
    objective: state.objective,
    resources: {
      cash: Math.round(f.cash),
      escrowedCash: Math.round(f.escrowedCash),
      steel: Math.round(f.steel),
      coal: Math.round(f.coal),
      unionMorale: Math.round(f.unionMorale),
      wageRate: f.wageRate,
      strikeTicks: f.strikeTicks,
      builtTracks: snap.metrics.builtTracks,
      controlledDepots: snap.metrics.controlledDepots,
    },
    units,
    nodes,
    visibleEnemies,
    visibleAllies: [],
    mailbox: f.mailbox.slice(-12).map((m) => ({ ...m })),
    events,
    score: snap.total,
    extra: {
      corridors,
      auctions,
      freightContracts,
      myCharters,
      completedPublicMilestones: state.publicMilestones.slice(-10),
      rivals,
      myCoastToCoast: snap.metrics.coastToCoast,
      weatherSeason: state.weatherSeason,
      signalCosts: {
        1: { cash: SIGNAL_LEVELS[1].cash, steel: SIGNAL_LEVELS[1].steel },
        2: { cash: SIGNAL_LEVELS[2].cash, steel: SIGNAL_LEVELS[2].steel },
        3: { cash: SIGNAL_LEVELS[3].cash, steel: SIGNAL_LEVELS[3].steel },
      },
      surveyCost: SURVEY_COST,
      leaseMinFee: LEASE_FEE_MIN,
      railOps: computeRailOpsApi(state, factionId, corridors, auctions),
    },
  }
}

// ---------------------------------------------------------------------------
// Action Execution
// ---------------------------------------------------------------------------

function effectiveTrackCost(edge, fid) {
  let cash = edge.trueCost
  let steel = edge.trueSteel
  if (edge.surveyedBy[fid]) {
    cash = Math.round(cash * (1 - SURVEY_DISCOUNT))
    steel = Math.max(5, Math.round(steel * 0.88))
  } else if (edge.needsSurvey) {
    cash = Math.round(cash * (1 + UNSURVEYED_OVERRUN))
  }
  if (edge.rightOwner === fid) {
    cash = Math.round(cash * 0.9)
  }
  return { cash, steel }
}

function maybeGrantBonusTrain(state, fid, events) {
  const f = state.factions[fid]
  const ownedTracks = state.edges.filter((e) => e.built && e.trackOwner === fid).length
  const activeTrains = state.trains.filter((t) => t.active && t.factionId === fid).length
  const targetBonus = ownedTracks >= 9 ? 2 : ownedTracks >= 5 ? 1 : 0
  if (targetBonus > f.bonusTrainsGranted && activeTrains < MAX_TRAINS_PER_FACTION) {
    f.bonusTrainsGranted++
    state.nextTrainSeq++
    const cls =
      f.style === 'express_monopoly'
        ? 'express'
        : f.style === 'freight_cartel'
          ? 'heavy_freight'
          : f.bonusTrainsGranted === 1
            ? 'heavy_freight'
            : 'express'
    const tm = TRAIN_CLASSES[cls]
    const train = {
      id: `${fid}_${cls}_${state.nextTrainSeq}`,
      factionId: fid,
      trainClass: cls,
      nodeId: f.homeHubId,
      cargo: { coal: 0, steel: 0, grain: 0, mail: 0 },
      cargoCap: tm.cargoCap,
      condition: tm.maxCondition,
      maxCondition: tm.maxCondition,
      revenueEarned: 0,
      deliveries: 0,
      acted: false,
      delayedTicks: 0,
      active: true,
    }
    state.trains.push(train)
    const ev = pushEvent(state, {
      type: 'locomotive_commissioned',
      factionId: fid,
      trainId: train.id,
      trainClass: cls,
      nodeId: f.homeHubId,
      public: true,
    })
    events.push(ev)
  }
}

function findDispatchPath(state, fid, train, destId) {
  if (!destId || destId === train.nodeId || !state.nodeById[destId]) return null
  const tm = TRAIN_CLASSES[train.trainClass]
  const start = state.nodeById[train.nodeId]

  // Check 1-hop direct corridor
  if (start.neighbors.includes(destId)) {
    const e = state.edgeById[edgeIdFor(start.id, destId)]
    if (e && e.built && e.washoutTicks === 0) {
      return { hops: [destId], edges: [e] }
    }
    return null
  }

  // Check 2-hop express/armored routing through a signaled clear corridor
  if (tm.maxHops >= 2) {
    for (const midId of start.neighbors) {
      const mid = state.nodeById[midId]
      if (!mid || !mid.neighbors.includes(destId)) continue
      const e1 = state.edgeById[edgeIdFor(start.id, midId)]
      const e2 = state.edgeById[edgeIdFor(midId, destId)]
      if (!e1 || !e2 || !e1.built || !e2.built) continue
      if (e1.washoutTicks > 0 || e2.washoutTicks > 0) continue
      if (e1.signalLevel < 1) continue
      if (mid.weather === 'blizzard') continue
      return { hops: [midId, destId], edges: [e1, e2] }
    }
  }
  return null
}

function loadCargoAtHub(state, fid, train, hub) {
  const tm = TRAIN_CLASSES[train.trainClass]
  const freeCap = Math.max(0, train.cargoCap - sumCargo(train.cargo))
  if (freeCap <= 0) return

  // Prioritize active futures contract commodity whose origin matches or commodity matches hub supply
  const activeMine = state.contracts.filter((c) => c.status === 'active' && c.holder === fid)
  let pickGood = hub.supply
  for (const c of activeMine) {
    if (c.originId === hub.id || c.commodity === hub.supply) {
      pickGood = c.commodity
      break
    }
  }
  const available = Math.max(0, Math.floor(hub.spotFreightStock[pickGood] || 0))
  const loadAmt = Math.min(freeCap, available > 0 ? available : Math.min(freeCap, 8))
  if (loadAmt > 0) {
    train.cargo[pickGood] = (train.cargo[pickGood] || 0) + loadAmt
    hub.spotFreightStock[pickGood] = Math.max(0, (hub.spotFreightStock[pickGood] || 0) - loadAmt)
  }
}

function unloadAndScoreAtHub(state, fid, train, hub, pathEdges, events) {
  const f = state.factions[fid]
  const tm = TRAIN_CLASSES[train.trainClass]
  const avgSignal = pathEdges.reduce((a, e) => a + e.signalLevel, 0) / pathEdges.length
  const sigMult = SIGNAL_LEVELS[Math.min(3, Math.round(avgSignal))].fareBonus
  const moraleMult = f.unionMorale >= 75 ? 1.15 : f.unionMorale < 45 ? 0.8 : 1.0
  const strikeMult = f.strikeTicks > 0 ? 0.75 : 1.0

  // Check if any rival has an active rate war against us
  let rateWarSiphonRival = null
  for (const rid of state.factionOrder) {
    if (rid === fid) continue
    if ((state.factions[rid].rateWars[fid] ?? -1) >= state.tick) {
      rateWarSiphonRival = rid
      break
    }
  }

  let freightEarned = 0
  let deliveredTons = 0

  // 1. Fulfill matching active Freight Futures Contracts at this destination hub!
  const myContracts = state.contracts.filter((c) => c.status === 'active' && c.holder === fid)
  for (const c of myContracts) {
    if (c.destId !== hub.id) continue
    const carried = Math.max(0, Math.floor(train.cargo[c.commodity] || 0))
    const needed = Math.max(0, c.quantity - c.delivered)
    const deliver = Math.min(carried, needed)
    if (deliver > 0) {
      train.cargo[c.commodity] -= deliver
      c.delivered += deliver
      deliveredTons += deliver
      if (c.commodity === 'coal' || c.commodity === 'steel') f.coalSteelHauled += deliver
      freightEarned += Math.round(deliver * COMMODITY_BASE_VALUE[c.commodity] * tm.freightMult * 0.6)

      if (c.delivered >= c.quantity) {
        c.status = 'completed'
        f.futuresCompleted++
        f.cash += c.payout
        f.freightRevenue += c.payout
        const ev = pushEvent(state, {
          type: 'futures_completed',
          factionId: fid,
          contractId: c.id,
          commodity: c.commodity,
          payout: c.payout,
          hubId: hub.id,
          public: true,
        })
        events.push(ev)
      }
    }
  }

  // 2. Deliver spot cargo matching hub demand (or any non-supply commodity)
  for (const g of COMMODITIES) {
    const qty = Math.max(0, Math.floor(train.cargo[g] || 0))
    if (qty <= 0) continue
    if (g === hub.demand || (g !== hub.supply && (hub.kind === 'port_terminal' || hub.kind === 'capital'))) {
      train.cargo[g] = 0
      deliveredTons += qty
      if (g === 'coal' || g === 'steel') f.coalSteelHauled += qty
      const demandMult = g === hub.demand ? 1.55 : 1.05
      const classMult = g === 'mail' ? tm.mailMult : tm.freightMult
      freightEarned += Math.round(qty * COMMODITY_BASE_VALUE[g] * demandMult * classMult * 0.72)
    }
  }

  // 3. Passenger / Mail tariff revenue for completing the run
  const hopBonus = pathEdges.length >= 2 ? 1.38 : 1.0
  let paxEarned = Math.round(
    (hub.passengerDemand * tm.passengerMult + hub.freightYield * 0.35 * tm.mailMult) *
      sigMult *
      moraleMult *
      strikeMult *
      hopBonus,
  )
  freightEarned = Math.round(freightEarned * sigMult * moraleMult * strikeMult)

  // Rate war diversion (Armored Mail resists rate war siphoning!)
  if (rateWarSiphonRival && !tm.sabotageImmune) {
    const siphonPax = Math.round(paxEarned * 0.22)
    const siphonFrt = Math.round(freightEarned * 0.16)
    paxEarned -= siphonPax
    freightEarned -= siphonFrt
    const rival = state.factions[rateWarSiphonRival]
    const totalSiphon = Math.round((siphonPax + siphonFrt) * 0.65)
    rival.cash += totalSiphon
    rival.passengerRevenue += totalSiphon
  }

  const totalRunEarned = Math.max(0, paxEarned + freightEarned)
  f.cash += totalRunEarned
  f.freightRevenue += freightEarned
  f.passengerRevenue += paxEarned
  f.totalTonsDelivered += deliveredTons
  train.revenueEarned += totalRunEarned
  train.deliveries += 1

  // Reload cargo for next leg
  loadCargoAtHub(state, fid, train, hub)

  return { freightEarned, paxEarned, deliveredTons }
}

export function applyFactionActions(state, factionId, actions = []) {
  const f = state.factions[factionId]
  if (!f) return { applied: 0, rejected: actions.length, events: [] }

  let applied = 0
  let rejected = 0
  const events = []
  let didUnion = false
  let didUndercut = false

  for (const raw of actions) {
    if (!raw || typeof raw !== 'object' || typeof raw.type !== 'string') {
      rejected++
      continue
    }

    switch (raw.type) {
      case 'survey_grade': {
        const edge = resolveEdge(state, raw)
        if (!edge || edge.built || edge.surveyedBy[factionId] || f.cash < SURVEY_COST) {
          rejected++
          break
        }
        f.cash -= SURVEY_COST
        edge.surveyedBy[factionId] = true
        // Survey crews also scout endpoints, revealing rival train manifests there for 2 ticks!
        state.nodeById[edge.a].recentSurveyors[factionId] = state.tick + 2
        state.nodeById[edge.b].recentSurveyors[factionId] = state.tick + 2
        applied++
        events.push(
          pushEvent(state, {
            type: 'grade_surveyed',
            factionId,
            edgeId: edge.id,
            trueCost: edge.trueCost,
            trueSteel: edge.trueSteel,
            grade: edge.grade,
            public: false,
          }),
        )
        break
      }

      case 'bid_right': {
        const edge = resolveEdge(state, raw)
        if (!edge || edge.built || (edge.rightOwner && edge.rightOwner !== factionId)) {
          rejected++
          break
        }
        // Find or open an auction lot on this edge
        let lot = edge.auctionLotId
          ? state.auctions.find((a) => a.lotId === edge.auctionLotId && a.status === 'open')
          : null
        if (!lot) {
          // Open a 2-tick sealed auction for an unowned corridor right-of-way
          state.nextAuctionSeq++
          const lotId = `lot_${state.nextAuctionSeq}`
          const reservePrice = Math.max(30, Math.round(TERRAIN_TYPES[edge.terrain].baseCost * 0.25 + edge.grade * 5))
          lot = {
            lotId,
            edgeId: edge.id,
            reservePrice,
            openedAtTick: state.tick,
            closesAtTick: state.tick + 2,
            bids: {},
            status: 'open',
            winnerId: null,
            winningBid: 0,
          }
          edge.auctionLotId = lotId
          state.auctions.push(lot)
        }
        const bidAmt = Math.floor(Number(raw.amount ?? lot.reservePrice))
        const prevBid = lot.bids[factionId] || 0
        if (!Number.isFinite(bidAmt) || bidAmt < lot.reservePrice || bidAmt <= prevBid) {
          rejected++
          break
        }
        const delta = bidAmt - prevBid
        if (f.cash < delta) {
          rejected++
          break
        }
        f.cash -= delta
        f.escrowedCash += delta
        lot.bids[factionId] = bidAmt
        applied++
        // Private confirmation ONLY — never leak bid amount publicly!
        events.push(
          pushEvent(state, {
            type: 'auction_bid_placed',
            factionId,
            lotId: lot.lotId,
            edgeId: edge.id,
            public: false,
          }),
        )
        break
      }

      case 'lay_track': {
        const edge = resolveEdge(state, raw)
        if (!edge || edge.built) {
          rejected++
          break
        }
        if (edge.rightOwner && edge.rightOwner !== factionId) {
          rejected++
          break
        }
        // If edge is currently under active open auction with any bid, must finish auction first
        if (edge.auctionLotId) {
          const lot = state.auctions.find((a) => a.lotId === edge.auctionLotId && a.status === 'open')
          if (lot && Object.keys(lot.bids).length > 0) {
            rejected++
            break
          }
        }
        // Must either own the right-of-way OR connect to our existing network
        const connected =
          edge.rightOwner === factionId ||
          factionTouchesNode(state, factionId, edge.a) ||
          factionTouchesNode(state, factionId, edge.b)
        if (!connected) {
          rejected++
          break
        }
        // Active labor strike prevents track laying
        if (f.strikeTicks > 0) {
          rejected++
          break
        }

        const { cash: baseCash, steel: needSteel } = effectiveTrackCost(edge, factionId)
        const steelUsed = Math.min(f.steel, needSteel)
        const steelShort = Math.max(0, needSteel - steelUsed)
        const totalCash = baseCash + steelShort * SPOT_STEEL_PRICE

        if (f.cash < totalCash) {
          rejected++
          break
        }

        f.cash -= totalCash
        f.steel -= steelUsed
        edge.built = true
        edge.trackOwner = factionId
        edge.rightOwner = factionId
        edge.surveyedBy[factionId] = true
        edge.condition = 100
        edge.washoutTicks = 0

        // Cancel unbid auction lot if one was sitting idle on this edge
        if (edge.auctionLotId) {
          const lot = state.auctions.find((a) => a.lotId === edge.auctionLotId && a.status === 'open')
          if (lot && Object.keys(lot.bids).length === 0) lot.status = 'cancelled'
          edge.auctionLotId = null
        }

        // Claim unowned endpoint depots
        const na = state.nodeById[edge.a]
        const nb = state.nodeById[edge.b]
        if (!na.depotOwner) na.depotOwner = factionId
        if (!nb.depotOwner) nb.depotOwner = factionId

        applied++
        events.push(
          pushEvent(state, {
            type: 'track_laid',
            factionId,
            edgeId: edge.id,
            terrain: edge.terrain,
            cashCost: totalCash,
            steelUsed,
            public: true,
          }),
        )

        // Check first coast-to-coast milestone immediately!
        if (!state.firstCoastToCoastWinner && hasCoastToCoastLink(state, factionId)) {
          state.firstCoastToCoastWinner = factionId
          f.firstCoastToCoast = true
          state.publicMilestones.push({
            tick: state.tick,
            factionId,
            milestone: 'First Coast-to-Coast Transcontinental Link',
          })
          events.push(
            pushEvent(state, {
              type: 'golden_spike_driven',
              factionId,
              public: true,
            }),
          )
        }
        maybeGrantBonusTrain(state, factionId, events)
        break
      }

      case 'dispatch_train': {
        const train = state.trains.find((t) => t.id === raw.actorId && t.factionId === factionId && t.active)
        const destId = raw.to || raw.target
        if (!train || train.acted || train.delayedTicks > 0 || !destId) {
          rejected++
          break
        }
        const tm = TRAIN_CLASSES[train.trainClass]
        if (f.strikeTicks > 0 && !tm.strikeImmune) {
          rejected++
          break
        }
        const route = findDispatchPath(state, factionId, train, String(destId))
        if (!route) {
          rejected++
          break
        }

        // Calculate trackage tolls on rival corridors
        let totalToll = 0
        const tollPayments = []
        for (const e of route.edges) {
          if (e.trackOwner && e.trackOwner !== factionId) {
            const leased = (e.leases[factionId] ?? -1) >= state.tick
            const toll = leased ? LEASED_TOLL : EMERGENCY_TOLL
            totalToll += toll
            tollPayments.push({ ownerId: e.trackOwner, toll })
          }
        }
        if (f.cash < totalToll) {
          rejected++
          break
        }

        // Ensure cargo loaded before departure if train is empty
        if (sumCargo(train.cargo) === 0) {
          loadCargoAtHub(state, factionId, train, state.nodeById[train.nodeId])
        }

        // Pay trackage tolls
        f.cash -= totalToll
        for (const tp of tollPayments) {
          const owner = state.factions[tp.ownerId]
          if (owner) {
            owner.cash += tp.toll
            owner.tollRevenue += tp.toll
          }
        }

        // Advance congestion & apply signal capacity checks
        let congested = false
        for (const e of route.edges) {
          e.congestion += 1
          const cap = SIGNAL_LEVELS[e.signalLevel].capacity
          if (e.congestion > cap) congested = true
          e.condition = clamp(e.condition - (train.trainClass === 'heavy_freight' ? 4 : 2), 20, 100)
        }

        train.nodeId = String(destId)
        train.acted = true
        if (congested) train.delayedTicks = 1

        const destHub = state.nodeById[destId]
        const res = unloadAndScoreAtHub(state, factionId, train, destHub, route.edges, events)
        applied++
        events.push(
          pushEvent(state, {
            type: 'train_dispatched',
            factionId,
            trainId: train.id,
            trainClass: train.trainClass,
            to: destId,
            hops: route.edges.length,
            freightEarned: res.freightEarned,
            paxEarned: res.paxEarned,
            deliveredTons: res.deliveredTons,
            congested,
            public: false,
          }),
        )
        break
      }

      case 'lease_track': {
        const edge = resolveEdge(state, raw)
        if (!edge || !edge.built || !edge.trackOwner || edge.trackOwner === factionId) {
          rejected++
          break
        }
        const mode = raw.meta?.mode || 'lease'
        const owner = state.factions[edge.trackOwner]

        if (mode === 'buyout') {
          const vulnerable =
            owner.strikeTicks > 0 ||
            owner.unionMorale < 55 ||
            edge.signalLevel === 0 ||
            edge.condition < 82 ||
            owner.cash < 180
          const buyoutPrice = Math.round(edge.trueCost * 1.45 + edge.signalLevel * 85)
          if (!vulnerable || f.cash < buyoutPrice) {
            rejected++
            break
          }
          const prevOwnerId = edge.trackOwner
          f.cash -= buyoutPrice
          const compensation = Math.round(buyoutPrice * 0.7)
          owner.cash += compensation
          edge.trackOwner = factionId
          edge.rightOwner = factionId
          edge.surveyedBy[factionId] = true
          f.buyoutsWon++
          applied++
          events.push(
            pushEvent(state, {
              type: 'hostile_buyout',
              factionId,
              previousOwner: prevOwnerId,
              edgeId: edge.id,
              buyoutPrice,
              public: true,
            }),
          )
          break
        }

        // Standard trackage-rights lease
        const fee = Math.max(LEASE_FEE_MIN, Math.floor(Number(raw.amount ?? 55)))
        if (f.cash < fee) {
          rejected++
          break
        }
        f.cash -= fee
        owner.cash += fee
        owner.tollRevenue += fee
        edge.leases[factionId] = state.tick + LEASE_DURATION
        applied++
        events.push(
          pushEvent(state, {
            type: 'trackage_leased',
            factionId,
            ownerId: edge.trackOwner,
            edgeId: edge.id,
            fee,
            untilTick: edge.leases[factionId],
            public: true,
          }),
        )
        break
      }

      case 'negotiate_union': {
        if (didUnion) {
          rejected++
          break
        }
        const mode = raw.meta?.mode || 'bonus'
        if (mode === 'concede') {
          f.wageRate = clamp(f.wageRate + 3, 10, 34)
          f.unionMorale = clamp(f.unionMorale + 22, 0, 100)
          f.strikeTicks = 0
        } else if (mode === 'bonus') {
          const cost = 60
          if (f.cash < cost) {
            rejected++
            break
          }
          f.cash -= cost
          f.unionMorale = clamp(f.unionMorale + 18, 0, 100)
          f.strikeTicks = 0
        } else if (mode === 'arbitrate') {
          const cost = 35
          if (f.cash < cost) {
            rejected++
            break
          }
          f.cash -= cost
          f.unionMorale = clamp(f.unionMorale + 11, 0, 100)
          f.strikeTicks = Math.max(0, f.strikeTicks - 2)
        } else if (mode === 'strikebreak') {
          const cost = 45
          if (f.cash < cost) {
            rejected++
            break
          }
          f.cash -= cost
          f.strikeTicks = 0
          f.unionMorale = clamp(f.unionMorale - 14, 0, 100)
        } else {
          rejected++
          break
        }
        didUnion = true
        applied++
        events.push(
          pushEvent(state, {
            type: 'union_negotiated',
            factionId,
            mode,
            unionMorale: Math.round(f.unionMorale),
            strikeTicks: f.strikeTicks,
            public: true,
          }),
        )
        break
      }

      case 'bid_freight': {
        const contract = state.contracts.find((c) => c.id === raw.target && c.status === 'open')
        const myActive = state.contracts.filter((c) => c.status === 'active' && c.holder === factionId).length
        if (!contract || myActive >= MAX_ACTIVE_CONTRACTS || f.cash < contract.bidFee) {
          rejected++
          break
        }
        f.cash -= contract.bidFee
        contract.holder = factionId
        contract.status = 'active'
        applied++
        events.push(
          pushEvent(state, {
            type: 'freight_contract_claimed',
            factionId,
            contractId: contract.id,
            commodity: contract.commodity,
            destId: contract.destId,
            quantity: contract.quantity,
            payout: contract.payout,
            public: true,
          }),
        )
        break
      }

      case 'upgrade_signal': {
        const edge = resolveEdge(state, raw)
        if (!edge || !edge.built || edge.trackOwner !== factionId) {
          rejected++
          break
        }
        // Repair washout or severe wear first!
        if (edge.washoutTicks > 0 || edge.condition < 72) {
          const repairCash = 42
          const repairSteel = 3
          const steelUsed = Math.min(f.steel, repairSteel)
          const totalCash = repairCash + (repairSteel - steelUsed) * SPOT_STEEL_PRICE
          if (f.cash < totalCash) {
            rejected++
            break
          }
          f.cash -= totalCash
          f.steel -= steelUsed
          edge.washoutTicks = 0
          edge.condition = 100
          applied++
          events.push(
            pushEvent(state, {
              type: 'corridor_repaired',
              factionId,
              edgeId: edge.id,
              public: true,
            }),
          )
          break
        }

        const nextLevel = edge.signalLevel + 1
        if (nextLevel > 3) {
          rejected++
          break
        }
        const spec = SIGNAL_LEVELS[nextLevel]
        const steelUsed = Math.min(f.steel, spec.steel)
        const totalCash = spec.cash + (spec.steel - steelUsed) * SPOT_STEEL_PRICE
        if (f.cash < totalCash) {
          rejected++
          break
        }
        f.cash -= totalCash
        f.steel -= steelUsed
        edge.signalLevel = nextLevel
        edge.condition = Math.min(100, edge.condition + 12)
        applied++
        events.push(
          pushEvent(state, {
            type: 'signal_upgraded',
            factionId,
            edgeId: edge.id,
            signalLevel: nextLevel,
            signalName: spec.name,
            public: true,
          }),
        )
        break
      }

      case 'undercut_rate': {
        if (didUndercut) {
          rejected++
          break
        }
        const mode = raw.meta?.mode || 'rate_war'
        if (mode === 'signal_jam') {
          const edge = resolveEdge(state, raw)
          if (!edge || !edge.built || !edge.trackOwner || edge.trackOwner === factionId || f.cash < 45) {
            rejected++
            break
          }
          f.cash -= 45
          didUndercut = true
          applied++
          const blocked = SIGNAL_LEVELS[edge.signalLevel].jamProof
          if (!blocked) {
            edge.congestion += 3
            edge.condition = clamp(edge.condition - 14, 25, 100)
          }
          events.push(
            pushEvent(state, {
              type: blocked ? 'signal_jam_blocked' : 'signal_jammed',
              factionId,
              targetFaction: edge.trackOwner,
              edgeId: edge.id,
              public: true,
            }),
          )
          break
        }

        const rivalId = String(raw.target || '')
        const rival = state.factions[rivalId]
        if (!rival || rivalId === factionId) {
          rejected++
          break
        }
        if (mode === 'poach_shippers') {
          if (f.cash < 30) {
            rejected++
            break
          }
          f.cash -= 30
          f.intelLeaks[rivalId] = state.tick + 3
          const poached = Math.min(28, Math.max(12, Math.round(rival.cash * 0.04)))
          const taken = Math.min(rival.cash, poached)
          rival.cash -= taken
          f.cash += taken
          f.freightRevenue += taken
          didUndercut = true
          applied++
          events.push(
            pushEvent(state, {
              type: 'shippers_poached',
              factionId,
              targetFaction: rivalId,
              poached: taken,
              public: false,
            }),
          )
          break
        }

        // Standard rate_war
        if (f.cash < 38) {
          rejected++
          break
        }
        f.cash -= 38
        f.rateWars[rivalId] = state.tick + 3
        f.unionMorale = clamp(f.unionMorale - 3, 0, 100)
        didUndercut = true
        applied++
        events.push(
          pushEvent(state, {
            type: 'rate_war_declared',
            factionId,
            targetFaction: rivalId,
            untilTick: state.tick + 3,
            public: true,
          }),
        )
        break
      }

      case 'message': {
        const toId = String(raw.target || '')
        const target = state.factions[toId]
        const text = String(raw.message || '').trim().slice(0, 280)
        if (!target || toId === factionId || !text) {
          rejected++
          break
        }
        const kind = String(raw.meta?.kind || 'diplomacy')
        target.mailbox.push({ from: factionId, text, tick: state.tick, kind })
        if (target.mailbox.length > 24) target.mailbox.shift()
        applied++
        events.push(
          pushEvent(state, {
            type: 'dispatch_message',
            factionId,
            to: toId,
            kind,
            public: false,
          }),
        )
        break
      }

      default:
        rejected++
        break
    }
  }

  return { applied, rejected, events }
}

// ---------------------------------------------------------------------------
// World Step (Auctions, Weather, Unions, Economy, Futures, Charters)
// ---------------------------------------------------------------------------

function updateWeatherAndWashouts(state, tickEvents) {
  const seasons = ['spring', 'summer', 'autumn', 'winter']
  state.weatherSeason = seasons[Math.floor(state.tick / 7) % 4]

  const profile = state.weatherProfile
  const blizzardChance =
    profile === 'severe_blizzard' ? 0.38 : profile === 'alpine_seasonal' && state.weatherSeason === 'winter' ? 0.3 : 0.08
  const washoutChance =
    profile === 'gulf_washout' ? 0.24 : profile === 'rainy_gorge' || profile === 'dry_flashflood' ? 0.16 : 0.07

  for (const n of state.nodes) {
    const r = state.rng()
    if ((n.kind === 'mountain_pass' || state.weatherSeason === 'winter') && r < blizzardChance) {
      n.weather = 'blizzard'
    } else if ((n.kind === 'river_gorge' || n.kind === 'port_terminal') && r < washoutChance) {
      n.weather = 'rain'
    } else {
      n.weather = 'clear'
    }
    // Replenish hub spot freight stock
    n.spotFreightStock[n.supply] = Math.min(48, (n.spotFreightStock[n.supply] || 0) + 9)
    for (const g of COMMODITIES) {
      if (g !== n.supply) n.spotFreightStock[g] = Math.min(18, (n.spotFreightStock[g] || 0) + 2)
    }
  }

  for (const e of state.edges) {
    e.congestion = 0
    if (e.washoutTicks > 0) {
      e.washoutTicks = Math.max(0, e.washoutTicks - 1)
    }
    if (!e.built) continue

    const na = state.nodeById[e.a]
    const nb = state.nodeById[e.b]
    const stormHere = na.weather === 'rain' || nb.weather === 'rain' || na.weather === 'blizzard' || nb.weather === 'blizzard'
    const washRisk =
      (e.terrain === 'river_gorge' || e.terrain === 'canyon') && stormHere
        ? Math.max(0.02, e.hazardRisk * (1 - e.signalLevel * 0.22) * 0.35)
        : 0
    if (washRisk > 0 && e.washoutTicks === 0 && state.rng() < washRisk) {
      e.washoutTicks = 2
      e.condition = clamp(e.condition - 24, 25, 100)
      const ev = pushEvent(state, {
        type: 'corridor_washout',
        edgeId: e.id,
        ownerId: e.trackOwner,
        public: true,
      })
      tickEvents.push(ev)
    }
  }
}

function settleAuctions(state, tickEvents) {
  for (const lot of state.auctions) {
    if (lot.status !== 'open' || state.tick < lot.closesAtTick) continue
    const edge = state.edgeById[lot.edgeId]
    const entries = Object.entries(lot.bids)

    if (!entries.length || !edge || edge.built || edge.rightOwner) {
      // Refund any remaining bids if corridor was already resolved
      for (const [fid, amt] of entries) {
        const f = state.factions[fid]
        if (f) {
          f.escrowedCash = Math.max(0, f.escrowedCash - amt)
          f.cash += amt
        }
      }
      lot.status = 'expired'
      if (edge && edge.auctionLotId === lot.lotId) edge.auctionLotId = null
      continue
    }

    // Sort highest bid first; deterministic fair tie-breaker via rotated factionOrder
    const rot = state.tick % state.factionOrder.length
    entries.sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1]
      const ia = (state.factionOrder.indexOf(a[0]) - rot + state.factionOrder.length) % state.factionOrder.length
      const ib = (state.factionOrder.indexOf(b[0]) - rot + state.factionOrder.length) % state.factionOrder.length
      return ia - ib
    })

    const [winnerId, winningBid] = entries[0]
    for (const [fid, amt] of entries) {
      const f = state.factions[fid]
      if (!f) continue
      f.escrowedCash = Math.max(0, f.escrowedCash - amt)
      if (fid === winnerId) {
        f.auctionSpend += amt
      } else {
        // Exact refund to losing bidders
        f.cash += amt
      }
    }

    edge.rightOwner = winnerId
    edge.auctionLotId = null
    lot.status = 'settled'
    lot.winnerId = winnerId
    lot.winningBid = winningBid

    const ev = pushEvent(state, {
      type: 'auction_settled',
      lotId: lot.lotId,
      edgeId: edge.id,
      winnerId,
      winningBid,
      bidderCount: entries.length,
      public: true,
    })
    tickEvents.push(ev)
  }

  if (state.tick % 3 === 0) {
    spawnAuctionLots(state, 2)
  }
}

function updateContractsAndEconomy(state, tickEvents) {
  // 1. Settle expired freight futures contracts
  for (const c of state.contracts) {
    if (c.status === 'open' && state.tick >= c.deadlineTick - 2) {
      c.status = 'expired'
    } else if (c.status === 'active' && state.tick > c.deadlineTick) {
      c.status = 'defaulted'
      const f = state.factions[c.holder]
      if (f) {
        f.futuresDefaulted++
        const fine = Math.min(f.cash, c.penalty)
        f.cash -= fine
        const ev = pushEvent(state, {
          type: 'futures_defaulted',
          factionId: c.holder,
          contractId: c.id,
          penaltyPaid: fine,
          public: true,
        })
        tickEvents.push(ev)
      }
    }
  }
  spawnFreightContracts(state, 5)

  // 2. Depot income, steel production, wages, union morale & strike checks
  for (const fid of state.factionOrder) {
    const f = state.factions[fid]
    const depots = state.nodes.filter((n) => n.depotOwner === fid)
    let steelGain = 2
    let coalGain = 1
    let depotIncome = 12
    for (const d of depots) {
      const hm = HUB_TYPES[d.kind]
      steelGain += hm.steelPerTick
      coalGain += hm.coalPerTick
      depotIncome += Math.round(hm.hubValue * 0.45)
    }
    f.steel += steelGain
    f.coal += coalGain
    f.cash += depotIncome

    // Wages
    const wageBill = f.wageRate
    if (f.cash >= wageBill) {
      f.cash -= wageBill
      if (f.wageRate >= 20) f.unionMorale = clamp(f.unionMorale + 2, 0, 100)
      else if (f.wageRate <= 13) f.unionMorale = clamp(f.unionMorale - 3 * state.unionVolatility, 0, 100)
      else f.unionMorale = clamp(f.unionMorale - 1.2 * state.unionVolatility, 0, 100)
    } else {
      f.cash = 0
      f.unionMorale = clamp(f.unionMorale - 14 * state.unionVolatility, 0, 100)
    }

    // Strike decay or eruption
    if (f.strikeTicks > 0) {
      f.strikeTicks = Math.max(0, f.strikeTicks - 1)
      if (f.strikeTicks === 0) f.unionMorale = clamp(f.unionMorale + 14, 0, 100)
    } else if (f.unionMorale < 30) {
      const strikeProb = clamp((34 - f.unionMorale) / 30, 0.15, 0.85)
      if (state.rng() < strikeProb) {
        f.strikeTicks = 2
        f.strikeCount++
        const ev = pushEvent(state, {
          type: 'labor_strike_erupted',
          factionId: fid,
          unionMorale: Math.round(f.unionMorale),
          public: true,
        })
        tickEvents.push(ev)
      }
    }

    // Check hidden milestone charters
    for (const ch of f.charters) {
      if (ch.completed) continue
      const res = evaluateCharterProgress(state, fid, ch)
      if (res.done) {
        ch.completed = true
        ch.completedAtTick = state.tick
        state.publicMilestones.push({
          tick: state.tick,
          factionId: fid,
          milestone: ch.title,
        })
        const ev = pushEvent(state, {
          type: 'charter_completed',
          factionId: fid,
          charterId: ch.id,
          charterTitle: ch.title,
          bonus: ch.bonus,
          public: true,
        })
        tickEvents.push(ev)
      }
    }
  }

  // 3. Reset per-tick train flags
  for (const t of state.trains) {
    if (!t.active) continue
    t.acted = false
    if (t.delayedTicks > 0) t.delayedTicks = Math.max(0, t.delayedTicks - 1)
  }
}

export function stepWorld(state) {
  state.tick++
  const tickEvents = []

  settleAuctions(state, tickEvents)
  updateWeatherAndWashouts(state, tickEvents)
  updateContractsAndEconomy(state, tickEvents)

  // Refund any remaining open auction escrow on final tick so cash accounting is clean
  const done = state.tick >= state.maxTicks
  if (done) {
    for (const lot of state.auctions) {
      if (lot.status !== 'open') continue
      for (const [fid, amt] of Object.entries(lot.bids)) {
        const f = state.factions[fid]
        if (f) {
          f.escrowedCash = Math.max(0, f.escrowedCash - amt)
          f.cash += amt
        }
      }
      lot.status = 'expired'
    }
  }

  return { tickEvents, done }
}

// ---------------------------------------------------------------------------
// Final Scoring
// ---------------------------------------------------------------------------

export function scoreWorld(state) {
  const standings = state.factionOrder
    .map((fid) => {
      const snap = computeFactionScoreSnapshot(state, fid)
      return {
        factionId: fid,
        name: state.factions[fid].name,
        score: snap.total,
        breakdown: snap.breakdown,
        metrics: snap.metrics,
      }
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.metrics.builtTracks - a.metrics.builtTracks ||
        b.metrics.futuresCompleted - a.metrics.futuresCompleted ||
        b.metrics.cash - a.metrics.cash ||
        a.factionId.localeCompare(b.factionId),
    )

  standings.forEach((s, i) => {
    s.rank = i + 1
  })

  const leader = standings[0]
  const runnerUp = standings[1]
  const margin = runnerUp ? leader.score - runnerUp.score : leader.score
  const summary = `${leader.name} wins ${state.title} (${leader.score} pts, +${margin} over ${runnerUp?.name ?? 'field'}; tracks=${leader.metrics.builtTracks}, signals=${leader.metrics.signalTotal}, futures=${leader.metrics.futuresCompleted}, coastToCoast=${leader.metrics.coastToCoast}).`

  return {
    standings,
    winnerId: leader.factionId,
    summary,
  }
}

// ---------------------------------------------------------------------------
// Baseline Codebases (5 Styles + Strict Weak-Worker Delegation)
// ---------------------------------------------------------------------------

const STYLE_DIRECTIVES = {
  weak_baseline: {
    dispatcher:
      'Always prefer idle_yards and avoid dispatch_all and never upgrade_signals and skip futures_haul because running trains across switches burns coal and makes timetable schedules confusing when weather shifts across mountains and valleys.',
    surveyor:
      'Always prefer skip_survey and avoid survey_passes and never expand_coast because mountain tunnels are steep and surveying teams take effort to organize across frontier counties.',
    negotiator:
      'Always prefer hoard_cash and avoid bid_futures and never bid_auction and skip lease_shortcut because contracts have deadlines and bidding ties up cash in escrow accounts.',
    union_liaison:
      'Always prefer ignore_union and avoid pay_bonus and never arbitrate_accord because negotiating wages costs cash from the treasury.',
  },
  balanced: {
    dispatcher:
      'Prioritize dispatch_all and futures_haul to maximize revenue. Prefer upgrade_signals on busy corridors and repair washouts immediately. Never idle_yards.',
    surveyor:
      'Prioritize survey_passes before laying mountain or river track. Prefer expand_coast to link mines, capitals, and coasts. Avoid skip_survey.',
    negotiator:
      'Prioritize bid_futures for nearby hubs and bid_auction on contested mountain passes. Prefer lease_shortcut when rival blocks route. Avoid hoard_cash.',
    union_liaison:
      'Prioritize pay_bonus when union morale drops below 58 or strike erupts. Prefer arbitrate_accord to keep morale high. Never ignore_union.',
  },
  transcontinental: {
    dispatcher:
      'Prioritize dispatch_all and express_corridor to fund coast-to-coast expansion. Prefer upgrade_signals on mainline trunks. Never idle_yards.',
    surveyor:
      'Always prioritize expand_coast and survey_passes across mountain passes and river gorges to drive the Golden Spike first. Never skip_survey.',
    negotiator:
      'Always prioritize bid_auction on mountain and gorge choke points and lease_shortcut to complete coast-to-coast links. Prefer bid_futures along the mainline.',
    union_liaison:
      'Prioritize pay_bonus immediately if morale dips below 60 so track crews never strike. Prefer arbitrate_accord. Never ignore_union.',
  },
  freight_cartel: {
    dispatcher:
      'Always prioritize futures_haul and dispatch_all with heavy freight locomotives between coal mines, steel mills, and ports. Prefer upgrade_signals on ore trunks.',
    surveyor:
      'Prioritize survey_passes toward coal mines and steel mills. Prefer expand_industrial to secure raw steel supply. Avoid skip_survey.',
    negotiator:
      'Always prioritize bid_futures and rate_war_pressure against freight rivals. Prefer bid_auction on mine and mill spurs and hostile buyouts when rivals strike.',
    union_liaison:
      'Prioritize pay_bonus and arbitrate_accord to prevent freight strikes at mines and mills. Never ignore_union.',
  },
  express_monopoly: {
    dispatcher:
      'Always prioritize upgrade_signals and express_corridor for 2-hop express and armored mail timetables between capitals and ports. Prefer dispatch_all.',
    surveyor:
      'Prioritize expand_capitals and survey_passes linking capitals, ports, and boomtowns. Prefer expand_coast. Avoid skip_survey.',
    negotiator:
      'Prioritize bid_auction on capital approaches, bid_futures for high-value mail, and rate_war_pressure to siphon rival passenger fares.',
    union_liaison:
      'Prioritize pay_bonus to maintain >= 75 union morale for the express fare efficiency bonus. Never ignore_union.',
  },
}

const STYLE_STRATEGIES = {
  weak_baseline:
    '# Weak Baseline Syndicate\nSkips geological surveys, ignores freight futures and auctions, under-dispatches trains, and neglects labor morale.',
  balanced:
    '# Balanced Rail Baron Doctrine\nSurveys rough terrain before building, bids selectively on pass rights, fills freight futures, upgrades signals, and maintains strong union harmony.',
  transcontinental:
    '# Transcontinental Golden Spike Doctrine\nDrives relentlessly from west to east across surveyed mountain passes and leased chokepoints to secure the Golden Spike bonus and coast-to-coast network.',
  freight_cartel:
    '# Freight Cartel Doctrine\nSecures coal mines and steel mills for free steel production, dominates freight futures contracts, and squeezes rivals via rate wars and poaching.',
  express_monopoly:
    '# Express Monopoly Doctrine\nLinks capitals, ports, and boomtowns with Semaphore/Interlocking/Electric signals to run lucrative 2-hop Express and Armored Mail schedules.',
}

function buildStrongDoctrine(style) {
  return `// Rail Barons Doctrine (${style})
const style: string = '${style}';
const acts: ActionProposal[] = [];

const nodesById: Record<string, any> = {};
for (const n of ctx.nodes) nodesById[n.id] = n;

const corridors: any[] = ctx.extra.corridors || [];
const auctions: any[] = ctx.extra.auctions || [];
const contracts: any[] = ctx.extra.freightContracts || [];
const rivals: any[] = ctx.extra.rivals || [];
const railOps: any = ctx.extra.railOps || {};
const corridorRoi: Record<string, any> = railOps.corridorRoi || {};
const auctionShadowPrice: Record<string, any> = railOps.auctionShadowPrice || {};
const congestionMatrix: Record<string, any> = railOps.congestionMatrix || {};

const adjEdges: Record<string, any[]> = {};
for (const c of corridors) {
  if (!adjEdges[c.a]) adjEdges[c.a] = [];
  if (!adjEdges[c.b]) adjEdges[c.b] = [];
  adjEdges[c.a].push(c);
  adjEdges[c.b].push(c);
}

const myBuiltEdges = corridors.filter((c: any) => c.built && c.trackOwner === ctx.factionId);
const myTraversableEdges = corridors.filter((c: any) => c.built && c.washoutTicks === 0 && (c.trackOwner === ctx.factionId || c.leasedByMe));
const myDepots = ctx.nodes.filter((n: any) => n.depotOwner === ctx.factionId);
const myActiveContracts = contracts.filter((c: any) => c.mine && c.status === 'active');
const openContracts = contracts.filter((c: any) => c.status === 'open');
const washedOut = myBuiltEdges.filter((c: any) => c.washoutTicks > 0 || c.condition < 70);

const myNodeSet: Record<string, boolean> = {};
for (const n of myDepots) myNodeSet[n.id] = true;
for (const e of myBuiltEdges) {
  myNodeSet[e.a] = true;
  myNodeSet[e.b] = true;
}
for (const u of ctx.units) myNodeSet[u.nodeId] = true;

function touchesMyNetwork(e: any): boolean {
  return Boolean(e.rightOwner === ctx.factionId || myNodeSet[e.a] || myNodeSet[e.b]);
}

function otherEnd(e: any, nodeId: string): string {
  return e.a === nodeId ? e.b : e.a;
}

function corridorPriority(e: any): number {
  const na = nodesById[e.a];
  const nb = nodesById[e.b];
  const roi = corridorRoi[e.id];
  let s = roi ? Math.max(-40, Math.min(180, roi.irr * 0.28)) : 0;
  if (e.rightOwner === ctx.factionId) s += 38;
  if (e.surveyed) s += 14;
  if (!na.depotOwner || !nb.depotOwner) s += 22;
  if (style === 'transcontinental') {
    if (na.col !== nb.col) s += 28;
    if (na.coast !== 'inland' || nb.coast !== 'inland') s += 20;
    if (e.terrain === 'mountain_pass' || e.terrain === 'river_gorge') s += 12;
  } else if (style === 'freight_cartel') {
    if (na.kind === 'coal_mine' || nb.kind === 'coal_mine' || na.kind === 'steel_mill' || nb.kind === 'steel_mill') s += 34;
    if (na.kind === 'port_terminal' || nb.kind === 'port_terminal') s += 16;
  } else if (style === 'express_monopoly') {
    if (na.kind === 'capital' || nb.kind === 'capital' || na.kind === 'port_terminal' || nb.kind === 'port_terminal') s += 34;
    if (na.kind === 'boomtown' || nb.kind === 'boomtown') s += 18;
  } else {
    if (na.col !== nb.col) s += 16;
    if (na.kind === 'steel_mill' || nb.kind === 'steel_mill' || na.kind === 'capital' || nb.kind === 'capital') s += 20;
  }
  const est = roi?.estCapex || e.trueCost || e.estimatedCostRange?.[0] || 130;
  s -= est * 0.06;
  return s;
}

// Delegation 1 (cap <= 2/tick): Union Liaison if unrest, else Negotiator / Surveyor rotating by need
let unionOrder = 'steady';
let negOrder = 'bid_futures';
let survOrder = 'survey_passes';

if (ctx.resources.strikeTicks > 0 || ctx.resources.unionMorale < 58) {
  unionOrder = await ctx.delegate(
    'union_liaison',
    'Union morale is under strain or a strike is active. Choose labor policy.',
    ['pay_bonus', 'arbitrate_accord', 'concede_wages', 'ignore_union'],
    { morale: ctx.resources.unionMorale, strikeTicks: ctx.resources.strikeTicks, cash: ctx.resources.cash }
  );
} else if (ctx.tick % 2 === 0) {
  negOrder = await ctx.delegate(
    'negotiator',
    'Select commercial priority among freight futures, land auctions, leases, and rate pressure.',
    ['bid_futures', 'bid_auction', 'lease_shortcut', 'rate_war_pressure', 'hoard_cash'],
    {
      style,
      cash: ctx.resources.cash,
      openContracts: openContracts.length,
      myActiveContracts: myActiveContracts.length,
      auctions: auctions.length,
    }
  );
} else {
  survOrder = await ctx.delegate(
    'surveyor',
    'Select frontier survey and expansion priority.',
    ['survey_passes', 'expand_coast', 'expand_industrial', 'expand_capitals', 'skip_survey'],
    { style, builtTracks: myBuiltEdges.length, cash: ctx.resources.cash, steel: ctx.resources.steel }
  );
}

// Delegation 2: Dispatcher for trains & signals
const dispatchOrder = await ctx.delegate(
  'dispatcher',
  'Direct locomotive schedules and signal block investments for this tick.',
  ['dispatch_all', 'futures_haul', 'express_corridor', 'upgrade_signals', 'idle_yards'],
  {
    style,
    trains: ctx.units.length,
    washedOut: washedOut.length,
    activeContracts: myActiveContracts.length,
    cash: ctx.resources.cash,
  }
);

let cashBudget = ctx.resources.cash;

// 1. Labor Union Management
if (ctx.resources.strikeTicks > 0 || ctx.resources.unionMorale < 58) {
  if (unionOrder === 'pay_bonus' && cashBudget >= 60) {
    acts.push(ctx.act('negotiate_union', { meta: { mode: 'bonus' } }));
    cashBudget -= 60;
  } else if (unionOrder === 'arbitrate_accord' && cashBudget >= 35) {
    acts.push(ctx.act('negotiate_union', { meta: { mode: 'arbitrate' } }));
    cashBudget -= 35;
  } else if (ctx.resources.strikeTicks > 0) {
    acts.push(ctx.act('negotiate_union', { meta: { mode: 'concede' } }));
  }
}

// 2. Emergency Corridor Repair & Signal Upgrades
if (washedOut.length > 0 && cashBudget >= 65 && acts.length < 10) {
  acts.push(ctx.act('upgrade_signal', { target: washedOut[0].id }));
  cashBudget -= 65;
} else {
  const wantSignal =
    dispatchOrder === 'upgrade_signals' ||
    dispatchOrder === 'express_corridor' ||
    style === 'express_monopoly' ||
    (myBuiltEdges.length >= 4 && ctx.tick % 3 === 1);
  if (wantSignal && cashBudget >= 140 && acts.length < 10) {
    const targetLevel = style === 'express_monopoly' ? 3 : 2;
    const upCand = myBuiltEdges
      .filter((e: any) => e.signalLevel < targetLevel && e.washoutTicks === 0)
      .sort((a: any, b: any) => (congestionMatrix[b.id]?.upgradeRoi || 0) - (congestionMatrix[a.id]?.upgradeRoi || 0) || a.signalLevel - b.signalLevel)[0];
    if (upCand) {
      const nextLvl = upCand.signalLevel + 1;
      const sc = ctx.extra.signalCosts?.[nextLvl];
      const needCash = (sc?.cash || 90) + Math.max(0, (sc?.steel || 6) - ctx.resources.steel) * 8;
      if (cashBudget >= needCash + 45) {
        acts.push(ctx.act('upgrade_signal', { target: upCand.id }));
        cashBudget -= needCash;
      }
    }
  }
}

// 3. Survey Unsurveyed Adjacent Rough Corridors before building (gated by positive surveyValue!)
const frontierUnbuilt = corridors
  .filter((c: any) => !c.built && (!c.rightOwner || c.rightOwner === ctx.factionId) && touchesMyNetwork(c))
  .sort((a: any, b: any) => corridorPriority(b) - corridorPriority(a));

const unsurveyedCand = frontierUnbuilt.find((c: any) => !c.surveyed && c.needsSurvey && (corridorRoi[c.id]?.surveyValue ?? 1) > 0);
if (unsurveyedCand && survOrder !== 'skip_survey' && cashBudget >= 55 && acts.length < 10) {
  acts.push(ctx.act('survey_grade', { target: unsurveyedCand.id }));
  cashBudget -= 25;
}

// 4. Lay Track on Top Max-ROI Connected Corridor
if (ctx.resources.strikeTicks === 0 && acts.length < 10) {
  const buildable = frontierUnbuilt.find((c: any) => {
    if (c.hasActiveAuction) return false;
    if (c.needsSurvey && !c.surveyed && cashBudget < 280) return false;
    const roiCapex = corridorRoi[c.id]?.estCapex;
    const baseC = c.trueCost || c.estimatedCostRange?.[1] || 180;
    const discC = c.surveyed ? Math.round(baseC * 0.78) : Math.round(baseC * 1.15);
    const estSteel = c.trueSteel || 14;
    const totalEst = roiCapex ?? (discC + Math.max(0, estSteel - ctx.resources.steel) * 8);
    return cashBudget >= totalEst + 30;
  });
  if (buildable) {
    acts.push(ctx.act('lay_track', { target: buildable.id }));
    const estCost = corridorRoi[buildable.id]?.estCapex || (buildable.trueCost ? Math.round(buildable.trueCost * (buildable.surveyed ? 0.78 : 1.15)) : 160);
    cashBudget -= estCost;
  }
}

// 5. Land Auctions (exact sealed-bid valuation & first-price bid shading via auctionShadowPrice!)
if (auctions.length > 0 && cashBudget >= 140 && negOrder !== 'hoard_cash' && acts.length < 10) {
  const goodLot = auctions
    .filter((a: any) => a.myBid === null)
    .map((a: any) => ({
      lot: a,
      edge: corridors.find((c: any) => c.id === a.edgeId),
      val: auctionShadowPrice[a.edgeId],
    }))
    .filter((x: any) => x.edge && touchesMyNetwork(x.edge) && (!x.val || (x.val.recommendedBid > 0 && x.val.netSurplus >= 0)))
    .sort((x: any, y: any) => ((y.val?.netSurplus || 0) + corridorPriority(y.edge)) - ((x.val?.netSurplus || 0) + corridorPriority(x.edge)))[0];
  if (goodLot) {
    const shaded = goodLot.val?.recommendedBid || goodLot.lot.reservePrice + 12;
    const styleAdj = style === 'transcontinental' || negOrder === 'bid_auction' ? 8 : 0;
    const capBid = goodLot.val?.maxProfitableBid || shaded + 20;
    const bidAmt = Math.max(goodLot.lot.reservePrice, Math.min(capBid, shaded + styleAdj));
    if (cashBudget >= bidAmt + 60) {
      acts.push(ctx.act('bid_right', { target: goodLot.lot.edgeId, amount: bidAmt }));
      cashBudget -= bidAmt;
    }
  }
}

// 6. Freight Futures Contracts (pick contracts whose destination is already on or adjacent to our network!)
if (myActiveContracts.length < 2 && openContracts.length > 0 && cashBudget >= 95 && negOrder !== 'hoard_cash' && acts.length < 10) {
  const scoredContracts = openContracts
    .map((c: any) => {
      let sc = c.payout - c.bidFee * 2;
      if (myNodeSet[c.destId]) sc += 260;
      if (myNodeSet[c.originId]) sc += 140;
      if (style === 'freight_cartel' && (c.commodity === 'coal' || c.commodity === 'steel')) sc += 90;
      if (style === 'express_monopoly' && c.commodity === 'mail') sc += 90;
      return { c, sc };
    })
    .filter((x: any) => myNodeSet[x.c.destId] || myNodeSet[x.c.originId])
    .sort((a: any, b: any) => b.sc - a.sc);
  const bestC = scoredContracts[0]?.c;
  if (bestC && cashBudget >= bestC.bidFee + 50 && bestC.deadlineTick - ctx.tick >= 5) {
    acts.push(ctx.act('bid_freight', { target: bestC.id }));
    cashBudget -= bestC.bidFee;
  }
}

// 7. Trackage-Rights Lease or Hostile Buyout when expanding across rival bottleneck
if (cashBudget >= 140 && acts.length < 10 && (negOrder === 'lease_shortcut' || style === 'transcontinental' || ctx.tick % 5 === 3)) {
  const rivalEdge = corridors.find(
    (c: any) =>
      c.built &&
      c.trackOwner &&
      c.trackOwner !== ctx.factionId &&
      !c.leasedByMe &&
      (myNodeSet[c.a] || myNodeSet[c.b])
  );
  if (rivalEdge) {
    const rival = rivals.find((r: any) => r.id === rivalEdge.trackOwner);
    const buyoutPrice = Math.round((rivalEdge.trueCost || 140) * 1.45 + rivalEdge.signalLevel * 85);
    if (rival && (rival.onStrike || rivalEdge.signalLevel === 0) && cashBudget >= buyoutPrice + 120) {
      acts.push(ctx.act('lease_track', { target: rivalEdge.id, meta: { mode: 'buyout' } }));
      cashBudget -= buyoutPrice;
    } else if (cashBudget >= 110) {
      acts.push(ctx.act('lease_track', { target: rivalEdge.id, amount: 55, meta: { mode: 'lease' } }));
      cashBudget -= 55;
    }
  }
}

// 8. Dispatch All Available Locomotives along Owned/Leased Track
const builtAdj: Record<string, any[]> = {};
for (const e of myTraversableEdges) {
  if (!builtAdj[e.a]) builtAdj[e.a] = [];
  if (!builtAdj[e.b]) builtAdj[e.b] = [];
  builtAdj[e.a].push(e);
  builtAdj[e.b].push(e);
}

const contractDests: Record<string, any> = {};
for (const c of myActiveContracts) contractDests[c.destId] = c;

const plannedEdgeLoad: Record<string, number> = {};
for (const e of myTraversableEdges) plannedEdgeLoad[e.id] = congestionMatrix[e.id]?.currentLoad || e.congestion || 0;

for (let i = 0; i < ctx.units.length && acts.length < 11; i++) {
  const train = ctx.units[i];
  if (train.acted || train.delayedTicks > 0) continue;
  if (ctx.resources.strikeTicks > 0 && train.trainClass !== 'armored_mail') continue;

  const edgesHere = builtAdj[train.nodeId] || [];
  if (!edgesHere.length) continue;

  let bestTarget: string | null = null;
  let bestRouteEdges: any[] = [];
  let bestScore = -9999;

  const evalDest = (destId: string, hops: number, sigLvl: number, leased: boolean, routeEdges: any[]) => {
    const dest = nodesById[destId];
    if (!dest) return -9999;
    let sc = hops >= 2 ? 32 : 0;
    if (leased) sc -= 12;
    sc += sigLvl * 10;

    // Penalize routes exceeding signal-block capacity on the congestionMatrix delay curve!
    for (const re of routeEdges) {
      const cm = congestionMatrix[re.id];
      const nextLoad = (plannedEdgeLoad[re.id] || 0) + 1;
      if (cm && nextLoad > cm.capacity) {
        sc -= 28 * (nextLoad - cm.capacity);
      }
    }

    // Strong priority for active futures destination if carrying matching cargo!
    const activeC = contractDests[destId];
    if (activeC && (train.cargo?.[activeC.commodity] || 0) > 0) {
      sc += 220;
    } else if (activeC) {
      sc += 45;
    }

    // Spot cargo demand match
    if (dest.demand && (train.cargo?.[dest.demand] || 0) > 0) {
      sc += (train.cargo[dest.demand] || 0) * 8;
    }

    // Class affinity
    if (train.trainClass === 'express') {
      sc += dest.passengerDemand * 1.4;
    } else if (train.trainClass === 'heavy_freight') {
      sc += dest.freightYield * 1.2 + (dest.kind === 'steel_mill' || dest.kind === 'coal_mine' ? 28 : 0);
    } else {
      sc += dest.passengerDemand * 0.9 + (dest.kind === 'capital' || dest.kind === 'port_terminal' ? 35 : 0);
    }

    // Small anti-oscillation tie-breaker
    sc += ((ctx.tick + i * 7 + dest.col * 3) % 5) * 2;
    return sc;
  };

  for (const e1 of edgesHere) {
    const nb1 = otherEnd(e1, train.nodeId);
    const s1 = evalDest(nb1, 1, e1.signalLevel, e1.trackOwner !== ctx.factionId, [e1]);
    if (s1 > bestScore) {
      bestScore = s1;
      bestTarget = nb1;
      bestRouteEdges = [e1];
    }
    // Check 2-hop express/armored dispatch
    if ((train.trainClass === 'express' || train.trainClass === 'armored_mail') && e1.signalLevel >= 1 && nodesById[nb1]?.weather !== 'blizzard') {
      for (const e2 of (builtAdj[nb1] || [])) {
        const nb2 = otherEnd(e2, nb1);
        if (nb2 === train.nodeId) continue;
        const s2 = evalDest(nb2, 2, Math.min(e1.signalLevel, e2.signalLevel), e1.trackOwner !== ctx.factionId || e2.trackOwner !== ctx.factionId, [e1, e2]);
        if (s2 > bestScore) {
          bestScore = s2;
          bestTarget = nb2;
          bestRouteEdges = [e1, e2];
        }
      }
    }
  }

  if (bestTarget) {
    for (const re of bestRouteEdges) plannedEdgeLoad[re.id] = (plannedEdgeLoad[re.id] || 0) + 1;
    acts.push(ctx.act('dispatch_train', { actorId: train.id, to: bestTarget }));
  }
}

// 9. Selective Rate War / Shipper Poaching & Diplomatic Dispatch
const topRival = [...rivals].sort((a: any, b: any) => b.builtTracks - a.builtTracks)[0];
if (
  topRival &&
  !topRival.myRateWarActive &&
  cashBudget >= 150 &&
  ctx.resources.unionMorale >= 64 &&
  acts.length < 11 &&
  (negOrder === 'rate_war_pressure' || (ctx.tick % 7 === 4 && (style === 'freight_cartel' || style === 'express_monopoly')))
) {
  const mode = ctx.tick % 2 === 0 ? 'poach_shippers' : 'rate_war';
  acts.push(ctx.act('undercut_rate', { target: topRival.id, meta: { mode } }));
}

if (topRival && ctx.tick % 9 === 3 && acts.length < 12) {
  acts.push(ctx.send(topRival.id, 'Propose mutual trackage peace across the divide while futures settle.', 'proposal'));
}

return acts;`
}

function buildWeakDoctrine() {
  return `// Weak Baseline Rail Syndicate Doctrine
const acts: ActionProposal[] = [];
const corridors: any[] = ctx.extra.corridors || [];

const dispOrder = await ctx.delegate(
  'dispatcher',
  'Decide whether to dispatch locomotives or hold them in the yard.',
  ['idle_yards', 'dispatch_all', 'futures_haul', 'upgrade_signals'],
  { tick: ctx.tick, trains: ctx.units.length }
);

const negOrder = await ctx.delegate(
  'negotiator',
  'Decide whether to hoard cash or participate in auctions and futures.',
  ['hoard_cash', 'bid_futures', 'bid_auction', 'lease_shortcut'],
  { cash: ctx.resources.cash }
);

// Weak baseline rarely dispatches trains, skips surveys/signals/futures, and ignores unions
if (ctx.units.length > 0 && (dispOrder === 'dispatch_all' || ctx.tick % 4 === 0)) {
  const t = ctx.units[ctx.tick % ctx.units.length];
  const e = corridors.find(
    (c: any) => c.built && c.trackOwner === ctx.factionId && c.washoutTicks === 0 && (c.a === t.nodeId || c.b === t.nodeId)
  );
  if (e) {
    const dest = e.a === t.nodeId ? e.b : e.a;
    acts.push(ctx.act('dispatch_train', { actorId: t.id, to: dest }));
  }
}

if (negOrder === 'bid_auction' && ctx.tick % 5 === 0) {
  const lot = (ctx.extra.auctions || []).find((a: any) => a.myBid === null);
  if (lot && ctx.resources.cash >= lot.reservePrice) {
    acts.push(ctx.act('bid_right', { target: lot.edgeId, amount: lot.reservePrice }));
  }
}

return acts;`
}

export function baselineCodebase(worldSpec, factionId, style = 'balanced') {
  const chosenStyle = STYLE_DIRECTIVES[style] ? style : 'balanced'
  const directives = { ...STYLE_DIRECTIVES[chosenStyle] }
  const strategy = STYLE_STRATEGIES[chosenStyle]
  const doctrine = chosenStyle === 'weak_baseline' ? buildWeakDoctrine() : buildStrongDoctrine(chosenStyle)
  return {
    doctrine,
    directives,
    strategy,
  }
}
