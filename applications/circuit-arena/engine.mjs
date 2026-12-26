// Exact Real-Time Tactical Arena Physics & Combat Engine for Circuit Arena.
// 960x600 continuous arena, 20 ticks/sec (50ms/tick), deterministic seeded PRNG,
// 3v3 specialized mech squads, 4 programmatic mech modules (Cloak, Plasma Mine,
// Auto-Turret, Phase Reflector), 5 dynamic arena presets + generative custom arenas,
// paired Portal Teleporters, Energy Conduits (chain lightning), Sweeping Plasma Beams,
// Shrinking Overtime Storm, live bot micro-barks, kill heatmap, and detailed telemetry.

export const ARENA_W = 960
export const ARENA_H = 600
export const TICK_HZ = 20
export const DT = 1 / TICK_HZ
export const MAX_TICKS = 1000 // 50 seconds max per round
export const SCORE_GOAL = 100
export const KILL_POINTS = 25

export const ROLES = {
  vanguard: {
    role: 'vanguard',
    label: 'Vanguard',
    kit: 'Tank/Brawler: 140 HP, 25% armor, Scatter Cannon (3x11 dmg, 235u), Shield Wall (65% dmg reduction, 100t cd).',
    maxHp: 140,
    speed: 122,
    radius: 18,
    armor: 0.25,
    range: 235,
    fireCd: 14,
    abilityCd: 100,
    secondaryCd: 0,
    weapon: 'scatter',
    damage: 11,
    pellets: 3,
    spread: 0.14,
    projSpeed: 540,
    knockback: 22,
  },
  striker: {
    role: 'striker',
    label: 'Striker',
    kit: 'Flanker/Assassin: 85 HP, high speed, Plasma Rifle (15 dmg, 325u), Blink Dash (165u teleport, 55t cd).',
    maxHp: 85,
    speed: 182,
    radius: 14,
    armor: 0.0,
    range: 325,
    fireCd: 7,
    abilityCd: 55,
    secondaryCd: 0,
    weapon: 'plasma',
    damage: 15,
    pellets: 1,
    spread: 0.025,
    projSpeed: 690,
    knockback: 8,
  },
  tactician: {
    role: 'tactician',
    label: 'Tactician',
    kit: 'Support/Controller: 95 HP, Rail Beam (24 dmg, 440u), Repair Pulse (+28 HP, 270u, 70t cd), EMP Snare (14 dmg + slow, 320u, 95t cd).',
    maxHp: 95,
    speed: 138,
    radius: 15,
    armor: 0.08,
    range: 440,
    fireCd: 16,
    abilityCd: 70,
    secondaryCd: 95,
    weapon: 'rail',
    damage: 24,
    pellets: 1,
    spread: 0.008,
    projSpeed: 980,
    knockback: 18,
  },
}

export const MODULES = {
  cloak: {
    id: 'cloak',
    name: 'Phase Cloak',
    short: 'Cloak',
    icon: '👻',
    cd: 145,
    duration: 50, // 2.5s
    helper: 'ctx.cloak()',
    summary: '2.5s stealth invisibility + 60% Ambush Crit on first shot.',
  },
  mine: {
    id: 'mine',
    name: 'Plasma Mine',
    short: 'Mine',
    icon: '💣',
    cd: 125,
    duration: 360, // 18s
    helper: 'ctx.dropMine(x, y)',
    summary: 'Proximity trap that blasts (26 dmg) & snares enemies in 80u.',
  },
  turret: {
    id: 'turret',
    name: 'Auto-Turret',
    short: 'Turret',
    icon: '🔫',
    cd: 195,
    duration: 160, // 8s
    helper: 'ctx.deployTurret()',
    summary: 'Deploys an 8s stationary mini auto-turret (55 HP, 265u range).',
  },
  reflect: {
    id: 'reflect',
    name: 'Phase Reflector',
    short: 'Reflect',
    icon: '🪞',
    cd: 130,
    duration: 30, // 1.5s
    helper: 'ctx.reflect()',
    summary: '1.5s energy mirror bouncing incoming projectiles back at 1.2× dmg.',
  },
}

export const MODULE_IDS = Object.keys(MODULES)

export const DEFAULT_LOADOUTS = {
  'blue-vanguard': 'reflect',
  'blue-striker': 'cloak',
  'blue-tactician': 'turret',
  'red-vanguard': 'reflect',
  'red-striker': 'cloak',
  'red-tactician': 'mine',
}

export const TIERS = [
  {
    tier: 1,
    name: 'Recruit Drones',
    subtitle: 'Direct-advance combat routines with basic target acquisition.',
    color: '#fb7185',
  },
  {
    tier: 2,
    name: 'Phalanx Wall',
    subtitle: 'Coordinated Vanguard shield wall backed by pocket Tactician repairs.',
    color: '#f97316',
  },
  {
    tier: 3,
    name: 'Flank Syndicate',
    subtitle: 'Cloak + Blink Striker raids overcharge pads and hunts your backline.',
    color: '#f43f5e',
  },
  {
    tier: 4,
    name: 'Relay Rushers',
    subtitle: 'Aggressive center beacon lockdown with Reflect, Mines, and focus fire.',
    color: '#ec4899',
  },
  {
    tier: 5,
    name: 'Adaptive Apex',
    subtitle: 'Full Tinker-guided tactical routines that counter-evolve every round.',
    color: '#e11d48',
  },
]

// ---------------------------------------------------------------------------
// 5 Distinct Dynamic Arena Layouts + Custom Arena Validation
// ---------------------------------------------------------------------------

export const ARENAS = [
  {
    id: 'classic-colosseum',
    name: 'Classic Colosseum',
    theme: 'cyber',
    description: 'Balanced 6-pillar arena with flank warp portals, twin Energy Conduits, and a cycling central sweep beam.',
    beacon: { x: 480, y: 300, radius: 58 },
    pillars: [
      { id: 'pillar-nw', x: 265, y: 175, radius: 26, hp: 160 },
      { id: 'pillar-sw', x: 265, y: 425, radius: 26, hp: 160 },
      { id: 'pillar-cw', x: 365, y: 300, radius: 26, hp: 160 },
      { id: 'pillar-ce', x: 595, y: 300, radius: 26, hp: 160 },
      { id: 'pillar-ne', x: 695, y: 175, radius: 26, hp: 160 },
      { id: 'pillar-se', x: 695, y: 425, radius: 26, hp: 160 },
    ],
    pads: [
      { id: 'pad-north', label: 'North Overcharge', x: 480, y: 95, radius: 44 },
      { id: 'pad-south', label: 'South Overcharge', x: 480, y: 505, radius: 44 },
    ],
    portalPairs: [
      { id: 'alpha', label: 'Alpha Warp', color: '#a855f7', ax: 240, ay: 92, bx: 720, by: 508 },
    ],
    conduits: [
      { id: 'conduit-n', x: 480, y: 192 },
      { id: 'conduit-s', x: 480, y: 408 },
    ],
    beams: [
      { id: 'beam-center', pivotX: 480, pivotY: 22, length: 556, startAngle: Math.PI / 2 - 0.55, angularSpeed: 0.42, cycleTicks: 240, activeTicks: 90 },
    ],
    stormStartTick: 660,
  },
  {
    id: 'warp-nexus',
    name: 'Warp Nexus',
    theme: 'void',
    description: 'Cross-map twin Portal Teleporter network built for lightning flanks, cloak ambushes, and rapid rotations.',
    beacon: { x: 480, y: 300, radius: 58 },
    pillars: [
      { id: 'pillar-nw', x: 345, y: 185, radius: 25, hp: 155 },
      { id: 'pillar-sw', x: 345, y: 415, radius: 25, hp: 155 },
      { id: 'pillar-ne', x: 615, y: 185, radius: 25, hp: 155 },
      { id: 'pillar-se', x: 615, y: 415, radius: 25, hp: 155 },
    ],
    pads: [
      { id: 'pad-north', label: 'North Overcharge', x: 480, y: 90, radius: 44 },
      { id: 'pad-south', label: 'South Overcharge', x: 480, y: 510, radius: 44 },
    ],
    portalPairs: [
      { id: 'alpha', label: 'Void Link A', color: '#a855f7', ax: 225, ay: 110, bx: 735, by: 490 },
      { id: 'beta', label: 'Void Link B', color: '#06b6d4', ax: 225, ay: 490, bx: 735, by: 110 },
    ],
    conduits: [
      { id: 'conduit-w', x: 350, y: 300 },
      { id: 'conduit-e', x: 610, y: 300 },
    ],
    beams: [],
    stormStartTick: 620,
  },
  {
    id: 'laser-crucible',
    name: 'Laser Crucible',
    theme: 'crimson',
    description: 'Dual sweeping crimson plasma beams carve across the killbox—time your dashes and bunker cover or burn.',
    beacon: { x: 480, y: 300, radius: 56 },
    pillars: [
      { id: 'pillar-nw', x: 280, y: 205, radius: 28, hp: 185 },
      { id: 'pillar-sw', x: 280, y: 395, radius: 28, hp: 185 },
      { id: 'pillar-ne', x: 680, y: 205, radius: 28, hp: 185 },
      { id: 'pillar-se', x: 680, y: 395, radius: 28, hp: 185 },
    ],
    pads: [
      { id: 'pad-north', label: 'North Overcharge', x: 480, y: 100, radius: 42 },
      { id: 'pad-south', label: 'South Overcharge', x: 480, y: 500, radius: 42 },
    ],
    portalPairs: [
      { id: 'escape', label: 'Crucible Escape', color: '#f59e0b', ax: 310, ay: 92, bx: 650, by: 508 },
    ],
    conduits: [
      { id: 'conduit-w', x: 385, y: 300 },
      { id: 'conduit-e', x: 575, y: 300 },
    ],
    beams: [
      { id: 'beam-north', pivotX: 480, pivotY: 22, length: 560, startAngle: Math.PI / 2 - 0.65, angularSpeed: 0.52, cycleTicks: 200, activeTicks: 92 },
      { id: 'beam-south', pivotX: 480, pivotY: 578, length: 560, startAngle: -Math.PI / 2 + 0.65, angularSpeed: -0.52, cycleTicks: 200, activeTicks: 92 },
    ],
    stormStartTick: 600,
  },
  {
    id: 'volt-foundry',
    name: 'Volt Foundry',
    theme: 'volt',
    description: 'Four high-voltage Energy Conduits surround the central Relay—detonate them to unleash devastating chain-lightning combos.',
    beacon: { x: 480, y: 300, radius: 58 },
    pillars: [
      { id: 'pillar-nw', x: 245, y: 165, radius: 25, hp: 155 },
      { id: 'pillar-sw', x: 245, y: 435, radius: 25, hp: 155 },
      { id: 'pillar-ne', x: 715, y: 165, radius: 25, hp: 155 },
      { id: 'pillar-se', x: 715, y: 435, radius: 25, hp: 155 },
      { id: 'pillar-c', x: 480, y: 190, radius: 22, hp: 140 },
    ],
    pads: [
      { id: 'pad-north', label: 'North Overcharge', x: 480, y: 88, radius: 42 },
      { id: 'pad-south', label: 'South Overcharge', x: 480, y: 512, radius: 42 },
    ],
    portalPairs: [
      { id: 'volt-warp', label: 'Arc Relay', color: '#38bdf8', ax: 240, ay: 300, bx: 720, by: 300 },
    ],
    conduits: [
      { id: 'conduit-nw', x: 375, y: 215 },
      { id: 'conduit-sw', x: 375, y: 385 },
      { id: 'conduit-ne', x: 585, y: 215 },
      { id: 'conduit-se', x: 585, y: 385 },
    ],
    beams: [
      { id: 'beam-sweep', pivotX: 480, pivotY: 578, length: 540, startAngle: -Math.PI / 2 - 0.5, angularSpeed: 0.38, cycleTicks: 260, activeTicks: 85 },
    ],
    stormStartTick: 650,
  },
  {
    id: 'sniper-citadel',
    name: 'Sniper Citadel',
    theme: 'solar',
    description: 'Central fortified island encircled by long rail sightlines, breaching warp portals, and an early Overtime Storm.',
    beacon: { x: 480, y: 300, radius: 60 },
    pillars: [
      { id: 'pillar-inw', x: 392, y: 225, radius: 24, hp: 170 },
      { id: 'pillar-isw', x: 392, y: 375, radius: 24, hp: 170 },
      { id: 'pillar-ine', x: 568, y: 225, radius: 24, hp: 170 },
      { id: 'pillar-ise', x: 568, y: 375, radius: 24, hp: 170 },
      { id: 'pillar-ow', x: 235, y: 300, radius: 28, hp: 180 },
      { id: 'pillar-oe', x: 725, y: 300, radius: 28, hp: 180 },
    ],
    pads: [
      { id: 'pad-north', label: 'North Overcharge', x: 480, y: 88, radius: 44 },
      { id: 'pad-south', label: 'South Overcharge', x: 480, y: 512, radius: 44 },
    ],
    portalPairs: [
      { id: 'breach-n', label: 'North Breach', color: '#f59e0b', ax: 235, ay: 110, bx: 480, by: 200 },
      { id: 'breach-s', label: 'South Breach', color: '#ec4899', ax: 725, ay: 490, bx: 480, by: 400 },
    ],
    conduits: [
      { id: 'conduit-w', x: 320, y: 120 },
      { id: 'conduit-e', x: 640, y: 480 },
    ],
    beams: [
      { id: 'beam-citadel', pivotX: 480, pivotY: 22, length: 556, startAngle: Math.PI / 2 - 0.7, angularSpeed: 0.45, cycleTicks: 220, activeTicks: 88 },
    ],
    stormStartTick: 500,
  },
]

export function getArenaPreset(id) {
  return ARENAS.find((a) => a.id === id) || ARENAS[0]
}

export function listArenaPresets() {
  return ARENAS.map((a) => ({
    id: a.id,
    name: a.name,
    theme: a.theme,
    description: a.description,
    pillars: a.pillars.length,
    portals: a.portalPairs.length,
    conduits: a.conduits.length,
    beams: a.beams.length,
    stormStartTick: a.stormStartTick,
  }))
}

const VALID_THEMES = new Set(['cyber', 'crimson', 'volt', 'void', 'solar'])
const PORTAL_COLORS = ['#a855f7', '#06b6d4', '#f59e0b', '#ec4899']

/**
 * Exact validator & normalizer for generative ArenaSpec layouts produced by mind/arena_forge.nl.
 * Returns { ok, problems, layout }.
 */
export function validateArenaSpec(spec) {
  const problems = []
  if (!spec || typeof spec !== 'object') {
    return { ok: false, problems: ['ArenaSpec must be a JSON object.'], layout: null }
  }
  const name = String(spec.name || '').trim().slice(0, 42)
  if (name.length < 3) problems.push('Arena name must be at least 3 characters.')

  const theme = VALID_THEMES.has(spec.theme) ? spec.theme : 'cyber'
  const description = String(spec.description || 'Custom forged tactical colosseum.').trim().slice(0, 140)

  // Beacon
  const bx = Number(spec.beacon?.x)
  const by = Number(spec.beacon?.y)
  const br = Number(spec.beacon?.radius ?? 58)
  if (!Number.isFinite(bx) || !Number.isFinite(by)) {
    problems.push('beacon.x and beacon.y must be finite numbers.')
  } else if (bx < 280 || bx > 680 || by < 140 || by > 460) {
    problems.push(`beacon (${bx}, ${by}) must stay inside central region x:[280..680], y:[140..460].`)
  }
  const beacon = {
    x: clamp(Number.isFinite(bx) ? bx : 480, 280, 680),
    y: clamp(Number.isFinite(by) ? by : 300, 140, 460),
    radius: clamp(Number.isFinite(br) ? br : 58, 46, 68),
  }

  // Pillars
  if (!Array.isArray(spec.pillars) || spec.pillars.length < 2 || spec.pillars.length > 10) {
    problems.push('pillars must be an array with 2 to 10 cover pillars.')
  }
  const pillars = []
  for (let i = 0; i < (Array.isArray(spec.pillars) ? Math.min(10, spec.pillars.length) : 0); i++) {
    const p = spec.pillars[i]
    const x = Number(p?.x)
    const y = Number(p?.y)
    const radius = clamp(Number(p?.radius ?? 25) || 25, 18, 34)
    const hp = clamp(Number(p?.hp ?? 160) || 160, 100, 240)
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      problems.push(`pillar[${i}] has non-finite coordinates.`)
      continue
    }
    if (x < 185 || x > 775 || y < 60 || y > 540) {
      problems.push(`pillar[${i}] at (${Math.round(x)}, ${Math.round(y)}) is outside safe play area x:[185..775], y:[60..540] (keep spawns clear).`)
      continue
    }
    if (Math.hypot(x - beacon.x, y - beacon.y) < beacon.radius + radius + 14) {
      problems.push(`pillar[${i}] overlaps the Relay Beacon. Keep pillars outside beacon radius + 14u.`)
      continue
    }
    const overlapsOther = pillars.some((o) => Math.hypot(o.x - x, o.y - y) < o.radius + radius + 24)
    if (overlapsOther) {
      problems.push(`pillar[${i}] overlaps another pillar; separate pillars by at least 24u.`)
      continue
    }
    pillars.push({ id: `pillar-${i + 1}`, x: Math.round(x), y: Math.round(y), radius: Math.round(radius), hp: Math.round(hp) })
  }

  // Pads
  if (!Array.isArray(spec.pads) || spec.pads.length < 1 || spec.pads.length > 3) {
    problems.push('pads must contain 1 to 3 Overcharge pads.')
  }
  const pads = []
  for (let i = 0; i < (Array.isArray(spec.pads) ? Math.min(3, spec.pads.length) : 0); i++) {
    const p = spec.pads[i]
    const x = Number(p?.x)
    const y = Number(p?.y)
    const radius = clamp(Number(p?.radius ?? 42) || 42, 34, 50)
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 200 || x > 760 || y < 55 || y > 545) {
      problems.push(`pad[${i}] must have finite coordinates inside x:[200..760], y:[55..545].`)
      continue
    }
    pads.push({
      id: `pad-${i + 1}`,
      label: String(p?.label || `Overcharge ${i + 1}`).slice(0, 28),
      x: Math.round(x),
      y: Math.round(y),
      radius: Math.round(radius),
    })
  }

  // Portal Pairs
  const portalPairs = []
  if (spec.portalPairs !== undefined) {
    if (!Array.isArray(spec.portalPairs) || spec.portalPairs.length > 3) {
      problems.push('portalPairs must be an array of 0 to 3 pairs.')
    } else {
      for (let i = 0; i < spec.portalPairs.length; i++) {
        const pp = spec.portalPairs[i]
        const ax = Number(pp?.ax)
        const ay = Number(pp?.ay)
        const bx2 = Number(pp?.bx)
        const by2 = Number(pp?.by)
        if (![ax, ay, bx2, by2].every(Number.isFinite)) {
          problems.push(`portalPairs[${i}] requires finite ax, ay, bx, by coordinates.`)
          continue
        }
        if (ax < 175 || ax > 785 || bx2 < 175 || bx2 > 785 || ay < 58 || ay > 542 || by2 < 58 || by2 > 542) {
          problems.push(`portalPairs[${i}] coordinates must stay in x:[175..785], y:[58..542].`)
          continue
        }
        if (Math.hypot(bx2 - ax, by2 - ay) < 150) {
          problems.push(`portalPairs[${i}] entry and exit must be at least 150u apart.`)
          continue
        }
        portalPairs.push({
          id: `portal-${i + 1}`,
          label: String(pp?.label || `Warp ${i + 1}`).slice(0, 22),
          color: PORTAL_COLORS[i % PORTAL_COLORS.length],
          ax: Math.round(ax),
          ay: Math.round(ay),
          bx: Math.round(bx2),
          by: Math.round(by2),
        })
      }
    }
  }

  // Conduits
  const conduits = []
  if (spec.conduits !== undefined) {
    if (!Array.isArray(spec.conduits) || spec.conduits.length > 4) {
      problems.push('conduits must be an array of 0 to 4 Energy Conduits.')
    } else {
      for (let i = 0; i < spec.conduits.length; i++) {
        const c = spec.conduits[i]
        const x = Number(c?.x)
        const y = Number(c?.y)
        if (!Number.isFinite(x) || !Number.isFinite(y) || x < 190 || x > 770 || y < 65 || y > 535) {
          problems.push(`conduits[${i}] must stay in x:[190..770], y:[65..535].`)
          continue
        }
        conduits.push({ id: `conduit-${i + 1}`, x: Math.round(x), y: Math.round(y) })
      }
    }
  }

  // Sweeping Plasma Beams
  const beams = []
  if (spec.beams !== undefined) {
    if (!Array.isArray(spec.beams) || spec.beams.length > 3) {
      problems.push('beams must be an array of 0 to 3 sweeping plasma beams.')
    } else {
      for (let i = 0; i < spec.beams.length; i++) {
        const b = spec.beams[i]
        const pivotX = Number(b?.pivotX)
        const pivotY = Number(b?.pivotY)
        const length = clamp(Number(b?.length ?? 520) || 520, 220, 760)
        const startAngle = Number.isFinite(Number(b?.startAngle)) ? Number(b.startAngle) : Math.PI / 2 - 0.5
        const angularSpeed = clamp(Number.isFinite(Number(b?.angularSpeed)) ? Number(b.angularSpeed) : 0.42, -1.1, 1.1)
        const cycleTicks = clamp(Math.round(Number(b?.cycleTicks ?? 220) || 220), 140, 360)
        const activeTicks = clamp(Math.round(Number(b?.activeTicks ?? 85) || 85), 45, Math.floor(cycleTicks * 0.6))
        if (!Number.isFinite(pivotX) || !Number.isFinite(pivotY) || pivotX < 18 || pivotX > ARENA_W - 18 || pivotY < 18 || pivotY > ARENA_H - 18) {
          problems.push(`beams[${i}] pivot (${pivotX}, ${pivotY}) must stay inside arena walls.`)
          continue
        }
        beams.push({
          id: `beam-${i + 1}`,
          pivotX: Math.round(pivotX),
          pivotY: Math.round(pivotY),
          length: Math.round(length),
          startAngle,
          angularSpeed: Math.abs(angularSpeed) < 0.12 ? 0.35 : angularSpeed,
          cycleTicks,
          activeTicks,
        })
      }
    }
  }

  const stormStartTick = clamp(Math.round(Number(spec.stormStartTick ?? 640) || 640), 340, 860)

  const ok = problems.length === 0
  const layout = ok
    ? {
        id: `custom-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'arena'}-${Date.now().toString(36).slice(-4)}`,
        name,
        theme,
        description,
        custom: true,
        beacon,
        pillars,
        pads,
        portalPairs,
        conduits,
        beams,
        stormStartTick,
      }
    : null
  return { ok, problems, layout }
}

export function getTierInfo(tier) {
  const idx = Math.max(1, Math.min(TIERS.length, Number(tier) || 1)) - 1
  return TIERS[idx]
}

export function mulberry32(seed) {
  let a = (seed >>> 0) || 1
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v
}

export function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

/** Exact segment-to-circle intersection test. */
export function segmentIntersectsCircle(ax, ay, bx, by, cx, cy, r) {
  const dx = bx - ax
  const dy = by - ay
  const lenSq = dx * dx + dy * dy
  if (lenSq < 1e-6) return Math.hypot(cx - ax, cy - ay) <= r
  const t = clamp(((cx - ax) * dx + (cy - ay) * dy) / lenSq, 0, 1)
  const px = ax + t * dx
  const py = ay + t * dy
  const ex = cx - px
  const ey = cy - py
  return ex * ex + ey * ey <= r * r
}

/** Exact analytical ray-pillar / ray-arena-wall intersection query. */
export function raycastArena(x1, y1, x2, y2, pillars, { margin = 6 } = {}) {
  const r1 = (v) => Math.round(v * 10) / 10
  const dx = x2 - x1
  const dy = y2 - y1
  const totalDist = Math.hypot(dx, dy)
  if (totalDist < 1e-6) {
    return { clear: true, hitKind: 'none', hitId: null, hitX: r1(x1), hitY: r1(y1), dist: 0 }
  }

  let bestT = Infinity
  let hitKind = 'none'
  let hitId = null

  // 1. Arena wall intersections (box [margin, ARENA_W - margin] x [margin, ARENA_H - margin])
  const minX = margin
  const maxX = ARENA_W - margin
  const minY = margin
  const maxY = ARENA_H - margin
  const checkWall = (t, id) => {
    if (t >= 0 && t <= 1 && t < bestT) {
      const hx = x1 + dx * t
      const hy = y1 + dy * t
      if (hx >= minX - 0.5 && hx <= maxX + 0.5 && hy >= minY - 0.5 && hy <= maxY + 0.5) {
        bestT = t
        hitKind = 'wall'
        hitId = id
      }
    }
  }
  if (x1 < minX || x1 > maxX || y1 < minY || y1 > maxY) {
    bestT = 0
    hitKind = 'wall'
    hitId = 'wall-oob'
  } else {
    if (dx < -1e-9) checkWall((minX - x1) / dx, 'wall-west')
    if (dx > 1e-9) checkWall((maxX - x1) / dx, 'wall-east')
    if (dy < -1e-9) checkWall((minY - y1) / dy, 'wall-north')
    if (dy > 1e-9) checkWall((maxY - y1) / dy, 'wall-south')
  }

  // 2. Exact analytical ray-circle intersections against intact pillars
  const a = dx * dx + dy * dy
  for (const p of pillars || []) {
    if (!p.intact) continue
    const rad = Math.max(4, p.radius - 1)
    const fx = x1 - p.x
    const fy = y1 - p.y
    const b = 2 * (fx * dx + fy * dy)
    const c = fx * fx + fy * fy - rad * rad
    const disc = b * b - 4 * a * c
    if (disc < 0) continue
    const sqrtD = Math.sqrt(disc)
    const t1 = (-b - sqrtD) / (2 * a)
    const t2 = (-b + sqrtD) / (2 * a)
    let tHit = null
    if (t1 >= 0 && t1 <= 1) tHit = t1
    else if (t1 < 0 && t2 >= 0) tHit = 0
    if (tHit !== null && tHit < bestT) {
      bestT = tHit
      hitKind = 'pillar'
      hitId = p.id
    }
  }

  if (hitKind !== 'none' && bestT <= 1) {
    return {
      clear: false,
      hitKind,
      hitId,
      hitX: r1(x1 + dx * bestT),
      hitY: r1(y1 + dy * bestT),
      dist: r1(totalDist * bestT),
    }
  }
  return {
    clear: true,
    hitKind: 'none',
    hitId: null,
    hitX: r1(x2),
    hitY: r1(y2),
    dist: r1(totalDist),
  }
}

/** Exact quadratic ballistic lead-target intercept solver. */
export function solveBallisticIntercept(shooter, target, projSpeed, pillars) {
  if (!shooter || !target) return null
  const r1 = (v) => Math.round(v * 10) / 10
  const s = Math.max(120, Number(projSpeed) || ROLES[shooter.role]?.projSpeed || 640)
  const rx = target.x - shooter.x
  const ry = target.y - shooter.y
  const vx = Number(target.vx) || 0
  const vy = Number(target.vy) || 0

  const a = vx * vx + vy * vy - s * s
  const b = 2 * (rx * vx + ry * vy)
  const c = rx * rx + ry * ry

  let t = 0
  if (c > 1e-6) {
    if (Math.abs(a) < 1e-6) {
      t = b < -1e-6 ? -c / b : Math.sqrt(c) / s
    } else {
      const disc = b * b - 4 * a * c
      if (disc >= 0) {
        const sqrtD = Math.sqrt(disc)
        const t1 = (-b - sqrtD) / (2 * a)
        const t2 = (-b + sqrtD) / (2 * a)
        if (t1 > 0 && t2 > 0) t = Math.min(t1, t2)
        else if (t1 > 0) t = t1
        else if (t2 > 0) t = t2
        else t = Math.sqrt(c) / s
      } else {
        t = Math.sqrt(c) / s
      }
    }
  }
  t = clamp(t, 0, 2.5)
  const px = clamp(target.x + vx * t, 18, ARENA_W - 18)
  const py = clamp(target.y + vy * t, 18, ARENA_H - 18)
  const ray = raycastArena(shooter.x, shooter.y, px, py, pillars)
  return {
    targetId: target.id,
    x: r1(px),
    y: r1(py),
    interceptTicks: r1(t * TICK_HZ),
    clearShot: ray.clear,
    dist: r1(Math.hypot(px - shooter.x, py - shooter.y)),
  }
}

/** Project active hostile projectiles forward along velocity vectors to flag imminent hits & perpendicular dodge vectors. */
export function analyzeIncomingThreats(bot, projectiles, pillars, { maxEtaTicks = 30, dangerPad = 26 } = {}) {
  const r1 = (v) => Math.round(v * 10) / 10
  const r3 = (v) => Math.round(v * 1000) / 1000
  const botRadius = Number(bot.radius) || ROLES[bot.role]?.radius || 16
  const maxMiss = botRadius + dangerPad
  const threats = []

  for (const p of projectiles || []) {
    if (p.team === bot.team) continue
    const pvx = Number(p.vx) || 0
    const pvy = Number(p.vy) || 0
    const speedSq = pvx * pvx + pvy * pvy
    if (speedSq < 1) continue

    const rx = bot.x - p.x
    const ry = bot.y - p.y
    const t = (rx * pvx + ry * pvy) / speedSq
    const etaTicks = t * TICK_HZ
    if (t <= 0 || etaTicks > maxEtaTicks) continue

    const cx = p.x + pvx * t
    const cy = p.y + pvy * t
    const ex = bot.x - cx
    const ey = bot.y - cy
    const missDist = Math.hypot(ex, ey)
    if (missDist > maxMiss) continue

    // Ignore projectiles that will smash into an intact pillar before reaching us
    const ray = raycastArena(p.x, p.y, cx, cy, pillars)
    if (!ray.clear && ray.hitKind === 'pillar') continue

    const speed = Math.sqrt(speedSq)
    const ux = pvx / speed
    const uy = pvy / speed
    // Two perpendicular unit directions to projectile velocity
    const p1x = -uy
    const p1y = ux
    const p2x = uy
    const p2y = -ux

    let dx
    let dy
    if (missDist > 1.5) {
      const dot1 = ex * p1x + ey * p1y
      dx = dot1 >= 0 ? p1x : p2x
      dy = dot1 >= 0 ? p1y : p2y
    } else {
      // Head-on shot: dodge toward whichever perpendicular direction has more open clearance
      const clear1 = raycastArena(bot.x, bot.y, bot.x + p1x * 95, bot.y + p1y * 95, pillars).dist
      const clear2 = raycastArena(bot.x, bot.y, bot.x + p2x * 95, bot.y + p2y * 95, pillars).dist
      dx = clear1 >= clear2 ? p1x : p2x
      dy = clear1 >= clear2 ? p1y : p2y
    }

    threats.push({
      id: p.id,
      kind: p.kind,
      damage: p.damage,
      x: r1(p.x),
      y: r1(p.y),
      etaTicks: r1(etaTicks),
      missDist: r1(missDist),
      dodgeVec: { dx: r3(dx), dy: r3(dy) },
    })
  }

  threats.sort((a, b) => a.etaTicks - b.etaTicks)
  return threats
}

/** True when no intact pillar blocks line-of-sight between a and b. */
export function hasLineOfSight(a, b, pillars) {
  for (const p of pillars) {
    if (!p.intact) continue
    if (segmentIntersectsCircle(a.x, a.y, b.x, b.y, p.x, p.y, Math.max(4, p.radius - 2))) {
      return false
    }
  }
  return true
}

/** Compute an ideal shadow-polygon cover spot behind the best intact pillar occluding threat. */
export function computeCoverSpot(bot, threat, pillars) {
  const r1 = (v) => Math.round(v * 10) / 10
  const botRadius = Number(bot.radius) || ROLES[bot.role]?.radius || 16
  const intact = (pillars || []).filter((p) => p.intact)
  if (!intact.length) {
    const ang = Math.atan2(bot.y - threat.y, bot.x - threat.x)
    const x = clamp(bot.x + Math.cos(ang) * 140, 36, ARENA_W - 36)
    const y = clamp(bot.y + Math.sin(ang) * 140, 36, ARENA_H - 36)
    return { x: r1(x), y: r1(y), pillarId: null, dist: r1(Math.hypot(x - bot.x, y - bot.y)), occluded: false }
  }
  let best = null
  let bestScore = Infinity
  for (const p of intact) {
    const ang = Math.atan2(p.y - threat.y, p.x - threat.x)
    const offset = p.radius + botRadius + 14
    const cx = clamp(p.x + Math.cos(ang) * offset, 36, ARENA_W - 36)
    const cy = clamp(p.y + Math.sin(ang) * offset, 36, ARENA_H - 36)
    const occluded = !hasLineOfSight(threat, { x: cx, y: cy }, [p])
    const dBot = Math.hypot(cx - bot.x, cy - bot.y)
    const dThreat = Math.hypot(cx - threat.x, cy - threat.y)
    const score = dBot - Math.min(180, dThreat) * 0.25 + (occluded ? 0 : 250)
    if (score < bestScore) {
      bestScore = score
      best = { x: r1(cx), y: r1(cy), pillarId: p.id, dist: r1(dBot), occluded }
    }
  }
  return best
}

/** Compute an ideal cover coordinate behind the best intact pillar away from threat. */
export function computeCoverPoint(bot, threat, pillars) {
  const spot = computeCoverSpot(bot, threat, pillars)
  return { x: spot.x, y: spot.y }
}

/**
 * Analytically solve 1-bounce mirror-image ricochet angles off outer arena energy barriers
 * and intact crystal pillars for Rail/Plasma bank-shots (+25% bonus damage).
 */
export function solveBankShot(shooter, target, pillars, { margin = 6, maxRange = null } = {}) {
  if (!shooter || !target) return null
  const r1 = (v) => Math.round(v * 10) / 10
  const baseRange = Number(shooter.range) || ROLES[shooter.role]?.range || 325
  const rangeLimit = maxRange ?? baseRange + 270
  const weapon = ROLES[shooter.role]?.weapon || 'plasma'
  const supported = weapon === 'rail' || weapon === 'plasma'
  const directBlocked = !hasLineOfSight(shooter, target, pillars || [])

  const candidates = []
  const evalCandidate = (bx, by, nx, ny, surfaceKind, surfaceId) => {
    if (!Number.isFinite(bx) || !Number.isFinite(by)) return
    if (bx < margin - 1 || bx > ARENA_W - margin + 1 || by < margin - 1 || by > ARENA_H - margin + 1) return
    const leg1 = Math.hypot(bx - shooter.x, by - shooter.y)
    const leg2 = Math.hypot(target.x - bx, target.y - by)
    if (leg1 < 18 || leg2 < 18) return
    const totalDist = leg1 + leg2
    if (totalDist > rangeLimit) return

    // Nudge 2.5u outward along surface normal so raycasts clear the reflecting boundary itself
    const ox = clamp(bx + nx * 2.5, margin + 1, ARENA_W - margin - 1)
    const oy = clamp(by + ny * 2.5, margin + 1, ARENA_H - margin - 1)
    const r1Hit = raycastArena(shooter.x, shooter.y, ox, oy, pillars, { margin })
    if (!r1Hit.clear) return
    const r2Hit = raycastArena(ox, oy, target.x, target.y, pillars, { margin })
    if (!r2Hit.clear) return

    // Aim point strictly along the exact incident ray inside arena bounds so fireAtPoint has 0 clamp drift
    const ux = (bx - shooter.x) / leg1
    const uy = (by - shooter.y) / leg1
    const aimDist = Math.max(14, Math.min(leg1 - 3, baseRange - 8))
    const aimX = shooter.x + ux * aimDist
    const aimY = shooter.y + uy * aimDist

    candidates.push({
      targetId: target.id,
      aimX: r1(aimX),
      aimY: r1(aimY),
      bounceX: r1(bx),
      bounceY: r1(by),
      surfaceKind,
      surfaceId,
      totalDist: r1(totalDist),
      leg1Dist: r1(leg1),
      leg2Dist: r1(leg2),
      directBlocked,
      supported,
      bonusMultiplier: 1.25,
    })
  }

  // 1. Exact mirror-image reflections off the 4 outer arena energy barriers
  const walls = [
    { id: 'wall-north', axis: 'y', pos: margin, nx: 0, ny: 1 },
    { id: 'wall-south', axis: 'y', pos: ARENA_H - margin, nx: 0, ny: -1 },
    { id: 'wall-west', axis: 'x', pos: margin, nx: 1, ny: 0 },
    { id: 'wall-east', axis: 'x', pos: ARENA_W - margin, nx: -1, ny: 0 },
  ]
  for (const w of walls) {
    if (w.axis === 'y') {
      const my = 2 * w.pos - target.y
      const denom = my - shooter.y
      if (Math.abs(denom) < 1e-4) continue
      const t = (w.pos - shooter.y) / denom
      if (t <= 0.02 || t >= 0.98) continue
      const bx = shooter.x + (target.x - shooter.x) * t
      if (bx < margin + 10 || bx > ARENA_W - margin - 10) continue
      evalCandidate(bx, w.pos, w.nx, w.ny, 'wall', w.id)
    } else {
      const mx = 2 * w.pos - target.x
      const denom = mx - shooter.x
      if (Math.abs(denom) < 1e-4) continue
      const t = (w.pos - shooter.x) / denom
      if (t <= 0.02 || t >= 0.98) continue
      const by = shooter.y + (target.y - shooter.y) * t
      if (by < margin + 10 || by > ARENA_H - margin - 10) continue
      evalCandidate(w.pos, by, w.nx, w.ny, 'wall', w.id)
    }
  }

  // 2. Specular convex-circle reflections off intact crystal pillars
  for (const p of pillars || []) {
    if (!p.intact) continue
    const R = p.radius
    const evalTheta = (theta) => {
      const nx = Math.cos(theta)
      const ny = Math.sin(theta)
      const px = p.x + R * nx
      const py = p.y + R * ny
      const dsx = shooter.x - px
      const dsy = shooter.y - py
      const dtx = target.x - px
      const dty = target.y - py
      const ls = Math.hypot(dsx, dsy)
      const lt = Math.hypot(dtx, dty)
      if (ls < 8 || lt < 8) return null
      const usx = dsx / ls
      const usy = dsy / ls
      const utx = dtx / lt
      const uty = dty / lt
      const dotS = nx * usx + ny * usy
      const dotT = nx * utx + ny * uty
      const f = (nx * usy - ny * usx) + (nx * uty - ny * utx)
      return { px, py, nx, ny, dotS, dotT, f }
    }

    const steps = 24
    const stepAng = (Math.PI * 2) / steps
    let prev = evalTheta(0)
    for (let i = 1; i <= steps; i++) {
      const th1 = i * stepAng
      const cur = evalTheta(th1)
      if (prev && cur && prev.dotS > 0.01 && prev.dotT > 0.01 && cur.dotS > 0.01 && cur.dotT > 0.01) {
        if ((prev.f <= 0 && cur.f >= 0) || (prev.f >= 0 && cur.f <= 0)) {
          let lo = (i - 1) * stepAng
          let hi = th1
          let flo = prev.f
          for (let it = 0; it < 16; it++) {
            const mid = (lo + hi) * 0.5
            const m = evalTheta(mid)
            if (!m) break
            if ((flo <= 0 && m.f <= 0) || (flo >= 0 && m.f >= 0)) {
              lo = mid
              flo = m.f
            } else {
              hi = mid
            }
          }
          const sol = evalTheta((lo + hi) * 0.5)
          if (sol && sol.dotS > 0.08 && sol.dotT > 0.08 && Math.abs(sol.f) < 0.05) {
            evalCandidate(sol.px, sol.py, sol.nx, sol.ny, 'pillar', p.id)
          }
        }
      }
      prev = cur
    }
  }

  if (!candidates.length) return null
  candidates.sort((a, b) => a.totalDist - b.totalDist)
  return candidates[0]
}

/**
 * Compute live angular separation between self & allied sightlines on a target.
 * >75° angular separation with clear flanking sightlines activates Crossfire Break (+20% dmg + pierces Vanguard shields).
 */
export function computeCrossfire(bot, target, allies, pillars) {
  if (!bot || !target) return null
  const r1 = (v) => Math.round(v * 10) / 10
  const sx = bot.x - target.x
  const sy = bot.y - target.y
  const sLen = Math.hypot(sx, sy)
  if (sLen < 1e-4) {
    return {
      targetId: target.id,
      angleDeg: 0,
      active: false,
      allyId: null,
      flankPoint: { x: r1(bot.x), y: r1(bot.y) },
      bonusMultiplier: 1.0,
    }
  }
  const sux = sx / sLen
  const suy = sy / sLen
  const selfLOS = hasLineOfSight(bot, target, pillars || [])

  let bestEngaged = null
  let bestAny = null
  for (const ally of allies || []) {
    if (!ally.alive || ally.id === bot.id) continue
    const ax = ally.x - target.x
    const ay = ally.y - target.y
    const aLen = Math.hypot(ax, ay)
    if (aLen < 1e-4) continue
    const dot = clamp((sux * ax + suy * ay) / aLen, -1, 1)
    const angleDeg = (Math.acos(dot) * 180) / Math.PI
    const allyRange = Number(ally.range) || ROLES[ally.role]?.range || 300
    const allyLOS = hasLineOfSight(ally, target, pillars || [])
    const engaged = aLen <= allyRange + 95 && allyLOS
    if (!bestAny || angleDeg > bestAny.angleDeg) {
      bestAny = { ally, angleDeg, engaged }
    }
    if (engaged && (!bestEngaged || angleDeg > bestEngaged.angleDeg)) {
      bestEngaged = { ally, angleDeg, engaged }
    }
  }

  const chosen = bestEngaged || bestAny
  const angleDeg = chosen ? chosen.angleDeg : 0
  const active = Boolean(bestEngaged && bestEngaged.angleDeg > 75 && selfLOS)

  // Compute optimal ±95° flanking coordinate relative to primary ally to open a crossfire pinch
  const orbitR = clamp((Number(bot.range) || ROLES[bot.role]?.range || 280) * 0.72, 130, 230)
  const refAng = chosen
    ? Math.atan2(chosen.ally.y - target.y, chosen.ally.x - target.x)
    : Math.atan2(bot.y - target.y, bot.x - target.x)
  const opt1 = {
    x: clamp(target.x + Math.cos(refAng + 1.66) * orbitR, 44, ARENA_W - 44),
    y: clamp(target.y + Math.sin(refAng + 1.66) * orbitR, 44, ARENA_H - 44),
  }
  const opt2 = {
    x: clamp(target.x + Math.cos(refAng - 1.66) * orbitR, 44, ARENA_W - 44),
    y: clamp(target.y + Math.sin(refAng - 1.66) * orbitR, 44, ARENA_H - 44),
  }
  const los1 = hasLineOfSight(opt1, target, pillars || []) ? 0 : 120
  const los2 = hasLineOfSight(opt2, target, pillars || []) ? 0 : 120
  const score1 = Math.hypot(opt1.x - bot.x, opt1.y - bot.y) + los1
  const score2 = Math.hypot(opt2.x - bot.x, opt2.y - bot.y) + los2
  const flank = score1 <= score2 ? opt1 : opt2

  return {
    targetId: target.id,
    angleDeg: r1(angleDeg),
    active,
    allyId: chosen ? chosen.ally.id : null,
    flankPoint: { x: r1(flank.x), y: r1(flank.y) },
    bonusMultiplier: active ? 1.2 : 1.0,
  }
}

/** Deterministic shared squad target-locking across all living teammates. */
export function computeSquadFocusTarget(teamBots, enemies, beacon, pillars, signals) {
  const livingEnemies = (enemies || []).filter((e) => e.alive !== false)
  if (!livingEnemies.length) return null
  const squad = (teamBots || []).filter((b) => b.alive !== false)
  const r1 = (v) => Math.round(v * 10) / 10

  let best = null
  let bestScore = -Infinity

  for (const e of livingEnemies) {
    let alliesInRange = 0
    const sightAngles = []
    for (const m of squad) {
      const d = Math.hypot(m.x - e.x, m.y - e.y)
      const range = Number(m.range) || ROLES[m.role]?.range || 300
      const los = hasLineOfSight(m, e, pillars || [])
      if (d <= range + 65 && los) alliesInRange++
      if (d <= range + 95 && los) sightAngles.push(Math.atan2(m.y - e.y, m.x - e.x))
    }
    let maxAngleDeg = 0
    for (let i = 0; i < sightAngles.length; i++) {
      for (let j = i + 1; j < sightAngles.length; j++) {
        let diff = Math.abs(sightAngles[i] - sightAngles[j])
        if (diff > Math.PI) diff = Math.PI * 2 - diff
        const deg = (diff * 180) / Math.PI
        if (deg > maxAngleDeg) maxAngleDeg = deg
      }
    }
    const crossfireActive = maxAngleDeg > 75
    const hpRatio = e.hpRatio ?? (e.hp / Math.max(1, e.maxHp || 100))
    const nearBeacon = beacon && Math.hypot(e.x - beacon.x, e.y - beacon.y) <= (beacon.radius || 58) + 60
    const pinged = (signals || []).some(
      (s) => (s.tag === 'focus' || s.tag === 'emp_target' || s.tag === 'flank' || s.tag === 'cloak_dive') && Math.hypot(s.x - e.x, s.y - e.y) < 135,
    )

    let score = (1 - hpRatio) * 58 + alliesInRange * 13
    if (e.hp <= 38) score += 28
    if (crossfireActive) score += 24
    if (nearBeacon) score += 18
    if (e.role === 'tactician') score += 12
    if (pinged) score += 16

    const reason = crossfireActive
      ? `Crossfire pinch (${Math.round(maxAngleDeg)}°)`
      : e.hp <= 38
        ? 'Execute low HP'
        : nearBeacon
          ? 'Contesting Relay Beacon'
          : pinged
            ? 'Squad ping lock'
            : e.role === 'tactician'
              ? 'Priority Tactician focus'
              : 'Squad convergence'

    if (score > bestScore || (score === bestScore && best && e.id < best.targetId)) {
      bestScore = score
      best = {
        targetId: e.id,
        name: e.name,
        role: e.role,
        x: r1(e.x),
        y: r1(e.y),
        hp: r1(e.hp),
        hpRatio: Math.round(hpRatio * 1000) / 1000,
        crossfireDeg: r1(maxAngleDeg),
        crossfireActive,
        alliesInRange,
        reason,
      }
    }
  }
  return best
}

/** Build a live Opponent-Behavior Classifier summary for a bot. */
export function getBehaviorPattern(bot) {
  const b = bot.behavior || {
    samples: 0,
    emaRange: (ROLES[bot.role]?.range || 280) * 0.85,
    emaAggr: 0.5,
    emaStrafe: 0,
    beaconNearTicks: 0,
  }
  const aggressiveness = Math.round(clamp(b.emaAggr, 0, 1) * 100) / 100
  const avgRange = Math.round(b.emaRange)
  const strafeBias = Math.round(clamp(b.emaStrafe, -1, 1) * 100) / 100
  const usesLeadShots = (bot.stats?.leadShots || 0) > 0
  const prefersBeacon = b.samples >= 6 ? b.beaconNearTicks / b.samples >= 0.25 : false
  const elapsed10s = Math.max(0.5, (bot.stats?.aliveTicks || b.samples || 1) / 200)
  const moduleCadence = Math.round(((bot.stats?.moduleUses || 0) / elapsed10s) * 100) / 100

  let archetype = 'balanced'
  if (avgRange >= 295 && aggressiveness < 0.6) archetype = 'sniper'
  else if (prefersBeacon && avgRange < 275) archetype = 'anchor'
  else if (aggressiveness >= 0.62 && avgRange < 245) archetype = 'rusher'
  else if (Math.abs(strafeBias) >= 0.2 || (bot.stats?.portalWarps || 0) > 0 || (bot.stats?.cloakCrits || 0) > 0) archetype = 'flanker'
  else if (avgRange < 250) archetype = 'brawler'

  return {
    botId: bot.id,
    name: bot.name,
    role: bot.role,
    aggressiveness,
    avgRange,
    strafeBias,
    usesLeadShots,
    prefersBeacon,
    moduleCadence,
    archetype,
    samples: b.samples,
  }
}

// ---------------------------------------------------------------------------
// Contextual Bot Voice Callouts (Micro-Barks)
// ---------------------------------------------------------------------------

const BARKS = {
  kill: {
    vanguard: ['Target flattened!', 'Stand down!', 'Frontline cleared!'],
    striker: ['Too slow.', 'Ghost strike confirmed.', 'Deleted from the flank!'],
    tactician: ['Calculated elimination.', 'Sightline secured.', 'Precision takedown.'],
  },
  double_kill: {
    vanguard: ['UNSTOPPABLE! Double down!', 'Who wants next?!'],
    striker: ['Double wipe! Catch me if you can!', 'Two down in seconds!'],
    tactician: ['Multi-kill vector resolved!', 'Optimal double sweep!'],
  },
  reflect: {
    vanguard: ['Return to sender!', 'Right back at you!', 'Phase mirror online!'],
    striker: ['Nice shot—catch!', 'Bounced it!'],
    tactician: ['Trajectory inverted!', 'Reflected!'],
  },
  cloak_crit: {
    vanguard: ['Surprise!', 'Ambush breach!'],
    striker: ['From the shadows!', 'Ambush CRIT!', 'Never saw me coming.'],
    tactician: ['Stealth rail strike!', 'Cloak ambush!'],
  },
  mine_hit: {
    vanguard: ['Watch your step!', 'Mine sprung!'],
    striker: ['Boom—trapped!', 'Gotcha!'],
    tactician: ['Perimeter mine triggered!', 'Snared on schedule!'],
  },
  conduit: {
    vanguard: ['High voltage!', 'Lightning breach!'],
    striker: ['Shock therapy!', 'Arc chain!'],
    tactician: ['Conduit overloaded!', 'Chain-lightning cascade!'],
  },
  turret: {
    vanguard: ['Sentry locked!', 'Turret up!'],
    striker: ['Deploying backup!', 'Auto-gun hot!'],
    tactician: ['Auto-turret online.', 'Establishing crossfire!'],
  },
  warp: {
    vanguard: ['Breaching via warp!', 'Portal flank!'],
    striker: ['Behind you!', 'Warp jump!'],
    tactician: ['Spatial reposition!', 'Portal transit!'],
  },
  bank_shot: {
    vanguard: ['Banked it!', 'Geometry check!'],
    striker: ['Trick shot!', 'Around the cover!'],
    tactician: ['Bank shot confirmed!', 'Optical ricochet +25%!'],
  },
  crossfire: {
    vanguard: ['Pinch break!', 'Shield shattered!'],
    striker: ['Crossfire locked!', 'Nowhere to block!'],
    tactician: ['Flank vector +20%!', 'Crossfire break!'],
  },
}

function emitBark(state, bot, category, style = 'normal') {
  if (!bot || !bot.alive) return
  if (state.tick - bot.lastBarkTick < 52 && category !== 'double_kill' && category !== 'kill') return
  const pool = BARKS[category]?.[bot.role] || BARKS[category]?.striker
  if (!pool || !pool.length) return
  const text = pool[Math.floor(state.rng() * pool.length)]
  bot.lastBarkTick = state.tick
  pushFx(state, 'bark', {
    botId: bot.id,
    name: bot.name,
    team: bot.team,
    x: bot.x,
    y: bot.y,
    text,
    style,
  })
}

function recordHeat(state, x, y, weight, team, kind) {
  state.heatmap.push({
    x: Math.round(x),
    y: Math.round(y),
    weight,
    team: team || 'neutral',
    kind,
  })
  if (state.heatmap.length > 260) {
    state.heatmap.splice(0, state.heatmap.length - 260)
  }
}

function makeBot({ id, name, team, role, x, y, slot, module = null }) {
  const spec = ROLES[role]
  const mod = module && MODULES[module] ? MODULES[module] : null
  const kit = mod ? `${spec.kit} Equipped Module: ${mod.name} (${mod.helper} — ${mod.summary})` : spec.kit
  return {
    id,
    name,
    team,
    role,
    slot,
    module: mod ? mod.id : null,
    kit,
    x,
    y,
    vx: 0,
    vy: 0,
    angle: team === 'blue' ? 0 : Math.PI,
    hp: spec.maxHp,
    maxHp: spec.maxHp,
    radius: spec.radius,
    speed: spec.speed,
    armor: spec.armor,
    range: spec.range,
    alive: true,
    fireCd: 0,
    abilityCd: 0,
    secondaryCd: 0,
    moduleCd: 0,
    portalCd: 0,
    shielded: 0,
    empSlowed: 0,
    overcharged: 0,
    cloaked: 0,
    reflecting: 0,
    blinkFlash: 0,
    lastBarkTick: -100,
    lastKillTick: -200,
    strafeSign: slot % 2 === 0 ? 1 : -1,
    action: null,
    intentText: 'Initializing...',
    targetId: null,
    memory: {},
    geomTelemetry: null,
    behavior: {
      samples: 0,
      emaRange: spec.range * 0.85,
      emaAggr: role === 'tactician' ? 0.38 : role === 'striker' ? 0.62 : 0.54,
      emaStrafe: 0,
      beaconNearTicks: 0,
    },
    pendingDecide: null,
    lastDecide: null,
    stats: {
      damageDealt: 0,
      damageTaken: 0,
      shotsFired: 0,
      shotsHit: 0,
      leadShots: 0,
      bankShotHits: 0,
      crossfireHits: 0,
      dodgesTriggered: 0,
      healingDone: 0,
      empLanded: 0,
      shieldAbsorbed: 0,
      moduleUses: 0,
      shotsReflected: 0,
      mineHits: 0,
      turretDamage: 0,
      cloakCrits: 0,
      portalWarps: 0,
      conduitBursts: 0,
      coverTicks: 0,
      beaconTicks: 0,
      overchargeTicks: 0,
      kills: 0,
      deaths: 0,
      aliveTicks: 0,
      decideCalls: 0,
      errors: [],
    },
  }
}

export function createInitialPillars(arenaLayout = ARENAS[0]) {
  return (arenaLayout.pillars || ARENAS[0].pillars).map((p) => ({
    id: p.id,
    x: p.x,
    y: p.y,
    radius: p.radius,
    hp: p.hp,
    maxHp: p.hp,
    intact: true,
  }))
}

export function createInitialPads(arenaLayout = ARENAS[0]) {
  return (arenaLayout.pads || ARENAS[0].pads).map((p) => ({
    id: p.id,
    label: p.label,
    x: p.x,
    y: p.y,
    radius: p.radius,
    owner: null,
    pulse: 0,
  }))
}

export function createInitialPortals(arenaLayout = ARENAS[0]) {
  const out = []
  for (const pair of arenaLayout.portalPairs || []) {
    out.push({
      id: `${pair.id}-a`,
      pairId: pair.id,
      linkedId: `${pair.id}-b`,
      label: pair.label,
      color: pair.color || '#a855f7',
      x: pair.ax,
      y: pair.ay,
      targetX: pair.bx,
      targetY: pair.by,
      radius: 25,
    })
    out.push({
      id: `${pair.id}-b`,
      pairId: pair.id,
      linkedId: `${pair.id}-a`,
      label: pair.label,
      color: pair.color || '#a855f7',
      x: pair.bx,
      y: pair.by,
      targetX: pair.ax,
      targetY: pair.ay,
      radius: 25,
    })
  }
  return out
}

export function createInitialConduits(arenaLayout = ARENAS[0]) {
  return (arenaLayout.conduits || []).map((c) => ({
    id: c.id,
    x: c.x,
    y: c.y,
    radius: 17,
    hp: 42,
    maxHp: 42,
    ready: true,
    cooldown: 0,
  }))
}

export function createInitialBeams(arenaLayout = ARENAS[0]) {
  return (arenaLayout.beams || []).map((b) => ({
    id: b.id,
    pivotX: b.pivotX,
    pivotY: b.pivotY,
    length: b.length,
    startAngle: b.startAngle,
    angle: b.startAngle,
    angularSpeed: b.angularSpeed,
    cycleTicks: b.cycleTicks,
    activeTicks: b.activeTicks,
    warningTicks: 32,
    damage: 6,
    active: false,
    warning: false,
    x1: b.pivotX,
    y1: b.pivotY,
    x2: b.pivotX + Math.cos(b.startAngle) * b.length,
    y2: b.pivotY + Math.sin(b.startAngle) * b.length,
  }))
}

export function createMatchState({
  round = 1,
  tier = 1,
  seed = 1337,
  mode = 'player',
  arena = 'classic-colosseum',
  loadouts = DEFAULT_LOADOUTS,
  blueStrategyNotes = [],
} = {}) {
  const tierInfo = getTierInfo(tier)
  const arenaLayout = typeof arena === 'string' ? getArenaPreset(arena) : arena?.pillars ? arena : getArenaPreset('classic-colosseum')
  const rng = mulberry32(seed + round * 9973 + tier * 313)
  const modOf = (id) => {
    const m = loadouts && id in loadouts ? loadouts[id] : DEFAULT_LOADOUTS[id]
    return m && MODULES[m] ? m : null
  }
  const bots = [
    makeBot({ id: 'blue-vanguard', name: 'Aegis', team: 'blue', role: 'vanguard', x: 125, y: 300, slot: 0, module: modOf('blue-vanguard') }),
    makeBot({ id: 'blue-striker', name: 'Viper', team: 'blue', role: 'striker', x: 115, y: 165, slot: 1, module: modOf('blue-striker') }),
    makeBot({ id: 'blue-tactician', name: 'Oracle', team: 'blue', role: 'tactician', x: 115, y: 435, slot: 2, module: modOf('blue-tactician') }),
    makeBot({ id: 'red-vanguard', name: 'Bastion', team: 'red', role: 'vanguard', x: 835, y: 300, slot: 3, module: modOf('red-vanguard') }),
    makeBot({ id: 'red-striker', name: 'Specter', team: 'red', role: 'striker', x: 845, y: 435, slot: 4, module: modOf('red-striker') }),
    makeBot({ id: 'red-tactician', name: 'Cipher', team: 'red', role: 'tactician', x: 845, y: 165, slot: 5, module: modOf('red-tactician') }),
  ]

  const beaconSpec = arenaLayout.beacon || { x: 480, y: 300, radius: 58 }

  return {
    round,
    tier: tierInfo.tier,
    tierName: tierInfo.name,
    tierSubtitle: tierInfo.subtitle,
    arenaId: arenaLayout.id,
    arenaName: arenaLayout.name,
    arenaTheme: arenaLayout.theme || 'cyber',
    arenaDescription: arenaLayout.description || '',
    arenaCustom: Boolean(arenaLayout.custom),
    mode,
    seed,
    rng,
    tick: 0,
    maxTicks: MAX_TICKS,
    phase: 'running',
    winner: null,
    endReason: '',
    score: { blue: 0, red: 0, goal: SCORE_GOAL },
    bots,
    pillars: createInitialPillars(arenaLayout),
    pads: createInitialPads(arenaLayout),
    portals: createInitialPortals(arenaLayout),
    conduits: createInitialConduits(arenaLayout),
    beams: createInitialBeams(arenaLayout),
    mines: [],
    turrets: [],
    storm: {
      startTick: arenaLayout.stormStartTick ?? 640,
      active: false,
      radius: 600,
      minRadius: 95,
    },
    beacon: { x: beaconSpec.x, y: beaconSpec.y, radius: beaconSpec.radius, control: 0, owner: null, contested: false },
    projectiles: [],
    nextProjId: 1,
    nextEntityId: 1,
    signals: [],
    activeCrossfires: [],
    heatmap: [],
    killTimeline: [],
    highlights: [],
    blueStrategyNotes: [...blueStrategyNotes],
    fxLog: [],
    fxSeq: 0,
    eventsThisTick: [],
  }
}

export function pushFx(state, kind, payload = {}) {
  const entry = { ...payload, seq: ++state.fxSeq, tick: state.tick, kind }
  state.fxLog.push(entry)
  if (state.fxLog.length > 320) state.fxLog.splice(0, state.fxLog.length - 320)
  return entry
}

/** Whether observer can detect target (cloaked enemies beyond 115u proximity sensor are hidden). */
export function isVisibleTo(observer, target) {
  if (!target.alive) return false
  if (observer.team === target.team || observer.id === target.id) return true
  if (target.cloaked > 0 && dist(observer, target) > 115) return false
  return true
}

/** Build a clean JSON observation for a single bot's QuickJS execution. */
export function buildObservation(state, bot) {
  const snapBot = (b) => ({
    id: b.id,
    name: b.name,
    team: b.team,
    role: b.role,
    x: Math.round(b.x * 10) / 10,
    y: Math.round(b.y * 10) / 10,
    vx: Math.round(b.vx * 10) / 10,
    vy: Math.round(b.vy * 10) / 10,
    hp: Math.round(b.hp * 10) / 10,
    maxHp: b.maxHp,
    hpRatio: Math.round((b.hp / b.maxHp) * 1000) / 1000,
    alive: b.alive,
    radius: b.radius,
    range: b.range,
    speed: b.speed,
    projSpeed: ROLES[b.role].projSpeed,
    fireCd: b.fireCd,
    abilityCd: b.abilityCd,
    secondaryCd: b.secondaryCd,
    module: b.module,
    moduleCd: b.moduleCd,
    shielded: b.shielded,
    empSlowed: b.empSlowed,
    overcharged: b.overcharged,
    cloaked: b.cloaked,
    reflecting: b.reflecting,
    portalCd: b.portalCd,
    hasLOS: b.id === bot.id ? true : hasLineOfSight(bot, b, state.pillars),
    dist: b.id === bot.id ? 0 : Math.round(dist(bot, b) * 10) / 10,
  })

  return {
    now: state.tick * 50,
    arena: { width: ARENA_W, height: ARENA_H, id: state.arenaId, name: state.arenaName },
    tick: state.tick,
    maxTicks: state.maxTicks,
    round: state.round,
    score: {
      blue: Math.round(state.score.blue * 10) / 10,
      red: Math.round(state.score.red * 10) / 10,
      goal: state.score.goal,
    },
    self: snapBot(bot),
    allies: state.bots.filter((b) => b.alive && b.team === bot.team && b.id !== bot.id).map(snapBot),
    enemies: state.bots.filter((b) => b.alive && b.team !== bot.team && isVisibleTo(bot, b)).map(snapBot),
    pillars: state.pillars.map((p) => ({
      id: p.id,
      x: p.x,
      y: p.y,
      radius: p.radius,
      hp: Math.round(p.hp),
      maxHp: p.maxHp,
      intact: p.intact,
    })),
    pads: state.pads.map((p) => ({
      id: p.id,
      label: p.label,
      x: p.x,
      y: p.y,
      radius: p.radius,
      owner: p.owner,
    })),
    beacon: {
      x: state.beacon.x,
      y: state.beacon.y,
      radius: state.beacon.radius,
      control: Math.round(state.beacon.control),
      owner: state.beacon.owner,
      contested: state.beacon.contested,
    },
    portals: state.portals.map((p) => ({
      id: p.id,
      pairId: p.pairId,
      label: p.label,
      x: p.x,
      y: p.y,
      targetX: p.targetX,
      targetY: p.targetY,
      radius: p.radius,
    })),
    conduits: state.conduits.map((c) => ({
      id: c.id,
      x: c.x,
      y: c.y,
      radius: c.radius,
      hp: Math.round(c.hp),
      maxHp: c.maxHp,
      ready: c.ready,
      cooldown: c.cooldown,
      hasLOS: hasLineOfSight(bot, c, state.pillars),
      dist: Math.round(dist(bot, c) * 10) / 10,
    })),
    mines: state.mines.map((m) => ({
      id: m.id,
      ownerId: m.ownerId,
      team: m.team,
      x: Math.round(m.x),
      y: Math.round(m.y),
      radius: m.triggerRadius,
      armed: m.armTicks <= 0,
      ttl: m.ttl,
    })),
    turrets: state.turrets.map((t) => ({
      id: t.id,
      ownerId: t.ownerId,
      team: t.team,
      x: Math.round(t.x),
      y: Math.round(t.y),
      hp: Math.round(t.hp),
      maxHp: t.maxHp,
      range: t.range,
      ttl: t.ttl,
    })),
    hazards: {
      beams: state.beams.map((bm) => ({
        id: bm.id,
        x1: Math.round(bm.x1),
        y1: Math.round(bm.y1),
        x2: Math.round(bm.x2),
        y2: Math.round(bm.y2),
        active: bm.active,
        warning: bm.warning,
        damage: bm.damage,
      })),
      stormActive: state.storm.active,
      stormRadius: Math.round(state.storm.radius),
      stormCenter: { x: state.beacon.x, y: state.beacon.y },
    },
    projectiles: state.projectiles.slice(0, 28).map((pr) => ({
      id: pr.id,
      team: pr.team,
      x: Math.round(pr.x),
      y: Math.round(pr.y),
      vx: Math.round(pr.vx),
      vy: Math.round(pr.vy),
      damage: pr.damage,
      kind: pr.kind,
      bouncesLeft: pr.bouncesLeft ?? 0,
      bankShot: Boolean(pr.bankShot),
    })),
    signals: state.signals.filter((s) => s.team === bot.team && state.tick - s.tick <= 60).slice(-8),
    intelPatterns: Object.fromEntries(
      state.bots
        .filter((b) => b.team !== bot.team)
        .map((b) => [b.id, getBehaviorPattern(b)]),
    ),
    state: structuredClone(bot.memory || {}),
  }
}

function moveBotToward(state, bot, tx, ty, speedScale = 1) {
  const dx = tx - bot.x
  const dy = ty - bot.y
  const d = Math.hypot(dx, dy)
  if (d < 4) {
    bot.vx = 0
    bot.vy = 0
    return
  }
  let effSpeed = bot.speed * speedScale
  if (bot.empSlowed > 0) effSpeed *= 0.55
  if (bot.overcharged > 0) effSpeed *= 1.12
  if (bot.cloaked > 0) effSpeed *= 1.15
  const step = Math.min(d, effSpeed * DT)
  const ux = dx / d
  const uy = dy / d
  bot.vx = (ux * step) / DT
  bot.vy = (uy * step) / DT
  bot.x += ux * step
  bot.y += uy * step
  bot.angle = Math.atan2(uy, ux)
  resolveBotCollisions(state, bot)
}

function resolveBotCollisions(state, bot) {
  const pad = bot.radius + 10
  bot.x = clamp(bot.x, pad, ARENA_W - pad)
  bot.y = clamp(bot.y, pad, ARENA_H - pad)

  for (const p of state.pillars) {
    if (!p.intact) continue
    const dx = bot.x - p.x
    const dy = bot.y - p.y
    const minDist = bot.radius + p.radius + 2
    const d = Math.hypot(dx, dy)
    if (d < minDist) {
      const ang = d > 1e-4 ? Math.atan2(dy, dx) : bot.team === 'blue' ? Math.PI : 0
      bot.x = p.x + Math.cos(ang) * minDist
      bot.y = p.y + Math.sin(ang) * minDist
    }
  }

  for (const other of state.bots) {
    if (!other.alive || other.id === bot.id) continue
    const dx = bot.x - other.x
    const dy = bot.y - other.y
    const minDist = bot.radius + other.radius + 3
    const d = Math.hypot(dx, dy)
    if (d < minDist) {
      const ang = d > 1e-4 ? Math.atan2(dy, dx) : bot.slot * 1.1
      const push = (minDist - d) * 0.5
      bot.x = clamp(bot.x + Math.cos(ang) * push, pad, ARENA_W - pad)
      bot.y = clamp(bot.y + Math.sin(ang) * push, pad, ARENA_H - pad)
    }
  }
}

function fireWeapon(state, bot, target, { precise = false } = {}) {
  const spec = ROLES[bot.role]
  const baseAngle = Math.atan2(target.y - bot.y, target.x - bot.x)
  bot.angle = baseAngle
  if (bot.fireCd > 0) return false

  let dmgMult = bot.overcharged > 0 ? 1.4 : 1.0
  let ambushCrit = false
  if (bot.cloaked > 0) {
    dmgMult *= 1.6
    ambushCrit = true
    bot.cloaked = 0
    bot.stats.cloakCrits++
    pushFx(state, 'ambush_crit', { botId: bot.id, team: bot.team, x: bot.x, y: bot.y })
    emitBark(state, bot, 'cloak_crit', 'crit')
  }

  const cdMult = bot.empSlowed > 0 ? 1.5 : 1.0
  bot.fireCd = Math.round(spec.fireCd * cdMult)

  const jitterScale = precise ? 0.04 : 0.45
  const pellets = spec.pellets
  const canRicochet = spec.weapon === 'rail' || spec.weapon === 'plasma'
  for (let i = 0; i < pellets; i++) {
    const fan = pellets === 1 ? 0 : (i - (pellets - 1) / 2) * spec.spread
    const jitter = (state.rng() - 0.5) * spec.spread * jitterScale
    const ang = baseAngle + fan + jitter
    const startX = bot.x + Math.cos(ang) * (bot.radius + 6)
    const startY = bot.y + Math.sin(ang) * (bot.radius + 6)
    state.projectiles.push({
      id: state.nextProjId++,
      ownerId: bot.id,
      team: bot.team,
      kind: spec.weapon,
      x: startX,
      y: startY,
      prevX: startX,
      prevY: startY,
      originX: startX,
      originY: startY,
      vx: Math.cos(ang) * spec.projSpeed,
      vy: Math.sin(ang) * spec.projSpeed,
      damage: Math.round(spec.damage * dmgMult * 10) / 10,
      knockback: spec.knockback,
      rangeLeft: spec.range + 55,
      ambushCrit,
      reflected: false,
      bouncesLeft: canRicochet ? 1 : 0,
      bounces: 0,
      bankShot: false,
      bounceX: null,
      bounceY: null,
      lastBounceId: null,
    })
    bot.stats.shotsFired++
  }

  pushFx(state, 'shot', {
    botId: bot.id,
    team: bot.team,
    weapon: spec.weapon,
    x: bot.x + Math.cos(baseAngle) * (bot.radius + 5),
    y: bot.y + Math.sin(baseAngle) * (bot.radius + 5),
    angle: baseAngle,
    overcharged: bot.overcharged > 0,
    ambushCrit,
  })
  return true
}

function applyBotDamage(state, target, rawDamage, attacker, kind, kbAngle = null, knockback = 0, { crit = false, bankShot = false, crossfireBreak = false } = {}) {
  if (!target.alive) return
  const spec = ROLES[target.role]
  let dmg = rawDamage * (1 - spec.armor)
  let piercedShield = false
  if (target.shielded > 0) {
    if (crossfireBreak) {
      // >75° Crossfire Break pierces Vanguard shields!
      piercedShield = true
    } else {
      const blocked = dmg * 0.65
      target.stats.shieldAbsorbed += blocked
      dmg -= blocked
      pushFx(state, 'shield_block', { botId: target.id, x: target.x, y: target.y, team: target.team })
    }
  }
  dmg = Math.max(1, Math.round(dmg * 10) / 10)
  target.hp = Math.max(0, target.hp - dmg)
  target.stats.damageTaken += dmg
  if (target.cloaked > 0 && dmg >= 8) {
    target.cloaked = 0 // Heavy hit disrupts cloak
  }
  if (attacker) {
    attacker.stats.damageDealt += dmg
    if (kind === 'turret') attacker.stats.turretDamage += dmg
  }

  if (kbAngle !== null && knockback > 0 && (target.shielded <= 0 || piercedShield)) {
    target.x += Math.cos(kbAngle) * knockback * 0.35
    target.y += Math.sin(kbAngle) * knockback * 0.35
    resolveBotCollisions(state, target)
  }

  if (state.tick % 2 === 0 || dmg >= 18) {
    recordHeat(state, target.x, target.y, dmg >= 20 ? 0.38 : 0.2, attacker?.team || target.team, 'hit')
  }

  pushFx(state, 'hit', {
    targetId: target.id,
    team: target.team,
    x: target.x,
    y: target.y,
    damage: Math.round(dmg),
    weapon: kind,
    crit,
    bankShot,
    crossfireBreak,
    piercedShield,
  })

  if (target.hp <= 0) {
    target.alive = false
    target.stats.deaths++
    const scoringTeam = attacker ? attacker.team : target.team === 'blue' ? 'red' : 'blue'
    if (attacker) {
      attacker.stats.kills++
    }
    state.score[scoringTeam] += KILL_POINTS
    recordHeat(state, target.x, target.y, 1.0, scoringTeam, 'kill')

    // Determine if this kill ends the round (triggers dramatic 0.35x slow-mo zoom!)
    const remainingVictims = state.bots.filter((b) => b.team === target.team && b.alive).length
    const finalKill = remainingVictims === 0 || state.score[scoringTeam] >= state.score.goal

    const line = `${attacker ? attacker.name : 'Arena Hazard'} eliminated ${target.name} (+${KILL_POINTS} VP)`
    state.killTimeline.push({
      tick: state.tick,
      killerId: attacker?.id ?? null,
      killerName: attacker?.name ?? 'Arena Hazard',
      victimId: target.id,
      victimName: target.name,
      team: scoringTeam,
      x: Math.round(target.x),
      y: Math.round(target.y),
      finalKill,
    })
    state.highlights.push(line)
    state.eventsThisTick.push({ kind: 'kill', detail: line, killer: attacker?.name, victim: target.name, team: scoringTeam, finalKill })
    pushFx(state, 'explosion', {
      x: target.x,
      y: target.y,
      team: target.team,
      botId: target.id,
      name: target.name,
      killerName: attacker?.name || 'Hazard',
      finalKill,
    })

    if (attacker && attacker.alive) {
      const isDouble = state.tick - attacker.lastKillTick <= 140
      attacker.lastKillTick = state.tick
      emitBark(state, attacker, isDouble ? 'double_kill' : 'kill', isDouble ? 'hype' : 'normal')
    }
  }
}

function detonateConduit(state, conduit, attacker, team) {
  conduit.ready = false
  conduit.hp = 0
  conduit.cooldown = 220 // 11 seconds recharge

  const radius = 168
  const enemies = state.bots
    .filter((b) => b.alive && (!team || b.team !== team) && dist(conduit, b) <= radius)
    .sort((a, b) => dist(conduit, a) - dist(conduit, b))
    .slice(0, 3)

  const targets = enemies.length
    ? enemies
    : state.bots
        .filter((b) => b.alive && dist(conduit, b) <= 135)
        .sort((a, b) => dist(conduit, a) - dist(conduit, b))
        .slice(0, 2)

  const points = [{ x: conduit.x, y: conduit.y }]
  for (const tgt of targets) {
    points.push({ x: tgt.x, y: tgt.y })
    tgt.empSlowed = Math.max(tgt.empSlowed, 28)
    applyBotDamage(state, tgt, 28, attacker, 'conduit')
  }

  if (attacker) {
    attacker.stats.conduitBursts++
    emitBark(state, attacker, 'conduit', 'hype')
  }
  recordHeat(state, conduit.x, conduit.y, 0.75, team || 'neutral', 'conduit')

  const line = `${attacker ? attacker.name : 'Crossfire'} overloaded an Energy Conduit — chain-lightning hit ${targets.length} mech${targets.length === 1 ? '' : 's'}!`
  state.highlights.push(line)
  state.eventsThisTick.push({ kind: 'conduit_burst', detail: line, team, hits: targets.length })
  pushFx(state, 'chain_lightning', {
    conduitId: conduit.id,
    team: team || 'blue',
    x: conduit.x,
    y: conduit.y,
    points,
    hits: targets.length,
  })
}

/** Execute one bot's active BotAction during a physics tick. */
function executeBotAction(state, bot) {
  const act = bot.action
  if (!act || typeof act !== 'object') {
    moveBotToward(state, bot, state.beacon.x, state.beacon.y, 0.5)
    bot.intentText = 'Holding formation'
    bot.targetId = null
    return
  }

  const findBot = (id) => state.bots.find((b) => b.id === id && b.alive)
  const findConduit = (id) => state.conduits.find((c) => c.id === id && c.ready)

  switch (act.kind) {
    case 'move': {
      const tx = clamp(Number(act.x) || state.beacon.x, 30, ARENA_W - 30)
      const ty = clamp(Number(act.y) || state.beacon.y, 30, ARENA_H - 30)
      bot.targetId = null
      bot.intentText = act.note || `Moving (${Math.round(tx)}, ${Math.round(ty)})`
      moveBotToward(state, bot, tx, ty, 1.0)
      return
    }

    case 'fire': {
      const conduitTarget = findConduit(act.targetId)
      if (conduitTarget) {
        bot.targetId = conduitTarget.id
        bot.intentText = act.note || 'Targeting Energy Conduit'
        const d = dist(bot, conduitTarget)
        const los = hasLineOfSight(bot, conduitTarget, state.pillars)
        if (d <= bot.range && los) {
          fireWeapon(state, bot, conduitTarget)
        } else {
          moveBotToward(state, bot, conduitTarget.x, conduitTarget.y, 0.95)
        }
        return
      }

      const target =
        findBot(act.targetId) ||
        state.bots
          .filter((b) => b.alive && b.team !== bot.team && isVisibleTo(bot, b))
          .sort((a, b) => dist(bot, a) - dist(bot, b))[0]
      if (!target) {
        moveBotToward(state, bot, state.beacon.x, state.beacon.y, 0.7)
        bot.intentText = 'Securing beacon'
        bot.targetId = null
        return
      }
      bot.targetId = target.id
      bot.intentText = act.note || `Engaging ${target.name}`
      const d = dist(bot, target)
      const los = hasLineOfSight(bot, target, state.pillars)
      if (d <= bot.range && los) {
        fireWeapon(state, bot, target)
        if (state.tick % 24 === 0) bot.strafeSign *= -1
        const ang = Math.atan2(target.y - bot.y, target.x - bot.x) + (Math.PI / 2) * bot.strafeSign
        const sx = bot.x + Math.cos(ang) * 48
        const sy = bot.y + Math.sin(ang) * 48
        moveBotToward(state, bot, sx, sy, 0.58)
        bot.angle = Math.atan2(target.y - bot.y, target.x - bot.x)
      } else if (!los) {
        const ang = Math.atan2(target.y - bot.y, target.x - bot.x) + (Math.PI / 3.2) * bot.strafeSign
        const sx = clamp(bot.x + Math.cos(ang) * 90, 36, ARENA_W - 36)
        const sy = clamp(bot.y + Math.sin(ang) * 90, 36, ARENA_H - 36)
        moveBotToward(state, bot, sx, sy, 0.95)
        if (d <= bot.range && bot.fireCd <= 0 && state.tick % 2 === 0) {
          fireWeapon(state, bot, target)
        }
      } else {
        moveBotToward(state, bot, target.x, target.y, 1.0)
      }
      return
    }

    case 'firePoint': {
      const tx = clamp(Number(act.x) || state.beacon.x, 4, ARENA_W - 4)
      const ty = clamp(Number(act.y) || state.beacon.y, 4, ARENA_H - 4)
      const pt = { x: tx, y: ty }
      bot.targetId = null
      bot.intentText = act.note || `Ballistic lead (${Math.round(tx)}, ${Math.round(ty)})`
      const d = dist(bot, pt)
      // Check clear LOS slightly short of target point so bank-shot aim points on walls/pillars fire cleanly
      const ux = d > 1e-4 ? (tx - bot.x) / d : 1
      const uy = d > 1e-4 ? (ty - bot.y) / d : 0
      const checkDist = Math.max(0, Math.min(d - 3, bot.range))
      const losPt = { x: bot.x + ux * checkDist, y: bot.y + uy * checkDist }
      const los = hasLineOfSight(bot, losPt, state.pillars)
      if (d <= bot.range + 280 && los) {
        if (fireWeapon(state, bot, pt, { precise: true })) {
          bot.stats.leadShots++
        }
        if (state.tick % 24 === 0) bot.strafeSign *= -1
        const ang = Math.atan2(ty - bot.y, tx - bot.x) + (Math.PI / 2) * bot.strafeSign
        moveBotToward(state, bot, bot.x + Math.cos(ang) * 48, bot.y + Math.sin(ang) * 48, 0.58)
        bot.angle = Math.atan2(ty - bot.y, tx - bot.x)
      } else if (!los) {
        const ang = Math.atan2(ty - bot.y, tx - bot.x) + (Math.PI / 3.2) * bot.strafeSign
        const sx = clamp(bot.x + Math.cos(ang) * 90, 36, ARENA_W - 36)
        const sy = clamp(bot.y + Math.sin(ang) * 90, 36, ARENA_H - 36)
        moveBotToward(state, bot, sx, sy, 0.95)
      } else {
        moveBotToward(state, bot, tx, ty, 1.0)
      }
      return
    }

    case 'dash': {
      const tx = clamp(Number(act.x) || state.beacon.x, 34, ARENA_W - 34)
      const ty = clamp(Number(act.y) || state.beacon.y, 34, ARENA_H - 34)
      bot.targetId = null
      if (bot.role === 'striker' && bot.abilityCd <= 0) {
        const fromX = bot.x
        const fromY = bot.y
        const ang = Math.atan2(ty - fromY, tx - fromX)
        const hop = Math.min(165, Math.hypot(tx - fromX, ty - fromY))
        bot.x = clamp(fromX + Math.cos(ang) * hop, 34, ARENA_W - 34)
        bot.y = clamp(fromY + Math.sin(ang) * hop, 34, ARENA_H - 34)
        bot.angle = ang
        resolveBotCollisions(state, bot)
        bot.abilityCd = ROLES.striker.abilityCd
        bot.blinkFlash = 10
        bot.intentText = act.note || 'Blink Dash!'
        pushFx(state, 'dash', { botId: bot.id, team: bot.team, role: bot.role, angle: ang, fromX, fromY, toX: bot.x, toY: bot.y })
        bot.action = { kind: 'move', x: tx, y: ty, note: act.note || 'Flanking' }
      } else {
        bot.intentText = act.note || 'Sprinting'
        moveBotToward(state, bot, tx, ty, 1.0)
      }
      return
    }

    case 'shield': {
      bot.targetId = null
      if (bot.role === 'vanguard' && bot.abilityCd <= 0) {
        bot.shielded = 48
        bot.abilityCd = ROLES.vanguard.abilityCd
        bot.intentText = act.note || 'Shield Wall UP!'
        pushFx(state, 'shield', { botId: bot.id, team: bot.team, x: bot.x, y: bot.y })
        bot.action = null
      } else {
        bot.intentText = act.note || 'Holding line'
        moveBotToward(state, bot, state.beacon.x, state.beacon.y, 0.7)
      }
      return
    }

    case 'heal': {
      const ally = findBot(act.allyId) || bot
      bot.targetId = ally.id
      if (bot.role === 'tactician' && bot.abilityCd <= 0 && dist(bot, ally) <= 275) {
        const before = ally.hp
        ally.hp = Math.min(ally.maxHp, ally.hp + 28)
        const healed = ally.hp - before
        bot.stats.healingDone += healed
        bot.abilityCd = ROLES.tactician.abilityCd
        bot.intentText = act.note || `Repaired ${ally.name}`
        pushFx(state, 'heal', {
          fromId: bot.id,
          toId: ally.id,
          team: bot.team,
          fromX: bot.x,
          fromY: bot.y,
          toX: ally.x,
          toY: ally.y,
          amount: Math.round(healed),
        })
        bot.action = null
      } else if (ally.id !== bot.id) {
        bot.intentText = act.note || `Closing to heal ${ally.name}`
        moveBotToward(state, bot, ally.x, ally.y, 1.0)
      } else {
        bot.intentText = act.note || 'Holding support lane'
      }
      return
    }

    case 'emp': {
      const target = findBot(act.targetId)
      if (!target) {
        bot.action = null
        return
      }
      bot.targetId = target.id
      if (bot.role === 'tactician' && bot.secondaryCd <= 0 && dist(bot, target) <= 325) {
        target.empSlowed = 48
        bot.stats.empLanded++
        bot.secondaryCd = ROLES.tactician.secondaryCd
        bot.intentText = act.note || `EMP Snare -> ${target.name}`
        pushFx(state, 'emp', {
          fromId: bot.id,
          targetId: target.id,
          team: bot.team,
          fromX: bot.x,
          fromY: bot.y,
          x: target.x,
          y: target.y,
        })
        applyBotDamage(state, target, 14, bot, 'emp')
        state.eventsThisTick.push({ kind: 'emp', detail: `${bot.name} snared ${target.name} with EMP!` })
        bot.action = null
      } else {
        bot.intentText = act.note || `Closing for EMP on ${target.name}`
        moveBotToward(state, bot, target.x, target.y, 1.0)
      }
      return
    }

    case 'cover': {
      const threat =
        findBot(act.threatId) ||
        state.bots
          .filter((b) => b.alive && b.team !== bot.team && isVisibleTo(bot, b))
          .sort((a, b) => dist(bot, a) - dist(bot, b))[0]
      if (!threat) {
        moveBotToward(state, bot, state.beacon.x, state.beacon.y, 0.7)
        bot.intentText = 'Regrouping'
        return
      }
      bot.targetId = threat.id
      const pt = computeCoverPoint(bot, threat, state.pillars)
      bot.intentText = act.note || `Taking cover from ${threat.name}`
      moveBotToward(state, bot, pt.x, pt.y, 1.0)
      return
    }

    // --- 4 Programmatic Mech Modules ---
    case 'cloak': {
      bot.targetId = null
      if (bot.module === 'cloak' && bot.moduleCd <= 0) {
        bot.cloaked = MODULES.cloak.duration
        bot.moduleCd = MODULES.cloak.cd
        bot.stats.moduleUses++
        bot.intentText = act.note || 'Phase Cloak engaged!'
        pushFx(state, 'cloak', { botId: bot.id, team: bot.team, x: bot.x, y: bot.y })
        bot.action = null
      } else {
        bot.intentText = act.note || 'Repositioning'
        moveBotToward(state, bot, state.beacon.x, state.beacon.y, 0.85)
      }
      return
    }

    case 'dropMine': {
      const rawX = clamp(Number(act.x) || bot.x, 34, ARENA_W - 34)
      const rawY = clamp(Number(act.y) || bot.y, 34, ARENA_H - 34)
      bot.targetId = null
      if (bot.module === 'mine' && bot.moduleCd <= 0) {
        // Toss up to 210u from bot position
        const d = Math.hypot(rawX - bot.x, rawY - bot.y)
        const maxToss = 210
        const mx = d <= maxToss ? rawX : clamp(bot.x + ((rawX - bot.x) / d) * maxToss, 34, ARENA_W - 34)
        const my = d <= maxToss ? rawY : clamp(bot.y + ((rawY - bot.y) / d) * maxToss, 34, ARENA_H - 34)

        // Cap 2 active mines per bot
        const ownMines = state.mines.filter((m) => m.ownerId === bot.id)
        if (ownMines.length >= 2) {
          const oldest = ownMines[0]
          const idx = state.mines.indexOf(oldest)
          if (idx >= 0) state.mines.splice(idx, 1)
        }
        state.mines.push({
          id: state.nextEntityId++,
          ownerId: bot.id,
          team: bot.team,
          x: mx,
          y: my,
          triggerRadius: 44,
          blastRadius: 82,
          damage: 26,
          armTicks: 8,
          ttl: MODULES.mine.duration,
        })
        bot.moduleCd = MODULES.mine.cd
        bot.stats.moduleUses++
        bot.intentText = act.note || `Dropped Plasma Mine (${Math.round(mx)}, ${Math.round(my)})`
        pushFx(state, 'mine_drop', { botId: bot.id, team: bot.team, fromX: bot.x, fromY: bot.y, x: mx, y: my })
        bot.action = null
      } else {
        bot.intentText = act.note || 'Holding flank'
        moveBotToward(state, bot, rawX, rawY, 0.85)
      }
      return
    }

    case 'deployTurret': {
      bot.targetId = null
      if (bot.module === 'turret' && bot.moduleCd <= 0) {
        // Max 1 active turret per bot
        state.turrets = state.turrets.filter((t) => t.ownerId !== bot.id)
        const tx = clamp(bot.x + Math.cos(bot.angle) * 28, 36, ARENA_W - 36)
        const ty = clamp(bot.y + Math.sin(bot.angle) * 28, 36, ARENA_H - 36)
        state.turrets.push({
          id: state.nextEntityId++,
          ownerId: bot.id,
          team: bot.team,
          x: tx,
          y: ty,
          angle: bot.angle,
          hp: 55,
          maxHp: 55,
          radius: 12,
          range: 265,
          fireCd: 6,
          ttl: MODULES.turret.duration,
        })
        bot.moduleCd = MODULES.turret.cd
        bot.stats.moduleUses++
        bot.intentText = act.note || 'Auto-Turret deployed!'
        pushFx(state, 'turret_deploy', { botId: bot.id, team: bot.team, x: tx, y: ty })
        emitBark(state, bot, 'turret')
        bot.action = null
      } else {
        bot.intentText = act.note || 'Holding perimeter'
        moveBotToward(state, bot, state.beacon.x, state.beacon.y, 0.8)
      }
      return
    }

    case 'reflect': {
      bot.targetId = null
      if (bot.module === 'reflect' && bot.moduleCd <= 0) {
        bot.reflecting = MODULES.reflect.duration
        bot.moduleCd = MODULES.reflect.cd
        bot.stats.moduleUses++
        bot.intentText = act.note || 'Phase Reflector UP!'
        pushFx(state, 'reflect_up', { botId: bot.id, team: bot.team, x: bot.x, y: bot.y })
        bot.action = null
      } else {
        bot.intentText = act.note || 'Advancing'
        moveBotToward(state, bot, state.beacon.x, state.beacon.y, 0.85)
      }
      return
    }

    default: {
      moveBotToward(state, bot, state.beacon.x, state.beacon.y, 0.6)
      bot.intentText = 'Advancing'
    }
  }
}

/** Step physics, modules, portals, conduits, hazards, projectiles, pads, beacon, and win checks by 1 tick (50ms). */
export function stepPhysics(state) {
  if (state.phase !== 'running') return state
  state.tick++
  state.eventsThisTick = []

  // 1. Cooldowns & status effects
  for (const bot of state.bots) {
    if (!bot.alive) continue
    bot.stats.aliveTicks++
    const cdStep = bot.overcharged > 0 && state.tick % 3 === 0 ? 2 : 1
    if (bot.fireCd > 0) bot.fireCd = Math.max(0, bot.fireCd - cdStep)
    if (bot.abilityCd > 0) bot.abilityCd = Math.max(0, bot.abilityCd - cdStep)
    if (bot.secondaryCd > 0) bot.secondaryCd = Math.max(0, bot.secondaryCd - cdStep)
    if (bot.moduleCd > 0) bot.moduleCd = Math.max(0, bot.moduleCd - cdStep)
    if (bot.portalCd > 0) bot.portalCd--
    if (bot.shielded > 0) bot.shielded--
    if (bot.empSlowed > 0) bot.empSlowed--
    if (bot.overcharged > 0) bot.overcharged--
    if (bot.cloaked > 0) bot.cloaked--
    if (bot.reflecting > 0) bot.reflecting--
    if (bot.blinkFlash > 0) bot.blinkFlash--

    const enemies = state.bots.filter((e) => e.alive && e.team !== bot.team)
    if (enemies.length) {
      const nearest = enemies.reduce((a, b) => (dist(bot, a) < dist(bot, b) ? a : b))
      if (!hasLineOfSight(bot, nearest, state.pillars)) bot.stats.coverTicks++
    }
  }

  // 2. Execute each living bot's active action & update real-time Opponent-Behavior Classifier
  for (const bot of state.bots) {
    if (!bot.alive) continue
    executeBotAction(state, bot)
    const beh = bot.behavior
    if (beh) {
      const enemies = state.bots.filter((e) => e.alive && e.team !== bot.team)
      if (enemies.length) {
        const nearest = enemies.reduce((a, b) => (dist(bot, a) < dist(bot, b) ? a : b))
        const d = Math.max(1, dist(bot, nearest))
        const ux = (nearest.x - bot.x) / d
        const uy = (nearest.y - bot.y) / d
        const spd = Math.max(1, bot.speed)
        const vFwd = clamp((bot.vx * ux + bot.vy * uy) / spd, -1, 1)
        const vLat = clamp((ux * bot.vy - uy * bot.vx) / spd, -1, 1)
        const distTerm = d < 215 ? 0.24 : d > 335 ? -0.22 : 0
        const fireTerm = bot.fireCd > 0 ? 0.1 : 0
        const dashTerm = bot.blinkFlash > 0 ? 0.2 : 0
        const instAggr = clamp(0.45 + vFwd * 0.36 + distTerm + fireTerm + dashTerm, 0, 1)
        beh.samples++
        beh.emaRange = beh.samples === 1 ? d : beh.emaRange * 0.94 + d * 0.06
        beh.emaAggr = beh.samples === 1 ? instAggr : beh.emaAggr * 0.93 + instAggr * 0.07
        if (Math.hypot(bot.vx, bot.vy) > 18) {
          beh.emaStrafe = beh.emaStrafe * 0.9 + vLat * 0.1
        }
        const nearBeacon =
          dist(bot, state.beacon) <= state.beacon.radius + 65 ||
          (bot.action?.kind === 'move' && Math.hypot((bot.action.x ?? 0) - state.beacon.x, (bot.action.y ?? 0) - state.beacon.y) < 70)
        if (nearBeacon) beh.beaconNearTicks++
      }
    }
  }

  // 2b. Portal Teleporters
  for (const bot of state.bots) {
    if (!bot.alive || bot.portalCd > 0) continue
    for (const portal of state.portals) {
      if (dist(bot, portal) <= portal.radius + 5) {
        const fromX = bot.x
        const fromY = bot.y
        const pushAng = Math.atan2(state.beacon.y - portal.targetY, state.beacon.x - portal.targetX)
        bot.x = clamp(portal.targetX + Math.cos(pushAng) * 28, 34, ARENA_W - 34)
        bot.y = clamp(portal.targetY + Math.sin(pushAng) * 28, 34, ARENA_H - 34)
        resolveBotCollisions(state, bot)
        bot.portalCd = 55
        bot.stats.portalWarps++
        pushFx(state, 'portal_warp', {
          botId: bot.id,
          team: bot.team,
          color: portal.color,
          fromX,
          fromY,
          toX: bot.x,
          toY: bot.y,
        })
        emitBark(state, bot, 'warp')
        break
      }
    }
  }

  // 2c. Proximity Plasma Mines
  const keptMines = []
  for (const mine of state.mines) {
    mine.ttl--
    if (mine.ttl <= 0) continue
    if (mine.armTicks > 0) {
      mine.armTicks--
      keptMines.push(mine)
      continue
    }
    const triggered = state.bots.some((b) => b.alive && b.team !== mine.team && dist(b, mine) <= mine.triggerRadius + b.radius * 0.4)
    if (triggered) {
      const owner = state.bots.find((b) => b.id === mine.ownerId) || null
      let hits = 0
      for (const b of state.bots) {
        if (!b.alive || b.team === mine.team) continue
        if (dist(b, mine) <= mine.blastRadius + b.radius) {
          b.empSlowed = Math.max(b.empSlowed, 45)
          applyBotDamage(state, b, mine.damage, owner, 'mine')
          hits++
        }
      }
      if (owner && hits > 0) {
        owner.stats.mineHits += hits
        emitBark(state, owner, 'mine_hit')
      }
      recordHeat(state, mine.x, mine.y, 0.65, mine.team, 'mine')
      pushFx(state, 'mine_blast', { team: mine.team, x: mine.x, y: mine.y, radius: mine.blastRadius, hits })
      continue
    }
    keptMines.push(mine)
  }
  state.mines = keptMines

  // 2d. Deployed Auto-Turrets
  const keptTurrets = []
  for (const turret of state.turrets) {
    turret.ttl--
    if (turret.ttl <= 0 || turret.hp <= 0) continue
    if (turret.fireCd > 0) turret.fireCd--
    const owner = state.bots.find((b) => b.id === turret.ownerId) || null
    const target = state.bots
      .filter((b) => b.alive && b.team !== turret.team && isVisibleTo({ team: turret.team, id: turret.ownerId, x: turret.x, y: turret.y }, b) && dist(turret, b) <= turret.range && hasLineOfSight(turret, b, state.pillars))
      .sort((a, b) => dist(turret, a) - dist(turret, b))[0]
    if (target) {
      turret.angle = Math.atan2(target.y - turret.y, target.x - turret.x)
      if (turret.fireCd <= 0) {
        turret.fireCd = 12
        const sx = turret.x + Math.cos(turret.angle) * 14
        const sy = turret.y + Math.sin(turret.angle) * 14
        state.projectiles.push({
          id: state.nextProjId++,
          ownerId: turret.ownerId,
          team: turret.team,
          kind: 'turret',
          x: sx,
          y: sy,
          prevX: sx,
          prevY: sy,
          vx: Math.cos(turret.angle) * 640,
          vy: Math.sin(turret.angle) * 640,
          damage: 8,
          knockback: 4,
          rangeLeft: turret.range + 30,
          ambushCrit: false,
          reflected: false,
        })
        if (owner) owner.stats.shotsFired++
        pushFx(state, 'shot', { botId: turret.ownerId, team: turret.team, weapon: 'plasma', x: sx, y: sy, angle: turret.angle, turret: true })
      }
    }
    keptTurrets.push(turret)
  }
  state.turrets = keptTurrets

  // 2e. Energy Conduits Recharge
  for (const c of state.conduits) {
    if (!c.ready) {
      c.cooldown--
      if (c.cooldown <= 0) {
        c.ready = true
        c.hp = c.maxHp
        c.cooldown = 0
      }
    }
  }

  // 3. Advance projectiles & resolve collisions (wall/pillar ricochet bank-shots, conduits, turrets, bots + Phase Reflector + Crossfire Break!)
  const remaining = []
  const wallMargin = 6
  const minX = wallMargin
  const maxX = ARENA_W - wallMargin
  const minY = wallMargin
  const maxY = ARENA_H - wallMargin

  for (const pr of state.projectiles) {
    pr.prevX = pr.x
    pr.prevY = pr.y
    const stepX = pr.vx * DT
    const stepY = pr.vy * DT
    pr.x += stepX
    pr.y += stepY
    pr.rangeLeft -= Math.hypot(stepX, stepY)

    if (pr.rangeLeft <= 0) {
      continue
    }

    // Check outer arena energy barrier collisions (Rail/Plasma ricochet 1× with +25% bank-shot bonus!)
    let wallT = Infinity
    let wallHit = null
    const testWall = (t, id, nx, ny) => {
      if (t >= 0 && t <= 1 && t < wallT) {
        wallT = t
        wallHit = { id, nx, ny }
      }
    }
    if (pr.x < minX && stepX < -1e-6) testWall((minX - pr.prevX) / stepX, 'wall-west', 1, 0)
    if (pr.x > maxX && stepX > 1e-6) testWall((maxX - pr.prevX) / stepX, 'wall-east', -1, 0)
    if (pr.y < minY && stepY < -1e-6) testWall((minY - pr.prevY) / stepY, 'wall-north', 0, 1)
    if (pr.y > maxY && stepY > 1e-6) testWall((maxY - pr.prevY) / stepY, 'wall-south', 0, -1)

    // Also check exact earliest intact crystal pillar hit on this tick's segment
    let pillarT = Infinity
    let hitPillar = null
    let pillarHitPt = null
    const segLenSq = stepX * stepX + stepY * stepY
    for (const p of state.pillars) {
      if (!p.intact || p.id === pr.lastBounceId) continue
      if (!segmentIntersectsCircle(pr.prevX, pr.prevY, pr.x, pr.y, p.x, p.y, p.radius)) continue
      let tHit = 0.5
      if (segLenSq > 1e-6) {
        const fx = pr.prevX - p.x
        const fy = pr.prevY - p.y
        const b = 2 * (fx * stepX + fy * stepY)
        const c = fx * fx + fy * fy - p.radius * p.radius
        const disc = b * b - 4 * segLenSq * c
        if (disc >= 0) {
          const sq = Math.sqrt(disc)
          const t1 = (-b - sq) / (2 * segLenSq)
          const t2 = (-b + sq) / (2 * segLenSq)
          if (t1 >= 0 && t1 <= 1) tHit = t1
          else if (t2 >= 0 && t2 <= 1) tHit = t2
        }
      }
      if (tHit < pillarT) {
        pillarT = tHit
        hitPillar = p
        pillarHitPt = { x: pr.prevX + stepX * tHit, y: pr.prevY + stepY * tHit }
      }
    }

    // Resolve whichever surface (pillar or outer wall) came first
    if (hitPillar && pillarT <= wallT) {
      hitPillar.hp = Math.max(0, hitPillar.hp - pr.damage)
      pushFx(state, 'pillar_hit', { pillarId: hitPillar.id, x: pillarHitPt.x, y: pillarHitPt.y, team: pr.team })
      if (hitPillar.hp <= 0) {
        hitPillar.intact = false
        const line = `Cover pillar ${hitPillar.id.replace('pillar-', '').toUpperCase()} shattered! Sightlines wide open!`
        state.highlights.push(line)
        state.eventsThisTick.push({ kind: 'pillar_shatter', detail: line })
        pushFx(state, 'pillar_shatter', { pillarId: hitPillar.id, x: hitPillar.x, y: hitPillar.y })
        continue
      }
      if ((pr.bouncesLeft ?? 0) > 0) {
        const bx = pillarHitPt.x
        const by = pillarHitPt.y
        const nLen = Math.hypot(bx - hitPillar.x, by - hitPillar.y) || 1
        const nx = (bx - hitPillar.x) / nLen
        const ny = (by - hitPillar.y) / nLen
        const dot = pr.vx * nx + pr.vy * ny
        if (dot < 0) {
          pr.vx -= 2 * dot * nx
          pr.vy -= 2 * dot * ny
        }
        pr.bouncesLeft--
        pr.bounces = (pr.bounces || 0) + 1
        pr.bankShot = true
        pr.damage = Math.round(pr.damage * 1.25 * 10) / 10
        pr.rangeLeft += 240
        pr.bounceX = bx
        pr.bounceY = by
        pr.lastBounceId = hitPillar.id
        const remFrac = Math.max(0.01, 1 - pillarT)
        pr.prevX = bx + nx * 2.5
        pr.prevY = by + ny * 2.5
        pr.x = pr.prevX + pr.vx * DT * remFrac
        pr.y = pr.prevY + pr.vy * DT * remFrac
        pushFx(state, 'ricochet', {
          projId: pr.id,
          ownerId: pr.ownerId,
          team: pr.team,
          weapon: pr.kind,
          surfaceKind: 'pillar',
          surfaceId: hitPillar.id,
          fromX: pr.originX ?? pr.prevX,
          fromY: pr.originY ?? pr.prevY,
          bounceX: bx,
          bounceY: by,
          nx,
          ny,
        })
      } else {
        continue
      }
    } else if (wallHit) {
      if ((pr.bouncesLeft ?? 0) > 0) {
        const bx = clamp(pr.prevX + stepX * wallT, minX, maxX)
        const by = clamp(pr.prevY + stepY * wallT, minY, maxY)
        if (wallHit.nx !== 0) pr.vx = -pr.vx
        if (wallHit.ny !== 0) pr.vy = -pr.vy
        pr.bouncesLeft--
        pr.bounces = (pr.bounces || 0) + 1
        pr.bankShot = true
        pr.damage = Math.round(pr.damage * 1.25 * 10) / 10
        pr.rangeLeft += 240
        pr.bounceX = bx
        pr.bounceY = by
        pr.lastBounceId = wallHit.id
        const remFrac = Math.max(0.01, 1 - wallT)
        pr.prevX = bx + wallHit.nx * 2
        pr.prevY = by + wallHit.ny * 2
        pr.x = clamp(pr.prevX + pr.vx * DT * remFrac, minX + 0.5, maxX - 0.5)
        pr.y = clamp(pr.prevY + pr.vy * DT * remFrac, minY + 0.5, maxY - 0.5)
        pushFx(state, 'ricochet', {
          projId: pr.id,
          ownerId: pr.ownerId,
          team: pr.team,
          weapon: pr.kind,
          surfaceKind: 'wall',
          surfaceId: wallHit.id,
          fromX: pr.originX ?? pr.prevX,
          fromY: pr.originY ?? pr.prevY,
          bounceX: bx,
          bounceY: by,
          nx: wallHit.nx,
          ny: wallHit.ny,
        })
      } else {
        continue
      }
    } else if (pr.x < minX || pr.x > maxX || pr.y < minY || pr.y > maxY) {
      continue
    }

    // Check Energy Conduits
    let hitConduit = null
    for (const c of state.conduits) {
      if (!c.ready) continue
      if (segmentIntersectsCircle(pr.prevX, pr.prevY, pr.x, pr.y, c.x, c.y, c.radius + 3)) {
        hitConduit = c
        break
      }
    }
    if (hitConduit) {
      hitConduit.hp = Math.max(0, hitConduit.hp - pr.damage * 1.45)
      pushFx(state, 'pillar_hit', { x: pr.x, y: pr.y, team: pr.team })
      if (hitConduit.hp <= 0) {
        const attacker = state.bots.find((b) => b.id === pr.ownerId) || null
        detonateConduit(state, hitConduit, attacker, pr.team)
      }
      continue
    }

    // Check enemy Auto-Turrets
    let hitTurret = null
    for (const t of state.turrets) {
      if (t.hp <= 0 || t.team === pr.team) continue
      if (segmentIntersectsCircle(pr.prevX, pr.prevY, pr.x, pr.y, t.x, t.y, t.radius + 3)) {
        hitTurret = t
        break
      }
    }
    if (hitTurret) {
      hitTurret.hp = Math.max(0, hitTurret.hp - pr.damage)
      pushFx(state, 'hit', { x: hitTurret.x, y: hitTurret.y, damage: Math.round(pr.damage), weapon: pr.kind, team: hitTurret.team })
      if (hitTurret.hp <= 0) {
        pushFx(state, 'pillar_shatter', { x: hitTurret.x, y: hitTurret.y })
      }
      continue
    }

    // Check enemy bots (with Phase Reflector + Crossfire Break + Bank-Shot Bonus!)
    let hitBot = null
    for (const b of state.bots) {
      if (!b.alive || b.team === pr.team) continue
      if (segmentIntersectsCircle(pr.prevX, pr.prevY, pr.x, pr.y, b.x, b.y, b.radius + 3)) {
        hitBot = b
        break
      }
    }
    if (hitBot) {
      if (hitBot.reflecting > 0) {
        // Bounce projectile back at shooter!
        const origShooter = state.bots.find((b) => b.id === pr.ownerId && b.alive)
        const speed = Math.hypot(pr.vx, pr.vy) * 1.15
        const bounceAng = origShooter
          ? Math.atan2(origShooter.y - hitBot.y, origShooter.x - hitBot.x)
          : Math.atan2(-pr.vy, -pr.vx)
        pr.team = hitBot.team
        pr.ownerId = hitBot.id
        pr.vx = Math.cos(bounceAng) * speed
        pr.vy = Math.sin(bounceAng) * speed
        pr.x = hitBot.x + Math.cos(bounceAng) * (hitBot.radius + 8)
        pr.y = hitBot.y + Math.sin(bounceAng) * (hitBot.radius + 8)
        pr.prevX = hitBot.x
        pr.prevY = hitBot.y
        pr.damage = Math.round(pr.damage * 1.2 * 10) / 10
        pr.rangeLeft = Math.max(pr.rangeLeft, 380)
        pr.reflected = true
        pr.lastBounceId = null
        hitBot.stats.shotsReflected++
        pushFx(state, 'reflect_bounce', { botId: hitBot.id, team: hitBot.team, x: hitBot.x, y: hitBot.y, angle: bounceAng })
        emitBark(state, hitBot, 'reflect', 'hype')
        remaining.push(pr)
        continue
      }

      const attacker = state.bots.find((b) => b.id === pr.ownerId)
      let finalDamage = pr.damage
      let crossfireBreak = false
      let xfInfo = null
      if (attacker) {
        attacker.stats.shotsHit++
        if (pr.bankShot) {
          attacker.stats.bankShotHits++
          pushFx(state, 'bank_shot_hit', {
            ownerId: attacker.id,
            targetId: hitBot.id,
            team: attacker.team,
            fromX: pr.originX ?? pr.prevX,
            fromY: pr.originY ?? pr.prevY,
            bounceX: pr.bounceX ?? pr.prevX,
            bounceY: pr.bounceY ?? pr.prevY,
            toX: hitBot.x,
            toY: hitBot.y,
            damage: Math.round(finalDamage),
          })
          emitBark(state, attacker, 'bank_shot', 'hype')
        }
        if (pr.kind !== 'turret') {
          const teammates = state.bots.filter((m) => m.alive && m.team === attacker.team && m.id !== attacker.id)
          xfInfo = computeCrossfire(attacker, hitBot, teammates, state.pillars)
          if (xfInfo?.active) {
            crossfireBreak = true
            finalDamage = Math.round(finalDamage * 1.2 * 10) / 10
            attacker.stats.crossfireHits++
            const allyBot = teammates.find((m) => m.id === xfInfo.allyId)
            pushFx(state, 'crossfire_break', {
              attackerId: attacker.id,
              allyId: xfInfo.allyId,
              targetId: hitBot.id,
              team: attacker.team,
              angleDeg: xfInfo.angleDeg,
              ax: attacker.x,
              ay: attacker.y,
              bx: allyBot ? allyBot.x : attacker.x,
              by: allyBot ? allyBot.y : attacker.y,
              tx: hitBot.x,
              ty: hitBot.y,
              piercedShield: hitBot.shielded > 0,
            })
            if (hitBot.shielded > 0 || state.tick % 3 === 0) {
              emitBark(state, attacker, 'crossfire', 'hype')
            }
          }
        }
      }
      const kbAngle = Math.atan2(pr.vy, pr.vx)
      applyBotDamage(state, hitBot, finalDamage, attacker, pr.kind, kbAngle, pr.knockback, {
        crit: Boolean(pr.ambushCrit),
        bankShot: Boolean(pr.bankShot),
        crossfireBreak,
      })
      continue
    }

    remaining.push(pr)
  }
  state.projectiles = remaining

  // 3a. Compute active Squad Crossfire Pinch Arcs (>75° flanking pairs) for live broadcast overlay
  const activeCrossfires = []
  for (const team of ['blue', 'red']) {
    const allies = state.bots.filter((b) => b.alive && b.team === team)
    const enemies = state.bots.filter((b) => b.alive && b.team !== team)
    for (const target of enemies) {
      let bestPair = null
      for (let i = 0; i < allies.length; i++) {
        const a = allies[i]
        if (dist(a, target) > a.range + 95 || !hasLineOfSight(a, target, state.pillars)) continue
        for (let j = i + 1; j < allies.length; j++) {
          const b = allies[j]
          if (dist(b, target) > b.range + 95 || !hasLineOfSight(b, target, state.pillars)) continue
          const ax = a.x - target.x
          const ay = a.y - target.y
          const bx = b.x - target.x
          const by = b.y - target.y
          const denom = Math.hypot(ax, ay) * Math.hypot(bx, by)
          if (denom < 1e-4) continue
          const angleDeg = (Math.acos(clamp((ax * bx + ay * by) / denom, -1, 1)) * 180) / Math.PI
          if (angleDeg > 75 && (!bestPair || angleDeg > bestPair.angleDeg)) {
            bestPair = {
              team,
              allyAId: a.id,
              allyBId: b.id,
              targetId: target.id,
              ax: Math.round(a.x),
              ay: Math.round(a.y),
              bx: Math.round(b.x),
              by: Math.round(b.y),
              tx: Math.round(target.x),
              ty: Math.round(target.y),
              angleDeg: Math.round(angleDeg),
              targetShielded: target.shielded > 0,
            }
          }
        }
      }
      if (bestPair) activeCrossfires.push(bestPair)
    }
  }
  state.activeCrossfires = activeCrossfires

  // 3b. Sweeping Plasma Beams
  for (const bm of state.beams) {
    const phaseTick = state.tick % bm.cycleTicks
    const warnStart = bm.cycleTicks - bm.activeTicks - bm.warningTicks
    const actStart = bm.cycleTicks - bm.activeTicks
    if (phaseTick < warnStart) {
      bm.warning = false
      bm.active = false
      bm.angle = bm.startAngle
    } else if (phaseTick < actStart) {
      bm.warning = true
      bm.active = false
      bm.angle = bm.startAngle
    } else {
      bm.warning = false
      bm.active = true
      bm.angle += bm.angularSpeed * DT
    }
    bm.x1 = bm.pivotX
    bm.y1 = bm.pivotY
    bm.x2 = clamp(bm.pivotX + Math.cos(bm.angle) * bm.length, 14, ARENA_W - 14)
    bm.y2 = clamp(bm.pivotY + Math.sin(bm.angle) * bm.length, 14, ARENA_H - 14)

    if (bm.active && state.tick % 4 === 0) {
      for (const bot of state.bots) {
        if (!bot.alive) continue
        if (segmentIntersectsCircle(bm.x1, bm.y1, bm.x2, bm.y2, bot.x, bot.y, bot.radius + 3)) {
          applyBotDamage(state, bot, bm.damage, null, 'beam')
          pushFx(state, 'beam_burn', { x: bot.x, y: bot.y, botId: bot.id })
        }
      }
    }
  }

  // 3c. Shrinking Overtime Storm
  if (state.tick >= state.storm.startTick) {
    const justStarted = !state.storm.active
    state.storm.active = true
    const span = Math.max(100, state.maxTicks - state.storm.startTick)
    const frac = clamp((state.tick - state.storm.startTick) / span, 0, 1)
    state.storm.radius = 600 - (600 - state.storm.minRadius) * frac
    if (justStarted) {
      const line = 'OVERTIME STORM ACTIVATED — plasma perimeter closing on the Relay Beacon!'
      state.highlights.push(line)
      state.eventsThisTick.push({ kind: 'storm_start', detail: line })
      pushFx(state, 'storm_start', { x: state.beacon.x, y: state.beacon.y })
    }
    if (state.tick % 6 === 0) {
      for (const bot of state.bots) {
        if (!bot.alive) continue
        if (dist(bot, state.beacon) > state.storm.radius) {
          applyBotDamage(state, bot, 4.5, null, 'storm')
        }
      }
    }
  }

  // 4. Overcharge Pads
  for (const pad of state.pads) {
    let blueOn = 0
    let redOn = 0
    for (const bot of state.bots) {
      if (!bot.alive) continue
      if (dist(bot, pad) <= pad.radius + bot.radius * 0.4) {
        if (bot.team === 'blue') blueOn++
        else redOn++
        bot.overcharged = Math.max(bot.overcharged, 25)
        bot.stats.overchargeTicks++
      }
    }
    if (blueOn > 0 && redOn === 0) pad.owner = 'blue'
    else if (redOn > 0 && blueOn === 0) pad.owner = 'red'
    else if (blueOn === 0 && redOn === 0) pad.owner = null
    pad.pulse = (pad.pulse + 1) % 40
  }

  // 5. Center Relay Beacon
  const beacon = state.beacon
  const prevOwner = beacon.owner
  let blueIn = 0
  let redIn = 0
  for (const bot of state.bots) {
    if (!bot.alive) continue
    if (dist(bot, beacon) <= beacon.radius + bot.radius * 0.45) {
      if (bot.team === 'blue') blueIn++
      else redIn++
      bot.stats.beaconTicks++
    }
  }
  beacon.contested = blueIn > 0 && redIn > 0
  if (!beacon.contested) {
    if (blueIn > 0) beacon.control = Math.min(100, beacon.control + 3.5 * blueIn)
    else if (redIn > 0) beacon.control = Math.max(-100, beacon.control - 3.5 * redIn)
  }
  if (beacon.control >= 60) beacon.owner = 'blue'
  else if (beacon.control <= -60) beacon.owner = 'red'
  else if (Math.abs(beacon.control) < 20) beacon.owner = null

  if (beacon.owner && beacon.owner !== prevOwner) {
    const line = `${beacon.owner === 'blue' ? 'Blue Squad' : 'Crimson Squad'} seized the Center Relay Beacon!`
    state.highlights.push(line)
    state.eventsThisTick.push({ kind: 'beacon_flip', detail: line, team: beacon.owner })
    pushFx(state, 'beacon_flip', { team: beacon.owner, x: beacon.x, y: beacon.y })
  }

  if (beacon.owner) {
    state.score[beacon.owner] += 0.45
    for (const bot of state.bots) {
      if (bot.alive && bot.team === beacon.owner && bot.hp < bot.maxHp) {
        bot.hp = Math.min(bot.maxHp, bot.hp + 0.25)
      }
    }
  }

  // 6. Prune old squad signals
  if (state.signals.length > 24) {
    state.signals = state.signals.slice(-24)
  }

  // 7. Victory checks
  const blueAlive = state.bots.filter((b) => b.team === 'blue' && b.alive).length
  const redAlive = state.bots.filter((b) => b.team === 'red' && b.alive).length

  if (redAlive === 0 && blueAlive > 0) {
    finishMatch(state, 'blue', 'Crimson squad eliminated')
  } else if (blueAlive === 0 && redAlive > 0) {
    finishMatch(state, 'red', 'Blue squad eliminated')
  } else if (blueAlive === 0 && redAlive === 0) {
    finishMatch(state, 'draw', 'Mutual squad elimination')
  } else if (state.score.blue >= state.score.goal && state.score.blue > state.score.red) {
    finishMatch(state, 'blue', `Victory Points goal (${state.score.goal}) reached`)
  } else if (state.score.red >= state.score.goal && state.score.red > state.score.blue) {
    finishMatch(state, 'red', `Victory Points goal (${state.score.goal}) reached`)
  } else if (state.tick >= state.maxTicks) {
    if (Math.round(state.score.blue) > Math.round(state.score.red)) {
      finishMatch(state, 'blue', 'Time expired — Blue led on points')
    } else if (Math.round(state.score.red) > Math.round(state.score.blue)) {
      finishMatch(state, 'red', 'Time expired — Crimson led on points')
    } else {
      const blueHp = state.bots.filter((b) => b.team === 'blue').reduce((s, b) => s + b.hp, 0)
      const redHp = state.bots.filter((b) => b.team === 'red').reduce((s, b) => s + b.hp, 0)
      if (blueHp > redHp) finishMatch(state, 'blue', 'Tiebreak — Blue had higher remaining HP')
      else if (redHp > blueHp) finishMatch(state, 'red', 'Tiebreak — Crimson had higher remaining HP')
      else finishMatch(state, 'draw', 'Time expired in an exact draw')
    }
  }

  return state
}

function finishMatch(state, winner, reason) {
  state.phase = 'ended'
  state.winner = winner
  state.endReason = reason
  const label = winner === 'blue' ? 'BLUE SQUAD VICTORY' : winner === 'red' ? 'CRIMSON SQUAD VICTORY' : 'DRAW'
  const line = `${label}: ${reason} (${Math.round(state.score.blue)} - ${Math.round(state.score.red)})`
  state.highlights.push(line)
  state.eventsThisTick.push({ kind: 'round_end', detail: line, winner })
}

/** Structured telemetry snapshot suitable for Tinker coaches, Forge, Rival Captain, and HUD. */
export function buildTelemetry(state) {
  const summarize = (b) => ({
    id: b.id,
    name: b.name,
    team: b.team,
    role: b.role,
    module: b.module,
    hp: Math.round(b.hp),
    maxHp: b.maxHp,
    alive: b.alive,
    damageDealt: Math.round(b.stats.damageDealt),
    damageTaken: Math.round(b.stats.damageTaken),
    shotsFired: b.stats.shotsFired,
    shotsHit: b.stats.shotsHit,
    accuracy: b.stats.shotsFired > 0 ? Math.round((b.stats.shotsHit / b.stats.shotsFired) * 100) / 100 : 1,
    leadShots: b.stats.leadShots,
    bankShotHits: b.stats.bankShotHits,
    crossfireHits: b.stats.crossfireHits,
    dodgesTriggered: b.stats.dodgesTriggered,
    healingDone: Math.round(b.stats.healingDone),
    empLanded: b.stats.empLanded,
    shieldAbsorbed: Math.round(b.stats.shieldAbsorbed),
    moduleUses: b.stats.moduleUses,
    shotsReflected: b.stats.shotsReflected,
    mineHits: b.stats.mineHits,
    turretDamage: Math.round(b.stats.turretDamage),
    cloakCrits: b.stats.cloakCrits,
    portalWarps: b.stats.portalWarps,
    conduitBursts: b.stats.conduitBursts,
    coverTicks: b.stats.coverTicks,
    beaconTicks: b.stats.beaconTicks,
    overchargeTicks: b.stats.overchargeTicks,
    kills: b.stats.kills,
    deaths: b.stats.deaths,
    errors: b.stats.errors.slice(-3),
  })

  // Derive concise human-readable strategy cues about Blue's actual tactics for the Rival Captain!
  const blueBots = state.bots.filter((b) => b.team === 'blue')
  const autoNotes = []
  const modList = blueBots.map((b) => `${b.name}:${b.module || 'none'}`).join(', ')
  autoNotes.push(`Blue Loadouts: ${modList}`)
  const topDmg = [...blueBots].sort((a, b) => b.stats.damageDealt - a.stats.damageDealt)[0]
  if (topDmg && topDmg.stats.damageDealt > 0) {
    autoNotes.push(`Blue top carry: ${topDmg.name} (${Math.round(topDmg.stats.damageDealt)} dmg, ${topDmg.stats.kills} kills)`)
  }
  for (const b of blueBots) {
    if (b.stats.cloakCrits > 0) autoNotes.push(`${b.name} landed ${b.stats.cloakCrits} Phase Cloak ambush crits`)
    if (b.stats.shotsReflected > 0) autoNotes.push(`${b.name} reflected ${b.stats.shotsReflected} Crimson shots`)
    if (b.stats.turretDamage > 15) autoNotes.push(`${b.name} Auto-Turret dealt ${Math.round(b.stats.turretDamage)} dmg`)
    if (b.stats.mineHits > 0) autoNotes.push(`${b.name} Plasma Mines snared ${b.stats.mineHits} targets`)
    if (b.stats.portalWarps > 0) autoNotes.push(`${b.name} used Warp Portals ${b.stats.portalWarps}x`)
    if (b.stats.conduitBursts > 0) autoNotes.push(`${b.name} triggered ${b.stats.conduitBursts} Conduit lightning bursts`)
    if (b.stats.bankShotHits > 0) autoNotes.push(`${b.name} landed ${b.stats.bankShotHits} ricochet Bank-Shots (+25% dmg)`)
    if (b.stats.crossfireHits > 0) autoNotes.push(`${b.name} triggered ${b.stats.crossfireHits} Crossfire Breaks (>75° shield pierce)`)
  }
  const combinedNotes = [...autoNotes, ...(state.blueStrategyNotes || []).slice(-3)].slice(0, 8)

  return {
    round: state.round,
    tier: state.tier,
    tierName: state.tierName,
    arenaId: state.arenaId,
    arenaName: state.arenaName,
    tick: state.tick,
    winner: state.winner,
    reason: state.endReason || 'In progress',
    score: {
      blue: Math.round(state.score.blue),
      red: Math.round(state.score.red),
      goal: state.score.goal,
    },
    beaconOwner: state.beacon.owner,
    intactPillars: state.pillars.filter((p) => p.intact).length,
    blueStrategyNotes: combinedNotes,
    blue: blueBots.map(summarize),
    red: state.bots.filter((b) => b.team === 'red').map(summarize),
    highlights: state.highlights.slice(-8),
  }
}

export function botProfile(bot) {
  return {
    id: bot.id,
    name: bot.name,
    team: bot.team,
    role: bot.role,
    module: bot.module,
    kit: bot.kit,
  }
}
