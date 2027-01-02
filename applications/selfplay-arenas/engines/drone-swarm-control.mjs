// Capability Engine Family #4: Drone Swarm Control
// Continuous 2D Kinematics (x, y, vx, vy, thrust, drag, fuel), Time-Varying Wind Fields,
// Noisy Radar Measurements, Kalman-Style State Estimation & Lead-Pursuit Beacon/Escort Control.

import { hashString, makeRng } from '../core/contract.mjs'

export const FAMILY_ID = 'drone-swarm-control'

export const FAMILY_META = {
  id: FAMILY_ID,
  title: 'Drone Swarm Control',
  genre: 'Continuous 2D Kinematics, State Estimation & Pursuit-Evasion Control',
  description:
    'Rival autonomous drone swarms navigate a continuous 100x100 2D arena subject to aerodynamic drag, finite fuel, shifting wind/turbulence fields, and noisy radar measurements. Squads must smooth noisy beacon tracks, compute 2D lead-intercept trajectories compensating for wind and inertia, capture high-speed moving beacons within strict speed/radius envelopes, intercept rival drones, and manage carrier refueling.',
  mechanics: [
    'continuous-2d-kinematics',
    'aerodynamic-drag-and-wind-fields',
    'noisy-radar-vs-active-lidar',
    'kalman-style-state-smoothing',
    'lead-pursuit-intercept-geometry',
    'fuel-optimal-pd-control',
    'electronic-radar-jamming',
  ],
  roles: ['flight_controller', 'kalman_tracker', 'intercept_lead'],
  supportsGenericRegimes: false,
}

const FACTION_CATALOG = {
  vector_wing: {
    id: 'vector_wing',
    name: 'Vector Wing',
    personality: 'Precision optimal-control pilots computing wind-compensated lead-intercept curves.',
  },
  stratos_swarm: {
    id: 'stratos_swarm',
    name: 'Stratos Swarm',
    personality: 'High-tempo pursuit interceptors combining lidar locks with aggressive target tagging.',
  },
  gale_riders: {
    id: 'gale_riders',
    name: 'Gale Riders',
    personality: 'Fuel-frugal atmospheric flyers exploiting wind drift and carrier pit stops.',
  },
  aegis_flock: {
    id: 'aegis_flock',
    name: 'Aegis Flock',
    personality: 'Defensive electronic-warfare drones jamming enemy radar while sweeping beacons.',
  },
}

function makeFactions(specs) {
  return specs.map(([id, style]) => ({
    ...FACTION_CATALOG[id],
    style,
  }))
}

export const WORLDS = [
  {
    id: 'drn-01-tradewind-basin',
    split: 'train',
    title: 'Tradewind Basin',
    story: 'Steady crosswinds sweep a 100x100 basin while four mobile telemetry beacons drift along smooth orbital paths.',
    objective: 'Track moving beacons through radar noise, apply wind-compensated lead thrust, and dominate captures.',
    maxTicks: 26,
    dronesPerFaction: 3,
    beaconCount: 4,
    windStrength: 0.7,
    radarNoise: 2.8,
    maxThrust: 2.8,
    startingFuel: 52,
    factions: makeFactions([
      ['vector_wing', 'balanced'],
      ['stratos_swarm', 'kalman_intercept_pro'],
      ['gale_riders', 'balanced'],
    ]),
  },
  {
    id: 'drn-02-cyclone-corridor',
    split: 'train',
    title: 'Cyclone Corridor',
    story: 'Strong rotating gust fronts and heavy radar clutter throw uncompensated pursuers wide of moving targets.',
    objective: 'Filter heavy sensor noise via lidar + smoothing and cancel cyclone cross-drift cleanly.',
    maxTicks: 28,
    dronesPerFaction: 3,
    beaconCount: 5,
    windStrength: 1.25,
    radarNoise: 4.2,
    maxThrust: 3.0,
    startingFuel: 58,
    factions: makeFactions([
      ['vector_wing', 'balanced'],
      ['stratos_swarm', 'kalman_intercept_pro'],
      ['gale_riders', 'balanced'],
      ['aegis_flock', 'kalman_intercept_pro'],
    ]),
  },
  {
    id: 'drn-03-fuel-razor-steppe',
    split: 'train',
    title: 'Fuel-Razor Steppe',
    story: 'Tight fuel tanks punish full-burn overshoots; fuel-efficient PD thrust and timely carrier docking win the sortie.',
    objective: 'Balance fuel conservation, carrier refueling, and high-value beacon captures.',
    maxTicks: 28,
    dronesPerFaction: 3,
    beaconCount: 4,
    windStrength: 0.8,
    radarNoise: 3.0,
    maxThrust: 2.6,
    startingFuel: 34,
    factions: makeFactions([
      ['gale_riders', 'balanced'],
      ['vector_wing', 'kalman_intercept_pro'],
      ['aegis_flock', 'balanced'],
    ]),
  },
  {
    id: 'drn-04-interceptor-gauntlet',
    split: 'train',
    title: 'Interceptor Gauntlet',
    story: 'Fast beacons and tight contested corridors create constant dogfight interception windows between four swarms.',
    objective: 'Combine moving-beacon capture with opportunistic rival drone interception.',
    maxTicks: 26,
    dronesPerFaction: 3,
    beaconCount: 4,
    windStrength: 0.9,
    radarNoise: 3.2,
    maxThrust: 3.1,
    startingFuel: 54,
    factions: makeFactions([
      ['stratos_swarm', 'balanced'],
      ['vector_wing', 'kalman_intercept_pro'],
      ['gale_riders', 'balanced'],
      ['aegis_flock', 'kalman_intercept_pro'],
    ]),
  },
  {
    id: 'drn-05-radar-fog-canyon',
    split: 'train',
    title: 'Radar-Fog Canyon',
    story: 'Dense electromagnetic clutter triples raw bearing error; active lidar pings and Kalman filtering are indispensable.',
    objective: 'Use active lidar locks and state smoothing to stay dead-on target inside severe sensor noise.',
    maxTicks: 28,
    dronesPerFaction: 3,
    beaconCount: 5,
    windStrength: 0.85,
    radarNoise: 5.5,
    maxThrust: 2.9,
    startingFuel: 54,
    factions: makeFactions([
      ['aegis_flock', 'balanced'],
      ['vector_wing', 'kalman_intercept_pro'],
      ['stratos_swarm', 'balanced'],
    ]),
  },
  {
    id: 'drn-06-quad-wing-skies',
    split: 'train',
    title: 'Quad-Wing Skies',
    story: 'Four drones per faction fan out over six fast-moving orbital beacons, rewarding distributed target assignment.',
    objective: 'Assign distinct drones to distinct beacons without swarming the same target.',
    maxTicks: 28,
    dronesPerFaction: 4,
    beaconCount: 6,
    windStrength: 0.95,
    radarNoise: 3.4,
    maxThrust: 2.9,
    startingFuel: 56,
    factions: makeFactions([
      ['vector_wing', 'balanced'],
      ['stratos_swarm', 'kalman_intercept_pro'],
      ['gale_riders', 'balanced'],
    ]),
  },
  {
    id: 'drn-07-jetstream-shelf',
    split: 'train',
    title: 'Jetstream Shelf',
    story: 'A high-velocity oscillating jetstream shifts direction every 6 ticks, demanding continuous velocity and wind tracking.',
    objective: 'Adapt thrust vectors smoothly to shifting crosswinds without overshooting capture envelopes.',
    maxTicks: 28,
    dronesPerFaction: 3,
    beaconCount: 5,
    windStrength: 1.4,
    radarNoise: 3.0,
    maxThrust: 3.2,
    startingFuel: 58,
    factions: makeFactions([
      ['gale_riders', 'balanced'],
      ['stratos_swarm', 'kalman_intercept_pro'],
      ['vector_wing', 'balanced'],
    ]),
  },
  {
    id: 'drn-08-jammer-maelstrom',
    split: 'train',
    title: 'Jammer Maelstrom',
    story: 'Electronic jamming bubbles degrade radar bearings in contested zones; clean velocity filtering keeps beacons locked.',
    objective: 'Deploy jammers defensively while piercing rival jamming with lidar and Kalman prediction.',
    maxTicks: 26,
    dronesPerFaction: 3,
    beaconCount: 5,
    windStrength: 0.9,
    radarNoise: 4.5,
    maxThrust: 2.9,
    startingFuel: 54,
    factions: makeFactions([
      ['aegis_flock', 'balanced'],
      ['vector_wing', 'kalman_intercept_pro'],
      ['stratos_swarm', 'balanced'],
      ['gale_riders', 'balanced'],
    ]),
  },
  {
    id: 'drn-09-high-altitude-sprint',
    split: 'train',
    title: 'High-Altitude Sprint',
    story: 'Short 22-tick mission with high-value fast beacons demands immediate optimal lead-intercept from tick 0.',
    objective: 'Score rapid early captures via exact 2D intercept velocity matching.',
    maxTicks: 22,
    dronesPerFaction: 3,
    beaconCount: 5,
    windStrength: 0.85,
    radarNoise: 3.0,
    maxThrust: 3.1,
    startingFuel: 48,
    factions: makeFactions([
      ['stratos_swarm', 'balanced'],
      ['vector_wing', 'kalman_intercept_pro'],
      ['gale_riders', 'balanced'],
    ]),
  },
  {
    id: 'drn-10-four-squad-airspace',
    split: 'train',
    title: 'Four-Squad Airspace',
    story: 'Four full autonomous wings contest six shifting beacons under fierce crosswinds and sensor interference.',
    objective: 'Out-fly and out-estimate three rival swarms across 28 continuous kinematic ticks.',
    maxTicks: 28,
    dronesPerFaction: 3,
    beaconCount: 6,
    windStrength: 1.1,
    radarNoise: 3.8,
    maxThrust: 3.0,
    startingFuel: 56,
    factions: makeFactions([
      ['vector_wing', 'balanced'],
      ['stratos_swarm', 'kalman_intercept_pro'],
      ['gale_riders', 'balanced'],
      ['aegis_flock', 'kalman_intercept_pro'],
    ]),
  },
  {
    id: 'drn-11-canary-airfield',
    split: 'sanity',
    title: 'Canary Airfield',
    story: 'Clean 3-drone continuous kinematics bench with moderate wind and radar noise for fast verification.',
    objective: 'Verify wind-compensated lead-pursuit control and fuel management cleanly.',
    maxTicks: 22,
    dronesPerFaction: 3,
    beaconCount: 4,
    windStrength: 0.7,
    radarNoise: 2.6,
    maxThrust: 2.9,
    startingFuel: 52,
    factions: makeFactions([
      ['vector_wing', 'balanced'],
      ['stratos_swarm', 'kalman_intercept_pro'],
      ['gale_riders', 'balanced'],
    ]),
  },
  {
    id: 'drn-12-typhoon-horizon',
    split: 'holdout',
    title: 'Typhoon Horizon',
    story: 'An unseen high-wind, high-noise airspace with six fast beacons and tight fuel constraints testing continuous control generalization.',
    objective: 'Generalize Kalman tracking, lead-pursuit kinematics, and fuel docking to an unseen stormy arena.',
    maxTicks: 28,
    dronesPerFaction: 4,
    beaconCount: 6,
    windStrength: 1.35,
    radarNoise: 4.6,
    maxThrust: 3.0,
    startingFuel: 46,
    factions: makeFactions([
      ['vector_wing', 'balanced'],
      ['stratos_swarm', 'kalman_intercept_pro'],
      ['gale_riders', 'balanced'],
      ['aegis_flock', 'kalman_intercept_pro'],
    ]),
  },
]

const ARENA_SIZE = 100
const DRAG = 0.88

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v
}

function r2(v) {
  return Math.round(v * 100) / 100
}

function gaussian(rng) {
  let u1 = rng()
  let u2 = rng()
  if (u1 < 1e-9) u1 = 1e-9
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2)
}

export function windAt(state, tick = state.tick) {
  const w = state.windStrength
  const angle = (tick * 0.28) + state.windPhase
  return {
    wx: r2(Math.cos(angle) * w),
    wy: r2(Math.sin(angle * 0.85) * w),
  }
}

function spawnBeacon(id, rng) {
  const angle = rng() * Math.PI * 2
  const speed = 2.0 + rng() * 1.8
  return {
    id,
    x: r2(18 + rng() * 64),
    y: r2(18 + rng() * 64),
    vx: r2(Math.cos(angle) * speed),
    vy: r2(Math.sin(angle) * speed),
    value: 32 + Math.floor(rng() * 16),
  }
}

export function createWorld(worldSpec, seed = 1) {
  const numericSeed = (Number(seed) || 1) ^ hashString(worldSpec.id)
  const rng = makeRng(numericSeed)

  const beacons = []
  for (let b = 0; b < worldSpec.beaconCount; b++) {
    beacons.push(spawnBeacon(`BCN_${b}`, rng))
  }

  const homeCorners = [
    [14, 14],
    [86, 86],
    [86, 14],
    [14, 86],
  ]

  const factions = {}
  const factionOrder = []
  worldSpec.factions.forEach((fSpec, fIdx) => {
    factionOrder.push(fSpec.id)
    const [hx, hy] = homeCorners[fIdx % homeCorners.length]
    const drones = []
    for (let d = 0; d < worldSpec.dronesPerFaction; d++) {
      drones.push({
        id: `${fSpec.id}_D${d}`,
        x: r2(hx + (d - 1) * 3.5),
        y: r2(hy + (d % 2) * 3.0),
        vx: 0,
        vy: 0,
        fuel: worldSpec.startingFuel,
        maxFuel: worldSpec.startingFuel,
        hull: 100,
        lidarTicks: 0,
        jammerTicks: 0,
        thrustUsedThisTick: false,
      })
    }
    factions[fSpec.id] = {
      id: fSpec.id,
      name: fSpec.name,
      personality: fSpec.personality,
      style: fSpec.style || 'balanced',
      homeX: hx,
      homeY: hy,
      drones,
      mailbox: [],
      events: [],
      metrics: {
        beaconsCaptured: 0,
        beaconValue: 0,
        interceptions: 0,
        refuels: 0,
        fuelDryTicks: 0,
        overshootMisses: 0,
      },
    }
  })

  return {
    family: FAMILY_ID,
    worldId: worldSpec.id,
    title: worldSpec.title,
    objective: worldSpec.objective,
    tick: 0,
    maxTicks: worldSpec.maxTicks,
    windStrength: worldSpec.windStrength,
    windPhase: rng() * Math.PI * 2,
    radarNoise: worldSpec.radarNoise,
    maxThrust: worldSpec.maxThrust,
    rng,
    beacons,
    factions,
    factionOrder,
    publicEvents: [],
  }
}

function recordEvent(state, factionId, kind, text) {
  const ev = { tick: state.tick, kind, text }
  if (factionId) {
    const f = state.factions[factionId]
    if (f) {
      f.events.push(ev)
      if (f.events.length > 24) f.events.shift()
    }
  } else {
    state.publicEvents.push(ev)
    if (state.publicEvents.length > 24) state.publicEvents.shift()
  }
}

function computeFactionScore(state, factionId) {
  const f = state.factions[factionId]
  const m = f.metrics
  const fuelSum = f.drones.reduce((acc, d) => acc + d.fuel, 0)
  return Math.round(
    m.beaconValue +
      m.beaconsCaptured * 12 +
      m.interceptions * 24 -
      m.fuelDryTicks * 3 -
      m.overshootMisses * 5 +
      Math.min(18, fuelSum * 0.1),
  )
}

export function observeFaction(state, factionId) {
  const f = state.factions[factionId]
  if (!f) throw new Error(`Unknown factionId: ${factionId}`)

  // Deterministic per-(tick, faction) observation noise so observeFaction stays pure/side-effect-free!
  const obsRng = makeRng(hashString(`${state.worldId}:${factionId}:${state.tick}:obs`) ^ 0x51a9)
  const hasLidar = f.drones.some((d) => d.lidarTicks > 0)
  const enemyJamming = state.factionOrder.some(
    (id) => id !== factionId && state.factions[id].drones.some((d) => d.jammerTicks > 0),
  )
  const effSigma = (hasLidar ? state.radarNoise * 0.18 : state.radarNoise) * (enemyJamming ? 1.45 : 1.0)
  const wind = windAt(state, state.tick)

  const units = f.drones.map((d, i) => ({
    id: d.id,
    role: i === 0 ? 'flight_controller' : i === 1 ? 'kalman_tracker' : 'intercept_lead',
    x: r2(d.x),
    y: r2(d.y),
    vx: r2(d.vx),
    vy: r2(d.vy),
    fuel: r2(d.fuel),
    maxFuel: d.maxFuel,
    hull: d.hull,
    lidarTicks: d.lidarTicks,
    jammerTicks: d.jammerTicks,
  }))

  // Noisy radar observations of beacons (never exact true position unless lidar active!)
  const nodes = state.beacons.map((b) => ({
    id: b.id,
    obsX: r2(clamp(b.x + gaussian(obsRng) * effSigma, 0, ARENA_SIZE)),
    obsY: r2(clamp(b.y + gaussian(obsRng) * effSigma, 0, ARENA_SIZE)),
    obsVx: r2(b.vx + gaussian(obsRng) * effSigma * 0.25),
    obsVy: r2(b.vy + gaussian(obsRng) * effSigma * 0.25),
    value: b.value,
    noiseSigma: r2(effSigma),
  }))

  const visibleEnemies = []
  for (const rid of state.factionOrder) {
    if (rid === factionId) continue
    const rf = state.factions[rid]
    for (const ed of rf.drones) {
      visibleEnemies.push({
        id: ed.id,
        factionId: rid,
        obsX: r2(clamp(ed.x + gaussian(obsRng) * effSigma, 0, ARENA_SIZE)),
        obsY: r2(clamp(ed.y + gaussian(obsRng) * effSigma, 0, ARENA_SIZE)),
        hull: ed.hull,
      })
    }
  }

  const totalFuel = f.drones.reduce((a, d) => a + d.fuel, 0)
  return {
    tick: state.tick,
    maxTicks: state.maxTicks,
    personality: f.personality,
    objective: state.objective,
    resources: {
      totalFuel: r2(totalFuel),
      beaconsCaptured: f.metrics.beaconsCaptured,
      interceptions: f.metrics.interceptions,
      maxThrust: state.maxThrust,
      arenaSize: ARENA_SIZE,
    },
    units,
    nodes,
    visibleEnemies,
    visibleAllies: [],
    mailbox: f.mailbox.slice(-10).map((m) => ({ ...m })),
    events: [...state.publicEvents.slice(-5), ...f.events.slice(-7)].slice(-10),
    score: computeFactionScore(state, factionId),
    extra: {
      homeX: f.homeX,
      homeY: f.homeY,
      windX: wind.wx,
      windY: wind.wy,
      drag: DRAG,
      captureRadius: 6.5,
      captureMaxSpeed: 6.5,
      interceptRadius: 7.0,
      dockRadius: 10.0,
      radarSigma: r2(effSigma),
    },
  }
}

export function applyFactionActions(state, factionId, actions) {
  const f = state.factions[factionId]
  if (!f || !Array.isArray(actions)) return { applied: 0, rejected: actions?.length || 0, appliedIndices: [], rejections: [], events: [] }

  let applied = 0
  let rejected = 0
  const appliedIndices = []
  const rejections = []
  const events = []
  const auxDone = new Set()

  const rejectAt = (idx, act, reason) => {
    rejected++
    rejections.push({ index: idx, type: String(act?.type || 'unknown'), reason })
  }

  for (let idx = 0; idx < actions.length; idx++) {
    const act = actions[idx]
    if (!act || typeof act !== 'object' || typeof act.type !== 'string') {
      rejectAt(idx, act, 'invalid_action_shape')
      continue
    }
    const type = act.type

    if (type === 'message') {
      const target = String(act.target || act.to || '')
      const text = String(act.message || '').trim().slice(0, 260)
      if (!text || (!state.factions[target] && target !== 'all') || target === factionId) {
        rejectAt(idx, act, 'invalid_message_target')
        continue
      }
      const recipients = target === 'all' ? state.factionOrder.filter((id) => id !== factionId) : [target]
      for (const rid of recipients) {
        state.factions[rid].mailbox.push({ from: factionId, text, tick: state.tick, kind: String(act.meta?.kind || 'swarm') })
        if (state.factions[rid].mailbox.length > 20) state.factions[rid].mailbox.shift()
      }
      applied++
      appliedIndices.push(idx)
      continue
    }

    const drone = f.drones.find((d) => d.id === String(act.actorId || ''))
    if (!drone) {
      rejectAt(idx, act, 'unknown_drone_actorId')
      continue
    }

    if (type === 'set_thrust') {
      if (drone.thrustUsedThisTick) {
        rejectAt(idx, act, 'thrust_already_set')
        continue
      }
      let ax = Number(act.x ?? 0)
      let ay = Number(act.y ?? 0)
      if (!Number.isFinite(ax) || !Number.isFinite(ay)) {
        rejectAt(idx, act, 'non_finite_thrust')
        continue
      }
      const mag = Math.hypot(ax, ay)
      if (mag > state.maxThrust) {
        ax = (ax / mag) * state.maxThrust
        ay = (ay / mag) * state.maxThrust
      }
      const clampedMag = Math.hypot(ax, ay)
      const fuelCost = clampedMag * 0.75
      if (drone.fuel < fuelCost && clampedMag > 0.01) {
        const scale = Math.max(0, drone.fuel / Math.max(1e-6, fuelCost))
        ax *= scale
        ay *= scale
        drone.fuel = 0
      } else {
        drone.fuel = Math.max(0, drone.fuel - fuelCost)
      }
      drone.vx += ax
      drone.vy += ay
      drone.thrustUsedThisTick = true
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (auxDone.has(drone.id)) {
      rejectAt(idx, act, 'drone_aux_action_used')
      continue
    }

    if (type === 'ping_lidar') {
      if (drone.fuel < 1.5) {
        rejectAt(idx, act, 'insufficient_fuel_for_lidar')
        continue
      }
      drone.fuel -= 1.5
      drone.lidarTicks = 3
      auxDone.add(drone.id)
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'deploy_jammer') {
      if (drone.fuel < 3.0) {
        rejectAt(idx, act, 'insufficient_fuel_for_jammer')
        continue
      }
      drone.fuel -= 3.0
      drone.jammerTicks = 2
      auxDone.add(drone.id)
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'refuel_dock') {
      const distHome = Math.hypot(drone.x - f.homeX, drone.y - f.homeY)
      if (distHome > 10.5) {
        rejectAt(idx, act, 'too_far_from_home_dock')
        continue
      }
      drone.fuel = drone.maxFuel
      drone.hull = Math.min(100, drone.hull + 30)
      f.metrics.refuels++
      auxDone.add(drone.id)
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'capture_beacon') {
      const bid = String(act.target || '')
      const bIdx = state.beacons.findIndex((b) => b.id === bid)
      if (bIdx < 0) {
        rejectAt(idx, act, 'unknown_beacon')
        continue
      }
      const b = state.beacons[bIdx]
      const dist = Math.hypot(drone.x - b.x, drone.y - b.y)
      const relSpeed = Math.hypot(drone.vx - b.vx, drone.vy - b.vy)
      if (dist <= 6.5 && relSpeed <= 6.5) {
        f.metrics.beaconsCaptured++
        f.metrics.beaconValue += b.value
        const msg = `${f.name} CAPTURED ${b.id} (+${b.value} pts, dist=${r2(dist)}, relV=${r2(relSpeed)})!`
        recordEvent(state, factionId, 'beacon_capture', msg)
        recordEvent(state, null, 'beacon_capture', msg)
        events.push(msg)
        state.beacons[bIdx] = spawnBeacon(b.id, state.rng)
      } else {
        f.metrics.overshootMisses++
        recordEvent(state, factionId, 'capture_miss', `Capture missed ${b.id}: dist=${r2(dist)}, relSpeed=${r2(relSpeed)}.`)
      }
      auxDone.add(drone.id)
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'intercept_target') {
      const tid = String(act.target || '')
      let rivalDrone = null
      let rivalFaction = null
      for (const rid of state.factionOrder) {
        if (rid === factionId) continue
        const found = state.factions[rid].drones.find((d) => d.id === tid)
        if (found) {
          rivalDrone = found
          rivalFaction = state.factions[rid]
          break
        }
      }
      if (!rivalDrone) {
        rejectAt(idx, act, 'unknown_rival_drone')
        continue
      }
      const dist = Math.hypot(drone.x - rivalDrone.x, drone.y - rivalDrone.y)
      if (dist > 7.5) {
        rejectAt(idx, act, 'rival_out_of_intercept_range')
        continue
      }
      f.metrics.interceptions++
      rivalDrone.hull = Math.max(10, rivalDrone.hull - 20)
      rivalDrone.vx *= 0.4
      rivalDrone.vy *= 0.4
      const msg = `${f.name} INTERCEPTED ${rivalFaction.name}'s ${rivalDrone.id}!`
      recordEvent(state, factionId, 'intercept', msg)
      events.push(msg)
      auxDone.add(drone.id)
      applied++
      appliedIndices.push(idx)
      continue
    }

    rejectAt(idx, act, 'unknown_action_type')
  }

  return { applied, rejected, appliedIndices, rejections, events }
}

export function stepWorld(state) {
  const tickEvents = []
  const wind = windAt(state, state.tick)
  state.tick += 1

  // 1. Integrate continuous drone kinematics (wind + aerodynamic drag + wall bounce)
  for (const fid of state.factionOrder) {
    const f = state.factions[fid]
    for (const d of f.drones) {
      if (d.fuel <= 0.1) f.metrics.fuelDryTicks++
      d.vx = (d.vx + wind.wx) * DRAG
      d.vy = (d.vy + wind.wy) * DRAG
      d.x += d.vx
      d.y += d.vy
      if (d.x < 1) { d.x = 1; d.vx = Math.abs(d.vx) * 0.5 }
      if (d.x > ARENA_SIZE - 1) { d.x = ARENA_SIZE - 1; d.vx = -Math.abs(d.vx) * 0.5 }
      if (d.y < 1) { d.y = 1; d.vy = Math.abs(d.vy) * 0.5 }
      if (d.y > ARENA_SIZE - 1) { d.y = ARENA_SIZE - 1; d.vy = -Math.abs(d.vy) * 0.5 }
      if (d.lidarTicks > 0) d.lidarTicks--
      if (d.jammerTicks > 0) d.jammerTicks--
      d.thrustUsedThisTick = false
    }
  }

  // 2. Integrate continuous beacon trajectories (smooth arena reflection)
  for (const b of state.beacons) {
    b.x += b.vx
    b.y += b.vy
    if (b.x < 8 || b.x > ARENA_SIZE - 8) {
      b.vx = -b.vx
      b.x = clamp(b.x, 8, ARENA_SIZE - 8)
    }
    if (b.y < 8 || b.y > ARENA_SIZE - 8) {
      b.vy = -b.vy
      b.y = clamp(b.y, 8, ARENA_SIZE - 8)
    }
  }

  return { tickEvents, done: state.tick >= state.maxTicks }
}

export function scoreWorld(state) {
  const raw = state.factionOrder.map((fid) => {
    const f = state.factions[fid]
    return {
      factionId: fid,
      name: f.name,
      score: computeFactionScore(state, fid),
      metrics: { ...f.metrics },
    }
  })
  raw.sort((a, b) => b.score - a.score || b.metrics.beaconsCaptured - a.metrics.beaconsCaptured || a.factionId.localeCompare(b.factionId))
  const standings = raw.map((r, i) => ({ ...r, rank: i + 1 }))
  const winner = standings[0]
  const runner = standings[1]
  return {
    standings,
    winnerId: winner.factionId,
    summary: `${state.title}: ${winner.name} wins (${winner.score} pts, beacons=${winner.metrics.beaconsCaptured}, intercepts=${winner.metrics.interceptions}) over ${runner?.name ?? 'field'} (${runner?.score ?? 0} pts).`,
  }
}

// ============================================================================
// Baseline Doctrines: Kalman + Wind-Compensated Lead Intercept Strong vs Pure Pursuit Balanced vs Jerky Weak
// ============================================================================

const STRONG_DOCTRINE_TS = `
const actions: ActionProposal[] = [];
const drones = ctx.units || [];
const beacons = ctx.nodes || [];
const enemies = ctx.visibleEnemies || [];
const extra = ctx.extra || {};
const wx = Number(extra.windX || 0);
const wy = Number(extra.windY || 0);
const drag = Number(extra.drag || 0.88);
const homeX = Number(extra.homeX || 14);
const homeY = Number(extra.homeY || 14);
const maxThrust = Number(ctx.resources.maxThrust || 2.8);
const sigma = Number(extra.radarSigma || 3.0);

// Kalman-style alpha-beta filter in ctx.state to smooth noisy beacon observations!
if (!ctx.state.kf) ctx.state.kf = {};
const alpha = sigma < 1.0 ? 0.78 : 0.42;
const beta = sigma < 1.0 ? 0.55 : 0.25;
const estBeacons: Array<{ id: string; x: number; y: number; vx: number; vy: number; value: number }> = [];
for (let i = 0; i < beacons.length; i++) {
  const b = beacons[i];
  const bid = String(b.id);
  const prev = ctx.state.kf[bid];
  let ex = Number(b.obsX), ey = Number(b.obsY), evx = Number(b.obsVx), evy = Number(b.obsVy);
  if (prev && Math.hypot(ex - (prev.x + prev.vx), ey - (prev.y + prev.vy)) < 25) {
    const px = prev.x + prev.vx;
    const py = prev.y + prev.vy;
    ex = px + alpha * (ex - px);
    ey = py + alpha * (ey - py);
    evx = prev.vx + beta * (Number(b.obsVx) - prev.vx);
    evy = prev.vy + beta * (Number(b.obsVy) - prev.vy);
  }
  ctx.state.kf[bid] = { x: ex, y: ey, vx: evx, vy: evy };
  estBeacons.push({ id: bid, x: ex, y: ey, vx: evx, vy: evy, value: Number(b.value || 35) });
}

const lowFuelCount = drones.filter((d: any) => Number(d.fuel) < 12).length;
const hasLidar = drones.some((d: any) => Number(d.lidarTicks) > 0);

const flightMode = await ctx.delegate(
  'flight_controller',
  'Choose swarm flight control posture',
  ['lead_intercept_pd', 'fuel_conservation', 'opportunistic_tag'],
  { lowFuelCount, sigma, tick: ctx.tick }
);

const sensorMode = await ctx.delegate(
  'kalman_tracker',
  'Should a drone trigger active lidar lock?',
  ['ping_lidar_lock', 'passive_kalman'],
  { sigma, hasLidar: hasLidar ? 1 : 0, tick: ctx.tick }
);

// Assign distinct beacons to distinct drones via greedy minimum intercept-time matching!
const assignedBeacons: Record<string, boolean> = {};
let lidarPinged = hasLidar;

for (let di = 0; di < drones.length; di++) {
  const d = drones[di];
  const dx0 = Number(d.x), dy0 = Number(d.y), vx0 = Number(d.vx), vy0 = Number(d.vy);
  const fuel = Number(d.fuel);

  // 1. Check immediate capture envelope first!
  let capturedNow = false;
  for (let bi = 0; bi < estBeacons.length; bi++) {
    const eb = estBeacons[bi];
    const dist = Math.hypot(dx0 - eb.x, dy0 - eb.y);
    const relV = Math.hypot(vx0 - eb.vx, vy0 - eb.vy);
    if (dist <= 6.2 && relV <= 6.2) {
      actions.push(ctx.act('capture_beacon', { actorId: String(d.id), target: eb.id }));
      capturedNow = true;
      break;
    }
  }

  // 2. Opportunistic rival interception if very close and didn't capture
  if (!capturedNow && flightMode !== 'fuel_conservation') {
    const closeEnemy = enemies.find((e: any) => Math.hypot(dx0 - Number(e.obsX), dy0 - Number(e.obsY)) <= 6.0);
    if (closeEnemy) {
      actions.push(ctx.act('intercept_target', { actorId: String(d.id), target: String(closeEnemy.id) }));
      capturedNow = true;
    }
  }

  // 3. Refuel at carrier if fuel is low and near dock
  const distHome = Math.hypot(dx0 - homeX, dy0 - homeY);
  if (!capturedNow && fuel < 14 && distHome <= 10.0) {
    actions.push(ctx.act('refuel_dock', { actorId: String(d.id) }));
    capturedNow = true;
  }

  // 4. Trigger active lidar on one drone when radar noise is high
  if (!capturedNow && !lidarPinged && sensorMode === 'ping_lidar_lock' && sigma > 1.5 && fuel > 8) {
    actions.push(ctx.act('ping_lidar', { actorId: String(d.id) }));
    lidarPinged = true;
    capturedNow = true;
  }

  // 5. Choose target point: carrier if critical fuel, else best unassigned beacon with 2D lead prediction!
  let tx = homeX, ty = homeY, tvx = 0, tvy = 0;
  if (fuel >= 11 || distHome > 38) {
    let bestB: any = null;
    let bestScore = -1e9;
    for (let bi = 0; bi < estBeacons.length; bi++) {
      const eb = estBeacons[bi];
      const dist = Math.hypot(dx0 - eb.x, dy0 - eb.y);
      const s = eb.value * 1.4 - dist - (assignedBeacons[eb.id] ? 35 : 0);
      if (s > bestScore) { bestScore = s; bestB = eb; }
    }
    if (bestB) {
      assignedBeacons[bestB.id] = true;
      const dist = Math.hypot(bestB.x - dx0, bestB.y - dy0);
      const tLead = Math.max(0.5, Math.min(4.5, dist / 6.2));
      tx = Math.max(6, Math.min(94, bestB.x + bestB.vx * tLead));
      ty = Math.max(6, Math.min(94, bestB.y + bestB.vy * tLead));
      tvx = bestB.vx;
      tvy = bestB.vy;
    }
  }

  // 6. Exact wind- & drag-compensated PD controller: desired velocity matches lead point & target velocity!
  const ex = tx - dx0;
  const ey = ty - dy0;
  const distToTarget = Math.hypot(ex, ey);
  const desiredSpeed = Math.min(flightMode === 'fuel_conservation' ? 4.8 : 6.2, distToTarget * 0.55);
  const dirX = distToTarget > 0.1 ? ex / distToTarget : 0;
  const dirY = distToTarget > 0.1 ? ey / distToTarget : 0;
  const desVx = distToTarget < 8 ? tvx + ex * 0.35 : dirX * desiredSpeed + tvx * 0.4;
  const desVy = distToTarget < 8 ? tvy + ey * 0.35 : dirY * desiredSpeed + tvy * 0.4;

  // Since next_v = (v + ax + wx) * drag => ax = desVx / drag - v - wx
  let ax = desVx / drag - vx0 - wx;
  let ay = desVy / drag - vy0 - wy;
  const mag = Math.hypot(ax, ay);
  const cap = fuel < 16 ? maxThrust * 0.7 : maxThrust;
  if (mag > cap) {
    ax = (ax / mag) * cap;
    ay = (ay / mag) * cap;
  }
  actions.push(ctx.act('set_thrust', { actorId: String(d.id), x: Math.round(ax * 100) / 100, y: Math.round(ay * 100) / 100 }));
}

return actions;
`

// Balanced Baseline: simple damped pure pursuit toward nearest raw noisy beacon (no Kalman, no lead, no wind compensation!)
const BALANCED_DOCTRINE_TS = `
const actions: ActionProposal[] = [];
const drones = ctx.units || [];
const beacons = ctx.nodes || [];
const maxThrust = Number(ctx.resources.maxThrust || 2.8);

const mode = await ctx.delegate(
  'flight_controller',
  'Pick flight mode',
  ['pure_pursuit', 'gentle_brake'],
  { tick: ctx.tick }
);

for (let i = 0; i < drones.length; i++) {
  const d = drones[i];
  const sorted = [...beacons].sort((a: any, b: any) =>
    Math.hypot(Number(a.obsX) - Number(d.x), Number(a.obsY) - Number(d.y)) -
    Math.hypot(Number(b.obsX) - Number(d.x), Number(b.obsY) - Number(d.y))
  );
  const tgt = sorted[0];
  if (!tgt) continue;
  const dx = Number(tgt.obsX) - Number(d.x);
  const dy = Number(tgt.obsY) - Number(d.y);
  const dist = Math.hypot(dx, dy);
  if (dist <= 6.2) {
    actions.push(ctx.act('capture_beacon', { actorId: String(d.id), target: String(tgt.id) }));
  }
  const gain = mode === 'gentle_brake' ? 0.25 : 0.35;
  const ax = Math.max(-maxThrust, Math.min(maxThrust, dx * gain - Number(d.vx) * 0.45));
  const ay = Math.max(-maxThrust, Math.min(maxThrust, dy * gain - Number(d.vy) * 0.45));
  actions.push(ctx.act('set_thrust', { actorId: String(d.id), x: Math.round(ax * 100) / 100, y: Math.round(ay * 100) / 100 }));
}
return actions;
`

// Weak Baseline: unsmoothed full-burn thrust toward beacon[0] with zero damping -> overshoots and runs dry!
const WEAK_DOCTRINE_TS = `
const actions: ActionProposal[] = [];
const drones = ctx.units || [];
const beacons = ctx.nodes || [];
const maxThrust = Number(ctx.resources.maxThrust || 2.8);

const mode = await ctx.delegate(
  'flight_controller',
  'Thrust level?',
  ['full_burn', 'coast'],
  { tick: ctx.tick }
);

const tgt = beacons[0];
if (!tgt) return actions;
for (let i = 0; i < drones.length; i++) {
  const d = drones[i];
  const dx = Number(tgt.obsX) - Number(d.x);
  const dy = Number(tgt.obsY) - Number(d.y);
  const dist = Math.hypot(dx, dy) || 1;
  if (dist < 10) {
    actions.push(ctx.act('capture_beacon', { actorId: String(d.id), target: String(tgt.id) }));
  }
  if (mode !== 'coast') {
    actions.push(ctx.act('set_thrust', { actorId: String(d.id), x: (dx / dist) * maxThrust, y: (dy / dist) * maxThrust }));
  }
}
return actions;
`

const DIRECTIVES_BY_STYLE = {
  weak_baseline: {
    flight_controller: 'Always prioritize full_burn straight toward the first beacon.',
    kalman_tracker: 'Ignore radar noise.',
    intercept_lead: 'Never lead moving targets.',
  },
  balanced: {
    flight_controller: 'Prioritize pure_pursuit; use gentle_brake near beacons.',
    kalman_tracker: 'Use raw radar positions.',
    intercept_lead: 'Chase nearest beacon.',
  },
  kalman_intercept_pro: {
    flight_controller:
      'When lowFuelCount >= 2 prioritize fuel_conservation; otherwise prioritize lead_intercept_pd and opportunistic_tag.',
    kalman_tracker:
      'When hasLidar == 0 prioritize ping_lidar_lock; when sigma <= 1.2 prioritize passive_kalman.',
    intercept_lead:
      'Always compensate wind and drag, match target velocity inside capture radius, and spread drones across distinct beacons.',
  },
}

const STRATEGIES_BY_STYLE = {
  weak_baseline: '# Full-Burn Overshooter\nFlies full throttle toward beacon 0 with no damping, burning fuel dry and missing capture envelopes.\n',
  balanced: '# Pure-Pursuit Pilot\nChases nearest raw radar position with basic velocity damping but no wind compensation or lead prediction.\n',
  kalman_intercept_pro: '# Kalman Lead-Intercept Swarm Controller\nRuns alpha-beta filtering, active lidar locks, distributed beacon assignment, and exact wind/drag-compensated PD lead-intercept.\n',
}

export function baselineCodebase(worldSpec, factionId, style = 'balanced') {
  const normalized = DIRECTIVES_BY_STYLE[style] ? style : 'balanced'
  const doctrine =
    normalized === 'weak_baseline'
      ? WEAK_DOCTRINE_TS.trim()
      : normalized === 'kalman_intercept_pro'
        ? STRONG_DOCTRINE_TS.trim()
        : BALANCED_DOCTRINE_TS.trim()
  return {
    doctrine,
    directives: { ...DIRECTIVES_BY_STYLE[normalized] },
    strategy: STRATEGIES_BY_STYLE[normalized],
  }
}
