// Multi-Agent Swarm Match Runner & Weak-Model Delegation Harness for Self-Play Arenas.
// Runs deterministic competitive matches between N factions where each faction executes its own
// TypeScript doctrine codebase in QuickJS AND delegates micro-decisions to a weaker tactical worker model
// guided by the faction's authored `worker_directives.json` and shared `ctx.teamNotes` scratchpad.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { run } from '../../routines/sandbox.mjs'
import { typecheck } from '../../routines/typecheck.mjs'
import { decided, tinkerFastTier } from '../../routines/tiers.mjs'
import { loadVirtualNatlang } from '@natlang/node'
import { FACTION_DOCTRINE_CONTRACT, hashString, makeRng } from './contract.mjs'

// Augment shared FactionCtx contract via TS interface declaration merging for teamNotes scratchpad
const EXTENDED_DOCTRINE_CONTRACT = `${FACTION_DOCTRINE_CONTRACT}
interface FactionCtx {
  teamNotes?: Record<string, any>;
  note?(key: string, value: any): void;
}
`

let weakWorkerFn = null
function getWeakWorkerFn() {
  if (!weakWorkerFn) {
    weakWorkerFn = loadVirtualNatlang(
      {
        'worker_decide.nl': `---
description: Execute a tactical micro-decision as a subordinate specialist following your commander's standing directive.
args:
  role: string
  directive: string
  question: string
  evidence: unknown
returns: string
readout: instant
---
You are a subordinate specialist (role) in a multi-agent competitive game.
Follow your commander's standing directive strictly while weighing question and evidence.
Pick the single best option from the allowed choices.
`,
      },
      'worker_decide.nl',
    )
  }
  return weakWorkerFn
}

/**
 * Evaluate the structural clarity and weak-worker efficiency of a standing directive.
 * Rewards crisp `prioritize`/`prefer`/`always` and `avoid`/`never`/`skip` rules within
 * the 360-char weak-worker attention window, and penalizes bloated directives (>360 chars).
 */
export function evaluateDirective(directive = '') {
  const text = String(directive || '').trim()
  const chars = text.length
  if (chars === 0) {
    return { score: 0, chars: 0, bloated: false, priorityRules: 0, avoidRules: 0 }
  }
  const focused = text.slice(0, 360).toLowerCase()
  const priorityRules = [...focused.matchAll(/\b(?:prioritize|prefer|always|focus|first|must|favor)\s+[a-z0-9_]{3,}/g)].length
  const avoidRules = [...focused.matchAll(/\b(?:avoid|never|dont|don't|skip|ban)\s+[a-z0-9_]{3,}/g)].length
  const base = chars >= 24 ? 0.42 : 0.18 + 0.24 * (chars / 24)
  const prioBonus = Math.min(0.32, priorityRules * 0.16)
  const avoidBonus = Math.min(0.26, avoidRules * 0.13)
  const bloated = chars > 360
  const bloatPenalty = bloated ? Math.min(0.55, 0.12 + ((chars - 360) / 480) * 0.43) : 0
  const score = Number(Math.max(0, Math.min(1, base + prioBonus + avoidBonus - bloatPenalty)).toFixed(3))
  return { score, chars, bloated, priorityRules, avoidRules }
}

/** Numeric directive efficiency score in [0, 1]. */
export function scoreDirectiveQuality(directive = '') {
  return evaluateDirective(directive).score
}

/**
 * Deterministic weak-model simulator used for fast, reproducible self-play matches & CI verification
 * when live Tinker inference is disabled or budgeted.
 * Critically, its quality DEPENDS ON how clearly the Commander's `directive` names priorities and
 * matches features in `options` and `evidence` — so learning to write sharp, structured directives
 * for weaker models directly improves match reward!
 */
export function simulateWeakWorker({ role, directive = '', question = '', options = [], evidence = null, seed = 1 }) {
  if (!options.length) return { option: '', confidence: 0, mode: 'sim-weak' }
  const dirText = String(directive || '').toLowerCase()
  const qText = String(question || '').toLowerCase()
  const evText = JSON.stringify(evidence ?? {}).toLowerCase()
  const rng = makeRng(seed ^ hashString(role + '|' + question + '|' + options.join(',')))

  // Weak model has limited attention (only reads first 360 chars of directive cleanly!)
  // and scores options by matching directive priority tokens + evidence cues + small noise.
  const focusedDir = dirText.slice(0, 360)
  const dirTokens = new Set(focusedDir.split(/[^a-z0-9_]+/).filter((t) => t.length >= 3))
  const negTokens = new Set()
  for (const m of focusedDir.matchAll(/\b(?:avoid|never|dont|don't|skip|ban)\s+([a-z0-9_]{3,})/g)) {
    negTokens.add(m[1])
  }
  const prioTokens = new Set()
  for (const m of focusedDir.matchAll(/\b(?:prioritize|prefer|always|focus|first|must|favor)\s+([a-z0-9_]{3,})/g)) {
    prioTokens.add(m[1])
  }

  let bestIdx = 0
  let bestScore = -Infinity
  const scores = options.map((opt, idx) => {
    const low = String(opt).toLowerCase()
    const optTokens = low.split(/[^a-z0-9_]+/).filter((t) => t.length >= 2)
    let s = (rng() - 0.5) * 0.65 // Weak model noise! Clear directives overcome noise.
    for (const tok of optTokens) {
      if (prioTokens.has(tok)) s += 2.2
      else if (dirTokens.has(tok)) s += 0.9
      if (negTokens.has(tok)) s -= 2.4
      if (evText.includes(tok)) s += 0.35
      if (qText.includes(tok)) s += 0.15
    }
    // Bonus if directive explicitly names the exact option string
    if (focusedDir.includes(low)) s += 1.5
    // Small penalty for bloated unfocused directives (>500 chars confuses weak workers)
    if (dirText.length > 600) s += (rng() - 0.5) * 0.9
    if (s > bestScore) {
      bestScore = s
      bestIdx = idx
    }
    return s
  })
  const maxS = Math.max(...scores)
  const exps = scores.map((v) => Math.exp(Math.max(-10, v - maxS)))
  const sum = exps.reduce((a, b) => a + b, 0)
  return {
    option: options[bestIdx],
    confidence: Number((exps[bestIdx] / sum).toFixed(3)),
    mode: 'sim-weak',
  }
}

/** Load a faction codebase from a workspace directory (`doctrine.ts`, `worker_directives.json`, `strategy.md`). */
export function loadFactionWorkspace(dir, fallbackCodebase) {
  const doctrinePath = join(dir, 'doctrine.ts')
  const directivesPath = join(dir, 'worker_directives.json')
  const strategyPath = join(dir, 'strategy.md')
  const doctrine = existsSync(doctrinePath) ? readFileSync(doctrinePath, 'utf8') : fallbackCodebase.doctrine
  let directives = fallbackCodebase.directives || {}
  if (existsSync(directivesPath)) {
    try {
      const parsed = JSON.parse(readFileSync(directivesPath, 'utf8'))
      if (parsed && typeof parsed === 'object') directives = parsed
    } catch {
      // keep fallback if malformed; reported by checkFactionCodebase
    }
  }
  const strategy = existsSync(strategyPath) ? readFileSync(strategyPath, 'utf8') : fallbackCodebase.strategy || ''
  return { doctrine, directives, strategy }
}

/** Type-check a faction's `doctrine.ts` against the shared FactionCtx contract (including `ctx.teamNotes`). */
export function checkFactionDoctrine(doctrine) {
  return typecheck(doctrine, EXTENDED_DOCTRINE_CONTRACT, {
    ctx: 'FactionCtx',
    result: 'ActionProposal[] | ActionProposal | void',
    name: 'planTurn',
  })
}

// Guest helper installed inside QuickJS sandbox for every faction turn
function installFactionHelpers(ctx) {
  ctx.state ??= {}
  if (!ctx.state.__teamNotes || typeof ctx.state.__teamNotes !== 'object' || Array.isArray(ctx.state.__teamNotes)) {
    ctx.state.__teamNotes =
      ctx.teamNotes && typeof ctx.teamNotes === 'object' && !Array.isArray(ctx.teamNotes) ? ctx.teamNotes : {}
  }
  ctx.teamNotes = ctx.state.__teamNotes
  ctx.note = (key, value) => {
    if (typeof key === 'string' && key.trim()) {
      ctx.teamNotes[key.trim().slice(0, 48)] = value
    }
  }
  ctx.act = (type, params = {}) => ({ type: String(type), ...(params && typeof params === 'object' ? params : {}) })
  ctx.send = (toFactionId, text, kind = 'diplomacy') => ({
    type: 'message',
    target: String(toFactionId),
    message: String(text).slice(0, 280),
    meta: { kind: String(kind) },
  })
  ctx.delegate = (role, question, options, evidence) => {
    const key = `del:${role}:${question.slice(0, 48)}`
    return ctx.decide(key, `[${role}] ${question}`, options, { role, evidence: evidence ?? null })
  }
}

function sanitizeTeamNotes(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out = {}
  const keys = Object.keys(raw).slice(0, 24)
  for (const k of keys) {
    const safeKey = String(k).slice(0, 48)
    const v = raw[k]
    if (v === undefined) continue
    if (typeof v === 'string') {
      out[safeKey] = v.slice(0, 240)
    } else if (typeof v === 'number' || typeof v === 'boolean' || v === null) {
      out[safeKey] = v
    } else {
      try {
        const encoded = JSON.stringify(v)
        if (encoded && encoded.length <= 600) out[safeKey] = JSON.parse(encoded)
        else if (encoded) out[safeKey] = encoded.slice(0, 240)
      } catch {
        // ignore unserializable values
      }
    }
  }
  return out
}

async function withTimeout(promise, timeoutMs) {
  let timer = null
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`Worker delegation timed out after ${timeoutMs}ms`)
      err.code = 'ETIMEDOUT'
      reject(err)
    }, timeoutMs)
  })
  try {
    return await Promise.race([promise, timeoutPromise])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

function extractTinkerConfidence(decision) {
  const probs = decision?.probabilities
  if (!probs) return 0.72
  if (probs instanceof Map) {
    const p = probs.get(decision.value)
    if (typeof p === 'number' && Number.isFinite(p)) return Number(Math.max(0, Math.min(1, p)).toFixed(3))
    const vals = [...probs.values()].filter((v) => typeof v === 'number' && Number.isFinite(v))
    if (vals.length) return Number(Math.max(0, Math.min(1, Math.max(...vals))).toFixed(3))
  } else if (Array.isArray(probs)) {
    const match = probs.find((item) => item && (item.value === decision.value || item.option === decision.value))
    if (match && typeof match.probability === 'number') {
      return Number(Math.max(0, Math.min(1, match.probability)).toFixed(3))
    }
  } else if (typeof probs === 'object') {
    const p = probs[decision.value]
    if (typeof p === 'number' && Number.isFinite(p)) return Number(Math.max(0, Math.min(1, p)).toFixed(3))
    const vals = Object.values(probs).filter((v) => typeof v === 'number' && Number.isFinite(v))
    if (vals.length) return Number(Math.max(0, Math.min(1, Math.max(...vals))).toFixed(3))
  }
  return 0.72
}

async function resolveWorkerDelegation({
  workerMode,
  workerTier,
  workerTimeoutMs,
  role,
  directive,
  question,
  options,
  evidence,
  seed,
}) {
  if (workerMode === 'tinker' && workerTier) {
    try {
      const fn = getWeakWorkerFn().among(options)
      const d = await withTimeout(
        decided(workerTier, fn, [role, directive, question, evidence]),
        workerTimeoutMs,
      )
      if (d && options.includes(d.value)) {
        return {
          option: d.value,
          confidence: extractTinkerConfidence(d),
          mode: 'tinker',
          fallback: false,
          timedOut: false,
          warning: null,
        }
      }
      throw new Error(`Tinker worker returned invalid choice: ${String(d?.value)}`)
    } catch (err) {
      const timedOut = err?.code === 'ETIMEDOUT' || /timed out|timeout|abort/i.test(String(err?.message || ''))
      const sim = simulateWeakWorker({ role, directive, question, options, evidence, seed })
      return {
        option: sim.option,
        confidence: sim.confidence,
        mode: 'tinker-fallback',
        fallback: true,
        timedOut,
        warning: `${role}: ${timedOut ? 'Tinker timeout' : 'Tinker error'} (${err?.message || String(err)}); fell back to sim worker.`,
      }
    }
  }
  const sim = simulateWeakWorker({ role, directive, question, options, evidence, seed })
  return {
    option: sim.option,
    confidence: sim.confidence,
    mode: sim.mode,
    fallback: false,
    timedOut: false,
    warning: null,
  }
}

function createWorkerTracker(directives = {}) {
  const configuredScores = Object.values(directives || {})
    .filter((v) => typeof v === 'string')
    .map((v) => scoreDirectiveQuality(v))
  const baselineDirEff = configuredScores.length
    ? Number((configuredScores.reduce((a, b) => a + b, 0) / configuredScores.length).toFixed(3))
    : 0
  return {
    totalDelegations: 0,
    confidenceSum: 0,
    dirEfficiencySum: 0,
    fallbacks: 0,
    timeouts: 0,
    baselineDirEff,
    byRole: {},
  }
}

function recordWorkerCall(tracker, { role, directive, confidence, fallback, timedOut }) {
  const evalDir = evaluateDirective(directive)
  tracker.totalDelegations++
  tracker.confidenceSum += confidence
  tracker.dirEfficiencySum += evalDir.score
  if (fallback) tracker.fallbacks++
  if (timedOut) tracker.timeouts++

  if (!tracker.byRole[role]) {
    tracker.byRole[role] = {
      count: 0,
      confidenceSum: 0,
      dirEfficiencySum: 0,
      directiveChars: evalDir.chars,
      bloated: evalDir.bloated,
      fallbacks: 0,
      timeouts: 0,
    }
  }
  const r = tracker.byRole[role]
  r.count++
  r.confidenceSum += confidence
  r.dirEfficiencySum += evalDir.score
  r.directiveChars = evalDir.chars
  r.bloated = evalDir.bloated
  if (fallback) r.fallbacks++
  if (timedOut) r.timeouts++
}

function finalizeWorkerStats(tracker) {
  const byRole = {}
  for (const [role, r] of Object.entries(tracker.byRole)) {
    byRole[role] = {
      count: r.count,
      avgConfidence: r.count ? Number((r.confidenceSum / r.count).toFixed(3)) : 0,
      directiveEfficiency: r.count ? Number((r.dirEfficiencySum / r.count).toFixed(3)) : 0,
      directiveChars: r.directiveChars,
      bloated: r.bloated,
      fallbacks: r.fallbacks,
      timeouts: r.timeouts,
    }
  }
  const total = tracker.totalDelegations
  return {
    totalDelegations: total,
    byRole,
    avgConfidence: total ? Number((tracker.confidenceSum / total).toFixed(3)) : 0,
    directiveEfficiency: total
      ? Number((tracker.dirEfficiencySum / total).toFixed(3))
      : tracker.baselineDirEff,
    fallbacks: tracker.fallbacks,
    timeouts: tracker.timeouts,
  }
}

/**
 * Execute one full competitive multi-agent match on a given engine + worldSpec.
 *
 * Options:
 * - `codebases`: Map or Record of `{ [factionId]: { doctrine, directives, strategy } }`
 * - `seed`: deterministic match seed
 * - `workerMode`: `'sim'` (default, fast deterministic weak-model) | `'tinker'` (live Tinker API weak worker)
 * - `workerTier`: optional pre-created Tinker tier when `workerMode === 'tinker'`
 * - `maxDelegationsPerTick`: cap delegations per faction per tick (default 2)
 * - `concurrentPlanning`: plan all factions' turns concurrently per tick while keeping deterministic tick action ordering (defaults to `workerMode === 'tinker'`)
 * - `workerTimeoutMs`: per-delegation timeout in ms for live Tinker calls before graceful fallback (default 8000)
 */
export async function runMatch(
  engine,
  worldSpec,
  {
    codebases = {},
    seed = 42,
    workerMode = 'sim',
    workerTier = null,
    maxDelegationsPerTick = 2,
    concurrentPlanning = workerMode === 'tinker',
    workerTimeoutMs = 8000,
  } = {},
) {
  const state = engine.createWorld(worldSpec, seed)
  const factionIds = worldSpec.factions.map((f) => f.id)
  const activeCodebases = {}
  const factionState = {}
  const factionTeamNotes = {}
  const workerTrackers = {}
  const telemetry = {}

  let ownedTier = null
  if (workerMode === 'tinker' && !workerTier) {
    ownedTier = await tinkerFastTier()
    workerTier = ownedTier
  }

  for (const f of worldSpec.factions) {
    const base = engine.baselineCodebase(worldSpec, f.id, f.style || 'balanced')
    const cb = codebases[f.id] || base
    const typeErrors = checkFactionDoctrine(cb.doctrine)
    activeCodebases[f.id] = {
      doctrine: typeErrors.length ? base.doctrine : cb.doctrine,
      directives: cb.directives || base.directives || {},
      strategy: cb.strategy || base.strategy || '',
      typeErrors,
      fellBackToBaseline: typeErrors.length > 0,
    }
    factionState[f.id] = {}
    factionTeamNotes[f.id] = {}
    workerTrackers[f.id] = createWorkerTracker(activeCodebases[f.id].directives)
    telemetry[f.id] = {
      actionsApplied: 0,
      actionsRejected: 0,
      runtimeErrors: [],
      typeErrors,
      fellBackToBaseline: typeErrors.length > 0,
      delegations: 0,
      messagesSent: 0,
      workerWarnings: [],
      workerStats: finalizeWorkerStats(workerTrackers[f.id]),
      teamNotes: {},
    }
  }

  const planFactionTick = async (fid, t, obs) => {
    const cb = activeCodebases[fid]
    const notesSnapshot = sanitizeTeamNotes(factionTeamNotes[fid])
    const stateWithNotes = {
      ...factionState[fid],
      __teamNotes: notesSnapshot,
    }
    const fullObs = {
      ...obs,
      worldId: worldSpec.id,
      family: engine.FAMILY_ID,
      factionId: fid,
      directives: cb.directives,
      teamNotes: notesSnapshot,
      state: stateWithNotes,
    }
    const replies = []
    const tickSpecialists = {}
    let out = null
    try {
      out = await run(cb.doctrine, fullObs, {
        install: installFactionHelpers,
        replies,
        seed: seed + t * 131 + hashString(fid),
        name: 'planTurn',
        steps: 1200,
        memoryMB: 16,
      })
      let delCount = 0
      while (out.kind === 'ask' && delCount < maxDelegationsPerTick) {
        delCount++
        telemetry[fid].delegations++
        const role = out.evidence?.role || 'specialist'
        const directive = cb.directives?.[role] || cb.directives?.default || ''
        const resolved = await resolveWorkerDelegation({
          workerMode,
          workerTier,
          workerTimeoutMs,
          role,
          directive,
          question: out.question,
          options: out.options,
          evidence: out.evidence?.evidence ?? null,
          seed: seed + t * 977 + delCount * 31 + hashString(fid),
        })
        recordWorkerCall(workerTrackers[fid], {
          role,
          directive,
          confidence: resolved.confidence,
          fallback: resolved.fallback,
          timedOut: resolved.timedOut,
        })
        if (resolved.warning && telemetry[fid].workerWarnings.length < 8) {
          telemetry[fid].workerWarnings.push(`Tick ${t}: ${resolved.warning}`)
        }
        tickSpecialists[role] = {
          tick: t,
          choice: String(resolved.option).slice(0, 64),
          confidence: resolved.confidence,
          mode: resolved.mode,
        }
        replies.push({ key: out.key, value: resolved.option })
        out = await run(cb.doctrine, fullObs, {
          install: installFactionHelpers,
          replies,
          seed: seed + t * 131 + hashString(fid),
          name: 'planTurn',
          steps: 1200,
          memoryMB: 16,
        })
      }
      if (out.kind === 'done') {
        const nextState = out.state && typeof out.state === 'object' ? { ...out.state } : { ...factionState[fid] }
        const updatedNotes = sanitizeTeamNotes(nextState.__teamNotes ?? notesSnapshot)
        delete nextState.__teamNotes
        if (Object.keys(tickSpecialists).length) {
          const prevSpecs =
            updatedNotes._specialists && typeof updatedNotes._specialists === 'object' && !Array.isArray(updatedNotes._specialists)
              ? updatedNotes._specialists
              : {}
          updatedNotes._specialists = { ...prevSpecs, ...tickSpecialists }
        }
        factionState[fid] = nextState
        factionTeamNotes[fid] = sanitizeTeamNotes(updatedNotes)
        const rawActs = Array.isArray(out.value) ? out.value : out.value ? [out.value] : []
        return rawActs.slice(0, 12)
      } else {
        if (telemetry[fid].runtimeErrors.length < 8) {
          telemetry[fid].runtimeErrors.push(`Tick ${t}: exceeded delegation cap (${maxDelegationsPerTick})`)
        }
        return []
      }
    } catch (err) {
      if (telemetry[fid].runtimeErrors.length < 8) {
        telemetry[fid].runtimeErrors.push(`Tick ${t}: ${err?.message || String(err)}`)
      }
      return []
    }
  }

  const timeline = []
  try {
    for (let t = 0; t < worldSpec.maxTicks; t++) {
      // Simultaneous observation snapshot per faction (strict fog of war)
      const snapshots = factionIds.map((fid) => [fid, engine.observeFaction(state, fid)])
      const proposedByFaction = new Map()

      if (concurrentPlanning) {
        const planned = await Promise.all(snapshots.map(async ([fid, obs]) => [fid, await planFactionTick(fid, t, obs)]))
        for (const [fid, acts] of planned) proposedByFaction.set(fid, acts)
      } else {
        for (const [fid, obs] of snapshots) {
          proposedByFaction.set(fid, await planFactionTick(fid, t, obs))
        }
      }

      // Apply actions in deterministic rotated order per tick (fair tie-breaking!)
      const order = factionIds.map((_, i) => factionIds[(i + t) % factionIds.length])
      const tickEvents = []
      for (const fid of order) {
        const acts = proposedByFaction.get(fid) || []
        const res = engine.applyFactionActions(state, fid, acts)
        telemetry[fid].actionsApplied += res?.applied ?? 0
        telemetry[fid].actionsRejected += res?.rejected ?? 0
        telemetry[fid].messagesSent += acts.filter((a) => a?.type === 'message').length
        if (Array.isArray(res?.events)) tickEvents.push(...res.events)
      }

      const stepped = engine.stepWorld(state)
      if (Array.isArray(stepped?.tickEvents)) tickEvents.push(...stepped.tickEvents)
      if (tickEvents.length && timeline.length < 80) {
        timeline.push({ tick: t, events: tickEvents.slice(0, 6) })
      }
      if (stepped?.done) break
    }
  } finally {
    if (ownedTier) await ownedTier.close?.()
  }

  for (const fid of factionIds) {
    telemetry[fid].workerStats = finalizeWorkerStats(workerTrackers[fid])
    telemetry[fid].teamNotes = sanitizeTeamNotes(factionTeamNotes[fid])
  }

  const finalScore = engine.scoreWorld(state)
  return {
    worldId: worldSpec.id,
    family: engine.FAMILY_ID,
    seed,
    ticksPlayed: state.tick ?? worldSpec.maxTicks,
    standings: finalScore.standings,
    winnerId: finalScore.winnerId,
    summary: finalScore.summary,
    telemetry,
    timeline: timeline.slice(-24),
  }
}

/**
 * Export a compact, high-signal JSON replay summary from a `runMatch` result,
 * tailored for feeding directly to an evolving Commander Architect in `natlang evolve`.
 *
 * @param {object} matchResult - Output of `runMatch`.
 * @param {object} [options]
 * @param {object|null} [options.worldSpec=null] - Optional WorldSpec to include title, objective, mutators, twist.
 * @param {string|null} [options.targetFactionId=null] - Focus diagnostics on one faction (defaults to all factions).
 * @param {number} [options.maxEvents=16] - Max timeline ticks to retain in compact trace.
 * @returns {object} Compact replay object ready for JSON serialization.
 */
export function exportMatchReplay(matchResult, { worldSpec = null, targetFactionId = null, maxEvents = 16 } = {}) {
  if (!matchResult || typeof matchResult !== 'object') {
    throw new Error('exportMatchReplay requires a runMatch result object.')
  }
  const standings = Array.isArray(matchResult.standings) ? matchResult.standings : []
  const topScore = standings.length ? Math.max(...standings.map((s) => Number(s.score) || 0)) : 0
  const compactStandings = standings.map((s, idx) => {
    const score = Number(s.score) || 0
    return {
      rank: s.rank ?? idx + 1,
      factionId: s.factionId,
      score: Number(score.toFixed(2)),
      gapToWinner: Number((score - topScore).toFixed(2)),
      isWinner: s.factionId === matchResult.winnerId,
    }
  })

  const factions = {}
  const diagnostics = []
  const diagTargets = targetFactionId ? [targetFactionId] : Object.keys(matchResult.telemetry || {})

  for (const [fid, tel] of Object.entries(matchResult.telemetry || {})) {
    const applied = tel.actionsApplied ?? 0
    const rejected = tel.actionsRejected ?? 0
    const totalActs = applied + rejected
    const legalityRate = totalActs > 0 ? Number((applied / totalActs).toFixed(3)) : 0
    const ws = tel.workerStats || {
      totalDelegations: tel.delegations ?? 0,
      byRole: {},
      avgConfidence: 0,
      directiveEfficiency: 0,
      fallbacks: 0,
      timeouts: 0,
    }
    const notes = tel.teamNotes || {}
    const customNoteKeys = Object.keys(notes).filter((k) => k !== '_specialists')

    factions[fid] = {
      actionsApplied: applied,
      actionsRejected: rejected,
      legalityRate,
      messagesSent: tel.messagesSent ?? 0,
      errorCount: (tel.runtimeErrors?.length ?? 0) + (tel.typeErrors?.length ?? 0),
      sampleErrors: [...(tel.typeErrors || []).slice(0, 2), ...(tel.runtimeErrors || []).slice(0, 3)],
      fellBackToBaseline: Boolean(tel.fellBackToBaseline),
      workerStats: {
        totalDelegations: ws.totalDelegations,
        avgConfidence: ws.avgConfidence,
        directiveEfficiency: ws.directiveEfficiency,
        fallbacks: ws.fallbacks ?? 0,
        timeouts: ws.timeouts ?? 0,
        byRole: ws.byRole,
      },
      teamNotes: {
        customKeys: customNoteKeys,
        specialists: notes._specialists || {},
      },
    }

    if (diagTargets.includes(fid)) {
      if (tel.typeErrors?.length) {
        diagnostics.push(`[${fid}] Doctrine failed TypeScript check (${tel.typeErrors.length} error(s)) and fell back to baseline.`)
      }
      if (tel.runtimeErrors?.length) {
        diagnostics.push(`[${fid}] ${tel.runtimeErrors.length} runtime error(s); first: ${tel.runtimeErrors[0]}`)
      }
      if (totalActs > 0 && legalityRate < 0.8) {
        diagnostics.push(`[${fid}] Action legality is ${(legalityRate * 100).toFixed(0)}% (${rejected} rejected); validate targets, ownership, and costs before acting.`)
      }
      if (ws.totalDelegations === 0) {
        diagnostics.push(`[${fid}] Made 0 worker delegations; use ctx.delegate(role, question, options, evidence) for tactical choices.`)
      } else {
        if (ws.directiveEfficiency < 0.55) {
          diagnostics.push(`[${fid}] Low directiveEfficiency (${ws.directiveEfficiency}); keep each role directive under 360 chars with explicit "prioritize ..." and "avoid ..." rules.`)
        }
        for (const [role, rs] of Object.entries(ws.byRole || {})) {
          if (rs.bloated) {
            diagnostics.push(`[${fid}] Role "${role}" directive is ${rs.directiveChars} chars (>360 char weak-worker attention window); trim bloat.`)
          }
        }
        if ((ws.timeouts ?? 0) > 0) {
          diagnostics.push(`[${fid}] ${ws.timeouts} Tinker worker timeout(s) gracefully fell back to sim worker.`)
        }
      }
      const row = compactStandings.find((r) => r.factionId === fid)
      if (row && !row.isWinner) {
        diagnostics.push(`[${fid}] Finished rank #${row.rank} (${row.score}, gap ${row.gapToWinner} vs winner ${matchResult.winnerId}).`)
      }
    }
  }

  const rawTimeline = Array.isArray(matchResult.timeline) ? matchResult.timeline : []
  const step = Math.max(1, Math.ceil(rawTimeline.length / Math.max(1, maxEvents)))
  const keyEvents = []
  for (let i = 0; i < rawTimeline.length && keyEvents.length < maxEvents; i += step) {
    const entry = rawTimeline[i]
    keyEvents.push({
      tick: entry.tick,
      events: (entry.events || []).slice(0, 3),
    })
  }
  if (rawTimeline.length && keyEvents.length && keyEvents[keyEvents.length - 1].tick !== rawTimeline[rawTimeline.length - 1].tick) {
    const last = rawTimeline[rawTimeline.length - 1]
    keyEvents[keyEvents.length - 1] = { tick: last.tick, events: (last.events || []).slice(0, 3) }
  }

  return {
    schema: 'natlang.selfplay-replay/v1',
    world: {
      id: matchResult.worldId,
      family: matchResult.family,
      title: worldSpec?.title ?? null,
      objective: worldSpec?.objective ?? null,
      mutators: Array.isArray(worldSpec?.mutators) ? worldSpec.mutators : [],
      twist: worldSpec?.twist?.id ?? (typeof worldSpec?.twist === 'string' ? worldSpec.twist : null),
    },
    match: {
      seed: matchResult.seed,
      ticksPlayed: matchResult.ticksPlayed,
      winnerId: matchResult.winnerId,
      summary: matchResult.summary,
    },
    standings: compactStandings,
    factions,
    keyEvents,
    diagnostics,
  }
}
