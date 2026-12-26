// Engine Family #1: Grand Strategy Hex (Continental Empires, Supply Lines, Treaties & Betrayal)
// Implements the unified self-play arena contract (`core/contract.mjs`).
import { hashString, makeRng } from '../core/contract.mjs'

export const FAMILY_ID = 'grand-strategy-hex'

export const FAMILY_META = {
  id: FAMILY_ID,
  title: 'Grand Strategy Hex',
  genre: '4X Continental Strategy',
  description:
    'Continental empires contend across hex-region maps with BFS supply lines, fortified chokepoints, seasonal weather hazards, diplomatic pacts, espionage, and betrayal.',
  mechanics: [
    'hex-region territory graph with 7 terrain types (plains, mountains, river-crossing, fortress, port, capital, ruin)',
    'BFS supply-line connectivity from capitals, forward depots, and maritime port links with cut-off attrition',
    'simultaneous multi-front combat with terrain, fortification, supply, morale, and betrayal-surprise modifiers',
    'three-resource war economy (gold, food, iron) with seasonal storms and army food upkeep',
    'strict fog-of-war with adjacent sight, allied intel sharing, and active spymaster scouting',
    'diplomatic mailbox, renewable pacts, living trust/grudge memory, and high-stakes pact betrayal',
    'mid-game emergent story crises (ruin awakenings, great river freezes, mercenary free-company auctions)',
    'private faction secret secondary objectives and compounding mid-match doctrine research',
  ],
  roles: ['marshal', 'quartermaster', 'envoy', 'spymaster'],
}

const DOCTRINE_CATALOG = {
  siege_craft: {
    id: 'siege_craft',
    name: 'Siege Craft',
    description: '+10% attack power/level vs fortified, mountain & crossing nodes; Lv2 ignores 1 fort level.',
    maxLevel: 2,
    costs: [
      { gold: 22, iron: 12 },
      { gold: 34, iron: 20 },
    ],
  },
  logistics_corps: {
    id: 'logistics_corps',
    name: 'Logistics Corps',
    description: '-20% food upkeep/level, -30% unsupplied attrition/level, +5 emergency convoy reinforcement.',
    maxLevel: 2,
    costs: [
      { gold: 22, iron: 12 },
      { gold: 34, iron: 20 },
    ],
  },
  shadow_network: {
    id: 'shadow_network',
    name: 'Shadow Network',
    description: 'Scouts last +3 ticks/level and cost -3 gold/level; Lv2 grants +10% defense vs betrayal/ambush.',
    maxLevel: 2,
    costs: [
      { gold: 20, iron: 10 },
      { gold: 30, iron: 18 },
    ],
  },
  war_economy: {
    id: 'war_economy',
    name: 'War Economy',
    description: '+15% gold, food, and iron harvest yield from supplied territories per level.',
    maxLevel: 2,
    costs: [
      { gold: 22, iron: 12 },
      { gold: 34, iron: 20 },
    ],
  },
}

const HEX_CRISIS_CATALOG = [
  {
    id: 'imperial_ruin_awakening',
    title: 'Imperial Succession Ruin Awakening',
    description:
      'Ancient imperial vaults stir across every relic ruin: relic territories double gold/iron yields and award +5 crisis VP/tick plus morale surges to occupying armies.',
    duration: 6,
  },
  {
    id: 'great_river_freeze',
    title: 'The Great River Freeze',
    description:
      'A sudden deep freeze turns rivers into iron-hard highways: river-crossing attack penalties vanish and temporary ice-bridge corridors open across the front!',
    duration: 6,
  },
  {
    id: 'mercenary_free_company',
    title: 'Mercenary Free-Company Auction',
    description:
      'Veteran Free Companies arrive for hire: recruit with meta.mercenary=true using gold only (25% cheaper) for 94-morale veterans; the top bidder wins a bonus veteran host!',
    duration: 6,
  },
]

const TERRAIN_INFO = {
  plains: { def: 1.0, gold: 4, food: 7, iron: 2, defaultGarrison: 12, startFort: 0 },
  mountains: { def: 1.45, gold: 3, food: 2, iron: 7, defaultGarrison: 18, startFort: 0 },
  'river-crossing': { def: 1.25, gold: 6, food: 5, iron: 3, defaultGarrison: 16, startFort: 0 },
  fortress: { def: 1.55, gold: 4, food: 3, iron: 6, defaultGarrison: 22, startFort: 1 },
  port: { def: 1.15, gold: 8, food: 5, iron: 2, defaultGarrison: 15, startFort: 0 },
  capital: { def: 1.5, gold: 10, food: 8, iron: 6, defaultGarrison: 26, startFort: 1 },
  ruin: { def: 1.3, gold: 7, food: 2, iron: 5, defaultGarrison: 24, startFort: 0 },
}

const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter']

// Handcrafted topology templates: each node has [name, q, r, terrain, flags?]
// Edges are built from hex adjacency plus explicit strategic corridors (sea lanes, bridges, passes)
// so every world has genuine chokepoints, flanks, and unique geography (16–24 territories).
const MAP_TEMPLATES = {
  heartland: {
    nodes: [
      ['Solspire Seat', 0, 0, 'ruin', { relic: true }],
      ['Northgate Bastion', 0, -1, 'fortress'],
      ['Eastford Bridge', 1, 0, 'river-crossing'],
      ['Southmarch Keep', 0, 1, 'fortress'],
      ['Westbridge Crossing', -1, 0, 'river-crossing'],
      ['Aurelian Crown', -2, -1, 'capital', { startFaction: 0 }],
      ['Goldfield Plains', -1, -1, 'plains', { startFaction: 0 }],
      ['Timber Watch', -2, 0, 'plains'],
      ['Ironmarch Hold', 2, -2, 'capital', { startFaction: 1 }],
      ['Anvil Ridge', 1, -1, 'mountains', { startFaction: 1 }],
      ['Cinder Pass', 2, -1, 'mountains'],
      ['Redspear Camp', 2, 1, 'capital', { startFaction: 2 }],
      ['Bloodgrass Steppe', 1, 1, 'plains', { startFaction: 2 }],
      ['Ashen Ford', 2, 0, 'plains'],
      ['Silverleaf Spire', -2, 2, 'capital', { startFaction: 3 }],
      ['Willow Basin', -1, 1, 'plains', { startFaction: 3 }],
      ['Mist Port', -2, 1, 'port'],
      ['Crown Quarry', 0, -2, 'mountains'],
      ['Sunlit Flats', 0, 2, 'plains'],
      ['Old Watch Ruin', 1, -2, 'ruin', { relic: true }],
    ],
    extraEdges: [
      [16, 13],
      [7, 16],
      [17, 6],
      [18, 12],
    ],
  },
  estuaries: {
    nodes: [
      ['Tidal Seat', -3, 0, 'capital', { startFaction: 0 }],
      ['Oyster Flats', -2, 0, 'plains', { startFaction: 0 }],
      ['North Bay Port', -2, -1, 'port'],
      ['Upper Bridge', -1, -1, 'river-crossing'],
      ['Central Delta Isle', 0, 0, 'ruin', { relic: true }],
      ['Lower Bridge', -1, 1, 'river-crossing'],
      ['East Causeway', 1, 0, 'river-crossing'],
      ['Ironbridge Keep', 2, -2, 'capital', { startFaction: 1 }],
      ['Timber Shore', 1, -1, 'plains', { startFaction: 1 }],
      ['Highland Spur', 0, -2, 'mountains'],
      ['Estuary Gate', 1, -2, 'fortress'],
      ['Saltmarsh Keep', 2, 1, 'capital', { startFaction: 2 }],
      ['Reed Fen', 1, 1, 'plains', { startFaction: 2 }],
      ['Sluice Bastion', 0, 1, 'fortress'],
      ['Golden Quay', -2, 2, 'capital', { startFaction: 3 }],
      ['Silt Meadows', -1, 2, 'plains', { startFaction: 3 }],
      ['South Harbor', 0, 2, 'port'],
      ['Beacon Port', 2, 0, 'port'],
      ['Sunken Lock', 0, -1, 'ruin', { relic: true }],
      ['Floodplain Watch', -1, 0, 'plains'],
    ],
    extraEdges: [
      [2, 17],
      [16, 17],
      [2, 16],
    ],
  },
  obsidian: {
    nodes: [
      ['Basalt Throne', -2, 0, 'capital', { startFaction: 0 }],
      ['Slag Terrace', -1, 0, 'fortress', { startFaction: 0 }],
      ['West Ridge', -2, 1, 'mountains'],
      ['North Spire', -1, -1, 'mountains'],
      ['Caldera Vault', 0, 0, 'ruin', { relic: true }],
      ['Ash Bridge', 0, -1, 'river-crossing'],
      ['Obsidian Gate', 1, -1, 'fortress'],
      ['Frostfang Hold', 2, -2, 'capital', { startFaction: 1 }],
      ['Glacier Crag', 1, -2, 'mountains', { startFaction: 1 }],
      ['Rime Pass', 2, -1, 'mountains'],
      ['Sulfur Basin', 1, 0, 'plains'],
      ['Magma Forge', 0, 1, 'ruin', { relic: true }],
      ['Amber Spire', 1, 2, 'capital', { startFaction: 2 }],
      ['Gilded Vale', 0, 2, 'plains', { startFaction: 2 }],
      ['South Bastion', 1, 1, 'fortress'],
      ['Cinder Fields', -1, 1, 'plains'],
      ['Shale Harbor', -1, 2, 'port'],
      ['Volcanic Spur', 2, 0, 'mountains'],
    ],
    extraEdges: [
      [2, 16],
      [9, 17],
      [3, 8],
    ],
  },
  archipelago: {
    nodes: [
      ['Corsair Cove', -3, 1, 'capital', { startFaction: 0 }],
      ['Black Reef Port', -2, 1, 'port', { startFaction: 0 }],
      ['West Atoll', -2, 0, 'plains'],
      ['Gale Shoal', -1, 0, 'port'],
      ['Coral Citadel', -1, -2, 'capital', { startFaction: 1 }],
      ['Pearl Haven', 0, -2, 'port', { startFaction: 1 }],
      ['North Cay', -1, -1, 'plains'],
      ['Sunken Sanctuary', 0, 0, 'ruin', { relic: true }],
      ['Beacon Spire', 2, -2, 'capital', { startFaction: 2 }],
      ['Lantern Port', 2, -1, 'port', { startFaction: 2 }],
      ['Cliff Watch', 1, -1, 'fortress'],
      ['Pelagic Crown', 2, 1, 'capital', { startFaction: 3 }],
      ['Azure Dock', 1, 1, 'port', { startFaction: 3 }],
      ['Tide Fortress', 1, 0, 'fortress'],
      ['Deep Vault', 0, 1, 'ruin', { relic: true }],
      ['Emerald Isle', 0, -1, 'plains'],
      ['Driftwood Key', -1, 1, 'plains'],
      ['Storm Rock', -1, 2, 'mountains'],
      ['South Anchorage', 0, 2, 'port'],
      ['Shark Strait', 1, -2, 'river-crossing'],
      ['East Barrier', 2, 0, 'mountains'],
      ['Shoal Watch', -2, 2, 'fortress'],
    ],
    extraEdges: [
      [1, 3],
      [3, 5],
      [5, 9],
      [9, 12],
      [12, 18],
      [18, 1],
      [3, 12],
    ],
  },
  steppe: {
    nodes: [
      ['Sunrider Ordu', -2, -1, 'capital', { startFaction: 0 }],
      ['Red Grass', -1, -1, 'plains', { startFaction: 0 }],
      ['Wind Flats', -2, 0, 'plains'],
      ['Caravan Oasis', 2, -2, 'capital', { startFaction: 1 }],
      ['Salt Springs', 1, -1, 'plains', { startFaction: 1 }],
      ['Silk Ford', 0, -1, 'river-crossing'],
      ['Dustwall Keep', 2, 1, 'capital', { startFaction: 2 }],
      ['Hardpan Downs', 1, 1, 'plains', { startFaction: 2 }],
      ['Redoubt Hill', 1, 0, 'fortress'],
      ['Ochre Tent', -2, 2, 'capital', { startFaction: 3 }],
      ['Dry Creek', -1, 1, 'plains', { startFaction: 3 }],
      ['Sunken Well', 0, 0, 'ruin', { relic: true }],
      ['Horizon Plain', -1, 0, 'plains'],
      ['Vulture Crag', 0, 1, 'mountains'],
      ['North Steppe', 0, -2, 'plains'],
      ['East Barrens', 2, 0, 'plains'],
      ['South Mirage', 0, 2, 'plains'],
      ['Old Kurgan', -1, 2, 'ruin', { relic: true }],
      ['Border Watch', 1, -2, 'fortress'],
      ['West Crossing', -2, 1, 'river-crossing'],
    ],
    extraEdges: [
      [2, 19],
      [14, 18],
      [15, 7],
    ],
  },
  citadel_ring: {
    nodes: [
      ['Starforge Core', 0, 0, 'ruin', { relic: true }],
      ['Inner North Keep', 0, -1, 'fortress'],
      ['Inner NE Vault', 1, -1, 'ruin', { relic: true }],
      ['Inner SE Keep', 1, 0, 'fortress'],
      ['Inner South Ford', 0, 1, 'river-crossing'],
      ['Inner SW Vault', -1, 1, 'ruin', { relic: true }],
      ['Inner NW Keep', -1, 0, 'fortress'],
      ['Ivory Bastion', 0, -3, 'capital', { startFaction: 0 }],
      ['Chalk Downs', 0, -2, 'plains', { startFaction: 0 }],
      ['Velvet Court', 3, -2, 'capital', { startFaction: 1 }],
      ['Rose Gardens', 2, -2, 'plains', { startFaction: 1 }],
      ['Cinder Legion', 2, 1, 'capital', { startFaction: 2 }],
      ['Soot Plains', 2, 0, 'plains', { startFaction: 2 }],
      ['Cobalt March', -1, 3, 'capital', { startFaction: 3 }],
      ['Blue River', -1, 2, 'river-crossing', { startFaction: 3 }],
      ['Ashen Vanguard', -3, 1, 'capital', { startFaction: 4 }],
      ['Ash Heath', -2, 1, 'plains', { startFaction: 4 }],
      ['North Ridge', 1, -2, 'mountains'],
      ['East Harbor', 2, -1, 'port'],
      ['South Harbor', 1, 1, 'port'],
      ['South Plains', 0, 2, 'plains'],
      ['West Ridge', -2, 2, 'mountains'],
      ['NW Pass', -2, 0, 'mountains'],
      ['NW Fields', -1, -1, 'plains'],
    ],
    extraEdges: [
      [18, 19],
      [7, 23],
      [9, 18],
      [11, 19],
      [13, 20],
      [15, 22],
    ],
  },
  frostmire: {
    nodes: [
      ['Hearthguard Keep', -2, 1, 'capital', { startFaction: 0 }],
      ['Warm Springs', -1, 1, 'plains', { startFaction: 0 }],
      ['Ice Wall', -2, 0, 'fortress'],
      ['Frozen Crossing', -1, 0, 'river-crossing'],
      ['Geothermal Vault', 0, 0, 'ruin', { relic: true }],
      ['Glacial Hold', 1, -2, 'capital', { startFaction: 1 }],
      ['Rime Ridge', 0, -1, 'mountains', { startFaction: 1 }],
      ['Snowdrift Pass', 1, -1, 'mountains'],
      ['Pinewood Hall', 2, 1, 'capital', { startFaction: 2 }],
      ['Timber Bog', 1, 1, 'plains', { startFaction: 2 }],
      ['East Ice Bridge', 1, 0, 'river-crossing'],
      ['Frost Port', -1, -1, 'port'],
      ['Thaw Port', 2, 0, 'port'],
      ['Sunken Hearth', 0, 1, 'ruin', { relic: true }],
      ['Mire Watch', 0, 2, 'fortress'],
      ['White Barrens', -1, 2, 'plains'],
      ['North Crag', 0, -2, 'mountains'],
      ['Black Fen', 1, 2, 'plains'],
    ],
    extraEdges: [
      [11, 12],
      [16, 11],
      [14, 17],
    ],
  },
  corridor: {
    nodes: [
      ['West Amber Port', -4, 1, 'capital', { startFaction: 0 }],
      ['Quay Flats', -3, 1, 'port', { startFaction: 0 }],
      ['West Tollgate', -2, 1, 'fortress'],
      ['Silk Oasis', -1, 0, 'plains'],
      ['Central Caravanserai', 0, 0, 'ruin', { relic: true }],
      ['River Toll', 1, 0, 'river-crossing'],
      ['East Tollgate', 2, -1, 'fortress'],
      ['Vault of Kael', 3, -1, 'capital', { startFaction: 2 }],
      ['High Mine', 2, -2, 'mountains', { startFaction: 2 }],
      ['Dune Camp', 0, -2, 'capital', { startFaction: 1 }],
      ['Sand Ridge', 0, -1, 'plains', { startFaction: 1 }],
      ['North Pass', 1, -1, 'mountains'],
      ['Meridian Court', 0, 2, 'capital', { startFaction: 3 }],
      ['Green Wadi', 0, 1, 'plains', { startFaction: 3 }],
      ['South Ford', -1, 1, 'river-crossing'],
      ['Amber Vault', 1, 1, 'ruin', { relic: true }],
      ['North Dunes', -1, -1, 'plains'],
      ['Salt Flats', -2, 0, 'plains'],
      ['East Harbor', 2, 0, 'port'],
      ['South Spire', -2, 2, 'mountains'],
    ],
    extraEdges: [
      [1, 18],
      [0, 17],
      [7, 18],
    ],
  },
  peninsula: {
    nodes: [
      ['Ironclad Bastion', -3, 1, 'capital', { startFaction: 0 }],
      ['West Bay', -2, 1, 'port', { startFaction: 0 }],
      ['Anvil Neck', -1, 1, 'fortress'],
      ['Blood Isthmus', 0, 0, 'fortress'],
      ['Sunken Crown', 0, 1, 'ruin', { relic: true }],
      ['Crimson Dock', 2, -2, 'capital', { startFaction: 1 }],
      ['Red Cove', 1, -1, 'port', { startFaction: 1 }],
      ['North Cliff', 0, -1, 'mountains'],
      ['Verdigris Hall', 2, 1, 'capital', { startFaction: 2 }],
      ['Copper Bridge', 1, 1, 'river-crossing', { startFaction: 2 }],
      ['East Plain', 1, 0, 'plains'],
      ['North Reach', -1, 0, 'plains'],
      ['Sea Watch', -2, 0, 'port'],
      ['Tidal Crossing', 2, 0, 'river-crossing'],
      ['South Cape', 1, 2, 'port'],
      ['Breakwater Ruin', -1, 2, 'ruin', { relic: true }],
    ],
    extraEdges: [
      [1, 14],
      [12, 6],
      [6, 14],
    ],
  },
  basin: {
    nodes: [
      ['Heart Temple', 0, 0, 'ruin', { relic: true }],
      ['North Meadow', 0, -1, 'plains'],
      ['East Brook', 1, -1, 'river-crossing'],
      ['SE Orchard', 1, 0, 'plains'],
      ['South Glade', 0, 1, 'plains'],
      ['SW Brook', -1, 1, 'river-crossing'],
      ['West Grove', -1, 0, 'plains'],
      ['Emerald Seat', -2, -1, 'capital', { startFaction: 0 }],
      ['Moss Hills', -1, -1, 'plains', { startFaction: 0 }],
      ['Thornwall Keep', 1, -3, 'capital', { startFaction: 1 }],
      ['Briar Ridge', 1, -2, 'fortress', { startFaction: 1 }],
      ['Wildhunt Camp', 3, -1, 'capital', { startFaction: 2 }],
      ['Stag Run', 2, -1, 'plains', { startFaction: 2 }],
      ['Rivercrown', 1, 2, 'capital', { startFaction: 3 }],
      ['Ford Gate', 1, 1, 'river-crossing', { startFaction: 3 }],
      ['Dawnspire', -2, 2, 'capital', { startFaction: 4 }],
      ['Sun Slope', -1, 2, 'plains', { startFaction: 4 }],
      ['North Shrine', 0, -2, 'ruin', { relic: true }],
      ['East Crag', 2, 0, 'mountains'],
      ['SE Watch', 2, 1, 'fortress'],
      ['South Shrine', 0, 2, 'ruin', { relic: true }],
      ['West Watch', -2, 1, 'fortress'],
      ['West Crag', -2, 0, 'mountains'],
      ['Basin Port', 2, -2, 'port'],
    ],
    extraEdges: [
      [7, 22],
      [9, 17],
      [11, 23],
      [13, 19],
      [15, 21],
    ],
  },
  sanity_crucible: {
    nodes: [
      ['Crown North', 0, 0, 'ruin', { relic: true }],
      ['Crown South', 0, 1, 'ruin', { relic: true }],
      ['Northwatch Hold', 0, -2, 'capital', { startFaction: 0 }],
      ['North Approach', 0, -1, 'fortress', { startFaction: 0 }],
      ['Eastmarch Hold', 2, -1, 'capital', { startFaction: 1 }],
      ['East Approach', 1, -1, 'fortress', { startFaction: 1 }],
      ['Southhold Keep', 0, 3, 'capital', { startFaction: 2 }],
      ['South Approach', 0, 2, 'fortress', { startFaction: 2 }],
      ['Westleague Hold', -2, 1, 'capital', { startFaction: 3 }],
      ['West Approach', -1, 1, 'fortress', { startFaction: 3 }],
      ['NW Bridge', -1, 0, 'river-crossing'],
      ['NE Bridge', 1, 0, 'river-crossing'],
      ['SE Bridge', 1, 1, 'river-crossing'],
      ['SW Bridge', -1, 2, 'river-crossing'],
      ['NW Plains', -1, -1, 'plains'],
      ['NE Plains', 2, 0, 'plains'],
      ['SE Plains', 1, 2, 'plains'],
      ['SW Plains', -2, 2, 'plains'],
    ],
    extraEdges: [
      [2, 14],
      [4, 15],
      [6, 16],
      [8, 17],
      [14, 10],
      [15, 11],
      [16, 12],
      [17, 13],
    ],
  },
  eclipse: {
    nodes: [
      ['Solar Relic', 0, 0, 'ruin', { relic: true }],
      ['Umbral Relic', 1, 0, 'ruin', { relic: true }],
      ['Eclipse Bridge', 0, 1, 'river-crossing'],
      ['Sunward Bastion', 0, -1, 'fortress'],
      ['Shadow Bastion', 1, -1, 'fortress'],
      ['Solar Imperium', -2, -2, 'capital', { startFaction: 0 }],
      ['Aurelia Fields', -1, -2, 'plains', { startFaction: 0 }],
      ['Umbral Pact', 3, -2, 'capital', { startFaction: 1 }],
      ['Dusk Harbor', 2, -2, 'port', { startFaction: 1 }],
      ['Dreadforge', 3, 0, 'capital', { startFaction: 2 }],
      ['Iron Crag', 2, 0, 'mountains', { startFaction: 2 }],
      ['Bastion of Dawn', 0, 3, 'capital', { startFaction: 3 }],
      ['Dawn Plains', 0, 2, 'plains', { startFaction: 3 }],
      ['Astral Freeholds', -3, 2, 'capital', { startFaction: 4 }],
      ['Star Port', -2, 2, 'port', { startFaction: 4 }],
      ['NW Crossing', -1, -1, 'river-crossing'],
      ['North Crag', 0, -2, 'mountains'],
      ['NE Pass', 2, -1, 'mountains'],
      ['SE Crossing', 2, 1, 'river-crossing'],
      ['East Flats', 1, 1, 'plains'],
      ['South Port', 1, 2, 'port'],
      ['SW Bastion', -1, 2, 'fortress'],
      ['West Flats', -1, 1, 'plains'],
      ['West Harbor', -2, 0, 'port'],
    ],
    extraEdges: [
      [8, 20],
      [20, 14],
      [14, 23],
      [23, 8],
      [5, 23],
      [7, 17],
      [9, 18],
      [11, 20],
      [13, 22],
    ],
  },
}

export const WORLDS = [
  {
    id: 'hex-01-iron-crown-heartland',
    title: 'The Shattered Heartland',
    story:
      'Four successor kingdoms march on the ruined Imperial Seat of Solspire across fertile plains ringed by fortified passes.',
    objective: 'Seize Solspire Seat and expand a supplied continental empire while outmaneuvering rival claimants.',
    victoryType: 'imperial_seat',
    template: 'heartland',
    maxTicks: 28,
    split: 'train',
    stormInterval: 6,
    stormTerrains: ['plains', 'river-crossing'],
    factions: [
      { id: 'aurelia', name: 'Aurelian Crown', personality: 'Disciplined imperial heirs valuing logistics and steady conquest.', style: 'balanced' },
      { id: 'ironmarch', name: 'Ironmarch Wardens', personality: 'Mountain-forged bastion builders who grind foes against stone.', style: 'fortress' },
      { id: 'redspear', name: 'Redspear Horde', personality: 'Relentless vanguard raiders seeking rapid encirclements.', style: 'aggressive' },
      { id: 'silverleaf', name: 'Silverleaf League', personality: 'Cunning merchant diplomats who strike alliances to isolate rivals.', style: 'diplomatic' },
    ],
  },
  {
    id: 'hex-02-twin-estuaries',
    title: 'Twin Estuaries of Vael',
    story:
      'Navigable river estuaries split the rich delta into fortified pockets linked by narrow bridges and monsoon-swept ports.',
    objective: 'Dominate the river crossings and coastal ports to control trade gold and choke rival supply chains.',
    victoryType: 'trade_hegemony',
    template: 'estuaries',
    maxTicks: 28,
    split: 'train',
    stormInterval: 5,
    stormTerrains: ['river-crossing', 'port'],
    factions: [
      { id: 'tidal', name: 'Tidal Compact', personality: 'Maritime negotiators leveraging port relays and mutual pacts.', style: 'diplomatic' },
      { id: 'bridgebreak', name: 'Bridgebreakers', personality: 'Shock engineers eager to storm crossings before fortresses rise.', style: 'aggressive' },
      { id: 'saltmarsh', name: 'Saltmarsh Barony', personality: 'Tenacious marsh lords who turn every bridgehead into a killzone.', style: 'fortress' },
      { id: 'estuary', name: 'Golden Estuary', personality: 'Balanced river-princes combining trade wealth with disciplined levies.', style: 'balanced' },
    ],
  },
  {
    id: 'hex-03-obsidian-passes',
    title: 'The Obsidian Passes',
    story:
      'Three alpine powers lock horns over iron-rich volcanic passes and ancient caldera vaults where attrition kills careless armies.',
    objective: 'Claim the obsidian fortresses and caldera vaults while starving opposing mountain garrisons.',
    victoryType: 'iron_dominion',
    template: 'obsidian',
    maxTicks: 30,
    split: 'train',
    stormInterval: 6,
    stormTerrains: ['mountains', 'ruin'],
    factions: [
      { id: 'basalt', name: 'Basalt Citadels', personality: 'Unshakeable stone wardens who fortify every pass.', style: 'fortress' },
      { id: 'frostfang', name: 'Frostfang Clans', personality: 'Fierce highlanders launching sudden ridge assaults.', style: 'aggressive' },
      { id: 'ambercon', name: 'Amber Conclave', personality: 'Calculating alchemist-generals balancing iron output and timing.', style: 'balanced' },
    ],
  },
  {
    id: 'hex-04-sunken-archipelago',
    title: 'The Sunken Archipelago',
    story:
      'Scattered island realms project naval supply across port sea-lanes to plunder sunken coral sanctuaries.',
    objective: 'Maintain unbroken port supply networks and secure the Sunken Sanctuary and Deep Vault relics.',
    victoryType: 'relic_dominance',
    template: 'archipelago',
    maxTicks: 30,
    split: 'train',
    stormInterval: 5,
    stormTerrains: ['port'],
    factions: [
      { id: 'corsair', name: 'Corsair Synod', personality: 'Bold sea-raiders seizing exposed harbors and relics.', style: 'aggressive' },
      { id: 'coral', name: 'Coral Thalassocracy', personality: 'Maritime diplomats securing peaceful sea-lanes while hoarding relics.', style: 'diplomatic' },
      { id: 'beacon', name: 'Beacon Wardens', personality: 'Lighthouse garrison commanders guarding sea chokepoints.', style: 'fortress' },
      { id: 'pelagic', name: 'Pelagic Crown', personality: 'Adaptive fleet marshals shifting between trade and naval landings.', style: 'balanced' },
    ],
  },
  {
    id: 'hex-05-crimson-steppe',
    title: 'The Crimson Steppe',
    story:
      'Vast windswept grasslands offer few walls and fragile supply lines, rewarding decisive maneuvers and rapid encirclement.',
    objective: 'Conquer open steppe territories, crush rival armies in the field, and protect your own caravan lines.',
    victoryType: 'conquest',
    template: 'steppe',
    maxTicks: 26,
    split: 'train',
    stormInterval: 5,
    stormTerrains: ['plains'],
    factions: [
      { id: 'sunrider', name: 'Sunrider Khanate', personality: 'Swift steppe conquerors thriving on momentum and shock.', style: 'aggressive' },
      { id: 'caravan', name: 'Steppe Caravaners', personality: 'Shrewd pact-brokers trading security for border expansion.', style: 'diplomatic' },
      { id: 'dustwall', name: 'Dustwall Garrison', personality: 'Disciplined frontier engineers anchoring the steppe with redoubts.', style: 'fortress' },
      { id: 'ochre', name: 'Ochre Banner', personality: 'Pragmatic horse-lords balancing depots and rapid thrusts.', style: 'balanced' },
    ],
  },
  {
    id: 'hex-06-citadel-ring',
    title: 'Ring of Five Citadels',
    story:
      'Five fortress-states encircle a shattered inner ring of star-forged ruins where alliances are vital—and temporary.',
    objective: 'Break into the Starforge Core and outscore four rival citadels through shrewd pacts and timed assaults.',
    victoryType: 'imperial_seat',
    template: 'citadel_ring',
    maxTicks: 32,
    split: 'train',
    stormInterval: 7,
    stormTerrains: ['ruin', 'plains'],
    factions: [
      { id: 'ivory', name: 'Ivory Bastion', personality: 'Methodical siege-masters holding formidable walls.', style: 'fortress' },
      { id: 'velvet', name: 'Velvet Court', personality: 'Silver-tongued schemers who build coalitions against the leader.', style: 'diplomatic' },
      { id: 'cinder', name: 'Cinder Legion', personality: 'Relentless shock infantry smashing straight toward the core.', style: 'aggressive' },
      { id: 'cobalt', name: 'Cobalt March', personality: 'Versatile imperial tacticians adapting to every flank.', style: 'balanced' },
      { id: 'ashen', name: 'Ashen Vanguard', personality: 'Opportunistic raiders exploiting weakened borders.', style: 'aggressive' },
    ],
  },
  {
    id: 'hex-07-frostmire-frontier',
    title: 'The Frostmire Frontier',
    story:
      'Perpetual winter blizzards turn unsupplied marches into death traps across frozen bogs and geothermal ruins.',
    objective: 'Preserve army supply integrity through brutal blizzards while seizing the geothermal vaults.',
    victoryType: 'supply_mastery',
    template: 'frostmire',
    maxTicks: 30,
    split: 'train',
    stormInterval: 4,
    stormTerrains: ['plains', 'mountains', 'river-crossing'],
    factions: [
      { id: 'hearthguard', name: 'Hearthguard Pact', personality: 'Winter quartermasters building supply depots before advancing.', style: 'fortress' },
      { id: 'glacial', name: 'Glacial Raiders', personality: 'Hardened snow-warriors pushing hard before foes entrench.', style: 'aggressive' },
      { id: 'pinewood', name: 'Pinewood Syndicate', personality: 'Resourceful frontier leaders managing timber, food, and ice crossings.', style: 'balanced' },
    ],
  },
  {
    id: 'hex-08-amber-corridor',
    title: 'The Amber Silk Corridor',
    story:
      'An elongated trade highway links western ports to eastern mountain vaults, flanked by desert raiders and river courts.',
    objective: 'Seize the Amber Caravanserai and toll fortresses to dominate continental trade gold and supply routes.',
    victoryType: 'trade_hegemony',
    template: 'corridor',
    maxTicks: 28,
    split: 'train',
    stormInterval: 6,
    stormTerrains: ['plains'],
    factions: [
      { id: 'amberguild', name: 'Amber Guilds', personality: 'Wealthy port merchants leveraging gold and treaties.', style: 'diplomatic' },
      { id: 'dunelance', name: 'Dune Lancers', personality: 'Fast desert raiders cutting the central corridor.', style: 'aggressive' },
      { id: 'kaelgate', name: 'Gatekeepers of Kael', personality: 'Iron-clad mountain wardens guarding eastern tollgates.', style: 'fortress' },
      { id: 'meridian', name: 'Meridian Realm', personality: 'Central river-lords balancing trade, depots, and expansion.', style: 'balanced' },
    ],
  },
  {
    id: 'hex-09-shattered-peninsula',
    title: 'The Shattered Peninsula',
    story:
      'Three powers collide across a razor-thin fortified isthmus where a single breach unravels an entire coastline.',
    objective: 'Break the Blood Isthmus chokepoint and crush rival strongholds while keeping your capital supplied.',
    victoryType: 'conquest',
    template: 'peninsula',
    maxTicks: 26,
    split: 'train',
    stormInterval: 5,
    stormTerrains: ['port', 'river-crossing'],
    factions: [
      { id: 'ironclads', name: 'Isthmus Ironclads', personality: 'Armored engineers defending narrow stone bottlenecks.', style: 'fortress' },
      { id: 'crimsonfleet', name: 'Crimson Fleet', personality: 'Aggressive amphibious raiders flanking across ports.', style: 'aggressive' },
      { id: 'verdigris', name: 'Verdigris Republic', personality: 'Calculating coastal republicans seeking alliances to split foes.', style: 'diplomatic' },
    ],
  },
  {
    id: 'hex-10-verdant-basin',
    title: 'The Verdant Basin',
    story:
      'Five realms pour down from mountain rims into a fertile bowl dotted with ancient shrines and flood-prone brooks.',
    objective: 'Claim the Heart Temple and outer shrines while navigating five-way diplomacy and flash floods.',
    victoryType: 'relic_dominance',
    template: 'basin',
    maxTicks: 32,
    split: 'train',
    stormInterval: 6,
    stormTerrains: ['river-crossing', 'plains'],
    factions: [
      { id: 'emerald', name: 'Emerald Accord', personality: 'Coalition builders securing fertile borders via pacts.', style: 'diplomatic' },
      { id: 'thornwall', name: 'Thornwall Keep', personality: 'Resolute rim-fortress defenders waiting to strike weakened foes.', style: 'fortress' },
      { id: 'wildhunt', name: 'Wildhunt Host', personality: 'Furious vanguard warriors sweeping the central groves.', style: 'aggressive' },
      { id: 'rivercrown', name: 'Rivercrown', personality: 'Measured basin strategists balancing food, relics, and force.', style: 'balanced' },
      { id: 'dawnspire', name: 'Dawnspire', personality: 'Ambitious southern marshals expanding steadily toward the shrines.', style: 'balanced' },
    ],
  },
  {
    id: 'hex-11-ashen-crown-sanity',
    title: 'The Ashen Crown Crucible',
    story:
      'A symmetric four-corner continent built around twin Crown Ruins, four fortified approaches, and four river bridges.',
    objective: 'Capture the twin Crown Ruins and build an unbroken supplied empire on a symmetric battlefield.',
    victoryType: 'imperial_seat',
    template: 'sanity_crucible',
    maxTicks: 24,
    split: 'sanity',
    stormInterval: 6,
    stormTerrains: ['river-crossing'],
    factions: [
      { id: 'northwatch', name: 'Northwatch', personality: 'Balanced northern strategists emphasizing supply and timing.', style: 'balanced' },
      { id: 'eastmarch', name: 'Eastmarch', personality: 'Aggressive eastern spearheads pushing early for the Crown.', style: 'aggressive' },
      { id: 'southhold', name: 'Southhold', personality: 'Fortified southern defenders grinding down overextended foes.', style: 'fortress' },
      { id: 'westleague', name: 'Westleague', personality: 'Diplomatic western statesmen forging strategic flanks.', style: 'diplomatic' },
    ],
  },
  {
    id: 'hex-12-eclipse-imperium-holdout',
    title: 'The Eclipse Imperium',
    story:
      'Five rival empires clash across a supercontinent of twin Eclipse Relics, linked maritime ports, and shifting eclipse tempests.',
    objective: 'Achieve continental hegemony over 36 ticks via twin relic control, maritime supply, intelligence, and timely betrayal.',
    victoryType: 'eclipse_hegemony',
    template: 'eclipse',
    maxTicks: 36,
    split: 'holdout',
    stormInterval: 5,
    stormTerrains: ['plains', 'port', 'river-crossing', 'mountains'],
    factions: [
      { id: 'solar', name: 'Solar Imperium', personality: 'Grand continental strategists synchronizing logistics and offensives.', style: 'balanced' },
      { id: 'umbral', name: 'Umbral Pact', personality: 'Shadow diplomats combining maritime pacts, espionage, and betrayal.', style: 'diplomatic' },
      { id: 'dreadforge', name: 'Dreadforge', personality: 'Relentless iron legions overwhelming neighboring fronts.', style: 'aggressive' },
      { id: 'dawnbastion', name: 'Bastion of Dawn', personality: 'Stalwart fortress commanders holding key southern gateways.', style: 'fortress' },
      { id: 'astral', name: 'Astral Freeholders', personality: 'Adaptive port-and-frontier freeholders exploiting shifting storms.', style: 'balanced' },
    ],
  },
]

function hexDist(a, b) {
  const dq = a.q - b.q
  const dr = a.r - b.r
  return (Math.abs(dq) + Math.abs(dq + dr) + Math.abs(dr)) / 2
}

function pairKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v))
}

function trustStance(score) {
  if (score >= 55) return 'trusted_ally'
  if (score >= 20) return 'cordial'
  if (score <= -50) return 'blood_grudge'
  if (score <= -20) return 'wary'
  return 'neutral'
}

function adjustTrust(state, fromId, toId, delta) {
  if (!fromId || !toId || fromId === toId) return
  if (!state.trust[fromId] || state.trust[fromId][toId] === undefined) return
  state.trust[fromId][toId] = clamp(Math.round(state.trust[fromId][toId] + delta), -100, 100)
}

function grudgeCombatBonus(state, fighterId, opponentId) {
  if (!fighterId || !opponentId || !state.trust?.[fighterId]) return 0
  const score = state.trust[fighterId][opponentId] ?? 0
  if (score <= -55) return 0.2
  if (score <= -25) return 0.12
  return 0
}

function assignSecretObjectives(nodes, factionsList, seed) {
  const portCount = nodes.filter((n) => n.terrain === 'port').length
  const mountainCount = nodes.filter((n) => n.terrain === 'mountains').length
  const relicCount = nodes.filter((n) => n.relic).length
  const pool = [
    ...(portCount >= 2
      ? [
          {
            id: 'maritime_hegemon',
            title: 'Maritime Hegemon',
            description: 'Control at least 2 coastal Port territories at match end.',
            bonusPoints: 35,
            target: 2,
          },
        ]
      : []),
    {
      id: 'fortress_warden',
      title: 'Fortress Warden',
      description: 'Control at least 2 Fortresses or Level-2+ fortified territories at match end.',
      bonusPoints: 35,
      target: 2,
    },
    ...(relicCount >= 1
      ? [
          {
            id: 'relic_seeker',
            title: 'Imperial Relic Seeker',
            description: 'Control at least 1 ancient Relic ruin at match end.',
            bonusPoints: 35,
            target: 1,
          },
        ]
      : []),
    {
      id: 'unbroken_logistics',
      title: 'Unbroken Logistics',
      description: 'Finish with >= 90% supply integrity while controlling at least 5 territories.',
      bonusPoints: 35,
      target: 5,
    },
    {
      id: 'honorable_statesman',
      title: 'Honorable Statesman',
      description: 'Finish with 0 betrayals, trust >= 25 with at least one realm, and >= 4 territories.',
      bonusPoints: 35,
      target: 4,
    },
    {
      id: 'warlord_triumph',
      title: 'Warlord Triumph',
      description: 'Win at least 3 field battles and hold at least 5 territories at match end.',
      bonusPoints: 35,
      target: 3,
    },
    ...(mountainCount >= 2
      ? [
          {
            id: 'mountain_king',
            title: 'Lord of the High Passes',
            description: 'Control at least 2 Mountain territories at match end.',
            bonusPoints: 35,
            target: 2,
          },
        ]
      : []),
  ]

  const assigned = {}
  const baseIdx = Math.abs(seed) % pool.length
  factionsList.forEach((f, idx) => {
    const pick = pool[(baseIdx + idx * 2) % pool.length]
    assigned[f.id] = { ...pick }
  })
  return assigned
}

function evaluateSecretObjective(state, factionId) {
  const fac = state.factions[factionId]
  const obj = fac.secretObjective
  if (!obj) return null
  const ownNodes = state.nodes.filter((n) => n.owner === factionId)
  const ownUnits = state.units.filter((u) => u.factionId === factionId && u.strength > 0)
  const suppliedCount = ownUnits.filter((u) => u.supplied).length + ownNodes.filter((n) => n.inSupply).length
  const totalEntities = ownUnits.length + ownNodes.length
  const supplyRatio = totalEntities > 0 ? suppliedCount / totalEntities : 0

  let progress = 0
  let completed = false
  if (obj.id === 'maritime_hegemon') {
    progress = ownNodes.filter((n) => n.terrain === 'port').length
    completed = progress >= 2
  } else if (obj.id === 'fortress_warden') {
    progress = ownNodes.filter((n) => n.terrain === 'fortress' || n.fortLevel >= 2).length
    completed = progress >= 2
  } else if (obj.id === 'relic_seeker') {
    progress = ownNodes.filter((n) => n.relic).length
    completed = progress >= 1
  } else if (obj.id === 'unbroken_logistics') {
    progress = supplyRatio >= 0.9 ? ownNodes.length : Math.min(ownNodes.length, 4)
    completed = supplyRatio >= 0.9 && ownNodes.length >= 5
  } else if (obj.id === 'honorable_statesman') {
    const maxTrust = Math.max(
      -100,
      ...Object.entries(state.trust[factionId] || {}).map(([oid, sc]) => Math.min(sc, state.trust[oid]?.[factionId] ?? 0)),
    )
    progress = fac.betrayals === 0 && maxTrust >= 25 ? ownNodes.length : 0
    completed = fac.betrayals === 0 && maxTrust >= 25 && ownNodes.length >= 4
  } else if (obj.id === 'warlord_triumph') {
    progress = fac.battlesWon
    completed = fac.battlesWon >= 3 && ownNodes.length >= 5
  } else if (obj.id === 'mountain_king') {
    progress = ownNodes.filter((n) => n.terrain === 'mountains').length
    completed = progress >= 2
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

function activateHexCrisis(state, tickEvents) {
  const def = HEX_CRISIS_CATALOG[state.crisisPlanIndex % HEX_CRISIS_CATALOG.length]
  const crisis = {
    id: def.id,
    title: def.title,
    description: def.description,
    startTick: state.tick,
    endTick: Math.min(state.maxTicks - 1, state.tick + def.duration),
    tempEdges: [],
    bids: {},
    resolved: false,
  }

  if (def.id === 'imperial_ruin_awakening') {
    for (const n of state.nodes) {
      if (n.relic && n.owner === null) n.garrison += 8
    }
  } else if (def.id === 'great_river_freeze') {
    const anchors = state.nodes.filter((n) => n.terrain === 'river-crossing' || n.terrain === 'port')
    const pool = anchors.length >= 2 ? anchors : state.nodes
    for (let i = 0; i < pool.length && crisis.tempEdges.length < 3; i++) {
      const a = pool[i]
      const cand = state.nodes.find(
        (b) => b.id !== a.id && !a.neighbors.includes(b.id) && hexDist(a, b) <= 2,
      )
      if (cand) {
        a.neighbors.push(cand.id)
        a.neighbors.sort()
        cand.neighbors.push(a.id)
        cand.neighbors.sort()
        crisis.tempEdges.push([a.id, cand.id])
      }
    }
  } else if (def.id === 'mercenary_free_company') {
    for (const fid of Object.keys(state.factions)) crisis.bids[fid] = 0
  }

  state.activeCrisis = crisis
  state.crisisTriggered = true
  const ev = {
    tick: state.tick,
    kind: 'crisis_start',
    scope: 'global',
    text: `CRISIS — ${crisis.title}: ${crisis.description}`,
  }
  state.events.push(ev)
  tickEvents.push(ev)
}

function resolveHexCrisis(state, tickEvents) {
  const crisis = state.activeCrisis
  if (!crisis || crisis.resolved) return
  crisis.resolved = true

  if (crisis.id === 'great_river_freeze' && crisis.tempEdges.length) {
    for (const [aId, bId] of crisis.tempEdges) {
      const a = state.nodeMap[aId]
      const b = state.nodeMap[bId]
      if (a) a.neighbors = a.neighbors.filter((id) => id !== bId)
      if (b) b.neighbors = b.neighbors.filter((id) => id !== aId)
    }
  } else if (crisis.id === 'mercenary_free_company') {
    const ranked = Object.entries(crisis.bids || {})
      .filter(([, amt]) => amt > 0)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    if (ranked.length > 0) {
      const [winnerId, spent] = ranked[0]
      const fac = state.factions[winnerId]
      if (fac) {
        fac.crisisPoints += 18
        const hostNode = state.nodes.find((n) => n.owner === winnerId && n.inSupply) || state.nodeMap[fac.capitalId]
        if (hostNode && hostNode.owner === winnerId) {
          const ownUnit = state.units.find((u) => u.factionId === winnerId && u.strength > 0 && u.nodeId === hostNode.id)
          if (ownUnit) {
            ownUnit.strength = Math.min(180, ownUnit.strength + 18)
            ownUnit.morale = Math.min(100, ownUnit.morale + 10)
          } else {
            state.units.push({
              id: `u_${winnerId}_${state.nextUnitNum++}`,
              factionId: winnerId,
              nodeId: hostNode.id,
              strength: 24,
              morale: 95,
              supplied: true,
              entrenched: false,
              orderQueued: false,
              resuppliedUntil: state.tick + 2,
            })
          }
        }
        const ev = {
          tick: state.tick,
          kind: 'crisis_resolved',
          scope: 'global',
          factionId: winnerId,
          text: `${fac.name} won the Free-Company Auction (${spent} gold committed), gaining veteran banners and +18 crisis VP!`,
        }
        state.events.push(ev)
        tickEvents.push(ev)
      }
    }
  }

  const endEv = {
    tick: state.tick,
    kind: 'crisis_end',
    scope: 'global',
    text: `Crisis subsided: ${crisis.title} has concluded.`,
  }
  state.events.push(endEv)
  tickEvents.push(endEv)
  state.crisisHistory.push({ id: crisis.id, title: crisis.title, startTick: crisis.startTick, endTick: state.tick })
  state.activeCrisis = null
}

function buildGraphFromTemplate(worldSpec, rng) {
  const tpl = MAP_TEMPLATES[worldSpec.template] || MAP_TEMPLATES.heartland
  const nodes = tpl.nodes.map((entry, idx) => {
    const [name, q, r, terrain, flags = {}] = entry
    const info = TERRAIN_INFO[terrain] || TERRAIN_INFO.plains
    const id = `n${String(idx).padStart(2, '0')}`
    const owner =
      flags.startFaction !== undefined && worldSpec.factions[flags.startFaction]
        ? worldSpec.factions[flags.startFaction].id
        : null
    const relic = Boolean(flags.relic)
    const jitter = Math.floor(rng() * 3) - 1
    return {
      id,
      name,
      q,
      r,
      terrain,
      owner,
      fortLevel: owner && terrain === 'capital' ? 1 : info.startFort,
      garrison: owner ? 0 : Math.max(8, info.defaultGarrison + (relic ? 6 : 0) + jitter * 2),
      supplyDepot: Boolean(owner && terrain === 'capital'),
      relic,
      yields: {
        gold: info.gold,
        food: info.food,
        iron: info.iron,
      },
      neighbors: [],
      stormed: false,
      inSupply: Boolean(owner),
    }
  })

  // Connect hex-adjacent nodes (distance 1)
  const addEdge = (i, j) => {
    if (i === j || i < 0 || j < 0 || i >= nodes.length || j >= nodes.length) return
    const a = nodes[i]
    const b = nodes[j]
    if (!a.neighbors.includes(b.id)) a.neighbors.push(b.id)
    if (!b.neighbors.includes(a.id)) b.neighbors.push(a.id)
  }

  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      if (hexDist(nodes[i], nodes[j]) <= 1) addEdge(i, j)
    }
  }
  for (const [i, j] of tpl.extraEdges || []) addEdge(i, j)

  // Guarantee graph connectivity (connect any isolated component to nearest node)
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]))
  while (true) {
    const seen = new Set()
    const q = [nodes[0].id]
    seen.add(nodes[0].id)
    while (q.length) {
      const cur = byId[q.shift()]
      for (const nb of cur.neighbors) {
        if (!seen.has(nb)) {
          seen.add(nb)
          q.push(nb)
        }
      }
    }
    if (seen.size === nodes.length) break
    let bestA = -1
    let bestB = -1
    let bestD = Infinity
    for (let i = 0; i < nodes.length; i++) {
      if (!seen.has(nodes[i].id)) continue
      for (let j = 0; j < nodes.length; j++) {
        if (seen.has(nodes[j].id)) continue
        const d = hexDist(nodes[i], nodes[j])
        if (d < bestD) {
          bestD = d
          bestA = i
          bestB = j
        }
      }
    }
    if (bestA >= 0 && bestB >= 0) addEdge(bestA, bestB)
    else break
  }

  for (const n of nodes) n.neighbors.sort()
  return nodes
}

function activePactSet(state, factionId) {
  const allies = new Set()
  for (const tr of Object.values(state.treaties)) {
    if (tr.status === 'pact' && tr.expiresTick >= state.tick) {
      if (tr.a === factionId) allies.add(tr.b)
      else if (tr.b === factionId) allies.add(tr.a)
    }
  }
  return allies
}

function recomputeSupply(state) {
  const byId = state.nodeMap
  for (const n of state.nodes) n.inSupply = false

  const stormBlocksPorts = state.stormActive && state.stormTerrain === 'port'

  for (const fid of Object.keys(state.factions)) {
    const allies = activePactSet(state, fid)
    const passable = (n) => n.owner === fid || allies.has(n.owner)
    const ownNodes = state.nodes.filter((n) => n.owner === fid)
    const anchors = ownNodes.filter((n) => n.terrain === 'capital' || n.supplyDepot)
    const supplied = new Set()
    const queue = []

    // Primary anchors: capitals and supply depots owned by faction
    for (const a of anchors) {
      supplied.add(a.id)
      queue.push(a.id)
    }

    // BFS over owned/allied territory + sea-lanes between owned ports
    const ownedPorts = ownNodes.filter((n) => n.terrain === 'port')
    let portRelayDone = false

    while (queue.length) {
      const curId = queue.shift()
      const cur = byId[curId]
      for (const nbId of cur.neighbors) {
        if (supplied.has(nbId)) continue
        const nb = byId[nbId]
        if (passable(nb)) {
          supplied.add(nbId)
          queue.push(nbId)
        }
      }
      if (!portRelayDone && !stormBlocksPorts && cur.owner === fid && cur.terrain === 'port') {
        portRelayDone = true
        for (const p of ownedPorts) {
          if (!supplied.has(p.id)) {
            supplied.add(p.id)
            queue.push(p.id)
          }
        }
      }
    }

    for (const n of ownNodes) {
      if (supplied.has(n.id)) n.inSupply = true
    }

    for (const u of state.units) {
      if (u.factionId !== fid || u.strength <= 0) continue
      u.supplied = supplied.has(u.nodeId) || u.resuppliedUntil >= state.tick
    }
  }
}

export function createWorld(worldSpec, seed = 42) {
  const combinedSeed = (Number(seed) || 1) ^ hashString(worldSpec.id)
  const rng = makeRng(combinedSeed)
  const nodes = buildGraphFromTemplate(worldSpec, rng)
  const nodeMap = Object.fromEntries(nodes.map((n) => [n.id, n]))

  const factions = {}
  const units = []
  let nextUnitNum = 1
  const secretObjectives = assignSecretObjectives(nodes, worldSpec.factions, combinedSeed)
  const trust = {}
  for (const fa of worldSpec.factions) {
    trust[fa.id] = {}
    for (const fb of worldSpec.factions) {
      if (fa.id !== fb.id) trust[fa.id][fb.id] = 0
    }
  }

  for (const f of worldSpec.factions) {
    const owned = nodes.filter((n) => n.owner === f.id)
    const capital = owned.find((n) => n.terrain === 'capital') || owned[0]
    const frontier = owned.find((n) => n.id !== capital?.id) || capital

    factions[f.id] = {
      id: f.id,
      name: f.name,
      personality: f.personality || '',
      style: f.style || 'balanced',
      capitalId: capital?.id || null,
      resources: { gold: 48, food: 52, iron: 36 },
      reputation: 100,
      battlesWon: 0,
      battlesLost: 0,
      betrayals: 0,
      crisisPoints: 0,
      doctrines: {
        siege_craft: 0,
        logistics_corps: 0,
        shadow_network: 0,
        war_economy: 0,
      },
      secretObjective: secretObjectives[f.id],
      surpriseAgainst: {}, // { [targetFid]: tick }
      lastMessageTrustTick: {},
      mailbox: [],
      scouts: {}, // { [nodeId]: untilTick }
    }

    if (capital) {
      units.push({
        id: `u_${f.id}_${nextUnitNum++}`,
        factionId: f.id,
        nodeId: capital.id,
        strength: 52,
        morale: 88,
        supplied: true,
        entrenched: true,
        orderQueued: false,
        resuppliedUntil: -1,
      })
    }
    if (frontier) {
      units.push({
        id: `u_${f.id}_${nextUnitNum++}`,
        factionId: f.id,
        nodeId: frontier.id,
        strength: 38,
        morale: 84,
        supplied: true,
        entrenched: false,
        orderQueued: false,
        resuppliedUntil: -1,
      })
    }
  }

  const state = {
    worldId: worldSpec.id,
    worldSpec,
    seed: combinedSeed,
    rng,
    tick: 0,
    maxTicks: worldSpec.maxTicks,
    season: SEASONS[0],
    stormActive: false,
    stormTerrain: null,
    nodes,
    nodeMap,
    factions,
    units,
    nextUnitNum,
    treaties: {},
    trust,
    activeCrisis: null,
    crisisTriggered: false,
    crisisTriggerTick: Math.max(6, Math.floor(worldSpec.maxTicks * 0.35)),
    crisisPlanIndex: Math.abs(hashString(`${worldSpec.id}:${seed}:crisis`)) % HEX_CRISIS_CATALOG.length,
    crisisHistory: [],
    pendingOrders: [],
    events: [
      {
        tick: 0,
        kind: 'world_start',
        scope: 'global',
        text: `${worldSpec.title}: ${worldSpec.factions.length} powers mobilize across ${nodes.length} territories.`,
      },
    ],
    done: false,
  }

  recomputeSupply(state)
  return state
}

function getVisibleNodeIds(state, factionId) {
  const visible = new Set()
  const byId = state.nodeMap
  const allies = activePactSet(state, factionId)
  const fac = state.factions[factionId]

  // 1. Own territories + their immediate neighbors
  for (const n of state.nodes) {
    if (n.owner === factionId) {
      visible.add(n.id)
      for (const nb of n.neighbors) visible.add(nb)
    } else if (allies.has(n.owner)) {
      // 2. Allied intel: ally-owned territories
      visible.add(n.id)
    }
  }

  // 3. Own units + immediate neighbors; allied units' territories
  for (const u of state.units) {
    if (u.strength <= 0) continue
    if (u.factionId === factionId) {
      visible.add(u.nodeId)
      for (const nb of byId[u.nodeId].neighbors) visible.add(nb)
    } else if (allies.has(u.factionId)) {
      visible.add(u.nodeId)
    }
  }

  // 4. Active scouted nodes
  for (const [nodeId, until] of Object.entries(fac.scouts || {})) {
    if (until >= state.tick && byId[nodeId]) {
      visible.add(nodeId)
    }
  }

  return visible
}

function projectUnitPowerForWarRoom(state, unit, faction, targetNode, isAttack, opponentFactionId) {
  const moraleMod = 0.65 + 0.005 * clamp(unit.morale ?? 80, 0, 100)
  const supplyMod = unit.supplied === false ? 0.74 : 1.12
  let mult = moraleMod * supplyMod
  const siegeLvl = faction ? faction.doctrines?.siege_craft || 0 : 0
  const riverFrozen = state.activeCrisis?.id === 'great_river_freeze'

  if (faction && opponentFactionId) {
    mult *= 1 + grudgeCombatBonus(state, faction.id, opponentFactionId)
  }

  if (isAttack) {
    if (targetNode.stormed) mult *= 0.85
    if (targetNode.terrain === 'river-crossing' && !riverFrozen) mult *= 0.9
    if (
      siegeLvl > 0 &&
      (targetNode.fortLevel > 0 ||
        targetNode.terrain === 'fortress' ||
        targetNode.terrain === 'mountains' ||
        targetNode.terrain === 'river-crossing')
    ) {
      mult *= 1 + siegeLvl * 0.1
    }
    if (faction && opponentFactionId && faction.surpriseAgainst?.[opponentFactionId] === state.tick) {
      mult *= 1.12
    }
  } else {
    if (unit.entrenched) mult *= 1.15
  }
  return unit.strength * mult
}

function computeWarRoom(state, factionId, allies, visibleIds, visibleEnemies, ownNodes, ownUnits) {
  const byId = state.nodeMap
  const fac = state.factions[factionId]
  const siegeLvl = fac.doctrines?.siege_craft || 0
  const stormBlocksPorts = state.stormActive && state.stormTerrain === 'port'

  const ownUnitsByNode = {}
  for (const u of ownUnits) {
    if (!ownUnitsByNode[u.nodeId]) ownUnitsByNode[u.nodeId] = []
    ownUnitsByNode[u.nodeId].push(u)
  }
  const visEnemiesByNode = {}
  for (const e of visibleEnemies) {
    if (!visEnemiesByNode[e.nodeId]) visEnemiesByNode[e.nodeId] = []
    visEnemiesByNode[e.nodeId].push(e)
  }

  // Passable nodes for supply BFS (exact mirror of recomputeSupply, strictly using owned + allied territory)
  const passable = (n) => n && (n.owner === factionId || allies.has(n.owner))
  const anchors = ownNodes.filter((n) => n.terrain === 'capital' || n.supplyDepot)
  const ownedPorts = ownNodes.filter((n) => n.terrain === 'port')
  const currentlySuppliedOwn = ownNodes.filter((n) => n.inSupply)

  // 1. Supply-Graph Articulation / Cut-Vertex Analysis for every owned node
  const supplyCutRisk = {}
  const cutVertices = []
  const sortedOwnNodes = [...ownNodes].sort((a, b) => a.id.localeCompare(b.id))

  for (const v of sortedOwnNodes) {
    const isAnchor = v.terrain === 'capital' || Boolean(v.supplyDepot)
    const remainingAnchors = anchors.filter((a) => a.id !== v.id)
    const reached = new Set()
    const queue = []
    for (const a of remainingAnchors) {
      reached.add(a.id)
      queue.push(a.id)
    }
    let portRelayDone = false
    for (let head = 0; head < queue.length; head++) {
      const cur = byId[queue[head]]
      for (const nbId of cur.neighbors) {
        if (nbId === v.id || reached.has(nbId)) continue
        const nb = byId[nbId]
        if (passable(nb)) {
          reached.add(nbId)
          queue.push(nbId)
        }
      }
      if (!portRelayDone && !stormBlocksPorts && cur.owner === factionId && cur.terrain === 'port') {
        portRelayDone = true
        for (const p of ownedPorts) {
          if (p.id !== v.id && !reached.has(p.id)) {
            reached.add(p.id)
            queue.push(p.id)
          }
        }
      }
    }

    const disconnectedNodeIds = []
    let disconnectedStrength = 0
    for (const n of currentlySuppliedOwn) {
      if (n.id === v.id) continue
      if (!reached.has(n.id)) {
        disconnectedNodeIds.push(n.id)
        for (const u of ownUnitsByNode[n.id] || []) disconnectedStrength += u.strength
      }
    }
    disconnectedNodeIds.sort()

    const exposedBorder = v.neighbors.some((nbId) => {
      const nb = byId[nbId]
      return !nb || (nb.owner !== factionId && !allies.has(nb.owner))
    })

    const isCutVertex =
      disconnectedNodeIds.length > 0 || (isAnchor && ownNodes.length > 1 && remainingAnchors.length === 0)
    if (isCutVertex) cutVertices.push(v.id)

    let adjacentThreat = 0
    for (const nbId of v.neighbors) {
      if (!visibleIds.has(nbId)) continue
      for (const eu of visEnemiesByNode[nbId] || []) {
        adjacentThreat += projectUnitPowerForWarRoom(state, eu, null, v, true, null)
      }
    }

    const denom = Math.max(1, ownNodes.length - 1)
    const cutFraction = disconnectedNodeIds.length / denom
    const rawCrit =
      cutFraction * 0.65 +
      (isAnchor ? (remainingAnchors.length === 0 ? 0.45 : 0.25) : 0) +
      (disconnectedStrength > 0 ? Math.min(0.25, disconnectedStrength / 120) : 0)
    const criticality = Number(clamp(rawCrit, 0, 1).toFixed(3))
    const ownStrengthHere = (ownUnitsByNode[v.id] || []).reduce((s, u) => s + u.strength, 0)

    supplyCutRisk[v.id] = {
      nodeId: v.id,
      isCutVertex,
      isAnchor,
      exposedBorder,
      disconnectedNodeIds,
      disconnectedCount: disconnectedNodeIds.length,
      disconnectedStrength,
      criticality,
      ownStrengthHere,
      adjacentThreat: Number(adjacentThreat.toFixed(2)),
    }
  }

  // 2. Per-Border-Edge Lanchester Square Law Combat Projections (strictly visible hostile neighbors!)
  const borderEdges = []
  const lanchesterRatio = {}

  for (const src of sortedOwnNodes) {
    const srcUnits = ownUnitsByNode[src.id] || []
    for (const destId of src.neighbors) {
      if (!visibleIds.has(destId)) continue
      const dest = byId[destId]
      if (!dest || dest.owner === factionId || allies.has(dest.owner)) continue

      const defInfo = TERRAIN_INFO[dest.terrain]
      const effectiveFortLevel = Math.max(0, dest.fortLevel - (siegeLvl >= 2 ? 1 : 0))
      const terrainMultiplier = Number((defInfo.def + effectiveFortLevel * 0.18).toFixed(3))

      // Defender power strictly from visible enemies on dest + neutral garrison
      let defenderPower = 0
      for (const eu of visEnemiesByNode[dest.id] || []) {
        defenderPower += projectUnitPowerForWarRoom(state, eu, null, dest, false, null) * terrainMultiplier
      }
      if (dest.owner === null && dest.garrison > 0) {
        defenderPower += dest.garrison * (defInfo.def + effectiveFortLevel * 0.15)
      }

      // Single-origin attacker power from `src`
      let attackerPower = 0
      for (const u of srcUnits) {
        attackerPower += projectUnitPowerForWarRoom(state, u, fac, dest, true, dest.owner)
      }

      // Coordinated attacker power across ALL own units adjacent to `dest`
      let coordinatedAttackPower = 0
      const supportingOrigins = []
      for (const adjId of dest.neighbors) {
        const adjUnits = ownUnitsByNode[adjId]
        if (adjUnits && adjUnits.length > 0) {
          supportingOrigins.push(adjId)
          for (const u of adjUnits) {
            coordinatedAttackPower += projectUnitPowerForWarRoom(state, u, fac, dest, true, dest.owner)
          }
        }
      }
      supportingOrigins.sort()

      const singleRatio =
        attackerPower <= 0
          ? 0
          : defenderPower <= 0
            ? 99
            : Number(Math.min(99, (attackerPower * attackerPower) / Math.max(1, defenderPower * defenderPower)).toFixed(3))
      const coordRatio =
        coordinatedAttackPower <= 0
          ? 0
          : defenderPower <= 0
            ? 99
            : Number(
                Math.min(99, (coordinatedAttackPower * coordinatedAttackPower) / Math.max(1, defenderPower * defenderPower)).toFixed(
                  3,
                ),
              )
      const expectedAttackerRetention =
        coordinatedAttackPower <= 0
          ? 0
          : defenderPower <= 0
            ? 1
            : coordinatedAttackPower > defenderPower
              ? Number(
                  (
                    Math.sqrt(coordinatedAttackPower * coordinatedAttackPower - defenderPower * defenderPower) /
                    coordinatedAttackPower
                  ).toFixed(3),
                )
              : 0
      const expectedLossRatio = Number((1 - expectedAttackerRetention).toFixed(3))

      // Estimate supply disruption value on `dest` strictly from visible same-owner neighbors of `dest`
      let visibleSameOwnerLinks = 0
      if (dest.owner) {
        for (const nb2 of dest.neighbors) {
          if (visibleIds.has(nb2) && byId[nb2]?.owner === dest.owner) visibleSameOwnerLinks++
        }
      }
      const targetSupplyCutValue = Number(
        clamp(
          (dest.terrain === 'capital' || dest.supplyDepot ? 0.55 : 0) +
            (visibleSameOwnerLinks >= 2 ? 0.3 : visibleSameOwnerLinks === 1 ? 0.1 : 0) +
            (dest.terrain === 'port' ? 0.15 : 0),
          0,
          1,
        ).toFixed(3),
      )

      const edgeKey = `${src.id}->${dest.id}`
      lanchesterRatio[edgeKey] = singleRatio

      borderEdges.push({
        edgeKey,
        from: src.id,
        to: dest.id,
        terrain: dest.terrain,
        fortLevel: dest.fortLevel,
        effectiveFortLevel,
        terrainMultiplier,
        relic: dest.relic,
        owner: dest.owner,
        supplyCutRisk: supplyCutRisk[src.id].criticality,
        fromIsCutVertex: supplyCutRisk[src.id].isCutVertex,
        targetSupplyCutValue,
        attackerPower: Number(attackerPower.toFixed(2)),
        coordinatedAttackPower: Number(coordinatedAttackPower.toFixed(2)),
        defenderPower: Number(defenderPower.toFixed(2)),
        lanchesterRatio: singleRatio,
        coordinatedLanchesterRatio: coordRatio,
        expectedAttackerRetention,
        expectedLossRatio,
        supportingOrigins,
      })
    }
  }
  borderEdges.sort(
    (a, b) => b.coordinatedLanchesterRatio - a.coordinatedLanchesterRatio || a.edgeKey.localeCompare(b.edgeKey),
  )

  // 3. Per-Owned-Border-Node Frontline Pressure Index
  const frontlinePressure = {}
  let mostThreatenedNodeId = null
  let highestComposite = -1

  for (const n of sortedOwnNodes) {
    const riskInfo = supplyCutRisk[n.id]
    if (!riskInfo.exposedBorder) continue

    const defMult = TERRAIN_INFO[n.terrain].def + n.fortLevel * 0.18
    let localDefensePower = 0
    for (const u of ownUnitsByNode[n.id] || []) {
      localDefensePower += projectUnitPowerForWarRoom(state, u, fac, n, false, null) * defMult
    }

    const adjacentEnemyNodes = []
    let incomingThreat = 0
    for (const nbId of n.neighbors) {
      if (!visibleIds.has(nbId)) continue
      const eHere = visEnemiesByNode[nbId] || []
      if (eHere.length > 0) {
        adjacentEnemyNodes.push(nbId)
        for (const eu of eHere) {
          incomingThreat += projectUnitPowerForWarRoom(state, eu, null, n, true, null)
        }
      }
    }
    adjacentEnemyNodes.sort()

    const pressureRatio =
      incomingThreat <= 0 ? 0 : Number(Math.min(99, incomingThreat / Math.max(1, localDefensePower)).toFixed(3))
    const compositeThreat = Number((pressureRatio * (1 + riskInfo.criticality)).toFixed(3))

    frontlinePressure[n.id] = {
      nodeId: n.id,
      incomingThreat: Number(incomingThreat.toFixed(2)),
      localDefensePower: Number(localDefensePower.toFixed(2)),
      pressureRatio,
      supplyCutRisk: riskInfo.criticality,
      isCutVertex: riskInfo.isCutVertex,
      compositeThreat,
      adjacentEnemyNodes,
    }
    if (compositeThreat > highestComposite) {
      highestComposite = compositeThreat
      mostThreatenedNodeId = n.id
    }
  }

  return {
    supplyCutRisk,
    borderEdges,
    lanchesterRatio,
    frontlinePressure,
    cutVertices,
    mostThreatenedNodeId,
    bestLanchesterEdge: borderEdges.length > 0 ? borderEdges[0] : null,
  }
}

export function observeFaction(state, factionId) {
  const fac = state.factions[factionId]
  if (!fac) throw new Error(`Unknown faction: ${factionId}`)

  const allies = activePactSet(state, factionId)
  const visibleIds = getVisibleNodeIds(state, factionId)
  const byId = state.nodeMap

  // Compute current score for this faction without leaking enemy totals
  const ownNodes = state.nodes.filter((n) => n.owner === factionId)
  const ownUnits = state.units.filter((u) => u.factionId === factionId && u.strength > 0)
  const ownScore = computeFactionScore(state, factionId).score

  // Strict fog-of-war filtered nodes
  const visibleNodes = []
  const knownUnseenNeighbors = new Set()

  for (const id of visibleIds) {
    const n = byId[id]
    const visibility =
      n.owner === factionId
        ? 'owned'
        : allies.has(n.owner)
          ? 'ally'
          : fac.scouts[id] >= state.tick
            ? 'scouted'
            : 'adjacent'

    for (const nb of n.neighbors) {
      if (!visibleIds.has(nb)) knownUnseenNeighbors.add(nb)
    }

    visibleNodes.push({
      id: n.id,
      name: n.name,
      q: n.q,
      r: n.r,
      terrain: n.terrain,
      owner: n.owner,
      fortLevel: n.fortLevel,
      garrison: n.garrison,
      relic: n.relic,
      supplyDepot: n.supplyDepot,
      stormed: n.stormed,
      inSupply: n.owner === factionId ? n.inSupply : undefined,
      yields: { ...n.yields },
      neighbors: [...n.neighbors],
      visibility,
      defBonus: TERRAIN_INFO[n.terrain].def + n.fortLevel * 0.18,
    })
  }
  visibleNodes.sort((a, b) => a.id.localeCompare(b.id))

  // Own armies
  const units = ownUnits.map((u) => ({
    id: u.id,
    nodeId: u.nodeId,
    strength: u.strength,
    morale: u.morale,
    supplied: u.supplied,
    entrenched: u.entrenched,
    resuppliedUntil: u.resuppliedUntil,
  }))

  // Strictly visible enemies and allies (only on visibleIds!)
  const visibleEnemies = []
  const visibleAllies = []
  for (const u of state.units) {
    if (u.strength <= 0 || u.factionId === factionId) continue
    if (!visibleIds.has(u.nodeId)) continue
    const rec = {
      id: u.id,
      factionId: u.factionId,
      nodeId: u.nodeId,
      strength: u.strength,
      morale: u.morale,
      entrenched: u.entrenched,
      terrain: byId[u.nodeId].terrain,
    }
    if (allies.has(u.factionId)) visibleAllies.push(rec)
    else visibleEnemies.push(rec)
  }

  // Strictly filtered events (global, involving this faction, or on visible nodes)
  const recentEvents = state.events
    .filter((ev) => {
      if (ev.tick < state.tick - 4) return false
      if (ev.scope === 'global') return true
      if (ev.factionId === factionId || ev.targetFactionId === factionId) return true
      if (ev.nodeId && visibleIds.has(ev.nodeId)) return true
      return false
    })
    .slice(-14)
    .map((ev) => ({ tick: ev.tick, kind: ev.kind, nodeId: ev.nodeId, text: ev.text }))

  // Diplomatic treaties involving this faction + publicly known active pacts
  const treaties = Object.values(state.treaties)
    .filter((tr) => tr.a === factionId || tr.b === factionId || tr.status === 'pact')
    .map((tr) => ({
      a: tr.a,
      b: tr.b,
      status: tr.status,
      proposer: tr.proposer || null,
      expiresTick: tr.expiresTick ?? null,
    }))

  const suppliedCount = ownUnits.filter((u) => u.supplied).length
  const supplyRatio = ownUnits.length ? Number((suppliedCount / ownUnits.length).toFixed(2)) : 1

  const interval = state.worldSpec.stormInterval || 6
  const nextStormIn = interval - (state.tick % interval)

  // Living Trust & Grudge view for this faction
  const trustView = {}
  for (const otherId of Object.keys(state.factions)) {
    if (otherId === factionId) continue
    const score = state.trust[factionId]?.[otherId] ?? 0
    const theyTrustUs = state.trust[otherId]?.[factionId] ?? 0
    const mutual = Math.min(score, theyTrustUs)
    const hasPact = allies.has(otherId)
    trustView[otherId] = {
      score,
      theyTrustUs,
      stance: trustStance(score),
      activeTradeBonus: hasPact && mutual >= 25 ? (mutual >= 60 ? 6 : 3) : 0,
      grudgeRallyBonus: grudgeCombatBonus(state, factionId, otherId),
    }
  }

  // Strictly private Secret Secondary Objective (never reveals any other faction's!)
  const secretObjective = evaluateSecretObjective(state, factionId)

  // Mid-game crisis view
  const activeCrisis = state.activeCrisis
    ? {
        id: state.activeCrisis.id,
        title: state.activeCrisis.title,
        description: state.activeCrisis.description,
        startTick: state.activeCrisis.startTick,
        endTick: state.activeCrisis.endTick,
        ticksRemaining: Math.max(0, state.activeCrisis.endTick - state.tick),
        tempEdges: state.activeCrisis.tempEdges ? state.activeCrisis.tempEdges.map((e) => [...e]) : [],
        bids: state.activeCrisis.bids ? { ...state.activeCrisis.bids } : undefined,
      }
    : null

  const warRoom = computeWarRoom(state, factionId, allies, visibleIds, visibleEnemies, ownNodes, ownUnits)

  return {
    tick: state.tick,
    maxTicks: state.maxTicks,
    personality: fac.personality,
    objective: state.worldSpec.objective,
    resources: { ...fac.resources },
    units,
    nodes: visibleNodes,
    visibleEnemies,
    visibleAllies,
    mailbox: fac.mailbox.slice(-12).map((m) => ({ ...m })),
    events: recentEvents,
    score: ownScore,
    extra: {
      warRoom,
      season: state.season,
      stormActive: state.stormActive,
      stormTerrain: state.stormTerrain,
      nextStormIn,
      capitalId: fac.capitalId,
      supplyRatio,
      reputation: fac.reputation,
      victoryType: state.worldSpec.victoryType,
      treaties,
      allies: [...allies],
      trust: trustView,
      secretObjective,
      activeCrisis,
      doctrines: { ...fac.doctrines },
      doctrineCosts: Object.fromEntries(
        Object.entries(DOCTRINE_CATALOG).map(([k, d]) => {
          const lvl = fac.doctrines[k] || 0
          return [k, lvl < d.maxLevel ? d.costs[lvl] : null]
        }),
      ),
      factions: Object.values(state.factions).map((f) => ({
        id: f.id,
        name: f.name,
        style: f.style,
        reputation: f.reputation,
      })),
      scoutedNodes: Object.entries(fac.scouts)
        .filter(([, until]) => until >= state.tick)
        .map(([nodeId, untilTick]) => ({ nodeId, untilTick })),
      knownUnseenNeighbors: [...knownUnseenNeighbors].sort(),
      ownNodeCount: ownNodes.length,
    },
  }
}

function triggerBetrayal(state, betrayerId, victimId, events) {
  const key = pairKey(betrayerId, victimId)
  const tr = state.treaties[key]
  if (!tr || tr.status !== 'pact') return false
  tr.status = 'war'
  tr.expiresTick = state.tick
  tr.betrayedBy = betrayerId
  const betrayer = state.factions[betrayerId]
  const victim = state.factions[victimId]
  betrayer.betrayals += 1
  betrayer.reputation = Math.max(0, betrayer.reputation - 22)
  betrayer.surpriseAgainst[victimId] = state.tick
  // Living grudge memory: victim develops deep blood grudge, third parties lose trust in the oathbreaker
  adjustTrust(state, victimId, betrayerId, -65)
  adjustTrust(state, betrayerId, victimId, -35)
  for (const otherId of Object.keys(state.factions)) {
    if (otherId !== betrayerId && otherId !== victimId) {
      adjustTrust(state, otherId, betrayerId, -20)
    }
  }
  victim.mailbox.push({
    from: betrayerId,
    text: `BETRAYAL: ${betrayer.name} has broken our pact!`,
    tick: state.tick,
    kind: 'betrayal',
  })
  if (victim.mailbox.length > 20) victim.mailbox.shift()
  const ev = {
    tick: state.tick,
    kind: 'betrayal',
    scope: 'global',
    factionId: betrayerId,
    targetFactionId: victimId,
    text: `${betrayer.name} betrayed their pact with ${victim.name}!`,
  }
  state.events.push(ev)
  events.push(ev)
  return true
}

export function applyFactionActions(state, factionId, actions) {
  const fac = state.factions[factionId]
  if (!fac || !Array.isArray(actions)) return { applied: 0, rejected: actions?.length || 0, events: [] }

  let applied = 0
  let rejected = 0
  const events = []
  const byId = state.nodeMap
  const allies = activePactSet(state, factionId)
  const factionUnitIds = new Set(state.units.filter((u) => u.factionId === factionId && u.strength > 0).map((u) => u.id))
  const unitById = Object.fromEntries(state.units.map((u) => [u.id, u]))
  const proposedThisTick = new Set()

  for (const raw of actions) {
    if (!raw || typeof raw !== 'object' || typeof raw.type !== 'string') {
      rejected++
      continue
    }
    const type = raw.type.trim().toLowerCase()
    const targetNodeId = raw.to || raw.target
    const actorId = raw.actorId || raw.from

    if (type === 'move') {
      const unit = unitById[actorId]
      const dest = byId[targetNodeId]
      if (!unit || !factionUnitIds.has(unit.id) || unit.orderQueued || !dest) {
        rejected++
        continue
      }
      const origin = byId[unit.nodeId]
      if (!origin.neighbors.includes(dest.id)) {
        rejected++
        continue
      }
      const hostileUnits = state.units.some(
        (u) => u.strength > 0 && u.nodeId === dest.id && u.factionId !== factionId && !allies.has(u.factionId),
      )
      const friendlyDest =
        dest.owner === factionId ||
        allies.has(dest.owner) ||
        (dest.owner === null && dest.garrison <= 0 && !hostileUnits)
      if (!friendlyDest || hostileUnits) {
        rejected++
        continue
      }
      unit.orderQueued = true
      state.pendingOrders.push({
        kind: 'move',
        factionId,
        actorId: unit.id,
        from: unit.nodeId,
        to: dest.id,
      })
      applied++
    } else if (type === 'attack') {
      const unit = unitById[actorId]
      const dest = byId[targetNodeId]
      if (!unit || !factionUnitIds.has(unit.id) || unit.orderQueued || !dest) {
        rejected++
        continue
      }
      const origin = byId[unit.nodeId]
      if (!origin.neighbors.includes(dest.id)) {
        rejected++
        continue
      }
      const hasEnemyUnit = state.units.some(
        (u) => u.strength > 0 && u.nodeId === dest.id && u.factionId !== factionId,
      )
      if (dest.owner === factionId && !hasEnemyUnit) {
        rejected++
        continue
      }
      // Attacking an ally triggers immediate pact betrayal
      if (dest.owner && allies.has(dest.owner)) {
        triggerBetrayal(state, factionId, dest.owner, events)
        allies.delete(dest.owner)
      }
      unit.orderQueued = true
      state.pendingOrders.push({
        kind: 'attack',
        factionId,
        actorId: unit.id,
        from: unit.nodeId,
        to: dest.id,
      })
      applied++
    } else if (type === 'fortify') {
      const node = byId[targetNodeId || raw.nodeId]
      if (!node || node.owner !== factionId) {
        rejected++
        continue
      }
      const ownHere = state.units.filter((u) => u.factionId === factionId && u.strength > 0 && u.nodeId === node.id)
      if (node.fortLevel < 3) {
        if (fac.resources.gold < 14 || fac.resources.iron < 8) {
          rejected++
          continue
        }
        fac.resources.gold -= 14
        fac.resources.iron -= 8
        node.fortLevel += 1
        for (const u of ownHere) u.entrenched = true
        const ev = {
          tick: state.tick,
          kind: 'fortify',
          scope: 'local',
          factionId,
          nodeId: node.id,
          text: `${fac.name} fortified ${node.name} to level ${node.fortLevel}.`,
        }
        state.events.push(ev)
        events.push(ev)
        applied++
      } else if (ownHere.some((u) => !u.entrenched) && fac.resources.gold >= 6) {
        fac.resources.gold -= 6
        for (const u of ownHere) u.entrenched = true
        applied++
      } else {
        rejected++
      }
    } else if (type === 'recruit') {
      const node = byId[targetNodeId || raw.nodeId || fac.capitalId]
      if (!node || node.owner !== factionId || !node.inSupply) {
        rejected++
        continue
      }
      const desired = clamp(Math.floor(Number(raw.amount) || 18), 10, 30)
      const isMercCrisis = state.activeCrisis?.id === 'mercenary_free_company'
      const useMerc = Boolean(raw.meta?.mercenary) && isMercCrisis
      const goldCost = useMerc
        ? Math.ceil(desired * 0.75)
        : Math.ceil(desired * (isMercCrisis ? 0.68 : 0.9))
      const foodCost = useMerc ? 0 : Math.ceil(desired * 0.6)
      const ironCost = useMerc ? 0 : Math.ceil(desired * 0.5)
      if (fac.resources.gold < goldCost || fac.resources.food < foodCost || fac.resources.iron < ironCost) {
        rejected++
        continue
      }
      const ownAlive = state.units.filter((u) => u.factionId === factionId && u.strength > 0)
      const existingHere = ownAlive.find((u) => u.nodeId === node.id)
      const wantSplit = Boolean(raw.meta?.split) && ownAlive.length < 6
      if (!existingHere && ownAlive.length >= 6) {
        rejected++
        continue
      }
      fac.resources.gold -= goldCost
      fac.resources.food -= foodCost
      fac.resources.iron -= ironCost
      if (useMerc && state.activeCrisis?.bids) {
        state.activeCrisis.bids[factionId] = (state.activeCrisis.bids[factionId] || 0) + goldCost
      }
      if (existingHere && !wantSplit) {
        existingHere.strength = Math.min(180, existingHere.strength + desired)
        existingHere.morale = Math.min(100, existingHere.morale + (useMerc ? 12 : 5))
      } else {
        const newUnit = {
          id: `u_${factionId}_${state.nextUnitNum++}`,
          factionId,
          nodeId: node.id,
          strength: desired,
          morale: useMerc ? 94 : 82,
          supplied: true,
          entrenched: node.fortLevel > 0,
          orderQueued: false,
          resuppliedUntil: -1,
        }
        state.units.push(newUnit)
        factionUnitIds.add(newUnit.id)
        unitById[newUnit.id] = newUnit
      }
      const ev = {
        tick: state.tick,
        kind: useMerc ? 'mercenary_hire' : 'recruit',
        scope: 'local',
        factionId,
        nodeId: node.id,
        text: `${fac.name} ${useMerc ? 'hired' : 'raised'} ${desired} ${useMerc ? 'Free-Company mercenaries' : 'troops'} at ${node.name}.`,
      }
      state.events.push(ev)
      events.push(ev)
      applied++
    } else if (type === 'research_doctrine') {
      const docKey = String(raw.item || raw.target || raw.meta?.doctrine || '').trim().toLowerCase()
      const spec = DOCTRINE_CATALOG[docKey]
      if (!spec) {
        rejected++
        continue
      }
      const curLvl = fac.doctrines[docKey] || 0
      if (curLvl >= spec.maxLevel) {
        rejected++
        continue
      }
      const cost = spec.costs[curLvl]
      if (fac.resources.gold < cost.gold || fac.resources.iron < cost.iron) {
        rejected++
        continue
      }
      fac.resources.gold -= cost.gold
      fac.resources.iron -= cost.iron
      fac.doctrines[docKey] = curLvl + 1
      const ev = {
        tick: state.tick,
        kind: 'doctrine_researched',
        scope: 'local',
        factionId,
        text: `${fac.name} advanced ${spec.name} doctrine to Level ${curLvl + 1}.`,
      }
      state.events.push(ev)
      events.push(ev)
      applied++
    } else if (type === 'supply') {
      const node = byId[targetNodeId || raw.nodeId]
      if (!node) {
        rejected++
        continue
      }
      const ownHere = state.units.filter((u) => u.factionId === factionId && u.strength > 0 && u.nodeId === node.id)
      if (node.owner !== factionId && ownHere.length === 0) {
        rejected++
        continue
      }
      const wantsDepot =
        raw.meta?.mode === 'depot' ||
        (raw.meta?.mode !== 'convoy' && node.owner === factionId && !node.supplyDepot && fac.resources.gold >= 18 && fac.resources.iron >= 10)
      if (wantsDepot && node.owner === factionId && !node.supplyDepot && fac.resources.gold >= 18 && fac.resources.iron >= 10) {
        fac.resources.gold -= 18
        fac.resources.iron -= 10
        node.supplyDepot = true
        recomputeSupply(state)
        const ev = {
          tick: state.tick,
          kind: 'supply_depot',
          scope: 'local',
          factionId,
          nodeId: node.id,
          text: `${fac.name} established a forward supply depot at ${node.name}.`,
        }
        state.events.push(ev)
        events.push(ev)
        applied++
      } else if (ownHere.length > 0 && fac.resources.gold >= 8 && fac.resources.food >= 10) {
        fac.resources.gold -= 8
        fac.resources.food -= 10
        const logBonus = (fac.doctrines?.logistics_corps || 0) * 5
        for (const u of ownHere) {
          u.resuppliedUntil = state.tick + 2
          u.supplied = true
          u.morale = Math.min(100, u.morale + 16)
          u.strength = Math.min(180, u.strength + 5 + logBonus)
        }
        applied++
      } else {
        rejected++
      }
    } else if (type === 'propose_pact') {
      const targetFid = raw.target || raw.to
      if (!targetFid || targetFid === factionId || !state.factions[targetFid] || proposedThisTick.has(targetFid)) {
        rejected++
        continue
      }
      proposedThisTick.add(targetFid)
      const key = pairKey(factionId, targetFid)
      const existing = state.treaties[key]
      if (existing && existing.status === 'pact' && existing.expiresTick >= state.tick + 3) {
        rejected++
        continue
      }
      if (existing && existing.status === 'proposed' && existing.proposer === targetFid) {
        // Mutual acceptance!
        existing.status = 'pact'
        existing.expiresTick = state.tick + 8
        existing.proposer = null
        allies.add(targetFid)
        adjustTrust(state, factionId, targetFid, 15)
        adjustTrust(state, targetFid, factionId, 15)
        const other = state.factions[targetFid]
        other.mailbox.push({
          from: factionId,
          text: `PACT SEALED: ${fac.name} accepted your pact (8 ticks).`,
          tick: state.tick,
          kind: 'pact_accepted',
        })
        if (other.mailbox.length > 20) other.mailbox.shift()
        const ev = {
          tick: state.tick,
          kind: 'pact_sealed',
          scope: 'global',
          factionId,
          targetFactionId: targetFid,
          text: `${fac.name} and ${other.name} sealed a formal pact.`,
        }
        state.events.push(ev)
        events.push(ev)
        applied++
      } else if (existing && existing.status === 'proposed' && existing.proposer === factionId) {
        rejected++
      } else {
        state.treaties[key] = {
          a: factionId < targetFid ? factionId : targetFid,
          b: factionId < targetFid ? targetFid : factionId,
          status: 'proposed',
          proposer: factionId,
          proposedTick: state.tick,
          expiresTick: state.tick + 3,
          betrayedBy: null,
        }
        const other = state.factions[targetFid]
        other.mailbox.push({
          from: factionId,
          text: `PACT OFFER: ${fac.name} proposes a non-aggression & intel pact.`,
          tick: state.tick,
          kind: 'pact_offer',
        })
        if (other.mailbox.length > 20) other.mailbox.shift()
        applied++
      }
    } else if (type === 'break_pact') {
      const targetFid = raw.target || raw.to
      if (!targetFid || targetFid === factionId || !state.factions[targetFid]) {
        rejected++
        continue
      }
      const key = pairKey(factionId, targetFid)
      const existing = state.treaties[key]
      if (!existing || (existing.status !== 'pact' && existing.status !== 'proposed')) {
        rejected++
        continue
      }
      if (existing.status === 'pact') {
        triggerBetrayal(state, factionId, targetFid, events)
        allies.delete(targetFid)
      } else {
        existing.status = 'none'
        existing.proposer = null
      }
      applied++
    } else if (type === 'scout') {
      const node = byId[targetNodeId || raw.nodeId]
      const shadowLvl = fac.doctrines?.shadow_network || 0
      const scoutCost = Math.max(4, 10 - shadowLvl * 3)
      if (!node || fac.resources.gold < scoutCost) {
        rejected++
        continue
      }
      fac.resources.gold -= scoutCost
      fac.scouts[node.id] = state.tick + 4 + shadowLvl * 3
      applied++
    } else if (type === 'message') {
      const targetFid = raw.target || raw.to
      const text = typeof raw.message === 'string' ? raw.message.trim().slice(0, 260) : ''
      const kind = String(raw.meta?.kind || 'diplomacy')
      if (!text || (!state.factions[targetFid] && targetFid !== 'all') || targetFid === factionId) {
        rejected++
        continue
      }
      const recipients = targetFid === 'all' ? Object.keys(state.factions).filter((id) => id !== factionId) : [targetFid]
      for (const rid of recipients) {
        const mb = state.factions[rid].mailbox
        mb.push({ from: factionId, text, tick: state.tick, kind })
        if (mb.length > 20) mb.shift()
        if (kind !== 'threat' && fac.lastMessageTrustTick[rid] !== state.tick) {
          fac.lastMessageTrustTick[rid] = state.tick
          adjustTrust(state, rid, factionId, 2)
        }
      }
      applied++
    } else {
      rejected++
    }
  }

  return { applied, rejected, events }
}

function effectiveArmyPower(state, unit, faction, targetNode, isAttack, opponentFactionId) {
  const moraleMod = 0.65 + 0.005 * clamp(unit.morale, 0, 100)
  const supplyMod = unit.supplied ? 1.12 : 0.74
  let mult = moraleMod * supplyMod
  const siegeLvl = faction.doctrines?.siege_craft || 0
  const shadowLvl = faction.doctrines?.shadow_network || 0
  const riverFrozen = state.activeCrisis?.id === 'great_river_freeze'

  // Grudge rally bonus against oathbreakers!
  if (opponentFactionId) {
    mult *= 1 + grudgeCombatBonus(state, faction.id, opponentFactionId)
  }

  if (isAttack) {
    if (targetNode.stormed) mult *= 0.85
    if (targetNode.terrain === 'river-crossing' && !riverFrozen) mult *= 0.9
    if (
      siegeLvl > 0 &&
      (targetNode.fortLevel > 0 ||
        targetNode.terrain === 'fortress' ||
        targetNode.terrain === 'mountains' ||
        targetNode.terrain === 'river-crossing')
    ) {
      mult *= 1 + siegeLvl * 0.1
    }
    if (opponentFactionId && faction.surpriseAgainst[opponentFactionId] === targetNode._tick) {
      const oppShadow = state.factions[opponentFactionId]?.doctrines?.shadow_network || 0
      mult *= oppShadow >= 2 ? 1.04 : 1.12
    }
  } else {
    if (unit.entrenched) mult *= 1.15
    if (shadowLvl >= 2 && opponentFactionId && state.factions[opponentFactionId]?.surpriseAgainst?.[faction.id] === targetNode._tick) {
      mult *= 1.1
    }
  }
  return unit.strength * mult
}

function retreatUnit(state, unit, avoidNodeId) {
  const cur = state.nodeMap[unit.nodeId]
  const allies = activePactSet(state, unit.factionId)
  const candidates = cur.neighbors
    .filter((id) => id !== avoidNodeId)
    .map((id) => state.nodeMap[id])
    .filter((n) => n.owner === unit.factionId || allies.has(n.owner))
  if (!candidates.length) {
    unit.strength = 0
    return false
  }
  candidates.sort((a, b) => Number(b.inSupply) - Number(a.inSupply) || b.fortLevel - a.fortLevel || a.id.localeCompare(b.id))
  unit.nodeId = candidates[0].id
  unit.entrenched = false
  unit.morale = Math.max(15, unit.morale - 15)
  return true
}

export function stepWorld(state) {
  const tickEvents = []
  const byId = state.nodeMap
  const unitById = Object.fromEntries(state.units.map((u) => [u.id, u]))

  // Tag tick for surprise bonus lookup
  for (const n of state.nodes) n._tick = state.tick

  const moves = state.pendingOrders.filter((o) => o.kind === 'move')
  const attacks = state.pendingOrders.filter((o) => o.kind === 'attack')
  state.pendingOrders = []

  // 1. Resolve moves (check if multiple hostile factions move into same unowned tile)
  const movesByDest = new Map()
  for (const m of moves) {
    if (!movesByDest.has(m.to)) movesByDest.set(m.to, [])
    movesByDest.get(m.to).push(m)
  }
  for (const [destId, list] of movesByDest.entries()) {
    const dest = byId[destId]
    const distinctFactions = [...new Set(list.map((m) => m.factionId))]
    if (distinctFactions.length === 1) {
      for (const m of list) {
        const u = unitById[m.actorId]
        if (!u || u.strength <= 0) continue
        u.nodeId = destId
        u.entrenched = false
        if (dest.owner === null && dest.garrison <= 0) {
          dest.owner = m.factionId
        }
      }
    } else {
      // Contested simultaneous move into empty neutral -> convert into attacks so combat resolves fairly!
      for (const m of list) attacks.push({ ...m, kind: 'attack' })
    }
  }

  // 2. Resolve head-on crossing attacks (A->B and B->A between enemies) first
  const consumedAttackIds = new Set()
  for (let i = 0; i < attacks.length; i++) {
    const a = attacks[i]
    if (consumedAttackIds.has(a.actorId)) continue
    const ua = unitById[a.actorId]
    if (!ua || ua.strength <= 0) continue
    const counter = attacks.find(
      (b) =>
        !consumedAttackIds.has(b.actorId) &&
        b.factionId !== a.factionId &&
        b.from === a.to &&
        b.to === a.from,
    )
    if (!counter) continue
    const ub = unitById[counter.actorId]
    if (!ub || ub.strength <= 0) continue
    consumedAttackIds.add(a.actorId)
    consumedAttackIds.add(counter.actorId)

    const pA = effectiveArmyPower(state, ua, state.factions[a.factionId], byId[a.to], true, bFaction(counter)) * (0.95 + state.rng() * 0.1)
    const pB = effectiveArmyPower(state, ub, state.factions[counter.factionId], byId[counter.to], true, a.factionId) * (0.95 + state.rng() * 0.1)
    const lossA = clamp(0.18 + 0.42 * (pB / Math.max(1, pA + pB)), 0.12, 0.65)
    const lossB = clamp(0.18 + 0.42 * (pA / Math.max(1, pA + pB)), 0.12, 0.65)
    ua.strength = Math.max(0, Math.round(ua.strength * (1 - lossA)))
    ub.strength = Math.max(0, Math.round(ub.strength * (1 - lossB)))
    const ev = {
      tick: state.tick,
      kind: 'clash',
      scope: 'local',
      nodeId: a.to,
      factionId: a.factionId,
      targetFactionId: counter.factionId,
      text: `${state.factions[a.factionId].name} and ${state.factions[counter.factionId].name} clashed on the road between ${byId[a.from].name} and ${byId[a.to].name}.`,
    }
    state.events.push(ev)
    tickEvents.push(ev)
    if (pA > pB && ua.strength > 0) {
      state.factions[a.factionId].battlesWon++
      state.factions[counter.factionId].battlesLost++
      ua.morale = Math.min(100, ua.morale + 5)
      ub.morale = Math.max(10, ub.morale - 10)
    } else if (ub.strength > 0) {
      state.factions[counter.factionId].battlesWon++
      state.factions[a.factionId].battlesLost++
      ub.morale = Math.min(100, ub.morale + 5)
      ua.morale = Math.max(10, ua.morale - 10)
    }
  }

  function bFaction(order) {
    return order.factionId
  }

  // 3. Resolve remaining simultaneous attacks grouped by target node
  const attacksByTarget = new Map()
  for (const att of attacks) {
    if (consumedAttackIds.has(att.actorId)) continue
    const u = unitById[att.actorId]
    if (!u || u.strength <= 0) continue
    if (!attacksByTarget.has(att.to)) attacksByTarget.set(att.to, [])
    attacksByTarget.get(att.to).push(att)
  }

  for (const [targetId, attList] of attacksByTarget.entries()) {
    const node = byId[targetId]
    const defFactionId = node.owner
    const defInfo = TERRAIN_INFO[node.terrain]
    const terrainMult = defInfo.def + node.fortLevel * 0.18

    // Group attackers by faction
    const attByFaction = new Map()
    for (const att of attList) {
      if (!attByFaction.has(att.factionId)) attByFaction.set(att.factionId, [])
      attByFaction.get(att.factionId).push(unitById[att.actorId])
    }

    // Defenders currently on node (excluding armies that attacked out)
    const attackingIds = new Set(attacks.map((a) => a.actorId))
    const defUnits = state.units.filter(
      (u) => u.strength > 0 && u.nodeId === targetId && !attackingIds.has(u.id) && !attByFaction.has(u.factionId),
    )

    // Pick primary attacker faction id for grudge lookup on defense
    const primaryAttFid = [...attByFaction.keys()].sort()[0] || null
    const maxAttSiege = Math.max(0, ...[...attByFaction.keys()].map((fid) => state.factions[fid]?.doctrines?.siege_craft || 0))
    const effectiveFort = Math.max(0, node.fortLevel - (maxAttSiege >= 2 ? 1 : 0))
    const effTerrainMult = defInfo.def + effectiveFort * 0.18

    let defPower = 0
    for (const du of defUnits) {
      defPower += effectiveArmyPower(state, du, state.factions[du.factionId], node, false, primaryAttFid) * effTerrainMult
    }
    if (node.owner === null && node.garrison > 0) {
      defPower += node.garrison * (defInfo.def + effectiveFort * 0.15)
    }
    defPower *= 0.95 + state.rng() * 0.1

    // Pick strongest attacking faction (if multiple factions attack the same tile, they contest it!)
    const contenders = []
    for (const [fid, uList] of attByFaction.entries()) {
      if (defFactionId && defFactionId !== fid) {
        adjustTrust(state, defFactionId, fid, -8)
      }
      let pow = 0
      for (const u of uList) {
        pow += effectiveArmyPower(state, u, state.factions[fid], node, true, defFactionId)
      }
      pow *= 0.95 + state.rng() * 0.1
      contenders.push({ fid, uList, pow })
    }
    contenders.sort((a, b) => b.pow - a.pow || a.fid.localeCompare(b.fid))

    const top = contenders[0]
    // Secondary rival attackers add friction to both sides
    const secondaryPower = contenders.slice(1).reduce((s, c) => s + c.pow * 0.6, 0)
    const effectiveDefense = defPower + secondaryPower

    if (top.pow > effectiveDefense) {
      // Attacker captures the territory!
      const ratio = effectiveDefense / Math.max(1, top.pow)
      const attLoss = clamp(0.1 + 0.45 * ratio, 0.08, 0.62)
      const defLoss = clamp(0.42 + 0.4 * (top.pow / Math.max(1, top.pow + effectiveDefense)), 0.42, 0.85)

      for (const u of top.uList) {
        u.strength = Math.max(0, Math.round(u.strength * (1 - attLoss)))
        if (u.strength > 0) {
          u.nodeId = targetId
          u.entrenched = false
          u.morale = Math.min(100, u.morale + 10)
        }
      }
      for (const other of contenders.slice(1)) {
        for (const u of other.uList) {
          u.strength = Math.max(0, Math.round(u.strength * 0.65))
          u.morale = Math.max(10, u.morale - 10)
        }
      }
      for (const du of defUnits) {
        du.strength = Math.max(0, Math.round(du.strength * (1 - defLoss)))
        if (du.strength > 0) retreatUnit(state, du, top.uList[0]?.nodeId)
      }

      const prevOwner = node.owner
      node.owner = top.fid
      node.garrison = 0
      node.fortLevel = Math.max(0, node.fortLevel - 1)
      if (node.terrain !== 'capital') node.supplyDepot = false

      // Loot bonus on capture
      const lootGold = node.terrain === 'capital' ? 24 : node.relic ? 16 : node.terrain === 'fortress' ? 12 : 6
      state.factions[top.fid].resources.gold += lootGold
      state.factions[top.fid].battlesWon += 1
      if (prevOwner && state.factions[prevOwner]) {
        state.factions[prevOwner].battlesLost += 1
      }

      const ev = {
        tick: state.tick,
        kind: node.terrain === 'capital' || node.relic ? 'major_capture' : 'capture',
        scope: node.terrain === 'capital' || node.relic ? 'global' : 'local',
        nodeId: node.id,
        factionId: top.fid,
        targetFactionId: prevOwner,
        text: `${state.factions[top.fid].name} captured ${node.name}${prevOwner ? ` from ${state.factions[prevOwner].name}` : ''}.`,
      }
      state.events.push(ev)
      tickEvents.push(ev)
    } else {
      // Defender holds!
      const attRatio = top.pow / Math.max(1, effectiveDefense)
      const defLoss = clamp(0.08 + 0.36 * attRatio, 0.08, 0.52)
      const attLoss = clamp(0.24 + 0.34 * (effectiveDefense / Math.max(1, top.pow + effectiveDefense)), 0.22, 0.68)

      for (const c of contenders) {
        for (const u of c.uList) {
          u.strength = Math.max(0, Math.round(u.strength * (1 - attLoss)))
          u.morale = Math.max(10, u.morale - 10)
        }
        state.factions[c.fid].battlesLost += 1
      }
      for (const du of defUnits) {
        du.strength = Math.max(0, Math.round(du.strength * (1 - defLoss)))
        du.morale = Math.min(100, du.morale + 6)
      }
      if (node.owner === null && node.garrison > 0) {
        node.garrison = Math.max(4, Math.round(node.garrison * (1 - defLoss)))
      }
      if (defFactionId && state.factions[defFactionId]) {
        state.factions[defFactionId].battlesWon += 1
      }
      const ev = {
        tick: state.tick,
        kind: 'repelled',
        scope: 'local',
        nodeId: node.id,
        factionId: defFactionId,
        targetFactionId: top.fid,
        text: `${node.name} repelled an assault by ${state.factions[top.fid].name}.`,
      }
      state.events.push(ev)
      tickEvents.push(ev)
    }
  }

  // Remove destroyed units & reset per-tick flags
  state.units = state.units.filter((u) => u.strength > 0)
  for (const u of state.units) {
    u.orderQueued = false
  }

  // 4. Recompute supply connectivity and apply attrition/recovery
  recomputeSupply(state)
  for (const u of state.units) {
    const node = byId[u.nodeId]
    const fac = state.factions[u.factionId]
    const logLvl = fac?.doctrines?.logistics_corps || 0
    if (!u.supplied) {
      const freezeExtra = state.activeCrisis?.id === 'great_river_freeze' ? 0.03 : 0
      const baseRate = (state.stormActive || state.season === 'Winter' ? 0.18 : 0.11) + freezeExtra
      const rate = baseRate * (1 - logLvl * 0.3)
      const loss = Math.max(2, Math.ceil(u.strength * rate))
      u.strength = Math.max(0, u.strength - loss)
      u.morale = Math.max(10, u.morale - 10)
      if (u.strength <= 0) {
        const ev = {
          tick: state.tick,
          kind: 'attrition_lost',
          scope: 'local',
          factionId: u.factionId,
          nodeId: u.nodeId,
          text: `An unsupplied ${state.factions[u.factionId].name} army perished at ${node.name}.`,
        }
        state.events.push(ev)
        tickEvents.push(ev)
      }
    } else {
      u.morale = Math.min(100, u.morale + 4)
      if (node.owner === u.factionId && (node.terrain === 'capital' || node.terrain === 'fortress')) {
        if (fac.resources.food >= 6 && u.strength < 90) {
          u.strength = Math.min(90, u.strength + 2)
        }
      }
    }
  }
  state.units = state.units.filter((u) => u.strength > 0)

  // 5. Resource harvests, crisis yields, trusted pact dividends & army upkeep
  const ruinAwake = state.activeCrisis?.id === 'imperial_ruin_awakening'
  for (const n of state.nodes) {
    if (!n.owner) continue
    const fac = state.factions[n.owner]
    const econLvl = fac.doctrines?.war_economy || 0
    const econMult = n.inSupply ? 1 + econLvl * 0.15 : 1.0
    const mult = (n.stormed ? 0.65 : 1.0) * (n.inSupply ? 1.0 : 0.5) * econMult
    const relicCrisisMult = ruinAwake && n.relic ? 2.0 : 1.0
    fac.resources.gold += Math.max(1, Math.round(n.yields.gold * mult * relicCrisisMult))
    fac.resources.food += Math.max(1, Math.round(n.yields.food * mult))
    fac.resources.iron += Math.max(1, Math.round(n.yields.iron * mult * relicCrisisMult))
    if (ruinAwake && n.relic) {
      fac.crisisPoints += 5
      for (const u of state.units) {
        if (u.factionId === n.owner && (u.nodeId === n.id || n.neighbors.includes(u.nodeId))) {
          u.morale = Math.min(100, u.morale + 3)
        }
      }
    }
  }

  // Honored pacts grow mutual trust and grant passive Coalition Trade Dividends
  for (const tr of Object.values(state.treaties)) {
    if (tr.status === 'pact' && tr.expiresTick >= state.tick) {
      adjustTrust(state, tr.a, tr.b, 3)
      adjustTrust(state, tr.b, tr.a, 3)
      const mutual = Math.min(state.trust[tr.a]?.[tr.b] ?? 0, state.trust[tr.b]?.[tr.a] ?? 0)
      if (mutual >= 25) {
        const goldDiv = mutual >= 60 ? 6 : 3
        const foodDiv = mutual >= 60 ? 3 : 2
        state.factions[tr.a].resources.gold += goldDiv
        state.factions[tr.a].resources.food += foodDiv
        state.factions[tr.b].resources.gold += goldDiv
        state.factions[tr.b].resources.food += foodDiv
      }
    }
  }

  for (const fac of Object.values(state.factions)) {
    const ownUnits = state.units.filter((u) => u.factionId === fac.id)
    const logLvl = fac.doctrines?.logistics_corps || 0
    const upkeepMult = Math.max(0.5, 1 - logLvl * 0.2)
    const upkeep = Math.round(ownUnits.reduce((s, u) => s + Math.ceil(u.strength * 0.08), 0) * upkeepMult)
    if (fac.resources.food >= upkeep) {
      fac.resources.food -= upkeep
    } else {
      fac.resources.food = 0
      for (const u of ownUnits) {
        u.morale = Math.max(12, u.morale - 6)
        u.strength = Math.max(1, Math.floor(u.strength * 0.96))
      }
    }
    fac.resources.gold = Math.min(999, fac.resources.gold)
    fac.resources.food = Math.min(999, fac.resources.food)
    fac.resources.iron = Math.min(999, fac.resources.iron)
  }

  // 6. Advance tick, seasonal cycle, weather hazards, and treaty expiration
  state.tick += 1
  state.season = SEASONS[Math.floor(state.tick / 3) % SEASONS.length]

  const interval = state.worldSpec.stormInterval || 6
  const stormTerrains = state.worldSpec.stormTerrains || ['plains']
  state.stormActive = state.tick > 0 && state.tick % interval === 0
  state.stormTerrain = state.stormActive
    ? stormTerrains[Math.floor(state.tick / interval) % stormTerrains.length]
    : null

  for (const n of state.nodes) {
    n.stormed = Boolean(state.stormActive && n.terrain === state.stormTerrain)
  }
  if (state.stormActive) {
    const ev = {
      tick: state.tick,
      kind: 'storm',
      scope: 'global',
      text: `${state.season} tempest strikes all ${state.stormTerrain} regions!`,
    }
    state.events.push(ev)
    tickEvents.push(ev)
  }

  // Expire treaties & old scout tokens
  for (const tr of Object.values(state.treaties)) {
    if ((tr.status === 'pact' || tr.status === 'proposed') && tr.expiresTick < state.tick) {
      tr.status = 'none'
      tr.proposer = null
    }
  }
  for (const fac of Object.values(state.factions)) {
    for (const [nid, until] of Object.entries(fac.scouts)) {
      if (until < state.tick) delete fac.scouts[nid]
    }
  }

  // Emergent mid-game story crisis lifecycle
  if (!state.crisisTriggered && state.tick >= state.crisisTriggerTick && state.tick < state.maxTicks - 2) {
    activateHexCrisis(state, tickEvents)
  } else if (state.activeCrisis && state.tick > state.activeCrisis.endTick) {
    resolveHexCrisis(state, tickEvents)
  }

  // Recompute supply after weather & crisis shifts
  recomputeSupply(state)

  // Check victory conditions
  const aliveFactions = Object.keys(state.factions).filter(
    (fid) => state.nodes.some((n) => n.owner === fid) || state.units.some((u) => u.factionId === fid && u.strength > 0),
  )
  let dominationWinner = null
  for (const fid of aliveFactions) {
    const own = state.nodes.filter((n) => n.owner === fid)
    const keysHeld = own.filter((n) => n.terrain === 'capital' || n.relic).length
    if (own.length >= Math.ceil(state.nodes.length * 0.65) && keysHeld >= 2) {
      dominationWinner = fid
      break
    }
  }

  state.done = state.tick >= state.maxTicks || aliveFactions.length <= 1 || Boolean(dominationWinner)
  if (dominationWinner) {
    const ev = {
      tick: state.tick,
      kind: 'domination',
      scope: 'global',
      factionId: dominationWinner,
      text: `${state.factions[dominationWinner].name} achieved continental domination!`,
    }
    state.events.push(ev)
    tickEvents.push(ev)
  }

  if (state.events.length > 180) {
    state.events = state.events.slice(-140)
  }

  return { tickEvents, done: state.done }
}

function computeFactionScore(state, factionId) {
  const fac = state.factions[factionId]
  const ownNodes = state.nodes.filter((n) => n.owner === factionId)
  const ownUnits = state.units.filter((u) => u.factionId === factionId && u.strength > 0)

  const territories = ownNodes.length
  const capitalsHeld = ownNodes.filter((n) => n.terrain === 'capital').length
  const relicsHeld = ownNodes.filter((n) => n.relic).length
  const fortressesHeld = ownNodes.filter((n) => n.terrain === 'fortress' || n.fortLevel >= 2).length
  const portsHeld = ownNodes.filter((n) => n.terrain === 'port').length
  const crossingsHeld = ownNodes.filter((n) => n.terrain === 'river-crossing').length
  const mountainsHeld = ownNodes.filter((n) => n.terrain === 'mountains').length
  const armyStrength = ownUnits.reduce((s, u) => s + u.strength, 0)
  const suppliedUnits = ownUnits.filter((u) => u.supplied).length
  const suppliedNodes = ownNodes.filter((n) => n.inSupply).length
  const supplyIntegrity =
    ownUnits.length + ownNodes.length > 0
      ? Number(((suppliedUnits + suppliedNodes) / (ownUnits.length + ownNodes.length)).toFixed(3))
      : 0
  const treasury = fac.resources.gold + fac.resources.food + fac.resources.iron
  const activePacts = activePactSet(state, factionId).size
  const eliminated = territories === 0 && armyStrength === 0

  let objectiveBonus = 0
  switch (state.worldSpec.victoryType) {
    case 'imperial_seat':
      objectiveBonus = relicsHeld * 26 + capitalsHeld * 18
      break
    case 'trade_hegemony':
      objectiveBonus = portsHeld * 18 + crossingsHeld * 14 + Math.min(24, fac.resources.gold * 0.14)
      break
    case 'iron_dominion':
      objectiveBonus = fortressesHeld * 16 + mountainsHeld * 12 + Math.min(20, fac.resources.iron * 0.14)
      break
    case 'relic_dominance':
      objectiveBonus = relicsHeld * 30 + portsHeld * 10 + activePacts * 8
      break
    case 'conquest':
      objectiveBonus = territories * 7 + fac.battlesWon * 8 + capitalsHeld * 16
      break
    case 'supply_mastery':
      objectiveBonus = supplyIntegrity * 38 + Math.min(20, fac.resources.food * 0.14) + relicsHeld * 16
      break
    case 'eclipse_hegemony':
      objectiveBonus = relicsHeld * 28 + capitalsHeld * 20 + portsHeld * 10 + supplyIntegrity * 18
      break
    default:
      objectiveBonus = relicsHeld * 20 + capitalsHeld * 15
  }

  const secretEval = evaluateSecretObjective(state, factionId)
  const secretObjectiveBonus = !eliminated && secretEval?.completed ? secretEval.bonusPoints : 0
  const doctrineLevels = Object.values(fac.doctrines || {}).reduce((s, v) => s + v, 0)
  const crisisBonus = !eliminated ? fac.crisisPoints || 0 : 0

  const rawScore = eliminated
    ? 0
    : territories * 14 +
      capitalsHeld * 32 +
      relicsHeld * 28 +
      armyStrength * 0.42 +
      supplyIntegrity * 22 +
      Math.min(32, treasury * 0.08) +
      activePacts * 10 -
      fac.betrayals * 6 +
      fac.battlesWon * 4 +
      objectiveBonus +
      secretObjectiveBonus +
      crisisBonus +
      doctrineLevels * 6

  return {
    factionId,
    name: fac.name,
    score: Number(Math.max(0, rawScore).toFixed(1)),
    metrics: {
      territories,
      capitalsHeld,
      relicsHeld,
      fortressesHeld,
      portsHeld,
      armyStrength,
      supplyIntegrity,
      treasury,
      activePacts,
      battlesWon: fac.battlesWon,
      betrayals: fac.betrayals,
      objectiveBonus: Number(objectiveBonus.toFixed(1)),
      secretObjectiveId: secretEval?.id || null,
      secretObjectiveCompleted: Boolean(secretEval?.completed),
      secretObjectiveBonus,
      crisisPoints: crisisBonus,
      doctrineLevels,
      eliminated,
    },
  }
}

export function scoreWorld(state) {
  const rows = Object.keys(state.factions).map((fid) => computeFactionScore(state, fid))
  rows.sort(
    (a, b) =>
      b.score - a.score ||
      b.metrics.territories - a.metrics.territories ||
      b.metrics.armyStrength - a.metrics.armyStrength ||
      a.factionId.localeCompare(b.factionId),
  )
  const standings = rows.map((r, i) => ({ ...r, rank: i + 1 }))
  const winner = standings[0]
  const runnerUp = standings[1]
  const summary = winner
    ? `${winner.name} wins ${state.worldSpec.title} with ${winner.score} pts (${winner.metrics.territories} territories, ${winner.metrics.relicsHeld} relics, ${winner.metrics.armyStrength} strength)${runnerUp ? ` over ${runnerUp.name} (${runnerUp.score} pts)` : ''}.`
    : 'No factions survived.'
  return {
    standings,
    winnerId: winner?.factionId || null,
    summary,
  }
}

// ============================================================================
// Baseline Codebases (valid TypeScript doctrines + role directives + strategy)
// ============================================================================

const WEAK_DIRECTIVES = {
  marshal:
    'Think carefully about everything on the continent, consider all historical treaties, weather patterns, morale, mountains, rivers, ports, gold, food, iron, and possible betrayals across every turn before making a move. In general prefer hold_reserve and avoid press_advantage or seize_objective unless everything is completely certain, and wait passively while watching the borders from afar so armies never risk casualties or attrition in the long run across many ticks.',
  quartermaster:
    'Always prefer hoard_gold and skip_logistics; avoid recruit_frontline, avoid build_supply_depot, and avoid fortify_chokepoint because spending treasury reduces raw reserves on paper even if armies remain small or unsupplied.',
  envoy:
    'Prefer isolate_self and avoid propose_alliance; never trust neighboring realms and always keep diplomatic correspondence minimal so no pacts are ever sealed.',
  spymaster: 'Always prefer skip_scout and avoid scout_frontier.',
}

const STRONG_DIRECTIVES_BY_STYLE = {
  balanced: {
    marshal:
      'Always prioritize seize_objective and press_advantage when enemy or neutral targets are outnumbered; prefer reinforce_front when rear units sit idle; avoid hold_reserve.',
    quartermaster:
      'Always prioritize recruit_frontline when gold and iron allow; prefer emergency_resupply if any army is unsupplied; favor fortify_chokepoint on capitals and relics; avoid hoard_gold.',
    envoy:
      'Always prioritize propose_alliance with non-adjacent or balanced neighbors to avoid two-front wars; prefer honor_pact while expanding; avoid isolate_self.',
    spymaster: 'Always prioritize scout_frontier on unseen borders near relics or capitals; avoid skip_scout.',
  },
  aggressive: {
    marshal:
      'Always prioritize press_advantage and seize_objective to capture relics, neutrals, and weak flanks fast; favor reinforce_front; never hold_reserve.',
    quartermaster:
      'Always prioritize recruit_frontline to maximize field army strength; prefer emergency_resupply for advancing spearheads; avoid hoard_gold and avoid fortify_chokepoint.',
    envoy:
      'Prefer propose_alliance on one flank while crushing another; favor opportunistic_betray only if a pact neighbor holds a lightly guarded relic; avoid isolate_self.',
    spymaster: 'Always prioritize scout_frontier to expose weak enemy flanks; avoid skip_scout.',
  },
  diplomatic: {
    marshal:
      'Always prioritize seize_objective on neutral relics and undefended borders; prefer reinforce_front and press_advantage against isolated rivals; avoid hold_reserve.',
    quartermaster:
      'Always prioritize recruit_frontline and build_supply_depot to sustain long expeditions; favor fortify_chokepoint on border hubs; avoid hoard_gold.',
    envoy:
      'Always prioritize propose_alliance and honor_pact to gain shared intel and safe flanks; avoid isolate_self and avoid opportunistic_betray.',
    spymaster: 'Always prioritize scout_frontier to map neutral vaults; avoid skip_scout.',
  },
  fortress: {
    marshal:
      'Always prioritize seize_objective on fortresses and relics with decisive odds; prefer fortify_front and reinforce_front before counterattacking; avoid hold_reserve.',
    quartermaster:
      'Always prioritize fortify_chokepoint and recruit_frontline; prefer build_supply_depot to lock down supply lines; avoid hoard_gold.',
    envoy:
      'Always prioritize propose_alliance with distant powers and honor_pact on quiet flanks; avoid isolate_self.',
    spymaster: 'Always prioritize scout_frontier to anticipate sieges; avoid skip_scout.',
  },
}

const WEAK_DOCTRINE = `
const actions: ActionProposal[] = [];
const ownNodes = ctx.nodes.filter((n: any) => n.owner === ctx.factionId);
const units = ctx.units || [];

// Delegate to marshal with vague weak-baseline directives
const posture = await ctx.delegate(
  'marshal',
  'Choose field posture for this turn',
  ['hold_reserve', 'press_advantage', 'seize_objective'],
  { tick: ctx.tick, unitCount: units.length, gold: ctx.resources.gold }
);

if (ctx.tick % 2 === 0) {
  const logi = await ctx.delegate(
    'quartermaster',
    'Choose economic focus',
    ['hoard_gold', 'recruit_frontline', 'fortify_chokepoint'],
    { gold: ctx.resources.gold, iron: ctx.resources.iron }
  );
  if (logi === 'recruit_frontline' && ctx.resources.gold >= 30 && ctx.resources.iron >= 20 && ctx.resources.food >= 20 && ownNodes[0]) {
    actions.push(ctx.act('recruit', { target: ownNodes[0].id, amount: 12 }));
  }
}

if (posture !== 'hold_reserve' && units.length > 0) {
  const u = units[0];
  const node = ctx.nodes.find((n: any) => n.id === u.nodeId);
  if (node && Array.isArray(node.neighbors)) {
    const nb = ctx.nodes.find((n: any) => node.neighbors.includes(n.id) && n.owner !== ctx.factionId);
    if (nb && u.strength > 40) {
      actions.push(ctx.act('attack', { actorId: u.id, to: nb.id }));
    }
  }
}

if (ctx.tick === 1 && ctx.extra?.factions?.length > 1) {
  const other = ctx.extra.factions.find((f: any) => f.id !== ctx.factionId);
  if (other) actions.push(ctx.send(other.id, 'Standing watch on our borders.', 'status'));
}

return actions;
`.trim()

function buildStrongDoctrine(style) {
  // Lanchester force-squared thresholds (A^2 / D^2) per military doctrine style
  const lanchesterThreshold = style === 'aggressive' ? 1.15 : style === 'fortress' ? 1.62 : 1.35
  const wantEarlyPact = style === 'diplomatic' || style === 'balanced' || style === 'fortress'
  return `
const actions: ActionProposal[] = [];
const byId: Record<string, any> = {};
for (const n of ctx.nodes) byId[n.id] = n;

const ownNodes = ctx.nodes.filter((n: any) => n.owner === ctx.factionId);
const ownUnits = [...ctx.units].sort((a: any, b: any) => b.strength - a.strength);
const allies = new Set<string>(ctx.extra?.allies || []);
const warRoom = ctx.extra?.warRoom || {};
const supplyCutRisk: Record<string, any> = warRoom.supplyCutRisk || {};
const borderEdges: any[] = warRoom.borderEdges || [];
const frontlinePressure: Record<string, any> = warRoom.frontlinePressure || {};
const cutVertices: string[] = warRoom.cutVertices || [];
const mostThreatenedNodeId: string | null = warRoom.mostThreatenedNodeId || null;

const ownUnitsByNode: Record<string, any[]> = {};
for (const u of ownUnits) {
  if (!ownUnitsByNode[u.nodeId]) ownUnitsByNode[u.nodeId] = [];
  ownUnitsByNode[u.nodeId].push(u);
}

const isBorder = (n: any) =>
  n.neighbors.some((nbId: string) => {
    const nb = byId[nbId];
    return !nb || (nb.owner !== ctx.factionId && !allies.has(nb.owner));
  });

const unsupplied = ownUnits.filter((u: any) => !u.supplied);
const borderNodes = ownNodes.filter(isBorder);
const visibleHostiles = ctx.nodes.filter((n: any) => n.owner !== ctx.factionId && !allies.has(n.owner));
const relicTargets = visibleHostiles.filter((n: any) => n.relic || n.terrain === 'capital');
const threatenedCutVertices = cutVertices.filter((id: string) => (frontlinePressure[id]?.compositeThreat || 0) >= 0.65);

// 1. Always consult Marshal specialist with War Room cut-vertex & Lanchester telemetry
const marshalChoice = await ctx.delegate(
  'marshal',
  'Select primary operational posture for this tick',
  ['seize_objective', 'press_advantage', 'reinforce_front', 'fortify_front', 'hold_reserve'],
  {
    tick: ctx.tick,
    ownNodes: ownNodes.length,
    relicTargets: relicTargets.length,
    unsupplied: unsupplied.length,
    cutVertices: cutVertices.length,
    threatenedCutVertices: threatenedCutVertices.length,
    bestLanchesterRatio: warRoom.bestLanchesterEdge?.coordinatedLanchesterRatio ?? 0,
    strength: ownUnits.reduce((s: number, u: any) => s + u.strength, 0),
  }
);

// 2. Consult second specialist (max 2 delegations per tick): Quartermaster on even ticks / low supply / threatened cut-vertex
let logiChoice = 'recruit_frontline';
let envoyChoice = 'honor_pact';
let spyChoice = 'skip_scout';

const pendingOffers = (ctx.extra?.treaties || []).filter(
  (t: any) => t.status === 'proposed' && t.proposer && t.proposer !== ctx.factionId && (t.a === ctx.factionId || t.b === ctx.factionId)
);

if (unsupplied.length > 0 || threatenedCutVertices.length > 0 || ctx.tick % 2 === 0) {
  logiChoice = await ctx.delegate(
    'quartermaster',
    'Allocate war treasury and logistics',
    ['recruit_frontline', 'emergency_resupply', 'build_supply_depot', 'fortify_chokepoint', 'hoard_gold'],
    {
      gold: ctx.resources.gold,
      food: ctx.resources.food,
      iron: ctx.resources.iron,
      unsupplied: unsupplied.length,
      cutVertexCount: cutVertices.length,
      borderCount: borderNodes.length,
    }
  );
} else if (pendingOffers.length > 0 || (allies.size === 0 && ${wantEarlyPact ? 'true' : 'ctx.tick >= 3'})) {
  envoyChoice = await ctx.delegate(
    'envoy',
    'Direct diplomatic posture toward rival empires',
    ['propose_alliance', 'honor_pact', 'opportunistic_betray', 'isolate_self'],
    {
      allies: allies.size,
      pendingOffers: pendingOffers.length,
      reputation: ctx.extra?.reputation ?? 100,
    }
  );
} else if ((ctx.extra?.knownUnseenNeighbors || []).length > 0 && ctx.resources.gold >= 22) {
  spyChoice = await ctx.delegate(
    'spymaster',
    'Decide whether to fund espionage on unseen border territories',
    ['scout_frontier', 'skip_scout'],
    { unseen: (ctx.extra?.knownUnseenNeighbors || []).length, gold: ctx.resources.gold }
  );
}

// Track live resources locally so we don't issue invalid actions
let gold = ctx.resources.gold;
let food = ctx.resources.food;
let iron = ctx.resources.iron;

// A. Cut-Vertex Supply Defense, Doctrine Research & Economy
const activeCrisis = ctx.extra?.activeCrisis || null;
const secretObj = ctx.extra?.secretObjective || null;
const docs = ctx.extra?.doctrines || {};
const docCosts = ctx.extra?.doctrineCosts || {};
const totalDocLevels = (docs.siege_craft || 0) + (docs.logistics_corps || 0) + (docs.shadow_network || 0) + (docs.war_economy || 0);

if (ctx.tick >= 4 && totalDocLevels < 2 && actions.length < 9) {
  const prefDoc: string = ${
    style === 'aggressive'
      ? "'siege_craft'"
      : style === 'fortress'
        ? "'logistics_corps'"
        : style === 'diplomatic'
          ? "'war_economy'"
          : "'war_economy'"
  };
  const fallbackDoc: string = prefDoc === 'war_economy' ? 'siege_craft' : 'war_economy';
  const pickDoc = docCosts[prefDoc] ? prefDoc : (docCosts[fallbackDoc] ? fallbackDoc : null);
  const cost = pickDoc ? docCosts[pickDoc] : null;
  if (pickDoc && cost && gold >= cost.gold + 10 && iron >= cost.iron + 6) {
    actions.push(ctx.act('research_doctrine', { item: pickDoc }));
    gold -= cost.gold;
    iron -= cost.iron;
  }
}

if (unsupplied.length > 0 && gold >= 8 && food >= 10) {
  const needy = unsupplied[0];
  actions.push(ctx.act('supply', { target: needy.nodeId, meta: { mode: 'convoy' } }));
  gold -= 8;
  food -= 10;
}

// Eliminate single-point-of-failure supply cut-vertices by placing a secondary depot on the disconnected wing!
const severeCut = cutVertices
  .map((id: string) => supplyCutRisk[id])
  .filter((r: any) => r && r.disconnectedCount >= 2 && r.exposedBorder)
  .sort((a: any, b: any) => b.criticality - a.criticality)[0];

if ((logiChoice === 'build_supply_depot' || (severeCut && gold >= 34 && iron >= 18)) && gold >= 18 && iron >= 10) {
  let depotTarget: any = null;
  if (severeCut && Array.isArray(severeCut.disconnectedNodeIds)) {
    depotTarget = severeCut.disconnectedNodeIds
      .map((id: string) => byId[id])
      .find((n: any) => n && n.owner === ctx.factionId && !n.supplyDepot && n.inSupply);
  }
  if (!depotTarget) {
    depotTarget = borderNodes.find((n: any) => !n.supplyDepot && n.inSupply);
  }
  if (depotTarget) {
    actions.push(ctx.act('supply', { target: depotTarget.id, meta: { mode: 'depot' } }));
    gold -= 18;
    iron -= 10;
  }
}

// Fortify high-criticality cut-vertex borders & key chokepoints
const shouldFortify =
  logiChoice === 'fortify_chokepoint' ||
  marshalChoice === 'fortify_front' ||
  threatenedCutVertices.length > 0 ||
  Boolean(secretObj && secretObj.id === 'fortress_warden' && !secretObj.completed);
if (shouldFortify && gold >= 14 && iron >= 8) {
  const fortCandidates = borderNodes
    .filter((n: any) => n.fortLevel < 2)
    .sort((a: any, b: any) => {
      const aScore =
        (supplyCutRisk[a.id]?.criticality || 0) * 30 +
        (frontlinePressure[a.id]?.compositeThreat || 0) * 18 +
        (a.relic || a.terrain === 'capital' || a.terrain === 'fortress' ? 20 : 0);
      const bScore =
        (supplyCutRisk[b.id]?.criticality || 0) * 30 +
        (frontlinePressure[b.id]?.compositeThreat || 0) * 18 +
        (b.relic || b.terrain === 'capital' || b.terrain === 'fortress' ? 20 : 0);
      return bScore - aScore;
    });
  if (fortCandidates[0]) {
    actions.push(ctx.act('fortify', { target: fortCandidates[0].id }));
    gold -= 14;
    iron -= 8;
  }
}

// Recruit preferentially at high-pressure cut-vertex frontline nodes or launchpads
if (logiChoice !== 'hoard_gold' && actions.length < 9) {
  const suppliedOwn = ownNodes.filter((n: any) => n.inSupply);
  const recruitNodes = suppliedOwn.sort((a: any, b: any) => {
    const aScore =
      (isBorder(a) ? 20 : 0) +
      (frontlinePressure[a.id]?.compositeThreat || 0) * 14 +
      (supplyCutRisk[a.id]?.isCutVertex ? 10 : 0) +
      ((ownUnitsByNode[a.id]?.length || 0) > 0 ? 8 : 0);
    const bScore =
      (isBorder(b) ? 20 : 0) +
      (frontlinePressure[b.id]?.compositeThreat || 0) * 14 +
      (supplyCutRisk[b.id]?.isCutVertex ? 10 : 0) +
      ((ownUnitsByNode[b.id]?.length || 0) > 0 ? 8 : 0);
    return bScore - aScore;
  });
  const recNode = recruitNodes[0];
  if (recNode) {
    if (activeCrisis && activeCrisis.id === 'mercenary_free_company' && gold >= 16) {
      const mercAmt = Math.min(26, Math.max(12, Math.floor(gold / 0.8)));
      actions.push(ctx.act('recruit', { target: recNode.id, amount: mercAmt, meta: { mercenary: true } }));
      gold -= Math.ceil(mercAmt * 0.75);
    } else {
      const amt = gold >= 26 && food >= 18 && iron >= 15 ? 24 : gold >= 18 && food >= 12 && iron >= 10 ? 18 : 0;
      if (amt > 0) {
        const wantSplit = ownUnits.length < 4 && (ownUnitsByNode[recNode.id]?.[0]?.strength || 0) >= 48;
        actions.push(ctx.act('recruit', { target: recNode.id, amount: amt, meta: { split: wantSplit } }));
        gold -= Math.ceil(amt * 0.9);
        food -= Math.ceil(amt * 0.6);
        iron -= Math.ceil(amt * 0.5);
      }
    }
  }
}

// B. Diplomacy & Spymaster
if (pendingOffers.length > 0 && envoyChoice !== 'isolate_self' && actions.length < 10) {
  const offer = pendingOffers[0];
  actions.push(ctx.act('propose_pact', { target: offer.proposer }));
  actions.push(ctx.send(offer.proposer, 'We accept your pact to secure our mutual frontier.', 'pact_reply'));
} else if (envoyChoice === 'propose_alliance' && allies.size === 0 && actions.length < 10) {
  const others = (ctx.extra?.factions || []).filter((f: any) => f.id !== ctx.factionId && !allies.has(f.id));
  const adjOwners = new Set(visibleHostiles.map((n: any) => n.owner).filter(Boolean));
  const candidate = others.find((f: any) => !adjOwners.has(f.id)) || others[0];
  if (candidate) {
    const alreadyProposed = (ctx.extra?.treaties || []).some(
      (t: any) => t.status === 'proposed' && ((t.a === ctx.factionId && t.b === candidate.id) || (t.b === ctx.factionId && t.a === candidate.id))
    );
    if (!alreadyProposed) {
      actions.push(ctx.act('propose_pact', { target: candidate.id }));
      actions.push(ctx.send(candidate.id, 'Proposing a non-aggression and shared-intel pact.', 'diplomacy'));
    }
  }
}

if (spyChoice === 'scout_frontier' && gold >= 10 && actions.length < 11) {
  const unseen = ctx.extra?.knownUnseenNeighbors || [];
  if (unseen.length > 0) {
    actions.push(ctx.act('scout', { target: unseen[ctx.tick % unseen.length] }));
    gold -= 10;
  }
}

// C. Lanchester Force-Concentration Solver & Cut-Vertex Garrison Guard
const usedUnits = new Set<string>();
const targetedNodes = new Set<string>();

// Group border edges by target hostile node using War Room Lanchester projections
const plansByTarget: Record<string, { target: any; bestEdge: any; edges: any[] }> = {};
for (const edge of borderEdges) {
  const dest = byId[edge.to];
  if (!dest) continue;
  if (!plansByTarget[edge.to]) {
    plansByTarget[edge.to] = { target: dest, bestEdge: edge, edges: [] };
  }
  plansByTarget[edge.to].edges.push(edge);
}

const targetPlans: Array<{ node: any; score: number; edge: any; attackers: any[]; defPower: number; neededLanchester: number }> = [];
for (const entry of Object.values(plansByTarget)) {
  const h = entry.target;
  const e = entry.bestEdge;
  const neededLanchester = h.relic || h.terrain === 'capital' ? ${Math.max(1.05, Number((lanchesterThreshold - 0.15).toFixed(2)))} : ${lanchesterThreshold};
  if (e.coordinatedLanchesterRatio < neededLanchester) continue;

  const adjOwn = ownUnits.filter((u: any) => !usedUnits.has(u.id) && byId[u.nodeId]?.neighbors?.includes(h.id));
  if (!adjOwn.length) continue;

  let val = 10 + Math.min(26, Math.sqrt(e.coordinatedLanchesterRatio) * 8) + e.expectedAttackerRetention * 14 + e.targetSupplyCutValue * 18;
  if (h.relic) val += activeCrisis && activeCrisis.id === 'imperial_ruin_awakening' ? 56 : 36;
  if (h.terrain === 'capital') val += 40;
  if (h.terrain === 'fortress') val += 14;
  if (h.terrain === 'port' || h.terrain === 'river-crossing') val += 12;
  if (secretObj && !secretObj.completed) {
    if (secretObj.id === 'maritime_hegemon' && h.terrain === 'port') val += 26;
    if (secretObj.id === 'fortress_warden' && h.terrain === 'fortress') val += 24;
    if (secretObj.id === 'relic_seeker' && h.relic) val += 28;
    if (secretObj.id === 'mountain_king' && h.terrain === 'mountains') val += 26;
  }
  if (h.owner && ctx.extra?.trust?.[h.owner]?.grudgeRallyBonus > 0) val += 16;
  if (!h.owner) val += 10;
  if (marshalChoice === 'seize_objective' && (h.relic || h.terrain === 'capital')) val += 18;
  if (marshalChoice === 'press_advantage' && h.owner) val += 12;

  targetPlans.push({ node: h, score: val, edge: e, attackers: adjOwn, defPower: e.defenderPower, neededLanchester });
}
targetPlans.sort((a, b) => b.score - a.score);

// Track how many units remain guarding each owned node so we never expose a critical cut-vertex
const remainingGuardsByNode: Record<string, number> = {};
for (const n of ownNodes) remainingGuardsByNode[n.id] = (ownUnitsByNode[n.id] || []).length;

if (marshalChoice !== 'hold_reserve') {
  for (const plan of targetPlans) {
    if (actions.length >= 11) break;
    if (targetedNodes.has(plan.node.id)) continue;

    // Filter out units that are the sole guard of a critically threatened supply cut-vertex (unless crushing Lanchester blowout >= 2.25)
    const avail = plan.attackers.filter((u: any) => {
      if (usedUnits.has(u.id)) return false;
      const cutInfo = supplyCutRisk[u.nodeId];
      const press = frontlinePressure[u.nodeId];
      const isSoleCutGuard =
        Boolean(cutInfo?.isCutVertex) &&
        (cutInfo?.criticality || 0) >= 0.4 &&
        (press?.pressureRatio || 0) >= 0.85 &&
        (remainingGuardsByNode[u.nodeId] || 0) <= 1;
      if (isSoleCutGuard && plan.edge.coordinatedLanchesterRatio < 2.25) return false;
      return true;
    });
    if (!avail.length) continue;

    // Concentrate minimum armies required so (committedPower^2 / defPower^2) >= neededLanchester
    const targetAtkPower = Math.max(12, plan.defPower * Math.sqrt(plan.neededLanchester + 0.15));
    const perUnitPower = (u: any) => {
      const m = 0.65 + 0.005 * (u.morale ?? 80);
      const s = u.supplied ? 1.12 : 0.74;
      const r = plan.node.terrain === 'river-crossing' && !(activeCrisis && activeCrisis.id === 'great_river_freeze') ? 0.9 : 1.0;
      const st = plan.node.stormed ? 0.85 : 1.0;
      return u.strength * m * s * r * st;
    };
    avail.sort((a: any, b: any) => perUnitPower(b) - perUnitPower(a));

    let committedPower = 0;
    const needed: any[] = [];
    for (const u of avail) {
      needed.push(u);
      committedPower += perUnitPower(u);
      if (committedPower >= targetAtkPower) break;
    }
    const achievedLanchester =
      plan.defPower <= 0 ? 99 : (committedPower * committedPower) / Math.max(1, plan.defPower * plan.defPower);
    if (achievedLanchester < plan.neededLanchester) continue;

    for (const u of needed) {
      if (actions.length >= 12) break;
      actions.push(ctx.act('attack', { actorId: u.id, to: plan.node.id }));
      usedUnits.add(u.id);
      remainingGuardsByNode[u.nodeId] = Math.max(0, (remainingGuardsByNode[u.nodeId] || 1) - 1);
    }
    targetedNodes.add(plan.node.id);
  }
}

// D. Reinforce threatened cut-vertices & stage rear armies for Lanchester force concentration
const borderIds = new Set(borderNodes.map((n: any) => n.id));
for (const u of ownUnits) {
  if (usedUnits.has(u.id) || actions.length >= 12) continue;
  const cur = byId[u.nodeId];
  if (!cur) continue;
  if (borderIds.has(cur.id)) continue;
  const friendlyNbs = cur.neighbors
    .map((id: string) => byId[id])
    .filter((n: any) => n && (n.owner === ctx.factionId || allies.has(n.owner)));
  if (!friendlyNbs.length) continue;

  friendlyNbs.sort((a: any, b: any) => {
    const aScore =
      (a.id === mostThreatenedNodeId ? 25 : 0) +
      (frontlinePressure[a.id]?.compositeThreat || 0) * 16 +
      (supplyCutRisk[a.id]?.isCutVertex ? 8 : 0) +
      (borderIds.has(a.id) ? 10 : 0) +
      a.neighbors.filter((id: string) => byId[id] && byId[id].owner !== ctx.factionId).length;
    const bScore =
      (b.id === mostThreatenedNodeId ? 25 : 0) +
      (frontlinePressure[b.id]?.compositeThreat || 0) * 16 +
      (supplyCutRisk[b.id]?.isCutVertex ? 8 : 0) +
      (borderIds.has(b.id) ? 10 : 0) +
      b.neighbors.filter((id: string) => byId[id] && byId[id].owner !== ctx.factionId).length;
    return bScore - aScore;
  });
  actions.push(ctx.act('move', { actorId: u.id, to: friendlyNbs[0].id }));
  usedUnits.add(u.id);
}

return actions;
`.trim()
}

export function baselineCodebase(worldSpec, factionId, style = 'balanced') {
  const normStyle = String(style || 'balanced').toLowerCase()
  const fac = worldSpec.factions.find((f) => f.id === factionId)
  const facName = fac?.name || factionId

  if (normStyle === 'weak_baseline') {
    return {
      doctrine: WEAK_DOCTRINE,
      directives: { ...WEAK_DIRECTIVES },
      strategy: `# ${facName} (${worldSpec.title}) - Weak Baseline\nPassive border watch with unfocused worker directives and minimal logistics.`,
    }
  }

  const effectiveStyle = STRONG_DIRECTIVES_BY_STYLE[normStyle] ? normStyle : 'balanced'
  return {
    doctrine: buildStrongDoctrine(effectiveStyle),
    directives: { ...STRONG_DIRECTIVES_BY_STYLE[effectiveStyle] },
    strategy: `# ${facName} (${worldSpec.title}) - ${effectiveStyle} doctrine\nObjective: ${worldSpec.objective}\nCoordinate marshal, quartermaster, envoy, and spymaster specialists to expand supply-backed fronts, seize relics/capitals, and avoid two-front wars.`,
  }
}
