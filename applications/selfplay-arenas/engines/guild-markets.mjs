// Engine Family #2: Guild Markets — Multi-City Caravan Economics, Cartels, Futures, Smuggling & Embargoes.
// Implements the unified Natlang Self-Play Arena Contract (`../core/contract.mjs`).
import { hashString } from '../core/contract.mjs'

export const FAMILY_ID = 'guild-markets'

export const FAMILY_META = {
  id: FAMILY_ID,
  title: 'Guild Markets',
  genre: 'Economic Trade & Cartel Strategy',
  description:
    'Multi-city caravan economics with dynamic supply/demand pricing, fog-of-war market quotes, warehouses, tariffs, bribes, banditry, escorts, weather blockades, futures contracts, smuggling, market rumors, and guild embargoes.',
  mechanics: [
    'dynamic_supply_demand',
    'caravan_logistics',
    'fog_of_war_quotes',
    'warehouses_and_factors',
    'tariffs_and_bribes',
    'banditry_and_escorts',
    'weather_blockades',
    'futures_contracts',
    'guild_embargoes',
    'smuggling_and_confiscation',
    'market_rumors',
    'diplomacy',
    'emergent_economic_crises',
    'diplomatic_trust_and_grudges',
    'secret_objectives',
    'guild_upgrades',
  ],
  roles: ['trader', 'caravan_master', 'broker'],
}

export const GUILD_UPGRADES = {
  fast_wagons: {
    id: 'fast_wagons',
    name: 'Reinforced Fast Wagons',
    description: '+6 caravan capacity per level and 25% chance/level to cut 1 tick off long routes.',
    maxLevel: 2,
    costs: [200, 320],
  },
  broker_network: {
    id: 'broker_network',
    name: 'Guild Broker Network',
    description: '-15% tariffs/level, +1 tick intel duration/level, +12% contract payout/level.',
    maxLevel: 2,
    costs: [200, 320],
  },
  armed_guards: {
    id: 'armed_guards',
    name: 'Armed Caravan Outriders',
    description: '-25% bandit ambush risk/level and -1 escort upkeep/level (min 1).',
    maxLevel: 2,
    costs: [200, 320],
  },
  shadow_ledgers: {
    id: 'shadow_ledgers',
    name: 'Shadow Ledgers',
    description: '-30% smuggling detection/level, faster heat decay, and +20% rumor impact/level.',
    maxLevel: 2,
    costs: [200, 320],
  },
}

const MARKET_CRISIS_CATALOG = [
  {
    id: 'sovereign_debt_crisis',
    title: 'Sovereign Debt Crisis',
    description:
      'Crown treasuries default: formal tariffs jump +8% and contract bonds rise, while safe-haven luxuries (relics, alchemy, spice, silk) surge +28% and fulfilled contracts earn +120 bonus pts!',
    duration: 6,
  },
  {
    id: 'pirate_armada_blockade',
    title: 'Pirate Armada Blockade',
    description:
      'A pirate armada stalks coastal & strait sea-lanes (+18% ambush risk), spiking affected city prices +22%, while escorted caravans (escort >= 2) earn +45 safe-passage bounty gold!',
    duration: 6,
  },
  {
    id: 'royal_charter_windfall',
    title: 'Royal Charter Windfall',
    description:
      'An imperial jubilee spawns 2 lucrative Royal Windfall Contracts (1.55x strike), discounts warehouse construction 30%, and adds +18% royal subsidy on sales at fortified Crown hubs!',
    duration: 6,
  },
]

export const COMMODITY_CATALOG = {
  grain: { id: 'grain', name: 'Grain', basePrice: 14, volatility: 0.34, targetBase: 55 },
  timber: { id: 'timber', name: 'Timber', basePrice: 20, volatility: 0.30, targetBase: 48 },
  iron: { id: 'iron', name: 'Iron', basePrice: 32, volatility: 0.36, targetBase: 42 },
  glass: { id: 'glass', name: 'Glass', basePrice: 46, volatility: 0.42, targetBase: 34 },
  silk: { id: 'silk', name: 'Silk', basePrice: 68, volatility: 0.46, targetBase: 30 },
  spice: { id: 'spice', name: 'Spice', basePrice: 82, volatility: 0.50, targetBase: 26 },
  alchemy: { id: 'alchemy', name: 'Alchemy', basePrice: 106, volatility: 0.56, targetBase: 22 },
  relics: { id: 'relics', name: 'Relics', basePrice: 148, volatility: 0.64, targetBase: 16 },
}

const ALL_COMMODITIES = Object.keys(COMMODITY_CATALOG)

// Serializable Mulberry32 step on `state.rngState`
function nextRand(state) {
  state.rngState = (state.rngState + 0x6d2b79f5) >>> 0
  let t = state.rngState
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v
}

function sumValues(obj) {
  let s = 0
  for (const k in obj) s += obj[k] || 0
  return s
}

// ============================================================================
// 12 RICHLY AUTHORED WORLDS (10 train, 1 sanity, 1 holdout)
// ============================================================================

function makeCity(id, name, region, x, y, produces, consumes, baseTariff, guardLevel, marketDepth = 1.0) {
  return { id, name, region, x, y, produces, consumes, baseTariff, guardLevel, marketDepth }
}

function makeRoute(from, to, distance, banditRisk, weatherZone, smugglerPath = false) {
  return { id: `${from}__${to}`, from, to, distance, banditRisk, weatherZone, smugglerPath }
}

function makeHouse(id, name, personality, style, homeCity, startCash = 950, startCaravans = 2, caravanCapacity = 28) {
  return { id, name, personality, style, homeCity, startCash, startCaravans, caravanCapacity }
}

export const WORLDS = [
  // 1. Classic trans-continental trade crescent (10 cities, 7 commodities, 4 houses)
  {
    id: 'mkt-01-silk-crescent',
    split: 'train',
    title: 'The Silk Crescent',
    story:
      'Ten caravan cities arch from the eastern spice oases to the western glass metropolises. Steppe bandits stalk the northern highway while royal customhouses tax the southern river road.',
    objective:
      'Maximize composite Merchant House score across net worth, commodity monopolies, and fulfilled imperial delivery contracts over 30 ticks.',
    maxTicks: 30,
    weatherFrequency: 0.16,
    contractFrequency: 4,
    commodities: ['grain', 'timber', 'iron', 'glass', 'silk', 'spice', 'relics'],
    scoringWeights: { netWorth: 1.0, monopoly: 1.0, contracts: 1.0 },
    cities: [
      makeCity('samark', 'Samark Oasis', 'East', 90, 20, ['silk', 'spice'], ['iron', 'glass'], 0.07, 0.35, 1.15),
      makeCity('kashar', 'Kashar Dunes', 'East', 82, 55, ['spice', 'relics'], ['grain', 'timber'], 0.06, 0.25, 0.95),
      makeCity('baktria', 'Baktria Gate', 'Steppe', 66, 18, ['silk', 'grain'], ['iron', 'relics'], 0.09, 0.45, 1.05),
      makeCity('merv', 'Merv Caravansary', 'Steppe', 60, 48, ['grain', 'timber'], ['silk', 'spice'], 0.08, 0.40, 1.2),
      makeCity('ironpass', 'Ironpass Hold', 'Highland', 46, 22, ['iron', 'timber'], ['spice', 'grain'], 0.11, 0.60, 1.0),
      makeCity('solhaven', 'Solhaven Exchange', 'Center', 44, 54, ['glass'], ['silk', 'spice', 'relics'], 0.12, 0.65, 1.3),
      makeCity('verden', 'Verden Woods', 'West', 30, 74, ['timber', 'grain'], ['iron', 'glass'], 0.07, 0.40, 1.0),
      makeCity('valoria', 'Valoria Port', 'West', 18, 44, ['glass', 'iron'], ['silk', 'spice'], 0.13, 0.70, 1.25),
      makeCity('cinder', 'Cinder Cove', 'Coast', 24, 16, ['relics'], ['timber', 'grain', 'spice'], 0.05, 0.20, 0.9),
      makeCity('aurelia', 'Aurelia Crown', 'West', 10, 66, ['glass'], ['relics', 'silk', 'spice'], 0.14, 0.75, 1.2),
    ],
    routes: [
      makeRoute('samark', 'baktria', 2, 0.16, 'steppe'),
      makeRoute('samark', 'merv', 2, 0.12, 'desert'),
      makeRoute('samark', 'kashar', 2, 0.18, 'desert'),
      makeRoute('kashar', 'merv', 2, 0.14, 'desert'),
      makeRoute('baktria', 'ironpass', 2, 0.22, 'pass'),
      makeRoute('baktria', 'merv', 1, 0.10, 'steppe'),
      makeRoute('merv', 'solhaven', 2, 0.11, 'river'),
      makeRoute('ironpass', 'solhaven', 2, 0.15, 'pass'),
      makeRoute('ironpass', 'cinder', 2, 0.24, 'pass', true),
      makeRoute('solhaven', 'valoria', 2, 0.09, 'river'),
      makeRoute('solhaven', 'verden', 2, 0.08, 'river'),
      makeRoute('verden', 'aurelia', 2, 0.10, 'coast'),
      makeRoute('valoria', 'aurelia', 1, 0.08, 'coast'),
      makeRoute('valoria', 'cinder', 2, 0.19, 'coast', true),
    ],
    factions: [
      makeHouse('house_aurelia', 'House Aurelia', 'Arbitrageur', 'arbitrage', 'solhaven', 980, 2, 28),
      makeHouse('silk_syndicate', 'Crimson Silk Syndicate', 'Silk Syndicate', 'monopolist', 'samark', 980, 2, 28),
      makeHouse('black_ledger', 'Black Ledger Cartel', 'Smuggler Baron', 'smuggler', 'cinder', 960, 2, 28),
      makeHouse('crown_charter', 'Valoria Charter Bank', 'Charter Banker', 'balanced', 'valoria', 1020, 2, 28),
    ],
  },

  // 2. Maritime Straits & High Tariffs (9 cities, 6 commodities, 4 houses)
  {
    id: 'mkt-02-amber-straits',
    split: 'train',
    title: 'Blockade of the Amber Straits',
    story:
      'Nine maritime ports straddle two stormy straits guarded by rapacious Imperial Customhouses. Bribes open the main tollgates while smuggler cutters slip through reef channels.',
    objective:
      'Out-earn rival maritime houses by conquering tariff choke points, surviving strait storms, and exploiting island supply imbalances.',
    maxTicks: 28,
    weatherFrequency: 0.22,
    contractFrequency: 4,
    commodities: ['grain', 'timber', 'iron', 'glass', 'silk', 'spice'],
    scoringWeights: { netWorth: 1.15, monopoly: 0.9, contracts: 1.0 },
    cities: [
      makeCity('amberport', 'Amberport Toll', 'Strait', 50, 50, ['glass'], ['spice', 'silk', 'timber'], 0.18, 0.80, 1.25),
      makeCity('ostia', 'Ostia Granary', 'North', 25, 22, ['grain', 'timber'], ['spice', 'glass'], 0.09, 0.45, 1.1),
      makeCity('korsan', 'Korsan Reef', 'West', 15, 58, ['spice'], ['iron', 'timber', 'grain'], 0.05, 0.18, 0.95),
      makeCity('brineholm', 'Brineholm', 'North', 55, 18, ['iron', 'timber'], ['silk', 'grain'], 0.12, 0.55, 1.0),
      makeCity('pelagos', 'Pelagos Spire', 'East', 82, 28, ['silk', 'glass'], ['iron', 'grain'], 0.15, 0.72, 1.15),
      makeCity('myr', 'Myr Spice Keys', 'East', 86, 66, ['spice', 'silk'], ['timber', 'iron'], 0.08, 0.35, 1.1),
      makeCity('voss', 'Voss Shipyards', 'South', 56, 82, ['timber', 'iron'], ['spice', 'glass'], 0.11, 0.50, 1.1),
      makeCity('duskharbor', 'Duskharbor', 'South', 28, 80, ['grain'], ['silk', 'glass', 'iron'], 0.14, 0.65, 1.0),
      makeCity('sable_isle', 'Sable Smuggler Isle', 'Strait', 42, 34, ['spice'], ['iron', 'glass'], 0.04, 0.15, 0.85),
    ],
    routes: [
      makeRoute('ostia', 'amberport', 2, 0.10, 'strait'),
      makeRoute('ostia', 'brineholm', 2, 0.12, 'coast'),
      makeRoute('ostia', 'korsan', 2, 0.22, 'coast', true),
      makeRoute('korsan', 'duskharbor', 2, 0.18, 'coast'),
      makeRoute('korsan', 'sable_isle', 2, 0.24, 'strait', true),
      makeRoute('sable_isle', 'amberport', 1, 0.14, 'strait', true),
      makeRoute('sable_isle', 'brineholm', 2, 0.20, 'strait', true),
      makeRoute('brineholm', 'pelagos', 2, 0.14, 'strait'),
      makeRoute('amberport', 'pelagos', 2, 0.12, 'strait'),
      makeRoute('amberport', 'myr', 2, 0.15, 'strait'),
      makeRoute('amberport', 'voss', 2, 0.10, 'strait'),
      makeRoute('pelagos', 'myr', 2, 0.13, 'coast'),
      makeRoute('myr', 'voss', 2, 0.16, 'coast'),
      makeRoute('voss', 'duskharbor', 2, 0.11, 'coast'),
      makeRoute('duskharbor', 'amberport', 2, 0.12, 'strait'),
    ],
    factions: [
      makeHouse('straits_guild', 'Amber Straits Guild', 'Charter Banker', 'balanced', 'amberport', 980, 2, 30),
      makeHouse('reef_runners', 'Korsan Reef Runners', 'Smuggler Baron', 'smuggler', 'korsan', 960, 2, 28),
      makeHouse('myr_consortium', 'Myr Spice Consortium', 'Monopolist', 'monopolist', 'myr', 980, 2, 28),
      makeHouse('pelagos_factors', 'Pelagos Arbitrage House', 'Arbitrageur', 'arbitrage', 'pelagos', 980, 2, 28),
    ],
  },

  // 3. Industrial Cartel & Monopolies (10 cities, 7 commodities, 4 houses)
  {
    id: 'mkt-03-iron-cartel',
    split: 'train',
    title: 'The Iron Foundry Cartel',
    story:
      'Two colossal alpine foundries feed an entire valley of shipyards, alchemists, and royal arsenals. Whoever locks down iron, alchemy, and timber dictates the valley price.',
    objective:
      'Dominate commodity monopolies (1.6x weight) while scaling warehouse capacity across producer citadels.',
    maxTicks: 32,
    weatherFrequency: 0.15,
    contractFrequency: 5,
    commodities: ['grain', 'timber', 'iron', 'glass', 'silk', 'alchemy', 'relics'],
    scoringWeights: { netWorth: 0.9, monopoly: 1.65, contracts: 1.0 },
    cities: [
      makeCity('anvilpeak', 'Anvilpeak Foundry', 'Alpine', 25, 15, ['iron', 'alchemy'], ['grain', 'silk'], 0.10, 0.55, 1.15),
      makeCity('slaghold', 'Slaghold Forge', 'Alpine', 65, 16, ['iron', 'timber'], ['grain', 'glass'], 0.09, 0.50, 1.15),
      makeCity('pinecrest', 'Pinecrest Mills', 'Forest', 16, 46, ['timber', 'grain'], ['iron', 'alchemy'], 0.06, 0.35, 1.05),
      makeCity('glassford', 'Glassford Kilns', 'Valley', 44, 40, ['glass', 'alchemy'], ['iron', 'timber'], 0.11, 0.60, 1.15),
      makeCity('rivergate', 'Rivergate Market', 'Valley', 76, 44, ['grain', 'silk'], ['iron', 'glass', 'alchemy'], 0.12, 0.62, 1.25),
      makeCity('oakhaven', 'Oakhaven Depot', 'Forest', 30, 68, ['timber', 'grain'], ['iron', 'silk'], 0.07, 0.40, 1.0),
      makeCity('crownspire', 'Crownspire Arsenal', 'Capital', 54, 72, ['relics'], ['iron', 'alchemy', 'timber', 'silk'], 0.15, 0.78, 1.3),
      makeCity('blackshaft', 'Blackshaft Tunnel', 'Alpine', 45, 14, ['relics', 'iron'], ['grain', 'timber'], 0.05, 0.22, 0.9),
      makeCity('velvetia', 'Velvetia Lofts', 'East', 88, 66, ['silk', 'glass'], ['iron', 'alchemy'], 0.10, 0.55, 1.05),
      makeCity('millbrook', 'Millbrook Farms', 'South', 70, 86, ['grain'], ['iron', 'timber', 'glass'], 0.06, 0.35, 1.0),
    ],
    routes: [
      makeRoute('anvilpeak', 'blackshaft', 1, 0.18, 'pass', true),
      makeRoute('blackshaft', 'slaghold', 1, 0.18, 'pass', true),
      makeRoute('anvilpeak', 'pinecrest', 2, 0.14, 'pass'),
      makeRoute('anvilpeak', 'glassford', 2, 0.13, 'pass'),
      makeRoute('slaghold', 'glassford', 2, 0.12, 'pass'),
      makeRoute('slaghold', 'rivergate', 2, 0.11, 'river'),
      makeRoute('pinecrest', 'glassford', 2, 0.09, 'river'),
      makeRoute('pinecrest', 'oakhaven', 2, 0.08, 'river'),
      makeRoute('glassford', 'rivergate', 2, 0.08, 'river'),
      makeRoute('glassford', 'crownspire', 2, 0.10, 'river'),
      makeRoute('oakhaven', 'crownspire', 2, 0.09, 'river'),
      makeRoute('rivergate', 'velvetia', 2, 0.11, 'steppe'),
      makeRoute('crownspire', 'millbrook', 1, 0.07, 'river'),
      makeRoute('velvetia', 'millbrook', 2, 0.10, 'river'),
      makeRoute('crownspire', 'velvetia', 2, 0.12, 'steppe'),
    ],
    factions: [
      makeHouse('iron_trust', 'Anvil Iron Trust', 'Monopolist', 'monopolist', 'anvilpeak', 1000, 2, 30),
      makeHouse('crown_factors', 'Crownspire Factors', 'Charter Banker', 'balanced', 'crownspire', 1000, 2, 28),
      makeHouse('river_hawks', 'Rivergate Arbitrage', 'Arbitrageur', 'arbitrage', 'rivergate', 980, 2, 28),
      makeHouse('tunnel_syndicate', 'Blackshaft Smugglers', 'Smuggler Baron', 'smuggler', 'blackshaft', 960, 2, 28),
    ],
  },

  // 4. Five-House Bazaar of Rumors & Alchemy (11 cities, 8 commodities, 5 houses)
  {
    id: 'mkt-04-alchemists-bazaar',
    split: 'train',
    title: "Grand Alchemists' Bazaar",
    story:
      'Five cutthroat merchant houses crowd eleven free cities of the Alchemical League. Whispered rumors of transmutation and plague send elixir and relic prices swinging wildly.',
    objective:
      'Master rumor-driven volatility across all 8 commodities against four rival houses to top net worth and market influence.',
    maxTicks: 30,
    weatherFrequency: 0.14,
    contractFrequency: 4,
    commodities: ALL_COMMODITIES,
    scoringWeights: { netWorth: 1.1, monopoly: 1.1, contracts: 1.0 },
    cities: [
      makeCity('azoth', 'Azoth Crucible', 'Core', 50, 48, ['alchemy', 'glass'], ['spice', 'relics', 'iron'], 0.10, 0.55, 1.25),
      makeCity('cinnabar', 'Cinnabar Mines', 'North', 48, 16, ['alchemy', 'iron'], ['grain', 'timber'], 0.08, 0.45, 1.05),
      makeCity('saffron', 'Saffron Gate', 'East', 82, 34, ['spice', 'silk'], ['alchemy', 'glass'], 0.09, 0.45, 1.15),
      makeCity('tombwatch', 'Tombwatch', 'SouthEast', 80, 74, ['relics'], ['grain', 'iron', 'alchemy'], 0.06, 0.28, 0.95),
      makeCity('verdigris', 'Verdigris Docks', 'South', 52, 84, ['glass', 'timber'], ['spice', 'relics'], 0.12, 0.65, 1.15),
      makeCity('wheatvale', 'Wheatvale', 'SouthWest', 20, 74, ['grain', 'timber'], ['alchemy', 'silk'], 0.06, 0.35, 1.1),
      makeCity('prism', 'Prism Spire', 'West', 16, 38, ['glass', 'silk'], ['spice', 'relics', 'iron'], 0.13, 0.70, 1.2),
      makeCity('mercury', 'Mercury Quay', 'NorthWest', 26, 14, ['alchemy'], ['grain', 'silk', 'timber'], 0.07, 0.32, 1.0),
      makeCity('bazaar_n', 'North Bazaar', 'Core', 64, 28, ['silk'], ['iron', 'alchemy', 'grain'], 0.10, 0.50, 1.1),
      makeCity('bazaar_s', 'South Bazaar', 'Core', 36, 66, ['iron'], ['spice', 'silk', 'glass'], 0.10, 0.50, 1.1),
      makeCity('nightmarket', 'Nightmarket Alley', 'Hidden', 66, 62, ['relics', 'spice'], ['glass', 'timber'], 0.04, 0.16, 0.9),
    ],
    routes: [
      makeRoute('azoth', 'cinnabar', 2, 0.12, 'pass'),
      makeRoute('azoth', 'bazaar_n', 1, 0.08, 'river'),
      makeRoute('azoth', 'bazaar_s', 1, 0.08, 'river'),
      makeRoute('azoth', 'prism', 2, 0.11, 'river'),
      makeRoute('azoth', 'nightmarket', 1, 0.16, 'river', true),
      makeRoute('cinnabar', 'mercury', 2, 0.15, 'pass'),
      makeRoute('cinnabar', 'bazaar_n', 2, 0.12, 'steppe'),
      makeRoute('mercury', 'prism', 2, 0.14, 'coast'),
      makeRoute('bazaar_n', 'saffron', 2, 0.13, 'desert'),
      makeRoute('saffron', 'nightmarket', 2, 0.17, 'desert', true),
      makeRoute('saffron', 'tombwatch', 2, 0.20, 'desert'),
      makeRoute('nightmarket', 'tombwatch', 2, 0.19, 'desert', true),
      makeRoute('nightmarket', 'verdigris', 2, 0.13, 'coast'),
      makeRoute('tombwatch', 'verdigris', 2, 0.15, 'coast'),
      makeRoute('verdigris', 'bazaar_s', 2, 0.09, 'river'),
      makeRoute('verdigris', 'wheatvale', 2, 0.10, 'river'),
      makeRoute('wheatvale', 'bazaar_s', 1, 0.08, 'river'),
      makeRoute('wheatvale', 'prism', 2, 0.11, 'coast'),
    ],
    factions: [
      makeHouse('azoth_order', 'Azoth Syndicate', 'Monopolist', 'monopolist', 'azoth', 960, 2, 26),
      makeHouse('saffron_web', 'Saffron Silk House', 'Silk Syndicate', 'arbitrage', 'saffron', 960, 2, 26),
      makeHouse('night_knives', 'Nightmarket Barons', 'Smuggler Baron', 'smuggler', 'nightmarket', 940, 2, 26),
      makeHouse('prism_charter', 'Prism Exchange', 'Charter Banker', 'balanced', 'prism', 980, 2, 26),
      makeHouse('verdigris_co', 'Verdigris Factors', 'Arbitrageur', 'balanced', 'verdigris', 960, 2, 26),
    ],
  },

  // 5. Monsoon Spice Run (12 cities, 7 commodities, 4 houses)
  {
    id: 'mkt-05-monsoon-spice-run',
    split: 'train',
    title: 'The Monsoon Spice Run',
    story:
      'Twelve monsoon ports and river towns pulse with seasonal spice harvests. When cyclones slam the eastern straits, stockpiled inland warehouses command astronomical premiums.',
    objective:
      'Time caravan dispatches around severe monsoon blockades and stage warehouse reserves to capture storm-spike spreads.',
    maxTicks: 32,
    weatherFrequency: 0.28,
    contractFrequency: 4,
    commodities: ['grain', 'timber', 'iron', 'glass', 'silk', 'spice', 'alchemy'],
    scoringWeights: { netWorth: 1.2, monopoly: 1.0, contracts: 1.1 },
    cities: [
      makeCity('clove_isle', 'Clove Isle', 'Archipelago', 90, 72, ['spice', 'timber'], ['iron', 'glass', 'grain'], 0.07, 0.30, 1.1),
      makeCity('nutmeg_bay', 'Nutmeg Bay', 'Archipelago', 86, 36, ['spice', 'alchemy'], ['iron', 'grain'], 0.08, 0.35, 1.05),
      makeCity('jade_port', 'Jade Harbor', 'EastCoast', 68, 20, ['silk', 'glass'], ['spice', 'timber'], 0.12, 0.62, 1.2),
      makeCity('monsoon_gap', 'Monsoon Gap', 'Strait', 68, 54, ['timber'], ['spice', 'silk', 'iron'], 0.10, 0.48, 1.1),
      makeCity('delta_city', 'Red Delta', 'River', 50, 74, ['grain', 'silk'], ['spice', 'iron', 'alchemy'], 0.11, 0.58, 1.25),
      makeCity('teakwood', 'Teakwood Reach', 'Jungle', 48, 38, ['timber', 'alchemy'], ['iron', 'glass'], 0.07, 0.35, 1.0),
      makeCity('iron_bend', 'Iron Bend', 'Upland', 32, 18, ['iron', 'grain'], ['spice', 'silk'], 0.09, 0.50, 1.1),
      makeCity('lotus_crown', 'Lotus Crown', 'Capital', 28, 52, ['glass'], ['spice', 'silk', 'alchemy'], 0.15, 0.75, 1.3),
      makeCity('cormorant', 'Cormorant Shoals', 'Coast', 14, 78, ['grain', 'timber'], ['spice', 'glass'], 0.06, 0.25, 0.95),
      makeCity('pearl_quay', 'Pearl Quay', 'WestCoast', 12, 36, ['silk', 'glass'], ['spice', 'iron'], 0.12, 0.65, 1.1),
      makeCity('mist_cove', 'Mist Smuggler Cove', 'Strait', 74, 82, ['spice'], ['iron', 'silk'], 0.04, 0.15, 0.85),
      makeCity('high_terrace', 'High Terrace', 'Upland', 48, 12, ['iron', 'grain'], ['alchemy', 'glass'], 0.08, 0.45, 1.0),
    ],
    routes: [
      makeRoute('clove_isle', 'nutmeg_bay', 2, 0.16, 'strait'),
      makeRoute('clove_isle', 'monsoon_gap', 2, 0.15, 'strait'),
      makeRoute('clove_isle', 'mist_cove', 1, 0.22, 'strait', true),
      makeRoute('nutmeg_bay', 'jade_port', 2, 0.14, 'strait'),
      makeRoute('nutmeg_bay', 'monsoon_gap', 2, 0.14, 'strait'),
      makeRoute('mist_cove', 'delta_city', 2, 0.20, 'coast', true),
      makeRoute('monsoon_gap', 'delta_city', 2, 0.11, 'river'),
      makeRoute('monsoon_gap', 'teakwood', 2, 0.12, 'river'),
      makeRoute('jade_port', 'teakwood', 2, 0.10, 'coast'),
      makeRoute('jade_port', 'high_terrace', 2, 0.14, 'pass'),
      makeRoute('high_terrace', 'iron_bend', 2, 0.13, 'pass'),
      makeRoute('iron_bend', 'teakwood', 2, 0.12, 'river'),
      makeRoute('iron_bend', 'pearl_quay', 2, 0.11, 'coast'),
      makeRoute('teakwood', 'lotus_crown', 2, 0.09, 'river'),
      makeRoute('delta_city', 'lotus_crown', 2, 0.09, 'river'),
      makeRoute('delta_city', 'cormorant', 2, 0.13, 'coast'),
      makeRoute('lotus_crown', 'cormorant', 2, 0.10, 'river'),
      makeRoute('lotus_crown', 'pearl_quay', 2, 0.10, 'coast'),
    ],
    factions: [
      makeHouse('monsoon_co', 'East Monsoon Company', 'Arbitrageur', 'arbitrage', 'delta_city', 1000, 3, 26),
      makeHouse('clove_cartel', 'Clove Spice Cartel', 'Monopolist', 'monopolist', 'clove_isle', 980, 3, 26),
      makeHouse('mist_corsairs', 'Mist Cove Barons', 'Smuggler Baron', 'smuggler', 'mist_cove', 960, 3, 26),
      makeHouse('lotus_bank', 'Lotus Charter House', 'Charter Banker', 'balanced', 'lotus_crown', 1020, 3, 26),
    ],
  },

  // 6. Imperial Charter Exchange (9 cities, 6 commodities, 4 houses, heavy contract emphasis)
  {
    id: 'mkt-06-charter-exchange',
    split: 'train',
    title: 'Imperial Charter Exchange',
    story:
      'The Imperial Commissariat pays princely bonuses for guaranteed futures deliveries of iron, grain, silk, and glass across nine provincial capitals. Defaults destroy guild standing.',
    objective:
      'Dominate futures contract fulfillment (1.7x weight) while running tight, escorted supply loops with zero defaults.',
    maxTicks: 30,
    weatherFrequency: 0.12,
    contractFrequency: 2,
    commodities: ['grain', 'timber', 'iron', 'glass', 'silk', 'spice'],
    scoringWeights: { netWorth: 0.9, monopoly: 0.85, contracts: 1.75 },
    cities: [
      makeCity('imp_seat', 'Imperial Seat', 'Core', 50, 50, ['glass'], ['grain', 'iron', 'silk', 'spice'], 0.12, 0.72, 1.35),
      makeCity('northgran', 'North Granary', 'North', 50, 14, ['grain', 'timber'], ['iron', 'glass'], 0.06, 0.42, 1.2),
      makeCity('eastloom', 'East Looms', 'East', 84, 38, ['silk', 'glass'], ['grain', 'iron'], 0.09, 0.55, 1.15),
      makeCity('spiceport', 'Spiceport', 'SouthEast', 76, 78, ['spice'], ['timber', 'iron', 'grain'], 0.11, 0.58, 1.1),
      makeCity('southforge', 'South Forge', 'South', 42, 84, ['iron', 'timber'], ['grain', 'silk'], 0.08, 0.48, 1.15),
      makeCity('westmill', 'West Mill', 'West', 16, 62, ['grain', 'timber'], ['iron', 'spice'], 0.07, 0.40, 1.1),
      makeCity('oldmint', 'Old Mint', 'NorthWest', 20, 24, ['iron', 'glass'], ['silk', 'spice'], 0.10, 0.65, 1.15),
      makeCity('crossroad_e', 'East Watch', 'Mid', 66, 56, ['timber'], ['silk', 'iron'], 0.08, 0.50, 1.0),
      makeCity('crossroad_w', 'West Watch', 'Mid', 34, 42, ['grain'], ['glass', 'spice'], 0.08, 0.50, 1.0),
    ],
    routes: [
      makeRoute('imp_seat', 'northgran', 2, 0.08, 'river'),
      makeRoute('imp_seat', 'crossroad_e', 1, 0.07, 'river'),
      makeRoute('imp_seat', 'crossroad_w', 1, 0.07, 'river'),
      makeRoute('imp_seat', 'southforge', 2, 0.10, 'river'),
      makeRoute('northgran', 'oldmint', 2, 0.12, 'steppe'),
      makeRoute('northgran', 'eastloom', 2, 0.12, 'steppe'),
      makeRoute('eastloom', 'crossroad_e', 1, 0.09, 'steppe'),
      makeRoute('eastloom', 'spiceport', 2, 0.14, 'coast'),
      makeRoute('crossroad_e', 'spiceport', 2, 0.11, 'river'),
      makeRoute('spiceport', 'southforge', 2, 0.13, 'coast'),
      makeRoute('southforge', 'westmill', 2, 0.11, 'river'),
      makeRoute('westmill', 'crossroad_w', 1, 0.09, 'river'),
      makeRoute('westmill', 'oldmint', 2, 0.13, 'pass'),
      makeRoute('crossroad_w', 'oldmint', 2, 0.10, 'steppe'),
    ],
    factions: [
      makeHouse('charter_crown', 'Imperial Charter Bank', 'Charter Banker', 'balanced', 'imp_seat', 1050, 3, 28),
      makeHouse('loom_guild', 'East Loom Syndicate', 'Silk Syndicate', 'monopolist', 'eastloom', 980, 3, 28),
      makeHouse('mint_traders', 'Old Mint Arbitrage', 'Arbitrageur', 'arbitrage', 'oldmint', 980, 3, 28),
      makeHouse('free_runners', 'Spiceport Smugglers', 'Smuggler Baron', 'smuggler', 'spiceport', 960, 3, 28),
    ],
  },

  // 7. High-Tariff Crown Coast vs Smuggler Trails (10 cities, 7 commodities, 4 houses)
  {
    id: 'mkt-07-smugglers-coast',
    split: 'train',
    title: "The Smugglers' Coast",
    story:
      'Crown ports impose crushing 20% customs levies along the coastal highway, while unpatrolled cliff trails connect hidden smuggler coves teeming with contraband spice and relics.',
    objective:
      'Outmaneuver punitive tariffs through bribery, covert smuggling runs, and strategic escort protection.',
    maxTicks: 28,
    weatherFrequency: 0.17,
    contractFrequency: 4,
    commodities: ['grain', 'timber', 'iron', 'glass', 'silk', 'spice', 'relics'],
    scoringWeights: { netWorth: 1.25, monopoly: 0.9, contracts: 1.0 },
    cities: [
      makeCity('taxhaven', 'Crown Tollgate', 'Highway', 50, 30, ['glass', 'iron'], ['spice', 'silk', 'relics'], 0.22, 0.85, 1.3),
      makeCity('kingport', 'Kingport Quay', 'Highway', 18, 32, ['grain', 'glass'], ['spice', 'relics'], 0.20, 0.82, 1.2),
      makeCity('duke_bay', 'Duke Bay', 'Highway', 82, 32, ['silk', 'iron'], ['timber', 'relics'], 0.21, 0.80, 1.2),
      makeCity('cliff_cove', 'Cliff Smuggler Cove', 'Cliffs', 34, 68, ['spice', 'relics'], ['iron', 'timber'], 0.04, 0.15, 0.95),
      makeCity('wreck_point', 'Wreckers Point', 'Cliffs', 66, 68, ['relics', 'silk'], ['grain', 'iron'], 0.05, 0.18, 0.95),
      makeCity('salt_marsh', 'Salt Marsh', 'Inland', 50, 54, ['grain', 'timber'], ['spice', 'glass'], 0.09, 0.42, 1.05),
      makeCity('pine_ridge', 'Pine Ridge', 'Inland', 20, 62, ['timber', 'iron'], ['silk', 'spice'], 0.08, 0.38, 1.0),
      makeCity('gull_rock', 'Gull Rock', 'Coast', 84, 64, ['spice', 'grain'], ['iron', 'glass'], 0.07, 0.30, 1.0),
      makeCity('warden_keep', 'Warden Keep', 'North', 50, 10, ['iron'], ['grain', 'silk', 'spice'], 0.19, 0.88, 1.1),
      makeCity('lantern_bay', 'Lantern Bay', 'South', 50, 86, ['silk', 'spice'], ['glass', 'timber'], 0.06, 0.22, 1.0),
    ],
    routes: [
      makeRoute('kingport', 'taxhaven', 2, 0.07, 'coast'),
      makeRoute('taxhaven', 'duke_bay', 2, 0.07, 'coast'),
      makeRoute('taxhaven', 'warden_keep', 1, 0.06, 'pass'),
      makeRoute('kingport', 'warden_keep', 2, 0.09, 'pass'),
      makeRoute('duke_bay', 'warden_keep', 2, 0.09, 'pass'),
      makeRoute('kingport', 'pine_ridge', 2, 0.14, 'coast'),
      makeRoute('pine_ridge', 'cliff_cove', 1, 0.24, 'coast', true),
      makeRoute('cliff_cove', 'salt_marsh', 1, 0.20, 'river', true),
      makeRoute('salt_marsh', 'taxhaven', 1, 0.12, 'river'),
      makeRoute('salt_marsh', 'wreck_point', 1, 0.20, 'river', true),
      makeRoute('wreck_point', 'duke_bay', 2, 0.22, 'coast', true),
      makeRoute('wreck_point', 'gull_rock', 1, 0.18, 'coast', true),
      makeRoute('gull_rock', 'duke_bay', 2, 0.14, 'coast'),
      makeRoute('cliff_cove', 'lantern_bay', 2, 0.22, 'strait', true),
      makeRoute('wreck_point', 'lantern_bay', 2, 0.22, 'strait', true),
    ],
    factions: [
      makeHouse('cliff_barons', 'Cliff Cove Barons', 'Smuggler Baron', 'smuggler', 'cliff_cove', 960, 2, 28),
      makeHouse('kingport_bank', 'Kingport Charter', 'Charter Banker', 'balanced', 'kingport', 1020, 2, 28),
      makeHouse('salt_traders', 'Salt Marsh Arbitrage', 'Arbitrageur', 'arbitrage', 'salt_marsh', 980, 2, 28),
      makeHouse('duke_cartel', 'Duke Bay Syndicate', 'Monopolist', 'monopolist', 'duke_bay', 980, 2, 28),
    ],
  },

  // 8. Vast 13-City Desert Caravansary (13 cities, 8 commodities, 5 houses)
  {
    id: 'mkt-08-desert-caravansary',
    split: 'train',
    title: 'Great Salt & Relic Caravansary',
    story:
      'Thirteen desert oases and ruin-settlements span a brutal expanse of 3-tick dune tracks patrolled by nomad raiders. Multi-hop logistics, armed escorts, and oasis depots separate fortunes from sand-bleached bones.',
    objective:
      'Conquer long-haul desert logistics, protect high-value relic & alchemy shipments with escorts, and dominate oasis hubs.',
    maxTicks: 34,
    weatherFrequency: 0.18,
    contractFrequency: 4,
    commodities: ALL_COMMODITIES,
    scoringWeights: { netWorth: 1.1, monopoly: 1.15, contracts: 1.05 },
    cities: [
      makeCity('qasr', 'Qasr Grand Oasis', 'Center', 50, 50, ['grain', 'glass'], ['spice', 'silk', 'relics'], 0.11, 0.58, 1.35),
      makeCity('sunwell', 'Sunwell Springs', 'North', 50, 18, ['grain', 'timber'], ['iron', 'alchemy'], 0.08, 0.45, 1.1),
      makeCity('dunespire', 'Dunespire Ruins', 'NorthEast', 82, 22, ['relics', 'alchemy'], ['grain', 'timber'], 0.06, 0.25, 0.95),
      makeCity('caravan_e', 'Eastern Wells', 'East', 86, 52, ['spice', 'silk'], ['iron', 'glass'], 0.09, 0.40, 1.15),
      makeCity('mirage', 'Mirage Bazaar', 'SouthEast', 76, 80, ['silk', 'relics'], ['grain', 'timber'], 0.07, 0.30, 1.05),
      makeCity('salt_flat', 'Great Salt Flat', 'South', 50, 84, ['alchemy', 'iron'], ['grain', 'silk'], 0.09, 0.42, 1.1),
      makeCity('red_mesa', 'Red Mesa', 'SouthWest', 22, 78, ['iron', 'timber'], ['spice', 'relics'], 0.08, 0.44, 1.05),
      makeCity('palm_gate', 'Palm Gate', 'West', 14, 48, ['grain', 'silk'], ['alchemy', 'iron'], 0.10, 0.55, 1.15),
      makeCity('glass_crater', 'Glass Crater', 'NorthWest', 22, 20, ['glass', 'relics'], ['grain', 'spice'], 0.08, 0.38, 1.0),
      makeCity('mid_ne', 'Jackal Rest', 'Dunes', 66, 34, ['spice'], ['grain', 'iron'], 0.05, 0.20, 0.9),
      makeCity('mid_nw', 'Scorpion Pass', 'Dunes', 34, 34, ['iron'], ['spice', 'silk'], 0.07, 0.32, 0.95),
      makeCity('mid_se', 'Saffron Caravansary', 'Dunes', 64, 66, ['spice', 'glass'], ['timber', 'iron'], 0.08, 0.38, 1.0),
      makeCity('mid_sw', 'Cedar Cistern', 'Dunes', 34, 66, ['timber', 'grain'], ['alchemy', 'silk'], 0.07, 0.35, 1.0),
    ],
    routes: [
      makeRoute('qasr', 'mid_ne', 2, 0.18, 'desert'),
      makeRoute('qasr', 'mid_nw', 2, 0.16, 'desert'),
      makeRoute('qasr', 'mid_se', 2, 0.16, 'desert'),
      makeRoute('qasr', 'mid_sw', 2, 0.14, 'desert'),
      makeRoute('sunwell', 'mid_ne', 2, 0.20, 'desert'),
      makeRoute('sunwell', 'mid_nw', 2, 0.18, 'desert'),
      makeRoute('mid_ne', 'dunespire', 2, 0.28, 'desert', true),
      makeRoute('mid_ne', 'caravan_e', 2, 0.22, 'desert'),
      makeRoute('dunespire', 'caravan_e', 3, 0.30, 'desert'),
      makeRoute('caravan_e', 'mid_se', 2, 0.20, 'desert'),
      makeRoute('caravan_e', 'mirage', 3, 0.26, 'desert'),
      makeRoute('mid_se', 'mirage', 2, 0.22, 'desert'),
      makeRoute('mid_se', 'salt_flat', 2, 0.18, 'desert'),
      makeRoute('mirage', 'salt_flat', 2, 0.24, 'desert', true),
      makeRoute('salt_flat', 'mid_sw', 2, 0.17, 'desert'),
      makeRoute('salt_flat', 'red_mesa', 3, 0.24, 'pass'),
      makeRoute('mid_sw', 'red_mesa', 2, 0.18, 'desert'),
      makeRoute('mid_sw', 'palm_gate', 2, 0.15, 'desert'),
      makeRoute('red_mesa', 'palm_gate', 2, 0.19, 'pass'),
      makeRoute('palm_gate', 'mid_nw', 2, 0.16, 'desert'),
      makeRoute('palm_gate', 'glass_crater', 2, 0.22, 'desert'),
      makeRoute('mid_nw', 'glass_crater', 2, 0.24, 'desert', true),
      makeRoute('glass_crater', 'sunwell', 2, 0.20, 'desert'),
    ],
    factions: [
      makeHouse('qasr_guild', 'Qasr Oasis Bank', 'Charter Banker', 'balanced', 'qasr', 1020, 3, 28),
      makeHouse('dune_raiders', 'Dunespire Relic Barons', 'Smuggler Baron', 'smuggler', 'dunespire', 980, 3, 28),
      makeHouse('caravan_silk', 'Mirage Silk Syndicate', 'Silk Syndicate', 'monopolist', 'mirage', 980, 3, 28),
      makeHouse('palm_arbitrage', 'Palm Gate Factors', 'Arbitrageur', 'arbitrage', 'palm_gate', 980, 3, 28),
      makeHouse('salt_trust', 'Salt Flat Trust', 'Monopolist', 'balanced', 'salt_flat', 980, 3, 28),
    ],
  },

  // 9. War of the Five Guildhalls (11 cities, 7 commodities, 5 houses, embargo & rumor warfare)
  {
    id: 'mkt-09-guild-war-embargo',
    split: 'train',
    title: 'War of the Five Guildhalls',
    story:
      'Five rival merchant republics wage economic warfare across eleven rich guild cities. Embargoes lock competitors out of luxury hubs while planted rumors whipsaw exchange floors.',
    objective:
      'Combine trade-pact diplomacy, targeted guild embargoes, monopoly cornering, and agile rerouting to dominate the Five Guildhalls.',
    maxTicks: 30,
    weatherFrequency: 0.13,
    contractFrequency: 4,
    commodities: ['grain', 'timber', 'iron', 'glass', 'silk', 'spice', 'relics'],
    scoringWeights: { netWorth: 1.0, monopoly: 1.35, contracts: 1.05 },
    cities: [
      makeCity('venetra', 'Venetra Lagoon', 'Republic', 50, 50, ['glass', 'silk'], ['spice', 'relics', 'timber'], 0.14, 0.72, 1.3),
      makeCity('genova', 'Genova Pier', 'West', 18, 42, ['iron', 'glass'], ['silk', 'spice'], 0.13, 0.68, 1.2),
      makeCity('florent', 'Florent Looms', 'North', 46, 18, ['silk', 'relics'], ['iron', 'grain'], 0.12, 0.65, 1.2),
      makeCity('ragusa', 'Ragusa Spice Gate', 'East', 82, 46, ['spice', 'timber'], ['glass', 'iron'], 0.11, 0.60, 1.2),
      makeCity('pisa_hall', 'Pisa Exchange', 'South', 48, 82, ['grain', 'iron'], ['silk', 'spice', 'relics'], 0.13, 0.66, 1.2),
      makeCity('lucca', 'Lucca Mills', 'NorthWest', 26, 22, ['timber', 'grain'], ['glass', 'silk'], 0.08, 0.45, 1.05),
      makeCity('ancona', 'Ancona Cove', 'NorthEast', 72, 22, ['spice', 'grain'], ['iron', 'glass'], 0.09, 0.48, 1.05),
      makeCity('amalfi', 'Amalfi Docks', 'SouthEast', 74, 74, ['relics', 'spice'], ['timber', 'grain'], 0.07, 0.35, 1.05),
      makeCity('siena', 'Siena Bank', 'SouthWest', 24, 72, ['glass', 'timber'], ['spice', 'relics'], 0.10, 0.55, 1.1),
      makeCity('corsica', 'Free Corsica', 'Island', 34, 52, ['relics'], ['grain', 'iron', 'timber'], 0.04, 0.18, 0.9),
      makeCity('dalmatia', 'Dalmatia Pines', 'Island', 66, 56, ['timber', 'iron'], ['silk', 'glass'], 0.06, 0.30, 0.95),
    ],
    routes: [
      makeRoute('venetra', 'florent', 2, 0.09, 'river'),
      makeRoute('venetra', 'corsica', 1, 0.14, 'strait', true),
      makeRoute('venetra', 'dalmatia', 1, 0.11, 'strait'),
      makeRoute('venetra', 'pisa_hall', 2, 0.09, 'river'),
      makeRoute('genova', 'lucca', 1, 0.08, 'coast'),
      makeRoute('genova', 'corsica', 2, 0.16, 'strait', true),
      makeRoute('genova', 'siena', 2, 0.10, 'coast'),
      makeRoute('lucca', 'florent', 1, 0.09, 'pass'),
      makeRoute('florent', 'ancona', 2, 0.11, 'pass'),
      makeRoute('ancona', 'ragusa', 2, 0.12, 'strait'),
      makeRoute('ragusa', 'dalmatia', 1, 0.10, 'strait'),
      makeRoute('ragusa', 'amalfi', 2, 0.14, 'coast'),
      makeRoute('dalmatia', 'amalfi', 2, 0.13, 'strait'),
      makeRoute('amalfi', 'pisa_hall', 2, 0.11, 'coast'),
      makeRoute('pisa_hall', 'siena', 2, 0.09, 'river'),
      makeRoute('siena', 'corsica', 2, 0.15, 'strait', true),
    ],
    factions: [
      makeHouse('doge_house', 'Venetra Doge Guild', 'Monopolist', 'monopolist', 'venetra', 980, 2, 28),
      makeHouse('genova_traders', 'Genova Arbitrageurs', 'Arbitrageur', 'arbitrage', 'genova', 980, 2, 28),
      makeHouse('florent_silk', 'Florent Silk Looms', 'Silk Syndicate', 'monopolist', 'florent', 980, 2, 28),
      makeHouse('siena_bankers', 'Siena Charter Bank', 'Charter Banker', 'balanced', 'siena', 1000, 2, 28),
      makeHouse('corsica_free', 'Corsica Smugglers', 'Smuggler Baron', 'smuggler', 'corsica', 960, 2, 28),
    ],
  },

  // 10. Largest 14-City Alpine/River Network (14 cities, 8 commodities, 5 houses)
  {
    id: 'mkt-10-frozen-passes',
    split: 'train',
    title: 'The Fourteen Cities of the Frostwall',
    story:
      'Fourteen cities sprawl across both sides of the Frostwall Mountains. Sudden blizzards seal the high passes for ticks at a time, cutting lowland markets off from northern iron, relics, and alchemy.',
    objective:
      'Build resilient dual-basin warehouse networks across 14 cities and profit when winter pass closures fracture the continental market.',
    maxTicks: 34,
    weatherFrequency: 0.26,
    contractFrequency: 4,
    commodities: ALL_COMMODITIES,
    scoringWeights: { netWorth: 1.1, monopoly: 1.1, contracts: 1.15 },
    cities: [
      makeCity('frostgate', 'Frostgate Citadel', 'North', 26, 14, ['iron', 'relics'], ['grain', 'spice', 'silk'], 0.11, 0.58, 1.15),
      makeCity('boreal', 'Boreal Timber', 'North', 50, 12, ['timber', 'alchemy'], ['grain', 'glass'], 0.08, 0.42, 1.1),
      makeCity('iceforge', 'Iceforge', 'North', 76, 14, ['iron', 'glass'], ['spice', 'silk', 'grain'], 0.10, 0.55, 1.15),
      makeCity('high_col', 'High Col Pass', 'Pass', 34, 34, ['relics'], ['grain', 'timber', 'spice'], 0.07, 0.30, 0.9),
      makeCity('white_gap', 'White Gap Pass', 'Pass', 64, 34, ['alchemy'], ['grain', 'silk', 'timber'], 0.07, 0.30, 0.9),
      makeCity('wolf_trail', 'Wolf Smuggler Trail', 'Pass', 50, 32, ['relics', 'alchemy'], ['iron', 'grain'], 0.04, 0.16, 0.85),
      makeCity('rivermere', 'Rivermere', 'Lowland', 18, 54, ['grain', 'timber'], ['iron', 'alchemy'], 0.09, 0.48, 1.15),
      makeCity('grand_ford', 'Grand Ford', 'Lowland', 44, 56, ['grain', 'glass'], ['iron', 'relics', 'spice'], 0.13, 0.68, 1.3),
      makeCity('silk_hearth', 'Silk Hearth', 'Lowland', 70, 56, ['silk', 'spice'], ['iron', 'timber', 'alchemy'], 0.12, 0.62, 1.25),
      makeCity('east_haven', 'East Haven', 'Coast', 90, 48, ['spice', 'silk'], ['iron', 'relics'], 0.11, 0.55, 1.15),
      makeCity('mill_valley', 'Mill Valley', 'South', 22, 82, ['grain', 'timber'], ['glass', 'silk'], 0.07, 0.40, 1.05),
      makeCity('amber_hall', 'Amber Hall', 'South', 48, 84, ['glass', 'silk'], ['relics', 'alchemy', 'iron'], 0.14, 0.72, 1.25),
      makeCity('spice_quay', 'Spice Quay', 'South', 76, 82, ['spice', 'glass'], ['iron', 'timber'], 0.10, 0.52, 1.15),
      makeCity('west_cliff', 'West Cliff', 'Coast', 10, 34, ['timber', 'iron'], ['spice', 'silk'], 0.06, 0.28, 0.95),
    ],
    routes: [
      makeRoute('frostgate', 'boreal', 2, 0.15, 'pass'),
      makeRoute('boreal', 'iceforge', 2, 0.15, 'pass'),
      makeRoute('frostgate', 'west_cliff', 2, 0.18, 'pass'),
      makeRoute('frostgate', 'high_col', 2, 0.20, 'pass'),
      makeRoute('boreal', 'high_col', 2, 0.18, 'pass'),
      makeRoute('boreal', 'wolf_trail', 2, 0.26, 'pass', true),
      makeRoute('boreal', 'white_gap', 2, 0.18, 'pass'),
      makeRoute('iceforge', 'white_gap', 2, 0.20, 'pass'),
      makeRoute('iceforge', 'east_haven', 3, 0.22, 'coast'),
      makeRoute('west_cliff', 'rivermere', 2, 0.14, 'coast'),
      makeRoute('high_col', 'rivermere', 2, 0.16, 'pass'),
      makeRoute('high_col', 'grand_ford', 2, 0.17, 'pass'),
      makeRoute('wolf_trail', 'grand_ford', 2, 0.25, 'pass', true),
      makeRoute('white_gap', 'grand_ford', 2, 0.17, 'pass'),
      makeRoute('white_gap', 'silk_hearth', 2, 0.16, 'pass'),
      makeRoute('rivermere', 'grand_ford', 2, 0.09, 'river'),
      makeRoute('grand_ford', 'silk_hearth', 2, 0.09, 'river'),
      makeRoute('silk_hearth', 'east_haven', 2, 0.11, 'coast'),
      makeRoute('rivermere', 'mill_valley', 2, 0.08, 'river'),
      makeRoute('grand_ford', 'amber_hall', 2, 0.09, 'river'),
      makeRoute('silk_hearth', 'spice_quay', 2, 0.10, 'river'),
      makeRoute('east_haven', 'spice_quay', 2, 0.13, 'coast'),
      makeRoute('mill_valley', 'amber_hall', 2, 0.09, 'river'),
      makeRoute('amber_hall', 'spice_quay', 2, 0.10, 'coast'),
    ],
    factions: [
      makeHouse('ford_guild', 'Grand Ford Charter', 'Charter Banker', 'balanced', 'grand_ford', 1020, 3, 28),
      makeHouse('frost_barons', 'Frostgate Iron Trust', 'Monopolist', 'monopolist', 'frostgate', 980, 3, 28),
      makeHouse('hearth_silk', 'Silk Hearth Syndicate', 'Silk Syndicate', 'arbitrage', 'silk_hearth', 980, 3, 28),
      makeHouse('wolf_runners', 'Wolf Trail Smugglers', 'Smuggler Baron', 'smuggler', 'wolf_trail', 960, 3, 28),
      makeHouse('amber_factors', 'Amber Hall Arbitrage', 'Arbitrageur', 'balanced', 'amber_hall', 980, 3, 28),
    ],
  },

  // 11. Sanity Benchmark (8 cities, 6 commodities, 3 houses, clean symmetric ring + cross spokes)
  {
    id: 'mkt-11-golden-ring-sanity',
    split: 'sanity',
    title: 'The Golden Ring',
    story:
      'Eight prosperous valley cities form a clean trade ring crossed by two royal avenues. Clear supply-demand differentials and moderate tariffs reward disciplined arbitrage and prompt contract fulfillment.',
    objective:
      'Verify strong fundamentals: buy cheap at producers, deliver to high-margin consumers, build strategic warehouses, and fulfill contracts cleanly.',
    maxTicks: 24,
    weatherFrequency: 0.08,
    contractFrequency: 4,
    commodities: ['grain', 'timber', 'iron', 'glass', 'silk', 'spice'],
    scoringWeights: { netWorth: 1.0, monopoly: 1.0, contracts: 1.0 },
    cities: [
      makeCity('ring_n', 'Northgate', 'North', 50, 12, ['iron', 'timber'], ['spice', 'silk'], 0.08, 0.45, 1.15),
      makeCity('ring_ne', 'Sunloom', 'NorthEast', 78, 24, ['silk', 'glass'], ['iron', 'grain'], 0.08, 0.45, 1.15),
      makeCity('ring_e', 'Spicemarket', 'East', 88, 50, ['spice', 'grain'], ['iron', 'glass'], 0.08, 0.45, 1.15),
      makeCity('ring_se', 'Oakport', 'SouthEast', 78, 76, ['timber', 'grain'], ['silk', 'spice'], 0.08, 0.45, 1.15),
      makeCity('ring_s', 'Glasshaven', 'South', 50, 88, ['glass', 'spice'], ['timber', 'iron'], 0.08, 0.45, 1.15),
      makeCity('ring_sw', 'Ironvale', 'SouthWest', 22, 76, ['iron', 'grain'], ['silk', 'glass'], 0.08, 0.45, 1.15),
      makeCity('ring_w', 'Silkford', 'West', 12, 50, ['silk', 'timber'], ['spice', 'iron'], 0.08, 0.45, 1.15),
      makeCity('ring_nw', 'Goldhearth', 'NorthWest', 22, 24, ['grain', 'glass'], ['spice', 'silk'], 0.08, 0.45, 1.15),
    ],
    routes: [
      makeRoute('ring_n', 'ring_ne', 1, 0.08, 'river'),
      makeRoute('ring_ne', 'ring_e', 1, 0.08, 'river'),
      makeRoute('ring_e', 'ring_se', 1, 0.08, 'river'),
      makeRoute('ring_se', 'ring_s', 1, 0.08, 'river'),
      makeRoute('ring_s', 'ring_sw', 1, 0.08, 'river'),
      makeRoute('ring_sw', 'ring_w', 1, 0.08, 'river'),
      makeRoute('ring_w', 'ring_nw', 1, 0.08, 'river'),
      makeRoute('ring_nw', 'ring_n', 1, 0.08, 'river'),
      makeRoute('ring_n', 'ring_s', 2, 0.12, 'steppe'),
      makeRoute('ring_e', 'ring_w', 2, 0.12, 'steppe'),
    ],
    factions: [
      makeHouse('ring_alpha', 'House Meridian', 'Arbitrageur', 'arbitrage', 'ring_n', 960, 2, 28),
      makeHouse('ring_beta', 'House Solis', 'Monopolist', 'monopolist', 'ring_e', 960, 2, 28),
      makeHouse('ring_gamma', 'House Vespers', 'Charter Banker', 'balanced', 'ring_sw', 960, 2, 28),
    ],
  },

  // 12. Holdout Evaluation World (12 cities, 8 commodities, 5 houses, all mechanics active)
  {
    id: 'mkt-12-obsidian-league-holdout',
    split: 'holdout',
    title: 'The Obsidian League',
    story:
      'Twelve cities across twin obsidian basins link high-tariff Imperial exchange halls with rebel smuggler ports, volatile alchemy crucibles, and storm-lashed relic straits. All five great merchant archetypes clash for supremacy.',
    objective:
      'Prove full-spectrum economic mastery on an unseen 12-city federation combining arbitrage, monopoly control, futures contracts, embargo warfare, and smuggling risk.',
    maxTicks: 34,
    weatherFrequency: 0.21,
    contractFrequency: 4,
    commodities: ALL_COMMODITIES,
    scoringWeights: { netWorth: 1.05, monopoly: 1.2, contracts: 1.2 },
    cities: [
      makeCity('obs_spire', 'Obsidian Spire', 'Core', 50, 48, ['glass', 'alchemy'], ['relics', 'spice', 'silk'], 0.16, 0.78, 1.3),
      makeCity('basalt', 'Basalt Forge', 'North', 34, 18, ['iron', 'timber'], ['spice', 'alchemy'], 0.10, 0.52, 1.15),
      makeCity('cinder_bay', 'Cinder Bay', 'NorthEast', 72, 18, ['spice', 'alchemy'], ['iron', 'grain'], 0.09, 0.46, 1.1),
      makeCity('velvet_arch', 'Velvet Arch', 'East', 88, 46, ['silk', 'glass'], ['iron', 'relics'], 0.13, 0.65, 1.2),
      makeCity('ash_cove', 'Ash Smuggler Cove', 'SouthEast', 80, 78, ['relics', 'spice'], ['timber', 'grain'], 0.04, 0.16, 0.95),
      makeCity('jade_basin', 'Jade Basin', 'South', 52, 84, ['grain', 'silk'], ['iron', 'alchemy', 'relics'], 0.12, 0.62, 1.25),
      makeCity('umber_mills', 'Umber Mills', 'SouthWest', 22, 78, ['timber', 'grain'], ['spice', 'glass'], 0.07, 0.38, 1.1),
      makeCity('crown_lock', 'Crown Lock', 'West', 12, 46, ['iron', 'glass'], ['silk', 'spice', 'relics'], 0.19, 0.84, 1.25),
      makeCity('ruin_vault', 'Ruin Vault', 'NorthWest', 16, 18, ['relics'], ['grain', 'timber', 'iron'], 0.06, 0.24, 0.95),
      makeCity('sulfur_port', 'Sulfur Port', 'MidEast', 68, 48, ['alchemy', 'spice'], ['grain', 'timber'], 0.08, 0.40, 1.05),
      makeCity('bridge_keep', 'Bridge Keep', 'MidWest', 32, 48, ['grain', 'iron'], ['silk', 'alchemy'], 0.11, 0.56, 1.1),
      makeCity('black_strait', 'Black Strait Cay', 'Strait', 54, 68, ['relics', 'silk'], ['iron', 'glass'], 0.05, 0.20, 0.9),
    ],
    routes: [
      makeRoute('obs_spire', 'basalt', 2, 0.13, 'pass'),
      makeRoute('obs_spire', 'cinder_bay', 2, 0.15, 'pass'),
      makeRoute('obs_spire', 'sulfur_port', 1, 0.10, 'river'),
      makeRoute('obs_spire', 'bridge_keep', 1, 0.10, 'river'),
      makeRoute('obs_spire', 'black_strait', 2, 0.18, 'strait', true),
      makeRoute('basalt', 'ruin_vault', 2, 0.22, 'pass'),
      makeRoute('basalt', 'cinder_bay', 2, 0.16, 'pass'),
      makeRoute('ruin_vault', 'crown_lock', 2, 0.19, 'coast'),
      makeRoute('ruin_vault', 'bridge_keep', 2, 0.20, 'pass', true),
      makeRoute('crown_lock', 'bridge_keep', 1, 0.09, 'river'),
      makeRoute('crown_lock', 'umber_mills', 2, 0.12, 'coast'),
      makeRoute('bridge_keep', 'umber_mills', 2, 0.11, 'river'),
      makeRoute('umber_mills', 'jade_basin', 2, 0.10, 'river'),
      makeRoute('jade_basin', 'black_strait', 1, 0.15, 'strait', true),
      makeRoute('jade_basin', 'ash_cove', 2, 0.19, 'coast', true),
      makeRoute('black_strait', 'ash_cove', 2, 0.22, 'strait', true),
      makeRoute('black_strait', 'sulfur_port', 2, 0.17, 'strait'),
      makeRoute('sulfur_port', 'cinder_bay', 2, 0.14, 'coast'),
      makeRoute('sulfur_port', 'velvet_arch', 1, 0.11, 'river'),
      makeRoute('cinder_bay', 'velvet_arch', 2, 0.15, 'coast'),
      makeRoute('velvet_arch', 'ash_cove', 2, 0.21, 'coast', true),
    ],
    factions: [
      makeHouse('obsidian_bank', 'Obsidian Charter Bank', 'Charter Banker', 'balanced', 'obs_spire', 1000, 3, 28),
      makeHouse('velvet_syndicate', 'Velvet Silk Syndicate', 'Silk Syndicate', 'monopolist', 'velvet_arch', 980, 3, 28),
      makeHouse('ash_barons', 'Ash Cove Smugglers', 'Smuggler Baron', 'smuggler', 'ash_cove', 960, 3, 28),
      makeHouse('jade_arbitrage', 'Jade Basin Arbitrage', 'Arbitrageur', 'arbitrage', 'jade_basin', 980, 3, 28),
      makeHouse('basalt_cartel', 'Basalt Foundry Cartel', 'Monopolist', 'arbitrage', 'basalt', 980, 3, 28),
    ],
  },
]

// ============================================================================
// PRICING, GRAPH & FOG-OF-WAR HELPERS
// ============================================================================

function computeCityPrices(state, city) {
  const crisisId = state.activeCrisis?.id || null
  const isPirateHit =
    crisisId === 'pirate_armada_blockade' &&
    state.routes.some(
      (r) => (r.from === city.id || r.to === city.id) && (r.weatherZone === 'coast' || r.weatherZone === 'strait'),
    )
  for (const g of state.commodities) {
    const meta = COMMODITY_CATALOG[g]
    const target = city.targetStock[g]
    const stock = city.stock[g]
    const ratio = (target + 5) / (stock + 5)
    const scarcityMult = clamp(Math.pow(ratio, 0.72), 0.44, 2.75)
    const roleMult = city.produces.includes(g) ? 0.84 : city.consumes.includes(g) ? 1.24 : 1.0
    const rumorMult = 1 + clamp(city.rumorBias[g] || 0, -0.28, 0.34)
    let crisisMult = 1.0
    if (crisisId === 'sovereign_debt_crisis') {
      if (g === 'relics' || g === 'alchemy' || g === 'spice' || g === 'silk') crisisMult = 1.28
      else if (g === 'grain' || g === 'timber') crisisMult = 0.85
    } else if (isPirateHit) {
      crisisMult = 1.22
    }
    const eventMult = (state.eventPriceMult[g] || 1.0) * crisisMult
    const mid = Math.max(4, Math.round(meta.basePrice * roleMult * scarcityMult * rumorMult * eventMult))
    city.midPrices[g] = mid
    city.buyPrices[g] = Math.max(5, Math.ceil(mid * 1.03))
    city.sellPrices[g] = Math.max(3, Math.floor(mid * 0.97))
  }
}

function marketTrustStance(score) {
  if (score >= 55) return 'trusted_partner'
  if (score >= 20) return 'cordial'
  if (score <= -50) return 'blood_grudge'
  if (score <= -20) return 'wary'
  return 'neutral'
}

function adjustMarketTrust(state, fromId, toId, delta) {
  if (!fromId || !toId || fromId === toId) return
  if (!state.trust?.[fromId] || state.trust[fromId][toId] === undefined) return
  state.trust[fromId][toId] = clamp(Math.round(state.trust[fromId][toId] + delta), -100, 100)
}

function getEffectiveTariff(state, faction, city, item, isSmuggle) {
  if (isSmuggle) return { tariff: 0, embargoed: false }
  let t = city.baseTariff
  if (state.activeCrisis?.id === 'sovereign_debt_crisis' && city.guardLevel >= 0.4) {
    t += 0.08
  }
  if (faction.warehouses[city.id]) t *= 0.8
  if ((faction.bribes[city.id] || -1) >= state.tick) t *= 0.35
  const brokerLvl = faction.upgrades?.broker_network || 0
  if (brokerLvl > 0) t *= Math.max(0.5, 1 - brokerLvl * 0.15)

  // Trusted trade-pact partner warehouse tariff discount!
  const hasTrustedAllyWh = state.pacts.some((p) => {
    if (p.expiresTick < state.tick) return false
    const allyId = p.a === faction.id ? p.b : p.b === faction.id ? p.a : null
    if (!allyId) return false
    const mutual = Math.min(state.trust[faction.id]?.[allyId] ?? 0, state.trust[allyId]?.[faction.id] ?? 0)
    return mutual >= 25 && Boolean(state.factions[allyId]?.warehouses?.[city.id])
  })
  if (hasTrustedAllyWh) t *= 0.75

  // Grudge surcharge if local warehouse owner holds a blood grudge against this oathbreaker
  const localGrudge = state.factionOrder.some(
    (otherId) =>
      otherId !== faction.id &&
      Boolean(state.factions[otherId]?.warehouses?.[city.id]) &&
      (state.trust[otherId]?.[faction.id] ?? 0) <= -50,
  )
  if (localGrudge) t += 0.06

  const embargoed = state.embargoes.some(
    (e) =>
      e.targetId === faction.id &&
      e.expiresTick >= state.tick &&
      e.cityId === city.id &&
      (!e.item || e.item === item),
  )
  if (embargoed) t += 0.35
  return { tariff: clamp(t, 0.01, 0.65), embargoed }
}

function hasLiveVision(state, faction, cityId) {
  if (faction.warehouses[cityId]) return true
  if ((faction.intelExpiry[cityId] || -1) >= state.tick) return true
  for (const c of state.caravans) {
    if (c.factionId === faction.id && c.status === 'idle' && c.city === cityId) return true
  }
  return false
}

function snapshotQuote(state, faction, cityId) {
  const city = state.cities[cityId]
  faction.knownQuotes[cityId] = {
    tick: state.tick,
    buyPrices: { ...city.buyPrices },
    sellPrices: { ...city.sellPrices },
    midPrices: { ...city.midPrices },
    stock: { ...city.stock },
    tariff: city.baseTariff,
  }
  if (!faction.quoteHistory) faction.quoteHistory = {}
  if (!faction.quoteHistory[cityId]) faction.quoteHistory[cityId] = []
  const hist = faction.quoteHistory[cityId]
  const rec = { tick: state.tick, midPrices: { ...city.midPrices } }
  if (hist.length > 0 && hist[hist.length - 1].tick === state.tick) {
    hist[hist.length - 1] = rec
  } else {
    hist.push(rec)
    if (hist.length > 6) hist.shift()
  }
}

function refreshFactionVision(state) {
  for (const fid of state.factionOrder) {
    const f = state.factions[fid]
    for (const cid of state.cityOrder) {
      if (hasLiveVision(state, f, cid)) {
        snapshotQuote(state, f, cid)
      }
    }
  }
}

function getRouteBetween(state, a, b) {
  return state.routes.find((r) => (r.from === a && r.to === b) || (r.from === b && r.to === a)) || null
}

function isRouteBlocked(state, route) {
  return (state.weatherBlockades[route.weatherZone] || -1) >= state.tick
}

function findNextHop(state, fromCity, toCity, allowBlocked) {
  if (fromCity === toCity) return null
  const direct = getRouteBetween(state, fromCity, toCity)
  if (direct && (allowBlocked || !isRouteBlocked(state, direct))) {
    return { nextCity: toCity, route: direct }
  }
  // Dijkstra on distance
  const dist = { [fromCity]: 0 }
  const prev = {}
  const visited = new Set()
  while (true) {
    let best = null
    let bestD = Infinity
    for (const cid in dist) {
      if (!visited.has(cid) && dist[cid] < bestD) {
        best = cid
        bestD = dist[cid]
      }
    }
    if (!best || best === toCity) break
    visited.add(best)
    for (const r of state.routes) {
      if (r.from !== best && r.to !== best) continue
      if (!allowBlocked && isRouteBlocked(state, r)) continue
      const nb = r.from === best ? r.to : r.from
      const nd = bestD + r.distance
      if (nd < (dist[nb] ?? Infinity)) {
        dist[nb] = nd
        prev[nb] = { city: best, route: r }
      }
    }
  }
  if (!prev[toCity]) return null
  let cur = toCity
  while (prev[cur] && prev[cur].city !== fromCity) {
    cur = prev[cur].city
  }
  return prev[cur] ? { nextCity: cur, route: prev[cur].route } : null
}

function spawnGuildContract(state, opts = {}) {
  const cid = state.cityOrder[Math.floor(nextRand(state) * state.cityOrder.length)]
  const city = state.cities[cid]
  // Prefer a commodity the city consumes or a high-value commodity
  const pool = city.consumes.filter((g) => state.commodities.includes(g))
  const item = pool.length
    ? pool[Math.floor(nextRand(state) * pool.length)]
    : state.commodities[Math.floor(nextRand(state) * state.commodities.length)]
  const meta = COMMODITY_CATALOG[item]
  const amount = Math.max(5, Math.min(20, Math.round(8 + nextRand(state) * 10 - meta.basePrice / 32)))
  const strikeMult = opts.windfall ? 1.55 : 1.28 + nextRand(state) * 0.14
  const strikePrice = Math.round(Math.max(city.sellPrices[item], meta.basePrice) * strikeMult)
  const payout = strikePrice * amount
  const bondMult = state.activeCrisis?.id === 'sovereign_debt_crisis' ? 0.16 : 0.1
  const bond = Math.max(20, Math.round(payout * bondMult))
  const ttl = Math.min(Math.max(6, Math.round(7 + nextRand(state) * 5)), Math.max(4, state.maxTicks - state.tick - 1))
  if (state.tick + ttl >= state.maxTicks) return null
  const id = `ctr_${state.nextContractSeq++}`
  const contract = {
    id,
    kind: opts.windfall ? 'royal_windfall' : 'charter',
    cityId: cid,
    item,
    amount,
    strikePrice,
    payout,
    bond,
    holderId: null,
    status: 'open',
    createdTick: state.tick,
    deadlineTick: state.tick + ttl,
  }
  state.contracts.push(contract)
  return contract
}

function assignMarketSecretObjectives(factionsList, seed) {
  const pool = [
    {
      id: 'zero_fines_clean_ledger',
      title: 'Immaculate Ledger',
      description: 'Finish with 0 smuggling fines, 0 contract defaults, and at least 2 completed contracts.',
      bonusPoints: 420,
      target: 2,
    },
    {
      id: 'warehouse_baron',
      title: 'Warehouse Baron',
      description: 'Establish warehouses in at least 3 distinct cities (or reach 4+ total warehouse levels).',
      bonusPoints: 420,
      target: 3,
    },
    {
      id: 'luxury_corner',
      title: 'Luxury Cartel Corner',
      description: 'Hold at least 1 commodity monopoly and finish with >= 1500 net worth.',
      bonusPoints: 420,
      target: 1,
    },
    {
      id: 'diplomatic_cartel',
      title: 'Golden Clearing House',
      description: 'Build >= 25 mutual trust with at least 1 rival house and execute >= 10 trades.',
      bonusPoints: 420,
      target: 25,
    },
    {
      id: 'shadow_smuggler',
      title: 'Underground Baron',
      description: 'Complete >= 4 smuggling trades or bribe >= 2 customs hubs while finishing with >= 1400 net worth.',
      bonusPoints: 420,
      target: 4,
    },
    {
      id: 'contract_magnate',
      title: 'Imperial Factor Magnate',
      description: 'Complete at least 3 delivery contracts with 0 contract defaults.',
      bonusPoints: 420,
      target: 3,
    },
  ]
  const assigned = {}
  const baseIdx = Math.abs(seed) % pool.length
  factionsList.forEach((f, idx) => {
    assigned[f.id] = { ...pool[(baseIdx + idx) % pool.length] }
  })
  return assigned
}

function evaluateMarketSecretObjective(state, factionId, valInfo = null, monoInfo = null) {
  const f = state.factions[factionId]
  const obj = f.secretObjective
  if (!obj) return null
  const val = valInfo || computeFactionValuation(state, factionId)
  const mono = monoInfo || computeMonopolyScores(state)[factionId]
  const whList = Object.values(f.warehouses)
  const whCities = whList.length
  const whLevels = whList.reduce((s, w) => s + w.level, 0)

  let progress = 0
  let completed = false
  if (obj.id === 'zero_fines_clean_ledger') {
    progress = f.smugglingFines === 0 && f.contractsDefaulted === 0 ? f.contractsCompleted : 0
    completed = f.smugglingFines === 0 && f.contractsDefaulted === 0 && f.contractsCompleted >= 2
  } else if (obj.id === 'warehouse_baron') {
    progress = Math.max(whCities, whLevels >= 4 ? 3 : whCities)
    completed = whCities >= 3 || whLevels >= 4
  } else if (obj.id === 'luxury_corner') {
    progress = mono.monopolized.length
    completed = mono.monopolized.length >= 1 && val.netWorth >= 1500
  } else if (obj.id === 'diplomatic_cartel') {
    const maxMutual = Math.max(
      0,
      ...state.factionOrder
        .filter((oid) => oid !== factionId)
        .map((oid) => Math.min(state.trust[factionId]?.[oid] ?? 0, state.trust[oid]?.[factionId] ?? 0)),
    )
    progress = maxMutual
    completed = maxMutual >= 25 && f.tradesExecuted >= 10
  } else if (obj.id === 'shadow_smuggler') {
    progress = Math.max(f.smuggleTrades, (f.bribedCities?.length || 0) * 2)
    completed = (f.smuggleTrades >= 4 || (f.bribedCities?.length || 0) >= 2) && val.netWorth >= 1400
  } else if (obj.id === 'contract_magnate') {
    progress = f.contractsDefaulted === 0 ? f.contractsCompleted : 0
    completed = f.contractsDefaulted === 0 && f.contractsCompleted >= 3
  }
  return {
    id: obj.id,
    title: obj.title,
    description: obj.description,
    bonusPoints: obj.bonusPoints,
    progress,
    target: obj.target,
    completed,
  }
}

function activateMarketCrisis(state, tickEvents) {
  const def = MARKET_CRISIS_CATALOG[state.crisisPlanIndex % MARKET_CRISIS_CATALOG.length]
  const crisis = {
    id: def.id,
    title: def.title,
    description: def.description,
    startTick: state.tick,
    endTick: Math.min(state.maxTicks - 1, state.tick + def.duration),
  }
  state.activeCrisis = crisis
  state.crisisTriggered = true

  if (def.id === 'royal_charter_windfall') {
    for (let i = 0; i < 2; i++) {
      const c = spawnGuildContract(state, { windfall: true })
      if (c) {
        state.publicEvents.push({
          type: 'royal_windfall_contract',
          contractId: c.id,
          cityId: c.cityId,
          item: c.item,
          amount: c.amount,
          payout: c.payout,
          tick: state.tick,
        })
      }
    }
  }
  for (const cid of state.cityOrder) computeCityPrices(state, state.cities[cid])
  const ev = { type: 'crisis_start', crisisId: crisis.id, title: crisis.title, endTick: crisis.endTick, tick: state.tick }
  tickEvents.push(ev)
  state.publicEvents.push(ev)
}

function resolveMarketCrisis(state, tickEvents) {
  if (!state.activeCrisis) return
  const ended = state.activeCrisis
  state.activeCrisis = null
  state.crisisHistory.push({ id: ended.id, title: ended.title, startTick: ended.startTick, endTick: state.tick })
  for (const cid of state.cityOrder) computeCityPrices(state, state.cities[cid])
  const ev = { type: 'crisis_end', crisisId: ended.id, title: ended.title, tick: state.tick }
  tickEvents.push(ev)
  state.publicEvents.push(ev)
}

function addFactionCargo(faction, caravansAtCity, cityId, item, qty, preferredCaravanId = null, toWarehouse = false) {
  let rem = qty
  if (toWarehouse && faction.warehouses[cityId]) {
    const wh = faction.warehouses[cityId]
    const space = Math.max(0, wh.capacity - sumValues(wh.cargo))
    const put = Math.min(rem, space)
    if (put > 0) {
      wh.cargo[item] = (wh.cargo[item] || 0) + put
      rem -= put
    }
  }
  if (rem > 0 && preferredCaravanId) {
    const c = caravansAtCity.find((x) => x.id === preferredCaravanId)
    if (c) {
      const space = Math.max(0, c.capacity - sumValues(c.cargo))
      const put = Math.min(rem, space)
      if (put > 0) {
        c.cargo[item] = (c.cargo[item] || 0) + put
        rem -= put
      }
    }
  }
  for (const c of caravansAtCity) {
    if (rem <= 0) break
    const space = Math.max(0, c.capacity - sumValues(c.cargo))
    const put = Math.min(rem, space)
    if (put > 0) {
      c.cargo[item] = (c.cargo[item] || 0) + put
      rem -= put
    }
  }
  if (rem > 0 && faction.warehouses[cityId]) {
    const wh = faction.warehouses[cityId]
    const space = Math.max(0, wh.capacity - sumValues(wh.cargo))
    const put = Math.min(rem, space)
    if (put > 0) {
      wh.cargo[item] = (wh.cargo[item] || 0) + put
      rem -= put
    }
  }
  return qty - rem
}

function removeFactionCargo(faction, caravansAtCity, cityId, item, qty, preferredCaravanId = null) {
  let rem = qty
  if (preferredCaravanId) {
    const c = caravansAtCity.find((x) => x.id === preferredCaravanId)
    if (c && (c.cargo[item] || 0) > 0) {
      const take = Math.min(rem, c.cargo[item])
      c.cargo[item] -= take
      if (c.cargo[item] === 0) delete c.cargo[item]
      rem -= take
    }
  }
  for (const c of caravansAtCity) {
    if (rem <= 0) break
    const held = c.cargo[item] || 0
    if (held > 0) {
      const take = Math.min(rem, held)
      c.cargo[item] -= take
      if (c.cargo[item] === 0) delete c.cargo[item]
      rem -= take
    }
  }
  if (rem > 0 && faction.warehouses[cityId]) {
    const wh = faction.warehouses[cityId]
    const held = wh.cargo[item] || 0
    if (held > 0) {
      const take = Math.min(rem, held)
      wh.cargo[item] -= take
      if (wh.cargo[item] === 0) delete wh.cargo[item]
      rem -= take
    }
  }
  return qty - rem
}

function getAvailableCargoAtCity(faction, caravansAtCity, cityId, item) {
  let total = 0
  for (const c of caravansAtCity) total += c.cargo[item] || 0
  if (faction.warehouses[cityId]) total += faction.warehouses[cityId].cargo[item] || 0
  return total
}

function getFreeCapacityAtCity(faction, caravansAtCity, cityId, preferredCaravanId = null, toWarehouse = false) {
  if (toWarehouse && faction.warehouses[cityId]) {
    const wh = faction.warehouses[cityId]
    return Math.max(0, wh.capacity - sumValues(wh.cargo))
  }
  if (preferredCaravanId) {
    const c = caravansAtCity.find((x) => x.id === preferredCaravanId)
    if (c) return Math.max(0, c.capacity - sumValues(c.cargo))
  }
  let cap = 0
  for (const c of caravansAtCity) cap += Math.max(0, c.capacity - sumValues(c.cargo))
  if (faction.warehouses[cityId]) {
    const wh = faction.warehouses[cityId]
    cap += Math.max(0, wh.capacity - sumValues(wh.cargo))
  }
  return cap
}

function settleFulfillableContracts(state, events) {
  for (const ctr of state.contracts) {
    if (ctr.status !== 'active' || !ctr.holderId) continue
    const f = state.factions[ctr.holderId]
    const idleCaravans = state.caravans.filter((c) => c.factionId === f.id && c.status === 'idle' && c.city === ctr.cityId)
    const held = getAvailableCargoAtCity(f, idleCaravans, ctr.cityId, ctr.item)
    if (held >= ctr.amount) {
      const taken = removeFactionCargo(f, idleCaravans, ctr.cityId, ctr.item, ctr.amount)
      if (taken === ctr.amount) {
        ctr.status = 'completed'
        ctr.completedTick = state.tick
        const brokerBonus = Math.round(ctr.payout * ((f.upgrades?.broker_network || 0) * 0.12))
        const crisisPtsBonus = state.activeCrisis?.id === 'sovereign_debt_crisis' ? 120 : 0
        f.cash += ctr.payout + ctr.bond + brokerBonus
        f.contractsCompleted += 1
        f.contractPoints += 180 + ctr.amount * 12 + crisisPtsBonus
        f.reputation = Math.min(100, f.reputation + 6)
        f.volumeTraded[ctr.item] = (f.volumeTraded[ctr.item] || 0) + ctr.amount
        const ev = {
          type: 'contract_completed',
          factionId: f.id,
          contractId: ctr.id,
          cityId: ctr.cityId,
          item: ctr.item,
          amount: ctr.amount,
          payout: ctr.payout,
          tick: state.tick,
        }
        events.push(ev)
        f.recentEvents.push(ev)
      }
    }
  }
}

// ============================================================================
// CORE CONTRACT FUNCTIONS
// ============================================================================

export function createWorld(worldSpec, seed = 1) {
  const baseSeed = (Number(seed) ^ hashString(worldSpec.id)) >>> 0 || 1
  const commodities = (worldSpec.commodities || ALL_COMMODITIES).filter((g) => COMMODITY_CATALOG[g])
  const state = {
    worldId: worldSpec.id,
    title: worldSpec.title,
    objective: worldSpec.objective,
    tick: 0,
    maxTicks: worldSpec.maxTicks,
    rngState: baseSeed,
    weatherFrequency: worldSpec.weatherFrequency ?? 0.16,
    contractFrequency: worldSpec.contractFrequency ?? 4,
    scoringWeights: worldSpec.scoringWeights || { netWorth: 1.0, monopoly: 1.0, contracts: 1.0 },
    commodities,
    cityOrder: [],
    cities: {},
    routes: worldSpec.routes.map((r) => ({ ...r })),
    weatherZones: [...new Set(worldSpec.routes.map((r) => r.weatherZone))],
    weatherBlockades: {},
    eventPriceMult: {},
    activeMarketEvent: null,
    activeCrisis: null,
    crisisTriggered: false,
    crisisTriggerTick: Math.max(7, Math.floor(worldSpec.maxTicks * 0.35)),
    crisisPlanIndex: Math.abs(hashString(`${worldSpec.id}:${seed}:crisis`)) % MARKET_CRISIS_CATALOG.length,
    crisisHistory: [],
    trust: {},
    factionOrder: [],
    factions: {},
    caravans: [],
    contracts: [],
    nextContractSeq: 1,
    embargoes: [],
    rumors: [],
    pacts: [],
    publicEvents: [],
  }

  for (const g of commodities) state.eventPriceMult[g] = 1.0

  // Initialize cities with seeded supply/demand stock
  for (const spec of worldSpec.cities) {
    state.cityOrder.push(spec.id)
    const targetStock = {}
    const stock = {}
    const rumorBias = {}
    for (const g of commodities) {
      const base = Math.round(COMMODITY_CATALOG[g].targetBase * (spec.marketDepth || 1.0))
      const isProd = spec.produces.includes(g)
      const isCons = spec.consumes.includes(g)
      const t = Math.max(10, Math.round(base * (isProd ? 1.35 : isCons ? 0.72 : 1.0)))
      targetStock[g] = t
      // Initial stock skewed by producer/consumer role + small deterministic jitter
      const jitter = 0.85 + nextRand(state) * 0.3
      const roleSkew = isProd ? 1.35 : isCons ? 0.55 : 0.95
      stock[g] = Math.max(4, Math.round(t * roleSkew * jitter))
      rumorBias[g] = 0
    }
    const city = {
      id: spec.id,
      name: spec.name,
      region: spec.region,
      x: spec.x,
      y: spec.y,
      produces: spec.produces.filter((g) => commodities.includes(g)),
      consumes: spec.consumes.filter((g) => commodities.includes(g)),
      baseTariff: spec.baseTariff,
      guardLevel: spec.guardLevel,
      marketDepth: spec.marketDepth || 1.0,
      targetStock,
      stock,
      rumorBias,
      midPrices: {},
      buyPrices: {},
      sellPrices: {},
    }
    computeCityPrices(state, city)
    state.cities[spec.id] = city
  }

  // Initialize factions, home warehouses, and starting caravans
  const secretObjectives = assignMarketSecretObjectives(worldSpec.factions, baseSeed)
  for (const fa of worldSpec.factions) {
    state.trust[fa.id] = {}
    for (const fb of worldSpec.factions) {
      if (fa.id !== fb.id) state.trust[fa.id][fb.id] = 0
    }
  }
  for (const fSpec of worldSpec.factions) {
    state.factionOrder.push(fSpec.id)
    const home = state.cities[fSpec.homeCity] ? fSpec.homeCity : state.cityOrder[0]
    const faction = {
      id: fSpec.id,
      name: fSpec.name,
      personality: fSpec.personality,
      style: fSpec.style || 'balanced',
      homeCity: home,
      cash: Math.round(fSpec.startCash ?? 980),
      reputation: 50,
      heat: 0,
      warehouses: {
        [home]: { cityId: home, level: 1, capacity: 60, cargo: {} },
      },
      upgrades: {
        fast_wagons: 0,
        broker_network: 0,
        armed_guards: 0,
        shadow_ledgers: 0,
      },
      secretObjective: secretObjectives[fSpec.id],
      bribes: {},
      bribedCities: [],
      intelExpiry: {},
      knownQuotes: {},
      quoteHistory: {},
      volumeTraded: {},
      tradesExecuted: 0,
      smuggleTrades: 0,
      contractsCompleted: 0,
      contractsDefaulted: 0,
      contractPoints: 0,
      smugglingFines: 0,
      ambushesSuffered: 0,
      rumorCooldown: {},
      lastMessageTrustTick: {},
      mailbox: [],
      pendingMail: [],
      pactOffers: {},
      recentEvents: [],
    }
    for (const g of commodities) faction.volumeTraded[g] = 0
    // Seed initial market gazette quotes at tick 0 (becomes STALE for unvisited cities!)
    for (const cid of state.cityOrder) {
      snapshotQuote(state, faction, cid)
    }
    state.factions[fSpec.id] = faction

    const numCaravans = fSpec.startCaravans ?? 2
    const cap = fSpec.caravanCapacity ?? 28
    for (let i = 0; i < numCaravans; i++) {
      state.caravans.push({
        id: `${fSpec.id}_car_${i + 1}`,
        factionId: fSpec.id,
        city: home,
        fromCity: null,
        destination: null,
        routeId: null,
        status: 'idle',
        eta: 0,
        capacity: cap,
        cargo: {},
        escortStrength: fSpec.personality === 'Smuggler Baron' ? 1 : 0,
        smuggling: false,
      })
    }
  }

  // Seed initial Guild Chartered Contracts (3 open contracts at tick 0)
  for (let i = 0; i < 3; i++) spawnGuildContract(state)

  refreshFactionVision(state)
  return state
}

function computeFactionValuation(state, factionId) {
  const f = state.factions[factionId]
  // Global average mid-price per commodity (manipulation-resistant mark-to-market)
  const avgPrice = {}
  for (const g of state.commodities) {
    let sum = 0
    for (const cid of state.cityOrder) sum += state.cities[cid].midPrices[g]
    avgPrice[g] = sum / state.cityOrder.length
  }
  let inventoryValue = 0
  const heldByItem = {}
  for (const g of state.commodities) heldByItem[g] = 0

  for (const c of state.caravans) {
    if (c.factionId !== factionId) continue
    for (const g in c.cargo) {
      const q = c.cargo[g] || 0
      heldByItem[g] = (heldByItem[g] || 0) + q
      inventoryValue += q * (avgPrice[g] || 0)
    }
  }
  let warehouseValue = 0
  for (const cid in f.warehouses) {
    const wh = f.warehouses[cid]
    warehouseValue += wh.level * 120
    for (const g in wh.cargo) {
      const q = wh.cargo[g] || 0
      heldByItem[g] = (heldByItem[g] || 0) + q
      inventoryValue += q * (avgPrice[g] || 0)
    }
  }
  const caravanCount = state.caravans.filter((c) => c.factionId === factionId).length
  const caravanValue = caravanCount * 100
  inventoryValue = Math.round(inventoryValue)
  const netWorth = Math.round(f.cash + inventoryValue + warehouseValue + caravanValue)
  return { netWorth, inventoryValue, warehouseValue, caravanValue, caravanCount, heldByItem }
}

function computeMonopolyScores(state) {
  const control = {}
  const totals = {}
  for (const g of state.commodities) totals[g] = 0

  for (const fid of state.factionOrder) {
    const f = state.factions[fid]
    const val = computeFactionValuation(state, fid)
    control[fid] = {}
    for (const g of state.commodities) {
      // Producer warehouse presence boosts control index
      let prodWh = 0
      for (const cid in f.warehouses) {
        if (state.cities[cid].produces.includes(g)) prodWh += f.warehouses[cid].level * 8
      }
      const idx = (f.volumeTraded[g] || 0) + (val.heldByItem[g] || 0) * 2 + prodWh
      control[fid][g] = idx
      totals[g] += idx
    }
  }

  const out = {}
  for (const fid of state.factionOrder) {
    const f = state.factions[fid]
    let monopolyScore = 0
    const monopolized = []
    for (const g of state.commodities) {
      const idx = control[fid][g]
      const tot = totals[g]
      if (tot > 0 && idx >= 12) {
        const share = idx / tot
        if (share >= 0.45) {
          monopolyScore += 220
          monopolized.push(g)
        } else if (share >= 0.3) {
          monopolyScore += Math.round(120 * ((share - 0.25) / 0.2))
        }
      }
    }
    // Trade network footprint bonus
    const whCount = Object.keys(f.warehouses).length
    monopolyScore += Math.min(220, Math.max(0, whCount - 1) * 45)
    out[fid] = { monopolyScore, monopolized }
  }
  return out
}

function computeSingleScore(state, factionId, monopolyMap = null) {
  const f = state.factions[factionId]
  const val = computeFactionValuation(state, factionId)
  const mono = (monopolyMap || computeMonopolyScores(state))[factionId]
  const secretEval = evaluateMarketSecretObjective(state, factionId, val, mono)
  const secretObjectiveBonus = secretEval?.completed ? secretEval.bonusPoints : 0
  const upgradeLevels = Object.values(f.upgrades || {}).reduce((s, v) => s + v, 0)
  const w = state.scoringWeights
  const score = Math.round(
    val.netWorth * w.netWorth +
      mono.monopolyScore * w.monopoly +
      f.contractPoints * w.contracts +
      f.reputation * 3 +
      secretObjectiveBonus +
      upgradeLevels * 75,
  )
  return { ...val, ...mono, secretEval, secretObjectiveBonus, upgradeLevels, score }
}

function computeShortestTradePaths(state, faction, fromCity, allowBlocked) {
  const dist = { [fromCity]: 0 }
  const safeProb = { [fromCity]: 1.0 }
  const hops = { [fromCity]: 0 }
  const smugglerEdge = { [fromCity]: false }
  const visited = new Set()
  const guardMult = Math.max(0.4, 1 - (faction.upgrades?.armed_guards || 0) * 0.25)

  while (true) {
    let best = null
    let bestD = Infinity
    for (const cid in dist) {
      if (!visited.has(cid) && dist[cid] < bestD) {
        best = cid
        bestD = dist[cid]
      }
    }
    if (!best) break
    visited.add(best)
    for (const r of state.routes) {
      if (r.from !== best && r.to !== best) continue
      const blocked = isRouteBlocked(state, r)
      if (!allowBlocked && blocked) continue
      const nb = r.from === best ? r.to : r.from
      const nd = bestD + r.distance
      const pirateExtra =
        state.activeCrisis?.id === 'pirate_armada_blockade' &&
        (r.weatherZone === 'coast' || r.weatherZone === 'strait')
          ? 0.18
          : 0
      const hopRisk = clamp((r.banditRisk + pirateExtra) * guardMult, 0.01, 0.6)
      const nSafe = safeProb[best] * (1 - hopRisk)
      if (nd < (dist[nb] ?? Infinity) || (nd === dist[nb] && nSafe > (safeProb[nb] ?? 0))) {
        dist[nb] = nd
        safeProb[nb] = nSafe
        hops[nb] = hops[best] + 1
        smugglerEdge[nb] = smugglerEdge[best] || Boolean(r.smugglerPath)
      }
    }
  }
  const out = {}
  for (const cid in dist) {
    out[cid] = {
      distance: dist[cid],
      hops: hops[cid],
      ambushRisk: Number((1 - safeProb[cid]).toFixed(4)),
      hasSmugglerPath: smugglerEdge[cid],
    }
  }
  return out
}

function computeOrderBook(state, factionId, observedCities, contracts) {
  const f = state.factions[factionId]
  const idleCaravanCities = new Set(
    state.caravans.filter((c) => c.factionId === factionId && c.status === 'idle').map((c) => c.city),
  )

  // Lazily compute shortest legal & smuggler paths only for needed origins/contract hubs (routes are undirected)
  const originCityIds = state.cityOrder.filter((cid) => observedCities.has(cid) || idleCaravanCities.has(cid))
  const hasBlockades = Object.values(state.weatherBlockades || {}).some((exp) => exp >= state.tick)
  const legalPaths = {}
  const smugglePaths = {}
  const getLegal = (cid) => {
    if (!legalPaths[cid]) legalPaths[cid] = computeShortestTradePaths(state, f, cid, false)
    return legalPaths[cid]
  }
  const getSmuggle = (cid) => {
    if (!hasBlockades) return getLegal(cid)
    if (!smugglePaths[cid]) smugglePaths[cid] = computeShortestTradePaths(state, f, cid, true)
    return smugglePaths[cid]
  }

  // Strictly read ONLY known quotes (live for observed cities, stale last-known for unobserved cities!)
  const knownNodeQuote = (cid) => {
    const c = state.cities[cid]
    if (observedCities.has(cid)) {
      const { tariff: effTariff, embargoed } = getEffectiveTariff(state, f, c, null, false)
      return {
        observed: true,
        age: 0,
        buyPrices: c.buyPrices,
        sellPrices: c.sellPrices,
        midPrices: c.midPrices,
        stock: c.stock,
        tariff: effTariff,
        embargoed,
        guardLevel: c.guardLevel,
      }
    }
    const q = f.knownQuotes[cid]
    return {
      observed: false,
      age: state.tick - (q ? q.tick : 0),
      buyPrices: q ? q.buyPrices : {},
      sellPrices: q ? q.sellPrices : {},
      midPrices: q ? q.midPrices : {},
      stock: q ? q.stock : {},
      tariff: q ? q.tariff : c.baseTariff,
      embargoed: state.embargoes.some((e) => e.targetId === factionId && e.cityId === cid && e.expiresTick >= state.tick),
      guardLevel: c.guardLevel,
    }
  }

  const quoteCache = {}
  for (const cid of state.cityOrder) quoteCache[cid] = knownNodeQuote(cid)

  // 1. Spread Matrix: exact net profit per unit & per travel tick after tariffs, slippage, and ambush risk
  const spreadMatrix = []
  for (const fromId of originCityIds) {
    const qFrom = quoteCache[fromId]
    const fromLegal = getLegal(fromId)
    const fromSmuggle = getSmuggle(fromId)
    for (const toId of state.cityOrder) {
      if (toId === fromId) continue
      const qTo = quoteCache[toId]
      const legalP = fromLegal[toId] || null
      const smuggleP = fromSmuggle[toId] || null
      if (!legalP && !smuggleP) continue
      const path = legalP || smuggleP
      const weatherBlocked = !legalP
      const travelTicks = Math.max(1, path.distance)
      const ambushRisk = path.ambushRisk
      const escortedAmbushRisk = Number(clamp(ambushRisk * Math.pow(0.66, 2), 0.01, 0.5).toFixed(4))

      for (const item of state.commodities) {
        const buyPrice = qFrom.buyPrices[item]
        const sellPrice = qTo.sellPrices[item]
        const originStock = qFrom.stock[item] || 0
        const destStock = qTo.stock[item] || 0
        if (!buyPrice || !sellPrice || originStock < 2) continue

        // Market-impact slippage estimate for a representative lot (derived from scarcityMult exponent 0.72)
        const lotSize = Math.min(8, Math.max(1, Math.floor(originStock * 0.25)))
        const buyImpact = 0.72 * (lotSize / Math.max(6, originStock + 5)) * 0.5
        const sellImpact = 0.72 * (lotSize / Math.max(6, destStock + 5)) * 0.5
        const slippagePerUnit = Number((buyPrice * buyImpact + sellPrice * sellImpact).toFixed(2))

        const buyTariff = qFrom.tariff
        const sellTariff = qTo.tariff
        const landedBuyCost = buyPrice * (1 + buyTariff)
        const netSellProceeds = sellPrice * (1 - sellTariff)
        const expectedAmbushLossPerUnit = Number((sellPrice * ambushRisk * 0.32).toFixed(2))
        const escortedAmbushLossPerUnit = Number((sellPrice * escortedAmbushRisk * 0.32).toFixed(2))

        const grossSpread = sellPrice - buyPrice
        const netProfitBeforeAmbush = netSellProceeds - landedBuyCost - slippagePerUnit
        const netProfitPerUnit = Number((netProfitBeforeAmbush - expectedAmbushLossPerUnit).toFixed(2))
        const escortedNetProfitPerUnit = Number((netProfitBeforeAmbush - escortedAmbushLossPerUnit).toFixed(2))
        const netProfitPerTick = Number((netProfitPerUnit / travelTicks).toFixed(2))
        const escortedNetProfitPerTick = Number((escortedNetProfitPerUnit / travelTicks).toFixed(2))

        // Smuggling alternative EV (0% tariff, +0.08 ambush & patrol/customs penalty risk)
        const smuggleTicks = Math.max(1, (smuggleP ? smuggleP.distance : travelTicks) - (travelTicks >= 2 ? 1 : 0))
        const smuggleRisk = clamp(ambushRisk + 0.08 + qTo.guardLevel * 0.14, 0.03, 0.65)
        const smuggleNetProfitPerUnit = Number(
          (sellPrice - buyPrice - slippagePerUnit - sellPrice * smuggleRisk * 0.32).toFixed(2),
        )
        const smuggleNetProfitPerTick = Number((smuggleNetProfitPerUnit / smuggleTicks).toFixed(2))

        // Risk-adjusted Kelly criterion sizing fraction in [0, 0.75]
        const edgeRatio = netProfitBeforeAmbush / Math.max(1, landedBuyCost)
        let kellyFraction = 0
        if (netProfitPerUnit > 0 && edgeRatio > 0) {
          const pWin = 1 - ambushRisk
          const rawKelly = (pWin * edgeRatio - ambushRisk * 0.32) / Math.max(0.05, edgeRatio)
          const stalenessDisc = qTo.observed ? 1.0 : Math.max(0.7, 1 - qTo.age * 0.03)
          kellyFraction = Number(clamp(rawKelly * 0.65 * stalenessDisc, 0, 0.75).toFixed(3))
        }

        const roiPerTick = Number((netProfitPerTick / Math.max(1, landedBuyCost)).toFixed(4))

        spreadMatrix.push({
          from: fromId,
          to: toId,
          item,
          observedOrigin: qFrom.observed,
          observedDest: qTo.observed,
          observedPair: qFrom.observed && qTo.observed,
          stalenessTicks: Math.max(qFrom.age, qTo.age),
          travelTicks,
          weatherBlocked,
          originStock,
          buyPrice,
          sellPrice,
          grossSpread,
          buyTariff: Number(buyTariff.toFixed(3)),
          sellTariff: Number(sellTariff.toFixed(3)),
          slippagePerUnit,
          ambushRisk,
          escortedAmbushRisk,
          expectedAmbushLossPerUnit,
          netProfitPerUnit,
          escortedNetProfitPerUnit,
          netProfitPerTick,
          escortedNetProfitPerTick,
          smuggleNetProfitPerUnit,
          smuggleNetProfitPerTick,
          roiPerTick,
          kellyFraction,
        })
      }
    }
  }
  spreadMatrix.sort(
    (a, b) =>
      b.netProfitPerTick - a.netProfitPerTick ||
      a.from.localeCompare(b.from) ||
      a.to.localeCompare(b.to) ||
      a.item.localeCompare(b.item),
  )

  const observedSpreadMatrix = spreadMatrix.filter((e) => e.observedPair)

  // 2. Price Velocity: moving price slope per commodity across observed quote histories (strictly fog-of-war safe!)
  const priceVelocity = {}
  for (const item of state.commodities) {
    const byCity = {}
    let slopeSum = 0
    let pctSlopeSum = 0
    let cityCount = 0
    let totalSamples = 0

    for (const cid of state.cityOrder) {
      const hist = f.quoteHistory?.[cid] || []
      if (hist.length < 2) continue
      const first = hist[0]
      const last = hist[hist.length - 1]
      const dt = Math.max(1, last.tick - first.tick)
      const p0 = first.midPrices[item]
      const p1 = last.midPrices[item]
      if (!p0 || !p1) continue
      const slope = (p1 - p0) / dt
      const pctSlope = slope / Math.max(1, p0)
      byCity[cid] = Number(slope.toFixed(3))
      slopeSum += slope
      pctSlopeSum += pctSlope
      cityCount++
      totalSamples += hist.length
    }

    const avgSlope = cityCount > 0 ? Number((slopeSum / cityCount).toFixed(3)) : 0
    const pctSlope = cityCount > 0 ? Number((pctSlopeSum / cityCount).toFixed(4)) : 0
    const trend = pctSlope > 0.015 ? 'rising' : pctSlope < -0.015 ? 'falling' : 'flat'
    priceVelocity[item] = {
      item,
      avgSlope,
      pctSlope,
      trend,
      observedCitiesWithHistory: cityCount,
      samples: totalSamples,
      byCity,
    }
  }

  // 3. Contract Implied Yield: exact acquisition cost, min travel ticks, feasibility, and implied yield per tick
  const brokerMult = 1 + (f.upgrades?.broker_network || 0) * 0.12
  const contractImpliedYield = contracts.map((ctr) => {
    const destQ = quoteCache[ctr.cityId]
    const destSpotSell = destQ?.sellPrices?.[ctr.item] || COMMODITY_CATALOG[ctr.item].basePrice

    // Find best known acquisition city (lowest landed unit cost + travel time to contract destination)
    let bestSourceId = null
    let bestUnitCost = Infinity
    let bestTravelTicks = 99
    let bestScore = -Infinity

    const destLegal = getLegal(ctr.cityId)
    const destSmuggle = getSmuggle(ctr.cityId)
    for (const cid of state.cityOrder) {
      const q = quoteCache[cid]
      const buyP = q.buyPrices[ctr.item]
      const stock = q.stock[ctr.item] || 0
      if (!buyP || stock < Math.min(4, ctr.amount)) continue
      const p = destLegal[cid] || destSmuggle[cid]
      if (!p) continue
      const unitCost = buyP * (1 + q.tariff)
      const ticks = Math.max(1, p.distance)
      const estNet = ctr.strikePrice - unitCost
      const sc = estNet / ticks + (observedCities.has(cid) ? 4 : 0) + (idleCaravanCities.has(cid) ? 8 : 0)
      if (sc > bestScore) {
        bestScore = sc
        bestSourceId = cid
        bestUnitCost = unitCost
        bestTravelTicks = ticks
      }
    }

    if (!bestSourceId) {
      bestSourceId = ctr.cityId
      bestUnitCost = COMMODITY_CATALOG[ctr.item].basePrice * 1.1
      bestTravelTicks = 3
    }

    // Account for nearest idle caravan transit to source city if none is already there
    let approachTicks = 0
    if (!idleCaravanCities.has(bestSourceId) && idleCaravanCities.size > 0) {
      let minApp = 99
      for (const carCity of idleCaravanCities) {
        const app = getLegal(carCity)[bestSourceId] || getSmuggle(carCity)[bestSourceId]
        if (app && app.distance < minApp) minApp = app.distance
      }
      if (minApp < 99) approachTicks = minApp
    }

    const totalRequiredTicks = Math.max(1, bestTravelTicks + approachTicks)
    const ticksToDeadline = Math.max(0, ctr.deadlineTick - state.tick)
    const feasible = totalRequiredTicks <= ticksToDeadline - 1
    const estAcquisitionCost = Math.round(bestUnitCost * ctr.amount)
    const effectivePayout = Math.round(ctr.payout * brokerMult)
    const netProfit = effectivePayout - estAcquisitionCost
    const impliedYieldPct = Number((netProfit / Math.max(1, estAcquisitionCost + ctr.bond)).toFixed(4))
    const yieldPerTick = Number((netProfit / totalRequiredTicks).toFixed(2))
    const spotPremium = Number(((ctr.strikePrice - destSpotSell) / Math.max(1, destSpotSell)).toFixed(4))

    return {
      contractId: ctr.id,
      status: ctr.status,
      cityId: ctr.cityId,
      item: ctr.item,
      amount: ctr.amount,
      strikePrice: ctr.strikePrice,
      payout: effectivePayout,
      bond: ctr.bond,
      bestSourceCityId: bestSourceId,
      estAcquisitionCost,
      minTravelTicks: totalRequiredTicks,
      ticksToDeadline,
      feasible,
      netProfit,
      impliedYieldPct,
      yieldPerTick,
      spotPremium,
    }
  })

  contractImpliedYield.sort(
    (a, b) =>
      Number(b.feasible) - Number(a.feasible) ||
      b.yieldPerTick - a.yieldPerTick ||
      a.contractId.localeCompare(b.contractId),
  )

  return {
    spreadMatrix: spreadMatrix.slice(0, 64),
    observedSpreadMatrix: observedSpreadMatrix.slice(0, 32),
    priceVelocity,
    contractImpliedYield,
    bestSpread: spreadMatrix.length > 0 ? spreadMatrix[0] : null,
  }
}

export function observeFaction(state, factionId) {
  const f = state.factions[factionId]
  if (!f) throw new Error(`Unknown factionId: ${factionId}`)

  const observedCities = new Set()
  for (const cid of state.cityOrder) {
    if (hasLiveVision(state, f, cid)) observedCities.add(cid)
  }

  // Strictly fog-of-war filtered nodes!
  const nodes = state.cityOrder.map((cid) => {
    const c = state.cities[cid]
    const live = observedCities.has(cid)
    const quote = f.knownQuotes[cid]
    const wh = f.warehouses[cid] || null
    const neighbors = state.routes
      .filter((r) => r.from === cid || r.to === cid)
      .map((r) => ({
        to: r.from === cid ? r.to : r.from,
        distance: r.distance,
        banditRisk: r.banditRisk,
        weatherZone: r.weatherZone,
        smugglerPath: r.smugglerPath,
        weatherBlocked: isRouteBlocked(state, r),
      }))

    if (live) {
      const { tariff: effTariff, embargoed } = getEffectiveTariff(state, f, c, null, false)
      return {
        id: c.id,
        name: c.name,
        region: c.region,
        x: c.x,
        y: c.y,
        observed: true,
        quoteTick: state.tick,
        intelFreshness: 0,
        produces: [...c.produces],
        consumes: [...c.consumes],
        baseTariff: c.baseTariff,
        effectiveTariff: Number(effTariff.toFixed(3)),
        embargoed,
        bribeActive: (f.bribes[cid] || -1) >= state.tick,
        guardLevel: c.guardLevel,
        buyPrices: { ...c.buyPrices },
        sellPrices: { ...c.sellPrices },
        prices: { ...c.midPrices },
        stock: { ...c.stock },
        hasWarehouse: Boolean(wh),
        warehouseLevel: wh ? wh.level : 0,
        warehouseCapacity: wh ? wh.capacity : 0,
        storedCargo: wh ? { ...wh.cargo } : {},
        storedUsed: wh ? sumValues(wh.cargo) : 0,
        neighbors,
      }
    }
    // UNOBSERVED CITY: strictly return STALE last-known quotes, NEVER live prices/stock!
    return {
      id: c.id,
      name: c.name,
      region: c.region,
      x: c.x,
      y: c.y,
      observed: false,
      quoteTick: quote ? quote.tick : 0,
      intelFreshness: state.tick - (quote ? quote.tick : 0),
      produces: [...c.produces],
      consumes: [...c.consumes],
      baseTariff: quote ? quote.tariff : c.baseTariff,
      effectiveTariff: quote ? quote.tariff : c.baseTariff,
      embargoed: state.embargoes.some((e) => e.targetId === factionId && e.cityId === cid && e.expiresTick >= state.tick),
      bribeActive: (f.bribes[cid] || -1) >= state.tick,
      guardLevel: c.guardLevel,
      buyPrices: quote ? { ...quote.buyPrices } : {},
      sellPrices: quote ? { ...quote.sellPrices } : {},
      prices: quote ? { ...quote.midPrices } : {},
      stock: quote ? { ...quote.stock } : {},
      hasWarehouse: false,
      warehouseLevel: 0,
      warehouseCapacity: 0,
      storedCargo: {},
      storedUsed: 0,
      neighbors,
    }
  })

  // Own caravans
  const units = state.caravans
    .filter((c) => c.factionId === factionId)
    .map((c) => ({
      id: c.id,
      city: c.city,
      status: c.status,
      destination: c.destination,
      eta: c.eta,
      capacity: c.capacity,
      cargo: { ...c.cargo },
      cargoUsed: sumValues(c.cargo),
      escortStrength: c.escortStrength,
      smuggling: c.smuggling,
    }))

  // Visible enemies: ONLY rival presence inside cities where this faction has live vision
  const visibleEnemies = []
  for (const otherId of state.factionOrder) {
    if (otherId === factionId) continue
    const other = state.factions[otherId]
    const spottedCaravans = state.caravans
      .filter((c) => c.factionId === otherId && c.status === 'idle' && observedCities.has(c.city))
      .map((c) => ({ id: c.id, city: c.city, escortStrength: c.escortStrength }))
    const spottedWarehouses = Object.keys(other.warehouses).filter((cid) => observedCities.has(cid))
    const hasPact = state.pacts.some(
      (p) => p.expiresTick >= state.tick && ((p.a === factionId && p.b === otherId) || (p.a === otherId && p.b === factionId)),
    )
    if (!hasPact) {
      visibleEnemies.push({
        factionId: other.id,
        name: other.name,
        personality: other.personality,
        reputation: other.reputation,
        spottedCaravans,
        spottedWarehouses,
      })
    }
  }

  const visibleAllies = state.pacts
    .filter((p) => p.expiresTick >= state.tick && (p.a === factionId || p.b === factionId))
    .map((p) => {
      const allyId = p.a === factionId ? p.b : p.a
      const ally = state.factions[allyId]
      return { factionId: allyId, name: ally.name, personality: ally.personality, expiresTick: p.expiresTick }
    })

  // Rumors visible if in an observed city or adjacent to an observed city
  const adjToObserved = new Set(observedCities)
  for (const r of state.routes) {
    if (observedCities.has(r.from)) adjToObserved.add(r.to)
    if (observedCities.has(r.to)) adjToObserved.add(r.from)
  }
  const visibleRumors = state.rumors
    .filter((rm) => rm.expiresTick >= state.tick && adjToObserved.has(rm.cityId))
    .map((rm) => ({
      cityId: rm.cityId,
      item: rm.item,
      direction: rm.direction,
      expiresTick: rm.expiresTick,
    }))

  const contracts = state.contracts
    .filter((c) => c.status === 'open' || (c.status === 'active' && c.holderId === factionId))
    .map((c) => ({ ...c }))

  const activeEmbargoes = state.embargoes
    .filter((e) => e.expiresTick >= state.tick)
    .map((e) => ({ ...e }))

  const scoreInfo = computeSingleScore(state, factionId)

  const trustView = {}
  for (const otherId of state.factionOrder) {
    if (otherId === factionId) continue
    const score = state.trust[factionId]?.[otherId] ?? 0
    const theyTrustUs = state.trust[otherId]?.[factionId] ?? 0
    const mutual = Math.min(score, theyTrustUs)
    const hasPact = state.pacts.some(
      (p) => p.expiresTick >= state.tick && ((p.a === factionId && p.b === otherId) || (p.a === otherId && p.b === factionId)),
    )
    trustView[otherId] = {
      score,
      theyTrustUs,
      stance: marketTrustStance(score),
      activeDividend: hasPact && mutual >= 25 ? (mutual >= 60 ? 40 : 25) : 0,
      grudgeEmbargoDiscount: score <= -25,
    }
  }

  const activeCrisis = state.activeCrisis
    ? {
        ...state.activeCrisis,
        ticksRemaining: Math.max(0, state.activeCrisis.endTick - state.tick),
      }
    : null

  const orderBook = computeOrderBook(state, factionId, observedCities, contracts)

  return {
    tick: state.tick,
    maxTicks: state.maxTicks,
    personality: f.personality,
    objective: state.objective,
    resources: {
      cash: f.cash,
      inventoryValue: scoreInfo.inventoryValue,
      warehouseValue: scoreInfo.warehouseValue,
      netWorth: scoreInfo.netWorth,
      warehouseCount: Object.keys(f.warehouses).length,
      caravanCount: units.length,
      contractsCompleted: f.contractsCompleted,
      monopolyCount: scoreInfo.monopolized.length,
      reputation: f.reputation,
      heat: Number(f.heat.toFixed(2)),
    },
    units,
    nodes,
    visibleEnemies,
    visibleAllies,
    mailbox: f.mailbox.map((m) => ({ ...m })),
    events: [...state.publicEvents.slice(-6), ...f.recentEvents.slice(-8)],
    score: scoreInfo.score,
    extra: {
      orderBook,
      commodities: state.commodities.map((g) => ({ ...COMMODITY_CATALOG[g] })),
      routes: state.routes.map((r) => ({ ...r, weatherBlocked: isRouteBlocked(state, r) })),
      weatherBlockades: Object.entries(state.weatherBlockades)
        .filter(([, exp]) => exp >= state.tick)
        .map(([zone, expiresTick]) => ({ zone, expiresTick })),
      contracts,
      embargoes: activeEmbargoes,
      rumors: visibleRumors,
      scoringWeights: { ...state.scoringWeights },
      monopolized: [...scoreInfo.monopolized],
      volumeTraded: { ...f.volumeTraded },
      activeMarketEvent: state.activeMarketEvent ? { ...state.activeMarketEvent } : null,
      activeCrisis,
      trust: trustView,
      secretObjective: scoreInfo.secretEval,
      guildUpgrades: { ...f.upgrades },
      guildUpgradeCosts: Object.fromEntries(
        Object.entries(GUILD_UPGRADES).map(([k, u]) => {
          const lvl = f.upgrades[k] || 0
          return [k, lvl < u.maxLevel ? u.costs[lvl] : null]
        }),
      ),
    },
  }
}

export function applyFactionActions(state, factionId, actions) {
  const f = state.factions[factionId]
  if (!f || !Array.isArray(actions)) return { applied: 0, rejected: 0, events: [] }
  let applied = 0
  let rejected = 0
  const events = []
  f.recentEvents = []

  const actedCaravans = new Set()

  for (const act of actions) {
    if (!act || typeof act !== 'object' || typeof act.type !== 'string') {
      rejected++
      continue
    }
    const type = act.type
    const meta = act.meta && typeof act.meta === 'object' ? act.meta : {}

    if (type === 'buy') {
      const car = act.actorId ? state.caravans.find((c) => c.id === act.actorId && c.factionId === factionId && c.status === 'idle') : null
      const cityId = act.target || car?.city
      const city = cityId ? state.cities[cityId] : null
      const item = act.item
      const reqAmt = Math.floor(Number(act.amount) || 0)
      if (!city || !state.commodities.includes(item) || reqAmt <= 0) {
        rejected++
        continue
      }
      const idleCars = state.caravans.filter((c) => c.factionId === factionId && c.status === 'idle' && c.city === cityId)
      const hasPresence = idleCars.length > 0 || Boolean(f.warehouses[cityId])
      if (!hasPresence) {
        rejected++
        continue
      }
      const smuggle = Boolean(meta.smuggle)
      const toWarehouse = Boolean(meta.toWarehouse)
      const { tariff, embargoed } = getEffectiveTariff(state, f, city, item, smuggle)
      const unitBuyPrice = Math.max(1, Math.ceil(city.buyPrices[item] * (1 + tariff)))
      const stockCap = embargoed ? (city.stock[item] > 0 ? Math.max(1, Math.floor(city.stock[item] * 0.25)) : 0) : city.stock[item]
      const freeCap = getFreeCapacityAtCity(f, idleCars, cityId, car?.id || null, toWarehouse)
      const maxAfford = Math.floor(f.cash / unitBuyPrice)
      const qty = Math.min(reqAmt, stockCap, freeCap, maxAfford)
      if (qty <= 0) {
        rejected++
        continue
      }
      const totalCost = qty * unitBuyPrice
      f.cash -= totalCost
      city.stock[item] -= qty
      const loaded = addFactionCargo(f, idleCars, cityId, item, qty, car?.id || null, toWarehouse)
      // Safety invariant check: refund any unloaded remainder (should always be 0)
      if (loaded < qty) {
        const diff = qty - loaded
        f.cash += diff * unitBuyPrice
        city.stock[item] += diff
      }
      if (loaded <= 0) {
        rejected++
        continue
      }
      f.tradesExecuted += 1
      if (smuggle) f.smuggleTrades += 1
      f.volumeTraded[item] = (f.volumeTraded[item] || 0) + loaded
      computeCityPrices(state, city)

      const ev = { type: 'buy', factionId, cityId, item, amount: loaded, cost: loaded * unitBuyPrice, smuggle, tick: state.tick }
      if (smuggle) {
        const bribeBonus = (f.bribes[cityId] || -1) >= state.tick ? 0.18 : 0
        const shadowMult = Math.max(0.35, 1 - (f.upgrades?.shadow_ledgers || 0) * 0.3)
        const detectProb = clamp((city.guardLevel * 0.42 + f.heat * 0.08 - bribeBonus) * shadowMult, 0.03, 0.65)
        if (nextRand(state) < detectProb) {
          const seized = Math.min(loaded, Math.max(1, Math.ceil(loaded * 0.35)))
          removeFactionCargo(f, idleCars, cityId, item, seized, car?.id || null)
          const fine = Math.min(f.cash, Math.round(loaded * unitBuyPrice * 0.3))
          f.cash -= fine
          f.smugglingFines += fine
          f.reputation = Math.max(0, f.reputation - 6)
          f.heat = Math.min(10, f.heat + 1)
          ev.caught = true
          ev.seized = seized
          ev.fine = fine
        }
      }
      events.push(ev)
      f.recentEvents.push(ev)
      applied++
    } else if (type === 'sell') {
      const car = act.actorId ? state.caravans.find((c) => c.id === act.actorId && c.factionId === factionId && c.status === 'idle') : null
      const cityId = act.target || car?.city
      const city = cityId ? state.cities[cityId] : null
      const item = act.item
      const reqAmt = Math.floor(Number(act.amount) || 0)
      if (!city || !state.commodities.includes(item) || reqAmt <= 0) {
        rejected++
        continue
      }
      const idleCars = state.caravans.filter((c) => c.factionId === factionId && c.status === 'idle' && c.city === cityId)
      const held = getAvailableCargoAtCity(f, idleCars, cityId, item)
      const qty = Math.min(reqAmt, held)
      if (qty <= 0) {
        rejected++
        continue
      }
      const smuggle = Boolean(meta.smuggle)
      const { tariff } = getEffectiveTariff(state, f, city, item, smuggle)
      const unitSellPrice = Math.max(1, Math.floor(city.sellPrices[item] * (1 - tariff)))
      const taken = removeFactionCargo(f, idleCars, cityId, item, qty, car?.id || null)
      if (taken <= 0) {
        rejected++
        continue
      }
      const royalSubsidy =
        state.activeCrisis?.id === 'royal_charter_windfall' &&
        city.guardLevel >= 0.55 &&
        (item === 'glass' || item === 'silk' || item === 'iron' || item === 'timber')
          ? 1.18
          : 1.0
      const proceeds = Math.round(taken * unitSellPrice * royalSubsidy)
      f.cash += proceeds
      city.stock[item] += taken
      f.tradesExecuted += 1
      if (smuggle) f.smuggleTrades += 1
      f.volumeTraded[item] = (f.volumeTraded[item] || 0) + taken
      computeCityPrices(state, city)

      const ev = { type: 'sell', factionId, cityId, item, amount: taken, proceeds, smuggle, tick: state.tick }
      if (smuggle) {
        const bribeBonus = (f.bribes[cityId] || -1) >= state.tick ? 0.18 : 0
        const shadowMult = Math.max(0.35, 1 - (f.upgrades?.shadow_ledgers || 0) * 0.3)
        const detectProb = clamp((city.guardLevel * 0.4 + f.heat * 0.08 - bribeBonus) * shadowMult, 0.03, 0.65)
        if (nextRand(state) < detectProb) {
          const fine = Math.min(f.cash, Math.round(proceeds * 0.35))
          f.cash -= fine
          f.smugglingFines += fine
          f.reputation = Math.max(0, f.reputation - 6)
          f.heat = Math.min(10, f.heat + 1)
          ev.caught = true
          ev.fine = fine
        }
      }
      events.push(ev)
      f.recentEvents.push(ev)
      applied++
    } else if (type === 'dispatch_caravan') {
      const car = state.caravans.find((c) => c.id === act.actorId && c.factionId === factionId)
      const destId = act.to || act.target
      if (!car || car.status !== 'idle' || actedCaravans.has(car.id) || !destId || !state.cities[destId] || destId === car.city) {
        rejected++
        continue
      }
      const smuggle = Boolean(meta.smuggle)
      const hop = findNextHop(state, car.city, destId, smuggle)
      if (!hop) {
        rejected++
        continue
      }
      // Optional warehouse <-> caravan transfers before departure
      const wh = f.warehouses[car.city]
      if (wh) {
        if (meta.unload && typeof meta.unload === 'object') {
          for (const [it, rawQ] of Object.entries(meta.unload)) {
            const q = Math.min(Math.floor(Number(rawQ) || 0), car.cargo[it] || 0, Math.max(0, wh.capacity - sumValues(wh.cargo)))
            if (q > 0) {
              car.cargo[it] -= q
              if (car.cargo[it] === 0) delete car.cargo[it]
              wh.cargo[it] = (wh.cargo[it] || 0) + q
            }
          }
        }
        const loadSpec = meta.load && typeof meta.load === 'object' ? { ...meta.load } : {}
        if (act.item && act.amount) loadSpec[act.item] = (loadSpec[act.item] || 0) + Math.floor(Number(act.amount) || 0)
        for (const [it, rawQ] of Object.entries(loadSpec)) {
          const q = Math.min(Math.floor(Number(rawQ) || 0), wh.cargo[it] || 0, Math.max(0, car.capacity - sumValues(car.cargo)))
          if (q > 0) {
            wh.cargo[it] -= q
            if (wh.cargo[it] === 0) delete wh.cargo[it]
            car.cargo[it] = (car.cargo[it] || 0) + q
          }
        }
      }
      const wagonLvl = f.upgrades?.fast_wagons || 0
      const wagonBoost = hop.route.distance >= 2 && wagonLvl > 0 && nextRand(state) < wagonLvl * 0.25 ? 1 : 0
      const travelTime = Math.max(1, hop.route.distance - (smuggle && hop.route.distance >= 2 ? 1 : 0) - wagonBoost)
      car.fromCity = car.city
      car.destination = hop.nextCity
      car.routeId = hop.route.id
      car.status = 'traveling'
      car.eta = travelTime
      car.smuggling = smuggle
      actedCaravans.add(car.id)

      const ev = {
        type: 'dispatch_caravan',
        factionId,
        caravanId: car.id,
        from: car.fromCity,
        to: hop.nextCity,
        eta: travelTime,
        smuggle,
        tick: state.tick,
      }
      events.push(ev)
      f.recentEvents.push(ev)
      applied++
    } else if (type === 'build_warehouse') {
      const cityId = act.target
      const city = cityId ? state.cities[cityId] : null
      if (!city) {
        rejected++
        continue
      }
      const existing = f.warehouses[cityId]
      const idleCars = state.caravans.filter((c) => c.factionId === factionId && c.status === 'idle' && c.city === cityId)
      if (!existing && idleCars.length === 0) {
        rejected++
        continue
      }
      const nextLevel = existing ? existing.level + 1 : 1
      if (nextLevel > 3) {
        rejected++
        continue
      }
      let cost = nextLevel === 1 ? 180 : nextLevel === 2 ? 240 : 320
      if (state.activeCrisis?.id === 'royal_charter_windfall') cost = Math.round(cost * 0.7)
      const availTimber = getAvailableCargoAtCity(f, idleCars, cityId, 'timber')
      const useTimber = Math.min(4, availTimber)
      cost = Math.max(80, cost - useTimber * 20)
      if (f.cash < cost) {
        rejected++
        continue
      }
      f.cash -= cost
      if (useTimber > 0) removeFactionCargo(f, idleCars, cityId, 'timber', useTimber)
      if (existing) {
        existing.level = nextLevel
        existing.capacity = nextLevel * 60
      } else {
        f.warehouses[cityId] = { cityId, level: 1, capacity: 60, cargo: {} }
      }
      snapshotQuote(state, f, cityId)
      const ev = { type: 'build_warehouse', factionId, cityId, level: nextLevel, cost, tick: state.tick }
      events.push(ev)
      f.recentEvents.push(ev)
      applied++
    } else if (type === 'bribe_tariff') {
      const cityId = act.target
      const city = cityId ? state.cities[cityId] : null
      if (!city) {
        rejected++
        continue
      }
      if (meta.intelOnly) {
        const fee = 30
        if (f.cash < fee) {
          rejected++
          continue
        }
        f.cash -= fee
        f.intelExpiry[cityId] = state.tick + 3 + (f.upgrades?.broker_network || 0)
        snapshotQuote(state, f, cityId)
        const ev = { type: 'buy_intel', factionId, cityId, cost: fee, tick: state.tick }
        events.push(ev)
        f.recentEvents.push(ev)
        applied++
        continue
      }
      const fee = Math.round(80 + city.guardLevel * 100)
      if (f.cash < fee) {
        rejected++
        continue
      }
      f.cash -= fee
      f.bribes[cityId] = state.tick + 6
      if (!f.bribedCities.includes(cityId)) f.bribedCities.push(cityId)
      f.intelExpiry[cityId] = Math.max(f.intelExpiry[cityId] || 0, state.tick + 3 + (f.upgrades?.broker_network || 0))
      snapshotQuote(state, f, cityId)
      if (city.guardLevel > 0.78 && nextRand(state) < 0.18) {
        f.reputation = Math.max(0, f.reputation - 3)
      }
      const ev = { type: 'bribe_tariff', factionId, cityId, cost: fee, expiresTick: f.bribes[cityId], tick: state.tick }
      events.push(ev)
      f.recentEvents.push(ev)
      applied++
    } else if (type === 'buy_intel') {
      const cityId = act.target
      const city = cityId ? state.cities[cityId] : null
      const fee = 30
      if (!city || f.cash < fee) {
        rejected++
        continue
      }
      f.cash -= fee
      f.intelExpiry[cityId] = state.tick + 3
      snapshotQuote(state, f, cityId)
      const ev = { type: 'buy_intel', factionId, cityId, cost: fee, tick: state.tick }
      events.push(ev)
      f.recentEvents.push(ev)
      applied++
    } else if (type === 'hire_escort') {
      const car = state.caravans.find((c) => c.id === act.actorId && c.factionId === factionId && c.status === 'idle')
      const req = Math.max(1, Math.min(3, Math.floor(Number(act.amount) || 1)))
      if (!car) {
        rejected++
        continue
      }
      const add = Math.min(req, 5 - car.escortStrength)
      if (add <= 0) {
        rejected++
        continue
      }
      const cost = add * 45
      if (f.cash < cost) {
        rejected++
        continue
      }
      f.cash -= cost
      car.escortStrength += add
      const ev = { type: 'hire_escort', factionId, caravanId: car.id, added: add, escortStrength: car.escortStrength, cost, tick: state.tick }
      events.push(ev)
      f.recentEvents.push(ev)
      applied++
    } else if (type === 'post_contract') {
      const activeCount = state.contracts.filter((c) => c.status === 'active' && c.holderId === factionId).length
      if (activeCount >= 3) {
        rejected++
        continue
      }
      // Mode A: Claim an existing open Guild Chartered Contract
      const openId = meta.contractId || (typeof act.target === 'string' && act.target.startsWith('ctr_') ? act.target : null)
      if (openId) {
        const ctr = state.contracts.find((c) => c.id === openId && c.status === 'open')
        if (!ctr || f.cash < ctr.bond) {
          rejected++
          continue
        }
        f.cash -= ctr.bond
        ctr.holderId = factionId
        ctr.status = 'active'
        const ev = { type: 'claim_contract', factionId, contractId: ctr.id, cityId: ctr.cityId, item: ctr.item, amount: ctr.amount, payout: ctr.payout, tick: state.tick }
        events.push(ev)
        f.recentEvents.push(ev)
        applied++
        continue
      }
      // Mode B: Post a custom futures delivery contract
      const cityId = act.target
      const item = act.item
      const amount = Math.floor(Number(act.amount) || 0)
      if (!cityId || !state.cities[cityId] || !state.commodities.includes(item) || amount < 4 || amount > 30) {
        rejected++
        continue
      }
      const deadlineTicks = clamp(Math.floor(Number(meta.deadlineTicks) || 8), 4, 14)
      if (state.tick + deadlineTicks >= state.maxTicks) {
        rejected++
        continue
      }
      const baseP = COMMODITY_CATALOG[item].basePrice
      const refP = clamp(f.knownQuotes[cityId]?.midPrices?.[item] || baseP, Math.round(baseP * 0.75), Math.round(baseP * 2.1))
      const strikePrice = Math.round(refP * 1.18)
      const payout = strikePrice * amount
      const bond = Math.max(20, Math.round(payout * 0.1))
      if (f.cash < bond) {
        rejected++
        continue
      }
      f.cash -= bond
      const id = `ctr_${state.nextContractSeq++}`
      state.contracts.push({
        id,
        kind: 'futures',
        cityId,
        item,
        amount,
        strikePrice,
        payout,
        bond,
        holderId: factionId,
        status: 'active',
        createdTick: state.tick,
        deadlineTick: state.tick + deadlineTicks,
      })
      const ev = { type: 'post_contract', factionId, contractId: id, cityId, item, amount, payout, deadlineTick: state.tick + deadlineTicks, tick: state.tick }
      events.push(ev)
      f.recentEvents.push(ev)
      applied++
    } else if (type === 'upgrade_guild') {
      const upgId = String(act.item || act.target || meta.upgrade || '').trim().toLowerCase()
      const spec = GUILD_UPGRADES[upgId]
      if (!spec) {
        rejected++
        continue
      }
      const curLvl = f.upgrades[upgId] || 0
      if (curLvl >= spec.maxLevel) {
        rejected++
        continue
      }
      const cost = spec.costs[curLvl]
      if (f.cash < cost) {
        rejected++
        continue
      }
      f.cash -= cost
      f.upgrades[upgId] = curLvl + 1
      if (upgId === 'fast_wagons') {
        for (const car of state.caravans) {
          if (car.factionId === factionId) car.capacity += 6
        }
      }
      const ev = { type: 'upgrade_guild', factionId, upgrade: upgId, level: curLvl + 1, cost, tick: state.tick }
      events.push(ev)
      f.recentEvents.push(ev)
      applied++
    } else if (type === 'spread_rumor') {
      const cityId = act.target
      const item = act.item
      const city = cityId ? state.cities[cityId] : null
      const cost = 65
      if (!city || !state.commodities.includes(item) || f.cash < cost) {
        rejected++
        continue
      }
      const direction =
        meta.direction === 'glut' || (typeof act.amount === 'number' && act.amount < 0) ? 'glut' : 'shortage'
      const recent = (f.rumorCooldown[cityId] || -10) >= state.tick - 2
      const shadowBoost = 1 + (f.upgrades?.shadow_ledgers || 0) * 0.2
      // Grudge boost when targeting an oathbreaker's home hub
      const grudgeTarget = state.factionOrder.some(
        (oid) => oid !== factionId && state.factions[oid].homeCity === cityId && (state.trust[factionId]?.[oid] ?? 0) <= -25,
      )
      const scale = (recent ? 0.5 : 1.0) * shadowBoost * (grudgeTarget ? 1.25 : 1.0)
      const delta = (direction === 'shortage' ? 0.22 : -0.18) * scale
      f.cash -= cost
      f.rumorCooldown[cityId] = state.tick
      city.rumorBias[item] = clamp((city.rumorBias[item] || 0) + delta, -0.28, 0.34)
      computeCityPrices(state, city)
      for (const oid of state.factionOrder) {
        if (oid !== factionId && state.factions[oid].warehouses[cityId]) {
          adjustMarketTrust(state, oid, factionId, -12)
        }
      }
      state.rumors.push({
        factionId,
        cityId,
        item,
        direction,
        expiresTick: state.tick + 4,
      })
      const ev = { type: 'spread_rumor', factionId, cityId, item, direction, cost, tick: state.tick }
      events.push(ev)
      f.recentEvents.push(ev)
      applied++
    } else if (type === 'embargo') {
      const targetId = act.target
      const cityId = meta.city || act.from || Object.keys(f.warehouses)[0] || f.homeCity
      const item = act.item && state.commodities.includes(act.item) ? act.item : null
      const holdsGrudge = targetId && (state.trust[factionId]?.[targetId] ?? 0) <= -25
      const cost = holdsGrudge ? 72 : 120
      const activeByMe = state.embargoes.filter((e) => e.issuerId === factionId && e.expiresTick >= state.tick).length
      const hasStanding = Boolean(f.warehouses[cityId]) || f.reputation >= 45
      if (!targetId || targetId === factionId || !state.factions[targetId] || !state.cities[cityId] || activeByMe >= 2 || !hasStanding || f.cash < cost) {
        rejected++
        continue
      }
      f.cash -= cost
      // Cancel any pact between issuer and target (betrayal triggers severe grudge!)
      const brokePact = state.pacts.some(
        (p) => p.expiresTick >= state.tick && ((p.a === factionId && p.b === targetId) || (p.a === targetId && p.b === factionId)),
      )
      state.pacts = state.pacts.filter(
        (p) => !((p.a === factionId && p.b === targetId) || (p.a === targetId && p.b === factionId)),
      )
      if (brokePact) {
        adjustMarketTrust(state, targetId, factionId, -65)
        adjustMarketTrust(state, factionId, targetId, -35)
        for (const oid of state.factionOrder) {
          if (oid !== factionId && oid !== targetId) adjustMarketTrust(state, oid, factionId, -18)
        }
      } else {
        adjustMarketTrust(state, targetId, factionId, -30)
      }
      const duration = holdsGrudge ? 7 : 5
      state.embargoes.push({
        issuerId: factionId,
        targetId,
        cityId,
        item,
        expiresTick: state.tick + duration,
      })
      const ev = { type: 'embargo', factionId, targetId, cityId, item, brokePact, expiresTick: state.tick + duration, tick: state.tick }
      events.push(ev)
      state.publicEvents.push(ev)
      applied++
    } else if (type === 'message') {
      const targetId = act.target
      const text = String(act.message || '').slice(0, 280)
      const kind = String(meta.kind || 'diplomacy')
      if (!text || !targetId) {
        rejected++
        continue
      }
      const recipients = targetId === 'all' ? state.factionOrder.filter((id) => id !== factionId) : state.factions[targetId] ? [targetId] : []
      if (!recipients.length) {
        rejected++
        continue
      }
      for (const rid of recipients) {
        state.factions[rid].pendingMail.push({ from: factionId, text, kind, tick: state.tick })
        if (kind !== 'threat' && f.lastMessageTrustTick[rid] !== state.tick) {
          f.lastMessageTrustTick[rid] = state.tick
          adjustMarketTrust(state, rid, factionId, 2)
        }
        if (kind === 'trade_pact') {
          f.pactOffers[rid] = state.tick
          const otherOffer = state.factions[rid].pactOffers[factionId]
          if (otherOffer !== undefined && state.tick - otherOffer <= 4) {
            // Form reciprocal Trade Pact!
            const already = state.pacts.some(
              (p) => p.expiresTick >= state.tick && ((p.a === factionId && p.b === rid) || (p.a === rid && p.b === factionId)),
            )
            if (!already) {
              state.pacts.push({ a: factionId, b: rid, expiresTick: state.tick + 6 })
              state.embargoes = state.embargoes.filter(
                (e) => !((e.issuerId === factionId && e.targetId === rid) || (e.issuerId === rid && e.targetId === factionId)),
              )
              f.reputation = Math.min(100, f.reputation + 2)
              state.factions[rid].reputation = Math.min(100, state.factions[rid].reputation + 2)
              adjustMarketTrust(state, factionId, rid, 20)
              adjustMarketTrust(state, rid, factionId, 20)
              state.publicEvents.push({ type: 'trade_pact', a: factionId, b: rid, tick: state.tick })
            }
          }
        }
      }
      applied++
    } else {
      rejected++
    }
  }

  settleFulfillableContracts(state, events)
  // Refresh live vision for cities where this faction currently has presence
  for (const cid of state.cityOrder) {
    if (hasLiveVision(state, f, cid)) snapshotQuote(state, f, cid)
  }
  return { applied, rejected, events }
}

export function stepWorld(state) {
  const tickEvents = []

  // 1. Advance traveling caravans, banditry, arrivals & customs patrols
  for (const car of state.caravans) {
    if (car.status !== 'traveling') continue
    const f = state.factions[car.factionId]
    const route = state.routes.find((r) => r.id === car.routeId)
    if (route && isRouteBlocked(state, route) && !car.smuggling && car.eta > 1 && nextRand(state) < 0.45) {
      // Storm delay
      const ev = { type: 'weather_delay', factionId: f.id, caravanId: car.id, zone: route.weatherZone, tick: state.tick }
      tickEvents.push(ev)
      f.recentEvents.push(ev)
      continue
    }
    car.eta -= 1
    if (car.eta <= 0) {
      // Banditry check on arrival
      const baseRisk = route ? route.banditRisk : 0.1
      const pirateExtra =
        state.activeCrisis?.id === 'pirate_armada_blockade' &&
        route &&
        (route.weatherZone === 'coast' || route.weatherZone === 'strait')
          ? 0.18
          : 0
      const guardMult = Math.max(0.4, 1 - (f.upgrades?.armed_guards || 0) * 0.25)
      const effRisk = clamp((baseRisk + pirateExtra) * Math.pow(0.66, car.escortStrength) * guardMult + (car.smuggling ? 0.08 : 0), 0.01, 0.6)
      if (sumValues(car.cargo) > 0 && nextRand(state) < effRisk) {
        if (car.escortStrength >= 2 && nextRand(state) < 0.68) {
          car.escortStrength -= 1
          const ev = { type: 'bandits_repelled', factionId: f.id, caravanId: car.id, to: car.destination, tick: state.tick }
          tickEvents.push(ev)
          f.recentEvents.push(ev)
        } else {
          const lossRate = clamp(0.32 - car.escortStrength * 0.06, 0.12, 0.36)
          let totalStolen = 0
          for (const g of Object.keys(car.cargo)) {
            const held = car.cargo[g] || 0
            const stolen = Math.min(held, Math.floor(held * lossRate))
            if (stolen > 0) {
              car.cargo[g] -= stolen
              if (car.cargo[g] === 0) delete car.cargo[g]
              totalStolen += stolen
            }
          }
          if (car.escortStrength > 0) car.escortStrength -= 1
          f.ambushesSuffered += 1
          const ev = { type: 'bandit_ambush', factionId: f.id, caravanId: car.id, to: car.destination, stolen: totalStolen, tick: state.tick }
          tickEvents.push(ev)
          f.recentEvents.push(ev)
        }
      }

      // Arrive at destination city
      const destCity = state.cities[car.destination]
      car.city = car.destination
      car.fromCity = null
      car.destination = null
      car.routeId = null
      car.status = 'idle'
      car.eta = 0

      // Pirate Armada Blockade safe-passage bounty for well-escorted convoys!
      if (state.activeCrisis?.id === 'pirate_armada_blockade' && car.escortStrength >= 2 && sumValues(car.cargo) > 0) {
        f.cash += 45
        const bountyEv = { type: 'escort_bounty', factionId: f.id, caravanId: car.id, amount: 45, tick: state.tick }
        tickEvents.push(bountyEv)
        f.recentEvents.push(bountyEv)
      }

      // Arrival patrol if smuggling cargo
      if (car.smuggling) {
        const bribeBonus = (f.bribes[car.city] || -1) >= state.tick ? 0.12 : 0
        const patrolRisk = clamp(destCity.guardLevel * 0.22 + f.heat * 0.04 - bribeBonus, 0.02, 0.45)
        if (sumValues(car.cargo) > 0 && nextRand(state) < patrolRisk) {
          let seized = 0
          for (const g of Object.keys(car.cargo)) {
            const take = Math.min(car.cargo[g], Math.floor(car.cargo[g] * 0.2))
            if (take > 0) {
              car.cargo[g] -= take
              if (car.cargo[g] === 0) delete car.cargo[g]
              seized += take
            }
          }
          const fine = Math.min(f.cash, 55)
          f.cash -= fine
          f.smugglingFines += fine
          f.reputation = Math.max(0, f.reputation - 4)
          f.heat = Math.min(10, f.heat + 0.8)
          const ev = { type: 'smuggler_intercepted', factionId: f.id, caravanId: car.id, cityId: car.city, seized, fine, tick: state.tick }
          tickEvents.push(ev)
          f.recentEvents.push(ev)
        }
        car.smuggling = false
      }
      const arrEv = { type: 'caravan_arrived', factionId: f.id, caravanId: car.id, cityId: car.city, tick: state.tick }
      f.recentEvents.push(arrEv)
    }
  }

  // 2. Settle fulfillable contracts & expire overdue contracts
  settleFulfillableContracts(state, tickEvents)
  for (const ctr of state.contracts) {
    if (ctr.status === 'active' && state.tick >= ctr.deadlineTick) {
      ctr.status = 'defaulted'
      const f = state.factions[ctr.holderId]
      f.contractsDefaulted = (f.contractsDefaulted || 0) + 1
      f.contractPoints -= 90
      f.reputation = Math.max(0, f.reputation - 8)
      const ev = { type: 'contract_defaulted', factionId: f.id, contractId: ctr.id, cityId: ctr.cityId, item: ctr.item, tick: state.tick }
      tickEvents.push(ev)
      f.recentEvents.push(ev)
    } else if (ctr.status === 'open' && state.tick >= ctr.deadlineTick - 2) {
      ctr.status = 'expired'
    }
  }

  // 3. Escort upkeep
  for (const car of state.caravans) {
    if (car.escortStrength <= 0) continue
    const f = state.factions[car.factionId]
    const discount = f.upgrades?.armed_guards || 0
    const upkeep = Math.max(1, car.escortStrength * 4 - discount)
    if (f.cash >= upkeep) {
      f.cash -= upkeep
    } else {
      car.escortStrength -= 1
    }
  }

  // 4. City production, consumption, rumor decay & price recalculation
  for (const cid of state.cityOrder) {
    const city = state.cities[cid]
    for (const g of state.commodities) {
      const target = city.targetStock[g]
      let delta = 0
      if (city.produces.includes(g)) {
        delta = Math.round(3 + nextRand(state) * 3)
        city.stock[g] = Math.min(Math.round(target * 2.3), city.stock[g] + delta)
      } else if (city.consumes.includes(g)) {
        delta = Math.round(2 + nextRand(state) * 3)
        city.stock[g] = Math.max(1, city.stock[g] - delta)
      } else {
        // Gentle reversion toward target stock
        const diff = target - city.stock[g]
        city.stock[g] = Math.max(2, city.stock[g] + Math.round(diff * 0.12))
      }
      if (Math.abs(city.rumorBias[g] || 0) < 0.015) {
        city.rumorBias[g] = 0
      } else {
        city.rumorBias[g] *= 0.68
      }
    }
    computeCityPrices(state, city)
  }

  // 5. Weather blockades & macro market events
  for (const zone of Object.keys(state.weatherBlockades)) {
    if (state.weatherBlockades[zone] < state.tick) delete state.weatherBlockades[zone]
  }
  if (state.weatherZones.length && nextRand(state) < state.weatherFrequency) {
    const zone = state.weatherZones[Math.floor(nextRand(state) * state.weatherZones.length)]
    const dur = 2 + Math.floor(nextRand(state) * 3)
    state.weatherBlockades[zone] = state.tick + dur
    const ev = { type: 'weather_blockade', zone, expiresTick: state.tick + dur, tick: state.tick }
    tickEvents.push(ev)
    state.publicEvents.push(ev)
  }

  if (state.activeMarketEvent && state.tick > state.activeMarketEvent.expiresTick) {
    state.eventPriceMult[state.activeMarketEvent.item] = 1.0
    state.activeMarketEvent = null
  }
  if (!state.activeMarketEvent && state.tick > 0 && state.tick % 6 === 0) {
    const item = state.commodities[Math.floor(nextRand(state) * state.commodities.length)]
    const surge = nextRand(state) < 0.6
    state.eventPriceMult[item] = surge ? 1.24 : 0.82
    state.activeMarketEvent = {
      item,
      kind: surge ? 'demand_surge' : 'supply_glut',
      expiresTick: state.tick + 4,
    }
    const ev = { type: 'market_event', item, kind: state.activeMarketEvent.kind, tick: state.tick }
    tickEvents.push(ev)
    state.publicEvents.push(ev)
    for (const cid of state.cityOrder) computeCityPrices(state, state.cities[cid])
  }

  // Spawn fresh Guild Chartered Contracts periodically
  const openContracts = state.contracts.filter((c) => c.status === 'open').length
  if (openContracts < 4 && (state.tick % state.contractFrequency === 0 || openContracts < 2)) {
    const c = spawnGuildContract(state)
    if (c) {
      const ev = { type: 'new_charter_contract', contractId: c.id, cityId: c.cityId, item: c.item, amount: c.amount, payout: c.payout, tick: state.tick }
      state.publicEvents.push(ev)
    }
  }

  // 6. Clean expired embargoes/rumors/pacts, grow pact trust & dividends, cool heat, deliver mailbox
  state.embargoes = state.embargoes.filter((e) => e.expiresTick >= state.tick)
  state.rumors = state.rumors.filter((r) => r.expiresTick >= state.tick)
  state.pacts = state.pacts.filter((p) => p.expiresTick >= state.tick)
  for (const p of state.pacts) {
    adjustMarketTrust(state, p.a, p.b, 3)
    adjustMarketTrust(state, p.b, p.a, 3)
    const mutual = Math.min(state.trust[p.a]?.[p.b] ?? 0, state.trust[p.b]?.[p.a] ?? 0)
    if (mutual >= 25) {
      const div = mutual >= 60 ? 40 : 25
      state.factions[p.a].cash += div
      state.factions[p.b].cash += div
    }
  }
  if (state.publicEvents.length > 24) state.publicEvents = state.publicEvents.slice(-24)

  for (const fid of state.factionOrder) {
    const f = state.factions[fid]
    const coolRate = 0.15 + (f.upgrades?.shadow_ledgers || 0) * 0.15
    f.heat = Math.max(0, Number((f.heat - coolRate).toFixed(3)))
    if (f.pendingMail.length) {
      f.mailbox.push(...f.pendingMail)
      f.pendingMail = []
      if (f.mailbox.length > 14) f.mailbox = f.mailbox.slice(-14)
    }
  }

  // 7. Advance tick, handle mid-game crisis lifecycle & refresh ONLY observed cities' fog-of-war quotes
  state.tick += 1
  if (!state.crisisTriggered && state.tick >= state.crisisTriggerTick && state.tick < state.maxTicks - 2) {
    activateMarketCrisis(state, tickEvents)
  } else if (state.activeCrisis && state.tick > state.activeCrisis.endTick) {
    resolveMarketCrisis(state, tickEvents)
  }
  refreshFactionVision(state)

  return { tickEvents, done: state.tick >= state.maxTicks }
}

export function scoreWorld(state) {
  const monopolyMap = computeMonopolyScores(state)
  const standings = state.factionOrder.map((fid) => {
    const f = state.factions[fid]
    const info = computeSingleScore(state, fid, monopolyMap)
    return {
      factionId: fid,
      name: f.name,
      personality: f.personality,
      score: info.score,
      rank: 0,
      cash: f.cash,
      inventoryValue: info.inventoryValue,
      warehouseValue: info.warehouseValue,
      netWorth: info.netWorth,
      monopolyScore: info.monopolyScore,
      monopolyCount: info.monopolized.length,
      monopolized: info.monopolized,
      contractsCompleted: f.contractsCompleted,
      contractPoints: f.contractPoints,
      reputation: f.reputation,
      tradesExecuted: f.tradesExecuted,
      smugglingFines: f.smugglingFines,
      ambushesSuffered: f.ambushesSuffered,
      secretObjectiveId: info.secretEval?.id || null,
      secretObjectiveCompleted: Boolean(info.secretEval?.completed),
      secretObjectiveBonus: info.secretObjectiveBonus,
      upgradeLevels: info.upgradeLevels,
    }
  })

  standings.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    if (b.netWorth !== a.netWorth) return b.netWorth - a.netWorth
    if (b.cash !== a.cash) return b.cash - a.cash
    return a.factionId.localeCompare(b.factionId)
  })
  standings.forEach((s, i) => {
    s.rank = i + 1
  })
  const winner = standings[0]
  const runnerUp = standings[1]
  const margin = runnerUp ? winner.score - runnerUp.score : winner.score
  return {
    standings,
    winnerId: winner.factionId,
    summary: `${winner.name} (${winner.personality}) won ${state.title} with ${winner.score} pts (net worth ${winner.netWorth}, ${winner.monopolyCount} monopolies, ${winner.contractsCompleted} contracts; +${margin} over ${runnerUp?.name || 'field'}).`,
  }
}

// ============================================================================
// BASELINE CODEBASES (TypeScript doctrines + weak-worker directives)
// ============================================================================

const WEAK_BASELINE_DOCTRINE = `
const actions: ActionProposal[] = [];
const traderChoice = await ctx.delegate(
  'trader',
  'Pick a casual trading habit for this tick.',
  ['hold_cash', 'random_buy', 'dump_cargo'],
  { cash: ctx.resources.cash, tick: ctx.tick }
);
const moveChoice = await ctx.delegate(
  'caravan_master',
  'Should caravans wander or stay parked?',
  ['park_idle', 'wander_neighbor'],
  { caravans: ctx.units.length, tick: ctx.tick }
);

const nodeById: Record<string, any> = {};
for (const n of ctx.nodes) nodeById[n.id] = n;
const commodities: any[] = ctx.extra.commodities || [];
const idleCars = ctx.units.filter((u) => u.status === 'idle');

for (const car of idleCars) {
  const city = nodeById[car.city];
  if (!city) continue;
  // Naive sell regardless of profit margin
  for (const item of Object.keys(car.cargo || {})) {
    const qty = car.cargo[item] || 0;
    if (qty > 0 && (traderChoice === 'dump_cargo' || ctx.tick % 2 === 0)) {
      actions.push(ctx.act('sell', { actorId: car.id, target: city.id, item, amount: qty }));
    }
  }
  // Naive small buy of cheapest/first commodity without checking destination spread
  if (traderChoice === 'random_buy' && ctx.resources.cash > 220 && car.cargoUsed < 8 && commodities.length > 0) {
    const pick = commodities[(ctx.tick + car.id.length) % commodities.length];
    const p = (city.buyPrices && city.buyPrices[pick.id]) || 50;
    const qty = Math.min(4, Math.floor((ctx.resources.cash * 0.2) / Math.max(1, p)));
    if (qty > 0) actions.push(ctx.act('buy', { actorId: car.id, target: city.id, item: pick.id, amount: qty }));
  }
  if (moveChoice === 'wander_neighbor' && city.neighbors && city.neighbors.length > 0) {
    const open = city.neighbors.filter((nb: any) => !nb.weatherBlocked);
    if (open.length > 0) {
      const nb = open[(ctx.tick + car.id.length) % open.length];
      actions.push(ctx.act('dispatch_caravan', { actorId: car.id, to: nb.to }));
    }
  }
}
return actions.slice(0, 12);
`

function makeStrategicDoctrine(style) {
  const isMonopolist = style === 'monopolist'
  const isSmuggler = style === 'smuggler'
  const isArbitrage = style === 'arbitrage'
  const kellyScale = isArbitrage ? 1.18 : isSmuggler ? 1.1 : isMonopolist ? 1.05 : 1.0
  return `
const actions: ActionProposal[] = [];
const nodeById: Record<string, any> = {};
for (const n of ctx.nodes) nodeById[n.id] = n;
const commodities: any[] = ctx.extra.commodities || [];
const contracts: any[] = ctx.extra.contracts || [];
const embargoes: any[] = ctx.extra.embargoes || [];
const orderBook = ctx.extra.orderBook || {};
const spreadMatrix: any[] = orderBook.spreadMatrix || [];
const priceVelocity: Record<string, any> = orderBook.priceVelocity || {};
const contractYields: any[] = orderBook.contractImpliedYield || [];

const idleCars = ctx.units.filter((u) => u.status === 'idle');
const ticksLeft = ctx.maxTicks - ctx.tick;
let cash = ctx.resources.cash || 0;

// 1. Delegate high-leverage posture choices to weak specialist workers with order-book telemetry
const traderPosture = await ctx.delegate(
  'trader',
  'Select trading focus for this market tick.',
  ['arbitrage_spread', 'corner_monopoly', 'fulfill_contracts', 'liquidate_late'],
  {
    cash,
    ticksLeft,
    contracts: contracts.length,
    bestSpreadPerTick: orderBook.bestSpread ? orderBook.bestSpread.netProfitPerTick : 0,
    monopolies: (ctx.extra.monopolized || []).length,
  }
);
const secondRole = ctx.tick % 2 === 0 ? 'caravan_master' : 'broker';
const secondChoice =
  secondRole === 'caravan_master'
    ? await ctx.delegate(
        'caravan_master',
        'Select caravan logistics posture for departing convoys.',
        ['escorted_high_margin', 'smuggle_fast', 'expand_warehouse'],
        { cash, idle: idleCars.length, warehouses: ctx.resources.warehouseCount }
      )
    : await ctx.delegate(
        'broker',
        'Select guild brokerage action for this tick.',
        ['claim_contract', 'bribe_customs', 'pump_rumor', 'levy_embargo'],
        {
          cash,
          feasibleContracts: contractYields.filter((c) => c.status === 'open' && c.feasible).length,
          rivals: ctx.visibleEnemies.length,
        }
      );

const myActiveContracts = contracts.filter((c) => c.status === 'active');
const reservedForContract = (cityId: string, item: string): number => {
  let req = 0;
  for (const c of myActiveContracts) {
    if (c.item === item && c.cityId !== cityId) req += c.amount;
  }
  return req;
};

// Choose target monopoly commodity (highest base price available in world)
const sortedByValue = [...commodities].sort((a, b) => b.basePrice - a.basePrice);
const monopolyItem = sortedByValue.length > 1 ? sortedByValue[1].id : (sortedByValue[0] ? sortedByValue[0].id : 'spice');
const monopolyItem2 = sortedByValue[0] ? sortedByValue[0].id : 'relics';

// Index spreadMatrix rows by origin city for O(1) risk-adjusted net-spread-per-tick selection
const spreadsByOrigin: Record<string, any[]> = {};
for (const row of spreadMatrix) {
  if (!spreadsByOrigin[row.from]) spreadsByOrigin[row.from] = [];
  spreadsByOrigin[row.from].push(row);
}

// Helper: compute optimal risk-adjusted arbitrage trade from origin using orderBook.spreadMatrix & priceVelocity
function bestOrderBookTradeFrom(origin: any, caravanEscort: number) {
  const candidates = spreadsByOrigin[origin.id] || [];
  let best: any = null;
  for (const row of candidates) {
    if (row.weatherBlocked && secondChoice !== 'smuggle_fast' && !${isSmuggler}) continue;
    const vel = priceVelocity[row.item];
    const momentumAdj = vel ? Math.max(-6, Math.min(8, vel.avgSlope * 1.4)) : 0;
    const baseNetPerTick =
      ${isSmuggler} && (row.buyTariff >= 0.12 || row.sellTariff >= 0.12 || row.weatherBlocked)
        ? Math.max(row.smuggleNetProfitPerTick, row.netProfitPerTick)
        : caravanEscort >= 2
          ? row.escortedNetProfitPerTick
          : row.netProfitPerTick;

    let score = baseNetPerTick + momentumAdj;
    if (!row.observedDest && row.stalenessTicks > 5) score *= 0.92;
    if ((traderPosture === 'corner_monopoly' || ${isMonopolist}) && (row.item === monopolyItem || row.item === monopolyItem2)) {
      const metaG = commodities.find((g) => g.id === row.item);
      score += (metaG ? metaG.basePrice : 50) * 0.18;
    }
    for (const ctr of myActiveContracts) {
      if (ctr.item === row.item && ctr.cityId === row.to) {
        score += (ctr.strikePrice - row.buyPrice) + 48;
      }
    }
    if (!best || score > best.score) {
      best = {
        destId: row.to,
        item: row.item,
        buyP: row.buyPrice,
        sellP: row.sellPrice,
        netUnit: caravanEscort >= 2 ? row.escortedNetProfitPerUnit : row.netProfitPerUnit,
        netPerTick: baseNetPerTick,
        dist: row.travelTicks,
        risk: row.ambushRisk,
        blocked: row.weatherBlocked,
        kelly: row.kellyFraction,
        score,
      };
    }
  }
  return best;
}

// 2. Broker actions: Claim ONLY feasible, high-implied-yield contracts from orderBook.contractImpliedYield
const openYields = contractYields.filter((c) => c.status === 'open' && c.feasible && c.yieldPerTick > 10);
if (myActiveContracts.length < 2 && ticksLeft > 6 && openYields.length > 0 && (secondChoice === 'claim_contract' || traderPosture === 'fulfill_contracts' || ctx.tick <= 4)) {
  const bestCtr = openYields.find((c) => cash >= c.bond + 160 && c.ticksToDeadline >= 4);
  if (bestCtr) {
    actions.push(ctx.act('post_contract', { meta: { contractId: bestCtr.contractId } }));
    cash -= bestCtr.bond;
  }
}

// Self-post futures contract if high risk-adjusted net-spread-per-tick exists within 2 ticks
if (myActiveContracts.length < 2 && ticksLeft > 9 && cash > 450 && (secondChoice === 'claim_contract' || ${isArbitrage})) {
  for (const car of idleCars) {
    const origin = nodeById[car.city];
    if (!origin) continue;
    const trade = bestOrderBookTradeFrom(origin, car.escortStrength);
    if (trade && trade.netUnit > 14 && trade.dist <= 2) {
      const qty = Math.min(10, Math.max(5, Math.floor((cash * Math.max(0.28, Math.min(0.55, trade.kelly * ${kellyScale}))) / Math.max(1, trade.buyP))));
      const dest = nodeById[trade.destId];
      if (dest && qty >= 5 && actions.length < 10) {
        actions.push(ctx.act('post_contract', { target: dest.id, item: trade.item, amount: qty, meta: { deadlineTicks: 7 } }));
        cash -= Math.round(trade.sellP * qty * 0.12);
        break;
      }
    }
  }
}

// Bribe high-tariff hub where we have presence
if (cash > 360 && (secondChoice === 'bribe_customs' || ${isSmuggler} || ${isArbitrage})) {
  const highTariffCity = ctx.nodes.find((n) => n.observed && !n.bribeActive && n.baseTariff >= 0.12);
  if (highTariffCity && actions.length < 10) {
    actions.push(ctx.act('bribe_tariff', { target: highTariffCity.id }));
    cash -= 160;
  }
}

// Levy guild embargo against top visible rival if Monopolist or broker requests it
if (cash > 420 && (secondChoice === 'levy_embargo' || ${isMonopolist}) && ctx.visibleEnemies.length > 0 && ctx.tick >= 3 && ticksLeft > 5) {
  const rival = ctx.visibleEnemies[0];
  const myWhCity = ctx.nodes.find((n) => n.hasWarehouse);
  const already = embargoes.some((e) => e.targetId === rival.factionId);
  if (myWhCity && !already && actions.length < 10) {
    actions.push(ctx.act('embargo', { target: rival.factionId, from: myWhCity.id, item: monopolyItem }));
    cash -= 120;
  }
}

// Send diplomatic trade pact offer early to a non-embargoed rival
if (ctx.tick === 2 && ctx.visibleEnemies.length > 0 && actions.length < 11) {
  const partner = ctx.visibleEnemies[ctx.visibleEnemies.length - 1];
  actions.push(ctx.send(partner.factionId, 'Proposing reciprocal trade pact for mutual tariff stability.', 'trade_pact'));
}

// 3. Guild upgrades & warehouse expansion at strategic producer/high-spread hubs
const activeCrisis = ctx.extra.activeCrisis || null;
const secretObj = ctx.extra.secretObjective || null;
const upgs = ctx.extra.guildUpgrades || {};
const upgCosts = ctx.extra.guildUpgradeCosts || {};
const totalUpgs = (upgs.fast_wagons || 0) + (upgs.broker_network || 0) + (upgs.armed_guards || 0) + (upgs.shadow_ledgers || 0);

if (ctx.tick >= 4 && totalUpgs < 2 && ticksLeft > 8 && actions.length < 10) {
  const prefUpg: string = ${isSmuggler ? "'shadow_ledgers'" : isMonopolist ? "'fast_wagons'" : isArbitrage ? "'broker_network'" : "'broker_network'"};
  const altUpg: string = prefUpg === 'fast_wagons' ? 'armed_guards' : 'fast_wagons';
  const pickUpg = upgCosts[prefUpg] ? prefUpg : (upgCosts[altUpg] ? altUpg : null);
  const uCost = pickUpg ? upgCosts[pickUpg] : null;
  if (pickUpg && uCost && cash >= uCost + 240) {
    actions.push(ctx.act('upgrade_guild', { item: pickUpg }));
    cash -= uCost;
  }
}

const desiredWh = (secretObj && secretObj.id === 'warehouse_baron') ? 3 : (${isMonopolist} ? 4 : 3);
const whCashGate = activeCrisis && activeCrisis.id === 'royal_charter_windfall' ? 280 : 380;
if (ctx.resources.warehouseCount < desiredWh && cash > whCashGate && ticksLeft > 8 && (secondChoice === 'expand_warehouse' || ${isMonopolist} || (activeCrisis && activeCrisis.id === 'royal_charter_windfall') || ctx.tick % 4 === 0)) {
  for (const car of idleCars) {
    const c = nodeById[car.city];
    if (c && !c.hasWarehouse && (c.produces.includes(monopolyItem) || c.produces.includes(monopolyItem2) || c.produces.includes('spice') || c.produces.includes('silk') || c.produces.includes('alchemy') || c.produces.includes('relics'))) {
      actions.push(ctx.act('build_warehouse', { target: c.id }));
      cash -= (activeCrisis && activeCrisis.id === 'royal_charter_windfall') ? 130 : 180;
      break;
    }
  }
}

// 4. Sell profitable cargo using priceVelocity trend & spread bullish rumor right before large sales
for (const car of idleCars) {
  const city = nodeById[car.city];
  if (!city) continue;
  const cargoItems = Object.keys(car.cargo || {});
  for (const item of cargoItems) {
    const qty = car.cargo[item] || 0;
    if (qty <= 0) continue;
    if (reservedForContract(city.id, item) > 0 && ticksLeft > 3) continue;
    const sellP = (city.sellPrices && city.sellPrices[item]) || 0;
    const metaG = commodities.find((g) => g.id === item);
    const baseP = metaG ? metaG.basePrice : 30;
    const vel = priceVelocity[item];
    const fallingPrice = vel && vel.trend === 'falling';
    const isConsumer = (city.consumes || []).includes(item);
    const isGoodSell = isConsumer || sellP >= baseP * 1.04 || fallingPrice || ticksLeft <= 3 || traderPosture === 'liquidate_late';
    if (isGoodSell && actions.length < 10) {
      if (qty >= 6 && cash > 280 && (secondChoice === 'pump_rumor' || ${isArbitrage}) && ticksLeft > 2 && actions.length < 9) {
        actions.push(ctx.act('spread_rumor', { target: city.id, item, meta: { direction: 'shortage' } }));
        cash -= 65;
      }
      const useSmuggle = (${isSmuggler} && (city.effectiveTariff >= 0.12 || city.embargoed)) || city.embargoed;
      actions.push(ctx.act('sell', { actorId: car.id, target: city.id, item, amount: qty, meta: { smuggle: useSmuggle } }));
      cash += Math.floor(qty * sellP * 0.85);
    }
  }
}

// Liquidate warehouse stock late or when price spikes / turns downward
for (const n of ctx.nodes) {
  if (!n.hasWarehouse) continue;
  for (const item of Object.keys(n.storedCargo || {})) {
    const qty = n.storedCargo[item] || 0;
    if (qty <= 0) continue;
    const metaG = commodities.find((g) => g.id === item);
    const baseP = metaG ? metaG.basePrice : 30;
    const sellP = (n.sellPrices && n.sellPrices[item]) || 0;
    const vel = priceVelocity[item];
    if ((sellP >= baseP * 1.18 || (vel && vel.trend === 'falling' && sellP >= baseP * 1.05) || ticksLeft <= 2) && actions.length < 11) {
      actions.push(ctx.act('sell', { target: n.id, item, amount: qty }));
      cash += Math.floor(qty * sellP * 0.85);
    }
  }
}

// 5. Inventory Kelly Sizing & Risk-Adjusted Net-Spread-Per-Tick Dispatch
for (const car of idleCars) {
  if (actions.length >= 11) break;
  const origin = nodeById[car.city];
  if (!origin) continue;

  let contractDest: string | null = null;
  for (const ctr of myActiveContracts) {
    if ((car.cargo[ctr.item] || 0) >= Math.min(4, ctr.amount) && ctr.cityId !== origin.id) {
      contractDest = ctr.cityId;
      break;
    }
  }
  const trade = bestOrderBookTradeFrom(origin, car.escortStrength);
  const destId = contractDest || (trade ? trade.destId : (origin.neighbors[0] ? origin.neighbors[0].to : null));
  if (!destId) continue;

  // Buy optimal Kelly-sized cargo lot when risk-adjusted net spread is positive
  let boughtValue = 0;
  if (!contractDest && trade && (trade.netUnit > 3 || ${isMonopolist}) && ticksLeft > trade.dist && cash > trade.buyP * 2 && actions.length < 10) {
    const freeSpace = Math.max(0, car.capacity - car.cargoUsed);
    // Kelly sizing fraction bounded to [0.22, 0.78] so we scale into high-edge/low-risk spreads and throttle down on risky lanes
    const effectiveKelly = Math.max(0.22, Math.min(0.78, (trade.kelly || 0.35) * ${kellyScale} + (car.escortStrength >= 2 ? 0.12 : 0)));
    const spendBudget = Math.floor(cash * effectiveKelly);
    const maxQty = Math.min(freeSpace, Math.floor(spendBudget / Math.max(1, trade.buyP * 1.12)), (origin.stock && origin.stock[trade.item]) || 0);
    if (maxQty > 0) {
      const useSmuggle = (${isSmuggler} && (origin.effectiveTariff >= 0.12 || origin.embargoed)) || origin.embargoed;
      actions.push(ctx.act('buy', { actorId: car.id, target: origin.id, item: trade.item, amount: maxQty, meta: { smuggle: useSmuggle } }));
      boughtValue = maxQty * trade.sellP;
      cash -= Math.ceil(maxQty * trade.buyP * (useSmuggle ? 1.0 : 1.12));
    }
  }

  // EV-positive escort hiring: hire when expected bandit loss saved exceeds escort cost
  const nbEdge = (origin.neighbors || []).find((nb: any) => nb.to === destId);
  const routeRisk = trade ? trade.risk : (nbEdge ? nbEdge.banditRisk : 0.16);
  const pirateCrisis = activeCrisis && activeCrisis.id === 'pirate_armada_blockade';
  const expectedLossSaved = boughtValue * routeRisk * 0.32 * 0.34;
  const wantEscort = (secondChoice === 'escorted_high_margin' || expectedLossSaved >= 24 || routeRisk >= 0.16 || pirateCrisis) ? 2 : 1;
  if (car.escortStrength < wantEscort && (expectedLossSaved >= 18 || routeRisk >= 0.13 || pirateCrisis) && cash > 220 && ticksLeft > 4 && actions.length < 11) {
    actions.push(ctx.act('hire_escort', { actorId: car.id, amount: 1 }));
    cash -= 45;
  }

  // Dispatch caravan toward destination
  const smuggleRoute = Boolean((secondChoice === 'smuggle_fast' || ${isSmuggler}) && ((nbEdge && nbEdge.weatherBlocked) || (nbEdge && nbEdge.distance >= 2 && nbEdge.smugglerPath)));
  if (ticksLeft > 1 && actions.length < 12) {
    actions.push(ctx.act('dispatch_caravan', { actorId: car.id, to: destId, meta: { smuggle: smuggleRoute } }));
  }
}

// Monopolist bonus: use local warehouse factor to stockpile monopoly item when cheap
if (${isMonopolist} && cash > 350 && ticksLeft > 3 && actions.length < 12) {
  for (const n of ctx.nodes) {
    if (!n.hasWarehouse) continue;
    const item = n.produces.includes(monopolyItem) ? monopolyItem : (n.produces.includes(monopolyItem2) ? monopolyItem2 : null);
    if (!item) continue;
    const buyP = (n.buyPrices && n.buyPrices[item]) || 80;
    const free = Math.max(0, n.warehouseCapacity - n.storedUsed);
    const qty = Math.min(free, 8, Math.floor((cash * 0.35) / Math.max(1, buyP * 1.1)), (n.stock && n.stock[item]) || 0);
    if (qty >= 2) {
      actions.push(ctx.act('buy', { target: n.id, item, amount: qty, meta: { toWarehouse: true } }));
      break;
    }
  }
}

return actions.slice(0, 12);
`
}

const DIRECTIVES_BY_STYLE = {
  weak_baseline: {
    trader:
      'Maybe think about all the possible markets across every region and consider waiting or holding cash or doing a random buy whenever you feel uncertain, avoiding complicated spread math and never rushing into anything too ambitious while keeping options open across every commodity in the world and pondering distant rumors without committing to any single strong priority.',
    caravan_master:
      'Consider whether parking idle might save trouble or whether wandering to some nearby neighbor is fine; do not worry too much about escorts or warehouses or long plans.',
    broker: 'Wait and watch what other houses do; avoid spending gold on bonds or bribes unless absolutely obvious.',
  },
  balanced: {
    trader:
      'Always prioritize arbitrage_spread and favor fulfill_contracts when charter premiums exceed local margins. Avoid liquidate_late until final 3 ticks.',
    caravan_master:
      'Prioritize escorted_high_margin on bandit routes and focus expand_warehouse at luxury producers. Never neglect route security.',
    broker:
      'Always prioritize claim_contract on deliverable charters and prefer bribe_customs at high-tariff hubs. Avoid waste.',
  },
  arbitrage: {
    trader:
      'Always prioritize arbitrage_spread for maximum gold per travel tick. Favor fulfill_contracts when aligned with route. Avoid corner_monopoly dead stock.',
    caravan_master:
      'Prioritize escorted_high_margin to protect dense spice, silk, and alchemy loads. Focus expand_warehouse at hub junctions.',
    broker:
      'Prioritize bribe_customs to slash port tariffs and favor pump_rumor right before selling large loads. Also favor claim_contract.',
  },
  monopolist: {
    trader:
      'Always prioritize corner_monopoly on top luxury commodities to capture monopoly bonuses. Favor fulfill_contracts second. Avoid liquidate_late early.',
    caravan_master:
      'Always prioritize expand_warehouse at producer citadels for permanent live vision and storage. Prefer escorted_high_margin.',
    broker:
      'Prioritize levy_embargo against leading rivals in our hubs and favor pump_rumor to drive prices up. Avoid pass.',
  },
  smuggler: {
    trader:
      'Always prioritize arbitrage_spread across high-tariff and embargoed ports. Favor fulfill_contracts for fast liquidity.',
    caravan_master:
      'Always prioritize smuggle_fast to cut travel time and slip past weather blockades and tollgates. Favor escorted_high_margin on cove trails.',
    broker:
      'Prioritize bribe_customs to suppress inspection heat and favor pump_rumor before major dumps. Favor claim_contract.',
  },
}

const STRATEGY_BY_STYLE = {
  weak_baseline: '# Weak Baseline Playbook\nPassive, uncoordinated trading without spread calculation, warehouse expansion, or contract planning.',
  balanced: '# Balanced Merchant House\nCombines cross-city arbitrage, escorted convoys, strategic warehouses, and reliable charter fulfillment.',
  arbitrage: '# High-Velocity Arbitrageur\nMaximizes profit per travel tick via tariff bribes, pre-sale shortage rumors, and fast contract loops.',
  monopolist: '# Commodity Cartel Monopolist\nLocks down high-value producer cities with warehouses, stockpiles supply for monopoly bonuses, and embargoes rivals.',
  smuggler: '# Smuggler Baron\nBypasses high crown tariffs and weather blockades via covert routes, customs bribes, and opportunistic rumors.',
}

export function baselineCodebase(worldSpec, factionId, style = 'balanced') {
  const key = DIRECTIVES_BY_STYLE[style] ? style : 'balanced'
  return {
    doctrine: key === 'weak_baseline' ? WEAK_BASELINE_DOCTRINE : makeStrategicDoctrine(key),
    directives: { ...DIRECTIVES_BY_STYLE[key] },
    strategy: STRATEGY_BY_STYLE[key],
  }
}
