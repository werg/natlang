// Engine Family #7: Ecological Dominion
// Multi-Species Evolutionary Biomes, Migration, Symbiosis, Pheromones & Apex Competition.
// Implements the Unified 120-World Competitive Multi-Agent Self-Play Arena Contract.
import { hashString, makeRng } from '../core/contract.mjs'

export const FAMILY_ID = 'ecological-dominion'

export const FAMILY_META = {
  id: FAMILY_ID,
  title: 'Ecological Dominion',
  genre: 'Evolutionary Biome Strategy & Food-Web Competition',
  description:
    'Competing species swarms forage, migrate across 16-24 interconnected habitats, weather seasonal climate shifts, evolve adaptive traits, lay pheromone trails, forge symbiosis pacts, and clash in food-web predation under strict fog-of-war.',
  mechanics: [
    '16-24 interconnected habitats across 7 biomes (coral_reef, canopy, tundra, volcanic_vent, savanna, marsh, cavern)',
    'logistic biomass regeneration, overgrazing collapse, and ash-bloom recovery',
    'seasonal climate shifts (temperate, bloom, drought, frost, wildfire)',
    'pheromone chemical trails (food, danger, rally, territory) & 2-hop scent gradients',
    'food-web predation, ambush hunting, burrowing shelter, and venom attrition',
    'mutualistic symbiosis pacts with shared regeneration and betrayal consequences',
    'evolutionary trait mutations (armor, speed, venom, camouflage, hive_sense)',
    'strict fog-of-war limited to occupied + adjacent habitats plus chemical signals',
  ],
  roles: ['forager', 'hunter', 'brood_queen'],
}

// ---------------------------------------------------------------------------
// Biomes, Species Archetypes, Seasons, Traits, Pheromones
// ---------------------------------------------------------------------------

export const BIOMES = {
  coral_reef: {
    label: 'Coral Reef',
    baseMaxBiomass: 130,
    baseRegen: 11,
    mutagen: 1,
    moveCost: 1.0,
    shelter: 0.12,
    ambush: 0.15,
    droughtDrain: 5,
    frostHazard: 1,
    fireHazard: 0,
    baseHazard: 0,
  },
  canopy: {
    label: 'Canopy',
    baseMaxBiomass: 120,
    baseRegen: 10,
    mutagen: 1,
    moveCost: 1.0,
    shelter: 0.15,
    ambush: 0.22,
    droughtDrain: 3,
    frostHazard: 2,
    fireHazard: 7,
    baseHazard: 0,
  },
  tundra: {
    label: 'Tundra',
    baseMaxBiomass: 78,
    baseRegen: 5,
    mutagen: 1,
    moveCost: 1.25,
    shelter: 0.05,
    ambush: 0.05,
    droughtDrain: 1,
    frostHazard: 6,
    fireHazard: 0,
    baseHazard: 1,
  },
  volcanic_vent: {
    label: 'Volcanic Vent',
    baseMaxBiomass: 112,
    baseRegen: 9,
    mutagen: 3,
    moveCost: 1.15,
    shelter: 0.1,
    ambush: 0.08,
    droughtDrain: 0,
    frostHazard: 0,
    fireHazard: 1,
    baseHazard: 3,
  },
  savanna: {
    label: 'Savanna',
    baseMaxBiomass: 108,
    baseRegen: 8,
    mutagen: 1,
    moveCost: 0.85,
    shelter: 0.0,
    ambush: 0.05,
    droughtDrain: 4,
    frostHazard: 3,
    fireHazard: 6,
    baseHazard: 0,
  },
  marsh: {
    label: 'Marsh',
    baseMaxBiomass: 114,
    baseRegen: 9,
    mutagen: 2,
    moveCost: 1.35,
    shelter: 0.14,
    ambush: 0.25,
    droughtDrain: 2,
    frostHazard: 2,
    fireHazard: 0,
    baseHazard: 0,
  },
  cavern: {
    label: 'Cavern',
    baseMaxBiomass: 88,
    baseRegen: 6,
    mutagen: 2,
    moveCost: 1.1,
    shelter: 0.28,
    ambush: 0.2,
    droughtDrain: 0,
    frostHazard: 0,
    fireHazard: 0,
    baseHazard: 0,
  },
}

export const SPECIES_ARCHETYPES = {
  hive_swarm: {
    personality: 'Hive Swarm',
    startingTraits: { armor: 0, speed: 0, venom: 0, camouflage: 0, hive_sense: 1 },
    spawnCostMult: 0.85,
    forageMult: 1.05,
    huntMult: 0.95,
    migrateCostMult: 1.0,
    pheromoneBonus: 1,
    symbiosisBonus: 1.0,
  },
  apex_pack: {
    personality: 'Apex Pack',
    startingTraits: { armor: 0, speed: 1, venom: 0, camouflage: 0, hive_sense: 0 },
    spawnCostMult: 1.0,
    forageMult: 0.92,
    huntMult: 1.28,
    migrateCostMult: 0.95,
    pheromoneBonus: 0,
    symbiosisBonus: 0.85,
  },
  symbiotic_grazer: {
    personality: 'Symbiotic Grazer',
    startingTraits: { armor: 1, speed: 0, venom: 0, camouflage: 0, hive_sense: 0 },
    spawnCostMult: 0.95,
    forageMult: 1.22,
    huntMult: 0.82,
    migrateCostMult: 1.0,
    pheromoneBonus: 0,
    symbiosisBonus: 1.35,
  },
  venomous_ambushers: {
    personality: 'Venomous Ambushers',
    startingTraits: { armor: 0, speed: 0, venom: 1, camouflage: 1, hive_sense: 0 },
    spawnCostMult: 1.0,
    forageMult: 0.95,
    huntMult: 1.18,
    migrateCostMult: 1.0,
    pheromoneBonus: 0,
    symbiosisBonus: 0.9,
  },
  migratory_flock: {
    personality: 'Migratory Flock',
    startingTraits: { armor: 0, speed: 1, venom: 0, camouflage: 0, hive_sense: 1 },
    spawnCostMult: 0.95,
    forageMult: 1.05,
    huntMult: 0.95,
    migrateCostMult: 0.6,
    pheromoneBonus: 0,
    symbiosisBonus: 1.1,
  },
}

export const TRAIT_NAMES = ['armor', 'speed', 'venom', 'camouflage', 'hive_sense']
export const PHEROMONE_KINDS = ['food', 'danger', 'rally', 'territory']
export const MAX_TRAIT_LEVEL = 3
export const MAX_BIOMASS_STORE = 2000
export const MAX_GENES_STORE = 500
export const BASE_BROOD_POP_CAP = 60

const TRAIT_COSTS = [
  { genes: 10, biomass: 10 }, // 0 -> 1
  { genes: 20, biomass: 18 }, // 1 -> 2
  { genes: 32, biomass: 28 }, // 2 -> 3
]

const SEASON_MULTIPLIERS = {
  temperate: { regen: 1.0, spawnDiscount: 1.0, forageMult: 1.0 },
  bloom: { regen: 1.65, spawnDiscount: 0.8, forageMult: 1.18 },
  drought: { regen: 0.45, spawnDiscount: 1.15, forageMult: 0.88 },
  frost: { regen: 0.42, spawnDiscount: 1.15, forageMult: 0.85 },
  wildfire: { regen: 0.55, spawnDiscount: 1.1, forageMult: 0.9 },
}

const HABITAT_PREFIXES = {
  coral_reef: ['Sunlit', 'Azure', 'Tidal', 'Gilded', 'Sunken', 'Spire', 'Pearl', 'Atoll'],
  canopy: ['Emerald', 'High', 'Mist', 'Verdant', 'Bough', 'Amber', 'Moss', 'Crown'],
  tundra: ['Frostfang', 'Glacial', 'Rime', 'White', 'Boreal', 'Shiver', 'Sleet', 'Drift'],
  volcanic_vent: ['Obsidian', 'Sulfur', 'Cinder', 'Thermal', 'Magma', 'Basalt', 'Plume', 'Caldera'],
  savanna: ['Golden', 'Wind', 'Red', 'Sun', 'Acacia', 'Steppe', 'Dust', 'Plains'],
  marsh: ['Gloom', 'Mire', 'Reed', 'Peat', 'Silt', 'Fog', 'Brine', 'Fen'],
  cavern: ['Hollow', 'Echo', 'Deep', 'Crystal', 'Grotto', 'Basin', 'Shade', 'Vault'],
}

// ---------------------------------------------------------------------------
// 12 Richly Authored Worlds (10 train, 1 sanity, 1 holdout)
// ---------------------------------------------------------------------------

export const WORLDS = [
  {
    id: 'eco-01-coral-atoll',
    split: 'train',
    title: 'Sunken Coral Archipelago',
    story:
      'A ring of sunlit coral reefs and tidal marshes encircles submerged volcanic vents. Lush seasonal blooms fuel rapid reef colonies before scorching droughts force fierce competition for deep thermal pools.',
    objective: 'Dominate reef biomass and capture nutrient-rich volcanic vents through balanced foraging, nests, and symbiosis.',
    maxTicks: 24,
    habitatCount: 18,
    topology: 'ring_core',
    fertility: 1.08,
    biomeMix: ['coral_reef', 'coral_reef', 'coral_reef', 'marsh', 'marsh', 'volcanic_vent', 'cavern'],
    climateCycle: ['bloom', 'temperate', 'drought', 'bloom'],
    seasonLength: 6,
    objectiveBiome: 'coral_reef',
    factions: [
      { id: 'reef_colony', name: 'Atoll Hive', speciesType: 'hive_swarm', personality: 'Hive Swarm', style: 'swarm_expand' },
      { id: 'kelp_grazers', name: 'Tidal Grazers', speciesType: 'symbiotic_grazer', personality: 'Symbiotic Grazer', style: 'balanced' },
      { id: 'abyss_stalkers', name: 'Reef Vipers', speciesType: 'venomous_ambushers', personality: 'Venomous Ambushers', style: 'apex_predator' },
    ],
  },
  {
    id: 'eco-02-emerald-canopy',
    split: 'train',
    title: 'Crown of the Emerald Canopy',
    story:
      'Towering rainforest canopies interconnect with mossy marshes and root caverns. Dry-season wildfires periodically sweep the upper boughs, rewarding species that burrow, retreat into refuges, and recolonize fertile ash.',
    objective: 'Control the upper canopy blooms while surviving dry-season firestorms and out-maneuvering predators.',
    maxTicks: 26,
    habitatCount: 20,
    topology: 'grid_web',
    fertility: 1.05,
    biomeMix: ['canopy', 'canopy', 'canopy', 'marsh', 'marsh', 'cavern', 'savanna'],
    climateCycle: ['temperate', 'bloom', 'wildfire', 'temperate'],
    seasonLength: 6,
    objectiveBiome: 'canopy',
    factions: [
      { id: 'bough_swarm', name: 'Canopy Mandibles', speciesType: 'hive_swarm', personality: 'Hive Swarm', style: 'swarm_expand' },
      { id: 'jaguar_pack', name: 'Bough Stalkers', speciesType: 'apex_pack', personality: 'Apex Pack', style: 'apex_predator' },
      { id: 'dart_vipers', name: 'Emerald Fang', speciesType: 'venomous_ambushers', personality: 'Venomous Ambushers', style: 'balanced' },
      { id: 'glider_flock', name: 'Sunwing Flock', speciesType: 'migratory_flock', personality: 'Migratory Flock', style: 'adaptive_migrator' },
    ],
  },
  {
    id: 'eco-03-frostfang-tundra',
    split: 'train',
    title: 'Frostfang Permafrost Basin',
    story:
      'Biting permafrost sweeps a stark tundra expanse punctuated by glowing volcanic vents and frost-sheltered caverns. Only species that evolve thick armor, burrow against blizzards, or seize thermal vents endure.',
    objective: 'Survive relentless frost waves by securing volcanic vents and evolving armor and hibernation habits.',
    maxTicks: 24,
    habitatCount: 16,
    topology: 'hub_spokes',
    fertility: 0.92,
    biomeMix: ['tundra', 'tundra', 'tundra', 'volcanic_vent', 'cavern', 'cavern', 'savanna'],
    climateCycle: ['frost', 'temperate', 'frost', 'bloom'],
    seasonLength: 6,
    objectiveBiome: 'volcanic_vent',
    factions: [
      { id: 'frost_pack', name: 'Whitefang Pack', speciesType: 'apex_pack', personality: 'Apex Pack', style: 'apex_predator' },
      { id: 'tusk_herd', name: 'Mammoth Grazers', speciesType: 'symbiotic_grazer', personality: 'Symbiotic Grazer', style: 'balanced' },
      { id: 'aurora_flock', name: 'Boreal Flock', speciesType: 'migratory_flock', personality: 'Migratory Flock', style: 'adaptive_migrator' },
    ],
  },
  {
    id: 'eco-04-abyssal-caldera',
    split: 'train',
    title: 'Obsidian Vent Caldera',
    story:
      'A ring of searing volcanic chimneys and mutagen-soaked caverns accelerates evolutionary adaptation. Thermal radiation scorches unarmored broods, turning the caldera into a rapid genetic arms race.',
    objective: 'Harvest dense volcanic mutagens to unlock top-tier traits and dominate the caldera rim.',
    maxTicks: 26,
    habitatCount: 18,
    topology: 'ring_core',
    fertility: 1.0,
    biomeMix: ['volcanic_vent', 'volcanic_vent', 'volcanic_vent', 'cavern', 'cavern', 'marsh', 'tundra'],
    climateCycle: ['temperate', 'drought', 'bloom', 'frost'],
    seasonLength: 6,
    objectiveBiome: 'volcanic_vent',
    factions: [
      { id: 'slag_hive', name: 'Basalt Chitin', speciesType: 'hive_swarm', personality: 'Hive Swarm', style: 'swarm_expand' },
      { id: 'cinder_pack', name: 'Caldera Hounds', speciesType: 'apex_pack', personality: 'Apex Pack', style: 'apex_predator' },
      { id: 'sulfur_vipers', name: 'Fume Serpents', speciesType: 'venomous_ambushers', personality: 'Venomous Ambushers', style: 'balanced' },
      { id: 'ash_grazers', name: 'Tube-Worm Colony', speciesType: 'symbiotic_grazer', personality: 'Symbiotic Grazer', style: 'adaptive_migrator' },
    ],
  },
  {
    id: 'eco-05-golden-savanna',
    split: 'train',
    title: 'Great Savanna Migration',
    story:
      'Sun-drenched savanna corridors link seasonal watering marshes. When drought and wildfire sweep the grass seas, herds and flocks stampede toward wet refuges with apex packs hunting at their flanks.',
    objective: 'Master seasonal migration across open savanna corridors while balancing foraging and predation.',
    maxTicks: 28,
    habitatCount: 22,
    topology: 'twin_valleys',
    fertility: 1.04,
    biomeMix: ['savanna', 'savanna', 'savanna', 'savanna', 'marsh', 'marsh', 'canopy', 'cavern'],
    climateCycle: ['bloom', 'drought', 'wildfire', 'bloom'],
    seasonLength: 7,
    objectiveBiome: 'savanna',
    factions: [
      { id: 'mane_pack', name: 'Solar Pride', speciesType: 'apex_pack', personality: 'Apex Pack', style: 'apex_predator' },
      { id: 'veldt_herd', name: 'Steppe Grazers', speciesType: 'symbiotic_grazer', personality: 'Symbiotic Grazer', style: 'balanced' },
      { id: 'locust_swarm', name: 'Dust-Cloud Hive', speciesType: 'hive_swarm', personality: 'Hive Swarm', style: 'swarm_expand' },
      { id: 'swift_flock', name: 'Horizon Flock', speciesType: 'migratory_flock', personality: 'Migratory Flock', style: 'adaptive_migrator' },
    ],
  },
  {
    id: 'eco-06-mire-labyrinth',
    split: 'train',
    title: 'Whispering Mire Labyrinth',
    story:
      'Fog-choked marshes and sunken fungal caverns preserve chemical pheromone trails for ticks on end. Stealth, camouflage, and toxic counter-stings rule this treacherous wetland maze.',
    objective: 'Exploit persistent pheromones, ambush marshes, and venom traits to control the wetland labyrinth.',
    maxTicks: 26,
    habitatCount: 20,
    topology: 'grid_web',
    fertility: 1.06,
    biomeMix: ['marsh', 'marsh', 'marsh', 'cavern', 'cavern', 'canopy', 'coral_reef'],
    climateCycle: ['temperate', 'bloom', 'drought', 'temperate'],
    seasonLength: 6,
    objectiveBiome: 'marsh',
    factions: [
      { id: 'bog_vipers', name: 'Mire Fang', speciesType: 'venomous_ambushers', personality: 'Venomous Ambushers', style: 'apex_predator' },
      { id: 'mycelium_hive', name: 'Spore Swarm', speciesType: 'hive_swarm', personality: 'Hive Swarm', style: 'swarm_expand' },
      { id: 'reed_grazers', name: 'Fen Walkers', speciesType: 'symbiotic_grazer', personality: 'Symbiotic Grazer', style: 'balanced' },
      { id: 'heron_flock', name: 'Mistwing Flock', speciesType: 'migratory_flock', personality: 'Migratory Flock', style: 'adaptive_migrator' },
    ],
  },
  {
    id: 'eco-07-cinder-rift',
    split: 'train',
    title: 'Wildfire Cinder Rift',
    story:
      'Two flammable savanna-canopy basins straddle a scorching volcanic fissure and cool subterranean caverns. Recurring firestorms purge exposed nests and fertilize the soil for explosive ash blooms.',
    objective: 'Time burrows and cave retreats around twin wildfire cycles, then surge into ash-fertilized territory.',
    maxTicks: 26,
    habitatCount: 20,
    topology: 'twin_valleys',
    fertility: 1.02,
    biomeMix: ['savanna', 'savanna', 'canopy', 'canopy', 'volcanic_vent', 'cavern', 'marsh'],
    climateCycle: ['temperate', 'wildfire', 'bloom', 'wildfire'],
    seasonLength: 6,
    objectiveBiome: 'canopy',
    factions: [
      { id: 'ember_hive', name: 'Ash-Ant Colony', speciesType: 'hive_swarm', personality: 'Hive Swarm', style: 'swarm_expand' },
      { id: 'pyre_pack', name: 'Cinder Stalkers', speciesType: 'apex_pack', personality: 'Apex Pack', style: 'apex_predator' },
      { id: 'phoenix_flock', name: 'Thermal Flock', speciesType: 'migratory_flock', personality: 'Migratory Flock', style: 'adaptive_migrator' },
      { id: 'bark_vipers', name: 'Char-Scale Vipers', speciesType: 'venomous_ambushers', personality: 'Venomous Ambushers', style: 'balanced' },
    ],
  },
  {
    id: 'eco-08-symbiotic-estuary',
    split: 'train',
    title: 'Tidal Symbiosis Estuary',
    story:
      'Warm river deltas spill into vibrant coral lagoons and sheltered marshes. Mutualistic species thrive when forging symbiosis pacts, while opportunistic predators weigh cooperation against betrayal.',
    objective: 'Build thriving multi-habitat colonies powered by symbiosis pacts and sustainable reef stewardship.',
    maxTicks: 25,
    habitatCount: 18,
    topology: 'hub_spokes',
    fertility: 1.12,
    biomeMix: ['coral_reef', 'coral_reef', 'marsh', 'marsh', 'canopy', 'cavern'],
    climateCycle: ['bloom', 'temperate', 'bloom', 'drought'],
    seasonLength: 6,
    objectiveBiome: 'coral_reef',
    factions: [
      { id: 'coral_gardeners', name: 'Polyp Grazers', speciesType: 'symbiotic_grazer', personality: 'Symbiotic Grazer', style: 'balanced' },
      { id: 'delta_flock', name: 'Estuary Flock', speciesType: 'migratory_flock', personality: 'Migratory Flock', style: 'adaptive_migrator' },
      { id: 'mangrove_hive', name: 'Tide-Weaver Hive', speciesType: 'hive_swarm', personality: 'Hive Swarm', style: 'swarm_expand' },
      { id: 'brine_pack', name: 'Delta Rippers', speciesType: 'apex_pack', personality: 'Apex Pack', style: 'apex_predator' },
    ],
  },
  {
    id: 'eco-09-cavern-nexus',
    split: 'train',
    title: 'Hollow Earth Cavern Nexus',
    story:
      'Violent surface weather alternates between freeze, drought, and firestorm, driving rival species deep into a tight nexus of glowing caverns and thermal chimneys where every tunnel is contested.',
    objective: 'Seize subterranean choke points and mineral-rich caverns while defending nests from ambushers.',
    maxTicks: 24,
    habitatCount: 16,
    topology: 'hub_spokes',
    fertility: 0.96,
    biomeMix: ['cavern', 'cavern', 'cavern', 'volcanic_vent', 'volcanic_vent', 'marsh', 'tundra'],
    climateCycle: ['frost', 'wildfire', 'drought', 'temperate'],
    seasonLength: 6,
    objectiveBiome: 'cavern',
    factions: [
      { id: 'echo_hive', name: 'Grotto Swarm', speciesType: 'hive_swarm', personality: 'Hive Swarm', style: 'swarm_expand' },
      { id: 'blind_vipers', name: 'Deepfang Ambushers', speciesType: 'venomous_ambushers', personality: 'Venomous Ambushers', style: 'apex_predator' },
      { id: 'lichen_grazers', name: 'Crystal Grazers', speciesType: 'symbiotic_grazer', personality: 'Symbiotic Grazer', style: 'balanced' },
    ],
  },
  {
    id: 'eco-10-pangaea-crucible',
    split: 'train',
    title: 'Pangaea Five-Species Crucible',
    story:
      'A vast 24-habitat supercontinent spans every biome from coral shores to volcanic peaks and tundra ridges. All five evolutionary archetypes clash across a full six-season planetary cycle.',
    objective: 'Achieve continental ecological dominion across all seven biomes and five rival species.',
    maxTicks: 30,
    habitatCount: 24,
    topology: 'grid_web',
    fertility: 1.04,
    biomeMix: ['coral_reef', 'canopy', 'tundra', 'volcanic_vent', 'savanna', 'marsh', 'cavern'],
    climateCycle: ['temperate', 'bloom', 'drought', 'wildfire', 'frost', 'bloom'],
    seasonLength: 5,
    objectiveBiome: 'savanna',
    factions: [
      { id: 'chitin_hive', name: 'Pangaea Hive', speciesType: 'hive_swarm', personality: 'Hive Swarm', style: 'swarm_expand' },
      { id: 'crimson_pack', name: 'Apex Crimson Pack', speciesType: 'apex_pack', personality: 'Apex Pack', style: 'apex_predator' },
      { id: 'verdant_herd', name: 'Symbiotic Herd', speciesType: 'symbiotic_grazer', personality: 'Symbiotic Grazer', style: 'balanced' },
      { id: 'shade_vipers', name: 'Venom Shade', speciesType: 'venomous_ambushers', personality: 'Venomous Ambushers', style: 'apex_predator' },
      { id: 'sky_flock', name: 'Nomad Wind Flock', speciesType: 'migratory_flock', personality: 'Migratory Flock', style: 'adaptive_migrator' },
    ],
  },
  {
    id: 'eco-11-sanity-tidepool',
    split: 'sanity',
    title: 'Twin-Basin Tidepool Sanity Trial',
    story:
      'A clean, symmetric 16-habitat archipelago of reefs, marshes, and sheltered caverns designed for crisp calibration of foraging, nesting, migration, and trait evolution.',
    objective: 'Expand biomass, control symmetric basins, and out-evolve rivals in a balanced calibration world.',
    maxTicks: 20,
    habitatCount: 16,
    topology: 'ring_core',
    fertility: 1.05,
    biomeMix: ['coral_reef', 'marsh', 'cavern', 'savanna'],
    climateCycle: ['temperate', 'bloom', 'drought', 'temperate'],
    seasonLength: 5,
    objectiveBiome: 'coral_reef',
    factions: [
      { id: 'alpha_hive', name: 'Alpha Swarm', speciesType: 'hive_swarm', personality: 'Hive Swarm', style: 'balanced' },
      { id: 'beta_pack', name: 'Beta Pack', speciesType: 'apex_pack', personality: 'Apex Pack', style: 'apex_predator' },
      { id: 'gamma_grazer', name: 'Gamma Grazers', speciesType: 'symbiotic_grazer', personality: 'Symbiotic Grazer', style: 'swarm_expand' },
    ],
  },
  {
    id: 'eco-12-holdout-shattered-biosphere',
    split: 'holdout',
    title: 'Shattered Biosphere Holdout',
    story:
      'An unseen, asymmetric 24-habitat archipelago fractured by extreme climate whiplash—drought into deep frost, sudden bloom, and roaring wildfire. Only truly adaptive multi-agent doctrines prevail.',
    objective: 'Generalize evolutionary adaptation, migration timing, symbiosis, and predation under extreme climate volatility.',
    maxTicks: 30,
    habitatCount: 24,
    topology: 'twin_valleys',
    fertility: 0.98,
    biomeMix: ['coral_reef', 'canopy', 'tundra', 'volcanic_vent', 'savanna', 'marsh', 'cavern'],
    climateCycle: ['drought', 'frost', 'bloom', 'wildfire', 'temperate', 'frost'],
    seasonLength: 5,
    objectiveBiome: 'volcanic_vent',
    factions: [
      { id: 'rift_hive', name: 'Shattered Hive', speciesType: 'hive_swarm', personality: 'Hive Swarm', style: 'swarm_expand' },
      { id: 'fang_pack', name: 'Obsidian Pack', speciesType: 'apex_pack', personality: 'Apex Pack', style: 'apex_predator' },
      { id: 'bloom_grazers', name: 'Sanctuary Grazers', speciesType: 'symbiotic_grazer', personality: 'Symbiotic Grazer', style: 'balanced' },
      { id: 'dusk_vipers', name: 'Rift Ambushers', speciesType: 'venomous_ambushers', personality: 'Venomous Ambushers', style: 'balanced' },
      { id: 'gale_flock', name: 'Tempest Flock', speciesType: 'migratory_flock', personality: 'Migratory Flock', style: 'adaptive_migrator' },
    ],
  },
]

// ---------------------------------------------------------------------------
// Helper utilities
// ---------------------------------------------------------------------------

const ECO_WORLD_EVENTS = [
  {
    kind: 'apex_migration_wave',
    title: 'Apex Migration Wave',
    description: 'Seasonal predator currents surge: migration costs drop 35%, hunt lethality rises +20%, and prey harvests yield +30% extra genes!',
    duration: 3,
  },
  {
    kind: 'symbiotic_mycelial_bloom',
    title: 'Symbiotic Mycelial Bloom',
    description: 'Luminous fungal networks boost habitat biomass regeneration (+35%) and double active symbiosis dividends (+4 biomass, +2 genes/tick)!',
    duration: 3,
  },
  {
    kind: 'sudden_ash_winter',
    title: 'Sudden Ash-Winter',
    description: 'Volcanic ash-clouds trigger a sudden freeze (+3 hazard on exposed surface biomes, -25% regen) followed by fertile ash-bloom recovery!',
    duration: 3,
  },
]

function ecoMoraleTier(morale) {
  if (morale >= 80) return 'inspired'
  if (morale >= 55) return 'steady'
  if (morale >= 40) return 'shaken'
  return 'fractured'
}

function ecoMoraleEffectiveness(morale) {
  if (morale >= 80) return 1.12
  if (morale < 40) return 0.86
  return 1.0
}

function pickEcoSecretAgenda(speciesType, rng, idx = 0) {
  const pools = {
    hive_swarm: [
      { id: 'biome_colonizer', title: 'Swarm Dominion', description: 'Control 4+ habitats or reach 4+ total nest levels.', target: 4, bonusPoints: 30 },
      { id: 'evolutionary_pioneer', title: 'Genetic Singularity', description: 'Evolve 4+ total adaptive trait levels.', target: 4, bonusPoints: 32 },
    ],
    apex_pack: [
      { id: 'apex_dominance', title: 'Apex Food-Web', description: 'Win 2+ hunts or harvest 14+ prey population.', target: 14, bonusPoints: 32 },
      { id: 'evolutionary_pioneer', title: 'Apex Mutation', description: 'Evolve 4+ total adaptive trait levels.', target: 4, bonusPoints: 30 },
    ],
    symbiotic_grazer: [
      { id: 'symbiotic_steward', title: 'Biosphere Steward', description: 'Log 4+ symbiosis ticks or 8+ sustainable forages.', target: 8, bonusPoints: 30 },
      { id: 'biome_colonizer', title: 'Sanctuary Chain', description: 'Control 4+ habitats or reach 4+ total nest levels.', target: 4, bonusPoints: 30 },
    ],
    venomous_ambushers: [
      { id: 'apex_dominance', title: 'Venomous Ambush', description: 'Win 2+ hunts or harvest 14+ prey population.', target: 14, bonusPoints: 32 },
      { id: 'evolutionary_pioneer', title: 'Toxin Lineage', description: 'Evolve 4+ total adaptive trait levels.', target: 4, bonusPoints: 30 },
    ],
    migratory_flock: [
      { id: 'nomad_survivor', title: 'Great Migration', description: 'Complete 4+ seasonal migrations across habitats.', target: 4, bonusPoints: 30 },
      { id: 'symbiotic_steward', title: 'Sky Mutualism', description: 'Log 4+ symbiosis ticks or 8+ sustainable forages.', target: 8, bonusPoints: 30 },
    ],
  }
  const pool = pools[speciesType] || pools.hive_swarm
  const chosen = pool[(Math.floor(rng() * pool.length) + idx) % pool.length]
  return { ...chosen, progress: 0, completed: false, completedTick: null }
}

function evaluateEcoAgendaProgress(state, f) {
  const ag = f.secretAgenda
  if (!ag) return
  if (ag.id === 'biome_colonizer') {
    let terr = 0
    let nests = 0
    for (const h of state.habitats) {
      if (h.controller === f.id) terr++
      if (h.nest?.owner === f.id) nests += h.nest.level
    }
    ag.progress = Math.max(terr, nests)
  } else if (ag.id === 'evolutionary_pioneer') {
    ag.progress = TRAIT_NAMES.reduce((s, t) => s + (f.traits[t] || 0), 0)
  } else if (ag.id === 'apex_dominance') {
    ag.progress = f.stats.huntsWon >= 2 ? ag.target : f.stats.preyHarvested
  } else if (ag.id === 'symbiotic_steward') {
    ag.progress = f.stats.symbiosisTicks >= 4 ? ag.target : f.stats.sustainableForages
  } else if (ag.id === 'nomad_survivor') {
    ag.progress = f.stats.migrations
  }
}

function clamp(v, lo, hi) {
  if (!Number.isFinite(v)) return lo
  return Math.max(lo, Math.min(hi, v))
}

function round1(v) {
  return Math.round(v * 10) / 10
}

function pairKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`
}

function addEdge(habitats, i, j) {
  if (i === j || i < 0 || j < 0 || i >= habitats.length || j >= habitats.length) return
  const a = habitats[i]
  const b = habitats[j]
  if (!a.neighbors.includes(b.id)) a.neighbors.push(b.id)
  if (!b.neighbors.includes(a.id)) b.neighbors.push(a.id)
}

function ensureConnected(habitats, rng) {
  const byId = new Map(habitats.map((h, idx) => [h.id, idx]))
  const visited = new Set([0])
  const queue = [0]
  while (queue.length) {
    const cur = queue.shift()
    for (const nid of habitats[cur].neighbors) {
      const idx = byId.get(nid)
      if (idx !== undefined && !visited.has(idx)) {
        visited.add(idx)
        queue.push(idx)
      }
    }
  }
  if (visited.size === habitats.length) return
  for (let i = 0; i < habitats.length; i++) {
    if (!visited.has(i)) {
      const visArr = [...visited]
      const target = visArr[Math.floor(rng() * visArr.length)]
      addEdge(habitats, i, target)
      visited.add(i)
    }
  }
}

function buildHabitatGraph(worldSpec, rng) {
  const n = clamp(Math.round(worldSpec.habitatCount || 18), 16, 24)
  const mix = worldSpec.biomeMix && worldSpec.biomeMix.length ? worldSpec.biomeMix : Object.keys(BIOMES)
  const fertility = worldSpec.fertility || 1.0
  const habitats = []

  for (let i = 0; i < n; i++) {
    const biome = mix[(i + Math.floor(rng() * 2)) % mix.length]
    const spec = BIOMES[biome] || BIOMES.savanna
    const prefixes = HABITAT_PREFIXES[biome] || ['Wild']
    const prefix = prefixes[i % prefixes.length]
    const id = `h${String(i + 1).padStart(2, '0')}`
    const maxBiomass = Math.round(spec.baseMaxBiomass * fertility * (0.9 + rng() * 0.2))
    const startBiomass = Math.round(maxBiomass * (0.62 + rng() * 0.24))
    habitats.push({
      id,
      name: `${prefix} ${spec.label} ${i + 1}`,
      biome,
      neighbors: [],
      biomass: clamp(startBiomass, 10, maxBiomass),
      maxBiomass,
      regenRate: round1(spec.baseRegen * fertility),
      mutagen: spec.mutagen,
      ashBoostTicks: 0,
      hazard: spec.baseHazard,
      nest: null, // { owner, level }
      controller: null,
      pheromones: {}, // { [factionId]: { kind, strength, tick } }
    })
  }

  const topo = worldSpec.topology || 'ring_core'
  if (topo === 'ring_core') {
    const coreCount = Math.max(4, Math.floor(n / 3))
    const outerCount = n - coreCount
    for (let i = 0; i < outerCount; i++) {
      addEdge(habitats, i, (i + 1) % outerCount)
      const coreIdx = outerCount + (i % coreCount)
      addEdge(habitats, i, coreIdx)
    }
    for (let c = 0; c < coreCount; c++) {
      addEdge(habitats, outerCount + c, outerCount + ((c + 1) % coreCount))
    }
    // Cross-chords for tactical routes
    for (let k = 0; k < Math.floor(n / 4); k++) {
      const a = Math.floor(rng() * outerCount)
      const b = (a + 2 + Math.floor(rng() * 3)) % outerCount
      addEdge(habitats, a, b)
    }
  } else if (topo === 'grid_web') {
    const cols = n >= 20 ? 5 : 4
    const rows = Math.ceil(n / cols)
    for (let i = 0; i < n; i++) {
      const r = Math.floor(i / cols)
      const c = i % cols
      if (c + 1 < cols && i + 1 < n) addEdge(habitats, i, i + 1)
      if (r + 1 < rows && i + cols < n) addEdge(habitats, i, i + cols)
      if (c + 1 < cols && r + 1 < rows && i + cols + 1 < n && rng() < 0.35) {
        addEdge(habitats, i, i + cols + 1)
      }
    }
  } else if (topo === 'hub_spokes') {
    const hubs = 4
    for (let h = 0; h < hubs; h++) {
      addEdge(habitats, h, (h + 1) % hubs)
      if (h + 2 < hubs) addEdge(habitats, h, h + 2)
    }
    for (let i = hubs; i < n; i++) {
      const primaryHub = i % hubs
      addEdge(habitats, i, primaryHub)
      if (i > hubs) addEdge(habitats, i, i - 1)
      if (rng() < 0.4) addEdge(habitats, i, (primaryHub + 1) % hubs)
    }
    addEdge(habitats, hubs, n - 1)
  } else {
    // twin_valleys
    const half = Math.floor(n / 2)
    for (let i = 0; i < half; i++) {
      addEdge(habitats, i, (i + 1) % half)
      if (i + 2 < half) addEdge(habitats, i, i + 2)
    }
    for (let i = half; i < n; i++) {
      const next = half + ((i - half + 1) % (n - half))
      addEdge(habitats, i, next)
      if (i + 2 < n) addEdge(habitats, i, i + 2)
    }
    // 3-4 migratory bridges between valleys
    const bridges = Math.max(3, Math.floor(half / 3))
    for (let b = 0; b < bridges; b++) {
      const left = Math.floor((b * half) / bridges)
      const right = half + Math.floor((b * (n - half)) / bridges)
      addEdge(habitats, left, right)
    }
  }

  ensureConnected(habitats, rng)
  for (const h of habitats) h.neighbors.sort()
  return habitats
}

function getSeasonAt(worldSpec, tick) {
  const cycle = worldSpec.climateCycle && worldSpec.climateCycle.length ? worldSpec.climateCycle : ['temperate', 'bloom', 'drought', 'frost']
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

function getHabitatMap(state) {
  const m = new Map()
  for (const h of state.habitats) m.set(h.id, h)
  return m
}

function getFactionBroods(state, factionId) {
  return state.broods.filter((b) => b.factionId === factionId && b.population > 0)
}

function getBroodMaxPop(state, brood) {
  const hab = state.habitats.find((h) => h.id === brood.habitatId)
  const nestBonus = hab?.nest?.owner === brood.factionId ? hab.nest.level * 20 : 0
  return BASE_BROOD_POP_CAP + nestBonus
}

function hasActiveSymbiosis(state, fidA, fidB) {
  if (!fidA || !fidB || fidA === fidB) return false
  const pact = state.symbiosis[pairKey(fidA, fidB)]
  return Boolean(pact && pact.active && pact.expiresTick >= state.tick)
}

function getActiveSymbiosisPartners(state, factionId) {
  const partners = []
  for (const [k, pact] of Object.entries(state.symbiosis)) {
    if (!pact.active || pact.expiresTick < state.tick) continue
    const [a, b] = k.split('|')
    if (a === factionId) partners.push(b)
    else if (b === factionId) partners.push(a)
  }
  return partners
}

function computeVisibility(state, factionId) {
  const occupied = new Set()
  for (const b of state.broods) {
    if (b.factionId === factionId && b.population > 0) occupied.add(b.habitatId)
  }
  for (const h of state.habitats) {
    if (h.nest && h.nest.owner === factionId) occupied.add(h.id)
  }
  const visible = new Set(occupied)
  const habById = getHabitatMap(state)
  for (const hid of occupied) {
    const h = habById.get(hid)
    if (!h) continue
    for (const nid of h.neighbors) visible.add(nid)
  }
  return { occupied, visible }
}

function refreshHabitatControl(state) {
  for (const h of state.habitats) {
    const popByFaction = new Map()
    for (const b of state.broods) {
      if (b.habitatId === h.id && b.population > 0) {
        popByFaction.set(b.factionId, (popByFaction.get(b.factionId) || 0) + b.population)
      }
    }
    if (h.nest && h.nest.owner) {
      // Nest anchors presence slightly, but gets captured/collapsed if abandoned and overrun
      const ownerPop = popByFaction.get(h.nest.owner) || 0
      if (ownerPop === 0) {
        // Check if another faction dominates the abandoned nest
        let topOther = null
        let topOtherPop = 0
        for (const [fid, pop] of popByFaction.entries()) {
          if (fid !== h.nest.owner && pop > topOtherPop) {
            topOther = fid
            topOtherPop = pop
          }
        }
        if (topOther && topOtherPop >= 8) {
          h.nest = { owner: topOther, level: Math.max(1, h.nest.level - 1) }
        }
      }
    }
    let bestFid = null
    let bestPower = 0
    let tie = false
    for (const [fid, pop] of popByFaction.entries()) {
      const nestBonus = h.nest?.owner === fid ? h.nest.level * 5 : 0
      const pherBonus = h.pheromones[fid]?.kind === 'territory' ? 4 : 0
      const power = pop + nestBonus + pherBonus
      if (power > bestPower) {
        bestPower = power
        bestFid = fid
        tie = false
      } else if (power === bestPower) {
        tie = true
      }
    }
    if (bestFid && !tie) {
      h.controller = bestFid
    } else if (popByFaction.size === 0 && h.nest?.owner) {
      h.controller = h.nest.owner
    } else if (popByFaction.size === 0) {
      h.controller = null
    }
  }
}

function computeFactionScore(state, factionId) {
  const f = state.factions[factionId]
  if (!f) {
    return {
      score: 0,
      alive: false,
      population: 0,
      biomass: 0,
      territories: 0,
      nests: 0,
      traitsCount: 0,
      breakdown: { territory: 0, population: 0, evolution: 0, predation: 0, symbiosis: 0, objective: 0 },
    }
  }
  const broods = getFactionBroods(state, factionId)
  const population = broods.reduce((s, b) => s + b.population, 0)
  const alive = population > 0
  let territories = 0
  let nestLevels = 0
  let objectiveNodes = 0
  for (const h of state.habitats) {
    if (h.controller === factionId) {
      territories++
      if (h.biome === state.worldSpec.objectiveBiome) objectiveNodes++
    }
    if (h.nest?.owner === factionId) nestLevels += h.nest.level
  }
  const traitsCount = TRAIT_NAMES.reduce((s, t) => s + (f.traits[t] || 0), 0)
  const territory = territories * 24 + nestLevels * 15
  const popScore = Math.round(population * 2.0 + f.biomass * 0.28)
  const evolution = traitsCount * 20
  const predation = Math.round(f.stats.preyHarvested * 1.15 + f.stats.huntsWon * 10)
  const symbiosis = Math.round(f.stats.symbiosisTicks * 7 + f.stats.sustainableForages * 1.5)
  const objective = objectiveNodes * 14 + (alive ? 20 : 0)
  const secretAgenda = f.secretAgenda?.completed ? f.secretAgenda.bonusPoints : 0
  const synergyBonus = (f.stats.synergyCombos || 0) * 5
  const moraleBonus = f.morale >= 80 ? 6 : f.morale < 40 ? -5 : 0
  let total = territory + popScore + evolution + predation + symbiosis + objective + secretAgenda + synergyBonus + moraleBonus
  if (!alive) total = Math.round(total * 0.45)
  return {
    score: Math.max(0, Math.round(total)),
    alive,
    population,
    biomass: round1(f.biomass),
    territories,
    nests: nestLevels,
    traitsCount,
    breakdown: { territory, population: popScore, evolution, predation, symbiosis, objective, secretAgenda, synergyBonus },
  }
}

// ---------------------------------------------------------------------------
// Contract Function 1: createWorld
// ---------------------------------------------------------------------------

export function createWorld(worldSpec, seed = 1) {
  const worldSeed = (Number(seed) || 1) ^ hashString(worldSpec.id)
  const rng = makeRng(worldSeed)
  const habitats = buildHabitatGraph(worldSpec, rng)
  const n = habitats.length
  const factions = {}
  const broods = []
  let nextBroodSeq = 1

  // Spread starting home habitats evenly around graph indices
  const numFactions = worldSpec.factions.length
  const usedHomes = new Set()
  for (let idx = 0; idx < numFactions; idx++) {
    const fSpec = worldSpec.factions[idx]
    const arch = SPECIES_ARCHETYPES[fSpec.speciesType] || SPECIES_ARCHETYPES.hive_swarm
    let homeIdx = Math.floor((idx * n) / numFactions) % n
    while (usedHomes.has(homeIdx)) homeIdx = (homeIdx + 1) % n
    usedHomes.add(homeIdx)
    const homeHab = habitats[homeIdx]
    // Ensure home habitat starts reasonably fertile and safe
    homeHab.biomass = clamp(Math.max(homeHab.biomass, Math.round(homeHab.maxBiomass * 0.78)), 25, homeHab.maxBiomass)
    homeHab.nest = { owner: fSpec.id, level: 1 }
    homeHab.controller = fSpec.id

    const traits = { ...arch.startingTraits }
    factions[fSpec.id] = {
      id: fSpec.id,
      name: fSpec.name || fSpec.id,
      speciesType: fSpec.speciesType || 'hive_swarm',
      personality: fSpec.personality || arch.personality,
      style: fSpec.style || 'balanced',
      biomass: 36,
      genes: 8,
      morale: 74,
      streak: 0,
      secretAgenda: pickEcoSecretAgenda(fSpec.speciesType || 'hive_swarm', rng, idx),
      traits,
      homeHabitatId: homeHab.id,
      betrayalUntilTick: -1,
      mailbox: [],
      stats: {
        foragedBiomass: 0,
        sustainableForages: 0,
        migrations: 0,
        huntsWon: 0,
        preyHarvested: 0,
        broodsSpawned: 0,
        pheromonesLaid: 0,
        symbiosisTicks: 0,
        burrowsUsed: 0,
        synergyCombos: 0,
      },
    }

    // Spawn 2 initial broods: main nest brood + adjacent scout brood
    const mainId = `${fSpec.id}_b${nextBroodSeq++}`
    broods.push({
      id: mainId,
      factionId: fSpec.id,
      habitatId: homeHab.id,
      population: 16,
      burrowed: false,
      venomTicks: 0,
      enteredTick: 0,
    })

    const adjId = homeHab.neighbors.find((nid) => {
      const h = habitats.find((x) => x.id === nid)
      return h && !h.nest
    }) || homeHab.id
    const scoutId = `${fSpec.id}_b${nextBroodSeq++}`
    broods.push({
      id: scoutId,
      factionId: fSpec.id,
      habitatId: adjId,
      population: 10,
      burrowed: false,
      venomTicks: 0,
      enteredTick: 0,
    })
  }

  const seasonInfo = getSeasonAt(worldSpec, 0)
  const state = {
    worldSpec,
    seed: worldSeed,
    tick: 0,
    maxTicks: worldSpec.maxTicks,
    season: seasonInfo.season,
    nextSeason: seasonInfo.nextSeason,
    ticksUntilSeasonChange: seasonInfo.ticksUntilChange,
    habitats,
    factions,
    broods,
    nextBroodSeq,
    symbiosis: {}, // key: pairKey(a,b) -> { active, proposer, offeredTick, expiresTick }
    eventLog: [], // { tick, kind, habitatId?, factions?: string[], text }
    rngState: worldSeed ^ 0x9e3779b9,
    worldEvent: null,
    worldEventSchedule: (() => {
      const pool = [...ECO_WORLD_EVENTS]
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1))
        const tmp = pool[i]
        pool[i] = pool[j]
        pool[j] = tmp
      }
      const sched = []
      const t1 = Math.max(4, Math.floor(worldSpec.maxTicks * 0.24)) + Math.floor(rng() * 2)
      const t2 = Math.max(t1 + 5, Math.floor(worldSpec.maxTicks * 0.58)) + Math.floor(rng() * 2)
      sched.push({ triggerTick: t1, kind: pool[0].kind })
      if (t2 < worldSpec.maxTicks - 2) sched.push({ triggerTick: t2, kind: pool[1].kind })
      const t3 = Math.max(t2 + 5, Math.floor(worldSpec.maxTicks * 0.82))
      if (t3 < worldSpec.maxTicks - 2) sched.push({ triggerTick: t3, kind: pool[2].kind })
      return sched
    })(),
    worldEventHistory: [],
    pendingComboEvents: [],
  }

  refreshHabitatControl(state)
  return state
}

function nextRand(state) {
  state.rngState = (state.rngState + 0x6d2b79f5) >>> 0
  let t = state.rngState
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

// ---------------------------------------------------------------------------
// Lotka-Volterra Population Dynamics & Pheromone Gradient Field API (`obs.extra.bioField`)
// Strictly fog-of-war compliant: computes ONLY over `visible` habitats, visible broods,
// legal 2-hop pheromoneSignals, and observable climate/competitor archetypes!
// ---------------------------------------------------------------------------

function computeBioField(state, factionId, occupied, visible, nodes, visibleEnemies, visibleAllies, pheromoneSignals, forecastVisible) {
  const f = state.factions[factionId]
  const myArch = SPECIES_ARCHETYPES[f.speciesType] || SPECIES_ARCHETYPES.hive_swarm
  const seasonMult = SEASON_MULTIPLIERS[state.season] || SEASON_MULTIPLIERS.temperate
  const nextSeasonKnown = forecastVisible ? state.nextSeason : 'unknown'
  const nodeById = new Map(nodes.map((n) => [n.id, n]))

  // Index visible broods per visible habitat
  const myPopByHab = {}
  const enemyPowerByHab = {}
  const enemyPopByHab = {}
  const allyPopByHab = {}
  for (const b of getFactionBroods(state, factionId)) {
    myPopByHab[b.habitatId] = (myPopByHab[b.habitatId] || 0) + b.population
  }
  for (const e of visibleEnemies) {
    const eArch = SPECIES_ARCHETYPES[e.speciesType] || SPECIES_ARCHETYPES.hive_swarm
    enemyPopByHab[e.habitatId] = (enemyPopByHab[e.habitatId] || 0) + e.population
    enemyPowerByHab[e.habitatId] = (enemyPowerByHab[e.habitatId] || 0) + e.population * eArch.huntMult
  }
  for (const a of visibleAllies) {
    allyPopByHab[a.habitatId] = (allyPopByHab[a.habitatId] || 0) + a.population
  }

  // Index 2-hop legal pheromone signals by adjacent viaNeighborId
  const twoHopByAdj = {}
  for (const sig of pheromoneSignals) {
    ;(twoHopByAdj[sig.viaNeighborId] ??= []).push(sig)
  }

  const habitats = {}
  const myVenomMult = 1 + (f.traits.venom || 0) * 0.18
  const mySpeedMult = 1 + (f.traits.speed || 0) * 0.1

  for (const n of nodes) {
    const spec = BIOMES[n.biome] || BIOMES.savanna
    const carryingCapacity = Math.max(32, Math.round(n.maxBiomass * 0.85))
    const observedPopulation = (myPopByHab[n.id] || 0) + (enemyPopByHab[n.id] || 0) + (allyPopByHab[n.id] || 0)
    const headroom = carryingCapacity - observedPopulation
    const saturationRatio = Number((observedPopulation / Math.max(1, carryingCapacity)).toFixed(2))
    const biomassUtilization = Number((n.biomass / Math.max(1, n.maxBiomass)).toFixed(2))

    // Exact logistic growth rate dB/dt matching stepWorld
    const logisticFactor = biomassUtilization < 0.15 ? 0.45 : biomassUtilization < 0.75 ? 1.15 : 0.7
    const symHere = (myPopByHab[n.id] || 0) > 0 && (allyPopByHab[n.id] || 0) > 0
    const symRegenMult = symHere ? 1.25 : 1.0
    const eventRegenMult =
      state.worldEvent?.kind === 'symbiotic_mycelial_bloom'
        ? 1.35
        : state.worldEvent?.kind === 'sudden_ash_winter' && n.biome !== 'cavern' && n.biome !== 'volcanic_vent'
          ? 0.75
          : 1.0
    const ashBonus = n.ashBoostTicks > 0 && state.season !== 'wildfire' ? 3.5 : 0
    const seasonDrain =
      state.season === 'wildfire' && spec.fireHazard >= 5
        ? spec.fireHazard * 1.4
        : state.season === 'drought' && spec.droughtDrain > 0
          ? spec.droughtDrain * 0.9
          : 0
    const netBiomassDelta = Number((n.regenRate * seasonMult.regen * logisticFactor * symRegenMult * eventRegenMult + ashBonus - seasonDrain).toFixed(2))
    const logisticGrowthRate = Number((netBiomassDelta / Math.max(1, n.maxBiomass)).toFixed(3))

    // Lotka-Volterra predator-prey ratio (strictly from visible broods!)
    const friendlyPower = (myPopByHab[n.id] || 0) * myArch.huntMult * myVenomMult * mySpeedMult
    const localEnemyPower = enemyPowerByHab[n.id] || 0
    const adjEnemyPower = n.neighbors.reduce((s, nid) => s + (enemyPowerByHab[nid] || 0) * 0.4, 0)
    const hostilePower = localEnemyPower + (localEnemyPower === 0 ? adjEnemyPower : 0)
    const predatorPreyRatio =
      hostilePower <= 0
        ? friendlyPower > 0
          ? 10.0
          : 1.0
        : Number((friendlyPower / Math.max(1, hostilePower)).toFixed(2))
    const lvEquilibrium =
      hostilePower <= 0
        ? 'uncontested'
        : predatorPreyRatio >= 1.25
          ? 'apex_advantage'
          : predatorPreyRatio >= 0.85
            ? 'contested'
            : 'prey_vulnerable'

    // Pheromone gradient vectors over visible neighbors + legal 2-hop signals
    const gradForKind = (kind) => {
      let localStr = 0
      for (const pdata of Object.values(n.pheromones || {})) {
        if (pdata.kind === kind) localStr += pdata.strength
      }
      let bestNeighborId = null
      let bestMag = -1
      for (const nid of n.neighbors) {
        const nb = nodeById.get(nid)
        if (!nb) continue
        let mag = 0
        for (const pdata of Object.values(nb.pheromones || {})) {
          if (pdata.kind === kind) mag += pdata.strength
        }
        // Add 2-hop legal pheromone signals detected through `nid`
        for (const sig of twoHopByAdj[nid] || []) {
          if (sig.kind === kind) mag += sig.intensity * 0.6
        }
        if (kind === 'food') mag += (nb.biomass / Math.max(1, nb.maxBiomass)) * 2.5
        if (kind === 'danger') mag += (enemyPowerByHab[nid] || 0) * 0.12 + nb.hazard * 0.4
        if (mag > bestMag) {
          bestMag = mag
          bestNeighborId = nid
        }
      }
      return {
        bestNeighborId,
        magnitude: Number(Math.max(0, bestMag).toFixed(2)),
        localStrength: Number(localStr.toFixed(1)),
      }
    }

    habitats[n.id] = {
      habitatId: n.id,
      biome: n.biome,
      occupied: occupied.has(n.id),
      carryingCapacity,
      observedPopulation,
      headroom,
      saturationRatio,
      biomassUtilization,
      sustainableYieldBand: biomassUtilization >= 0.3 && biomassUtilization <= 0.85,
      netBiomassDelta,
      logisticGrowthRate,
      predatorPreyRatio,
      lvEquilibrium,
      pheromoneGradient: {
        food: gradForKind('food'),
        danger: gradForKind('danger'),
        rally: gradForKind('rally'),
        territory: gradForKind('territory'),
      },
    }
  }

  // Marginal trait-fitness matrix against current climate + forecasted season + observed competitors
  const occupiedNodes = nodes.filter((n) => occupied.has(n.id))
  let exposedHazardLoad = 0
  let totalMutagenHere = 0
  for (const on of occupiedNodes) {
    const spec = BIOMES[on.biome] || BIOMES.savanna
    let projectedHaz = on.hazard
    if (nextSeasonKnown === 'frost') projectedHaz = Math.max(projectedHaz, spec.baseHazard + spec.frostHazard)
    else if (nextSeasonKnown === 'wildfire') projectedHaz = Math.max(projectedHaz, spec.baseHazard + spec.fireHazard)
    else if (nextSeasonKnown === 'drought') projectedHaz = Math.max(projectedHaz, spec.baseHazard + Math.floor(spec.droughtDrain * 0.7))
    const armorMit = (f.traits.armor || 0) * 2
    exposedHazardLoad += Math.max(0, projectedHaz - armorMit)
    totalMutagenHere += on.mutagen
  }

  const knownPredators = Object.values(state.factions).filter(
    (other) => other.id !== factionId && (other.speciesType === 'apex_pack' || other.speciesType === 'venomous_ambushers'),
  ).length
  const visibleEnemyCount = visibleEnemies.length
  const hostileContact = visibleEnemyCount > 0

  const traitFitnessMatrix = {}
  let recommendedTrait = null
  let bestLiftPerCost = -1

  for (const tr of TRAIT_NAMES) {
    const lvl = f.traits[tr] || 0
    const cost = lvl < MAX_TRAIT_LEVEL ? TRAIT_COSTS[lvl] : null
    const affordable = Boolean(cost && f.genes >= cost.genes && f.biomass >= cost.biomass)
    let climateSurvivalLift = 0
    let competitorMatchupLift = 0

    if (cost) {
      if (tr === 'armor') {
        climateSurvivalLift = exposedHazardLoad * 2.4 + (state.season === 'frost' || state.season === 'wildfire' || nextSeasonKnown === 'frost' || nextSeasonKnown === 'wildfire' ? 6 : 1.5)
        competitorMatchupLift = knownPredators * 2.2 + (hostileContact ? 4.5 : 1.5)
      } else if (tr === 'speed') {
        climateSurvivalLift = (state.season === 'wildfire' || state.season === 'drought' || nextSeasonKnown === 'wildfire' || nextSeasonKnown === 'drought' ? 5.5 : 2.5) + (lvl === 0 ? 4.0 : 1.5)
        competitorMatchupLift = (lvl === 0 ? 5.0 : 2.5) + (hostileContact ? 3.5 : 1.5) + (f.speciesType === 'apex_pack' || f.speciesType === 'migratory_flock' ? 3.5 : 0)
      } else if (tr === 'venom') {
        climateSurvivalLift = 0.8
        competitorMatchupLift = knownPredators * 2.6 + (hostileContact ? 6.5 : 2.2) + (f.speciesType === 'apex_pack' || f.speciesType === 'venomous_ambushers' ? 5.5 : 1.0)
      } else if (tr === 'camouflage') {
        climateSurvivalLift = occupiedNodes.some((n) => n.biome === 'marsh' || n.biome === 'canopy' || n.biome === 'cavern') ? 3.2 : 1.2
        competitorMatchupLift = knownPredators * 2.0 + (hostileContact ? 4.0 : 1.5) + (f.speciesType === 'venomous_ambushers' ? 3.5 : 0)
      } else if (tr === 'hive_sense') {
        climateSurvivalLift = 3.5 + totalMutagenHere * 1.1 + (lvl < 2 && !forecastVisible ? 3.8 : 1.2)
        competitorMatchupLift = (knownPredators > 0 ? 3.0 : 1.5) + (f.speciesType === 'hive_swarm' || f.speciesType === 'symbiotic_grazer' ? 3.0 : 0.8)
      }
    }

    const marginalFitnessLift = Number((climateSurvivalLift + competitorMatchupLift).toFixed(2))
    const denom = cost ? cost.genes + cost.biomass * 0.5 : 1
    const liftPerGeneCost = cost ? Number((marginalFitnessLift / denom).toFixed(3)) : 0

    traitFitnessMatrix[tr] = {
      trait: tr,
      currentLevel: lvl,
      maxLevel: MAX_TRAIT_LEVEL,
      affordable,
      cost: cost ? { ...cost } : null,
      climateSurvivalLift: Number(climateSurvivalLift.toFixed(2)),
      competitorMatchupLift: Number(competitorMatchupLift.toFixed(2)),
      marginalFitnessLift,
      liftPerGeneCost,
    }
    if (cost && liftPerGeneCost > bestLiftPerCost) {
      bestLiftPerCost = liftPerGeneCost
      recommendedTrait = tr
    }
  }

  return {
    habitats,
    traitFitnessMatrix,
    recommendedTrait,
    season: state.season,
    nextSeason: nextSeasonKnown,
  }
}

// ---------------------------------------------------------------------------
// Contract Function 2: observeFaction (STRICT Fog-of-War!)
// ---------------------------------------------------------------------------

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

  const { occupied, visible } = computeVisibility(state, factionId)
  const habById = getHabitatMap(state)
  const myHiveSense = f.traits.hive_sense || 0
  const myArch = SPECIES_ARCHETYPES[f.speciesType] || SPECIES_ARCHETYPES.hive_swarm
  const allies = new Set(getActiveSymbiosisPartners(state, factionId))

  const units = getFactionBroods(state, factionId).map((b) => {
    const hab = habById.get(b.habitatId)
    return {
      id: b.id,
      habitatId: b.habitatId,
      biome: hab?.biome || 'savanna',
      population: b.population,
      maxPop: getBroodMaxPop(state, b),
      burrowed: b.burrowed,
      venomTicks: b.venomTicks,
      freshlyEntered: b.enteredTick === state.tick,
      neighbors: hab ? [...hab.neighbors] : [],
    }
  })

  // STRICT FOG-OF-WAR: only habitats in `visible` (occupied + adjacent)
  const nodes = []
  const visibleEnemies = []
  const visibleAllies = []
  const pheromoneSignals = []

  for (const h of state.habitats) {
    if (!visible.has(h.id)) continue
    const isOccupied = occupied.has(h.id)
    const myPopHere = state.broods
      .filter((b) => b.factionId === factionId && b.habitatId === h.id && b.population > 0)
      .reduce((s, b) => s + b.population, 0)

    const nodePheromones = {}
    for (const [pfid, pdata] of Object.entries(h.pheromones)) {
      if (pdata && pdata.strength > 0) {
        nodePheromones[pfid] = { kind: pdata.kind, strength: pdata.strength }
      }
    }

    nodes.push({
      id: h.id,
      name: h.name,
      biome: h.biome,
      occupied: isOccupied,
      biomass: round1(h.biomass),
      maxBiomass: h.maxBiomass,
      regenRate: h.regenRate,
      mutagen: h.mutagen,
      hazard: h.hazard,
      ashBoostTicks: h.ashBoostTicks,
      controller: h.controller,
      nest: h.nest ? { owner: h.nest.owner, level: h.nest.level } : null,
      neighbors: [...h.neighbors],
      pheromones: nodePheromones,
    })

    // Detect non-self broods in this visible habitat (respecting burrow & camouflage stealth!)
    for (const b of state.broods) {
      if (b.habitatId !== h.id || b.factionId === factionId || b.population <= 0) continue
      const other = state.factions[b.factionId]
      const otherCamo = other?.traits?.camouflage || 0
      const isAlly = allies.has(b.factionId)
      if (!isAlly) {
        if (!isOccupied) {
          // Adjacent stealth: burrowed broods or high-camouflage ambushers evade detection unless hive_sense counters
          if (b.burrowed && myHiveSense < 2) continue
          if (otherCamo >= 2 && otherCamo > myHiveSense) continue
        } else {
          // Even in occupied habitat, deeply burrowed enemy with high camo hides from low hive_sense small broods
          if (b.burrowed && otherCamo > myHiveSense && myPopHere < b.population) continue
        }
      }
      const entry = {
        id: b.id,
        factionId: b.factionId,
        speciesType: other?.speciesType || 'unknown',
        personality: other?.personality || 'Unknown',
        habitatId: b.habitatId,
        biome: h.biome,
        population: b.population,
        burrowed: b.burrowed,
        inMyHabitat: isOccupied,
        symbiotic: isAlly,
      }
      if (isAlly) visibleAllies.push(entry)
      else visibleEnemies.push(entry)
    }

    // 2-hop chemical/pheromone gradient sensing (no leaking hidden habitat IDs or hidden enemies!)
    if (!isOccupied && (myHiveSense >= 1 || f.speciesType === 'hive_swarm')) {
      for (const farId of h.neighbors) {
        if (visible.has(farId)) continue
        const farHab = habById.get(farId)
        if (!farHab) continue
        for (const [pfid, pdata] of Object.entries(farHab.pheromones)) {
          if (pdata && pdata.strength >= 3) {
            pheromoneSignals.push({
              viaNeighborId: h.id,
              kind: pdata.kind,
              intensity: pdata.strength - 1,
              ownTrail: pfid === factionId,
            })
          }
        }
      }
    }
  }

  // Filter events strictly to global events, own events, or events in visible habitats
  const recentEvents = state.eventLog
    .filter((ev) => {
      if (ev.tick < state.tick - 3) return false
      if (ev.global) return true
      if (Array.isArray(ev.factions) && ev.factions.includes(factionId)) return true
      if (ev.habitatId && visible.has(ev.habitatId)) return true
      return false
    })
    .slice(-12)
    .map((ev) => ({ tick: ev.tick, kind: ev.kind, habitatId: ev.habitatId || null, text: ev.text }))

  // Pending symbiosis offers directed to this faction
  const pendingSymbiosisOffers = []
  for (const [k, pact] of Object.entries(state.symbiosis)) {
    if (!pact.active && pact.offeredTick >= state.tick - 5 && pact.proposer !== factionId) {
      const [a, b] = k.split('|')
      if (a === factionId || b === factionId) {
        pendingSymbiosisOffers.push({
          fromFactionId: pact.proposer,
          offeredTick: pact.offeredTick,
        })
      }
    }
  }

  const scoreInfo = computeFactionScore(state, factionId)
  const forecastVisible =
    state.ticksUntilSeasonChange <= (f.speciesType === 'migratory_flock' ? 4 : 2) || myHiveSense >= 2

  const nextTraitCosts = {}
  for (const t of TRAIT_NAMES) {
    const lvl = f.traits[t] || 0
    nextTraitCosts[t] = lvl < MAX_TRAIT_LEVEL ? { ...TRAIT_COSTS[lvl], nextLevel: lvl + 1 } : null
  }

  return {
    tick: state.tick,
    maxTicks: state.maxTicks,
    personality: f.personality,
    objective: state.worldSpec.objective,
    resources: {
      biomass: round1(f.biomass),
      genes: round1(f.genes),
      population: scoreInfo.population,
      broods: units.length,
      territories: scoreInfo.territories,
      nests: scoreInfo.nests,
    },
    units,
    nodes,
    visibleEnemies,
    visibleAllies,
    mailbox: f.mailbox.slice(-8).map((m) => ({ ...m })),
    events: recentEvents,
    score: scoreInfo.score,
    extra: {
      speciesType: f.speciesType,
      season: state.season,
      nextSeason: forecastVisible ? state.nextSeason : 'unknown',
      ticksUntilSeasonChange: state.ticksUntilSeasonChange,
      objectiveBiome: state.worldSpec.objectiveBiome,
      traits: { ...f.traits },
      nextTraitCosts,
      activeSymbiosis: [...allies],
      pendingSymbiosisOffers,
      pheromoneSignals: pheromoneSignals.slice(0, 8),
      spawnCostBase: Math.round(14 * myArch.spawnCostMult * (SEASON_MULTIPLIERS[state.season]?.spawnDiscount || 1)),
      morale: f.morale,
      moraleTier: ecoMoraleTier(f.morale),
      moraleEffectiveness: ecoMoraleEffectiveness(f.morale),
      secretAgenda: f.secretAgenda ? { ...f.secretAgenda } : null,
      worldEvent: state.worldEvent ? { ...state.worldEvent } : null,
      bioField: computeBioField(state, factionId, occupied, visible, nodes, visibleEnemies, visibleAllies, pheromoneSignals, forecastVisible),
      knownFactions: Object.values(state.factions)
        .filter((x) => x.id !== factionId)
        .map((x) => ({ id: x.id, speciesType: x.speciesType, personality: x.personality })),
    },
  }
}

// ---------------------------------------------------------------------------
// Contract Function 3: applyFactionActions
// ---------------------------------------------------------------------------

export function applyFactionActions(state, factionId, actions) {
  const f = state.factions[factionId]
  if (!f || !Array.isArray(actions)) return { applied: 0, rejected: 0, events: [] }

  const arch = SPECIES_ARCHETYPES[f.speciesType] || SPECIES_ARCHETYPES.hive_swarm
  const habById = getHabitatMap(state)
  const actedBroods = new Set()
  const foragedHabitats = new Set()
  const huntedHabitats = new Set()
  const pheromoneHabitats = new Set()
  const migratedHabitats = new Set()
  const spawnedHabitats = new Set()
  let formedSymbiosisThisTick = false
  let spawnsUsed = 0
  let pheromonesUsed = 0
  let mutationsUsed = 0
  let symbiosisUsed = 0
  let messagesUsed = 0
  const mEff = ecoMoraleEffectiveness(f.morale)

  let applied = 0
  let rejected = 0
  const events = []

  const recordEvent = (ev) => {
    const full = { tick: state.tick, ...ev }
    state.eventLog.push(full)
    if (state.eventLog.length > 240) state.eventLog.shift()
    events.push(full)
  }

  const findBrood = (act) => {
    if (act.actorId) {
      const b = state.broods.find((x) => x.id === act.actorId && x.factionId === factionId && x.population > 0)
      if (b) return b
    }
    const hid = act.from || act.target || act.meta?.habitatId
    if (hid) {
      const b = state.broods.find((x) => x.habitatId === hid && x.factionId === factionId && x.population > 0 && !actedBroods.has(x.id))
      if (b) return b
    }
    return state.broods.find((x) => x.factionId === factionId && x.population > 0 && !actedBroods.has(x.id)) || null
  }

  for (const act of actions.slice(0, 12)) {
    if (!act || typeof act.type !== 'string') {
      rejected++
      continue
    }
    const type = act.type.trim().toLowerCase()

    if (type === 'forage') {
      const brood = findBrood(act)
      if (!brood || actedBroods.has(brood.id)) {
        rejected++
        continue
      }
      const hab = habById.get(brood.habitatId)
      if (!hab || hab.biomass <= 0.5) {
        rejected++
        continue
      }
      const seasonMult = SEASON_MULTIPLIERS[state.season]?.forageMult || 1.0
      const hiveBonus = 1 + (f.traits.hive_sense || 0) * 0.1
      const pherBonus = hab.pheromones[factionId]?.kind === 'food' ? 1.15 : 1.0
      const burrowPenalty = brood.burrowed ? 0.5 : 1.0
      const freshMigrateBonus = f.speciesType === 'migratory_flock' && brood.enteredTick === state.tick ? 1.25 : 1.0
      const symPartners = getActiveSymbiosisPartners(state, factionId)
      const hasSymHere = symPartners.some((pid) =>
        state.broods.some((b) => b.factionId === pid && b.population > 0 && (b.habitatId === hab.id || hab.neighbors.includes(b.habitatId))),
      )
      const symBonus = hasSymHere ? 1.15 : 1.0
      const mycelialBonus = state.worldEvent?.kind === 'symbiotic_mycelial_bloom' && hasSymHere ? 1.15 : 1.0

      const rawDemand =
        (5 + brood.population * 0.55) *
        arch.forageMult *
        seasonMult *
        hiveBonus *
        pherBonus *
        burrowPenalty *
        freshMigrateBonus *
        symBonus *
        mycelialBonus *
        mEff
      // Sustainable grazers extract more efficiently while leaving slightly more intact
      const maxExtract = hab.biomass * (f.speciesType === 'symbiotic_grazer' ? 0.42 : 0.52)
      const taken = clamp(Math.min(rawDemand, maxExtract, hab.biomass), 0, hab.biomass)
      if (taken < 0.5) {
        rejected++
        continue
      }
      const habitatDrain = f.speciesType === 'symbiotic_grazer' ? taken * 0.78 : taken
      hab.biomass = clamp(round1(hab.biomass - habitatDrain), 0, hab.maxBiomass)
      f.biomass = clamp(round1(f.biomass + taken), 0, MAX_BIOMASS_STORE)

      const geneGain = round1(hab.mutagen * (0.85 + (f.traits.hive_sense || 0) * 0.15) * (taken >= 6 ? 1.2 : 0.75))
      f.genes = clamp(round1(f.genes + geneGain), 0, MAX_GENES_STORE)
      f.stats.foragedBiomass = round1(f.stats.foragedBiomass + taken)
      if (hab.biomass >= hab.maxBiomass * 0.3) {
        f.stats.sustainableForages++
        f.morale = clamp(f.morale + 1, 0, 100)
      }

      foragedHabitats.add(hab.id)
      actedBroods.add(brood.id)
      applied++
      recordEvent({
        kind: 'forage',
        habitatId: hab.id,
        factions: [factionId],
        text: `${f.name} foraged ${round1(taken)} biomass (+${geneGain} genes) at ${hab.id}.`,
      })
    } else if (type === 'migrate') {
      const brood = findBrood(act)
      const destId = act.to || act.target
      if (!brood || actedBroods.has(brood.id) || !destId) {
        rejected++
        continue
      }
      const src = habById.get(brood.habitatId)
      const dst = habById.get(destId)
      if (!src || !dst || src.id === dst.id || !src.neighbors.includes(dst.id)) {
        rejected++
        continue
      }
      const dstSpec = BIOMES[dst.biome] || BIOMES.savanna
      const speed = f.traits.speed || 0
      const moveAmount =
        Number.isFinite(act.amount) && act.amount > 0 && act.amount < brood.population
          ? Math.max(4, Math.min(brood.population - 4, Math.round(act.amount)))
          : brood.population

      const rallyDiscount = dst.pheromones[factionId]?.kind === 'rally' ? 0.6 : 1.0
      const apexWaveDiscount = state.worldEvent?.kind === 'apex_migration_wave' ? 0.65 : 1.0
      const terrainMult = f.speciesType === 'migratory_flock' ? 0.9 : dstSpec.moveCost
      const cost = round1(
        Math.max(
          1.5,
          moveAmount * 0.24 * terrainMult * arch.migrateCostMult * Math.max(0.45, 1 - speed * 0.16) * rallyDiscount * apexWaveDiscount,
        ),
      )
      if (f.biomass < cost) {
        rejected++
        continue
      }
      f.biomass = clamp(round1(f.biomass - cost), 0, MAX_BIOMASS_STORE)
      brood.burrowed = false

      // Check if an existing friendly brood is already at dst (merge up to cap)
      const existingAtDst = state.broods.find((b) => b.factionId === factionId && b.habitatId === dst.id && b.population > 0)
      if (moveAmount < brood.population) {
        // Split brood!
        brood.population -= moveAmount
        if (existingAtDst) {
          const cap = getBroodMaxPop(state, existingAtDst)
          existingAtDst.population = clamp(existingAtDst.population + moveAmount, 1, cap)
          existingAtDst.enteredTick = state.tick
        } else {
          const newId = `${factionId}_b${state.nextBroodSeq++}`
          state.broods.push({
            id: newId,
            factionId,
            habitatId: dst.id,
            population: clamp(moveAmount, 1, BASE_BROOD_POP_CAP),
            burrowed: false,
            venomTicks: 0,
            enteredTick: state.tick,
          })
        }
      } else {
        if (existingAtDst) {
          const cap = getBroodMaxPop(state, existingAtDst)
          existingAtDst.population = clamp(existingAtDst.population + brood.population, 1, cap)
          existingAtDst.enteredTick = state.tick
          brood.population = 0
        } else {
          brood.habitatId = dst.id
          brood.enteredTick = state.tick
        }
      }

      f.stats.migrations++
      migratedHabitats.add(dst.id)
      actedBroods.add(brood.id)
      applied++
      recordEvent({
        kind: 'migrate',
        habitatId: dst.id,
        factions: [factionId],
        text: `${f.name} migrated ${moveAmount} pop from ${src.id} to ${dst.id}.`,
      })
    } else if (type === 'hunt') {
      const hunter = findBrood(act)
      if (!hunter || actedBroods.has(hunter.id) || hunter.population < 3) {
        rejected++
        continue
      }
      const srcHab = habById.get(hunter.habitatId)
      if (!srcHab) {
        rejected++
        continue
      }

      // Resolve prey brood: by brood id, by factionId in same/adjacent habitat, or by habitat id
      const targetRef = act.target || act.to || ''
      const canLunge = (f.traits.speed || 0) >= 1 || f.speciesType === 'apex_pack'
      const candidatePrey = state.broods.filter((b) => {
        if (b.factionId === factionId || b.population <= 0) return false
        const sameHab = b.habitatId === srcHab.id
        const adjHab = canLunge && srcHab.neighbors.includes(b.habitatId)
        if (!sameHab && !adjHab) return false
        if (!targetRef) return sameHab
        return b.id === targetRef || b.factionId === targetRef || b.habitatId === targetRef
      })
      if (!candidatePrey.length) {
        rejected++
        continue
      }
      // Prefer same-habitat prey, otherwise weakest/first matching
      candidatePrey.sort((a, b) => {
        const aSame = a.habitatId === srcHab.id ? 0 : 1
        const bSame = b.habitatId === srcHab.id ? 0 : 1
        if (aSame !== bSame) return aSame - bSame
        return a.population - b.population
      })
      const prey = candidatePrey[0]
      const preyFaction = state.factions[prey.factionId]
      const fightHab = habById.get(prey.habitatId) || srcHab
      const fightBiome = BIOMES[fightHab.biome] || BIOMES.savanna

      // Check symbiosis betrayal!
      let betrayalBonus = 1.0
      if (hasActiveSymbiosis(state, factionId, prey.factionId)) {
        const pk = pairKey(factionId, prey.factionId)
        delete state.symbiosis[pk]
        f.betrayalUntilTick = state.tick + 6
        f.morale = clamp(f.morale - 8, 0, 100)
        preyFaction.morale = clamp(preyFaction.morale - 6, 0, 100)
        betrayalBonus = 1.25
        preyFaction.mailbox.push({
          from: factionId,
          text: `Symbiosis pact shattered by ambush at ${fightHab.id}!`,
          tick: state.tick,
          kind: 'betrayal',
        })
        recordEvent({
          kind: 'betrayal',
          habitatId: fightHab.id,
          factions: [factionId, prey.factionId],
          text: `${f.name} betrayed its symbiosis pact with ${preyFaction.name} at ${fightHab.id}!`,
        })
      }

      // Lunge moves hunter into fightHab if adjacent (small pursuit cost)
      if (hunter.habitatId !== fightHab.id) {
        const pursueCost = 2.5
        if (f.biomass < pursueCost) {
          rejected++
          continue
        }
        f.biomass = clamp(round1(f.biomass - pursueCost), 0, MAX_BIOMASS_STORE)
        hunter.habitatId = fightHab.id
        hunter.burrowed = false
        hunter.enteredTick = state.tick
      } else {
        hunter.burrowed = false
      }

      // Compute predation combat
      const atkVenom = 1 + (f.traits.venom || 0) * 0.18
      const atkSpeed = 1 + (f.traits.speed || 0) * 0.1
      const atkAmbush =
        (f.traits.camouflage || 0) > (preyFaction.traits.hive_sense || 0)
          ? 1 + (f.traits.camouflage || 0) * 0.12 + fightBiome.ambush * 0.5
          : 1.0
      const apexHuntMult = state.worldEvent?.kind === 'apex_migration_wave' ? 1.2 : 1.0
      const atkPower = hunter.population * arch.huntMult * atkVenom * atkSpeed * atkAmbush * betrayalBonus * mEff * apexHuntMult

      const defArmor = Math.max(0.45, 1 - (preyFaction.traits.armor || 0) * 0.16)
      const defBurrow = prey.burrowed ? 0.6 : 1.0
      const defNest = fightHab.nest?.owner === prey.factionId ? Math.max(0.7, 1 - fightHab.nest.level * 0.1) : 1.0
      const defDangerPher = fightHab.pheromones[prey.factionId]?.kind === 'danger' ? 0.85 : 1.0
      const preySymAllies = getActiveSymbiosisPartners(state, prey.factionId)
      const hasDefAlly = preySymAllies.some((pid) => state.broods.some((b) => b.factionId === pid && b.habitatId === fightHab.id && b.population > 0))
      const defSym = hasDefAlly ? 0.8 : 1.0

      const randFactor = 0.92 + nextRand(state) * 0.16
      const preyLoss = Math.max(1, Math.min(prey.population, Math.round(atkPower * 0.42 * defArmor * defBurrow * defNest * defDangerPher * defSym * randFactor)))

      // Counter-damage from prey & prey venom
      const preyArch = SPECIES_ARCHETYPES[preyFaction.speciesType] || SPECIES_ARCHETYPES.hive_swarm
      const myArmor = Math.max(0.45, 1 - (f.traits.armor || 0) * 0.16)
      const preyCounterVenom = 1 + (preyFaction.traits.venom || 0) * 0.22
      const hunterLoss = Math.max(0, Math.min(hunter.population - 1, Math.round(prey.population * 0.18 * preyArch.huntMult * preyCounterVenom * myArmor)))

      prey.population = Math.max(0, prey.population - preyLoss)
      hunter.population = Math.max(0, hunter.population - hunterLoss)

      // Apply venom lingering debuff
      if ((f.traits.venom || 0) >= 1 && prey.population > 0) {
        prey.venomTicks = Math.max(prey.venomTicks, 1 + f.traits.venom)
      }
      if ((preyFaction.traits.venom || 0) >= 1 && hunter.population > 0) {
        hunter.venomTicks = Math.max(hunter.venomTicks, preyFaction.traits.venom)
      }

      // Harvest prey biomass & mutagen genes
      const harvestRatio = f.speciesType === 'apex_pack' ? 2.4 : 1.6
      const bioHarvest = round1(preyLoss * harvestRatio)
      const apexGeneMult = state.worldEvent?.kind === 'apex_migration_wave' ? 1.3 : 1.0
      const geneHarvest = round1(Math.min(10, preyLoss * 0.55 * apexGeneMult))
      f.biomass = clamp(round1(f.biomass + bioHarvest), 0, MAX_BIOMASS_STORE)
      f.genes = clamp(round1(f.genes + geneHarvest), 0, MAX_GENES_STORE)
      f.stats.preyHarvested += preyLoss
      if (preyLoss > hunterLoss || prey.population === 0) {
        f.stats.huntsWon++
        f.streak = (f.streak || 0) + 1
        f.morale = clamp(f.morale + 4 + (f.streak >= 2 ? 2 : 0), 0, 100)
        preyFaction.streak = 0
        preyFaction.morale = clamp(preyFaction.morale - (prey.population === 0 ? 8 : 4), 0, 100)
      } else {
        f.streak = 0
        f.morale = clamp(f.morale - 3, 0, 100)
      }

      huntedHabitats.add(fightHab.id)
      actedBroods.add(hunter.id)
      applied++
      recordEvent({
        kind: 'hunt',
        habitatId: fightHab.id,
        factions: [factionId, prey.factionId],
        text: `${f.name} hunted ${preyFaction.name} at ${fightHab.id}: prey -${preyLoss} pop, hunter -${hunterLoss} pop (+${bioHarvest} biomass).`,
      })
    } else if (type === 'spawn_brood') {
      if (spawnsUsed >= 2) {
        rejected++
        continue
      }
      const targetHabId = act.target || act.to || findBrood(act)?.habitatId
      const hab = habById.get(targetHabId)
      if (!hab) {
        rejected++
        continue
      }
      const myBroodsHere = state.broods.filter((b) => b.factionId === factionId && b.habitatId === hab.id && b.population > 0)
      const ownsNestHere = hab.nest?.owner === factionId
      if (!myBroodsHere.length && !ownsNestHere) {
        rejected++
        continue
      }
      const seasonDiscount = SEASON_MULTIPLIERS[state.season]?.spawnDiscount || 1.0
      const desiredPop = clamp(Math.round(act.amount || 8), 4, 16)
      const cost = round1(desiredPop * 1.75 * arch.spawnCostMult * seasonDiscount)
      if (f.biomass < cost) {
        rejected++
        continue
      }
      f.biomass = clamp(round1(f.biomass - cost), 0, MAX_BIOMASS_STORE)

      if (myBroodsHere.length) {
        const primary = myBroodsHere[0]
        const cap = getBroodMaxPop(state, primary)
        primary.population = clamp(primary.population + desiredPop, 1, cap)
      } else {
        const newId = `${factionId}_b${state.nextBroodSeq++}`
        state.broods.push({
          id: newId,
          factionId,
          habitatId: hab.id,
          population: clamp(desiredPop, 1, BASE_BROOD_POP_CAP),
          burrowed: false,
          venomTicks: 0,
          enteredTick: state.tick,
        })
      }

      // Establish or upgrade nest if habitat is uncontested or already owned by us
      const enemiesHere = state.broods.some((b) => b.habitatId === hab.id && b.factionId !== factionId && b.population > 0)
      if (!enemiesHere) {
        if (!hab.nest) {
          hab.nest = { owner: factionId, level: 1 }
        } else if (hab.nest.owner === factionId && hab.nest.level < 3 && (act.meta?.upgradeNest || desiredPop >= 8)) {
          hab.nest.level++
        }
      }

      f.stats.broodsSpawned++
      spawnedHabitats.add(hab.id)
      spawnsUsed++
      applied++
      recordEvent({
        kind: 'spawn_brood',
        habitatId: hab.id,
        factions: [factionId],
        text: `${f.name} spawned +${desiredPop} brood at ${hab.id}${hab.nest?.owner === factionId ? ` (nest L${hab.nest.level})` : ''}.`,
      })
    } else if (type === 'mark_pheromone') {
      if (pheromonesUsed >= 2) {
        rejected++
        continue
      }
      const brood = findBrood(act)
      const habId = act.target || brood?.habitatId
      const hab = habById.get(habId)
      const hasPresence = hab && (state.broods.some((b) => b.factionId === factionId && b.habitatId === hab.id && b.population > 0) || hab.nest?.owner === factionId)
      const kind = String(act.item || act.meta?.kind || 'food').toLowerCase()
      if (!hasPresence || !PHEROMONE_KINDS.includes(kind) || f.biomass < 2) {
        rejected++
        continue
      }
      f.biomass = clamp(round1(f.biomass - 2), 0, MAX_BIOMASS_STORE)
      const baseStrength = 4 + arch.pheromoneBonus + (hab.biome === 'marsh' || hab.biome === 'cavern' ? 1 : 0)
      hab.pheromones[factionId] = { kind, strength: baseStrength, tick: state.tick }
      f.stats.pheromonesLaid++
      pheromoneHabitats.add(hab.id)
      pheromonesUsed++
      applied++
      recordEvent({
        kind: 'pheromone',
        habitatId: hab.id,
        factions: [factionId],
        text: `${f.name} marked ${kind} pheromone at ${hab.id}.`,
      })
    } else if (type === 'mutate_trait') {
      if (mutationsUsed >= 1) {
        rejected++
        continue
      }
      const trait = String(act.item || act.target || '').toLowerCase()
      if (!TRAIT_NAMES.includes(trait)) {
        rejected++
        continue
      }
      const curLvl = f.traits[trait] || 0
      if (curLvl >= MAX_TRAIT_LEVEL) {
        rejected++
        continue
      }
      const cost = TRAIT_COSTS[curLvl]
      if (f.genes < cost.genes || f.biomass < cost.biomass) {
        rejected++
        continue
      }
      f.genes = clamp(round1(f.genes - cost.genes), 0, MAX_GENES_STORE)
      f.biomass = clamp(round1(f.biomass - cost.biomass), 0, MAX_BIOMASS_STORE)
      f.traits[trait] = curLvl + 1
      f.morale = clamp(f.morale + 4, 0, 100)
      mutationsUsed++
      applied++
      recordEvent({
        kind: 'mutate_trait',
        factions: [factionId],
        text: `${f.name} evolved ${trait} to level ${f.traits[trait]}.`,
      })
    } else if (type === 'form_symbiosis') {
      if (symbiosisUsed >= 1) {
        rejected++
        continue
      }
      const targetFid = act.target
      const other = state.factions[targetFid]
      if (!other || targetFid === factionId || f.betrayalUntilTick >= state.tick) {
        rejected++
        continue
      }
      const pk = pairKey(factionId, targetFid)
      const existing = state.symbiosis[pk]
      if (existing && existing.active && existing.expiresTick >= state.tick) {
        // Renew existing pact
        existing.expiresTick = state.tick + 10
        symbiosisUsed++
        applied++
        recordEvent({
          kind: 'symbiosis',
          factions: [factionId, targetFid],
          text: `${f.name} renewed symbiosis pact with ${other.name}.`,
        })
      } else if (existing && !existing.active && existing.proposer === targetFid && existing.offeredTick >= state.tick - 5) {
        // Accept pending offer -> Active symbiosis!
        state.symbiosis[pk] = {
          active: true,
          proposer: targetFid,
          offeredTick: existing.offeredTick,
          expiresTick: state.tick + 10,
        }
        f.morale = clamp(f.morale + 5, 0, 100)
        other.morale = clamp(other.morale + 5, 0, 100)
        formedSymbiosisThisTick = true
        other.mailbox.push({
          from: factionId,
          text: `Symbiosis pact accepted! Mutual regeneration & defense active.`,
          tick: state.tick,
          kind: 'symbiosis_active',
        })
        symbiosisUsed++
        applied++
        recordEvent({
          kind: 'symbiosis',
          factions: [factionId, targetFid],
          text: `${f.name} and ${other.name} formed a symbiosis pact!`,
        })
      } else {
        // Propose symbiosis
        state.symbiosis[pk] = {
          active: false,
          proposer: factionId,
          offeredTick: state.tick,
          expiresTick: state.tick + 5,
        }
        other.mailbox.push({
          from: factionId,
          text: `Proposing mutualistic symbiosis pact for shared regen & defense.`,
          tick: state.tick,
          kind: 'symbiosis_offer',
        })
        symbiosisUsed++
        applied++
        recordEvent({
          kind: 'symbiosis_offer',
          factions: [factionId, targetFid],
          text: `${f.name} proposed symbiosis to ${other.name}.`,
        })
      }
    } else if (type === 'burrow') {
      const brood = findBrood(act)
      if (!brood || actedBroods.has(brood.id)) {
        rejected++
        continue
      }
      const wantUnburrow = act.meta?.unburrow === true
      brood.burrowed = wantUnburrow ? false : true
      f.stats.burrowsUsed++
      if (brood.burrowed) {
        const bHab = habById.get(brood.habitatId)
        if (bHab && bHab.hazard >= 3) f.morale = clamp(f.morale + 2, 0, 100)
      }
      actedBroods.add(brood.id)
      applied++
      recordEvent({
        kind: 'burrow',
        habitatId: brood.habitatId,
        factions: [factionId],
        text: `${f.name} brood ${brood.id} ${brood.burrowed ? 'burrowed' : 'emerged'} at ${brood.habitatId}.`,
      })
    } else if (type === 'message') {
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

  // Evaluate same-tick Multi-Agent Synergy Combos!
  const recordCombo = (combo, habitatId, bonusText) => {
    f.stats.synergyCombos = (f.stats.synergyCombos || 0) + 1
    const ev = {
      tick: state.tick,
      kind: 'synergy_combo',
      combo,
      habitatId: habitatId || null,
      factions: [factionId],
      text: `[SYNERGY COMBO:${combo}] ${f.name} at ${habitatId || 'swarm'}: ${bonusText}`,
    }
    state.eventLog.push(ev)
    if (state.eventLog.length > 240) state.eventLog.shift()
    events.push(ev)
    state.pendingComboEvents.push(ev)
  }

  for (const hhid of huntedHabitats) {
    const hh = habById.get(hhid)
    const pairedPher = pheromoneHabitats.has(hhid) || (hh && hh.neighbors.some((nid) => pheromoneHabitats.has(nid)))
    if (pairedPher) {
      f.biomass = clamp(round1(f.biomass + 6), 0, MAX_BIOMASS_STORE)
      f.genes = clamp(round1(f.genes + 3), 0, MAX_GENES_STORE)
      f.morale = clamp(f.morale + 3, 0, 100)
      recordCombo('hunt_mark_pheromone', hhid, '+6 biomass, +3 genes, +3 morale')
    }
  }
  for (const fhid of foragedHabitats) {
    if (pheromoneHabitats.has(fhid)) {
      f.biomass = clamp(round1(f.biomass + 5), 0, MAX_BIOMASS_STORE)
      f.genes = clamp(round1(f.genes + 2), 0, MAX_GENES_STORE)
      f.morale = clamp(f.morale + 2, 0, 100)
      recordCombo('forage_mark_pheromone', fhid, '+5 biomass, +2 genes, +2 morale')
    }
  }
  if (migratedHabitats.size > 0 && spawnedHabitats.size > 0) {
    const shid = [...spawnedHabitats][0]
    const bHere = state.broods.find((b) => b.factionId === factionId && b.habitatId === shid && b.population > 0)
    if (bHere) {
      const cap = getBroodMaxPop(state, bHere)
      bHere.population = clamp(bHere.population + 3, 1, cap)
    }
    f.morale = clamp(f.morale + 3, 0, 100)
    recordCombo('migrate_spawn_brood', shid, '+3 colonization pop, +3 morale')
  }
  if (formedSymbiosisThisTick && foragedHabitats.size > 0) {
    f.biomass = clamp(round1(f.biomass + 5), 0, MAX_BIOMASS_STORE)
    f.genes = clamp(round1(f.genes + 2), 0, MAX_GENES_STORE)
    f.morale = clamp(f.morale + 3, 0, 100)
    recordCombo('symbiosis_forage', [...foragedHabitats][0], '+5 biomass, +2 genes, +3 morale')
  }

  // Clean up dead broods & refresh control
  state.broods = state.broods.filter((b) => b.population > 0)
  refreshHabitatControl(state)

  return { applied, rejected, events }
}

// ---------------------------------------------------------------------------
// Contract Function 4: stepWorld
// ---------------------------------------------------------------------------

export function stepWorld(state) {
  const tickEvents = []
  const prevSeason = state.season
  const seasonMult = SEASON_MULTIPLIERS[state.season] || SEASON_MULTIPLIERS.temperate

  // 0. Flush same-tick synergy combo events into tickEvents
  if (state.pendingComboEvents && state.pendingComboEvents.length > 0) {
    tickEvents.push(...state.pendingComboEvents)
    state.pendingComboEvents = []
  }

  // 0b. Cascading Emergent World Events
  if (state.worldEvent) {
    state.worldEvent.remainingTicks -= 1
    if (state.worldEvent.remainingTicks <= 0) {
      const endedKind = state.worldEvent.kind
      if (endedKind === 'sudden_ash_winter') {
        // Ash-Winter ends with fertile volcanic ash-bloom recovery across surface biomes!
        for (const h of state.habitats) {
          if (h.biome !== 'cavern') h.ashBoostTicks = Math.max(h.ashBoostTicks, 3)
        }
      }
      const endEv = {
        tick: state.tick,
        global: true,
        kind: 'world_event_ended',
        eventKind: endedKind,
        text: `World Event ended: ${state.worldEvent.title}.`,
      }
      tickEvents.push(endEv)
      state.worldEvent = null
    }
  }
  if (!state.worldEvent && state.worldEventSchedule && state.worldEventSchedule.length > 0) {
    const nextIdx = state.worldEventSchedule.findIndex((ev) => state.tick >= ev.triggerTick)
    if (nextIdx >= 0) {
      const sched = state.worldEventSchedule.splice(nextIdx, 1)[0]
      const tpl = ECO_WORLD_EVENTS.find((e) => e.kind === sched.kind) || ECO_WORLD_EVENTS[0]
      state.worldEvent = {
        kind: tpl.kind,
        title: tpl.title,
        description: tpl.description,
        startedTick: state.tick,
        remainingTicks: tpl.duration,
      }
      state.worldEventHistory.push({ tick: state.tick, kind: tpl.kind, title: tpl.title })
      const startEv = {
        tick: state.tick,
        global: true,
        kind: 'world_event_started',
        eventKind: tpl.kind,
        text: `[WORLD EVENT] ${tpl.title}: ${tpl.description}`,
      }
      tickEvents.push(startEv)
    }
  }

  // 1. Update each habitat: climate hazards, logistic biomass regen, ash boost, pheromone decay
  for (const h of state.habitats) {
    const spec = BIOMES[h.biome] || BIOMES.savanna

    // Compute active hazard from biome + season + active worldEvent
    let haz = spec.baseHazard
    if (state.season === 'frost') haz += spec.frostHazard
    else if (state.season === 'wildfire') haz += spec.fireHazard
    else if (state.season === 'drought') haz += Math.floor(spec.droughtDrain * 0.7)
    if (state.worldEvent?.kind === 'sudden_ash_winter' && h.biome !== 'cavern' && h.biome !== 'volcanic_vent') {
      haz += 3
    }
    h.hazard = clamp(haz, 0, 10)

    // Wildfire burns biomass & leaves ash fertilization!
    if (state.season === 'wildfire' && spec.fireHazard >= 5) {
      h.biomass = clamp(round1(h.biomass - spec.fireHazard * 1.4), 0, h.maxBiomass)
      h.ashBoostTicks = Math.max(h.ashBoostTicks, 3)
    } else if (state.season === 'drought' && spec.droughtDrain > 0) {
      h.biomass = clamp(round1(h.biomass - spec.droughtDrain * 0.9), 0, h.maxBiomass)
    }

    // Symbiosis local regeneration bonus
    let symRegenMult = 1.0
    const presentFactions = [...new Set(state.broods.filter((b) => b.habitatId === h.id && b.population > 0).map((b) => b.factionId))]
    for (let i = 0; i < presentFactions.length; i++) {
      for (let j = i + 1; j < presentFactions.length; j++) {
        if (hasActiveSymbiosis(state, presentFactions[i], presentFactions[j])) {
          symRegenMult = 1.25
        }
      }
    }

    // Logistic regeneration: slows if severely overgrazed (< 15% of maxBiomass)
    const ratio = h.biomass / Math.max(1, h.maxBiomass)
    const logisticFactor = ratio < 0.15 ? 0.45 : ratio < 0.75 ? 1.15 : 0.7
    const ashBonus = h.ashBoostTicks > 0 && state.season !== 'wildfire' ? 3.5 : 0
    if (h.ashBoostTicks > 0 && state.season !== 'wildfire') h.ashBoostTicks--

    const eventRegenMult =
      state.worldEvent?.kind === 'symbiotic_mycelial_bloom'
        ? 1.35
        : state.worldEvent?.kind === 'sudden_ash_winter' && h.biome !== 'cavern' && h.biome !== 'volcanic_vent'
          ? 0.75
          : 1.0
    const regen = h.regenRate * seasonMult.regen * logisticFactor * symRegenMult * eventRegenMult + ashBonus
    h.biomass = clamp(round1(h.biomass + regen), 0, h.maxBiomass)

    // Pheromone decay (slower in marsh & cavern)
    for (const [fid, pdata] of Object.entries(h.pheromones)) {
      const decay = h.biome === 'marsh' || h.biome === 'cavern' ? 0.5 : 1.0
      pdata.strength = round1(pdata.strength - decay)
      if (pdata.strength <= 0) delete h.pheromones[fid]
    }
  }

  // 2. Brood environmental hazards, venom attrition, overcrowding, and nest maintenance
  const habById = getHabitatMap(state)
  const popPerHabitat = new Map()
  for (const b of state.broods) {
    if (b.population <= 0) continue
    popPerHabitat.set(b.habitatId, (popPerHabitat.get(b.habitatId) || 0) + b.population)
  }

  for (const b of state.broods) {
    if (b.population <= 0) continue
    const f = state.factions[b.factionId]
    const hab = habById.get(b.habitatId)
    if (!f || !hab) continue

    // Environmental hazard damage (mitigated by burrow, armor, cavern/nest shelter)
    if (hab.hazard >= 3) {
      const armorMit = (f.traits.armor || 0) * 2
      const burrowMit = b.burrowed ? 5 : 0
      const nestMit = hab.nest?.owner === b.factionId ? hab.nest.level : 0
      const netHaz = hab.hazard - armorMit - burrowMit - nestMit
      if (netHaz > 0) {
        const loss = Math.min(b.population, Math.max(1, Math.round(netHaz * 0.65)))
        b.population = Math.max(0, b.population - loss)
        if (loss >= 2) {
          f.morale = clamp(f.morale - 4, 0, 100)
          tickEvents.push({
            tick: state.tick,
            kind: 'hazard',
            habitatId: hab.id,
            factions: [b.factionId],
            text: `${state.season} hazard at ${hab.id} claimed ${loss} pop from ${f.name}.`,
          })
        }
      }
    }

    // Venom lingering damage
    if (b.venomTicks > 0 && b.population > 0) {
      const vLoss = Math.min(b.population, Math.max(1, Math.round(1.5 - (f.traits.armor || 0) * 0.3)))
      b.population = Math.max(0, b.population - vLoss)
      b.venomTicks--
    }

    // Overcrowding starvation if habitat carrying capacity exceeded
    const carryingCap = Math.max(32, Math.round(hab.maxBiomass * 0.85))
    const totalHere = popPerHabitat.get(hab.id) || 0
    if (totalHere > carryingCap && !b.burrowed && b.population > 4) {
      const crowdLoss = Math.min(b.population - 1, Math.max(1, Math.round((totalHere - carryingCap) * 0.08)))
      b.population = Math.max(1, b.population - crowdLoss)
      f.morale = clamp(f.morale - 3, 0, 100)
    }

    // Passive small brood growth during bloom on fertile owned nests
    if (state.season === 'bloom' && hab.nest?.owner === b.factionId && hab.biomass > hab.maxBiomass * 0.45 && b.population > 0) {
      const cap = getBroodMaxPop(state, b)
      b.population = clamp(b.population + 1, 1, cap)
    }
  }

  state.broods = state.broods.filter((b) => b.population > 0)

  // 3. Symbiosis pact ticks & expiration + passive gene trickle for living species
  for (const [k, pact] of Object.entries(state.symbiosis)) {
    if (pact.expiresTick < state.tick) {
      delete state.symbiosis[k]
      continue
    }
    if (pact.active) {
      const [a, b] = k.split('|')
      const mycelialBloom = state.worldEvent?.kind === 'symbiotic_mycelial_bloom'
      const bioBonus = mycelialBloom ? 4 : 2
      const geneBonus = mycelialBloom ? 2 : 0
      if (state.factions[a]) {
        state.factions[a].stats.symbiosisTicks++
        state.factions[a].biomass = clamp(round1(state.factions[a].biomass + bioBonus), 0, MAX_BIOMASS_STORE)
        if (geneBonus) state.factions[a].genes = clamp(round1(state.factions[a].genes + geneBonus), 0, MAX_GENES_STORE)
        state.factions[a].morale = clamp(state.factions[a].morale + 1, 0, 100)
      }
      if (state.factions[b]) {
        state.factions[b].stats.symbiosisTicks++
        state.factions[b].biomass = clamp(round1(state.factions[b].biomass + bioBonus), 0, MAX_BIOMASS_STORE)
        if (geneBonus) state.factions[b].genes = clamp(round1(state.factions[b].genes + geneBonus), 0, MAX_GENES_STORE)
        state.factions[b].morale = clamp(state.factions[b].morale + 1, 0, 100)
      }
    }
  }

  for (const f of Object.values(state.factions)) {
    const alivePop = getFactionBroods(state, f.id).reduce((s, b) => s + b.population, 0)
    if (alivePop > 0) {
      // Natural evolutionary drift
      f.genes = clamp(round1(f.genes + 1), 0, MAX_GENES_STORE)
    }
    // Evaluate private Secret Agenda progress & completion
    evaluateEcoAgendaProgress(state, f)
    if (f.secretAgenda && !f.secretAgenda.completed && f.secretAgenda.progress >= f.secretAgenda.target) {
      f.secretAgenda.completed = true
      f.secretAgenda.completedTick = state.tick
      f.morale = clamp(f.morale + 8, 0, 100)
      tickEvents.push({
        tick: state.tick,
        kind: 'secret_agenda_completed',
        factions: [f.id],
        text: `Secret Agenda completed for ${f.name}: "${f.secretAgenda.title}" (+${f.secretAgenda.bonusPoints} pts)!`,
      })
    }
  }

  refreshHabitatControl(state)

  // 4. Advance tick & season
  state.tick++
  const nextSeasonInfo = getSeasonAt(state.worldSpec, state.tick)
  state.season = nextSeasonInfo.season
  state.nextSeason = nextSeasonInfo.nextSeason
  state.ticksUntilSeasonChange = nextSeasonInfo.ticksUntilChange

  if (state.season !== prevSeason) {
    const ev = {
      tick: state.tick,
      global: true,
      kind: 'season_shift',
      text: `Climate shifted from ${prevSeason} to ${state.season}!`,
    }
    state.eventLog.push(ev)
    tickEvents.push(ev)
  }

  for (const ev of tickEvents) {
    if (!state.eventLog.includes(ev)) state.eventLog.push(ev)
  }
  if (state.eventLog.length > 240) state.eventLog.splice(0, state.eventLog.length - 240)

  // Early termination if <= 1 species remains alive
  const aliveFactions = Object.keys(state.factions).filter((fid) => getFactionBroods(state, fid).length > 0)
  const done = state.tick >= state.maxTicks || aliveFactions.length <= 1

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
      speciesType: f.speciesType,
      score: s.score,
      alive: s.alive,
      population: s.population,
      biomass: s.biomass,
      territories: s.territories,
      nests: s.nests,
      traitsCount: s.traitsCount,
      morale: f.morale,
      synergyCombos: f.stats.synergyCombos || 0,
      secretAgendaCompleted: Boolean(f.secretAgenda?.completed),
      breakdown: s.breakdown,
    }
  })

  rows.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    if (b.territories !== a.territories) return b.territories - a.territories
    if (b.population !== a.population) return b.population - a.population
    return a.factionId.localeCompare(b.factionId)
  })

  const standings = rows.map((r, idx) => ({ ...r, rank: idx + 1 }))
  const winner = standings[0]
  const runnerUp = standings[1]
  const summary = winner
    ? `${winner.name} (${winner.speciesType}) won ${state.worldSpec.title} with ${winner.score} pts (${winner.territories} habitats, ${winner.population} pop, ${winner.traitsCount} traits)` +
      (runnerUp ? ` over ${runnerUp.name} (${runnerUp.score} pts).` : '.')
    : `No species survived ${state.worldSpec.title}.`

  return {
    standings,
    winnerId: winner ? winner.factionId : null,
    summary,
  }
}

// ---------------------------------------------------------------------------
// Contract Function 6: baselineCodebase
// Supports: 'weak_baseline', 'balanced', 'swarm_expand', 'apex_predator', 'adaptive_migrator'
// ---------------------------------------------------------------------------

function makeWeakDoctrine() {
  return `
const actions: ActionProposal[] = [];
const myUnits = ctx.units || [];
if (!myUnits.length) return actions;

// Weak worker call with unfocused choices
const plan = await ctx.delegate(
  'forager',
  'What should the colony do right now?',
  ['idle_wait', 'basic_forage', 'random_burrow'],
  { biomass: ctx.resources.biomass, tick: ctx.tick }
);

const first = myUnits[0];
if (plan === 'random_burrow') {
  actions.push(ctx.act('burrow', { actorId: first.id }));
} else if (plan === 'basic_forage') {
  actions.push(ctx.act('forage', { actorId: first.id }));
} else if (ctx.tick % 3 === 0) {
  actions.push(ctx.act('forage', { actorId: first.id }));
}
return actions;
`.trim()
}

function makeStrongDoctrine(style) {
  const modeTag =
    style === 'swarm_expand'
      ? 'swarm_expand'
      : style === 'apex_predator'
        ? 'apex_predator'
        : style === 'adaptive_migrator'
          ? 'adaptive_migrator'
          : 'balanced'

  return `
// Ecological Dominion Tactical Doctrine (${modeTag}) — Lotka-Volterra Carrying-Capacity & Marginal Trait-Fitness Optimization
const STYLE: string = '${modeTag}';
const actions: ActionProposal[] = [];
const units = ctx.units || [];
const nodes = ctx.nodes || [];
const enemies = ctx.visibleEnemies || [];
if (!units.length || !nodes.length) return actions;

const nodeById: Record<string, any> = {};
for (let i = 0; i < nodes.length; i++) nodeById[nodes[i].id] = nodes[i];

const season: string = ctx.extra.season || 'temperate';
const nextSeason: string = ctx.extra.nextSeason || 'unknown';
const traits: Record<string, number> = ctx.extra.traits || {};
const costs: Record<string, any> = ctx.extra.nextTraitCosts || {};
const pendingOffers: any[] = ctx.extra.pendingSymbiosisOffers || [];
const activeSym: string[] = ctx.extra.activeSymbiosis || [];
const objBiome: string = ctx.extra.objectiveBiome || 'savanna';
const bioField: any = ctx.extra.bioField || {};
const fieldHabs: Record<string, any> = bioField.habitats || {};
const fitnessMatrix: Record<string, any> = bioField.traitFitnessMatrix || {};

let biomass: number = ctx.resources.biomass || 0;
let genes: number = ctx.resources.genes || 0;

// 1) Tactical Delegation (max 2 calls per tick, near top for fast QuickJS replay!)
let forageOrder = 'lush_forage';
let queenOrder = 'expand_colony';
let huntOrder = 'opportunistic_hunt';

if (STYLE === 'apex_predator') {
  huntOrder = await ctx.delegate(
    'hunter',
    'Select predation focus for packs in contact',
    ['strike_prey', 'ambush_flank', 'hold_position'],
    { enemies: enemies.length, biomass, season }
  );
  queenOrder = await ctx.delegate(
    'brood_queen',
    'Select colony growth priority',
    ['spawn_hunters', 'evolve_predator', 'conserve_biomass'],
    { biomass, genes, units: units.length, recTrait: bioField.recommendedTrait || 'venom' }
  );
} else if (STYLE === 'swarm_expand') {
  queenOrder = await ctx.delegate(
    'brood_queen',
    'Select hive expansion posture',
    ['expand_colony', 'fortify_nests', 'conserve_biomass'],
    { units: units.length, territories: ctx.resources.territories, biomass, recTrait: bioField.recommendedTrait || 'hive_sense' }
  );
  forageOrder = await ctx.delegate(
    'forager',
    'Select swarm foraging directive',
    ['fertile_expand', 'lush_forage', 'passive_graze'],
    { season, nextSeason, biomass }
  );
} else if (STYLE === 'adaptive_migrator') {
  forageOrder = await ctx.delegate(
    'forager',
    'Select seasonal migration and foraging plan',
    ['seek_refuge', 'chase_bloom', 'lush_forage'],
    { season, nextSeason, ticksLeft: ctx.extra.ticksUntilSeasonChange }
  );
  queenOrder = await ctx.delegate(
    'brood_queen',
    'Select adaptation priority for upcoming shift',
    ['evolve_survival', 'expand_colony', 'conserve_biomass'],
    { genes, biomass, season, nextSeason, recTrait: bioField.recommendedTrait || 'armor' }
  );
} else {
  // balanced
  if (enemies.length > 0) {
    huntOrder = await ctx.delegate(
      'hunter',
      'Respond to spotted rival species',
      ['strike_prey', 'defend_territory', 'avoid_fight'],
      { enemies: enemies.length, units: units.length, biomass }
    );
  } else {
    forageOrder = await ctx.delegate(
      'forager',
      'Choose foraging balance',
      ['lush_forage', 'fertile_expand', 'passive_graze'],
      { season, biomass, nodes: nodes.length }
    );
  }
  queenOrder = await ctx.delegate(
    'brood_queen',
    'Choose colony investment',
    ['expand_colony', 'evolve_survival', 'fortify_nests'],
    { biomass, genes, units: units.length, nests: ctx.resources.nests, recTrait: bioField.recommendedTrait || 'hive_sense' }
  );
}

// 2) Evolution: Marginal Trait-Fitness Selection using bioField.traitFitnessMatrix!
const traitList = ['armor', 'speed', 'venom', 'camouflage', 'hive_sense'];
let bestTrait = '';
let bestTraitScore = -1;
for (let i = 0; i < traitList.length; i++) {
  const tr = traitList[i];
  const c = costs[tr];
  if (!c || genes < c.genes || biomass < c.biomass + 12) continue;
  const fm = fitnessMatrix[tr];
  const baseLift = fm ? Number(fm.liftPerGeneCost || 0) * 10 + Number(fm.marginalFitnessLift || 0) * 0.35 : 2;
  let styleMult = 1.0;
  if (STYLE === 'apex_predator' && (tr === 'venom' || tr === 'speed')) styleMult = 1.35;
  else if (STYLE === 'swarm_expand' && (tr === 'hive_sense' || tr === 'armor')) styleMult = 1.25;
  else if (STYLE === 'adaptive_migrator' && (tr === 'speed' || tr === 'armor')) styleMult = 1.3;
  const sc = baseLift * styleMult;
  if (sc > bestTraitScore) {
    bestTraitScore = sc;
    bestTrait = tr;
  }
}
if (bestTrait) {
  const c = costs[bestTrait];
  actions.push(ctx.act('mutate_trait', { item: bestTrait }));
  genes -= c.genes;
  biomass -= c.biomass;
}

// 3) Symbiosis diplomacy (non-predators accept & propose mutualism)
if (STYLE !== 'apex_predator') {
  if (pendingOffers.length > 0) {
    actions.push(ctx.act('form_symbiosis', { target: pendingOffers[0].fromFactionId }));
  } else if (activeSym.length === 0 && ctx.tick >= 1 && ctx.tick % 4 === 1) {
    const known: any[] = ctx.extra.knownFactions || [];
    let bestPartner = '';
    for (let i = 0; i < known.length; i++) {
      const k = known[i];
      if (k.speciesType === 'symbiotic_grazer' || k.speciesType === 'migratory_flock' || k.speciesType === 'hive_swarm') {
        bestPartner = k.id;
        break;
      }
    }
    if (!bestPartner && known.length > 0) bestPartner = known[0].id;
    if (bestPartner) actions.push(ctx.act('form_symbiosis', { target: bestPartner }));
  }
}

// Helper: danger score of a biome under current/next season
const isDangerous = (h: any): boolean => {
  if (!h) return false;
  const armor = traits.armor || 0;
  if (h.hazard >= 4 + armor * 2) return true;
  if ((nextSeason === 'wildfire' || season === 'wildfire') && (h.biome === 'canopy' || h.biome === 'savanna') && armor < 2) return true;
  if ((nextSeason === 'frost' || season === 'frost') && h.biome === 'tundra' && armor < 2) return true;
  return false;
};

// Track which habitats already have friendly units or nests
const occupiedCount: Record<string, number> = {};
for (let i = 0; i < units.length; i++) {
  const hid = units[i].habitatId;
  occupiedCount[hid] = (occupiedCount[hid] || 0) + 1;
}

// 4) Logistic-Growth Carrying-Capacity Spawning (respect bioField headroom & logisticGrowthRate!)
let spawns = 0;
const spawnCostBase = ctx.extra.spawnCostBase || 14;
const sortedUnitsForSpawn = [...units].sort((a, b) => {
  const ha = nodeById[a.habitatId];
  const hb = nodeById[b.habitatId];
  const fa = fieldHabs[a.habitatId];
  const fb = fieldHabs[b.habitatId];
  const aHasNest = ha && ha.nest && ha.nest.owner === ctx.factionId ? 1 : 0;
  const bHasNest = hb && hb.nest && hb.nest.owner === ctx.factionId ? 1 : 0;
  if (aHasNest !== bHasNest) return aHasNest - bHasNest;
  const sa = (fa ? Number(fa.logisticGrowthRate || 0) * 120 + Number(fa.headroom || 0) : 0) + (ha ? ha.biomass : 0);
  const sb = (fb ? Number(fb.logisticGrowthRate || 0) * 120 + Number(fb.headroom || 0) : 0) + (hb ? hb.biomass : 0);
  return sb - sa;
});

for (let i = 0; i < sortedUnitsForSpawn.length && spawns < 2 && actions.length < 10; i++) {
  const u = sortedUnitsForSpawn[i];
  const h = nodeById[u.habitatId];
  const fh = fieldHabs[u.habitatId];
  if (!h || isDangerous(h)) continue;
  const headroom = fh ? Number(fh.headroom ?? 20) : 20;
  if (headroom < 5) continue; // Carrying-capacity cap: avoid overcrowding starvation!
  const desiredBase = STYLE === 'swarm_expand' || queenOrder === 'expand_colony' ? 8 : 6;
  const wantAmount = Math.max(4, Math.min(desiredBase, Math.floor(headroom)));
  const needBio = Math.ceil((wantAmount / 8) * spawnCostBase) + 8;
  if (biomass >= needBio && u.population < u.maxPop - 6) {
    actions.push(ctx.act('spawn_brood', { target: u.habitatId, amount: wantAmount, meta: { upgradeNest: true } }));
    biomass -= needBio - 6;
    spawns++;
  }
}

// 5) Pheromone marking on high-value controlled nodes (up to 1/tick)
if (biomass >= 16 && actions.length < 10) {
  for (let i = 0; i < units.length; i++) {
    const h = nodeById[units[i].habitatId];
    if (!h) continue;
    const fh = fieldHabs[h.id];
    const myPher = h.pheromones && h.pheromones[ctx.factionId];
    if (!myPher || myPher.strength <= 1) {
      const enemyNear = enemies.some((e) => e.habitatId === h.id || (h.neighbors && h.neighbors.includes(e.habitatId)));
      const pKind = enemyNear ? 'danger' : (fh ? fh.sustainableYieldBand : h.biomass >= h.maxBiomass * 0.5) ? 'food' : 'territory';
      actions.push(ctx.act('mark_pheromone', { target: h.id, item: pKind }));
      biomass -= 2;
      break;
    }
  }
}

// 6) Per-brood physical action: Lotka-Volterra Hunt / Evacuate / Burrow / Logistic-Optimal Expand / Sustainable Forage
const claimedDest: Record<string, boolean> = {};
const canLunge = (traits.speed || 0) >= 1 || ctx.extra.speciesType === 'apex_pack';

for (let i = 0; i < units.length && actions.length < 12; i++) {
  const u = units[i];
  const h = nodeById[u.habitatId];
  if (!h) continue;
  const fh = fieldHabs[u.habitatId] || {};

  // Check enemies in same or adjacent habitat using Lotka-Volterra predatorPreyRatio
  let targetEnemy: any = null;
  for (let j = 0; j < enemies.length; j++) {
    const e = enemies[j];
    const same = e.habitatId === u.habitatId;
    const adj = canLunge && h.neighbors && h.neighbors.includes(e.habitatId);
    if (!same && !adj) continue;
    const lvRatio = Number(fh.predatorPreyRatio ?? 1.0);
    const advantage = STYLE === 'apex_predator' ? (u.population >= e.population * 0.62 || lvRatio >= 1.05) : (u.population >= e.population * 0.85 || lvRatio >= 1.25);
    if (advantage && (!targetEnemy || e.population < targetEnemy.population)) {
      targetEnemy = e;
    }
  }

  // Apex predator or threatened brood hunts advantageous target
  if (targetEnemy && (STYLE === 'apex_predator' || huntOrder === 'strike_prey' || targetEnemy.habitatId === u.habitatId)) {
    actions.push(ctx.act('hunt', { actorId: u.id, target: targetEnemy.id }));
    continue;
  }

  // Danger avoidance: migrate to highest-carrying-capacity safe neighbor (avoiding dangerGradient!) or burrow
  if (isDangerous(h)) {
    let safeNeighbor: any = null;
    let safeScore = -1e9;
    for (let k = 0; k < (h.neighbors || []).length; k++) {
      const nb = nodeById[h.neighbors[k]];
      if (!nb || isDangerous(nb)) continue;
      const nfh = fieldHabs[nb.id];
      const sc = nb.biomass + (nfh ? Number(nfh.headroom || 0) * 1.2 + Number(nfh.logisticGrowthRate || 0) * 80 : 0);
      if (sc > safeScore) {
        safeScore = sc;
        safeNeighbor = nb;
      }
    }
    if (safeNeighbor && biomass >= 6 && (STYLE === 'adaptive_migrator' || forageOrder === 'seek_refuge' || u.population >= 10)) {
      actions.push(ctx.act('migrate', { actorId: u.id, to: safeNeighbor.id }));
      biomass -= 5;
      claimedDest[safeNeighbor.id] = true;
      continue;
    }
    if (!u.burrowed) {
      actions.push(ctx.act('burrow', { actorId: u.id }));
      continue;
    }
  }

  // Expansion split/migrate into unowned habitat maximizing logisticGrowthRate, headroom & pheromoneGradient!
  let bestExpand: any = null;
  let bestExpandScore = -1;
  const foodBestId = fh.pheromoneGradient?.food?.bestNeighborId || null;
  for (let k = 0; k < (h.neighbors || []).length; k++) {
    const nb = nodeById[h.neighbors[k]];
    if (!nb || claimedDest[nb.id] || isDangerous(nb)) continue;
    if (nb.controller === ctx.factionId || occupiedCount[nb.id]) continue;
    const enemyOnNb = enemies.some((e) => e.habitatId === nb.id && e.population >= u.population * 0.7);
    if (enemyOnNb && STYLE !== 'apex_predator') continue;
    const nfh = fieldHabs[nb.id];
    const logisticBonus = nfh ? Number(nfh.logisticGrowthRate || 0) * 140 + Math.min(40, Number(nfh.headroom || 0) * 0.8) : 0;
    const pherPull = foodBestId === nb.id ? 14 : 0;
    const s = nb.biomass + logisticBonus + pherPull + nb.mutagen * 18 + (nb.biome === objBiome ? 24 : 0) + (nb.ashBoostTicks > 0 ? 22 : 0) - nb.hazard * 10;
    if (s > bestExpandScore) {
      bestExpandScore = s;
      bestExpand = nb;
    }
  }

  const splitThreshold = STYLE === 'swarm_expand' ? 12 : STYLE === 'adaptive_migrator' ? 13 : 15;
  if (bestExpand && u.population >= splitThreshold && biomass >= 8 && units.length < 9) {
    const sendAmt = Math.max(6, Math.floor(u.population * 0.45));
    actions.push(ctx.act('migrate', { actorId: u.id, to: bestExpand.id, amount: sendAmt }));
    biomass -= 5;
    claimedDest[bestExpand.id] = true;
    continue;
  }

  // Avoid crashing logistic growth curve below sustainable yield (<25% biomass) or overcrowding (headroom < 0)
  const overgrazedOrCrowded = (fh.biomassUtilization !== undefined ? fh.biomassUtilization < 0.24 : h.biomass < h.maxBiomass * 0.24) || (fh.headroom !== undefined && fh.headroom < 0);
  if (overgrazedOrCrowded && biomass >= 6) {
    let richNb: any = null;
    let richScore = -1e9;
    for (let k = 0; k < (h.neighbors || []).length; k++) {
      const nb = nodeById[h.neighbors[k]];
      if (!nb || isDangerous(nb) || nb.biomass <= h.biomass + 14) continue;
      const nfh = fieldHabs[nb.id];
      const sc = nb.biomass + (nfh ? Number(nfh.logisticGrowthRate || 0) * 120 + Number(nfh.headroom || 0) : 0);
      if (sc > richScore) {
        richScore = sc;
        richNb = nb;
      }
    }
    if (richNb) {
      actions.push(ctx.act('migrate', { actorId: u.id, to: richNb.id }));
      biomass -= 5;
      claimedDest[richNb.id] = true;
      continue;
    }
  }

  // Otherwise forage sustainably (or emerge if safe)
  if (u.burrowed && !isDangerous(h)) {
    actions.push(ctx.act('burrow', { actorId: u.id, meta: { unburrow: true } }));
  } else if (h.biomass >= 2) {
    actions.push(ctx.act('forage', { actorId: u.id }));
  }
}

return actions;
`.trim()
}

export function baselineCodebase(worldSpec, factionId, style = 'balanced') {
  const normalizedStyle = ['weak_baseline', 'balanced', 'swarm_expand', 'apex_predator', 'adaptive_migrator'].includes(style)
    ? style
    : 'balanced'

  if (normalizedStyle === 'weak_baseline') {
    return {
      doctrine: makeWeakDoctrine(),
      directives: {
        forager: 'Sometimes wait around. Maybe forage or burrow randomly without urgency.',
        hunter: 'Avoid combat unless forced.',
        brood_queen: 'Wait and hold reserves without expanding.',
      },
      strategy: `# Weak Baseline (${factionId})\nPassive minimal species logic used as a calibration floor.\n`,
    }
  }

  const directivesByStyle = {
    balanced: {
      forager: 'Prioritize lush_forage and fertile_expand across safe habitats. Avoid passive_graze when biomass is abundant.',
      hunter: 'Prioritize strike_prey against weaker adjacent rivals and defend_territory around nests. Avoid avoid_fight when stronger.',
      brood_queen: 'Prioritize expand_colony and evolve_survival mutations before frost or wildfire. Focus fortify_nests on key biomes.',
    },
    swarm_expand: {
      forager: 'Prioritize fertile_expand and lush_forage into unclaimed biomes. Never pick passive_graze.',
      hunter: 'Prioritize defend_territory and strike_prey only when outnumbering rivals.',
      brood_queen: 'Always prioritize expand_colony and fortify_nests across every controlled habitat. Avoid conserve_biomass.',
    },
    apex_predator: {
      forager: 'Prioritize lush_forage near prey trails to fuel hunts.',
      hunter: 'Always prioritize strike_prey and ambush_flank against rival broods. Never hold_position when prey is visible.',
      brood_queen: 'Prioritize spawn_hunters and evolve_predator traits like venom and speed. Avoid conserve_biomass.',
    },
    adaptive_migrator: {
      forager: 'Prioritize seek_refuge before wildfire or frost and chase_bloom in fertile seasons. Prefer lush_forage in safe pockets.',
      hunter: 'Prioritize ambush_flank on isolated rivals while protecting mobile broods.',
      brood_queen: 'Prioritize evolve_survival speed and armor, then expand_colony into refuges. Avoid conserve_biomass.',
    },
  }

  const strategyNotes = {
    balanced: `Balanced multi-species doctrine for ${worldSpec.title}: combines sustainable foraging, proactive nest building, season-aware mutations, symbiosis diplomacy, and opportunistic defense.`,
    swarm_expand: `Hive expansion doctrine for ${worldSpec.title}: splits broods aggressively to claim habitats, builds upgraded nests, marks food/territory pheromones, and scales hive_sense + armor.`,
    apex_predator: `Apex predation doctrine for ${worldSpec.title}: hunts weaker rivals in range, evolves venom + speed + camouflage, and converts harvested prey biomass into larger hunter packs.`,
    adaptive_migrator: `Nomadic seasonal doctrine for ${worldSpec.title}: reads seasonal forecasts early, evacuates wildfire/frost zones into caverns/vents/marshes, exploits ash blooms, and evolves speed + armor.`,
  }

  return {
    doctrine: makeStrongDoctrine(normalizedStyle),
    directives: directivesByStyle[normalizedStyle],
    strategy: `# ${normalizedStyle} Doctrine (${factionId} — ${worldSpec.id})\n${strategyNotes[normalizedStyle]}\n`,
  }
}
