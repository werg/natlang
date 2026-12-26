// Engine Family #15: Bio-Lab Crisis
// Global Pandemic & Bio-Containment Multi-Agency Response vs Mutating Pathogen Swarms.
import { hashString, makeRng } from '../core/contract.mjs'

export const FAMILY_ID = 'bio-lab-crisis'

export const FAMILY_META = {
  id: FAMILY_ID,
  title: 'Bio-Lab Crisis',
  genre: 'Asymmetric Pandemic Bio-Containment & Mutating Pathogen Swarms',
  description:
    'Global pandemic response simulation pitting 2-3 competing health & bio-defense agencies against an autonomous mutating pathogen swarm across 16-24 interconnected air, sea, and rail hubs with exact compartmental SIR/latent dynamics, hospital capacity overflow, public panic/compliance feedback, cold-chain vaccine logistics, and strict fog-of-war.',
  mechanics: [
    'Exact Compartmental SIR + Asymptomatic Latent Epidemic Dynamics',
    'Tri-Modal Air, Sea & Rail Corridor Transmission & Quarantine Chokepoints',
    'Hospital Capacity Overflow, Supply Shortages & Public Panic/Compliance Loops',
    'Asymmetric Co-op Collapse Survival vs Competitive Patents, Lives Saved, Trust & Medals',
    'Autonomous Mutating Pathogen Swarm (Airborne, Waterborne, Asymptomatic Stealth, Drug Resistance)',
    'Strict Asymmetric Fog-of-War & Weak-Worker Tactical Delegation',
  ],
  roles: ['epidemiologist', 'field_medic', 'logistics_chief', 'strain_architect'],
}

// ---------------------------------------------------------------------------
// Hub Profiles & Domain Constants
// ---------------------------------------------------------------------------
const HUB_PROFILES = {
  airport: {
    label: 'Intl Airport',
    basePop: 680,
    density: 1.2,
    hospitalRatio: 0.105,
    coldChainBase: 88,
    supplyBase: 38,
    transitWeight: 1.5,
  },
  seaport: {
    label: 'Maritime Seaport',
    basePop: 580,
    density: 1.04,
    hospitalRatio: 0.098,
    coldChainBase: 76,
    supplyBase: 36,
    transitWeight: 1.32,
  },
  bio_lab: {
    label: 'BSL-4 Bio-Lab',
    basePop: 340,
    density: 0.84,
    hospitalRatio: 0.16,
    coldChainBase: 95,
    supplyBase: 50,
    transitWeight: 0.82,
  },
  dense_metro: {
    label: 'Dense Metropolis',
    basePop: 1620,
    density: 1.44,
    hospitalRatio: 0.092,
    coldChainBase: 80,
    supplyBase: 42,
    transitWeight: 1.2,
  },
  rural_clinic: {
    label: 'Rural Clinic',
    basePop: 380,
    density: 0.74,
    hospitalRatio: 0.082,
    coldChainBase: 58,
    supplyBase: 24,
    transitWeight: 0.74,
  },
  border_checkpoint: {
    label: 'Border Checkpoint',
    basePop: 420,
    density: 0.92,
    hospitalRatio: 0.09,
    coldChainBase: 70,
    supplyBase: 30,
    transitWeight: 1.42,
  },
}

const VALID_VECTORS = ['airborne', 'waterborne', 'asymptomatic_stealth', 'drug_resistance']

const CITY_NAMES = [
  'Pacifica',
  'Kowloon',
  'Valparaiso',
  'Rotterdam',
  'Geneva',
  'Nairobi',
  'Reykjavik',
  'Osaka',
  'Manaus',
  'Alexandria',
  'Anchorage',
  'Singapore',
  'Zurich',
  'Mumbai',
  'Halifax',
  'Dakar',
  'Tbilisi',
  'Lagos',
  'Baku',
  'Veracruz',
  'Darwin',
  'Sapporo',
  'Trieste',
  'Nuuk',
]

// ---------------------------------------------------------------------------
// 12 Distinct Asymmetric Outbreak & Bio-Containment Worlds (10 train, 1 sanity, 1 holdout)
// ---------------------------------------------------------------------------
export const WORLDS = [
  {
    id: 'bio-01-pacific-skybridge',
    title: 'Pacific Skybridge Outbreak',
    split: 'train',
    story:
      'An airborne respiratory strain emerges near trans-Pacific airport relays. Global Health Corps and Apex Bio-Pharma must prevent global collapse while racing for sequencing patents, containment medals, and lives saved.',
    objective:
      'Agencies: Detect latent airport clusters, contain air corridors, synthesize and airlift vaccines before Global Collapse. Strain Zero: Evolve airborne stealth and overwhelm metropolitan hospitals.',
    maxTicks: 22,
    hubCount: 18,
    topology: 'global_air_hubs',
    regions: ['EastRim', 'WestRim', 'MidPacific'],
    initialVectors: { airborne: 2, waterborne: 0, asymptomatic_stealth: 1, drug_resistance: 0 },
    initialVirulence: 2,
    basePanic: 14,
    coldChainMod: 0,
    hospitalMod: 1.0,
    collapseThreshold: 96,
    initialSeeds: 3,
    factions: [
      {
        id: 'global_health',
        name: 'Global Health Corps',
        side: 'agency',
        agencyRole: 'global_health',
        personality: 'Multilateral outbreak surveillance and public trust coalition balancing rapid testing with open science.',
        style: 'balanced',
      },
      {
        id: 'bio_pharma',
        name: 'Apex Bio-Pharma',
        side: 'agency',
        agencyRole: 'bio_pharma',
        personality: 'High-speed BSL-4 genomics and mRNA synthesis consortium competing for patent credit and dose output.',
        style: 'vaccine_sprint',
      },
      {
        id: 'strain_zero',
        name: 'Strain Zero (Aether-9)',
        side: 'pathogen',
        agencyRole: 'pathogen_swarm',
        personality: 'Adaptive airborne respiratory swarm exploiting unmonitored international skybridges.',
        style: 'balanced',
      },
    ],
  },
  {
    id: 'bio-02-monsoon-delta-fever',
    title: 'Monsoon Delta Waterborne Crisis',
    split: 'train',
    story:
      'Flooded seaports and fragile rural clinics across a monsoon delta face a fast-mutating waterborne hemorrhagic pathogen while cold-chain infrastructure buckles under rising panic.',
    objective:
      'Agencies: Stabilize cold chains, quarantine infected seaports, calm panicked delta towns, and airlift doses. Strain Zero: Saturate sea corridors and exploit rural clinic blind spots.',
    maxTicks: 22,
    hubCount: 18,
    topology: 'monsoon_delta',
    regions: ['UpperDelta', 'Estuary', 'OuterIsles'],
    initialVectors: { airborne: 0, waterborne: 2, asymptomatic_stealth: 1, drug_resistance: 0 },
    initialVirulence: 2,
    basePanic: 20,
    coldChainMod: -10,
    hospitalMod: 0.92,
    collapseThreshold: 94,
    initialSeeds: 3,
    factions: [
      {
        id: 'civic_relief',
        name: 'Civic Relief Command',
        side: 'agency',
        agencyRole: 'civic_relief',
        personality: 'Emergency logistics and quarantine command specializing in cold-chain airlifts and rapid containment.',
        style: 'rapid_containment',
      },
      {
        id: 'global_health',
        name: 'Global Health Corps',
        side: 'agency',
        agencyRole: 'global_health',
        personality: 'Epidemiological surveillance network monitoring rural delta clinics and calming civic panic.',
        style: 'balanced',
      },
      {
        id: 'bio_pharma',
        name: 'Apex Bio-Pharma',
        side: 'agency',
        agencyRole: 'bio_pharma',
        personality: 'Commercial bio-lab network rushing waterborne vaccine synthesis for high-density ports.',
        style: 'vaccine_sprint',
      },
      {
        id: 'strain_zero',
        name: 'Strain Zero (Hydra-V)',
        side: 'pathogen',
        agencyRole: 'pathogen_swarm',
        personality: 'Waterborne delta swarm spreading through maritime freight corridors and unmonitored clinics.',
        style: 'balanced',
      },
    ],
  },
  {
    id: 'bio-03-silent-meridian',
    title: 'Silent Meridian Asymptomatic Drift',
    split: 'train',
    story:
      'An unusually quiet pathogen with a long asymptomatic incubation phase is silently seeding dual-hemisphere transit hubs. Agencies flying blind risk sudden synchronized hospital collapse.',
    objective:
      'Agencies: Deploy wide PCR surveillance to uncover hidden latent clusters, sequence rapidly, and vaccinate before silent spread erupts. Strain Zero: Mask symptoms and colonize both hemispheres.',
    maxTicks: 24,
    hubCount: 20,
    topology: 'dual_hemisphere',
    regions: ['NorthMeridian', 'SouthMeridian', 'EquatorialLink', 'BorealRim'],
    initialVectors: { airborne: 1, waterborne: 1, asymptomatic_stealth: 3, drug_resistance: 0 },
    initialVirulence: 1,
    basePanic: 10,
    coldChainMod: 2,
    hospitalMod: 1.0,
    collapseThreshold: 95,
    initialSeeds: 3,
    factions: [
      {
        id: 'bio_pharma',
        name: 'Apex Bio-Pharma',
        side: 'agency',
        agencyRole: 'bio_pharma',
        personality: 'Genomics-first vaccine developer hunting latent mutations to lock down first-mover patents.',
        style: 'vaccine_sprint',
      },
      {
        id: 'global_health',
        name: 'Global Health Corps',
        side: 'agency',
        agencyRole: 'global_health',
        personality: 'Surveillance-heavy international body deploying wastewater and border PCR nets.',
        style: 'rapid_containment',
      },
      {
        id: 'strain_zero',
        name: 'Strain Zero (Umbra-S)',
        side: 'pathogen',
        agencyRole: 'pathogen_swarm',
        personality: 'Hyper-stealth asymptomatic pathogen concealing its true footprint until late virulence spikes.',
        style: 'stealth_strain',
      },
    ],
  },
  {
    id: 'bio-04-strain-zero-awakening',
    title: 'Strain Zero: Continental Rail Breakout',
    split: 'train',
    story:
      'Operating from unguarded continental border checkpoints, Strain Zero must out-evolve two competing bio-defense agencies across an 18-hub rail and air grid before vaccines seal off the continent.',
    objective:
      'Strain Zero: Evolve stealth and resistance, seed unguarded rail borders, and trigger hospital overflow collapse. Agencies: Lock down borders, sequence, and eradicate the breakout.',
    maxTicks: 22,
    hubCount: 18,
    topology: 'continental_rail_web',
    regions: ['WestSteppe', 'Heartland', 'EastCoast'],
    initialVectors: { airborne: 1, waterborne: 0, asymptomatic_stealth: 2, drug_resistance: 1 },
    initialVirulence: 2,
    basePanic: 16,
    coldChainMod: -4,
    hospitalMod: 0.94,
    collapseThreshold: 92,
    initialSeeds: 3,
    factions: [
      {
        id: 'strain_zero',
        name: 'Strain Zero (Vespera-X)',
        side: 'pathogen',
        agencyRole: 'pathogen_swarm',
        personality: 'Autonomous mutating swarm coordinating rail-border seeding, symptom suppression, and antiviral escape.',
        style: 'stealth_strain',
      },
      {
        id: 'global_health',
        name: 'Global Health Corps',
        side: 'agency',
        agencyRole: 'global_health',
        personality: 'Coordinated surveillance and sequencing authority hunting continental rail clusters.',
        style: 'balanced',
      },
      {
        id: 'civic_relief',
        name: 'Civic Relief Command',
        side: 'agency',
        agencyRole: 'civic_relief',
        personality: 'Hardline border-quarantine and cold-chain airlift command defending dense heartland metros.',
        style: 'rapid_containment',
      },
    ],
  },
  {
    id: 'bio-05-megalopolis-triage',
    title: 'Megalopolis Triage Cascade',
    split: 'train',
    story:
      'Six tightly coupled megacities share razor-thin ICU headroom. A virulent outbreak threatens simultaneous hospital overflow and public panic spirals unless agencies coordinate relief and vaccination.',
    objective:
      'Agencies: Prevent metro ICU overflow via rapid containment, calming briefings, and targeted dose airlifts while outscoring rivals. Strain Zero: Spike virulence inside dense metros.',
    maxTicks: 22,
    hubCount: 20,
    topology: 'megacity_corridor',
    regions: ['CoreBelt', 'NorthSprawl', 'HarborRing', 'InlandArc'],
    initialVectors: { airborne: 2, waterborne: 0, asymptomatic_stealth: 1, drug_resistance: 1 },
    initialVirulence: 3,
    basePanic: 24,
    coldChainMod: 0,
    hospitalMod: 0.84,
    collapseThreshold: 90,
    initialSeeds: 3,
    factions: [
      {
        id: 'civic_relief',
        name: 'Civic Relief Command',
        side: 'agency',
        agencyRole: 'civic_relief',
        personality: 'Metropolitan triage and quarantine force racing to avert ICU collapse across six megacities.',
        style: 'rapid_containment',
      },
      {
        id: 'global_health',
        name: 'Global Health Corps',
        side: 'agency',
        agencyRole: 'global_health',
        personality: 'Public-trust and genomic sharing coalition dampening panic spirals.',
        style: 'balanced',
      },
      {
        id: 'bio_pharma',
        name: 'Apex Bio-Pharma',
        side: 'agency',
        agencyRole: 'bio_pharma',
        personality: 'High-throughput vaccine producer scaling doses for megacity rings.',
        style: 'vaccine_sprint',
      },
      {
        id: 'strain_zero',
        name: 'Strain Zero (Citadel-K)',
        side: 'pathogen',
        agencyRole: 'pathogen_swarm',
        personality: 'High-virulence urban pathogen pushing ICU saturation past breaking point.',
        style: 'balanced',
      },
    ],
  },
  {
    id: 'bio-06-patent-race-bsl4',
    title: 'BSL-4 Antigenic Patent Race',
    split: 'train',
    story:
      'Three bio-defense agencies cluster around a triangle of elite BSL-4 laboratories facing a rapidly mutating drug-resistant strain. Hoarding genomes yields patents, but failing to share risks Global Collapse.',
    objective:
      'Agencies: Out-sequence antigenic drift, weigh genome sharing against patent lead, and deliver updated vaccine batches. Strain Zero: Spam drug resistance to obsolete agency vaccines.',
    maxTicks: 20,
    hubCount: 16,
    topology: 'biolab_triangle',
    regions: ['LabCore', 'AlpineArc', 'PortRim'],
    initialVectors: { airborne: 1, waterborne: 1, asymptomatic_stealth: 1, drug_resistance: 2 },
    initialVirulence: 2,
    basePanic: 15,
    coldChainMod: 6,
    hospitalMod: 1.0,
    collapseThreshold: 95,
    initialSeeds: 2,
    factions: [
      {
        id: 'bio_pharma',
        name: 'Apex Bio-Pharma',
        side: 'agency',
        agencyRole: 'bio_pharma',
        personality: 'Aggressive research pioneer chasing sequencing breakthroughs and updated vaccine formulations.',
        style: 'vaccine_sprint',
      },
      {
        id: 'global_health',
        name: 'Global Health Corps',
        side: 'agency',
        agencyRole: 'global_health',
        personality: 'Open-genome advocate earning public trust and co-authorship credit through rapid data sharing.',
        style: 'balanced',
      },
      {
        id: 'civic_relief',
        name: 'Civic Relief Command',
        side: 'agency',
        agencyRole: 'civic_relief',
        personality: 'Field logistics command turning lab batches into containment medals on the ground.',
        style: 'rapid_containment',
      },
      {
        id: 'strain_zero',
        name: 'Strain Zero (Chimera-R)',
        side: 'pathogen',
        agencyRole: 'pathogen_swarm',
        personality: 'Antigenic-escape specialist constantly mutating drug resistance to invalidate vaccines.',
        style: 'vaccine_sprint',
      },
    ],
  },
  {
    id: 'bio-07-arctic-coldchain',
    title: 'Arctic Cold-Chain Lifeline',
    split: 'train',
    story:
      'Sparse polar research stations, ice-bound ports, and long-haul air corridors link remote clinics to distant BSL-4 facilities. Broken cold chains waste precious vaccine batches unless logistics stay tight.',
    objective:
      'Agencies: Keep polar air hubs healthy, maintain cold-chain integrity, and immunize sparse clinics before hidden reservoirs rebound. Strain Zero: Hide in remote clinics and leap polar air routes.',
    maxTicks: 20,
    hubCount: 16,
    topology: 'arctic_research_ring',
    regions: ['HighArctic', 'SubPolar', 'NordicRim'],
    initialVectors: { airborne: 2, waterborne: 1, asymptomatic_stealth: 2, drug_resistance: 0 },
    initialVirulence: 2,
    basePanic: 14,
    coldChainMod: -12,
    hospitalMod: 0.96,
    collapseThreshold: 95,
    initialSeeds: 2,
    factions: [
      {
        id: 'global_health',
        name: 'Global Health Corps',
        side: 'agency',
        agencyRole: 'global_health',
        personality: 'Polar epidemiology network tracking remote clinic clusters and coordinating airlift priorities.',
        style: 'balanced',
      },
      {
        id: 'civic_relief',
        name: 'Civic Relief Command',
        side: 'agency',
        agencyRole: 'civic_relief',
        personality: 'Arctic cold-chain airlift and quarantine specialist protecting thin polar infrastructure.',
        style: 'rapid_containment',
      },
      {
        id: 'strain_zero',
        name: 'Strain Zero (Borealis-4)',
        side: 'pathogen',
        agencyRole: 'pathogen_swarm',
        personality: 'Cold-hardy latent pathogen exploiting remote clinics and long-haul polar flights.',
        style: 'stealth_strain',
      },
    ],
  },
  {
    id: 'bio-08-archipelago-quarantine',
    title: 'Archipelago Maritime Quarantine',
    split: 'train',
    story:
      'Twenty-two island hubs connected by busy shipping lanes and regional air bridges present clean chokepoints—if agencies spot outbreaks before they cross to the central island metros.',
    objective:
      'Agencies: Use surgical port/airport quarantines and surveillance to wall off infected islands while competing for medals and lives saved. Strain Zero: Jump sea lanes to unguarded islands.',
    maxTicks: 24,
    hubCount: 22,
    topology: 'maritime_archipelago',
    regions: ['WestAtoll', 'CentralChain', 'EastStraits', 'OuterReef'],
    initialVectors: { airborne: 1, waterborne: 2, asymptomatic_stealth: 1, drug_resistance: 1 },
    initialVirulence: 2,
    basePanic: 16,
    coldChainMod: -4,
    hospitalMod: 0.98,
    collapseThreshold: 96,
    initialSeeds: 3,
    factions: [
      {
        id: 'global_health',
        name: 'Global Health Corps',
        side: 'agency',
        agencyRole: 'global_health',
        personality: 'Archipelago sentinel network sweeping seaports and sharing genomic alerts.',
        style: 'balanced',
      },
      {
        id: 'bio_pharma',
        name: 'Apex Bio-Pharma',
        side: 'agency',
        agencyRole: 'bio_pharma',
        personality: 'Island bio-lab consortium pushing rapid dual-vector vaccine synthesis.',
        style: 'vaccine_sprint',
      },
      {
        id: 'civic_relief',
        name: 'Civic Relief Command',
        side: 'agency',
        agencyRole: 'civic_relief',
        personality: 'Maritime quarantine and airlift fleet isolating outbreak islands decisively.',
        style: 'rapid_containment',
      },
      {
        id: 'strain_zero',
        name: 'Strain Zero (Pelagic-7)',
        side: 'pathogen',
        agencyRole: 'pathogen_swarm',
        personality: 'Amphibious sea-and-air pathogen island-hopping around quarantine lines.',
        style: 'balanced',
      },
    ],
  },
  {
    id: 'bio-09-phantom-reservoir',
    title: 'Phantom Reservoir Escape',
    split: 'train',
    story:
      'Hidden inside unmonitored equatorial rural clinics, Strain Zero faces a three-agency task force. Only disciplined stealth, targeted transit seeding, and timed virulence spikes can break the containment ring.',
    objective:
      'Strain Zero: Expand unseen from rural reservoirs into major metros, evade vaccines with resistance, and force collapse. Agencies: Sweep clinics, share genomes, and snuff reservoirs.',
    maxTicks: 24,
    hubCount: 20,
    topology: 'equatorial_basin',
    regions: ['BasinWest', 'RiverCore', 'HighlandPass', 'CoastalHub'],
    initialVectors: { airborne: 1, waterborne: 1, asymptomatic_stealth: 3, drug_resistance: 1 },
    initialVirulence: 2,
    basePanic: 15,
    coldChainMod: -6,
    hospitalMod: 0.95,
    collapseThreshold: 92,
    initialSeeds: 3,
    factions: [
      {
        id: 'strain_zero',
        name: 'Strain Zero (Mirage-0)',
        side: 'pathogen',
        agencyRole: 'pathogen_swarm',
        personality: 'Master of asymptomatic concealment escaping rural basins into global hubs.',
        style: 'stealth_strain',
      },
      {
        id: 'global_health',
        name: 'Global Health Corps',
        side: 'agency',
        agencyRole: 'global_health',
        personality: 'Rural surveillance coalition deploying mobile PCR teams across river basins.',
        style: 'balanced',
      },
      {
        id: 'bio_pharma',
        name: 'Apex Bio-Pharma',
        side: 'agency',
        agencyRole: 'bio_pharma',
        personality: 'Genomics task force racing to stay ahead of equatorial mutations.',
        style: 'vaccine_sprint',
      },
      {
        id: 'civic_relief',
        name: 'Civic Relief Command',
        side: 'agency',
        agencyRole: 'civic_relief',
        personality: 'Highland border lockdown and emergency airlift command.',
        style: 'rapid_containment',
      },
    ],
  },
  {
    id: 'bio-10-border-fortress-panic',
    title: 'Border Fortress Infodemic',
    split: 'train',
    story:
      'Public trust starts critically fractured and panic runs hot across 22 hubs. Heavy-handed quarantines without public calming shatter compliance and cripple vaccine uptake.',
    objective:
      'Agencies: Pair surgical border quarantines with proactive public calming to rebuild compliance and deliver doses. Strain Zero: Stoke panic spikes to fracture quarantine compliance.',
    maxTicks: 22,
    hubCount: 22,
    topology: 'border_fortress',
    regions: ['NorthShield', 'MidCross', 'SouthGate', 'EastMetro'],
    initialVectors: { airborne: 2, waterborne: 0, asymptomatic_stealth: 1, drug_resistance: 1 },
    initialVirulence: 2,
    basePanic: 36,
    coldChainMod: -5,
    hospitalMod: 0.92,
    collapseThreshold: 93,
    initialSeeds: 3,
    factions: [
      {
        id: 'civic_relief',
        name: 'Civic Relief Command',
        side: 'agency',
        agencyRole: 'civic_relief',
        personality: 'Border checkpoint commander balancing strict chokepoints with public stabilization.',
        style: 'rapid_containment',
      },
      {
        id: 'bio_pharma',
        name: 'Apex Bio-Pharma',
        side: 'agency',
        agencyRole: 'bio_pharma',
        personality: 'Vaccine supplier fighting compliance barriers to maximize immunization yield.',
        style: 'vaccine_sprint',
      },
      {
        id: 'global_health',
        name: 'Global Health Corps',
        side: 'agency',
        agencyRole: 'global_health',
        personality: 'Crisis communication and surveillance leader rebuilding trust across panicked corridors.',
        style: 'balanced',
      },
      {
        id: 'strain_zero',
        name: 'Strain Zero (Panic-12)',
        side: 'pathogen',
        agencyRole: 'pathogen_swarm',
        personality: 'Opportunistic pathogen weaponizing virulence bursts to break civic compliance.',
        style: 'balanced',
      },
    ],
  },
  {
    id: 'bio-11-canary-outbreak-sanity',
    title: 'Canary Metro Containment Trial',
    split: 'sanity',
    story:
      'A clean, symmetric 18-hub benchmark linking airports, seaports, bio-labs, dense metros, rural clinics, and borders to sanity-check surveillance, vaccine sprints, and pathogen stealth adaptation.',
    objective:
      'Agencies: Uncover hidden latent hubs, sequence and synthesize vaccines, and save lives without global collapse. Strain Zero: Exploit unguarded hubs and evolve resistance.',
    maxTicks: 20,
    hubCount: 18,
    topology: 'canary_metro_sanity',
    regions: ['AlphaZone', 'BetaZone', 'GammaZone'],
    initialVectors: { airborne: 1, waterborne: 1, asymptomatic_stealth: 2, drug_resistance: 0 },
    initialVirulence: 2,
    basePanic: 15,
    coldChainMod: 0,
    hospitalMod: 1.0,
    collapseThreshold: 96,
    initialSeeds: 2,
    factions: [
      {
        id: 'global_health',
        name: 'Global Health Corps',
        side: 'agency',
        agencyRole: 'global_health',
        personality: 'Balanced benchmark agency integrating surveillance, sequencing, and public calming.',
        style: 'balanced',
      },
      {
        id: 'bio_pharma',
        name: 'Apex Bio-Pharma',
        side: 'agency',
        agencyRole: 'bio_pharma',
        personality: 'Fast-moving lab coalition focused on vaccine patent leadership.',
        style: 'vaccine_sprint',
      },
      {
        id: 'strain_zero',
        name: 'Strain Zero (Canary-X)',
        side: 'pathogen',
        agencyRole: 'pathogen_swarm',
        personality: 'Adaptive test strain probing surveillance gaps and mutating against early vaccines.',
        style: 'stealth_strain',
      },
    ],
  },
  {
    id: 'bio-12-global-nexus-holdout',
    title: 'Global Nexus Pandemic Finale',
    split: 'holdout',
    story:
      'All 24 global transport nexuses, four BSL-4 labs, six megacities, and tri-modal corridors collide in a full-scale pandemic stress test pitting three rival agencies against an apex mutating swarm.',
    objective:
      'Agencies: Prevent Global Collapse across 24 hubs through coordinated detection, open genome relays, and massive vaccine airlifts while contesting top agency honors. Strain Zero: Collapse the global network.',
    maxTicks: 24,
    hubCount: 24,
    topology: 'pandemic_nexus_holdout',
    regions: ['Americas', 'EuroAfrica', 'IndoPacific', 'PolarRim'],
    initialVectors: { airborne: 2, waterborne: 1, asymptomatic_stealth: 2, drug_resistance: 1 },
    initialVirulence: 2,
    basePanic: 18,
    coldChainMod: -2,
    hospitalMod: 0.94,
    collapseThreshold: 94,
    initialSeeds: 4,
    factions: [
      {
        id: 'global_health',
        name: 'Global Health Corps',
        side: 'agency',
        agencyRole: 'global_health',
        personality: 'Global surveillance and open-science coordinator defending all four world regions.',
        style: 'balanced',
      },
      {
        id: 'bio_pharma',
        name: 'Apex Bio-Pharma',
        side: 'agency',
        agencyRole: 'bio_pharma',
        personality: 'Global BSL-4 consortium driving multi-generation vaccine sprints against antigenic drift.',
        style: 'vaccine_sprint',
      },
      {
        id: 'civic_relief',
        name: 'Civic Relief Command',
        side: 'agency',
        agencyRole: 'civic_relief',
        personality: 'Rapid quarantine and strategic airlift force shielding megacities from ICU collapse.',
        style: 'rapid_containment',
      },
      {
        id: 'strain_zero',
        name: 'Strain Zero (Omega-Prime)',
        side: 'pathogen',
        agencyRole: 'pathogen_swarm',
        personality: 'Apex multi-vector swarm combining stealth seeding, antiviral escape, and synchronized virulence surges.',
        style: 'stealth_strain',
      },
    ],
  },
]

// ---------------------------------------------------------------------------
// Deterministic PRNG & Utility Helpers
// ---------------------------------------------------------------------------
function nextRand(state) {
  const rng = makeRng((state.rngSeed ^ Math.imul(++state.rngCalls, 2654435761)) >>> 0)
  return rng()
}

function randInt(state, min, max) {
  return min + Math.floor(nextRand(state) * (max - min + 1))
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v))
}

function round2(v) {
  return Math.round(v * 100) / 100
}

function conserveHubPopulation(hub) {
  hub.susceptible = Math.max(0, hub.susceptible)
  hub.latent = Math.max(0, hub.latent)
  hub.infected = Math.max(0, hub.infected)
  hub.recovered = Math.max(0, hub.recovered)
  hub.deceased = Math.max(0, hub.deceased)
  const sum = hub.susceptible + hub.latent + hub.infected + hub.recovered + hub.deceased
  const diff = hub.population - sum
  if (Math.abs(diff) > 1e-9) {
    if (hub.susceptible + diff >= 0) {
      hub.susceptible += diff
    } else if (hub.recovered + diff >= 0) {
      hub.recovered += diff
    } else {
      const scale = hub.population / Math.max(1e-6, sum)
      hub.susceptible *= scale
      hub.latent *= scale
      hub.infected *= scale
      hub.recovered *= scale
      hub.deceased *= scale
    }
  }
}

function getAgencyIds(state) {
  return state.factionOrder.filter((id) => state.factions[id].side === 'agency')
}

function getPathogenIds(state) {
  return state.factionOrder.filter((id) => state.factions[id].side === 'pathogen')
}

function logEvent(state, evt) {
  state.eventLog.push({ tick: state.tick, ...evt })
  if (state.eventLog.length > 140) state.eventLog.shift()
}

function addCorridor(hubsById, corridors, aId, bId, mode, traffic) {
  if (aId === bId) return false
  const a = hubsById[aId]
  const b = hubsById[bId]
  if (!a || !b) return false
  if (a.neighbors.includes(bId)) return false
  a.neighbors.push(bId)
  b.neighbors.push(aId)
  a.corridors.push({ to: bId, mode, traffic })
  b.corridors.push({ to: aId, mode, traffic })
  corridors.push({ a: aId, b: bId, mode, traffic })
  return true
}

function buildHubTypePlan(worldSpec) {
  const n = clamp(worldSpec.hubCount || 18, 16, 24)
  // Guarantee rich representation of all 6 hub types across every 16-24 hub world
  const types = [
    'airport',
    'airport',
    'airport',
    'seaport',
    'seaport',
    'seaport',
    'bio_lab',
    'bio_lab',
    'dense_metro',
    'dense_metro',
    'dense_metro',
    'dense_metro',
    'rural_clinic',
    'rural_clinic',
    'border_checkpoint',
    'border_checkpoint',
  ]

  const extraPoolByTopo = {
    global_air_hubs: ['airport', 'dense_metro', 'bio_lab', 'border_checkpoint', 'airport', 'seaport', 'rural_clinic', 'dense_metro'],
    monsoon_delta: ['seaport', 'rural_clinic', 'dense_metro', 'seaport', 'border_checkpoint', 'bio_lab', 'rural_clinic', 'airport'],
    dual_hemisphere: ['airport', 'dense_metro', 'rural_clinic', 'border_checkpoint', 'bio_lab', 'seaport', 'dense_metro', 'airport'],
    continental_rail_web: ['border_checkpoint', 'dense_metro', 'rural_clinic', 'border_checkpoint', 'bio_lab', 'airport', 'dense_metro', 'seaport'],
    megacity_corridor: ['dense_metro', 'dense_metro', 'airport', 'border_checkpoint', 'bio_lab', 'dense_metro', 'seaport', 'rural_clinic'],
    biolab_triangle: ['bio_lab', 'bio_lab', 'dense_metro', 'airport', 'seaport', 'border_checkpoint', 'rural_clinic', 'dense_metro'],
    arctic_research_ring: ['rural_clinic', 'bio_lab', 'airport', 'seaport', 'border_checkpoint', 'dense_metro', 'rural_clinic', 'airport'],
    maritime_archipelago: ['seaport', 'seaport', 'airport', 'dense_metro', 'rural_clinic', 'border_checkpoint', 'bio_lab', 'seaport'],
    equatorial_basin: ['rural_clinic', 'rural_clinic', 'dense_metro', 'seaport', 'border_checkpoint', 'airport', 'bio_lab', 'dense_metro'],
    border_fortress: ['border_checkpoint', 'border_checkpoint', 'dense_metro', 'airport', 'seaport', 'rural_clinic', 'bio_lab', 'border_checkpoint'],
    canary_metro_sanity: ['dense_metro', 'airport', 'bio_lab', 'seaport', 'rural_clinic', 'border_checkpoint', 'dense_metro', 'airport'],
    pandemic_nexus_holdout: ['dense_metro', 'dense_metro', 'airport', 'bio_lab', 'bio_lab', 'seaport', 'border_checkpoint', 'rural_clinic'],
  }

  const extras = extraPoolByTopo[worldSpec.topology] || extraPoolByTopo.canary_metro_sanity
  let idx = 0
  while (types.length < n) {
    types.push(extras[idx % extras.length])
    idx++
  }
  return types.slice(0, n)
}

function buildWorldNetwork(state, worldSpec) {
  const types = buildHubTypePlan(worldSpec)
  const regions = worldSpec.regions && worldSpec.regions.length ? worldSpec.regions : ['North', 'South', 'East']
  const hubs = []
  const hubsById = {}
  const corridors = []

  const nameOffset = hashString(worldSpec.id) % CITY_NAMES.length

  for (let i = 0; i < types.length; i++) {
    const type = types[i]
    const prof = HUB_PROFILES[type]
    const region = regions[i % regions.length]
    const popJitter = 0.88 + nextRand(state) * 0.26
    const population = Math.round(prof.basePop * popJitter)
    const hospitalCapacity = Math.max(18, Math.round(population * prof.hospitalRatio * (worldSpec.hospitalMod ?? 1.0)))
    const basePanic = clamp(Math.round((worldSpec.basePanic ?? 15) + (nextRand(state) - 0.5) * 8), 4, 58)
    const coldChain = clamp(Math.round(prof.coldChainBase + (worldSpec.coldChainMod ?? 0) + (nextRand(state) - 0.5) * 8), 32, 100)
    const compliance = clamp(Math.round(88 - basePanic * 0.65 + (nextRand(state) - 0.5) * 6), 30, 96)
    const cityName = CITY_NAMES[(nameOffset + i) % CITY_NAMES.length]
    const id = `h${String(i + 1).padStart(2, '0')}_${type.slice(0, 3)}`

    const hub = {
      id,
      name: `${cityName} ${prof.label}`,
      type,
      region,
      population,
      density: prof.density,
      susceptible: population,
      latent: 0,
      infected: 0,
      recovered: 0,
      deceased: 0,
      hospitalCapacity,
      hospitalLoad: 0,
      panic: basePanic,
      compliance,
      coldChainIntegrity: coldChain,
      supplyStock: prof.supplyBase,
      surveillanceBy: {}, // { [agencyId]: ticksRemaining }
      sharedIntelBy: {}, // { [agencyId]: ticksRemaining }
      surveillanceLevel: 0,
      quarantineTicks: 0,
      quarantinedBy: null,
      vaccineDosesDelivered: 0,
      hadSignificantOutbreak: false,
      containmentAwarded: false,
      neighbors: [],
      corridors: [],
    }
    hubs.push(hub)
    hubsById[id] = hub
  }

  // 1. Air corridor backbone between airports + links to regional metros/labs
  const airports = hubs.filter((h) => h.type === 'airport')
  for (let i = 0; i < airports.length; i++) {
    const next = airports[(i + 1) % airports.length]
    addCorridor(hubsById, corridors, airports[i].id, next.id, 'air', 1.25)
    if (airports.length >= 4 && i + 2 < airports.length) {
      addCorridor(hubsById, corridors, airports[i].id, airports[i + 2].id, 'air', 1.05)
    }
  }

  // 2. Sea corridor lanes between seaports
  const seaports = hubs.filter((h) => h.type === 'seaport')
  for (let i = 0; i < seaports.length; i++) {
    const next = seaports[(i + 1) % seaports.length]
    addCorridor(hubsById, corridors, seaports[i].id, next.id, 'sea', 1.15)
  }

  // 3. Regional rail meshes linking hubs inside each region
  for (const reg of regions) {
    const regHubs = hubs.filter((h) => h.region === reg)
    for (let i = 0; i < regHubs.length; i++) {
      const u = regHubs[i]
      const v = regHubs[(i + 1) % regHubs.length]
      const mode = u.type === 'seaport' && v.type === 'seaport' ? 'sea' : 'rail'
      addCorridor(hubsById, corridors, u.id, v.id, mode, 1.0)
      if (regHubs.length >= 4 && i % 2 === 0) {
        const w = regHubs[(i + 2) % regHubs.length]
        addCorridor(hubsById, corridors, u.id, w.id, 'rail', 0.85)
      }
    }
  }

  // 4. Border checkpoints bridge adjacent regions via rail
  const borders = hubs.filter((h) => h.type === 'border_checkpoint')
  for (let i = 0; i < borders.length; i++) {
    const b = borders[i]
    const otherReg = regions[(regions.indexOf(b.region) + 1) % regions.length]
    const target = hubs.find((h) => h.region === otherReg && h.id !== b.id && !b.neighbors.includes(h.id))
    if (target) {
      addCorridor(hubsById, corridors, b.id, target.id, 'rail', 1.1)
    }
  }

  // 5. Connect bio_labs & dense_metros to nearest airport or seaport for airlift/transit realism
  for (const h of hubs) {
    if (h.type === 'bio_lab' || h.type === 'dense_metro') {
      const sameRegAirport = airports.find((a) => a.region === h.region && !h.neighbors.includes(a.id))
      if (sameRegAirport) {
        addCorridor(hubsById, corridors, h.id, sameRegAirport.id, 'air', 1.1)
      }
    }
    if (h.type === 'rural_clinic') {
      const nearby = hubs.find((o) => o.region === h.region && o.id !== h.id && (o.type === 'seaport' || o.type === 'border_checkpoint') && !h.neighbors.includes(o.id))
      if (nearby) {
        addCorridor(hubsById, corridors, h.id, nearby.id, nearby.type === 'seaport' ? 'sea' : 'rail', 0.85)
      }
    }
  }

  // 6. Strict BFS connectivity guarantee (every hub reachable from hub[0])
  const visited = new Set([hubs[0].id])
  const queue = [hubs[0].id]
  while (queue.length) {
    const cur = hubsById[queue.shift()]
    for (const nb of cur.neighbors) {
      if (!visited.has(nb)) {
        visited.add(nb)
        queue.push(nb)
      }
    }
  }
  for (const h of hubs) {
    if (!visited.has(h.id)) {
      const anchor = [...visited][0]
      const mode = h.type === 'airport' ? 'air' : h.type === 'seaport' ? 'sea' : 'rail'
      addCorridor(hubsById, corridors, anchor, h.id, mode, 0.9)
      visited.add(h.id)
      const q2 = [h.id]
      while (q2.length) {
        const c = hubsById[q2.shift()]
        for (const nb of c.neighbors) {
          if (!visited.has(nb)) {
            visited.add(nb)
            q2.push(nb)
          }
        }
      }
    }
  }

  state.hubs = hubs
  state.hubsById = hubsById
  state.corridors = corridors
}

function seedInitialOutbreaks(state, worldSpec) {
  const seedCount = clamp(worldSpec.initialSeeds || 3, 2, 5)
  // Pick 1 visible symptomatic spark (airport or seaport or dense_metro) + remaining stealthy asymptomatic latent hubs (rural_clinic / border / seaport / airport)
  const primaryPool = state.hubs.filter((h) => h.type === 'airport' || h.type === 'seaport' || h.type === 'dense_metro')
  const stealthPool = state.hubs.filter((h) => h.type === 'rural_clinic' || h.type === 'border_checkpoint' || h.type === 'seaport' || h.type === 'airport')

  const chosen = new Set()
  const primaryIdx = randInt(state, 0, Math.max(0, primaryPool.length - 1))
  const primaryHub = primaryPool[primaryIdx] || state.hubs[0]
  chosen.add(primaryHub.id)

  const sympCases = Math.min(Math.round(primaryHub.population * 0.045), 34)
  const latCases = Math.min(Math.round(primaryHub.population * 0.04), 28)
  primaryHub.susceptible -= sympCases + latCases
  primaryHub.infected += sympCases
  primaryHub.latent += latCases
  primaryHub.hadSignificantOutbreak = true
  primaryHub.hospitalLoad = round2(primaryHub.infected / Math.max(1, primaryHub.hospitalCapacity))
  conserveHubPopulation(primaryHub)

  let attempts = 0
  while (chosen.size < seedCount && attempts < 40) {
    attempts++
    const pool = stealthPool.length ? stealthPool : state.hubs
    const cand = pool[randInt(state, 0, pool.length - 1)]
    if (!cand || chosen.has(cand.id) || cand.type === 'bio_lab') continue
    chosen.add(cand.id)
    // Purely asymptomatic/latent hidden reservoir! Invisible to agencies until surveillance is deployed!
    const hiddenLatent = Math.min(Math.round(cand.population * 0.065), 36)
    cand.susceptible -= hiddenLatent
    cand.latent += hiddenLatent
    cand.hadSignificantOutbreak = true
    conserveHubPopulation(cand)
  }

  for (const pid of getPathogenIds(state)) {
    state.factions[pid].metrics.hubsColonized = chosen.size
  }
}

// ---------------------------------------------------------------------------
// createWorld(worldSpec, seed)
// ---------------------------------------------------------------------------
export function createWorld(worldSpec, seed = 42) {
  const combinedSeed = (Number(seed) || 42) ^ hashString(worldSpec.id)
  const state = {
    worldId: worldSpec.id,
    title: worldSpec.title,
    topology: worldSpec.topology,
    tick: 0,
    maxTicks: worldSpec.maxTicks,
    done: false,
    rngSeed: combinedSeed >>> 0,
    rngCalls: 0,
    collapseThreshold: worldSpec.collapseThreshold ?? 95,
    globalCollapse: 0,
    collapseStreak: 0,
    globalCollapsed: false,
    eradicated: false,
    hubs: [],
    hubsById: {},
    corridors: [],
    pathogen: {
      vectors: {
        airborne: worldSpec.initialVectors?.airborne ?? 1,
        waterborne: worldSpec.initialVectors?.waterborne ?? 1,
        asymptomatic_stealth: worldSpec.initialVectors?.asymptomatic_stealth ?? 1,
        drug_resistance: worldSpec.initialVectors?.drug_resistance ?? 0,
      },
      virulence: worldSpec.initialVirulence ?? 2,
      suppressionTicks: 0,
      genomeSignature: 1,
      antigenicDrift: 0,
      everColonizedHubs: [],
    },
    factionOrder: worldSpec.factions.map((f) => f.id),
    factions: {},
    mailboxes: {},
    pendingMail: [],
    eventLog: [],
    stats: {
      totalPopulation: 0,
      totalDeceased: 0,
      totalImmunized: 0,
      peakInfectedShare: 0,
      cumulativeInfectedHostTicks: 0,
      hospitalOverflowTicks: 0,
      avgPanicAccum: 0,
      totalSurveillanceDeploys: 0,
      totalQuarantines: 0,
      totalAirliftDoses: 0,
      totalGenomeShares: 0,
      totalMutations: 0,
    },
  }

  buildWorldNetwork(state, worldSpec)
  state.stats.totalPopulation = state.hubs.reduce((s, h) => s + h.population, 0)

  const bioLabs = state.hubs.filter((h) => h.type === 'bio_lab')
  let labCursor = 0

  for (const fSpec of worldSpec.factions) {
    const isAgency = fSpec.side === 'agency'
    const homeLab = isAgency && bioLabs.length ? bioLabs[labCursor++ % bioLabs.length].id : null
    state.factions[fSpec.id] = {
      id: fSpec.id,
      name: fSpec.name,
      side: fSpec.side,
      agencyRole: fSpec.agencyRole || (isAgency ? 'global_health' : 'pathogen_swarm'),
      personality: fSpec.personality,
      objective: worldSpec.objective,
      style: fSpec.style || 'balanced',
      homeLabId: homeLab,
      resources: isAgency
        ? {
            funding: fSpec.agencyRole === 'bio_pharma' ? 22 : 20,
            maxFunding: 42,
            supplies: fSpec.agencyRole === 'civic_relief' ? 12 : 9,
            maxSupplies: 26,
            vaccineDoses: 0,
            maxVaccineDoses: 48,
            genomeCoverage: 0,
            vaccineProgress: 0,
          }
        : {
            mutagen: 12,
            maxMutagen: 34,
            biomass: 14,
            maxBiomass: 42,
          },
      // Agency private research state (STRICTLY hidden from Pathogen!)
      sequencedSignature: 0,
      vaccineGeneration: 0,
      knownStrain: null,
      sharedSignaturesSent: {}, // { [allyId]: signature }
      detectedLatentHubs: [],
      units: isAgency
        ? [
            { id: `${fSpec.id}_epi`, role: 'epidemiologist', status: 'ready', homeLabId: homeLab },
            { id: `${fSpec.id}_med`, role: 'field_medic', status: 'ready', homeLabId: homeLab },
            { id: `${fSpec.id}_log`, role: 'logistics_chief', status: 'ready', homeLabId: homeLab },
          ]
        : [
            { id: `${fSpec.id}_arch`, role: 'strain_architect', status: 'evolving' },
          ],
      metrics: isAgency
        ? {
            livesSaved: 0,
            patentCredit: 0,
            publicTrust: 20,
            containmentMedals: 0,
            asymptomaticDetections: 0,
            effectiveQuarantines: 0,
            dosesAirlifted: 0,
            genomesShared: 0,
            calmOps: 0,
            sequencesCompleted: 0,
          }
        : {
            hubsColonized: 0,
            mutations: 0,
            evasionPoints: 0,
            stealthSpreads: 0,
            transitSeeds: 0,
            virulenceSpikes: 0,
            antiviralResists: 0,
          },
    }
    state.mailboxes[fSpec.id] = []
  }

  seedInitialOutbreaks(state, worldSpec)

  // Track initially colonized hubs
  for (const h of state.hubs) {
    if (h.infected + h.latent > 0) {
      state.pathogen.everColonizedHubs.push(h.id)
    }
  }

  // Baseline bio-lab surveillance on each agency's OWN clean home bio_lab (never leaking outbreak origins!)
  for (const aid of getAgencyIds(state)) {
    const f = state.factions[aid]
    if (f.homeLabId && state.hubsById[f.homeLabId]) {
      const lab = state.hubsById[f.homeLabId]
      lab.surveillanceBy[aid] = 3
      lab.surveillanceLevel = Math.max(lab.surveillanceLevel, 1)
    }
  }

  return state
}

// ---------------------------------------------------------------------------
// Live Score Calculation (Co-op Survival vs Competitive Agency & Pathogen Scoring)
// ---------------------------------------------------------------------------
function computeLiveScore(state, factionId) {
  const f = state.factions[factionId]
  if (!f) return 0

  const totalPop = Math.max(1, state.stats.totalPopulation)

  if (f.side === 'agency') {
    const m = f.metrics
    const livesSavedPts = m.livesSaved * 0.028
    const patentPts = m.patentCredit * 0.65
    const trustPts = m.publicTrust * 0.58
    const medalPts = m.containmentMedals * 20 + m.asymptomaticDetections * 11 + m.effectiveQuarantines * 11
    const survivalBonus = state.globalCollapsed
      ? 0
      : (100 - state.globalCollapse) * 0.85 + (state.eradicated ? 60 : 0)

    const raw = Math.max(0, livesSavedPts + patentPts + trustPts + medalPts + survivalBonus)
    // Existential co-op penalty: if Global Collapse occurs, EVERY agency fails heavily!
    const finalScore = state.globalCollapsed ? raw * 0.25 : raw
    return Math.round(finalScore * 10) / 10
  }

  // Pathogen Swarm Score (normalized to population & hub scale so Agency vs Pathogen scores sit on one balanced scale!)
  const m = f.metrics
  const ticks = Math.max(1, state.tick)
  const deathShare = state.stats.totalDeceased / totalPop
  const colonizedFrac = m.hubsColonized / Math.max(1, state.hubs.length)
  const avgOverflowPerTick = state.stats.hospitalOverflowTicks / Math.max(1, state.hubs.length * ticks)
  const meanPanic = state.stats.avgPanicAccum / ticks

  const spreadPts =
    state.stats.peakInfectedShare * 230 +
    colonizedFrac * 82 +
    (state.stats.cumulativeInfectedHostTicks / totalPop) * 28
  const impactPts = deathShare * 390 + avgOverflowPerTick * 165 + meanPanic * 0.85
  const evasionPts = m.evasionPoints * 1.0 + m.stealthSpreads * 2.5 + m.mutations * 4.2
  const collapsePts = state.globalCollapse * 0.9 + (state.globalCollapsed ? 160 : 0)
  const eradicationPenalty = state.eradicated ? 60 : 0
  return Math.max(0, Math.round((spreadPts + impactPts + evasionPts + collapsePts - eradicationPenalty) * 10) / 10)
}

// ---------------------------------------------------------------------------
// observeFaction(state, factionId) — STRICT ASYMMETRIC FOG-OF-WAR
// ---------------------------------------------------------------------------
function computeEpiModelApi(state, factionId, observedNodes) {
  const f = state.factions[factionId]
  const obsById = {}
  for (const n of observedNodes) obsById[n.id] = n

  if (f.side === 'agency') {
    // STRICT FOG-OF-WAR: use ONLY f.knownStrain (if sequenced) or neutral prior, and ONLY observable hub counts!
    const vec = f.knownStrain?.vectors || { airborne: 1, waterborne: 1, asymptomatic_stealth: 1, drug_resistance: 0 }
    const vir = f.knownStrain?.virulence ?? 2

    const R_eff = {}
    const importationRisk = {}
    const doseImpact = {}

    for (const h of state.hubs) {
      const obsH = obsById[h.id]
      const N = Math.max(1, h.population)
      const quarDamp = h.quarantineTicks > 0 ? 1 - (0.42 + 0.30 * (h.compliance / 100)) : 1.0
      const supplyDamp = h.supplyStock >= 20 ? 0.92 : 1.04
      const betaBase = (0.095 + vec.airborne * 0.026 + vec.waterborne * 0.02) * h.density
      const beta = betaBase * quarDamp * supplyDamp

      const mortRate = clamp(0.008 + vir * 0.0075 + vec.drug_resistance * 0.003, 0.006, 0.14)
      const recovRate = clamp(0.26 - vec.drug_resistance * 0.015 + (h.supplyStock >= 20 ? 0.04 : 0), 0.14, 0.36)
      const gamma = Math.max(0.05, mortRate + recovRate)

      const obsLatent = obsH.surveillanceActive ? (obsH.latent || 0) : 0
      const obsActive = (obsH.reportedInfected || 0) + obsLatent
      const obsSusceptible = Math.max(0, h.population - obsH.recovered - obsH.deceased - obsActive)
      const sFrac = obsSusceptible / N

      const R0 = round2(beta / gamma)
      const rEffVal = round2(R0 * sFrac)
      const hypQuarDamp = 1 - (0.42 + 0.30 * (h.compliance / 100))
      const rEffIfQuar = round2(h.quarantineTicks > 0 ? rEffVal : rEffVal * hypQuarDamp)

      R_eff[h.id] = {
        hubId: h.id,
        R_0: R0,
        R_eff: rEffVal,
        R_effIfQuarantined: rEffIfQuar,
        quarantineDeltaR: round2(rEffVal - rEffIfQuar),
        supercritical: rEffVal >= 1.0,
      }

      // Cold-chain vaccine marginal lives-saved per dose (exact airlift_doses formula using observable counts!)
      const coldFactor = clamp((h.coldChainIntegrity + (f.agencyRole === 'civic_relief' ? 14 : 6)) / 100, 0.45, 1.15)
      const compFactor = clamp((h.compliance + 20) / 110, 0.5, 1.05)
      const staleGap = Math.max(0, (f.sequencedSignature || 0) - f.vaccineGeneration)
      const resistFactor = clamp(1 - vec.drug_resistance * 0.06 - staleGap * 0.08, 0.45, 1.0)
      const efficacy = round2(coldFactor * compFactor * resistFactor)

      const immunizedPerDose = round2(Math.min(obsSusceptible, 26 * efficacy))
      const treatedPerDose = round2(
        Math.min(obsH.reportedInfected || 0, 8.5 * efficacy) +
          (obsH.surveillanceActive ? Math.min(obsLatent, 7.0 * efficacy) : 0),
      )
      const livesSavedPerDose = round2(immunizedPerDose + treatedPerDose * 2.2)
      const weightedPriority = round2(
        livesSavedPerDose * (0.7 + 0.65 * rEffVal) +
          (obsH.outbreakDetected ? 22 : 0) +
          (h.type === 'dense_metro' ? 16 : 0),
      )

      doseImpact[h.id] = {
        hubId: h.id,
        efficacy,
        immunizedPerDose,
        treatedPerDose,
        livesSavedPerDose,
        coldChainIntegrity: Math.round(h.coldChainIntegrity),
        weightedPriority,
      }
    }

    // Corridor spillover flux (incoming & outgoing importationRisk using strictly observed cases!)
    for (const h of state.hubs) {
      const obsH = obsById[h.id]
      const hQuarMult = h.quarantineTicks > 0 ? clamp(0.24 - (h.compliance / 100) * 0.14, 0.07, 0.26) : 1.0
      const hObsActive =
        (obsH.reportedInfected || 0) +
        (obsH.surveillanceActive ? (obsH.latent || 0) * (0.82 + vec.asymptomatic_stealth * 0.045) : 0)

      let incomingFlux = 0
      let outgoingFlux = 0
      let topSourceId = null
      let topSourceFlux = 0

      for (const c of h.corridors) {
        const nb = state.hubsById[c.to]
        const obsNb = obsById[c.to]
        if (!nb || !obsNb) continue
        const modeMult =
          c.mode === 'air'
            ? 1 + vec.airborne * 0.45
            : c.mode === 'sea'
              ? 1 + vec.waterborne * 0.45
              : 1 + (vec.airborne + vec.waterborne) * 0.22
        const nbQuarMult = nb.quarantineTicks > 0 ? clamp(0.24 - (nb.compliance / 100) * 0.14, 0.07, 0.26) : 1.0
        const linkMult = c.traffic * modeMult * hQuarMult * nbQuarMult

        const nbObsActive =
          (obsNb.reportedInfected || 0) +
          (obsNb.surveillanceActive ? (obsNb.latent || 0) * (0.82 + vec.asymptomatic_stealth * 0.045) : 0)

        if (nbObsActive >= 2) {
          const fl = (nbObsActive / Math.max(1, nb.population)) * linkMult * 8.5
          incomingFlux += fl
          if (fl > topSourceFlux) {
            topSourceFlux = fl
            topSourceId = nb.id
          }
        }
        if (hObsActive >= 2) {
          outgoingFlux += (hObsActive / Math.max(1, h.population)) * linkMult * 8.5
        }
      }

      importationRisk[h.id] = {
        hubId: h.id,
        incomingFlux: round2(incomingFlux),
        outgoingFlux: round2(outgoingFlux),
        topSourceId,
        corridorDegree: h.corridors.length,
      }
    }

    const coldChainFrontier = Object.values(doseImpact)
      .sort((a, b) => b.weightedPriority - a.weightedPriority || a.hubId.localeCompare(b.hubId))
      .slice(0, 6)
      .map((x) => x.hubId)

    return {
      R_eff,
      importationRisk,
      doseImpact,
      coldChainFrontier,
    }
  }

  // PATHOGEN EPI MODEL — ZERO agency lab/secret fields!
  const vec = state.pathogen.vectors
  const vir = state.pathogen.virulence
  const R_eff = {}
  const escapeGradient = []
  const escapeByHub = {}

  for (const h of state.hubs) {
    const N = Math.max(1, h.population)
    const quarDamp = h.quarantineTicks > 0 ? 1 - (0.42 + 0.30 * (h.compliance / 100)) : 1.0
    const supplyDamp = h.supplyStock >= 20 ? 0.92 : 1.04
    const beta = (0.095 + vec.airborne * 0.026 + vec.waterborne * 0.02) * h.density * quarDamp * supplyDamp
    const mortRate = clamp(0.008 + vir * 0.0075 + vec.drug_resistance * 0.003, 0.006, 0.14)
    const recovRate = clamp(0.26 - vec.drug_resistance * 0.015 + (h.supplyStock >= 20 ? 0.04 : 0), 0.14, 0.36)
    const gamma = Math.max(0.05, mortRate + recovRate)
    const R0 = round2(beta / gamma)
    const rEffVal = round2(R0 * (h.susceptible / N))

    R_eff[h.id] = {
      hubId: h.id,
      R_0: R0,
      R_eff: rEffVal,
      supercritical: rEffVal >= 1.0,
    }

    let transitDegree = 0
    for (const c of h.corridors) {
      const modeMult =
        c.mode === 'air'
          ? 1 + vec.airborne * 0.45
          : c.mode === 'sea'
            ? 1 + vec.waterborne * 0.45
            : 1 + (vec.airborne + vec.waterborne) * 0.22
      transitDegree += c.traffic * modeMult
    }
    transitDegree = round2(transitDegree)

    const unguarded = h.surveillanceLevel === 0 && h.quarantineTicks === 0
    const stealthMult = unguarded ? 1.65 : h.surveillanceLevel === 0 ? 1.15 : 0.35
    const freshMult = h.infected + h.latent < 12 ? 1.35 : 0.6
    const escapeScore = round2(stealthMult * (h.susceptible / 100) * transitDegree * h.density * freshMult)
    const surgeLeverage = round2(((h.infected + h.latent) / Math.max(1, h.hospitalCapacity)) * (h.type === 'dense_metro' ? 1.6 : 1.0))

    const entry = {
      hubId: h.id,
      type: h.type,
      unguarded,
      surveillanceDetected: h.surveillanceLevel > 0,
      quarantineTicks: h.quarantineTicks,
      susceptibleShare: round2(h.susceptible / N),
      transitDegree,
      hostDensity: h.density,
      escapeScore,
      surgeLeverage,
    }
    escapeGradient.push(entry)
    escapeByHub[h.id] = entry
  }

  escapeGradient.sort((a, b) => b.escapeScore - a.escapeScore || a.hubId.localeCompare(b.hubId))

  return {
    R_eff,
    escapeGradient,
    escapeByHub,
  }
}

export function observeFaction(state, factionId) {
  const f = state.factions[factionId]
  if (!f) throw new Error(`Unknown factionId: ${factionId}`)

  const totalPop = Math.max(1, state.stats.totalPopulation)

  if (f.side === 'agency') {
    const isSuppressed = state.pathogen.suppressionTicks > 0
    const stealthLvl = state.pathogen.vectors.asymptomatic_stealth

    const nodes = state.hubs.map((h) => {
      const hasMySurv = (h.surveillanceBy[factionId] || 0) > 0
      const hasShared = (h.sharedIntelBy[factionId] || 0) > 0
      const monitored = hasMySurv || hasShared || h.surveillanceLevel > 0

      // Passive detection threshold for symptomatic cases rises when pathogen suppresses symptoms or has high stealth
      const passiveThreshold = 4 + stealthLvl * 2.5 + (isSuppressed ? 14 : 0)
      const symptomaticVisible = monitored || h.infected >= passiveThreshold
      const reportedInfected = symptomaticVisible
        ? Math.round(monitored ? h.infected : h.infected * (isSuppressed ? 0.65 : 0.88))
        : 0

      // STRICT FOG-OF-WAR: asymptomatic/latent infections are ONLY visible if hub is actively monitored!
      const latentVisible = monitored
      const reportedLatent = latentVisible ? Math.round(h.latent) : null
      const latentDetected = latentVisible && h.latent >= 2
      const outbreakDetected = reportedInfected > 0 || latentDetected

      // Subtle neighboring transit warning if this hub is monitored and an adjacent unmonitored hub has heavy active load
      let adjacentAnomalyCount = 0
      if (monitored) {
        for (const nbId of h.neighbors) {
          const nb = state.hubsById[nbId]
          if (nb && nb.infected + nb.latent >= 25) adjacentAnomalyCount++
        }
      }

      return {
        id: h.id,
        name: h.name,
        type: h.type,
        region: h.region,
        population: h.population,
        neighbors: [...h.neighbors],
        corridors: h.corridors.map((c) => ({ ...c })),
        hospitalCapacity: h.hospitalCapacity,
        hospitalLoad: symptomaticVisible ? round2(reportedInfected / Math.max(1, h.hospitalCapacity)) : 0,
        panic: Math.round(h.panic),
        compliance: Math.round(h.compliance),
        coldChainIntegrity: Math.round(h.coldChainIntegrity),
        supplyStock: Math.round(h.supplyStock),
        quarantineTicks: h.quarantineTicks,
        quarantinedBy: h.quarantinedBy,
        surveillanceActive: monitored,
        mySurveillanceTicks: h.surveillanceBy[factionId] || 0,
        reportedInfected,
        latent: reportedLatent,
        latentDetected,
        outbreakDetected,
        recovered: Math.round(h.recovered),
        deceased: Math.round(h.deceased),
        vaccineDosesDelivered: h.vaccineDosesDelivered,
        adjacentAnomalyCount,
      }
    })

    // Visible allies: public scores, trust, and whether they have an operational vaccine — NOT their secret internal lab progress %!
    const visibleAllies = getAgencyIds(state)
      .filter((aid) => aid !== factionId)
      .map((aid) => {
        const ally = state.factions[aid]
        return {
          factionId: aid,
          name: ally.name,
          agencyRole: ally.agencyRole,
          publicTrust: Math.round(ally.metrics.publicTrust),
          livesSaved: Math.round(ally.metrics.livesSaved),
          patentCredit: Math.round(ally.metrics.patentCredit),
          containmentMedals: ally.metrics.containmentMedals,
          vaccineReady: ally.resources.vaccineProgress >= 100,
          hasGenomeData: ally.resources.genomeCoverage >= 25,
          genomeCoverageGap: Math.max(0, Math.round(f.resources.genomeCoverage - ally.resources.genomeCoverage)),
        }
      })

    // Visible enemy: Strain Zero — ONLY shows traits if this agency has sequenced or received shared genome!
    const visibleEnemies = getPathogenIds(state).map((pid) => ({
      factionId: pid,
      name: state.factions[pid].name,
      side: 'pathogen',
      knownStrain: f.knownStrain ? { ...f.knownStrain, vectors: { ...f.knownStrain.vectors } } : null,
      sequencedSignature: f.sequencedSignature,
      detectedOutbreakHubs: nodes.filter((n) => n.outbreakDetected).length,
    }))

    const events = state.eventLog
      .filter((e) => e.visibility === 'all' || e.visibility === 'agency' || e.visibility === factionId)
      .slice(-14)
      .map(({ visibility, ...rest }) => rest)

    return {
      tick: state.tick,
      maxTicks: state.maxTicks,
      personality: f.personality,
      objective: f.objective,
      resources: { ...f.resources },
      units: f.units.map((u) => ({ ...u })),
      nodes,
      visibleEnemies,
      visibleAllies,
      mailbox: (state.mailboxes[factionId] || []).map((m) => ({ ...m })),
      events,
      score: computeLiveScore(state, factionId),
      extra: {
        side: 'agency',
        agencyRole: f.agencyRole,
        homeLabId: f.homeLabId,
        globalCollapse: round2(state.globalCollapse),
        collapseThreshold: state.collapseThreshold,
        globalCollapsed: state.globalCollapsed,
        knownStrain: f.knownStrain ? { ...f.knownStrain, vectors: { ...f.knownStrain.vectors } } : null,
        sequencedSignature: f.sequencedSignature,
        vaccineGeneration: f.vaccineGeneration,
        metrics: { ...f.metrics },
        monitoredHubCount: nodes.filter((n) => n.surveillanceActive).length,
        detectedOutbreakHubs: nodes.filter((n) => n.outbreakDetected).length,
        overflowingHubs: nodes.filter((n) => n.hospitalLoad >= 1).length,
        epiModel: computeEpiModelApi(state, factionId, nodes),
      },
    }
  }

  // PATHOGEN OBSERVATION — STRICT FOG-OF-WAR ON SECRET AGENCY LAB PROGRESS!
  // Sees host density, exact S/E/I/R/D, unguarded borders & surveillance status, quarantine status.
  // NEVER sees any agency's vaccineProgress, genomeCoverage, vaccineDoses, funding, or sequencedSignature!
  const nodes = state.hubs.map((h) => ({
    id: h.id,
    name: h.name,
    type: h.type,
    region: h.region,
    population: h.population,
    hostDensity: h.density,
    neighbors: [...h.neighbors],
    corridors: h.corridors.map((c) => ({ ...c })),
    susceptible: Math.round(h.susceptible),
    latent: Math.round(h.latent),
    infected: Math.round(h.infected),
    recovered: Math.round(h.recovered),
    deceased: Math.round(h.deceased),
    hospitalCapacity: h.hospitalCapacity,
    hospitalLoad: round2(h.infected / Math.max(1, h.hospitalCapacity)),
    panic: Math.round(h.panic),
    compliance: Math.round(h.compliance),
    quarantineTicks: h.quarantineTicks,
    unguarded: h.surveillanceLevel === 0 && h.quarantineTicks === 0,
    surveillanceDetected: h.surveillanceLevel > 0,
  }))

  // Pathogen sees public agency existence & visible quarantines ONLY — NO secret lab/vaccine fields!
  const visibleEnemies = getAgencyIds(state).map((aid) => {
    const ag = state.factions[aid]
    return {
      factionId: aid,
      name: ag.name,
      side: 'agency',
      agencyRole: ag.agencyRole,
      publicTrust: Math.round(ag.metrics.publicTrust),
      activeQuarantines: state.hubs.filter((h) => h.quarantinedBy === aid && h.quarantineTicks > 0).length,
    }
  })

  const events = state.eventLog
    .filter((e) => e.visibility === 'all' || e.visibility === 'pathogen' || e.visibility === factionId)
    .slice(-14)
    .map(({ visibility, ...rest }) => rest)

  const totalInf = state.hubs.reduce((s, h) => s + h.infected, 0)
  const totalLat = state.hubs.reduce((s, h) => s + h.latent, 0)

  return {
    tick: state.tick,
    maxTicks: state.maxTicks,
    personality: f.personality,
    objective: f.objective,
    resources: { ...f.resources },
    units: f.units.map((u) => ({ ...u })),
    nodes,
    visibleEnemies,
    visibleAllies: [],
    mailbox: (state.mailboxes[factionId] || []).map((m) => ({ ...m })),
    events,
    score: computeLiveScore(state, factionId),
    extra: {
      side: 'pathogen',
      vectors: { ...state.pathogen.vectors },
      virulence: state.pathogen.virulence,
      suppressionTicks: state.pathogen.suppressionTicks,
      genomeSignature: state.pathogen.genomeSignature,
      antigenicDrift: state.pathogen.antigenicDrift,
      globalCollapse: round2(state.globalCollapse),
      collapseThreshold: state.collapseThreshold,
      globalCollapsed: state.globalCollapsed,
      infectedShare: round2((totalInf + totalLat) / totalPop),
      unguardedHubCount: nodes.filter((n) => n.unguarded).length,
      colonizedHubCount: nodes.filter((n) => n.infected + n.latent >= 2).length,
      metrics: { ...f.metrics },
      epiModel: computeEpiModelApi(state, factionId, nodes),
    },
  }
}

// ---------------------------------------------------------------------------
// applyFactionActions(state, factionId, actions)
// Enforces STRICT asymmetric legality between Agencies and Pathogen!
// ---------------------------------------------------------------------------
export function applyFactionActions(state, factionId, actions) {
  const f = state.factions[factionId]
  if (!f || !Array.isArray(actions)) return { applied: 0, rejected: 0, events: [] }

  let applied = 0
  let rejected = 0
  const events = []
  let messagesThisTick = 0
  const agencyIds = getAgencyIds(state)
  const capped = actions.slice(0, 12)

  for (const act of capped) {
    if (!act || typeof act !== 'object' || typeof act.type !== 'string') {
      rejected++
      continue
    }
    const rawType = act.type
    // Support 'test_surveillance' as a friendly alias for 'deploy_surveillance'
    const type = rawType === 'test_surveillance' ? 'deploy_surveillance' : rawType

    // Shared diplomacy / coordination message action
    if (type === 'message') {
      const toId = act.target || act.to
      if (!toId || !state.factions[toId] || toId === factionId || messagesThisTick >= 3) {
        rejected++
        continue
      }
      messagesThisTick++
      const text = String(act.message || '').slice(0, 260)
      const kind = String(act.meta?.kind || 'coordination')
      state.pendingMail.push({ from: factionId, to: toId, text, tick: state.tick, kind })

      // Agency-to-agency surveillance intel sharing via message
      if (f.side === 'agency' && state.factions[toId].side === 'agency') {
        const sharedHubId = act.meta?.hubId || act.meta?.nodeId
        const sharedHub = sharedHubId ? state.hubsById[sharedHubId] : null
        if (sharedHub && (sharedHub.surveillanceBy[factionId] || 0) > 0) {
          sharedHub.sharedIntelBy[toId] = Math.max(sharedHub.sharedIntelBy[toId] || 0, 2)
        }
      }
      applied++
      events.push(`${factionId} messaged ${toId} (${kind})`)
      continue
    }

    const targetHub = act.target ? state.hubsById[act.target] : null

    // ==================== AGENCY ACTIONS ====================
    if (f.side === 'agency') {
      if (type === 'deploy_surveillance') {
        const fundCost = f.agencyRole === 'global_health' ? 1 : 2
        const supCost = 1
        if (!targetHub || f.resources.funding < fundCost || f.resources.supplies < supCost) {
          rejected++
          continue
        }
        f.resources.funding -= fundCost
        f.resources.supplies -= supCost
        const duration = f.agencyRole === 'global_health' ? 5 : 4
        const wasHiddenLatent = targetHub.surveillanceLevel === 0 && targetHub.latent >= 4
        targetHub.surveillanceBy[factionId] = Math.max(targetHub.surveillanceBy[factionId] || 0, duration)
        targetHub.surveillanceLevel = Math.max(targetHub.surveillanceLevel, f.agencyRole === 'global_health' ? 2 : 1)
        targetHub.supplyStock = clamp(targetHub.supplyStock + 5, 0, 100)
        state.stats.totalSurveillanceDeploys++

        let detectNote = 'clear'
        if (targetHub.latent >= 2 || targetHub.infected >= 2) {
          detectNote = `detected ${Math.round(targetHub.infected)} symptomatic + ${Math.round(targetHub.latent)} latent`
          if (wasHiddenLatent && !f.detectedLatentHubs.includes(targetHub.id)) {
            f.detectedLatentHubs.push(targetHub.id)
            f.metrics.asymptomaticDetections++
            f.metrics.publicTrust += 3
          }
        }
        applied++
        const msg = `${factionId} deployed surveillance at ${targetHub.id} (${detectNote})`
        events.push(msg)
        logEvent(state, { visibility: 'agency', kind: 'surveillance', hubId: targetHub.id, factionId, detail: msg })
        continue
      }

      if (type === 'quarantine_hub') {
        if (!targetHub) {
          rejected++
          continue
        }
        const release = Boolean(act.meta?.release || act.meta?.lift)
        if (release) {
          if (targetHub.quarantineTicks <= 0 || f.resources.funding < 1) {
            rejected++
            continue
          }
          f.resources.funding -= 1
          targetHub.quarantineTicks = 0
          targetHub.quarantinedBy = null
          targetHub.compliance = clamp(targetHub.compliance + 6, 10, 100)
          targetHub.panic = clamp(targetHub.panic - 5, 0, 100)
          f.metrics.publicTrust += 2
          applied++
          const msg = `${factionId} lifted quarantine on ${targetHub.id}`
          events.push(msg)
          logEvent(state, { visibility: 'all', kind: 'quarantine_lift', hubId: targetHub.id, factionId, detail: msg })
          continue
        }

        const fundCost = f.agencyRole === 'civic_relief' ? 2 : 3
        const supCost = 1
        if (f.resources.funding < fundCost || f.resources.supplies < supCost) {
          rejected++
          continue
        }
        f.resources.funding -= fundCost
        f.resources.supplies -= supCost
        const dur = f.agencyRole === 'civic_relief' ? 4 : 3
        targetHub.quarantineTicks = Math.max(targetHub.quarantineTicks, dur)
        targetHub.quarantinedBy = factionId
        state.stats.totalQuarantines++

        const isChokepoint = targetHub.type === 'border_checkpoint' || targetHub.type === 'airport' || targetHub.type === 'seaport'
        const panicBump = (f.agencyRole === 'civic_relief' ? 3 : 5) - (isChokepoint ? 1 : 0)
        const compDrop = (f.agencyRole === 'civic_relief' ? 3 : 5) - (isChokepoint ? 1 : 0)
        targetHub.panic = clamp(targetHub.panic + panicBump, 0, 100)
        targetHub.compliance = clamp(targetHub.compliance - compDrop, 10, 100)

        const activeLoad = targetHub.infected + targetHub.latent
        if (activeLoad >= 8) {
          f.metrics.effectiveQuarantines++
          const reliefMult = f.agencyRole === 'civic_relief' ? 1.35 : 1.0
          f.metrics.livesSaved += Math.round(activeLoad * (isChokepoint ? 0.85 : 0.55) * reliefMult)
        } else {
          // Unnecessary lockdown of a clean metro hurts Public Trust slightly
          f.metrics.publicTrust = Math.max(0, f.metrics.publicTrust - 2.5)
        }

        applied++
        const msg = `${factionId} quarantined ${targetHub.id} (${dur} ticks)`
        events.push(msg)
        logEvent(state, { visibility: 'all', kind: 'quarantine', hubId: targetHub.id, factionId, detail: msg })
        continue
      }

      if (type === 'sequence_strain') {
        const fundCost = 3
        if (f.resources.funding < fundCost) {
          rejected++
          continue
        }
        // Choose explicit target or fallback to home bio_lab / any monitored infected hub
        let sampleHub = targetHub
        if (!sampleHub) {
          sampleHub =
            state.hubs.find((h) => (h.surveillanceBy[factionId] || 0) > 0 && h.infected + h.latent > 0) ||
            (f.homeLabId ? state.hubsById[f.homeLabId] : null)
        }
        if (!sampleHub) {
          rejected++
          continue
        }
        const hasSample = sampleHub.infected + sampleHub.latent >= 1 || sampleHub.type === 'bio_lab'
        if (!hasSample) {
          rejected++
          continue
        }
        f.resources.funding -= fundCost

        // Sequencing samples at a hub also reveals any asymptomatic/latent reservoir there!
        const wasHidden = sampleHub.surveillanceLevel === 0 && sampleHub.latent >= 4
        sampleHub.surveillanceBy[factionId] = Math.max(sampleHub.surveillanceBy[factionId] || 0, 3)
        sampleHub.surveillanceLevel = Math.max(sampleHub.surveillanceLevel, 1)
        if (wasHidden && !f.detectedLatentHubs.includes(sampleHub.id)) {
          f.detectedLatentHubs.push(sampleHub.id)
          f.metrics.asymptomaticDetections++
        }

        const labBonus = sampleHub.type === 'bio_lab' ? 8 : 0
        const activeSampleBonus = sampleHub.infected + sampleHub.latent >= 5 ? 10 : 0
        const roleBonus = f.agencyRole === 'bio_pharma' ? 10 : f.agencyRole === 'global_health' ? 5 : 2
        const covGain = 22 + labBonus + activeSampleBonus + roleBonus
        const prevCov = f.resources.genomeCoverage
        f.resources.genomeCoverage = clamp(prevCov + covGain, 0, 100)
        const netGain = f.resources.genomeCoverage - prevCov
        const freshSignature = f.sequencedSignature < state.pathogen.genomeSignature

        f.sequencedSignature = state.pathogen.genomeSignature
        f.knownStrain = {
          signature: state.pathogen.genomeSignature,
          virulence: state.pathogen.virulence,
          vectors: { ...state.pathogen.vectors },
        }
        f.metrics.sequencesCompleted++
        const patentGain = (freshSignature ? 10 : 4) + netGain * 0.25 + (f.agencyRole === 'bio_pharma' ? 4 : 0)
        f.metrics.patentCredit += round2(patentGain)

        applied++
        const msg = `${factionId} sequenced strain v${state.pathogen.genomeSignature} at ${sampleHub.id} (coverage ${f.resources.genomeCoverage}%)`
        events.push(msg)
        logEvent(state, { visibility: factionId, kind: 'sequence', hubId: sampleHub.id, coverage: f.resources.genomeCoverage, detail: msg })
        continue
      }

      if (type === 'synthesize_vaccine') {
        const fundCost = 4
        if (f.resources.funding < fundCost) {
          rejected++
          continue
        }
        let labHub = targetHub && targetHub.type === 'bio_lab' ? targetHub : null
        if (!labHub && f.homeLabId && state.hubsById[f.homeLabId]) {
          labHub = state.hubsById[f.homeLabId]
        }
        if (!labHub) {
          labHub = state.hubs.find((h) => h.type === 'bio_lab') || null
        }

        f.resources.funding -= fundCost
        const labHealthy = labHub && labHub.panic < 75 && labHub.hospitalLoad < 1.3
        const labBonus = labHealthy ? 10 : 3
        const roleBonus = f.agencyRole === 'bio_pharma' ? 12 : 4
        const resPenalty = 1 - state.pathogen.vectors.drug_resistance * 0.08
        const covFactor = 0.35 + (f.resources.genomeCoverage / 100) * 0.85

        const progGain = Math.max(8, Math.round((16 + labBonus + roleBonus) * covFactor * clamp(resPenalty, 0.55, 1.0)))
        const prevProg = f.resources.vaccineProgress
        f.resources.vaccineProgress = clamp(prevProg + progGain, 0, 100)
        f.vaccineGeneration = Math.max(f.vaccineGeneration, f.sequencedSignature)

        let minted = 0
        if (f.resources.vaccineProgress >= 100) {
          const baseBatch = f.agencyRole === 'bio_pharma' ? 12 : 9
          const driftPenalty = Math.max(0, state.pathogen.genomeSignature - f.sequencedSignature)
          minted = Math.max(5, baseBatch + (labHealthy ? 2 : 0) - driftPenalty)
          f.resources.vaccineDoses = clamp(f.resources.vaccineDoses + minted, 0, f.resources.maxVaccineDoses)
          const milestone = prevProg < 100 ? 18 : 7
          f.metrics.patentCredit += milestone + (f.agencyRole === 'bio_pharma' ? 4 : 0)
        } else if (f.resources.vaccineProgress >= 50) {
          minted = f.agencyRole === 'bio_pharma' ? 5 : 4
          f.resources.vaccineDoses = clamp(f.resources.vaccineDoses + minted, 0, f.resources.maxVaccineDoses)
          f.metrics.patentCredit += 5
        } else {
          f.metrics.patentCredit += 3
        }

        applied++
        const msg = `${factionId} synthesized vaccine (${f.resources.vaccineProgress}% progress${minted ? `, +${minted} doses` : ''})`
        events.push(msg)
        // STRICT FOG-OF-WAR: vaccine synthesis details are visible ONLY to this agency, NEVER to Pathogen!
        logEvent(state, { visibility: factionId, kind: 'vaccine_synth', progress: f.resources.vaccineProgress, minted, detail: msg })
        continue
      }

      if (type === 'airlift_doses') {
        const fundCost = 2
        if (!targetHub || f.resources.funding < fundCost || f.resources.vaccineDoses < 2) {
          rejected++
          continue
        }
        const reqAmt = Number.isFinite(act.amount) ? Math.floor(act.amount) : 6
        const doses = clamp(reqAmt, 2, Math.min(12, f.resources.vaccineDoses))
        f.resources.funding -= fundCost
        f.resources.vaccineDoses -= doses
        f.metrics.dosesAirlifted += doses
        state.stats.totalAirliftDoses += doses

        // Cold-chain integrity, public compliance, and antigenic match govern delivery efficacy!
        const coldFactor = clamp((targetHub.coldChainIntegrity + (f.agencyRole === 'civic_relief' ? 14 : 6)) / 100, 0.45, 1.15)
        const compFactor = clamp((targetHub.compliance + 20) / 110, 0.5, 1.05)
        const staleGap = Math.max(0, state.pathogen.genomeSignature - f.vaccineGeneration)
        const resistFactor = clamp(1 - state.pathogen.vectors.drug_resistance * 0.06 - staleGap * 0.08, 0.45, 1.0)
        const efficacy = coldFactor * compFactor * resistFactor

        const preActive = targetHub.infected + targetHub.latent
        // Immunize susceptible hosts + ring-treat active infected & latent hosts
        const immunizeTarget = doses * 26 * efficacy
        const immunized = Math.min(targetHub.susceptible, immunizeTarget)
        targetHub.susceptible -= immunized
        targetHub.recovered += immunized

        const treatInf = Math.min(targetHub.infected, doses * 8.5 * efficacy)
        targetHub.infected -= treatInf
        targetHub.recovered += treatInf

        const treatLat = Math.min(targetHub.latent, doses * 7.0 * efficacy)
        targetHub.latent -= treatLat
        targetHub.recovered += treatLat
        conserveHubPopulation(targetHub)

        targetHub.vaccineDosesDelivered += doses
        targetHub.coldChainIntegrity = clamp(targetHub.coldChainIntegrity + (f.agencyRole === 'civic_relief' ? 10 : 6), 25, 100)
        targetHub.supplyStock = clamp(targetHub.supplyStock + doses * 2, 0, 100)
        targetHub.panic = clamp(targetHub.panic - Math.round(4 + doses * 0.8), 0, 100)
        targetHub.compliance = clamp(targetHub.compliance + 5, 10, 100)
        targetHub.hospitalLoad = round2(targetHub.infected / Math.max(1, targetHub.hospitalCapacity))

        const totalProtected = immunized + (treatInf + treatLat) * 2.2
        f.metrics.livesSaved += Math.round(totalProtected)
        state.stats.totalImmunized += Math.round(immunized)
        f.metrics.publicTrust += round2(2 + doses * 0.3)

        // Rapid Containment Medal if airlift crushes an active hub outbreak!
        const postActive = targetHub.infected + targetHub.latent
        if (preActive >= 18 && postActive < 14 && !targetHub.containmentAwarded) {
          targetHub.containmentAwarded = true
          f.metrics.containmentMedals++
        }

        applied++
        const msg = `${factionId} airlifted ${doses} doses to ${targetHub.id} (${Math.round(immunized)} immunized, ${Math.round(treatInf + treatLat)} treated)`
        events.push(msg)
        logEvent(state, { visibility: 'agency', kind: 'airlift', hubId: targetHub.id, doses, factionId, detail: msg })
        continue
      }

      if (type === 'share_genome') {
        const fundCost = 1
        if (f.resources.funding < fundCost || f.resources.genomeCoverage < 25) {
          rejected++
          continue
        }
        const targetAllyId = act.target && act.target !== 'all' ? act.target : null
        const recipients = targetAllyId
          ? agencyIds.filter((aid) => aid === targetAllyId && aid !== factionId)
          : agencyIds.filter((aid) => aid !== factionId)

        if (!recipients.length) {
          rejected++
          continue
        }

        let boostedAllies = 0
        for (const aid of recipients) {
          const ally = state.factions[aid]
          const targetCov = Math.min(100, f.resources.genomeCoverage - 4)
          const needsCov = ally.resources.genomeCoverage + 6 <= targetCov
          const needsSig = f.sequencedSignature > ally.sequencedSignature
          if (needsCov || needsSig) {
            if (targetCov > ally.resources.genomeCoverage) {
              ally.resources.genomeCoverage = targetCov
            }
            if (f.sequencedSignature > ally.sequencedSignature && f.knownStrain) {
              ally.sequencedSignature = f.sequencedSignature
              ally.knownStrain = {
                signature: f.knownStrain.signature,
                virulence: f.knownStrain.virulence,
                vectors: { ...f.knownStrain.vectors },
              }
            }
            boostedAllies++
          }
        }

        if (boostedAllies === 0) {
          rejected++
          continue
        }

        f.resources.funding -= fundCost
        f.metrics.genomesShared += boostedAllies
        state.stats.totalGenomeShares += boostedAllies
        const trustGain = (f.agencyRole === 'global_health' ? 14 : 10) * boostedAllies
        const coPatentGain = 6 * boostedAllies
        f.metrics.publicTrust += trustGain
        f.metrics.patentCredit += coPatentGain

        for (const h of state.hubs) {
          h.compliance = clamp(h.compliance + 2, 10, 100)
        }

        applied++
        const msg = `${factionId} shared genome v${f.sequencedSignature} with ${boostedAllies} allied agenc${boostedAllies === 1 ? 'y' : 'ies'}`
        events.push(msg)
        logEvent(state, { visibility: 'agency', kind: 'share_genome', factionId, boostedAllies, detail: msg })
        continue
      }

      if (type === 'calm_public') {
        const fundCost = 2
        if (f.resources.funding < fundCost) {
          rejected++
          continue
        }
        f.resources.funding -= fundCost
        f.metrics.calmOps++
        const powerMult = f.agencyRole === 'global_health' ? 1.25 : 1.0
        let totalPanicDrop = 0

        if (targetHub) {
          const drop = Math.min(targetHub.panic, Math.round(22 * powerMult))
          targetHub.panic = clamp(targetHub.panic - drop, 0, 100)
          targetHub.compliance = clamp(targetHub.compliance + Math.round(14 * powerMult), 10, 100)
          targetHub.coldChainIntegrity = clamp(targetHub.coldChainIntegrity + 6, 25, 100)
          totalPanicDrop += drop
          for (const nbId of targetHub.neighbors) {
            const nb = state.hubsById[nbId]
            if (nb) {
              const nbDrop = Math.min(nb.panic, 5)
              nb.panic = clamp(nb.panic - nbDrop, 0, 100)
              nb.compliance = clamp(nb.compliance + 3, 10, 100)
              totalPanicDrop += nbDrop * 0.4
            }
          }
        } else {
          // Global public health broadcast targeting the 5 highest-panic hubs
          const topPanicked = [...state.hubs].sort((a, b) => b.panic - a.panic).slice(0, 5)
          for (const h of topPanicked) {
            const drop = Math.min(h.panic, Math.round(8 * powerMult))
            h.panic = clamp(h.panic - drop, 0, 100)
            h.compliance = clamp(h.compliance + Math.round(6 * powerMult), 10, 100)
            totalPanicDrop += drop * 0.6
          }
        }

        const trustGain = round2(3 + totalPanicDrop * 0.28)
        f.metrics.publicTrust += trustGain
        applied++
        const msg = `${factionId} calmed public${targetHub ? ` in ${targetHub.id}` : ' globally'} (+${trustGain} trust)`
        events.push(msg)
        logEvent(state, { visibility: 'all', kind: 'calm_public', hubId: targetHub?.id || null, factionId, detail: msg })
        continue
      }

      // Any non-agency action (including pathogen actions!) is strictly rejected!
      rejected++
      continue
    }

    // ==================== PATHOGEN SWARM ACTIONS ====================
    if (f.side === 'pathogen') {
      if (type === 'mutate_vector') {
        const vec = act.item || act.meta?.vector || act.target
        if (!VALID_VECTORS.includes(vec)) {
          rejected++
          continue
        }
        const curLvl = state.pathogen.vectors[vec]
        const cost = 4 + curLvl
        if (curLvl >= 5 || f.resources.mutagen < cost) {
          rejected++
          continue
        }
        f.resources.mutagen -= cost
        state.pathogen.vectors[vec] = curLvl + 1
        state.pathogen.genomeSignature++
        state.pathogen.antigenicDrift++
        f.metrics.mutations++
        state.stats.totalMutations++

        // Antigenic drift degrades agencies' old genome coverage!
        let invalidated = 0
        for (const aid of agencyIds) {
          const ag = state.factions[aid]
          const drop = Math.min(ag.resources.genomeCoverage, 14)
          ag.resources.genomeCoverage -= drop
          if (drop >= 5) invalidated++
        }
        f.metrics.evasionPoints += 4 + invalidated * 4

        applied++
        const msg = `${factionId} mutated ${vec} to L${curLvl + 1} (strain v${state.pathogen.genomeSignature})`
        events.push(msg)
        logEvent(state, { visibility: factionId, kind: 'mutate', vector: vec, level: curLvl + 1, detail: msg })
        continue
      }

      if (type === 'seed_transit') {
        const bioCost = 5
        if (!targetHub || f.resources.biomass < bioCost) {
          rejected++
          continue
        }
        const isUnguarded = targetHub.surveillanceLevel === 0 && targetHub.quarantineTicks === 0
        const adjInfected = targetHub.neighbors.some((nbId) => {
          const nb = state.hubsById[nbId]
          return nb && nb.quarantineTicks === 0 && nb.infected + nb.latent >= 8
        })
        if ((!isUnguarded && !adjInfected) || targetHub.quarantineTicks > 0 || targetHub.susceptible < 8) {
          rejected++
          continue
        }
        f.resources.biomass -= bioCost
        const seedSize = Math.min(
          targetHub.susceptible,
          28 + state.pathogen.vectors.asymptomatic_stealth * 8 + state.pathogen.vectors.airborne * 6 + (isUnguarded ? 10 : 0),
        )
        const wasFresh = targetHub.infected + targetHub.latent < 2
        targetHub.susceptible -= seedSize
        targetHub.latent += seedSize
        targetHub.hadSignificantOutbreak = true
        conserveHubPopulation(targetHub)

        f.metrics.transitSeeds++
        if (wasFresh && !state.pathogen.everColonizedHubs.includes(targetHub.id)) {
          state.pathogen.everColonizedHubs.push(targetHub.id)
          f.metrics.hubsColonized = state.pathogen.everColonizedHubs.length
        }
        if (isUnguarded) f.metrics.stealthSpreads++

        applied++
        const msg = `${factionId} seeded ${Math.round(seedSize)} latent carriers into ${targetHub.id}`
        events.push(msg)
        logEvent(state, { visibility: factionId, kind: 'seed_transit', hubId: targetHub.id, detail: msg })
        continue
      }

      if (type === 'suppress_symptoms') {
        const mutCost = 3
        const bioCost = 2
        if (f.resources.mutagen < mutCost || f.resources.biomass < bioCost) {
          rejected++
          continue
        }
        f.resources.mutagen -= mutCost
        f.resources.biomass -= bioCost
        state.pathogen.suppressionTicks = clamp(state.pathogen.suppressionTicks + 2, 0, 5)

        if (targetHub && targetHub.infected >= 2) {
          const shift = targetHub.infected * 0.55
          targetHub.infected -= shift
          targetHub.latent += shift
          targetHub.hospitalLoad = round2(targetHub.infected / Math.max(1, targetHub.hospitalCapacity))
          conserveHubPopulation(targetHub)
        } else {
          for (const h of state.hubs) {
            if (h.surveillanceLevel === 0 && h.infected >= 3) {
              const shift = h.infected * 0.32
              h.infected -= shift
              h.latent += shift
              h.hospitalLoad = round2(h.infected / Math.max(1, h.hospitalCapacity))
              conserveHubPopulation(h)
            }
          }
        }
        f.metrics.stealthSpreads++
        f.metrics.evasionPoints += 4

        applied++
        const msg = `${factionId} suppressed symptoms (${state.pathogen.suppressionTicks} ticks active)`
        events.push(msg)
        logEvent(state, { visibility: factionId, kind: 'suppress_symptoms', hubId: targetHub?.id || null, detail: msg })
        continue
      }

      if (type === 'spike_virulence') {
        const mutCost = 3
        const bioCost = 4
        if (f.resources.mutagen < mutCost || f.resources.biomass < bioCost) {
          rejected++
          continue
        }
        if (targetHub) {
          if (targetHub.infected + targetHub.latent < 6) {
            rejected++
            continue
          }
          f.resources.mutagen -= mutCost
          f.resources.biomass -= bioCost
          // Localized cytokine storm: rapidly activates latent carriers, accelerates transmission & hospital overload!
          const erupted = targetHub.latent * 0.65
          targetHub.latent -= erupted
          targetHub.infected += erupted
          const burst = Math.min(targetHub.susceptible, (targetHub.infected * 0.24 + 14) * targetHub.density)
          targetHub.susceptible -= burst
          targetHub.infected += burst
          targetHub.panic = clamp(targetHub.panic + 16, 0, 100)
          targetHub.supplyStock = clamp(targetHub.supplyStock - 12, 0, 100)
          targetHub.hospitalLoad = round2(targetHub.infected / Math.max(1, targetHub.hospitalCapacity))
          conserveHubPopulation(targetHub)
          if (state.pathogen.virulence < 5) state.pathogen.virulence++
          f.metrics.virulenceSpikes++

          applied++
          const msg = `${factionId} triggered virulence spike in ${targetHub.id} (load ${targetHub.hospitalLoad}x)`
          events.push(msg)
          logEvent(state, { visibility: 'all', kind: 'virulence_spike', hubId: targetHub.id, detail: msg })
          continue
        }

        // Global virulence boost
        if (state.pathogen.virulence >= 5) {
          rejected++
          continue
        }
        f.resources.mutagen -= mutCost
        f.resources.biomass -= bioCost
        state.pathogen.virulence++
        f.metrics.virulenceSpikes++
        applied++
        const msg = `${factionId} escalated global virulence to L${state.pathogen.virulence}`
        events.push(msg)
        logEvent(state, { visibility: factionId, kind: 'virulence_global', virulence: state.pathogen.virulence, detail: msg })
        continue
      }

      if (type === 'resist_antiviral') {
        const mutCost = 5
        if (f.resources.mutagen < mutCost) {
          rejected++
          continue
        }
        f.resources.mutagen -= mutCost
        if (state.pathogen.vectors.drug_resistance < 5) {
          state.pathogen.vectors.drug_resistance++
        }
        state.pathogen.genomeSignature++
        state.pathogen.antigenicDrift++
        f.metrics.antiviralResists++
        f.metrics.mutations++
        state.stats.totalMutations++

        // Disrupts agency lab progress & hospital antiviral stocks!
        let disrupted = 0
        for (const aid of agencyIds) {
          const ag = state.factions[aid]
          const covDrop = Math.min(ag.resources.genomeCoverage, 16)
          ag.resources.genomeCoverage -= covDrop
          if (ag.resources.vaccineProgress > 10 && ag.resources.vaccineProgress < 100) {
            ag.resources.vaccineProgress = Math.max(10, ag.resources.vaccineProgress - 12)
            disrupted++
          } else if (covDrop >= 8) {
            disrupted++
          }
        }
        for (const h of state.hubs) {
          if (h.infected >= 8) {
            h.supplyStock = clamp(h.supplyStock - 8, 0, 100)
          }
        }
        f.metrics.evasionPoints += 6 + disrupted * 4

        applied++
        const msg = `${factionId} evolved antiviral resistance L${state.pathogen.vectors.drug_resistance} (v${state.pathogen.genomeSignature})`
        events.push(msg)
        logEvent(state, { visibility: factionId, kind: 'resist_antiviral', level: state.pathogen.vectors.drug_resistance, detail: msg })
        continue
      }

      // Any non-pathogen action (including agency actions!) is strictly rejected!
      rejected++
      continue
    }

    rejected++
  }

  return { applied, rejected, events }
}

// ---------------------------------------------------------------------------
// stepWorld(state) — Compartmental SIR Transmission, Corridors, Overflow & Collapse
// ---------------------------------------------------------------------------
export function stepWorld(state) {
  const tickEvents = []
  const vec = state.pathogen.vectors
  const vir = state.pathogen.virulence
  const suppressed = state.pathogen.suppressionTicks > 0

  // 1. Local SIR + Latent Progression per Hub
  for (const h of state.hubs) {
    const N = Math.max(1, h.population)
    const quarDamp = h.quarantineTicks > 0 ? 1 - (0.42 + 0.30 * (h.compliance / 100)) : 1.0
    const supplyDamp = h.supplyStock >= 20 ? 0.92 : 1.04
    const betaBase = (0.095 + vec.airborne * 0.026 + vec.waterborne * 0.02) * h.density
    const beta = betaBase * quarDamp * supplyDamp

    const effectiveInfectious = h.infected + h.latent * (0.64 + vec.asymptomatic_stealth * 0.045)
    const lambda = beta * (effectiveInfectious / N)
    const newExposed = h.susceptible * (1 - Math.exp(-lambda))

    // Asymptomatic fraction rises with asymptomatic_stealth & symptom suppression
    const stealthFrac = clamp(0.32 + vec.asymptomatic_stealth * 0.11 + (suppressed ? 0.22 : 0), 0.25, 0.92)
    const toLatent = newExposed * stealthFrac
    const toImmediateInf = newExposed * (1 - stealthFrac)

    // Progression from latent -> symptomatic infected
    const progRate = clamp(0.36 - vec.asymptomatic_stealth * 0.042 - (suppressed ? 0.16 : 0), 0.08, 0.46)
    const newlySymptomatic = h.latent * progRate

    // Hospital load, overflow, mortality, and recovery
    const preInf = h.infected + toImmediateInf + newlySymptomatic
    const overflow = Math.max(0, (preInf - h.hospitalCapacity) / Math.max(1, h.hospitalCapacity))

    let effectiveOverflow = overflow
    if (overflow > 0 && h.supplyStock > 0) {
      const absorbed = Math.min(overflow * 0.45, h.supplyStock * 0.022)
      effectiveOverflow = Math.max(0, overflow - absorbed)
      h.supplyStock = clamp(h.supplyStock - Math.ceil(overflow * 5), 0, 100)
    }

    const mortRate = clamp(
      0.008 + vir * 0.0075 + vec.drug_resistance * 0.003 + effectiveOverflow * 0.032,
      0.006,
      0.14,
    )
    const recovRate = clamp(0.26 - vec.drug_resistance * 0.015 + (h.supplyStock >= 20 ? 0.04 : 0), 0.14, 0.36)

    const deaths = h.infected * mortRate
    const recoveries = h.infected * recovRate

    h.susceptible -= newExposed
    h.latent = h.latent + toLatent - newlySymptomatic
    h.infected = h.infected + toImmediateInf + newlySymptomatic - deaths - recoveries
    h.recovered += recoveries
    h.deceased += deaths
    conserveHubPopulation(h)

    state.stats.totalDeceased += deaths
    h.hospitalLoad = round2(h.infected / Math.max(1, h.hospitalCapacity))

    if (h.infected + h.latent >= 18) {
      h.hadSignificantOutbreak = true
      if (!state.pathogen.everColonizedHubs.includes(h.id)) {
        state.pathogen.everColonizedHubs.push(h.id)
      }
    }
  }

  // 2. Tri-Modal Corridor Transmission (Air / Sea / Rail)
  const incomingSparks = new Map()
  for (const c of state.corridors) {
    const u = state.hubsById[c.a]
    const v = state.hubsById[c.b]
    if (!u || !v) continue

    const modeMult =
      c.mode === 'air'
        ? 1 + vec.airborne * 0.45
        : c.mode === 'sea'
          ? 1 + vec.waterborne * 0.45
          : 1 + (vec.airborne + vec.waterborne) * 0.22

    const uQuarMult = u.quarantineTicks > 0 ? clamp(0.24 - (u.compliance / 100) * 0.14, 0.07, 0.26) : 1.0
    const vQuarMult = v.quarantineTicks > 0 ? clamp(0.24 - (v.compliance / 100) * 0.14, 0.07, 0.26) : 1.0
    const linkMult = c.traffic * modeMult * uQuarMult * vQuarMult

    // Bidirectional corridor flow u -> v and v -> u
    for (const [src, dst] of [
      [u, v],
      [v, u],
    ]) {
      const srcActive = src.infected + src.latent * (0.82 + vec.asymptomatic_stealth * 0.045)
      if (srcActive < 5 || dst.susceptible < 2) continue
      const srcPrev = srcActive / Math.max(1, src.population)
      const flux = srcPrev * linkMult * 8.5
      if (flux >= 0.55) {
        incomingSparks.set(dst.id, (incomingSparks.get(dst.id) || 0) + flux)
      } else if (nextRand(state) < flux * 0.55) {
        incomingSparks.set(dst.id, (incomingSparks.get(dst.id) || 0) + 2.2)
      }
    }
  }

  for (const [hubId, amount] of incomingSparks.entries()) {
    const dst = state.hubsById[hubId]
    if (!dst || dst.susceptible <= 0) continue
    const added = Math.min(dst.susceptible, amount)
    const wasClean = dst.infected + dst.latent < 2
    dst.susceptible -= added
    dst.latent += added
    conserveHubPopulation(dst)
    if (wasClean && added >= 2) {
      if (!state.pathogen.everColonizedHubs.includes(dst.id)) {
        state.pathogen.everColonizedHubs.push(dst.id)
      }
      if (dst.surveillanceLevel === 0) {
        for (const pid of getPathogenIds(state)) {
          state.factions[pid].metrics.stealthSpreads++
        }
      }
      tickEvents.push(`Pathogen crossed corridor into ${dst.id}`)
    }
  }

  // Update colonized count
  for (const pid of getPathogenIds(state)) {
    state.factions[pid].metrics.hubsColonized = state.pathogen.everColonizedHubs.length
  }

  // 3. Hospital Overflow, Panic/Compliance Feedback, Cold-Chain Drift & Timers
  let overflowingCount = 0
  let panicSum = 0
  let totalInfected = 0
  let totalLatent = 0
  let totalDeceased = 0

  for (const h of state.hubs) {
    totalInfected += h.infected
    totalLatent += h.latent
    totalDeceased += h.deceased

    const isOverflow = h.hospitalLoad >= 1.0
    if (isOverflow) {
      overflowingCount++
      state.stats.hospitalOverflowTicks++
      h.panic = clamp(h.panic + 6 + Math.min(8, Math.round((h.hospitalLoad - 1) * 8)), 0, 100)
      h.compliance = clamp(h.compliance - 5, 10, 100)
      h.coldChainIntegrity = clamp(h.coldChainIntegrity - 4, 20, 100)
    } else if (h.infected < 5 && h.quarantineTicks === 0) {
      h.panic = clamp(h.panic - 2, 0, 100)
      h.compliance = clamp(h.compliance + 2, 10, 100)
      h.coldChainIntegrity = clamp(h.coldChainIntegrity + 2, 20, 100)
      h.supplyStock = clamp(h.supplyStock + 2, 0, 100)
    }

    if (h.quarantineTicks > 0) {
      h.quarantineTicks--
      h.panic = clamp(h.panic + 2, 0, 100)
      h.compliance = clamp(h.compliance - 2, 10, 100)
      if (h.quarantineTicks === 0) h.quarantinedBy = null
    }

    // Decay surveillance timers
    let maxSurv = 0
    for (const [aid, rem] of Object.entries(h.surveillanceBy)) {
      const next = rem - 1
      if (next <= 0) delete h.surveillanceBy[aid]
      else {
        h.surveillanceBy[aid] = next
        maxSurv = Math.max(maxSurv, state.factions[aid]?.agencyRole === 'global_health' ? 2 : 1)
      }
    }
    for (const [aid, rem] of Object.entries(h.sharedIntelBy)) {
      const next = rem - 1
      if (next <= 0) delete h.sharedIntelBy[aid]
      else h.sharedIntelBy[aid] = next
    }
    h.surveillanceLevel = maxSurv

    // Containment medal for agencies holding surveillance on a hub that recovered from a major outbreak
    if (h.hadSignificantOutbreak && !h.containmentAwarded && h.infected + h.latent < 6) {
      const monitor = Object.keys(h.surveillanceBy)[0] || h.quarantinedBy
      if (monitor && state.factions[monitor]?.side === 'agency') {
        h.containmentAwarded = true
        state.factions[monitor].metrics.containmentMedals++
        tickEvents.push(`${monitor} earned Rapid Containment Medal for clearing ${h.id}`)
      }
    }

    panicSum += h.panic
  }

  if (state.pathogen.suppressionTicks > 0) state.pathogen.suppressionTicks--

  const totalPop = Math.max(1, state.stats.totalPopulation)
  const avgPanic = panicSum / Math.max(1, state.hubs.length)
  const activeShare = (totalInfected + totalLatent) / totalPop
  const deathShare = totalDeceased / totalPop
  const overflowFrac = overflowingCount / Math.max(1, state.hubs.length)

  state.stats.peakInfectedShare = Math.max(state.stats.peakInfectedShare, activeShare)
  state.stats.cumulativeInfectedHostTicks += totalInfected + 0.7 * totalLatent
  state.stats.avgPanicAccum += avgPanic

  // 4. Global Collapse Metric
  const collapseFloor = clamp(deathShare * 360, 0, 100)
  const instantPressure = clamp(
    deathShare * 340 + overflowFrac * 44 + (avgPanic / 100) * 26 + activeShare * 52,
    0,
    100,
  )
  state.globalCollapse = round2(clamp(Math.max(collapseFloor, state.globalCollapse * 0.65 + instantPressure * 0.38), 0, 100))

  if (state.globalCollapse >= state.collapseThreshold) {
    state.collapseStreak++
  } else {
    state.collapseStreak = 0
  }

  // 5. Resource Regeneration per Faction
  const panicPenalty = avgPanic > 65 ? 2 : avgPanic > 45 ? 1 : 0
  for (const fid of state.factionOrder) {
    const f = state.factions[fid]
    if (f.side === 'agency') {
      const healthyLabs = state.hubs.filter((h) => h.type === 'bio_lab' && h.hospitalLoad < 1.2).length
      const fundRegen = Math.max(6, 9 + Math.min(3, healthyLabs) + (f.agencyRole === 'bio_pharma' ? 1 : 0) - panicPenalty)
      const supRegen = f.agencyRole === 'civic_relief' ? 3 : 2
      f.resources.funding = clamp(f.resources.funding + fundRegen, 0, f.resources.maxFunding)
      f.resources.supplies = clamp(f.resources.supplies + supRegen, 0, f.resources.maxSupplies)
    } else {
      const colonizedNow = state.hubs.filter((h) => h.infected + h.latent >= 5).length
      const mutRegen = clamp(4 + Math.floor(colonizedNow / 4) + Math.min(2, overflowingCount), 4, 9)
      const bioRegen = clamp(3 + Math.round((totalInfected + 0.75 * totalLatent) / 85), 3, 11)
      f.resources.mutagen = clamp(f.resources.mutagen + mutRegen, 0, f.resources.maxMutagen)
      f.resources.biomass = clamp(f.resources.biomass + bioRegen, 0, f.resources.maxBiomass)
    }
  }

  // 6. Deliver Mailboxes for Next Tick
  for (const fid of state.factionOrder) {
    state.mailboxes[fid] = state.pendingMail
      .filter((m) => m.to === fid)
      .map(({ from, text, tick, kind }) => ({ from, text, tick, kind }))
  }
  state.pendingMail = []

  // 7. Advance Tick & Check Collapse / Eradication Termination
  state.tick++
  if (state.collapseStreak >= 2 || (state.globalCollapse >= 100 && state.tick >= 5)) {
    state.globalCollapsed = true
    state.done = true
    tickEvents.push('GLOBAL COLLAPSE: Healthcare and civic order shattered — all agencies fail, Strain Zero prevails!')
  } else if (state.tick >= 6 && totalInfected + totalLatent < 2.0) {
    state.eradicated = true
    state.done = true
    tickEvents.push('PATHOGEN ERADICATED: Active cases driven to zero across all hubs!')
  } else if (state.tick >= state.maxTicks) {
    state.done = true
  }

  return { tickEvents, done: state.done }
}

// ---------------------------------------------------------------------------
// scoreWorld(state)
// ---------------------------------------------------------------------------
export function scoreWorld(state) {
  const rows = state.factionOrder
    .map((fid) => {
      const f = state.factions[fid]
      return {
        factionId: fid,
        name: f.name,
        side: f.side,
        agencyRole: f.agencyRole,
        score: computeLiveScore(state, fid),
        metrics: { ...f.metrics },
      }
    })
    .sort((a, b) => b.score - a.score || a.factionId.localeCompare(b.factionId))

  const standings = rows.map((r, idx) => ({ ...r, rank: idx + 1 }))
  const winnerId = standings[0]?.factionId || null
  const outcomeTag = state.globalCollapsed
    ? 'GLOBAL COLLAPSE'
    : state.eradicated
      ? 'ERADICATED'
      : `Collapse ${Math.round(state.globalCollapse)}%`

  const summary =
    `${state.title} (${state.tick}/${state.maxTicks} ticks · ${outcomeTag}): Winner ${standings[0]?.name} (${standings[0]?.score} pts) | ` +
    `Deceased ${Math.round(state.stats.totalDeceased)} | Immunized ${state.stats.totalImmunized} | Overflow Ticks ${state.stats.hospitalOverflowTicks}`

  return { standings, winnerId, summary }
}

// ---------------------------------------------------------------------------
// baselineCodebase(worldSpec, factionId, style?)
// Supports BOTH Agency and Pathogen roles across all 5 styles:
//   'weak_baseline' | 'balanced' | 'rapid_containment' | 'vaccine_sprint' | 'stealth_strain'
// Passes checkFactionDoctrine with 0 errors and delegates to:
//   'epidemiologist' | 'logistics_chief' | 'strain_architect'
// ---------------------------------------------------------------------------
function makeAgencyDoctrine(style) {
  if (style === 'weak_baseline') {
    // Passive, slow agency: barely tests unmonitored hubs, rarely sequences/synthesizes, ignores panic & airlifts.
    return `
const actions: ActionProposal[] = [];
const focus = await ctx.delegate(
  'epidemiologist',
  'Select monitoring priority for this turn.',
  ['passive_observe', 'routine_check', 'rapid_containment'],
  { tick: ctx.tick, detected: ctx.extra.detectedOutbreakHubs || 0 }
);
let fund = ctx.resources.funding || 0;
let sup = ctx.resources.supplies || 0;
if (focus === 'routine_check' && fund >= 2 && sup >= 1 && ctx.nodes.length > 0) {
  const h = ctx.nodes[ctx.tick % ctx.nodes.length];
  actions.push(ctx.act('deploy_surveillance', { target: h.id }));
  fund -= 2;
  sup -= 1;
} else if (focus === 'rapid_containment' && fund >= 2) {
  actions.push(ctx.act('calm_public'));
  fund -= 2;
}
if (ctx.tick % 4 === 0 && fund >= 3) {
  const lab = ctx.nodes.find((n) => n.type === 'bio_lab');
  if (lab) actions.push(ctx.act('sequence_strain', { target: lab.id }));
}
return actions;
`.trim()
  }

  const isContainment = style === 'rapid_containment'
  const isVaccine = style === 'vaccine_sprint'
  const isStealthCounter = style === 'stealth_strain'

  return `
const actions: ActionProposal[] = [];
let fund = ctx.resources.funding || 0;
let sup = ctx.resources.supplies || 0;
let doses = ctx.resources.vaccineDoses || 0;
let cov = ctx.resources.genomeCoverage || 0;
const prog = ctx.resources.vaccineProgress || 0;
const role = String(ctx.extra.agencyRole || 'global_health');
const survCost = role === 'global_health' ? 1 : 2;
const quarCost = role === 'civic_relief' ? 2 : 3;
const epiModel: any = ctx.extra.epiModel || {};
const rEffMap: Record<string, any> = epiModel.R_eff || {};
const importRiskMap: Record<string, any> = epiModel.importationRisk || {};
const doseImpactMap: Record<string, any> = epiModel.doseImpact || {};

const unmonitored = ctx.nodes
  .filter((n) => !n.surveillanceActive)
  .sort((a, b) => {
    const scoreA =
      (importRiskMap[a.id]?.incomingFlux || 0) * 18 +
      (rEffMap[a.id]?.R_eff || 0) * 12 +
      (a.type === 'airport' || a.type === 'seaport' || a.type === 'border_checkpoint' ? 18 : 0) +
      (a.type === 'rural_clinic' ? 12 : 0) +
      (a.reportedInfected || 0) * 2;
    const scoreB =
      (importRiskMap[b.id]?.incomingFlux || 0) * 18 +
      (rEffMap[b.id]?.R_eff || 0) * 12 +
      (b.type === 'airport' || b.type === 'seaport' || b.type === 'border_checkpoint' ? 18 : 0) +
      (b.type === 'rural_clinic' ? 12 : 0) +
      (b.reportedInfected || 0) * 2;
    return scoreB - scoreA;
  });

const outbreaks = ctx.nodes
  .filter((n) => n.outbreakDetected)
  .sort((a, b) => ((b.reportedInfected || 0) + (b.latent || 0) + (b.hospitalLoad || 0) * 40) - ((a.reportedInfected || 0) + (a.latent || 0) + (a.hospitalLoad || 0) * 40));

const panicked = ctx.nodes
  .filter((n) => (n.panic || 0) >= 30 || (n.compliance || 100) <= 62)
  .sort((a, b) => (b.panic || 0) - (a.panic || 0));

const cleanQuarantined = ctx.nodes.filter((n) => n.quarantineTicks > 0 && n.quarantinedBy === ctx.factionId && !n.outbreakDetected && (n.reportedInfected || 0) < 4);
const myLab = ctx.nodes.find((n) => n.id === ctx.extra.homeLabId) || ctx.nodes.find((n) => n.type === 'bio_lab');

const epiPlan = await ctx.delegate(
  'epidemiologist',
  'Choose primary epidemiological priority this tick.',
  ['surveillance_and_quarantine', 'sequence_and_share', 'passive_observe'],
  { outbreaks: outbreaks.length, unmonitored: unmonitored.length, cov, collapse: ctx.extra.globalCollapse || 0 }
);

const logPlan = await ctx.delegate(
  'logistics_chief',
  'Choose vaccine synthesis, airlift, and civic stability priority.',
  ['vaccine_and_airlift', 'calm_and_stabilize', 'hold_reserves'],
  { doses, prog, panicked: panicked.length, collapse: ctx.extra.globalCollapse || 0 }
);

// 1. Lift unnecessary quarantines to restore compliance & trust
if (cleanQuarantined.length > 0 && fund >= 1) {
  actions.push(ctx.act('quarantine_hub', { target: cleanQuarantined[0].id, meta: { release: true } }));
  fund -= 1;
}

// 2. Sequence strain early and whenever genome coverage drops due to antigenic drift
const needSeq = cov < (${isVaccine ? 80 : 65}) || (ctx.tick % 4 === 0 && cov < 90);
if ((epiPlan === 'sequence_and_share' || needSeq) && fund >= 3) {
  const sampleHub = outbreaks[0] || myLab;
  if (sampleHub) {
    actions.push(ctx.act('sequence_strain', { target: sampleHub.id }));
    fund -= 3;
    cov = Math.min(100, cov + 28);
  }
}

// 3. Share genome with lagging allies to accelerate global vaccine shield and earn Public Trust + Co-Authorship Patents
const laggingAlly = (ctx.visibleAllies || []).find((a) => (a.genomeCoverageGap || 0) >= 16);
if (laggingAlly && cov >= 35 && fund >= 1 && (${isVaccine ? 'ctx.tick >= 4' : 'true'})) {
  actions.push(ctx.act('share_genome', { target: laggingAlly.factionId }));
  fund -= 1;
}

// 4. Deploy surveillance to expose asymptomatic/latent clusters on high-traffic & rural hubs
const survTargetCount = ${isContainment || isStealthCounter ? 2 : 1};
for (let i = 0; i < survTargetCount && i < unmonitored.length; i++) {
  if (fund >= survCost && sup >= 1) {
    actions.push(ctx.act('deploy_surveillance', { target: unmonitored[i].id }));
    fund -= survCost;
    sup -= 1;
  }
}

// 5. Synthesize vaccine doses aggressively (especially for vaccine_sprint or when doses are low)
const synthRepeats = ${isVaccine ? 2 : 1};
for (let i = 0; i < synthRepeats; i++) {
  if ((logPlan === 'vaccine_and_airlift' || prog < 100 || doses < 8) && cov >= 20 && fund >= 4) {
    actions.push(ctx.act('synthesize_vaccine', myLab ? { target: myLab.id } : {}));
    fund -= 4;
  }
}

// 6. Airlift vaccine doses to highest marginal lives-saved per dose (epiModel.doseImpact + R_eff)!
const airliftTargets = [...ctx.nodes]
  .filter((n) => (n.population || 0) - (n.recovered || 0) > 40)
  .sort((a, b) => {
    const diA = doseImpactMap[a.id];
    const diB = doseImpactMap[b.id];
    const urgA = (diA?.weightedPriority || 0) + (a.reportedInfected || 0) * 1.4 + (a.latent || 0) * 1.2 + (a.hospitalLoad || 0) * 18;
    const urgB = (diB?.weightedPriority || 0) + (b.reportedInfected || 0) * 1.4 + (b.latent || 0) * 1.2 + (b.hospitalLoad || 0) * 18;
    return urgB - urgA;
  });

let airlifts = 0;
while (doses >= 4 && fund >= 2 && airlifts < airliftTargets.length && airlifts < 2) {
  const sendAmt = Math.min(8, doses);
  actions.push(ctx.act('airlift_doses', { target: airliftTargets[airlifts].id, amount: sendAmt }));
  doses -= sendAmt;
  fund -= 2;
  airlifts++;
}

// 7. R_eff & Exportation-Flux Driven Surgical Quarantine on hottest unquarantined chokepoints!
const hotUnquarantined = outbreaks
  .filter((n) => n.quarantineTicks === 0 && ((n.reportedInfected || 0) + (n.latent || 0) >= 12))
  .sort((a, b) => {
    const qScoreA = (rEffMap[a.id]?.quarantineDeltaR || 0) * 35 + (importRiskMap[a.id]?.outgoingFlux || 0) * 16 + (a.reportedInfected || 0);
    const qScoreB = (rEffMap[b.id]?.quarantineDeltaR || 0) * 35 + (importRiskMap[b.id]?.outgoingFlux || 0) * 16 + (b.reportedInfected || 0);
    return qScoreB - qScoreA;
  });
if ((epiPlan === 'surveillance_and_quarantine' || ${isContainment ? 'true' : 'hotUnquarantined.length > 0'}) && hotUnquarantined.length > 0 && fund >= quarCost && sup >= 1) {
  const qTarget = hotUnquarantined[0];
  actions.push(ctx.act('quarantine_hub', { target: qTarget.id }));
  fund -= quarCost;
  sup -= 1;
}

// 8. Calm public panic to keep compliance & cold-chain high and earn Public Trust
if ((logPlan === 'calm_and_stabilize' || panicked.length > 0) && fund >= 2) {
  const calmTarget = panicked[0];
  actions.push(calmTarget ? ctx.act('calm_public', { target: calmTarget.id }) : ctx.act('calm_public'));
  fund -= 2;
}

// 9. Coordinate detected latent hotspots with allied agencies via mailbox
if (outbreaks.length > 0 && (ctx.visibleAllies || []).length > 0 && ctx.tick % 3 === 0) {
  const ally = ctx.visibleAllies[0];
  const topHub = outbreaks[0];
  actions.push(ctx.send(ally.factionId, 'Outbreak confirmed at ' + topHub.id + '; coordinate containment.', 'intel'));
}

return actions;
`.trim()
}

function makePathogenDoctrine(style) {
  if (style === 'weak_baseline') {
    // Weak passive pathogen: rarely mutates or seeds unguarded corridors, wastes turns idling.
    return `
const actions: ActionProposal[] = [];
const plan = await ctx.delegate(
  'strain_architect',
  'Select evolution behavior for this tick.',
  ['dormant_drift', 'minor_seed', 'stealth_expansion'],
  { tick: ctx.tick, mutagen: ctx.resources.mutagen || 0, biomass: ctx.resources.biomass || 0 }
);
if (plan === 'minor_seed' && (ctx.resources.biomass || 0) >= 8) {
  const anyUnguarded = ctx.nodes.find((n) => n.unguarded && (n.susceptible || 0) > 100);
  if (anyUnguarded) actions.push(ctx.act('seed_transit', { target: anyUnguarded.id }));
} else if (ctx.tick % 6 === 0 && (ctx.resources.mutagen || 0) >= 8) {
  actions.push(ctx.act('mutate_vector', { item: 'waterborne' }));
}
return actions;
`.trim()
  }

  const isStealth = style === 'stealth_strain'
  const isAntiVaccine = style === 'vaccine_sprint'
  const isBlitz = style === 'rapid_containment'

  return `
const actions: ActionProposal[] = [];
let mut = ctx.resources.mutagen || 0;
let bio = ctx.resources.biomass || 0;
const vec = ctx.extra.vectors || { airborne: 1, waterborne: 1, asymptomatic_stealth: 1, drug_resistance: 0 };
const vir = ctx.extra.virulence || 2;
const supTicks = ctx.extra.suppressionTicks || 0;
const epiModel: any = ctx.extra.epiModel || {};
const escapeGradient: any[] = epiModel.escapeGradient || [];
const escapeByHub: Record<string, any> = epiModel.escapeByHub || {};
const rEffMap: Record<string, any> = epiModel.R_eff || {};

const nodeById: Record<string, any> = {};
for (const n of ctx.nodes) nodeById[n.id] = n;

// Transit-degree stealth seeding targets ranked directly by epiModel.escapeGradient!
const unguardedFresh = escapeGradient
  .filter((eg: any) => {
    const n = nodeById[eg.hubId];
    return eg.unguarded && n && (n.infected || 0) + (n.latent || 0) < 12 && (n.susceptible || 0) >= 60;
  })
  .map((eg: any) => nodeById[eg.hubId]);

const ripeMetros = ctx.nodes
  .filter((n) => (n.infected || 0) + (n.latent || 0) >= 18)
  .sort((a, b) => {
    const scoreA = (escapeByHub[a.id]?.surgeLeverage || 0) * 45 + (rEffMap[a.id]?.R_eff || 0) * 18 + (a.type === 'dense_metro' ? 35 : 0);
    const scoreB = (escapeByHub[b.id]?.surgeLeverage || 0) * 45 + (rEffMap[b.id]?.R_eff || 0) * 18 + (b.type === 'dense_metro' ? 35 : 0);
    return scoreB - scoreA;
  });

const archPlan = await ctx.delegate(
  'strain_architect',
  'Choose primary pathogen evolutionary thrust this tick.',
  ['stealth_and_seed', 'mutate_and_resist', 'virulence_surge'],
  { tick: ctx.tick, maxTicks: ctx.maxTicks, colonized: ctx.extra.colonizedHubCount || 0, unguarded: unguardedFresh.length, collapse: ctx.extra.globalCollapse || 0 }
);

const lateGame = ctx.tick >= Math.floor(ctx.maxTicks * 0.45) || (ctx.extra.colonizedHubCount || 0) >= Math.floor(ctx.nodes.length * 0.5);

// 1. Evolve key transmission & evasion vectors
const vectorOrder = ${
    isStealth
      ? "['asymptomatic_stealth', 'airborne', 'drug_resistance', 'waterborne']"
      : isAntiVaccine
        ? "['drug_resistance', 'airborne', 'asymptomatic_stealth', 'waterborne']"
        : isBlitz
          ? "['airborne', 'waterborne', 'drug_resistance', 'asymptomatic_stealth']"
          : "['airborne', 'asymptomatic_stealth', 'waterborne', 'drug_resistance']"
  };

for (const vName of vectorOrder) {
  const lvl = vec[vName] || 0;
  const cost = 4 + lvl;
  if (lvl < 5 && mut >= cost) {
    actions.push(ctx.act('mutate_vector', { item: vName }));
    mut -= cost;
    break;
  }
}

// 2. Periodically disrupt agency vaccine R&D with antiviral resistance escape
if ((archPlan === 'mutate_and_resist' || ${isAntiVaccine ? 'true' : 'ctx.tick >= 4 && ctx.tick % 3 === 0'}) && mut >= 5) {
  actions.push(ctx.act('resist_antiviral'));
  mut -= 5;
}

// 3. Seed unguarded airports, metros, seaports, and border checkpoints to multiply theaters
let seeded = 0;
const maxSeeds = ${isBlitz ? 2 : 1};
while (seeded < maxSeeds && seeded < unguardedFresh.length && bio >= 5) {
  actions.push(ctx.act('seed_transit', { target: unguardedFresh[seeded].id }));
  bio -= 5;
  seeded++;
}

// 4. Suppress symptoms early/mid game to maximize silent asymptomatic colonization
if ((!lateGame || ${isStealth ? 'ctx.tick < Math.floor(ctx.maxTicks * 0.65)' : 'false'}) && supTicks === 0 && mut >= 3 && bio >= 2) {
  const noisyHub = ctx.nodes.find((n) => !n.surveillanceDetected && (n.infected || 0) >= 12);
  actions.push(noisyHub ? ctx.act('suppress_symptoms', { target: noisyHub.id }) : ctx.act('suppress_symptoms'));
  mut -= 3;
  bio -= 2;
}

// 5. Trigger virulence surges on densely infected metros to shatter hospital capacity & drive Global Collapse!
if ((lateGame || archPlan === 'virulence_surge' || ${isBlitz ? 'ctx.tick >= 3' : 'false'}) && ripeMetros.length > 0 && mut >= 3 && bio >= 4) {
  actions.push(ctx.act('spike_virulence', { target: ripeMetros[0].id }));
  mut -= 3;
  bio -= 4;
} else if (vir < 4 && mut >= 3 && bio >= 4 && ctx.tick >= 5) {
  actions.push(ctx.act('spike_virulence'));
  mut -= 3;
  bio -= 4;
}

return actions;
`.trim()
}

function makeDirectives(side, style) {
  if (side === 'pathogen') {
    if (style === 'weak_baseline') {
      return {
        strain_architect: 'Prefer dormant_drift and avoid virulence_surge. Never rush mutations; skip aggressive seeding.',
        epidemiologist: 'Avoid action.',
        field_medic: 'Avoid action.',
        logistics_chief: 'Avoid action.',
      }
    }
    if (style === 'stealth_strain') {
      return {
        strain_architect: 'Prioritize stealth_and_seed early, always favor mutate_and_resist against vaccines, then trigger virulence_surge on ripe metros.',
        epidemiologist: 'Focus on stealth evasion.',
        field_medic: 'Focus on hospital saturation.',
        logistics_chief: 'Focus on transit corridor seeding.',
      }
    }
    if (style === 'vaccine_sprint') {
      return {
        strain_architect: 'Always prioritize mutate_and_resist to invalidate lab vaccines, then favor stealth_and_seed and virulence_surge.',
        epidemiologist: 'Focus on antigenic escape.',
        field_medic: 'Focus on antiviral resistance.',
        logistics_chief: 'Focus on unguarded hubs.',
      }
    }
    return {
      strain_architect: 'Prioritize virulence_surge and mutate_and_resist once colonized; favor stealth_and_seed on unguarded hubs.',
      epidemiologist: 'Focus on rapid expansion.',
      field_medic: 'Focus on metro overflow.',
      logistics_chief: 'Focus on air and sea corridors.',
    }
  }

  // Agency directives
  if (style === 'weak_baseline') {
    return {
      epidemiologist: 'Prefer passive_observe and routine_check. Avoid rapid_containment and avoid sequence_and_share.',
      field_medic: 'Prefer hold_reserves and avoid calm_and_stabilize.',
      logistics_chief: 'Prefer hold_reserves and avoid vaccine_and_airlift.',
      strain_architect: 'Avoid intervention.',
    }
  }
  if (style === 'rapid_containment') {
    return {
      epidemiologist: 'Always prioritize surveillance_and_quarantine to catch asymptomatic hubs fast; never pick passive_observe.',
      field_medic: 'Prioritize calm_and_stabilize on panicked metros and triage overflow.',
      logistics_chief: 'Prioritize vaccine_and_airlift and calm_and_stabilize; never pick hold_reserves.',
      strain_architect: 'Track airborne and stealth vectors.',
    }
  }
  if (style === 'vaccine_sprint') {
    return {
      epidemiologist: 'Always prioritize sequence_and_share to reach full genome coverage fast; avoid passive_observe.',
      field_medic: 'Prioritize ring immunization on dense metros.',
      logistics_chief: 'Always prioritize vaccine_and_airlift to synthesize and deliver cold-chain doses; never pick hold_reserves.',
      strain_architect: 'Counter drug_resistance drift immediately.',
    }
  }
  return {
    epidemiologist: 'Prioritize surveillance_and_quarantine and sequence_and_share; never pick passive_observe.',
    field_medic: 'Prioritize triage stability and rapid outbreak clearance.',
    logistics_chief: 'Prioritize vaccine_and_airlift and calm_and_stabilize; avoid hold_reserves.',
    strain_architect: 'Adapt to evolving airborne and asymptomatic vectors.',
  }
}

export function baselineCodebase(worldSpec, factionId, style = 'balanced') {
  const fSpec = worldSpec.factions.find((f) => f.id === factionId) || worldSpec.factions[0]
  const side = fSpec?.side || 'agency'
  const validStyles = ['weak_baseline', 'balanced', 'rapid_containment', 'vaccine_sprint', 'stealth_strain']
  const chosenStyle = validStyles.includes(style) ? style : 'balanced'

  const doctrine = side === 'pathogen' ? makePathogenDoctrine(chosenStyle) : makeAgencyDoctrine(chosenStyle)
  const directives = makeDirectives(side, chosenStyle)
  const strategy =
    side === 'pathogen'
      ? `# Pathogen Swarm Strategy (${chosenStyle})\nEvolve transmission & evasion vectors, seed unguarded air/sea/rail hubs silently, disrupt agency vaccine coverage via antiviral resistance, and trigger coordinated virulence spikes on dense metros to drive Global Collapse.`
      : `# Agency Response Strategy (${chosenStyle})\nDeploy PCR surveillance to expose hidden asymptomatic reservoirs, sequence antigenic drift, synthesize and airlift cold-chain vaccines to dense metros, apply surgical chokepoint quarantines, share genomes to prevent Global Collapse, and calm panic to maximize Public Trust.`

  return { doctrine, directives, strategy }
}
