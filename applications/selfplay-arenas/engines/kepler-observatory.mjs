// Capability Engine Family #6: Kepler Observatory
// Active Scientific Experiment Design, Nonlinear Dynamical-Law System Identification,
// Conserved Invariant Discovery, Rival Model Falsification & Out-Of-Distribution Prediction.

import { hashString, makeRng } from '../core/contract.mjs'

export const FAMILY_ID = 'kepler-observatory'

export const FAMILY_META = {
  id: FAMILY_ID,
  title: 'Kepler Observatory',
  genre: 'Active Experiment Design & Nonlinear Dynamical-Law Discovery',
  description:
    'Rival observatories investigate a hidden coupled nonlinear dynamical system (coupled oscillator, Lotka-Volterra predator-prey, Michaelis-Menten saturating threshold, or bistable logistic map) under noisy telemetry. Teams calibrate sensors, design informative active trajectory probes across state space, regress exact continuous governing parameters, claim conserved invariants, falsify inaccurate rival laws at adversarial test points, and forecast unseen out-of-distribution trajectories.',
  mechanics: [
    'hidden-nonlinear-dynamical-laws',
    'active-experiment-design',
    'sensor-precision-calibration',
    'continuous-parameter-identification',
    'equilibrium-and-invariant-claims',
    'adversarial-model-falsification',
    'out-of-distribution-control-prediction',
  ],
  roles: ['observer', 'modeler', 'falsifier'],
  supportsGenericRegimes: false,
}

const FACTION_CATALOG = {
  kepler_guild: {
    id: 'kepler_guild',
    name: 'Kepler Guild',
    personality: 'Methodical active experimentalists calibrating sensors and regressing exact governing equations.',
  },
  lagrange_fellows: {
    id: 'lagrange_fellows',
    name: 'Lagrange Fellows',
    personality: 'Dynamical-systems theorists prioritizing conserved invariants and high-accuracy OOD forecasts.',
  },
  popper_auditors: {
    id: 'popper_auditors',
    name: 'Popper Auditors',
    personality: 'Relentless scientific falsifiers hunting adversarial test points that refute rival theories.',
  },
  tycho_array: {
    id: 'tycho_array',
    name: 'Tycho Array',
    personality: 'High-volume observational astronomers mapping broad initial conditions across phase space.',
  },
}

function makeFactions(specs) {
  return specs.map(([id, style]) => ({
    ...FACTION_CATALOG[id],
    style,
  }))
}

export const LAW_FAMILIES = [
  'coupled_oscillator',
  'lotka_predator_prey',
  'michaelis_threshold',
  'bistable_logistic',
]

export const WORLDS = [
  {
    id: 'kep-01-harmonic-pendulum',
    split: 'train',
    title: 'Harmonic Pendulum Vault',
    story: 'An anharmonic coupled resonator hums beneath noisy telemetry. Calibrating instrumentation reveals exact stiffness, damping, and cubic curvature.',
    objective: 'Identify the governing dynamical law family and parameters, falsify flawed claims, and nail both OOD forecasts.',
    maxTicks: 22,
    lawFamily: 'coupled_oscillator',
    noiseSigma: 0.045,
    startingBudget: 44,
    budgetPerTick: 9,
    factions: makeFactions([
      ['kepler_guild', 'balanced'],
      ['lagrange_fellows', 'kepler_scientist_pro'],
      ['popper_auditors', 'balanced'],
    ]),
  },
  {
    id: 'kep-02-predator-cycle',
    split: 'train',
    title: 'Lotka Orbital Ecology',
    story: 'Two coupled species oscillate around a hidden equilibrium inside a closed orbital terrarium.',
    objective: 'Design phase-space probes that disentangle growth and interaction rates and predict OOD population trajectories.',
    maxTicks: 24,
    lawFamily: 'lotka_predator_prey',
    noiseSigma: 0.05,
    startingBudget: 46,
    budgetPerTick: 9,
    factions: makeFactions([
      ['kepler_guild', 'balanced'],
      ['lagrange_fellows', 'kepler_scientist_pro'],
      ['popper_auditors', 'balanced'],
      ['tycho_array', 'kepler_scientist_pro'],
    ]),
  },
  {
    id: 'kep-03-enzyme-switch',
    split: 'train',
    title: 'Michaelis Threshold Reactor',
    story: 'A saturating biochemical feedback switch looks linear at low concentration and flatlines at high concentration—deceiving narrow probes.',
    objective: 'Probe both low and high regimes to fit the exact Michaelis-Menten half-saturation constant and max rate.',
    maxTicks: 24,
    lawFamily: 'michaelis_threshold',
    noiseSigma: 0.04,
    startingBudget: 46,
    budgetPerTick: 9,
    factions: makeFactions([
      ['tycho_array', 'balanced'],
      ['kepler_guild', 'kepler_scientist_pro'],
      ['popper_auditors', 'balanced'],
    ]),
  },
  {
    id: 'kep-04-bistable-horizon',
    split: 'train',
    title: 'Bistable Carrying Horizon',
    story: 'Coupled logistic basins approach a hidden carrying capacity while diffusive coupling pulls states together.',
    objective: 'Measure both growth rate and carrying capacity via multi-point trajectories and nail OOD predictions.',
    maxTicks: 24,
    lawFamily: 'bistable_logistic',
    noiseSigma: 0.045,
    startingBudget: 46,
    budgetPerTick: 9,
    factions: makeFactions([
      ['popper_auditors', 'balanced'],
      ['lagrange_fellows', 'kepler_scientist_pro'],
      ['kepler_guild', 'balanced'],
      ['tycho_array', 'balanced'],
    ]),
  },
  {
    id: 'kep-05-noisy-pulsar-ring',
    split: 'train',
    title: 'Noisy Pulsar Ring',
    story: 'Heavy atmospheric jitter masks the governing law unless teams invest early in sensor calibration and longer trajectories.',
    objective: 'Calibrate sensors first, separate true dynamical curvature from noise, and predict OOD trajectories accurately.',
    maxTicks: 26,
    lawFamily: 'coupled_oscillator',
    noiseSigma: 0.085,
    startingBudget: 48,
    budgetPerTick: 10,
    factions: makeFactions([
      ['kepler_guild', 'balanced'],
      ['lagrange_fellows', 'kepler_scientist_pro'],
      ['popper_auditors', 'balanced'],
    ]),
  },
  {
    id: 'kep-06-mystery-attractor-a',
    split: 'train',
    title: 'Mystery Attractor Alpha',
    story: 'An unclassified coupled system with unknown law family challenges observatories to run discriminating model-selection experiments.',
    objective: 'Compare candidate physical law families quantitatively by residual fit before publishing.',
    maxTicks: 24,
    lawFamily: 'auto',
    noiseSigma: 0.05,
    startingBudget: 46,
    budgetPerTick: 9,
    factions: makeFactions([
      ['kepler_guild', 'balanced'],
      ['lagrange_fellows', 'kepler_scientist_pro'],
      ['popper_auditors', 'balanced'],
      ['tycho_array', 'kepler_scientist_pro'],
    ]),
  },
  {
    id: 'kep-07-mystery-attractor-b',
    split: 'train',
    title: 'Mystery Attractor Beta',
    story: 'Tight telescope time forces surgical experiment design across widely separated initial conditions.',
    objective: 'Identify the hidden law with minimal probes and win falsification bounties.',
    maxTicks: 22,
    lawFamily: 'auto',
    noiseSigma: 0.045,
    startingBudget: 38,
    budgetPerTick: 8,
    factions: makeFactions([
      ['tycho_array', 'balanced'],
      ['kepler_guild', 'kepler_scientist_pro'],
      ['popper_auditors', 'balanced'],
    ]),
  },
  {
    id: 'kep-08-deep-saturation-lab',
    split: 'train',
    title: 'Deep Saturation Observatory',
    story: 'Steep saturation nonlinearity and high sensor jitter test precision Michaelis-Menten parameter regression.',
    objective: 'Calibrate sensors, sample across dynamic range, and nail both high-amplitude OOD forecasts.',
    maxTicks: 26,
    lawFamily: 'michaelis_threshold',
    noiseSigma: 0.075,
    startingBudget: 48,
    budgetPerTick: 10,
    factions: makeFactions([
      ['popper_auditors', 'balanced'],
      ['lagrange_fellows', 'kepler_scientist_pro'],
      ['kepler_guild', 'balanced'],
    ]),
  },
  {
    id: 'kep-09-predator-storm',
    split: 'train',
    title: 'Predator Phase Storm',
    story: 'High-amplitude Lotka cycles with noisy observations reward accurate equilibrium invariant discovery and rival falsification.',
    objective: 'Pinpoint exact predator-prey parameters, claim the fixed-point invariant, and refute inaccurate rivals.',
    maxTicks: 24,
    lawFamily: 'lotka_predator_prey',
    noiseSigma: 0.07,
    startingBudget: 46,
    budgetPerTick: 9,
    factions: makeFactions([
      ['kepler_guild', 'balanced'],
      ['lagrange_fellows', 'kepler_scientist_pro'],
      ['popper_auditors', 'balanced'],
      ['tycho_array', 'balanced'],
    ]),
  },
  {
    id: 'kep-10-grand-ephemeris',
    split: 'train',
    title: 'Grand Ephemeris Summit',
    story: 'Four observatories compete to identify an unknown nonlinear law under substantial noise and deliver pinpoint OOD control predictions.',
    objective: 'Outperform all rivals on law accuracy, invariant claims, falsification, and OOD forecast precision.',
    maxTicks: 26,
    lawFamily: 'auto',
    noiseSigma: 0.065,
    startingBudget: 48,
    budgetPerTick: 10,
    factions: makeFactions([
      ['kepler_guild', 'balanced'],
      ['lagrange_fellows', 'kepler_scientist_pro'],
      ['popper_auditors', 'balanced'],
      ['tycho_array', 'kepler_scientist_pro'],
    ]),
  },
  {
    id: 'kep-11-canary-telescope',
    split: 'sanity',
    title: 'Canary Telescope Bench',
    story: 'Low-noise coupled logistic law for clean, deterministic verification of active probing, regression, and OOD forecasting.',
    objective: 'Fit the hidden dynamical law and nail both OOD forecasts cleanly.',
    maxTicks: 20,
    lawFamily: 'bistable_logistic',
    noiseSigma: 0.03,
    startingBudget: 44,
    budgetPerTick: 9,
    factions: makeFactions([
      ['kepler_guild', 'balanced'],
      ['lagrange_fellows', 'kepler_scientist_pro'],
      ['popper_auditors', 'balanced'],
    ]),
  },
  {
    id: 'kep-12-hyperion-singularity',
    split: 'holdout',
    title: 'Hyperion Ephemeris Holdout',
    story: 'An unseen high-noise dynamical system with randomized law family and wide OOD forecast targets testing general scientific discovery.',
    objective: 'Discover the unseen dynamical law family, fit parameters accurately, and nail both unseen OOD forecasts.',
    maxTicks: 26,
    lawFamily: 'auto',
    noiseSigma: 0.065,
    startingBudget: 48,
    budgetPerTick: 10,
    factions: makeFactions([
      ['kepler_guild', 'balanced'],
      ['lagrange_fellows', 'kepler_scientist_pro'],
      ['popper_auditors', 'balanced'],
      ['tycho_array', 'kepler_scientist_pro'],
    ]),
  },
]

const DT = 0.25

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v
}

function r4(v) {
  return Math.round(v * 10000) / 10000
}

function gaussian(rng) {
  let u1 = rng()
  let u2 = rng()
  if (u1 < 1e-9) u1 = 1e-9
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2)
}

/** Exact single discrete-time dynamical step for any of the 4 physical law families. */
export function stepDynamicalLaw(family, params, x, y, dt = DT) {
  const { p1, p2, p3 } = params
  let nx = x
  let ny = y
  if (family === 'coupled_oscillator') {
    nx = clamp(x + dt * y, -8, 8)
    ny = clamp(y + dt * (-p1 * x - p2 * y + p3 * x * x * 0.15), -8, 8)
  } else if (family === 'lotka_predator_prey') {
    nx = clamp(x + dt * (p1 * x - p2 * x * y), 0.05, 8)
    ny = clamp(y + dt * (p3 * x * y - 0.5 * y), 0.05, 8)
  } else if (family === 'michaelis_threshold') {
    nx = clamp(x + dt * ((p1 * Math.abs(y)) / (p2 + Math.abs(y)) - 0.35 * x), 0.05, 8)
    ny = clamp(y + dt * (p3 * x - 0.4 * y), 0.05, 8)
  } else {
    // bistable_logistic
    nx = clamp(x + dt * (p1 * x * (1 - x / Math.max(0.5, p2)) + p3 * (y - x)), 0.05, 8)
    ny = clamp(y + dt * (0.45 * (x - y)), 0.05, 8)
  }
  return { x: r4(nx), y: r4(ny) }
}

/** Roll out `steps` deterministic steps of a dynamical law from (x0, y0). */
export function rolloutLaw(family, params, x0, y0, steps = 4) {
  let x = clamp(Number(x0) || 0, -6, 6)
  let y = clamp(Number(y0) || 0, -6, 6)
  const traj = [{ t: 0, x: r4(x), y: r4(y) }]
  for (let s = 1; s <= steps; s++) {
    const next = stepDynamicalLaw(family, params, x, y, DT)
    x = next.x
    y = next.y
    traj.push({ t: s, x, y })
  }
  return traj
}

function generateHiddenLaw(worldSpec, rng) {
  const family =
    worldSpec.lawFamily && worldSpec.lawFamily !== 'auto'
      ? worldSpec.lawFamily
      : LAW_FAMILIES[Math.floor(rng() * LAW_FAMILIES.length)]
  let p1, p2, p3, invariantVal
  if (family === 'coupled_oscillator') {
    p1 = r4(0.75 + rng() * 1.35)
    p2 = r4(0.1 + rng() * 0.35)
    p3 = r4((rng() - 0.5) * 0.8)
    invariantVal = r4(Math.sqrt(p1)) // natural angular frequency omega_0
  } else if (family === 'lotka_predator_prey') {
    p1 = r4(0.55 + rng() * 0.75)
    p2 = r4(0.35 + rng() * 0.55)
    p3 = r4(0.35 + rng() * 0.45)
    invariantVal = r4(0.5 / p3) // prey equilibrium x*
  } else if (family === 'michaelis_threshold') {
    p1 = r4(1.0 + rng() * 1.1)
    p2 = r4(0.5 + rng() * 0.9)
    p3 = r4(0.35 + rng() * 0.5)
    invariantVal = r4(p1) // Vmax saturation asymptote
  } else {
    p1 = r4(0.6 + rng() * 0.7)
    p2 = r4(2.2 + rng() * 2.2)
    p3 = r4(0.2 + rng() * 0.45)
    invariantVal = r4(p2) // carrying capacity K
  }

  // Two out-of-distribution (OOD) control prediction challenges outside standard small probes
  const oodStarts = [
    { id: 'OOD_0', x0: r4(2.8 + rng() * 1.2), y0: r4(0.6 + rng() * 0.9), steps: 5 },
    { id: 'OOD_1', x0: r4(0.7 + rng() * 0.8), y0: r4(2.6 + rng() * 1.2), steps: 5 },
  ]
  const oodChallenges = oodStarts.map((c) => {
    const traj = rolloutLaw(family, { p1, p2, p3 }, c.x0, c.y0, c.steps)
    const end = traj[traj.length - 1]
    return { ...c, trueEndX: end.x, trueEndY: end.y }
  })

  return { family, params: { p1, p2, p3 }, invariantVal, oodChallenges }
}

export function createWorld(worldSpec, seed = 1) {
  const numericSeed = (Number(seed) || 1) ^ hashString(worldSpec.id)
  const rng = makeRng(numericSeed)
  const law = generateHiddenLaw(worldSpec, rng)

  const factions = {}
  const factionOrder = []
  for (const fSpec of worldSpec.factions) {
    factionOrder.push(fSpec.id)
    factions[fSpec.id] = {
      id: fSpec.id,
      name: fSpec.name,
      personality: fSpec.personality,
      style: fSpec.style || 'balanced',
      budget: worldSpec.startingBudget,
      sensorSigma: worldSpec.noiseSigma,
      calibrations: 0,
      probeLog: [],
      lawPublished: false,
      invariantClaimed: false,
      oodSubmitted: {},
      mailbox: [],
      events: [],
      metrics: {
        lawScore: 0,
        lawFamilyCorrect: 0,
        invariantScore: 0,
        oodScore: 0,
        falsificationsWon: 0,
        falsificationsFailed: 0,
        probesRun: 0,
      },
    }
  }

  return {
    family: FAMILY_ID,
    worldId: worldSpec.id,
    title: worldSpec.title,
    objective: worldSpec.objective,
    tick: 0,
    maxTicks: worldSpec.maxTicks,
    budgetPerTick: worldSpec.budgetPerTick,
    rng,
    law,
    publishedLaws: [],
    nextLawSeq: 1,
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
  return Math.round(
    m.lawScore +
      m.invariantScore +
      m.oodScore +
      m.falsificationsWon * 28 -
      m.falsificationsFailed * 8,
  )
}

export function observeFaction(state, factionId) {
  const f = state.factions[factionId]
  if (!f) throw new Error(`Unknown factionId: ${factionId}`)

  const units = [
    { id: `${factionId}_obs`, role: 'observer', status: 'active', done: f.metrics.probesRun },
    { id: `${factionId}_mod`, role: 'modeler', status: 'active', done: f.metrics.lawFamilyCorrect },
    { id: `${factionId}_fal`, role: 'falsifier', status: 'active', done: f.metrics.falsificationsWon },
  ]

  // Expose OOD prediction challenge inputs cleanly (NEVER leak trueEndX, trueEndY, law.family, or law.params!)
  const nodes = state.law.oodChallenges.map((c) => ({
    id: c.id,
    x0: c.x0,
    y0: c.y0,
    steps: c.steps,
    submittedByMe: Boolean(f.oodSubmitted[c.id]),
  }))

  const visibleEnemies = state.factionOrder
    .filter((id) => id !== factionId)
    .map((id) => {
      const rf = state.factions[id]
      return {
        id: rf.id,
        name: rf.name,
        lawPublished: rf.lawPublished,
        probesRun: rf.metrics.probesRun,
        oodCount: Object.keys(rf.oodSubmitted).length,
      }
    })

  return {
    tick: state.tick,
    maxTicks: state.maxTicks,
    personality: f.personality,
    objective: state.objective,
    resources: {
      budget: f.budget,
      sensorSigma: r4(f.sensorSigma),
      calibrations: f.calibrations,
      probesRun: f.metrics.probesRun,
      lawPublished: f.lawPublished ? 1 : 0,
    },
    units,
    nodes,
    visibleEnemies,
    visibleAllies: [],
    mailbox: f.mailbox.slice(-10).map((m) => ({ ...m })),
    events: [...state.publicEvents.slice(-5), ...f.events.slice(-7)].slice(-10),
    score: computeFactionScore(state, factionId),
    extra: {
      dt: DT,
      candidateFamilies: [...LAW_FAMILIES],
      probeLog: f.probeLog.slice(-16).map((p) => ({
        tick: p.tick,
        x0: p.x0,
        y0: p.y0,
        steps: p.steps,
        sigma: p.sigma,
        points: p.points.map((pt) => ({ ...pt })),
      })),
      publishedLaws: state.publishedLaws.slice(-12).map((l) => ({
        id: l.id,
        ownerId: l.ownerId,
        family: l.family,
        p1: l.p1,
        p2: l.p2,
        p3: l.p3,
        falsified: l.falsified,
      })),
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
  let actionsUsed = 0
  const maxActionsPerTick = 3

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
        state.factions[rid].mailbox.push({ from: factionId, text, tick: state.tick, kind: String(act.meta?.kind || 'astro') })
        if (state.factions[rid].mailbox.length > 20) state.factions[rid].mailbox.shift()
      }
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (actionsUsed >= maxActionsPerTick) {
      rejectAt(idx, act, 'action_cap_exceeded')
      continue
    }

    if (type === 'probe_trajectory') {
      const x0 = clamp(Number(act.x ?? 1.0), 0.15, 5.0)
      const y0 = clamp(Number(act.y ?? 1.0), 0.15, 5.0)
      const steps = Math.max(2, Math.min(6, Math.round(Number(act.amount ?? 4))))
      const cost = 3 + Math.floor(steps / 2)
      if (f.budget < cost) {
        rejectAt(idx, act, 'insufficient_budget')
        continue
      }
      f.budget -= cost
      const clean = rolloutLaw(state.law.family, state.law.params, x0, y0, steps)
      const noisy = clean.map((pt, i) =>
        i === 0
          ? { t: 0, x: r4(pt.x), y: r4(pt.y) }
          : {
              t: pt.t,
              x: r4(pt.x + gaussian(state.rng) * f.sensorSigma),
              y: r4(pt.y + gaussian(state.rng) * f.sensorSigma),
            },
      )
      f.probeLog.push({ tick: state.tick, x0: r4(x0), y0: r4(y0), steps, sigma: r4(f.sensorSigma), points: noisy })
      if (f.probeLog.length > 28) f.probeLog.shift()
      f.metrics.probesRun++
      actionsUsed++
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'calibrate_sensor') {
      if (f.calibrations >= 2 || f.budget < 6) {
        rejectAt(idx, act, f.calibrations >= 2 ? 'max_calibrations_reached' : 'insufficient_budget')
        continue
      }
      f.budget -= 6
      f.calibrations++
      f.sensorSigma = Math.max(0.004, f.sensorSigma * 0.38)
      recordEvent(state, factionId, 'calibrate', `Calibrated observatory sensor (sigma=${r4(f.sensorSigma)}).`)
      actionsUsed++
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'publish_law') {
      const fam = String(act.item || '')
      const p1 = Number(act.meta?.p1)
      const p2 = Number(act.meta?.p2)
      const p3 = Number(act.meta?.p3)
      if (f.lawPublished || !LAW_FAMILIES.includes(fam) || !Number.isFinite(p1) || !Number.isFinite(p2) || !Number.isFinite(p3)) {
        rejectAt(idx, act, 'invalid_or_duplicate_law_claim')
        continue
      }
      f.lawPublished = true
      const trueLaw = state.law
      let scoreDelta = -22
      if (fam === trueLaw.family) {
        f.metrics.lawFamilyCorrect = 1
        const err =
          Math.abs(p1 - trueLaw.params.p1) +
          Math.abs(p2 - trueLaw.params.p2) +
          Math.abs(p3 - trueLaw.params.p3)
        scoreDelta = Math.round(Math.max(18, 92 - err * 45))
      }
      f.metrics.lawScore += scoreDelta
      const pub = {
        id: `LAW_${state.nextLawSeq++}`,
        ownerId: factionId,
        family: fam,
        p1: r4(p1),
        p2: r4(p2),
        p3: r4(p3),
        falsified: false,
      }
      state.publishedLaws.push(pub)
      const msg = `${f.name} published ${fam} law (${pub.p1}, ${pub.p2}, ${pub.p3}) -> ${scoreDelta >= 0 ? '+' : ''}${scoreDelta} pts.`
      recordEvent(state, factionId, 'publish_law', msg)
      recordEvent(state, null, 'publish_law', msg)
      events.push(msg)
      actionsUsed++
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'claim_invariant') {
      const val = Number(act.amount)
      if (f.invariantClaimed || !Number.isFinite(val) || f.budget < 3) {
        rejectAt(idx, act, 'invalid_invariant_claim')
        continue
      }
      f.budget -= 3
      f.invariantClaimed = true
      const relErr = Math.abs(val - state.law.invariantVal) / Math.max(0.25, Math.abs(state.law.invariantVal))
      const pts = relErr <= 0.12 ? 32 : relErr <= 0.25 ? 14 : -10
      f.metrics.invariantScore += pts
      actionsUsed++
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'falsify_law') {
      const lid = String(act.target || '')
      const pub = state.publishedLaws.find((l) => l.id === lid && l.ownerId !== factionId && !l.falsified)
      const x0 = clamp(Number(act.x ?? 2.2), 0.2, 5.0)
      const y0 = clamp(Number(act.y ?? 1.8), 0.2, 5.0)
      if (!pub || f.budget < 5) {
        rejectAt(idx, act, 'invalid_falsify_target_or_budget')
        continue
      }
      f.budget -= 5
      const trueTraj = rolloutLaw(state.law.family, state.law.params, x0, y0, 4)
      const predTraj = rolloutLaw(pub.family, { p1: pub.p1, p2: pub.p2, p3: pub.p3 }, x0, y0, 4)
      const te = trueTraj[trueTraj.length - 1]
      const pe = predTraj[predTraj.length - 1]
      const div = Math.hypot(te.x - pe.x, te.y - pe.y)
      if (div >= 0.35) {
        pub.falsified = true
        f.metrics.falsificationsWon++
        const msg = `${f.name} FALSIFIED ${pub.id} (${pub.family}) at (${r4(x0)},${r4(y0)}), divergence=${r4(div)}!`
        recordEvent(state, factionId, 'falsify_win', msg)
        recordEvent(state, null, 'falsify_win', msg)
        events.push(msg)
      } else {
        f.metrics.falsificationsFailed++
      }
      actionsUsed++
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'predict_ood') {
      const cid = String(act.target || '')
      const ch = state.law.oodChallenges.find((c) => c.id === cid)
      const px = Number(act.x)
      const py = Number(act.y)
      if (!ch || f.oodSubmitted[cid] || !Number.isFinite(px) || !Number.isFinite(py) || f.budget < 3) {
        rejectAt(idx, act, 'invalid_ood_submission')
        continue
      }
      f.budget -= 3
      f.oodSubmitted[cid] = true
      const err = Math.hypot(px - ch.trueEndX, py - ch.trueEndY)
      const pts = Math.round(Math.max(-8, 56 - err * 28))
      f.metrics.oodScore += pts
      recordEvent(state, factionId, 'ood_result', `OOD ${cid} forecast err=${r4(err)} -> ${pts >= 0 ? '+' : ''}${pts} pts.`)
      actionsUsed++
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
  state.tick += 1
  for (const fid of state.factionOrder) {
    const f = state.factions[fid]
    f.budget = Math.min(80, f.budget + state.budgetPerTick)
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
      metrics: { ...f.metrics, sensorSigma: r4(f.sensorSigma) },
    }
  })
  raw.sort((a, b) => b.score - a.score || b.metrics.oodScore - a.metrics.oodScore || a.factionId.localeCompare(b.factionId))
  const standings = raw.map((r, i) => ({ ...r, rank: i + 1 }))
  const winner = standings[0]
  const runner = standings[1]
  return {
    standings,
    winnerId: winner.factionId,
    summary: `${state.title} (${state.law.family}): ${winner.name} wins (${winner.score} pts, law=${winner.metrics.lawScore}, ood=${winner.metrics.oodScore}) over ${runner?.name ?? 'field'} (${runner?.score ?? 0} pts).`,
  }
}

// ============================================================================
// Baseline Doctrines: Active Calibrated System-ID Scientist Strong vs Uncalibrated Balanced vs Weak Guesser
// ============================================================================

const STRONG_DOCTRINE_TS = `
const actions: ActionProposal[] = [];
const challenges = ctx.nodes || [];
const extra = ctx.extra || {};
const dt = Number(extra.dt || 0.25);
const probeLog = extra.probeLog || [];
const pubLaws = extra.publishedLaws || [];
let budget = Number(ctx.resources.budget || 0);
const calibs = Number(ctx.resources.calibrations || 0);
const published = Number(ctx.resources.lawPublished || 0) > 0;

if (!ctx.state.init) {
  ctx.state.init = true;
  ctx.state.probeIdx = 0;
  ctx.state.claimedInv = false;
  ctx.state.bestModel = null;
}

// Build transition dataset (x_t, y_t) -> (x_{t+1}, y_{t+1}) from all calibrated probes
const transitions: Array<{ x: number; y: number; nx: number; ny: number; w: number }> = [];
for (let i = 0; i < probeLog.length; i++) {
  const pts = probeLog[i].points || [];
  const w = 1 / Math.max(0.005, Number(probeLog[i].sigma || 0.05));
  for (let j = 0; j < pts.length - 1; j++) {
    transitions.push({
      x: Number(pts[j].x),
      y: Number(pts[j].y),
      nx: Number(pts[j + 1].x),
      ny: Number(pts[j + 1].y),
      w,
    });
  }
}

function solveLinear3(rows: Array<[number, number, number, number, number]>): [number, number, number] {
  // Weighted 3x3 normal equations A^T W A x = A^T W b via Gaussian elimination
  const A = [[1e-6, 0, 0], [0, 1e-6, 0], [0, 0, 1e-6]];
  const b = [0, 0, 0];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const w = r[4];
    for (let u = 0; u < 3; u++) {
      b[u] += w * r[u] * r[3];
      for (let v = 0; v < 3; v++) A[u][v] += w * r[u] * r[v];
    }
  }
  const M = A.map((row, idx) => [...row, b[idx]]);
  for (let col = 0; col < 3; col++) {
    let piv = col;
    for (let r = col + 1; r < 3; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    const tmp = M[col]; M[col] = M[piv]; M[piv] = tmp;
    const d = Math.abs(M[col][col]) > 1e-9 ? M[col][col] : 1e-9;
    for (let c = col; c < 4; c++) M[col][c] /= d;
    for (let r = 0; r < 3; r++) {
      if (r === col) continue;
      const f = M[r][col];
      for (let c = col; c < 4; c++) M[r][c] -= f * M[col][c];
    }
  }
  return [M[0][3], M[1][3], M[2][3]];
}

function stepModel(fam: string, p1: number, p2: number, p3: number, x: number, y: number): [number, number] {
  const cl = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
  if (fam === 'coupled_oscillator') {
    return [cl(x + dt * y, -8, 8), cl(y + dt * (-p1 * x - p2 * y + p3 * x * x * 0.15), -8, 8)];
  }
  if (fam === 'lotka_predator_prey') {
    return [cl(x + dt * (p1 * x - p2 * x * y), 0.05, 8), cl(y + dt * (p3 * x * y - 0.5 * y), 0.05, 8)];
  }
  if (fam === 'michaelis_threshold') {
    return [cl(x + dt * ((p1 * Math.abs(y)) / (p2 + Math.abs(y)) - 0.35 * x), 0.05, 8), cl(y + dt * (p3 * x - 0.4 * y), 0.05, 8)];
  }
  return [cl(x + dt * (p1 * x * (1 - x / Math.max(0.5, p2)) + p3 * (y - x)), 0.05, 8), cl(y + dt * (0.45 * (x - y)), 0.05, 8)];
}

function fitAllModels() {
  if (transitions.length < 8) return null;
  const models: Array<{ fam: string; p1: number; p2: number; p3: number; mse: number }> = [];

  // 1. coupled_oscillator: dy/dt = -p1*x - p2*y + p3*(0.15*x^2)
  const oscRows = transitions.map((t): [number, number, number, number, number] => [-t.x, -t.y, 0.15 * t.x * t.x, (t.ny - t.y) / dt, t.w]);
  const [op1, op2, op3] = solveLinear3(oscRows);
  models.push({ fam: 'coupled_oscillator', p1: op1, p2: op2, p3: op3, mse: 0 });

  // 2. lotka_predator_prey: dx/dt = p1*x - p2*x*y; dy/dt + 0.5*y = p3*x*y
  const lvRows = transitions.map((t): [number, number, number, number, number] => [t.x, -t.x * t.y, 0, (t.nx - t.x) / dt, t.w]);
  const [lp1, lp2] = solveLinear3(lvRows);
  let num3 = 0, den3 = 1e-6;
  for (let i = 0; i < transitions.length; i++) {
    const t = transitions[i];
    const xy = t.x * t.y;
    num3 += t.w * xy * ((t.ny - t.y) / dt + 0.5 * t.y);
    den3 += t.w * xy * xy;
  }
  models.push({ fam: 'lotka_predator_prey', p1: lp1, p2: lp2, p3: num3 / den3, mse: 0 });

  // 3. michaelis_threshold: 1D grid over Km (p2 in 0.4..1.5) + exact linear Vmax (p1) & p3
  let numM3 = 0, denM3 = 1e-6;
  for (let i = 0; i < transitions.length; i++) {
    const t = transitions[i];
    numM3 += t.w * t.x * ((t.ny - t.y) / dt + 0.4 * t.y);
    denM3 += t.w * t.x * t.x;
  }
  const mp3 = numM3 / denM3;
  let bestMp1 = 1.4, bestMp2 = 0.8, bestMMse = 1e9;
  for (let km = 0.4; km <= 1.55; km += 0.05) {
    let n1 = 0, d1 = 1e-6;
    for (let i = 0; i < transitions.length; i++) {
      const t = transitions[i];
      const f = Math.abs(t.y) / (km + Math.abs(t.y));
      n1 += t.w * f * ((t.nx - t.x) / dt + 0.35 * t.x);
      d1 += t.w * f * f;
    }
    const vm = n1 / d1;
    let err = 0;
    for (let i = 0; i < transitions.length; i++) {
      const t = transitions[i];
      const pred = (vm * Math.abs(t.y)) / (km + Math.abs(t.y)) - 0.35 * t.x;
      const r = pred - (t.nx - t.x) / dt;
      err += t.w * r * r;
    }
    if (err < bestMMse) { bestMMse = err; bestMp1 = vm; bestMp2 = km; }
  }
  models.push({ fam: 'michaelis_threshold', p1: bestMp1, p2: bestMp2, p3: mp3, mse: 0 });

  // 4. bistable_logistic: dx/dt = p1*x - (p1/p2)*x^2 + p3*(y - x)
  const logRows = transitions.map((t): [number, number, number, number, number] => [t.x, -t.x * t.x, t.y - t.x, (t.nx - t.x) / dt, t.w]);
  const [bp1, bRatio, bp3] = solveLinear3(logRows);
  const bp2 = Math.abs(bRatio) > 0.05 ? Math.max(0.6, Math.min(8, bp1 / bRatio)) : 3.0;
  models.push({ fam: 'bistable_logistic', p1: bp1, p2: bp2, p3: bp3, mse: 0 });

  // Score all 4 families strictly on full 2D one-step prediction MSE!
  for (let m = 0; m < models.length; m++) {
    const md = models[m];
    let mse = 0, wSum = 0;
    for (let i = 0; i < transitions.length; i++) {
      const t = transitions[i];
      const [px, py] = stepModel(md.fam, md.p1, md.p2, md.p3, t.x, t.y);
      const e = (px - t.nx) * (px - t.nx) + (py - t.ny) * (py - t.ny);
      mse += t.w * e;
      wSum += t.w;
    }
    md.mse = mse / Math.max(1e-6, wSum);
  }
  models.sort((a, b) => a.mse - b.mse);
  return models[0];
}

const best = fitAllModels();
if (best) ctx.state.bestModel = best;

const obsMode = await ctx.delegate(
  'observer',
  'Choose scientific discovery step this tick',
  ['calibrate_first', 'active_probe', 'publish_and_forecast'],
  { calibs, transCount: transitions.length, published: published ? 1 : 0, budget }
);

const falMode = await ctx.delegate(
  'falsifier',
  'Should we test and falsify rival published laws?',
  ['falsify_divergent', 'skip_falsify'],
  { rivalLaws: pubLaws.filter((l: any) => l.ownerId !== ctx.factionId && !l.falsified).length, hasModel: best ? 1 : 0 }
);

let used = 0;

// 1. Calibrate sensor twice early for crystal-clear derivatives!
if (calibs < 2 && budget >= 6 && used < 3 && (obsMode === 'calibrate_first' || ctx.tick < 3)) {
  actions.push(ctx.act('calibrate_sensor', { amount: 1 }));
  budget -= 6;
  used++;
}

// 2. Run D-optimal diverse active probes across state space (low, high-x, high-y, balanced)!
const probePlan: Array<[number, number]> = [[1.1, 0.7], [2.6, 0.8], [0.8, 2.5], [2.2, 2.1]];
while (ctx.state.probeIdx < probePlan.length && calibs >= 1 && budget >= 5 && used < 3) {
  const [px, py] = probePlan[ctx.state.probeIdx++];
  actions.push(ctx.act('probe_trajectory', { x: px, y: py, amount: 5 }));
  budget -= 5;
  used++;
}

// 3. Publish exact fitted law + conserved invariant once we have >= 12 transitions!
if (best && transitions.length >= 12 && !published && used < 3) {
  actions.push(ctx.act('publish_law', {
    item: best.fam,
    meta: {
      p1: Math.round(best.p1 * 1000) / 1000,
      p2: Math.round(best.p2 * 1000) / 1000,
      p3: Math.round(best.p3 * 1000) / 1000,
    },
  }));
  used++;
}
if (best && transitions.length >= 12 && !ctx.state.claimedInv && budget >= 3 && used < 3) {
  let invVal = best.p1;
  if (best.fam === 'coupled_oscillator') invVal = Math.sqrt(Math.max(0.1, best.p1));
  else if (best.fam === 'lotka_predator_prey') invVal = 0.5 / Math.max(0.1, best.p3);
  else if (best.fam === 'michaelis_threshold') invVal = best.p1;
  else invVal = best.p2;
  ctx.state.claimedInv = true;
  actions.push(ctx.act('claim_invariant', { item: 'characteristic_invariant', amount: Math.round(invVal * 1000) / 1000 }));
  budget -= 3;
  used++;
}

// 4. Solve OOD prediction challenges by forward-integrating our fitted model!
if (best && transitions.length >= 12 && budget >= 3 && used < 3) {
  for (let ci = 0; ci < challenges.length && used < 3 && budget >= 3; ci++) {
    const ch = challenges[ci];
    if (ch.submittedByMe) continue;
    let cx = Number(ch.x0), cy = Number(ch.y0);
    const steps = Number(ch.steps || 5);
    for (let s = 0; s < steps; s++) {
      const nxt = stepModel(best.fam, best.p1, best.p2, best.p3, cx, cy);
      cx = nxt[0]; cy = nxt[1];
    }
    actions.push(ctx.act('predict_ood', { target: String(ch.id), x: Math.round(cx * 1000) / 1000, y: Math.round(cy * 1000) / 1000 }));
    budget -= 3;
    used++;
  }
}

// 5. Falsify inaccurate rival laws by selecting an adversarial test point where rival diverges from our model!
if (best && falMode === 'falsify_divergent' && budget >= 5 && used < 3) {
  for (let li = 0; li < pubLaws.length && used < 3 && budget >= 5; li++) {
    const rl = pubLaws[li];
    if (rl.ownerId === ctx.factionId || rl.falsified) continue;
    // Check divergence at candidate test point (3.0, 2.0)
    let ax = 3.0, ay = 2.0, bx = 3.0, by = 2.0;
    for (let s = 0; s < 4; s++) {
      [ax, ay] = stepModel(best.fam, best.p1, best.p2, best.p3, ax, ay);
      [bx, by] = stepModel(String(rl.family), Number(rl.p1), Number(rl.p2), Number(rl.p3), bx, by);
    }
    if (Math.hypot(ax - bx, ay - by) >= 0.45) {
      actions.push(ctx.act('falsify_law', { target: String(rl.id), x: 3.0, y: 2.0 }));
      budget -= 5;
      used++;
    }
  }
}

return actions;
`

// Balanced Baseline: takes 2 uncalibrated probes, fits a rough linear extrapolation for OOD without full 4-family regression
const BALANCED_DOCTRINE_TS = `
const actions: ActionProposal[] = [];
const challenges = ctx.nodes || [];
const extra = ctx.extra || {};
const probeLog = extra.probeLog || [];
let budget = Number(ctx.resources.budget || 0);
const published = Number(ctx.resources.lawPublished || 0) > 0;

const pick = await ctx.delegate(
  'observer',
  'Choose observation action',
  ['probe_mid', 'submit_linear_guess'],
  { probes: probeLog.length, tick: ctx.tick }
);

if (probeLog.length < 2 && budget >= 5) {
  actions.push(ctx.act('probe_trajectory', { x: 1.2 + probeLog.length, y: 1.1, amount: 4 }));
  budget -= 5;
}
if (!published && probeLog.length >= 2) {
  // Simple heuristic: check if y turns negative -> oscillator, else bistable_logistic
  const pts = probeLog[0].points || [];
  const hasNeg = pts.some((p: any) => Number(p.y) < 0);
  const fam = hasNeg ? 'coupled_oscillator' : 'bistable_logistic';
  actions.push(ctx.act('publish_law', { item: fam, meta: { p1: 1.0, p2: 1.5, p3: 0.3 } }));
}
if (probeLog.length >= 2 && budget >= 3 && pick === 'submit_linear_guess') {
  const ch = challenges.find((c: any) => !c.submittedByMe);
  if (ch) {
    // Naive persistence / gentle decay forecast
    actions.push(ctx.act('predict_ood', { target: String(ch.id), x: Number(ch.x0) * 0.85, y: Number(ch.y0) * 0.85 }));
  }
}
return actions;
`

// Weak Baseline: never calibrates, guesses constant wrong law & constant (0.5, 0.5) OOD predictions!
const WEAK_DOCTRINE_TS = `
const actions: ActionProposal[] = [];
const challenges = ctx.nodes || [];
let budget = Number(ctx.resources.budget || 0);
const published = Number(ctx.resources.lawPublished || 0) > 0;

const pick = await ctx.delegate(
  'observer',
  'Guess now?',
  ['blind_guess', 'tiny_probe'],
  { tick: ctx.tick }
);

if (ctx.tick === 0 && budget >= 4) {
  actions.push(ctx.act('probe_trajectory', { x: 0.5, y: 0.5, amount: 2 }));
}
if (!published && (ctx.tick >= 2 || pick === 'blind_guess')) {
  actions.push(ctx.act('publish_law', { item: 'michaelis_threshold', meta: { p1: 4.5, p2: 0.1, p3: 2.5 } }));
}
const openC = challenges.find((c: any) => !c.submittedByMe);
if (openC && budget >= 3 && ctx.tick >= 4) {
  actions.push(ctx.act('predict_ood', { target: String(openC.id), x: 0.2, y: 0.2 }));
}
return actions;
`

const DIRECTIVES_BY_STYLE = {
  weak_baseline: {
    observer: 'Prioritize blind_guess immediately without calibrating or probing.',
    modeler: 'Guess constant parameters.',
    falsifier: 'Never falsify rival models.',
  },
  balanced: {
    observer: 'When probes < 2 prioritize probe_mid; when probes >= 2 prioritize submit_linear_guess.',
    modeler: 'Fit rough heuristic parameters.',
    falsifier: 'Skip falsification.',
  },
  kepler_scientist_pro: {
    observer:
      'When calibs < 2 prioritize calibrate_first; when transCount < 12 prioritize active_probe; otherwise prioritize publish_and_forecast.',
    modeler:
      'Always fit all four candidate dynamical families via least-squares before publishing or predicting OOD.',
    falsifier:
      'When rivalLaws > 0 prioritize falsify_divergent using adversarial high-amplitude test points.',
  },
}

const STRATEGIES_BY_STYLE = {
  weak_baseline: '# Blind Guesser\nPublishes uncalibrated guesses and static OOD forecasts without fitting dynamics.\n',
  balanced: '# Heuristic Observer\nRuns two uncalibrated probes and submits rough persistence forecasts.\n',
  kepler_scientist_pro: '# Calibrated Active System-ID Scientist\nCalibrates sensors, executes diverse phase-space probes, regresses all 4 nonlinear families, nails OOD forecasts, and falsifies inaccurate rival models.\n',
}

export function baselineCodebase(worldSpec, factionId, style = 'balanced') {
  const normalized = DIRECTIVES_BY_STYLE[style] ? style : 'balanced'
  const doctrine =
    normalized === 'weak_baseline'
      ? WEAK_DOCTRINE_TS.trim()
      : normalized === 'kepler_scientist_pro'
        ? STRONG_DOCTRINE_TS.trim()
        : BALANCED_DOCTRINE_TS.trim()
  return {
    doctrine,
    directives: { ...DIRECTIVES_BY_STYLE[normalized] },
    strategy: STRATEGIES_BY_STYLE[normalized],
  }
}
