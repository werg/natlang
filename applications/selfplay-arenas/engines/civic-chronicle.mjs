// Engine Family #10: Civic Chronicle
// Living City-State Politics, Faction Assemblies, Guild Strikes, Epidemics & Crisis Governance.
// Implements the Unified Self-Play Arena Contract (`../core/contract.mjs`).

import { hashString, makeRng } from '../core/contract.mjs'

export const FAMILY_ID = 'civic-chronicle'

export const FAMILY_META = {
  id: FAMILY_ID,
  title: 'Civic Chronicle',
  genre: 'Living City-State Politics, Faction Assemblies, Guild Strikes, Epidemics & Crisis Governance',
  description:
    'Rival political factions vie for Council Seats, Coalition Votes, Public Works prestige, and hidden agendas across a living 10-to-16 ward city-state battered by famines, guild strikes, river floods, plagues, and border sieges — under strict fog-of-war and a collective civic collapse floor where everyone loses if the city falls.',
  mechanics: [
    'ward-governance',
    'fog-of-war-rumors',
    'council-seat-assembly',
    'coalition-voting',
    'civic-collapse-threshold',
    'guild-strikes',
    'epidemics-and-famine',
    'public-works-projects',
    'private-diplomacy-mailbox',
    'weak-worker-delegation',
    'cascading-world-events',
    'faction-reputation-trust',
    'fog-private-secret-agendas',
    'coordinated-action-synergies',
  ],
  roles: ['whip', 'steward', 'orator'],
}

// ============================================================================
// Canonical Factions, Wards, Edicts, Public Works & Crises
// ============================================================================

const FACTION_ARCHETYPES = {
  merchant_senate: {
    id: 'merchant_senate',
    name: 'Merchant Senate',
    personality:
      'Mercantile oligarchs defending harbor tariffs, credit houses, granary contracts, and commercial stability.',
    agendaId: 'trade_dominance',
    agendaLabel: 'Control >= 2 trade wards (harbor/market/core) and end with treasury >= 80 or >= 3 trade wards.',
    preferredDistricts: ['harbor', 'market', 'core'],
    defaultStyle: 'balanced',
  },
  artisan_guilds: {
    id: 'artisan_guilds',
    name: 'Artisan Guilds',
    personality:
      'Craft masters and syndicate stewards wielding foundry labor, public works muscle, and strike leverage.',
    agendaId: 'guild_hegemony',
    agendaLabel: 'Control >= 2 industrial/market wards with average controlled guild sentiment >= 60.',
    preferredDistricts: ['industrial', 'market', 'harbor'],
    defaultStyle: 'populist',
  },
  iron_watch: {
    id: 'iron_watch',
    name: 'Iron Watch',
    personality:
      'Garrison marshals and citadel wardens enforcing curfews, border defense, and uncompromising civic order.',
    agendaId: 'fortress_order',
    agendaLabel: 'Control >= 2 military/core wards while keeping average controlled ward unrest <= 30.',
    preferredDistricts: ['military', 'core', 'industrial'],
    defaultStyle: 'authoritarian',
  },
  reform_assembly: {
    id: 'reform_assembly',
    name: 'Reform Assembly',
    personality:
      'Neighborhood tribunes, jurists, and university delegates pursuing anti-corruption audits and broad coalitions.',
    agendaId: 'coalition_tribune',
    agendaLabel: 'Win >= 2 Council Assembly sessions (or hold an active coalition at end) and back >= 2 Public Works.',
    preferredDistricts: ['academic', 'core', 'suburb'],
    defaultStyle: 'technocrat',
  },
  high_cloister: {
    id: 'high_cloister',
    name: 'High Cloister',
    personality:
      'Cathedral almoners and hospitaler orders protecting public health, sanctuary granaries, and moral legitimacy.',
    agendaId: 'sanctuary_patron',
    agendaLabel: 'Keep citywide average plague risk <= 35 (or fund >= 4 relief operations) and hold a sacred/academic ward.',
    preferredDistricts: ['sacred', 'academic', 'suburb'],
    defaultStyle: 'balanced',
  },
}

const WARD_LIBRARY = [
  { id: 'old_quarter', name: 'Old Quarter', district: 'core', seats: 2, baseTax: 14, baseGrain: 62, baseUnrest: 24, basePlague: 20, baseGuild: 54, waterfront: true, perimeter: false },
  { id: 'harbor_docks', name: 'Harbor Docks', district: 'harbor', seats: 2, baseTax: 18, baseGrain: 68, baseUnrest: 30, basePlague: 26, baseGuild: 48, waterfront: true, perimeter: true },
  { id: 'foundry_ward', name: 'Foundry Ward', district: 'industrial', seats: 2, baseTax: 16, baseGrain: 54, baseUnrest: 36, basePlague: 24, baseGuild: 42, waterfront: true, perimeter: false },
  { id: 'cathedral_hill', name: 'Cathedral Hill', district: 'sacred', seats: 2, baseTax: 12, baseGrain: 64, baseUnrest: 18, basePlague: 16, baseGuild: 58, waterfront: false, perimeter: false },
  { id: 'university', name: 'University', district: 'academic', seats: 2, baseTax: 11, baseGrain: 60, baseUnrest: 26, basePlague: 18, baseGuild: 56, waterfront: false, perimeter: false },
  { id: 'market_square', name: 'Market Square', district: 'market', seats: 3, baseTax: 20, baseGrain: 66, baseUnrest: 28, basePlague: 22, baseGuild: 52, waterfront: false, perimeter: false },
  { id: 'citadel', name: 'Citadel', district: 'military', seats: 2, baseTax: 13, baseGrain: 72, baseUnrest: 14, basePlague: 12, baseGuild: 50, waterfront: false, perimeter: true },
  { id: 'barracks', name: 'Barracks', district: 'military', seats: 1, baseTax: 9, baseGrain: 66, baseUnrest: 18, basePlague: 16, baseGuild: 48, waterfront: false, perimeter: true },
  { id: 'granary_row', name: 'Granary Row', district: 'market', seats: 2, baseTax: 13, baseGrain: 78, baseUnrest: 24, basePlague: 18, baseGuild: 54, waterfront: true, perimeter: false },
  { id: 'rivergate', name: 'Rivergate', district: 'harbor', seats: 1, baseTax: 14, baseGrain: 58, baseUnrest: 30, basePlague: 24, baseGuild: 46, waterfront: true, perimeter: true },
  { id: 'weavers_lane', name: "Weaver's Lane", district: 'industrial', seats: 1, baseTax: 13, baseGrain: 52, baseUnrest: 34, basePlague: 22, baseGuild: 44, waterfront: false, perimeter: false },
  { id: 'shipyard', name: 'Shipyard', district: 'harbor', seats: 2, baseTax: 17, baseGrain: 56, baseUnrest: 32, basePlague: 25, baseGuild: 45, waterfront: true, perimeter: true },
  { id: 'old_bridge', name: 'Old Bridge', district: 'core', seats: 1, baseTax: 12, baseGrain: 55, baseUnrest: 28, basePlague: 22, baseGuild: 50, waterfront: true, perimeter: false },
  { id: 'mint_quarter', name: 'Mint Quarter', district: 'core', seats: 2, baseTax: 19, baseGrain: 64, baseUnrest: 22, basePlague: 15, baseGuild: 52, waterfront: false, perimeter: false },
  { id: 'apothecary_row', name: 'Apothecary Row', district: 'academic', seats: 1, baseTax: 11, baseGrain: 58, baseUnrest: 20, basePlague: 14, baseGuild: 60, waterfront: false, perimeter: false },
  { id: 'belltower_commons', name: 'Belltower Commons', district: 'suburb', seats: 1, baseTax: 9, baseGrain: 48, baseUnrest: 35, basePlague: 26, baseGuild: 50, waterfront: false, perimeter: true },
]

export const EDICTS = {
  grain_rationing: {
    id: 'grain_rationing',
    name: 'Grain Rationing Charter',
    influenceCost: 10,
    treasuryCost: 10,
    duration: 5,
    description: 'Halves grain loss, restores +5 grain/tick to hungry wards, calms famine unrest.',
  },
  quarantine_charter: {
    id: 'quarantine_charter',
    name: 'Quarantine Charter',
    influenceCost: 10,
    treasuryCost: 8,
    duration: 5,
    description: 'Cuts plague contagion by 70% and reduces plagueRisk by 8/tick in afflicted wards (-10% tax).',
  },
  guild_concession: {
    id: 'guild_concession',
    name: 'Guild Charter Concession',
    influenceCost: 10,
    treasuryCost: 12,
    duration: 5,
    description: 'Ends up to 3 active guild strikes immediately, +8 guildSentiment/tick, prevents spontaneous strikes.',
  },
  civic_amnesty: {
    id: 'civic_amnesty',
    name: 'Civic Amnesty Decree',
    influenceCost: 12,
    treasuryCost: 10,
    duration: 4,
    description: '+3.5 cityStability/tick, -7 unrest/tick in restless wards, +4 proposer legitimacy.',
  },
  watch_curfew: {
    id: 'watch_curfew',
    name: 'Iron Watch Curfew',
    influenceCost: 9,
    treasuryCost: 6,
    duration: 4,
    description: '-10 unrest/tick in wards with wardens, halts riot spread (-3 guildSentiment/tick).',
  },
  sanitation_mandate: {
    id: 'sanitation_mandate',
    name: 'Sanitation Mandate',
    influenceCost: 11,
    treasuryCost: 14,
    duration: 5,
    description: '-8 plagueRisk/tick citywide and +2 cityStability/tick.',
  },
  emergency_levy: {
    id: 'emergency_levy',
    name: 'Emergency War Levy',
    influenceCost: 8,
    treasuryCost: 0,
    duration: 2,
    description: 'Raises +26 immediate treasury (+10 to coalition partners) at cost of +7 unrest and -4 legitimacy.',
  },
  harbor_tariff: {
    id: 'harbor_tariff',
    name: 'Harbor Tariff Accord',
    influenceCost: 10,
    treasuryCost: 5,
    duration: 5,
    description: '+35% tax yield in harbor and market wards.',
  },
}

const PUBLIC_WORK_TEMPLATES = {
  granary_vaults: {
    id: 'granary_vaults',
    name: 'Grand Granary Vaults',
    cost: 56,
    benefit: '+12 grain to all wards on completion, +3 grain/tick regen, +6 stability.',
  },
  quarantine_lazaretto: {
    id: 'quarantine_lazaretto',
    name: 'St. Jude Lazaretto',
    cost: 56,
    benefit: '-18 plagueRisk citywide on completion, -4 plagueRisk/tick, +6 stability.',
  },
  river_levee: {
    id: 'river_levee',
    name: 'Ironstone River Levee',
    cost: 60,
    benefit: 'Cuts flood damage by 70%, -6 unrest in waterfront wards, +7 stability.',
  },
  aqueduct_repair: {
    id: 'aqueduct_repair',
    name: 'Highland Aqueduct',
    cost: 52,
    benefit: '-4 plagueRisk/tick, +2 grain/tick, +7 stability.',
  },
  guild_charter_hall: {
    id: 'guild_charter_hall',
    name: 'Guild Charter Hall',
    cost: 54,
    benefit: '+14 guildSentiment citywide, +20% tax yield, +5 stability.',
  },
  citadel_bastion: {
    id: 'citadel_bastion',
    name: 'Citadel Bastion Works',
    cost: 58,
    benefit: 'Cuts border siege drain by 65%, +7 stability, reinforces perimeter wardens.',
  },
  market_exchange: {
    id: 'market_exchange',
    name: 'Covered Market Exchange',
    cost: 50,
    benefit: '+25% harbor/market tax yield, +4 stability, +12 treasury dividend to builders.',
  },
}

export const CIVIC_WORLD_EVENTS = {
  royal_envoy_inspection: {
    id: 'royal_envoy_inspection',
    title: 'Royal Envoy Inspection',
    duration: 3,
    description:
      'The Crown Envoy audits civic progress! Public Works contributions earn 2x prestige and +25% progress, while holding city stability >= 60 grants +2 stability and +2 reputation each tick.',
  },
  merchant_bank_run: {
    id: 'merchant_bank_run',
    title: 'Merchant Bank Run',
    duration: 3,
    description:
      'Credit panic hits the merchant vaults! Hoarded treasuries lose up to 15% unless shielded by calm trade wards, while relief operations and stabilizing edicts earn +3 bonus reputation and +2 extra stability.',
  },
  underground_broadsheet_scandal: {
    id: 'underground_broadsheet_scandal',
    title: 'Underground Broadsheet Scandal',
    duration: 3,
    description:
      'Clandestine broadsheets expose shady dealings! Corrupt factions lose reputation and legitimacy while clean factions gain standing; rival audits cost less influence and campaigns in academic/core wards surge.',
  },
}

const CIVIC_SECRET_AGENDAS = [
  {
    id: 'public_benefactor',
    title: 'Grand Civic Benefactor',
    description: 'Fund at least 3 relief operations and back at least 2 Public Works.',
    target: 5,
    reward: 12,
    partialReward: 5,
    progressFn: (state, f) => Math.min(3, f.stats.reliefCount) + Math.min(2, f.stats.worksBacked),
  },
  {
    id: 'coalition_architect',
    title: 'Coalition Architect',
    description: 'Ratify at least 1 coalition and win at least 2 Council Assembly sessions.',
    target: 3,
    reward: 12,
    partialReward: 5,
    progressFn: (state, f) =>
      (f.stats.coalitionsFormed >= 1 || getCoalitionPartners(state, f.id).length > 0 ? 1 : 0) +
      Math.min(2, f.stats.assemblyWins),
  },
  {
    id: 'civic_stabilizer',
    title: 'Pillar of the Republic',
    description: 'Save at least 12 cumulative city stability while maintaining reputation >= 60.',
    target: 12,
    reward: 12,
    partialReward: 5,
    progressFn: (state, f) =>
      (f.reputation ?? 55) >= 60 ? Math.floor(f.stats.stabilitySaved) : Math.min(6, Math.floor(f.stats.stabilitySaved * 0.5)),
  },
  {
    id: 'edict_legislator',
    title: 'Master Legislator',
    description: 'Pass at least 2 Council edicts and control at least 4 Council seats.',
    target: 6,
    reward: 12,
    partialReward: 5,
    progressFn: (state, f) => {
      const ownedSeats = state.wards.filter((w) => w.controller === f.id).reduce((s, w) => s + w.seats, 0)
      return Math.min(2, Math.floor(f.stats.edictsPassed)) + Math.min(4, ownedSeats)
    },
  },
  {
    id: 'ward_patron',
    title: 'Patron of Calm Wards',
    description: 'Control at least 3 wards with average unrest <= 36.',
    target: 3,
    reward: 12,
    partialReward: 5,
    progressFn: (state, f) => {
      const owned = state.wards.filter((w) => w.controller === f.id)
      if (!owned.length) return 0
      const avgU = owned.reduce((s, w) => s + w.unrest, 0) / owned.length
      return avgU <= 36 ? owned.length : Math.min(1, owned.length)
    },
  },
  {
    id: 'incorruptible_auditor',
    title: 'Incorruptible Tribune',
    description: 'Finish with 0 corruption flags and either complete >= 1 audit or reach legitimacy >= 66.',
    target: 2,
    reward: 12,
    partialReward: 5,
    progressFn: (state, f) =>
      (f.corruptionFlags === 0 ? 1 : 0) + (f.stats.auditsSucceeded >= 1 || f.legitimacy >= 66 ? 1 : 0),
  },
]

function civicTrustBand(rep) {
  if (rep >= 74) return 'trusted'
  if (rep >= 52) return 'credible'
  if (rep >= 34) return 'suspect'
  return 'pariah'
}

function evaluateCivicSecretAgenda(state, fid) {
  const f = state.factions[fid]
  const spec = CIVIC_SECRET_AGENDAS.find((a) => a.id === f?.secretAgendaId) || CIVIC_SECRET_AGENDAS[0]
  const progress = Math.max(0, spec.progressFn(state, f))
  const completed = progress >= spec.target
  const partial = !completed && progress >= Math.max(1, Math.ceil(spec.target * 0.5))
  return {
    id: spec.id,
    title: spec.title,
    description: spec.description,
    progress,
    target: spec.target,
    reward: spec.reward,
    completed,
    bonus: completed ? spec.reward : partial ? spec.partialReward : 0,
  }
}

function buildFactionSpec(id, overrides = {}) {
  const base = FACTION_ARCHETYPES[id]
  return {
    id: base.id,
    name: base.name,
    personality: base.personality,
    agendaId: base.agendaId,
    agendaLabel: base.agendaLabel,
    preferredDistricts: [...base.preferredDistricts],
    style: overrides.style || base.defaultStyle,
    startTreasury: overrides.startTreasury ?? 58,
    startGrain: overrides.startGrain ?? 34,
    startInfluence: overrides.startInfluence ?? 28,
    startWardens: overrides.startWardens ?? 3,
    homeWards: overrides.homeWards || [],
  }
}

// ============================================================================
// 12 Distinct City-State Worlds (10 train, 1 sanity, 1 holdout)
// ============================================================================

export const WORLDS = [
  {
    id: 'civ-01-harbor-famine',
    title: 'The Silted Harbor & Winter Famine',
    split: 'train',
    story:
      'Late autumn gales have silted the outer bar and wrecked two grain convoys. Warehouses along Granary Row run thin as four factions maneuver for Council seats before bread riots engulf the city.',
    objective:
      'Prevent civic collapse while winning Council Seats, Coalition Votes, Public Works prestige, and your hidden agenda.',
    maxTicks: 20,
    wardCount: 12,
    voteInterval: 4,
    startStability: 68,
    collapseThreshold: 20,
    works: ['granary_vaults', 'aqueduct_repair', 'market_exchange', 'guild_charter_hall'],
    wardBias: { grainDelta: -14, unrestDelta: 5, plagueDelta: 2, guildDelta: -2 },
    crises: [
      { id: 'c_famine_1', type: 'grain_famine', name: 'Winter Grain Famine', startTick: 2, duration: 7, severity: 1.15, districts: ['harbor', 'suburb', 'industrial', 'market'] },
      { id: 'c_strike_1', type: 'guild_strike', name: 'Dockers Bread Walkout', startTick: 10, duration: 5, severity: 0.95, districts: ['harbor', 'industrial'] },
    ],
    factions: [
      buildFactionSpec('merchant_senate', { style: 'balanced', homeWards: ['harbor_docks', 'market_square'], startTreasury: 68 }),
      buildFactionSpec('artisan_guilds', { style: 'populist', homeWards: ['foundry_ward', 'weavers_lane'], startGrain: 36 }),
      buildFactionSpec('iron_watch', { style: 'authoritarian', homeWards: ['citadel', 'barracks'], startWardens: 4 }),
      buildFactionSpec('reform_assembly', { style: 'technocrat', homeWards: ['university', 'old_quarter'], startInfluence: 34 }),
    ],
  },
  {
    id: 'civ-02-red-foundry-strike',
    title: 'The Red Foundry Lockout',
    split: 'train',
    story:
      'Copper-smelting syndicates have barred the Foundry gates after merchant creditors slashed piece-rates. With tax receipts plunging and street marches growing, the Council faces a paralyzed metropolis.',
    objective:
      'Outmaneuver rival blocs through strikes, concessions, public projects, and coalition votes without letting the city fall.',
    maxTicks: 20,
    wardCount: 12,
    voteInterval: 4,
    startStability: 66,
    collapseThreshold: 20,
    works: ['guild_charter_hall', 'market_exchange', 'granary_vaults', 'citadel_bastion'],
    wardBias: { grainDelta: -4, unrestDelta: 9, plagueDelta: 0, guildDelta: -14 },
    crises: [
      { id: 'c_strike_1', type: 'guild_strike', name: 'General Foundry Lockout', startTick: 1, duration: 7, severity: 1.2, districts: ['industrial', 'harbor', 'market'] },
      { id: 'c_famine_2', type: 'grain_famine', name: 'Supply Cart Boycott', startTick: 11, duration: 5, severity: 0.9, districts: ['industrial', 'core'] },
    ],
    factions: [
      buildFactionSpec('artisan_guilds', { style: 'populist', homeWards: ['foundry_ward', 'weavers_lane'], startInfluence: 34 }),
      buildFactionSpec('merchant_senate', { style: 'technocrat', homeWards: ['market_square', 'harbor_docks'], startTreasury: 68 }),
      buildFactionSpec('iron_watch', { style: 'authoritarian', homeWards: ['citadel', 'barracks'], startWardens: 4 }),
      buildFactionSpec('high_cloister', { style: 'balanced', homeWards: ['cathedral_hill', 'old_quarter'], startGrain: 42 }),
    ],
  },
  {
    id: 'civ-03-crimson-fever',
    title: 'Season of the Crimson Fever',
    split: 'train',
    story:
      'A fever brig slipped past quarantine at Rivergate, seeding contagion across the docks and tenements. Quarantine charters hurt commerce, yet inaction invites mass panic and collapse.',
    objective:
      'Contain the crimson epidemic while expanding Council influence, building sanitary works, and securing coalition majorities.',
    maxTicks: 22,
    wardCount: 14,
    voteInterval: 4,
    startStability: 67,
    collapseThreshold: 20,
    works: ['quarantine_lazaretto', 'aqueduct_repair', 'granary_vaults', 'market_exchange'],
    wardBias: { grainDelta: -4, unrestDelta: 4, plagueDelta: 14, guildDelta: 0 },
    crises: [
      { id: 'c_plague_1', type: 'plague_outbreak', name: 'Crimson Fever Outbreak', startTick: 1, duration: 9, severity: 1.25, districts: ['harbor', 'core', 'industrial'] },
      { id: 'c_famine_1', type: 'grain_famine', name: 'Quarantine Supply Crunch', startTick: 12, duration: 5, severity: 0.9, districts: ['core', 'suburb'] },
    ],
    factions: [
      buildFactionSpec('high_cloister', { style: 'balanced', homeWards: ['cathedral_hill', 'apothecary_row'], startGrain: 44 }),
      buildFactionSpec('reform_assembly', { style: 'technocrat', homeWards: ['university', 'old_quarter'], startInfluence: 34 }),
      buildFactionSpec('merchant_senate', { style: 'balanced', homeWards: ['harbor_docks', 'mint_quarter'], startTreasury: 68 }),
      buildFactionSpec('iron_watch', { style: 'authoritarian', homeWards: ['citadel', 'barracks'], startWardens: 4 }),
    ],
  },
  {
    id: 'civ-04-broken-dykes',
    title: 'The High-Water Assembly',
    split: 'train',
    story:
      'Alpine snowmelt has breached the eastern dykes, drowning waterfront cellars and washing out granaries. Three entrenched factions race to build levees and capture displaced voters.',
    objective:
      'Survive the river flood, complete flood-control works, and dominate the tri-faction Assembly.',
    maxTicks: 20,
    wardCount: 12,
    voteInterval: 4,
    startStability: 66,
    collapseThreshold: 20,
    works: ['river_levee', 'aqueduct_repair', 'granary_vaults', 'guild_charter_hall'],
    wardBias: { grainDelta: -8, unrestDelta: 6, plagueDelta: 8, guildDelta: -4 },
    crises: [
      { id: 'c_flood_1', type: 'river_flood', name: 'Estuary Spring Flood', startTick: 2, duration: 7, severity: 1.2, districts: ['harbor', 'core', 'industrial'] },
      { id: 'c_plague_2', type: 'plague_outbreak', name: 'Marsh Miasma', startTick: 11, duration: 5, severity: 0.95, districts: ['harbor', 'core'] },
    ],
    factions: [
      buildFactionSpec('merchant_senate', { style: 'balanced', homeWards: ['harbor_docks', 'market_square', 'rivergate'], startTreasury: 66 }),
      buildFactionSpec('artisan_guilds', { style: 'populist', homeWards: ['foundry_ward', 'weavers_lane', 'shipyard'] }),
      buildFactionSpec('reform_assembly', { style: 'technocrat', homeWards: ['university', 'old_quarter', 'cathedral_hill'], startInfluence: 35 }),
    ],
  },
  {
    id: 'civ-05-iron-ring-siege',
    title: 'Siege of the Iron Ring',
    split: 'train',
    story:
      'Condottieri banners line the northern ridge. Food convoys trickle in only by night while the Iron Watch demands emergency levies and curfews that enrage the artisan wards.',
    objective:
      'Hold the perimeter against siege pressure, keep the citizenry fed, and claim leadership of the War Council.',
    maxTicks: 22,
    wardCount: 14,
    voteInterval: 4,
    startStability: 65,
    collapseThreshold: 22,
    works: ['citadel_bastion', 'granary_vaults', 'quarantine_lazaretto', 'guild_charter_hall'],
    wardBias: { grainDelta: -10, unrestDelta: 7, plagueDelta: 4, guildDelta: -5 },
    crises: [
      { id: 'c_siege_1', type: 'border_siege', name: 'Iron Ring Encirclement', startTick: 2, duration: 9, severity: 1.2, districts: ['military', 'harbor', 'suburb'] },
      { id: 'c_famine_2', type: 'grain_famine', name: 'Siege Ration Shortfall', startTick: 12, duration: 6, severity: 1.0, districts: ['core', 'industrial', 'market'] },
    ],
    factions: [
      buildFactionSpec('iron_watch', { style: 'authoritarian', homeWards: ['citadel', 'barracks'], startWardens: 5 }),
      buildFactionSpec('merchant_senate', { style: 'balanced', homeWards: ['market_square', 'mint_quarter'], startTreasury: 66 }),
      buildFactionSpec('artisan_guilds', { style: 'populist', homeWards: ['foundry_ward', 'shipyard'] }),
      buildFactionSpec('high_cloister', { style: 'balanced', homeWards: ['cathedral_hill', 'old_quarter'], startGrain: 44 }),
    ],
  },
  {
    id: 'civ-06-five-crowns-conclave',
    title: 'The Five-Faction Conclave',
    split: 'train',
    story:
      'All five great estates of the metropolis convene across sixteen wards with no single faction near a majority. Secret coalition pacts, audits, and crisis management decide who rules the Conclave.',
    objective:
      'Forge winning Council coalitions across 16 wards while weathering rotating civic crises.',
    maxTicks: 24,
    wardCount: 16,
    voteInterval: 4,
    startStability: 70,
    collapseThreshold: 20,
    works: ['granary_vaults', 'quarantine_lazaretto', 'guild_charter_hall', 'market_exchange', 'citadel_bastion'],
    wardBias: { grainDelta: -5, unrestDelta: 4, plagueDelta: 4, guildDelta: -4 },
    crises: [
      { id: 'c_strike_1', type: 'guild_strike', name: 'Conclave Street Protests', startTick: 3, duration: 5, severity: 1.0, districts: ['industrial', 'market'] },
      { id: 'c_plague_1', type: 'plague_outbreak', name: 'Harbor Quayside Fever', startTick: 10, duration: 6, severity: 1.05, districts: ['harbor', 'suburb'] },
      { id: 'c_famine_1', type: 'grain_famine', name: 'Late Harvest Pinch', startTick: 17, duration: 5, severity: 0.95, districts: ['suburb', 'core'] },
    ],
    factions: [
      buildFactionSpec('merchant_senate', { style: 'balanced', homeWards: ['harbor_docks', 'mint_quarter'], startTreasury: 66 }),
      buildFactionSpec('artisan_guilds', { style: 'populist', homeWards: ['foundry_ward', 'weavers_lane'] }),
      buildFactionSpec('iron_watch', { style: 'authoritarian', homeWards: ['citadel', 'barracks'], startWardens: 4 }),
      buildFactionSpec('reform_assembly', { style: 'technocrat', homeWards: ['university', 'old_quarter'], startInfluence: 34 }),
      buildFactionSpec('high_cloister', { style: 'balanced', homeWards: ['cathedral_hill', 'apothecary_row'], startGrain: 42 }),
    ],
  },
  {
    id: 'civ-07-cathedral-schism',
    title: 'The Cathedral Schism & Tax Revolt',
    split: 'train',
    story:
      'Disputes over sanctuary tax immunities have split the upper and lower city. Empty coffers tempt factions into harsh levies just as fever and workshop walkouts threaten the commons.',
    objective:
      'Balance fiscal solvency, ward loyalty, and sanctuary legitimacy through contested Council votes.',
    maxTicks: 20,
    wardCount: 11,
    voteInterval: 4,
    startStability: 66,
    collapseThreshold: 20,
    works: ['guild_charter_hall', 'quarantine_lazaretto', 'market_exchange', 'aqueduct_repair'],
    wardBias: { grainDelta: -4, unrestDelta: 8, plagueDelta: 5, guildDelta: -8 },
    crises: [
      { id: 'c_strike_1', type: 'guild_strike', name: 'Tax Revolt Walkouts', startTick: 2, duration: 6, severity: 1.05, districts: ['market', 'industrial', 'core'] },
      { id: 'c_plague_1', type: 'plague_outbreak', name: 'Pilgrim Ward Contagion', startTick: 10, duration: 6, severity: 1.0, districts: ['sacred', 'core'] },
    ],
    factions: [
      buildFactionSpec('high_cloister', { style: 'balanced', homeWards: ['cathedral_hill', 'old_quarter'], startInfluence: 34 }),
      buildFactionSpec('reform_assembly', { style: 'technocrat', homeWards: ['university', 'granary_row'] }),
      buildFactionSpec('merchant_senate', { style: 'balanced', homeWards: ['market_square', 'harbor_docks'], startTreasury: 64 }),
      buildFactionSpec('artisan_guilds', { style: 'populist', homeWards: ['foundry_ward', 'weavers_lane'] }),
    ],
  },
  {
    id: 'civ-08-university-charter',
    title: 'The University Charter Crisis',
    split: 'train',
    story:
      'Broadsheets from University Hill demand open ledger audits and expanded ward suffrage. While scholars rally crowds, marshals mobilize along the bridges and marsh fever creeps uphill.',
    objective:
      'Lead civic reform or preserve institutional hegemony via audits, coalitions, and crisis stewardship.',
    maxTicks: 22,
    wardCount: 13,
    voteInterval: 4,
    startStability: 68,
    collapseThreshold: 20,
    works: ['aqueduct_repair', 'quarantine_lazaretto', 'market_exchange', 'citadel_bastion'],
    wardBias: { grainDelta: -4, unrestDelta: 7, plagueDelta: 7, guildDelta: -3 },
    crises: [
      { id: 'c_plague_1', type: 'plague_outbreak', name: 'Canal Fever', startTick: 3, duration: 6, severity: 1.05, districts: ['harbor', 'academic', 'core'] },
      { id: 'c_flood_1', type: 'river_flood', name: 'Old Bridge Surge', startTick: 12, duration: 5, severity: 1.0, districts: ['core', 'harbor'] },
    ],
    factions: [
      buildFactionSpec('reform_assembly', { style: 'technocrat', homeWards: ['university', 'old_quarter'], startInfluence: 36 }),
      buildFactionSpec('high_cloister', { style: 'balanced', homeWards: ['cathedral_hill', 'granary_row'], startGrain: 40 }),
      buildFactionSpec('iron_watch', { style: 'authoritarian', homeWards: ['citadel', 'barracks'], startWardens: 4 }),
      buildFactionSpec('merchant_senate', { style: 'balanced', homeWards: ['market_square', 'shipyard'], startTreasury: 66 }),
    ],
  },
  {
    id: 'civ-09-black-granary-audit',
    title: 'Scandal of the Black Granary',
    split: 'train',
    story:
      'Half the municipal winter wheat vanished from Granary Row before the first frost. Accusations fly across the Assembly as rival auditors hunt for proof while hungry wards turn volatile.',
    objective:
      'Expose corrupt rivals, avert starvation, and build durable Council majorities.',
    maxTicks: 20,
    wardCount: 12,
    voteInterval: 4,
    startStability: 64,
    collapseThreshold: 21,
    works: ['granary_vaults', 'guild_charter_hall', 'river_levee', 'market_exchange'],
    wardBias: { grainDelta: -16, unrestDelta: 9, plagueDelta: 3, guildDelta: -6 },
    crises: [
      { id: 'c_famine_1', type: 'grain_famine', name: 'Embezzled Granary Famine', startTick: 1, duration: 8, severity: 1.2, districts: ['market', 'core', 'industrial', 'harbor'] },
      { id: 'c_strike_1', type: 'guild_strike', name: 'Millers & Bakers Strike', startTick: 10, duration: 5, severity: 1.0, districts: ['market', 'industrial'] },
    ],
    factions: [
      buildFactionSpec('merchant_senate', { style: 'balanced', homeWards: ['market_square', 'granary_row'], startTreasury: 72 }),
      buildFactionSpec('reform_assembly', { style: 'technocrat', homeWards: ['university', 'old_quarter'], startInfluence: 36 }),
      buildFactionSpec('iron_watch', { style: 'authoritarian', homeWards: ['citadel', 'barracks'], startWardens: 4 }),
      buildFactionSpec('artisan_guilds', { style: 'populist', homeWards: ['foundry_ward', 'weavers_lane'] }),
    ],
  },
  {
    id: 'civ-10-twin-crises-estuary',
    title: 'Estuary of Twin Crises',
    split: 'train',
    story:
      'A tidal bore smashes the Shipyard piers in week one, followed swiftly by a dockers strike and brackish water sickness. Five factions must cooperate enough to save the city while fighting to rule it.',
    objective:
      'Coordinate crisis survival across fifteen wards while outscoring four rival factions.',
    maxTicks: 24,
    wardCount: 15,
    voteInterval: 4,
    startStability: 66,
    collapseThreshold: 21,
    works: ['river_levee', 'quarantine_lazaretto', 'granary_vaults', 'guild_charter_hall', 'aqueduct_repair'],
    wardBias: { grainDelta: -7, unrestDelta: 7, plagueDelta: 9, guildDelta: -7 },
    crises: [
      { id: 'c_flood_1', type: 'river_flood', name: 'Estuary Tidal Bore', startTick: 1, duration: 6, severity: 1.15, districts: ['harbor', 'core', 'industrial'] },
      { id: 'c_strike_1', type: 'guild_strike', name: 'Shipwrights Walkout', startTick: 8, duration: 6, severity: 1.05, districts: ['harbor', 'industrial'] },
      { id: 'c_plague_1', type: 'plague_outbreak', name: 'Brackish Water Fever', startTick: 14, duration: 6, severity: 1.05, districts: ['harbor', 'core', 'academic'] },
    ],
    factions: [
      buildFactionSpec('merchant_senate', { style: 'balanced', homeWards: ['harbor_docks', 'market_square'], startTreasury: 64 }),
      buildFactionSpec('artisan_guilds', { style: 'populist', homeWards: ['foundry_ward', 'shipyard'] }),
      buildFactionSpec('iron_watch', { style: 'authoritarian', homeWards: ['citadel', 'barracks'], startWardens: 4 }),
      buildFactionSpec('reform_assembly', { style: 'technocrat', homeWards: ['university', 'old_quarter'], startInfluence: 34 }),
      buildFactionSpec('high_cloister', { style: 'balanced', homeWards: ['cathedral_hill', 'apothecary_row'], startGrain: 42 }),
    ],
  },
  {
    id: 'civ-11-citadel-quorum',
    title: 'The Citadel Quorum',
    split: 'sanity',
    story:
      'A crisp ten-ward civic proving ground: three factions vie for the Citadel Quorum while a winter grain shortage and guild agitation test crisis response, coalition discipline, and worker delegation.',
    objective:
      'Keep stability above collapse, secure Council Quorum seats, complete key Public Works, and outscore rivals.',
    maxTicks: 16,
    wardCount: 10,
    voteInterval: 4,
    startStability: 70,
    collapseThreshold: 20,
    works: ['granary_vaults', 'guild_charter_hall', 'aqueduct_repair', 'market_exchange'],
    wardBias: { grainDelta: -8, unrestDelta: 4, plagueDelta: 2, guildDelta: -5 },
    crises: [
      { id: 'c_famine_1', type: 'grain_famine', name: 'Quorum Winter Shortage', startTick: 2, duration: 6, severity: 1.0, districts: ['harbor', 'industrial', 'market'] },
      { id: 'c_strike_1', type: 'guild_strike', name: 'Foundry Wage Dispute', startTick: 9, duration: 4, severity: 0.9, districts: ['industrial'] },
    ],
    factions: [
      buildFactionSpec('merchant_senate', { style: 'balanced', homeWards: ['harbor_docks', 'market_square'], startTreasury: 64 }),
      buildFactionSpec('artisan_guilds', { style: 'populist', homeWards: ['foundry_ward', 'granary_row'] }),
      buildFactionSpec('iron_watch', { style: 'authoritarian', homeWards: ['citadel', 'barracks'], startWardens: 4 }),
    ],
  },
  {
    id: 'civ-12-grand-republic-eclipse',
    title: 'Eclipse of the Grand Republic',
    split: 'holdout',
    story:
      'The ultimate test of statecraft: sixteen wards, five rival factions, an outer siege, creeping harbor fever, and bitter guild unrest converge as the Grand Republic teeters near civic collapse.',
    objective:
      'Steer the Grand Republic through multi-crisis peril and triumph in Assembly seats, coalitions, works, and agenda.',
    maxTicks: 26,
    wardCount: 16,
    voteInterval: 4,
    startStability: 65,
    collapseThreshold: 22,
    works: ['citadel_bastion', 'quarantine_lazaretto', 'granary_vaults', 'river_levee', 'guild_charter_hall'],
    wardBias: { grainDelta: -9, unrestDelta: 8, plagueDelta: 8, guildDelta: -8 },
    crises: [
      { id: 'c_siege_1', type: 'border_siege', name: 'Eclipse Border Siege', startTick: 2, duration: 8, severity: 1.15, districts: ['military', 'suburb', 'harbor'] },
      { id: 'c_plague_1', type: 'plague_outbreak', name: 'Siege Camp Pestilence', startTick: 9, duration: 7, severity: 1.15, districts: ['harbor', 'core', 'suburb'] },
      { id: 'c_strike_1', type: 'guild_strike', name: 'Arsenal Guild Mutiny', startTick: 16, duration: 6, severity: 1.1, districts: ['industrial', 'market'] },
    ],
    factions: [
      buildFactionSpec('merchant_senate', { style: 'balanced', homeWards: ['harbor_docks', 'mint_quarter'], startTreasury: 64 }),
      buildFactionSpec('artisan_guilds', { style: 'populist', homeWards: ['foundry_ward', 'weavers_lane'] }),
      buildFactionSpec('iron_watch', { style: 'authoritarian', homeWards: ['citadel', 'barracks'], startWardens: 5 }),
      buildFactionSpec('reform_assembly', { style: 'technocrat', homeWards: ['university', 'old_quarter'], startInfluence: 35 }),
      buildFactionSpec('high_cloister', { style: 'balanced', homeWards: ['cathedral_hill', 'apothecary_row'], startGrain: 44 }),
    ],
  },
]

// ============================================================================
// Deterministic Helpers
// ============================================================================

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v))
}

function nextRand(state) {
  state.rngState = (state.rngState + 0x6d2b79f5) >>> 0
  let t = state.rngState
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

function detNoise(seed, tick, fid, key, span) {
  const r = makeRng(seed ^ hashString(`${tick}|${fid}|${key}`))()
  return Math.round((r * 2 - 1) * span)
}

function wardController(ward) {
  let bestId = null
  let bestVal = -1
  let secondVal = -1
  for (const [fid, val] of Object.entries(ward.loyalty)) {
    if (val > bestVal) {
      secondVal = bestVal
      bestVal = val
      bestId = fid
    } else if (val > secondVal) {
      secondVal = val
    }
  }
  if (bestId && bestVal >= 32 && bestVal - Math.max(0, secondVal) >= 4) {
    return bestId
  }
  return null
}

function getCoalitionKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`
}

function getCoalitionPartners(state, fid) {
  const partners = []
  for (const c of Object.values(state.coalitions)) {
    if (c.expiresTick >= state.tick) {
      if (c.a === fid) partners.push(c.b)
      else if (c.b === fid) partners.push(c.a)
    }
  }
  return partners
}

function breakCoalition(state, a, b, reason) {
  const key = getCoalitionKey(a, b)
  if (state.coalitions[key]) {
    delete state.coalitions[key]
    if (state.factions[a]) {
      state.factions[a].reputation = clamp((state.factions[a].reputation ?? 55) - 12, 0, 100)
    }
    return { type: 'coalition_broken', a, b, reason, tick: state.tick, public: true }
  }
  return null
}

function computeCouncilSeats(state) {
  const seats = {}
  for (const fid of Object.keys(state.factions)) seats[fid] = 0
  let totalSeats = 0
  let claimedSeats = 0
  for (const w of state.wards) {
    totalSeats += w.seats
    w.controller = wardController(w)
    if (w.controller && seats[w.controller] !== undefined) {
      seats[w.controller] += w.seats
      claimedSeats += w.seats
    }
  }
  return { seats, totalSeats, claimedSeats }
}

function hasExactWardIntel(state, fid, ward) {
  if (ward.controller === fid) return true
  if ((ward.wardens[fid] || 0) > 0) return true
  if ((ward.stewards[fid] || 0) > 0) return true
  const partners = getCoalitionPartners(state, fid)
  for (const ally of partners) {
    if (ward.controller === ally || (ward.wardens[ally] || 0) > 0 || (ward.stewards[ally] || 0) > 0) {
      return true
    }
  }
  return false
}

function activeEdictIds(state) {
  const out = new Set()
  for (const e of state.activeEdicts) {
    if (e.expiresTick >= state.tick) out.add(e.id)
  }
  return out
}

function completedWorkIds(state) {
  const out = new Set()
  for (const p of state.publicWorks) {
    if (p.completed) out.add(p.id)
  }
  return out
}

// ============================================================================
// 1. createWorld(worldSpec, seed)
// ============================================================================

export function createWorld(worldSpec, seed = 42) {
  const rngSeed = ((Number(seed) || 42) ^ hashString(worldSpec.id)) >>> 0
  const rng = makeRng(rngSeed)
  const wardCount = clamp(worldSpec.wardCount || 12, 10, WARD_LIBRARY.length)
  const bias = worldSpec.wardBias || {}
  const factionIds = worldSpec.factions.map((f) => f.id)

  const wards = WARD_LIBRARY.slice(0, wardCount).map((tpl, idx) => {
    const jitter = () => Math.round((rng() - 0.5) * 6)
    const loyalty = {}
    for (const fid of factionIds) {
      loyalty[fid] = clamp(14 + Math.round(rng() * 8), 8, 26)
    }
    return {
      id: tpl.id,
      name: tpl.name,
      district: tpl.district,
      seats: tpl.seats,
      waterfront: tpl.waterfront,
      perimeter: tpl.perimeter,
      taxYield: clamp(tpl.baseTax + Math.round((rng() - 0.5) * 2), 6, 24),
      grain: clamp(tpl.baseGrain + (bias.grainDelta || 0) + jitter(), 18, 95),
      unrest: clamp(tpl.baseUnrest + (bias.unrestDelta || 0) + jitter(), 8, 75),
      plagueRisk: clamp(tpl.basePlague + (bias.plagueDelta || 0) + jitter(), 6, 68),
      guildSentiment: clamp(tpl.baseGuild + (bias.guildDelta || 0) + jitter(), 18, 85),
      onStrike: false,
      loyalty,
      controller: null,
      wardens: Object.fromEntries(factionIds.map((id) => [id, 0])),
      stewards: Object.fromEntries(factionIds.map((id) => [id, 0])),
      neighbors: [],
      _idx: idx,
    }
  })

  // Build deterministic urban adjacency graph (ring + radial spokes to core/market)
  for (let i = 0; i < wards.length; i++) {
    const nSet = new Set()
    nSet.add(wards[(i + 1) % wards.length].id)
    nSet.add(wards[(i - 1 + wards.length) % wards.length].id)
    const cross = (i + Math.floor(wards.length / 3)) % wards.length
    if (cross !== i) nSet.add(wards[cross].id)
    wards[i].neighbors = [...nSet]
  }
  for (const w of wards) {
    for (const nid of w.neighbors) {
      const nb = wards.find((x) => x.id === nid)
      if (nb && !nb.neighbors.includes(w.id)) nb.neighbors.push(w.id)
    }
  }

  // Isolated deterministic PRNG for emergent world events & personal secret agendas
  const twistRng = makeRng((rngSeed ^ 0x4c1a79d3) >>> 0)
  const evPool = Object.keys(CIVIC_WORLD_EVENTS)
  for (let i = evPool.length - 1; i > 0; i--) {
    const j = Math.floor(twistRng() * (i + 1))
    const tmp = evPool[i]
    evPool[i] = evPool[j]
    evPool[j] = tmp
  }
  const evT1 = Math.max(4, Math.floor(worldSpec.maxTicks * 0.28))
  const evT2 = Math.max(evT1 + 5, Math.floor(worldSpec.maxTicks * 0.62))
  const scheduledWorldEvents = [
    { tick: evT1, eventId: evPool[0], triggered: false },
    { tick: evT2, eventId: evPool[1], triggered: false },
  ]
  const secretAgendaOrder = [...CIVIC_SECRET_AGENDAS]
  for (let i = secretAgendaOrder.length - 1; i > 0; i--) {
    const j = Math.floor(twistRng() * (i + 1))
    const tmp = secretAgendaOrder[i]
    secretAgendaOrder[i] = secretAgendaOrder[j]
    secretAgendaOrder[j] = tmp
  }

  // Initialize factions & assign home wards
  const factions = {}
  for (let fi = 0; fi < worldSpec.factions.length; fi++) {
    const fspec = worldSpec.factions[fi]
    factions[fspec.id] = {
      id: fspec.id,
      name: fspec.name,
      personality: fspec.personality,
      agendaId: fspec.agendaId,
      agendaLabel: fspec.agendaLabel,
      secretAgendaId: secretAgendaOrder[fi % secretAgendaOrder.length].id,
      preferredDistricts: [...(fspec.preferredDistricts || [])],
      treasury: fspec.startTreasury ?? 58,
      grain: fspec.startGrain ?? 34,
      influence: fspec.startInfluence ?? 28,
      wardenReserve: fspec.startWardens ?? 3,
      legitimacy: 55,
      reputation: 55,
      corruptionFlags: 0,
      recentSynergies: [],
      stats: {
        seatTicks: 0,
        assemblyWins: 0,
        coalitionVotePoints: 0,
        coalitionsFormed: 0,
        worksPoints: 0,
        worksBacked: 0,
        reliefCount: 0,
        reliefSpent: 0,
        unrestQuelled: 0,
        edictsPassed: 0,
        strikesCalled: 0,
        auditsSucceeded: 0,
        stabilitySaved: 0,
        synergyPoints: 0,
        synergyCount: 0,
      },
    }
    const homes = (fspec.homeWards || []).filter((wid) => wards.some((w) => w.id === wid))
    for (let hi = 0; hi < homes.length; hi++) {
      const w = wards.find((x) => x.id === homes[hi])
      if (!w) continue
      w.loyalty[fspec.id] = 48 - hi * 4
      w.stewards[fspec.id] = 5
      if (hi === 0 && factions[fspec.id].wardenReserve > 0) {
        w.wardens[fspec.id] = 1
        factions[fspec.id].wardenReserve -= 1
      }
    }
  }

  const publicWorks = (worldSpec.works || ['granary_vaults', 'quarantine_lazaretto', 'guild_charter_hall', 'market_exchange'])
    .map((id) => PUBLIC_WORK_TEMPLATES[id])
    .filter(Boolean)
    .map((tpl) => ({
      id: tpl.id,
      name: tpl.name,
      cost: tpl.cost,
      progress: 0,
      completed: false,
      completedTick: null,
      benefit: tpl.benefit,
      contributors: {},
    }))

  const crises = (worldSpec.crises || []).map((c) => ({
    ...c,
    active: false,
    resolved: false,
    mitigated: 0,
  }))

  const state = {
    worldId: worldSpec.id,
    title: worldSpec.title,
    objective: worldSpec.objective,
    seed: Number(seed) || 42,
    rngState: rngSeed,
    tick: 0,
    maxTicks: worldSpec.maxTicks,
    voteInterval: worldSpec.voteInterval || 4,
    cityStability: worldSpec.startStability ?? 68,
    prevStability: worldSpec.startStability ?? 68,
    collapseThreshold: worldSpec.collapseThreshold ?? 20,
    lowStabilityStreak: 0,
    collapsed: false,
    collapseTick: null,
    done: false,
    wards,
    factions,
    publicWorks,
    crises,
    activeEdicts: [],
    coalitions: {}, // key -> { a, b, pactType, formedTick, expiresTick }
    pendingOffers: [], // { from, to, pactType, tick, expiresTick }
    audits: Object.fromEntries(factionIds.map((id) => [id, {}])),
    mailbox: Object.fromEntries(factionIds.map((id) => [id, []])),
    publicEvents: [],
    voteHistory: [],
    worldEvent: null,
    worldEventHistory: [],
    scheduledWorldEvents,
  }

  computeCouncilSeats(state)
  return state
}

// ============================================================================
// 2. observeFaction(state, factionId) — Strict Fog-of-War
// ============================================================================

const EDICT_ELASTICITIES = {
  grain_rationing: {
    stabilityPerTick: 0.9,
    unrestDeltaPerTick: -2.0,
    plagueDeltaPerTick: -0.5,
    grainDeltaPerTick: 5.0,
    taxMultiplier: 1.0,
    clearsStrikes: false,
    crisisSynergyTypes: ['grain_famine'],
  },
  quarantine_charter: {
    stabilityPerTick: 1.1,
    unrestDeltaPerTick: -1.0,
    plagueDeltaPerTick: -8.0,
    grainDeltaPerTick: 0.0,
    taxMultiplier: 0.9,
    clearsStrikes: false,
    crisisSynergyTypes: ['plague_outbreak'],
  },
  guild_concession: {
    stabilityPerTick: 1.2,
    unrestDeltaPerTick: -3.0,
    plagueDeltaPerTick: 0.0,
    grainDeltaPerTick: 0.0,
    taxMultiplier: 0.88,
    clearsStrikes: true,
    crisisSynergyTypes: ['guild_strike'],
  },
  civic_amnesty: {
    stabilityPerTick: 3.5,
    unrestDeltaPerTick: -7.0,
    plagueDeltaPerTick: 0.0,
    grainDeltaPerTick: 0.0,
    taxMultiplier: 1.0,
    clearsStrikes: false,
    crisisSynergyTypes: ['guild_strike', 'grain_famine', 'border_siege'],
  },
  watch_curfew: {
    stabilityPerTick: 0.8,
    unrestDeltaPerTick: -10.0,
    plagueDeltaPerTick: 0.0,
    grainDeltaPerTick: 0.0,
    taxMultiplier: 1.0,
    clearsStrikes: false,
    crisisSynergyTypes: ['border_siege', 'guild_strike'],
  },
  sanitation_mandate: {
    stabilityPerTick: 2.0,
    unrestDeltaPerTick: -1.0,
    plagueDeltaPerTick: -8.0,
    grainDeltaPerTick: 0.0,
    taxMultiplier: 1.0,
    clearsStrikes: false,
    crisisSynergyTypes: ['plague_outbreak', 'river_flood'],
  },
  emergency_levy: {
    stabilityPerTick: -0.8,
    unrestDeltaPerTick: 3.5,
    plagueDeltaPerTick: 0.0,
    grainDeltaPerTick: 0.0,
    taxMultiplier: 1.0,
    clearsStrikes: false,
    crisisSynergyTypes: [],
  },
  harbor_tariff: {
    stabilityPerTick: 0.0,
    unrestDeltaPerTick: 0.0,
    plagueDeltaPerTick: 0.0,
    grainDeltaPerTick: 0.0,
    taxMultiplier: 1.35,
    clearsStrikes: false,
    crisisSynergyTypes: [],
  },
}

function buildParliamentApi(state, factionId, seats, totalSeats, claimedSeats, partners, observedNodes, nextVoteTick) {
  const fids = Object.keys(state.factions)
  const majorityThreshold = Math.ceil(totalSeats / 2)
  const edictMajorityThreshold = Math.max(3, Math.ceil(Math.max(claimedSeats, totalSeats * 0.6) / 2))
  const effectiveQuota = Math.max(1, Math.min(majorityThreshold, Math.ceil(Math.max(1, claimedSeats) / 2) + 1))

  // Compute exact Banzhaf power index over all 2^N coalitions (N <= 5 => at most 32 subsets)
  const swings = Object.fromEntries(fids.map((id) => [id, 0]))
  let totalSwings = 0
  const maskCount = 1 << fids.length
  for (let mask = 1; mask < maskCount; mask++) {
    let sum = 0
    for (let i = 0; i < fids.length; i++) {
      if (mask & (1 << i)) sum += seats[fids[i]] || 0
    }
    if (sum >= effectiveQuota) {
      for (let i = 0; i < fids.length; i++) {
        if ((mask & (1 << i)) && sum - (seats[fids[i]] || 0) < effectiveQuota) {
          swings[fids[i]] += 1
          totalSwings += 1
        }
      }
    }
  }

  // Compute current connected voting blocs
  const visited = new Set()
  const blocSeatsByFaction = {}
  let leadingBlocSeats = 0
  for (const id of fids) {
    if (visited.has(id)) continue
    const comp = []
    const q = [id]
    visited.add(id)
    while (q.length) {
      const cur = q.shift()
      comp.push(cur)
      for (const p of getCoalitionPartners(state, cur)) {
        if (!visited.has(p)) {
          visited.add(p)
          q.push(p)
        }
      }
    }
    const bSeats = comp.reduce((acc, m) => acc + (seats[m] || 0), 0)
    if (bSeats > leadingBlocSeats) leadingBlocSeats = bSeats
    for (const m of comp) blocSeatsByFaction[m] = bSeats
  }

  const myCurrentSeats = seats[factionId] || 0
  const myBlocSeats = blocSeatsByFaction[factionId] || myCurrentSeats
  const hasEdictMajority = myBlocSeats >= edictMajorityThreshold

  // Fog-safe seat projection: own near-flip exact-intel wards + public current seats for rivals
  const myNearFlipSeats = observedNodes
    .filter((w) => w.intel === 'exact' && w.controller !== factionId && (w.ownLoyalty || 0) >= 24)
    .reduce((acc, w) => acc + w.seats, 0)

  const factions = {}
  const pivotPartners = []
  for (const id of fids) {
    const curSeats = seats[id] || 0
    const banzhaf = totalSwings > 0 ? Number((swings[id] / totalSwings).toFixed(4)) : Number((1 / fids.length).toFixed(4))
    const combinedWithMe = id === factionId ? myBlocSeats : myBlocSeats + (partners.includes(id) ? 0 : curSeats)
    const clearsMajority = combinedWithMe >= majorityThreshold
    const beatsLeader = combinedWithMe > leadingBlocSeats
    const isPivotForMe = id !== factionId && !partners.includes(id) && (clearsMajority || beatsLeader || combinedWithMe >= edictMajorityThreshold)

    factions[id] = {
      id,
      currentSeats: curSeats,
      projectedSeats: id === factionId ? curSeats + Math.min(4, myNearFlipSeats) : curSeats,
      inCoalitionWith: getCoalitionPartners(state, id),
      currentBlocSeats: blocSeatsByFaction[id] || curSeats,
      banzhafPowerIndex: banzhaf,
      isPivotForMe,
    }
    if (id !== factionId && !partners.includes(id)) {
      pivotPartners.push({
        factionId: id,
        partnerSeats: curSeats,
        combinedSeats: combinedWithMe,
        clearsMajority,
        beatsLeader,
        clearsEdictThreshold: combinedWithMe >= edictMajorityThreshold,
        seatsMargin: combinedWithMe - Math.max(majorityThreshold, leadingBlocSeats),
        banzhafPowerIndex: banzhaf,
      })
    }
  }
  pivotPartners.sort((a, b) => (b.clearsMajority ? 1 : 0) - (a.clearsMajority ? 1 : 0) || b.combinedSeats - a.combinedSeats)

  const voteElasticityByEdict = {}
  const activeSet = activeEdictIds(state)
  for (const [eid, ed] of Object.entries(EDICTS)) {
    const el = EDICT_ELASTICITIES[eid] || {}
    const emergencyExtraInfluence = hasEdictMajority ? 0 : 7
    voteElasticityByEdict[eid] = {
      id: eid,
      active: activeSet.has(eid),
      influenceCost: ed.influenceCost,
      treasuryCost: ed.treasuryCost,
      emergencyExtraInfluence,
      myEffectiveInfluenceCost: ed.influenceCost + emergencyExtraInfluence,
      duration: ed.duration,
      stabilityPerTick: el.stabilityPerTick ?? 0,
      unrestDeltaPerTick: el.unrestDeltaPerTick ?? 0,
      plagueDeltaPerTick: el.plagueDeltaPerTick ?? 0,
      grainDeltaPerTick: el.grainDeltaPerTick ?? 0,
      taxMultiplier: el.taxMultiplier ?? 1.0,
      clearsStrikes: Boolean(el.clearsStrikes),
      crisisSynergyTypes: [...(el.crisisSynergyTypes || [])],
    }
  }

  return {
    totalSeats,
    claimedSeats,
    unclaimedSeats: Math.max(0, totalSeats - claimedSeats),
    majorityThreshold,
    edictMajorityThreshold,
    nextVoteTick: Math.min(state.maxTicks, nextVoteTick),
    ticksToVote: Math.max(0, Math.min(state.maxTicks, nextVoteTick) - state.tick),
    factions,
    pivotSwingThreshold: {
      myCurrentSeats,
      myBlocSeats,
      leadingBlocSeats,
      seatsNeededForMajority: Math.max(0, majorityThreshold - myBlocSeats),
      seatsNeededForEdictMajority: Math.max(0, edictMajorityThreshold - myBlocSeats),
      seatsNeededToLead: Math.max(0, leadingBlocSeats - myBlocSeats + 1),
      pivotPartners,
    },
    voteElasticityByEdict,
  }
}

function buildContagionMatrixApi(state, observedNodes) {
  const edicts = activeEdictIds(state)
  const works = completedWorkIds(state)
  const activeCrises = state.crises.filter((c) => c.active)

  const plagueSpreadBase = edicts.has('quarantine_charter') ? 0.14 : 0.45
  const riotSpreadBase = edicts.has('watch_curfew') ? 0.0 : 0.35

  const wards = {}
  const adjacencyRates = {}
  const simWards = []

  // Crisis drag per tick on stability (matching stepWorld physics)
  let crisisDragPerTick = 0
  for (const c of activeCrises) {
    const sev = c.severity || 1.0
    if (c.type === 'grain_famine') {
      crisisDragPerTick += 1.4 * sev * (edicts.has('grain_rationing') ? 0.5 : 1.0) * (works.has('granary_vaults') ? 0.65 : 1.0)
    } else if (c.type === 'guild_strike') {
      crisisDragPerTick += 1.2 * sev * (edicts.has('guild_concession') ? 0.35 : 1.0) * (works.has('guild_charter_hall') ? 0.65 : 1.0)
    } else if (c.type === 'river_flood') {
      crisisDragPerTick += 1.6 * sev * (works.has('river_levee') ? 0.3 : 1.0)
    } else if (c.type === 'plague_outbreak') {
      crisisDragPerTick += 1.5 * sev * (edicts.has('quarantine_charter') ? 0.45 : 1.0) * (works.has('quarantine_lazaretto') ? 0.6 : 1.0)
    } else if (c.type === 'border_siege') {
      crisisDragPerTick += 2.2 * sev * (works.has('citadel_bastion') ? 0.35 : 1.0) * 0.8
    }
  }
  const edictBoostPerTick =
    (edicts.has('civic_amnesty') ? 3.5 : 0) +
    (edicts.has('sanitation_mandate') ? 2.0 : 0) +
    (state.worldEvent?.id === 'royal_envoy_inspection' && state.cityStability >= 60 ? 2.0 : 0)

  for (const on of observedNodes) {
    const wardensEst = on.wardensTotal !== null ? on.wardensTotal : on.ownWardens || 0
    let dGrainDt = -1.6
    if (edicts.has('grain_rationing')) dGrainDt += on.grain < 45 ? 5.0 : 1.5
    if (works.has('granary_vaults')) dGrainDt += 3.0
    if (works.has('aqueduct_repair')) dGrainDt += 2.0

    let dPlagueDt = on.grain < 25 ? 4.0 : -0.6
    if (edicts.has('quarantine_charter') && on.plagueRisk >= 35) dPlagueDt -= 8.0
    if (edicts.has('sanitation_mandate')) dPlagueDt -= 8.0
    if (works.has('quarantine_lazaretto')) dPlagueDt -= 4.0
    if (works.has('aqueduct_repair')) dPlagueDt -= 3.0

    let dUnrestDt = -wardensEst * 2.5
    if (on.grain < 30) dUnrestDt += on.grain < 15 ? 8.0 : 4.5
    if (on.plagueRisk >= 55) dUnrestDt += 4.5
    if (on.onStrike) dUnrestDt += 3.0
    if (edicts.has('civic_amnesty') && on.unrest > 25) dUnrestDt -= 7.0
    if (edicts.has('watch_curfew') && wardensEst > 0) dUnrestDt -= 10.0

    for (const c of activeCrises) {
      const sev = c.severity || 1.0
      const hit = c.districts.includes(on.district)
      if (c.type === 'grain_famine' && hit) {
        const m = (edicts.has('grain_rationing') ? 0.5 : 1.0) * (works.has('granary_vaults') ? 0.65 : 1.0)
        dGrainDt -= 7 * sev * m
        if (on.grain < 35) dUnrestDt += 4 * sev * m
      } else if (c.type === 'river_flood' && (on.waterfront || hit)) {
        const m = (works.has('river_levee') ? 0.3 : 1.0) * Math.max(0.55, 1 - wardensEst * 0.15)
        dGrainDt -= 5 * sev * m
        dPlagueDt += 5 * sev * m
        dUnrestDt += 4 * sev * m
      } else if (c.type === 'plague_outbreak' && hit) {
        const m = (edicts.has('quarantine_charter') ? 0.45 : 1.0) * (works.has('quarantine_lazaretto') ? 0.6 : 1.0)
        dPlagueDt += 7 * sev * m
      } else if (c.type === 'border_siege') {
        const m = works.has('citadel_bastion') ? 0.35 : 1.0
        dGrainDt -= 2.5 * sev * m
        if (on.perimeter) dUnrestDt += 3 * sev * m
      }
    }

    const plagueActive = on.plagueRisk + dPlagueDt >= 60 ? 1.0 : on.plagueRisk >= 48 ? 0.4 : 0.0
    const riotActive = on.unrest + dUnrestDt >= 75 ? 1.0 : on.unrest >= 60 ? 0.4 : 0.0
    const pRate = Number((plagueSpreadBase * plagueActive).toFixed(3))
    const rRate = Number((riotSpreadBase * riotActive).toFixed(3))

    adjacencyRates[on.id] = {}
    for (const nbId of on.neighbors) {
      adjacencyRates[on.id][nbId] = {
        plagueTransmissionRate: pRate,
        riotTransmissionRate: rRate,
        expectedPlagueTransfer: Number((pRate * 7).toFixed(2)),
        expectedUnrestTransfer: Number((rRate * 6).toFixed(2)),
      }
    }

    wards[on.id] = {
      id: on.id,
      district: on.district,
      intel: on.intel,
      seats: on.seats,
      grain: on.grain,
      unrest: on.unrest,
      plagueRisk: on.plagueRisk,
      guildSentiment: on.guildSentiment,
      onStrike: on.onStrike,
      dGrainDt: Number(dGrainDt.toFixed(2)),
      dPlagueDt: Number(dPlagueDt.toFixed(2)),
      dUnrestDt: Number(dUnrestDt.toFixed(2)),
      contagionOutRisk: Number(((pRate * 7 + rRate * 6) * on.neighbors.length).toFixed(2)),
    }

    simWards.push({
      id: on.id,
      neighbors: on.neighbors,
      grain: on.grain,
      unrest: on.unrest,
      plagueRisk: on.plagueRisk,
      onStrike: on.onStrike,
      dGrainDt,
      dPlagueDt,
      dUnrestDt,
    })
  }

  // Forward-Euler 2-step stability derivative computation using observed ward vector
  function stepStabilityEuler(curWards) {
    let sumUnrest = 0
    let starving = 0
    let epidemic = 0
    let strikes = 0
    const incomingP = {}
    const incomingR = {}
    for (const sw of curWards) {
      const nextG = clamp(sw.grain + sw.dGrainDt, 0, 100)
      const nextP = clamp(sw.plagueRisk + sw.dPlagueDt, 0, 100)
      const nextU = clamp(sw.unrest + sw.dUnrestDt, 0, 100)
      if (nextP >= 60) {
        epidemic++
        for (const nid of sw.neighbors) incomingP[nid] = (incomingP[nid] || 0) + plagueSpreadBase * 7
      }
      if (nextU >= 75) {
        for (const nid of sw.neighbors) incomingR[nid] = (incomingR[nid] || 0) + riotSpreadBase * 6
      }
      if (nextG < 30) starving++
      if (sw.onStrike) strikes++
      sw._nextG = nextG
      sw._nextP = nextP
      sw._nextU = nextU
    }
    const nextWards = curWards.map((sw) => {
      const p = clamp(sw._nextP + (incomingP[sw.id] || 0), 0, 100)
      const u = clamp(sw._nextU + (incomingR[sw.id] || 0), 0, 100)
      sumUnrest += u
      return { ...sw, grain: sw._nextG, plagueRisk: p, unrest: u }
    })
    const avgUnrest = sumUnrest / Math.max(1, curWards.length)
    const unrestDrag = avgUnrest > 42 ? (avgUnrest - 42) * 0.14 : avgUnrest < 26 ? -1.0 : 0
    const starvingDrag = starving * 0.85
    const epidemicDrag = epidemic * 0.95
    const strikeDrag = strikes * 0.65
    const dStab = 1.6 + edictBoostPerTick - crisisDragPerTick - unrestDrag - starvingDrag - epidemicDrag - strikeDrag
    return {
      dStab: Number(dStab.toFixed(2)),
      starving,
      epidemic,
      strikes,
      unrestDrag: Number(unrestDrag.toFixed(2)),
      starvingDrag: Number(starvingDrag.toFixed(2)),
      epidemicDrag: Number(epidemicDrag.toFixed(2)),
      strikeDrag: Number(strikeDrag.toFixed(2)),
      nextWards,
    }
  }

  const s1 = stepStabilityEuler(simWards)
  const s2 = stepStabilityEuler(s1.nextWards)
  const curStab = Number(state.cityStability.toFixed(2))
  const proj1 = Number(clamp(curStab + s1.dStab, 0, 100).toFixed(2))
  const proj2 = Number(clamp(proj1 + s2.dStab, 0, 100).toFixed(2))
  const ticksUntilCollapse =
    s1.dStab < -0.05
      ? Math.max(1, Math.ceil((curStab - state.collapseThreshold) / Math.abs(s1.dStab)))
      : null

  const wardsAtRisk = Object.values(wards)
    .filter((w) => w.grain < 38 || w.grain + w.dGrainDt < 30)
    .map((w) => w.id)

  return {
    wards,
    adjacencyRates,
    famineElasticity: {
      grainDepletionPerTick: Number((-1.6 + (works.has('granary_vaults') ? 3 : 0) + (works.has('aqueduct_repair') ? 2 : 0)).toFixed(2)),
      starvationThreshold: 30,
      criticalThreshold: 15,
      unrestPerStarvingTick: 4.5,
      criticalUnrestPerTick: 8.0,
      stabilityLossPerStarvingWard: 0.85,
      wardsAtRisk,
      projectedStarvingNextTick: s1.starving,
      projectedStarvingIn2Ticks: s2.starving,
    },
    stabilityDerivative: {
      currentStability: curStab,
      collapseThreshold: state.collapseThreshold,
      dStabilityDt: s1.dStab,
      d2StabilityDt2: Number((s2.dStab - s1.dStab).toFixed(2)),
      projectedStability1Tick: proj1,
      projectedStability2Tick: proj2,
      ticksUntilCollapse,
      crisisDragPerTick: Number(crisisDragPerTick.toFixed(2)),
      edictBoostPerTick: Number(edictBoostPerTick.toFixed(2)),
      starvingDrag: s1.starvingDrag,
      epidemicDrag: s1.epidemicDrag,
      strikeDrag: s1.strikeDrag,
      unrestDrag: s1.unrestDrag,
    },
  }
}

export function observeFaction(state, factionId) {
  const f = state.factions[factionId]
  if (!f) throw new Error(`Unknown factionId: ${factionId}`)

  const { seats, totalSeats, claimedSeats } = computeCouncilSeats(state)
  const partners = getCoalitionPartners(state, factionId)
  const partnerSet = new Set(partners)

  const nodes = state.wards.map((w) => {
    const exact = hasExactWardIntel(state, factionId, w)
    const ownLoyalty = Math.round(w.loyalty[factionId] || 0)

    if (exact) {
      let topRivalId = null
      let topRivalLoyalty = 0
      for (const [fid, val] of Object.entries(w.loyalty)) {
        if (fid !== factionId && val > topRivalLoyalty) {
          topRivalLoyalty = Math.round(val)
          topRivalId = fid
        }
      }
      const wardensTotal = Object.values(w.wardens).reduce((a, b) => a + b, 0)
      return {
        id: w.id,
        name: w.name,
        district: w.district,
        seats: w.seats,
        waterfront: w.waterfront,
        perimeter: w.perimeter,
        intel: 'exact',
        controller: w.controller,
        ownLoyalty,
        topRivalId,
        topRivalLoyalty,
        unrest: Math.round(w.unrest),
        grain: Math.round(w.grain),
        plagueRisk: Math.round(w.plagueRisk),
        taxYield: Math.round(w.taxYield),
        guildSentiment: Math.round(w.guildSentiment),
        onStrike: w.onStrike,
        ownWardens: w.wardens[factionId] || 0,
        wardensTotal,
        hasSteward: (w.stewards[factionId] || 0) > 0,
        neighbors: [...w.neighbors],
      }
    }

    // Strict rumor fog-of-war: noisy metrics, no exact rival loyalties or warden counts
    const noisyUnrest = clamp(Math.round(w.unrest) + detNoise(state.seed, state.tick, factionId, `${w.id}:unrest`, 14), 0, 100)
    const noisyGrain = clamp(Math.round(w.grain) + detNoise(state.seed, state.tick, factionId, `${w.id}:grain`, 14), 0, 100)
    const noisyPlague = clamp(Math.round(w.plagueRisk) + detNoise(state.seed, state.tick, factionId, `${w.id}:plague`, 14), 0, 100)
    const noisyGuild = clamp(Math.round(w.guildSentiment) + detNoise(state.seed, state.tick, factionId, `${w.id}:guild`, 14), 0, 100)
    const noisyTax = clamp(Math.round(w.taxYield) + detNoise(state.seed, state.tick, factionId, `${w.id}:tax`, 4), 4, 26)
    const publicController = w.controller && (w.loyalty[w.controller] || 0) >= 46 ? w.controller : 'unknown'

    return {
      id: w.id,
      name: w.name,
      district: w.district,
      seats: w.seats,
      waterfront: w.waterfront,
      perimeter: w.perimeter,
      intel: 'rumor',
      rumorErrorBound: 14,
      controller: publicController,
      ownLoyalty: ownLoyalty > 0 ? clamp(ownLoyalty + detNoise(state.seed, state.tick, factionId, `${w.id}:own`, 6), 0, 100) : 0,
      topRivalId: null,
      topRivalLoyalty: null,
      unrest: noisyUnrest,
      grain: noisyGrain,
      plagueRisk: noisyPlague,
      taxYield: noisyTax,
      guildSentiment: noisyGuild,
      onStrike: w.onStrike,
      ownWardens: 0,
      wardensTotal: null,
      hasSteward: false,
      neighbors: [...w.neighbors],
    }
  })

  // Own deployed stewards & wardens as units
  const units = []
  for (const w of state.wards) {
    if ((w.wardens[factionId] || 0) > 0) {
      units.push({ id: `warden:${w.id}`, role: 'warden', wardId: w.id, count: w.wardens[factionId] })
    }
    if ((w.stewards[factionId] || 0) > 0) {
      units.push({ id: `steward:${w.id}`, role: 'steward', wardId: w.id, ticksLeft: w.stewards[factionId] })
    }
  }

  // Strictly filtered visibleEnemies & visibleAllies (NO rival hidden agendas or private treasuries unless audited!)
  const visibleEnemies = []
  const visibleAllies = []
  const myAudits = state.audits[factionId] || {}

  for (const [otherId, other] of Object.entries(state.factions)) {
    if (otherId === factionId) continue
    const audit = myAudits[otherId] && myAudits[otherId].expiresTick >= state.tick ? myAudits[otherId] : null
    const pub = {
      id: otherId,
      name: other.name,
      publicSeats: seats[otherId] || 0,
      legitimacyBand: other.legitimacy >= 65 ? 'high' : other.legitimacy >= 40 ? 'moderate' : 'low',
      trustBand: civicTrustBand(other.reputation ?? 55),
      inCoalitionWith: getCoalitionPartners(state, otherId),
      audited: Boolean(audit),
      auditedIntel: audit
        ? {
            treasury: audit.treasury,
            grain: audit.grain,
            influence: audit.influence,
            corruptionFlags: audit.corruptionFlags,
            agendaClue: audit.agendaClue,
            expiresTick: audit.expiresTick,
          }
        : null,
    }
    if (partnerSet.has(otherId)) {
      const c = state.coalitions[getCoalitionKey(factionId, otherId)]
      visibleAllies.push({
        ...pub,
        pactType: c?.pactType || 'voting_bloc',
        expiresTick: c?.expiresTick ?? state.tick,
      })
    } else {
      visibleEnemies.push(pub)
    }
  }

  // Incoming pending coalition offers addressed specifically to factionId
  const incomingOffers = state.pendingOffers
    .filter((o) => o.to === factionId && o.expiresTick >= state.tick)
    .map((o) => ({ from: o.from, pactType: o.pactType, tick: o.tick, expiresTick: o.expiresTick }))

  const activeCrises = state.crises
    .filter((c) => c.active)
    .map((c) => ({
      id: c.id,
      type: c.type,
      name: c.name,
      severity: c.severity,
      districts: [...c.districts],
      ticksRemaining: Math.max(0, c.startTick + c.duration - state.tick),
    }))

  const activeEdicts = state.activeEdicts
    .filter((e) => e.expiresTick >= state.tick)
    .map((e) => ({
      id: e.id,
      name: EDICTS[e.id]?.name || e.id,
      proposer: e.proposer,
      ticksRemaining: e.expiresTick - state.tick + 1,
    }))

  const liveScore = scoreFaction(state, factionId, seats, totalSeats).score
  const nextVoteTick =
    state.tick % state.voteInterval === 0
      ? state.tick + state.voteInterval
      : Math.ceil(state.tick / state.voteInterval) * state.voteInterval

  const parliament = buildParliamentApi(state, factionId, seats, totalSeats, claimedSeats, partners, nodes, nextVoteTick)
  const contagionMatrix = buildContagionMatrixApi(state, nodes)

  return {
    tick: state.tick,
    maxTicks: state.maxTicks,
    personality: f.personality,
    objective: `${state.objective} Private agenda: ${f.agendaLabel}`,
    resources: {
      treasury: Math.round(f.treasury),
      grain: Math.round(f.grain),
      influence: Math.round(f.influence),
      wardenReserve: f.wardenReserve,
      legitimacy: Math.round(f.legitimacy),
      actionPoints: 3,
    },
    units,
    nodes,
    visibleEnemies,
    visibleAllies,
    mailbox: (state.mailbox[factionId] || []).slice(-12).map((m) => ({
      from: m.from,
      text: m.text,
      tick: m.tick,
      kind: m.kind,
    })),
    events: state.publicEvents.slice(-14).map((e) => ({ ...e })),
    score: liveScore,
    extra: {
      cityStability: Math.round(state.cityStability),
      stabilityDelta: Math.round(state.cityStability - state.prevStability),
      collapseThreshold: state.collapseThreshold,
      lowStabilityStreak: state.lowStabilityStreak,
      collapsed: state.collapsed,
      councilSeats: { ...seats },
      totalSeats,
      mySeats: seats[factionId] || 0,
      coalitionSeats: (seats[factionId] || 0) + partners.reduce((acc, p) => acc + (seats[p] || 0), 0),
      nextVoteTick: Math.min(state.maxTicks, nextVoteTick),
      activeCrises,
      activeEdicts,
      availableEdicts: Object.keys(EDICTS),
      publicWorks: state.publicWorks.map((p) => ({
        id: p.id,
        name: p.name,
        progress: Math.round(p.progress),
        cost: p.cost,
        completed: p.completed,
        myContribution: Math.round(p.contributors[factionId] || 0),
        benefit: p.benefit,
      })),
      incomingOffers,
      coalitionPartners: partners,
      hiddenAgenda: { id: f.agendaId, label: f.agendaLabel },
      worldEvent: state.worldEvent ? { ...state.worldEvent } : null,
      reputation: Math.round(f.reputation ?? 55),
      trustBand: civicTrustBand(f.reputation ?? 55),
      secretAgenda: evaluateCivicSecretAgenda(state, factionId),
      synergiesTriggered: f.stats.synergyCount || 0,
      recentSynergies: (f.recentSynergies || []).slice(-6),
      parliament,
      contagionMatrix,
      api: {
        paradigm: 'coalition-seat-power-and-contagion-ode',
        version: '3.0',
        parliament,
        contagionMatrix,
      },
    },
  }
}

// ============================================================================
// 3. applyFactionActions(state, factionId, actions)
// ============================================================================

function recordCivicSynergy(state, f, combo, label, bonusPoints, detail, events) {
  f.stats.synergyPoints = Number(((f.stats.synergyPoints || 0) + bonusPoints).toFixed(2))
  f.stats.synergyCount = (f.stats.synergyCount || 0) + 1
  f.recentSynergies = [...(f.recentSynergies || []), { tick: state.tick, combo, label, bonusPoints }].slice(-10)
  events.push({
    type: 'synergy_combo',
    combo,
    label,
    factionId: f.id,
    bonusPoints,
    detail,
    tick: state.tick,
  })
}

export function applyFactionActions(state, factionId, actions) {
  const f = state.factions[factionId]
  if (!f || state.done || state.collapsed) {
    return { applied: 0, rejected: Array.isArray(actions) ? actions.length : 0, events: [] }
  }

  const list = Array.isArray(actions) ? actions : actions ? [actions] : []
  let applied = 0
  let rejected = 0
  let apLeft = 3
  let messagesSent = 0
  const events = []
  const appliedTypes = new Set()
  let lastCampaignedWard = null
  let lastQuelledWard = null
  let lastBackedWork = null

  const { seats, totalSeats, claimedSeats } = computeCouncilSeats(state)
  const partners = getCoalitionPartners(state, factionId)
  const findWard = (id) => state.wards.find((w) => w.id === id)

  for (const act of list) {
    if (!act || typeof act !== 'object' || typeof act.type !== 'string') {
      rejected++
      continue
    }
    const type = act.type.trim()

    // Private messages do not spend main action points (max 2/tick)
    if (type === 'message') {
      const targetId = act.target || act.to
      const text = typeof act.message === 'string' ? act.message.trim().slice(0, 280) : ''
      if (!targetId || targetId === factionId || !state.factions[targetId] || !text || messagesSent >= 2) {
        rejected++
        continue
      }
      const kind = act.meta?.kind ? String(act.meta.kind) : 'diplomacy'
      state.mailbox[targetId].push({ from: factionId, to: targetId, text, tick: state.tick, kind })
      if (state.mailbox[targetId].length > 32) state.mailbox[targetId].shift()
      messagesSent++
      applied++
      continue
    }

    if (apLeft <= 0) {
      rejected++
      continue
    }

    if (type === 'campaign') {
      const w = findWard(act.target || act.to)
      const intensity = clamp(Math.round(Number(act.amount) || 1), 1, 2)
      const costT = 10 * intensity
      const costI = 4 * intensity
      if (!w || f.treasury < costT || f.influence < costI) {
        rejected++
        continue
      }
      f.treasury -= costT
      f.influence -= costI
      const distBonus = f.preferredDistricts.includes(w.district) ? 1.25 : 1.0
      const roleBonus = factionId === 'reform_assembly' ? 1.15 : 1.0
      const crisisDrag = w.onStrike ? 0.72 : w.plagueRisk > 65 ? 0.8 : 1.0
      const enemyWardens = Object.entries(w.wardens).reduce((s, [id, c]) => (id === factionId ? s : s + c), 0)
      const wardenDrag = Math.max(0.55, 1 - enemyWardens * 0.14)
      const repMult = (f.reputation ?? 55) >= 68 ? 1.1 : 1.0
      const broadsheetBonus =
        state.worldEvent?.id === 'underground_broadsheet_scandal' &&
        (w.district === 'academic' || w.district === 'core')
          ? 4
          : 0
      const gain = Math.round(11 * intensity * distBonus * roleBonus * crisisDrag * wardenDrag * repMult) + broadsheetBonus

      w.loyalty[factionId] = clamp((w.loyalty[factionId] || 0) + gain, 0, 100)
      // Slightly erode leading rival in contested wards
      for (const oid of Object.keys(w.loyalty)) {
        if (oid !== factionId && w.loyalty[oid] > 18) {
          w.loyalty[oid] = clamp(w.loyalty[oid] - Math.round(gain * 0.25), 0, 100)
        }
      }
      w.stewards[factionId] = Math.max(w.stewards[factionId] || 0, 4)
      w.guildSentiment = clamp(w.guildSentiment + 2, 0, 100)
      apLeft--
      applied++
      appliedTypes.add('campaign')
      lastCampaignedWard = w
      events.push({ type: 'campaign', factionId, wardId: w.id, gain, tick: state.tick })
      continue
    }

    if (type === 'fund_relief') {
      const w = findWard(act.target || act.to)
      const mode = String(act.item || act.meta?.mode || 'mixed')
      const costT = mode === 'grain' ? 8 : 12
      const costG = mode === 'medicine' ? 4 : 8
      if (!w || (f.treasury < costT && f.grain < costG)) {
        rejected++
        continue
      }
      const paidT = Math.min(f.treasury, costT)
      const paidG = Math.min(f.grain, costG)
      if (paidT + paidG < 8) {
        rejected++
        continue
      }
      f.treasury -= paidT
      f.grain -= paidG
      const cloisterBoost = factionId === 'high_cloister' ? 1.28 : 1.0
      const scale = clamp((paidT + paidG) / (costT + costG), 0.55, 1.0) * cloisterBoost

      const grainGain = Math.round((mode === 'medicine' ? 10 : 22) * scale)
      const plagueDrop = Math.round((mode === 'grain' ? 10 : 22) * scale)
      const unrestDrop = Math.round(14 * scale)

      w.grain = clamp(w.grain + grainGain, 0, 100)
      w.plagueRisk = clamp(w.plagueRisk - plagueDrop, 0, 100)
      w.unrest = clamp(w.unrest - unrestDrop, 0, 100)
      w.guildSentiment = clamp(w.guildSentiment + Math.round(5 * scale), 0, 100)
      w.loyalty[factionId] = clamp((w.loyalty[factionId] || 0) + Math.round(7 * scale), 0, 100)
      w.stewards[factionId] = Math.max(w.stewards[factionId] || 0, 3)

      const bankRunBonus = state.worldEvent?.id === 'merchant_bank_run' ? 2 : 0
      const stabGain = Number((2.6 * scale + bankRunBonus).toFixed(2))
      state.cityStability = clamp(state.cityStability + stabGain, 0, 100)
      f.legitimacy = clamp(f.legitimacy + Math.round(3 * cloisterBoost), 0, 100)
      f.reputation = clamp((f.reputation ?? 55) + 2 + (bankRunBonus > 0 ? 3 : 0), 0, 100)
      f.stats.reliefCount += 1
      f.stats.reliefSpent += paidT + paidG
      f.stats.stabilitySaved += stabGain
      apLeft--
      applied++
      appliedTypes.add('fund_relief')
      events.push({ type: 'fund_relief', factionId, wardId: w.id, mode, grainGain, plagueDrop, unrestDrop, tick: state.tick })
      continue
    }

    if (type === 'pass_edict') {
      const edictId = String(act.item || act.target || act.meta?.edict || '')
      const ed = EDICTS[edictId]
      if (!ed) {
        rejected++
        continue
      }
      const already = state.activeEdicts.find((e) => e.id === edictId && e.expiresTick >= state.tick)
      if (already) {
        rejected++
        continue
      }
      const coalitionPool = (seats[factionId] || 0) + partners.reduce((s, p) => s + (seats[p] || 0), 0)
      const majorityNeeded = Math.max(3, Math.ceil(Math.max(claimedSeats, totalSeats * 0.6) / 2))
      const hasMajority = coalitionPool >= majorityNeeded
      const extraInf = hasMajority ? 0 : 7
      if (f.influence < ed.influenceCost + extraInf || f.treasury < ed.treasuryCost) {
        rejected++
        continue
      }
      f.influence -= ed.influenceCost + extraInf
      f.treasury -= ed.treasuryCost

      state.activeEdicts.push({
        id: edictId,
        proposer: factionId,
        enactedTick: state.tick,
        expiresTick: state.tick + ed.duration - 1,
        emergency: !hasMajority,
      })

      if (hasMajority) {
        f.legitimacy = clamp(f.legitimacy + 3, 0, 100)
        f.reputation = clamp((f.reputation ?? 55) + 2, 0, 100)
        f.stats.edictsPassed += 1
      } else {
        f.legitimacy = clamp(f.legitimacy - 3, 0, 100)
        f.stats.edictsPassed += 0.6
        const ownWard = state.wards.find((w) => w.controller === factionId)
        if (ownWard) ownWard.unrest = clamp(ownWard.unrest + 5, 0, 100)
      }
      if (state.worldEvent?.id === 'merchant_bank_run' && edictId !== 'emergency_levy') {
        f.reputation = clamp((f.reputation ?? 55) + 3, 0, 100)
        state.cityStability = clamp(state.cityStability + 2, 0, 100)
        f.stats.stabilitySaved += 2
      }

      // Immediate effects for key edicts
      if (edictId === 'guild_concession') {
        let cleared = 0
        for (const w of state.wards) {
          if (w.onStrike && cleared < 3) {
            w.onStrike = false
            w.guildSentiment = clamp(w.guildSentiment + 14, 0, 100)
            w.unrest = clamp(w.unrest - 10, 0, 100)
            cleared++
          }
        }
        state.cityStability = clamp(state.cityStability + 3 + cleared * 1.5, 0, 100)
        f.stats.stabilitySaved += 3 + cleared * 1.5
      } else if (edictId === 'civic_amnesty') {
        f.legitimacy = clamp(f.legitimacy + 4, 0, 100)
        state.cityStability = clamp(state.cityStability + 3.5, 0, 100)
        f.stats.stabilitySaved += 3.5
      } else if (edictId === 'emergency_levy') {
        f.treasury += 26
        f.legitimacy = clamp(f.legitimacy - 4, 0, 100)
        f.reputation = clamp((f.reputation ?? 55) - 4, 0, 100)
        f.corruptionFlags += 1
        for (const p of partners) {
          if (state.factions[p]) state.factions[p].treasury += 10
        }
        for (const w of state.wards) {
          if (w.controller === factionId) w.unrest = clamp(w.unrest + 7, 0, 100)
        }
      } else if (edictId === 'grain_rationing' || edictId === 'quarantine_charter' || edictId === 'sanitation_mandate') {
        state.cityStability = clamp(state.cityStability + 2.5, 0, 100)
        f.stats.stabilitySaved += 2.5
      }

      apLeft--
      applied++
      appliedTypes.add('pass_edict')
      events.push({ type: 'pass_edict', factionId, edictId, hasMajority, tick: state.tick })
      continue
    }

    if (type === 'call_strike') {
      const w = findWard(act.target || act.to)
      const costI = factionId === 'artisan_guilds' ? 7 : 10
      if (!w || w.onStrike || f.influence < costI) {
        rejected++
        continue
      }
      f.influence -= costI
      const defenderWardens = Object.entries(w.wardens).reduce((s, [id, c]) => (id === factionId ? s : s + c), 0)
      const guildFactor = w.guildSentiment < 55 ? 1.25 : 0.85
      const artisanBonus = factionId === 'artisan_guilds' ? 1.3 : 1.0
      const strikePower = guildFactor * artisanBonus - defenderWardens * 0.25

      if (strikePower >= 0.7) {
        w.onStrike = true
        w.unrest = clamp(w.unrest + 14, 0, 100)
        w.guildSentiment = clamp(w.guildSentiment - 6, 0, 100)
        if (w.controller && w.controller !== factionId) {
          w.loyalty[w.controller] = clamp(w.loyalty[w.controller] - 9, 0, 100)
          state.factions[w.controller].legitimacy = clamp(state.factions[w.controller].legitimacy - 3, 0, 100)
          const broken = breakCoalition(state, factionId, w.controller, 'strike_sabotage')
          if (broken) events.push(broken)
        }
        w.loyalty[factionId] = clamp((w.loyalty[factionId] || 0) + 5, 0, 100)
        state.cityStability = clamp(state.cityStability - 2.5, 0, 100)
        f.reputation = clamp((f.reputation ?? 55) - 3, 0, 100)
        f.corruptionFlags += 1
        f.stats.strikesCalled += 1
        events.push({ type: 'call_strike', factionId, wardId: w.id, succeeded: true, tick: state.tick })
      } else {
        w.unrest = clamp(w.unrest + 4, 0, 100)
        events.push({ type: 'call_strike', factionId, wardId: w.id, succeeded: false, tick: state.tick })
      }
      apLeft--
      applied++
      appliedTypes.add('call_strike')
      continue
    }

    if (type === 'quell_unrest') {
      const w = findWard(act.target || act.to)
      const costT = 8
      const costI = 4
      if (!w || f.treasury < costT || f.influence < costI) {
        rejected++
        continue
      }
      f.treasury -= costT
      f.influence -= costI
      const watchBonus = factionId === 'iron_watch' ? 1.35 : 1.0
      const localWardens = w.wardens[factionId] || 0
      const drop = Math.round((16 + localWardens * 6) * watchBonus)
      const prevUnrest = w.unrest
      w.unrest = clamp(w.unrest - drop, 0, 100)
      const actualDrop = Math.max(0, prevUnrest - w.unrest)
      const guildPenalty = factionId === 'iron_watch' ? 3 : 5
      w.guildSentiment = clamp(w.guildSentiment - guildPenalty, 0, 100)
      w.stewards[factionId] = Math.max(w.stewards[factionId] || 0, 3)

      let brokeStrike = false
      if (w.onStrike && (localWardens >= 1 || factionId === 'iron_watch' || w.unrest < 35)) {
        w.onStrike = false
        brokeStrike = true
      }
      const stabGain = Number((1.6 + actualDrop * 0.08 + (brokeStrike ? 1.5 : 0)).toFixed(2))
      state.cityStability = clamp(state.cityStability + stabGain, 0, 100)
      w.loyalty[factionId] = clamp((w.loyalty[factionId] || 0) + 4, 0, 100)
      f.stats.unrestQuelled += actualDrop
      f.stats.stabilitySaved += stabGain
      apLeft--
      applied++
      appliedTypes.add('quell_unrest')
      lastQuelledWard = w
      events.push({ type: 'quell_unrest', factionId, wardId: w.id, actualDrop, brokeStrike, tick: state.tick })
      continue
    }

    if (type === 'build_works') {
      const projectId = String(act.target || act.item || '')
      const proj = state.publicWorks.find((p) => p.id === projectId && !p.completed)
      if (!proj) {
        rejected++
        continue
      }
      const wanted = clamp(Math.round(Number(act.amount) || 18), 10, 26)
      const spend = Math.min(wanted, Math.floor(f.treasury))
      if (spend < 10) {
        rejected++
        continue
      }
      f.treasury -= spend
      const envoyActive = state.worldEvent?.id === 'royal_envoy_inspection'
      const guildBoost = factionId === 'artisan_guilds' ? 1.22 : factionId === 'merchant_senate' && projectId === 'market_exchange' ? 1.18 : 1.0
      const envoyProgMult = envoyActive ? 1.25 : 1.0
      const added = Math.min(proj.cost - proj.progress, Math.round(spend * guildBoost * envoyProgMult))
      const hadBefore = (proj.contributors[factionId] || 0) > 0
      proj.progress = clamp(proj.progress + added, 0, proj.cost)
      proj.contributors[factionId] = (proj.contributors[factionId] || 0) + added
      if (!hadBefore) f.stats.worksBacked += 1
      const prestigeMult = envoyActive ? 2.0 : 1.0
      f.stats.worksPoints += Number((added * 0.45 * prestigeMult).toFixed(2))
      f.legitimacy = clamp(f.legitimacy + 2, 0, 100)
      f.reputation = clamp((f.reputation ?? 55) + (envoyActive ? 3 : 1), 0, 100)

      let completedNow = false
      if (proj.progress >= proj.cost && !proj.completed) {
        proj.completed = true
        proj.completedTick = state.tick
        completedNow = true
        applyCompletedWorkBonus(state, proj, factionId)
      }
      apLeft--
      applied++
      appliedTypes.add('build_works')
      lastBackedWork = proj
      events.push({ type: 'build_works', factionId, projectId: proj.id, added, completed: completedNow, envoyBoost: envoyActive, tick: state.tick })
      continue
    }

    if (type === 'form_coalition') {
      const targetId = String(act.target || act.to || '')
      const pactType = String(act.item || act.meta?.pactType || 'voting_bloc')
      if (!targetId || targetId === factionId || !state.factions[targetId]) {
        rejected++
        continue
      }
      const key = getCoalitionKey(factionId, targetId)
      const existing = state.coalitions[key]
      if (existing && existing.expiresTick >= state.tick + 2) {
        // Already in a healthy coalition; allow renewal only near expiry
        rejected++
        continue
      }
      // Check if target already sent a pending offer to factionId
      const matchingIdx = state.pendingOffers.findIndex(
        (o) => o.from === targetId && o.to === factionId && o.expiresTick >= state.tick,
      )
      if (matchingIdx >= 0) {
        const offer = state.pendingOffers[matchingIdx]
        state.pendingOffers.splice(matchingIdx, 1)
        state.coalitions[key] = {
          a: factionId < targetId ? factionId : targetId,
          b: factionId < targetId ? targetId : factionId,
          pactType: offer.pactType || pactType,
          formedTick: state.tick,
          expiresTick: state.tick + 6,
        }
        state.cityStability = clamp(state.cityStability + 2, 0, 100)
        const legitGain = (f.reputation ?? 55) < 35 ? 1 : 2
        f.legitimacy = clamp(f.legitimacy + legitGain, 0, 100)
        f.reputation = clamp((f.reputation ?? 55) + 4, 0, 100)
        f.stats.coalitionsFormed = (f.stats.coalitionsFormed || 0) + 1
        state.factions[targetId].legitimacy = clamp(state.factions[targetId].legitimacy + 2, 0, 100)
        state.factions[targetId].reputation = clamp((state.factions[targetId].reputation ?? 55) + 4, 0, 100)
        state.factions[targetId].stats.coalitionsFormed = (state.factions[targetId].stats.coalitionsFormed || 0) + 1
        state.mailbox[targetId].push({
          from: factionId,
          to: targetId,
          text: `Coalition ratified (${pactType}) through tick ${state.tick + 6}.`,
          tick: state.tick,
          kind: 'coalition_ratified',
        })
        apLeft--
        applied++
        appliedTypes.add('form_coalition')
        events.push({ type: 'coalition_ratified', a: factionId, b: targetId, pactType, tick: state.tick })
      } else {
        // Send/refresh private coalition offer (does not expose to 3rd parties!)
        state.pendingOffers = state.pendingOffers.filter((o) => !(o.from === factionId && o.to === targetId))
        state.pendingOffers.push({
          from: factionId,
          to: targetId,
          pactType,
          tick: state.tick,
          expiresTick: state.tick + 4,
        })
        const note = typeof act.message === 'string' && act.message.trim()
          ? act.message.trim().slice(0, 220)
          : `Formal ${pactType} coalition proposal for Council voting & shared ward intelligence.`
        state.mailbox[targetId].push({
          from: factionId,
          to: targetId,
          text: note,
          tick: state.tick,
          kind: 'coalition_offer',
        })
        if (state.mailbox[targetId].length > 32) state.mailbox[targetId].shift()
        apLeft--
        applied++
        appliedTypes.add('form_coalition')
        // Note: offer stays private; only ratification is public!
      }
      continue
    }

    if (type === 'audit_rival') {
      const targetId = String(act.target || act.to || '')
      const target = state.factions[targetId]
      const broadsheetActive = state.worldEvent?.id === 'underground_broadsheet_scandal'
      const costI = Math.max(4, (factionId === 'reform_assembly' ? 7 : 10) - (broadsheetActive ? 3 : 0))
      const costT = 6
      if (!target || targetId === factionId || f.influence < costI || f.treasury < costT) {
        rejected++
        continue
      }
      f.influence -= costI
      f.treasury -= costT

      const broken = breakCoalition(state, factionId, targetId, 'hostile_audit')
      if (broken) events.push(broken)

      const dirt = target.corruptionFlags > 0 || target.treasury > 90
      state.audits[factionId][targetId] = {
        treasury: Math.round(target.treasury),
        grain: Math.round(target.grain),
        influence: Math.round(target.influence),
        corruptionFlags: target.corruptionFlags,
        agendaClue: target.agendaId,
        expiresTick: state.tick + 5,
      }
      if (dirt) {
        const lowRepBonus = (target.reputation ?? 55) < 35 ? 2 : 0
        const penalty = 5 + Math.min(8, target.corruptionFlags * 3) + lowRepBonus
        target.legitimacy = clamp(target.legitimacy - penalty, 0, 100)
        target.reputation = clamp((target.reputation ?? 55) - 4, 0, 100)
        target.corruptionFlags = Math.max(0, target.corruptionFlags - 1)
        f.influence = clamp(f.influence + 10 + (broadsheetActive ? 5 : 0), 0, 200)
        f.legitimacy = clamp(f.legitimacy + 4, 0, 100)
        f.reputation = clamp((f.reputation ?? 55) + (broadsheetActive ? 4 : 2), 0, 100)
        f.stats.auditsSucceeded += 1
      } else {
        f.influence = clamp(f.influence + 3, 0, 200)
      }
      apLeft--
      applied++
      appliedTypes.add('audit_rival')
      events.push({ type: 'audit_rival', factionId, targetId, exposedCorruption: dirt, tick: state.tick })
      continue
    }

    if (type === 'deploy_wardens') {
      const w = findWard(act.target || act.to)
      if (!w) {
        rejected++
        continue
      }
      const needHire = f.wardenReserve <= 0
      const hireCost = factionId === 'iron_watch' ? 10 : 14
      if (needHire && f.treasury < hireCost) {
        rejected++
        continue
      }
      if (needHire) {
        f.treasury -= hireCost
      } else {
        f.wardenReserve -= 1
      }
      w.wardens[factionId] = (w.wardens[factionId] || 0) + 1
      w.stewards[factionId] = Math.max(w.stewards[factionId] || 0, 5)
      w.unrest = clamp(w.unrest - 5, 0, 100)
      w.loyalty[factionId] = clamp((w.loyalty[factionId] || 0) + 4, 0, 100)
      state.cityStability = clamp(state.cityStability + 1, 0, 100)
      f.stats.stabilitySaved += 1
      apLeft--
      applied++
      appliedTypes.add('deploy_wardens')
      events.push({ type: 'deploy_wardens', factionId, wardId: w.id, count: w.wardens[factionId], tick: state.tick })
      continue
    }

    rejected++
  }

  // Coordinated Multi-Action Synergies within the same tick!
  if (appliedTypes.has('fund_relief') && appliedTypes.has('campaign')) {
    if (lastCampaignedWard) {
      lastCampaignedWard.loyalty[factionId] = clamp((lastCampaignedWard.loyalty[factionId] || 0) + 4, 0, 100)
    }
    f.reputation = clamp((f.reputation ?? 55) + 2, 0, 100)
    recordCivicSynergy(
      state,
      f,
      'bread_and_ballots',
      'Bread & Ballots',
      4.5,
      'Coordinated relief distribution and ward campaigning (+4 loyalty, +2 reputation).',
      events,
    )
  }
  if (appliedTypes.has('form_coalition') && appliedTypes.has('pass_edict')) {
    f.influence = clamp(f.influence + 4, 0, 200)
    f.reputation = clamp((f.reputation ?? 55) + 3, 0, 100)
    state.cityStability = clamp(state.cityStability + 1.5, 0, 100)
    f.stats.stabilitySaved += 1.5
    recordCivicSynergy(
      state,
      f,
      'parliamentary_mandate',
      'Parliamentary Whip Mandate',
      5.0,
      'Coalition diplomacy paired with Council legislation (+4 influence, +3 reputation, +1.5 stability).',
      events,
    )
  }
  if (appliedTypes.has('build_works') && appliedTypes.has('fund_relief')) {
    if (lastBackedWork && !lastBackedWork.completed) {
      const bonusProg = Math.min(lastBackedWork.cost - lastBackedWork.progress, 6)
      lastBackedWork.progress = clamp(lastBackedWork.progress + bonusProg, 0, lastBackedWork.cost)
      lastBackedWork.contributors[factionId] = (lastBackedWork.contributors[factionId] || 0) + bonusProg
      if (lastBackedWork.progress >= lastBackedWork.cost) {
        lastBackedWork.completed = true
        lastBackedWork.completedTick = state.tick
        applyCompletedWorkBonus(state, lastBackedWork, factionId)
      }
    }
    f.reputation = clamp((f.reputation ?? 55) + 2, 0, 100)
    recordCivicSynergy(
      state,
      f,
      'civic_renewal_drive',
      'Civic Renewal Drive',
      4.5,
      'Public Works investment paired with citizen relief (+6 project progress, +2 reputation).',
      events,
    )
  }
  if (appliedTypes.has('deploy_wardens') && appliedTypes.has('quell_unrest')) {
    if (lastQuelledWard) {
      lastQuelledWard.unrest = clamp(lastQuelledWard.unrest - 6, 0, 100)
    }
    state.cityStability = clamp(state.cityStability + 1.5, 0, 100)
    f.stats.stabilitySaved += 1.5
    recordCivicSynergy(
      state,
      f,
      'iron_order_sweep',
      'Iron Order Sweep',
      4.0,
      'Warden deployment synchronized with unrest suppression (-6 extra unrest, +1.5 stability).',
      events,
    )
  }
  if (appliedTypes.has('audit_rival') && appliedTypes.has('campaign')) {
    f.legitimacy = clamp(f.legitimacy + 4, 0, 100)
    f.reputation = clamp((f.reputation ?? 55) + 2, 0, 100)
    recordCivicSynergy(
      state,
      f,
      'reform_tribunal_wave',
      'Reform Tribunal Wave',
      4.5,
      'Public anti-corruption audit paired with grassroots ward campaigning (+4 legitimacy, +2 reputation).',
      events,
    )
  }

  for (const ev of events) {
    state.publicEvents.push(ev)
  }
  if (state.publicEvents.length > 80) {
    state.publicEvents = state.publicEvents.slice(-80)
  }

  computeCouncilSeats(state)
  return { applied, rejected, events }
}

function applyCompletedWorkBonus(state, proj, finisherId) {
  // Award prestige shares to contributors
  const entries = Object.entries(proj.contributors).sort((a, b) => b[1] - a[1])
  if (entries.length) {
    const [topId] = entries[0]
    if (state.factions[topId]) state.factions[topId].stats.worksPoints += 16
    for (const [fid, amt] of entries.slice(1)) {
      if (amt >= proj.cost * 0.2 && state.factions[fid]) {
        state.factions[fid].stats.worksPoints += 9
      }
    }
  }
  if (state.factions[finisherId]) {
    state.factions[finisherId].stats.worksPoints += 6
    state.factions[finisherId].legitimacy = clamp(state.factions[finisherId].legitimacy + 4, 0, 100)
    state.factions[finisherId].reputation = clamp((state.factions[finisherId].reputation ?? 55) + 5, 0, 100)
  }

  // Apply lasting urban effect
  if (proj.id === 'granary_vaults') {
    for (const w of state.wards) w.grain = clamp(w.grain + 14, 0, 100)
    state.cityStability = clamp(state.cityStability + 6, 0, 100)
  } else if (proj.id === 'quarantine_lazaretto') {
    for (const w of state.wards) w.plagueRisk = clamp(w.plagueRisk - 18, 0, 100)
    state.cityStability = clamp(state.cityStability + 6, 0, 100)
  } else if (proj.id === 'river_levee') {
    for (const w of state.wards) {
      if (w.waterfront) w.unrest = clamp(w.unrest - 8, 0, 100)
    }
    state.cityStability = clamp(state.cityStability + 7, 0, 100)
  } else if (proj.id === 'aqueduct_repair') {
    for (const w of state.wards) {
      w.plagueRisk = clamp(w.plagueRisk - 8, 0, 100)
      w.grain = clamp(w.grain + 5, 0, 100)
    }
    state.cityStability = clamp(state.cityStability + 7, 0, 100)
  } else if (proj.id === 'guild_charter_hall') {
    for (const w of state.wards) {
      w.guildSentiment = clamp(w.guildSentiment + 14, 0, 100)
      w.onStrike = false
    }
    state.cityStability = clamp(state.cityStability + 5, 0, 100)
  } else if (proj.id === 'citadel_bastion') {
    state.cityStability = clamp(state.cityStability + 7, 0, 100)
    for (const w of state.wards) {
      if (w.perimeter && w.controller) {
        w.wardens[w.controller] = (w.wardens[w.controller] || 0) + 1
      }
    }
  } else if (proj.id === 'market_exchange') {
    state.cityStability = clamp(state.cityStability + 4, 0, 100)
    for (const [fid, amt] of entries) {
      if (amt >= 10 && state.factions[fid]) state.factions[fid].treasury += 12
    }
  }
}

// ============================================================================
// Cascading Emergent World Events
// ============================================================================

export function triggerCivicWorldEvent(state, eventId, tickEvents = []) {
  const def = CIVIC_WORLD_EVENTS[eventId]
  if (!def) return null
  const endTick = state.tick + def.duration - 1

  if (eventId === 'merchant_bank_run') {
    for (const f of Object.values(state.factions)) {
      if (f.treasury > 40) {
        const calmTradeWard = state.wards.some(
          (w) => w.controller === f.id && (w.district === 'market' || w.district === 'harbor') && w.unrest < 30,
        )
        const rate = calmTradeWard ? 0.05 : 0.15
        const loss = Math.min(16, Math.round(f.treasury * rate))
        f.treasury = Math.max(0, f.treasury - loss)
      }
    }
    for (const w of state.wards) {
      if (w.district === 'market' || w.district === 'harbor') {
        w.unrest = clamp(w.unrest + 6, 0, 100)
      }
    }
  } else if (eventId === 'underground_broadsheet_scandal') {
    for (const f of Object.values(state.factions)) {
      if (f.corruptionFlags > 0) {
        f.reputation = clamp((f.reputation ?? 55) - 6, 0, 100)
        f.legitimacy = clamp(f.legitimacy - 4, 0, 100)
      } else {
        f.reputation = clamp((f.reputation ?? 55) + 4, 0, 100)
      }
    }
  }

  state.worldEvent = {
    id: def.id,
    title: def.title,
    startTick: state.tick,
    endTick,
    ticksRemaining: def.duration,
    description: def.description,
  }
  tickEvents.push({
    type: 'world_event',
    eventId: def.id,
    title: def.title,
    endTick,
    description: def.description,
    tick: state.tick,
  })
  return state.worldEvent
}

// ============================================================================
// 4. stepWorld(state) — Crises, Ward Dynamics, Council Votes & Collapse
// ============================================================================

export function stepWorld(state) {
  if (state.done) return { tickEvents: [], done: true }

  state.prevStability = state.cityStability
  state.tick += 1
  const tickEvents = []
  const edicts = activeEdictIds(state)
  const works = completedWorkIds(state)

  // 1. Activate / resolve scheduled crises
  for (const c of state.crises) {
    if (!c.active && !c.resolved && state.tick >= c.startTick) {
      c.active = true
      tickEvents.push({ type: 'crisis_started', crisisId: c.id, crisisType: c.type, name: c.name, tick: state.tick })
    }
    if (c.active && state.tick >= c.startTick + c.duration) {
      c.active = false
      c.resolved = true
      tickEvents.push({ type: 'crisis_ended', crisisId: c.id, name: c.name, tick: state.tick })
    }
  }

  // 2. Apply active crisis pressures
  for (const c of state.crises) {
    if (!c.active) continue
    const sev = c.severity || 1.0
    const matching = state.wards.filter((w) => c.districts.includes(w.district))

    if (c.type === 'grain_famine') {
      const mult = (edicts.has('grain_rationing') ? 0.5 : 1.0) * (works.has('granary_vaults') ? 0.65 : 1.0)
      for (const w of matching) {
        w.grain = clamp(w.grain - 7 * sev * mult, 0, 100)
        if (w.grain < 35) w.unrest = clamp(w.unrest + 4 * sev * mult, 0, 100)
      }
      state.cityStability = clamp(state.cityStability - 1.4 * sev * mult, 0, 100)
    } else if (c.type === 'guild_strike') {
      const mult = (edicts.has('guild_concession') ? 0.35 : 1.0) * (works.has('guild_charter_hall') ? 0.65 : 1.0)
      for (const w of matching) {
        w.guildSentiment = clamp(w.guildSentiment - 5 * sev * mult, 0, 100)
        if (!edicts.has('guild_concession') && !w.onStrike && w.guildSentiment < 42 && nextRand(state) < 0.38 * sev) {
          w.onStrike = true
          tickEvents.push({ type: 'ward_strike', wardId: w.id, tick: state.tick })
        }
      }
      state.cityStability = clamp(state.cityStability - 1.2 * sev * mult, 0, 100)
    } else if (c.type === 'river_flood') {
      const mult = works.has('river_levee') ? 0.3 : 1.0
      for (const w of state.wards) {
        if (!w.waterfront && !c.districts.includes(w.district)) continue
        const wardens = Object.values(w.wardens).reduce((a, b) => a + b, 0)
        const wMult = mult * Math.max(0.55, 1 - wardens * 0.15)
        w.grain = clamp(w.grain - 5 * sev * wMult, 0, 100)
        w.plagueRisk = clamp(w.plagueRisk + 5 * sev * wMult, 0, 100)
        w.unrest = clamp(w.unrest + 4 * sev * wMult, 0, 100)
      }
      state.cityStability = clamp(state.cityStability - 1.6 * sev * mult, 0, 100)
    } else if (c.type === 'plague_outbreak') {
      const mult =
        (edicts.has('quarantine_charter') ? 0.45 : 1.0) *
        (works.has('quarantine_lazaretto') ? 0.6 : 1.0)
      for (const w of matching) {
        w.plagueRisk = clamp(w.plagueRisk + 7 * sev * mult, 0, 100)
      }
      state.cityStability = clamp(state.cityStability - 1.5 * sev * mult, 0, 100)
    } else if (c.type === 'border_siege') {
      const mult = works.has('citadel_bastion') ? 0.35 : 1.0
      let perimeterWardens = 0
      for (const w of state.wards) {
        if (w.perimeter) {
          perimeterWardens += Object.values(w.wardens).reduce((a, b) => a + b, 0)
          w.unrest = clamp(w.unrest + 3 * sev * mult, 0, 100)
        }
        w.grain = clamp(w.grain - 2.5 * sev * mult, 0, 100)
      }
      const defenseFactor = Math.max(0.4, 1 - perimeterWardens * 0.08)
      state.cityStability = clamp(state.cityStability - 2.2 * sev * mult * defenseFactor, 0, 100)
    }
  }

  // 3. Ongoing edict & completed-work passives + ward simulation
  if (edicts.has('civic_amnesty')) state.cityStability = clamp(state.cityStability + 3.5, 0, 100)
  if (edicts.has('sanitation_mandate')) state.cityStability = clamp(state.cityStability + 2.0, 0, 100)
  if (state.worldEvent?.id === 'royal_envoy_inspection' && state.cityStability >= 60) {
    state.cityStability = clamp(state.cityStability + 2.0, 0, 100)
    for (const fac of Object.values(state.factions)) {
      fac.reputation = clamp((fac.reputation ?? 55) + 2, 0, 100)
    }
  }

  const plagueSpreadTargets = []
  const riotSpreadTargets = []
  let totalUnrest = 0
  let starvingWards = 0
  let epidemicWards = 0
  let strikeWards = 0

  for (const w of state.wards) {
    // Steward decay
    for (const fid of Object.keys(w.stewards)) {
      if (w.stewards[fid] > 0) w.stewards[fid] -= 1
    }

    const totalWardens = Object.values(w.wardens).reduce((a, b) => a + b, 0)

    // Grain balance
    let grainDelta = -1.6
    if (edicts.has('grain_rationing')) grainDelta += w.grain < 45 ? 5 : 1.5
    if (works.has('granary_vaults')) grainDelta += 3
    if (works.has('aqueduct_repair')) grainDelta += 2
    w.grain = clamp(w.grain + grainDelta, 0, 100)

    // Plague balance & neighbor contagion
    let plagueDelta = w.grain < 25 ? 4 : -0.6
    if (edicts.has('quarantine_charter') && w.plagueRisk >= 35) plagueDelta -= 8
    if (edicts.has('sanitation_mandate')) plagueDelta -= 8
    if (works.has('quarantine_lazaretto')) plagueDelta -= 4
    if (works.has('aqueduct_repair')) plagueDelta -= 3
    w.plagueRisk = clamp(w.plagueRisk + plagueDelta, 0, 100)

    if (w.plagueRisk >= 60) {
      epidemicWards++
      const spreadChance = edicts.has('quarantine_charter') ? 0.14 : 0.45
      for (const nid of w.neighbors) {
        if (nextRand(state) < spreadChance) plagueSpreadTargets.push(nid)
      }
    }

    // Guild sentiment & strikes
    if (edicts.has('guild_concession')) w.guildSentiment = clamp(w.guildSentiment + 8, 0, 100)
    if (edicts.has('watch_curfew')) w.guildSentiment = clamp(w.guildSentiment - 3, 0, 100)
    if (w.onStrike) {
      strikeWards++
      w.unrest = clamp(w.unrest + 3, 0, 100)
      if (w.guildSentiment >= 64) w.onStrike = false
    } else if (!edicts.has('guild_concession') && w.guildSentiment < 26 && nextRand(state) < 0.25) {
      w.onStrike = true
      strikeWards++
      tickEvents.push({ type: 'spontaneous_strike', wardId: w.id, tick: state.tick })
    }

    // Unrest balance
    let unrestDelta = -totalWardens * 2.5
    if (w.grain < 30) {
      starvingWards++
      unrestDelta += w.grain < 15 ? 8 : 4.5
    }
    if (w.plagueRisk >= 55) unrestDelta += 4.5
    if (edicts.has('civic_amnesty') && w.unrest > 25) unrestDelta -= 7
    if (edicts.has('watch_curfew') && totalWardens > 0) unrestDelta -= 10
    w.unrest = clamp(w.unrest + unrestDelta, 0, 100)

    if (w.unrest >= 75) {
      if (!edicts.has('watch_curfew')) {
        for (const nid of w.neighbors) {
          if (nextRand(state) < 0.35) riotSpreadTargets.push(nid)
        }
      }
      if (w.controller) {
        w.loyalty[w.controller] = clamp(w.loyalty[w.controller] - 5, 0, 100)
      }
      tickEvents.push({ type: 'ward_riot', wardId: w.id, unrest: Math.round(w.unrest), tick: state.tick })
    }

    totalUnrest += w.unrest
  }

  for (const nid of plagueSpreadTargets) {
    const nb = state.wards.find((x) => x.id === nid)
    if (nb) nb.plagueRisk = clamp(nb.plagueRisk + 7, 0, 100)
  }
  for (const nid of riotSpreadTargets) {
    const nb = state.wards.find((x) => x.id === nid)
    if (nb) nb.unrest = clamp(nb.unrest + 6, 0, 100)
  }

  // 4. Civic stability update & collapse check
  const avgUnrest = totalUnrest / state.wards.length
  let stabDelta = 1.6
  if (avgUnrest > 42) stabDelta -= (avgUnrest - 42) * 0.14
  if (avgUnrest < 26) stabDelta += 1.0
  stabDelta -= starvingWards * 0.85
  stabDelta -= epidemicWards * 0.95
  stabDelta -= strikeWards * 0.65
  state.cityStability = clamp(state.cityStability + stabDelta, 0, 100)

  if (state.cityStability <= state.collapseThreshold) {
    state.lowStabilityStreak += 1
    tickEvents.push({
      type: 'collapse_warning',
      cityStability: Math.round(state.cityStability),
      threshold: state.collapseThreshold,
      streak: state.lowStabilityStreak,
      tick: state.tick,
    })
  } else {
    state.lowStabilityStreak = 0
  }

  if (state.cityStability <= 0 || state.lowStabilityStreak >= 2) {
    state.collapsed = true
    state.collapseTick = state.tick
    state.done = true
    tickEvents.push({
      type: 'civic_collapse',
      cityStability: Math.round(state.cityStability),
      tick: state.tick,
    })
  }

  // 5. Faction income, seat-tick accrual & Council Assembly Votes (if city still stands)
  const { seats, totalSeats } = computeCouncilSeats(state)

  if (!state.collapsed) {
    for (const [fid, f] of Object.entries(state.factions)) {
      let taxIncome = 9 // base stipend
      let grainIncome = 4
      for (const w of state.wards) {
        if (w.controller !== fid) continue
        let wTax = w.taxYield
        if (w.onStrike) wTax *= 0.15
        if (w.unrest > 60) wTax *= 0.65
        if (w.plagueRisk > 60) wTax *= 0.7
        if (edicts.has('quarantine_charter')) wTax *= 0.9
        if (edicts.has('guild_concession')) wTax *= 0.88
        if (works.has('guild_charter_hall')) wTax *= 1.2
        if (fid === 'merchant_senate' && (w.district === 'harbor' || w.district === 'market')) wTax *= 1.15
        if (edicts.has('harbor_tariff') && (w.district === 'harbor' || w.district === 'market')) wTax *= 1.35
        if (works.has('market_exchange') && (w.district === 'harbor' || w.district === 'market' || w.district === 'core')) wTax *= 1.25
        taxIncome += wTax
        if (w.grain >= 45) grainIncome += 1.5
      }
      f.treasury = clamp(f.treasury + Math.round(taxIncome), 0, 500)
      f.grain = clamp(f.grain + Math.round(grainIncome), 0, 250)
      f.influence = clamp(f.influence + 6 + Math.round((seats[fid] || 0) * 1.1) + (f.legitimacy >= 60 ? 2 : 0), 0, 200)
      f.stats.seatTicks += seats[fid] || 0
    }

    // Scheduled Council Assembly Vote!
    if (state.tick % state.voteInterval === 0) {
      const voteEvent = resolveCouncilVote(state, seats, totalSeats)
      if (voteEvent) tickEvents.push(voteEvent)
    }

    // Expire old edicts, offers, coalitions
    state.activeEdicts = state.activeEdicts.filter((e) => e.expiresTick >= state.tick)
    state.pendingOffers = state.pendingOffers.filter((o) => o.expiresTick >= state.tick)
    for (const [key, c] of Object.entries(state.coalitions)) {
      if (c.expiresTick < state.tick) {
        delete state.coalitions[key]
        tickEvents.push({ type: 'coalition_expired', a: c.a, b: c.b, tick: state.tick })
      }
    }

    // Update & trigger cascading emergent world events
    if (state.worldEvent) {
      if (state.tick > state.worldEvent.endTick) {
        const ended = state.worldEvent
        state.worldEventHistory.push({ ...ended, endedTick: state.tick })
        state.worldEvent = null
        tickEvents.push({ type: 'world_event_ended', eventId: ended.id, title: ended.title, tick: state.tick })
      } else {
        state.worldEvent.ticksRemaining = Math.max(1, state.worldEvent.endTick - state.tick + 1)
      }
    }
    if (!state.worldEvent && Array.isArray(state.scheduledWorldEvents)) {
      const due = state.scheduledWorldEvents.find((e) => !e.triggered && state.tick >= e.tick)
      if (due) {
        due.triggered = true
        triggerCivicWorldEvent(state, due.eventId, tickEvents)
      }
    }

    if (state.tick >= state.maxTicks) {
      state.done = true
    }
  }

  for (const ev of tickEvents) state.publicEvents.push(ev)
  if (state.publicEvents.length > 80) state.publicEvents = state.publicEvents.slice(-80)

  return { tickEvents, done: state.done }
}

function resolveCouncilVote(state, seats, totalSeats) {
  // Build connected voting blocs from active coalitions
  const factionIds = Object.keys(state.factions)
  const visited = new Set()
  const blocs = []

  for (const fid of factionIds) {
    if (visited.has(fid)) continue
    const members = []
    const queue = [fid]
    visited.add(fid)
    while (queue.length) {
      const cur = queue.shift()
      members.push(cur)
      for (const p of getCoalitionPartners(state, cur)) {
        if (!visited.has(p)) {
          visited.add(p)
          queue.push(p)
        }
      }
    }
    const blocSeats = members.reduce((acc, m) => acc + (seats[m] || 0), 0)
    const blocLegit = members.reduce((acc, m) => acc + state.factions[m].legitimacy, 0) / members.length
    blocs.push({ members, blocSeats, blocLegit })
  }

  blocs.sort((a, b) => b.blocSeats - a.blocSeats || b.blocLegit - a.blocLegit)
  const winner = blocs[0]
  if (!winner || winner.blocSeats <= 0) return null

  const isCoalition = winner.members.length > 1
  const majority = winner.blocSeats >= Math.ceil(totalSeats / 2)
  const poolPoints = (majority ? 16 : 11) + (isCoalition ? 4 : 0)

  const avgRep =
    winner.members.reduce((acc, m) => acc + (state.factions[m].reputation ?? 55), 0) / winner.members.length
  const trustBonus = isCoalition && avgRep >= 68 ? 2 : 0

  for (const m of winner.members) {
    const f = state.factions[m]
    const share = winner.blocSeats > 0 ? Math.max(0.35, (seats[m] || 1) / winner.blocSeats) : 1 / winner.members.length
    f.stats.assemblyWins += 1
    f.stats.coalitionVotePoints += Number((poolPoints * share + (isCoalition ? 3 + trustBonus : 0)).toFixed(2))
    f.treasury = clamp(f.treasury + (isCoalition ? 10 : 12), 0, 500)
    f.influence = clamp(f.influence + (m === 'reform_assembly' ? 9 : 6), 0, 200)
    f.legitimacy = clamp(f.legitimacy + 3, 0, 100)
  }
  state.cityStability = clamp(state.cityStability + (majority ? 2.5 : 1.0), 0, 100)

  const record = {
    type: 'council_vote',
    tick: state.tick,
    winningBloc: winner.members,
    blocSeats: winner.blocSeats,
    totalSeats,
    isCoalition,
    majority,
  }
  state.voteHistory.push(record)
  return record
}

// ============================================================================
// 5. scoreWorld(state)
// ============================================================================

function evaluateAgendaBonus(state, fid) {
  const f = state.factions[fid]
  const owned = state.wards.filter((w) => w.controller === fid)

  if (f.agendaId === 'trade_dominance') {
    const tradeOwned = owned.filter((w) => w.district === 'harbor' || w.district === 'market' || w.district === 'core').length
    if (tradeOwned >= 3 || (tradeOwned >= 2 && f.treasury >= 80)) return 18
    if (tradeOwned >= 1) return 7
    return 0
  }
  if (f.agendaId === 'guild_hegemony') {
    const guildOwned = owned.filter((w) => w.district === 'industrial' || w.district === 'market').length
    const avgGuild = owned.length ? owned.reduce((s, w) => s + w.guildSentiment, 0) / owned.length : 0
    if (guildOwned >= 2 && avgGuild >= 60) return 18
    if (guildOwned >= 1 && avgGuild >= 50) return 8
    return 0
  }
  if (f.agendaId === 'fortress_order') {
    const milOwned = owned.filter((w) => w.district === 'military' || w.district === 'core').length
    const avgUnrest = owned.length ? owned.reduce((s, w) => s + w.unrest, 0) / owned.length : 100
    if (milOwned >= 2 && avgUnrest <= 30) return 18
    if (milOwned >= 1 && avgUnrest <= 38) return 8
    return 0
  }
  if (f.agendaId === 'coalition_tribune') {
    const hasCoalition = getCoalitionPartners(state, fid).length > 0
    if ((f.stats.assemblyWins >= 2 || hasCoalition) && f.stats.worksBacked >= 2) return 18
    if (f.stats.assemblyWins >= 1 || f.stats.worksBacked >= 1) return 8
    return 0
  }
  if (f.agendaId === 'sanctuary_patron') {
    const avgPlague = state.wards.reduce((s, w) => s + w.plagueRisk, 0) / state.wards.length
    const hasSacred = owned.some((w) => w.district === 'sacred' || w.district === 'academic')
    if ((avgPlague <= 35 || f.stats.reliefCount >= 4) && hasSacred) return 18
    if (f.stats.reliefCount >= 2 || hasSacred) return 8
    return 0
  }
  return 0
}

function scoreFaction(state, fid, seats, totalSeats) {
  const f = state.factions[fid]
  const currentSeats = seats[fid] || 0
  const seatScore = currentSeats * 6.5 + (f.stats.seatTicks / Math.max(1, state.maxTicks)) * 4.5
  const assemblyScore = f.stats.coalitionVotePoints + f.stats.edictsPassed * 4.5
  const worksScore = f.stats.worksPoints
  const stewardshipScore =
    f.stats.stabilitySaved * 1.45 +
    f.stats.auditsSucceeded * 7 +
    (state.cityStability - state.collapseThreshold) * 0.35
  const agendaBonus = evaluateAgendaBonus(state, fid)
  const secretAgendaEval = evaluateCivicSecretAgenda(state, fid)
  const secretAgendaBonus = secretAgendaEval.bonus
  const legitimacyScore = f.legitimacy * 0.22
  const reputationScore = Number((((f.reputation ?? 55) - 50) * 0.2).toFixed(2))
  const synergyScore = Number((f.stats.synergyPoints || 0).toFixed(2))

  let total =
    seatScore +
    assemblyScore +
    worksScore +
    stewardshipScore +
    agendaBonus +
    secretAgendaBonus +
    legitimacyScore +
    reputationScore +
    synergyScore

  if (state.collapsed) {
    // Everyone loses if the city collapses!
    total = Number((total * 0.2 - 65).toFixed(2))
  } else {
    total = Number(total.toFixed(2))
  }

  return {
    factionId: fid,
    name: f.name,
    score: total,
    seats: currentSeats,
    totalSeats,
    collapsed: state.collapsed,
    reputation: Math.round(f.reputation ?? 55),
    secretAgendaCompleted: secretAgendaEval.completed,
    breakdown: {
      seatScore: Number(seatScore.toFixed(2)),
      assemblyScore: Number(assemblyScore.toFixed(2)),
      worksScore: Number(worksScore.toFixed(2)),
      stewardshipScore: Number(stewardshipScore.toFixed(2)),
      agendaBonus,
      secretAgendaBonus,
      legitimacyScore: Number(legitimacyScore.toFixed(2)),
      reputationScore,
      synergyScore,
    },
  }
}

export function scoreWorld(state) {
  const { seats, totalSeats } = computeCouncilSeats(state)
  const standings = Object.keys(state.factions)
    .map((fid) => scoreFaction(state, fid, seats, totalSeats))
    .sort((a, b) => b.score - a.score || b.seats - a.seats || a.factionId.localeCompare(b.factionId))
    .map((entry, idx) => ({ ...entry, rank: idx + 1 }))

  if (state.collapsed) {
    return {
      standings,
      winnerId: null,
      collapsed: true,
      summary: `CIVIC COLLAPSE at tick ${state.collapseTick} (stability ${Math.round(state.cityStability)} <= ${state.collapseThreshold}): the city-state fell and all factions lost.`,
    }
  }

  const top = standings[0]
  const completedWorks = state.publicWorks.filter((p) => p.completed).length
  return {
    standings,
    winnerId: top?.factionId ?? null,
    collapsed: false,
    summary: `${top?.name} won ${state.title} with ${top?.score} pts (${top?.seats}/${totalSeats} seats, city stability ${Math.round(state.cityStability)}, ${completedWorks}/${state.publicWorks.length} works completed, ${state.voteHistory.length} council votes).`,
  }
}

// ============================================================================
// 6. baselineCodebase(worldSpec, factionId, style)
// ============================================================================

const STRONG_DOCTRINE = `
// Civic Chronicle Doctrine — Coalition Winning-Set / Pivot-Vote Arithmetic & 2-Step Stability Derivative ODE Forecasting
const actions: ActionProposal[] = [];
const res = ctx.resources || {};
const ex = ctx.extra || {};
const nodes = ctx.nodes || [];
const enemies = ctx.visibleEnemies || [];
const allies = ctx.visibleAllies || [];
const works = ex.publicWorks || [];
const crises = ex.activeCrises || [];
const activeEdicts = new Set((ex.activeEdicts || []).map((e: any) => e.id));
const offers = ex.incomingOffers || [];
const stability = Number(ex.cityStability ?? 65);
const collapseAt = Number(ex.collapseThreshold ?? 20);
const mySeats = Number(ex.mySeats ?? 0);
const totalSeats = Number(ex.totalSeats ?? 16);
let treasury = Number(res.treasury ?? 0);
let grain = Number(res.grain ?? 0);
let influence = Number(res.influence ?? 0);
let wardens = Number(res.wardenReserve ?? 0);
const fid = ctx.factionId;

const parl = ex.parliament || ex.api?.parliament || {};
const cm = ex.contagionMatrix || ex.api?.contagionMatrix || {};
const stabDeriv = cm.stabilityDerivative || {
  dStabilityDt: 0,
  d2StabilityDt2: 0,
  projectedStability1Tick: stability,
  projectedStability2Tick: stability,
};
const cmWards: Record<string, any> = cm.wards || {};
const adjRates: Record<string, Record<string, any>> = cm.adjacencyRates || {};
const edictElasticity: Record<string, any> = parl.voteElasticityByEdict || {};
const pivotInfo = parl.pivotSwingThreshold || { myBlocSeats: mySeats, leadingBlocSeats: mySeats, pivotPartners: [] };
const parlFactions: Record<string, any> = parl.factions || {};

ctx.state.lastOfferTick = ctx.state.lastOfferTick ?? -10;
ctx.state.lastAuditTick = ctx.state.lastAuditTick ?? -10;

// 1. Coalition Winning-Set & Pivot-Vote Calculator
// Enumerate candidate non-allied factions to find the exact minimal winning pivot partner maximizing
// (clearsMajority / beatsLeader) + Banzhaf power synergy without over-empowering the runaway leader.
const majorityQuota = Number(parl.majorityThreshold ?? Math.ceil(totalSeats / 2));
const myBlocSeats = Number(pivotInfo.myBlocSeats ?? mySeats);
const leadingSeats = Number(pivotInfo.leadingBlocSeats ?? mySeats);

function scorePivotPartner(candId: string): number {
  const pf = parlFactions[candId];
  const pSeats = pf ? Number(pf.currentSeats || 0) : 0;
  const combined = myBlocSeats + pSeats;
  const clearsMaj = combined >= majorityQuota ? 30 : 0;
  const beatsLead = combined > leadingSeats ? 24 : 0;
  const clearsEdict = combined >= Number(parl.edictMajorityThreshold ?? 3) ? 10 : 0;
  const banzhaf = pf ? Number(pf.banzhafPowerIndex || 0) * 18 : 0;
  // Prefer minimal winning sets (avoid handing excess margin to an already dominant rival)
  const excessPenalty = combined > majorityQuota + 3 ? (combined - majorityQuota - 3) * 2.5 : 0;
  return clearsMaj + beatsLead + clearsEdict + banzhaf + pSeats * 2 - excessPenalty;
}

const partnerCandidate = [...enemies]
  .sort((a: any, b: any) => scorePivotPartner(b.id) - scorePivotPartner(a.id))[0] || null;
const leaderEnemy = [...enemies]
  .sort((a: any, b: any) => (b.publicSeats + (parlFactions[b.id]?.banzhafPowerIndex || 0) * 10) - (a.publicSeats + (parlFactions[a.id]?.banzhafPowerIndex || 0) * 10))[0] || null;

// 2. 2-Step Stability Derivative & Contagion-Flux Intervention Forecaster
// For every ward, compute 2-step projected grain/plague/unrest trajectory and outgoing contagion flux
// across contagionMatrix.adjacencyRates to find the ward whose intervention maximizes dStability/dt rescue!
const projectedStab2 = Number(stabDeriv.projectedStability2Tick ?? stability);
const dStabDt = Number(stabDeriv.dStabilityDt ?? 0);

let bestReliefWard: any = null;
let bestReliefItem = 'grain';
let bestReliefGain = -1;
let worstUnrest: any = null;
let bestSwing: any = null;
let bestStrikeWard: any = null;
let bestWardenWard: any = null;

for (const w of nodes) {
  const cw = cmWards[w.id] || {};
  const dG = Number(cw.dGrainDt ?? -1.6);
  const dP = Number(cw.dPlagueDt ?? 0);
  const dU = Number(cw.dUnrestDt ?? 0);
  const g2 = Math.max(0, Math.min(100, w.grain + 2 * dG));
  const p2 = Math.max(0, Math.min(100, w.plagueRisk + 2 * dP));
  const u2 = Math.max(0, Math.min(100, w.unrest + 2 * dU));

  // Sum outgoing contagion transfer to neighbors from adjacencyRates
  let plagueFlux = 0;
  let riotFlux = 0;
  const row = adjRates[w.id] || {};
  for (const edge of Object.values(row)) {
    plagueFlux += Number((edge as any).expectedPlagueTransfer || 0);
    riotFlux += Number((edge as any).expectedUnrestTransfer || 0);
  }

  // Marginal 2-step stability rescue value of grain vs medicine relief on this ward
  const famineRisk2 = (g2 < 30 ? 22 : g2 < 42 ? 10 : 0) + (w.grain < 30 ? 18 : 0) + Math.max(0, -dG) * 2.2;
  const plagueRisk2 = (p2 >= 60 ? 24 : p2 >= 48 ? 11 : 0) + plagueFlux * 1.4 + Math.max(0, dP) * 2.0;
  const reliefGain = Math.max(famineRisk2, plagueRisk2) + (w.controller === fid ? 4 : 0) + w.seats * 1.2;
  if (reliefGain > bestReliefGain) {
    bestReliefGain = reliefGain;
    bestReliefWard = w;
    bestReliefItem = plagueRisk2 > famineRisk2 ? 'medicine' : 'grain';
  }

  const unrestScore2 = u2 + riotFlux * 1.5 + (w.onStrike ? 16 : 0);
  if (!worstUnrest || unrestScore2 > worstUnrest._u2) {
    worstUnrest = { ...w, _u2: unrestScore2, _uProj: u2 };
  }

  // Seat-swing value weighted by seats needed for Council majority!
  const ownL = Number(w.ownLoyalty ?? 0);
  const ownedByMe = w.controller === fid;
  const pivotSeatBonus = Number(pivotInfo.seatsNeededForMajority ?? 0) > 0 && !ownedByMe ? w.seats * 4 : 0;
  const swingVal = w.seats * 14 + pivotSeatBonus + (ownedByMe ? (ownL < 48 ? 6 : -12) : 16) - u2 * 0.14 + (w.intel === 'exact' ? 3 : 0);
  if (!bestSwing || swingVal > bestSwing._s) bestSwing = { ...w, _s: swingVal };

  if (!w.onStrike && w.controller && w.controller !== fid && w.controller !== 'unknown' && !allies.some((a: any) => a.id === w.controller)) {
    const sVal = w.seats * 10 + (60 - w.guildSentiment);
    if (!bestStrikeWard || sVal > bestStrikeWard._s) bestStrikeWard = { ...w, _s: sVal };
  }

  const wNeed = (w.controller === fid ? 12 : 4) + (w.perimeter ? 8 : 0) + u2 * 0.32 + riotFlux * 0.8 - (w.ownWardens || 0) * 18;
  if (!bestWardenWard || wNeed > bestWardenWard._s) bestWardenWard = { ...w, _s: wNeed };
}

// 3. Edict Elasticity-per-Influence Optimizer over parliament.voteElasticityByEdict
function pickOptimalEdict(): { id: string; infCost: number; treasCost: number } | null {
  const crisisTypes = new Set(crises.map((c: any) => c.type));
  const strikeCount = nodes.filter((w: any) => w.onStrike).length;
  const starvingSoon = Number(cm.famineElasticity?.projectedStarvingNextTick ?? 0);
  const epidemicDrag = Number(stabDeriv.epidemicDrag ?? 0);
  const unrestDrag = Number(stabDeriv.unrestDrag ?? 0);

  let bestId = '';
  let bestRatio = 0;
  let bestInf = 0;
  let bestTr = 0;

  for (const [eid, el] of Object.entries(edictElasticity)) {
    const e: any = el;
    if (!e || e.active || activeEdicts.has(eid) || eid === 'emergency_levy') continue;
    const effInf = Number(e.myEffectiveInfluenceCost ?? 17);
    const tCost = Number(e.treasuryCost ?? 10);
    if (influence < effInf || treasury < tCost) continue;

    let value = Number(e.stabilityPerTick || 0) * Number(e.duration || 4) * 2.2;
    for (const ct of e.crisisSynergyTypes || []) {
      if (crisisTypes.has(ct)) value += 16;
    }
    if (starvingSoon > 0 && Number(e.grainDeltaPerTick || 0) > 0) value += starvingSoon * 5.5;
    if (epidemicDrag > 0 && Number(e.plagueDeltaPerTick || 0) < 0) value += epidemicDrag * 7.0;
    if (unrestDrag > 0 && Number(e.unrestDeltaPerTick || 0) < 0) value += unrestDrag * 5.0;
    if (strikeCount > 0 && e.clearsStrikes) value += strikeCount * 9.0;
    if (eid === 'harbor_tariff' && fid === 'merchant_senate' && dStabDt >= 0) value += 10;
    if (eid === 'watch_curfew' && fid === 'iron_watch') value += 8;

    const ratio = value / Math.max(6, effInf + tCost * 0.35);
    if (ratio > bestRatio) {
      bestRatio = ratio;
      bestId = eid;
      bestInf = effInf;
      bestTr = tCost;
    }
  }
  return bestId && bestRatio >= 0.9 ? { id: bestId, infCost: bestInf, treasCost: bestTr } : null;
}

const openWorks = works.filter((p: any) => !p.completed).sort((a: any, b: any) => (b.progress / b.cost) - (a.progress / a.cost));
const topWork = openWorks[0] || null;

// 4. Delegate crisis/governance triage to Steward using 2-step ODE forecast evidence
const urgentCrisis =
  projectedStab2 <= collapseAt + 14 ||
  dStabDt <= -2.2 ||
  stability < collapseAt + 22 ||
  crises.length > 0 ||
  bestReliefGain >= 20;

const stewardMode = await ctx.delegate(
  'steward',
  'Choose primary civic governance priority this tick',
  ['fund_relief', 'build_works', 'quell_unrest', 'deploy_wardens'],
  {
    stability,
    dStabDt,
    projectedStab2,
    collapseAt,
    crises: crises.map((c: any) => c.type),
    bestReliefWard: bestReliefWard?.id,
    topWork: topWork?.id,
  }
);

// 5. Delegate political & coalition move to Whip or Orator using parliament pivot arithmetic
const politicalRole = offers.length > 0 || Number(parl.ticksToVote ?? 4) <= 2 ? 'orator' : 'whip';
const polMode = await ctx.delegate(
  politicalRole,
  'Choose primary political maneuver for Council advantage',
  ['form_coalition', 'pass_edict', 'campaign_swing', 'audit_rival', 'call_strike'],
  {
    mySeats,
    myBlocSeats,
    majorityQuota,
    seatsNeededForMajority: pivotInfo.seatsNeededForMajority ?? 0,
    incomingOffers: offers.length,
    allies: allies.length,
    leaderSeats: leaderEnemy?.publicSeats ?? 0,
    stability,
  }
);

const used = new Set<string>();
function pushAct(type: string, params: Record<string, any>) {
  if (actions.length >= 3) return false;
  actions.push(ctx.act(type, params));
  return true;
}

// Preemptive ODE Collapse Override: intervene whenever 2-step projected stability approaches collapseThreshold!
if (stability <= collapseAt + 15 || projectedStab2 <= collapseAt + 10) {
  if (bestReliefWard && bestReliefGain >= 10 && (treasury >= 10 || grain >= 8)) {
    if (pushAct('fund_relief', { target: bestReliefWard.id, item: bestReliefItem })) {
      treasury = Math.max(0, treasury - 10);
      grain = Math.max(0, grain - 6);
      used.add('relief');
    }
  }
  const rescueEdict = pickOptimalEdict();
  if (rescueEdict && actions.length < 3) {
    if (pushAct('pass_edict', { item: rescueEdict.id })) {
      influence -= rescueEdict.infCost;
      treasury -= rescueEdict.treasCost;
      used.add('edict');
    }
  }
}

// Accept incoming coalition offer if it improves our parliamentary winning-set standing
if (offers.length > 0 && allies.length < 2 && actions.length < 3) {
  const bestOffer = [...offers].sort((a: any, b: any) => scorePivotPartner(b.from) - scorePivotPartner(a.from))[0];
  if (bestOffer && pushAct('form_coalition', { target: bestOffer.from, item: bestOffer.pactType || 'voting_bloc' })) {
    used.add('coalition');
  }
}

// Execute Steward's delegated governance priority
if (stewardMode === 'fund_relief' && !used.has('relief') && bestReliefWard) {
  if ((treasury >= 10 || grain >= 8) && pushAct('fund_relief', { target: bestReliefWard.id, item: bestReliefItem })) {
    treasury = Math.max(0, treasury - 10);
    grain = Math.max(0, grain - 6);
    used.add('relief');
  }
} else if (stewardMode === 'build_works' && topWork && treasury >= 16) {
  const amt = Math.min(22, Math.max(12, Math.floor(treasury * 0.4)));
  if (pushAct('build_works', { target: topWork.id, amount: amt })) {
    treasury -= amt;
    used.add('works');
  }
} else if (stewardMode === 'quell_unrest' && worstUnrest && worstUnrest._uProj >= 32 && treasury >= 8 && influence >= 4) {
  if (pushAct('quell_unrest', { target: worstUnrest.id })) {
    treasury -= 8;
    influence -= 4;
    used.add('quell');
  }
} else if (stewardMode === 'deploy_wardens' && bestWardenWard && (wardens > 0 || treasury >= 14)) {
  if (pushAct('deploy_wardens', { target: bestWardenWard.id })) {
    if (wardens > 0) wardens -= 1;
    else treasury -= 14;
    used.add('wardens');
  }
}

// Execute Whip/Orator's delegated political maneuver
if (polMode === 'form_coalition' && !used.has('coalition') && allies.length === 0 && partnerCandidate && ctx.tick - ctx.state.lastOfferTick >= 3) {
  if (pushAct('form_coalition', { target: partnerCandidate.id, item: 'voting_bloc', message: 'Our combined seats form a winning Assembly bloc; ratify before quorum.' })) {
    ctx.state.lastOfferTick = ctx.tick;
    used.add('coalition');
  }
} else if (polMode === 'pass_edict' && !used.has('edict')) {
  const optEdict = pickOptimalEdict();
  if (optEdict && pushAct('pass_edict', { item: optEdict.id })) {
    influence -= optEdict.infCost;
    treasury -= optEdict.treasCost;
    used.add('edict');
  }
} else if (polMode === 'audit_rival' && leaderEnemy && influence >= 10 && treasury >= 6 && ctx.tick - ctx.state.lastAuditTick >= 3) {
  if (pushAct('audit_rival', { target: leaderEnemy.id })) {
    influence -= 10;
    treasury -= 6;
    ctx.state.lastAuditTick = ctx.tick;
    used.add('audit');
  }
} else if (polMode === 'call_strike' && projectedStab2 > collapseAt + 22 && bestStrikeWard && influence >= 10) {
  if (pushAct('call_strike', { target: bestStrikeWard.id })) {
    influence -= 10;
    used.add('strike');
  }
} else if (polMode === 'campaign_swing' && bestSwing && treasury >= 10 && influence >= 4) {
  const amt = treasury >= 34 && influence >= 12 ? 2 : 1;
  if (pushAct('campaign', { target: bestSwing.id, amount: amt })) {
    treasury -= 10 * amt;
    influence -= 4 * amt;
    used.add('campaign');
  }
}

// Fill remaining action slots with highest-value ODE relief, public works, swing seats, or pivot coalition
if (actions.length < 3 && urgentCrisis && !used.has('relief') && bestReliefWard && bestReliefGain >= 12 && (treasury >= 10 || grain >= 8)) {
  if (pushAct('fund_relief', { target: bestReliefWard.id, item: bestReliefItem })) {
    treasury = Math.max(0, treasury - 10);
    grain = Math.max(0, grain - 6);
    used.add('relief');
  }
}
if (actions.length < 3 && !used.has('works') && topWork && (treasury >= 22 || (ex.worldEvent?.id === 'royal_envoy_inspection' && treasury >= 14))) {
  const amt = Math.min(22, Math.max(12, Math.floor(treasury * 0.45)));
  if (amt >= 10 && pushAct('build_works', { target: topWork.id, amount: amt })) {
    treasury -= amt;
    used.add('works');
  }
}
if (actions.length < 3 && !used.has('campaign') && bestSwing && treasury >= 10 && influence >= 4) {
  if (pushAct('campaign', { target: bestSwing.id, amount: 1 })) {
    treasury -= 10;
    influence -= 4;
    used.add('campaign');
  }
}
if (actions.length < 3 && !used.has('quell') && worstUnrest && worstUnrest._uProj >= 44 && treasury >= 8 && influence >= 4) {
  if (pushAct('quell_unrest', { target: worstUnrest.id })) {
    treasury -= 8;
    influence -= 4;
    used.add('quell');
  }
}
if (actions.length < 3 && !used.has('wardens') && bestWardenWard && wardens > 0) {
  if (pushAct('deploy_wardens', { target: bestWardenWard.id })) {
    wardens -= 1;
    used.add('wardens');
  }
}
if (actions.length < 3 && !used.has('coalition') && allies.length === 0 && partnerCandidate && (Number(parl.ticksToVote ?? 4) <= 2 || ctx.tick % 4 === 1)) {
  pushAct('form_coalition', { target: partnerCandidate.id, item: 'voting_bloc' });
  ctx.state.lastOfferTick = ctx.tick;
}

if (allies.length > 0 && ctx.tick % 4 === 3) {
  actions.push(ctx.send(allies[0].id, 'Hold our coalition bloc for the upcoming Council Assembly vote.', 'diplomacy'));
}

return actions;
`

const WEAK_BASELINE_DOCTRINE = `
const actions: ActionProposal[] = [];
const nodes = ctx.nodes || [];
const res = ctx.resources || {};
const choice = await ctx.delegate(
  'whip',
  'Pick a casual political move for this turn',
  ['campaign_local', 'hold_patrol', 'send_rumor'],
  { tick: ctx.tick }
);
const firstWard = nodes[ctx.tick % Math.max(1, nodes.length)];
if (choice === 'campaign_local' && firstWard && (res.treasury ?? 0) >= 10 && (res.influence ?? 0) >= 4) {
  actions.push(ctx.act('campaign', { target: firstWard.id, amount: 1 }));
} else if (choice === 'hold_patrol' && firstWard && (res.wardenReserve ?? 0) > 0) {
  actions.push(ctx.act('deploy_wardens', { target: firstWard.id }));
} else if (firstWard && (res.treasury ?? 0) >= 10 && (res.influence ?? 0) >= 4) {
  actions.push(ctx.act('campaign', { target: firstWard.id, amount: 1 }));
}
return actions;
`

const STYLE_DIRECTIVES = {
  weak_baseline: {
    whip:
      'Consider many possible historical precedents and ponder all districts at length without rushing to any single commitment, perhaps hold_patrol or maybe send_rumor or wait for future assemblies while deliberating over minor procedural bylaws and ceremonial precedence across every quarter of the city-state until consensus emerges organically over many seasons of reflection and debate among minor aldermen and clerks.',
    steward:
      'Observe grain ledgers passively and avoid hasty interventions unless every district petitions the council in triplicate with sealed charters.',
    orator:
      'Deliver long ceremonial speeches and avoid binding coalition pledges until every ward has been surveyed twice.',
  },
  balanced: {
    steward: 'Prioritize fund_relief during famine or plague, prefer build_works when city stability is steady, use quell_unrest for riots.',
    whip: 'Prioritize campaign_swing and pass_edict for steady Council control; prefer form_coalition when below majority. Avoid call_strike.',
    orator: 'Always prefer form_coalition before Council votes; prioritize pass_edict for civic consensus and stability.',
  },
  populist: {
    steward: 'Always prioritize fund_relief to feed citizens and calm unrest; prefer build_works for public halls. Avoid deploy_wardens.',
    whip: 'Prioritize campaign_swing in populous wards and pass_edict for guild concessions; use call_strike only against dominant rivals.',
    orator: 'Always prioritize form_coalition with sympathetic blocs and focus campaign_swing on contested wards.',
  },
  technocrat: {
    steward: 'Always prioritize build_works to finish civic infrastructure; prefer fund_relief when plague or famine rises.',
    whip: 'Prioritize pass_edict for sanitation or rationing and prefer audit_rival against the seat leader. Avoid call_strike.',
    orator: 'Prioritize form_coalition for assembly majorities and focus pass_edict on structural reforms.',
  },
  authoritarian: {
    steward: 'Always prioritize deploy_wardens on perimeter and core wards; prefer quell_unrest to crush riots and strikes.',
    whip: 'Prioritize campaign_swing and pass_edict for watch curfews; prefer audit_rival over concessions. Avoid call_strike.',
    orator: 'Prefer form_coalition only for quorum leverage; always prioritize pass_edict and campaign_swing.',
  },
}

const STYLE_STRATEGIES = {
  weak_baseline:
    '# Weak Baseline Playbook\nCampaign passively in rotating wards without crisis triage, public works investment, or coalition coordination.',
  balanced:
    '# Balanced Statecraft Playbook\nGuard civic stability above collapse threshold, invest steadily in high-impact Public Works, expand into high-seat swing wards, and ratify coalitions ahead of Council Assembly votes.',
  populist:
    '# Populist Syndicate Playbook\nWin street legitimacy via grain/medical relief, guild concessions, and swing-ward campaigns while pressuring entrenched rivals.',
  technocrat:
    '# Technocratic Assembly Playbook\nComplete transformative Public Works early, pass systemic edicts, audit leading rivals for corruption, and lock in Assembly coalitions.',
  authoritarian:
    '# Authoritarian Citadel Playbook\nFortify strategic wards with Wardens, suppress riots and strikes decisively, and command Council quorum through disciplined order.',
}

export function baselineCodebase(worldSpec, factionId, style = 'balanced') {
  const chosenStyle = STYLE_DIRECTIVES[style] ? style : 'balanced'
  const isWeak = chosenStyle === 'weak_baseline'
  return {
    doctrine: isWeak ? WEAK_BASELINE_DOCTRINE : STRONG_DOCTRINE,
    directives: { ...STYLE_DIRECTIVES[chosenStyle] },
    strategy: `${STYLE_STRATEGIES[chosenStyle]}\n\nWorld: ${worldSpec?.title || 'Civic Chronicle'} | Faction: ${factionId}`,
  }
}
