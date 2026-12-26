// Exact Hex-Grid 4X Strategy & Living Diplomacy World Engine for Verdant Crown.
// Deterministic 14x10 odd-r hex continent, 6 biomes, 4 competing kingdoms, resources,
// True 4-Season World Cycle (Spring/Summer/Autumn/Winter), 6 Royal Technologies,
// 3 Race-to-Build World Wonders, Independent Free Cities & Mercenary Bands,
// Sovereign Grudge Memory & Unsolicited Emissaries, armies & siege combat,
// cities & upgrades, trade caravans, diplomatic treaties, espionage, and Crown Point victory.

export const COLS = 14
export const ROWS = 10
export const MAX_SEASONS = 20
export const VICTORY_CROWN_POINTS = 120

export const SEASON_NAMES = ['Spring', 'Summer', 'Autumn', 'Winter']

export const SEASON_RULES = {
  Spring: 'River floods nourish valleys (+40% Grain yield & +2 City repair).',
  Summer: 'Open campaigning (+1 Army movement & +10% attack on Plains/Ruins).',
  Autumn: 'Golden harvest & trade winds (+45% Caravan Gold & +5 Gold per Trade Pact).',
  Winter: 'Snow freezes mountain passes & unsupplied armies suffer -4 attrition.',
}

export const KINGDOM_META = {
  aurelia: {
    id: 'aurelia',
    name: 'House Aurelia',
    sovereign: 'Lord/Lady Regent & Grand Vizier Seraphina',
    archetype: 'Balanced Crown Contender',
    temperament: 'Diplomatic yet resolute; commands through programmable Grand Vizier and Field Marshal doctrines.',
    color: '#24b47e',
    accent: '#e9c46a',
    banner: 'Emerald & Gold',
    isPlayer: true,
  },
  ironhold: {
    id: 'ironhold',
    name: 'Ironhold Marches',
    sovereign: 'High Marshal Vorak Ironhand',
    archetype: 'Militaristic Fortress Expansionist',
    temperament: 'Respects steel, mountain citadels, and credible strength; despises weakness and broken oaths.',
    color: '#d94848',
    accent: '#fca5a5',
    banner: 'Crimson & Iron',
    isPlayer: false,
  },
  azure: {
    id: 'azure',
    name: 'Azure League',
    sovereign: 'Doge Calista Vane',
    archetype: 'Maritime Merchant & Spy Network',
    temperament: 'Shrewd, calculating, loves profitable Trade Pacts and Caravans, gathers intelligence, and strikes opportunistically.',
    color: '#3b82f6',
    accent: '#93c5fd',
    banner: 'Sapphire & Pearl',
    isPlayer: false,
  },
  sylvan: {
    id: 'sylvan',
    name: 'Sylvan Pact',
    sovereign: 'Archwarden Thaelen Mossbough',
    archetype: 'Defensive Alliance-Builder & Relic Seeker',
    temperament: 'Guards Ancient Ruins, values Non-Aggression and Alliances, retaliates fiercely if betrayed or invaded.',
    color: '#a855f7',
    accent: '#5eead4',
    banner: 'Violet & Teal',
    isPlayer: false,
  },
}

export const KINGDOM_IDS = ['aurelia', 'ironhold', 'azure', 'sylvan']
export const RIVAL_IDS = ['ironhold', 'azure', 'sylvan']

export const BIOME_STATS = {
  plains: { passable: true, defenseBonus: 0, yieldGold: 3, yieldGrain: 4, yieldIron: 1, label: 'Emerald Plains' },
  forest: { passable: true, defenseBonus: 0.25, yieldGold: 2, yieldGrain: 3, yieldIron: 1, label: 'Ancient Forest' },
  hills: { passable: true, defenseBonus: 0.35, yieldGold: 2, yieldGrain: 1, yieldIron: 4, label: 'Highland Hills' },
  mountain: { passable: false, defenseBonus: 0.6, yieldGold: 0, yieldGrain: 0, yieldIron: 2, label: 'Alpine Peaks' },
  water: { passable: false, defenseBonus: 0, yieldGold: 2, yieldGrain: 1, yieldIron: 0, label: 'Sapphire Waters' },
  ruins: { passable: true, defenseBonus: 0.15, yieldGold: 4, yieldGrain: 1, yieldIron: 2, label: 'Ancient Ruins' },
}

export const UNIT_STATS = {
  scout: {
    kind: 'scout',
    name: 'Ranger Scout',
    gold: 25,
    grain: 10,
    iron: 0,
    strength: 13,
    maxMoves: 2,
    defenseBonus: 0.05,
  },
  warden: {
    kind: 'warden',
    name: 'Shield Warden',
    gold: 35,
    grain: 15,
    iron: 10,
    strength: 21,
    maxMoves: 1,
    defenseBonus: 0.22,
  },
  knight: {
    kind: 'knight',
    name: 'Crown Lancer',
    gold: 50,
    grain: 20,
    iron: 20,
    strength: 30,
    maxMoves: 2,
    defenseBonus: 0.08,
  },
  mercenary: {
    kind: 'mercenary',
    name: 'Free Company',
    gold: 65,
    grain: 0,
    iron: 0,
    strength: 26,
    maxMoves: 2,
    defenseBonus: 0.12,
  },
}

export const MERCENARY_BASE_COST = 65

export const BUILDING_STATS = {
  granary: {
    kind: 'granary',
    name: 'Royal Granary',
    gold: 30,
    iron: 0,
    grainYield: 12,
    goldYield: 0,
    ironYield: 0,
    influenceYield: 0,
    defenseBonus: 0.05,
    hpBonus: 12,
    crownPoints: 2,
  },
  foundry: {
    kind: 'foundry',
    name: 'Iron Foundry',
    gold: 35,
    iron: 0,
    grainYield: 0,
    goldYield: 2,
    ironYield: 12,
    influenceYield: 0,
    defenseBonus: 0.05,
    hpBonus: 6,
    crownPoints: 2,
  },
  citadel: {
    kind: 'citadel',
    name: 'Stone Citadel',
    gold: 45,
    iron: 15,
    grainYield: 0,
    goldYield: 0,
    ironYield: 0,
    influenceYield: 2,
    defenseBonus: 0.45,
    hpBonus: 35,
    crownPoints: 6,
  },
  embassy: {
    kind: 'embassy',
    name: 'Grand Embassy',
    gold: 40,
    iron: 0,
    grainYield: 0,
    goldYield: 8,
    ironYield: 0,
    influenceYield: 12,
    defenseBonus: 0,
    hpBonus: 5,
    crownPoints: 5,
  },
}

export const TECH_CATALOG = {
  ironcraft: {
    id: 'ironcraft',
    name: 'Ironcraft',
    gold: 45,
    influence: 15,
    crownPoints: 6,
    icon: '⚒',
    effect: '+5 Strength to newly raised units & +3 Iron/season from hills and Foundries.',
  },
  cartography: {
    id: 'cartography',
    name: 'Cartography',
    gold: 40,
    influence: 20,
    crownPoints: 6,
    icon: '🧭',
    effect: '+1 Max Movement to all armies & halves Winter attrition.',
  },
  guild_banking: {
    id: 'guild_banking',
    name: 'Guild Banking',
    gold: 50,
    influence: 20,
    crownPoints: 6,
    icon: '⚖',
    effect: '+35% Caravan Gold, +10 Gold/season dividend, & +6 Gold per Trade Pact.',
  },
  siegecraft: {
    id: 'siegecraft',
    name: 'Siegecraft',
    gold: 55,
    influence: 20,
    crownPoints: 6,
    icon: '☄',
    effect: '+45% Siege Damage against enemy & neutral cities with trebuchet volleys.',
  },
  spycraft: {
    id: 'spycraft',
    name: 'Spycraft',
    gold: 40,
    influence: 25,
    crownPoints: 6,
    icon: '👁',
    effect: '-40% Espionage costs, 8-season intel duration, & +50% Sabotage impact.',
  },
  grand_concord: {
    id: 'grand_concord',
    name: 'Grand Concord',
    gold: 55,
    influence: 35,
    crownPoints: 8,
    icon: '🕊',
    effect: '+10 Influence/season, +15 rival relations, -50% Free City sway cost, & +6 CP per Pact/Alliance.',
  },
}

export const TECH_IDS = Object.keys(TECH_CATALOG)

export const WONDER_CATALOG = {
  sunspire_observatory: {
    id: 'sunspire_observatory',
    name: 'Sunspire Observatory',
    gold: 95,
    iron: 20,
    influence: 25,
    crownPoints: 20,
    icon: '☀',
    effect: '+12 Influence/season, permanent sight into all rival doctrines, & +6 CP per Relic.',
  },
  ironclad_citadel: {
    id: 'ironclad_citadel',
    name: 'Ironclad Citadel',
    gold: 90,
    iron: 45,
    influence: 15,
    crownPoints: 22,
    icon: '♜',
    effect: '+55 Host City HP, +35% City Defense, & +4 Strength to all kingdom armies.',
  },
  grand_bazaar: {
    id: 'grand_bazaar',
    name: 'Grand Bazaar of Aurelia',
    gold: 105,
    iron: 15,
    influence: 20,
    crownPoints: 20,
    icon: '❖',
    effect: '+22 Gold/season, +50% Caravan payouts, & -30% Mercenary hire cost.',
  },
}

export const WONDER_IDS = Object.keys(WONDER_CATALOG)

export const SPY_COSTS = {
  scout: { gold: 15, influence: 10 },
  sabotage: { gold: 30, influence: 15 },
}

export const CARAVAN_COST = { gold: 15 }
export const SECRET_PACT_COST = { influence: 12 }

export const AUCTION_CATALOG = [
  {
    id: 'crown_relic',
    kind: 'relic',
    name: 'Scepter of the Emerald Dawn',
    description: 'Legendary Relic: +1 Relic (+14 CP, +20 with Sunspire) & +12 Influence immediately.',
    reserveGold: 45,
    estimatedValueGold: 85,
    crownPoints: 14,
  },
  {
    id: 'master_engineer',
    kind: 'engineer',
    name: 'Guildmaster Orin (Master Engineer)',
    description: '+8 CP, +20 Max HP & repair to all owned cities, and permanent +25% siege power.',
    reserveGold: 40,
    estimatedValueGold: 75,
    crownPoints: 8,
  },
  {
    id: 'veteran_legion',
    kind: 'legion',
    name: 'The Gilded Vanguard (Veteran Legion)',
    description: '+6 CP & deploys an elite Strength 36 Veteran Mercenary Legion ready to march.',
    reserveGold: 50,
    estimatedValueGold: 90,
    crownPoints: 6,
  },
  {
    id: 'imperial_charter',
    kind: 'relic',
    name: 'Signet of the High Crown',
    description: 'Imperial Relic: +1 Relic (+14 CP, +20 with Sunspire) & +20 Influence immediately.',
    reserveGold: 55,
    estimatedValueGold: 100,
    crownPoints: 14,
  },
]

export const CONGRESS_CATALOG = {
  embargo_leader: {
    id: 'embargo_leader',
    name: 'Embargo Leader',
    description: 'Blocks foreign Trade Caravans with the Continental Leader and halves their treaty gold income for 4 seasons.',
  },
  open_trade_charter: {
    id: 'open_trade_charter',
    name: 'Open Trade Charter',
    description: 'Opens Trade Caravans to all non-war kingdoms without a Trade Pact and boosts Caravan payouts by +30%.',
  },
  winter_relief_compact: {
    id: 'winter_relief_compact',
    name: 'Winter Relief Compact',
    description: 'Halves Winter frost attrition across the continent and grants +12 Grain & +4 City HP repair per season.',
  },
  demilitarize_passes: {
    id: 'demilitarize_passes',
    name: 'Demilitarize Passes',
    description: 'Cuts attack power on mountain passes by -35%, fines war declarations -15 Influence, and awards +6 Influence/season for peace.',
  },
}

export const CONGRESS_DECREE_IDS = Object.keys(CONGRESS_CATALOG)

export const SEASONAL_EVENTS = [
  { id: 'crown_summons', name: 'The Verdant Summons', effect: 'All kingdoms begin with full spring stores and open banners.' },
  { id: 'bountiful_harvest', name: 'Bountiful Harvest', effect: '+14 Grain and +10 Gold to every kingdom.' },
  { id: 'iron_vein', name: 'Highland Iron Vein', effect: '+12 Iron to every kingdom controlling highland hills or Foundries.' },
  { id: 'mountain_frost', name: 'Alpine Frost', effect: 'Hills and Forests grant +15% extra defense this season.' },
  { id: 'relic_awakening', name: 'Relic Awakening', effect: 'Ancient Ruins pulse with emerald power: +8 Influence per claimed Relic.' },
  { id: 'grand_fair', name: 'Continental Grand Fair', effect: 'Trade Caravans and Trade Pacts yield +50% bonus Gold this season.' },
  { id: 'border_raiders', name: 'Border Raiders', effect: 'Unwalled frontier cities suffer -5 HP unless garrisoned by an army.' },
  { id: 'diplomatic_conclave', name: 'Emerald Conclave', effect: 'Every Non-Aggression, Trade Pact, or Alliance grants +8 Influence.' },
]

// Exact odd-r offset <-> cube hex math
export function hexKey(q, r) {
  return `${q},${r}`
}

export function inBounds(q, r) {
  return Number.isInteger(q) && Number.isInteger(r) && q >= 0 && q < COLS && r >= 0 && r < ROWS
}

export function offsetToCube(q, r) {
  const x = q - ((r - (r & 1)) >> 1)
  const z = r
  const y = -x - z
  return { x, y, z }
}

export function hexDist(q1, r1, q2, r2) {
  const a = offsetToCube(q1, r1)
  const b = offsetToCube(q2, r2)
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.z - b.z))
}

const EVEN_R_DIRS = [
  [+1, 0],
  [0, -1],
  [-1, -1],
  [-1, 0],
  [-1, +1],
  [0, +1],
]
const ODD_R_DIRS = [
  [+1, 0],
  [+1, -1],
  [0, -1],
  [-1, 0],
  [0, +1],
  [+1, +1],
]

export function hexNeighbors(q, r) {
  const dirs = (r & 1) === 1 ? ODD_R_DIRS : EVEN_R_DIRS
  const out = []
  for (const [dq, dr] of dirs) {
    const nq = q + dq
    const nr = r + dr
    if (inBounds(nq, nr)) out.push({ q: nq, r: nr })
  }
  return out
}

export function getSeasonName(season) {
  return SEASON_NAMES[((season - 1) % 4 + 4) % 4]
}

export function treatyKey(a, b) {
  return a < b ? `${a}:${b}` : `${b}:${a}`
}

export function getTreaty(world, a, b) {
  if (a === b) return { a, b, kind: 'alliance', sinceSeason: 1 }
  return world.treaties[treatyKey(a, b)] || { a, b, kind: 'none', sinceSeason: 1 }
}

export function addGrudge(world, rivalId, text) {
  const k = world.kingdoms[rivalId]
  if (!k || !text) return
  if (!k.memory) {
    k.memory = { brokenTreaties: [], borderProvocations: 0, grudges: [], citiesLostTo: {} }
  }
  const clean = String(text).trim().slice(0, 96)
  if (!k.memory.grudges.includes(clean)) {
    k.memory.grudges.unshift(clean)
    if (k.memory.grudges.length > 8) k.memory.grudges.length = 8
  }
}

export function setTreaty(world, a, b, kind, { brokenBy = null } = {}) {
  const key = treatyKey(a, b)
  const prev = world.treaties[key] || { a: a < b ? a : b, b: a < b ? b : a, kind: 'none', sinceSeason: 1 }
  const wasPeaceful = ['non_aggression', 'trade_pact', 'alliance'].includes(prev.kind)
  if (wasPeaceful && kind === 'war' && brokenBy) {
    const victim = brokenBy === a ? b : a
    if (world.kingdoms[victim]) {
      world.kingdoms[victim].betrayedBy[brokenBy] = true
      world.kingdoms[victim].relations[brokenBy] = clamp((world.kingdoms[victim].relations[brokenBy] ?? 0) - 40, -100, 100)
      if (!world.kingdoms[victim].memory) {
        world.kingdoms[victim].memory = { brokenTreaties: [], borderProvocations: 0, grudges: [], citiesLostTo: {} }
      }
      world.kingdoms[victim].memory.brokenTreaties.push({
        season: world.season,
        by: brokenBy,
        treatyKind: prev.kind,
      })
      addGrudge(
        world,
        victim,
        `${KINGDOM_META[brokenBy]?.name || brokenBy} shattered our ${prev.kind.replace('_', ' ')} in Season ${world.season}`,
      )
      queueAdaptation(world, victim, `Betrayed by ${KINGDOM_META[brokenBy]?.name || brokenBy} (broke ${prev.kind})`)
    }
    if (world.kingdoms[brokenBy]) {
      const congressPenalty = getActiveDecree(world)?.decreeId === 'demilitarize_passes' ? 15 : 0
      world.kingdoms[brokenBy].influence = Math.max(0, world.kingdoms[brokenBy].influence - 20 - congressPenalty)
    }
  } else if (kind === 'war' && prev.kind !== 'war' && brokenBy && getActiveDecree(world)?.decreeId === 'demilitarize_passes') {
    if (world.kingdoms[brokenBy]) {
      world.kingdoms[brokenBy].influence = Math.max(0, world.kingdoms[brokenBy].influence - 15)
    }
  }
  world.treaties[key] = {
    a: a < b ? a : b,
    b: a < b ? b : a,
    kind,
    sinceSeason: world.season,
  }
  return world.treaties[key]
}

export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v))
}

function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function queueAdaptation(world, rivalId, reason) {
  if (!RIVAL_IDS.includes(rivalId)) return
  if (!world.pendingAdaptations.some((p) => p.rivalId === rivalId)) {
    world.pendingAdaptations.push({ rivalId, reason, season: world.season })
  }
}

export function mercenaryCostFor(world, kingdomId) {
  const k = world.kingdoms[kingdomId]
  return k?.wonders?.includes('grand_bazaar') ? Math.round(MERCENARY_BASE_COST * 0.7) : MERCENARY_BASE_COST
}

export function spyCostFor(world, kingdomId, spyKind) {
  const base = SPY_COSTS[spyKind === 'sabotage' ? 'sabotage' : 'scout']
  const hasSpycraft = world.kingdoms[kingdomId]?.techs?.includes('spycraft')
  if (!hasSpycraft) return { ...base }
  return {
    gold: Math.round(base.gold * 0.6),
    influence: Math.round(base.influence * 0.6),
  }
}

export function freeCitySwayCost(world, kingdomId, city) {
  const k = world.kingdoms[kingdomId]
  let gold = 20
  let influence = k?.techs?.includes('grand_concord') ? 18 : 35
  const nearArmy = world.armies.some((a) => a.ownerId === kingdomId && hexDist(a.q, a.r, city.q, city.r) <= 2)
  const nearTile = hexNeighbors(city.q, city.r).some((n) => getHex(world, n.q, n.r)?.ownerId === kingdomId)
  if (nearArmy || nearTile) influence = Math.max(12, influence - 8)
  return { gold, influence }
}

export function isMountainPassTile(world, tile) {
  if (!tile || tile.biome !== 'hills') return false
  const city = getCityAt(world, tile.q, tile.r)
  if (city?.isCapital) return false
  return hexNeighbors(tile.q, tile.r).some((n) => getHex(world, n.q, n.r)?.biome === 'mountain')
}

export function applySeasonalMapState(world) {
  const seasonName = getSeasonName(world.season)
  const isWinter = seasonName === 'Winter'
  for (const tile of world.hexes) {
    const pass = isMountainPassTile(world, tile)
    tile.frozenPass = isWinter && pass
    tile.passable = BIOME_STATS[tile.biome].passable && !tile.frozenPass
  }
  return { seasonName, isWinter }
}

export function isArmySupplied(world, army) {
  const myCities = world.cities.filter((c) => c.ownerId === army.ownerId)
  if (myCities.some((c) => hexDist(army.q, army.r, c.q, c.r) <= 1)) return true
  // Also supplied if standing in an allied city
  const cityHere = getCityAt(world, army.q, army.r)
  if (cityHere && cityHere.ownerId && getTreaty(world, army.ownerId, cityHere.ownerId).kind === 'alliance') return true
  return false
}

// Handcrafted + seed-enriched 14x10 continental terrain map.
// Legend: W=water, M=mountain, H=hills, F=forest, P=plains, R=ruins
const BASE_MAP = [
  'W H H H F P P P F F F H H W',
  'H H H H H F R F F F F F H W',
  'H H H H H F P P F F F F F W',
  'W H H P H F P F P F P F R W',
  'W M M H M P M P R F H M M W',
  'W P P P P R P M F P H M M W',
  'W R P P P P P P F P P P P W',
  'W P P P P F P P P P P P P W',
  'W P P P P P W W R P P P W W',
  'W W P P P W W W W P P W W W',
]

const CHAR_TO_BIOME = {
  W: 'water',
  M: 'mountain',
  H: 'hills',
  F: 'forest',
  P: 'plains',
  R: 'ruins',
}

export function createWorld(seed = 2026) {
  const rng = mulberry32(seed)
  const hexes = []
  const hexByKey = new Map()

  for (let r = 0; r < ROWS; r++) {
    const rowTokens = BASE_MAP[r].trim().split(/\s+/)
    for (let q = 0; q < COLS; q++) {
      let biome = CHAR_TO_BIOME[rowTokens[q]] || 'plains'
      const isProtected =
        biome === 'water' ||
        biome === 'mountain' ||
        biome === 'ruins' ||
        (q === 2 && (r === 1 || r === 7)) ||
        (q === 11 && (r === 1 || r === 7)) ||
        (q === 3 && r === 4) ||
        (q === 10 && r === 5) ||
        (q === 6 && r === 6) ||
        (q === 7 && r === 3)
      if (!isProtected && rng() < 0.14) {
        if (biome === 'plains') biome = rng() < 0.65 ? 'forest' : 'hills'
        else if (biome === 'forest') biome = 'plains'
      }
      const stats = BIOME_STATS[biome]
      const tile = {
        q,
        r,
        biome,
        ownerId: null,
        passable: stats.passable,
        frozenPass: false,
        hasRelic: biome === 'ruins',
        relicClaimed: false,
        relicName: biome === 'ruins' ? ruinNameAt(q, r) : null,
        cityId: null,
        armyId: null,
        defenseBonus: stats.defenseBonus,
        yieldGold: stats.yieldGold,
        yieldGrain: stats.yieldGrain,
        yieldIron: stats.yieldIron,
        variant: Math.floor(rng() * 1000),
      }
      hexes.push(tile)
      hexByKey.set(hexKey(q, r), tile)
    }
  }

  const cities = [
    // House Aurelia (SW)
    makeCity('aurelia-cap', 'Aurelia Spire', 'aurelia', 2, 7, true, ['granary']),
    makeCity('aurelia-sun', 'Sunmeadow', 'aurelia', 4, 8, false, []),
    // Ironhold Marches (NW)
    makeCity('ironhold-cap', 'Ironhold Bastion', 'ironhold', 2, 1, true, ['foundry']),
    makeCity('ironhold-crag', 'Cragwatch', 'ironhold', 4, 2, false, []),
    // Azure League (SE)
    makeCity('azure-cap', 'Port Azura', 'azure', 11, 7, true, ['embassy']),
    makeCity('azure-quay', 'Gilded Quay', 'azure', 9, 8, false, []),
    // Sylvan Pact (NE)
    makeCity('sylvan-cap', 'Thornhaven', 'sylvan', 11, 1, true, ['granary']),
    makeCity('sylvan-leaf', 'Elderleaf', 'sylvan', 9, 2, false, []),
    // 4 Independent Free Cities
    makeCity('free-highpass', 'Highpass Keep', null, 3, 4, false, [], 22),
    makeCity('free-riverford', 'Riverford', null, 6, 6, false, [], 22),
    makeCity('free-oakhaven', 'Oakhaven', null, 7, 3, false, [], 22),
    makeCity('free-amber', 'Ambercross', null, 10, 5, false, [], 22),
  ]

  for (const city of cities) {
    const tile = hexByKey.get(hexKey(city.q, city.r))
    if (tile) {
      tile.cityId = city.id
      tile.ownerId = city.ownerId
      if (city.ownerId) {
        for (const n of hexNeighbors(city.q, city.r)) {
          const nt = hexByKey.get(hexKey(n.q, n.r))
          if (nt && nt.passable && !nt.ownerId && !nt.cityId && nt.biome !== 'ruins') {
            nt.ownerId = city.ownerId
          }
        }
      }
    }
  }

  const armies = [
    makeArmy('aur-1', 'aurelia', 'warden', 3, 6),
    makeArmy('aur-2', 'aurelia', 'scout', 5, 7),
    makeArmy('irn-1', 'ironhold', 'warden', 3, 3),
    makeArmy('irn-2', 'ironhold', 'knight', 5, 2),
    makeArmy('azu-1', 'azure', 'warden', 10, 6),
    makeArmy('azu-2', 'azure', 'scout', 8, 7),
    makeArmy('syl-1', 'sylvan', 'warden', 10, 3),
    makeArmy('syl-2', 'sylvan', 'scout', 8, 2),
  ]

  for (const army of armies) {
    const tile = hexByKey.get(hexKey(army.q, army.r))
    if (tile) tile.armyId = army.id
  }

  const kingdoms = {}
  for (const id of KINGDOM_IDS) {
    const meta = KINGDOM_META[id]
    kingdoms[id] = {
      id,
      name: meta.name,
      gold: id === 'azure' ? 115 : 95,
      grain: 65,
      iron: id === 'ironhold' ? 55 : 35,
      influence: id === 'sylvan' ? 50 : 40,
      crownPoints: 0,
      crownPointHistory: [],
      relics: 0,
      caravansCompleted: 0,
      royalMarriages: 0,
      auctionBoons: [],
      auctionBonusCp: 0,
      capitalId: `${id}-cap`,
      techs: [],
      wonders: [],
      relations: {
        aurelia: id === 'aurelia' ? 100 : id === 'ironhold' ? -15 : id === 'azure' ? 18 : 22,
        ironhold: id === 'ironhold' ? 100 : id === 'aurelia' ? -15 : id === 'sylvan' ? -20 : 0,
        azure: id === 'azure' ? 100 : id === 'aurelia' ? 18 : id === 'sylvan' ? 14 : 0,
        sylvan: id === 'sylvan' ? 100 : id === 'aurelia' ? 22 : id === 'azure' ? 14 : -20,
      },
      betrayedBy: {},
      scoutedRivals: {},
      doctrineState: {},
      recentLosses: [],
      observedPlayerActions: [],
      memory: {
        brokenTreaties: [],
        borderProvocations: 0,
        grudges: [],
        citiesLostTo: {},
      },
    }
  }

  const treaties = {
    [treatyKey('aurelia', 'ironhold')]: { a: 'aurelia', b: 'ironhold', kind: 'none', sinceSeason: 1 },
    [treatyKey('aurelia', 'azure')]: { a: 'aurelia', b: 'azure', kind: 'none', sinceSeason: 1 },
    [treatyKey('aurelia', 'sylvan')]: { a: 'aurelia', b: 'sylvan', kind: 'non_aggression', sinceSeason: 1 },
    [treatyKey('ironhold', 'azure')]: { a: 'ironhold', b: 'azure', kind: 'none', sinceSeason: 1 },
    [treatyKey('ironhold', 'sylvan')]: { a: 'ironhold', b: 'sylvan', kind: 'none', sinceSeason: 1 },
    [treatyKey('azure', 'sylvan')]: { a: 'azure', b: 'sylvan', kind: 'trade_pact', sinceSeason: 1 },
  }

  const world = {
    seed,
    season: 1,
    maxSeasons: MAX_SEASONS,
    victoryTarget: VICTORY_CROWN_POINTS,
    event: buildSeasonalEvent(1),
    hexes,
    cities,
    armies,
    kingdoms,
    treaties,
    wondersBuilt: {},
    caravans: [],
    activeAuction: null,
    auctionHistory: [],
    activeCongress: null,
    activeDecree: null,
    congressHistory: [],
    secretPacts: [],
    inbox: [],
    diplomacyLog: {
      ironhold: [],
      azure: [],
      sylvan: [],
    },
    pendingEmissary: null,
    emissaryHistory: [],
    lastEmissarySeason: 0,
    chronicle: [
      {
        season: 1,
        seasonName: 'Spring',
        headline: 'Banners Rise Across the Verdant Continent',
        subline: 'Four houses eye the mountain passes, trade lanes, World Wonders, and six Ancient Ruins.',
        spotlightKingdom: 'aurelia',
      },
    ],
    turnLog: [],
    animations: [],
    pendingAdaptations: [],
    nextArmySerial: 10,
    nextMsgSerial: 1,
    nextCaravanSerial: 1,
    nextEmissarySerial: 1,
    nextSecretPactSerial: 1,
    gameOver: false,
    winnerId: null,
    winReason: null,
    playerActionHistory: [],
  }

  applySeasonalMapState(world)
  recomputeCrownPoints(world)
  for (const id of KINGDOM_IDS) {
    world.kingdoms[id].crownPointHistory = [{ season: 1, cp: world.kingdoms[id].crownPoints }]
  }
  return world
}

function ruinNameAt(q, r) {
  const names = {
    '1,6': 'Sunstone Shrine',
    '5,5': 'Sunken Obelisk',
    '6,1': 'Frostcrown Vault',
    '8,4': 'Verdant Sanctum',
    '12,3': 'Whispering Cairn',
    '8,8': 'Tidecaller Arch',
  }
  return names[hexKey(q, r)] || 'Ancient Ruin'
}

function makeCity(id, name, ownerId, q, r, isCapital, buildings = [], hpOverride = null) {
  const baseHp = isCapital ? 80 : ownerId ? 55 : 22
  const bonusHp = buildings.reduce((acc, b) => acc + (BUILDING_STATS[b]?.hpBonus || 0), 0)
  const maxHp = hpOverride ?? baseHp + bonusHp
  return {
    id,
    name,
    ownerId,
    q,
    r,
    hp: maxHp,
    maxHp,
    level: isCapital ? 2 : 1,
    isCapital,
    buildings: [...buildings],
    wonder: null,
    recruitedThisSeason: false,
    builtThisSeason: false,
  }
}

function makeArmy(id, ownerId, kind, q, r, bonusStrength = 0, bonusMoves = 0) {
  const spec = UNIT_STATS[kind] || UNIT_STATS.warden
  const maxStrength = spec.strength + bonusStrength
  const maxMoves = spec.maxMoves + bonusMoves
  return {
    id,
    ownerId,
    kind: spec.kind,
    q,
    r,
    strength: maxStrength,
    maxStrength,
    movesLeft: maxMoves,
    maxMoves,
  }
}

export function buildSeasonalEvent(season) {
  const seasonName = getSeasonName(season)
  const raw = SEASONAL_EVENTS[(season - 1) % SEASONAL_EVENTS.length]
  return { ...raw, seasonName, seasonRule: SEASON_RULES[seasonName] }
}

export function getHex(world, q, r) {
  if (!inBounds(q, r)) return null
  return world.hexes[r * COLS + q] || null
}

export function getCityAt(world, q, r) {
  return world.cities.find((c) => c.q === q && c.r === r) || null
}

export function getArmyAt(world, q, r) {
  return world.armies.find((a) => a.q === q && a.r === r) || null
}

export function cityDefenseBonus(world, city) {
  const tile = getHex(world, city.q, city.r)
  let def = (tile?.defenseBonus || 0) + (city.isCapital ? 0.25 : 0.15)
  for (const b of city.buildings) def += BUILDING_STATS[b]?.defenseBonus || 0
  if (city.wonder === 'ironclad_citadel') def += 0.35
  return Number(def.toFixed(2))
}

export function stepTowardHex(hexes, fromQ, fromR, toQ, toR) {
  if (fromQ === toQ && fromR === toR) return null
  const byKey = new Map()
  for (const h of hexes) byKey.set(hexKey(h.q, h.r), h)
  const startKey = hexKey(fromQ, fromR)
  const targetKey = hexKey(toQ, toR)
  const queue = [{ q: fromQ, r: fromR, first: null }]
  const visited = new Set([startKey])
  let bestFallback = null
  let bestFallbackDist = hexDist(fromQ, fromR, toQ, toR)

  while (queue.length > 0) {
    const cur = queue.shift()
    const nbrs = hexNeighbors(cur.q, cur.r).sort(
      (a, b) => hexDist(a.q, a.r, toQ, toR) - hexDist(b.q, b.r, toQ, toR),
    )
    for (const n of nbrs) {
      const k = hexKey(n.q, n.r)
      if (visited.has(k)) continue
      const tile = byKey.get(k)
      if (!tile || !tile.passable) continue
      visited.add(k)
      const first = cur.first || { q: n.q, r: n.r }
      if (k === targetKey) return first
      const d = hexDist(n.q, n.r, toQ, toR)
      if (d < bestFallbackDist) {
        bestFallbackDist = d
        bestFallback = first
      }
      queue.push({ q: n.q, r: n.r, first })
    }
  }
  return bestFallback
}

export function recomputeCrownPoints(world) {
  for (const id of KINGDOM_IDS) {
    const k = world.kingdoms[id]
    const myCities = world.cities.filter((c) => c.ownerId === id)
    const myArmies = world.armies.filter((a) => a.ownerId === id)
    const hasConcord = k.techs.includes('grand_concord')
    const hasSunspire = k.wonders.includes('sunspire_observatory')
    let cp = 0
    for (const c of myCities) {
      cp += 12
      if (c.isCapital && c.id !== k.capitalId) cp += 10
      for (const b of c.buildings) cp += BUILDING_STATS[b]?.crownPoints || 0
    }
    cp += k.relics * (hasSunspire ? 20 : 14)
    cp += Math.min(20, k.caravansCompleted * 2)
    cp += (k.royalMarriages || 0) * 6
    cp += k.auctionBonusCp || 0
    for (const t of k.techs) cp += TECH_CATALOG[t]?.crownPoints || 0
    for (const w of k.wonders) cp += WONDER_CATALOG[w]?.crownPoints || 0
    for (const other of KINGDOM_IDS) {
      if (other === id) continue
      const t = getTreaty(world, id, other)
      if (t.kind === 'non_aggression') cp += 4
      else if (t.kind === 'trade_pact') cp += 8 + (hasConcord ? 6 : 0)
      else if (t.kind === 'alliance') cp += 16 + (hasConcord ? 6 : 0)
    }
    cp += Math.floor(k.gold / 40) + Math.floor(k.influence / 25) + myArmies.length * 2
    k.crownPoints = cp
  }
}

export function checkVictory(world) {
  recomputeCrownPoints(world)
  for (const id of KINGDOM_IDS) {
    const otherCapitals = world.cities.filter((c) => c.isCapital && c.id !== `${id}-cap`)
    if (otherCapitals.length > 0 && otherCapitals.every((c) => c.ownerId === id)) {
      world.gameOver = true
      world.winnerId = id
      world.winReason = `${KINGDOM_META[id].name} conquered every rival capital on the continent!`
      return true
    }
  }
  const ranked = [...KINGDOM_IDS].sort((a, b) => world.kingdoms[b].crownPoints - world.kingdoms[a].crownPoints)
  if (world.kingdoms[ranked[0]].crownPoints >= world.victoryTarget) {
    world.gameOver = true
    world.winnerId = ranked[0]
    world.winReason = `${KINGDOM_META[ranked[0]].name} claimed the Verdant Crown with ${world.kingdoms[ranked[0]].crownPoints} Crown Points!`
    return true
  }
  if (world.season > world.maxSeasons) {
    world.gameOver = true
    world.winnerId = ranked[0]
    world.winReason = `After ${world.maxSeasons} Seasons, ${KINGDOM_META[ranked[0]].name} claims the Verdant Crown (${world.kingdoms[ranked[0]].crownPoints} CP)!`
    return true
  }
  return false
}

export function buildSovereignObservation(world, kingdomId, directives = []) {
  const k = world.kingdoms[kingdomId]
  const atWarWith = []
  const allies = []
  const tradePartners = []
  for (const other of KINGDOM_IDS) {
    if (other === kingdomId) continue
    const t = getTreaty(world, kingdomId, other)
    if (t.kind === 'war') atWarWith.push(other)
    if (t.kind === 'alliance') allies.push(other)
    if (t.kind === 'trade_pact' || t.kind === 'alliance') tradePartners.push(other)
  }

  return {
    season: world.season,
    seasonName: getSeasonName(world.season),
    maxSeasons: world.maxSeasons,
    event: { ...world.event },
    kingdom: {
      id: k.id,
      name: k.name,
      gold: k.gold,
      grain: k.grain,
      iron: k.iron,
      influence: k.influence,
      crownPoints: k.crownPoints,
      relics: k.relics,
      capitalId: k.capitalId,
      techs: [...k.techs],
      wonders: [...k.wonders],
      atWarWith,
      allies,
      tradePartners,
    },
    hexes: world.hexes.map((h) => ({
      q: h.q,
      r: h.r,
      biome: h.biome,
      ownerId: h.ownerId,
      passable: h.passable,
      frozenPass: Boolean(h.frozenPass),
      hasRelic: h.hasRelic,
      relicClaimed: h.relicClaimed,
      cityId: h.cityId,
      armyId: h.armyId,
      defenseBonus: h.defenseBonus,
      yieldGold: h.yieldGold,
      yieldGrain: h.yieldGrain,
      yieldIron: h.yieldIron,
    })),
    cities: world.cities.map((c) => {
      const swayCost = c.ownerId === null ? freeCitySwayCost(world, kingdomId, c) : { gold: 0, influence: 0 }
      return {
        id: c.id,
        name: c.name,
        ownerId: c.ownerId,
        q: c.q,
        r: c.r,
        hp: c.hp,
        maxHp: c.maxHp,
        level: c.level,
        isCapital: c.isCapital,
        isFreeCity: c.ownerId === null,
        buildings: [...c.buildings],
        wonder: c.wonder || null,
        defenseBonus: cityDefenseBonus(world, c),
        hasGarrison: Boolean(getArmyAt(world, c.q, c.r)),
        canRecruit: c.ownerId === kingdomId && !c.recruitedThisSeason && !getArmyAt(world, c.q, c.r),
        swayCostGold: swayCost.gold,
        swayCostInfluence: swayCost.influence,
      }
    }),
    armies: world.armies.map((a) => ({
      id: a.id,
      ownerId: a.ownerId,
      kind: a.kind,
      q: a.q,
      r: a.r,
      strength: a.strength,
      maxStrength: a.maxStrength,
      movesLeft: a.movesLeft,
      maxMoves: a.maxMoves,
    })),
    rivals: KINGDOM_IDS.filter((id) => id !== kingdomId).map((otherId) => {
      const rk = world.kingdoms[otherId]
      const rCities = world.cities.filter((c) => c.ownerId === otherId)
      const rArmies = world.armies.filter((a) => a.ownerId === otherId)
      const cap = world.cities.find((c) => c.id === rk.capitalId) || rCities[0] || { q: 6, r: 5 }
      return {
        id: otherId,
        name: rk.name,
        personality: KINGDOM_META[otherId].archetype,
        relation: rk.relations[kingdomId] ?? 0,
        crownPoints: rk.crownPoints,
        citiesCount: rCities.length,
        armiesCount: rArmies.length,
        totalStrength: rArmies.reduce((sum, a) => sum + a.strength, 0),
        treaty: getTreaty(world, kingdomId, otherId).kind,
        betrayedUs: Boolean(k.betrayedBy[otherId]),
        grudges: [...(rk.memory?.grudges || [])],
        techs: [...rk.techs],
        wonders: [...rk.wonders],
        capitalQ: cap.q,
        capitalR: cap.r,
      }
    }),
    treaties: Object.values(world.treaties).map((t) => ({ ...t })),
    wondersBuilt: structuredClone(world.wondersBuilt || {}),
    inbox: world.inbox.filter((m) => m.toId === kingdomId).slice(-8),
    directives: [...directives],
    state: structuredClone(k.doctrineState || {}),
    _analytics: buildKingdomAnalytics(world, kingdomId),
    _auctions: buildAuctionView(world, kingdomId),
    _congress: buildCongressView(world, kingdomId),
    _secretPacts: getVisibleSecretPacts(world, kingdomId),
  }
}

// ============================================================================
// Sealed Continental Auctions, Continental Congress & Secret Back-Channel Pacts
// ============================================================================

export function getActiveDecree(world) {
  if (!world?.activeDecree) return null
  if (world.season > world.activeDecree.expiresSeason) return null
  return world.activeDecree
}

export function getVisibleSecretPacts(world, kingdomId) {
  const k = world.kingdoms[kingdomId]
  const hasSunspire = Boolean(k?.wonders?.includes('sunspire_observatory'))
  return (world.secretPacts || [])
    .filter((p) => world.season <= p.expiresSeason)
    .filter((p) => p.parties.includes(kingdomId) || p.uncoveredBy.includes(kingdomId) || hasSunspire)
    .map((p) => ({
      id: p.id,
      parties: [...p.parties],
      partnerId: p.parties.includes(kingdomId) ? p.parties.find((id) => id !== kingdomId) : null,
      targetId: p.targetId,
      sinceSeason: p.sinceSeason,
      expiresSeason: p.expiresSeason,
      isMine: p.parties.includes(kingdomId),
      discoveredByIntel: !p.parties.includes(kingdomId),
    }))
}

export function hasSecretPact(world, a, b, targetId) {
  return (world.secretPacts || []).some(
    (p) => world.season <= p.expiresSeason && p.targetId === targetId && p.parties.includes(a) && p.parties.includes(b),
  )
}

function getPincerBonus(world, attackerId, targetId) {
  if (!targetId || attackerId === targetId) return 1
  const matching = (world.secretPacts || []).filter(
    (p) => world.season <= p.expiresSeason && p.targetId === targetId && p.parties.includes(attackerId),
  )
  if (matching.length === 0) return 1
  for (const p of matching) {
    const partner = p.parties.find((id) => id !== attackerId)
    if (partner && getTreaty(world, partner, targetId).kind === 'war') {
      return 1.25 // Full coordinated pincer!
    }
  }
  return 1.2 // Active secret pincer preparation bonus
}

export function spawnAuctionForSeason(world, lotIndexOverride = null) {
  const idx =
    lotIndexOverride !== null && lotIndexOverride !== undefined
      ? ((lotIndexOverride % AUCTION_CATALOG.length) + AUCTION_CATALOG.length) % AUCTION_CATALOG.length
      : Math.max(0, Math.floor((world.season - 1) / 5)) % AUCTION_CATALOG.length
  const lot = AUCTION_CATALOG[idx]
  world.activeAuction = {
    id: `auc-s${world.season}-${lot.id}`,
    season: world.season,
    lotId: lot.id,
    kind: lot.kind,
    name: lot.name,
    description: lot.description,
    reserveGold: lot.reserveGold,
    estimatedValueGold: lot.estimatedValueGold,
    crownPoints: lot.crownPoints,
    bids: {},
    status: 'open',
  }
  logEvent(
    world,
    `SEALED AUCTION OPENS: "${lot.name}" goes to first-price sealed bid (Reserve ${lot.reserveGold}g, Est. Value ${lot.estimatedValueGold}g)!`,
  )
  recordAnim(world, { kind: 'auction_open', name: lot.name, reserveGold: lot.reserveGold })
  return world.activeAuction
}

export function buildAuctionView(world, kingdomId) {
  const a = world.activeAuction
  const active =
    a && a.status === 'open'
      ? {
          id: a.id,
          season: a.season,
          lotId: a.lotId,
          kind: a.kind,
          name: a.name,
          description: a.description,
          reserveGold: a.reserveGold,
          estimatedValueGold: a.estimatedValueGold,
          crownPoints: a.crownPoints,
          myBid: a.bids?.[kingdomId]?.amount ?? null,
          bidderCount: Object.keys(a.bids || {}).length,
        }
      : null
  return {
    active,
    history: (world.auctionHistory || []).slice(0, 8).map((h) => ({
      ...h,
      bids: { ...h.bids },
    })),
  }
}

export function resolveActiveAuction(world) {
  const a = world.activeAuction
  if (!a || a.status !== 'open') return null

  const entries = Object.entries(a.bids || {})
    .map(([kingdomId, info]) => ({ kingdomId, amount: Number(info.amount) || 0 }))
    .filter((e) => e.amount >= a.reserveGold)

  const revealedBids = Object.fromEntries(entries.map((e) => [e.kingdomId, e.amount]))

  if (entries.length === 0) {
    const result = {
      id: a.id,
      season: a.season,
      lotId: a.lotId,
      kind: a.kind,
      name: a.name,
      winnerId: null,
      winnerName: null,
      winningBid: 0,
      bids: revealedBids,
    }
    world.auctionHistory.unshift(result)
    if (world.auctionHistory.length > 10) world.auctionHistory.length = 10
    world.activeAuction = null
    logEvent(world, `SEALED AUCTION CLOSED: "${a.name}" went unsold (no bids met reserve ${a.reserveGold}g).`)
    return result
  }

  // First-price sealed bid: highest bid wins; tie-break by Influence then deterministic rotation
  entries.sort((x, y) => {
    if (y.amount !== x.amount) return y.amount - x.amount
    const infDiff = (world.kingdoms[y.kingdomId]?.influence || 0) - (world.kingdoms[x.kingdomId]?.influence || 0)
    if (infDiff !== 0) return infDiff
    return KINGDOM_IDS.indexOf(x.kingdomId) - KINGDOM_IDS.indexOf(y.kingdomId)
  })

  const winner = entries[0]
  const wk = world.kingdoms[winner.kingdomId]

  // Refund all losing bidders' escrowed gold!
  for (let i = 1; i < entries.length; i++) {
    const loser = entries[i]
    if (world.kingdoms[loser.kingdomId]) {
      world.kingdoms[loser.kingdomId].gold += loser.amount
    }
  }

  // Grant auction prize to winner
  const cap =
    world.cities.find((c) => c.ownerId === winner.kingdomId && c.isCapital) ||
    world.cities.find((c) => c.ownerId === winner.kingdomId)

  if (a.kind === 'relic') {
    wk.relics += 1
    wk.influence += a.lotId === 'imperial_charter' ? 20 : 12
    if (cap) recordAnim(world, { kind: 'relic', q: cap.q, r: cap.r, kingdomId: winner.kingdomId, name: a.name })
  } else if (a.kind === 'engineer') {
    if (!wk.auctionBoons.includes('master_engineer')) wk.auctionBoons.push('master_engineer')
    wk.auctionBonusCp = (wk.auctionBonusCp || 0) + a.crownPoints
    for (const c of world.cities) {
      if (c.ownerId === winner.kingdomId) {
        c.maxHp += 20
        c.hp = Math.min(c.maxHp, c.hp + 20)
      }
    }
    if (cap) recordAnim(world, { kind: 'build', q: cap.q, r: cap.r, kingdomId: winner.kingdomId, building: 'citadel' })
  } else if (a.kind === 'legion') {
    wk.auctionBonusCp = (wk.auctionBonusCp || 0) + a.crownPoints
    let spawnTile = null
    if (cap && !getArmyAt(world, cap.q, cap.r)) {
      spawnTile = getHex(world, cap.q, cap.r)
    } else if (cap) {
      for (const n of hexNeighbors(cap.q, cap.r)) {
        const nt = getHex(world, n.q, n.r)
        if (nt && nt.passable && !getArmyAt(world, nt.q, nt.r)) {
          spawnTile = nt
          break
        }
      }
    }
    if (!spawnTile) {
      spawnTile = world.hexes.find((h) => h.ownerId === winner.kingdomId && h.passable && !getArmyAt(world, h.q, h.r)) || null
    }
    if (spawnTile) {
      const bonusStr = 10 + (wk.techs.includes('ironcraft') ? 5 : 0) + (wk.wonders.includes('ironclad_citadel') ? 4 : 0)
      const bonusMoves = wk.techs.includes('cartography') ? 1 : 0
      const legion = makeArmy(
        `leg-${world.nextArmySerial++}`,
        winner.kingdomId,
        'mercenary',
        spawnTile.q,
        spawnTile.r,
        bonusStr,
        bonusMoves,
      )
      legion.isVeteran = true
      legion.movesLeft = legion.maxMoves
      world.armies.push(legion)
      spawnTile.armyId = legion.id
      recordAnim(world, { kind: 'recruit', q: spawnTile.q, r: spawnTile.r, kingdomId: winner.kingdomId, unitKind: 'mercenary', isMercenary: true })
    }
  }

  const result = {
    id: a.id,
    season: a.season,
    lotId: a.lotId,
    kind: a.kind,
    name: a.name,
    winnerId: winner.kingdomId,
    winnerName: wk.name,
    winningBid: winner.amount,
    bids: revealedBids,
  }
  world.auctionHistory.unshift(result)
  if (world.auctionHistory.length > 10) world.auctionHistory.length = 10
  world.activeAuction = null

  recordAnim(world, { kind: 'auction_won', kingdomId: winner.kingdomId, name: a.name, winningBid: winner.amount })
  logEvent(
    world,
    `SEALED AUCTION WON: ${wk.name} claimed "${a.name}" with a sealed bid of ${winner.amount} Gold (${entries.length} bidders)!`,
  )
  recomputeCrownPoints(world)
  return result
}

export function spawnCongressForSeason(world, decreeOverride = null) {
  const ranked = [...KINGDOM_IDS].sort((a, b) => world.kingdoms[b].crownPoints - world.kingdoms[a].crownPoints)
  const leaderId = ranked[0]
  const runnerUpId = ranked[1]
  const leadGap = world.kingdoms[leaderId].crownPoints - world.kingdoms[runnerUpId].crownPoints
  const seasonName = getSeasonName(world.season)

  let decreeId = decreeOverride
  if (!decreeId || !CONGRESS_CATALOG[decreeId]) {
    const cycleIdx = Math.max(0, Math.floor((world.season - 1) / 4))
    if (leadGap >= 14 && cycleIdx % 2 === 1) decreeId = 'embargo_leader'
    else if (seasonName === 'Winter' && cycleIdx === 0) decreeId = 'winter_relief_compact'
    else {
      const order = ['winter_relief_compact', 'embargo_leader', 'open_trade_charter', 'demilitarize_passes']
      decreeId = order[cycleIdx % order.length]
    }
  }
  const spec = CONGRESS_CATALOG[decreeId]
  const targetKingdomId = decreeId === 'embargo_leader' ? leaderId : null

  world.activeCongress = {
    id: `cong-s${world.season}-${decreeId}`,
    season: world.season,
    decreeId,
    name: spec.name,
    description: spec.description,
    targetKingdomId,
    targetName: targetKingdomId ? KINGDOM_META[targetKingdomId]?.name || targetKingdomId : null,
    votes: {},
    status: 'open',
  }
  logEvent(
    world,
    `CONTINENTAL CONGRESS CONVENES: Vote on "${spec.name}"${targetKingdomId ? ` (targeting ${KINGDOM_META[targetKingdomId].name})` : ''}!`,
  )
  recordAnim(world, { kind: 'congress_open', decreeId, name: spec.name })
  return world.activeCongress
}

export function buildCongressView(world, kingdomId) {
  const c = world.activeCongress
  let ayeTotal = 0
  let nayTotal = 0
  if (c && c.status === 'open') {
    for (const v of Object.values(c.votes || {})) {
      if (v.choice === 'aye') ayeTotal += v.weight
      else nayTotal += v.weight
    }
  }
  const proposal =
    c && c.status === 'open'
      ? {
          id: c.id,
          season: c.season,
          decreeId: c.decreeId,
          name: c.name,
          description: c.description,
          targetKingdomId: c.targetKingdomId,
          targetName: c.targetName,
          myVote: c.votes?.[kingdomId] ? { ...c.votes[kingdomId] } : null,
          ayeTotal,
          nayTotal,
          votersCount: Object.keys(c.votes || {}).length,
        }
      : null

  const dec = getActiveDecree(world)
  return {
    proposal,
    activeDecree: dec ? { ...dec } : null,
    history: (world.congressHistory || []).slice(0, 8).map((h) => ({ ...h })),
  }
}

export function resolveActiveCongress(world) {
  const c = world.activeCongress
  if (!c || c.status !== 'open') return null

  let ayeVotes = 0
  let nayVotes = 0
  const tallies = {}
  for (const [kId, v] of Object.entries(c.votes || {})) {
    tallies[kId] = { choice: v.choice, weight: v.weight }
    if (v.choice === 'aye') ayeVotes += v.weight
    else nayVotes += v.weight
  }

  const passed = ayeVotes > nayVotes
  if (passed) {
    world.activeDecree = {
      decreeId: c.decreeId,
      name: c.name,
      description: c.description,
      targetKingdomId: c.targetKingdomId,
      targetName: c.targetName,
      enactedSeason: world.season,
      expiresSeason: world.season + 4,
      ayeVotes,
      nayVotes,
    }
    if (c.decreeId === 'embargo_leader' && c.targetKingdomId && RIVAL_IDS.includes(c.targetKingdomId)) {
      addGrudge(world, c.targetKingdomId, `Continental Congress imposed Embargo Leader in Season ${world.season}`)
      queueAdaptation(world, c.targetKingdomId, `Targeted by Continental Congress Embargo Leader`)
    }
  }

  const result = {
    id: c.id,
    season: c.season,
    decreeId: c.decreeId,
    name: c.name,
    targetKingdomId: c.targetKingdomId,
    targetName: c.targetName,
    passed,
    ayeVotes,
    nayVotes,
    tallies,
  }
  world.congressHistory.unshift(result)
  if (world.congressHistory.length > 10) world.congressHistory.length = 10
  world.activeCongress = null

  recordAnim(world, { kind: 'congress_resolved', decreeId: c.decreeId, name: c.name, passed })
  logEvent(
    world,
    passed
      ? `CONGRESS DECREE ENACTED: "${c.name}" PASSED (${ayeVotes} Aye vs ${nayVotes} Nay) for 4 seasons!`
      : `CONGRESS DECREE DEFEATED: "${c.name}" failed (${ayeVotes} Aye vs ${nayVotes} Nay).`,
  )
  return result
}

// ============================================================================
// Game-Theoretic Payoff Matrices, Coalition Equilibrium, Winter Logistics & ROI
// ============================================================================

function round1(n) {
  return Math.round(n * 10) / 10
}

function round2(n) {
  return Math.round(n * 100) / 100
}

export function computeKingdomVelocity(world, kingdomId) {
  const k = world.kingdoms[kingdomId]
  if (!k) return 0
  const hist = k.crownPointHistory || []
  if (hist.length >= 2) {
    const window = hist.slice(-4)
    const first = window[0]
    const last = window[window.length - 1]
    const seasons = Math.max(1, last.season - first.season)
    const measured = (last.cp - first.cp) / seasons
    if (measured > 0) return round1(measured)
  }
  // Structural projection from cities, trade pacts, wonders, and relic momentum
  const cities = world.cities.filter((c) => c.ownerId === kingdomId).length
  let tradePacts = 0
  for (const other of KINGDOM_IDS) {
    if (other === kingdomId) continue
    const t = getTreaty(world, kingdomId, other).kind
    if (t === 'trade_pact' || t === 'alliance') tradePacts++
  }
  const baseVelocity = 1.6 + cities * 0.75 + tradePacts * 0.8 + k.relics * 0.6 + k.wonders.length * 1.4
  return round1(Math.max(1.2, baseVelocity))
}

function projectedCaravanPayout(world, kingdomId, fromCity, toCity, horizonSeasons = 4) {
  if (!fromCity || !toCity) return 28
  const k = world.kingdoms[kingdomId]
  const dist = hexDist(fromCity.q, fromCity.r, toCity.q, toCity.r)
  const foreignBonus = toCity.ownerId !== kingdomId ? 14 : 6
  const bankingMult = k.techs.includes('guild_banking') ? 1.35 : 1
  const bazaarMult = k.wonders.includes('grand_bazaar') ? 1.5 : 1
  let totalNet = 0
  const steps = Math.max(1, Math.min(horizonSeasons, world.maxSeasons - world.season + 1))
  for (let i = 0; i < steps; i++) {
    const s = world.season + i
    const sName = getSeasonName(s)
    const ev = SEASONAL_EVENTS[(s - 1) % SEASONAL_EVENTS.length]
    const autumnMult = sName === 'Autumn' ? 1.45 : 1
    const fairMult = ev.id === 'grand_fair' ? 1.5 : 1
    const gross = Math.round((16 + dist * 2 + foreignBonus) * fairMult * autumnMult * bankingMult * bazaarMult)
    totalNet += gross - CARAVAN_COST.gold
  }
  return Math.round(totalNet / steps)
}

export function computePayoffMatrix(world, kingdomId, rivalId) {
  const me = world.kingdoms[kingdomId]
  const rival = world.kingdoms[rivalId]
  if (!me || !rival || kingdomId === rivalId) return null

  const horizon = Math.max(1, Math.min(4, world.maxSeasons - world.season + 1))
  const currentTreaty = getTreaty(world, kingdomId, rivalId).kind
  const relation = rival.relations[kingdomId] ?? 0
  const betrayedUs = Boolean(me.betrayedBy[rivalId])
  const weBetrayedThem = Boolean(rival.betrayedBy[kingdomId])
  const grudgesCount = (rival.memory?.grudges || []).length
  const grudgePenalty = (weBetrayedThem ? 0.45 : 0) + (betrayedUs ? 0.25 : 0) + Math.min(0.3, grudgesCount * 0.08)

  const myArmies = world.armies.filter((a) => a.ownerId === kingdomId)
  const rivalArmies = world.armies.filter((a) => a.ownerId === rivalId)
  const myCities = world.cities.filter((c) => c.ownerId === kingdomId)
  const rivalCities = world.cities.filter((c) => c.ownerId === rivalId)

  const myStr = myArmies.reduce((s, a) => s + a.strength, 0) + (me.techs.includes('siegecraft') ? 10 : 0)
  const rivalDefBonus = rivalCities.reduce((s, c) => s + Math.round(cityDefenseBonus(world, c) * 14), 0)
  const rivalStr = rivalArmies.reduce((s, a) => s + a.strength, 0) + Math.round(rivalDefBonus * 0.5)
  const militaryRatio = round2(myStr / Math.max(12, rivalStr))

  const myCap = myCities.find((c) => c.isCapital) || myCities[0]
  const rivalCap = rivalCities.find((c) => c.isCapital) || rivalCities[0]
  const avgCaravanNet = projectedCaravanPayout(world, kingdomId, myCap, rivalCap, horizon)

  const hasConcord = me.techs.includes('grand_concord')
  const hasBanking = me.techs.includes('guild_banking')
  const hasSpycraft = me.techs.includes('spycraft')

  // Count how many Autumn seasons fall inside the 4-season window
  let autumnCount = 0
  for (let i = 0; i < horizon; i++) {
    if (getSeasonName(world.season + i) === 'Autumn') autumnCount++
  }

  // 1. Trade Pact 4-season expected payoff
  const tradeThresh = rivalId === 'azure' ? -5 : 8
  const alreadyTrade = currentTreaty === 'trade_pact' || currentTreaty === 'alliance'
  const tradeAcceptProb = alreadyTrade
    ? 1
    : weBetrayedThem
      ? 0.08
      : round2(clamp(0.55 + (relation - tradeThresh) * 0.018 - grudgesCount * 0.06, 0.1, 0.96))
  const perSeasonTradeGold = 12 + (hasBanking ? 6 : 0)
  const tradeGold4s = Math.round(
    tradeAcceptProb * (perSeasonTradeGold * horizon + autumnCount * 5 + Math.round(avgCaravanNet * Math.min(2.5, horizon * 0.65))),
  )
  const tradeInf4s = Math.round(tradeAcceptProb * (horizon * 3 + 6) - (alreadyTrade ? 0 : 8))
  const tradeCpGain = alreadyTrade
    ? Math.round(tradeGold4s / 40 + Math.max(0, tradeInf4s) / 25 + 2)
    : Math.round(tradeAcceptProb * (8 + (hasConcord ? 6 : 0) + tradeGold4s / 40 + 2))
  const tradeRisk = round2(clamp(0.12 + grudgePenalty * 0.5 + (betrayedUs ? 0.25 : 0), 0.05, 0.85))
  const tradePact = {
    strategy: 'tradePact',
    expectedCp: tradeCpGain,
    expectedGold: tradeGold4s,
    expectedInfluence: tradeInf4s,
    netScore: round1(tradeCpGain * 1.45 + tradeGold4s / 14 + tradeInf4s * 0.12 - tradeRisk * 6),
    acceptanceProb: tradeAcceptProb,
    risk: tradeRisk,
    rationale: alreadyTrade
      ? `Active trade lanes yield ~+${avgCaravanNet}g/caravan and steady diplomatic CP.`
      : `Est. ${Math.round(tradeAcceptProb * 100)}% acceptance (rel ${relation}); yields ~+${tradeGold4s}g over ${horizon} seasons.`,
  }

  // 2. Alliance 4-season expected payoff
  const allyThresh = rivalId === 'sylvan' ? 22 : 32
  const alreadyAlly = currentTreaty === 'alliance'
  const cpLeadPenalty = me.crownPoints - rival.crownPoints >= 16 ? 0.18 : 0
  const allyAcceptProb = alreadyAlly
    ? 1
    : weBetrayedThem || currentTreaty === 'war'
      ? 0.05
      : round2(clamp(0.45 + (relation - allyThresh) * 0.02 - grudgesCount * 0.08 - cpLeadPenalty, 0.05, 0.94))
  const allyGold4s = Math.round(allyAcceptProb * (perSeasonTradeGold * horizon + autumnCount * 5 + avgCaravanNet * 1.5))
  const allyInf4s = Math.round(allyAcceptProb * (horizon * 7 + 8) - (alreadyAlly ? 0 : 8))
  const incrementalAllyCp = alreadyAlly
    ? Math.round(allyGold4s / 40 + allyInf4s / 25 + 3)
    : Math.round(allyAcceptProb * ((currentTreaty === 'trade_pact' ? 8 : 16) + (hasConcord ? 6 : 0) + allyInf4s / 25))
  const allyRisk = round2(clamp(0.08 + grudgePenalty * 0.6, 0.04, 0.8))
  const alliance = {
    strategy: 'alliance',
    expectedCp: incrementalAllyCp,
    expectedGold: allyGold4s,
    expectedInfluence: allyInf4s,
    netScore: round1(incrementalAllyCp * 1.5 + allyGold4s / 16 + allyInf4s * 0.18 - allyRisk * 5),
    acceptanceProb: allyAcceptProb,
    risk: allyRisk,
    rationale: alreadyAlly
      ? `Allied shield grants +${allyInf4s} Influence and secure flanks over ${horizon} seasons.`
      : `Est. ${Math.round(allyAcceptProb * 100)}% acceptance; high CP ceiling (+${incrementalAllyCp} CP) if trust holds.`,
  }

  // 3. War 4-season expected payoff (accounting for militaryRatio, betrayal penalty, and lost trade)
  const winProb = round2(clamp(0.15 + (militaryRatio - 0.65) * 0.58, 0.08, 0.93))
  const breaksTreaty = ['non_aggression', 'trade_pact', 'alliance'].includes(currentTreaty)
  const betrayalInfLoss = breaksTreaty ? -20 : 0
  const lostTreatyCp =
    currentTreaty === 'alliance' ? 16 : currentTreaty === 'trade_pact' ? 8 : currentTreaty === 'non_aggression' ? 4 : 0
  const captureCp = winProb * (14 + (rivalCities.length > 1 ? 6 : 10)) - (1 - winProb) * 14
  const warCp4s = Math.round(captureCp - lostTreatyCp)
  const warGold4s = Math.round(winProb * 28 - (1 - winProb) * 55 - (alreadyTrade ? perSeasonTradeGold * horizon : 0) - 20)
  const warInf4s = betrayalInfLoss + Math.round((winProb - 0.5) * 10)
  const warRisk = round2(clamp(1 - winProb + (breaksTreaty ? 0.2 : 0), 0.12, 0.96))
  const war = {
    strategy: 'war',
    expectedCp: warCp4s,
    expectedGold: warGold4s,
    expectedInfluence: warInf4s,
    netScore: round1(warCp4s * 1.4 + warGold4s / 14 + warInf4s * 0.15 - warRisk * 10),
    acceptanceProb: winProb,
    risk: warRisk,
    rationale:
      militaryRatio >= 1.25
        ? `Military superiority (${militaryRatio}x) yields ${Math.round(winProb * 100)}% campaign win odds.`
        : `Risky war (${militaryRatio}x force ratio${breaksTreaty ? ', breaks active treaty' : ''}); high attrition risk.`,
  }

  // 4. Sabotage 4-season expected payoff (denies rival gold/iron/CP, scales with Spycraft & rival lead)
  const sabCost = spyCostFor(world, kingdomId, 'sabotage')
  const rivalLeadsUs = rival.crownPoints > me.crownPoints
  const sabSuccess = round2(clamp(hasSpycraft ? 0.9 : 0.74, 0.5, 0.95))
  const stolenValue = Math.min(rival.gold, hasSpycraft ? 33 : 22) + Math.min(rival.iron, hasSpycraft ? 18 : 12)
  const denialCp = Math.round((rivalLeadsUs ? 6 : 3) * (hasSpycraft ? 1.45 : 1) + stolenValue / 14)
  const sabGold4s = -sabCost.gold + (alreadyTrade ? -15 : 0)
  const sabInf4s = -sabCost.influence
  const sabRisk = round2(clamp(0.32 + (alreadyTrade ? 0.22 : 0) - (hasSpycraft ? 0.1 : 0), 0.15, 0.78))
  const sabotage = {
    strategy: 'sabotage',
    expectedCp: denialCp,
    expectedGold: sabGold4s,
    expectedInfluence: sabInf4s,
    netScore: round1(denialCp * 1.35 + sabGold4s / 18 + (rivalLeadsUs ? 4.5 : 0) - sabRisk * 7),
    acceptanceProb: sabSuccess,
    risk: sabRisk,
    rationale: rivalLeadsUs
      ? `Disrupts leading rival (-${stolenValue} resources, ${sabCost.gold}g/${sabCost.influence}inf cost).`
      : `Harasses ${rival.name} (-${stolenValue} resources) at -18 relation & grudge penalty.`,
  }

  // 5. Neutrality baseline
  const neutralGold4s = alreadyTrade ? perSeasonTradeGold * horizon : 8 * horizon
  const neutralInf4s = alreadyAlly ? horizon * 7 : alreadyTrade ? horizon * 3 : 4
  const neutralCp4s = Math.round(neutralGold4s / 40 + neutralInf4s / 25)
  const neutralRisk = round2(clamp(currentTreaty === 'war' ? 0.55 : relation < -15 ? 0.35 : 0.12, 0.08, 0.7))
  const neutrality = {
    strategy: 'neutrality',
    expectedCp: neutralCp4s,
    expectedGold: neutralGold4s,
    expectedInfluence: neutralInf4s,
    netScore: round1(neutralCp4s * 1.2 + neutralGold4s / 16 - neutralRisk * 5),
    acceptanceProb: 1,
    risk: neutralRisk,
    rationale:
      currentTreaty === 'war'
        ? 'Holding defensively while at war leaves initiative to the foe.'
        : 'Conserves Influence and avoids escalation while focusing on internal growth.',
  }

  const all = [tradePact, alliance, war, sabotage, neutrality]
  all.sort((a, b) => b.netScore - a.netScore)
  const bestStrategy = all[0].strategy

  // Nash equilibrium estimate: rival's best response to our best strategy
  let rivalLikelyResponse = 'neutrality'
  if (bestStrategy === 'war') {
    rivalLikelyResponse = militaryRatio < 1.1 ? 'war' : 'coalition_defense'
  } else if (bestStrategy === 'tradePact' || bestStrategy === 'alliance') {
    rivalLikelyResponse = all[0].acceptanceProb >= 0.55 ? bestStrategy : 'neutrality'
  } else if (bestStrategy === 'sabotage') {
    rivalLikelyResponse = 'retaliation'
  } else {
    rivalLikelyResponse = relation < -20 && militaryRatio < 0.9 ? 'war' : 'neutrality'
  }
  const stable =
    (bestStrategy === 'tradePact' && rivalLikelyResponse === 'tradePact') ||
    (bestStrategy === 'alliance' && rivalLikelyResponse === 'alliance') ||
    (bestStrategy === 'neutrality' && rivalLikelyResponse === 'neutrality')

  return {
    rivalId,
    rivalName: rival.name,
    currentTreaty,
    militaryRatio,
    relation,
    grudgePenalty: round2(grudgePenalty),
    projectedCaravanYield: avgCaravanNet,
    tradePact,
    alliance,
    war,
    sabotage,
    neutrality,
    bestStrategy,
    nashEquilibrium: {
      myBest: bestStrategy,
      rivalLikelyResponse,
      stable,
      note: stable
        ? `Mutual ${bestStrategy} is a stable positive-sum equilibrium with ${rival.name}.`
        : `${bestStrategy} maximizes expected utility; expect ${rivalLikelyResponse.replace('_', ' ')} from ${rival.name}.`,
    },
  }
}

export function computeCoalitionThreat(world, kingdomId) {
  const rankings = KINGDOM_IDS.map((id) => {
    const k = world.kingdoms[id]
    return {
      id,
      name: k.name,
      cp: k.crownPoints,
      cpPerSeason: computeKingdomVelocity(world, id),
      wonders: k.wonders.length,
      relics: k.relics,
    }
  }).sort((a, b) => b.cp - a.cp || b.cpPerSeason - a.cpPerSeason)

  const leader = rankings[0]
  const selfEntry = rankings.find((r) => r.id === kingdomId) || rankings[0]
  const isSelfLeading = leader.id === kingdomId
  const gapToLeader = Math.max(0, leader.cp - selfEntry.cp)
  const seasonsRemaining = Math.max(1, world.maxSeasons - world.season + 1)
  const seasonsToLeaderVictory =
    leader.cp >= world.victoryTarget
      ? 0
      : Math.ceil(Math.max(1, world.victoryTarget - leader.cp) / Math.max(1, leader.cpPerSeason))

  const runawayRisk =
    !isSelfLeading &&
    (leader.cp >= 88 ||
      (gapToLeader >= 18 && world.season >= 3) ||
      (seasonsToLeaderVictory <= Math.min(5, seasonsRemaining) && leader.cp >= 75))
  const coalitionRequired = Boolean(runawayRisk)

  let threatLevel = 'low'
  if (isSelfLeading) {
    const runnerUp = rankings[1]
    const leadMargin = leader.cp - (runnerUp?.cp ?? 0)
    threatLevel = leadMargin >= 16 ? 'low' : 'moderate'
  } else if (leader.cp >= 85 || seasonsToLeaderVictory <= 4 || gapToLeader >= 24) {
    threatLevel = 'critical'
  } else if (coalitionRequired) {
    threatLevel = 'high'
  } else if (gapToLeader >= 6) {
    threatLevel = 'moderate'
  }

  const me = world.kingdoms[kingdomId]
  const recommendedAllies = KINGDOM_IDS.filter((id) => id !== kingdomId && id !== leader.id)
    .filter((id) => !me.betrayedBy[id] && getTreaty(world, kingdomId, id).kind !== 'war')
    .filter((id) => world.kingdoms[id].crownPoints < world.victoryTarget - 30)
    .sort((a, b) => (world.kingdoms[b].relations[kingdomId] ?? 0) - (world.kingdoms[a].relations[kingdomId] ?? 0))

  let recommendedAction = 'expand'
  if (isSelfLeading) {
    recommendedAction = 'protect_lead'
  } else if (threatLevel === 'critical') {
    recommendedAction = 'contain_leader'
  } else if (threatLevel === 'high') {
    recommendedAction = Object.keys(world.wondersBuilt || {}).length < WONDER_IDS.length ? 'race_wonder' : 'sabotage_leader'
  } else if (gapToLeader >= 6) {
    recommendedAction = 'race_wonder'
  }

  return {
    leaderId: leader.id,
    leaderName: leader.name,
    leaderCp: leader.cp,
    myCp: selfEntry.cp,
    gapToLeader,
    isSelfLeading,
    cpPerSeason: leader.cpPerSeason,
    myCpPerSeason: selfEntry.cpPerSeason,
    seasonsRemaining,
    seasonsToLeaderVictory,
    coalitionRequired,
    threatLevel,
    recommendedAllies,
    recommendedAction,
    rankings,
  }
}

export function computeWinterForecast(world, kingdomId) {
  const currentSeasonName = getSeasonName(world.season)
  const seasonIdx = ((world.season - 1) % 4 + 4) % 4 // 0=Spring, 1=Summer, 2=Autumn, 3=Winter
  const seasonsUntilWinter = 3 - seasonIdx
  const isWinterNow = seasonsUntilWinter === 0
  const nextWinterSeason = world.season + seasonsUntilWinter
  const k = world.kingdoms[kingdomId]
  const winterRelief = getActiveDecree(world)?.decreeId === 'winter_relief_compact'
  const baseAttr = k?.techs?.includes('cartography') ? 2 : 4
  const attritionPerSeason = winterRelief ? Math.max(1, Math.floor(baseAttr / 2)) : baseAttr

  const frozenPasses = []
  for (const tile of world.hexes) {
    if (isMountainPassTile(world, tile)) {
      frozenPasses.push({
        q: tile.q,
        r: tile.r,
        cityId: tile.cityId,
        ownerId: tile.ownerId,
        currentlyFrozen: Boolean(tile.frozenPass),
        armyId: tile.armyId,
      })
    }
  }
  const passKeys = new Set(frozenPasses.map((p) => `${p.q},${p.r}`))

  const myCities = world.cities.filter((c) => c.ownerId === kingdomId)
  const myArmies = world.armies.filter((a) => a.ownerId === kingdomId)
  const armyForecasts = myArmies.map((army) => {
    const suppliedNow = isArmySupplied(world, army)
    let nearestCity = null
    let nearestDist = 99
    for (const c of myCities) {
      const d = hexDist(army.q, army.r, c.q, c.r)
      if (d < nearestDist) {
        nearestDist = d
        nearestCity = c
      }
    }
    const distToSupply = Math.max(0, nearestDist - 1)
    const speed = Math.max(1, army.maxMoves)
    const turnsToReachSupply = Math.ceil(distToSupply / speed)
    const willSufferAttrition = !suppliedNow && (isWinterNow || turnsToReachSupply > seasonsUntilWinter)
    const standingOnPass = passKeys.has(`${army.q},${army.r}`)
    const adjacentToPass = hexNeighbors(army.q, army.r).some((n) => passKeys.has(`${n.q},${n.r}`))
    const trappedRisk = (standingOnPass || (adjacentToPass && !suppliedNow)) && seasonsUntilWinter <= 1
    const projectedAttrition = willSufferAttrition ? Math.min(Math.max(0, army.strength - 3), attritionPerSeason) : 0

    return {
      armyId: army.id,
      kind: army.kind,
      q: army.q,
      r: army.r,
      strength: army.strength,
      suppliedNow,
      nearestFriendlyCityId: nearestCity?.id || null,
      distToSupply,
      turnsToReachSupply,
      willSufferAttrition,
      projectedAttrition,
      trappedRisk,
    }
  })

  const exposedArmies = armyForecasts
    .filter((f) => f.willSufferAttrition || f.trappedRisk)
    .map((f) => f.armyId)
  const totalProjectedAttrition = armyForecasts.reduce((s, f) => s + f.projectedAttrition, 0)

  return {
    currentSeason: world.season,
    currentSeasonName,
    isWinterNow,
    seasonsUntilWinter,
    nextWinterSeason,
    attritionPerSeason,
    frozenPasses,
    armyForecasts,
    exposedArmies,
    totalProjectedAttrition,
  }
}

export function computeRoiTable(world, kingdomId) {
  const k = world.kingdoms[kingdomId]
  if (!k) return []
  const horizon = Math.max(1, Math.min(6, world.maxSeasons - world.season + 1))
  const myCities = world.cities.filter((c) => c.ownerId === kingdomId)
  const myTiles = world.hexes.filter((h) => h.ownerId === kingdomId)
  const tradePartnersCount = KINGDOM_IDS.filter((id) => {
    if (id === kingdomId) return false
    const t = getTreaty(world, kingdomId, id).kind
    return t === 'trade_pact' || t === 'alliance'
  }).length

  const entries = []
  const makeEntry = ({
    category,
    id,
    label,
    targetCityId = null,
    toCityId = null,
    costGold = 0,
    costIron = 0,
    costInfluence = 0,
    immediateCp = 0,
    goldDelta6s = 0,
    infDelta6s = 0,
    strategicBonus = 0,
  }) => {
    const affordableNow = k.gold >= costGold && k.iron >= costIron && k.influence >= costInfluence
    const marginalGold6s = Math.round(goldDelta6s - costGold)
    const marginalInfluence6s = Math.round(infDelta6s - costInfluence)
    const marginalCp6s = round1(
      immediateCp + marginalGold6s / 40 + marginalInfluence6s / 25 + strategicBonus,
    )
    const weightedCost = Math.max(15, costGold + costIron * 1.6 + costInfluence * 1.3)
    const cpPer100Cost = round1((marginalCp6s / weightedCost) * 100)
    const roiScore = round1(marginalCp6s * 2.2 + marginalGold6s / 18 + cpPer100Cost * 0.45)
    entries.push({
      category,
      id,
      label,
      targetCityId,
      toCityId,
      costGold,
      costIron,
      costInfluence,
      affordableNow,
      horizonSeasons: horizon,
      marginalCp6s,
      marginalGold6s,
      marginalInfluence6s,
      cpPer100Cost,
      roiScore,
    })
  }

  // 1. Buildings (best eligible city per building type)
  for (const spec of Object.values(BUILDING_STATS)) {
    const eligible = myCities.find((c) => !c.builtThisSeason && !c.buildings.includes(spec.kind))
    if (!eligible) continue
    const goldYield6s = spec.goldYield * horizon
    const infYield6s = spec.influenceYield * horizon
    const strategicBonus = spec.kind === 'citadel' ? 1.8 : spec.kind === 'foundry' ? 1.2 : 0.6
    makeEntry({
      category: 'building',
      id: spec.kind,
      label: `${spec.name} (${eligible.name})`,
      targetCityId: eligible.id,
      costGold: spec.gold,
      costIron: spec.iron,
      costInfluence: 0,
      immediateCp: spec.crownPoints,
      goldDelta6s: goldYield6s,
      infDelta6s: infYield6s,
      strategicBonus,
    })
  }

  // 2. Royal Technologies
  for (const tech of Object.values(TECH_CATALOG)) {
    if (k.techs.includes(tech.id)) continue
    let goldDelta6s = 0
    let infDelta6s = 0
    let strategicBonus = 0
    if (tech.id === 'guild_banking') {
      goldDelta6s = (10 + tradePartnersCount * 6 + (tradePartnersCount > 0 ? 12 : 4)) * horizon
      strategicBonus = 2.0
    } else if (tech.id === 'grand_concord') {
      infDelta6s = 10 * horizon
      strategicBonus = tradePartnersCount * 6 + 2.5
    } else if (tech.id === 'ironcraft') {
      const hills = myTiles.filter((t) => t.biome === 'hills').length
      strategicBonus = 2.2 + Math.min(3, hills * 0.5)
    } else if (tech.id === 'cartography') {
      strategicBonus = 3.2
    } else if (tech.id === 'siegecraft') {
      strategicBonus = 2.8
    } else if (tech.id === 'spycraft') {
      strategicBonus = 2.4
    }
    makeEntry({
      category: 'tech',
      id: tech.id,
      label: `Tech: ${tech.name}`,
      costGold: tech.gold,
      costIron: 0,
      costInfluence: tech.influence,
      immediateCp: tech.crownPoints,
      goldDelta6s,
      infDelta6s,
      strategicBonus,
    })
  }

  // 3. Unclaimed World Wonders
  const openWonderCity = myCities.find((c) => c.isCapital && !c.wonder) || myCities.find((c) => !c.wonder)
  if (openWonderCity) {
    for (const wonder of Object.values(WONDER_CATALOG)) {
      if (world.wondersBuilt?.[wonder.id]) continue
      let goldDelta6s = 0
      let infDelta6s = 0
      let strategicBonus = 3
      if (wonder.id === 'grand_bazaar') {
        goldDelta6s = (22 + (tradePartnersCount > 0 ? 16 : 6)) * horizon
        strategicBonus = 4.5
      } else if (wonder.id === 'sunspire_observatory') {
        infDelta6s = 12 * horizon
        strategicBonus = k.relics * 6 + 4
      } else if (wonder.id === 'ironclad_citadel') {
        strategicBonus = 5.5
      }
      makeEntry({
        category: 'wonder',
        id: wonder.id,
        label: `Wonder: ${wonder.name} (${openWonderCity.name})`,
        targetCityId: openWonderCity.id,
        costGold: wonder.gold,
        costIron: wonder.iron,
        costInfluence: wonder.influence,
        immediateCp: wonder.crownPoints,
        goldDelta6s,
        infDelta6s,
        strategicBonus,
      })
    }
  }

  // 4. Caravan Routes (top foreign + domestic routes)
  const fromCity = myCities[0]
  if (fromCity) {
    const destCandidates = world.cities.filter((c) => {
      if (!c.ownerId || c.id === fromCity.id) return false
      if (c.ownerId === kingdomId) return true
      const t = getTreaty(world, kingdomId, c.ownerId).kind
      return t === 'trade_pact' || t === 'alliance'
    })
    const seenOwners = new Set()
    const picked = []
    for (const dest of destCandidates) {
      if (seenOwners.has(dest.ownerId)) continue
      seenOwners.add(dest.ownerId)
      picked.push(dest)
    }
    for (const dest of picked.slice(0, 4)) {
      const avgNet = projectedCaravanPayout(world, kingdomId, fromCity, dest, horizon)
      const runs = Math.min(3, horizon)
      const isForeign = dest.ownerId !== kingdomId
      makeEntry({
        category: 'caravan',
        id: `${fromCity.id}->${dest.id}`,
        label: `Caravan: ${fromCity.name} → ${dest.name}`,
        targetCityId: fromCity.id,
        toCityId: dest.id,
        costGold: CARAVAN_COST.gold,
        costIron: 0,
        costInfluence: 0,
        immediateCp: Math.min(6, runs * 2),
        goldDelta6s: avgNet * runs + CARAVAN_COST.gold,
        infDelta6s: (isForeign ? 5 : 2) * runs,
        strategicBonus: isForeign ? 1.5 : 0.4,
      })
    }
  }

  entries.sort((a, b) => b.roiScore - a.roiScore)
  return entries
}

export function buildKingdomAnalytics(world, kingdomId) {
  const payoffs = {}
  for (const other of KINGDOM_IDS) {
    if (other === kingdomId) continue
    payoffs[other] = computePayoffMatrix(world, kingdomId, other)
  }
  return {
    payoffs,
    coalitionThreat: computeCoalitionThreat(world, kingdomId),
    winterForecast: computeWinterForecast(world, kingdomId),
    roiTable: computeRoiTable(world, kingdomId),
  }
}

function recordAnim(world, anim) {
  world.animations.push({ id: world.animations.length + 1, season: world.season, ...anim })
  if (world.animations.length > 56) world.animations.shift()
}

function logEvent(world, text) {
  world.turnLog.push({ season: world.season, text })
  if (world.turnLog.length > 90) world.turnLog.shift()
}

// Execute a single validated order for `kingdomId`. Returns { ok, message, effect }.
export function executeOrder(world, kingdomId, order, { isManual = false } = {}) {
  if (!order || typeof order !== 'object') return { ok: false, message: 'Empty order.' }
  const k = world.kingdoms[kingdomId]
  if (!k) return { ok: false, message: `Unknown kingdom ${kingdomId}.` }
  const seasonName = getSeasonName(world.season)

  if (order.type === 'move') {
    const army = world.armies.find((a) => a.id === order.armyId && a.ownerId === kingdomId)
    if (!army) return { ok: false, message: `Army ${order.armyId} not found.` }
    if (army.movesLeft <= 0) return { ok: false, message: `${army.id} has no moves left this season.` }
    const q = Number(order.q)
    const r = Number(order.r)
    const dest = getHex(world, q, r)
    if (!dest || !dest.passable) {
      if (dest?.frozenPass) {
        return { ok: false, message: `Mountain pass (${q},${r}) is frozen solid by Winter snow!` }
      }
      return { ok: false, message: `Hex (${q},${r}) is impassable.` }
    }
    const dist = hexDist(army.q, army.r, q, r)
    if (dist < 1 || dist > army.movesLeft) {
      return { ok: false, message: `Hex (${q},${r}) is distance ${dist}; ${army.id} has ${army.movesLeft} moves.` }
    }

    const fromQ = army.q
    const fromR = army.r
    const defender = getArmyAt(world, q, r)
    const destCity = getCityAt(world, q, r)

    if (defender && defender.ownerId === kingdomId) {
      return { ok: false, message: `Friendly army already holds (${q},${r}).` }
    }

    const targetOwner = defender?.ownerId || (destCity?.ownerId && destCity.ownerId !== kingdomId ? destCity.ownerId : null)
    if (targetOwner && targetOwner !== kingdomId) {
      const treaty = getTreaty(world, kingdomId, targetOwner)
      if (['non_aggression', 'trade_pact', 'alliance'].includes(treaty.kind)) {
        if (!isManual) {
          return { ok: false, message: `Treaty (${treaty.kind}) prevents autonomous attack on ${targetOwner}.` }
        }
        setTreaty(world, kingdomId, targetOwner, 'war', { brokenBy: kingdomId })
        logEvent(world, `${k.name} shattered its ${treaty.kind.replace('_', ' ')} with ${KINGDOM_META[targetOwner].name}!`)
        recordAnim(world, { kind: 'treaty', from: kingdomId, to: targetOwner, treatyKind: 'war', label: 'Betrayal!' })
      } else if (treaty.kind === 'none') {
        setTreaty(world, kingdomId, targetOwner, 'war')
        logEvent(world, `${k.name} struck ${KINGDOM_META[targetOwner].name} — War erupts!`)
      }
    }

    // Combat against enemy army
    if (defender) {
      const frostBonus = world.event.id === 'mountain_frost' && (dest.biome === 'hills' || dest.biome === 'forest') ? 0.15 : 0
      const unitDef = UNIT_STATS[defender.kind]?.defenseBonus || 0
      const cityDef = destCity ? cityDefenseBonus(world, destCity) : 0
      const totalDefMod = 1 + dest.defenseBonus + frostBonus + unitDef + cityDef
      const summerOpenBonus = seasonName === 'Summer' && (dest.biome === 'plains' || dest.biome === 'ruins') ? 1.1 : 1
      const knightCharge = army.kind === 'knight' && dest.biome === 'plains' ? 1.15 : 1
      const pincerBonus = getPincerBonus(world, kingdomId, defender.ownerId)
      const demilPenalty =
        getActiveDecree(world)?.decreeId === 'demilitarize_passes' && isMountainPassTile(world, dest) ? 0.65 : 1
      const atkPower = army.strength * knightCharge * summerOpenBonus * pincerBonus * demilPenalty
      const defPower = defender.strength * totalDefMod

      const dmgToDef = Math.max(4, Math.round(atkPower * 0.62))
      const dmgToAtk = Math.max(3, Math.round(defPower * 0.48))
      defender.strength -= dmgToDef
      army.strength -= dmgToAtk
      army.movesLeft = 0

      recordAnim(world, {
        kind: 'battle',
        fromQ,
        fromR,
        q,
        r,
        attacker: kingdomId,
        defender: defender.ownerId,
        dmgToDef,
        dmgToAtk,
        isSiege: Boolean(destCity),
        hasSiegecraft: k.techs.includes('siegecraft'),
      })

      if (defender.strength <= 0) {
        world.armies = world.armies.filter((a) => a.id !== defender.id)
        dest.armyId = null
        logEvent(world, `${k.name}'s ${UNIT_STATS[army.kind].name} defeated ${KINGDOM_META[defender.ownerId].name} at (${q},${r})!`)
        if (army.strength > 0) {
          moveArmyToTile(world, army, dest)
          handleTileArrival(world, kingdomId, army, dest, destCity)
        } else {
          const oldTile = getHex(world, fromQ, fromR)
          if (oldTile) oldTile.armyId = null
          world.armies = world.armies.filter((a) => a.id !== army.id)
          logEvent(world, `Both armies fell in mutual carnage at (${q},${r}).`)
        }
      } else if (army.strength <= 0) {
        const oldTile = getHex(world, fromQ, fromR)
        if (oldTile) oldTile.armyId = null
        world.armies = world.armies.filter((a) => a.id !== army.id)
        logEvent(world, `${KINGDOM_META[defender.ownerId].name} repelled ${k.name}'s assault at (${q},${r}).`)
      } else {
        logEvent(world, `Skirmish at (${q},${r}): ${k.name} dealt ${dmgToDef}, took ${dmgToAtk}.`)
      }
      if (kingdomId === 'aurelia') trackPlayerStrategy(world, `Attacked ${KINGDOM_META[defender.ownerId].name} near (${q},${r})`)
      recomputeCrownPoints(world)
      return { ok: true, message: `Engaged enemy at (${q},${r}).` }
    }

    // Besiege undefended enemy or neutral city
    if (destCity && destCity.ownerId !== kingdomId) {
      const defMod = 1 + cityDefenseBonus(world, destCity)
      const siegeMult =
        (k.techs.includes('siegecraft') ? 1.45 : 1) * (k.auctionBoons?.includes('master_engineer') ? 1.25 : 1)
      const pincerBonus = getPincerBonus(world, kingdomId, destCity.ownerId)
      const demilPenalty =
        getActiveDecree(world)?.decreeId === 'demilitarize_passes' && isMountainPassTile(world, dest) ? 0.65 : 1
      const siegeDmg = Math.max(8, Math.round((army.strength * 1.15 * siegeMult * pincerBonus * demilPenalty) / Math.sqrt(defMod)))
      destCity.hp -= siegeDmg
      army.movesLeft = 0
      recordAnim(world, {
        kind: 'battle',
        fromQ,
        fromR,
        q,
        r,
        attacker: kingdomId,
        defender: destCity.ownerId || 'neutral',
        dmgToDef: siegeDmg,
        dmgToAtk: 4,
        isSiege: true,
        hasSiegecraft: k.techs.includes('siegecraft'),
      })

      if (destCity.hp <= 0) {
        const prevOwner = destCity.ownerId
        destCity.ownerId = kingdomId
        destCity.hp = Math.round(destCity.maxHp * 0.55)
        moveArmyToTile(world, army, dest)
        claimTerritoryAround(world, destCity.q, destCity.r, kingdomId)
        recordAnim(world, { kind: 'capture', q, r, kingdomId, cityName: destCity.name })
        logEvent(
          world,
          prevOwner
            ? `${k.name} captured ${destCity.name} from ${KINGDOM_META[prevOwner].name}!`
            : `${k.name} claimed the frontier Free City of ${destCity.name}!`,
        )
        if (prevOwner && RIVAL_IDS.includes(prevOwner)) {
          world.kingdoms[prevOwner].recentLosses.push(`Lost ${destCity.name} in Season ${world.season}`)
          if (!world.kingdoms[prevOwner].memory.citiesLostTo[kingdomId]) {
            world.kingdoms[prevOwner].memory.citiesLostTo[kingdomId] = []
          }
          world.kingdoms[prevOwner].memory.citiesLostTo[kingdomId].push(destCity.name)
          addGrudge(world, prevOwner, `${k.name} seized ${destCity.name} in Season ${world.season}`)
          queueAdaptation(world, prevOwner, `Lost city ${destCity.name} to ${k.name}`)
        }
        if (kingdomId === 'aurelia') trackPlayerStrategy(world, `Captured ${destCity.name}`)
      } else {
        army.strength = Math.max(2, army.strength - 4)
        logEvent(world, `${k.name} besieged ${destCity.name} with trebuchets (-${siegeDmg} HP, ${destCity.hp}/${destCity.maxHp} left).`)
      }
      recomputeCrownPoints(world)
      return { ok: true, message: `Besieged ${destCity.name} (-${siegeDmg} HP).` }
    }

    // Normal peaceful move
    army.movesLeft -= dist
    moveArmyToTile(world, army, dest)
    recordAnim(world, { kind: 'march', armyId: army.id, kingdomId, fromQ, fromR, toQ: q, toR: r })
    handleTileArrival(world, kingdomId, army, dest, destCity)
    recomputeCrownPoints(world)
    return { ok: true, message: `Moved ${army.id} to (${q},${r}).` }
  }

  if (order.type === 'recruit') {
    const city = world.cities.find((c) => c.id === order.cityId && c.ownerId === kingdomId)
    if (!city) return { ok: false, message: `City ${order.cityId} not owned by ${kingdomId}.` }
    if (city.recruitedThisSeason) return { ok: false, message: `${city.name} already recruited this season.` }
    if (getArmyAt(world, city.q, city.r)) return { ok: false, message: `${city.name} is already garrisoned.` }
    const spec = UNIT_STATS[order.unitKind]
    if (!spec || spec.kind === 'mercenary') return { ok: false, message: `Unknown unit kind ${order.unitKind}.` }
    if (k.gold < spec.gold || k.grain < spec.grain || k.iron < spec.iron) {
      return { ok: false, message: `Insufficient resources to recruit ${spec.name}.` }
    }
    k.gold -= spec.gold
    k.grain -= spec.grain
    k.iron -= spec.iron
    city.recruitedThisSeason = true
    const foundryBonus = city.buildings.includes('foundry') ? 4 : 0
    const ironcraftBonus = k.techs.includes('ironcraft') ? 5 : 0
    const citadelWonderBonus = k.wonders.includes('ironclad_citadel') ? 4 : 0
    const cartographyMoves = k.techs.includes('cartography') ? 1 : 0
    const army = makeArmy(
      `${kingdomId.slice(0, 3)}-${world.nextArmySerial++}`,
      kingdomId,
      spec.kind,
      city.q,
      city.r,
      foundryBonus + ironcraftBonus + citadelWonderBonus,
      cartographyMoves,
    )
    army.movesLeft = 0
    world.armies.push(army)
    const tile = getHex(world, city.q, city.r)
    if (tile) tile.armyId = army.id
    recordAnim(world, { kind: 'recruit', q: city.q, r: city.r, kingdomId, unitKind: spec.kind })
    logEvent(world, `${k.name} mustered a ${spec.name} in ${city.name}.`)
    if (kingdomId === 'aurelia') trackPlayerStrategy(world, `Recruited ${spec.name} at ${city.name}`)
    recomputeCrownPoints(world)
    return { ok: true, message: `Recruited ${spec.name} in ${city.name}.`, armyId: army.id }
  }

  if (order.type === 'hire_mercenary') {
    const city = world.cities.find((c) => c.id === order.cityId && c.ownerId === kingdomId)
    if (!city) return { ok: false, message: `City ${order.cityId} not owned by ${kingdomId}.` }
    const cost = mercenaryCostFor(world, kingdomId)
    if (k.gold < cost) return { ok: false, message: `Need ${cost} Gold to hire a Free Company mercenary band.` }

    // Spawn on city hex if unoccupied, otherwise an adjacent passable unoccupied hex
    let spawnTile = null
    if (!getArmyAt(world, city.q, city.r)) {
      spawnTile = getHex(world, city.q, city.r)
    } else {
      for (const n of hexNeighbors(city.q, city.r)) {
        const nt = getHex(world, n.q, n.r)
        if (nt && nt.passable && !getArmyAt(world, nt.q, nt.r)) {
          spawnTile = nt
          break
        }
      }
    }
    if (!spawnTile) return { ok: false, message: `No open hex around ${city.name} to deploy Mercenaries.` }

    k.gold -= cost
    const bonusStr = (k.techs.includes('ironcraft') ? 5 : 0) + (k.wonders.includes('ironclad_citadel') ? 4 : 0)
    const bonusMoves = k.techs.includes('cartography') ? 1 : 0
    const army = makeArmy(
      `mrc-${world.nextArmySerial++}`,
      kingdomId,
      'mercenary',
      spawnTile.q,
      spawnTile.r,
      bonusStr,
      bonusMoves,
    )
    army.movesLeft = 1 // Mercenaries arrive ready for immediate rapid deployment!
    world.armies.push(army)
    spawnTile.armyId = army.id
    recordAnim(world, { kind: 'recruit', q: spawnTile.q, r: spawnTile.r, kingdomId, unitKind: 'mercenary', isMercenary: true })
    logEvent(world, `${k.name} hired a Free Company mercenary band near ${city.name} (${cost} Gold)!`)
    if (kingdomId === 'aurelia') trackPlayerStrategy(world, `Hired Free Company mercenaries at ${city.name}`)
    recomputeCrownPoints(world)
    return { ok: true, message: `Hired Free Company mercenaries at (${spawnTile.q},${spawnTile.r}) for ${cost}g.`, armyId: army.id }
  }

  if (order.type === 'sway_city') {
    const city = world.cities.find((c) => c.id === order.cityId)
    if (!city) return { ok: false, message: `City ${order.cityId} not found.` }
    if (city.ownerId !== null) return { ok: false, message: `${city.name} is not an independent Free City.` }
    const cost = freeCitySwayCost(world, kingdomId, city)
    if (k.gold < cost.gold || k.influence < cost.influence) {
      return { ok: false, message: `Need ${cost.gold} Gold and ${cost.influence} Influence to sway ${city.name}.` }
    }
    k.gold -= cost.gold
    k.influence -= cost.influence
    city.ownerId = kingdomId
    city.maxHp = Math.max(city.maxHp, 55)
    city.hp = city.maxHp
    claimTerritoryAround(world, city.q, city.r, kingdomId)
    recordAnim(world, { kind: 'sway', q: city.q, r: city.r, kingdomId, cityName: city.name })
    logEvent(world, `Free City of ${city.name} swore fealty to ${k.name} through diplomatic sway!`)
    if (kingdomId === 'aurelia') trackPlayerStrategy(world, `Swayed Free City ${city.name} peacefully`)
    recomputeCrownPoints(world)
    return { ok: true, message: `${city.name} peacefully joined ${k.name}!` }
  }

  if (order.type === 'build') {
    const city = world.cities.find((c) => c.id === order.cityId && c.ownerId === kingdomId)
    if (!city) return { ok: false, message: `City ${order.cityId} not owned by ${kingdomId}.` }
    if (city.builtThisSeason) return { ok: false, message: `${city.name} already constructed this season.` }
    const spec = BUILDING_STATS[order.building]
    if (!spec) return { ok: false, message: `Unknown building ${order.building}.` }
    if (city.buildings.includes(spec.kind)) return { ok: false, message: `${city.name} already has a ${spec.name}.` }
    if (k.gold < spec.gold || k.iron < spec.iron) {
      return { ok: false, message: `Insufficient resources for ${spec.name}.` }
    }
    k.gold -= spec.gold
    k.iron -= spec.iron
    city.buildings.push(spec.kind)
    city.maxHp += spec.hpBonus
    city.hp = Math.min(city.maxHp, city.hp + spec.hpBonus)
    city.builtThisSeason = true
    recordAnim(world, { kind: 'build', q: city.q, r: city.r, kingdomId, building: spec.kind })
    logEvent(world, `${k.name} raised a ${spec.name} in ${city.name}.`)
    if (kingdomId === 'aurelia') trackPlayerStrategy(world, `Built ${spec.name} in ${city.name}`)
    recomputeCrownPoints(world)
    return { ok: true, message: `Built ${spec.name} in ${city.name}.` }
  }

  if (order.type === 'research') {
    const tech = TECH_CATALOG[order.tech]
    if (!tech) return { ok: false, message: `Unknown royal technology "${order.tech}".` }
    if (k.techs.includes(tech.id)) return { ok: false, message: `${k.name} has already researched ${tech.name}.` }
    if (k.gold < tech.gold || k.influence < tech.influence) {
      return { ok: false, message: `Need ${tech.gold} Gold and ${tech.influence} Influence for ${tech.name}.` }
    }
    k.gold -= tech.gold
    k.influence -= tech.influence
    k.techs.push(tech.id)

    // Immediate passive effects
    if (tech.id === 'cartography') {
      for (const a of world.armies) {
        if (a.ownerId === kingdomId) {
          a.maxMoves += 1
          a.movesLeft += 1
        }
      }
    } else if (tech.id === 'grand_concord') {
      for (const other of KINGDOM_IDS) {
        if (other === kingdomId) continue
        if (getTreaty(world, kingdomId, other).kind !== 'war') {
          world.kingdoms[other].relations[kingdomId] = clamp((world.kingdoms[other].relations[kingdomId] ?? 0) + 15, -100, 100)
          k.relations[other] = clamp((k.relations[other] ?? 0) + 15, -100, 100)
        }
      }
    }

    const cap = world.cities.find((c) => c.ownerId === kingdomId && c.isCapital) || world.cities.find((c) => c.ownerId === kingdomId)
    if (cap) recordAnim(world, { kind: 'research', q: cap.q, r: cap.r, kingdomId, techId: tech.id, name: tech.name })
    logEvent(world, `${k.name} unlocked Royal Doctrine: ${tech.name} (+${tech.crownPoints} CP)!`)
    if (kingdomId === 'aurelia') trackPlayerStrategy(world, `Researched ${tech.name}`)
    recomputeCrownPoints(world)
    return { ok: true, message: `Researched ${tech.name}! ${tech.effect}` }
  }

  if (order.type === 'build_wonder') {
    const wonder = WONDER_CATALOG[order.wonder]
    if (!wonder) return { ok: false, message: `Unknown World Wonder "${order.wonder}".` }
    if (world.wondersBuilt[wonder.id]) {
      const ownerName = KINGDOM_META[world.wondersBuilt[wonder.id].kingdomId]?.name || 'another realm'
      return { ok: false, message: `${wonder.name} has already been built by ${ownerName}!` }
    }
    const city = world.cities.find((c) => c.id === order.cityId && c.ownerId === kingdomId)
    if (!city) return { ok: false, message: `City ${order.cityId} not owned by ${kingdomId}.` }
    if (city.wonder) return { ok: false, message: `${city.name} already hosts a World Wonder.` }
    if (k.gold < wonder.gold || k.iron < wonder.iron || k.influence < wonder.influence) {
      return {
        ok: false,
        message: `Need ${wonder.gold}g / ${wonder.iron}ir / ${wonder.influence}inf to raise ${wonder.name}.`,
      }
    }
    k.gold -= wonder.gold
    k.iron -= wonder.iron
    k.influence -= wonder.influence
    city.wonder = wonder.id
    k.wonders.push(wonder.id)
    world.wondersBuilt[wonder.id] = { kingdomId, cityId: city.id, season: world.season }

    // Apply Wonder immediate empire passives
    if (wonder.id === 'ironclad_citadel') {
      city.maxHp += 55
      city.hp = city.maxHp
      for (const a of world.armies) {
        if (a.ownerId === kingdomId) {
          a.maxStrength += 4
          a.strength += 4
        }
      }
    } else if (wonder.id === 'sunspire_observatory') {
      for (const other of KINGDOM_IDS) {
        if (other === kingdomId) continue
        k.scoutedRivals[other] = { season: world.season, expiresSeason: world.maxSeasons + 10 }
      }
    }

    if (kingdomId === 'aurelia') {
      for (const rId of RIVAL_IDS) {
        addGrudge(world, rId, `House Aurelia claimed the ${wonder.name} in Season ${world.season}`)
      }
      trackPlayerStrategy(world, `Constructed World Wonder: ${wonder.name}`)
    }

    recordAnim(world, { kind: 'wonder', q: city.q, r: city.r, kingdomId, wonderId: wonder.id, name: wonder.name })
    logEvent(world, `WORLD WONDER: ${k.name} completed the ${wonder.name} in ${city.name} (+${wonder.crownPoints} CP)!`)
    recomputeCrownPoints(world)
    return { ok: true, message: `Completed World Wonder: ${wonder.name} in ${city.name}!` }
  }

  if (order.type === 'caravan') {
    const from = world.cities.find((c) => c.id === order.fromCityId && c.ownerId === kingdomId)
    const to = world.cities.find((c) => c.id === order.toCityId && c.ownerId)
    if (!from || !to || from.id === to.id) return { ok: false, message: 'Invalid caravan route.' }
    const activeDecree = getActiveDecree(world)
    if (to.ownerId !== kingdomId) {
      if (
        activeDecree?.decreeId === 'embargo_leader' &&
        (activeDecree.targetKingdomId === kingdomId || activeDecree.targetKingdomId === to.ownerId)
      ) {
        return {
          ok: false,
          message: `Continental Congress Embargo blocks foreign caravans involving ${KINGDOM_META[activeDecree.targetKingdomId]?.name || activeDecree.targetKingdomId}!`,
        }
      }
      const t = getTreaty(world, kingdomId, to.ownerId)
      const openCharter = activeDecree?.decreeId === 'open_trade_charter' && t.kind !== 'war'
      if (!openCharter && !['trade_pact', 'alliance'].includes(t.kind)) {
        return { ok: false, message: `Need a Trade Pact or Alliance with ${KINGDOM_META[to.ownerId].name} to send a caravan there.` }
      }
    }
    if (k.gold < CARAVAN_COST.gold) return { ok: false, message: 'Need 15 Gold to outfit a Trade Caravan.' }
    k.gold -= CARAVAN_COST.gold
    const dist = hexDist(from.q, from.r, to.q, to.r)
    const fairMult = world.event.id === 'grand_fair' ? 1.5 : 1
    const autumnMult = seasonName === 'Autumn' ? 1.45 : 1
    const bankingMult = k.techs.includes('guild_banking') ? 1.35 : 1
    const bazaarMult = k.wonders.includes('grand_bazaar') ? 1.5 : 1
    const charterMult = activeDecree?.decreeId === 'open_trade_charter' ? 1.3 : 1
    const foreignBonus = to.ownerId !== kingdomId ? 14 : 6
    const payout = Math.round((16 + dist * 2 + foreignBonus) * fairMult * autumnMult * bankingMult * bazaarMult * charterMult)
    k.gold += payout
    k.influence += to.ownerId !== kingdomId ? 5 : 2
    k.caravansCompleted++
    if (to.ownerId !== kingdomId) {
      world.kingdoms[to.ownerId].gold += Math.round(payout * 0.45)
      world.kingdoms[to.ownerId].relations[kingdomId] = clamp((world.kingdoms[to.ownerId].relations[kingdomId] ?? 0) + 4, -100, 100)
    }
    const caravan = {
      id: `car-${world.nextCaravanSerial++}`,
      ownerId: kingdomId,
      fromQ: from.q,
      fromR: from.r,
      toQ: to.q,
      toR: to.r,
      payout,
      season: world.season,
    }
    world.caravans.push(caravan)
    if (world.caravans.length > 10) world.caravans.shift()
    recordAnim(world, { kind: 'caravan', kingdomId, fromQ: from.q, fromR: from.r, toQ: to.q, toR: to.r, payout })
    logEvent(world, `${k.name}'s Trade Caravan reached ${to.name} (+${payout} Gold).`)
    if (kingdomId === 'aurelia') trackPlayerStrategy(world, `Dispatched Trade Caravan to ${to.name}`)
    recomputeCrownPoints(world)
    return { ok: true, message: `Caravan delivered +${payout} Gold.` }
  }

  if (order.type === 'treaty') {
    const rivalId = order.rivalId
    if (!KINGDOM_IDS.includes(rivalId) || rivalId === kingdomId) return { ok: false, message: 'Invalid treaty target.' }
    const rival = world.kingdoms[rivalId]
    const current = getTreaty(world, kingdomId, rivalId).kind
    const kind = order.treatyKind
    const note = String(order.note || '').slice(0, 120)

    world.inbox.push({
      id: `msg-${world.nextMsgSerial++}`,
      season: world.season,
      fromId: kingdomId,
      toId: rivalId,
      kind,
      note: note || `Proposal: ${kind.replace('_', ' ')}`,
    })
    if (world.inbox.length > 30) world.inbox.shift()

    if (kind === 'war') {
      if (current !== 'war') {
        setTreaty(world, kingdomId, rivalId, 'war', { brokenBy: kingdomId })
        recordAnim(world, { kind: 'treaty', from: kingdomId, to: rivalId, treatyKind: 'war', label: 'War Declared' })
        logEvent(world, `${k.name} declared WAR upon ${rival.name}!`)
      }
      return { ok: true, message: `Declared war on ${rival.name}.` }
    }

    if (k.influence < 8) return { ok: false, message: 'Need at least 8 Influence to send a treaty proposal.' }
    k.influence -= 8

    const rel = rival.relations[kingdomId] ?? 0
    const betrayed = Boolean(rival.betrayedBy[kingdomId])
    let threshold = 0
    if (kind === 'non_aggression') threshold = -10
    else if (kind === 'trade_pact') threshold = rivalId === 'azure' ? -5 : 8
    else if (kind === 'alliance') threshold = rivalId === 'sylvan' ? 22 : 32
    else if (kind === 'peace') threshold = -25

    const accepted = !betrayed && rel >= threshold
    if (accepted) {
      const nextKind = kind === 'peace' ? 'non_aggression' : kind
      setTreaty(world, kingdomId, rivalId, nextKind)
      rival.relations[kingdomId] = clamp(rel + 12, -100, 100)
      k.relations[rivalId] = clamp((k.relations[rivalId] ?? 0) + 12, -100, 100)
      recordAnim(world, { kind: 'treaty', from: kingdomId, to: rivalId, treatyKind: nextKind, label: nextKind.replace('_', ' ') })
      logEvent(world, `${k.name} and ${rival.name} sealed a ${nextKind.replace('_', ' ')}!`)
      if (kingdomId === 'aurelia') trackPlayerStrategy(world, `Formed ${nextKind} with ${rival.name}`)
      recomputeCrownPoints(world)
      return { ok: true, message: `${rival.name} accepted ${nextKind.replace('_', ' ')}!` }
    } else {
      rival.relations[kingdomId] = clamp(rel + 3, -100, 100)
      logEvent(world, `${rival.name} declined ${k.name}'s ${kind.replace('_', ' ')} offer for now.`)
      return { ok: true, message: `${rival.name} declined the ${kind.replace('_', ' ')} proposal (relation ${rel}).` }
    }
  }

  if (order.type === 'spy') {
    const rivalId = order.rivalId
    if (!KINGDOM_IDS.includes(rivalId) || rivalId === kingdomId) return { ok: false, message: 'Invalid espionage target.' }
    const spyKind = order.spyKind === 'sabotage' ? 'sabotage' : 'scout'
    const cost = spyCostFor(world, kingdomId, spyKind)
    if (k.gold < cost.gold || k.influence < cost.influence) {
      return { ok: false, message: `Need ${cost.gold} Gold and ${cost.influence} Influence for ${spyKind}.` }
    }
    k.gold -= cost.gold
    k.influence -= cost.influence
    const rival = world.kingdoms[rivalId]
    const hasSpycraft = k.techs.includes('spycraft')
    if (spyKind === 'scout') {
      k.scoutedRivals[rivalId] = {
        season: world.season,
        expiresSeason: world.season + (hasSpycraft ? 8 : 4),
      }
      // Uncover any Secret Back-Channel Pacts involving the scouted rival!
      const uncovered = []
      for (const p of world.secretPacts || []) {
        if (world.season > p.expiresSeason) continue
        if (p.parties.includes(rivalId) && !p.parties.includes(kingdomId) && !p.uncoveredBy.includes(kingdomId)) {
          p.uncoveredBy.push(kingdomId)
          uncovered.push(p)
          const pNames = p.parties.map((id) => KINGDOM_META[id]?.name || id).join(' & ')
          const tName = KINGDOM_META[p.targetId]?.name || p.targetId
          logEvent(world, `ESPIONAGE BREAKTHROUGH: ${k.name} uncovered a SECRET PACT between ${pNames} targeting ${tName}!`)
          if (p.targetId === kingdomId) {
            for (const conspirator of p.parties) {
              addGrudge(world, kingdomId, `${KINGDOM_META[conspirator]?.name || conspirator} plotted a secret pincer against us`)
            }
          }
        }
      }
      recordAnim(world, { kind: 'spy', from: kingdomId, to: rivalId, spyKind: 'scout', uncoveredCount: uncovered.length })
      logEvent(world, `${k.name}'s spies infiltrated ${rival.name} and uncovered their sovereign doctrine!`)
      if (kingdomId === 'aurelia') trackPlayerStrategy(world, `Scouted ${rival.name}'s doctrine`)
      return {
        ok: true,
        uncoveredSecretPacts: uncovered.length,
        message:
          uncovered.length > 0
            ? `Revealed ${rival.name}'s doctrine AND uncovered ${uncovered.length} Secret Back-Channel Pact!`
            : `Revealed ${rival.name}'s active doctrine and war plans.`,
      }
    } else {
      const stolenGold = Math.min(rival.gold, hasSpycraft ? 33 : 22)
      const lostIron = Math.min(rival.iron, hasSpycraft ? 18 : 12)
      const cityDmg = hasSpycraft ? 18 : 10
      rival.gold -= stolenGold
      rival.iron -= lostIron
      const borderCity = world.cities.find((c) => c.ownerId === rivalId)
      if (borderCity) borderCity.hp = Math.max(10, borderCity.hp - cityDmg)
      rival.relations[kingdomId] = clamp((rival.relations[kingdomId] ?? 0) - 18, -100, 100)
      if (rival.memory) rival.memory.borderProvocations += 1
      addGrudge(world, rivalId, `${k.name}'s spies sabotaged our realm in Season ${world.season}`)
      recordAnim(world, { kind: 'spy', from: kingdomId, to: rivalId, spyKind: 'sabotage' })
      logEvent(world, `${k.name}'s agents sabotaged ${rival.name} (-${stolenGold} Gold, -${lostIron} Iron)!`)
      if (kingdomId === 'aurelia') trackPlayerStrategy(world, `Sabotaged ${rival.name}`)
      recomputeCrownPoints(world)
      return { ok: true, message: `Sabotaged ${rival.name}: -${stolenGold} Gold, -${lostIron} Iron.` }
    }
  }

  if (order.type === 'bid_auction') {
    const auc = world.activeAuction
    if (!auc || auc.status !== 'open') {
      return { ok: false, message: 'No Sealed Continental Auction is currently open.' }
    }
    if (order.auctionId && order.auctionId !== auc.id) {
      return { ok: false, message: `Auction "${order.auctionId}" is not the active auction ("${auc.id}").` }
    }
    const bid = Math.floor(Number(order.goldBid))
    if (!Number.isFinite(bid) || bid < auc.reserveGold) {
      return { ok: false, message: `Sealed bid must be at least the reserve of ${auc.reserveGold} Gold.` }
    }
    const prevBid = auc.bids?.[kingdomId]?.amount || 0
    const netNeed = bid - prevBid
    if (netNeed > k.gold) {
      return { ok: false, message: `Insufficient Gold to place sealed bid of ${bid}g (have ${k.gold + prevBid}g total).` }
    }
    k.gold -= netNeed
    auc.bids[kingdomId] = { amount: bid, season: world.season }
    if (kingdomId === 'aurelia') trackPlayerStrategy(world, `Submitted sealed auction bid (${bid}g) for ${auc.name}`)
    recomputeCrownPoints(world)
    return {
      ok: true,
      message: `Sealed bid of ${bid} Gold escrowed for "${auc.name}" (revealed when the season ends).`,
    }
  }

  if (order.type === 'vote_congress') {
    const cong = world.activeCongress
    if (!cong || cong.status !== 'open') {
      return { ok: false, message: 'No Continental Congress resolution is currently open for voting.' }
    }
    const rawChoice = String(order.voteChoice ?? order.choice ?? '').toLowerCase()
    const choice = rawChoice === 'aye' || rawChoice === 'nay' ? rawChoice : null
    if (!choice) return { ok: false, message: 'Congress vote choice must be "aye" or "nay".' }
    const weight = Math.floor(Number(order.influenceWeight))
    if (!Number.isFinite(weight) || weight < 1) {
      return { ok: false, message: 'Congress vote requires an influenceWeight of at least 1.' }
    }
    const prevWeight = cong.votes?.[kingdomId]?.weight || 0
    const netInf = weight - prevWeight
    if (netInf > k.influence) {
      return { ok: false, message: `Insufficient Influence for vote weight ${weight} (have ${k.influence + prevWeight}).` }
    }
    k.influence -= netInf
    cong.votes[kingdomId] = { choice, weight, season: world.season }
    logEvent(world, `${k.name} cast ${weight} Influence ${choice.toUpperCase()} on "${cong.name}".`)
    if (kingdomId === 'aurelia') trackPlayerStrategy(world, `Voted ${choice.toUpperCase()} (${weight} inf) on ${cong.name}`)
    recomputeCrownPoints(world)
    return {
      ok: true,
      message: `Cast ${weight} Influence ${choice.toUpperCase()} for Continental Congress "${cong.name}".`,
    }
  }

  if (order.type === 'secret_pact') {
    const rivalId = order.rivalId
    const targetId = order.targetId
    if (!KINGDOM_IDS.includes(rivalId) || rivalId === kingdomId) {
      return { ok: false, message: `Invalid secret pact partner "${rivalId}".` }
    }
    if (!KINGDOM_IDS.includes(targetId) || targetId === kingdomId || targetId === rivalId) {
      return { ok: false, message: `Secret pact target "${targetId}" must be a third kingdom distinct from both parties.` }
    }
    if (getTreaty(world, kingdomId, rivalId).kind === 'war') {
      return { ok: false, message: `Cannot negotiate a secret back-channel pact with ${KINGDOM_META[rivalId].name} while at war.` }
    }
    if (hasSecretPact(world, kingdomId, rivalId, targetId)) {
      return { ok: false, message: `An active secret pact with ${KINGDOM_META[rivalId].name} against ${KINGDOM_META[targetId].name} already exists.` }
    }
    if (k.influence < SECRET_PACT_COST.influence) {
      return { ok: false, message: `Need ${SECRET_PACT_COST.influence} Influence to dispatch secret back-channel couriers.` }
    }
    k.influence -= SECRET_PACT_COST.influence

    const rival = world.kingdoms[rivalId]
    const ranked = [...KINGDOM_IDS].sort((a, b) => world.kingdoms[b].crownPoints - world.kingdoms[a].crownPoints)
    const leaderId = ranked[0]
    const rel = rival.relations[kingdomId] ?? 0
    const rivalDislikesTarget =
      (rival.relations[targetId] ?? 0) < 12 || getTreaty(world, rivalId, targetId).kind === 'war'
    const targetIsLeader = targetId === leaderId
    const accepted =
      !rival.betrayedBy[kingdomId] &&
      (rel >= 0 || (targetIsLeader && rel >= -18) || (rivalDislikesTarget && rel >= -12))

    if (!accepted) {
      return {
        ok: true,
        accepted: false,
        message: `${rival.name} quietly declined the secret back-channel pact against ${KINGDOM_META[targetId].name}.`,
      }
    }

    const parties = kingdomId < rivalId ? [kingdomId, rivalId] : [rivalId, kingdomId]
    const pact = {
      id: `sp-${world.nextSecretPactSerial++}`,
      parties,
      proposerId: kingdomId,
      targetId,
      sinceSeason: world.season,
      expiresSeason: world.season + 6,
      uncoveredBy: [],
    }
    world.secretPacts.push(pact)
    rival.relations[kingdomId] = clamp(rel + 8, -100, 100)
    k.relations[rivalId] = clamp((k.relations[rivalId] ?? 0) + 8, -100, 100)
    if (kingdomId === 'aurelia') {
      logEvent(
        world,
        `BACK-CHANNEL SEALED: House Aurelia & ${rival.name} agreed to a Secret Pincer Pact against ${KINGDOM_META[targetId].name}!`,
      )
      trackPlayerStrategy(world, `Sealed secret pact with ${rival.name} against ${KINGDOM_META[targetId].name}`)
    }
    recomputeCrownPoints(world)
    return {
      ok: true,
      accepted: true,
      pactId: pact.id,
      message: `Secret Pincer Pact sealed with ${rival.name} against ${KINGDOM_META[targetId].name} (+20%–25% flank bonus; hidden from third parties)!`,
    }
  }

  return { ok: false, message: `Unsupported order type: ${order.type}` }
}

// Resolve a player's response ('accept' | 'counter' | 'defy') to an unsolicited rival emissary decree.
export function resolveEmissaryChoice(world, choice) {
  const em = world.pendingEmissary
  if (!em) return { ok: false, message: 'No active Royal Emissary awaits your answer.' }
  const mode = ['accept', 'counter', 'defy'].includes(choice) ? choice : null
  if (!mode) return { ok: false, message: 'Choice must be accept, counter, or defy.' }

  const player = world.kingdoms.aurelia
  const rival = world.kingdoms[em.rivalId]
  const meta = KINGDOM_META[em.rivalId]
  let outcomeText = ''

  if (mode === 'accept') {
    const g = Math.min(player.gold, Math.max(0, Number(em.demandGold) || 0))
    const ir = Math.min(player.iron, Math.max(0, Number(em.demandIron) || 0))
    const gr = Math.min(player.grain, Math.max(0, Number(em.demandGrain) || 0))
    player.gold -= g
    rival.gold += g
    player.iron -= ir
    rival.iron += ir
    player.grain -= gr
    rival.grain += gr

    if (em.kind === 'royal_marriage') {
      const nextTreaty = ['alliance', 'trade_pact'].includes(em.proposedTreaty) ? em.proposedTreaty : 'alliance'
      setTreaty(world, 'aurelia', em.rivalId, nextTreaty)
      rival.relations.aurelia = clamp((rival.relations.aurelia ?? 0) + 25, -100, 100)
      player.relations[em.rivalId] = clamp((player.relations[em.rivalId] ?? 0) + 25, -100, 100)
      player.influence += 10
      player.royalMarriages = (player.royalMarriages || 0) + 1
      outcomeText = `Royal Marriage sealed with ${meta.name}! (${nextTreaty.replace('_', ' ')}, +10 Influence, +6 CP)`
      recordAnim(world, { kind: 'treaty', from: 'aurelia', to: em.rivalId, treatyKind: nextTreaty, label: 'Royal Marriage!' })
    } else if (em.kind === 'secret_backstab' && em.targetRivalId && RIVAL_IDS.includes(em.targetRivalId) && em.targetRivalId !== em.rivalId) {
      const targetMeta = KINGDOM_META[em.targetRivalId]
      const pact = em.proposedTreaty === 'alliance' ? 'alliance' : 'trade_pact'
      setTreaty(world, 'aurelia', em.rivalId, pact)
      setTreaty(world, 'aurelia', em.targetRivalId, 'war', { brokenBy: 'aurelia' })
      setTreaty(world, em.rivalId, em.targetRivalId, 'war', { brokenBy: em.rivalId })
      player.gold += 25
      rival.relations.aurelia = clamp((rival.relations.aurelia ?? 0) + 20, -100, 100)
      outcomeText = `Secret pact struck with ${meta.name} (+25 Gold war chest); war erupted against ${targetMeta.name}!`
      recordAnim(world, { kind: 'treaty', from: 'aurelia', to: em.targetRivalId, treatyKind: 'war', label: 'Secret Backstab!' })
    } else {
      const nextTreaty = ['non_aggression', 'trade_pact', 'alliance'].includes(em.proposedTreaty)
        ? em.proposedTreaty
        : getTreaty(world, 'aurelia', em.rivalId).kind === 'war'
          ? 'non_aggression'
          : getTreaty(world, 'aurelia', em.rivalId).kind === 'none'
            ? 'non_aggression'
            : getTreaty(world, 'aurelia', em.rivalId).kind
      setTreaty(world, 'aurelia', em.rivalId, nextTreaty)
      rival.relations.aurelia = clamp((rival.relations.aurelia ?? 0) + 18, -100, 100)
      if (rival.memory?.grudges?.length) rival.memory.grudges.pop()
      outcomeText = `Accepted ${meta.name}'s decree (${g ? `-${g}g ` : ''}${ir ? `-${ir}ir ` : ''}→ ${nextTreaty.replace('_', ' ')}).`
      recordAnim(world, { kind: 'treaty', from: 'aurelia', to: em.rivalId, treatyKind: nextTreaty, label: 'Decree Accepted' })
    }
  } else if (mode === 'counter') {
    const infSpend = Math.min(player.influence, 10)
    const goldSpend = infSpend >= 10 ? Math.min(player.gold, Math.floor((Number(em.demandGold) || 0) * 0.4)) : Math.min(player.gold, Math.ceil((Number(em.demandGold) || 0) * 0.5))
    player.influence -= infSpend
    player.gold -= goldSpend
    rival.gold += goldSpend
    rival.relations.aurelia = clamp((rival.relations.aurelia ?? 0) + 6, -100, 100)
    const cur = getTreaty(world, 'aurelia', em.rivalId).kind
    if (cur === 'none') setTreaty(world, 'aurelia', em.rivalId, 'non_aggression')
    outcomeText = `Countered ${meta.name}'s envoy with deft diplomacy (-${infSpend} Inf${goldSpend ? `, -${goldSpend}g` : ''}; hostilities averted).`
  } else {
    // Defy!
    player.influence += 12
    const relDrop = em.kind === 'royal_marriage' || em.kind === 'secret_backstab' ? -10 : -22
    rival.relations.aurelia = clamp((rival.relations.aurelia ?? 0) + relDrop, -100, 100)
    addGrudge(world, em.rivalId, `House Aurelia defied our royal emissary in Season ${world.season}`)
    let warSparked = false
    if (em.kind === 'ultimatum' || em.kind === 'tribute_demand') {
      if (rival.relations.aurelia <= -18 || em.rivalId === 'ironhold') {
        setTreaty(world, 'aurelia', em.rivalId, 'war')
        warSparked = true
        recordAnim(world, { kind: 'treaty', from: em.rivalId, to: 'aurelia', treatyKind: 'war', label: 'Ultimatum Defied!' })
      }
    } else if (em.kind === 'coalition_warning') {
      if (em.targetRivalId && world.kingdoms[em.targetRivalId]) {
        world.kingdoms[em.targetRivalId].relations.aurelia = clamp(
          (world.kingdoms[em.targetRivalId].relations.aurelia ?? 0) - 12,
          -100,
          100,
        )
      }
      if (rival.relations.aurelia <= -20) {
        setTreaty(world, 'aurelia', em.rivalId, 'war')
        warSparked = true
      }
    }
    outcomeText = warSparked
      ? `Defied ${meta.name}'s emissary (+12 Influence) — ${meta.name} declared WAR!`
      : `Defied ${meta.name}'s envoy (+12 Influence, ${relDrop} Relation).`
  }

  world.emissaryHistory.unshift({
    ...em,
    resolvedSeason: world.season,
    choice: mode,
    outcomeText,
  })
  if (world.emissaryHistory.length > 16) world.emissaryHistory.length = 16
  world.pendingEmissary = null

  logEvent(world, `ROYAL EMISSARY: ${outcomeText}`)
  trackPlayerStrategy(world, `Emissary (${meta.name}): ${mode}`)
  recomputeCrownPoints(world)
  checkVictory(world)

  return { ok: true, choice: mode, message: outcomeText }
}

function moveArmyToTile(world, army, dest) {
  const prev = getHex(world, army.q, army.r)
  if (prev && prev.armyId === army.id) prev.armyId = null
  army.q = dest.q
  army.r = dest.r
  dest.armyId = army.id
  if (!dest.cityId) dest.ownerId = army.ownerId
}

function handleTileArrival(world, kingdomId, army, dest, destCity) {
  const k = world.kingdoms[kingdomId]
  if (dest.hasRelic && !dest.relicClaimed) {
    dest.relicClaimed = true
    dest.hasRelic = false
    k.relics++
    k.gold += 25
    k.influence += 15
    recordAnim(world, { kind: 'relic', q: dest.q, r: dest.r, kingdomId, name: dest.relicName || 'Ancient Relic' })
    logEvent(world, `${k.name} claimed the ${dest.relicName || 'Ancient Relic'} at (${dest.q},${dest.r}) (+14 CP)!`)
    if (kingdomId === 'aurelia') trackPlayerStrategy(world, `Claimed relic at ${dest.relicName || `${dest.q},${dest.r}`}`)
  }
  if (destCity && destCity.ownerId === kingdomId) {
    army.strength = Math.min(army.maxStrength, army.strength + 2)
  }
}

function claimTerritoryAround(world, q, r, kingdomId) {
  const center = getHex(world, q, r)
  if (center) center.ownerId = kingdomId
  for (const n of hexNeighbors(q, r)) {
    const nt = getHex(world, n.q, n.r)
    if (nt && BIOME_STATS[nt.biome].passable && !nt.cityId) nt.ownerId = kingdomId
  }
}

function trackPlayerStrategy(world, note) {
  const entry = `S${world.season}: ${note}`
  world.playerActionHistory.push(entry)
  if (world.playerActionHistory.length > 24) world.playerActionHistory.shift()
}

// Advance world economy, seasonal cycle (Spring/Summer/Autumn/Winter), attrition, healing, and Crown Points.
export function advanceSeasonEconomy(world) {
  const closingSeasonName = getSeasonName(world.season)
  const nextSeasonName = getSeasonName(world.season + 1)

  // 0. Resolve any open Sealed Continental Auction or Continental Congress vote from the closing season
  if (world.activeAuction && world.activeAuction.status === 'open') {
    resolveActiveAuction(world)
  }
  if (world.activeCongress && world.activeCongress.status === 'open') {
    resolveActiveCongress(world)
  }

  const activeDecree = getActiveDecree(world)

  // 1. Collect resource yields, tech/wonder passives, upkeep, and Winter attrition
  for (const id of KINGDOM_IDS) {
    const k = world.kingdoms[id]
    const myCities = world.cities.filter((c) => c.ownerId === id)
    const myTiles = world.hexes.filter((h) => h.ownerId === id)
    const myArmies = world.armies.filter((a) => a.ownerId === id)

    let dGold = 12 + myCities.length * 10
    let dGrain = 8 + myCities.length * 6
    let dIron = 4 + myCities.length * 3
    let dInfluence = 6 + k.relics * 3

    // Continental Congress active decree passives
    if (activeDecree?.decreeId === 'winter_relief_compact') {
      dGrain += 12
    }
    if (activeDecree?.decreeId === 'demilitarize_passes') {
      const atWar = KINGDOM_IDS.some((other) => other !== id && getTreaty(world, id, other).kind === 'war')
      if (!atWar) dInfluence += 6
    }

    for (const t of myTiles) {
      dGold += Math.floor(t.yieldGold / 2)
      dGrain += Math.floor(t.yieldGrain / 2)
      dIron += Math.floor(t.yieldIron / 2)
    }

    // Tech & Wonder yields
    if (k.techs.includes('ironcraft')) {
      const hillsAndFoundries =
        myTiles.filter((t) => t.biome === 'hills').length +
        myCities.filter((c) => c.buildings.includes('foundry')).length
      dIron += Math.min(12, Math.max(3, hillsAndFoundries * 3))
    }
    if (k.techs.includes('guild_banking')) dGold += 10
    if (k.techs.includes('grand_concord')) dInfluence += 10
    if (k.wonders.includes('sunspire_observatory')) dInfluence += 12
    if (k.wonders.includes('grand_bazaar')) dGold += 22

    // Spring river floods boost Grain by +40% and city repair by +2
    if (closingSeasonName === 'Spring') {
      dGrain = Math.round(dGrain * 1.4)
    }

    for (const c of myCities) {
      c.recruitedThisSeason = false
      c.builtThisSeason = false
      const springHeal = closingSeasonName === 'Spring' ? 2 : 0
      const reliefHeal = activeDecree?.decreeId === 'winter_relief_compact' ? 4 : 0
      c.hp = Math.min(c.maxHp, c.hp + (c.buildings.includes('granary') ? 8 : 4) + springHeal + reliefHeal)
      for (const b of c.buildings) {
        const spec = BUILDING_STATS[b]
        if (!spec) continue
        dGold += spec.goldYield
        dGrain += spec.grainYield
        dIron += spec.ironYield
        dInfluence += spec.influenceYield
      }
    }

    // Treaty income (boosted in Autumn and by Guild Banking / Grand Fair; halved if embargoed by Congress)
    const isEmbargoed = activeDecree?.decreeId === 'embargo_leader' && activeDecree.targetKingdomId === id
    for (const other of KINGDOM_IDS) {
      if (other === id) continue
      const t = getTreaty(world, id, other)
      if (t.kind === 'trade_pact' || t.kind === 'alliance') {
        let tradeBonus = world.event.id === 'grand_fair' ? 18 : 12
        if (closingSeasonName === 'Autumn') tradeBonus += 5
        if (k.techs.includes('guild_banking')) tradeBonus += 6
        if (isEmbargoed) tradeBonus = Math.floor(tradeBonus * 0.5)
        dGold += tradeBonus
        dInfluence += 3
      }
      if (t.kind === 'alliance') dInfluence += 4
    }

    // Army upkeep, Winter attrition for unsupplied armies, healing, and next-season movement refresh
    const upkeepGrain = myArmies.length * 3
    dGrain -= upkeepGrain

    for (const a of myArmies) {
      // Winter snow attrition for unsupplied armies far from friendly cities
      if (closingSeasonName === 'Winter' && !isArmySupplied(world, a)) {
        const baseLoss = k.techs.includes('cartography') ? 2 : 4
        const loss = activeDecree?.decreeId === 'winter_relief_compact' ? Math.max(1, Math.floor(baseLoss / 2)) : baseLoss
        const prevStr = a.strength
        a.strength = Math.max(3, a.strength - loss)
        if (prevStr > a.strength) {
          recordAnim(world, { kind: 'attrition', q: a.q, r: a.r, kingdomId: id, loss: prevStr - a.strength })
          logEvent(world, `Winter frostbit ${k.name}'s unsupplied ${UNIT_STATS[a.kind].name} at (${a.q},${a.r}) (-${prevStr - a.strength} Str).`)
        }
      } else {
        const city = getCityAt(world, a.q, a.r)
        if (city && city.ownerId === id) {
          a.strength = Math.min(a.maxStrength, a.strength + (city.buildings.includes('granary') ? 5 : 3))
        } else {
          const tile = getHex(world, a.q, a.r)
          if (tile && tile.ownerId === id) a.strength = Math.min(a.maxStrength, a.strength + 1)
        }
      }

      // Summer open campaigning grants +1 movement!
      a.movesLeft = a.maxMoves + (nextSeasonName === 'Summer' ? 1 : 0)
    }

    k.gold = Math.max(0, k.gold + dGold)
    k.grain = Math.max(0, k.grain + dGrain)
    k.iron = Math.max(0, k.iron + dIron)
    k.influence = Math.max(0, k.influence + dInfluence)
  }

  // 2. Track border provocations for rival Sovereign Memory
  const playerArmies = world.armies.filter((a) => a.ownerId === 'aurelia')
  for (const rId of RIVAL_IDS) {
    const treaty = getTreaty(world, 'aurelia', rId).kind
    if (treaty === 'alliance') continue
    const rivalCities = world.cities.filter((c) => c.ownerId === rId)
    for (const rc of rivalCities) {
      const threat = playerArmies.find((a) => hexDist(a.q, a.r, rc.q, rc.r) <= 2)
      if (threat) {
        world.kingdoms[rId].memory.borderProvocations += 1
        addGrudge(world, rId, `House Aurelia massed troops near ${rc.name} in Season ${world.season}`)
        break
      }
    }
  }

  // 3. Advance season number, update 4-Season map passability (Winter frozen passes!), and trigger Seasonal Event
  world.season += 1
  world.event = buildSeasonalEvent(world.season)
  const { isWinter } = applySeasonalMapState(world)
  if (isWinter) {
    logEvent(world, `WINTER DESCENDS: Mountain passes are frozen impassable; shelter armies near cities to avoid frost attrition!`)
  } else if (nextSeasonName === 'Summer') {
    logEvent(world, `SUMMER CAMPAIGNING: Clear skies grant +1 Army movement and open-field momentum!`)
  } else if (nextSeasonName === 'Autumn') {
    logEvent(world, `AUTUMN TRADE WINDS: Trade Caravans yield +45% Gold across the continent!`)
  } else if (nextSeasonName === 'Spring') {
    logEvent(world, `SPRING THAW: Frozen mountain passes reopen and river floods enrich valley harvests!`)
  }

  // Apply instant seasonal event effects
  if (world.event.id === 'bountiful_harvest') {
    for (const id of KINGDOM_IDS) {
      world.kingdoms[id].grain += 14
      world.kingdoms[id].gold += 10
    }
  } else if (world.event.id === 'iron_vein') {
    for (const id of KINGDOM_IDS) {
      const hasHillsOrFoundry =
        world.hexes.some((h) => h.ownerId === id && h.biome === 'hills') ||
        world.cities.some((c) => c.ownerId === id && c.buildings.includes('foundry'))
      if (hasHillsOrFoundry) world.kingdoms[id].iron += 12
    }
  } else if (world.event.id === 'relic_awakening') {
    for (const id of KINGDOM_IDS) {
      world.kingdoms[id].influence += world.kingdoms[id].relics * 8
    }
  } else if (world.event.id === 'border_raiders') {
    for (const c of world.cities) {
      if (c.ownerId && !c.buildings.includes('citadel') && !getArmyAt(world, c.q, c.r)) {
        c.hp = Math.max(10, c.hp - 5)
      }
    }
  } else if (world.event.id === 'diplomatic_conclave') {
    for (const t of Object.values(world.treaties)) {
      if (['non_aggression', 'trade_pact', 'alliance'].includes(t.kind)) {
        world.kingdoms[t.a].influence += 8
        world.kingdoms[t.b].influence += 8
      }
    }
  }

  // 4. Expire old Congress decrees & Secret Pacts, then spawn scheduled Congress (every 4s) & Auctions (every 5s)
  if (world.activeDecree && world.season > world.activeDecree.expiresSeason) {
    logEvent(world, `Congress Decree "${world.activeDecree.name}" expired.`)
    world.activeDecree = null
  }
  if (world.secretPacts?.length) {
    world.secretPacts = world.secretPacts.filter((p) => world.season <= p.expiresSeason)
  }

  if (world.season <= world.maxSeasons && world.season % 4 === 0) {
    const rivalsSorted = [...RIVAL_IDS].sort(
      (a, b) => world.kingdoms[a].crownPoints - world.kingdoms[b].crownPoints,
    )
    const target = rivalsSorted[0]
    queueAdaptation(world, target, `Season ${world.season} Grand Strategic Review (rank behind leader)`)
    spawnCongressForSeason(world)
  }

  if (world.season <= world.maxSeasons && world.season % 5 === 0) {
    spawnAuctionForSeason(world)
  }

  checkVictory(world)
  for (const id of KINGDOM_IDS) {
    const k = world.kingdoms[id]
    if (!k.crownPointHistory) k.crownPointHistory = []
    k.crownPointHistory.push({ season: world.season, cp: k.crownPoints })
    if (k.crownPointHistory.length > 24) k.crownPointHistory.shift()
  }
}
