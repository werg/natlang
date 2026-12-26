// Engine Family #6: dungeon-lords
// Asymmetric Dungeon Architects vs Cooperative Adventuring Guild Swarms.
//
// An asymmetric multi-faction dungeon-delve engine where 1 Dungeon Overlord
// (controlling mana economy, elemental traps, locked gates, monster packs,
// cursed shrines, decoy treasure rooms, and a multi-phase Boss) competes
// against 2-3 Adventuring Guild Parties (4-hero swarms of Tank, Mage, Rogue,
// and Cleric who explore under strict fog-of-war, race to extract Vault Relics,
// cooperatively slay the Boss, or sabotage rival guilds).

import { hashString, makeRng } from '../core/contract.mjs'

export const FAMILY_ID = 'dungeon-lords'

export const FAMILY_META = {
  id: FAMILY_ID,
  title: 'Dungeon Lords: Asymmetric Architects vs Guild Swarms',
  genre: 'Asymmetric Dungeon Strategy & Multi-Hero Tactics',
  description:
    'One Dungeon Overlord orchestrates traps, locked gates, monster packs, curses, decoy hoards, and a multi-phase Boss against 2-3 rival 4-hero Adventuring Guilds delving under strict bidirectional fog-of-war.',
  mechanics: [
    'asymmetric-overlord-vs-guilds',
    'multi-tier-dungeon-graph',
    'bidirectional-fog-of-war',
    'rogue-sensor-jamming-and-scouting',
    'multi-phase-cooperative-boss',
    'decoy-treasure-and-vault-relic-extraction',
    'elemental-traps-cursed-shrines-locked-gates',
    'inter-guild-sabotage-and-diplomacy',
  ],
  roles: ['overlord', 'guild'],
  workerRoles: ['vanguard', 'arcanist', 'trapmaster'],
}

// ============================================================================
// Constants & Static Tables
// ============================================================================

const GUILD_ACTIONS = new Set([
  'advance',
  'disarm_trap',
  'fight',
  'cast_heal',
  'loot',
  'sabotage_rival',
  'retreat',
  'message',
])

const OVERLORD_ACTIONS = new Set([
  'spawn_pack',
  'arm_trap',
  'lock_gate',
  'empower_boss',
  'cast_curse',
  'message',
])

const ELEMENTS = ['fire', 'frost', 'venom', 'arcane', 'shadow']

const PACK_TEMPLATES = {
  goblins: { packType: 'goblins', name: 'Goblin Skirmishers', cost: 14, hp: 26, atk: 8, armor: 0, tier: 1, element: 'venom', goldBounty: 12 },
  skeletons: { packType: 'skeletons', name: 'Bone Legionnaires', cost: 18, hp: 38, atk: 10, armor: 2, tier: 1, element: 'shadow', goldBounty: 16 },
  mimic: { packType: 'mimic', name: 'Vault Mimic', cost: 20, hp: 40, atk: 13, armor: 2, tier: 2, element: 'arcane', goldBounty: 20 },
  wraiths: { packType: 'wraiths', name: 'Dread Wraiths', cost: 24, hp: 36, atk: 14, armor: 1, tier: 2, element: 'shadow', inflictsCurse: true, goldBounty: 24 },
  golems: { packType: 'golems', name: 'Obsidian Golem', cost: 30, hp: 64, atk: 15, armor: 4, tier: 3, element: 'fire', goldBounty: 30 },
}

const OVERLORD_COSTS = {
  arm_trap: 12,
  arm_decoy_trap: 15,
  lock_gate: 14,
  empower_boss: 20,
  cast_curse: 16,
}

const HERO_ARCHETYPES = [
  { cls: 'tank', title: 'Vanguard Tank', maxHp: 68, maxMana: 14, atk: 12, def: 6 },
  { cls: 'mage', title: 'Battle Mage', maxHp: 46, maxMana: 36, atk: 17, def: 2 },
  { cls: 'rogue', title: 'Shadow Rogue', maxHp: 52, maxMana: 20, atk: 14, def: 3 },
  { cls: 'cleric', title: 'Dawn Cleric', maxHp: 56, maxMana: 38, atk: 10, def: 4 },
]

const ROOM_NAME_POOLS = {
  1: ['Sunken Vestibule', 'Guard Barracks', 'Whispering Gallery', 'Collapsed Armory', 'Watchman Hall', 'Mossy Cloister'],
  2: ['Alchemist Lab', 'Gilded Antechamber', 'Blighted Nave', 'Iron Portcullis', 'Cursed Reliquary', 'Mirror Corridor', 'Runic Crossing', 'Blood Altar'],
  3: ['Deep Treasury', 'Gilded Decoy Vault', 'Forbidden Archive', 'Abyssal Crucible', 'Sovereign Sanctum'],
}

// ============================================================================
// 12 Distinct Asymmetric Dungeon Worlds (10 train, 1 sanity, 1 holdout)
// ============================================================================

export const WORLDS = [
  {
    id: 'dng-01-ironhold-crypt',
    title: 'Ironhold Crypt of the Lich-Warden',
    split: 'train',
    story:
      'Beneath the ruined citadel of Ironhold, Lich-Warden Malakor guards the Sunfire Chalice behind twin ossuary wings. Two rival guilds race down separate flanks while the Overlord tightens the noose.',
    objective:
      'Guilds: delve deep, extract the Vault Relic or slay Malakor while outscoring rivals. Overlord: protect the Relic and Boss through traps, curses, and attrition.',
    maxTicks: 26,
    roomCount: 13,
    relicCount: 1,
    decoyCount: 1,
    shrineCount: 2,
    initialLocks: 2,
    initialTraps: 3,
    initialPacks: 3,
    dominantElement: 'shadow',
    overlordMana: 58,
    overlordRegen: 13,
    boss: { name: 'Lich-Warden Malakor', maxHp: 145, atk: 16, armor: 3, element: 'shadow' },
    modifiers: { bossCoopBonus: 1.0, relicExtractBonus: 1.0, sabotageBonus: 1.0, sensorJamBonus: 1.0 },
    factions: [
      { id: 'overlord_crypt', name: 'Crypt Architect Malakor', role: 'overlord', personality: 'calculating-necromancer', style: 'overlord_attrition' },
      { id: 'guild_dawn', name: 'Order of the Dawn', role: 'guild', personality: 'disciplined-paladins', style: 'tactical_guild' },
      { id: 'guild_cinder', name: 'Cinderblade Company', role: 'guild', personality: 'reckless-raiders', style: 'delver_rush' },
    ],
  },
  {
    id: 'dng-02-frostspire-vault',
    title: 'Frostspire Glacial Vault',
    split: 'train',
    story:
      'Frozen portcullises and blizzard-glyph traps guard the Glacier Heart beneath Frostspire. Frost Wyrm Glacius chills careless intruders while locked ice gates force tactical lockpicking.',
    objective:
      'Guilds: breach frozen gates, shatter frost traps, claim the Glacier Heart or fell Glacius. Overlord: stall and freeze guild parties in glacial killboxes.',
    maxTicks: 28,
    roomCount: 14,
    relicCount: 1,
    decoyCount: 2,
    shrineCount: 2,
    initialLocks: 3,
    initialTraps: 4,
    initialPacks: 3,
    dominantElement: 'frost',
    overlordMana: 60,
    overlordRegen: 14,
    boss: { name: 'Frost Wyrm Glacius', maxHp: 160, atk: 17, armor: 3, element: 'frost' },
    modifiers: { bossCoopBonus: 1.05, relicExtractBonus: 1.0, sabotageBonus: 1.0, sensorJamBonus: 1.0 },
    factions: [
      { id: 'overlord_frost', name: 'Glacial Sovereign', role: 'overlord', personality: 'patient-cryomancer', style: 'balanced' },
      { id: 'guild_aurora', name: 'Aurora Wardens', role: 'guild', personality: 'methodical-explorers', style: 'tactical_guild' },
      { id: 'guild_iron', name: 'Ironpick Brotherhood', role: 'guild', personality: 'stubborn-delvers', style: 'balanced' },
    ],
  },
  {
    id: 'dng-03-venomroot-warrens',
    title: 'Venomroot Warrens',
    split: 'train',
    story:
      'Three competing guilds plunge into the spore-choked warrens of Broodmother Vexis. Poison snares, mimic hoards, and cramped junctions spark ruthless inter-guild sabotage.',
    objective:
      'Guilds: survive venom hazards, outmaneuver two rival guilds via sabotage or boss co-op, and extract the Spore Crown. Overlord: bleed all three guilds dry.',
    maxTicks: 28,
    roomCount: 15,
    relicCount: 1,
    decoyCount: 2,
    shrineCount: 2,
    initialLocks: 2,
    initialTraps: 5,
    initialPacks: 4,
    dominantElement: 'venom',
    overlordMana: 64,
    overlordRegen: 15,
    boss: { name: 'Broodmother Vexis', maxHp: 180, atk: 18, armor: 3, element: 'venom' },
    modifiers: { bossCoopBonus: 1.1, relicExtractBonus: 1.0, sabotageBonus: 1.35, sensorJamBonus: 1.1 },
    factions: [
      { id: 'overlord_venom', name: 'Hive Mind Vexis', role: 'overlord', personality: 'relentless-ambusher', style: 'overlord_attrition' },
      { id: 'guild_viper', name: 'Viperfang Syndicate', role: 'guild', personality: 'cutthroat-opportunists', style: 'delver_rush' },
      { id: 'guild_oak', name: 'Oakshield Rangers', role: 'guild', personality: 'resilient-scouts', style: 'tactical_guild' },
      { id: 'guild_amber', name: 'Amber Lantern Guild', role: 'guild', personality: 'pragmatic-mercenaries', style: 'balanced' },
    ],
  },
  {
    id: 'dng-04-emberforge-citadel',
    title: 'Emberforge Titan Citadel',
    split: 'train',
    story:
      'Magma Colossus Ignis presides over an ancient dwarven foundry overflowing with gilded ingots. Ignis is too durable for careless solo charges—guilds must weigh cooperation against betrayal.',
    objective:
      'Guilds: coordinate or race through scorching halls to topple Ignis and claim the Forge Core. Overlord: crush divided guilds with fire traps and golems.',
    maxTicks: 26,
    roomCount: 14,
    relicCount: 1,
    decoyCount: 1,
    shrineCount: 2,
    initialLocks: 2,
    initialTraps: 4,
    initialPacks: 3,
    dominantElement: 'fire',
    overlordMana: 62,
    overlordRegen: 14,
    boss: { name: 'Magma Colossus Ignis', maxHp: 175, atk: 18, armor: 4, element: 'fire' },
    modifiers: { bossCoopBonus: 1.3, relicExtractBonus: 0.95, sabotageBonus: 1.0, sensorJamBonus: 1.0 },
    factions: [
      { id: 'overlord_ember', name: 'Forge Tyrant Ignis', role: 'overlord', personality: 'brutal-artificer', style: 'overlord_attrition' },
      { id: 'guild_anvil', name: 'Anvilbreakers', role: 'guild', personality: 'heavy-vanguard', style: 'tactical_guild' },
      { id: 'guild_spark', name: 'Sparkrunners', role: 'guild', personality: 'swift-looters', style: 'delver_rush' },
    ],
  },
  {
    id: 'dng-05-shadowveil-catacombs',
    title: 'Shadowveil Catacombs',
    split: 'train',
    story:
      'Arcane watcher-eyes blanket the Shadowveil Catacombs. Rogues who blind the Overlord sensor network can slip past ambushes and backstab rival guilds in darkness.',
    objective:
      'Guilds: disable Overlord sensors, steal through shadows, and claim the Umbral Diadem. Overlord: maintain surveillance and punish exposed delvers.',
    maxTicks: 30,
    roomCount: 16,
    relicCount: 1,
    decoyCount: 2,
    shrineCount: 3,
    initialLocks: 3,
    initialTraps: 4,
    initialPacks: 4,
    dominantElement: 'shadow',
    overlordMana: 66,
    overlordRegen: 15,
    boss: { name: 'Shadow Sovereign Nyx', maxHp: 185, atk: 18, armor: 3, element: 'shadow' },
    modifiers: { bossCoopBonus: 1.0, relicExtractBonus: 1.05, sabotageBonus: 1.3, sensorJamBonus: 1.5 },
    factions: [
      { id: 'overlord_shadow', name: 'Watcher Sovereign Nyx', role: 'overlord', personality: 'paranoid-spymaster', style: 'overlord_attrition' },
      { id: 'guild_eclipse', name: 'Eclipse Knives', role: 'guild', personality: 'stealth-saboteurs', style: 'tactical_guild' },
      { id: 'guild_lantern', name: 'Lantern Bearers', role: 'guild', personality: 'steady-delvers', style: 'balanced' },
      { id: 'guild_dusk', name: 'Dusk Striders', role: 'guild', personality: 'bold-relic-hunters', style: 'delver_rush' },
    ],
  },
  {
    id: 'dng-06-clockwork-ossuary',
    title: 'Clockwork Ossuary of Chronos',
    split: 'train',
    story:
      'Automaton Archon Chronos commands a mechanical labyrinth of interlocking gates and arcane tripwires. Few monsters start on guard, but the Overlord begins flush with mana to sculpt lethal corridors.',
    objective:
      'Guilds: pick clockwork locks, disarm trap chains, and outpace Chronos reinforcements. Overlord: dynamically engineer chokepoints with gates and traps.',
    maxTicks: 28,
    roomCount: 15,
    relicCount: 1,
    decoyCount: 2,
    shrineCount: 2,
    initialLocks: 4,
    initialTraps: 5,
    initialPacks: 2,
    dominantElement: 'arcane',
    overlordMana: 74,
    overlordRegen: 16,
    boss: { name: 'Automaton Archon Chronos', maxHp: 165, atk: 18, armor: 4, element: 'arcane' },
    modifiers: { bossCoopBonus: 1.0, relicExtractBonus: 1.1, sabotageBonus: 1.0, sensorJamBonus: 1.15 },
    factions: [
      { id: 'overlord_clock', name: 'Grand Machinist Chronos', role: 'overlord', personality: 'precision-architect', style: 'overlord_attrition' },
      { id: 'guild_cog', name: 'Cogwright Delvers', role: 'guild', personality: 'trap-specialists', style: 'tactical_guild' },
      { id: 'guild_pendulum', name: 'Pendulum Watch', role: 'guild', personality: 'balanced-tacticians', style: 'balanced' },
    ],
  },
  {
    id: 'dng-07-sunken-reliquary',
    title: 'The Sunken Reliquary (Twin Vaults)',
    split: 'train',
    story:
      'Two priceless Abyssal Relics rest in opposite deep vaults guarded by Kraken-Lord Thalassa. Three guilds split across flooded wings, racing to extract relics before rivals intercept them.',
    objective:
      'Guilds: seize and extract one of two Vault Relics or slay Thalassa. Overlord: defend twin deep vaults and intercept escaping carriers.',
    maxTicks: 30,
    roomCount: 16,
    relicCount: 2,
    decoyCount: 2,
    shrineCount: 2,
    initialLocks: 3,
    initialTraps: 4,
    initialPacks: 4,
    dominantElement: 'frost',
    overlordMana: 66,
    overlordRegen: 15,
    boss: { name: 'Kraken-Lord Thalassa', maxHp: 190, atk: 19, armor: 4, element: 'frost' },
    modifiers: { bossCoopBonus: 1.0, relicExtractBonus: 1.2, sabotageBonus: 1.15, sensorJamBonus: 1.0 },
    factions: [
      { id: 'overlord_abyss', name: 'Tidekeeper Thalassa', role: 'overlord', personality: 'territorial-leviathan', style: 'balanced' },
      { id: 'guild_tide', name: 'Tidebreaker Corsairs', role: 'guild', personality: 'aggressive-racers', style: 'delver_rush' },
      { id: 'guild_coral', name: 'Coral Guard', role: 'guild', personality: 'cohesive-squad', style: 'tactical_guild' },
      { id: 'guild_brine', name: 'Brinewalkers', role: 'guild', personality: 'adaptable-scavengers', style: 'balanced' },
    ],
  },
  {
    id: 'dng-08-bloodmoon-sanctum',
    title: 'Bloodmoon Ritual Sanctum',
    split: 'train',
    story:
      'Three crimson shrines channel endless mana to Vampire Lord Draven. Unless guild Clerics and Mages purify the shrines quickly, Draven overwhelms the sanctum with wraiths and curses.',
    objective:
      'Guilds: cleanse the blood shrines to starve Draven, then slay him or claim the Blood Chalice. Overlord: keep shrines corrupted and drown delvers in curses.',
    maxTicks: 28,
    roomCount: 14,
    relicCount: 1,
    decoyCount: 1,
    shrineCount: 3,
    initialLocks: 2,
    initialTraps: 3,
    initialPacks: 4,
    dominantElement: 'shadow',
    overlordMana: 60,
    overlordRegen: 13,
    boss: { name: 'Vampire Lord Draven', maxHp: 165, atk: 18, armor: 3, element: 'shadow' },
    modifiers: { bossCoopBonus: 1.15, relicExtractBonus: 1.0, sabotageBonus: 1.0, sensorJamBonus: 1.0, shrinePurifyBonus: 1.4 },
    factions: [
      { id: 'overlord_blood', name: 'Crimson Overlord Draven', role: 'overlord', personality: 'sanguine-hexer', style: 'overlord_attrition' },
      { id: 'guild_silver', name: 'Silver Cross Templars', role: 'guild', personality: 'shrine-purifiers', style: 'tactical_guild' },
      { id: 'guild_crimson', name: 'Crimson Hunters', role: 'guild', personality: 'aggressive-slayers', style: 'delver_rush' },
    ],
  },
  {
    id: 'dng-09-astral-observatory',
    title: 'Astral Spire Observatory',
    split: 'train',
    story:
      'Starweaver Solarius rules a sprawling 17-chamber arcane observatory with cross-wing star bridges. Arcane traps sap spellcasters while three rival guilds clash for the Star-Core Relic.',
    objective:
      'Guilds: navigate interconnected arcane tiers, manage mana, and claim the Star-Core or defeat Solarius. Overlord: exploit cross-links to ambush from every angle.',
    maxTicks: 32,
    roomCount: 17,
    relicCount: 1,
    decoyCount: 2,
    shrineCount: 3,
    initialLocks: 3,
    initialTraps: 5,
    initialPacks: 5,
    dominantElement: 'arcane',
    overlordMana: 68,
    overlordRegen: 16,
    boss: { name: 'Starweaver Solarius', maxHp: 195, atk: 19, armor: 4, element: 'arcane' },
    modifiers: { bossCoopBonus: 1.15, relicExtractBonus: 1.1, sabotageBonus: 1.1, sensorJamBonus: 1.1 },
    factions: [
      { id: 'overlord_astral', name: 'Arch-Astronomer Solarius', role: 'overlord', personality: 'arcane-mastermind', style: 'overlord_attrition' },
      { id: 'guild_comet', name: 'Comet Seekers', role: 'guild', personality: 'fast-arcane-raiders', style: 'delver_rush' },
      { id: 'guild_prism', name: 'Prism Conclave', role: 'guild', personality: 'disciplined-mages', style: 'tactical_guild' },
      { id: 'guild_quasar', name: 'Quasar Vanguard', role: 'guild', personality: 'versatile-delvers', style: 'balanced' },
    ],
  },
  {
    id: 'dng-10-gilded-labyrinth',
    title: 'The Gilded Labyrinth of Aurelius',
    split: 'train',
    story:
      'Dragon Tyrant Aurelius fills an 18-chamber labyrinth with glittering decoy treasure hoards rigged with mimics and fire runes. Greed kills careless guilds while perceptive Rogues strike gold.',
    objective:
      'Guilds: unmask decoy hoards, survive Aurelius dragonfire, and extract the Sovereign Crown. Overlord: bait greedy guilds into mimic traps and incinerate survivors.',
    maxTicks: 32,
    roomCount: 18,
    relicCount: 1,
    decoyCount: 4,
    shrineCount: 2,
    initialLocks: 3,
    initialTraps: 5,
    initialPacks: 5,
    dominantElement: 'fire',
    overlordMana: 70,
    overlordRegen: 17,
    boss: { name: 'Dragon Tyrant Aurelius', maxHp: 210, atk: 20, armor: 4, element: 'fire' },
    modifiers: { bossCoopBonus: 1.2, relicExtractBonus: 1.15, sabotageBonus: 1.1, sensorJamBonus: 1.0 },
    factions: [
      { id: 'overlord_gilded', name: 'Wyrm Architect Aurelius', role: 'overlord', personality: 'deceptive-hoardmaster', style: 'overlord_attrition' },
      { id: 'guild_crown', name: 'Crownbreakers', role: 'guild', personality: 'cautious-tacticians', style: 'tactical_guild' },
      { id: 'guild_coin', name: 'Golden Coin Syndicate', role: 'guild', personality: 'greedy-speedrunners', style: 'delver_rush' },
      { id: 'guild_scales', name: 'Scalebane Order', role: 'guild', personality: 'balanced-dragonslayers', style: 'balanced' },
    ],
  },
  {
    id: 'dng-11-citadel-trial',
    title: 'Sanity Trial: Proving Grounds of Kaelen',
    split: 'sanity',
    story:
      'A crisp 12-chamber proving dungeon with symmetric twin approaches to the Vault and Boss Lair. Ideal for verifying tactical coordination, trapplay, fog-of-war, and Overlord defense.',
    objective:
      'Guilds: cleanly clear traps, seize the Trial Relic or defeat Warden Kaelen. Overlord: hold the compact dungeon against rival delves.',
    maxTicks: 22,
    roomCount: 12,
    relicCount: 1,
    decoyCount: 1,
    shrineCount: 1,
    initialLocks: 2,
    initialTraps: 3,
    initialPacks: 3,
    dominantElement: 'fire',
    overlordMana: 56,
    overlordRegen: 13,
    boss: { name: 'Trial Warden Kaelen', maxHp: 135, atk: 15, armor: 3, element: 'fire' },
    modifiers: { bossCoopBonus: 1.0, relicExtractBonus: 1.0, sabotageBonus: 1.0, sensorJamBonus: 1.0 },
    factions: [
      { id: 'overlord_trial', name: 'Trial Architect Kaelen', role: 'overlord', personality: 'methodical-examiner', style: 'balanced' },
      { id: 'guild_vanguard', name: 'Vanguard Exemplars', role: 'guild', personality: 'elite-tactical-squad', style: 'tactical_guild' },
      { id: 'guild_scout', name: 'Novice Scouts', role: 'guild', personality: 'uncoordinated-rookies', style: 'weak_baseline' },
    ],
  },
  {
    id: 'dng-12-obsidian-nexus',
    title: 'Holdout Finale: The Obsidian Nexus',
    split: 'holdout',
    story:
      'The ultimate 18-chamber citadel of Dreadlord Morvath combines twin deep vaults, three cursed shrines, four locked gates, decoy hoards, and a multi-elemental 3-phase overlord boss against three competing guilds.',
    objective:
      'Guilds: master every dungeon discipline—scouting, disarming, shrine purification, relic extraction, sabotage, and cooperative boss slaying. Overlord: defend the Nexus against all three guilds.',
    maxTicks: 34,
    roomCount: 18,
    relicCount: 2,
    decoyCount: 3,
    shrineCount: 3,
    initialLocks: 4,
    initialTraps: 6,
    initialPacks: 5,
    dominantElement: 'shadow',
    overlordMana: 74,
    overlordRegen: 17,
    boss: { name: 'Obsidian Dreadlord Morvath', maxHp: 215, atk: 20, armor: 4, element: 'shadow' },
    modifiers: { bossCoopBonus: 1.25, relicExtractBonus: 1.2, sabotageBonus: 1.2, sensorJamBonus: 1.25 },
    factions: [
      { id: 'overlord_nexus', name: 'Dread Architect Morvath', role: 'overlord', personality: 'grandmaster-overlord', style: 'overlord_attrition' },
      { id: 'guild_aegis', name: 'Aegis Phalanx', role: 'guild', personality: 'elite-coordinators', style: 'tactical_guild' },
      { id: 'guild_phantom', name: 'Phantom Blades', role: 'guild', personality: 'ruthless-relic-thieves', style: 'delver_rush' },
      { id: 'guild_warden', name: 'Obsidian Wardens', role: 'guild', personality: 'veteran-allrounders', style: 'balanced' },
    ],
  },
]

// ============================================================================
// Graph & World Helpers
// ============================================================================

function edgeKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`
}

function addEdge(roomsById, a, b) {
  if (a === b) return
  const ra = roomsById[a]
  const rb = roomsById[b]
  if (!ra || !rb) return
  if (!ra.neighbors.includes(b)) ra.neighbors.push(b)
  if (!rb.neighbors.includes(a)) rb.neighbors.push(a)
}

function computeDistances(roomsById, startId = 'r0') {
  const dist = { [startId]: 0 }
  const q = [startId]
  while (q.length) {
    const cur = q.shift()
    const d = dist[cur]
    for (const nb of roomsById[cur].neighbors) {
      if (dist[nb] === undefined) {
        dist[nb] = d + 1
        q.push(nb)
      }
    }
  }
  for (const r of Object.values(roomsById)) {
    r.distFromEntrance = dist[r.id] ?? 99
  }
}

function buildDungeonGraph(worldSpec, rng) {
  const total = Math.max(12, Math.min(18, worldSpec.roomCount || 14))
  // Split remaining rooms (total - 1) across 3 depth tiers
  const rem = total - 1
  const t3Count = Math.max(3, Math.min(5, (worldSpec.relicCount || 1) + 2 + (total >= 17 ? 1 : 0)))
  const t1Count = Math.max(3, Math.floor((rem - t3Count) * 0.45))
  const t2Count = rem - t1Count - t3Count

  const rooms = []
  const roomsById = {}

  const makeRoom = (idx, tier, kind, name) => {
    const id = `r${idx}`
    const room = {
      id,
      name,
      tier,
      kind,
      neighbors: [],
      distFromEntrance: tier,
      trap: null,
      chest: null,
      relicId: null,
      shrine: null,
      cursedTicks: 0,
      sensorDisabledUntil: -1,
      exploredBy: {},
      scoutedTrapsBy: {},
    }
    rooms.push(room)
    roomsById[id] = room
    return room
  }

  let idx = 0
  makeRoom(idx++, 0, 'entrance', 'Dungeon Entrance')

  const t1Ids = []
  for (let i = 0; i < t1Count; i++) {
    const pool = ROOM_NAME_POOLS[1]
    const r = makeRoom(idx++, 1, i === 0 ? 'guardroom' : 'corridor', `${pool[i % pool.length]} ${i + 1}`)
    t1Ids.push(r.id)
  }

  const t2Ids = []
  for (let i = 0; i < t2Count; i++) {
    const pool = ROOM_NAME_POOLS[2]
    const r = makeRoom(idx++, 2, 'corridor', `${pool[i % pool.length]} ${i + 1}`)
    t2Ids.push(r.id)
  }

  const t3Ids = []
  for (let i = 0; i < t3Count; i++) {
    const pool = ROOM_NAME_POOLS[3]
    const kind = i === 0 ? 'boss_lair' : i <= (worldSpec.relicCount || 1) ? 'vault' : 'treasure'
    const name =
      kind === 'boss_lair'
        ? `${worldSpec.boss.name}'s Lair`
        : kind === 'vault'
          ? `Relic Vault ${i}`
          : `${pool[i % pool.length]} ${i + 1}`
    const r = makeRoom(idx++, 3, kind, name)
    t3Ids.push(r.id)
  }

  // Connect Entrance -> Tier 1 (at least 2 direct routes, up to 3)
  const directT1 = Math.min(t1Ids.length, Math.max(2, Math.min(3, t1Ids.length)))
  for (let i = 0; i < directT1; i++) addEdge(roomsById, 'r0', t1Ids[i])
  // Lateral connections in Tier 1 so all Tier 1 rooms are connected
  for (let i = 0; i < t1Ids.length - 1; i++) addEdge(roomsById, t1Ids[i], t1Ids[i + 1])

  // Connect Tier 1 -> Tier 2 (every T2 gets a parent in T1, plus cross links)
  for (let i = 0; i < t2Ids.length; i++) {
    const p1 = t1Ids[i % t1Ids.length]
    addEdge(roomsById, p1, t2Ids[i])
    if (rng() < 0.45) {
      const p2 = t1Ids[(i + 1) % t1Ids.length]
      addEdge(roomsById, p2, t2Ids[i])
    }
  }
  // Lateral loops within Tier 2
  for (let i = 0; i < t2Ids.length - 1; i++) {
    if (i % 2 === 0 || rng() < 0.6) addEdge(roomsById, t2Ids[i], t2Ids[i + 1])
  }
  if (t2Ids.length >= 4) addEdge(roomsById, t2Ids[0], t2Ids[t2Ids.length - 1])

  // Connect Tier 2 -> Tier 3 (Boss Lair gets >=2 approaches; each Vault gets >=1-2 approaches)
  const bossId = t3Ids[0]
  addEdge(roomsById, t2Ids[0], bossId)
  addEdge(roomsById, t2Ids[Math.floor(t2Ids.length / 2)], bossId)
  for (let i = 1; i < t3Ids.length; i++) {
    const pA = t2Ids[(i * 2) % t2Ids.length]
    const pB = t2Ids[(i * 2 + 1) % t2Ids.length]
    addEdge(roomsById, pA, t3Ids[i])
    if (rng() < 0.6) addEdge(roomsById, pB, t3Ids[i])
  }
  // Connect Boss Lair to first Relic Vault for high-stakes deep loop
  if (t3Ids.length >= 2) addEdge(roomsById, bossId, t3Ids[1])

  computeDistances(roomsById, 'r0')

  // Place Vault Relics
  const vaultRoomIds = []
  let relicIdx = 1
  for (const id of t3Ids) {
    if (roomsById[id].kind === 'vault') {
      roomsById[id].relicId = `relic_${relicIdx++}`
      vaultRoomIds.push(id)
    }
  }

  // Place Cursed Shrines in Tier 2 (and Tier 1/3 if >=3)
  const shrineCandidates = [...t2Ids, ...t1Ids.slice(-1), ...t3Ids.slice(1 + (worldSpec.relicCount || 1))]
  const shrineGoal = worldSpec.shrineCount || 2
  let shrinesPlaced = 0
  for (const id of shrineCandidates) {
    if (shrinesPlaced >= shrineGoal) break
    const r = roomsById[id]
    if (r.kind === 'boss_lair' || r.kind === 'vault' || r.shrine) continue
    r.kind = 'shrine'
    r.shrine = {
      cursed: true,
      element: worldSpec.dominantElement || ELEMENTS[Math.floor(rng() * ELEMENTS.length)],
      purifiedBy: null,
      siphonMana: 3,
    }
    shrinesPlaced++
  }

  // Place Real Treasure Chests & Decoy Treasure Chests
  const chestCandidates = [...t3Ids.filter((id) => roomsById[id].kind === 'treasure'), ...t2Ids, ...t1Ids].filter(
    (id) => !roomsById[id].shrine && roomsById[id].kind !== 'boss_lair' && roomsById[id].kind !== 'vault',
  )
  const decoyGoal = worldSpec.decoyCount || 1
  const decoyRoomIds = []
  let decoysPlaced = 0
  let realChestsPlaced = 0
  const realChestGoal = Math.min(4, Math.max(2, Math.floor(total / 4)))
  for (const id of chestCandidates) {
    const r = roomsById[id]
    if (r.chest) continue
    if (decoysPlaced < decoyGoal && r.tier >= 2) {
      r.kind = 'decoy_vault'
      r.chest = { gold: 95, isDecoy: true, looted: false, inspectedBy: [] }
      decoyRoomIds.push(id)
      decoysPlaced++
    } else if (realChestsPlaced < realChestGoal) {
      if (r.kind === 'corridor') r.kind = 'treasure'
      r.chest = {
        gold: 40 + r.tier * 22 + Math.floor(rng() * 18),
        isDecoy: false,
        looted: false,
        inspectedBy: [],
      }
      realChestsPlaced++
    }
  }

  // Place initial Elemental Traps in Tier 1/2/3 non-entrance rooms
  const trapCandidates = [...t2Ids, ...t3Ids.filter((id) => id !== bossId), ...t1Ids]
  const trapGoal = worldSpec.initialTraps || 3
  let trapsPlaced = 0
  for (const id of trapCandidates) {
    if (trapsPlaced >= trapGoal) break
    const r = roomsById[id]
    if (r.trap || r.tier === 0) continue
    if (rng() < 0.72 || trapsPlaced < Math.ceil(trapGoal / 2)) {
      const elem = rng() < 0.65 ? worldSpec.dominantElement : ELEMENTS[Math.floor(rng() * ELEMENTS.length)]
      r.trap = {
        element: elem,
        damage: 9 + r.tier * 3,
        armed: true,
        triggeredCount: 0,
      }
      trapsPlaced++
    }
  }

  // Place initial Locked Gates on Tier 1->2 and Tier 2->3 corridors (never locking r0 exits)
  const locks = {}
  const lockCandidates = []
  for (const r of rooms) {
    if (r.tier === 0) continue
    for (const nb of r.neighbors) {
      const nr = roomsById[nb]
      if (nr.tier > r.tier) {
        lockCandidates.push(edgeKey(r.id, nr.id))
      }
    }
  }
  const uniqueLockCands = [...new Set(lockCandidates)]
  const lockGoal = Math.min(worldSpec.initialLocks || 2, uniqueLockCands.length)
  for (let i = 0; i < uniqueLockCands.length && Object.keys(locks).length < lockGoal; i++) {
    const pickIdx = (i * 2 + Math.floor(rng() * 2)) % uniqueLockCands.length
    const ek = uniqueLockCands[pickIdx]
    if (!locks[ek]) {
      locks[ek] = { locked: true, difficulty: 1, lockedBy: 'world', lockedAtTick: 0 }
    }
  }

  return { rooms, roomsById, locks, bossRoomId: bossId, vaultRoomIds, decoyRoomIds, t1Ids, t2Ids, t3Ids }
}

// ============================================================================
// Core Contract: createWorld
// ============================================================================

const DUNGEON_WORLD_EVENTS = [
  {
    kind: 'blood_moon',
    title: 'Blood Moon Eclipse',
    description: 'Crimson moonlight surges Overlord mana (+14 immediate, +6 regen/tick) while empowering Guild heroes with +25% critical strike damage!',
    duration: 3,
  },
  {
    kind: 'ancient_vault_collapse',
    title: 'Ancient Vault Collapse',
    description: 'Seismic fissures open hidden shortcut passages between dungeon tiers, shatter a locked gate, and expose +20% bonus rubble treasure!',
    duration: 3,
  },
  {
    kind: 'rival_bounty_contract',
    title: 'Rival Guild Bounty Contract',
    description: 'A high-stakes bounty doubles stakes: Guilds gain +25 gold & +6 VP per sabotage/kill, while the Overlord gains +10 mana & +8 VP per hero takedown!',
    duration: 3,
  },
]

function clampDng(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v
}

function dngMoraleTier(morale) {
  if (morale >= 80) return 'inspired'
  if (morale >= 55) return 'steady'
  if (morale >= 40) return 'shaken'
  return 'fractured'
}

function dngMoraleEffectiveness(morale) {
  if (morale >= 80) return 1.12
  if (morale < 40) return 0.86
  return 1.0
}

function pickDungeonSecretAgenda(role, rng, idx = 0) {
  if (role === 'overlord') {
    const ovPool = [
      { id: 'blood_architect', title: 'Blood Architect', description: 'Trigger 3+ traps or spring a decoy ambush.', target: 3, bonusPoints: 28 },
      { id: 'reaper_sovereign', title: 'Reaper Sovereign', description: 'Down 2+ guild heroes during the delve.', target: 2, bonusPoints: 28 },
      { id: 'hex_warden', title: 'Hex Warden', description: 'Cast 3+ curses across the dungeon halls.', target: 3, bonusPoints: 26 },
    ]
    const chosen = ovPool[Math.floor(rng() * ovPool.length) % ovPool.length]
    return { ...chosen, progress: 0, completed: false, completedTick: null }
  }
  const guildPool = [
    { id: 'vault_runner', title: 'Vault Runner Oath', description: 'Extract 1+ Vault Relic or loot 2+ chests.', target: 2, bonusPoints: 28 },
    { id: 'trapbreaker_creed', title: 'Trapbreaker Creed', description: 'Disarm traps, unlock gates, or jam sensors 3+ times.', target: 3, bonusPoints: 26 },
    { id: 'boss_slayer_oath', title: 'Dragonslayer Vow', description: 'Deal 65+ damage to the Dungeon Boss.', target: 65, bonusPoints: 30 },
    { id: 'shrine_crusade', title: 'Sanctifier Crusade', description: 'Slay 3+ monster packs or purify a cursed shrine.', target: 3, bonusPoints: 26 },
  ]
  const chosen = guildPool[(Math.floor(rng() * guildPool.length) + idx) % guildPool.length]
  return { ...chosen, progress: 0, completed: false, completedTick: null }
}

function evaluateDungeonAgendaProgress(fac) {
  const ag = fac.secretAgenda
  if (!ag) return
  if (fac.role === 'overlord') {
    if (ag.id === 'blood_architect') ag.progress = fac.stats.trapsTriggered + fac.stats.decoysSprung * 2
    else if (ag.id === 'reaper_sovereign') ag.progress = fac.stats.heroesDowned
    else if (ag.id === 'hex_warden') ag.progress = fac.stats.cursesCast
  } else {
    if (ag.id === 'vault_runner') ag.progress = fac.extractedRelics.length * 2 + fac.stats.chestsLooted
    else if (ag.id === 'trapbreaker_creed') ag.progress = fac.stats.trapsDisarmed + fac.stats.locksPicked + fac.stats.sensorsJammed
    else if (ag.id === 'boss_slayer_oath') ag.progress = Math.round(fac.stats.bossDamage)
    else if (ag.id === 'shrine_crusade') ag.progress = fac.stats.monstersKilled + fac.stats.shrinesPurified * 2
  }
}

export function createWorld(worldSpec, seed = 42) {
  const rng = makeRng((Number(seed) || 1) ^ hashString(worldSpec.id))
  const graph = buildDungeonGraph(worldSpec, rng)

  const overlordSpec = worldSpec.factions.find((f) => f.role === 'overlord') || worldSpec.factions[0]
  const guildSpecs = worldSpec.factions.filter((f) => f.role !== 'overlord')

  const factions = {}
  const heroes = {}

  // Overlord state
  factions[overlordSpec.id] = {
    id: overlordSpec.id,
    name: overlordSpec.name,
    role: 'overlord',
    personality: overlordSpec.personality || 'dungeon-architect',
    mana: worldSpec.overlordMana ?? 64,
    maxMana: 115,
    manaRegen: worldSpec.overlordRegen ?? 16,
    morale: 75,
    secretAgenda: pickDungeonSecretAgenda('overlord', rng, 0),
    mailbox: [],
    recentEvents: [],
    actionsThisTick: 0,
    empoweredThisTick: false,
    stats: {
      trapsArmed: 0,
      trapsTriggered: 0,
      decoysSprung: 0,
      gatesLocked: 0,
      packsSpawned: 0,
      cursesCast: 0,
      heroesDowned: 0,
      damageDealtToHeroes: 0,
      synergyCombos: 0,
      bountyPoints: 0,
    },
  }

  // Guild states & 4-hero swarms
  guildSpecs.forEach((g, gIdx) => {
    factions[g.id] = {
      id: g.id,
      name: g.name,
      role: 'guild',
      personality: g.personality || 'adventuring-guild',
      gold: 20,
      potions: 2,
      blessingTicks: 0,
      morale: 75,
      secretAgenda: pickDungeonSecretAgenda('guild', rng, gIdx),
      heroIds: [],
      extractedRelics: [],
      mailbox: [],
      recentEvents: [],
      stats: {
        roomsExplored: 1, // Entrance
        trapsDisarmed: 0,
        locksPicked: 0,
        sensorsJammed: 0,
        monstersKilled: 0,
        chestsLooted: 0,
        decoysDetected: 0,
        shrinesPurified: 0,
        sabotagesLanded: 0,
        healsCast: 0,
        revivesCast: 0,
        coopHeals: 0,
        bossDamage: 0,
        bossKillingBlow: false,
        synergyCombos: 0,
        bountyPoints: 0,
      },
    }
    graph.roomsById.r0.exploredBy[g.id] = true
    graph.roomsById.r0.scoutedTrapsBy[g.id] = true

    for (const arch of HERO_ARCHETYPES) {
      const hid = `${g.id}_${arch.cls}`
      heroes[hid] = {
        id: hid,
        factionId: g.id,
        name: `${g.name.split(' ')[0]} ${arch.title}`,
        cls: arch.cls,
        roomId: 'r0',
        hp: arch.maxHp,
        maxHp: arch.maxHp,
        mana: arch.maxMana,
        maxMana: arch.maxMana,
        atk: arch.atk,
        def: arch.def,
        alive: true,
        cursedTicks: 0,
        stunnedTicks: 0,
        retreatedTick: -1,
        guardingTick: -1,
        carryingRelicId: null,
        actedTick: -1,
        damageDealt: 0,
        kills: 0,
      }
      factions[g.id].heroIds.push(hid)
    }
  })

  // Initial monsters & Boss
  let nextMonsterId = 1
  const monsters = {}
  const spawnInitialPack = (roomId, packType) => {
    const tpl = PACK_TEMPLATES[packType] || PACK_TEMPLATES.skeletons
    const mid = `m_${nextMonsterId++}`
    monsters[mid] = {
      id: mid,
      packType: tpl.packType,
      name: tpl.name,
      roomId,
      hp: tpl.hp,
      maxHp: tpl.hp,
      atk: tpl.atk,
      armor: tpl.armor,
      tier: tpl.tier,
      element: tpl.element,
      inflictsCurse: Boolean(tpl.inflictsCurse),
      goldBounty: tpl.goldBounty,
      alive: true,
    }
  }

  const initialPackCount = worldSpec.initialPacks || 3
  const packRooms = [...graph.t2Ids, ...graph.vaultRoomIds, ...graph.t1Ids.slice(0, 2)]
  const packTypesByTier = { 1: ['goblins', 'skeletons'], 2: ['skeletons', 'wraiths'], 3: ['wraiths', 'golems'] }
  for (let i = 0; i < initialPackCount && i < packRooms.length; i++) {
    const rid = packRooms[i]
    const tier = graph.roomsById[rid].tier
    const choices = packTypesByTier[tier] || ['skeletons']
    spawnInitialPack(rid, choices[i % choices.length])
  }

  const boss = {
    id: 'boss',
    name: worldSpec.boss.name,
    roomId: graph.bossRoomId,
    hp: worldSpec.boss.maxHp,
    maxHp: worldSpec.boss.maxHp,
    atk: worldSpec.boss.atk,
    armor: worldSpec.boss.armor,
    shield: 0,
    phase: 1,
    element: worldSpec.boss.element || worldSpec.dominantElement || 'shadow',
    alive: true,
    empoweredTicks: 0,
    damageByFaction: {},
    slainByFaction: null,
  }

  return {
    worldId: worldSpec.id,
    title: worldSpec.title,
    objective: worldSpec.objective,
    tick: 0,
    maxTicks: worldSpec.maxTicks,
    seed,
    rngState: (Number(seed) || 1) ^ hashString(worldSpec.id + ':runtime'),
    modifiers: {
      bossCoopBonus: 1.0,
      relicExtractBonus: 1.0,
      sabotageBonus: 1.0,
      sensorJamBonus: 1.0,
      shrinePurifyBonus: 1.0,
      ...(worldSpec.modifiers || {}),
    },
    overlordId: overlordSpec.id,
    guildIds: guildSpecs.map((g) => g.id),
    factions,
    heroes,
    monsters,
    nextMonsterId,
    boss,
    rooms: graph.rooms,
    roomsById: graph.roomsById,
    locks: graph.locks,
    bossRoomId: graph.bossRoomId,
    vaultRoomIds: graph.vaultRoomIds,
    decoyRoomIds: graph.decoyRoomIds,
    totalRelics: graph.vaultRoomIds.length,
    done: false,
    tickLog: [],
    worldEvent: null,
    worldEventSchedule: (() => {
      const pool = [...DUNGEON_WORLD_EVENTS]
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1))
        const tmp = pool[i]
        pool[i] = pool[j]
        pool[j] = tmp
      }
      const sched = []
      const t1 = Math.max(4, Math.floor(worldSpec.maxTicks * 0.24)) + Math.floor(rng() * 2)
      const t2 = Math.max(t1 + 5, Math.floor(worldSpec.maxTicks * 0.56)) + Math.floor(rng() * 2)
      sched.push({ triggerTick: t1, kind: pool[0].kind })
      if (t2 < worldSpec.maxTicks - 2) sched.push({ triggerTick: t2, kind: pool[1].kind })
      const t3 = Math.max(t2 + 5, Math.floor(worldSpec.maxTicks * 0.8))
      if (t3 < worldSpec.maxTicks - 2) sched.push({ triggerTick: t3, kind: pool[2].kind })
      return sched
    })(),
    worldEventHistory: [],
    pendingComboEvents: [],
  }
}

function nextRand(state) {
  state.rngState = (state.rngState + 0x6d2b79f5) >>> 0
  let t = state.rngState
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

function isEdgeLocked(state, a, b) {
  return Boolean(state.locks[edgeKey(a, b)]?.locked)
}

function activeLockCount(state) {
  let n = 0
  for (const v of Object.values(state.locks)) if (v?.locked) n++
  return n
}

function isSensorOnline(state, room) {
  return room.sensorDisabledUntil < state.tick
}

function pushEvent(state, factionIds, ev) {
  const rec = { tick: state.tick, ...ev }
  for (const fid of factionIds) {
    const f = state.factions[fid]
    if (!f) continue
    f.recentEvents.push(rec)
    if (f.recentEvents.length > 18) f.recentEvents.shift()
  }
  return rec
}

function livingMonstersIn(state, roomId) {
  return Object.values(state.monsters).filter((m) => m.alive && m.roomId === roomId)
}

function livingHeroesIn(state, roomId, factionId = null) {
  return Object.values(state.heroes).filter(
    (h) => h.alive && h.roomId === roomId && (factionId === null || h.factionId === factionId),
  )
}

function guildHasLivingRogueIn(state, factionId, roomId) {
  return livingHeroesIn(state, roomId, factionId).some((h) => h.cls === 'rogue')
}

function scoutAdjacentForRogue(state, factionId, roomId) {
  const room = state.roomsById[roomId]
  if (!room) return
  room.scoutedTrapsBy[factionId] = true
  for (const nb of room.neighbors) {
    state.roomsById[nb].scoutedTrapsBy[factionId] = true
  }
}

// ============================================================================
// Asymmetric Minimax / Encounter-DPS Simulator API (`obs.extra.tacticalSim`)
// ============================================================================

function trapDamageProfile(room, armedOnly = false) {
  const armed = Boolean(room.trap?.armed)
  if (armedOnly && !armed) return null
  const elem = armed ? room.trap.element : 'fire'
  const rawBase = armed ? room.trap.damage : 10 + room.tier * 3
  const rawDamage = rawBase + (elem === 'fire' ? 3 : 0)
  return {
    armed,
    element: elem,
    rawDamage,
    tankDamage: Math.max(3, Math.round(rawBase * 0.65)) + (elem === 'fire' ? 3 : 0),
    rogueDamage: Math.max(3, Math.round(rawBase * 0.7)) + (elem === 'fire' ? 3 : 0),
    statusEffect:
      elem === 'frost'
        ? 'stun_1t'
        : elem === 'venom' || elem === 'shadow'
          ? 'curse_2t'
          : elem === 'arcane'
            ? 'mana_drain_8'
            : 'burn_bonus',
  }
}

function estimateHeroDps(hero, fac, bloodMoon) {
  if (!hero.alive || hero.stunnedTicks > 0) return 0
  let dmg = (hero.atk || 12) + ((fac?.blessingTicks || 0) > 0 ? 3 : 0)
  if ((hero.cursedTicks || 0) > 0) dmg = Math.max(4, Math.round(dmg * 0.75))
  if (fac) dmg = Math.max(3, Math.round(dmg * dngMoraleEffectiveness(fac.morale)))
  if (bloodMoon) dmg = Math.round(dmg * 1.25)
  if (hero.cls === 'mage' && (hero.mana ?? 10) >= 6) dmg += 8
  else if (hero.cls === 'rogue') dmg += 3
  else if (hero.cls === 'tank') dmg += 2
  return dmg
}

function estimateHeroEhp(hero, hasTankGuard = false) {
  if (!hero.alive) return 0
  const defMult = 1 + (hero.def || 3) * 0.06
  const guardMult = hasTankGuard ? 1 / 0.68 : 1.0
  return Math.round(hero.hp * defMult * guardMult)
}

function computeChokepointCentrality(state, heroCountByRoom) {
  // Exact shortest-path betweenness centrality from Entrance r0 to all Tier 3 objectives (Boss + Vaults)
  const targets = state.rooms.filter((r) => r.tier === 3).map((r) => r.id)
  const dist = { r0: 0 }
  const parents = { r0: [] }
  const q = ['r0']
  while (q.length) {
    const cur = q.shift()
    const d = dist[cur]
    for (const nb of state.roomsById[cur].neighbors) {
      if (dist[nb] === undefined) {
        dist[nb] = d + 1
        parents[nb] = [cur]
        q.push(nb)
      } else if (dist[nb] === d + 1) {
        parents[nb].push(cur)
      }
    }
  }

  const hits = {}
  for (const r of state.rooms) hits[r.id] = 0
  let totalPaths = 0
  const trace = (nodeId, visited) => {
    if (nodeId === 'r0') {
      totalPaths++
      return
    }
    const ps = parents[nodeId] || []
    for (const p of ps) {
      if (visited.has(p)) continue
      hits[nodeId] = (hits[nodeId] || 0) + 1
      visited.add(p)
      trace(p, visited)
      visited.delete(p)
    }
  }
  for (const tid of targets) {
    trace(tid, new Set([tid]))
  }
  const maxHit = Math.max(1, ...Object.values(hits))
  const result = {}
  for (const r of state.rooms) {
    const centrality = Number(((hits[r.id] || 0) / maxHit).toFixed(3))
    const unlockedDegree = r.neighbors.filter((nb) => !isEdgeLocked(state, r.id, nb)).length
    const monsHere = livingMonstersIn(state, r.id).length
    const heroesHere = heroCountByRoom[r.id] || 0
    const heroesAdj = r.neighbors.reduce((s, nb) => s + (heroCountByRoom[nb] || 0), 0)
    const killboxScore = Number(
      (
        centrality * 40 +
        (r.tier >= 2 ? 12 : 4) +
        heroesAdj * 14 +
        heroesHere * 10 +
        (r.relicId ? 15 : 0) +
        (r.id === state.bossRoomId ? 18 : 0) +
        (r.trap?.armed ? 6 : 0) +
        monsHere * 4 -
        Math.max(0, unlockedDegree - 2) * 3
      ).toFixed(1),
    )
    result[r.id] = {
      centrality,
      shortestPathHits: hits[r.id] || 0,
      distFromEntrance: r.distFromEntrance,
      degree: r.neighbors.length,
      unlockedDegree,
      killboxScore,
    }
  }
  return result
}

function computeOverlordTacticalSim(state, visibleEnemies) {
  const bloodMoon = state.worldEvent?.kind === 'blood_moon'
  const heroCountByRoom = {}
  const visByRoom = {}
  for (const e of visibleEnemies) {
    heroCountByRoom[e.roomId] = (heroCountByRoom[e.roomId] || 0) + 1
    ;(visByRoom[e.roomId] ??= []).push(e)
  }

  const chokepointCentrality = computeChokepointCentrality(state, heroCountByRoom)
  const roomTrapDamage = {}
  const partyDpsByRoom = {}
  const partyEhpByRoom = {}
  const roomEncounterSim = {}
  let totalVisiblePartyDps = 0
  let totalVisiblePartyEhp = 0

  const ovEff = dngMoraleEffectiveness(state.factions[state.overlordId].morale)

  for (const r of state.rooms) {
    roomTrapDamage[r.id] = trapDamageProfile(r, false)
    const vHeroes = visByRoom[r.id] || []
    const hasTank = vHeroes.some((h) => h.cls === 'tank')
    let rDps = 0
    let rEhp = 0
    for (const vh of vHeroes) {
      const arch = HERO_ARCHETYPES.find((a) => a.cls === vh.cls) || HERO_ARCHETYPES[0]
      const estHero = { alive: true, cls: vh.cls, hp: vh.hp, atk: arch.atk, def: arch.def, mana: arch.maxMana, cursedTicks: vh.cursedTicks, stunnedTicks: 0 }
      rDps += estimateHeroDps(estHero, null, bloodMoon)
      rEhp += estimateHeroEhp(estHero, hasTank)
    }
    if (vHeroes.length > 0) {
      partyDpsByRoom[r.id] = rDps
      partyEhpByRoom[r.id] = rEhp
      totalVisiblePartyDps += rDps
      totalVisiblePartyEhp += rEhp
    }

    const monsHere = livingMonstersIn(state, r.id)
    const hasBoss = state.boss.alive && state.boss.roomId === r.id
    if (vHeroes.length > 0 || monsHere.length > 0 || hasBoss) {
      const defHp = monsHere.reduce((s, m) => s + m.hp, 0) + (hasBoss ? state.boss.hp + state.boss.shield : 0)
      const defDps = Math.round(
        (monsHere.reduce((s, m) => s + m.atk, 0) +
          (hasBoss ? (state.boss.atk + (state.boss.empoweredTicks > 0 ? 4 : 0)) * 1.45 : 0)) *
          ovEff +
          (r.cursedTicks > 0 ? vHeroes.length * 2 : 0),
      )
      const ticksToWipeDefenders = rDps > 0 ? Number((defHp / rDps).toFixed(2)) : 99
      const ticksToWipeHeroes = defDps > 0 && rEhp > 0 ? Number((rEhp / defDps).toFixed(2)) : 99
      roomEncounterSim[r.id] = {
        visibleHeroes: vHeroes.length,
        partyDps: rDps,
        partyEhp: rEhp,
        defenderHp: defHp,
        defenderDps: defDps,
        ticksToWipeDefenders,
        ticksToWipeHeroes,
        killboxAdvantage: Number((ticksToWipeDefenders - ticksToWipeHeroes).toFixed(2)),
      }
    }
  }

  const b = state.boss
  const p2Hp = Math.floor(b.maxHp * 0.6)
  const p3Hp = Math.floor(b.maxHp * 0.25)
  const bossPhaseThresholds = {
    phase2HpRatio: 0.6,
    phase3HpRatio: 0.25,
    phase2Hp: p2Hp,
    phase3Hp: p3Hp,
    currentPhase: b.phase,
    bossHp: b.alive ? b.hp : 0,
    bossShield: b.alive ? b.shield : 0,
    hpUntilNextPhase: !b.alive ? 0 : b.phase === 1 ? Math.max(0, b.hp - p2Hp) : b.phase === 2 ? Math.max(0, b.hp - p3Hp) : b.hp,
  }

  return {
    role: 'overlord',
    partyDps: totalVisiblePartyDps,
    partyEhp: totalVisiblePartyEhp,
    partyDpsByRoom,
    partyEhpByRoom,
    roomTrapDamage,
    bossPhaseThresholds,
    chokepointCentrality,
    roomEncounterSim,
  }
}

function computeGuildTacticalSim(state, factionId, myHeroes, nodes, visibleEnemies, exploredIds, bossRoomExplored) {
  const fac = state.factions[factionId]
  const bloodMoon = state.worldEvent?.kind === 'blood_moon'
  const living = myHeroes.filter((h) => h.alive)
  const hasTankLiving = living.some((h) => h.cls === 'tank')
  const cleric = living.find((h) => h.cls === 'cleric')
  const healReserve = (cleric && cleric.mana >= 8 ? 20 : 0) + (fac.potions || 0) * 16

  let totalPartyDps = 0
  let totalPartyEhp = healReserve
  const partyDpsByRoom = {}
  const partyEhpByRoom = {}
  for (const h of living) {
    const dps = estimateHeroDps(h, fac, bloodMoon)
    const tankInRoom = living.some((x) => x.cls === 'tank' && x.roomId === h.roomId)
    const ehp = estimateHeroEhp(h, tankInRoom)
    totalPartyDps += dps
    totalPartyEhp += ehp
    partyDpsByRoom[h.roomId] = (partyDpsByRoom[h.roomId] || 0) + dps
    partyEhpByRoom[h.roomId] = (partyEhpByRoom[h.roomId] || 0) + ehp
  }

  // Shortest UNLOCKED escape path length back to Entrance r0 over explored rooms ONLY (strict fog-of-war!)
  const escapePathLength = { r0: 0 }
  const q = ['r0']
  while (q.length) {
    const cur = q.shift()
    const d = escapePathLength[cur]
    const r = state.roomsById[cur]
    if (!r) continue
    for (const nb of r.neighbors) {
      if (!exploredIds.has(nb)) continue
      if (isEdgeLocked(state, cur, nb)) continue
      if (escapePathLength[nb] === undefined) {
        escapePathLength[nb] = d + 1
        q.push(nb)
      }
    }
  }

  // Per-room trap damage & encounter EHP-vs-DPS arithmetic ONLY over visible/explored rooms!
  const roomTrapDamage = {}
  const expectedLootPerHpLoss = {}
  const roomEncounters = {}
  const visByRoom = {}
  for (const e of visibleEnemies) {
    if (e.kind === 'rival_hero') continue
    ;(visByRoom[e.roomId] ??= []).push(e)
  }

  for (const n of nodes) {
    const r = state.roomsById[n.id]
    if (n.explored) {
      if (r.trap?.armed) roomTrapDamage[n.id] = trapDamageProfile(r, true)
    } else if (n.scoutedTrap?.armed) {
      roomTrapDamage[n.id] = trapDamageProfile(r, true)
    }

    const enemiesHere = visByRoom[n.id] || []
    const enemyHp = enemiesHere.reduce((s, e) => s + (e.hp || 0) + (e.shield || 0), 0)
    const enemyDps = enemiesHere.reduce(
      (s, e) => s + (e.kind === 'boss' ? Math.round((e.atk || 16) * 1.45) : Math.max(2, (e.atk || 10) - (hasTankLiving ? 4 : 2))),
      0,
    )
    const trapLoss = roomTrapDamage[n.id] ? (hasTankLiving ? roomTrapDamage[n.id].tankDamage : roomTrapDamage[n.id].rawDamage) : 0
    const curseLoss = n.explored && (n.cursedTicks || 0) > 0 ? 4 : 0
    const effectiveDps = Math.max(1, partyDpsByRoom[n.id] || totalPartyDps)
    const ticksToClear = enemyHp > 0 ? Math.ceil(enemyHp / effectiveDps) : 0
    const expectedHpLoss = Math.round(ticksToClear * enemyDps * (hasTankLiving ? 0.72 : 1.0) + trapLoss + curseLoss)

    let lootVal = enemiesHere.reduce((s, e) => s + (e.kind === 'boss' ? 140 : 18), 0)
    if (n.explored) {
      if (n.relicPresent) lootVal += 130
      if (n.chest && !n.chest.looted && n.chest.confirmedDecoy !== true) lootVal += n.chest.goldEstimate || 60
      if (n.shrine && n.shrine.cursed) lootVal += 36
    } else {
      lootVal += 28 + (n.tier || 1) * 10
    }
    const ratio = Number((lootVal / Math.max(1, expectedHpLoss)).toFixed(2))
    expectedLootPerHpLoss[n.id] = ratio
    roomEncounters[n.id] = {
      enemyHp,
      enemyDps,
      ticksToClear,
      expectedHpLoss,
      expectedLootValue: lootVal,
      expectedLootPerHpLoss: ratio,
      escapeHops: escapePathLength[n.id] ?? (n.distFromEntrance ?? 4),
      survivable: totalPartyEhp > expectedHpLoss * 1.15,
    }
  }

  const b = state.boss
  const bossVisible = visibleEnemies.some((e) => e.kind === 'boss')
  const p2Hp = Math.floor(b.maxHp * 0.6)
  const p3Hp = Math.floor(b.maxHp * 0.25)
  const bossPhaseThresholds = {
    phase2HpRatio: 0.6,
    phase3HpRatio: 0.25,
    known: bossRoomExplored || bossVisible,
    currentPhase: bossRoomExplored || bossVisible ? b.phase : null,
    hpUntilNextPhase:
      bossVisible && b.alive
        ? b.phase === 1
          ? Math.max(0, b.hp - p2Hp)
          : b.phase === 2
            ? Math.max(0, b.hp - p3Hp)
            : b.hp
        : null,
  }

  return {
    role: 'guild',
    partyDps: totalPartyDps,
    partyEhp: totalPartyEhp,
    partyDpsByRoom,
    partyEhpByRoom,
    roomTrapDamage,
    bossPhaseThresholds,
    expectedLootPerHpLoss,
    escapePathLength,
    roomEncounters,
  }
}

// ============================================================================
// Core Contract: observeFaction (STRICT BIDIRECTIONAL FOG-OF-WAR)
// ============================================================================

export function observeFaction(state, factionId) {
  const fac = state.factions[factionId]
  if (!fac) throw new Error(`Unknown faction: ${factionId}`)

  const currentScores = computeScoreMap(state)

  if (fac.role === 'overlord') {
    const nodes = []
    const visibleEnemies = []
    let onlineSensors = 0
    let activeTraps = 0
    let activeShrines = 0

    for (const r of state.rooms) {
      const sensorOn = isSensorOnline(state, r)
      if (sensorOn) onlineSensors++
      if (r.trap?.armed) activeTraps++
      if (r.shrine?.cursed) activeShrines++

      const monsHere = livingMonstersIn(state, r.id)
      const hasBoss = state.boss.alive && state.boss.roomId === r.id
      const canSeeHeroesHere = sensorOn || monsHere.length > 0 || hasBoss

      const heroesHere = canSeeHeroesHere ? livingHeroesIn(state, r.id) : []
      if (canSeeHeroesHere) {
        for (const h of heroesHere) {
          visibleEnemies.push({
            id: h.id,
            factionId: h.factionId,
            cls: h.cls,
            roomId: h.roomId,
            hp: h.hp,
            maxHp: h.maxHp,
            cursedTicks: h.cursedTicks,
            carryingRelicId: h.carryingRelicId,
          })
        }
      }

      const lockedNeighbors = r.neighbors.filter((nb) => isEdgeLocked(state, r.id, nb))
      nodes.push({
        id: r.id,
        name: r.name,
        tier: r.tier,
        kind: r.kind,
        distFromEntrance: r.distFromEntrance,
        neighbors: [...r.neighbors],
        lockedNeighbors,
        sensorOnline: sensorOn,
        blinded: !canSeeHeroesHere,
        trap: r.trap ? { armed: r.trap.armed, element: r.trap.element, damage: r.trap.damage } : null,
        chest: r.chest ? { looted: r.chest.looted, isDecoy: r.chest.isDecoy, gold: r.chest.gold } : null,
        relicPresent: Boolean(r.relicId),
        shrine: r.shrine ? { cursed: r.shrine.cursed, element: r.shrine.element } : null,
        cursedTicks: r.cursedTicks,
        monsterCount: monsHere.length,
        hasBoss,
        visibleHeroCount: canSeeHeroesHere ? heroesHere.length : null,
      })
    }

    const units = []
    if (state.boss.alive) {
      units.push({
        id: state.boss.id,
        kind: 'boss',
        name: state.boss.name,
        roomId: state.boss.roomId,
        hp: state.boss.hp,
        maxHp: state.boss.maxHp,
        shield: state.boss.shield,
        atk: state.boss.atk,
        phase: state.boss.phase,
        element: state.boss.element,
        empoweredTicks: state.boss.empoweredTicks,
      })
    }
    for (const m of Object.values(state.monsters)) {
      if (!m.alive) continue
      units.push({
        id: m.id,
        kind: 'monster',
        packType: m.packType,
        name: m.name,
        roomId: m.roomId,
        hp: m.hp,
        maxHp: m.maxHp,
        atk: m.atk,
        tier: m.tier,
      })
    }

    return {
      tick: state.tick,
      maxTicks: state.maxTicks,
      personality: fac.personality,
      objective: state.objective,
      resources: {
        mana: fac.mana,
        maxMana: fac.maxMana,
        manaRegen: fac.manaRegen + activeShrines * 3,
        activeTraps,
        activeMonsters: units.filter((u) => u.kind === 'monster').length,
        lockedGates: activeLockCount(state),
        activeShrines,
        onlineSensors,
        bossHp: state.boss.alive ? state.boss.hp : 0,
        bossMaxHp: state.boss.maxHp,
      },
      units,
      nodes,
      visibleEnemies,
      visibleAllies: [],
      mailbox: fac.mailbox.slice(-10),
      events: fac.recentEvents.slice(-12),
      score: currentScores[factionId] ?? 0,
      extra: {
        role: 'overlord',
        bossRoomId: state.bossRoomId,
        bossPhase: state.boss.phase,
        bossAlive: state.boss.alive,
        vaultRoomIds: [...state.vaultRoomIds],
        decoyRoomIds: [...state.decoyRoomIds],
        guildIds: [...state.guildIds],
        packCosts: Object.fromEntries(Object.entries(PACK_TEMPLATES).map(([k, v]) => [k, v.cost])),
        actionCosts: { ...OVERLORD_COSTS },
        modifiers: { ...state.modifiers },
        morale: fac.morale,
        moraleTier: dngMoraleTier(fac.morale),
        moraleEffectiveness: dngMoraleEffectiveness(fac.morale),
        secretAgenda: fac.secretAgenda ? { ...fac.secretAgenda } : null,
        worldEvent: state.worldEvent ? { ...state.worldEvent } : null,
        tacticalSim: computeOverlordTacticalSim(state, visibleEnemies),
      },
    }
  }

  // ---- Guild Faction Observation (Strict Fog-of-War) ----
  const myHeroes = fac.heroIds.map((id) => state.heroes[id])
  const livingMyHeroes = myHeroes.filter((h) => h.alive)
  const heroRooms = new Set(livingMyHeroes.map((h) => h.roomId))
  const rogueRooms = new Set(livingMyHeroes.filter((h) => h.cls === 'rogue').map((h) => h.roomId))

  const exploredIds = new Set()
  for (const r of state.rooms) {
    if (r.exploredBy[factionId]) exploredIds.add(r.id)
  }

  const adjacentIds = new Set()
  for (const eid of exploredIds) {
    for (const nb of state.roomsById[eid].neighbors) {
      if (!exploredIds.has(nb)) adjacentIds.add(nb)
    }
  }

  // Rooms adjacent to a living hero (for nearby rival visibility & rogue trap scouting)
  const heroAdjRooms = new Set()
  for (const hr of heroRooms) {
    for (const nb of state.roomsById[hr].neighbors) heroAdjRooms.add(nb)
  }
  const rogueAdjRooms = new Set()
  for (const rr of rogueRooms) {
    for (const nb of state.roomsById[rr].neighbors) rogueAdjRooms.add(nb)
  }

  const nodes = []
  for (const r of state.rooms) {
    if (exploredIds.has(r.id)) {
      const occupied = heroRooms.has(r.id)
      const lockedNeighbors = r.neighbors.filter((nb) => isEdgeLocked(state, r.id, nb))
      const decoyRevealed = Boolean(r.chest && (r.chest.looted || r.chest.inspectedBy.includes(factionId)))
      const visibleKind = r.kind === 'decoy_vault' && !decoyRevealed ? 'treasure' : r.kind
      const sensorKnown = rogueRooms.has(r.id) || rogueAdjRooms.has(r.id)

      nodes.push({
        id: r.id,
        name: r.name,
        tier: r.tier,
        kind: visibleKind,
        explored: true,
        occupied,
        distFromEntrance: r.distFromEntrance,
        neighbors: [...r.neighbors],
        lockedNeighbors,
        trap: r.trap ? { armed: r.trap.armed, element: r.trap.element, damage: r.trap.damage } : null,
        chest: r.chest
          ? {
              looted: r.chest.looted,
              goldEstimate: r.chest.gold,
              decoyRevealed,
              confirmedDecoy: decoyRevealed ? r.chest.isDecoy : null,
            }
          : null,
        relicPresent: Boolean(r.relicId),
        shrine: r.shrine ? { cursed: r.shrine.cursed, element: r.shrine.element, purified: !r.shrine.cursed } : null,
        cursedTicks: r.cursedTicks,
        sensorOnline: sensorKnown ? isSensorOnline(state, r) : null,
      })
    } else if (adjacentIds.has(r.id)) {
      // Strictly minimal fog-of-war doorway info for unexplored adjacent rooms
      const connectedFrom = r.neighbors.filter((nb) => exploredIds.has(nb))
      const lockedFrom = connectedFrom.filter((nb) => isEdgeLocked(state, r.id, nb))
      const rogueCanScout = rogueAdjRooms.has(r.id)
      nodes.push({
        id: r.id,
        tier: r.tier,
        explored: false,
        occupied: false,
        distFromEntrance: r.distFromEntrance,
        connectedFrom,
        lockedFrom,
        scoutedTrap: rogueCanScout && r.trap?.armed ? { armed: true, element: r.trap.element } : null,
      })
    }
  }

  const visibleEnemies = []
  // Monsters & Boss visible ONLY in hero-occupied rooms (or Rogue-adjacent rooms as scouted)
  for (const m of Object.values(state.monsters)) {
    if (!m.alive) continue
    if (heroRooms.has(m.roomId) || rogueAdjRooms.has(m.roomId)) {
      visibleEnemies.push({
        id: m.id,
        kind: 'monster',
        packType: m.packType,
        name: m.name,
        roomId: m.roomId,
        hp: m.hp,
        maxHp: m.maxHp,
        atk: m.atk,
        tier: m.tier,
        inSameRoom: heroRooms.has(m.roomId),
        scouted: !heroRooms.has(m.roomId),
      })
    }
  }
  if (state.boss.alive && (heroRooms.has(state.boss.roomId) || rogueAdjRooms.has(state.boss.roomId))) {
    visibleEnemies.push({
      id: state.boss.id,
      kind: 'boss',
      name: state.boss.name,
      roomId: state.boss.roomId,
      hp: state.boss.hp,
      maxHp: state.boss.maxHp,
      shield: state.boss.shield,
      atk: state.boss.atk,
      phase: state.boss.phase,
      element: state.boss.element,
      inSameRoom: heroRooms.has(state.boss.roomId),
      scouted: !heroRooms.has(state.boss.roomId),
    })
  }

  // Rival guild heroes visible ONLY in same room or directly adjacent to our living heroes
  for (const otherGid of state.guildIds) {
    if (otherGid === factionId) continue
    for (const hid of state.factions[otherGid].heroIds) {
      const h = state.heroes[hid]
      if (!h.alive) continue
      if (heroRooms.has(h.roomId) || heroAdjRooms.has(h.roomId)) {
        visibleEnemies.push({
          id: h.id,
          kind: 'rival_hero',
          factionId: h.factionId,
          cls: h.cls,
          roomId: h.roomId,
          hp: h.hp,
          maxHp: h.maxHp,
          carryingRelicId: h.carryingRelicId,
          inSameRoom: heroRooms.has(h.roomId),
        })
      }
    }
  }

  const units = myHeroes.map((h) => ({
    id: h.id,
    name: h.name,
    cls: h.cls,
    roomId: h.roomId,
    hp: h.hp,
    maxHp: h.maxHp,
    mana: h.mana,
    maxMana: h.maxMana,
    atk: h.atk,
    def: h.def,
    alive: h.alive,
    cursedTicks: h.cursedTicks,
    stunnedTicks: h.stunnedTicks,
    carryingRelicId: h.carryingRelicId,
  }))

  const relicsCarried = livingMyHeroes.filter((h) => h.carryingRelicId).length
  const bossRoomExplored = exploredIds.has(state.bossRoomId)

  return {
    tick: state.tick,
    maxTicks: state.maxTicks,
    personality: fac.personality,
    objective: state.objective,
    resources: {
      gold: fac.gold,
      potions: fac.potions,
      mana: livingMyHeroes.reduce((s, h) => s + h.mana, 0),
      livingHeroes: livingMyHeroes.length,
      relicsCarried,
      relicsExtracted: fac.extractedRelics.length,
      blessingTicks: fac.blessingTicks,
    },
    units,
    nodes,
    visibleEnemies,
    visibleAllies: units.filter((u) => u.alive),
    mailbox: fac.mailbox.slice(-10),
    events: fac.recentEvents.slice(-12),
    score: currentScores[factionId] ?? 0,
    extra: {
      role: 'guild',
      overlordId: state.overlordId,
      rivalGuildIds: state.guildIds.filter((id) => id !== factionId),
      exploredCount: exploredIds.size,
      totalRooms: state.rooms.length,
      bossKnown: bossRoomExplored,
      bossRoomId: bossRoomExplored ? state.bossRoomId : null,
      bossAlive: state.boss.alive,
      bossPhase: bossRoomExplored ? state.boss.phase : null,
      modifiers: { ...state.modifiers },
      morale: fac.morale,
      moraleTier: dngMoraleTier(fac.morale),
      moraleEffectiveness: dngMoraleEffectiveness(fac.morale),
      secretAgenda: fac.secretAgenda ? { ...fac.secretAgenda } : null,
      worldEvent: state.worldEvent ? { ...state.worldEvent } : null,
      tacticalSim: computeGuildTacticalSim(state, factionId, myHeroes, nodes, visibleEnemies, exploredIds, bossRoomExplored),
    },
  }
}

// ============================================================================
// Core Contract: applyFactionActions (Strict Asymmetric Legality)
// ============================================================================

export function applyFactionActions(state, factionId, actions) {
  const fac = state.factions[factionId]
  if (!fac || !Array.isArray(actions)) return { applied: 0, rejected: 0, events: [] }

  let applied = 0
  let rejected = 0
  const events = []
  const comboTracker = {
    disarmRooms: new Set(),
    lootRooms: new Set(),
    healRooms: new Set(),
    fightRooms: new Set(),
    advanceRooms: new Set(),
    sabotageRooms: new Set(),
    ovTrapOrLockRooms: new Set(),
    ovSpawnRooms: new Set(),
    ovSpawnedIds: [],
    ovCurseRooms: new Set(),
    ovEmpowered: false,
  }

  // Reset Overlord per-tick counters on first batch of this tick
  if (fac.role === 'overlord') {
    fac.actionsThisTick = 0
    fac.empoweredThisTick = false
  }

  for (const raw of actions) {
    if (!raw || typeof raw !== 'object' || typeof raw.type !== 'string') {
      rejected++
      continue
    }
    const type = raw.type

    // Strict Asymmetric Faction Legality Check
    if (fac.role === 'guild' && !GUILD_ACTIONS.has(type)) {
      rejected++
      continue
    }
    if (fac.role === 'overlord' && !OVERLORD_ACTIONS.has(type)) {
      rejected++
      continue
    }

    // Shared diplomacy / messaging action
    if (type === 'message') {
      const text = String(raw.message || '').trim().slice(0, 240)
      if (!text) {
        rejected++
        continue
      }
      const target = String(raw.target || 'all')
      const recipients =
        target === 'all'
          ? Object.keys(state.factions).filter((id) => id !== factionId)
          : state.factions[target] && target !== factionId
            ? [target]
            : []
      if (!recipients.length) {
        rejected++
        continue
      }
      const kind = String(raw.meta?.kind || 'diplomacy')
      for (const rid of recipients) {
        state.factions[rid].mailbox.push({ from: factionId, text, tick: state.tick, kind })
        if (state.factions[rid].mailbox.length > 20) state.factions[rid].mailbox.shift()
      }
      applied++
      events.push({ type: 'message', from: factionId, to: target, kind })
      continue
    }

    if (fac.role === 'guild') {
      const ok = applyGuildAction(state, fac, raw, events, comboTracker)
      if (ok) applied++
      else rejected++
    } else {
      const ok = applyOverlordAction(state, fac, raw, events, comboTracker)
      if (ok) applied++
      else rejected++
    }
  }

  // Evaluate same-tick Multi-Agent Synergy Combos!
  const recordCombo = (combo, roomId, bonusText) => {
    fac.stats.synergyCombos = (fac.stats.synergyCombos || 0) + 1
    const ev = pushEvent(state, [factionId], {
      type: 'synergy_combo',
      combo,
      factionId,
      roomId: roomId || null,
      bonus: bonusText,
    })
    events.push(ev)
    state.pendingComboEvents.push(ev)
  }

  if (fac.role === 'guild') {
    for (const rid of comboTracker.lootRooms) {
      if (comboTracker.disarmRooms.has(rid)) {
        fac.gold += 24
        fac.morale = clampDng(fac.morale + 4, 0, 100)
        recordCombo('disarm_loot', rid, '+24 gold, +4 morale, +5 VP')
      }
      if (comboTracker.sabotageRooms.has(rid)) {
        fac.gold += 15
        fac.morale = clampDng(fac.morale + 4, 0, 100)
        recordCombo('sabotage_loot', rid, '+15 gold, +4 morale, +5 VP')
      }
    }
    for (const rid of comboTracker.fightRooms) {
      if (comboTracker.healRooms.has(rid)) {
        fac.morale = clampDng(fac.morale + 3, 0, 100)
        // Blessed assault bonus damage to a living enemy in this room
        const mons = livingMonstersIn(state, rid)
        if (mons.length > 0) {
          mons[0].hp = Math.max(1, mons[0].hp - 5)
        } else if (state.boss.alive && state.boss.roomId === rid) {
          state.boss.hp = Math.max(1, state.boss.hp - 5)
          fac.stats.bossDamage += 5
          state.boss.damageByFaction[factionId] = (state.boss.damageByFaction[factionId] || 0) + 5
        }
        recordCombo('heal_fight', rid, '+5 blessed assault damage, +3 morale, +5 VP')
      }
      if (comboTracker.advanceRooms.has(rid)) {
        fac.gold += 10
        fac.morale = clampDng(fac.morale + 3, 0, 100)
        recordCombo('advance_fight', rid, 'flanking breach +10 gold, +3 morale, +5 VP')
      }
    }
  } else {
    // Overlord synergy combos
    for (const srid of comboTracker.ovSpawnRooms) {
      const sRoom = state.roomsById[srid]
      const pairedFort =
        comboTracker.ovTrapOrLockRooms.has(srid) ||
        (sRoom && sRoom.neighbors.some((nb) => comboTracker.ovTrapOrLockRooms.has(nb)))
      if (pairedFort) {
        fac.mana = Math.min(fac.maxMana, fac.mana + 6)
        fac.morale = clampDng(fac.morale + 4, 0, 100)
        for (const mid of comboTracker.ovSpawnedIds) {
          const m = state.monsters[mid]
          if (m && m.alive && m.roomId === srid) {
            m.maxHp += 6
            m.hp += 6
          }
        }
        recordCombo('killbox_fortify_spawn', srid, '+6 mana refund, +6 pack HP, +4 morale, +6 VP')
        break
      }
    }
    if (comboTracker.ovCurseRooms.size > 0 && (comboTracker.ovSpawnRooms.size > 0 || comboTracker.ovEmpowered)) {
      fac.mana = Math.min(fac.maxMana, fac.mana + 5)
      fac.morale = clampDng(fac.morale + 4, 0, 100)
      recordCombo('curse_ambush', [...comboTracker.ovCurseRooms][0], '+5 mana refund, +4 morale, +6 VP')
    }
  }

  return { applied, rejected, events }
}

function getReadyHero(state, fac, actorId, preferredCls = null) {
  if (actorId) {
    const h = state.heroes[actorId]
    if (!h || h.factionId !== fac.id || !h.alive || h.actedTick === state.tick || h.stunnedTicks > 0) return null
    return h
  }
  const ready = fac.heroIds
    .map((id) => state.heroes[id])
    .filter((h) => h.alive && h.actedTick !== state.tick && h.stunnedTicks === 0)
  if (!ready.length) return null
  if (preferredCls) {
    const match = ready.find((h) => h.cls === preferredCls)
    if (match) return match
  }
  return ready[0]
}

function triggerTrapOnHero(state, room, hero, events) {
  const trap = room.trap
  if (!trap || !trap.armed) return
  trap.armed = false
  trap.triggeredCount++
  let dmg = trap.damage
  if (hero.cls === 'tank') dmg = Math.max(3, Math.round(dmg * 0.65))
  else if (hero.cls === 'rogue') dmg = Math.max(3, Math.round(dmg * 0.7))

  if (trap.element === 'fire') dmg += 3
  else if (trap.element === 'frost') hero.stunnedTicks = Math.max(hero.stunnedTicks, 1)
  else if (trap.element === 'venom' || trap.element === 'shadow') hero.cursedTicks = Math.max(hero.cursedTicks, 2)
  else if (trap.element === 'arcane') hero.mana = Math.max(0, hero.mana - 8)

  const overlord = state.factions[state.overlordId]
  overlord.stats.trapsTriggered++
  overlord.morale = clampDng(overlord.morale + 4, 0, 100)
  if (state.worldEvent?.kind === 'rival_bounty_contract') {
    overlord.stats.bountyPoints = (overlord.stats.bountyPoints || 0) + 5
  }
  const heroFac = state.factions[hero.factionId]
  if (heroFac) heroFac.morale = clampDng(heroFac.morale - 4, 0, 100)
  applyDamageToHero(state, hero, dmg, `trap:${trap.element}`, events)
  const ev = pushEvent(state, [hero.factionId, state.overlordId], {
    type: 'trap_triggered',
    roomId: room.id,
    heroId: hero.id,
    element: trap.element,
    damage: dmg,
  })
  events.push(ev)
}

function applyDamageToHero(state, hero, amount, source, events) {
  if (!hero.alive || amount <= 0) return 0
  const dealt = Math.min(hero.hp, Math.max(1, Math.round(amount)))
  hero.hp -= dealt
  const overlord = state.factions[state.overlordId]
  if (source !== 'rival') overlord.stats.damageDealtToHeroes += dealt

  if (hero.hp <= 0) {
    hero.hp = 0
    hero.alive = false
    hero.cursedTicks = 0
    hero.stunnedTicks = 0
    if (source !== 'rival') {
      overlord.stats.heroesDowned++
      overlord.morale = clampDng(overlord.morale + 8, 0, 100)
      if (state.worldEvent?.kind === 'rival_bounty_contract') {
        overlord.mana = Math.min(overlord.maxMana, overlord.mana + 10)
        overlord.stats.bountyPoints = (overlord.stats.bountyPoints || 0) + 8
      }
    }
    const hFac = state.factions[hero.factionId]
    if (hFac) {
      const anyAlive = hFac.heroIds.some((id) => state.heroes[id].alive)
      hFac.morale = anyAlive ? clampDng(hFac.morale - 12, 0, 100) : 0
    }
    if (hero.carryingRelicId) {
      const room = state.roomsById[hero.roomId]
      room.relicId = hero.carryingRelicId
      hero.carryingRelicId = null
      events.push(
        pushEvent(state, [hero.factionId, state.overlordId], {
          type: 'relic_dropped',
          roomId: room.id,
          heroId: hero.id,
          relicId: room.relicId,
        }),
      )
    }
    events.push(
      pushEvent(state, [hero.factionId, state.overlordId], {
        type: 'hero_downed',
        heroId: hero.id,
        factionId: hero.factionId,
        roomId: hero.roomId,
        source,
      }),
    )
  }
  return dealt
}

function applyGuildAction(state, fac, act, events, comboTracker = null) {
  const fid = fac.id

  // 1. ADVANCE
  if (act.type === 'advance') {
    const destId = String(act.to || act.target || '')
    const dest = state.roomsById[destId]
    if (!dest) return false

    const movers = act.actorId
      ? [getReadyHero(state, fac, act.actorId)].filter(Boolean)
      : fac.heroIds
          .map((id) => state.heroes[id])
          .filter((h) => h.alive && h.actedTick !== state.tick && h.stunnedTicks === 0 && state.roomsById[h.roomId].neighbors.includes(destId))

    if (!movers.length) return false

    let movedAny = false
    // Sort Tank first so Tank absorbs traps if party advances together
    movers.sort((a, b) => (a.cls === 'tank' ? -1 : b.cls === 'tank' ? 1 : 0))

    for (const h of movers) {
      const curRoom = state.roomsById[h.roomId]
      if (!curRoom.neighbors.includes(destId)) continue
      if (isEdgeLocked(state, h.roomId, destId)) {
        if (act.meta?.force) {
          // Force open a locked gate at cost of chip damage
          state.locks[edgeKey(h.roomId, destId)].locked = false
          h.actedTick = state.tick
          applyDamageToHero(state, h, 6, 'forced_gate', events)
          events.push(
            pushEvent(state, [fid, state.overlordId], {
              type: 'gate_forced',
              heroId: h.id,
              from: h.roomId,
              to: destId,
            }),
          )
          movedAny = true
          continue
        }
        continue
      }

      h.roomId = destId
      h.actedTick = state.tick
      movedAny = true
      if (comboTracker) comboTracker.advanceRooms.add(destId)

      if (!dest.exploredBy[fid]) {
        dest.exploredBy[fid] = true
        fac.stats.roomsExplored++
      }
      if (h.cls === 'rogue') {
        scoutAdjacentForRogue(state, fid, destId)
        if (dest.chest && !dest.chest.inspectedBy.includes(fid)) {
          dest.chest.inspectedBy.push(fid)
        }
      }
      if (dest.trap?.armed) {
        triggerTrapOnHero(state, dest, h, events)
      }
      // Auto-extract if returning to entrance carrying relic
      if (destId === 'r0' && h.alive && h.carryingRelicId) {
        const rid = h.carryingRelicId
        h.carryingRelicId = null
        fac.extractedRelics.push(rid)
        fac.morale = clampDng(fac.morale + 10, 0, 100)
        const ov = state.factions[state.overlordId]
        if (ov) ov.morale = clampDng(ov.morale - 12, 0, 100)
        events.push(
          pushEvent(state, [fid, state.overlordId, ...state.guildIds], {
            type: 'relic_extracted',
            factionId: fid,
            heroId: h.id,
            relicId: rid,
          }),
        )
      }
    }
    return movedAny
  }

  // 2. DISARM_TRAP (also unlocks adjacent locked gates & lets Rogue jam Overlord sensors!)
  if (act.type === 'disarm_trap') {
    const hero = getReadyHero(state, fac, act.actorId, 'rogue')
    if (!hero) return false

    const curRoom = state.roomsById[hero.roomId]
    const targetRoomId = String(act.target || act.to || hero.roomId)
    const targetRoom = state.roomsById[targetRoomId]
    if (!targetRoom) return false

    const isSame = targetRoomId === hero.roomId
    const isAdj = curRoom.neighbors.includes(targetRoomId)
    if (!isSame && !isAdj) return false

    const hasTrap = Boolean(targetRoom.trap?.armed)
    const hasLock = isAdj && isEdgeLocked(state, hero.roomId, targetRoomId)
    const canJamSensor = hero.cls === 'rogue' && targetRoom.tier > 0 && isSensorOnline(state, targetRoom)

    if (!hasTrap && !hasLock && !canJamSensor) return false

    hero.actedTick = state.tick
    if (comboTracker) {
      comboTracker.disarmRooms.add(targetRoomId)
      comboTracker.disarmRooms.add(hero.roomId)
    }
    if (hasTrap) {
      targetRoom.trap.armed = false
      targetRoom.trap.disarmedBy = fid
      fac.stats.trapsDisarmed++
      fac.morale = clampDng(fac.morale + 2, 0, 100)
      if (hero.cls !== 'rogue') applyDamageToHero(state, hero, 4, 'clumsy_disarm', events)
      events.push(
        pushEvent(state, [fid, state.overlordId], {
          type: 'trap_disarmed',
          factionId: fid,
          heroId: hero.id,
          roomId: targetRoomId,
        }),
      )
    }
    if (hasLock) {
      state.locks[edgeKey(hero.roomId, targetRoomId)].locked = false
      fac.stats.locksPicked++
      if (hero.cls !== 'rogue') applyDamageToHero(state, hero, 3, 'lock_strain', events)
      events.push(
        pushEvent(state, [fid, state.overlordId], {
          type: 'gate_unlocked',
          factionId: fid,
          heroId: hero.id,
          from: hero.roomId,
          to: targetRoomId,
        }),
      )
    }
    if (canJamSensor) {
      targetRoom.sensorDisabledUntil = state.tick + 4
      fac.stats.sensorsJammed++
      events.push(
        pushEvent(state, [fid], {
          type: 'sensor_jammed',
          factionId: fid,
          heroId: hero.id,
          roomId: targetRoomId,
          untilTick: targetRoom.sensorDisabledUntil,
        }),
      )
    }
    if (hero.cls === 'rogue' && targetRoom.chest && !targetRoom.chest.inspectedBy.includes(fid)) {
      targetRoom.chest.inspectedBy.push(fid)
    }
    return true
  }

  // 3. FIGHT
  if (act.type === 'fight') {
    const fighters = act.actorId
      ? [getReadyHero(state, fac, act.actorId)].filter(Boolean)
      : fac.heroIds
          .map((id) => state.heroes[id])
          .filter((h) => h.alive && h.actedTick !== state.tick && h.stunnedTicks === 0)

    let foughtAny = false
    for (const h of fighters) {
      const mons = livingMonstersIn(state, h.roomId)
      const bossHere = state.boss.alive && state.boss.roomId === h.roomId
      if (!mons.length && !bossHere) continue

      h.actedTick = state.tick
      foughtAny = true
      if (comboTracker) comboTracker.fightRooms.add(h.roomId)
      if (h.cls === 'tank') h.guardingTick = state.tick

      let baseDmg = h.atk + (fac.blessingTicks > 0 ? 3 : 0)
      if (h.cursedTicks > 0) baseDmg = Math.max(4, Math.round(baseDmg * 0.75))
      baseDmg = Math.max(3, Math.round(baseDmg * dngMoraleEffectiveness(fac.morale)))
      if (state.worldEvent?.kind === 'blood_moon') {
        baseDmg = Math.round(baseDmg * 1.25)
      }

      let aoe = false
      if (h.cls === 'mage' && h.mana >= 6) {
        h.mana -= 6
        baseDmg += 8
        aoe = true
      }

      // Select primary target
      const wantsBoss = act.target === 'boss' || (!mons.length && bossHere) || (bossHere && !act.target && h.cls === 'mage')
      let targetMonster = act.target && act.target !== 'boss' ? mons.find((m) => m.id === act.target) : null
      if (!wantsBoss && !targetMonster && mons.length) {
        // Focus lowest HP monster to reduce incoming counter-attacks
        mons.sort((a, b) => a.hp - b.hp)
        targetMonster = mons[0]
      }

      if ((wantsBoss || !targetMonster) && bossHere) {
        let dmg = baseDmg
        if (h.cls === 'rogue') dmg += 6
        if (h.cls === 'cleric' && state.boss.phase >= 2) dmg += 5
        if (h.cls === 'mage' && aoe) dmg += 2
        dmg = Math.max(3, dmg - Math.floor(state.boss.armor * 0.5))

        let rem = dmg
        if (state.boss.shield > 0) {
          const absorbed = Math.min(state.boss.shield, rem)
          state.boss.shield -= absorbed
          rem -= absorbed
        }
        const hpDmg = Math.min(state.boss.hp, rem)
        state.boss.hp -= hpDmg
        const totalDealt = dmg
        h.damageDealt += totalDealt
        fac.stats.bossDamage += totalDealt
        state.boss.damageByFaction[fid] = (state.boss.damageByFaction[fid] || 0) + totalDealt

        if (state.boss.hp <= 0) {
          state.boss.hp = 0
          state.boss.alive = false
          state.boss.slainByFaction = fid
          fac.stats.bossKillingBlow = true
          fac.morale = clampDng(fac.morale + 12, 0, 100)
          const ov = state.factions[state.overlordId]
          if (ov) ov.morale = clampDng(ov.morale - 18, 0, 100)
          if (state.worldEvent?.kind === 'rival_bounty_contract') {
            fac.gold += 35
            fac.stats.bountyPoints = (fac.stats.bountyPoints || 0) + 12
          }
          h.kills++
          events.push(
            pushEvent(state, Object.keys(state.factions), {
              type: 'boss_slain',
              bossName: state.boss.name,
              killerFaction: fid,
              killerHero: h.id,
              contributors: Object.keys(state.boss.damageByFaction),
            }),
          )
        } else {
          checkBossPhaseTransition(state, events)
        }
      } else if (targetMonster) {
        const targets = aoe ? [targetMonster, ...mons.filter((m) => m.id !== targetMonster.id).slice(0, 1)] : [targetMonster]
        for (const tm of targets) {
          let dmg = baseDmg
          if (h.cls === 'rogue' && tm.hp <= tm.maxHp * 0.65) dmg += 6
          if (h.cls === 'cleric' && (tm.packType === 'skeletons' || tm.packType === 'wraiths')) dmg += 5
          if (h.cls === 'tank') dmg += 2
          dmg = Math.max(3, dmg - Math.floor(tm.armor * 0.6))
          const dealt = Math.min(tm.hp, dmg)
          tm.hp -= dealt
          h.damageDealt += dealt
          if (tm.hp <= 0) {
            tm.hp = 0
            tm.alive = false
            h.kills++
            fac.stats.monstersKilled++
            fac.morale = clampDng(fac.morale + 3, 0, 100)
            fac.gold += tm.goldBounty
            if (state.worldEvent?.kind === 'rival_bounty_contract') {
              fac.gold += 15
              fac.stats.bountyPoints = (fac.stats.bountyPoints || 0) + 4
            }
            events.push(
              pushEvent(state, [fid, state.overlordId], {
                type: 'monster_slain',
                factionId: fid,
                heroId: h.id,
                monsterId: tm.id,
                packType: tm.packType,
                roomId: h.roomId,
              }),
            )
          }
        }
      }
    }
    return foughtAny
  }

  // 4. CAST_HEAL
  if (act.type === 'cast_heal') {
    const healer = getReadyHero(state, fac, act.actorId, 'cleric')
    if (!healer) return false

    const isCleric = healer.cls === 'cleric'
    const allGuildHeroes = fac.heroIds.map((id) => state.heroes[id])
    const curRoom = state.roomsById[healer.roomId]

    // Find target hero: explicit target, or downed ally in same room, or lowest HP ratio ally in same/adj room
    let targetHero = act.target ? state.heroes[act.target] : null
    if (targetHero) {
      const sameRoom = targetHero.roomId === healer.roomId
      const adjRoom = curRoom.neighbors.includes(targetHero.roomId)
      if (!sameRoom && !adjRoom) return false
      if (!targetHero.alive && (!isCleric || !sameRoom)) return false
    } else {
      // Auto-select downed ally in same room if Cleric has mana
      const downedSame = isCleric && healer.mana >= 12 ? allGuildHeroes.find((h) => !h.alive && h.roomId === healer.roomId) : null
      if (downedSame) {
        targetHero = downedSame
      } else {
        const wounded = allGuildHeroes
          .filter((h) => h.alive && (h.hp < h.maxHp || h.cursedTicks > 0) && (h.roomId === healer.roomId || curRoom.neighbors.includes(h.roomId)))
          .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)
        targetHero = wounded[0] || null
      }
    }
    if (!targetHero) return false

    // Revive downed hero
    if (!targetHero.alive) {
      if (!isCleric || healer.mana < 12 || targetHero.roomId !== healer.roomId) return false
      healer.mana -= 12
      healer.actedTick = state.tick
      if (comboTracker) comboTracker.healRooms.add(healer.roomId)
      targetHero.alive = true
      targetHero.hp = Math.max(12, Math.round(targetHero.maxHp * 0.45))
      targetHero.cursedTicks = 0
      targetHero.stunnedTicks = 0
      fac.stats.revivesCast++
      fac.morale = clampDng(fac.morale + 5, 0, 100)
      events.push(
        pushEvent(state, [fid, state.overlordId], {
          type: 'hero_revived',
          factionId: fid,
          healerId: healer.id,
          targetId: targetHero.id,
          roomId: healer.roomId,
        }),
      )
      return true
    }

    // Standard heal + cleanse
    if (targetHero.hp >= targetHero.maxHp && targetHero.cursedTicks === 0) return false
    let healAmt = 0
    if (isCleric && healer.mana >= 8) {
      healer.mana -= 8
      healAmt = targetHero.roomId === healer.roomId ? 20 : 12
    } else if (fac.potions > 0) {
      fac.potions--
      healAmt = 16
    } else {
      return false
    }

    healer.actedTick = state.tick
    if (comboTracker) {
      comboTracker.healRooms.add(healer.roomId)
      comboTracker.healRooms.add(targetHero.roomId)
    }
    const moraleHealAdj = fac.morale >= 80 ? 2 : fac.morale < 40 ? -2 : 0
    const before = targetHero.hp
    targetHero.hp = Math.min(targetHero.maxHp, targetHero.hp + Math.max(4, healAmt + moraleHealAdj))
    targetHero.cursedTicks = 0
    fac.stats.healsCast++
    fac.morale = clampDng(fac.morale + 2, 0, 100)
    if (targetHero.factionId !== fid) {
      fac.stats.coopHeals++
      fac.morale = clampDng(fac.morale + 3, 0, 100)
    }
    events.push(
      pushEvent(state, [fid, targetHero.factionId], {
        type: 'heal_cast',
        healerId: healer.id,
        targetId: targetHero.id,
        restored: targetHero.hp - before,
      }),
    )
    return true
  }

  // 5. LOOT (Vault Relic, Treasure Chest / Decoy detection, or Shrine Purification)
  if (act.type === 'loot') {
    const candidates = act.actorId
      ? [getReadyHero(state, fac, act.actorId)].filter(Boolean)
      : fac.heroIds
          .map((id) => state.heroes[id])
          .filter((h) => h.alive && h.actedTick !== state.tick && h.stunnedTicks === 0)

    const hero = candidates.find((h) => {
      const r = state.roomsById[h.roomId]
      return Boolean(r.relicId || (r.chest && !r.chest.looted) || (r.shrine && r.shrine.cursed))
    })
    if (!hero) return false

    const room = state.roomsById[hero.roomId]
    hero.actedTick = state.tick
    if (comboTracker) comboTracker.lootRooms.add(room.id)

    // Priority 1: Claim Vault Relic
    if (room.relicId && !hero.carryingRelicId && act.target !== 'chest' && act.target !== 'shrine') {
      const rid = room.relicId
      room.relicId = null
      hero.carryingRelicId = rid
      fac.morale = clampDng(fac.morale + 6, 0, 100)
      const ov = state.factions[state.overlordId]
      if (ov) ov.morale = clampDng(ov.morale - 6, 0, 100)
      events.push(
        pushEvent(state, [fid, state.overlordId], {
          type: 'relic_claimed',
          factionId: fid,
          heroId: hero.id,
          roomId: room.id,
          relicId: rid,
        }),
      )
      return true
    }

    // Priority 2: Treasure Chest (or Decoy Ambush!)
    if (room.chest && !room.chest.looted && act.target !== 'shrine') {
      room.chest.looted = true
      if (room.chest.isDecoy) {
        const roguePresent = guildHasLivingRogueIn(state, fid, room.id) || room.chest.inspectedBy.includes(fid)
        if (roguePresent) {
          fac.gold += 22
          fac.stats.decoysDetected++
          events.push(
            pushEvent(state, [fid, state.overlordId], {
              type: 'decoy_defused',
              factionId: fid,
              heroId: hero.id,
              roomId: room.id,
            }),
          )
        } else {
          const overlord = state.factions[state.overlordId]
          overlord.stats.decoysSprung++
          overlord.morale = clampDng(overlord.morale + 6, 0, 100)
          fac.morale = clampDng(fac.morale - 7, 0, 100)
          applyDamageToHero(state, hero, 12, 'decoy_chest', events)
          if (livingMonstersIn(state, room.id).length < 3) {
            const tpl = PACK_TEMPLATES.mimic
            const mid = `m_${state.nextMonsterId++}`
            state.monsters[mid] = {
              id: mid,
              packType: tpl.packType,
              name: tpl.name,
              roomId: room.id,
              hp: tpl.hp,
              maxHp: tpl.hp,
              atk: tpl.atk,
              armor: tpl.armor,
              tier: tpl.tier,
              element: tpl.element,
              inflictsCurse: false,
              goldBounty: tpl.goldBounty,
              alive: true,
            }
          }
          events.push(
            pushEvent(state, [fid, state.overlordId], {
              type: 'decoy_sprung',
              factionId: fid,
              heroId: hero.id,
              roomId: room.id,
            }),
          )
        }
        return true
      }

      const rubbleBonus = state.worldEvent?.kind === 'ancient_vault_collapse' ? Math.round(room.chest.gold * 0.2) : 0
      fac.gold += room.chest.gold + rubbleBonus
      fac.stats.chestsLooted++
      fac.morale = clampDng(fac.morale + 3, 0, 100)
      if (room.chest.gold >= 70) fac.potions = Math.min(4, fac.potions + 1)
      events.push(
        pushEvent(state, [fid], {
          type: 'chest_looted',
          factionId: fid,
          heroId: hero.id,
          roomId: room.id,
          gold: room.chest.gold,
        }),
      )
      return true
    }

    // Priority 3: Purify Cursed Shrine
    if (room.shrine && room.shrine.cursed) {
      room.shrine.cursed = false
      room.shrine.purifiedBy = fid
      fac.stats.shrinesPurified++
      fac.morale = clampDng(fac.morale + 5, 0, 100)
      const ov = state.factions[state.overlordId]
      if (ov) ov.morale = clampDng(ov.morale - 5, 0, 100)
      const hasCaster = livingHeroesIn(state, room.id, fid).some((h) => h.cls === 'cleric' || h.cls === 'mage')
      if (hasCaster) {
        fac.blessingTicks = Math.max(fac.blessingTicks, 5)
      } else {
        hero.cursedTicks = Math.max(hero.cursedTicks, 3)
        applyDamageToHero(state, hero, 6, 'shrine_backlash', events)
      }
      events.push(
        pushEvent(state, [fid, state.overlordId], {
          type: 'shrine_purified',
          factionId: fid,
          heroId: hero.id,
          roomId: room.id,
          clean: hasCaster,
        }),
      )
      return true
    }

    return false
  }

  // 6. SABOTAGE_RIVAL (or jam sensor if target === 'sensor')
  if (act.type === 'sabotage_rival') {
    const actor = getReadyHero(state, fac, act.actorId, 'rogue')
    if (!actor) return false

    const curRoom = state.roomsById[actor.roomId]
    if (act.target === 'sensor') {
      if (curRoom.tier === 0 || !isSensorOnline(state, curRoom)) return false
      actor.actedTick = state.tick
      curRoom.sensorDisabledUntil = state.tick + 5
      fac.stats.sensorsJammed++
      events.push(
        pushEvent(state, [fid], {
          type: 'sensor_jammed',
          factionId: fid,
          heroId: actor.id,
          roomId: curRoom.id,
          untilTick: curRoom.sensorDisabledUntil,
        }),
      )
      return true
    }

    // Find a living rival hero in same room (or adjacent room if Rogue)
    const allowedRooms = actor.cls === 'rogue' ? new Set([actor.roomId, ...curRoom.neighbors]) : new Set([actor.roomId])
    let targetHero = null
    if (act.target && state.heroes[act.target]) {
      const cand = state.heroes[act.target]
      if (cand.alive && cand.factionId !== fid && allowedRooms.has(cand.roomId)) targetHero = cand
    } else {
      const rivals = Object.values(state.heroes).filter(
        (h) =>
          h.alive &&
          h.factionId !== fid &&
          allowedRooms.has(h.roomId) &&
          (!act.target || h.factionId === act.target),
      )
      // Prefer rival carrying a Relic, then lowest HP
      rivals.sort((a, b) => (b.carryingRelicId ? 1 : 0) - (a.carryingRelicId ? 1 : 0) || a.hp - b.hp)
      targetHero = rivals[0] || null
    }
    if (!targetHero) return false

    actor.actedTick = state.tick
    if (comboTracker) comboTracker.sabotageRooms.add(targetHero.roomId)
    const rivalFac = state.factions[targetHero.factionId]
    const dmg = actor.cls === 'rogue' ? 10 : 6
    targetHero.stunnedTicks = Math.max(targetHero.stunnedTicks, 1)
    applyDamageToHero(state, targetHero, dmg, 'rival', events)
    rivalFac.morale = clampDng(rivalFac.morale - 5, 0, 100)
    fac.morale = clampDng(fac.morale + 3, 0, 100)
    if (state.worldEvent?.kind === 'rival_bounty_contract') {
      fac.gold += 25
      fac.stats.bountyPoints = (fac.stats.bountyPoints || 0) + 6
    }

    let stolenGold = Math.min(24, rivalFac.gold)
    rivalFac.gold -= stolenGold
    fac.gold += stolenGold
    let stoleRelic = null
    if (
      targetHero.carryingRelicId &&
      targetHero.roomId === actor.roomId &&
      !actor.carryingRelicId &&
      targetHero.hp <= targetHero.maxHp * 0.6
    ) {
      stoleRelic = targetHero.carryingRelicId
      targetHero.carryingRelicId = null
      actor.carryingRelicId = stoleRelic
    }

    fac.stats.sabotagesLanded++
    events.push(
      pushEvent(state, [fid, targetHero.factionId], {
        type: 'rival_sabotaged',
        attackerFaction: fid,
        victimFaction: targetHero.factionId,
        victimHero: targetHero.id,
        roomId: targetHero.roomId,
        stolenGold,
        stoleRelic,
      }),
    )
    return true
  }

  // 7. RETREAT (clean step back toward Dungeon Entrance r0 + Relic extraction!)
  if (act.type === 'retreat') {
    const retreaters = act.actorId
      ? [getReadyHero(state, fac, act.actorId)].filter(Boolean)
      : fac.heroIds
          .map((id) => state.heroes[id])
          .filter((h) => h.alive && h.actedTick !== state.tick && h.stunnedTicks === 0 && h.roomId !== 'r0')

    let retreatedAny = false
    for (const h of retreaters) {
      const cur = state.roomsById[h.roomId]
      if (cur.id === 'r0') continue

      let destId = act.to && cur.neighbors.includes(act.to) && !isEdgeLocked(state, cur.id, act.to) ? act.to : null
      if (!destId) {
        const cands = cur.neighbors
          .filter((nb) => !isEdgeLocked(state, cur.id, nb))
          .sort((a, b) => state.roomsById[a].distFromEntrance - state.roomsById[b].distFromEntrance)
        destId = cands[0] || null
      }
      if (!destId) continue

      h.roomId = destId
      h.actedTick = state.tick
      h.retreatedTick = state.tick
      retreatedAny = true

      const dest = state.roomsById[destId]
      if (!dest.exploredBy[fid]) {
        dest.exploredBy[fid] = true
        fac.stats.roomsExplored++
      }
      if (destId === 'r0' && h.carryingRelicId) {
        const rid = h.carryingRelicId
        h.carryingRelicId = null
        fac.extractedRelics.push(rid)
        fac.morale = clampDng(fac.morale + 10, 0, 100)
        const ov = state.factions[state.overlordId]
        if (ov) ov.morale = clampDng(ov.morale - 12, 0, 100)
        events.push(
          pushEvent(state, [fid, state.overlordId, ...state.guildIds], {
            type: 'relic_extracted',
            factionId: fid,
            heroId: h.id,
            relicId: rid,
          }),
        )
      }
    }
    return retreatedAny
  }

  return false
}

function applyOverlordAction(state, fac, act, events, comboTracker = null) {
  if (fac.actionsThisTick >= 3) return false

  // 1. SPAWN_PACK
  if (act.type === 'spawn_pack') {
    const roomId = String(act.to || act.target || '')
    const room = state.roomsById[roomId]
    if (!room || room.tier === 0) return false
    const cap = room.kind === 'boss_lair' ? 4 : 3
    if (livingMonstersIn(state, roomId).length >= cap) return false

    const packKey = String(act.item || act.meta?.packType || 'skeletons')
    const tpl = PACK_TEMPLATES[packKey]
    if (!tpl || fac.mana < tpl.cost) return false

    fac.mana -= tpl.cost
    fac.actionsThisTick++
    fac.stats.packsSpawned++
    const mid = `m_${state.nextMonsterId++}`
    if (comboTracker) {
      comboTracker.ovSpawnRooms.add(roomId)
      comboTracker.ovSpawnedIds.push(mid)
    }
    state.monsters[mid] = {
      id: mid,
      packType: tpl.packType,
      name: tpl.name,
      roomId,
      hp: tpl.hp,
      maxHp: tpl.hp,
      atk: tpl.atk,
      armor: tpl.armor,
      tier: tpl.tier,
      element: tpl.element,
      inflictsCurse: Boolean(tpl.inflictsCurse),
      goldBounty: tpl.goldBounty,
      alive: true,
    }
    const observers = [fac.id, ...new Set(livingHeroesIn(state, roomId).map((h) => h.factionId))]
    events.push(pushEvent(state, observers, { type: 'pack_spawned', roomId, packType: tpl.packType, monsterId: mid }))
    return true
  }

  // 2. ARM_TRAP
  if (act.type === 'arm_trap') {
    const roomId = String(act.to || act.target || '')
    const room = state.roomsById[roomId]
    if (!room || room.tier === 0) return false

    const wantDecoy = Boolean(act.meta?.decoy)
    if (wantDecoy) {
      if (fac.mana < OVERLORD_COSTS.arm_decoy_trap || (room.chest && !room.chest.looted)) return false
      fac.mana -= OVERLORD_COSTS.arm_decoy_trap
      fac.actionsThisTick++
      fac.stats.trapsArmed++
      room.chest = { gold: 90, isDecoy: true, looted: false, inspectedBy: [] }
      events.push(pushEvent(state, [fac.id], { type: 'decoy_planted', roomId }))
      return true
    }

    if (room.trap?.armed) return false
    if (fac.mana < OVERLORD_COSTS.arm_trap) return false

    const elem = ELEMENTS.includes(act.item) ? act.item : ELEMENTS.includes(act.meta?.element) ? act.meta.element : state.boss.element
    fac.mana -= OVERLORD_COSTS.arm_trap
    fac.actionsThisTick++
    fac.stats.trapsArmed++
    if (comboTracker) comboTracker.ovTrapOrLockRooms.add(roomId)
    room.trap = {
      element: elem,
      damage: 10 + room.tier * 3,
      armed: true,
      triggeredCount: room.trap?.triggeredCount || 0,
    }
    events.push(pushEvent(state, [fac.id], { type: 'trap_armed', roomId, element: elem }))
    return true
  }

  // 3. LOCK_GATE
  if (act.type === 'lock_gate') {
    if (fac.mana < OVERLORD_COSTS.lock_gate) return false
    if (activeLockCount(state) >= 5) return false

    let fromId = String(act.from || '')
    let toId = String(act.to || '')
    if ((!fromId || !toId) && act.target) {
      const tRoom = state.roomsById[String(act.target)]
      if (!tRoom) return false
      toId = tRoom.id
      // Pick an unlocked neighbor with lower tier / closer to entrance
      const cand = tRoom.neighbors
        .filter((nb) => !isEdgeLocked(state, toId, nb))
        .sort((a, b) => state.roomsById[a].distFromEntrance - state.roomsById[b].distFromEntrance)[0]
      if (!cand) return false
      fromId = cand
    }

    const ra = state.roomsById[fromId]
    const rb = state.roomsById[toId]
    if (!ra || !rb || !ra.neighbors.includes(toId)) return false
    if (isEdgeLocked(state, fromId, toId)) return false

    // Never lock the last open exit out of Dungeon Entrance r0
    if (fromId === 'r0' || toId === 'r0') {
      const openR0Exits = state.roomsById.r0.neighbors.filter((nb) => !isEdgeLocked(state, 'r0', nb))
      if (openR0Exits.length <= 1) return false
    }

    fac.mana -= OVERLORD_COSTS.lock_gate
    fac.actionsThisTick++
    fac.stats.gatesLocked++
    if (comboTracker) {
      comboTracker.ovTrapOrLockRooms.add(fromId)
      comboTracker.ovTrapOrLockRooms.add(toId)
    }
    state.locks[edgeKey(fromId, toId)] = { locked: true, difficulty: 1, lockedBy: 'overlord', lockedAtTick: state.tick }
    events.push(pushEvent(state, [fac.id], { type: 'gate_locked', from: fromId, to: toId }))
    return true
  }

  // 4. EMPOWER_BOSS
  if (act.type === 'empower_boss') {
    if (!state.boss.alive || fac.empoweredThisTick || fac.mana < OVERLORD_COSTS.empower_boss) return false
    fac.mana -= OVERLORD_COSTS.empower_boss
    fac.actionsThisTick++
    fac.empoweredThisTick = true
    fac.morale = clampDng(fac.morale + 3, 0, 100)
    if (comboTracker) comboTracker.ovEmpowered = true
    state.boss.shield = Math.min(36, state.boss.shield + 14)
    state.boss.hp = Math.min(state.boss.maxHp, state.boss.hp + 8)
    state.boss.empoweredTicks = 2
    const observers = [fac.id, ...new Set(livingHeroesIn(state, state.bossRoomId).map((h) => h.factionId))]
    events.push(
      pushEvent(state, observers, {
        type: 'boss_empowered',
        bossName: state.boss.name,
        hp: state.boss.hp,
        shield: state.boss.shield,
      }),
    )
    return true
  }

  // 5. CAST_CURSE
  if (act.type === 'cast_curse') {
    const roomId = String(act.to || act.target || '')
    const room = state.roomsById[roomId]
    if (!room || room.tier === 0 || fac.mana < OVERLORD_COSTS.cast_curse) return false

    fac.mana -= OVERLORD_COSTS.cast_curse
    fac.actionsThisTick++
    fac.stats.cursesCast++
    fac.morale = clampDng(fac.morale + 2, 0, 100)
    if (comboTracker) comboTracker.ovCurseRooms.add(roomId)
    room.cursedTicks = Math.max(room.cursedTicks, 3)
    if (room.shrine && !room.shrine.cursed) {
      room.shrine.cursed = true
    }
    const heroesHere = livingHeroesIn(state, roomId)
    for (const h of heroesHere) {
      h.cursedTicks = Math.max(h.cursedTicks, 2)
      applyDamageToHero(state, h, 3, 'overlord_curse', events)
    }
    const observers = [fac.id, ...new Set(heroesHere.map((h) => h.factionId))]
    events.push(pushEvent(state, observers, { type: 'room_cursed', roomId, affectedHeroes: heroesHere.length }))
    return true
  }

  return false
}

function checkBossPhaseTransition(state, events) {
  const b = state.boss
  if (!b.alive) return
  const ratio = b.hp / b.maxHp

  if (b.phase === 1 && ratio <= 0.6) {
    b.phase = 2
    b.shield = Math.min(45, b.shield + 16)
    const heroesHere = livingHeroesIn(state, b.roomId)
    for (const h of heroesHere) applyDamageToHero(state, h, 7, 'boss_phase2', events)
    if (livingMonstersIn(state, b.roomId).length < 4) {
      const tpl = PACK_TEMPLATES.wraiths
      const mid = `m_${state.nextMonsterId++}`
      state.monsters[mid] = {
        id: mid,
        packType: tpl.packType,
        name: `${b.name}'s Honor Guard`,
        roomId: b.roomId,
        hp: tpl.hp,
        maxHp: tpl.hp,
        atk: tpl.atk,
        armor: tpl.armor,
        tier: 2,
        element: b.element,
        inflictsCurse: true,
        goldBounty: 20,
        alive: true,
      }
    }
    events.push(
      pushEvent(state, Object.keys(state.factions), {
        type: 'boss_phase_shift',
        bossName: b.name,
        phase: 2,
      }),
    )
  } else if (b.phase === 2 && ratio <= 0.25) {
    b.phase = 3
    b.atk += 4
    b.shield = Math.min(45, b.shield + 18)
    const heroesHere = livingHeroesIn(state, b.roomId)
    for (const h of heroesHere) {
      h.cursedTicks = Math.max(h.cursedTicks, 2)
      applyDamageToHero(state, h, 9, 'boss_phase3', events)
    }
    events.push(
      pushEvent(state, Object.keys(state.factions), {
        type: 'boss_phase_shift',
        bossName: b.name,
        phase: 3,
      }),
    )
  }
}

// ============================================================================
// Core Contract: stepWorld
// ============================================================================

export function stepWorld(state) {
  const tickEvents = []
  const overlord = state.factions[state.overlordId]
  const ovEff = dngMoraleEffectiveness(overlord.morale)

  // 0. Flush same-tick synergy combo events into tickEvents
  if (state.pendingComboEvents && state.pendingComboEvents.length > 0) {
    tickEvents.push(...state.pendingComboEvents)
    state.pendingComboEvents = []
  }

  // 0b. Cascading Emergent World Events
  if (state.worldEvent) {
    state.worldEvent.remainingTicks -= 1
    if (state.worldEvent.remainingTicks <= 0) {
      tickEvents.push(
        pushEvent(state, Object.keys(state.factions), {
          type: 'world_event_ended',
          kind: state.worldEvent.kind,
          title: state.worldEvent.title,
        }),
      )
      state.worldEvent = null
    }
  }
  if (!state.worldEvent && state.worldEventSchedule && state.worldEventSchedule.length > 0) {
    const nextIdx = state.worldEventSchedule.findIndex((ev) => state.tick >= ev.triggerTick)
    if (nextIdx >= 0) {
      const sched = state.worldEventSchedule.splice(nextIdx, 1)[0]
      const tpl = DUNGEON_WORLD_EVENTS.find((e) => e.kind === sched.kind) || DUNGEON_WORLD_EVENTS[0]
      const shortcutsOpened = []
      if (tpl.kind === 'blood_moon') {
        overlord.mana = Math.min(overlord.maxMana, overlord.mana + 14)
      } else if (tpl.kind === 'ancient_vault_collapse') {
        // Open 1-2 new symmetric shortcut passages between Tier 1/2 and Tier 2/3 rooms + shatter 1 locked gate!
        const t1Rooms = state.rooms.filter((r) => r.tier === 1)
        const deepRooms = state.rooms.filter((r) => r.tier >= 2)
        for (const a of t1Rooms) {
          const target = deepRooms.find((b) => b.id !== a.id && !a.neighbors.includes(b.id) && b.tier >= 2)
          if (target) {
            addEdge(state.roomsById, a.id, target.id)
            shortcutsOpened.push(`${a.id}<->${target.id}`)
            if (shortcutsOpened.length >= 2) break
          }
        }
        // Shatter one locked gate if any exist
        for (const [ek, lock] of Object.entries(state.locks)) {
          if (lock?.locked) {
            lock.locked = false
            shortcutsOpened.push(`unlocked:${ek}`)
            break
          }
        }
        computeDistances(state.roomsById, 'r0')
      }
      state.worldEvent = {
        kind: tpl.kind,
        title: tpl.title,
        description: tpl.description,
        startedTick: state.tick,
        remainingTicks: tpl.duration,
        shortcutsOpened,
      }
      state.worldEventHistory.push({ tick: state.tick, kind: tpl.kind, title: tpl.title })
      tickEvents.push(
        pushEvent(state, Object.keys(state.factions), {
          type: 'world_event_started',
          kind: tpl.kind,
          title: tpl.title,
          description: tpl.description,
          shortcutsOpened,
        }),
      )
    }
  }

  // 1. Monster counter-attacks in rooms containing living heroes
  for (const m of Object.values(state.monsters)) {
    if (!m.alive) continue
    const heroesHere = livingHeroesIn(state, m.roomId).filter((h) => h.retreatedTick !== state.tick)
    if (!heroesHere.length) continue

    // Prefer Tank if present (taunt), else lowest HP
    const tanks = heroesHere.filter((h) => h.cls === 'tank')
    const target = tanks.length
      ? tanks[Math.floor(nextRand(state) * tanks.length)]
      : heroesHere.sort((a, b) => a.hp - b.hp)[0]

    const squadGuarded = heroesHere.some((h) => h.factionId === target.factionId && h.guardingTick === state.tick)
    let dmg = Math.max(2, Math.round(m.atk * ovEff) - Math.floor(target.def * 0.6))
    if (squadGuarded) dmg = Math.max(2, Math.round(dmg * 0.68))

    applyDamageToHero(state, target, dmg, `monster:${m.packType}`, tickEvents)
    if (m.inflictsCurse && target.alive) {
      target.cursedTicks = Math.max(target.cursedTicks, 2)
    }
  }

  // 2. Boss counter-attacks in Boss Lair
  if (state.boss.alive) {
    const b = state.boss
    const heroesHere = livingHeroesIn(state, b.roomId).filter((h) => h.retreatedTick !== state.tick)
    if (heroesHere.length) {
      const bAtk = Math.round((b.atk + (b.empoweredTicks > 0 ? 4 : 0)) * ovEff)
      // Boss strikes primary Tank + cleave splash onto 1 additional hero
      const sorted = [...heroesHere].sort((a, bH) => (a.cls === 'tank' ? -1 : bH.cls === 'tank' ? 1 : a.hp - bH.hp))
      const primary = sorted[0]
      const guarded = heroesHere.some((h) => h.factionId === primary.factionId && h.guardingTick === state.tick)
      let pDmg = Math.max(4, bAtk - Math.floor(primary.def * 0.65))
      if (guarded) pDmg = Math.max(3, Math.round(pDmg * 0.72))
      applyDamageToHero(state, primary, pDmg, 'boss_strike', tickEvents)

      if (sorted.length > 1) {
        const secondary = sorted[1]
        const cleave = Math.max(3, Math.round(bAtk * 0.45) - Math.floor(secondary.def * 0.4))
        applyDamageToHero(state, secondary, cleave, 'boss_cleave', tickEvents)
      }
    }
    if (b.empoweredTicks > 0) b.empoweredTicks--
  }

  // 3. Cursed rooms & hero debuffs / passive mana regen
  let cursedShrines = 0
  for (const r of state.rooms) {
    if (r.shrine?.cursed) cursedShrines++
    if (r.cursedTicks > 0) {
      for (const h of livingHeroesIn(state, r.id)) {
        applyDamageToHero(state, h, 2, 'cursed_room', tickEvents)
      }
      r.cursedTicks--
    }
  }

  for (const h of Object.values(state.heroes)) {
    if (!h.alive) continue
    if (h.cursedTicks > 0) {
      applyDamageToHero(state, h, 1, 'curse_dot', tickEvents)
      h.cursedTicks--
    }
    if (h.stunnedTicks > 0) h.stunnedTicks--
    // Passive mana regen
    const regen = h.cls === 'mage' || h.cls === 'cleric' ? 4 : 2
    h.mana = Math.min(h.maxMana, h.mana + regen)
  }

  for (const gid of state.guildIds) {
    const gf = state.factions[gid]
    if (gf.blessingTicks > 0) gf.blessingTicks--
  }

  // 4. Overlord mana economy & Secret Agenda evaluations
  const bloodMoonRegen = state.worldEvent?.kind === 'blood_moon' ? 6 : 0
  const ovMoraleRegen = overlord.morale >= 80 ? 3 : overlord.morale < 40 ? -3 : 0
  overlord.mana = Math.min(
    overlord.maxMana,
    Math.max(0, overlord.mana + overlord.manaRegen + cursedShrines * 3 + bloodMoonRegen + ovMoraleRegen),
  )

  for (const fac of Object.values(state.factions)) {
    evaluateDungeonAgendaProgress(fac)
    if (fac.secretAgenda && !fac.secretAgenda.completed && fac.secretAgenda.progress >= fac.secretAgenda.target) {
      fac.secretAgenda.completed = true
      fac.secretAgenda.completedTick = state.tick
      fac.morale = clampDng(fac.morale + 8, 0, 100)
      tickEvents.push(
        pushEvent(state, [fac.id], {
          type: 'secret_agenda_completed',
          factionId: fac.id,
          agendaId: fac.secretAgenda.id,
          bonusPoints: fac.secretAgenda.bonusPoints,
        }),
      )
    }
  }

  state.tick++

  // 5. Check early completion conditions
  const totalLivingHeroes = Object.values(state.heroes).filter((h) => h.alive).length
  const totalExtracted = state.guildIds.reduce((s, gid) => s + state.factions[gid].extractedRelics.length, 0)
  const allRelicsExtracted = totalExtracted >= state.totalRelics
  const allGuildsWiped = totalLivingHeroes === 0

  if (allGuildsWiped) {
    tickEvents.push(pushEvent(state, Object.keys(state.factions), { type: 'all_guilds_wiped', winner: state.overlordId }))
  } else if (!state.boss.alive && allRelicsExtracted) {
    tickEvents.push(pushEvent(state, Object.keys(state.factions), { type: 'dungeon_conquered' }))
  }

  const done = state.tick >= state.maxTicks || allGuildsWiped || (!state.boss.alive && allRelicsExtracted)
  state.done = done
  if (tickEvents.length) state.tickLog.push({ tick: state.tick, count: tickEvents.length })
  return { tickEvents, done }
}

// ============================================================================
// Core Contract: scoreWorld
// ============================================================================

function computeScoreMap(state) {
  const scores = {}
  const mod = state.modifiers

  // --- Guild Scores ---
  const totalBossDmg = Object.values(state.boss.damageByFaction).reduce((a, b) => a + b, 0)
  let relicsCarriedTotal = 0
  let relicsExtractedTotal = 0

  for (const gid of state.guildIds) {
    const gf = state.factions[gid]
    const myHeroes = gf.heroIds.map((id) => state.heroes[id])
    const living = myHeroes.filter((h) => h.alive).length
    const downed = myHeroes.length - living
    const carried = myHeroes.filter((h) => h.alive && h.carryingRelicId).length
    const extracted = gf.extractedRelics.length
    relicsCarriedTotal += carried
    relicsExtractedTotal += extracted

    let s = 0
    // Exploration
    s += Math.max(0, gf.stats.roomsExplored - 1) * 4.5
    // Trap / Lock / Sensor / Decoy mastery
    s += gf.stats.trapsDisarmed * 7
    s += gf.stats.locksPicked * 5
    s += gf.stats.sensorsJammed * 4.5 * (mod.sensorJamBonus || 1)
    s += gf.stats.decoysDetected * 9
    // Combat & Shrines
    s += gf.stats.monstersKilled * 9
    s += gf.stats.shrinesPurified * 14 * (mod.shrinePurifyBonus || 1)
    s += Math.floor(gf.gold / 5)
    // Sabotage & Co-op
    s += gf.stats.sabotagesLanded * 11 * (mod.sabotageBonus || 1)
    s += gf.stats.coopHeals * 8
    // Boss contribution & cooperative kill share
    s += gf.stats.bossDamage * 0.35
    if (!state.boss.alive && totalBossDmg > 0) {
      const share = (state.boss.damageByFaction[gid] || 0) / totalBossDmg
      s += share * 50 * (mod.bossCoopBonus || 1)
      if (gf.stats.bossKillingBlow) s += 16
    }
    // Vault Relic scoring
    s += carried * 38
    s += extracted * 78 * (mod.relicExtractBonus || 1)
    // Squad survival vs losses
    s += living * 8
    s -= downed * 5
    // Secret Agenda, Synergy Combos, Bounty & Morale bonuses
    if (gf.secretAgenda?.completed) s += gf.secretAgenda.bonusPoints
    s += (gf.stats.synergyCombos || 0) * 5
    s += gf.stats.bountyPoints || 0
    if (gf.morale >= 80) s += 5
    else if (gf.morale < 40) s -= 4

    scores[gid] = Math.round(Math.max(0, s) * 10) / 10
  }

  // --- Overlord Score (normalized by guild count so 2-guild and 3-guild worlds stay balanced) ---
  const ov = state.factions[state.overlordId]
  const totalLivingHeroes = Object.values(state.heroes).filter((h) => h.alive).length
  const totalHeroes = Object.values(state.heroes).length
  const totalDownedAtEnd = totalHeroes - totalLivingHeroes
  const unextractedRelics = Math.max(0, state.totalRelics - relicsExtractedTotal)
  const untouchedRelics = Math.max(0, unextractedRelics - relicsCarriedTotal)
  const activeShrines = state.rooms.filter((r) => r.shrine?.cursed).length
  const onlineSensors = state.rooms.filter((r) => isSensorOnline(state, r)).length
  const gNorm = 2 / Math.max(2, state.guildIds.length)

  let os = 0
  // Relic protection (scaled per relic, capped so twin-vault worlds don't over-inflate)
  const relicScale = 1 / Math.max(1, state.totalRelics * 0.75)
  os += untouchedRelics * 46 * relicScale
  os += relicsCarriedTotal * 18 * relicScale
  // Boss preservation
  if (state.boss.alive) {
    os += 44 + (state.boss.hp / state.boss.maxHp) * 24
  }
  // Attrition & Dungeon Mastery (normalized by guild count)
  os += ov.stats.heroesDowned * 10 * gNorm
  os += totalDownedAtEnd * 14 * gNorm
  os += (ov.stats.damageDealtToHeroes / 14) * gNorm
  os += ov.stats.trapsTriggered * 8 * gNorm
  os += ov.stats.decoysSprung * 12 * gNorm
  os += ov.stats.cursesCast * 2.5
  os += activeShrines * 6
  os += Math.min(14, onlineSensors * 0.9)
  if (totalLivingHeroes === 0) os += 55
  if (ov.secretAgenda?.completed) os += ov.secretAgenda.bonusPoints
  os += (ov.stats.synergyCombos || 0) * 6
  os += ov.stats.bountyPoints || 0
  if (ov.morale >= 80) os += 5
  else if (ov.morale < 40) os -= 4

  scores[state.overlordId] = Math.round(Math.max(0, os) * 10) / 10
  return scores
}

export function scoreWorld(state) {
  const scoreMap = computeScoreMap(state)
  const standings = Object.values(state.factions)
    .map((f) => {
      const base = {
        factionId: f.id,
        name: f.name,
        role: f.role,
        score: scoreMap[f.id] ?? 0,
      }
      if (f.role === 'overlord') {
        return {
          ...base,
          metrics: {
            bossAlive: state.boss.alive,
            bossHpPct: Math.round((state.boss.hp / state.boss.maxHp) * 100),
            heroesDowned: f.stats.heroesDowned,
            trapsTriggered: f.stats.trapsTriggered,
            decoysSprung: f.stats.decoysSprung,
            damageDealt: f.stats.damageDealtToHeroes,
            morale: f.morale,
            synergyCombos: f.stats.synergyCombos || 0,
            secretAgendaCompleted: Boolean(f.secretAgenda?.completed),
          },
        }
      }
      const living = f.heroIds.filter((id) => state.heroes[id].alive).length
      return {
        ...base,
        metrics: {
          roomsExplored: f.stats.roomsExplored,
          monstersKilled: f.stats.monstersKilled,
          trapsDisarmed: f.stats.trapsDisarmed,
          bossDamage: f.stats.bossDamage,
          relicsExtracted: f.extractedRelics.length,
          gold: f.gold,
          livingHeroes: living,
          morale: f.morale,
          synergyCombos: f.stats.synergyCombos || 0,
          secretAgendaCompleted: Boolean(f.secretAgenda?.completed),
        },
      }
    })
    .sort((a, b) => b.score - a.score || a.factionId.localeCompare(b.factionId))

  const winner = standings[0]
  const summary = `Winner: ${winner.name} (${winner.role}, ${winner.score} pts) after ${state.tick} ticks. Boss ${state.boss.alive ? `survived (${state.boss.hp}/${state.boss.maxHp} HP)` : `slain by ${state.boss.slainByFaction}`}.`
  return {
    standings,
    winnerId: winner.factionId,
    summary,
  }
}

// ============================================================================
// Baseline Codebases (Guild & Overlord Doctrines + Weak-Worker Directives)
// ============================================================================

const DIRECTIVE_PRESETS = {
  weak_baseline: {
    vanguard:
      'Maybe consider moving around the dungeon halls if it feels okay, or possibly wait and see what happens while thinking about various doors, chests, monsters, and corridors without rushing too much or committing firmly to one single choice unless something obvious occurs randomly during the turn.',
    arcanist:
      'Think broadly about magic and potions and shrines and curses in general, perhaps conserving energy or casting whatever seems interesting depending on the mood of the delve across all rooms and possibilities.',
    trapmaster:
      'Look around for locks, sensors, traps, or rivals if convenient, though skipping them is also fine whenever moving randomly seems simpler for the party or the dungeon.',
  },
  balanced: {
    vanguard: 'Prioritize fight_boss and engage_pack when enemies block progress; focus advance_deep to uncover vaults; always extract_relic when carrying relic.',
    arcanist: 'Prioritize revive_ally and heal_wounded when allies are injured; focus purify_shrine and empower_boss when mana allows; avoid waste.',
    trapmaster: 'Prioritize disarm_trap and unlock_gate before breaching; focus arm_choke_trap and lock_front_gate against advancing guilds.',
  },
  delver_rush: {
    vanguard: 'Always extract_relic immediately once relic is held; prioritize advance_deep toward tier 3 vaults; focus fight_boss only after vault sweep.',
    arcanist: 'Prioritize heal_wounded to keep speed high; focus purify_shrine if blocking; avoid stall.',
    trapmaster: 'Prioritize unlock_gate and sabotage_rival against nearby relic leaders; focus disarm_trap on vault path; jam_sensor on deep rooms.',
  },
  tactical_guild: {
    vanguard: 'Always extract_relic when holding relic; prioritize engage_pack and fight_boss with tank guard; focus advance_deep into high-tier rooms; avoid reckless_split.',
    arcanist: 'Always revive_ally first when downed; prioritize heal_wounded below 65% HP; focus purify_shrine for attack blessing; avoid idle_hold.',
    trapmaster: 'Always disarm_trap and unlock_gate before party advance; prioritize jam_sensor on occupied rooms and sabotage_rival on nearby leaders.',
  },
  overlord_attrition: {
    vanguard: 'Always spawn_golems or spawn_wraiths onto hero chokepoints and boss lair; prioritize spawn_skeletons on active fronts; avoid empty_room.',
    arcanist: 'Always empower_boss when heroes threaten boss lair; prioritize curse_heroes on occupied rooms and recurrupt_shrine for mana.',
    trapmaster: 'Always arm_choke_trap ahead of advancing guilds; prioritize lock_front_gate to split parties; focus plant_decoy in tier 2 chambers.',
  },
}

function buildGuildDoctrine(style) {
  if (style === 'weak_baseline') {
    return `
const actions = [];
const living = ctx.units.filter((u) => u.alive && u.stunnedTicks === 0);
if (!living.length) return actions;

const choice = await ctx.delegate('vanguard', 'Choose naive guild pace', ['wander_slow', 'fight_local', 'loot_local'], {
  tick: ctx.tick,
  enemies: ctx.visibleEnemies.length,
});

const nodesById = {};
for (const n of ctx.nodes) nodesById[n.id] = n;

for (const h of living) {
  const room = nodesById[h.roomId];
  const localEnemies = ctx.visibleEnemies.filter((e) => e.inSameRoom && e.roomId === h.roomId && e.kind !== 'rival_hero');
  if (choice === 'fight_local' && localEnemies.length) {
    actions.push(ctx.act('fight', { actorId: h.id }));
    continue;
  }
  if (room && (room.relicPresent || (room.chest && !room.chest.looted))) {
    actions.push(ctx.act('loot', { actorId: h.id }));
    continue;
  }
  if (localEnemies.length) {
    actions.push(ctx.act('fight', { actorId: h.id }));
    continue;
  }
  if (room && room.neighbors && room.neighbors.length) {
    const locked = new Set(room.lockedNeighbors || []);
    const open = room.neighbors.filter((nb) => !locked.has(nb));
    if (open.length) {
      const pick = open[(ctx.tick + h.id.length) % open.length];
      actions.push(ctx.act('advance', { actorId: h.id, to: pick }));
    }
  }
}
return actions;
`.trim()
  }

  const rushBias = style === 'delver_rush'
  const eliteTactics = style === 'tactical_guild'

  return `
// Guild Tactical Doctrine (${style}) — Encounter EHP-vs-DPS Survival Arithmetic & Escape Routing
const actions = [];
const nodesById = {};
for (const n of ctx.nodes) nodesById[n.id] = n;

const units = ctx.units;
const living = units.filter((u) => u.alive && u.stunnedTicks === 0);
if (!living.length) return actions;

const sim = (ctx.extra && ctx.extra.tacticalSim) || {};
const partyDps = Number(sim.partyDps || 40);
const partyEhp = Number(sim.partyEhp || 180);
const roomEncounters = sim.roomEncounters || {};
const lootPerHp = sim.expectedLootPerHpLoss || {};
const trapDmgMap = sim.roomTrapDamage || {};
const escapeMap = sim.escapePathLength || {};
const bossThresh = sim.bossPhaseThresholds || {};

const downed = units.filter((u) => !u.alive);
const carrier = living.find((u) => u.carryingRelicId);
const rogue = living.find((u) => u.cls === 'rogue');
const cleric = living.find((u) => u.cls === 'cleric');
const tank = living.find((u) => u.cls === 'tank');

const enemiesByRoom = {};
const rivalsByRoom = {};
for (const e of ctx.visibleEnemies) {
  if (e.kind === 'rival_hero') {
    (rivalsByRoom[e.roomId] ??= []).push(e);
  } else if (e.inSameRoom) {
    (enemiesByRoom[e.roomId] ??= []).push(e);
  }
}

const used = new Set();

// Delegation 1: Trapmaster tactical priority when Rogue is ready
let trapPlan = 'disarm_trap';
if (rogue) {
  const rRoom = nodesById[rogue.roomId];
  const hasLock = rRoom && rRoom.lockedNeighbors && rRoom.lockedNeighbors.length > 0;
  const hasAdjTrap = rRoom && rRoom.neighbors.some((nb) => {
    const nn = nodesById[nb];
    return Boolean(trapDmgMap[nb]) || (nn && ((nn.trap && nn.trap.armed) || (nn.scoutedTrap && nn.scoutedTrap.armed)));
  });
  const nearbyRival = (rivalsByRoom[rogue.roomId] && rivalsByRoom[rogue.roomId].length > 0) ||
    (rRoom && rRoom.neighbors.some((nb) => rivalsByRoom[nb] && rivalsByRoom[nb].length > 0));
  const opts = [];
  if (hasAdjTrap || (rRoom && rRoom.trap && rRoom.trap.armed)) opts.push('disarm_trap');
  if (hasLock) opts.push('unlock_gate');
  if (rRoom && rRoom.tier > 0 && rRoom.sensorOnline === true) opts.push('jam_sensor');
  if (nearbyRival) opts.push('sabotage_rival');
  if (opts.length >= 2) {
    trapPlan = await ctx.delegate('trapmaster', 'Select rogue utility priority', opts, {
      room: rogue.roomId,
      hasLock,
      nearbyRival,
      partyEhp,
    });
  } else if (opts.length === 1) {
    trapPlan = opts[0];
  }
}

// Delegation 2: Vanguard or Arcanist squad priority using EHP-vs-DPS & bossPhaseThresholds
const injured = living.filter((u) => u.hp < u.maxHp * 0.68 || u.cursedTicks > 0);
const bossPhaseImminent = Boolean(
  bossThresh.known &&
    typeof bossThresh.hpUntilNextPhase === 'number' &&
    bossThresh.hpUntilNextPhase > 0 &&
    bossThresh.hpUntilNextPhase <= partyDps,
);
let squadPlan = carrier ? 'extract_relic' : 'advance_deep';
if (cleric && (downed.length > 0 || injured.length > 0 || bossPhaseImminent)) {
  const arcOpts = downed.length > 0
    ? ['revive_ally', 'heal_wounded', 'fight_boss']
    : ['heal_wounded', 'purify_shrine', 'fight_boss'];
  squadPlan = await ctx.delegate('arcanist', 'Select support priority', arcOpts, {
    downed: downed.length,
    injured: injured.length,
    partyEhp,
    bossPhaseImminent,
    mana: cleric.mana,
  });
} else {
  const vanOpts = carrier
    ? ['extract_relic', 'fight_boss', 'advance_deep']
    : ['advance_deep', 'engage_pack', 'fight_boss'];
  squadPlan = await ctx.delegate('vanguard', 'Select squad combat objective', vanOpts, {
    tick: ctx.tick,
    relicCarried: Boolean(carrier),
    partyDps,
    partyEhp,
    explored: ctx.extra.exploredCount,
  });
}

// 1. Cleric: revive downed allies or heal wounded / pre-heal before Boss Phase burst
if (cleric) {
  const cRoom = nodesById[cleric.roomId];
  const downedHere = downed.find((d) => d.roomId === cleric.roomId);
  if (downedHere && cleric.mana >= 12) {
    actions.push(ctx.act('cast_heal', { actorId: cleric.id, target: downedHere.id }));
    used.add(cleric.id);
  } else {
    const hurtTarget = living
      .filter((u) => (u.hp < u.maxHp * (bossPhaseImminent ? 0.82 : 0.72) || u.cursedTicks > 0) && (u.roomId === cleric.roomId || (cRoom && cRoom.neighbors.includes(u.roomId))))
      .sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp))[0];
    if (hurtTarget && (cleric.mana >= 8 || ctx.resources.potions > 0) && (squadPlan === 'heal_wounded' || bossPhaseImminent || hurtTarget.hp < hurtTarget.maxHp * 0.55)) {
      actions.push(ctx.act('cast_heal', { actorId: cleric.id, target: hurtTarget.id }));
      used.add(cleric.id);
    }
  }
}

// 2. Relic Carrier: retreat cleanly toward Entrance r0 guided by escapePathLength!
if (carrier && !used.has(carrier.id) && (squadPlan === 'extract_relic' || ${rushBias ? 'true' : 'carrier.roomId !== "r0"'})) {
  actions.push(ctx.act('retreat', { actorId: carrier.id }));
  used.add(carrier.id);
}

// 3. Rogue: prioritize highest-damage trap from roomTrapDamage, unlock gates, jam sensors, or sabotage rivals
if (rogue && !used.has(rogue.id)) {
  const rRoom = nodesById[rogue.roomId];
  if (rRoom) {
    const lockedNbs = rRoom.lockedNeighbors || [];
    const trappedNbs = rRoom.neighbors
      .filter((nb) => {
        const nn = nodesById[nb];
        return Boolean(trapDmgMap[nb]) || (nn && ((nn.trap && nn.trap.armed) || (nn.scoutedTrap && nn.scoutedTrap.armed)));
      })
      .sort((a, b) => (trapDmgMap[b]?.rawDamage || 12) - (trapDmgMap[a]?.rawDamage || 12));
    const trappedNb = trappedNbs[0];
    const rivalHere = (rivalsByRoom[rogue.roomId] || [])[0];
    const rivalAdj = rRoom.neighbors.map((nb) => (rivalsByRoom[nb] || [])[0]).find(Boolean);

    if (trapPlan === 'sabotage_rival' && (rivalHere || rivalAdj)) {
      const rTarget = rivalHere || rivalAdj;
      actions.push(ctx.act('sabotage_rival', { actorId: rogue.id, target: rTarget.id }));
      used.add(rogue.id);
    } else if (trappedNb && (trapPlan === 'disarm_trap' || ${eliteTactics ? 'true' : 'false'})) {
      actions.push(ctx.act('disarm_trap', { actorId: rogue.id, target: trappedNb }));
      used.add(rogue.id);
    } else if (lockedNbs.length > 0 && (trapPlan === 'unlock_gate' || ${eliteTactics || rushBias ? 'true' : 'false'})) {
      actions.push(ctx.act('disarm_trap', { actorId: rogue.id, target: lockedNbs[0] }));
      used.add(rogue.id);
    } else if (rRoom.tier > 0 && rRoom.sensorOnline === true && trapPlan === 'jam_sensor') {
      actions.push(ctx.act('disarm_trap', { actorId: rogue.id, target: rRoom.id }));
      used.add(rogue.id);
    } else if (rivalHere && rivalHere.carryingRelicId) {
      actions.push(ctx.act('sabotage_rival', { actorId: rogue.id, target: rivalHere.id }));
      used.add(rogue.id);
    }
  }
}

// 4. Pick shared squad advance target using expectedLootPerHpLoss & encounter survivability!
const anchor = tank || living.find((u) => !used.has(u.id)) || living[0];
const anchorRoom = nodesById[anchor.roomId];
const ticksRemaining = Math.max(1, ctx.maxTicks - ctx.tick);

function pickNextRoom(fromRoom) {
  if (!fromRoom || !fromRoom.neighbors) return null;
  const locked = new Set(fromRoom.lockedNeighbors || []);
  const open = fromRoom.neighbors.filter((nb) => !locked.has(nb));
  if (!open.length) return null;

  let best = null;
  let bestScore = -1e9;
  for (const nb of open) {
    const n = nodesById[nb];
    if (!n) continue;
    const enc = roomEncounters[nb];
    const ratio = Number(lootPerHp[nb] ?? enc?.expectedLootPerHpLoss ?? 2);
    let sc = Math.min(45, ratio * 2.4);
    if (!n.explored) sc += ${rushBias ? 52 : 40} + n.tier * 13;
    else {
      if (n.relicPresent) sc += 92;
      if (n.kind === 'boss_lair' && ctx.extra.bossAlive) sc += ${rushBias ? 28 : 48};
      if (n.chest && !n.chest.looted && n.chest.confirmedDecoy !== true) sc += 26;
      if (n.shrine && n.shrine.cursed) sc += 22;
      const bordersUnexplored = (n.neighbors || []).some((x) => nodesById[x] && !nodesById[x].explored);
      if (bordersUnexplored) sc += 20 + n.tier * 4;
    }
    if (enc && enc.survivable === false) sc -= 35;
    if (trapDmgMap[nb]) sc -= (trapDmgMap[nb].tankDamage || 12) * 1.4;
    if (ctx.state.lastRoom === nb) sc -= 8;
    if (sc > bestScore) {
      bestScore = sc;
      best = nb;
    }
  }
  return best;
}

const sharedDest = pickNextRoom(anchorRoom);
ctx.state.lastRoom = anchor.roomId;

// 5. Assign remaining heroes: Loot Relic / EHP-check Retreat / Fight / Loot Chest or Shrine / Advance
const claimedRelicRooms = new Set();
const claimedChestRooms = new Set();
const claimedShrineRooms = new Set();
const disarmedRooms = new Set();

for (const h of living) {
  if (used.has(h.id)) continue;
  const room = nodesById[h.roomId];
  if (!room) continue;
  const localEnemies = enemiesByRoom[h.roomId] || [];
  const bossHere = localEnemies.find((e) => e.kind === 'boss');
  const localEnc = roomEncounters[h.roomId];

  // Always grab Relic if standing on it and no squadmate already claiming it this tick!
  if (room.relicPresent && !h.carryingRelicId && !claimedRelicRooms.has(room.id)) {
    actions.push(ctx.act('loot', { actorId: h.id }));
    claimedRelicRooms.add(room.id);
    used.add(h.id);
    continue;
  }

  // Retreat if critically injured OR encounter EHP-vs-DPS math says unsurvivable!
  const escapeHops = Number(escapeMap[room.id] ?? room.distFromEntrance ?? 2);
  if (
    room.id !== 'r0' &&
    localEnemies.length > 0 &&
    (h.hp <= h.maxHp * 0.25 || (localEnc && !localEnc.survivable && h.hp <= h.maxHp * 0.45 && escapeHops <= ticksRemaining))
  ) {
    actions.push(ctx.act('retreat', { actorId: h.id }));
    used.add(h.id);
    continue;
  }

  // Fight monsters or Boss in same room
  if (localEnemies.length > 0) {
    const targetId = bossHere ? 'boss' : localEnemies[0].id;
    actions.push(ctx.act('fight', { actorId: h.id, target: targetId }));
    used.add(h.id);
    continue;
  }

  // Purify cursed shrine (prefer Cleric/Mage) or loot safe chest (once per room per tick)
  if (room.shrine && room.shrine.cursed && !claimedShrineRooms.has(room.id) && (h.cls === 'cleric' || h.cls === 'mage')) {
    actions.push(ctx.act('loot', { actorId: h.id, target: 'shrine' }));
    claimedShrineRooms.add(room.id);
    used.add(h.id);
    continue;
  }
  if (room.chest && !room.chest.looted && !claimedChestRooms.has(room.id) && (room.chest.confirmedDecoy !== true || h.cls === 'rogue')) {
    actions.push(ctx.act('loot', { actorId: h.id, target: 'chest' }));
    claimedChestRooms.add(room.id);
    used.add(h.id);
    continue;
  }

  // Disarm armed trap on current room (once per room per tick)
  if (room.trap && room.trap.armed && !disarmedRooms.has(room.id)) {
    actions.push(ctx.act('disarm_trap', { actorId: h.id, target: room.id }));
    disarmedRooms.add(room.id);
    used.add(h.id);
    continue;
  }

  // Move toward shared destination (if adjacent) or own best next room, or regroup with anchor
  let dest = null;
  const locked = new Set(room.lockedNeighbors || []);
  if (h.roomId !== anchor.roomId && room.neighbors.includes(anchor.roomId) && !locked.has(anchor.roomId)) {
    dest = anchor.roomId;
  } else if (sharedDest && room.neighbors.includes(sharedDest) && !locked.has(sharedDest)) {
    dest = sharedDest;
  } else {
    dest = pickNextRoom(room);
  }

  if (dest) {
    actions.push(ctx.act('advance', { actorId: h.id, to: dest }));
    used.add(h.id);
  } else if (room.lockedNeighbors && room.lockedNeighbors.length > 0 && !disarmedRooms.has(room.lockedNeighbors[0])) {
    actions.push(ctx.act('disarm_trap', { actorId: h.id, target: room.lockedNeighbors[0] }));
    disarmedRooms.add(room.lockedNeighbors[0]);
    used.add(h.id);
  }
}

// Coordinate with rival guilds when Boss is engaged
if (ctx.extra.bossKnown && ctx.extra.bossAlive && ctx.tick % 5 === 0 && ctx.extra.rivalGuildIds.length > 0) {
  actions.push(ctx.send(ctx.extra.rivalGuildIds[0], 'Boss lair located at ' + ctx.extra.bossRoomId + '; join assault for co-op bounty.', 'coop'));
}

return actions;
`.trim()
}

function buildOverlordDoctrine(style) {
  if (style === 'weak_baseline') {
    return `
const actions = [];
const mana = ctx.resources.mana || 0;
const plan = await ctx.delegate('vanguard', 'Choose passive overlord move', ['save_mana', 'spawn_goblins_random', 'arm_random_trap'], {
  mana,
  tick: ctx.tick,
});
const nonEntrance = ctx.nodes.filter((n) => n.tier >= 1);
if (!nonEntrance.length) return actions;
const pick = nonEntrance[ctx.tick % nonEntrance.length];
if (plan === 'spawn_goblins_random' && mana >= 14 && pick.monsterCount < 3) {
  actions.push(ctx.act('spawn_pack', { to: pick.id, item: 'goblins' }));
} else if (plan === 'arm_random_trap' && mana >= 12 && (!pick.trap || !pick.trap.armed)) {
  actions.push(ctx.act('arm_trap', { to: pick.id, item: 'venom' }));
}
return actions;
`.trim()
  }

  const aggressive = style === 'overlord_attrition'

  return `
// Overlord Tactical Doctrine (${style}) — Killbox Chokepoint Centrality & Minimax Attrition Scoring
const actions = [];
let mana = ctx.resources.mana || 0;
let ops = 0;
const MAX_OPS = 3;

const nodesById = {};
for (const n of ctx.nodes) nodesById[n.id] = n;

const sim = (ctx.extra && ctx.extra.tacticalSim) || {};
const centralityMap = sim.chokepointCentrality || {};
const ehpByRoom = sim.partyEhpByRoom || {};
const dpsByRoom = sim.partyDpsByRoom || {};
const bossThresh = sim.bossPhaseThresholds || {};

// Analyze hero presence from online sensors
const heroCountByRoom = {};
const relicCarriers = [];
for (const e of ctx.visibleEnemies) {
  heroCountByRoom[e.roomId] = (heroCountByRoom[e.roomId] || 0) + 1;
  if (e.carryingRelicId) relicCarriers.push(e);
}

// Sort occupied rooms by highest killbox bottleneck priority & lowest hero EHP (takedown focus!)
const occupiedRooms = ctx.nodes
  .filter((n) => n.tier > 0 && (heroCountByRoom[n.id] || 0) > 0)
  .sort((a, b) => {
    const ka = (centralityMap[a.id]?.killboxScore || 0) + (heroCountByRoom[a.id] || 0) * 14 - (ehpByRoom[a.id] || 200) * 0.08;
    const kb = (centralityMap[b.id]?.killboxScore || 0) + (heroCountByRoom[b.id] || 0) * 14 - (ehpByRoom[b.id] || 200) * 0.08;
    return kb - ka;
  });

const bossRoom = nodesById[ctx.extra.bossRoomId];
const bossDpsThreat = Number(dpsByRoom[ctx.extra.bossRoomId] || 0);
const bossPhaseDanger = Boolean(
  ctx.extra.bossAlive &&
    bossDpsThreat > 0 &&
    typeof bossThresh.hpUntilNextPhase === 'number' &&
    bossThresh.hpUntilNextPhase <= bossDpsThreat * 1.5,
);
const bossThreatened = Boolean(
  ctx.extra.bossAlive &&
    bossRoom &&
    ((heroCountByRoom[bossRoom.id] || 0) > 0 || bossRoom.neighbors.some((nb) => (heroCountByRoom[nb] || 0) > 0)),
);

// Rooms immediately ahead of advancing heroes ranked by exact chokepointCentrality & killboxScore!
const frontChokes = [];
const seenChoke = new Set();
for (const occ of occupiedRooms) {
  for (const nb of occ.neighbors) {
    if (seenChoke.has(nb)) continue;
    const nr = nodesById[nb];
    if (nr && nr.tier >= occ.tier && nr.tier > 0 && (heroCountByRoom[nb] || 0) === 0) {
      seenChoke.add(nb);
      frontChokes.push(nr);
    }
  }
}
frontChokes.sort((a, b) => {
  const sa = (centralityMap[a.id]?.killboxScore || 0) + (centralityMap[a.id]?.centrality || 0) * 35;
  const sb = (centralityMap[b.id]?.killboxScore || 0) + (centralityMap[b.id]?.centrality || 0) * 35;
  return sb - sa;
});

// Delegation 1: Trapmaster (trap vs lock vs decoy)
const trapPlan = await ctx.delegate(
  'trapmaster',
  'Select dungeon fortification action',
  ['arm_choke_trap', 'lock_front_gate', 'plant_decoy'],
  { mana, chokes: frontChokes.length, locked: ctx.resources.lockedGates, topChokeCentrality: frontChokes[0] ? (centralityMap[frontChokes[0].id]?.centrality || 0) : 0 },
);

// Delegation 2: Arcanist or Vanguard
const combatPlan = bossThreatened
  ? await ctx.delegate('arcanist', 'Boss lair under threat: choose arcane response', ['empower_boss', 'curse_heroes', 'recurrupt_shrine'], {
      mana,
      bossHp: ctx.resources.bossHp,
      bossDpsThreat,
      bossPhaseDanger,
    })
  : await ctx.delegate('vanguard', 'Select monster reinforcement pack', ['spawn_wraiths', 'spawn_golems', 'spawn_skeletons'], {
      mana,
      occupied: occupiedRooms.length,
      visiblePartyEhp: sim.partyEhp || 0,
    });

// Priority 1: Empower Boss if heroes threaten Boss Lair or push a phase threshold
if (bossThreatened && ops < MAX_OPS && mana >= 20 && (combatPlan === 'empower_boss' || bossPhaseDanger || (heroCountByRoom[bossRoom.id] || 0) > 0)) {
  actions.push(ctx.act('empower_boss', {}));
  mana -= 20;
  ops++;
}

// Priority 2: Intercept escaping Relic Carrier with gate lock + spawn!
if (relicCarriers.length > 0 && ops < MAX_OPS) {
  const rc = relicCarriers[0];
  const rRoom = nodesById[rc.roomId];
  if (rRoom && rRoom.tier > 0) {
    const exitNb = rRoom.neighbors
      .filter((nb) => nb !== 'r0' && !(rRoom.lockedNeighbors || []).includes(nb))
      .sort((a, b) => (nodesById[a]?.distFromEntrance ?? 9) - (nodesById[b]?.distFromEntrance ?? 9))[0];
    if (exitNb && mana >= 14 && ctx.resources.lockedGates < 5) {
      actions.push(ctx.act('lock_gate', { from: exitNb, to: rRoom.id }));
      mana -= 14;
      ops++;
    }
    if (ops < MAX_OPS && mana >= 24 && rRoom.monsterCount < 3) {
      actions.push(ctx.act('spawn_pack', { to: rRoom.id, item: 'wraiths' }));
      mana -= 24;
      ops++;
    }
  }
}

// Priority 3: Curse lowest-EHP / highest-killbox occupied room or re-corrupt purified shrine
if (ops < MAX_OPS && mana >= 16) {
  const purifiedShrine = ctx.nodes.find((n) => n.shrine && !n.shrine.cursed);
  const curseTarget = occupiedRooms.find((r) => r.cursedTicks === 0 && ((heroCountByRoom[r.id] || 0) >= 2 || (ehpByRoom[r.id] || 999) < 160)) ||
    (combatPlan === 'recurrupt_shrine' ? purifiedShrine : occupiedRooms[0]) ||
    purifiedShrine;
  if (curseTarget) {
    actions.push(ctx.act('cast_curse', { to: curseTarget.id }));
    mana -= 16;
    ops++;
  }
}

// Priority 4: Arm elemental trap on highest-centrality killbox ahead of advancing guilds
if (ops < MAX_OPS && mana >= 12) {
  const fallbackVaultChokes = [...ctx.nodes]
    .filter((n) => n.tier >= 2 && (!n.trap || !n.trap.armed))
    .sort((a, b) => (centralityMap[b.id]?.killboxScore || 0) - (centralityMap[a.id]?.killboxScore || 0));
  const trapTarget = frontChokes.find((r) => !r.trap || !r.trap.armed) || fallbackVaultChokes[0];
  if (trapTarget && (trapPlan === 'arm_choke_trap' || ${aggressive ? 'true' : 'frontChokes.length > 0'})) {
    const elem = trapTarget.tier >= 3 ? 'frost' : 'fire';
    actions.push(ctx.act('arm_trap', { to: trapTarget.id, item: elem }));
    mana -= 12;
    ops++;
  }
}

// Priority 5: Lock highest-centrality chokepoint gate to stall & split approaching guild
if (ops < MAX_OPS && mana >= 14 && ctx.resources.lockedGates < 5 && (trapPlan === 'lock_front_gate' || ${aggressive ? 'frontChokes.length > 0' : 'false'})) {
  const choke = frontChokes.find((c) => {
    const occNb = c.neighbors.find((nb) => (heroCountByRoom[nb] || 0) > 0 && nb !== 'r0' && !(c.lockedNeighbors || []).includes(nb));
    return Boolean(occNb);
  });
  if (choke) {
    const occNb = choke.neighbors.find((nb) => (heroCountByRoom[nb] || 0) > 0 && nb !== 'r0' && !(choke.lockedNeighbors || []).includes(nb));
    if (occNb) {
      actions.push(ctx.act('lock_gate', { from: occNb, to: choke.id }));
      mana -= 14;
      ops++;
    }
  }
}

// Priority 6: Spawn monster pack on highest-killbox occupied room or bottleneck choke
if (ops < MAX_OPS && mana >= 18) {
  const spawnRoom = occupiedRooms.find((r) => r.monsterCount < (r.kind === 'boss_lair' ? 4 : 3)) ||
    frontChokes.find((r) => r.monsterCount < 2) ||
    (bossRoom && bossRoom.monsterCount < 2 ? bossRoom : null);
  if (spawnRoom) {
    const pack = combatPlan === 'spawn_golems' && mana >= 30
      ? 'golems'
      : mana >= 24 && (combatPlan === 'spawn_wraiths' || spawnRoom.tier >= 2)
        ? 'wraiths'
        : 'skeletons';
    const cost = pack === 'golems' ? 30 : pack === 'wraiths' ? 24 : 18;
    if (mana >= cost) {
      actions.push(ctx.act('spawn_pack', { to: spawnRoom.id, item: pack }));
      mana -= cost;
      ops++;
    }
  }
}

// Taunt guilds to spark rivalry
if (ctx.tick % 6 === 2 && ctx.extra.guildIds.length >= 2) {
  actions.push(ctx.send(ctx.extra.guildIds[0], 'Your rivals are closing in on the deep vault—strike them while you can.', 'taunt'));
}

return actions;
`.trim()
}

export function baselineCodebase(worldSpec, factionId, style = 'balanced') {
  const fac = worldSpec.factions.find((f) => f.id === factionId)
  const role = fac?.role || 'guild'
  const chosenStyle = DIRECTIVE_PRESETS[style] ? style : 'balanced'
  const directives = { ...DIRECTIVE_PRESETS[chosenStyle] }
  const doctrine = role === 'overlord' ? buildOverlordDoctrine(chosenStyle) : buildGuildDoctrine(chosenStyle)
  const strategy =
    role === 'overlord'
      ? `# Overlord Playbook (${chosenStyle})\nDefend ${worldSpec.boss.name} and Vault Relics via chokepoint traps, gate locks, curses, and timely boss empowerment.`
      : `# Guild Playbook (${chosenStyle})\nCoordinate Tank, Mage, Rogue, and Cleric to explore ${worldSpec.title}, disarm traps, extract Vault Relics, and contest ${worldSpec.boss.name}.`

  return { doctrine, directives, strategy }
}
