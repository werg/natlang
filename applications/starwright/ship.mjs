// Exact physical simulation for the starship ISV Meridian across a branching 6-column generative star chart.
// Runs deterministically at 4 ticks/sec (scalable 1x/2x/4x or paused).

export const ROOM_IDS = ['Bridge', 'Reactor', 'Shields', 'Weapons', 'Engines', 'Medbay', 'CargoAirlock']

export const POWER_SYSTEMS = ['shields', 'weapons', 'engines', 'lifeSupport', 'drones']

export const SYSTEM_TO_ROOM = {
  shields: 'Shields',
  weapons: 'Weapons',
  engines: 'Engines',
  lifeSupport: 'Medbay',
  drones: 'CargoAirlock',
}

export const ROOM_TO_SYSTEM = {
  Shields: 'shields',
  Weapons: 'weapons',
  Engines: 'engines',
  Medbay: 'lifeSupport',
  CargoAirlock: 'drones',
}

export const CIRCUIT_THERMAL_THRESHOLD = 88

export const ENEMY_SYSTEMS = ['shields', 'weapons', 'engines', 'hull']

export const HACKABLE_SYSTEMS = ['shields', 'weapons']

export const SECTOR_ARCHETYPES = [
  'trade_outpost',
  'ion_nebula',
  'derelict_hulk',
  'pirate_ambush',
  'ancient_anomaly',
  'distress_beacon',
]

export const ROOM_BLUEPRINTS = {
  Bridge: {
    id: 'Bridge',
    label: 'Bridge',
    system: 'bridge',
    x: 345,
    y: 120,
    w: 84,
    h: 64,
    crewOfficer: 'lyra',
    neighbors: ['Weapons', 'Shields'],
  },
  Weapons: {
    id: 'Weapons',
    label: 'Weapons',
    system: 'weapons',
    x: 245,
    y: 66,
    w: 88,
    h: 56,
    crewOfficer: 'voss',
    neighbors: ['Bridge', 'Reactor', 'Medbay'],
  },
  Shields: {
    id: 'Shields',
    label: 'Shields',
    system: 'shields',
    x: 245,
    y: 174,
    w: 88,
    h: 56,
    crewOfficer: null,
    neighbors: ['Bridge', 'Reactor', 'CargoAirlock'],
  },
  Reactor: {
    id: 'Reactor',
    label: 'Reactor',
    system: 'reactor',
    x: 165,
    y: 120,
    w: 78,
    h: 68,
    crewOfficer: 'kael',
    neighbors: ['Weapons', 'Shields', 'Medbay', 'CargoAirlock', 'Engines'],
  },
  Medbay: {
    id: 'Medbay',
    label: 'Medbay',
    system: 'medbay',
    x: 135,
    y: 52,
    w: 84,
    h: 52,
    crewOfficer: 'nora',
    neighbors: ['Weapons', 'Reactor', 'Engines'],
  },
  CargoAirlock: {
    id: 'CargoAirlock',
    label: 'Cargo & Airlock',
    system: 'airlock',
    x: 135,
    y: 188,
    w: 84,
    h: 52,
    crewOfficer: null,
    neighbors: ['Shields', 'Reactor', 'Engines'],
  },
  Engines: {
    id: 'Engines',
    label: 'Engines',
    system: 'engines',
    x: 56,
    y: 120,
    w: 76,
    h: 80,
    crewOfficer: null,
    neighbors: ['Reactor', 'Medbay', 'CargoAirlock'],
  },
}

// Archetype blueprints used to generate the 6-column branching DAG star chart.
export const ARCHETYPE_BLUEPRINTS = {
  trade_outpost: {
    archetype: 'trade_outpost',
    label: 'Trade Outpost',
    icon: '⚖',
    factionIcon: 'GUILD',
    theme: 'cinder-amber',
    hazard: 'asteroids',
    hazardLabel: 'Micrometeoroid Belt',
    names: ['Basalt Freeport', 'Cinder Exchange', 'Kepler Anchorage', 'Valkyr Depot'],
    factions: ['Cinder Mining Guild', 'Freeport Syndicate', 'Outer Rim Caravan'],
    shipClass: 'barge',
    disposition: 'neutral',
    salvageYield: 30,
    threatBase: 1,
  },
  ion_nebula: {
    archetype: 'ion_nebula',
    label: 'Ion Nebula',
    icon: '⚡',
    factionIcon: 'SCAV',
    theme: 'ion-violet',
    hazard: 'ion_storm',
    hazardLabel: 'Ion Storm',
    names: ['Vesper Ion Cloud', 'Maelstrom Drift', 'Arcane Veil', 'Cobalt Tempest'],
    factions: ['Vesper Scavengers', 'Null-Field Raiders', 'Stormwrights'],
    shipClass: 'corvette',
    disposition: 'hostile',
    salvageYield: 28,
    threatBase: 2,
  },
  derelict_hulk: {
    archetype: 'derelict_hulk',
    label: 'Derelict Hulk',
    icon: '☠',
    factionIcon: 'DRLCT',
    theme: 'nebula-blue',
    hazard: 'none',
    hazardLabel: 'Debris Field',
    names: ['Grave of Icarus', 'Shattered Meridian', 'Hulk of Borealis', 'Silent Yard'],
    factions: ['Lost Survey Corps', 'Pre-Collapse Navy', 'Free Merchant Union'],
    shipClass: 'derelict',
    disposition: 'cautious',
    salvageYield: 38,
    threatBase: 1,
  },
  pirate_ambush: {
    archetype: 'pirate_ambush',
    label: 'Pirate Ambush',
    icon: '⚔',
    factionIcon: 'CORSR',
    theme: 'crimson-void',
    hazard: 'none',
    hazardLabel: 'Interdiction Web',
    names: ['Siren Blockade', 'Red Wake', 'Corsair Strait', 'Kestrel Ambush'],
    factions: ['Siren Corsairs', 'Crimson Privateers', 'Iron Fang Cartel'],
    shipClass: 'frigate',
    disposition: 'hostile',
    salvageYield: 26,
    threatBase: 3,
  },
  ancient_anomaly: {
    archetype: 'ancient_anomaly',
    label: 'Ancient Anomaly',
    icon: '✦',
    factionIcon: 'ANOM',
    theme: 'solar-gold',
    hazard: 'solar_flare',
    hazardLabel: 'Solar Flare Surges',
    names: ['Helios Corona', 'Chronos Rift', 'Aether Monolith', 'Sunken Singularity'],
    factions: ['Autonomous Swarm', 'Precursor Sentinel', 'Archon Relay'],
    shipClass: 'carrier',
    disposition: 'cautious',
    salvageYield: 34,
    threatBase: 2,
  },
  distress_beacon: {
    archetype: 'distress_beacon',
    label: 'Distress Beacon',
    icon: '📡',
    factionIcon: 'SOS',
    theme: 'nebula-blue',
    hazard: 'none',
    hazardLabel: 'Unverified Signal',
    names: ['Aurelia Transit', 'Echo Relay 4', 'Pale Beacon', 'Lazarus Drift'],
    factions: ['Free Merchant Union', 'Stranded Colonists', 'Siren Baiters'],
    shipClass: 'derelict',
    disposition: 'cautious',
    salvageYield: 30,
    threatBase: 2,
  },
  hypergate_dreadnought: {
    archetype: 'hypergate_dreadnought',
    label: 'Hypergate Dreadnought',
    icon: '◎',
    factionIcon: 'DOMIN',
    theme: 'hypergate-cyan',
    hazard: 'hypergate_surge',
    hazardLabel: 'Hypergate Alignment',
    names: ['Homeward Hypergate'],
    factions: ['Dominion Fleet'],
    shipClass: 'dreadnought',
    disposition: 'hostile',
    salvageYield: 40,
    threatBase: 3,
  },
}

// Legacy 6-sector reference array kept for compatibility & column templates.
export const SECTORS = [
  {
    index: 0,
    id: 'aurelia-transit',
    name: 'Aurelia Transit',
    archetype: 'distress_beacon',
    theme: 'nebula-blue',
    hazard: 'none',
    hazardLabel: 'Clear Drift',
    description: 'An eerie transit lane where the derelict freighter SS Halcyon transmits an intermittent distress beacon.',
    anomalyNarrative: 'Subspace ghost echoes bounce off cryo-hull plating along the dead trade lane.',
    derelictLog: 'LOG // HALCYON-9: Reactor scrammed during ion squall. Crew evacuated to Pod 4; cargo locks sealed.',
    tradeBargain: 'Polite diagnostic handshake yields +15 scrap, +1 fuel, and safe boarding access.',
    techRewardName: 'Cryo-Foam Nanites',
    salvageYield: 28,
    enemy: {
      name: 'HALCYON-9 Core',
      vessel: 'SS Halcyon',
      shipClass: 'derelict',
      faction: 'Free Merchant Union',
      disposition: 'cautious',
      hull: 55,
      maxHull: 55,
      shields: 20,
      maxShields: 20,
      weapons: [
        { id: 'pd-laser', kind: 'laser', name: 'Defense Laser', charge: 0, chargeRate: 5, damage: 7, fireChance: 0.25 },
      ],
      bio: 'Damaged cargo freighter AI clinging to emergency capacitors, guarding salvageable fuel cells and scrap.',
      wants: 'Diagnostic reassurance or polite salvage authorization; turns hostile if fired upon or aggressively looted.',
      greeting: 'HALCYON-9 // EMERGENCY BEACON: Hull breached. Identify yourself before approaching cargo locks.',
      bountyScrap: 32,
      bountyFuel: 1,
    },
  },
  {
    index: 1,
    id: 'vesper-ion-nebula',
    name: 'Vesper Ion Nebula',
    archetype: 'ion_nebula',
    theme: 'ion-violet',
    hazard: 'ion_storm',
    hazardLabel: 'Ion Storm',
    description: 'Charged plasma clouds steadily sap shield capacitors while a scavenger corvette stalks incoming vessels.',
    anomalyNarrative: 'Static discharges braid across the outer hull, bleeding capacitor charge into violet mist.',
    derelictLog: 'INTERCEPT: "Wait till the storm strips their shields, then hit their reactor."',
    tradeBargain: '20 scrap tribute for safe escort out of the plasma cloud.',
    techRewardName: 'Ion-Hardened Capacitor',
    salvageYield: 24,
    enemy: {
      name: 'Captain Skarr',
      vessel: 'Rustjack',
      shipClass: 'corvette',
      faction: 'Vesper Scavengers',
      disposition: 'hostile',
      hull: 75,
      maxHull: 75,
      shields: 40,
      maxShields: 40,
      weapons: [
        { id: 'ion-cannon', kind: 'ion', name: 'Ion Cannon', charge: 15, chargeRate: 7, damage: 14, fireChance: 0.1 },
        { id: 'pulse-laser', kind: 'laser', name: 'Pulse Laser', charge: 0, chargeRate: 6.5, damage: 9, fireChance: 0.3 },
      ],
      bio: 'Opportunistic scavenger raider who strips disabled ships in the ion clouds, but respects superior firepower or quick scrap bribes.',
      wants: '20 scrap tribute, or a convincing reason to pick an easier target.',
      greeting: 'Rustjack on open band: Your shields are bleeding out in this storm, Meridian. Drop 20 scrap or we carve your reactor.',
      bountyScrap: 40,
      bountyFuel: 1,
    },
  },
  {
    index: 2,
    id: 'cinder-asteroid-belt',
    name: 'Cinder Asteroid Belt',
    archetype: 'trade_outpost',
    theme: 'cinder-amber',
    hazard: 'asteroids',
    hazardLabel: 'Micrometeoroid Barrage',
    description: 'Drifting basalt shards hammer unshielded hulls. A Mining Guild barge holds position behind a shield buoy.',
    anomalyNarrative: 'Magnetic ore veins create dense debris corridors around the guild anchorage.',
    derelictLog: 'GUILD BEACON: Automated rock-deflector grid active at 74%. Dock on vector 118.',
    tradeBargain: '20 scrap for +2 fuel rods, +25 hull plate, or +2 missiles.',
    techRewardName: 'Ablative Hull Matrix',
    salvageYield: 35,
    enemy: {
      name: 'Foreman Orla',
      vessel: 'Basalt-9',
      shipClass: 'barge',
      faction: 'Cinder Mining Guild',
      disposition: 'neutral',
      hull: 90,
      maxHull: 90,
      shields: 55,
      maxShields: 55,
      weapons: [
        { id: 'mining-beam', kind: 'laser', name: 'Thermal Cutter', charge: 0, chargeRate: 5.5, damage: 12, fireChance: 0.45 },
      ],
      bio: 'Pragmatic Mining Guild foreman trading refined fuel, hull patches, and warheads for raw ship-grade scrap.',
      wants: 'Fair trade in scrap (e.g. 20 scrap for +2 fuel or +25 hull repair or +2 missiles).',
      greeting: 'Basalt-9 Guild Barge: Watch the rockfall, Meridian. We have fuel rods, missiles, and hull plate if you have scrap.',
      bountyScrap: 45,
      bountyFuel: 2,
    },
  },
  {
    index: 3,
    id: 'siren-blockade',
    name: 'Siren Blockade',
    archetype: 'pirate_ambush',
    theme: 'crimson-void',
    hazard: 'none',
    hazardLabel: 'Blockade Interdiction',
    description: 'Corsair patrol buoys jam jump signatures while a heavily armed frigate demands transit tribute.',
    anomalyNarrative: 'Jammer buoys paint false missile signatures across tactical scopes.',
    derelictLog: 'BLACK-BOX // MS VALE: "Their breacher pods tore straight through our shields—deploy chaff!"',
    tradeBargain: '30 scrap toll for blockade transit codes, or intimidate them with strong weapons.',
    techRewardName: 'Aegis ECM Core',
    salvageYield: 26,
    enemy: {
      name: 'Corsair Vance',
      vessel: "Valkyrie's Fang",
      shipClass: 'frigate',
      faction: 'Siren Corsairs',
      disposition: 'hostile',
      hull: 105,
      maxHull: 105,
      shields: 65,
      maxShields: 65,
      weapons: [
        { id: 'heavy-laser', kind: 'laser', name: 'Twin Lance', charge: 10, chargeRate: 7, damage: 13, fireChance: 0.35 },
        { id: 'missile-pod', kind: 'missile', name: 'Breacher Missile', charge: 0, chargeRate: 4.8, damage: 16, fireChance: 0.45 },
      ],
      bio: 'Disciplined blockade commander who prefers profitable tolls over costly hull damage, and can be bluffed or negotiated with.',
      wants: '30 scrap toll, or a credible military bluff / diplomatic leverage to grant safe passage.',
      greeting: "Valkyrie's Fang: Siren lane is closed. Wire 30 scrap for transit codes, or test your shields against our missiles.",
      bountyScrap: 55,
      bountyFuel: 1,
    },
  },
  {
    index: 4,
    id: 'helios-solar-flare',
    name: 'Helios Solar Flare',
    archetype: 'ancient_anomaly',
    theme: 'solar-gold',
    hazard: 'solar_flare',
    hazardLabel: 'Solar Flare Surges',
    description: 'A raging yellow-white giant hurls periodic radiation waves that ignite unshielded decks while a rogue carrier hunts.',
    anomalyNarrative: 'Precursor solar-collector rings orbit the corona, amplifying periodic geomagnetic flares.',
    derelictLog: 'PRECURSOR ARCHIVE: Maintenance override protocol 77-Alpha still responds on low-band laser.',
    tradeBargain: 'Transmit Fleet Maintenance clearance or board weakened carrier for Precursor tech.',
    techRewardName: 'Precursor Flux Coil',
    salvageYield: 30,
    enemy: {
      name: 'SWARM-07',
      vessel: 'Carrier Swarm-07',
      shipClass: 'carrier',
      faction: 'Autonomous Swarm',
      disposition: 'hostile',
      hull: 115,
      maxHull: 115,
      shields: 70,
      maxShields: 70,
      weapons: [
        { id: 'swarm-laser', kind: 'laser', name: 'Drone Volley', charge: 10, chargeRate: 7.5, damage: 12, fireChance: 0.35 },
        { id: 'swarm-missile', kind: 'missile', name: 'Seeker Pod', charge: 0, chargeRate: 5.2, damage: 15, fireChance: 0.4 },
      ],
      bio: 'A corrupted salvage-carrier AI operating on rigid resource protocols; can occasionally be pacified with protocol overrides or data trades.',
      wants: 'Harvest intact reactor alloys, unless convinced Meridian carries an authorized Fleet Maintenance signature.',
      greeting: 'SWARM-07 // SIGNAL DETECTED: Unregistered hull in corona perimeter. Preparing disassembly beams.',
      bountyScrap: 65,
      bountyFuel: 2,
    },
  },
  {
    index: 5,
    id: 'homeward-hypergate',
    name: 'Homeward Hypergate',
    archetype: 'hypergate_dreadnought',
    theme: 'hypergate-cyan',
    hazard: 'hypergate_surge',
    hazardLabel: 'Hypergate Alignment',
    description: 'The Homeward Hypergate spins up ahead! Hold together through the Imperial Dreadnought Sovereign and trigger the gate jump!',
    anomalyNarrative: 'The monumental ring-aperture resonates at harmonic peak, bending starlight into a blue-gold tunnel home.',
    derelictLog: 'FLEET BROADCAST: Quarantine Order Nine remains active—all unauthorized transits will be intercepted.',
    tradeBargain: 'Convince Admiral Korr of civilian distress for emergency clearance, or outlast the siege.',
    techRewardName: 'Hypergate Resonator',
    salvageYield: 40,
    enemy: {
      name: 'Admiral Korr',
      vessel: 'INS Sovereign',
      shipClass: 'dreadnought',
      faction: 'Dominion Fleet',
      disposition: 'hostile',
      hull: 145,
      maxHull: 145,
      shields: 90,
      maxShields: 90,
      weapons: [
        { id: 'dread-lance', kind: 'laser', name: 'Nova Lance', charge: 12, chargeRate: 7.5, damage: 15, fireChance: 0.4 },
        { id: 'dread-ion', kind: 'ion', name: 'Disruptor Array', charge: 0, chargeRate: 5.8, damage: 18, fireChance: 0.15 },
        { id: 'dread-missile', kind: 'missile', name: 'Siege Torpedo', charge: 0, chargeRate: 4.2, damage: 18, fireChance: 0.5 },
      ],
      bio: 'Stern fleet admiral guarding the Hypergate quarantine line; respects honor, proof of civilian distress, or overwhelming resilience.',
      wants: 'Stop unauthorized Hypergate transit unless neutralized, outlasted until gate lock, or convinced to grant emergency clearance.',
      greeting: 'INS Sovereign: Meridian, cut your drive! Hypergate transit is locked under Quarantine Order Nine.',
      bountyScrap: 100,
      bountyFuel: 0,
    },
  },
]

export const UPGRADE_COSTS = {
  reactor: { label: '+2 Reactor Power', baseCost: 28, step: 14, maxLevel: 3 },
  shields: { label: '+1 Shield Capacitor', baseCost: 26, step: 14, maxLevel: 2 },
  weapons: { label: '+1 Weapon Bus', baseCost: 26, step: 14, maxLevel: 2 },
  engines: { label: '+1 Engine Thruster', baseCost: 22, step: 12, maxLevel: 2 },
  drones: { label: '+1 Repair Drone', baseCost: 30, step: 20, maxLevel: 1 },
  hull_patch: { label: 'Patch +25 Hull', baseCost: 18, step: 0, maxLevel: 99 },
  missiles: { label: 'Fabricate +3 Missiles', baseCost: 16, step: 0, maxLevel: 99 },
  decoys: { label: 'Load +2 Chaff Decoys', baseCost: 14, step: 0, maxLevel: 99 },
}

const RARE_TECH_BONUSES = [
  { name: 'Quantum Shield Capacitor', kind: 'shields', summary: '+18 Max Shields & full shield surge' },
  { name: 'Aegis ECM Core', kind: 'decoys', summary: '+2 Chaff Decoys & +22 Scrap' },
  { name: 'Cryo-Foam Nanites', kind: 'hull', summary: '+22 Hull Repair & extinguish all fires' },
  { name: 'Precursor Flux Coil', kind: 'power', summary: '+1 Reactor Power Capacity & +15 Scrap' },
  { name: 'Graviton Lance Coil', kind: 'missiles', summary: '+3 Breacher Missiles & +20 Scrap' },
  { name: 'Phase-Shift Fuel Cells', kind: 'fuel', summary: '+2 Fuel Rods & +25% Jump Charge' },
]

export function nextRand(state) {
  let a = (state.rng = (state.rng + 0x6d2b79f5) >>> 0)
  let t = a
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

function seededRand(rngObj) {
  let a = (rngObj.v = (rngObj.v + 0x6d2b79f5) >>> 0)
  let t = a
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v))
}

function buildEnemyForNode(archetype, column, rngObj, factionName, nodeName) {
  const scale = 1 + column * 0.16
  if (archetype === 'hypergate_dreadnought') {
    return structuredClone(SECTORS[5].enemy)
  }
  if (archetype === 'trade_outpost') {
    const hull = Math.round(78 * scale)
    const shields = Math.round(45 * scale)
    return {
      name: ['Foreman Orla', 'Factor Ren', 'Broker Talia'][Math.floor(seededRand(rngObj) * 3)],
      vessel: `${nodeName.split(' ')[0]} Barge`,
      shipClass: 'barge',
      faction: factionName,
      disposition: 'neutral',
      hull,
      maxHull: hull,
      shields,
      maxShields: shields,
      weapons: [
        { id: 'mining-beam', kind: 'laser', name: 'Thermal Cutter', charge: 0, chargeRate: 5.5, damage: Math.round(10 * scale), fireChance: 0.4 },
      ],
      bio: `Pragmatic ${factionName} station master trading fuel, hull repairs, and countermeasures for ship-grade scrap.`,
      wants: 'Fair scrap barter (20 scrap for +2 fuel, +25 hull repair, or +2 missiles).',
      greeting: `${nodeName} Control: Docking beacons lit, Meridian. Bring scrap if you need fuel rods, plating, or warheads.`,
      bountyScrap: Math.round(36 * scale),
      bountyFuel: 2,
    }
  }
  if (archetype === 'ion_nebula') {
    const hull = Math.round(68 * scale)
    const shields = Math.round(38 * scale)
    return {
      name: ['Captain Skarr', 'Raider Vex', 'Wraith Korr'][Math.floor(seededRand(rngObj) * 3)],
      vessel: ['Rustjack', 'Arc Hound', 'Static Fang'][Math.floor(seededRand(rngObj) * 3)],
      shipClass: 'corvette',
      faction: factionName,
      disposition: 'hostile',
      hull,
      maxHull: hull,
      shields,
      maxShields: shields,
      weapons: [
        { id: 'ion-cannon', kind: 'ion', name: 'Ion Cannon', charge: 15, chargeRate: 6.8, damage: Math.round(12 * scale), fireChance: 0.12 },
        { id: 'pulse-laser', kind: 'laser', name: 'Pulse Laser', charge: 0, chargeRate: 6.2, damage: Math.round(8 * scale), fireChance: 0.3 },
      ],
      bio: `Opportunistic ${factionName} hunter using the nebula to drain shields before cutting prey apart.`,
      wants: '20 scrap tribute, or a credible threat that makes Meridian too costly to strip.',
      greeting: `Incoming hail from the storm: Shields don't last long in ${nodeName}, Meridian. Wire 20 scrap or get stripped.`,
      bountyScrap: Math.round(38 * scale),
      bountyFuel: 1,
    }
  }
  if (archetype === 'derelict_hulk') {
    const hull = Math.round(60 * scale)
    const shields = Math.round(22 * scale)
    return {
      name: ['ARCHON-4 Core', 'HALCYON-9 Core', 'VESSEL-12 AI'][Math.floor(seededRand(rngObj) * 3)],
      vessel: ['SS Borealis', 'RV Icarus', 'MV Halcyon'][Math.floor(seededRand(rngObj) * 3)],
      shipClass: 'derelict',
      faction: factionName,
      disposition: 'cautious',
      hull,
      maxHull: hull,
      shields,
      maxShields: shields,
      weapons: [
        { id: 'pd-laser', kind: 'laser', name: 'Defense Turret', charge: 0, chargeRate: 4.8, damage: Math.round(8 * scale), fireChance: 0.25 },
      ],
      bio: `Drifting automated wreck from ${factionName} guarding black-box data and intact prototype modules.`,
      wants: 'Polite diagnostic clearance or careful boarding by an away team; retaliates if fired upon.',
      greeting: `AUTOMATED BEACON // ${nodeName}: Emergency power only. State authorization code before boarding.`,
      bountyScrap: Math.round(42 * scale),
      bountyFuel: 1,
    }
  }
  if (archetype === 'pirate_ambush') {
    const hull = Math.round(84 * scale)
    const shields = Math.round(48 * scale)
    return {
      name: ['Corsair Vance', 'Captain Nyx', 'Warlord Drax'][Math.floor(seededRand(rngObj) * 3)],
      vessel: ["Valkyrie's Fang", 'Blood Comet', 'Black Talon'][Math.floor(seededRand(rngObj) * 3)],
      shipClass: 'frigate',
      faction: factionName,
      disposition: 'hostile',
      hull,
      maxHull: hull,
      shields,
      maxShields: shields,
      weapons: [
        { id: 'heavy-laser', kind: 'laser', name: 'Twin Lance', charge: 12, chargeRate: 6.8, damage: Math.round(11 * scale), fireChance: 0.35 },
        { id: 'missile-pod', kind: 'missile', name: 'Breacher Missile', charge: 0, chargeRate: 4.8, damage: Math.round(14 * scale), fireChance: 0.45 },
      ],
      bio: `Heavily armed ${factionName} ambush frigate running breacher missile salvos across the jump lane.`,
      wants: '30 scrap transit toll, or overwhelming firepower / military bluff.',
      greeting: `${nodeName} ambush frequency: Cut engines, Meridian! Pay 30 scrap or eat breacher missiles!`,
      bountyScrap: Math.round(52 * scale),
      bountyFuel: 1,
    }
  }
  if (archetype === 'ancient_anomaly') {
    const hull = Math.round(92 * scale)
    const shields = Math.round(56 * scale)
    return {
      name: ['SWARM-07', 'MONOLITH-3', 'SENTINEL-IX'][Math.floor(seededRand(rngObj) * 3)],
      vessel: ['Carrier Swarm-07', 'Archon Probe', 'Helios Warden'][Math.floor(seededRand(rngObj) * 3)],
      shipClass: 'carrier',
      faction: factionName,
      disposition: column >= 3 ? 'hostile' : 'cautious',
      hull,
      maxHull: hull,
      shields,
      maxShields: shields,
      weapons: [
        { id: 'swarm-laser', kind: 'laser', name: 'Harmonic Beam', charge: 10, chargeRate: 7.0, damage: Math.round(11 * scale), fireChance: 0.35 },
        { id: 'swarm-missile', kind: 'missile', name: 'Seeker Pod', charge: 0, chargeRate: 5.0, damage: Math.round(13 * scale), fireChance: 0.4 },
      ],
      bio: `Ancient automated guardian tethered to ${nodeName}, protecting exotic precursor hardware.`,
      wants: 'Valid Fleet Maintenance cipher or scientific parity; defends the anomaly fiercely.',
      greeting: `PRECURSOR RELAY // ${nodeName}: Non-harmonic hull detected in exclusion zone. Telemetry lock engaged.`,
      bountyScrap: Math.round(58 * scale),
      bountyFuel: 2,
    }
  }
  // distress_beacon
  const isTrap = column >= 2 && seededRand(rngObj) < 0.45
  const hull = Math.round(68 * scale)
  const shields = Math.round(32 * scale)
  return {
    name: isTrap ? 'Decoy Raider Kaelen' : 'Captain Mira',
    vessel: isTrap ? 'False Hope' : 'SS Wayfarer',
    shipClass: isTrap ? 'corvette' : 'derelict',
    faction: factionName,
    disposition: isTrap ? 'hostile' : 'cautious',
    hull,
    maxHull: hull,
    shields,
    maxShields: shields,
    weapons: [
      { id: 'beacon-laser', kind: 'laser', name: isTrap ? 'Ambush Blaster' : 'Point Defense', charge: isTrap ? 20 : 0, chargeRate: isTrap ? 6.8 : 4.8, damage: Math.round(9 * scale), fireChance: 0.3 },
      ...(isTrap ? [{ id: 'trap-missile', kind: 'missile', name: 'Sucker-Punch Pod', charge: 0, chargeRate: 4.5, damage: Math.round(13 * scale), fireChance: 0.35 }] : []),
    ],
    bio: isTrap
      ? 'Pirate wolf-pack disguising its transponder as a civilian SOS.'
      : 'Stranded civilian survey ship grateful for assistance or calm diplomatic exchange.',
    wants: isTrap ? 'Strip rescue ships of scrap and fuel.' : 'Reassurance, repair assistance, or safe transit telemetry.',
    greeting: isTrap
      ? 'SOS OVERRIDE: Gotcha, Meridian! Drop your shields or our ambush pods fire!'
      : 'MAYDAY // SS Wayfarer: Life support failing—please confirm friendly intent, Meridian!',
    bountyScrap: Math.round(40 * scale),
    bountyFuel: 1,
  }
}

/** Generate a deterministic 6-column branching DAG star chart (columns 0..5). */
export function generateStarChart(seed = 2077) {
  const rngObj = { v: ((seed >>> 0) ^ 0x9e3779b9) >>> 0 }
  const colCounts = [1, 2, 3, 3, 2, 1]
  const usedNames = new Set(['Aurelia Transit', 'Homeward Hypergate'])
  const columns = []
  const nodes = {}

  for (let col = 0; col < colCounts.length; col++) {
    const count = colCounts[col]
    const colIds = []
    // Pick distinct archetypes for this column
    const pool = SECTOR_ARCHETYPES.slice()
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(seededRand(rngObj) * (i + 1))
      ;[pool[i], pool[j]] = [pool[j], pool[i]]
    }

    for (let row = 0; row < count; row++) {
      const id = `c${col}-${row}`
      colIds.push(id)
      const x = +(0.08 + (col / 5) * 0.84).toFixed(3)
      const y = count === 1 ? 0.5 : +(0.2 + (row / (count - 1)) * 0.6 + (seededRand(rngObj) - 0.5) * 0.05).toFixed(3)

      if (col === 0) {
        const s0 = SECTORS[0]
        const bp = ARCHETYPE_BLUEPRINTS[s0.archetype]
        nodes[id] = {
          id,
          column: 0,
          row: 0,
          x,
          y: 0.5,
          name: s0.name,
          archetype: s0.archetype,
          archetypeLabel: bp.label,
          icon: bp.icon,
          factionIcon: bp.factionIcon,
          theme: s0.theme,
          hazard: s0.hazard,
          hazardLabel: s0.hazardLabel,
          threat: 1,
          description: s0.description,
          anomalyNarrative: s0.anomalyNarrative,
          derelictLog: s0.derelictLog,
          tradeBargain: s0.tradeBargain,
          techRewardName: s0.techRewardName,
          salvageYield: s0.salvageYield,
          factionHint: s0.enemy.faction,
          enemyTemplate: structuredClone(s0.enemy),
          edges: [],
          visited: true,
          generated: true,
        }
        continue
      }

      if (col === 5) {
        const s5 = SECTORS[5]
        const bp = ARCHETYPE_BLUEPRINTS.hypergate_dreadnought
        nodes[id] = {
          id,
          column: 5,
          row: 0,
          x,
          y: 0.5,
          name: s5.name,
          archetype: 'hypergate_dreadnought',
          archetypeLabel: bp.label,
          icon: bp.icon,
          factionIcon: bp.factionIcon,
          theme: s5.theme,
          hazard: s5.hazard,
          hazardLabel: s5.hazardLabel,
          threat: 3,
          description: s5.description,
          anomalyNarrative: s5.anomalyNarrative,
          derelictLog: s5.derelictLog,
          tradeBargain: s5.tradeBargain,
          techRewardName: s5.techRewardName,
          salvageYield: s5.salvageYield,
          factionHint: s5.enemy.faction,
          enemyTemplate: structuredClone(s5.enemy),
          edges: [],
          visited: false,
          generated: false,
        }
        continue
      }

      const archetype = pool[row % pool.length]
      const bp = ARCHETYPE_BLUEPRINTS[archetype]
      let name = bp.names.find((n) => !usedNames.has(n))
      if (!name) name = `${bp.names[Math.floor(seededRand(rngObj) * bp.names.length)]} ${col + 1}-${row + 1}`
      usedNames.add(name)
      const factionHint = bp.factions[Math.floor(seededRand(rngObj) * bp.factions.length)]
      const threat = clamp(bp.threatBase + (col >= 3 ? 1 : 0), 1, 3)
      const enemyTemplate = buildEnemyForNode(archetype, col, rngObj, factionHint, name)
      const tech = RARE_TECH_BONUSES[(col * 3 + row + (seed % 5)) % RARE_TECH_BONUSES.length]

      nodes[id] = {
        id,
        column: col,
        row,
        x,
        y: clamp(y, 0.16, 0.84),
        name,
        archetype,
        archetypeLabel: bp.label,
        icon: bp.icon,
        factionIcon: bp.factionIcon,
        theme: bp.theme,
        hazard: bp.hazard,
        hazardLabel: bp.hazardLabel,
        threat,
        description: `Unexplored ${bp.label.toLowerCase()} in ${name} (${bp.hazardLabel}).`,
        anomalyNarrative: `Long-range sensors flag ${bp.label.toLowerCase()} signatures across ${name}.`,
        derelictLog: `Subspace fragments detected from ${factionHint} transponders.`,
        tradeBargain: archetype === 'trade_outpost' ? '20 scrap for +2 fuel, +25 hull repair, or +2 missiles.' : 'Unknown until arrival.',
        techRewardName: tech.name,
        salvageYield: bp.salvageYield + col * 3,
        factionHint,
        enemyTemplate,
        edges: [],
        visited: false,
        generated: false,
      }
    }
    columns.push(colIds)
  }

  // Wire clean DAG jump lanes between consecutive columns (every node has >=1 out, every next node has >=1 in)
  for (let col = 0; col < columns.length - 1; col++) {
    const cur = columns[col]
    const nxt = columns[col + 1]
    const incoming = Object.fromEntries(nxt.map((id) => [id, 0]))

    for (let i = 0; i < cur.length; i++) {
      const fromId = cur[i]
      // Map proportional vertical index into next column
      const center = cur.length === 1 ? 0 : (i / (cur.length - 1)) * (nxt.length - 1)
      const primary = Math.round(center)
      const targets = new Set([nxt[clamp(primary, 0, nxt.length - 1)]])
      // Add a second branching lane when available
      if (nxt.length > 1) {
        const alt = primary + (seededRand(rngObj) < 0.5 ? 1 : -1)
        const clampedAlt = clamp(alt, 0, nxt.length - 1)
        if (clampedAlt !== primary) targets.add(nxt[clampedAlt])
        else targets.add(nxt[primary === 0 ? 1 : primary - 1])
      }
      if (col === 0) {
        // Start node reaches all column-1 nodes for immediate route choice!
        for (const tid of nxt) targets.add(tid)
      }
      nodes[fromId].edges = [...targets]
      for (const tid of targets) incoming[tid]++
    }

    // Guarantee zero orphan nodes in next column
    for (let j = 0; j < nxt.length; j++) {
      const tid = nxt[j]
      if (incoming[tid] === 0) {
        const nearestFrom = cur[clamp(Math.round((j / Math.max(1, nxt.length - 1)) * (cur.length - 1)), 0, cur.length - 1)]
        if (!nodes[nearestFrom].edges.includes(tid)) nodes[nearestFrom].edges.push(tid)
        incoming[tid]++
      }
    }
  }

  return {
    columns,
    nodes,
    currentNodeId: 'c0-0',
    visitedNodeIds: ['c0-0'],
    reachableNodeIds: [...nodes['c0-0'].edges],
  }
}

/** Deterministic offline sector forge generator (used when STARWRIGHT_MODEL=off or as fallback). */
export function offlineSectorForge(node) {
  const bp = ARCHETYPE_BLUEPRINTS[node.archetype] || ARCHETYPE_BLUEPRINTS.derelict_hulk
  const e = node.enemyTemplate
  const narratives = {
    trade_outpost: `Docking clamps hum beneath ${node.name}'s rotating dust-shield while guild shuttles ferry refined isotopes.`,
    ion_nebula: `Violet ion ribbons shear across ${node.name}, overloading sensor arrays and masking predator heat trails.`,
    derelict_hulk: `A split cruiser hull tumbles silently in ${node.name}, its emergency strobes sweeping over intact prototype bays.`,
    pirate_ambush: `Interdiction mines bloom around ${node.name} as ${e.faction} gunships drop from stealth behind the jump wake.`,
    ancient_anomaly: `Crystalline precursor rings spin at impossible angles inside ${node.name}, warping gravity and solar flux.`,
    distress_beacon: `A fractured SOS loops every 4 seconds from ${node.name}, carrier wave degraded by hull interference.`,
    hypergate_dreadnought: `The Homeward Hypergate blazes cyan-gold ahead while ${e.vessel} locks siege batteries across the aperture.`,
  }
  const logs = {
    trade_outpost: `GUILD LEDGER // ${node.name}: Fuel reserves steady. Paying premium rates for clean warship scrap.`,
    ion_nebula: `SCAV INTERCEPT // ${node.name}: "Ion surge at peak—their shields will fold in twelve seconds."`,
    derelict_hulk: `BLACK-BOX // ${e.vessel}: "Prototype ${node.techRewardName} sealed in Deck 3 vault. Core failing—abandon ship."`,
    pirate_ambush: `CORSAIR LOG // ${e.vessel}: "Breacher pods hot. Anyone refusing toll gets carved for alloy."`,
    ancient_anomaly: `ARCHIVE PULSE // ${node.name}: "Resonance test 409—organic vessel detected. Vault ${node.techRewardName} unlocked."`,
    distress_beacon: `SOS RECORDING // ${e.vessel}: "Nav core dead after jump shear. Any vessel on guard band, please respond."`,
    hypergate_dreadnought: `FLEET ORDER 9 // ${e.vessel}: "No transit without Dominion clearance. Siege torpedoes armed."`,
  }
  const bargains = {
    trade_outpost: '20 scrap for +2 fuel rods, +25 hull repair, or +2 breacher missiles.',
    ion_nebula: '20 scrap tribute to call off scavenger fire.',
    derelict_hulk: 'Peaceful diagnostic handshake grants +15 scrap & safe away-team boarding.',
    pirate_ambush: '30 scrap transit toll, or intimidate with strong weapons lock.',
    ancient_anomaly: 'Protocol cipher grants safe passage & away-team access to precursor vault.',
    distress_beacon: e.disposition === 'hostile' ? 'Ambush lure — defend or intimidate!' : 'Aid stranded crew for +15 scrap & +1 fuel.',
    hypergate_dreadnought: 'Convince Admiral Korr of emergency civilian evacuation or hold until gate lock.',
  }
  return {
    title: node.name,
    description: `${bp.label}: ${e.vessel} (${e.faction}) spotted in ${node.name} amid ${node.hazardLabel}.`,
    anomalyNarrative: narratives[node.archetype] || node.anomalyNarrative,
    derelictLog: logs[node.archetype] || node.derelictLog,
    tradeBargain: bargains[node.archetype] || node.tradeBargain,
    contactName: e.name,
    vesselName: e.vessel,
    faction: e.faction,
    disposition: e.disposition,
    bio: e.bio,
    wants: e.wants,
    greeting: e.greeting,
    salvageBonus: Math.min(20, 6 + node.column * 3),
    techRewardName: node.techRewardName,
  }
}

/** Validate and normalize output from mind/sector_forge.nl against strict engine bounds. */
export function validateForgedSector(forged, fallbackNode = null) {
  const problems = []
  if (!forged || typeof forged !== 'object') {
    return { ok: false, problems: ['Forged sector payload must be an object.'], value: null }
  }
  const str = (key, fallback, maxLen = 280) => {
    const raw = forged[key]
    if (typeof raw !== 'string' || !raw.trim()) {
      if (!fallback) problems.push(`Missing non-empty string field "${key}".`)
      return fallback || ''
    }
    return raw.trim().slice(0, maxLen)
  }
  const validDisps = ['friendly', 'neutral', 'cautious', 'hostile']
  const disp = validDisps.includes(forged.disposition)
    ? forged.disposition
    : fallbackNode?.enemyTemplate?.disposition || 'cautious'
  if (forged.disposition !== undefined && !validDisps.includes(forged.disposition)) {
    problems.push(`Invalid disposition "${forged.disposition}".`)
  }
  const rawBonus = Number(forged.salvageBonus)
  if (forged.salvageBonus !== undefined && !Number.isFinite(rawBonus)) {
    problems.push('salvageBonus must be a finite number.')
  }
  const salvageBonus = clamp(Math.round(Number.isFinite(rawBonus) ? rawBonus : 10), 0, 25)
  const fb = fallbackNode ? offlineSectorForge(fallbackNode) : {}

  const value = {
    title: str('title', fb.title, 60),
    description: str('description', fb.description, 220),
    anomalyNarrative: str('anomalyNarrative', fb.anomalyNarrative, 280),
    derelictLog: str('derelictLog', fb.derelictLog, 280),
    tradeBargain: str('tradeBargain', fb.tradeBargain, 220),
    contactName: str('contactName', fb.contactName, 60),
    vesselName: str('vesselName', fb.vesselName, 60),
    faction: str('faction', fb.faction, 60),
    disposition: disp,
    bio: str('bio', fb.bio, 260),
    wants: str('wants', fb.wants, 220),
    greeting: str('greeting', fb.greeting, 280),
    salvageBonus,
    techRewardName: str('techRewardName', fb.techRewardName || 'Precursor Flux Coil', 60),
  }

  for (const req of ['title', 'description', 'anomalyNarrative', 'derelictLog', 'tradeBargain', 'contactName', 'vesselName', 'greeting']) {
    if (!value[req]) problems.push(`Required forged sector field "${req}" is empty.`)
  }

  return { ok: problems.length === 0, problems, value }
}

function makeRooms() {
  const rooms = {}
  for (const id of ROOM_IDS) {
    const bp = ROOM_BLUEPRINTS[id]
    rooms[id] = {
      id,
      label: bp.label,
      system: bp.system,
      x: bp.x,
      y: bp.y,
      w: bp.w,
      h: bp.h,
      neighbors: [...bp.neighbors],
      integrity: 100,
      maxIntegrity: 100,
      o2: 100,
      fire: 0,
      breach: 0,
      vented: false,
      sealed: false,
      doorLocked: false,
      scorch: 0,
      crewPresent: Boolean(bp.crewOfficer),
      crewOfficer: bp.crewOfficer,
    }
  }
  return rooms
}

function makeCrewPsychology() {
  return {
    kael: {
      morale: 78,
      stress: 18,
      trust: 76,
      mood: 'focused',
      respect: { voss: 70, nora: 82, lyra: 74 },
    },
    voss: {
      morale: 76,
      stress: 20,
      trust: 74,
      mood: 'focused',
      respect: { kael: 72, nora: 68, lyra: 76 },
    },
    nora: {
      morale: 82,
      stress: 14,
      trust: 80,
      mood: 'focused',
      respect: { kael: 80, voss: 66, lyra: 75 },
    },
    lyra: {
      morale: 80,
      stress: 16,
      trust: 78,
      mood: 'confident',
      respect: { kael: 75, voss: 74, nora: 77 },
    },
  }
}

function makeCircuits() {
  const breakers = {}
  for (const sys of POWER_SYSTEMS) {
    breakers[sys] = { tripped: false, tripTick: null, cause: null }
  }
  return {
    breakers,
    bypasses: [],
    resetCooldown: 0,
  }
}

function makeEwarState() {
  return {
    jammed: false,
    jamTicks: 0,
    jamSource: null,
    jamIntensity: 0,
    spoofCount: 0,
    lockedRooms: [],
    counterJamCooldown: 0,
    authenticatedUntilTick: 0,
  }
}

function makeBlackBox() {
  return {
    snapshots: [],
    incidents: [],
    nextIncidentId: 1,
    lastBreakerTrip: null,
    lastEwarJam: null,
  }
}

function spawnEnemyFromTemplate(e, tick = 0) {
  const ewarCapable = ['frigate', 'dreadnought', 'carrier'].includes(e.shipClass)
  return {
    ...structuredClone(e),
    alive: true,
    ceaseFire: e.disposition !== 'hostile',
    hackedSystem: null,
    hackTicks: 0,
    ewarCapable,
    ewarCooldown: ewarCapable ? 12 : 999,
    systemIntegrity: { shields: 100, weapons: 100, engines: 100 },
    hailHistory: [{ from: e.name, text: e.greeting, tick }],
    lastHitTick: -10,
  }
}

function nodeToActiveSector(node) {
  return {
    index: node.column,
    nodeId: node.id,
    id: node.column === 5 ? 'homeward-hypergate' : node.column === 0 ? 'aurelia-transit' : node.id,
    name: node.name,
    archetype: node.archetype,
    archetypeLabel: node.archetypeLabel,
    icon: node.icon,
    factionIcon: node.factionIcon,
    theme: node.theme,
    hazard: node.hazard,
    hazardLabel: node.hazardLabel,
    threat: node.threat,
    description: node.description,
    anomalyNarrative: node.anomalyNarrative,
    derelictLog: node.derelictLog,
    tradeBargain: node.tradeBargain,
    techRewardName: node.techRewardName,
    salvageAvailable: node.salvageYield,
    salvageCollected: false,
    generated: Boolean(node.generated),
  }
}

export function createShipState(seed = 2077) {
  const starChart = generateStarChart(seed)
  const startNode = starChart.nodes[starChart.currentNodeId]
  const state = {
    seed,
    rng: seed >>> 0,
    tick: 0,
    paused: false,
    speed: 1,
    status: 'active', // 'active' | 'victory' | 'defeat'
    statusReason: '',
    sectorIndex: 0,
    sectorCount: starChart.columns.length,
    starChart,
    sector: nodeToActiveSector(startNode),
    hazardState: {
      active: startNode.hazard !== 'none',
      kind: startNode.hazard,
      intensity: 0,
      countdown: startNode.hazard === 'solar_flare' ? 28 : startNode.hazard === 'asteroids' ? 18 : 0,
      warning: false,
      surgeTicks: 0,
    },
    ship: {
      name: 'ISV Meridian',
      hull: 100,
      maxHull: 100,
      shields: 75,
      maxShields: 75,
      bonusMaxShields: 0,
      reactorTemp: 42,
      scrap: 35,
      fuel: 7,
      missiles: 5,
      decoys: 3,
      decoyActive: false,
      decoyTicks: 0,
      decoyCooldown: 0,
      hackCooldown: 0,
      awayTeamCooldown: 0,
      awayTeam: {
        active: false,
        phase: 'idle', // 'idle' | 'outbound' | 'boarding' | 'returning'
        ticksLeft: 0,
        totalTicks: 14,
        progress: 0,
        targetVessel: '',
        techName: '',
      },
      rareTech: [],
      jumpCharge: 0,
      evading: false,
      evadeTicks: 0,
      weaponsHoldFire: false,
      targetSystem: 'weapons',
      laserCharge: 35,
      missileCharge: 20,
      overchargeTicks: 0,
      overchargeCooldown: 0,
      coolCooldown: 0,
      redAlert: false,
      salvageCooldown: 0,
    },
    upgrades: {
      reactor: 0,
      shields: 0,
      weapons: 0,
      engines: 0,
      drones: 0,
    },
    power: {
      reactorCapacity: 10,
      available: 10,
      caps: { shields: 4, weapons: 4, engines: 4, lifeSupport: 3, drones: 3 },
      allocation: { shields: 3, weapons: 3, engines: 2, lifeSupport: 1, drones: 1 },
    },
    rooms: makeRooms(),
    circuits: makeCircuits(),
    ewar: makeEwarState(),
    blackBox: makeBlackBox(),
    crew: makeCrewPsychology(),
    activeDebate: null,
    debateCooldown: 12,
    debateHistory: [],
    drones: [
      { id: 'D1', x: 135, y: 188, room: 'CargoAirlock', targetRoom: null, mode: 'idle', spark: 0 },
      { id: 'D2', x: 165, y: 120, room: 'Reactor', targetRoom: null, mode: 'idle', spark: 0 },
    ],
    enemy: spawnEnemyFromTemplate(startNode.enemyTemplate, 0),
    events: [
      { id: 1, tick: 0, kind: 'system', text: 'ISV Meridian emerged in Aurelia Transit. Branching Star Chart plotted across 6 columns.' },
      { id: 2, tick: 0, kind: 'comms', text: startNode.enemyTemplate.greeting },
    ],
    fx: [],
    logbook: [],
    canBus: {
      topics: {},
      history: [],
      nextMsgId: 1,
    },
    telemetryTrack: {
      hullHistory: [100],
      lastFireSpreadTick: -1,
      lastShieldPenetrationTick: -1,
      lastShieldPenetrationKind: null,
      lastBreakerTripTick: -1,
      lastBreakerTripSystem: null,
      lastEwarJamTick: -1,
      combatShieldDrainRate: 0,
      combatHullDrainRate: 0,
    },
    nextEventId: 3,
    nextFxId: 1,
    nextDebateId: 1,
    stats: {
      shotsFired: 0,
      missilesFired: 0,
      hitsTaken: 0,
      evadedHits: 0,
      missilesDecoyed: 0,
      systemsHacked: 0,
      awayMissions: 0,
      debatesResolved: 0,
      firesExtinguished: 0,
      breachesSealed: 0,
      enemiesDefeated: 0,
      hailsSent: 0,
      doctrinesRewritten: 0,
      canBusMessages: 0,
      autoPatchesApplied: 0,
      breakersTripped: 0,
      breakersReset: 0,
      bypassesRouted: 0,
      ewarJamsSurvived: 0,
      ewarScrubbed: 0,
    },
  }
  recomputePower(state)
  captureBlackBoxSnapshot(state)
  return state
}

export function addEvent(state, kind, text) {
  const entry = { id: state.nextEventId++, tick: state.tick, kind, text: String(text) }
  state.events.unshift(entry)
  if (state.events.length > 80) state.events.length = 80
  return entry
}

export function emitFx(state, type, data = {}) {
  const fx = { id: state.nextFxId++, tick: state.tick, type, ttl: data.ttl ?? 8, ...data }
  state.fx.push(fx)
  if (state.fx.length > 56) state.fx.shift()
  return fx
}

/** Compute effective power for a subsystem accounting for tripped circuit breakers & redundant bypasses. */
export function effectiveSystemPower(state, sys) {
  const alloc = state.power?.allocation || {}
  const base = alloc[sys] || 0
  const breakers = state.circuits?.breakers
  const bypasses = state.circuits?.bypasses || []
  if (!breakers || !breakers[sys]) return base

  if (breakers[sys].tripped) {
    const incoming = bypasses.find((b) => b.to === sys && !breakers[b.from]?.tripped)
    if (!incoming) return 0
    const donorAlloc = alloc[incoming.from] || 0
    const cap = state.power?.caps?.[sys] ?? 4
    return clamp(Math.max(1, Math.round(Math.max(donorAlloc, 2) * (incoming.efficiency ?? 0.75))), 1, cap)
  }

  const lendingCount = bypasses.filter((b) => b.from === sys && breakers[b.to]?.tripped).length
  if (lendingCount > 0 && base > 0) {
    return Math.max(1, base - lendingCount)
  }
  return base
}

/** Return clean serializable snapshot of circuit breakers & active bypass conduits. */
export function snapshotCircuits(state) {
  const breakers = {}
  const tripped = []
  for (const sys of POWER_SYSTEMS) {
    const b = state.circuits?.breakers?.[sys] || { tripped: false, tripTick: null, cause: null }
    const bypass = (state.circuits?.bypasses || []).find((x) => x.to === sys && !state.circuits?.breakers?.[x.from]?.tripped) || null
    breakers[sys] = {
      tripped: Boolean(b.tripped),
      tripTick: b.tripTick ?? null,
      cause: b.cause ?? null,
      bypassedBy: bypass ? bypass.from : null,
      effectivePower: effectiveSystemPower(state, sys),
    }
    if (b.tripped) tripped.push(sys)
  }
  const bypasses = (state.circuits?.bypasses || []).map((b) => ({
    from: b.from,
    to: b.to,
    sinceTick: b.sinceTick,
    ttl: b.ttl,
    efficiency: b.efficiency ?? 0.75,
  }))
  return {
    breakers,
    tripped,
    bypasses,
    resetReady: (state.circuits?.resetCooldown ?? 0) <= 0,
    resetCooldown: state.circuits?.resetCooldown ?? 0,
  }
}

/** Trip a subsystem circuit breaker offline (due to thermal overload >88°C or enemy Ion arc). */
export function tripCircuitBreaker(state, sys, cause = 'thermal_overload') {
  if (!POWER_SYSTEMS.includes(sys)) return { ok: false, reason: 'invalid_system' }
  if (!state.circuits) state.circuits = makeCircuits()
  const breaker = state.circuits.breakers[sys]
  if (breaker.tripped) return { ok: false, reason: 'already_tripped' }

  breaker.tripped = true
  breaker.tripTick = state.tick
  breaker.cause = cause
  state.stats.breakersTripped = (state.stats.breakersTripped || 0) + 1
  if (state.telemetryTrack) {
    state.telemetryTrack.lastBreakerTripTick = state.tick
    state.telemetryTrack.lastBreakerTripSystem = sys
  }

  // Cascading failure: any emergency bypass sourced FROM this now-tripped subsystem collapses immediately!
  const collapsed = state.circuits.bypasses.filter((b) => b.from === sys)
  if (collapsed.length) {
    state.circuits.bypasses = state.circuits.bypasses.filter((b) => b.from !== sys)
    for (const c of collapsed) {
      addEvent(state, 'alert', `CASCADING FAULT: Bypass conduit ${c.from.toUpperCase()}→${c.to.toUpperCase()} collapsed when ${sys.toUpperCase()} tripped!`)
    }
  }

  recomputePower(state)
  const room = SYSTEM_TO_ROOM[sys] || 'Reactor'
  emitFx(state, 'breaker_trip', { system: sys, room, cause, ttl: 14 })
  const tempC = Math.round(state.ship.reactorTemp ?? 42)
  const label = cause === 'ion_arc' ? 'Ion conduit arc' : `Thermal overload (${tempC}°C)`
  addEvent(state, 'alert', `⚡ CIRCUIT BREAKER TRIPPED on ${sys.toUpperCase()} (${label}) — subsystem offline until reset or bypassed!`)

  if (state.blackBox) {
    state.blackBox.lastBreakerTrip = { tick: state.tick, system: sys, cause, reactorTemp: tempC }
  }
  recordBlackBoxIncident(state, {
    kind: 'breaker_trip',
    cause,
    system: sys,
    room,
    damage: 0,
    source: cause === 'ion_arc' ? 'Enemy Ion Arc' : 'Reactor Thermal Overload',
    summary:
      cause === 'ion_arc'
        ? `Ion arc tripped ${sys} breaker at ${tempC}°C (conduit offline)`
        : `Thermal overload tripped ${sys} breaker at ${tempC}°C`,
  })

  return { ok: true, system: sys, cause, room }
}

/** Reset a tripped subsystem circuit breaker back online. */
export function resetCircuitBreaker(state, sys, officerName = 'Engineer') {
  if (!POWER_SYSTEMS.includes(sys)) return { ok: false, reason: 'invalid_system' }
  if (!state.circuits) state.circuits = makeCircuits()
  const breaker = state.circuits.breakers[sys]
  if (!breaker.tripped) return { ok: false, reason: 'not_tripped' }
  if ((state.circuits.resetCooldown ?? 0) > 0) return { ok: false, reason: 'cooldown' }

  breaker.tripped = false
  breaker.tripTick = null
  breaker.cause = null
  state.circuits.resetCooldown = 4
  // Clear bypasses targeting this restored system
  state.circuits.bypasses = state.circuits.bypasses.filter((b) => b.to !== sys)
  // Resetting a thermal breaker vents a small amount of conduit heat
  if ((state.ship.reactorTemp ?? 42) > 85) {
    state.ship.reactorTemp = Math.max(25, +((state.ship.reactorTemp ?? 42) - 4).toFixed(2))
  }
  state.stats.breakersReset = (state.stats.breakersReset || 0) + 1
  recomputePower(state)
  const room = SYSTEM_TO_ROOM[sys] || 'Reactor'
  emitFx(state, 'breaker_reset', { system: sys, room, ttl: 10 })
  addEvent(state, 'engineering', `${officerName} reset ${sys.toUpperCase()} circuit breaker — primary conduit restored!`)
  return { ok: true, system: sys, room }
}

/** Route an emergency redundant bypass conduit from an intact subsystem to a tripped subsystem. */
export function createCircuitBypass(state, fromSys, toSys, officerName = 'Engineer') {
  if (!POWER_SYSTEMS.includes(fromSys) || !POWER_SYSTEMS.includes(toSys)) {
    return { ok: false, reason: 'invalid_system' }
  }
  if (fromSys === toSys) return { ok: false, reason: 'same_system' }
  if (!state.circuits) state.circuits = makeCircuits()
  const fromB = state.circuits.breakers[fromSys]
  const toB = state.circuits.breakers[toSys]
  if (fromB.tripped) return { ok: false, reason: 'source_tripped' }
  if (!toB.tripped) return { ok: false, reason: 'target_not_tripped' }

  state.circuits.bypasses = state.circuits.bypasses.filter((b) => b.to !== toSys)
  const link = { from: fromSys, to: toSys, sinceTick: state.tick, ttl: 24, efficiency: 0.75 }
  state.circuits.bypasses.push(link)
  state.stats.bypassesRouted = (state.stats.bypassesRouted || 0) + 1
  recomputePower(state)
  emitFx(state, 'circuit_bypass', {
    from: fromSys,
    to: toSys,
    fromRoom: SYSTEM_TO_ROOM[fromSys],
    toRoom: SYSTEM_TO_ROOM[toSys],
    ttl: 14,
  })
  addEvent(
    state,
    'engineering',
    `${officerName} routed emergency bypass conduit ${fromSys.toUpperCase()} → ${toSys.toUpperCase()} (75% shunt power)!`,
  )
  return { ok: true, bypass: link, effectivePower: effectiveSystemPower(state, toSys) }
}

/** Snapshot current adversarial Enemy E-War / CAN-Bus jamming & blast-door lock status. */
export function snapshotEwar(state) {
  const ew = state.ewar || makeEwarState()
  return {
    jammed: Boolean(ew.jammed),
    jamTicks: ew.jamTicks || 0,
    jamSource: ew.jamSource || null,
    jamIntensity: ew.jamIntensity || 0,
    spoofCount: ew.spoofCount || 0,
    lockedRooms: [...(ew.lockedRooms || [])],
    counterJamReady: (ew.counterJamCooldown ?? 0) <= 0,
    counterJamCooldown: ew.counterJamCooldown ?? 0,
    authenticatedTicks: Math.max(0, (ew.authenticatedUntilTick || 0) - state.tick),
  }
}

/** Inject adversarial Enemy E-War CAN-bus spoofing noise and optionally lock a room's blast doors. */
export function applyEnemyEwarJam(state, { source = 'Hostile E-War', duration = 14, lockRoom = null, intensity = 85 } = {}) {
  if (!state.ewar) state.ewar = makeEwarState()
  if (state.tick < (state.ewar.authenticatedUntilTick || 0)) {
    return { ok: false, reason: 'bus_authenticated' }
  }

  state.ewar.jammed = true
  state.ewar.jamTicks = Math.max(state.ewar.jamTicks, duration)
  state.ewar.jamSource = source
  state.ewar.jamIntensity = clamp(Math.round(intensity), 30, 100)
  state.stats.ewarJamsSurvived = (state.stats.ewarJamsSurvived || 0) + 1
  if (state.telemetryTrack) {
    state.telemetryTrack.lastEwarJamTick = state.tick
  }

  // Inject spoofed CAN-bus noise frames!
  const spoofTopics = [
    { topic: 'ewar.noise', payload: { spoofed: true, source, hex: '0xBAD_CA11', msg: 'UNAUTH CAN FRAME FLOOD' } },
    { topic: 'threat.missile', payload: { spoofed: true, incomingMissileEta: 99, phantom: true, noise: 'SPOOFED_LOCK' } },
  ]
  for (const sp of spoofTopics) {
    publishCanBus(state, 'ewar_spoof', sp.topic, sp.payload, { spoofed: true })
    state.ewar.spoofCount++
  }

  let lockedId = null
  const candidateRoom =
    lockRoom && state.rooms[lockRoom]
      ? lockRoom
      : ROOM_IDS.find((id) => state.rooms[id].fire > 20 && !state.rooms[id].doorLocked) ||
        (['CargoAirlock', 'Weapons', 'Shields'].find((id) => !state.rooms[id].doorLocked) ?? null)
  if (candidateRoom && state.rooms[candidateRoom]) {
    state.rooms[candidateRoom].doorLocked = true
    if (!state.ewar.lockedRooms.includes(candidateRoom)) {
      state.ewar.lockedRooms.push(candidateRoom)
    }
    lockedId = candidateRoom
  }

  emitFx(state, 'enemy_ewar_jam', { source, lockedRoom: lockedId, ttl: 14 })
  addEvent(
    state,
    'alert',
    `⚠ ENEMY E-WAR: ${source} injected spoofed CAN-Bus noise${lockedId ? ` and locked ${state.rooms[lockedId].label} blast doors` : ''}! Voss must run counterJam()!`,
  )

  if (state.blackBox) {
    state.blackBox.lastEwarJam = { tick: state.tick, source, lockedRoom: lockedId }
  }
  recordBlackBoxIncident(state, {
    kind: 'ewar_jam',
    cause: 'enemy_ewar_spoof',
    system: null,
    room: lockedId,
    damage: 0,
    source,
    summary: `${source} spoofed CAN-bus telemetry${lockedId ? ` & locked ${lockedId} blast doors` : ''} at ${Math.round(state.ship.reactorTemp ?? 42)}°C`,
  })

  return { ok: true, jammed: true, lockedRoom: lockedId, duration: state.ewar.jamTicks }
}

/** Voss's cryptographic counter-jammer: authenticates/scrubs spoofed CAN-bus frames and unlocks blast doors! */
export function counterJamCanBus(state, officerName = 'Voss') {
  if (!state.ewar) state.ewar = makeEwarState()
  if ((state.ewar.counterJamCooldown ?? 0) > 0) return { ok: false, reason: 'cooldown' }

  let scrubbed = 0
  if (state.canBus?.topics) {
    for (const [topic, msg] of Object.entries(state.canBus.topics)) {
      if (msg?.spoofed || msg?.from === 'ewar_spoof' || msg?.payload?.spoofed) {
        delete state.canBus.topics[topic]
        scrubbed++
      }
    }
  }
  if (state.canBus?.history) {
    for (const msg of state.canBus.history) {
      if (msg?.spoofed || msg?.from === 'ewar_spoof') {
        msg.scrubbed = true
      }
    }
  }

  const unlockedRooms = []
  for (const id of ROOM_IDS) {
    if (state.rooms[id].doorLocked) {
      state.rooms[id].doorLocked = false
      unlockedRooms.push(id)
    }
  }

  const wasJammed = state.ewar.jammed || unlockedRooms.length > 0 || scrubbed > 0
  state.ewar.jammed = false
  state.ewar.jamTicks = 0
  state.ewar.jamSource = null
  state.ewar.jamIntensity = 0
  state.ewar.lockedRooms = []
  state.ewar.counterJamCooldown = 8
  state.ewar.authenticatedUntilTick = state.tick + 16
  state.stats.ewarScrubbed = (state.stats.ewarScrubbed || 0) + 1

  publishCanBus(state, 'voss', 'ewar.auth', {
    authenticated: true,
    scrubbedFrames: scrubbed,
    unlockedRooms,
    immuneTicks: 16,
  })
  emitFx(state, 'ewar_counterjam', { scrubbed, unlockedRooms, ttl: 12 })
  addEvent(
    state,
    'combat',
    wasJammed
      ? `${officerName} authenticated CAN-Bus (scrubbed ${scrubbed} spoofed frames${unlockedRooms.length ? `, unlocked ${unlockedRooms.join(', ')}` : ''})!`
      : `${officerName} rotated CAN-Bus cryptographic keys (16t anti-jam lock).`,
  )
  return { ok: true, scrubbed, unlockedRooms, authenticatedTicks: 16 }
}

/** Capture rolling pre-damage ODE snapshot for the Shipboard Black-Box Fault Analyzer. */
export function captureBlackBoxSnapshot(state) {
  if (!state.blackBox) state.blackBox = makeBlackBox()
  const d = computeShipDerivatives(state)
  const snap = {
    tick: state.tick,
    hull: Math.round(state.ship.hull),
    shields: Math.round(state.ship.shields),
    maxShields: state.ship.maxShields,
    reactorTemp: +(state.ship.reactorTemp ?? 42).toFixed(1),
    dShieldsPerTick: d.dShieldsPerTick,
    dHullPerTick: d.dHullPerTick,
    dReactorTemp: d.dReactorTemp,
    trippedBreakers: POWER_SYSTEMS.filter((s) => state.circuits?.breakers?.[s]?.tripped),
    activeBypasses: (state.circuits?.bypasses || []).map((b) => `${b.from}->${b.to}`),
    ewarJammed: Boolean(state.ewar?.jammed),
    lockedRooms: [...(state.ewar?.lockedRooms || [])],
    allocation: { ...state.power.allocation },
  }
  state.blackBox.snapshots.push(snap)
  if (state.blackBox.snapshots.length > 10) state.blackBox.snapshots.shift()
  return snap
}

/** Record a root-cause Black-Box incident correlated with pre-damage ODE snapshots & precursor faults. */
export function recordBlackBoxIncident(state, { kind, cause = '', system = null, room = null, damage = 0, source = '', summary = '' } = {}) {
  if (!state.blackBox) state.blackBox = makeBlackBox()
  const snaps = state.blackBox.snapshots || []
  // Prefer snapshot from 1 tick prior if available, else latest pre-damage snapshot
  const preSnap = snaps.length >= 2 ? snaps[snaps.length - 2] : snaps[snaps.length - 1] || null
  const tempC = Math.round(state.ship.reactorTemp ?? 42)

  let finalSummary = summary
  if (kind === 'hull_impact') {
    const bt = state.blackBox.lastBreakerTrip
    const ej = state.blackBox.lastEwarJam
    const hitLabel = source || 'Enemy weapon'
    if (bt && state.tick - bt.tick >= 0 && state.tick - bt.tick <= 4) {
      const dt = state.tick - bt.tick
      const sysTitle = bt.system.charAt(0).toUpperCase() + bt.system.slice(1)
      const timing = dt === 0 ? 'same tick as' : `${dt} tick${dt === 1 ? '' : 's'} before`
      finalSummary = `Breaker tripped on ${sysTitle} ${timing} ${hitLabel} impact at ${bt.reactorTemp}°C (hull -${Math.round(damage)}, pre-hit shields ${preSnap?.shields ?? 0}/${preSnap?.maxShields ?? 0})`
    } else if (ej && state.tick - ej.tick >= 0 && state.tick - ej.tick <= 5) {
      const dt = state.tick - ej.tick
      finalSummary = `Enemy CAN-bus jamming active ${dt} tick${dt === 1 ? '' : 's'} before ${hitLabel} impact (hull -${Math.round(damage)}, room ${room || 'Hull'})`
    } else if (!finalSummary) {
      finalSummary = `${hitLabel} penetrated shields into ${room || 'Hull'} (-${Math.round(damage)} hull at ${tempC}°C, pre-hit dShields ${preSnap?.dShieldsPerTick ?? 0}/t)`
    }
  }

  const incident = {
    id: state.blackBox.nextIncidentId++,
    tick: state.tick,
    kind,
    summary: finalSummary || `${kind} fault at ${tempC}°C`,
    cause: cause || kind,
    system: system || null,
    room: room || null,
    damage: Math.round(damage || 0),
    reactorTemp: tempC,
    preSnapshot: preSnap ? structuredClone(preSnap) : null,
  }
  state.blackBox.incidents.unshift(incident)
  if (state.blackBox.incidents.length > 16) state.blackBox.incidents.length = 16
  return incident
}

export function getLastBlackBoxIncident(state) {
  return state.blackBox?.incidents?.[0] ? structuredClone(state.blackBox.incidents[0]) : null
}

export function snapshotBlackBox(state) {
  const incidents = (state.blackBox?.incidents || []).slice(0, 8).map((i) => structuredClone(i))
  return {
    lastIncident: incidents[0] || null,
    incidents,
  }
}

/** Recompute available reactor power and enforce exact power conservation. */
export function recomputePower(state) {
  const cap = 10 + state.upgrades.reactor * 2
  state.power.reactorCapacity = cap
  state.power.caps = {
    shields: 4 + state.upgrades.shields,
    weapons: 4 + state.upgrades.weapons,
    engines: 4 + state.upgrades.engines,
    lifeSupport: 3,
    drones: 3 + state.upgrades.drones,
  }
  const integrityFactor = 0.35 + 0.65 * (state.rooms.Reactor.integrity / 100)
  const baseAvailable = Math.max(2, Math.round(cap * integrityFactor))
  const bonus = state.ship.overchargeTicks > 0 ? 2 : 0
  state.power.available = baseAvailable + bonus

  const alloc = state.power.allocation
  for (const sys of POWER_SYSTEMS) {
    alloc[sys] = clamp(Math.round(Number(alloc[sys]) || 0), 0, state.power.caps[sys])
  }
  let total = POWER_SYSTEMS.reduce((s, k) => s + alloc[k], 0)
  const trimOrder = ['engines', 'weapons', 'drones', 'shields', 'lifeSupport']
  while (total > state.power.available) {
    let trimmed = false
    for (const k of trimOrder) {
      if (alloc[k] > 0 && total > state.power.available) {
        alloc[k]--
        total--
        trimmed = true
      }
    }
    if (!trimmed) break
  }

  const effShields = effectiveSystemPower(state, 'shields')
  const shieldInt = Math.max(0.25, state.rooms.Shields.integrity / 100)
  state.ship.maxShields = Math.round(effShields * 25 * shieldInt) + (state.ship.bonusMaxShields || 0)
  if (state.ship.shields > state.ship.maxShields) {
    state.ship.shields = state.ship.maxShields
  }
  return state.power
}

/** Apply Kael's power routing plan safely within reactor budget. */
export function applyPowerRoute(state, plan = {}) {
  const next = { ...state.power.allocation }
  for (const sys of POWER_SYSTEMS) {
    if (plan[sys] !== undefined && Number.isFinite(Number(plan[sys]))) {
      next[sys] = clamp(Math.round(Number(plan[sys])), 0, state.power.caps[sys])
    }
  }
  const available = state.power.available
  let sum = POWER_SYSTEMS.reduce((acc, s) => acc + next[s], 0)
  if (sum > available) {
    const order = POWER_SYSTEMS.slice().sort((a, b) => (plan[a] !== undefined ? 1 : 0) - (plan[b] !== undefined ? 1 : 0))
    let guard = 0
    while (sum > available && guard++ < 40) {
      for (const k of order) {
        if (sum <= available) break
        if (next[k] > 0) {
          next[k]--
          sum--
        }
      }
    }
  }
  state.power.allocation = next
  recomputePower(state)
  return state.power.allocation
}

export function triggerOvercharge(state) {
  if (state.ship.overchargeTicks > 0 || state.ship.overchargeCooldown > 0) return false
  state.ship.overchargeTicks = 16
  state.ship.overchargeCooldown = 44
  recomputePower(state)
  emitFx(state, 'overcharge_pulse', { room: 'Reactor', ttl: 10 })
  addEvent(state, 'engineering', 'Kael engaged Reactor Overcharge (+2 power bars).')
  return true
}

export function triggerCoolReactor(state) {
  if (state.ship.coolCooldown > 0) return false
  state.ship.coolCooldown = 20
  state.ship.overchargeTicks = 0
  state.ship.reactorTemp = Math.max(25, +((state.ship.reactorTemp ?? 42) - 35).toFixed(2))
  const r = state.rooms.Reactor
  const cooled = Math.min(r.fire, 50)
  r.fire = Math.max(0, r.fire - 50)
  r.o2 = Math.min(100, r.o2 + 12)
  recomputePower(state)
  emitFx(state, 'cool_burst', { room: 'Reactor', ttl: 8 })
  addEvent(state, 'engineering', cooled > 0 ? `Kael flushed Reactor coolant (fire -${Math.round(cooled)}, core ${Math.round(state.ship.reactorTemp)}°C).` : `Kael flushed Reactor coolant lines (core ${Math.round(state.ship.reactorTemp)}°C).`)
  return true
}

/** NEW CAPABILITY 1: Deploy countermeasure chaff flares to draw enemy missiles off-course! */
export function deployDecoy(state) {
  if (state.ship.decoys <= 0) return { ok: false, reason: 'no_decoys' }
  if (state.ship.decoyActive || state.ship.decoyCooldown > 0) return { ok: false, reason: 'cooldown' }
  state.ship.decoys--
  state.ship.decoyActive = true
  state.ship.decoyTicks = 14
  state.ship.decoyCooldown = 24
  emitFx(state, 'decoy_flare', { ttl: 14 })
  addEvent(state, 'helm', `Lyra deployed countermeasure chaff decoys (${state.ship.decoys} left) — incoming missiles lured off-course!`)
  return { ok: true, remaining: state.ship.decoys }
}

/** NEW CAPABILITY 2: Electronic warfare hack temporarily disabling enemy shields or weapons! */
export function hackEnemy(state, system = 'weapons') {
  const enemy = state.enemy
  if (!enemy || !enemy.alive) return { ok: false, reason: 'no_enemy' }
  if (!HACKABLE_SYSTEMS.includes(system)) return { ok: false, reason: 'invalid_system' }
  if (state.ship.hackCooldown > 0) return { ok: false, reason: 'cooldown' }
  if (state.power.allocation.weapons < 1 && state.rooms.Bridge.integrity < 35) {
    return { ok: false, reason: 'unpowered' }
  }

  state.ship.hackCooldown = 30
  enemy.hackedSystem = system
  enemy.hackTicks = 16
  state.stats.systemsHacked++

  let detail = ''
  if (system === 'shields') {
    const drain = Math.round(enemy.shields * 0.45)
    enemy.shields = Math.max(0, enemy.shields - drain)
    detail = `dropped enemy shields by ${drain} and halted shield recharge`
  } else {
    for (const w of enemy.weapons) {
      w.charge = Math.max(0, Math.round(w.charge * 0.5))
    }
    detail = 'scrambled weapon fire-control and froze enemy charge'
  }

  emitFx(state, 'ewar_hack', { system, ttl: 16 })
  addEvent(state, 'combat', `Voss executed E-War hack on ${enemy.vessel} ${system.toUpperCase()}: ${detail}!`)
  return { ok: true, system, ticks: enemy.hackTicks }
}

export function isEnemyBoardable(state) {
  const e = state.enemy
  if (!e || !e.alive) return false
  return Boolean(
    e.shipClass === 'derelict' ||
      e.ceaseFire ||
      e.hull <= e.maxHull * 0.6 ||
      state.sector.archetype === 'derelict_hulk' ||
      state.sector.archetype === 'ancient_anomaly',
  )
}

/** NEW CAPABILITY 3: Launch autonomous salvage/boarding drone shuttle onto derelicts or weakened ships! */
export function launchAwayTeam(state) {
  if (state.ship.awayTeam.active) return { ok: false, reason: 'already_active' }
  if (state.ship.awayTeamCooldown > 0) return { ok: false, reason: 'cooldown' }
  if (!isEnemyBoardable(state)) return { ok: false, reason: 'target_too_strong' }

  const target = state.enemy
  state.ship.awayTeam = {
    active: true,
    phase: 'outbound',
    ticksLeft: 14,
    totalTicks: 14,
    progress: 0,
    targetVessel: target.vessel,
    techName: state.sector.techRewardName || 'Precursor Salvage Core',
  }
  state.ship.awayTeamCooldown = 34
  emitFx(state, 'away_team_launch', { ttl: 14 })
  addEvent(state, 'damage', `Nora launched autonomous Away-Team pod from Cargo Airlock toward ${target.vessel}!`)
  return { ok: true, targetVessel: target.vessel, techName: state.ship.awayTeam.techName }
}

function stepAwayTeam(state) {
  const at = state.ship.awayTeam
  if (!at || !at.active) return

  at.ticksLeft--
  const elapsed = at.totalTicks - at.ticksLeft
  at.progress = clamp(elapsed / at.totalTicks, 0, 1)

  if (elapsed <= 5) {
    at.phase = 'outbound'
  } else if (elapsed <= 9) {
    at.phase = 'boarding'
    if (elapsed === 7) emitFx(state, 'away_team_scan', { ttl: 6 })
  } else {
    at.phase = 'returning'
  }

  if (at.ticksLeft <= 0) {
    at.active = false
    at.phase = 'idle'
    at.progress = 1
    state.stats.awayMissions++

    // Risk check if target is actively hostile & unhacked
    const hostileRisk = state.enemy?.alive && !state.enemy.ceaseFire && state.enemy.disposition === 'hostile' && state.enemy.hackedSystem !== 'weapons'
    if (hostileRisk && nextRand(state) < 0.28) {
      state.ship.hull = Math.max(1, state.ship.hull - 5)
      state.rooms.CargoAirlock.integrity = Math.max(25, state.rooms.CargoAirlock.integrity - 10)
      state.rooms.CargoAirlock.scorch = clamp((state.rooms.CargoAirlock.scorch || 0) + 25, 0, 100)
      state.ship.scrap += 16
      addEvent(state, 'alert', `Away-Team pod took defensive fire returning from ${at.targetVessel} (-5 hull), but secured +16 scrap!`)
      return
    }

    // Grant Rare Tech reward!
    const spec = RARE_TECH_BONUSES[(state.sectorIndex + state.ship.rareTech.length) % RARE_TECH_BONUSES.length]
    const techTitle = at.techName || spec.name
    if (spec.kind === 'shields') {
      state.ship.bonusMaxShields = (state.ship.bonusMaxShields || 0) + 18
      recomputePower(state)
      state.ship.shields = state.ship.maxShields
    } else if (spec.kind === 'decoys') {
      state.ship.decoys = Math.min(6, state.ship.decoys + 2)
      state.ship.scrap += 22
    } else if (spec.kind === 'hull') {
      state.ship.hull = Math.min(state.ship.maxHull, state.ship.hull + 22)
      for (const id of ROOM_IDS) state.rooms[id].fire = 0
    } else if (spec.kind === 'power') {
      state.upgrades.reactor = Math.min(4, state.upgrades.reactor + 1)
      state.ship.scrap += 15
      recomputePower(state)
    } else if (spec.kind === 'missiles') {
      state.ship.missiles += 3
      state.ship.scrap += 20
    } else {
      state.ship.fuel += 2
      state.ship.jumpCharge = Math.min(100, state.ship.jumpCharge + 25)
    }

    state.ship.rareTech.push({ name: techTitle, bonus: spec.summary, sector: state.sector.name, tick: state.tick })
    // Boost crew morale on successful boarding!
    for (const id of Object.keys(state.crew)) {
      state.crew[id].morale = clamp(state.crew[id].morale + 5, 0, 100)
    }
    emitFx(state, 'salvage_beam', { amount: 25, ttl: 10 })
    addEvent(state, 'victory', `Away Team returned from ${at.targetVessel} with rare tech [${techTitle}]: ${spec.summary}!`)
  }
}

export function firePlayerWeapon(state, kind, targetRoom = 'weapons') {
  const enemy = state.enemy
  if (!enemy || !enemy.alive) return { ok: false, reason: 'no enemy' }
  if (state.ship.weaponsHoldFire) state.ship.weaponsHoldFire = false
  const target = ENEMY_SYSTEMS.includes(targetRoom) ? targetRoom : 'weapons'
  state.ship.targetSystem = target

  const effWeapons = effectiveSystemPower(state, 'weapons')
  if (kind === 'laser') {
    if (state.ship.laserCharge < 100 || effWeapons < 1) return { ok: false, reason: 'charging' }
    state.ship.laserCharge = 0
    state.stats.shotsFired++
    enemy.ceaseFire = false
    if (enemy.disposition !== 'hostile') {
      enemy.disposition = 'hostile'
      addEvent(state, 'combat', `${enemy.vessel} turns hostile under laser fire!`)
    }
    const baseDmg = 12 + effWeapons * 3 + state.upgrades.weapons * 3
    let shieldAbsorb = Math.min(enemy.shields, baseDmg)
    enemy.shields = Math.max(0, enemy.shields - shieldAbsorb)
    const hullDmg = Math.max(0, baseDmg - shieldAbsorb)
    enemy.hull = Math.max(0, enemy.hull - hullDmg)
    if (hullDmg > 0 && target !== 'hull' && enemy.systemIntegrity[target] !== undefined) {
      enemy.systemIntegrity[target] = Math.max(15, enemy.systemIntegrity[target] - Math.round(hullDmg * 1.4))
    }
    enemy.lastHitTick = state.tick
    emitFx(state, 'laser_player', { target, shieldAbsorb, hullDmg, ttl: 8 })
    addEvent(state, 'combat', `Laser salvo hit ${enemy.vessel} (${target}): shields -${shieldAbsorb}, hull -${hullDmg}.`)
    checkEnemyDestroyed(state)
    return { ok: true, shieldAbsorb, hullDmg }
  }

  if (kind === 'missile') {
    if (state.ship.missiles <= 0 || state.ship.missileCharge < 100 || effWeapons < 2) {
      return { ok: false, reason: 'unavailable' }
    }
    state.ship.missiles--
    state.ship.missileCharge = 0
    state.stats.missilesFired++
    enemy.ceaseFire = false
    if (enemy.disposition !== 'hostile') {
      enemy.disposition = 'hostile'
      addEvent(state, 'combat', `${enemy.vessel} goes red-alert under missile lock!`)
    }
    const hullDmg = 24 + state.upgrades.weapons * 4
    enemy.hull = Math.max(0, enemy.hull - hullDmg)
    if (target !== 'hull' && enemy.systemIntegrity[target] !== undefined) {
      enemy.systemIntegrity[target] = Math.max(10, enemy.systemIntegrity[target] - 32)
    }
    enemy.lastHitTick = state.tick
    emitFx(state, 'missile_player', { target, hullDmg, ttl: 12 })
    addEvent(state, 'combat', `Breacher missile pierced ${enemy.vessel}'s shields (${target}): hull -${hullDmg}!`)
    checkEnemyDestroyed(state)
    return { ok: true, hullDmg }
  }
  return { ok: false, reason: 'unknown weapon' }
}

function checkEnemyDestroyed(state) {
  const enemy = state.enemy
  if (enemy && enemy.alive && enemy.hull <= 0) {
    enemy.alive = false
    enemy.ceaseFire = true
    state.stats.enemiesDefeated++
    const scrapGain = enemy.bountyScrap || 35
    const fuelGain = enemy.bountyFuel || 0
    state.ship.scrap += scrapGain
    state.ship.fuel += fuelGain
    for (const id of Object.keys(state.crew)) {
      state.crew[id].morale = clamp(state.crew[id].morale + 6, 0, 100)
      state.crew[id].stress = clamp(state.crew[id].stress - 8, 0, 100)
    }
    emitFx(state, 'enemy_explode', { ttl: 18 })
    addEvent(
      state,
      'victory',
      `${enemy.vessel} neutralized! Salvaged +${scrapGain} scrap${fuelGain ? ` and +${fuelGain} fuel` : ''}.`,
    )
    if (state.sectorIndex === state.sectorCount - 1) {
      state.ship.jumpCharge = Math.min(100, state.ship.jumpCharge + 35)
      addEvent(state, 'system', 'Hypergate interdiction cleared! Gate alignment surging.')
    }
  }
}

/** Apply incoming damage to the Meridian (from enemy weapon, meteoroid, or solar flare). */
export function applyIncomingHit(state, { kind = 'laser', damage = 10, fireChance = 0.3, breachChance = 0.15, roomId = null, source = 'Enemy' } = {}) {
  if (state.status !== 'active') return { evaded: false, decoyed: false, hullDmg: 0, shieldAbsorb: 0 }

  // Active chaff decoy draws enemy missile salvos completely off-course!
  if (kind === 'missile' && state.ship.decoyActive) {
    state.stats.missilesDecoyed++
    emitFx(state, 'missile_decoyed', { source, ttl: 12 })
    addEvent(state, 'helm', `Chaff decoy lured ${source}'s missile salvo harmlessly off-course!`)
    return { evaded: true, decoyed: true, hullDmg: 0, shieldAbsorb: 0 }
  }

  const engFactor = Math.max(0.25, state.rooms.Engines.integrity / 100)
  const bridgeBonus = state.rooms.Bridge.integrity > 40 ? 0.05 : 0
  const chaffBonus = state.ship.decoyActive ? 0.08 : 0
  const effEngines = effectiveSystemPower(state, 'engines')
  const evadeChance =
    kind === 'solar_flare'
      ? 0
      : clamp(0.05 * effEngines * engFactor + bridgeBonus + chaffBonus + (state.ship.evading ? 0.2 : 0), 0, 0.62)

  if (nextRand(state) < evadeChance) {
    state.stats.evadedHits++
    emitFx(state, 'evade_flash', { source, kind, ttl: 8 })
    addEvent(state, 'helm', `Lyra evaded ${source} ${kind}!`)
    return { evaded: true, decoyed: false, hullDmg: 0, shieldAbsorb: 0 }
  }

  state.stats.hitsTaken++
  const targetId = roomId && state.rooms[roomId] ? roomId : ROOM_IDS[Math.floor(nextRand(state) * ROOM_IDS.length)]
  const room = state.rooms[targetId]

  let shieldAbsorb = 0
  let hullDmg = 0

  if (kind === 'ion') {
    shieldAbsorb = Math.min(state.ship.shields, damage * 1.5)
    state.ship.shields = Math.max(0, state.ship.shields - shieldAbsorb)
    if (shieldAbsorb < damage) {
      hullDmg = Math.round((damage - shieldAbsorb) * 0.4)
      room.integrity = Math.max(15, room.integrity - Math.round(damage * 0.8))
    }
    emitFx(state, 'ion_enemy', { room: targetId, shieldAbsorb, hullDmg, ttl: 10 })
    // Enemy Ion hit arcs through ship conduits and can trip a subsystem circuit breaker!
    const arcSys = ROOM_TO_SYSTEM[targetId] || 'shields'
    if (!state.circuits?.breakers?.[arcSys]?.tripped && (hullDmg > 0 || state.ship.shields <= 25 || nextRand(state) < 0.65)) {
      tripCircuitBreaker(state, arcSys, 'ion_arc')
    }
  } else if (kind === 'missile') {
    shieldAbsorb = Math.min(state.ship.shields, Math.round(damage * 0.25))
    state.ship.shields = Math.max(0, state.ship.shields - shieldAbsorb)
    hullDmg = Math.max(1, damage - shieldAbsorb)
    emitFx(state, 'missile_enemy', { room: targetId, shieldAbsorb, hullDmg, ttl: 12 })
  } else if (kind === 'solar_flare') {
    shieldAbsorb = Math.min(state.ship.shields, damage)
    state.ship.shields = Math.max(0, state.ship.shields - shieldAbsorb)
    hullDmg = Math.max(0, Math.round((damage - shieldAbsorb) * 0.5))
    emitFx(state, 'solar_flare', { room: targetId, shieldAbsorb, hullDmg, ttl: 14 })
  } else {
    shieldAbsorb = Math.min(state.ship.shields, damage)
    state.ship.shields = Math.max(0, state.ship.shields - shieldAbsorb)
    hullDmg = Math.max(0, damage - shieldAbsorb)
    emitFx(state, kind === 'meteoroid' ? 'meteoroid' : 'laser_enemy', { room: targetId, shieldAbsorb, hullDmg, ttl: 9 })
  }

  if (shieldAbsorb > 0) {
    if (state.telemetryTrack) {
      state.telemetryTrack.combatShieldDrainRate = +((state.telemetryTrack.combatShieldDrainRate || 0) + shieldAbsorb).toFixed(2)
    }
    emitFx(state, 'shield_hit', { room: targetId, amount: shieldAbsorb, ttl: 8 })
  }
  if (hullDmg > 0) {
    if (state.telemetryTrack) {
      state.telemetryTrack.combatHullDrainRate = +((state.telemetryTrack.combatHullDrainRate || 0) + hullDmg).toFixed(2)
      if (kind !== 'meteoroid' && kind !== 'solar_flare') {
        state.telemetryTrack.lastShieldPenetrationTick = state.tick
        state.telemetryTrack.lastShieldPenetrationKind = kind
      }
    }
    state.ship.hull = Math.max(0, state.ship.hull - hullDmg)
    room.integrity = Math.max(10, room.integrity - Math.round(hullDmg * 1.35))
    room.scorch = clamp((room.scorch || 0) + Math.round(hullDmg * 2.5), 0, 100)
    emitFx(state, 'hull_hit', { room: targetId, amount: hullDmg, ttl: 10 })
    const hitTypeLabel = kind === 'missile' ? 'Missile' : kind === 'ion' ? 'Ion' : kind === 'meteoroid' ? 'Asteroid' : kind === 'solar_flare' ? 'Solar Flare' : 'Laser'
    recordBlackBoxIncident(state, {
      kind: 'hull_impact',
      cause: `${kind}_penetration`,
      system: ROOM_TO_SYSTEM[targetId] || null,
      room: targetId,
      damage: hullDmg,
      source: hitTypeLabel,
    })
    if (room.crewOfficer && state.crew[room.crewOfficer]) {
      state.crew[room.crewOfficer].stress = clamp(state.crew[room.crewOfficer].stress + 8, 0, 100)
      state.crew[room.crewOfficer].morale = clamp(state.crew[room.crewOfficer].morale - 3, 0, 100)
    }
    if (nextRand(state) < fireChance) {
      room.fire = clamp(room.fire + 38 + Math.round(nextRand(state) * 20), 0, 100)
      addEvent(state, 'alert', `Fire ignited in ${room.label}!`)
    }
    if (nextRand(state) < breachChance) {
      room.breach = clamp(room.breach + 35 + Math.round(nextRand(state) * 20), 0, 100)
      addEvent(state, 'alert', `Hull breach in ${room.label}!`)
    }
    recomputePower(state)
    if (state.ship.hull <= 0) {
      state.status = 'defeat'
      state.statusReason = `ISV Meridian broke apart in ${state.sector.name} under ${source} impact.`
      addEvent(state, 'defeat', state.statusReason)
    }
  } else if (kind === 'solar_flare' && state.ship.shields < 25) {
    room.fire = clamp(room.fire + 28, 0, 100)
    addEvent(state, 'alert', `Solar radiation sparked fire in ${room.label}!`)
  }
  return { evaded: false, decoyed: false, hullDmg, shieldAbsorb, room: targetId }
}

/** Damage Control actions (Nora). */
export function dispatchDrone(state, roomId) {
  if (!state.rooms[roomId]) return false
  const activeLimit = Math.min(state.drones.length, Math.max(1, state.power.allocation.drones))
  const pool = state.drones.slice(0, activeLimit)
  let chosen = pool.find((d) => d.targetRoom === roomId)
  if (!chosen) chosen = pool.find((d) => d.mode === 'idle')
  if (!chosen) {
    chosen = pool.reduce((best, d) => {
      const r = d.targetRoom ? state.rooms[d.targetRoom] : null
      const score = r ? r.fire + r.breach + (100 - r.integrity) : 0
      const bestR = best.targetRoom ? state.rooms[best.targetRoom] : null
      const bestScore = bestR ? bestR.fire + bestR.breach + (100 - bestR.integrity) : 0
      return score < bestScore ? d : best
    }, pool[0])
  }
  if (!chosen) return false
  if (chosen.targetRoom !== roomId) {
    chosen.targetRoom = roomId
    chosen.mode = chosen.room === roomId ? 'repair' : 'moving'
  }
  return true
}

export function setRoomVent(state, roomId, vented = true) {
  const room = state.rooms[roomId]
  if (!room) return false
  if (room.doorLocked) {
    addEvent(state, 'alert', `Blast doors in ${room.label} are E-War locked — Voss must run counterJam()!`)
    return false
  }
  if (room.vented !== vented) {
    room.vented = Boolean(vented)
    if (vented) {
      room.sealed = true
      emitFx(state, 'vent_burst', { room: roomId, ttl: 10 })
      addEvent(state, 'damage', `Nora vented ${room.label}${room.crewPresent ? ' (crew hypoxia risk!)' : ''}.`)
    } else {
      addEvent(state, 'damage', `Nora closed vents in ${room.label}.`)
    }
  }
  return true
}

export function setRoomSeal(state, roomId, sealed = true) {
  const room = state.rooms[roomId]
  if (!room) return false
  if (room.doorLocked) {
    addEvent(state, 'alert', `Blast doors in ${room.label} are E-War locked — Voss must run counterJam()!`)
    return false
  }
  room.sealed = Boolean(sealed)
  if (!sealed) room.vented = false
  return true
}

/** Helm & Comms actions (Lyra). */
export function engageEvade(state) {
  state.ship.evading = true
  state.ship.evadeTicks = 8
  return true
}

export function boostJumpCharge(state) {
  const eng = effectiveSystemPower(state, 'engines')
  if (eng <= 0) return state.ship.jumpCharge
  const factor = Math.max(0.3, state.rooms.Engines.integrity / 100)
  state.ship.jumpCharge = clamp(state.ship.jumpCharge + (1.4 + eng * 0.9) * factor, 0, 100)
  return state.ship.jumpCharge
}

export function performSalvage(state) {
  if (state.sector.salvageCollected || state.sector.salvageAvailable <= 0 || state.ship.salvageCooldown > 0) {
    return { ok: false, scrap: 0 }
  }
  const gain = Math.min(12, state.sector.salvageAvailable)
  state.sector.salvageAvailable -= gain
  state.ship.scrap += gain
  state.ship.salvageCooldown = 14
  if (state.sector.salvageAvailable <= 0) state.sector.salvageCollected = true
  emitFx(state, 'salvage_beam', { amount: gain, ttl: 10 })
  addEvent(state, 'helm', `Lyra swept debris field: +${gain} scrap.`)
  return { ok: true, scrap: gain }
}

/** Spend scrap on ship upgrades or repairs. */
export function applyUpgrade(state, kind) {
  const spec = UPGRADE_COSTS[kind]
  if (!spec) return { ok: false, error: `Unknown upgrade: ${kind}` }
  const currentLevel = state.upgrades[kind] ?? 0
  if (currentLevel >= spec.maxLevel) return { ok: false, error: `${spec.label} is already at max level.` }
  const cost = spec.baseCost + currentLevel * spec.step
  if (state.ship.scrap < cost) return { ok: false, error: `Need ${cost} scrap (have ${state.ship.scrap}).` }

  state.ship.scrap -= cost
  if (kind === 'hull_patch') {
    const before = state.ship.hull
    state.ship.hull = Math.min(state.ship.maxHull, state.ship.hull + 25)
    for (const id of ROOM_IDS) {
      state.rooms[id].integrity = Math.min(100, state.rooms[id].integrity + 20)
      state.rooms[id].scorch = Math.max(0, (state.rooms[id].scorch || 0) - 35)
    }
    addEvent(state, 'engineering', `Hull patched (+${Math.round(state.ship.hull - before)} hull) for ${cost} scrap.`)
  } else if (kind === 'missiles') {
    state.ship.missiles += 3
    addEvent(state, 'engineering', `Fabricated +3 breacher missiles for ${cost} scrap.`)
  } else if (kind === 'decoys') {
    state.ship.decoys = Math.min(6, state.ship.decoys + 2)
    addEvent(state, 'engineering', `Loaded +2 countermeasure chaff decoys for ${cost} scrap.`)
  } else {
    state.upgrades[kind] = currentLevel + 1
    if (kind === 'drones') {
      state.drones.push({
        id: `D${state.drones.length + 1}`,
        x: 135,
        y: 188,
        room: 'CargoAirlock',
        targetRoom: null,
        mode: 'idle',
        spark: 0,
      })
    }
    recomputePower(state)
    addEvent(state, 'engineering', `Installed upgrade: ${spec.label} (${cost} scrap).`)
  }
  return { ok: true, cost, scrap: state.ship.scrap }
}

/** Apply validated forged sector narrative & contact data onto a star chart node. */
export function applyForgedSectorToNode(node, forged) {
  const checked = validateForgedSector(forged, node)
  const v = checked.value
  if (!v) return checked
  node.name = v.title || node.name
  node.description = v.description
  node.anomalyNarrative = v.anomalyNarrative
  node.derelictLog = v.derelictLog
  node.tradeBargain = v.tradeBargain
  node.techRewardName = v.techRewardName
  node.salvageYield = Math.max(15, (node.salvageYield || 24) + v.salvageBonus)
  node.factionHint = v.faction
  node.enemyTemplate = {
    ...node.enemyTemplate,
    name: v.contactName,
    vessel: v.vesselName,
    faction: v.faction,
    disposition: node.archetype === 'hypergate_dreadnought' ? 'hostile' : v.disposition,
    bio: v.bio,
    wants: v.wants,
    greeting: v.greeting,
  }
  node.generated = true
  return checked
}

/** Jump to a selected reachable node on the branching Star Chart (or cross the Hypergate in Column 5). */
export function jumpNextSector(state, { nodeId = null, force = false, forged = null } = {}) {
  if (state.status !== 'active') return { ok: false, error: 'Voyage has already ended.' }
  if (!force && state.ship.jumpCharge < 100) {
    return { ok: false, error: `Jump drive is only ${Math.round(state.ship.jumpCharge)}% charged.` }
  }
  if (!force && state.ship.fuel < 1 && state.sectorIndex < state.sectorCount - 1) {
    return { ok: false, error: 'Insufficient fuel for sector jump. Hail a trader or salvage.' }
  }

  const completedSector = state.sector.name
  if (state.sectorIndex >= state.sectorCount - 1) {
    state.status = 'victory'
    state.statusReason = 'ISV Meridian crossed the Homeward Hypergate intact!'
    emitFx(state, 'jump_flash', { ttl: 20 })
    addEvent(state, 'victory', state.statusReason)
    return { ok: true, victory: true, completedSector }
  }

  const chart = state.starChart
  const curNode = chart.nodes[chart.currentNodeId]
  const reachable = curNode?.edges || []
  const targetId = nodeId || reachable[0]
  const nextNode = targetId ? chart.nodes[targetId] : null

  if (!nextNode) {
    return { ok: false, error: `Unknown star chart node: ${nodeId}` }
  }
  if (!force && !reachable.includes(targetId)) {
    return { ok: false, error: `Node ${targetId} is not reachable from ${curNode.id}. Reachable: ${reachable.join(', ')}` }
  }
  if (force && nextNode.column !== curNode.column + 1) {
    return { ok: false, error: `Target node ${targetId} must be in column ${curNode.column + 1}.` }
  }

  if (forged) {
    applyForgedSectorToNode(nextNode, forged)
  } else if (!nextNode.generated) {
    applyForgedSectorToNode(nextNode, offlineSectorForge(nextNode))
  }

  state.ship.fuel = Math.max(0, state.ship.fuel - 1)
  state.sectorIndex = nextNode.column
  chart.currentNodeId = nextNode.id
  nextNode.visited = true
  if (!chart.visitedNodeIds.includes(nextNode.id)) chart.visitedNodeIds.push(nextNode.id)
  chart.reachableNodeIds = [...nextNode.edges]

  state.sector = nodeToActiveSector(nextNode)
  state.hazardState = {
    active: nextNode.hazard !== 'none',
    kind: nextNode.hazard,
    intensity: nextNode.hazard === 'ion_storm' ? 40 : 0,
    countdown: nextNode.hazard === 'solar_flare' ? 28 : nextNode.hazard === 'asteroids' ? 18 : 0,
    warning: false,
    surgeTicks: 0,
  }
  state.ship.jumpCharge = 0
  state.ship.evading = false
  state.ship.evadeTicks = 0
  state.ship.decoyActive = false
  state.ship.decoyTicks = 0
  state.ship.awayTeam.active = false
  state.ship.awayTeam.phase = 'idle'
  state.activeDebate = null

  for (const id of ROOM_IDS) {
    state.rooms[id].vented = false
    state.rooms[id].doorLocked = false
    state.rooms[id].o2 = Math.min(100, state.rooms[id].o2 + 15)
  }
  if (state.ewar) {
    state.ewar.jammed = false
    state.ewar.jamTicks = 0
    state.ewar.jamSource = null
    state.ewar.jamIntensity = 0
    state.ewar.lockedRooms = []
  }
  for (const id of Object.keys(state.crew)) {
    state.crew[id].morale = clamp(state.crew[id].morale + 4, 0, 100)
    state.crew[id].stress = clamp(state.crew[id].stress - 8, 0, 100)
  }

  state.enemy = spawnEnemyFromTemplate(nextNode.enemyTemplate, state.tick)
  emitFx(state, 'jump_flash', { ttl: 16 })
  addEvent(state, 'system', `Jumped to Column ${nextNode.column + 1}/6 — ${nextNode.name} [${nextNode.archetypeLabel} · ${nextNode.hazardLabel}].`)
  if (nextNode.anomalyNarrative) addEvent(state, 'system', `Sensors: ${nextNode.anomalyNarrative}`)
  addEvent(state, 'comms', nextNode.enemyTemplate.greeting)
  return { ok: true, victory: false, completedSector, nextSector: nextNode.name, nodeId: nextNode.id, archetype: nextNode.archetype }
}

/** Apply diplomatic hail outcome from hail.nl safely to ship & enemy state. */
export function applyHailOutcome(state, captainMessage, outcome) {
  const enemy = state.enemy
  if (!enemy || !enemy.alive) return { ok: false, error: 'No active vessel on comms.' }
  state.stats.hailsSent++
  enemy.hailHistory.push({ from: 'Captain (Meridian)', text: String(captainMessage).slice(0, 260), tick: state.tick })
  enemy.hailHistory.push({ from: enemy.name, text: String(outcome.reply || '...').slice(0, 320), tick: state.tick })
  if (enemy.hailHistory.length > 20) enemy.hailHistory = enemy.hailHistory.slice(-20)

  const scrapDelta = clamp(Math.round(Number(outcome.scrapDelta) || 0), -state.ship.scrap, 50)
  const fuelDelta = clamp(Math.round(Number(outcome.fuelDelta) || 0), -state.ship.fuel, 4)
  const hullDelta = clamp(Math.round(Number(outcome.hullDelta) || 0), -15, 30)
  const missilesDelta = clamp(Math.round(Number(outcome.missilesDelta) || 0), -state.ship.missiles, 5)
  const jumpBoost = clamp(Math.round(Number(outcome.jumpBoost) || 0), 0, 40)

  state.ship.scrap = Math.max(0, state.ship.scrap + scrapDelta)
  state.ship.fuel = Math.max(0, state.ship.fuel + fuelDelta)
  state.ship.hull = clamp(state.ship.hull + hullDelta, 1, state.ship.maxHull)
  state.ship.missiles = Math.max(0, state.ship.missiles + missilesDelta)
  state.ship.jumpCharge = clamp(state.ship.jumpCharge + jumpBoost, 0, 100)

  if (['friendly', 'neutral', 'cautious', 'hostile'].includes(outcome.newDisposition)) {
    enemy.disposition = outcome.newDisposition
  }
  enemy.ceaseFire = Boolean(outcome.ceaseFire) || enemy.disposition === 'friendly' || enemy.disposition === 'neutral'
  if (enemy.ceaseFire) {
    for (const w of enemy.weapons) w.charge = Math.min(w.charge, 25)
    state.crew.lyra.morale = clamp(state.crew.lyra.morale + 5, 0, 100)
  }

  addEvent(state, 'comms', `${enemy.name}: "${outcome.reply}"`)
  if (outcome.summary) addEvent(state, 'comms', `Comms outcome: ${outcome.summary}`)
  return {
    ok: true,
    applied: { scrapDelta, fuelDelta, hullDelta, missilesDelta, jumpBoost, ceaseFire: enemy.ceaseFire, disposition: enemy.disposition },
  }
}

/** Build and trigger a contextual Bridge Debate between two officers during a crisis. */
export function triggerBridgeDebate(state, forcedKind = null) {
  if (state.activeDebate && !forcedKind) return state.activeDebate
  const burningRoom = ROOM_IDS.map((id) => state.rooms[id]).find((r) => r.fire >= 28)
  const hostile = state.enemy?.alive && !state.enemy.ceaseFire && state.enemy.disposition === 'hostile'
  const boardable = isEnemyBoardable(state) && !state.ship.awayTeam.active && state.ship.awayTeamCooldown === 0

  let kind = forcedKind
  if (!kind) {
    if (burningRoom) kind = 'fire_vent_vs_reactor'
    else if (hostile && state.ship.shields < 35) kind = 'overcharge_vs_safety'
    else if (hostile && (state.enemy.weapons.some((w) => w.kind === 'missile') || state.enemy.shields >= 30)) kind = 'missile_vs_ewar'
    else if (boardable && state.ship.jumpCharge >= 40) kind = 'away_team_vs_jump'
    else if (state.enemy?.alive && state.enemy.disposition === 'cautious') kind = 'bluff_vs_hack'
  }
  if (!kind) return null

  const targetRoomId = burningRoom?.id || 'CargoAirlock'
  const templates = {
    fire_vent_vs_reactor: {
      kind,
      title: `Fire Containment Dispute — ${targetRoomId}`,
      summary: `Flames in ${targetRoomId} threaten adjacent bulkheads.`,
      optionA: {
        officerId: 'nora',
        label: `Side with Nora: Vent ${targetRoomId}`,
        pitch: `Captain, fire in ${targetRoomId} is climbing—vent the bay to vacuum right now before it spreads!`,
        action: { type: 'vent_room', room: targetRoomId },
        orderHint: `Nora: immediately vent ${targetRoomId} whenever fire exceeds 30`,
      },
      optionB: {
        officerId: 'kael',
        label: 'Side with Kael: Hold Pressure & Drones',
        pitch: `Negative! Venting bleeds thermal pressure near the core—dispatch drones and let me flush reactor coolant!`,
        action: { type: 'cool_and_drone', room: targetRoomId },
        orderHint: 'Kael: keep reactor coolant ready and boost drone power during fires',
      },
    },
    overcharge_vs_safety: {
      kind,
      title: 'Reactor Redline Dispute',
      summary: 'Shields are buckling under incoming fire and sector hazards.',
      optionA: {
        officerId: 'kael',
        label: 'Side with Kael: Overcharge Reactor (+2 MW)',
        pitch: 'Give me clearance to redline the core—+2 MW right now keeps both shields and guns online!',
        action: { type: 'overcharge' },
        orderHint: 'Kael: overcharge the reactor whenever shields drop below 35 under hostile fire',
      },
      optionB: {
        officerId: 'nora',
        label: 'Side with Nora: Cut Weapons → Max Shields',
        pitch: 'Core heat is already high! Pull weapons power into shields instead of risking a reactor fire!',
        action: { type: 'safe_shields' },
        orderHint: 'Kael: pull power from weapons to max shields instead of overcharging',
      },
    },
    missile_vs_ewar: {
      kind,
      title: 'Tactical Engagement Dispute',
      summary: `${state.enemy?.vessel || 'Hostile vessel'} has active shields and weapon locks.`,
      optionA: {
        officerId: 'voss',
        label: 'Side with Voss: Hack Enemy Weapons',
        pitch: 'Let me run an electronic warfare spike into their fire-control—freeze their guns before they shoot!',
        action: { type: 'hack_weapons' },
        orderHint: 'Voss: hack enemy weapons via hackEnemy before trading missile salvos',
      },
      optionB: {
        officerId: 'lyra',
        label: 'Side with Lyra: Deploy Chaff Decoy & Evade',
        pitch: 'Save our power cycle—I am popping chaff decoys and burning hard to pull their missiles wide!',
        action: { type: 'decoy_evade' },
        orderHint: 'Lyra: deployDecoy whenever enemy missiles or weapons are imminent',
      },
    },
    away_team_vs_jump: {
      kind,
      title: 'Boarding Risk vs. Jump Escape',
      summary: `${state.enemy?.vessel || 'Target vessel'} shows rare precursor tech signatures.`,
      optionA: {
        officerId: 'nora',
        label: 'Side with Nora: Launch Away Team',
        pitch: 'Sensors confirm rare prototype tech inside that hull—launch the autonomous boarding pod now!',
        action: { type: 'launch_away_team' },
        orderHint: 'Nora: launchAwayTeam whenever a derelict or weakened enemy is boardable',
      },
      optionB: {
        officerId: 'lyra',
        label: 'Side with Lyra: Spool Jump Drive',
        pitch: 'Too risky in open space—let me surge the jump capacitors so we clear this sector intact!',
        action: { type: 'boost_jump' },
        orderHint: 'Lyra: prioritize chargeJump over risky boarding operations',
      },
    },
    bluff_vs_hack: {
      kind,
      title: 'First-Contact Stance Dispute',
      summary: `${state.enemy?.vessel || 'Unknown vessel'} holds weapons on standby.`,
      optionA: {
        officerId: 'voss',
        label: 'Side with Voss: Preemptive Shield Hack',
        pitch: 'Never trust a silent gunship—let me strip their shield harmonics with E-War right now!',
        action: { type: 'hack_shields' },
        orderHint: 'Voss: hack enemy shields at the start of tense encounters',
      },
      optionB: {
        officerId: 'lyra',
        label: 'Side with Lyra: Evasive Readiness & Jump',
        pitch: 'Hold electronic aggression! Keep helm evasive and spool jump while Captain hails them.',
        action: { type: 'evade_jump' },
        orderHint: 'Lyra: maintain evasive maneuvers and charge jump during cautious contacts',
      },
    },
  }

  const tpl = templates[kind]
  if (!tpl) return null
  const debate = {
    id: state.nextDebateId++,
    tick: state.tick,
    ...tpl,
  }
  state.activeDebate = debate
  state.debateCooldown = 28
  addEvent(state, 'comms', `BRIDGE DEBATE [${debate.title}]: ${tpl.optionA.officerId.toUpperCase()} vs ${tpl.optionB.officerId.toUpperCase()}!`)
  return debate
}

/** Resolve the active Bridge Debate by siding with Option A, Option B, or dismissing. */
export function resolveBridgeDebate(state, choice) {
  const debate = state.activeDebate
  if (!debate) return { ok: false, error: 'No active bridge debate to resolve.' }

  if (choice === 'dismiss') {
    state.activeDebate = null
    addEvent(state, 'captain', 'Captain tabled the bridge debate — officers return to standing doctrines.')
    return { ok: true, dismissed: true }
  }

  const pickA = choice === 'a' || choice === debate.optionA.officerId
  const pickB = choice === 'b' || choice === debate.optionB.officerId
  if (!pickA && !pickB) return { ok: false, error: `Invalid debate choice: ${choice}` }

  const winner = pickA ? debate.optionA : debate.optionB
  const loser = pickA ? debate.optionB : debate.optionA

  // Execute the winning officer's concrete bridge action immediately
  const act = winner.action
  if (act.type === 'vent_room') {
    setRoomVent(state, act.room, true)
  } else if (act.type === 'cool_and_drone') {
    triggerCoolReactor(state)
    dispatchDrone(state, act.room)
  } else if (act.type === 'overcharge') {
    triggerOvercharge(state)
  } else if (act.type === 'safe_shields') {
    applyPowerRoute(state, { shields: state.power.caps.shields, weapons: 1, engines: 2, lifeSupport: 1, drones: 2 })
  } else if (act.type === 'hack_weapons') {
    hackEnemy(state, 'weapons')
  } else if (act.type === 'hack_shields') {
    hackEnemy(state, 'shields')
  } else if (act.type === 'decoy_evade') {
    deployDecoy(state)
    engageEvade(state)
  } else if (act.type === 'launch_away_team') {
    launchAwayTeam(state)
  } else if (act.type === 'boost_jump') {
    state.ship.jumpCharge = clamp(state.ship.jumpCharge + 18, 0, 100)
    addEvent(state, 'helm', 'Lyra surged Jump Drive alignment (+18%).')
  } else if (act.type === 'evade_jump') {
    engageEvade(state)
    state.ship.jumpCharge = clamp(state.ship.jumpCharge + 12, 0, 100)
  }

  // Update living crew morale, trust, stress & interpersonal respect!
  const wCrew = state.crew[winner.officerId]
  const lCrew = state.crew[loser.officerId]
  if (wCrew) {
    wCrew.morale = clamp(wCrew.morale + 8, 0, 100)
    wCrew.trust = clamp(wCrew.trust + 7, 0, 100)
    wCrew.stress = clamp(wCrew.stress - 6, 0, 100)
    wCrew.mood = computeMood(wCrew, state.ship.redAlert)
  }
  if (lCrew) {
    lCrew.morale = clamp(lCrew.morale - 4, 0, 100)
    lCrew.trust = clamp(lCrew.trust - 2, 0, 100)
    lCrew.stress = clamp(lCrew.stress + 4, 0, 100)
    if (lCrew.respect && lCrew.respect[winner.officerId] !== undefined) {
      lCrew.respect[winner.officerId] = clamp(lCrew.respect[winner.officerId] - 3, 20, 100)
    }
    lCrew.mood = computeMood(lCrew, state.ship.redAlert)
  }

  state.stats.debatesResolved++
  const record = {
    id: debate.id,
    tick: state.tick,
    title: debate.title,
    sidedWith: winner.officerId,
    overruled: loser.officerId,
    actionLabel: winner.label,
  }
  state.debateHistory.unshift(record)
  if (state.debateHistory.length > 10) state.debateHistory.length = 10
  state.activeDebate = null

  addEvent(state, 'captain', `Captain sided with ${winner.officerId.toUpperCase()}: ${winner.label}.`)
  addEvent(state, 'officer', `${loser.officerId.toUpperCase()}: "Copy Captain — deferring to ${winner.officerId.toUpperCase()}'s call."`)
  return { ok: true, sidedWith: winner.officerId, overruled: loser.officerId, record }
}

function computeMood(c, redAlert) {
  if (redAlert && c.stress >= 55) return 'alarmed'
  if (c.stress >= 60 || c.morale < 40) return 'strained'
  if (c.stress >= 35 || redAlert) return 'tense'
  if (c.morale >= 80 && c.stress < 25) return 'confident'
  return 'focused'
}

function stepCrewAndDebates(state) {
  if (state.tick % 4 === 0) {
    const stations = { kael: 'Reactor', voss: 'Weapons', nora: 'Medbay', lyra: 'Bridge' }
    for (const [id, c] of Object.entries(state.crew)) {
      const room = state.rooms[stations[id]]
      let stressDelta = state.ship.redAlert ? 1.8 : -1.6
      if (room.fire > 20) stressDelta += 3.5
      if (room.o2 < 40) stressDelta += 4
      if (state.ship.hull < 45) stressDelta += 1.5
      c.stress = clamp(+(c.stress + stressDelta).toFixed(1), 0, 100)

      let moraleDelta = 0
      if (room.o2 < 25) moraleDelta -= 2.5
      else if (!state.ship.redAlert && state.ship.hull > 65) moraleDelta += 0.6
      else if (state.ship.hull < 35) moraleDelta -= 1.0
      c.morale = clamp(+(c.morale + moraleDelta).toFixed(1), 0, 100)
      c.mood = computeMood(c, state.ship.redAlert)
    }
  }

  if (state.debateCooldown > 0) state.debateCooldown--
  if (!state.activeDebate && state.debateCooldown <= 0) {
    const hasCrisis =
      ROOM_IDS.some((id) => state.rooms[id].fire >= 28) ||
      (state.enemy?.alive && !state.enemy.ceaseFire && state.enemy.disposition === 'hostile') ||
      (isEnemyBoardable(state) && state.ship.jumpCharge >= 40)
    if (hasCrisis) {
      triggerBridgeDebate(state)
    }
  }
}

/** Advance exact starship physics by one simulation tick (1/4 sec at 1x). */
export function stepShip(state) {
  if (state.status !== 'active') return state
  // Record pre-step ODE snapshot before physics advances (so incidents correlate exact pre-damage state)
  captureBlackBoxSnapshot(state)
  state.tick++

  state.fx = state.fx.filter((f) => --f.ttl > 0)
  if (state.telemetryTrack) {
    state.telemetryTrack.combatShieldDrainRate =
      state.telemetryTrack.combatShieldDrainRate > 0.05 ? +(state.telemetryTrack.combatShieldDrainRate * 0.55).toFixed(2) : 0
    state.telemetryTrack.combatHullDrainRate =
      state.telemetryTrack.combatHullDrainRate > 0.05 ? +(state.telemetryTrack.combatHullDrainRate * 0.55).toFixed(2) : 0
  }
  // Prune stale CAN-bus topic entries older than 16 ticks
  if (state.canBus?.topics) {
    for (const [topic, msg] of Object.entries(state.canBus.topics)) {
      if (state.tick - msg.tick > 16) delete state.canBus.topics[topic]
    }
  }

  // Cooldowns (ship, circuits & E-War)
  if (state.circuits) {
    if (state.circuits.resetCooldown > 0) state.circuits.resetCooldown--
    const activeBypasses = []
    for (const b of state.circuits.bypasses || []) {
      b.ttl--
      if (b.ttl > 0 && !state.circuits.breakers[b.from]?.tripped && state.circuits.breakers[b.to]?.tripped) {
        activeBypasses.push(b)
      } else if (b.ttl <= 0 && state.circuits.breakers[b.to]?.tripped) {
        addEvent(state, 'alert', `Emergency bypass ${b.from.toUpperCase()}→${b.to.toUpperCase()} expired — ${b.to.toUpperCase()} offline again!`)
      }
    }
    state.circuits.bypasses = activeBypasses
  }
  if (state.ewar) {
    if (state.ewar.counterJamCooldown > 0) state.ewar.counterJamCooldown--
    if (state.ewar.jamTicks > 0) {
      state.ewar.jamTicks--
      // Periodic spoofed CAN noise while jammed
      if (state.ewar.jamTicks > 0 && state.tick % 4 === 0) {
        publishCanBus(state, 'ewar_spoof', 'ewar.noise', {
          spoofed: true,
          source: state.ewar.jamSource || 'Hostile E-War',
          hex: `0xE${(state.tick * 17) % 899 + 100}`,
          msg: 'SPOOFED BUS INTERFERENCE',
        }, { spoofed: true })
        state.ewar.spoofCount++
      }
      if (state.ewar.jamTicks === 0) {
        state.ewar.jammed = false
        state.ewar.jamSource = null
        state.ewar.jamIntensity = 0
        for (const id of ROOM_IDS) state.rooms[id].doorLocked = false
        state.ewar.lockedRooms = []
        addEvent(state, 'system', 'Enemy E-War jamming signal faded — CAN-Bus and blast doors nominal.')
      }
    }
  }

  if (state.ship.overchargeTicks > 0) {
    state.ship.overchargeTicks--
    if (nextRand(state) < 0.08) {
      state.rooms.Reactor.fire = clamp(state.rooms.Reactor.fire + 18, 0, 100)
      addEvent(state, 'alert', 'Reactor Overcharge sparked a fire in Reactor!')
    }
  }
  if (state.ship.overchargeCooldown > 0) state.ship.overchargeCooldown--
  if (state.ship.coolCooldown > 0) state.ship.coolCooldown--
  if (state.ship.salvageCooldown > 0) state.ship.salvageCooldown--
  if (state.ship.decoyCooldown > 0) state.ship.decoyCooldown--
  if (state.ship.hackCooldown > 0) state.ship.hackCooldown--
  if (state.ship.awayTeamCooldown > 0) state.ship.awayTeamCooldown--

  if (state.ship.decoyTicks > 0) {
    state.ship.decoyTicks--
    if (state.ship.decoyTicks === 0) state.ship.decoyActive = false
  }
  if (state.ship.evadeTicks > 0) {
    state.ship.evadeTicks--
    if (state.ship.evadeTicks === 0) state.ship.evading = false
  }

  recomputePower(state)
  const alloc = state.power.allocation
  const activeBypassCount = state.circuits?.bypasses?.length || 0

  // 0. Coupled Reactor Thermal ODE (load + overcharge + core fire + damage + bypass heat - radiator cooling)
  const usedPower = POWER_SYSTEMS.reduce((sum, sys) => sum + (alloc[sys] || 0), 0)
  const curTemp = Number.isFinite(state.ship.reactorTemp) ? state.ship.reactorTemp : 42
  const dTemp = computeReactorTempRate({
    usedPower,
    reactorCapacity: state.power.reactorCapacity,
    overchargeTicks: state.ship.overchargeTicks,
    reactorFire: state.rooms.Reactor.fire,
    reactorIntegrity: state.rooms.Reactor.integrity,
    reactorTemp: curTemp,
    activeBypasses: activeBypassCount,
  })
  state.ship.reactorTemp = clamp(+(curTemp + dTemp).toFixed(2), 20, 120)

  // Cascading thermal overload circuit breaker trips when reactorTemp > 88°C!
  const thermalPeak = Math.max(curTemp, state.ship.reactorTemp)
  if (thermalPeak > CIRCUIT_THERMAL_THRESHOLD) {
    const lastTrip = state.telemetryTrack?.lastBreakerTripTick ?? -99
    if (state.tick - lastTrip >= 2 && (thermalPeak >= 90 || nextRand(state) < 0.55)) {
      const intact = POWER_SYSTEMS.filter((sys) => !state.circuits?.breakers?.[sys]?.tripped)
      intact.sort((a, b) => (alloc[b] || 0) - (alloc[a] || 0))
      if (intact.length) {
        tripCircuitBreaker(state, intact[0], 'thermal_overload')
      }
    }
  }
  if (state.ship.reactorTemp >= 95 && nextRand(state) < 0.14) {
    state.rooms.Reactor.fire = clamp(state.rooms.Reactor.fire + 14, 0, 100)
    addEvent(state, 'alert', `Reactor thermal runaway (${Math.round(state.ship.reactorTemp)}°C) sparked fire in Reactor!`)
  }

  const effShields = effectiveSystemPower(state, 'shields')
  const effWeapons = effectiveSystemPower(state, 'weapons')
  const effEngines = effectiveSystemPower(state, 'engines')
  const effLifeSupport = effectiveSystemPower(state, 'lifeSupport')

  // 1. Shield recharge
  const shieldInt = Math.max(0.2, state.rooms.Shields.integrity / 100)
  if (effShields > 0 && state.ship.shields < state.ship.maxShields) {
    const recharge = (1.1 + effShields * 0.85) * shieldInt
    state.ship.shields = Math.min(state.ship.maxShields, +(state.ship.shields + recharge).toFixed(2))
  }

  // 2. Player weapons charging
  const weapInt = Math.max(0.2, state.rooms.Weapons.integrity / 100)
  if (effWeapons >= 1) {
    state.ship.laserCharge = clamp(state.ship.laserCharge + (4.2 + effWeapons * 2.3) * weapInt, 0, 100)
  } else {
    state.ship.laserCharge = Math.max(0, state.ship.laserCharge - 2)
  }
  if (effWeapons >= 2 && state.ship.missiles > 0) {
    state.ship.missileCharge = clamp(state.ship.missileCharge + (2.5 + effWeapons * 1.4) * weapInt, 0, 100)
  } else {
    state.ship.missileCharge = Math.max(0, state.ship.missileCharge - 1.5)
  }

  // 3. Jump drive passive charging
  const engInt = Math.max(0.25, state.rooms.Engines.integrity / 100)
  if (effEngines > 0) {
    const rate = state.sectorIndex === state.sectorCount - 1 ? 0.65 + effEngines * 0.45 : 0.8 + effEngines * 0.55
    state.ship.jumpCharge = clamp(+(state.ship.jumpCharge + rate * engInt).toFixed(2), 0, 100)
  }

  // 4. Sector environmental hazards
  stepHazard(state)

  // 5. Room thermodynamics
  const medInt = Math.max(0.25, state.rooms.Medbay.integrity / 100)
  const o2Regen = effLifeSupport * 2.4 * medInt
  const fireSpreadQueue = []

  for (const id of ROOM_IDS) {
    const r = state.rooms[id]
    if (r.vented) {
      const ventRate = id === 'CargoAirlock' ? 24 : 18
      r.o2 = clamp(r.o2 - ventRate, 0, 100)
    } else if (r.breach > 0) {
      r.o2 = clamp(r.o2 - r.breach * 0.14 + o2Regen * 0.45, 0, 100)
    } else {
      r.o2 = clamp(r.o2 + o2Regen - (r.fire > 0 ? r.fire * 0.07 : 0), 0, 100)
    }

    if (r.fire > 0) {
      if (r.o2 < 18) {
        r.fire = Math.max(0, r.fire - 9.5)
        if (r.fire === 0) {
          state.stats.firesExtinguished++
          addEvent(state, 'damage', `Vacuum extinguished fire in ${r.label}.`)
        }
      } else {
        r.fire = clamp(r.fire + 1.5, 0, 100)
        r.integrity = Math.max(10, r.integrity - r.fire * 0.028)
        r.scorch = clamp((r.scorch || 0) + 0.5, 0, 100)
        if (r.fire > 60) {
          state.ship.hull = Math.max(0, +(state.ship.hull - 0.18).toFixed(2))
        }
        if (r.fire > 58 && !r.sealed && nextRand(state) < 0.05) {
          const openNeighbors = r.neighbors.filter((nid) => !state.rooms[nid].sealed && state.rooms[nid].fire < 20)
          if (openNeighbors.length) {
            fireSpreadQueue.push(openNeighbors[Math.floor(nextRand(state) * openNeighbors.length)])
          }
        }
      }
    }

    if (r.crewPresent && r.o2 < 15 && state.tick % 8 === 0) {
      addEvent(state, 'alert', `Hypoxia alert in ${r.label} — crew inside low-O2 compartment!`)
    }
  }
  for (const nid of fireSpreadQueue) {
    state.rooms[nid].fire = Math.max(state.rooms[nid].fire, 24)
    if (state.telemetryTrack) state.telemetryTrack.lastFireSpreadTick = state.tick
    addEvent(state, 'alert', `Fire spread into ${state.rooms[nid].label}!`)
  }

  // 6. Autonomous repair drones & Away-Team boarding shuttle
  stepDrones(state)
  stepAwayTeam(state)

  // 7. Enemy vessel AI & attacks
  stepEnemy(state)

  // 8. Red alert status & Crew psychology / Bridge Debates
  const anyFire = ROOM_IDS.some((id) => state.rooms[id].fire > 25)
  const anyBreach = ROOM_IDS.some((id) => state.rooms[id].breach > 20)
  const anyTripped = POWER_SYSTEMS.some((sys) => state.circuits?.breakers?.[sys]?.tripped)
  const hostile = state.enemy?.alive && !state.enemy.ceaseFire
  state.ship.redAlert = Boolean(
    anyFire || anyBreach || anyTripped || state.ewar?.jammed || state.ship.hull < 40 || state.hazardState.warning || (hostile && state.ship.shields < 25),
  )
  stepCrewAndDebates(state)

  if (state.telemetryTrack) {
    state.telemetryTrack.hullHistory.push(Number(state.ship.hull))
    if (state.telemetryTrack.hullHistory.length > 8) state.telemetryTrack.hullHistory.shift()
  }

  if (state.ship.hull <= 0 && state.status === 'active') {
    state.status = 'defeat'
    state.statusReason = `ISV Meridian suffered catastrophic hull failure in ${state.sector.name}.`
    addEvent(state, 'defeat', state.statusReason)
  }

  return state
}

function stepHazard(state) {
  const hz = state.hazardState
  if (!hz.active || hz.kind === 'none') return

  if (hz.kind === 'ion_storm') {
    hz.intensity = 45 + Math.round(25 * Math.sin(state.tick * 0.14))
    hz.warning = hz.intensity > 55
    if (state.ship.shields > 0) {
      state.ship.shields = Math.max(0, +(state.ship.shields - (0.65 + hz.intensity * 0.012)).toFixed(2))
    }
    if (state.tick % 24 === 0) {
      emitFx(state, 'ion_storm_arc', { ttl: 10 })
    }
  } else if (hz.kind === 'asteroids') {
    hz.countdown--
    hz.warning = hz.countdown <= 5
    hz.intensity = hz.warning ? 75 : 30
    if (hz.countdown <= 0) {
      hz.countdown = 16 + Math.floor(nextRand(state) * 10)
      applyIncomingHit(state, { kind: 'meteoroid', damage: 11, fireChance: 0.25, breachChance: 0.45, source: 'Asteroid' })
    }
  } else if (hz.kind === 'solar_flare') {
    hz.countdown--
    hz.warning = hz.countdown <= 8 || hz.surgeTicks > 0
    hz.intensity = hz.surgeTicks > 0 ? 100 : hz.warning ? 70 : 25
    if (hz.countdown <= 0) {
      hz.surgeTicks = 4
      hz.countdown = 30
      addEvent(state, 'alert', 'SOLAR FLARE SURGE impacting hull! Brace shields!')
    }
    if (hz.surgeTicks > 0) {
      hz.surgeTicks--
      applyIncomingHit(state, { kind: 'solar_flare', damage: 14, fireChance: 0.65, breachChance: 0.05, source: 'Solar Flare' })
    }
  } else if (hz.kind === 'hypergate_surge') {
    hz.intensity = Math.round(state.ship.jumpCharge)
    hz.warning = state.ship.jumpCharge >= 80
  }
}

function stepDrones(state) {
  const effDrones = effectiveSystemPower(state, 'drones')
  const dronesOffline = Boolean(state.circuits?.breakers?.drones?.tripped && effDrones <= 0)
  const activeCount = dronesOffline ? 0 : Math.min(state.drones.length, Math.max(1, effDrones))
  const powerScale = 0.75 + effDrones * 0.45

  for (let i = 0; i < state.drones.length; i++) {
    const d = state.drones[i]
    d.spark = Math.max(0, d.spark - 1)
    if (i >= activeCount) {
      d.mode = 'unpowered'
      continue
    }
    if (!d.targetRoom || !state.rooms[d.targetRoom]) {
      d.mode = 'idle'
      continue
    }
    const target = state.rooms[d.targetRoom]
    const dx = target.x - d.x
    const dy = target.y - d.y
    const dist = Math.hypot(dx, dy)
    if (dist > 14) {
      const step = 28
      d.x = +(d.x + (dx / dist) * Math.min(step, dist)).toFixed(1)
      d.y = +(d.y + (dy / dist) * Math.min(step, dist)).toFixed(1)
      d.mode = 'moving'
      continue
    }
    d.x = target.x
    d.y = target.y
    d.room = target.id

    if (target.fire > 0) {
      d.mode = 'extinguish'
      d.spark = 3
      target.fire = Math.max(0, +(target.fire - 11 * powerScale).toFixed(1))
      if (target.fire === 0) {
        state.stats.firesExtinguished++
        addEvent(state, 'damage', `Drone ${d.id} extinguished fire in ${target.label}.`)
      }
    } else if (target.breach > 0) {
      d.mode = 'repair'
      d.spark = 3
      target.breach = Math.max(0, +(target.breach - 10 * powerScale).toFixed(1))
      if (target.breach === 0) {
        state.stats.breachesSealed++
        addEvent(state, 'damage', `Drone ${d.id} sealed hull breach in ${target.label}.`)
      }
    } else if (target.integrity < target.maxIntegrity) {
      d.mode = 'repair'
      d.spark = 2
      target.integrity = Math.min(target.maxIntegrity, +(target.integrity + 6.5 * powerScale).toFixed(1))
      target.scorch = Math.max(0, (target.scorch || 0) - 6)
    } else {
      d.mode = 'idle'
      d.targetRoom = null
    }
  }
}

function stepEnemy(state) {
  const enemy = state.enemy
  if (!enemy || !enemy.alive) return

  if (enemy.hackTicks > 0) {
    enemy.hackTicks--
    if (enemy.hackTicks === 0) {
      addEvent(state, 'combat', `${enemy.vessel} purged E-War intrusion on ${enemy.hackedSystem}.`)
      enemy.hackedSystem = null
    }
  }

  // Enemy shield regeneration (halted while shields are hacked!)
  const shieldInt = (enemy.systemIntegrity.shields ?? 100) / 100
  if (enemy.hackedSystem !== 'shields' && enemy.shields < enemy.maxShields) {
    enemy.shields = Math.min(enemy.maxShields, +(enemy.shields + 0.75 * shieldInt).toFixed(2))
  }

  if (enemy.ceaseFire || enemy.disposition !== 'hostile') return
  if (enemy.hackedSystem === 'weapons') return // Weapons frozen by E-War hack!

  // Advanced pirate/dreadnought/carrier vessels can inject adversarial E-War CAN-bus spoofing & blast-door locks!
  if (enemy.ewarCapable && !state.ewar?.jammed) {
    enemy.ewarCooldown = (enemy.ewarCooldown ?? 14) - 1
    if (enemy.ewarCooldown <= 0) {
      enemy.ewarCooldown = enemy.shipClass === 'dreadnought' ? 18 : 24
      applyEnemyEwarJam(state, {
        source: enemy.vessel,
        duration: enemy.shipClass === 'dreadnought' ? 16 : 12,
        intensity: enemy.shipClass === 'dreadnought' ? 95 : 80,
      })
    }
  }

  const weapInt = Math.max(0.25, (enemy.systemIntegrity.weapons ?? 100) / 100)
  for (const w of enemy.weapons) {
    w.charge = clamp(w.charge + w.chargeRate * weapInt, 0, 100)
    if (w.charge >= 100) {
      w.charge = 0
      applyIncomingHit(state, {
        kind: w.kind,
        damage: w.damage,
        fireChance: w.fireChance,
        breachChance: w.kind === 'missile' ? 0.35 : 0.12,
        source: enemy.vessel,
      })
    }
  }
}

const OFFICER_STATIONS = { kael: 'Reactor', voss: 'Weapons', nora: 'Medbay', lyra: 'Bridge' }

function computeReactorTempRate({ usedPower, reactorCapacity, overchargeTicks, reactorFire, reactorIntegrity, reactorTemp, activeBypasses = 0 }) {
  const loadHeat = (usedPower / Math.max(1, reactorCapacity || 10)) * 2.4
  const overchargeHeat = overchargeTicks > 0 ? 4.8 : 0
  const fireHeat = (reactorFire || 0) * 0.14
  const damageHeat = (100 - (reactorIntegrity ?? 100)) * 0.04
  const bypassHeat = (activeBypasses || 0) * 0.6
  const cooling = Math.max(0, ((reactorTemp ?? 42) - 30) * 0.14)
  return +(loadHeat + overchargeHeat + fireHeat + damageHeat + bypassHeat - cooling).toFixed(2)
}

/** Publish a typed message onto the inter-officer shipboard CAN/telemetry bus. */
export function publishCanBus(state, from, topic, payload = {}, opts = {}) {
  const cleanTopic = String(topic || '').trim().slice(0, 48)
  if (!cleanTopic) return null
  if (!state.canBus) state.canBus = { topics: {}, history: [], nextMsgId: 1 }
  let safePayload = payload
  try {
    safePayload = JSON.parse(JSON.stringify(payload ?? null))
  } catch {
    safePayload = String(payload)
  }
  const msg = {
    id: state.canBus.nextMsgId++,
    topic: cleanTopic,
    payload: safePayload,
    from: String(from || 'bridge'),
    tick: state.tick,
    spoofed: Boolean(opts.spoofed),
  }
  state.canBus.topics[cleanTopic] = msg
  state.canBus.history.unshift(msg)
  if (state.canBus.history.length > 40) state.canBus.history.length = 40
  if (state.stats) state.stats.canBusMessages = (state.stats.canBusMessages || 0) + 1
  emitFx(state, 'can_bus_pulse', {
    from: msg.from,
    room: OFFICER_STATIONS[msg.from] || 'Bridge',
    topic: cleanTopic,
    spoofed: msg.spoofed,
    ttl: 8,
  })
  return { ...msg, age: 0 }
}

/** Read the latest non-stale message on a shipboard CAN-bus topic. */
export function readCanBus(state, topic) {
  const cleanTopic = String(topic || '').trim()
  const entry = state.canBus?.topics?.[cleanTopic]
  if (!entry) return null
  const age = state.tick - entry.tick
  if (age > 16) return null
  return { ...entry, age }
}

/** Snapshot active CAN-bus topics and recent history for REST API / HUD telemetry strip. */
export function snapshotCanBus(state) {
  const topics = {}
  for (const [k, msg] of Object.entries(state.canBus?.topics || {})) {
    const age = state.tick - msg.tick
    if (age <= 16) topics[k] = { ...msg, age }
  }
  const history = (state.canBus?.history || []).slice(0, 28).map((m) => ({
    ...m,
    age: state.tick - m.tick,
  }))
  return { topics, history }
}

/**
 * Exact instantaneous coupled differential-equation telemetry derivatives for predictive PID
 * and circuit-breaker control loops inside officer QuickJS doctrines.
 */
export function computeShipDerivatives(state) {
  const alloc = state.power.allocation
  const effShields = effectiveSystemPower(state, 'shields')
  const effEngines = effectiveSystemPower(state, 'engines')
  const effLifeSupport = effectiveSystemPower(state, 'lifeSupport')
  const effDrones = effectiveSystemPower(state, 'drones')
  const shieldInt = Math.max(0.2, state.rooms.Shields.integrity / 100)
  const shieldRegen =
    effShields > 0 && state.ship.shields < state.ship.maxShields
      ? (1.1 + effShields * 0.85) * shieldInt
      : 0
  const ionDrain =
    state.hazardState?.active && state.hazardState.kind === 'ion_storm' && state.ship.shields > 0
      ? 0.65 + state.hazardState.intensity * 0.012
      : 0
  const combatShieldDrain = state.telemetryTrack?.combatShieldDrainRate || 0
  const dShieldsPerTick = +(shieldRegen - ionDrain - combatShieldDrain).toFixed(2)

  let fireHullDrain = 0
  for (const id of ROOM_IDS) {
    if (state.rooms[id].fire > 60 && state.rooms[id].o2 >= 18) fireHullDrain += 0.18
  }
  const combatHullDrain = state.telemetryTrack?.combatHullDrainRate || 0
  const dHullPerTick = +(-(fireHullDrain + combatHullDrain)).toFixed(2)

  const usedPower = POWER_SYSTEMS.reduce((sum, sys) => sum + (alloc[sys] || 0), 0)
  const dReactorTemp = computeReactorTempRate({
    usedPower,
    reactorCapacity: state.power.reactorCapacity,
    overchargeTicks: state.ship.overchargeTicks,
    reactorFire: state.rooms.Reactor.fire,
    reactorIntegrity: state.rooms.Reactor.integrity,
    reactorTemp: state.ship.reactorTemp ?? 42,
    activeBypasses: state.circuits?.bypasses?.length || 0,
  })

  const medInt = Math.max(0.25, state.rooms.Medbay.integrity / 100)
  const o2Regen = effLifeSupport * 2.4 * medInt
  const dronesOffline = Boolean(state.circuits?.breakers?.drones?.tripped && effDrones <= 0)
  const activeDroneCount = dronesOffline ? 0 : Math.min(state.drones.length, Math.max(1, effDrones))
  const dronePowerScale = 0.75 + effDrones * 0.45

  const roomO2Rates = {}
  const roomFireGrowth = {}
  for (const id of ROOM_IDS) {
    const r = state.rooms[id]
    let o2Rate = 0
    if (r.vented) {
      o2Rate = r.o2 > 0 ? -(id === 'CargoAirlock' ? 24 : 18) : 0
    } else if (r.breach > 0) {
      o2Rate = -r.breach * 0.14 + o2Regen * 0.45
    } else {
      o2Rate = o2Regen - (r.fire > 0 ? r.fire * 0.07 : 0)
    }
    if ((r.o2 >= 100 && o2Rate > 0) || (r.o2 <= 0 && o2Rate < 0)) o2Rate = 0
    roomO2Rates[id] = +o2Rate.toFixed(2)

    let fRate = 0
    if (r.fire > 0) {
      fRate = r.o2 < 18 ? -9.5 : 1.5
      let dronesHere = 0
      for (let i = 0; i < activeDroneCount; i++) {
        const d = state.drones[i]
        if (d.targetRoom === id && d.room === id) dronesHere++
      }
      if (dronesHere > 0) fRate -= dronesHere * 11 * dronePowerScale
    }
    roomFireGrowth[id] = +fRate.toFixed(2)
  }

  let enemyTimeToFire = null
  let enemyMissileTimeToFire = null
  const enemy = state.enemy
  if (enemy?.alive && !enemy.ceaseFire && enemy.disposition === 'hostile' && enemy.hackedSystem !== 'weapons') {
    const weapInt = Math.max(0.25, (enemy.systemIntegrity?.weapons ?? 100) / 100)
    for (const w of enemy.weapons || []) {
      const rate = w.chargeRate * weapInt
      if (rate <= 0) continue
      const eta = Math.max(0, Math.ceil((100 - w.charge) / rate))
      if (enemyTimeToFire === null || eta < enemyTimeToFire) enemyTimeToFire = eta
      if (w.kind === 'missile' && (enemyMissileTimeToFire === null || eta < enemyMissileTimeToFire)) {
        enemyMissileTimeToFire = eta
      }
    }
  }

  const engInt = Math.max(0.25, state.rooms.Engines.integrity / 100)
  const dJumpChargePerTick =
    effEngines > 0
      ? +(((state.sectorIndex === state.sectorCount - 1 ? 0.65 + effEngines * 0.45 : 0.8 + effEngines * 0.55) * engInt).toFixed(2))
      : 0

  return {
    dShieldsPerTick,
    dHullPerTick,
    dReactorTemp,
    roomO2Rates,
    roomFireGrowth,
    enemyTimeToFire,
    enemyMissileTimeToFire,
    dJumpChargePerTick,
  }
}

/**
 * Pure deterministic lookahead helper projecting shield regen, weapon charge rate,
 * evasion probability, jump charge rate, O2 regen, drone repair, and thermal rate
 * under any candidate power allocation `{ shields, weapons, engines, lifeSupport, drones }`.
 */
export function projectPowerAllocation(state, plan = {}) {
  const caps = state.power.caps
  const available = state.power.available
  const next = { ...state.power.allocation }
  for (const sys of POWER_SYSTEMS) {
    if (plan && plan[sys] !== undefined && Number.isFinite(Number(plan[sys]))) {
      next[sys] = clamp(Math.round(Number(plan[sys])), 0, caps[sys])
    }
  }
  const requestedSum = POWER_SYSTEMS.reduce((acc, s) => acc + next[s], 0)
  const withinBudget = requestedSum <= available
  let sum = requestedSum
  if (sum > available) {
    const order = POWER_SYSTEMS.slice().sort((a, b) => (plan?.[a] !== undefined ? 1 : 0) - (plan?.[b] !== undefined ? 1 : 0))
    let guard = 0
    while (sum > available && guard++ < 40) {
      for (const k of order) {
        if (sum <= available) break
        if (next[k] > 0) {
          next[k]--
          sum--
        }
      }
    }
  }

  const shieldInt = Math.max(0.25, state.rooms.Shields.integrity / 100)
  const shieldRegenInt = Math.max(0.2, state.rooms.Shields.integrity / 100)
  const weapInt = Math.max(0.2, state.rooms.Weapons.integrity / 100)
  const engInt = Math.max(0.25, state.rooms.Engines.integrity / 100)
  const medInt = Math.max(0.25, state.rooms.Medbay.integrity / 100)
  const bridgeBonus = state.rooms.Bridge.integrity > 40 ? 0.05 : 0
  const chaffBonus = state.ship.decoyActive ? 0.08 : 0

  const maxShields = Math.round(next.shields * 25 * shieldInt) + (state.ship.bonusMaxShields || 0)
  const shieldRegenPerTick = next.shields > 0 ? +((1.1 + next.shields * 0.85) * shieldRegenInt).toFixed(2) : 0
  const ionDrain =
    state.hazardState?.active && state.hazardState.kind === 'ion_storm'
      ? 0.65 + state.hazardState.intensity * 0.012
      : 0
  const netShieldRatePerTick = +(shieldRegenPerTick - ionDrain).toFixed(2)
  const laserChargePerTick = next.weapons >= 1 ? +((4.2 + next.weapons * 2.3) * weapInt).toFixed(2) : -2
  const missileChargePerTick =
    next.weapons >= 2 && state.ship.missiles > 0 ? +((2.5 + next.weapons * 1.4) * weapInt).toFixed(2) : -1.5
  const evadeChance = +clamp(0.05 * next.engines * engInt + bridgeBonus + chaffBonus + (state.ship.evading ? 0.2 : 0), 0, 0.62).toFixed(3)
  const jumpChargePerTick =
    next.engines > 0
      ? +(((state.sectorIndex === state.sectorCount - 1 ? 0.65 + next.engines * 0.45 : 0.8 + next.engines * 0.55) * engInt).toFixed(2))
      : 0
  const o2RegenPerTick = +(next.lifeSupport * 2.4 * medInt).toFixed(2)
  const droneRepairRate = +(11 * (0.75 + next.drones * 0.45)).toFixed(2)
  const dReactorTemp = computeReactorTempRate({
    usedPower: sum,
    reactorCapacity: state.power.reactorCapacity,
    overchargeTicks: state.ship.overchargeTicks,
    reactorFire: state.rooms.Reactor.fire,
    reactorIntegrity: state.rooms.Reactor.integrity,
    reactorTemp: state.ship.reactorTemp ?? 42,
    activeBypasses: state.circuits?.bypasses?.length || 0,
  })

  return {
    allocation: next,
    totalUsed: sum,
    withinBudget,
    maxShields,
    shieldRegenPerTick,
    netShieldRatePerTick,
    laserChargePerTick,
    missileChargePerTick,
    evadeChance,
    jumpChargePerTick,
    o2RegenPerTick,
    droneRepairRate,
    dReactorTemp,
  }
}

/** Build a clean read-only observation snapshot for officer QuickJS doctrines. */
export function buildOfficerObservation(state, officerId, orders = []) {
  const roomList = ROOM_IDS.map((id) => {
    const r = state.rooms[id]
    return {
      id: r.id,
      integrity: Math.round(r.integrity),
      o2: Math.round(r.o2),
      fire: Math.round(r.fire),
      breach: Math.round(r.breach),
      vented: r.vented,
      sealed: r.sealed,
      doorLocked: Boolean(r.doorLocked),
      crewPresent: r.crewPresent,
    }
  })
  const roomsById = Object.fromEntries(roomList.map((r) => [r.id, r]))
  const enemy = state.enemy
  const enemyImminent = Boolean(
    enemy?.alive && !enemy.ceaseFire && enemy.hackedSystem !== 'weapons' && enemy.weapons.some((w) => w.charge >= 75),
  )
  const missileImminent = Boolean(
    enemy?.alive && !enemy.ceaseFire && enemy.hackedSystem !== 'weapons' && enemy.weapons.some((w) => w.kind === 'missile' && w.charge >= 65),
  )
  const c = state.crew?.[officerId] || { morale: 75, stress: 20, trust: 75, mood: 'focused' }
  const busSnap = snapshotCanBus(state)
  return {
    now: state.tick,
    officerId,
    crew: {
      morale: Math.round(c.morale),
      stress: Math.round(c.stress),
      trust: Math.round(c.trust),
      mood: c.mood,
    },
    sector: {
      index: state.sectorIndex,
      nodeId: state.sector.nodeId,
      name: state.sector.name,
      archetype: state.sector.archetype,
      hazard: state.sector.hazard,
      salvageAvailable: state.sector.salvageAvailable,
    },
    hazard: {
      kind: state.hazardState.kind,
      active: state.hazardState.active,
      intensity: state.hazardState.intensity,
      warning: state.hazardState.warning,
      countdown: state.hazardState.countdown,
    },
    ship: {
      hull: Math.round(state.ship.hull),
      maxHull: state.ship.maxHull,
      shields: Math.round(state.ship.shields),
      maxShields: state.ship.maxShields,
      reactorTemp: Math.round(state.ship.reactorTemp ?? 42),
      scrap: state.ship.scrap,
      fuel: state.ship.fuel,
      missiles: state.ship.missiles,
      decoys: state.ship.decoys,
      decoyActive: state.ship.decoyActive,
      decoyReady: state.ship.decoys > 0 && !state.ship.decoyActive && state.ship.decoyCooldown === 0,
      hackReady: Boolean(enemy?.alive && state.ship.hackCooldown === 0 && (state.power.allocation.weapons >= 1 || state.rooms.Bridge.integrity >= 35)),
      awayTeamActive: state.ship.awayTeam.active,
      awayTeamReady: !state.ship.awayTeam.active && state.ship.awayTeamCooldown === 0 && isEnemyBoardable(state),
      jumpCharge: Math.round(state.ship.jumpCharge),
      evading: state.ship.evading,
      laserReady: state.ship.laserCharge >= 100 && effectiveSystemPower(state, 'weapons') >= 1,
      missileReady: state.ship.missileCharge >= 100 && state.ship.missiles > 0 && effectiveSystemPower(state, 'weapons') >= 2,
      laserCharge: Math.round(state.ship.laserCharge),
      missileCharge: Math.round(state.ship.missileCharge),
      overchargeReady: state.ship.overchargeCooldown === 0 && state.ship.overchargeTicks === 0,
      coolReady: state.ship.coolCooldown === 0,
      redAlert: state.ship.redAlert,
    },
    power: {
      available: state.power.available,
      caps: { ...state.power.caps },
      allocation: { ...state.power.allocation },
    },
    rooms: roomsById,
    roomList,
    enemy: enemy
      ? {
          alive: enemy.alive,
          name: enemy.name,
          vessel: enemy.vessel,
          shipClass: enemy.shipClass,
          disposition: enemy.disposition,
          ceaseFire: enemy.ceaseFire,
          hostile: enemy.alive && !enemy.ceaseFire && enemy.disposition === 'hostile',
          hull: Math.round(enemy.hull),
          maxHull: enemy.maxHull,
          shields: Math.round(enemy.shields),
          maxShields: enemy.maxShields,
          weaponImminent: enemyImminent,
          missileImminent,
          maxWeaponCharge: Math.round(Math.max(0, ...enemy.weapons.map((w) => w.charge))),
          hackedSystem: enemy.hackedSystem || null,
          hackTicks: enemy.hackTicks || 0,
          boardable: isEnemyBoardable(state),
        }
      : null,
    orders: [...orders],
    __derivatives: computeShipDerivatives(state),
    __bus: busSnap.topics,
    __circuits: snapshotCircuits(state),
    __ewar: snapshotEwar(state),
    __blackBox: snapshotBlackBox(state),
    __simMeta: {
      available: state.power.available,
      reactorCapacity: state.power.reactorCapacity,
      caps: { ...state.power.caps },
      allocation: { ...state.power.allocation },
      bonusMaxShields: state.ship.bonusMaxShields || 0,
      reactorTemp: state.ship.reactorTemp ?? 42,
      activeBypasses: state.circuits?.bypasses?.length || 0,
      overchargeTicks: state.ship.overchargeTicks,
      evading: state.ship.evading,
      decoyActive: state.ship.decoyActive,
      missiles: state.ship.missiles,
      sectorIndex: state.sectorIndex,
      sectorCount: state.sectorCount,
      hazardActive: state.hazardState.active,
      hazardKind: state.hazardState.kind,
      hazardIntensity: state.hazardState.intensity,
      reactorFire: state.rooms.Reactor.fire,
      roomsIntegrity: {
        Shields: state.rooms.Shields.integrity,
        Weapons: state.rooms.Weapons.integrity,
        Engines: state.rooms.Engines.integrity,
        Medbay: state.rooms.Medbay.integrity,
        Bridge: state.rooms.Bridge.integrity,
        Reactor: state.rooms.Reactor.integrity,
      },
    },
    state: {},
  }
}

export function shipSummaryForMind(state) {
  return {
    sector: `${state.sectorIndex + 1}/${state.sectorCount} ${state.sector.name}`,
    hull: Math.round(state.ship.hull),
    shields: Math.round(state.ship.shields),
    maxShields: state.ship.maxShields,
    fuel: state.ship.fuel,
    scrap: state.ship.scrap,
    missiles: state.ship.missiles,
    decoys: state.ship.decoys,
    weaponsLocked: Boolean(state.ship.laserCharge >= 80 && !state.ship.weaponsHoldFire),
    hazard: state.sector.hazardLabel,
  }
}
