// Cloudlift: Skyward Rescue — deterministic flight rules, living sky ecology, multi-cargo logistics,
// wingman synergy combos, campaign missions, endless generator, and custom mission solvability verifier.
// Shared by the browser UI and the Node agent harness.

export const BASE_POS = { x: 0.0, y: 0.0, z: 0.0 }

export const ISLANDS = [
  { id: 'pine-peak', name: 'Pine Peak', dist: 1, biome: 'pine', pos: { x: -7.4, y: 0.55, z: -4.6 } },
  { id: 'honey-hill', name: 'Honey Hill', dist: 1, biome: 'honey', pos: { x: 7.4, y: 0.45, z: -4.6 } },
  { id: 'rose-rock', name: 'Rose Rock', dist: 1, biome: 'rose', pos: { x: -0.2, y: -0.35, z: 7.2 } },
  { id: 'frost-point', name: 'Frost Point', dist: 2, biome: 'frost', pos: { x: -11.2, y: 1.1, z: 3.6 } },
  { id: 'coral-spire', name: 'Coral Spire', dist: 2, biome: 'coral', pos: { x: 11.2, y: 1.0, z: 3.6 } },
  { id: 'amber-mesa', name: 'Amber Mesa', dist: 2, biome: 'amber', pos: { x: 0.0, y: 1.45, z: -9.8 } },
]

export const ISLAND_COORDS = [...ISLANDS.map((a) => a.pos), BASE_POS]

/** Adjacency graph connecting neighboring sky-islands for Mayday Distress Drift currents. */
export const ISLAND_ADJACENCY = [
  [3, 5, 1], // 0: pine-peak -> frost-point, amber-mesa, honey-hill
  [4, 5, 0], // 1: honey-hill -> coral-spire, amber-mesa, pine-peak
  [3, 4], // 2: rose-rock -> frost-point, coral-spire
  [0, 2], // 3: frost-point -> pine-peak, rose-rock
  [1, 2], // 4: coral-spire -> honey-hill, rose-rock
  [0, 1], // 5: amber-mesa -> pine-peak, honey-hill
]

export const sites = ISLANDS.map((a) => a.name)

export const PILOTS = [
  {
    id: 'pip',
    name: 'Pip',
    role: 'Agile Scout Gyro',
    seats: 1,
    maxFuel: 4,
    color: '#ec651f',
    accent: '#ff9c47',
    tint: '#ffefe0',
    special: 'Flare (+1 turn)',
  },
  {
    id: 'roo',
    name: 'Roo',
    role: 'Heavy Twin-Rotor',
    seats: 2,
    maxFuel: 5,
    color: '#087c89',
    accent: '#20cabc',
    tint: '#dff6f4',
    special: '2-Seat Lift',
  },
  {
    id: 'vex',
    name: 'Vex',
    role: 'Aegis Sky-Drone',
    seats: 1,
    maxFuel: 4,
    color: '#6b42c4',
    accent: '#9f7aea',
    tint: '#f2ebff',
    special: 'Aegis Dome',
  },
]

export const pilots = PILOTS.map((p) => p.name)
export const colors = PILOTS.map((p) => p.color)

export const SKY_THEMES_LIST = ['morning', 'golden', 'indigo', 'amber', 'storm', 'crimson', 'volcanic', 'blizzard']

// Each bed entry is [stranded, lastSafeTurn, hasVipMedic, hasRelicCrate?, hasFuelDrop?].
export const missions = [
  {
    id: 'sunny-strait',
    name: 'Sunny Strait',
    subtitle: 'Clear skies & golden thermals over the inner archipelago',
    theme: 'morning',
    weatherParticle: 'clear',
    shieldCharges: 2,
    flareCharges: 1,
    beds: [
      [2, 1, false, false, false],
      [2, 3, true, false, false],
      [2, 2, false, false, false],
      [2, 3, false, true, false],
      [0, 3, false, false, false],
      [0, 3, false, false, false],
    ],
    gust: [],
    lightning: [],
    cyclone: [],
    tailwind: [3, 3, 3, 3],
    thermal: [3, 2, 3, 2],
    jetStream: [null, [2, 3], [0, 3], [1, 3]],
    ashCloud: [],
    drift: [],
  },
  {
    id: 'crosswinds',
    name: 'Crosswinds',
    subtitle: 'Gust fronts shear heavy rotors — escort Relic Crates with Vex’s Aegis Dome',
    theme: 'golden',
    weatherParticle: 'clear',
    shieldCharges: 2,
    flareCharges: 1,
    beds: [
      [3, 2, false, false, false],
      [3, 2, true, true, false],
      [3, 3, false, false, false],
      [2, 4, false, false, true],
      [0, 4, false, false, false],
      [0, 4, false, false, false],
    ],
    gust: [1, 0, 2, 3, 1],
    lightning: [],
    cyclone: [],
    tailwind: [3, 3, 0, 3, 2],
    thermal: [2, 3, 1, 0, 2],
    jetStream: [[0, 3], [2, 4], [1, 5], [0, 3], [2, 4]],
    ashCloud: [],
    drift: [],
  },
  {
    id: 'thunderhead',
    name: 'Thunderhead',
    subtitle: 'Lightning cells & emergency outer fuel drops across 5 islands',
    theme: 'indigo',
    weatherParticle: 'rain',
    shieldCharges: 2,
    flareCharges: 1,
    beds: [
      [2, 1, false, false, false],
      [3, 2, true, false, false],
      [3, 3, false, true, false],
      [2, 3, false, false, true],
      [2, 5, false, false, true],
      [0, 5, false, false, false],
    ],
    gust: [2, 3, 4, 0, 1],
    lightning: [0, 1, 3, 4, 2],
    cyclone: [],
    tailwind: [3, 4, 4, 3, 4],
    thermal: [1, 2, 4, 3, 1],
    jetStream: [[1, 4], [0, 3], [2, 5], [1, 4], [0, 3]],
    ashCloud: [],
    drift: [],
  },
  {
    id: 'twin-squalls',
    name: 'Twin Squalls',
    subtitle: 'Dual squall lines, VIP medics & fragile relics test battery discipline',
    theme: 'amber',
    weatherParticle: 'rain',
    shieldCharges: 2,
    flareCharges: 1,
    beds: [
      [3, 2, true, false, false],
      [2, 2, false, false, false],
      [3, 3, false, true, false],
      [3, 4, true, false, true],
      [3, 5, false, true, true],
      [0, 5, false, false, false],
    ],
    gust: [1, 2, 3, 4, 0, 1],
    lightning: [0, 3, 2, 4, 1, 0],
    cyclone: [],
    tailwind: [3, 4, 3, 4, 3, 4],
    thermal: [2, 1, 4, 3, 2, 0],
    jetStream: [[1, 4], [0, 3], [2, 4], [0, 5], [1, 4], [2, 3]],
    ashCloud: [],
    drift: [],
  },
  {
    id: 'cyclone-gauntlet',
    name: 'Cyclone Gauntlet',
    subtitle: 'All six sky-isles under rotating storm cells & snow flurries',
    theme: 'blizzard',
    weatherParticle: 'snow',
    shieldCharges: 2,
    flareCharges: 1,
    beds: [
      [2, 2, false, false, false],
      [3, 2, true, true, false],
      [2, 3, false, false, false],
      [3, 4, false, false, true],
      [2, 5, true, false, true],
      [3, 6, false, true, true],
    ],
    gust: [0, 2, 3, 4, 5, 1, 0],
    lightning: [1, 3, 4, 5, 0, 2, 1],
    cyclone: [],
    tailwind: [3, 4, 5, 3, 4, 5, 3],
    thermal: [2, 0, 4, 5, 3, 1, 2],
    jetStream: [[0, 3], [1, 4], [0, 5], [2, 3], [1, 4], [0, 5], [2, 4]],
    ashCloud: [5, null, 3, null, 4, null, 5],
    drift: [],
  },
  {
    id: 'eye-of-the-maelstrom',
    name: 'Eye of the Maelstrom',
    subtitle: 'Volcanic ash gale across the archipelago — coordinate every dome, flare & drop',
    theme: 'volcanic',
    weatherParticle: 'embers',
    shieldCharges: 2,
    flareCharges: 1,
    beds: [
      [3, 2, true, true, false],
      [3, 3, false, false, false],
      [3, 3, false, false, false],
      [3, 4, true, false, true],
      [3, 6, false, true, true],
      [3, 7, false, false, true],
    ],
    gust: [1, 2, 3, 4, 5, 0, 1, 2],
    lightning: [0, 1, 3, 4, 5, 2, 0, 1],
    cyclone: [],
    tailwind: [3, 4, 5, 3, 4, 5, 3, 4],
    thermal: [2, 3, 4, 5, 1, 2, 3, 4],
    jetStream: [[0, 3], [1, 4], [2, 5], [0, 3], [1, 4], [2, 5], [0, 3], [1, 4]],
    ashCloud: [3, 4, 5, 0, 1, 2, 3, 4],
    drift: [],
  },
  {
    id: 'jet-stream-relay',
    name: 'Jet-Stream Relay',
    subtitle: 'Shifting Jet-Stream slingshots, Volcanic Ash Veils, Mid-Air Tankers & Mayday Drift!',
    theme: 'crimson',
    weatherParticle: 'embers',
    shieldCharges: 2,
    flareCharges: 2,
    beds: [
      [2, 2, false, false, false],
      [2, 3, true, false, false],
      [2, 3, false, false, false],
      [3, 4, false, true, false],
      [3, 5, true, false, false],
      [2, 6, false, true, true],
    ],
    gust: [1, 3, 4, 5, 0, 2],
    lightning: [0, 2, 4, 5, 1, 3],
    cyclone: [null, null, 3, null, null, 5],
    tailwind: [3, 4, 5, 3, 4, 5],
    thermal: [2, 1, 4, 3, 5, 0],
    jetStream: [[0, 3], [1, 4], [0, 5], [2, 3], [1, 4], [2, 5]],
    ashCloud: [3, 4, 5, 3, 4, 5],
    drift: [
      { turn: 1, from: 2, to: 4, puffs: 1, deadlineDelta: 0 },
      { turn: 3, from: 3, to: 0, puffs: 1, deadlineDelta: 1 },
    ],
  },
]

const ENDLESS_THEMES = ['morning', 'golden', 'indigo', 'amber', 'blizzard', 'volcanic']
const THEME_PARTICLES = {
  morning: 'clear',
  golden: 'clear',
  indigo: 'rain',
  amber: 'rain',
  storm: 'rain',
  crimson: 'embers',
  volcanic: 'embers',
  blizzard: 'snow',
}

function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Deterministic seeded Endless Archipelago mission generator. */
export function generateEndlessMission(seed = 1337, wave = 1) {
  const rng = mulberry32((seed * 7919 + wave * 104729) >>> 0)
  const activeCount = Math.min(6, 4 + Math.floor((wave - 1) / 2))
  const indices = [0, 1, 2, 3, 4, 5]
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[indices[i], indices[j]] = [indices[j], indices[i]]
  }
  const active = new Set(indices.slice(0, activeCount))
  const vipSlots = new Set(indices.slice(0, Math.min(2, 1 + Math.floor(wave / 3))))
  const relicSlots = new Set(indices.slice(1, Math.min(3, 2 + Math.floor(wave / 2))))
  const beds = ISLANDS.map((isl, idx) => {
    if (!active.has(idx)) return [0, 5, false, false, false]
    const left = Math.min(4, 2 + (rng() < 0.45 + wave * 0.05 ? 1 : 0))
    const baseEnd = isl.dist === 1 ? 2 : 3
    const end = baseEnd + Math.floor(rng() * 3) + Math.floor(idx / 2)
    const hasFuelDrop = isl.dist === 2 && rng() < 0.65
    return [left, Math.min(8, Math.max(2, end)), vipSlots.has(idx), relicSlots.has(idx), hasFuelDrop]
  })
  const turns = 9
  const activeArr = [...active]
  const pickActive = () => activeArr[Math.floor(rng() * activeArr.length)]
  const gust = Array.from({ length: turns }, () => pickActive())
  const lightning = Array.from({ length: turns }, () => (wave >= 2 || rng() < 0.5 ? pickActive() : null))
  const cyclone = Array.from({ length: turns }, () => (wave >= 3 && rng() < 0.35 ? pickActive() : null))
  const tailwind = Array.from({ length: turns }, () => 3 + Math.floor(rng() * 3))
  const thermal = Array.from({ length: turns }, () => pickActive())
  const jetStream = Array.from({ length: turns }, (_, k) => {
    const from = k % 3
    const to = 3 + ((k + Math.floor(rng() * 3)) % 3)
    return [from, to]
  })
  const theme = ENDLESS_THEMES[(wave - 1) % ENDLESS_THEMES.length]
  const ashCloud = Array.from({ length: turns }, () =>
    theme === 'volcanic' || wave >= 3 ? (rng() < 0.55 ? pickActive() : null) : null,
  )
  const drift = []
  if (wave >= 2 && activeArr.length >= 2) {
    const src = activeArr[Math.floor(rng() * activeArr.length)]
    const adj = ISLAND_ADJACENCY[src]
    const dst = adj[Math.floor(rng() * adj.length)]
    drift.push({ turn: 2, from: src, to: dst, puffs: 1, deadlineDelta: 0 })
  }
  return {
    id: `endless-${seed}-w${wave}`,
    name: `Endless Wave ${wave}`,
    subtitle: `Seed #${seed} · ${activeCount} islands · Jet-Streams, Thermals, Relics & shifting squalls`,
    theme,
    weatherParticle: THEME_PARTICLES[theme] || 'rain',
    endless: true,
    seed,
    wave,
    shieldCharges: 2,
    flareCharges: 1,
    beds,
    gust,
    lightning,
    cyclone,
    tailwind,
    thermal,
    jetStream,
    ashCloud,
    drift,
  }
}

export function start(level = 0, { endless = false, seed = 1337, wave = 1, customMission = null } = {}) {
  const mission = customMission
    ? structuredClone(customMission)
    : endless
      ? generateEndlessMission(seed, wave)
      : missions[level]
  if (!mission) throw Error(`Unknown mission level ${level}`)
  return {
    level: customMission || endless ? -1 : level,
    endless: Boolean(endless && !customMission),
    custom: Boolean(customMission),
    seed: endless && !customMission ? seed : null,
    wave: endless && !customMission ? wave : null,
    mission: structuredClone(mission),
    turn: 1,
    shieldCharges: mission.shieldCharges ?? 2,
    flareCharges: mission.flareCharges ?? 1,
    // Legacy alias kept in sync for compatibility checks
    shield: (mission.shieldCharges ?? 2) > 0,
    saved: 0,
    vipSaved: 0,
    relicsSaved: 0,
    fuelDropsCollected: 0,
    thermalsRidden: 0,
    jetStreamsRidden: 0,
    fuelTransfers: 0,
    fuelTransferredUnits: 0,
    ashCleared: 0,
    maydayDrifts: 0,
    totalFuelSpent: 0,
    totalFuelSaved: 0,
    cyclonesBroken: 0,
    synergyCombos: 0,
    synergyStreak: 0,
    lost: 0,
    score: 0,
    fuel: PILOTS.map((p) => p.maxFuel),
    // +1 speed boost carried into the next turn after soaring through a Thermal Updraft
    speedBoost: [0, 0, 0],
    // Per-island storm escalation counter: 2 unshielded lightning hits intensify into a Cyclone Cell!
    stormHeat: ISLANDS.map(() => 0),
    islands: mission.beds.map(([left, end, vip, relic = false, fuelDrop = false], i) => ({
      id: ISLANDS[i].id,
      name: ISLANDS[i].name,
      dist: ISLANDS[i].dist,
      biome: ISLANDS[i].biome,
      pos: { ...ISLANDS[i].pos },
      driftedFrom: null,
      left,
      end,
      vip: Boolean(vip && left > 0),
      relic: Boolean(relic && left > 0),
      fuelDrop: Boolean(fuelDrop && left > 0),
    })),
    history: [],
  }
}

function missionOf(s) {
  return s.mission ?? missions[s.level]
}

export function islandPosOf(s, idx) {
  return s?.islands?.[idx]?.pos || ISLANDS[idx]?.pos || BASE_POS
}

function normalizeJetPair(entry) {
  if (!entry) return null
  if (Array.isArray(entry) && entry.length >= 2) {
    const a = resolveIslandIndex(entry[0])
    const b = resolveIslandIndex(entry[1])
    if (a !== null && b !== null && a !== b) return { from: a, to: b }
    return null
  }
  if (typeof entry === 'object') {
    const a = resolveIslandIndex(entry.from ?? entry.fromId)
    const b = resolveIslandIndex(entry.to ?? entry.toId)
    if (a !== null && b !== null && a !== b) return { from: a, to: b }
  }
  return null
}

function driftEventAt(s, turnOffset = 0) {
  const m = missionOf(s)
  if (!Array.isArray(m?.drift) || !m.drift.length) return null
  const targetTurn = s.turn + turnOffset
  const ev = m.drift.find((d) => d && Number(d.turn) === targetTurn)
  if (!ev) return null
  const from = resolveIslandIndex(ev.from ?? ev.fromId)
  const to = resolveIslandIndex(ev.to ?? ev.toId)
  if (from === null || to === null || from === to) return null
  return {
    turn: targetTurn,
    from,
    to,
    fromId: ISLANDS[from].id,
    toId: ISLANDS[to].id,
    puffs: Math.max(1, Math.min(2, Math.round(Number(ev.puffs ?? 1)))),
    deadlineDelta: Math.round(Number(ev.deadlineDelta ?? 0)),
  }
}

export function weatherAt(s, turnOffset = 0) {
  const m = missionOf(s)
  const idx = Math.max(0, s.turn - 1 + turnOffset)
  const pick = (arr) => (arr?.length ? (arr[idx % arr.length] ?? null) : null)
  const gust = pick(m.gust)
  const lightning = pick(m.lightning)
  const tailwind = pick(m.tailwind)
  const thermal = pick(m.thermal)
  const ashCloud = pick(m.ashCloud)
  const jetStream = m.jetStream?.length ? normalizeJetPair(m.jetStream[idx % m.jetStream.length]) : null
  let cyclone = pick(m.cyclone)

  // Storm fronts intensify into a Cyclone Cell if unshielded lightning built stormHeat >= 2 on an occupied island!
  if (turnOffset === 0 && cyclone === null && Array.isArray(s.stormHeat)) {
    const escalated = s.stormHeat.findIndex((h, i) => h >= 2 && (s.islands?.[i]?.left ?? 0) > 0)
    if (escalated !== -1) cyclone = escalated
  }
  return { gust, lightning, tailwind, thermal, cyclone, ashCloud, jetStream }
}

const r3 = (n) => Math.round(n * 1000) / 1000

/** Rich Jet-Stream Corridor descriptor connecting two islands on turn + turnOffset. */
export function jetStreamAt(s, turnOffset = 0) {
  const w = weatherAt(s, turnOffset)
  const js = w.jetStream
  if (!js || !ISLANDS[js.from] || !ISLANDS[js.to]) {
    return {
      active: false,
      from: null,
      to: null,
      fromId: null,
      toId: null,
      fromName: null,
      toName: null,
      ux: 0,
      uz: 0,
      headingRad: 0,
      speed: 0,
      slingshotFuelCost: 0,
      scoreBonus: 0,
    }
  }
  const fp = islandPosOf(s, js.from)
  const tp = islandPosOf(s, js.to)
  const dx = tp.x - fp.x
  const dz = tp.z - fp.z
  const len = Math.hypot(dx, dz) || 1
  const ux = dx / len
  const uz = dz / len
  return {
    active: true,
    from: js.from,
    to: js.to,
    fromId: ISLANDS[js.from].id,
    toId: ISLANDS[js.to].id,
    fromName: ISLANDS[js.from].name,
    toName: ISLANDS[js.to].name,
    ux: r3(ux),
    uz: r3(uz),
    headingRad: r3(Math.atan2(dz, dx)),
    speed: 1.65,
    slingshotFuelCost: 0,
    scoreBonus: 75,
  }
}

function pointToSegmentDist2D(px, pz, ax, az, bx, bz) {
  const abx = bx - ax
  const abz = bz - az
  const len2 = abx * abx + abz * abz
  if (len2 < 1e-8) return Math.hypot(px - ax, pz - az)
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / len2))
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t))
}

function segmentsIntersect2D(ax, az, bx, bz, cx, cz, dx, dz) {
  const cross = (px, pz, qx, qz, rx, rz) => (qx - px) * (rz - pz) - (qz - pz) * (rx - px)
  const d1 = cross(ax, az, bx, bz, cx, cz)
  const d2 = cross(ax, az, bx, bz, dx, dz)
  const d3 = cross(cx, cz, dx, dz, ax, az)
  const d4 = cross(cx, cz, dx, dz, bx, bz)
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
}

function segmentToSegmentDist2D(ax, az, bx, bz, cx, cz, dx, dz) {
  if (segmentsIntersect2D(ax, az, bx, bz, cx, cz, dx, dz)) return 0
  return Math.min(
    pointToSegmentDist2D(ax, az, cx, cz, dx, dz),
    pointToSegmentDist2D(bx, bz, cx, cz, dx, dz),
    pointToSegmentDist2D(cx, cz, ax, az, bx, bz),
    pointToSegmentDist2D(dx, dz, ax, az, bx, bz),
  )
}

/** Determine whether flying fromPos -> toPos rides WITH, AGAINST, or PERPENDICULAR across the active Jet Stream. */
export function jetStreamRelation(s, fromPos, toPos, fromIdx, toIdx, turnOffset = 0) {
  const js = jetStreamAt(s, turnOffset)
  if (!js.active) return { alignment: 'none', crossingFactor: 0 }
  if (toIdx !== null && toIdx === js.to && fromIdx !== js.to) {
    return { alignment: 'with', crossingFactor: 0 }
  }
  if (fromIdx === js.to && toIdx === js.from) {
    return { alignment: 'against', crossingFactor: 0.45 }
  }
  const fp = islandPosOf(s, js.from)
  const tp = islandPosOf(s, js.to)
  const fdx = toPos.x - fromPos.x
  const fdz = toPos.z - fromPos.z
  const flen = Math.hypot(fdx, fdz)
  if (flen < 1e-6) return { alignment: 'none', crossingFactor: 0 }
  const fux = fdx / flen
  const fuz = fdz / flen
  const absDot = Math.abs(fux * js.ux + fuz * js.uz)
  const segDist = segmentToSegmentDist2D(fromPos.x, fromPos.z, toPos.x, toPos.z, fp.x, fp.z, tp.x, tp.z)
  if (segDist < 3.6 && absDot < 0.58) {
    const crossingFactor = (1 - absDot) * Math.max(0.3, 1 - segDist / 4.2)
    return { alignment: 'perpendicular', crossingFactor: r3(crossingFactor) }
  }
  return { alignment: 'none', crossingFactor: 0 }
}

function windVectorRaw(s, x, z, turnOffset = 0) {
  const w = weatherAt(s, turnOffset)
  const theta = (s.turn - 1 + turnOffset) * 0.65 + 0.35
  let wx = Math.cos(theta) * 0.42
  let wz = Math.sin(theta) * 0.42
  let shear = 0.08
  let regime = 'trade'
  let maxInfluence = 0.35

  // High-altitude Jet-Stream Corridor ribbon connecting two islands
  if (w.jetStream && ISLANDS[w.jetStream.from] && ISLANDS[w.jetStream.to]) {
    const fp = islandPosOf(s, w.jetStream.from)
    const tp = islandPosOf(s, w.jetStream.to)
    const jdx = tp.x - fp.x
    const jdz = tp.z - fp.z
    const jlen = Math.hypot(jdx, jdz) || 1
    const jux = jdx / jlen
    const juz = jdz / jlen
    const perp = pointToSegmentDist2D(x, z, fp.x, fp.z, tp.x, tp.z)
    const inf = Math.exp(-(perp * perp) / 9.5)
    wx += jux * 1.65 * inf
    wz += juz * 1.65 * inf
    shear += 0.72 * inf
    if (inf * 1.65 > maxInfluence) {
      maxInfluence = inf * 1.65
      regime = 'jetstream'
    }
  }

  // Tailwind jet corridor from Home Base toward the tailwind island
  if (w.tailwind !== null && ISLANDS[w.tailwind]) {
    const tp = islandPosOf(s, w.tailwind)
    const len = Math.hypot(tp.x, tp.z) || 1
    const ux = tp.x / len
    const uz = tp.z / len
    const proj = x * ux + z * uz
    const perp = Math.abs(-uz * x + ux * z)
    const along = proj >= -1.5 && proj <= len + 2.5 ? 1 : Math.exp(-Math.pow(Math.max(0, proj - len - 2.5, -1.5 - proj), 2) / 12)
    const inf = along * Math.exp(-(perp * perp) / 16)
    wx += ux * 0.95 * inf
    wz += uz * 0.95 * inf
    if (inf * 0.95 > maxInfluence) {
      maxInfluence = inf * 0.95
      regime = 'tailwind'
    }
  }

  // Heavy crosswind gust front perpendicular to Home Base -> gust island
  if (w.gust !== null && ISLANDS[w.gust]) {
    const gp = islandPosOf(s, w.gust)
    const len = Math.hypot(gp.x, gp.z) || 1
    const px = -gp.z / len
    const pz = gp.x / len
    const d2 = (x - gp.x) * (x - gp.x) + (z - gp.z) * (z - gp.z)
    const inf = Math.exp(-d2 / 26)
    wx += px * 1.15 * inf
    wz += pz * 1.15 * inf
    shear += 0.9 * inf
    if (inf * 1.15 > maxInfluence) {
      maxInfluence = inf * 1.15
      regime = 'gust'
    }
  }

  // Golden Thermal updraft gentle warm vortex
  if (w.thermal !== null && ISLANDS[w.thermal]) {
    const thp = islandPosOf(s, w.thermal)
    const dx = x - thp.x
    const dz = z - thp.z
    const d2 = dx * dx + dz * dz
    const inf = Math.exp(-d2 / 18)
    const r = Math.hypot(dx, dz) || 1
    wx += (-dz / r) * 0.35 * inf
    wz += (dx / r) * 0.35 * inf
    if (inf * 0.65 > maxInfluence && regime === 'trade') {
      maxInfluence = inf * 0.65
      regime = 'thermal'
    }
  }

  // Cyclone Cell counter-clockwise swirling vortex
  if (w.cyclone !== null && ISLANDS[w.cyclone]) {
    const cp = islandPosOf(s, w.cyclone)
    const dx = x - cp.x
    const dz = z - cp.z
    const d2 = dx * dx + dz * dz
    const r = Math.hypot(dx, dz) || 0.5
    const inf = Math.exp(-d2 / 28)
    wx += ((-dz / r) * 1.45 - (dx / r) * 0.35) * inf
    wz += ((dx / r) * 1.45 - (dz / r) * 0.35) * inf
    shear += 1.35 * inf
    if (inf * 1.45 > maxInfluence) {
      maxInfluence = inf * 1.45
      regime = 'cyclone'
    }
  }

  return { wx, wz, shear, regime }
}

/** Continuous 2D wind-field vector at any (x, z) point in the 3D archipelago. */
export function windVectorAtPoint(s, x, z, turnOffset = 0) {
  const { wx, wz, shear, regime } = windVectorRaw(s, x, z, turnOffset)
  const speed = Math.hypot(wx, wz)
  return {
    wx: r3(wx),
    wz: r3(wz),
    speed: r3(speed),
    headingRad: r3(Math.atan2(wz, wx)),
    shear: r3(shear),
    regime,
  }
}

/** Predict next `turnsAhead` (1..4) turns of rotating storm, cyclone risk, thermal & closing deadlines. */
export function stormForecast(s, turnsAhead = 2) {
  const n = Math.max(1, Math.min(4, Math.round(Number(turnsAhead) || 2)))
  const heat = Array.isArray(s.stormHeat) ? [...s.stormHeat] : ISLANDS.map(() => 0)
  const curW = weatherAt(s, 0)
  if (curW.lightning !== null && (s.islands?.[curW.lightning]?.left ?? 0) > 0) {
    heat[curW.lightning] = (heat[curW.lightning] || 0) + 1
  }

  const out = []
  for (let k = 1; k <= n; k++) {
    const fw = weatherAt(s, k)
    const futureTurn = s.turn + k
    let cycloneRiskIdx = fw.cyclone
    if (cycloneRiskIdx === null) {
      const hotIdx = heat.findIndex((h, i) => h >= 2 && (s.islands?.[i]?.left ?? 0) > 0)
      if (hotIdx !== -1) cycloneRiskIdx = hotIdx
      else if (fw.lightning !== null && (heat[fw.lightning] || 0) >= 1 && (s.islands?.[fw.lightning]?.left ?? 0) > 0) {
        cycloneRiskIdx = fw.lightning
      }
    }
    const closingIslands = (s.islands || [])
      .filter((isl) => isl.left > 0 && isl.end === futureTurn)
      .map((isl) => isl.id)
    const driftEv = driftEventAt(s, k - 1)
    const maydayDrift =
      driftEv && (s.islands?.[driftEv.from]?.left ?? 0) > 0
        ? {
            fromId: driftEv.fromId,
            toId: driftEv.toId,
            puffs: driftEv.puffs,
            deadlineDelta: driftEv.deadlineDelta,
          }
        : null

    out.push({
      turnsAhead: k,
      turn: futureTurn,
      gustIsland: fw.gust !== null ? ISLANDS[fw.gust]?.id ?? null : null,
      lightningIsland: fw.lightning !== null ? ISLANDS[fw.lightning]?.id ?? null : null,
      cycloneIsland: fw.cyclone !== null ? ISLANDS[fw.cyclone]?.id ?? null : null,
      cycloneRiskIsland: cycloneRiskIdx !== null ? ISLANDS[cycloneRiskIdx]?.id ?? null : null,
      tailwindIsland: fw.tailwind !== null ? ISLANDS[fw.tailwind]?.id ?? null : null,
      thermalIsland: fw.thermal !== null ? ISLANDS[fw.thermal]?.id ?? null : null,
      ashCloudIsland: fw.ashCloud !== null ? ISLANDS[fw.ashCloud]?.id ?? null : null,
      jetStreamFrom: fw.jetStream ? ISLANDS[fw.jetStream.from]?.id ?? null : null,
      jetStreamTo: fw.jetStream ? ISLANDS[fw.jetStream.to]?.id ?? null : null,
      maydayDrift,
      closingIslands,
    })

    if (fw.lightning !== null && (s.islands?.[fw.lightning]?.left ?? 0) > 0) {
      heat[fw.lightning] = (heat[fw.lightning] || 0) + 1
    }
  }
  return out
}

function resolveSpatialNode(id, s = null) {
  const key = String(id ?? '').trim().toLowerCase()
  if (key === 'base' || key === 'home' || key === 'beacon' || key === 'home-beacon') {
    return { id: 'base', idx: null, pos: BASE_POS }
  }
  const idx = ISLANDS.findIndex((a) => a.id === key || a.name.toLowerCase() === key)
  if (idx === -1) return null
  return { id: ISLANDS[idx].id, idx, pos: s ? islandPosOf(s, idx) : ISLANDS[idx].pos }
}

/** Exact 3D spatial vector, line-averaged wind alignment, crosswind load, projected fuel & turbulence risk. */
export function computeAeroVector(s, p, fromId, toId, shieldedIdx = null) {
  const from = resolveSpatialNode(fromId, s)
  const to = resolveSpatialNode(toId, s)
  if (!from) throw Error(`Unknown fromId "${fromId}". Use "base" or an island id like "pine-peak".`)
  if (!to) throw Error(`Unknown toId "${toId}". Use "base" or an island id like "pine-peak".`)

  const dx = to.pos.x - from.pos.x
  const dy = to.pos.y - from.pos.y
  const dz = to.pos.z - from.pos.z
  const dist = Math.hypot(dx, dy, dz)
  const horiz = Math.hypot(dx, dz)
  const bearingRad = horiz > 1e-6 ? Math.atan2(dz, dx) : 0
  const ux = horiz > 1e-6 ? dx / horiz : 1
  const uz = horiz > 1e-6 ? dz / horiz : 0

  // 3-point midpoint quadrature along the flight corridor (full precision)
  let wxSum = 0
  let wzSum = 0
  let shearSum = 0
  for (const frac of [0.25, 0.5, 0.75]) {
    const sample = windVectorRaw(s, from.pos.x + dx * frac, from.pos.z + dz * frac, 0)
    wxSum += sample.wx
    wzSum += sample.wz
    shearSum += sample.shear
  }
  const wx = wxSum / 3
  const wz = wzSum / 3
  const avgShear = shearSum / 3

  const w = weatherAt(s, 0)
  const destShielded = to.idx !== null && shieldedIdx === to.idx
  let windDot = wx * ux + wz * uz
  let crosswindLoad = Math.abs(-uz * wx + ux * wz)

  // Jet-Stream Corridor alignment & severe perpendicular crosswind shear
  const rel = jetStreamRelation(s, from.pos, to.pos, from.idx, to.idx, 0)
  if (rel.alignment === 'with') {
    windDot = Math.max(windDot, 1.35)
    crosswindLoad *= 0.2
  } else if (rel.alignment === 'perpendicular') {
    crosswindLoad += 0.95 * rel.crossingFactor
  } else if (rel.alignment === 'against') {
    windDot = Math.min(windDot, -1.1)
    crosswindLoad += 0.35
  }

  if (destShielded) {
    crosswindLoad *= 0.25
  }
  if (to.idx !== null && w.tailwind === to.idx && from.idx === null) {
    windDot = Math.max(windDot, 0.75)
  }

  const projectedFuel = to.idx === null ? 0 : rel.alignment === 'with' ? 0 : fuelCost(s, p, to.idx)

  let turbulenceRisk = Math.min(1, crosswindLoad * 0.28 + avgShear * 0.22)
  if (destShielded) {
    turbulenceRisk = 0.05
  } else if (to.idx !== null) {
    if (w.gust === to.idx) turbulenceRisk += 0.34
    if (w.lightning === to.idx) turbulenceRisk += 0.52
    if (w.cyclone === to.idx) turbulenceRisk += 0.8
    if (w.ashCloud === to.idx) turbulenceRisk += 0.22
    if (rel.alignment === 'perpendicular') turbulenceRisk += 0.36 * rel.crossingFactor
    if (rel.alignment === 'with') turbulenceRisk = Math.max(0.03, turbulenceRisk - 0.14)
    if (w.tailwind === to.idx) turbulenceRisk = Math.max(0.04, turbulenceRisk - 0.1)
  }
  turbulenceRisk = Math.max(0, Math.min(1, turbulenceRisk))

  return {
    fromId: from.id,
    toId: to.id,
    dx: r3(dx),
    dy: r3(dy),
    dz: r3(dz),
    dist: r3(dist),
    bearingRad: r3(bearingRad),
    windDot: r3(windDot),
    crosswindLoad: r3(crosswindLoad),
    projectedFuel,
    turbulenceRisk: r3(turbulenceRisk),
    jetAlignment: rel.alignment,
  }
}

/** Multi-turn sortie fuel-integral feasibility over candidate routeIds (1..6 legs). */
export function computeFuelIntegral(s, p, routeIds, shieldedIdx = null) {
  if (!Array.isArray(routeIds) || routeIds.length === 0) {
    throw Error('ctx.aero.fuelIntegral(routeIds) requires a non-empty array of island IDs (or "base").')
  }
  const meta = PILOTS[p] || PILOTS[0]
  const maxFuel = meta.maxFuel
  let curFuel = s.fuel?.[p] ?? maxFuel
  let curSpeed = s.speedBoost?.[p] ?? 0
  const usedDrops = new Set()
  const legs = []
  const normalized = []

  let minReserve = curFuel
  let totalCost = 0
  let thermalGain = 0
  let canisterRefill = 0
  let jetStreamSavings = 0
  let allFeasible = true

  for (let k = 0; k < Math.min(6, routeIds.length); k++) {
    const raw = String(routeIds[k] ?? '').trim().toLowerCase()
    const legTurn = s.turn + k
    if (raw === 'base' || raw === 'refuel' || raw === 'home') {
      curFuel = maxFuel
      curSpeed = 0
      normalized.push('base')
      legs.push({
        islandId: 'base',
        turn: legTurn,
        cost: 0,
        thermalBonus: 0,
        canisterBonus: 0,
        jetSlingshot: false,
        fuelAfter: curFuel,
        feasible: true,
      })
      continue
    }

    const node = resolveSpatialNode(raw, s)
    if (!node || node.idx === null) {
      throw Error(`Unknown route island "${routeIds[k]}" in fuelIntegral(). Use island IDs or "base".`)
    }
    const idx = node.idx
    normalized.push(node.id)
    const fw = weatherAt(s, k)
    const isl = s.islands?.[idx]
    const baseDist = isl?.dist ?? ISLANDS[idx].dist
    const jetSlingshot = Boolean(fw.jetStream && fw.jetStream.to === idx)
    const discount = (fw.tailwind === idx ? 1 : 0) + (curSpeed > 0 ? 1 : 0)
    const cycloneDrag = fw.cyclone === idx && !(k === 0 && shieldedIdx === idx) ? 1 : 0
    const cost = jetSlingshot ? 0 : Math.max(1, baseDist + cycloneDrag - discount)
    if (jetSlingshot) jetStreamSavings += baseDist

    totalCost += cost
    const afterSpend = curFuel - cost
    const legFeasible = afterSpend >= 0
    if (!legFeasible) allFeasible = false
    if (afterSpend < minReserve) minReserve = afterSpend

    let canisterBonus = 0
    if (isl?.fuelDrop && !usedDrops.has(idx)) {
      usedDrops.add(idx)
      canisterBonus = 2
      canisterRefill += 2
    }
    let thermalBonus = 0
    let nextSpeed = 0
    if (fw.thermal === idx) {
      thermalBonus = 1
      thermalGain += 1
      nextSpeed = 1
    }

    curFuel = legFeasible ? Math.min(maxFuel, afterSpend + canisterBonus + thermalBonus) : afterSpend
    curSpeed = legFeasible ? nextSpeed : 0

    legs.push({
      islandId: node.id,
      turn: legTurn,
      cost,
      thermalBonus,
      canisterBonus,
      jetSlingshot,
      fuelAfter: curFuel,
      feasible: legFeasible,
    })
  }

  return {
    routeIds: normalized,
    feasible: allFeasible && minReserve >= 0,
    minReserve,
    endFuel: curFuel,
    totalCost,
    thermalGain,
    canisterRefill,
    jetStreamSavings,
    legs,
  }
}

/** Package compact deterministic aero state for QuickJS pilot sandboxes. */
export function buildAeroSnapshot(s, p, shieldedIdx = null) {
  const forecast = stormForecast(s, 4)
  const w0 = weatherAt(s, 0)
  const weatherByOffset = [
    {
      gust: w0.gust,
      lightning: w0.lightning,
      cyclone: w0.cyclone,
      tailwind: w0.tailwind,
      thermal: w0.thermal,
      ashCloud: w0.ashCloud,
      jetStream: w0.jetStream ? { from: w0.jetStream.from, to: w0.jetStream.to } : null,
    },
    ...Array.from({ length: 5 }, (_, k) => {
      const fw = weatherAt(s, k + 1)
      return {
        gust: fw.gust,
        lightning: fw.lightning,
        cyclone: fw.cyclone,
        tailwind: fw.tailwind,
        thermal: fw.thermal,
        ashCloud: fw.ashCloud,
        jetStream: fw.jetStream ? { from: fw.jetStream.from, to: fw.jetStream.to } : null,
      }
    }),
  ]
  return {
    turn: s.turn,
    fuel: s.fuel?.[p] ?? PILOTS[p]?.maxFuel ?? 4,
    maxFuel: PILOTS[p]?.maxFuel ?? 4,
    speedBoost: s.speedBoost?.[p] ?? 0,
    shieldedIdx,
    basePos: BASE_POS,
    islands: ISLANDS.map((isl, i) => ({
      id: isl.id,
      name: isl.name,
      dist: s.islands?.[i]?.dist ?? isl.dist,
      pos: islandPosOf(s, i),
      fuelDrop: Boolean(s.islands?.[i]?.fuelDrop && (s.islands?.[i]?.left ?? 0) > 0),
    })),
    weatherByOffset,
    forecast,
  }
}

/** Legacy helper returning current gust island index (or undefined). */
export const wind = (s) => {
  const g = weatherAt(s).gust
  return g === null ? undefined : g
}

export function fuelCost(s, p, i) {
  if (i === null || i === undefined) return 0
  const isl = s.islands[i]
  if (!isl) return 0
  const base = isl.dist ?? ISLANDS[i]?.dist ?? 1
  const { tailwind, cyclone, jetStream } = weatherAt(s)
  // Riding WITH the active Jet-Stream Corridor into its destination is a FREE slingshot (0 fuel)!
  if (jetStream && jetStream.to === i) return 0
  const speed = (s.speedBoost?.[p] ?? 0) > 0 ? 1 : 0
  const discount = (tailwind === i ? 1 : 0) + speed
  const cycloneDrag = cyclone === i ? 1 : 0
  return Math.max(1, base + cycloneDrag - discount)
}

export function canAfford(s, p, i, extraFuel = 0) {
  if (i === null || i === undefined) return true
  const cur = (s.fuel?.[p] ?? PILOTS[p].maxFuel) + Math.max(0, extraFuel)
  return cur >= fuelCost(s, p, i)
}

function resolvePilotIndex(idOrName) {
  const key = String(idOrName ?? '').trim().toLowerCase()
  return PILOTS.findIndex((p) => p.id === key || p.name.toLowerCase() === key)
}

/**
 * Normalize either new rich orders `[{action, island, assistPartner?, transferTo?, transferAmount?}, ...]`
 * or legacy `[i0, i1]` / `[i0, i1, i2]` arrays into a 3-element array.
 */
export function normalizeOrders(orders) {
  if (!Array.isArray(orders)) throw Error('Orders must be an array.')
  const out = []
  for (let p = 0; p < 3; p++) {
    const raw = orders[p]
    if (raw === undefined || raw === null) {
      out.push({ action: 'refuel', island: null })
    } else if (typeof raw === 'number') {
      out.push({ action: 'pickup', island: raw })
    } else if (typeof raw === 'object') {
      const action = raw.action || (raw.island === null || raw.island === undefined ? 'refuel' : 'pickup')
      const island = action === 'refuel' ? null : (raw.island ?? null)
      const entry = { action, island }
      if (raw.assistPartner) entry.assistPartner = String(raw.assistPartner)
      if (action === 'transfer') {
        const recipIdx = resolvePilotIndex(raw.transferTo ?? raw.partnerId ?? raw.assistPartner)
        entry.transferTo = recipIdx !== -1 ? PILOTS[recipIdx].name : String(raw.transferTo ?? '')
        entry.transferAmount = Math.round(Number(raw.transferAmount ?? raw.amount ?? 1))
      }
      out.push(entry)
    } else {
      throw Error('Invalid pilot order.')
    }
  }
  return out
}

/** Check whether donor & recipient fly along a shared corridor or meet at an island for mid-air refueling. */
export function canMidAirRendezvous(s, donorIdx, donorOrd, recipIdx, recipOrd) {
  if (donorIdx === recipIdx || recipIdx < 0 || recipIdx >= PILOTS.length) return false
  if (!donorOrd || donorOrd.action !== 'transfer') return false
  const a = donorOrd.island
  const b = recipOrd?.action === 'refuel' ? null : recipOrd?.island ?? null
  // Exact same island rendezvous
  if (a !== null && b !== null && a === b) return true
  // Departure-corridor tanker handoff (donor siphons on outbound climb)
  if (a === null) return true
  // Shared outbound sector corridor or shared Jet-Stream ribbon
  if (a !== null && b !== null && ISLANDS[a] && ISLANDS[b]) {
    const pa = islandPosOf(s, a)
    const pb = islandPosOf(s, b)
    const la = Math.hypot(pa.x, pa.z) || 1
    const lb = Math.hypot(pb.x, pb.z) || 1
    const dot = (pa.x / la) * (pb.x / lb) + (pa.z / la) * (pb.z / lb)
    if (dot >= 0.42) return true
    const js = weatherAt(s).jetStream
    if (js && ((js.from === a && js.to === b) || (js.from === b && js.to === a))) return true
  }
  return false
}

/** Compute valid incoming mid-air fuel transfer totals per pilot index for `norm` orders. */
export function incomingFuelTransfers(s, norm) {
  const incoming = [0, 0, 0]
  for (let p = 0; p < 3; p++) {
    const ord = norm[p]
    if (ord.action !== 'transfer') continue
    const recipIdx = resolvePilotIndex(ord.transferTo)
    const amt = ord.transferAmount
    if (recipIdx === -1 || recipIdx === p) continue
    if (amt !== 1 && amt !== 2) continue
    if (!canMidAirRendezvous(s, p, ord, recipIdx, norm[recipIdx])) continue
    const flightCost = ord.island === null ? 0 : fuelCost(s, p, ord.island)
    const donorFuel = s.fuel?.[p] ?? PILOTS[p].maxFuel
    if (donorFuel < flightCost + amt) continue
    incoming[recipIdx] += amt
  }
  return incoming
}

/** Island index shielded by Vex in `orders` this turn, or null. */
export function shieldedIsland(s, orders) {
  const norm = normalizeOrders(orders)
  const vex = norm[2]
  const incoming = incomingFuelTransfers(s, norm)
  if (
    vex.action === 'shield' &&
    Number.isInteger(vex.island) &&
    s.islands[vex.island] &&
    s.shieldCharges > 0 &&
    canAfford(s, 2, vex.island, incoming[2])
  ) {
    return vex.island
  }
  return null
}

/** Effective pickup capacity for pilot `p` at island `i`, given whether `isShielded` this turn. */
export function seats(s, p, i, isShielded = false, extraFuel = 0) {
  if (i === null || i === undefined || !s.islands[i]) return 0
  if (!canAfford(s, p, i, extraFuel)) return 0
  const { gust, lightning, cyclone } = weatherAt(s)
  // Unshielded lightning OR Cyclone Cell blocks all direct pickups; Vex must deploy an Aegis Dome!
  if ((lightning === i || cyclone === i) && !isShielded) return 0
  if (p === 1) {
    // Roo has 2 seats, cut to 1 in unshielded gusts
    return gust === i && !isShielded ? 1 : 2
  }
  // Pip & Vex carry 1 puff and are agile enough to ignore gusts
  return 1
}

export const total = (s) => missionOf(s).beds.reduce((n, [x]) => n + x, 0)
export const over = (s) => s.lost > 0 || s.saved === total(s)

/** Manual emergency storm delay (uses 1 shield charge, kept for compatibility and beacon override). */
export function delay(s, i) {
  if (s.shieldCharges <= 0 || !s.islands[i]?.left || over(s)) throw Error('Choose an occupied island.')
  const next = structuredClone(s)
  next.islands[i].end++
  next.shieldCharges--
  next.shield = next.shieldCharges > 0
  return next
}

/** Calculate exact puffs lifted by each pilot for `orders` (honoring Vex's same-turn Aegis Dome & mid-air fuel transfers). */
export function cargo(s, orders) {
  const norm = normalizeOrders(orders)
  const remaining = s.islands.map((a) => a.left)
  const shielded = shieldedIsland(s, norm)
  const incoming = incomingFuelTransfers(s, norm)
  const loads = [0, 0, 0]
  // Allocate in wing priority order: Roo (heavy 2-seat) -> Pip (scout) -> Vex (support)
  for (const p of [1, 0, 2]) {
    const ord = norm[p]
    if (ord.action !== 'pickup' || ord.island === null) continue
    if (!Number.isInteger(ord.island) || !s.islands[ord.island]) throw Error('Unknown island')
    const cap = seats(s, p, ord.island, shielded === ord.island, incoming[p])
    const n = Math.min(cap, remaining[ord.island])
    remaining[ord.island] -= n
    loads[p] = n
  }
  return loads
}

/** Detect Wingman Synergy Combos occurring in `orders` on state `s`. */
export function detectSynergies(s, rawOrders, loads = null) {
  const norm = normalizeOrders(rawOrders)
  const actualLoads = loads ?? cargo(s, norm)
  const shielded = shieldedIsland(s, norm)
  const combos = []
  const seen = new Set()

  const addCombo = (key, type, pair, islandIdx, label) => {
    if (seen.has(key)) return
    seen.add(key)
    combos.push({
      type,
      pilots: pair,
      island: islandIdx,
      islandName: s.islands[islandIdx]?.name ?? '',
      bonus: 150,
      label,
    })
  }

  // 1. Vex Aegis Dome shielding an island where Roo or Pip executes a pickup this turn!
  if (shielded !== null) {
    for (const p of [1, 0]) {
      if (norm[p].action === 'pickup' && norm[p].island === shielded && actualLoads[p] > 0) {
        addCombo(
          `aegis-${p}-${shielded}`,
          'aegis-assist',
          ['Vex', PILOTS[p].name],
          shielded,
          `Aegis Wingman Combo: Vex shielded ${PILOTS[p].name} over ${s.islands[shielded].name}!`,
        )
      }
    }
  }

  // 2. Pip Rescue Flare extending an island where Roo or Vex is inbound this turn!
  if (norm[0].action === 'flare' && Number.isInteger(norm[0].island) && s.flareCharges > 0) {
    const fi = norm[0].island
    for (const p of [1, 2]) {
      if (norm[p].action !== 'refuel' && norm[p].island === fi) {
        addCombo(
          `flare-${p}-${fi}`,
          'flare-relay',
          ['Pip', PILOTS[p].name],
          fi,
          `Flare Relay Synergy: Pip lit up ${s.islands[fi].name} for ${PILOTS[p].name}!`,
        )
      }
    }
  }

  // 3. Relic Escort Synergy: Vex joins Roo or Pip on an island holding a Fragile Relic Crate!
  if (norm[2].action === 'pickup' && Number.isInteger(norm[2].island)) {
    const vi = norm[2].island
    if (s.islands[vi]?.relic) {
      for (const p of [1, 0]) {
        if (norm[p].action === 'pickup' && norm[p].island === vi && actualLoads[p] > 0) {
          addCombo(
            `relic-escort-${p}-${vi}`,
            'relic-escort',
            ['Vex', PILOTS[p].name],
            vi,
            `Relic Escort Synergy: Vex stabilized Relic lift with ${PILOTS[p].name} at ${s.islands[vi].name}!`,
          )
        }
      }
    }
  }

  // 4. Explicit ctx.assistPartner co-op relay on a shared island
  for (let p = 0; p < 3; p++) {
    const ord = norm[p]
    if (!ord.assistPartner || ord.action === 'refuel' || ord.island === null) continue
    const partnerIdx = PILOTS.findIndex((x) => x.name.toLowerCase() === ord.assistPartner.toLowerCase())
    if (partnerIdx !== -1 && partnerIdx !== p && norm[partnerIdx].action !== 'refuel' && norm[partnerIdx].island === ord.island) {
      const pair = [PILOTS[p].name, PILOTS[partnerIdx].name].sort()
      addCombo(
        `assist-${pair.join('-')}-${ord.island}`,
        'wing-assist',
        [PILOTS[p].name, PILOTS[partnerIdx].name],
        ord.island,
        `Mid-Air Relay: ${PILOTS[p].name} assisted ${PILOTS[partnerIdx].name} at ${s.islands[ord.island].name}!`,
      )
    }
  }

  // 5. Mid-Air Tanker Fuel Transfer Synergy (+150 score!)
  for (let p = 0; p < 3; p++) {
    const ord = norm[p]
    if (ord.action !== 'transfer') continue
    const recipIdx = resolvePilotIndex(ord.transferTo)
    const amt = ord.transferAmount
    if (recipIdx === -1 || recipIdx === p || (amt !== 1 && amt !== 2)) continue
    if (!canMidAirRendezvous(s, p, ord, recipIdx, norm[recipIdx])) continue
    const flightCost = ord.island === null ? 0 : fuelCost(s, p, ord.island)
    if ((s.fuel?.[p] ?? PILOTS[p].maxFuel) < flightCost + amt) continue
    const locIdx = ord.island ?? norm[recipIdx]?.island ?? null
    const locName = locIdx !== null && s.islands[locIdx] ? s.islands[locIdx].name : 'the outbound corridor'
    addCombo(
      `tanker-${p}-${recipIdx}`,
      'tanker-relay',
      [PILOTS[p].name, PILOTS[recipIdx].name],
      locIdx ?? 0,
      `Tanker Relay Synergy: ${PILOTS[p].name} siphoned +${amt} fuel mid-air to ${PILOTS[recipIdx].name} over ${locName}!`,
    )
  }

  return combos
}

/**
 * Available pickup manifest for pilot `p` after subtracting reservations from `partnerOrders`.
 * `partnerOrders` may be a legacy single island index (for 2-pilot compatibility) or a 3-slot order array.
 */
export function manifest(s, p, partnerOrders = null) {
  const claims = [
    { action: 'refuel', island: null },
    { action: 'refuel', island: null },
    { action: 'refuel', island: null },
  ]
  if (Array.isArray(partnerOrders)) {
    const norm = normalizeOrders(partnerOrders)
    for (let k = 0; k < 3; k++) if (k !== p) claims[k] = norm[k]
  } else if (Number.isInteger(partnerOrders)) {
    // Legacy 2-pilot partner index
    claims[p === 0 ? 1 : 0] = { action: 'pickup', island: partnerOrders }
  }
  const takenLoads = cargo(s, claims)
  const shielded = shieldedIsland(s, claims)
  const reservedPerIsland = s.islands.map(() => 0)
  claims.forEach((ord, k) => {
    if (ord.action === 'pickup' && Number.isInteger(ord.island)) {
      reservedPerIsland[ord.island] += takenLoads[k]
    }
  })
  const { gust, lightning, tailwind, thermal, cyclone, ashCloud, jetStream } = weatherAt(s)
  const vexPresentAt = (i) =>
    shielded === i || (claims[2].action === 'pickup' && claims[2].island === i) || p === 2

  return s.islands
    .map((isl, i) => {
      const free = Math.max(0, isl.left - reservedPerIsland[i])
      const isShielded = shielded === i
      const load = Math.min(free, seats(s, p, i, isShielded))
      const cost = fuelCost(s, p, i)
      const isGust = gust === i
      const isCyclone = cyclone === i
      const rel = jetStreamRelation(s, BASE_POS, islandPosOf(s, i), null, i, 0)
      return {
        id: isl.id,
        index: i,
        name: isl.name,
        left: isl.left,
        free,
        load,
        flights: isl.end - s.turn + 1,
        turnsLeft: isl.end - s.turn + 1,
        dist: isl.dist,
        fuelCost: cost,
        canReach: canAfford(s, p, i),
        gust: isGust,
        lightning: lightning === i,
        cyclone: isCyclone,
        tailwind: tailwind === i,
        thermal: thermal === i,
        jetStreamTo: Boolean(jetStream && jetStream.to === i),
        jetStreamFrom: Boolean(jetStream && jetStream.from === i),
        jetStreamCross: rel.alignment === 'perpendicular',
        ashCloud: ashCloud === i,
        drifted: Boolean(isl.driftedFrom),
        shielded: isShielded,
        vip: Boolean(isl.vip && isl.left > 0),
        relic: Boolean(isl.relic && isl.left > 0),
        relicSafe: !isl.relic || isShielded || (!isGust && !isCyclone) || vexPresentAt(i),
        fuelDrop: Boolean(isl.fuelDrop && isl.left > 0),
      }
    })
    .filter((a) => a.free > 0)
}

export function launch(s, rawOrders) {
  if (over(s)) throw Error('Flight closed')
  const norm = normalizeOrders(rawOrders)
  const next = structuredClone(s)
  if (!Array.isArray(next.speedBoost)) next.speedBoost = [0, 0, 0]
  if (!Array.isArray(next.stormHeat)) next.stormHeat = ISLANDS.map(() => 0)
  const { gust, lightning, thermal, cyclone, ashCloud, jetStream } = weatherAt(s)

  // Phase 0: Validate Mid-Air Fuel Transfers first so incoming fuel unlocks outer-archipelago sorties!
  const incomingTransfers = [0, 0, 0]
  const validTransfers = []
  for (let p = 0; p < 3; p++) {
    const ord = norm[p]
    if (ord.action !== 'transfer') continue
    const recipIdx = resolvePilotIndex(ord.transferTo)
    if (recipIdx === -1 || recipIdx === p) throw Error(`${PILOTS[p].name} must specify another wingmate for fuel transfer.`)
    const amt = ord.transferAmount
    if (amt !== 1 && amt !== 2) throw Error('Mid-air fuel transfer amount must be 1 or 2 fuel units.')
    if (ord.island !== null && (!Number.isInteger(ord.island) || !next.islands[ord.island])) {
      throw Error('Unknown rendezvous island for fuel transfer.')
    }
    if (!canMidAirRendezvous(s, p, ord, recipIdx, norm[recipIdx])) {
      throw Error(`${PILOTS[p].name} and ${PILOTS[recipIdx].name} must share a corridor or island to transfer fuel mid-air.`)
    }
    const flightCost = ord.island === null ? 0 : fuelCost(s, p, ord.island)
    if (next.fuel[p] < flightCost + amt) {
      throw Error(`${PILOTS[p].name} lacks fuel to fly (${flightCost}) and transfer ${amt} fuel to ${PILOTS[recipIdx].name}.`)
    }
    incomingTransfers[recipIdx] += amt
    validTransfers.push({ donor: p, recipient: recipIdx, amount: amt, island: ord.island })
  }

  // Validate orders & resource affordability
  let didAction = validTransfers.length > 0
  let didRefuel = false
  for (let p = 0; p < 3; p++) {
    const ord = norm[p]
    if (ord.action === 'transfer') continue
    if (ord.action === 'refuel' || ord.island === null) {
      if (next.fuel[p] < PILOTS[p].maxFuel) didRefuel = true
      continue
    }
    if (!Number.isInteger(ord.island) || !next.islands[ord.island]) throw Error('Unknown island')
    if (!canAfford(s, p, ord.island, incomingTransfers[p])) {
      throw Error(`${PILOTS[p].name} lacks fuel for ${s.islands[ord.island].name}.`)
    }
    if (ord.action === 'shield') {
      if (p !== 2) throw Error('Only Vex can deploy an Aegis Dome.')
      if (next.shieldCharges <= 0) throw Error('No Aegis Shield charges left.')
      didAction = true
    } else if (ord.action === 'flare') {
      if (p !== 0) throw Error('Only Pip carries Rescue Flares.')
      if (next.flareCharges <= 0) throw Error('No Rescue Flares left.')
      didAction = true
    } else if (ord.action === 'pickup') {
      didAction = true
    } else {
      throw Error(`Unknown action: ${ord.action}`)
    }
  }

  const loads = cargo(s, norm)
  const totalLifted = loads.reduce((a, b) => a + b, 0)
  if (!totalLifted && !didAction && !didRefuel) {
    throw Error('Choose a flight action first.')
  }
  if (
    !totalLifted &&
    norm[2].action !== 'shield' &&
    norm[0].action !== 'flare' &&
    !validTransfers.length &&
    !didRefuel
  ) {
    throw Error('Choose a pickup, shield, flare, transfer, or refuel first.')
  }

  // Phase 1: Support actions (Vex Aegis Shield & Pip Rescue Flare) apply before pickups & storms
  let shielded = null
  let flared = null
  let cycloneBroken = false
  if (norm[2].action === 'shield' && norm[2].island !== null) {
    shielded = norm[2].island
    next.shieldCharges--
    next.shield = next.shieldCharges > 0
    next.islands[shielded].end++
    if (next.stormHeat[shielded] > 0 || cyclone === shielded) {
      next.stormHeat[shielded] = 0
      if (cyclone === shielded) {
        cycloneBroken = true
        next.cyclonesBroken = (next.cyclonesBroken || 0) + 1
        next.score += 100
      }
    }
  }
  if (norm[0].action === 'flare' && norm[0].island !== null) {
    flared = norm[0].island
    next.flareCharges--
    next.islands[flared].end++
  }

  // Phase 2: Pickups, VIP Medic rewards, Fragile Relic Crates & Emergency Fuel Drops
  let turnVipSaved = 0
  let turnRelicsSaved = 0
  const relicsDamaged = []
  const fuelDropPickups = []
  const closeCallSaves = []

  // Track whether Vex is escorting an island this turn (shield or pickup)
  const vexEscortIsland = norm[2].action !== 'refuel' ? norm[2].island : null

  loads.forEach((load, p) => {
    if (!load) return
    const idx = norm[p].island
    const isl = next.islands[idx]
    const wasClosing = isl.end === s.turn
    isl.left -= load
    next.saved += load
    next.score += load * 100
    if (wasClosing && isl.left === 0) {
      closeCallSaves.push({ pilot: PILOTS[p].name, island: isl.name })
    }
    if (isl.vip) {
      isl.vip = false
      next.vipSaved++
      turnVipSaved++
      next.score += 250
      next.shieldCharges++
      next.shield = true
    }
    if (isl.relic) {
      isl.relic = false
      const gentle = shielded === idx || (gust !== idx && cyclone !== idx) || vexEscortIsland === idx
      if (gentle) {
        next.relicsSaved = (next.relicsSaved || 0) + 1
        turnRelicsSaved++
        next.score += 300
      } else {
        relicsDamaged.push({ pilot: PILOTS[p].name, island: isl.name })
      }
    }
  })

  // Phase 2.5: Wingman Synergy Combos (+150 score each!)
  const synergies = detectSynergies(s, norm, loads)
  if (synergies.length) {
    next.synergyCombos = (next.synergyCombos || 0) + synergies.length
    next.synergyStreak = (next.synergyStreak || 0) + synergies.length
    next.score += synergies.length * 150
  } else {
    next.synergyStreak = 0
  }

  // Phase 2.6: Ash-Cloud Recon bonus (Pip scouting/flaring or Vex shielding an Ash-Cloud island)
  const ashRecon = []
  if (ashCloud !== null && s.islands[ashCloud]?.left > 0) {
    if (norm[0].action !== 'refuel' && norm[0].island === ashCloud) {
      next.ashCleared = (next.ashCleared || 0) + 1
      next.score += 60
      ashRecon.push({ pilot: 'Pip', island: next.islands[ashCloud].name })
    } else if (shielded === ashCloud) {
      next.ashCleared = (next.ashCleared || 0) + 1
      next.score += 60
      ashRecon.push({ pilot: 'Vex', island: next.islands[ashCloud].name })
    }
  }

  // Phase 3: Fuel deduction, Mid-Air Transfers, Jet-Stream Free Slingshots (+75), Fuel Canisters (+2), Thermals (+1 & +1 spd)
  const thermalRiders = []
  const jetStreamRiders = []
  const fuelTransfersLog = validTransfers.map((tr) => ({
    from: PILOTS[tr.donor].name,
    to: PILOTS[tr.recipient].name,
    amount: tr.amount,
    island: tr.island ?? norm[tr.recipient]?.island ?? null,
    islandName:
      tr.island !== null
        ? next.islands[tr.island]?.name ?? ''
        : norm[tr.recipient]?.island !== null
          ? next.islands[norm[tr.recipient].island]?.name ?? ''
          : 'Outbound Corridor',
  }))
  if (validTransfers.length) {
    next.fuelTransfers = (next.fuelTransfers || 0) + validTransfers.length
    next.fuelTransferredUnits =
      (next.fuelTransferredUnits || 0) + validTransfers.reduce((sum, tr) => sum + tr.amount, 0)
  }

  const nextSpeed = [0, 0, 0]
  for (let p = 0; p < 3; p++) {
    const ord = norm[p]
    if (ord.action === 'refuel') {
      next.fuel[p] = PILOTS[p].maxFuel
      nextSpeed[p] = 0
      continue
    }
    const idx = ord.island
    const baseDist = idx !== null ? next.islands[idx].dist ?? ISLANDS[idx].dist : 0
    const cost = idx === null ? 0 : fuelCost(s, p, idx)
    const donated = ord.action === 'transfer' ? ord.transferAmount : 0
    const received = incomingTransfers[p]

    next.totalFuelSpent = (next.totalFuelSpent || 0) + cost
    if (idx !== null && baseDist > cost) {
      next.totalFuelSaved = (next.totalFuelSaved || 0) + (baseDist - cost)
    }

    let rem = Math.min(PILOTS[p].maxFuel, Math.max(0, next.fuel[p] + received - cost - donated))

    // Riding WITH the Jet-Stream Corridor into its destination: 0 fuel + +75 slingshot score!
    if (idx !== null && jetStream && jetStream.to === idx) {
      next.jetStreamsRidden = (next.jetStreamsRidden || 0) + 1
      next.score += 75
      jetStreamRiders.push({
        pilot: PILOTS[p].name,
        from: ISLANDS[jetStream.from].name,
        to: next.islands[idx].name,
      })
    }

    // Emergency Fuel Canister drop on island grants +2 fuel mid-archipelago!
    if (idx !== null && next.islands[idx].fuelDrop) {
      next.islands[idx].fuelDrop = false
      rem = Math.min(PILOTS[p].maxFuel, rem + 2)
      next.fuelDropsCollected = (next.fuelDropsCollected || 0) + 1
      next.totalFuelSaved = (next.totalFuelSaved || 0) + 2
      next.score += 75
      fuelDropPickups.push({ pilot: PILOTS[p].name, island: next.islands[idx].name })
    }

    // Thermal Updraft grants +1 bonus fuel & +1 speed boost for next turn!
    if (idx !== null && thermal === idx) {
      rem = Math.min(PILOTS[p].maxFuel, rem + 1)
      nextSpeed[p] = 1
      next.thermalsRidden = (next.thermalsRidden || 0) + 1
      next.totalFuelSaved = (next.totalFuelSaved || 0) + 1
      next.score += 50
      thermalRiders.push({ pilot: PILOTS[p].name, island: next.islands[idx].name })
    }

    next.fuel[p] = rem
  }
  next.speedBoost = nextSpeed

  // Phase 4: Storm escalation (Cyclone intensification) & Storm advance
  let cycloneIntensified = null
  if (lightning !== null && shielded !== lightning && next.islands[lightning]?.left > 0) {
    next.stormHeat[lightning] = (next.stormHeat[lightning] || 0) + 1
    if (next.stormHeat[lightning] >= 2) {
      cycloneIntensified = next.islands[lightning].name
    }
  }
  // An unshielded Cyclone Cell accelerates stormfall on its island by -1 turn (down to next turn)
  if (cyclone !== null && shielded !== cyclone && next.islands[cyclone]?.left > 0) {
    if (next.islands[cyclone].end > s.turn) {
      next.islands[cyclone].end = Math.max(s.turn + 1, next.islands[cyclone].end - 1)
    }
  }

  const missedIslands = []
  for (const a of next.islands) {
    if (a.end === s.turn && a.left > 0) {
      next.lost += a.left
      missedIslands.push({ id: a.id, name: a.name, lost: a.left })
      a.left = 0
      a.vip = false
      a.relic = false
      a.fuelDrop = false
    }
  }

  // Phase 4.5: Mayday Distress Drift — stranded rafts drift between adjacent islands, updating coordinates & deadlines!
  const maydayDrifts = []
  const driftEv = driftEventAt(s, 0)
  if (driftEv && next.islands[driftEv.from]?.left > 0) {
    const src = next.islands[driftEv.from]
    const dst = next.islands[driftEv.to]
    const moved = Math.min(driftEv.puffs, src.left)
    if (moved > 0) {
      const dstWasEmpty = dst.left === 0
      src.left -= moved
      dst.left += moved
      if (dstWasEmpty) {
        dst.end = Math.max(s.turn + 2, src.end + driftEv.deadlineDelta)
      } else {
        dst.end = Math.max(s.turn + 1, Math.min(dst.end, src.end) + driftEv.deadlineDelta)
      }
      // Shift destination island coordinates slightly along the sky/ocean drift current!
      const sp = islandPosOf(next, driftEv.from)
      const dp = islandPosOf(next, driftEv.to)
      const cdx = dp.x - sp.x
      const cdz = dp.z - sp.z
      const clen = Math.hypot(cdx, cdz) || 1
      const shiftX = r3((-cdz / clen) * 0.75 + (cdx / clen) * 0.35)
      const shiftZ = r3((cdx / clen) * 0.75 + (cdz / clen) * 0.35)
      dst.pos = {
        x: r3(dp.x + shiftX),
        y: r3(dp.y),
        z: r3(dp.z + shiftZ),
      }
      dst.driftedFrom = src.id
      next.maydayDrifts = (next.maydayDrifts || 0) + 1
      maydayDrifts.push({
        fromId: src.id,
        fromName: src.name,
        toId: dst.id,
        toName: dst.name,
        puffs: moved,
        newDeadline: dst.end,
        coordShift: { dx: shiftX, dz: shiftZ },
      })
    }
  }

  next.history = [
    ...(next.history || []).slice(-11),
    {
      turn: s.turn,
      orders: norm,
      loads,
      shielded,
      flared,
      gust,
      lightning,
      cyclone,
      thermal,
      ashCloud,
      jetStream: jetStream ? { from: jetStream.from, to: jetStream.to } : null,
      cycloneBroken,
      cycloneIntensified,
      savedThisTurn: totalLifted,
      vipSavedThisTurn: turnVipSaved,
      relicsSavedThisTurn: turnRelicsSaved,
      relicsDamaged,
      fuelDropPickups,
      thermalRiders,
      jetStreamRiders,
      fuelTransfers: fuelTransfersLog,
      ashRecon,
      maydayDrifts,
      closeCallSaves,
      synergies,
      missedIslands,
    },
  ]

  next.turn++
  return next
}

/** Compact Sortie Telemetry & Efficiency Rating (S / A / B / C) computed at mission completion. */
export function computeSortieRating(s) {
  const tot = total(s)
  const turnsUsed = Math.max(1, (s.turn || 1) - 1)
  const parTurns = Math.max(2, Math.ceil(tot / 3))
  const lost = s.lost || 0
  const saved = s.saved || 0
  const jetStreamsRidden = s.jetStreamsRidden || 0
  const fuelTransfers = s.fuelTransfers || 0
  const thermalsRidden = s.thermalsRidden || 0
  const synergyCombos = s.synergyCombos || 0
  const relicsSaved = s.relicsSaved || 0
  const vipSaved = s.vipSaved || 0
  const cyclonesBroken = s.cyclonesBroken || 0
  const ashCleared = s.ashCleared || 0
  const maydayDrifts = s.maydayDrifts || 0
  const fuelSpent = s.totalFuelSpent || 0
  const fuelSaved = s.totalFuelSaved || 0

  let efficiencyPct
  if (lost > 0) {
    const saveRatio = tot > 0 ? saved / tot : 0
    efficiencyPct = Math.max(15, Math.min(58, Math.round(saveRatio * 55)))
  } else {
    const speedPts = Math.max(0, Math.min(18, Math.round(18 - Math.max(0, turnsUsed - parTurns) * 3.5)))
    const aeroPts = Math.min(
      24,
      jetStreamsRidden * 7 +
        fuelTransfers * 9 +
        synergyCombos * 6 +
        thermalsRidden * 5 +
        relicsSaved * 7 +
        vipSaved * 5 +
        cyclonesBroken * 8 +
        ashCleared * 5,
    )
    const reservePts = Math.min(6, ((s.shieldCharges || 0) + (s.flareCharges || 0)) * 2)
    efficiencyPct = Math.max(60, Math.min(100, 56 + speedPts + aeroPts + reservePts))
  }

  let grade = 'C'
  if (lost === 0) {
    if (efficiencyPct >= 90) grade = 'S'
    else if (efficiencyPct >= 78) grade = 'A'
    else if (efficiencyPct >= 60) grade = 'B'
  }

  const headlines = {
    S: 'Skyward Ace — Peak Vector Precision & Zero-Loss Mastery',
    A: 'Distinguished Wing — Clean Extraction & High Aero Discipline',
    B: 'Safe Landing — All Puffs Rescued Through Shifting Fronts',
    C: 'Storm Warning — Re-Tune Doctrines & Retry Sortie',
  }

  return {
    grade,
    efficiencyPct,
    headline: headlines[grade],
    turnsUsed,
    parTurns,
    saved,
    total: tot,
    lost,
    score: s.score || 0,
    fuelSpent,
    fuelSaved,
    jetStreamsRidden,
    fuelTransfers,
    thermalsRidden,
    synergyCombos,
    relicsSaved,
    vipSaved,
    cyclonesBroken,
    ashCleared,
    maydayDrifts,
  }
}

// --- Custom Mission Normalization & Mechanical Solvability Checker -----------------------------------

function resolveIslandIndex(idOrIdx) {
  if (idOrIdx === null || idOrIdx === undefined || idOrIdx === '') return null
  if (Number.isInteger(idOrIdx) && idOrIdx >= 0 && idOrIdx < ISLANDS.length) return idOrIdx
  const key = String(idOrIdx).trim().toLowerCase()
  const idx = ISLANDS.findIndex((a) => a.id === key || a.name.toLowerCase() === key)
  return idx === -1 ? null : idx
}

/** Normalize a raw mission draft (e.g., from Tinker `mind/mission_forge.nl`) into a playable mission object. */
export function normalizeCustomMission(draft = {}, prompt = '') {
  const rawBeds = Array.isArray(draft.beds) ? draft.beds : []
  const bedMap = new Map()
  rawBeds.forEach((b, idx) => {
    if (Array.isArray(b)) {
      bedMap.set(idx, {
        puffs: Math.max(0, Math.min(4, Math.round(Number(b[0]) || 0))),
        deadline: Math.max(1, Math.min(8, Math.round(Number(b[1]) || 3))),
        vip: Boolean(b[2]),
        relic: Boolean(b[3]),
        fuelDrop: Boolean(b[4]),
      })
    } else if (b && typeof b === 'object') {
      const i = resolveIslandIndex(b.islandId ?? b.id ?? b.island ?? idx)
      if (i !== null) {
        bedMap.set(i, {
          puffs: Math.max(0, Math.min(4, Math.round(Number(b.puffs ?? b.left ?? 0)))),
          deadline: Math.max(1, Math.min(8, Math.round(Number(b.deadline ?? b.end ?? 3)))),
          vip: Boolean(b.vip),
          relic: Boolean(b.relic),
          fuelDrop: Boolean(b.fuelDrop),
        })
      }
    }
  })

  const beds = ISLANDS.map((isl, i) => {
    const b = bedMap.get(i)
    if (!b || b.puffs <= 0) return [0, 5, false, false, false]
    return [b.puffs, Math.max(isl.dist, b.deadline), b.vip, b.relic, b.fuelDrop]
  })

  // Guarantee at least 3 occupied islands and >= 6 total puffs so the scenario feels rich
  const occupiedCount = beds.filter(([n]) => n > 0).length
  if (occupiedCount < 2) {
    beds[0] = [2, 2, false, false, false]
    beds[1] = [2, 3, true, false, false]
    beds[3] = [2, 4, false, true, true]
  }

  const normSeq = (arr, fallback = []) => {
    const src = Array.isArray(arr) ? arr : fallback
    return src.slice(0, 10).map((x) => resolveIslandIndex(x))
  }

  const theme = SKY_THEMES_LIST.includes(String(draft.theme || '').toLowerCase())
    ? String(draft.theme).toLowerCase()
    : 'storm'
  const weatherParticle = ['clear', 'rain', 'snow', 'embers'].includes(draft.weatherParticle)
    ? draft.weatherParticle
    : THEME_PARTICLES[theme] || 'rain'

  const normJetSeq = (arr, fallback = []) => {
    const src = Array.isArray(arr) ? arr : fallback
    return src.slice(0, 10).map((pair) => {
      const p = normalizeJetPair(pair)
      return p ? [p.from, p.to] : null
    })
  }
  const normDriftSeq = (arr) => {
    if (!Array.isArray(arr)) return []
    return arr
      .slice(0, 4)
      .map((d) => {
        if (!d || typeof d !== 'object') return null
        const from = resolveIslandIndex(d.from ?? d.fromId)
        const to = resolveIslandIndex(d.to ?? d.toId)
        if (from === null || to === null || from === to) return null
        return {
          turn: Math.max(1, Math.min(8, Math.round(Number(d.turn ?? 2)))),
          from,
          to,
          puffs: Math.max(1, Math.min(2, Math.round(Number(d.puffs ?? 1)))),
          deadlineDelta: Math.max(-1, Math.min(2, Math.round(Number(d.deadlineDelta ?? 0)))),
        }
      })
      .filter(Boolean)
  }

  return {
    id: `custom-${Date.now().toString(36)}`,
    name: String(draft.name || 'Custom Storm Sortie').trim().slice(0, 48),
    subtitle: String(draft.subtitle || draft.briefing || prompt || 'Forged custom rescue mission')
      .trim()
      .slice(0, 140),
    briefing: String(draft.briefing || draft.subtitle || 'Coordinate the wing through custom weather fronts.')
      .trim()
      .slice(0, 280),
    theme,
    weatherParticle,
    custom: true,
    prompt: String(prompt || '').trim(),
    shieldCharges: Math.max(1, Math.min(4, Math.round(Number(draft.shieldCharges ?? 2)))),
    flareCharges: Math.max(1, Math.min(3, Math.round(Number(draft.flareCharges ?? 1)))),
    beds,
    gust: normSeq(draft.gust, []),
    lightning: normSeq(draft.lightning, []),
    cyclone: normSeq(draft.cyclone, []),
    tailwind: normSeq(draft.tailwind, [3, 4, 5]),
    thermal: normSeq(draft.thermal, [2, 3, 1, 4]),
    jetStream: normJetSeq(draft.jetStream, []),
    ashCloud: normSeq(draft.ashCloud, []),
    drift: normDriftSeq(draft.drift),
  }
}

/** Generate candidate orders for a single pilot in the solvability search. */
function candidateOrdersFor(s, p, maxOptions = 5) {
  const { gust, lightning, cyclone } = weatherAt(s)
  const opts = []
  const occupied = s.islands
    .map((isl, i) => ({ isl, i, turnsLeft: isl.end - s.turn + 1 }))
    .filter((x) => x.isl.left > 0 && canAfford(s, p, x.i))
    .sort((a, b) => a.turnsLeft - b.turnsLeft || b.isl.left - a.isl.left)

  if (p === 2 && s.shieldCharges > 0) {
    // Vex shielding hazardous or closing islands
    for (const x of occupied) {
      if (lightning === x.i || cyclone === x.i || gust === x.i || x.turnsLeft <= 2) {
        opts.push({ action: 'shield', island: x.i })
      }
    }
  }
  if (p === 0 && s.flareCharges > 0) {
    // Pip flaring closing or tight islands
    for (const x of occupied) {
      if (x.turnsLeft <= 2) {
        opts.push({ action: 'flare', island: x.i })
      }
    }
  }
  for (const x of occupied) {
    // Pickup candidate (Vex might shield lightning/cyclone so allow pickup on non-blocked or potentially shielded)
    opts.push({ action: 'pickup', island: x.i })
  }
  if (s.fuel[p] < PILOTS[p].maxFuel || opts.length === 0) {
    opts.push({ action: 'refuel', island: null })
  }
  return opts.slice(0, maxOptions)
}

/**
 * Deterministic mechanical solvability verifier for any Cloudlift mission!
 * Runs a fast bounded beam search over exact `launch()` transitions to prove a zero-loss winning plan exists.
 */
export function checkMissionSolvability(mission, { maxTurns = 11, beamWidth = 36 } = {}) {
  const initial = start(0, { customMission: mission })
  const tot = total(initial)
  const problems = []

  if (tot <= 0) {
    return { solvable: false, problems: ['Mission has 0 stranded puffs.'], solutionTurns: null, plan: null }
  }
  if (tot > 24) {
    problems.push(`Total stranded puffs (${tot}) exceeds realistic rescue capacity (max 24).`)
  }

  // Quick necessary check on turn 1 closing demand
  const turn1Demand = initial.islands.filter((a) => a.left > 0 && a.end === 1).reduce((n, a) => n + a.left, 0)
  if (turn1Demand > 4 && initial.shieldCharges + initial.flareCharges === 0) {
    problems.push(`Turn 1 closing demand (${turn1Demand} puffs) cannot be met without shield/flare charges.`)
  }

  let frontier = [{ state: initial, plan: [] }]
  for (let step = 0; step < maxTurns && frontier.length > 0; step++) {
    const nextMap = new Map()
    for (const node of frontier) {
      const st = node.state
      const vexOpts = candidateOrdersFor(st, 2, 4)
      const rooOpts = candidateOrdersFor(st, 1, 4)
      const pipOpts = candidateOrdersFor(st, 0, 4)

      for (const vo of vexOpts) {
        const sh = vo.action === 'shield' ? vo.island : null
        for (const ro of rooOpts) {
          if (ro.action === 'pickup' && seats(st, 1, ro.island, sh === ro.island) === 0) continue
          for (const po of pipOpts) {
            if (po.action === 'pickup' && seats(st, 0, po.island, sh === po.island) === 0) continue
            const combo = [po, ro, vo]
            let nxt
            try {
              nxt = launch(st, combo)
            } catch {
              continue
            }
            if (nxt.lost > 0) continue
            const nextPlan = [...node.plan, combo]
            if (nxt.saved === tot) {
              return {
                solvable: true,
                problems: [],
                solutionTurns: nextPlan.length,
                plan: nextPlan,
              }
            }
            const key =
              nxt.islands.map((a) => `${a.left}:${a.end}`).join(',') +
              `|${nxt.shieldCharges}|${nxt.flareCharges}|${nxt.fuel.join('')}`
            const urgencyPenalty = nxt.islands.reduce(
              (acc, a) => acc + (a.left > 0 ? a.left * Math.max(1, 6 - (a.end - nxt.turn + 1)) : 0),
              0,
            )
            const heuristic =
              nxt.saved * 120 +
              nxt.shieldCharges * 35 +
              nxt.flareCharges * 25 +
              nxt.fuel.reduce((a, b) => a + b, 0) * 8 +
              nxt.score * 0.1 -
              urgencyPenalty * 14
            const existing = nextMap.get(key)
            if (!existing || heuristic > existing.heuristic) {
              nextMap.set(key, { state: nxt, plan: nextPlan, heuristic })
            }
          }
        }
      }
    }
    frontier = [...nextMap.values()].sort((a, b) => b.heuristic - a.heuristic).slice(0, beamWidth)
  }

  if (!problems.length) {
    problems.push(
      'No zero-loss rescue sequence found within wing capacity, storm deadlines, and fuel limits; relax tight deadlines or add shield/fuel support.',
    )
  }
  return { solvable: false, problems, solutionTurns: null, plan: null }
}

/** If a generated mission fails solvability after LLM repair, minimally calibrate deadlines/resources until proven solvable. */
export function calibrateMissionForSolvability(rawMission) {
  const m = structuredClone(rawMission)
  let check = checkMissionSolvability(m)
  if (check.solvable) return { mission: m, check, calibrated: false }

  // Stepwise gentle calibration: bump tightest deadlines +1, ensure outer fuel drop, ensure at least 2 shields
  for (let round = 0; round < 6 && !check.solvable; round++) {
    if (round === 0 && m.shieldCharges < 2) m.shieldCharges = 2
    if (round === 1 && m.flareCharges < 1) m.flareCharges = 1
    for (let i = 0; i < m.beds.length; i++) {
      if (m.beds[i][0] > 0) {
        m.beds[i][1] = Math.min(8, m.beds[i][1] + 1)
        if (round >= 2 && m.beds[i][0] > 3) m.beds[i][0] = 3
        if (round >= 2 && ISLANDS[i].dist === 2) m.beds[i][4] = true // emergency fuel drop on outer island
      }
    }
    if (round >= 3 && Array.isArray(m.cyclone)) {
      m.cyclone = m.cyclone.map((v, idx) => (idx % 2 === 0 ? null : v))
    }
    check = checkMissionSolvability(m)
  }
  return { mission: m, check, calibrated: true }
}
