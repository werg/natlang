// Engine Family #4: Colony Frontier — Competing Expedition Colonies on Hostile Alien & Subterranean Worlds.
// Implements the unified 120-World Competitive Multi-Agent Self-Play Arena Contract.

import { hashString } from '../core/contract.mjs'

export const FAMILY_ID = 'colony-frontier'

export const FAMILY_META = {
  id: FAMILY_ID,
  title: 'Colony Frontier',
  genre: 'Sci-Fi Frontier Survival, Extraction, Trade & Asymmetric Raiding',
  description:
    'Rival expedition colonies carve power grids, oxygen biodomes, automated turret nets, and drone fleets across fog-shrouded alien and subterranean worlds wracked by storms, quakes, and indigenous wildlife swarms.',
  mechanics: [
    'fog-of-war-surveying',
    'extractable-veins',
    'power-grid-management',
    'oxygen-heat-survival',
    'environmental-storms-and-quakes',
    'indigenous-wildlife-swarms',
    'drone-fleet-specialization',
    'automated-turret-defense',
    'inter-colony-trade-and-raiding',
    'alien-relic-extraction',
  ],
  roles: ['foreman', 'defense_ai', 'surveyor'],
}

// Charter archetypes for competing expedition colonies
const CHARTERS = {
  deep_core_miners: {
    id: 'deep_core_miners',
    label: 'Deep-Core Miners',
    personality:
      'Industrial subterranean drillers focused on heavy titanium extraction, geothermal reactors, and fortified mining hubs.',
    mineTitaniumMult: 1.25,
    mineCrystalMult: 1.0,
    mineBiomassMult: 0.95,
    reactorGeoBonus: 1.2,
    habitatCostMult: 1.0,
    oxygenEfficiency: 1.0,
    raidPowerMult: 1.05,
    turretPowerMult: 1.05,
    shieldCostMult: 1.0,
    salvageMult: 1.05,
    surveyBonus: 0,
  },
  bio_terraforming: {
    id: 'bio_terraforming',
    label: 'Bio-Terraforming Guild',
    personality:
      'Ecological colonists specializing in closed-loop biomass biodomes, oxygen surpluses, storm resilience, and mutually profitable barter.',
    mineTitaniumMult: 0.95,
    mineCrystalMult: 1.0,
    mineBiomassMult: 1.3,
    reactorGeoBonus: 1.0,
    habitatCostMult: 0.82,
    oxygenEfficiency: 1.25,
    raidPowerMult: 0.92,
    turretPowerMult: 1.0,
    shieldCostMult: 0.9,
    salvageMult: 1.0,
    surveyBonus: 1,
  },
  militant_salvagers: {
    id: 'militant_salvagers',
    label: 'Militant Salvagers',
    personality:
      'Hardened frontier mercenaries who clear wildlife nests, erect lethal turret grids, and raid lightly guarded rival outposts for salvage and relics.',
    mineTitaniumMult: 1.0,
    mineCrystalMult: 0.95,
    mineBiomassMult: 0.95,
    reactorGeoBonus: 1.0,
    habitatCostMult: 1.05,
    oxygenEfficiency: 0.95,
    raidPowerMult: 1.25,
    turretPowerMult: 1.18,
    shieldCostMult: 1.05,
    salvageMult: 1.3,
    surveyBonus: 0,
  },
  solar_technocrats: {
    id: 'solar_technocrats',
    label: 'Solar Technocrats',
    personality:
      'High-tech surveyors optimizing crystal harvesting, high-output reactors, storm-shield networks, and rapid alien relic recovery.',
    mineTitaniumMult: 0.98,
    mineCrystalMult: 1.25,
    mineBiomassMult: 1.0,
    reactorGeoBonus: 1.15,
    habitatCostMult: 1.0,
    oxygenEfficiency: 1.05,
    raidPowerMult: 1.0,
    turretPowerMult: 1.05,
    shieldCostMult: 0.78,
    salvageMult: 1.0,
    surveyBonus: 2,
  },
}

function makeFaction(id, name, charter, style) {
  const ch = CHARTERS[charter] || CHARTERS.deep_core_miners
  return {
    id,
    name,
    charter: ch.id,
    charterLabel: ch.label,
    personality: ch.personality,
    style,
  }
}

export const WORLDS = [
  {
    id: 'col-01-kepler-ashfall',
    split: 'train',
    title: 'Kepler Ashfall Basin',
    story:
      'A volcanically hyperactive super-Earth where geothermal vents pour free power, but choking silicate ash-storms starve unshielded biodomes of oxygen.',
    objective: 'Establish a self-sustaining colony, outlast ash-storms, and lead in prosperity, relics, and sector control.',
    maxTicks: 34,
    biome: 'volcanic_ash',
    sectorCount: 18,
    hazardProfile: {
      kind: 'ash_storm',
      label: 'Silicate Ash-Storm',
      cadence: 8,
      duration: 2,
      severity: 0.7,
      heatDelta: -4,
      oxygenDelta: -9,
      structureDmg: 1,
    },
    wildlifeProfile: {
      species: 'Pyro-Carapace Swarm',
      density: 0.35,
      baseStrength: 10,
      aggression: 0.32,
    },
    resourceRichness: { titanium: 1.2, crystal: 1.0, geothermal: 1.35, biomass: 0.75 },
    relicCount: 5,
    scoringWeights: { prosperity: 1.0, relics: 1.1, dominance: 1.0, survival: 1.1 },
    factions: [
      makeFaction('iron_bore', 'Iron Bore Syndicate', 'deep_core_miners', 'industrial'),
      makeFaction('verdant_arc', 'Verdant Arc Guild', 'bio_terraforming', 'eco_fortress'),
      makeFaction('helios_array', 'Helios Array Collective', 'solar_technocrats', 'balanced'),
    ],
  },
  {
    id: 'col-02-cryo-europa-rift',
    split: 'train',
    title: 'Cryo-Europa Trench',
    story:
      'Four expeditions descend into a sub-glacial rift beneath kilometer-thick ice. Cryo-blizzards strip thermal reserves mercilessly from poorly powered grids.',
    objective: 'Hold thermal stability through sub-zero blizzards while harvesting deep crystal veins and ancient ice-locked relics.',
    maxTicks: 36,
    biome: 'cryo_trench',
    sectorCount: 20,
    hazardProfile: {
      kind: 'cryo_blizzard',
      label: 'Cryo-Blizzard',
      cadence: 7,
      duration: 2,
      severity: 0.85,
      heatDelta: -18,
      oxygenDelta: -4,
      structureDmg: 1,
    },
    wildlifeProfile: {
      species: 'Glacial Wyrm Brood',
      density: 0.35,
      baseStrength: 11,
      aggression: 0.3,
    },
    resourceRichness: { titanium: 0.95, crystal: 1.35, geothermal: 1.15, biomass: 0.8 },
    relicCount: 6,
    scoringWeights: { prosperity: 1.0, relics: 1.15, dominance: 0.95, survival: 1.25 },
    factions: [
      makeFaction('frost_drill', 'Frost-Drill Consortium', 'deep_core_miners', 'industrial'),
      makeFaction('glacier_bloom', 'Glacier Bloom Compact', 'bio_terraforming', 'eco_fortress'),
      makeFaction('whiteout_raiders', 'Whiteout Salvage Corps', 'militant_salvagers', 'raider'),
      makeFaction('prism_optics', 'Prism Optics Directorate', 'solar_technocrats', 'balanced'),
    ],
  },
  {
    id: 'col-03-abyssal-mycelium',
    split: 'train',
    title: 'Abyssal Mycelium Caverns',
    story:
      'Bioluminescent subterranean caves choke with rich alien biomass and buried precursor vaults, defended by aggressive fungal swarms and toxic spore tides.',
    objective: 'Exploit abundant biomass, purge or outlast fungal swarms, and claim buried precursor relics.',
    maxTicks: 34,
    biome: 'fungal_cavern',
    sectorCount: 18,
    hazardProfile: {
      kind: 'spore_tide',
      label: 'Corrosive Spore Tide',
      cadence: 8,
      duration: 2,
      severity: 0.72,
      heatDelta: -6,
      oxygenDelta: -11,
      structureDmg: 1,
    },
    wildlifeProfile: {
      species: 'Mycelial Stalker Hive',
      density: 0.5,
      baseStrength: 13,
      aggression: 0.45,
    },
    resourceRichness: { titanium: 0.9, crystal: 1.05, geothermal: 0.9, biomass: 1.45 },
    relicCount: 6,
    scoringWeights: { prosperity: 1.05, relics: 1.2, dominance: 0.95, survival: 1.05 },
    factions: [
      makeFaction('spore_shapers', 'Spore-Shapers Guild', 'bio_terraforming', 'eco_fortress'),
      makeFaction('chitin_reavers', 'Chitin Reaver Wing', 'militant_salvagers', 'raider'),
      makeFaction('lumen_grid', 'Lumen Grid Technocrats', 'solar_technocrats', 'balanced'),
    ],
  },
  {
    id: 'col-04-iron-caldera',
    split: 'train',
    title: 'Iron Caldera Proving Belt',
    story:
      'A metal-rich impact caldera shaken by relentless tectonic quakes. Crystal is scarce, turning trade pacts and border raids over high-yield belts into knife-edge contests.',
    objective: 'Dominate the industrial crater belt, survive tectonic quakes, and out-produce rival expeditions.',
    maxTicks: 36,
    biome: 'tectonic_crater',
    sectorCount: 20,
    hazardProfile: {
      kind: 'seismic_quake',
      label: 'Tectonic Quake',
      cadence: 7,
      duration: 1,
      severity: 0.9,
      heatDelta: -8,
      oxygenDelta: -5,
      structureDmg: 2,
    },
    wildlifeProfile: {
      species: 'Ferro-Beetle Pack',
      density: 0.3,
      baseStrength: 11,
      aggression: 0.3,
    },
    resourceRichness: { titanium: 1.45, crystal: 0.78, geothermal: 1.1, biomass: 0.9 },
    relicCount: 5,
    scoringWeights: { prosperity: 1.0, relics: 0.95, dominance: 1.3, survival: 1.0 },
    factions: [
      makeFaction('anvil_core', 'Anvil Core Miners', 'deep_core_miners', 'industrial'),
      makeFaction('slag_jackals', 'Slag Jackal Salvagers', 'militant_salvagers', 'raider'),
      makeFaction('terradome_union', 'Terradome Union', 'bio_terraforming', 'balanced'),
      makeFaction('arc_foundry', 'Arc Foundry Technocrats', 'solar_technocrats', 'industrial'),
    ],
  },
  {
    id: 'col-05-helios-dustbowl',
    split: 'train',
    title: 'Helios Terminator Expanse',
    story:
      'Straddling the twilight band of a tidally locked desert world, colonies race to survey ancient obelisks before ion storms fry exposed power grids.',
    objective: 'Survey the frontier swiftly, shield against ion storms, and lead in relic recovery and prosperity.',
    maxTicks: 32,
    biome: 'arid_terminator',
    sectorCount: 16,
    hazardProfile: {
      kind: 'ion_storm',
      label: 'Solar Ion Storm',
      cadence: 7,
      duration: 2,
      severity: 0.8,
      heatDelta: -10,
      oxygenDelta: -6,
      structureDmg: 1,
    },
    wildlifeProfile: {
      species: 'Dune Skitterer Swarm',
      density: 0.35,
      baseStrength: 9,
      aggression: 0.34,
    },
    resourceRichness: { titanium: 1.0, crystal: 1.25, geothermal: 1.0, biomass: 0.78 },
    relicCount: 6,
    scoringWeights: { prosperity: 1.0, relics: 1.3, dominance: 1.0, survival: 1.0 },
    factions: [
      makeFaction('sun_spear', 'Sun-Spear Technocrats', 'solar_technocrats', 'balanced'),
      makeFaction('dust_barons', 'Dust Baron Salvagers', 'militant_salvagers', 'raider'),
      makeFaction('oasis_seed', 'Oasis Seed Guild', 'bio_terraforming', 'eco_fortress'),
    ],
  },
  {
    id: 'col-06-obsidian-tunnels',
    split: 'train',
    title: 'Obsidian Vault Labyrinth',
    story:
      'Twenty-two interlocked magma tubes form tight subterranean chokepoints guarding pristine crystal vaults and seismic fault lines.',
    objective: 'Fortify key tunnel chokepoints with turrets and reactors while extracting deep-core crystal and relics.',
    maxTicks: 38,
    biome: 'obsidian_labyrinth',
    sectorCount: 22,
    hazardProfile: {
      kind: 'seismic_quake',
      label: 'Deep-Fault Tremor',
      cadence: 8,
      duration: 1,
      severity: 0.88,
      heatDelta: -7,
      oxygenDelta: -6,
      structureDmg: 2,
    },
    wildlifeProfile: {
      species: 'Obsidian Crawler Swarm',
      density: 0.4,
      baseStrength: 13,
      aggression: 0.38,
    },
    resourceRichness: { titanium: 1.15, crystal: 1.3, geothermal: 1.25, biomass: 0.75 },
    relicCount: 7,
    scoringWeights: { prosperity: 0.95, relics: 1.2, dominance: 1.25, survival: 1.0 },
    factions: [
      makeFaction('basalt_pick', 'Basalt Pick Miners', 'deep_core_miners', 'industrial'),
      makeFaction('vault_wolves', 'Vault Wolf Salvagers', 'militant_salvagers', 'raider'),
      makeFaction('quartz_synod', 'Quartz Synod', 'solar_technocrats', 'balanced'),
      makeFaction('lichen_ward', 'Lichen Ward Terraforming', 'bio_terraforming', 'eco_fortress'),
    ],
  },
  {
    id: 'col-07-acidic-archipelago',
    split: 'train',
    title: 'Sulfur Acidic Plateaus',
    story:
      'High plateaus rising above sulfuric seas yield rich geothermal vents and titanium seams, but corrosive acid squalls eat unshielded domes.',
    objective: 'Maintain shielded habitats and thriving trade or dominance across corrosive frontier plateaus.',
    maxTicks: 34,
    biome: 'acid_plateau',
    sectorCount: 18,
    hazardProfile: {
      kind: 'acid_squall',
      label: 'Sulfuric Acid Squall',
      cadence: 7,
      duration: 2,
      severity: 0.82,
      heatDelta: -9,
      oxygenDelta: -8,
      structureDmg: 2,
    },
    wildlifeProfile: {
      species: 'Acid-Spitter Clutch',
      density: 0.38,
      baseStrength: 11,
      aggression: 0.36,
    },
    resourceRichness: { titanium: 1.2, crystal: 1.0, geothermal: 1.3, biomass: 0.85 },
    relicCount: 5,
    scoringWeights: { prosperity: 1.1, relics: 1.0, dominance: 1.0, survival: 1.2 },
    factions: [
      makeFaction('alkali_bloom', 'Alkali Bloom Guild', 'bio_terraforming', 'eco_fortress'),
      makeFaction('vent_forgers', 'Vent Forger Miners', 'deep_core_miners', 'industrial'),
      makeFaction('corrosive_corsairs', 'Acid Corsair Salvagers', 'militant_salvagers', 'raider'),
    ],
  },
  {
    id: 'col-08-shattered-monolith',
    split: 'train',
    title: 'Shattered Monolith Belt',
    story:
      'A sprawling 24-sector alien megastructure littered with recoverable relics and patrolled by aggressive biomechanical swarms.',
    objective: 'Mount rapid survey-and-extraction expeditions into the relic-rich core while defending gains from rival raids.',
    maxTicks: 40,
    biome: 'alien_monolith',
    sectorCount: 24,
    hazardProfile: {
      kind: 'grav_shear',
      label: 'Gravitational Shear Wave',
      cadence: 9,
      duration: 1,
      severity: 0.78,
      heatDelta: -11,
      oxygenDelta: -7,
      structureDmg: 1,
    },
    wildlifeProfile: {
      species: 'Monolith Sentinel Swarm',
      density: 0.45,
      baseStrength: 14,
      aggression: 0.42,
    },
    resourceRichness: { titanium: 1.05, crystal: 1.35, geothermal: 1.0, biomass: 0.9 },
    relicCount: 11,
    scoringWeights: { prosperity: 0.9, relics: 1.55, dominance: 1.1, survival: 0.95 },
    factions: [
      makeFaction('relic_seekers', 'Relic Seeker Technocrats', 'solar_technocrats', 'balanced'),
      makeFaction('breach_raiders', 'Breach Raider Corps', 'militant_salvagers', 'raider'),
      makeFaction('core_excavators', 'Core Excavator Union', 'deep_core_miners', 'industrial'),
      makeFaction('biosphere_keepers', 'Biosphere Keepers', 'bio_terraforming', 'eco_fortress'),
    ],
  },
  {
    id: 'col-09-permafrost-hollow',
    split: 'train',
    title: 'Permafrost Hollow',
    story:
      'A lightless frozen cavern where both heat and oxygen evaporate quickly. Scarce geothermal vents force desperate trade deals or brutal seizures.',
    objective: 'Secure geothermal heating and biomass oxygen loops through smart expansion, trade, or raids.',
    maxTicks: 36,
    biome: 'frozen_cavern',
    sectorCount: 20,
    hazardProfile: {
      kind: 'cryo_blizzard',
      label: 'Katabatic Freeze Surge',
      cadence: 6,
      duration: 2,
      severity: 0.9,
      heatDelta: -20,
      oxygenDelta: -8,
      structureDmg: 1,
    },
    wildlifeProfile: {
      species: 'Frost-Maw Pack',
      density: 0.36,
      baseStrength: 12,
      aggression: 0.36,
    },
    resourceRichness: { titanium: 1.05, crystal: 1.1, geothermal: 0.85, biomass: 0.85 },
    relicCount: 6,
    scoringWeights: { prosperity: 1.15, relics: 1.05, dominance: 0.95, survival: 1.35 },
    factions: [
      makeFaction('hearth_drills', 'Hearth-Drill Miners', 'deep_core_miners', 'industrial'),
      makeFaction('moss_haven', 'Moss Haven Guild', 'bio_terraforming', 'eco_fortress'),
      makeFaction('rime_corsairs', 'Rime Corsair Salvagers', 'militant_salvagers', 'raider'),
      makeFaction('aurora_relay', 'Aurora Relay Technocrats', 'solar_technocrats', 'balanced'),
    ],
  },
  {
    id: 'col-10-stormspire-ridge',
    split: 'train',
    title: 'Stormspire Ridge',
    story:
      'High-altitude crystal spires draw ferocious electromagnetic super-storms every few ticks, shattering any grid without proactive shielding.',
    objective: 'Keep power grids online through relentless electromagnetic storms while seizing storm-charged crystal sectors.',
    maxTicks: 36,
    biome: 'storm_ridge',
    sectorCount: 22,
    hazardProfile: {
      kind: 'emp_superstorm',
      label: 'Electromagnetic Super-Storm',
      cadence: 6,
      duration: 2,
      severity: 0.92,
      heatDelta: -12,
      oxygenDelta: -7,
      structureDmg: 2,
    },
    wildlifeProfile: {
      species: 'Volt-Mantis Flock',
      density: 0.38,
      baseStrength: 12,
      aggression: 0.35,
    },
    resourceRichness: { titanium: 1.0, crystal: 1.4, geothermal: 1.2, biomass: 0.85 },
    relicCount: 7,
    scoringWeights: { prosperity: 1.05, relics: 1.1, dominance: 1.1, survival: 1.3 },
    factions: [
      makeFaction('faraday_tech', 'Faraday Grid Technocrats', 'solar_technocrats', 'balanced'),
      makeFaction('thunder_miners', 'Thunder-Shaft Miners', 'deep_core_miners', 'industrial'),
      makeFaction('gale_vultures', 'Gale Vulture Salvagers', 'militant_salvagers', 'raider'),
      makeFaction('canopy_shield', 'Canopy Shield Guild', 'bio_terraforming', 'eco_fortress'),
    ],
  },
  {
    id: 'col-11-frontier-proving-ground',
    split: 'sanity',
    title: 'Aurelia Frontier Valley',
    story:
      'A symmetric 16-sector frontier valley with balanced veins, predictable dust-storms, modest wildlife, and a contested central relic vault.',
    objective: 'Out-survey, out-build, and out-score rival colonies on a balanced frontier benchmark.',
    maxTicks: 30,
    biome: 'temperate_frontier',
    sectorCount: 16,
    hazardProfile: {
      kind: 'dust_storm',
      label: 'Frontier Dust-Storm',
      cadence: 8,
      duration: 2,
      severity: 0.65,
      heatDelta: -10,
      oxygenDelta: -6,
      structureDmg: 1,
    },
    wildlifeProfile: {
      species: 'Ridge Hound Pack',
      density: 0.32,
      baseStrength: 9,
      aggression: 0.28,
    },
    resourceRichness: { titanium: 1.1, crystal: 1.1, geothermal: 1.1, biomass: 1.1 },
    relicCount: 5,
    scoringWeights: { prosperity: 1.0, relics: 1.15, dominance: 1.0, survival: 1.0 },
    factions: [
      makeFaction('pioneer_core', 'Pioneer Core Miners', 'deep_core_miners', 'industrial'),
      makeFaction('terra_nova', 'Terra Nova Guild', 'bio_terraforming', 'eco_fortress'),
      makeFaction('vanguard_ray', 'Vanguard Ray Technocrats', 'solar_technocrats', 'balanced'),
    ],
  },
  {
    id: 'col-12-eclipse-singularity-vault',
    split: 'holdout',
    title: 'Eclipse Singularity Vault',
    story:
      'A perilous 24-sector subterranean vault on a rogue moon locked in periodic stellar eclipse: crushing freezes, void-chitin swarms, asymmetric scarce veins, and priceless relics.',
    objective: 'Survive extreme eclipse cycles, adapt to asymmetric frontier resources, and secure the highest combined expedition rating.',
    maxTicks: 40,
    biome: 'eclipse_vault',
    sectorCount: 24,
    hazardProfile: {
      kind: 'eclipse_freeze',
      label: 'Eclipse Freeze & Tremor',
      cadence: 7,
      duration: 2,
      severity: 0.95,
      heatDelta: -19,
      oxygenDelta: -9,
      structureDmg: 2,
    },
    wildlifeProfile: {
      species: 'Void-Chitin Swarm',
      density: 0.46,
      baseStrength: 15,
      aggression: 0.44,
    },
    resourceRichness: { titanium: 1.05, crystal: 1.3, geothermal: 1.05, biomass: 0.85 },
    relicCount: 10,
    scoringWeights: { prosperity: 1.05, relics: 1.35, dominance: 1.15, survival: 1.25 },
    factions: [
      makeFaction('umbral_drills', 'Umbral Drill Syndicate', 'deep_core_miners', 'industrial'),
      makeFaction('solstice_bloom', 'Solstice Bloom Guild', 'bio_terraforming', 'eco_fortress'),
      makeFaction('eclipse_reapers', 'Eclipse Reaper Salvagers', 'militant_salvagers', 'raider'),
      makeFaction('zenith_beacon', 'Zenith Beacon Technocrats', 'solar_technocrats', 'balanced'),
    ],
  },
]

// Pure JSON-serializable deterministic PRNG step on state.rngState
function nextRand(state) {
  let a = ((state.rngState ?? 1) + 0x6d2b79f5) >>> 0
  state.rngState = a
  let t = a
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

function randInt(state, min, max) {
  return min + Math.floor(nextRand(state) * (max - min + 1))
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v
}

function round1(v) {
  return Math.round(v * 10) / 10
}

const TERRAIN_BY_ZONE = {
  rim: ['crater', 'ridge', 'ice_trench', 'fungal_basin'],
  belt: ['cavern', 'vent', 'ridge', 'fungal_basin', 'crater'],
  core: ['relic_vault', 'vent', 'cavern'],
}

const SECTOR_PREFIXES = {
  crater: ['Basalt Crater', 'Impact Rim', 'Iron Basin', 'Ash Caldera'],
  cavern: ['Obsidian Cavern', 'Crystal Hollow', 'Echo Tunnel', 'Deep Gallery'],
  ridge: ['Spire Ridge', 'Fracture Crest', 'Wind Scarp', 'Shatter Spine'],
  vent: ['Magma Vent', 'Thermal Rift', 'Sulfur Geyser', 'Steam Fissure'],
  fungal_basin: ['Spore Basin', 'Mycelial Glen', 'Lichen Sump', 'Bio Sink'],
  ice_trench: ['Cryo Trench', 'Glacial Shelf', 'Rime Gorge', 'Frost Chasm'],
  relic_vault: ['Precursor Vault', 'Monolith Sanctum', 'Obelisk Chamber', 'Core Reliquary'],
}

// Build a deterministic, connected 16-24 sector map with concentric rings (rim -> belt -> core)
function generateSectors(state, worldSpec) {
  const n = clamp(worldSpec.sectorCount || 18, 16, 24)
  const fCount = worldSpec.factions.length
  const coreCount = Math.max(3, Math.min(4, Math.floor(n / 5)))
  const rimCount = Math.max(fCount * 2, Math.floor((n - coreCount) * 0.5))
  const beltCount = n - rimCount - coreCount

  const rich = worldSpec.resourceRichness || { titanium: 1, crystal: 1, geothermal: 1, biomass: 1 }
  const wp = worldSpec.wildlifeProfile || { species: 'Alien Swarm', density: 0.35, baseStrength: 10, aggression: 0.3 }

  const sectors = []
  const makeZone = (count, zone, radius, startIdx) => {
    for (let i = 0; i < count; i++) {
      const idx = startIdx + i
      const angle = (2 * Math.PI * i) / count + (zone === 'belt' ? Math.PI / count : 0)
      const x = round1(Math.cos(angle) * radius)
      const y = round1(Math.sin(angle) * radius)
      const tPool = TERRAIN_BY_ZONE[zone]
      const terrain = zone === 'core' && i < 2 ? 'relic_vault' : tPool[randInt(state, 0, tPool.length - 1)]
      const names = SECTOR_PREFIXES[terrain] || ['Frontier Sector']
      const name = `${names[idx % names.length]} ${String(idx + 1).padStart(2, '0')}`

      const zoneMult = zone === 'core' ? 1.45 : zone === 'belt' ? 1.18 : 0.92
      const titanium = Math.round((32 + randInt(state, 10, 42)) * zoneMult * (rich.titanium ?? 1) * (terrain === 'crater' || terrain === 'ridge' ? 1.25 : 1))
      const crystal = Math.round((20 + randInt(state, 8, 34)) * zoneMult * (rich.crystal ?? 1) * (terrain === 'cavern' || terrain === 'relic_vault' || terrain === 'ice_trench' ? 1.3 : 1))
      const geothermal = clamp(
        Math.round((2 + randInt(state, 1, 5)) * (rich.geothermal ?? 1) * (terrain === 'vent' ? 1.6 : zone === 'core' ? 1.25 : 1)),
        1,
        10,
      )
      const biomass = Math.round((18 + randInt(state, 8, 28)) * (rich.biomass ?? 1) * (terrain === 'fungal_basin' ? 1.45 : 1))

      const hasWildlife = zone !== 'rim' && nextRand(state) < (zone === 'core' ? wp.density + 0.28 : wp.density + 0.08)
      const wildStr = hasWildlife ? Math.round((wp.baseStrength || 10) * (zone === 'core' ? 1.3 : 1.0) + randInt(state, -2, 4)) : 0

      sectors.push({
        id: `S${idx}`,
        index: idx,
        name,
        zone,
        terrain,
        x,
        y,
        neighbors: [],
        veins: {
          titanium: Math.max(0, titanium),
          crystal: Math.max(0, crystal),
          geothermal: Math.max(0, geothermal),
          biomass: Math.max(0, biomass),
        },
        relics: 0,
        hazardLevel: round1(clamp((zone === 'rim' ? 0.55 : zone === 'belt' ? 0.72 : 0.85) + (nextRand(state) - 0.5) * 0.25, 0.25, 1.0)),
        owner: null,
        structures: { reactors: 0, habitats: 0, turrets: 0, shieldTicks: 0 },
        wildlife: {
          strength: wildStr,
          aggression: round1(wp.aggression || 0.32),
          species: wp.species || 'Hostile Swarm',
        },
        surveyedBy: {},
        lastSeenBy: {},
      })
    }
  }

  makeZone(rimCount, 'rim', 10, 0)
  makeZone(beltCount, 'belt', 6, rimCount)
  makeZone(coreCount, 'core', 2.4, rimCount + beltCount)

  const link = (a, b) => {
    if (a === b) return
    const sa = sectors[a]
    const sb = sectors[b]
    if (!sa || !sb) return
    if (!sa.neighbors.includes(sb.id)) sa.neighbors.push(sb.id)
    if (!sb.neighbors.includes(sa.id)) sb.neighbors.push(sa.id)
  }

  // Ring edges within each concentric ring
  for (let i = 0; i < rimCount; i++) link(i, (i + 1) % rimCount)
  for (let i = 0; i < beltCount; i++) link(rimCount + i, rimCount + ((i + 1) % beltCount))
  for (let i = 0; i < coreCount; i++) link(rimCount + beltCount + i, rimCount + beltCount + ((i + 1) % coreCount))

  // Spokes from rim -> belt (each rim sector connects to nearest 1-2 belt sectors)
  for (let i = 0; i < rimCount; i++) {
    const b1 = rimCount + Math.floor((i * beltCount) / rimCount)
    const b2 = rimCount + ((Math.floor((i * beltCount) / rimCount) + 1) % beltCount)
    link(i, b1)
    if (i % 2 === 0) link(i, b2)
  }

  // Spokes from belt -> core
  for (let i = 0; i < beltCount; i++) {
    const c1 = rimCount + beltCount + Math.floor((i * coreCount) / beltCount)
    link(rimCount + i, c1)
  }

  // Place relics primarily in core & select belt sectors
  let remainingRelics = worldSpec.relicCount || 5
  const coreIds = sectors.filter((s) => s.zone === 'core').map((s) => s.index)
  const beltIds = sectors.filter((s) => s.zone === 'belt').map((s) => s.index)
  let cCursor = 0
  while (remainingRelics > 0) {
    if (remainingRelics > 2 || cCursor < coreIds.length) {
      const idx = coreIds[cCursor % coreIds.length]
      sectors[idx].relics += 1
      cCursor++
    } else {
      const idx = beltIds[randInt(state, 0, beltIds.length - 1)]
      sectors[idx].relics += 1
    }
    remainingRelics--
  }

  return { sectors, rimCount, beltCount, coreCount }
}

function getSector(state, sectorId) {
  if (!sectorId) return null
  return state.sectorsById[sectorId] || null
}

function getCharter(colony) {
  return CHARTERS[colony.charter] || CHARTERS.deep_core_miners
}

const COLONY_WORLD_EVENTS = [
  {
    kind: 'geothermal_surge',
    title: 'Subterranean Geothermal Surge',
    description: 'Deep tectonic vents erupt with thermal energy (+20% reactor power, +4 heat/tick) and crystallize fresh mineral blooms across inner sectors.',
    duration: 3,
  },
  {
    kind: 'meteor_shower',
    title: 'Frontier Meteor Shower',
    description: 'Iron-crystal bolides rain across the frontier: rare titanium/crystal salvage and a meteoric relic fall, while unshielded outposts risk impact damage.',
    duration: 3,
  },
  {
    kind: 'wildlife_migration',
    title: 'Wildlife Hive Migration',
    description: 'Indigenous swarms migrate across wild sectors (+aggression & nest strength), creating fierce perimeter pressure and +50% salvage bounties.',
    duration: 3,
  },
]

function moraleTier(morale) {
  if (morale >= 80) return 'inspired'
  if (morale >= 55) return 'steady'
  if (morale >= 40) return 'shaken'
  return 'fractured'
}

function moraleEffectiveness(morale) {
  if (morale >= 80) return 1.12
  if (morale < 40) return 0.85
  return 1.0
}

function pickColonySecretAgenda(state, charter, index) {
  const poolByCharter = {
    deep_core_miners: [
      { id: 'deep_excavator', title: 'Deep-Core Quota', description: 'Extract 140+ total mined units across the expedition.', target: 140, bonusPoints: 32 },
      { id: 'frontier_apex', title: 'Perimeter Pacifier', description: 'Clear 2+ wildlife nests or win 2+ colony raids.', target: 2, bonusPoints: 30 },
    ],
    bio_terraforming: [
      { id: 'trade_architect', title: 'Prosperity Charter', description: 'Reach 30+ colony population through sustained biodomes.', target: 30, bonusPoints: 32 },
      { id: 'storm_bastion', title: 'Aegis Biosphere', description: 'Deploy storm shields 2+ times to protect colonists.', target: 2, bonusPoints: 30 },
    ],
    militant_salvagers: [
      { id: 'frontier_apex', title: 'Apex Salvager', description: 'Clear 2+ wildlife nests or win 2+ colony raids.', target: 2, bonusPoints: 32 },
      { id: 'relic_hunter', title: 'Relic Plunderer', description: 'Extract 2+ alien relics from the frontier.', target: 2, bonusPoints: 35 },
    ],
    solar_technocrats: [
      { id: 'deep_surveyor', title: 'Cartographer Prime', description: 'Survey 7+ frontier sectors under fog-of-war.', target: 7, bonusPoints: 30 },
      { id: 'relic_hunter', title: 'Precursor Archivist', description: 'Extract 2+ alien relics from precursor vaults.', target: 2, bonusPoints: 35 },
    ],
  }
  const pool = poolByCharter[charter] || poolByCharter.deep_core_miners
  const chosen = pool[(Math.floor(nextRand(state) * pool.length) + index) % pool.length]
  return {
    ...chosen,
    progress: 0,
    completed: false,
    completedTick: null,
  }
}

function evaluateColonyAgendaProgress(state, colony) {
  const ag = colony.secretAgenda
  if (!ag) return
  if (ag.id === 'deep_excavator') ag.progress = Math.round(colony.stats.minedTotal)
  else if (ag.id === 'frontier_apex') ag.progress = colony.stats.wildlifeCleared + colony.stats.raidsWon
  else if (ag.id === 'trade_architect') ag.progress = colony.population
  else if (ag.id === 'storm_bastion') ag.progress = colony.stats.stormsShielded
  else if (ag.id === 'relic_hunter') ag.progress = colony.resources.relics
  else if (ag.id === 'deep_surveyor') ag.progress = colony.stats.sectorsSurveyed
}

function computePowerMetrics(state, factionId) {
  const colony = state.colonies[factionId]
  const ch = getCharter(colony)
  const geoSurgeMult = state.worldEvent?.kind === 'geothermal_surge' ? 1.2 : 1.0
  let powerGen = 12 // base landing-pod core generator
  let powerUse = 6 // base life-support grid
  let habitatCap = 16
  let reactors = 0
  let habitats = 0
  let turrets = 0
  let shielded = 0
  let ownedCount = 0

  for (const s of state.sectors) {
    if (s.owner !== factionId) continue
    ownedCount++
    reactors += s.structures.reactors
    habitats += s.structures.habitats
    turrets += s.structures.turrets
    if (s.structures.shieldTicks > 0) shielded++
    powerGen += s.structures.reactors * (14 + s.veins.geothermal * 2.2 * ch.reactorGeoBonus) * geoSurgeMult
    powerUse += s.structures.habitats * 4 + s.structures.turrets * 3 + (s.structures.shieldTicks > 0 ? 3 : 0)
    habitatCap += s.structures.habitats * 14
  }
  const activeDrones = state.drones.filter((d) => d.factionId === factionId && d.hp > 0).length
  powerUse += Math.ceil(activeDrones * 0.8)

  return {
    powerGen: round1(powerGen),
    powerUse: round1(powerUse),
    netPower: round1(powerGen - powerUse),
    habitatCap,
    reactors,
    habitats,
    turrets,
    shielded,
    ownedCount,
    activeDrones,
    maxDrones: 10 + habitats * 2,
  }
}

function isSectorLiveVisible(state, sector, factionId) {
  if (sector.owner === factionId) return true
  if (state.drones.some((d) => d.factionId === factionId && d.hp > 0 && d.sectorId === sector.id)) return true
  if (!sector.surveyedBy[factionId]) return false
  // Surveyed sectors adjacent to an owned sector or friendly scout drone have live telemetry
  for (const nid of sector.neighbors) {
    const ns = state.sectorsById[nid]
    if (!ns) continue
    if (ns.owner === factionId) return true
    if (state.drones.some((d) => d.factionId === factionId && d.hp > 0 && d.role === 'scout' && d.sectorId === nid)) {
      return true
    }
  }
  return false
}

function updateLastSeen(state, sector, factionId) {
  const enemyDrones = state.drones.filter((d) => d.sectorId === sector.id && d.factionId !== factionId && d.hp > 0).length
  sector.lastSeenBy[factionId] = {
    tick: state.tick,
    owner: sector.owner,
    structures: { ...sector.structures },
    wildlifeStrength: sector.wildlife.strength,
    enemyDrones,
  }
}

export function createWorld(worldSpec, seed = 42) {
  const worldSeed = ((Number(seed) || 1) ^ hashString(worldSpec.id || FAMILY_ID)) >>> 0
  const state = {
    worldId: worldSpec.id,
    worldSpec,
    seed: worldSeed,
    rngState: worldSeed || 1,
    tick: 0,
    maxTicks: worldSpec.maxTicks,
    done: false,
    nextDroneSeq: 1,
    nextTradeSeq: 1,
    sectors: [],
    sectorsById: {},
    colonies: {},
    drones: [],
    tradeOffers: [],
    mailboxes: {},
    recentEvents: [],
    weather: {
      status: 'calm', // 'calm' | 'warning' | 'active'
      kind: worldSpec.hazardProfile?.kind || 'dust_storm',
      label: worldSpec.hazardProfile?.label || 'Frontier Storm',
      etaTicks: Math.max(3, (worldSpec.hazardProfile?.cadence || 8) - 2),
      remainingTicks: 0,
      severity: worldSpec.hazardProfile?.severity || 0.7,
      affectedZone: 'all',
    },
    worldEvent: null,
    worldEventSchedule: [],
    worldEventHistory: [],
    pendingComboEvents: [],
  }

  // Deterministic seeded schedule of cascading mid-match emergent world events
  const eventPool = [...COLONY_WORLD_EVENTS]
  for (let i = eventPool.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand(state) * (i + 1))
    const tmp = eventPool[i]
    eventPool[i] = eventPool[j]
    eventPool[j] = tmp
  }
  const evTick1 = Math.max(4, Math.floor(worldSpec.maxTicks * 0.24)) + randInt(state, 0, 2)
  const evTick2 = Math.max(evTick1 + 5, Math.floor(worldSpec.maxTicks * 0.56)) + randInt(state, 0, 2)
  state.worldEventSchedule.push({ triggerTick: evTick1, kind: eventPool[0].kind })
  if (evTick2 < worldSpec.maxTicks - 2) {
    state.worldEventSchedule.push({ triggerTick: evTick2, kind: eventPool[1].kind })
  }
  const evTick3 = Math.max(evTick2 + 5, Math.floor(worldSpec.maxTicks * 0.8))
  if (evTick3 < worldSpec.maxTicks - 2) {
    state.worldEventSchedule.push({ triggerTick: evTick3, kind: eventPool[2].kind })
  }

  const { sectors, rimCount } = generateSectors(state, worldSpec)
  state.sectors = sectors
  for (const s of sectors) state.sectorsById[s.id] = s

  // Place each colony symmetrically on the outer rim
  const fCount = worldSpec.factions.length
  for (let i = 0; i < fCount; i++) {
    const f = worldSpec.factions[i]
    const homeIdx = Math.floor((i * rimCount) / fCount) % rimCount
    const home = sectors[homeIdx]
    home.owner = f.id
    home.wildlife.strength = 0
    home.structures = { reactors: 1, habitats: 1, turrets: 1, shieldTicks: 0 }
    // Ensure fair starter veins at home sector
    home.veins.titanium = Math.max(home.veins.titanium, 55)
    home.veins.crystal = Math.max(home.veins.crystal, 35)
    home.veins.geothermal = Math.max(home.veins.geothermal, 4)
    home.veins.biomass = Math.max(home.veins.biomass, 32)
    home.surveyedBy[f.id] = true

    // Starting fog-of-war: home sector + 1 adjacent rim sector are pre-surveyed by orbital drop pods;
    // all other frontier/belt/core sectors remain strictly unexplored until surveyed!
    if (home.neighbors.length > 0) {
      const firstNbr = state.sectorsById[home.neighbors[0]]
      if (firstNbr && !firstNbr.owner) {
        firstNbr.surveyedBy[f.id] = true
      }
    }

    state.colonies[f.id] = {
      id: f.id,
      name: f.name,
      charter: f.charter,
      charterLabel: f.charterLabel || CHARTERS[f.charter]?.label || f.charter,
      personality: f.personality || CHARTERS[f.charter]?.personality || '',
      style: f.style || 'balanced',
      homeSectorId: home.id,
      alive: true,
      population: 24,
      morale: 75,
      streak: 0,
      brownout: false,
      secretAgenda: pickColonySecretAgenda(state, f.charter, i),
      resources: {
        titanium: 60,
        crystal: 32,
        energy: 50,
        biomass: 36,
        oxygen: 85,
        heat: 78,
        relics: 0,
      },
      stats: {
        sectorsSurveyed: Object.values(sectors).filter((s) => s.surveyedBy[f.id]).length,
        minedTotal: 0,
        raidsWon: 0,
        raidsLost: 0,
        wildlifeCleared: 0,
        tradesCompleted: 0,
        stormsSurvived: 0,
        stormsShielded: 0,
        brownoutTicks: 0,
        hypoxiaTicks: 0,
        freezeTicks: 0,
        synergyCombos: 0,
      },
      actedThisTick: { mine: 0, raid: 0, survey: 0 },
    }
    state.mailboxes[f.id] = []

    // Initial expedition drone complement: 1 scout, 2 workers, 1 combat drone
    const starterRoles = ['scout', 'worker', 'worker', 'combat']
    for (const role of starterRoles) {
      const maxHp = role === 'combat' ? 28 : role === 'worker' ? 20 : 16
      state.drones.push({
        id: `D${state.nextDroneSeq++}`,
        factionId: f.id,
        role,
        sectorId: home.id,
        hp: maxHp,
        maxHp,
        busy: false,
      })
    }
  }

  // Record initial lastSeen for surveyed sectors
  for (const fid of Object.keys(state.colonies)) {
    for (const s of state.sectors) {
      if (s.surveyedBy[fid]) updateLastSeen(state, s, fid)
    }
  }

  return state
}

function computeFactionScore(state, factionId) {
  const c = state.colonies[factionId]
  const w = state.worldSpec.scoringWeights || { prosperity: 1, relics: 1, dominance: 1, survival: 1 }
  const pm = computePowerMetrics(state, factionId)
  const res = c.resources

  const prosperityRaw =
    c.population * 2.2 +
    c.morale * 0.4 +
    pm.habitats * 14 +
    Math.min(180, res.titanium * 0.16 + res.crystal * 0.28 + res.biomass * 0.18 + res.energy * 0.1) +
    c.stats.tradesCompleted * 16 +
    c.stats.sectorsSurveyed * 3.5

  const relicsRaw = res.relics * 65
  const dominanceRaw =
    pm.ownedCount * 22 +
    pm.reactors * 10 +
    pm.turrets * 9 +
    pm.activeDrones * 4.5 +
    c.stats.raidsWon * 18 +
    c.stats.wildlifeCleared * 7

  const survivalRaw =
    (c.alive ? 50 : -80) +
    (res.oxygen >= 35 ? 10 : 0) +
    (res.heat >= 35 ? 10 : 0) +
    c.stats.stormsShielded * 10 +
    c.stats.stormsSurvived * 4 -
    c.stats.brownoutTicks * 3 -
    c.stats.hypoxiaTicks * 6 -
    c.stats.freezeTicks * 5

  const prosperity = round1(prosperityRaw * (w.prosperity ?? 1))
  const relics = round1(relicsRaw * (w.relics ?? 1))
  const dominance = round1(dominanceRaw * (w.dominance ?? 1))
  const survival = round1(survivalRaw * (w.survival ?? 1))
  const secretAgenda = c.secretAgenda?.completed ? c.secretAgenda.bonusPoints : 0
  const synergyBonus = (c.stats.synergyCombos || 0) * 4
  const total = round1(Math.max(0, prosperity + relics + dominance + survival + secretAgenda + synergyBonus))

  return {
    total,
    breakdown: { prosperity, relics, dominance, survival, secretAgenda, synergyBonus },
    power: pm,
  }
}

function computeGridSolver(state, factionId, pm) {
  const colony = state.colonies[factionId]
  const ch = getCharter(colony)
  const hp = state.worldSpec.hazardProfile || {
    kind: 'dust_storm',
    cadence: 8,
    duration: 2,
    severity: 0.7,
    heatDelta: -10,
    oxygenDelta: -6,
    structureDmg: 1,
  }
  const geoSurgeMult = state.worldEvent?.kind === 'geothermal_surge' ? 1.2 : 1.0
  const mEff = moraleEffectiveness(colony.morale)
  const brownoutMult = colony.brownout ? 0.6 : 1.0
  const meteorMult = state.worldEvent?.kind === 'meteor_shower' ? 1.22 : 1.0
  const workerCount = state.drones.filter((d) => d.factionId === factionId && d.hp > 0 && d.role === 'worker').length
  const activeWorkerMult = workerCount > 0 ? 1.35 : 0.85

  const titaniumPerMine = round1(14 * activeWorkerMult * brownoutMult * ch.mineTitaniumMult * mEff * meteorMult)
  const crystalPerMine = round1(10 * activeWorkerMult * brownoutMult * ch.mineCrystalMult * mEff * meteorMult)
  const biomassPerMine = round1(11 * activeWorkerMult * brownoutMult * ch.mineBiomassMult * mEff * meteorMult)

  const ownedSectors = state.sectors.filter((s) => s.owner === factionId)
  const ownedCount = Math.max(1, ownedSectors.length)

  // Thermal & oxygen steady-state rates matching stepWorld exactly
  let geoHeatBonus = 0
  for (const s of ownedSectors) {
    geoHeatBonus += s.structures.reactors * (2.5 + s.veins.geothermal * 0.4)
  }
  const surgeHeat = state.worldEvent?.kind === 'geothermal_surge' ? 4 : 0
  const heatGen = round1(5 + geoHeatBonus + surgeHeat + (colony.brownout ? 0 : 4.5))
  const ambientCool = round1(
    7.5 +
      (state.worldSpec.biome === 'cryo_trench' ||
      state.worldSpec.biome === 'frozen_cavern' ||
      state.worldSpec.biome === 'eclipse_vault'
        ? 3.5
        : 0),
  )
  const netThermalDelta = round1(heatGen - ambientCool)

  const bioBurn = Math.min(
    colony.resources.biomass,
    Math.max(1, Math.ceil((colony.population * 0.14) / ch.oxygenEfficiency)),
  )
  const o2Prod = round1((pm.habitats * 5.2 + bioBurn * 2.4) * ch.oxygenEfficiency * (colony.brownout ? 0.65 : 1.0))
  const o2Use = round1(colony.population * 0.34)
  const netOxygenDelta = round1(o2Prod - o2Use)

  // 2-tick deterministic storm/power/thermal/O2 lookahead forecast
  const stormImpactForecast = []
  let simWeatherStatus = state.weather.status
  let simEta = state.weather.etaTicks
  let simRem = state.weather.remainingTicks
  let simZone = state.weather.affectedZone || 'all'
  let simEnergy = colony.resources.energy
  let simHeat = colony.resources.heat
  let simOxygen = colony.resources.oxygen
  let simBiomass = colony.resources.biomass
  const netPowerFlow = round1(pm.powerGen - pm.powerUse)

  for (let offset = 1; offset <= 2; offset++) {
    const tickAtStep = state.tick + offset - 1
    if (simWeatherStatus === 'active') {
      simRem -= 1
      if (simRem <= 0) {
        simWeatherStatus = 'calm'
        simEta = Math.max(3, (hp.cadence || 8) - 2)
      }
    } else {
      simEta -= 1
      if (simEta <= 0) {
        simWeatherStatus = 'active'
        simRem = hp.duration || 2
        const zones = ['all', 'rim', 'belt', 'all']
        simZone = zones[tickAtStep % zones.length]
      } else if (simEta <= 2) {
        simWeatherStatus = 'warning'
      }
    }

    const stormActive = simWeatherStatus === 'active'
    let unshieldedSectors = 0
    for (const s of ownedSectors) {
      const hit = simZone === 'all' || s.zone === simZone
      if (!hit) continue
      // shieldTicks decrements at end of each stepWorld; at offset 1 needs >= 1, at offset 2 needs >= 2
      if (s.structures.shieldTicks < offset) unshieldedSectors++
    }
    const exposedRatio = ownedSectors.length > 0 ? unshieldedSectors / ownedSectors.length : 1
    const mitigation = 1 - 0.72 * (1 - exposedRatio)

    const nextEnergyRaw = simEnergy + netPowerFlow
    const brownoutRisk = nextEnergyRaw < 0
    simEnergy = round1(clamp(nextEnergyRaw, 0, 220))

    const stepBioBurn = Math.min(
      simBiomass,
      Math.max(1, Math.ceil((colony.population * 0.14) / ch.oxygenEfficiency)),
    )
    simBiomass = round1(Math.max(0, simBiomass - stepBioBurn))
    const stepO2Prod = (pm.habitats * 5.2 + stepBioBurn * 2.4) * ch.oxygenEfficiency * (brownoutRisk ? 0.65 : 1.0)
    const stepHeatGen = 5 + geoHeatBonus + surgeHeat + (brownoutRisk ? 0 : 4.5)

    const stormHeatDrop = stormActive ? round1((hp.heatDelta || -10) * mitigation) : 0
    const stormO2Drop = stormActive ? round1((hp.oxygenDelta || -6) * mitigation) : 0
    simHeat = round1(clamp(simHeat + stepHeatGen - ambientCool + stormHeatDrop, 0, 100))
    simOxygen = round1(clamp(simOxygen + stepO2Prod - o2Use + stormO2Drop, 0, 200))

    stormImpactForecast.push({
      tickOffset: offset,
      weatherStatus: simWeatherStatus,
      stormActive,
      affectedZone: simZone,
      unshieldedSectors,
      exposedRatio: round1(exposedRatio),
      projectedHeatDrop: stormHeatDrop,
      projectedOxygenDrop: stormO2Drop,
      projectedEnergy: simEnergy,
      projectedHeat: simHeat,
      projectedOxygen: simOxygen,
      brownoutRisk,
      thermalDeficitRisk: simHeat < 28,
      oxygenDeficitRisk: simOxygen < 32,
    })
  }

  // Per-sector power bus topology & vein depletion rates (STRICTLY surveyed sectors only!)
  const busTopology = []
  const sectorRates = {}
  const dronePowerShare = round1(Math.ceil(pm.activeDrones * 0.8) / ownedCount)

  for (const s of state.sectors) {
    if (!s.surveyedBy[factionId]) continue
    const isOwned = s.owner === factionId
    const isHome = s.id === colony.homeSectorId
    const marginalReactorGain = round1((14 + s.veins.geothermal * 2.2 * ch.reactorGeoBonus) * geoSurgeMult)

    const secPowerGen = isOwned
      ? round1((isHome ? 12 : 0) + s.structures.reactors * marginalReactorGain)
      : 0
    const secPowerDraw = isOwned
      ? round1(
          (isHome ? 6 : 0) +
            s.structures.habitats * 4 +
            s.structures.turrets * 3 +
            (s.structures.shieldTicks > 0 ? 3 : 0) +
            dronePowerShare,
        )
      : 0
    const secThermalLoad = isOwned
      ? round1(s.structures.reactors * (2.5 + s.veins.geothermal * 0.4) - ambientCool / ownedCount)
      : round1(2.5 + s.veins.geothermal * 0.4)
    const secOxygenDelta = isOwned
      ? round1(s.structures.habitats * 5.2 * ch.oxygenEfficiency - o2Use / ownedCount)
      : 0

    const tiTicksLeft = s.veins.titanium > 0 ? round1(s.veins.titanium / Math.max(1, titaniumPerMine)) : 0
    const crTicksLeft = s.veins.crystal > 0 ? round1(s.veins.crystal / Math.max(1, crystalPerMine)) : 0
    const bioTicksLeft = s.veins.biomass > 0 ? round1(s.veins.biomass / Math.max(1, biomassPerMine)) : 0
    const maxVeinTicks = Math.max(tiTicksLeft, crTicksLeft, bioTicksLeft)
    const depletionRate = maxVeinTicks > 0 ? round1(1 / maxVeinTicks) : 1.0

    sectorRates[s.id] = {
      titaniumTicksLeft: tiTicksLeft,
      crystalTicksLeft: crTicksLeft,
      biomassTicksLeft: bioTicksLeft,
      depletionRate,
    }

    const sectorForecast = stormImpactForecast.map((f) => {
      const hit = f.stormActive && (f.affectedZone === 'all' || f.affectedZone === s.zone)
      const shielded = isOwned ? s.structures.shieldTicks >= f.tickOffset : false
      return {
        tickOffset: f.tickOffset,
        stormActive: hit,
        shielded,
        structureDamageRisk: hit && !shielded && (hp.structureDmg || 1) >= 2 ? round1(0.28 * s.hazardLevel) : 0,
      }
    })

    busTopology.push({
      sectorId: s.id,
      zone: s.zone,
      owned: isOwned,
      powerGen: secPowerGen,
      powerDraw: secPowerDraw,
      netBusFlow: round1(secPowerGen - secPowerDraw),
      thermalLoad: secThermalLoad,
      oxygenDelta: secOxygenDelta,
      marginalReactorGain,
      veinDepletionRate: {
        titanium: tiTicksLeft,
        crystal: crTicksLeft,
        biomass: bioTicksLeft,
        depletionRate,
      },
      shieldTicksRemaining: isOwned ? s.structures.shieldTicks : 0,
      stormImpactForecast: sectorForecast,
    })
  }

  const shieldColonyCost = {
    energy: Math.round((10 + ownedSectors.length * 2) * ch.shieldCostMult),
    crystal: Math.round((5 + Math.floor(ownedSectors.length * 0.8)) * ch.shieldCostMult),
  }

  return {
    powerGen: pm.powerGen,
    powerDraw: pm.powerUse,
    netPowerFlow,
    thermalLoad: {
      heatGen,
      ambientCool,
      netThermalDelta,
      currentHeat: colony.resources.heat,
      freezeThreshold: 20,
    },
    oxygenDelta: {
      o2Prod,
      o2Use,
      bioBurn,
      netOxygenDelta,
      currentOxygen: colony.resources.oxygen,
      hypoxiaThreshold: 0,
    },
    veinDepletionRate: {
      titaniumPerMine,
      crystalPerMine,
      biomassPerMine,
      sectorRates,
    },
    stormImpactForecast,
    busTopology,
    capacityBudget: {
      reactorCost: { titanium: 22, crystal: 10 },
      habitatCost: { titanium: Math.round(24 * ch.habitatCostMult), biomass: Math.round(12 * ch.habitatCostMult) },
      turretCost: { titanium: 18, crystal: 8 },
      shieldColonyCost,
      droneSlotsLeft: Math.max(0, pm.maxDrones - pm.activeDrones),
      habitatPopHeadroom: Math.max(0, pm.habitatCap - colony.population),
      energyHeadroom2Tick: stormImpactForecast[1] ? stormImpactForecast[1].projectedEnergy : colony.resources.energy,
    },
  }
}

export function observeFaction(state, factionId) {
  const c = state.colonies[factionId]
  if (!c) throw new Error(`Unknown factionId: ${factionId}`)
  const pm = computePowerMetrics(state, factionId)
  const scoreObj = computeFactionScore(state, factionId)

  const ownedSet = new Set(state.sectors.filter((s) => s.owner === factionId).map((s) => s.id))
  const droneSectorSet = new Set(state.drones.filter((d) => d.factionId === factionId && d.hp > 0).map((d) => d.sectorId))

  // Strictly fog-of-war filtered nodes!
  const nodes = state.sectors.map((s) => {
    const explored = Boolean(s.surveyedBy[factionId])
    const visible = isSectorLiveVisible(state, s, factionId)
    const adjacentToOwned = s.neighbors.some((nid) => ownedSet.has(nid) || droneSectorSet.has(nid))

    if (!explored) {
      // Unsurveyed sector: hide veins, relics, owner, structures, wildlife, and enemy presence!
      return {
        id: s.id,
        name: s.name,
        zone: s.zone,
        terrain: s.terrain,
        x: s.x,
        y: s.y,
        neighbors: [...s.neighbors],
        explored: false,
        visible: false,
        adjacentToOwned,
      }
    }

    if (visible) {
      const friendlyDrones = state.drones.filter((d) => d.sectorId === s.id && d.factionId === factionId && d.hp > 0).length
      const enemyDrones = state.drones.filter((d) => d.sectorId === s.id && d.factionId !== factionId && d.hp > 0).length
      return {
        id: s.id,
        name: s.name,
        zone: s.zone,
        terrain: s.terrain,
        x: s.x,
        y: s.y,
        neighbors: [...s.neighbors],
        explored: true,
        visible: true,
        stale: false,
        adjacentToOwned,
        owner: s.owner,
        veins: { ...s.veins },
        relics: s.relics,
        hazardLevel: s.hazardLevel,
        structures: { ...s.structures },
        wildlife: { strength: s.wildlife.strength, species: s.wildlife.species },
        friendlyDrones,
        enemyDrones,
      }
    }

    // Explored previously but currently out of live sensor range: show static geology + stale lastSeen
    const ls = s.lastSeenBy[factionId] || null
    return {
      id: s.id,
      name: s.name,
      zone: s.zone,
      terrain: s.terrain,
      x: s.x,
      y: s.y,
      neighbors: [...s.neighbors],
      explored: true,
      visible: false,
      stale: true,
      adjacentToOwned,
      veins: { ...s.veins },
      relics: s.relics,
      hazardLevel: s.hazardLevel,
      owner: ls ? ls.owner : null,
      structures: ls ? { ...ls.structures } : { reactors: 0, habitats: 0, turrets: 0, shieldTicks: 0 },
      wildlife: { strength: ls ? ls.wildlifeStrength : 0, species: s.wildlife.species },
      lastSeenTick: ls ? ls.tick : null,
    }
  })

  // Own units
  const units = state.drones
    .filter((d) => d.factionId === factionId && d.hp > 0)
    .map((d) => ({
      id: d.id,
      role: d.role,
      sectorId: d.sectorId,
      hp: d.hp,
      maxHp: d.maxHp,
    }))

  // Visible enemy units & outposts (ONLY inside live-visible surveyed sectors!)
  const visibleEnemies = []
  for (const s of state.sectors) {
    if (!s.surveyedBy[factionId] || !isSectorLiveVisible(state, s, factionId)) continue
    if (s.owner && s.owner !== factionId) {
      const enemyDronesHere = state.drones.filter((d) => d.sectorId === s.id && d.factionId === s.owner && d.hp > 0)
      visibleEnemies.push({
        kind: 'outpost',
        factionId: s.owner,
        sectorId: s.id,
        turrets: s.structures.turrets,
        reactors: s.structures.reactors,
        habitats: s.structures.habitats,
        combatDrones: enemyDronesHere.filter((d) => d.role === 'combat').length,
        totalDrones: enemyDronesHere.length,
        relics: s.relics,
      })
    }
    for (const d of state.drones) {
      if (d.sectorId === s.id && d.factionId !== factionId && d.hp > 0) {
        visibleEnemies.push({
          kind: 'drone',
          id: d.id,
          factionId: d.factionId,
          role: d.role,
          sectorId: d.sectorId,
          hp: d.hp,
        })
      }
    }
  }

  // Known rivals directory (charter & public alive status only — no private resource leaks!)
  const rivals = Object.values(state.colonies)
    .filter((other) => other.id !== factionId)
    .map((other) => ({
      factionId: other.id,
      name: other.name,
      charter: other.charter,
      alive: other.alive,
    }))

  const incomingTrades = state.tradeOffers
    .filter((o) => o.to === factionId && o.status === 'open')
    .map((o) => ({
      id: o.id,
      from: o.from,
      giveItem: o.giveItem,
      giveAmount: o.giveAmount,
      wantItem: o.wantItem,
      wantAmount: o.wantAmount,
      expiresTick: o.expiresTick,
    }))

  const outgoingTrades = state.tradeOffers
    .filter((o) => o.from === factionId && o.status === 'open')
    .map((o) => ({
      id: o.id,
      to: o.to,
      giveItem: o.giveItem,
      giveAmount: o.giveAmount,
      wantItem: o.wantItem,
      wantAmount: o.wantAmount,
      expiresTick: o.expiresTick,
    }))

  // Events filtered to public weather/global + faction-relevant events
  const events = state.recentEvents.filter(
    (e) => e.public || e.factionId === factionId || e.targetFactionId === factionId,
  )

  return {
    tick: state.tick,
    maxTicks: state.maxTicks,
    worldId: state.worldId,
    family: FAMILY_ID,
    factionId,
    personality: c.personality,
    objective: state.worldSpec.objective,
    resources: { ...c.resources },
    units,
    nodes,
    visibleEnemies,
    visibleAllies: [],
    mailbox: (state.mailboxes[factionId] || []).slice(-10),
    events: events.slice(-12),
    score: scoreObj.total,
    extra: {
      colonyName: c.name,
      charter: c.charter,
      charterLabel: c.charterLabel,
      alive: c.alive,
      homeSectorId: c.homeSectorId,
      population: c.population,
      habitatCap: pm.habitatCap,
      morale: c.morale,
      moraleTier: moraleTier(c.morale),
      moraleEffectiveness: moraleEffectiveness(c.morale),
      secretAgenda: c.secretAgenda ? { ...c.secretAgenda } : null,
      worldEvent: state.worldEvent ? { ...state.worldEvent } : null,
      brownout: c.brownout,
      powerGen: pm.powerGen,
      powerUse: pm.powerUse,
      netPower: pm.netPower,
      maxDrones: pm.maxDrones,
      weather: { ...state.weather },
      rivals,
      incomingTrades,
      outgoingTrades,
      stats: { ...c.stats },
      gridSolver: computeGridSolver(state, factionId, pm),
    },
  }
}

const VALID_TRADE_ITEMS = new Set(['titanium', 'crystal', 'biomass', 'energy'])
const VALID_MINE_ITEMS = new Set(['titanium', 'crystal', 'biomass', 'relic'])

function isSectorReachableBy(state, factionId, targetSector, maxHops = 1) {
  if (!targetSector) return false
  if (targetSector.owner === factionId) return true
  const startSet = new Set()
  for (const s of state.sectors) {
    if (s.owner === factionId) startSet.add(s.id)
  }
  for (const d of state.drones) {
    if (d.factionId === factionId && d.hp > 0) startSet.add(d.sectorId)
  }
  if (startSet.has(targetSector.id)) return true
  let frontier = [...startSet]
  const visited = new Set(frontier)
  for (let hop = 0; hop < maxHops; hop++) {
    const next = []
    for (const sid of frontier) {
      const s = state.sectorsById[sid]
      if (!s) continue
      for (const nid of s.neighbors) {
        if (nid === targetSector.id) return true
        if (!visited.has(nid)) {
          visited.add(nid)
          next.push(nid)
        }
      }
    }
    frontier = next
  }
  return false
}

function spendResources(colony, costs) {
  for (const [k, v] of Object.entries(costs)) {
    if ((colony.resources[k] ?? 0) < v) return false
  }
  for (const [k, v] of Object.entries(costs)) {
    colony.resources[k] = round1(Math.max(0, (colony.resources[k] ?? 0) - v))
  }
  return true
}

export function applyFactionActions(state, factionId, actions) {
  const colony = state.colonies[factionId]
  if (!colony || !colony.alive || state.done) {
    return { applied: 0, rejected: Array.isArray(actions) ? actions.length : 0, events: [] }
  }

  const ch = getCharter(colony)
  const list = Array.isArray(actions) ? actions.slice(0, 12) : []
  let applied = 0
  let rejected = 0
  const events = []
  const usedActorIds = new Set()
  const minedSectors = new Set()
  const surveyedSectors = new Set()
  const raidedSectors = new Set()
  const builtSectors = new Set()
  const shieldedTargets = new Set()
  let completedTradeThisTick = false
  let builtThisTick = 0
  let trainedThisTick = 0
  let raidedThisTick = 0
  let surveyedThisTick = 0
  const mEff = moraleEffectiveness(colony.morale)

  for (const raw of list) {
    if (!raw || typeof raw !== 'object' || typeof raw.type !== 'string') {
      rejected++
      continue
    }
    const type = raw.type.trim()

    // 1. SURVEY — reveal fog-of-war on frontier sector
    if (type === 'survey') {
      const target = getSector(state, raw.target)
      if (!target || surveyedThisTick >= 2) {
        rejected++
        continue
      }
      const scouts = state.drones.filter(
        (d) => d.factionId === factionId && d.hp > 0 && d.role === 'scout' && !usedActorIds.has(d.id),
      )
      const chosenScout =
        (raw.actorId && scouts.find((d) => d.id === raw.actorId)) || scouts[0] || null
      const maxHops = chosenScout ? 2 : 1
      if (!isSectorReachableBy(state, factionId, target, maxHops)) {
        rejected++
        continue
      }
      if (!spendResources(colony, { energy: 3 })) {
        rejected++
        continue
      }
      if (chosenScout) {
        chosenScout.sectorId = target.id
        usedActorIds.add(chosenScout.id)
      }
      const newlyDiscovered = !target.surveyedBy[factionId]
      target.surveyedBy[factionId] = true
      updateLastSeen(state, target, factionId)
      // Solar Technocrats / Bio Guild scouts also scan 1 adjacent sector's survey passively if newly discovered
      if (newlyDiscovered) {
        colony.stats.sectorsSurveyed += 1
        colony.resources.crystal = round1(colony.resources.crystal + 3 + ch.surveyBonus)
        if (ch.surveyBonus >= 2 && target.neighbors.length > 0) {
          const extraNbr = target.neighbors
            .map((nid) => state.sectorsById[nid])
            .find((ns) => ns && !ns.surveyedBy[factionId])
          if (extraNbr) {
            extraNbr.surveyedBy[factionId] = true
            colony.stats.sectorsSurveyed += 1
            updateLastSeen(state, extraNbr, factionId)
          }
        }
      }
      surveyedSectors.add(target.id)
      surveyedThisTick++
      applied++
      events.push({
        tick: state.tick,
        type: 'survey',
        factionId,
        sectorId: target.id,
        newlyDiscovered,
        public: false,
      })
      continue
    }

    // 2. MINE — extract veins or alien relics from surveyed owned/claimable sector
    if (type === 'mine') {
      const target = getSector(state, raw.target)
      if (!target || !target.surveyedBy[factionId] || minedSectors.has(target.id)) {
        rejected++
        continue
      }
      if (target.owner && target.owner !== factionId) {
        rejected++
        continue
      }
      if (!isSectorReachableBy(state, factionId, target, 1)) {
        rejected++
        continue
      }
      // Cannot safely mine an unowned sector guarded by strong wildlife
      if (!target.owner && target.wildlife.strength > 0) {
        rejected++
        continue
      }
      if (!spendResources(colony, { energy: 3 })) {
        rejected++
        continue
      }

      const workers = state.drones.filter(
        (d) => d.factionId === factionId && d.hp > 0 && d.role === 'worker' && !usedActorIds.has(d.id),
      )
      const worker = (raw.actorId && workers.find((d) => d.id === raw.actorId)) || workers[0] || null
      if (worker) {
        worker.sectorId = target.id
        usedActorIds.add(worker.id)
      }

      // Claim clear unowned sector when mining it
      if (!target.owner && target.wildlife.strength === 0) {
        target.owner = factionId
      }

      const brownoutMult = colony.brownout ? 0.6 : 1.0
      const workerMult = worker ? 1.35 : 0.85
      let item = VALID_MINE_ITEMS.has(raw.item) ? raw.item : null

      // Auto-select best available resource if item omitted
      if (!item) {
        if (target.relics > 0 && target.wildlife.strength === 0) item = 'relic'
        else if (target.veins.crystal >= 8 && colony.resources.crystal < colony.resources.titanium * 0.55) item = 'crystal'
        else if (target.veins.biomass >= 8 && colony.resources.biomass < 25) item = 'biomass'
        else if (target.veins.titanium >= 6) item = 'titanium'
        else if (target.veins.crystal >= 6) item = 'crystal'
        else if (target.veins.biomass >= 4) item = 'biomass'
        else item = 'titanium'
      }

      if (item === 'relic') {
        if (target.relics <= 0 || target.wildlife.strength > 0) {
          // Fallback to crystal/titanium if relic already gone
          if (target.veins.crystal > 0) item = 'crystal'
          else if (target.veins.titanium > 0) item = 'titanium'
          else {
            rejected++
            continue
          }
        } else {
          target.relics -= 1
          colony.resources.relics += 1
          colony.morale = clamp(colony.morale + 5, 0, 100)
          colony.stats.minedTotal += 25
          minedSectors.add(target.id)
          applied++
          events.push({
            tick: state.tick,
            type: 'relic_extracted',
            factionId,
            sectorId: target.id,
            public: true,
          })
          continue
        }
      }

      const avail = target.veins[item] ?? 0
      if (avail <= 0) {
        rejected++
        continue
      }
      const charterMult =
        item === 'titanium' ? ch.mineTitaniumMult : item === 'crystal' ? ch.mineCrystalMult : ch.mineBiomassMult
      const meteorMult = state.worldEvent?.kind === 'meteor_shower' ? 1.22 : 1.0
      const baseYield = item === 'titanium' ? 14 : item === 'crystal' ? 10 : 11
      const extracted = round1(Math.min(avail, baseYield * workerMult * brownoutMult * charterMult * mEff * meteorMult))
      target.veins[item] = round1(Math.max(0, avail - extracted))
      colony.resources[item] = round1(colony.resources[item] + extracted)
      colony.stats.minedTotal = round1(colony.stats.minedTotal + extracted)
      minedSectors.add(target.id)
      applied++
      events.push({
        tick: state.tick,
        type: 'mine',
        factionId,
        sectorId: target.id,
        item,
        amount: extracted,
        public: false,
      })
      continue
    }

    // 3. BUILD_REACTOR — power & geothermal heating
    if (type === 'build_reactor') {
      const target = getSector(state, raw.target)
      if (!target || !target.surveyedBy[factionId] || builtThisTick >= 2) {
        rejected++
        continue
      }
      if ((target.owner && target.owner !== factionId) || target.wildlife.strength > 0) {
        rejected++
        continue
      }
      if (!isSectorReachableBy(state, factionId, target, 1) || target.structures.reactors >= 3) {
        rejected++
        continue
      }
      if (!spendResources(colony, { titanium: 22, crystal: 10 })) {
        rejected++
        continue
      }
      target.owner = factionId
      target.structures.reactors += 1
      builtSectors.add(target.id)
      builtThisTick++
      applied++
      events.push({ tick: state.tick, type: 'build_reactor', factionId, sectorId: target.id, public: false })
      continue
    }

    // 4. BUILD_HABITAT — oxygen, population capacity, sector control
    if (type === 'build_habitat') {
      const target = getSector(state, raw.target)
      if (!target || !target.surveyedBy[factionId] || builtThisTick >= 2) {
        rejected++
        continue
      }
      if ((target.owner && target.owner !== factionId) || target.wildlife.strength > 0) {
        rejected++
        continue
      }
      if (!isSectorReachableBy(state, factionId, target, 1) || target.structures.habitats >= 3) {
        rejected++
        continue
      }
      const tiCost = Math.round(24 * ch.habitatCostMult)
      const bioCost = Math.round(12 * ch.habitatCostMult)
      if (!spendResources(colony, { titanium: tiCost, biomass: bioCost })) {
        rejected++
        continue
      }
      target.owner = factionId
      target.structures.habitats += 1
      colony.morale = clamp(colony.morale + 3, 0, 100)
      builtSectors.add(target.id)
      builtThisTick++
      applied++
      events.push({ tick: state.tick, type: 'build_habitat', factionId, sectorId: target.id, public: false })
      continue
    }

    // 5. BUILD_TURRET — automated defense against wildlife and raiders
    if (type === 'build_turret') {
      const target = getSector(state, raw.target)
      if (!target || target.owner !== factionId || builtThisTick >= 2 || target.structures.turrets >= 4) {
        rejected++
        continue
      }
      if (!spendResources(colony, { titanium: 18, crystal: 8 })) {
        rejected++
        continue
      }
      target.structures.turrets += 1
      builtSectors.add(target.id)
      builtThisTick++
      applied++
      events.push({ tick: state.tick, type: 'build_turret', factionId, sectorId: target.id, public: false })
      continue
    }

    // 6. TRAIN_DRONE — fabricate scout, worker, or combat drone
    if (type === 'train_drone') {
      const role = ['scout', 'worker', 'combat'].includes(raw.item) ? raw.item : 'worker'
      const pm = computePowerMetrics(state, factionId)
      if (trainedThisTick >= 2 || pm.activeDrones >= pm.maxDrones) {
        rejected++
        continue
      }
      const spawn = getSector(state, raw.target) || getSector(state, colony.homeSectorId)
      if (!spawn || spawn.owner !== factionId) {
        rejected++
        continue
      }
      const costs =
        role === 'combat'
          ? { titanium: 18, crystal: 8 }
          : role === 'scout'
            ? { titanium: 12, crystal: 6 }
            : { titanium: 14, crystal: 4 }
      if (!spendResources(colony, costs)) {
        rejected++
        continue
      }
      const maxHp = role === 'combat' ? 28 : role === 'worker' ? 20 : 16
      const drone = {
        id: `D${state.nextDroneSeq++}`,
        factionId,
        role,
        sectorId: spawn.id,
        hp: maxHp,
        maxHp,
        busy: false,
      }
      state.drones.push(drone)
      trainedThisTick++
      applied++
      events.push({
        tick: state.tick,
        type: 'train_drone',
        factionId,
        role,
        droneId: drone.id,
        sectorId: spawn.id,
        public: false,
      })
      continue
    }

    // 7. RAID — attack wildlife nest or rival colony sector (strictly requires surveyed target!)
    if (type === 'raid') {
      const target = getSector(state, raw.target)
      if (!target || !target.surveyedBy[factionId] || target.owner === factionId || raidedThisTick >= 1) {
        rejected++
        continue
      }
      if (!isSectorReachableBy(state, factionId, target, 2)) {
        rejected++
        continue
      }
      const attackers = state.drones.filter(
        (d) => d.factionId === factionId && d.hp > 0 && d.role === 'combat' && !usedActorIds.has(d.id),
      )
      const count = clamp(Math.floor(Number(raw.amount) || attackers.length), 1, attackers.length)
      if (attackers.length === 0) {
        rejected++
        continue
      }
      if (!spendResources(colony, { energy: 5 })) {
        rejected++
        continue
      }
      const squad = attackers.slice(0, count)
      for (const d of squad) usedActorIds.add(d.id)

      const atkPower = squad.reduce((sum, d) => sum + d.hp * 0.55, 0) * ch.raidPowerMult * mEff * (0.9 + nextRand(state) * 0.25)

      // Case A: Clearing hostile indigenous wildlife nest
      if (!target.owner && target.wildlife.strength > 0) {
        const defPower = target.wildlife.strength * (0.9 + nextRand(state) * 0.25)
        const dmgRatio = clamp(defPower / Math.max(1, atkPower), 0.15, 1.1)
        for (const d of squad) {
          d.hp = Math.max(0, Math.round(d.hp - dmgRatio * 10))
        }
        if (atkPower >= defPower) {
          const migBonus = state.worldEvent?.kind === 'wildlife_migration' ? 1.5 : 1.0
          const bioLoot = round1((10 + target.wildlife.strength * 0.8) * ch.salvageMult * migBonus)
          target.wildlife.strength = 0
          target.owner = factionId
          for (const d of squad) if (d.hp > 0) d.sectorId = target.id
          colony.resources.biomass = round1(colony.resources.biomass + bioLoot)
          if (state.worldEvent?.kind === 'wildlife_migration') {
            colony.resources.crystal = round1(colony.resources.crystal + 5)
          }
          colony.stats.wildlifeCleared += 1
          colony.streak = (colony.streak || 0) + 1
          colony.morale = clamp(colony.morale + 3 + (colony.streak >= 2 ? 2 : 0), 0, 100)
          events.push({
            tick: state.tick,
            type: 'wildlife_cleared',
            factionId,
            sectorId: target.id,
            lootBiomass: bioLoot,
            public: false,
          })
        } else {
          target.wildlife.strength = Math.max(2, Math.round(target.wildlife.strength - atkPower * 0.55))
          colony.streak = 0
          colony.morale = clamp(colony.morale - 3, 0, 100)
          events.push({
            tick: state.tick,
            type: 'wildlife_skirmish',
            factionId,
            sectorId: target.id,
            remainingWildlife: target.wildlife.strength,
            public: false,
          })
        }
        raidedSectors.add(target.id)
        raidedThisTick++
        applied++
        continue
      }

      // Case B: Raiding a rival colony sector
      if (target.owner && target.owner !== factionId) {
        const defenderId = target.owner
        const defender = state.colonies[defenderId]
        const defCh = getCharter(defender)
        const defDrones = state.drones.filter(
          (d) => d.factionId === defenderId && d.hp > 0 && d.sectorId === target.id && d.role === 'combat',
        )
        const turretEff = defender.brownout ? 0.5 : 1.0
        const shieldBonus = target.structures.shieldTicks > 0 ? 5 : 0
        const defPower =
          (target.structures.turrets * 13 * defCh.turretPowerMult * turretEff +
            defDrones.reduce((s, d) => s + d.hp * 0.6, 0) +
            shieldBonus +
            5) *
          (0.9 + nextRand(state) * 0.22)

        const atkLossFactor = clamp(defPower / Math.max(1, atkPower), 0.2, 1.15)
        const defLossFactor = clamp(atkPower / Math.max(1, defPower), 0.2, 1.15)

        for (const d of squad) d.hp = Math.max(0, Math.round(d.hp - atkLossFactor * 12))
        for (const d of defDrones) d.hp = Math.max(0, Math.round(d.hp - defLossFactor * 12))

        if (atkPower > defPower) {
          colony.stats.raidsWon += 1
          colony.streak = (colony.streak || 0) + 1
          const lootTi = round1(Math.min(defender.resources.titanium * 0.22, 22 * ch.salvageMult))
          const lootCr = round1(Math.min(defender.resources.crystal * 0.22, 14 * ch.salvageMult))
          defender.resources.titanium = round1(Math.max(0, defender.resources.titanium - lootTi))
          defender.resources.crystal = round1(Math.max(0, defender.resources.crystal - lootCr))
          colony.resources.titanium = round1(colony.resources.titanium + lootTi)
          colony.resources.crystal = round1(colony.resources.crystal + lootCr)
          defender.streak = 0
          defender.morale = clamp(defender.morale - 6, 0, 100)
          colony.morale = clamp(colony.morale + 4 + (colony.streak >= 2 ? 2 : 0), 0, 100)

          if (target.structures.turrets > 0) target.structures.turrets -= 1
          // Capture non-home sector (or home sector if defender has >1 sector or no turrets left and overwhelming win)
          const defOwnedCount = state.sectors.filter((s) => s.owner === defenderId).length
          const captured = (target.id !== defender.homeSectorId || defOwnedCount === 1) && atkPower > defPower * 1.2
          if (captured) {
            target.owner = factionId
            for (const d of squad) if (d.hp > 0) d.sectorId = target.id
          }
          events.push({
            tick: state.tick,
            type: 'raid_victory',
            factionId,
            targetFactionId: defenderId,
            sectorId: target.id,
            captured,
            loot: { titanium: lootTi, crystal: lootCr },
            public: true,
          })
        } else {
          colony.stats.raidsLost += 1
          colony.streak = 0
          colony.morale = clamp(colony.morale - 4, 0, 100)
          defender.morale = clamp(defender.morale + 3, 0, 100)
          events.push({
            tick: state.tick,
            type: 'raid_repelled',
            factionId,
            targetFactionId: defenderId,
            sectorId: target.id,
            public: true,
          })
        }
        updateLastSeen(state, target, factionId)
        raidedSectors.add(target.id)
        raidedThisTick++
        applied++
        continue
      }

      // Unowned clear sector: march combat drones in & stake claim
      if (!target.owner && target.wildlife.strength === 0) {
        target.owner = factionId
        for (const d of squad) d.sectorId = target.id
        raidedThisTick++
        applied++
        events.push({ tick: state.tick, type: 'sector_claimed', factionId, sectorId: target.id, public: false })
        continue
      }

      rejected++
      continue
    }

    // 8. TRADE_OFFER — propose or execute mutually beneficial resource exchange
    if (type === 'trade_offer') {
      const targetFactionId = raw.target
      const partner = state.colonies[targetFactionId]
      if (!partner || !partner.alive || targetFactionId === factionId) {
        rejected++
        continue
      }

      // Check if accepting an existing incoming offer explicitly or implicitly
      const acceptId = raw.meta?.acceptOfferId
      const matchingIncoming = state.tradeOffers.find(
        (o) =>
          o.status === 'open' &&
          o.from === targetFactionId &&
          o.to === factionId &&
          (acceptId ? o.id === acceptId : !raw.item || o.wantItem === raw.item),
      )

      if (matchingIncoming) {
        // Atomic swap with 15% barter synergy bonus!
        if (
          colony.resources[matchingIncoming.wantItem] >= matchingIncoming.wantAmount &&
          partner.resources[matchingIncoming.giveItem] >= matchingIncoming.giveAmount
        ) {
          colony.resources[matchingIncoming.wantItem] = round1(
            colony.resources[matchingIncoming.wantItem] - matchingIncoming.wantAmount,
          )
          partner.resources[matchingIncoming.giveItem] = round1(
            partner.resources[matchingIncoming.giveItem] - matchingIncoming.giveAmount,
          )
          const bonusA = round1(matchingIncoming.giveAmount * 1.15)
          const bonusB = round1(matchingIncoming.wantAmount * 1.15)
          colony.resources[matchingIncoming.giveItem] = round1(colony.resources[matchingIncoming.giveItem] + bonusA)
          partner.resources[matchingIncoming.wantItem] = round1(partner.resources[matchingIncoming.wantItem] + bonusB)
          matchingIncoming.status = 'completed'
          colony.stats.tradesCompleted += 1
          partner.stats.tradesCompleted += 1
          colony.morale = clamp(colony.morale + 3, 0, 100)
          partner.morale = clamp(partner.morale + 3, 0, 100)
          completedTradeThisTick = true
          applied++
          events.push({
            tick: state.tick,
            type: 'trade_completed',
            factionId,
            targetFactionId,
            give: { item: matchingIncoming.wantItem, amount: matchingIncoming.wantAmount },
            receive: { item: matchingIncoming.giveItem, amount: bonusA },
            public: true,
          })
          continue
        }
      }

      // Otherwise create a new trade offer
      const giveItem = VALID_TRADE_ITEMS.has(raw.item) ? raw.item : 'titanium'
      const giveAmount = clamp(Math.round(Number(raw.amount) || 12), 4, 40)
      const defaultWant = giveItem === 'titanium' ? 'crystal' : giveItem === 'crystal' ? 'biomass' : 'titanium'
      const wantItem = VALID_TRADE_ITEMS.has(raw.meta?.want) && raw.meta.want !== giveItem ? raw.meta.want : defaultWant
      const wantAmount = clamp(Math.round(Number(raw.meta?.wantAmount) || Math.max(4, Math.round(giveAmount * 0.85))), 4, 40)

      if ((colony.resources[giveItem] ?? 0) < giveAmount) {
        rejected++
        continue
      }
      // Limit open offers per pair
      const existingOpen = state.tradeOffers.filter((o) => o.from === factionId && o.to === targetFactionId && o.status === 'open')
      if (existingOpen.length >= 2) {
        rejected++
        continue
      }
      const offer = {
        id: `T${state.nextTradeSeq++}`,
        from: factionId,
        to: targetFactionId,
        giveItem,
        giveAmount,
        wantItem,
        wantAmount,
        status: 'open',
        createdTick: state.tick,
        expiresTick: state.tick + 5,
      }
      state.tradeOffers.push(offer)
      state.mailboxes[targetFactionId].push({
        from: factionId,
        text: `Trade offer ${offer.id}: offering ${giveAmount} ${giveItem} for ${wantAmount} ${wantItem}.`,
        tick: state.tick,
        kind: 'trade',
      })
      applied++
      events.push({
        tick: state.tick,
        type: 'trade_offered',
        factionId,
        targetFactionId,
        offerId: offer.id,
        public: false,
      })
      continue
    }

    // 9. SHIELD_STORM — energize storm/quake shield on target sector or colony-wide network
    if (type === 'shield_storm') {
      const target = raw.target ? getSector(state, raw.target) : null
      if (target) {
        if (target.owner !== factionId) {
          rejected++
          continue
        }
        const eCost = Math.round(8 * ch.shieldCostMult)
        const cCost = Math.round(4 * ch.shieldCostMult)
        if (!spendResources(colony, { energy: eCost, crystal: cCost })) {
          rejected++
          continue
        }
        target.structures.shieldTicks = Math.max(target.structures.shieldTicks, 3)
        colony.stats.stormsShielded += 1
        colony.morale = clamp(colony.morale + 2, 0, 100)
        shieldedTargets.add(target.id)
        applied++
        events.push({ tick: state.tick, type: 'shield_storm', factionId, sectorId: target.id, scope: 'sector', public: false })
      } else {
        const owned = state.sectors.filter((s) => s.owner === factionId)
        if (!owned.length) {
          rejected++
          continue
        }
        const eCost = Math.round((10 + owned.length * 2) * ch.shieldCostMult)
        const cCost = Math.round((5 + Math.floor(owned.length * 0.8)) * ch.shieldCostMult)
        if (!spendResources(colony, { energy: eCost, crystal: cCost })) {
          rejected++
          continue
        }
        for (const s of owned) s.structures.shieldTicks = Math.max(s.structures.shieldTicks, 3)
        colony.stats.stormsShielded += 1
        colony.morale = clamp(colony.morale + 3, 0, 100)
        shieldedTargets.add('__colony__')
        applied++
        events.push({ tick: state.tick, type: 'shield_storm', factionId, scope: 'colony', sectors: owned.length, public: false })
      }
      continue
    }

    // 10. MESSAGE — diplomacy, warnings, barter negotiation
    if (type === 'message') {
      const msgText = String(raw.message || '').trim().slice(0, 280)
      if (!msgText) {
        rejected++
        continue
      }
      const kind = String(raw.meta?.kind || 'diplomacy')
      if (raw.target === 'all') {
        for (const fid of Object.keys(state.mailboxes)) {
          if (fid !== factionId) {
            state.mailboxes[fid].push({ from: factionId, text: msgText, tick: state.tick, kind })
          }
        }
        applied++
      } else if (state.mailboxes[raw.target]) {
        state.mailboxes[raw.target].push({ from: factionId, text: msgText, tick: state.tick, kind })
        applied++
      } else {
        rejected++
      }
      continue
    }

    rejected++
  }

  // Evaluate same-tick Multi-Agent Synergy Combos!
  const recordCombo = (combo, sectorId, bonusText) => {
    colony.stats.synergyCombos = (colony.stats.synergyCombos || 0) + 1
    const ev = {
      tick: state.tick,
      type: 'synergy_combo',
      combo,
      factionId,
      sectorId: sectorId || null,
      bonus: bonusText,
      public: false,
    }
    events.push(ev)
    state.pendingComboEvents.push(ev)
  }

  for (const sid of surveyedSectors) {
    if (minedSectors.has(sid)) {
      colony.resources.titanium = round1(colony.resources.titanium + 6)
      colony.resources.crystal = round1(colony.resources.crystal + 6)
      colony.morale = clamp(colony.morale + 2, 0, 100)
      recordCombo('survey_mine', sid, '+6 titanium, +6 crystal, +2 morale')
    }
    if (raidedSectors.has(sid)) {
      colony.resources.biomass = round1(colony.resources.biomass + 8)
      colony.resources.titanium = round1(colony.resources.titanium + 5)
      colony.morale = clamp(colony.morale + 3, 0, 100)
      recordCombo('survey_raid', sid, '+8 biomass, +5 titanium, +3 morale')
    }
  }
  if (builtSectors.size > 0 && shieldedTargets.size > 0) {
    colony.resources.energy = round1(clamp(colony.resources.energy + 6, 0, 220))
    for (const sid of builtSectors) {
      const bs = state.sectorsById[sid]
      if (bs && bs.owner === factionId) bs.structures.shieldTicks += 1
    }
    colony.morale = clamp(colony.morale + 2, 0, 100)
    recordCombo('fortify_shield', [...builtSectors][0], '+6 energy, +1 shield tick, +2 morale')
  }
  if (completedTradeThisTick && builtSectors.size > 0) {
    colony.resources.energy = round1(clamp(colony.resources.energy + 8, 0, 220))
    colony.morale = clamp(colony.morale + 3, 0, 100)
    recordCombo('trade_expansion', [...builtSectors][0], '+8 energy, +3 morale')
  }

  // Prune dead drones created during raids
  state.drones = state.drones.filter((d) => d.hp > 0)
  state.recentEvents.push(...events)
  if (state.recentEvents.length > 64) state.recentEvents = state.recentEvents.slice(-64)

  return { applied, rejected, events }
}

export function stepWorld(state) {
  if (state.done) return { tickEvents: [], done: true }
  const tickEvents = []
  const hp = state.worldSpec.hazardProfile || {
    kind: 'dust_storm',
    label: 'Frontier Storm',
    cadence: 8,
    duration: 2,
    severity: 0.7,
    heatDelta: -10,
    oxygenDelta: -6,
    structureDmg: 1,
  }

  // 1. Flush same-tick synergy combo events into tickEvents & expire old trade offers
  if (state.pendingComboEvents && state.pendingComboEvents.length > 0) {
    tickEvents.push(...state.pendingComboEvents)
    state.pendingComboEvents = []
  }
  for (const o of state.tradeOffers) {
    if (o.status === 'open' && state.tick >= o.expiresTick) o.status = 'expired'
  }
  state.tradeOffers = state.tradeOffers.filter((o) => o.status === 'open' || state.tick - o.expiresTick <= 2)

  // 1b. Cascading Emergent World Events
  if (state.worldEvent) {
    state.worldEvent.remainingTicks -= 1
    if (state.worldEvent.remainingTicks <= 0) {
      tickEvents.push({
        tick: state.tick,
        type: 'world_event_ended',
        kind: state.worldEvent.kind,
        title: state.worldEvent.title,
        public: true,
      })
      state.worldEvent = null
    }
  }
  if (!state.worldEvent && state.worldEventSchedule && state.worldEventSchedule.length > 0) {
    const nextIdx = state.worldEventSchedule.findIndex((ev) => state.tick >= ev.triggerTick)
    if (nextIdx >= 0) {
      const sched = state.worldEventSchedule.splice(nextIdx, 1)[0]
      const tpl = COLONY_WORLD_EVENTS.find((e) => e.kind === sched.kind) || COLONY_WORLD_EVENTS[0]
      const affectedSectors = []
      if (tpl.kind === 'geothermal_surge') {
        for (const s of state.sectors) {
          if (s.zone === 'belt' || s.zone === 'core') {
            s.veins.geothermal = clamp(s.veins.geothermal + 1, 1, 10)
            s.veins.crystal = round1(s.veins.crystal + 12)
            affectedSectors.push(s.id)
          }
        }
      } else if (tpl.kind === 'meteor_shower') {
        const targets = state.sectors.filter((s) => s.zone === 'rim' || s.zone === 'belt')
        for (let i = 0; i < Math.min(4, targets.length); i++) {
          const pick = targets[(state.tick + i * 3) % targets.length]
          pick.veins.titanium = round1(pick.veins.titanium + 14)
          pick.veins.crystal = round1(pick.veins.crystal + 10)
          affectedSectors.push(pick.id)
        }
        const relicTarget = state.sectors.find((s) => s.zone === 'belt' && !s.owner) || state.sectors.find((s) => s.zone === 'core')
        if (relicTarget) relicTarget.relics += 1
      } else if (tpl.kind === 'wildlife_migration') {
        const wildTargets = state.sectors.filter((s) => !s.owner)
        for (let i = 0; i < Math.min(4, wildTargets.length); i++) {
          const pick = wildTargets[(state.tick + i * 2) % wildTargets.length]
          pick.wildlife.strength = clamp(pick.wildlife.strength + 4, 0, 24)
          affectedSectors.push(pick.id)
        }
      }
      state.worldEvent = {
        kind: tpl.kind,
        title: tpl.title,
        description: tpl.description,
        startedTick: state.tick,
        remainingTicks: tpl.duration,
        affectedSectors: affectedSectors.slice(0, 6),
      }
      state.worldEventHistory.push({ tick: state.tick, kind: tpl.kind, title: tpl.title })
      tickEvents.push({
        tick: state.tick,
        type: 'world_event_started',
        kind: tpl.kind,
        title: tpl.title,
        description: tpl.description,
        public: true,
      })
    }
  }

  // 2. Advance Environmental Weather / Seismic Cycle
  const w = state.weather
  if (w.status === 'active') {
    w.remainingTicks -= 1
    if (w.remainingTicks <= 0) {
      w.status = 'calm'
      w.etaTicks = Math.max(3, (hp.cadence || 8) - 2)
      for (const c of Object.values(state.colonies)) {
        if (c.alive) c.stats.stormsSurvived += 1
      }
      tickEvents.push({ tick: state.tick, type: 'storm_cleared', label: w.label, public: true })
    }
  } else {
    w.etaTicks -= 1
    if (w.etaTicks <= 0) {
      w.status = 'active'
      w.remainingTicks = hp.duration || 2
      const zones = ['all', 'rim', 'belt', 'all']
      w.affectedZone = zones[state.tick % zones.length]
      tickEvents.push({
        tick: state.tick,
        type: 'storm_started',
        kind: w.kind,
        label: w.label,
        affectedZone: w.affectedZone,
        severity: w.severity,
        public: true,
      })
    } else if (w.etaTicks <= 2) {
      w.status = 'warning'
      if (w.etaTicks === 2) {
        tickEvents.push({
          tick: state.tick,
          type: 'storm_warning',
          kind: w.kind,
          label: w.label,
          etaTicks: w.etaTicks,
          public: true,
        })
      }
    }
  }

  // 3. Per-colony power grid, oxygen/heat life-support, hazard effects, and population dynamics
  for (const colony of Object.values(state.colonies)) {
    if (!colony.alive) continue
    const ch = getCharter(colony)
    const pm = computePowerMetrics(state, colony.id)
    const ownedSectors = state.sectors.filter((s) => s.owner === colony.id)

    // Power Grid Update
    const netPower = pm.powerGen - pm.powerUse
    if (netPower >= 0) {
      colony.resources.energy = round1(clamp(colony.resources.energy + netPower, 0, 220))
      colony.brownout = false
    } else {
      const deficit = -netPower
      if (colony.resources.energy >= deficit) {
        colony.resources.energy = round1(colony.resources.energy - deficit)
        colony.brownout = false
      } else {
        colony.resources.energy = 0
        colony.brownout = true
        colony.stats.brownoutTicks += 1
        colony.morale = clamp(colony.morale - 3, 0, 100)
        tickEvents.push({ tick: state.tick, type: 'brownout', factionId: colony.id, public: false })
      }
    }

    // Passive extraction trickle from owned sectors + biomass regeneration
    let geoHeatBonus = 0
    for (const s of ownedSectors) {
      geoHeatBonus += s.structures.reactors * (2.5 + s.veins.geothermal * 0.4)
      if (s.veins.biomass > 0 && s.veins.biomass < 60) {
        s.veins.biomass = round1(Math.min(60, s.veins.biomass + 0.5))
      }
    }

    // Oxygen Loop: habitats + biomass convert into oxygen; population consumes oxygen
    const bioBurn = Math.min(colony.resources.biomass, Math.max(1, Math.ceil(colony.population * 0.14 / ch.oxygenEfficiency)))
    colony.resources.biomass = round1(Math.max(0, colony.resources.biomass - bioBurn))
    const o2Prod = (pm.habitats * 5.2 + bioBurn * 2.4) * ch.oxygenEfficiency * (colony.brownout ? 0.65 : 1.0)
    const o2Use = colony.population * 0.34
    colony.resources.oxygen = round1(clamp(colony.resources.oxygen + o2Prod - o2Use, 0, 200))

    // Heat Loop: reactors + power heaters counter ambient cold
    const surgeHeat = state.worldEvent?.kind === 'geothermal_surge' ? 4 : 0
    const heatGen = 5 + geoHeatBonus + surgeHeat + (colony.brownout ? 0 : 4.5)
    const ambientCool = 7.5 + (state.worldSpec.biome === 'cryo_trench' || state.worldSpec.biome === 'frozen_cavern' || state.worldSpec.biome === 'eclipse_vault' ? 3.5 : 0)
    colony.resources.heat = round1(clamp(colony.resources.heat + heatGen - ambientCool, 0, 100))

    // Active Meteor Shower impact risk on unshielded outposts (vs salvage windfall for shielded/active colonies)
    if (state.worldEvent?.kind === 'meteor_shower') {
      for (const s of ownedSectors) {
        if (s.structures.shieldTicks <= 0 && nextRand(state) < 0.14) {
          colony.morale = clamp(colony.morale - 2, 0, 100)
          if (s.structures.turrets > 1) s.structures.turrets -= 1
          else colony.resources.titanium = round1(colony.resources.titanium + 4) // salvageable meteor slag
          tickEvents.push({
            tick: state.tick,
            type: 'meteor_impact',
            factionId: colony.id,
            sectorId: s.id,
            public: false,
          })
        } else if (s.structures.shieldTicks > 0) {
          colony.resources.crystal = round1(colony.resources.crystal + 2)
        }
      }
    }

    // Active Environmental Storm / Quake Impact
    if (w.status === 'active') {
      let unshieldedCount = 0
      for (const s of ownedSectors) {
        const hit = w.affectedZone === 'all' || s.zone === w.affectedZone
        if (!hit) continue
        const shielded = s.structures.shieldTicks > 0
        if (!shielded) {
          unshieldedCount++
          // Structure damage chance on severe unshielded quakes/acid/EMP
          if ((hp.structureDmg || 1) >= 2 && nextRand(state) < 0.28 * s.hazardLevel) {
            if (s.structures.turrets > 0) s.structures.turrets -= 1
            else if (s.structures.reactors > 1) s.structures.reactors -= 1
            tickEvents.push({
              tick: state.tick,
              type: 'storm_structure_damage',
              factionId: colony.id,
              sectorId: s.id,
              public: false,
            })
          }
        }
      }
      const exposedRatio = ownedSectors.length > 0 ? unshieldedCount / ownedSectors.length : 1
      const mitigation = 1 - 0.72 * (1 - exposedRatio) // fully shielded cuts 72% of heat/o2 drop
      colony.resources.heat = round1(clamp(colony.resources.heat + (hp.heatDelta || -10) * mitigation, 0, 100))
      colony.resources.oxygen = round1(clamp(colony.resources.oxygen + (hp.oxygenDelta || -6) * mitigation, 0, 200))
      if (exposedRatio > 0.5 && (hp.severity || 0.7) >= 0.8 && nextRand(state) < 0.4) {
        colony.population = Math.max(0, colony.population - 1)
      }
    }

    // Survival Attrition or Population Growth
    if (colony.resources.oxygen <= 0) {
      colony.stats.hypoxiaTicks += 1
      colony.population = Math.max(0, colony.population - 2)
      colony.morale = clamp(colony.morale - 8, 0, 100)
      tickEvents.push({ tick: state.tick, type: 'hypoxia_alert', factionId: colony.id, public: false })
    }
    if (colony.resources.heat < 20) {
      colony.stats.freezeTicks += 1
      colony.population = Math.max(0, colony.population - 1)
      colony.morale = clamp(colony.morale - 5, 0, 100)
      tickEvents.push({ tick: state.tick, type: 'thermal_alert', factionId: colony.id, public: false })
    }
    if (
      colony.resources.oxygen >= 40 &&
      colony.resources.heat >= 38 &&
      colony.resources.biomass >= 8 &&
      colony.population < pm.habitatCap
    ) {
      colony.population += 1
      colony.morale = clamp(colony.morale + 1, 0, 100)
    }

    // Repair drones parked on owned sectors
    for (const d of state.drones) {
      if (d.factionId === colony.id && d.hp > 0 && d.hp < d.maxHp) {
        const s = state.sectorsById[d.sectorId]
        if (s && s.owner === colony.id) d.hp = Math.min(d.maxHp, d.hp + 3)
      }
    }

    // Evaluate Private Secret Agenda progress & completion
    evaluateColonyAgendaProgress(state, colony)
    if (colony.secretAgenda && !colony.secretAgenda.completed && colony.secretAgenda.progress >= colony.secretAgenda.target) {
      colony.secretAgenda.completed = true
      colony.secretAgenda.completedTick = state.tick
      colony.morale = clamp(colony.morale + 8, 0, 100)
      tickEvents.push({
        tick: state.tick,
        type: 'secret_agenda_completed',
        factionId: colony.id,
        agendaId: colony.secretAgenda.id,
        bonusPoints: colony.secretAgenda.bonusPoints,
        public: false,
      })
    }

    // Check colony survival
    if (colony.population <= 0 || (ownedSectors.length === 0 && pm.activeDrones === 0)) {
      colony.alive = false
      colony.population = 0
      tickEvents.push({ tick: state.tick, type: 'colony_collapsed', factionId: colony.id, public: true })
    }
  }

  // 4. Indigenous Wildlife Swarms (regeneration & opportunistic raids on adjacent inhabited sectors)
  for (const s of state.sectors) {
    if (s.structures.shieldTicks > 0) s.structures.shieldTicks -= 1
    if (!s.owner && s.wildlife.strength > 0) {
      // Wildlife slowly regrows in untouched wild nests
      if (s.wildlife.strength < 24 && nextRand(state) < 0.25) {
        s.wildlife.strength += 1
      }
      // Swarm an adjacent colony sector?
      const migAggr = state.worldEvent?.kind === 'wildlife_migration' ? 0.15 : 0
      if (nextRand(state) < (s.wildlife.aggression + migAggr) * 0.24) {
        const preySectors = s.neighbors
          .map((nid) => state.sectorsById[nid])
          .filter((ns) => ns && ns.owner && state.colonies[ns.owner]?.alive)
        if (preySectors.length > 0) {
          const prey = preySectors[randInt(state, 0, preySectors.length - 1)]
          const defender = state.colonies[prey.owner]
          const defCh = getCharter(defender)
          const defDrones = state.drones.filter(
            (d) => d.factionId === prey.owner && d.sectorId === prey.id && d.hp > 0 && d.role === 'combat',
          )
          const turretEff = defender.brownout ? 0.5 : 1.0
          const defense =
            prey.structures.turrets * 11 * defCh.turretPowerMult * turretEff +
            defDrones.reduce((sum, d) => sum + d.hp * 0.55, 0) +
            (prey.structures.shieldTicks > 0 ? 4 : 0) +
            3
          const swarmAtk = s.wildlife.strength * 0.85

          if (defense >= swarmAtk) {
            const salvageBio = round1(5 * defCh.salvageMult)
            defender.resources.biomass = round1(defender.resources.biomass + salvageBio)
            s.wildlife.strength = Math.max(0, s.wildlife.strength - 4)
            if (s.wildlife.strength === 0) defender.stats.wildlifeCleared += 1
            tickEvents.push({
              tick: state.tick,
              type: 'wildlife_repelled',
              factionId: prey.owner,
              sectorId: prey.id,
              public: false,
            })
          } else {
            // Wildlife breaches perimeter: drains biomass, damages drones, shakes morale
            defender.resources.biomass = round1(Math.max(0, defender.resources.biomass - 7))
            defender.morale = clamp(defender.morale - 4, 0, 100)
            for (const d of defDrones) d.hp = Math.max(0, d.hp - 6)
            if (prey.structures.turrets === 0 && defender.population > 4) {
              defender.population = Math.max(0, defender.population - 1)
            }
            tickEvents.push({
              tick: state.tick,
              type: 'wildlife_attack',
              factionId: prey.owner,
              sectorId: prey.id,
              public: false,
            })
          }
        }
      }
    }
  }

  // Prune dead drones
  state.drones = state.drones.filter((d) => d.hp > 0)

  // Refresh lastSeen snapshots for currently live-visible sectors
  for (const fid of Object.keys(state.colonies)) {
    for (const s of state.sectors) {
      if (s.surveyedBy[fid] && isSectorLiveVisible(state, s, fid)) {
        updateLastSeen(state, s, fid)
      }
    }
  }

  state.tick += 1
  const aliveCount = Object.values(state.colonies).filter((c) => c.alive).length
  state.done = state.tick >= state.maxTicks || aliveCount <= 1

  state.recentEvents.push(...tickEvents)
  if (state.recentEvents.length > 64) state.recentEvents = state.recentEvents.slice(-64)

  return { tickEvents, done: state.done }
}

export function scoreWorld(state) {
  const standings = Object.values(state.colonies).map((c) => {
    const s = computeFactionScore(state, c.id)
    return {
      factionId: c.id,
      name: c.name,
      charter: c.charter,
      style: c.style,
      alive: c.alive,
      score: s.total,
      breakdown: s.breakdown,
      stats: {
        population: c.population,
        relics: c.resources.relics,
        ownedSectors: s.power.ownedCount,
        reactors: s.power.reactors,
        habitats: s.power.habitats,
        turrets: s.power.turrets,
        drones: s.power.activeDrones,
        sectorsSurveyed: c.stats.sectorsSurveyed,
        raidsWon: c.stats.raidsWon,
        tradesCompleted: c.stats.tradesCompleted,
        wildlifeCleared: c.stats.wildlifeCleared,
        stormsShielded: c.stats.stormsShielded,
        synergyCombos: c.stats.synergyCombos || 0,
        morale: c.morale,
        secretAgendaCompleted: Boolean(c.secretAgenda?.completed),
      },
    }
  })

  // Sort: alive colonies first, then score descending, then relics, then factionId for deterministic ties
  standings.sort((a, b) => {
    if (a.alive !== b.alive) return a.alive ? -1 : 1
    if (b.score !== a.score) return b.score - a.score
    if (b.stats.relics !== a.stats.relics) return b.stats.relics - a.stats.relics
    return a.factionId.localeCompare(b.factionId)
  })
  standings.forEach((row, idx) => {
    row.rank = idx + 1
  })

  const winner = standings[0]
  const runnerUp = standings[1]
  const margin = runnerUp ? round1(winner.score - runnerUp.score) : winner.score
  const summary = winner
    ? `${winner.name} (${winner.charter}) wins ${state.worldSpec.title} with ${winner.score} pts (+${margin} over ${runnerUp?.name || 'field'}), ${winner.stats.relics} relics, ${winner.stats.ownedSectors} sectors, pop ${winner.stats.population}.`
    : `No surviving colonies on ${state.worldSpec.title}.`

  return {
    standings,
    winnerId: winner ? winner.factionId : null,
    summary,
  }
}

// ============================================================================
// Baseline Faction Codebases (doctrine.ts + worker_directives.json + strategy.md)
// Supports: 'weak_baseline', 'balanced', 'industrial', 'raider', 'eco_fortress'
// ============================================================================

const DIRECTIVES_BY_STYLE = {
  weak_baseline: {
    foreman:
      'Maybe consider doing whatever seems fine across the colony without rushing anything. Sometimes wait, sometimes idle, or perhaps save resources for later cycles instead of building habitats, reactors, or mining right away. Remember there are many possible sectors and many minerals like titanium, crystal, biomass, and energy, so avoid rushing build_habitat or build_reactor too fast and avoid relic rush while thinking carefully about every single detail of frontier logistics, inventory balancing, morale fluctuations, long-term planetary geology, and general administrative overhead across the expedition charter.',
    defense_ai:
      'Consider staying calm and avoid shield_storm unless absolutely necessary, avoid raid_rival, avoid clear_wildlife, and mostly hold_position while conserving energy for unspecified future contingencies across all sectors and perimeter zones regardless of approaching weather or wildlife reports.',
    surveyor:
      'Wander slowly around the outer rim and avoid core_relics or geothermal_vent rushing. Prefer rim_patrol over deep frontier discovery so scouts stay safe near the landing pad without taking unnecessary trips toward unknown caverns or high-value vaults.',
  },
  balanced: {
    foreman:
      'Prioritize build_reactor when netPower < 4. Prioritize build_habitat when oxygen < 55 or population near cap. Prioritize mine_relic whenever relic available. Prefer expand_mine and train_worker for steady growth, and accept_trade when offered.',
    defense_ai:
      'Always prioritize shield_storm during storm warning or active storm. Prioritize build_turret on exposed border sectors. Prefer clear_wildlife on high-value veins, and raid_rival only when combat drones outnumber enemy turrets.',
    surveyor:
      'Prioritize core_relics and belt_expansion to uncover alien relics and rich crystal/titanium veins. Prefer geothermal_vent when power is tight. Avoid rim_patrol once inner frontier is reachable.',
  },
  industrial: {
    foreman:
      'Always prioritize build_reactor on high geothermal sectors and expand_mine on titanium and crystal veins. Prioritize train_worker to maximize extraction throughput. Build habitats as needed to sustain population and power growth.',
    defense_ai:
      'Prioritize shield_storm before storms hit reactors. Prioritize build_turret on rich mining sectors and clear_wildlife to unlock new titanium/geothermal belts. Avoid reckless raid_rival unless heavily ahead.',
    surveyor:
      'Prioritize geothermal_vent and belt_expansion to locate massive titanium deposits and thermal rifts, then pivot to core_relics once industry scales.',
  },
  raider: {
    foreman:
      'Prioritize mine_relic and train_combat to field an overwhelming strike force. Build reactors when netPower < 5 and habitats only to keep oxygen and drone cap healthy. Prefer expand_mine on crystal and titanium for weapons.',
    defense_ai:
      'Always prioritize raid_rival against weakly defended rival outposts and clear_wildlife for salvage biomass! Prioritize shield_storm only during active severe storms. Avoid passive hold_position.',
    surveyor:
      'Prioritize rival_recon and core_relics to expose lightly guarded rival sectors and relic vaults for immediate strikes. Avoid rim_patrol.',
  },
  eco_fortress: {
    foreman:
      'Always prioritize build_habitat, accept_trade, and expand_mine on biomass and crystal to lock in oxygen, population growth, and barter dividends. Prioritize build_reactor whenever netPower < 6 and mine_relic on secured sectors.',
    defense_ai:
      'Always prioritize shield_storm before every storm and build_turret to turn owned sectors into an impenetrable fortress. Prefer clear_wildlife near biodomes; avoid raid_rival.',
    surveyor:
      'Prioritize core_relics and belt_expansion to claim fertile biomass basins and relic vaults early. Prefer geothermal_vent for clean heating; avoid rival_recon provocations.',
  },
}

const STRATEGIES_BY_STYLE = {
  weak_baseline: `# Weak Baseline Strategy
- Minimal reactive play with unfocused standing directives.
- Rarely shields storms, delays surveying the core, and under-invests in extraction and defense.
`,
  balanced: `# Balanced Expedition Playbook
- Survey aggressively toward belt & core relic vaults with scout drones.
- Keep power grid net-positive, oxygen > 50, heat > 45, and shield ahead of storm warnings.
- Clear adjacent wildlife nests with combat drones, accept profitable trades, and exploit undefended relics.
`,
  industrial: `# Deep-Core Industrial Playbook
- Rush geothermal reactors and heavy titanium/crystal extraction with expanded worker drone fleets.
- Fortify high-yield mining hubs with turrets and storm shields, then sweep core relics with superior economy.
`,
  raider: `# Militant Salvager Playbook
- Recon rival borders and relic vaults early, fabricate combat drones, and raid lightly defended outposts or wildlife nests.
- Convert salvage and loot into rapid relic extraction and territorial dominance while keeping life-support online.
`,
  eco_fortress: `# Eco-Fortress Playbook
- Maximize biodomes, oxygen/heat stability, storm shielding, and mutual trade dividends for massive prosperity & survival scores.
- Ring secured relic and biomass sectors with automated turrets to deter rival raids.
`,
}

function buildStrongDoctrine(style) {
  const isEco = style === 'eco_fortress'
  const isRaider = style === 'raider'
  const isIndustrial = style === 'industrial'
  const turretCap = isEco ? 3 : 2
  return `// Colony Frontier Tactical Doctrine (${style}) — Thermodynamic GridSolver & 2-Tick Deficit Forecasting
const style: string = '${style}';
const isEco = ${isEco};
const isRaider = ${isRaider};
const isIndustrial = ${isIndustrial};
const acts: ActionProposal[] = [];
const extra = ctx.extra || {};
const res = ctx.resources || {};
const nodes = ctx.nodes || [];
const units = ctx.units || [];
const weather = extra.weather || { status: 'calm', etaTicks: 9 };
const incomingTrades = extra.incomingTrades || [];
const rivals = (extra.rivals || []).filter((r: any) => r.alive);
const grid = extra.gridSolver || {};
const forecast: any[] = grid.stormImpactForecast || [];
const busTopology: any[] = grid.busTopology || [];
const budget = grid.capacityBudget || {};
const t1 = forecast[0] || { stormActive: false, projectedEnergy: res.energy || 50, projectedHeat: res.heat || 60, projectedOxygen: res.oxygen || 70, brownoutRisk: false, thermalDeficitRisk: false, oxygenDeficitRisk: false, unshieldedSectors: 0 };
const t2 = forecast[1] || t1;

const busById: Record<string, any> = {};
for (let i = 0; i < busTopology.length; i++) busById[busTopology[i].sectorId] = busTopology[i];

// 2-tick thermodynamic deficit forecasting
const powerDeficit2Tick = t1.brownoutRisk || t2.brownoutRisk || (grid.netPowerFlow ?? extra.netPower ?? 0) < (isIndustrial ? 8 : 5) || t2.projectedEnergy < 14;
const thermalDeficit2Tick = t1.thermalDeficitRisk || t2.thermalDeficitRisk || t2.projectedHeat < 40 || ((grid.thermalLoad?.netThermalDelta ?? 0) < -1.5 && (res.heat ?? 60) < 55);
const oxygenDeficit2Tick = t1.oxygenDeficitRisk || t2.oxygenDeficitRisk || t2.projectedOxygen < 48 || ((grid.oxygenDelta?.netOxygenDelta ?? 0) < 0 && (res.oxygen ?? 80) < 70);
const stormIn2Ticks = weather.status === 'warning' || weather.status === 'active' || t1.stormActive || t2.stormActive;

// Constrained capacity budgeting (reserve storm-shield energy & crystal before discretionary spending!)
let remTi = Number(res.titanium || 0);
let remCr = Number(res.crystal || 0);
let remBio = Number(res.biomass || 0);
let remEnergy = Number(res.energy || 0);
const shieldNeedE = stormIn2Ticks && (t1.unshieldedSectors > 0 || t2.unshieldedSectors > 0) ? Number(budget.shieldColonyCost?.energy || 14) : 0;
const shieldNeedCr = stormIn2Ticks && (t1.unshieldedSectors > 0 || t2.unshieldedSectors > 0) ? Number(budget.shieldColonyCost?.crystal || 7) : 0;

const owned = nodes.filter((n: any) => n.explored && n.owner === ctx.factionId);
const explored = nodes.filter((n: any) => n.explored);
const unexploredAdj = nodes.filter((n: any) => !n.explored && n.adjacentToOwned);

const scouts = units.filter((u: any) => u.role === 'scout');
const workers = units.filter((u: any) => u.role === 'worker');
const fighters = units.filter((u: any) => u.role === 'combat');

const ownedIds = new Set(owned.map((n: any) => n.id));
const unitSectorIds = new Set(units.map((u: any) => u.sectorId));
const isReach1 = (n: any) =>
  ownedIds.has(n.id) || unitSectorIds.has(n.id) || (n.neighbors || []).some((id: string) => ownedIds.has(id) || unitSectorIds.has(id));

// Delegate 1: Foreman sets economic/construction priority using 2-tick thermodynamic forecast
const foremanOpts = ['build_reactor', 'build_habitat', 'mine_relic', 'expand_mine', 'train_worker', 'train_combat', 'accept_trade'];
const foremanFocus = await ctx.delegate(
  'foreman',
  'Select primary colony operations focus this tick',
  foremanOpts,
  {
    netPower: grid.netPowerFlow ?? extra.netPower,
    projectedHeat2T: t2.projectedHeat,
    projectedO2_2T: t2.projectedOxygen,
    powerDeficit2Tick,
    thermalDeficit2Tick,
    oxygenDeficit2Tick,
    titanium: remTi,
    crystal: remCr,
    biomass: remBio,
    popHeadroom: budget.habitatPopHeadroom ?? ((extra.habitatCap ?? 30) - (extra.population ?? 20)),
    incomingTrades: incomingTrades.length,
    style,
  },
);

// Delegate 2: Defense AI (if storm/threat/rivals visible) OR Surveyor (if frontier unexplored)
const wildTargets = explored.filter(
  (n: any) => !n.owner && (n.wildlife?.strength || 0) > 0 && isReach1(n),
);
const rivalTargets = explored.filter(
  (n: any) => n.owner && n.owner !== ctx.factionId && n.visible && isReach1(n),
);

let defenseFocus = 'hold_position';
let surveyFocus = 'belt_expansion';

if (stormIn2Ticks || rivalTargets.length > 0 || (wildTargets.length > 0 && fighters.length >= 1) || (ctx.tick % 2 === 1)) {
  defenseFocus = await ctx.delegate(
    'defense_ai',
    'Select defense, storm-shielding, or raiding stance this tick',
    ['shield_storm', 'build_turret', 'clear_wildlife', 'raid_rival', 'hold_position'],
    {
      weatherStatus: weather.status,
      stormIn2Ticks,
      unshieldedT1: t1.unshieldedSectors,
      unshieldedT2: t2.unshieldedSectors,
      fighters: fighters.length,
      wildTargets: wildTargets.length,
      rivalTargets: rivalTargets.length,
      energy: remEnergy,
      crystal: remCr,
    },
  );
} else if (unexploredAdj.length > 0) {
  surveyFocus = await ctx.delegate(
    'surveyor',
    'Choose frontier survey direction for rover scouts',
    ['core_relics', 'belt_expansion', 'geothermal_vent', 'rival_recon', 'rim_patrol'],
    {
      unexplored: unexploredAdj.length,
      tick: ctx.tick,
      scouts: scouts.length,
    },
  );
}

// 1. Proactive Storm Shielding driven by 2-tick stormImpactForecast
const unshieldedOwned = owned.filter((n: any) => {
  const b = busById[n.id];
  const shieldRem = b ? b.shieldTicksRemaining : (n.structures?.shieldTicks || 0);
  return shieldRem <= (t2.stormActive && !t1.stormActive ? 1 : 0);
});
if (
  (stormIn2Ticks || defenseFocus === 'shield_storm') &&
  unshieldedOwned.length > 0 &&
  remEnergy >= 10 &&
  remCr >= 5
) {
  const colE = Number(budget.shieldColonyCost?.energy || (10 + owned.length * 2));
  const colCr = Number(budget.shieldColonyCost?.crystal || (5 + Math.floor(owned.length * 0.8)));
  if (remEnergy >= colE && remCr >= colCr) {
    acts.push(ctx.act('shield_storm', {}));
    remEnergy -= colE;
    remCr -= colCr;
  } else {
    const riskSorted = [...unshieldedOwned].sort((a: any, b: any) => {
      const ba = busById[a.id];
      const bb = busById[b.id];
      const ra = (ba?.powerGen || 0) + (a.id === extra.homeSectorId ? 40 : 0);
      const rb = (bb?.powerGen || 0) + (b.id === extra.homeSectorId ? 40 : 0);
      return rb - ra;
    });
    acts.push(ctx.act('shield_storm', { target: riskSorted[0].id }));
    remEnergy -= 8;
    remCr -= 4;
  }
}

// 2. Frontier Surveying (preserve shield reserve energy)
const availSurveyE = Math.max(0, remEnergy - (acts.some((a) => a.type === 'shield_storm') ? 0 : shieldNeedE * 0.5));
if (unexploredAdj.length > 0 && availSurveyE >= 6) {
  const scored = [...unexploredAdj].sort((a: any, b: any) => {
    const zVal = (z: string) =>
      surveyFocus === 'core_relics'
        ? z === 'core' ? 4 : z === 'belt' ? 2 : 0
        : surveyFocus === 'rim_patrol'
          ? z === 'rim' ? 3 : 1
          : z === 'core' ? 3 : z === 'belt' ? 2 : 1;
    const tVal = (t: string) =>
      (surveyFocus === 'geothermal_vent' || powerDeficit2Tick || thermalDeficit2Tick) && t === 'vent'
        ? 4
        : t === 'relic_vault'
          ? 3
          : 0;
    return (zVal(b.zone) + tVal(b.terrain)) - (zVal(a.zone) + tVal(a.terrain));
  });
  acts.push(ctx.act('survey', { target: scored[0].id }));
  remEnergy -= 3;
  if (scouts.length >= 2 && scored.length > 1 && remEnergy >= 10) {
    acts.push(ctx.act('survey', { target: scored[1].id }));
    remEnergy -= 3;
  }
}

// 3. Constrained Capacity Budgeting: Reactors (highest marginalReactorGain bus node!) & Habitats
const reactorCostTi = Number(budget.reactorCost?.titanium || 22);
const reactorCostCr = Number(budget.reactorCost?.crystal || 10);
const habCostTi = Number(budget.habitatCost?.titanium || 24);
const habCostBio = Number(budget.habitatCost?.biomass || 12);

const needPower = powerDeficit2Tick || thermalDeficit2Tick || extra.brownout || foremanFocus === 'build_reactor';
if (needPower && remTi >= reactorCostTi && remCr >= reactorCostCr) {
  const reactorSite = [...owned]
    .filter((n: any) => (n.structures?.reactors || 0) < 3)
    .sort((a: any, b: any) => {
      const ga = busById[a.id]?.marginalReactorGain ?? (14 + (a.veins?.geothermal || 0) * 2.2);
      const gb = busById[b.id]?.marginalReactorGain ?? (14 + (b.veins?.geothermal || 0) * 2.2);
      return gb - ga;
    })[0];
  if (reactorSite) {
    acts.push(ctx.act('build_reactor', { target: reactorSite.id }));
    remTi -= reactorCostTi;
    remCr -= reactorCostCr;
  }
}

const popHeadroom = budget.habitatPopHeadroom ?? ((extra.habitatCap ?? 30) - (extra.population ?? 20));
const needHab = oxygenDeficit2Tick || popHeadroom <= 4 || foremanFocus === 'build_habitat';
if (needHab && remTi >= habCostTi && remBio >= habCostBio) {
  const claimable = explored
    .filter((n: any) => !n.owner && (n.wildlife?.strength || 0) === 0 && isReach1(n))
    .sort((a: any, b: any) => (b.relics || 0) * 50 + (b.veins?.crystal || 0) + (b.veins?.biomass || 0) - ((a.relics || 0) * 50 + (a.veins?.crystal || 0) + (a.veins?.biomass || 0)))[0];
  const habSite = claimable || owned.find((n: any) => (n.structures?.habitats || 0) < 3);
  if (habSite) {
    acts.push(ctx.act('build_habitat', { target: habSite.id }));
    remTi -= habCostTi;
    remBio -= habCostBio;
  }
}

// 4. Relic Extraction & Depletion-Aware Mining (prioritize high remaining vein life & needed deficit inputs)
const mineable = explored.filter(
  (n: any) =>
    ((n.owner === ctx.factionId) || (!n.owner && (n.wildlife?.strength || 0) === 0)) &&
    isReach1(n),
);
const relicSites = mineable.filter((n: any) => (n.relics || 0) > 0 && (n.wildlife?.strength || 0) === 0);
const minedIds = new Set<string>();

for (const rs of relicSites.slice(0, 2)) {
  if (remEnergy < 3) break;
  acts.push(ctx.act('mine', { target: rs.id, item: 'relic' }));
  remEnergy -= 3;
  minedIds.add(rs.id);
}

const wantItem =
  (oxygenDeficit2Tick || remBio < 22)
    ? 'biomass'
    : (remCr < 22 + shieldNeedCr)
      ? 'crystal'
      : 'titanium';
const veinSites = mineable
  .filter((n: any) => !minedIds.has(n.id) && ((n.veins?.[wantItem] || 0) > 4 || (n.veins?.titanium || 0) > 4 || (n.veins?.crystal || 0) > 4))
  .sort((a: any, b: any) => {
    const scoreN = (n: any) => {
      const bus = busById[n.id];
      const depPenalty = bus?.veinDepletionRate ? bus.veinDepletionRate.depletionRate * 12 : 0;
      const veinTicks = bus?.veinDepletionRate?.[wantItem] || 0;
      return (n.owner ? 0 : 20) + (n.veins?.[wantItem] || 0) * 1.4 + veinTicks * 4 + (n.veins?.crystal || 0) * 0.8 + (n.veins?.titanium || 0) * 0.6 - depPenalty;
    };
    return scoreN(b) - scoreN(a);
  });

for (const vs of veinSites.slice(0, Math.min(3, Math.max(1, workers.length)))) {
  if (remEnergy < 3) break;
  const bestItem =
    (vs.veins?.[wantItem] || 0) >= 6
      ? wantItem
      : (vs.veins?.crystal || 0) >= 6
        ? 'crystal'
        : (vs.veins?.titanium || 0) >= 6
          ? 'titanium'
          : 'biomass';
  acts.push(ctx.act('mine', { target: vs.id, item: bestItem }));
  remEnergy -= 3;
  minedIds.add(vs.id);
}

// 5. Turrets & Drone Fleet Growth (only if netPowerFlow has bus headroom >= 3!)
const borderOwned = owned.filter((n: any) =>
  (n.neighbors || []).some((nid: string) => {
    const nb = nodes.find((x: any) => x.id === nid);
    return nb && nb.explored && ((nb.owner && nb.owner !== ctx.factionId) || (nb.wildlife?.strength || 0) > 0);
  }),
);
const turretTarget = (borderOwned.length ? borderOwned : owned).find((n: any) => (n.structures?.turrets || 0) < ${turretCap});
const powerHeadroom = (grid.netPowerFlow ?? extra.netPower ?? 0) - (needPower ? 0 : 0);
if (
  (defenseFocus === 'build_turret' || isEco || borderOwned.length > 0) &&
  turretTarget &&
  powerHeadroom >= 3 &&
  remTi >= 18 &&
  remCr >= 8 + (acts.some((a) => a.type === 'shield_storm') ? 0 : shieldNeedCr * 0.5)
) {
  acts.push(ctx.act('build_turret', { target: turretTarget.id }));
  remTi -= 18;
  remCr -= 8;
}

const droneSlotsLeft = budget.droneSlotsLeft ?? Math.max(0, (extra.maxDrones || 12) - units.length);
if (droneSlotsLeft > 0 && remTi >= 18 && !t1.brownoutRisk) {
  let trainRole = 'worker';
  if (scouts.length < 2 && unexploredAdj.length > 0 && remCr >= 6) trainRole = 'scout';
  else if ((isRaider || foremanFocus === 'train_combat' || fighters.length < 2) && remCr >= 8) trainRole = 'combat';
  else if (workers.length < 4 && remCr >= 4) trainRole = 'worker';
  else if (remCr >= 8) trainRole = 'combat';
  acts.push(ctx.act('train_drone', { item: trainRole, target: extra.homeSectorId }));
}

// 6. Combat: Wildlife Clearing & Opportunistic Rival Raids
if (fighters.length >= 1 && remEnergy >= 5) {
  const bestRival = [...rivalTargets].sort((a: any, b: any) => {
    const defScore = (n: any) => (n.structures?.turrets || 0) * 14 + (n.enemyDrones || 0) * 15 - (n.relics || 0) * 12;
    return defScore(a) - defScore(b);
  })[0];
  const bestWild = [...wildTargets].sort((a: any, b: any) => {
    const val = (n: any) => (n.relics || 0) * 50 + (n.veins?.crystal || 0) + (n.veins?.titanium || 0) - (n.wildlife?.strength || 0) * 2;
    return val(b) - val(a);
  })[0];

  const myAtk = fighters.reduce((s: number, d: any) => s + (d.hp || 20) * 0.55, 0);
  if (
    bestRival &&
    (defenseFocus === 'raid_rival' || isRaider) &&
    myAtk > (bestRival.structures?.turrets || 0) * 13 + (bestRival.enemyDrones || 0) * 14 + 4
  ) {
    acts.push(ctx.act('raid', { target: bestRival.id, amount: fighters.length }));
  } else if (bestWild && myAtk >= (bestWild.wildlife?.strength || 10) * 0.95) {
    acts.push(ctx.act('raid', { target: bestWild.id, amount: fighters.length }));
  }
}

// 7. Inter-Colony Trade & Diplomacy
if (incomingTrades.length > 0) {
  const offer = incomingTrades.find((o: any) => (res[o.wantItem] || 0) >= o.wantAmount + 6);
  if (offer) {
    acts.push(
      ctx.act('trade_offer', {
        target: offer.from,
        item: offer.wantItem,
        amount: offer.wantAmount,
        meta: { acceptOfferId: offer.id },
      }),
    );
  }
} else if (rivals.length > 0 && ctx.tick % 4 === 1 && !isRaider) {
  const partner = rivals[ctx.tick % rivals.length];
  if (remTi > 45 && remCr < 25) {
    acts.push(ctx.act('trade_offer', { target: partner.factionId, item: 'titanium', amount: 12, meta: { want: 'crystal', wantAmount: 9 } }));
  } else if (remBio > 38 && remTi < 30) {
    acts.push(ctx.act('trade_offer', { target: partner.factionId, item: 'biomass', amount: 10, meta: { want: 'titanium', wantAmount: 10 } }));
  } else if (remCr > 36 && remBio < 22) {
    acts.push(ctx.act('trade_offer', { target: partner.factionId, item: 'crystal', amount: 10, meta: { want: 'biomass', wantAmount: 10 } }));
  }
}

if (ctx.tick === 0 && rivals.length > 0) {
  acts.push(ctx.send(rivals[0].factionId, 'Colony transponder online. Open to mineral barter on peaceful sectors.', 'diplomacy'));
}

return acts.slice(0, 10);
`
}

function buildWeakBaselineDoctrine() {
  return `// Weak Baseline Doctrine (passive, unfocused worker delegation, poor survival planning)
const acts: ActionProposal[] = [];
const extra = ctx.extra || {};
const res = ctx.resources || {};
const nodes = ctx.nodes || [];
const owned = nodes.filter((n: any) => n.explored && n.owner === ctx.factionId);
const unexploredAdj = nodes.filter((n: any) => !n.explored && n.adjacentToOwned);

const focus = await ctx.delegate(
  'foreman',
  'Pick a casual activity for the colony',
  ['idle_conserve', 'mine_home', 'build_habitat', 'build_reactor'],
  { tick: ctx.tick, titanium: res.titanium },
);

const stance = await ctx.delegate(
  'defense_ai',
  'Pick a passive stance',
  ['hold_position', 'shield_storm', 'build_turret'],
  { weather: extra.weather?.status },
);

if (focus === 'mine_home' && owned.length > 0) {
  acts.push(ctx.act('mine', { target: owned[0].id, item: 'titanium' }));
} else if (focus === 'build_habitat' && owned.length > 0 && (res.titanium || 0) >= 35 && (res.biomass || 0) >= 18) {
  acts.push(ctx.act('build_habitat', { target: owned[0].id }));
} else if (focus === 'build_reactor' && owned.length > 0 && (res.titanium || 0) >= 35 && (res.crystal || 0) >= 16) {
  acts.push(ctx.act('build_reactor', { target: owned[0].id }));
} else if (owned.length > 0 && ctx.tick % 3 === 0) {
  acts.push(ctx.act('mine', { target: owned[0].id, item: 'titanium' }));
}

if (unexploredAdj.length > 0 && ctx.tick % 5 === 0) {
  acts.push(ctx.act('survey', { target: unexploredAdj[0].id }));
}

if (stance === 'build_turret' && owned.length > 0 && (res.titanium || 0) >= 40 && (res.crystal || 0) >= 20) {
  acts.push(ctx.act('build_turret', { target: owned[0].id }));
}

return acts;
`
}

export function baselineCodebase(worldSpec, factionId, style = 'balanced') {
  const normalized = DIRECTIVES_BY_STYLE[style] ? style : 'balanced'
  return {
    doctrine: normalized === 'weak_baseline' ? buildWeakBaselineDoctrine() : buildStrongDoctrine(normalized),
    directives: { ...DIRECTIVES_BY_STYLE[normalized] },
    strategy: STRATEGIES_BY_STYLE[normalized],
  }
}
