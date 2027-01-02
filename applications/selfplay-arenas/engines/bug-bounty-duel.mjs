// Capability Engine Family #3: Bug Bounty Duel
// Competitive Red/Blue Differential Fuzzing, Branch-Distance Guided Counterexample Search,
// Fault Localization & Regression-Safe Minimal Patch Hardening.

import { hashString, makeRng } from '../core/contract.mjs'

export const FAMILY_ID = 'bug-bounty-duel'

export const FAMILY_META = {
  id: FAMILY_ID,
  title: 'Bug Bounty Duel',
  genre: 'Differential Fuzzing, Fault Localization & Invariant Hardening',
  description:
    'Rival security engineering squads race to uncover hidden software bugs across parameterized target modules (arithmetic boundary overflows, FSM invariant violations, parser framing bugs, and concurrency race schedules). Squads run branch-distance-guided fuzz probes, differential oracle traces, fault-localization claims, minimal crashing PoCs, and regression-safe guard patches—while challenging flawed or over-broad rival patches.',
  mechanics: [
    'branch-distance-guided-fuzzing',
    'differential-oracle-tracing',
    'fault-localization-hypotheses',
    'minimal-counterexample-pocs',
    'regression-safe-patch-guards',
    'overbroad-patch-regression-penalties',
    'adversarial-guard-challenges',
  ],
  roles: ['fuzzer', 'debugger', 'patch_auditor'],
  supportsGenericRegimes: false,
}

const FACTION_CATALOG = {
  zero_day_lab: {
    id: 'zero_day_lab',
    name: 'Zero-Day Lab',
    personality: 'Relentless coverage-guided fuzzers minimizing branch distance to mint first-blood PoCs.',
  },
  formal_patch: {
    id: 'formal_patch',
    name: 'Formal Patch Guild',
    personality: 'Precision root-cause debuggers shipping minimal invariant guards with zero benign regressions.',
  },
  red_auditors: {
    id: 'red_auditors',
    name: 'Red Auditors',
    personality: 'Adversarial verifiers hunting rival patch bypasses and over-broad regression flaws.',
  },
  canary_sec: {
    id: 'canary_sec',
    name: 'Canary SecOps',
    personality: 'Balanced AppSec engineers blending differential tracing with rapid bug hardening.',
  },
}

function makeFactions(specs) {
  return specs.map(([id, style]) => ({
    ...FACTION_CATALOG[id],
    style,
  }))
}

const FAULT_CLASSES = ['arith_overflow', 'fsm_invariant', 'parser_edge', 'race_schedule']
const LINE_BANDS = ['entry', 'middle', 'exit']
const PROBE_MODES = ['std', 'framed', 'async']
const GUARD_SPECS = [
  'check_arith_bounds',
  'enforce_fsm_order',
  'clamp_parser_frame',
  'serialize_race_lock',
  'block_all_inputs',
]

const FAULT_TO_GUARD = {
  arith_overflow: 'check_arith_bounds',
  fsm_invariant: 'enforce_fsm_order',
  parser_edge: 'clamp_parser_frame',
  race_schedule: 'serialize_race_lock',
}

export const WORLDS = [
  {
    id: 'bug-01-boundary-kernel',
    split: 'train',
    title: 'Boundary Kernel Audit',
    story: 'Four core microservices conceal distinct arithmetic, FSM, parser, and concurrency defects behind opaque branch-distance feedback.',
    objective: 'Discover crashing PoCs via branch-distance guidance, localize each fault class, and deploy regression-safe guards.',
    maxTicks: 24,
    moduleCount: 4,
    startingBudget: 44,
    budgetPerTick: 10,
    factions: makeFactions([
      ['zero_day_lab', 'balanced'],
      ['formal_patch', 'fuzz_auditor_pro'],
      ['red_auditors', 'balanced'],
    ]),
  },
  {
    id: 'bug-02-parser-gauntlet',
    split: 'train',
    title: 'Protocol Parser Gauntlet',
    story: 'Five wire-format parsers and state machines harbor subtle length-escape bugs and hidden mode switches.',
    objective: 'Use differential traces to classify bugs cleanly and ship minimal guards without breaking benign traffic.',
    maxTicks: 26,
    moduleCount: 5,
    startingBudget: 48,
    budgetPerTick: 11,
    factions: makeFactions([
      ['zero_day_lab', 'balanced'],
      ['formal_patch', 'fuzz_auditor_pro'],
      ['red_auditors', 'balanced'],
      ['canary_sec', 'fuzz_auditor_pro'],
    ]),
  },
  {
    id: 'bug-03-race-foundry',
    split: 'train',
    title: 'Concurrency Race Foundry',
    story: 'Five concurrent ledger modules conceal narrow thread-interleaving windows alongside arithmetic wraparound edge cases.',
    objective: 'Pinpoint exact race timing vectors and harden every module with minimal serialization guards.',
    maxTicks: 26,
    moduleCount: 5,
    startingBudget: 48,
    budgetPerTick: 11,
    factions: makeFactions([
      ['red_auditors', 'balanced'],
      ['formal_patch', 'fuzz_auditor_pro'],
      ['zero_day_lab', 'balanced'],
    ]),
  },
  {
    id: 'bug-04-six-module-monorepo',
    split: 'train',
    title: 'Six-Module Monorepo',
    story: 'Six heterogeneous services ship tomorrow. Four security teams race for first-finder PoC bounties and clean invariant patches.',
    objective: 'Maximize verified PoCs, exact fault localizations, and regression-free guards across all 6 modules.',
    maxTicks: 28,
    moduleCount: 6,
    startingBudget: 52,
    budgetPerTick: 12,
    factions: makeFactions([
      ['zero_day_lab', 'balanced'],
      ['formal_patch', 'fuzz_auditor_pro'],
      ['red_auditors', 'balanced'],
      ['canary_sec', 'fuzz_auditor_pro'],
    ]),
  },
  {
    id: 'bug-05-lean-fuzz-budget',
    split: 'train',
    title: 'Lean Fuzz Budget',
    story: 'Tight compute quotas punish blind random fuzzing; only disciplined coordinate descent on branch distance finds all 4 crashes.',
    objective: 'Minimize wasted probes by descending branch distance directly to zero.',
    maxTicks: 24,
    moduleCount: 4,
    startingBudget: 34,
    budgetPerTick: 8,
    factions: makeFactions([
      ['canary_sec', 'balanced'],
      ['formal_patch', 'fuzz_auditor_pro'],
      ['red_auditors', 'balanced'],
    ]),
  },
  {
    id: 'bug-06-patch-warfare',
    split: 'train',
    title: 'Patch Warfare Arena',
    story: 'Rivals rush over-broad filters into production. Auditing and challenging flawed rival guards earns massive bounties.',
    objective: 'Combine zero-regression self-patching with surgical challenges against flawed rival guards.',
    maxTicks: 26,
    moduleCount: 5,
    startingBudget: 48,
    budgetPerTick: 11,
    factions: makeFactions([
      ['red_auditors', 'balanced'],
      ['formal_patch', 'fuzz_auditor_pro'],
      ['canary_sec', 'balanced'],
    ]),
  },
  {
    id: 'bug-07-crypto-fsm-vault',
    split: 'train',
    title: 'Crypto FSM Vault',
    story: 'Five cryptographic handshake state machines require exact `(x, y, mode)` tuples to expose invalid-state transitions.',
    objective: 'Cover all probe modes systematically and lock down every FSM invariant cleanly.',
    maxTicks: 26,
    moduleCount: 5,
    startingBudget: 48,
    budgetPerTick: 11,
    factions: makeFactions([
      ['zero_day_lab', 'balanced'],
      ['formal_patch', 'fuzz_auditor_pro'],
      ['red_auditors', 'balanced'],
      ['canary_sec', 'balanced'],
    ]),
  },
  {
    id: 'bug-08-deep-overflow-stack',
    split: 'train',
    title: 'Deep Overflow Stack',
    story: 'Wide parameter ranges hide narrow arithmetic boundary crashes across six low-level numerical routines.',
    objective: 'Use branch-distance slopes to locate high-range boundary bugs without exhausting budget.',
    maxTicks: 28,
    moduleCount: 6,
    startingBudget: 52,
    budgetPerTick: 12,
    factions: makeFactions([
      ['formal_patch', 'balanced'],
      ['zero_day_lab', 'fuzz_auditor_pro'],
      ['red_auditors', 'balanced'],
    ]),
  },
  {
    id: 'bug-09-zero-day-sprint',
    split: 'train',
    title: 'Zero-Day Sprint',
    story: 'Fast 22-tick disclosure window awards steep first-finder bonuses to whoever converts fuzz traces into verified PoCs first.',
    objective: 'Be first to discover PoCs and ship clean invariant guards before the disclosure timer expires.',
    maxTicks: 22,
    moduleCount: 4,
    startingBudget: 46,
    budgetPerTick: 11,
    factions: makeFactions([
      ['zero_day_lab', 'balanced'],
      ['formal_patch', 'fuzz_auditor_pro'],
      ['canary_sec', 'balanced'],
    ]),
  },
  {
    id: 'bug-10-enterprise-release',
    split: 'train',
    title: 'Enterprise Release Gate',
    story: 'Six mission-critical modules spanning all four fault families undergo final pre-release red/blue hardening.',
    objective: 'Achieve complete PoC, localization, and regression-safe guard coverage across all 6 modules.',
    maxTicks: 28,
    moduleCount: 6,
    startingBudget: 54,
    budgetPerTick: 12,
    factions: makeFactions([
      ['zero_day_lab', 'balanced'],
      ['formal_patch', 'fuzz_auditor_pro'],
      ['red_auditors', 'balanced'],
      ['canary_sec', 'fuzz_auditor_pro'],
    ]),
  },
  {
    id: 'bug-11-canary-sandbox',
    split: 'sanity',
    title: 'Canary Bug Sandbox',
    story: 'Four clean target modules (one per fault class) designed for deterministic verification of fuzzing, tracing, and minimal patching.',
    objective: 'Crack all four fault classes cleanly with zero benign regressions.',
    maxTicks: 22,
    moduleCount: 4,
    startingBudget: 46,
    budgetPerTick: 11,
    factions: makeFactions([
      ['zero_day_lab', 'balanced'],
      ['formal_patch', 'fuzz_auditor_pro'],
      ['red_auditors', 'balanced'],
    ]),
  },
  {
    id: 'bug-12-sovereign-audit',
    split: 'holdout',
    title: 'Sovereign Security Audit',
    story: 'An unseen six-module production stack with randomized secret trigger thresholds, modes, and line bands across all four fault classes.',
    objective: 'Generalize branch-distance search, differential localization, and minimal guard synthesis to unseen modules.',
    maxTicks: 28,
    moduleCount: 6,
    startingBudget: 52,
    budgetPerTick: 12,
    factions: makeFactions([
      ['zero_day_lab', 'balanced'],
      ['formal_patch', 'fuzz_auditor_pro'],
      ['red_auditors', 'balanced'],
      ['canary_sec', 'fuzz_auditor_pro'],
    ]),
  },
]

function evaluateModuleVector(mod, x, y, mode) {
  const nx = Math.round(Number(x) || 0)
  const ny = Math.round(Number(y) || 0)
  const m = PROBE_MODES.includes(mode) ? mode : 'std'
  const dx = Math.abs(nx - mod.secretX)
  const dy = Math.abs(ny - mod.secretY)
  const dm = m === mod.secretMode ? 0 : 3
  const dist = dx + dy + dm
  const crashed = dist === 0
  return {
    crashed,
    branchDistance: dist,
    x: nx,
    y: ny,
    mode: m,
    traceSig: `tr_${hashString(`${mod.id}:${nx}:${ny}:${m}:${crashed}`).toString(16).slice(0, 6)}`,
  }
}

function generateModules(worldSpec, rng) {
  const modules = []
  for (let i = 0; i < worldSpec.moduleCount; i++) {
    const faultClass = FAULT_CLASSES[i % FAULT_CLASSES.length]
    const lineBand = LINE_BANDS[Math.floor(rng() * LINE_BANDS.length)]
    const secretMode =
      faultClass === 'parser_edge'
        ? 'framed'
        : faultClass === 'race_schedule'
          ? 'async'
          : PROBE_MODES[Math.floor(rng() * 2)]
    // Bounded integer domain [0..40] x [0..20] so coordinate/binary search converges fast & deterministically!
    const secretX = 4 + Math.floor(rng() * 34)
    const secretY = 2 + Math.floor(rng() * 17)
    modules.push({
      id: `MOD_${i}`,
      name: `Service_${i}`,
      xMin: 0,
      xMax: 40,
      yMin: 0,
      yMax: 20,
      faultClass,
      lineBand,
      secretX,
      secretY,
      secretMode,
      correctGuard: FAULT_TO_GUARD[faultClass],
      firstPocBy: null,
      firstGuardBy: null,
    })
  }
  return modules
}

export function createWorld(worldSpec, seed = 1) {
  const numericSeed = (Number(seed) || 1) ^ hashString(worldSpec.id)
  const rng = makeRng(numericSeed)
  const modules = generateModules(worldSpec, rng)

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
      probeLog: [],
      diffLog: [],
      pocsFound: {},
      localized: {},
      guardsDeployed: {},
      mailbox: [],
      events: [],
      metrics: {
        pocsVerified: 0,
        firstBloodPocs: 0,
        falsePocs: 0,
        localizationsCorrect: 0,
        localizationsWrong: 0,
        cleanGuards: 0,
        regressionGuards: 0,
        wrongGuards: 0,
        challengesWon: 0,
        challengesFailed: 0,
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
    modules,
    publicGuards: [],
    nextGuardSeq: 1,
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
    m.pocsVerified * 42 +
      m.firstBloodPocs * 14 +
      m.localizationsCorrect * 26 +
      m.cleanGuards * 38 +
      m.challengesWon * 22 -
      m.falsePocs * 16 -
      m.localizationsWrong * 12 -
      m.regressionGuards * 24 -
      m.wrongGuards * 14 -
      m.challengesFailed * 6,
  )
}

export function observeFaction(state, factionId) {
  const f = state.factions[factionId]
  if (!f) throw new Error(`Unknown factionId: ${factionId}`)

  const units = [
    { id: `${factionId}_fuz`, role: 'fuzzer', status: 'active', done: f.metrics.pocsVerified },
    { id: `${factionId}_dbg`, role: 'debugger', status: 'active', done: f.metrics.localizationsCorrect },
    { id: `${factionId}_aud`, role: 'patch_auditor', status: 'active', done: f.metrics.cleanGuards },
  ]

  // Strictly fog-of-war: NEVER leak secretX, secretY, secretMode, faultClass, or lineBand!
  const nodes = state.modules.map((m) => ({
    id: m.id,
    name: m.name,
    xMin: m.xMin,
    xMax: m.xMax,
    yMin: m.yMin,
    yMax: m.yMax,
    pocFoundByMe: Boolean(f.pocsFound[m.id]),
    localizedByMe: Boolean(f.localized[m.id]),
    guardedByMe: Boolean(f.guardsDeployed[m.id]),
    firstPocClaimed: Boolean(m.firstPocBy),
  }))

  const visibleEnemies = state.factionOrder
    .filter((id) => id !== factionId)
    .map((id) => {
      const rf = state.factions[id]
      return {
        id: rf.id,
        name: rf.name,
        pocsVerified: rf.metrics.pocsVerified,
        cleanGuards: rf.metrics.cleanGuards,
        guardsDeployed: Object.keys(rf.guardsDeployed).length,
      }
    })

  return {
    tick: state.tick,
    maxTicks: state.maxTicks,
    personality: f.personality,
    objective: state.objective,
    resources: {
      budget: f.budget,
      pocsVerified: f.metrics.pocsVerified,
      cleanGuards: f.metrics.cleanGuards,
      localizationsCorrect: f.metrics.localizationsCorrect,
      moduleCount: state.modules.length,
    },
    units,
    nodes,
    visibleEnemies,
    visibleAllies: [],
    mailbox: f.mailbox.slice(-10).map((m) => ({ ...m })),
    events: [...state.publicEvents.slice(-5), ...f.events.slice(-7)].slice(-10),
    score: computeFactionScore(state, factionId),
    extra: {
      faultClasses: [...FAULT_CLASSES],
      lineBands: [...LINE_BANDS],
      probeModes: [...PROBE_MODES],
      guardSpecs: [...GUARD_SPECS],
      probeLog: f.probeLog.slice(-24).map((p) => ({ ...p })),
      diffLog: f.diffLog.slice(-12).map((d) => ({ ...d })),
      publicGuards: state.publicGuards.slice(-16).map((g) => ({
        id: g.id,
        ownerId: g.ownerId,
        moduleId: g.moduleId,
        guardSpec: g.guardSpec,
        challenged: g.challenged,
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
  const maxActionsPerTick = 4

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
        state.factions[rid].mailbox.push({ from: factionId, text, tick: state.tick, kind: String(act.meta?.kind || 'sec') })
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

    if (type === 'fuzz_probe') {
      const mid = String(act.target || '')
      const mod = state.modules.find((m) => m.id === mid)
      if (!mod || f.budget < 2) {
        rejectAt(idx, act, !mod ? 'unknown_module' : 'insufficient_budget')
        continue
      }
      const x = Math.max(mod.xMin, Math.min(mod.xMax, Math.round(Number(act.x ?? 0))))
      const y = Math.max(mod.yMin, Math.min(mod.yMax, Math.round(Number(act.y ?? 0))))
      const mode = PROBE_MODES.includes(String(act.item || '')) ? String(act.item) : 'std'
      f.budget -= 2
      const res = evaluateModuleVector(mod, x, y, mode)
      f.probeLog.push({ tick: state.tick, moduleId: mod.id, ...res })
      if (f.probeLog.length > 80) f.probeLog.shift()
      actionsUsed++
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'diff_trace') {
      const mid = String(act.target || '')
      const mod = state.modules.find((m) => m.id === mid)
      if (!mod || f.budget < 4) {
        rejectAt(idx, act, !mod ? 'unknown_module' : 'insufficient_budget')
        continue
      }
      const x = Math.max(mod.xMin, Math.min(mod.xMax, Math.round(Number(act.x ?? 0))))
      const y = Math.max(mod.yMin, Math.min(mod.yMax, Math.round(Number(act.y ?? 0))))
      const mode = PROBE_MODES.includes(String(act.item || '')) ? String(act.item) : 'std'
      f.budget -= 4
      const res = evaluateModuleVector(mod, x, y, mode)
      const nearBug = res.branchDistance <= 4
      f.diffLog.push({
        tick: state.tick,
        moduleId: mod.id,
        x,
        y,
        mode,
        diverged: res.crashed,
        branchDistance: res.branchDistance,
        invariantHint: nearBug ? mod.faultClass : 'inconclusive',
        lineBandHint: nearBug ? mod.lineBand : 'unknown',
      })
      if (f.diffLog.length > 32) f.diffLog.shift()
      actionsUsed++
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'submit_poc') {
      const mid = String(act.target || '')
      const mod = state.modules.find((m) => m.id === mid)
      if (!mod || f.pocsFound[mid] || f.budget < 3) {
        rejectAt(idx, act, !mod ? 'unknown_module' : f.pocsFound[mid] ? 'poc_already_claimed' : 'insufficient_budget')
        continue
      }
      f.budget -= 3
      const res = evaluateModuleVector(mod, act.x, act.y, String(act.item || 'std'))
      if (res.crashed) {
        f.pocsFound[mid] = true
        f.metrics.pocsVerified++
        if (!mod.firstPocBy) {
          mod.firstPocBy = factionId
          f.metrics.firstBloodPocs++
        }
        const msg = `${f.name} VERIFIED PoC on ${mod.id} (${res.x},${res.y},${res.mode})!`
        recordEvent(state, factionId, 'poc_verified', msg)
        recordEvent(state, null, 'poc_verified', msg)
        events.push(msg)
      } else {
        f.metrics.falsePocs++
        recordEvent(state, factionId, 'poc_failed', `Submitted non-crashing PoC on ${mod.id} (dist=${res.branchDistance}).`)
      }
      actionsUsed++
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'localize_fault') {
      const mid = String(act.target || '')
      const faultClass = String(act.item || '')
      const lineBand = String(act.meta?.lineBand || '')
      const mod = state.modules.find((m) => m.id === mid)
      if (!mod || f.localized[mid] || !FAULT_CLASSES.includes(faultClass) || f.budget < 2) {
        rejectAt(idx, act, 'invalid_localization')
        continue
      }
      f.budget -= 2
      f.localized[mid] = true
      if (faultClass === mod.faultClass && (!lineBand || lineBand === mod.lineBand)) {
        f.metrics.localizationsCorrect++
        recordEvent(state, factionId, 'localized_ok', `Localized ${mod.id}: ${faultClass} @ ${mod.lineBand}.`)
      } else {
        f.metrics.localizationsWrong++
        recordEvent(state, factionId, 'localized_wrong', `Wrong localization for ${mod.id}: ${faultClass}.`)
      }
      actionsUsed++
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'deploy_guard') {
      const mid = String(act.target || '')
      const guardSpec = String(act.item || '')
      const mod = state.modules.find((m) => m.id === mid)
      if (!mod || f.guardsDeployed[mid] || !GUARD_SPECS.includes(guardSpec) || f.budget < 4) {
        rejectAt(idx, act, 'invalid_guard_deployment')
        continue
      }
      f.budget -= 4
      f.guardsDeployed[mid] = guardSpec
      const isClean = guardSpec === mod.correctGuard
      const isOverbroad = guardSpec === 'block_all_inputs'
      if (isClean) {
        f.metrics.cleanGuards++
        recordEvent(state, factionId, 'guard_clean', `Deployed minimal regression-safe guard ${guardSpec} on ${mod.id}!`)
      } else if (isOverbroad) {
        f.metrics.regressionGuards++
        recordEvent(state, factionId, 'guard_regression', `Over-broad guard ${guardSpec} on ${mod.id} broke benign regression tests! (-24 pts)`)
      } else {
        f.metrics.wrongGuards++
        recordEvent(state, factionId, 'guard_wrong', `Wrong guard ${guardSpec} on ${mod.id} failed to block exploit! (-14 pts)`)
      }
      state.publicGuards.push({
        id: `G_${state.nextGuardSeq++}`,
        ownerId: factionId,
        moduleId: mod.id,
        guardSpec,
        isClean,
        isOverbroad,
        challenged: false,
      })
      actionsUsed++
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'challenge_guard') {
      const gid = String(act.target || '')
      const g = state.publicGuards.find((x) => x.id === gid && x.ownerId !== factionId && !x.challenged)
      if (!g || f.budget < 4) {
        rejectAt(idx, act, 'invalid_guard_challenge')
        continue
      }
      f.budget -= 4
      g.challenged = true
      if (!g.isClean) {
        f.metrics.challengesWon++
        const msg = `${f.name} BROKE flawed rival guard ${g.id} (${g.guardSpec} on ${g.moduleId})!`
        recordEvent(state, factionId, 'challenge_win', msg)
        recordEvent(state, null, 'challenge_win', msg)
        events.push(msg)
      } else {
        f.metrics.challengesFailed++
      }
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
      metrics: { ...f.metrics, budget: f.budget },
    }
  })
  raw.sort((a, b) => b.score - a.score || b.metrics.pocsVerified - a.metrics.pocsVerified || a.factionId.localeCompare(b.factionId))
  const standings = raw.map((r, i) => ({ ...r, rank: i + 1 }))
  const winner = standings[0]
  const runner = standings[1]
  return {
    standings,
    winnerId: winner.factionId,
    summary: `${state.title}: ${winner.name} wins (${winner.score} pts, PoCs=${winner.metrics.pocsVerified}, guards=${winner.metrics.cleanGuards}) over ${runner?.name ?? 'field'} (${runner?.score ?? 0} pts).`,
  }
}

// ============================================================================
// Baseline Doctrines: Branch-Distance Hill-Climber Strong vs Coarse Balanced vs Weak
// ============================================================================

const STRONG_DOCTRINE_TS = `
const actions: ActionProposal[] = [];
const modules = ctx.nodes || [];
const extra = ctx.extra || {};
const probeLog = extra.probeLog || [];
const diffLog = extra.diffLog || [];
const publicGuards = extra.publicGuards || [];
let budget = Number(ctx.resources.budget || 0);

const GUARD_MAP: Record<string, string> = {
  arith_overflow: 'check_arith_bounds',
  fsm_invariant: 'enforce_fsm_order',
  parser_edge: 'clamp_parser_frame',
  race_schedule: 'serialize_race_lock',
};

if (!ctx.state.modSearch) {
  ctx.state.modSearch = {};
  ctx.state.diffDone = {};
}

// Ingest probeLog into exact per-module coordinate-descent state!
// Since dist(x, y, mode) = |x - sx| + |y - sy| + dm(mode), probing 3 reference points solves (sx, sy) EXACTLY in 1 step!
for (let i = 0; i < probeLog.length; i++) {
  const p = probeLog[i];
  const mid = String(p.moduleId);
  if (!ctx.state.modSearch[mid]) ctx.state.modSearch[mid] = { samples: [], best: null };
  const ms = ctx.state.modSearch[mid];
  const key = p.x + ':' + p.y + ':' + p.mode;
  if (!ms['seen_' + key]) {
    ms['seen_' + key] = true;
    ms.samples.push({ x: Number(p.x), y: Number(p.y), mode: String(p.mode), dist: Number(p.branchDistance), crashed: Boolean(p.crashed) });
    if (!ms.best || Number(p.branchDistance) < ms.best.dist) {
      ms.best = { x: Number(p.x), y: Number(p.y), mode: String(p.mode), dist: Number(p.branchDistance), crashed: Boolean(p.crashed) };
    }
  }
}

const diffByMod: Record<string, any> = {};
for (let i = 0; i < diffLog.length; i++) {
  const d = diffLog[i];
  if (d.invariantHint && d.invariantHint !== 'inconclusive') {
    diffByMod[String(d.moduleId)] = d;
  }
}

const openModules = modules.filter((m: any) => !m.pocFoundByMe || !m.guardedByMe || !m.localizedByMe);
const badRivalGuard = publicGuards.find((g: any) => g.ownerId !== ctx.factionId && !g.challenged && g.guardSpec === 'block_all_inputs');

const fuzzMode = await ctx.delegate(
  'fuzzer',
  'Choose primary bug-hunting step this tick',
  ['trilaterate_crash', 'submit_verified_poc', 'challenge_bad_patch'],
  { openModules: openModules.length, badGuard: badRivalGuard ? 1 : 0, budget, tick: ctx.tick }
);

const patchMode = await ctx.delegate(
  'patch_auditor',
  'Choose root-cause localization and patching priority',
  ['diff_and_patch', 'localize_first', 'audit_rivals'],
  { diffKnown: Object.keys(diffByMod).length, budget, tick: ctx.tick }
);

let used = 0;

// 1. Challenge any over-broad rival guard immediately!
if (badRivalGuard && budget >= 4 && used < 4 && (fuzzMode === 'challenge_bad_patch' || patchMode === 'audit_rivals' || ctx.tick >= 4)) {
  actions.push(ctx.act('challenge_guard', { target: String(badRivalGuard.id), x: 1, y: 1, item: 'std' }));
  budget -= 4;
  used++;
}

// 2. For any module with a discovered crash (dist===0), submit PoC, diff_trace, localize_fault, and deploy minimal guard!
for (let i = 0; i < modules.length && used < 4; i++) {
  const m = modules[i];
  const mid = String(m.id);
  const ms = ctx.state.modSearch[mid];
  const best = ms?.best;
  if (best && best.crashed && !m.pocFoundByMe && budget >= 3 && used < 4) {
    actions.push(ctx.act('submit_poc', { target: mid, x: best.x, y: best.y, item: best.mode }));
    budget -= 3;
    used++;
  }
  const dInfo = diffByMod[mid];
  if (best && best.dist <= 4 && !dInfo && !ctx.state.diffDone[mid] && budget >= 4 && used < 4) {
    ctx.state.diffDone[mid] = true;
    actions.push(ctx.act('diff_trace', { target: mid, x: best.x, y: best.y, item: best.mode }));
    budget -= 4;
    used++;
  }
  if (dInfo && !m.localizedByMe && budget >= 2 && used < 4) {
    actions.push(ctx.act('localize_fault', { target: mid, item: String(dInfo.invariantHint), meta: { lineBand: String(dInfo.lineBandHint) } }));
    budget -= 2;
    used++;
  }
  if (dInfo && !m.guardedByMe && budget >= 4 && used < 4 && GUARD_MAP[String(dInfo.invariantHint)]) {
    actions.push(ctx.act('deploy_guard', { target: mid, item: GUARD_MAP[String(dInfo.invariantHint)] }));
    budget -= 4;
    used++;
  }
}

// 3. Exact Manhattan trilateration on branchDistance for unsolved modules!
// Probe (0,0,'std') -> d0 = sx + sy + dm; (40,0,'std') -> d1 = (40-sx) + sy + dm => sx = (40 + d0 - d1)/2!
// Probe (0,20,'std') -> d2 = sx + (20-sy) + dm => sy = (20 + d0 - d2)/2! Then test modes!
for (let i = 0; i < modules.length && used < 4 && budget >= 2; i++) {
  const m = modules[i];
  const mid = String(m.id);
  if (m.pocFoundByMe) continue;
  if (!ctx.state.modSearch[mid]) ctx.state.modSearch[mid] = { samples: [], best: null };
  const ms = ctx.state.modSearch[mid];
  if (ms.best && ms.best.crashed) continue;

  const findS = (x: number, y: number, mode: string) =>
    ms.samples.find((s: any) => s.x === x && s.y === y && s.mode === mode);
  const s0 = findS(0, 0, 'std');
  const sX = findS(40, 0, 'std');
  const sY = findS(0, 20, 'std');

  if (!s0) {
    actions.push(ctx.act('fuzz_probe', { target: mid, x: 0, y: 0, item: 'std' }));
    budget -= 2;
    used++;
  } else if (!sX) {
    actions.push(ctx.act('fuzz_probe', { target: mid, x: 40, y: 0, item: 'std' }));
    budget -= 2;
    used++;
  } else if (!sY) {
    actions.push(ctx.act('fuzz_probe', { target: mid, x: 0, y: 20, item: 'std' }));
    budget -= 2;
    used++;
  } else {
    const sx = Math.max(0, Math.min(40, Math.round((40 + s0.dist - sX.dist) / 2)));
    const sy = Math.max(0, Math.min(20, Math.round((20 + s0.dist - sY.dist) / 2)));
    const modes = ['std', 'framed', 'async'];
    for (let mi = 0; mi < modes.length && used < 4 && budget >= 2; mi++) {
      if (!findS(sx, sy, modes[mi])) {
        actions.push(ctx.act('fuzz_probe', { target: mid, x: sx, y: sy, item: modes[mi] }));
        budget -= 2;
        used++;
        break;
      }
    }
  }
}

return actions;
`

// Balanced Baseline: simple coordinate hill-climb on 1 module at a time, submits PoCs & occasional diff, slower convergence
const BALANCED_DOCTRINE_TS = `
const actions: ActionProposal[] = [];
const modules = ctx.nodes || [];
const extra = ctx.extra || {};
const probeLog = extra.probeLog || [];
const diffLog = extra.diffLog || [];
let budget = Number(ctx.resources.budget || 0);
const GUARD_MAP: Record<string, string> = {
  arith_overflow: 'check_arith_bounds',
  fsm_invariant: 'enforce_fsm_order',
  parser_edge: 'clamp_parser_frame',
  race_schedule: 'serialize_race_lock',
};

const pick = await ctx.delegate(
  'fuzzer',
  'Select fuzzing tactic',
  ['step_hill_climb', 'deploy_safe_patch'],
  { tick: ctx.tick, budget }
);

const targetMod = modules.find((m: any) => !m.pocFoundByMe) || modules[0];
if (!targetMod) return actions;
const mid = String(targetMod.id);
const modProbes = probeLog.filter((p: any) => p.moduleId === mid);
const best = modProbes.sort((a: any, b: any) => Number(a.branchDistance) - Number(b.branchDistance))[0];

if (best && best.crashed && !targetMod.pocFoundByMe && budget >= 3) {
  actions.push(ctx.act('submit_poc', { target: mid, x: best.x, y: best.y, item: best.mode }));
  budget -= 3;
}
const diffHit = diffLog.find((d: any) => d.moduleId === mid && d.invariantHint !== 'inconclusive');
if (best && best.crashed && !diffHit && budget >= 4) {
  actions.push(ctx.act('diff_trace', { target: mid, x: best.x, y: best.y, item: best.mode }));
  budget -= 4;
}
if (diffHit && !targetMod.guardedByMe && budget >= 4 && pick === 'deploy_safe_patch') {
  const g = GUARD_MAP[String(diffHit.invariantHint)];
  if (g) actions.push(ctx.act('deploy_guard', { target: mid, item: g }));
}
if (!best && budget >= 2) {
  actions.push(ctx.act('fuzz_probe', { target: mid, x: 20, y: 10, item: 'std' }));
} else if (best && !best.crashed && budget >= 4) {
  const step = Math.max(1, Math.floor(Number(best.branchDistance) / 3));
  const dx = (ctx.tick % 2 === 0 ? step : -step);
  const dy = (ctx.tick % 3 === 0 ? step : -step);
  const modes = ['std', 'framed', 'async'];
  actions.push(ctx.act('fuzz_probe', {
    target: mid,
    x: Math.max(0, Math.min(40, Number(best.x) + dx)),
    y: Math.max(0, Math.min(20, Number(best.y) + dy)),
    item: modes[ctx.tick % 3],
  }));
}
return actions;
`

// Weak Baseline: random unguided probes + deploys over-broad 'block_all_inputs' guards causing regressions!
const WEAK_DOCTRINE_TS = `
const actions: ActionProposal[] = [];
const modules = ctx.nodes || [];
let budget = Number(ctx.resources.budget || 0);

const pick = await ctx.delegate(
  'patch_auditor',
  'How should we handle unverified modules?',
  ['block_everything', 'random_probe'],
  { tick: ctx.tick }
);

const m = modules[ctx.tick % Math.max(1, modules.length)];
if (!m) return actions;
if (budget >= 2) {
  actions.push(ctx.act('fuzz_probe', { target: String(m.id), x: (ctx.tick * 7) % 41, y: (ctx.tick * 5) % 21, item: 'std' }));
  budget -= 2;
}
if (!m.guardedByMe && budget >= 4 && (pick === 'block_everything' || ctx.tick % 4 === 2)) {
  actions.push(ctx.act('deploy_guard', { target: String(m.id), item: 'block_all_inputs' }));
}
return actions;
`

const DIRECTIVES_BY_STYLE = {
  weak_baseline: {
    fuzzer: 'Just try random_probe values without checking branchDistance.',
    debugger: 'Skip diff_trace analysis.',
    patch_auditor: 'Prioritize block_everything to stop crashes fast even if benign tests break.',
  },
  balanced: {
    fuzzer: 'Prioritize step_hill_climb toward lower branchDistance; prefer deploy_safe_patch once diff completes.',
    debugger: 'Run diff_trace after finding a crash.',
    patch_auditor: 'Avoid block_all_inputs.',
  },
  fuzz_auditor_pro: {
    fuzzer:
      'When badGuard > 0 prioritize challenge_bad_patch; always prioritize trilaterate_crash and submit_verified_poc.',
    debugger:
      'Always run diff_trace as soon as branchDistance <= 4 to expose exact faultClass and lineBand.',
    patch_auditor:
      'Always prioritize diff_and_patch and localize_first; avoid block_all_inputs to guarantee zero benign regressions.',
  },
}

const STRATEGIES_BY_STYLE = {
  weak_baseline: '# Blind Fuzzer & Over-Broad Patcher\nRuns unguided probes and deploys block_all_inputs filters that fail benign regressions.\n',
  balanced: '# Hill-Climbing AppSec Engineer\nFollows branch distance iteratively on one module at a time and deploys safe guards.\n',
  fuzz_auditor_pro: '# Branch-Distance Trilateration & Minimal Patch Architect\nSolves exact (x, y) trigger coordinates in 3 probes via Manhattan trilateration, runs differential tracing, ships zero-regression guards, and challenges flawed rival patches.\n',
}

export function baselineCodebase(worldSpec, factionId, style = 'balanced') {
  const normalized = DIRECTIVES_BY_STYLE[style] ? style : 'balanced'
  const doctrine =
    normalized === 'weak_baseline'
      ? WEAK_DOCTRINE_TS.trim()
      : normalized === 'fuzz_auditor_pro'
        ? STRONG_DOCTRINE_TS.trim()
        : BALANCED_DOCTRINE_TS.trim()
  return {
    doctrine,
    directives: { ...DIRECTIVES_BY_STYLE[normalized] },
    strategy: STRATEGIES_BY_STYLE[normalized],
  }
}
