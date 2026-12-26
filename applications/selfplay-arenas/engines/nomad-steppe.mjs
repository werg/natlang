// Engine Family #14: Nomad Steppe
// Migratory Clans, Dynamic Pasture & Water Ecology, Horse Logistics, Blood Oaths,
// Mounted Feigned-Retreat Tactics, Seasonal Dzud Survival & Kurultai Great Assemblies.
// Implements the Unified Competitive Multi-Agent Self-Play Arena Contract.
import { hashString, makeRng } from '../core/contract.mjs'

export const FAMILY_ID = 'nomad-steppe'

export const FAMILY_META = {
  id: FAMILY_ID,
  title: 'Nomad Steppe',
  genre: 'Migratory Clan Ecology, Mounted Raiding & Kurultai Diplomacy',
  description:
    'Rival nomadic clans migrate entire mobile camps and horse herds across 18-24 dynamic steppe, oasis, valley, and mountain regions—rotating off overgrazed pastures, surviving dzud blizzards and summer droughts, executing mounted feigned-retreat ambushes, extracting Silk Road tribute, swearing Blood Oaths, and vying for the Banner of the Steppe at seasonal Kurultai assemblies under strict Outrider fog-of-war.',
  mechanics: [
    '18-24 migratory steppe regions across 7 terrains (lush_grassland, salt_oasis, river_ford, winter_valley, sacred_peak, silk_town, scorched_waste)',
    'dynamic pasture & water depletion, overgrazing degradation, and seasonal regeneration',
    'continuous camp migration ahead of dzud blizzards and summer droughts with felt windbreak sheltering',
    'horse logistics: mounted remount ratios governing mobility, scouting reach, and cavalry power',
    'mounted feigned-retreat tactics (feint_ambush) and Outrider horizon scouting screens (scout_horizon)',
    'Silk Road caravan trade vs. tribute raiding with merchant goodwill dynamics',
    'Blood Oath alliances with mutual honor & Kurultai voting power, plus severe Oathbreaker brand on betrayal',
    'periodic Kurultai Great Assemblies awarding the Banner of the Steppe',
    'strict Outrider fog-of-war hiding mobile camps, raiding tumens, and concealed feint traps beyond scout reach',
  ],
  roles: ['outrider', 'herdmaster', 'khan_envoy', 'raider_captain'],
}

// ---------------------------------------------------------------------------
// Constants, Terrains, Seasons, Clan Archetypes
// ---------------------------------------------------------------------------

export const MAX_PROVISIONS = 600
export const MAX_SILK = 600
export const MAX_HONOR = 250
export const MAX_UNIT_HERD = 220
export const MAX_UNIT_RIDERS = 90
export const MAX_UNIT_SCOUTS = 30
export const MAX_UNITS_PER_CLAN = 4

export const ACTION_TYPES = [
  'migrate_camp',
  'graze_herd',
  'scout_horizon',
  'raid_tribute',
  'feint_ambush',
  'swear_oath',
  'trade_silk',
  'shelter_dzud',
  'vote_kurultai',
  'message',
]

export const TERRAIN_TYPES = {
  lush_grassland: {
    label: 'Lush Grasslands',
    maxPasture: 135,
    baseRegen: 13,
    maxWater: 85,
    waterRegen: 8,
    maxCaravanWealth: 18,
    caravanRegen: 2,
    moveCost: 0.85,
    shelter: 0.1,
    ambush: 0.1,
    dzudExposure: 6,
    droughtExposure: 6,
    honorAura: 0,
    kurultaiSite: false,
  },
  salt_oasis: {
    label: 'Salt Oases',
    maxPasture: 92,
    baseRegen: 8,
    maxWater: 120,
    waterRegen: 14,
    maxCaravanWealth: 46,
    caravanRegen: 5,
    moveCost: 0.95,
    shelter: 0.22,
    ambush: 0.16,
    dzudExposure: 4,
    droughtExposure: 1,
    honorAura: 0,
    kurultaiSite: false,
  },
  river_ford: {
    label: 'River Fords',
    maxPasture: 114,
    baseRegen: 11,
    maxWater: 125,
    waterRegen: 16,
    maxCaravanWealth: 42,
    caravanRegen: 5,
    moveCost: 1.0,
    shelter: 0.2,
    ambush: 0.26,
    dzudExposure: 4,
    droughtExposure: 2,
    honorAura: 0,
    kurultaiSite: false,
  },
  winter_valley: {
    label: 'Winter Valleys',
    maxPasture: 98,
    baseRegen: 9,
    maxWater: 95,
    waterRegen: 10,
    maxCaravanWealth: 16,
    caravanRegen: 2,
    moveCost: 1.05,
    shelter: 0.62,
    ambush: 0.2,
    dzudExposure: 1,
    droughtExposure: 3,
    honorAura: 0.5,
    kurultaiSite: false,
  },
  sacred_peak: {
    label: 'Sacred Peaks',
    maxPasture: 72,
    baseRegen: 6,
    maxWater: 70,
    waterRegen: 7,
    maxCaravanWealth: 14,
    caravanRegen: 2,
    moveCost: 1.25,
    shelter: 0.18,
    ambush: 0.22,
    dzudExposure: 7,
    droughtExposure: 3,
    honorAura: 2.0,
    kurultaiSite: true,
  },
  silk_town: {
    label: 'Silk Caravan Towns',
    maxPasture: 64,
    baseRegen: 5,
    maxWater: 95,
    waterRegen: 10,
    maxCaravanWealth: 115,
    caravanRegen: 12,
    moveCost: 0.9,
    shelter: 0.34,
    ambush: 0.12,
    dzudExposure: 3,
    droughtExposure: 2,
    honorAura: 0.5,
    kurultaiSite: false,
  },
  scorched_waste: {
    label: 'Scorched Wastes',
    maxPasture: 48,
    baseRegen: 4,
    maxWater: 40,
    waterRegen: 3,
    maxCaravanWealth: 24,
    caravanRegen: 3,
    moveCost: 1.15,
    shelter: 0.08,
    ambush: 0.28,
    dzudExposure: 6,
    droughtExposure: 9,
    honorAura: 0,
    kurultaiSite: false,
  },
}

export const SEASONS = {
  spring_thaw: {
    label: 'Spring Thaw',
    pastureRegen: 1.55,
    waterDelta: 10,
    caravanMult: 1.0,
    grazingProvisionMult: 1.05,
    foalBonus: 1.25,
    dzudMult: 0,
    droughtMult: 0,
  },
  high_summer: {
    label: 'High Summer',
    pastureRegen: 1.22,
    waterDelta: -2,
    caravanMult: 1.32,
    grazingProvisionMult: 1.12,
    foalBonus: 1.1,
    dzudMult: 0,
    droughtMult: 0.25,
  },
  drought: {
    label: 'Summer Drought',
    pastureRegen: 0.34,
    waterDelta: -14,
    caravanMult: 0.9,
    grazingProvisionMult: 0.85,
    foalBonus: 0.72,
    dzudMult: 0,
    droughtMult: 1.0,
  },
  autumn_gather: {
    label: 'Autumn Gather',
    pastureRegen: 0.95,
    waterDelta: 2,
    caravanMult: 1.18,
    grazingProvisionMult: 1.25,
    foalBonus: 1.0,
    dzudMult: 0.15,
    droughtMult: 0,
  },
  dzud: {
    label: 'Iron Dzud Blizzard',
    pastureRegen: 0.2,
    waterDelta: -5,
    caravanMult: 0.62,
    grazingProvisionMult: 0.65,
    foalBonus: 0.5,
    dzudMult: 1.0,
    droughtMult: 0,
  },
}

export const CLAN_ARCHETYPES = {
  golden_horde: {
    personality: 'Golden Horde Raiders',
    raidMult: 1.26,
    feintMult: 1.16,
    herdGrowthMult: 1.0,
    tradeMult: 0.92,
    dzudResist: 1.0,
    kurultaiMult: 1.05,
    oathBonus: 0.95,
    moveCostMult: 0.92,
  },
  silk_khans: {
    personality: 'Silk Road Khans',
    raidMult: 0.95,
    feintMult: 1.02,
    herdGrowthMult: 1.06,
    tradeMult: 1.34,
    dzudResist: 1.04,
    kurultaiMult: 1.18,
    oathBonus: 1.15,
    moveCostMult: 1.0,
  },
  frost_herders: {
    personality: 'Frost Valley Herders',
    raidMult: 0.96,
    feintMult: 1.04,
    herdGrowthMult: 1.25,
    tradeMult: 1.0,
    dzudResist: 1.48,
    kurultaiMult: 1.04,
    oathBonus: 1.1,
    moveCostMult: 0.96,
  },
  steppe_hawks: {
    personality: 'Steppe Hawk Outriders',
    raidMult: 1.14,
    feintMult: 1.34,
    herdGrowthMult: 1.04,
    tradeMult: 1.0,
    dzudResist: 1.06,
    kurultaiMult: 1.02,
    oathBonus: 1.0,
    moveCostMult: 0.85,
  },
  oath_riders: {
    personality: 'Kurultai Oath-Riders',
    raidMult: 1.06,
    feintMult: 1.1,
    herdGrowthMult: 1.12,
    tradeMult: 1.14,
    dzudResist: 1.12,
    kurultaiMult: 1.28,
    oathBonus: 1.35,
    moveCostMult: 0.95,
  },
}

const REGION_PREFIXES = {
  lush_grassland: ['Orkhon', 'Kherlen', 'Onon', 'Sary', 'Zhetysu', 'Kipchak', 'Tuul', 'Bayan'],
  salt_oasis: ['Kyzyl', 'Turpan', 'Lop', 'Dunhuang', 'Mirab', 'Qara', 'Tsaidam', 'Aral'],
  river_ford: ['Ili', 'Syr', 'Selenga', 'Irtysh', 'Volga', 'Ural', 'Chu', 'Amu'],
  winter_valley: ['Altai', 'Hangai', 'Tian', 'Pamir', 'Sayan', 'Tarbagatai', 'Khentii', 'Boro'],
  sacred_peak: ['Burkhan', 'Tengri', 'Bogd', 'Otgontenger', 'Khan', 'Belukha', 'Munkh', 'Sumer'],
  silk_town: ['Kashgar', 'Samarkand', 'Khotan', 'Yarkand', 'Bukhara', 'Merv', 'Otrar', 'Balasagun'],
  scorched_waste: ['Takla', 'Gobi', 'Betpak', 'Ustyurt', 'Alashan', 'Badain', 'Kumtag', 'Karakum'],
}

const REGION_SUFFIXES = {
  lush_grassland: ['Steppe', 'Meadow', 'Pasture', 'Plains'],
  salt_oasis: ['Oasis', 'Springs', 'Wells', 'Basin'],
  river_ford: ['Ford', 'Crossing', 'Bend', 'Shallows'],
  winter_valley: ['Hollow', 'Vale', 'Shelters', 'Glen'],
  sacred_peak: ['Peak', 'Cairn', 'Summit', 'Crag'],
  silk_town: ['Gate', 'Bazaar', 'Caravanserai', 'Mart'],
  scorched_waste: ['Flats', 'Dunes', 'Alkali', 'Wastes'],
}

// ---------------------------------------------------------------------------
// 12 Distinct Steppe / Desert / Tundra Migratory Worlds (10 train, 1 sanity, 1 holdout)
// ---------------------------------------------------------------------------

export const WORLDS = [
  {
    id: 'stp-01-orkhon-heartland',
    split: 'train',
    title: 'Orkhon River Heartland',
    story:
      'Broad emerald pastures flank the Orkhon river crossings and sacred peaks. Clans fatten their horse herds through spring thaw and summer trade before iron dzud blizzards drive every yurt toward the Altai winter valleys.',
    objective:
      'Rotate camps across lush pastures, survive winter dzuds, build honor through trade or raids, and claim the Banner of the Steppe at the Kurultai.',
    maxTicks: 24,
    regionCount: 18,
    topology: 'steppe_basin',
    fertility: 1.06,
    kurultaiInterval: 7,
    climateCycle: ['spring_thaw', 'high_summer', 'autumn_gather', 'dzud'],
    seasonLength: 6,
    terrainMix: [
      'lush_grassland',
      'lush_grassland',
      'lush_grassland',
      'river_ford',
      'winter_valley',
      'winter_valley',
      'silk_town',
      'salt_oasis',
      'sacred_peak',
    ],
    factions: [
      { id: 'borjigin_clan', name: 'Borjigin Horde', clanType: 'oath_riders', personality: 'Kurultai Oath-Riders', style: 'balanced' },
      { id: 'naiman_riders', name: 'Naiman Hawks', clanType: 'steppe_hawks', personality: 'Steppe Hawk Outriders', style: 'iron_horde' },
      { id: 'kerait_khans', name: 'Kerait Brokers', clanType: 'silk_khans', personality: 'Silk Road Khans', style: 'silk_broker' },
    ],
  },
  {
    id: 'stp-02-takla-salt-oases',
    split: 'train',
    title: 'Salt Oases of the Takla Rim',
    story:
      'Scorched alkali wastes ring a necklace of precious salt oases and caravan bazaars. Relentless summer droughts dry open steppes into dust, making oasis water rights and caravan tolls the prize of war.',
    objective:
      'Command salt oases through punishing droughts, secure Silk Road caravans, and outlast rival herds in the alkali wastes.',
    maxTicks: 24,
    regionCount: 20,
    topology: 'desert_archipelago',
    fertility: 0.94,
    kurultaiInterval: 7,
    climateCycle: ['spring_thaw', 'drought', 'drought', 'autumn_gather'],
    seasonLength: 6,
    terrainMix: [
      'salt_oasis',
      'salt_oasis',
      'salt_oasis',
      'scorched_waste',
      'scorched_waste',
      'silk_town',
      'silk_town',
      'lush_grassland',
      'winter_valley',
      'sacred_peak',
    ],
    factions: [
      { id: 'khotan_caravans', name: 'Khotan Silk Clan', clanType: 'silk_khans', personality: 'Silk Road Khans', style: 'silk_broker' },
      { id: 'red_sands_horde', name: 'Red Sands Horde', clanType: 'golden_horde', personality: 'Golden Horde Raiders', style: 'iron_horde' },
      { id: 'mirab_herders', name: 'Mirab Well-Keepers', clanType: 'frost_herders', personality: 'Frost Valley Herders', style: 'winter_survivor' },
      { id: 'dune_hawks', name: 'Dune Outriders', clanType: 'steppe_hawks', personality: 'Steppe Hawk Outriders', style: 'balanced' },
    ],
  },
  {
    id: 'stp-03-altai-white-dzud',
    split: 'train',
    title: 'White Dzud of the High Altai',
    story:
      'Early ice crusts seal the high grasslands under iron-hard snow. Only clans that fatten herds swiftly, hoard provisions, and seize sheltered winter valleys before the double dzud will field cavalry at spring Kurultai.',
    objective:
      'Anticipate relentless dzud blizzards, shelter herds in winter valleys, and emerge with the strongest mounted horde.',
    maxTicks: 26,
    regionCount: 20,
    topology: 'twin_valleys',
    fertility: 0.96,
    kurultaiInterval: 8,
    climateCycle: ['spring_thaw', 'autumn_gather', 'dzud', 'dzud'],
    seasonLength: 6,
    terrainMix: [
      'winter_valley',
      'winter_valley',
      'winter_valley',
      'lush_grassland',
      'lush_grassland',
      'sacred_peak',
      'sacred_peak',
      'river_ford',
      'silk_town',
      'scorched_waste',
    ],
    factions: [
      { id: 'frost_elk_clan', name: 'Frost-Elk Clan', clanType: 'frost_herders', personality: 'Frost Valley Herders', style: 'winter_survivor' },
      { id: 'snow_wolves', name: 'Snow Wolf Horde', clanType: 'golden_horde', personality: 'Golden Horde Raiders', style: 'iron_horde' },
      { id: 'altai_oath', name: 'Altai Oath-Kin', clanType: 'oath_riders', personality: 'Kurultai Oath-Riders', style: 'balanced' },
      { id: 'pass_brokers', name: 'Pass Caravaners', clanType: 'silk_khans', personality: 'Silk Road Khans', style: 'silk_broker' },
    ],
  },
  {
    id: 'stp-04-kashgar-silk-corridor',
    split: 'train',
    title: 'The Kashgar Silk Corridor',
    story:
      'A bustling ribbon of Silk Caravan Towns and river fords stretches between towering ranges. Clans must choose between taxing merchants peacefully for Kurultai gold or stripping bazaars in lightning raids.',
    objective:
      'Dominate the Silk Road corridor through trade, tribute raids, and strategic Blood Oaths to win the Great Kurultai.',
    maxTicks: 24,
    regionCount: 22,
    topology: 'silk_corridor',
    fertility: 1.02,
    kurultaiInterval: 6,
    climateCycle: ['high_summer', 'autumn_gather', 'dzud', 'spring_thaw'],
    seasonLength: 6,
    terrainMix: [
      'silk_town',
      'silk_town',
      'silk_town',
      'river_ford',
      'river_ford',
      'salt_oasis',
      'lush_grassland',
      'lush_grassland',
      'winter_valley',
      'sacred_peak',
      'scorched_waste',
    ],
    factions: [
      { id: 'samarkand_khans', name: 'Samarkand Khans', clanType: 'silk_khans', personality: 'Silk Road Khans', style: 'silk_broker' },
      { id: 'iron_stirrup', name: 'Iron Stirrup Horde', clanType: 'golden_horde', personality: 'Golden Horde Raiders', style: 'iron_horde' },
      { id: 'syr_outriders', name: 'Syr Outriders', clanType: 'steppe_hawks', personality: 'Steppe Hawk Outriders', style: 'balanced' },
      { id: 'pamir_herders', name: 'Pamir Herders', clanType: 'frost_herders', personality: 'Frost Valley Herders', style: 'winter_survivor' },
    ],
  },
  {
    id: 'stp-05-burkhan-sacred-kurultai',
    split: 'train',
    title: 'Sacred Peaks of Burkhan',
    story:
      'Four sacred peaks crown the inner steppe, where shamans summon frequent Kurultai assemblies. Honor, unbroken Blood Oaths, and timely pilgrimage to the cairns decide who hoists the Nine-Tailed Banner.',
    objective:
      'Hold sacred cairns, forge ironclad Blood Oaths without turning Oathbreaker, and sweep the frequent Kurultai votes.',
    maxTicks: 24,
    regionCount: 19,
    topology: 'highland_ring',
    fertility: 1.04,
    kurultaiInterval: 5,
    climateCycle: ['spring_thaw', 'high_summer', 'autumn_gather', 'dzud'],
    seasonLength: 6,
    terrainMix: [
      'sacred_peak',
      'sacred_peak',
      'sacred_peak',
      'lush_grassland',
      'lush_grassland',
      'lush_grassland',
      'winter_valley',
      'winter_valley',
      'river_ford',
      'silk_town',
    ],
    factions: [
      { id: 'sky_banner_clan', name: 'Sky Banner Kin', clanType: 'oath_riders', personality: 'Kurultai Oath-Riders', style: 'balanced' },
      { id: 'golden_cairn', name: 'Golden Cairn Khans', clanType: 'silk_khans', personality: 'Silk Road Khans', style: 'silk_broker' },
      { id: 'black_arrow', name: 'Black Arrow Horde', clanType: 'golden_horde', personality: 'Golden Horde Raiders', style: 'iron_horde' },
      { id: 'cloud_herders', name: 'Cloud Valley Clan', clanType: 'frost_herders', personality: 'Frost Valley Herders', style: 'winter_survivor' },
    ],
  },
  {
    id: 'stp-06-volga-river-fords',
    split: 'train',
    title: 'Braided Fords of the Great River',
    story:
      'Broad grasslands split by winding river fords invite feigned retreats and horse-archer encirclements. Outrider screens decide whether a crossing becomes a glorious ambush or a slaughter.',
    objective:
      'Master river-ford feigned retreats and Outrider screens while rotating herds across fertile river meadows.',
    maxTicks: 24,
    regionCount: 21,
    topology: 'river_web',
    fertility: 1.08,
    kurultaiInterval: 7,
    climateCycle: ['spring_thaw', 'high_summer', 'drought', 'dzud'],
    seasonLength: 6,
    terrainMix: [
      'river_ford',
      'river_ford',
      'river_ford',
      'lush_grassland',
      'lush_grassland',
      'lush_grassland',
      'winter_valley',
      'winter_valley',
      'silk_town',
      'sacred_peak',
      'salt_oasis',
    ],
    factions: [
      { id: 'kipchak_hawks', name: 'Kipchak Hawks', clanType: 'steppe_hawks', personality: 'Steppe Hawk Outriders', style: 'iron_horde' },
      { id: 'volga_oath', name: 'Volga Oath-Riders', clanType: 'oath_riders', personality: 'Kurultai Oath-Riders', style: 'balanced' },
      { id: 'astral_khans', name: 'Astrakhan Brokers', clanType: 'silk_khans', personality: 'Silk Road Khans', style: 'silk_broker' },
      { id: 'ural_herders', name: 'Ural Herders', clanType: 'frost_herders', personality: 'Frost Valley Herders', style: 'winter_survivor' },
    ],
  },
  {
    id: 'stp-07-gobi-dust-march',
    split: 'train',
    title: 'The Gobi Dust March',
    story:
      'Vast belts of scorched gravel separate pocket grasslands and bitter salt springs. Overgrazing a single oasis strands a clan in waterless wastes; only disciplined horse logistics keep the tumens mounted.',
    objective:
      'Sustain mobile horse logistics across arid gaps, conserve scarce oasis pasture, and raid weakened rivals.',
    maxTicks: 24,
    regionCount: 22,
    topology: 'desert_archipelago',
    fertility: 0.88,
    kurultaiInterval: 7,
    climateCycle: ['high_summer', 'drought', 'autumn_gather', 'dzud'],
    seasonLength: 6,
    terrainMix: [
      'scorched_waste',
      'scorched_waste',
      'scorched_waste',
      'salt_oasis',
      'salt_oasis',
      'lush_grassland',
      'lush_grassland',
      'winter_valley',
      'silk_town',
      'river_ford',
      'sacred_peak',
    ],
    factions: [
      { id: 'gobi_stalkers', name: 'Gobi Stalkers', clanType: 'steppe_hawks', personality: 'Steppe Hawk Outriders', style: 'iron_horde' },
      { id: 'alashan_herders', name: 'Alashan Herders', clanType: 'frost_herders', personality: 'Frost Valley Herders', style: 'winter_survivor' },
      { id: 'dunhuang_khans', name: 'Dunhuang Khans', clanType: 'silk_khans', personality: 'Silk Road Khans', style: 'silk_broker' },
      { id: 'red_sky_clan', name: 'Red Sky Riders', clanType: 'oath_riders', personality: 'Kurultai Oath-Riders', style: 'balanced' },
    ],
  },
  {
    id: 'stp-08-tundra-iron-winter',
    split: 'train',
    title: 'Subarctic Tundra & Iron Winter',
    story:
      'At the northern edge of the great steppe, a fleeting spring bloom gives way to blinding subarctic dzuds. Sheltering camps with ample provisions and swift winter-valley migrations decide survival.',
    objective:
      'Harvest maximum provisions in brief thaws, lock down sheltered winter valleys, and outlive every rival in the iron freeze.',
    maxTicks: 24,
    regionCount: 20,
    topology: 'highland_ring',
    fertility: 0.92,
    kurultaiInterval: 8,
    climateCycle: ['spring_thaw', 'dzud', 'autumn_gather', 'dzud'],
    seasonLength: 6,
    terrainMix: [
      'winter_valley',
      'winter_valley',
      'lush_grassland',
      'lush_grassland',
      'sacred_peak',
      'sacred_peak',
      'river_ford',
      'river_ford',
      'scorched_waste',
      'silk_town',
    ],
    factions: [
      { id: 'sayan_herders', name: 'Sayan Frost-Kin', clanType: 'frost_herders', personality: 'Frost Valley Herders', style: 'winter_survivor' },
      { id: 'boreal_horde', name: 'Boreal Iron Horde', clanType: 'golden_horde', personality: 'Golden Horde Raiders', style: 'iron_horde' },
      { id: 'selenga_riders', name: 'Selenga Oath-Clan', clanType: 'oath_riders', personality: 'Kurultai Oath-Riders', style: 'balanced' },
    ],
  },
  {
    id: 'stp-09-seven-banners-basin',
    split: 'train',
    title: 'Basin of the Five Banners',
    story:
      'Five rival clans converge on a vast 24-region central basin laced with lush meadows, twin silk gates, and contested sacred summits. Shifting Blood Oaths and grand Kurultai coalitions turn the tide.',
    objective:
      'Outmaneuver four rival clans in a 24-region steppe war of pasture rotation, diplomacy, raiding, and Kurultai elections.',
    maxTicks: 26,
    regionCount: 24,
    topology: 'steppe_basin',
    fertility: 1.05,
    kurultaiInterval: 6,
    climateCycle: ['spring_thaw', 'high_summer', 'drought', 'autumn_gather', 'dzud'],
    seasonLength: 5,
    terrainMix: [
      'lush_grassland',
      'lush_grassland',
      'lush_grassland',
      'river_ford',
      'river_ford',
      'winter_valley',
      'winter_valley',
      'silk_town',
      'silk_town',
      'salt_oasis',
      'sacred_peak',
      'scorched_waste',
    ],
    factions: [
      { id: 'blue_wolf', name: 'Blue Wolf Clan', clanType: 'oath_riders', personality: 'Kurultai Oath-Riders', style: 'balanced' },
      { id: 'iron_tumen', name: 'Iron Tumen Horde', clanType: 'golden_horde', personality: 'Golden Horde Raiders', style: 'iron_horde' },
      { id: 'jade_caravan', name: 'Jade Caravan Khans', clanType: 'silk_khans', personality: 'Silk Road Khans', style: 'silk_broker' },
      { id: 'white_stallion', name: 'White Stallion Herders', clanType: 'frost_herders', personality: 'Frost Valley Herders', style: 'winter_survivor' },
      { id: 'falcon_wing', name: 'Falcon Wing Outriders', clanType: 'steppe_hawks', personality: 'Steppe Hawk Outriders', style: 'iron_horde' },
    ],
  },
  {
    id: 'stp-10-crimson-caravan-road',
    split: 'train',
    title: 'Crimson Caravan Road',
    story:
      'Rich silk towns glow like embers across a volatile corridor whipped alternately by summer drought and sudden autumn dzuds. Five clans clash for caravan tribute, ambush crossings, and emergency refuges.',
    objective:
      'Balance caravan silk extraction with drought/dzud resilience across a crowded five-clan trade corridor.',
    maxTicks: 26,
    regionCount: 22,
    topology: 'silk_corridor',
    fertility: 0.98,
    kurultaiInterval: 6,
    climateCycle: ['high_summer', 'drought', 'dzud', 'spring_thaw', 'autumn_gather'],
    seasonLength: 5,
    terrainMix: [
      'silk_town',
      'silk_town',
      'silk_town',
      'salt_oasis',
      'salt_oasis',
      'river_ford',
      'lush_grassland',
      'lush_grassland',
      'winter_valley',
      'winter_valley',
      'sacred_peak',
      'scorched_waste',
    ],
    factions: [
      { id: 'merv_brokers', name: 'Merv Silk Brokers', clanType: 'silk_khans', personality: 'Silk Road Khans', style: 'silk_broker' },
      { id: 'crimson_horde', name: 'Crimson Sabre Horde', clanType: 'golden_horde', personality: 'Golden Horde Raiders', style: 'iron_horde' },
      { id: 'oasis_hawks', name: 'Oasis Hawk Clan', clanType: 'steppe_hawks', personality: 'Steppe Hawk Outriders', style: 'balanced' },
      { id: 'snow_pass_kin', name: 'Snow Pass Herders', clanType: 'frost_herders', personality: 'Frost Valley Herders', style: 'winter_survivor' },
      { id: 'golden_oath', name: 'Golden Oath-Riders', clanType: 'oath_riders', personality: 'Kurultai Oath-Riders', style: 'balanced' },
    ],
  },
  {
    id: 'stp-11-sanity-emerald-ford',
    split: 'sanity',
    title: 'Emerald Ford Calibration Steppe',
    story:
      'A crisp 18-region river-and-valley steppe linking lush pastures, salt oases, winter refuges, silk markets, and a central sacred summit. Built to cleanly test pasture migration, dzud shelter, raiding, Blood Oaths, and Kurultai politics.',
    objective:
      'Demonstrate complete mastery of nomadic migration, herd logistics, diplomacy, and Kurultai supremacy.',
    maxTicks: 22,
    regionCount: 18,
    topology: 'river_web',
    fertility: 1.05,
    kurultaiInterval: 6,
    climateCycle: ['spring_thaw', 'high_summer', 'drought', 'dzud'],
    seasonLength: 5,
    terrainMix: [
      'lush_grassland',
      'lush_grassland',
      'river_ford',
      'river_ford',
      'winter_valley',
      'winter_valley',
      'salt_oasis',
      'silk_town',
      'sacred_peak',
    ],
    factions: [
      { id: 'emerald_oath', name: 'Emerald Oath Clan', clanType: 'oath_riders', personality: 'Kurultai Oath-Riders', style: 'balanced' },
      { id: 'steppe_wolves', name: 'Steppe Wolf Horde', clanType: 'golden_horde', personality: 'Golden Horde Raiders', style: 'iron_horde' },
      { id: 'caravan_lords', name: 'Caravan Lords', clanType: 'silk_khans', personality: 'Silk Road Khans', style: 'silk_broker' },
    ],
  },
  {
    id: 'stp-12-holdout-eternal-sky',
    split: 'holdout',
    title: 'Under the Eternal Blue Sky',
    story:
      'The ultimate 24-region continental steppe: punishing summer droughts parch the grasslands, iron dzuds freeze the high passes, silk caravans tempt raiders, and four Great Kurultai assemblies crown the supreme Khan of Khans.',
    objective:
      'Unite every nomadic discipline—ecology, horse logistics, feigned retreats, Blood Oaths, and Kurultai leadership—to claim the Eternal Banner.',
    maxTicks: 28,
    regionCount: 24,
    topology: 'steppe_basin',
    fertility: 1.0,
    kurultaiInterval: 6,
    climateCycle: ['spring_thaw', 'drought', 'autumn_gather', 'dzud', 'high_summer'],
    seasonLength: 5,
    terrainMix: [
      'lush_grassland',
      'lush_grassland',
      'lush_grassland',
      'salt_oasis',
      'salt_oasis',
      'river_ford',
      'river_ford',
      'winter_valley',
      'winter_valley',
      'silk_town',
      'silk_town',
      'sacred_peak',
      'sacred_peak',
      'scorched_waste',
    ],
    factions: [
      { id: 'eternal_banner', name: 'Eternal Sky Clan', clanType: 'oath_riders', personality: 'Kurultai Oath-Riders', style: 'balanced' },
      { id: 'black_stallion', name: 'Black Stallion Horde', clanType: 'golden_horde', personality: 'Golden Horde Raiders', style: 'iron_horde' },
      { id: 'amber_khans', name: 'Amber Silk Khans', clanType: 'silk_khans', personality: 'Silk Road Khans', style: 'silk_broker' },
      { id: 'glacier_herders', name: 'Glacier Valley Kin', clanType: 'frost_herders', personality: 'Frost Valley Herders', style: 'winter_survivor' },
      { id: 'wind_hawks', name: 'Wind Hawk Outriders', clanType: 'steppe_hawks', personality: 'Steppe Hawk Outriders', style: 'balanced' },
    ],
  },
]

// ---------------------------------------------------------------------------
// Internal Utilities
// ---------------------------------------------------------------------------

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v
}

function round1(v) {
  return Math.round(v * 10) / 10
}

function pairKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`
}

function nextRand(state) {
  state.rngState = (state.rngState + 0x6d2b79f5) >>> 0
  let t = state.rngState
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

function getSeasonAt(worldSpec, tick) {
  const cycle = worldSpec.climateCycle || ['spring_thaw', 'high_summer', 'autumn_gather', 'dzud']
  const len = Math.max(3, worldSpec.seasonLength || 6)
  const idx = Math.floor(tick / len) % cycle.length
  const nextIdx = (idx + 1) % cycle.length
  const ticksUntilChange = len - (tick % len)
  return {
    season: cycle[idx],
    nextSeason: cycle[nextIdx],
    ticksUntilChange,
  }
}

function getKurultaiInfo(worldSpec, tick) {
  const interval = Math.max(4, worldSpec.kurultaiInterval || 7)
  const nextTick = Math.floor(tick / interval) * interval + interval
  const ticksLeft = nextTick - tick
  // Voting window is open for 2 ticks leading into the assembly tick (ticksLeft === 1 or 2)
  // On tick > 0 && tick % interval === 0, the assembly tallies during stepWorld of tick-1 -> tick
  const status = ticksLeft <= 2 ? 'open' : ticksLeft <= 4 ? 'approaching' : 'recess'
  return {
    interval,
    nextKurultaiTick: nextTick,
    ticksUntilKurultai: ticksLeft,
    status,
  }
}

function getRegionMap(state) {
  const map = new Map()
  for (const r of state.regions) map.set(r.id, r)
  return map
}

function getClanUnits(state, factionId) {
  return state.units.filter((u) => u.factionId === factionId && (u.riders > 0 || u.herd > 0))
}

function getActiveOathPartners(state, factionId) {
  const out = []
  for (const [k, oath] of Object.entries(state.bloodOaths)) {
    if (!oath.active || oath.expiresTick < state.tick) continue
    const [a, b] = k.split('|')
    if (a === factionId) out.push(b)
    else if (b === factionId) out.push(a)
  }
  return out
}

function hasActiveBloodOath(state, a, b) {
  if (a === b) return false
  const oath = state.bloodOaths[pairKey(a, b)]
  return Boolean(oath && oath.active && oath.expiresTick >= state.tick)
}

function isOathbreaker(state, factionId) {
  const f = state.factions[factionId]
  return Boolean(f && f.oathbreakerUntilTick >= state.tick)
}

function computeMountRatio(unit) {
  if (!unit || unit.riders <= 0) return 2.0
  return unit.herd / Math.max(1, unit.riders)
}

function mountCombatMultiplier(unit) {
  const ratio = computeMountRatio(unit)
  if (ratio >= 2.5) return 1.2 // Fresh remount strings!
  if (ratio >= 1.5) return 1.05
  if (ratio >= 1.0) return 0.92
  return 0.72 // Foot-bound nomads suffer severe penalty
}

function buildSteppeGraph(n, topology, rng) {
  const adj = Array.from({ length: n }, () => new Set())
  const addEdge = (i, j) => {
    if (i === j || i < 0 || j < 0 || i >= n || j >= n) return
    adj[i].add(j)
    adj[j].add(i)
  }

  if (topology === 'silk_corridor') {
    // Two parallel caravan tracks with frequent cross-passes
    const half = Math.ceil(n / 2)
    for (let i = 0; i < half - 1; i++) addEdge(i, i + 1)
    for (let i = half; i < n - 1; i++) addEdge(i, i + 1)
    for (let i = 0; i < half; i++) {
      const opp = half + Math.min(n - half - 1, i)
      addEdge(i, opp)
      if (i + 1 < half && opp - 1 >= half && rng() < 0.55) addEdge(i + 1, opp - 1)
    }
    addEdge(0, n - 1)
  } else if (topology === 'highland_ring') {
    // Outer pasture ring + inner sacred plateau ring
    const outer = Math.floor(n * 0.65)
    const inner = n - outer
    for (let i = 0; i < outer; i++) addEdge(i, (i + 1) % outer)
    for (let i = 0; i < inner; i++) addEdge(outer + i, outer + ((i + 1) % inner))
    for (let i = 0; i < outer; i++) {
      const target = outer + Math.floor((i * inner) / outer)
      addEdge(i, target)
      if (i % 3 === 0) addEdge(i, outer + ((target - outer + 1) % inner))
    }
  } else if (topology === 'twin_valleys') {
    // Two sheltered mountain-ringed valley clusters linked by passes
    const mid = Math.floor(n / 2)
    for (let i = 0; i < mid; i++) {
      addEdge(i, (i + 1) % mid)
      if (i + 2 < mid && i % 2 === 0) addEdge(i, i + 2)
    }
    for (let i = mid; i < n; i++) {
      const next = mid + ((i - mid + 1) % (n - mid))
      addEdge(i, next)
      if (i + 2 < n && (i - mid) % 2 === 0) addEdge(i, i + 2)
    }
    addEdge(0, mid)
    addEdge(Math.floor(mid / 2), mid + Math.floor((n - mid) / 2))
    addEdge(mid - 1, n - 1)
  } else if (topology === 'desert_archipelago') {
    // Ring of oases with interior waste shortcuts
    for (let i = 0; i < n; i++) addEdge(i, (i + 1) % n)
    const step = Math.max(3, Math.floor(n / 5))
    for (let i = 0; i < n; i += 2) {
      addEdge(i, (i + step) % n)
    }
    for (let i = 1; i < n; i += 4) {
      addEdge(i, (i + Math.floor(n / 2)) % n)
    }
  } else if (topology === 'river_web') {
    // Braided 3-row river & pasture lattice
    const cols = Math.ceil(n / 3)
    for (let i = 0; i < n; i++) {
      const r = Math.floor(i / cols)
      const c = i % cols
      if (c + 1 < cols && i + 1 < n) addEdge(i, i + 1)
      if (r + 1 < 3 && i + cols < n) addEdge(i, i + cols)
      if ((r + c) % 2 === 0 && r + 1 < 3 && c + 1 < cols && i + cols + 1 < n) addEdge(i, i + cols + 1)
    }
    addEdge(0, n - 1)
  } else {
    // 'steppe_basin' default: broad interconnected steppe grid with diagonals & outer rim
    const cols = Math.ceil(Math.sqrt(n * 1.25))
    for (let i = 0; i < n; i++) {
      const c = i % cols
      if (c + 1 < cols && i + 1 < n) addEdge(i, i + 1)
      if (i + cols < n) addEdge(i, i + cols)
      if (c + 1 < cols && i + cols + 1 < n && rng() < 0.4) addEdge(i, i + cols + 1)
    }
    // Wrap corners lightly to avoid dead-end traps
    addEdge(0, Math.min(n - 1, cols - 1))
    addEdge(Math.max(0, n - cols), n - 1)
  }

  // Ensure every node has degree >= 2 and full connectivity
  for (let i = 0; i < n; i++) {
    if (adj[i].size < 2) {
      addEdge(i, (i + 1) % n)
      addEdge(i, (i + 2) % n)
    }
  }
  const visited = new Set([0])
  const queue = [0]
  while (queue.length) {
    const cur = queue.shift()
    for (const nb of adj[cur]) {
      if (!visited.has(nb)) {
        visited.add(nb)
        queue.push(nb)
      }
    }
  }
  for (let i = 0; i < n; i++) {
    if (!visited.has(i)) {
      addEdge(i, (i - 1 + n) % n)
      visited.add(i)
    }
  }
  return adj.map((s) => [...s].sort((a, b) => a - b))
}

function refreshRegionControl(state) {
  for (const r of state.regions) {
    const weights = new Map()
    for (const u of state.units) {
      if (u.regionId !== r.id || (u.riders <= 0 && u.herd <= 0)) continue
      const w = u.riders * 2 + u.herd * 0.4 + (u.kind === 'camp' ? 8 : 0)
      weights.set(u.factionId, (weights.get(u.factionId) || 0) + w)
    }
    let bestFid = null
    let bestW = 0
    for (const [fid, w] of weights.entries()) {
      if (w > bestW || (w === bestW && bestFid && fid < bestFid)) {
        bestW = w
        bestFid = fid
      }
    }
    r.controller = bestFid
  }
}

function computeVisibility(state, factionId) {
  const regionById = getRegionMap(state)
  const occupied = new Set()
  const adjacent = new Set()
  const scouted = new Set()

  for (const u of getClanUnits(state, factionId)) {
    occupied.add(u.regionId)
  }
  for (const rid of occupied) {
    const r = regionById.get(rid)
    if (!r) continue
    for (const nid of r.neighbors) {
      if (!occupied.has(nid)) adjacent.add(nid)
    }
  }

  // Outrider horizon scout screens: each active scouted hub reveals hub + its immediate neighbors (2-hop horizon!)
  const f = state.factions[factionId]
  if (f && f.scoutScreens) {
    for (const [hubId, expiresTick] of Object.entries(f.scoutScreens)) {
      if (expiresTick < state.tick) continue
      const hub = regionById.get(hubId)
      if (!hub) continue
      scouted.add(hub.id)
      for (const nid of hub.neighbors) scouted.add(nid)
    }
  }

  // Blood Oath allies share visibility of their occupied regions only
  const allies = getActiveOathPartners(state, factionId)
  const allyShared = new Set()
  for (const allyId of allies) {
    for (const u of getClanUnits(state, allyId)) {
      allyShared.add(u.regionId)
    }
  }

  const visible = new Set([...occupied, ...adjacent, ...scouted, ...allyShared])
  return { occupied, adjacent, scouted, allyShared, visible }
}

function computeClanKurultaiWeight(state, factionId, extraSilkPledge = 0) {
  const f = state.factions[factionId]
  if (!f) return 0
  const arch = CLAN_ARCHETYPES[f.clanType] || CLAN_ARCHETYPES.oath_riders
  const units = getClanUnits(state, factionId)
  if (!units.length) return 0

  const totalRiders = units.reduce((s, u) => s + u.riders, 0)
  const totalHerd = units.reduce((s, u) => s + u.herd, 0)
  const regionById = getRegionMap(state)

  let sacredControlled = 0
  let nearKurultaiSite = false
  for (const r of state.regions) {
    if (r.isKurultaiSite && r.controller === factionId) sacredControlled++
  }
  for (const u of units) {
    const r = regionById.get(u.regionId)
    if (!r) continue
    if (r.isKurultaiSite || r.neighbors.some((nid) => regionById.get(nid)?.isKurultaiSite)) {
      nearKurultaiSite = true
      break
    }
  }

  const allies = getActiveOathPartners(state, factionId)
  const rawWeight =
    f.honor * 0.65 +
    totalRiders * 0.85 +
    totalHerd * 0.14 +
    sacredControlled * 14 +
    extraSilkPledge * 0.85 +
    allies.length * 10 * arch.oathBonus

  const siteMult = nearKurultaiSite ? 1.18 : 1.0
  const oathbreakerMult = isOathbreaker(state, factionId) ? 0.55 : 1.0
  return round1(Math.max(1, rawWeight * arch.kurultaiMult * siteMult * oathbreakerMult))
}

function computeFactionScore(state, factionId) {
  const f = state.factions[factionId]
  if (!f) return { score: 0, alive: false, herd: 0, riders: 0, regions: 0, breakdown: {} }

  const units = getClanUnits(state, factionId)
  const totalHerd = units.reduce((s, u) => s + u.herd, 0)
  const totalRiders = units.reduce((s, u) => s + u.riders, 0)
  const alive = totalRiders > 0 || totalHerd > 0

  let controlledRegions = 0
  let sacredControlled = 0
  for (const r of state.regions) {
    if (r.controller === factionId) {
      controlledRegions++
      if (r.isKurultaiSite) sacredControlled++
    }
  }

  const herdScore = totalHerd * 0.75 + totalRiders * 2.4 + f.provisions * 0.35
  const silkScore = f.silk * 0.9
  const honorScore = f.honor * 2.15
  const kurultaiScore = f.stats.kurultaiWins * 28 + (state.bannerHolder === factionId ? 24 : 0)
  const ecologyScore =
    controlledRegions * 8.5 +
    sacredControlled * 10 +
    f.stats.sustainableGrazes * 1.5 +
    f.stats.migrations * 1.3 +
    f.stats.dzudsSheltered * 2.2
  const martialDiploScore =
    f.stats.raidsWon * 6.5 +
    f.stats.feintsTriggered * 9.5 +
    f.stats.oathTicks * 1.8 +
    f.stats.silkTrades * 3.8 +
    f.stats.scoutsRun * 1.2
  const oathbreakerPenalty = f.oathbreakerCount * 30 + (isOathbreaker(state, factionId) ? 14 : 0)

  const raw = Math.max(0, herdScore + silkScore + honorScore + kurultaiScore + ecologyScore + martialDiploScore - oathbreakerPenalty)
  const finalScore = round1(alive ? raw : raw * 0.35)

  return {
    score: finalScore,
    alive,
    herd: Math.round(totalHerd),
    riders: Math.round(totalRiders),
    silk: round1(f.silk),
    honor: round1(f.honor),
    regions: controlledRegions,
    kurultaiWins: f.stats.kurultaiWins,
    oathbreaker: isOathbreaker(state, factionId),
    breakdown: {
      herdAndRiders: round1(herdScore),
      silk: round1(silkScore),
      honor: round1(honorScore),
      kurultai: round1(kurultaiScore),
      ecology: round1(ecologyScore),
      martialDiplo: round1(martialDiploScore),
      oathbreakerPenalty: round1(oathbreakerPenalty),
    },
  }
}

// ---------------------------------------------------------------------------
// Contract Function 1: createWorld
// ---------------------------------------------------------------------------

export function createWorld(worldSpec, seed = 1) {
  const worldSeed = (Number(seed) || 1) ^ hashString(worldSpec.id)
  const rng = makeRng(worldSeed)
  const n = clamp(worldSpec.regionCount || 20, 18, 24)
  const adjList = buildSteppeGraph(n, worldSpec.topology || 'steppe_basin', rng)

  const terrainMix = worldSpec.terrainMix || Object.keys(TERRAIN_TYPES)
  const fertility = worldSpec.fertility || 1.0

  // Guarantee at least 2 winter_valleys, 2 lush_grasslands, 1 salt_oasis, 1 silk_town, 1 sacred_peak, 1 river_ford
  const guaranteed = [
    'lush_grassland',
    'lush_grassland',
    'winter_valley',
    'winter_valley',
    'salt_oasis',
    'river_ford',
    'silk_town',
    'sacred_peak',
  ]
  const terrains = []
  for (let i = 0; i < n; i++) {
    if (i < guaranteed.length) {
      terrains.push(guaranteed[i])
    } else {
      terrains.push(terrainMix[Math.floor(rng() * terrainMix.length)] || 'lush_grassland')
    }
  }
  // Deterministic shuffle so guaranteed terrain types distribute evenly
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = terrains[i]
    terrains[i] = terrains[j]
    terrains[j] = tmp
  }

  const usedNameCounts = {}
  const regions = []
  for (let i = 0; i < n; i++) {
    const terrain = terrains[i]
    const spec = TERRAIN_TYPES[terrain] || TERRAIN_TYPES.lush_grassland
    const prefixes = REGION_PREFIXES[terrain] || REGION_PREFIXES.lush_grassland
    const suffixes = REGION_SUFFIXES[terrain] || REGION_SUFFIXES.lush_grassland
    const count = usedNameCounts[terrain] || 0
    usedNameCounts[terrain] = count + 1
    const baseName = `${prefixes[count % prefixes.length]} ${suffixes[Math.floor(count / prefixes.length) % suffixes.length]}`
    const id = `r${String(i + 1).padStart(2, '0')}`

    const maxPasture = Math.round(spec.maxPasture * fertility * (0.92 + rng() * 0.16))
    const maxWater = Math.round(spec.maxWater * (0.92 + rng() * 0.16))
    const maxCaravanWealth = Math.round(spec.maxCaravanWealth * (0.9 + rng() * 0.2))

    regions.push({
      id,
      name: baseName,
      terrain,
      pasture: Math.round(maxPasture * (0.68 + rng() * 0.24)),
      maxPasture,
      regenRate: round1(spec.baseRegen * fertility),
      water: Math.round(maxWater * (0.72 + rng() * 0.24)),
      maxWater,
      waterRegen: spec.waterRegen,
      caravanWealth: Math.round(maxCaravanWealth * (0.65 + rng() * 0.3)),
      maxCaravanWealth,
      caravanRegen: spec.caravanRegen,
      overgrazedTicks: 0,
      dzudIntensity: 0,
      droughtIntensity: 0,
      shelter: spec.shelter,
      isKurultaiSite: spec.kurultaiSite,
      controller: null,
      neighbors: adjList[i].map((idx) => `r${String(idx + 1).padStart(2, '0')}`),
    })
  }

  const factions = {}
  const units = []
  let nextUnitSeq = 1
  const numFactions = worldSpec.factions.length
  const usedStarts = new Set()

  for (let idx = 0; idx < numFactions; idx++) {
    const fSpec = worldSpec.factions[idx]
    const arch = CLAN_ARCHETYPES[fSpec.clanType] || CLAN_ARCHETYPES.oath_riders
    let startIdx = Math.floor((idx * n) / numFactions) % n
    while (usedStarts.has(startIdx)) startIdx = (startIdx + 1) % n
    usedStarts.add(startIdx)

    const homeRegion = regions[startIdx]
    // Ensure starting camp sits on viable grazing pasture & water
    homeRegion.pasture = clamp(Math.max(homeRegion.pasture, Math.round(homeRegion.maxPasture * 0.8)), 40, homeRegion.maxPasture)
    homeRegion.water = clamp(Math.max(homeRegion.water, Math.round(homeRegion.maxWater * 0.78)), 35, homeRegion.maxWater)

    factions[fSpec.id] = {
      id: fSpec.id,
      name: fSpec.name || fSpec.id,
      clanType: fSpec.clanType || 'oath_riders',
      personality: fSpec.personality || arch.personality,
      style: fSpec.style || 'balanced',
      provisions: 44,
      silk: 24,
      honor: 32,
      merchantGoodwill: 1.0, // 0.4..1.35: trading raises, raiding lowers
      oathbreakerUntilTick: -1,
      oathbreakerCount: 0,
      scoutScreens: {}, // regionId -> expiresTick
      mailbox: [],
      stats: {
        migrations: 0,
        sustainableGrazes: 0,
        overgrazes: 0,
        scoutsRun: 0,
        raidsWon: 0,
        feintsTriggered: 0,
        silkTrades: 0,
        dzudsSheltered: 0,
        oathTicks: 0,
        kurultaiVotes: 0,
        kurultaiWins: 0,
      },
    }

    // Spawn mobile Main Camp (Aul)
    units.push({
      id: `${fSpec.id}_camp${nextUnitSeq++}`,
      factionId: fSpec.id,
      kind: 'camp',
      regionId: homeRegion.id,
      herd: 48,
      riders: 18,
      scouts: 4,
      morale: 86,
      sheltered: false,
      feintReady: false,
      feintDir: null,
      enteredTick: 0,
    })

    // Spawn Outrider / Vanguard Tumen on an adjacent uncrowded region
    const adjId =
      homeRegion.neighbors.find((nid) => !units.some((u) => u.regionId === nid)) || homeRegion.neighbors[0] || homeRegion.id
    units.push({
      id: `${fSpec.id}_tumen${nextUnitSeq++}`,
      factionId: fSpec.id,
      kind: 'tumen',
      regionId: adjId,
      herd: 22,
      riders: 14,
      scouts: 8,
      morale: 88,
      sheltered: false,
      feintReady: false,
      feintDir: null,
      enteredTick: 0,
    })
  }

  const seasonInfo = getSeasonAt(worldSpec, 0)
  const kurultaiInfo = getKurultaiInfo(worldSpec, 0)

  const state = {
    worldSpec,
    seed: worldSeed,
    tick: 0,
    maxTicks: worldSpec.maxTicks,
    season: seasonInfo.season,
    nextSeason: seasonInfo.nextSeason,
    ticksUntilSeasonChange: seasonInfo.ticksUntilChange,
    kurultaiStatus: kurultaiInfo.status,
    nextKurultaiTick: kurultaiInfo.nextKurultaiTick,
    ticksUntilKurultai: kurultaiInfo.ticksUntilKurultai,
    kurultaiVotes: {}, // voterFactionId -> { candidateId, silkPledged, tick }
    bannerHolder: null,
    regions,
    factions,
    units,
    nextUnitSeq,
    bloodOaths: {}, // pairKey(a,b) -> { active, proposer, offeredTick, expiresTick }
    eventLog: [],
    rngState: worldSeed ^ 0x9e3779b9,
  }

  // Initialize region weather intensities for tick 0
  updateRegionWeather(state)
  refreshRegionControl(state)
  return state
}

function updateRegionWeather(state) {
  const sSpec = SEASONS[state.season] || SEASONS.spring_thaw
  for (const r of state.regions) {
    const tSpec = TERRAIN_TYPES[r.terrain] || TERRAIN_TYPES.lush_grassland
    r.dzudIntensity = clamp(Math.round(tSpec.dzudExposure * sSpec.dzudMult), 0, 10)
    r.droughtIntensity = clamp(Math.round(tSpec.droughtExposure * sSpec.droughtMult), 0, 10)
  }
}

// ---------------------------------------------------------------------------
// Contract Function 2: observeFaction (STRICT Outrider Fog-of-War!)
// ---------------------------------------------------------------------------

function computeSteppeEcologyApi(state, factionId, visible, nodes, ownUnits, visibleEnemies, visibleAllies, forecastVisible) {
  const f = state.factions[factionId]
  const arch = CLAN_ARCHETYPES[f.clanType] || CLAN_ARCHETYPES.oath_riders
  const sSpec = SEASONS[state.season] || SEASONS.spring_thaw
  const visibleById = new Map(nodes.map((n) => [n.id, n]))

  // Count strictly visible herds per visible region (never leaking concealed units!)
  const visibleUnitsByRegion = new Map()
  for (const u of ownUnits) {
    if (!visibleUnitsByRegion.has(u.regionId)) visibleUnitsByRegion.set(u.regionId, [])
    visibleUnitsByRegion.get(u.regionId).push(u)
  }
  for (const u of [...visibleEnemies, ...visibleAllies]) {
    if (!visibleUnitsByRegion.has(u.regionId)) visibleUnitsByRegion.set(u.regionId, [])
    visibleUnitsByRegion.get(u.regionId).push(u)
  }

  // 1. Per-region pasture depletion / regeneration carrying-capacity balance (strictly visible regions only!)
  const netPastureDelta = {}
  for (const n of nodes) {
    const ratio = n.pasture / Math.max(1, n.maxPasture)
    const overgrazeMult = n.overgrazedTicks > 0 ? 0.38 : 1.0
    const logisticMult = ratio < 0.2 ? 0.55 : ratio < 0.78 ? 1.15 : 0.72
    const droughtBurn = n.droughtIntensity >= 5 ? n.droughtIntensity * 0.95 : 0
    const regenRateTick = round1(n.regenRate * sSpec.pastureRegen * overgrazeMult * logisticMult - droughtBurn)

    const unitsHere = visibleUnitsByRegion.get(n.id) || []
    let grazingDepletion = 0
    let visibleHerdTotal = 0
    for (const u of unitsHere) {
      visibleHerdTotal += u.herd || 0
      const shelterPenalty = u.sheltered ? 0.65 : 1.0
      const demand = clamp((10 + (u.herd || 0) * 0.26) * shelterPenalty, 6, 36)
      grazingDepletion += clamp(Math.min(demand, n.pasture * 0.48), 0, n.pasture)
    }
    grazingDepletion = round1(grazingDepletion)
    const netDelta = round1(regenRateTick - grazingDepletion)
    const carryingCapacity = Math.round(n.maxPasture * 0.95)
    const overgrazeFloor = n.maxPasture * 0.35
    const ticksToOvergraze =
      grazingDepletion > regenRateTick
        ? round1(Math.max(0, n.pasture - overgrazeFloor) / Math.max(0.1, grazingDepletion - regenRateTick))
        : null

    netPastureDelta[n.id] = {
      regionId: n.id,
      terrain: n.terrain,
      pasture: n.pasture,
      maxPasture: n.maxPasture,
      utilizationRatio: Math.round(ratio * 100) / 100,
      regenRateTick,
      grazingDepletion,
      netDelta,
      visibleHerdTotal,
      carryingCapacity,
      sustainable: netDelta >= 0 && n.pasture >= overgrazeFloor && n.overgrazedTicks === 0,
      ticksToOvergraze,
    }
  }

  // 2. 3-tick Dzud winter shelter proximity (BFS strictly inside the visible subgraph!)
  const dzudWithin3Ticks =
    state.season === 'dzud' || (forecastVisible && state.nextSeason === 'dzud' && state.ticksUntilSeasonChange <= 3)
  const ticksToDzud =
    state.season === 'dzud' ? 0 : forecastVisible && state.nextSeason === 'dzud' ? state.ticksUntilSeasonChange : null

  const visibleWinterValleys = nodes.filter((n) => n.terrain === 'winter_valley').map((n) => n.id)
  const valleySet = new Set(visibleWinterValleys)
  const byRegion = {}

  for (const startNode of nodes) {
    let hopsToWinterValley = null
    let nearestWinterValleyId = null
    let nextHopTowardValley = null

    if (valleySet.has(startNode.id)) {
      hopsToWinterValley = 0
      nearestWinterValleyId = startNode.id
      nextHopTowardValley = startNode.id
    } else if (visibleWinterValleys.length > 0) {
      const visited = new Set([startNode.id])
      const queue = [{ id: startNode.id, dist: 0, firstStep: null }]
      while (queue.length > 0) {
        const cur = queue.shift()
        const curNode = visibleById.get(cur.id)
        if (!curNode) continue
        for (const nbId of curNode.neighbors) {
          if (!visible.has(nbId) || visited.has(nbId)) continue
          visited.add(nbId)
          const firstStep = cur.firstStep || nbId
          if (valleySet.has(nbId)) {
            hopsToWinterValley = cur.dist + 1
            nearestWinterValleyId = nbId
            nextHopTowardValley = firstStep
            queue.length = 0
            break
          }
          queue.push({ id: nbId, dist: cur.dist + 1, firstStep })
        }
      }
    }

    const tSpec = TERRAIN_TYPES[startNode.terrain] || TERRAIN_TYPES.lush_grassland
    const expectedDzudExposure = tSpec.dzudExposure
    const dzudNetCold = round1(Math.max(0, (expectedDzudExposure * (1 - Math.min(0.86, startNode.shelter * 0.65))) / arch.dzudResist))

    byRegion[startNode.id] = {
      regionId: startNode.id,
      terrain: startNode.terrain,
      shelterValue: startNode.shelter,
      hopsToWinterValley,
      nearestWinterValleyId,
      nextHopTowardValley,
      dzudNetCold,
    }
  }

  const shelterDistance = {
    dzudWithin3Ticks,
    ticksToDzud,
    visibleWinterValleys,
    byRegion,
  }

  // 3. Remount-ratio combat multiplier & horse-logistics tiers per own unit
  const remountPower = {}
  for (const rawUnit of getClanUnits(state, factionId)) {
    const ratio = computeMountRatio(rawUnit)
    const mult = mountCombatMultiplier(rawUnit)
    const effectivePower = round1(rawUnit.riders * mult * (0.65 + 0.35 * (rawUnit.morale / 100)))
    const tier =
      ratio >= 2.5 ? 'fresh_remounts' : ratio >= 1.5 ? 'well_mounted' : ratio >= 1.0 ? 'strained' : 'foot_bound'
    remountPower[rawUnit.id] = {
      unitId: rawUnit.id,
      kind: rawUnit.kind,
      regionId: rawUnit.regionId,
      herd: Math.round(rawUnit.herd),
      riders: Math.round(rawUnit.riders),
      mountRatio: Math.round(ratio * 100) / 100,
      combatMultiplier: mult,
      effectivePower,
      horsesToFreshRemounts: Math.max(0, Math.ceil(rawUnit.riders * 2.5 - rawUnit.herd)),
      horsesToMountedTier: Math.max(0, Math.ceil(rawUnit.riders * 1.5 - rawUnit.herd)),
      tier,
    }
  }

  return {
    netPastureDelta,
    shelterDistance,
    remountPower,
  }
}

export function observeFaction(state, factionId) {
  const f = state.factions[factionId]
  if (!f) {
    return {
      tick: state.tick,
      maxTicks: state.maxTicks,
      personality: 'Unknown',
      objective: state.worldSpec.objective,
      resources: {},
      units: [],
      nodes: [],
      visibleEnemies: [],
      visibleAllies: [],
      mailbox: [],
      events: [],
      score: 0,
      extra: {},
    }
  }

  const { occupied, scouted, visible } = computeVisibility(state, factionId)
  const regionById = getRegionMap(state)
  const allies = new Set(getActiveOathPartners(state, factionId))

  const units = getClanUnits(state, factionId).map((u) => {
    const r = regionById.get(u.regionId)
    return {
      id: u.id,
      kind: u.kind,
      regionId: u.regionId,
      terrain: r?.terrain || 'lush_grassland',
      herd: Math.round(u.herd),
      riders: Math.round(u.riders),
      scouts: Math.round(u.scouts),
      mountRatio: round1(computeMountRatio(u)),
      morale: Math.round(u.morale),
      sheltered: u.sheltered,
      feintReady: u.feintReady,
      neighbors: r ? [...r.neighbors] : [],
    }
  })

  // STRICT FOG-OF-WAR: only regions inside `visible` (occupied U adjacent U Outrider scouted horizon U blood-oath ally regions)
  const nodes = []
  const visibleEnemies = []
  const visibleAllies = []

  for (const r of state.regions) {
    if (!visible.has(r.id)) continue
    const isOccupied = occupied.has(r.id)
    const isScouted = scouted.has(r.id)

    nodes.push({
      id: r.id,
      name: r.name,
      terrain: r.terrain,
      occupied: isOccupied,
      scouted: isScouted,
      pasture: round1(r.pasture),
      maxPasture: r.maxPasture,
      regenRate: r.regenRate,
      water: round1(r.water),
      maxWater: r.maxWater,
      overgrazedTicks: r.overgrazedTicks,
      caravanWealth: round1(r.caravanWealth),
      maxCaravanWealth: r.maxCaravanWealth,
      dzudIntensity: r.dzudIntensity,
      droughtIntensity: r.droughtIntensity,
      shelter: r.shelter,
      isKurultaiSite: r.isKurultaiSite,
      controller: r.controller,
      neighbors: [...r.neighbors],
    })

    for (const u of state.units) {
      if (u.regionId !== r.id || u.factionId === factionId || (u.riders <= 0 && u.herd <= 0)) continue
      const other = state.factions[u.factionId]
      const isAlly = allies.has(u.factionId)

      // Concealment under fog-of-war:
      // A feint-ready enemy raiding tumen in an UNSCOUTED adjacent region stays hidden from basic eyes
      // until an Outrider scout_horizon screen sweeps that region (or our unit enters the region)!
      if (!isAlly && !isOccupied && !isScouted) {
        if (u.kind === 'tumen' && u.feintReady) continue
        if (r.terrain === 'winter_valley' && u.sheltered && u.riders <= 14) continue
      }

      const entry = {
        id: u.id,
        factionId: u.factionId,
        clanType: other?.clanType || 'unknown',
        personality: other?.personality || 'Unknown',
        kind: u.kind,
        regionId: u.regionId,
        terrain: r.terrain,
        herd: Math.round(u.herd),
        riders: Math.round(u.riders),
        sheltered: u.sheltered,
        // Feint trap posture is only unmasked when scouted or in the same region!
        feintReady: isAlly || isOccupied || isScouted ? u.feintReady : false,
        inMyRegion: isOccupied,
        bloodOathAlly: isAlly,
        oathbreaker: isOathbreaker(state, u.factionId),
      }
      if (isAlly) visibleAllies.push(entry)
      else visibleEnemies.push(entry)
    }
  }

  // Strictly filter events to global, self-involved, or occurring in visible regions
  const recentEvents = state.eventLog
    .filter((ev) => {
      if (ev.tick < state.tick - 3) return false
      if (ev.global) return true
      if (Array.isArray(ev.factions) && ev.factions.includes(factionId)) return true
      if (ev.regionId && visible.has(ev.regionId)) return true
      return false
    })
    .slice(-12)
    .map((ev) => ({ tick: ev.tick, kind: ev.kind, regionId: ev.regionId || null, text: ev.text }))

  // Pending Blood Oath offers directed at this clan
  const pendingOathOffers = []
  for (const [k, oath] of Object.entries(state.bloodOaths)) {
    if (!oath.active && oath.offeredTick >= state.tick - 6 && oath.proposer !== factionId) {
      const [a, b] = k.split('|')
      if (a === factionId || b === factionId) {
        pendingOathOffers.push({
          fromFactionId: oath.proposer,
          offeredTick: oath.offeredTick,
        })
      }
    }
  }

  // Active Outrider screens grant deeper seasonal forecast visibility!
  const activeScoutCount = Object.values(f.scoutScreens || {}).filter((exp) => exp >= state.tick).length
  const forecastHorizon = activeScoutCount > 0 || f.clanType === 'frost_herders' || f.clanType === 'steppe_hawks' ? 4 : 2
  const forecastVisible = state.ticksUntilSeasonChange <= forecastHorizon

  const scoreInfo = computeFactionScore(state, factionId)
  const myVote = state.kurultaiVotes[factionId] || null

  return {
    tick: state.tick,
    maxTicks: state.maxTicks,
    personality: f.personality,
    objective: state.worldSpec.objective,
    resources: {
      provisions: round1(f.provisions),
      silk: round1(f.silk),
      honor: round1(f.honor),
      herd: scoreInfo.herd,
      riders: scoreInfo.riders,
      regions: scoreInfo.regions,
    },
    units,
    nodes,
    visibleEnemies,
    visibleAllies,
    mailbox: f.mailbox.slice(-8).map((m) => ({ ...m })),
    events: recentEvents,
    score: scoreInfo.score,
    extra: {
      clanType: f.clanType,
      season: state.season,
      nextSeason: forecastVisible ? state.nextSeason : 'unknown',
      ticksUntilSeasonChange: state.ticksUntilSeasonChange,
      kurultaiStatus: state.kurultaiStatus,
      ticksUntilKurultai: state.ticksUntilKurultai,
      bannerHolder: state.bannerHolder,
      myKurultaiWeight: computeClanKurultaiWeight(state, factionId, myVote?.silkPledged || 0),
      myKurultaiVote: myVote ? { candidateId: myVote.candidateId, silkPledged: myVote.silkPledged } : null,
      activeBloodOaths: [...allies],
      pendingOathOffers,
      oathbreaker: isOathbreaker(state, factionId),
      oathbreakerUntilTick: f.oathbreakerUntilTick,
      merchantGoodwill: round1(f.merchantGoodwill),
      activeScoutRegions: Object.entries(f.scoutScreens || {})
        .filter(([, exp]) => exp >= state.tick)
        .map(([rid]) => rid),
      knownClans: Object.values(state.factions)
        .filter((x) => x.id !== factionId)
        .map((x) => ({
          id: x.id,
          name: x.name,
          clanType: x.clanType,
          oathbreaker: isOathbreaker(state, x.id),
          isBannerHolder: state.bannerHolder === x.id,
        })),
      steppeEcology: computeSteppeEcologyApi(
        state,
        factionId,
        visible,
        nodes,
        units,
        visibleEnemies,
        visibleAllies,
        forecastVisible,
      ),
    },
  }
}

// ---------------------------------------------------------------------------
// Blood Oath Betrayal Helper
// ---------------------------------------------------------------------------

function triggerOathbreakerIfAllied(state, attackerId, victimId, regionId, recordEvent) {
  if (!hasActiveBloodOath(state, attackerId, victimId)) return false
  const pk = pairKey(attackerId, victimId)
  delete state.bloodOaths[pk]
  const atk = state.factions[attackerId]
  const vic = state.factions[victimId]

  atk.oathbreakerUntilTick = state.tick + 12
  atk.oathbreakerCount++
  atk.honor = clamp(round1(atk.honor - 18), 0, MAX_HONOR)
  atk.merchantGoodwill = clamp(round1(atk.merchantGoodwill - 0.25), 0.4, 1.35)

  if (vic) {
    vic.honor = clamp(round1(vic.honor + 4), 0, MAX_HONOR)
    for (const u of getClanUnits(state, victimId)) {
      u.morale = clamp(u.morale + 10, 0, 100)
    }
    vic.mailbox.push({
      from: attackerId,
      text: `TREACHERY! ${atk.name} broke the Blood Oath at ${regionId} and is branded OATHBREAKER!`,
      tick: state.tick,
      kind: 'oathbreaker',
    })
    if (vic.mailbox.length > 24) vic.mailbox.shift()
  }

  recordEvent({
    kind: 'oathbreaker',
    global: true,
    regionId,
    factions: [attackerId, victimId],
    text: `${atk.name} broke its Blood Oath with ${vic?.name || victimId} at ${regionId} and is branded OATHBREAKER!`,
  })
  return true
}

// ---------------------------------------------------------------------------
// Contract Function 3: applyFactionActions
// ---------------------------------------------------------------------------

export function applyFactionActions(state, factionId, actions) {
  const f = state.factions[factionId]
  if (!f || !Array.isArray(actions)) return { applied: 0, rejected: 0, events: [] }

  const arch = CLAN_ARCHETYPES[f.clanType] || CLAN_ARCHETYPES.oath_riders
  const regionById = getRegionMap(state)
  const actedUnits = new Set()
  let oathsUsed = 0
  let votesUsed = 0
  let messagesUsed = 0
  let tradesUsed = 0

  let applied = 0
  let rejected = 0
  const events = []

  const recordEvent = (ev) => {
    const full = { tick: state.tick, ...ev }
    state.eventLog.push(full)
    if (state.eventLog.length > 260) state.eventLog.shift()
    events.push(full)
  }

  const findUnit = (act, preferredKind = null) => {
    if (act.actorId) {
      const u = state.units.find((x) => x.id === act.actorId && x.factionId === factionId && (x.riders > 0 || x.herd > 0))
      if (u) return u
    }
    const rid = act.from || act.meta?.regionId
    if (rid) {
      const u = state.units.find(
        (x) => x.factionId === factionId && x.regionId === rid && (x.riders > 0 || x.herd > 0) && !actedUnits.has(x.id),
      )
      if (u) return u
    }
    if (preferredKind) {
      const u = state.units.find(
        (x) => x.factionId === factionId && x.kind === preferredKind && (x.riders > 0 || x.herd > 0) && !actedUnits.has(x.id),
      )
      if (u) return u
    }
    return state.units.find((x) => x.factionId === factionId && (x.riders > 0 || x.herd > 0) && !actedUnits.has(x.id)) || null
  }

  for (const act of actions.slice(0, 12)) {
    if (!act || typeof act.type !== 'string') {
      rejected++
      continue
    }
    const type = act.type.trim().toLowerCase()

    // 1. migrate_camp
    if (type === 'migrate_camp') {
      const unit = findUnit(act)
      const destId = act.to || act.target
      if (!unit || actedUnits.has(unit.id) || !destId) {
        rejected++
        continue
      }
      const src = regionById.get(unit.regionId)
      const dst = regionById.get(destId)
      if (!src || !dst || src.id === dst.id || !src.neighbors.includes(dst.id)) {
        rejected++
        continue
      }
      const dstSpec = TERRAIN_TYPES[dst.terrain] || TERRAIN_TYPES.lush_grassland
      const ratio = computeMountRatio(unit)
      const mountDiscount = ratio >= 2.2 ? 0.78 : ratio >= 1.4 ? 0.92 : 1.25
      const dzudPenalty = state.season === 'dzud' && dst.terrain !== 'winter_valley' ? 1.25 : 1.0
      const baseCost = (unit.kind === 'camp' ? 3.5 : 2.0) * dstSpec.moveCost * arch.moveCostMult * mountDiscount * dzudPenalty
      const provCost = round1(Math.max(1, baseCost))

      if (f.provisions < provCost) {
        rejected++
        continue
      }

      const wantSplit = Boolean(act.meta?.splitTumen) && unit.kind === 'camp' && getClanUnits(state, factionId).length < MAX_UNITS_PER_CLAN
      if (wantSplit && unit.riders >= 12 && unit.herd >= 18) {
        const sendRiders = clamp(Math.round(act.amount || 8), 5, unit.riders - 6)
        const sendHerd = clamp(Math.round(sendRiders * 1.8), 8, unit.herd - 12)
        unit.riders -= sendRiders
        unit.herd -= sendHerd
        f.provisions = clamp(round1(f.provisions - provCost), 0, MAX_PROVISIONS)
        const newId = `${factionId}_tumen${state.nextUnitSeq++}`
        state.units.push({
          id: newId,
          factionId,
          kind: 'tumen',
          regionId: dst.id,
          herd: sendHerd,
          riders: sendRiders,
          scouts: 6,
          morale: unit.morale,
          sheltered: false,
          feintReady: false,
          feintDir: null,
          enteredTick: state.tick,
        })
        f.stats.migrations++
        actedUnits.add(unit.id)
        applied++
        recordEvent({
          kind: 'migrate_camp',
          regionId: dst.id,
          factions: [factionId],
          text: `${f.name} dispatched raiding tumen ${newId} (${sendRiders} riders) from ${src.id} to ${dst.id}.`,
        })
      } else {
        f.provisions = clamp(round1(f.provisions - provCost), 0, MAX_PROVISIONS)
        unit.regionId = dst.id
        unit.sheltered = false
        unit.feintReady = false
        unit.feintDir = null
        unit.enteredTick = state.tick

        // Check if moving into a hostile enemy's active feint_ambush trap!
        const ambushers = state.units.filter(
          (e) =>
            e.regionId === dst.id &&
            e.factionId !== factionId &&
            e.feintReady &&
            e.riders > 0 &&
            !hasActiveBloodOath(state, factionId, e.factionId),
        )
        if (ambushers.length > 0) {
          const trap = ambushers[0]
          const trapClan = state.factions[trap.factionId]
          const trapArch = CLAN_ARCHETYPES[trapClan.clanType] || CLAN_ARCHETYPES.steppe_hawks
          const dmgRiders = Math.min(unit.riders, Math.max(2, Math.round(trap.riders * 0.28 * trapArch.feintMult * (1 + dstSpec.ambush))))
          const stolenHerd = Math.min(unit.herd, Math.max(2, Math.round(dmgRiders * 1.4)))
          unit.riders = Math.max(0, unit.riders - dmgRiders)
          unit.herd = Math.max(0, unit.herd - stolenHerd)
          unit.morale = clamp(unit.morale - 12, 0, 100)
          trap.herd = clamp(trap.herd + stolenHerd, 0, MAX_UNIT_HERD)
          trap.feintReady = false
          trapClan.honor = clamp(round1(trapClan.honor + 4), 0, MAX_HONOR)
          trapClan.stats.feintsTriggered++
          recordEvent({
            kind: 'feint_trap',
            regionId: dst.id,
            factions: [factionId, trap.factionId],
            text: `${trapClan.name} sprang a feigned-retreat ambush on ${f.name} entering ${dst.id} (-${dmgRiders} riders, -${stolenHerd} horses)!`,
          })
        }

        f.stats.migrations++
        actedUnits.add(unit.id)
        applied++
        recordEvent({
          kind: 'migrate_camp',
          regionId: dst.id,
          factions: [factionId],
          text: `${f.name} migrated ${unit.kind} ${unit.id} from ${src.id} to ${dst.id}.`,
        })
      }
    }

    // 2. graze_herd
    else if (type === 'graze_herd') {
      const unit = findUnit(act, 'camp')
      if (!unit || actedUnits.has(unit.id)) {
        rejected++
        continue
      }
      const r = regionById.get(unit.regionId)
      if (!r || r.pasture < 2 || r.water < 2) {
        rejected++
        continue
      }
      const sSpec = SEASONS[state.season] || SEASONS.spring_thaw
      const shelterPenalty = unit.sheltered ? 0.65 : 1.0
      const demandPasture = clamp((10 + unit.herd * 0.26) * shelterPenalty, 6, 36)
      const pastureTaken = clamp(Math.min(demandPasture, r.pasture * 0.48), 1, r.pasture)
      const waterTaken = clamp(Math.min(pastureTaken * 0.65, r.water * 0.45), 1, r.water)

      r.pasture = clamp(round1(r.pasture - pastureTaken), 0, r.maxPasture)
      r.water = clamp(round1(r.water - waterTaken), 0, r.maxWater)

      // Overgrazing ecology check!
      const postRatio = r.pasture / Math.max(1, r.maxPasture)
      let overgrazedNow = false
      if (postRatio < 0.25) {
        r.overgrazedTicks = clamp(r.overgrazedTicks + 2, 0, 6)
        f.stats.overgrazes++
        overgrazedNow = true
      } else {
        f.stats.sustainableGrazes++
      }

      const waterFactor = waterTaken >= pastureTaken * 0.4 ? 1.0 : 0.72
      const herdGain = Math.max(1, Math.round(pastureTaken * 0.34 * arch.herdGrowthMult * sSpec.foalBonus * waterFactor))
      const provGain = round1(pastureTaken * 0.62 * sSpec.grazingProvisionMult * waterFactor)
      unit.herd = clamp(unit.herd + herdGain, 0, MAX_UNIT_HERD)
      unit.morale = clamp(unit.morale + 4, 0, 100)
      f.provisions = clamp(round1(f.provisions + provGain), 0, MAX_PROVISIONS)

      // Healthy prosperous camps naturally mount 1-2 new young riders from surplus horses
      let ridersRaised = 0
      if (unit.herd >= unit.riders * 2.2 && !overgrazedNow && unit.riders < MAX_UNIT_RIDERS) {
        ridersRaised = unit.kind === 'camp' ? 2 : 1
        unit.riders = clamp(unit.riders + ridersRaised, 0, MAX_UNIT_RIDERS)
      }

      actedUnits.add(unit.id)
      applied++
      recordEvent({
        kind: 'graze_herd',
        regionId: r.id,
        factions: [factionId],
        text: `${f.name} grazed at ${r.id}: +${herdGain} horses, +${provGain} provisions${ridersRaised ? `, +${ridersRaised} riders` : ''}${overgrazedNow ? ' (OVERGRAZED!)' : ''}.`,
      })
    }

    // 3. scout_horizon
    else if (type === 'scout_horizon') {
      const unit = findUnit(act, 'tumen')
      if (!unit || actedUnits.has(unit.id)) {
        rejected++
        continue
      }
      const cur = regionById.get(unit.regionId)
      if (!cur) {
        rejected++
        continue
      }
      const targetId = act.target || act.to || cur.id
      const hub = regionById.get(targetId)
      if (!hub || (hub.id !== cur.id && !cur.neighbors.includes(hub.id))) {
        rejected++
        continue
      }
      const duration = f.clanType === 'steppe_hawks' || unit.scouts >= 6 || computeMountRatio(unit) >= 2.0 ? 4 : 3
      f.scoutScreens[hub.id] = Math.max(f.scoutScreens[hub.id] || 0, state.tick + duration)
      // Also reinforce scout screen on current region if scouting an adjacent hub
      f.scoutScreens[cur.id] = Math.max(f.scoutScreens[cur.id] || 0, state.tick + 2)
      unit.morale = clamp(unit.morale + 3, 0, 100)
      f.honor = clamp(round1(f.honor + 0.6), 0, MAX_HONOR)
      f.stats.scoutsRun++

      actedUnits.add(unit.id)
      applied++
      recordEvent({
        kind: 'scout_horizon',
        regionId: hub.id,
        factions: [factionId],
        text: `${f.name} Outriders swept the horizon around ${hub.id} (${duration}-tick screen).`,
      })
    }

    // 4. raid_tribute
    else if (type === 'raid_tribute') {
      const raider = findUnit(act, 'tumen')
      if (!raider || actedUnits.has(raider.id) || raider.riders < 4) {
        rejected++
        continue
      }
      const src = regionById.get(raider.regionId)
      if (!src) {
        rejected++
        continue
      }
      const targetRef = act.target || act.to || ''

      // Determine whether target is a rival unit/faction OR a Silk Caravan Town / Ford / Oasis
      const rivalUnitsInRange = state.units.filter((u) => {
        if (u.factionId === factionId || (u.riders <= 0 && u.herd <= 0)) return false
        const inRange = u.regionId === src.id || src.neighbors.includes(u.regionId)
        if (!inRange) return false
        if (!targetRef) return false
        return u.id === targetRef || u.factionId === targetRef || u.regionId === targetRef
      })

      const targetRegion = regionById.get(targetRef) || (targetRef === '' ? src : null)
      const isCaravanRaid =
        (!rivalUnitsInRange.length || (targetRegion && targetRegion.caravanWealth >= 12 && targetRef === targetRegion.id && !rivalUnitsInRange.some((u) => u.id === targetRef || u.factionId === targetRef))) &&
        targetRegion &&
        (targetRegion.id === src.id || src.neighbors.includes(targetRegion.id)) &&
        targetRegion.caravanWealth >= 8

      if (rivalUnitsInRange.length > 0 && !isCaravanRaid) {
        // Rival clan raid!
        rivalUnitsInRange.sort((a, b) => (a.regionId === src.id ? 0 : 1) - (b.regionId === src.id ? 0 : 1) || a.riders - b.riders)
        const def = rivalUnitsInRange[0]
        const defClan = state.factions[def.factionId]
        const defArch = CLAN_ARCHETYPES[defClan.clanType] || CLAN_ARCHETYPES.oath_riders
        const fightRegion = regionById.get(def.regionId) || src
        const fightSpec = TERRAIN_TYPES[fightRegion.terrain] || TERRAIN_TYPES.lush_grassland

        // Check Blood Oath betrayal -> brands attacker OATHBREAKER!
        triggerOathbreakerIfAllied(state, factionId, def.factionId, fightRegion.id, recordEvent)

        raider.sheltered = false
        raider.feintReady = false

        // Check if defender had a primed feigned-retreat ambush!
        const sprangFeint = def.feintReady
        if (sprangFeint) {
          def.feintReady = false
          defClan.stats.feintsTriggered++
        }

        const atkMount = mountCombatMultiplier(raider)
        const defMount = mountCombatMultiplier(def)
        const defShelterMult = def.sheltered ? 0.78 : 1.0
        const defAlliesHere = getActiveOathPartners(state, def.factionId).some((pid) =>
          state.units.some((u) => u.factionId === pid && u.regionId === fightRegion.id && u.riders > 0),
        )
        const allyDefMult = defAlliesHere ? 0.8 : 1.0
        const rngRoll = 0.92 + nextRand(state) * 0.16

        let defRiderLoss
        let atkRiderLoss
        if (sprangFeint) {
          // Feigned retreat turns the tables sharply!
          atkRiderLoss = Math.min(raider.riders, Math.max(2, Math.round(def.riders * 0.36 * defArch.feintMult * defMount * (1 + fightSpec.ambush))))
          defRiderLoss = Math.min(def.riders, Math.max(1, Math.round(raider.riders * 0.14 * arch.raidMult * atkMount)))
        } else {
          defRiderLoss = Math.min(
            def.riders,
            Math.max(1, Math.round(raider.riders * 0.34 * arch.raidMult * atkMount * defShelterMult * allyDefMult * rngRoll)),
          )
          atkRiderLoss = Math.min(
            raider.riders - 1,
            Math.max(1, Math.round(def.riders * 0.2 * defArch.raidMult * defMount * (def.kind === 'camp' ? 1.08 : 1.0))),
          )
        }

        def.riders = Math.max(0, def.riders - defRiderLoss)
        raider.riders = Math.max(0, raider.riders - atkRiderLoss)

        const wonRaid = !sprangFeint && (defRiderLoss >= atkRiderLoss || def.riders === 0)
        let plunderSilk = 0
        let plunderProv = 0
        let stolenHerd = 0
        if (wonRaid) {
          plunderSilk = round1(Math.min(defClan.silk * 0.28, 6 + defRiderLoss * 1.6))
          plunderProv = round1(Math.min(defClan.provisions * 0.22, 5 + defRiderLoss * 1.1))
          stolenHerd = Math.min(def.herd, Math.max(2, Math.round(defRiderLoss * 1.5)))
          defClan.silk = clamp(round1(defClan.silk - plunderSilk), 0, MAX_SILK)
          defClan.provisions = clamp(round1(defClan.provisions - plunderProv), 0, MAX_PROVISIONS)
          def.herd = Math.max(0, def.herd - stolenHerd)
          f.silk = clamp(round1(f.silk + plunderSilk), 0, MAX_SILK)
          f.provisions = clamp(round1(f.provisions + plunderProv), 0, MAX_PROVISIONS)
          raider.herd = clamp(raider.herd + stolenHerd, 0, MAX_UNIT_HERD)
          f.honor = clamp(round1(f.honor + 2.5), 0, MAX_HONOR)
          f.stats.raidsWon++
        } else if (sprangFeint) {
          const lostHorses = Math.min(raider.herd, Math.max(2, Math.round(atkRiderLoss * 1.2)))
          raider.herd = Math.max(0, raider.herd - lostHorses)
          def.herd = clamp(def.herd + lostHorses, 0, MAX_UNIT_HERD)
          defClan.honor = clamp(round1(defClan.honor + 4.5), 0, MAX_HONOR)
        }

        actedUnits.add(raider.id)
        applied++
        recordEvent({
          kind: sprangFeint ? 'feint_counter' : 'raid_clan',
          regionId: fightRegion.id,
          factions: [factionId, def.factionId],
          text: sprangFeint
            ? `${defClan.name} lured ${f.name}'s raid into a feigned-retreat ambush at ${fightRegion.id} (raider -${atkRiderLoss}, def -${defRiderLoss})!`
            : `${f.name} raided ${defClan.name} at ${fightRegion.id}: def -${defRiderLoss}, atk -${atkRiderLoss} riders (+${plunderSilk} silk, +${stolenHerd} horses).`,
        })
      } else if (isCaravanRaid) {
        // Silk Caravan Town / Oasis / Ford tribute extraction!
        const sSpec = SEASONS[state.season] || SEASONS.high_summer
        const extractBase = (8 + raider.riders * 0.72) * arch.raidMult * mountCombatMultiplier(raider) * sSpec.caravanMult
        const taken = clamp(Math.min(extractBase, targetRegion.caravanWealth * 0.58), 3, targetRegion.caravanWealth)
        targetRegion.caravanWealth = clamp(round1(targetRegion.caravanWealth - taken), 0, targetRegion.maxCaravanWealth)

        const silkGain = round1(taken * 0.78)
        const provGain = round1(taken * 0.35)
        f.silk = clamp(round1(f.silk + silkGain), 0, MAX_SILK)
        f.provisions = clamp(round1(f.provisions + provGain), 0, MAX_PROVISIONS)
        f.honor = clamp(round1(f.honor + 1.5), 0, MAX_HONOR)
        f.merchantGoodwill = clamp(round1(f.merchantGoodwill - 0.1), 0.4, 1.35)
        f.stats.raidsWon++

        // Light garrison skirmish on heavily fortified silk towns
        if (targetRegion.terrain === 'silk_town' && raider.riders > 6 && nextRand(state) < 0.45) {
          raider.riders = Math.max(1, raider.riders - 1)
        }

        actedUnits.add(raider.id)
        applied++
        recordEvent({
          kind: 'raid_tribute',
          regionId: targetRegion.id,
          factions: [factionId],
          text: `${f.name} extracted Silk Road tribute from ${targetRegion.id}: +${silkGain} silk, +${provGain} provisions.`,
        })
      } else {
        rejected++
        continue
      }
    }

    // 5. feint_ambush (Mounted Feigned-Retreat Tactics!)
    else if (type === 'feint_ambush') {
      const unit = findUnit(act, 'tumen')
      if (!unit || actedUnits.has(unit.id) || unit.riders < 4) {
        rejected++
        continue
      }
      const cur = regionById.get(unit.regionId)
      if (!cur) {
        rejected++
        continue
      }
      const curSpec = TERRAIN_TYPES[cur.terrain] || TERRAIN_TYPES.lush_grassland
      const retreatTo = act.to && cur.neighbors.includes(act.to) ? act.to : null
      const targetRef = act.target || ''

      // Check if an enemy unit is in the same or adjacent region for an active feigned-retreat strike
      const nearbyEnemies = state.units.filter((u) => {
        if (u.factionId === factionId || u.riders <= 0) return false
        const inRange = u.regionId === cur.id || cur.neighbors.includes(u.regionId)
        if (!inRange) return false
        if (!targetRef) return u.regionId === cur.id
        return u.id === targetRef || u.factionId === targetRef || u.regionId === targetRef
      })

      if (nearbyEnemies.length > 0 && (targetRef || nearbyEnemies.some((e) => e.regionId === cur.id))) {
        const foe = nearbyEnemies[0]
        const foeClan = state.factions[foe.factionId]
        const foeRegion = regionById.get(foe.regionId) || cur
        const foeSpec = TERRAIN_TYPES[foeRegion.terrain] || TERRAIN_TYPES.lush_grassland

        // Trigger Oathbreaker if feint-ambushing a Blood Oath ally!
        triggerOathbreakerIfAllied(state, factionId, foe.factionId, foeRegion.id, recordEvent)

        const mountMult = mountCombatMultiplier(unit)
        const ambushMult = 1 + foeSpec.ambush + (unit.kind === 'tumen' ? 0.14 : 0)
        const foeLoss = Math.min(foe.riders, Math.max(1, Math.round(unit.riders * 0.3 * arch.feintMult * mountMult * ambushMult)))
        const selfLoss = Math.min(unit.riders - 1, Math.max(0, Math.round(foe.riders * 0.08)))
        const capturedHorses = Math.min(foe.herd, Math.max(1, Math.round(foeLoss * 1.25)))

        foe.riders = Math.max(0, foe.riders - foeLoss)
        foe.herd = Math.max(0, foe.herd - capturedHorses)
        unit.riders = Math.max(1, unit.riders - selfLoss)
        unit.herd = clamp(unit.herd + capturedHorses, 0, MAX_UNIT_HERD)
        unit.sheltered = false
        unit.feintReady = false

        // Slip away to retreatTo if specified (classic Parthian shot + withdrawal!)
        if (retreatTo && f.provisions >= 1.5) {
          f.provisions = clamp(round1(f.provisions - 1.5), 0, MAX_PROVISIONS)
          unit.regionId = retreatTo
          unit.enteredTick = state.tick
        }

        f.honor = clamp(round1(f.honor + 3.2), 0, MAX_HONOR)
        f.stats.feintsTriggered++
        actedUnits.add(unit.id)
        applied++
        recordEvent({
          kind: 'feint_ambush',
          regionId: foeRegion.id,
          factions: [factionId, foe.factionId],
          text: `${f.name} executed a mounted feigned-retreat against ${foeClan.name} at ${foeRegion.id}: foe -${foeLoss} riders, +${capturedHorses} captured horses.`,
        })
      } else {
        // Set concealed feigned-retreat ambush screen in current region!
        unit.feintReady = true
        unit.sheltered = false
        unit.feintDir = retreatTo
        f.honor = clamp(round1(f.honor + 0.5), 0, MAX_HONOR)
        actedUnits.add(unit.id)
        applied++
        recordEvent({
          kind: 'feint_set',
          regionId: cur.id,
          factions: [factionId],
          text: `${f.name} prepared a concealed feigned-retreat screen at ${cur.id} (ambush bonus ${Math.round(curSpec.ambush * 100)}%).`,
        })
      }
    }

    // 6. swear_oath (Blood Oath Alliances!)
    else if (type === 'swear_oath') {
      if (oathsUsed >= 1) {
        rejected++
        continue
      }
      const targetFid = act.target
      const other = state.factions[targetFid]
      if (!other || targetFid === factionId || isOathbreaker(state, factionId)) {
        rejected++
        continue
      }
      const pk = pairKey(factionId, targetFid)
      const existing = state.bloodOaths[pk]
      if (existing && existing.active && existing.expiresTick >= state.tick) {
        existing.expiresTick = state.tick + 12
        f.honor = clamp(round1(f.honor + 1.5), 0, MAX_HONOR)
        oathsUsed++
        applied++
        recordEvent({
          kind: 'blood_oath',
          factions: [factionId, targetFid],
          text: `${f.name} renewed its Blood Oath brotherhood with ${other.name}.`,
        })
      } else if (existing && !existing.active && existing.proposer === targetFid && existing.offeredTick >= state.tick - 6) {
        state.bloodOaths[pk] = {
          active: true,
          proposer: targetFid,
          offeredTick: existing.offeredTick,
          expiresTick: state.tick + 12,
        }
        f.honor = clamp(round1(f.honor + 4 * arch.oathBonus), 0, MAX_HONOR)
        other.honor = clamp(round1(other.honor + 4), 0, MAX_HONOR)
        other.mailbox.push({
          from: factionId,
          text: `${f.name} drank the cup and sealed our Blood Oath! Joint honor & Kurultai strength active.`,
          tick: state.tick,
          kind: 'oath_sealed',
        })
        if (other.mailbox.length > 24) other.mailbox.shift()
        oathsUsed++
        applied++
        recordEvent({
          kind: 'blood_oath',
          global: true,
          factions: [factionId, targetFid],
          text: `${f.name} and ${other.name} swore a sacred Blood Oath!`,
        })
      } else {
        state.bloodOaths[pk] = {
          active: false,
          proposer: factionId,
          offeredTick: state.tick,
          expiresTick: state.tick + 6,
        }
        other.mailbox.push({
          from: factionId,
          text: `Offering a Blood Oath of steppe brotherhood for shared honor and Kurultai votes.`,
          tick: state.tick,
          kind: 'oath_offer',
        })
        if (other.mailbox.length > 24) other.mailbox.shift()
        oathsUsed++
        applied++
        recordEvent({
          kind: 'oath_offer',
          factions: [factionId, targetFid],
          text: `${f.name} offered a Blood Oath to ${other.name}.`,
        })
      }
    }

    // 7. trade_silk
    else if (type === 'trade_silk') {
      if (tradesUsed >= 2) {
        rejected++
        continue
      }
      const unit = findUnit(act, 'camp')
      if (!unit) {
        rejected++
        continue
      }
      const cur = regionById.get(unit.regionId)
      const targetRegion = (act.target && regionById.get(act.target)) || cur
      if (
        !cur ||
        !targetRegion ||
        (targetRegion.id !== cur.id && !cur.neighbors.includes(targetRegion.id)) ||
        !['silk_town', 'salt_oasis', 'river_ford'].includes(targetRegion.terrain)
      ) {
        rejected++
        continue
      }

      const mode = String(act.meta?.mode || act.item || 'sell_livestock').toLowerCase()
      const oathPenalty = isOathbreaker(state, factionId) ? 0.85 : 1.0
      const tradeEff = arch.tradeMult * f.merchantGoodwill * oathPenalty
      const sSpec = SEASONS[state.season] || SEASONS.high_summer

      if (mode === 'buy_provisions') {
        const spend = clamp(Math.round(act.amount || 10), 4, 30)
        if (f.silk < spend) {
          rejected++
          continue
        }
        const gain = round1(spend * 1.75 * tradeEff)
        f.silk = clamp(round1(f.silk - spend), 0, MAX_SILK)
        f.provisions = clamp(round1(f.provisions + gain), 0, MAX_PROVISIONS)
        f.merchantGoodwill = clamp(round1(f.merchantGoodwill + 0.04), 0.4, 1.35)
        f.stats.silkTrades++
        tradesUsed++
        applied++
        recordEvent({
          kind: 'trade_silk',
          regionId: targetRegion.id,
          factions: [factionId],
          text: `${f.name} traded ${spend} silk for +${gain} winter provisions at ${targetRegion.id}.`,
        })
      } else if (mode === 'recruit_riders') {
        const spend = clamp(Math.round(act.amount || 14), 8, 36)
        if (f.silk < spend || unit.riders >= MAX_UNIT_RIDERS) {
          rejected++
          continue
        }
        const newRiders = Math.max(2, Math.round((spend / 3.5) * (0.9 + tradeEff * 0.15)))
        f.silk = clamp(round1(f.silk - spend), 0, MAX_SILK)
        unit.riders = clamp(unit.riders + newRiders, 0, MAX_UNIT_RIDERS)
        f.stats.silkTrades++
        tradesUsed++
        applied++
        recordEvent({
          kind: 'trade_silk',
          regionId: targetRegion.id,
          factions: [factionId],
          text: `${f.name} outfitted +${newRiders} armored riders for ${spend} silk at ${targetRegion.id}.`,
        })
      } else {
        // Default: sell surplus horses / wool to Silk Caravans for silk + honor!
        if (targetRegion.caravanWealth < 4 || unit.herd < 10) {
          rejected++
          continue
        }
        const horsesSold = clamp(Math.round(act.amount || 6), 3, Math.min(14, unit.herd - 6))
        const rawSilk = horsesSold * 2.4 * tradeEff * sSpec.caravanMult
        const silkEarned = round1(Math.min(rawSilk, targetRegion.caravanWealth * 0.65 + 4))
        unit.herd = Math.max(4, unit.herd - horsesSold)
        targetRegion.caravanWealth = clamp(round1(targetRegion.caravanWealth - silkEarned * 0.35), 0, targetRegion.maxCaravanWealth)
        f.silk = clamp(round1(f.silk + silkEarned), 0, MAX_SILK)
        f.honor = clamp(round1(f.honor + 1.8), 0, MAX_HONOR)
        f.merchantGoodwill = clamp(round1(f.merchantGoodwill + 0.06), 0.4, 1.35)
        f.stats.silkTrades++
        tradesUsed++
        applied++
        recordEvent({
          kind: 'trade_silk',
          regionId: targetRegion.id,
          factions: [factionId],
          text: `${f.name} traded ${horsesSold} steppe horses at ${targetRegion.id} for +${silkEarned} silk (+1.8 honor).`,
        })
      }
    }

    // 8. shelter_dzud
    else if (type === 'shelter_dzud') {
      const unit = findUnit(act)
      if (!unit || actedUnits.has(unit.id)) {
        rejected++
        continue
      }
      const wantUnshelter = act.meta?.unshelter === true
      if (wantUnshelter) {
        unit.sheltered = false
      } else {
        // Optional emergency provision feed boosts morale & dzud survival
        if (f.provisions >= 3) {
          f.provisions = clamp(round1(f.provisions - 3), 0, MAX_PROVISIONS)
          unit.morale = clamp(unit.morale + 6, 0, 100)
        }
        unit.sheltered = true
        unit.feintReady = false
        f.stats.dzudsSheltered++
      }
      actedUnits.add(unit.id)
      applied++
      recordEvent({
        kind: 'shelter_dzud',
        regionId: unit.regionId,
        factions: [factionId],
        text: `${f.name} ${unit.sheltered ? 'pitched felt dzud windbreaks' : 'struck winter shelter'} for ${unit.id} at ${unit.regionId}.`,
      })
    }

    // 9. vote_kurultai
    else if (type === 'vote_kurultai') {
      if (votesUsed >= 1 || (state.kurultaiStatus !== 'open' && state.kurultaiStatus !== 'approaching')) {
        rejected++
        continue
      }
      const candidateId = act.target || factionId
      if (!state.factions[candidateId]) {
        rejected++
        continue
      }
      // Can vote for self or a Blood Oath ally (or any living clan)
      if (getClanUnits(state, candidateId).length === 0) {
        rejected++
        continue
      }
      const pledge = clamp(Math.round(act.amount || 0), 0, Math.min(30, Math.floor(f.silk)))
      if (pledge > 0) {
        f.silk = clamp(round1(f.silk - pledge), 0, MAX_SILK)
      }
      state.kurultaiVotes[factionId] = {
        candidateId,
        silkPledged: (state.kurultaiVotes[factionId]?.silkPledged || 0) + pledge,
        tick: state.tick,
      }
      f.honor = clamp(round1(f.honor + 1.5 + (pledge > 0 ? 1.0 : 0)), 0, MAX_HONOR)
      f.stats.kurultaiVotes++
      votesUsed++
      applied++
      recordEvent({
        kind: 'vote_kurultai',
        global: true,
        factions: [factionId, candidateId],
        text: `${f.name} cast its Kurultai vote for ${state.factions[candidateId].name}${pledge > 0 ? ` (hospitality gift: ${pledge} silk)` : ''}.`,
      })
    }

    // 10. message
    else if (type === 'message') {
      if (messagesUsed >= 2) {
        rejected++
        continue
      }
      const targetFid = act.target
      const other = state.factions[targetFid]
      if (!other || targetFid === factionId || !act.message) {
        rejected++
        continue
      }
      other.mailbox.push({
        from: factionId,
        text: String(act.message).slice(0, 280),
        tick: state.tick,
        kind: String(act.meta?.kind || 'diplomacy'),
      })
      if (other.mailbox.length > 24) other.mailbox.shift()
      messagesUsed++
      applied++
    } else {
      rejected++
    }
  }

  state.units = state.units.filter((u) => u.riders > 0 || u.herd > 0)
  refreshRegionControl(state)
  return { applied, rejected, events }
}

// ---------------------------------------------------------------------------
// Contract Function 4: stepWorld
// ---------------------------------------------------------------------------

export function stepWorld(state) {
  const tickEvents = []
  const prevSeason = state.season
  const sSpec = SEASONS[state.season] || SEASONS.spring_thaw
  const regionById = getRegionMap(state)

  // 1. Dynamic Pasture, Water & Caravan Wealth Ecology
  for (const r of state.regions) {
    const tSpec = TERRAIN_TYPES[r.terrain] || TERRAIN_TYPES.lush_grassland
    r.dzudIntensity = clamp(Math.round(tSpec.dzudExposure * sSpec.dzudMult), 0, 10)
    r.droughtIntensity = clamp(Math.round(tSpec.droughtExposure * sSpec.droughtMult), 0, 10)

    // Pasture regeneration (slowed sharply if overgrazed or under dzud/drought)
    const ratio = r.pasture / Math.max(1, r.maxPasture)
    const overgrazeMult = r.overgrazedTicks > 0 ? 0.38 : 1.0
    const logisticMult = ratio < 0.2 ? 0.55 : ratio < 0.78 ? 1.15 : 0.72
    const droughtPastureBurn = r.droughtIntensity >= 5 ? r.droughtIntensity * 0.95 : 0
    const pastureRegen = r.regenRate * sSpec.pastureRegen * overgrazeMult * logisticMult - droughtPastureBurn
    r.pasture = clamp(round1(r.pasture + pastureRegen), 0, r.maxPasture)
    if (r.overgrazedTicks > 0) r.overgrazedTicks--

    // Water cycle (spring thaw refills, drought drains exposed steppe, oases/fords stay strong)
    const waterChange = r.waterRegen + sSpec.waterDelta - r.droughtIntensity * 1.1
    r.water = clamp(round1(r.water + waterChange), 0, r.maxWater)

    // Silk Caravan wealth regeneration
    r.caravanWealth = clamp(round1(r.caravanWealth + r.caravanRegen * sSpec.caravanMult), 0, r.maxCaravanWealth)
  }

  // 2. Unit Logistics, Dzud Blizzards, Drought Thirst & Overcrowding
  const herdByRegion = new Map()
  for (const u of state.units) {
    if (u.riders <= 0 && u.herd <= 0) continue
    herdByRegion.set(u.regionId, (herdByRegion.get(u.regionId) || 0) + u.herd)
  }

  for (const u of state.units) {
    if (u.riders <= 0 && u.herd <= 0) continue
    const f = state.factions[u.factionId]
    const r = regionById.get(u.regionId)
    if (!f || !r) continue
    const arch = CLAN_ARCHETYPES[f.clanType] || CLAN_ARCHETYPES.oath_riders
    const tSpec = TERRAIN_TYPES[r.terrain] || TERRAIN_TYPES.lush_grassland

    // Basic camp/tumen upkeep (provisions consumed slightly; if empty, herds are butchered!)
    const upkeep = round1(u.riders * 0.14)
    if (f.provisions >= upkeep) {
      f.provisions = clamp(round1(f.provisions - upkeep), 0, MAX_PROVISIONS)
    } else {
      f.provisions = 0
      const butcher = Math.min(u.herd, Math.max(1, Math.round(upkeep * 0.8)))
      u.herd = Math.max(0, u.herd - butcher)
      if (u.herd === 0 && u.riders > 1) {
        u.riders = Math.max(1, u.riders - 1)
      }
      u.morale = clamp(u.morale - 4, 0, 100)
    }

    // Dzud blizzard attrition! Strongly mitigated by Winter Valleys, shelter_dzud, and Frost Herder resilience
    if (r.dzudIntensity >= 3) {
      const shelterMit = (u.sheltered ? 0.62 : 0) + r.shelter * 0.65
      const netCold = Math.max(0, r.dzudIntensity * (1 - Math.min(0.86, shelterMit)) / arch.dzudResist)
      if (netCold >= 1.2) {
        const herdLoss = Math.min(u.herd, Math.max(1, Math.round(netCold * (u.herd * 0.032 + 0.9))))
        const riderLoss = netCold >= 3.2 ? Math.min(Math.max(0, u.riders - 1), Math.max(1, Math.round(netCold * 0.35))) : 0
        u.herd = Math.max(0, u.herd - herdLoss)
        u.riders = Math.max(0, u.riders - riderLoss)
        u.morale = clamp(u.morale - 6, 0, 100)
        if (herdLoss >= 3 || riderLoss >= 1) {
          tickEvents.push({
            tick: state.tick,
            kind: 'dzud_loss',
            regionId: r.id,
            factions: [u.factionId],
            text: `Iron dzud at ${r.id} claimed ${herdLoss} horses${riderLoss ? ` and ${riderLoss} riders` : ''} from ${f.name}.`,
          })
        }
      }
    }

    // Summer drought thirst attrition when water is depleted!
    if (r.droughtIntensity >= 5 && r.water < 24) {
      const shelterMit = u.sheltered ? 0.5 : 1.0
      const herdLoss = Math.min(u.herd, Math.max(1, Math.round((24 - r.water) * 0.14 * shelterMit)))
      u.herd = Math.max(0, u.herd - herdLoss)
      u.morale = clamp(u.morale - 4, 0, 100)
      if (herdLoss >= 3) {
        tickEvents.push({
          tick: state.tick,
          kind: 'drought_loss',
          regionId: r.id,
          factions: [u.factionId],
          text: `Summer drought at ${r.id} parched ${herdLoss} horses from ${f.name}.`,
        })
      }
    }

    // Passive pasture grazing wear if huge herds crowd one tile
    const totalHerdHere = herdByRegion.get(r.id) || 0
    if (totalHerdHere > r.maxPasture * 0.95 && u.herd > 10) {
      const crowdLoss = Math.min(u.herd - 4, Math.max(1, Math.round((totalHerdHere - r.maxPasture * 0.95) * 0.05)))
      u.herd = Math.max(0, u.herd - crowdLoss)
    }

    // Sacred Peak honor aura
    if (tSpec.honorAura > 0 && r.controller === u.factionId && u.kind === 'camp') {
      f.honor = clamp(round1(f.honor + tSpec.honorAura), 0, MAX_HONOR)
    }
  }

  state.units = state.units.filter((u) => u.riders > 0 || u.herd > 0)

  // 3. Blood Oaths upkeep & Banner of the Steppe tribute
  for (const [k, oath] of Object.entries(state.bloodOaths)) {
    if (oath.expiresTick < state.tick) {
      delete state.bloodOaths[k]
      continue
    }
    if (oath.active) {
      const [a, b] = k.split('|')
      for (const fid of [a, b]) {
        const cf = state.factions[fid]
        if (cf && getClanUnits(state, fid).length > 0) {
          const arch = CLAN_ARCHETYPES[cf.clanType] || CLAN_ARCHETYPES.oath_riders
          cf.honor = clamp(round1(cf.honor + 1.5 * arch.oathBonus), 0, MAX_HONOR)
          cf.stats.oathTicks++
        }
      }
    }
  }

  if (state.bannerHolder && state.factions[state.bannerHolder] && getClanUnits(state, state.bannerHolder).length > 0) {
    const bh = state.factions[state.bannerHolder]
    bh.honor = clamp(round1(bh.honor + 2.8), 0, MAX_HONOR)
    bh.silk = clamp(round1(bh.silk + 4.0), 0, MAX_SILK)
  }

  // Expire stale Outrider scout screens
  for (const f of Object.values(state.factions)) {
    for (const [rid, exp] of Object.entries(f.scoutScreens)) {
      if (exp < state.tick) delete f.scoutScreens[rid]
    }
  }

  refreshRegionControl(state)

  // 4. Advance tick, resolve Kurultai Great Assembly if scheduled, update season
  state.tick++

  const interval = Math.max(4, state.worldSpec.kurultaiInterval || 7)
  if (state.tick > 0 && state.tick % interval === 0) {
    // Tally Kurultai Great Assembly votes!
    const tallies = new Map()
    for (const [voterId, vote] of Object.entries(state.kurultaiVotes)) {
      if (!state.factions[voterId] || getClanUnits(state, voterId).length === 0) continue
      const cand = vote.candidateId
      if (!state.factions[cand] || getClanUnits(state, cand).length === 0) continue
      let weight = computeClanKurultaiWeight(state, voterId, vote.silkPledged || 0)
      if (cand !== voterId && hasActiveBloodOath(state, voterId, cand)) {
        weight = round1(weight * 1.25) // Coalition brotherhood boost!
      }
      tallies.set(cand, round1((tallies.get(cand) || 0) + weight))
    }

    // Any living clan that did not explicitly vote gets a modest passive presence tally (35%) so assemblies still crown a Khan
    for (const fid of Object.keys(state.factions)) {
      if (getClanUnits(state, fid).length === 0) continue
      if (!state.kurultaiVotes[fid]) {
        const passive = round1(computeClanKurultaiWeight(state, fid, 0) * 0.35)
        tallies.set(fid, round1((tallies.get(fid) || 0) + passive))
      }
    }

    let winnerId = null
    let bestWeight = -1
    for (const [cid, w] of tallies.entries()) {
      if (w > bestWeight || (w === bestWeight && winnerId && cid < winnerId)) {
        bestWeight = w
        winnerId = cid
      }
    }

    if (winnerId && state.factions[winnerId]) {
      state.bannerHolder = winnerId
      const wf = state.factions[winnerId]
      wf.stats.kurultaiWins++
      wf.honor = clamp(round1(wf.honor + 10), 0, MAX_HONOR)
      wf.silk = clamp(round1(wf.silk + 10), 0, MAX_SILK)

      // Reward Blood Oath allies who voted for the victorious Khan!
      for (const [voterId, vote] of Object.entries(state.kurultaiVotes)) {
        if (voterId !== winnerId && vote.candidateId === winnerId && hasActiveBloodOath(state, voterId, winnerId)) {
          const ally = state.factions[voterId]
          if (ally) {
            ally.honor = clamp(round1(ally.honor + 5), 0, MAX_HONOR)
            ally.silk = clamp(round1(ally.silk + 6), 0, MAX_SILK)
          }
        }
      }

      const ev = {
        tick: state.tick,
        global: true,
        kind: 'kurultai_result',
        factions: [winnerId],
        text: `Great Kurultai concluded! ${wf.name} claimed the Banner of the Steppe (${bestWeight} vote weight)!`,
      }
      state.eventLog.push(ev)
      tickEvents.push(ev)
    }
    state.kurultaiVotes = {}
  }

  const nextSeasonInfo = getSeasonAt(state.worldSpec, state.tick)
  state.season = nextSeasonInfo.season
  state.nextSeason = nextSeasonInfo.nextSeason
  state.ticksUntilSeasonChange = nextSeasonInfo.ticksUntilChange
  updateRegionWeather(state)

  const kInfo = getKurultaiInfo(state.worldSpec, state.tick)
  state.kurultaiStatus = kInfo.status
  state.nextKurultaiTick = kInfo.nextKurultaiTick
  state.ticksUntilKurultai = kInfo.ticksUntilKurultai

  if (state.season !== prevSeason) {
    const ev = {
      tick: state.tick,
      global: true,
      kind: 'season_shift',
      text: `Steppe season shifted from ${prevSeason} to ${state.season}!`,
    }
    state.eventLog.push(ev)
    tickEvents.push(ev)
  }

  for (const ev of tickEvents) {
    if (!state.eventLog.includes(ev)) state.eventLog.push(ev)
  }
  if (state.eventLog.length > 260) state.eventLog.splice(0, state.eventLog.length - 260)

  const aliveClans = Object.keys(state.factions).filter((fid) => getClanUnits(state, fid).length > 0)
  const done = state.tick >= state.maxTicks || aliveClans.length <= 1
  return { tickEvents, done }
}

// ---------------------------------------------------------------------------
// Contract Function 5: scoreWorld
// ---------------------------------------------------------------------------

export function scoreWorld(state) {
  const rows = Object.values(state.factions).map((f) => {
    const s = computeFactionScore(state, f.id)
    return {
      factionId: f.id,
      name: f.name,
      clanType: f.clanType,
      score: s.score,
      alive: s.alive,
      herd: s.herd,
      riders: s.riders,
      silk: s.silk,
      honor: s.honor,
      regions: s.regions,
      kurultaiWins: s.kurultaiWins,
      bannerHolder: state.bannerHolder === f.id,
      oathbreaker: s.oathbreaker,
      breakdown: s.breakdown,
    }
  })

  rows.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    if (b.kurultaiWins !== a.kurultaiWins) return b.kurultaiWins - a.kurultaiWins
    if (b.honor !== a.honor) return b.honor - a.honor
    return a.factionId.localeCompare(b.factionId)
  })

  const standings = rows.map((r, idx) => ({ ...r, rank: idx + 1 }))
  const winner = standings[0]
  const runnerUp = standings[1]
  const summary = winner
    ? `${winner.name} (${winner.clanType}) won ${state.worldSpec.title} with ${winner.score} pts (${winner.herd} horses, ${winner.riders} riders, ${winner.honor} honor, ${winner.kurultaiWins} Kurultai wins)` +
      (runnerUp ? ` over ${runnerUp.name} (${runnerUp.score} pts).` : '.')
    : `No clan survived ${state.worldSpec.title}.`

  return {
    standings,
    winnerId: winner ? winner.factionId : null,
    summary,
  }
}

// ---------------------------------------------------------------------------
// Contract Function 6: baselineCodebase
// Supports: 'weak_baseline', 'balanced', 'iron_horde', 'silk_broker', 'winter_survivor'
// ---------------------------------------------------------------------------

function makeWeakDoctrine() {
  return `
const actions: ActionProposal[] = [];
const units = ctx.units || [];
if (!units.length) return actions;

const order = await ctx.delegate(
  'herdmaster',
  'What should the camp do this turn?',
  ['idle_camp', 'basic_graze', 'sit_shelter'],
  { tick: ctx.tick, provisions: ctx.resources.provisions, season: ctx.extra.season }
);

const first = units[0];
if (order === 'basic_graze') {
  actions.push(ctx.act('graze_herd', { actorId: first.id }));
} else if (order === 'sit_shelter') {
  actions.push(ctx.act('shelter_dzud', { actorId: first.id }));
} else if (ctx.tick % 3 === 0) {
  actions.push(ctx.act('graze_herd', { actorId: first.id }));
}
return actions;
`.trim()
}

function makeStrongDoctrine(style) {
  const modeTag =
    style === 'iron_horde'
      ? 'iron_horde'
      : style === 'silk_broker'
        ? 'silk_broker'
        : style === 'winter_survivor'
          ? 'winter_survivor'
          : 'balanced'

  return `
const STYLE: string = '${modeTag}';
const actions: ActionProposal[] = [];
const units = ctx.units || [];
const nodes = ctx.nodes || [];
const enemies = ctx.visibleEnemies || [];
if (!units.length || !nodes.length) return actions;

const nodeById: Record<string, any> = {};
for (let i = 0; i < nodes.length; i++) nodeById[nodes[i].id] = nodes[i];

const season: string = ctx.extra.season || 'spring_thaw';
const nextSeason: string = ctx.extra.nextSeason || 'unknown';
const kurultaiStatus: string = ctx.extra.kurultaiStatus || 'recess';
const myVote: any = ctx.extra.myKurultaiVote || null;
const activeOaths: string[] = ctx.extra.activeBloodOaths || [];
const pendingOaths: any[] = ctx.extra.pendingOathOffers || [];
const isOathbreaker: boolean = Boolean(ctx.extra.oathbreaker);
const knownClans: any[] = ctx.extra.knownClans || [];
const steppeEcology: any = ctx.extra.steppeEcology || {};
const netPastureDelta: Record<string, any> = steppeEcology.netPastureDelta || {};
const shelterDistance: any = steppeEcology.shelterDistance || {};
const shelterByRegion: Record<string, any> = shelterDistance.byRegion || {};
const remountPower: Record<string, any> = steppeEcology.remountPower || {};

let provisions: number = ctx.resources.provisions || 0;
let silk: number = ctx.resources.silk || 0;

// 1) Tactical Delegation (max 2 calls per tick, near top for fast QuickJS replay!)
let herdOrder = 'rotate_pasture';
let scoutOrder = 'sweep_horizon';
let envoyOrder = 'claim_kurultai';
let raidOrder = 'opportunistic_feint';

if (STYLE === 'iron_horde') {
  raidOrder = await ctx.delegate(
    'raider_captain',
    'Select cavalry raiding and feigned-retreat posture',
    ['raid_tribute', 'feint_ambush', 'hold_camp'],
    { enemies: enemies.length, riders: ctx.resources.riders, season }
  );
  scoutOrder = await ctx.delegate(
    'outrider',
    'Select Outrider scouting priority',
    ['sweep_horizon', 'screen_flanks', 'rest_horses'],
    { nodes: nodes.length, enemies: enemies.length }
  );
} else if (STYLE === 'silk_broker') {
  envoyOrder = await ctx.delegate(
    'khan_envoy',
    'Select Silk Road commerce and Kurultai coalition focus',
    ['trade_and_oath', 'pledge_kurultai', 'stay_aloof'],
    { silk, kurultaiStatus, activeOaths: activeOaths.length }
  );
  herdOrder = await ctx.delegate(
    'herdmaster',
    'Select camp pasture and winter survival posture',
    ['rotate_pasture', 'shelter_winter', 'overgraze_stay'],
    { season, nextSeason, provisions }
  );
} else if (STYLE === 'winter_survivor') {
  herdOrder = await ctx.delegate(
    'herdmaster',
    'Select seasonal herd ecology and dzud refuge strategy',
    ['seek_winter_valley', 'rotate_pasture', 'overgraze_stay'],
    { season, nextSeason, ticksLeft: ctx.extra.ticksUntilSeasonChange, provisions }
  );
  scoutOrder = await ctx.delegate(
    'outrider',
    'Select horizon scouting for sheltered valleys and oases',
    ['sweep_horizon', 'screen_flanks', 'rest_horses'],
    { season, nextSeason, nodes: nodes.length }
  );
} else {
  // balanced
  herdOrder = await ctx.delegate(
    'herdmaster',
    'Balance pasture rotation, grazing, and winter shelter',
    ['rotate_pasture', 'seek_winter_valley', 'overgraze_stay'],
    { season, nextSeason, provisions }
  );
  if (kurultaiStatus === 'open' || pendingOaths.length > 0 || silk >= 20) {
    envoyOrder = await ctx.delegate(
      'khan_envoy',
      'Direct Blood Oaths, Silk trade, and Kurultai voting',
      ['claim_kurultai', 'trade_and_oath', 'stay_aloof'],
      { silk, kurultaiStatus, pendingOaths: pendingOaths.length }
    );
  } else {
    scoutOrder = await ctx.delegate(
      'outrider',
      'Direct Outrider horizon screen and ambush readiness',
      ['sweep_horizon', 'feint_ambush', 'rest_horses'],
      { enemies: enemies.length, nodes: nodes.length }
    );
  }
}

// 2) Kurultai Great Assembly voting (never miss an open assembly!)
if ((kurultaiStatus === 'open' || kurultaiStatus === 'approaching') && !myVote && actions.length < 11) {
  const pledge =
    STYLE === 'silk_broker'
      ? Math.min(18, Math.floor(silk * 0.45))
      : STYLE === 'balanced'
        ? Math.min(12, Math.floor(silk * 0.3))
        : Math.min(8, Math.floor(silk * 0.25));
  actions.push(ctx.act('vote_kurultai', { target: ctx.factionId, amount: Math.max(0, pledge) }));
  silk -= Math.max(0, pledge);
}

// 3) Blood Oath diplomacy (NEVER betray an active Blood Oath ally!)
if (!isOathbreaker && actions.length < 11) {
  if (pendingOaths.length > 0 && STYLE !== 'iron_horde') {
    actions.push(ctx.act('swear_oath', { target: pendingOaths[0].fromFactionId }));
  } else if (activeOaths.length === 0 && ctx.tick >= 1 && ctx.tick % 4 === 1 && STYLE !== 'iron_horde') {
    let partner = '';
    for (let i = 0; i < knownClans.length; i++) {
      const kc = knownClans[i];
      if (!kc.oathbreaker && (kc.clanType === 'oath_riders' || kc.clanType === 'silk_khans' || kc.clanType === 'frost_herders')) {
        partner = kc.id;
        break;
      }
    }
    if (!partner) {
      for (let i = 0; i < knownClans.length; i++) {
        if (!knownClans[i].oathbreaker) {
          partner = knownClans[i].id;
          break;
        }
      }
    }
    if (partner) actions.push(ctx.act('swear_oath', { target: partner }));
  }
}

// 4) Silk Road trading (free of unit-action lock, up to 2 per tick!)
let tradesDone = 0;
for (let i = 0; i < units.length && tradesDone < 2 && actions.length < 10; i++) {
  const u = units[i];
  const cur = nodeById[u.regionId];
  if (!cur) continue;
  let marketNode: any = null;
  if (cur.terrain === 'silk_town' || cur.terrain === 'salt_oasis' || cur.terrain === 'river_ford') {
    marketNode = cur;
  } else {
    for (let k = 0; k < (cur.neighbors || []).length; k++) {
      const nb = nodeById[cur.neighbors[k]];
      if (nb && (nb.terrain === 'silk_town' || nb.terrain === 'salt_oasis' || nb.terrain === 'river_ford')) {
        if (!marketNode || nb.caravanWealth > marketNode.caravanWealth) marketNode = nb;
      }
    }
  }
  if (!marketNode) continue;

  // Buy winter provisions if running low before dzud; gate rider recruitment by remountPower!
  const rp = remountPower[u.id];
  const safeToRecruit = !rp || (rp.horsesToMountedTier === 0 && rp.combatMultiplier >= 1.05);
  if (provisions < 22 && silk >= 10) {
    actions.push(ctx.act('trade_silk', { actorId: u.id, target: marketNode.id, amount: 10, meta: { mode: 'buy_provisions' } }));
    silk -= 10;
    provisions += 16;
    tradesDone++;
  } else if (silk >= 18 && u.riders < 28 && safeToRecruit && u.herd >= u.riders * 1.7 && (STYLE === 'iron_horde' || STYLE === 'balanced' || u.riders < 20)) {
    actions.push(ctx.act('trade_silk', { actorId: u.id, target: marketNode.id, amount: 14, meta: { mode: 'recruit_riders' } }));
    silk -= 14;
    tradesDone++;
  } else if (u.herd >= 24 && marketNode.caravanWealth >= 8 && (STYLE === 'silk_broker' || STYLE === 'balanced' || STYLE === 'winter_survivor')) {
    const sellAmt = STYLE === 'silk_broker' ? 7 : 5;
    actions.push(ctx.act('trade_silk', { actorId: u.id, target: marketNode.id, amount: sellAmt, meta: { mode: 'sell_livestock' } }));
    tradesDone++;
  }
}

// Helper: evaluate region desirability using steppeEcology carrying-capacity & 3-tick dzud staging!
const dzudComing = Boolean(shelterDistance.dzudWithin3Ticks) || season === 'dzud' || (nextSeason === 'dzud' && (ctx.extra.ticksUntilSeasonChange || 6) <= 3);
const droughtComing = season === 'drought' || (nextSeason === 'drought' && (ctx.extra.ticksUntilSeasonChange || 6) <= 2);

const regionScore = (r: any, isCamp: boolean): number => {
  if (!r) return -999;
  const eco = netPastureDelta[r.id];
  const sh = shelterByRegion[r.id];
  let s = r.pasture * 0.72 + r.water * 0.55 - r.overgrazedTicks * 18;
  if (eco) {
    s += eco.regenRateTick * 1.8 + (eco.sustainable ? 16 : -10);
    if (eco.netDelta < -8) s -= 14;
  }
  if (dzudComing) {
    if (r.terrain === 'winter_valley') s += 105;
    if (sh && sh.hopsToWinterValley !== null) s += Math.max(0, 3 - sh.hopsToWinterValley) * 26;
    if (sh) s -= sh.dzudNetCold * 10;
    s -= r.dzudIntensity * 12;
  }
  if (droughtComing) {
    if (r.terrain === 'salt_oasis' || r.terrain === 'river_ford') s += 68;
    s -= r.droughtIntensity * 11;
  }
  if (STYLE === 'silk_broker' && (r.terrain === 'silk_town' || r.terrain === 'salt_oasis')) {
    s += r.caravanWealth * 0.9 + 25;
  }
  if (STYLE === 'iron_horde' && (r.terrain === 'silk_town' || r.terrain === 'river_ford')) {
    s += r.caravanWealth * 0.7 + 16;
  }
  if (r.isKurultaiSite && kurultaiStatus !== 'recess' && !dzudComing) {
    s += isCamp ? 24 : 32;
  }
  return s;
};

const activeScoutSet: Record<string, boolean> = {};
const activeScouts: string[] = ctx.extra.activeScoutRegions || [];
for (let i = 0; i < activeScouts.length; i++) activeScoutSet[activeScouts[i]] = true;

// 5) Per-unit action: Dzud shelter / Outrider scout / Feint ambush / Raid / Migrate / Graze
const claimedMove: Record<string, boolean> = {};

for (let i = 0; i < units.length && actions.length < 12; i++) {
  const u = units[i];
  const cur = nodeById[u.regionId];
  if (!cur) continue;

  // A) Iron Dzud emergency & 3-tick pre-dzud Winter Valley staging via shelterDistance!
  const curShelter = shelterByRegion[cur.id];
  if (dzudComing && cur.terrain !== 'winter_valley' && curShelter?.nextHopTowardValley && curShelter.hopsToWinterValley > 0 && curShelter.hopsToWinterValley <= 3 && !claimedMove[curShelter.nextHopTowardValley] && provisions >= 7) {
    actions.push(ctx.act('migrate_camp', { actorId: u.id, to: curShelter.nextHopTowardValley }));
    provisions -= 4;
    claimedMove[curShelter.nextHopTowardValley] = true;
    continue;
  }
  if (season === 'dzud' && cur.dzudIntensity >= 4) {
    if (!u.sheltered) {
      actions.push(ctx.act('shelter_dzud', { actorId: u.id }));
      continue;
    }
  }

  // Un-shelter once dzud passes so grazing & mobility are full strength
  if (u.sheltered && season !== 'dzud' && cur.dzudIntensity <= 2) {
    actions.push(ctx.act('shelter_dzud', { actorId: u.id, meta: { unshelter: true } }));
    continue;
  }

  // B) Outrider tumen horizon scouting screen!
  if (u.kind === 'tumen' && !activeScoutSet[cur.id] && (scoutOrder === 'sweep_horizon' || ctx.tick % 4 === 0)) {
    let scoutHub = cur.id;
    for (let k = 0; k < (cur.neighbors || []).length; k++) {
      const nb = nodeById[cur.neighbors[k]];
      if (nb && !activeScoutSet[nb.id] && (nb.terrain === 'sacred_peak' || nb.terrain === 'silk_town' || nb.terrain === 'river_ford')) {
        scoutHub = nb.id;
        break;
      }
    }
    actions.push(ctx.act('scout_horizon', { actorId: u.id, target: scoutHub }));
    activeScoutSet[cur.id] = true;
    activeScoutSet[scoutHub] = true;
    continue;
  }

  // C) Check non-allied enemies in same or adjacent region for feint_ambush or raid_tribute!
  let enemyInRange: any = null;
  for (let j = 0; j < enemies.length; j++) {
    const e = enemies[j];
    if (e.bloodOathAlly) continue;
    const same = e.regionId === cur.id;
    const adj = (cur.neighbors || []).includes(e.regionId);
    if (!same && !adj) continue;
    if (!enemyInRange || e.riders < enemyInRange.riders) enemyInRange = e;
  }

  const uRemount = remountPower[u.id];
  const mountedStrong = !uRemount || uRemount.combatMultiplier >= 1.05;

  if (enemyInRange && u.riders >= 6 && mountedStrong) {
    // Never raid blindly into a known enemy feint trap — counter with our own feint_ambush!
    if (enemyInRange.feintReady || enemyInRange.regionId === cur.id || (u.kind === 'tumen' && (STYLE === 'iron_horde' || raidOrder === 'feint_ambush' || enemyInRange.riders >= u.riders * 0.9))) {
      let retreatNb = '';
      for (let k = 0; k < (cur.neighbors || []).length; k++) {
        const nb = nodeById[cur.neighbors[k]];
        if (nb && nb.id !== enemyInRange.regionId) {
          retreatNb = nb.id;
          break;
        }
      }
      actions.push(ctx.act('feint_ambush', { actorId: u.id, target: enemyInRange.id, to: retreatNb || undefined }));
      continue;
    }
    if (STYLE === 'iron_horde' && (uRemount?.effectivePower || u.riders) >= enemyInRange.riders * 0.9) {
      actions.push(ctx.act('raid_tribute', { actorId: u.id, target: enemyInRange.id }));
      continue;
    }
  }

  // D) Silk Caravan Town tribute raid (iron_horde primary income, balanced opportunistic)
  if (u.kind === 'tumen' && u.riders >= 6 && (STYLE === 'iron_horde' || (STYLE === 'balanced' && silk < 16))) {
    let raidSite: any = null;
    const checkList = [cur];
    for (let k = 0; k < (cur.neighbors || []).length; k++) {
      const nb = nodeById[cur.neighbors[k]];
      if (nb) checkList.push(nb);
    }
    for (let k = 0; k < checkList.length; k++) {
      const cand = checkList[k];
      if (cand.caravanWealth >= 24 && (!raidSite || cand.caravanWealth > raidSite.caravanWealth)) {
        raidSite = cand;
      }
    }
    if (raidSite) {
      actions.push(ctx.act('raid_tribute', { actorId: u.id, target: raidSite.id }));
      continue;
    }
  }

  // E) Proactive camp/tumen migration: avoid overgrazing, flee approaching dzud/drought, or chase prime terrain!
  const curScore = regionScore(cur, u.kind === 'camp');
  let bestNb: any = null;
  let bestNbScore = curScore + (cur.pasture < cur.maxPasture * 0.35 ? 6 : 22);
  for (let k = 0; k < (cur.neighbors || []).length; k++) {
    const nb = nodeById[cur.neighbors[k]];
    if (!nb || claimedMove[nb.id]) continue;
    const sc = regionScore(nb, u.kind === 'camp');
    if (sc > bestNbScore) {
      bestNbScore = sc;
      bestNb = nb;
    }
  }

  // Split an extra tumen from a rich strong camp if we have < 3 units
  if (
    u.kind === 'camp' &&
    units.length < 3 &&
    u.riders >= 18 &&
    u.herd >= 44 &&
    bestNb &&
    provisions >= 12 &&
    (STYLE === 'iron_horde' || STYLE === 'balanced')
  ) {
    actions.push(ctx.act('migrate_camp', { actorId: u.id, to: bestNb.id, amount: 8, meta: { splitTumen: true } }));
    provisions -= 5;
    claimedMove[bestNb.id] = true;
    continue;
  }

  const curEco = netPastureDelta[cur.id];
  const pastureUnsustainable = Boolean(curEco && !curEco.sustainable && curEco.ticksToOvergraze !== null && curEco.ticksToOvergraze <= 1.5);
  if (bestNb && provisions >= 7 && (pastureUnsustainable || cur.pasture < cur.maxPasture * 0.36 || cur.water < 24 || dzudComing || droughtComing || bestNbScore > curScore + 30)) {
    actions.push(ctx.act('migrate_camp', { actorId: u.id, to: bestNb.id }));
    provisions -= 4;
    claimedMove[bestNb.id] = true;
    continue;
  }

  // F) Sustainable grazing to build horse herds, provisions & mounted riders!
  if (cur.pasture >= 8 && cur.water >= 6) {
    actions.push(ctx.act('graze_herd', { actorId: u.id }));
    continue;
  }

  // G) Fallback: set defensive feint ambush screen or migrate to any green neighbor
  if (u.kind === 'tumen' && !u.feintReady && u.riders >= 4) {
    actions.push(ctx.act('feint_ambush', { actorId: u.id }));
  } else if (cur.neighbors && cur.neighbors.length > 0 && provisions >= 5) {
    actions.push(ctx.act('migrate_camp', { actorId: u.id, to: cur.neighbors[0] }));
  }
}

return actions;
`.trim()
}

export function baselineCodebase(worldSpec, factionId, style = 'balanced') {
  const normalizedStyle = ['weak_baseline', 'balanced', 'iron_horde', 'silk_broker', 'winter_survivor'].includes(style)
    ? style
    : 'balanced'

  if (normalizedStyle === 'weak_baseline') {
    return {
      doctrine: makeWeakDoctrine(),
      directives: {
        outrider: 'Stay close to camp and rarely scout distant ridges.',
        herdmaster: 'Wait in place or graze casually without migrating.',
        khan_envoy: 'Ignore Kurultai politics and trade seldom.',
        raider_captain: 'Hold camp and avoid raiding.',
      },
      strategy: `# Weak Baseline (${factionId})\nPassive sedentary camp logic used as a calibration floor.\n`,
    }
  }

  const directivesByStyle = {
    balanced: {
      outrider: 'Prioritize sweep_horizon across ridges and feint_ambush near rivals. Avoid rest_horses.',
      herdmaster: 'Prioritize rotate_pasture off depleted grass and seek_winter_valley before dzud. Never overgraze_stay.',
      khan_envoy: 'Always prioritize claim_kurultai and trade_and_oath for Blood Oaths and silk. Avoid stay_aloof.',
      raider_captain: 'Prioritize feint_ambush against stronger foes and raid_tribute on rich caravans.',
    },
    iron_horde: {
      outrider: 'Always prioritize sweep_horizon and screen_flanks to unmask enemy traps. Avoid rest_horses.',
      herdmaster: 'Prioritize rotate_pasture to keep horse remount ratios above 2.0. Avoid overgraze_stay.',
      khan_envoy: 'Prioritize claim_kurultai using martial weight and plundered silk.',
      raider_captain: 'Always prioritize raid_tribute and feint_ambush against caravans and weaker clans. Never hold_camp.',
    },
    silk_broker: {
      outrider: 'Prioritize sweep_horizon around caravan towns and sacred peaks.',
      herdmaster: 'Prioritize rotate_pasture and shelter_winter during dzud. Never overgraze_stay.',
      khan_envoy: 'Always prioritize trade_and_oath and pledge_kurultai to build Blood Oaths and win the Banner. Avoid stay_aloof.',
      raider_captain: 'Prefer feint_ambush defense over raiding merchant towns.',
    },
    winter_survivor: {
      outrider: 'Always prioritize sweep_horizon to forecast dzud and locate winter valleys and salt oases. Avoid rest_horses.',
      herdmaster: 'Always prioritize seek_winter_valley before dzud and rotate_pasture sustainably. Never overgraze_stay.',
      khan_envoy: 'Prioritize claim_kurultai and trade_and_oath for winter provisions and alliances.',
      raider_captain: 'Prioritize feint_ambush to guard winter valleys from desperate raiders.',
    },
  }

  const strategyNotes = {
    balanced: `Balanced steppe doctrine for ${worldSpec.title}: rotates camps off overgrazed grass, shelters in winter valleys before dzud, runs Outrider horizon screens, swears Blood Oaths, trades silk, and contests every Kurultai.`,
    iron_horde: `Iron Horde doctrine for ${worldSpec.title}: splits fast raiding tumens, sweeps horizons to unmask ambushes, extracts Silk Road tribute, executes Parthian feigned retreats, and outfits armored cavalry with plundered silk.`,
    silk_broker: `Silk Broker doctrine for ${worldSpec.title}: camps near Silk Caravan Towns and Salt Oases, builds high merchant goodwill, seals Blood Oaths for mutual honor, and pledges generous hospitality gifts to win Kurultai assemblies.`,
    winter_survivor: `Winter Survivor doctrine for ${worldSpec.title}: uses Outrider weather forecasts to reach Winter Valleys and Salt Oases early, protects massive healthy horse herds through dzuds and droughts, and converts late-game vitality into Kurultai dominance.`,
  }

  return {
    doctrine: makeStrongDoctrine(normalizedStyle),
    directives: directivesByStyle[normalizedStyle],
    strategy: `# ${normalizedStyle} Doctrine (${factionId} — ${worldSpec.id})\n${strategyNotes[normalizedStyle]}\n`,
  }
}
