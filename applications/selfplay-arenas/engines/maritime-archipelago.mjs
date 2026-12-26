// Engine Family #8: Maritime Archipelago
// Age-of-Sail Trade Winds, Privateers, Naval Blockades, Treasure Charts & Island Politics.
//
// Implements the unified 120-World Competitive Multi-Agent Self-Play Arena contract:
//   FAMILY_ID, FAMILY_META, WORLDS (12 worlds: 10 train, 1 sanity, 1 holdout),
//   createWorld, observeFaction, applyFactionActions, stepWorld, scoreWorld, baselineCodebase.

import { hashString, makeRng } from '../core/contract.mjs'

export const FAMILY_ID = 'maritime-archipelago'

export const FAMILY_META = {
  id: FAMILY_ID,
  title: 'Maritime Archipelago',
  genre: 'Age-of-Sail Naval Strategy & Ocean Trade',
  description:
    'Rival maritime powers vie for supremacy across wind-swept island chains through arbitrage trade routes, naval blockades, Letters of Marque privateering, port loyalty politics, and hidden treasure charts under strict storm fog-of-war.',
  mechanics: [
    'shifting-trade-winds',
    'monsoon-fog-of-war',
    'ship-classes-and-tacking',
    'port-arbitrage-markets',
    'naval-blockades',
    'letters-of-marque-privateering',
    'broadside-and-boarding',
    'port-loyalty-politics',
    'treasure-charts-and-relics',
    'diplomatic-dispatches',
    'cascading-world-events',
    'faction-reputation',
    'fog-private-secret-agendas',
    'coordinated-action-synergies',
  ],
  roles: ['navigator', 'gunner', 'quartermaster'],
}

// ---------------------------------------------------------------------------
// Core Constants & Domain Tables
// ---------------------------------------------------------------------------

export const SHIP_CLASSES = {
  schooner: {
    id: 'schooner',
    label: 'Schooner',
    maxHp: 70,
    cannons: 6,
    maxCrew: 24,
    cargoCap: 34,
    speed: 2.0,
    costGold: 135,
    costTimber: 14,
    reefArmor: 0.7,
    boardingBonus: 1.0,
    searchBonus: 0.25,
    fleetValue: 26,
  },
  sloop: {
    id: 'sloop',
    label: 'Sloop',
    maxHp: 62,
    cannons: 8,
    maxCrew: 36,
    cargoCap: 22,
    speed: 2.0,
    costGold: 120,
    costTimber: 12,
    reefArmor: 0.75,
    boardingBonus: 1.3,
    searchBonus: 0.2,
    fleetValue: 24,
  },
  frigate: {
    id: 'frigate',
    label: 'Frigate',
    maxHp: 112,
    cannons: 15,
    maxCrew: 48,
    cargoCap: 26,
    speed: 1.5,
    costGold: 215,
    costTimber: 24,
    reefArmor: 0.35,
    boardingBonus: 1.1,
    searchBonus: 0.05,
    fleetValue: 40,
  },
  galleon: {
    id: 'galleon',
    label: 'Galleon',
    maxHp: 145,
    cannons: 18,
    maxCrew: 60,
    cargoCap: 72,
    speed: 1.0,
    costGold: 275,
    costTimber: 34,
    reefArmor: 0.1,
    boardingBonus: 1.05,
    searchBonus: 0.0,
    fleetValue: 48,
  },
}

export const GOODS = ['spice', 'rum', 'timber', 'silk']

const BASE_GOOD_PRICE = {
  spice: 16,
  rum: 12,
  timber: 10,
  silk: 20,
}

export const WIND_DIRS = [
  { id: 'E', dx: 1, dy: 0 },
  { id: 'SE', dx: 0.7071, dy: 0.7071 },
  { id: 'S', dx: 0, dy: 1 },
  { id: 'SW', dx: -0.7071, dy: 0.7071 },
  { id: 'W', dx: -1, dy: 0 },
  { id: 'NW', dx: -0.7071, dy: -0.7071 },
  { id: 'N', dx: 0, dy: -1 },
  { id: 'NE', dx: 0.7071, dy: -0.7071 },
]

const POWER_PRESETS = {
  admiralty: {
    id: 'admiralty',
    name: 'Royal Admiralty',
    personality: 'Disciplined naval hegemony securing straits, shipyards, and coastal supremacy.',
    defaultStyle: 'armada',
  },
  corsairs: {
    id: 'corsairs',
    name: 'Corsair Brotherhood',
    personality: 'Audacious privateers prowling monsoon lanes, seizing prizes, and hunting sunken charts.',
    defaultStyle: 'privateer',
  },
  east_isles: {
    id: 'east_isles',
    name: 'East Isles Company',
    personality: 'Chartered merchant syndicate dominating arbitrage lanes and swaying free-port councils.',
    defaultStyle: 'merchant_prince',
  },
  free_ports: {
    id: 'free_ports',
    name: 'Free Port League',
    personality: 'Agile republic of island captains balancing fast trade, diplomacy, and coalition defense.',
    defaultStyle: 'balanced',
  },
}

function mkFaction(key, styleOverride) {
  const p = POWER_PRESETS[key]
  return {
    id: p.id,
    name: p.name,
    personality: p.personality,
    style: styleOverride || p.defaultStyle,
  }
}

const RELIC_CATALOG = [
  { name: 'Astrolabe of Magellan', value: 180 },
  { name: 'Crown Doubloon Chest', value: 165 },
  { name: 'Sovereign Rutter Chart', value: 155 },
  { name: 'Jade Monsoon Compass', value: 190 },
  { name: 'Gilded Coral Sextant', value: 150 },
  { name: 'Admiral Silver Spyglass', value: 170 },
  { name: 'Lost Galleon Manifest', value: 160 },
  { name: 'Sun-King Bullion Coffer', value: 200 },
]

export const MARITIME_WORLD_EVENTS = {
  great_monsoon_shift: {
    id: 'great_monsoon_shift',
    title: 'Great Monsoon Shift',
    duration: 4,
    description:
      'Trade winds reverse abruptly across the archipelago while monsoons part over treacherous reefs, cutting reef hull risk in half and exposing sunken treasure charts.',
  },
  royal_treasure_fleet: {
    id: 'royal_treasure_fleet',
    title: 'Royal Treasure Fleet Sighting',
    duration: 4,
    description:
      'A crippled imperial bullion galleon is sighted in open waters! Racing to salvage its treasure relic yields massive wealth, while combat bounties surge +50% and nearby ports boom.',
  },
  corsair_truce_summit: {
    id: 'corsair_truce_summit',
    title: 'Corsair Truce Summit',
    duration: 4,
    description:
      'Captains gather under white pennant: port arbitrage earns +25% gold and +3 loyalty, diplomatic dispatches boost reputation +4, and broadsides break the truce at heavy reputation cost.',
  },
}

const MARITIME_SECRET_AGENDAS = [
  {
    id: 'monsoon_cartographer',
    title: 'Monsoon Cartographer',
    description: 'Secure relics or chart clues totaling at least 2 discoveries across the archipelago.',
    target: 2,
    reward: 45,
    partialReward: 20,
    progressFn: (state, f) => f.relicsSecured + f.chartsFound,
  },
  {
    id: 'strait_hegemon',
    title: 'Strait Hegemon',
    description: 'Control at least 3 island ports or sustain naval blockades for at least 3 ticks.',
    target: 3,
    reward: 45,
    partialReward: 20,
    progressFn: (state, f) =>
      Math.max(
        state.nodes.filter((n) => n.kind === 'port' && n.owner === f.id).length,
        f.blockadeTicks,
      ),
  },
  {
    id: 'golden_monopolist',
    title: 'Golden Monopolist',
    description: 'Accumulate at least 420 trade revenue while maintaining reputation >= 60.',
    target: 420,
    reward: 45,
    partialReward: 20,
    progressFn: (state, f) => (f.reputation >= 60 ? Math.round(f.tradeRevenue) : Math.min(250, Math.round(f.tradeRevenue * 0.6))),
  },
  {
    id: 'scourge_of_the_straits',
    title: 'Scourge of the Straits',
    description: 'Sink or capture at least 2 rival vessels while holding active Letters of Marque.',
    target: 2,
    reward: 45,
    partialReward: 20,
    progressFn: (state, f) => (f.privateerBounties > 0 ? f.shipsSunk + f.shipsCaptured : 0),
  },
  {
    id: 'grand_armada',
    title: 'Grand Armada',
    description: 'Command a living fleet of at least 5 vessels (including a frigate or galleon).',
    target: 5,
    reward: 45,
    partialReward: 20,
    progressFn: (state, f) => {
      const alive = state.ships.filter((s) => s.alive && s.factionId === f.id)
      const hasCapital = alive.some((s) => s.shipClass === 'frigate' || s.shipClass === 'galleon')
      return hasCapital ? alive.length : Math.min(3, alive.length)
    },
  },
  {
    id: 'port_diplomat',
    title: 'Archipelago Envoy',
    description: 'Achieve reputation >= 68 while controlling at least 2 ports.',
    target: 68,
    reward: 45,
    partialReward: 20,
    progressFn: (state, f) => {
      const ports = state.nodes.filter((n) => n.kind === 'port' && n.owner === f.id).length
      return ports >= 2 ? Math.round(f.reputation) : Math.min(50, Math.round(f.reputation * 0.75))
    },
  },
]

function maritimeReputationStanding(rep) {
  if (rep >= 75) return 'revered'
  if (rep >= 55) return 'respected'
  if (rep >= 35) return 'cautious'
  return 'notorious'
}

function evaluateMaritimeAgenda(state, factionId) {
  const f = state.factions[factionId]
  const spec = MARITIME_SECRET_AGENDAS.find((a) => a.id === f?.secretAgendaId) || MARITIME_SECRET_AGENDAS[0]
  const progress = Math.max(0, spec.progressFn(state, f))
  const completed = progress >= spec.target
  const partial = !completed && progress >= Math.max(1, Math.ceil(spec.target * 0.5))
  return {
    id: spec.id,
    title: spec.title,
    description: spec.description,
    progress,
    target: spec.target,
    reward: spec.reward,
    completed,
    bonus: completed ? spec.reward : partial ? spec.partialReward : 0,
  }
}

// ---------------------------------------------------------------------------
// 12 Distinct Archipelago Worlds (10 train, 1 sanity, 1 holdout)
// ---------------------------------------------------------------------------

export const WORLDS = [
  {
    id: 'sea-01-spice-strait',
    title: 'The Spice Strait',
    split: 'train',
    story:
      'Four maritime powers ring the golden Spice Strait, where steady easterly trade winds carry silk and cloves past reef shortcuts and two fiercely contested free-trade emporiums.',
    objective: 'Dominate fleet strength, spice-lane trade revenue, island port allegiance, and recovered treasure relics.',
    maxTicks: 28,
    factions: [mkFaction('admiralty'), mkFaction('corsairs'), mkFaction('east_isles'), mkFaction('free_ports')],
    config: {
      nodeCount: 16,
      topology: 'ring_strait',
      neutralPorts: 2,
      relicCount: 4,
      monsoonCount: 2,
      windShiftPeriod: 5,
      startWindIdx: 0,
      startGold: 260,
      startTimber: 36,
      startFleet: ['frigate', 'schooner', 'sloop'],
      portNames: [
        'Port Sovereign',
        'Cinder Cove',
        'Clove Haven',
        'Liberty Quay',
        'Amber Anchorage',
        'Saffron Bight',
      ],
      seaNames: [
        'Spice Narrows',
        'Tradewind Reach',
        'Emerald Channel',
        'Coral Teeth',
        'Sunken Barque Shoal',
        'Doldrum Basin',
        'East Passage',
        'West Passage',
        'Barnacle Reef',
        'Starlight Sound',
      ],
    },
  },
  {
    id: 'sea-02-monsoon-ring',
    title: 'Ring of the Monsoon',
    split: 'train',
    story:
      'A vast circular archipelago whipped by rotating seasonal monsoons. Storm walls erase distant fleets from view, rewarding captains who read the wind wheel before it turns.',
    objective: 'Exploit shifting monsoon sightlines to control outer ports, protect trade convoys, and recover storm-hidden relics.',
    maxTicks: 30,
    factions: [mkFaction('admiralty'), mkFaction('corsairs'), mkFaction('east_isles'), mkFaction('free_ports')],
    config: {
      nodeCount: 18,
      topology: 'monsoon_gyre',
      neutralPorts: 3,
      relicCount: 4,
      monsoonCount: 3,
      windShiftPeriod: 4,
      startWindIdx: 1,
      startGold: 250,
      startTimber: 34,
      startFleet: ['frigate', 'schooner', 'sloop'],
      portNames: [
        'Windward Bastion',
        'Squall Roost',
        'Monsoon Wharf',
        'Cyclone Harbor',
        'Albatross Quay',
        'Tidewater Free Town',
        'Calms End',
      ],
      seaNames: [
        'North Gyre',
        'East Gyre',
        'South Gyre',
        'West Gyre',
        'Eye of the Ring',
        'Tempest Shoals',
        'Leeward Drift',
        'Rainwall Strait',
        'Shattered Mast Reef',
        'Gale Corridor',
        'Mist Lagoon',
      ],
    },
  },
  {
    id: 'sea-03-corsair-shoals',
    title: 'Corsair Shoals',
    split: 'train',
    story:
      'A jagged labyrinth of coral reefs and half-submerged galleon hulks. Heavy warships risk tearing their keels while nimble privateer sloops and schooners dart through under Letters of Marque.',
    objective: 'Outmaneuver rivals through treacherous reefs to claim sunken treasure charts and prize ships.',
    maxTicks: 28,
    factions: [mkFaction('corsairs'), mkFaction('admiralty'), mkFaction('free_ports')],
    config: {
      nodeCount: 16,
      topology: 'reef_maze',
      neutralPorts: 2,
      relicCount: 5,
      monsoonCount: 2,
      windShiftPeriod: 5,
      startWindIdx: 3,
      startGold: 240,
      startTimber: 38,
      startFleet: ['schooner', 'sloop', 'sloop'],
      portNames: ['Cutlass Key', 'Fort Vanguard', 'Pelican Anchorage', 'Smuggler Cay', 'Rumrunner Landing'],
      seaNames: [
        'Razor Atoll',
        'Devil Teeth Reef',
        'Wreck of Santa Cruz',
        'Privateer Gut',
        'Sharkfin Shallows',
        'Whispering Cove',
        'Blackwater Channel',
        'Jagged Passage',
        'Galleon Grave',
        'Anchor Drop',
        'Driftwood Reach',
      ],
    },
  },
  {
    id: 'sea-04-golden-galleons',
    title: 'Golden Galleon Run',
    split: 'train',
    story:
      'Rich silk and spice termini anchor opposite ends of an ocean corridor. Heavily laden galleons reap fortunes if they reach harbor intact, drawing corsair packs like sharks.',
    objective: 'Build the richest trans-archipelago merchant empire or plunder rival treasure convoys.',
    maxTicks: 30,
    factions: [mkFaction('east_isles'), mkFaction('admiralty'), mkFaction('corsairs'), mkFaction('free_ports')],
    config: {
      nodeCount: 18,
      topology: 'trade_corridor',
      neutralPorts: 3,
      relicCount: 4,
      monsoonCount: 2,
      windShiftPeriod: 6,
      startWindIdx: 0,
      startGold: 300,
      startTimber: 42,
      startFleet: ['galleon', 'schooner', 'frigate'],
      portNames: [
        'Companys Crown',
        'Admirals Dock',
        'Doubloon Haven',
        'Freebooter Reach',
        'Silk Terminus',
        'Cinnamon Quay',
        'Rum Exchange',
      ],
      seaNames: [
        'Bullion Highway',
        'High Trade Lane',
        'Low Trade Lane',
        'Mid-Ocean Cross',
        'Ambush Narrows',
        'Golden Shoal',
        'Merchant Drift',
        'Escort Channel',
        'Wreck of El Dorado',
        'Outer Swell',
        'Silver Strait',
      ],
    },
  },
  {
    id: 'sea-05-blockade-narrows',
    title: 'Blockade of the Twin Narrows',
    split: 'train',
    story:
      'Two fortress-lined straits gate the entire inner sea. A single frigate squadron holding the narrows can starve rival islands into switching allegiance.',
    objective: 'Seize the maritime chokepoints, enforce decisive naval blockades, and flip rival island ports.',
    maxTicks: 28,
    factions: [mkFaction('admiralty'), mkFaction('east_isles'), mkFaction('corsairs')],
    config: {
      nodeCount: 15,
      topology: 'twin_narrows',
      neutralPorts: 3,
      relicCount: 3,
      monsoonCount: 1,
      windShiftPeriod: 5,
      startWindIdx: 2,
      startGold: 270,
      startTimber: 40,
      startFleet: ['frigate', 'frigate', 'schooner'],
      portNames: [
        'Iron Citadel',
        'Gilded Pier',
        'Dagger Inlet',
        'North Gate Port',
        'South Gate Port',
        'Inner Crown Isle',
      ],
      seaNames: [
        'North Narrows',
        'South Narrows',
        'Imperial Basin',
        'Outer Approaches',
        'Cannonball Reef',
        'Chainboom Strait',
        'Watchtower Sound',
        'Smuggler Backwater',
        'Sunken Bastion',
      ],
    },
  },
  {
    id: 'sea-06-shattered-atolls',
    title: 'The Shattered Atolls',
    split: 'train',
    story:
      'Twenty far-flung volcanic atolls and open sea lanes stretch across an uncharted frontier. Scattered chart clues lead to ancient relics while distant free ports await loyal patrons.',
    objective: 'Explore the 20-zone outer atoll chain, win neutral island allegiances, and recover frontier relics.',
    maxTicks: 32,
    factions: [mkFaction('free_ports'), mkFaction('east_isles'), mkFaction('admiralty'), mkFaction('corsairs')],
    config: {
      nodeCount: 20,
      topology: 'outer_atolls',
      neutralPorts: 4,
      relicCount: 5,
      monsoonCount: 3,
      windShiftPeriod: 5,
      startWindIdx: 7,
      startGold: 260,
      startTimber: 36,
      startFleet: ['schooner', 'frigate', 'sloop'],
      portNames: [
        'Republic Cay',
        'Charter Bay',
        'Royal Outpost',
        'Skull Lagoon',
        'Palm Haven',
        'Opal Port',
        'Nutmeg Wharf',
        'Lantern Isle',
      ],
      seaNames: [
        'Far Horizon',
        'Turtle Drift',
        'Shattered Rim',
        'Azure Deep',
        'Krakens Shoal',
        'Compass Rose Strait',
        'Drift Atoll',
        'Sunken Caravel',
        'Tradewind Arc',
        'Coral Arch',
        'Mist Gap',
        'Star Reef',
      ],
    },
  },
  {
    id: 'sea-07-crown-charter',
    title: 'Letters of the Crown',
    split: 'train',
    story:
      'An undeclared trade war erupts across four prosperous colonies. Issuing Letters of Marque turns every rival merchantman into a sanctioned legal prize.',
    objective: 'Combine licensed privateering bounties, fleet warfare, and high-margin port commerce.',
    maxTicks: 28,
    factions: [mkFaction('admiralty'), mkFaction('corsairs'), mkFaction('east_isles'), mkFaction('free_ports')],
    config: {
      nodeCount: 16,
      topology: 'charter_archipelago',
      neutralPorts: 2,
      relicCount: 4,
      monsoonCount: 2,
      windShiftPeriod: 4,
      startWindIdx: 4,
      startGold: 285,
      startTimber: 35,
      startFleet: ['frigate', 'sloop', 'schooner'],
      portNames: ['Kings Yard', 'Marque Bay', 'Charter Dock', 'Guild Harbor', 'Court Isle', 'Customs Point'],
      seaNames: [
        'Admiralty Reach',
        'Prize Lane',
        'Customs Strait',
        'Privateer Drift',
        'Gilded Reef',
        'Wreck of the Envoy',
        'Crosswind Bay',
        'Open Swell',
        'Tribute Passage',
        'Cove of Seals',
      ],
    },
  },
  {
    id: 'sea-08-typhoon-passage',
    title: 'Typhoon Passage',
    split: 'train',
    story:
      'Twin tempest cells prowl a narrow volcanic island chain. Ships diving into monsoon walls vanish from enemy lookouts, emerging suddenly to raid undefended harbors.',
    objective: 'Master storm-cloaked navigation and surprise naval strikes across the typhoon corridor.',
    maxTicks: 28,
    factions: [mkFaction('corsairs'), mkFaction('admiralty'), mkFaction('east_isles')],
    config: {
      nodeCount: 17,
      topology: 'volcanic_chain',
      neutralPorts: 3,
      relicCount: 4,
      monsoonCount: 4,
      windShiftPeriod: 3,
      startWindIdx: 5,
      startGold: 255,
      startTimber: 40,
      startFleet: ['frigate', 'schooner', 'sloop'],
      portNames: [
        'Brimstone Cove',
        'Basalt Fort',
        'Obsidian Quay',
        'Ashfall Port',
        'Caldera Haven',
        'Leeward Shelter',
      ],
      seaNames: [
        'Typhoon Alley',
        'Sulfur Strait',
        'Black Sand Reef',
        'Roaring Gap',
        'Stormwall Reach',
        'Ember Shoal',
        'Boiling Channel',
        'Sunken Brigantine',
        'Gale Point',
        'Foggy Sound',
        'Lava Arch',
      ],
    },
  },
  {
    id: 'sea-09-pearl-republics',
    title: 'The Pearl Republics',
    split: 'train',
    story:
      'Nine wealthy island cities form a loose league with fickle loyalties. Merchants who keep harbors stocked win councils swiftly, while warships blockade rivals out of office.',
    objective: 'Win the political loyalty of the Pearl Republics through relentless trade, diplomacy, and naval pressure.',
    maxTicks: 30,
    factions: [mkFaction('free_ports'), mkFaction('east_isles'), mkFaction('admiralty'), mkFaction('corsairs')],
    config: {
      nodeCount: 18,
      topology: 'pearl_league',
      neutralPorts: 5,
      relicCount: 3,
      monsoonCount: 2,
      windShiftPeriod: 5,
      startWindIdx: 6,
      startGold: 290,
      startTimber: 36,
      startFleet: ['schooner', 'schooner', 'frigate'],
      portNames: [
        'Pearl Senate',
        'Ivory Exchange',
        'Crown Pier',
        'Red Flag Cay',
        'Nacre Town',
        'Shell Harbor',
        'Lagoon Market',
        'Oyster Quay',
        'Coral Council',
      ],
      seaNames: [
        'Senate Strait',
        'Pearl Basin',
        'Merchant Reach',
        'Atoll Ring',
        'Oyster Reef',
        'Diplomat Channel',
        'Sunlit Sound',
        'Diving Shoal',
        'Sunken Barge',
      ],
    },
  },
  {
    id: 'sea-10-sunken-armada',
    title: 'Grave of the Sunken Armada',
    split: 'train',
    story:
      'A legendary imperial treasure fleet shattered across these nineteen sea lanes a century ago. Rival salvage expeditions race to decode charts, dredge wrecks, and escort bullion home.',
    objective: 'Recover the most sunken armada relics and defend treasure-laden hulls back to friendly shipyards.',
    maxTicks: 32,
    factions: [mkFaction('admiralty'), mkFaction('corsairs'), mkFaction('east_isles'), mkFaction('free_ports')],
    config: {
      nodeCount: 19,
      topology: 'sunken_graveyard',
      neutralPorts: 3,
      relicCount: 6,
      monsoonCount: 2,
      windShiftPeriod: 5,
      startWindIdx: 0,
      startGold: 265,
      startTimber: 38,
      startFleet: ['galleon', 'schooner', 'sloop'],
      portNames: [
        'Salvage Fort',
        'Wrecker Bay',
        'Bullion Wharf',
        'Divers Quay',
        'Chartmaker Isle',
        'Anchor Town',
        'Lighthouse Point',
      ],
      seaNames: [
        'Flagship Wreck',
        'Silver Reef',
        'Cannon Shoal',
        'Astrolabe Cove',
        'Deadmans Strait',
        'Keelbreaker Atoll',
        'Golden Trough',
        'Sunken Convoy',
        'Misty Narrows',
        'Deep Trench',
        'Compass Shoal',
        'Crown Wreck',
      ],
    },
  },
  {
    id: 'sea-11-emerald-lanes',
    title: 'Emerald Trade Lanes',
    split: 'sanity',
    story:
      'A crisp fourteen-zone triangular archipelago with reliable trade winds, clear coastal sightlines, and balanced ports — the proving ground for sound seamanship.',
    objective: 'Demonstrate crisp trade routing, wind-aware sailing, naval combat, and treasure recovery.',
    maxTicks: 24,
    factions: [mkFaction('admiralty'), mkFaction('east_isles'), mkFaction('corsairs')],
    config: {
      nodeCount: 14,
      topology: 'emerald_triangle',
      neutralPorts: 2,
      relicCount: 3,
      monsoonCount: 1,
      windShiftPeriod: 6,
      startWindIdx: 0,
      startGold: 260,
      startTimber: 36,
      startFleet: ['frigate', 'schooner', 'sloop'],
      portNames: ['Emerald Bastion', 'Jade Market', 'Veridian Cove', 'Center Free Port', 'Breeze Harbor'],
      seaNames: [
        'North Lane',
        'East Lane',
        'South Lane',
        'Center Crossing',
        'Emerald Reef',
        'Wreck of the Dawn',
        'Clearwater Strait',
        'Breeze Channel',
        'Sunken Sloop',
      ],
    },
  },
  {
    id: 'sea-12-sovereign-reach',
    title: 'The Sovereign Reach',
    split: 'holdout',
    story:
      'The grand twenty-zone oceanic theater: twin fortified straits, shifting trade-wind gyres, roaming monsoons, six contested island cities, and five legendary relics across the open sea.',
    objective: 'Achieve grand maritime hegemony across trade, fleet warfare, island politics, and treasure recovery.',
    maxTicks: 34,
    factions: [mkFaction('admiralty'), mkFaction('corsairs'), mkFaction('east_isles'), mkFaction('free_ports')],
    config: {
      nodeCount: 20,
      topology: 'grand_ocean',
      neutralPorts: 6,
      relicCount: 5,
      monsoonCount: 3,
      windShiftPeriod: 4,
      startWindIdx: 2,
      startGold: 280,
      startTimber: 40,
      startFleet: ['frigate', 'galleon', 'schooner', 'sloop'],
      portNames: [
        'Grand Admiralty',
        'Tortuga Spire',
        'Sovereign Exchange',
        'Concordia Free City',
        'Spice Citadel',
        'Silk Atoll',
        'Rum Fortress',
        'Timber Bay',
        'Starboard Haven',
        'Leeward Emporium',
      ],
      seaNames: [
        'Sovereign Strait',
        'Emperor Narrows',
        'Grand Gyre North',
        'Grand Gyre South',
        'Leviathan Reef',
        'Sunken Sovereign',
        'Corsair Trench',
        'Monsoon Corridor',
        'Golden Passage',
        'Uncharted Atoll',
      ],
    },
  },
]

// ---------------------------------------------------------------------------
// Geometry, Wind & Graph Helpers
// ---------------------------------------------------------------------------

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v
}

function dist(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y)
}

export function windAlignment(fromNode, toNode, windDirObj) {
  const dx = toNode.x - fromNode.x
  const dy = toNode.y - fromNode.y
  const len = Math.hypot(dx, dy) || 1
  return (dx / len) * windDirObj.dx + (dy / len) * windDirObj.dy
}

export function laneMoveCost(fromNode, toNode, windDirObj) {
  const align = windAlignment(fromNode, toNode, windDirObj)
  let cost = 1.0
  if (align >= 0.35 && fromNode.weather === 'clear' && toNode.weather === 'clear') {
    cost = 0.65 // Clear tailwind surge!
  } else if (align <= -0.35) {
    cost = 1.45 // Headwind tacking resistance
  }
  if (toNode.weather === 'monsoon') cost += 0.45
  else if (toNode.weather === 'gale') cost += 0.2
  return Number(cost.toFixed(2))
}

function buildArchipelagoGraph(worldSpec, rng) {
  const cfg = worldSpec.config
  const n = cfg.nodeCount
  const factionCount = worldSpec.factions.length
  const totalPorts = Math.min(n - 4, factionCount + cfg.neutralPorts)

  // Place nodes cleanly across [8..92] x [8..92] based on topology archetype
  const coords = []
  for (let i = 0; i < n; i++) {
    let x = 50
    let y = 50
    if (i < factionCount) {
      // Home ports evenly spaced on outer ring so every faction starts balanced
      const ang = (i / factionCount) * Math.PI * 2 + 0.35
      x = 50 + Math.cos(ang) * 38
      y = 50 + Math.sin(ang) * 36
    } else if (cfg.topology === 'trade_corridor' || cfg.topology === 'volcanic_chain') {
      const idx = i - factionCount
      const cols = Math.max(3, Math.ceil((n - factionCount) / 2))
      const col = idx % cols
      const row = Math.floor(idx / cols)
      x = 16 + (col / Math.max(1, cols - 1)) * 68 + (rng() - 0.5) * 6
      y = 26 + row * 44 + (rng() - 0.5) * 12
    } else if (cfg.topology === 'twin_narrows' || cfg.topology === 'grand_ocean') {
      const idx = i - factionCount
      const ring = idx < Math.floor((n - factionCount) / 2) ? 16 : 30
      const countInRing = ring === 16 ? Math.floor((n - factionCount) / 2) : n - factionCount - Math.floor((n - factionCount) / 2)
      const posInRing = ring === 16 ? idx : idx - Math.floor((n - factionCount) / 2)
      const ang = (posInRing / Math.max(1, countInRing)) * Math.PI * 2 + (ring === 16 ? 0.2 : 0.8)
      x = 50 + Math.cos(ang) * ring + (rng() - 0.5) * 5
      y = 50 + Math.sin(ang) * (ring * 0.92) + (rng() - 0.5) * 5
    } else {
      // Multi-ring archipelago layout
      const idx = i - factionCount
      const rem = n - factionCount
      const innerCount = Math.max(2, Math.floor(rem * 0.35))
      if (idx < innerCount) {
        const ang = (idx / innerCount) * Math.PI * 2 + 0.5
        const r = innerCount <= 2 ? 12 : 17
        x = 50 + Math.cos(ang) * r + (rng() - 0.5) * 4
        y = 50 + Math.sin(ang) * r + (rng() - 0.5) * 4
      } else {
        const outerIdx = idx - innerCount
        const outerCount = rem - innerCount
        const ang = (outerIdx / Math.max(1, outerCount)) * Math.PI * 2 + 0.15
        const r = 31 + (outerIdx % 2) * 7
        x = 50 + Math.cos(ang) * r + (rng() - 0.5) * 5
        y = 50 + Math.sin(ang) * (r * 0.92) + (rng() - 0.5) * 5
      }
    }
    coords.push({ x: Math.round(clamp(x, 6, 94)), y: Math.round(clamp(y, 6, 94)) })
  }

  const nodes = []
  let seaNameIdx = 0
  for (let i = 0; i < n; i++) {
    const id = `z${String(i + 1).padStart(2, '0')}`
    const isHomePort = i < factionCount
    const isPort = i < totalPorts
    let kind = 'open_sea'
    if (isPort) {
      kind = 'port'
    } else {
      const seaSlot = i - totalPorts
      if (seaSlot % 4 === 0) kind = 'strait'
      else if (seaSlot % 4 === 1) kind = 'reef'
      else if (seaSlot % 4 === 2) kind = 'wreck'
      else kind = 'open_sea'
      if (cfg.topology === 'reef_maze' && kind === 'open_sea') kind = 'reef'
      if (cfg.topology === 'sunken_graveyard' && seaSlot % 2 === 0) kind = 'wreck'
    }

    const name = isPort
      ? cfg.portNames[i] || `Port Isle ${i + 1}`
      : cfg.seaNames[seaNameIdx++] || `Sea Zone ${i + 1}`

    const specialty = isPort ? GOODS[i % GOODS.length] : null
    const demand = isPort ? GOODS[(i + 2) % GOODS.length] : null
    const owner = isHomePort ? worldSpec.factions[i].id : null
    const loyalty = {}
    for (const f of worldSpec.factions) {
      loyalty[f.id] = owner === f.id ? 78 : isPort ? 15 : 0
    }

    const market = isPort ? buildInitialMarket(specialty, demand, rng) : null
    const reefRisk = kind === 'reef' ? 0.28 : kind === 'wreck' ? 0.16 : kind === 'strait' ? 0.08 : 0

    nodes.push({
      id,
      name,
      kind,
      x: coords[i].x,
      y: coords[i].y,
      neighbors: [],
      weather: 'clear',
      specialty,
      demand,
      owner,
      homeOf: isHomePort ? worldSpec.factions[i].id : null,
      loyalty,
      fortification: isHomePort ? 2 : isPort ? 1 : 0,
      shipyard: isHomePort || (isPort && i % 2 === 0),
      blockadedBy: null,
      market,
      reefRisk,
      relics: [],
      clues: [],
      searchedBy: [],
    })
  }

  // Connect graph: minimum spanning tree first for guaranteed connectivity,
  // then add geometric sea lanes so average degree is ~3.2 (rich routing & flanking)
  const inTree = new Set([0])
  const edges = new Set()
  const addEdge = (aIdx, bIdx) => {
    if (aIdx === bIdx) return
    const key = aIdx < bIdx ? `${aIdx}-${bIdx}` : `${bIdx}-${aIdx}`
    if (edges.has(key)) return
    edges.add(key)
    nodes[aIdx].neighbors.push(nodes[bIdx].id)
    nodes[bIdx].neighbors.push(nodes[aIdx].id)
  }

  while (inTree.size < n) {
    let bestA = -1
    let bestB = -1
    let bestD = Infinity
    for (const a of inTree) {
      for (let b = 0; b < n; b++) {
        if (inTree.has(b)) continue
        const d = dist(nodes[a], nodes[b])
        if (d < bestD) {
          bestD = d
          bestA = a
          bestB = b
        }
      }
    }
    addEdge(bestA, bestB)
    inTree.add(bestB)
  }

  // Add nearest-neighbor cross-links up to degree 3-4 (fewer on twin_narrows for chokepoints)
  const targetDeg = cfg.topology === 'twin_narrows' ? 2 : 3
  for (let i = 0; i < n; i++) {
    const ranked = nodes
      .map((nd, idx) => ({ idx, d: dist(nodes[i], nd) }))
      .filter((r) => r.idx !== i)
      .sort((a, b) => a.d - b.d)
    for (const r of ranked) {
      if (nodes[i].neighbors.length >= targetDeg) break
      if (nodes[r.idx].neighbors.length >= targetDeg + 2) continue
      addEdge(i, r.idx)
    }
  }

  // Ensure stable sorted neighbor lists
  for (const nd of nodes) nd.neighbors.sort()

  // Seed hidden treasure relics in wreck, reef, and outer sea zones
  const relicCandidates = nodes
    .filter((nd) => nd.kind === 'wreck' || nd.kind === 'reef' || nd.kind === 'open_sea')
    .sort((a, b) => {
      const rank = (k) => (k === 'wreck' ? 0 : k === 'reef' ? 1 : 2)
      return rank(a.kind) - rank(b.kind) || a.id.localeCompare(b.id)
    })

  const relicNodes = []
  for (let r = 0; r < cfg.relicCount && r < relicCandidates.length; r++) {
    const nd = relicCandidates[r]
    const cat = RELIC_CATALOG[(r + Math.floor(rng() * RELIC_CATALOG.length)) % RELIC_CATALOG.length]
    nd.relics.push({
      id: `relic_${r + 1}`,
      name: cat.name,
      value: cat.value,
      originNode: nd.id,
    })
    relicNodes.push(nd.id)
  }

  // Place chart clues pointing to relic nodes inside neutral ports and straits
  const clueHosts = nodes.filter((nd) => (nd.kind === 'port' && !nd.owner) || nd.kind === 'strait' || nd.kind === 'port')
  for (let r = 0; r < relicNodes.length; r++) {
    const host = clueHosts[r % clueHosts.length]
    host.clues.push(relicNodes[r])
  }

  // Seed initial monsoon storms on non-home sea zones
  const seaNodes = nodes.filter((nd) => !nd.homeOf)
  const stormIndices = new Set()
  for (let m = 0; m < cfg.monsoonCount && seaNodes.length > 0; m++) {
    const pick = Math.floor(rng() * seaNodes.length)
    stormIndices.add(pick)
    seaNodes[pick].weather = 'monsoon'
  }
  // Sprinkle 1-2 fog/gale zones on larger maps
  for (let i = 0; i < seaNodes.length; i++) {
    if (stormIndices.has(i)) continue
    const roll = rng()
    if (roll < 0.1) seaNodes[i].weather = 'fog'
    else if (roll < 0.2) seaNodes[i].weather = 'gale'
  }

  return nodes
}

function buildInitialMarket(specialty, demand, rng) {
  const market = {}
  for (const g of GOODS) {
    const base = BASE_GOOD_PRICE[g]
    let price = base + Math.round((rng() - 0.5) * 3)
    let stock = 24
    if (g === specialty) {
      price = Math.max(6, Math.round(base * 0.65))
      stock = 52
    } else if (g === demand) {
      price = Math.round(base * 1.55)
      stock = 10
    }
    market[g] = { buyPrice: price, sellPrice: Math.max(5, price - 1), stock }
  }
  return market
}

// ---------------------------------------------------------------------------
// World Creation
// ---------------------------------------------------------------------------

export function createWorld(worldSpec, seed = 42) {
  const combinedSeed = (hashString(worldSpec.id) ^ (Number(seed) || 1)) >>> 0
  const rng = makeRng(combinedSeed)
  const cfg = worldSpec.config
  const nodes = buildArchipelagoGraph(worldSpec, rng)
  const nodeById = Object.fromEntries(nodes.map((n) => [n.id, n]))

  const factions = {}
  const ships = []
  let nextShipNum = 1

  // Derived deterministic PRNG for emergent world events & private secret agendas
  // (isolated from graph generation so base island layouts remain invariant)
  const twistRng = makeRng((combinedSeed ^ 0x5a17e321) >>> 0)
  const agendaPool = [...MARITIME_SECRET_AGENDAS]
  for (let i = agendaPool.length - 1; i > 0; i--) {
    const j = Math.floor(twistRng() * (i + 1))
    const tmp = agendaPool[i]
    agendaPool[i] = agendaPool[j]
    agendaPool[j] = tmp
  }
  const eventPool = Object.keys(MARITIME_WORLD_EVENTS)
  for (let i = eventPool.length - 1; i > 0; i--) {
    const j = Math.floor(twistRng() * (i + 1))
    const tmp = eventPool[i]
    eventPool[i] = eventPool[j]
    eventPool[j] = tmp
  }
  const t1 = Math.max(4, Math.floor(worldSpec.maxTicks * 0.28))
  const t2 = Math.max(t1 + 6, Math.floor(worldSpec.maxTicks * 0.62))
  const scheduledWorldEvents = [
    { tick: t1, eventId: eventPool[0], triggered: false },
    { tick: t2, eventId: eventPool[1], triggered: false },
  ]

  for (let i = 0; i < worldSpec.factions.length; i++) {
    const f = worldSpec.factions[i]
    const homePort = nodes[i]
    const pickedAgenda = agendaPool[i % agendaPool.length]
    factions[f.id] = {
      id: f.id,
      name: f.name,
      personality: f.personality,
      style: f.style || 'balanced',
      homePortId: homePort.id,
      gold: cfg.startGold,
      timber: cfg.startTimber,
      tradeRevenue: 0,
      privateerBounties: 0,
      relicsSecured: 0,
      relicValueSecured: 0,
      chartsFound: 0,
      shipsSunk: 0,
      shipsCaptured: 0,
      blockadeTicks: 0,
      reputation: 55,
      secretAgendaId: pickedAgenda.id,
      messagesSent: 0,
      lastDiploRepTick: -1,
      synergyPoints: 0,
      synergyCount: 0,
      recentSynergies: [],
      marques: {}, // { [targetFactionId]: expiresTick }
      knownRelicNodes: [],
      mailbox: [],
      allies: [],
    }

    for (const clsName of cfg.startFleet) {
      const spec = SHIP_CLASSES[clsName] || SHIP_CLASSES.schooner
      ships.push({
        id: `${f.id}_s${nextShipNum++}`,
        factionId: f.id,
        shipClass: spec.id,
        nodeId: homePort.id,
        hp: spec.maxHp,
        maxHp: spec.maxHp,
        crew: spec.maxCrew,
        maxCrew: spec.maxCrew,
        cannons: spec.cannons,
        cargoCap: spec.cargoCap,
        cargo: { spice: 0, rum: 0, timber: 0, silk: 0 },
        relics: [],
        moveLeft: spec.speed,
        tackingTo: null,
        blockading: null,
        capturedUntilTick: -1,
        plunderedUntilTick: -1,
        acted: false,
        alive: true,
      })
    }
  }

  return {
    worldId: worldSpec.id,
    title: worldSpec.title,
    objective: worldSpec.objective,
    tick: 0,
    maxTicks: worldSpec.maxTicks,
    seed: combinedSeed,
    rngStep: 0,
    windIdx: cfg.startWindIdx % WIND_DIRS.length,
    windShiftPeriod: cfg.windShiftPeriod || 5,
    monsoonCount: cfg.monsoonCount || 2,
    nextShipNum,
    nodes,
    nodeById,
    factions,
    factionOrder: worldSpec.factions.map((f) => f.id),
    ships,
    events: [],
    diplomacy: [],
    worldEvent: null,
    worldEventHistory: [],
    scheduledWorldEvents,
  }
}

function nextRand(state) {
  state.rngStep += 1
  const r = makeRng((state.seed ^ Math.imul(state.rngStep, 0x9e3779b1)) >>> 0)
  return r()
}

function totalCargo(ship) {
  return (ship.cargo.spice || 0) + (ship.cargo.rum || 0) + (ship.cargo.timber || 0) + (ship.cargo.silk || 0)
}

function hasActiveMarque(faction, targetFactionId, tick) {
  const exp = faction.marques?.[targetFactionId]
  return typeof exp === 'number' && exp > tick
}

function pushEvent(state, ev) {
  state.events.push({ tick: state.tick, ...ev })
  if (state.events.length > 240) state.events.splice(0, state.events.length - 240)
}

// ---------------------------------------------------------------------------
// Strict Fog-of-War Observation
// ---------------------------------------------------------------------------

export function getSpottedZones(state, factionId) {
  const direct = new Set()
  const spotted = new Set()

  const myShips = state.ships.filter((s) => s.alive && s.factionId === factionId)
  const myPorts = state.nodes.filter((n) => n.kind === 'port' && n.owner === factionId)

  for (const s of myShips) {
    direct.add(s.nodeId)
    spotted.add(s.nodeId)
  }
  for (const p of myPorts) {
    direct.add(p.id)
    spotted.add(p.id)
  }

  // Ships & coastal watchtowers spot adjacent CLEAR-WEATHER zones only when they
  // themselves are not blinded inside a monsoon storm! Storm/fog zones hide ships.
  for (const s of myShips) {
    const here = state.nodeById[s.nodeId]
    if (!here || here.weather === 'monsoon') continue
    for (const nbId of here.neighbors) {
      const nb = state.nodeById[nbId]
      if (nb && nb.weather === 'clear') spotted.add(nbId)
    }
  }
  for (const p of myPorts) {
    if (p.weather === 'monsoon') continue
    for (const nbId of p.neighbors) {
      const nb = state.nodeById[nbId]
      if (nb && nb.weather === 'clear') spotted.add(nbId)
    }
  }

  return { direct, spotted }
}

function computeFactionScoreSnapshot(state, factionId) {
  const f = state.factions[factionId]
  const aliveShips = state.ships.filter((s) => s.alive && s.factionId === factionId)
  const fleetTonnage = aliveShips.reduce((acc, s) => {
    const spec = SHIP_CLASSES[s.shipClass]
    const hpFactor = 0.4 + 0.6 * (s.hp / Math.max(1, s.maxHp))
    return acc + spec.fleetValue * hpFactor
  }, 0)
  const fleet = Math.round(fleetTonnage + f.shipsSunk * 20 + f.shipsCaptured * 38)

  const trade = Math.round(f.tradeRevenue * 0.28 + f.gold * 0.16 + f.timber * 0.4)

  const myPorts = state.nodes.filter((n) => n.kind === 'port' && n.owner === factionId)
  const loyaltySum = state.nodes
    .filter((n) => n.kind === 'port')
    .reduce((acc, n) => acc + (n.loyalty[factionId] || 0), 0)
  const ports = Math.round(myPorts.length * 58 + loyaltySum * 0.35 + f.blockadeTicks * 12)

  const relicsAboard = aliveShips.reduce((acc, s) => acc + s.relics.length, 0)
  const treasure = Math.round(
    f.relicsSecured * 95 +
      f.relicValueSecured * 0.2 +
      relicsAboard * 35 +
      f.chartsFound * 18 +
      f.privateerBounties * 0.18,
  )

  const agendaEval = evaluateMaritimeAgenda(state, factionId)
  const reputation = Math.round(((f.reputation ?? 55) - 50) * 0.45)
  const agenda = agendaEval.bonus
  const synergy = Math.round(f.synergyPoints || 0)

  return {
    total: Math.max(0, fleet + trade + ports + treasure + reputation + agenda + synergy),
    breakdown: { fleet, trade, ports, treasure, reputation, agenda, synergy },
    metrics: {
      gold: Math.round(f.gold),
      timber: Math.round(f.timber),
      ships: aliveShips.length,
      portsControlled: myPorts.length,
      tradeRevenue: Math.round(f.tradeRevenue),
      relicsSecured: f.relicsSecured,
      relicsAboard,
      shipsSunk: f.shipsSunk,
      shipsCaptured: f.shipsCaptured,
      blockadeTicks: f.blockadeTicks,
      privateerBounties: Math.round(f.privateerBounties),
      reputation: Math.round(f.reputation ?? 55),
      synergyCount: f.synergyCount || 0,
      secretAgendaCompleted: agendaEval.completed,
    },
  }
}

function buildMaritimeNavigationApi(state, factionId) {
  const wind = WIND_DIRS[state.windIdx]
  const nextShiftTick = Math.ceil((state.tick + 1) / state.windShiftPeriod) * state.windShiftPeriod
  const windSpeed = state.worldEvent?.id === 'great_monsoon_shift' ? 1.25 : 1.0
  const windVector = {
    id: wind.id,
    dx: wind.dx,
    dy: wind.dy,
    speed: windSpeed,
    knots: Math.round(14 * windSpeed),
    headingRad: Number(Math.atan2(wind.dy, wind.dx).toFixed(4)),
    nextShiftTick,
  }

  const zones = {}
  for (const nd of state.nodes) {
    zones[nd.id] = {
      id: nd.id,
      name: nd.name,
      x: nd.x,
      y: nd.y,
      kind: nd.kind,
      weather: nd.weather,
      reefRisk: nd.reefRisk,
      neighbors: [...nd.neighbors],
      specialty: nd.specialty,
      demand: nd.demand,
      owner: nd.owner,
      blockadedBy: nd.blockadedBy,
    }
  }

  const polarTable = {}
  const reefRiskCurves = {}
  const polarBrackets = [
    { angleDeg: 0, minDot: 0.7071, maxDot: 1.0, regime: 'running_tailwind', laneCost: 0.65 },
    { angleDeg: 45, minDot: 0.35, maxDot: 0.7071, regime: 'broad_reach', laneCost: 0.65 },
    { angleDeg: 90, minDot: -0.35, maxDot: 0.35, regime: 'beam_reach', laneCost: 1.0 },
    { angleDeg: 135, minDot: -0.7071, maxDot: -0.35, regime: 'close_hauled', laneCost: 1.45 },
    { angleDeg: 180, minDot: -1.0, maxDot: -0.7071, regime: 'in_irons_headwind', laneCost: 1.45 },
  ]

  for (const [cls, spec] of Object.entries(SHIP_CLASSES)) {
    polarTable[cls] = {
      shipClass: cls,
      speed: spec.speed,
      cargoCap: spec.cargoCap,
      curve: polarBrackets.map((b) => {
        const ticksPerHop = Number((b.laneCost / spec.speed).toFixed(3))
        return {
          angleDeg: b.angleDeg,
          minDot: b.minDot,
          maxDot: b.maxDot,
          regime: b.regime,
          laneCost: b.laneCost,
          ticksPerHop,
          requiresTacking: b.laneCost > spec.speed,
          expressTwoHopEligible: b.laneCost * 2 <= spec.speed + 0.001,
        }
      }),
      weatherCostAdd: { clear: 0, fog: 0, gale: 0.2, monsoon: 0.45 },
    }

    const scrapeProbPerUnitRisk = Number((1 - spec.reefArmor * 0.65).toFixed(3))
    const expectedDamageOnHit = Number(Math.max(3, 14 - spec.reefArmor * 10).toFixed(2))
    const monsoonDamage = Math.max(3, Math.round(7 * (1 - spec.reefArmor * 0.35)))
    const zoneKinds = { reef: 0.28, wreck: 0.16, strait: 0.08, open_sea: 0, port: 0 }
    const byZoneKind = {}
    for (const [k, risk] of Object.entries(zoneKinds)) {
      const prob = Number((risk * scrapeProbPerUnitRisk).toFixed(4))
      byZoneKind[k] = {
        baseRisk: risk,
        scrapeProb: prob,
        expectedHullLoss: Number((prob * expectedDamageOnHit).toFixed(3)),
      }
    }
    reefRiskCurves[cls] = {
      shipClass: cls,
      reefArmor: spec.reefArmor,
      scrapeProbPerUnitRisk,
      expectedDamageOnHit,
      monsoonDamage,
      byZoneKind,
    }
  }

  // Trade-spread arbitrage matrix across ports (using public market prices only — zero fog leak)
  const ports = state.nodes.filter((n) => n.kind === 'port' && n.market)
  const matrix = {}
  const pairs = []
  const summitMult = state.worldEvent?.id === 'corsair_truce_summit' ? 1.25 : 1.0

  for (const buyPort of ports) {
    matrix[buyPort.id] = {}
    for (const sellPort of ports) {
      if (buyPort.id === sellPort.id) continue
      const dx = sellPort.x - buyPort.x
      const dy = sellPort.y - buyPort.y
      const distance = Number(Math.hypot(dx, dy).toFixed(2))
      const len = distance || 1
      const windDot = Number(((dx / len) * wind.dx + (dy / len) * wind.dy).toFixed(4))
      const bearingRad = Number(Math.atan2(dy, dx).toFixed(4))
      const tariffRate = sellPort.owner && sellPort.owner !== factionId ? 0.1 : 0.0

      const goodsSpread = {}
      let bestGood = GOODS[0]
      let bestMargin = -999
      let bestBuyPrice = 0
      let bestSellPrice = 0

      for (const g of GOODS) {
        const bp = buyPort.market[g].buyPrice
        const sp = sellPort.market[g].sellPrice
        const netRev = sp * summitMult * (1 - tariffRate)
        const netMargin = Number((netRev - bp).toFixed(2))
        goodsSpread[g] = { buyPrice: bp, sellPrice: sp, netMargin }
        if (netMargin > bestMargin) {
          bestMargin = netMargin
          bestGood = g
          bestBuyPrice = bp
          bestSellPrice = sp
        }
      }

      const entry = {
        buyPortId: buyPort.id,
        sellPortId: sellPort.id,
        bestGood,
        buyPrice: bestBuyPrice,
        sellPrice: bestSellPrice,
        tariffRate,
        netMarginPerUnit: bestMargin,
        distance,
        bearingRad,
        windDot,
        goods: goodsSpread,
      }
      matrix[buyPort.id][sellPort.id] = entry
      if (bestMargin > 0) pairs.push(entry)
    }
  }
  pairs.sort((a, b) => b.netMarginPerUnit - a.netMarginPerUnit || b.windDot - a.windDot)

  return {
    windVector,
    zones,
    polarTable,
    reefRiskCurves,
    portSpreads: {
      matrix,
      topPairs: pairs.slice(0, 16),
    },
  }
}

export function observeFaction(state, factionId) {
  const f = state.factions[factionId]
  if (!f) throw new Error(`Unknown factionId: ${factionId}`)

  const { spotted } = getSpottedZones(state, factionId)
  const wind = WIND_DIRS[state.windIdx]

  const units = state.ships
    .filter((s) => s.alive && s.factionId === factionId)
    .map((s) => ({
      id: s.id,
      shipClass: s.shipClass,
      nodeId: s.nodeId,
      hp: s.hp,
      maxHp: s.maxHp,
      crew: s.crew,
      maxCrew: s.maxCrew,
      cannons: s.cannons,
      cargoCap: s.cargoCap,
      cargoUsed: totalCargo(s),
      cargo: { ...s.cargo },
      relicsCount: s.relics.length,
      moveLeft: Number(s.moveLeft.toFixed(2)),
      tackingTo: s.tackingTo,
      blockading: s.blockading,
    }))

  const visibleEnemies = state.ships
    .filter((s) => s.alive && s.factionId !== factionId && spotted.has(s.nodeId))
    .map((s) => ({
      id: s.id,
      factionId: s.factionId,
      shipClass: s.shipClass,
      nodeId: s.nodeId,
      hp: s.hp,
      maxHp: s.maxHp,
      crew: s.crew,
      cannons: s.cannons,
      carryingRelic: s.relics.length > 0,
      blockading: s.blockading,
      tackingTo: s.tackingTo,
    }))

  const visibleAllies = state.ships
    .filter((s) => s.alive && s.factionId !== factionId && f.allies.includes(s.factionId) && spotted.has(s.nodeId))
    .map((s) => ({ id: s.id, factionId: s.factionId, shipClass: s.shipClass, nodeId: s.nodeId, hp: s.hp }))

  // Fog-filtered nodes: unspotted wrecks/reefs do NOT reveal exact relic counts unless known via chart clue!
  const nodes = state.nodes.map((nd) => {
    const isSpotted = spotted.has(nd.id)
    const knownRelic = f.knownRelicNodes.includes(nd.id)
    const searched = nd.searchedBy.includes(factionId)
    return {
      id: nd.id,
      name: nd.name,
      kind: nd.kind,
      x: nd.x,
      y: nd.y,
      neighbors: [...nd.neighbors],
      weather: nd.weather,
      spotted: isSpotted,
      specialty: nd.specialty,
      demand: nd.demand,
      owner: nd.owner,
      shipyard: nd.shipyard,
      fortification: nd.fortification,
      blockadedBy: nd.blockadedBy,
      reefRisk: nd.reefRisk,
      myLoyalty: nd.kind === 'port' ? Math.round(nd.loyalty[factionId] || 0) : 0,
      ownerLoyalty: nd.kind === 'port' && nd.owner ? Math.round(nd.loyalty[nd.owner] || 0) : 0,
      market: nd.market
        ? Object.fromEntries(
            GOODS.map((g) => [
              g,
              {
                buyPrice: nd.market[g].buyPrice,
                sellPrice: nd.market[g].sellPrice,
                stock: isSpotted || nd.owner === factionId ? nd.market[g].stock : null,
              },
            ]),
          )
        : null,
      relicHint: knownRelic || (isSpotted && !searched && (nd.kind === 'wreck' || nd.kind === 'reef')),
      searched,
    }
  })

  // Filter recent events so unspotted enemy private actions never leak!
  const visibleEvents = state.events
    .filter((ev) => {
      if (ev.public) return true
      if (ev.factionId === factionId || ev.targetFactionId === factionId) return true
      if (ev.nodeId && spotted.has(ev.nodeId)) return true
      return false
    })
    .slice(-16)

  const snap = computeFactionScoreSnapshot(state, factionId)
  const activeMarques = Object.entries(f.marques)
    .filter(([, exp]) => exp > state.tick)
    .map(([target, expiresTick]) => ({ target, expiresTick }))

  const rivalSummary = state.factionOrder
    .filter((id) => id !== factionId)
    .map((id) => ({
      id,
      name: state.factions[id].name,
      portsControlled: state.nodes.filter((n) => n.kind === 'port' && n.owner === id).length,
      hasMyMarque: hasActiveMarque(f, id, state.tick),
      hasMarqueAgainstMe: hasActiveMarque(state.factions[id], factionId, state.tick),
      reputation: Math.round(state.factions[id].reputation ?? 55),
      reputationStanding: maritimeReputationStanding(state.factions[id].reputation ?? 55),
    }))

  const secretAgenda = evaluateMaritimeAgenda(state, factionId)
  const navigation = buildMaritimeNavigationApi(state, factionId)

  return {
    tick: state.tick,
    maxTicks: state.maxTicks,
    personality: f.personality,
    objective: state.objective,
    resources: {
      gold: Math.round(f.gold),
      timber: Math.round(f.timber),
      relicsSecured: f.relicsSecured,
      tradeRevenue: Math.round(f.tradeRevenue),
    },
    units,
    nodes,
    visibleEnemies,
    visibleAllies,
    mailbox: f.mailbox.slice(-12),
    events: visibleEvents,
    score: snap.total,
    extra: {
      windDir: wind.id,
      windVec: { dx: wind.dx, dy: wind.dy },
      nextWindShiftTick: Math.ceil((state.tick + 1) / state.windShiftPeriod) * state.windShiftPeriod,
      homePortId: f.homePortId,
      activeMarques,
      knownRelicNodes: [...f.knownRelicNodes],
      rivals: rivalSummary,
      shipCosts: Object.fromEntries(
        Object.values(SHIP_CLASSES).map((c) => [c.id, { gold: c.costGold, timber: c.costTimber }]),
      ),
      maxFleetSize: 8,
      breakdown: snap.breakdown,
      worldEvent: state.worldEvent ? { ...state.worldEvent } : null,
      reputation: Math.round(f.reputation ?? 55),
      reputationStanding: maritimeReputationStanding(f.reputation ?? 55),
      secretAgenda,
      synergiesTriggered: f.synergyCount || 0,
      recentSynergies: (f.recentSynergies || []).slice(-6),
      navigation,
      api: {
        paradigm: 'vector-polar-sail-kinematics',
        version: '3.0',
        navigation,
      },
    },
  }
}

// ---------------------------------------------------------------------------
// Action Execution (All 10 Actions)
// ---------------------------------------------------------------------------

function applyHazardsOnEnter(state, ship, destNode, events) {
  const spec = SHIP_CLASSES[ship.shipClass]
  if (destNode.reefRisk > 0) {
    const roll = nextRand(state)
    if (roll < destNode.reefRisk * (1 - spec.reefArmor * 0.65)) {
      const dmg = Math.max(3, Math.round((14 - spec.reefArmor * 10) * (0.75 + nextRand(state) * 0.5)))
      ship.hp = Math.max(1, ship.hp - dmg)
      const ev = {
        type: 'reef_scrape',
        factionId: ship.factionId,
        shipId: ship.id,
        nodeId: destNode.id,
        damage: dmg,
      }
      pushEvent(state, ev)
      events.push(ev)
    }
  }
  if (destNode.weather === 'monsoon') {
    const dmg = Math.max(3, Math.round(7 * (1 - spec.reefArmor * 0.35)))
    ship.hp = Math.max(1, ship.hp - dmg)
    const ev = {
      type: 'monsoon_battered',
      factionId: ship.factionId,
      shipId: ship.id,
      nodeId: destNode.id,
      damage: dmg,
    }
    pushEvent(state, ev)
    events.push(ev)
  }
}

function clearBlockadeIfNeeded(state, ship) {
  if (!ship.blockading) return
  const port = state.nodeById[ship.blockading]
  const oldPortId = ship.blockading
  ship.blockading = null
  if (port && port.blockadedBy === ship.factionId) {
    const otherBlockader = state.ships.find(
      (s) => s.alive && s.factionId === ship.factionId && s.blockading === oldPortId && s.id !== ship.id,
    )
    if (!otherBlockader) port.blockadedBy = null
  }
}

function bankShipRelicsAtFriendlyPort(state, ship, events) {
  const node = state.nodeById[ship.nodeId]
  if (!node || node.kind !== 'port' || node.owner !== ship.factionId || !ship.relics.length) return 0
  const f = state.factions[ship.factionId]
  let banked = 0
  for (const rel of ship.relics) {
    f.relicsSecured += 1
    f.relicValueSecured += rel.value
    f.gold += Math.round(rel.value * 0.5)
    f.reputation = clamp((f.reputation ?? 55) + 4, 0, 100)
    banked += 1
    const ev = {
      type: 'relic_secured',
      factionId: ship.factionId,
      shipId: ship.id,
      nodeId: node.id,
      relicName: rel.name,
      value: rel.value,
      public: true,
    }
    pushEvent(state, ev)
    events.push(ev)
  }
  ship.relics = []
  return banked
}

function handleSail(state, factionId, act, events) {
  const ship = state.ships.find((s) => s.alive && s.id === act.actorId && s.factionId === factionId)
  if (!ship) return false
  const targetId = act.to || act.target
  const dest = state.nodeById[targetId]
  if (!dest || dest.id === ship.nodeId) return false
  const here = state.nodeById[ship.nodeId]
  if (!here) return false
  const wind = WIND_DIRS[state.windIdx]

  // Allow direct 1-hop sail OR 2-hop clear tailwind express passage when moveLeft permits
  let route = null
  if (here.neighbors.includes(dest.id)) {
    route = [dest]
  } else {
    // Check for 2-hop route with lowest wind cost
    let bestMid = null
    let bestCost = Infinity
    for (const midId of here.neighbors) {
      const mid = state.nodeById[midId]
      if (!mid || !mid.neighbors.includes(dest.id)) continue
      const c = laneMoveCost(here, mid, wind) + laneMoveCost(mid, dest, wind)
      if (c <= ship.moveLeft + 0.001 && c < bestCost) {
        bestCost = c
        bestMid = mid
      }
    }
    if (bestMid) route = [bestMid, dest]
  }
  if (!route) return false

  clearBlockadeIfNeeded(state, ship)

  if (route.length === 1) {
    const cost = laneMoveCost(here, dest, wind)
    if (ship.moveLeft >= cost - 0.001) {
      ship.moveLeft = Math.max(0, Number((ship.moveLeft - cost).toFixed(2)))
      ship.nodeId = dest.id
      ship.tackingTo = null
      applyHazardsOnEnter(state, ship, dest, events)
      bankShipRelicsAtFriendlyPort(state, ship, events)
      const ev = {
        type: 'sail',
        factionId,
        shipId: ship.id,
        from: here.id,
        nodeId: dest.id,
        windCost: cost,
      }
      pushEvent(state, ev)
      events.push(ev)
      return true
    }
    // Heavy ship beating directly into headwind or monsoon: begins tacking, arrives on next stepWorld!
    if (ship.moveLeft >= 0.8 && !ship.tackingTo) {
      ship.tackingTo = dest.id
      ship.moveLeft = 0
      const ev = {
        type: 'tacking',
        factionId,
        shipId: ship.id,
        nodeId: here.id,
        to: dest.id,
        windCost: cost,
      }
      pushEvent(state, ev)
      events.push(ev)
      return true
    }
    return false
  }

  // 2-hop express sail
  const [mid, finalDest] = route
  const totalCost = laneMoveCost(here, mid, wind) + laneMoveCost(mid, finalDest, wind)
  if (ship.moveLeft < totalCost - 0.001) return false
  ship.moveLeft = Math.max(0, Number((ship.moveLeft - totalCost).toFixed(2)))
  ship.nodeId = finalDest.id
  ship.tackingTo = null
  applyHazardsOnEnter(state, ship, mid, events)
  applyHazardsOnEnter(state, ship, finalDest, events)
  bankShipRelicsAtFriendlyPort(state, ship, events)
  const ev = {
    type: 'sail_express',
    factionId,
    shipId: ship.id,
    from: here.id,
    via: mid.id,
    nodeId: finalDest.id,
    windCost: Number(totalCost.toFixed(2)),
  }
  pushEvent(state, ev)
  events.push(ev)
  return true
}

function handleTradePort(state, factionId, act, events) {
  const ship = state.ships.find((s) => s.alive && s.id === act.actorId && s.factionId === factionId)
  if (!ship || ship.acted) return false
  const port = state.nodeById[ship.nodeId]
  if (!port || port.kind !== 'port' || !port.market) return false

  const f = state.factions[factionId]
  // Check enemy blockade
  let blockadeFactor = 1.0
  if (port.blockadedBy && port.blockadedBy !== factionId) {
    if (ship.shipClass === 'schooner' || ship.shipClass === 'sloop') {
      // Nimble blockade runner slips through at reduced trade volume & light cannon fire
      blockadeFactor = 0.55
      ship.hp = Math.max(1, ship.hp - 6)
    } else {
      return false
    }
  }

  bankShipRelicsAtFriendlyPort(state, ship, events)

  const mode = act.meta?.mode || 'auto'
  let soldGold = 0
  let boughtCost = 0
  let movedUnits = 0

  const eventTradeMult =
    state.worldEvent?.id === 'corsair_truce_summit'
      ? 1.25
      : state.worldEvent?.id === 'royal_treasure_fleet' &&
          state.worldEvent.targetNodeId &&
          port.neighbors.includes(state.worldEvent.targetNodeId)
        ? 1.2
        : 1.0

  // Step 1: Sell cargo
  if (mode === 'auto' || mode === 'sell') {
    const sellGoods = act.item && GOODS.includes(act.item) && mode === 'sell' ? [act.item] : GOODS
    for (const g of sellGoods) {
      const held = ship.cargo[g] || 0
      if (held <= 0) continue
      // In auto mode, avoid selling the port's own cheap specialty at a loss unless forced
      if (mode === 'auto' && g === port.specialty && port.market[g].sellPrice < BASE_GOOD_PRICE[g]) continue
      const qty = mode === 'sell' && act.amount ? Math.min(held, Math.max(1, Math.floor(act.amount))) : held
      const price = port.market[g].sellPrice
      const gross = Math.round(qty * price * blockadeFactor * eventTradeMult)
      const tariff = port.owner && port.owner !== factionId ? Math.round(gross * 0.1) : 0
      const net = Math.max(1, gross - tariff)
      ship.cargo[g] -= qty
      f.gold += net
      f.tradeRevenue += net
      if (tariff > 0 && state.factions[port.owner]) {
        state.factions[port.owner].gold += tariff
      }
      port.market[g].stock = Math.min(80, port.market[g].stock + qty)
      port.market[g].buyPrice = Math.max(5, Math.round(port.market[g].buyPrice - Math.min(3, qty / 10)))
      port.market[g].sellPrice = Math.max(4, port.market[g].buyPrice - 1)
      soldGold += net
      movedUnits += qty
    }
  }

  // Step 2: Buy cargo (default: port's cheap specialty good!)
  if (mode === 'auto' || mode === 'buy') {
    const buyGood = act.item && GOODS.includes(act.item) ? act.item : port.specialty || 'spice'
    const freeCap = Math.max(0, ship.cargoCap - totalCargo(ship))
    const m = port.market[buyGood]
    if (freeCap > 0 && m && m.stock > 0 && f.gold >= m.buyPrice) {
      const maxAfford = Math.floor((f.gold * 0.85) / m.buyPrice)
      const desired = act.amount ? Math.floor(act.amount) : Math.floor(freeCap * blockadeFactor)
      const qty = Math.min(freeCap, m.stock, maxAfford, Math.max(1, desired))
      if (qty > 0) {
        const cost = qty * m.buyPrice
        f.gold -= cost
        if (buyGood === 'timber' && port.owner === factionId) {
          // Timber bought at home/friendly shipyard can go straight into faction timber stock if hold full, else cargo
          ship.cargo[buyGood] = (ship.cargo[buyGood] || 0) + qty
        } else {
          ship.cargo[buyGood] = (ship.cargo[buyGood] || 0) + qty
        }
        m.stock = Math.max(0, m.stock - qty)
        m.buyPrice = Math.min(40, Math.round(m.buyPrice + Math.min(3, qty / 12)))
        m.sellPrice = Math.max(4, m.buyPrice - 1)
        boughtCost += cost
        movedUnits += qty
      }
    }
  }

  // Allow unloading timber into faction treasury at friendly ports
  if (port.owner === factionId && (ship.cargo.timber || 0) > 0 && mode === 'auto') {
    const offload = Math.min(ship.cargo.timber, 18)
    ship.cargo.timber -= offload
    f.timber += offload
    movedUnits += offload
  }

  if (movedUnits <= 0 && soldGold <= 0 && boughtCost <= 0) {
    // Still permit modest diplomatic harbor trade / port call for +3 loyalty & small charter revenue
    f.gold += 14
    f.tradeRevenue += 14
    port.loyalty[factionId] = clamp((port.loyalty[factionId] || 0) + 4, 0, 100)
    ship.acted = true
    const ev = {
      type: 'trade_port',
      factionId,
      shipId: ship.id,
      nodeId: port.id,
      soldGold: 14,
      boughtCost: 0,
    }
    pushEvent(state, ev)
    events.push(ev)
    return true
  }

  // Trade builds island port political loyalty & living faction reputation!
  const summitLoyalty = state.worldEvent?.id === 'corsair_truce_summit' ? 3 : 0
  const repLoyaltyMod = (f.reputation ?? 55) >= 70 ? 1 : (f.reputation ?? 55) < 35 && !port.owner ? -1 : 0
  const loyaltyGain = Math.max(1, Math.min(11, 4 + Math.floor(movedUnits / 10) + summitLoyalty + repLoyaltyMod))
  port.loyalty[factionId] = clamp((port.loyalty[factionId] || 0) + loyaltyGain, 0, 100)
  f.reputation = clamp((f.reputation ?? 55) + 2, 0, 100)
  ship.acted = true

  const ev = {
    type: 'trade_port',
    factionId,
    shipId: ship.id,
    nodeId: port.id,
    soldGold,
    boughtCost,
    loyaltyGain,
  }
  pushEvent(state, ev)
  events.push(ev)
  return true
}

function handleBlockade(state, factionId, act, events) {
  const ship = state.ships.find((s) => s.alive && s.id === act.actorId && s.factionId === factionId)
  if (!ship || ship.acted) return false
  const port = state.nodeById[act.target || ship.nodeId]
  if (!port || port.kind !== 'port' || port.id !== ship.nodeId) return false
  if (port.owner === factionId) return false // Cannot blockade your own port
  if (ship.cannons < 6) return false

  // If another faction is currently blockading, ships must contest them via combat first unless they left
  if (port.blockadedBy && port.blockadedBy !== factionId) {
    const rivalBlockader = state.ships.find(
      (s) => s.alive && s.factionId === port.blockadedBy && s.nodeId === port.id && s.blockading === port.id,
    )
    if (rivalBlockader) return false
  }

  ship.blockading = port.id
  ship.acted = true
  ship.moveLeft = 0
  port.blockadedBy = factionId
  state.factions[factionId].reputation = clamp((state.factions[factionId].reputation ?? 55) - 2, 0, 100)

  const ev = {
    type: 'blockade',
    factionId,
    shipId: ship.id,
    nodeId: port.id,
    targetFactionId: port.owner,
    public: true,
  }
  pushEvent(state, ev)
  events.push(ev)
  return true
}

function handleBroadside(state, factionId, act, events) {
  const attacker = state.ships.find((s) => s.alive && s.id === act.actorId && s.factionId === factionId)
  const defender = state.ships.find((s) => s.alive && s.id === act.target && s.factionId !== factionId)
  if (!attacker || !defender || attacker.acted) return false
  if (attacker.nodeId !== defender.nodeId) return false

  const zone = state.nodeById[attacker.nodeId]
  const atkFaction = state.factions[factionId]
  const atkSpec = SHIP_CLASSES[attacker.shipClass]
  const defSpec = SHIP_CLASSES[defender.shipClass]
  const marqueActive = hasActiveMarque(atkFaction, defender.factionId, state.tick)

  const weatherMod = zone.weather === 'monsoon' ? 0.72 : zone.weather === 'fog' ? 0.8 : 1.0
  const crewRatio = 0.55 + 0.45 * (attacker.crew / Math.max(1, attacker.maxCrew))
  const windGauge = atkSpec.speed >= defSpec.speed ? 1.12 : 1.0
  const fortMod = zone.kind === 'port' && zone.owner === defender.factionId ? 1 - zone.fortification * 0.1 : 1.0
  const marqueMod = marqueActive ? 1.15 : 1.0

  const rawDmg = attacker.cannons * 2.4 * crewRatio * weatherMod * windGauge * fortMod * marqueMod
  const damage = Math.max(6, Math.round(rawDmg * (0.88 + nextRand(state) * 0.24)))
  defender.hp = Math.max(0, defender.hp - damage)
  defender.crew = Math.max(0, defender.crew - Math.max(1, Math.round(damage / 7)))
  attacker.acted = true

  let sunk = false
  let bounty = 0
  let retaliation = 0

  if (defender.hp <= 0) {
    sunk = true
    defender.alive = false
    clearBlockadeIfNeeded(state, defender)
    atkFaction.shipsSunk += 1
    const salvageGold = Math.round(defSpec.costGold * 0.3)
    const fleetEventBonus = state.worldEvent?.id === 'royal_treasure_fleet' ? 40 : 0
    bounty = (marqueActive ? 75 : 0) + fleetEventBonus
    atkFaction.gold += salvageGold + bounty
    atkFaction.privateerBounties += bounty
    // Salvage any relics from the wreck
    if (defender.relics.length) {
      attacker.relics.push(...defender.relics)
      defender.relics = []
    }
    // Salvage cargo up to capacity
    for (const g of GOODS) {
      const loot = Math.floor((defender.cargo[g] || 0) * 0.5)
      const room = Math.max(0, attacker.cargoCap - totalCargo(attacker))
      const take = Math.min(loot, room)
      if (take > 0) attacker.cargo[g] = (attacker.cargo[g] || 0) + take
    }
  } else {
    // Defender returns partial counter-fire
    const defCrewRatio = 0.5 + 0.5 * (defender.crew / Math.max(1, defender.maxCrew))
    retaliation = Math.max(3, Math.round(defender.cannons * 0.85 * defCrewRatio * weatherMod))
    attacker.hp = Math.max(1, attacker.hp - retaliation)
    attacker.crew = Math.max(2, attacker.crew - Math.max(1, Math.round(retaliation / 9)))
  }

  // Update living reputation based on Crown Letter of Marque & Corsair Truce Summit
  if (state.worldEvent?.id === 'corsair_truce_summit') {
    atkFaction.reputation = clamp((atkFaction.reputation ?? 55) - 5, 0, 100)
  } else if (!marqueActive) {
    atkFaction.reputation = clamp((atkFaction.reputation ?? 55) - (sunk ? 6 : 4), 0, 100)
  } else {
    atkFaction.reputation = clamp((atkFaction.reputation ?? 55) - 1, 0, 100)
  }

  const ev = {
    type: 'broadside',
    factionId,
    targetFactionId: defender.factionId,
    shipId: attacker.id,
    targetShipId: defender.id,
    nodeId: zone.id,
    damage,
    retaliation,
    sunk,
    bounty,
    public: sunk,
  }
  pushEvent(state, ev)
  events.push(ev)
  return true
}

function handleBoardShip(state, factionId, act, events) {
  const attacker = state.ships.find((s) => s.alive && s.id === act.actorId && s.factionId === factionId)
  const defender = state.ships.find((s) => s.alive && s.id === act.target && s.factionId !== factionId)
  if (!attacker || !defender || attacker.acted) return false
  if (attacker.nodeId !== defender.nodeId) return false

  const atkFaction = state.factions[factionId]
  const atkSpec = SHIP_CLASSES[attacker.shipClass]
  const defSpec = SHIP_CLASSES[defender.shipClass]
  const marqueActive = hasActiveMarque(atkFaction, defender.factionId, state.tick)

  const vulnBonus = defender.hp < defender.maxHp * 0.55 ? 1.35 : 1.0
  const marqueBonus = marqueActive ? 1.2 : 1.0
  const notoriousBonus = (atkFaction.reputation ?? 55) < 35 ? 1.08 : 1.0
  const atkPower =
    attacker.crew * atkSpec.boardingBonus * vulnBonus * marqueBonus * notoriousBonus * (0.85 + nextRand(state) * 0.3)
  const defPower = defender.crew * defSpec.boardingBonus * (0.85 + nextRand(state) * 0.3)

  attacker.acted = true
  const atkLoss = Math.max(2, Math.round(defender.crew * 0.16))
  const defLoss = Math.max(4, Math.round(attacker.crew * 0.28 * atkSpec.boardingBonus))
  attacker.crew = Math.max(4, attacker.crew - atkLoss)
  defender.crew = Math.max(0, defender.crew - defLoss)

  let captured = false
  let plunderGold = 0
  let bounty = 0
  let relicsStolen = 0

  if (atkPower > defPower * 1.15 || defender.crew <= 4) {
    // Victory! Capture ship if fleet under cap, defender critically weakened, and not in capture cooldown
    const myFleetSize = state.ships.filter((s) => s.alive && s.factionId === factionId).length
    const canCapture =
      myFleetSize < 8 &&
      (defender.capturedUntilTick ?? -1) <= state.tick &&
      (defender.crew <= 8 || defender.hp <= defender.maxHp * 0.4)
    if (canCapture) {
      captured = true
      clearBlockadeIfNeeded(state, defender)
      defender.factionId = factionId
      defender.hp = Math.max(defender.hp, Math.round(defSpec.maxHp * 0.55))
      defender.crew = Math.max(12, Math.round(defSpec.maxCrew * 0.65))
      defender.capturedUntilTick = state.tick + 4
      defender.plunderedUntilTick = state.tick + 4
      defender.acted = true
      defender.moveLeft = 0
      atkFaction.shipsCaptured += 1
      const fleetBonus = state.worldEvent?.id === 'royal_treasure_fleet' ? 30 : 0
      bounty = (marqueActive ? 80 : 20) + fleetBonus
      atkFaction.gold += bounty
      atkFaction.privateerBounties += bounty
    } else {
      const freshPlunder = (defender.plunderedUntilTick ?? -1) <= state.tick
      plunderGold = freshPlunder ? Math.round(28 + defSpec.costGold * 0.14) : 0
      bounty = freshPlunder && marqueActive ? 45 : 0
      if (freshPlunder) defender.plunderedUntilTick = state.tick + 3
      const targetFac = state.factions[defender.factionId]
      const stolenFromVault = Math.min(targetFac.gold, Math.round(plunderGold * 0.5))
      targetFac.gold -= stolenFromVault
      atkFaction.gold += plunderGold + bounty
      atkFaction.privateerBounties += bounty
      // Steal relics and up to 60% cargo
      if (defender.relics.length) {
        relicsStolen = defender.relics.length
        attacker.relics.push(...defender.relics)
        defender.relics = []
      }
      for (const g of GOODS) {
        const takeMax = Math.ceil((defender.cargo[g] || 0) * 0.6)
        const room = Math.max(0, attacker.cargoCap - totalCargo(attacker))
        const take = Math.min(takeMax, room)
        if (take > 0) {
          defender.cargo[g] -= take
          attacker.cargo[g] = (attacker.cargo[g] || 0) + take
        }
      }
      defender.hp = Math.max(1, defender.hp - 14)
    }
  } else {
    // Repelled boarding attempt
    attacker.hp = Math.max(1, attacker.hp - 12)
  }

  atkFaction.reputation = clamp((atkFaction.reputation ?? 55) - (marqueActive ? 1 : 4), 0, 100)

  const ev = {
    type: 'board_ship',
    factionId,
    targetFactionId: defender.factionId,
    shipId: attacker.id,
    targetShipId: defender.id,
    nodeId: attacker.nodeId,
    captured,
    plunderGold,
    bounty,
    relicsStolen,
    public: captured,
  }
  pushEvent(state, ev)
  events.push(ev)
  return true
}

function handleRepairPort(state, factionId, act, events) {
  const ship = state.ships.find((s) => s.alive && s.id === act.actorId && s.factionId === factionId)
  if (!ship || ship.acted) return false
  const port = state.nodeById[ship.nodeId]
  if (!port || port.kind !== 'port') return false
  if (port.owner && port.owner !== factionId) return false // Friendly or neutral ports only
  if (port.blockadedBy && port.blockadedBy !== factionId) return false

  const f = state.factions[factionId]
  const baseGold = port.owner === factionId ? 18 : 28
  const costGold = (f.reputation ?? 55) >= 70 ? Math.round(baseGold * 0.9) : baseGold
  const costTimber = 4
  if (f.gold < costGold) return false
  const timberSpend = Math.min(f.timber, costTimber)
  const extraGold = (costTimber - timberSpend) * 6
  if (f.gold < costGold + extraGold) return false

  f.gold -= costGold + extraGold
  f.timber -= timberSpend
  const heal = port.shipyard ? 52 : 36
  ship.hp = Math.min(ship.maxHp, ship.hp + heal)
  ship.crew = Math.min(ship.maxCrew, ship.crew + 14)
  ship.acted = true
  bankShipRelicsAtFriendlyPort(state, ship, events)

  const ev = {
    type: 'repair_port',
    factionId,
    shipId: ship.id,
    nodeId: port.id,
    hp: ship.hp,
    crew: ship.crew,
  }
  pushEvent(state, ev)
  events.push(ev)
  return true
}

function handleCommissionShip(state, factionId, act, events) {
  const f = state.factions[factionId]
  const clsName = act.item || act.meta?.shipClass || 'schooner'
  const spec = SHIP_CLASSES[clsName]
  if (!spec) return false

  const myFleet = state.ships.filter((s) => s.alive && s.factionId === factionId)
  if (myFleet.length >= 8) return false

  const port =
    (act.target && state.nodeById[act.target]) ||
    state.nodes.find((n) => n.kind === 'port' && n.owner === factionId && n.shipyard && !n.blockadedBy) ||
    state.nodes.find((n) => n.kind === 'port' && n.owner === factionId && !n.blockadedBy)

  if (!port || port.kind !== 'port' || port.owner !== factionId) return false
  if (port.blockadedBy && port.blockadedBy !== factionId) return false

  // Allow buying missing timber at 8 gold per timber if shipyard has gold
  const timberShort = Math.max(0, spec.costTimber - f.timber)
  const totalGold = spec.costGold + timberShort * 8
  if (f.gold < totalGold) return false

  f.gold -= totalGold
  f.timber -= spec.costTimber - timberShort

  const newShip = {
    id: `${factionId}_s${state.nextShipNum++}`,
    factionId,
    shipClass: spec.id,
    nodeId: port.id,
    hp: spec.maxHp,
    maxHp: spec.maxHp,
    crew: spec.maxCrew,
    maxCrew: spec.maxCrew,
    cannons: spec.cannons,
    cargoCap: spec.cargoCap,
    cargo: { spice: 0, rum: 0, timber: 0, silk: 0 },
    relics: [],
    moveLeft: spec.speed,
    tackingTo: null,
    blockading: null,
    capturedUntilTick: -1,
    plunderedUntilTick: -1,
    acted: true,
    alive: true,
  }
  state.ships.push(newShip)

  const ev = {
    type: 'commission_ship',
    factionId,
    shipId: newShip.id,
    shipClass: spec.id,
    nodeId: port.id,
    public: true,
  }
  pushEvent(state, ev)
  events.push(ev)
  return true
}

function handleIssueMarque(state, factionId, act, events) {
  const f = state.factions[factionId]
  const targetId = act.target
  if (!targetId || targetId === factionId || !state.factions[targetId]) return false
  if (hasActiveMarque(f, targetId, state.tick)) return false
  const activeCount = Object.values(f.marques).filter((exp) => exp > state.tick).length
  if (activeCount >= 2) return false
  if (f.gold < 35) return false

  f.gold -= 35
  const expiresTick = state.tick + 8
  f.marques[targetId] = expiresTick

  // Boost home port loyalty slightly for resolute naval charter
  const home = state.nodeById[f.homePortId]
  if (home && home.owner === factionId) {
    home.loyalty[factionId] = clamp((home.loyalty[factionId] || 0) + 3, 0, 100)
  }

  const ev = {
    type: 'issue_marque',
    factionId,
    targetFactionId: targetId,
    expiresTick,
    public: true,
  }
  pushEvent(state, ev)
  events.push(ev)
  return true
}

function handleChartSearch(state, factionId, act, events) {
  const ship = state.ships.find((s) => s.alive && s.id === act.actorId && s.factionId === factionId)
  if (!ship || ship.acted) return false
  const node = state.nodeById[ship.nodeId]
  if (!node) return false

  const f = state.factions[factionId]
  const spec = SHIP_CLASSES[ship.shipClass]
  ship.acted = true

  // 1. Recover hidden relic if present in this zone!
  if (node.relics.length > 0) {
    const monsoonBonus = state.worldEvent?.id === 'great_monsoon_shift' ? 0.25 : 0
    const chance = clamp(0.7 + spec.searchBonus + monsoonBonus, 0.5, 0.98)
    if (nextRand(state) <= chance || node.searchedBy.includes(factionId)) {
      const rel = node.relics.shift()
      ship.relics.push(rel)
      if (!node.searchedBy.includes(factionId)) node.searchedBy.push(factionId)
      f.chartsFound += 1
      // Remove from knownRelicNodes once empty
      if (node.relics.length === 0) {
        for (const fac of Object.values(state.factions)) {
          fac.knownRelicNodes = fac.knownRelicNodes.filter((id) => id !== node.id)
        }
      }
      const ev = {
        type: 'relic_recovered',
        factionId,
        shipId: ship.id,
        nodeId: node.id,
        relicName: rel.name,
        value: rel.value,
      }
      pushEvent(state, ev)
      events.push(ev)
      bankShipRelicsAtFriendlyPort(state, ship, events)
      return true
    }
    if (!node.searchedBy.includes(factionId)) node.searchedBy.push(factionId)
    const ev = {
      type: 'chart_search_progress',
      factionId,
      shipId: ship.id,
      nodeId: node.id,
    }
    pushEvent(state, ev)
    events.push(ev)
    return true
  }

  // 2. Uncover chart clue at port/strait pointing to an unrecovered relic zone!
  if (node.clues.length > 0) {
    const foundTarget = node.clues.find(
      (nid) => state.nodeById[nid]?.relics.length > 0 && !f.knownRelicNodes.includes(nid),
    )
    if (foundTarget) {
      f.knownRelicNodes.push(foundTarget)
      f.chartsFound += 1
      if (!node.searchedBy.includes(factionId)) node.searchedBy.push(factionId)
      const ev = {
        type: 'chart_clue_found',
        factionId,
        shipId: ship.id,
        nodeId: node.id,
        clueTarget: foundTarget,
      }
      pushEvent(state, ev)
      events.push(ev)
      return true
    }
  }

  // 3. Salvage flotsam/charts for small gold if nothing major here
  if (!node.searchedBy.includes(factionId)) {
    node.searchedBy.push(factionId)
    const salvage = 18
    f.gold += salvage
    const ev = {
      type: 'chart_salvage',
      factionId,
      shipId: ship.id,
      nodeId: node.id,
      gold: salvage,
    }
    pushEvent(state, ev)
    events.push(ev)
    return true
  }

  return false
}

function handleMessage(state, factionId, act, events) {
  const target = act.target
  const text = String(act.message || '').trim().slice(0, 280)
  if (!text) return false
  const kind = String(act.meta?.kind || 'diplomacy')
  const recipients =
    target === 'all'
      ? state.factionOrder.filter((id) => id !== factionId)
      : state.factions[target] && target !== factionId
        ? [target]
        : []
  if (!recipients.length) return false

  for (const rid of recipients) {
    state.factions[rid].mailbox.push({
      from: factionId,
      text,
      tick: state.tick,
      kind,
    })
    if (state.factions[rid].mailbox.length > 40) {
      state.factions[rid].mailbox.shift()
    }
  }
  state.diplomacy.push({ tick: state.tick, from: factionId, to: target, kind })
  const sender = state.factions[factionId]
  sender.messagesSent = (sender.messagesSent || 0) + 1
  if (
    (kind === 'truce' || kind === 'alliance' || kind === 'diplomacy') &&
    sender.lastDiploRepTick !== state.tick
  ) {
    sender.lastDiploRepTick = state.tick
    const repGain = state.worldEvent?.id === 'corsair_truce_summit' ? 4 : 2
    sender.reputation = clamp((sender.reputation ?? 55) + repGain, 0, 100)
  }
  events.push({ type: 'message', factionId, target, kind })
  return true
}

function recordMaritimeSynergy(state, factionId, combo, label, bonusPoints, detail, events) {
  const f = state.factions[factionId]
  f.synergyPoints = (f.synergyPoints || 0) + bonusPoints
  f.synergyCount = (f.synergyCount || 0) + 1
  const ev = {
    type: 'synergy_combo',
    combo,
    label,
    factionId,
    bonusPoints,
    detail,
  }
  f.recentSynergies = [...(f.recentSynergies || []), { tick: state.tick, combo, label, bonusPoints }].slice(-10)
  pushEvent(state, ev)
  events.push(ev)
}

export function applyFactionActions(state, factionId, actions) {
  if (!state.factions[factionId]) return { applied: 0, rejected: actions?.length ?? 0, events: [] }
  const list = Array.isArray(actions) ? actions : []
  let applied = 0
  let rejected = 0
  const events = []
  const appliedTypes = new Set()
  const tradedPortIds = []

  for (const act of list) {
    if (!act || typeof act !== 'object' || typeof act.type !== 'string') {
      rejected++
      continue
    }
    let ok = false
    switch (act.type) {
      case 'sail':
        ok = handleSail(state, factionId, act, events)
        break
      case 'trade_port':
        ok = handleTradePort(state, factionId, act, events)
        if (ok) {
          const sh = state.ships.find((s) => s.id === act.actorId)
          if (sh) tradedPortIds.push(sh.nodeId)
        }
        break
      case 'blockade':
        ok = handleBlockade(state, factionId, act, events)
        break
      case 'broadside':
        ok = handleBroadside(state, factionId, act, events)
        break
      case 'board_ship':
        ok = handleBoardShip(state, factionId, act, events)
        break
      case 'repair_port':
        ok = handleRepairPort(state, factionId, act, events)
        break
      case 'commission_ship':
        ok = handleCommissionShip(state, factionId, act, events)
        break
      case 'issue_marque':
        ok = handleIssueMarque(state, factionId, act, events)
        break
      case 'chart_search':
        ok = handleChartSearch(state, factionId, act, events)
        break
      case 'message':
        ok = handleMessage(state, factionId, act, events)
        break
      default:
        ok = false
    }
    if (ok) {
      applied++
      appliedTypes.add(act.type)
    } else {
      rejected++
    }
  }

  // Coordinated Multi-Action Synergies within the same tick!
  const f = state.factions[factionId]
  if (appliedTypes.has('blockade') && appliedTypes.has('trade_port')) {
    f.gold += 18
    const tradedPort = tradedPortIds[0] ? state.nodeById[tradedPortIds[0]] : null
    if (tradedPort && tradedPort.kind === 'port') {
      tradedPort.loyalty[factionId] = clamp((tradedPort.loyalty[factionId] || 0) + 4, 0, 100)
    }
    recordMaritimeSynergy(
      state,
      factionId,
      'gunboat_diplomacy',
      'Gunboat Diplomacy',
      12,
      'Simultaneous naval blockade and port trade leverage (+18 gold, +4 port loyalty).',
      events,
    )
  }
  if (appliedTypes.has('chart_search') && appliedTypes.has('sail')) {
    f.gold += 12
    f.reputation = clamp((f.reputation ?? 55) + 2, 0, 100)
    recordMaritimeSynergy(
      state,
      factionId,
      'wind_charted_expedition',
      'Wind-Charted Expedition',
      10,
      'Coordinated chart search and fleet maneuvering (+12 gold, +2 reputation).',
      events,
    )
  }
  if (appliedTypes.has('broadside') && appliedTypes.has('board_ship')) {
    f.gold += 15
    recordMaritimeSynergy(
      state,
      factionId,
      'grapple_and_broadside',
      'Grapple & Broadside',
      14,
      'Combined cannonade and boarding assault (+15 prize gold).',
      events,
    )
  }
  if (
    appliedTypes.has('issue_marque') &&
    (appliedTypes.has('broadside') || appliedTypes.has('board_ship') || appliedTypes.has('blockade'))
  ) {
    f.gold += 25
    f.privateerBounties += 25
    f.reputation = clamp((f.reputation ?? 55) + 2, 0, 100)
    recordMaritimeSynergy(
      state,
      factionId,
      'sanctioned_privateer_strike',
      'Sanctioned Privateer Strike',
      12,
      'Letter of Marque paired with immediate naval action (+25 bounty, +2 reputation).',
      events,
    )
  }
  if (appliedTypes.has('trade_port') && appliedTypes.has('commission_ship')) {
    f.gold += 15
    f.timber += 2
    recordMaritimeSynergy(
      state,
      factionId,
      'chartered_fleet_expansion',
      'Chartered Fleet Expansion',
      10,
      'Port trade profits immediately reinvested into shipyard commissioning (+15 gold, +2 timber).',
      events,
    )
  }

  return { applied, rejected, events }
}

// ---------------------------------------------------------------------------
// Cascading Emergent World Events
// ---------------------------------------------------------------------------

export function triggerMaritimeWorldEvent(state, eventId, tickEvents = []) {
  const def = MARITIME_WORLD_EVENTS[eventId]
  if (!def) return null
  const endTick = state.tick + def.duration - 1
  let targetNodeId = null
  let summary = def.description

  if (eventId === 'great_monsoon_shift') {
    state.windIdx = (state.windIdx + 4) % WIND_DIRS.length
    const shelteredNodes = []
    for (const nd of state.nodes) {
      if (nd.kind === 'reef' || nd.kind === 'wreck') {
        if (nd.weather === 'monsoon') nd.weather = 'clear'
        if (nd._origReefRisk === undefined) nd._origReefRisk = nd.reefRisk
        nd.reefRisk = Number((nd._origReefRisk * 0.5).toFixed(2))
        shelteredNodes.push(nd)
      }
    }
    const remainingRelics = state.nodes.reduce((acc, n) => acc + n.relics.length, 0)
    const target = shelteredNodes.find((n) => n.relics.length === 0) || shelteredNodes[0] || state.nodes[0]
    targetNodeId = target?.id || null
    if (target && remainingRelics < 2) {
      target.relics.push({
        id: `relic_monsoon_${state.tick}`,
        name: 'Monsoon-Uncovered Crown Chart',
        value: 215,
        originNode: target.id,
      })
      target.searchedBy = []
    }
    summary = `Trade winds reversed to ${WIND_DIRS[state.windIdx].id}; storm-sheltered treasure reefs opened around ${target?.name || 'the outer shoals'}!`
  } else if (eventId === 'royal_treasure_fleet') {
    const seaPool = state.nodes.filter((n) => n.kind === 'strait' || n.kind === 'open_sea' || n.kind === 'wreck')
    const target = seaPool[Math.floor(nextRand(state) * seaPool.length)] || state.nodes[0]
    targetNodeId = target.id
    target.relics.push({
      id: `relic_royal_fleet_${state.tick}`,
      name: 'Royal Treasure Fleet Bullion',
      value: 260,
      originNode: target.id,
    })
    target.searchedBy = []
    for (const fac of Object.values(state.factions)) {
      if (!fac.knownRelicNodes.includes(target.id)) fac.knownRelicNodes.push(target.id)
    }
    summary = `Royal Treasure Fleet spotted adrift in ${target.name} (${target.id}) — massive 260-value bounty race!`
  } else if (eventId === 'corsair_truce_summit') {
    const portPool = state.nodes.filter((n) => n.kind === 'port' && !n.owner)
    const fallbackPorts = state.nodes.filter((n) => n.kind === 'port')
    const target = portPool[0] || fallbackPorts[0] || state.nodes[0]
    targetNodeId = target.id
    summary = `Corsair Truce Summit convenes at ${target.name} (+25% trade profit, +3 port loyalty, broadsides penalized).`
  }

  state.worldEvent = {
    id: def.id,
    title: def.title,
    startTick: state.tick,
    endTick,
    ticksRemaining: def.duration,
    targetNodeId,
    description: summary,
  }

  const ev = {
    type: 'world_event',
    eventId: def.id,
    title: def.title,
    targetNodeId,
    endTick,
    description: summary,
    public: true,
  }
  pushEvent(state, ev)
  tickEvents.push(ev)
  return state.worldEvent
}

// ---------------------------------------------------------------------------
// World Stepping: Winds, Monsoons, Tacking, Blockades & Port Allegiance
// ---------------------------------------------------------------------------

export function stepWorld(state) {
  state.tick += 1
  const tickEvents = []

  // 1. Complete ships that were tacking into a headwind last tick, and refresh movement/actions
  for (const ship of state.ships) {
    if (!ship.alive) continue
    if (ship.tackingTo && state.nodeById[ship.tackingTo]) {
      const dest = state.nodeById[ship.tackingTo]
      ship.nodeId = dest.id
      ship.tackingTo = null
      applyHazardsOnEnter(state, ship, dest, tickEvents)
      bankShipRelicsAtFriendlyPort(state, ship, tickEvents)
      const ev = { type: 'tacking_complete', factionId: ship.factionId, shipId: ship.id, nodeId: dest.id }
      pushEvent(state, ev)
      tickEvents.push(ev)
    } else {
      bankShipRelicsAtFriendlyPort(state, ship, tickEvents)
    }

    const spec = SHIP_CLASSES[ship.shipClass]
    ship.moveLeft = spec.speed
    ship.acted = false

    // Ongoing monsoon wear for ships lingering inside a monsoon zone
    const here = state.nodeById[ship.nodeId]
    if (here && here.weather === 'monsoon') {
      const wear = Math.max(2, Math.round(5 * (1 - spec.reefArmor * 0.4)))
      ship.hp = Math.max(1, ship.hp - wear)
    }
  }

  // 2. Shift global trade winds on schedule
  if (state.tick % state.windShiftPeriod === 0) {
    const shift = nextRand(state) < 0.75 ? 1 : 2
    state.windIdx = (state.windIdx + shift) % WIND_DIRS.length
    const w = WIND_DIRS[state.windIdx]
    const ev = { type: 'wind_shift', windDir: w.id, public: true }
    pushEvent(state, ev)
    tickEvents.push(ev)
  }

  // 3. Drift monsoon storm cells & refresh fog/gale patterns
  const currentMonsoons = state.nodes.filter((n) => n.weather === 'monsoon')
  const nextMonsoons = new Set()
  for (const mNode of currentMonsoons) {
    // 55% chance storm drifts along an adjacent sea lane; 45% holds position
    if (nextRand(state) < 0.55 && mNode.neighbors.length > 0) {
      const candidates = mNode.neighbors.filter((id) => !state.nodeById[id].homeOf)
      const pool = candidates.length ? candidates : mNode.neighbors
      const pick = pool[Math.floor(nextRand(state) * pool.length)]
      nextMonsoons.add(pick)
    } else {
      nextMonsoons.add(mNode.id)
    }
  }
  while (nextMonsoons.size < state.monsoonCount) {
    const seaPool = state.nodes.filter((n) => !n.homeOf && !nextMonsoons.has(n.id))
    if (!seaPool.length) break
    nextMonsoons.add(seaPool[Math.floor(nextRand(state) * seaPool.length)].id)
  }

  for (const nd of state.nodes) {
    if (nextMonsoons.has(nd.id)) {
      nd.weather = 'monsoon'
    } else if (nd.weather === 'monsoon') {
      nd.weather = 'clear'
    } else {
      // Gentle weather transitions between clear, gale, fog
      const r = nextRand(state)
      if (nd.weather === 'clear' && !nd.homeOf) {
        if (r < 0.06) nd.weather = 'fog'
        else if (r < 0.12) nd.weather = 'gale'
      } else if (nd.weather !== 'clear' && r < 0.45) {
        nd.weather = 'clear'
      }
    }
  }

  // 4. Resolve port income, naval blockades, market replenishment, and port allegiance flips
  for (const nd of state.nodes) {
    if (nd.kind !== 'port') continue

    // Verify blockade still has an active blockading warship present
    if (nd.blockadedBy) {
      const stillHeld = state.ships.some(
        (s) => s.alive && s.factionId === nd.blockadedBy && s.nodeId === nd.id && s.blockading === nd.id,
      )
      if (!stillHeld) nd.blockadedBy = null
    }

    if (nd.blockadedBy) {
      const blk = state.factions[nd.blockadedBy]
      blk.blockadeTicks += 1
      blk.gold += 16
      nd.loyalty[nd.blockadedBy] = clamp((nd.loyalty[nd.blockadedBy] || 0) + 6, 0, 100)
      if (nd.owner && nd.owner !== nd.blockadedBy) {
        nd.loyalty[nd.owner] = clamp((nd.loyalty[nd.owner] || 0) - 7, 0, 100)
      }
    } else if (nd.owner) {
      const own = state.factions[nd.owner]
      own.gold += nd.shipyard ? 18 : 13
      own.timber += nd.shipyard ? 3 : 2
      nd.loyalty[nd.owner] = clamp((nd.loyalty[nd.owner] || 0) + 1, 0, 100)
    }

    // Check port allegiance flip
    let topFid = null
    let topVal = -1
    let secondVal = -1
    for (const fid of state.factionOrder) {
      const v = nd.loyalty[fid] || 0
      if (v > topVal) {
        secondVal = topVal
        topVal = v
        topFid = fid
      } else if (v > secondVal) {
        secondVal = v
      }
    }
    if (topFid && topFid !== nd.owner && topVal >= 55 && topVal >= secondVal + 8) {
      const prevOwner = nd.owner
      nd.owner = topFid
      if (nd.blockadedBy === topFid) {
        // Liberating/taking over clears own blockade
        nd.blockadedBy = null
        for (const s of state.ships) {
          if (s.factionId === topFid && s.blockading === nd.id) s.blockading = null
        }
      }
      const ev = {
        type: 'port_flipped',
        nodeId: nd.id,
        portName: nd.name,
        previousOwner: prevOwner,
        factionId: topFid,
        public: true,
      }
      pushEvent(state, ev)
      tickEvents.push(ev)
    }

    // Gentle market mean-reversion so arbitrage routes remain lively
    if (nd.market) {
      for (const g of GOODS) {
        const m = nd.market[g]
        const targetPrice =
          g === nd.specialty
            ? Math.round(BASE_GOOD_PRICE[g] * 0.65)
            : g === nd.demand
              ? Math.round(BASE_GOOD_PRICE[g] * 1.55)
              : BASE_GOOD_PRICE[g]
        if (m.buyPrice < targetPrice) m.buyPrice += 1
        else if (m.buyPrice > targetPrice) m.buyPrice -= 1
        m.sellPrice = Math.max(4, m.buyPrice - 1)
        const targetStock = g === nd.specialty ? 50 : g === nd.demand ? 12 : 24
        if (m.stock < targetStock) m.stock = Math.min(targetStock, m.stock + 5)
      }
    }
  }

  // 5. Prune expired Letters of Marque
  for (const f of Object.values(state.factions)) {
    for (const [target, exp] of Object.entries(f.marques)) {
      if (exp <= state.tick) delete f.marques[target]
    }
  }

  // 6. Resolve & Trigger Cascading Emergent World Events
  if (state.worldEvent) {
    if (state.tick > state.worldEvent.endTick) {
      const ended = state.worldEvent
      if (ended.id === 'great_monsoon_shift') {
        for (const nd of state.nodes) {
          if (nd._origReefRisk !== undefined) {
            nd.reefRisk = nd._origReefRisk
            delete nd._origReefRisk
          }
        }
      } else if (ended.id === 'corsair_truce_summit') {
        for (const fac of Object.values(state.factions)) {
          if ((fac.reputation ?? 55) >= 55) {
            fac.gold += 20
            fac.reputation = clamp((fac.reputation ?? 55) + 2, 0, 100)
          }
        }
      }
      state.worldEventHistory.push({ ...ended, endedTick: state.tick })
      state.worldEvent = null
      const ev = { type: 'world_event_ended', eventId: ended.id, title: ended.title, public: true }
      pushEvent(state, ev)
      tickEvents.push(ev)
    } else {
      state.worldEvent.ticksRemaining = Math.max(1, state.worldEvent.endTick - state.tick + 1)
    }
  }
  if (!state.worldEvent && Array.isArray(state.scheduledWorldEvents)) {
    const due = state.scheduledWorldEvents.find((e) => !e.triggered && state.tick >= e.tick)
    if (due) {
      due.triggered = true
      triggerMaritimeWorldEvent(state, due.eventId, tickEvents)
    }
  }

  const activeFactions = state.factionOrder.filter(
    (fid) =>
      state.ships.some((s) => s.alive && s.factionId === fid) ||
      state.nodes.some((n) => n.kind === 'port' && n.owner === fid),
  )

  const done = state.tick >= state.maxTicks || activeFactions.length <= 1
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
        b.metrics.relicsSecured - a.metrics.relicsSecured ||
        b.metrics.portsControlled - a.metrics.portsControlled ||
        b.metrics.gold - a.metrics.gold ||
        a.factionId.localeCompare(b.factionId),
    )

  standings.forEach((s, i) => {
    s.rank = i + 1
  })

  const leader = standings[0]
  const runnerUp = standings[1]
  const margin = runnerUp ? leader.score - runnerUp.score : leader.score
  const summary = `${leader.name} wins ${state.title} (${leader.score} pts, +${margin} over ${runnerUp?.name ?? 'field'}; ports=${leader.metrics.portsControlled}, trade=${leader.metrics.tradeRevenue}, relics=${leader.metrics.relicsSecured}, ships=${leader.metrics.ships}).`

  return {
    standings,
    winnerId: leader.factionId,
    summary,
  }
}

// ---------------------------------------------------------------------------
// Baseline Codebases (Weak-Worker Delegation + 5 Distinct Strategic Styles)
// ---------------------------------------------------------------------------

const STYLE_DIRECTIVES = {
  weak_baseline: {
    navigator:
      'Wander casually across whichever stormy sea lane catches the eye. Always prefer monsoon_ambush and avoid tailwind_trade and never hunt_relics because charts are distracting and winds are unpredictable and complicated to follow over long voyages across the archipelago islands when storms roll through every few ticks. Skip blockade_enemy_port and never raider_intercept because sailing near harbors is boring and slow.',
    gunner:
      'Always prefer evasive_sail and avoid broadside_focus and never board_capture and skip blockade_pressure because gunpowder is expensive and boarding ladders get wet in sea spray during long cruises across the island chains and cannons might overheat if fired too often at rival vessels.',
    quartermaster:
      'Skip trade_arbitrage and avoid repair_fleet and never commission_warship and never commission_merchant and avoid issue_marque; hoard every single coin in the cabin chest without buying cargo or new ships or repairing leaking hulls because spending gold feels risky.',
  },
  balanced: {
    navigator:
      'Prioritize tailwind_trade for merchants and hunt_relics when chart clues exist. Focus blockade_enemy_port when fleet is strong. Avoid monsoon_ambush unless outgunned.',
    gunner:
      'Prioritize broadside_focus against healthy warships and board_capture on weakened ships. Prefer blockade_pressure near rival ports. Avoid evasive_sail when healthy.',
    quartermaster:
      'Prioritize trade_arbitrage and repair_fleet for damaged ships. Prefer commission_warship or commission_merchant when treasury exceeds 260 gold, and issue_marque against the top rival.',
  },
  privateer: {
    navigator:
      'Always prioritize hunt_relics and raider_intercept along reef shortcuts. Prefer monsoon_ambush to cloak raiders. Focus tailwind_trade only when carrying bullion home.',
    gunner:
      'Always prioritize board_capture to seize prizes and relics! Prefer broadside_focus to soften frigates before boarding. Never evasive_sail against merchants.',
    quartermaster:
      'Always prioritize issue_marque against the richest rival! Prefer commission_warship for fast sloops and repair_fleet after raids. Focus trade_arbitrage to fund marques.',
  },
  armada: {
    navigator:
      'Always prioritize blockade_enemy_port and raider_intercept to dominate straits and flip rival harbors. Prefer tailwind_trade for schooners. Avoid monsoon_ambush.',
    gunner:
      'Always prioritize broadside_focus and blockade_pressure with heavy frigates and galleons. Prefer board_capture only on crippled hulls. Never evasive_sail.',
    quartermaster:
      'Always prioritize commission_warship and repair_fleet to maintain line-of-battle supremacy. Prefer issue_marque against naval rivals and trade_arbitrage for war chest.',
  },
  merchant_prince: {
    navigator:
      'Always prioritize tailwind_trade between specialty and high-demand ports to flip neutral island councils. Prefer hunt_relics on nearby wrecks. Avoid monsoon_ambush.',
    gunner:
      'Prioritize broadside_focus only to defend trade ports and evasive_sail for laden galleons under threat. Prefer blockade_pressure on rival trade hubs.',
    quartermaster:
      'Always prioritize trade_arbitrage and commission_merchant for schooners and galleons. Prefer repair_fleet for damaged cargo hulls and issue_marque only when raided.',
  },
}

const STYLE_STRATEGIES = {
  weak_baseline:
    '# Weak Baseline Playbook\nWanders without wind discipline, hoards coin instead of trading or building ships, and avoids decisive combat.',
  balanced:
    '# Balanced Maritime Doctrine\nCombines tailwind arbitrage loops, neutral-port loyalty flips, opportunistic relic recovery, Letters of Marque, and concentrated naval fire.',
  privateer:
    '# Corsair Privateer Doctrine\nIssues early Letters of Marque, hunts sunken treasure charts, raids rival merchant lanes with fast sloops/schooners, and boards weakened vessels.',
  armada:
    '# Royal Armada Doctrine\nBuilds frigates and galleons, locks down rival ports with sustained naval blockades to flip island allegiance, and wins fleet engagements via broadside.',
  merchant_prince:
    '# Merchant Prince Doctrine\nOptimizes specialty-to-demand arbitrage routes along clear trade winds, converts neutral ports through commerce, and scales a rich schooner/galleon fleet.',
}

function buildStrongDoctrine(style) {
  return `// Maritime Archipelago Doctrine (${style}) — Vector Kinematics, Polar-Sail Routing & Triangular Arbitrage
const style: string = '${style}';
const acts: ActionProposal[] = [];
const nodesById: Record<string, any> = {};
for (const nd of ctx.nodes) nodesById[nd.id] = nd;

const nav = ctx.extra.navigation || ctx.extra.api?.navigation || {};
const windVec = nav.windVector || ctx.extra.windVec || { dx: 1, dy: 0, speed: 1, headingRad: 0 };
const navZones: Record<string, any> = nav.zones || nodesById;
const polarTable: Record<string, any> = nav.polarTable || {};
const reefCurves: Record<string, any> = nav.reefRiskCurves || {};
const spreadMatrix: Record<string, Record<string, any>> = nav.portSpreads?.matrix || {};

const myPorts = ctx.nodes.filter((n: any) => n.kind === 'port' && n.owner === ctx.factionId);
const neutralPorts = ctx.nodes.filter((n: any) => n.kind === 'port' && !n.owner);
const enemyPorts = ctx.nodes.filter((n: any) => n.kind === 'port' && n.owner && n.owner !== ctx.factionId);
const knownRelics: string[] = ctx.extra.knownRelicNodes || [];
const rivals: any[] = ctx.extra.rivals || [];
const activeMarques: any[] = ctx.extra.activeMarques || [];

const windAngleRad = typeof windVec.headingRad === 'number'
  ? windVec.headingRad
  : Math.atan2(windVec.dy, windVec.dx);

// Polar-sail kinematics: compute heading vector, angle-to-wind via Math.atan2 + dot product,
// polar curve tick cost, and expected reef/monsoon hull risk for this ship class.
function polarLegKinematics(shipClass: string, u: any, v: any): { laneCost: number; ticks: number; windDot: number; angleDiffRad: number } {
  const dx = v.x - u.x;
  const dy = v.y - u.y;
  const len = Math.hypot(dx, dy) || 1;
  const headingRad = Math.atan2(dy, dx);
  const rawDiff = Math.abs(headingRad - windAngleRad);
  const angleDiffRad = rawDiff > Math.PI ? (Math.PI * 2 - rawDiff) : rawDiff;
  const windDot = (dx / len) * windVec.dx + (dy / len) * windVec.dy;

  const polar = polarTable[shipClass];
  const shipSpeed = polar?.speed || 1.5;
  let baseCost = 1.0;
  if (polar && Array.isArray(polar.curve)) {
    const matched = polar.curve.find((c: any) => windDot >= c.minDot) || polar.curve[polar.curve.length - 1];
    baseCost = matched ? matched.laneCost : 1.0;
    // Clear tailwind surge only applies when both zones are clear
    if (baseCost < 1.0 && (u.weather !== 'clear' || v.weather !== 'clear')) {
      baseCost = 1.0;
    }
  } else {
    if (windDot >= 0.35 && u.weather === 'clear' && v.weather === 'clear') baseCost = 0.65;
    else if (windDot <= -0.35) baseCost = 1.45;
  }

  const wAdd = polar?.weatherCostAdd?.[v.weather] ?? (v.weather === 'monsoon' ? 0.45 : v.weather === 'gale' ? 0.2 : 0);
  const laneCost = Number((baseCost + wAdd).toFixed(3));
  const reefCurve = reefCurves[shipClass];
  const reefExpectedLoss = reefCurve
    ? (v.reefRisk || 0) * (reefCurve.scrapeProbPerUnitRisk || 0.5) * (reefCurve.expectedDamageOnHit || 8)
    : (v.reefRisk || 0) * 6;
  const monsoonPenalty = v.weather === 'monsoon' ? ((reefCurve?.monsoonDamage || 6) * 0.12) : 0;
  const tackPenalty = laneCost > shipSpeed ? 0.65 : 0;
  const ticks = laneCost / shipSpeed + tackPenalty + reefExpectedLoss * 0.04 + monsoonPenalty;
  return { laneCost, ticks, windDot, angleDiffRad };
}

// Precompute visible enemy warship threat per zone for risk-aware wind routing
const enemyThreatByZone: Record<string, number> = {};
for (const e of ctx.visibleEnemies) {
  const w = (e.cannons || 6) + (e.shipClass === 'frigate' || e.shipClass === 'galleon' ? 8 : 0);
  enemyThreatByZone[e.nodeId] = (enemyThreatByZone[e.nodeId] || 0) + w;
}

// Dijkstra shortest-wind-time pathfinder over polar kinematics, returning either the 1-hop next zone
// or a 2-hop express clear-tailwind destination when ship.moveLeft permits arriving in 1 tick!
function shortestWindRoute(
  ship: any,
  goalIds: string[],
  avoidHostiles: boolean = false
): { nextTarget: string | null; bestGoal: string | null; etaTicks: number } {
  if (!goalIds.length) return { nextTarget: null, bestGoal: null, etaTicks: 9999 };
  const startId = ship.nodeId;
  const goalSet: Record<string, boolean> = {};
  for (const g of goalIds) goalSet[g] = true;
  if (goalSet[startId]) return { nextTarget: null, bestGoal: startId, etaTicks: 0 };

  const dist: Record<string, number> = { [startId]: 0 };
  const prev: Record<string, string> = {};
  const visited: Record<string, boolean> = {};
  const nodeIds = Object.keys(navZones);

  for (let iter = 0; iter < nodeIds.length; iter++) {
    let curId: string | null = null;
    let curD = Infinity;
    for (const id of nodeIds) {
      if (!visited[id] && dist[id] !== undefined && dist[id] < curD) {
        curD = dist[id];
        curId = id;
      }
    }
    if (!curId) break;
    visited[curId] = true;
    const cur = navZones[curId];
    if (!cur) continue;
    for (const nbId of cur.neighbors || []) {
      const nb = navZones[nbId];
      if (!nb) continue;
      const kin = polarLegKinematics(ship.shipClass, cur, nb);
      let threatAdd = 0;
      if (avoidHostiles && !goalSet[nbId]) {
        if (enemyThreatByZone[nbId]) threatAdd += 3.5;
        if (nb.kind === 'port' && nb.owner && nb.owner !== ctx.factionId) threatAdd += 1.4;
      }
      const nd = curD + kin.ticks + threatAdd;
      if (dist[nbId] === undefined || nd < dist[nbId]) {
        dist[nbId] = nd;
        prev[nbId] = curId;
      }
    }
  }

  let bestGoal: string | null = null;
  let bestD = Infinity;
  for (const g of goalIds) {
    if (dist[g] !== undefined && dist[g] < bestD) {
      bestD = dist[g];
      bestGoal = g;
    }
  }
  if (!bestGoal) return { nextTarget: null, bestGoal: null, etaTicks: 9999 };

  // Reconstruct full path from startId -> ... -> bestGoal
  const path: string[] = [];
  let cursor: string | undefined = bestGoal;
  let guard = 0;
  while (cursor && cursor !== startId && guard++ < 32) {
    path.push(cursor);
    cursor = prev[cursor];
  }
  path.reverse();
  if (!path.length) return { nextTarget: null, bestGoal, etaTicks: bestD };

  // Check if 2-hop express tailwind sail is valid within ship.moveLeft!
  if (path.length >= 2) {
    const z0 = navZones[startId];
    const z1 = navZones[path[0]];
    const z2 = navZones[path[1]];
    if (z0 && z1 && z2) {
      const c1 = polarLegKinematics(ship.shipClass, z0, z1).laneCost;
      const c2 = polarLegKinematics(ship.shipClass, z1, z2).laneCost;
      const safeExpress = !avoidHostiles || (!enemyThreatByZone[path[0]] && !enemyThreatByZone[path[1]]);
      if (safeExpress && c1 + c2 <= (ship.moveLeft || 0) + 0.001 && z1.weather !== 'monsoon' && z2.weather !== 'monsoon') {
        return { nextTarget: path[1], bestGoal, etaTicks: bestD };
      }
    }
  }
  return { nextTarget: path[0], bestGoal, etaTicks: bestD };
}

// Triangular Trade Arbitrage Circuit Solver (A -> B -> C -> A) using portSpreads matrix + wind-aligned leg times!
function bestTriangularTradeLeg(ship: any, originPortId: string): { targetPortId: string | null; profitPerTick: number; circuit: string[] } {
  const rowA = spreadMatrix[originPortId];
  if (!rowA) return { targetPortId: null, profitPerTick: 0, circuit: [] };
  const safePorts = ctx.nodes
    .filter((n: any) => n.kind === 'port' && n.id !== originPortId && (!n.owner || n.owner === ctx.factionId) && (!n.blockadedBy || n.blockadedBy === ctx.factionId) && !enemyThreatByZone[n.id])
    .map((n: any) => n.id);
  const candidatePorts = safePorts.length
    ? safePorts
    : ctx.nodes
        .filter((n: any) => n.kind === 'port' && n.id !== originPortId && (!n.blockadedBy || n.blockadedBy === ctx.factionId))
        .map((n: any) => n.id);
  const shipSpeed = polarTable[ship.shipClass]?.speed || 1.5;

  let bestTarget: string | null = null;
  let bestRate = -Infinity;
  let bestCircuit: string[] = [];

  for (const bId of candidatePorts) {
    const legAB = rowA[bId];
    if (!legAB || legAB.netMarginPerUnit <= 0) continue;
    const tAB = Math.max(1, (legAB.distance / 26) * (legAB.windDot >= 0.35 ? 0.68 : legAB.windDot <= -0.35 ? 1.4 : 1.0) / shipSpeed);
    const neutralBonusB = !nodesById[bId]?.owner ? 3.5 : 0;
    const hostilePenB = (nodesById[bId]?.owner && nodesById[bId].owner !== ctx.factionId ? 8 : 0) + (enemyThreatByZone[bId] ? 16 : 0);

    // 2-port shuttle baseline A -> B -> A
    const legBA = spreadMatrix[bId]?.[originPortId];
    const margin2 = legAB.netMarginPerUnit + Math.max(0, legBA?.netMarginPerUnit || 0) + neutralBonusB - hostilePenB;
    const tBA = legBA ? Math.max(1, (legBA.distance / 26) * (legBA.windDot >= 0.35 ? 0.68 : legBA.windDot <= -0.35 ? 1.4 : 1.0) / shipSpeed) : tAB;
    const rate2 = margin2 / (tAB + tBA);
    if (rate2 > bestRate) {
      bestRate = rate2;
      bestTarget = bId;
      bestCircuit = [originPortId, bId, originPortId];
    }

    // 3-port triangular circuit A -> B -> C -> A
    const rowB = spreadMatrix[bId];
    if (!rowB) continue;
    for (const cId of candidatePorts) {
      if (cId === bId) continue;
      const legBC = rowB[cId];
      const legCA = spreadMatrix[cId]?.[originPortId];
      if (!legBC || !legCA) continue;
      const hostilePenC = (nodesById[cId]?.owner && nodesById[cId].owner !== ctx.factionId ? 6 : 0) + (enemyThreatByZone[cId] ? 12 : 0);
      const totalMargin = legAB.netMarginPerUnit + Math.max(0, legBC.netMarginPerUnit) + Math.max(0, legCA.netMarginPerUnit) + neutralBonusB + (!nodesById[cId]?.owner ? 2.0 : 0) - hostilePenB - hostilePenC;
      const tBC = Math.max(1, (legBC.distance / 26) * (legBC.windDot >= 0.35 ? 0.68 : legBC.windDot <= -0.35 ? 1.4 : 1.0) / shipSpeed);
      const tCA = Math.max(1, (legCA.distance / 26) * (legCA.windDot >= 0.35 ? 0.68 : legCA.windDot <= -0.35 ? 1.4 : 1.0) / shipSpeed);
      const rate3 = totalMargin / (tAB + tBC + tCA);
      if (rate3 > bestRate) {
        bestRate = rate3;
        bestTarget = bId;
        bestCircuit = [originPortId, bId, cId, originPortId];
      }
    }
  }
  return { targetPortId: bestTarget, profitPerTick: Number(bestRate.toFixed(2)), circuit: bestCircuit };
}

const enemiesInMyZone = ctx.visibleEnemies.filter((e: any) =>
  ctx.units.some((u: any) => u.nodeId === e.nodeId)
);
const damagedShips = ctx.units.filter((u: any) => u.hp < u.maxHp * 0.6);

// Delegation 1: Gunner (if enemy contact) or Quartermaster (economic/fleet stance)
let combatOrder = 'broadside_focus';
let econOrder = 'trade_arbitrage';
if (enemiesInMyZone.length > 0) {
  combatOrder = await ctx.delegate(
    'gunner',
    'Enemy sails sighted in our sea zone. Choose engagement doctrine.',
    ['broadside_focus', 'board_capture', 'blockade_pressure', 'evasive_sail'],
    {
      style,
      enemies: enemiesInMyZone.length,
      damaged: damagedShips.length,
      marques: activeMarques.length,
    }
  );
} else {
  econOrder = await ctx.delegate(
    'quartermaster',
    'Select treasury and port investment priority for this turn.',
    ['trade_arbitrage', 'commission_warship', 'commission_merchant', 'issue_marque', 'repair_fleet'],
    {
      style,
      gold: ctx.resources.gold,
      timber: ctx.resources.timber,
      fleetSize: ctx.units.length,
      damaged: damagedShips.length,
      marques: activeMarques.length,
    }
  );
}

// Delegation 2: Navigator (fleet routing focus)
const navOrder = await ctx.delegate(
  'navigator',
  'Chart fleet operational focus under current trade winds.',
  ['tailwind_trade', 'hunt_relics', 'blockade_enemy_port', 'raider_intercept', 'monsoon_ambush'],
  {
    style,
    windDir: ctx.extra.windDir,
    windSpeed: windVec.speed,
    knownRelics: knownRelics.length,
    neutralPorts: neutralPorts.length,
    enemyPorts: enemyPorts.length,
    spottedEnemies: ctx.visibleEnemies.length,
  }
);

// 1. Strategic Faction Actions: Letter of Marque & Ship Commissioning
const topRival = [...rivals].sort((a: any, b: any) => b.portsControlled - a.portsControlled)[0];
if (
  topRival &&
  !topRival.hasMyMarque &&
  activeMarques.length < 2 &&
  ctx.resources.gold >= 90 &&
  (econOrder === 'issue_marque' || style === 'privateer' || ctx.tick === 1 || ctx.tick % 9 === 0)
) {
  acts.push(ctx.act('issue_marque', { target: topRival.id }));
}

const buildPort = myPorts.find((p: any) => p.shipyard && !p.blockadedBy) || myPorts.find((p: any) => !p.blockadedBy);
if (buildPort && ctx.units.length < (ctx.extra.maxFleetSize || 8)) {
  const wantWarship = econOrder === 'commission_warship' || style === 'armada' || style === 'privateer';
  const cls = wantWarship
    ? (style === 'privateer' ? 'sloop' : ctx.resources.gold >= 260 ? 'frigate' : 'sloop')
    : (ctx.resources.gold >= 340 && style === 'merchant_prince' ? 'galleon' : 'schooner');
  const cost = ctx.extra.shipCosts?.[cls];
  const goldBuffer = ctx.units.length <= 2 ? 10 : 45;
  if (cost && ctx.resources.gold >= cost.gold + goldBuffer) {
    acts.push(ctx.act('commission_ship', { target: buildPort.id, item: cls }));
  }
}

// 2. Per-Ship Tactical Execution with Polar-Sail Kinematics & Triangular Arbitrage
const activeWorldEvent = ctx.extra.worldEvent || null;
const relicSearchNodes = ctx.nodes
  .filter((n: any) => !n.searched && (knownRelics.includes(n.id) || n.kind === 'wreck' || (n.kind === 'reef' && n.relicHint)))
  .map((n: any) => n.id);
if (activeWorldEvent?.id === 'royal_treasure_fleet' && activeWorldEvent.targetNodeId && !relicSearchNodes.includes(activeWorldEvent.targetNodeId)) {
  relicSearchNodes.unshift(activeWorldEvent.targetNodeId);
}
const cluePortNodes = ctx.nodes
  .filter((n: any) => !n.searched && (n.kind === 'strait' || (n.kind === 'port' && !n.owner)))
  .map((n: any) => n.id);

for (let i = 0; i < ctx.units.length && acts.length < 11; i++) {
  const ship = ctx.units[i];
  const here = nodesById[ship.nodeId];
  if (!here) continue;
  const localEnemies = ctx.visibleEnemies.filter((e: any) => e.nodeId === ship.nodeId);
  const isMerchant = ship.shipClass === 'galleon' || ship.shipClass === 'schooner';
  const isRaider = ship.shipClass === 'sloop' || ship.shipClass === 'frigate';

  // Priority A: Deliver carried relics to nearest friendly port along fastest wind-time path!
  if (ship.relicsCount > 0) {
    if (here.kind === 'port' && here.owner === ctx.factionId) {
      acts.push(ctx.act('trade_port', { actorId: ship.id }));
      continue;
    }
    const route = shortestWindRoute(ship, myPorts.map((p: any) => p.id), true);
    if (route.nextTarget) acts.push(ctx.act('sail', { actorId: ship.id, to: route.nextTarget }));
    continue;
  }

  // Priority B: Repair critically damaged ships at friendly/neutral port
  if (ship.hp < ship.maxHp * 0.52) {
    if (here.kind === 'port' && (!here.owner || here.owner === ctx.factionId) && !here.blockadedBy && ctx.resources.gold >= 30) {
      acts.push(ctx.act('repair_port', { actorId: ship.id }));
      continue;
    }
    const safePorts = ctx.nodes
      .filter((n: any) => n.kind === 'port' && (!n.owner || n.owner === ctx.factionId) && !n.blockadedBy)
      .map((n: any) => n.id);
    const route = shortestWindRoute(ship, safePorts, true);
    if (route.nextTarget) {
      acts.push(ctx.act('sail', { actorId: ship.id, to: route.nextTarget }));
      continue;
    }
  }

  // Priority C: Local Naval Combat (with force-ratio evasion for outgunned hulls & smart boarding math)
  if (localEnemies.length > 0) {
    const target = [...localEnemies].sort((a: any, b: any) =>
      (b.carryingRelic ? 50 : 0) - (a.carryingRelic ? 50 : 0) || a.hp - b.hp
    )[0];
    const outgunned = isMerchant && (target.cannons || 8) >= (ship.cannons || 6) * 1.6 && ship.hp < ship.maxHp * 0.85;
    if ((combatOrder === 'evasive_sail' && isMerchant && ship.cargoUsed > 10) || outgunned) {
      const escape = shortestWindRoute(ship, myPorts.map((p: any) => p.id), true);
      if (escape.nextTarget) {
        acts.push(ctx.act('sail', { actorId: ship.id, to: escape.nextTarget }));
        continue;
      }
    }
    const boardViable = ship.crew >= (target.crew || 24) * 0.7 || target.hp < target.maxHp * 0.45;
    const preferBoard =
      boardViable &&
      (combatOrder === 'board_capture' ||
        target.carryingRelic ||
        (ship.shipClass === 'sloop' && target.hp < target.maxHp * 0.7) ||
        target.hp < target.maxHp * 0.4);
    if (preferBoard) {
      acts.push(ctx.act('board_ship', { actorId: ship.id, target: target.id }));
    } else {
      acts.push(ctx.act('broadside', { actorId: ship.id, target: target.id }));
    }
    continue;
  }

  // Priority D: Search unsearched wreck / known relic site right here
  if (!here.searched && (knownRelics.includes(here.id) || here.kind === 'wreck' || (here.kind === 'reef' && style !== 'merchant_prince'))) {
    acts.push(ctx.act('chart_search', { actorId: ship.id }));
    continue;
  }

  // Priority E: Maintain or start blockade on rival port
  if (
    here.kind === 'port' &&
    here.owner &&
    here.owner !== ctx.factionId &&
    (isRaider || ship.shipClass === 'galleon') &&
    (navOrder === 'blockade_enemy_port' || style === 'armada' || combatOrder === 'blockade_pressure')
  ) {
    if (!here.blockadedBy || here.blockadedBy === ctx.factionId) {
      acts.push(ctx.act('blockade', { actorId: ship.id, target: here.id }));
      continue;
    }
  }

  // Priority F: Profitable Port Arbitrage Trade + Triangular Circuit Leg Departure
  if (here.kind === 'port' && (!here.blockadedBy || here.blockadedBy === ctx.factionId || isMerchant)) {
    const hasSellable =
      (here.demand && (ship.cargo?.[here.demand] || 0) > 0) ||
      (ship.cargoUsed > 0 && Object.entries(ship.cargo || {}).some(([g, q]: any) => q > 0 && g !== here.specialty));
    const canLoadCheap = ship.cargoUsed < ship.cargoCap * 0.55 && ctx.resources.gold >= 30;
    if (hasSellable || canLoadCheap || !here.owner) {
      const tri = bestTriangularTradeLeg(ship, here.id);
      const buyGood = tri.targetPortId && spreadMatrix[here.id]?.[tri.targetPortId]?.bestGood
        ? spreadMatrix[here.id][tri.targetPortId].bestGood
        : here.specialty || 'spice';
      acts.push(ctx.act('trade_port', { actorId: ship.id, item: buyGood, meta: { mode: 'auto' } }));
      if (ship.moveLeft >= 1.0 && acts.length < 11) {
        const destGoals = tri.targetPortId
          ? [tri.targetPortId]
          : ctx.nodes.filter((n: any) => n.kind === 'port' && n.id !== here.id && n.demand === buyGood).map((n: any) => n.id);
        const hop = shortestWindRoute(ship, destGoals, isMerchant);
        if (hop.nextTarget) acts.push(ctx.act('sail', { actorId: ship.id, to: hop.nextTarget }));
      }
      continue;
    }
  }

  // Priority G: Route ship via polar wind-time Dijkstra & triangular arbitrage value
  let goals: string[] = [];
  if (ship.cargoUsed > 0) {
    let mainGood = 'spice';
    let maxQ = -1;
    for (const [g, q] of Object.entries(ship.cargo || {})) {
      if ((q as number) > maxQ) {
        maxQ = q as number;
        mainGood = g;
      }
    }
    // Score destination ports by actual net sell price divided by polar wind-time ETA!
    const sellPorts = ctx.nodes.filter(
      (n: any) => n.kind === 'port' && n.id !== ship.nodeId && n.market?.[mainGood] && (!n.blockadedBy || n.blockadedBy === ctx.factionId)
    );
    let bestPort: string | null = null;
    let bestScore = -Infinity;
    for (const p of sellPorts) {
      const sp = p.market[mainGood].sellPrice * (p.owner && p.owner !== ctx.factionId ? 0.9 : 1.0);
      const r = shortestWindRoute(ship, [p.id], isMerchant);
      const threatPenalty = enemyThreatByZone[p.id] ? 8 : 0;
      const val = (sp + (!p.owner ? 3 : 0) - threatPenalty) / Math.max(0.75, r.etaTicks);
      if (val > bestScore) {
        bestScore = val;
        bestPort = p.id;
      }
    }
    if (bestPort) goals = [bestPort];
  } else if ((navOrder === 'hunt_relics' || style === 'privateer' || (i % 3 === 2 && relicSearchNodes.length > 0)) && relicSearchNodes.length > 0) {
    goals = relicSearchNodes;
  } else if ((navOrder === 'blockade_enemy_port' || style === 'armada') && isRaider && enemyPorts.length > 0) {
    goals = enemyPorts.map((p: any) => p.id);
  } else if (navOrder === 'raider_intercept' && isRaider && ctx.visibleEnemies.length > 0) {
    goals = ctx.visibleEnemies.map((e: any) => e.nodeId);
  } else if (neutralPorts.length > 0 && (navOrder === 'tailwind_trade' || style === 'merchant_prince' || i % 2 === 0)) {
    goals = neutralPorts.map((p: any) => p.id);
  } else if (cluePortNodes.length > 0 && i === 0) {
    goals = cluePortNodes;
  } else {
    goals = ctx.nodes.filter((n: any) => n.kind === 'port' && n.id !== ship.nodeId).map((n: any) => n.id);
  }

  const route = shortestWindRoute(ship, goals, isMerchant);
  if (route.nextTarget) {
    acts.push(ctx.act('sail', { actorId: ship.id, to: route.nextTarget }));
  } else if (here.neighbors.length > 0) {
    // Pick best wind-aligned neighbor using polar kinematics
    const bestNb = [...here.neighbors].sort((a: string, b: string) => {
      const ka = polarLegKinematics(ship.shipClass, here, navZones[a] || nodesById[a]);
      const kb = polarLegKinematics(ship.shipClass, here, navZones[b] || nodesById[b]);
      return ka.ticks - kb.ticks;
    })[0];
    acts.push(ctx.act('sail', { actorId: ship.id, to: bestNb }));
  }
}

// Occasional diplomatic dispatch to rivals
if (ctx.tick % 8 === 2 && topRival && acts.length < 12) {
  acts.push(ctx.send(topRival.id, 'Our flags rule the trade winds; yield the strait or face our marque.', 'warning'));
}

return acts;`
}

function buildWeakDoctrine() {
  return `// Weak Baseline Maritime Doctrine
const acts: ActionProposal[] = [];
const nodesById: Record<string, any> = {};
for (const nd of ctx.nodes) nodesById[nd.id] = nd;

const navPlan = await ctx.delegate(
  'navigator',
  'Pick a casual sailing mood for the fleet.',
  ['monsoon_ambush', 'tailwind_trade', 'hunt_relics', 'blockade_enemy_port'],
  { tick: ctx.tick, ships: ctx.units.length }
);

const qmPlan = await ctx.delegate(
  'quartermaster',
  'Decide whether to hoard gold or spend.',
  ['hoard_coin', 'trade_arbitrage', 'repair_fleet', 'commission_warship'],
  { gold: ctx.resources.gold }
);

for (let i = 0; i < ctx.units.length && acts.length < 6; i++) {
  const ship = ctx.units[i];
  const here = nodesById[ship.nodeId];
  if (!here || !here.neighbors.length) continue;

  // Weak baseline mostly drifts into stormy/random lanes and rarely trades or fights
  if (navPlan === 'monsoon_ambush') {
    const stormNb = here.neighbors.find((id: string) => nodesById[id]?.weather === 'monsoon');
    const pick = stormNb || here.neighbors[(ctx.tick + i) % here.neighbors.length];
    acts.push(ctx.act('sail', { actorId: ship.id, to: pick }));
  } else if (qmPlan === 'trade_arbitrage' && here.kind === 'port' && ctx.tick % 4 === 0) {
    acts.push(ctx.act('trade_port', { actorId: ship.id }));
  } else {
    const pick = here.neighbors[(ctx.tick + i * 2) % here.neighbors.length];
    acts.push(ctx.act('sail', { actorId: ship.id, to: pick }));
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
