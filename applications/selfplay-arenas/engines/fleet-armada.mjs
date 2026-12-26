// Engine Family #3: fleet-armada
// Orbital Fleet Logistics, Radar Stealth, Jamming, Escort Convoys & Coalition Warfare.
// Implements the Unified Self-Play Arena Contract (natlang.selfplay-arena/v1).
import { hashString, makeRng } from '../core/contract.mjs'

export const FAMILY_ID = 'fleet-armada'

export const FAMILY_META = {
  id: FAMILY_ID,
  title: 'Fleet Armada: Orbital Logistics, Stealth & Electronic Warfare',
  genre: 'orbital-fleet-ew-logistics',
  description:
    'Command multi-ship orbital squadrons across 14-22 star sectors with strict radar fog-of-war, active radar ping vs silent running stealth, directional electronic jamming cones, torpedo salvos & point-defense interception, fuel-tanker supply chains, convoy escort/interdiction, and coalition diplomacy.',
  mechanics: [
    'orbital_sector_graph',
    'strict_radar_fog_of_war',
    'active_radar_ping_vs_silent_stealth',
    'directional_jamming_cones',
    'torpedo_salvos_and_point_defense',
    'exact_fuel_conservation_and_tankers',
    'convoy_escort_and_interdiction',
    'shipyard_construction_and_repair',
    'coalition_diplomacy_and_intel_sharing',
    'emergent_orbital_crises',
    'diplomatic_trust_and_grudges',
    'secret_objectives',
    'fleet_doctrine_upgrades',
  ],
  roles: ['tactical_ops', 'ew_officer', 'logistics'],
}

export const FLEET_UPGRADES = Object.freeze({
  advanced_sensors: {
    id: 'advanced_sensors',
    name: 'Quantum Sensor Arrays',
    description: '+1 passive sensor power/level, +20% EW VP/level, and +1 ping reveal duration at Lv2.',
    maxLevel: 2,
    costs: [
      { alloys: 35, intel: 8 },
      { alloys: 55, intel: 12 },
    ],
  },
  overcharged_torpedoes: {
    id: 'overcharged_torpedoes',
    name: 'Overcharged Torpedo Warheads',
    description: '+15% torpedo salvo power and +10% direct firepower per level.',
    maxLevel: 2,
    costs: [
      { alloys: 35, intel: 8 },
      { alloys: 55, intel: 12 },
    ],
  },
  efficient_drives: {
    id: 'efficient_drives',
    name: 'Cryo-Efficient Jump Drives',
    description: '-1 jump fuel cost on jumps >= 3 fuel (Lv2 waives gravity/nebula fuel surcharges) and +20% convoy VP/level.',
    maxLevel: 2,
    costs: [
      { alloys: 35, intel: 8 },
      { alloys: 55, intel: 12 },
    ],
  },
  reinforced_hulls: {
    id: 'reinforced_hulls',
    name: 'Ablative Hull Plating & PD',
    description: 'Immediately adds +15 max HP & current HP to all alive ships per level and +15% Point-Defense/level.',
    maxLevel: 2,
    costs: [
      { alloys: 35, intel: 8 },
      { alloys: 55, intel: 12 },
    ],
  },
})

const FLEET_CRISIS_CATALOG = [
  {
    id: 'solar_emp_blackout',
    title: 'Solar EMP Blackout',
    description:
      'A coronal mass ejection blinds ALL passive sensors across every sector! Only active ping_radar sweeps unmask enemies (+50% EW VP during blackout).',
    duration: 5,
  },
  {
    id: 'derelict_dreadnought_salvage',
    title: 'Rogue Derelict Dreadnought Salvage Race',
    description:
      'A drifting ancient Dreadnought enters a central sector: hold an uncontested warship there for 2 ticks to salvage +90 alloys, +35 deuterium fuel, +30 VP, and +40 hull repair!',
    duration: 6,
  },
  {
    id: 'antimatter_fuel_surge',
    title: 'Antimatter Fuel Surge',
    description:
      'Exotic antimatter harmonics double deuterium depot refinement, cut all jump fuel costs by -1 (min 1), and supercharge fleet firepower & torpedo salvos by +15%!',
    duration: 6,
  },
]

export const SHIP_CLASSES = Object.freeze({
  frigate: {
    id: 'frigate',
    label: 'Frigate',
    maxHp: 90,
    maxFuel: 32,
    jumpFuel: 3,
    firepower: 16,
    torpedoSalvo: 10,
    pointDefense: 15,
    sensorRange: 2,
    stealthRating: 1,
    cargoFuel: 0,
    costAlloys: 45,
    costFuel: 10,
    vpValue: 16,
    salvageAlloys: 18,
  },
  cruiser: {
    id: 'cruiser',
    label: 'Cruiser',
    maxHp: 160,
    maxFuel: 40,
    jumpFuel: 5,
    firepower: 30,
    torpedoSalvo: 22,
    pointDefense: 12,
    sensorRange: 2,
    stealthRating: 0,
    cargoFuel: 0,
    costAlloys: 85,
    costFuel: 16,
    vpValue: 28,
    salvageAlloys: 30,
  },
  carrier: {
    id: 'carrier',
    label: 'Carrier',
    maxHp: 195,
    maxFuel: 44,
    jumpFuel: 6,
    firepower: 24,
    torpedoSalvo: 28,
    pointDefense: 20,
    sensorRange: 3,
    stealthRating: -1,
    cargoFuel: 12,
    costAlloys: 120,
    costFuel: 20,
    vpValue: 42,
    salvageAlloys: 40,
  },
  stealth_corvette: {
    id: 'stealth_corvette',
    label: 'Stealth Corvette',
    maxHp: 68,
    maxFuel: 36,
    jumpFuel: 2,
    firepower: 14,
    torpedoSalvo: 20,
    pointDefense: 6,
    sensorRange: 2,
    stealthRating: 4,
    cargoFuel: 0,
    costAlloys: 50,
    costFuel: 8,
    vpValue: 15,
    salvageAlloys: 16,
  },
  tanker: {
    id: 'tanker',
    label: 'Fuel Tanker',
    maxHp: 84,
    maxFuel: 60,
    jumpFuel: 2,
    firepower: 4,
    torpedoSalvo: 0,
    pointDefense: 4,
    sensorRange: 1,
    stealthRating: 0,
    cargoFuel: 50,
    costAlloys: 40,
    costFuel: 8,
    vpValue: 18,
    salvageAlloys: 20,
  },
})

export const SECTOR_TYPES = Object.freeze({
  jump_gate: {
    label: 'Jump Gate',
    fuelJumpMod: -1,
    stealthBonus: 0,
    sensorMod: 0,
    pdBonus: 0,
    hullDefense: 0,
    controlVp: 2.0,
    fuelIncome: 2,
    alloyIncome: 4,
    maxFuelReserve: 20,
  },
  nebula: {
    label: 'Ionized Nebula',
    fuelJumpMod: 1,
    stealthBonus: 3,
    sensorMod: -1,
    pdBonus: 0,
    hullDefense: 0.05,
    controlVp: 1.0,
    fuelIncome: 0,
    alloyIncome: 2,
    maxFuelReserve: 0,
  },
  fuel_depot: {
    label: 'Deuterium Fuel Depot',
    fuelJumpMod: 0,
    stealthBonus: 0,
    sensorMod: 0,
    pdBonus: 0,
    hullDefense: 0,
    controlVp: 1.8,
    fuelIncome: 12,
    alloyIncome: 4,
    maxFuelReserve: 90,
  },
  sensor_relay: {
    label: 'Deep-Space Sensor Relay',
    fuelJumpMod: 0,
    stealthBonus: 0,
    sensorMod: 1,
    pdBonus: 0,
    hullDefense: 0,
    controlVp: 1.6,
    fuelIncome: 0,
    alloyIncome: 3,
    maxFuelReserve: 10,
  },
  shipyard: {
    label: 'Orbital Shipyard',
    fuelJumpMod: 0,
    stealthBonus: 0,
    sensorMod: 0,
    pdBonus: 0.1,
    hullDefense: 0.1,
    controlVp: 2.4,
    fuelIncome: 4,
    alloyIncome: 14,
    maxFuelReserve: 50,
  },
  gravity_well: {
    label: 'Gravity Well',
    fuelJumpMod: 2,
    stealthBonus: 0,
    sensorMod: 0,
    pdBonus: 0.15,
    hullDefense: 0.15,
    controlVp: 2.2,
    fuelIncome: 0,
    alloyIncome: 6,
    maxFuelReserve: 0,
  },
})

// ---------------------------------------------------------------------------
// World Construction Helpers (14-22 orbital sectors per world)
// ---------------------------------------------------------------------------

function makeGraph(nodes, edges) {
  const map = new Map()
  const outNodes = nodes.map((n) => {
    const rec = {
      id: n.id,
      name: n.name,
      type: n.type,
      x: n.x,
      y: n.y,
      neighbors: [],
      initialOwner: n.owner || null,
      strategicValue: n.strategicValue ?? SECTOR_TYPES[n.type]?.controlVp ?? 1.5,
      isConvoyOrigin: Boolean(n.isConvoyOrigin || n.type === 'fuel_depot'),
      isConvoyDest: Boolean(n.isConvoyDest || n.type === 'shipyard'),
    }
    map.set(rec.id, rec)
    return rec
  })
  for (const [a, b] of edges) {
    const na = map.get(a)
    const nb = map.get(b)
    if (!na || !nb) throw new Error(`Invalid sector edge ${a} <-> ${b}`)
    if (!na.neighbors.includes(b)) na.neighbors.push(b)
    if (!nb.neighbors.includes(a)) nb.neighbors.push(a)
  }
  return outNodes
}

function makeShipSpec(shipClass, sectorId, opts = {}) {
  return {
    shipClass,
    sectorId,
    fuelRatio: opts.fuelRatio ?? 0.85,
    cargoRatio: opts.cargoRatio ?? (shipClass === 'tanker' ? 0.8 : shipClass === 'carrier' ? 0.5 : 0),
    silent: Boolean(opts.silent),
  }
}

// ---------------------------------------------------------------------------
// 12 Richly Authored Orbital Worlds (10 train, 1 sanity, 1 holdout)
// ---------------------------------------------------------------------------

function buildWorlds() {
  return [
    // 1. SANITY — 14 sectors, 2 factions
    {
      id: 'flt-01-helios-choke',
      split: 'sanity',
      title: 'Helios Gate Chokepoint',
      story:
        'Two rival orbital armadas contest the Helios Jump Gate. Flanking ionized nebulae conceal stealth corvettes while outer fuel depots feed each navy through twin sensor relays.',
      objective:
        'Control the Helios Jump Gate, maintain tanker fuel supply, unmask stealth raiders with active radar, and shatter the rival fleet.',
      maxTicks: 28,
      scoringWeights: { combat: 1.0, control: 1.0, logistics: 1.0, ew: 1.0 },
      factions: [
        {
          id: 'solaris',
          name: 'Solaris Armada',
          style: 'balanced',
          personality: 'Disciplined orbital navy balancing cruiser broadsides, sensor relays, and tanker logistics.',
          startingResources: { fuel: 65, alloys: 75, intel: 10 },
          fleet: [
            makeShipSpec('cruiser', 's01'),
            makeShipSpec('frigate', 's02'),
            makeShipSpec('frigate', 's03'),
            makeShipSpec('stealth_corvette', 's04', { silent: true }),
            makeShipSpec('tanker', 's02', { cargoRatio: 0.9 }),
          ],
        },
        {
          id: 'vesper',
          name: 'Vesper Syndicate',
          style: 'ew_ambush',
          personality: 'Cunning electronic-warfare fleet exploiting nebula cover and directional jamming cones.',
          startingResources: { fuel: 65, alloys: 75, intel: 10 },
          fleet: [
            makeShipSpec('cruiser', 's14'),
            makeShipSpec('frigate', 's13'),
            makeShipSpec('frigate', 's12'),
            makeShipSpec('stealth_corvette', 's11', { silent: true }),
            makeShipSpec('tanker', 's13', { cargoRatio: 0.9 }),
          ],
        },
      ],
      sectors: makeGraph(
        [
          { id: 's01', name: 'Solaris Drydock', type: 'shipyard', x: 8, y: 50, owner: 'solaris' },
          { id: 's02', name: 'Helios Well-West', type: 'fuel_depot', x: 20, y: 24, owner: 'solaris' },
          { id: 's03', name: 'Relay West-Alpha', type: 'sensor_relay', x: 22, y: 76, owner: 'solaris' },
          { id: 's04', name: 'Drift Nebula North', type: 'nebula', x: 36, y: 18 },
          { id: 's05', name: 'West Approach Gate', type: 'jump_gate', x: 34, y: 50 },
          { id: 's06', name: 'Drift Nebula South', type: 'nebula', x: 38, y: 82 },
          { id: 's07', name: 'Helios Central Gate', type: 'jump_gate', x: 50, y: 40, strategicValue: 3.5 },
          { id: 's08', name: 'Helios Gravity Anchor', type: 'gravity_well', x: 50, y: 65, strategicValue: 2.8 },
          { id: 's09', name: 'Vesper Nebula North', type: 'nebula', x: 64, y: 18 },
          { id: 's10', name: 'East Approach Gate', type: 'jump_gate', x: 66, y: 50 },
          { id: 's11', name: 'Vesper Nebula South', type: 'nebula', x: 62, y: 82 },
          { id: 's12', name: 'Relay East-Beta', type: 'sensor_relay', x: 78, y: 24, owner: 'vesper' },
          { id: 's13', name: 'Helios Well-East', type: 'fuel_depot', x: 80, y: 76, owner: 'vesper' },
          { id: 's14', name: 'Vesper Drydock', type: 'shipyard', x: 92, y: 50, owner: 'vesper' },
        ],
        [
          ['s01', 's02'], ['s01', 's03'], ['s01', 's05'],
          ['s02', 's04'], ['s02', 's05'],
          ['s03', 's05'], ['s03', 's06'],
          ['s04', 's07'], ['s04', 's09'],
          ['s05', 's07'], ['s05', 's08'],
          ['s06', 's08'], ['s06', 's11'],
          ['s07', 's08'], ['s07', 's10'],
          ['s08', 's10'],
          ['s09', 's10'], ['s09', 's12'],
          ['s10', 's12'], ['s10', 's13'], ['s10', 's14'],
          ['s11', 's13'], ['s12', 's14'], ['s13', 's14'],
        ],
      ),
    },

    // 2. TRAIN — 16 sectors, 2 factions (Heavy Nebula Stealth War)
    {
      id: 'flt-02-veil-of-carina',
      split: 'train',
      title: 'Veil of Carina',
      story:
        'Six dense ionized dust clouds cloak the Carina Archipelago. Passive sensors go nearly blind inside the veil; only disciplined active radar sweeps, stealth corvette hunter-killers, and relay control pierce the fog.',
      objective:
        'Hunt enemy ships inside the Carina nebulae using coordinated radar pings and silent ambushes while securing the central relays.',
      maxTicks: 32,
      scoringWeights: { combat: 1.1, control: 0.9, logistics: 0.85, ew: 1.4 },
      factions: [
        {
          id: 'auriga',
          name: 'Auriga Recon Fleet',
          style: 'wolfpack',
          personality: 'Aggressive stealth wolfpack using corvette ambushes and frigate picket screens.',
          startingResources: { fuel: 70, alloys: 70, intel: 14 },
          fleet: [
            makeShipSpec('cruiser', 'c01'),
            makeShipSpec('stealth_corvette', 'c03', { silent: true }),
            makeShipSpec('stealth_corvette', 'c04', { silent: true }),
            makeShipSpec('frigate', 'c02'),
            makeShipSpec('frigate', 'c05'),
            makeShipSpec('tanker', 'c02', { cargoRatio: 0.85 }),
          ],
        },
        {
          id: 'nyx',
          name: 'Nyx Phantom Flotilla',
          style: 'ew_ambush',
          personality: 'Silent-running jamming specialists who blind enemy sensors before torpedo volleys.',
          startingResources: { fuel: 70, alloys: 70, intel: 14 },
          fleet: [
            makeShipSpec('cruiser', 'c16'),
            makeShipSpec('stealth_corvette', 'c14', { silent: true }),
            makeShipSpec('stealth_corvette', 'c13', { silent: true }),
            makeShipSpec('frigate', 'c15'),
            makeShipSpec('frigate', 'c12'),
            makeShipSpec('tanker', 'c15', { cargoRatio: 0.85 }),
          ],
        },
      ],
      sectors: makeGraph(
        [
          { id: 'c01', name: 'Auriga Yard', type: 'shipyard', x: 8, y: 50, owner: 'auriga' },
          { id: 'c02', name: 'Carina Depot West', type: 'fuel_depot', x: 18, y: 26, owner: 'auriga' },
          { id: 'c03', name: 'Mist Shoal NW', type: 'nebula', x: 30, y: 18 },
          { id: 'c04', name: 'Mist Shoal SW', type: 'nebula', x: 28, y: 78 },
          { id: 'c05', name: 'Auriga Beacon', type: 'sensor_relay', x: 24, y: 50, owner: 'auriga' },
          { id: 'c06', name: 'Shroud Spine West', type: 'nebula', x: 42, y: 38 },
          { id: 'c07', name: 'Shroud Spine South', type: 'nebula', x: 44, y: 66 },
          { id: 'c08', name: 'Carina Eye Relay', type: 'sensor_relay', x: 50, y: 20, strategicValue: 3.0 },
          { id: 'c09', name: 'Carina Deep Gate', type: 'jump_gate', x: 50, y: 50, strategicValue: 3.2 },
          { id: 'c10', name: 'Carina Rift Well', type: 'gravity_well', x: 52, y: 84 },
          { id: 'c11', name: 'Veil Spine East', type: 'nebula', x: 60, y: 36 },
          { id: 'c12', name: 'Nyx Beacon', type: 'sensor_relay', x: 76, y: 50, owner: 'nyx' },
          { id: 'c13', name: 'Veil Shoal SE', type: 'nebula', x: 70, y: 78 },
          { id: 'c14', name: 'Veil Shoal NE', type: 'nebula', x: 70, y: 18 },
          { id: 'c15', name: 'Carina Depot East', type: 'fuel_depot', x: 82, y: 74, owner: 'nyx' },
          { id: 'c16', name: 'Nyx Yard', type: 'shipyard', x: 92, y: 50, owner: 'nyx' },
        ],
        [
          ['c01', 'c02'], ['c01', 'c05'], ['c01', 'c04'],
          ['c02', 'c03'], ['c02', 'c05'],
          ['c03', 'c06'], ['c03', 'c08'],
          ['c04', 'c05'], ['c04', 'c07'], ['c04', 'c10'],
          ['c05', 'c06'], ['c05', 'c07'],
          ['c06', 'c08'], ['c06', 'c09'], ['c06', 'c07'],
          ['c07', 'c09'], ['c07', 'c10'],
          ['c08', 'c11'], ['c08', 'c14'],
          ['c09', 'c11'], ['c09', 'c12'], ['c09', 'c13'],
          ['c10', 'c13'],
          ['c11', 'c12'], ['c11', 'c14'],
          ['c12', 'c15'], ['c12', 'c16'], ['c12', 'c13'],
          ['c13', 'c15'], ['c14', 'c16'], ['c15', 'c16'],
        ],
      ),
    },

    // 3. TRAIN — 16 sectors, 2 factions (Asymmetric Convoy Escort vs Wolfpack Interdiction)
    {
      id: 'flt-03-iron-convoy-run',
      split: 'train',
      title: 'The Iron Convoy Run',
      story:
        'The Iron Meridian must escort laden fuel tankers from outer deuterium refineries to Fortress Drydock while Corsair Wolfpacks prowl flanking nebulae and gravity wells to interdict the supply line.',
      objective:
        'Meridian scores heavily by delivering escorted fuel convoys to shipyards; Corsairs score heavily by interdicting tankers and cutting logistics lanes.',
      maxTicks: 34,
      scoringWeights: { combat: 1.0, control: 0.8, logistics: 1.5, ew: 1.1 },
      factions: [
        {
          id: 'meridian',
          name: 'Iron Meridian Escorts',
          style: 'carrier_doctrine',
          personality: 'Stalwart convoy defenders using carrier point-defense screens and frigate escorts.',
          startingResources: { fuel: 80, alloys: 80, intel: 10 },
          fleet: [
            makeShipSpec('carrier', 'm01'),
            makeShipSpec('frigate', 'm02'),
            makeShipSpec('frigate', 'm03'),
            makeShipSpec('cruiser', 'm05'),
            makeShipSpec('tanker', 'm02', { cargoRatio: 1.0 }),
            makeShipSpec('tanker', 'm03', { cargoRatio: 1.0 }),
          ],
        },
        {
          id: 'corsairs',
          name: 'Red Nebula Corsairs',
          style: 'wolfpack',
          personality: 'Merciless stealth commerce raiders striking tankers from nebula ambush lanes.',
          startingResources: { fuel: 70, alloys: 80, intel: 14 },
          fleet: [
            makeShipSpec('cruiser', 'm16'),
            makeShipSpec('stealth_corvette', 'm07', { silent: true }),
            makeShipSpec('stealth_corvette', 'm09', { silent: true }),
            makeShipSpec('stealth_corvette', 'm12', { silent: true }),
            makeShipSpec('frigate', 'm14'),
            makeShipSpec('tanker', 'm15', { cargoRatio: 0.8 }),
          ],
        },
      ],
      sectors: makeGraph(
        [
          { id: 'm01', name: 'Meridian Hub', type: 'jump_gate', x: 10, y: 50, owner: 'meridian' },
          { id: 'm02', name: 'North Refinery', type: 'fuel_depot', x: 16, y: 20, owner: 'meridian', isConvoyOrigin: true },
          { id: 'm03', name: 'South Refinery', type: 'fuel_depot', x: 16, y: 80, owner: 'meridian', isConvoyOrigin: true },
          { id: 'm04', name: 'Picket Relay West', type: 'sensor_relay', x: 28, y: 36, owner: 'meridian' },
          { id: 'm05', name: 'Convoy Lane Alpha', type: 'jump_gate', x: 30, y: 64, owner: 'meridian' },
          { id: 'm06', name: 'High Lane Gate', type: 'jump_gate', x: 44, y: 22 },
          { id: 'm07', name: 'Corsair Veil North', type: 'nebula', x: 46, y: 42 },
          { id: 'm08', name: 'Gravity Gauntlet', type: 'gravity_well', x: 48, y: 66 },
          { id: 'm09', name: 'Corsair Veil South', type: 'nebula', x: 46, y: 86 },
          { id: 'm10', name: 'Midway Relay', type: 'sensor_relay', x: 62, y: 30 },
          { id: 'm11', name: 'Fortress Drydock', type: 'shipyard', x: 68, y: 56, owner: 'meridian', isConvoyDest: true, strategicValue: 3.4 },
          { id: 'm12', name: 'Shadow Pocket', type: 'nebula', x: 66, y: 82 },
          { id: 'm13', name: 'East Gate Junction', type: 'jump_gate', x: 80, y: 36 },
          { id: 'm14', name: 'Raider Relay', type: 'sensor_relay', x: 80, y: 66, owner: 'corsairs' },
          { id: 'm15', name: 'Corsair Siphon', type: 'fuel_depot', x: 90, y: 24, owner: 'corsairs' },
          { id: 'm16', name: 'Corsair Haven', type: 'shipyard', x: 92, y: 54, owner: 'corsairs' },
        ],
        [
          ['m01', 'm02'], ['m01', 'm03'], ['m01', 'm04'], ['m01', 'm05'],
          ['m02', 'm04'], ['m02', 'm06'],
          ['m03', 'm05'], ['m03', 'm09'],
          ['m04', 'm06'], ['m04', 'm07'], ['m04', 'm05'],
          ['m05', 'm07'], ['m05', 'm08'],
          ['m06', 'm07'], ['m06', 'm10'],
          ['m07', 'm10'], ['m07', 'm11'], ['m07', 'm08'],
          ['m08', 'm11'], ['m08', 'm09'], ['m08', 'm12'],
          ['m09', 'm12'],
          ['m10', 'm11'], ['m10', 'm13'],
          ['m11', 'm13'], ['m11', 'm14'], ['m11', 'm12'],
          ['m12', 'm14'],
          ['m13', 'm15'], ['m13', 'm16'], ['m13', 'm14'],
          ['m14', 'm16'], ['m15', 'm16'],
        ],
      ),
    },

    // 4. TRAIN — 18 sectors, 3 factions (Triad Relay & Coalition War)
    {
      id: 'flt-04-triad-relay-war',
      split: 'train',
      title: 'Triad Relay War',
      story:
        'Three orbital powers converge on a triangular ring of deep-space sensor relays guarding the Triad Gravity Singularity. Coalition pacts grant shared radar coverage—until someone turns their guns on an ally.',
      objective:
        'Leverage coalition intelligence sharing, contest the three central Sensor Relays, and outscore both rival factions.',
      maxTicks: 34,
      scoringWeights: { combat: 1.0, control: 1.25, logistics: 0.9, ew: 1.2 },
      factions: [
        {
          id: 'kestrel',
          name: 'Kestrel Directorate',
          style: 'balanced',
          personality: 'Opportunistic diplomats seeking coalition intel pacts against the strongest rival.',
          startingResources: { fuel: 65, alloys: 75, intel: 12 },
          fleet: [
            makeShipSpec('cruiser', 't01'),
            makeShipSpec('frigate', 't02'),
            makeShipSpec('stealth_corvette', 't03', { silent: true }),
            makeShipSpec('tanker', 't02', { cargoRatio: 0.85 }),
          ],
        },
        {
          id: 'orion',
          name: 'Orion Vanguard',
          style: 'carrier_doctrine',
          personality: 'Heavy capital fleet anchored by a fleet carrier and armored cruiser escorts.',
          startingResources: { fuel: 65, alloys: 75, intel: 12 },
          fleet: [
            makeShipSpec('carrier', 't07'),
            makeShipSpec('frigate', 't08'),
            makeShipSpec('frigate', 't09'),
            makeShipSpec('tanker', 't08', { cargoRatio: 0.85 }),
          ],
        },
        {
          id: 'zephyr',
          name: 'Zephyr Marauders',
          style: 'ew_ambush',
          personality: 'Mobile electronic-warfare raiders jamming central relays and ambushing isolated ships.',
          startingResources: { fuel: 65, alloys: 75, intel: 12 },
          fleet: [
            makeShipSpec('cruiser', 't13'),
            makeShipSpec('stealth_corvette', 't14', { silent: true }),
            makeShipSpec('frigate', 't15'),
            makeShipSpec('tanker', 't14', { cargoRatio: 0.85 }),
          ],
        },
      ],
      sectors: makeGraph(
        [
          { id: 't01', name: 'Kestrel Yard', type: 'shipyard', x: 50, y: 8, owner: 'kestrel' },
          { id: 't02', name: 'North Depot', type: 'fuel_depot', x: 34, y: 18, owner: 'kestrel' },
          { id: 't03', name: 'North Veil', type: 'nebula', x: 66, y: 18 },
          { id: 't04', name: 'Relay Apex', type: 'sensor_relay', x: 50, y: 30, strategicValue: 2.8 },
          { id: 't05', name: 'West Rim Gate', type: 'jump_gate', x: 26, y: 38 },
          { id: 't06', name: 'East Rim Gate', type: 'jump_gate', x: 74, y: 38 },
          { id: 't07', name: 'Orion Yard', type: 'shipyard', x: 10, y: 84, owner: 'orion' },
          { id: 't08', name: 'SW Depot', type: 'fuel_depot', x: 16, y: 62, owner: 'orion' },
          { id: 't09', name: 'SW Nebula', type: 'nebula', x: 30, y: 82 },
          { id: 't10', name: 'Relay West-Core', type: 'sensor_relay', x: 36, y: 60, strategicValue: 2.8 },
          { id: 't11', name: 'Triad Singularity', type: 'gravity_well', x: 50, y: 52, strategicValue: 3.6 },
          { id: 't12', name: 'Relay East-Core', type: 'sensor_relay', x: 64, y: 60, strategicValue: 2.8 },
          { id: 't13', name: 'Zephyr Yard', type: 'shipyard', x: 90, y: 84, owner: 'zephyr' },
          { id: 't14', name: 'SE Depot', type: 'fuel_depot', x: 84, y: 62, owner: 'zephyr' },
          { id: 't15', name: 'SE Nebula', type: 'nebula', x: 70, y: 82 },
          { id: 't16', name: 'South Bridge Gate', type: 'jump_gate', x: 50, y: 78 },
          { id: 't17', name: 'Outer Drift West', type: 'nebula', x: 18, y: 28 },
          { id: 't18', name: 'Outer Drift East', type: 'nebula', x: 82, y: 28 },
        ],
        [
          ['t01', 't02'], ['t01', 't03'], ['t01', 't04'],
          ['t02', 't04'], ['t02', 't05'], ['t02', 't17'],
          ['t03', 't04'], ['t03', 't06'], ['t03', 't18'],
          ['t04', 't05'], ['t04', 't06'], ['t04', 't11'],
          ['t05', 't17'], ['t05', 't08'], ['t05', 't10'], ['t05', 't11'],
          ['t06', 't18'], ['t06', 't14'], ['t06', 't12'], ['t06', 't11'],
          ['t07', 't08'], ['t07', 't09'], ['t07', 't10'],
          ['t08', 't10'], ['t09', 't10'], ['t09', 't16'],
          ['t10', 't11'], ['t10', 't16'],
          ['t11', 't12'], ['t11', 't16'],
          ['t12', 't14'], ['t12', 't15'], ['t12', 't16'],
          ['t13', 't14'], ['t13', 't15'], ['t13', 't12'],
          ['t14', 't18'], ['t15', 't16'], ['t17', 't08'],
        ],
      ),
    },

    // 5. TRAIN — 16 sectors, 2 factions (Electronic Warfare Jamming Gauntlet)
    {
      id: 'flt-05-blackout-corridor',
      split: 'train',
      title: 'Blackout Corridor',
      story:
        'A narrow twin-corridor starlane laced with sensor relays and choke gates. Directional jamming cones can blind entire approaches, allowing torpedo task forces to close into lethal range unseen.',
      objective:
        'Dominate the electromagnetic spectrum with jamming cones and counter-pings to break through the corridor.',
      maxTicks: 32,
      scoringWeights: { combat: 1.15, control: 1.0, logistics: 0.85, ew: 1.45 },
      factions: [
        {
          id: 'spectre',
          name: 'Spectre EW Command',
          style: 'ew_ambush',
          personality: 'Electronic-warfare specialists projecting rolling jamming screens ahead of cruisers.',
          startingResources: { fuel: 70, alloys: 75, intel: 15 },
          fleet: [
            makeShipSpec('cruiser', 'b01'),
            makeShipSpec('cruiser', 'b04'),
            makeShipSpec('frigate', 'b03'),
            makeShipSpec('stealth_corvette', 'b02', { silent: true }),
            makeShipSpec('tanker', 'b02', { cargoRatio: 0.85 }),
          ],
        },
        {
          id: 'aegis',
          name: 'Aegis Sentinel Corps',
          style: 'balanced',
          personality: 'Methodical defense-in-depth fleet relying on sensor relays and frigate point-defense.',
          startingResources: { fuel: 70, alloys: 75, intel: 15 },
          fleet: [
            makeShipSpec('cruiser', 'b16'),
            makeShipSpec('cruiser', 'b13'),
            makeShipSpec('frigate', 'b14'),
            makeShipSpec('stealth_corvette', 'b15', { silent: true }),
            makeShipSpec('tanker', 'b15', { cargoRatio: 0.85 }),
          ],
        },
      ],
      sectors: makeGraph(
        [
          { id: 'b01', name: 'Spectre Yard', type: 'shipyard', x: 6, y: 50, owner: 'spectre' },
          { id: 'b02', name: 'West Well Depot', type: 'fuel_depot', x: 16, y: 24, owner: 'spectre' },
          { id: 'b03', name: 'West Array', type: 'sensor_relay', x: 16, y: 76, owner: 'spectre' },
          { id: 'b04', name: 'Gate Borealis-1', type: 'jump_gate', x: 28, y: 38, owner: 'spectre' },
          { id: 'b05', name: 'Gate Australis-1', type: 'jump_gate', x: 28, y: 64 },
          { id: 'b06', name: 'Static Cloud North', type: 'nebula', x: 42, y: 22 },
          { id: 'b07', name: 'Central Relay West', type: 'sensor_relay', x: 42, y: 50, strategicValue: 2.8 },
          { id: 'b08', name: 'Static Cloud South', type: 'nebula', x: 42, y: 80 },
          { id: 'b09', name: 'Blackout Nexus', type: 'gravity_well', x: 54, y: 36, strategicValue: 3.0 },
          { id: 'b10', name: 'Central Relay East', type: 'sensor_relay', x: 58, y: 62, strategicValue: 2.8 },
          { id: 'b11', name: 'Mirror Cloud North', type: 'nebula', x: 68, y: 22 },
          { id: 'b12', name: 'Mirror Cloud South', type: 'nebula', x: 68, y: 80 },
          { id: 'b13', name: 'Gate Borealis-2', type: 'jump_gate', x: 74, y: 38, owner: 'aegis' },
          { id: 'b14', name: 'Gate Australis-2', type: 'jump_gate', x: 74, y: 64 },
          { id: 'b15', name: 'East Well Depot', type: 'fuel_depot', x: 86, y: 76, owner: 'aegis' },
          { id: 'b16', name: 'Aegis Yard', type: 'shipyard', x: 94, y: 50, owner: 'aegis' },
        ],
        [
          ['b01', 'b02'], ['b01', 'b03'], ['b01', 'b04'], ['b01', 'b05'],
          ['b02', 'b04'], ['b02', 'b06'],
          ['b03', 'b05'], ['b03', 'b08'],
          ['b04', 'b06'], ['b04', 'b07'], ['b04', 'b05'],
          ['b05', 'b07'], ['b05', 'b08'],
          ['b06', 'b09'], ['b06', 'b11'],
          ['b07', 'b09'], ['b07', 'b10'],
          ['b08', 'b10'], ['b08', 'b12'],
          ['b09', 'b10'], ['b09', 'b11'], ['b09', 'b13'],
          ['b10', 'b12'], ['b10', 'b14'],
          ['b11', 'b13'], ['b12', 'b14'],
          ['b13', 'b14'], ['b13', 'b16'],
          ['b14', 'b15'], ['b14', 'b16'],
          ['b15', 'b16'], ['b13', 'b15'],
        ],
      ),
    },

    // 6. TRAIN — 18 sectors, 2 factions (Orbital Drydock Siege & Shipbuilding)
    {
      id: 'flt-06-drydock-siege',
      split: 'train',
      title: 'Orbital Drydock Siege',
      story:
        'Two industrial powers race to claim two derelict mid-sector Orbital Shipyards. High alloy reserves enable rapid warship construction and drydock repairs for whichever fleet secures fuel and shipyards.',
      objective:
        'Capture neutral shipyards, build fresh warships, repair damaged hulls, and sustain your armada with tanker logistics.',
      maxTicks: 36,
      scoringWeights: { combat: 1.0, control: 1.2, logistics: 1.3, ew: 0.9 },
      factions: [
        {
          id: 'vulcan',
          name: 'Vulcan Foundry Fleet',
          style: 'balanced',
          personality: 'Industrial war machine emphasizing shipyard capture, hull repair, and steady fleet expansion.',
          startingResources: { fuel: 85, alloys: 130, intel: 10 },
          fleet: [
            makeShipSpec('cruiser', 'd01'),
            makeShipSpec('frigate', 'd02'),
            makeShipSpec('frigate', 'd03'),
            makeShipSpec('tanker', 'd02', { cargoRatio: 0.9 }),
          ],
        },
        {
          id: 'titan',
          name: 'Titan Forge Armada',
          style: 'carrier_doctrine',
          personality: 'Capital-ship builders aiming to dominate drydocks with carriers and heavy escorts.',
          startingResources: { fuel: 85, alloys: 130, intel: 10 },
          fleet: [
            makeShipSpec('cruiser', 'd18'),
            makeShipSpec('frigate', 'd17'),
            makeShipSpec('frigate', 'd16'),
            makeShipSpec('tanker', 'd17', { cargoRatio: 0.9 }),
          ],
        },
      ],
      sectors: makeGraph(
        [
          { id: 'd01', name: 'Vulcan Prime Yard', type: 'shipyard', x: 8, y: 50, owner: 'vulcan' },
          { id: 'd02', name: 'Vulcan Fuel Wells', type: 'fuel_depot', x: 18, y: 22, owner: 'vulcan' },
          { id: 'd03', name: 'Vulcan Relay', type: 'sensor_relay', x: 18, y: 78, owner: 'vulcan' },
          { id: 'd04', name: 'West Slip Gate', type: 'jump_gate', x: 30, y: 38 },
          { id: 'd05', name: 'West Ash Cloud', type: 'nebula', x: 30, y: 66 },
          { id: 'd06', name: 'Foundry North Yard', type: 'shipyard', x: 46, y: 18, strategicValue: 3.4 },
          { id: 'd07', name: 'Anvil Gravity Well', type: 'gravity_well', x: 44, y: 50 },
          { id: 'd08', name: 'Smelter Depot', type: 'fuel_depot', x: 48, y: 84, strategicValue: 2.5 },
          { id: 'd09', name: 'Central Crossing Gate', type: 'jump_gate', x: 52, y: 36, strategicValue: 2.6 },
          { id: 'd10', name: 'Slag Nebula', type: 'nebula', x: 56, y: 64 },
          { id: 'd11', name: 'Relay Mid-North', type: 'sensor_relay', x: 64, y: 22 },
          { id: 'd12', name: 'Foundry South Yard', type: 'shipyard', x: 64, y: 80, strategicValue: 3.4 },
          { id: 'd13', name: 'East Slip Gate', type: 'jump_gate', x: 72, y: 50 },
          { id: 'd14', name: 'East Ash Cloud', type: 'nebula', x: 74, y: 30 },
          { id: 'd15', name: 'East Relay', type: 'sensor_relay', x: 78, y: 72 },
          { id: 'd16', name: 'Titan Outer Gate', type: 'jump_gate', x: 82, y: 20, owner: 'titan' },
          { id: 'd17', name: 'Titan Fuel Wells', type: 'fuel_depot', x: 84, y: 80, owner: 'titan' },
          { id: 'd18', name: 'Titan Prime Yard', type: 'shipyard', x: 94, y: 50, owner: 'titan' },
        ],
        [
          ['d01', 'd02'], ['d01', 'd03'], ['d01', 'd04'],
          ['d02', 'd04'], ['d02', 'd06'],
          ['d03', 'd05'], ['d03', 'd08'],
          ['d04', 'd06'], ['d04', 'd07'], ['d04', 'd05'],
          ['d05', 'd07'], ['d05', 'd08'],
          ['d06', 'd09'], ['d06', 'd11'],
          ['d07', 'd09'], ['d07', 'd10'],
          ['d08', 'd10'], ['d08', 'd12'],
          ['d09', 'd11'], ['d09', 'd13'], ['d09', 'd10'],
          ['d10', 'd12'], ['d10', 'd13'],
          ['d11', 'd14'], ['d11', 'd16'],
          ['d12', 'd15'], ['d12', 'd17'],
          ['d13', 'd14'], ['d13', 'd15'], ['d13', 'd18'],
          ['d14', 'd16'], ['d14', 'd18'],
          ['d15', 'd17'], ['d15', 'd18'],
          ['d16', 'd18'], ['d17', 'd18'],
        ],
      ),
    },

    // 7. TRAIN — 18 sectors, 3 factions (Gravity Well Ring & Fuel Core)
    {
      id: 'flt-07-singularity-ring',
      split: 'train',
      title: 'The Singularity Ring',
      story:
        'Six brutal gravity wells encircle a rich central deuterium collector. Jumping out of a gravity well burns steep extra fuel—fleets without tanker discipline quickly stall adrift in the ring.',
      objective:
        'Manage fuel reserves across high-gravity wells, control the central fuel nexus, and sink stalled rivals.',
      maxTicks: 34,
      scoringWeights: { combat: 1.0, control: 1.15, logistics: 1.4, ew: 0.9 },
      factions: [
        {
          id: 'hyperion',
          name: 'Hyperion Starfleet',
          style: 'carrier_doctrine',
          personality: 'Disciplined carrier fleet advancing step-by-step with tanker replenishment.',
          startingResources: { fuel: 70, alloys: 80, intel: 10 },
          fleet: [
            makeShipSpec('carrier', 'g01'),
            makeShipSpec('frigate', 'g02'),
            makeShipSpec('stealth_corvette', 'g03', { silent: true }),
            makeShipSpec('tanker', 'g02', { cargoRatio: 1.0 }),
          ],
        },
        {
          id: 'kronos',
          name: 'Kronos Ironclads',
          style: 'balanced',
          personality: 'Heavy cruisers anchoring defensive gravity wells and contesting the fuel core.',
          startingResources: { fuel: 70, alloys: 80, intel: 10 },
          fleet: [
            makeShipSpec('cruiser', 'g07'),
            makeShipSpec('frigate', 'g08'),
            makeShipSpec('frigate', 'g09'),
            makeShipSpec('tanker', 'g08', { cargoRatio: 1.0 }),
          ],
        },
        {
          id: 'lyra',
          name: 'Lyra Freebooters',
          style: 'wolfpack',
          personality: 'Low-fuel-burn stealth corvettes slipping between gravity wells to raid enemy oilers.',
          startingResources: { fuel: 70, alloys: 80, intel: 12 },
          fleet: [
            makeShipSpec('cruiser', 'g13'),
            makeShipSpec('stealth_corvette', 'g14', { silent: true }),
            makeShipSpec('stealth_corvette', 'g15', { silent: true }),
            makeShipSpec('tanker', 'g14', { cargoRatio: 1.0 }),
          ],
        },
      ],
      sectors: makeGraph(
        [
          { id: 'g01', name: 'Hyperion Yard', type: 'shipyard', x: 50, y: 6, owner: 'hyperion' },
          { id: 'g02', name: 'North Siphon', type: 'fuel_depot', x: 32, y: 14, owner: 'hyperion' },
          { id: 'g03', name: 'North Halo Relay', type: 'sensor_relay', x: 68, y: 14, owner: 'hyperion' },
          { id: 'g04', name: 'Well Alpha-N', type: 'gravity_well', x: 50, y: 26 },
          { id: 'g05', name: 'Well Beta-NW', type: 'gravity_well', x: 28, y: 38 },
          { id: 'g06', name: 'Well Gamma-NE', type: 'gravity_well', x: 72, y: 38 },
          { id: 'g07', name: 'Kronos Yard', type: 'shipyard', x: 8, y: 80, owner: 'kronos' },
          { id: 'g08', name: 'West Siphon', type: 'fuel_depot', x: 14, y: 56, owner: 'kronos' },
          { id: 'g09', name: 'West Rim Nebula', type: 'nebula', x: 28, y: 84 },
          { id: 'g10', name: 'Well Delta-SW', type: 'gravity_well', x: 30, y: 64 },
          { id: 'g11', name: 'Singularity Fuel Core', type: 'fuel_depot', x: 50, y: 50, strategicValue: 4.0 },
          { id: 'g12', name: 'Well Epsilon-SE', type: 'gravity_well', x: 70, y: 64 },
          { id: 'g13', name: 'Lyra Yard', type: 'shipyard', x: 92, y: 80, owner: 'lyra' },
          { id: 'g14', name: 'East Siphon', type: 'fuel_depot', x: 86, y: 56, owner: 'lyra' },
          { id: 'g15', name: 'East Rim Nebula', type: 'nebula', x: 72, y: 84 },
          { id: 'g16', name: 'Well Zeta-S', type: 'gravity_well', x: 50, y: 74 },
          { id: 'g17', name: 'Outer Gate West', type: 'jump_gate', x: 16, y: 30 },
          { id: 'g18', name: 'Outer Gate East', type: 'jump_gate', x: 84, y: 30 },
        ],
        [
          ['g01', 'g02'], ['g01', 'g03'], ['g01', 'g04'],
          ['g02', 'g17'], ['g02', 'g04'], ['g02', 'g05'],
          ['g03', 'g18'], ['g03', 'g04'], ['g03', 'g06'],
          ['g04', 'g05'], ['g04', 'g06'], ['g04', 'g11'],
          ['g05', 'g17'], ['g05', 'g10'], ['g05', 'g11'],
          ['g06', 'g18'], ['g06', 'g12'], ['g06', 'g11'],
          ['g07', 'g08'], ['g07', 'g09'], ['g07', 'g10'],
          ['g08', 'g17'], ['g08', 'g10'],
          ['g09', 'g10'], ['g09', 'g16'],
          ['g10', 'g11'], ['g10', 'g16'],
          ['g11', 'g12'], ['g11', 'g16'],
          ['g12', 'g14'], ['g12', 'g15'], ['g12', 'g16'],
          ['g13', 'g14'], ['g13', 'g15'], ['g13', 'g12'],
          ['g14', 'g18'], ['g15', 'g16'],
        ],
      ),
    },

    // 8. TRAIN — 16 sectors, 3 factions (Ghost Armada Stealth Hunter-Killer)
    {
      id: 'flt-08-ghost-armada',
      split: 'train',
      title: 'Ghost Armada',
      story:
        'Three stealth flotillas stalk each other across twin nebula belts. Every active radar ping exposes hidden hunters—while painting a target on the pinging ship.',
      objective:
        'Outfox rival stealth squadrons with timed pings, ambush torpedoes, and jamming retreats.',
      maxTicks: 32,
      scoringWeights: { combat: 1.2, control: 0.85, logistics: 0.85, ew: 1.5 },
      factions: [
        {
          id: 'wraith',
          name: 'Wraith Flotilla',
          style: 'wolfpack',
          personality: 'Silent hunter-killer wolfpacks executing synchronized torpedo strikes.',
          startingResources: { fuel: 65, alloys: 70, intel: 15 },
          fleet: [
            makeShipSpec('stealth_corvette', 'w01', { silent: true }),
            makeShipSpec('stealth_corvette', 'w02', { silent: true }),
            makeShipSpec('frigate', 'w03'),
            makeShipSpec('tanker', 'w02', { cargoRatio: 0.8 }),
          ],
        },
        {
          id: 'mirage',
          name: 'Mirage Collective',
          style: 'ew_ambush',
          personality: 'Jamming specialists masking cruisers inside nebula corridors.',
          startingResources: { fuel: 65, alloys: 70, intel: 15 },
          fleet: [
            makeShipSpec('cruiser', 'w06'),
            makeShipSpec('stealth_corvette', 'w07', { silent: true }),
            makeShipSpec('frigate', 'w08'),
            makeShipSpec('tanker', 'w07', { cargoRatio: 0.8 }),
          ],
        },
        {
          id: 'umbra',
          name: 'Umbra Watch',
          style: 'balanced',
          personality: 'Disciplined pickets holding sensor relays to unmask stealth raiders.',
          startingResources: { fuel: 65, alloys: 70, intel: 15 },
          fleet: [
            makeShipSpec('frigate', 'w12'),
            makeShipSpec('frigate', 'w13'),
            makeShipSpec('stealth_corvette', 'w14', { silent: true }),
            makeShipSpec('tanker', 'w13', { cargoRatio: 0.8 }),
          ],
        },
      ],
      sectors: makeGraph(
        [
          { id: 'w01', name: 'Wraith Dock', type: 'shipyard', x: 10, y: 20, owner: 'wraith' },
          { id: 'w02', name: 'North Veil Depot', type: 'fuel_depot', x: 24, y: 14, owner: 'wraith' },
          { id: 'w03', name: 'Ghost Belt NW', type: 'nebula', x: 24, y: 38 },
          { id: 'w04', name: 'Ghost Belt N', type: 'nebula', x: 50, y: 20 },
          { id: 'w05', name: 'Relay North-Eye', type: 'sensor_relay', x: 64, y: 32, strategicValue: 2.8 },
          { id: 'w06', name: 'Mirage Dock', type: 'shipyard', x: 90, y: 22, owner: 'mirage' },
          { id: 'w07', name: 'East Veil Depot', type: 'fuel_depot', x: 82, y: 44, owner: 'mirage' },
          { id: 'w08', name: 'Ghost Belt NE', type: 'nebula', x: 74, y: 16 },
          { id: 'w09', name: 'Phantom Nexus Gate', type: 'jump_gate', x: 50, y: 48, strategicValue: 3.4 },
          { id: 'w10', name: 'Relay West-Eye', type: 'sensor_relay', x: 34, y: 56, strategicValue: 2.8 },
          { id: 'w11', name: 'Ghost Belt E', type: 'nebula', x: 68, y: 60 },
          { id: 'w12', name: 'Umbra Dock', type: 'shipyard', x: 50, y: 92, owner: 'umbra' },
          { id: 'w13', name: 'South Veil Depot', type: 'fuel_depot', x: 32, y: 82, owner: 'umbra' },
          { id: 'w14', name: 'Ghost Belt S', type: 'nebula', x: 66, y: 82 },
          { id: 'w15', name: 'Gravity Tomb', type: 'gravity_well', x: 16, y: 64 },
          { id: 'w16', name: 'Outer Relay SE', type: 'sensor_relay', x: 86, y: 74 },
        ],
        [
          ['w01', 'w02'], ['w01', 'w03'],
          ['w02', 'w03'], ['w02', 'w04'],
          ['w03', 'w04'], ['w03', 'w09'], ['w03', 'w10'], ['w03', 'w15'],
          ['w04', 'w05'], ['w04', 'w08'], ['w04', 'w09'],
          ['w05', 'w06'], ['w05', 'w07'], ['w05', 'w09'], ['w05', 'w11'],
          ['w06', 'w07'], ['w06', 'w08'],
          ['w07', 'w11'], ['w07', 'w16'],
          ['w08', 'w05'],
          ['w09', 'w10'], ['w09', 'w11'], ['w09', 'w14'],
          ['w10', 'w13'], ['w10', 'w15'], ['w10', 'w12'],
          ['w11', 'w14'], ['w11', 'w16'],
          ['w12', 'w13'], ['w12', 'w14'],
          ['w13', 'w15'], ['w14', 'w16'],
        ],
      ),
    },

    // 9. TRAIN — 20 sectors, 4 factions (Quadrant Coalition Crisis)
    {
      id: 'flt-09-quadrant-coalition',
      split: 'train',
      title: 'Quadrant Coalition Crisis',
      story:
        'Four corner powers vie for the Central Jump Nexus across 20 orbital sectors. Diplomatic coalitions share sensor tracks across vast distances, creating dynamic 2v2 and 3v1 balances of power.',
      objective:
        'Form smart tactical coalitions, secure quadrant gates and depots, and emerge as the dominant galactic power.',
      maxTicks: 36,
      scoringWeights: { combat: 1.0, control: 1.2, logistics: 1.0, ew: 1.1 },
      factions: [
        {
          id: 'boreal',
          name: 'Boreal Union',
          style: 'balanced',
          personality: 'Coalition builders securing northwest gates and sharing sensor grids.',
          startingResources: { fuel: 65, alloys: 75, intel: 12 },
          fleet: [
            makeShipSpec('cruiser', 'q01'),
            makeShipSpec('frigate', 'q02'),
            makeShipSpec('stealth_corvette', 'q03', { silent: true }),
            makeShipSpec('tanker', 'q02', { cargoRatio: 0.85 }),
          ],
        },
        {
          id: 'zenith',
          name: 'Zenith Hegemony',
          style: 'carrier_doctrine',
          personality: 'Carrier-centric armada pushing for the central nexus.',
          startingResources: { fuel: 65, alloys: 75, intel: 12 },
          fleet: [
            makeShipSpec('carrier', 'q05'),
            makeShipSpec('frigate', 'q06'),
            makeShipSpec('frigate', 'q07'),
            makeShipSpec('tanker', 'q06', { cargoRatio: 0.85 }),
          ],
        },
        {
          id: 'drake',
          name: 'Drake Free Fleet',
          style: 'wolfpack',
          personality: 'Fast wolfpack raiders flanking through outer nebula smuggling lanes.',
          startingResources: { fuel: 65, alloys: 75, intel: 12 },
          fleet: [
            makeShipSpec('cruiser', 'q13'),
            makeShipSpec('stealth_corvette', 'q14', { silent: true }),
            makeShipSpec('stealth_corvette', 'q15', { silent: true }),
            makeShipSpec('tanker', 'q14', { cargoRatio: 0.85 }),
          ],
        },
        {
          id: 'cygnus',
          name: 'Cygnus Signal Corps',
          style: 'ew_ambush',
          personality: 'EW jamming tacticians controlling southeast sensor relays.',
          startingResources: { fuel: 65, alloys: 75, intel: 14 },
          fleet: [
            makeShipSpec('cruiser', 'q17'),
            makeShipSpec('frigate', 'q18'),
            makeShipSpec('stealth_corvette', 'q19', { silent: true }),
            makeShipSpec('tanker', 'q18', { cargoRatio: 0.85 }),
          ],
        },
      ],
      sectors: makeGraph(
        [
          { id: 'q01', name: 'Boreal Yard', type: 'shipyard', x: 8, y: 12, owner: 'boreal' },
          { id: 'q02', name: 'NW Fuel Depot', type: 'fuel_depot', x: 22, y: 14, owner: 'boreal' },
          { id: 'q03', name: 'NW Veil', type: 'nebula', x: 14, y: 30 },
          { id: 'q04', name: 'NW Gate', type: 'jump_gate', x: 32, y: 30 },
          { id: 'q05', name: 'Zenith Yard', type: 'shipyard', x: 92, y: 12, owner: 'zenith' },
          { id: 'q06', name: 'NE Fuel Depot', type: 'fuel_depot', x: 78, y: 14, owner: 'zenith' },
          { id: 'q07', name: 'NE Relay', type: 'sensor_relay', x: 86, y: 30, owner: 'zenith' },
          { id: 'q08', name: 'NE Gate', type: 'jump_gate', x: 68, y: 30 },
          { id: 'q09', name: 'North Relay Bridge', type: 'sensor_relay', x: 50, y: 20, strategicValue: 2.5 },
          { id: 'q10', name: 'West Smuggler Veil', type: 'nebula', x: 22, y: 50 },
          { id: 'q11', name: 'Central Jump Nexus', type: 'jump_gate', x: 50, y: 50, strategicValue: 4.0 },
          { id: 'q12', name: 'East Smuggler Veil', type: 'nebula', x: 78, y: 50 },
          { id: 'q13', name: 'Drake Yard', type: 'shipyard', x: 8, y: 88, owner: 'drake' },
          { id: 'q14', name: 'SW Fuel Depot', type: 'fuel_depot', x: 22, y: 86, owner: 'drake' },
          { id: 'q15', name: 'SW Veil', type: 'nebula', x: 14, y: 70 },
          { id: 'q16', name: 'SW Gate', type: 'jump_gate', x: 32, y: 70 },
          { id: 'q17', name: 'Cygnus Yard', type: 'shipyard', x: 92, y: 88, owner: 'cygnus' },
          { id: 'q18', name: 'SE Fuel Depot', type: 'fuel_depot', x: 78, y: 86, owner: 'cygnus' },
          { id: 'q19', name: 'SE Relay', type: 'sensor_relay', x: 86, y: 70, owner: 'cygnus' },
          { id: 'q20', name: 'South Gravity Bastion', type: 'gravity_well', x: 50, y: 78, strategicValue: 2.8 },
        ],
        [
          ['q01', 'q02'], ['q01', 'q03'], ['q01', 'q04'],
          ['q02', 'q04'], ['q02', 'q09'],
          ['q03', 'q04'], ['q03', 'q10'],
          ['q04', 'q09'], ['q04', 'q10'], ['q04', 'q11'],
          ['q05', 'q06'], ['q05', 'q07'], ['q05', 'q08'],
          ['q06', 'q08'], ['q06', 'q09'],
          ['q07', 'q08'], ['q07', 'q12'],
          ['q08', 'q09'], ['q08', 'q12'], ['q08', 'q11'],
          ['q09', 'q11'],
          ['q10', 'q15'], ['q10', 'q16'], ['q10', 'q11'],
          ['q11', 'q12'], ['q11', 'q16'], ['q11', 'q20'],
          ['q12', 'q19'], ['q12', 'q20'],
          ['q13', 'q14'], ['q13', 'q15'], ['q13', 'q16'],
          ['q14', 'q16'], ['q14', 'q20'],
          ['q15', 'q16'], ['q16', 'q20'],
          ['q17', 'q18'], ['q17', 'q19'], ['q17', 'q20'],
          ['q18', 'q19'], ['q18', 'q20'], ['q19', 'q20'],
        ],
      ),
    },

    // 10. TRAIN — 18 sectors, 2 factions (Carrier Capital Fleet Showdown)
    {
      id: 'flt-10-carrier-clash-omega',
      split: 'train',
      title: 'Carrier Clash at Omega Reach',
      story:
        'Full battle groups led by twin Fleet Carriers clash across Omega Reach. Heavy torpedo broadsides can obliterate unescorted capitals—frigate point-defense umbrellas and tanker replenishment decide capital survival.',
      objective:
        'Protect your Fleet Carrier with frigate escorts, focus torpedo salvos to sink enemy capitals, and control Omega gates.',
      maxTicks: 34,
      scoringWeights: { combat: 1.4, control: 0.9, logistics: 1.0, ew: 1.0 },
      factions: [
        {
          id: 'valkyrie',
          name: 'Valkyrie Strike Group',
          style: 'carrier_doctrine',
          personality: 'Disciplined carrier battlegroup fighting behind interlocking point-defense screens.',
          startingResources: { fuel: 90, alloys: 95, intel: 12 },
          fleet: [
            makeShipSpec('carrier', 'o01'),
            makeShipSpec('cruiser', 'o02'),
            makeShipSpec('frigate', 'o01'),
            makeShipSpec('frigate', 'o03'),
            makeShipSpec('stealth_corvette', 'o04', { silent: true }),
            makeShipSpec('tanker', 'o02', { cargoRatio: 1.0 }),
          ],
        },
        {
          id: 'leviathan',
          name: 'Leviathan Armada',
          style: 'balanced',
          personality: 'Combined-arms capital fleet pairing carrier strike power with flanking corvettes.',
          startingResources: { fuel: 90, alloys: 95, intel: 12 },
          fleet: [
            makeShipSpec('carrier', 'o18'),
            makeShipSpec('cruiser', 'o17'),
            makeShipSpec('frigate', 'o18'),
            makeShipSpec('frigate', 'o16'),
            makeShipSpec('stealth_corvette', 'o15', { silent: true }),
            makeShipSpec('tanker', 'o17', { cargoRatio: 1.0 }),
          ],
        },
      ],
      sectors: makeGraph(
        [
          { id: 'o01', name: 'Valkyrie Fleet Yard', type: 'shipyard', x: 8, y: 50, owner: 'valkyrie' },
          { id: 'o02', name: 'Omega Fuel West', type: 'fuel_depot', x: 18, y: 24, owner: 'valkyrie' },
          { id: 'o03', name: 'Omega Relay West', type: 'sensor_relay', x: 18, y: 76, owner: 'valkyrie' },
          { id: 'o04', name: 'Flank Cloud NW', type: 'nebula', x: 32, y: 16 },
          { id: 'o05', name: 'Vanguard Gate West', type: 'jump_gate', x: 32, y: 42 },
          { id: 'o06', name: 'Shield Well West', type: 'gravity_well', x: 32, y: 68 },
          { id: 'o07', name: 'Flank Cloud SW', type: 'nebula', x: 34, y: 88 },
          { id: 'o08', name: 'Omega North Relay', type: 'sensor_relay', x: 50, y: 24, strategicValue: 2.5 },
          { id: 'o09', name: 'Omega Reach Gate', type: 'jump_gate', x: 50, y: 50, strategicValue: 3.6 },
          { id: 'o10', name: 'Omega South Depot', type: 'fuel_depot', x: 50, y: 76, strategicValue: 2.6 },
          { id: 'o11', name: 'Flank Cloud NE', type: 'nebula', x: 66, y: 16 },
          { id: 'o12', name: 'Shield Well East', type: 'gravity_well', x: 68, y: 36 },
          { id: 'o13', name: 'Vanguard Gate East', type: 'jump_gate', x: 68, y: 62 },
          { id: 'o14', name: 'Flank Cloud SE', type: 'nebula', x: 66, y: 86 },
          { id: 'o15', name: 'Scout Veil East', type: 'nebula', x: 78, y: 24 },
          { id: 'o16', name: 'Omega Relay East', type: 'sensor_relay', x: 82, y: 76, owner: 'leviathan' },
          { id: 'o17', name: 'Omega Fuel East', type: 'fuel_depot', x: 82, y: 36, owner: 'leviathan' },
          { id: 'o18', name: 'Leviathan Fleet Yard', type: 'shipyard', x: 94, y: 50, owner: 'leviathan' },
        ],
        [
          ['o01', 'o02'], ['o01', 'o03'], ['o01', 'o05'],
          ['o02', 'o04'], ['o02', 'o05'],
          ['o03', 'o06'], ['o03', 'o07'],
          ['o04', 'o08'], ['o04', 'o05'],
          ['o05', 'o08'], ['o05', 'o09'], ['o05', 'o06'],
          ['o06', 'o09'], ['o06', 'o10'], ['o06', 'o07'],
          ['o07', 'o10'],
          ['o08', 'o09'], ['o08', 'o11'], ['o08', 'o12'],
          ['o09', 'o10'], ['o09', 'o12'], ['o09', 'o13'],
          ['o10', 'o13'], ['o10', 'o14'],
          ['o11', 'o12'], ['o11', 'o15'],
          ['o12', 'o13'], ['o12', 'o15'], ['o12', 'o17'],
          ['o13', 'o14'], ['o13', 'o16'], ['o13', 'o17'],
          ['o14', 'o16'],
          ['o15', 'o17'], ['o15', 'o18'],
          ['o16', 'o18'], ['o17', 'o18'],
        ],
      ),
    },

    // 11. TRAIN — 20 sectors, 3 factions (Deuterium Famine Logistics Crucible)
    {
      id: 'flt-11-deuterium-famine',
      split: 'train',
      title: 'Deuterium Famine',
      story:
        'A vast 20-sector frontier gripped by fuel scarcity. All warships start at 55% fuel and only three contested deuterium wells exist. Fleets that burn fuel recklessly drift helplessly in deep space.',
      objective:
        'Seize scarce Fuel Depots, run uninterrupted tanker supply chains, and prey on fuel-starved enemy ships.',
      maxTicks: 36,
      scoringWeights: { combat: 1.0, control: 1.0, logistics: 1.6, ew: 0.9 },
      factions: [
        {
          id: 'nomads',
          name: 'Nomad Oiler Guild',
          style: 'balanced',
          personality: 'Fuel-thrifty logisticians prioritizing tankers, jump gates, and depot defense.',
          startingResources: { fuel: 35, alloys: 80, intel: 10 },
          fleet: [
            makeShipSpec('cruiser', 'f01', { fuelRatio: 0.55 }),
            makeShipSpec('frigate', 'f02', { fuelRatio: 0.55 }),
            makeShipSpec('tanker', 'f01', { fuelRatio: 0.75, cargoRatio: 0.9 }),
            makeShipSpec('tanker', 'f02', { fuelRatio: 0.75, cargoRatio: 0.7 }),
          ],
        },
        {
          id: 'vultures',
          name: 'Vulture Interdictors',
          style: 'wolfpack',
          personality: 'Low-burn stealth corvettes hunting enemy tankers across barren lanes.',
          startingResources: { fuel: 35, alloys: 80, intel: 12 },
          fleet: [
            makeShipSpec('frigate', 'f08', { fuelRatio: 0.55 }),
            makeShipSpec('stealth_corvette', 'f09', { fuelRatio: 0.6, silent: true }),
            makeShipSpec('stealth_corvette', 'f10', { fuelRatio: 0.6, silent: true }),
            makeShipSpec('tanker', 'f08', { fuelRatio: 0.75, cargoRatio: 0.85 }),
          ],
        },
        {
          id: 'bastion',
          name: 'Bastion Reserve',
          style: 'ew_ambush',
          personality: 'Cautious defensive armada trapping fuel-desperate foes with jamming cones.',
          startingResources: { fuel: 35, alloys: 80, intel: 12 },
          fleet: [
            makeShipSpec('cruiser', 'f15', { fuelRatio: 0.55 }),
            makeShipSpec('frigate', 'f16', { fuelRatio: 0.55 }),
            makeShipSpec('stealth_corvette', 'f17', { fuelRatio: 0.6, silent: true }),
            makeShipSpec('tanker', 'f15', { fuelRatio: 0.75, cargoRatio: 0.85 }),
          ],
        },
      ],
      sectors: makeGraph(
        [
          { id: 'f01', name: 'Nomad Drydock', type: 'shipyard', x: 10, y: 20, owner: 'nomads' },
          { id: 'f02', name: 'West Barren Gate', type: 'jump_gate', x: 24, y: 24, owner: 'nomads' },
          { id: 'f03', name: 'Dry Dust NW', type: 'nebula', x: 18, y: 46 },
          { id: 'f04', name: 'Oasis Depot North', type: 'fuel_depot', x: 48, y: 18, strategicValue: 3.6 },
          { id: 'f05', name: 'Relay North-Rim', type: 'sensor_relay', x: 36, y: 34 },
          { id: 'f06', name: 'Dead Gravity West', type: 'gravity_well', x: 34, y: 58 },
          { id: 'f07', name: 'North Transit Gate', type: 'jump_gate', x: 64, y: 26 },
          { id: 'f08', name: 'Vulture Drydock', type: 'shipyard', x: 90, y: 20, owner: 'vultures' },
          { id: 'f09', name: 'East Barren Gate', type: 'jump_gate', x: 78, y: 34, owner: 'vultures' },
          { id: 'f10', name: 'Dry Dust NE', type: 'nebula', x: 86, y: 52 },
          { id: 'f11', name: 'Oasis Depot Center', type: 'fuel_depot', x: 52, y: 50, strategicValue: 4.0 },
          { id: 'f12', name: 'Relay East-Mid', type: 'sensor_relay', x: 68, y: 52 },
          { id: 'f13', name: 'Dead Gravity East', type: 'gravity_well', x: 72, y: 72 },
          { id: 'f14', name: 'South Crossing Gate', type: 'jump_gate', x: 52, y: 70 },
          { id: 'f15', name: 'Bastion Drydock', type: 'shipyard', x: 50, y: 94, owner: 'bastion' },
          { id: 'f16', name: 'South Relay', type: 'sensor_relay', x: 34, y: 82, owner: 'bastion' },
          { id: 'f17', name: 'Dry Dust South', type: 'nebula', x: 68, y: 88 },
          { id: 'f18', name: 'Oasis Depot SW', type: 'fuel_depot', x: 18, y: 72, strategicValue: 3.5 },
          { id: 'f19', name: 'Outer Rim Gate W', type: 'jump_gate', x: 10, y: 58 },
          { id: 'f20', name: 'Outer Rim Gate E', type: 'jump_gate', x: 90, y: 76 },
        ],
        [
          ['f01', 'f02'], ['f01', 'f03'],
          ['f02', 'f04'], ['f02', 'f05'], ['f02', 'f03'],
          ['f03', 'f06'], ['f03', 'f19'],
          ['f04', 'f05'], ['f04', 'f07'],
          ['f05', 'f06'], ['f05', 'f11'], ['f05', 'f07'],
          ['f06', 'f11'], ['f06', 'f14'], ['f06', 'f18'],
          ['f07', 'f08'], ['f07', 'f09'], ['f07', 'f12'],
          ['f08', 'f09'], ['f08', 'f10'],
          ['f09', 'f10'], ['f09', 'f12'],
          ['f10', 'f12'], ['f10', 'f13'], ['f10', 'f20'],
          ['f11', 'f12'], ['f11', 'f14'],
          ['f12', 'f13'], ['f12', 'f14'],
          ['f13', 'f14'], ['f13', 'f17'], ['f13', 'f20'],
          ['f14', 'f15'], ['f14', 'f16'], ['f14', 'f17'],
          ['f15', 'f16'], ['f15', 'f17'],
          ['f16', 'f18'], ['f17', 'f20'],
          ['f18', 'f19'],
        ],
      ),
    },

    // 12. HOLDOUT — 22 sectors, 4 factions (Grand Orbital Theatre combining ALL mechanics)
    {
      id: 'flt-12-obsidian-bastion',
      split: 'holdout',
      title: 'Obsidian Bastion',
      story:
        'A sprawling 22-sector grand theatre uniting every doctrine of orbital warfare: dual convoy arteries, four competing admiralties, nebula ambush belts, contestable shipyards, directional jamming lanes, and the heavily defended Obsidian Gravity Bastion at the core.',
      objective:
        'Master combined-arms orbital warfare—convoys, shipyards, stealth recon, jamming cones, carrier escorts, and coalition diplomacy—to claim Obsidian Bastion.',
      maxTicks: 38,
      scoringWeights: { combat: 1.15, control: 1.15, logistics: 1.2, ew: 1.15 },
      factions: [
        {
          id: 'imperium',
          name: 'Imperium Grand Fleet',
          style: 'carrier_doctrine',
          personality: 'Royal carrier fleet escorting convoys and anchoring central siege operations.',
          startingResources: { fuel: 80, alloys: 95, intel: 12 },
          fleet: [
            makeShipSpec('carrier', 'x01'),
            makeShipSpec('frigate', 'x02'),
            makeShipSpec('frigate', 'x03'),
            makeShipSpec('stealth_corvette', 'x04', { silent: true }),
            makeShipSpec('tanker', 'x02', { cargoRatio: 0.95 }),
          ],
        },
        {
          id: 'eclipse',
          name: 'Eclipse Shadow Navy',
          style: 'ew_ambush',
          personality: 'Electronic-warfare ambushers jamming northern relays and sniping isolated capitals.',
          startingResources: { fuel: 80, alloys: 95, intel: 14 },
          fleet: [
            makeShipSpec('cruiser', 'x06'),
            makeShipSpec('cruiser', 'x07'),
            makeShipSpec('stealth_corvette', 'x08', { silent: true }),
            makeShipSpec('frigate', 'x07'),
            makeShipSpec('tanker', 'x07', { cargoRatio: 0.95 }),
          ],
        },
        {
          id: 'tempest',
          name: 'Tempest Wolfpack',
          style: 'wolfpack',
          personality: 'High-tempo stealth corvette raiders interdicting enemy tankers and flanking depots.',
          startingResources: { fuel: 80, alloys: 95, intel: 14 },
          fleet: [
            makeShipSpec('cruiser', 'x16'),
            makeShipSpec('stealth_corvette', 'x17', { silent: true }),
            makeShipSpec('stealth_corvette', 'x18', { silent: true }),
            makeShipSpec('frigate', 'x17'),
            makeShipSpec('tanker', 'x17', { cargoRatio: 0.95 }),
          ],
        },
        {
          id: 'accord',
          name: 'Free Accord Navy',
          style: 'balanced',
          personality: 'Adaptive coalition navy balancing shipyard expansion, convoy security, and radar nets.',
          startingResources: { fuel: 80, alloys: 95, intel: 12 },
          fleet: [
            makeShipSpec('cruiser', 'x20'),
            makeShipSpec('frigate', 'x21'),
            makeShipSpec('frigate', 'x22'),
            makeShipSpec('stealth_corvette', 'x19', { silent: true }),
            makeShipSpec('tanker', 'x21', { cargoRatio: 0.95 }),
          ],
        },
      ],
      sectors: makeGraph(
        [
          { id: 'x01', name: 'Imperium Drydock', type: 'shipyard', x: 8, y: 12, owner: 'imperium' },
          { id: 'x02', name: 'NW Deuterium Well', type: 'fuel_depot', x: 22, y: 10, owner: 'imperium' },
          { id: 'x03', name: 'NW Relay Spire', type: 'sensor_relay', x: 14, y: 28, owner: 'imperium' },
          { id: 'x04', name: 'NW Amber Veil', type: 'nebula', x: 30, y: 24 },
          { id: 'x05', name: 'North Gate Artery', type: 'jump_gate', x: 50, y: 14, strategicValue: 2.8 },
          { id: 'x06', name: 'Eclipse Drydock', type: 'shipyard', x: 92, y: 12, owner: 'eclipse' },
          { id: 'x07', name: 'NE Deuterium Well', type: 'fuel_depot', x: 78, y: 10, owner: 'eclipse' },
          { id: 'x08', name: 'NE Obsidian Veil', type: 'nebula', x: 70, y: 24 },
          { id: 'x09', name: 'NE Relay Spire', type: 'sensor_relay', x: 86, y: 28, owner: 'eclipse' },
          { id: 'x10', name: 'West Convoy Gate', type: 'jump_gate', x: 22, y: 48 },
          { id: 'x11', name: 'Bastion Foundry West', type: 'shipyard', x: 38, y: 42, strategicValue: 3.2 },
          { id: 'x12', name: 'Obsidian Bastion Core', type: 'gravity_well', x: 50, y: 50, strategicValue: 4.5 },
          { id: 'x13', name: 'Bastion Depot East', type: 'fuel_depot', x: 62, y: 42, strategicValue: 3.2 },
          { id: 'x14', name: 'East Convoy Gate', type: 'jump_gate', x: 78, y: 48 },
          { id: 'x15', name: 'South Core Relay', type: 'sensor_relay', x: 50, y: 68, strategicValue: 2.8 },
          { id: 'x16', name: 'Tempest Drydock', type: 'shipyard', x: 8, y: 88, owner: 'tempest' },
          { id: 'x17', name: 'SW Deuterium Well', type: 'fuel_depot', x: 22, y: 90, owner: 'tempest' },
          { id: 'x18', name: 'SW Storm Veil', type: 'nebula', x: 30, y: 74 },
          { id: 'x19', name: 'SE Storm Veil', type: 'nebula', x: 70, y: 74 },
          { id: 'x20', name: 'Accord Drydock', type: 'shipyard', x: 92, y: 88, owner: 'accord' },
          { id: 'x21', name: 'SE Deuterium Well', type: 'fuel_depot', x: 78, y: 90, owner: 'accord' },
          { id: 'x22', name: 'South Gate Artery', type: 'jump_gate', x: 50, y: 86, strategicValue: 2.8 },
        ],
        [
          ['x01', 'x02'], ['x01', 'x03'], ['x01', 'x04'],
          ['x02', 'x04'], ['x02', 'x05'],
          ['x03', 'x04'], ['x03', 'x10'],
          ['x04', 'x05'], ['x04', 'x10'], ['x04', 'x11'],
          ['x05', 'x07'], ['x05', 'x08'], ['x05', 'x11'], ['x05', 'x13'],
          ['x06', 'x07'], ['x06', 'x08'], ['x06', 'x09'],
          ['x07', 'x08'], ['x08', 'x09'], ['x08', 'x13'], ['x08', 'x14'],
          ['x09', 'x14'],
          ['x10', 'x11'], ['x10', 'x18'], ['x10', 'x16'],
          ['x11', 'x12'], ['x11', 'x18'], ['x11', 'x15'],
          ['x12', 'x13'], ['x12', 'x15'],
          ['x13', 'x14'], ['x13', 'x19'], ['x13', 'x15'],
          ['x14', 'x19'], ['x14', 'x20'],
          ['x15', 'x18'], ['x15', 'x19'], ['x15', 'x22'],
          ['x16', 'x17'], ['x16', 'x18'],
          ['x17', 'x18'], ['x17', 'x22'],
          ['x18', 'x22'],
          ['x19', 'x20'], ['x19', 'x21'], ['x19', 'x22'],
          ['x20', 'x21'], ['x21', 'x22'],
        ],
      ),
    },
  ]
}

export const WORLDS = buildWorlds()

// ---------------------------------------------------------------------------
// Internal Geometry, Distances, Detection & Fuel Ledger Helpers
// ---------------------------------------------------------------------------

function computeDistanceMatrix(sectors) {
  const ids = sectors.map((s) => s.id)
  const adj = new Map(sectors.map((s) => [s.id, s.neighbors]))
  const dist = {}
  for (const src of ids) {
    const d = { [src]: 0 }
    const q = [src]
    for (let head = 0; head < q.length; head++) {
      const cur = q[head]
      const curD = d[cur]
      for (const nxt of adj.get(cur) || []) {
        if (d[nxt] === undefined) {
          d[nxt] = curD + 1
          q.push(nxt)
        }
      }
    }
    dist[src] = d
  }
  return dist
}

function getCoalitionKey(f1, f2) {
  return f1 < f2 ? `${f1}|${f2}` : `${f2}|${f1}`
}

function areCoalitionAllies(state, f1, f2) {
  if (f1 === f2) return true
  const pact = state.coalitions[getCoalitionKey(f1, f2)]
  return Boolean(pact && pact.untilTick >= state.tick)
}

function fleetTrustStance(score) {
  if (score >= 55) return 'trusted_ally'
  if (score >= 20) return 'cordial'
  if (score <= -50) return 'blood_grudge'
  if (score <= -20) return 'wary'
  return 'neutral'
}

function adjustFleetTrust(state, fromId, toId, delta) {
  if (!fromId || !toId || fromId === toId) return
  if (!state.trust?.[fromId] || state.trust[fromId][toId] === undefined) return
  state.trust[fromId][toId] = Math.max(-100, Math.min(100, Math.round(state.trust[fromId][toId] + delta)))
}

function fleetGrudgeBonus(state, attackerId, targetId) {
  if (!attackerId || !targetId || !state.trust?.[attackerId]) return 0
  const sc = state.trust[attackerId][targetId] ?? 0
  if (sc <= -55) return 0.22
  if (sc <= -25) return 0.15
  return 0
}

function assignFleetSecretObjectives(worldSpec, seed) {
  const anyCarrier = worldSpec.factions.some((f) => f.fleet.some((s) => s.shipClass === 'carrier'))
  const relayOrGateCount = worldSpec.sectors.filter((s) => s.type === 'sensor_relay' || s.type === 'jump_gate').length
  const assigned = {}
  const baseIdx = Math.abs(seed)
  worldSpec.factions.forEach((f, idx) => {
    const enemyHasCarrier = worldSpec.factions.some(
      (o) => o.id !== f.id && o.fleet.some((s) => s.shipClass === 'carrier'),
    )
    const pool = [
      ...(enemyHasCarrier
        ? [
            {
              id: 'carrier_slayer',
              title: 'Capital Hunter',
              description: 'Destroy an enemy Carrier (or sink at least 2 enemy warships including 1 stealth/cruiser kill).',
              bonusPoints: 38,
              target: 1,
            },
          ]
        : []),
      {
        id: 'stealth_assassin',
        title: 'Ghost of the Nebula',
        description: 'Destroy an enemy ship with a Stealth Corvette OR deal >= 75 damage via stealth/torpedo ambushes.',
        bonusPoints: 38,
        target: 75,
      },
      {
        id: 'convoy_lifeline',
        title: 'Unbroken Lifeline',
        description: 'Deliver at least 1 escorted fuel convoy to an owned Shipyard and finish with 0 adrift ships.',
        bonusPoints: 38,
        target: 1,
      },
      {
        id: 'ew_dominance',
        title: 'Spectrum Supremacy',
        description: 'Unmask >= 2 hidden enemy contacts via active ping_radar OR intercept >= 25 torpedo power.',
        bonusPoints: 38,
        target: 2,
      },
      ...(relayOrGateCount >= 2
        ? [
            {
              id: 'relay_network',
              title: 'Starlane Network',
              description: 'Control at least 2 Sensor Relays or Jump Gates at match end.',
              bonusPoints: 38,
              target: 2,
            },
          ]
        : []),
      {
        id: 'iron_armada',
        title: 'Shipyard Ascendancy',
        description: 'Commission at least 1 new warship at an orbital Shipyard and finish with >= 4 surviving ships.',
        bonusPoints: 38,
        target: 4,
      },
    ]
    if (!anyCarrier && pool.length === 0) {
      assigned[f.id] = {
        id: 'iron_armada',
        title: 'Shipyard Ascendancy',
        description: 'Commission at least 1 new warship at an orbital Shipyard and finish with >= 4 surviving ships.',
        bonusPoints: 38,
        target: 4,
      }
    } else {
      assigned[f.id] = { ...pool[(baseIdx + idx * 2) % pool.length] }
    }
  })
  return assigned
}

function evaluateFleetSecretObjective(state, factionId) {
  const fac = state.factions[factionId]
  const obj = fac.secretObjective
  if (!obj) return null
  const aliveShips = Object.values(state.ships).filter((u) => u.alive && u.factionId === factionId)
  const adriftCount = aliveShips.filter((u) => u.fuel <= 0).length
  const ownedRelaysGates = Object.values(state.sectors).filter(
    (s) => s.owner === factionId && (s.type === 'sensor_relay' || s.type === 'jump_gate'),
  ).length

  let progress = 0
  let completed = false
  if (obj.id === 'carrier_slayer') {
    progress = fac.stats.carriersDestroyed || (fac.stats.shipsDestroyed >= 2 ? 1 : 0)
    completed = fac.stats.carriersDestroyed >= 1 || fac.stats.shipsDestroyed >= 2
  } else if (obj.id === 'stealth_assassin') {
    progress = fac.stats.stealthKills >= 1 ? 75 : fac.stats.stealthDamage
    completed = fac.stats.stealthKills >= 1 || fac.stats.stealthDamage >= 75
  } else if (obj.id === 'convoy_lifeline') {
    progress = adriftCount === 0 ? fac.stats.escortedConvoysDelivered : 0
    completed = fac.stats.escortedConvoysDelivered >= 1 && adriftCount === 0
  } else if (obj.id === 'ew_dominance') {
    progress = Math.max(fac.stats.pingsRevealed, fac.stats.torpedoesIntercepted >= 25 ? 2 : 0)
    completed = fac.stats.pingsRevealed >= 2 || fac.stats.torpedoesIntercepted >= 25
  } else if (obj.id === 'relay_network') {
    progress = ownedRelaysGates
    completed = ownedRelaysGates >= 2
  } else if (obj.id === 'iron_armada') {
    progress = fac.stats.shipsBuilt >= 1 ? aliveShips.length : 0
    completed = fac.stats.shipsBuilt >= 1 && aliveShips.length >= 4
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

function activateFleetCrisis(state, outEvents) {
  const def = FLEET_CRISIS_CATALOG[state.crisisPlanIndex % FLEET_CRISIS_CATALOG.length]
  const crisis = {
    id: def.id,
    title: def.title,
    description: def.description,
    startTick: state.tick,
    endTick: Math.min(state.maxTicks - 1, state.tick + def.duration),
    targetSectorId: null,
    salvageProgress: {},
    salvagedBy: null,
  }
  if (def.id === 'derelict_dreadnought_salvage') {
    const central = Object.values(state.sectors)
      .filter((s) => s.type !== 'shipyard')
      .sort((a, b) => b.strategicValue - a.strategicValue || a.id.localeCompare(b.id))[0]
    crisis.targetSectorId = central ? central.id : Object.keys(state.sectors)[0]
    for (const fid of Object.keys(state.factions)) crisis.salvageProgress[fid] = 0
  }
  state.activeCrisis = crisis
  state.crisisTriggered = true
  const ev = {
    type: 'crisis_start',
    crisisId: crisis.id,
    title: crisis.title,
    sectorId: crisis.targetSectorId,
    visibility: 'all',
    summary: `CRISIS — ${crisis.title}: ${crisis.description}`,
  }
  outEvents.push(ev)
  pushEvent(state, ev)
}

function resolveFleetCrisis(state, outEvents) {
  if (!state.activeCrisis) return
  const ended = state.activeCrisis
  state.activeCrisis = null
  state.crisisHistory.push({ id: ended.id, title: ended.title, startTick: ended.startTick, endTick: state.tick })
  const ev = {
    type: 'crisis_end',
    crisisId: ended.id,
    title: ended.title,
    visibility: 'all',
    summary: `Crisis subsided: ${ended.title} has concluded.`,
  }
  outEvents.push(ev)
  pushEvent(state, ev)
}

function computeTotalFuelInWorld(state) {
  let total = 0
  for (const f of Object.values(state.factions)) total += f.resources.fuel
  for (const s of Object.values(state.sectors)) total += s.fuelReserve
  for (const u of Object.values(state.ships)) {
    if (u.alive) total += u.fuel + u.cargoFuel
  }
  return total
}

function getShipEmission(state, ship) {
  const cls = SHIP_CLASSES[ship.shipClass]
  const sec = state.sectors[ship.sectorId]
  const terrain = SECTOR_TYPES[sec.type]
  let em = 3 - cls.stealthRating
  if (ship.silent) em -= 3
  if (terrain.stealthBonus) em -= terrain.stealthBonus
  if (ship.pingingTicks > 0) em += 5
  if (ship.firingTicks > 0) em += 3
  if (ship.jamTargetSector) em += 3
  return em
}

function getJammingInSector(state, sectorId, observerFactionId) {
  let enemyJam = 0
  let allyJam = 0
  for (const j of state.activeJammers) {
    let strength = 0
    if (j.targetSector === sectorId) strength = j.strength
    else if (j.coneSectors.includes(sectorId)) strength = Math.max(1, j.strength - 1)
    if (strength <= 0) continue
    if (areCoalitionAllies(state, observerFactionId, j.factionId)) {
      allyJam = Math.max(allyJam, Math.floor(strength / 2))
    } else {
      enemyJam = Math.max(enemyJam, strength)
    }
  }
  return Math.max(enemyJam, allyJam)
}

function hasRelayCounterJam(state, observerFactionId, sectorId) {
  for (const sec of Object.values(state.sectors)) {
    if (sec.type === 'sensor_relay' && sec.owner && areCoalitionAllies(state, observerFactionId, sec.owner)) {
      const d = state.distances[sec.id]?.[sectorId] ?? 99
      if (d <= 2) return 1
    }
  }
  return 0
}

function passiveSensorPowerOnSector(state, observerFactionId, sectorId) {
  // Solar EMP Blackout blinds all passive sensors! Only active ping_radar works!
  if (state.activeCrisis?.id === 'solar_emp_blackout') return 0
  let best = 0
  const sensorUpgrade = state.factions[observerFactionId]?.upgrades?.advanced_sensors || 0
  for (const u of Object.values(state.ships)) {
    if (!u.alive || !areCoalitionAllies(state, observerFactionId, u.factionId)) continue
    const cls = SHIP_CLASSES[u.shipClass]
    const uSec = state.sectors[u.sectorId]
    const nebulaMod = uSec.type === 'nebula' && u.pingingTicks <= 0 ? -1 : 0
    const effRange = Math.max(0, cls.sensorRange + nebulaMod)
    const d = state.distances[u.sectorId]?.[sectorId] ?? 99
    if (d <= effRange) {
      let power = (effRange - d + 1) * 2
      if (u.silent) power = Math.max(1, power - 1)
      if (u.pingingTicks > 0) power += 2
      if (u.factionId === observerFactionId) {
        power += sensorUpgrade
      } else {
        const mutual = Math.min(state.trust[observerFactionId]?.[u.factionId] ?? 0, state.trust[u.factionId]?.[observerFactionId] ?? 0)
        if (mutual >= 25) power += 1
      }
      if (power > best) best = power
    }
  }
  for (const sec of Object.values(state.sectors)) {
    if (sec.type === 'sensor_relay' && sec.owner && areCoalitionAllies(state, observerFactionId, sec.owner)) {
      const d = state.distances[sec.id]?.[sectorId] ?? 99
      if (d <= 2) {
        const power = (2 - d + 1) * 2 + 1 + (sec.owner === observerFactionId ? sensorUpgrade : 0)
        if (power > best) best = power
      }
    }
  }
  if (best <= 0) return 0
  const jam = getJammingInSector(state, sectorId, observerFactionId)
  const counterJam = hasRelayCounterJam(state, observerFactionId, sectorId)
  return Math.max(0, best - Math.max(0, jam - counterJam))
}

function isSectorSensed(state, observerFactionId, sectorId) {
  const sec = state.sectors[sectorId]
  if (sec.owner && areCoalitionAllies(state, observerFactionId, sec.owner)) return true
  if (state.activePings.some((p) => areCoalitionAllies(state, observerFactionId, p.factionId) && p.sectors.includes(sectorId))) {
    return true
  }
  return passiveSensorPowerOnSector(state, observerFactionId, sectorId) > 0
}

export function canFactionDetect(state, observerFactionId, targetShip) {
  if (!targetShip || !targetShip.alive) return false
  if (targetShip.factionId === observerFactionId) return true
  if (areCoalitionAllies(state, observerFactionId, targetShip.factionId)) return true

  // Explicit active-ping reveal (shared across coalition!)
  for (const [fid, rem] of Object.entries(targetShip.revealedTo || {})) {
    if (rem > 0 && areCoalitionAllies(state, observerFactionId, fid)) {
      const jam = getJammingInSector(state, targetShip.sectorId, observerFactionId)
      if (jam < 4) return true
    }
  }

  const sensorPower = passiveSensorPowerOnSector(state, observerFactionId, targetShip.sectorId)
  if (sensorPower <= 0) return false
  const emission = getShipEmission(state, targetShip)
  return sensorPower + emission >= 4
}

function jumpFuelCost(state, ship, fromSectorId, toSectorId) {
  const cls = SHIP_CLASSES[ship.shipClass]
  const fromSec = state.sectors[fromSectorId]
  const toSec = state.sectors[toSectorId]
  const driveLvl = state.factions[ship.factionId]?.upgrades?.efficient_drives || 0
  let cost = cls.jumpFuel
  // Leaving a jump gate saves 1 fuel; leaving a gravity well costs +2 fuel (waived at efficient_drives Lv2)
  if (fromSec.type === 'jump_gate') cost -= 1
  if (fromSec.type === 'gravity_well' && driveLvl < 2) cost += 2
  // Entering a nebula costs +1 fuel unless stealth corvette or efficient_drives Lv2
  if (toSec.type === 'nebula' && ship.shipClass !== 'stealth_corvette' && driveLvl < 2) cost += 1
  // Silent cold-thruster burn costs +1 fuel unless stealth corvette
  if (ship.silent && ship.shipClass !== 'stealth_corvette') cost += 1
  if (driveLvl >= 1 && cost >= 3) cost -= 1
  if (state.activeCrisis?.id === 'antimatter_fuel_surge') cost -= 1
  return Math.max(1, cost)
}

function computeJamConeSectors(state, originSectorId, targetSectorId) {
  const target = state.sectors[targetSectorId]
  if (!target) return []
  if (originSectorId === targetSectorId) return []
  const dOrigin = state.distances[originSectorId] || {}
  const targetDist = dOrigin[targetSectorId] ?? 1
  // Directional cone: neighbors of target that are strictly further from the jammer
  return target.neighbors.filter((nid) => (dOrigin[nid] ?? 0) > targetDist)
}

function pushEvent(state, evt) {
  state.tickEvents.push({ tick: state.tick, ...evt })
}

// ---------------------------------------------------------------------------
// Core Contract Exports
// ---------------------------------------------------------------------------

export function createWorld(worldSpec, seed = 42) {
  const worldSeed = ((Number(seed) || 1) ^ hashString(worldSpec.id)) >>> 0
  const rng = makeRng(worldSeed)
  const sectors = {}
  for (const s of worldSpec.sectors) {
    const tInfo = SECTOR_TYPES[s.type]
    const initialReserve =
      s.type === 'fuel_depot' ? 50 : s.type === 'shipyard' ? 24 : s.type === 'jump_gate' ? 10 : 0
    sectors[s.id] = {
      id: s.id,
      name: s.name,
      type: s.type,
      x: s.x,
      y: s.y,
      neighbors: [...s.neighbors],
      owner: s.initialOwner || null,
      strategicValue: s.strategicValue ?? tInfo.controlVp,
      isConvoyOrigin: Boolean(s.isConvoyOrigin),
      isConvoyDest: Boolean(s.isConvoyDest),
      fuelReserve: initialReserve,
      maxFuelReserve: tInfo.maxFuelReserve,
      buildCooldown: 0,
    }
  }

  const factions = {}
  const ships = {}
  let shipCounter = 1
  const secretObjectives = assignFleetSecretObjectives(worldSpec, worldSeed)
  const trust = {}
  for (const fa of worldSpec.factions) {
    trust[fa.id] = {}
    for (const fb of worldSpec.factions) {
      if (fa.id !== fb.id) trust[fa.id][fb.id] = 0
    }
  }

  for (const f of worldSpec.factions) {
    factions[f.id] = {
      id: f.id,
      name: f.name,
      style: f.style || 'balanced',
      personality: f.personality || '',
      resources: {
        fuel: Math.round(f.startingResources?.fuel ?? 60),
        alloys: Math.round(f.startingResources?.alloys ?? 75),
        intel: Math.round(f.startingResources?.intel ?? 10),
      },
      upgrades: {
        advanced_sensors: 0,
        overcharged_torpedoes: 0,
        efficient_drives: 0,
        reinforced_hulls: 0,
      },
      secretObjective: secretObjectives[f.id],
      lastMessageTrustTick: {},
      mailbox: [],
      stats: {
        combatVp: 0,
        damageDealt: 0,
        controlVp: 0,
        convoyVp: 0,
        interdictionVp: 0,
        ewVp: 0,
        crisisVp: 0,
        shipsDestroyed: 0,
        shipsLost: 0,
        shipsBuilt: 0,
        carriersDestroyed: 0,
        stealthKills: 0,
        stealthDamage: 0,
        convoysDelivered: 0,
        escortedConvoysDelivered: 0,
        pingsRevealed: 0,
        torpedoesIntercepted: 0,
        coalitionAssists: 0,
      },
      coalitionOffers: {},
    }

    for (const sp of f.fleet) {
      const cls = SHIP_CLASSES[sp.shipClass]
      if (!cls) throw new Error(`Unknown shipClass ${sp.shipClass}`)
      const id = `${f.id.slice(0, 3)}-${cls.id.slice(0, 3)}-${String(shipCounter++).padStart(2, '0')}`
      const initFuel = Math.max(4, Math.min(cls.maxFuel, Math.round(cls.maxFuel * (sp.fuelRatio ?? 0.85))))
      const initCargo = Math.max(0, Math.min(cls.cargoFuel, Math.round(cls.cargoFuel * (sp.cargoRatio ?? 0))))
      const startSec = sectors[sp.sectorId]
      ships[id] = {
        id,
        name: `${cls.label} ${id.toUpperCase()}`,
        factionId: f.id,
        shipClass: sp.shipClass,
        sectorId: sp.sectorId,
        hp: cls.maxHp,
        maxHp: cls.maxHp,
        fuel: initFuel,
        maxFuel: cls.maxFuel,
        cargoFuel: initCargo,
        maxCargoFuel: cls.cargoFuel,
        cargoOriginSector: initCargo >= 15 && startSec?.isConvoyOrigin ? sp.sectorId : null,
        silent: Boolean(sp.silent),
        pingingTicks: 0,
        firingTicks: 0,
        jamTargetSector: null,
        escortTargetId: null,
        revealedTo: {},
        actedThisTick: false,
        alive: true,
      }
    }
  }

  const state = {
    worldId: worldSpec.id,
    worldSpec,
    seed: worldSeed,
    rng,
    tick: 0,
    maxTicks: worldSpec.maxTicks,
    sectors,
    distances: computeDistanceMatrix(worldSpec.sectors),
    factions,
    ships,
    nextShipSeq: shipCounter,
    pendingTorpedoes: [],
    activeJammers: [],
    activePings: [],
    coalitions: {},
    trust,
    activeCrisis: null,
    crisisTriggered: false,
    crisisTriggerTick: Math.max(8, Math.floor(worldSpec.maxTicks * 0.35)),
    crisisPlanIndex: Math.abs(hashString(`${worldSpec.id}:${seed}:crisis`)) % FLEET_CRISIS_CATALOG.length,
    crisisHistory: [],
    tickEvents: [],
    recentEvents: [],
    fuelLedger: {
      initialTotal: 0,
      refined: 0,
      burnedJump: 0,
      burnedCombat: 0,
      spentBuild: 0,
      lostOnDestruction: 0,
    },
  }
  state.fuelLedger.initialTotal = computeTotalFuelInWorld(state)
  return state
}

function computeFactionScore(state, factionId) {
  const f = state.factions[factionId]
  const w = state.worldSpec.scoringWeights || { combat: 1, control: 1, logistics: 1, ew: 1 }
  const aliveShips = Object.values(state.ships).filter((u) => u.alive && u.factionId === factionId)
  const fleetValue = aliveShips.reduce((acc, u) => acc + SHIP_CLASSES[u.shipClass].vpValue * (0.4 + 0.6 * (u.hp / u.maxHp)), 0)
  const fleetFuel = aliveShips.reduce((acc, u) => acc + u.fuel + u.cargoFuel, 0) + f.resources.fuel

  const combat = f.stats.combatVp + f.stats.damageDealt * 0.12
  const control = f.stats.controlVp
  const logistics = f.stats.convoyVp + f.stats.interdictionVp + Math.min(35, fleetFuel * 0.08)
  const ew = f.stats.ewVp + f.resources.intel * 0.25
  const survival = fleetValue * 0.45
  const secretEval = evaluateFleetSecretObjective(state, factionId)
  const secretBonus = secretEval?.completed ? secretEval.bonusPoints : 0
  const upgradeLevels = Object.values(f.upgrades || {}).reduce((s, v) => s + v, 0)
  const crisisVp = f.stats.crisisVp || 0

  const total =
    combat * (w.combat ?? 1) +
    control * (w.control ?? 1) +
    logistics * (w.logistics ?? 1) +
    ew * (w.ew ?? 1) +
    survival +
    secretBonus +
    crisisVp +
    upgradeLevels * 8
  return {
    total: Number(total.toFixed(2)),
    breakdown: {
      combat: Number(combat.toFixed(2)),
      control: Number(control.toFixed(2)),
      logistics: Number(logistics.toFixed(2)),
      ew: Number(ew.toFixed(2)),
      survival: Number(survival.toFixed(2)),
      secretBonus,
      crisisVp,
      upgradeBonus: upgradeLevels * 8,
    },
    secretEval,
    upgradeLevels,
    shipsAlive: aliveShips.length,
    fuelRemaining: fleetFuel,
  }
}

function rawPassiveSignalOnSector(state, observerFactionId, sectorId) {
  if (state.activeCrisis?.id === 'solar_emp_blackout') return 0
  let best = 0
  const sensorUpgrade = state.factions[observerFactionId]?.upgrades?.advanced_sensors || 0
  for (const u of Object.values(state.ships)) {
    if (!u.alive || !areCoalitionAllies(state, observerFactionId, u.factionId)) continue
    const cls = SHIP_CLASSES[u.shipClass]
    const uSec = state.sectors[u.sectorId]
    const nebulaMod = uSec.type === 'nebula' && u.pingingTicks <= 0 ? -1 : 0
    const effRange = Math.max(0, cls.sensorRange + nebulaMod)
    const d = state.distances[u.sectorId]?.[sectorId] ?? 99
    if (d <= effRange) {
      let power = (effRange - d + 1) * 2
      if (u.silent) power = Math.max(1, power - 1)
      if (u.pingingTicks > 0) power += 2
      if (u.factionId === observerFactionId) {
        power += sensorUpgrade
      } else {
        const mutual = Math.min(
          state.trust[observerFactionId]?.[u.factionId] ?? 0,
          state.trust[u.factionId]?.[observerFactionId] ?? 0,
        )
        if (mutual >= 25) power += 1
      }
      if (power > best) best = power
    }
  }
  for (const sec of Object.values(state.sectors)) {
    if (sec.type === 'sensor_relay' && sec.owner && areCoalitionAllies(state, observerFactionId, sec.owner)) {
      const d = state.distances[sec.id]?.[sectorId] ?? 99
      if (d <= 2) {
        const power = (2 - d + 1) * 2 + 1 + (sec.owner === observerFactionId ? sensorUpgrade : 0)
        if (power > best) best = power
      }
    }
  }
  return best
}

function minFuelDijkstra(state, ship, startSectorId) {
  const fuelDist = { [startSectorId]: 0 }
  const firstHop = { [startSectorId]: null }
  const visited = new Set()

  while (true) {
    let best = null
    let bestCost = Infinity
    for (const sid in fuelDist) {
      if (!visited.has(sid) && fuelDist[sid] < bestCost) {
        best = sid
        bestCost = fuelDist[sid]
      }
    }
    if (!best) break
    visited.add(best)
    const sec = state.sectors[best]
    for (const nb of sec.neighbors) {
      const stepCost = jumpFuelCost(state, ship, best, nb)
      const nc = bestCost + stepCost
      if (nc < (fuelDist[nb] ?? Infinity)) {
        fuelDist[nb] = nc
        firstHop[nb] = firstHop[best] || nb
      }
    }
  }
  return { fuelDist, firstHop }
}

function computeSensorSuite(state, factionId, ownShips, visibleEnemies) {
  const fac = state.factions[factionId]
  const empBlackout = state.activeCrisis?.id === 'solar_emp_blackout'
  const torpLvl = fac.upgrades?.overcharged_torpedoes || 0
  const antimatterMult = state.activeCrisis?.id === 'antimatter_fuel_surge' ? 1.15 : 1.0

  // 1. Signal-Processing Radar SNR Table for every occupied or adjacent sector (ZERO hidden enemy leakage!)
  const snrSectorIds = new Set()
  for (const u of ownShips) {
    snrSectorIds.add(u.sectorId)
    for (const nb of state.sectors[u.sectorId]?.neighbors || []) snrSectorIds.add(nb)
  }
  const activePingSectors = new Set()
  for (const p of state.activePings) {
    if (areCoalitionAllies(state, factionId, p.factionId)) {
      for (const sid of p.sectors) activePingSectors.add(sid)
    }
  }

  const snrTable = {}
  for (const secId of [...snrSectorIds].sort()) {
    const sec = state.sectors[secId]
    const terrain = SECTOR_TYPES[sec.type]
    const rawSignal = rawPassiveSignalOnSector(state, factionId, secId)
    const effectiveSignal = passiveSensorPowerOnSector(state, factionId, secId)
    const jammingNoise = getJammingInSector(state, secId, factionId)
    const relayCounterJam = hasRelayCounterJam(state, factionId, secId)
    const nebulaAttenuation = terrain.stealthBonus || 0
    const effectiveNoise = Math.max(0, jammingNoise - relayCounterJam) + nebulaAttenuation
    const snrLinear = Number(((effectiveSignal + 0.5) / Math.max(1, 1 + effectiveNoise)).toFixed(3))
    const snrDb = Number((10 * Math.log10(Math.max(0.05, snrLinear))).toFixed(2))
    const activePinged = activePingSectors.has(secId)

    // Passive detection capability against standard ship profiles (pure signal math, no enemy state read)
    const canPassivelyDetectCruiser = !empBlackout && effectiveSignal > 0 && effectiveSignal + (3 - nebulaAttenuation) >= 4
    const canPassivelyDetectSilentCorvette =
      !empBlackout && effectiveSignal > 0 && effectiveSignal + (-4 - nebulaAttenuation) >= 4
    const activePingClearsJam = jammingNoise < 4
    const pingRecommended =
      activePingClearsJam &&
      !activePinged &&
      (empBlackout || effectiveNoise >= 3 || (sec.type === 'nebula' && effectiveSignal < 6) || effectiveSignal <= 2)

    snrTable[secId] = {
      sectorId: secId,
      sectorType: sec.type,
      rawSignal,
      effectiveSignal,
      jammingNoise,
      relayCounterJam,
      nebulaAttenuation,
      effectiveNoise,
      snrLinear,
      snrDb,
      blindedByEmp: empBlackout,
      activePinged,
      activePingClearsJam,
      canPassivelyDetectCruiser,
      canPassivelyDetectSilentCorvette,
      pingRecommended,
    }
  }

  // 2. Torpedo Intercept Kinematics & PD-Saturation Thresholds (strictly against visibleEnemies!)
  const visibleEnemiesBySector = {}
  for (const e of visibleEnemies) {
    if (!visibleEnemiesBySector[e.sectorId]) visibleEnemiesBySector[e.sectorId] = []
    visibleEnemiesBySector[e.sectorId].push(e)
  }

  const salvoInterceptProb = []
  const targetSalvoSummary = {}

  for (const e of visibleEnemies) {
    const tSec = state.sectors[e.sectorId]
    const tTerrain = SECTOR_TYPES[tSec.type]
    const tCls = SHIP_CLASSES[e.shipClass]
    const baseTargetPd = tCls.pointDefense * (e.fuelStatus === 'adrift' ? 0.6 : 1.0)

    // Estimate escort & carrier PD aura strictly from VISIBLE enemy ships in e.sectorId
    let escortAuraPd = 0
    const coLocated = visibleEnemiesBySector[e.sectorId] || []
    for (const peer of coLocated) {
      if (peer.id === e.id || peer.factionId !== e.factionId) continue
      const pCls = SHIP_CLASSES[peer.shipClass]
      if (peer.shipClass === 'carrier') {
        escortAuraPd += pCls.pointDefense * 0.25
      } else if (
        peer.shipClass === 'frigate' &&
        (e.shipClass === 'carrier' || e.shipClass === 'tanker' || e.shipClass === 'cruiser')
      ) {
        // Conservative upper-bound escort PD projection for visible frigate picket guarding a VIP
        escortAuraPd += pCls.pointDefense * 0.65
      }
    }
    const estimatedTargetPd = Number(((baseTargetPd + escortAuraPd) * (1 + tTerrain.pdBonus)).toFixed(2))
    const pdInterceptCapacity = Math.round(estimatedTargetPd * 0.55)
    const pdSaturationThreshold = pdInterceptCapacity + 1

    const dreadDef =
      state.activeCrisis?.id === 'derelict_dreadnought_salvage' && state.activeCrisis.targetSectorId === e.sectorId ? 0.1 : 0

    let maxSingleHitProb = 0
    let coordinatedSalvoPower = 0
    let combinedExpectedDamage = 0
    let penetratingShips = 0

    for (const u of ownShips) {
      const dist = state.distances[u.sectorId]?.[e.sectorId] ?? 99
      const uCls = SHIP_CLASSES[u.shipClass]
      if (dist > 1 || (dist === 1 && uCls.torpedoSalvo <= 0)) continue

      const jamInTarget = getJammingInSector(state, e.sectorId, factionId)
      const jamDegraded = jamInTarget > 0 && !e.revealedByPing
      const jamPenalty = jamDegraded ? 0.75 : 1.0
      const wasAmbush = u.silent && u.shipClass === 'stealth_corvette'
      const ambushMult = wasAmbush ? 1.5 : 1.0
      const grudgeMult = 1 + fleetGrudgeBonus(state, factionId, e.factionId)

      const salvoPower =
        uCls.torpedoSalvo > 0
          ? Math.max(1, Math.round(uCls.torpedoSalvo * ambushMult * jamPenalty * (1 + torpLvl * 0.15) * antimatterMult * grudgeMult))
          : 0
      const interceptedPower = Math.min(salvoPower, pdInterceptCapacity)
      const penetratingPower = Math.max(0, salvoPower - interceptedPower)
      const hitProbability = salvoPower > 0 ? Number((penetratingPower / salvoPower).toFixed(3)) : 0
      const interceptProbability = Number((1 - hitProbability).toFixed(3))
      const adriftMult = e.fuelStatus === 'adrift' ? 1.25 : 1.0

      const expectedTorpedoDamage =
        penetratingPower > 0 ? Math.max(1, Math.round(penetratingPower * adriftMult * (1 - tTerrain.hullDefense))) : 0
      const expectedGunDamage =
        dist === 0 && uCls.firepower > 0
          ? Math.max(
              1,
              Math.round(
                uCls.firepower *
                  (wasAmbush ? 1.35 : 1.0) *
                  adriftMult *
                  (1 + torpLvl * 0.1) *
                  antimatterMult *
                  grudgeMult *
                  (1 - tTerrain.hullDefense - dreadDef),
              ),
            )
          : 0
      const totalExpectedDamage = expectedGunDamage + expectedTorpedoDamage
      const saturatesPd = salvoPower > pdInterceptCapacity

      if (hitProbability > maxSingleHitProb) maxSingleHitProb = hitProbability
      coordinatedSalvoPower += salvoPower
      combinedExpectedDamage += totalExpectedDamage
      if (saturatesPd) penetratingShips++

      salvoInterceptProb.push({
        attackerId: u.id,
        attackerClass: u.shipClass,
        targetId: e.id,
        targetClass: e.shipClass,
        targetSectorId: e.sectorId,
        distance: dist,
        salvoPower,
        estimatedTargetPd,
        escortAuraPd: Number(escortAuraPd.toFixed(2)),
        pdInterceptCapacity,
        pdSaturationThreshold,
        interceptedPower,
        penetratingPower,
        hitProbability,
        interceptProbability,
        expectedGunDamage,
        expectedTorpedoDamage,
        totalExpectedDamage,
        saturatesPd,
        jamDegraded,
      })
    }

    targetSalvoSummary[e.id] = {
      targetId: e.id,
      sectorId: e.sectorId,
      pdInterceptCapacity,
      pdSaturationThreshold,
      maxSingleHitProb,
      coordinatedSalvoPower,
      combinedExpectedDamage,
      penetratingShips,
    }
  }
  salvoInterceptProb.sort(
    (a, b) =>
      b.totalExpectedDamage - a.totalExpectedDamage ||
      b.hitProbability - a.hitProbability ||
      a.attackerId.localeCompare(b.attackerId) ||
      a.targetId.localeCompare(b.targetId),
  )

  // 3. Fuel Reachability & Minimum Fuel-to-Depot Return Margin per Squadron/Ship
  const ownRefuelSectors = Object.values(state.sectors)
    .filter(
      (s) =>
        (s.type === 'fuel_depot' || s.type === 'shipyard') &&
        s.owner &&
        areCoalitionAllies(state, factionId, s.owner),
    )
    .map((s) => s.id)
  const anyRefuelSectors = Object.values(state.sectors)
    .filter(
      (s) =>
        (s.type === 'fuel_depot' || (s.type === 'shipyard' && s.owner === factionId)) &&
        (!s.owner || areCoalitionAllies(state, factionId, s.owner)),
    )
    .map((s) => s.id)
  const loadedTankers = ownShips.filter((t) => t.shipClass === 'tanker' && t.cargoFuel >= 8)

  const fuelReachability = {}
  const criticalShips = []
  const strandedShips = []
  let marginSum = 0

  for (const u of ownShips) {
    const rawShip = state.ships[u.id]
    const { fuelDist, firstHop } = minFuelDijkstra(state, rawShip, u.sectorId)

    let minFuelToOwnDepot = Infinity
    let nearestOwnDepotId = null
    for (const sid of ownRefuelSectors) {
      const c = fuelDist[sid]
      if (c !== undefined && c < minFuelToOwnDepot) {
        minFuelToOwnDepot = c
        nearestOwnDepotId = sid
      }
    }

    let minFuelToDepot = Infinity
    let nearestDepotId = null
    for (const sid of anyRefuelSectors) {
      const c = fuelDist[sid]
      if (c !== undefined && c < minFuelToDepot) {
        minFuelToDepot = c
        nearestDepotId = sid
      }
    }

    let minFuelToTanker = Infinity
    let nearestTankerSectorId = null
    for (const t of loadedTankers) {
      if (t.id === u.id) continue
      const c = fuelDist[t.sectorId]
      if (c !== undefined && c < minFuelToTanker) {
        minFuelToTanker = c
        nearestTankerSectorId = t.sectorId
      }
    }

    const bestDepotCost = Number.isFinite(minFuelToDepot) ? minFuelToDepot : 99
    const bestOwnDepotCost = Number.isFinite(minFuelToOwnDepot) ? minFuelToOwnDepot : 99
    const bestTankerCost = Number.isFinite(minFuelToTanker) ? minFuelToTanker : 99
    const minFuelToRefuel = Math.min(bestDepotCost, bestTankerCost)
    const returnMargin = u.fuel - minFuelToRefuel
    const criticalFuel = returnMargin <= u.jumpFuel + 1
    const stranded = returnMargin < 0

    // Compute exact round-trip safe neighbors (jumping out leaves enough fuel to return to a depot!)
    const roundTripSafeNeighbors = []
    const neighborJumpCosts = {}
    const curSec = state.sectors[u.sectorId]
    for (const nb of curSec.neighbors) {
      const outCost = jumpFuelCost(state, rawShip, u.sectorId, nb)
      neighborJumpCosts[nb] = outCost
      if (u.fuel < outCost) continue
      const { fuelDist: backDist } = minFuelDijkstra(state, rawShip, nb)
      let minBack = Infinity
      for (const sid of anyRefuelSectors) {
        if (backDist[sid] !== undefined && backDist[sid] < minBack) minBack = backDist[sid]
      }
      for (const t of loadedTankers) {
        if (t.id !== u.id && backDist[t.sectorId] !== undefined && backDist[t.sectorId] < minBack) {
          minBack = backDist[t.sectorId]
        }
      }
      if (!Number.isFinite(minBack) || u.fuel - outCost >= minBack) {
        roundTripSafeNeighbors.push(nb)
      }
    }

    const bestGoal = bestDepotCost <= bestTankerCost ? nearestDepotId : nearestTankerSectorId
    const nextHopToDepot = bestGoal ? firstHop[bestGoal] || null : null

    if (criticalFuel) criticalShips.push(u.id)
    if (stranded) strandedShips.push(u.id)
    marginSum += returnMargin

    fuelReachability[u.id] = {
      shipId: u.id,
      shipClass: u.shipClass,
      sectorId: u.sectorId,
      fuel: u.fuel,
      maxFuel: u.maxFuel,
      nearestOwnDepotId,
      minFuelToOwnDepot: bestOwnDepotCost,
      nearestDepotId,
      minFuelToDepot: bestDepotCost,
      nearestTankerSectorId,
      minFuelToTanker: bestTankerCost,
      minFuelToRefuel,
      returnMargin,
      nextHopToDepot,
      roundTripSafeNeighbors,
      neighborJumpCosts,
      criticalFuel,
      stranded,
    }
  }

  return {
    snrTable,
    salvoInterceptProb,
    targetSalvoSummary,
    fuelReachability,
    fleetFuelSummary: {
      criticalShips,
      strandedShips,
      avgReturnMargin: ownShips.length > 0 ? Number((marginSum / ownShips.length).toFixed(2)) : 0,
    },
  }
}

export function observeFaction(state, factionId) {
  const fac = state.factions[factionId]
  if (!fac) throw new Error(`Unknown faction: ${factionId}`)

  const ownShips = []
  const visibleEnemies = []
  const visibleAllies = []
  const visibleEnemiesBySector = {}

  for (const u of Object.values(state.ships)) {
    if (!u.alive) continue
    const cls = SHIP_CLASSES[u.shipClass]
    if (u.factionId === factionId) {
      ownShips.push({
        id: u.id,
        name: u.name,
        shipClass: u.shipClass,
        sectorId: u.sectorId,
        hp: u.hp,
        maxHp: u.maxHp,
        fuel: u.fuel,
        maxFuel: u.maxFuel,
        adrift: u.fuel <= 0,
        cargoFuel: u.cargoFuel,
        maxCargoFuel: u.maxCargoFuel,
        cargoOriginSector: u.cargoOriginSector,
        silent: u.silent,
        pinging: u.pingingTicks > 0,
        jamming: u.jamTargetSector,
        escortTargetId: u.escortTargetId,
        firepower: cls.firepower,
        torpedoSalvo: cls.torpedoSalvo,
        pointDefense: cls.pointDefense,
        sensorRange: cls.sensorRange,
        jumpFuel: cls.jumpFuel,
        emission: getShipEmission(state, u),
      })
    } else if (areCoalitionAllies(state, factionId, u.factionId)) {
      visibleAllies.push({
        id: u.id,
        factionId: u.factionId,
        shipClass: u.shipClass,
        sectorId: u.sectorId,
        hp: u.hp,
        maxHp: u.maxHp,
        silent: u.silent,
      })
    } else if (canFactionDetect(state, factionId, u)) {
      visibleEnemiesBySector[u.sectorId] = (visibleEnemiesBySector[u.sectorId] || 0) + 1
      const fuelStatus = u.fuel <= 0 ? 'adrift' : u.fuel <= cls.jumpFuel * 2 ? 'low' : 'ok'
      visibleEnemies.push({
        id: u.id,
        factionId: u.factionId,
        shipClass: u.shipClass,
        sectorId: u.sectorId,
        hp: u.hp,
        maxHp: u.maxHp,
        silent: u.silent,
        pinging: u.pingingTicks > 0,
        jamming: Boolean(u.jamTargetSector),
        fuelStatus,
        hasCargo: u.cargoFuel >= 15,
        revealedByPing: (u.revealedTo[factionId] || 0) > 0,
      })
    }
  }

  const nodes = Object.values(state.sectors).map((s) => {
    const sensed = isSectorSensed(state, factionId, s.id)
    const ownCount = ownShips.filter((u) => u.sectorId === s.id).length
    return {
      id: s.id,
      name: s.name,
      type: s.type,
      x: s.x,
      y: s.y,
      neighbors: [...s.neighbors],
      strategicValue: s.strategicValue,
      isConvoyOrigin: s.isConvoyOrigin,
      isConvoyDest: s.isConvoyDest,
      sensed,
      owner: sensed || s.owner === factionId ? s.owner : 'unknown',
      fuelReserve: sensed || s.owner === factionId ? s.fuelReserve : null,
      buildCooldown: s.owner === factionId ? s.buildCooldown : null,
      jammedStrength: sensed ? getJammingInSector(state, s.id, factionId) : 0,
      ownShipCount: ownCount,
      visibleEnemyCount: visibleEnemiesBySector[s.id] || 0,
    }
  })

  // Strictly fog-of-war filtered events
  const visibleEvents = state.recentEvents
    .filter((e) => {
      if (e.visibility === 'all') return true
      if (e.factionId === factionId || e.targetFactionId === factionId) return true
      if (e.sectorId && isSectorSensed(state, factionId, e.sectorId)) return true
      return false
    })
    .slice(-14)

  const activeAllies = Object.keys(state.factions).filter(
    (other) => other !== factionId && areCoalitionAllies(state, factionId, other),
  )

  const sc = computeFactionScore(state, factionId)
  const trustView = {}
  for (const otherId of Object.keys(state.factions)) {
    if (otherId === factionId) continue
    const score = state.trust[factionId]?.[otherId] ?? 0
    const theyTrustUs = state.trust[otherId]?.[factionId] ?? 0
    const mutual = Math.min(score, theyTrustUs)
    const isAlly = areCoalitionAllies(state, factionId, otherId)
    trustView[otherId] = {
      score,
      theyTrustUs,
      stance: fleetTrustStance(score),
      coalitionIntelBonus: isAlly && mutual >= 25,
      grudgeCombatBonus: fleetGrudgeBonus(state, factionId, otherId),
    }
  }
  const activeCrisis = state.activeCrisis
    ? {
        id: state.activeCrisis.id,
        title: state.activeCrisis.title,
        description: state.activeCrisis.description,
        startTick: state.activeCrisis.startTick,
        endTick: state.activeCrisis.endTick,
        ticksRemaining: Math.max(0, state.activeCrisis.endTick - state.tick),
        targetSectorId: state.activeCrisis.targetSectorId,
        salvagedBy: state.activeCrisis.salvagedBy,
      }
    : null

  const sensorSuite = computeSensorSuite(state, factionId, ownShips, visibleEnemies)

  return {
    tick: state.tick,
    maxTicks: state.maxTicks,
    personality: fac.personality,
    objective: state.worldSpec.objective,
    resources: { ...fac.resources },
    units: ownShips,
    nodes,
    visibleEnemies,
    visibleAllies,
    mailbox: fac.mailbox.slice(-12).map((m) => ({ ...m })),
    events: visibleEvents,
    score: sc.total,
    extra: {
      sensorSuite,
      shipCosts: Object.fromEntries(
        Object.entries(SHIP_CLASSES).map(([k, v]) => [k, { alloys: v.costAlloys, fuel: v.costFuel }]),
      ),
      coalitionAllies: activeAllies,
      otherFactions: Object.keys(state.factions).filter((id) => id !== factionId),
      trust: trustView,
      secretObjective: sc.secretEval,
      activeCrisis,
      fleetUpgrades: { ...fac.upgrades },
      fleetUpgradeCosts: Object.fromEntries(
        Object.entries(FLEET_UPGRADES).map(([k, u]) => {
          const lvl = fac.upgrades[k] || 0
          return [k, lvl < u.maxLevel ? u.costs[lvl] : null]
        }),
      ),
      incomingTorpedoes: state.pendingTorpedoes
        .filter((t) => state.ships[t.targetShipId]?.factionId === factionId)
        .map((t) => ({ targetShipId: t.targetShipId, sectorId: t.sectorId, power: t.power })),
      activeJammers: state.activeJammers
        .filter((j) => j.factionId === factionId || isSectorSensed(state, factionId, j.targetSector))
        .map((j) => ({ factionId: j.factionId, targetSector: j.targetSector, strength: j.strength })),
    },
  }
}

export function applyFactionActions(state, factionId, actions = []) {
  const fac = state.factions[factionId]
  if (!fac) return { applied: 0, rejected: actions.length, events: [] }
  let applied = 0
  let rejected = 0
  const events = []

  const list = Array.isArray(actions) ? actions.slice(0, 12) : []
  for (const act of list) {
    if (!act || typeof act !== 'object' || typeof act.type !== 'string') {
      rejected++
      continue
    }
    const type = act.type
    let ok = false

    // 1. MESSAGE (Coalition Diplomacy / Intel Share / Threat)
    if (type === 'message') {
      const targetId = String(act.target || 'all')
      const text = String(act.message || '').slice(0, 280).trim()
      const kind = String(act.meta?.kind || 'diplomacy')
      if (!text) {
        rejected++
        continue
      }
      const recipients =
        targetId === 'all'
          ? Object.keys(state.factions).filter((id) => id !== factionId)
          : state.factions[targetId] && targetId !== factionId
            ? [targetId]
            : []
      if (!recipients.length) {
        rejected++
        continue
      }
      for (const rid of recipients) {
        state.factions[rid].mailbox.push({ from: factionId, text, tick: state.tick, kind })
        if (state.factions[rid].mailbox.length > 30) state.factions[rid].mailbox.shift()

        // Coalition formation via mutual offer/intel_share
        const lower = (kind + ' ' + text).toLowerCase()
        const isCoalitionIntent =
          kind === 'coalition_offer' ||
          kind === 'intel_share' ||
          kind === 'ceasefire' ||
          /\b(coalition|ally|alliance|pact|intel|truce)\b/.test(lower)
        if (isCoalitionIntent) {
          if (fac.lastMessageTrustTick[rid] !== state.tick) {
            fac.lastMessageTrustTick[rid] = state.tick
            adjustFleetTrust(state, rid, factionId, 3)
          }
          fac.coalitionOffers[rid] = state.tick
          const reciprocalTick = state.factions[rid].coalitionOffers[factionId]
          if (reciprocalTick !== undefined && state.tick - reciprocalTick <= 6) {
            const key = getCoalitionKey(factionId, rid)
            const wasActive = areCoalitionAllies(state, factionId, rid)
            state.coalitions[key] = { members: [factionId, rid], untilTick: state.tick + 8 }
            if (!wasActive) {
              fac.stats.ewVp += 3
              fac.stats.coalitionAssists += 1
              state.factions[rid].stats.ewVp += 3
              state.factions[rid].stats.coalitionAssists += 1
              adjustFleetTrust(state, factionId, rid, 20)
              adjustFleetTrust(state, rid, factionId, 20)
              const ev = {
                type: 'coalition_formed',
                factionId,
                targetFactionId: rid,
                visibility: 'all',
                summary: `${fac.name} and ${state.factions[rid].name} formed a tactical intel coalition.`,
              }
              events.push(ev)
              pushEvent(state, ev)
            }
          }
        }
      }
      ok = true
    }

    // 2. BUILD SHIP (at owned uncontested shipyard)
    else if (type === 'build_ship') {
      const secId = String(act.target || act.to || act.actorId || '')
      const shipClass = String(act.item || 'frigate')
      const sec = state.sectors[secId]
      const cls = SHIP_CLASSES[shipClass]
      const enemyPresent = Object.values(state.ships).some(
        (u) => u.alive && u.sectorId === secId && !areCoalitionAllies(state, factionId, u.factionId),
      )
      if (
        !sec ||
        sec.type !== 'shipyard' ||
        sec.owner !== factionId ||
        sec.buildCooldown > 0 ||
        enemyPresent ||
        !cls ||
        fac.resources.alloys < cls.costAlloys ||
        fac.resources.fuel < cls.costFuel
      ) {
        rejected++
        continue
      }
      fac.resources.alloys -= cls.costAlloys
      // Exact fuel conservation: costFuel moves from faction reserve into the new ship's tanks
      // (plus optional top-up from faction reserve up to 70% maxFuel)
      const desiredTank = Math.min(cls.maxFuel, Math.max(cls.costFuel, Math.round(cls.maxFuel * 0.7)))
      const fuelDrawn = Math.min(fac.resources.fuel, desiredTank)
      fac.resources.fuel -= fuelDrawn
      const buildOverhead = Math.max(0, cls.costFuel - Math.min(cls.costFuel, fuelDrawn))
      state.fuelLedger.spentBuild += buildOverhead

      const hullBonus = (fac.upgrades?.reinforced_hulls || 0) * 15
      const id = `${factionId.slice(0, 3)}-${cls.id.slice(0, 3)}-${String(state.nextShipSeq++).padStart(2, '0')}`
      state.ships[id] = {
        id,
        name: `${cls.label} ${id.toUpperCase()}`,
        factionId,
        shipClass,
        sectorId: secId,
        hp: cls.maxHp + hullBonus,
        maxHp: cls.maxHp + hullBonus,
        fuel: fuelDrawn,
        maxFuel: cls.maxFuel,
        cargoFuel: 0,
        maxCargoFuel: cls.cargoFuel,
        cargoOriginSector: null,
        silent: shipClass === 'stealth_corvette',
        pingingTicks: 0,
        firingTicks: 0,
        jamTargetSector: null,
        escortTargetId: null,
        revealedTo: {},
        actedThisTick: true,
        alive: true,
      }
      fac.stats.shipsBuilt += 1
      sec.buildCooldown = 3
      const ev = {
        type: 'ship_built',
        factionId,
        sectorId: secId,
        shipId: id,
        shipClass,
        summary: `${fac.name} commissioned ${cls.label} at ${sec.name}.`,
      }
      events.push(ev)
      pushEvent(state, ev)
      ok = true
    }

    // 2B. UPGRADE FLEET DOCTRINE (compounding mid-match tech upgrades)
    else if (type === 'upgrade_fleet') {
      const upgId = String(act.item || act.target || act.meta?.upgrade || '').trim().toLowerCase()
      const spec = FLEET_UPGRADES[upgId]
      if (!spec) {
        rejected++
        continue
      }
      const curLvl = fac.upgrades[upgId] || 0
      if (curLvl >= spec.maxLevel) {
        rejected++
        continue
      }
      const cost = spec.costs[curLvl]
      if (fac.resources.alloys < cost.alloys || fac.resources.intel < cost.intel) {
        rejected++
        continue
      }
      fac.resources.alloys -= cost.alloys
      fac.resources.intel -= cost.intel
      fac.upgrades[upgId] = curLvl + 1
      if (upgId === 'reinforced_hulls') {
        for (const u of Object.values(state.ships)) {
          if (u.alive && u.factionId === factionId) {
            u.maxHp += 15
            u.hp += 15
          }
        }
      }
      const ev = {
        type: 'fleet_upgraded',
        factionId,
        upgrade: upgId,
        level: curLvl + 1,
        summary: `${fac.name} upgraded ${spec.name} to Level ${curLvl + 1}.`,
      }
      events.push(ev)
      pushEvent(state, ev)
      ok = true
    }

    // Ship-level actions require an alive own ship that hasn't acted yet
    else {
      const ship = state.ships[String(act.actorId || '')]
      if (!ship || !ship.alive || ship.factionId !== factionId || ship.actedThisTick) {
        rejected++
        continue
      }
      const sec = state.sectors[ship.sectorId]

      // 3. JUMP
      if (type === 'jump') {
        const destId = String(act.to || act.target || '')
        if (!destId || !sec.neighbors.includes(destId)) {
          rejected++
          continue
        }
        const cost = jumpFuelCost(state, ship, ship.sectorId, destId)
        if (ship.fuel < cost) {
          rejected++
          continue
        }
        ship.fuel -= cost
        state.fuelLedger.burnedJump += cost
        const fromId = ship.sectorId
        ship.sectorId = destId
        ship.jamTargetSector = null
        ship.actedThisTick = true
        // If escorting a ship that is no longer in sector, clear escort unless moving to join them
        if (ship.escortTargetId) {
          const esc = state.ships[ship.escortTargetId]
          if (!esc || !esc.alive || esc.sectorId !== destId) ship.escortTargetId = null
        }
        const ev = {
          type: 'jump',
          factionId,
          actorId: ship.id,
          from: fromId,
          sectorId: destId,
          fuelUsed: cost,
        }
        events.push(ev)
        pushEvent(state, ev)
        ok = true
      }

      // 4. STEALTH (Silent Running toggle/set)
      else if (type === 'stealth') {
        const enable = act.meta && typeof act.meta.enable === 'boolean' ? act.meta.enable : true
        ship.silent = enable
        if (enable) {
          ship.jamTargetSector = null
          ship.pingingTicks = 0
        }
        ship.actedThisTick = true
        ok = true
      }

      // 5. PING RADAR (Active Sweep revealing stealth/nebula units within 2 hops!)
      else if (type === 'ping_radar') {
        const centerId = act.target && state.sectors[act.target] ? String(act.target) : ship.sectorId
        const dCenter = state.distances[ship.sectorId]?.[centerId] ?? 99
        if (dCenter > 2) {
          rejected++
          continue
        }
        if (ship.fuel < 1) {
          rejected++
          continue
        }
        ship.fuel -= 1
        state.fuelLedger.burnedCombat += 1
        ship.silent = false
        ship.pingingTicks = 2
        ship.actedThisTick = true

        const pingRadius = ship.shipClass === 'carrier' ? 2 : 1
        const sweptSectors = Object.keys(state.sectors).filter(
          (sid) => (state.distances[centerId]?.[sid] ?? 99) <= pingRadius,
        )
        state.activePings.push({ factionId, origin: ship.sectorId, center: centerId, sectors: sweptSectors })

        let revealedCount = 0
        const sensorLvl = fac.upgrades?.advanced_sensors || 0
        const revealDur = sensorLvl >= 2 ? 3 : 2
        const ewMult = (1 + sensorLvl * 0.2) * (state.activeCrisis?.id === 'solar_emp_blackout' ? 1.5 : 1.0)
        for (const u of Object.values(state.ships)) {
          if (!u.alive || areCoalitionAllies(state, factionId, u.factionId)) continue
          if (!sweptSectors.includes(u.sectorId)) continue
          const wasHidden = !canFactionDetect(state, factionId, u)
          u.revealedTo[factionId] = Math.max(u.revealedTo[factionId] || 0, revealDur)
          // Share ping reveals with coalition allies
          for (const allyId of Object.keys(state.factions)) {
            if (allyId !== factionId && areCoalitionAllies(state, factionId, allyId)) {
              u.revealedTo[allyId] = Math.max(u.revealedTo[allyId] || 0, revealDur)
            }
          }
          if (wasHidden) {
            revealedCount++
            fac.stats.pingsRevealed += 1
            fac.stats.ewVp += Number((3.5 * ewMult).toFixed(2))
            fac.resources.intel += 3
          }
        }
        const ev = {
          type: 'ping_radar',
          factionId,
          actorId: ship.id,
          sectorId: centerId,
          revealedCount,
          summary: `${ship.name} swept ${state.sectors[centerId].name} with active radar (${revealedCount} hidden contacts unmasked).`,
        }
        events.push(ev)
        pushEvent(state, ev)
        ok = true
      }

      // 6. JAM (Directional Electronic Jamming Cone)
      else if (type === 'jam') {
        if (ship.shipClass === 'tanker') {
          rejected++
          continue
        }
        const targetSecId = act.target && state.sectors[act.target] ? String(act.target) : ship.sectorId
        const d = state.distances[ship.sectorId]?.[targetSecId] ?? 99
        if (d > 1 || ship.fuel < 1) {
          rejected++
          continue
        }
        ship.fuel -= 1
        state.fuelLedger.burnedCombat += 1
        ship.silent = false
        ship.jamTargetSector = targetSecId
        ship.actedThisTick = true

        const strength = ship.shipClass === 'carrier' || ship.shipClass === 'cruiser' ? 4 : 3
        const coneSectors = computeJamConeSectors(state, ship.sectorId, targetSecId)
        state.activeJammers.push({
          factionId,
          actorId: ship.id,
          originSector: ship.sectorId,
          targetSector: targetSecId,
          coneSectors,
          strength,
        })
        fac.stats.ewVp += 1.2
        const ev = {
          type: 'jam',
          factionId,
          actorId: ship.id,
          sectorId: targetSecId,
          coneSectors,
          strength,
        }
        events.push(ev)
        pushEvent(state, ev)
        ok = true
      }

      // 7. ENGAGE (Direct Guns + Standoff Torpedo Salvos)
      else if (type === 'engage') {
        const rawTarget = String(act.target || '')
        let targetShip = state.ships[rawTarget]
        // Also allow targeting a sector to engage the highest-priority detected enemy there
        if (!targetShip && state.sectors[rawTarget]) {
          const candidates = Object.values(state.ships)
            .filter((u) => u.alive && u.sectorId === rawTarget && u.factionId !== factionId && canFactionDetect(state, factionId, u))
            .sort((a, b) => a.hp - b.hp)
          targetShip = candidates[0]
        }
        if (!targetShip || !targetShip.alive || targetShip.factionId === factionId) {
          rejected++
          continue
        }
        if (!canFactionDetect(state, factionId, targetShip)) {
          rejected++
          continue
        }
        const dist = state.distances[ship.sectorId]?.[targetShip.sectorId] ?? 99
        const cls = SHIP_CLASSES[ship.shipClass]
        if (dist > 1 || (dist === 1 && cls.torpedoSalvo <= 0)) {
          rejected++
          continue
        }

        // Break coalition if firing on an ally!
        if (areCoalitionAllies(state, factionId, targetShip.factionId)) {
          delete state.coalitions[getCoalitionKey(factionId, targetShip.factionId)]
          adjustFleetTrust(state, targetShip.factionId, factionId, -65)
          adjustFleetTrust(state, factionId, targetShip.factionId, -35)
          for (const oid of Object.keys(state.factions)) {
            if (oid !== factionId && oid !== targetShip.factionId) adjustFleetTrust(state, oid, factionId, -20)
          }
          const betr = {
            type: 'coalition_betrayal',
            factionId,
            targetFactionId: targetShip.factionId,
            visibility: 'all',
            summary: `${fac.name} betrayed its coalition with ${state.factions[targetShip.factionId].name}!`,
          }
          events.push(betr)
          pushEvent(state, betr)
        }

        const wasAmbush = ship.silent && ship.shipClass === 'stealth_corvette'
        if (ship.fuel >= 1) {
          ship.fuel -= 1
          state.fuelLedger.burnedCombat += 1
        }
        ship.silent = false
        ship.firingTicks = 2
        ship.actedThisTick = true

        const torpLvl = fac.upgrades?.overcharged_torpedoes || 0
        const antimatterMult = state.activeCrisis?.id === 'antimatter_fuel_surge' ? 1.15 : 1.0
        const grudgeMult = 1 + fleetGrudgeBonus(state, factionId, targetShip.factionId)

        // Same-sector direct beam/gun exchange
        const tSec = state.sectors[targetShip.sectorId]
        const tTerrain = SECTOR_TYPES[tSec.type]
        const dreadDef =
          state.activeCrisis?.id === 'derelict_dreadnought_salvage' && state.activeCrisis.targetSectorId === targetShip.sectorId
            ? 0.1
            : 0
        if (dist === 0 && cls.firepower > 0) {
          const adriftMult = targetShip.fuel <= 0 ? 1.25 : 1.0
          const ambushMult = wasAmbush ? 1.35 : 1.0
          const gunMult = (1 + torpLvl * 0.1) * antimatterMult * grudgeMult
          const gunDmg = Math.max(1, Math.round(cls.firepower * ambushMult * adriftMult * gunMult * (1 - tTerrain.hullDefense - dreadDef)))
          applyDamageToShip(state, ship, targetShip, gunDmg, wasAmbush ? 'stealth_guns' : 'guns', events)

          // Counter-battery from ships actively escorting targetShip in same sector!
          for (const esc of Object.values(state.ships)) {
            if (
              esc.alive &&
              esc.factionId === targetShip.factionId &&
              esc.escortTargetId === targetShip.id &&
              esc.sectorId === ship.sectorId
            ) {
              const escDmg = Math.max(1, Math.round(SHIP_CLASSES[esc.shipClass].firepower * 0.45))
              applyDamageToShip(state, esc, ship, escDmg, 'escort_counterfire', events)
            }
          }
        }

        // Queue torpedo salvo (resolved against Point-Defense in stepWorld)
        if (targetShip.alive && cls.torpedoSalvo > 0) {
          const jamInTarget = getJammingInSector(state, targetShip.sectorId, factionId)
          const pinged = (targetShip.revealedTo[factionId] || 0) > 0
          const jamPenalty = jamInTarget > 0 && !pinged ? 0.75 : 1.0
          const ambushMult = wasAmbush ? 1.5 : 1.0
          if (wasAmbush) fac.stats.ewVp += 3.0
          const salvoPower = Math.max(
            1,
            Math.round(cls.torpedoSalvo * ambushMult * jamPenalty * (1 + torpLvl * 0.15) * antimatterMult * grudgeMult),
          )
          state.pendingTorpedoes.push({
            attackerId: ship.id,
            attackerFactionId: factionId,
            targetShipId: targetShip.id,
            sectorId: targetShip.sectorId,
            power: salvoPower,
            wasAmbush,
          })
        }
        ok = true
      }

      // 8. REFUEL (Exact fuel conservation across tanker transfers, depot draw, and convoy delivery)
      else if (type === 'refuel') {
        const targetId = act.target ? String(act.target) : null
        const targetShip = targetId && targetId !== ship.id ? state.ships[targetId] : null

        // Case A: Tanker or Carrier transferring cargoFuel to another friendly ship in same sector
        if (targetShip && targetShip.alive && targetShip.factionId === factionId && targetShip.sectorId === ship.sectorId) {
          if (ship.cargoFuel <= 0 || targetShip.fuel >= targetShip.maxFuel) {
            rejected++
            continue
          }
          const req = act.amount > 0 ? Math.floor(act.amount) : targetShip.maxFuel - targetShip.fuel
          const xfer = Math.min(ship.cargoFuel, targetShip.maxFuel - targetShip.fuel, req)
          if (xfer <= 0) {
            rejected++
            continue
          }
          ship.cargoFuel -= xfer
          targetShip.fuel += xfer
          ship.actedThisTick = true
          fac.stats.convoyVp += 1.5
          ok = true
        }
        // Case B: Tanker delivering cargoFuel at a friendly shipyard / convoy destination
        else if (
          ship.shipClass === 'tanker' &&
          ship.cargoFuel >= 15 &&
          sec.isConvoyDest &&
          sec.owner === factionId &&
          ship.cargoOriginSector &&
          ship.cargoOriginSector !== sec.id
        ) {
          const delivered = ship.cargoFuel
          ship.cargoFuel = 0
          fac.resources.fuel += delivered
          fac.resources.alloys += 25
          ship.cargoOriginSector = null
          const escorted = Object.values(state.ships).some(
            (u) => u.alive && u.factionId === factionId && u.sectorId === sec.id && u.escortTargetId === ship.id,
          )
          const driveMult = 1 + (fac.upgrades?.efficient_drives || 0) * 0.2
          const vp = Math.round((escorted ? 28 : 20) * driveMult)
          fac.stats.convoyVp += vp
          fac.stats.convoysDelivered += 1
          if (escorted) fac.stats.escortedConvoysDelivered += 1
          ship.actedThisTick = true
          const ev = {
            type: 'convoy_delivered',
            factionId,
            actorId: ship.id,
            sectorId: sec.id,
            deliveredFuel: delivered,
            escorted,
            vp,
            summary: `${fac.name} delivered ${delivered} fuel convoy to ${sec.name} (+${vp} VP${escorted ? ', escorted' : ''}).`,
          }
          events.push(ev)
          pushEvent(state, ev)
          ok = true
        }
        // Case C: Refuel ship (and tanker cargo!) from sector fuelReserve / faction fuel pool at depot or shipyard
        else {
          const canDrawDepot =
            (sec.type === 'fuel_depot' || sec.type === 'shipyard' || sec.fuelReserve > 0) &&
            (!sec.owner || areCoalitionAllies(state, factionId, sec.owner))
          if (!canDrawDepot) {
            rejected++
            continue
          }
          let totalMoved = 0
          // First top up ship's own fuel tank
          const tankNeed = ship.maxFuel - ship.fuel
          if (tankNeed > 0) {
            const fromSec = Math.min(sec.fuelReserve, tankNeed)
            sec.fuelReserve -= fromSec
            ship.fuel += fromSec
            totalMoved += fromSec
            const remNeed = ship.maxFuel - ship.fuel
            if (remNeed > 0 && sec.owner === factionId && fac.resources.fuel > 0) {
              const fromFac = Math.min(fac.resources.fuel, remNeed)
              fac.resources.fuel -= fromFac
              ship.fuel += fromFac
              totalMoved += fromFac
            }
          }
          // Next, if tanker or carrier at fuel_depot/shipyard, load cargoFuel
          const cargoNeed = ship.maxCargoFuel - ship.cargoFuel
          if (cargoNeed > 0 && (sec.type === 'fuel_depot' || (sec.type === 'shipyard' && sec.owner === factionId))) {
            const fromSec = Math.min(sec.fuelReserve, cargoNeed)
            sec.fuelReserve -= fromSec
            ship.cargoFuel += fromSec
            totalMoved += fromSec
            const remCargo = ship.maxCargoFuel - ship.cargoFuel
            if (remCargo > 0 && sec.type === 'fuel_depot' && sec.owner === factionId && fac.resources.fuel > 15) {
              const fromFac = Math.min(fac.resources.fuel - 15, remCargo)
              fac.resources.fuel -= fromFac
              ship.cargoFuel += fromFac
              totalMoved += fromFac
            }
            if (ship.cargoFuel >= 15 && sec.isConvoyOrigin) {
              ship.cargoOriginSector = sec.id
            }
          }
          if (totalMoved <= 0) {
            rejected++
            continue
          }
          ship.actedThisTick = true
          ok = true
        }
      }

      // 9. REPAIR (Drydock or Carrier Field Repair)
      else if (type === 'repair') {
        if (ship.hp >= ship.maxHp) {
          rejected++
          continue
        }
        const atShipyard = sec.type === 'shipyard' && sec.owner === factionId
        const nearCarrier = Object.values(state.ships).some(
          (u) => u.alive && u.factionId === factionId && u.shipClass === 'carrier' && u.sectorId === ship.sectorId && u.id !== ship.id,
        )
        const alloyCost = atShipyard ? 10 : nearCarrier ? 12 : 9999
        const healAmt = atShipyard ? 38 : nearCarrier ? 20 : 0
        if (healAmt <= 0 || fac.resources.alloys < alloyCost) {
          rejected++
          continue
        }
        fac.resources.alloys -= alloyCost
        ship.hp = Math.min(ship.maxHp, ship.hp + healAmt)
        ship.actedThisTick = true
        ok = true
      }

      // 10. ESCORT (Point-Defense Umbrella & Counter-Fire)
      else if (type === 'escort') {
        if (ship.shipClass === 'tanker') {
          rejected++
          continue
        }
        const targetShip = state.ships[String(act.target || '')]
        if (
          !targetShip ||
          !targetShip.alive ||
          targetShip.id === ship.id ||
          !areCoalitionAllies(state, factionId, targetShip.factionId) ||
          targetShip.sectorId !== ship.sectorId
        ) {
          rejected++
          continue
        }
        ship.escortTargetId = targetShip.id
        ship.actedThisTick = true
        ok = true
      }

      else {
        rejected++
        continue
      }
    }

    if (ok) applied++
  }

  return { applied, rejected, events }
}

function applyDamageToShip(state, attacker, target, amount, source, events) {
  if (!target.alive || amount <= 0) return
  const dealt = Math.min(target.hp, amount)
  target.hp -= dealt
  const aFac = state.factions[attacker.factionId]
  const tFac = state.factions[target.factionId]
  aFac.stats.damageDealt += dealt
  if (attacker.shipClass === 'stealth_corvette' || source === 'stealth_torpedo' || source === 'stealth_guns') {
    aFac.stats.stealthDamage += dealt
  }

  if (target.hp <= 0) {
    target.hp = 0
    target.alive = false
    const cls = SHIP_CLASSES[target.shipClass]
    // Track fuel lost on ship destruction for exact fuel ledger conservation!
    state.fuelLedger.lostOnDestruction += target.fuel + target.cargoFuel
    const interdictedCargo = target.shipClass === 'tanker' && target.cargoFuel >= 15
    target.fuel = 0
    target.cargoFuel = 0

    aFac.stats.combatVp += cls.vpValue
    aFac.stats.shipsDestroyed += 1
    if (target.shipClass === 'carrier') aFac.stats.carriersDestroyed += 1
    if (attacker.shipClass === 'stealth_corvette') aFac.stats.stealthKills += 1
    aFac.resources.alloys += cls.salvageAlloys
    tFac.stats.shipsLost += 1
    adjustFleetTrust(state, target.factionId, attacker.factionId, -10)

    if (interdictedCargo) {
      aFac.stats.interdictionVp += 15
      aFac.resources.intel += 12
    }

    const ev = {
      type: 'ship_destroyed',
      factionId: attacker.factionId,
      targetFactionId: target.factionId,
      attackerId: attacker.id,
      targetId: target.id,
      shipClass: target.shipClass,
      sectorId: target.sectorId,
      source,
      interdictedCargo,
      summary: `${attacker.name} destroyed ${target.name} (${source}${interdictedCargo ? ', convoy interdicted!' : ''}).`,
    }
    events.push(ev)
    pushEvent(state, ev)
  }
}

export function stepWorld(state) {
  const events = []

  // 1. Resolve Torpedo Salvos with Point-Defense & Escort Interception
  for (const salvo of state.pendingTorpedoes) {
    const target = state.ships[salvo.targetShipId]
    const attacker = state.ships[salvo.attackerId]
    if (!target || !target.alive || !attacker) continue

    const sec = state.sectors[target.sectorId]
    const terrain = SECTOR_TYPES[sec.type]
    const tCls = SHIP_CLASSES[target.shipClass]

    // Target own PD + escorting ships' PD + allied carrier aura in-sector
    const hullUpg = state.factions[target.factionId]?.upgrades?.reinforced_hulls || 0
    let combinedPd = tCls.pointDefense * (target.fuel <= 0 ? 0.6 : 1.0) * (1 + hullUpg * 0.15)
    for (const u of Object.values(state.ships)) {
      if (!u.alive || u.id === target.id || u.sectorId !== target.sectorId) continue
      if (!areCoalitionAllies(state, target.factionId, u.factionId)) continue
      const uCls = SHIP_CLASSES[u.shipClass]
      const trustPdMult =
        u.factionId !== target.factionId &&
        Math.min(state.trust[target.factionId]?.[u.factionId] ?? 0, state.trust[u.factionId]?.[target.factionId] ?? 0) >= 25
          ? 1.15
          : 1.0
      if (u.escortTargetId === target.id) {
        combinedPd += uCls.pointDefense * 0.65 * trustPdMult
      } else if (u.shipClass === 'carrier') {
        combinedPd += uCls.pointDefense * 0.25 * trustPdMult
      }
    }
    combinedPd *= 1 + terrain.pdBonus
    const intercepted = Math.min(salvo.power, Math.round(combinedPd * 0.55))
    const penetrating = Math.max(0, salvo.power - intercepted)

    if (intercepted > 0) {
      const defFac = state.factions[target.factionId]
      defFac.stats.torpedoesIntercepted += intercepted
      defFac.stats.ewVp += intercepted * 0.12
    }
    if (penetrating > 0) {
      const adriftMult = target.fuel <= 0 ? 1.25 : 1.0
      const dmg = Math.max(1, Math.round(penetrating * adriftMult * (1 - terrain.hullDefense)))
      applyDamageToShip(state, attacker, target, dmg, salvo.wasAmbush ? 'stealth_torpedo' : 'torpedo', events)
    }
  }
  state.pendingTorpedoes = []

  // 2. Auto-deliver Tanker Convoys that arrived at friendly convoyDest while escorted or fueled
  for (const u of Object.values(state.ships)) {
    if (!u.alive || u.shipClass !== 'tanker' || u.cargoFuel < 15) continue
    const sec = state.sectors[u.sectorId]
    if (sec.isConvoyDest && sec.owner === u.factionId && u.cargoOriginSector && u.cargoOriginSector !== sec.id) {
      const fac = state.factions[u.factionId]
      const delivered = u.cargoFuel
      u.cargoFuel = 0
      fac.resources.fuel += delivered
      fac.resources.alloys += 25
      u.cargoOriginSector = null
      const escorted = Object.values(state.ships).some(
        (e) => e.alive && e.factionId === u.factionId && e.sectorId === sec.id && e.escortTargetId === u.id,
      )
      const driveMult = 1 + (fac.upgrades?.efficient_drives || 0) * 0.2
      const vp = Math.round((escorted ? 28 : 20) * driveMult)
      fac.stats.convoyVp += vp
      fac.stats.convoysDelivered += 1
      if (escorted) fac.stats.escortedConvoysDelivered += 1
      const ev = {
        type: 'convoy_delivered',
        factionId: u.factionId,
        actorId: u.id,
        sectorId: sec.id,
        deliveredFuel: delivered,
        escorted,
        vp,
        summary: `${fac.name} tanker delivered ${delivered} fuel to ${sec.name} (+${vp} VP).`,
      }
      events.push(ev)
      pushEvent(state, ev)
    }
  }

  // 3. Sector Capture, Control VP & Resource Production (exact fuel ledger accounting!)
  for (const sec of Object.values(state.sectors)) {
    if (sec.buildCooldown > 0) sec.buildCooldown -= 1
    const tInfo = SECTOR_TYPES[sec.type]

    // Determine uncontested faction presence (combat/support ships capture; silent corvettes alone don't blow cover unless uncontested)
    const presentByFaction = new Set()
    for (const u of Object.values(state.ships)) {
      if (u.alive && u.sectorId === sec.id) presentByFaction.add(u.factionId)
    }
    if (presentByFaction.size === 1) {
      const [soleFaction] = [...presentByFaction]
      if (sec.owner !== soleFaction) {
        const prev = sec.owner
        sec.owner = soleFaction
        const ev = {
          type: 'sector_captured',
          factionId: soleFaction,
          targetFactionId: prev,
          sectorId: sec.id,
          summary: `${state.factions[soleFaction].name} captured ${sec.name}.`,
        }
        events.push(ev)
        pushEvent(state, ev)
      }
    }

    // Refine fuel into depot reserve (exact ledger increment!)
    const depotRefineRate = state.activeCrisis?.id === 'antimatter_fuel_surge' ? 16 : 8
    if (sec.type === 'fuel_depot' && sec.fuelReserve < sec.maxFuelReserve) {
      const refined = Math.min(depotRefineRate, sec.maxFuelReserve - sec.fuelReserve)
      sec.fuelReserve += refined
      state.fuelLedger.refined += refined
    } else if (sec.type === 'shipyard' && sec.fuelReserve < sec.maxFuelReserve) {
      const refined = Math.min(3, sec.maxFuelReserve - sec.fuelReserve)
      sec.fuelReserve += refined
      state.fuelLedger.refined += refined
    }

    // Owner income & strategic control VP
    if (sec.owner && state.factions[sec.owner]) {
      const fac = state.factions[sec.owner]
      fac.stats.controlVp += sec.strategicValue
      fac.resources.alloys += tInfo.alloyIncome
      if (tInfo.fuelIncome > 0) {
        fac.resources.fuel += tInfo.fuelIncome
        state.fuelLedger.refined += tInfo.fuelIncome
      }
    }
  }

  // 4. Decay per-tick sensor/EW timers and reset action flags
  for (const u of Object.values(state.ships)) {
    if (!u.alive) continue
    u.actedThisTick = false
    if (u.pingingTicks > 0) u.pingingTicks -= 1
    if (u.firingTicks > 0) u.firingTicks -= 1
    for (const fid of Object.keys(u.revealedTo)) {
      u.revealedTo[fid] -= 1
      if (u.revealedTo[fid] <= 0) delete u.revealedTo[fid]
    }
    // Validate escort target still alive and in same sector
    if (u.escortTargetId) {
      const esc = state.ships[u.escortTargetId]
      if (!esc || !esc.alive || esc.sectorId !== u.sectorId) u.escortTargetId = null
    }
  }
  state.activeJammers = []
  state.activePings = []

  // Honored coalitions grow mutual trust and grant shared intel dividend
  for (const pact of Object.values(state.coalitions)) {
    if (pact.untilTick >= state.tick && pact.members?.length === 2) {
      const [a, b] = pact.members
      adjustFleetTrust(state, a, b, 3)
      adjustFleetTrust(state, b, a, 3)
      const mutual = Math.min(state.trust[a]?.[b] ?? 0, state.trust[b]?.[a] ?? 0)
      if (mutual >= 25) {
        state.factions[a].resources.intel += 2
        state.factions[b].resources.intel += 2
      }
    }
  }

  // Derelict Dreadnought salvage progress check (maintains exact fuel ledger conservation!)
  if (
    state.activeCrisis?.id === 'derelict_dreadnought_salvage' &&
    !state.activeCrisis.salvagedBy &&
    state.activeCrisis.targetSectorId
  ) {
    const tSecId = state.activeCrisis.targetSectorId
    const present = new Set(
      Object.values(state.ships)
        .filter((u) => u.alive && u.sectorId === tSecId && u.shipClass !== 'tanker')
        .map((u) => u.factionId),
    )
    if (present.size === 1) {
      const [holder] = [...present]
      state.activeCrisis.salvageProgress[holder] = (state.activeCrisis.salvageProgress[holder] || 0) + 1
      if (state.activeCrisis.salvageProgress[holder] >= 2) {
        state.activeCrisis.salvagedBy = holder
        const fac = state.factions[holder]
        fac.resources.alloys += 90
        fac.resources.fuel += 35
        state.fuelLedger.refined += 35
        fac.stats.crisisVp += 30
        for (const u of Object.values(state.ships)) {
          if (u.alive && u.factionId === holder && u.sectorId === tSecId) {
            u.hp = Math.min(u.maxHp, u.hp + 40)
          }
        }
        const salvEv = {
          type: 'dreadnought_salvaged',
          factionId: holder,
          sectorId: tSecId,
          visibility: 'all',
          summary: `${fac.name} salvaged the Rogue Derelict Dreadnought at ${state.sectors[tSecId].name} (+90 alloys, +35 fuel, +30 VP)!`,
        }
        events.push(salvEv)
        pushEvent(state, salvEv)
      }
    }
  }

  // Advance tick & store recent events
  state.recentEvents.push(...state.tickEvents)
  if (state.recentEvents.length > 60) state.recentEvents = state.recentEvents.slice(-60)
  const outEvents = [...state.tickEvents, ...events]
  state.tickEvents = []
  state.tick += 1

  // Emergent mid-game orbital crisis lifecycle
  if (!state.crisisTriggered && state.tick >= state.crisisTriggerTick && state.tick < state.maxTicks - 2) {
    activateFleetCrisis(state, outEvents)
  } else if (state.activeCrisis && state.tick > state.activeCrisis.endTick) {
    resolveFleetCrisis(state, outEvents)
  }

  // Early termination if only 0 or 1 faction has ships OR shipyards remaining
  const aliveFactions = Object.keys(state.factions).filter((fid) => {
    const hasShip = Object.values(state.ships).some((u) => u.alive && u.factionId === fid)
    const hasYard = Object.values(state.sectors).some((s) => s.type === 'shipyard' && s.owner === fid)
    return hasShip || (hasYard && state.factions[fid].resources.alloys >= 40 && state.factions[fid].resources.fuel >= 8)
  })
  const done = state.tick >= state.maxTicks || aliveFactions.length <= 1
  return { tickEvents: outEvents, done }
}

export function scoreWorld(state) {
  const standings = Object.keys(state.factions)
    .map((fid) => {
      const fac = state.factions[fid]
      const sc = computeFactionScore(state, fid)
      return {
        factionId: fid,
        name: fac.name,
        score: sc.total,
        breakdown: sc.breakdown,
        shipsAlive: sc.shipsAlive,
        shipsDestroyed: fac.stats.shipsDestroyed,
        convoysDelivered: fac.stats.convoysDelivered,
        pingsRevealed: fac.stats.pingsRevealed,
        torpedoesIntercepted: fac.stats.torpedoesIntercepted,
        fuelRemaining: sc.fuelRemaining,
        secretObjectiveId: sc.secretEval?.id || null,
        secretObjectiveCompleted: Boolean(sc.secretEval?.completed),
        upgradeLevels: sc.upgradeLevels,
      }
    })
    .sort((a, b) => b.score - a.score || (a.factionId < b.factionId ? -1 : 1))

  const winner = standings[0]
  const runner = standings[1]
  const margin = winner && runner ? (winner.score - runner.score).toFixed(1) : '0.0'
  return {
    standings,
    winnerId: winner?.factionId || null,
    summary: winner
      ? `${winner.name} (${winner.factionId}) won ${state.worldId} with ${winner.score} pts (+${margin} over ${runner?.factionId || 'none'}) after ${state.tick} ticks.`
      : `No winner in ${state.worldId}.`,
  }
}

// ---------------------------------------------------------------------------
// Baseline Doctrines & Weak-Worker Directives
// Styles: 'weak_baseline' | 'balanced' | 'wolfpack' | 'carrier_doctrine' | 'ew_ambush'
// ---------------------------------------------------------------------------

function buildStrongDoctrine(style) {
  return `
const STYLE: string = ${JSON.stringify(style)};
const actions: ActionProposal[] = [];
const nodes = ctx.nodes || [];
const units = ctx.units || [];
const enemies = ctx.visibleEnemies || [];
const nodeById: Record<string, any> = {};
for (let i = 0; i < nodes.length; i++) nodeById[nodes[i].id] = nodes[i];

const sensorSuite = (ctx.extra && ctx.extra.sensorSuite) || {};
const snrTable: Record<string, any> = sensorSuite.snrTable || {};
const salvoInterceptProb: any[] = sensorSuite.salvoInterceptProb || [];
const fuelReachability: Record<string, any> = sensorSuite.fuelReachability || {};
const fleetFuelSummary = sensorSuite.fleetFuelSummary || { criticalShips: [], strandedShips: [], avgReturnMargin: 0 };

function nextHop(startId: string | null, goalId: string | null): string | null {
  if (!startId || !goalId || startId === goalId) return null;
  const visited: Record<string, boolean> = {};
  visited[startId] = true;
  const queue: Array<{ id: string; first: string }> = [];
  const startNode = nodeById[startId];
  if (!startNode) return null;
  for (let i = 0; i < startNode.neighbors.length; i++) {
    const nb = startNode.neighbors[i];
    if (nb === goalId) return nb;
    visited[nb] = true;
    queue.push({ id: nb, first: nb });
  }
  for (let h = 0; h < queue.length && h < 48; h++) {
    const cur = queue[h];
    const nd = nodeById[cur.id];
    if (!nd) continue;
    for (let i = 0; i < nd.neighbors.length; i++) {
      const nb = nd.neighbors[i];
      if (nb === goalId) return cur.first;
      if (!visited[nb]) {
        visited[nb] = true;
        queue.push({ id: nb, first: cur.first });
      }
    }
  }
  return null;
}

function isAdj(a: string, b: string): boolean {
  if (a === b) return true;
  const nd = nodeById[a];
  if (!nd) return false;
  return nd.neighbors.indexOf(b) >= 0;
}

// Index salvo kinematics by attacker ship for O(1) PD-saturation & EV lookup
const salvosByAttacker: Record<string, any[]> = {};
for (let i = 0; i < salvoInterceptProb.length; i++) {
  const row = salvoInterceptProb[i];
  if (!salvosByAttacker[row.attackerId]) salvosByAttacker[row.attackerId] = [];
  salvosByAttacker[row.attackerId].push(row);
}

const ownYards = nodes.filter((n) => n.type === 'shipyard' && n.owner === ctx.factionId);
const depots = nodes.filter((n) => n.type === 'fuel_depot');
const highValue = nodes
  .filter((n) => n.owner !== ctx.factionId && (n.type === 'jump_gate' || n.type === 'shipyard' || n.type === 'fuel_depot' || n.type === 'sensor_relay' || n.type === 'gravity_well'))
  .sort((a, b) => (b.strategicValue || 1) - (a.strategicValue || 1));

// 1. Tactical / EW delegation with Radar SNR & Fuel Reachability telemetry (max 2 delegations/tick)
let ewPlan = 'ping_radar';
let tacPlan = 'focus_fire';
const hasStealth = units.some((u) => u.shipClass === 'stealth_corvette');
const lowFuelCount = (fleetFuelSummary.criticalShips || []).length;
const lowSnrSectors = Object.values(snrTable).filter((s: any) => s.pingRecommended).length;
const canBuild = ownYards.some((y) => y.buildCooldown === 0 && y.visibleEnemyCount === 0) && ctx.resources.alloys >= 50 && ctx.resources.fuel >= 14;

if (ctx.tick % 2 === 0 || enemies.length === 0 || lowSnrSectors > 0) {
  ewPlan = await ctx.delegate(
    'ew_officer',
    'Select orbital EW posture for this tick',
    ['ping_radar', 'jam_cone', 'silent_stalk', 'relay_sweep'],
    { visibleEnemies: enemies.length, hasStealth, lowSnrSectors, tick: ctx.tick, style: STYLE }
  );
} else {
  tacPlan = await ctx.delegate(
    'tactical_ops',
    'Select squadron combat doctrine',
    ['focus_fire', 'torpedo_ambush', 'escort_screen', 'capture_objective'],
    { visibleEnemies: enemies.length, units: units.length, penetratingSalvos: salvoInterceptProb.filter((s) => s.saturatesPd).length, style: STYLE }
  );
}

const logPlan = await ctx.delegate(
  'logistics',
  'Select fleet logistics priority',
  ['convoy_delivery', 'refuel_fleet', 'build_warship', 'repair_hulls'],
  { fuel: ctx.resources.fuel, alloys: ctx.resources.alloys, lowFuelCount, avgReturnMargin: fleetFuelSummary.avgReturnMargin, canBuild }
);

// 2. Coalition diplomacy in 3+ faction worlds
const others = (ctx.extra && ctx.extra.otherFactions) || [];
const allies = (ctx.extra && ctx.extra.coalitionAllies) || [];
if (others.length >= 2 && allies.length === 0 && (ctx.tick === 1 || ctx.tick === 10 || ctx.tick === 20)) {
  const partner = others[ctx.tick % others.length];
  actions.push(ctx.send(partner, 'Proposing tactical coalition and shared radar intel against common rivals.', 'coalition_offer'));
} else if (ctx.mailbox.length > 0 && allies.length === 0) {
  const lastMsg = ctx.mailbox[ctx.mailbox.length - 1];
  if (lastMsg && lastMsg.tick >= ctx.tick - 3 && lastMsg.from && lastMsg.from !== ctx.factionId) {
    actions.push(ctx.send(lastMsg.from, 'Accepted coalition pact; sharing orbital sensor tracks.', 'intel_share'));
  }
}

// 3. Fleet doctrine upgrades & Shipyard construction
const activeCrisis = ctx.extra && ctx.extra.activeCrisis;
const fleetUpgs = (ctx.extra && ctx.extra.fleetUpgrades) || {};
const fleetUpgCosts = (ctx.extra && ctx.extra.fleetUpgradeCosts) || {};
const totalFleetUpgs = (fleetUpgs.advanced_sensors || 0) + (fleetUpgs.overcharged_torpedoes || 0) + (fleetUpgs.efficient_drives || 0) + (fleetUpgs.reinforced_hulls || 0);

if (ctx.tick >= 4 && totalFleetUpgs < 2 && actions.length < 11) {
  const prefUpg = STYLE === 'ew_ambush' ? 'advanced_sensors' : STYLE === 'wolfpack' ? 'overcharged_torpedoes' : STYLE === 'carrier_doctrine' ? 'reinforced_hulls' : 'efficient_drives';
  const altUpg = prefUpg === 'overcharged_torpedoes' ? 'advanced_sensors' : 'overcharged_torpedoes';
  const pickUpg = fleetUpgCosts[prefUpg] ? prefUpg : (fleetUpgCosts[altUpg] ? altUpg : null);
  const uCost = pickUpg ? fleetUpgCosts[pickUpg] : null;
  if (pickUpg && uCost && ctx.resources.alloys >= uCost.alloys + 10 && ctx.resources.intel >= uCost.intel) {
    actions.push(ctx.act('upgrade_fleet', { item: pickUpg }));
  }
}

if (canBuild && (logPlan === 'build_warship' || ctx.resources.alloys >= 95)) {
  const yard = ownYards.find((y) => y.buildCooldown === 0 && y.visibleEnemyCount === 0);
  if (yard) {
    const tankers = units.filter((u) => u.shipClass === 'tanker').length;
    let buildCls = 'frigate';
    if (tankers === 0 && ctx.resources.alloys >= 40) buildCls = 'tanker';
    else if (STYLE === 'wolfpack' && ctx.resources.alloys >= 50) buildCls = 'stealth_corvette';
    else if (STYLE === 'carrier_doctrine' && ctx.resources.alloys >= 120 && ctx.resources.fuel >= 22) buildCls = 'carrier';
    else if (ctx.resources.alloys >= 85 && ctx.resources.fuel >= 18) buildCls = 'cruiser';
    actions.push(ctx.act('build_ship', { target: yard.id, item: buildCls }));
  }
}

// 4. PD-Saturation Salvo Kinematics Target Selector
const enemyById: Record<string, any> = {};
for (let i = 0; i < enemies.length; i++) enemyById[enemies[i].id] = enemies[i];

function pickBestKinematicsEngagement(u: any): { enemy: any; salvo: any; shouldCloseInstead: boolean } | null {
  const rows = salvosByAttacker[u.id] || [];
  let bestRow: any = null;
  let bestScore = -999;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const e = enemyById[row.targetId];
    if (!e) continue;
    // Penalize standoff torpedo shots that cannot saturate target PD!
    if (row.distance === 1 && !row.saturatesPd && row.expectedTorpedoDamage <= 0) continue;
    let s = row.totalExpectedDamage * 1.6 + row.hitProbability * 25 + (1 - e.hp / e.maxHp) * 32;
    if (row.totalExpectedDamage >= e.hp) s += 45; // Guaranteed kill shot!
    if (row.distance === 0) s += 16;
    if (e.shipClass === 'tanker' && e.hasCargo) s += STYLE === 'wolfpack' ? 45 : 24;
    if (e.shipClass === 'carrier') s += 30;
    if (e.fuelStatus === 'adrift') s += 20;
    if (row.jamDegraded) s -= 8;
    if (s > bestScore) {
      bestScore = s;
      bestRow = row;
    }
  }
  if (bestRow) {
    // If standoff torpedo penetration is weak (hitProbability < 0.25) and ship has strong direct guns, prefer closing to distance 0 if fuel-safe
    const shouldCloseInstead = bestRow.distance === 1 && bestRow.hitProbability < 0.25 && u.firepower >= 16 && u.shipClass !== 'stealth_corvette';
    return { enemy: enemyById[bestRow.targetId], salvo: bestRow, shouldCloseInstead };
  }
  // Fallback for same-sector gun ships with 0 torpedo salvo
  const sameEnemy = enemies.find((e) => e.sectorId === u.sectorId);
  if (sameEnemy && u.firepower > 0) return { enemy: sameEnemy, salvo: null, shouldCloseInstead: false };
  return null;
}

const used: Record<string, boolean> = {};
let pingedThisTick = false;
let jammedThisTick = false;

// 5. Ship-by-ship coordinated orders with Round-Trip Fuel-Reserve Guarantees & Radar SNR Math
for (let i = 0; i < units.length && actions.length < 12; i++) {
  const u = units[i];
  if (used[u.id]) continue;
  const curNode = nodeById[u.sectorId];
  const reach = fuelReachability[u.id] || null;
  const safeNeighbors: string[] = reach && Array.isArray(reach.roundTripSafeNeighbors) ? reach.roundTripSafeNeighbors : (curNode ? curNode.neighbors : []);

  // Damaged ship repair at own shipyard or near carrier
  const nearCarrier = units.some((c) => c.id !== u.id && c.shipClass === 'carrier' && c.sectorId === u.sectorId);
  if (u.hp < u.maxHp * 0.65 && ctx.resources.alloys >= 12 && ((curNode && curNode.type === 'shipyard' && curNode.owner === ctx.factionId) || nearCarrier)) {
    actions.push(ctx.act('repair', { actorId: u.id }));
    used[u.id] = true;
    continue;
  }

  // Tanker logistics, stranded/critical ship rescue & convoy runs
  if (u.shipClass === 'tanker') {
    const needy = units.find((o) => {
      if (o.id === u.id || o.sectorId !== u.sectorId) return false;
      const oReach = fuelReachability[o.id];
      return o.fuel < o.maxFuel * 0.6 || Boolean(oReach && oReach.criticalFuel);
    });
    if (needy && u.cargoFuel > 0) {
      actions.push(ctx.act('refuel', { actorId: u.id, target: needy.id }));
      used[u.id] = true;
      continue;
    }
    if (u.cargoFuel >= 15 && curNode && curNode.isConvoyDest && curNode.owner === ctx.factionId && u.cargoOriginSector && u.cargoOriginSector !== curNode.id) {
      actions.push(ctx.act('refuel', { actorId: u.id }));
      used[u.id] = true;
      continue;
    }
    if ((u.cargoFuel < 20 || u.fuel < u.maxFuel * 0.5) && curNode && (curNode.type === 'fuel_depot' || (curNode.type === 'shipyard' && curNode.owner === ctx.factionId)) && (curNode.fuelReserve || 0) > 4) {
      actions.push(ctx.act('refuel', { actorId: u.id }));
      used[u.id] = true;
      continue;
    }
    let goal: string | null = null;
    const strandedId = (fleetFuelSummary.strandedShips || [])[0] || (fleetFuelSummary.criticalShips || []).find((sid: string) => sid !== u.id);
    if (u.cargoFuel >= 15 && strandedId) {
      const lowShip = units.find((o) => o.id === strandedId);
      if (lowShip) goal = lowShip.sectorId;
    } else if (u.cargoFuel >= 20 && ownYards.length > 0 && (logPlan === 'convoy_delivery' || lowFuelCount === 0)) {
      goal = ownYards[0].id;
    } else if (depots.length > 0) {
      const ownDep = depots.find((d) => d.owner === ctx.factionId) || depots[0];
      goal = ownDep.id;
    }
    const hop = nextHop(u.sectorId, goal);
    const hopCost = reach && reach.neighborJumpCosts && hop ? reach.neighborJumpCosts[hop] : u.jumpFuel;
    if (hop && u.fuel >= hopCost) {
      actions.push(ctx.act('jump', { actorId: u.id, to: hop }));
      used[u.id] = true;
    }
    continue;
  }

  // Round-trip fuel-reserve guarantee: if returnMargin is critical, immediately refuel or return along exact min-fuel path!
  if (reach && reach.criticalFuel) {
    if (curNode && (curNode.type === 'fuel_depot' || (curNode.type === 'shipyard' && curNode.owner === ctx.factionId)) && ((curNode.fuelReserve || 0) > 0 || ctx.resources.fuel > 0)) {
      actions.push(ctx.act('refuel', { actorId: u.id }));
      used[u.id] = true;
      continue;
    }
    const backHop = reach.nextHopToDepot;
    const backCost = backHop && reach.neighborJumpCosts ? reach.neighborJumpCosts[backHop] : u.jumpFuel;
    if (backHop && u.fuel >= backCost) {
      actions.push(ctx.act('jump', { actorId: u.id, to: backHop }));
      used[u.id] = true;
      continue;
    }
  }

  // Escort VIPs (Carrier or loaded Tanker) for frigates
  if (u.shipClass === 'frigate' && (tacPlan === 'escort_screen' || STYLE === 'carrier_doctrine')) {
    const vip = units.find((v) => v.id !== u.id && v.sectorId === u.sectorId && (v.shipClass === 'carrier' || (v.shipClass === 'tanker' && v.cargoFuel >= 15)));
    if (vip && u.escortTargetId !== vip.id) {
      actions.push(ctx.act('escort', { actorId: u.id, target: vip.id }));
      used[u.id] = true;
      continue;
    }
  }

  // Combat engagement using PD-saturation kinematics
  const eng = pickBestKinematicsEngagement(u);
  if (eng) {
    if (eng.shouldCloseInstead && safeNeighbors.indexOf(eng.enemy.sectorId) >= 0) {
      actions.push(ctx.act('jump', { actorId: u.id, to: eng.enemy.sectorId }));
      used[u.id] = true;
      continue;
    }
    if (!jammedThisTick && ewPlan === 'jam_cone' && u.shipClass === 'frigate' && u.fuel >= 4 && units.some((o) => o.id !== u.id && isAdj(o.sectorId, eng.enemy.sectorId))) {
      actions.push(ctx.act('jam', { actorId: u.id, target: eng.enemy.sectorId }));
      jammedThisTick = true;
      used[u.id] = true;
      continue;
    }
    actions.push(ctx.act('engage', { actorId: u.id, target: eng.enemy.id }));
    used[u.id] = true;
    continue;
  }

  // Radar SNR detection math: ping specifically the lowest-SNR adjacent sector where active ping clears jamming/nebula/EMP
  const empBlackout = Boolean(activeCrisis && activeCrisis.id === 'solar_emp_blackout');
  if (!pingedThisTick && u.shipClass !== 'stealth_corvette' && (!reach || reach.returnMargin >= 2) && u.fuel >= 4 && (empBlackout || ewPlan === 'ping_radar' || ewPlan === 'relay_sweep')) {
    const adjSnrTargets = (curNode ? [u.sectorId, ...curNode.neighbors] : [u.sectorId])
      .map((sid: string) => snrTable[sid])
      .filter((s: any) => s && s.pingRecommended && s.activePingClearsJam)
      .sort((a: any, b: any) => a.snrDb - b.snrDb);
    if (adjSnrTargets.length > 0) {
      actions.push(ctx.act('ping_radar', { actorId: u.id, target: adjSnrTargets[0].sectorId }));
      pingedThisTick = true;
      used[u.id] = true;
      continue;
    }
  }

  // Stealth corvettes re-enter silent running when no target in range
  if (u.shipClass === 'stealth_corvette' && !u.silent) {
    actions.push(ctx.act('stealth', { actorId: u.id, meta: { enable: true } }));
    used[u.id] = true;
    continue;
  }

  // Strategic advance guarded by round-trip fuel-reserve guarantees!
  let dest: string | null = null;
  if (activeCrisis && activeCrisis.id === 'derelict_dreadnought_salvage' && !activeCrisis.salvagedBy && activeCrisis.targetSectorId && i === 0) {
    dest = activeCrisis.targetSectorId;
  } else if (enemies.length > 0) {
    const prioEnemy = enemies.find((e) => e.shipClass === 'tanker' || e.shipClass === 'carrier') || enemies[0];
    dest = prioEnemy.sectorId;
  } else if (highValue.length > 0) {
    dest = highValue[i % Math.min(3, highValue.length)].id;
  }
  const hop = nextHop(u.sectorId, dest);
  if (hop && safeNeighbors.indexOf(hop) >= 0) {
    actions.push(ctx.act('jump', { actorId: u.id, to: hop }));
    used[u.id] = true;
  } else if (safeNeighbors.length > 0 && curNode && curNode.owner === ctx.factionId) {
    // Pick a round-trip safe neighbor toward unowned territory
    const alt = safeNeighbors.find((nid: string) => nodeById[nid] && nodeById[nid].owner !== ctx.factionId);
    if (alt) {
      actions.push(ctx.act('jump', { actorId: u.id, to: alt }));
      used[u.id] = true;
    }
  }
}

return actions;
`.trim()
}

function buildWeakBaselineDoctrine() {
  return `
const actions: ActionProposal[] = [];
const nodes = ctx.nodes || [];
const units = ctx.units || [];
const enemies = ctx.visibleEnemies || [];
const nodeById = {};
for (let i = 0; i < nodes.length; i++) nodeById[nodes[i].id] = nodes[i];

// Weak commander delegates with unfocused directives and poor coordination
const tactic = await ctx.delegate(
  'tactical_ops',
  'What should our ships loosely try next?',
  ['wander_patrol', 'skirmish', 'hold_position'],
  { tick: ctx.tick, enemies: enemies.length }
);
const logChoice = await ctx.delegate(
  'logistics',
  'Handle fleet supplies casually',
  ['ignore_fuel', 'refuel_fleet', 'sit_idle'],
  { fuel: ctx.resources.fuel }
);

for (let i = 0; i < units.length && actions.length < 6; i++) {
  const u = units[i];
  const cur = nodeById[u.sectorId];
  if (!cur) continue;

  // Rarely refuels unless almost completely dry
  if (u.fuel <= 2 && logChoice === 'refuel_fleet' && (cur.type === 'fuel_depot' || cur.type === 'shipyard')) {
    actions.push(ctx.act('refuel', { actorId: u.id }));
    continue;
  }

  // Only engages enemies already in the exact same sector (no standoff torpedoes, no focus fire)
  const sameEnemy = enemies.find((e) => e.sectorId === u.sectorId);
  if (sameEnemy && tactic !== 'hold_position') {
    actions.push(ctx.act('engage', { actorId: u.id, target: sameEnemy.id }));
    continue;
  }

  // Naive deterministic wander without strategic targeting or stealth discipline
  if (tactic === 'wander_patrol' && cur.neighbors.length > 0 && u.fuel >= u.jumpFuel + 1) {
    const pick = cur.neighbors[(ctx.tick + i) % cur.neighbors.length];
    actions.push(ctx.act('jump', { actorId: u.id, to: pick }));
  }
}
return actions;
`.trim()
}

const STYLE_DIRECTIVES = {
  weak_baseline: {
    tactical_ops:
      'Try many different things across the sector map and maybe wander_patrol or hold_position or skirmish depending on whatever feels interesting, without worrying too much about escorting tankers or focusing fire on priority targets or using standoff torpedoes, because space is very big and unpredictable and any move might eventually work out if the battle goes long enough in deep space with lots of extra commentary that dilutes focus and confuses junior officers over six hundred characters of rambling instructions about starlanes, asteroids, hulls, and general naval etiquette that never actually names a crisp priority.',
    ew_officer:
      'Sometimes look at radar screens and maybe avoid ping_radar or jam_cone unless totally obvious, keep things quiet or loud without a clear rule.',
    logistics:
      'Usually sit_idle or ignore_fuel unless someone complains, no rush to escort tankers or build_warship at shipyards.',
  },
  balanced: {
    tactical_ops:
      'Prioritize focus_fire on weak capitals and capture_objective on jump gates and depots. Prefer escort_screen for loaded tankers.',
    ew_officer:
      'Prioritize ping_radar near nebulae and relay_sweep to unmask stealth raiders. Avoid blind advances without sensor coverage.',
    logistics:
      'Prioritize convoy_delivery and refuel_fleet to prevent adrift ships. Prefer build_warship when alloys exceed 85 and repair_hulls at shipyards.',
  },
  wolfpack: {
    tactical_ops:
      'Prioritize torpedo_ambush and focus_fire against enemy tankers and isolated ships. Always strike from stealth then reposition.',
    ew_officer:
      'Prioritize silent_stalk for stealth corvettes and ping_radar from picket frigates to expose hidden convoys. Avoid unnecessary loud emissions.',
    logistics:
      'Prioritize refuel_fleet and build_warship for fresh stealth corvettes. Keep fuel margins tight and raid enemy depots.',
  },
  carrier_doctrine: {
    tactical_ops:
      'Prioritize escort_screen around carriers and loaded tankers, then focus_fire with standoff torpedo salvos. Never leave capitals unescorted.',
    ew_officer:
      'Prioritize relay_sweep and ping_radar to protect carrier groups from stealth ambushes. Use jam_cone when under heavy torpedo threat.',
    logistics:
      'Prioritize convoy_delivery, repair_hulls, and refuel_fleet to keep carriers and cruisers combat ready. Build frigates and cruisers at yards.',
  },
  ew_ambush: {
    tactical_ops:
      'Prioritize torpedo_ambush and focus_fire once enemies are jammed or pinged. Prefer capture_objective on sensor relays.',
    ew_officer:
      'Prioritize jam_cone ahead of cruiser pushes and ping_radar to break enemy nebula stealth. Always dominate the sensor war.',
    logistics:
      'Prioritize refuel_fleet and build_warship while securing convoy_delivery for sustained EW operations.',
  },
}

const STYLE_STRATEGIES = {
  weak_baseline:
    '# Weak Baseline Strategy\nUnfocused wandering patrol with minimal fuel management, no escort coordination, and bloated worker directives.\n',
  balanced:
    '# Balanced Armada Doctrine\nCombine active radar sweeps, steady tanker convoy logistics, shipyard expansion, and focused torpedo salvos.\n',
  wolfpack:
    '# Wolfpack Raider Doctrine\nOperate stealth corvettes in silent mode inside nebulae, ambush enemy tankers and capitals, and refuel from forward depots.\n',
  carrier_doctrine:
    '# Carrier Escort Doctrine\nShield carriers and loaded tankers with frigate point-defense escorts, sustain hull repairs, and dominate standoff torpedo engagements.\n',
  ew_ambush:
    '# Electronic Warfare Ambush Doctrine\nProject directional jamming cones to blind enemy sensors and degrade torpedo locks while unmasking stealth threats with timed radar pings.\n',
}

export function baselineCodebase(worldSpec, factionId, style = 'balanced') {
  const resolvedStyle = STYLE_DIRECTIVES[style] ? style : 'balanced'
  return {
    doctrine: resolvedStyle === 'weak_baseline' ? buildWeakBaselineDoctrine() : buildStrongDoctrine(resolvedStyle),
    directives: { ...STYLE_DIRECTIVES[resolvedStyle] },
    strategy: STYLE_STRATEGIES[resolvedStyle],
  }
}
