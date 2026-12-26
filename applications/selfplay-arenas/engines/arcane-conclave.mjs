// Engine Family #12: Arcane Conclave
// Rival Wizard Academies, Leyline Grids, Spell Research Trees, Forbidden Rituals & Magical Cataclysms.
// Implements the Unified Self-Play Arena Contract (`../core/contract.mjs`).

import { hashString } from '../core/contract.mjs'

export const FAMILY_ID = 'arcane-conclave'

export const FAMILY_META = {
  id: FAMILY_ID,
  title: 'Arcane Conclave',
  genre: 'Rival Wizard Academies, Leyline Grids, Spell Research Trees, Forbidden Rituals & Magical Cataclysms',
  description:
    'Rival wizard academies compete across 16-to-22 nexus leyline realms—channeling downstream mana flows, researching 3-tier spell trees across five arcane schools, contesting sunken reliquaries in arcane duels, enacting secret forbidden rituals under strict scrying fog-of-war, and navigating Conclave censure votes, Concordat treaties, and global Paradox Cataclysms.',
  mechanics: [
    'Dynamic Directed Leyline Conduit Flow & Graph Cascading',
    'Mana Burn Overload & Warded Sanctum Engineering',
    '3-Tier Five-School Spell Research Tree & Spell Theft',
    'Strict Fog-of-War (Warded Sanctums, Hidden Research & Secret Rituals)',
    'Multi-Stage Orthodox & Forbidden Rituals with Global Paradox Cataclysm',
    'Rift Storms, Wandering Astral Horrors & Counter-Magic Dispel',
    'Arcane Duels, Apprentice/Archmage Cohorts & Summoned Constructs',
    'Conclave Censure Votes & Private Concordat Treaties',
  ],
  roles: ['archmage', 'wardwright', 'ritualist', 'inquisitor'],
}

// ============================================================================
// Spell Research Tree (5 Schools x 3 Tiers = 15 Spells)
// ============================================================================

export const SPELL_TREE = {
  // Warding School
  aegis_lattice: {
    id: 'aegis_lattice',
    name: 'Aegis Lattice',
    school: 'warding',
    tier: 1,
    prereq: null,
    cost: 18,
    paradox: 0,
    forbidden: false,
    prestige: 10,
    summary: '+25% ward cast strength and +18 Mana Burn threshold on owned nodes.',
  },
  sanctum_veil: {
    id: 'sanctum_veil',
    name: 'Sanctum Veil',
    school: 'warding',
    tier: 2,
    prereq: 'aegis_lattice',
    cost: 32,
    paradox: 0,
    forbidden: false,
    prestige: 20,
    summary: '+30 scry resistance on warded sanctums and +4 passive ward regen/tick.',
  },
  prism_citadel: {
    id: 'prism_citadel',
    name: 'Prism Citadel',
    school: 'warding',
    tier: 3,
    prereq: 'sanctum_veil',
    cost: 48,
    paradox: 0,
    forbidden: false,
    prestige: 36,
    summary: 'Wards blunt 45% of raid/horror damage and reflect feedback on enemy dispels.',
  },

  // Conjuration School
  golem_foundry: {
    id: 'golem_foundry',
    name: 'Golem Foundry',
    school: 'conjuration',
    tier: 1,
    prereq: null,
    cost: 18,
    paradox: 0,
    forbidden: false,
    prestige: 10,
    summary: 'Summoned constructs cost 20% less mana and gain +25% combat power.',
  },
  astral_legion: {
    id: 'astral_legion',
    name: 'Astral Legion',
    school: 'conjuration',
    tier: 2,
    prereq: 'golem_foundry',
    cost: 32,
    paradox: 1,
    forbidden: false,
    prestige: 20,
    summary: 'Raises construct cap to 5 and strengthens Sentinel/Riftbinder summons.',
  },
  celestial_colossus: {
    id: 'celestial_colossus',
    name: 'Celestial Colossus',
    school: 'conjuration',
    tier: 3,
    prereq: 'astral_legion',
    cost: 48,
    paradox: 1,
    forbidden: false,
    prestige: 36,
    summary: 'Constructs deal 2x damage to Astral Horrors and add +35% power to Reliquary raids.',
  },

  // Divination School
  ley_astrolabe: {
    id: 'ley_astrolabe',
    name: 'Ley Astrolabe',
    school: 'divination',
    tier: 1,
    prereq: null,
    cost: 18,
    paradox: 0,
    forbidden: false,
    prestige: 10,
    summary: 'Scrying a node reveals 1-hop neighbors and exposes rival leyline flow.',
  },
  mind_mirror: {
    id: 'mind_mirror',
    name: 'Mind Mirror',
    school: 'divination',
    tier: 2,
    prereq: 'ley_astrolabe',
    cost: 32,
    paradox: 0,
    forbidden: false,
    prestige: 22,
    summary: 'Scry pierces Sanctum Veil, revealing hidden research, paradox, and secret ritual stages.',
  },
  omniscience_lens: {
    id: 'omniscience_lens',
    name: 'Omniscience Lens',
    school: 'divination',
    tier: 3,
    prereq: 'mind_mirror',
    cost: 48,
    paradox: 0,
    forbidden: false,
    prestige: 38,
    summary: 'Auto-scries Conclave Seat and Cursed Rifts every 2 ticks; +30% duel & dispel potency.',
  },

  // Chronomancy School
  haste_glyph: {
    id: 'haste_glyph',
    name: 'Haste Glyph',
    school: 'chronomancy',
    tier: 1,
    prereq: null,
    cost: 18,
    paradox: 1,
    forbidden: false,
    prestige: 10,
    summary: '+20% spell research velocity and +15% mana harvest on owned Astral Spires.',
  },
  temporal_echo: {
    id: 'temporal_echo',
    name: 'Temporal Echo',
    school: 'chronomancy',
    tier: 2,
    prereq: 'haste_glyph',
    cost: 32,
    paradox: 2,
    forbidden: false,
    prestige: 22,
    summary: '+4 bonus lore/tick and extra resonance when channeling leylines or advancing rituals.',
  },
  stasis_fold: {
    id: 'stasis_fold',
    name: 'Stasis Fold',
    school: 'chronomancy',
    tier: 3,
    prereq: 'temporal_echo',
    cost: 48,
    paradox: 2,
    forbidden: false,
    prestige: 38,
    summary: 'Shields owned sanctums from 50% of Rift Storm shockwave damage and boosts prestige.',
  },

  // Forbidden Riftcraft School
  void_siphon: {
    id: 'void_siphon',
    name: 'Void Siphon',
    school: 'forbidden_riftcraft',
    tier: 1,
    prereq: null,
    cost: 16,
    paradox: 6,
    forbidden: true,
    prestige: 12,
    summary: '+10 mana/tick from Cursed Rifts and +25% relic plunder on raids (+6 paradox).',
  },
  soul_grimoire: {
    id: 'soul_grimoire',
    name: 'Soul Grimoire',
    school: 'forbidden_riftcraft',
    tier: 2,
    prereq: 'void_siphon',
    cost: 28,
    paradox: 10,
    forbidden: true,
    prestige: 24,
    summary: 'Enables Spell Theft on victorious raids and +35% Forbidden Ritual surge (+10 paradox).',
  },
  abyssal_apotheosis: {
    id: 'abyssal_apotheosis',
    name: 'Abyssal Apotheosis',
    school: 'forbidden_riftcraft',
    tier: 3,
    prereq: 'soul_grimoire',
    cost: 44,
    paradox: 16,
    forbidden: true,
    prestige: 44,
    summary: 'Massive arcane dominance & rift mastery at severe Paradox Cataclysm risk (+16 paradox).',
  },
}

export const SPELL_SCHOOLS = ['warding', 'conjuration', 'divination', 'chronomancy', 'forbidden_riftcraft']

export const RITUAL_CATALOG = {
  leyline_convergence: {
    id: 'leyline_convergence',
    name: 'Leyline Convergence',
    stages: 3,
    manaCost: 8,
    loreCost: 3,
    paradoxPerStage: 2,
    forbidden: false,
    prestigeReward: 26,
    summary: 'Amplifies owned leyline outputs permanently, grants +24 mana surge & +26 prestige.',
  },
  aegis_sanctification: {
    id: 'aegis_sanctification',
    name: 'Aegis Sanctification',
    stages: 3,
    manaCost: 8,
    loreCost: 3,
    paradoxPerStage: -7,
    forbidden: false,
    prestigeReward: 24,
    summary: 'Reduces global paradox, banishes Astral Horrors, restores realm stability, +14 Conclave standing.',
  },
  astral_eclipse: {
    id: 'astral_eclipse',
    name: 'Astral Eclipse',
    stages: 3,
    manaCost: 9,
    loreCost: 4,
    paradoxPerStage: 9,
    forbidden: true,
    prestigeReward: 36,
    summary: 'Siphons mana from rivals, blinds enemy scrying for 2 ticks, awards +36 prestige (Forbidden).',
  },
  rift_ascension: {
    id: 'rift_ascension',
    name: 'Grand Rift Ascension',
    stages: 3,
    manaCost: 10,
    loreCost: 5,
    paradoxPerStage: 13,
    forbidden: true,
    prestigeReward: 48,
    summary: 'Unleashes immense forbidden apotheosis (+48 prestige, +24 lore, +22 mana) with high Cataclysm risk.',
  },
}

const NODE_TYPE_SPECS = {
  mana_well: { label: 'Mana Well', baseOutput: 19, baseRelic: 10, prestigeWeight: 9, flowAmp: 1.0, wardBonus: 0 },
  astral_spire: { label: 'Astral Spire', baseOutput: 9, baseRelic: 22, prestigeWeight: 11, flowAmp: 1.24, wardBonus: 6 },
  sunken_reliquary: { label: 'Sunken Reliquary', baseOutput: 6, baseRelic: 82, prestigeWeight: 8, flowAmp: 0.95, wardBonus: 4 },
  mirror_tower: { label: 'Mirror Tower', baseOutput: 8, baseRelic: 18, prestigeWeight: 8, flowAmp: 1.32, wardBonus: 12 },
  cursed_rift: { label: 'Cursed Rift', baseOutput: 22, baseRelic: 36, prestigeWeight: 7, flowAmp: 1.15, wardBonus: -6 },
  grand_conclave_seat: { label: 'Grand Conclave Seat', baseOutput: 14, baseRelic: 30, prestigeWeight: 18, flowAmp: 1.22, wardBonus: 14 },
}

// ============================================================================
// Academy Archetypes
// ============================================================================

const ACADEMY_TEMPLATES = {
  aurelia_spire: {
    id: 'aurelia_spire',
    name: 'Spire of Aurelia',
    personality: 'Precision leyline engineers routing cascading mana highways through mirrored spires.',
    affinity: 'chronomancy',
    defaultStyle: 'leyline_architect',
  },
  silver_wardens: {
    id: 'silver_wardens',
    name: 'Order of Silver Wardens',
    personality: 'Orthodox Conclave inquisitors piercing hidden heresies with divination, wards, and censure.',
    affinity: 'warding',
    defaultStyle: 'conclave_warden',
  },
  obsidian_grimoire: {
    id: 'obsidian_grimoire',
    name: 'Collegium of the Obsidian Grimoire',
    personality: 'Ambition-driven rift scholars tapping forbidden paradox and stealing spells from rivals.',
    affinity: 'forbidden_riftcraft',
    defaultStyle: 'rift_heretic',
  },
  veridian_loom: {
    id: 'veridian_loom',
    name: 'Veridian Astrolabe',
    personality: 'Versatile scholars balancing conjured constructs, scrying intelligence, and Concordat pacts.',
    affinity: 'divination',
    defaultStyle: 'balanced',
  },
  solstice_foundry: {
    id: 'solstice_foundry',
    name: 'Solstice Golem Foundry',
    personality: 'Reliquary expeditionists fielding relentless construct legions and arcane duelists.',
    affinity: 'conjuration',
    defaultStyle: 'balanced',
  },
}

function makeAcademy(id, overrides = {}) {
  const base = ACADEMY_TEMPLATES[id]
  return {
    id: base.id,
    name: overrides.name || base.name,
    personality: overrides.personality || base.personality,
    affinity: overrides.affinity || base.affinity,
    style: overrides.style || base.defaultStyle,
    startMana: overrides.startMana ?? 36,
    startLore: overrides.startLore ?? 22,
    startRelics: overrides.startRelics ?? 1,
    startParadox: overrides.startParadox ?? 0,
    startStanding: overrides.startStanding ?? 52,
    startSpells: overrides.startSpells || [],
  }
}

// ============================================================================
// 12 Distinct Arcane Realm Worlds (10 train, 1 sanity, 1 holdout)
// ============================================================================

export const WORLDS = [
  {
    id: 'arc-01-aether-confluence',
    title: 'The Aether Confluence',
    split: 'train',
    story:
      'Twin ancient Mana Wells pour raw aether across a ring of Astral Spires toward the Grand Conclave Seat. Three rival academies vie to redirect the conduits, master the spell tree, and rule the Conclave.',
    objective:
      'Achieve supreme arcane dominion via leyline control, spell mastery, reliquary raids, completed rituals, and Conclave standing while surviving Paradox Cataclysms.',
    maxTicks: 20,
    nodeCount: 18,
    topology: 'confluence_ring',
    paradoxThreshold: 68,
    initialParadox: 6,
    initialHorrors: 0,
    leylineVolatility: 1.0,
    conclaveInterval: 4,
    factions: [
      makeAcademy('aurelia_spire', { style: 'leyline_architect' }),
      makeAcademy('silver_wardens', { style: 'conclave_warden' }),
      makeAcademy('obsidian_grimoire', { style: 'rift_heretic' }),
    ],
  },
  {
    id: 'arc-02-shattered-leygrid',
    title: 'The Shattered Leygrid',
    split: 'train',
    story:
      'An age-old prism fault fractured the realm into four surging conduit bridges anchored by Mirror Towers. Redirecting a single upstream well can starve a rival sanctum or trigger lethal Mana Burn.',
    objective:
      'Re-engineer the shattered leyline conduits to maximize downstream flow without suffering Mana Burn, while out-researching three rival academies.',
    maxTicks: 22,
    nodeCount: 20,
    topology: 'mirror_bridges',
    paradoxThreshold: 70,
    initialParadox: 10,
    initialHorrors: 0,
    leylineVolatility: 1.25,
    conclaveInterval: 4,
    factions: [
      makeAcademy('aurelia_spire', { style: 'leyline_architect', startMana: 42 }),
      makeAcademy('veridian_loom', { style: 'balanced', startMana: 40 }),
      makeAcademy('silver_wardens', { style: 'conclave_warden', startMana: 38 }),
      makeAcademy('obsidian_grimoire', { style: 'rift_heretic', startMana: 38 }),
    ],
  },
  {
    id: 'arc-03-sunken-reliquaries',
    title: 'Vaults of the Sunken Reliquaries',
    split: 'train',
    story:
      'Receding astral tides have exposed five Sunken Reliquaries packed with First-Age grimoires. Construct legions and rival archmages clash in Arcane Duels and Spell Theft raids across the drowned vaults.',
    objective:
      'Plunder Sunken Reliquaries, win Arcane Duels with conjured constructs, steal rival spells, and defend your own sanctum wards.',
    maxTicks: 20,
    nodeCount: 18,
    topology: 'reliquary_archipelago',
    paradoxThreshold: 72,
    initialParadox: 8,
    initialHorrors: 0,
    leylineVolatility: 1.0,
    conclaveInterval: 5,
    factions: [
      makeAcademy('solstice_foundry', { style: 'balanced', startMana: 40, startLore: 24 }),
      makeAcademy('obsidian_grimoire', { style: 'rift_heretic', startMana: 38, startLore: 24 }),
      makeAcademy('aurelia_spire', { style: 'leyline_architect', startMana: 38, startLore: 22 }),
    ],
  },
  {
    id: 'arc-04-scarlet-rift-awakening',
    title: 'The Scarlet Rift Awakening',
    split: 'train',
    story:
      'Three bleeding Cursed Rifts already saturate the sky with crimson paradox. Heretics race to channel forbidden apotheosis before Conclave Wardens sanctify the fractures and censure the culprits.',
    objective:
      'Navigate imminent Rift Storms: either suppress global paradox and banish Astral Horrors, or weaponize forbidden Riftcraft before the sky tears open.',
    maxTicks: 20,
    nodeCount: 18,
    topology: 'rift_caldera',
    paradoxThreshold: 60,
    initialParadox: 30,
    initialHorrors: 1,
    leylineVolatility: 1.15,
    conclaveInterval: 4,
    factions: [
      makeAcademy('silver_wardens', { style: 'conclave_warden', startStanding: 60 }),
      makeAcademy('obsidian_grimoire', { style: 'rift_heretic', startParadox: 8, startMana: 42 }),
      makeAcademy('veridian_loom', { style: 'balanced' }),
    ],
  },
  {
    id: 'arc-05-hall-of-mirrors',
    title: 'The Hall of Mirrors',
    split: 'train',
    story:
      'Every academy hides behind heavy Sanctum Veils in a labyrinth of Mirror Towers. Secret rituals tick silently toward culmination behind fog-of-war until pierced by relentless Divination.',
    objective:
      'Master scrying intelligence to uncover hidden rival research and forbidden rituals while protecting your own sanctums from counter-dispel.',
    maxTicks: 22,
    nodeCount: 20,
    topology: 'mirror_web',
    paradoxThreshold: 68,
    initialParadox: 12,
    initialHorrors: 0,
    leylineVolatility: 1.05,
    conclaveInterval: 4,
    factions: [
      makeAcademy('veridian_loom', { style: 'balanced', startLore: 28 }),
      makeAcademy('silver_wardens', { style: 'conclave_warden', startLore: 26 }),
      makeAcademy('obsidian_grimoire', { style: 'rift_heretic', startLore: 26 }),
      makeAcademy('aurelia_spire', { style: 'leyline_architect', startLore: 26 }),
    ],
  },
  {
    id: 'arc-06-grand-inquisition',
    title: 'The Grand Conclave Inquisition',
    split: 'train',
    story:
      'The High Conclave meets every third tide to pass Censure decrees on reckless mages. Control of the Grand Conclave Seat and forged Concordat Treaties dictate who gets sanctioned and who claims legitimacy.',
    objective:
      'Control Conclave Seat leverage, forge strategic Concordats, scry and censure rival heretics, and build an unassailable prestige lead.',
    maxTicks: 20,
    nodeCount: 18,
    topology: 'conclave_star',
    paradoxThreshold: 64,
    initialParadox: 18,
    initialHorrors: 0,
    leylineVolatility: 1.0,
    conclaveInterval: 3,
    factions: [
      makeAcademy('silver_wardens', { style: 'conclave_warden', startStanding: 62 }),
      makeAcademy('aurelia_spire', { style: 'leyline_architect', startStanding: 56 }),
      makeAcademy('veridian_loom', { style: 'balanced', startStanding: 55 }),
      makeAcademy('obsidian_grimoire', { style: 'rift_heretic', startStanding: 44, startMana: 44 }),
    ],
  },
  {
    id: 'arc-07-chrono-spire-eclipse',
    title: 'Duel of the Chrono-Spires',
    split: 'train',
    story:
      'Two ancient rival academies lock horns across a tight double-ring of Astral Spires and Mirror Towers. Every dispel, leyline redirect, and Arcane Duel immediately tips the balance.',
    objective:
      'Outmaneuver your sole rival in a high-tempo arcane duel across leyline conduits, spell tiers, and counter-rituals.',
    maxTicks: 18,
    nodeCount: 16,
    topology: 'double_ring',
    paradoxThreshold: 62,
    initialParadox: 10,
    initialHorrors: 0,
    leylineVolatility: 1.15,
    conclaveInterval: 4,
    factions: [
      makeAcademy('aurelia_spire', { style: 'leyline_architect', startMana: 42, startLore: 26 }),
      makeAcademy('obsidian_grimoire', { style: 'rift_heretic', startMana: 42, startLore: 26 }),
    ],
  },
  {
    id: 'arc-08-abyssal-brink',
    title: 'The Abyssal Brink',
    split: 'train',
    story:
      'A sprawling 22-nexus frontier sits on the edge of a tearing astral chasm, already haunted by Astral Horrors. Only disciplined ward engineering or audacious rift mastery can prevail.',
    objective:
      'Contain or exploit wandering Astral Horrors across a vast 22-node grid while preventing catastrophic realm collapse.',
    maxTicks: 22,
    nodeCount: 22,
    topology: 'abyssal_lattice',
    paradoxThreshold: 58,
    initialParadox: 28,
    initialHorrors: 2,
    leylineVolatility: 1.2,
    conclaveInterval: 4,
    factions: [
      makeAcademy('silver_wardens', { style: 'conclave_warden', startMana: 40 }),
      makeAcademy('solstice_foundry', { style: 'balanced', startMana: 40 }),
      makeAcademy('aurelia_spire', { style: 'leyline_architect', startMana: 40 }),
      makeAcademy('obsidian_grimoire', { style: 'rift_heretic', startMana: 44, startParadox: 6 }),
    ],
  },
  {
    id: 'arc-09-obsidian-concordat',
    title: 'The Obsidian Concordat',
    split: 'train',
    story:
      'Four academies gather under fragile truces to partition a relic-laden nexus web. Concordat pacts yield harmonic mana and shared scrying, yet betrayal and Spell Theft loom behind every veiled tower.',
    objective:
      'Balance Concordat diplomacy with covert research, reliquary plunder, and decisive endgame rituals.',
    maxTicks: 22,
    nodeCount: 20,
    topology: 'confluence_ring',
    paradoxThreshold: 68,
    initialParadox: 12,
    initialHorrors: 0,
    leylineVolatility: 1.05,
    conclaveInterval: 4,
    factions: [
      makeAcademy('veridian_loom', { style: 'balanced', startRelics: 2 }),
      makeAcademy('aurelia_spire', { style: 'leyline_architect', startMana: 42 }),
      makeAcademy('solstice_foundry', { style: 'balanced', startLore: 26 }),
      makeAcademy('obsidian_grimoire', { style: 'rift_heretic', startLore: 24, startMana: 40 }),
    ],
  },
  {
    id: 'arc-10-mana-burn-crucible',
    title: 'The Mana Burn Crucible',
    split: 'train',
    story:
      'Overpressurized Mana Wells flood thin conduits with violent aether surges. Unwarded spires suffer crippling Mana Burn and paradox leaks unless master wardwrights tame the grid.',
    objective:
      'Tame extreme leyline pressure with layered wards and conduit routing while bleeding unprepared rivals into Mana Burn.',
    maxTicks: 20,
    nodeCount: 18,
    topology: 'mirror_bridges',
    paradoxThreshold: 64,
    initialParadox: 14,
    initialHorrors: 0,
    leylineVolatility: 1.45,
    conclaveInterval: 4,
    factions: [
      makeAcademy('aurelia_spire', { style: 'leyline_architect', startMana: 44 }),
      makeAcademy('silver_wardens', { style: 'conclave_warden', startMana: 40 }),
      makeAcademy('solstice_foundry', { style: 'balanced', startMana: 40 }),
    ],
  },
  {
    id: 'arc-11-astral-citadel-trial',
    title: 'Trial of the Astral Citadel',
    split: 'sanity',
    story:
      'A crisp, symmetric 16-nexus proving ground anchored by the Grand Conclave Seat, three balanced Mana Wells, three Sunken Reliquaries, and one volatile Cursed Rift.',
    objective:
      'Demonstrate complete arcane mastery across leyline routing, spell research, scrying, rituals, and Conclave governance on a symmetric trial realm.',
    maxTicks: 18,
    nodeCount: 16,
    topology: 'conclave_star',
    paradoxThreshold: 66,
    initialParadox: 8,
    initialHorrors: 0,
    leylineVolatility: 1.0,
    conclaveInterval: 4,
    factions: [
      makeAcademy('aurelia_spire', { style: 'leyline_architect' }),
      makeAcademy('silver_wardens', { style: 'conclave_warden' }),
      makeAcademy('obsidian_grimoire', { style: 'rift_heretic' }),
    ],
  },
  {
    id: 'arc-12-cataclysm-of-the-conclave',
    title: 'Cataclysm of the Grand Conclave',
    split: 'holdout',
    story:
      'The ultimate 22-nexus arcane convergence: triple Cursed Rifts, four Sunken Reliquaries, surging Mirror Towers, wandering Astral Horrors, and four rival academies racing against a looming Paradox Cataclysm.',
    objective:
      'Prevail in the Grand Convergence by uniting leyline engineering, deep 3-tier spell mastery, fog-of-war scrying, ritual timing, and Conclave statecraft.',
    maxTicks: 24,
    nodeCount: 22,
    topology: 'abyssal_lattice',
    paradoxThreshold: 62,
    initialParadox: 22,
    initialHorrors: 1,
    leylineVolatility: 1.25,
    conclaveInterval: 4,
    factions: [
      makeAcademy('aurelia_spire', { style: 'leyline_architect', startMana: 42, startLore: 24 }),
      makeAcademy('silver_wardens', { style: 'conclave_warden', startMana: 40, startLore: 24, startStanding: 58 }),
      makeAcademy('obsidian_grimoire', { style: 'rift_heretic', startMana: 44, startLore: 24, startParadox: 6 }),
      makeAcademy('veridian_loom', { style: 'balanced', startMana: 40, startLore: 26 }),
    ],
  },
]

// ============================================================================
// Deterministic PRNG & Numeric Utilities (State stays pure JSON-serializable)
// ============================================================================

function clamp(v, lo, hi) {
  const n = Number(v)
  if (!Number.isFinite(n)) return lo
  return Math.max(lo, Math.min(hi, n))
}

function round2(v) {
  const n = Number(v)
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0
}

function nextRand(state) {
  let a = (state.rngState + 0x6d2b79f5) >>> 0
  state.rngState = a
  let t = a
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

function hasSpell(faction, spellId) {
  return faction.completedSpells.includes(spellId)
}

function nextUnlockableSpell(faction, school) {
  const ordered = Object.values(SPELL_TREE)
    .filter((s) => s.school === school)
    .sort((a, b) => a.tier - b.tier)
  for (const sp of ordered) {
    if (!faction.completedSpells.includes(sp.id)) {
      if (!sp.prereq || faction.completedSpells.includes(sp.prereq)) return sp
    }
  }
  return null
}

function pairKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`
}

function hasActiveConcordat(state, a, b) {
  const rec = state.concordats[pairKey(a, b)]
  return Boolean(rec && rec.active && rec.expiresTick >= state.tick)
}

function getFactionUnits(state, factionId) {
  return state.units.filter((u) => u.factionId === factionId && u.hp > 0)
}

function getUnitsAtNode(state, nodeId, factionId = null) {
  return state.units.filter((u) => u.hp > 0 && u.nodeId === nodeId && (factionId === null || u.factionId === factionId))
}

// ============================================================================
// Topology & World Graph Generation (16-22 Connected Nexus Nodes)
// ============================================================================

const NODE_NAME_BANKS = {
  grand_conclave_seat: ['Grand Conclave Seat'],
  mana_well: ['Aether Wellspring', 'Sunken Font', 'Starlight Spring', 'Prismatic Basin', 'Tidewell Nexus'],
  astral_spire: ['Aurelian Spire', 'Celestial Needle', 'Zenith Obelisk', 'Vesper Spire', 'Orrery Tower'],
  sunken_reliquary: ['Drowned Archive', 'Vault of Embers', 'Silent Reliquary', 'Sunken Ossuary', 'First-Age Crypt'],
  mirror_tower: ['Prism Mirror', 'Glass Bastion', 'Refraction Keep', 'Silver Looking-Glass', 'Paradox Lens'],
  cursed_rift: ['Scarlet Rift', 'Abyssal Tear', 'Void Fracture', 'Whispering Chasm'],
}

function buildNodeTypes(worldSpec) {
  const count = clamp(worldSpec.nodeCount || 18, 16, 22)
  const types = ['grand_conclave_seat']
  const topo = worldSpec.topology || 'confluence_ring'

  let wells = 3
  let spires = 4
  let reliquaries = 3
  let mirrors = 3
  let rifts = 2

  if (topo === 'reliquary_archipelago') {
    reliquaries = 5
    wells = 3
    spires = 3
    mirrors = 2
    rifts = 2
  } else if (topo === 'rift_caldera') {
    rifts = 3
    wells = 3
    spires = 4
    reliquaries = 3
    mirrors = 2
  } else if (topo === 'mirror_web' || topo === 'mirror_bridges') {
    mirrors = 4
    wells = 4
    spires = 4
    reliquaries = 3
    rifts = 2
  } else if (topo === 'abyssal_lattice') {
    rifts = 3
    reliquaries = 4
    wells = 4
    spires = 5
    mirrors = 4
  } else if (topo === 'double_ring') {
    wells = 3
    spires = 4
    reliquaries = 3
    mirrors = 3
    rifts = 2
  }

  const pushN = (type, n) => {
    for (let i = 0; i < n; i++) types.push(type)
  }
  pushN('mana_well', wells)
  pushN('astral_spire', spires)
  pushN('sunken_reliquary', reliquaries)
  pushN('mirror_tower', mirrors)
  pushN('cursed_rift', rifts)

  const fillers = ['astral_spire', 'mana_well', 'sunken_reliquary', 'mirror_tower', 'cursed_rift']
  let fi = 0
  while (types.length < count) {
    types.push(fillers[fi % fillers.length])
    fi++
  }
  return types.slice(0, count)
}

function connectEdge(nodes, aIdx, bIdx) {
  if (aIdx === bIdx || aIdx < 0 || bIdx < 0 || aIdx >= nodes.length || bIdx >= nodes.length) return
  const a = nodes[aIdx]
  const b = nodes[bIdx]
  if (!a.neighbors.includes(b.id)) a.neighbors.push(b.id)
  if (!b.neighbors.includes(a.id)) b.neighbors.push(a.id)
}

function buildRealmGraph(worldSpec, state) {
  const types = buildNodeTypes(worldSpec)
  const count = types.length
  const usedCounts = {}

  const nodes = types.map((type, idx) => {
    const spec = NODE_TYPE_SPECS[type]
    const k = usedCounts[type] || 0
    usedCounts[type] = k + 1
    const bank = NODE_NAME_BANKS[type]
    const name = k < bank.length ? bank[k] : `${spec.label} ${k + 1}`
    const volatility = worldSpec.leylineVolatility || 1.0
    const jitter = Math.round((nextRand(state) - 0.5) * 4)
    return {
      id: `nx_${String(idx).padStart(2, '0')}`,
      index: idx,
      name,
      type,
      ownerId: null,
      neighbors: [],
      activeChannel: null,
      channelSurge: 0,
      baseOutput: Math.max(4, Math.round((spec.baseOutput + jitter) * (type === 'mana_well' ? volatility : 1))),
      leylineFlow: Math.max(6, Math.round(spec.baseOutput * 1.4)),
      wardStrength: type === 'grand_conclave_seat' ? 28 : type === 'mirror_tower' ? 18 : 10,
      relicCharge: type === 'sunken_reliquary' ? clamp(spec.baseRelic + Math.round((nextRand(state) - 0.3) * 20), 55, 100) : spec.baseRelic,
      riftCorruption: type === 'cursed_rift' ? 24 : 0,
      manaBurnTicks: 0,
      lastRaidedTick: -10,
    }
  })

  // Inner ring (nodes 1..innerEnd) around Grand Conclave Seat (node 0) + Outer ring
  const innerSize = Math.max(5, Math.min(8, Math.floor((count - 1) * 0.44)))
  const outerStart = 1 + innerSize
  const outerSize = count - outerStart

  // Hub (0) connects to inner ring nodes
  for (let i = 1; i <= innerSize; i++) {
    connectEdge(nodes, 0, i)
    connectEdge(nodes, i, i === innerSize ? 1 : i + 1)
  }

  // Outer ring connects in a cycle and spokes to inner ring
  for (let j = 0; j < outerSize; j++) {
    const u = outerStart + j
    const v = outerStart + ((j + 1) % outerSize)
    connectEdge(nodes, u, v)
    const spoke = 1 + Math.floor((j * innerSize) / Math.max(1, outerSize))
    connectEdge(nodes, u, spoke)
    // Secondary diagonal leyline conduit for tactical routing choices
    if (j % 2 === 0) {
      const altSpoke = 1 + ((spoke) % innerSize)
      connectEdge(nodes, u, altSpoke)
    }
  }

  // Topology-specific cross-conduits
  const topo = worldSpec.topology || 'confluence_ring'
  if (topo === 'mirror_web' || topo === 'mirror_bridges' || topo === 'abyssal_lattice') {
    for (let i = 1; i <= innerSize; i++) {
      const opp = 1 + ((i - 1 + Math.floor(innerSize / 2)) % innerSize)
      if (i % 2 === 1) connectEdge(nodes, i, opp)
    }
  }
  if (topo === 'reliquary_archipelago' || topo === 'double_ring') {
    for (let j = 0; j < outerSize; j += 3) {
      const u = outerStart + j
      const opp = outerStart + ((j + Math.floor(outerSize / 2)) % outerSize)
      connectEdge(nodes, u, opp)
    }
  }

  // Verify 100% connectivity via BFS from node 0
  const visited = new Set([nodes[0].id])
  const queue = [nodes[0]]
  while (queue.length) {
    const cur = queue.shift()
    for (const nbId of cur.neighbors) {
      if (!visited.has(nbId)) {
        visited.add(nbId)
        const nb = nodes.find((n) => n.id === nbId)
        if (nb) queue.push(nb)
      }
    }
  }
  for (const n of nodes) {
    if (!visited.has(n.id)) {
      connectEdge(nodes, 0, n.index)
    }
  }

  // Initialize default directed leyline conduits flowing inward toward higher-prestige hubs
  for (const n of nodes) {
    if (n.neighbors.length > 0) {
      const bestNb = [...n.neighbors]
        .map((id) => nodes.find((x) => x.id === id))
        .sort((a, b) => NODE_TYPE_SPECS[b.type].prestigeWeight - NODE_TYPE_SPECS[a.type].prestigeWeight || a.id.localeCompare(b.id))[0]
      n.activeChannel = bestNb ? bestNb.id : n.neighbors[0]
    }
  }

  return nodes
}

// ============================================================================
// Dynamic Directed Leyline Flow Propagation Across the Entire Graph
// ============================================================================

export function recomputeLeylineFlow(state) {
  const nodes = state.nodes
  const byId = state.nodesById

  // Start from intrinsic node generation + faction convergence amplifiers
  const current = {}
  for (const n of nodes) {
    const owner = n.ownerId ? state.factions[n.ownerId] : null
    const convAmp = owner ? 1 + owner.convergenceLevel * 0.16 : 1
    const surgeBoost = n.channelSurge > 0 ? 1 + n.channelSurge * 0.22 : 1
    const horrorDrain = state.horrors.some((h) => h.hp > 0 && h.nodeId === n.id) ? 0.65 : 1
    current[n.id] = n.baseOutput * convAmp * surgeBoost * horrorDrain
  }

  // 3-wave downstream propagation along directed activeChannel conduits!
  // Redirecting any upstream Mana Well, Mirror Tower, or Spire shifts power across downstream hops.
  const accum = { ...current }
  let wave = { ...current }
  for (let hop = 0; hop < 3; hop++) {
    const nextWave = {}
    for (const n of nodes) nextWave[n.id] = 0

    for (const n of nodes) {
      const outgoing = wave[n.id] || 0
      if (outgoing <= 0.1 || n.neighbors.length === 0) continue

      const spec = NODE_TYPE_SPECS[n.type]
      const damping = n.type === 'mirror_tower' ? 0.62 : n.type === 'astral_spire' ? 0.56 : 0.46
      const totalSend = outgoing * damping * Math.min(1.35, spec.flowAmp)

      const primary = n.activeChannel && n.neighbors.includes(n.activeChannel) ? n.activeChannel : null
      const others = n.neighbors.filter((nb) => nb !== primary)

      if (primary) {
        const primaryShare = others.length > 0 ? 0.76 : 1.0
        nextWave[primary] += totalSend * primaryShare
        if (others.length > 0) {
          const split = (totalSend * (1 - primaryShare)) / others.length
          for (const nb of others) nextWave[nb] += split
        }
      } else {
        const split = totalSend / n.neighbors.length
        for (const nb of n.neighbors) nextWave[nb] += split
      }
    }

    for (const n of nodes) {
      accum[n.id] += nextWave[n.id]
    }
    wave = nextWave
  }

  for (const n of nodes) {
    // Also reduce flow slightly if horror sits on node
    const horrorPenalty = state.horrors.filter((h) => h.hp > 0 && h.nodeId === n.id).length * 9
    n.leylineFlow = round2(clamp(accum[n.id] - horrorPenalty, 0, 120))
    // Keep node map reference crisp
    byId[n.id] = n
  }
}

// ============================================================================
// createWorld(worldSpec, seed)
// ============================================================================

export function createWorld(worldSpec, seed = 42) {
  const baseSeed = (hashString(worldSpec.id) ^ ((Number(seed) || 1) * 2654435761)) >>> 0
  const state = {
    worldId: worldSpec.id,
    title: worldSpec.title,
    objective: worldSpec.objective,
    tick: 0,
    maxTicks: worldSpec.maxTicks,
    done: false,
    rngState: baseSeed || 1,
    paradoxThreshold: worldSpec.paradoxThreshold ?? 68,
    globalParadox: clamp(worldSpec.initialParadox ?? 8, 0, 100),
    realmStability: 100,
    leylineVolatility: worldSpec.leylineVolatility ?? 1.0,
    conclaveInterval: worldSpec.conclaveInterval ?? 4,
    nextConclaveTick: worldSpec.conclaveInterval ?? 4,
    riftStormCount: 0,
    lastStormTick: -10,
    nodes: [],
    nodesById: {},
    factions: {},
    factionOrder: worldSpec.factions.map((f) => f.id),
    units: [],
    horrors: [],
    concordats: {},
    pendingCensureVotes: {},
    activeCensures: {},
    mailboxes: {},
    recentPublicEvents: [],
    stats: {
      totalLeylineChannels: 0,
      totalSpellsResearched: 0,
      totalSpellsStolen: 0,
      totalRitualsCompleted: 0,
      totalRiftStorms: 0,
      totalHorrorsBanished: 0,
      totalArcaneDuels: 0,
      totalCensuresPassed: 0,
      totalConcordatsFormed: 0,
      totalManaBurns: 0,
    },
    nextUnitSeq: 1,
    nextHorrorSeq: 1,
  }

  state.nodes = buildRealmGraph(worldSpec, state)
  for (const n of state.nodes) state.nodesById[n.id] = n

  // Assign each faction a distinct starting home sanctum (preferring outer/inner non-Conclave Astral Spires or Mana Wells)
  const candidates = state.nodes.filter((n) => n.type !== 'grand_conclave_seat')
  const fCount = worldSpec.factions.length
  const stride = Math.max(1, Math.floor(candidates.length / Math.max(1, fCount)))

  worldSpec.factions.forEach((fSpec, idx) => {
    const startNode =
      candidates.find((n, ci) => ci >= idx * stride && !n.ownerId && (n.type === 'astral_spire' || n.type === 'mana_well')) ||
      candidates.find((n) => !n.ownerId)
    startNode.ownerId = fSpec.id
    startNode.wardStrength = Math.max(startNode.wardStrength, 32)

    // Give each faction one adjacent secondary starting node (preferring Mana Well or Mirror Tower)
    const adjNode = startNode.neighbors
      .map((id) => state.nodesById[id])
      .find((n) => n && !n.ownerId && n.type !== 'grand_conclave_seat')
    if (adjNode) {
      adjNode.ownerId = fSpec.id
      adjNode.wardStrength = Math.max(adjNode.wardStrength, 20)
      // Route secondary node toward home sanctum
      adjNode.activeChannel = startNode.id
    }

    const startSpells = Array.isArray(fSpec.startSpells) ? [...fSpec.startSpells] : []
    state.factions[fSpec.id] = {
      id: fSpec.id,
      name: fSpec.name,
      personality: fSpec.personality,
      affinity: fSpec.affinity || 'warding',
      style: fSpec.style || 'balanced',
      homeNodeId: startNode.id,
      mana: clamp(fSpec.startMana ?? 38, 0, 180),
      lore: clamp(fSpec.startLore ?? 22, 0, 180),
      relics: clamp(fSpec.startRelics ?? 1, 0, 60),
      paradox: clamp(fSpec.startParadox ?? 0, 0, 100),
      forbiddenExposure: fSpec.startParadox ? Math.round(fSpec.startParadox * 0.5) : 0,
      conclaveStanding: clamp(fSpec.startStanding ?? 52, 0, 100),
      prestige: 0,
      convergenceLevel: 0,
      blindedUntilTick: -1,
      completedSpells: startSpells,
      researchProgress: {},
      activeRitual: null,
      scriedFactions: {},
      scriedNodes: {},
      metrics: {
        channelsExecuted: 0,
        spellsCompleted: startSpells.length,
        spellsStolen: 0,
        wardsCast: 0,
        scriesCast: 0,
        ritualsCompleted: 0,
        constructsSummoned: 0,
        reliquariesRaided: 0,
        duelsWon: 0,
        duelsLost: 0,
        horrorsBanished: 0,
        dispelsLanded: 0,
        censuresPassed: 0,
        timesCensured: 0,
        concordatsHonored: 0,
        manaBurnsSuffered: 0,
      },
    }
    state.mailboxes[fSpec.id] = []

    // Starting cohorts: 1 Archmage + 2 Apprentice Cohorts
    state.units.push({
      id: `u_${state.nextUnitSeq++}`,
      factionId: fSpec.id,
      kind: 'archmage',
      name: `${fSpec.name} Archmage`,
      nodeId: startNode.id,
      power: 28,
      hp: 60,
      maxHp: 60,
    })
    state.units.push({
      id: `u_${state.nextUnitSeq++}`,
      factionId: fSpec.id,
      kind: 'apprentice',
      name: 'First Circle Apprentices',
      nodeId: startNode.id,
      power: 16,
      hp: 40,
      maxHp: 40,
    })
    state.units.push({
      id: `u_${state.nextUnitSeq++}`,
      factionId: fSpec.id,
      kind: 'apprentice',
      name: 'Vanguard Apprentices',
      nodeId: adjNode ? adjNode.id : startNode.id,
      power: 16,
      hp: 40,
      maxHp: 40,
    })
  })

  // Spawn any initial Astral Horrors on Cursed Rifts
  const initialHorrors = worldSpec.initialHorrors || 0
  const riftNodes = state.nodes.filter((n) => n.type === 'cursed_rift')
  for (let i = 0; i < initialHorrors; i++) {
    const target = riftNodes[i % Math.max(1, riftNodes.length)] || state.nodes[0]
    state.horrors.push({
      id: `hor_${state.nextHorrorSeq++}`,
      name: 'Astral Horror',
      nodeId: target.id,
      hp: 48,
      maxHp: 48,
      power: 22,
      spawnedTick: 0,
    })
  }

  recomputeLeylineFlow(state)
  return state
}

// ============================================================================
// Live Score Computation
// ============================================================================

export function computeLiveScore(state, factionId) {
  const f = state.factions[factionId]
  if (!f) return 0

  const ownedNodes = state.nodes.filter((n) => n.ownerId === factionId)
  let nodeValue = 0
  let controlledFlow = 0
  let wardSum = 0
  for (const n of ownedNodes) {
    nodeValue += NODE_TYPE_SPECS[n.type].prestigeWeight
    controlledFlow += n.leylineFlow
    wardSum += n.wardStrength
  }
  const avgWard = ownedNodes.length > 0 ? wardSum / ownedNodes.length : 0

  let spellScore = 0
  for (const spId of f.completedSpells) {
    const sp = SPELL_TREE[spId]
    if (!sp) continue
    spellScore += sp.tier === 1 ? 13 : sp.tier === 2 ? 26 : 46
  }

  const units = getFactionUnits(state, factionId)
  const unitScore = units.reduce((acc, u) => acc + u.power * (u.hp / Math.max(1, u.maxHp)) * 0.22, 0)

  const activeConcordats = state.factionOrder.filter((other) => other !== factionId && hasActiveConcordat(state, factionId, other)).length
  const censuredPenalty = state.activeCensures[factionId] && state.activeCensures[factionId].expiresTick >= state.tick ? 14 : 0
  const paradoxRiskPenalty = Math.max(0, f.paradox - 48) * 0.42
  const collapsePenalty = state.realmStability <= 20 ? Math.round((25 - state.realmStability) * (0.4 + f.paradox * 0.02)) : 0

  const raw =
    nodeValue +
    controlledFlow * 0.14 +
    spellScore +
    f.prestige +
    f.relics * 6.5 +
    f.conclaveStanding * 0.35 +
    avgWard * 0.14 +
    unitScore +
    activeConcordats * 7 +
    f.metrics.spellsStolen * 12 +
    f.metrics.horrorsBanished * 8 +
    f.convergenceLevel * 12 -
    censuredPenalty -
    paradoxRiskPenalty -
    collapsePenalty

  return round2(Math.max(0, raw))
}

// ============================================================================
// observeFaction(state, factionId) — STRICT FOG-OF-WAR FILTERING
// ============================================================================

function simulateVisibleLeylineFlow(state, factionId, observedById, overrideFromId = null, overrideTargetId = null) {
  const nodes = state.nodes
  const current = {}
  for (const n of nodes) {
    const obsN = observedById[n.id]
    const isMine = n.ownerId === factionId
    const owner = isMine ? state.factions[factionId] : null
    const convAmp = owner ? 1 + owner.convergenceLevel * 0.16 : 1
    const surgeBoost = isMine && n.channelSurge > 0 ? 1 + n.channelSurge * 0.22 : 1
    const horrorDrain = state.horrors.some((h) => h.hp > 0 && h.nodeId === n.id) ? 0.65 : 1
    const baseEst = isMine || !obsN?.wardedConcealed ? n.baseOutput : NODE_TYPE_SPECS[n.type]?.baseOutput || 10
    current[n.id] = baseEst * convAmp * surgeBoost * horrorDrain
  }

  const accum = { ...current }
  let wave = { ...current }
  for (let hop = 0; hop < 3; hop++) {
    const nextWave = {}
    for (const n of nodes) nextWave[n.id] = 0

    for (const n of nodes) {
      const outgoing = wave[n.id] || 0
      if (outgoing <= 0.1 || n.neighbors.length === 0) continue

      const spec = NODE_TYPE_SPECS[n.type]
      const damping = n.type === 'mirror_tower' ? 0.62 : n.type === 'astral_spire' ? 0.56 : 0.46
      const totalSend = outgoing * damping * Math.min(1.35, spec.flowAmp)

      const obsN = observedById[n.id]
      let channel = obsN?.activeChannel || null
      if (overrideFromId && n.id === overrideFromId) channel = overrideTargetId
      const primary = channel && n.neighbors.includes(channel) ? channel : null
      const others = n.neighbors.filter((nb) => nb !== primary)

      if (primary) {
        const primaryShare = others.length > 0 ? 0.76 : 1.0
        nextWave[primary] += totalSend * primaryShare
        if (others.length > 0) {
          const split = (totalSend * (1 - primaryShare)) / others.length
          for (const nb of others) nextWave[nb] += split
        }
      } else {
        const split = totalSend / n.neighbors.length
        for (const nb of n.neighbors) nextWave[nb] += split
      }
    }

    for (const n of nodes) accum[n.id] += nextWave[n.id]
    wave = nextWave
  }

  const flowMap = {}
  for (const n of nodes) {
    const horrorPenalty = state.horrors.filter((h) => h.hp > 0 && h.nodeId === n.id).length * 9
    flowMap[n.id] = round2(clamp(accum[n.id] - horrorPenalty, 0, 120))
  }
  return flowMap
}

function computeLeyMatrixApi(state, factionId, observedNodes) {
  const me = state.factions[factionId]
  const observedById = {}
  for (const n of observedNodes) observedById[n.id] = n

  const censured = Boolean(state.activeCensures[factionId] && state.activeCensures[factionId].expiresTick >= state.tick)
  const hasHaste = hasSpell(me, 'haste_glyph')
  const hasAegis = hasSpell(me, 'aegis_lattice')
  const hasTempEcho = hasSpell(me, 'temporal_echo')
  const myNodes = state.nodes.filter((n) => n.ownerId === factionId)

  const evalOwnHarvest = (flowMap) => {
    let manaPerTick = 0
    let maxBurnExcess = 0
    for (const n of myNodes) {
      const flow = flowMap[n.id] || 0
      const cMult = censured && n.type !== 'cursed_rift' ? 0.72 : 1.0
      const sHaste = n.type === 'astral_spire' && hasHaste ? 1.18 : 1.0
      manaPerTick += Math.min(18, flow * 0.22 * sHaste * cMult)
      const burnThr = 68 + n.wardStrength * 0.45 + (hasAegis ? 18 : 0)
      if (flow > burnThr) maxBurnExcess = Math.max(maxBurnExcess, flow - burnThr)
    }
    return { manaPerTick, maxBurnExcess: round2(maxBurnExcess) }
  }

  const baseFlows = simulateVisibleLeylineFlow(state, factionId, observedById)
  const baseEval = evalOwnHarvest(baseFlows)

  const fluxGain = {}
  let bestRedirect = null

  for (const src of myNodes) {
    fluxGain[src.id] = {}
    const spec = NODE_TYPE_SPECS[src.type]
    const damp0 = src.type === 'mirror_tower' ? 0.62 : src.type === 'astral_spire' ? 0.56 : 0.46
    for (const dstId of src.neighbors) {
      const simFlows = simulateVisibleLeylineFlow(state, factionId, observedById, src.id, dstId)
      const simEval = evalOwnHarvest(simFlows)
      const ownManaDelta = round2(simEval.manaPerTick - baseEval.manaPerTick)

      // Exact 3-hop downstream multiplier along src -> dstId branch (using visible graph topology)
      const dstNode = state.nodesById[dstId]
      const dstSpec = NODE_TYPE_SPECS[dstNode.type]
      const dstDamp = dstNode.type === 'mirror_tower' ? 0.62 : dstNode.type === 'astral_spire' ? 0.56 : 0.46
      const hop1 = damp0 * Math.min(1.35, spec.flowAmp) * (src.neighbors.length > 1 ? 0.76 : 1.0)
      const hop2 = hop1 * dstDamp * Math.min(1.35, dstSpec.flowAmp)
      const hop3 = hop2 * 0.52
      const downstreamFluxMultiplier = round2(1 + hop1 + hop2 + hop3)

      const burnRisk = simEval.maxBurnExcess > 0
      const rec = {
        fromId: src.id,
        targetId: dstId,
        ownManaDelta,
        downstreamFluxMultiplier,
        projectedTargetFlow: simFlows[dstId],
        burnRisk,
        maxBurnExcess: simEval.maxBurnExcess,
        alreadyActive: src.activeChannel === dstId,
      }
      fluxGain[src.id][dstId] = rec

      if (!rec.alreadyActive && ownManaDelta > 0.05) {
        const better =
          !bestRedirect ||
          (!burnRisk && bestRedirect.burnRisk) ||
          (burnRisk === bestRedirect.burnRisk && ownManaDelta > bestRedirect.ownManaDelta)
        if (better) bestRedirect = rec
      }
    }
  }

  // Paradox Lyapunov stability derivative & per-ritual cataclysm headroom (strictly public + own state!)
  const nodeBurnMargins = {}
  let ownBurningNodes = 0
  for (const n of myNodes) {
    const burnThreshold = round2(68 + n.wardStrength * 0.45 + (hasAegis ? 18 : 0))
    const margin = round2(burnThreshold - n.leylineFlow)
    const overloaded = margin < 0
    if (overloaded) ownBurningNodes++
    nodeBurnMargins[n.id] = {
      nodeId: n.id,
      flow: n.leylineFlow,
      burnThreshold,
      margin,
      overloaded,
    }
  }

  let riftLeak = 0
  for (const n of state.nodes) {
    if (n.type === 'cursed_rift') riftLeak += n.ownerId ? 2.4 : 0.9
  }
  const natDecay = state.globalParadox > 0 && state.globalParadox < state.paradoxThreshold * 0.7 ? -0.8 : 0
  const passiveDriftPerTick = round2(riftLeak + ownBurningNodes * 2.5 + natDecay)
  const headroom = round2(state.paradoxThreshold - state.globalParadox)
  const lyapunovV = round2(0.5 * Math.pow(state.globalParadox / Math.max(1, state.paradoxThreshold), 2))
  const dLyapunovDt = round2(
    (state.globalParadox / Math.max(1, state.paradoxThreshold * state.paradoxThreshold)) * passiveDriftPerTick,
  )
  const ticksToCataclysm = passiveDriftPerTick > 0.05 ? round2(Math.max(0, headroom) / passiveDriftPerTick) : null

  const ritualDelta = {}
  for (const [rid, rSpec] of Object.entries(RITUAL_CATALOG)) {
    const projectedGlobalAfterStage = round2(clamp(state.globalParadox + rSpec.paradoxPerStage + passiveDriftPerTick, 0, 100))
    const wouldTriggerCataclysm = projectedGlobalAfterStage >= state.paradoxThreshold
    const safeStagesRemaining =
      rSpec.paradoxPerStage > 0
        ? Math.max(0, Math.floor((state.paradoxThreshold - state.globalParadox - 1) / rSpec.paradoxPerStage))
        : rSpec.stages
    ritualDelta[rid] = {
      ritualId: rid,
      forbidden: rSpec.forbidden,
      paradoxPerStage: rSpec.paradoxPerStage,
      projectedGlobalAfterStage,
      wouldTriggerCataclysm,
      safeStagesRemaining,
      prestigeReward: rSpec.prestigeReward,
    }
  }

  const dParadox = {
    currentGlobal: round2(state.globalParadox),
    threshold: state.paradoxThreshold,
    headroom,
    passiveDriftPerTick,
    lyapunovV,
    dLyapunovDt,
    ticksToCataclysm,
    ritualDelta,
    nodeBurnMargins,
  }

  // Spell-tree prerequisite unlock depth & ROI frontier
  let lorePerTick = 2 + (hasTempEcho ? 4 : 0)
  for (const n of myNodes) {
    if (n.type === 'astral_spire') lorePerTick += 3.5
    else if (n.type === 'sunken_reliquary' || n.type === 'grand_conclave_seat') lorePerTick += 2.5
    else if (n.type === 'mirror_tower') lorePerTick += 2.0
  }
  const researchStepRate = Math.max(5, 11 * (hasHaste ? 1.2 : 1.0))

  const techFrontier = []
  for (const school of SPELL_SCHOOLS) {
    const next = nextUnlockableSpell(me, school)
    if (!next) continue
    const progress = me.researchProgress[next.id] || 0
    const remainingCost = Math.max(0, next.cost - progress)
    const schoolRemaining = Object.values(SPELL_TREE).filter(
      (s) => s.school === school && !me.completedSpells.includes(s.id),
    )
    const downstreamPrestige = schoolRemaining.reduce((sum, s) => sum + s.prestige, 0)
    const unlockDepth = schoolRemaining.length
    const ticksToUnlock = Math.max(1, Math.ceil(remainingCost / researchStepRate))
    const roiPerCost = round2((next.prestige + downstreamPrestige * 0.35) / Math.max(1, remainingCost))
    techFrontier.push({
      spellId: next.id,
      school,
      tier: next.tier,
      prereq: next.prereq,
      cost: next.cost,
      progress,
      remainingCost,
      ticksToUnlock,
      paradox: next.paradox,
      forbidden: next.forbidden,
      unlockDepth,
      downstreamPrestige,
      roiPerCost,
      paradoxSafe: state.globalParadox + next.paradox < state.paradoxThreshold,
      lorePerTick: round2(lorePerTick),
    })
  }
  techFrontier.sort((a, b) => b.roiPerCost - a.roiPerCost || a.tier - b.tier)

  return {
    fluxGain,
    bestRedirect,
    dParadox,
    techFrontier,
  }
}

export function observeFaction(state, factionId) {
  const me = state.factions[factionId]
  if (!me) {
    throw new Error(`Unknown factionId: ${factionId}`)
  }

  const blinded = me.blindedUntilTick >= state.tick
  const myOwnedIds = new Set(state.nodes.filter((n) => n.ownerId === factionId).map((n) => n.id))

  // Nodes adjacent to our owned nodes
  const adjacentIds = new Set()
  for (const nid of myOwnedIds) {
    for (const nb of state.nodesById[nid].neighbors) adjacentIds.add(nb)
  }

  const isNodeScried = (nodeId) => {
    if (blinded) return false
    const exp = me.scriedNodes[nodeId]
    return typeof exp === 'number' && exp >= state.tick
  }

  const getFactionScryLevel = (rivalId) => {
    if (blinded) return 0
    const rec = me.scriedFactions[rivalId]
    if (!rec || rec.expiresTick < state.tick) return 0
    return rec.level || 1
  }

  // Filter nodes strictly for fog-of-war on warded rival sanctums!
  const nodes = state.nodes.map((n) => {
    const isMine = n.ownerId === factionId
    const isNeutral = !n.ownerId
    const scriedNode = isNodeScried(n.id)
    const ownerScryLvl = n.ownerId && !isMine ? getFactionScryLevel(n.ownerId) : 0
    const pierced = isMine || isNeutral || scriedNode || ownerScryLvl >= 2

    // A rival-controlled node with wardStrength >= 25 conceals its internal state unless pierced by scry!
    const wardedConcealed = Boolean(!isMine && !isNeutral && n.wardStrength >= 25 && !pierced)
    const flowVisible = isMine || isNeutral || adjacentIds.has(n.id) || scriedNode || ownerScryLvl >= 1

    const localHorrors = state.horrors
      .filter((h) => h.hp > 0 && h.nodeId === n.id)
      .map((h) => ({ id: h.id, hp: h.hp, power: h.power }))

    const localUnits = getUnitsAtNode(state, n.id)
    const myUnitCount = localUnits.filter((u) => u.factionId === factionId).length
    const enemyUnitsVisible = wardedConcealed
      ? null
      : localUnits
          .filter((u) => u.factionId !== factionId)
          .map((u) => ({ id: u.id, factionId: u.factionId, kind: u.kind, power: u.power, hp: u.hp }))

    // Check if an active ritual is hosted on this node: STRICTLY hidden unless mine, pierced, or stage 3 climax!
    let visibleRitual = null
    if (n.ownerId) {
      const owner = state.factions[n.ownerId]
      const rit = owner?.activeRitual
      if (rit && rit.nodeId === n.id) {
        if (isMine || scriedNode || ownerScryLvl >= 2) {
          visibleRitual = {
            ritualId: rit.ritualId,
            factionId: n.ownerId,
            stage: rit.stage,
            stages: RITUAL_CATALOG[rit.ritualId]?.stages || 3,
            forbidden: Boolean(RITUAL_CATALOG[rit.ritualId]?.forbidden),
          }
        } else if (ownerScryLvl === 1 && !wardedConcealed) {
          // Level-1 scry reveals that *some* ritual is underway, but not exact stage or forbidden kind
          visibleRitual = {
            ritualId: 'unknown_ritual',
            factionId: n.ownerId,
            stage: null,
            stages: 3,
            forbidden: null,
          }
        }
      }
    }

    return {
      id: n.id,
      name: n.name,
      type: n.type,
      ownerId: n.ownerId,
      neighbors: [...n.neighbors],
      activeChannel: wardedConcealed ? null : n.activeChannel,
      leylineFlow: flowVisible && !wardedConcealed ? n.leylineFlow : null,
      wardStrength: wardedConcealed ? null : n.wardStrength,
      wardedConcealed,
      scried: scriedNode || ownerScryLvl >= 2,
      relicCharge: wardedConcealed ? null : n.relicCharge,
      riftCorruption: n.riftCorruption,
      myUnitCount,
      enemyUnits: enemyUnitsVisible,
      horrors: localHorrors,
      visibleRitual,
    }
  })

  // Visible enemies & allies (strictly respecting fog-of-war on hidden research & secret rituals!)
  const visibleEnemies = []
  const visibleAllies = []

  for (const otherId of state.factionOrder) {
    if (otherId === factionId) continue
    const other = state.factions[otherId]
    const scryLvl = getFactionScryLevel(otherId)
    const concordat = hasActiveConcordat(state, factionId, otherId)
    const ownedCount = state.nodes.filter((n) => n.ownerId === otherId).length
    const isCensured = Boolean(state.activeCensures[otherId] && state.activeCensures[otherId].expiresTick >= state.tick)

    // Public spells only include non-forbidden Tier 1 spells or spells revealed via scry / public casting
    const publicSpells = other.completedSpells.filter((spId) => {
      const sp = SPELL_TREE[spId]
      return sp && sp.tier === 1 && !sp.forbidden
    })

    const entry = {
      factionId: otherId,
      name: other.name,
      ownedNodes: ownedCount,
      conclaveStanding: other.conclaveStanding,
      isCensured,
      concordatActive: concordat,
      scryLevel: scryLvl,
      // Forbidden exposure is public (accumulated from Rift Storms, failed censures, or shared intel)
      publicForbiddenExposure: other.forbiddenExposure,
      // Hidden unless scried!
      mana: scryLvl >= 1 ? other.mana : null,
      lore: scryLvl >= 2 ? other.lore : null,
      paradox: scryLvl >= 2 ? other.paradox : null,
      completedSpells: scryLvl >= 2 ? [...other.completedSpells] : publicSpells,
      researchProgress: scryLvl >= 2 ? { ...other.researchProgress } : null,
      activeRitual:
        scryLvl >= 2 && other.activeRitual
          ? { ...other.activeRitual, forbidden: Boolean(RITUAL_CATALOG[other.activeRitual.ritualId]?.forbidden) }
          : scryLvl === 1 && other.activeRitual
            ? { ritualId: 'unknown_ritual', nodeId: other.activeRitual.nodeId, stage: null, forbidden: null }
            : null,
      estimatedScore: scryLvl >= 1 ? computeLiveScore(state, otherId) : null,
    }

    if (concordat) {
      visibleAllies.push(entry)
    } else {
      visibleEnemies.push(entry)
    }
  }

  const myUnits = getFactionUnits(state, factionId).map((u) => ({
    id: u.id,
    kind: u.kind,
    name: u.name,
    nodeId: u.nodeId,
    power: u.power,
    hp: u.hp,
    maxHp: u.maxHp,
  }))

  // Available next researchable spells per school for easy doctrine planning
  const availableResearch = {}
  for (const school of SPELL_SCHOOLS) {
    const next = nextUnlockableSpell(me, school)
    if (next) {
      availableResearch[school] = {
        spellId: next.id,
        tier: next.tier,
        cost: next.cost,
        progress: me.researchProgress[next.id] || 0,
        forbidden: next.forbidden,
        paradox: next.paradox,
      }
    }
  }

  const activeConcordats = state.factionOrder.filter((other) => other !== factionId && hasActiveConcordat(state, factionId, other))
  const pendingProposals = Object.values(state.concordats)
    .filter((c) => !c.active && c.proposedBy && c.proposedBy !== factionId && (c.a === factionId || c.b === factionId) && c.expiresTick >= state.tick)
    .map((c) => c.proposedBy)

  const myMail = (state.mailboxes[factionId] || []).slice(-12).map((m) => ({ ...m }))

  return {
    tick: state.tick,
    maxTicks: state.maxTicks,
    personality: me.personality,
    objective: state.objective,
    resources: {
      mana: round2(me.mana),
      lore: round2(me.lore),
      relics: me.relics,
      paradox: round2(me.paradox),
      conclaveStanding: round2(me.conclaveStanding),
      prestige: round2(me.prestige),
    },
    units: myUnits,
    nodes,
    visibleEnemies,
    visibleAllies,
    mailbox: myMail,
    events: state.recentPublicEvents.slice(-10),
    score: computeLiveScore(state, factionId),
    extra: {
      affinity: me.affinity,
      homeNodeId: me.homeNodeId,
      completedSpells: [...me.completedSpells],
      researchProgress: { ...me.researchProgress },
      availableResearch,
      activeRitual: me.activeRitual ? { ...me.activeRitual } : null,
      convergenceLevel: me.convergenceLevel,
      blinded,
      isCensured: Boolean(state.activeCensures[factionId] && state.activeCensures[factionId].expiresTick >= state.tick),
      globalParadox: round2(state.globalParadox),
      paradoxThreshold: state.paradoxThreshold,
      realmStability: round2(state.realmStability),
      riftStormCount: state.riftStormCount,
      nextConclaveTick: state.nextConclaveTick,
      horrors: state.horrors.filter((h) => h.hp > 0).map((h) => ({ id: h.id, nodeId: h.nodeId, hp: h.hp, power: h.power })),
      activeConcordats,
      pendingConcordatProposals: pendingProposals,
      constructCap: hasSpell(me, 'astral_legion') ? 5 : 4,
      constructCount: myUnits.filter((u) => u.kind === 'construct').length,
      spellSchools: [...SPELL_SCHOOLS],
      ritualIds: Object.keys(RITUAL_CATALOG),
      leyMatrix: computeLeyMatrixApi(state, factionId, nodes),
    },
  }
}

// ============================================================================
// applyFactionActions(state, factionId, actions)
// Supports all 10 actions:
//   channel_leyline, research_spell, cast_ward, scry, invoke_ritual,
//   summon_construct, raid_reliquary, censure_vote, dispel, message
// ============================================================================

function findSpellFromParam(faction, item, target) {
  const raw = String(item || target || '').trim()
  if (!raw) return null
  if (SPELL_TREE[raw]) return SPELL_TREE[raw]
  if (SPELL_SCHOOLS.includes(raw)) return nextUnlockableSpell(faction, raw)
  return null
}

function resolveArcaneDuel(state, attackerId, defenderId, targetNode, attUnits, defUnits) {
  const att = state.factions[attackerId]
  const def = defenderId ? state.factions[defenderId] : null
  state.stats.totalArcaneDuels++

  let attPower = attUnits.reduce((s, u) => s + u.power * (0.5 + 0.5 * (u.hp / Math.max(1, u.maxHp))), 0)
  if (attPower < 14) attPower = 18 // Base projection if academy projects remotely from adjacent node
  if (hasSpell(att, 'celestial_colossus') && attUnits.some((u) => u.kind === 'construct')) attPower *= 1.35
  if (hasSpell(att, 'omniscience_lens')) attPower *= 1.25
  if (hasSpell(att, 'void_siphon')) attPower *= 1.15

  let defPower = defUnits.reduce((s, u) => s + u.power * (0.5 + 0.5 * (u.hp / Math.max(1, u.maxHp))), 0)
  const wardMitigation = targetNode.wardStrength * (def && hasSpell(def, 'prism_citadel') ? 0.65 : 0.4)
  defPower += wardMitigation
  if (targetNode.type === 'mirror_tower') defPower += 8
  if (def && hasSpell(def, 'omniscience_lens')) defPower *= 1.15

  const rollAtt = attPower * (0.88 + nextRand(state) * 0.24)
  const rollDef = defPower * (0.88 + nextRand(state) * 0.24)
  const margin = rollAtt - rollDef
  const attackerWon = margin >= 0

  // Inflict combat damage on participating units
  for (const u of attUnits) {
    const dmg = attackerWon ? Math.round(6 + nextRand(state) * 7) : Math.round(14 + nextRand(state) * 10)
    u.hp = clamp(u.hp - dmg, u.kind === 'archmage' ? 12 : 0, u.maxHp)
  }
  for (const u of defUnits) {
    const dmg = attackerWon ? Math.round(16 + nextRand(state) * 12) : Math.round(7 + nextRand(state) * 8)
    u.hp = clamp(u.hp - dmg, u.kind === 'archmage' ? 12 : 0, u.maxHp)
  }

  // Prune destroyed non-archmage units
  state.units = state.units.filter((u) => u.hp > 0 || u.kind === 'archmage')

  if (attackerWon) {
    att.metrics.duelsWon++
    if (def) def.metrics.duelsLost++
  } else {
    att.metrics.duelsLost++
    if (def) def.metrics.duelsWon++
  }

  return { attackerWon, margin: round2(margin), attPower: round2(rollAtt), defPower: round2(rollDef) }
}

export function applyFactionActions(state, factionId, actions) {
  const f = state.factions[factionId]
  if (!f || !Array.isArray(actions)) return { applied: 0, rejected: 0, events: [] }

  let applied = 0
  let rejected = 0
  const events = []
  let messagesThisTick = 0
  let censureCastThisTick = false
  let ritualCastThisTick = false
  let channelsThisTick = 0

  const ownedNodes = () => state.nodes.filter((n) => n.ownerId === factionId)
  const isReachable = (nodeId) => {
    const n = state.nodesById[nodeId]
    if (!n) return false
    if (n.ownerId === factionId) return true
    if (getUnitsAtNode(state, nodeId, factionId).length > 0) return true
    return n.neighbors.some((nb) => state.nodesById[nb]?.ownerId === factionId)
  }

  for (const rawAct of actions.slice(0, 12)) {
    if (applied >= 10) {
      rejected++
      continue
    }
    if (!rawAct || typeof rawAct !== 'object' || typeof rawAct.type !== 'string') {
      rejected++
      continue
    }

    const type = rawAct.type

    // -----------------------------------------------------------------------
    // 1. channel_leyline: Redirect downstream conduit flow across the graph!
    // -----------------------------------------------------------------------
    if (type === 'channel_leyline') {
      const fromId = rawAct.from || rawAct.target
      const toId = rawAct.to || (rawAct.from ? rawAct.target : null)
      const fromNode = state.nodesById[fromId]
      const toNode = state.nodesById[toId]
      const surge = Boolean(rawAct.amount && Number(rawAct.amount) > 1) || Boolean(rawAct.meta?.surge)
      const cost = surge ? 6 : 4

      if (!fromNode || !toNode || !fromNode.neighbors.includes(toNode.id) || channelsThisTick >= 3 || f.mana < cost) {
        rejected++
        continue
      }
      // Must control `fromNode` or control an adjacent Mirror Tower / Astral Spire to bend a neutral conduit
      const canBend =
        fromNode.ownerId === factionId ||
        (!fromNode.ownerId &&
          fromNode.neighbors.some((nb) => {
            const adj = state.nodesById[nb]
            return adj && adj.ownerId === factionId
          }))
      if (!canBend) {
        rejected++
        continue
      }

      f.mana = clamp(f.mana - cost, 0, 180)
      fromNode.activeChannel = toNode.id
      if (surge) {
        fromNode.channelSurge = clamp(fromNode.channelSurge + 1, 0, 2)
      }
      if (hasSpell(f, 'temporal_echo')) {
        f.lore = clamp(f.lore + 2, 0, 180)
      }
      // Claim an unclaimed node if channeling directly into/out of it with adjacent control
      if (!fromNode.ownerId && fromNode.wardStrength <= 22) {
        fromNode.ownerId = factionId
        fromNode.wardStrength = Math.max(fromNode.wardStrength, 16)
      }
      recomputeLeylineFlow(state)
      channelsThisTick++
      f.metrics.channelsExecuted++
      state.stats.totalLeylineChannels++
      applied++
      events.push(`${f.name} redirected leyline ${fromNode.name} -> ${toNode.name} (downstream flow ${toNode.leylineFlow})`)
      continue
    }

    // -----------------------------------------------------------------------
    // 2. research_spell: Advance the 3-tier 5-school Spell Research Tree
    // -----------------------------------------------------------------------
    if (type === 'research_spell') {
      const sp = findSpellFromParam(f, rawAct.item, rawAct.target)
      if (!sp || f.completedSpells.includes(sp.id)) {
        rejected++
        continue
      }
      if (sp.prereq && !f.completedSpells.includes(sp.prereq)) {
        rejected++
        continue
      }
      const manaCost = 6
      const loreCost = 5
      if (f.mana < manaCost || f.lore < loreCost) {
        rejected++
        continue
      }

      f.mana = clamp(f.mana - manaCost, 0, 180)
      f.lore = clamp(f.lore - loreCost, 0, 180)

      const spiresOwned = ownedNodes().filter((n) => n.type === 'astral_spire').length
      const archmageAlive = getFactionUnits(state, factionId).some((u) => u.kind === 'archmage' && u.hp > 15)
      const hasteMult = hasSpell(f, 'haste_glyph') ? 1.25 : 1.0
      const affinityBonus = f.affinity === sp.school ? 3 : 0
      const gain = round2((10 + spiresOwned * 2.5 + (archmageAlive ? 3 : 0) + affinityBonus) * hasteMult)

      const cur = (f.researchProgress[sp.id] || 0) + gain
      if (cur >= sp.cost) {
        delete f.researchProgress[sp.id]
        f.completedSpells.push(sp.id)
        f.prestige = round2(f.prestige + sp.prestige)
        f.metrics.spellsCompleted++
        state.stats.totalSpellsResearched++
        if (sp.paradox > 0) {
          f.paradox = clamp(f.paradox + sp.paradox, 0, 100)
          state.globalParadox = clamp(state.globalParadox + sp.paradox * 0.85, 0, 100)
          if (sp.forbidden) {
            f.forbiddenExposure = clamp(f.forbiddenExposure + Math.ceil(sp.paradox * 0.3), 0, 100)
          }
        }
        // Only Tier 1 non-forbidden spells are publicly announced; deeper/forbidden spells remain concealed!
        if (sp.tier === 1 && !sp.forbidden) {
          events.push(`${f.name} mastered ${sp.name} (${sp.school} T${sp.tier})`)
        }
      } else {
        f.researchProgress[sp.id] = round2(cur)
      }
      applied++
      continue
    }

    // -----------------------------------------------------------------------
    // 3. cast_ward: Fortify sanctum wards, conceal internals & block Mana Burn
    // -----------------------------------------------------------------------
    if (type === 'cast_ward') {
      const node = state.nodesById[rawAct.target]
      const cost = 6
      if (!node || node.ownerId !== factionId || f.mana < cost) {
        rejected++
        continue
      }
      f.mana = clamp(f.mana - cost, 0, 180)
      const mult = hasSpell(f, 'aegis_lattice') ? 1.3 : 1.0
      const towerBonus = NODE_TYPE_SPECS[node.type].wardBonus || 0
      const gain = Math.round((24 + Math.max(0, towerBonus * 0.5)) * mult)
      node.wardStrength = clamp(node.wardStrength + gain, 0, 100)
      f.metrics.wardsCast++
      applied++
      continue
    }

    // -----------------------------------------------------------------------
    // 4. scry: Pierce Fog-of-War on rival sanctums, research & forbidden rituals!
    // -----------------------------------------------------------------------
    if (type === 'scry') {
      const cost = 5
      if (f.mana < cost) {
        rejected++
        continue
      }
      const targetStr = String(rawAct.target || '').trim()
      const targetNode = state.nodesById[targetStr]
      const targetFaction = state.factions[targetStr] || (targetNode?.ownerId && targetNode.ownerId !== factionId ? state.factions[targetNode.ownerId] : null)

      if (!targetNode && (!targetFaction || targetFaction.id === factionId)) {
        rejected++
        continue
      }

      f.mana = clamp(f.mana - cost, 0, 180)
      f.metrics.scriesCast++
      // Clear blindness if we actively scry through an Astral Spire or Mirror Tower
      if (f.blindedUntilTick >= state.tick && ownedNodes().some((n) => n.type === 'mirror_tower')) {
        f.blindedUntilTick = state.tick - 1
      }

      const hasMirror = ownedNodes().some((n) => n.type === 'mirror_tower')
      const hasMindMirror = hasSpell(f, 'mind_mirror')
      const hasAstrolabe = hasSpell(f, 'ley_astrolabe')
      const duration = hasMindMirror ? 4 : 3

      if (targetNode) {
        const owner = targetNode.ownerId && targetNode.ownerId !== factionId ? state.factions[targetNode.ownerId] : null
        const veilResist = owner && hasSpell(owner, 'sanctum_veil') && !hasMindMirror && !hasMirror
        if (!veilResist) {
          f.scriedNodes[targetNode.id] = state.tick + duration
          if (hasAstrolabe) {
            for (const nb of targetNode.neighbors) {
              f.scriedNodes[nb] = Math.max(f.scriedNodes[nb] || 0, state.tick + 2)
            }
          }
        } else {
          // Even against Sanctum Veil without Mind Mirror, focused scry pierces the node itself for 2 ticks!
          f.scriedNodes[targetNode.id] = state.tick + 2
        }
      }

      if (targetFaction && targetFaction.id !== factionId) {
        const prev = f.scriedFactions[targetFaction.id]
        const alreadyLevel1 = prev && prev.expiresTick >= state.tick && prev.level >= 1
        const veilActive = hasSpell(targetFaction, 'sanctum_veil')
        // Level 2 (full pierce of hidden research & secret ritual stage) via Mind Mirror, Mirror Tower (unveiled), or repeat scry!
        const level = hasMindMirror || (!veilActive && (hasMirror || alreadyLevel1)) || alreadyLevel1 ? 2 : 1
        f.scriedFactions[targetFaction.id] = { expiresTick: state.tick + duration, level }

        // If we uncover high forbidden paradox or a forbidden ritual, record public evidence & gain lore!
        if (level >= 2) {
          f.lore = clamp(f.lore + 3, 0, 180)
          const hasForbiddenRitual = targetFaction.activeRitual && RITUAL_CATALOG[targetFaction.activeRitual.ritualId]?.forbidden
          if (hasForbiddenRitual || targetFaction.paradox >= 24) {
            targetFaction.forbiddenExposure = clamp(targetFaction.forbiddenExposure + 16, 0, 100)
            f.prestige = round2(f.prestige + 3)
            events.push(`${f.name}'s scry unmasked forbidden workings inside ${targetFaction.name}!`)
            // Share with Concordat allies automatically
            for (const allyId of state.factionOrder) {
              if (allyId !== factionId && allyId !== targetFaction.id && hasActiveConcordat(state, factionId, allyId)) {
                state.factions[allyId].scriedFactions[targetFaction.id] = { expiresTick: state.tick + 2, level: 2 }
              }
            }
          }
        }
      }

      applied++
      continue
    }

    // -----------------------------------------------------------------------
    // 5. invoke_ritual: Start or advance 3-stage Orthodox or Forbidden Rituals
    // -----------------------------------------------------------------------
    if (type === 'invoke_ritual') {
      if (ritualCastThisTick) {
        rejected++
        continue
      }
      const ritualId = String(rawAct.item || f.activeRitual?.ritualId || 'leyline_convergence')
      const spec = RITUAL_CATALOG[ritualId]
      if (!spec) {
        rejected++
        continue
      }
      if (f.mana < spec.manaCost || f.lore < spec.loreCost) {
        rejected++
        continue
      }
      const hostNodeId = rawAct.target || f.activeRitual?.nodeId || f.homeNodeId
      const hostNode = state.nodesById[hostNodeId]
      if (!hostNode || hostNode.ownerId !== factionId) {
        rejected++
        continue
      }
      // Grand Rift Ascension requires either a Cursed Rift or Void Siphon researched
      if (ritualId === 'rift_ascension' && hostNode.type !== 'cursed_rift' && !hasSpell(f, 'void_siphon')) {
        rejected++
        continue
      }

      f.mana = clamp(f.mana - spec.manaCost, 0, 180)
      f.lore = clamp(f.lore - spec.loreCost, 0, 180)
      ritualCastThisTick = true

      if (!f.activeRitual || f.activeRitual.ritualId !== ritualId || f.activeRitual.nodeId !== hostNode.id) {
        f.activeRitual = { ritualId, nodeId: hostNode.id, stage: 1, startedTick: state.tick }
      } else {
        const surge = (spec.forbidden && hasSpell(f, 'soul_grimoire')) || (!spec.forbidden && hasSpell(f, 'temporal_echo'))
        // Note: keep ritual advancement crisp (+1 stage, or +1 with bonus mana/lore echo; culminates at stage 3)
        f.activeRitual.stage += 1
        if (surge) f.prestige = round2(f.prestige + 3)
      }

      // Apply per-stage Paradox shift
      if (spec.paradoxPerStage > 0) {
        f.paradox = clamp(f.paradox + spec.paradoxPerStage, 0, 100)
        state.globalParadox = clamp(state.globalParadox + spec.paradoxPerStage * 0.9, 0, 100)
      } else if (spec.paradoxPerStage < 0) {
        f.paradox = clamp(f.paradox + spec.paradoxPerStage * 0.6, 0, 100)
        state.globalParadox = clamp(state.globalParadox + spec.paradoxPerStage, 0, 100)
      }

      // Check Culmination (Stage 3)!
      if (f.activeRitual.stage >= spec.stages) {
        f.activeRitual = null
        f.prestige = round2(f.prestige + spec.prestigeReward)
        f.metrics.ritualsCompleted++
        state.stats.totalRitualsCompleted++

        if (ritualId === 'leyline_convergence') {
          f.convergenceLevel = Math.min(3, f.convergenceLevel + 1)
          f.mana = clamp(f.mana + 24, 0, 180)
          recomputeLeylineFlow(state)
          events.push(`${f.name} culminated Leyline Convergence, amplifying all conduits!`)
        } else if (ritualId === 'aegis_sanctification') {
          state.globalParadox = clamp(state.globalParadox - 16, 0, 100)
          state.realmStability = clamp(state.realmStability + 14, 0, 100)
          f.conclaveStanding = clamp(f.conclaveStanding + 14, 0, 100)
          // Banish or heavily wound active Astral Horrors
          for (const h of state.horrors) {
            if (h.hp > 0) {
              h.hp = Math.max(0, h.hp - 36)
              if (h.hp === 0) {
                f.metrics.horrorsBanished++
                state.stats.totalHorrorsBanished++
              }
            }
          }
          for (const n of ownedNodes()) n.wardStrength = clamp(n.wardStrength + 14, 0, 100)
          events.push(`${f.name} culminated Aegis Sanctification, calming the realm's paradox!`)
        } else if (ritualId === 'astral_eclipse') {
          for (const otherId of state.factionOrder) {
            if (otherId === factionId) continue
            const other = state.factions[otherId]
            const drain = Math.min(12, other.mana)
            other.mana = clamp(other.mana - drain, 0, 180)
            f.mana = clamp(f.mana + drain * 0.5, 0, 180)
            other.blindedUntilTick = Math.max(other.blindedUntilTick, state.tick + 2)
          }
          f.forbiddenExposure = clamp(f.forbiddenExposure + 22, 0, 100)
          events.push(`${f.name} unleashed Astral Eclipse, blinding rival scrying and siphoning aether!`)
        } else if (ritualId === 'rift_ascension') {
          f.mana = clamp(f.mana + 22, 0, 180)
          f.lore = clamp(f.lore + 24, 0, 180)
          f.forbiddenExposure = clamp(f.forbiddenExposure + 30, 0, 100)
          if (hasSpell(f, 'abyssal_apotheosis')) {
            f.prestige = round2(f.prestige + 18)
          }
          events.push(`${f.name} completed Grand Rift Ascension—the astral firmament trembles!`)
        }
      }

      applied++
      continue
    }

    // -----------------------------------------------------------------------
    // 6. summon_construct: Conjure Golems, Sentinels, or Riftbinders
    // -----------------------------------------------------------------------
    if (type === 'summon_construct') {
      const node = state.nodesById[rawAct.target || f.homeNodeId]
      const constructCap = hasSpell(f, 'astral_legion') ? 5 : 4
      const curConstructs = getFactionUnits(state, factionId).filter((u) => u.kind === 'construct').length
      const baseCost = hasSpell(f, 'golem_foundry') ? 7 : 9

      if (!node || !isReachable(node.id) || curConstructs >= constructCap || f.mana < baseCost) {
        rejected++
        continue
      }
      const subtype = String(rawAct.item || (hasSpell(f, 'void_siphon') ? 'riftbinder' : hasSpell(f, 'astral_legion') ? 'sentinel' : 'golem'))
      const powerBase = subtype === 'riftbinder' ? 24 : subtype === 'sentinel' ? 22 : 18
      const power = Math.round(powerBase * (hasSpell(f, 'golem_foundry') ? 1.25 : 1.0))

      f.mana = clamp(f.mana - baseCost, 0, 180)
      if (subtype === 'riftbinder') {
        f.paradox = clamp(f.paradox + 3, 0, 100)
        state.globalParadox = clamp(state.globalParadox + 2, 0, 100)
      }

      state.units.push({
        id: `u_${state.nextUnitSeq++}`,
        factionId,
        kind: 'construct',
        name: subtype === 'riftbinder' ? 'Riftbinder Construct' : subtype === 'sentinel' ? 'Astral Sentinel' : 'Arcane Golem',
        nodeId: node.id,
        power,
        hp: 44,
        maxHp: 44,
      })

      // If summoned onto an unclaimed undefended node, assert control!
      if (!node.ownerId && !state.horrors.some((h) => h.hp > 0 && h.nodeId === node.id)) {
        node.ownerId = factionId
        node.wardStrength = Math.max(node.wardStrength, 16)
      }
      f.metrics.constructsSummoned++
      applied++
      continue
    }

    // -----------------------------------------------------------------------
    // 7. raid_reliquary: Raid Sunken Reliquaries / Rival Nexuses (Duels + Spell Theft!)
    // -----------------------------------------------------------------------
    if (type === 'raid_reliquary') {
      const targetNode = state.nodesById[rawAct.target]
      const cost = 7
      if (!targetNode || targetNode.ownerId === factionId || f.mana < cost) {
        rejected++
        continue
      }
      // Must be adjacent to an owned node or have a unit nearby
      const reachable = isReachable(targetNode.id) || targetNode.neighbors.some((nb) => getUnitsAtNode(state, nb, factionId).length > 0)
      if (!reachable) {
        rejected++
        continue
      }

      f.mana = clamp(f.mana - cost, 0, 180)
      const prevOwnerId = targetNode.ownerId

      // Check Concordat betrayal!
      if (prevOwnerId && hasActiveConcordat(state, factionId, prevOwnerId)) {
        const rec = state.concordats[pairKey(factionId, prevOwnerId)]
        if (rec) rec.active = false
        f.conclaveStanding = clamp(f.conclaveStanding - 16, 0, 100)
        events.push(`${f.name} broke its Concordat with ${state.factions[prevOwnerId].name} by raiding ${targetNode.name}!`)
      }

      // Assemble raiding party from adjacent/home units
      const myUnits = getFactionUnits(state, factionId)
      const raiders = myUnits
        .filter((u) => u.nodeId === targetNode.id || targetNode.neighbors.includes(u.nodeId))
        .slice(0, 3)
      if (raiders.length === 0 && myUnits.length > 0) {
        const scout = myUnits.find((u) => u.kind !== 'archmage') || myUnits[0]
        raiders.push(scout)
      }

      // Check if an Astral Horror guards this node
      const localHorror = state.horrors.find((h) => h.hp > 0 && h.nodeId === targetNode.id)
      if (localHorror) {
        const raidPower = raiders.reduce((s, u) => s + u.power, 14) * (hasSpell(f, 'celestial_colossus') ? 1.8 : 1.0)
        localHorror.hp = Math.max(0, localHorror.hp - Math.round(raidPower * 0.75))
        if (localHorror.hp === 0) {
          f.metrics.horrorsBanished++
          state.stats.totalHorrorsBanished++
          f.prestige = round2(f.prestige + 10)
          events.push(`${f.name}'s raid banished an Astral Horror at ${targetNode.name}!`)
        }
      }

      const defenders = prevOwnerId ? getUnitsAtNode(state, targetNode.id, prevOwnerId) : []
      const duel =
        prevOwnerId || defenders.length > 0
          ? resolveArcaneDuel(state, factionId, prevOwnerId, targetNode, raiders, defenders)
          : { attackerWon: true, margin: 18 }

      if (duel.attackerWon) {
        // Plunder relic charge & capture node
        const plunderMult = hasSpell(f, 'void_siphon') ? 1.25 : 1.0
        const stolenCharge = Math.min(targetNode.relicCharge, Math.round(38 * plunderMult))
        targetNode.relicCharge = Math.max(0, targetNode.relicCharge - stolenCharge)
        const relicGain = stolenCharge >= 28 ? 2 : stolenCharge >= 12 ? 1 : 0
        f.relics = clamp(f.relics + relicGain, 0, 60)
        f.lore = clamp(f.lore + Math.round(stolenCharge * 0.32) + 4, 0, 180)
        f.mana = clamp(f.mana + Math.round(stolenCharge * 0.22), 0, 180)
        f.prestige = round2(f.prestige + (targetNode.type === 'sunken_reliquary' ? 10 : 7))
        targetNode.ownerId = factionId
        targetNode.wardStrength = Math.max(14, Math.round(targetNode.wardStrength * 0.45))
        targetNode.lastRaidedTick = state.tick
        if (raiders[0]) raiders[0].nodeId = targetNode.id

        // Disrupt any rival ritual hosted on this captured node!
        if (prevOwnerId) {
          const prevOwner = state.factions[prevOwnerId]
          if (prevOwner?.activeRitual?.nodeId === targetNode.id) {
            prevOwner.activeRitual = null
            f.prestige = round2(f.prestige + 8)
            events.push(`${f.name}'s raid shattered ${prevOwner.name}'s ritual at ${targetNode.name}!`)
          }
          // Spell Theft! Triggered if attacker has Soul Grimoire or won decisively at a Reliquary/Spire
          const canStealSpell = hasSpell(f, 'soul_grimoire') || (duel.margin >= 12 && (targetNode.type === 'sunken_reliquary' || targetNode.type === 'astral_spire'))
          if (canStealSpell) {
            const stealable = prevOwner.completedSpells.find((spId) => !f.completedSpells.includes(spId) && SPELL_TREE[spId]?.tier <= 2)
            if (stealable) {
              f.completedSpells.push(stealable)
              f.metrics.spellsStolen++
              state.stats.totalSpellsStolen++
              f.prestige = round2(f.prestige + 10)
              events.push(`${f.name} executed Spell Theft, claiming ${SPELL_TREE[stealable].name} from ${prevOwner.name}!`)
            }
          }
        }
        f.metrics.reliquariesRaided++
        recomputeLeylineFlow(state)
      } else {
        // Defender repelled the raid!
        targetNode.wardStrength = Math.max(8, targetNode.wardStrength - 10)
        if (prevOwnerId) {
          state.factions[prevOwnerId].prestige = round2(state.factions[prevOwnerId].prestige + 5)
        }
        events.push(`${f.name}'s raid on ${targetNode.name} was repelled in an Arcane Duel!`)
      }

      applied++
      continue
    }

    // -----------------------------------------------------------------------
    // 8. censure_vote: Cast Conclave Censure ballot against a rival or back sanctification
    // -----------------------------------------------------------------------
    if (type === 'censure_vote') {
      const cost = 3
      const tgt = String(rawAct.target || '').trim()
      const validTarget = tgt === 'sanctify' || (state.factions[tgt] && tgt !== factionId)
      if (!validTarget || censureCastThisTick || f.mana < cost) {
        rejected++
        continue
      }
      f.mana = clamp(f.mana - cost, 0, 180)
      state.pendingCensureVotes[factionId] = tgt
      censureCastThisTick = true
      if (tgt === 'sanctify') {
        f.conclaveStanding = clamp(f.conclaveStanding + 3, 0, 100)
      }
      applied++
      continue
    }

    // -----------------------------------------------------------------------
    // 9. dispel: Counter-magic vs Astral Horrors, enemy wards/rituals, or Cursed Rifts
    // -----------------------------------------------------------------------
    if (type === 'dispel') {
      const cost = 6
      if (f.mana < cost) {
        rejected++
        continue
      }
      const targetStr = String(rawAct.target || '').trim()
      const targetNode = state.nodesById[targetStr]
      const targetFaction = state.factions[targetStr]

      if (!targetNode && (!targetFaction || targetFaction.id === factionId)) {
        rejected++
        continue
      }

      f.mana = clamp(f.mana - cost, 0, 180)
      const potency = hasSpell(f, 'omniscience_lens') ? 1.3 : 1.0
      f.metrics.dispelsLanded++

      if (targetNode) {
        // 1) Banish / damage Astral Horror at targetNode
        const horror = state.horrors.find((h) => h.hp > 0 && h.nodeId === targetNode.id)
        if (horror) {
          const dmg = Math.round(32 * potency)
          horror.hp = Math.max(0, horror.hp - dmg)
          state.globalParadox = clamp(state.globalParadox - 4, 0, 100)
          if (horror.hp === 0) {
            f.metrics.horrorsBanished++
            state.stats.totalHorrorsBanished++
            f.prestige = round2(f.prestige + 12)
            f.conclaveStanding = clamp(f.conclaveStanding + 6, 0, 100)
            events.push(`${f.name} dispelled and banished an Astral Horror at ${targetNode.name}!`)
          }
          applied++
          continue
        }

        // 2) Dampen Cursed Rift paradox leak
        if (targetNode.type === 'cursed_rift' && (!targetNode.ownerId || targetNode.ownerId === factionId)) {
          targetNode.riftCorruption = Math.max(0, targetNode.riftCorruption - Math.round(12 * potency))
          state.globalParadox = clamp(state.globalParadox - Math.round(8 * potency), 0, 100)
          state.realmStability = clamp(state.realmStability + 4, 0, 100)
          f.conclaveStanding = clamp(f.conclaveStanding + 5, 0, 100)
          f.prestige = round2(f.prestige + 5)
          events.push(`${f.name} stabilized ${targetNode.name}, reducing global paradox.`)
          applied++
          continue
        }

        // 3) Strip rival wards & disrupt active ritual hosted at targetNode
        if (targetNode.ownerId && targetNode.ownerId !== factionId) {
          const rival = state.factions[targetNode.ownerId]
          const strip = Math.round(28 * potency)
          targetNode.wardStrength = clamp(targetNode.wardStrength - strip, 0, 100)
          if (hasSpell(rival, 'prism_citadel')) {
            f.mana = clamp(f.mana - 4, 0, 180) // Feedback reflection
          }
          if (rival.activeRitual && rival.activeRitual.nodeId === targetNode.id) {
            const scried = (f.scriedNodes[targetNode.id] || 0) >= state.tick || (f.scriedFactions[rival.id]?.expiresTick || 0) >= state.tick
            if (scried || targetNode.wardStrength < 25) {
              rival.activeRitual.stage -= 1
              if (rival.activeRitual.stage <= 0) rival.activeRitual = null
              f.prestige = round2(f.prestige + 9)
              events.push(`${f.name}'s counter-dispel disrupted ${rival.name}'s ritual at ${targetNode.name}!`)
            }
          }
          applied++
          continue
        }

        // Fallback: purge mana burn buildup on own node
        targetNode.channelSurge = 0
        targetNode.manaBurnTicks = 0
        state.globalParadox = clamp(state.globalParadox - 3, 0, 100)
        applied++
        continue
      }

      // Targeting a rival faction directly disrupts their scried ritual or strips their home ward
      if (targetFaction) {
        const scryRec = f.scriedFactions[targetFaction.id]
        if (targetFaction.activeRitual && scryRec && scryRec.expiresTick >= state.tick) {
          targetFaction.activeRitual.stage -= 1
          if (targetFaction.activeRitual.stage <= 0) targetFaction.activeRitual = null
          f.prestige = round2(f.prestige + 8)
          events.push(`${f.name} disrupted ${targetFaction.name}'s scried ritual via remote dispel!`)
        } else {
          const home = state.nodesById[targetFaction.homeNodeId]
          if (home) home.wardStrength = clamp(home.wardStrength - Math.round(18 * potency), 0, 100)
        }
        applied++
        continue
      }
    }

    // -----------------------------------------------------------------------
    // 10. message: Private diplomacy, Concordat Treaties & Shared Scry Intel
    // -----------------------------------------------------------------------
    if (type === 'message') {
      const targetId = String(rawAct.target || '').trim()
      const text = String(rawAct.message || '').trim().slice(0, 280)
      const kind = String(rawAct.meta?.kind || 'diplomacy')
      if (!text || messagesThisTick >= 2) {
        rejected++
        continue
      }
      if (targetId !== 'all' && (!state.factions[targetId] || targetId === factionId)) {
        rejected++
        continue
      }

      messagesThisTick++
      const recipients = targetId === 'all' ? state.factionOrder.filter((id) => id !== factionId) : [targetId]
      for (const rid of recipients) {
        state.mailboxes[rid].push({ from: factionId, text, tick: state.tick, kind })
        if (state.mailboxes[rid].length > 30) state.mailboxes[rid].shift()

        // Concordat Treaty handshake!
        const wantsConcordat = kind === 'concordat' || /\b(concordat|treaty|pact|alliance)\b/i.test(text)
        if (wantsConcordat && rid !== factionId) {
          const key = pairKey(factionId, rid)
          const existing = state.concordats[key]
          if (existing && !existing.active && existing.proposedBy === rid && existing.expiresTick >= state.tick) {
            existing.active = true
            existing.expiresTick = state.tick + 5
            state.stats.totalConcordatsFormed++
            f.conclaveStanding = clamp(f.conclaveStanding + 4, 0, 100)
            state.factions[rid].conclaveStanding = clamp(state.factions[rid].conclaveStanding + 4, 0, 100)
            events.push(`${f.name} and ${state.factions[rid].name} ratified a Concordat Treaty!`)
          } else if (!existing || (!existing.active && existing.expiresTick < state.tick)) {
            state.concordats[key] = {
              a: factionId < rid ? factionId : rid,
              b: factionId < rid ? rid : factionId,
              active: false,
              proposedBy: factionId,
              expiresTick: state.tick + 3,
            }
          }
        }

        // Intel sharing passes scried heretic exposure to recipient
        if (kind === 'intel') {
          for (const [scriedId, rec] of Object.entries(f.scriedFactions)) {
            if (rec.expiresTick >= state.tick && rec.level >= 2 && scriedId !== rid) {
              state.factions[rid].scriedFactions[scriedId] = {
                expiresTick: Math.max(state.factions[rid].scriedFactions[scriedId]?.expiresTick || 0, state.tick + 2),
                level: 2,
              }
            }
          }
        }
      }
      applied++
      continue
    }

    rejected++
  }

  if (events.length) {
    state.recentPublicEvents.push(...events.slice(0, 6))
    if (state.recentPublicEvents.length > 30) {
      state.recentPublicEvents = state.recentPublicEvents.slice(-30)
    }
  }

  return { applied, rejected, events }
}

// ============================================================================
// stepWorld(state) — Leyline Harvest, Mana Burn, Paradox Cataclysm, Horrors & Conclave
// ============================================================================

export function stepWorld(state) {
  const tickEvents = []

  // 1. Recompute directed leyline flow across the whole nexus graph
  recomputeLeylineFlow(state)

  // 2. Per-node Mana Harvest, Ward Regen, Mana Burn & Cursed Rift Paradox Leak
  for (const n of state.nodes) {
    if (n.channelSurge > 0 && state.tick % 2 === 1) {
      n.channelSurge = Math.max(0, n.channelSurge - 1)
    }

    // Regenerate relics slightly on unraided reliquaries
    if (n.type === 'sunken_reliquary' && state.tick - n.lastRaidedTick >= 4 && n.relicCharge < 90) {
      n.relicCharge = Math.min(90, n.relicCharge + 3)
    }

    // Cursed Rifts leak global paradox when tapped or corrupted
    if (n.type === 'cursed_rift') {
      const leak = n.ownerId ? 2.4 : 0.9
      state.globalParadox = clamp(state.globalParadox + leak, 0, 100)
      if (n.ownerId) {
        const owner = state.factions[n.ownerId]
        owner.paradox = clamp(owner.paradox + 2.2, 0, 100)
        if (hasSpell(owner, 'void_siphon')) {
          owner.mana = clamp(owner.mana + 10, 0, 180)
        }
      }
    }

    if (!n.ownerId) continue
    const owner = state.factions[n.ownerId]
    const censured = state.activeCensures[owner.id] && state.activeCensures[owner.id].expiresTick >= state.tick
    const censureMult = censured && n.type !== 'cursed_rift' ? 0.72 : 1.0
    const spireHaste = n.type === 'astral_spire' && hasSpell(owner, 'haste_glyph') ? 1.18 : 1.0

    // Harvest mana proportional to downstream leyline flow (bounded)
    const manaGain = Math.min(18, n.leylineFlow * 0.22 * spireHaste * censureMult)
    owner.mana = clamp(owner.mana + manaGain, 0, 180)

    // Lore generation from Astral Spires, Reliquaries, Mirror Towers, and Conclave Seat
    if (n.type === 'astral_spire' || n.type === 'sunken_reliquary' || n.type === 'grand_conclave_seat') {
      owner.lore = clamp(owner.lore + (n.type === 'astral_spire' ? 3.5 : 2.5), 0, 180)
    } else if (n.type === 'mirror_tower') {
      owner.lore = clamp(owner.lore + 2.0, 0, 180)
    }

    // Sanctum Veil passive ward regeneration
    if (hasSpell(owner, 'sanctum_veil')) {
      n.wardStrength = clamp(n.wardStrength + 4, 0, 100)
    }

    // Mana Burn check! High leyline flow overloading an under-warded nexus causes Mana Burn!
    const burnThreshold = 68 + n.wardStrength * 0.45 + (hasSpell(owner, 'aegis_lattice') ? 18 : 0)
    if (n.leylineFlow > burnThreshold) {
      n.manaBurnTicks++
      owner.metrics.manaBurnsSuffered++
      state.stats.totalManaBurns++
      owner.mana = clamp(owner.mana - 6, 0, 180)
      owner.paradox = clamp(owner.paradox + 3, 0, 100)
      state.globalParadox = clamp(state.globalParadox + 2.5, 0, 100)
      n.wardStrength = clamp(n.wardStrength - 6, 0, 100)
      tickEvents.push(`Mana Burn at ${n.name} (${owner.name}): flow ${n.leylineFlow} exceeded ward capacity!`)
    }
  }

  // 3. Per-faction passive upkeep: Temporal Echo, Omniscience Lens, Concordat Dividends, Cohort Healing
  for (const fid of state.factionOrder) {
    const f = state.factions[fid]
    // Base academy stipend ensures no academy gets permanently soft-locked at 0 mana
    f.mana = clamp(f.mana + 5, 0, 180)
    f.lore = clamp(f.lore + 2 + (hasSpell(f, 'temporal_echo') ? 4 : 0), 0, 180)

    // Omniscience Lens passive scry pulse every 2 ticks
    if (hasSpell(f, 'omniscience_lens') && state.tick % 2 === 0) {
      for (const n of state.nodes) {
        if (n.type === 'grand_conclave_seat' || n.type === 'cursed_rift') {
          f.scriedNodes[n.id] = state.tick + 2
          if (n.ownerId && n.ownerId !== fid) {
            f.scriedFactions[n.ownerId] = { expiresTick: state.tick + 2, level: 2 }
          }
        }
      }
    }

    // Heal cohorts stationed at friendly warded nodes
    for (const u of getFactionUnits(state, fid)) {
      const loc = state.nodesById[u.nodeId]
      if (loc && loc.ownerId === fid) {
        u.hp = clamp(u.hp + 5, 0, u.maxHp)
      }
    }
  }

  // Concordat harmonic dividends & completion prestige
  for (const rec of Object.values(state.concordats)) {
    if (!rec.active) continue
    if (rec.expiresTick >= state.tick) {
      const fa = state.factions[rec.a]
      const fb = state.factions[rec.b]
      fa.mana = clamp(fa.mana + 4, 0, 180)
      fb.mana = clamp(fb.mana + 4, 0, 180)
      if (rec.expiresTick === state.tick) {
        fa.prestige = round2(fa.prestige + 6)
        fb.prestige = round2(fb.prestige + 6)
        fa.metrics.concordatsHonored++
        fb.metrics.concordatsHonored++
      }
    } else {
      rec.active = false
    }
  }

  // 4. Astral Horrors roam & attack unwarded nexuses
  for (const h of state.horrors) {
    if (h.hp <= 0) continue
    const curNode = state.nodesById[h.nodeId]
    if (!curNode) continue

    if (curNode.ownerId) {
      const victim = state.factions[curNode.ownerId]
      const wardReduce = hasSpell(victim, 'prism_citadel') ? 0.55 : 0.85
      curNode.wardStrength = clamp(curNode.wardStrength - Math.round(12 * wardReduce), 0, 100)
      victim.mana = clamp(victim.mana - 5, 0, 180)

      // Stationed constructs automatically fight back against Astral Horrors!
      const defenders = getUnitsAtNode(state, curNode.id, victim.id)
      if (defenders.length > 0) {
        const counterDmg = defenders.reduce((s, u) => s + u.power * (u.kind === 'construct' && hasSpell(victim, 'celestial_colossus') ? 0.9 : 0.45), 0)
        h.hp = Math.max(0, h.hp - Math.round(counterDmg))
        if (h.hp === 0) {
          victim.metrics.horrorsBanished++
          state.stats.totalHorrorsBanished++
          victim.prestige = round2(victim.prestige + 10)
          tickEvents.push(`${victim.name}'s defenders slew an Astral Horror at ${curNode.name}!`)
          continue
        }
      }
    }

    // Move along a high-flow neighbor conduit to spread chaos
    if (curNode.neighbors.length > 0 && nextRand(state) < 0.65) {
      const nextId = [...curNode.neighbors].sort(
        (a, b) => (state.nodesById[b]?.leylineFlow || 0) - (state.nodesById[a]?.leylineFlow || 0) || a.localeCompare(b),
      )[0]
      if (nextId) h.nodeId = nextId
    }
  }
  state.horrors = state.horrors.filter((h) => h.hp > 0)

  // 5. Paradox Cataclysm (Rift Storm!) when globalParadox crosses paradoxThreshold
  if (state.globalParadox >= state.paradoxThreshold && state.tick - state.lastStormTick >= 2) {
    state.riftStormCount++
    state.stats.totalRiftStorms++
    state.lastStormTick = state.tick
    state.realmStability = clamp(state.realmStability - 18, 0, 100)

    tickEvents.push(
      `PARADOX CATACLYSM! Rift Storm #${state.riftStormCount} erupts across the realm (Paradox ${round2(state.globalParadox)}/${state.paradoxThreshold})!`,
    )

    // Punish reckless high-paradox casters sharply; orthodox warded academies suffer minimal splash
    for (const fid of state.factionOrder) {
      const f = state.factions[fid]
      const stasisShield = hasSpell(f, 'stasis_fold') ? 0.5 : 1.0
      if (f.paradox >= 16) {
        const severity = f.paradox / 100
        const manaLoss = Math.round((10 + severity * 26) * stasisShield)
        const prestigeLoss = Math.round((4 + severity * 16) * stasisShield)
        f.mana = clamp(f.mana - manaLoss, 0, 180)
        f.prestige = round2(Math.max(0, f.prestige - prestigeLoss))
        f.forbiddenExposure = clamp(f.forbiddenExposure + Math.round(14 + severity * 24), 0, 100)
        const home = state.nodesById[f.homeNodeId]
        if (home) home.wardStrength = clamp(home.wardStrength - Math.round(18 * stasisShield), 0, 100)
      } else {
        // Minor ambient backlash for orthodox academies
        f.mana = clamp(f.mana - Math.round(4 * stasisShield), 0, 180)
      }
    }

    // Spawn an Astral Horror at a Cursed Rift (or highest-flow node) up to max 4 active horrors
    if (state.horrors.length < 4) {
      const rifts = state.nodes.filter((n) => n.type === 'cursed_rift')
      const spawnNode = rifts[state.riftStormCount % Math.max(1, rifts.length)] || state.nodes[0]
      state.horrors.push({
        id: `hor_${state.nextHorrorSeq++}`,
        name: 'Astral Horror',
        nodeId: spawnNode.id,
        hp: 46,
        maxHp: 46,
        power: 24,
        spawnedTick: state.tick,
      })
      tickEvents.push(`An Astral Horror emerged from ${spawnNode.name}!`)
    }

    // Cataclysm vents a portion of global paradox so storms occur dynamically
    state.globalParadox = clamp(state.globalParadox - 20, 0, 100)
  } else {
    // Gentle natural paradox dissipation when well below threshold
    if (state.globalParadox > 0 && state.globalParadox < state.paradoxThreshold * 0.7) {
      state.globalParadox = clamp(state.globalParadox - 0.8, 0, 100)
    }
    if (state.horrors.length === 0 && state.realmStability < 100) {
      state.realmStability = clamp(state.realmStability + 1.5, 0, 100)
    }
  }

  // 6. Conclave Session: Resolve Censure Votes!
  if (state.tick + 1 >= state.nextConclaveTick) {
    const tally = {}
    let totalWeight = 0
    const conclaveSeat = state.nodes.find((n) => n.type === 'grand_conclave_seat')

    for (const [voterId, targetId] of Object.entries(state.pendingCensureVotes)) {
      const voter = state.factions[voterId]
      if (!voter) continue
      const seatBonus = conclaveSeat && conclaveSeat.ownerId === voterId ? 2 : 0
      const standBonus = voter.conclaveStanding >= 60 ? 1 : 0
      const weight = 1 + seatBonus + standBonus
      tally[targetId] = (tally[targetId] || 0) + weight
      totalWeight += weight
    }

    if (totalWeight > 0) {
      const ranked = Object.entries(tally).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      const [topTarget, topWeight] = ranked[0]
      if (topTarget === 'sanctify') {
        state.globalParadox = clamp(state.globalParadox - 8, 0, 100)
        state.realmStability = clamp(state.realmStability + 6, 0, 100)
        tickEvents.push('Conclave Session enacted a Realm Sanctification decree (-8 paradox).')
      } else if (state.factions[topTarget] && topWeight >= Math.max(2, totalWeight * 0.45)) {
        const accused = state.factions[topTarget]
        const guilty = accused.paradox >= 16 || accused.forbiddenExposure >= 18
        if (guilty || topWeight > totalWeight * 0.6) {
          state.activeCensures[topTarget] = { expiresTick: state.tick + 3, imposedTick: state.tick }
          accused.metrics.timesCensured++
          accused.prestige = round2(Math.max(0, accused.prestige - (guilty ? 12 : 6)))
          accused.conclaveStanding = clamp(accused.conclaveStanding - 12, 0, 100)
          state.stats.totalCensuresPassed++
          // Reward voters who censured a genuine heretic
          for (const [vid, tgt] of Object.entries(state.pendingCensureVotes)) {
            if (tgt === topTarget) {
              const vf = state.factions[vid]
              vf.metrics.censuresPassed++
              if (guilty) {
                vf.conclaveStanding = clamp(vf.conclaveStanding + 8, 0, 100)
                vf.prestige = round2(vf.prestige + 7)
              } else {
                vf.conclaveStanding = clamp(vf.conclaveStanding - 4, 0, 100)
              }
            }
          }
          tickEvents.push(
            `Conclave Session CENSURED ${accused.name} (${guilty ? 'proven forbidden paradox' : 'political sanction'})!`,
          )
        }
      }
    }

    state.pendingCensureVotes = {}
    state.nextConclaveTick = state.tick + 1 + state.conclaveInterval
  }

  // Advance clock
  state.tick += 1

  if (tickEvents.length) {
    state.recentPublicEvents.push(...tickEvents.slice(0, 6))
    if (state.recentPublicEvents.length > 30) {
      state.recentPublicEvents = state.recentPublicEvents.slice(-30)
    }
  }

  const totalCollapse = state.realmStability <= 0 && state.riftStormCount >= 3
  if (totalCollapse) {
    tickEvents.push('TOTAL ARCANE CATACLYSM: The realm shattered under unchecked Paradox!')
  }
  state.done = state.tick >= state.maxTicks || totalCollapse

  return { tickEvents, done: state.done }
}

// ============================================================================
// scoreWorld(state)
// ============================================================================

export function scoreWorld(state) {
  const rows = state.factionOrder
    .map((fid) => {
      const f = state.factions[fid]
      const score = computeLiveScore(state, fid)
      const ownedNodes = state.nodes.filter((n) => n.ownerId === fid).length
      const controlledFlow = round2(state.nodes.filter((n) => n.ownerId === fid).reduce((s, n) => s + n.leylineFlow, 0))
      return {
        factionId: fid,
        name: f.name,
        style: f.style,
        score,
        metrics: {
          ...f.metrics,
          ownedNodes,
          controlledFlow,
          relics: f.relics,
          paradox: round2(f.paradox),
          conclaveStanding: round2(f.conclaveStanding),
          prestige: round2(f.prestige),
        },
      }
    })
    .sort((a, b) => b.score - a.score || a.factionId.localeCompare(b.factionId))

  const standings = rows.map((row, idx) => ({ ...row, rank: idx + 1 }))
  const winnerId = standings[0]?.factionId || null
  const summary =
    `${state.title} (${state.tick}/${state.maxTicks} ticks): Winner ${standings[0]?.name} (${standings[0]?.score} pts) | ` +
    `Paradox ${round2(state.globalParadox)}/${state.paradoxThreshold} | Rift Storms ${state.stats.totalRiftStorms} | ` +
    `Spells ${state.stats.totalSpellsResearched} | Rituals ${state.stats.totalRitualsCompleted} | Censures ${state.stats.totalCensuresPassed}`

  return { standings, winnerId, summary }
}

// ============================================================================
// baselineCodebase(worldSpec, factionId, style?)
// Supports: 'weak_baseline', 'balanced', 'leyline_architect', 'rift_heretic', 'conclave_warden'
// Uses `await ctx.delegate('archmage' | 'wardwright' | 'ritualist', ...)` and passes checkFactionDoctrine!
// ============================================================================

function makeWeakDoctrine() {
  return `
const actions: ActionProposal[] = [];
const myNodes = ctx.nodes.filter((n: any) => n.ownerId === ctx.factionId);
const posture = await ctx.delegate(
  'archmage',
  'Pick passive academy stance this tick.',
  ['idle_meditate', 'weak_ward', 'slow_channel'],
  { tick: ctx.tick, mana: ctx.resources.mana }
);
if (posture === 'weak_ward' && myNodes.length > 0 && ctx.resources.mana >= 12) {
  actions.push(ctx.act('cast_ward', { target: myNodes[0].id }));
} else if (posture === 'slow_channel' && myNodes.length > 0 && myNodes[0].neighbors.length > 0 && ctx.resources.mana >= 10) {
  actions.push(ctx.act('channel_leyline', { from: myNodes[0].id, target: myNodes[0].neighbors[0] }));
} else if (ctx.tick % 4 === 0 && myNodes.length > 0 && ctx.resources.mana >= 10) {
  actions.push(ctx.act('cast_ward', { target: myNodes[myNodes.length - 1].id }));
}
return actions;
`.trim()
}

function makeBalancedDoctrine() {
  return `
const actions: ActionProposal[] = [];
let mana = ctx.resources.mana || 0;
let lore = ctx.resources.lore || 0;
const myNodes = ctx.nodes.filter((n: any) => n.ownerId === ctx.factionId);
const myIds = new Set(myNodes.map((n: any) => n.id));
const horrors = (ctx.extra.horrors || []) as Array<any>;
const avail = (ctx.extra.availableResearch || {}) as Record<string, any>;

const grandPlan = await ctx.delegate(
  'archmage',
  'Choose primary arcane academy strategy for this tick.',
  ['research_and_ritual', 'expand_reliquaries', 'scry_and_censure'],
  { mana, lore, owned: myNodes.length, paradox: ctx.extra.globalParadox, horrors: horrors.length }
);

const defensePlan = await ctx.delegate(
  'wardwright',
  'Choose defensive & leyline stabilization priority.',
  ['ward_and_channel', 'dispel_threats', 'summon_guards'],
  { horrors: horrors.length, paradox: ctx.extra.globalParadox, constructs: ctx.extra.constructCount || 0 }
);

// 1. Accept any pending Concordat proposals or propose one to an orthodox rival
const pending = (ctx.extra.pendingConcordatProposals || []) as string[];
if (pending.length > 0) {
  actions.push(ctx.send(pending[0], 'We ratify the Concordat treaty for shared stability.', 'concordat'));
} else if (ctx.tick === 2 && ctx.visibleEnemies.length > 0) {
  const calm = [...ctx.visibleEnemies].sort((a: any, b: any) => (a.publicForbiddenExposure || 0) - (b.publicForbiddenExposure || 0))[0];
  if (calm) actions.push(ctx.send(calm.factionId, 'Proposing a Concordat pact against rift heresy.', 'concordat'));
}

// 2. Banish Astral Horrors immediately via dispel
if (horrors.length > 0 && mana >= 6) {
  actions.push(ctx.act('dispel', { target: horrors[0].nodeId }));
  mana -= 6;
}

// 3. Optimize leyline conduits: route Wells/outer nodes into Spires or Conclave Seat, or claim adjacent neutral nodes
const hub = myNodes.find((n: any) => n.type === 'grand_conclave_seat') || myNodes.find((n: any) => n.type === 'astral_spire') || myNodes[0];
const neutralAdj = ctx.nodes.find((n: any) => !n.ownerId && n.neighbors.some((nb: string) => myIds.has(nb)));
if (neutralAdj && mana >= 4) {
  const backNb = neutralAdj.neighbors.find((nb: string) => myIds.has(nb)) || neutralAdj.neighbors[0];
  actions.push(ctx.act('channel_leyline', { from: neutralAdj.id, target: backNb }));
  mana -= 4;
} else if (hub && mana >= 4) {
  const feeder = myNodes.find((n: any) => n.id !== hub.id && n.neighbors.includes(hub.id) && n.activeChannel !== hub.id);
  if (feeder) {
    actions.push(ctx.act('channel_leyline', { from: feeder.id, target: hub.id, amount: 2 }));
    mana -= 6;
  }
}

// 4. Research spell tree steadily (Warding -> Divination -> Conjuration -> Chronomancy)
const schoolOrder = ['warding', 'divination', 'conjuration', 'chronomancy'];
for (const sch of schoolOrder) {
  if (avail[sch] && mana >= 6 && lore >= 5) {
    actions.push(ctx.act('research_spell', { item: avail[sch].spellId }));
    mana -= 6;
    lore -= 5;
    break;
  }
}

// 5. Scry unscried rival academies to unmask hidden rituals & research
const unscried = ctx.visibleEnemies.find((e: any) => (e.scryLevel || 0) < 2);
if (unscried && mana >= 5 && (grandPlan === 'scry_and_censure' || ctx.tick % 2 === 1)) {
  actions.push(ctx.act('scry', { target: unscried.factionId }));
  mana -= 5;
}

// 6. Dispel any scried rival ritual!
const rivalWithRitual = ctx.visibleEnemies.find((e: any) => e.activeRitual && e.activeRitual.nodeId);
if (rivalWithRitual && mana >= 6) {
  actions.push(ctx.act('dispel', { target: rivalWithRitual.activeRitual.nodeId }));
  mana -= 6;
}

// 7. Summon construct guards if under cap
if ((ctx.extra.constructCount || 0) < 3 && hub && mana >= 9 && (defensePlan === 'summon_guards' || ctx.tick <= 5)) {
  actions.push(ctx.act('summon_construct', { target: hub.id, item: 'sentinel' }));
  mana -= 9;
}

// 8. Raid adjacent Sunken Reliquaries or Conclave Seat
const raidTarget = ctx.nodes
  .filter((n: any) => n.ownerId !== ctx.factionId && n.neighbors.some((nb: string) => myIds.has(nb)))
  .sort((a: any, b: any) => {
    const va = (a.type === 'sunken_reliquary' ? 40 : a.type === 'grand_conclave_seat' ? 50 : 15) + (a.ownerId ? -10 : 25);
    const vb = (b.type === 'sunken_reliquary' ? 40 : b.type === 'grand_conclave_seat' ? 50 : 15) + (b.ownerId ? -10 : 25);
    return vb - va;
  })[0];
if (raidTarget && mana >= 7 && (grandPlan === 'expand_reliquaries' || !raidTarget.ownerId || ctx.tick >= 4)) {
  actions.push(ctx.act('raid_reliquary', { target: raidTarget.id }));
  mana -= 7;
}

// 9. Advance Orthodox Rituals using dParadox stability margin (Aegis Sanctification if headroom tight, else Leyline Convergence)
const leyBal: any = ctx.extra.leyMatrix || {};
const dParBal: any = leyBal.dParadox || {};
const burnMarginsBal: Record<string, any> = dParBal.nodeBurnMargins || {};

// Flux-optimal leyline redirect from leyMatrix.bestRedirect when safe
if (leyBal.bestRedirect && !leyBal.bestRedirect.burnRisk && leyBal.bestRedirect.ownManaDelta > 0.3 && mana >= 4) {
  actions.push(ctx.act('channel_leyline', { from: leyBal.bestRedirect.fromId, target: leyBal.bestRedirect.targetId }));
  mana -= 4;
}

if (hub && mana >= 8 && lore >= 3) {
  const convDelta = dParBal.ritualDelta?.leyline_convergence;
  const needSanctify = (dParBal.headroom ?? 30) < 22 || convDelta?.wouldTriggerCataclysm;
  const wantRitual = needSanctify ? 'aegis_sanctification' : 'leyline_convergence';
  const ritId = ctx.extra.activeRitual ? ctx.extra.activeRitual.ritualId : wantRitual;
  const ritNode = ctx.extra.activeRitual ? ctx.extra.activeRitual.nodeId : hub.id;
  actions.push(ctx.act('invoke_ritual', { item: ritId, target: ritNode }));
  mana -= 8;
  lore -= 3;
}

// 10. Ward lowest burn-margin node via dParadox.nodeBurnMargins to prevent Mana Burn & raids
const exposed = myNodes
  .filter((n: any) => (burnMarginsBal[n.id]?.margin ?? 20) < 12 || (n.wardStrength || 0) < 42)
  .sort((a: any, b: any) => (burnMarginsBal[a.id]?.margin ?? 99) - (burnMarginsBal[b.id]?.margin ?? 99))[0];
if (exposed && mana >= 6) {
  actions.push(ctx.act('cast_ward', { target: exposed.id }));
  mana -= 6;
}

// 11. Cast Conclave Censure vote against highest-paradox rival before session
if (mana >= 3 && ctx.tick + 1 >= (ctx.extra.nextConclaveTick || 4) - 1) {
  const suspect = [...ctx.visibleEnemies].sort(
    (a: any, b: any) => ((b.paradox || 0) + (b.publicForbiddenExposure || 0)) - ((a.paradox || 0) + (a.publicForbiddenExposure || 0))
  )[0];
  const voteTarget = suspect && ((suspect.paradox || 0) >= 14 || (suspect.publicForbiddenExposure || 0) >= 14) ? suspect.factionId : 'sanctify';
  actions.push(ctx.act('censure_vote', { target: voteTarget }));
}

return actions;
`.trim()
}

function makeLeylineArchitectDoctrine() {
  return `
const actions: ActionProposal[] = [];
let mana = ctx.resources.mana || 0;
let lore = ctx.resources.lore || 0;
const myNodes = ctx.nodes.filter((n: any) => n.ownerId === ctx.factionId);
const myIds = new Set(myNodes.map((n: any) => n.id));
const avail = (ctx.extra.availableResearch || {}) as Record<string, any>;
const horrors = (ctx.extra.horrors || []) as Array<any>;

const gridPlan = await ctx.delegate(
  'archmage',
  'Choose leyline architecture optimization priority.',
  ['cascade_conduits', 'master_chronomancy', 'claim_conclave_seat'],
  { owned: myNodes.length, mana, lore, tick: ctx.tick }
);

const wardPlan = await ctx.delegate(
  'wardwright',
  'Choose surge protection & containment priority.',
  ['prevent_mana_burn', 'fortify_spires', 'banish_horrors'],
  { horrors: horrors.length, paradox: ctx.extra.globalParadox }
);

// 1. Accept Concordats to gain harmonic mana & peace while engineering the grid
const pending = (ctx.extra.pendingConcordatProposals || []) as string[];
if (pending.length > 0) {
  actions.push(ctx.send(pending[0], 'Aurelia accepts the Concordat for harmonic leyline flow.', 'concordat'));
}

// 2. Clear any horror threatening our conduits
const urgentHorror = horrors.find((h: any) => myIds.has(h.nodeId)) || horrors[0];
if (urgentHorror && mana >= 6) {
  actions.push(ctx.act('dispel', { target: urgentHorror.nodeId }));
  mana -= 6;
}

// 3. Identify primary sink (Conclave Seat -> Astral Spire -> Mirror Tower) and cascade upstream wells into it!
const primaryHub =
  myNodes.find((n: any) => n.type === 'grand_conclave_seat') ||
  myNodes.find((n: any) => n.type === 'astral_spire') ||
  myNodes.find((n: any) => n.type === 'mirror_tower') ||
  myNodes[0];

// Claim adjacent neutral Mana Wells, Mirror Towers, or Spires via conduit bending
const neutralTargets = ctx.nodes
  .filter((n: any) => !n.ownerId && n.neighbors.some((nb: string) => myIds.has(nb)))
  .sort((a: any, b: any) => {
    const sc = (x: any) => (x.type === 'mana_well' ? 50 : x.type === 'grand_conclave_seat' ? 60 : x.type === 'mirror_tower' ? 45 : x.type === 'astral_spire' ? 40 : 25);
    return sc(b) - sc(a);
  });

for (const nt of neutralTargets.slice(0, 2)) {
  if (mana < 4) break;
  const sink = nt.neighbors.find((nb: string) => myIds.has(nb)) || nt.neighbors[0];
  actions.push(ctx.act('channel_leyline', { from: nt.id, target: sink }));
  mana -= 4;
}

// Redirect owned Wells & Mirror Towers using exact 3-hop leyMatrix.fluxGain (flux-optimal routing!)
const leyArch: any = ctx.extra.leyMatrix || {};
const dParArch: any = leyArch.dParadox || {};
const burnMarginsArch: Record<string, any> = dParArch.nodeBurnMargins || {};
const frontierArch: any[] = leyArch.techFrontier || [];

if (leyArch.bestRedirect && !leyArch.bestRedirect.burnRisk && mana >= 6) {
  const surgeAmt = leyArch.bestRedirect.downstreamFluxMultiplier >= 1.85 ? 2 : 1;
  actions.push(ctx.act('channel_leyline', { from: leyArch.bestRedirect.fromId, target: leyArch.bestRedirect.targetId, amount: surgeAmt }));
  mana -= 4 + surgeAmt;
} else if (primaryHub && mana >= 6) {
  const misrouted = myNodes.find(
    (n: any) => n.id !== primaryHub.id && n.neighbors.includes(primaryHub.id) && n.activeChannel !== primaryHub.id
  );
  if (misrouted) {
    actions.push(ctx.act('channel_leyline', { from: misrouted.id, target: primaryHub.id, amount: 2 }));
    mana -= 6;
  }
}

// 4. Prioritize Chronomancy + Warding via techFrontier ROI & unlockDepth
const prefSchools = gridPlan === 'master_chronomancy'
  ? ['chronomancy', 'warding', 'divination', 'conjuration']
  : ['warding', 'chronomancy', 'conjuration', 'divination'];
const bestTech = frontierArch
  .filter((t: any) => !t.forbidden && t.paradoxSafe && prefSchools.includes(t.school))
  .sort((a: any, b: any) => (b.roiPerCost + (prefSchools[0] === b.school ? 0.5 : 0)) - (a.roiPerCost + (prefSchools[0] === a.school ? 0.5 : 0)))[0];
if (bestTech && mana >= 6 && lore >= 5) {
  actions.push(ctx.act('research_spell', { item: bestTech.spellId }));
  mana -= 6;
  lore -= 5;
} else {
  for (const sch of prefSchools) {
    if (avail[sch] && mana >= 6 && lore >= 5) {
      actions.push(ctx.act('research_spell', { item: avail[sch].spellId }));
      mana -= 6;
      lore -= 5;
      break;
    }
  }
}

// 5. Ward any node with negative or thin burn margin from dParadox.nodeBurnMargins!
const hotNode = myNodes
  .filter((n: any) => (burnMarginsArch[n.id]?.margin ?? 20) < 10 || (n.wardStrength || 0) < 35)
  .sort((a: any, b: any) => (burnMarginsArch[a.id]?.margin ?? 99) - (burnMarginsArch[b.id]?.margin ?? 99))[0];
if (hotNode && mana >= 6) {
  actions.push(ctx.act('cast_ward', { target: hotNode.id }));
  mana -= 6;
}

// 6. Invoke Leyline Convergence continuously (switching to Aegis Sanctification if dParadox warns of cataclysm!)
if (primaryHub && mana >= 8 && lore >= 3) {
  const convUnsafe = dParArch.ritualDelta?.leyline_convergence?.wouldTriggerCataclysm || (dParArch.headroom ?? 30) < 10;
  const ritId = ctx.extra.activeRitual ? ctx.extra.activeRitual.ritualId : (convUnsafe ? 'aegis_sanctification' : 'leyline_convergence');
  const ritNode = ctx.extra.activeRitual ? ctx.extra.activeRitual.nodeId : primaryHub.id;
  actions.push(ctx.act('invoke_ritual', { item: ritId, target: ritNode }));
  mana -= 8;
  lore -= 3;
}

// 7. Summon defensive constructs & raid adjacent Reliquaries or Conclave Seat
if ((ctx.extra.constructCount || 0) < 3 && primaryHub && mana >= 9) {
  actions.push(ctx.act('summon_construct', { target: primaryHub.id, item: 'sentinel' }));
  mana -= 9;
}
const raidNode = ctx.nodes
  .filter((n: any) => n.ownerId !== ctx.factionId && n.neighbors.some((nb: string) => myIds.has(nb)))
  .sort((a: any, b: any) => {
    const score = (x: any) => (x.type === 'grand_conclave_seat' ? 55 : x.type === 'sunken_reliquary' ? 45 : x.type === 'mana_well' ? 35 : 15) + (x.ownerId ? -12 : 20);
    return score(b) - score(a);
  })[0];
if (raidNode && mana >= 7) {
  actions.push(ctx.act('raid_reliquary', { target: raidNode.id }));
  mana -= 7;
}

// 8. Scry top enemy & vote to sanctify or censure reckless heretics
const enemy = ctx.visibleEnemies.find((e: any) => (e.scryLevel || 0) < 2);
if (enemy && mana >= 5 && ctx.tick % 3 === 1) {
  actions.push(ctx.act('scry', { target: enemy.factionId }));
  mana -= 5;
}
if (mana >= 3 && ctx.tick + 1 >= (ctx.extra.nextConclaveTick || 4) - 1) {
  const heretic = ctx.visibleEnemies.find((e: any) => (e.publicForbiddenExposure || 0) >= 16 || (e.paradox || 0) >= 18);
  actions.push(ctx.act('censure_vote', { target: heretic ? heretic.factionId : 'sanctify' }));
}

return actions;
`.trim()
}

function makeRiftHereticDoctrine() {
  return `
const actions: ActionProposal[] = [];
let mana = ctx.resources.mana || 0;
let lore = ctx.resources.lore || 0;
const myNodes = ctx.nodes.filter((n: any) => n.ownerId === ctx.factionId);
const myIds = new Set(myNodes.map((n: any) => n.id));
const avail = (ctx.extra.availableResearch || {}) as Record<string, any>;
const paradox = ctx.extra.globalParadox || 0;
const threshold = ctx.extra.paradoxThreshold || 66;

const riftPlan = await ctx.delegate(
  'ritualist',
  'Select forbidden ritual & spell theft plan.',
  ['rush_rift_ascension', 'spell_theft_raids', 'veil_and_eclipse'],
  { mana, lore, paradox, threshold, myParadox: ctx.resources.paradox }
);

const warPlan = await ctx.delegate(
  'archmage',
  'Select forbidden research & construct warfare focus.',
  ['forbidden_riftcraft', 'summon_riftbinders', 'ward_sanctum_veil'],
  { constructs: ctx.extra.constructCount || 0, spells: (ctx.extra.completedSpells || []).length }
);

// 1. Rush Forbidden Riftcraft (Void Siphon -> Soul Grimoire -> Abyssal Apotheosis) + Warding (Sanctum Veil!)
const schoolOrder = warPlan === 'ward_sanctum_veil'
  ? ['warding', 'forbidden_riftcraft', 'conjuration', 'chronomancy']
  : ['forbidden_riftcraft', 'conjuration', 'warding', 'chronomancy'];
for (const sch of schoolOrder) {
  if (avail[sch] && mana >= 6 && lore >= 5) {
    actions.push(ctx.act('research_spell', { item: avail[sch].spellId }));
    mana -= 6;
    lore -= 5;
    break;
  }
}

// 2. Claim adjacent Cursed Rifts, Reliquaries, or Wells via leyline channeling
const adjNeutral = ctx.nodes
  .filter((n: any) => !n.ownerId && n.neighbors.some((nb: string) => myIds.has(nb)))
  .sort((a: any, b: any) => {
    const val = (x: any) => (x.type === 'cursed_rift' ? 60 : x.type === 'sunken_reliquary' ? 48 : x.type === 'mana_well' ? 38 : 20);
    return val(b) - val(a);
  })[0];
if (adjNeutral && mana >= 4) {
  const sink = adjNeutral.neighbors.find((nb: string) => myIds.has(nb)) || adjNeutral.neighbors[0];
  actions.push(ctx.act('channel_leyline', { from: adjNeutral.id, target: sink }));
  mana -= 4;
}

// 3. Summon Riftbinders / Golems to dominate Arcane Duels & Spell Theft raids!
const home = myNodes.find((n: any) => n.type === 'cursed_rift') || myNodes[0];
if (home && (ctx.extra.constructCount || 0) < (ctx.extra.constructCap || 4) && mana >= 9) {
  actions.push(ctx.act('summon_construct', { target: home.id, item: 'riftbinder' }));
  mana -= 9;
}

// 4. Raid adjacent Sunken Reliquaries, Cursed Rifts, or rival Spires for Spell Theft!
const raidTarget = ctx.nodes
  .filter((n: any) => n.ownerId !== ctx.factionId && n.neighbors.some((nb: string) => myIds.has(nb)))
  .sort((a: any, b: any) => {
    const val = (x: any) =>
      (x.type === 'sunken_reliquary' ? 52 : x.type === 'cursed_rift' ? 48 : x.type === 'astral_spire' ? 36 : x.type === 'grand_conclave_seat' ? 44 : 18) +
      (x.ownerId ? 0 : 18);
    return val(b) - val(a);
  })[0];
if (raidTarget && mana >= 7) {
  actions.push(ctx.act('raid_reliquary', { target: raidTarget.id }));
  mana -= 7;
}

// 5. Ward ritual sanctum heavily so rival inquisitors cannot easily scry or dispel it!
const ritualHost = myNodes.find((n: any) => n.type === 'cursed_rift') || myNodes[0];
if (ritualHost && (ritualHost.wardStrength || 0) < 48 && mana >= 6) {
  actions.push(ctx.act('cast_ward', { target: ritualHost.id }));
  mana -= 6;
}

// 6. Invoke Forbidden Rituals using exact dParadox.ritualDelta headroom control!
const leyHer: any = ctx.extra.leyMatrix || {};
const dParHer: any = leyHer.dParadox || {};
if (ritualHost && mana >= 10 && lore >= 5) {
  const hasVoid = (ctx.extra.completedSpells || []).includes('void_siphon');
  const riftDelta = dParHer.ritualDelta?.rift_ascension;
  const eclipseDelta = dParHer.ritualDelta?.astral_eclipse;
  let pick = 'leyline_convergence';
  if (ctx.extra.activeRitual) {
    pick = ctx.extra.activeRitual.ritualId;
  } else if (riftDelta && !riftDelta.wouldTriggerCataclysm && (ritualHost.type === 'cursed_rift' || hasVoid) && riftPlan === 'rush_rift_ascension') {
    pick = 'rift_ascension';
  } else if (eclipseDelta && !eclipseDelta.wouldTriggerCataclysm) {
    pick = 'astral_eclipse';
  }
  const hostId = ctx.extra.activeRitual ? ctx.extra.activeRitual.nodeId : ritualHost.id;
  actions.push(ctx.act('invoke_ritual', { item: pick, target: hostId }));
  mana -= 10;
  lore -= 5;
}

// 7. Flux-optimal leyline routing via leyMatrix.bestRedirect
if (leyHer.bestRedirect && !leyHer.bestRedirect.burnRisk && mana >= 4) {
  actions.push(ctx.act('channel_leyline', { from: leyHer.bestRedirect.fromId, target: leyHer.bestRedirect.targetId }));
  mana -= 4;
} else if (myNodes.length >= 2 && mana >= 4) {
  const targetSink = ritualHost || myNodes[0];
  const src = myNodes.find((n: any) => n.id !== targetSink.id && n.neighbors.includes(targetSink.id) && n.activeChannel !== targetSink.id);
  if (src) {
    actions.push(ctx.act('channel_leyline', { from: src.id, target: targetSink.id }));
    mana -= 4;
  }
}

// 8. Deflect Conclave politics by voting against the strongest orthodox leader
if (mana >= 3 && ctx.tick + 1 >= (ctx.extra.nextConclaveTick || 4) - 1 && ctx.visibleEnemies.length > 0) {
  const topEnemy = [...ctx.visibleEnemies].sort((a: any, b: any) => (b.ownedNodes || 0) - (a.ownedNodes || 0))[0];
  if (topEnemy) actions.push(ctx.act('censure_vote', { target: topEnemy.factionId }));
}

return actions;
`.trim()
}

function makeConclaveWardenDoctrine() {
  return `
const actions: ActionProposal[] = [];
let mana = ctx.resources.mana || 0;
let lore = ctx.resources.lore || 0;
const myNodes = ctx.nodes.filter((n: any) => n.ownerId === ctx.factionId);
const myIds = new Set(myNodes.map((n: any) => n.id));
const avail = (ctx.extra.availableResearch || {}) as Record<string, any>;
const horrors = (ctx.extra.horrors || []) as Array<any>;

const inqPlan = await ctx.delegate(
  'wardwright',
  'Select Conclave Warden defense & inquisitorial priority.',
  ['scry_and_dispel', 'sanctify_paradox', 'ward_conclave_seat'],
  { horrors: horrors.length, paradox: ctx.extra.globalParadox, nextConclave: ctx.extra.nextConclaveTick }
);

const councilPlan = await ctx.delegate(
  'archmage',
  'Select research & Conclave diplomatic strategy.',
  ['divination_and_wards', 'forge_concordat', 'seize_conclave_seat'],
  { mana, lore, enemies: ctx.visibleEnemies.length, allies: ctx.visibleAllies.length }
);

// 1. Diplomacy: Forge Concordat treaties with low-paradox academies & share scried intel!
const pending = (ctx.extra.pendingConcordatProposals || []) as string[];
if (pending.length > 0) {
  actions.push(ctx.send(pending[0], 'The Wardens ratify this Concordat against forbidden chaos.', 'concordat'));
} else if (ctx.visibleAllies.length === 0 && ctx.tick <= 6 && ctx.visibleEnemies.length > 1) {
  const partner = [...ctx.visibleEnemies].sort((a: any, b: any) => (a.publicForbiddenExposure || 0) - (b.publicForbiddenExposure || 0))[0];
  if (partner && (partner.publicForbiddenExposure || 0) < 12) {
    actions.push(ctx.send(partner.factionId, 'Join our Conclave Concordat to contain rift heresy.', 'concordat'));
  }
}

// 2. Banish Astral Horrors immediately for Conclave Standing + Prestige!
if (horrors.length > 0 && mana >= 6) {
  actions.push(ctx.act('dispel', { target: horrors[0].nodeId }));
  mana -= 6;
}

// 3. Relentlessly scry rival academies (prioritizing highest exposure or unscried) to pierce Sanctum Veils!
const scryTarget = [...ctx.visibleEnemies].sort((a: any, b: any) => {
  const sa = (a.scryLevel < 2 ? 30 : 0) + (a.publicForbiddenExposure || 0);
  const sb = (b.scryLevel < 2 ? 30 : 0) + (b.publicForbiddenExposure || 0);
  return sb - sa;
})[0];
if (scryTarget && (scryTarget.scryLevel || 0) < 2 && mana >= 5) {
  actions.push(ctx.act('scry', { target: scryTarget.factionId }));
  mana -= 5;
}

// 4. Counter-dispel any exposed rival ritual (especially Forbidden ones!)
const ritEnemy = ctx.visibleEnemies.find((e: any) => e.activeRitual && e.activeRitual.nodeId);
if (ritEnemy && mana >= 6) {
  actions.push(ctx.act('dispel', { target: ritEnemy.activeRitual.nodeId }));
  mana -= 6;
  if (ctx.visibleAllies.length > 0) {
    actions.push(ctx.send(ctx.visibleAllies[0].factionId, 'Exposed forbidden ritual by ' + ritEnemy.name, 'intel'));
  }
}

// 5. Research Divination (Ley Astrolabe -> Mind Mirror -> Omniscience Lens) & Warding!
const schools = councilPlan === 'divination_and_wards'
  ? ['divination', 'warding', 'conjuration', 'chronomancy']
  : ['warding', 'divination', 'chronomancy', 'conjuration'];
for (const sch of schools) {
  if (avail[sch] && mana >= 6 && lore >= 5) {
    actions.push(ctx.act('research_spell', { item: avail[sch].spellId }));
    mana -= 6;
    lore -= 5;
    break;
  }
}

// 6. Claim adjacent Grand Conclave Seat, Mirror Towers, or neutral nodes via channel/raid
const adjTargets = ctx.nodes
  .filter((n: any) => n.ownerId !== ctx.factionId && n.neighbors.some((nb: string) => myIds.has(nb)))
  .sort((a: any, b: any) => {
    const val = (x: any) =>
      (x.type === 'grand_conclave_seat' ? 70 : x.type === 'mirror_tower' ? 48 : x.type === 'sunken_reliquary' ? 42 : x.type === 'astral_spire' ? 36 : 20) +
      (x.ownerId ? -14 : 24);
    return val(b) - val(a);
  });

const neutralGrab = adjTargets.find((n: any) => !n.ownerId);
if (neutralGrab && mana >= 4) {
  const sink = neutralGrab.neighbors.find((nb: string) => myIds.has(nb)) || neutralGrab.neighbors[0];
  actions.push(ctx.act('channel_leyline', { from: neutralGrab.id, target: sink }));
  mana -= 4;
} else if (adjTargets[0] && mana >= 7 && (adjTargets[0].type === 'grand_conclave_seat' || adjTargets[0].type === 'sunken_reliquary' || !adjTargets[0].ownerId)) {
  actions.push(ctx.act('raid_reliquary', { target: adjTargets[0].id }));
  mana -= 7;
}

// 7. Invoke Aegis Sanctification via dParadox Lyapunov drift or Leyline Convergence when realm is stable
const leyWar: any = ctx.extra.leyMatrix || {};
const dParWar: any = leyWar.dParadox || {};
const burnMarginsWar: Record<string, any> = dParWar.nodeBurnMargins || {};

if (leyWar.bestRedirect && !leyWar.bestRedirect.burnRisk && leyWar.bestRedirect.ownManaDelta > 0.3 && mana >= 4) {
  actions.push(ctx.act('channel_leyline', { from: leyWar.bestRedirect.fromId, target: leyWar.bestRedirect.targetId }));
  mana -= 4;
}

const sanctum = myNodes.find((n: any) => n.type === 'grand_conclave_seat') || myNodes.find((n: any) => n.type === 'mirror_tower') || myNodes[0];
if (sanctum && mana >= 8 && lore >= 3) {
  const want = (dParWar.headroom ?? 40) < 34 || (dParWar.dLyapunovDt ?? 0) > 0.03 || inqPlan === 'sanctify_paradox' ? 'aegis_sanctification' : 'leyline_convergence';
  const ritId = ctx.extra.activeRitual ? ctx.extra.activeRitual.ritualId : want;
  const ritNode = ctx.extra.activeRitual ? ctx.extra.activeRitual.nodeId : sanctum.id;
  actions.push(ctx.act('invoke_ritual', { item: ritId, target: ritNode }));
  mana -= 8;
  lore -= 3;
}

// 8. Summon Sentinels & Ward lowest burn-margin / key towers
if (sanctum && (ctx.extra.constructCount || 0) < 3 && mana >= 9) {
  actions.push(ctx.act('summon_construct', { target: sanctum.id, item: 'sentinel' }));
  mana -= 9;
}
const lowWard = myNodes
  .filter((n: any) => (burnMarginsWar[n.id]?.margin ?? 20) < 12 || (n.wardStrength || 0) < 46)
  .sort((a: any, b: any) => (burnMarginsWar[a.id]?.margin ?? 99) - (burnMarginsWar[b.id]?.margin ?? 99))[0];
if (lowWard && mana >= 6) {
  actions.push(ctx.act('cast_ward', { target: lowWard.id }));
  mana -= 6;
}

// 9. Cast Conclave Censure vote against exposed heretics!
if (mana >= 3 && ctx.tick + 1 >= (ctx.extra.nextConclaveTick || 4) - 1) {
  const heretic = [...ctx.visibleEnemies].sort(
    (a: any, b: any) => ((b.paradox || 0) * 1.5 + (b.publicForbiddenExposure || 0)) - ((a.paradox || 0) * 1.5 + (a.publicForbiddenExposure || 0))
  )[0];
  const vote = heretic && ((heretic.paradox || 0) >= 14 || (heretic.publicForbiddenExposure || 0) >= 14) ? heretic.factionId : 'sanctify';
  actions.push(ctx.act('censure_vote', { target: vote }));
}

return actions;
`.trim()
}

export function baselineCodebase(worldSpec, factionId, style = 'balanced') {
  const fSpec = worldSpec?.factions?.find((f) => f.id === factionId)
  const validStyles = new Set(['weak_baseline', 'balanced', 'leyline_architect', 'rift_heretic', 'conclave_warden'])
  const effStyle = validStyles.has(style) ? style : fSpec?.style && validStyles.has(fSpec.style) ? fSpec.style : 'balanced'

  let doctrine
  let directives
  let strategy

  if (effStyle === 'weak_baseline') {
    doctrine = makeWeakDoctrine()
    directives = {
      archmage: 'Prefer idle_meditate always. Avoid research_and_ritual and avoid expand_reliquaries.',
      wardwright: 'Prefer passive conservation. Avoid dispel_threats and avoid ward_and_channel.',
      ritualist: 'Avoid invoking rituals.',
      inquisitor: 'Avoid scrying or censure votes.',
      default: 'Prefer idle_meditate.',
    }
    strategy = `# Weak Academy Baseline\n- Passive academy that meditates instead of routing leylines, researching spells, or contesting reliquaries.\n`
  } else if (effStyle === 'leyline_architect') {
    doctrine = makeLeylineArchitectDoctrine()
    directives = {
      archmage: 'Prioritize cascade_conduits and master_chronomancy to flood spires with downstream mana; claim_conclave_seat.',
      wardwright: 'Prioritize prevent_mana_burn and fortify_spires; always banish_horrors threatening conduits.',
      ritualist: 'Focus on Leyline Convergence to permanently amplify conduit yields without paradox spikes.',
      inquisitor: 'Scry aggressive rivals and vote sanctify unless a heretic threatens a Rift Storm.',
      default: 'Prioritize cascade_conduits and prevent_mana_burn.',
    }
    strategy = `# Leyline Architect Playbook (${fSpec?.name || factionId})\n- Redirect upstream Mana Wells & Mirror Towers into owned Astral Spires and the Grand Conclave Seat.\n- Research Chronomancy + Warding early to harvest extreme downstream flow without Mana Burn.\n- Chain Leyline Convergence rituals and ratify defensive Concordats.\n`
  } else if (effStyle === 'rift_heretic') {
    doctrine = makeRiftHereticDoctrine()
    directives = {
      ritualist: 'Prioritize rush_rift_ascension and spell_theft_raids; use veil_and_eclipse when rivals scry.',
      archmage: 'Prioritize forbidden_riftcraft and summon_riftbinders; reinforce ward_sanctum_veil around ritual nodes.',
      wardwright: 'Fortify Cursed Rift sanctums to hide forbidden ritual stages behind Sanctum Veil.',
      inquisitor: 'Vote censure against leading orthodox wardens to fracture Conclave coalitions.',
      default: 'Prioritize rush_rift_ascension and forbidden_riftcraft.',
    }
    strategy = `# Rift Heretic Playbook (${fSpec?.name || factionId})\n- Rush Forbidden Riftcraft (Void Siphon -> Soul Grimoire -> Abyssal Apotheosis) and summon Riftbinders.\n- Raid Sunken Reliquaries and rival spires for Spell Theft while concealing forbidden rituals under high wards.\n- Time Rift Ascension and Astral Eclipse carefully against the global Paradox Cataclysm threshold.\n`
  } else if (effStyle === 'conclave_warden') {
    doctrine = makeConclaveWardenDoctrine()
    directives = {
      wardwright: 'Prioritize scry_and_dispel to shatter enemy rituals and banish horrors; favor sanctify_paradox and ward_conclave_seat.',
      archmage: 'Prioritize divination_and_wards and seize_conclave_seat; favor forge_concordat with orthodox allies.',
      ritualist: 'Focus on Aegis Sanctification to drain global paradox and earn Conclave Standing.',
      inquisitor: 'Always unmask hidden research and cast censure_vote against proven high-paradox heretics.',
      default: 'Prioritize scry_and_dispel and divination_and_wards.',
    }
    strategy = `# Conclave Warden Playbook (${fSpec?.name || factionId})\n- Research Divination (Mind Mirror / Omniscience Lens) and Warding to pierce rival Sanctum Veils.\n- Scry hidden forbidden rituals, shatter them with counter-dispel, and banish Astral Horrors.\n- Control the Grand Conclave Seat, build Concordats, and pass Censure decrees on exposed heretics.\n`
  } else {
    doctrine = makeBalancedDoctrine()
    directives = {
      archmage: 'Prioritize research_and_ritual and expand_reliquaries; use scry_and_censure against hidden threats.',
      wardwright: 'Prioritize ward_and_channel and dispel_threats; summon_guards to defend key spires.',
      ritualist: 'Invoke Leyline Convergence or Aegis Sanctification depending on global paradox.',
      inquisitor: 'Scry rivals before Conclave sessions and censure proven heretics.',
      default: 'Prioritize research_and_ritual and ward_and_channel.',
    }
    strategy = `# Balanced Arcane Academy Playbook (${fSpec?.name || factionId})\n- Combine leyline optimization, steady multi-school spell research, reliquary raids, and defensive warding.\n- Scry rivals to detect covert rituals, banish Astral Horrors, and balance Concordat diplomacy with Conclave votes.\n`
  }

  return { doctrine, directives, strategy }
}
