// Chronicle Forge: Autonomous Party Dungeon — Exact Tactical Grid Engine.
// Deterministic 11x9 chamber generator across 5 escalating floors, Into-the-Breach knockback
// collision physics (lava, acid, ice frictionless skid, pillars, walls, friendly-fire telegraph shifting),
// full Elemental Interaction Matrix (Chain Electroshock, Raging Inferno, Ice Skid, Brittle Crystal,
// Shatter, Corrosive Barrage, Thermal Shock, Vapor Blast), Hero Synergy Bonds, Between-Floor Branching
// Chambers, Generative Enchanted Relics & Miniboss Traits, and Floor 5 Chronomancer Phase-2 Chrono-Shift.

export const GRID_W = 11
export const GRID_H = 9

export const HERO_IDS = ['seraphina', 'orin', 'kira', 'bram']

export const SKILL_DEFS = {
  // Seraphina (Paladin)
  taunt_guard: { hero: 'seraphina', label: 'Taunt Guard', mana: 10, cd: 2, range: 0, kind: 'self' },
  shield_bash: { hero: 'seraphina', label: 'Shield Bash', mana: 10, cd: 1, range: 1, kind: 'enemy' },
  radiant_aegis: { hero: 'seraphina', label: 'Radiant Aegis', mana: 16, cd: 3, range: 0, kind: 'self' },
  solar_flare: { hero: 'seraphina', label: 'Solar Flare', mana: 14, cd: 2, range: 3, kind: 'pos_or_enemy', unlockable: true },
  // Orin (Arcanist)
  frost_nova: { hero: 'orin', label: 'Frost Nova', mana: 14, cd: 2, range: 4, kind: 'pos_or_enemy' },
  arcane_bolt: { hero: 'orin', label: 'Arcane Bolt', mana: 10, cd: 1, range: 5, kind: 'enemy' },
  blink_step: { hero: 'orin', label: 'Blink Step', mana: 10, cd: 2, range: 4, kind: 'pos' },
  chain_lightning: { hero: 'orin', label: 'Chain Lightning', mana: 14, cd: 2, range: 5, kind: 'enemy', unlockable: true },
  // Kira (Ranger)
  piercing_arrow: { hero: 'kira', label: 'Piercing Arrow', mana: 10, cd: 1, range: 6, kind: 'enemy' },
  snare_trap: { hero: 'kira', label: 'Snare Trap', mana: 10, cd: 2, range: 4, kind: 'pos' },
  volley: { hero: 'kira', label: 'Volley', mana: 16, cd: 3, range: 5, kind: 'pos_or_enemy' },
  frost_arrow: { hero: 'kira', label: 'Frost Arrow', mana: 12, cd: 2, range: 6, kind: 'enemy', unlockable: true },
  // Bram (Alchemist)
  healing_elixir: { hero: 'bram', label: 'Healing Elixir', mana: 12, cd: 1, range: 4, kind: 'ally' },
  acid_flask: { hero: 'bram', label: 'Acid Flask', mana: 12, cd: 2, range: 4, kind: 'pos_or_enemy' },
  smoke_bomb: { hero: 'bram', label: 'Smoke Bomb', mana: 14, cd: 3, range: 3, kind: 'pos_or_self' },
  alchemist_fire: { hero: 'bram', label: 'Alchemist Fire', mana: 14, cd: 2, range: 4, kind: 'pos_or_enemy', unlockable: true },
}

export const UNLOCKABLE_SKILL_BY_HERO = {
  seraphina: 'solar_flare',
  orin: 'chain_lightning',
  kira: 'frost_arrow',
  bram: 'alchemist_fire',
}

export const BOND_PAIRS = {
  orin_kira: {
    id: 'orin_kira',
    name: 'Frost & Feather',
    heroes: ['orin', 'kira'],
    banter: [
      'Orin: "Crystalline symmetry, Kira — shatter the seam!"',
      'Kira: "You freeze them stiff, I\'ll pin them to the wall!"',
    ],
  },
  seraphina_bram: {
    id: 'seraphina_bram',
    name: 'Iron & Vitriol',
    heroes: ['seraphina', 'bram'],
    banter: [
      'Bram: "Hold them right there, Seraphina — fresh vitriol incoming!"',
      'Seraphina: "Bram softens the armor, Dawnshield finishes the job!"',
    ],
  },
  orin_bram: {
    id: 'orin_bram',
    name: 'Cryo-Alchemy',
    heroes: ['orin', 'bram'],
    banter: [
      'Orin: "Acid plus absolute zero yields a delightfully Brittle Crystal!"',
      'Bram: "Sub-zero catalysis! Never try this in a cramped laboratory!"',
    ],
  },
  seraphina_kira: {
    id: 'seraphina_kira',
    name: 'Vanguard Volley',
    heroes: ['seraphina', 'kira'],
    banter: [
      'Seraphina: "Line \'em up with the shield, Kira!"',
      'Kira: "Knock \'em across the ice — my bow is already drawn!"',
    ],
  },
  seraphina_orin: {
    id: 'seraphina_orin',
    name: 'Glacial Bulwark',
    heroes: ['seraphina', 'orin'],
    banter: [
      'Orin: "A frictionless sheet of ice, Captain — do the honors."',
      'Seraphina: "Watch them skate straight into that pillar!"',
    ],
  },
  kira_bram: {
    id: 'kira_bram',
    name: 'Venom & Quiver',
    heroes: ['kira', 'bram'],
    banter: [
      'Bram: "Armor dissolved to tissue paper — fire away, Kira!"',
      'Kira: "Your flasks make every arrow feel like a ballista!"',
    ],
  },
}

export const BRANCH_ARCHETYPES = [
  {
    id: 'cursed_forge',
    title: 'Cursed Forge',
    icon: '🔥',
    tagline: 'Empower a hero skill (+8 power, -1 CD) at a blood-pact cost (-10 HP next floor).',
    accent: '#f97316',
  },
  {
    id: 'relic_peddler',
    title: 'Wandering Relic Peddler',
    icon: '✦',
    tagline: 'Claim a bespoke Enchanted Relic forged by Tinker for your chosen hero.',
    accent: '#a78bfa',
  },
  {
    id: 'arcane_library',
    title: 'Arcane Library',
    icon: '📖',
    tagline: 'Unlock a hidden 4th programmable Gambit skill (elemental synergy tier) for a hero.',
    accent: '#38bdf8',
  },
  {
    id: 'elite_ambush',
    title: 'Elite Ambush',
    icon: '⚔',
    tagline: 'Face an Elite Miniboss with a custom Tinker counter-trait for a rare Relic Chest & +15 party Shield!',
    accent: '#f43f5e',
  },
]

export const MINIBOSS_MECHANICS = ['thorns', 'frost_ward', 'acid_shield', 'blink_evade', 'inferno_aura', 'vampiric']

export const HERO_TEMPLATES = {
  seraphina: {
    id: 'seraphina',
    name: 'Seraphina',
    title: 'Dawnshield Paladin',
    role: 'paladin',
    color: '#e5b84b',
    accent: '#fef08a',
    maxHp: 125,
    maxMana: 45,
    armor: 5,
    attackPower: 16,
    attackRange: 1,
    moveRange: 3,
    kit: 'Paladin tank & knockback bruiser. Skills: shield_bash (range 1, 10m, cd 1, deals damage + 2-tile knockback into lava/acid/pillars & shifts telegraphs), taunt_guard (self, 10m, cd 2, +20 shield + taunts enemies), radiant_aegis (self, 16m, cd 3, +20 shield to self & nearby allies + cleanse).',
  },
  orin: {
    id: 'orin',
    name: 'Orin',
    title: 'Frostweave Arcanist',
    role: 'arcanist',
    color: '#38bdf8',
    accent: '#bae6fd',
    maxHp: 82,
    maxMana: 65,
    armor: 2,
    attackPower: 14,
    attackRange: 4,
    moveRange: 3,
    kit: 'Arcanist crowd-control & burst caster. Skills: frost_nova (range 4, 14m, cd 2, 3x3 freeze canceling enemy telegraphs + Thermal Shock on acid), arcane_bolt (range 5, 10m, cd 1, piercing bolt triggering +65% SHATTER AoE on frozen foes), blink_step (range 4, 10m, cd 2, teleport to passable tile + 8 shield).',
  },
  kira: {
    id: 'kira',
    name: 'Kira',
    title: 'Galebow Ranger',
    role: 'ranger',
    color: '#34d399',
    accent: '#a7f3d0',
    maxHp: 90,
    maxMana: 50,
    armor: 3,
    attackPower: 16,
    attackRange: 5,
    moveRange: 4,
    kit: 'Agile marksman & combo finisher. Skills: piercing_arrow (range 6, 10m, cd 1, pierces 2 foes, +50% armor-piercing vs acid or frozen), snare_trap (range 4, 10m, cd 2, lays rooting trap), volley (range 5, 16m, cd 3, 3x3 AoE triggering +55% CORROSIVE BARRAGE vs acid foes).',
  },
  bram: {
    id: 'bram',
    name: 'Bram',
    title: 'Gilded Alchemist',
    role: 'alchemist',
    color: '#a78bfa',
    accent: '#ddd6fe',
    maxHp: 96,
    maxMana: 60,
    armor: 3,
    attackPower: 13,
    attackRange: 4,
    moveRange: 3,
    kit: 'Support healer & corrosive debuffer. Skills: healing_elixir (range 4, 12m, cd 1, heals ally/self 34 HP + cleanses debuffs), acid_flask (range 4, 12m, cd 2, 3x3 acid shred + leaves acid puddle + Vapor Blast on lava), smoke_bomb (range 3, 14m, cd 3, 3x3 evasion smoke for allies + blinds foes).',
  },
}

export const RELICS = [
  { id: 'sunsteel_buckler', name: 'Sunsteel Buckler', effect: '+2 Armor & +5 knockback collision damage' },
  { id: 'frostcore_prism', name: 'Frostcore Prism', effect: '+4 skill power & +4 Mana regen per turn' },
  { id: 'viper_quiver', name: 'Viper Quiver', effect: '+4 attack power & +4 combo bonus damage' },
  { id: 'philosophers_vial', name: "Philosopher's Vial", effect: '+10 Healing Elixir power & +10 Max Mana' },
  { id: 'obsidian_greaves', name: 'Obsidian Greaves', effect: '+1 Move range & half hazard damage taken' },
  { id: 'chrono_signet', name: 'Chrono Signet', effect: '+15 Max HP & +3 skill power' },
  { id: 'aegis_band', name: 'Aegis Band', effect: '+14 Shield at the start of every floor' },
  { id: 'ember_focus', name: 'Ember Focus', effect: '+6 Elemental Combo bonus damage' },
]

export const ENEMY_TEMPLATES = {
  bone_archer: {
    kind: 'bone_archer',
    name: 'Bone Archer',
    hp: 46,
    armor: 1,
    attackPower: 13,
    attackRange: 5,
    moveRange: 2,
    boss: false,
    color: '#cbd5e1',
    accent: '#f87171',
    defaultSkill: 'line_lance',
  },
  crypt_warden: {
    kind: 'crypt_warden',
    name: 'Crypt Warden',
    hp: 68,
    armor: 4,
    attackPower: 16,
    attackRange: 1,
    moveRange: 2,
    boss: false,
    color: '#94a3b8',
    accent: '#f59e0b',
    defaultSkill: 'strike',
  },
  blight_slime: {
    kind: 'blight_slime',
    name: 'Blight Slime',
    hp: 58,
    armor: 2,
    attackPower: 14,
    attackRange: 2,
    moveRange: 2,
    boss: false,
    color: '#4ade80',
    accent: '#bef264',
    defaultSkill: 'strike',
  },
  plague_hexer: {
    kind: 'plague_hexer',
    name: 'Plague Hexer',
    hp: 52,
    armor: 1,
    attackPower: 15,
    attackRange: 4,
    moveRange: 2,
    boss: false,
    color: '#a3e635',
    accent: '#c084fc',
    defaultSkill: 'aoe_blast',
  },
  magma_golem: {
    kind: 'magma_golem',
    name: 'Magma Golem',
    hp: 88,
    armor: 5,
    attackPower: 20,
    attackRange: 1,
    moveRange: 2,
    boss: false,
    color: '#f97316',
    accent: '#fde047',
    defaultSkill: 'strike',
  },
  ember_imp: {
    kind: 'ember_imp',
    name: 'Ember Imp',
    hp: 54,
    armor: 1,
    attackPower: 15,
    attackRange: 4,
    moveRange: 3,
    boss: false,
    color: '#fb7185',
    accent: '#fb923c',
    defaultSkill: 'aoe_blast',
  },
  phase_blade: {
    kind: 'phase_blade',
    name: 'Phase Blade',
    hp: 74,
    armor: 3,
    attackPower: 21,
    attackRange: 2,
    moveRange: 3,
    boss: false,
    color: '#22d3ee',
    accent: '#e879f9',
    defaultSkill: 'strike',
  },
  mirror_mage: {
    kind: 'mirror_mage',
    name: 'Mirror Mage',
    hp: 66,
    armor: 2,
    attackPower: 18,
    attackRange: 5,
    moveRange: 2,
    boss: false,
    color: '#818cf8',
    accent: '#38bdf8',
    defaultSkill: 'line_lance',
  },
  runic_sentinel: {
    kind: 'runic_sentinel',
    name: 'Runic Sentinel',
    hp: 94,
    armor: 5,
    attackPower: 20,
    attackRange: 2,
    moveRange: 2,
    boss: false,
    color: '#fbbf24',
    accent: '#38bdf8',
    defaultSkill: 'strike',
  },
  chronomancer: {
    kind: 'chronomancer',
    name: 'The Chronomancer',
    hp: 165,
    armor: 5,
    attackPower: 24,
    attackRange: 5,
    moveRange: 3,
    boss: true,
    color: '#f43f5e',
    accent: '#fde047',
    defaultSkill: 'aoe_blast',
  },
}

export const FLOORS = [
  {
    floor: 1,
    name: 'Sunken Catacombs',
    theme: 'catacombs',
    subtitle: 'Torchlit ossuary of restless wardens, flooded pools, oil slicks, and frosted stone.',
    enemies: [
      { kind: 'crypt_warden', x: 7, y: 2 },
      { kind: 'crypt_warden', x: 7, y: 6 },
      { kind: 'bone_archer', x: 9, y: 3 },
      { kind: 'bone_archer', x: 9, y: 5 },
    ],
    pillars: [
      [4, 2],
      [4, 6],
      [6, 4],
    ],
    lava: [
      [8, 2],
      [8, 6],
      [5, 1],
    ],
    acid: [
      [5, 7],
      [6, 7],
    ],
    water: [
      [6, 2],
      [6, 3],
      [7, 3],
    ],
    oil: [
      [5, 5],
      [6, 5],
      [7, 5],
    ],
    ice: [
      [4, 4],
      [5, 4],
    ],
    kegs: [
      [7, 4],
      [8, 5],
    ],
    prisms: [
      [5, 3],
      [6, 6],
    ],
    shrines: [[2, 1]],
    chests: [[9, 1]],
  },
  {
    floor: 2,
    name: "Alchemist's Cistern",
    theme: 'cistern',
    subtitle: 'Bubbling emerald vats, flooded aqueducts, and volatile oil channels.',
    enemies: [
      { kind: 'blight_slime', x: 6, y: 2 },
      { kind: 'blight_slime', x: 6, y: 6 },
      { kind: 'plague_hexer', x: 8, y: 3 },
      { kind: 'plague_hexer', x: 9, y: 5 },
    ],
    pillars: [
      [4, 3],
      [4, 5],
      [7, 4],
    ],
    lava: [
      [5, 4],
      [8, 1],
    ],
    acid: [
      [6, 1],
      [7, 2],
      [7, 6],
      [6, 7],
      [8, 7],
    ],
    water: [
      [5, 2],
      [5, 3],
      [6, 3],
      [8, 4],
    ],
    oil: [
      [5, 5],
      [6, 5],
      [7, 5],
    ],
    ice: [
      [4, 2],
      [4, 6],
    ],
    kegs: [
      [6, 4],
      [8, 5],
    ],
    prisms: [
      [4, 4],
      [7, 3],
    ],
    shrines: [[1, 7]],
    chests: [[9, 7]],
  },
  {
    floor: 3,
    name: 'Obsidian Foundry',
    theme: 'foundry',
    subtitle: 'Molten channels, quenching water troughs, and oil-slick forge decks.',
    enemies: [
      { kind: 'magma_golem', x: 6, y: 3 },
      { kind: 'magma_golem', x: 6, y: 5 },
      { kind: 'ember_imp', x: 8, y: 2 },
      { kind: 'ember_imp', x: 9, y: 6 },
    ],
    pillars: [
      [3, 2],
      [3, 6],
      [7, 4],
    ],
    lava: [
      [5, 2],
      [5, 6],
      [7, 2],
      [7, 6],
      [8, 4],
      [9, 4],
    ],
    acid: [
      [4, 4],
    ],
    water: [
      [6, 1],
      [7, 1],
      [8, 1],
    ],
    oil: [
      [5, 3],
      [5, 4],
      [5, 5],
      [6, 4],
    ],
    ice: [
      [4, 3],
      [4, 5],
    ],
    kegs: [
      [7, 3],
      [7, 5],
    ],
    prisms: [
      [4, 2],
      [8, 5],
    ],
    shrines: [[2, 7]],
    chests: [[9, 1]],
  },
  {
    floor: 4,
    name: 'Mirror Sanctum',
    theme: 'sanctum',
    subtitle: 'Glacial runestone galleries where frictionless ice lanes meet flooded mirrors.',
    enemies: [
      { kind: 'phase_blade', x: 6, y: 2 },
      { kind: 'phase_blade', x: 6, y: 6 },
      { kind: 'mirror_mage', x: 8, y: 3 },
      { kind: 'mirror_mage', x: 9, y: 5 },
      { kind: 'phase_blade', x: 7, y: 4 },
    ],
    pillars: [
      [4, 2],
      [4, 4],
      [4, 6],
      [8, 4],
    ],
    lava: [
      [5, 1],
      [7, 1],
      [7, 7],
    ],
    acid: [
      [5, 7],
      [6, 3],
      [6, 5],
    ],
    water: [
      [7, 2],
      [7, 3],
      [8, 2],
      [7, 5],
    ],
    oil: [
      [6, 1],
      [6, 2],
    ],
    ice: [
      [5, 2],
      [5, 3],
      [5, 4],
      [5, 5],
      [5, 6],
    ],
    kegs: [
      [6, 4],
      [8, 5],
    ],
    prisms: [
      [4, 3],
      [4, 5],
      [8, 6],
    ],
    shrines: [[1, 1]],
    chests: [[9, 7]],
  },
  {
    floor: 5,
    name: 'Throne of the Architect',
    theme: 'throne',
    subtitle: 'The Chronomancer awaits amid magma trenches, elemental pools, and temporal rifts.',
    enemies: [
      { kind: 'chronomancer', x: 8, y: 4 },
      { kind: 'runic_sentinel', x: 6, y: 2 },
      { kind: 'runic_sentinel', x: 6, y: 6 },
      { kind: 'mirror_mage', x: 9, y: 2 },
      { kind: 'ember_imp', x: 9, y: 6 },
    ],
    pillars: [
      [4, 2],
      [4, 6],
      [7, 3],
      [7, 5],
    ],
    lava: [
      [5, 1],
      [6, 1],
      [7, 1],
      [5, 7],
      [6, 7],
      [7, 7],
    ],
    acid: [
      [5, 4],
      [8, 2],
      [8, 6],
    ],
    water: [
      [6, 3],
      [6, 4],
      [6, 5],
    ],
    oil: [
      [7, 2],
      [7, 6],
      [8, 3],
    ],
    ice: [
      [4, 3],
      [4, 4],
      [4, 5],
    ],
    kegs: [
      [5, 2],
      [5, 6],
      [8, 5],
    ],
    prisms: [
      [5, 3],
      [5, 5],
    ],
    shrines: [[1, 4]],
    chests: [
      [9, 1],
      [9, 7],
    ],
  },
]

export function mulberry32(seed = 1337) {
  let a = Number(seed) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function dist(a, b) {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y)
}

export function inBounds(x, y) {
  return x >= 0 && x < GRID_W && y >= 0 && y < GRID_H
}

export function tileAt(state, x, y) {
  if (!inBounds(x, y)) return null
  return state.tiles[y * GRID_W + x]
}

export function unitAt(state, x, y, excludeId = null) {
  for (const h of state.heroes) if (h.alive && h.id !== excludeId && h.x === x && h.y === y) return h
  for (const e of state.enemies) if (e.alive && e.id !== excludeId && e.x === x && e.y === y) return e
  return null
}

export function isPassable(state, x, y, excludeId = null) {
  const t = tileAt(state, x, y)
  if (!t) return false
  if (t.kind === 'wall' || t.kind === 'pillar' || t.kind === 'keg' || t.kind === 'prism') return false
  return !unitAt(state, x, y, excludeId)
}

export function isHazardTile(state, x, y) {
  const t = tileAt(state, x, y)
  return Boolean(
    t && (t.kind === 'lava' || t.kind === 'acid' || t.kind === 'snare' || t.kind === 'temporal_snare' || t.kind === 'time_rift'),
  )
}

/** 4-connected BFS returning all contiguous tiles of `kind` starting from (startX, startY). */
export function connectedTiles(state, startX, startY, kind) {
  const origin = tileAt(state, startX, startY)
  if (!origin || origin.kind !== kind) return []
  const visited = new Set([`${startX},${startY}`])
  const queue = [{ x: startX, y: startY }]
  const out = []
  while (queue.length) {
    const cur = queue.shift()
    out.push(cur)
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = cur.x + dx
      const ny = cur.y + dy
      const key = `${nx},${ny}`
      if (visited.has(key)) continue
      const nt = tileAt(state, nx, ny)
      if (nt && nt.kind === kind) {
        visited.add(key)
        queue.push({ x: nx, y: ny })
      }
    }
  }
  return out
}

function makeInitialBonds() {
  const out = {}
  for (const [id, def] of Object.entries(BOND_PAIRS)) {
    out[id] = {
      id,
      name: def.name,
      heroes: [...def.heroes],
      count: 0,
      level: 0,
      perk: 'Unawakened',
      bonusDamage: 0,
    }
  }
  return out
}

export function bondPairKey(a, b) {
  if (!a || !b || a === b) return null
  if (BOND_PAIRS[`${a}_${b}`]) return `${a}_${b}`
  if (BOND_PAIRS[`${b}_${a}`]) return `${b}_${a}`
  return null
}

function bondPerkForLevel(level) {
  if (level >= 3) return { perk: 'Soulbound Ascendance (+12 dmg, +6 MP, +8 Shield)', bonusDamage: 12, mana: 6, shield: 8 }
  if (level === 2) return { perk: 'Bond Resonance (+8 dmg, +4 MP)', bonusDamage: 8, mana: 4, shield: 0 }
  if (level === 1) return { perk: 'Bond Spark (+4 dmg)', bonusDamage: 4, mana: 0, shield: 0 }
  return { perk: 'Unawakened', bonusDamage: 0, mana: 0, shield: 0 }
}

/**
 * Record a Hero Synergy Bond combo when `finisherId` capitalizes on `setupId`'s setup on `target`.
 * Grants stackable Bond Perks, increments combo counter, emits golden bond tether FX, and posts custom banter.
 */
export function recordHeroSynergy(state, setupId, finisherId, target, reason = 'combo') {
  const key = bondPairKey(setupId, finisherId)
  if (!key || !state.bonds?.[key]) return { bonusDamage: 0, bond: null }
  const bond = state.bonds[key]
  const prevLevel = bond.level
  bond.count++
  bond.level = bond.count >= 5 ? 3 : bond.count >= 3 ? 2 : 1
  const perkInfo = bondPerkForLevel(bond.level)
  bond.perk = perkInfo.perk
  bond.bonusDamage = perkInfo.bonusDamage

  state.comboCounter = (state.comboCounter || 0) + 1
  state.floorStats.bondCombos = (state.floorStats.bondCombos || 0) + 1
  state.runStats.totalCombos = (state.runStats.totalCombos || 0) + 1

  const hA = state.heroes.find((h) => h.id === setupId)
  const hB = state.heroes.find((h) => h.id === finisherId)
  if (perkInfo.mana > 0) {
    for (const h of [hA, hB]) {
      if (h && h.alive) h.mana = Math.min(h.maxMana, h.mana + perkInfo.mana)
    }
  }
  if (perkInfo.shield > 0) {
    for (const h of [hA, hB]) {
      if (h && h.alive) h.statuses.shield = (h.statuses.shield || 0) + perkInfo.shield
    }
  }

  emitFx(state, {
    kind: 'bond_combo',
    fromX: hA?.x ?? target?.x ?? 4,
    fromY: hA?.y ?? target?.y ?? 4,
    toX: hB?.x ?? target?.x ?? 5,
    toY: hB?.y ?? target?.y ?? 4,
    bondName: bond.name,
    level: bond.level,
    text: `✦ ${bond.name} Lv.${bond.level}!`,
  })

  if (bond.level > prevLevel || bond.count % 2 === 1) {
    const def = BOND_PAIRS[key]
    const line = def.banter[(bond.count - 1) % def.banter.length]
    state.banter.unshift({
      id: Date.now() + Math.random(),
      turn: state.turn,
      floor: state.floor,
      heroId: finisherId,
      line,
      mood: 'combo',
      bondId: key,
    })
    if (state.banter.length > 18) state.banter.length = 18
  }

  logEvent(
    state,
    `SYNERGY BOND [${bond.name} Lv.${bond.level}]: ${hA?.name || setupId} → ${hB?.name || finisherId} (${reason})! +${bond.bonusDamage} bonus dmg (Streak ×${state.comboCounter})`,
    'combo',
    finisherId,
  )
  return { bonusDamage: bond.bonusDamage, bond }
}

/** Clamp and validate generatively forged Enchanted Relic + Miniboss Trait from Tinker encounter_forge.nl. */
export function sanitizeForgedEncounter(raw, nextFloor = 2, existingRelicIds = []) {
  const clamp = (v, lo, hi, fallback = 0) => {
    const n = Number(v)
    if (!Number.isFinite(n)) return fallback
    return Math.max(lo, Math.min(hi, Math.round(n)))
  }
  const slug = (s, fallback) =>
    String(s || fallback)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 36) || fallback

  const rIn = raw?.relic && typeof raw.relic === 'object' ? raw.relic : {}
  const targetHero = HERO_IDS.includes(rIn.targetHero) ? rIn.targetHero : HERO_IDS[(nextFloor - 1) % HERO_IDS.length]
  let id = slug(rIn.id || rIn.name, `forged_relic_f${nextFloor}`)
  if (existingRelicIds.includes(id)) id = `${id}_f${nextFloor}`

  const sb = rIn.statBonus && typeof rIn.statBonus === 'object' ? rIn.statBonus : {}
  const statBonus = {
    maxHp: clamp(sb.maxHp, 0, 22, 0),
    maxMana: clamp(sb.maxMana, 0, 16, 0),
    armor: clamp(sb.armor, 0, 2, 0),
    attackPower: clamp(sb.attackPower, 0, 5, 0),
    skillPower: clamp(sb.skillPower, 0, 6, 0),
    moveRange: clamp(sb.moveRange, 0, 1, 0),
    comboBonus: clamp(sb.comboBonus, 0, 8, 0),
  }
  if (Object.values(statBonus).every((v) => v === 0)) {
    statBonus.skillPower = 4
    statBonus.comboBonus = 5
  }
  const parts = []
  if (statBonus.maxHp) parts.push(`+${statBonus.maxHp} Max HP`)
  if (statBonus.maxMana) parts.push(`+${statBonus.maxMana} Max Mana`)
  if (statBonus.armor) parts.push(`+${statBonus.armor} Armor`)
  if (statBonus.attackPower) parts.push(`+${statBonus.attackPower} Attack`)
  if (statBonus.skillPower) parts.push(`+${statBonus.skillPower} Skill Power`)
  if (statBonus.moveRange) parts.push(`+${statBonus.moveRange} Move`)
  if (statBonus.comboBonus) parts.push(`+${statBonus.comboBonus} Elemental Combo dmg`)

  const relic = {
    id,
    name: String(rIn.name || 'Stormcoil Reliquary').trim().slice(0, 48),
    flavor: String(rIn.flavor || 'Tempered in elemental lightning and alchemical fire.').trim().slice(0, 140),
    targetHero,
    statBonus,
    effect: String(rIn.effectText || parts.join(' & ')).trim().slice(0, 120),
    effectText: String(rIn.effectText || parts.join(' & ')).trim().slice(0, 120),
    forged: true,
    floor: nextFloor,
  }

  const mIn = raw?.minibossTrait && typeof raw.minibossTrait === 'object' ? raw.minibossTrait : {}
  const mechanic = MINIBOSS_MECHANICS.includes(mIn.mechanic)
    ? mIn.mechanic
    : MINIBOSS_MECHANICS[(nextFloor + 1) % MINIBOSS_MECHANICS.length]
  const minibossTrait = {
    id: slug(mIn.id || mIn.name, `trait_f${nextFloor}`),
    name: String(mIn.name || 'Refractive Carapace').trim().slice(0, 44),
    description: String(mIn.description || `Miniboss channels ${mechanic.replace('_', ' ')} to disrupt party combos.`).trim().slice(0, 140),
    counterReason: String(mIn.counterReason || 'Crafted to challenge your dominant floor clearing routine.').trim().slice(0, 140),
    bonusHp: clamp(mIn.bonusHp, 12, 36, 18 + nextFloor * 3),
    bonusArmor: clamp(mIn.bonusArmor, 0, 2, 1),
    bonusAttack: clamp(mIn.bonusAttack, 1, 5, 2),
    mechanic,
  }

  const curatorNote = String(raw?.curatorNote || `The Chronicle Forge tempers ${relic.name} — yet ${minibossTrait.name} awaits below.`).trim().slice(0, 180)
  return { relic, minibossTrait, curatorNote, floor: nextFloor }
}

/** Equip a standard or generatively forged relic onto a hero and apply immediate stat bonuses. */
export function applyRelicToHero(state, hero, relic) {
  if (!hero || !relic) return false
  if (!hero.relics.includes(relic.id)) hero.relics.push(relic.id)
  if (relic.forged && !state.forgedRelics.some((r) => r.id === relic.id)) {
    state.forgedRelics.push(relic)
  }
  if (relic.id === 'sunsteel_buckler') hero.armor += 2
  if (relic.id === 'philosophers_vial') {
    hero.maxMana += 10
    hero.mana += 10
  }
  if (relic.id === 'chrono_signet') {
    hero.maxHp += 15
    hero.hp += 15
  }
  if (relic.statBonus) {
    if (relic.statBonus.maxHp) {
      hero.maxHp += relic.statBonus.maxHp
      hero.hp += relic.statBonus.maxHp
    }
    if (relic.statBonus.maxMana) {
      hero.maxMana += relic.statBonus.maxMana
      hero.mana += relic.statBonus.maxMana
    }
    if (relic.statBonus.armor) hero.armor += relic.statBonus.armor
    if (relic.statBonus.attackPower) hero.attackPower += relic.statBonus.attackPower
    if (relic.statBonus.moveRange) hero.moveRange += relic.statBonus.moveRange
  }
  state.runStats.relicsLooted++
  return true
}

export function getHeroForgedBonuses(state, hero) {
  let skillPower = 0
  let comboBonus = 0
  for (const rId of hero.relics || []) {
    const forged = (state.forgedRelics || []).find((r) => r.id === rId)
    if (forged?.statBonus) {
      skillPower += forged.statBonus.skillPower || 0
      comboBonus += forged.statBonus.comboBonus || 0
    }
  }
  return { skillPower, comboBonus }
}

export function applyMinibossTraitToEnemy(enemy, trait) {
  if (!enemy || !trait) return
  enemy.elite = true
  enemy.trait = trait
  enemy.maxHp += trait.bonusHp || 18
  enemy.hp = enemy.maxHp
  enemy.armor += trait.bonusArmor || 1
  enemy.attackPower += trait.bonusAttack || 2
  if (!enemy.boss && !enemy.name.includes('[')) {
    enemy.name = `${enemy.name} [${trait.name}]`
  }
}

export function generateBranchChoices(state) {
  if (state.floor >= FLOORS.length) return []
  return BRANCH_ARCHETYPES.map((b) => ({
    ...b,
    available: true,
    nextFloor: state.floor + 1,
  }))
}

/** Apply a player's Between-Floor Branching Chamber choice (Cursed Forge, Relic Peddler, Arcane Library, or Elite Ambush). */
export function applyBranchChoice(state, { branchId, heroId = null, skillName = null } = {}) {
  const valid = BRANCH_ARCHETYPES.find((b) => b.id === branchId)
  if (!valid) return { ok: false, error: `Unknown chamber branch "${branchId}".` }

  const pickHero = () => {
    if (heroId && HERO_IDS.includes(heroId)) return state.heroes.find((h) => h.id === heroId)
    return state.heroes.find((h) => h.alive) || state.heroes[0]
  }

  let rewardSummary = ''
  let detail = {}

  if (branchId === 'cursed_forge') {
    const hero = pickHero()
    const heroSkills = Object.entries(SKILL_DEFS)
      .filter(([, s]) => s.hero === hero.id && (!s.unlockable || hero.unlockedSkills.includes(skillName)))
      .map(([k]) => k)
    const chosenSkill =
      skillName && heroSkills.includes(skillName)
        ? skillName
        : heroSkills.find((k) => !hero.upgradedSkills.includes(k)) || heroSkills[0]
    if (!hero.upgradedSkills.includes(chosenSkill)) hero.upgradedSkills.push(chosenSkill)
    hero.cursedNextFloor = true
    const label = SKILL_DEFS[chosenSkill]?.label || chosenSkill
    rewardSummary = `${hero.name}'s ${label} forged (+8 power, -1 CD) — Blood Pact (-10 HP entering next floor).`
    detail = { heroId: hero.id, skillName: chosenSkill, skillLabel: label }
    logEvent(state, `Cursed Forge: ${rewardSummary}`, 'forge', hero.id)
    emitFx(state, { kind: 'forge', heroId: hero.id, text: `🔥 ${label}+ Forged!` })
  } else if (branchId === 'relic_peddler') {
    const pendingRelic = state.pendingForge?.relic
    const chosenHeroId = heroId && HERO_IDS.includes(heroId) ? heroId : pendingRelic?.targetHero || 'orin'
    const hero = state.heroes.find((h) => h.id === chosenHeroId) || state.heroes[0]
    let relic = pendingRelic
    if (!relic) {
      const poolId = state.relicPool.shift() || RELICS[state.runStats.relicsLooted % RELICS.length].id
      relic = RELICS.find((r) => r.id === poolId) || RELICS[0]
    }
    applyRelicToHero(state, hero, relic)
    rewardSummary = `${hero.name} acquired ${relic.name} (${relic.effect || relic.effectText}) from the Wandering Relic Peddler!`
    detail = { heroId: hero.id, relic }
    logEvent(state, `Relic Peddler: ${rewardSummary}`, 'relic', hero.id)
    emitFx(state, { kind: 'chest', x: hero.x, y: hero.y, text: relic.name })
  } else if (branchId === 'arcane_library') {
    const hero =
      heroId && HERO_IDS.includes(heroId)
        ? state.heroes.find((h) => h.id === heroId)
        : state.heroes.find((h) => !h.unlockedSkills.includes(UNLOCKABLE_SKILL_BY_HERO[h.id])) || state.heroes[0]
    const unlockSkill = UNLOCKABLE_SKILL_BY_HERO[hero.id]
    const already = hero.unlockedSkills.includes(unlockSkill)
    if (!already) hero.unlockedSkills.push(unlockSkill)
    else {
      hero.maxMana += 10
      hero.mana += 10
    }
    const label = SKILL_DEFS[unlockSkill]?.label || unlockSkill
    rewardSummary = already
      ? `${hero.name} studied arcane tomes (+10 Max Mana; ${label} already unlocked).`
      : `${hero.name} unlocked programmable Gambit skill: ${label} (\`${unlockSkill}\`)!`
    detail = { heroId: hero.id, skillName: unlockSkill, skillLabel: label, alreadyUnlocked: already }
    logEvent(state, `Arcane Library: ${rewardSummary}`, 'forge', hero.id)
    emitFx(state, { kind: 'forge', heroId: hero.id, text: `📖 Unlocked ${label}!` })
  } else if (branchId === 'elite_ambush') {
    state.pendingEliteAmbush = true
    for (const h of state.heroes) {
      if (h.alive) h.statuses.shield = (h.statuses.shield || 0) + 15
    }
    rewardSummary = 'Elite Ambush armed! An Elite Miniboss with a custom counter-trait will guard a bonus Rare Relic Chest on the next floor (+15 Party Shield).'
    detail = { eliteAmbush: true, trait: state.pendingForge?.minibossTrait || null }
    logEvent(state, `Elite Ambush: ${rewardSummary}`, 'boss')
  }

  state.chosenBranch = {
    id: branchId,
    title: valid.title,
    floor: state.floor,
    rewardSummary,
    detail,
  }
  return { ok: true, branch: state.chosenBranch, rewardSummary }
}

function makeHero(id, x, y) {
  const tpl = HERO_TEMPLATES[id]
  return {
    id: tpl.id,
    name: tpl.name,
    title: tpl.title,
    role: tpl.role,
    color: tpl.color,
    accent: tpl.accent,
    x,
    y,
    hp: tpl.maxHp,
    maxHp: tpl.maxHp,
    mana: tpl.maxMana,
    maxMana: tpl.maxMana,
    ap: 1,
    armor: tpl.armor,
    attackPower: tpl.attackPower,
    attackRange: tpl.attackRange,
    moveRange: tpl.moveRange,
    alive: true,
    cooldowns: {},
    statuses: {},
    relics: [],
    unlockedSkills: [],
    upgradedSkills: [],
    cursedNextFloor: false,
    stats: {
      damageDealt: 0,
      damageTaken: 0,
      healingDone: 0,
      hazardPushes: 0,
      combosTriggered: 0,
      kills: 0,
      skillsUsed: {},
    },
    lastDecision: null,
    lastActionSummary: 'Ready at chamber gate',
  }
}

function makeEnemy(def, idx, floor) {
  const tpl = ENEMY_TEMPLATES[def.kind]
  const scale = 1 + (floor - 1) * 0.06
  const maxHp = Math.round(tpl.hp * scale)
  return {
    id: `${def.kind}_${floor}_${idx + 1}`,
    kind: tpl.kind,
    name: tpl.boss ? tpl.name : `${tpl.name} ${idx + 1}`,
    x: def.x,
    y: def.y,
    hp: maxHp,
    maxHp,
    armor: tpl.armor,
    attackPower: Math.round(tpl.attackPower * scale),
    attackRange: tpl.attackRange,
    moveRange: tpl.moveRange,
    boss: Boolean(tpl.boss),
    elite: false,
    phase: 1,
    phase2Triggered: false,
    trait: null,
    lastSetupBy: null,
    evadeUsedRound: -1,
    trapCooldown: 0,
    color: tpl.color,
    accent: tpl.accent,
    defaultSkill: tpl.defaultSkill,
    alive: true,
    statuses: {},
    intent: null,
    lastActionSummary: 'Scanning intruders',
  }
}

function buildFloorTiles(floorDef, rng) {
  const tiles = []
  for (let y = 0; y < GRID_H; y++) {
    for (let x = 0; x < GRID_W; x++) {
      const border = x === 0 || y === 0 || x === GRID_W - 1 || y === GRID_H - 1
      // Keep playable inner chamber 1..9 x 1..7, with decorative outer dungeon walls
      tiles.push({
        x,
        y,
        kind: border ? 'wall' : 'floor',
        hp: border ? 999 : 0,
        charges: 0,
        opened: false,
        rune: !border && rng() < 0.14 ? Math.floor(rng() * 3) + 1 : 0,
      })
    }
  }
  const setTile = (x, y, patch) => {
    if (!inBounds(x, y)) return
    Object.assign(tiles[y * GRID_W + x], patch)
  }
  for (const [x, y] of floorDef.pillars) setTile(x, y, { kind: 'pillar', hp: 20 })
  for (const [x, y] of floorDef.lava) setTile(x, y, { kind: 'lava' })
  for (const [x, y] of floorDef.acid) setTile(x, y, { kind: 'acid' })
  for (const [x, y] of floorDef.water || []) setTile(x, y, { kind: 'water' })
  for (const [x, y] of floorDef.oil || []) setTile(x, y, { kind: 'oil' })
  for (const [x, y] of floorDef.ice || []) setTile(x, y, { kind: 'ice' })
  for (const [x, y] of floorDef.kegs || []) setTile(x, y, { kind: 'keg', hp: 10 })
  for (const [x, y] of floorDef.prisms || []) setTile(x, y, { kind: 'prism', hp: 40 })
  for (const [x, y] of floorDef.shrines) setTile(x, y, { kind: 'shrine', charges: 2 })
  for (const [x, y] of floorDef.chests) setTile(x, y, { kind: 'chest', opened: false })
  return tiles
}

const HERO_STARTS = [
  ['seraphina', 3, 4],
  ['orin', 2, 3],
  ['kira', 2, 5],
  ['bram', 1, 4],
]

export function emitFx(state, fx) {
  state.fxSeq = (state.fxSeq || 0) + 1
  const item = { id: state.fxSeq, at: Date.now(), ...fx }
  state.fx.push(item)
  if (state.fx.length > 48) state.fx.shift()
  return item
}

export function logEvent(state, text, kind = 'combat', actorId = null) {
  state.logSeq = (state.logSeq || 0) + 1
  const entry = { id: state.logSeq, turn: state.turn, floor: state.floor, kind, actorId, text }
  state.log.unshift(entry)
  if (state.log.length > 60) state.log.length = 60
  if (kind === 'combo' || kind === 'hazard' || kind === 'relic' || kind === 'boss' || kind === 'kill') {
    state.highlights.unshift(text)
    if (state.highlights.length > 14) state.highlights.length = 14
  }
  return entry
}

export function createDungeon({ seed = 4180, floor = 1 } = {}) {
  const floorNum = Math.max(1, Math.min(FLOORS.length, Number(floor) || 1))
  const rng = mulberry32(Number(seed) + floorNum * 97)
  const floorDef = FLOORS[floorNum - 1]
  const heroes = HERO_STARTS.map(([id, x, y]) => makeHero(id, x, y))
  const state = {
    seed: Number(seed) || 4180,
    floor: floorNum,
    floorName: floorDef.name,
    floorSubtitle: floorDef.subtitle,
    floorTheme: floorDef.theme,
    turn: 1,
    status: 'playing',
    tiles: buildFloorTiles(floorDef, rng),
    heroes,
    enemies: floorDef.enemies.map((e, i) => makeEnemy(e, i, floorNum)),
    turnQueue: [],
    activeActorId: null,
    activePhase: 'heroes',
    relicPool: RELICS.map((r) => r.id),
    forgedRelics: [],
    pendingForge: null,
    branchChoices: [],
    chosenBranch: null,
    pendingEliteAmbush: false,
    bonds: makeInitialBonds(),
    comboCounter: 0,
    partySetups: [],
    setupSeq: 0,
    lastComboCallout: null,
    calloutSeq: 0,
    chronoShiftTriggered: false,
    chronoShiftPending: false,
    floorStats: {
      hazardKnockbacks: 0,
      shatterCombos: 0,
      corrosiveCombos: 0,
      thermalShocks: 0,
      vaporBlasts: 0,
      chainElectroshocks: 0,
      ragingInfernos: 0,
      iceSkids: 0,
      brittleCrystals: 0,
      bondCombos: 0,
      kegDetonations: 0,
      dominoChains: 0,
      prismDeflections: 0,
      coordinatedFinishers: 0,
      dmTrapsPlaced: 0,
      dmHeroPushes: 0,
      rangedKites: 0,
      enemiesDefeated: 0,
      chestsOpened: 0,
      shrinesUsed: 0,
    },
    runStats: {
      floorsCleared: 0,
      totalDamage: 0,
      totalHealing: 0,
      totalKnockbacks: 0,
      totalCombos: 0,
      totalKills: 0,
      relicsLooted: 0,
    },
    highlights: [],
    log: [],
    fx: [],
    fxSeq: 0,
    logSeq: 0,
    banter: [],
    dmAdaptation: {
      floor: floorNum,
      doctrineTitle: 'Baseline Chamber Guard',
      diagnosis: 'Observing party opening patterns on Floor 1.',
      taunt: 'Step into the Sunken Catacombs, little pawns. Let me measure your gambits.',
    },
  }
  seedInitialTelegraphs(state)
  rebuildTurnQueue(state)
  logEvent(state, `Entered Floor ${floorNum}: ${floorDef.name}.`, 'floor')
  return state
}

export function advanceToNextFloor(state) {
  if (state.floor >= FLOORS.length) {
    state.status = 'victory'
    return state
  }
  const nextFloor = state.floor + 1
  const floorDef = FLOORS[nextFloor - 1]
  const rng = mulberry32(state.seed + nextFloor * 97)
  state.floor = nextFloor
  state.floorName = floorDef.name
  state.floorSubtitle = floorDef.subtitle
  state.floorTheme = floorDef.theme
  state.turn = 1
  state.status = 'playing'
  state.tiles = buildFloorTiles(floorDef, rng)
  state.enemies = floorDef.enemies.map((e, i) => makeEnemy(e, i, nextFloor))
  state.chronoShiftTriggered = false
  state.chronoShiftPending = false
  state.branchChoices = []
  state.partySetups = []
  state.lastComboCallout = null

  // Apply generative Miniboss Trait & optional Elite Ambush bonus chest
  const forgedTrait = state.pendingForge?.minibossTrait || null
  if (forgedTrait && state.enemies.length) {
    const targetMiniboss = state.enemies.find((e) => e.boss) || state.enemies[0]
    applyMinibossTraitToEnemy(targetMiniboss, forgedTrait)
    logEvent(state, `Elite Threat: ${targetMiniboss.name} bears "${forgedTrait.name}" (${forgedTrait.description})!`, 'boss')
  }
  if (state.pendingEliteAmbush) {
    // Spawn an extra Elite guard & a guaranteed Rare Relic Chest!
    const ambusher = makeEnemy({ kind: nextFloor >= 4 ? 'runic_sentinel' : 'phase_blade', x: 8, y: 4 }, state.enemies.length, nextFloor)
    if (forgedTrait) applyMinibossTraitToEnemy(ambusher, forgedTrait)
    else {
      ambusher.elite = true
      ambusher.maxHp += 20
      ambusher.hp = ambusher.maxHp
      ambusher.name = `${ambusher.name} [Elite]`
    }
    state.enemies.push(ambusher)
    const chestTile = tileAt(state, 5, 4)
    if (chestTile && chestTile.kind !== 'wall' && chestTile.kind !== 'pillar') {
      chestTile.kind = 'chest'
      chestTile.opened = false
    }
    logEvent(state, `Elite Ambush sprung! ${ambusher.name} guards a bonus Rare Relic Chest!`, 'boss')
    state.pendingEliteAmbush = false
  }
  state.chosenBranch = null

  state.floorStats = {
    hazardKnockbacks: 0,
    shatterCombos: 0,
    corrosiveCombos: 0,
    thermalShocks: 0,
    vaporBlasts: 0,
    chainElectroshocks: 0,
    ragingInfernos: 0,
    iceSkids: 0,
    brittleCrystals: 0,
    bondCombos: 0,
    kegDetonations: 0,
    dominoChains: 0,
    prismDeflections: 0,
    coordinatedFinishers: 0,
    dmTrapsPlaced: 0,
    dmHeroPushes: 0,
    rangedKites: 0,
    enemiesDefeated: 0,
    chestsOpened: 0,
    shrinesUsed: 0,
  }
  state.highlights = []

  // Campfire recovery between floors + reposition heroes cleanly at chamber gate
  for (const [id, x, y] of HERO_STARTS) {
    const h = state.heroes.find((u) => u.id === id)
    if (!h) continue
    h.x = x
    h.y = y
    if (!h.alive) {
      h.alive = true
      h.hp = Math.round(h.maxHp * 0.45)
    } else {
      h.hp = Math.min(h.maxHp, h.hp + Math.round(h.maxHp * 0.35))
    }
    if (h.cursedNextFloor) {
      h.hp = Math.max(15, h.hp - 10)
      h.cursedNextFloor = false
    }
    h.mana = Math.min(h.maxMana, h.mana + Math.round(h.maxMana * 0.6))
    h.cooldowns = {}
    const carriedShield = h.statuses?.shield || 0
    h.statuses = {}
    if (h.relics.includes('aegis_band')) h.statuses.shield = 14
    if (carriedShield > 0 && state.enemies.some((e) => e.elite)) {
      h.statuses.shield = (h.statuses.shield || 0) + Math.min(15, carriedShield)
    }
    h.lastActionSummary = `Entered ${floorDef.name}`
  }

  seedInitialTelegraphs(state)
  rebuildTurnQueue(state)
  logEvent(state, `Descended to Floor ${nextFloor}: ${floorDef.name}!`, nextFloor === 5 ? 'boss' : 'floor')
  emitFx(state, { kind: 'floor_banner', text: `Floor ${nextFloor}: ${floorDef.name}` })
  return state
}

export function rebuildTurnQueue(state) {
  const queue = [
    ...state.heroes.filter((h) => h.alive).map((h) => h.id),
    ...state.enemies.filter((e) => e.alive).map((e) => e.id),
  ]
  state.turnQueue = queue
  state.activeActorId = queue[0] || null
  state.activePhase = state.heroes.some((h) => h.id === state.activeActorId) ? 'heroes' : 'enemies'
}

export function advanceTurnPointer(state) {
  checkEncounterStatus(state)
  if (state.status !== 'playing') {
    state.activeActorId = null
    return
  }
  // Remove dead or already-acted head
  if (state.turnQueue.length) state.turnQueue.shift()
  while (state.turnQueue.length) {
    const id = state.turnQueue[0]
    const unit = findUnit(state, id)
    if (unit && unit.alive) break
    state.turnQueue.shift()
  }
  if (!state.turnQueue.length) {
    state.turn++
    // Prune expired or consumed 2-Ply Party Combo setups at round boundary
    if (Array.isArray(state.partySetups)) {
      state.partySetups = state.partySetups.filter((s) => !s.consumedBy && state.turn - s.turn <= 1)
    }
    // Tick enemy trap cooldowns
    for (const e of state.enemies) {
      if (e.alive && e.trapCooldown > 0) e.trapCooldown--
    }
    // Tick hero cooldowns & mana regen at round boundary
    for (const h of state.heroes) {
      if (!h.alive) continue
      const manaRegen = 6 + (h.relics.includes('frostcore_prism') ? 4 : 0)
      h.mana = Math.min(h.maxMana, h.mana + manaRegen)
      for (const k of Object.keys(h.cooldowns)) {
        if (h.cooldowns[k] > 0) h.cooldowns[k]--
      }
      tickStatusesEndOfRound(h)
    }
    rebuildTurnQueue(state)
  } else {
    state.activeActorId = state.turnQueue[0]
    state.activePhase = state.heroes.some((h) => h.id === state.activeActorId) ? 'heroes' : 'enemies'
  }
}

function tickStatusesEndOfRound(unit) {
  for (const k of ['taunt', 'smoke', 'snared', 'blind', 'burn', 'acid', 'shocked', 'brittle']) {
    if (unit.statuses[k] > 0) {
      unit.statuses[k]--
      if (unit.statuses[k] <= 0) delete unit.statuses[k]
    }
  }
}

export function findUnit(state, id) {
  return state.heroes.find((h) => h.id === id) || state.enemies.find((e) => e.id === id) || null
}

export function checkEncounterStatus(state) {
  if (state.status !== 'playing') return state.status
  const livingHeroes = state.heroes.filter((h) => h.alive)
  const livingEnemies = state.enemies.filter((e) => e.alive)
  if (!livingHeroes.length) {
    state.status = 'defeat'
    logEvent(state, 'The party has fallen in the depths.', 'defeat')
  } else if (!livingEnemies.length) {
    state.runStats.floorsCleared = Math.max(state.runStats.floorsCleared, state.floor)
    if (state.floor >= FLOORS.length) {
      state.status = 'victory'
      logEvent(state, 'VICTORY! The Chronomancer is vanquished and the Chronicle Forge is yours!', 'boss')
      emitFx(state, { kind: 'victory', text: 'CHRONICLE FORGED!' })
    } else {
      state.status = 'floor_clear'
      state.branchChoices = generateBranchChoices(state)
      logEvent(state, `Floor ${state.floor} (${state.floorName}) cleared! Choose a branching chamber path or forge Gambits.`, 'floor')
      emitFx(state, { kind: 'floor_clear', text: 'CHAMBER CLEARED!' })
    }
  }
  return state.status
}

/** Compute tiles for a monster's telegraphed attack. */
export function computeTelegraphTiles(state, enemy, skill, target) {
  const tiles = []
  const add = (x, y) => {
    if (!inBounds(x, y)) return
    const t = tileAt(state, x, y)
    if (t && t.kind !== 'wall') tiles.push({ x, y })
  }
  if (!target) return tiles
  if (skill === 'aoe_blast') {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) add(target.x + dx, target.y + dy)
    }
  } else if (skill === 'line_lance') {
    const dx = Math.sign(target.x - enemy.x)
    const dy = Math.sign(target.y - enemy.y)
    if (dx === 0 && dy === 0) {
      add(target.x, target.y)
    } else {
      const steps = Math.min(enemy.attackRange + 1, 5)
      let cx = enemy.x
      let cy = enemy.y
      for (let i = 0; i < steps; i++) {
        cx += dx
        cy += dy
        if (!inBounds(cx, cy)) break
        const t = tileAt(state, cx, cy)
        if (!t || t.kind === 'wall' || t.kind === 'pillar') break
        tiles.push({ x: cx, y: cy })
      }
      if (!tiles.length) add(target.x, target.y)
    }
  } else {
    // 'strike' — target tile (plus adjacent cleave for bosses)
    add(target.x, target.y)
    if (enemy.boss) {
      for (const [ox, oy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        if (dist(enemy, { x: target.x + ox, y: target.y + oy }) <= 2) add(target.x + ox, target.y + oy)
      }
    }
  }
  return tiles
}

export function seedInitialTelegraphs(state) {
  const livingHeroes = state.heroes.filter((h) => h.alive)
  if (!livingHeroes.length) return
  for (const e of state.enemies) {
    if (!e.alive) continue
    // Pick nearest hero to lock initial telegraph
    const target = [...livingHeroes].sort((a, b) => dist(e, a) - dist(e, b))[0]
    if (!target) continue
    const skill = e.defaultSkill || 'strike'
    if (dist(e, target) <= e.attackRange + e.moveRange + 2) {
      const aimPos =
        dist(e, target) <= e.attackRange
          ? { x: target.x, y: target.y }
          : stepTowardTile(state, e, target.x, target.y, true) || { x: target.x, y: target.y }
      e.intent = {
        sourceId: e.id,
        sourceName: e.name,
        skill,
        damage: skill === 'aoe_blast' ? Math.round(e.attackPower * 0.9) : e.attackPower,
        effect: e.kind === 'plague_hexer' || e.kind === 'blight_slime' ? 'acid' : e.kind === 'ember_imp' || e.kind === 'magma_golem' ? 'burn' : null,
        tiles: computeTelegraphTiles(state, e, skill, aimPos),
        targetHeroId: target.id,
      }
    } else {
      e.intent = null
    }
  }
}

export function stepTowardTile(state, unit, tx, ty, avoidHazards = true) {
  const maxRange = unit.statuses?.snared > 0 ? 0 : unit.moveRange
  if (maxRange <= 0) return null
  let best = null
  let bestScore = Infinity
  for (let y = 1; y < GRID_H - 1; y++) {
    for (let x = 1; x < GRID_W - 1; x++) {
      const dMove = Math.abs(x - unit.x) + Math.abs(y - unit.y)
      if (dMove === 0 || dMove > maxRange) continue
      if (!isPassable(state, x, y, unit.id)) continue
      const hazard = isHazardTile(state, x, y)
      if (avoidHazards && hazard) continue
      const dGoal = Math.abs(x - tx) + Math.abs(y - ty)
      const score = dGoal * 10 + (hazard ? 30 : 0) - dMove * 0.1
      if (score < bestScore) {
        bestScore = score
        best = { x, y }
      }
    }
  }
  return best
}

export function stepAwayFromTile(state, unit, tx, ty) {
  const maxRange = unit.statuses?.snared > 0 ? 0 : unit.moveRange
  if (maxRange <= 0) return null
  const teleSet = new Set()
  for (const e of state.enemies) {
    if (!e.alive || !e.intent) continue
    for (const p of e.intent.tiles) teleSet.add(`${p.x},${p.y}`)
  }
  let best = null
  let bestScore = -Infinity
  for (let y = 1; y < GRID_H - 1; y++) {
    for (let x = 1; x < GRID_W - 1; x++) {
      const dMove = Math.abs(x - unit.x) + Math.abs(y - unit.y)
      if (dMove === 0 || dMove > maxRange) continue
      if (!isPassable(state, x, y, unit.id)) continue
      const hazard = isHazardTile(state, x, y)
      const inTele = teleSet.has(`${x},${y}`)
      const dThreat = Math.abs(x - tx) + Math.abs(y - ty)
      const score = dThreat * 10 - (hazard ? 45 : 0) - (inTele ? 35 : 0)
      if (score > bestScore) {
        bestScore = score
        best = { x, y }
      }
    }
  }
  return best
}

/** Spawn Floor 5 Chronomancer Phase-2 Chrono-Shift: time-rift tiles + shield + live DM rewrite trigger. */
export function triggerChronoShift(state, boss) {
  if (!boss || boss.phase2Triggered) return false
  boss.phase2Triggered = true
  boss.phase = 2
  boss.name = 'The Chronomancer [PHASE II]'
  boss.statuses.shield = (boss.statuses.shield || 0) + 25
  boss.attackPower += 4
  delete boss.statuses.frozen
  delete boss.statuses.acid
  delete boss.statuses.snared
  delete boss.statuses.blind

  const candidates = [
    [3, 2],
    [3, 6],
    [5, 3],
    [5, 5],
    [7, 4],
    [6, 2],
    [6, 6],
  ]
  const rifts = []
  for (const [rx, ry] of candidates) {
    if (rifts.length >= 4) break
    const t = tileAt(state, rx, ry)
    if (!t || t.kind === 'wall' || t.kind === 'pillar' || t.kind === 'chest' || t.kind === 'shrine') continue
    if (unitAt(state, rx, ry)) continue
    t.kind = 'time_rift'
    rifts.push({ x: rx, y: ry })
  }

  state.chronoShiftTriggered = true
  state.chronoShiftPending = true
  emitFx(state, {
    kind: 'chrono_shift',
    x: boss.x,
    y: boss.y,
    rifts,
    text: '⏳ CHRONO-SHIFT: PHASE II!',
  })
  logEvent(
    state,
    `⏳ CHRONO-SHIFT! The Chronomancer fractures time (<50% HP), spawning ${rifts.length} Time Rifts and rewriting its Phase-2 Monster Gambit!`,
    'boss',
    boss.id,
  )
  return true
}

/** Elemental Reaction 1: water + Lightning/Arcane -> Chain Electroshock leaping across all connected wet tiles! */
export function triggerChainElectroshock(state, source, startX, startY, { emberBonus = 0, bondBonus = 0 } = {}) {
  const origin = tileAt(state, startX, startY)
  if (!origin || origin.kind !== 'water') return { triggered: false, tiles: [], hits: 0 }
  const wetTiles = connectedTiles(state, startX, startY, 'water')
  if (!wetTiles.length) return { triggered: false, tiles: [], hits: 0 }

  emitFx(state, {
    kind: 'chain_lightning',
    fromX: startX,
    fromY: startY,
    tiles: wetTiles,
    color: '#38bdf8',
  })

  const wetKey = new Set(wetTiles.map((p) => `${p.x},${p.y}`))
  let hits = 0
  for (const e of state.enemies) {
    if (!e.alive || !wetKey.has(`${e.x},${e.y}`)) continue
    e.statuses.shocked = Math.max(e.statuses.shocked || 0, 2)
    applyDamage(state, source, e, 14 + emberBonus + bondBonus, {
      ignoreArmor: true,
      element: 'lightning',
      comboLabel: 'CHAIN SHOCK!',
    })
    if (source && HERO_IDS.includes(source.id)) {
      e.lastSetupBy = { heroId: source.id, kind: 'shocked', turn: state.turn }
    }
    hits++
  }

  state.floorStats.chainElectroshocks = (state.floorStats.chainElectroshocks || 0) + 1
  state.runStats.totalCombos = (state.runStats.totalCombos || 0) + 1
  state.comboCounter = (state.comboCounter || 0) + 1
  if (source && HERO_IDS.includes(source.id)) source.stats.combosTriggered++
  logEvent(
    state,
    `⚡ CHAIN ELECTROSHOCK! Lightning leaps across ${wetTiles.length} connected water tiles, jolting ${hits} foe${hits === 1 ? '' : 's'}!`,
    'combo',
    source?.id || null,
  )
  return { triggered: true, tiles: wetTiles, hits }
}

/** Elemental Reaction 2: oil + Fire/Lava -> Raging Inferno igniting the entire connected oil slick! */
export function igniteOilSlick(state, source, startX, startY, { emberBonus = 0, bondBonus = 0 } = {}) {
  const origin = tileAt(state, startX, startY)
  if (!origin || origin.kind !== 'oil') return { triggered: false, tiles: [], hits: 0 }
  const oilTiles = connectedTiles(state, startX, startY, 'oil')
  if (!oilTiles.length) return { triggered: false, tiles: [], hits: 0 }

  // Transform entire connected oil slick into blazing lava!
  for (const p of oilTiles) {
    const t = tileAt(state, p.x, p.y)
    if (t) t.kind = 'lava'
  }

  emitFx(state, {
    kind: 'inferno',
    x: startX,
    y: startY,
    tiles: oilTiles,
    color: '#f97316',
  })

  const oilKey = new Set(oilTiles.map((p) => `${p.x},${p.y}`))
  let hits = 0
  for (const e of state.enemies) {
    if (!e.alive || !oilKey.has(`${e.x},${e.y}`)) continue
    e.statuses.burn = Math.max(e.statuses.burn || 0, 3)
    applyDamage(state, source, e, 18 + emberBonus + bondBonus, {
      ignoreArmor: true,
      element: 'lava',
      comboLabel: 'RAGING INFERNO!',
    })
    if (source && HERO_IDS.includes(source.id)) {
      e.lastSetupBy = { heroId: source.id, kind: 'burn', turn: state.turn }
    }
    hits++
  }

  state.floorStats.ragingInfernos = (state.floorStats.ragingInfernos || 0) + 1
  state.runStats.totalCombos = (state.runStats.totalCombos || 0) + 1
  state.comboCounter = (state.comboCounter || 0) + 1
  if (source && HERO_IDS.includes(source.id)) source.stats.combosTriggered++
  logEvent(
    state,
    `🔥 RAGING INFERNO! ${oilTiles.length} connected oil tiles erupt into roaring flames, scorching ${hits} foe${hits === 1 ? '' : 's'}!`,
    'combo',
    source?.id || null,
  )
  return { triggered: true, tiles: oilTiles, hits }
}

/** Record a crisp tactical Chain-Domino / Prism / 2-Ply Finisher banner callout for the HUD. */
export function emitComboCallout(state, { kind = 'domino', title, subtitle = '', accent = '#f97316' }) {
  state.calloutSeq = (state.calloutSeq || 0) + 1
  const callout = {
    id: state.calloutSeq,
    turn: state.turn,
    kind,
    title: String(title || 'COMBO CHAIN!').slice(0, 84),
    subtitle: String(subtitle || '').slice(0, 120),
    accent,
    at: Date.now(),
  }
  state.lastComboCallout = callout
  return callout
}

/**
 * Post a structured 2-Ply Party Combo Setup Intent onto the shared party combo board.
 * Later-acting heroes read `ctx.party.setups()` to unleash exact +30% Coordinated Finishers + Bond XP!
 */
export function declarePartySetup(state, heroId, { kind = 'combo', targetId = null, tile = null } = {}) {
  const hero = state.heroes.find((h) => h.id === heroId && h.alive)
  if (!hero) return null
  const target = targetId ? state.enemies.find((e) => e.alive && e.id === targetId) : null
  let pos = tile && Number.isFinite(Number(tile.x)) && Number.isFinite(Number(tile.y))
    ? { x: Math.round(Number(tile.x)), y: Math.round(Number(tile.y)) }
    : target
      ? { x: target.x, y: target.y }
      : { x: hero.x, y: hero.y }
  if (!inBounds(pos.x, pos.y)) pos = { x: hero.x, y: hero.y }

  state.partySetups ??= []
  // Replace any prior unconsumed setup from the same hero this turn so the board stays crisp
  state.partySetups = state.partySetups.filter((s) => !(s.heroId === heroId && s.turn === state.turn && !s.consumedBy))
  state.setupSeq = (state.setupSeq || 0) + 1
  const intent = {
    id: `setup_${state.setupSeq}`,
    heroId: hero.id,
    heroName: hero.name,
    kind: String(kind || 'combo').slice(0, 32),
    targetId: target ? target.id : targetId ? String(targetId) : null,
    tile: pos,
    turn: state.turn,
    consumedBy: null,
  }
  state.partySetups.push(intent)
  if (state.partySetups.length > 10) state.partySetups.shift()
  emitFx(state, {
    kind: 'setup_mark',
    heroId: hero.id,
    fromX: hero.x,
    fromY: hero.y,
    toX: pos.x,
    toY: pos.y,
    setupKind: intent.kind,
    color: hero.color,
  })
  logEvent(
    state,
    `📌 2-PLY SETUP [${intent.kind.toUpperCase()}]: ${hero.name} marks ${target ? target.name : `(${pos.x},${pos.y})`} for a party finisher!`,
    'combo',
    hero.id,
  )
  return intent
}

/**
 * Check if `hero` capitalizes on another hero's active Setup Intent on `target` or `hitTile`.
 * Awards +30% Coordinated Finisher damage bonus, Bond XP, glowing link FX, and Combo Callout!
 */
export function consumeCoordinatedFinisher(state, hero, target = null, hitTile = null) {
  if (!hero || !HERO_IDS.includes(hero.id) || !Array.isArray(state.partySetups) || !state.partySetups.length) {
    return { triggered: false, bonusMult: 1, bondBonus: 0, setup: null }
  }
  const match = state.partySetups.find((s) => {
    if (s.heroId === hero.id || s.consumedBy || state.turn - s.turn > 1) return false
    if (s.targetId && target && s.targetId === target.id) return true
    if (s.tile && target && Math.abs(target.x - s.tile.x) <= 1 && Math.abs(target.y - s.tile.y) <= 1) return true
    if (s.tile && hitTile && Math.abs(hitTile.x - s.tile.x) <= 1 && Math.abs(hitTile.y - s.tile.y) <= 1) return true
    return false
  })
  if (!match) return { triggered: false, bonusMult: 1, bondBonus: 0, setup: null }

  match.consumedBy = hero.id
  const setupHero = state.heroes.find((h) => h.id === match.heroId)
  const syn = recordHeroSynergy(state, match.heroId, hero.id, target || match.tile, `2-Ply ${match.kind} Finisher (+30%)`)
  state.floorStats.coordinatedFinishers = (state.floorStats.coordinatedFinishers || 0) + 1
  hero.stats.combosTriggered++

  const tx = target ? target.x : hitTile ? hitTile.x : match.tile.x
  const ty = target ? target.y : hitTile ? hitTile.y : match.tile.y
  emitFx(state, {
    kind: 'setup_finisher',
    fromHeroId: match.heroId,
    toHeroId: hero.id,
    fromX: setupHero?.x ?? tx,
    fromY: setupHero?.y ?? ty,
    toX: hero.x,
    toY: hero.y,
    targetX: tx,
    targetY: ty,
    setupKind: match.kind,
    text: `⚡ 2-PLY FINISHER (+30%)!`,
  })
  emitComboCallout(state, {
    kind: 'finisher',
    title: `⚡ 2-PLY COORDINATED FINISHER (+30% DMG!)`,
    subtitle: `${setupHero?.name || match.heroId} [${match.kind.toUpperCase()}] → ${hero.name} (+Bond XP)`,
    accent: '#fde047',
  })
  logEvent(
    state,
    `⚡ 2-PLY COORDINATED FINISHER (+30%): ${hero.name} finishes ${setupHero?.name || match.heroId}'s [${match.kind}] setup!`,
    'combo',
    hero.id,
  )
  return { triggered: true, bonusMult: 1.3, bondBonus: syn.bonusDamage, setup: match }
}

/**
 * Interactive Domino Prop 1: Alchemical Keg (`keg`).
 * Detonates a 3x3 oil+fire blast AND pushes every adjacent unit 1 tile outward — creating
 * true Into-the-Breach chain dominoes into lava, acid, pillars, or secondary Kegs!
 */
export function detonateKeg(state, source, kx, ky, opts = {}) {
  const tile = tileAt(state, kx, ky)
  if (!tile || tile.kind !== 'keg') return { detonated: false, chainCount: 0, hits: 0, pushed: 0 }
  const depth = Number(opts.depth || 1)
  if (depth > 8) return { detonated: false, chainCount: 0, hits: 0, pushed: 0 }
  const chainTracker = opts.chainTracker || { kegs: 0, dominoHits: [] }

  // Convert keg immediately to blazing lava crater so recursion cannot loop on it
  tile.kind = 'lava'
  tile.hp = 0
  chainTracker.kegs++
  state.floorStats.kegDetonations = (state.floorStats.kegDetonations || 0) + 1
  state.runStats.totalCombos = (state.runStats.totalCombos || 0) + 1
  state.comboCounter = (state.comboCounter || 0) + 1
  if (source && HERO_IDS.includes(source.id)) source.stats.combosTriggered++

  const emberBonus = source?.relics?.includes('ember_focus') ? 6 : 0
  const blastTiles = []
  const secondaryKegs = []
  const oilTilesToIgnite = []

  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const tx = kx + dx
      const ty = ky + dy
      const nt = tileAt(state, tx, ty)
      if (!nt || nt.kind === 'wall') continue
      blastTiles.push({ x: tx, y: ty })
      if (dx === 0 && dy === 0) continue
      if (nt.kind === 'keg') secondaryKegs.push({ x: tx, y: ty })
      else if (nt.kind === 'oil') oilTilesToIgnite.push({ x: tx, y: ty })
      else if (nt.kind === 'floor' && Math.abs(dx) + Math.abs(dy) === 1) {
        // Splash 4-neighbor open floor tiles with volatile oil!
        nt.kind = 'oil'
      }
    }
  }

  emitFx(state, {
    kind: 'keg_blast',
    x: kx,
    y: ky,
    tiles: blastTiles,
    chainDepth: chainTracker.kegs,
    color: '#f97316',
  })

  // Check if detonating this keg finishes an ally's 2-Ply Setup!
  const finisher =
    source && HERO_IDS.includes(source.id) ? consumeCoordinatedFinisher(state, source, null, { x: kx, y: ky }) : { triggered: false, bonusMult: 1, bondBonus: 0 }

  // Ignite any pre-existing oil slicks caught in the 3x3 blast!
  for (const op of oilTilesToIgnite) {
    if (tileAt(state, op.x, op.y)?.kind === 'oil') {
      igniteOilSlick(state, source, op.x, op.y, { emberBonus })
      chainTracker.dominoHits.push('OIL INFERNO')
    }
  }

  // Damage every living unit in the 3x3 blast zone
  const unitsInBlast = [
    ...state.enemies.filter((e) => e.alive && Math.abs(e.x - kx) <= 1 && Math.abs(e.y - ky) <= 1),
    ...state.heroes.filter((h) => h.alive && Math.abs(h.x - kx) <= 1 && Math.abs(h.y - ky) <= 1),
  ]

  let hits = 0
  for (const u of unitsInBlast) {
    if (!u.alive) continue
    const isHero = HERO_IDS.includes(u.id)
    const resist = isHero && u.relics?.includes('obsidian_greaves') ? 0.5 : 1
    let raw = isHero ? Math.round(10 * resist) : 22 + emberBonus + finisher.bondBonus
    if (!isHero && finisher.triggered) raw = Math.round(raw * finisher.bonusMult)
    u.statuses.burn = Math.max(u.statuses.burn || 0, 2)
    applyDamage(state, source, u, raw, {
      ignoreArmor: true,
      element: 'lava',
      comboLabel: chainTracker.kegs >= 2 ? `KEG DOMINO ×${chainTracker.kegs}!` : finisher.triggered ? '2-PLY KEG BLAST!' : 'KEG BLAST!',
    })
    hits++
  }

  // Outward 1-tile domino push on every surviving unit in the 3x3!
  let pushed = 0
  for (const u of unitsInBlast) {
    if (!u.alive) continue
    const kb = applyKnockback(state, source, u, 1, {
      originPos: { x: kx, y: ky },
      _kegDepth: depth,
      chainTracker,
    })
    if (kb.moved > 0 || kb.hit !== 'none') pushed++
    if (kb.hit !== 'none') chainTracker.dominoHits.push(kb.hit.toUpperCase())
  }

  // Chain-detonate any secondary kegs caught inside the 3x3 blast!
  for (const sk of secondaryKegs) {
    if (tileAt(state, sk.x, sk.y)?.kind === 'keg') {
      const sub = detonateKeg(state, source, sk.x, sk.y, { depth: depth + 1, chainTracker })
      hits += sub.hits
      pushed += sub.pushed
    }
  }

  if (depth === 1) {
    const isDomino = chainTracker.kegs >= 2 || chainTracker.dominoHits.length > 0
    if (isDomino) state.floorStats.dominoChains = (state.floorStats.dominoChains || 0) + 1
    const uniqueDomino = [...new Set(chainTracker.dominoHits)].slice(0, 3).join(' → ')
    emitComboCallout(state, {
      kind: 'domino',
      title:
        chainTracker.kegs >= 2
          ? `💥 CHAIN-DOMINO ×${chainTracker.kegs}! ALCHEMICAL KEG CASCADE!`
          : `💥 ALCHEMICAL KEG DOMINO BLAST!`,
      subtitle: uniqueDomino ? `${hits} scorched · ${pushed} pushed → ${uniqueDomino}` : `${hits} scorched · ${pushed} pushed outward!`,
      accent: '#f97316',
    })
    logEvent(
      state,
      `💥 ALCHEMICAL KEG${chainTracker.kegs >= 2 ? ` CHAIN ×${chainTracker.kegs}` : ''} at (${kx},${ky})! 3×3 oil+fire blast scorches ${hits} & pushes ${pushed} outward${uniqueDomino ? ` [${uniqueDomino}]` : ''}!`,
      'combo',
      source?.id || null,
    )
  }

  return { detonated: true, chainCount: chainTracker.kegs, hits, pushed, dominoHits: chainTracker.dominoHits }
}

/** Pure geometry preview of an Alchemical Keg's 3x3 blast + outward 1-tile pushes + chain kegs. */
export function computeKegPreview(state, kx, ky) {
  const tile = tileAt(state, kx, ky)
  if (!tile || tile.kind !== 'keg') return null
  const blastTiles = []
  const chainKegs = []
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const tx = kx + dx
      const ty = ky + dy
      const nt = tileAt(state, tx, ty)
      if (!nt || nt.kind === 'wall') continue
      blastTiles.push({ x: tx, y: ty })
      if ((dx !== 0 || dy !== 0) && nt.kind === 'keg') chainKegs.push({ x: tx, y: ty })
    }
  }
  const enemiesInBlast = (state.enemies || [])
    .filter((e) => e.alive && Math.abs(e.x - kx) <= 1 && Math.abs(e.y - ky) <= 1)
    .map((e) => {
      const kb = traceKnockback(state, { x: kx, y: ky }, e, 1)
      return { id: e.id, name: e.name, x: e.x, y: e.y, pushTo: { x: kb.x, y: kb.y }, pushHit: kb.hit }
    })
  const heroesInBlast = (state.heroes || [])
    .filter((h) => h.alive && Math.abs(h.x - kx) <= 1 && Math.abs(h.y - ky) <= 1)
    .map((h) => ({ id: h.id, name: h.name, x: h.x, y: h.y }))
  return { x: kx, y: ky, blastTiles, enemiesInBlast, heroesInBlast, chainKegs }
}

/**
 * Interactive Domino Prop 2: Arcane Reflector Prism (`prism`).
 * Traces a beam from `fromPos` into `prismPos`, splitting 90 degrees into both perpendicular
 * directions around pillars (up to 6 tiles each) — hitting enemies, detonating Kegs, and even
 * chaining into a second Prism!
 */
export function tracePrismDeflection(state, fromPos, prismPos, depth = 0, visitedPrisms = new Set()) {
  const pt = tileAt(state, prismPos.x, prismPos.y)
  if (!pt || pt.kind !== 'prism' || depth > 2) return null
  const pKey = `${prismPos.x},${prismPos.y}`
  if (visitedPrisms.has(pKey)) return null
  visitedPrisms.add(pKey)

  const dxIn = prismPos.x - fromPos.x
  const dyIn = prismPos.y - fromPos.y
  const horizontalEntry = Math.abs(dxIn) >= Math.abs(dyIn)
  const perpDirs = horizontalEntry
    ? [
        [0, -1],
        [0, 1],
      ]
    : [
        [-1, 0],
        [1, 0],
      ]

  // Build entry line preview tiles
  const entryTiles = []
  const steps = Math.max(Math.abs(dxIn), Math.abs(dyIn))
  for (let i = 1; i <= steps; i++) {
    const rx = Math.round(fromPos.x + (dxIn * i) / Math.max(1, steps))
    const ry = Math.round(fromPos.y + (dyIn * i) / Math.max(1, steps))
    if (!entryTiles.some((t) => t.x === rx && t.y === ry)) entryTiles.push({ x: rx, y: ry })
  }

  const rays = []
  const seenEnemyIds = new Set()
  const enemiesHit = []
  const seenKegKeys = new Set()
  const kegsHit = []

  for (const [rdx, rdy] of perpDirs) {
    const rayTiles = []
    const rayEnemies = []
    const rayKegs = []
    let cx = prismPos.x
    let cy = prismPos.y
    for (let s = 0; s < 6; s++) {
      cx += rdx
      cy += rdy
      const t = tileAt(state, cx, cy)
      if (!t || t.kind === 'wall' || t.kind === 'pillar') break
      rayTiles.push({ x: cx, y: cy })
      if (t.kind === 'keg') {
        const kk = `${cx},${cy}`
        rayKegs.push({ x: cx, y: cy })
        if (!seenKegKeys.has(kk)) {
          seenKegKeys.add(kk)
          kegsHit.push({ x: cx, y: cy })
        }
        break
      }
      if (t.kind === 'prism') {
        const sub = tracePrismDeflection(state, { x: cx - rdx, y: cy - rdy }, { x: cx, y: cy }, depth + 1, visitedPrisms)
        if (sub) {
          for (const sr of sub.rays) rays.push(sr)
          for (const se of sub.enemiesHit) {
            if (!seenEnemyIds.has(se.id)) {
              seenEnemyIds.add(se.id)
              enemiesHit.push(se)
            }
          }
          for (const sk of sub.kegsHit) {
            const kk = `${sk.x},${sk.y}`
            if (!seenKegKeys.has(kk)) {
              seenKegKeys.add(kk)
              kegsHit.push(sk)
            }
          }
        }
        break
      }
      const enemy = (state.enemies || []).find((e) => e.alive && e.x === cx && e.y === cy)
      if (enemy) {
        rayEnemies.push({ id: enemy.id, name: enemy.name, x: enemy.x, y: enemy.y })
        if (!seenEnemyIds.has(enemy.id)) {
          seenEnemyIds.add(enemy.id)
          enemiesHit.push({ id: enemy.id, name: enemy.name, x: enemy.x, y: enemy.y })
        }
      }
    }
    rays.push({ dx: rdx, dy: rdy, tiles: rayTiles, hitEnemies: rayEnemies, hitKegs: rayKegs })
  }

  return {
    prism: { x: prismPos.x, y: prismPos.y },
    entryTiles,
    rays,
    enemiesHit,
    kegsHit,
  }
}

/** Execute `arcane_bolt` or `piercing_arrow` fired into an Arcane Reflector Prism (90-degree beam split!). */
function firePrismBeam(state, hero, skillName, prismPos, bonuses) {
  const { emberBonus, skillPowerBonus, atkBonus } = bonuses
  const trace = tracePrismDeflection(state, { x: hero.x, y: hero.y }, prismPos)
  if (!trace) return { ok: false, reason: 'No Arcane Prism at target tile.' }

  const color = skillName === 'arcane_bolt' ? '#38bdf8' : '#34d399'
  emitFx(state, {
    kind: 'prism_beam',
    fromX: hero.x,
    fromY: hero.y,
    prismX: prismPos.x,
    prismY: prismPos.y,
    rays: trace.rays.map((r) => ({ tiles: r.tiles })),
    color,
  })

  if (trace.enemiesHit.length > 0 || trace.kegsHit.length > 0) {
    state.floorStats.prismDeflections = (state.floorStats.prismDeflections || 0) + 1
    state.runStats.totalCombos = (state.runStats.totalCombos || 0) + 1
    state.comboCounter = (state.comboCounter || 0) + 1
    hero.stats.combosTriggered++
  }

  let totalDmg = 0
  let hits = 0
  for (const eInfo of trace.enemiesHit) {
    const target = state.enemies.find((e) => e.alive && e.id === eInfo.id)
    if (!target) continue
    let dmg = skillName === 'arcane_bolt' ? Math.round((18 + skillPowerBonus) * 1.2) : Math.round((19 + atkBonus + skillPowerBonus) * 1.2)
    let comboLabel = 'PRISM 90° DEFLECT!'
    let ignoreArmor = false
    const fin = consumeCoordinatedFinisher(state, hero, target, { x: target.x, y: target.y })
    if (fin.triggered) {
      dmg = Math.round((dmg + fin.bondBonus) * fin.bonusMult)
      comboLabel = '2-PLY PRISM FINISHER!'
    } else if (target.lastSetupBy && target.lastSetupBy.heroId !== hero.id && state.turn - target.lastSetupBy.turn <= 2) {
      dmg += recordHeroSynergy(state, target.lastSetupBy.heroId, hero.id, target, 'Prism Deflection').bonusDamage
    }
    if (skillName === 'arcane_bolt' && target.statuses.frozen > 0) {
      dmg = Math.round(dmg * 1.65) + emberBonus
      delete target.statuses.frozen
      ignoreArmor = true
      comboLabel = 'PRISM SHATTER!'
      state.floorStats.shatterCombos++
    } else if (skillName === 'piercing_arrow' && target.statuses.acid > 0) {
      dmg = Math.round(dmg * 1.5) + emberBonus
      ignoreArmor = true
      comboLabel = 'PRISM CORROSIVE!'
      state.floorStats.corrosiveCombos++
    } else if (skillName === 'piercing_arrow' && target.statuses.frozen > 0) {
      dmg = Math.round(dmg * 1.5) + emberBonus
      delete target.statuses.frozen
      comboLabel = 'PRISM SHATTER!'
      state.floorStats.shatterCombos++
    }
    const tx = target.x
    const ty = target.y
    const res = applyDamage(state, hero, target, dmg, {
      ignoreArmor,
      element: skillName === 'arcane_bolt' ? 'arcane' : 'pierce',
      comboLabel,
    })
    totalDmg += res.dealt
    hits++
    if (skillName === 'arcane_bolt') triggerChainElectroshock(state, hero, tx, ty, { emberBonus })
  }

  let kegsBoom = 0
  for (const kp of trace.kegsHit) {
    if (tileAt(state, kp.x, kp.y)?.kind === 'keg') {
      const kRes = detonateKeg(state, hero, kp.x, kp.y)
      if (kRes.detonated) kegsBoom += kRes.chainCount
    }
  }

  emitComboCallout(state, {
    kind: 'prism',
    title: kegsBoom > 0 ? `🔷💥 PRISM 90° → KEG DOMINO CHAIN!` : `🔷 ARCANE PRISM 90° DEFLECTION!`,
    subtitle: `${hero.name}'s ${SKILL_DEFS[skillName].label} split around cover — ${hits} hit${kegsBoom ? ` + ${kegsBoom} Keg blast!` : ` (${totalDmg} dmg)`}`,
    accent: '#38bdf8',
  })

  hero.lastActionSummary = `Prism 90° ${SKILL_DEFS[skillName].label} (${hits} hit${kegsBoom ? `, ${kegsBoom} Keg!` : ''})`
  logEvent(
    state,
    `🔷 PRISM DEFLECTION! ${hero.name}'s ${SKILL_DEFS[skillName].label} splits 90° at (${prismPos.x},${prismPos.y}), striking ${hits} foe${hits === 1 ? '' : 's'} (${totalDmg} dmg)${kegsBoom ? ` & detonating ${kegsBoom} Keg!` : '!'}`,
    'combo',
    hero.id,
  )
  return { ok: true, summary: hero.lastActionSummary, prismDeflected: true, hits, totalDmg, kegsBoom, rays: trace.rays }
}

/** Exact damage pipeline with armor, acid shred, Brittle Crystal +50% crit, Miniboss traits, shield absorption, smoke dodge, and Phase-2 boss check. */
export function applyDamage(
  state,
  attacker,
  target,
  rawDamage,
  { ignoreArmor = false, element = 'physical', comboLabel = null, skipBrittleConsume = false, _isReflect = false } = {},
) {
  if (!target || !target.alive) return { dealt: 0, killed: false, blocked: 0, crit: false }
  let dmg = Math.max(1, Math.round(rawDamage))
  let crit = false
  let label = comboLabel

  // Smoke reduces incoming enemy attacks against heroes by 45%
  if (target.statuses?.smoke > 0 && attacker && !HERO_IDS.includes(attacker.id)) {
    dmg = Math.max(1, Math.round(dmg * 0.55))
  }
  // Blind reduces attacker damage by 35%
  if (attacker?.statuses?.blind > 0) {
    dmg = Math.max(1, Math.round(dmg * 0.65))
  }
  // Shocked targets take +20% damage
  if (target.statuses?.shocked > 0 && (element === 'lightning' || element === 'arcane' || element === 'physical')) {
    dmg = Math.round(dmg * 1.2)
  }
  // Brittle Crystal (+50% CRIT DAMAGE!)
  if (!skipBrittleConsume && target.statuses?.brittle > 0) {
    dmg = Math.round(dmg * 1.5)
    crit = true
    delete target.statuses.brittle
    label = label ? `${label} · BRITTLE CRIT!` : 'BRITTLE CRIT (+50%)!'
    emitFx(state, { kind: 'brittle_crystal', x: target.x, y: target.y, color: '#67e8f9' })
  }

  // Miniboss defensive traits
  const traitMech = target.trait?.mechanic || null
  if (traitMech === 'frost_ward' && (element === 'frost' || element === 'arcane')) {
    dmg = Math.max(1, Math.round(dmg * 0.7))
  }
  if (traitMech === 'acid_shield' && element === 'acid') {
    dmg = Math.max(1, Math.round(dmg * 0.7))
  }

  const acidShred = target.statuses?.acid > 0 ? (traitMech === 'acid_shield' ? 2 : 4) : 0
  const effectiveArmor = ignoreArmor ? 0 : Math.max(0, (target.armor || 0) - acidShred)
  dmg = Math.max(1, dmg - effectiveArmor)

  let blocked = 0
  if (target.statuses?.shield > 0) {
    blocked = Math.min(target.statuses.shield, dmg)
    target.statuses.shield -= blocked
    if (target.statuses.shield <= 0) delete target.statuses.shield
    dmg -= blocked
  }

  target.hp = Math.max(0, target.hp - dmg)
  const killed = target.hp <= 0
  if (killed) {
    target.alive = false
    target.intent = null
  }

  if (attacker && HERO_IDS.includes(attacker.id)) {
    attacker.stats.damageDealt += dmg
    state.runStats.totalDamage += dmg
    if (killed) {
      attacker.stats.kills++
      state.floorStats.enemiesDefeated++
      state.runStats.totalKills++
    }
  }
  if (HERO_IDS.includes(target.id)) {
    target.stats.damageTaken += dmg
  }

  emitFx(state, {
    kind: 'damage',
    x: target.x,
    y: target.y,
    amount: dmg,
    blocked,
    element,
    comboLabel: label,
    killed,
    crit,
  })
  if (killed) {
    logEvent(state, `${target.name} is slain${attacker ? ` by ${attacker.name}` : ''}!`, 'kill', attacker?.id || null)
  }

  // Miniboss reactive traits when struck or attacking
  if (!_isReflect && dmg > 0 && attacker && target.alive && HERO_IDS.includes(attacker.id)) {
    if (traitMech === 'thorns' && dist(attacker, target) <= 1) {
      applyDamage(state, target, attacker, 5, { ignoreArmor: true, element: 'impact', comboLabel: 'THORNS!', _isReflect: true })
    }
    if (traitMech === 'inferno_aura' && dist(attacker, target) <= 1) {
      attacker.statuses.burn = Math.max(attacker.statuses.burn || 0, 2)
    }
    if (traitMech === 'blink_evade' && target.evadeUsedRound !== state.turn) {
      target.evadeUsedRound = state.turn
      target.statuses.shield = (target.statuses.shield || 0) + 8
      emitFx(state, { kind: 'shield', x: target.x, y: target.y, color: '#c084fc' })
    }
  }
  if (!_isReflect && dmg > 0 && attacker && !HERO_IDS.includes(attacker.id) && attacker.trait?.mechanic === 'vampiric' && attacker.alive) {
    healUnit(state, attacker, attacker, Math.max(3, Math.round(dmg * 0.3)))
  }

  // Floor 5 Boss Mid-Battle Phase-2 Evolution!
  if (target.kind === 'chronomancer' && target.alive && !target.phase2Triggered && target.hp <= Math.floor(target.maxHp * 0.5)) {
    triggerChronoShift(state, target)
  }

  return { dealt: dmg, killed, blocked, crit }
}

export function healUnit(state, healer, target, amount) {
  if (!target || !target.alive) return 0
  const before = target.hp
  target.hp = Math.min(target.maxHp, target.hp + Math.round(amount))
  const actual = target.hp - before
  if (healer && HERO_IDS.includes(healer.id)) {
    healer.stats.healingDone += actual
    state.runStats.totalHealing += actual
  }
  emitFx(state, { kind: 'heal', x: target.x, y: target.y, amount: actual })
  return actual
}

export function triggerTileHazard(state, unit, source = null, fromPush = false) {
  if (!unit || !unit.alive) return { hit: 'none', damage: 0 }
  const t = tileAt(state, unit.x, unit.y)
  if (!t) return { hit: 'none', damage: 0 }
  const resist = HERO_IDS.includes(unit.id) && unit.relics?.includes('obsidian_greaves') ? 0.5 : 1
  if (t.kind === 'lava') {
    const bonus = fromPush && source?.relics?.includes('sunsteel_buckler') ? 5 : 0
    const raw = Math.round((fromPush ? 16 : 12) * resist) + bonus
    unit.statuses.burn = Math.max(unit.statuses.burn || 0, 2)
    const res = applyDamage(state, source, unit, raw, { ignoreArmor: true, element: 'lava', comboLabel: fromPush ? 'LAVA PUSH!' : 'LAVA!' })
    if (fromPush && source && HERO_IDS.includes(source.id)) {
      source.stats.hazardPushes++
      state.floorStats.hazardKnockbacks++
      state.runStats.totalKnockbacks++
      logEvent(state, `${source.name} knocks ${unit.name} into LAVA for ${res.dealt} damage!`, 'hazard', source.id)
    } else {
      logEvent(state, `${unit.name} is scorched by lava for ${res.dealt} damage!`, 'hazard')
    }
    return { hit: 'lava', damage: res.dealt }
  }
  if (t.kind === 'acid') {
    const bonus = fromPush && source?.relics?.includes('sunsteel_buckler') ? 5 : 0
    const raw = Math.round((fromPush ? 12 : 9) * resist) + bonus
    unit.statuses.acid = Math.max(unit.statuses.acid || 0, 3)
    const res = applyDamage(state, source, unit, raw, { ignoreArmor: true, element: 'acid', comboLabel: fromPush ? 'ACID PUSH!' : 'ACID!' })
    if (fromPush && source && HERO_IDS.includes(source.id)) {
      source.stats.hazardPushes++
      state.floorStats.hazardKnockbacks++
      state.runStats.totalKnockbacks++
      logEvent(state, `${source.name} shoves ${unit.name} into ACID for ${res.dealt} damage!`, 'hazard', source.id)
    }
    return { hit: 'acid', damage: res.dealt }
  }
  if (t.kind === 'oil' && unit.statuses?.burn > 0) {
    const inf = igniteOilSlick(state, source, unit.x, unit.y)
    return { hit: 'oil', damage: inf.hits * 18, inferno: true }
  }
  if (t.kind === 'time_rift') {
    if (unit.kind === 'chronomancer') {
      unit.statuses.shield = (unit.statuses.shield || 0) + 12
      return { hit: 'time_rift', damage: 0 }
    }
    const raw = fromPush ? 14 : 10
    const res = applyDamage(state, source, unit, raw, { ignoreArmor: true, element: 'arcane', comboLabel: 'TIME RIFT!' })
    if (HERO_IDS.includes(unit.id)) unit.mana = Math.max(0, unit.mana - 8)
    logEvent(state, `${unit.name} is torn by a Time Rift for ${res.dealt} temporal damage!`, 'hazard', source?.id || null)
    return { hit: 'time_rift', damage: res.dealt }
  }
  if (t.kind === 'snare' && !HERO_IDS.includes(unit.id)) {
    t.kind = 'floor'
    unit.statuses.snared = Math.max(unit.statuses.snared || 0, 2)
    const res = applyDamage(state, source, unit, 12, { ignoreArmor: false, element: 'physical', comboLabel: 'SNARED!' })
    logEvent(state, `${unit.name} triggers a Snare Trap for ${res.dealt} damage and is rooted!`, 'combo', source?.id || null)
    return { hit: 'snare', damage: res.dealt }
  }
  if (t.kind === 'temporal_snare' && HERO_IDS.includes(unit.id)) {
    t.kind = 'floor'
    unit.statuses.snared = Math.max(unit.statuses.snared || 0, 2)
    unit.mana = Math.max(0, unit.mana - 8)
    const res = applyDamage(state, source, unit, 12, { ignoreArmor: true, element: 'arcane', comboLabel: 'TEMPORAL SNARE!' })
    emitFx(state, { kind: 'temporal_snare', x: unit.x, y: unit.y, color: '#e879f9' })
    logEvent(state, `⏳ ${unit.name} steps on a DM Temporal Snare Rune (-${res.dealt} HP, -8 Mana, Rooted 2 turns)!`, 'hazard')
    return { hit: 'temporal_snare', damage: res.dealt }
  }
  return { hit: 'none', damage: 0 }
}

/**
 * Into-the-Breach knockback physics: pushes `target` up to `steps` tiles away from `from`.
 * - Elemental Reaction 3: `ice` + Knockback -> FRICTIONLESS SKID! Target slides all the way until
 *   hitting a wall/pillar/unit/hazard for DOUBLE impact collision damage!
 * - Elemental Reaction 2: Pushing a burning unit onto `oil`, or pushing across `oil` into `lava`,
 *   ignites the entire connected oil slick into a Raging Inferno!
 * - Shifts target's active telegraph tiles by the push delta!
 */
export function applyKnockback(state, source, target, steps = 2, opts = {}) {
  if (!target || !target.alive) return { moved: 0, hit: 'none', skid: false }
  const origin = opts.originPos || source
  const dx = Math.sign(target.x - origin.x)
  const dy = Math.sign(target.y - origin.y)
  if (dx === 0 && dy === 0) return { moved: 0, hit: 'none', skid: false }
  const startX = target.x
  const startY = target.y
  const bucklerBonus = source?.relics?.includes('sunsteel_buckler') ? 5 : 0
  let moved = 0
  let hit = 'none'
  let skidding = tileAt(state, startX, startY)?.kind === 'ice'
  let touchedOil = tileAt(state, startX, startY)?.kind === 'oil' ? { x: startX, y: startY } : null
  const maxSteps = Math.max(GRID_W, GRID_H)

  for (let s = 0; s < (skidding ? maxSteps : steps); s++) {
    const nx = target.x + dx
    const ny = target.y + dy
    const t = tileAt(state, nx, ny)
    const impactMult = skidding ? 2 : 1

    if (!t || t.kind === 'wall') {
      hit = 'wall'
      const raw = (8 + bucklerBonus) * impactMult
      const res = applyDamage(state, source, target, raw, {
        ignoreArmor: true,
        element: skidding ? 'frost' : 'impact',
        comboLabel: skidding ? 'ICE SKID SLAM (2×)!' : 'WALL SLAM!',
      })
      if (source && HERO_IDS.includes(source.id)) {
        source.stats.hazardPushes++
        state.floorStats.hazardKnockbacks++
        state.runStats.totalKnockbacks++
        if (skidding) {
          source.stats.combosTriggered++
          state.floorStats.iceSkids = (state.floorStats.iceSkids || 0) + 1
          state.runStats.totalCombos++
          state.comboCounter = (state.comboCounter || 0) + 1
        }
      }
      logEvent(
        state,
        `${target.name} ${skidding ? 'skids across frictionless ICE and slams' : 'slams'} into the dungeon wall (+${res.dealt})!`,
        skidding ? 'combo' : 'hazard',
        source?.id,
      )
      break
    }
    if (t.kind === 'keg') {
      hit = 'keg'
      const raw = (8 + bucklerBonus) * impactMult
      applyDamage(state, source, target, raw, {
        ignoreArmor: true,
        element: 'lava',
        comboLabel: 'KEG IMPACT!',
      })
      if (source && HERO_IDS.includes(source.id)) {
        source.stats.hazardPushes++
        state.floorStats.hazardKnockbacks++
        state.runStats.totalKnockbacks++
      }
      const kegSource = source && HERO_IDS.includes(source.id) ? state.heroes.find((h) => h.id === source.id) || source : source
      detonateKeg(state, kegSource, nx, ny, {
        depth: (opts._kegDepth || 0) + 1,
        chainTracker: opts.chainTracker,
      })
      break
    }
    if (t.kind === 'prism') {
      hit = 'prism'
      const raw = (10 + bucklerBonus) * impactMult
      const res = applyDamage(state, source, target, raw, {
        ignoreArmor: true,
        element: 'arcane',
        comboLabel: skidding ? 'ICE PRISM SLAM (2×)!' : 'PRISM SLAM!',
      })
      if (source && HERO_IDS.includes(source.id)) {
        source.stats.hazardPushes++
        state.floorStats.hazardKnockbacks++
        state.runStats.totalKnockbacks++
      }
      logEvent(state, `${target.name} slams into an Arcane Reflector Prism (+${res.dealt})!`, 'hazard', source?.id)
      break
    }
    if (t.kind === 'pillar') {
      hit = 'pillar'
      t.hp = Math.max(0, (t.hp || 20) - (skidding ? 20 : 12))
      const raw = (10 + bucklerBonus) * impactMult
      const res = applyDamage(state, source, target, raw, {
        ignoreArmor: true,
        element: skidding ? 'frost' : 'impact',
        comboLabel: skidding ? 'ICE SKID CRASH (2×)!' : 'PILLAR CRASH!',
      })
      if (t.hp <= 0) {
        t.kind = 'floor'
        emitFx(state, { kind: 'pillar_break', x: nx, y: ny })
        logEvent(state, `${target.name} ${skidding ? 'skids across ice and shatters' : 'crashes through'} a stone pillar (+${res.dealt})!`, skidding ? 'combo' : 'hazard', source?.id)
      } else {
        logEvent(state, `${target.name} crashes into a stone pillar (+${res.dealt})!`, skidding ? 'combo' : 'hazard', source?.id)
      }
      if (source && HERO_IDS.includes(source.id)) {
        source.stats.hazardPushes++
        state.floorStats.hazardKnockbacks++
        state.runStats.totalKnockbacks++
        if (skidding) {
          source.stats.combosTriggered++
          state.floorStats.iceSkids = (state.floorStats.iceSkids || 0) + 1
          state.runStats.totalCombos++
          state.comboCounter = (state.comboCounter || 0) + 1
        }
      }
      break
    }
    const occupant = unitAt(state, nx, ny, target.id)
    if (occupant) {
      hit = 'unit'
      const raw = (8 + bucklerBonus) * impactMult
      const r1 = applyDamage(state, source, target, raw, {
        ignoreArmor: true,
        element: skidding ? 'frost' : 'impact',
        comboLabel: skidding ? 'ICE SKID COLLISION (2×)!' : 'COLLISION!',
      })
      const r2 = applyDamage(state, source, occupant, raw, {
        ignoreArmor: true,
        element: skidding ? 'frost' : 'impact',
        comboLabel: skidding ? 'ICE SKID COLLISION (2×)!' : 'COLLISION!',
      })
      if (source && HERO_IDS.includes(source.id)) {
        source.stats.hazardPushes++
        state.floorStats.hazardKnockbacks++
        state.runStats.totalKnockbacks++
        if (skidding) {
          source.stats.combosTriggered++
          state.floorStats.iceSkids = (state.floorStats.iceSkids || 0) + 1
          state.runStats.totalCombos++
          state.comboCounter = (state.comboCounter || 0) + 1
        }
      }
      logEvent(
        state,
        `${target.name} ${skidding ? 'skids on ICE into' : 'collides with'} ${occupant.name} (+${r1.dealt} / +${r2.dealt})!`,
        skidding ? 'combo' : 'hazard',
        source?.id,
      )
      break
    }

    target.x = nx
    target.y = ny
    moved++

    if (t.kind === 'ice') skidding = true
    if (t.kind === 'oil') {
      touchedOil = { x: nx, y: ny }
      if (target.statuses?.burn > 0) {
        igniteOilSlick(state, source, nx, ny)
        hit = 'oil'
        break
      }
    }
    if (t.kind === 'lava' || t.kind === 'acid' || t.kind === 'snare' || t.kind === 'temporal_snare' || t.kind === 'time_rift') {
      const hRes = triggerTileHazard(state, target, source, true)
      if (hRes.hit !== 'none') {
        hit = hRes.hit
        if (t.kind === 'lava' && touchedOil) {
          igniteOilSlick(state, source, touchedOil.x, touchedOil.y)
        }
        if (skidding && source && HERO_IDS.includes(source.id)) {
          state.floorStats.iceSkids = (state.floorStats.iceSkids || 0) + 1
          state.runStats.totalCombos++
        }
        break
      }
    }
  }

  const totalDx = target.x - startX
  const totalDy = target.y - startY
  if (moved > 0) {
    emitFx(state, {
      kind: skidding ? 'ice_skid' : 'knockback',
      fromX: startX,
      fromY: startY,
      toX: target.x,
      toY: target.y,
      unitId: target.id,
    })
    if (source && HERO_IDS.includes(source.id) && target.alive) {
      target.lastSetupBy = { heroId: source.id, kind: 'knockback', turn: state.turn }
    }
    // Shift enemy's telegraphed attack tiles along with the push!
    if (target.intent && target.alive) {
      target.intent.tiles = target.intent.tiles
        .map((p) => ({ x: p.x + totalDx, y: p.y + totalDy }))
        .filter((p) => inBounds(p.x, p.y) && tileAt(state, p.x, p.y)?.kind !== 'wall')
    }
  }
  return { moved, hit, skid: skidding }
}

/** Execute a hero's GambitAction (or manual override action) with full validation and combo physics. */
export function executeHeroAction(state, heroId, action) {
  const hero = state.heroes.find((h) => h.id === heroId)
  if (!hero || !hero.alive) return { ok: false, reason: 'Hero is incapacitated.' }

  // Start-of-turn hazard/burn tick for hero
  if (hero.statuses.burn > 0) {
    applyDamage(state, null, hero, 5, { ignoreArmor: true, element: 'lava', comboLabel: 'BURN' })
    if (!hero.alive) {
      checkEncounterStatus(state)
      return { ok: true, summary: `${hero.name} succumbed to burn.` }
    }
  }

  const act = action && typeof action === 'object' ? action : { kind: 'guard' }
  const forgedBonuses = getHeroForgedBonuses(state, hero)
  const emberBonus = (hero.relics.includes('ember_focus') ? 6 : 0) + forgedBonuses.comboBonus
  const skillPowerBonus =
    (hero.relics.includes('frostcore_prism') ? 4 : 0) +
    (hero.relics.includes('chrono_signet') ? 3 : 0) +
    forgedBonuses.skillPower
  const atkBonus = hero.relics.includes('viper_quiver') ? 4 : 0

  if (act.kind === 'move') {
    const x = Math.round(Number(act.x))
    const y = Math.round(Number(act.y))
    const maxMove = hero.statuses.snared > 0 ? 0 : hero.moveRange + (hero.relics.includes('obsidian_greaves') ? 1 : 0)
    if (!inBounds(x, y) || !isPassable(state, x, y, hero.id) || Math.abs(x - hero.x) + Math.abs(y - hero.y) > maxMove) {
      return fallbackGuard(state, hero, `Invalid move to (${x},${y}); bracing instead.`)
    }
    const fromX = hero.x
    const fromY = hero.y
    const livingEnemies = state.enemies.filter((e) => e.alive)
    const minDistBefore = livingEnemies.length ? Math.min(...livingEnemies.map((e) => dist({ x: fromX, y: fromY }, e))) : 99
    hero.x = x
    hero.y = y
    const minDistAfter = livingEnemies.length ? Math.min(...livingEnemies.map((e) => dist(hero, e))) : 99
    if ((hero.role === 'ranger' || hero.role === 'arcanist') && minDistBefore <= 3 && minDistAfter > minDistBefore) {
      state.floorStats.rangedKites = (state.floorStats.rangedKites || 0) + 1
    }
    emitFx(state, { kind: 'move', unitId: hero.id, fromX, fromY, toX: x, toY: y, color: hero.color })
    triggerTileHazard(state, hero, null, false)
    hero.lastActionSummary = `Moved to (${x},${y})`
    logEvent(state, `${hero.name} repositions to (${x},${y}).`, 'move', hero.id)
    checkEncounterStatus(state)
    return { ok: true, summary: hero.lastActionSummary }
  }

  if (act.kind === 'open_chest') {
    const chest = state.tiles.find((t) => t.kind === 'chest' && !t.opened && dist(hero, t) <= 1)
    if (!chest) return fallbackGuard(state, hero, 'No adjacent unopened chest; bracing.')
    chest.opened = true
    let relic = null
    if (state.pendingForge?.relic && !hero.relics.includes(state.pendingForge.relic.id) && !state.forgedRelics.some((r) => r.id === state.pendingForge.relic.id)) {
      relic = state.pendingForge.relic
    } else {
      const relicId = state.relicPool.shift() || RELICS[state.runStats.relicsLooted % RELICS.length].id
      relic = RELICS.find((r) => r.id === relicId) || RELICS[0]
    }
    applyRelicToHero(state, hero, relic)
    state.floorStats.chestsOpened++
    emitFx(state, { kind: 'chest', x: chest.x, y: chest.y, text: relic.name })
    hero.lastActionSummary = `Looted ${relic.name}`
    logEvent(state, `${hero.name} opens a treasure chest and claims ${relic.name} (${relic.effect || relic.effectText})!`, 'relic', hero.id)
    return { ok: true, summary: hero.lastActionSummary, relic }
  }

  if (act.kind === 'use_shrine') {
    const shrine = state.tiles.find((t) => t.kind === 'shrine' && t.charges > 0 && dist(hero, t) <= 1)
    if (!shrine) return fallbackGuard(state, hero, 'No active shrine adjacent; bracing.')
    shrine.charges--
    const healed = healUnit(state, hero, hero, Math.round(hero.maxHp * 0.45))
    hero.mana = Math.min(hero.maxMana, hero.mana + 25)
    delete hero.statuses.burn
    delete hero.statuses.acid
    delete hero.statuses.snared
    state.floorStats.shrinesUsed++
    emitFx(state, { kind: 'shrine', x: shrine.x, y: shrine.y, heroId: hero.id })
    hero.lastActionSummary = `Channeled Shrine (+${healed} HP, +25 Mana)`
    logEvent(state, `${hero.name} channels the Healing Shrine (+${healed} HP, +25 Mana)!`, 'shrine', hero.id)
    return { ok: true, summary: hero.lastActionSummary }
  }

  if (act.kind === 'attack') {
    // Allow attacking/shooting an Alchemical Keg directly via { x, y } or targetId 'keg_X_Y'
    const kegPos = resolvePropPos(state, act, 'keg')
    if (kegPos && dist(hero, kegPos) <= hero.attackRange) {
      emitFx(state, { kind: 'attack', fromX: hero.x, fromY: hero.y, toX: kegPos.x, toY: kegPos.y, color: hero.color, role: hero.role })
      const kRes = detonateKeg(state, hero, kegPos.x, kegPos.y)
      hero.lastActionSummary = `Detonated Alchemical Keg at (${kegPos.x},${kegPos.y}) (${kRes.hits} hit)`
      checkEncounterStatus(state)
      return { ok: true, summary: hero.lastActionSummary, kegDetonation: kRes }
    }
    const target = state.enemies.find((e) => e.alive && e.id === act.targetId)
    if (!target || dist(hero, target) > hero.attackRange) {
      return fallbackGuard(state, hero, 'Attack target out of range; bracing.')
    }
    let dmg = hero.attackPower + atkBonus
    let comboLabel = null
    let ignoreArmor = false
    const fin = consumeCoordinatedFinisher(state, hero, target, { x: target.x, y: target.y })
    if (fin.triggered) {
      dmg = Math.round((dmg + fin.bondBonus) * fin.bonusMult)
      comboLabel = '2-PLY FINISHER (+30%)!'
    } else if (target.lastSetupBy && target.lastSetupBy.heroId !== hero.id && state.turn - target.lastSetupBy.turn <= 2) {
      const syn = recordHeroSynergy(state, target.lastSetupBy.heroId, hero.id, target, `${target.lastSetupBy.kind} follow-up`)
      dmg += syn.bonusDamage
    }
    if (target.statuses.frozen > 0 && (hero.role === 'paladin' || hero.role === 'ranger')) {
      dmg = Math.round(dmg * 1.45) + emberBonus
      delete target.statuses.frozen
      comboLabel = fin.triggered ? '2-PLY SHATTER (+30%)!' : 'SHATTER!'
      hero.stats.combosTriggered++
      state.floorStats.shatterCombos++
      state.runStats.totalCombos++
    } else if (target.statuses.acid > 0 && hero.role === 'ranger') {
      dmg = Math.round(dmg * 1.25) + emberBonus
      ignoreArmor = true
      comboLabel = fin.triggered ? '2-PLY ACID SHOT!' : 'ACID SHOT!'
    }
    emitFx(state, { kind: 'attack', fromX: hero.x, fromY: hero.y, toX: target.x, toY: target.y, color: hero.color, role: hero.role })
    const res = applyDamage(state, hero, target, dmg, { ignoreArmor, element: 'physical', comboLabel })
    hero.lastActionSummary = `Attacked ${target.name} (${res.dealt} dmg)`
    logEvent(state, `${hero.name} strikes ${target.name} for ${res.dealt} damage${comboLabel ? ` [${comboLabel}]` : ''}.`, comboLabel ? 'combo' : 'combat', hero.id)
    checkEncounterStatus(state)
    return { ok: true, summary: hero.lastActionSummary }
  }

  if (act.kind === 'skill') {
    const def = SKILL_DEFS[act.name]
    if (!def || def.hero !== hero.id) {
      return fallbackGuard(state, hero, `Unknown skill ${act.name} for ${hero.name}; bracing.`)
    }
    if (def.unlockable && !hero.unlockedSkills.includes(act.name)) {
      return fallbackGuard(state, hero, `${def.label} not yet unlocked in Arcane Library; bracing.`)
    }
    if ((hero.cooldowns[act.name] || 0) > 0 || hero.mana < def.mana) {
      return fallbackGuard(state, hero, `${def.label} unavailable (cd/mana); bracing.`)
    }
    const upgraded = hero.upgradedSkills.includes(act.name)
    const effectiveSkillPower = skillPowerBonus + (upgraded ? 8 : 0)
    const result = executeHeroSkill(state, hero, act.name, def, act, { emberBonus, skillPowerBonus: effectiveSkillPower, atkBonus })
    if (!result.ok) return fallbackGuard(state, hero, result.reason)
    hero.mana = Math.max(0, hero.mana - def.mana)
    hero.cooldowns[act.name] = upgraded ? Math.max(1, def.cd - 1) : def.cd
    hero.stats.skillsUsed[act.name] = (hero.stats.skillsUsed[act.name] || 0) + 1
    checkEncounterStatus(state)
    return result
  }

  return fallbackGuard(state, hero, null)
}

function fallbackGuard(state, hero, note) {
  hero.statuses.shield = (hero.statuses.shield || 0) + 10
  hero.mana = Math.min(hero.maxMana, hero.mana + 5)
  emitFx(state, { kind: 'shield', x: hero.x, y: hero.y, color: hero.color })
  hero.lastActionSummary = note ? `Guarded (${note})` : 'Guarded (+10 Shield, +5 Mana)'
  logEvent(state, `${hero.name} takes a defensive stance (+10 Shield).`, 'guard', hero.id)
  return { ok: true, summary: hero.lastActionSummary }
}

function resolveSkillPos(state, act) {
  if (act.targetId) {
    const u = findUnit(state, act.targetId)
    if (u && u.alive) return { x: u.x, y: u.y, unit: u }
  }
  if (Number.isFinite(Number(act.x)) && Number.isFinite(Number(act.y))) {
    const x = Math.round(Number(act.x))
    const y = Math.round(Number(act.y))
    return { x, y, unit: unitAt(state, x, y) }
  }
  return null
}

function resolvePropPos(state, act, propKind) {
  if (typeof act?.targetId === 'string') {
    const m = act.targetId.match(new RegExp(`^${propKind}_(\\d+)_(\\d+)$`))
    if (m) {
      const x = Number(m[1])
      const y = Number(m[2])
      if (tileAt(state, x, y)?.kind === propKind) return { x, y }
    }
  }
  if (Number.isFinite(Number(act?.x)) && Number.isFinite(Number(act?.y))) {
    const x = Math.round(Number(act.x))
    const y = Math.round(Number(act.y))
    if (tileAt(state, x, y)?.kind === propKind) return { x, y }
  }
  return null
}

function executeHeroSkill(state, hero, name, def, act, bonuses) {
  const { emberBonus, skillPowerBonus, atkBonus } = bonuses

  if (name === 'taunt_guard') {
    hero.statuses.shield = (hero.statuses.shield || 0) + 22 + skillPowerBonus
    hero.statuses.taunt = 2
    let taunted = 0
    for (const e of state.enemies) {
      if (!e.alive || dist(hero, e) > 5) continue
      e.statuses.taunt = 2
      // Redirect melee/single-target telegraphs onto Seraphina if in reach
      if (e.intent && e.intent.skill !== 'aoe_blast' && dist(hero, e) <= e.attackRange + 1) {
        e.intent.targetHeroId = hero.id
        e.intent.tiles = computeTelegraphTiles(state, e, e.intent.skill, hero)
      }
      taunted++
    }
    emitFx(state, { kind: 'taunt', x: hero.x, y: hero.y, color: '#fbbf24' })
    hero.lastActionSummary = `Taunt Guard (+22 Shield, ${taunted} foes taunted)`
    logEvent(state, `${hero.name} raises Taunt Guard (+22 Shield, drawing ${taunted} foes)!`, 'skill', hero.id)
    return { ok: true, summary: hero.lastActionSummary }
  }

  if (name === 'shield_bash') {
    const kegPos = resolvePropPos(state, act, 'keg')
    if (kegPos && dist(hero, kegPos) <= def.range) {
      emitFx(state, { kind: 'bash', fromX: hero.x, fromY: hero.y, toX: kegPos.x, toY: kegPos.y, color: '#fbbf24' })
      const kRes = detonateKeg(state, hero, kegPos.x, kegPos.y)
      hero.lastActionSummary = `Shield Bashed Keg at (${kegPos.x},${kegPos.y}) (${kRes.hits} hit)`
      return { ok: true, summary: hero.lastActionSummary, kegDetonation: kRes }
    }
    const target = state.enemies.find((e) => e.alive && e.id === act.targetId) || (Number.isFinite(Number(act.x)) ? state.enemies.find((e) => e.alive && e.x === Math.round(Number(act.x)) && e.y === Math.round(Number(act.y))) : null)
    if (!target || dist(hero, target) > def.range) return { ok: false, reason: 'Shield Bash target out of melee range.' }
    let dmg = 15 + skillPowerBonus
    let comboLabel = null
    const fin = consumeCoordinatedFinisher(state, hero, target, { x: target.x, y: target.y })
    if (fin.triggered) {
      dmg = Math.round((dmg + fin.bondBonus) * fin.bonusMult)
      comboLabel = '2-PLY BASH (+30%)!'
    } else if (target.lastSetupBy && target.lastSetupBy.heroId !== hero.id && state.turn - target.lastSetupBy.turn <= 2) {
      const syn = recordHeroSynergy(state, target.lastSetupBy.heroId, hero.id, target, 'Shield Bash follow-up')
      dmg += syn.bonusDamage
    }
    if (target.statuses.frozen > 0) {
      dmg = Math.round(dmg * 1.6) + emberBonus
      delete target.statuses.frozen
      comboLabel = 'SHATTER BASH!'
      hero.stats.combosTriggered++
      state.floorStats.shatterCombos++
      state.runStats.totalCombos++
    }
    emitFx(state, { kind: 'bash', fromX: hero.x, fromY: hero.y, toX: target.x, toY: target.y, color: '#fbbf24' })
    const res = applyDamage(state, hero, target, dmg, { element: 'physical', comboLabel })
    const kb = target.alive ? applyKnockback(state, hero, target, 2) : { moved: 0, hit: 'none', skid: false }
    if (target.alive) target.lastSetupBy = { heroId: hero.id, kind: 'bash', turn: state.turn }
    hero.lastActionSummary = `Shield Bashed ${target.name} (${res.dealt} dmg${kb.skid ? ' · ICE SKID!' : kb.hit !== 'none' ? ` → ${kb.hit.toUpperCase()}!` : ''})`
    logEvent(state, `${hero.name} Shield Bashes ${target.name} for ${res.dealt} dmg${kb.moved ? ` (pushed ${kb.moved} tiles${kb.skid ? ' across ICE' : ''})` : ''}!`, kb.hit !== 'none' || comboLabel || kb.skid ? 'combo' : 'skill', hero.id)
    return { ok: true, summary: hero.lastActionSummary, knockback: kb }
  }

  if (name === 'solar_flare') {
    const pos = resolveSkillPos(state, act)
    if (!pos || !inBounds(pos.x, pos.y) || dist(hero, pos) > def.range) return { ok: false, reason: 'Solar Flare target out of range.' }
    emitFx(state, { kind: 'inferno', x: pos.x, y: pos.y, tiles: [{ x: pos.x, y: pos.y }], color: '#f59e0b' })
    let hits = 0
    let ignited = false
    const kegsInBlast = []
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const t = tileAt(state, pos.x + dx, pos.y + dy)
        if (t?.kind === 'keg') kegsInBlast.push({ x: t.x, y: t.y })
        else if (t?.kind === 'oil') {
          igniteOilSlick(state, hero, t.x, t.y, { emberBonus })
          ignited = true
        }
      }
    }
    for (const e of state.enemies) {
      if (!e.alive || Math.abs(e.x - pos.x) > 1 || Math.abs(e.y - pos.y) > 1) continue
      let dmg = 17 + skillPowerBonus
      if (e.lastSetupBy && e.lastSetupBy.heroId !== hero.id && state.turn - e.lastSetupBy.turn <= 2) {
        dmg += recordHeroSynergy(state, e.lastSetupBy.heroId, hero.id, e, 'Solar Flare combo').bonusDamage
      }
      e.statuses.burn = Math.max(e.statuses.burn || 0, 2)
      applyDamage(state, hero, e, dmg, { element: 'lava', comboLabel: ignited ? 'SOLAR INFERNO!' : 'BURN!' })
      if (e.alive) e.lastSetupBy = { heroId: hero.id, kind: 'burn', turn: state.turn }
      hits++
    }
    for (const kp of kegsInBlast) {
      if (tileAt(state, kp.x, kp.y)?.kind === 'keg') {
        detonateKeg(state, hero, kp.x, kp.y)
        ignited = true
      }
    }
    hero.lastActionSummary = `Solar Flare at (${pos.x},${pos.y}) — ${hits} scorched${ignited ? ' [INFERNO!]' : ''}`
    logEvent(state, `${hero.name} calls Solar Flare at (${pos.x},${pos.y}), scorching ${hits} foes${ignited ? ' & igniting oil!' : '!'}`, ignited ? 'combo' : 'skill', hero.id)
    return { ok: true, summary: hero.lastActionSummary, ignited }
  }

  if (name === 'radiant_aegis') {
    let shielded = 0
    for (const ally of state.heroes) {
      if (!ally.alive || dist(hero, ally) > 3) continue
      ally.statuses.shield = (ally.statuses.shield || 0) + 20 + skillPowerBonus
      delete ally.statuses.burn
      delete ally.statuses.acid
      delete ally.statuses.blind
      emitFx(state, { kind: 'aegis', x: ally.x, y: ally.y, color: '#fef08a' })
      shielded++
    }
    hero.lastActionSummary = `Radiant Aegis (${shielded} allies shielded)`
    logEvent(state, `${hero.name} invokes Radiant Aegis, shielding ${shielded} heroes!`, 'skill', hero.id)
    return { ok: true, summary: hero.lastActionSummary }
  }

  if (name === 'frost_nova') {
    const pos = resolveSkillPos(state, act)
    if (!pos || !inBounds(pos.x, pos.y) || dist(hero, pos) > def.range) return { ok: false, reason: 'Frost Nova target out of range.' }
    emitFx(state, { kind: 'frost_nova', x: pos.x, y: pos.y, color: '#38bdf8' })
    // Freeze water tiles in 3x3 into frictionless ice!
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const t = tileAt(state, pos.x + dx, pos.y + dy)
        if (t?.kind === 'water') t.kind = 'ice'
      }
    }
    let frozenCount = 0
    let brittleCount = 0
    for (const e of state.enemies) {
      if (!e.alive || Math.abs(e.x - pos.x) > 1 || Math.abs(e.y - pos.y) > 1) continue
      let dmg = 14 + skillPowerBonus
      let comboLabel = 'FROZEN!'
      const onAcid = e.statuses.acid > 0 || tileAt(state, e.x, e.y)?.kind === 'acid'
      if (onAcid) {
        // Elemental Reaction 4: acid + Frost -> Brittle Crystal (+50% crit damage!)
        dmg = Math.round((dmg + emberBonus) * 1.5)
        e.statuses.brittle = 2
        comboLabel = 'BRITTLE CRYSTAL (+50%)!'
        brittleCount++
        hero.stats.combosTriggered++
        state.floorStats.brittleCrystals = (state.floorStats.brittleCrystals || 0) + 1
        state.floorStats.thermalShocks++
        state.runStats.totalCombos++
        state.comboCounter = (state.comboCounter || 0) + 1
        emitFx(state, { kind: 'brittle_crystal', x: e.x, y: e.y, color: '#67e8f9' })
        if (e.lastSetupBy && e.lastSetupBy.heroId !== hero.id && state.turn - e.lastSetupBy.turn <= 2) {
          dmg += recordHeroSynergy(state, e.lastSetupBy.heroId, hero.id, e, 'Brittle Crystal').bonusDamage
        }
      }
      e.statuses.frozen = 1
      e.intent = null // Freezing cancels the enemy's telegraph!
      applyDamage(state, hero, e, dmg, { element: 'frost', comboLabel, skipBrittleConsume: onAcid })
      if (e.alive) e.lastSetupBy = { heroId: hero.id, kind: 'frozen', turn: state.turn }
      frozenCount++
    }
    hero.lastActionSummary = `Frost Nova at (${pos.x},${pos.y}) — froze ${frozenCount}${brittleCount ? `, ${brittleCount} BRITTLE!` : ''}`
    logEvent(state, `${hero.name} unleashes Frost Nova at (${pos.x},${pos.y}), freezing ${frozenCount} foes${brittleCount ? ' [BRITTLE CRYSTAL!]' : ''}!`, frozenCount > 0 ? 'combo' : 'skill', hero.id)
    return { ok: true, summary: hero.lastActionSummary, brittleCount }
  }

  if (name === 'arcane_bolt') {
    const prismPos = resolvePropPos(state, act, 'prism')
    if (prismPos && dist(hero, prismPos) <= def.range) {
      return firePrismBeam(state, hero, 'arcane_bolt', prismPos, bonuses)
    }
    const kegPos = resolvePropPos(state, act, 'keg')
    if (kegPos && dist(hero, kegPos) <= def.range) {
      emitFx(state, { kind: 'arcane_bolt', fromX: hero.x, fromY: hero.y, toX: kegPos.x, toY: kegPos.y, color: '#38bdf8' })
      const kRes = detonateKeg(state, hero, kegPos.x, kegPos.y)
      hero.lastActionSummary = `Arcane Bolt detonated Keg at (${kegPos.x},${kegPos.y}) (${kRes.hits} hit)`
      return { ok: true, summary: hero.lastActionSummary, kegDetonation: kRes }
    }
    const target = state.enemies.find((e) => e.alive && e.id === act.targetId)
    if (!target || dist(hero, target) > def.range) return { ok: false, reason: 'Arcane Bolt target out of range.' }
    emitFx(state, { kind: 'arcane_bolt', fromX: hero.x, fromY: hero.y, toX: target.x, toY: target.y, color: '#38bdf8' })
    let dmg = 18 + skillPowerBonus
    let comboLabel = null
    let bondBonus = 0
    const fin = consumeCoordinatedFinisher(state, hero, target, { x: target.x, y: target.y })
    if (fin.triggered) {
      bondBonus = fin.bondBonus
      dmg = Math.round((dmg + bondBonus) * fin.bonusMult)
      comboLabel = '2-PLY FINISHER (+30%)!'
    } else if (target.lastSetupBy && target.lastSetupBy.heroId !== hero.id && state.turn - target.lastSetupBy.turn <= 2) {
      bondBonus = recordHeroSynergy(state, target.lastSetupBy.heroId, hero.id, target, 'Arcane Bolt combo').bonusDamage
      dmg += bondBonus
    }
    const wasFrozen = target.statuses.frozen > 0
    if (wasFrozen) {
      dmg = Math.round(dmg * 1.65) + emberBonus
      delete target.statuses.frozen
      comboLabel = fin.triggered ? '2-PLY SHATTER (+30%)!' : 'SHATTER!'
      hero.stats.combosTriggered++
      state.floorStats.shatterCombos++
      state.runStats.totalCombos++
      state.comboCounter = (state.comboCounter || 0) + 1
    }
    const tx = target.x
    const ty = target.y
    const res = applyDamage(state, hero, target, dmg, { ignoreArmor: wasFrozen, element: 'arcane', comboLabel })
    if (wasFrozen) {
      emitFx(state, { kind: 'shatter', x: tx, y: ty, color: '#bae6fd' })
      for (const other of state.enemies) {
        if (!other.alive || other.id === target.id || dist({ x: tx, y: ty }, other) > 1) continue
        applyDamage(state, hero, other, 9 + emberBonus, { ignoreArmor: true, element: 'frost', comboLabel: 'SHARDS!' })
      }
    }
    // Elemental Reaction 1: water + Lightning/Arcane -> Chain Electroshock across all connected wet tiles!
    const shock = triggerChainElectroshock(state, hero, tx, ty, { emberBonus, bondBonus })
    hero.lastActionSummary = `Arcane Bolt on ${target.name} (${res.dealt} dmg${shock.triggered ? ' · CHAIN SHOCK!' : wasFrozen ? ' SHATTER!' : ''})`
    logEvent(state, `${hero.name} fires Arcane Bolt at ${target.name} for ${res.dealt} dmg${shock.triggered ? ' — CHAIN SHOCK!' : wasFrozen ? ' — SHATTER!' : ''}!`, wasFrozen || shock.triggered ? 'combo' : 'skill', hero.id)
    return { ok: true, summary: hero.lastActionSummary, chainShock: shock }
  }

  if (name === 'chain_lightning') {
    const target = state.enemies.find((e) => e.alive && e.id === act.targetId)
    if (!target || dist(hero, target) > def.range) return { ok: false, reason: 'Chain Lightning target out of range.' }
    let dmg = 17 + skillPowerBonus
    let bondBonus = 0
    if (target.lastSetupBy && target.lastSetupBy.heroId !== hero.id && state.turn - target.lastSetupBy.turn <= 2) {
      bondBonus = recordHeroSynergy(state, target.lastSetupBy.heroId, hero.id, target, 'Chain Lightning combo').bonusDamage
      dmg += bondBonus
    }
    const tx = target.x
    const ty = target.y
    emitFx(state, { kind: 'chain_lightning', fromX: hero.x, fromY: hero.y, tiles: [{ x: hero.x, y: hero.y }, { x: tx, y: ty }], color: '#38bdf8' })
    target.statuses.shocked = Math.max(target.statuses.shocked || 0, 2)
    const r1 = applyDamage(state, hero, target, dmg, { ignoreArmor: true, element: 'lightning', comboLabel: 'SHOCK!' })
    if (target.alive) target.lastSetupBy = { heroId: hero.id, kind: 'shocked', turn: state.turn }
    const shock1 = triggerChainElectroshock(state, hero, tx, ty, { emberBonus, bondBonus })
    // Arc to a second enemy within 3 tiles!
    const jump = state.enemies.find((e) => e.alive && e.id !== target.id && dist({ x: tx, y: ty }, e) <= 3)
    let jumpHits = 0
    if (jump) {
      jump.statuses.shocked = Math.max(jump.statuses.shocked || 0, 2)
      emitFx(state, { kind: 'chain_lightning', fromX: tx, fromY: ty, tiles: [{ x: tx, y: ty }, { x: jump.x, y: jump.y }], color: '#7dd3fc' })
      applyDamage(state, hero, jump, 13 + skillPowerBonus, { ignoreArmor: true, element: 'lightning', comboLabel: 'ARC JUMP!' })
      if (!shock1.triggered) triggerChainElectroshock(state, hero, jump.x, jump.y, { emberBonus, bondBonus })
      jumpHits = 1
    }
    hero.lastActionSummary = `Chain Lightning on ${target.name} (${r1.dealt} dmg${jumpHits ? ' + Arc Jump' : ''}${shock1.triggered ? ' · CHAIN SHOCK!' : ''})`
    logEvent(state, `${hero.name} casts Chain Lightning on ${target.name}${jumpHits ? ` arcing to ${jump.name}` : ''}!`, 'combo', hero.id)
    return { ok: true, summary: hero.lastActionSummary, chainShock: shock1 }
  }

  if (name === 'blink_step') {
    const pos = resolveSkillPos(state, act)
    if (!pos || !inBounds(pos.x, pos.y) || !isPassable(state, pos.x, pos.y, hero.id) || dist(hero, pos) > def.range) {
      return { ok: false, reason: 'Blink Step destination blocked or out of range.' }
    }
    const fromX = hero.x
    const fromY = hero.y
    hero.x = pos.x
    hero.y = pos.y
    hero.statuses.shield = (hero.statuses.shield || 0) + 10
    emitFx(state, { kind: 'blink', fromX, fromY, toX: pos.x, toY: pos.y, color: '#38bdf8' })
    hero.lastActionSummary = `Blinked to (${pos.x},${pos.y}) (+10 Shield)`
    logEvent(state, `${hero.name} blinks across the chamber to (${pos.x},${pos.y}) (+10 Shield).`, 'skill', hero.id)
    return { ok: true, summary: hero.lastActionSummary }
  }

  if (name === 'piercing_arrow') {
    const prismPos = resolvePropPos(state, act, 'prism')
    if (prismPos && dist(hero, prismPos) <= def.range) {
      return firePrismBeam(state, hero, 'piercing_arrow', prismPos, bonuses)
    }
    const kegPos = resolvePropPos(state, act, 'keg')
    if (kegPos && dist(hero, kegPos) <= def.range) {
      emitFx(state, { kind: 'arrow', fromX: hero.x, fromY: hero.y, toX: kegPos.x, toY: kegPos.y, color: '#34d399' })
      const kRes = detonateKeg(state, hero, kegPos.x, kegPos.y)
      hero.lastActionSummary = `Piercing Arrow detonated Keg at (${kegPos.x},${kegPos.y}) (${kRes.hits} hit)`
      return { ok: true, summary: hero.lastActionSummary, kegDetonation: kRes }
    }
    const target = state.enemies.find((e) => e.alive && e.id === act.targetId)
    if (!target || dist(hero, target) > def.range) return { ok: false, reason: 'Piercing Arrow target out of range.' }
    const dx = Math.sign(target.x - hero.x)
    const dy = Math.sign(target.y - hero.y)
    const behind = state.enemies.find((e) => e.alive && e.id !== target.id && e.x === target.x + dx && e.y === target.y + dy)
    const targets = behind ? [target, behind] : [target]
    emitFx(state, { kind: 'arrow', fromX: hero.x, fromY: hero.y, toX: (behind || target).x, toY: (behind || target).y, color: '#34d399' })
    let total = 0
    let hadCombo = false
    for (const t of targets) {
      let dmg = 19 + atkBonus + skillPowerBonus
      let comboLabel = null
      let ignoreArmor = false
      const fin = consumeCoordinatedFinisher(state, hero, t, { x: t.x, y: t.y })
      if (fin.triggered) {
        dmg = Math.round((dmg + fin.bondBonus) * fin.bonusMult)
        comboLabel = '2-PLY FINISHER (+30%)!'
        hadCombo = true
      } else if (t.lastSetupBy && t.lastSetupBy.heroId !== hero.id && state.turn - t.lastSetupBy.turn <= 2) {
        dmg += recordHeroSynergy(state, t.lastSetupBy.heroId, hero.id, t, 'Piercing Arrow finish').bonusDamage
      }
      if (t.statuses.acid > 0) {
        dmg = Math.round(dmg * 1.5) + emberBonus
        ignoreArmor = true
        comboLabel = fin.triggered ? '2-PLY CORROSIVE (+30%)!' : 'CORROSIVE PIERCE!'
        hadCombo = true
        hero.stats.combosTriggered++
        state.floorStats.corrosiveCombos++
        state.runStats.totalCombos++
      } else if (t.statuses.frozen > 0) {
        dmg = Math.round(dmg * 1.5) + emberBonus
        delete t.statuses.frozen
        comboLabel = fin.triggered ? '2-PLY SHATTER (+30%)!' : 'SHATTER SHOT!'
        hadCombo = true
        hero.stats.combosTriggered++
        state.floorStats.shatterCombos++
        state.runStats.totalCombos++
      }
      total += applyDamage(state, hero, t, dmg, { ignoreArmor, element: 'pierce', comboLabel }).dealt
    }
    hero.lastActionSummary = `Piercing Arrow (${total} dmg across ${targets.length} foe${targets.length > 1 ? 's' : ''})`
    logEvent(state, `${hero.name} looses a Piercing Arrow for ${total} damage${hadCombo ? ' [COMBO!]' : ''}!`, hadCombo ? 'combo' : 'skill', hero.id)
    return { ok: true, summary: hero.lastActionSummary }
  }

  if (name === 'snare_trap') {
    const pos = resolveSkillPos(state, act)
    if (!pos || !inBounds(pos.x, pos.y) || dist(hero, pos) > def.range) return { ok: false, reason: 'Snare Trap out of range.' }
    const tile = tileAt(state, pos.x, pos.y)
    if (!tile || tile.kind !== 'floor' || unitAt(state, pos.x, pos.y)) {
      return { ok: false, reason: 'Snare Trap needs an unoccupied floor tile.' }
    }
    tile.kind = 'snare'
    emitFx(state, { kind: 'snare', x: pos.x, y: pos.y, color: '#34d399' })
    hero.lastActionSummary = `Set Snare Trap at (${pos.x},${pos.y})`
    logEvent(state, `${hero.name} sets a Snare Trap at (${pos.x},${pos.y}).`, 'skill', hero.id)
    return { ok: true, summary: hero.lastActionSummary }
  }

  if (name === 'volley') {
    const pos = resolveSkillPos(state, act)
    if (!pos || !inBounds(pos.x, pos.y) || dist(hero, pos) > def.range) return { ok: false, reason: 'Volley target out of range.' }
    emitFx(state, { kind: 'volley', x: pos.x, y: pos.y, color: '#34d399' })
    let hits = 0
    let combos = 0
    for (const e of state.enemies) {
      if (!e.alive || Math.abs(e.x - pos.x) > 1 || Math.abs(e.y - pos.y) > 1) continue
      let dmg = 16 + atkBonus + skillPowerBonus
      let comboLabel = null
      let ignoreArmor = false
      const fin = consumeCoordinatedFinisher(state, hero, e, { x: e.x, y: e.y })
      if (fin.triggered) {
        dmg = Math.round((dmg + fin.bondBonus) * fin.bonusMult)
        comboLabel = '2-PLY VOLLEY (+30%)!'
        combos++
      } else if (e.lastSetupBy && e.lastSetupBy.heroId !== hero.id && state.turn - e.lastSetupBy.turn <= 2) {
        dmg += recordHeroSynergy(state, e.lastSetupBy.heroId, hero.id, e, 'Volley combo').bonusDamage
      }
      if (e.statuses.acid > 0) {
        dmg = Math.round(dmg * 1.55) + emberBonus
        ignoreArmor = true
        comboLabel = fin.triggered ? '2-PLY CORROSIVE (+30%)!' : 'CORROSIVE BARRAGE!'
        combos++
        hero.stats.combosTriggered++
        state.floorStats.corrosiveCombos++
        state.runStats.totalCombos++
      }
      applyDamage(state, hero, e, dmg, { ignoreArmor, element: 'pierce', comboLabel })
      hits++
    }
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (tileAt(state, pos.x + dx, pos.y + dy)?.kind === 'keg') {
          detonateKeg(state, hero, pos.x + dx, pos.y + dy)
          combos++
        }
      }
    }
    hero.lastActionSummary = `Volley at (${pos.x},${pos.y}) — ${hits} hit${combos ? `, ${combos} CORROSIVE!` : ''}`
    logEvent(state, `${hero.name} rains a Volley at (${pos.x},${pos.y}) hitting ${hits} foes${combos ? ' [CORROSIVE BARRAGE!]' : ''}!`, combos > 0 ? 'combo' : 'skill', hero.id)
    return { ok: true, summary: hero.lastActionSummary }
  }

  if (name === 'frost_arrow') {
    const target = state.enemies.find((e) => e.alive && e.id === act.targetId)
    if (!target || dist(hero, target) > def.range) return { ok: false, reason: 'Frost Arrow target out of range.' }
    emitFx(state, { kind: 'arrow', fromX: hero.x, fromY: hero.y, toX: target.x, toY: target.y, color: '#7dd3fc' })
    const tile = tileAt(state, target.x, target.y)
    if (tile?.kind === 'water') tile.kind = 'ice'
    let dmg = 18 + atkBonus + skillPowerBonus
    let comboLabel = 'FROZEN!'
    const onAcid = target.statuses.acid > 0 || tile?.kind === 'acid'
    if (target.lastSetupBy && target.lastSetupBy.heroId !== hero.id && state.turn - target.lastSetupBy.turn <= 2) {
      dmg += recordHeroSynergy(state, target.lastSetupBy.heroId, hero.id, target, 'Frost Arrow combo').bonusDamage
    }
    if (onAcid) {
      dmg = Math.round((dmg + emberBonus) * 1.5)
      target.statuses.brittle = 2
      comboLabel = 'BRITTLE CRYSTAL (+50%)!'
      hero.stats.combosTriggered++
      state.floorStats.brittleCrystals = (state.floorStats.brittleCrystals || 0) + 1
      state.runStats.totalCombos++
      state.comboCounter = (state.comboCounter || 0) + 1
      emitFx(state, { kind: 'brittle_crystal', x: target.x, y: target.y, color: '#67e8f9' })
    }
    target.statuses.frozen = 1
    target.intent = null
    const res = applyDamage(state, hero, target, dmg, { element: 'frost', comboLabel, skipBrittleConsume: onAcid })
    if (target.alive) target.lastSetupBy = { heroId: hero.id, kind: 'frozen', turn: state.turn }
    hero.lastActionSummary = `Frost Arrow on ${target.name} (${res.dealt} dmg${onAcid ? ' · BRITTLE!' : ' · FROZEN'})`
    logEvent(state, `${hero.name} looses Frost Arrow at ${target.name} for ${res.dealt} dmg${onAcid ? ' [BRITTLE CRYSTAL!]' : ''}!`, 'combo', hero.id)
    return { ok: true, summary: hero.lastActionSummary }
  }

  if (name === 'healing_elixir') {
    const target = state.heroes.find((h) => h.alive && h.id === act.targetId) || hero
    if (dist(hero, target) > def.range) return { ok: false, reason: 'Healing Elixir target out of range.' }
    const vialBonus = hero.relics.includes('philosophers_vial') ? 10 : 0
    const healed = healUnit(state, hero, target, 34 + vialBonus + skillPowerBonus)
    delete target.statuses.burn
    delete target.statuses.acid
    delete target.statuses.snared
    delete target.statuses.blind
    hero.lastActionSummary = `Healed ${target.name} (+${healed} HP)`
    logEvent(state, `${hero.name} tosses Healing Elixir to ${target.name} (+${healed} HP & cleansed)!`, 'heal', hero.id)
    return { ok: true, summary: hero.lastActionSummary }
  }

  if (name === 'acid_flask') {
    const pos = resolveSkillPos(state, act)
    if (!pos || !inBounds(pos.x, pos.y) || dist(hero, pos) > def.range) return { ok: false, reason: 'Acid Flask target out of range.' }
    const centerTile = tileAt(state, pos.x, pos.y)
    const isVaporBlast = centerTile?.kind === 'lava'
    if (centerTile?.kind === 'floor') centerTile.kind = 'acid'
    emitFx(state, { kind: 'acid_flask', fromX: hero.x, fromY: hero.y, x: pos.x, y: pos.y, color: '#a3e635' })
    let hits = 0
    let brittleCount = 0
    for (const e of state.enemies) {
      if (!e.alive || Math.abs(e.x - pos.x) > 1 || Math.abs(e.y - pos.y) > 1) continue
      e.statuses.acid = 3
      let dmg = 12 + skillPowerBonus
      let comboLabel = 'ACID SHRED!'
      let madeBrittle = false
      const fin = consumeCoordinatedFinisher(state, hero, e, { x: e.x, y: e.y })
      if (fin.triggered) {
        dmg = Math.round((dmg + fin.bondBonus) * fin.bonusMult)
        comboLabel = '2-PLY ACID (+30%)!'
      } else if (e.lastSetupBy && e.lastSetupBy.heroId !== hero.id && state.turn - e.lastSetupBy.turn <= 2) {
        dmg += recordHeroSynergy(state, e.lastSetupBy.heroId, hero.id, e, 'Acid Flask combo').bonusDamage
      }
      if (e.statuses.frozen > 0) {
        // Acid + Frost -> Brittle Crystal (+50% crit damage!)
        dmg = Math.round((dmg + emberBonus) * 1.5)
        e.statuses.brittle = 2
        comboLabel = 'BRITTLE CRYSTAL (+50%)!'
        madeBrittle = true
        brittleCount++
        hero.stats.combosTriggered++
        state.floorStats.brittleCrystals = (state.floorStats.brittleCrystals || 0) + 1
        state.runStats.totalCombos++
        state.comboCounter = (state.comboCounter || 0) + 1
        emitFx(state, { kind: 'brittle_crystal', x: e.x, y: e.y, color: '#67e8f9' })
      } else if (isVaporBlast) {
        dmg += 11 + emberBonus
        comboLabel = 'VAPOR BLAST!'
        hero.stats.combosTriggered++
        state.floorStats.vaporBlasts++
        state.runStats.totalCombos++
      }
      applyDamage(state, hero, e, dmg, { ignoreArmor: true, element: 'acid', comboLabel, skipBrittleConsume: madeBrittle })
      if (e.alive) e.lastSetupBy = { heroId: hero.id, kind: 'acid', turn: state.turn }
      hits++
    }
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (tileAt(state, pos.x + dx, pos.y + dy)?.kind === 'keg') detonateKeg(state, hero, pos.x + dx, pos.y + dy)
      }
    }
    hero.lastActionSummary = `Acid Flask at (${pos.x},${pos.y}) — shredded ${hits}${brittleCount ? `, ${brittleCount} BRITTLE!` : ''}`
    logEvent(state, `${hero.name} hurls an Acid Flask at (${pos.x},${pos.y}), melting armor on ${hits} foes${brittleCount ? ' [BRITTLE CRYSTAL!]' : isVaporBlast ? ' [VAPOR BLAST!]' : ''}!`, isVaporBlast || brittleCount ? 'combo' : 'skill', hero.id)
    return { ok: true, summary: hero.lastActionSummary }
  }

  if (name === 'alchemist_fire') {
    const pos = resolveSkillPos(state, act)
    if (!pos || !inBounds(pos.x, pos.y) || dist(hero, pos) > def.range) return { ok: false, reason: 'Alchemist Fire target out of range.' }
    emitFx(state, { kind: 'inferno', x: pos.x, y: pos.y, tiles: [{ x: pos.x, y: pos.y }], color: '#f97316' })
    let ignited = false
    const kegsInBlast = []
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const t = tileAt(state, pos.x + dx, pos.y + dy)
        if (t?.kind === 'keg') kegsInBlast.push({ x: t.x, y: t.y })
        else if (t?.kind === 'oil') {
          igniteOilSlick(state, hero, t.x, t.y, { emberBonus })
          ignited = true
        }
      }
    }
    const center = tileAt(state, pos.x, pos.y)
    if (!ignited && center?.kind === 'floor') center.kind = 'oil'
    let hits = 0
    for (const e of state.enemies) {
      if (!e.alive || Math.abs(e.x - pos.x) > 1 || Math.abs(e.y - pos.y) > 1) continue
      let dmg = 14 + skillPowerBonus
      if (e.lastSetupBy && e.lastSetupBy.heroId !== hero.id && state.turn - e.lastSetupBy.turn <= 2) {
        dmg += recordHeroSynergy(state, e.lastSetupBy.heroId, hero.id, e, 'Alchemist Fire combo').bonusDamage
      }
      e.statuses.burn = Math.max(e.statuses.burn || 0, 3)
      applyDamage(state, hero, e, dmg, { ignoreArmor: true, element: 'lava', comboLabel: ignited ? 'ALCHEMIST INFERNO!' : 'IGNITED!' })
      if (e.alive) e.lastSetupBy = { heroId: hero.id, kind: 'burn', turn: state.turn }
      hits++
    }
    for (const kp of kegsInBlast) {
      if (tileAt(state, kp.x, kp.y)?.kind === 'keg') {
        detonateKeg(state, hero, kp.x, kp.y)
        ignited = true
      }
    }
    hero.lastActionSummary = `Alchemist Fire at (${pos.x},${pos.y}) — ${hits} burning${ignited ? ' [RAGING INFERNO!]' : ''}`
    logEvent(state, `${hero.name} hurls Alchemist Fire at (${pos.x},${pos.y}), engulfing ${hits} foes${ignited ? ' in a RAGING INFERNO!' : '!'}`, ignited ? 'combo' : 'skill', hero.id)
    return { ok: true, summary: hero.lastActionSummary, ignited }
  }

  if (name === 'smoke_bomb') {
    const pos = resolveSkillPos(state, act) || { x: hero.x, y: hero.y }
    if (!inBounds(pos.x, pos.y) || dist(hero, pos) > def.range) return { ok: false, reason: 'Smoke Bomb out of range.' }
    emitFx(state, { kind: 'smoke', x: pos.x, y: pos.y, color: '#a78bfa' })
    let alliesCovered = 0
    for (const a of state.heroes) {
      if (!a.alive || Math.abs(a.x - pos.x) > 1 || Math.abs(a.y - pos.y) > 1) continue
      a.statuses.smoke = 2
      alliesCovered++
    }
    for (const e of state.enemies) {
      if (!e.alive || Math.abs(e.x - pos.x) > 1 || Math.abs(e.y - pos.y) > 1) continue
      e.statuses.blind = 1
    }
    hero.lastActionSummary = `Smoke Bomb at (${pos.x},${pos.y}) (${alliesCovered} allies veiled)`
    logEvent(state, `${hero.name} drops a Smoke Bomb at (${pos.x},${pos.y}), veiling ${alliesCovered} allies!`, 'skill', hero.id)
    return { ok: true, summary: hero.lastActionSummary }
  }

  return { ok: false, reason: `Unhandled skill ${name}` }
}

/**
 * Resolve one enemy's turn:
 * 1. Start-of-turn hazard/DoT tick.
 * 2. If frozen -> skip attack & movement (thaw).
 * 3. Resolve its existing telegraph (hitting any hero — or friendly-fired monster! — standing on the telegraphed tiles).
 * 4. Apply the DM's MonsterAction to reposition & lock next round's telegraph.
 */
export function executeEnemyTurn(state, enemyId, dmAction) {
  const enemy = state.enemies.find((e) => e.id === enemyId)
  if (!enemy || !enemy.alive) return { ok: false, reason: 'Enemy defeated.' }

  // Burn/tile hazard tick
  if (enemy.statuses.burn > 0) {
    applyDamage(state, null, enemy, 5, { ignoreArmor: true, element: 'lava', comboLabel: 'BURN' })
    if (!enemy.alive) {
      checkEncounterStatus(state)
      return { ok: true, summary: `${enemy.name} burned to ash.` }
    }
  }
  const standing = tileAt(state, enemy.x, enemy.y)
  if (standing && (standing.kind === 'lava' || standing.kind === 'acid' || standing.kind === 'time_rift' || (standing.kind === 'oil' && enemy.statuses.burn > 0))) {
    triggerTileHazard(state, enemy, null, false)
    if (!enemy.alive) {
      checkEncounterStatus(state)
      return { ok: true, summary: `${enemy.name} fell to ${standing.kind}.` }
    }
  }

  if (enemy.statuses.frozen > 0) {
    enemy.statuses.frozen--
    if (enemy.statuses.frozen <= 0) delete enemy.statuses.frozen
    enemy.intent = null
    emitFx(state, { kind: 'status', x: enemy.x, y: enemy.y, text: 'FROZEN!', color: '#38bdf8' })
    enemy.lastActionSummary = 'Frozen solid — turn skipped!'
    logEvent(state, `${enemy.name} is frozen solid and loses its turn!`, 'combo')
    tickStatusesEndOfRound(enemy)
    return { ok: true, summary: enemy.lastActionSummary }
  }

  // Step 3: Resolve active telegraph
  let resolvedNote = ''
  if (enemy.intent && enemy.intent.tiles?.length) {
    const intent = enemy.intent
    emitFx(state, {
      kind: 'enemy_attack',
      fromX: enemy.x,
      fromY: enemy.y,
      tiles: intent.tiles,
      skill: intent.skill,
      color: enemy.accent || '#f43f5e',
    })
    let hits = 0
    for (const p of intent.tiles) {
      // Enemy fire/burn telegraphs also ignite oil slicks & detonate Kegs!
      if (tileAt(state, p.x, p.y)?.kind === 'keg') {
        detonateKeg(state, enemy, p.x, p.y)
      } else if (intent.effect === 'burn' && tileAt(state, p.x, p.y)?.kind === 'oil') {
        igniteOilSlick(state, enemy, p.x, p.y)
      }
      const victim = unitAt(state, p.x, p.y, enemy.id)
      if (!victim || !victim.alive) continue
      const isFriendlyFire = !HERO_IDS.includes(victim.id)
      const res = applyDamage(state, enemy, victim, intent.damage, {
        element: intent.effect || 'enemy',
        comboLabel: isFriendlyFire ? 'FRIENDLY FIRE!' : intent.skill === 'grav_push' ? 'GRAV SHOVE!' : null,
      })
      if (intent.effect === 'acid') victim.statuses.acid = Math.max(victim.statuses.acid || 0, 2)
      if (intent.effect === 'burn') victim.statuses.burn = Math.max(victim.statuses.burn || 0, 2)
      if (intent.skill === 'grav_push' && victim.alive) {
        const kb = applyKnockback(state, enemy, victim, 2)
        state.floorStats.dmHeroPushes = (state.floorStats.dmHeroPushes || 0) + 1
        logEvent(
          state,
          `🌀 ${enemy.name} shoves ${victim.name} ${kb.moved} tile(s)${kb.hit !== 'none' ? ` into ${kb.hit.toUpperCase()}!` : '!'}`,
          'enemy',
        )
      }
      hits++
      if (isFriendlyFire) {
        logEvent(state, `Redirected! ${enemy.name}'s ${intent.skill} hits ${victim.name} for ${res.dealt} friendly fire!`, 'combo')
      } else {
        logEvent(state, `${enemy.name} unleashes ${intent.skill} on ${victim.name} for ${res.dealt} damage.`, 'enemy')
      }
    }
    if (hits === 0) {
      logEvent(state, `${enemy.name}'s telegraphed ${intent.skill} whiffs empty stone!`, 'move')
    }
    resolvedNote = hits > 0 ? `Struck ${hits} target(s)` : 'Telegraph dodged'
    enemy.intent = null
  }

  checkEncounterStatus(state)
  if (state.status !== 'playing') return { ok: true, summary: resolvedNote || 'Encounter ended' }

  // Step 4: Execute DM's next-turn move + telegraph plan
  const act = dmAction && typeof dmAction === 'object' ? dmAction : { kind: 'guard' }
  const tryMove = (mx, my) => {
    if (enemy.statuses.snared > 0) return false
    if (!Number.isFinite(Number(mx)) || !Number.isFinite(Number(my))) return false
    const x = Math.round(Number(mx))
    const y = Math.round(Number(my))
    if (!inBounds(x, y) || !isPassable(state, x, y, enemy.id)) return false
    if (Math.abs(x - enemy.x) + Math.abs(y - enemy.y) > enemy.moveRange) return false
    const fromX = enemy.x
    const fromY = enemy.y
    enemy.x = x
    enemy.y = y
    emitFx(state, { kind: 'move', unitId: enemy.id, fromX, fromY, toX: x, toY: y, color: enemy.color })
    triggerTileHazard(state, enemy, null, false)
    return true
  }

  if (act.kind === 'move') {
    tryMove(act.x, act.y)
    enemy.lastActionSummary = `${resolvedNote ? `${resolvedNote}; ` : ''}Moved to (${enemy.x},${enemy.y})`
  } else if (act.kind === 'place_trap') {
    if (act.moveX !== undefined && act.moveY !== undefined) tryMove(act.moveX, act.moveY)
    if (enemy.alive) {
      const tx = Math.round(Number(act.x))
      const ty = Math.round(Number(act.y))
      const targetTile = tileAt(state, tx, ty)
      const activeRunes = state.tiles.filter((t) => t.kind === 'temporal_snare').length
      if (
        targetTile &&
        targetTile.kind === 'floor' &&
        !unitAt(state, tx, ty) &&
        dist(enemy, { x: tx, y: ty }) <= 4 &&
        activeRunes < 3 &&
        (enemy.trapCooldown || 0) <= 0
      ) {
        targetTile.kind = 'temporal_snare'
        enemy.trapCooldown = 2
        state.floorStats.dmTrapsPlaced = (state.floorStats.dmTrapsPlaced || 0) + 1
        emitFx(state, { kind: 'temporal_snare', x: tx, y: ty, color: '#e879f9' })
        enemy.lastActionSummary = `${resolvedNote ? `${resolvedNote}; ` : ''}Laid Temporal Snare at (${tx},${ty})`
        logEvent(state, `⏳ DM Counter-Trap: ${enemy.name} inscribes a Temporal Snare Rune at (${tx},${ty})!`, 'boss')
      } else {
        enemy.statuses.shield = (enemy.statuses.shield || 0) + 8
        enemy.lastActionSummary = `${resolvedNote ? `${resolvedNote}; ` : ''}Fortified (+8 Shield)`
      }
    }
  } else if (act.kind === 'telegraph') {
    if (act.moveX !== undefined && act.moveY !== undefined) tryMove(act.moveX, act.moveY)
    if (enemy.alive) {
      const livingHeroes = state.heroes.filter((h) => h.alive)
      let targetHero = livingHeroes.find((h) => h.id === act.targetId) || null
      // Enforce Seraphina taunt if active and in reach
      const seraphina = livingHeroes.find((h) => h.id === 'seraphina')
      if (enemy.statuses.taunt > 0 && seraphina && dist(enemy, seraphina) <= enemy.attackRange + 2) {
        targetHero = seraphina
      }
      let aimPos = null
      if (targetHero) aimPos = { x: targetHero.x, y: targetHero.y }
      else if (Number.isFinite(Number(act.x)) && Number.isFinite(Number(act.y))) {
        aimPos = { x: Math.round(Number(act.x)), y: Math.round(Number(act.y)) }
      } else if (livingHeroes.length) {
        targetHero = [...livingHeroes].sort((a, b) => dist(enemy, a) - dist(enemy, b))[0]
        aimPos = { x: targetHero.x, y: targetHero.y }
      }
      const maxReach = act.skill === 'grav_push' ? Math.max(enemy.attackRange + 1, 3) : enemy.attackRange + 1
      if (aimPos && dist(enemy, aimPos) <= maxReach) {
        const rawSkill = ['strike', 'aoe_blast', 'line_lance', 'grav_push'].includes(act.skill) ? act.skill : enemy.defaultSkill || 'strike'
        const allowedSkill =
          rawSkill === 'aoe_blast' && enemy.attackRange < 3 && !enemy.boss
            ? 'strike'
            : rawSkill === 'line_lance' && enemy.attackRange < 4 && !enemy.boss
              ? 'strike'
              : rawSkill
        enemy.intent = {
          sourceId: enemy.id,
          sourceName: enemy.name,
          skill: allowedSkill,
          damage: allowedSkill === 'aoe_blast' ? Math.round(enemy.attackPower * 0.9) : allowedSkill === 'grav_push' ? Math.round(enemy.attackPower * 0.85) : enemy.attackPower,
          effect:
            allowedSkill === 'grav_push'
              ? 'push'
              : enemy.kind === 'plague_hexer' || enemy.kind === 'blight_slime'
                ? 'acid'
                : enemy.kind === 'ember_imp' || enemy.kind === 'magma_golem'
                  ? 'burn'
                  : null,
          tiles: computeTelegraphTiles(state, enemy, allowedSkill, aimPos),
          targetHeroId: targetHero?.id || null,
        }
        enemy.lastActionSummary = `${resolvedNote ? `${resolvedNote}; ` : ''}Telegraphing ${allowedSkill}`
      } else {
        enemy.lastActionSummary = `${resolvedNote ? `${resolvedNote}; ` : ''}Closing distance`
      }
    }
  } else {
    enemy.statuses.shield = (enemy.statuses.shield || 0) + 8
    enemy.lastActionSummary = `${resolvedNote ? `${resolvedNote}; ` : ''}Fortified (+8 Shield)`
  }

  tickStatusesEndOfRound(enemy)
  checkEncounterStatus(state)
  return { ok: true, summary: enemy.lastActionSummary }
}

/** Build compact telemetry snapshot for Tinker Architect (`gambit_forge.nl` and `dm_adapt.nl`). */
export function buildTelemetry(state) {
  return {
    floor: state.floor,
    floorName: state.floorName,
    turn: state.turn,
    status: state.status,
    heroes: state.heroes.map((h) => ({
      id: h.id,
      name: h.name,
      role: h.role,
      hp: h.hp,
      maxHp: h.maxHp,
      mana: h.mana,
      maxMana: h.maxMana,
      alive: h.alive,
      damageDealt: h.stats.damageDealt,
      damageTaken: h.stats.damageTaken,
      healingDone: h.stats.healingDone,
      hazardPushes: h.stats.hazardPushes,
      combosTriggered: h.stats.combosTriggered,
      kills: h.stats.kills,
      skillsUsed: { ...h.stats.skillsUsed },
      relics: [...h.relics],
    })),
    enemiesRemaining: state.enemies.filter((e) => e.alive).length,
    enemiesDefeated: state.floorStats.enemiesDefeated,
    hazardKnockbacks: state.floorStats.hazardKnockbacks,
    shatterCombos: state.floorStats.shatterCombos,
    corrosiveCombos: state.floorStats.corrosiveCombos,
    chainElectroshocks: state.floorStats.chainElectroshocks || 0,
    ragingInfernos: state.floorStats.ragingInfernos || 0,
    iceSkids: state.floorStats.iceSkids || 0,
    brittleCrystals: state.floorStats.brittleCrystals || 0,
    bondCombos: state.floorStats.bondCombos || 0,
    kegDetonations: state.floorStats.kegDetonations || 0,
    dominoChains: state.floorStats.dominoChains || 0,
    prismDeflections: state.floorStats.prismDeflections || 0,
    coordinatedFinishers: state.floorStats.coordinatedFinishers || 0,
    dmTrapsPlaced: state.floorStats.dmTrapsPlaced || 0,
    dmHeroPushes: state.floorStats.dmHeroPushes || 0,
    rangedKites: state.floorStats.rangedKites || 0,
    chestsOpened: state.floorStats.chestsOpened,
    shrinesUsed: state.floorStats.shrinesUsed,
    bossPhase2: Boolean(state.chronoShiftTriggered),
    highlights: state.highlights.slice(0, 8),
  }
}

/** Build a clean JSON observation snapshot for a Hero Gambit (`GambitCtx`). */
export function buildHeroObservation(state, heroId, heroState = {}) {
  const self = state.heroes.find((h) => h.id === heroId)
  const telegraphs = state.enemies
    .filter((e) => e.alive && e.intent)
    .map((e) => ({ ...e.intent, tiles: e.intent.tiles.map((p) => ({ ...p })) }))
  const hazards = state.tiles
    .filter((t) => t.kind === 'lava' || t.kind === 'acid' || t.kind === 'snare' || t.kind === 'temporal_snare' || t.kind === 'time_rift')
    .map((t) => ({ x: t.x, y: t.y, kind: t.kind }))
  const chests = state.tiles.filter((t) => t.kind === 'chest' && !t.opened).map((t) => ({ x: t.x, y: t.y, opened: false }))
  const shrines = state.tiles.filter((t) => t.kind === 'shrine' && t.charges > 0).map((t) => ({ x: t.x, y: t.y, charges: t.charges }))
  const kegs = state.tiles.filter((t) => t.kind === 'keg').map((t) => ({ x: t.x, y: t.y }))
  const prisms = state.tiles.filter((t) => t.kind === 'prism').map((t) => ({ x: t.x, y: t.y }))
  const partySetups = (state.partySetups || [])
    .filter((s) => !s.consumedBy && state.turn - s.turn <= 1)
    .map((s) => ({ ...s, tile: { ...s.tile } }))

  const packHero = (h) => ({
    id: h.id,
    name: h.name,
    role: h.role,
    x: h.x,
    y: h.y,
    hp: h.hp,
    maxHp: h.maxHp,
    mana: h.mana,
    maxMana: h.maxMana,
    ap: h.ap,
    armor: h.armor,
    attackPower: h.attackPower,
    attackRange: h.attackRange,
    moveRange: h.moveRange + (h.relics.includes('obsidian_greaves') ? 1 : 0),
    alive: h.alive,
    cooldowns: { ...h.cooldowns },
    statuses: { ...h.statuses },
    relics: [...h.relics],
    unlockedSkills: [...(h.unlockedSkills || [])],
    upgradedSkills: [...(h.upgradedSkills || [])],
  })

  return {
    self: packHero(self),
    allies: state.heroes.filter((h) => h.alive && h.id !== heroId).map(packHero),
    enemies: state.enemies
      .filter((e) => e.alive)
      .map((e) => ({
        id: e.id,
        kind: e.kind,
        name: e.name,
        x: e.x,
        y: e.y,
        hp: e.hp,
        maxHp: e.maxHp,
        armor: e.armor,
        attackPower: e.attackPower,
        attackRange: e.attackRange,
        moveRange: e.moveRange,
        boss: e.boss,
        elite: Boolean(e.elite),
        phase: e.phase || 1,
        trait: e.trait ? { id: e.trait.id, name: e.trait.name, mechanic: e.trait.mechanic, description: e.trait.description } : null,
        alive: e.alive,
        statuses: { ...e.statuses },
        intent: e.intent ? { ...e.intent, tiles: e.intent.tiles.map((p) => ({ ...p })) } : null,
      })),
    tiles: state.tiles.map((t) => ({ x: t.x, y: t.y, kind: t.kind, hp: t.hp, charges: t.charges, opened: t.opened })),
    hazards,
    telegraphs,
    chests,
    shrines,
    kegs,
    prisms,
    partySetups,
    bonds: Object.values(state.bonds || {}).map((b) => ({ ...b, heroes: [...b.heroes] })),
    comboCounter: state.comboCounter || 0,
    floor: state.floor,
    turn: state.turn,
    state: structuredClone(heroState || {}),
  }
}

/** Build a clean JSON observation snapshot for the Dungeon Master (`DungeonMasterCtx`). */
export function buildDmObservation(state, enemyId, dmState = {}) {
  const self = state.enemies.find((e) => e.id === enemyId)
  const topDamage = [...state.heroes].sort((a, b) => b.stats.damageDealt - a.stats.damageDealt)[0]
  return {
    self: {
      id: self.id,
      kind: self.kind,
      name: self.name,
      x: self.x,
      y: self.y,
      hp: self.hp,
      maxHp: self.maxHp,
      armor: self.armor,
      attackPower: self.attackPower,
      attackRange: self.attackRange,
      moveRange: self.moveRange,
      boss: self.boss,
      elite: Boolean(self.elite),
      phase: self.phase || 1,
      trait: self.trait ? { id: self.trait.id, name: self.trait.name, mechanic: self.trait.mechanic, description: self.trait.description } : null,
      alive: self.alive,
      statuses: { ...self.statuses },
      intent: self.intent ? { ...self.intent, tiles: self.intent.tiles.map((p) => ({ ...p })) } : null,
    },
    allies: state.enemies
      .filter((e) => e.alive && e.id !== enemyId)
      .map((e) => ({
        id: e.id,
        kind: e.kind,
        name: e.name,
        x: e.x,
        y: e.y,
        hp: e.hp,
        maxHp: e.maxHp,
        armor: e.armor,
        attackPower: e.attackPower,
        attackRange: e.attackRange,
        moveRange: e.moveRange,
        boss: e.boss,
        elite: Boolean(e.elite),
        phase: e.phase || 1,
        trait: e.trait ? { id: e.trait.id, name: e.trait.name, mechanic: e.trait.mechanic, description: e.trait.description } : null,
        alive: e.alive,
        statuses: { ...e.statuses },
        intent: null,
      })),
    heroes: state.heroes
      .filter((h) => h.alive)
      .map((h) => ({
        id: h.id,
        name: h.name,
        role: h.role,
        x: h.x,
        y: h.y,
        hp: h.hp,
        maxHp: h.maxHp,
        mana: h.mana,
        maxMana: h.maxMana,
        ap: h.ap,
        armor: h.armor,
        attackPower: h.attackPower,
        attackRange: h.attackRange,
        moveRange: h.moveRange,
        alive: h.alive,
        cooldowns: { ...h.cooldowns },
        statuses: { ...h.statuses },
        relics: [...h.relics],
        unlockedSkills: [...(h.unlockedSkills || [])],
        upgradedSkills: [...(h.upgradedSkills || [])],
      })),
    tiles: state.tiles.map((t) => ({ x: t.x, y: t.y, kind: t.kind, hp: t.hp })),
    hazards: state.tiles
      .filter((t) => t.kind === 'lava' || t.kind === 'acid' || t.kind === 'snare' || t.kind === 'temporal_snare' || t.kind === 'time_rift')
      .map((t) => ({ x: t.x, y: t.y, kind: t.kind })),
    kegs: state.tiles.filter((t) => t.kind === 'keg').map((t) => ({ x: t.x, y: t.y })),
    prisms: state.tiles.filter((t) => t.kind === 'prism').map((t) => ({ x: t.x, y: t.y })),
    floor: state.floor,
    turn: state.turn,
    phase2Active: Boolean(state.chronoShiftTriggered),
    partyProfile: {
      topDamageHero: topDamage?.stats.damageDealt > 0 ? topDamage.id : null,
      hazardKnockbacks: state.runStats.totalKnockbacks,
      healingDone: state.runStats.totalHealing,
      freezeCount: state.floorStats.shatterCombos,
      acidCombos: state.floorStats.corrosiveCombos,
      elementalReactions:
        (state.floorStats.chainElectroshocks || 0) +
        (state.floorStats.ragingInfernos || 0) +
        (state.floorStats.iceSkids || 0) +
        (state.floorStats.brittleCrystals || 0),
      kegDetonations: state.floorStats.kegDetonations || 0,
      prismDeflections: state.floorStats.prismDeflections || 0,
      coordinatedFinishers: state.floorStats.coordinatedFinishers || 0,
      rangedKites: state.floorStats.rangedKites || 0,
    },
    state: structuredClone(dmState || {}),
  }
}

// ============================================================================
// Combinatorial Physics-Search Primitives (Elemental Clusters, Telegraph-Shift
// Solvers, Exact 1-Ply Forward Model Preview, and Tactical Ghost Overlay)
// ============================================================================

const CLUSTER_META = {
  water: { reactionName: 'Chain Electroshock', triggerSkills: ['arcane_bolt', 'chain_lightning', 'frost_nova'] },
  oil: { reactionName: 'Raging Inferno', triggerSkills: ['alchemist_fire', 'solar_flare', 'shield_bash'] },
  ice: { reactionName: 'Frictionless Skid', triggerSkills: ['shield_bash'] },
  acid: { reactionName: 'Brittle Crystal', triggerSkills: ['frost_nova', 'frost_arrow', 'volley', 'piercing_arrow'] },
}

/**
 * Enumerate every 4-connected elemental cluster (`water`, `oil`, `ice`, `acid`) along with
 * every living enemy inside the cluster AND every living enemy 1 push (1..2 tiles) away!
 */
export function findElementalClusters(state) {
  const visited = new Set()
  const clusters = []
  const livingEnemies = (state.enemies || []).filter((e) => e.alive)
  const livingHeroes = (state.heroes || []).filter((h) => h.alive)

  for (const tile of state.tiles || []) {
    if (!CLUSTER_META[tile.kind]) continue
    const key = `${tile.x},${tile.y}`
    if (visited.has(key)) continue
    const group = connectedTiles(state, tile.x, tile.y, tile.kind)
    for (const p of group) visited.add(`${p.x},${p.y}`)
    const groupSet = new Set(group.map((p) => `${p.x},${p.y}`))

    let sx = 0
    let sy = 0
    for (const p of group) {
      sx += p.x
      sy += p.y
    }
    const center = { x: Math.round(sx / group.length), y: Math.round(sy / group.length) }

    const enemiesInside = livingEnemies
      .filter((e) => groupSet.has(`${e.x},${e.y}`))
      .map((e) => ({ id: e.id, name: e.name, x: e.x, y: e.y, hp: e.hp }))
    const heroesInside = livingHeroes
      .filter((h) => groupSet.has(`${h.x},${h.y}`))
      .map((h) => ({ id: h.id, name: h.name, x: h.x, y: h.y }))

    const enemiesOnePushAway = []
    for (const e of livingEnemies) {
      if (groupSet.has(`${e.x},${e.y}`)) continue
      let bestPush = null
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const pushFromX = e.x - dx
        const pushFromY = e.y - dy
        const fromTile = tileAt(state, pushFromX, pushFromY)
        if (!fromTile || fromTile.kind === 'wall' || fromTile.kind === 'pillar') continue
        // Trace 1..2 step push along (dx, dy)
        for (let step = 1; step <= 2; step++) {
          const tx = e.x + dx * step
          const ty = e.y + dy * step
          const tt = tileAt(state, tx, ty)
          if (!tt || tt.kind === 'wall' || tt.kind === 'pillar') break
          if (step === 1 && unitAt(state, tx, ty, e.id)) break
          if (groupSet.has(`${tx},${ty}`)) {
            if (!bestPush || step < bestPush.stepsNeeded) {
              bestPush = {
                enemyId: e.id,
                enemyName: e.name,
                x: e.x,
                y: e.y,
                pushFrom: { x: pushFromX, y: pushFromY },
                entryTile: { x: tx, y: ty },
                stepsNeeded: step,
              }
            }
            break
          }
          if (unitAt(state, tx, ty, e.id)) break
        }
      }
      if (bestPush) enemiesOnePushAway.push(bestPush)
    }

    const meta = CLUSTER_META[tile.kind]
    clusters.push({
      id: `${tile.kind}_${group[0].x}_${group[0].y}`,
      kind: tile.kind,
      tiles: group,
      size: group.length,
      center,
      enemiesInside,
      heroesInside,
      enemiesOnePushAway,
      triggerSkills: [...meta.triggerSkills],
      reactionName: meta.reactionName,
    })
  }
  return clusters
}

/** Pure knockback trajectory trace matching applyKnockback() physics (including Frictionless Ice Skid!). */
function traceKnockback(state, from, target, steps = 2) {
  const dx = Math.sign(target.x - from.x)
  const dy = Math.sign(target.y - from.y)
  let cx = target.x
  let cy = target.y
  const path = [{ x: cx, y: cy }]
  if (dx === 0 && dy === 0) return { x: cx, y: cy, hit: 'none', skid: false, path }
  let skidding = tileAt(state, cx, cy)?.kind === 'ice'
  const maxSteps = Math.max(GRID_W, GRID_H)
  for (let s = 0; s < (skidding ? maxSteps : steps); s++) {
    const nx = cx + dx
    const ny = cy + dy
    const t = tileAt(state, nx, ny)
    if (!t || t.kind === 'wall') return { x: cx, y: cy, hit: 'wall', skid: skidding, path }
    if (t.kind === 'pillar') return { x: cx, y: cy, hit: 'pillar', skid: skidding, path }
    if (t.kind === 'keg') return { x: cx, y: cy, hit: 'keg', skid: skidding, path }
    if (t.kind === 'prism') return { x: cx, y: cy, hit: 'prism', skid: skidding, path }
    if (unitAt(state, nx, ny, target.id)) return { x: cx, y: cy, hit: 'unit', skid: skidding, path }
    cx = nx
    cy = ny
    path.push({ x: cx, y: cy })
    if (t.kind === 'ice') skidding = true
    if (t.kind === 'oil' && target.statuses?.burn > 0) return { x: cx, y: cy, hit: 'oil', skid: skidding, path }
    if (t.kind === 'lava' || t.kind === 'acid' || t.kind === 'snare' || t.kind === 'temporal_snare' || t.kind === 'time_rift') {
      return { x: cx, y: cy, hit: t.kind, skid: skidding, path }
    }
  }
  return { x: cx, y: cy, hit: 'none', skid: skidding, path }
}

/**
 * List exact knockback vectors that redirect an enemy's active telegraph onto another monster
 * (friendly fire!) or clear an endangered ally (or self) out of danger.
 */
export function findTelegraphShiftOpportunities(state, heroId = null) {
  const hero = heroId ? state.heroes.find((h) => h.id === heroId && h.alive) : null
  const livingHeroes = (state.heroes || []).filter((h) => h.alive)
  const livingEnemies = (state.enemies || []).filter((e) => e.alive)
  const opportunities = []

  const canBash =
    hero &&
    hero.id === 'seraphina' &&
    (hero.cooldowns?.shield_bash || 0) <= 0 &&
    hero.mana >= (SKILL_DEFS.shield_bash?.mana || 10)

  for (const e of livingEnemies) {
    if (!e.intent || !e.intent.tiles?.length) continue
    const origSet = new Set(e.intent.tiles.map((p) => `${p.x},${p.y}`))

    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const px = e.x - dx
      const py = e.y - dy
      const standTile = tileAt(state, px, py)
      if (!standTile || standTile.kind === 'wall' || standTile.kind === 'pillar') continue
      const occ = unitAt(state, px, py, hero?.id || null)
      if (occ && (!hero || occ.id !== hero.id)) continue

      const kb = traceKnockback(state, { x: px, y: py }, e, 2)
      const totalDx = kb.x - e.x
      const totalDy = kb.y - e.y
      if (totalDx === 0 && totalDy === 0) continue

      const shiftedTiles = e.intent.tiles
        .map((p) => ({ x: p.x + totalDx, y: p.y + totalDy }))
        .filter((p) => inBounds(p.x, p.y) && tileAt(state, p.x, p.y)?.kind !== 'wall')
      const shiftedSet = new Set(shiftedTiles.map((p) => `${p.x},${p.y}`))

      const friendlyFireTargets = livingEnemies
        .filter((other) => other.id !== e.id && shiftedSet.has(`${other.x},${other.y}`))
        .map((other) => ({ id: other.id, name: other.name, x: other.x, y: other.y }))
      const alliesCleared = livingHeroes
        .filter((h) => origSet.has(`${h.x},${h.y}`) && !shiftedSet.has(`${h.x},${h.y}`))
        .map((h) => ({ id: h.id, name: h.name, x: h.x, y: h.y }))
      const alliesEndangered = livingHeroes
        .filter((h) => !origSet.has(`${h.x},${h.y}`) && shiftedSet.has(`${h.x},${h.y}`))
        .map((h) => ({ id: h.id, name: h.name, x: h.x, y: h.y }))

      if (!friendlyFireTargets.length && !alliesCleared.length && kb.hit === 'none') continue

      const canExecuteNow = Boolean(canBash && hero && hero.x === px && hero.y === py)
      const hazardScore = kb.hit === 'lava' ? 28 : kb.hit === 'acid' || kb.hit === 'pillar' || kb.hit === 'unit' ? 20 : kb.hit !== 'none' ? 14 : 0
      const score =
        friendlyFireTargets.length * 45 +
        alliesCleared.length * 32 -
        alliesEndangered.length * 28 +
        hazardScore +
        (kb.skid ? 18 : 0) +
        (canExecuteNow ? 10 : 0)

      opportunities.push({
        enemyId: e.id,
        enemyName: e.name,
        skill: e.intent.skill,
        damage: e.intent.damage,
        pushFrom: { x: px, y: py },
        dx,
        dy,
        landPos: { x: kb.x, y: kb.y },
        skid: kb.skid,
        skidPath: kb.path,
        hazardHit: kb.hit,
        shiftedTiles,
        friendlyFireTargets,
        alliesCleared,
        alliesEndangered,
        canExecuteNow,
        score,
      })
    }
  }

  opportunities.sort((a, b) => b.score - a.score)
  return opportunities
}

function estimateUnitIncomingDanger(state, unit) {
  if (!unit || !unit.alive) return 0
  let incoming = 0
  const smokeMult = unit.statuses?.smoke > 0 ? 0.55 : 1
  for (const e of state.enemies || []) {
    if (!e.alive || !e.intent || !e.intent.tiles?.length) continue
    if (e.intent.tiles.some((p) => p.x === unit.x && p.y === unit.y)) {
      const armor = Math.max(0, (unit.armor || 0) - (unit.statuses?.acid > 0 ? 4 : 0))
      const raw = Math.max(1, Math.round(e.intent.damage * smokeMult) - armor)
      incoming += raw
    }
  }
  const tile = tileAt(state, unit.x, unit.y)
  const resist = unit.relics?.includes('obsidian_greaves') ? 0.5 : 1
  if (tile?.kind === 'lava') incoming += Math.round(12 * resist)
  else if (tile?.kind === 'acid') incoming += Math.round(9 * resist)
  else if (tile?.kind === 'temporal_snare') incoming += 12
  else if (tile?.kind === 'time_rift') incoming += 10
  const shield = unit.statuses?.shield || 0
  return Math.max(0, incoming - shield)
}

function cloneCombatState(state) {
  return {
    seed: state.seed,
    floor: state.floor,
    floorName: state.floorName,
    floorSubtitle: state.floorSubtitle,
    floorTheme: state.floorTheme,
    turn: state.turn,
    status: state.status,
    tiles: state.tiles.map((t) => ({ ...t })),
    heroes: state.heroes.map((h) => ({
      ...h,
      cooldowns: { ...h.cooldowns },
      statuses: { ...h.statuses },
      relics: [...h.relics],
      unlockedSkills: [...(h.unlockedSkills || [])],
      upgradedSkills: [...(h.upgradedSkills || [])],
      stats: { ...h.stats, skillsUsed: { ...(h.stats?.skillsUsed || {}) } },
    })),
    enemies: state.enemies.map((e) => ({
      ...e,
      statuses: { ...e.statuses },
      trait: e.trait ? { ...e.trait } : null,
      lastSetupBy: e.lastSetupBy ? { ...e.lastSetupBy } : null,
      intent: e.intent ? { ...e.intent, tiles: e.intent.tiles.map((p) => ({ ...p })) } : null,
    })),
    relicPool: [...(state.relicPool || [])],
    forgedRelics: (state.forgedRelics || []).map((r) => ({ ...r, statBonus: r.statBonus ? { ...r.statBonus } : undefined })),
    pendingForge: state.pendingForge ? { ...state.pendingForge } : null,
    bonds: Object.fromEntries(Object.entries(state.bonds || {}).map(([k, v]) => [k, { ...v, heroes: [...v.heroes] }])),
    comboCounter: state.comboCounter || 0,
    partySetups: (state.partySetups || []).map((s) => ({ ...s, tile: { ...s.tile } })),
    setupSeq: state.setupSeq || 0,
    lastComboCallout: state.lastComboCallout ? { ...state.lastComboCallout } : null,
    calloutSeq: state.calloutSeq || 0,
    chronoShiftTriggered: Boolean(state.chronoShiftTriggered),
    chronoShiftPending: Boolean(state.chronoShiftPending),
    floorStats: { ...state.floorStats },
    runStats: { ...state.runStats },
    highlights: [],
    log: [],
    fx: [],
    fxSeq: 0,
    logSeq: 0,
    banter: [],
  }
}

function checkHeroActionLegality(state, hero, act) {
  if (!hero || !hero.alive) return { ok: false, reason: 'Hero is incapacitated.' }
  if (!act || typeof act !== 'object') return { ok: false, reason: 'Missing action.' }
  if (act.kind === 'guard') return { ok: true }
  if (act.kind === 'move') {
    const x = Math.round(Number(act.x))
    const y = Math.round(Number(act.y))
    const maxMove = hero.statuses.snared > 0 ? 0 : hero.moveRange + (hero.relics.includes('obsidian_greaves') ? 1 : 0)
    if (!inBounds(x, y) || !isPassable(state, x, y, hero.id) || Math.abs(x - hero.x) + Math.abs(y - hero.y) > maxMove) {
      return { ok: false, reason: `Move (${x},${y}) is blocked or exceeds moveRange ${maxMove}.` }
    }
    return { ok: true }
  }
  if (act.kind === 'open_chest') {
    const chest = state.tiles.find((t) => t.kind === 'chest' && !t.opened && dist(hero, t) <= 1)
    return chest ? { ok: true } : { ok: false, reason: 'No unopened chest adjacent.' }
  }
  if (act.kind === 'use_shrine') {
    const shrine = state.tiles.find((t) => t.kind === 'shrine' && t.charges > 0 && dist(hero, t) <= 1)
    return shrine ? { ok: true } : { ok: false, reason: 'No active shrine adjacent.' }
  }
  if (act.kind === 'attack') {
    const kegPos = resolvePropPos(state, act, 'keg')
    if (kegPos && dist(hero, kegPos) <= hero.attackRange) return { ok: true }
    const target = state.enemies.find((e) => e.alive && e.id === act.targetId)
    if (!target || dist(hero, target) > hero.attackRange) return { ok: false, reason: 'Attack target out of range.' }
    return { ok: true }
  }
  if (act.kind === 'skill') {
    const def = SKILL_DEFS[act.name]
    if (!def || def.hero !== hero.id) return { ok: false, reason: `Skill ${act.name} does not belong to ${hero.id}.` }
    if (def.unlockable && !hero.unlockedSkills.includes(act.name)) return { ok: false, reason: `${act.name} not unlocked.` }
    if ((hero.cooldowns[act.name] || 0) > 0 || hero.mana < def.mana) return { ok: false, reason: `${act.name} on cooldown or insufficient mana.` }
    if (def.kind === 'self') return { ok: true }
    if (def.kind === 'ally') {
      const target = state.heroes.find((h) => h.alive && h.id === act.targetId) || hero
      return dist(hero, target) <= def.range ? { ok: true } : { ok: false, reason: 'Ally out of range.' }
    }
    if (def.kind === 'enemy') {
      if (act.name === 'arcane_bolt' || act.name === 'piercing_arrow') {
        const prismPos = resolvePropPos(state, act, 'prism')
        if (prismPos && dist(hero, prismPos) <= def.range) return { ok: true }
      }
      if (act.name === 'shield_bash' || act.name === 'arcane_bolt' || act.name === 'piercing_arrow') {
        const kegPos = resolvePropPos(state, act, 'keg')
        if (kegPos && dist(hero, kegPos) <= def.range) return { ok: true }
      }
      const target =
        state.enemies.find((e) => e.alive && e.id === act.targetId) ||
        (Number.isFinite(Number(act.x))
          ? state.enemies.find((e) => e.alive && e.x === Math.round(Number(act.x)) && e.y === Math.round(Number(act.y)))
          : null)
      return target && dist(hero, target) <= def.range ? { ok: true } : { ok: false, reason: 'Enemy target out of range.' }
    }
    const pos = resolveSkillPos(state, act) || (def.kind === 'pos_or_self' ? { x: hero.x, y: hero.y } : null)
    if (!pos || !inBounds(pos.x, pos.y) || dist(hero, pos) > def.range) return { ok: false, reason: 'Skill target out of range.' }
    if (act.name === 'blink_step' && !isPassable(state, pos.x, pos.y, hero.id)) return { ok: false, reason: 'Blink tile blocked.' }
    if (act.name === 'snare_trap') {
      const tile = tileAt(state, pos.x, pos.y)
      if (!tile || tile.kind !== 'floor' || unitAt(state, pos.x, pos.y)) return { ok: false, reason: 'Snare Trap needs open floor.' }
    }
    return { ok: true }
  }
  return { ok: false, reason: `Unknown action kind ${act.kind}.` }
}

/**
 * Exact 1-ply deterministic forward-model simulation of any GambitAction for `heroId`.
 * Runs the real combat engine on a fast isolated state clone — 100% parity with live resolution!
 */
export function previewHeroAction(state, heroId, action) {
  const heroOrig = state.heroes.find((h) => h.id === heroId)
  const emptyPreview = (reason) => ({
    legal: false,
    reason,
    totalDamage: 0,
    kills: 0,
    healingDone: 0,
    shieldGained: 0,
    reactionsTriggered: [],
    kegsDetonated: 0,
    prismDeflections: 0,
    coordinatedFinishers: 0,
    friendlyFireHits: 0,
    hazardsHit: [],
    telegraphsShifted: 0,
    telegraphsCancelled: 0,
    selfDangerAfter: heroOrig ? estimateUnitIncomingDanger(state, heroOrig) : 0,
    allyDangerDelta: 0,
    endPos: heroOrig ? { x: heroOrig.x, y: heroOrig.y } : { x: 0, y: 0 },
    skidPath: [],
    chainTiles: [],
    prismRays: [],
  })

  const legality = checkHeroActionLegality(state, heroOrig, action)
  if (!legality.ok) return emptyPreview(legality.reason)

  const sim = cloneCombatState(state)
  const simHero = sim.heroes.find((h) => h.id === heroId)
  // Avoid counting start-of-turn burn tick inside action comparison
  const savedBurn = simHero.statuses.burn || 0
  if (savedBurn > 0) delete simHero.statuses.burn

  const enemyBefore = new Map(
    sim.enemies.map((e) => [
      e.id,
      {
        hp: e.hp,
        alive: e.alive,
        x: e.x,
        y: e.y,
        hadIntent: Boolean(e.intent && e.intent.tiles?.length),
        intentKey: e.intent ? e.intent.tiles.map((p) => `${p.x},${p.y}`).join('|') : '',
      },
    ]),
  )
  const heroBefore = new Map(sim.heroes.map((h) => [h.id, { hp: h.hp, shield: h.statuses.shield || 0 }]))
  const alliesDangerBefore = sim.heroes
    .filter((h) => h.alive && h.id !== heroId)
    .reduce((sum, h) => sum + estimateUnitIncomingDanger(sim, h), 0)
  const statsBefore = { ...sim.floorStats }

  const res = executeHeroAction(sim, heroId, action)
  if (savedBurn > 0) simHero.statuses.burn = savedBurn

  let totalDamage = 0
  let kills = 0
  let telegraphsShifted = 0
  let telegraphsCancelled = 0
  let friendlyFireHits = 0
  const livingEnemiesAfter = sim.enemies.filter((e) => e.alive)

  for (const e of sim.enemies) {
    const b = enemyBefore.get(e.id)
    if (!b || !b.alive) continue
    totalDamage += Math.max(0, b.hp - e.hp)
    if (!e.alive) {
      kills++
      if (b.hadIntent) telegraphsCancelled++
      continue
    }
    if (b.hadIntent) {
      if (!e.intent || !e.intent.tiles?.length) {
        telegraphsCancelled++
      } else {
        const afterKey = e.intent.tiles.map((p) => `${p.x},${p.y}`).join('|')
        if (afterKey !== b.intentKey) {
          telegraphsShifted++
          const tileSet = new Set(e.intent.tiles.map((p) => `${p.x},${p.y}`))
          for (const other of livingEnemiesAfter) {
            if (other.id !== e.id && tileSet.has(`${other.x},${other.y}`)) friendlyFireHits++
          }
        }
      }
    }
  }

  let healingDone = 0
  let shieldGained = 0
  for (const h of sim.heroes) {
    const b = heroBefore.get(h.id)
    if (!b) continue
    healingDone += Math.max(0, h.hp - b.hp)
    shieldGained += Math.max(0, (h.statuses.shield || 0) - b.shield)
  }

  const reactionsTriggered = []
  const kegsDetonated = Math.max(0, (sim.floorStats.kegDetonations || 0) - (statsBefore.kegDetonations || 0))
  const prismDeflections = Math.max(0, (sim.floorStats.prismDeflections || 0) - (statsBefore.prismDeflections || 0))
  const coordinatedFinishers = Math.max(0, (sim.floorStats.coordinatedFinishers || 0) - (statsBefore.coordinatedFinishers || 0))
  if ((sim.floorStats.chainElectroshocks || 0) > (statsBefore.chainElectroshocks || 0)) reactionsTriggered.push('CHAIN_SHOCK')
  if ((sim.floorStats.ragingInfernos || 0) > (statsBefore.ragingInfernos || 0)) reactionsTriggered.push('RAGING_INFERNO')
  if ((sim.floorStats.iceSkids || 0) > (statsBefore.iceSkids || 0)) reactionsTriggered.push('ICE_SKID')
  if ((sim.floorStats.brittleCrystals || 0) > (statsBefore.brittleCrystals || 0)) reactionsTriggered.push('BRITTLE_CRYSTAL')
  if ((sim.floorStats.shatterCombos || 0) > (statsBefore.shatterCombos || 0)) reactionsTriggered.push('SHATTER')
  if ((sim.floorStats.corrosiveCombos || 0) > (statsBefore.corrosiveCombos || 0)) reactionsTriggered.push('CORROSIVE_BARRAGE')
  if ((sim.floorStats.vaporBlasts || 0) > (statsBefore.vaporBlasts || 0)) reactionsTriggered.push('VAPOR_BLAST')
  if (kegsDetonated > 0) reactionsTriggered.push('KEG_DOMINO')
  if (prismDeflections > 0) reactionsTriggered.push('PRISM_DEFLECT')
  if (coordinatedFinishers > 0) reactionsTriggered.push('COORDINATED_FINISHER')
  if ((sim.floorStats.bondCombos || 0) > (statsBefore.bondCombos || 0)) reactionsTriggered.push('BOND_COMBO')

  const hazardsHit = []
  if (res?.knockback?.hit && res.knockback.hit !== 'none') hazardsHit.push(res.knockback.hit)
  if (kegsDetonated > 0 && !hazardsHit.includes('keg')) hazardsHit.push('keg')
  if (action.kind === 'move' && isHazardTile(sim, simHero.x, simHero.y)) {
    const tk = tileAt(sim, simHero.x, simHero.y)?.kind
    if (tk) hazardsHit.push(tk)
  }

  const skidPath = []
  const kbFx = sim.fx.find((f) => f.kind === 'ice_skid' || f.kind === 'knockback')
  if (kbFx) {
    const dx = Math.sign(kbFx.toX - kbFx.fromX)
    const dy = Math.sign(kbFx.toY - kbFx.fromY)
    let cx = kbFx.fromX
    let cy = kbFx.fromY
    skidPath.push({ x: cx, y: cy })
    for (let i = 0; i < 12 && (cx !== kbFx.toX || cy !== kbFx.toY); i++) {
      cx += dx
      cy += dy
      skidPath.push({ x: cx, y: cy })
    }
  }

  const chainTiles = []
  const seenChain = new Set()
  const prismRays = []
  const seenPrism = new Set()
  for (const f of sim.fx) {
    if ((f.kind === 'chain_lightning' || f.kind === 'inferno' || f.kind === 'keg_blast') && Array.isArray(f.tiles)) {
      for (const p of f.tiles) {
        const k = `${p.x},${p.y}`
        if (!seenChain.has(k)) {
          seenChain.add(k)
          chainTiles.push({ x: p.x, y: p.y })
        }
      }
    }
    if (f.kind === 'prism_beam' && Array.isArray(f.rays)) {
      for (const r of f.rays) {
        for (const p of r.tiles || []) {
          const k = `${p.x},${p.y}`
          if (!seenPrism.has(k)) {
            seenPrism.add(k)
            prismRays.push({ x: p.x, y: p.y })
          }
        }
      }
    }
  }

  const selfDangerAfter = estimateUnitIncomingDanger(sim, simHero)
  const alliesDangerAfter = sim.heroes
    .filter((h) => h.alive && h.id !== heroId)
    .reduce((sum, h) => sum + estimateUnitIncomingDanger(sim, h), 0)

  return {
    legal: true,
    totalDamage,
    kills,
    healingDone,
    shieldGained,
    reactionsTriggered,
    kegsDetonated,
    prismDeflections,
    coordinatedFinishers,
    friendlyFireHits,
    hazardsHit,
    telegraphsShifted,
    telegraphsCancelled,
    selfDangerAfter,
    allyDangerDelta: alliesDangerAfter - alliesDangerBefore,
    endPos: { x: simHero.x, y: simHero.y },
    skidPath,
    chainTiles,
    prismRays,
  }
}

/** Enumerate high-value legal candidate GambitActions for a hero (for combinatorial utility search & tactical ghost preview). */
export function enumerateHeroCandidateActions(state, heroId) {
  const hero = state.heroes.find((h) => h.id === heroId && h.alive)
  if (!hero) return []
  const out = []
  const seen = new Set()
  const add = (act) => {
    const key = JSON.stringify(act)
    if (seen.has(key)) return
    if (!checkHeroActionLegality(state, hero, act).ok) return
    seen.add(key)
    out.push(act)
  }

  const livingEnemies = state.enemies.filter((e) => e.alive)
  const livingHeroes = state.heroes.filter((h) => h.alive)
  const kegs = state.tiles.filter((t) => t.kind === 'keg')
  const prisms = state.tiles.filter((t) => t.kind === 'prism')

  for (const e of livingEnemies) {
    if (dist(hero, e) <= hero.attackRange) add({ kind: 'attack', targetId: e.id })
  }
  for (const k of kegs) {
    if (dist(hero, k) <= hero.attackRange) add({ kind: 'attack', x: k.x, y: k.y })
  }

  for (const [name, def] of Object.entries(SKILL_DEFS)) {
    if (def.hero !== hero.id) continue
    if (def.unlockable && !hero.unlockedSkills.includes(name)) continue
    if ((hero.cooldowns[name] || 0) > 0 || hero.mana < def.mana) continue

    if (def.kind === 'self') {
      add({ kind: 'skill', name })
    } else if (def.kind === 'ally') {
      for (const a of livingHeroes) {
        if (dist(hero, a) <= def.range && a.hp < a.maxHp) add({ kind: 'skill', name, targetId: a.id })
      }
    } else if (def.kind === 'enemy') {
      for (const e of livingEnemies) {
        if (dist(hero, e) <= def.range) add({ kind: 'skill', name, targetId: e.id })
      }
      if (name === 'arcane_bolt' || name === 'piercing_arrow') {
        for (const pr of prisms) {
          if (dist(hero, pr) <= def.range) {
            const tr = tracePrismDeflection(state, hero, pr)
            if (tr && (tr.enemiesHit.length > 0 || tr.kegsHit.length > 0)) add({ kind: 'skill', name, x: pr.x, y: pr.y })
          }
        }
      }
      if (name === 'shield_bash' || name === 'arcane_bolt' || name === 'piercing_arrow') {
        for (const k of kegs) {
          if (dist(hero, k) <= def.range) add({ kind: 'skill', name, x: k.x, y: k.y })
        }
      }
    } else if (def.kind === 'pos_or_enemy') {
      for (const e of livingEnemies) {
        if (dist(hero, e) <= def.range) add({ kind: 'skill', name, x: e.x, y: e.y })
      }
      for (const k of kegs) {
        if (dist(hero, k) <= def.range) add({ kind: 'skill', name, x: k.x, y: k.y })
      }
      // Also test elemental cluster centers in range (e.g. oil slicks for alchemist_fire/solar_flare)
      for (const cl of findElementalClusters(state)) {
        if (cl.enemiesInside.length && dist(hero, cl.center) <= def.range) {
          add({ kind: 'skill', name, x: cl.center.x, y: cl.center.y })
        }
      }
    } else if (name === 'smoke_bomb') {
      for (const a of livingHeroes) {
        if (dist(hero, a) <= def.range) add({ kind: 'skill', name, x: a.x, y: a.y })
      }
    } else if (name === 'blink_step') {
      const threat = livingEnemies[0]
      const away = threat ? stepAwayFromTile(state, hero, threat.x, threat.y) : null
      if (away) add({ kind: 'skill', name, x: away.x, y: away.y })
    }
  }

  // Tactical movement candidates: step toward nearest enemy, away from telegraph, or onto a shift opportunity pushFrom tile
  const nearest = [...livingEnemies].sort((a, b) => dist(hero, a) - dist(hero, b))[0]
  if (nearest) {
    const toward = stepTowardTile(state, hero, nearest.x, nearest.y, true)
    if (toward) add({ kind: 'move', x: toward.x, y: toward.y })
    const away = stepAwayFromTile(state, hero, nearest.x, nearest.y)
    if (away) add({ kind: 'move', x: away.x, y: away.y })
  }
  for (const opp of findTelegraphShiftOpportunities(state, heroId).slice(0, 2)) {
    if (dist(hero, opp.pushFrom) <= hero.moveRange && isPassable(state, opp.pushFrom.x, opp.pushFrom.y, hero.id)) {
      add({ kind: 'move', x: opp.pushFrom.x, y: opp.pushFrom.y })
    }
  }

  add({ kind: 'open_chest' })
  add({ kind: 'use_shrine' })
  add({ kind: 'guard' })
  return out
}

/**
 * Compute deterministic tactical search preview for the active hero (used both by the Board
 * Simulated Best-Chain Ghost Preview overlay and by live-coding missed-combo telemetry!).
 */
export function computeTacticalPreview(state, heroId = null) {
  const targetId = heroId && HERO_IDS.includes(heroId) ? heroId : HERO_IDS.includes(state.activeActorId) ? state.activeActorId : null
  const clusters = findElementalClusters(state)
  const shiftOps = findTelegraphShiftOpportunities(state, targetId)
  const kegPreviews = state.tiles
    .filter((t) => t.kind === 'keg')
    .map((t) => computeKegPreview(state, t.x, t.y))
    .filter(Boolean)
  const activeHero = targetId ? state.heroes.find((h) => h.id === targetId && h.alive) : state.heroes.find((h) => h.alive)
  const prismPreviews = state.tiles
    .filter((t) => t.kind === 'prism')
    .map((t) => (activeHero ? tracePrismDeflection(state, activeHero, t) : null))
    .filter(Boolean)
  const activeSetups = (state.partySetups || []).filter((s) => !s.consumedBy && state.turn - s.turn <= 1)

  if (!targetId || state.status !== 'playing') {
    return {
      heroId: targetId,
      bestAction: null,
      bestPreview: null,
      bestScore: 0,
      hasComboOpportunity: false,
      clusters: clusters.filter((c) => c.enemiesInside.length > 0 || c.enemiesOnePushAway.length > 0),
      shiftOpportunities: shiftOps.slice(0, 3),
      kegPreviews,
      prismPreviews,
      partySetups: activeSetups,
    }
  }

  const candidates = enumerateHeroCandidateActions(state, targetId)
  let bestAction = null
  let bestPreview = null
  let bestScore = -Infinity
  let hasComboOpportunity = false

  for (const act of candidates) {
    const p = previewHeroAction(state, targetId, act)
    if (!p.legal) continue
    if (
      p.reactionsTriggered.length > 0 ||
      p.kegsDetonated > 0 ||
      p.prismDeflections > 0 ||
      p.coordinatedFinishers > 0 ||
      p.friendlyFireHits > 0 ||
      p.hazardsHit.includes('lava') ||
      p.hazardsHit.includes('acid')
    ) {
      hasComboOpportunity = true
    }
    const score =
      p.totalDamage * 1.4 +
      p.kills * 45 +
      p.healingDone * 1.15 +
      p.shieldGained * 0.45 +
      p.reactionsTriggered.length * 32 +
      p.kegsDetonated * 26 +
      p.prismDeflections * 22 +
      p.coordinatedFinishers * 36 +
      p.friendlyFireHits * 42 +
      p.telegraphsCancelled * 24 +
      p.telegraphsShifted * 16 +
      p.hazardsHit.length * 18 -
      p.selfDangerAfter * 1.35 -
      p.allyDangerDelta * 0.9
    if (score > bestScore) {
      bestScore = score
      bestAction = act
      bestPreview = p
    }
  }

  return {
    heroId: targetId,
    bestAction,
    bestPreview,
    bestScore: Number.isFinite(bestScore) ? Math.round(bestScore) : 0,
    hasComboOpportunity,
    clusters: clusters.filter((c) => c.enemiesInside.length > 0 || c.enemiesOnePushAway.length > 0),
    shiftOpportunities: shiftOps.slice(0, 3),
    kegPreviews,
    prismPreviews,
    partySetups: activeSetups,
  }
}
