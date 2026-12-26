// Engine Family #13: Orbital Megastructure
// Dyson-Swarm Engineering, Zero-G Supply Chains, Kessler Debris Fields, Treaty Arbitration & Solar-Flare Survival.
// Implements the Unified Self-Play Arena Contract (`../core/contract.mjs`).

import { hashString, makeRng } from '../core/contract.mjs'

export const FAMILY_ID = 'orbital-megastructure'

export const FAMILY_META = {
  id: FAMILY_ID,
  title: 'Orbital Megastructure',
  genre: 'Dyson-Swarm Engineering, Zero-G Supply Chains, Kessler Debris Fields, Treaty Arbitration & Solar-Flare Survival',
  description:
    'Rival Orbital Consortia assemble a multi-phase Dyson Swarm across 16-to-24 concentric orbital shells linked by exact delta-V transfer corridors while surviving synchronized Solar Flare CMEs, containing chain-reaction Kessler debris cascades, defending asteroid tethers, litigating Orbital Council treaties, and racing for patent royalties under strict optical-radar fog-of-war.',
  mechanics: [
    'concentric-orbital-shells',
    'exact-delta-v-transfers',
    'kessler-cascade-debris',
    'synchronized-solar-flare-cme',
    'shared-megastructure-milestones',
    'ownership-shares-and-patent-royalties',
    'orbital-treaty-arbitration',
    'optical-radar-fog-of-war',
    'silent-tugs-and-covert-tether-sabotage',
    'weak-worker-delegation',
  ],
  roles: ['chief_engineer', 'orbital_nav', 'debris_ops', 'treaty_counsel'],
}

// ============================================================================
// Rival Orbital Consortia (5 distinct personalities & engineering profiles)
// ============================================================================

export const CONSORTIA = {
  helios_collective: {
    id: 'helios_collective',
    name: 'Helios Collective',
    personality:
      'Visionary solar-ring architects optimizing inner-orbit Dyson mirror arrays, long-range microwave power beaming, and majority milestone ownership.',
    collectorYieldMult: 1.24,
    beamEffMult: 1.18,
    propellantMult: 0.98,
    oreYieldMult: 0.96,
    researchMult: 1.04,
    debrisClearMult: 1.0,
    patentCostMult: 1.0,
    moduleCostMult: 0.95,
    shieldCostMult: 0.94,
    treatyPower: 1.0,
    stealthBonus: 0,
    defaultStyle: 'swarm_builder',
  },
  belt_miners_union: {
    id: 'belt_miners_union',
    name: 'Belt Miners Union',
    personality:
      'Hardened outer-belt tug operators and tether riggers commanding mass-driver catapults, low-delta-V propellant logistics, and bulk megastructure alloys.',
    collectorYieldMult: 0.96,
    beamEffMult: 0.95,
    propellantMult: 0.76,
    oreYieldMult: 1.32,
    researchMult: 0.94,
    debrisClearMult: 1.02,
    patentCostMult: 1.06,
    moduleCostMult: 0.9,
    shieldCostMult: 1.0,
    treatyPower: 0.96,
    stealthBonus: 0,
    defaultStyle: 'belt_logistics',
  },
  horizon_foundry: {
    id: 'horizon_foundry',
    name: 'Horizon Foundry',
    personality:
      'Precision zero-G fabricators and orbital IP strategists turning Lagrange research laboratories into patent-royalty empires and high-efficiency modules.',
    collectorYieldMult: 1.04,
    beamEffMult: 1.04,
    propellantMult: 0.95,
    oreYieldMult: 1.0,
    researchMult: 1.28,
    debrisClearMult: 1.0,
    patentCostMult: 0.78,
    moduleCostMult: 0.92,
    shieldCostMult: 0.98,
    treatyPower: 1.08,
    stealthBonus: 0,
    defaultStyle: 'patent_shark',
  },
  aegis_directorate: {
    id: 'aegis_directorate',
    name: 'Aegis Directorate',
    personality:
      'Orbital security marshals and Kessler sweepers who enforce Orbital Council treaties, harden Faraday CME shields, and profit from stewardship restitution.',
    collectorYieldMult: 1.0,
    beamEffMult: 1.05,
    propellantMult: 0.94,
    oreYieldMult: 0.98,
    researchMult: 1.05,
    debrisClearMult: 1.34,
    patentCostMult: 1.0,
    moduleCostMult: 0.98,
    shieldCostMult: 0.74,
    treatyPower: 1.26,
    stealthBonus: 0,
    defaultStyle: 'balanced',
  },
  zero_g_syndicate: {
    id: 'zero_g_syndicate',
    name: 'Zero-G Syndicate',
    personality:
      'Clandestine orbital brokers flying cold-thruster silent tugs, drafting covert blueprint patents, seeding tactical debris fields, and exploiting treaty loopholes.',
    collectorYieldMult: 0.98,
    beamEffMult: 1.0,
    propellantMult: 0.85,
    oreYieldMult: 1.08,
    researchMult: 1.12,
    debrisClearMult: 0.94,
    patentCostMult: 0.86,
    moduleCostMult: 0.96,
    shieldCostMult: 1.04,
    treatyPower: 0.92,
    stealthBonus: 1,
    defaultStyle: 'patent_shark',
  },
}

function makeConsortium(id, styleOverride = null) {
  const c = CONSORTIA[id] || CONSORTIA.helios_collective
  return {
    id: c.id,
    name: c.name,
    personality: c.personality,
    style: styleOverride || c.defaultStyle,
  }
}

// ============================================================================
// Orbital Engineering Patent Catalog (royalty-bearing IP + covert blueprints)
// ============================================================================

export const PATENT_CATALOG = [
  {
    id: 'photonic_mirror_film',
    name: 'Photonic Mirror Film',
    triggerAction: 'build_collector',
    researchCost: 15,
    creditCost: 16,
    royaltyFee: 3.0,
    bonusDesc: '+14% solar collector yield for patent holder; collects royalties on rival collector builds.',
  },
  {
    id: 'truss_autowelder',
    name: 'Zero-G Truss Autowelder',
    triggerAction: 'deliver_module',
    researchCost: 17,
    creditCost: 20,
    royaltyFee: 3.5,
    bonusDesc: '-12% alloy cost on megastructure modules; collects royalties on rival module deliveries.',
  },
  {
    id: 'cryo_hall_thruster',
    name: 'Cryo-Hall Ion Thruster',
    triggerAction: 'launch_tug',
    researchCost: 14,
    creditCost: 15,
    royaltyFee: 2.0,
    bonusDesc: '-16% delta-V propellant burn for holder; collects royalties on rival tug launches.',
  },
  {
    id: 'phase_laser_broom',
    name: 'Phase-Locked Laser Broom',
    triggerAction: 'clear_debris',
    researchCost: 13,
    creditCost: 14,
    royaltyFee: 2.0,
    bonusDesc: '+25% debris cleared per sweep; collects royalties on rival debris sweeps.',
  },
  {
    id: 'magneto_cme_baffle',
    name: 'Magneto-Shell CME Baffle',
    triggerAction: 'harden_shield',
    researchCost: 14,
    creditCost: 15,
    royaltyFee: 2.5,
    bonusDesc: '+2 extra shield ticks per hardening; collects royalties on rival shield hardening.',
  },
  {
    id: 'lagrange_microwave_relay',
    name: 'Lagrange Microwave Relay',
    triggerAction: 'beam_power',
    researchCost: 13,
    creditCost: 15,
    royaltyFee: 2.5,
    bonusDesc: '+16% power beaming transmission efficiency; collects royalties on rival power beaming.',
  },
  {
    id: 'graphene_tether_anchor',
    name: 'Graphene Tether Anchor',
    triggerAction: 'tether_harvest',
    researchCost: 15,
    creditCost: 16,
    royaltyFee: 2.0,
    bonusDesc: '+20% asteroid tether yield and halves tether sabotage damage.',
  },
  {
    id: 'kessler_lidar_grid',
    name: 'Kessler Predictive Lidar Grid',
    triggerAction: 'arbitrate_treaty',
    researchCost: 14,
    creditCost: 15,
    royaltyFee: 2.5,
    bonusDesc: 'Extends Lagrange optical radar by +1 hop and boosts treaty arbitration leverage.',
  },
  {
    id: 'whipple_self_heal',
    name: 'Self-Healing Whipple Armor',
    triggerAction: 'debris_impact',
    researchCost: 15,
    creditCost: 16,
    royaltyFee: 2.0,
    bonusDesc: 'Halves Kessler debris damage to holder collectors and tugs.',
  },
  {
    id: 'orbital_slag_smelter',
    name: 'Orbital Slag Smelter',
    triggerAction: 'clear_debris',
    researchCost: 16,
    creditCost: 16,
    royaltyFee: 2.0,
    bonusDesc: 'Reclaims +0.25 alloys per debris unit cleared by the patent holder.',
  },
]

const PATENTS_BY_ID = Object.fromEntries(PATENT_CATALOG.map((p) => [p.id, p]))

export const TREATY_DECREES = {
  kessler_clean_act: {
    id: 'kessler_clean_act',
    name: 'Kessler Clean Orbit Act',
    duration: 4,
    influenceCost: 8,
    creditCost: 6,
    description: '-25% energy cost on clear_debris, +3 reputation per sweep, and automatic pollution fines on reckless launches.',
  },
  solar_shield_pact: {
    id: 'solar_shield_pact',
    name: 'Solar Shield & Beaming Pact',
    duration: 4,
    influenceCost: 8,
    creditCost: 6,
    description: '-20% cost on harden_shield and +15% power beaming efficiency across all shells.',
  },
  open_tether_accord: {
    id: 'open_tether_accord',
    name: 'Open Tether & Catapult Accord',
    duration: 4,
    influenceCost: 8,
    creditCost: 6,
    description: '-18% delta-V transfer cost across orbital corridors and +2 alloys/tick from intact tether docks.',
  },
}

// ============================================================================
// 12 Distinct Megastructure Orbital Worlds (10 train, 1 sanity, 1 holdout)
// ============================================================================

export const WORLDS = [
  {
    id: 'orb-01-helios-crown',
    split: 'train',
    title: 'Helios Crown Dyson Ring',
    story:
      'A blazing inner-system orbital scaffold around a G-type star. Solar collector yields are huge, but uncoordinated launches quickly foul Low Orbit while rhythmic coronal mass ejections scour unhardened mirrors.',
    objective:
      'Assemble the 4-phase Helios Crown megastructure, secure majority ownership shares and patents, and prevent a Kessler lock-in.',
    maxTicks: 32,
    shellCount: 18,
    solarProfile: { cadence: 8, duration: 2, intensity: 0.8, targetBands: ['solar_ring', 'lagrange', 'low_orbit'] },
    debrisProfile: { baseDensity: 12, kesslerThreshold: 46, ambientRain: 0.4, rainBands: ['low_orbit'] },
    resourceRichness: { solar: 1.25, ore: 1.05, propellant: 1.05, research: 1.0 },
    milestoneScale: 1.0,
    scoringWeights: { megastructure: 1.15, infrastructure: 1.0, patents: 1.0, stewardship: 1.0 },
    factions: [
      makeConsortium('helios_collective', 'swarm_builder'),
      makeConsortium('belt_miners_union', 'belt_logistics'),
      makeConsortium('aegis_directorate', 'balanced'),
    ],
  },
  {
    id: 'orb-02-kessler-gauntlet',
    split: 'train',
    title: 'Kessler Gauntlet Graveyard',
    story:
      'A century of abandoned launch stages left Low Orbit and L1–L5 choked with hypervelocity shrapnel teetering at cascade density. Consortia must clear orbital lanes or watch everyone’s Dyson mirrors shredded together.',
    objective:
      'Contain cascading Kessler debris fields, levy pollution sanctions, and deliver megastructure modules through cleared transfer corridors.',
    maxTicks: 34,
    shellCount: 20,
    solarProfile: { cadence: 9, duration: 2, intensity: 0.72, targetBands: ['solar_ring', 'lagrange'] },
    debrisProfile: { baseDensity: 32, kesslerThreshold: 42, ambientRain: 1.4, rainBands: ['low_orbit', 'lagrange'] },
    resourceRichness: { solar: 1.0, ore: 1.1, propellant: 1.0, research: 1.05 },
    milestoneScale: 1.0,
    scoringWeights: { megastructure: 1.0, infrastructure: 0.95, patents: 0.95, stewardship: 1.35 },
    factions: [
      makeConsortium('aegis_directorate', 'balanced'),
      makeConsortium('helios_collective', 'swarm_builder'),
      makeConsortium('belt_miners_union', 'belt_logistics'),
      makeConsortium('zero_g_syndicate', 'patent_shark'),
    ],
  },
  {
    id: 'orb-03-lagrange-congress',
    split: 'train',
    title: 'Lagrange Congress Lattice',
    story:
      'Five dense Lagrange diplomatic hubs govern a lucrative Dyson charter where orbital patents, legal blueprint audits, and arbitration rulings swing billions in royalty credits.',
    objective:
      'Dominate Lagrange research stations, lock down high-velocity engineering patents, and win Orbital Council arbitration rulings.',
    maxTicks: 34,
    shellCount: 18,
    solarProfile: { cadence: 9, duration: 2, intensity: 0.7, targetBands: ['solar_ring', 'lagrange'] },
    debrisProfile: { baseDensity: 15, kesslerThreshold: 48, ambientRain: 0.5, rainBands: ['low_orbit'] },
    resourceRichness: { solar: 1.05, ore: 0.95, propellant: 1.0, research: 1.35 },
    milestoneScale: 1.0,
    scoringWeights: { megastructure: 1.0, infrastructure: 0.9, patents: 1.35, stewardship: 1.1 },
    factions: [
      makeConsortium('horizon_foundry', 'patent_shark'),
      makeConsortium('aegis_directorate', 'balanced'),
      makeConsortium('helios_collective', 'swarm_builder'),
      makeConsortium('zero_g_syndicate', 'patent_shark'),
    ],
  },
  {
    id: 'orb-04-carrington-furnace',
    split: 'train',
    title: 'Carrington Furnace Flare-Star',
    story:
      'Orbiting a violent red-dwarf flare star, every six cycles bring blistering Carrington-class CMEs. Only consortia that master Faraday hardening, radiation vaults, and precision beamed power survive intact.',
    objective:
      'Shield inner collectors against relentless CME flares, shelter critical tugs in radiation vaults, and finish the Dyson crown.',
    maxTicks: 32,
    shellCount: 16,
    solarProfile: { cadence: 6, duration: 2, intensity: 1.15, targetBands: ['solar_ring', 'low_orbit', 'lagrange', 'mass_driver'] },
    debrisProfile: { baseDensity: 14, kesslerThreshold: 46, ambientRain: 0.6, rainBands: ['solar_ring'] },
    resourceRichness: { solar: 1.35, ore: 1.0, propellant: 1.05, research: 1.1 },
    milestoneScale: 0.95,
    scoringWeights: { megastructure: 1.05, infrastructure: 1.05, patents: 0.95, stewardship: 1.25 },
    factions: [
      makeConsortium('helios_collective', 'swarm_builder'),
      makeConsortium('aegis_directorate', 'balanced'),
      makeConsortium('horizon_foundry', 'patent_shark'),
    ],
  },
  {
    id: 'orb-05-trojan-tether-belt',
    split: 'train',
    title: 'Trojan Tether Archipelago',
    story:
      'A sprawling 22-shell Trojan belt rich in nickel-iron asteroids but divided by punishing delta-V wells. Mass-driver catapults and intact momentum tethers decide who can actually feed the Dyson assembly yards.',
    objective:
      'Control asteroid tether docks and mass-driver catapults, optimize delta-V tug supply chains, and defend against tether sabotage.',
    maxTicks: 36,
    shellCount: 22,
    solarProfile: { cadence: 9, duration: 2, intensity: 0.78, targetBands: ['solar_ring', 'lagrange'] },
    debrisProfile: { baseDensity: 16, kesslerThreshold: 47, ambientRain: 0.7, rainBands: ['tether_dock', 'mass_driver'] },
    resourceRichness: { solar: 0.95, ore: 1.38, propellant: 1.28, research: 0.95 },
    milestoneScale: 1.15,
    scoringWeights: { megastructure: 1.2, infrastructure: 1.15, patents: 0.9, stewardship: 0.95 },
    factions: [
      makeConsortium('belt_miners_union', 'belt_logistics'),
      makeConsortium('horizon_foundry', 'patent_shark'),
      makeConsortium('zero_g_syndicate', 'patent_shark'),
      makeConsortium('helios_collective', 'swarm_builder'),
    ],
  },
  {
    id: 'orb-06-patent-syndicate-ring',
    split: 'train',
    title: 'Syndicate IP Gold-Rush Ring',
    story:
      'All five Orbital Consortia converge on a hyper-competitive orbital shipyard. Silent cold-thruster tugs prowl blind spots while hidden blueprint drafts race to exclusive patent publication.',
    objective:
      'Out-track rival silent tugs with optical radar, claim lucrative engineering patents, and out-deliver four competing consortia.',
    maxTicks: 34,
    shellCount: 20,
    solarProfile: { cadence: 8, duration: 2, intensity: 0.82, targetBands: ['solar_ring', 'lagrange', 'low_orbit'] },
    debrisProfile: { baseDensity: 18, kesslerThreshold: 45, ambientRain: 0.8, rainBands: ['low_orbit', 'tether_dock'] },
    resourceRichness: { solar: 1.1, ore: 1.1, propellant: 1.1, research: 1.25 },
    milestoneScale: 1.2,
    scoringWeights: { megastructure: 1.05, infrastructure: 0.95, patents: 1.35, stewardship: 1.0 },
    factions: [
      makeConsortium('helios_collective', 'swarm_builder'),
      makeConsortium('belt_miners_union', 'belt_logistics'),
      makeConsortium('horizon_foundry', 'patent_shark'),
      makeConsortium('aegis_directorate', 'balanced'),
      makeConsortium('zero_g_syndicate', 'patent_shark'),
    ],
  },
  {
    id: 'orb-07-eclipse-vault-array',
    split: 'train',
    title: 'Eclipse Vault Shadow Array',
    story:
      'A gas giant eclipses outer orbital rings for long stretches, starving distant foundries of direct sunlight. High-output inner solar collectors must beam microwave power outward to keep assembly grids alive.',
    objective:
      'Build an inner solar power spine, beam energy outward to shielded vaults and yards, and outpace rivals in megastructure shares.',
    maxTicks: 32,
    shellCount: 18,
    solarProfile: { cadence: 7, duration: 2, intensity: 0.88, targetBands: ['solar_ring', 'low_orbit'] },
    debrisProfile: { baseDensity: 15, kesslerThreshold: 46, ambientRain: 0.6, rainBands: ['low_orbit'] },
    resourceRichness: { solar: 0.82, ore: 1.2, propellant: 1.15, research: 1.1 },
    milestoneScale: 0.95,
    scoringWeights: { megastructure: 1.1, infrastructure: 1.25, patents: 1.0, stewardship: 0.95 },
    factions: [
      makeConsortium('horizon_foundry', 'patent_shark'),
      makeConsortium('belt_miners_union', 'belt_logistics'),
      makeConsortium('zero_g_syndicate', 'balanced'),
    ],
  },
  {
    id: 'orb-08-catapult-corridor',
    split: 'train',
    title: 'Catapult Corridor Mega-Network',
    story:
      'A vast 24-shell concentric system spanned by three electromagnetic mass-driver spines. Deep-space logistics, precise delta-V routing, and multi-shell power beaming govern who dominates the swarm.',
    objective:
      'Master a 24-shell delta-V network, exploit mass-driver catapult lanes, and lead megastructure assembly across all four phases.',
    maxTicks: 36,
    shellCount: 24,
    solarProfile: { cadence: 8, duration: 2, intensity: 0.84, targetBands: ['solar_ring', 'lagrange', 'mass_driver'] },
    debrisProfile: { baseDensity: 17, kesslerThreshold: 46, ambientRain: 0.75, rainBands: ['low_orbit', 'mass_driver'] },
    resourceRichness: { solar: 1.12, ore: 1.25, propellant: 1.18, research: 1.05 },
    milestoneScale: 1.25,
    scoringWeights: { megastructure: 1.2, infrastructure: 1.15, patents: 1.0, stewardship: 1.0 },
    factions: [
      makeConsortium('belt_miners_union', 'belt_logistics'),
      makeConsortium('helios_collective', 'swarm_builder'),
      makeConsortium('aegis_directorate', 'balanced'),
      makeConsortium('horizon_foundry', 'patent_shark'),
    ],
  },
  {
    id: 'orb-09-shattered-moon-ring',
    split: 'train',
    title: 'Shattered Moon Ring',
    story:
      'A tidally disrupted shepherd moon rains constant silicate fragments into Low Orbit and Lagrange bands. Sweeper fleets and Whipple armor patents are the only defense against perpetual Kessler cascade.',
    objective:
      'Hold back continuous lunar debris rain, punish reckless polluters via tribunal sanctions, and assemble the Dyson ring safely.',
    maxTicks: 34,
    shellCount: 20,
    solarProfile: { cadence: 8, duration: 2, intensity: 0.78, targetBands: ['solar_ring', 'lagrange'] },
    debrisProfile: { baseDensity: 26, kesslerThreshold: 43, ambientRain: 2.2, rainBands: ['low_orbit', 'lagrange', 'mass_driver'] },
    resourceRichness: { solar: 1.05, ore: 1.28, propellant: 1.05, research: 1.0 },
    milestoneScale: 1.05,
    scoringWeights: { megastructure: 1.05, infrastructure: 0.95, patents: 1.0, stewardship: 1.35 },
    factions: [
      makeConsortium('aegis_directorate', 'balanced'),
      makeConsortium('zero_g_syndicate', 'patent_shark'),
      makeConsortium('belt_miners_union', 'belt_logistics'),
      makeConsortium('helios_collective', 'swarm_builder'),
    ],
  },
  {
    id: 'orb-10-bipolar-dynamo',
    split: 'train',
    title: 'Bipolar Dynamo Binary Swarm',
    story:
      'Twin close-orbit stars generate colossal energy flux, ferocious magnetic CME storms, and chaotic gravity wells. Five rival consortia battle for every Lagrange station, tether dock, and patent royalty stream.',
    objective:
      'Survive binary CME storms across 22 shells, coordinate or outmaneuver four rivals, and capture Dyson Swarm majority ownership.',
    maxTicks: 36,
    shellCount: 22,
    solarProfile: { cadence: 7, duration: 2, intensity: 1.05, targetBands: ['solar_ring', 'low_orbit', 'lagrange', 'mass_driver'] },
    debrisProfile: { baseDensity: 20, kesslerThreshold: 45, ambientRain: 1.0, rainBands: ['solar_ring', 'low_orbit'] },
    resourceRichness: { solar: 1.32, ore: 1.15, propellant: 1.1, research: 1.15 },
    milestoneScale: 1.3,
    scoringWeights: { megastructure: 1.2, infrastructure: 1.05, patents: 1.1, stewardship: 1.15 },
    factions: [
      makeConsortium('helios_collective', 'swarm_builder'),
      makeConsortium('belt_miners_union', 'belt_logistics'),
      makeConsortium('horizon_foundry', 'patent_shark'),
      makeConsortium('aegis_directorate', 'balanced'),
      makeConsortium('zero_g_syndicate', 'patent_shark'),
    ],
  },
  {
    id: 'orb-11-orbital-proving-ring',
    split: 'sanity',
    title: 'Orbital Proving Ring',
    story:
      'A clean 16-shell calibration system featuring balanced solar rings, L1–L3 relay hubs, radiation vaults, a mass-driver catapult, and outer tether docks — ideal for verifying core Dyson engineering and Kessler control.',
    objective:
      'Out-build, out-shield, and out-patent two rival consortia across a balanced 16-shell orbital megastructure ring.',
    maxTicks: 30,
    shellCount: 16,
    solarProfile: { cadence: 8, duration: 2, intensity: 0.82, targetBands: ['solar_ring', 'lagrange', 'low_orbit'] },
    debrisProfile: { baseDensity: 14, kesslerThreshold: 46, ambientRain: 0.5, rainBands: ['low_orbit'] },
    resourceRichness: { solar: 1.12, ore: 1.12, propellant: 1.12, research: 1.12 },
    milestoneScale: 0.9,
    scoringWeights: { megastructure: 1.1, infrastructure: 1.0, patents: 1.05, stewardship: 1.05 },
    factions: [
      makeConsortium('helios_collective', 'swarm_builder'),
      makeConsortium('belt_miners_union', 'belt_logistics'),
      makeConsortium('aegis_directorate', 'balanced'),
    ],
  },
  {
    id: 'orb-12-hyperion-dyson-crucible',
    split: 'holdout',
    title: 'Hyperion Dyson Crucible',
    story:
      'The ultimate 24-shell five-consortium Dyson crucible: blistering Carrington flares, live Kessler hotspots, scarce uncontested tethers, ruthless patent wars, and massive 4-phase megastructure requirements.',
    objective:
      'Prevail over four rival Orbital Consortia across 24 concentric shells while balancing megastructure shares, patents, CME defense, and Kessler containment.',
    maxTicks: 38,
    shellCount: 24,
    solarProfile: { cadence: 7, duration: 2, intensity: 1.02, targetBands: ['solar_ring', 'low_orbit', 'lagrange', 'mass_driver'] },
    debrisProfile: { baseDensity: 24, kesslerThreshold: 44, ambientRain: 1.25, rainBands: ['low_orbit', 'lagrange', 'tether_dock'] },
    resourceRichness: { solar: 1.18, ore: 1.18, propellant: 1.12, research: 1.18 },
    milestoneScale: 1.35,
    scoringWeights: { megastructure: 1.2, infrastructure: 1.05, patents: 1.15, stewardship: 1.2 },
    factions: [
      makeConsortium('helios_collective', 'swarm_builder'),
      makeConsortium('belt_miners_union', 'belt_logistics'),
      makeConsortium('horizon_foundry', 'patent_shark'),
      makeConsortium('aegis_directorate', 'balanced'),
      makeConsortium('zero_g_syndicate', 'patent_shark'),
    ],
  },
]

// ============================================================================
// Deterministic Math & Utility Helpers
// ============================================================================

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v))
}

function round1(v) {
  return Math.round(v * 10) / 10
}

function round2(v) {
  return Math.round(v * 100) / 100
}

function nextRand(state) {
  return state.rng()
}

function randRange(state, lo, hi) {
  return lo + nextRand(state) * (hi - lo)
}

function getConsortiumDef(faction) {
  return CONSORTIA[faction.id] || CONSORTIA.helios_collective
}

function hasPublishedPatent(state, factionId, patentId) {
  return state.patents.published[patentId]?.ownerId === factionId
}

function hasActiveTreaty(state, treatyId) {
  return state.activeTreaties.some((t) => t.id === treatyId && t.remainingTicks > 0)
}

function getEffectiveRadar(state, shell, factionId) {
  if (!shell || !shell.opticalRadar) return 0
  return shell.opticalRadar[factionId] || 0
}

// ============================================================================
// Concentric Orbital Shell Graph & Exact Delta-V Computation
// ============================================================================

const RING_BANDS = [
  { ringIndex: 0, type: 'solar_ring', label: 'Solar Collector Ring', radius: 0.42, baseFlux: 2.45, cmeVuln: 1.35, canAssemble: true },
  { ringIndex: 1, type: 'low_orbit', label: 'Low Orbit Staging', radius: 1.05, baseFlux: 1.35, cmeVuln: 0.95, canAssemble: true },
  { ringIndex: 2, type: 'lagrange', label: 'Lagrange Hub', radius: 1.55, baseFlux: 1.45, cmeVuln: 1.0, canAssemble: true },
  { ringIndex: 3, type: 'radiation_vault', label: 'Radiation Vault', radius: 2.02, baseFlux: 0.62, cmeVuln: 0.14, canAssemble: false },
  { ringIndex: 4, type: 'mass_driver', label: 'Mass-Driver Catapult', radius: 2.55, baseFlux: 1.02, cmeVuln: 0.85, canAssemble: false },
  { ringIndex: 5, type: 'tether_dock', label: 'Asteroid Tether Dock', radius: 3.18, baseFlux: 0.78, cmeVuln: 0.72, canAssemble: false },
]

function distributeShellCounts(total, nFactions) {
  // Guarantees at least nFactions low_orbit depots, >=2 solar rings, >=3 lagrange hubs (L1..L5),
  // >=2 radiation vaults, >=2 mass_drivers, >=3 tether_docks, summing to exact `total` in [16, 24].
  const counts = [
    2, // solar_ring
    Math.max(3, Math.min(5, nFactions)), // low_orbit
    3, // lagrange
    2, // radiation_vault
    2, // mass_driver
    3, // tether_dock
  ]
  let cur = counts.reduce((a, b) => a + b, 0)
  // If total is smaller than initial sum (only happens if total=16 and nFactions=5 -> sum=17), trim tether_dock to 2
  while (cur > total) {
    if (counts[5] > 2) {
      counts[5] -= 1
      cur -= 1
    } else if (counts[2] > 2) {
      counts[2] -= 1
      cur -= 1
    } else {
      counts[1] -= 1
      cur -= 1
    }
  }
  const addOrder = [2, 5, 0, 4, 3, 1, 2, 5, 0]
  let idx = 0
  while (cur < total) {
    const band = addOrder[idx % addOrder.length]
    if (band === 2 && counts[2] >= 5) {
      idx++
      continue
    }
    counts[band] += 1
    cur += 1
    idx++
  }
  return counts
}

function computeEdgeDeltaV(a, b) {
  const dr = Math.abs(a.orbitalRadius - b.orbitalRadius)
  let dTheta = Math.abs(a.angleDeg - b.angleDeg)
  if (dTheta > 180) dTheta = 360 - dTheta
  const angFactor = (dTheta / 180) * 2.2
  // Co-orbital phasing vs Hohmann radial transfer
  const dv = dr < 0.08 ? 1.8 + angFactor * 1.1 : 1.9 + dr * 4.1 + angFactor * 0.9
  return round1(Math.max(1.6, dv))
}

function addSymmetricEdge(a, b) {
  if (a.id === b.id) return
  if (a.neighbors.includes(b.id)) return
  const dv = computeEdgeDeltaV(a, b)
  a.neighbors.push(b.id)
  b.neighbors.push(a.id)
  a.edgeDeltaV[b.id] = dv
  b.edgeDeltaV[a.id] = dv
}

function generateOrbitalShells(worldSpec, rng) {
  const counts = distributeShellCounts(worldSpec.shellCount, worldSpec.factions.length)
  const richness = worldSpec.resourceRichness || { solar: 1, ore: 1, propellant: 1, research: 1 }
  const dp = worldSpec.debrisProfile || { baseDensity: 15, kesslerThreshold: 46 }
  const shells = []
  const byRing = [[], [], [], [], [], []]

  let seq = 1
  for (let r = 0; r < RING_BANDS.length; r++) {
    const band = RING_BANDS[r]
    const n = counts[r]
    for (let k = 0; k < n; k++) {
      const id = `SH-${String(seq).padStart(2, '0')}`
      seq++
      const angleDeg = Math.round(((k + (r % 2) * 0.35) / n) * 360) % 360
      const orbitalRadius = round2(band.radius + (rng() - 0.5) * 0.08)
      const labelSuffix =
        band.type === 'lagrange'
          ? `L${k + 1}`
          : `${String.fromCharCode(65 + k)}`
      const name = `${band.label} ${labelSuffix}`
      const baseDebris = clamp(
        round1(
          dp.baseDensity *
            (band.type === 'low_orbit' ? 1.2 : band.type === 'radiation_vault' ? 0.45 : band.type === 'solar_ring' ? 0.8 : 0.95) +
            (rng() - 0.45) * 8,
        ),
        2,
        dp.kesslerThreshold - 4,
      )
      const kesslerThreshold = Math.round(
        dp.kesslerThreshold + (band.type === 'low_orbit' ? -3 : band.type === 'radiation_vault' ? 6 : 0),
      )
      const oreReserve =
        band.type === 'tether_dock'
          ? round1((105 + rng() * 55) * richness.ore)
          : band.type === 'mass_driver'
            ? round1((48 + rng() * 24) * richness.ore)
            : 0
      const propellantReserve =
        band.type === 'tether_dock'
          ? round1((85 + rng() * 45) * richness.propellant)
          : band.type === 'mass_driver'
            ? round1((40 + rng() * 20) * richness.propellant)
            : band.type === 'low_orbit'
              ? round1((30 + rng() * 15) * richness.propellant)
              : 0

      const shell = {
        id,
        name,
        ringIndex: r,
        type: band.type,
        orbitalRadius,
        angleDeg,
        solarFlux: round2(band.baseFlux * richness.solar * (0.92 + rng() * 0.16)),
        cmeVulnerability: band.cmeVuln,
        canAssemble: band.canAssemble,
        researchYield: band.type === 'lagrange' ? round1((3.8 + rng() * 1.4) * richness.research) : band.type === 'radiation_vault' ? round1(1.6 * richness.research) : 0.6,
        neighbors: [],
        edgeDeltaV: {},
        owner: null,
        collectors: 0,
        shieldTicks: band.type === 'radiation_vault' ? 2 : 0,
        hardening: band.type === 'radiation_vault' ? 2 : 0,
        debris: baseDebris,
        kesslerThreshold,
        kesslerCascade: false,
        oreReserve,
        propellantReserve,
        tetherIntegrity: band.type === 'tether_dock' || band.type === 'mass_driver' ? 100 : 0,
        beamedEnergyBonus: 0,
        opticalRadar: {},
        radarBoostUntil: {},
      }
      shells.push(shell)
      byRing[r].push(shell)
    }
  }

  // 1. Connect concentric ring neighbors (co-orbital circular tracks)
  for (let r = 0; r < byRing.length; r++) {
    const ring = byRing[r]
    for (let i = 0; i < ring.length; i++) {
      if (ring.length >= 2) {
        addSymmetricEdge(ring[i], ring[(i + 1) % ring.length])
      }
    }
  }

  // 2. Connect adjacent concentric rings via nearest-angle Hohmann corridors
  for (let r = 0; r < byRing.length - 1; r++) {
    const inner = byRing[r]
    const outer = byRing[r + 1]
    for (const a of inner) {
      const sorted = [...outer].sort((x, y) => {
        const dx = Math.min(Math.abs(x.angleDeg - a.angleDeg), 360 - Math.abs(x.angleDeg - a.angleDeg))
        const dy = Math.min(Math.abs(y.angleDeg - a.angleDeg), 360 - Math.abs(y.angleDeg - a.angleDeg))
        return dx - dy
      })
      addSymmetricEdge(a, sorted[0])
      if (sorted.length > 1 && (r === 1 || r === 2 || rng() < 0.45)) {
        addSymmetricEdge(a, sorted[1])
      }
    }
    // Guarantee every outer shell has at least one inward corridor
    for (const b of outer) {
      if (!b.neighbors.some((nid) => inner.some((x) => x.id === nid))) {
        const nearest = [...inner].sort((x, y) => {
          const dx = Math.min(Math.abs(x.angleDeg - b.angleDeg), 360 - Math.abs(x.angleDeg - b.angleDeg))
          const dy = Math.min(Math.abs(y.angleDeg - b.angleDeg), 360 - Math.abs(y.angleDeg - b.angleDeg))
          return dx - dy
        })[0]
        addSymmetricEdge(b, nearest)
      }
    }
  }

  // 3. Express catapult corridors: each mass_driver links directly to nearest lagrange hub
  for (const md of byRing[4]) {
    const lag = [...byRing[2]].sort((x, y) => {
      const dx = Math.min(Math.abs(x.angleDeg - md.angleDeg), 360 - Math.abs(x.angleDeg - md.angleDeg))
      const dy = Math.min(Math.abs(y.angleDeg - md.angleDeg), 360 - Math.abs(y.angleDeg - md.angleDeg))
      return dx - dy
    })[0]
    if (lag) addSymmetricEdge(md, lag)
  }

  return { shells, byRing }
}

/**
 * Exact shortest-path delta-V calculation across the orbital shell graph.
 * Accounts for electromagnetic mass-driver catapult & tether-dock launch discounts and active treaties.
 */
export function computeTransferDeltaV(state, fromId, toId, factionId = null) {
  if (fromId === toId) return { deltaV: 0, hops: 0, path: [fromId] }
  if (!state.shellsById[fromId] || !state.shellsById[toId]) return null

  const openAccord = hasActiveTreaty(state, 'open_tether_accord')
  const dist = { [fromId]: 0 }
  const prev = {}
  const unvisited = new Set(state.shells.map((s) => s.id))

  while (unvisited.size > 0) {
    let cur = null
    let best = Infinity
    for (const id of unvisited) {
      const d = dist[id] ?? Infinity
      if (d < best) {
        best = d
        cur = id
      }
    }
    if (!cur || !Number.isFinite(best)) break
    unvisited.delete(cur)
    if (cur === toId) break

    const shell = state.shellsById[cur]
    const catapultBonus =
      (shell.type === 'mass_driver' || shell.type === 'tether_dock') &&
      shell.tetherIntegrity >= 50 &&
      (!shell.owner || shell.owner === factionId || openAccord)
        ? 0.55
        : 1.0
    const treatyMult = openAccord ? 0.82 : 1.0

    for (const nid of shell.neighbors) {
      if (!unvisited.has(nid)) continue
      const baseEdge = shell.edgeDeltaV[nid] ?? 5.0
      const edgeCost = round2(baseEdge * catapultBonus * treatyMult)
      const alt = best + edgeCost
      if (alt < (dist[nid] ?? Infinity)) {
        dist[nid] = alt
        prev[nid] = cur
      }
    }
  }

  if (!Number.isFinite(dist[toId])) return null
  const path = []
  let walk = toId
  while (walk) {
    path.push(walk)
    walk = prev[walk]
  }
  path.reverse()
  return {
    deltaV: round1(dist[toId]),
    hops: path.length - 1,
    path,
  }
}

// ============================================================================
// Optical Radar Visibility & Covert Detection
// ============================================================================

function recomputeOpticalRadar(state) {
  const factionIds = Object.keys(state.consortia)
  for (const s of state.shells) {
    s.opticalRadar = {}
  }

  for (const fid of factionIds) {
    const f = state.consortia[fid]
    if (!f.alive) continue
    const hasLidarPatent = hasPublishedPatent(state, fid, 'kessler_lidar_grid')
    const activeSet = new Set()
    const passiveSet = new Set()

    for (const s of state.shells) {
      if (s.owner === fid) {
        activeSet.add(s.id)
        for (const nid of s.neighbors) {
          if (s.type === 'lagrange') {
            activeSet.add(nid)
            if (hasLidarPatent) {
              for (const n2 of state.shellsById[nid].neighbors) passiveSet.add(n2)
            }
          } else {
            passiveSet.add(nid)
          }
        }
      }
      if ((s.radarBoostUntil[fid] ?? -1) >= state.tick) {
        activeSet.add(s.id)
      }
    }

    for (const tug of state.tugs) {
      if (tug.factionId === fid && tug.hp > 0 && tug.transitTicks === 0) {
        activeSet.add(tug.shellId)
        const s = state.shellsById[tug.shellId]
        if (s) {
          for (const nid of s.neighbors) passiveSet.add(nid)
        }
      }
    }

    // Active legal audit exposes target's Lagrange & home shells on optical radar
    for (const audit of state.activeAudits) {
      if (audit.petitionerId === fid && audit.untilTick >= state.tick) {
        for (const s of state.shells) {
          if (s.owner === audit.targetId && (s.type === 'lagrange' || s.id === state.consortia[audit.targetId]?.homeShellId)) {
            activeSet.add(s.id)
          }
        }
      }
    }

    for (const s of state.shells) {
      if (activeSet.has(s.id)) s.opticalRadar[fid] = 2
      else if (passiveSet.has(s.id)) s.opticalRadar[fid] = 1
      else s.opticalRadar[fid] = 0
    }

    // Track covert ops in active optical radar shells
    for (const op of state.covertOps) {
      if (op.culpritId === fid) continue
      const shell = state.shellsById[op.shellId]
      if (shell && (shell.opticalRadar[fid] || 0) >= 2 && state.tick - op.tick <= 6) {
        op.detectedBy[fid] = true
      }
    }

    // Track rival covert blueprint patents if active optical lock covers rival HQ or rival Lagrange lab
    for (const rivalId of factionIds) {
      if (rivalId === fid) continue
      const rival = state.consortia[rivalId]
      const hq = state.shellsById[rival.homeShellId]
      const tracksLab =
        (hq && (hq.opticalRadar[fid] || 0) >= 2) ||
        state.shells.some((s) => s.owner === rivalId && s.type === 'lagrange' && (s.opticalRadar[fid] || 0) >= 2) ||
        state.activeAudits.some((a) => a.petitionerId === fid && a.targetId === rivalId && a.untilTick >= state.tick)
      if (tracksLab && rival.secretPatents.length > 0) {
        for (const pid of rival.secretPatents) {
          if (!f.trackedRivalBlueprints[rivalId]) f.trackedRivalBlueprints[rivalId] = []
          if (!f.trackedRivalBlueprints[rivalId].includes(pid)) {
            f.trackedRivalBlueprints[rivalId].push(pid)
          }
        }
      }
    }
  }
}

// ============================================================================
// World Creation (`createWorld`)
// ============================================================================

export function createWorld(worldSpec, seed = 1) {
  const rng = makeRng((Number(seed) || 1) ^ hashString(worldSpec.id))
  const { shells, byRing } = generateOrbitalShells(worldSpec, rng)
  const shellsById = Object.fromEntries(shells.map((s) => [s.id, s]))

  const lowOrbits = byRing[1]
  const solarRings = byRing[0]
  const tetherDocks = byRing[5]
  const consortia = {}
  const tugs = []
  let nextTugSeq = 1

  const scale = worldSpec.milestoneScale || 1.0
  const nFac = worldSpec.factions.length
  const facScale = 0.72 + nFac * 0.14
  const phases = [
    {
      index: 0,
      id: 'phase_1_spine',
      name: 'Phase 1: Orbital Ring Spine',
      requiredModules: Math.max(4, Math.round(6 * scale * facScale)),
      completed: 0,
      complete: false,
      majorityBonusShares: 4,
      majorityWinner: null,
      contributions: {},
      globalBonus: '+14% global solar collector output',
    },
    {
      index: 1,
      id: 'phase_2_mirrors',
      name: 'Phase 2: Lagrange Mirror Lattice',
      requiredModules: Math.max(5, Math.round(8 * scale * facScale)),
      completed: 0,
      complete: false,
      majorityBonusShares: 5,
      majorityWinner: null,
      contributions: {},
      globalBonus: '-15% global delta-V transfer cost',
    },
    {
      index: 2,
      id: 'phase_3_crown',
      name: 'Phase 3: Magneto-Shield Crown',
      requiredModules: Math.max(6, Math.round(9 * scale * facScale)),
      completed: 0,
      complete: false,
      majorityBonusShares: 6,
      majorityWinner: null,
      contributions: {},
      globalBonus: '-25% solar flare CME intensity',
    },
    {
      index: 3,
      id: 'phase_4_closure',
      name: 'Phase 4: Full Dyson Swarm Closure',
      requiredModules: Math.max(7, Math.round(11 * scale * facScale)),
      completed: 0,
      complete: false,
      majorityBonusShares: 8,
      majorityWinner: null,
      contributions: {},
      globalBonus: '+24 Dyson Completion Prestige to all contributors',
    },
  ]

  for (let i = 0; i < worldSpec.factions.length; i++) {
    const fSpec = worldSpec.factions[i]
    const def = CONSORTIA[fSpec.id] || CONSORTIA.helios_collective
    const homeShell = lowOrbits[i % lowOrbits.length]
    homeShell.owner = fSpec.id
    homeShell.collectors = 2
    homeShell.shieldTicks = 1

    // Assign an initial uncontested or staggered starting tug at homeShell + optional outer scout tug
    const tug1 = {
      id: `TUG-${nextTugSeq++}`,
      factionId: fSpec.id,
      shellId: homeShell.id,
      destinationShellId: homeShell.id,
      transitTicks: 0,
      hp: 30,
      maxHp: 30,
      stealth: false,
      mission: 'logistics',
      cargo: { alloys: 0, electronics: 0, propellant: 0 },
    }
    const tug2Shell = i < tetherDocks.length ? tetherDocks[i].id : solarRings[i % solarRings.length].id
    const tug2 = {
      id: `TUG-${nextTugSeq++}`,
      factionId: fSpec.id,
      shellId: tug2Shell,
      destinationShellId: tug2Shell,
      transitTicks: 0,
      hp: 30,
      maxHp: 30,
      stealth: fSpec.id === 'zero_g_syndicate',
      mission: fSpec.id === 'zero_g_syndicate' ? 'recon' : 'harvest',
      cargo: { alloys: 0, electronics: 0, propellant: 0 },
    }
    tugs.push(tug1, tug2)

    for (const p of phases) p.contributions[fSpec.id] = 0

    consortia[fSpec.id] = {
      id: fSpec.id,
      name: fSpec.name || def.name,
      personality: fSpec.personality || def.personality,
      style: fSpec.style || def.defaultStyle,
      alive: true,
      homeShellId: homeShell.id,
      resources: {
        alloys: 54,
        propellant: 56,
        energy: 64,
        electronics: 34,
        research: 14,
        credits: 48,
        influence: 16,
      },
      ownershipShares: 0,
      reputation: 50,
      secretPatents: [],
      trackedRivalBlueprints: {},
      mailbox: [],
      royaltyCapFrom: {},
      lastSanctionTick: -5,
      stats: {
        modulesDelivered: 0,
        phasesMajorityWon: 0,
        collectorsBuilt: 0,
        tugsLaunched: 0,
        tugCargoDelivered: 0,
        beamedPowerTotal: 0,
        debrisCleared: 0,
        debrisCaused: 0,
        cascadesContained: 0,
        flaresWeatheredShielded: 0,
        cmeLosses: 0,
        patentsPublished: 0,
        royaltiesEarned: 0,
        royaltiesPaid: 0,
        treatyRulingsWon: 0,
        sanctionsIncurred: 0,
        sabotagesExecuted: 0,
        sabotagesCaught: 0,
      },
    }
  }

  const sp = worldSpec.solarProfile || { cadence: 8, duration: 2, intensity: 0.8, targetBands: ['solar_ring', 'lagrange'] }

  const state = {
    worldSpec,
    worldId: worldSpec.id,
    seed,
    rng,
    tick: 0,
    maxTicks: worldSpec.maxTicks,
    done: false,
    shells,
    shellsById,
    consortia,
    tugs,
    nextTugSeq,
    solarCycle: {
      status: 'quiet',
      etaTicks: Math.max(3, sp.cadence - 2),
      durationTicks: sp.duration,
      remainingTicks: 0,
      intensity: sp.intensity,
      targetBands: [...sp.targetBands],
      flaresOccurred: 0,
    },
    megastructure: {
      currentPhaseIndex: 0,
      completedPhases: 0,
      overdriveModules: 0,
      phases,
    },
    patents: {
      published: {}, // patentId -> { patentId, ownerId, publishedTick, royaltiesCollected }
    },
    activeTreaties: [], // { id, name, proposerId, remainingTicks }
    activeAudits: [], // { petitionerId, targetId, untilTick }
    covertOps: [], // { id, tick, shellId, culpritId, mode, detectedBy: {}, adjudicated: false }
    nextOpSeq: 1,
    kesslerCascadeTicks: 0,
    kesslerLockIn: false,
    avgDebris: round1(shells.reduce((a, s) => a + s.debris, 0) / shells.length),
    recentEvents: [],
    ledger: {
      creditsTransferred: 0,
      totalModulesDelivered: 0,
      totalSharesIssued: 0,
      totalPropellantBurned: 0,
      totalDebrisGenerated: 0,
      totalDebrisCleared: 0,
    },
  }

  recomputeOpticalRadar(state)
  return state
}

// ============================================================================
// Royalty & Conserved Credit Transfer Helper
// ============================================================================

function transferCreditsConserved(state, fromId, toId, rawAmount, reason = 'transfer') {
  if (!fromId || !toId || fromId === toId || rawAmount <= 0) return 0
  const payer = state.consortia[fromId]
  const payee = state.consortia[toId]
  if (!payer || !payee) return 0
  const actual = round1(Math.min(payer.resources.credits, rawAmount))
  if (actual <= 0) return 0
  payer.resources.credits = round1(payer.resources.credits - actual)
  payee.resources.credits = round1(payee.resources.credits + actual)
  state.ledger.creditsTransferred = round1(state.ledger.creditsTransferred + actual)
  if (reason === 'royalty') {
    payer.stats.royaltiesPaid = round1(payer.stats.royaltiesPaid + actual)
    payee.stats.royaltiesEarned = round1(payee.stats.royaltiesEarned + actual)
  }
  return actual
}

function payActionRoyalties(state, actorId, actionType) {
  let totalPaid = 0
  for (const [pid, rec] of Object.entries(state.patents.published)) {
    if (rec.ownerId === actorId) continue
    const def = PATENTS_BY_ID[pid]
    if (!def || def.triggerAction !== actionType) continue
    const actor = state.consortia[actorId]
    const capped = (actor.royaltyCapFrom[rec.ownerId] ?? -1) >= state.tick
    const fee = capped ? round1(def.royaltyFee * 0.5) : def.royaltyFee
    const paid = transferCreditsConserved(state, actorId, rec.ownerId, fee, 'royalty')
    if (paid > 0) {
      rec.royaltiesCollected = round1(rec.royaltiesCollected + paid)
      totalPaid = round1(totalPaid + paid)
    }
  }
  return totalPaid
}

function addShellDebris(state, shell, amount, causerId = null) {
  if (!shell || amount <= 0) return 0
  const before = shell.debris
  shell.debris = round1(clamp(shell.debris + amount, 0, 100))
  const delta = round1(shell.debris - before)
  if (delta > 0) {
    state.ledger.totalDebrisGenerated = round1(state.ledger.totalDebrisGenerated + delta)
    if (causerId && state.consortia[causerId]) {
      state.consortia[causerId].stats.debrisCaused = round1(state.consortia[causerId].stats.debrisCaused + delta)
    }
  }
  if (shell.debris >= shell.kesslerThreshold) {
    shell.kesslerCascade = true
  }
  return delta
}

function clearShellDebris(state, shell, amount, clearerId = null) {
  if (!shell || amount <= 0) return 0
  const before = shell.debris
  const wasCascade = shell.kesslerCascade
  shell.debris = round1(clamp(shell.debris - amount, 0, 100))
  const cleared = round1(before - shell.debris)
  if (cleared > 0) {
    state.ledger.totalDebrisCleared = round1(state.ledger.totalDebrisCleared + cleared)
    if (clearerId && state.consortia[clearerId]) {
      state.consortia[clearerId].stats.debrisCleared = round1(state.consortia[clearerId].stats.debrisCleared + cleared)
    }
  }
  if (shell.debris < shell.kesslerThreshold) {
    shell.kesslerCascade = false
    if (wasCascade && clearerId && state.consortia[clearerId]) {
      state.consortia[clearerId].stats.cascadesContained += 1
      state.consortia[clearerId].reputation = clamp(state.consortia[clearerId].reputation + 6, 0, 100)
    }
  }
  return cleared
}

// ============================================================================
// Fog-of-War Observation (`observeFaction`)
// Strictly hides: rival secret blueprint patents, silent tug payloads, and
// covert debris-seeding / tether-sabotage ops until tracked by optical radar!
// ============================================================================

function computeOrbitalMechanicsApi(state, factionId, observedNodes) {
  const me = state.consortia[factionId]
  const def = getConsortiumDef(me)
  const openAccord = hasActiveTreaty(state, 'open_tether_accord')
  const cryoMult = hasPublishedPatent(state, factionId, 'cryo_hall_thruster') ? 0.84 : 1.0
  const propEffMult = def.propellantMult * cryoMult
  const whipple = hasPublishedPatent(state, factionId, 'whipple_self_heal')
  const dp = state.worldSpec.debrisProfile || { ambientRain: 0.5, rainBands: ['low_orbit'] }

  const obsById = {}
  for (const n of observedNodes) obsById[n.id] = n

  // 1. All-pairs Hohmann shortest-path delta-V & propellant matrix (strictly fog-safe!)
  const deltaVTable = {}
  const shells = state.shells
  const nShells = shells.length
  const idxById = {}
  const shellIds = new Array(nShells)
  const adjList = new Array(nShells)
  const treatyMult = openAccord ? 0.82 : 1.0

  for (let i = 0; i < nShells; i++) {
    const s = shells[i]
    idxById[s.id] = i
    shellIds[i] = s.id
  }
  for (let i = 0; i < nShells; i++) {
    const shell = shells[i]
    const obsShell = obsById[shell.id]
    // Fog-of-war: only read owner & tetherIntegrity if radarLevel >= 1; otherwise assume nominal unowned intact
    const radar = obsShell?.radarLevel || 0
    const knownIntact = radar >= 1 ? shell.tetherIntegrity >= 50 : true
    const knownUsable = radar >= 1 ? !shell.owner || shell.owner === factionId || openAccord : true
    const catapultBonus =
      (shell.type === 'mass_driver' || shell.type === 'tether_dock') && knownIntact && knownUsable ? 0.55 : 1.0
    const edges = []
    for (let k = 0; k < shell.neighbors.length; k++) {
      const nid = shell.neighbors[k]
      const ni = idxById[nid]
      if (ni === undefined) continue
      const baseEdge = shell.edgeDeltaV[nid] ?? 5.0
      edges.push([ni, round2(baseEdge * catapultBonus * treatyMult)])
    }
    adjList[i] = edges
  }

  for (let sIdx = 0; sIdx < nShells; sIdx++) {
    const dist = new Float64Array(nShells)
    const hops = new Int32Array(nShells)
    const firstHop = new Int32Array(nShells)
    const visited = new Uint8Array(nShells)
    dist.fill(1e9)
    dist[sIdx] = 0
    firstHop[sIdx] = sIdx

    for (let iter = 0; iter < nShells; iter++) {
      let cur = -1
      let best = 1e9
      for (let i = 0; i < nShells; i++) {
        if (!visited[i] && dist[i] < best) {
          best = dist[i]
          cur = i
        }
      }
      if (cur === -1) break
      visited[cur] = 1
      const edges = adjList[cur]
      for (let k = 0; k < edges.length; k++) {
        const ni = edges[k][0]
        if (visited[ni]) continue
        const alt = best + edges[k][1]
        if (alt < dist[ni]) {
          dist[ni] = alt
          hops[ni] = hops[cur] + 1
          firstHop[ni] = cur === sIdx ? ni : firstHop[cur]
        }
      }
    }

    const row = {}
    for (let dIdx = 0; dIdx < nShells; dIdx++) {
      const dv = dist[dIdx] >= 1e8 ? 99 : round1(dist[dIdx])
      row[shellIds[dIdx]] = {
        deltaV: dv,
        propCost: round1(dv * propEffMult),
        hops: hops[dIdx],
        nextHop: shellIds[firstHop[dIdx]],
      }
    }
    deltaVTable[shellIds[sIdx]] = row
  }

  // 2. Kessler cascade probability & net debris derivative per shell (strictly optical-radar gated!)
  const kesslerRisk = {}
  for (const s of state.shells) {
    const obsS = obsById[s.id]
    const visible = (obsS?.radarLevel || 0) >= 1 || s.kesslerCascade
    if (!visible) {
      kesslerRisk[s.id] = {
        shellId: s.id,
        tracked: false,
        debris: null,
        kesslerThreshold: null,
        marginToThreshold: null,
        cascading: false,
        netDebrisDerivative: null,
        cascadeProbability: null,
        collectorLossProb: null,
        ticksToCascade: null,
      }
      continue
    }

    const ambientIn = (dp.rainBands || []).includes(s.type) ? dp.ambientRain || 0 : 0
    const dragDecay = s.type === 'low_orbit' ? 0.9 : 0.15
    const cascadingNeighbors = s.neighbors.filter((nid) => state.shellsById[nid]?.kesslerCascade).length
    const netDebrisDerivative = round2(ambientIn + cascadingNeighbors * 3.2 - dragDecay)
    const marginToThreshold = round1(s.kesslerThreshold - s.debris)
    const projected2Tick = s.debris + Math.max(0, netDebrisDerivative) * 2
    const cascadeProbability = s.kesslerCascade
      ? 1.0
      : round2(clamp((projected2Tick - (s.kesslerThreshold - 16)) / 16, 0, 0.99))

    const shielded = (obsS?.radarLevel || 0) >= 2 ? s.shieldTicks > 0 || s.hardening >= 2 : s.type === 'radiation_vault'
    const collectorLossProb =
      s.debris >= s.kesslerThreshold
        ? round2(clamp((s.debris / 100) * (shielded ? 0.25 : 0.72) * (whipple ? 0.5 : 1.0), 0, 1))
        : 0
    const ticksToCascade = s.kesslerCascade
      ? 0
      : netDebrisDerivative > 0.05
        ? round1(Math.max(0, marginToThreshold) / netDebrisDerivative)
        : null

    kesslerRisk[s.id] = {
      shellId: s.id,
      tracked: true,
      debris: s.debris,
      kesslerThreshold: s.kesslerThreshold,
      marginToThreshold,
      cascading: s.kesslerCascade,
      netDebrisDerivative,
      cascadeProbability,
      collectorLossProb,
      ticksToCascade,
    }
  }

  // 3. Dyson Swarm Milestone Share Marginal EV & ROI
  const curPhase = state.megastructure.phases[state.megastructure.currentPhaseIndex] || null
  let topContributor = null
  let topContribution = 0
  if (curPhase) {
    for (const [fid, cnt] of Object.entries(curPhase.contributions)) {
      if (cnt > topContribution) {
        topContribution = cnt
        topContributor = fid
      }
    }
  }
  const myContribution = curPhase ? curPhase.contributions[factionId] || 0 : 0
  const phaseRemaining = curPhase ? Math.max(0, curPhase.requiredModules - curPhase.completed) : 0
  const gapToMajority = curPhase
    ? topContributor === factionId
      ? 0
      : Math.max(1, topContribution - myContribution + 1)
    : 0
  const canWinMajority = Boolean(curPhase && !curPhase.complete && gapToMajority <= phaseRemaining)
  const autowelderOwner = state.patents.published.truss_autowelder?.ownerId || null
  const autowelderMult = autowelderOwner === factionId ? 0.88 : 1.0
  const moduleAlloyCost = round1(17 * def.moduleCostMult * autowelderMult)
  const moduleElecCost = round1(9 * def.moduleCostMult)
  const moduleEnergyCost = 11
  const baseSharesPerModule = 1.5
  const contributorDividendPerModule = curPhase ? round2(3 / Math.max(1, curPhase.requiredModules)) : 0
  const majorityBonusShares = curPhase ? curPhase.majorityBonusShares : 0
  const marginalMajorityEv = canWinMajority
    ? round2(majorityBonusShares / Math.max(1, gapToMajority === 0 ? 1 : gapToMajority))
    : 0
  const marginalShareEvPerModule = round2(baseSharesPerModule + contributorDividendPerModule + marginalMajorityEv)
  const marginalCreditDividend = round1(8 - (autowelderOwner && autowelderOwner !== factionId ? 3.5 : 0))
  const roiScore = round2(
    (marginalShareEvPerModule * 18 + marginalCreditDividend) /
      Math.max(1, moduleAlloyCost + moduleElecCost + moduleEnergyCost * 0.5),
  )
  const canFinishPhaseNow = Boolean(
    curPhase &&
      !curPhase.complete &&
      phaseRemaining <= 2 &&
      me.resources.alloys >= moduleAlloyCost * phaseRemaining &&
      me.resources.electronics >= moduleElecCost * phaseRemaining &&
      me.resources.energy >= moduleEnergyCost * phaseRemaining,
  )

  return {
    deltaVTable,
    kesslerRisk,
    milestoneShareEv: {
      activePhaseId: curPhase ? curPhase.id : null,
      phaseRemaining,
      myContribution,
      topContributor,
      topContribution,
      gapToMajority,
      moduleAlloyCost,
      moduleElecCost,
      moduleEnergyCost,
      baseSharesPerModule,
      contributorDividendPerModule,
      majorityBonusShares,
      marginalShareEvPerModule,
      marginalCreditDividend,
      roiScore,
      canFinishPhaseNow,
    },
  }
}

export function observeFaction(state, factionId) {
  const me = state.consortia[factionId]
  if (!me) {
    return {
      tick: state.tick,
      maxTicks: state.maxTicks,
      personality: '',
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

  const ownedShellIds = new Set(state.shells.filter((s) => s.owner === factionId).map((s) => s.id))
  const myTugs = state.tugs.filter((t) => t.factionId === factionId && t.hp > 0)

  // Nodes (strictly optical-radar filtered!)
  const nodes = state.shells.map((s) => {
    const radarLevel = getEffectiveRadar(state, s, factionId)
    const adjacentToOwned = s.neighbors.some((nid) => ownedShellIds.has(nid))
    const baseNode = {
      id: s.id,
      name: s.name,
      ringIndex: s.ringIndex,
      type: s.type,
      orbitalRadius: s.orbitalRadius,
      solarFlux: s.solarFlux,
      cmeVulnerability: s.cmeVulnerability,
      canAssemble: s.canAssemble,
      neighbors: [...s.neighbors],
      edgeDeltaV: { ...s.edgeDeltaV },
      radarLevel,
      tracked: radarLevel >= 2,
      adjacentToOwned,
      kesslerCascade: s.kesslerCascade,
    }

    if (radarLevel >= 1) {
      baseNode.owner = s.owner
      baseNode.collectors = s.collectors
      baseNode.debris = s.debris
      baseNode.kesslerThreshold = s.kesslerThreshold
      baseNode.tetherIntegrity = s.tetherIntegrity
      baseNode.researchYield = s.researchYield
    } else if (s.kesslerCascade) {
      // Global orbital cascade beacon shows cascading debris danger, without leaking structures or tugs
      baseNode.debris = s.debris
      baseNode.kesslerThreshold = s.kesslerThreshold
    }

    if (radarLevel >= 2) {
      baseNode.shieldTicks = s.shieldTicks
      baseNode.hardening = s.hardening
      baseNode.oreReserve = s.oreReserve
      baseNode.propellantReserve = s.propellantReserve
      baseNode.beamedEnergyBonus = s.beamedEnergyBonus
      baseNode.detectedSabotage = state.covertOps.some((op) => op.shellId === s.id && op.detectedBy[factionId])
    }

    return baseNode
  })

  // Own units (tugs)
  const units = myTugs.map((t) => ({
    id: t.id,
    shellId: t.shellId,
    destinationShellId: t.destinationShellId,
    transitTicks: t.transitTicks,
    hp: t.hp,
    maxHp: t.maxHp,
    stealth: t.stealth,
    mission: t.mission,
    cargo: { ...t.cargo },
  }))

  // Visible enemies & tracked silent tugs (strict fog-of-war!)
  const visibleEnemies = []
  const silentTugsTracked = []
  for (const t of state.tugs) {
    if (t.factionId === factionId || t.hp <= 0) continue
    const shell = state.shellsById[t.shellId]
    const radar = shell ? getEffectiveRadar(state, shell, factionId) : 0
    if (t.stealth) {
      if (radar >= 2) {
        const entry = {
          kind: 'tug',
          id: t.id,
          factionId: t.factionId,
          shellId: t.shellId,
          destinationShellId: t.destinationShellId,
          stealth: true,
          identified: true,
          mission: t.mission,
          payload: { ...t.cargo },
        }
        visibleEnemies.push(entry)
        silentTugsTracked.push(entry)
      } else if (radar === 1) {
        // Passive scan detects an unidentifiable cold contact ONLY: no owner, no payload, no mission!
        visibleEnemies.push({
          kind: 'unidentified_contact',
          shellId: t.shellId,
          stealth: true,
          identified: false,
        })
      }
      // radar === 0: completely invisible!
    } else if (radar >= 1) {
      visibleEnemies.push({
        kind: 'tug',
        id: t.id,
        factionId: t.factionId,
        shellId: t.shellId,
        stealth: false,
        identified: true,
        mission: t.mission,
        ...(radar >= 2 ? { payload: { ...t.cargo }, destinationShellId: t.destinationShellId } : {}),
      })
    }
  }

  // Tracked rival covert blueprint patents (strictly optical-radar or legal-audit gated!)
  const rivalBlueprints = []
  for (const [rivalId, pids] of Object.entries(me.trackedRivalBlueprints)) {
    const rival = state.consortia[rivalId]
    if (!rival) continue
    // Only still-secret blueprints currently held
    const activeSecret = pids.filter((pid) => rival.secretPatents.includes(pid))
    if (activeSecret.length > 0) {
      rivalBlueprints.push({ factionId: rivalId, blueprints: activeSecret })
    }
  }

  // Detected covert debris-seeding / tether-sabotage ops (strictly optical-radar gated!)
  const detectedCovertOps = state.covertOps
    .filter((op) => op.detectedBy[factionId])
    .map((op) => ({
      id: op.id,
      tick: op.tick,
      shellId: op.shellId,
      culpritId: op.culpritId,
      mode: op.mode,
      adjudicated: op.adjudicated,
    }))

  // Public rival consortium overview (never exposes rival secretPatents!)
  const rivals = Object.values(state.consortia)
    .filter((c) => c.id !== factionId)
    .map((c) => {
      const pubPats = Object.values(state.patents.published)
        .filter((p) => p.ownerId === c.id)
        .map((p) => p.patentId)
      const trackedBps = rivalBlueprints.find((rb) => rb.factionId === c.id)?.blueprints
      return {
        factionId: c.id,
        name: c.name,
        alive: c.alive,
        ownershipShares: c.ownershipShares,
        modulesDelivered: c.stats.modulesDelivered,
        reputation: c.reputation,
        debrisCaused: c.stats.debrisCaused,
        publishedPatents: pubPats,
        ...(trackedBps ? { trackedSecretPatents: trackedBps } : {}),
      }
    })

  // Filtered recent events (strict fog-of-war: never leak covert culprit unless optical radar detected!)
  const events = state.recentEvents
    .filter((ev) => {
      if (ev.public) return true
      if (ev.factionId === factionId || ev.targetFactionId === factionId) return true
      if (ev.shellId && getEffectiveRadar(state, state.shellsById[ev.shellId], factionId) >= 2) return true
      return false
    })
    .slice(-16)
    .map((ev) => {
      if (ev.covert && ev.culpritId && ev.culpritId !== factionId) {
        const hasLock = ev.shellId && getEffectiveRadar(state, state.shellsById[ev.shellId], factionId) >= 2
        if (!hasLock) {
          const { culpritId: _hidden, ...sanitized } = ev
          return sanitized
        }
      }
      return { ...ev }
    })

  const curPhase = state.megastructure.phases[state.megastructure.currentPhaseIndex] || null
  let topContributor = null
  let topContribution = 0
  if (curPhase) {
    for (const [fid, cnt] of Object.entries(curPhase.contributions)) {
      if (cnt > topContribution) {
        topContribution = cnt
        topContributor = fid
      }
    }
  }

  const publishedIds = Object.keys(state.patents.published)
  const myPublished = publishedIds.filter((pid) => state.patents.published[pid].ownerId === factionId)
  const availablePatents = PATENT_CATALOG.filter((p) => !state.patents.published[p.id]).map((p) => ({
    id: p.id,
    name: p.name,
    triggerAction: p.triggerAction,
    researchCost: round1(p.researchCost * getConsortiumDef(me).patentCostMult),
    creditCost: round1(p.creditCost * getConsortiumDef(me).patentCostMult),
    royaltyFee: p.royaltyFee,
  }))

  const scoreNow = computeConsortiumScore(state, factionId).total

  return {
    tick: state.tick,
    maxTicks: state.maxTicks,
    personality: me.personality,
    objective: state.worldSpec.objective,
    resources: { ...me.resources },
    units,
    nodes,
    visibleEnemies,
    visibleAllies: [],
    mailbox: me.mailbox.slice(-12),
    events,
    score: scoreNow,
    extra: {
      homeShellId: me.homeShellId,
      myOwnershipShares: me.ownershipShares,
      myReputation: me.reputation,
      myDebrisCaused: me.stats.debrisCaused,
      myDebrisCleared: me.stats.debrisCleared,
      myRoyaltiesEarned: me.stats.royaltiesEarned,
      solarCycle: { ...state.solarCycle },
      megastructure: {
        currentPhaseIndex: state.megastructure.currentPhaseIndex,
        completedPhases: state.megastructure.completedPhases,
        totalPhases: state.megastructure.phases.length,
        overdriveModules: state.megastructure.overdriveModules,
        activePhase: curPhase
          ? {
              id: curPhase.id,
              name: curPhase.name,
              requiredModules: curPhase.requiredModules,
              completed: curPhase.completed,
              remaining: Math.max(0, curPhase.requiredModules - curPhase.completed),
              myContribution: curPhase.contributions[factionId] || 0,
              topContributor,
              topContribution,
            }
          : null,
      },
      patents: {
        published: Object.values(state.patents.published).map((p) => ({
          patentId: p.patentId,
          ownerId: p.ownerId,
          royaltiesCollected: p.royaltiesCollected,
        })),
        available: availablePatents,
        myPublished,
        mySecretBlueprints: [...me.secretPatents],
      },
      trackedIntel: {
        rivalBlueprints,
        detectedCovertOps,
        silentTugsTracked,
      },
      activeTreaties: state.activeTreaties.map((t) => ({ ...t })),
      kesslerSummary: {
        avgDebris: state.avgDebris,
        cascadeCount: state.shells.filter((s) => s.kesslerCascade).length,
        cascadingShellIds: state.shells.filter((s) => s.kesslerCascade).map((s) => s.id),
        kesslerLockIn: state.kesslerLockIn,
      },
      rivals,
      orbitalMechanics: computeOrbitalMechanicsApi(state, factionId, nodes),
    },
  }
}

// ============================================================================
// Action Application (`applyFactionActions`)
// Supported actions: launch_tug, build_collector, beam_power, clear_debris,
// harden_shield, claim_patent, deliver_module, arbitrate_treaty,
// sabotage_tether, message
// ============================================================================

export function applyFactionActions(state, factionId, actions) {
  const me = state.consortia[factionId]
  if (!me || !me.alive || !Array.isArray(actions)) {
    return { applied: 0, rejected: Array.isArray(actions) ? actions.length : 0, events: [] }
  }

  const def = getConsortiumDef(me)
  let applied = 0
  let rejected = 0
  const events = []
  const usedTugIds = new Set()
  const builtShells = new Set()
  const clearedShells = new Set()
  let arbitratedThisTick = false
  let sabotagedThisTick = false
  let beamedThisTick = false

  const phaseDeltaVMult = state.megastructure.completedPhases >= 2 ? 0.85 : 1.0
  const patentDeltaVMult = hasPublishedPatent(state, factionId, 'cryo_hall_thruster') ? 0.84 : 1.0

  for (const act of actions.slice(0, 10)) {
    if (!act || typeof act !== 'object' || typeof act.type !== 'string') {
      rejected++
      continue
    }

    switch (act.type) {
      // ----------------------------------------------------------------------
      // 1. launch_tug: Exact delta-V transfer of an existing tug OR commission a new tug
      // ----------------------------------------------------------------------
      case 'launch_tug': {
        const destId = act.to || act.target
        const dest = destId ? state.shellsById[destId] : null
        if (!dest) {
          rejected++
          break
        }
        const meta = act.meta && typeof act.meta === 'object' ? act.meta : {}
        const wantStealth = Boolean(meta.stealth)
        const wantRush = Boolean(meta.rush)
        const mission = typeof meta.mission === 'string' ? meta.mission : wantStealth ? 'recon' : 'logistics'

        const myActiveTugs = state.tugs.filter((t) => t.factionId === factionId && t.hp > 0)
        let tug = null
        if (act.actorId) {
          tug = myActiveTugs.find((t) => t.id === act.actorId && t.transitTicks === 0 && !usedTugIds.has(t.id))
        } else if (!meta.commission) {
          const idle = myActiveTugs.filter((t) => t.transitTicks === 0 && !usedTugIds.has(t.id))
          if (act.from) {
            tug = idle.find((t) => t.shellId === act.from) || idle[0]
          } else {
            // Pick closest idle tug by exact delta-V
            let bestT = null
            let bestDv = Infinity
            for (const cand of idle) {
              if (cand.shellId === dest.id) continue
              const path = computeTransferDeltaV(state, cand.shellId, dest.id, factionId)
              if (path && path.deltaV < bestDv) {
                bestDv = path.deltaV
                bestT = cand
              }
            }
            tug = bestT || idle[0] || null
          }
        }

        // Commission a brand new tug if requested (or if faction has < 5 tugs and no idle tug available)
        if (!tug && (meta.commission || myActiveTugs.length < 5)) {
          const maxTugs = 6
          const alloyCost = 18
          const elecCost = 6
          const launchProp = round1(8 * def.propellantMult * patentDeltaVMult)
          const origin = state.shellsById[act.from || me.homeShellId]
          if (
            myActiveTugs.length >= maxTugs ||
            !origin ||
            origin.owner !== factionId ||
            me.resources.alloys < alloyCost ||
            me.resources.electronics < elecCost ||
            me.resources.propellant < launchProp
          ) {
            rejected++
            break
          }
          me.resources.alloys = round1(me.resources.alloys - alloyCost)
          me.resources.electronics = round1(me.resources.electronics - elecCost)
          me.resources.propellant = round1(me.resources.propellant - launchProp)
          state.ledger.totalPropellantBurned = round1(state.ledger.totalPropellantBurned + launchProp)

          tug = {
            id: `TUG-${state.nextTugSeq++}`,
            factionId,
            shellId: origin.id,
            destinationShellId: origin.id,
            transitTicks: 0,
            hp: 30,
            maxHp: 30,
            stealth: wantStealth,
            mission,
            cargo: { alloys: 0, electronics: 0, propellant: 0 },
          }
          state.tugs.push(tug)
          // Launching a fresh hull into orbit adds minor launch debris
          addShellDebris(state, origin, wantRush ? 6 : 2.5, factionId)
        }

        if (!tug) {
          rejected++
          break
        }

        const route = computeTransferDeltaV(state, tug.shellId, dest.id, factionId)
        if (!route) {
          rejected++
          break
        }

        // Optional cargo load (strictly conserved: deducted from stockpile, carried on tug)
        const rawCargo = meta.cargo && typeof meta.cargo === 'object' ? meta.cargo : {}
        const loadAlloys = clamp(round1(Number(rawCargo.alloys) || 0), 0, Math.min(24, me.resources.alloys))
        const loadElec = clamp(round1(Number(rawCargo.electronics) || 0), 0, Math.min(14, me.resources.electronics))
        const payloadMassFactor = 1 + (loadAlloys + loadElec) * 0.015
        const stealthMult = wantStealth ? (def.stealthBonus > 0 ? 1.08 : 1.28) : 1.0
        const rushMult = wantRush ? 1.35 : 1.0
        const propCost = round1(
          Math.max(1.5, route.deltaV * payloadMassFactor * def.propellantMult * phaseDeltaVMult * patentDeltaVMult * stealthMult * rushMult),
        )

        if (me.resources.propellant < propCost) {
          rejected++
          break
        }

        me.resources.propellant = round1(me.resources.propellant - propCost)
        me.resources.alloys = round1(me.resources.alloys - loadAlloys)
        me.resources.electronics = round1(me.resources.electronics - loadElec)
        state.ledger.totalPropellantBurned = round1(state.ledger.totalPropellantBurned + propCost)

        tug.cargo.alloys = round1(tug.cargo.alloys + loadAlloys)
        tug.cargo.electronics = round1(tug.cargo.electronics + loadElec)
        tug.stealth = wantStealth
        tug.mission = mission
        tug.destinationShellId = dest.id
        usedTugIds.add(tug.id)

        const originShell = state.shellsById[tug.shellId]
        // Exact transit ticks: 0 if immediate 1-hop or rushed, else 1 tick for multi-hop deep transfer
        const transit = route.hops <= 1 || wantRush ? 0 : 1
        tug.transitTicks = transit
        if (transit === 0) {
          tug.shellId = dest.id
          // Unload cargo cleanly on arrival (conservation invariant!)
          const delivered = round1(tug.cargo.alloys + tug.cargo.electronics)
          if (delivered > 0) {
            me.resources.alloys = round1(me.resources.alloys + tug.cargo.alloys)
            me.resources.electronics = round1(me.resources.electronics + tug.cargo.electronics)
            me.stats.tugCargoDelivered = round1(me.stats.tugCargoDelivered + delivered)
            tug.cargo.alloys = 0
            tug.cargo.electronics = 0
          }
          // Immediate harvest bonus on arrival at an asteroid tether dock
          if (dest.type === 'tether_dock' && dest.tetherIntegrity > 20) {
            const tetherBonus = hasPublishedPatent(state, factionId, 'graphene_tether_anchor') ? 1.2 : 1.0
            const haulAlloys = round1(Math.min(dest.oreReserve, 8 * def.oreYieldMult * tetherBonus))
            const haulProp = round1(Math.min(dest.propellantReserve, 7 * tetherBonus))
            dest.oreReserve = round1(dest.oreReserve - haulAlloys)
            dest.propellantReserve = round1(dest.propellantReserve - haulProp)
            me.resources.alloys = round1(me.resources.alloys + haulAlloys)
            me.resources.propellant = round1(me.resources.propellant + haulProp)
            me.stats.tugCargoDelivered = round1(me.stats.tugCargoDelivered + haulAlloys + haulProp)
            payActionRoyalties(state, factionId, 'tether_harvest')
          }
          // Non-silent tugs claim unowned neutral shells on arrival if energy permits? Keep claiming on build_collector / tug stationing.
          if (!dest.owner && !wantStealth && (dest.type === 'tether_dock' || dest.type === 'mass_driver' || dest.type === 'radiation_vault')) {
            dest.owner = factionId
          }
        }

        // Debris generation: reckless rushed launches or high-congestion launches add Kessler debris!
        const launchDebris = wantRush ? 6.5 : originShell && originShell.debris >= 30 ? 3.0 : 1.2
        addShellDebris(state, dest, launchDebris, factionId)
        if (wantRush && hasActiveTreaty(state, 'kessler_clean_act')) {
          const fine = round1(Math.min(me.resources.credits, 4))
          me.resources.credits = round1(me.resources.credits - fine)
          me.reputation = clamp(me.reputation - 2, 0, 100)
        }

        me.stats.tugsLaunched += 1
        payActionRoyalties(state, factionId, 'launch_tug')
        recomputeOpticalRadar(state)

        events.push({
          tick: state.tick,
          type: 'tug_launched',
          factionId,
          shellId: dest.id,
          deltaV: route.deltaV,
          stealth: wantStealth,
          public: !wantStealth,
        })
        applied++
        break
      }

      // ----------------------------------------------------------------------
      // 2. build_collector: Construct a Solar Collector Array on a reachable shell
      // ----------------------------------------------------------------------
      case 'build_collector': {
        const target = act.target ? state.shellsById[act.target] : null
        if (!target || builtShells.has(target.id)) {
          rejected++
          break
        }
        // Must own target OR target is unowned and reachable (adjacent to owned or occupied by own tug)
        const hasOwnTug = state.tugs.some((t) => t.factionId === factionId && t.hp > 0 && t.transitTicks === 0 && t.shellId === target.id)
        const adjOwned = target.neighbors.some((nid) => state.shellsById[nid]?.owner === factionId)
        if (target.owner && target.owner !== factionId) {
          rejected++
          break
        }
        if (!target.owner && !hasOwnTug && !adjOwned) {
          rejected++
          break
        }
        if (target.collectors >= 6) {
          rejected++
          break
        }

        const alloyCost = 14
        const elecCost = 6
        const propCost = target.owner === factionId ? 2 : 5
        if (me.resources.alloys < alloyCost || me.resources.electronics < elecCost || me.resources.propellant < propCost) {
          rejected++
          break
        }

        me.resources.alloys = round1(me.resources.alloys - alloyCost)
        me.resources.electronics = round1(me.resources.electronics - elecCost)
        me.resources.propellant = round1(me.resources.propellant - propCost)
        state.ledger.totalPropellantBurned = round1(state.ledger.totalPropellantBurned + propCost)

        target.owner = factionId
        target.collectors += 1
        builtShells.add(target.id)
        me.stats.collectorsBuilt += 1
        addShellDebris(state, target, 1.4, factionId)
        payActionRoyalties(state, factionId, 'build_collector')
        recomputeOpticalRadar(state)

        events.push({
          tick: state.tick,
          type: 'collector_built',
          factionId,
          shellId: target.id,
          collectors: target.collectors,
          public: true,
        })
        applied++
        break
      }

      // ----------------------------------------------------------------------
      // 3. beam_power: Transmit microwave/laser power from solar ring to target shell or ally
      // ----------------------------------------------------------------------
      case 'beam_power': {
        if (beamedThisTick) {
          rejected++
          break
        }
        const meta = act.meta && typeof act.meta === 'object' ? act.meta : {}
        const amount = clamp(round1(Number(act.amount) || 18), 8, 45)
        if (me.resources.energy < amount) {
          rejected++
          break
        }

        const source =
          (act.from && state.shellsById[act.from]?.owner === factionId ? state.shellsById[act.from] : null) ||
          state.shells
            .filter((s) => s.owner === factionId && s.collectors > 0)
            .sort((a, b) => b.collectors * b.solarFlux - a.collectors * a.solarFlux)[0]
        if (!source) {
          rejected++
          break
        }

        const treatyBeamBonus = hasActiveTreaty(state, 'solar_shield_pact') ? 1.15 : 1.0
        const patentBeamBonus = hasPublishedPatent(state, factionId, 'lagrange_microwave_relay') ? 1.16 : 1.0
        const eff = clamp(0.76 * def.beamEffMult * treatyBeamBonus * patentBeamBonus, 0.5, 1.18)

        // Cooperative power sale to another consortium OR internal beaming to a shell
        const toFactionId = meta.toFactionId && state.consortia[meta.toFactionId] && meta.toFactionId !== factionId ? meta.toFactionId : null
        if (toFactionId) {
          const buyer = state.consortia[toFactionId]
          if (!buyer.alive) {
            rejected++
            break
          }
          const delivered = round1(amount * eff)
          const price = round1(Math.min(buyer.resources.credits, delivered * 0.45))
          me.resources.energy = round1(me.resources.energy - amount)
          buyer.resources.energy = round1(clamp(buyer.resources.energy + delivered, 0, 260))
          transferCreditsConserved(state, toFactionId, factionId, price, 'power_sale')
          me.reputation = clamp(me.reputation + 2, 0, 100)
          me.stats.beamedPowerTotal = round1(me.stats.beamedPowerTotal + delivered)
          beamedThisTick = true
          payActionRoyalties(state, factionId, 'beam_power')
          events.push({
            tick: state.tick,
            type: 'power_beamed_coop',
            factionId,
            targetFactionId: toFactionId,
            delivered,
            credits: price,
            public: true,
          })
          applied++
          break
        }

        const target = act.target ? state.shellsById[act.target] : null
        if (!target || target.owner !== factionId) {
          rejected++
          break
        }
        const delivered = round1(amount * eff)
        me.resources.energy = round1(me.resources.energy - amount)
        target.beamedEnergyBonus = round1(target.beamedEnergyBonus + delivered)
        // Beamed power accelerates local orbital solar smelting, fab & research and yields commercial grid credits
        me.resources.alloys = round1(me.resources.alloys + round1(delivered * 0.16))
        me.resources.electronics = round1(me.resources.electronics + round1(delivered * 0.2))
        me.resources.research = round1(me.resources.research + round1(delivered * 0.14 * def.researchMult))
        me.resources.credits = round1(me.resources.credits + round1(delivered * 0.28))
        me.stats.beamedPowerTotal = round1(me.stats.beamedPowerTotal + delivered)
        beamedThisTick = true
        payActionRoyalties(state, factionId, 'beam_power')

        events.push({
          tick: state.tick,
          type: 'power_beamed',
          factionId,
          shellId: target.id,
          delivered,
          public: false,
        })
        applied++
        break
      }

      // ----------------------------------------------------------------------
      // 4. clear_debris: Laser broom sweep & optical lidar scan on target shell
      // ----------------------------------------------------------------------
      case 'clear_debris': {
        const target = act.target ? state.shellsById[act.target] : null
        if (!target || clearedShells.has(target.id) || target.debris <= 0.5) {
          rejected++
          break
        }
        // Must have optical radar >= 1 OR shell is cascading globally (reachable via long-range sweeper)
        const radar = getEffectiveRadar(state, target, factionId)
        if (radar === 0 && !target.kesslerCascade) {
          rejected++
          break
        }
        const cleanAct = hasActiveTreaty(state, 'kessler_clean_act')
        const energyCost = round1(12 * (cleanAct ? 0.75 : 1.0))
        const propCost = 2.5
        if (me.resources.energy < energyCost || me.resources.propellant < propCost) {
          rejected++
          break
        }

        me.resources.energy = round1(me.resources.energy - energyCost)
        me.resources.propellant = round1(me.resources.propellant - propCost)
        state.ledger.totalPropellantBurned = round1(state.ledger.totalPropellantBurned + propCost)

        const broomBonus = hasPublishedPatent(state, factionId, 'phase_laser_broom') ? 1.25 : 1.0
        const sweepPower = round1(22 * def.debrisClearMult * broomBonus)
        const cleared = clearShellDebris(state, target, sweepPower, factionId)
        clearedShells.add(target.id)

        // Laser lidar sweep establishes active optical radar lock for 2 ticks!
        target.radarBoostUntil[factionId] = state.tick + 2
        me.reputation = clamp(me.reputation + (cleanAct ? 5 : 2.5), 0, 100)
        me.resources.influence = round1(me.resources.influence + 2)
        if (hasPublishedPatent(state, factionId, 'orbital_slag_smelter')) {
          me.resources.alloys = round1(me.resources.alloys + round1(cleared * 0.25))
        }

        payActionRoyalties(state, factionId, 'clear_debris')
        recomputeOpticalRadar(state)

        events.push({
          tick: state.tick,
          type: 'debris_cleared',
          factionId,
          shellId: target.id,
          cleared,
          remainingDebris: target.debris,
          public: true,
        })
        applied++
        break
      }

      // ----------------------------------------------------------------------
      // 5. harden_shield: Faraday CME & Whipple debris shielding + optical sensor boost
      // ----------------------------------------------------------------------
      case 'harden_shield': {
        const shieldPact = hasActiveTreaty(state, 'solar_shield_pact') ? 0.8 : 1.0
        const baffleBonus = hasPublishedPatent(state, factionId, 'magneto_cme_baffle') ? 2 : 0
        const target = act.target ? state.shellsById[act.target] : null

        if (target) {
          if (target.owner !== factionId) {
            rejected++
            break
          }
          const energyCost = round1(11 * def.shieldCostMult * shieldPact)
          const elecCost = round1(6 * def.shieldCostMult * shieldPact)
          if (me.resources.energy < energyCost || me.resources.electronics < elecCost) {
            rejected++
            break
          }
          me.resources.energy = round1(me.resources.energy - energyCost)
          me.resources.electronics = round1(me.resources.electronics - elecCost)
          target.shieldTicks = Math.min(10, target.shieldTicks + 4 + baffleBonus)
          target.hardening = Math.min(4, target.hardening + 1)
          target.radarBoostUntil[factionId] = state.tick + 3
        } else {
          // Fleet-wide shielding across all owned shells
          const owned = state.shells.filter((s) => s.owner === factionId)
          if (!owned.length) {
            rejected++
            break
          }
          const energyCost = round1((10 + owned.length * 2.5) * def.shieldCostMult * shieldPact)
          const elecCost = round1((5 + owned.length * 1.5) * def.shieldCostMult * shieldPact)
          if (me.resources.energy < energyCost || me.resources.electronics < elecCost) {
            rejected++
            break
          }
          me.resources.energy = round1(me.resources.energy - energyCost)
          me.resources.electronics = round1(me.resources.electronics - elecCost)
          for (const s of owned) {
            s.shieldTicks = Math.min(10, s.shieldTicks + 3 + baffleBonus)
            s.hardening = Math.min(4, s.hardening + 1)
            s.radarBoostUntil[factionId] = state.tick + 2
          }
        }

        payActionRoyalties(state, factionId, 'harden_shield')
        recomputeOpticalRadar(state)
        events.push({
          tick: state.tick,
          type: 'shield_hardened',
          factionId,
          shellId: target ? target.id : null,
          scope: target ? 'single' : 'all_owned',
          public: false,
        })
        applied++
        break
      }

      // ----------------------------------------------------------------------
      // 6. claim_patent: Draft covert blueprint patent OR publish exclusive royalty patent
      // ----------------------------------------------------------------------
      case 'claim_patent': {
        const patentId = act.item || act.target
        const pDef = patentId ? PATENTS_BY_ID[patentId] : null
        if (!pDef) {
          rejected++
          break
        }
        // Already published exclusively by someone?
        if (state.patents.published[patentId]) {
          rejected++
          break
        }
        const meta = act.meta && typeof act.meta === 'object' ? act.meta : {}
        const covert = Boolean(meta.covert)
        const alreadySecret = me.secretPatents.includes(patentId)

        if (covert) {
          if (alreadySecret) {
            rejected++
            break
          }
          const rCost = round1(pDef.researchCost * def.patentCostMult * 0.72)
          const cCost = round1(pDef.creditCost * def.patentCostMult * 0.65)
          if (me.resources.research < rCost || me.resources.credits < cCost) {
            rejected++
            break
          }
          me.resources.research = round1(me.resources.research - rCost)
          me.resources.credits = round1(me.resources.credits - cCost)
          me.secretPatents.push(patentId)
          // Covert blueprint stays strictly hidden under fog-of-war!
          events.push({
            tick: state.tick,
            type: 'blueprint_drafted',
            factionId,
            patentId,
            covert: true,
            public: false,
          })
          applied++
          break
        }

        // Public patent registration (cheaper if already drafted as covert blueprint!)
        const discount = alreadySecret ? 0.42 : 1.0
        const rCost = round1(pDef.researchCost * def.patentCostMult * discount)
        const cCost = round1(pDef.creditCost * def.patentCostMult * discount)
        if (me.resources.research < rCost || me.resources.credits < cCost) {
          rejected++
          break
        }
        me.resources.research = round1(me.resources.research - rCost)
        me.resources.credits = round1(me.resources.credits - cCost)
        if (alreadySecret) {
          me.secretPatents = me.secretPatents.filter((id) => id !== patentId)
        }
        // Remove obsolete covert drafts of this patent from rivals who lost the patent race
        for (const other of Object.values(state.consortia)) {
          if (other.id !== factionId && other.secretPatents.includes(patentId)) {
            other.secretPatents = other.secretPatents.filter((id) => id !== patentId)
          }
        }
        state.patents.published[patentId] = {
          patentId,
          ownerId: factionId,
          publishedTick: state.tick,
          royaltiesCollected: 0,
        }
        me.stats.patentsPublished += 1
        me.reputation = clamp(me.reputation + 3, 0, 100)

        events.push({
          tick: state.tick,
          type: 'patent_published',
          factionId,
          patentId,
          public: true,
        })
        applied++
        break
      }

      // ----------------------------------------------------------------------
      // 7. deliver_module: Assemble & contribute module(s) to shared Megastructure Milestone Phase
      // ----------------------------------------------------------------------
      case 'deliver_module': {
        const count = clamp(Math.floor(Number(act.amount) || 1), 1, 2)
        const target =
          (act.target ? state.shellsById[act.target] : null) ||
          state.shells.find((s) => s.canAssemble && s.owner === factionId)
        if (!target || !target.canAssemble) {
          rejected++
          break
        }
        const canAccess =
          target.owner === factionId ||
          state.tugs.some((t) => t.factionId === factionId && t.hp > 0 && t.transitTicks === 0 && t.shellId === target.id)
        if (!canAccess) {
          rejected++
          break
        }

        const autowelderMult = hasPublishedPatent(state, factionId, 'truss_autowelder') ? 0.88 : 1.0
        const alloyCost = round1(17 * count * def.moduleCostMult * autowelderMult)
        const elecCost = round1(9 * count * def.moduleCostMult)
        const energyCost = round1(11 * count)
        if (me.resources.alloys < alloyCost || me.resources.electronics < elecCost || me.resources.energy < energyCost) {
          rejected++
          break
        }

        me.resources.alloys = round1(me.resources.alloys - alloyCost)
        me.resources.electronics = round1(me.resources.electronics - elecCost)
        me.resources.energy = round1(me.resources.energy - energyCost)

        // Credit modules into active megastructure phase(s) with exact conservation!
        let remainingToApply = count
        let sharesAwarded = round1(count * 1.5)
        me.ownershipShares = round1(me.ownershipShares + sharesAwarded)
        state.ledger.totalSharesIssued = round1(state.ledger.totalSharesIssued + sharesAwarded)
        me.stats.modulesDelivered += count
        state.ledger.totalModulesDelivered += count
        me.resources.credits = round1(me.resources.credits + count * 8)

        while (remainingToApply > 0) {
          const phase = state.megastructure.phases[state.megastructure.currentPhaseIndex]
          if (!phase || phase.complete) {
            state.megastructure.overdriveModules += remainingToApply
            remainingToApply = 0
            break
          }
          const room = phase.requiredModules - phase.completed
          const put = Math.min(room, remainingToApply)
          phase.completed += put
          phase.contributions[factionId] = (phase.contributions[factionId] || 0) + put
          remainingToApply -= put

          if (phase.completed >= phase.requiredModules) {
            phase.complete = true
            state.megastructure.completedPhases += 1
            // Determine majority owner of this phase (deterministic tie-break by total modulesDelivered then id)
            const ranked = Object.entries(phase.contributions)
              .filter(([, v]) => v > 0)
              .sort((a, b) => {
                if (b[1] !== a[1]) return b[1] - a[1]
                const da = state.consortia[a[0]]?.stats.modulesDelivered || 0
                const db = state.consortia[b[0]]?.stats.modulesDelivered || 0
                if (db !== da) return db - da
                return a[0].localeCompare(b[0])
              })
            if (ranked.length > 0) {
              const majId = ranked[0][0]
              phase.majorityWinner = majId
              const majCons = state.consortia[majId]
              majCons.ownershipShares = round1(majCons.ownershipShares + phase.majorityBonusShares)
              state.ledger.totalSharesIssued = round1(state.ledger.totalSharesIssued + phase.majorityBonusShares)
              majCons.stats.phasesMajorityWon += 1
              majCons.resources.credits = round1(majCons.resources.credits + 16)
            }
            // Contributor dividend
            for (const [cid, cAmt] of ranked) {
              const cObj = state.consortia[cid]
              if (cObj) {
                const bonusShare = round1((cAmt / phase.requiredModules) * 3)
                cObj.ownershipShares = round1(cObj.ownershipShares + bonusShare)
                state.ledger.totalSharesIssued = round1(state.ledger.totalSharesIssued + bonusShare)
                cObj.reputation = clamp(cObj.reputation + 4, 0, 100)
              }
            }
            events.push({
              tick: state.tick,
              type: 'milestone_phase_completed',
              phaseId: phase.id,
              majorityWinner: phase.majorityWinner,
              public: true,
            })
            if (state.megastructure.currentPhaseIndex < state.megastructure.phases.length - 1) {
              state.megastructure.currentPhaseIndex += 1
            }
          }
        }

        addShellDebris(state, target, 1.5 * count, factionId)
        payActionRoyalties(state, factionId, 'deliver_module')

        events.push({
          tick: state.tick,
          type: 'module_delivered',
          factionId,
          shellId: target.id,
          amount: count,
          public: true,
        })
        applied++
        break
      }

      // ----------------------------------------------------------------------
      // 8. arbitrate_treaty: Sanctions, Patent Audits, Sabotage Tribunals, Global Decrees
      // ----------------------------------------------------------------------
      case 'arbitrate_treaty': {
        if (arbitratedThisTick) {
          rejected++
          break
        }
        const ruling = act.item || 'kessler_clean_act'
        const lidarBonus = hasPublishedPatent(state, factionId, 'kessler_lidar_grid') ? 1.2 : 1.0

        // Decree enactment
        if (TREATY_DECREES[ruling]) {
          const dec = TREATY_DECREES[ruling]
          if (hasActiveTreaty(state, ruling) || me.resources.influence < dec.influenceCost || me.resources.credits < dec.creditCost) {
            rejected++
            break
          }
          me.resources.influence = round1(me.resources.influence - dec.influenceCost)
          me.resources.credits = round1(me.resources.credits - dec.creditCost)
          state.activeTreaties.push({
            id: dec.id,
            name: dec.name,
            proposerId: factionId,
            remainingTicks: dec.duration,
          })
          me.reputation = clamp(me.reputation + 4, 0, 100)
          me.stats.treatyRulingsWon += 1
          arbitratedThisTick = true
          payActionRoyalties(state, factionId, 'arbitrate_treaty')
          events.push({
            tick: state.tick,
            type: 'treaty_enacted',
            factionId,
            treatyId: dec.id,
            public: true,
          })
          applied++
          break
        }

        // Targeted tribunal rulings
        if (ruling === 'debris_sanction') {
          if (me.resources.influence < 9 || state.tick - (me.lastSanctionTick ?? -5) < 3) {
            rejected++
            break
          }
          const targetId =
            act.target && state.consortia[act.target] && act.target !== factionId
              ? act.target
              : Object.values(state.consortia)
                  .filter((c) => c.id !== factionId && c.alive)
                  .sort((a, b) => b.stats.debrisCaused - a.stats.debrisCaused)[0]?.id
          const offender = targetId ? state.consortia[targetId] : null
          if (!offender || offender.stats.debrisCaused < 14 || offender.stats.debrisCaused <= me.stats.debrisCaused * 1.05) {
            rejected++
            break
          }
          me.resources.influence = round1(me.resources.influence - 9)
          me.lastSanctionTick = state.tick
          const fine = round1(16 * def.treatyPower * lidarBonus)
          const paid = transferCreditsConserved(state, offender.id, factionId, fine, 'sanction')
          offender.stats.sanctionsIncurred += 1
          offender.reputation = clamp(offender.reputation - 6, 0, 100)
          me.stats.treatyRulingsWon += 1
          me.reputation = clamp(me.reputation + 3, 0, 100)
          arbitratedThisTick = true
          payActionRoyalties(state, factionId, 'arbitrate_treaty')
          events.push({
            tick: state.tick,
            type: 'debris_sanction_upheld',
            factionId,
            targetFactionId: offender.id,
            fine: paid,
            public: true,
          })
          applied++
          break
        }

        if (ruling === 'patent_audit') {
          if (me.resources.influence < 7 || me.resources.credits < 5) {
            rejected++
            break
          }
          const targetId =
            act.target && state.consortia[act.target] && act.target !== factionId
              ? act.target
              : Object.values(state.consortia)
                  .filter((c) => c.id !== factionId && c.alive)
                  .sort((a, b) => b.stats.patentsPublished - a.stats.patentsPublished)[0]?.id
          const targetCons = targetId ? state.consortia[targetId] : null
          if (!targetCons) {
            rejected++
            break
          }
          me.resources.influence = round1(me.resources.influence - 7)
          me.resources.credits = round1(me.resources.credits - 5)
          state.activeAudits.push({
            petitionerId: factionId,
            targetId: targetCons.id,
            untilTick: state.tick + 3,
          })
          // Immediately expose any covert blueprints held by targetCons
          if (targetCons.secretPatents.length > 0) {
            me.trackedRivalBlueprints[targetCons.id] = [...new Set([...(me.trackedRivalBlueprints[targetCons.id] || []), ...targetCons.secretPatents])]
          }
          // Cap excessive royalty fees charged by targetCons to petitioner for 4 ticks
          const targetPubCount = Object.values(state.patents.published).filter((p) => p.ownerId === targetCons.id).length
          if (targetPubCount >= 1) {
            me.royaltyCapFrom[targetCons.id] = state.tick + 4
          }
          me.stats.treatyRulingsWon += 1
          arbitratedThisTick = true
          recomputeOpticalRadar(state)
          payActionRoyalties(state, factionId, 'arbitrate_treaty')
          events.push({
            tick: state.tick,
            type: 'patent_audit_ordered',
            factionId,
            targetFactionId: targetCons.id,
            blueprintsExposed: targetCons.secretPatents.length,
            public: true,
          })
          applied++
          break
        }

        if (ruling === 'sabotage_tribunal') {
          if (me.resources.influence < 6) {
            rejected++
            break
          }
          // Find an unadjudicated covert op detected by optical radar
          const evidence = state.covertOps.find(
            (op) =>
              !op.adjudicated &&
              op.detectedBy[factionId] &&
              (!act.target || op.culpritId === act.target),
          )
          me.resources.influence = round1(me.resources.influence - 6)
          arbitratedThisTick = true
          if (evidence) {
            evidence.adjudicated = true
            const culprit = state.consortia[evidence.culpritId]
            const restitution = transferCreditsConserved(state, culprit.id, factionId, round1(22 * def.treatyPower), 'restitution')
            if (culprit.ownershipShares >= 1) {
              culprit.ownershipShares = round1(culprit.ownershipShares - 1)
              me.ownershipShares = round1(me.ownershipShares + 1)
            }
            culprit.stats.sanctionsIncurred += 1
            culprit.stats.sabotagesCaught += 1
            culprit.reputation = clamp(culprit.reputation - 12, 0, 100)
            me.stats.treatyRulingsWon += 1
            me.reputation = clamp(me.reputation + 6, 0, 100)
            events.push({
              tick: state.tick,
              type: 'sabotage_convicted',
              factionId,
              targetFactionId: culprit.id,
              shellId: evidence.shellId,
              restitution,
              public: true,
            })
          } else {
            // Unsubstantiated accusation incurs tribunal fee
            const fee = round1(Math.min(me.resources.credits, 6))
            me.resources.credits = round1(me.resources.credits - fee)
            me.reputation = clamp(me.reputation - 4, 0, 100)
            events.push({
              tick: state.tick,
              type: 'tribunal_dismissed',
              factionId,
              public: true,
            })
          }
          payActionRoyalties(state, factionId, 'arbitrate_treaty')
          applied++
          break
        }

        rejected++
        break
      }

      // ----------------------------------------------------------------------
      // 9. sabotage_tether: Covert tether severing or debris-seeding op (hidden unless tracked!)
      // ----------------------------------------------------------------------
      case 'sabotage_tether': {
        if (sabotagedThisTick) {
          rejected++
          break
        }
        const target = act.target ? state.shellsById[act.target] : null
        if (!target || target.owner === factionId) {
          rejected++
          break
        }
        // Require a tug at target or adjacent shell, OR optical radar >= 1
        const myNearbyTug = state.tugs.find(
          (t) =>
            t.factionId === factionId &&
            t.hp > 0 &&
            t.transitTicks === 0 &&
            (t.shellId === target.id || target.neighbors.includes(t.shellId)),
        )
        if (!myNearbyTug && getEffectiveRadar(state, target, factionId) === 0) {
          rejected++
          break
        }
        const propCost = 6
        const credCost = 8
        if (me.resources.propellant < propCost || me.resources.credits < credCost) {
          rejected++
          break
        }

        const meta = act.meta && typeof act.meta === 'object' ? act.meta : {}
        const mode = meta.mode === 'seed_debris' || (target.type !== 'tether_dock' && target.type !== 'mass_driver') ? 'seed_debris' : 'sever_tether'

        me.resources.propellant = round1(me.resources.propellant - propCost)
        me.resources.credits = round1(me.resources.credits - credCost)
        state.ledger.totalPropellantBurned = round1(state.ledger.totalPropellantBurned + propCost)
        sabotagedThisTick = true

        const victimId = target.owner
        const victimHasAnchor = victimId && hasPublishedPatent(state, victimId, 'graphene_tether_anchor')

        if (mode === 'sever_tether' && (target.type === 'tether_dock' || target.type === 'mass_driver')) {
          const dmg = victimHasAnchor ? 24 : 46
          target.tetherIntegrity = Math.max(0, target.tetherIntegrity - dmg)
          addShellDebris(state, target, 14, factionId)
          if (victimId && state.consortia[victimId]) {
            const loot = round1(Math.min(state.consortia[victimId].resources.alloys, 10))
            state.consortia[victimId].resources.alloys = round1(state.consortia[victimId].resources.alloys - loot)
            me.resources.alloys = round1(me.resources.alloys + loot)
          }
        } else {
          // Covert debris-seeding op spikes debris dangerously toward Kessler Cascade!
          addShellDebris(state, target, 19, factionId)
        }

        const op = {
          id: `OP-${state.nextOpSeq++}`,
          tick: state.tick,
          shellId: target.id,
          culpritId: factionId,
          mode,
          detectedBy: {},
          adjudicated: false,
        }
        // Only consortia with active optical radar (>= 2) on target shell detect who did it!
        for (const fid of Object.keys(state.consortia)) {
          if (fid === factionId) continue
          if (getEffectiveRadar(state, target, fid) >= 2) {
            op.detectedBy[fid] = true
          }
        }
        state.covertOps.push(op)
        me.stats.sabotagesExecuted += 1

        events.push({
          tick: state.tick,
          type: mode === 'sever_tether' ? 'tether_damaged' : 'debris_spike_anomaly',
          shellId: target.id,
          culpritId: factionId,
          targetFactionId: victimId,
          covert: true,
          public: false,
        })
        applied++
        break
      }

      // ----------------------------------------------------------------------
      // 10. message: Diplomatic / treaty / coordination mailbox message
      // ----------------------------------------------------------------------
      case 'message': {
        const toId = act.target || act.to
        const dest = toId ? state.consortia[toId] : null
        const text = typeof act.message === 'string' ? act.message.trim().slice(0, 280) : ''
        if (!dest || toId === factionId || !text) {
          rejected++
          break
        }
        const kind = act.meta?.kind ? String(act.meta.kind) : 'diplomacy'
        dest.mailbox.push({ from: factionId, text, tick: state.tick, kind })
        if (dest.mailbox.length > 32) dest.mailbox = dest.mailbox.slice(-32)
        events.push({
          tick: state.tick,
          type: 'message_sent',
          factionId,
          targetFactionId: toId,
          public: false,
        })
        applied++
        break
      }

      default:
        rejected++
        break
    }
  }

  state.recentEvents.push(...events)
  if (state.recentEvents.length > 80) state.recentEvents = state.recentEvents.slice(-80)
  return { applied, rejected, events }
}

// ============================================================================
// World Step Simulation (`stepWorld`)
// Handles: Solar Flare CME cycle, Kessler Cascade feedback & damage to ALL,
// orbital production & finite reserve conservation, tug transit, radar refresh
// ============================================================================

export function stepWorld(state) {
  const tickEvents = []
  const sp = state.worldSpec.solarProfile || { cadence: 8, duration: 2, intensity: 0.8, targetBands: ['solar_ring', 'lagrange'] }
  const dp = state.worldSpec.debrisProfile || { ambientRain: 0.5, rainBands: ['low_orbit'] }

  // 1. Synchronized Solar Flare CME State Machine
  const sc = state.solarCycle
  if (sc.status === 'quiet') {
    sc.etaTicks -= 1
    if (sc.etaTicks <= 2) {
      sc.status = 'warning'
      tickEvents.push({
        tick: state.tick,
        type: 'solar_flare_warning',
        etaTicks: sc.etaTicks,
        intensity: sc.intensity,
        targetBands: [...sc.targetBands],
        public: true,
      })
    }
  } else if (sc.status === 'warning') {
    sc.etaTicks -= 1
    if (sc.etaTicks <= 0) {
      sc.status = 'cme_impact'
      sc.remainingTicks = sc.durationTicks
      sc.flaresOccurred += 1
      tickEvents.push({
        tick: state.tick,
        type: 'solar_flare_cme_impact',
        intensity: sc.intensity,
        targetBands: [...sc.targetBands],
        public: true,
      })
    }
  } else if (sc.status === 'cme_impact') {
    sc.remainingTicks -= 1
    if (sc.remainingTicks <= 0) {
      sc.status = 'quiet'
      sc.etaTicks = Math.max(4, sp.cadence)
      tickEvents.push({
        tick: state.tick,
        type: 'solar_flare_subsided',
        public: true,
      })
    }
  }

  // 2. Ambient Micro-Debris Rain & Natural Orbital Drag Decay
  for (const s of state.shells) {
    if ((dp.ambientRain || 0) > 0 && (dp.rainBands || []).includes(s.type)) {
      addShellDebris(state, s, dp.ambientRain, null)
    }
    const dragDecay = s.type === 'low_orbit' ? 0.9 : 0.15
    if (s.debris > 0) {
      s.debris = round1(Math.max(0, s.debris - dragDecay))
      if (s.debris < s.kesslerThreshold) s.kesslerCascade = false
    }
  }

  // 3. Kessler Cascade Mechanics — DAMAGES EVERYONE's SATELLITES & SPREADS TO NEIGHBOR SHELLS!
  const spilloverQueue = []
  for (const s of state.shells) {
    if (s.debris >= s.kesslerThreshold) {
      s.kesslerCascade = true
      state.kesslerCascadeTicks += 1

      // Damage owner's collectors (unless protected by Whipple patent / active shields)
      if (s.owner && state.consortia[s.owner]?.alive && s.collectors > 0) {
        const owner = state.consortia[s.owner]
        const whipple = hasPublishedPatent(state, s.owner, 'whipple_self_heal')
        const shielded = s.shieldTicks > 0 || s.hardening >= 2
        const destroyProb = (s.debris / 100) * (shielded ? 0.25 : 0.72) * (whipple ? 0.5 : 1.0)
        if (nextRand(state) < destroyProb) {
          s.collectors = Math.max(0, s.collectors - 1)
          // Shattered collector spawns secondary shrapnel!
          addShellDebris(state, s, 4.0, null)
          tickEvents.push({
            tick: state.tick,
            type: 'kessler_collector_destroyed',
            factionId: s.owner,
            shellId: s.id,
            public: true,
          })
        } else {
          // Emergency station-keeping & patching drain
          owner.resources.alloys = round1(Math.max(0, owner.resources.alloys - (whipple ? 2 : 4)))
        }
      }

      // Damage EVERY consortium's tugs located in the cascading shell!
      for (const tug of state.tugs) {
        if (tug.hp <= 0 || tug.transitTicks > 0 || tug.shellId !== s.id) continue
        const whipple = hasPublishedPatent(state, tug.factionId, 'whipple_self_heal')
        const dmg = Math.round((s.shieldTicks > 0 ? 4 : 8) * (whipple ? 0.5 : 1.0))
        tug.hp = Math.max(0, tug.hp - dmg)
        if (tug.hp === 0) {
          addShellDebris(state, s, 6.0, null)
          tickEvents.push({
            tick: state.tick,
            type: 'kessler_tug_destroyed',
            factionId: tug.factionId,
            shellId: s.id,
            public: !tug.stealth,
          })
        }
      }

      // Spillover shrapnel into adjacent concentric shells!
      for (const nid of s.neighbors) {
        spilloverQueue.push({ shellId: nid, amount: 3.2 })
      }
    } else if (s.debris >= 24) {
      // Moderate debris abrasion on unshielded tugs
      for (const tug of state.tugs) {
        if (tug.hp > 0 && tug.transitTicks === 0 && tug.shellId === s.id && s.shieldTicks <= 0) {
          const whipple = hasPublishedPatent(state, tug.factionId, 'whipple_self_heal')
          tug.hp = Math.max(1, tug.hp - (whipple ? 1 : 2))
        }
      }
    }
  }
  for (const spItem of spilloverQueue) {
    addShellDebris(state, state.shellsById[spItem.shellId], spItem.amount, null)
  }

  // 4. Solar Flare CME Impact Resolution
  const phaseFlareMit = state.megastructure.completedPhases >= 3 ? 0.75 : 1.0
  if (sc.status === 'cme_impact') {
    const effIntensity = sc.intensity * phaseFlareMit
    for (const s of state.shells) {
      if (!sc.targetBands.includes(s.type)) continue
      const exposure = effIntensity * s.cmeVulnerability
      if (exposure < 0.25) continue

      const protectedShell = s.shieldTicks > 0 || s.type === 'radiation_vault'
      if (s.owner && state.consortia[s.owner]?.alive) {
        const owner = state.consortia[s.owner]
        if (protectedShell) {
          owner.stats.flaresWeatheredShielded += 1
        } else {
          // Unhardened shell suffers CME surge!
          owner.resources.energy = round1(Math.max(0, owner.resources.energy - round1(10 * exposure)))
          if (s.collectors > 0 && nextRand(state) < clamp(exposure * 0.42 - s.hardening * 0.1, 0.08, 0.65)) {
            s.collectors = Math.max(0, s.collectors - 1)
            owner.stats.cmeLosses += 1
            addShellDebris(state, s, 2.5, null)
            tickEvents.push({
              tick: state.tick,
              type: 'cme_collector_burnout',
              factionId: s.owner,
              shellId: s.id,
              public: true,
            })
          }
        }
      }

      if (!protectedShell) {
        for (const tug of state.tugs) {
          if (tug.hp > 0 && tug.transitTicks === 0 && tug.shellId === s.id) {
            tug.hp = Math.max(1, tug.hp - Math.round(5 * exposure))
          }
        }
      }
    }
  }

  // 5. Orbital Economy, Collector Generation, Finite Tether Harvesting & Fabrication
  const phaseCollectorBonus = state.megastructure.completedPhases >= 1 ? 1.14 : 1.0
  const openTetherBonus = hasActiveTreaty(state, 'open_tether_accord') ? 2.0 : 0

  for (const cons of Object.values(state.consortia)) {
    if (!cons.alive) continue
    const def = getConsortiumDef(cons)
    const mirrorBonus = hasPublishedPatent(state, cons.id, 'photonic_mirror_film') ? 1.14 : 1.0
    const anchorBonus = hasPublishedPatent(state, cons.id, 'graphene_tether_anchor') ? 1.2 : 1.0
    const owned = state.shells.filter((s) => s.owner === cons.id)

    let energyGain = 4.5
    let alloyGain = 4.0
    let propGain = 4.5
    let elecGain = 3.2
    let researchGain = 1.6 * def.researchMult
    let creditGain = 4.0
    let infGain = 2.0
    let harvestedTetherThisTick = false

    for (const s of owned) {
      const debrisEff = s.kesslerCascade ? 0.45 : s.debris >= 22 ? 0.8 : 1.0
      const cmeEff = sc.status === 'cme_impact' && sc.targetBands.includes(s.type) && s.shieldTicks <= 0 && s.type !== 'radiation_vault' ? 0.55 : 1.0

      if (s.collectors > 0) {
        const cOut = s.collectors * 5.8 * s.solarFlux * def.collectorYieldMult * phaseCollectorBonus * mirrorBonus * debrisEff * cmeEff
        energyGain += cOut
        creditGain += s.collectors * 1.4
        researchGain += s.collectors * 0.35 * def.researchMult
      }

      if (s.type === 'lagrange') {
        researchGain += s.researchYield * def.researchMult
        elecGain += 2.2
        infGain += 1.2
      } else if (s.type === 'low_orbit') {
        alloyGain += 3.2
        elecGain += 2.4
      } else if (s.type === 'radiation_vault') {
        elecGain += 2.6
        researchGain += s.researchYield * def.researchMult
      } else if (s.type === 'tether_dock' || s.type === 'mass_driver') {
        const integrityFactor = clamp(s.tetherIntegrity / 100, 0.15, 1.0)
        const wantOre = round1(((s.type === 'tether_dock' ? 7.5 : 4.2) * def.oreYieldMult * anchorBonus + openTetherBonus) * integrityFactor)
        const gotOre = round1(Math.min(s.oreReserve, wantOre))
        s.oreReserve = round1(s.oreReserve - gotOre)
        alloyGain += gotOre

        const wantProp = round1((s.type === 'tether_dock' ? 6.5 : 3.8) * integrityFactor)
        const gotProp = round1(Math.min(s.propellantReserve, wantProp))
        s.propellantReserve = round1(s.propellantReserve - gotProp)
        propGain += gotProp

        if (gotOre > 0) {
          harvestedTetherThisTick = true
        }
      }

      // Passive tether integrity repair on owned docks when energy healthy
      if ((s.type === 'tether_dock' || s.type === 'mass_driver') && s.tetherIntegrity < 100 && cons.resources.energy >= 12) {
        s.tetherIntegrity = Math.min(100, s.tetherIntegrity + 5)
      }
      // Reset single-tick beamed energy bonus after accounting
      s.beamedEnergyBonus = 0
    }
    if (harvestedTetherThisTick) {
      payActionRoyalties(state, cons.id, 'tether_harvest')
    }

    // Active tugs parked on tether docks harvest directly from finite reserves
    for (const tug of state.tugs) {
      if (tug.factionId !== cons.id || tug.hp <= 0) continue
      if (tug.transitTicks > 0) {
        tug.transitTicks -= 1
        if (tug.transitTicks === 0) {
          tug.shellId = tug.destinationShellId
          const delivered = round1(tug.cargo.alloys + tug.cargo.electronics)
          if (delivered > 0) {
            cons.resources.alloys = round1(cons.resources.alloys + tug.cargo.alloys)
            cons.resources.electronics = round1(cons.resources.electronics + tug.cargo.electronics)
            cons.stats.tugCargoDelivered = round1(cons.stats.tugCargoDelivered + delivered)
            tug.cargo.alloys = 0
            tug.cargo.electronics = 0
          }
          const arr = state.shellsById[tug.shellId]
          if (arr && !arr.owner && !tug.stealth && (arr.type === 'tether_dock' || arr.type === 'mass_driver' || arr.type === 'radiation_vault')) {
            arr.owner = cons.id
          }
        }
      } else {
        const s = state.shellsById[tug.shellId]
        if (s && s.type === 'tether_dock' && s.tetherIntegrity >= 25) {
          const gotOre = round1(Math.min(s.oreReserve, 5.2 * def.oreYieldMult * anchorBonus))
          const gotProp = round1(Math.min(s.propellantReserve, 4.5))
          s.oreReserve = round1(s.oreReserve - gotOre)
          s.propellantReserve = round1(s.propellantReserve - gotProp)
          alloyGain += gotOre
          propGain += gotProp
          cons.stats.tugCargoDelivered = round1(cons.stats.tugCargoDelivered + gotOre + gotProp)
        } else if (s && s.owner === cons.id && (s.type === 'low_orbit' || s.type === 'radiation_vault') && tug.hp < tug.maxHp) {
          tug.hp = Math.min(tug.maxHp, tug.hp + 4)
        }
      }
    }

    cons.resources.energy = round1(clamp(cons.resources.energy + energyGain, 0, 260))
    cons.resources.alloys = round1(clamp(cons.resources.alloys + alloyGain, 0, 420))
    cons.resources.propellant = round1(clamp(cons.resources.propellant + propGain, 0, 320))
    cons.resources.electronics = round1(clamp(cons.resources.electronics + elecGain, 0, 260))
    cons.resources.research = round1(clamp(cons.resources.research + researchGain, 0, 220))
    cons.resources.credits = round1(clamp(cons.resources.credits + creditGain, 0, 600))
    cons.resources.influence = round1(clamp(cons.resources.influence + infGain, 0, 120))
  }

  // Prune destroyed tugs
  state.tugs = state.tugs.filter((t) => t.hp > 0)

  // Decrement shields and active treaties
  for (const s of state.shells) {
    if (s.shieldTicks > 0) s.shieldTicks -= 1
  }
  for (const t of state.activeTreaties) t.remainingTicks -= 1
  state.activeTreaties = state.activeTreaties.filter((t) => t.remainingTicks > 0)
  state.activeAudits = state.activeAudits.filter((a) => a.untilTick >= state.tick)

  // Global Kessler Metrics
  state.avgDebris = round1(state.shells.reduce((a, s) => a + s.debris, 0) / state.shells.length)
  if (state.avgDebris >= 78 && !state.kesslerLockIn) {
    state.kesslerLockIn = true
    tickEvents.push({ tick: state.tick, type: 'kessler_global_lock_in', avgDebris: state.avgDebris, public: true })
  }

  state.tick += 1
  recomputeOpticalRadar(state)

  state.done = state.tick >= state.maxTicks
  state.recentEvents.push(...tickEvents)
  if (state.recentEvents.length > 80) state.recentEvents = state.recentEvents.slice(-80)

  return { tickEvents, done: state.done }
}

// ============================================================================
// Scoring (`scoreWorld`)
// ============================================================================

function computeConsortiumScore(state, factionId) {
  const c = state.consortia[factionId]
  const w = state.worldSpec.scoringWeights || { megastructure: 1, infrastructure: 1, patents: 1, stewardship: 1 }
  const ownedShells = state.shells.filter((s) => s.owner === factionId)
  const totalCollectors = ownedShells.reduce((a, s) => a + s.collectors, 0)
  const activeTugs = state.tugs.filter((t) => t.factionId === factionId && t.hp > 0).length
  const publishedCount = Object.values(state.patents.published).filter((p) => p.ownerId === factionId).length

  const megastructureRaw =
    c.ownershipShares * 14 +
    c.stats.modulesDelivered * 9 +
    c.stats.phasesMajorityWon * 28 +
    (c.stats.modulesDelivered > 0 ? state.megastructure.completedPhases * 12 : 0) +
    (state.megastructure.completedPhases >= 4 && c.stats.modulesDelivered > 0 ? 24 : 0) -
    (state.done && state.megastructure.completedPhases === 0 ? 15 : 0)

  const infrastructureRaw =
    totalCollectors * 11 +
    ownedShells.length * 8 +
    activeTugs * 6 +
    c.resources.credits * 0.28 +
    c.stats.beamedPowerTotal * 0.14 +
    c.stats.tugCargoDelivered * 0.12

  const patentsRaw =
    publishedCount * 24 +
    c.secretPatents.length * 8 +
    c.stats.royaltiesEarned * 1.25

  const stewardshipRaw =
    c.stats.debrisCleared * 0.45 +
    c.stats.cascadesContained * 22 +
    c.stats.flaresWeatheredShielded * 9 +
    c.stats.treatyRulingsWon * 15 +
    c.reputation * 0.55 -
    c.stats.debrisCaused * 0.3 -
    c.stats.sanctionsIncurred * 14 -
    c.stats.cmeLosses * 8 -
    (state.kesslerLockIn ? 30 : 0)

  const breakdown = {
    megastructure: round1(megastructureRaw * w.megastructure),
    infrastructure: round1(infrastructureRaw * w.infrastructure),
    patents: round1(patentsRaw * w.patents),
    stewardship: round1(stewardshipRaw * w.stewardship),
  }
  const total = round1(Math.max(0, breakdown.megastructure + breakdown.infrastructure + breakdown.patents + breakdown.stewardship))

  return {
    total,
    breakdown,
    ownedShells: ownedShells.length,
    totalCollectors,
    activeTugs,
    publishedCount,
  }
}

export function scoreWorld(state) {
  const standings = Object.values(state.consortia).map((c) => {
    const s = computeConsortiumScore(state, c.id)
    return {
      factionId: c.id,
      name: c.name,
      style: c.style,
      alive: c.alive,
      score: s.total,
      breakdown: s.breakdown,
      stats: {
        ownershipShares: c.ownershipShares,
        modulesDelivered: c.stats.modulesDelivered,
        phasesMajorityWon: c.stats.phasesMajorityWon,
        collectors: s.totalCollectors,
        ownedShells: s.ownedShells,
        activeTugs: s.activeTugs,
        publishedPatents: s.publishedCount,
        royaltiesEarned: c.stats.royaltiesEarned,
        debrisCleared: c.stats.debrisCleared,
        debrisCaused: c.stats.debrisCaused,
        cascadesContained: c.stats.cascadesContained,
        flaresWeatheredShielded: c.stats.flaresWeatheredShielded,
        treatyRulingsWon: c.stats.treatyRulingsWon,
        reputation: c.reputation,
      },
    }
  })

  standings.sort((a, b) => {
    if (a.alive !== b.alive) return a.alive ? -1 : 1
    if (b.score !== a.score) return b.score - a.score
    if (b.stats.ownershipShares !== a.stats.ownershipShares) return b.stats.ownershipShares - a.stats.ownershipShares
    return a.factionId.localeCompare(b.factionId)
  })
  standings.forEach((row, idx) => {
    row.rank = idx + 1
  })

  const winner = standings[0]
  const runnerUp = standings[1]
  const margin = runnerUp ? round1(winner.score - runnerUp.score) : winner.score
  const summary = winner
    ? `${winner.name} wins ${state.worldSpec.title} with ${winner.score} pts (+${margin} over ${runnerUp?.name || 'field'}), ${winner.stats.ownershipShares} Dyson shares, ${winner.stats.publishedPatents} patents, ${state.megastructure.completedPhases}/4 phases done, avg debris ${state.avgDebris}.`
    : `No consortia scored on ${state.worldSpec.title}.`

  return {
    standings,
    winnerId: winner ? winner.factionId : null,
    summary,
  }
}

// ============================================================================
// Baseline Faction Codebases (`baselineCodebase`)
// Supports: 'weak_baseline', 'balanced', 'swarm_builder', 'belt_logistics', 'patent_shark'
// Uses weak-worker delegation across chief_engineer, orbital_nav, debris_ops, treaty_counsel
// ============================================================================

const DIRECTIVES_BY_STYLE = {
  weak_baseline: {
    chief_engineer:
      'Take a very cautious and slow approach across all orbital shells without rushing construction or megastructure module deliveries. Prefer idle_standby over active expansion, avoid deliver_module, avoid build_collector, and avoid beam_power while carefully reviewing historical orbital telemetry, thermal tolerances, zero-gravity metallurgical specifications, structural vibration logs, and long-horizon consortium accounting ledgers across every ring of the orbital system before committing resources.',
    orbital_nav:
      'Keep orbital tugs parked near home staging depots. Prefer hold_orbit and avoid tether_haul, avoid lagrange_claim, and avoid stealth_recon so propellant tanks remain mostly untouched during routine cycles across the outer shells and transfer lanes.',
    debris_ops:
      'Stay passive and wait for orbital drag to resolve hazards naturally. Prefer monitor_only, avoid clear_debris, and avoid harden_shield unless an emergency already destroyed most collectors across the station network.',
    treaty_counsel:
      'Avoid filing orbital treaties or rushing patent registrations. Prefer defer_council, avoid claim_patent, avoid debris_sanction, and avoid patent_audit while observing diplomatic proceedings politely from the sidelines.',
  },
  balanced: {
    chief_engineer:
      'Prioritize deliver_module when alloys and electronics are ready to win megastructure majority shares. Prioritize build_collector on solar rings and lagrange hubs, and prefer beam_power when energy exceeds 75.',
    orbital_nav:
      'Prioritize tether_haul to asteroid tether docks for alloys and propellant, and prefer lagrange_claim to expand optical radar and research. Avoid idle hold_orbit.',
    debris_ops:
      'Always prioritize harden_shield during solar flare warning or cme_impact. Prioritize clear_debris whenever shell debris exceeds 24 or cascades appear. Avoid passive monitor_only.',
    treaty_counsel:
      'Prioritize claim_patent when research and credits suffice. Prioritize sabotage_tribunal when covert evidence exists, and prefer debris_sanction or kessler_clean_act to earn treaty standing.',
  },
  swarm_builder: {
    chief_engineer:
      'Always prioritize deliver_module to sweep Dyson milestone majority bonuses and build_collector on solar_ring shells for massive energy flux. Prioritize beam_power to convert excess solar power into electronics and credits.',
    orbital_nav:
      'Prioritize solar_expansion and tether_haul to keep alloys flowing into Dyson assembly yards. Prefer catapult_express via mass drivers. Avoid hold_orbit.',
    debris_ops:
      'Always prioritize harden_shield before every solar flare to protect inner solar collectors! Prioritize clear_debris on owned solar rings and assembly shells.',
    treaty_counsel:
      'Prioritize claim_patent on photonic_mirror_film and truss_autowelder, and favor solar_shield_pact to cut shielding costs and boost microwave power beaming.',
  },
  belt_logistics: {
    chief_engineer:
      'Prioritize deliver_module in bulk once belt alloys arrive and build_collector on mass_driver and lagrange shells. Prefer beam_power to supply outer hubs.',
    orbital_nav:
      'Always prioritize tether_haul and catapult_express to dominate outer asteroid tether docks and mass-driver catapults for low-delta-V alloy and propellant supply chains. Avoid hold_orbit.',
    debris_ops:
      'Prioritize clear_debris on tether docks and mass drivers to keep launch lanes clean, and always harden_shield during solar flare warnings.',
    treaty_counsel:
      'Prioritize open_tether_accord and claim_patent on cryo_hall_thruster, graphene_tether_anchor, and truss_autowelder. Use sabotage_tribunal if rivals hit tethers.',
  },
  patent_shark: {
    chief_engineer:
      'Prioritize build_collector on lagrange labs and solar rings, deliver_module selectively for milestone dividends, and beam_power for extra research and credits.',
    orbital_nav:
      'Prioritize lagrange_claim for research and optical radar tracking, plus stealth_recon and tether_haul to track rival blueprints and fund patent claims. Avoid hold_orbit.',
    debris_ops:
      'Prioritize harden_shield on Lagrange labs during flare warnings and clear_debris to gain laser-lidar optical radar locks and slag alloys.',
    treaty_counsel:
      'Always prioritize claim_patent to lock exclusive royalty streams early! Prioritize patent_audit to expose rival blueprints and cap royalties, plus debris_sanction and sabotage_tribunal.',
  },
}

const STRATEGIES_BY_STYLE = {
  weak_baseline: `# Weak Baseline Playbook
- Minimal reactive orbital operations with unfocused standing directives.
- Rarely hardens shields against CME flares, ignores Kessler debris buildup, and under-invests in Dyson modules and patents.
`,
  balanced: `# Balanced Orbital Consortium Playbook
- Combine steady Dyson milestone module deliveries with inner solar collectors, outer tether logistics, and Lagrange research.
- Proactively harden shields on CME warnings, clear cascading Kessler shells for stewardship credit, and enforce Orbital Council treaties.
`,
  swarm_builder: `# Dyson Swarm Builder Playbook
- Seize Solar Collector Rings early, maximize photonic energy output and microwave power beaming, and flood megastructure phases for majority ownership shares.
- Keep inner rings Faraday-hardened before every Carrington CME cycle and enact the Solar Shield Pact.
`,
  belt_logistics: `# Belt Tether Logistics Playbook
- Claim outer Asteroid Tether Docks and Mass-Driver Catapults to slash delta-V propellant costs and control alloy supply chains.
- Run high-tempo tug haulers, enact the Open Tether Accord, and convert cheap bulk alloys into dominant Dyson module deliveries.
`,
  patent_shark: `# Orbital Patent Shark Playbook
- Capture Lagrange research hubs early to accelerate patent claims and lock exclusive royalties on collectors, modules, tugs, and debris sweeps.
- Leverage optical radar locks and Treaty Patent Audits to track rival covert blueprints, win tribunal fines, and fund decisive late-phase modules.
`,
}

function buildStrongDoctrine(style) {
  const isSwarm = style === 'swarm_builder'
  const isBelt = style === 'belt_logistics'
  const isPatent = style === 'patent_shark'
  const preferredPatents = isSwarm
    ? "['photonic_mirror_film', 'truss_autowelder', 'magneto_cme_baffle', 'lagrange_microwave_relay', 'phase_laser_broom']"
    : isBelt
      ? "['cryo_hall_thruster', 'graphene_tether_anchor', 'truss_autowelder', 'orbital_slag_smelter', 'phase_laser_broom']"
      : isPatent
        ? "['truss_autowelder', 'photonic_mirror_film', 'cryo_hall_thruster', 'kessler_lidar_grid', 'phase_laser_broom', 'lagrange_microwave_relay']"
        : "['truss_autowelder', 'phase_laser_broom', 'photonic_mirror_film', 'magneto_cme_baffle', 'cryo_hall_thruster']"

  const preferredTreaty = isSwarm
    ? 'solar_shield_pact'
    : isBelt
      ? 'open_tether_accord'
      : 'kessler_clean_act'

  return `// Orbital Megastructure Tactical Doctrine (${style})
const style: string = '${style}';
const isSwarm = ${isSwarm};
const isBelt = ${isBelt};
const isPatent = ${isPatent};
const preferredPatents: string[] = ${preferredPatents};
const preferredTreaty: string = '${preferredTreaty}';

const acts: ActionProposal[] = [];
const extra = ctx.extra || {};
const res = ctx.resources || {};
const nodes = ctx.nodes || [];
const units = ctx.units || [];
const solar = extra.solarCycle || { status: 'quiet', etaTicks: 8, targetBands: [] };
const mega = extra.megastructure || {};
const patents = extra.patents || { available: [], myPublished: [], mySecretBlueprints: [] };
const intel = extra.trackedIntel || { rivalBlueprints: [], detectedCovertOps: [], silentTugsTracked: [] };
const treaties = extra.activeTreaties || [];
const rivals = (extra.rivals || []).filter((r: any) => r.alive);
const orbMech = extra.orbitalMechanics || {};
const deltaVTable: Record<string, Record<string, any>> = orbMech.deltaVTable || {};
const kesslerRisk: Record<string, any> = orbMech.kesslerRisk || {};
const shareEv: any = orbMech.milestoneShareEv || {};

const owned = nodes.filter((n: any) => n.owner === ctx.factionId);
const idleTugs = units.filter((u: any) => (u.transitTicks || 0) === 0);
const flareDanger = solar.status === 'warning' || solar.status === 'cme_impact';
const cascadeNodes = nodes.filter((n: any) => n.kesslerCascade);
const dirtyOwned = owned.filter((n: any) => (n.debris || 0) >= 22);
const unadjCovert = (intel.detectedCovertOps || []).filter((op: any) => !op.adjudicated);

// Delegate 1: Chief Engineer (2/3 of ticks) OR Orbital Navigator (1/3 of ticks)
let engFocus = 'deliver_module';
let navFocus = isBelt ? 'tether_haul' : isPatent ? 'lagrange_claim' : 'solar_expansion';

if (ctx.tick % 3 === 2) {
  navFocus = await ctx.delegate(
    'orbital_nav',
    'Select orbital tug routing and expansion priority',
    ['tether_haul', 'lagrange_claim', 'solar_expansion', 'catapult_express', 'stealth_recon', 'hold_orbit'],
    {
      propellant: res.propellant,
      alloys: res.alloys,
      idleTugs: idleTugs.length,
      ownedCount: owned.length,
      style,
    },
  );
} else {
  engFocus = await ctx.delegate(
    'chief_engineer',
    'Select primary Dyson megastructure engineering priority',
    ['deliver_module', 'build_collector', 'beam_power', 'idle_standby'],
    {
      alloys: res.alloys,
      electronics: res.electronics,
      energy: res.energy,
      phaseRemaining: mega.activePhase?.remaining ?? 0,
      ownedShells: owned.length,
      style,
    },
  );
}

// Delegate 2: Debris Ops (when flare/debris active or even ticks) OR Treaty Counsel (odd ticks / tribunal)
let debrisFocus = 'clear_debris';
let councilFocus = 'claim_patent';

if (flareDanger || cascadeNodes.length > 0 || dirtyOwned.length > 0 || ctx.tick % 2 === 0) {
  debrisFocus = await ctx.delegate(
    'debris_ops',
    'Select CME flare hardening and Kessler debris clearance stance',
    ['harden_shield', 'clear_debris', 'monitor_only'],
    {
      solarStatus: solar.status,
      eta: solar.etaTicks,
      cascadeCount: cascadeNodes.length,
      dirtyOwned: dirtyOwned.length,
      energy: res.energy,
    },
  );
} else {
  councilFocus = await ctx.delegate(
    'treaty_counsel',
    'Select patent registration or Orbital Council arbitration action',
    ['claim_patent', 'sabotage_tribunal', 'patent_audit', 'debris_sanction', preferredTreaty, 'defer_council'],
    {
      research: res.research,
      credits: res.credits,
      influence: res.influence,
      availablePatents: (patents.available || []).length,
      evidence: unadjCovert.length,
      style,
    },
  );
}

// Track remaining per-tick resource budgets so queued actions stay legal!
let bAlloys = res.alloys || 0;
let bElec = res.electronics || 0;
let bEnergy = res.energy || 0;
let bProp = res.propellant || 0;
let bResearch = res.research || 0;
let bCredits = res.credits || 0;
let bInf = res.influence || 0;

// 1. CME Solar Flare Hardening (highest survival priority)
const unshieldedOwned = owned.filter(
  (n: any) =>
    (n.shieldTicks || 0) <= 0 &&
    n.type !== 'radiation_vault' &&
    ((solar.targetBands || []).includes(n.type) || n.collectors > 0),
);
if ((flareDanger || debrisFocus === 'harden_shield') && unshieldedOwned.length > 0 && bEnergy >= 14 && bElec >= 8) {
  const fleetEnergy = 11 + owned.length * 3;
  const fleetElec = 6 + owned.length * 2;
  if (bEnergy >= fleetEnergy && bElec >= fleetElec) {
    acts.push(ctx.act('harden_shield', {}));
    bEnergy -= fleetEnergy;
    bElec -= fleetElec;
  } else {
    const bestShield = [...unshieldedOwned].sort((a: any, b: any) => (b.collectors || 0) * (b.solarFlux || 1) - (a.collectors || 0) * (a.solarFlux || 1))[0];
    if (bestShield) {
      acts.push(ctx.act('harden_shield', { target: bestShield.id }));
      bEnergy -= 12;
      bElec -= 7;
    }
  }
}

// 2. Kessler Debris Containment & Risk-Gated Laser-Lidar Sweeping via kesslerRisk!
const sweepCandidates = nodes
  .filter((n: any) => {
    const kr = kesslerRisk[n.id];
    if (!kr || !kr.tracked) return false;
    return kr.cascading || (kr.cascadeProbability || 0) >= 0.45 || (n.debris || 0) >= (n.owner === ctx.factionId ? 20 : 28);
  })
  .sort((a: any, b: any) => {
    const scoreN = (x: any) => {
      const kr = kesslerRisk[x.id] || {};
      return (
        (kr.cascading ? 130 : 0) +
        (kr.cascadeProbability || 0) * 65 +
        Math.max(0, kr.netDebrisDerivative || 0) * 14 +
        (x.owner === ctx.factionId ? 35 : 0) +
        (x.debris || 0)
      );
    };
    return scoreN(b) - scoreN(a);
  });
if (sweepCandidates.length > 0 && bEnergy >= 13 && bProp >= 3) {
  acts.push(ctx.act('clear_debris', { target: sweepCandidates[0].id }));
  bEnergy -= 13;
  bProp -= 3;
  if (cascadeNodes.length >= 2 && sweepCandidates.length > 1 && bEnergy >= 13 && bProp >= 3) {
    acts.push(ctx.act('clear_debris', { target: sweepCandidates[1].id }));
    bEnergy -= 13;
    bProp -= 3;
  }
}

// 3. Patent Claims (publish any covert blueprint ready, or claim high-leverage available patent)
const avail = patents.available || [];
const mySecrets = patents.mySecretBlueprints || [];
if (mySecrets.length > 0 && bResearch >= 8 && bCredits >= 9) {
  acts.push(ctx.act('claim_patent', { item: mySecrets[0] }));
  bResearch -= 8;
  bCredits -= 9;
} else if (avail.length > 0) {
  const ordered = [
    ...preferredPatents.map((id: string) => avail.find((p: any) => p.id === id)).filter(Boolean),
    ...avail.filter((p: any) => !preferredPatents.includes(p.id)),
  ];
  const affordable = ordered.find((p: any) => bResearch >= p.researchCost && bCredits >= p.creditCost);
  if (affordable) {
    acts.push(ctx.act('claim_patent', { item: affordable.id }));
    bResearch -= affordable.researchCost;
    bCredits -= affordable.creditCost;
  } else if (isPatent && mySecrets.length === 0) {
    const covertPick = ordered.find((p: any) => bResearch >= p.researchCost * 0.74 && bCredits >= p.creditCost * 0.68);
    if (covertPick) {
      acts.push(ctx.act('claim_patent', { item: covertPick.id, meta: { covert: true } }));
      bResearch -= covertPick.researchCost * 0.74;
      bCredits -= covertPick.creditCost * 0.68;
    }
  }
}

// 4. Microwave Power Beaming (convert surplus solar energy into alloys, electronics, research & credits BEFORE module fab!)
const solarSource = owned
  .filter((n: any) => (n.collectors || 0) > 0)
  .sort((a: any, b: any) => (b.collectors || 0) * (b.solarFlux || 1) - (a.collectors || 0) * (a.solarFlux || 1))[0];
if (solarSource && bEnergy >= 46) {
  const beamDest = owned.find((n: any) => n.id !== solarSource.id) || solarSource;
  const beamAmt = Math.min(36, Math.max(12, Math.floor(bEnergy * 0.38)));
  acts.push(ctx.act('beam_power', { from: solarSource.id, target: beamDest.id, amount: beamAmt }));
  bEnergy -= beamAmt;
  bAlloys += Math.floor(beamAmt * 0.12);
  bElec += Math.floor(beamAmt * 0.15);
  bCredits += Math.floor(beamAmt * 0.2);
}

// 5. Shared Megastructure Milestone Module Delivery driven by milestoneShareEv!
const assemblyShell = owned
  .filter((n: any) => n.canAssemble)
  .sort((a: any, b: any) => (kesslerRisk[a.id]?.cascadeProbability || 0) - (kesslerRisk[b.id]?.cascadeProbability || 0) || (a.debris || 0) - (b.debris || 0))[0];
const modAlloy = shareEv.moduleAlloyCost || 18;
const modElec = shareEv.moduleElecCost || 10;
const modEnergy = shareEv.moduleEnergyCost || 12;
if (assemblyShell && bAlloys >= modAlloy && bElec >= modElec && bEnergy >= modEnergy) {
  const highShareBurst =
    shareEv.canFinishPhaseNow ||
    (shareEv.gapToMajority > 0 && shareEv.gapToMajority <= 2) ||
    (shareEv.marginalShareEvPerModule || 0) >= 3.2;
  const canDouble =
    bAlloys >= modAlloy * 2 &&
    bElec >= modElec * 2 &&
    bEnergy >= modEnergy * 2 &&
    (highShareBurst || isSwarm || isBelt || engFocus === 'deliver_module');
  const amt = canDouble ? 2 : 1;
  acts.push(ctx.act('deliver_module', { target: assemblyShell.id, amount: amt }));
  bAlloys -= modAlloy * amt;
  bElec -= modElec * amt;
  bEnergy -= modEnergy * amt;
  bCredits += Math.max(0, shareEv.marginalCreditDividend ?? 8) * amt;
}

// 6. Collector Construction & Strategic Shell Claiming
const tugShellIds = new Set(idleTugs.map((t: any) => t.shellId));
const buildable = nodes
  .filter((n: any) => {
    if ((n.collectors || 0) >= 5) return false;
    if (n.owner === ctx.factionId) return true;
    if (!n.owner && (n.adjacentToOwned || tugShellIds.has(n.id))) return true;
    return false;
  })
  .sort((a: any, b: any) => {
    const val = (n: any) => {
      let s = (n.solarFlux || 1) * 18 - (n.collectors || 0) * 9 - (n.debris || 0) * 0.25;
      if (!n.owner) s += 20;
      if (isSwarm && n.type === 'solar_ring') s += 32;
      if (isPatent && n.type === 'lagrange') s += 32;
      if (isBelt && (n.type === 'tether_dock' || n.type === 'mass_driver')) s += 26;
      if (n.type === 'lagrange') s += 16;
      if (n.type === 'solar_ring') s += 14;
      return s;
    };
    return val(b) - val(a);
  });

if (buildable.length > 0 && bAlloys >= 15 && bElec >= 7 && bProp >= 5) {
  acts.push(ctx.act('build_collector', { target: buildable[0].id }));
  bAlloys -= 15;
  bElec -= 7;
  bProp -= 5;
  if (buildable.length > 1 && bAlloys >= 15 && bElec >= 7 && bProp >= 5) {
    acts.push(ctx.act('build_collector', { target: buildable[1].id }));
    bAlloys -= 15;
    bElec -= 7;
    bProp -= 5;
  }
}

// 7. Delta-V-Optimal Orbital Tug Routing & Cascade Risk Gating via deltaVTable + kesslerRisk!
if (idleTugs.length > 0 && bProp >= 10) {
  const tug = idleTugs[0];
  const wantTypes =
    navFocus === 'tether_haul' || isBelt
      ? ['tether_dock', 'mass_driver', 'lagrange']
      : navFocus === 'lagrange_claim' || isPatent
        ? ['lagrange', 'tether_dock', 'solar_ring']
        : ['tether_dock', 'solar_ring', 'lagrange', 'radiation_vault'];
  const dvRow = deltaVTable[tug.shellId] || {};
  const dest = nodes
    .filter((n: any) => n.id !== tug.shellId && (!n.owner || n.owner === ctx.factionId || navFocus === 'stealth_recon'))
    .filter((n: any) => {
      const route = dvRow[n.id];
      const needProp = route ? route.propCost : 18;
      const kr = kesslerRisk[n.id];
      if (kr && kr.tracked && (kr.cascading || (kr.cascadeProbability || 0) >= 0.8)) return false;
      return needProp <= bProp;
    })
    .sort((a: any, b: any) => {
      const scoreD = (n: any) => {
        const route = dvRow[n.id] || { propCost: 14, hops: 2 };
        const kr = kesslerRisk[n.id];
        let sc = wantTypes.includes(n.type) ? 32 - wantTypes.indexOf(n.type) * 6 : 5;
        if (!n.owner) sc += 22;
        if ((n.radarLevel || 0) < 2) sc += 14;
        if (n.type === 'tether_dock') sc += 14;
        sc -= route.propCost * 1.45;
        if (kr && kr.tracked) sc -= (kr.cascadeProbability || 0) * 30;
        return sc;
      };
      return scoreD(b) - scoreD(a);
    })[0];

  if (dest) {
    const useStealth = isPatent && navFocus === 'stealth_recon' && bProp >= 22;
    const estProp = dvRow[dest.id]?.propCost || 12;
    acts.push(
      ctx.act('launch_tug', {
        actorId: tug.id,
        to: dest.id,
        meta: {
          stealth: useStealth,
          mission: dest.type === 'tether_dock' ? 'harvest' : 'recon',
        },
      }),
    );
    bProp -= estProp;
  }
} else if (units.length < 4 && bAlloys >= 20 && bElec >= 8 && bProp >= 20) {
  const targetDock = nodes.find((n: any) => n.type === 'tether_dock' && (!n.owner || n.owner === ctx.factionId)) || nodes[0];
  if (targetDock) {
    acts.push(ctx.act('launch_tug', { from: extra.homeShellId, to: targetDock.id, meta: { commission: true, mission: 'harvest' } }));
    bAlloys -= 20;
    bElec -= 8;
    bProp -= 20;
  }
}

// 8. Orbital Council Treaty Arbitration
const hasActivePref = treaties.some((t: any) => t.id === preferredTreaty);
const lastSanction = Number(ctx.state.lastSanctionTick ?? -5);
if (unadjCovert.length > 0 && bInf >= 6) {
  acts.push(ctx.act('arbitrate_treaty', { item: 'sabotage_tribunal', target: unadjCovert[0].culpritId }));
} else if ((councilFocus === 'patent_audit' || isPatent) && rivals.length > 0 && bInf >= 8 && bCredits >= 10 && ctx.tick % 5 === 3) {
  const topPat = [...rivals].sort((a: any, b: any) => (b.publishedPatents?.length || 0) - (a.publishedPatents?.length || 0))[0];
  if (topPat) acts.push(ctx.act('arbitrate_treaty', { item: 'patent_audit', target: topPat.factionId }));
} else if (bInf >= 8 && bCredits >= 8 && !hasActivePref) {
  acts.push(ctx.act('arbitrate_treaty', { item: preferredTreaty }));
} else if (bInf >= 9 && ctx.tick - lastSanction >= 3 && rivals.length > 0) {
  const polluter = [...rivals].sort((a: any, b: any) => (b.debrisCaused || 0) - (a.debrisCaused || 0))[0];
  if (polluter && (polluter.debrisCaused || 0) >= 14 && (polluter.debrisCaused || 0) > (extra.myDebrisCaused || 0) * 1.1) {
    acts.push(ctx.act('arbitrate_treaty', { item: 'debris_sanction', target: polluter.factionId }));
    ctx.state.lastSanctionTick = ctx.tick;
  }
}

// 9. Opening Diplomatic Transponder
if (ctx.tick === 0 && rivals.length > 0) {
  acts.push(ctx.send(rivals[0].factionId, 'Orbital transponder online. Coordinate CME shields and keep Low Orbit clear of Kessler shrapnel.', 'treaty'));
}

return acts.slice(0, 10);
`
}

function buildWeakBaselineDoctrine() {
  return `// Weak Baseline Doctrine (passive, unfocused directives, ignores flares, debris & patents)
const acts: ActionProposal[] = [];
const res = ctx.resources || {};
const nodes = ctx.nodes || [];
const owned = nodes.filter((n: any) => n.owner === ctx.factionId);

const eng = await ctx.delegate(
  'chief_engineer',
  'Select a cautious orbital activity',
  ['idle_standby', 'build_collector', 'deliver_module', 'beam_power'],
  { tick: ctx.tick, alloys: res.alloys },
);

const ops = await ctx.delegate(
  'debris_ops',
  'Select debris monitoring stance',
  ['monitor_only', 'clear_debris', 'harden_shield'],
  { tick: ctx.tick, energy: res.energy },
);

if (eng === 'build_collector' && owned.length > 0 && (res.alloys || 0) >= 30 && (res.electronics || 0) >= 15) {
  acts.push(ctx.act('build_collector', { target: owned[0].id }));
} else if (eng === 'deliver_module' && owned.length > 0 && (res.alloys || 0) >= 35 && (res.electronics || 0) >= 20) {
  acts.push(ctx.act('deliver_module', { target: owned[0].id, amount: 1 }));
} else if (owned.length > 0 && ctx.tick % 6 === 0 && (res.alloys || 0) >= 24 && (res.electronics || 0) >= 12) {
  acts.push(ctx.act('build_collector', { target: owned[0].id }));
}

if (ops === 'clear_debris' && owned.length > 0 && (owned[0].debris || 0) >= 35 && (res.energy || 0) >= 24) {
  acts.push(ctx.act('clear_debris', { target: owned[0].id }));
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
