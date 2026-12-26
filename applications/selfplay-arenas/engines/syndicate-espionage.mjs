// Engine Family #5: Syndicate Espionage
// Multi-Faction Covert Networks, Dead-Drops, Double Agents & Information Warfare.
// Implements the unified 120-World Competitive Multi-Agent Self-Play Arena Contract.

import { hashString, makeRng } from '../core/contract.mjs'

export const FAMILY_ID = 'syndicate-espionage'

export const FAMILY_META = {
  id: FAMILY_ID,
  title: 'Syndicate Espionage',
  genre: 'Covert Networks & Information Warfare',
  description:
    'Rival intelligence agencies and crime syndicates wage shadow warfare across connected urban districts—stealing cipher dossiers, routing dead-drop caches, turning informants and double agents, planting forged disinformation, and dodging patrol crackdowns under strict fog-of-war.',
  mechanics: [
    'urban-district-network',
    'dynamic-security-heat',
    'patrol-sweeps-and-crackdowns',
    'dead-drop-caches',
    'cipher-dossiers',
    'double-agent-exposure',
    'forged-disinformation',
    'strict-fog-of-war',
    'covert-diplomacy',
  ],
  roles: ['handler', 'field_agent', 'counterintel'],
}

const FACTION_CATALOG = {
  shadow_directorate: {
    id: 'shadow_directorate',
    name: 'Shadow Directorate',
    personality: 'Cold, methodical state intelligence apparatus specializing in dossier extraction and disciplined surveillance.',
    codenames: ['ROOK', 'VESPERS', 'MONOLITH', 'OBSIDIAN'],
    bonuses: { steal: 0.08, surveil: 1, heatResist: 0.1 },
  },
  velvet_ring: {
    id: 'velvet_ring',
    name: 'Velvet Ring',
    personality: 'Aristocratic salon network excelling at turning informants, blackmail, and recruiting double agents.',
    codenames: ['NIGHTINGALE', 'ORCHID', 'MIRAGE', 'DUCHESS'],
    bonuses: { turn: 0.14, fundsPerTick: 2, surveil: 0 },
  },
  iron_bureau: {
    id: 'iron_bureau',
    name: 'Iron Bureau',
    personality: 'Ruthless counter-espionage directorate built to hunt rival agents, burn covers, and hijack enemy dead-drops.',
    codenames: ['ANVIL', 'KESTREL', 'WARDEN', 'GARROTE'],
    bonuses: { burn: 12, counterspy: 0.12, heatResist: 0.05 },
  },
  ghost_brokers: {
    id: 'ghost_brokers',
    name: 'Ghost Brokers',
    personality: 'Stateless deniable cutouts mastering dead-drop smuggling, forged disinformation, and vanishing before crackdowns.',
    codenames: ['WRAITH', 'CIPHER', 'ECHO', 'SHROUD'],
    bonuses: { deadDropBonus: 3, forgeBonus: 4, heatResist: 0.15 },
  },
}

function makeFactions(specs) {
  return specs.map(([id, style]) => {
    const base = FACTION_CATALOG[id]
    return {
      id: base.id,
      name: base.name,
      personality: base.personality,
      style,
    }
  })
}

const DISTRICT_TYPES = ['embassy', 'bank', 'rail_yard', 'docks', 'archive', 'cipher_house', 'safe_house']

const DOSSIER_TITLES = [
  'Ambassadorial Cipher Ledger',
  'Offshore Syndicate Manifest',
  'Black-Budget Wire Transcript',
  'Border Checkpoint Roster',
  'Naval Freight Routing Key',
  'Ministerial Kompromat File',
  'Encrypted Arms Protocol',
  'Vault Signatory Matrix',
  'Double-Agent Payroll Tape',
  'Emergency Extraction Plan',
  'Consulate Radio One-Time Pad',
  'Harbor Customs Override',
]

export const WORLDS = [
  {
    id: 'spy-01-vienna-fog',
    split: 'train',
    title: 'Vienna Fog',
    story:
      'Neutral cold-war Vienna hums with embassy receptions, cipher salons, and midnight train couriers. Four agencies vie for diplomatic dossiers while local security watches every café.',
    objective: 'Maximize covert network score via verified dossier extraction, informant control, counter-intel hits, and disinformation without triggering security crackdowns.',
    maxTicks: 28,
    districtCount: 12,
    crackdownThreshold: 80,
    patrolIntensity: 0.24,
    dossierSpawnRate: 3,
    initialDossiers: 7,
    startingFunds: 34,
    startingIntel: 14,
    agentsPerFaction: 3,
    cipherMultiplier: 1.25,
    cityNames: [
      'Kärntner Embassy',
      'Ringstraße Bank',
      'Westbahnhof Rail Yard',
      'Danube Docks',
      'Hofburg Archive',
      'Belvedere Cipher House',
      'Spittelberg Safe House',
      'Prater Safe House',
      'Consulate Annex Embassy',
      'Naschmarkt Rail Yard',
      'Imperial Vault Bank',
      'Alsergrund Cipher House',
    ],
    factions: makeFactions([
      ['shadow_directorate', 'balanced'],
      ['velvet_ring', 'ghost'],
      ['iron_bureau', 'counterspy'],
      ['ghost_brokers', 'disinfo'],
    ]),
  },
  {
    id: 'spy-02-tangier-quays',
    split: 'train',
    title: 'Tangier Quays',
    story:
      'An international free-port of salt-stained docks, smugglers, and forged passports. Security is lax until a syndicate gets greedy—and half the dossiers on the waterfront are fakes.',
    objective: 'Dominate dead-drop smuggling routes and genuine dossier extraction while turning waterfront informants and dodging forged decoys.',
    maxTicks: 26,
    districtCount: 11,
    crackdownThreshold: 88,
    patrolIntensity: 0.18,
    dossierSpawnRate: 3,
    initialDossiers: 7,
    startingFunds: 38,
    startingIntel: 12,
    agentsPerFaction: 3,
    cipherMultiplier: 1.2,
    cityNames: [
      'Casbah Safe House',
      'Old Port Docks',
      'Legation Quarter Embassy',
      'Medina Cipher House',
      'Grand Socco Bank',
      'Ferry Rail Yard',
      'Harbor Customs Archive',
      'Marshane Embassy',
      'Smuggler Cove Docks',
      'Hillside Safe House',
      'Exchange Vault Bank',
    ],
    factions: makeFactions([
      ['ghost_brokers', 'disinfo'],
      ['velvet_ring', 'balanced'],
      ['iron_bureau', 'counterspy'],
    ]),
  },
  {
    id: 'spy-03-geneva-ledgers',
    split: 'train',
    title: 'Geneva Ledgers',
    story:
      'Numbered accounts and diplomatic pouches sit behind razor-tight Swiss security. Every bank vault and chancery yields top-tier dossiers, but loud raids trigger swift financial crackdowns.',
    objective: 'Extract high-value financial and diplomatic dossiers cleanly while managing tight security heat and high-value informants.',
    maxTicks: 30,
    districtCount: 13,
    crackdownThreshold: 74,
    patrolIntensity: 0.28,
    dossierSpawnRate: 3,
    initialDossiers: 8,
    startingFunds: 42,
    startingIntel: 16,
    agentsPerFaction: 3,
    cipherMultiplier: 1.3,
    cityNames: [
      'Rue du Rhône Bank',
      'Palais Embassy',
      'Cornavin Rail Yard',
      'Lakefront Docks',
      'Canton Archive',
      'Horology Cipher House',
      'Carouge Safe House',
      'Old Town Safe House',
      'Private Trust Bank',
      'Treaty Mission Embassy',
      'Vault Annex Bank',
      'Diplomatic Archive',
      'Plainpalais Cipher House',
    ],
    factions: makeFactions([
      ['shadow_directorate', 'ghost'],
      ['velvet_ring', 'balanced'],
      ['iron_bureau', 'counterspy'],
      ['ghost_brokers', 'disinfo'],
    ]),
  },
  {
    id: 'spy-04-berlin-corridor',
    split: 'train',
    title: 'Berlin Corridor',
    story:
      'A divided city laced with checkpoint rail yards, roving counter-intel patrols, and turned border guards. Double agents thrive in the fog between sectors.',
    objective: 'Outmaneuver relentless patrol sweeps, recruit double agents, burn rival covers, and smuggle transit dossiers safely across sectors.',
    maxTicks: 30,
    districtCount: 14,
    crackdownThreshold: 72,
    patrolIntensity: 0.32,
    dossierSpawnRate: 3,
    initialDossiers: 8,
    startingFunds: 32,
    startingIntel: 16,
    agentsPerFaction: 4,
    cipherMultiplier: 1.25,
    cityNames: [
      'Friedrichstraße Rail Yard',
      'Sector Embassy',
      'Checkpoint Archive',
      'Spree Canal Docks',
      'Kreuzberg Safe House',
      'Mitte Cipher House',
      'Potsdamer Bank',
      'Ostbahnhof Rail Yard',
      'Charlottenburg Safe House',
      'Allied Mission Embassy',
      'Signal Bunker Cipher House',
      'Central Registry Archive',
      'Lehrter Rail Yard',
      'Kurfürstendamm Bank',
    ],
    factions: makeFactions([
      ['iron_bureau', 'counterspy'],
      ['shadow_directorate', 'balanced'],
      ['ghost_brokers', 'ghost'],
      ['velvet_ring', 'disinfo'],
    ]),
  },
  {
    id: 'spy-05-istanbul-bazaar',
    split: 'train',
    title: 'Istanbul Bazaar',
    story:
      'Every tea house along the Bosphorus trades whispers for gold. Informants flip overnight, cipher clerks sell copies twice, and dead-drops vanish before dawn.',
    objective: 'Build a dominant informant web and cipher network while protecting operatives from double-agent subversion.',
    maxTicks: 28,
    districtCount: 12,
    crackdownThreshold: 82,
    patrolIntensity: 0.22,
    dossierSpawnRate: 3,
    initialDossiers: 7,
    startingFunds: 36,
    startingIntel: 18,
    agentsPerFaction: 3,
    cipherMultiplier: 1.3,
    cityNames: [
      'Galata Docks',
      'Pera Palace Embassy',
      'Sirkeci Rail Yard',
      'Grand Vault Bank',
      'Ottoman Archive',
      'Bosphorus Cipher House',
      'Balat Safe House',
      'Karaköy Docks',
      'Beyoğlu Safe House',
      'Consulate Row Embassy',
      'Spice Exchange Bank',
      'Golden Horn Cipher House',
    ],
    factions: makeFactions([
      ['velvet_ring', 'balanced'],
      ['shadow_directorate', 'ghost'],
      ['ghost_brokers', 'disinfo'],
    ]),
  },
  {
    id: 'spy-06-prague-archives',
    split: 'train',
    title: 'Prague Archives',
    story:
      'Vaulted state ministries hold decades of explosive cipher files. Agencies race to raid the central archives before internal security locks down the river bridges.',
    objective: 'Extract high-tier archive dossiers through cipher houses while keeping heat under tight internal-security thresholds.',
    maxTicks: 32,
    districtCount: 14,
    crackdownThreshold: 70,
    patrolIntensity: 0.3,
    dossierSpawnRate: 3,
    initialDossiers: 9,
    startingFunds: 34,
    startingIntel: 16,
    agentsPerFaction: 4,
    cipherMultiplier: 1.35,
    cityNames: [
      'Hradčany Archive',
      'Malá Strana Embassy',
      'Vltava Docks',
      'Hlavní Rail Yard',
      'Old Town Bank',
      'Astronomer Cipher House',
      'Žižkov Safe House',
      'Smíchov Safe House',
      'Ministry Vault Archive',
      'Diplomatic Chancery Embassy',
      'Karlin Rail Yard',
      'Bohemian Reserve Bank',
      'Secretariat Cipher House',
      'Vyšehrad Archive',
    ],
    factions: makeFactions([
      ['shadow_directorate', 'balanced'],
      ['iron_bureau', 'counterspy'],
      ['velvet_ring', 'ghost'],
      ['ghost_brokers', 'disinfo'],
    ]),
  },
  {
    id: 'spy-07-lisbon-exiles',
    split: 'train',
    title: 'Lisbon Exiles',
    story:
      'A tight coastal listening post crowded with refugees, attachés, and assassins. With only ten districts, rival operatives constantly cross paths and covers burn fast.',
    objective: 'Survive close-quarters counter-espionage, burn rival cells before they burn yours, and extract coastal intelligence cleanly.',
    maxTicks: 24,
    districtCount: 10,
    crackdownThreshold: 78,
    patrolIntensity: 0.25,
    dossierSpawnRate: 3,
    initialDossiers: 6,
    startingFunds: 32,
    startingIntel: 14,
    agentsPerFaction: 3,
    cipherMultiplier: 1.2,
    cityNames: [
      'Tagus Docks',
      'Alfama Safe House',
      'Baixa Bank',
      'Rossio Rail Yard',
      'Estoril Embassy',
      'Marquis Archive',
      'Chiado Cipher House',
      'Belém Docks',
      'Bairro Safe House',
      'Atlantic Mission Embassy',
    ],
    factions: makeFactions([
      ['iron_bureau', 'counterspy'],
      ['shadow_directorate', 'balanced'],
      ['ghost_brokers', 'ghost'],
    ]),
  },
  {
    id: 'spy-08-macau-velvet',
    split: 'train',
    title: 'Macau Velvet',
    story:
      'Neon casinos, triad banks, and harbor launches blur the line between intelligence agencies and crime syndicates. Forged ledgers and framing ops ruin reckless rivals.',
    objective: 'Leverage deep covert funds, plant devastating disinformation traps, and control harbor dead-drop pipelines.',
    maxTicks: 28,
    districtCount: 13,
    crackdownThreshold: 84,
    patrolIntensity: 0.22,
    dossierSpawnRate: 3,
    initialDossiers: 8,
    startingFunds: 46,
    startingIntel: 14,
    agentsPerFaction: 3,
    cipherMultiplier: 1.25,
    cityNames: [
      'Inner Harbor Docks',
      'Golden Lotus Bank',
      'Governor Embassy',
      'Taipa Safe House',
      'Pawnshop Archive',
      'Telex Cipher House',
      'Ferry Terminal Docks',
      'Syndicate Vault Bank',
      'Old Quarter Safe House',
      'Freight Depot Rail Yard',
      'Consular Annex Embassy',
      'Casino Ledger Bank',
      'Signal Tower Cipher House',
    ],
    factions: makeFactions([
      ['ghost_brokers', 'disinfo'],
      ['velvet_ring', 'balanced'],
      ['iron_bureau', 'counterspy'],
      ['shadow_directorate', 'ghost'],
    ]),
  },
  {
    id: 'spy-09-bucharest-blackout',
    split: 'train',
    title: 'Bucharest Blackout',
    story:
      'Curfew sirens echo through darkened boulevards under martial law. The crackdown threshold is razor thin—any agency that leaves sloppy trails gets swept off the board.',
    objective: 'Operate with surgical stealth under extreme police-state crackdowns while framing rivals to trigger state sweeps against them.',
    maxTicks: 32,
    districtCount: 15,
    crackdownThreshold: 62,
    patrolIntensity: 0.36,
    dossierSpawnRate: 4,
    initialDossiers: 8,
    startingFunds: 30,
    startingIntel: 15,
    agentsPerFaction: 4,
    cipherMultiplier: 1.3,
    cityNames: [
      'Gara de Nord Rail Yard',
      'Palace Archive',
      'Lipscani Safe House',
      'Embassy Row Embassy',
      'State Treasury Bank',
      'Radio House Cipher House',
      'Dâmbovița Docks',
      'Cotroceni Safe House',
      'Security Directorate Archive',
      'Foreign Mission Embassy',
      'Freight Siding Rail Yard',
      'Central Clearing Bank',
      'Blackout Bunker Cipher House',
      'Obor Safe House',
      'Ministry Annex Archive',
    ],
    factions: makeFactions([
      ['ghost_brokers', 'ghost'],
      ['shadow_directorate', 'balanced'],
      ['iron_bureau', 'counterspy'],
      ['velvet_ring', 'disinfo'],
    ]),
  },
  {
    id: 'spy-10-zurich-summit',
    split: 'train',
    title: 'Zurich Summit',
    story:
      'Sixteen sprawling districts host a secret multilateral summit. Four full-strength agencies deploy four operatives each across embassies, vaults, rail hubs, and cipher bureaus.',
    objective: 'Coordinate four covert operatives across a sprawling 16-district metropolis to outscore rival agencies across all intelligence pillars.',
    maxTicks: 34,
    districtCount: 16,
    crackdownThreshold: 76,
    patrolIntensity: 0.27,
    dossierSpawnRate: 3,
    initialDossiers: 10,
    startingFunds: 40,
    startingIntel: 18,
    agentsPerFaction: 4,
    cipherMultiplier: 1.3,
    cityNames: [
      'Bahnhofstraße Bank',
      'Summit Palace Embassy',
      'Hauptbahnhof Rail Yard',
      'Limmat Quays Docks',
      'Federal Archive',
      'Enigma Cipher House',
      'Niederdorf Safe House',
      'Enge Safe House',
      'Bullion Vault Bank',
      'Delegation Wing Embassy',
      'Oerlikon Rail Yard',
      'Trade Mission Embassy',
      'Cantonal Archive',
      'Signals Bureau Cipher House',
      'Wollishofen Docks',
      'Seefeld Safe House',
    ],
    factions: makeFactions([
      ['shadow_directorate', 'balanced'],
      ['velvet_ring', 'ghost'],
      ['iron_bureau', 'counterspy'],
      ['ghost_brokers', 'disinfo'],
    ]),
  },
  {
    id: 'spy-11-amsterdam-canals',
    split: 'sanity',
    title: 'Amsterdam Canals',
    story:
      'Compact canal rings link merchant banks, harbor warehouses, and diplomatic townhouses. Designed for crisp, fast validation of surveillance, dead-drops, and heat discipline.',
    objective: 'Outscore rival networks cleanly across a compact 10-district canal city.',
    maxTicks: 24,
    districtCount: 10,
    crackdownThreshold: 78,
    patrolIntensity: 0.24,
    dossierSpawnRate: 3,
    initialDossiers: 6,
    startingFunds: 36,
    startingIntel: 14,
    agentsPerFaction: 3,
    cipherMultiplier: 1.25,
    cityNames: [
      'Herengracht Bank',
      'Centraal Rail Yard',
      'IJ Harbor Docks',
      'Museumplein Embassy',
      'Rijks Archive',
      'Keizersgracht Cipher House',
      'Jordaan Safe House',
      'De Pijp Safe House',
      'Consulate Canal Embassy',
      'Eastern Docks',
    ],
    factions: makeFactions([
      ['shadow_directorate', 'balanced'],
      ['iron_bureau', 'counterspy'],
      ['ghost_brokers', 'disinfo'],
    ]),
  },
  {
    id: 'spy-12-venice-masquerade',
    split: 'holdout',
    title: 'Venice Masquerade',
    story:
      'A masked diplomatic conclave across fifteen lagoon-linked districts. Narrow bridges funnel patrols, double agents hide behind gilded masks, and forged dossiers flood every palazzo.',
    objective: 'Master fog-of-war intelligence warfare in an unseen 15-district conclave—combining verified dossier extraction, dead-drop hijacks, informant networks, and counter-disinformation.',
    maxTicks: 32,
    districtCount: 15,
    crackdownThreshold: 72,
    patrolIntensity: 0.3,
    dossierSpawnRate: 3,
    initialDossiers: 9,
    startingFunds: 36,
    startingIntel: 16,
    agentsPerFaction: 4,
    cipherMultiplier: 1.35,
    cityNames: [
      'San Marco Embassy',
      'Rialto Bank',
      'Santa Lucia Rail Yard',
      'Arsenale Docks',
      'Doge Archive',
      'Murano Cipher House',
      'Dorsoduro Safe House',
      'Cannaregio Safe House',
      'Palazzo Chancery Embassy',
      'Grand Canal Docks',
      'Merchant Ledger Bank',
      'Inquisition Archive',
      'San Polo Cipher House',
      'Giudecca Safe House',
      'Lagoon Customs Docks',
    ],
    factions: makeFactions([
      ['shadow_directorate', 'balanced'],
      ['velvet_ring', 'ghost'],
      ['iron_bureau', 'counterspy'],
      ['ghost_brokers', 'disinfo'],
    ]),
  },
]

function inferDistrictType(name, index) {
  const low = String(name || '').toLowerCase()
  if (low.includes('embassy')) return 'embassy'
  if (low.includes('bank')) return 'bank'
  if (low.includes('rail')) return 'rail_yard'
  if (low.includes('dock')) return 'docks'
  if (low.includes('archive')) return 'archive'
  if (low.includes('cipher')) return 'cipher_house'
  if (low.includes('safe')) return 'safe_house'
  return DISTRICT_TYPES[index % DISTRICT_TYPES.length]
}

function baseSecurityForType(type) {
  switch (type) {
    case 'archive':
      return 4
    case 'embassy':
      return 4
    case 'bank':
      return 3
    case 'cipher_house':
      return 3
    case 'rail_yard':
      return 2
    case 'docks':
      return 2
    case 'safe_house':
      return 1
    default:
      return 2
  }
}

const SPY_WORLD_EVENTS = [
  {
    kind: 'diplomatic_summit',
    title: 'Diplomatic Summit Gala',
    description: 'High-stakes summit brings double-value classified dossiers into embassies while patrol sweeps spike across the city.',
    duration: 3,
  },
  {
    kind: 'mole_amnesty_leak',
    title: 'Mole Amnesty Leak',
    description: 'Whistleblower leaks rattle field covers (-6 outside safe houses), expose hidden dead-drops, and slash informant/mole turning costs.',
    duration: 3,
  },
  {
    kind: 'midnight_cipher_rotation',
    title: 'Midnight Cipher Rotation',
    description: 'Emergency cipher rotation boosts cipher-house decryption (+0.35x) and surveillance intel (+3), but unverified heists carry higher alarm risk.',
    duration: 3,
  },
]

function clampSpy(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v
}

function spyMoraleTier(morale) {
  if (morale >= 80) return 'inspired'
  if (morale >= 55) return 'steady'
  if (morale >= 40) return 'shaken'
  return 'fractured'
}

function spyMoraleEffectiveness(morale) {
  if (morale >= 80) return 1.12
  if (morale < 40) return 0.86
  return 1.0
}

function pickSpySecretAgenda(factionId, rng) {
  const pools = {
    shadow_directorate: [
      { id: 'cipher_master', title: 'Grand Cipher Mandate', description: 'Extract 3+ genuine dossiers to vault.', target: 3, bonusPoints: 24 },
      { id: 'shadow_web', title: 'Omniscient Web', description: 'Accumulate 10+ informant control ticks.', target: 10, bonusPoints: 22 },
    ],
    velvet_ring: [
      { id: 'informant_patron', title: 'Salon Whisper Network', description: 'Accumulate 10+ informant control ticks or turn a double agent.', target: 10, bonusPoints: 24 },
      { id: 'ghost_extractor', title: 'Silk-Glove Extraction', description: 'Extract 2+ genuine dossiers with zero crackdowns.', target: 2, bonusPoints: 22 },
    ],
    iron_bureau: [
      { id: 'iron_purger', title: 'Iron Counter-Sweep', description: 'Burn 1+ rival cover or hijack 1+ rival dead-drop.', target: 1, bonusPoints: 24 },
      { id: 'counter_sweep', title: 'Vigilant Directorate', description: 'Execute 4+ surveillance or counter-intel operations.', target: 4, bonusPoints: 22 },
    ],
    ghost_brokers: [
      { id: 'dead_drop_broker', title: 'Cutout Relay Syndicate', description: 'Complete 2+ dead-drop relays or trigger a forged trap.', target: 2, bonusPoints: 24 },
      { id: 'ghost_extractor', title: 'Zero-Trace Extraction', description: 'Extract 2+ genuine dossiers with zero crackdowns.', target: 2, bonusPoints: 22 },
    ],
  }
  const pool = pools[factionId] || pools.shadow_directorate
  const chosen = pool[Math.floor(rng() * pool.length) % pool.length]
  return { ...chosen, progress: 0, completed: false, completedTick: null }
}

function evaluateSpyAgendaProgress(f) {
  const ag = f.secretAgenda
  if (!ag) return
  const m = f.metrics
  if (ag.id === 'cipher_master') ag.progress = m.dossiersExtracted
  else if (ag.id === 'shadow_web') ag.progress = m.informantTicks
  else if (ag.id === 'informant_patron') ag.progress = m.doubleAgentsTurned > 0 ? ag.target : m.informantTicks
  else if (ag.id === 'ghost_extractor') ag.progress = m.crackdowns === 0 ? m.dossiersExtracted : 0
  else if (ag.id === 'iron_purger') ag.progress = m.coversBurned + m.deadDropsHijacked
  else if (ag.id === 'counter_sweep') ag.progress = (m.surveilsDone || 0) + m.coversBurned + m.forgeriesDetected
  else if (ag.id === 'dead_drop_broker') ag.progress = m.deadDropsRelayed + m.forgeriesTriggered * 2
}

function spawnDossier(state, district, rng, { genuine = true, plantedBy = null, forgedTargetFactionId = null, valueMult = 1 } = {}) {
  const id = `dos_${state.nextDossierSeq++}`
  const title = DOSSIER_TITLES[Math.floor(rng() * DOSSIER_TITLES.length)]
  const typeBonus =
    district.type === 'archive' ? 6 : district.type === 'embassy' ? 5 : district.type === 'bank' ? 4 : district.type === 'cipher_house' ? 3 : 1
  const baseVal = genuine ? 10 + typeBonus + Math.floor(rng() * 7) : 15 + Math.floor(rng() * 7)
  const value = Math.round(baseVal * valueMult)
  const cipherLevel = district.type === 'cipher_house' || district.type === 'archive' ? 2 : 1
  const dossier = {
    id,
    title,
    value,
    cipherLevel,
    genuine,
    plantedBy,
    forgedTargetFactionId,
    inspectedBy: plantedBy ? [plantedBy] : [],
  }
  district.dossiers.push(dossier)
  return dossier
}

/** Create deterministic initial world state for a given worldSpec and seed. */
export function createWorld(worldSpec, seed = 42) {
  const numericSeed = (Number(seed) || 1) ^ hashString(worldSpec.id)
  const rng = makeRng(numericSeed)
  const n = worldSpec.districtCount || 12
  const names = worldSpec.cityNames || []

  // Build districts
  const districts = []
  for (let i = 0; i < n; i++) {
    const name = names[i] || `District ${i + 1}`
    const type = inferDistrictType(name, i)
    const security = Math.max(1, Math.min(5, baseSecurityForType(type) + (rng() < 0.25 ? 1 : 0)))
    const hasInformant = type !== 'safe_house' && (i % 2 === 0 || rng() < 0.55)
    districts.push({
      id: `d${i}`,
      name,
      type,
      neighbors: [],
      security,
      heat: 8 + Math.floor(rng() * 14),
      patrolActive: false,
      informant: hasInformant
        ? {
            id: `inf_d${i}`,
            name: `${name.split(' ')[0]} Contact`,
            loyaltyFactionId: null,
            value: type === 'embassy' || type === 'archive' ? 3 : 2,
            compromised: false,
          }
        : null,
      dossiers: [],
      deadDrops: [],
      surveillance: {}, // { [factionId]: remainingTicks }
    })
  }

  // Ensure connected urban graph: ring + deterministic cross-chords (avg degree ~3.0)
  const addEdge = (a, b) => {
    if (a === b) return
    const da = districts[a]
    const db = districts[b]
    if (!da.neighbors.includes(db.id)) da.neighbors.push(db.id)
    if (!db.neighbors.includes(da.id)) db.neighbors.push(da.id)
  }
  for (let i = 0; i < n; i++) {
    addEdge(i, (i + 1) % n)
  }
  for (let i = 0; i < n; i++) {
    const jump = 2 + Math.floor(rng() * Math.max(2, Math.floor(n / 3)))
    addEdge(i, (i + jump) % n)
    if (districts[i].type === 'rail_yard' || districts[i].type === 'docks') {
      const hubJump = Math.floor(n / 2)
      addEdge(i, (i + hubJump) % n)
    }
  }

  // Prepare factions and agents
  const safeHouses = districts.filter((d) => d.type === 'safe_house')
  const hubs = districts.filter((d) => d.type === 'rail_yard' || d.type === 'docks')
  const intelSites = districts.filter((d) => d.type === 'embassy' || d.type === 'cipher_house' || d.type === 'bank' || d.type === 'archive')

  const factions = {}
  const agents = {}
  const rolesCycle = ['infiltrator', 'courier', 'counterspy', 'infiltrator']

  worldSpec.factions.forEach((fSpec, fIdx) => {
    const cat = FACTION_CATALOG[fSpec.id] || {
      codenames: ['ALPHA', 'BRAVO', 'CHARLIE', 'DELTA'],
      bonuses: {},
    }
    const agentIds = []
    const numAgents = worldSpec.agentsPerFaction || 3
    for (let a = 0; a < numAgents; a++) {
      const agId = `${fSpec.id}_ag${a + 1}`
      let startDistrict
      if (a === 0 && safeHouses.length) {
        startDistrict = safeHouses[fIdx % safeHouses.length]
      } else if (a === 1 && hubs.length) {
        startDistrict = hubs[(fIdx + a) % hubs.length]
      } else if (intelSites.length) {
        startDistrict = intelSites[(fIdx * 2 + a) % intelSites.length]
      } else {
        startDistrict = districts[(fIdx * 3 + a) % n]
      }
      agents[agId] = {
        id: agId,
        codename: cat.codenames[a % cat.codenames.length],
        factionId: fSpec.id,
        role: rolesCycle[a % rolesCycle.length],
        districtId: startDistrict.id,
        cover: 92,
        exposure: 8,
        carrying: [],
        status: 'active', // 'active' | 'blown'
        cooldownTicks: 0,
        laidLowTick: -1,
        turnedBy: null, // factionId if recruited as double agent
        knownTo: {}, // { [rivalFactionId]: remainingTicks }
      }
      agentIds.push(agId)
    }

    factions[fSpec.id] = {
      id: fSpec.id,
      name: fSpec.name,
      personality: fSpec.personality,
      style: fSpec.style || 'balanced',
      bonuses: cat.bonuses || {},
      funds: worldSpec.startingFunds ?? 36,
      intel: worldSpec.startingIntel ?? 14,
      agencyHeat: 10,
      morale: 74,
      streak: 0,
      secretAgenda: pickSpySecretAgenda(fSpec.id, rng),
      agentIds,
      mailbox: [],
      privateEvents: [],
      metrics: {
        dossiersExtracted: 0,
        dossierPoints: 0,
        informantTicks: 0,
        doubleAgentsTurned: 0,
        coversBurned: 0,
        deadDropsRelayed: 0,
        deadDropsHijacked: 0,
        deadDropsLost: 0,
        forgeriesTriggered: 0,
        forgeriesFallenFor: 0,
        forgeriesDetected: 0,
        framesExecuted: 0,
        crackdowns: 0,
        agentsBlown: 0,
        surveilsDone: 0,
        synergyCombos: 0,
      },
    }
  })

  const state = {
    worldId: worldSpec.id,
    title: worldSpec.title,
    objective: worldSpec.objective,
    seed: numericSeed,
    tick: 0,
    maxTicks: worldSpec.maxTicks,
    crackdownThreshold: worldSpec.crackdownThreshold ?? 78,
    patrolIntensity: worldSpec.patrolIntensity ?? 0.25,
    dossierSpawnRate: worldSpec.dossierSpawnRate ?? 3,
    cipherMultiplier: worldSpec.cipherMultiplier ?? 1.25,
    nextDossierSeq: 1,
    nextDeadDropSeq: 1,
    rngStep: 0,
    rng,
    districts,
    districtMap: Object.fromEntries(districts.map((d) => [d.id, d])),
    factions,
    factionOrder: worldSpec.factions.map((f) => f.id),
    agents,
    publicEvents: [],
    worldEvent: null,
    worldEventSchedule: [],
    worldEventHistory: [],
    pendingComboEvents: [],
  }

  // Deterministic seeded schedule of cascading mid-match espionage world events
  const evPool = [...SPY_WORLD_EVENTS]
  for (let i = evPool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = evPool[i]
    evPool[i] = evPool[j]
    evPool[j] = tmp
  }
  const evTick1 = Math.max(4, Math.floor(worldSpec.maxTicks * 0.25)) + Math.floor(rng() * 2)
  const evTick2 = Math.max(evTick1 + 5, Math.floor(worldSpec.maxTicks * 0.58)) + Math.floor(rng() * 2)
  state.worldEventSchedule.push({ triggerTick: evTick1, kind: evPool[0].kind })
  if (evTick2 < worldSpec.maxTicks - 2) {
    state.worldEventSchedule.push({ triggerTick: evTick2, kind: evPool[1].kind })
  }
  const evTick3 = Math.max(evTick2 + 5, Math.floor(worldSpec.maxTicks * 0.82))
  if (evTick3 < worldSpec.maxTicks - 2) {
    state.worldEventSchedule.push({ triggerTick: evTick3, kind: evPool[2].kind })
  }

  // Spawn initial classified dossiers in high-value districts
  const dossierHosts = districts.filter((d) => d.type !== 'safe_house')
  const initCount = worldSpec.initialDossiers ?? 7
  for (let i = 0; i < initCount; i++) {
    const host = dossierHosts[(i * 2 + Math.floor(rng() * dossierHosts.length)) % dossierHosts.length]
    spawnDossier(state, host, rng, { genuine: true })
  }

  // Activate 1-2 initial patrols on highest-security districts
  const sortedBySec = [...districts].sort((a, b) => b.security - a.security || a.id.localeCompare(b.id))
  for (let i = 0; i < Math.min(2, sortedBySec.length); i++) {
    if (sortedBySec[i].type !== 'safe_house') sortedBySec[i].patrolActive = true
  }

  return state
}

function nextRand(state) {
  state.rngStep++
  return state.rng()
}

function computeFactionScore(state, fid) {
  const f = state.factions[fid]
  const m = f.metrics
  const controlledNow = state.districts.filter((d) => d.informant && d.informant.loyaltyFactionId === fid).length
  const informantPoints = controlledNow * 8 + Math.round(m.informantTicks * 1.5)
  const counterIntelPoints =
    m.coversBurned * 12 + m.deadDropsHijacked * 7 + m.doubleAgentsTurned * 10 + m.forgeriesDetected * 3
  const disinfoPoints = m.forgeriesTriggered * 12 + m.framesExecuted * 3
  const penalties = m.crackdowns * 15 + m.agentsBlown * 6 + m.forgeriesFallenFor * 8 + m.deadDropsLost * 5
  const heatDisciplineBonus = f.agencyHeat < state.crackdownThreshold * 0.5 && m.crackdowns === 0 ? 6 : 0
  const resourceValue = Math.round(f.funds * 0.15 + f.intel * 0.25)
  const agendaBonus = f.secretAgenda?.completed ? f.secretAgenda.bonusPoints : 0
  const comboBonus = (m.synergyCombos || 0) * 3
  const moraleBonus = f.morale >= 80 ? 5 : f.morale < 40 ? -4 : 0
  const total = Math.round(
    m.dossierPoints +
      informantPoints +
      counterIntelPoints +
      disinfoPoints +
      heatDisciplineBonus +
      resourceValue +
      agendaBonus +
      comboBonus +
      moraleBonus -
      penalties,
  )
  return {
    total,
    controlledNow,
    informantPoints,
    counterIntelPoints,
    disinfoPoints,
    penalties,
    heatDisciplineBonus,
  }
}

function heatBand(heat, threshold) {
  const ratio = heat / Math.max(1, threshold)
  if (ratio >= 0.85) return 'critical'
  if (ratio >= 0.55) return 'elevated'
  return 'low'
}

function binaryEntropy(p) {
  const q = clampSpy(p, 0.001, 0.999)
  return Number((-(q * Math.log2(q) + (1 - q) * Math.log2(1 - q))).toFixed(3))
}

function shortestHopsToTypes(state, startId, targetTypes) {
  const start = state.districtMap[startId]
  if (!start) return { hops: 99, targetId: null }
  if (targetTypes.has(start.type)) return { hops: 0, targetId: start.id }
  const visited = new Set([startId])
  const queue = [{ id: startId, hops: 0 }]
  while (queue.length > 0) {
    const cur = queue.shift()
    const d = state.districtMap[cur.id]
    if (!d) continue
    for (const nid of d.neighbors) {
      if (visited.has(nid)) continue
      visited.add(nid)
      const nd = state.districtMap[nid]
      if (!nd) continue
      if (targetTypes.has(nd.type)) return { hops: cur.hops + 1, targetId: nd.id }
      queue.push({ id: nid, hops: cur.hops + 1 })
    }
  }
  return { hops: 99, targetId: null }
}

/**
 * Bayesian Risk-Surface & Information-Entropy Deduction API (`obs.extra.intelGraph`).
 * Strictly fog-of-war compliant: computes posteriors & expectations ONLY from signals
 * legally visible to `factionId` (never reads hidden rival dossiers or hidden `turnedBy`!).
 */
function computeIntelGraph(state, factionId, myUnits, nodes, visibleEnemies) {
  const f = state.factions[factionId]
  const summitSpike = state.worldEvent?.kind === 'diplomatic_summit' ? 0.18 : 0
  const moleLeakActive = state.worldEvent?.kind === 'mole_amnesty_leak'
  const effCipherMult = state.cipherMultiplier + (state.worldEvent?.kind === 'midnight_cipher_rotation' ? 0.35 : 0)
  const moraleEff = spyMoraleEffectiveness(f.morale)
  const heatMult = 1 - (f.bonuses.heatResist || 0)

  const activeUnits = myUnits.filter((u) => u.status === 'active')
  const avgCover = activeUnits.length ? activeUnits.reduce((s, u) => s + u.cover, 0) / activeUnits.length : 80
  const avgExposure = activeUnits.length ? activeUnits.reduce((s, u) => s + u.exposure, 0) / activeUnits.length : 15

  const visibleEnemyDistricts = new Set(visibleEnemies.filter((e) => e.status === 'active').map((e) => e.districtId))

  // Check legally observable leak indicators in faction's own metrics & private events
  const recentLeakEvents = f.privateEvents.filter(
    (ev) =>
      ev.tick >= state.tick - 5 &&
      (ev.text.includes('HIJACKED') || ev.text.includes('approach by a rival') || ev.text.includes('cover was attacked')),
  ).length
  const baseMolePrior = moleLeakActive ? 0.16 : 0.08
  const leakMultiplier = 1 + Math.min(3, f.metrics.deadDropsLost) * 0.65 + recentLeakEvents * 0.45

  // Per-agent Bayesian mole suspicion posterior (strictly NO peeking at ag.turnedBy!)
  const agentPosteriors = {}
  let maxAgentSuspicion = 0
  let highestRiskAgentId = null
  for (const u of myUnits) {
    if (u.status !== 'active') {
      agentPosteriors[u.id] = 0.01
      continue
    }
    const d = state.districtMap[u.districtId]
    let lrMole = leakMultiplier
    let lrClean = 1.0
    if (u.inSafeHouse) {
      lrMole *= 0.25
      lrClean *= 1.4
    }
    if (u.exposure >= 45) lrMole *= 1.9
    else if (u.exposure >= 25) lrMole *= 1.35
    else lrClean *= 1.2
    if (u.cover <= 55) lrMole *= 1.75
    else if (u.cover <= 75) lrMole *= 1.25
    if (visibleEnemyDistricts.has(u.districtId)) lrMole *= 1.65
    if (d && d.heat >= 38) lrMole *= 1.25
    if (d && (d.surveillance[factionId] || 0) > 0) {
      lrMole *= 0.45
      lrClean *= 1.35
    }
    if (d && d.informant && d.informant.loyaltyFactionId !== factionId) lrMole *= 1.2
    const agRef = state.agents[u.id]
    if (agRef && agRef.laidLowTick >= state.tick - 1) {
      lrMole *= 0.3
      lrClean *= 1.5
    }

    const num = baseMolePrior * lrMole
    const den = num + (1 - baseMolePrior) * lrClean
    const post = Number(clampSpy(num / Math.max(1e-6, den), 0.01, 0.95).toFixed(3))
    agentPosteriors[u.id] = post
    if (post > maxAgentSuspicion) {
      maxAgentSuspicion = post
      highestRiskAgentId = u.id
    }
  }

  const cipherTypes = new Set(['cipher_house'])
  const safeTypes = new Set(['safe_house', 'cipher_house'])

  const districts = {}
  const districtList = []
  const informantPosteriors = {}

  for (const n of nodes) {
    const d = state.districtMap[n.id]
    const nextHeat = Math.max(4, n.heat - 5)
    const nextPatrolProb =
      n.type === 'safe_house'
        ? 0
        : nextHeat >= 48
          ? 1
          : Math.min(0.85, (state.patrolIntensity + summitSpike) * (0.5 + nextHeat / 70) + (n.security >= 4 ? 0.08 : 0))

    const myAgentHere = activeUnits.find((u) => u.districtId === n.id)
    const refExp = myAgentHere ? myAgentHere.exposure : avgExposure
    const refCov = myAgentHere ? myAgentHere.cover : avgCover
    const refCarry = myAgentHere ? myAgentHere.carryingCount : 0
    const hitGivenPatrol = clampSpy(
      0.08 + refExp * 0.005 + refCarry * 0.14 + n.security * 0.04 + f.agencyHeat * 0.0025 - refCov * 0.003,
      0.04,
      0.85,
    )
    const sweepProbability = Number((n.type === 'safe_house' ? 0 : (n.patrolActive ? 0.65 * hitGivenPatrol + 0.35 * nextPatrolProb * hitGivenPatrol : nextPatrolProb * hitGivenPatrol)).toFixed(3))

    const stealProb = clampSpy(
      0.74 + (f.bonuses.steal || 0) + (refCov - 50) * 0.003 - n.security * 0.06 - (n.patrolActive ? 0.14 : 0),
      0.25,
      0.95,
    )
    const expectedCoverDecay =
      n.type === 'safe_house'
        ? -32
        : Number(
            (
              sweepProbability * 20 +
              (1 - stealProb) * 16 +
              stealProb * (5 + n.security) * 0.5 +
              (moleLeakActive ? 6 : 0)
            ).toFixed(2),
          )

    // Bayesian dossier expected value (STRICT fog-of-war: uses only `n.visibleDossiers` or public rumor prior!)
    let dossierExpectedValue = 0
    let infoEntropyBits = 0
    if (n.monitored) {
      const candidates = (n.visibleDossiers || []).filter((dos) => dos.knownForged !== true && !dos.plantedByMe)
      for (const dos of candidates) {
        const pFake = dos.verified ? 0 : clampSpy(0.14 + (n.heat >= 35 ? 0.14 : 0) + (visibleEnemyDistricts.has(n.id) ? 0.14 : 0), 0.05, 0.55)
        const pGen = 1 - pFake
        const cipherBoost = n.type === 'cipher_house' ? effCipherMult : 1.0
        const ev = stealProb * (pGen * dos.value * cipherBoost * moraleEff - pFake * 14) - (1 - stealProb) * 4
        if (ev > dossierExpectedValue) dossierExpectedValue = ev
        if (!dos.verified) infoEntropyBits = Math.max(infoEntropyBits, binaryEntropy(pGen))
      }
      if (n.surveilledTicks === 0 && n.type !== 'safe_house') {
        infoEntropyBits = Number(Math.min(1.0, infoEntropyBits + 0.25).toFixed(3))
      }
    } else if (n.type !== 'safe_house') {
      const typePriorVal =
        n.type === 'archive' ? 17 : n.type === 'embassy' ? 16 : n.type === 'bank' ? 14 : n.type === 'cipher_house' ? 13 : 10
      const rumorProb = n.rumoredActivity === 'high' ? 0.65 : n.rumoredActivity === 'medium' ? 0.38 : 0.16
      dossierExpectedValue = rumorProb * typePriorVal * stealProb * 0.85
      infoEntropyBits = binaryEntropy(rumorProb)
    }
    dossierExpectedValue = Number(Math.max(0, dossierExpectedValue).toFixed(2))

    const expectedHeatCost =
      n.type === 'safe_house'
        ? 0
        : Number((Math.round((4 + Math.ceil(n.security / 2)) * heatMult) * stealProb + 8 * (1 - stealProb) + sweepProbability * 5).toFixed(2))
    const evPerHeatUnit = Number((dossierExpectedValue / Math.max(1, expectedHeatCost)).toFixed(2))

    // Informant suspicion posterior (no leaking rival loyalty beyond public/owned info!)
    let infSuspicion = 0
    if (n.hasInformant) {
      let iPrior = n.informantControlled ? 0.07 : 0.34
      if (moleLeakActive) iPrior += 0.1
      let lrBad = (n.heat >= 38 ? 1.5 : 1.0) * (visibleEnemyDistricts.has(n.id) ? 1.65 : 1.0)
      let lrGood = n.surveilledTicks > 0 ? 1.8 : 1.0
      infSuspicion = Number(clampSpy((iPrior * lrBad) / (iPrior * lrBad + (1 - iPrior) * lrGood), 0.02, 0.92).toFixed(3))
      informantPosteriors[n.id] = infSuspicion
    }

    const toCipher = shortestHopsToTypes(state, n.id, cipherTypes)
    const toSafe = shortestHopsToTypes(state, n.id, safeTypes)
    const projectedCipherLift = Number((15 * (effCipherMult - 1) * (toCipher.hops <= 2 ? 1 : 0.5)).toFixed(2))
    const correlationHint =
      n.type === 'cipher_house'
        ? 'direct_decryption_hub'
        : toCipher.hops === 1 && (n.type === 'archive' || n.type === 'embassy' || n.type === 'bank')
          ? 'high_cipher_synergy'
          : toSafe.hops <= 1
            ? 'low_latency_extraction'
            : n.type === 'rail_yard' || n.type === 'docks'
              ? 'express_relay_corridor'
              : 'deep_cover_sector'

    const rec = {
      districtId: n.id,
      type: n.type,
      sweepProbability,
      nextTickPatrolProb: Number(nextPatrolProb.toFixed(3)),
      coverDecayRate: expectedCoverDecay,
      dossierExpectedValue,
      expectedHeatCost,
      evPerHeatUnit,
      informationEntropy: Number(infoEntropyBits.toFixed(3)),
      informantSuspicionPosterior: infSuspicion,
      cipherCorrelation: {
        isCipherHouse: n.type === 'cipher_house',
        nearestCipherHouseId: toCipher.targetId,
        hopsToCipherHouse: toCipher.hops,
        nearestSafeHouseId: toSafe.targetId,
        hopsToSafeHouse: toSafe.hops,
        effectiveCipherMultiplier: Number(effCipherMult.toFixed(2)),
        projectedCipherLift,
        hint: correlationHint,
      },
    }
    districts[n.id] = rec
    districtList.push(rec)
  }

  const bestEvPerHeatDistrict = [...districtList]
    .filter((d) => d.type !== 'safe_house' && d.dossierExpectedValue > 0)
    .sort((a, b) => b.evPerHeatUnit - a.evPerHeatUnit)[0]

  return {
    districts,
    suspicionPosterior: {
      agents: agentPosteriors,
      informants: informantPosteriors,
      maxAgentSuspicion,
      highestRiskAgentId,
      moleLeakActive,
    },
    cipherCorrelation: {
      effectiveCipherMultiplier: Number(effCipherMult.toFixed(2)),
      recommendedExtractionTarget: bestEvPerHeatDistrict?.districtId || null,
      topEvPerHeatUnit: bestEvPerHeatDistrict?.evPerHeatUnit || 0,
    },
    heatHeadroom: Math.max(0, state.crackdownThreshold - f.agencyHeat),
  }
}

/** Strictly fog-of-war filtered observation for a single faction. */
export function observeFaction(state, factionId) {
  const f = state.factions[factionId]
  if (!f) throw new Error(`Unknown factionId: ${factionId}`)

  const myActiveDistricts = new Set()
  const myUnits = f.agentIds.map((aid) => {
    const ag = state.agents[aid]
    if (ag.status === 'active') myActiveDistricts.add(ag.districtId)
    const d = state.districtMap[ag.districtId]
    return {
      id: ag.id,
      codename: ag.codename,
      role: ag.role,
      districtId: ag.districtId,
      districtType: d.type,
      cover: ag.cover,
      exposure: ag.exposure,
      status: ag.status,
      cooldownTicks: ag.cooldownTicks,
      carryingCount: ag.carrying.length,
      carrying: ag.carrying.map((dos) => ({
        id: dos.id,
        title: dos.title,
        value: dos.value,
        cipherLevel: dos.cipherLevel,
        // Never leak whether a carried dossier is forged unless faction already verified it!
        verified: dos.inspectedBy.includes(factionId),
        knownForged: dos.inspectedBy.includes(factionId) ? !dos.genuine : null,
      })),
      inSafeHouse: d.type === 'safe_house',
      // Deliberately omit ag.turnedBy and ag.knownTo (strict fog-of-war!)
    }
  })

  // Districts monitored via active operative, controlled informant, or active surveillance
  const nodes = state.districts.map((d) => {
    const surveilledTicks = d.surveillance[factionId] || 0
    const informantControlled = Boolean(d.informant && d.informant.loyaltyFactionId === factionId)
    const hasMyAgent = myActiveDistricts.has(d.id)
    const monitored = hasMyAgent || informantControlled || surveilledTicks > 0

    // Only expose exact dossiers in monitored districts; mask forgery unless inspected!
    const visibleDossiers = monitored
      ? d.dossiers.map((dos) => {
          const verified = dos.inspectedBy.includes(factionId)
          return {
            id: dos.id,
            title: dos.title,
            value: dos.value,
            cipherLevel: dos.cipherLevel,
            verified,
            knownForged: verified ? !dos.genuine : null,
            plantedByMe: dos.plantedBy === factionId,
          }
        })
      : []

    // Only count dead-drops owned by factionId OR discovered by factionId
    const visibleDeadDrops = d.deadDrops.filter(
      (dd) => dd.ownerFactionId === factionId || dd.discoveredBy.includes(factionId),
    )

    const activityWeight = d.dossiers.length * 2 + (d.heat >= 40 ? 2 : 0) + (d.patrolActive ? 1 : 0)
    const rumoredActivity = activityWeight >= 4 ? 'high' : activityWeight >= 2 ? 'medium' : 'low'

    return {
      id: d.id,
      name: d.name,
      type: d.type,
      neighbors: [...d.neighbors],
      security: d.security,
      heat: d.heat,
      patrolActive: d.patrolActive,
      monitored,
      surveilledTicks,
      hasInformant: Boolean(d.informant),
      informantId: d.informant ? d.informant.id : null,
      informantControlled,
      informantValue: d.informant ? d.informant.value : 0,
      visibleDossiers,
      visibleDeadDropCount: visibleDeadDrops.length,
      rumoredActivity,
    }
  })

  // Strictly filtered visible enemies: ONLY revealed via surveillance, controlled informant,
  // blown cover, or double-agent betrayal!
  const visibleEnemies = []
  for (const ag of Object.values(state.agents)) {
    if (ag.factionId === factionId) continue
    const d = state.districtMap[ag.districtId]
    const surveilled = (d.surveillance[factionId] || 0) > 0
    const informantSpot = Boolean(d.informant && d.informant.loyaltyFactionId === factionId)
    const tracked = (ag.knownTo[factionId] || 0) > 0
    const isMyDoubleAgent = ag.turnedBy === factionId
    const isBlown = ag.status === 'blown'

    if (surveilled || informantSpot || tracked || isMyDoubleAgent || isBlown) {
      const exposedVia = isMyDoubleAgent
        ? 'double_agent'
        : isBlown
          ? 'blown_cover'
          : surveilled
            ? 'surveillance'
            : informantSpot
              ? 'informant'
              : 'tracked_intel'
      visibleEnemies.push({
        id: ag.id,
        factionId: ag.factionId,
        districtId: ag.districtId,
        status: ag.status,
        exposedVia,
        approxCover: ag.cover <= 35 ? 'fragile' : ag.cover <= 70 ? 'shaky' : 'solid',
        carryingCount: ag.carrying.length,
        isDoubleAgentForMe: isMyDoubleAgent,
      })
    }
  }

  // Strictly filtered dead-drops: ONLY owned or discovered!
  const visibleDeadDrops = []
  for (const d of state.districts) {
    for (const dd of d.deadDrops) {
      const isMine = dd.ownerFactionId === factionId
      const isDiscovered = dd.discoveredBy.includes(factionId)
      if (!isMine && !isDiscovered) continue
      visibleDeadDrops.push({
        id: dd.id,
        districtId: d.id,
        ownerFactionId: isMine ? factionId : dd.ownerFactionId,
        isMine,
        dossierCount: dd.dossiers.length,
        funds: dd.funds,
        intel: dd.intel,
        createdTick: dd.createdTick,
      })
    }
  }

  const rivals = state.factionOrder
    .filter((id) => id !== factionId)
    .map((id) => {
      const rf = state.factions[id]
      return {
        id: rf.id,
        name: rf.name,
        personality: rf.personality,
        approxHeatBand: heatBand(rf.agencyHeat, state.crackdownThreshold),
        crackdowns: rf.metrics.crackdowns,
      }
    })

  const scoreInfo = computeFactionScore(state, factionId)

  return {
    tick: state.tick,
    maxTicks: state.maxTicks,
    personality: f.personality,
    objective: state.objective,
    resources: {
      funds: f.funds,
      intel: f.intel,
      agencyHeat: f.agencyHeat,
      crackdownThreshold: state.crackdownThreshold,
    },
    units: myUnits,
    nodes,
    visibleEnemies,
    visibleAllies: [],
    mailbox: f.mailbox.slice(-12).map((m) => ({ ...m })),
    events: [...state.publicEvents.slice(-6), ...f.privateEvents.slice(-8)].slice(-10),
    score: scoreInfo.total,
    extra: {
      myFactionName: f.name,
      deadDrops: visibleDeadDrops,
      rivals,
      crackdownThreshold: state.crackdownThreshold,
      dossiersExtracted: f.metrics.dossiersExtracted,
      crackdowns: f.metrics.crackdowns,
      informantsControlled: scoreInfo.controlledNow,
      doubleAgentsTurned: f.metrics.doubleAgentsTurned,
      morale: f.morale,
      moraleTier: spyMoraleTier(f.morale),
      moraleEffectiveness: spyMoraleEffectiveness(f.morale),
      secretAgenda: f.secretAgenda ? { ...f.secretAgenda } : null,
      worldEvent: state.worldEvent ? { ...state.worldEvent } : null,
      synergyCombos: f.metrics.synergyCombos || 0,
      intelGraph: computeIntelGraph(state, factionId, myUnits, nodes, visibleEnemies),
    },
  }
}

function recordPrivateEvent(state, factionId, text) {
  const f = state.factions[factionId]
  if (!f) return
  f.privateEvents.push({ tick: state.tick, text })
  if (f.privateEvents.length > 24) f.privateEvents.shift()
}

function recordPublicEvent(state, text) {
  state.publicEvents.push({ tick: state.tick, text })
  if (state.publicEvents.length > 24) state.publicEvents.shift()
}

function canReachDistrict(state, fromId, toId) {
  if (fromId === toId) return false
  const from = state.districtMap[fromId]
  const to = state.districtMap[toId]
  if (!from || !to) return false
  if (from.neighbors.includes(toId)) return true
  // Transit hubs (rail_yard or docks) allow 2-hop express covert infiltration
  if (from.type === 'rail_yard' || from.type === 'docks') {
    for (const midId of from.neighbors) {
      if (state.districtMap[midId]?.neighbors.includes(toId)) return true
    }
  }
  return false
}

function extractDossierToVault(state, factionId, dossier, { viaCipherHouse = false, viaDeadDrop = false } = {}) {
  const f = state.factions[factionId]
  const events = []
  if (!dossier.genuine) {
    // Disinformation trap detonated!
    f.metrics.forgeriesFallenFor++
    f.agencyHeat = Math.min(100, f.agencyHeat + 10)
    f.streak = 0
    f.morale = clampSpy(f.morale - 9, 0, 100)
    const msg = `${f.name} extracted a FORGED dossier (${dossier.title}) — disinformation penalty!`
    recordPrivateEvent(state, factionId, msg)
    events.push(msg)
    if (dossier.plantedBy && state.factions[dossier.plantedBy] && dossier.plantedBy !== factionId) {
      const forger = state.factions[dossier.plantedBy]
      forger.metrics.forgeriesTriggered++
      forger.metrics.dossierPoints += forger.bonuses.forgeBonus || 0
      forger.morale = clampSpy(forger.morale + 5, 0, 100)
      recordPrivateEvent(state, dossier.plantedBy, `${f.name} swallowed our forged dossier (${dossier.title})!`)
    }
    return events
  }

  let pts = dossier.value
  const effCipherMult = state.cipherMultiplier + (state.worldEvent?.kind === 'midnight_cipher_rotation' ? 0.35 : 0)
  if (viaCipherHouse) {
    pts = Math.round(pts * effCipherMult)
  }
  if (state.worldEvent?.kind === 'diplomatic_summit') {
    pts = Math.round(pts * 1.35)
  }
  pts = Math.round(pts * spyMoraleEffectiveness(f.morale))
  if (viaDeadDrop) {
    pts += 4 + (f.bonuses.deadDropBonus || 0)
    f.metrics.deadDropsRelayed++
  }
  f.metrics.dossiersExtracted++
  f.metrics.dossierPoints += pts
  f.intel += 3
  f.streak = (f.streak || 0) + 1
  f.morale = clampSpy(f.morale + 4 + (f.streak >= 2 ? 2 : 0), 0, 100)
  const msg = `${f.name} banked "${dossier.title}" (+${pts} VP${viaDeadDrop ? ', dead-drop relay' : viaCipherHouse ? ', cipher decrypted' : ''}).`
  recordPrivateEvent(state, factionId, msg)
  events.push(msg)
  return events
}

function blowAgent(state, agent, reason) {
  const f = state.factions[agent.factionId]
  const d = state.districtMap[agent.districtId]
  agent.status = 'blown'
  agent.cover = 0
  agent.exposure = 100
  agent.cooldownTicks = 3
  agent.turnedBy = null
  f.metrics.agentsBlown++
  f.agencyHeat = Math.min(100, f.agencyHeat + 8)
  f.streak = 0
  f.morale = clampSpy(f.morale - 10, 0, 100)
  // Drop any carried dossiers back into the district
  while (agent.carrying.length > 0) {
    d.dossiers.push(agent.carrying.pop())
  }
  const msg = `${f.name} operative ${agent.codename} was BLOWN in ${d.name} (${reason})!`
  recordPublicEvent(state, msg)
  recordPrivateEvent(state, agent.factionId, msg)
  return msg
}

/** Apply a faction's proposed actions for the current tick. */
export function applyFactionActions(state, factionId, actions) {
  const f = state.factions[factionId]
  if (!f || !Array.isArray(actions)) return { applied: 0, rejected: actions?.length || 0, events: [] }

  let applied = 0
  let rejected = 0
  const events = []
  const actedAgents = new Set()
  const surveilledDistricts = new Set()
  const stolenDistricts = new Map() // districtId -> stolen dossier ref
  const burnedDistricts = new Set()
  const forgedDistricts = new Set()
  let plantedDropThisTick = false
  let retrievedDropThisTick = false
  let messagesSent = 0

  for (const act of actions) {
    if (!act || typeof act !== 'object' || typeof act.type !== 'string') {
      rejected++
      continue
    }
    const type = act.type

    // Messaging does not consume an operative's action
    if (type === 'message') {
      if (messagesSent >= 2) {
        rejected++
        continue
      }
      const target = String(act.target || act.to || '')
      const text = String(act.message || '').trim().slice(0, 280)
      const kind = String(act.meta?.kind || 'diplomacy')
      if (!text || (!state.factions[target] && target !== 'all') || target === factionId) {
        rejected++
        continue
      }
      const recipients = target === 'all' ? state.factionOrder.filter((id) => id !== factionId) : [target]
      for (const rid of recipients) {
        state.factions[rid].mailbox.push({ from: factionId, text, tick: state.tick, kind })
        if (state.factions[rid].mailbox.length > 24) state.factions[rid].mailbox.shift()
      }
      // Possible signal interception by a third faction with a double agent in sender or recipient
      for (const otherId of state.factionOrder) {
        if (otherId === factionId || recipients.includes(otherId)) continue
        const hasMole = Object.values(state.agents).some(
          (ag) => (ag.factionId === factionId || recipients.includes(ag.factionId)) && ag.turnedBy === otherId && ag.status === 'active',
        )
        if (hasMole && nextRand(state) < 0.55) {
          state.factions[otherId].mailbox.push({
            from: factionId,
            text: `[INTERCEPT to ${target}] ${text}`,
            tick: state.tick,
            kind: 'intercepted',
          })
        }
      }
      messagesSent++
      applied++
      continue
    }

    // All other actions require an active operative belonging to factionId
    const agent = act.actorId ? state.agents[act.actorId] : null
    if (!agent || agent.factionId !== factionId || agent.status !== 'active' || actedAgents.has(agent.id)) {
      rejected++
      continue
    }
    const district = state.districtMap[agent.districtId]

    if (type === 'infiltrate') {
      const destId = String(act.target || act.to || '')
      if (!canReachDistrict(state, agent.districtId, destId)) {
        rejected++
        continue
      }
      const dest = state.districtMap[destId]
      agent.districtId = destId
      const heatAdd = dest.type === 'safe_house' ? 0 : Math.max(1, dest.security - 1)
      const expAdd = dest.type === 'safe_house' ? -4 : dest.security * 2 + (dest.patrolActive ? 6 : 0)
      dest.heat = Math.min(100, dest.heat + heatAdd)
      agent.exposure = Math.max(0, Math.min(100, agent.exposure + expAdd))

      // Spot check if destination has a rival-controlled informant or active rival surveillance
      for (const otherId of state.factionOrder) {
        if (otherId === factionId) continue
        if ((dest.surveillance[otherId] || 0) > 0 || (dest.informant && dest.informant.loyaltyFactionId === otherId)) {
          agent.knownTo[otherId] = Math.max(agent.knownTo[otherId] || 0, 2)
        }
      }

      // Auto-bank carried dossiers upon entering a safe_house or cipher_house
      if ((dest.type === 'safe_house' || dest.type === 'cipher_house') && agent.carrying.length > 0) {
        while (agent.carrying.length > 0) {
          const dos = agent.carrying.pop()
          events.push(...extractDossierToVault(state, factionId, dos, { viaCipherHouse: dest.type === 'cipher_house' }))
        }
      }

      actedAgents.add(agent.id)
      applied++
      continue
    }

    if (type === 'steal_dossier') {
      if (agent.carrying.length >= 2 || district.dossiers.length === 0) {
        rejected++
        continue
      }
      let targetIdx = -1
      if (act.target) {
        targetIdx = district.dossiers.findIndex((d) => d.id === act.target)
      }
      if (targetIdx < 0) {
        // Default to highest value dossier not known by this faction to be forged
        let bestScore = -1
        district.dossiers.forEach((dos, idx) => {
          const knownFake = dos.inspectedBy.includes(factionId) && !dos.genuine
          const s = knownFake ? -10 : dos.value
          if (s > bestScore) {
            bestScore = s
            targetIdx = idx
          }
        })
      }
      if (targetIdx < 0) {
        rejected++
        continue
      }
      const dossier = district.dossiers[targetIdx]
      const roleBonus = agent.role === 'infiltrator' ? 0.12 : 0
      const factionBonus = f.bonuses.steal || 0
      const moraleProb = f.morale >= 80 ? 0.08 : f.morale < 40 ? -0.1 : 0
      const cipherPenalty =
        state.worldEvent?.kind === 'midnight_cipher_rotation' && !dossier.inspectedBy.includes(factionId) ? 0.1 : 0
      const reconBonus = surveilledDistricts.has(district.id) ? 0.12 : 0
      const successProb = Math.max(
        0.25,
        Math.min(
          0.95,
          0.74 +
            roleBonus +
            factionBonus +
            moraleProb +
            reconBonus -
            cipherPenalty +
            (agent.cover - 50) * 0.003 -
            district.security * 0.06 -
            (district.patrolActive ? 0.14 : 0),
        ),
      )

      const heatMult = 1 - (f.bonuses.heatResist || 0)
      if (nextRand(state) <= successProb) {
        district.dossiers.splice(targetIdx, 1)
        agent.carrying.push(dossier)
        district.heat = Math.min(100, district.heat + Math.round((7 + district.security) * heatMult))
        f.agencyHeat = Math.min(100, f.agencyHeat + Math.round((4 + Math.ceil(district.security / 2)) * heatMult))
        agent.exposure = Math.min(100, agent.exposure + 8 + district.security)
        agent.cover = Math.max(0, agent.cover - (5 + district.security))
        f.intel += 2
        f.morale = clampSpy(f.morale + 2, 0, 100)
        stolenDistricts.set(district.id, dossier)
        recordPrivateEvent(state, factionId, `${agent.codename} lifted "${dossier.title}" in ${district.name}.`)
      } else {
        district.heat = Math.min(100, district.heat + 12)
        f.agencyHeat = Math.min(100, f.agencyHeat + 8)
        agent.exposure = Math.min(100, agent.exposure + 16)
        agent.cover = Math.max(0, agent.cover - 16)
        f.streak = 0
        f.morale = clampSpy(f.morale - 4, 0, 100)
        recordPrivateEvent(state, factionId, `${agent.codename} tripped an alarm attempting theft in ${district.name}!`)
        if (agent.cover <= 0) {
          events.push(blowAgent(state, agent, 'caught during dossier heist'))
        }
      }

      actedAgents.add(agent.id)
      applied++
      continue
    }

    if (type === 'plant_deaddrop') {
      const cash = Math.max(0, Math.min(f.funds - 4, Number(act.amount) || 0))
      if (f.funds < 4 || (agent.carrying.length === 0 && cash < 6)) {
        rejected++
        continue
      }
      f.funds -= 4 + cash
      const stashed = agent.carrying.splice(0, agent.carrying.length)
      const dd = {
        id: `dd_${state.nextDeadDropSeq++}`,
        ownerFactionId: factionId,
        districtId: district.id,
        dossiers: stashed,
        funds: cash,
        intel: 2,
        createdTick: state.tick,
        discoveredBy: [],
      }
      // If a rival has active surveillance or informant in this district, they spot the drop!
      for (const otherId of state.factionOrder) {
        if (otherId === factionId) continue
        if ((district.surveillance[otherId] || 0) > 0 || (district.informant && district.informant.loyaltyFactionId === otherId)) {
          dd.discoveredBy.push(otherId)
          recordPrivateEvent(state, otherId, `Spotted a rival dead-drop planted in ${district.name}!`)
        }
      }
      district.deadDrops.push(dd)
      district.heat = Math.min(100, district.heat + 2)
      agent.exposure = Math.max(0, agent.exposure - 8)
      recordPrivateEvent(
        state,
        factionId,
        `${agent.codename} stashed dead-drop ${dd.id} (${stashed.length} dossier(s)) in ${district.name}.`,
      )
      plantedDropThisTick = true
      actedAgents.add(agent.id)
      applied++
      continue
    }

    if (type === 'retrieve_deaddrop') {
      // Can retrieve own dead-drop OR any rival dead-drop discovered by factionId in this district
      let ddIdx = -1
      if (act.target) {
        ddIdx = district.deadDrops.findIndex(
          (dd) => dd.id === act.target && (dd.ownerFactionId === factionId || dd.discoveredBy.includes(factionId)),
        )
      }
      if (ddIdx < 0) {
        // Prefer hijacking a discovered rival dead-drop, else retrieve own dead-drop
        ddIdx = district.deadDrops.findIndex((dd) => dd.ownerFactionId !== factionId && dd.discoveredBy.includes(factionId))
        if (ddIdx < 0) {
          ddIdx = district.deadDrops.findIndex((dd) => dd.ownerFactionId === factionId)
        }
      }
      if (ddIdx < 0) {
        rejected++
        continue
      }
      const [dd] = district.deadDrops.splice(ddIdx, 1)
      f.funds += dd.funds
      f.intel += dd.intel
      const isHijack = dd.ownerFactionId !== factionId
      if (isHijack) {
        f.metrics.deadDropsHijacked++
        f.morale = clampSpy(f.morale + 5, 0, 100)
        const victim = state.factions[dd.ownerFactionId]
        if (victim) {
          victim.metrics.deadDropsLost++
          victim.agencyHeat = Math.min(100, victim.agencyHeat + 5)
          victim.morale = clampSpy(victim.morale - 6, 0, 100)
          recordPrivateEvent(state, dd.ownerFactionId, `Dead-drop ${dd.id} in ${district.name} was HIJACKED by a rival!`)
        }
        const msg = `${f.name} hijacked a rival dead-drop in ${district.name}!`
        events.push(msg)
        recordPrivateEvent(state, factionId, msg)
      }
      for (const dos of dd.dossiers) {
        events.push(...extractDossierToVault(state, factionId, dos, { viaDeadDrop: !isHijack }))
      }
      district.heat = Math.min(100, district.heat + (isHijack ? 5 : 2))
      retrievedDropThisTick = true
      actedAgents.add(agent.id)
      applied++
      continue
    }

    if (type === 'surveil') {
      const targetDistId = act.target && state.districtMap[act.target] ? act.target : agent.districtId
      if (targetDistId !== agent.districtId && !district.neighbors.includes(targetDistId)) {
        rejected++
        continue
      }
      if (f.funds < 3) {
        rejected++
        continue
      }
      f.funds -= 3
      const td = state.districtMap[targetDistId]
      const duration = agent.role === 'counterspy' ? 4 : 3
      td.surveillance[factionId] = Math.max(td.surveillance[factionId] || 0, duration)
      const cipherBonusIntel = state.worldEvent?.kind === 'midnight_cipher_rotation' ? 3 : 0
      const intelGain = 4 + (agent.role === 'counterspy' ? 2 : 0) + (td.type === 'cipher_house' ? 2 : 0) + (f.bonuses.surveil || 0) + cipherBonusIntel
      f.intel += intelGain
      f.metrics.surveilsDone = (f.metrics.surveilsDone || 0) + 1
      td.heat = Math.min(100, td.heat + 2)
      surveilledDistricts.add(td.id)

      // Reveal enemy agents & dead-drops & verify dossiers in target district
      let spottedAgents = 0
      for (const other of Object.values(state.agents)) {
        if (other.districtId !== td.id || other.status !== 'active') continue
        if (other.factionId !== factionId) {
          other.knownTo[factionId] = Math.max(other.knownTo[factionId] || 0, duration)
          spottedAgents++
        } else if (other.turnedBy && (agent.role === 'counterspy' || nextRand(state) < 0.65)) {
          // Counter-surveillance catches a mole inside our own ranks!
          const traitorBoss = other.turnedBy
          other.turnedBy = null
          recordPrivateEvent(
            state,
            factionId,
            `Counter-surveillance purged a double-agent compromise on ${other.codename} in ${td.name}!`,
          )
          recordPrivateEvent(state, traitorBoss, `Lost double-agent contact with ${other.codename}.`)
        }
      }
      let spottedDrops = 0
      for (const dd of td.deadDrops) {
        if (dd.ownerFactionId !== factionId && !dd.discoveredBy.includes(factionId)) {
          dd.discoveredBy.push(factionId)
          spottedDrops++
        }
      }
      let fakesFound = 0
      for (const dos of td.dossiers) {
        if (!dos.inspectedBy.includes(factionId)) {
          dos.inspectedBy.push(factionId)
          if (!dos.genuine && dos.plantedBy !== factionId) {
            fakesFound++
            f.metrics.forgeriesDetected++
          }
        }
      }
      // Also verify carried dossiers if surveilling own district
      if (td.id === agent.districtId) {
        for (const dos of agent.carrying) {
          if (!dos.inspectedBy.includes(factionId)) {
            dos.inspectedBy.push(factionId)
            if (!dos.genuine) {
              fakesFound++
              f.metrics.forgeriesDetected++
            }
          }
        }
        // Drop any confirmed forged dossiers we were carrying
        agent.carrying = agent.carrying.filter((dos) => !(dos.inspectedBy.includes(factionId) && !dos.genuine))
      }

      recordPrivateEvent(
        state,
        factionId,
        `${agent.codename} surveilled ${td.name}: +${intelGain} intel, ${spottedAgents} rival(s), ${spottedDrops} drop(s), ${fakesFound} forgery(s).`,
      )
      actedAgents.add(agent.id)
      applied++
      continue
    }

    if (type === 'forge_intel') {
      if (f.funds < 6 || f.intel < 4 || district.type === 'safe_house') {
        rejected++
        continue
      }
      f.funds -= 6
      f.intel -= 4
      const rivalTarget = act.target && state.factions[act.target] && act.target !== factionId ? act.target : null
      const decoy = spawnDossier(state, district, state.rng, {
        genuine: false,
        plantedBy: factionId,
        forgedTargetFactionId: rivalTarget,
      })
      district.heat = Math.min(100, district.heat + 4)
      f.agencyHeat = Math.min(100, f.agencyHeat + 2)
      agent.exposure = Math.min(100, agent.exposure + 5)
      if (rivalTarget) {
        const rf = state.factions[rivalTarget]
        const frameHeat = agent.role === 'counterspy' ? 11 : 8
        rf.agencyHeat = Math.min(100, rf.agencyHeat + frameHeat)
        f.metrics.framesExecuted++
        recordPrivateEvent(state, factionId, `${agent.codename} planted decoy "${decoy.title}" and framed ${rf.name} (+${frameHeat} heat).`)
        recordPrivateEvent(state, rivalTarget, `Fabricated trails in ${district.name} spiked agency heat (+${frameHeat})!`)
      } else {
        recordPrivateEvent(state, factionId, `${agent.codename} seeded forged decoy "${decoy.title}" in ${district.name}.`)
      }
      forgedDistricts.add(district.id)
      actedAgents.add(agent.id)
      applied++
      continue
    }

    if (type === 'turn_informant') {
      // Target can be a revealed rival operative in the SAME district (double agent!) OR the district's local informant
      const targetAgent = act.target ? state.agents[act.target] : null
      if (targetAgent && targetAgent.factionId !== factionId && targetAgent.status === 'active') {
        const isKnown =
          (targetAgent.knownTo[factionId] || 0) > 0 ||
          (district.surveillance[factionId] || 0) > 0 ||
          (district.informant && district.informant.loyaltyFactionId === factionId)
        const moleDiscount = state.worldEvent?.kind === 'mole_amnesty_leak' ? 4 : 0
        const moleCost = Math.max(6, 12 - moleDiscount)
        if (targetAgent.districtId !== district.id || !isKnown || f.funds < moleCost || f.intel < 6 || targetAgent.turnedBy === factionId) {
          rejected++
          continue
        }
        f.funds -= moleCost
        f.intel -= 6
        const leakBonus = state.worldEvent?.kind === 'mole_amnesty_leak' ? 0.12 : 0
        const moraleProb = f.morale >= 80 ? 0.06 : f.morale < 40 ? -0.08 : 0
        const prob = Math.max(
          0.25,
          Math.min(
            0.9,
            0.42 +
              (f.bonuses.turn || 0) +
              leakBonus +
              moraleProb +
              (agent.role === 'infiltrator' ? 0.1 : 0) +
              targetAgent.exposure * 0.004 +
              (100 - targetAgent.cover) * 0.003,
          ),
        )
        if (nextRand(state) <= prob) {
          targetAgent.turnedBy = factionId
          f.metrics.doubleAgentsTurned++
          f.morale = clampSpy(f.morale + 6, 0, 100)
          const msg = `${f.name} secretly recruited a double agent inside ${state.factions[targetAgent.factionId].name}!`
          recordPrivateEvent(state, factionId, msg)
          events.push(`${f.name} executed a covert recruitment op in ${district.name}.`)
        } else {
          agent.exposure = Math.min(100, agent.exposure + 12)
          targetAgent.knownTo[targetAgent.factionId] = 2
          agent.knownTo[targetAgent.factionId] = Math.max(agent.knownTo[targetAgent.factionId] || 0, 2)
          recordPrivateEvent(state, factionId, `Double-agent recruitment failed in ${district.name}; operative spotted!`)
          recordPrivateEvent(state, targetAgent.factionId, `${targetAgent.codename} reported an approach by a rival in ${district.name}!`)
        }
        actedAgents.add(agent.id)
        applied++
        continue
      }

      // Otherwise turn local district informant
      const infCost = state.worldEvent?.kind === 'mole_amnesty_leak' ? 6 : 10
      if (!district.informant || district.informant.loyaltyFactionId === factionId || f.funds < infCost || f.intel < 4) {
        rejected++
        continue
      }
      f.funds -= infCost
      f.intel -= 4
      const prevOwner = district.informant.loyaltyFactionId
      const baseProb = prevOwner ? 0.56 : 0.78
      const leakInfBonus = state.worldEvent?.kind === 'mole_amnesty_leak' ? 0.1 : 0
      const prob = Math.min(0.95, baseProb + leakInfBonus + (f.bonuses.turn || 0) + (agent.role === 'infiltrator' ? 0.08 : 0))
      if (nextRand(state) <= prob) {
        district.informant.loyaltyFactionId = factionId
        district.heat = Math.min(100, district.heat + 3)
        f.morale = clampSpy(f.morale + 3, 0, 100)
        recordPrivateEvent(state, factionId, `${agent.codename} turned ${district.informant.name} in ${district.name}.`)
        if (prevOwner) {
          recordPrivateEvent(state, prevOwner, `Lost informant contact in ${district.name}!`)
        }
      } else {
        district.heat = Math.min(100, district.heat + 6)
        agent.exposure = Math.min(100, agent.exposure + 8)
        recordPrivateEvent(state, factionId, `${agent.codename} failed to turn informant in ${district.name}.`)
      }
      actedAgents.add(agent.id)
      applied++
      continue
    }

    if (type === 'burn_cover') {
      if (f.funds < 5 || f.intel < 5) {
        rejected++
        continue
      }
      // Locate target rival agent (must be known to factionId and in same or adjacent district)
      let victim = act.target ? state.agents[act.target] : null
      if (!victim || victim.factionId === factionId || victim.status !== 'active') {
        // Allow targeting a rival factionId if one of their known agents is within range
        victim = Object.values(state.agents).find((ag) => {
          if (ag.factionId === factionId || ag.status !== 'active') return false
          if (act.target && ag.factionId !== act.target) return false
          const inRange = ag.districtId === district.id || district.neighbors.includes(ag.districtId)
          const d = state.districtMap[ag.districtId]
          const known =
            (ag.knownTo[factionId] || 0) > 0 ||
            (d.surveillance[factionId] || 0) > 0 ||
            (d.informant && d.informant.loyaltyFactionId === factionId) ||
            ag.turnedBy === factionId
          return inRange && known
        })
      }
      if (!victim) {
        rejected++
        continue
      }
      const vd = state.districtMap[victim.districtId]
      const inRange = victim.districtId === district.id || district.neighbors.includes(victim.districtId)
      const known =
        (victim.knownTo[factionId] || 0) > 0 ||
        (vd.surveillance[factionId] || 0) > 0 ||
        (vd.informant && vd.informant.loyaltyFactionId === factionId) ||
        victim.turnedBy === factionId
      if (!inRange || !known) {
        rejected++
        continue
      }

      f.funds -= 5
      f.intel -= 5
      const moraleBurn = f.morale >= 80 ? 6 : f.morale < 40 ? -6 : 0
      const dmg = 48 + (agent.role === 'counterspy' ? 14 : 0) + (f.bonuses.burn || 0) + moraleBurn
      victim.cover = Math.max(0, victim.cover - dmg)
      victim.exposure = Math.min(100, victim.exposure + 38)
      vd.heat = Math.min(100, vd.heat + 8)
      const vf = state.factions[victim.factionId]
      vf.agencyHeat = Math.min(100, vf.agencyHeat + 10)
      f.agencyHeat = Math.min(100, f.agencyHeat + 4)

      // If in the exact same district and victim is carrying a dossier, seize 1 if we have room!
      if (victim.districtId === district.id && victim.carrying.length > 0 && agent.carrying.length < 2) {
        const seized = victim.carrying.pop()
        agent.carrying.push(seized)
        recordPrivateEvent(state, factionId, `${agent.codename} seized "${seized.title}" while burning ${vf.name}'s operative!`)
      }

      if (victim.cover <= 0) {
        f.metrics.coversBurned++
        f.morale = clampSpy(f.morale + 5, 0, 100)
        events.push(blowAgent(state, victim, `cover burned by ${f.name}`))
      } else {
        const msg = `${f.name} compromised a ${vf.name} operative in ${vd.name} (cover -> ${victim.cover}).`
        recordPrivateEvent(state, factionId, msg)
        recordPrivateEvent(state, victim.factionId, `${victim.codename}'s cover was attacked in ${vd.name} (cover -> ${victim.cover})!`)
        events.push(msg)
      }

      burnedDistricts.add(vd.id)
      actedAgents.add(agent.id)
      applied++
      continue
    }

    if (type === 'lay_low') {
      const inSafe = district.type === 'safe_house'
      agent.cover = Math.min(100, agent.cover + (inSafe ? 32 : 18))
      agent.exposure = Math.max(0, agent.exposure - (inSafe ? 35 : 22))
      f.agencyHeat = Math.max(0, f.agencyHeat - (inSafe ? 9 : 5))
      f.morale = clampSpy(f.morale + (inSafe ? 4 : 2), 0, 100)
      agent.laidLowTick = state.tick
      // Shake rival surveillance tails
      agent.knownTo = {}
      if (inSafe) {
        // Safe house debrief purges double-agent compromise and banks carried dossiers
        if (agent.turnedBy) {
          const oldHandler = agent.turnedBy
          agent.turnedBy = null
          recordPrivateEvent(state, oldHandler, `Double agent ${agent.codename} went dark at a safe house.`)
        }
        while (agent.carrying.length > 0) {
          const dos = agent.carrying.pop()
          events.push(...extractDossierToVault(state, factionId, dos, { viaCipherHouse: false }))
        }
      }
      actedAgents.add(agent.id)
      applied++
      continue
    }

    // Unrecognized action type
    rejected++
  }

  // Evaluate same-tick Multi-Agent Synergy Combos!
  const logCombo = (comboName, detail) => {
    f.metrics.synergyCombos = (f.metrics.synergyCombos || 0) + 1
    const msg = `[SYNERGY COMBO:${comboName}] ${f.name}: ${detail}`
    events.push(msg)
    recordPrivateEvent(state, factionId, msg)
    state.pendingComboEvents.push(msg)
  }

  for (const [did, dos] of stolenDistricts.entries()) {
    if (surveilledDistricts.has(did)) {
      const d = state.districtMap[did]
      if (d) d.heat = Math.max(0, d.heat - 4)
      f.agencyHeat = Math.max(0, f.agencyHeat - 3)
      f.intel += 4
      f.metrics.dossierPoints += 4
      f.morale = clampSpy(f.morale + 3, 0, 100)
      if (dos && !dos.inspectedBy.includes(factionId)) dos.inspectedBy.push(factionId)
      logCombo('surveil_steal_dossier', `coordinated recon+heist in ${d?.name || did} (+4 intel, +4 VP, -3 heat, +3 morale)`)
    }
  }
  for (const bdid of burnedDistricts) {
    const bd = state.districtMap[bdid]
    const matchedSurv = surveilledDistricts.has(bdid) || (bd && bd.neighbors.some((nid) => surveilledDistricts.has(nid)))
    if (matchedSurv) {
      f.intel += 4
      f.metrics.dossierPoints += 5
      f.morale = clampSpy(f.morale + 3, 0, 100)
      logCombo('surveil_burn_cover', `triangulated takedown in ${bd?.name || bdid} (+4 intel, +5 VP, +3 morale)`)
    }
  }
  if (plantedDropThisTick && retrievedDropThisTick) {
    f.funds += 6
    f.metrics.dossierPoints += 4
    f.agencyHeat = Math.max(0, f.agencyHeat - 4)
    f.morale = clampSpy(f.morale + 3, 0, 100)
    logCombo('deaddrop_relay_chain', `synchronized dead-drop handoff (+6 funds, +4 VP, -4 heat, +3 morale)`)
  }
  for (const fdid of forgedDistricts) {
    if (surveilledDistricts.has(fdid)) {
      f.intel += 3
      f.funds += 4
      f.morale = clampSpy(f.morale + 2, 0, 100)
      logCombo('surveil_forge_intel', `counter-disinfo trap verified in ${state.districtMap[fdid]?.name || fdid} (+3 intel, +4 funds, +2 morale)`)
    }
  }

  return { applied, rejected, events }
}

/** Advance world simulation by one tick: patrols, crackdowns, informants, double-agent leaks, dossier spawns. */
export function stepWorld(state) {
  const tickEvents = []

  // 0. Flush same-tick synergy combo events into tickEvents
  if (state.pendingComboEvents && state.pendingComboEvents.length > 0) {
    tickEvents.push(...state.pendingComboEvents)
    state.pendingComboEvents = []
  }

  // 0b. Cascading Emergent World Events
  if (state.worldEvent) {
    state.worldEvent.remainingTicks -= 1
    if (state.worldEvent.remainingTicks <= 0) {
      const endMsg = `[WORLD EVENT ENDED] ${state.worldEvent.title} has concluded.`
      tickEvents.push(endMsg)
      recordPublicEvent(state, endMsg)
      state.worldEvent = null
    }
  }
  if (!state.worldEvent && state.worldEventSchedule && state.worldEventSchedule.length > 0) {
    const nextIdx = state.worldEventSchedule.findIndex((ev) => state.tick >= ev.triggerTick)
    if (nextIdx >= 0) {
      const sched = state.worldEventSchedule.splice(nextIdx, 1)[0]
      const tpl = SPY_WORLD_EVENTS.find((e) => e.kind === sched.kind) || SPY_WORLD_EVENTS[0]
      state.worldEvent = {
        kind: tpl.kind,
        title: tpl.title,
        description: tpl.description,
        startedTick: state.tick,
        remainingTicks: tpl.duration,
      }
      state.worldEventHistory.push({ tick: state.tick, kind: tpl.kind, title: tpl.title })
      const startMsg = `[WORLD EVENT] ${tpl.title}: ${tpl.description}`
      tickEvents.push(startMsg)
      recordPublicEvent(state, startMsg)

      if (tpl.kind === 'diplomatic_summit') {
        const galaDistricts = state.districts.filter((d) => d.type === 'embassy' || d.type === 'bank' || d.type === 'archive')
        for (let i = 0; i < Math.min(2, galaDistricts.length); i++) {
          const gd = galaDistricts[(state.tick + i) % galaDistricts.length]
          spawnDossier(state, gd, state.rng, { genuine: true, valueMult: 2 })
          gd.patrolActive = true
        }
      } else if (tpl.kind === 'mole_amnesty_leak') {
        for (const ag of Object.values(state.agents)) {
          if (ag.status !== 'active') continue
          const d = state.districtMap[ag.districtId]
          if (d && d.type !== 'safe_house') {
            ag.cover = Math.max(10, ag.cover - 6)
            ag.exposure = Math.min(100, ag.exposure + 6)
          }
        }
        // Leak 1 hidden dead-drop per district if any exist
        for (const d of state.districts) {
          for (const dd of d.deadDrops) {
            for (const fid of state.factionOrder) {
              if (fid !== dd.ownerFactionId && !dd.discoveredBy.includes(fid)) {
                dd.discoveredBy.push(fid)
              }
            }
          }
        }
      }
    }
  }

  // 1. Safe-house & cipher-house banking for any active operatives resting there
  for (const ag of Object.values(state.agents)) {
    if (ag.status !== 'active' || ag.carrying.length === 0) continue
    const d = state.districtMap[ag.districtId]
    if (d.type === 'safe_house' || d.type === 'cipher_house') {
      while (ag.carrying.length > 0) {
        const dos = ag.carrying.pop()
        tickEvents.push(...extractDossierToVault(state, ag.factionId, dos, { viaCipherHouse: d.type === 'cipher_house' }))
      }
    }
  }

  // 2. Patrol sweep resolution on active patrol districts
  for (const ag of Object.values(state.agents)) {
    if (ag.status !== 'active') continue
    const d = state.districtMap[ag.districtId]
    if (!d.patrolActive || d.type === 'safe_house') continue
    if (ag.laidLowTick === state.tick) continue
    const f = state.factions[ag.factionId]
    const risk =
      0.08 +
      ag.exposure * 0.005 +
      ag.carrying.length * 0.14 +
      d.security * 0.04 +
      f.agencyHeat * 0.0025 -
      ag.cover * 0.003
    if (nextRand(state) < Math.max(0.04, Math.min(0.85, risk))) {
      ag.cover = Math.max(0, ag.cover - 20)
      ag.exposure = Math.min(100, ag.exposure + 16)
      f.agencyHeat = Math.min(100, f.agencyHeat + 5)
      f.morale = clampSpy(f.morale - 3, 0, 100)
      recordPrivateEvent(state, ag.factionId, `${ag.codename} was swept by a patrol in ${d.name} (cover ${ag.cover}).`)
      if (ag.cover <= 0) {
        tickEvents.push(blowAgent(state, ag, 'detained in patrol sweep'))
      }
    }
  }

  // 3. Faction stipends, informant yields, bank income, and crackdown checks
  for (const fid of state.factionOrder) {
    const f = state.factions[fid]
    f.funds += 5 + (f.bonuses.fundsPerTick || 0)
    f.intel += 2

    // Passive bank income if active operative or informant in a bank
    const bankNodes = state.districts.filter((d) => d.type === 'bank')
    for (const bd of bankNodes) {
      const hasPresence =
        (bd.informant && bd.informant.loyaltyFactionId === fid) ||
        f.agentIds.some((aid) => state.agents[aid].status === 'active' && state.agents[aid].districtId === bd.id)
      if (hasPresence) f.funds += 3
    }

    // Informant yields
    for (const d of state.districts) {
      if (d.informant && d.informant.loyaltyFactionId === fid) {
        f.intel += d.informant.value
        f.metrics.informantTicks += 1
        // Informants automatically spot rival agents & dead-drops in their district
        for (const ag of Object.values(state.agents)) {
          if (ag.factionId !== fid && ag.status === 'active' && ag.districtId === d.id) {
            ag.knownTo[fid] = Math.max(ag.knownTo[fid] || 0, 2)
          }
        }
        for (const dd of d.deadDrops) {
          if (dd.ownerFactionId !== fid && !dd.discoveredBy.includes(fid)) {
            dd.discoveredBy.push(fid)
          }
        }
      }
    }

    // Agency crackdown threshold check
    if (f.agencyHeat >= state.crackdownThreshold) {
      f.metrics.crackdowns++
      f.streak = 0
      f.morale = clampSpy(f.morale - 14, 0, 100)
      const seizedFunds = Math.min(12, f.funds)
      f.funds -= seizedFunds
      f.agencyHeat = Math.max(20, f.agencyHeat - 26)
      let worstAgent = null
      for (const aid of f.agentIds) {
        const ag = state.agents[aid]
        if (ag.status !== 'active') continue
        ag.cover = Math.max(0, ag.cover - 16)
        ag.exposure = Math.min(100, ag.exposure + 14)
        if (!worstAgent || ag.exposure > worstAgent.exposure) worstAgent = ag
      }
      const msg = `SECURITY CRACKDOWN hits ${f.name}! (-15 VP, -${seizedFunds} funds, cells disrupted)`
      tickEvents.push(msg)
      recordPublicEvent(state, msg)
      recordPrivateEvent(state, fid, msg)
      if (worstAgent && worstAgent.status === 'active') {
        tickEvents.push(blowAgent(state, worstAgent, 'swept in agency-wide crackdown'))
      }
    } else {
      f.agencyHeat = Math.max(0, f.agencyHeat - 3)
    }

    // Evaluate private Secret Agenda progress & completion
    evaluateSpyAgendaProgress(f)
    if (f.secretAgenda && !f.secretAgenda.completed && f.secretAgenda.progress >= f.secretAgenda.target) {
      f.secretAgenda.completed = true
      f.secretAgenda.completedTick = state.tick
      f.morale = clampSpy(f.morale + 8, 0, 100)
      recordPrivateEvent(
        state,
        fid,
        `SECRET AGENDA COMPLETED: "${f.secretAgenda.title}" (+${f.secretAgenda.bonusPoints} VP, +8 morale)!`,
      )
    }
  }

  // 4. Double-agent silent leaks!
  for (const mole of Object.values(state.agents)) {
    if (!mole.turnedBy || mole.status !== 'active') continue
    const handlerId = mole.turnedBy
    const victimId = mole.factionId
    // Leak one unrevealed dead-drop belonging to victimId
    let leakedDrop = false
    for (const d of state.districts) {
      for (const dd of d.deadDrops) {
        if (dd.ownerFactionId === victimId && !dd.discoveredBy.includes(handlerId)) {
          dd.discoveredBy.push(handlerId)
          recordPrivateEvent(state, handlerId, `Double agent leaked ${state.factions[victimId].name} dead-drop in ${d.name}!`)
          leakedDrop = true
          break
        }
      }
      if (leakedDrop) break
    }
    // Leak one active operative of victimId
    const victimAgents = state.factions[victimId].agentIds
      .map((id) => state.agents[id])
      .filter((a) => a.status === 'active')
    if (victimAgents.length > 0) {
      const targetLeak = victimAgents[state.tick % victimAgents.length]
      targetLeak.knownTo[handlerId] = Math.max(targetLeak.knownTo[handlerId] || 0, 2)
    }
  }

  // 5. Update district heat, patrol schedules, surveillance timers, and agent cooldowns
  for (const d of state.districts) {
    d.heat = Math.max(4, d.heat - 5)
    for (const fid of Object.keys(d.surveillance)) {
      d.surveillance[fid] -= 1
      if (d.surveillance[fid] <= 0) delete d.surveillance[fid]
    }
    if (d.type === 'safe_house') {
      d.patrolActive = false
    } else {
      const summitSpike = state.worldEvent?.kind === 'diplomatic_summit' ? 0.18 : 0
      const patrolProb = Math.min(0.85, (state.patrolIntensity + summitSpike) * (0.5 + d.heat / 70) + (d.security >= 4 ? 0.08 : 0))
      d.patrolActive = d.heat >= 48 || nextRand(state) < patrolProb
    }
  }

  const safeHouses = state.districts.filter((d) => d.type === 'safe_house')
  for (const ag of Object.values(state.agents)) {
    for (const fid of Object.keys(ag.knownTo)) {
      ag.knownTo[fid] -= 1
      if (ag.knownTo[fid] <= 0) delete ag.knownTo[fid]
    }
    if (ag.status === 'blown') {
      ag.cooldownTicks -= 1
      if (ag.cooldownTicks <= 0) {
        ag.status = 'active'
        ag.cover = 74
        ag.exposure = 18
        ag.knownTo = {}
        if (safeHouses.length > 0) {
          const sh = safeHouses[hashString(ag.id) % safeHouses.length]
          ag.districtId = sh.id
        }
        recordPrivateEvent(state, ag.factionId, `${ag.codename} returned to active duty under fresh cover.`)
      }
    }
  }

  // 6. Periodic fresh dossier spawns in high-value districts
  state.tick += 1
  if (state.tick < state.maxTicks && state.tick % state.dossierSpawnRate === 0) {
    const candidates = state.districts.filter((d) => d.type !== 'safe_house' && d.dossiers.length < 2)
    if (candidates.length > 0) {
      const spawnCount = candidates.length >= 6 ? 2 : 1
      for (let s = 0; s < spawnCount; s++) {
        const pick = candidates[Math.floor(nextRand(state) * candidates.length)]
        const dos = spawnDossier(state, pick, state.rng, { genuine: true })
        tickEvents.push(`New classified intel "${dos.title}" surfaced in ${pick.name}.`)
      }
    }
  }

  return {
    tickEvents,
    done: state.tick >= state.maxTicks,
  }
}

/** Score the completed (or in-progress) world and return standings + winner. */
export function scoreWorld(state) {
  const raw = state.factionOrder.map((fid) => {
    const f = state.factions[fid]
    const sc = computeFactionScore(state, fid)
    return {
      factionId: fid,
      name: f.name,
      personality: f.personality,
      score: sc.total,
      metrics: {
        dossiersExtracted: f.metrics.dossiersExtracted,
        dossierPoints: f.metrics.dossierPoints,
        informantsControlled: sc.controlledNow,
        doubleAgentsTurned: f.metrics.doubleAgentsTurned,
        coversBurned: f.metrics.coversBurned,
        deadDropsRelayed: f.metrics.deadDropsRelayed,
        deadDropsHijacked: f.metrics.deadDropsHijacked,
        forgeriesTriggered: f.metrics.forgeriesTriggered,
        forgeriesFallenFor: f.metrics.forgeriesFallenFor,
        forgeriesDetected: f.metrics.forgeriesDetected,
        crackdowns: f.metrics.crackdowns,
        agentsBlown: f.metrics.agentsBlown,
        agencyHeat: f.agencyHeat,
        funds: f.funds,
        intel: f.intel,
        morale: f.morale,
        synergyCombos: f.metrics.synergyCombos || 0,
        secretAgendaCompleted: Boolean(f.secretAgenda?.completed),
      },
    }
  })

  raw.sort(
    (a, b) =>
      b.score - a.score ||
      b.metrics.dossiersExtracted - a.metrics.dossiersExtracted ||
      a.metrics.crackdowns - b.metrics.crackdowns ||
      a.factionId.localeCompare(b.factionId),
  )

  const standings = raw.map((entry, idx) => ({ ...entry, rank: idx + 1 }))
  const winner = standings[0]
  const runnerUp = standings[1]
  const summary = `${state.title}: ${winner.name} wins (${winner.score} pts, ${winner.metrics.dossiersExtracted} dossiers, ${winner.metrics.informantsControlled} informants, ${winner.metrics.coversBurned} burns, ${winner.metrics.crackdowns} crackdowns) over ${runnerUp?.name ?? 'field'} (${runnerUp?.score ?? 0} pts).`

  return {
    standings,
    winnerId: winner.factionId,
    summary,
  }
}

// ============================================================================
// Baseline Faction Codebases (QuickJS TypeScript Doctrines + Worker Directives)
// Supports styles: 'weak_baseline', 'balanced', 'ghost', 'counterspy', 'disinfo'
// ============================================================================

const STRONG_DOCTRINE_TS = `
// Syndicate Espionage Tactical Doctrine — Bayesian Risk-Surface, EV/Heat Optimization & Mole-Detection
const actions: ActionProposal[] = [];
const nodes = ctx.nodes || [];
const nodeMap: Record<string, any> = {};
for (let i = 0; i < nodes.length; i++) nodeMap[nodes[i].id] = nodes[i];

const units = ctx.units || [];
const activeUnits = units.filter((u) => u.status === 'active');
if (activeUnits.length === 0) return actions;

const funds = Number(ctx.resources.funds || 0);
const intel = Number(ctx.resources.intel || 0);
const heat = Number(ctx.resources.agencyHeat || 0);
const limit = Number(ctx.resources.crackdownThreshold || 78);
const deadDrops = (ctx.extra && ctx.extra.deadDrops) || [];
const enemies = ctx.visibleEnemies || [];
const rivals = (ctx.extra && ctx.extra.rivals) || [];
const intelGraph = (ctx.extra && ctx.extra.intelGraph) || {};
const riskDistricts: Record<string, any> = intelGraph.districts || {};
const suspicionAgents: Record<string, number> = (intelGraph.suspicionPosterior && intelGraph.suspicionPosterior.agents) || {};
const maxMoleSuspicion = Number((intelGraph.suspicionPosterior && intelGraph.suspicionPosterior.maxAgentSuspicion) || 0);

// Helper: pick next step toward a set of target district IDs (bounded shallow BFS, fast in QuickJS)
function nextHop(startId: string, goalIds: Record<string, boolean>): string | null {
  const startNode = nodeMap[startId];
  if (!startNode) return null;
  if (goalIds[startId]) return null;
  const nbrs: string[] = startNode.neighbors || [];
  for (let i = 0; i < nbrs.length; i++) {
    if (goalIds[nbrs[i]]) return nbrs[i];
  }
  const visited: Record<string, boolean> = {};
  visited[startId] = true;
  const q: Array<{ id: string; first: string }> = [];
  for (let i = 0; i < nbrs.length; i++) {
    visited[nbrs[i]] = true;
    q.push({ id: nbrs[i], first: nbrs[i] });
  }
  let head = 0;
  while (head < q.length && head < 28) {
    const cur = q[head++];
    const cn = nodeMap[cur.id];
    if (!cn) continue;
    const cnbrs: string[] = cn.neighbors || [];
    for (let j = 0; j < cnbrs.length; j++) {
      const nid = cnbrs[j];
      if (goalIds[nid]) return cur.first;
      if (!visited[nid]) {
        visited[nid] = true;
        q.push({ id: nid, first: cur.first });
      }
    }
  }
  return nbrs.length ? nbrs[0] : null;
}

const safeGoals: Record<string, boolean> = {};
const cipherGoals: Record<string, boolean> = {};
const dossierGoals: Record<string, boolean> = {};
const informantGoals: Record<string, boolean> = {};
const forgeGoals: Record<string, boolean> = {};
const unmonitoredGoals: Record<string, boolean> = {};

// Expected-Value-per-Heat-Unit district scoring from intelGraph
let bestEvHeatId = '';
let bestEvHeatVal = -1;
for (let i = 0; i < nodes.length; i++) {
  const n = nodes[i];
  const rd = riskDistricts[n.id];
  if (n.type === 'safe_house') safeGoals[n.id] = true;
  if (n.type === 'cipher_house') {
    safeGoals[n.id] = true;
    cipherGoals[n.id] = true;
  }
  if (n.visibleDossiers && n.visibleDossiers.some((d: any) => d.knownForged !== true && !d.plantedByMe)) {
    dossierGoals[n.id] = true;
    const evPerHeat = rd ? Number(rd.evPerHeatUnit || 0) : 1;
    const sweepPen = rd ? Number(rd.sweepProbability || 0) * 3 : 0;
    const score = evPerHeat - sweepPen;
    if (score > bestEvHeatVal) {
      bestEvHeatVal = score;
      bestEvHeatId = n.id;
    }
  }
  if (n.hasInformant && !n.informantControlled) informantGoals[n.id] = true;
  if (n.type === 'embassy' || n.type === 'archive' || n.type === 'bank') forgeGoals[n.id] = true;
  if (!n.monitored && n.type !== 'safe_house') unmonitoredGoals[n.id] = true;
}

// 1st Delegation: Handler selects strategic posture for this tick
const heatRatio = heat / Math.max(1, limit);
const posture = await ctx.delegate(
  'handler',
  'Choose primary operational posture this tick',
  ['extract_dossier', 'relay_deaddrop', 'turn_informant', 'forge_disinfo', 'hunt_rivals', 'cool_heat'],
  {
    tick: ctx.tick,
    heatRatio: Number(heatRatio.toFixed(2)),
    heatHeadroom: intelGraph.heatHeadroom ?? (limit - heat),
    maxMoleSuspicion,
    topEvPerHeat: intelGraph.cipherCorrelation?.topEvPerHeatUnit || 0,
    funds,
    intel,
    visibleEnemies: enemies.length,
    deadDrops: deadDrops.length,
  }
);

// 2nd Delegation: Counterintel or Field Agent chooses tactical focus
const hasRivalDrop = deadDrops.some((dd: any) => !dd.isMine);
const tacticalRole = enemies.length > 0 || hasRivalDrop || maxMoleSuspicion >= 0.45 ? 'counterintel' : 'field_agent';
const tactic = await ctx.delegate(
  tacticalRole,
  tacticalRole === 'counterintel' ? 'Choose counter-intelligence tactical action' : 'Choose field operative tactic',
  tacticalRole === 'counterintel'
    ? ['burn_cover', 'hijack_deaddrop', 'surveil_sweep', 'recruit_mole']
    : ['verify_surveil', 'stealth_steal', 'deaddrop_relay', 'forge_trap'],
  {
    enemies: enemies.length,
    hasRivalDrop,
    maxMoleSuspicion,
    heatRatio: Number(heatRatio.toFixed(2)),
    funds,
    intel,
  }
);

let remFunds = funds;
let remIntel = intel;

for (let idx = 0; idx < activeUnits.length; idx++) {
  const ag = activeUnits[idx];
  const node = nodeMap[ag.districtId];
  if (!node) continue;
  const rd = riskDistricts[ag.districtId] || {};
  const sweepProb = Number(rd.sweepProbability || 0);
  const coverDecay = Number(rd.coverDecayRate || 0);
  const mySuspicion = Number(suspicionAgents[ag.id] || 0);

  // Emergency self-preservation using coverDecayRate & sweepProbability
  if (
    ag.cover <= Math.max(38, coverDecay * 1.4) ||
    ag.exposure >= 68 ||
    (heatRatio >= 0.72 && (posture === 'cool_heat' || ag.inSafeHouse || ag.exposure >= 35))
  ) {
    // Bayesian mole-detection gate: only plant emergency dead-drop if mole suspicion is low!
    if (ag.carryingCount > 0 && !ag.inSafeHouse && remFunds >= 4 && ag.cover <= 45 && mySuspicion < 0.45 && sweepProb < 0.45) {
      actions.push(ctx.act('plant_deaddrop', { actorId: ag.id }));
      remFunds -= 4;
      continue;
    }
    actions.push(ctx.act('lay_low', { actorId: ag.id }));
    continue;
  }

  // Always hijack a discovered rival dead-drop in our current district!
  const rivalDropHere = deadDrops.find((dd: any) => dd.districtId === ag.districtId && !dd.isMine);
  if (rivalDropHere) {
    actions.push(ctx.act('retrieve_deaddrop', { actorId: ag.id, target: rivalDropHere.id }));
    continue;
  }

  // Retrieve our own dead-drop if a clean courier/agent is on it (especially with dossiers)
  const myDropHere = deadDrops.find((dd: any) => dd.districtId === ag.districtId && dd.isMine && dd.dossierCount > 0);
  if (myDropHere && (ag.role === 'courier' || ctx.tick >= ctx.maxTicks - 4 || myDropHere.createdTick < ctx.tick)) {
    actions.push(ctx.act('retrieve_deaddrop', { actorId: ag.id, target: myDropHere.id }));
    continue;
  }

  // Counter-intel opportunities against visible enemies in range
  const enemyHere = enemies.find((e: any) => e.status === 'active' && e.districtId === ag.districtId);
  const enemyNear = enemies.find(
    (e: any) => e.status === 'active' && (e.districtId === ag.districtId || (node.neighbors || []).includes(e.districtId))
  );

  if (enemyHere && !enemyHere.isDoubleAgentForMe && tactic === 'recruit_mole' && remFunds >= 12 && remIntel >= 6) {
    actions.push(ctx.act('turn_informant', { actorId: ag.id, target: enemyHere.id }));
    remFunds -= 12;
    remIntel -= 6;
    continue;
  }

  if (
    enemyNear &&
    !enemyNear.isDoubleAgentForMe &&
    (posture === 'hunt_rivals' || tactic === 'burn_cover' || ag.role === 'counterspy') &&
    remFunds >= 5 &&
    remIntel >= 5 &&
    heatRatio < 0.78
  ) {
    actions.push(ctx.act('burn_cover', { actorId: ag.id, target: enemyNear.id }));
    remFunds -= 5;
    remIntel -= 5;
    continue;
  }

  // If carrying dossiers: Bayesian mole-check before dead-drop relay, and cipherCorrelation routing!
  if (ag.carryingCount > 0) {
    const hasUnverified = (ag.carrying || []).some((c: any) => !c.verified);
    if (hasUnverified && remFunds >= 3 && (tactic === 'verify_surveil' || ag.role === 'counterspy' || Number(rd.informationEntropy || 0) >= 0.65)) {
      actions.push(ctx.act('surveil', { actorId: ag.id, target: ag.districtId }));
      remFunds -= 3;
      continue;
    }
    // Bayesian mole-detection before dead-drop relay: if suspected mole, purge via counter-surveillance or route directly to safe/cipher house!
    if (mySuspicion >= 0.45 && remFunds >= 3 && node.surveilledTicks === 0 && node.type !== 'safe_house') {
      actions.push(ctx.act('surveil', { actorId: ag.id, target: ag.districtId }));
      remFunds -= 3;
      continue;
    }
    if (
      (posture === 'relay_deaddrop' || tactic === 'deaddrop_relay') &&
      mySuspicion < 0.42 &&
      sweepProb < 0.4 &&
      remFunds >= 4 &&
      node.type !== 'safe_house' &&
      node.type !== 'cipher_house'
    ) {
      actions.push(ctx.act('plant_deaddrop', { actorId: ag.id }));
      remFunds -= 4;
      continue;
    }
    // Prefer cipher_house via cipherCorrelation if within 2 hops and safe!
    const cc = rd.cipherCorrelation || {};
    const preferCipher = cc.nearestCipherHouseId && Number(cc.hopsToCipherHouse || 9) <= 2 && sweepProb < 0.35 && ag.cover >= 55;
    const hop = preferCipher ? nextHop(ag.districtId, cipherGoals) : nextHop(ag.districtId, safeGoals);
    if (hop) {
      actions.push(ctx.act('infiltrate', { actorId: ag.id, target: hop }));
      continue;
    }
    actions.push(ctx.act('lay_low', { actorId: ag.id }));
    continue;
  }

  // Check dossiers in current district using EV-per-heat-unit & informationEntropy
  const cleanDossiers = (node.visibleDossiers || []).filter((d: any) => d.knownForged !== true && !d.plantedByMe);
  const unverifiedHere = cleanDossiers.some((d: any) => !d.verified);
  if (cleanDossiers.length > 0) {
    if (
      unverifiedHere &&
      remFunds >= 3 &&
      (tactic === 'verify_surveil' || tactic === 'surveil_sweep' || Number(rd.informationEntropy || 0) >= 0.72) &&
      node.surveilledTicks === 0
    ) {
      actions.push(ctx.act('surveil', { actorId: ag.id, target: ag.districtId }));
      remFunds -= 3;
      continue;
    }
    const evHeatOk = Number(rd.evPerHeatUnit || 1.5) >= (heatRatio >= 0.55 ? 1.8 : 0.6);
    if (heatRatio < 0.8 && evHeatOk) {
      actions.push(ctx.act('steal_dossier', { actorId: ag.id, target: cleanDossiers[0].id }));
      continue;
    }
  }

  // Disinformation / framing play
  if (
    (posture === 'forge_disinfo' || tactic === 'forge_trap') &&
    node.type !== 'safe_house' &&
    remFunds >= 6 &&
    remIntel >= 4 &&
    rivals.length > 0 &&
    idx === activeUnits.length - 1
  ) {
    const hotRival = rivals.find((r: any) => r.approxHeatBand === 'critical') || rivals[ctx.tick % rivals.length];
    actions.push(ctx.act('forge_intel', { actorId: ag.id, target: hotRival.id }));
    remFunds -= 6;
    remIntel -= 4;
    continue;
  }

  // Turn local informant if available and affordable
  if (
    node.hasInformant &&
    !node.informantControlled &&
    remFunds >= 10 &&
    remIntel >= 4 &&
    (posture === 'turn_informant' || node.informantValue >= 3 || remFunds >= 20)
  ) {
    actions.push(ctx.act('turn_informant', { actorId: ag.id }));
    remFunds -= 10;
    remIntel -= 4;
    continue;
  }

  // Active surveillance when unmonitored, hunting rivals, or Bayesian suspicion is elevated
  if (
    remFunds >= 3 &&
    node.surveilledTicks === 0 &&
    node.type !== 'safe_house' &&
    (tactic === 'surveil_sweep' || ag.role === 'counterspy' || remIntel < 8 || mySuspicion >= 0.42)
  ) {
    actions.push(ctx.act('surveil', { actorId: ag.id, target: ag.districtId }));
    remFunds -= 3;
    continue;
  }

  // Move toward highest-EV-per-heat-unit objective
  const dropGoals: Record<string, boolean> = {};
  for (let d = 0; d < deadDrops.length; d++) {
    if (!deadDrops[d].isMine || deadDrops[d].dossierCount > 0) dropGoals[deadDrops[d].districtId] = true;
  }
  const enemyGoals: Record<string, boolean> = {};
  for (let e = 0; e < enemies.length; e++) {
    if (enemies[e].status === 'active' && !enemies[e].isDoubleAgentForMe) enemyGoals[enemies[e].districtId] = true;
  }

  let hop: string | null = null;
  if (Object.keys(dropGoals).length > 0 && (tactic === 'hijack_deaddrop' || ag.role === 'courier')) {
    hop = nextHop(ag.districtId, dropGoals);
  }
  if (!hop && posture === 'hunt_rivals' && Object.keys(enemyGoals).length > 0) {
    hop = nextHop(ag.districtId, enemyGoals);
  }
  if (!hop && bestEvHeatId) {
    const topGoal: Record<string, boolean> = {};
    topGoal[bestEvHeatId] = true;
    hop = nextHop(ag.districtId, topGoal);
  }
  if (!hop && Object.keys(dossierGoals).length > 0) {
    hop = nextHop(ag.districtId, dossierGoals);
  }
  if (!hop && posture === 'turn_informant' && Object.keys(informantGoals).length > 0) {
    hop = nextHop(ag.districtId, informantGoals);
  }
  if (!hop && posture === 'forge_disinfo' && Object.keys(forgeGoals).length > 0) {
    hop = nextHop(ag.districtId, forgeGoals);
  }
  if (!hop && Object.keys(unmonitoredGoals).length > 0) {
    hop = nextHop(ag.districtId, unmonitoredGoals);
  }
  if (!hop) {
    const nbrs: string[] = node.neighbors || [];
    // Choose neighbor with lowest sweepProbability among alternatives
    let bestNbr: string | null = null;
    let bestNbrScore = -1e9;
    for (let k = 0; k < nbrs.length; k++) {
      const nid = nbrs[k];
      const nrd = riskDistricts[nid];
      const sc = (nrd ? Number(nrd.evPerHeatUnit || 0) - Number(nrd.sweepProbability || 0) * 4 : 0) + ((ctx.tick + idx + k) % 2) * 0.05;
      if (sc > bestNbrScore) {
        bestNbrScore = sc;
        bestNbr = nid;
      }
    }
    hop = bestNbr;
  }

  if (hop) {
    actions.push(ctx.act('infiltrate', { actorId: ag.id, target: hop }));
  } else {
    actions.push(ctx.act('lay_low', { actorId: ag.id }));
  }
}

// Occasional diplomatic signal / misdirection
if (ctx.tick % 6 === 2 && rivals.length > 0) {
  const targetRival = rivals[ctx.tick % rivals.length];
  actions.push(ctx.send(targetRival.id, 'Patrol activity rising near central embassies; propose mutual restraint.', 'diplomacy'));
}

return actions;
`

const WEAK_DOCTRINE_TS = `
const actions: ActionProposal[] = [];
const nodes = ctx.nodes || [];
const nodeMap: Record<string, any> = {};
for (let i = 0; i < nodes.length; i++) nodeMap[nodes[i].id] = nodes[i];
const activeUnits = (ctx.units || []).filter((u) => u.status === 'active');
if (!activeUnits.length) return actions;

// Weak baseline delegates vaguely and ignores heat, verification, and safe-house routing
const pick = await ctx.delegate(
  'handler',
  'What should agents do?',
  ['wander', 'grab_anything', 'burn_blind'],
  { tick: ctx.tick }
);

for (let i = 0; i < activeUnits.length; i++) {
  const ag = activeUnits[i];
  const node = nodeMap[ag.districtId];
  if (!node) continue;
  const dossiers = node.visibleDossiers || [];
  if (pick === 'grab_anything' && dossiers.length > 0 && ag.carryingCount < 2) {
    actions.push(ctx.act('steal_dossier', { actorId: ag.id, target: dossiers[0].id }));
    continue;
  }
  const nbrs: string[] = node.neighbors || [];
  if (nbrs.length > 0) {
    actions.push(ctx.act('infiltrate', { actorId: ag.id, target: nbrs[(ctx.tick + i) % nbrs.length] }));
  }
}
return actions;
`

const DIRECTIVES_BY_STYLE = {
  weak_baseline: {
    handler:
      'Maybe think about doing something in the city whenever possible and keep moving around randomly while hoping things work out eventually across all districts without worrying too much about heat or verification or security sweeps or dead-drops or informants or anything specific; sometimes wander around aimlessly and maybe grab_anything if you happen to bump into it, or maybe do nothing in particular because every district looks kind of similar and long rambling instructions make it really hard for a small tactical model to figure out what matters most on any given turn of the espionage match.',
    field_agent: 'Just wander around and grab whatever file is lying nearby without checking if it is fake.',
    counterintel: 'Ignore patrols and rivals unless something obvious happens.',
  },
  balanced: {
    handler:
      'Prioritize extract_dossier and turn_informant early; favor relay_deaddrop when carrying hot files; always cool_heat when heatRatio exceeds 0.72; never ignore crackdowns.',
    field_agent:
      'Prioritize verify_surveil before stealing unverified files; favor deaddrop_relay for couriers and stealth_steal on confirmed genuine dossiers.',
    counterintel:
      'Prioritize hijack_deaddrop and burn_cover on exposed rivals; favor surveil_sweep to uncover hidden caches and double agents.',
  },
  ghost: {
    handler:
      'Prioritize cool_heat and relay_deaddrop and extract_dossier; avoid hunt_rivals; keep agencyHeat far below crackdown threshold.',
    field_agent:
      'Always verify_surveil first to spot forgeries and patrols; prioritize deaddrop_relay to drop heat and bank clean dossiers.',
    counterintel:
      'Prioritize surveil_sweep and hijack_deaddrop silently; avoid loud burn_cover unless heat is low.',
  },
  counterspy: {
    handler:
      'Prioritize hunt_rivals and turn_informant and extract_dossier; use cool_heat only when heatRatio is critical.',
    field_agent:
      'Prioritize verify_surveil and stealth_steal; avoid forge_trap when counter-intel targets are nearby.',
    counterintel:
      'Always prioritize burn_cover and hijack_deaddrop and recruit_mole on exposed rivals; favor surveil_sweep to track cells.',
  },
  disinfo: {
    handler:
      'Prioritize forge_disinfo and extract_dossier and turn_informant; frame high-heat rivals toward crackdowns while banking clean dossiers.',
    field_agent:
      'Prioritize forge_trap in embassies and archives and verify_surveil to avoid enemy decoys; favor stealth_steal on verified files.',
    counterintel:
      'Prioritize surveil_sweep and hijack_deaddrop and burn_cover when rivals step into traps.',
  },
}

const STRATEGIES_BY_STYLE = {
  weak_baseline:
    '# Weak Baseline Playbook\nReckless, unfocused wandering without forgery checks, dead-drop relays, or heat control.\n',
  balanced:
    '# Balanced Directorate Playbook\nVerify dossiers via surveillance, extract genuine files through safe/cipher houses or dead-drop relays, secure key informants, and cool heat before crackdowns.\n',
  ghost:
    '# Ghost Network Playbook\nMaintain ultra-low heat, verify every dossier before lifting, hand off hot contraband via dead-drops, and avoid noisy cover burns.\n',
  counterspy:
    '# Counterspy Playbook\nBlanket contested hubs with surveillance, hunt and burn rival operatives, hijack exposed dead-drops, and turn compromised foes into double agents.\n',
  disinfo:
    '# Disinformation Playbook\nSeed enticing forged decoys in embassies and archives, frame the hottest rival over the crackdown threshold, and extract verified files cleanly.\n',
}

/** Return baseline faction codebase (`{ doctrine, directives, strategy }`) for a given style. */
export function baselineCodebase(worldSpec, factionId, style = 'balanced') {
  const normalized = DIRECTIVES_BY_STYLE[style] ? style : 'balanced'
  return {
    doctrine: normalized === 'weak_baseline' ? WEAK_DOCTRINE_TS.trim() : STRONG_DOCTRINE_TS.trim(),
    directives: { ...DIRECTIVES_BY_STYLE[normalized] },
    strategy: STRATEGIES_BY_STYLE[normalized],
  }
}
