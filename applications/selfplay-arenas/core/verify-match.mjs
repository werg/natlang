#!/usr/bin/env node
// Deterministic `natlang evolve` Verifier for all 180+ Multi-Agent Competitive World Games.
// Usage:
//   node verify-match.mjs --world <worldId> --workspace <dir> [--faction <factionId>] [--seeds 11,29,47] [--worker sim|tinker] [--min-reward 0.50] [--lib-dir <dir>] [--opponent-pool <dir>]
//   node verify-match.mjs --multi-world <w1,w2,...> --workspace <dir> [--seeds 11,29] [--lib-dir <dir>] [--opponent-pool <dir>]
//   node verify-match.mjs --world <worldId> [--world-file <json>] [--faction <id>] --inspect-obs
//
// Reads `doctrine.ts`, `worker_directives.json`, and `strategy.md` from `--workspace`, type-checks
// the doctrine, runs multi-seed competitive matches against rival factions (and optional Hall-of-Fame
// champions from `--opponent-pool`), compares against `weak_baseline`, and emits structured JSON with
// rich replay forensics (`rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, `directiveDiagnostics`).
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ENGINE_BY_ID, findWorld } from './registry.mjs'
import {
  checkFactionDoctrine,
  evaluateDirective,
  loadFactionWorkspace,
  runMatch,
  scoreDirectiveQuality,
} from './harness.mjs'
import { introspectEngine } from './introspect-engine.mjs'
import { mutateWorldSpec } from './world-generator.mjs'
import { composeEngine } from './mechanic-composer.mjs'
import { hashString } from './contract.mjs'

function arg(argv, flag, fallback = null) {
  const i = argv.indexOf(flag)
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback
}

function hasFlag(argv, flag) {
  return argv.includes(flag)
}

function roundNum(v, digits = 3) {
  const n = Number(v)
  if (!Number.isFinite(n)) return 0
  return Number(n.toFixed(digits))
}

function mergeCountMap(target, src) {
  if (!src || typeof src !== 'object') return target
  for (const [k, v] of Object.entries(src)) {
    const n = Number(v)
    if (Number.isFinite(n) && n !== 0) {
      target[k] = (target[k] || 0) + n
    }
  }
  return target
}

function topCounts(countMap, keyName, limit = 8) {
  return Object.entries(countMap || {})
    .filter(([, count]) => Number(count) > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([k, count]) => ({ [keyName]: k, count }))
}

function mergePhaseCounts(target, src) {
  if (!src || typeof src !== 'object') return target
  for (const phase of ['early', 'mid', 'late']) {
    if (src[phase] && typeof src[phase] === 'object') {
      mergeCountMap(target[phase], src[phase])
    }
  }
  return target
}

function emptyPhaseCounts() {
  return { early: {}, mid: {}, late: {} }
}

/**
 * Resolve a world target from:
 * - explicit `--world-file` JSON
 * - a `.json` file path passed as `worldId`
 * - deterministic mutated variant syntax `<baseWorldId>@mut:<seed>[:low|medium|high]`
 * - registered catalog `worldId`
 */
export function resolveWorldTarget(worldId = null, worldFile = null) {
  const fileCandidate = worldFile || (typeof worldId === 'string' && worldId.endsWith('.json') && existsSync(resolve(worldId)) ? worldId : null)
  if (fileCandidate) {
    try {
      const payload = JSON.parse(readFileSync(resolve(fileCandidate), 'utf8'))
      const world = payload.world || payload
      const fam = payload.family || world?.family
      const recipe = payload.recipe || world?.recipe
      let engine = ENGINE_BY_ID.get(fam)
      if (!engine && recipe && typeof recipe === 'object' && recipe.topology && recipe.victoryRule) {
        engine = composeEngine(recipe, {
          worldsCount: Number(payload.worldsCount) || 12,
          seed: Number(payload.seed ?? world?.params?.seedSalt) || 42,
        })
      }
      if (engine && world && world.id) {
        return { ok: true, family: engine.FAMILY_ID, engine, world, resolvedWorldId: worldId || world.id }
      }
      return { ok: false, error: `Invalid worldFile ${fileCandidate}: missing valid family/recipe or world.id` }
    } catch (err) {
      return { ok: false, error: `Failed to load worldFile ${fileCandidate}: ${err.message}` }
    }
  }

  if (typeof worldId === 'string' && worldId.includes('@mut:')) {
    const [baseId, mutSpec] = worldId.split('@mut:')
    const [seedPart, intensityPart] = (mutSpec || '').split(':')
    const baseFound = findWorld(baseId)
    if (!baseFound) {
      return { ok: false, error: `Unknown base worldId in mutated spec: ${worldId}` }
    }
    const seed = /^\d+$/.test(seedPart || '') ? Number(seedPart) : seedPart || 701
    const intensity = ['low', 'medium', 'high'].includes(intensityPart) ? intensityPart : 'medium'
    const mutated = mutateWorldSpec(baseFound.world, seed, { intensity, family: baseFound.family })
    mutated.split = baseFound.world.split || mutated.split
    return {
      ok: true,
      family: baseFound.family,
      engine: baseFound.engine,
      world: mutated,
      resolvedWorldId: worldId,
    }
  }

  const found = findWorld(worldId)
  if (!found) {
    return { ok: false, error: `Unknown worldId: ${worldId}` }
  }
  return {
    ok: true,
    family: found.family,
    engine: found.engine,
    world: found.world,
    resolvedWorldId: worldId || found.world.id,
  }
}

/**
 * Inspect tick-0 live observation & legal action manual for any world (`--inspect-obs`).
 */
export function inspectWorldObservation({ worldId = null, worldFile = null, factionId = null } = {}) {
  const resolved = resolveWorldTarget(worldId, worldFile)
  if (!resolved.ok) {
    return { ok: false, error: resolved.error }
  }
  const info = introspectEngine(resolved.engine, resolved.world, factionId)
  return { ok: true, ...info }
}

/**
 * Load saved Hall-of-Fame champion codebases from `opponentPoolDir` (flat or `<dir>/<family>/`).
 */
export function loadOpponentPool(opponentPoolDir, family = null, engine = null, world = null) {
  if (!opponentPoolDir) return []
  const root = resolve(opponentPoolDir)
  if (!existsSync(root)) return []

  const candidateDirs = []
  const scanDir = (dir, prefix = '') => {
    let entries = []
    try {
      entries = readdirSync(dir).sort()
    } catch {
      return
    }
    for (const name of entries) {
      const full = join(dir, name)
      let st = null
      try {
        st = statSync(full)
      } catch {
        continue
      }
      if (!st.isDirectory()) continue
      if (existsSync(join(full, 'doctrine.ts'))) {
        candidateDirs.push({ id: prefix ? `${prefix}/${name}` : name, dir: full })
      } else if (family && name === family) {
        scanDir(full, name)
      }
    }
  }

  scanDir(root)

  const champions = []
  for (const entry of candidateDirs) {
    try {
      const doctrine = readFileSync(join(entry.dir, 'doctrine.ts'), 'utf8')
      const typeErrors = checkFactionDoctrine(doctrine, engine, world)
      if (typeErrors.length > 0) continue
      const loaded = loadFactionWorkspace(entry.dir, { doctrine, directives: {}, strategy: '' })
      champions.push({
        id: entry.id,
        dir: entry.dir,
        doctrine: loaded.doctrine,
        directives: loaded.directives || {},
        strategy: loaded.strategy || '',
      })
    } catch {
      // skip unreadable champion directory
    }
  }
  return champions
}

export function buildRejectionSummary(candidateTels) {
  const merged = {}
  let totalRejected = 0
  for (const tel of candidateTels) {
    totalRejected += Number(tel?.actionsRejected ?? 0)
    if (tel?.rejectionReasons && typeof tel.rejectionReasons === 'object') {
      mergeCountMap(merged, tel.rejectionReasons)
    }
  }
  return {
    totalRejected,
    topReasons: topCounts(merged, 'reason', 8),
  }
}

export function buildRivalAutopsy(autopsyRecords) {
  if (!autopsyRecords.length) {
    return {
      winningRivalId: null,
      candidate: { avgScore: 0, avgDelegations: 0, avgApplied: 0, avgRejected: 0, topActions: [], actionCountsByPhase: emptyPhaseCounts() },
      topRival: { factionId: null, avgScore: 0, avgDelegations: 0, avgApplied: 0, avgRejected: 0, topActions: [], actionCountsByPhase: emptyPhaseCounts() },
      actionMixGap: [],
      lessons: [],
    }
  }

  const n = autopsyRecords.length
  let candScoreSum = 0
  let candDelSum = 0
  let candAppSum = 0
  let candRejSum = 0
  let rivalScoreSum = 0
  let rivalDelSum = 0
  let rivalAppSum = 0
  let rivalRejSum = 0

  const candActions = {}
  const rivalActions = {}
  const candPhases = emptyPhaseCounts()
  const rivalPhases = emptyPhaseCounts()
  const rivalWinsById = {}

  for (const rec of autopsyRecords) {
    candScoreSum += rec.candScore
    candDelSum += Number(rec.candTel?.delegations ?? 0)
    candAppSum += Number(rec.candTel?.actionsApplied ?? 0)
    candRejSum += Number(rec.candTel?.actionsRejected ?? 0)
    mergeCountMap(candActions, rec.candTel?.actionCounts)
    mergePhaseCounts(candPhases, rec.candTel?.actionCountsByPhase)

    rivalScoreSum += rec.topRivalScore
    rivalDelSum += Number(rec.topRivalTel?.delegations ?? 0)
    rivalAppSum += Number(rec.topRivalTel?.actionsApplied ?? 0)
    rivalRejSum += Number(rec.topRivalTel?.actionsRejected ?? 0)
    mergeCountMap(rivalActions, rec.topRivalTel?.actionCounts)
    mergePhaseCounts(rivalPhases, rec.topRivalTel?.actionCountsByPhase)

    if (rec.topRivalId) {
      rivalWinsById[rec.topRivalId] = (rivalWinsById[rec.topRivalId] || 0) + 1
    }
  }

  const dominantRival =
    Object.entries(rivalWinsById).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] || null

  const allActNames = new Set([...Object.keys(candActions), ...Object.keys(rivalActions)])
  const actionMixGap = [...allActNames]
    .map((action) => {
      const candidateCount = candActions[action] || 0
      const rivalCount = rivalActions[action] || 0
      return {
        action,
        candidateCount,
        rivalCount,
        delta: rivalCount - candidateCount,
      }
    })
    .filter((row) => row.candidateCount + row.rivalCount > 0 && row.delta !== 0)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.action.localeCompare(b.action))
    .slice(0, 6)

  const lessons = []
  const avgCandScore = candScoreSum / n
  const avgRivalScore = rivalScoreSum / n
  const candLeg = candAppSum + candRejSum > 0 ? candAppSum / (candAppSum + candRejSum) : 0
  const rivalLeg = rivalAppSum + rivalRejSum > 0 ? rivalAppSum / (rivalAppSum + rivalRejSum) : 0

  if (avgRivalScore > avgCandScore + 1e-6) {
    const topUnderused = actionMixGap.filter((g) => g.delta > 0).slice(0, 2)
    if (topUnderused.length) {
      lessons.push(
        `Top rival (${dominantRival}) outscored you (${avgRivalScore.toFixed(1)} vs ${avgCandScore.toFixed(1)}) while using more ${topUnderused.map((g) => `${g.action} (${g.rivalCount} vs ${g.candidateCount})`).join(', ')}.`,
      )
    }
    for (const phase of ['early', 'mid', 'late']) {
      const rTop = topCounts(rivalPhases[phase], 'action', 1)[0]
      const cCount = rTop ? candPhases[phase][rTop.action] || 0 : 0
      if (rTop && rTop.count > cCount + 2) {
        lessons.push(`In the ${phase} phase, top rival leaned heavily on ${rTop.action} (${rTop.count} vs your ${cCount}).`)
      }
    }
  }
  if (rivalLeg > candLeg + 0.08 && candRejSum > 0) {
    lessons.push(
      `Action legality lagged top rival (${(candLeg * 100).toFixed(0)}% vs ${(rivalLeg * 100).toFixed(0)}%); validate costs/targets with ctx.lib.safeAct.`,
    )
  }
  if (rivalDelSum > candDelSum && candDelSum === 0) {
    lessons.push('Top rival delegated tactical choices while candidate made 0 delegations.')
  }

  return {
    winningRivalId: dominantRival,
    candidate: {
      avgScore: roundNum(avgCandScore, 2),
      avgDelegations: roundNum(candDelSum / n, 2),
      avgApplied: roundNum(candAppSum / n, 2),
      avgRejected: roundNum(candRejSum / n, 2),
      topActions: topCounts(candActions, 'action', 6),
      actionCountsByPhase: candPhases,
    },
    topRival: {
      factionId: dominantRival,
      avgScore: roundNum(avgRivalScore, 2),
      avgDelegations: roundNum(rivalDelSum / n, 2),
      avgApplied: roundNum(rivalAppSum / n, 2),
      avgRejected: roundNum(rivalRejSum / n, 2),
      topActions: topCounts(rivalActions, 'action', 6),
      actionCountsByPhase: rivalPhases,
    },
    actionMixGap,
    lessons: lessons.slice(0, 5),
  }
}

export function buildRegimeDiagnostics(candidateTels) {
  const regimeMap = new Map()
  let synergiesTriggered = 0
  let spamPenalties = 0
  let specialistIntelHits = 0
  let latePivotHits = 0
  let scoreDeltaSum = 0
  let scoreDeltaCount = 0

  let intelCalls = 0
  let intelAlignedHits = 0
  let conditionalRulesMatched = 0

  for (const tel of candidateTels) {
    const rd = tel?.regimeDiagnostics
    if (rd && typeof rd === 'object') {
      if (rd.regimeId || rd.regimeName) {
        const key = String(rd.regimeId || rd.regimeName)
        const prev = regimeMap.get(key) || {
          regimeId: rd.regimeId || key,
          regimeName: rd.regimeName || key,
          count: 0,
        }
        prev.count++
        regimeMap.set(key, prev)
      }
      synergiesTriggered += Number(rd.synergiesTriggered ?? 0)
      spamPenalties += Number(rd.spamPenalties ?? 0)
      specialistIntelHits += Number(rd.specialistIntelHits ?? 0)
      latePivotHits += Number(rd.latePivotHits ?? 0)
      if (typeof rd.regimeScoreDelta === 'number' && Number.isFinite(rd.regimeScoreDelta)) {
        scoreDeltaSum += rd.regimeScoreDelta
        scoreDeltaCount++
      }
    }
    const si = tel?.specialistIntelStats
    if (si && typeof si === 'object') {
      intelCalls += Number(si.calls ?? 0)
      intelAlignedHits += Number(si.alignedHits ?? 0)
      conditionalRulesMatched += Number(si.conditionalRulesMatched ?? 0)
    }
  }

  return {
    regimesSeen: [...regimeMap.values()].sort((a, b) => b.count - a.count || String(a.regimeId).localeCompare(String(b.regimeId))),
    synergiesTriggered,
    spamPenalties,
    specialistIntelHits,
    latePivotHits,
    avgRegimeScoreDelta: scoreDeltaCount ? roundNum(scoreDeltaSum / scoreDeltaCount, 2) : 0,
    specialistIntelStats: {
      calls: intelCalls,
      alignedHits: intelAlignedHits,
      conditionalRulesMatched,
    },
  }
}

export function buildDirectiveDiagnostics(directives = {}, candidateTels = []) {
  const roleNames = new Set(Object.keys(directives || {}))
  const roleCallAgg = {}
  let conditionalRulesMatched = 0

  for (const tel of candidateTels) {
    const byRole = tel?.workerStats?.byRole || {}
    for (const [role, stats] of Object.entries(byRole)) {
      roleNames.add(role)
      if (!roleCallAgg[role]) {
        roleCallAgg[role] = { delegations: 0, confWeighted: 0 }
      }
      const count = Number(stats?.count ?? 0)
      roleCallAgg[role].delegations += count
      roleCallAgg[role].confWeighted += count * Number(stats?.avgConfidence ?? 0)
    }
    if (typeof tel?.specialistIntelStats?.conditionalRulesMatched === 'number') {
      conditionalRulesMatched += tel.specialistIntelStats.conditionalRulesMatched
    } else if (typeof tel?.workerStats?.conditionalRulesMatched === 'number') {
      conditionalRulesMatched += tel.workerStats.conditionalRulesMatched
    }
  }

  const byRole = {}
  const scores = []
  const bloatedRoles = []

  for (const role of [...roleNames].sort()) {
    const text = typeof directives?.[role] === 'string' ? directives[role] : ''
    const ev = evaluateDirective(text)
    const qualityScore = scoreDirectiveQuality(text)
    const agg = roleCallAgg[role] || { delegations: 0, confWeighted: 0 }
    if (ev.bloated) bloatedRoles.push(role)
    scores.push(qualityScore)
    byRole[role] = {
      chars: ev.chars,
      bloated: ev.bloated,
      score: qualityScore,
      priorityRules: ev.priorityRules,
      avoidRules: ev.avoidRules,
      delegations: agg.delegations,
      avgConfidence: agg.delegations > 0 ? roundNum(agg.confWeighted / agg.delegations, 3) : 0,
    }
  }

  return {
    avgScore: scores.length ? roundNum(scores.reduce((a, b) => a + b, 0) / scores.length, 3) : 0,
    bloatedRoles,
    conditionalRulesMatched,
    byRole,
  }
}

function writeReportAndCapture(payload, { workspaceDir, reportFile = null, captureDir = null } = {}) {
  if (reportFile) {
    try {
      const rp = resolve(reportFile)
      mkdirSync(dirname(rp), { recursive: true })
      const tmp = `${rp}.tmp.${process.pid}`
      writeFileSync(tmp, JSON.stringify(payload, null, 2) + '\n', 'utf8')
      renameSync(tmp, rp)
    } catch {
      // never fail verification on report write error
    }
  }
  if (captureDir && workspaceDir) {
    try {
      const cd = resolve(captureDir)
      mkdirSync(cd, { recursive: true })
      for (const fname of ['doctrine.ts', 'worker_directives.json', 'strategy.md']) {
        const src = join(workspaceDir, fname)
        if (existsSync(src)) copyFileSync(src, join(cd, fname))
      }
    } catch {
      // best-effort snapshot capture for peer Elo self-play
    }
  }
  return payload
}

function validateWorkspaceFiles(workspaceDir, candidate, meta, engine = null, world = null) {
  const dirPath = join(workspaceDir, 'worker_directives.json')
  if (existsSync(dirPath)) {
    try {
      const parsed = JSON.parse(readFileSync(dirPath, 'utf8'))
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return {
          ok: false,
          reward: 0,
          ...meta,
          hasTypeOrJsonError: true,
          totalDelegations: 0,
          totalRuntimeErrors: 0,
          problems: ['worker_directives.json must be a JSON object mapping role names to concise directive strings.'],
        }
      }
    } catch (err) {
      return {
        ok: false,
        reward: 0,
        ...meta,
        hasTypeOrJsonError: true,
        totalDelegations: 0,
        totalRuntimeErrors: 0,
        problems: [`Invalid JSON in worker_directives.json: ${err.message}`],
      }
    }
  }

  const typeErrors = checkFactionDoctrine(candidate.doctrine, engine, world)
  if (typeErrors.length) {
    return {
      ok: false,
      reward: 0,
      ...meta,
      hasTypeOrJsonError: true,
      totalDelegations: 0,
      totalRuntimeErrors: 0,
      problems: typeErrors,
    }
  }
  return null
}

export async function verifyWorkspace({
  worldId = null,
  workspaceDir,
  worldFile = null,
  factionId = null,
  seeds = [11, 29, 47],
  workerMode = 'sim',
  minReward = 0.5,
  requireBeatBaseline = true,
  libDir = null,
  opponentPoolDir = null,
  enableRegimes = undefined,
  reportFile = null,
  captureDir = null,
}) {
  const resolved = resolveWorldTarget(worldId, worldFile)
  if (!resolved.ok) {
    return writeReportAndCapture(
      { ok: false, reward: 0, error: resolved.error },
      { workspaceDir, reportFile, captureDir },
    )
  }

  const { engine, world, resolvedWorldId } = resolved
  const targetFaction = factionId || world.factions[0].id
  const weakBase = engine.baselineCodebase(world, targetFaction, 'weak_baseline')
  const candidate = loadFactionWorkspace(workspaceDir, weakBase)

  const finish = (payload) => writeReportAndCapture(payload, { workspaceDir, reportFile, captureDir })

  // 1-2. Validate worker_directives.json and doctrine.ts (strict per-engine TypeScript contract)
  const validationFailure = validateWorkspaceFiles(
    workspaceDir,
    candidate,
    {
      worldId: resolvedWorldId,
      family: engine.FAMILY_ID,
      factionId: targetFaction,
    },
    engine,
    world,
  )
  if (validationFailure) return finish(validationFailure)

  // Load optional Hall-of-Fame opponent pool
  const poolChampions = loadOpponentPool(opponentPoolDir, engine.FAMILY_ID, engine, world)
  const championsUsed = new Set()

  // 3. Run paired matches across seeds: candidate vs rivals AND baseline vs same rivals
  const matchReports = []
  const candidateTels = []
  const autopsyRecords = []
  let wins = 0
  let totalPlacement = 0
  let totalCandScore = 0
  let totalBaseScore = 0
  let totalRivalTop = 0
  let totalRuntimeErrors = 0
  let totalRejected = 0
  let totalApplied = 0
  let totalDelegations = 0
  const nFactions = Math.max(2, world.factions.length)
  const rivalFactions = world.factions.filter((f) => f.id !== targetFaction)

  let firstSeedContext = null

  for (let matchIdx = 0; matchIdx < seeds.length; matchIdx++) {
    const seed = seeds[matchIdx]
    const rivalCodebases = {}
    for (const f of rivalFactions) {
      rivalCodebases[f.id] = engine.baselineCodebase(world, f.id, f.style || 'balanced')
    }

    let poolOpponentUsed = null
    if (poolChampions.length > 0 && rivalFactions.length > 0) {
      const champIdx = (hashString(`${world.id}:${seed}:${matchIdx}`) + matchIdx) % poolChampions.length
      const champ = poolChampions[champIdx]
      const seat = rivalFactions[matchIdx % rivalFactions.length]
      rivalCodebases[seat.id] = {
        doctrine: champ.doctrine,
        directives: champ.directives,
        strategy: champ.strategy,
      }
      poolOpponentUsed = { seat: seat.id, champion: champ.id }
      championsUsed.add(champ.id)
    }

    const extraMatchOpts = {}
    if (libDir) extraMatchOpts.libDir = resolve(libDir)
    if (enableRegimes !== undefined) extraMatchOpts.enableRegimes = Boolean(enableRegimes)

    const candMatch = await runMatch(engine, world, {
      codebases: { ...rivalCodebases, [targetFaction]: candidate },
      seed,
      workerMode,
      ...extraMatchOpts,
    })
    const baseMatch = await runMatch(engine, world, {
      codebases: { ...rivalCodebases, [targetFaction]: weakBase },
      seed,
      workerMode: 'sim',
      ...extraMatchOpts,
    })

    const candRow = candMatch.standings.find((s) => s.factionId === targetFaction)
    const baseRow = baseMatch.standings.find((s) => s.factionId === targetFaction)
    const rivalRows = candMatch.standings
      .filter((s) => s.factionId !== targetFaction)
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    const bestRivalRow = rivalRows[0] || null
    const rivalTop = bestRivalRow?.score ?? 0

    const candScore = candRow?.score ?? 0
    const baseScore = baseRow?.score ?? 0
    const rank = candRow?.rank ?? nFactions
    const won = candMatch.winnerId === targetFaction
    if (won) wins++
    totalPlacement += Math.max(0, Math.min(1, (nFactions - rank) / (nFactions - 1)))
    totalCandScore += candScore
    totalBaseScore += baseScore
    totalRivalTop += rivalTop

    const tel = candMatch.telemetry[targetFaction] || {
      actionsApplied: 0,
      actionsRejected: 0,
      runtimeErrors: [],
      delegations: 0,
    }
    if (matchIdx === 0) {
      firstSeedContext = {
        seed,
        rivalCodebases,
        extraMatchOpts,
        candScore,
        actionCounts: { ...(tel.actionCounts || {}) },
      }
    }
    candidateTels.push(tel)
    totalRuntimeErrors += (tel.runtimeErrors || []).length
    totalRejected += tel.actionsRejected ?? 0
    totalApplied += tel.actionsApplied ?? 0
    totalDelegations += tel.delegations ?? 0

    const topRivalId = bestRivalRow?.factionId || null
    const topRivalTel = topRivalId ? candMatch.telemetry?.[topRivalId] || null : null
    autopsyRecords.push({
      candTel: tel,
      candScore,
      topRivalId,
      topRivalTel,
      topRivalScore: bestRivalRow?.score ?? 0,
      won,
    })

    matchReports.push({
      seed,
      won,
      rank,
      candidateScore: candScore,
      baselineScore: baseScore,
      rivalTopScore: rivalTop,
      topRivalId,
      ...(poolOpponentUsed ? { poolOpponent: poolOpponentUsed } : {}),
      delegations: tel.delegations ?? 0,
      actionsApplied: tel.actionsApplied ?? 0,
      actionsRejected: tel.actionsRejected ?? 0,
      runtimeErrors: (tel.runtimeErrors || []).slice(0, 3),
      summary: candMatch.summary,
      sampleEvents: (candMatch.timeline || []).slice(-4),
    })
  }

  const n = Math.max(1, seeds.length)
  const winRate = wins / n
  const avgPlacement = totalPlacement / n
  const avgCand = totalCandScore / n
  const avgBase = totalBaseScore / n
  const avgRival = totalRivalTop / n
  // Strictly monotonic, scale- and sign-safe tanh margin in (0, 1) (never flat-capped or broken by negative scores)
  const relativeMargin = 0.5 * (1 + Math.tanh((avgCand - avgRival) / Math.max(25, Math.abs(avgRival) * 0.5)))
  const baselineLift = Math.max(0, Math.min(1, (avgCand - avgBase) / Math.max(20, Math.abs(avgBase) * 0.5 + 20)))
  const legalityRate = totalApplied + totalRejected > 0 ? totalApplied / (totalApplied + totalRejected) : 0
  const beatBaseline = avgCand > avgBase + 1e-6

  // Fast counterfactual delegation-reliance signal: perturb candidate's worker choices on seed[0] and observe whether decisions/outcomes change
  const codeUsesReturnValue = /(?:const|let|var|=|return|if\s*\(|switch\s*\()[\s\S]{0,60}(?:await\s+)?ctx\.delegate\s*\(/.test(
    String(candidate.doctrine || ''),
  )
  let delegationReliance = {
    checked: false,
    codeUsesReturnValue,
    reliesOnDelegation: false,
    actionsDiffer: false,
    scoreDeltaUnderPerturb: 0,
    actionMixL1Delta: 0,
  }
  if (totalDelegations > 0 && totalRuntimeErrors === 0 && firstSeedContext) {
    try {
      const perturbMatch = await runMatch(engine, world, {
        codebases: { ...firstSeedContext.rivalCodebases, [targetFaction]: candidate },
        seed: firstSeedContext.seed,
        workerMode: 'sim',
        delegatePerturb: 'invert',
        delegatePerturbFactionId: targetFaction,
        ...firstSeedContext.extraMatchOpts,
      })
      const pRow = perturbMatch.standings.find((s) => s.factionId === targetFaction)
      const pScore = pRow?.score ?? 0
      const pCounts = perturbMatch.telemetry?.[targetFaction]?.actionCounts || {}
      const keys = new Set([...Object.keys(firstSeedContext.actionCounts), ...Object.keys(pCounts)])
      let l1 = 0
      for (const k of keys) {
        l1 += Math.abs((firstSeedContext.actionCounts[k] || 0) - (pCounts[k] || 0))
      }
      const scoreDelta = roundNum(firstSeedContext.candScore - pScore, 2)
      const actionsDiffer = l1 > 0
      const reliesOnDelegation = Boolean(actionsDiffer || Math.abs(scoreDelta) > 1e-6)
      delegationReliance = {
        checked: true,
        codeUsesReturnValue,
        reliesOnDelegation,
        actionsDiffer,
        scoreDeltaUnderPerturb: scoreDelta,
        actionMixL1Delta: l1,
      }
    } catch {
      // keep non-fatal diagnostic default if probe fails
    }
  }

  // Smooth multi-faction composite game objective reward in [0, 1]; strictly 0 on runtime errors or zero delegations
  const rawReward =
    totalRuntimeErrors > 0 || totalDelegations === 0
      ? 0
      : 0.35 * avgPlacement + 0.3 * relativeMargin + 0.2 * baselineLift + 0.15 * legalityRate
  const reward = roundNum(Math.max(0, Math.min(1, rawReward)), 4)

  const problems = []
  if (totalRuntimeErrors > 0) problems.push(`Runtime errors occurred (${totalRuntimeErrors}) during simulation.`)
  if (requireBeatBaseline && !beatBaseline) {
    problems.push(`Candidate average score (${avgCand.toFixed(1)}) did not beat weak_baseline (${avgBase.toFixed(1)}).`)
  }
  if (reward < minReward) {
    problems.push(
      `Composite game reward ${reward} is below target threshold ${minReward} (winRate=${(winRate * 100).toFixed(0)}%, avgScore=${avgCand.toFixed(1)} vs rivalTop=${avgRival.toFixed(1)}).`,
    )
  }
  if (totalDelegations === 0) {
    problems.push('Doctrine never delegated to weaker worker specialists (ctx.delegate). Combine crisp tactics with worker delegation.')
  }

  const rejectionSummary = buildRejectionSummary(candidateTels)
  const rivalAutopsy = buildRivalAutopsy(autopsyRecords)
  const regimeDiagnostics = buildRegimeDiagnostics(candidateTels)
  const directiveDiagnostics = buildDirectiveDiagnostics(candidate.directives, candidateTels)

  if (delegationReliance.checked && !delegationReliance.reliesOnDelegation && rivalAutopsy.lessons.length < 5) {
    rivalAutopsy.lessons.push(
      'Counterfactual probe: perturbing ctx.delegate() outputs did not alter your action mix or score; wire delegated choices directly into branching decisions.',
    )
  }

  return finish({
    ok: problems.length === 0,
    reward,
    worldId: resolvedWorldId,
    family: engine.FAMILY_ID,
    factionId: targetFaction,
    hasTypeOrJsonError: false,
    winRate: roundNum(winRate, 3),
    avgCandidateScore: roundNum(avgCand, 2),
    avgBaselineScore: roundNum(avgBase, 2),
    avgRivalTopScore: roundNum(avgRival, 2),
    relativeMargin: roundNum(relativeMargin, 4),
    improvementOverBaseline: roundNum(avgCand - avgBase, 2),
    legalityRate: roundNum(legalityRate, 3),
    totalDelegations,
    totalRuntimeErrors,
    delegationReliance,
    ...(opponentPoolDir
      ? {
          opponentPool: {
            dir: resolve(opponentPoolDir),
            championsLoaded: poolChampions.length,
            championsUsed: [...championsUsed].sort(),
          },
        }
      : {}),
    rejectionSummary,
    rivalAutopsy,
    regimeDiagnostics,
    directiveDiagnostics,
    problems,
    matches: matchReports,
  })
}

/**
 * Evaluate the SAME workspace (`doctrine.ts` + `worker_directives.json`) across multiple worlds
 * (`--multi-world w1,w2,...`) and aggregate metrics, forensics, and per-world breakdown.
 */
export async function verifyMultiWorld({
  worldIds,
  workspaceDir,
  factionId = null,
  seeds = [11, 29],
  workerMode = 'sim',
  minReward = 0.5,
  requireBeatBaseline = true,
  libDir = null,
  opponentPoolDir = null,
  enableRegimes = undefined,
  reportFile = null,
  captureDir = null,
}) {
  const list = (Array.isArray(worldIds) ? worldIds : String(worldIds || '').split(','))
    .map((s) => String(s).trim())
    .filter(Boolean)

  if (!list.length) {
    return writeReportAndCapture(
      { ok: false, reward: 0, error: 'verifyMultiWorld requires at least one worldId.' },
      { workspaceDir, reportFile, captureDir },
    )
  }

  const perWorld = []
  let hasAnyTypeOrJsonError = false
  let hasAnyZeroDelegation = false
  let hasAnyWorldError = false
  let totalRuntimeErrors = 0
  let totalDelegations = 0

  const mergedRejectionReasons = {}
  let totalRejected = 0
  let totalApplied = 0

  const mergedRegimeMap = new Map()
  let synergiesTriggered = 0
  let spamPenalties = 0
  let specialistIntelHits = 0
  let latePivotHits = 0
  let regimeDeltaSum = 0
  let intelCalls = 0
  let intelAlignedHits = 0
  let conditionalRulesMatched = 0
  const championsUsed = new Set()
  let championsLoaded = 0

  for (const wid of list) {
    const res = await verifyWorkspace({
      worldId: wid,
      workspaceDir,
      factionId,
      seeds,
      workerMode,
      minReward,
      requireBeatBaseline,
      libDir,
      opponentPoolDir,
      enableRegimes,
      reportFile: null,
      captureDir: null,
    })

    if (res.error) {
      hasAnyWorldError = true
      perWorld.push({ worldId: wid, ok: false, reward: 0, error: res.error, problems: [res.error] })
      continue
    }
    if (res.hasTypeOrJsonError) hasAnyTypeOrJsonError = true
    if ((res.totalDelegations ?? 0) === 0) hasAnyZeroDelegation = true
    totalRuntimeErrors += res.totalRuntimeErrors ?? 0
    totalDelegations += res.totalDelegations ?? 0

    for (const m of res.matches || []) {
      totalApplied += m.actionsApplied ?? 0
      totalRejected += m.actionsRejected ?? 0
    }
    for (const r of res.rejectionSummary?.topReasons || []) {
      mergedRejectionReasons[r.reason] = (mergedRejectionReasons[r.reason] || 0) + r.count
    }

    const rd = res.regimeDiagnostics
    if (rd) {
      for (const entry of rd.regimesSeen || []) {
        const key = String(entry.regimeId || entry.regimeName)
        const prev = mergedRegimeMap.get(key) || { regimeId: entry.regimeId, regimeName: entry.regimeName, count: 0 }
        prev.count += entry.count || 1
        mergedRegimeMap.set(key, prev)
      }
      synergiesTriggered += rd.synergiesTriggered ?? 0
      spamPenalties += rd.spamPenalties ?? 0
      specialistIntelHits += rd.specialistIntelHits ?? 0
      latePivotHits += rd.latePivotHits ?? 0
      regimeDeltaSum += rd.avgRegimeScoreDelta ?? 0
      intelCalls += rd.specialistIntelStats?.calls ?? 0
      intelAlignedHits += rd.specialistIntelStats?.alignedHits ?? 0
      conditionalRulesMatched += rd.specialistIntelStats?.conditionalRulesMatched ?? 0
    }

    if (res.opponentPool) {
      championsLoaded = Math.max(championsLoaded, res.opponentPool.championsLoaded || 0)
      for (const c of res.opponentPool.championsUsed || []) championsUsed.add(c)
    }

    perWorld.push({
      worldId: res.worldId,
      family: res.family,
      factionId: res.factionId,
      ok: res.ok,
      reward: res.reward,
      winRate: res.winRate,
      avgCandidateScore: res.avgCandidateScore,
      avgBaselineScore: res.avgBaselineScore,
      avgRivalTopScore: res.avgRivalTopScore,
      improvementOverBaseline: res.improvementOverBaseline,
      legalityRate: res.legalityRate,
      totalDelegations: res.totalDelegations,
      totalRuntimeErrors: res.totalRuntimeErrors,
      rejectionSummary: res.rejectionSummary,
      rivalAutopsy: res.rivalAutopsy,
      regimeDiagnostics: res.regimeDiagnostics,
      problems: res.problems || [],
    })
  }

  const validWorlds = perWorld.filter((w) => !w.error)
  const nW = Math.max(1, validWorlds.length)
  const mean = (fn) => validWorlds.reduce((acc, w) => acc + Number(fn(w) || 0), 0) / nW

  const rawReward =
    hasAnyWorldError || hasAnyTypeOrJsonError || totalRuntimeErrors > 0 || hasAnyZeroDelegation || totalDelegations === 0
      ? 0
      : mean((w) => w.reward)
  const reward = roundNum(Math.max(0, Math.min(1, rawReward)), 4)
  const winRate = roundNum(mean((w) => w.winRate), 3)
  const avgCandidateScore = roundNum(mean((w) => w.avgCandidateScore), 2)
  const avgBaselineScore = roundNum(mean((w) => w.avgBaselineScore), 2)
  const avgRivalTopScore = roundNum(mean((w) => w.avgRivalTopScore), 2)
  const improvementOverBaseline = roundNum(mean((w) => w.improvementOverBaseline), 2)
  const legalityRate = totalApplied + totalRejected > 0 ? roundNum(totalApplied / (totalApplied + totalRejected), 3) : roundNum(mean((w) => w.legalityRate), 3)

  const problems = []
  if (hasAnyWorldError) problems.push('One or more worlds in --multi-world could not be loaded.')
  if (hasAnyTypeOrJsonError) problems.push('TypeScript or worker_directives.json validation failed.')
  if (totalRuntimeErrors > 0) problems.push(`Runtime errors occurred across multi-world evaluation (${totalRuntimeErrors} total).`)
  if (hasAnyZeroDelegation) {
    const zeroWorlds = validWorlds.filter((w) => (w.totalDelegations ?? 0) === 0).map((w) => w.worldId)
    problems.push(`Zero worker delegations occurred on world(s): ${zeroWorlds.join(', ')}.`)
  }
  if (requireBeatBaseline && improvementOverBaseline <= 1e-6) {
    problems.push(
      `Multi-world average improvementOverBaseline (${improvementOverBaseline}) did not beat weak_baseline across ${list.length} worlds.`,
    )
  }
  if (reward < minReward) {
    problems.push(`Multi-world composite reward ${reward} is below target threshold ${minReward} across ${list.length} worlds.`)
  }

  // Merge candidate vs rival autopsy lessons across worlds
  const combinedLessons = []
  for (const w of validWorlds) {
    for (const l of w.rivalAutopsy?.lessons || []) {
      if (combinedLessons.length < 6) combinedLessons.push(`[${w.worldId}] ${l}`)
    }
  }

  const firstValid = validWorlds[0] || {}
  const dirPath = join(workspaceDir, 'worker_directives.json')
  let parsedDirectives = {}
  if (existsSync(dirPath)) {
    try {
      const p = JSON.parse(readFileSync(dirPath, 'utf8'))
      if (p && typeof p === 'object' && !Array.isArray(p)) parsedDirectives = p
    } catch {
      // handled above
    }
  }
  const directiveDiagnostics = buildDirectiveDiagnostics(parsedDirectives, [])
  directiveDiagnostics.conditionalRulesMatched = conditionalRulesMatched

  const payload = {
    ok: problems.length === 0,
    mode: 'multi-world',
    reward,
    worldIds: list,
    worldCount: list.length,
    family: firstValid.family || null,
    hasTypeOrJsonError: hasAnyTypeOrJsonError,
    winRate,
    avgCandidateScore,
    avgBaselineScore,
    avgRivalTopScore,
    improvementOverBaseline,
    legalityRate,
    totalDelegations,
    totalRuntimeErrors,
    ...(opponentPoolDir
      ? {
          opponentPool: {
            dir: resolve(opponentPoolDir),
            championsLoaded,
            championsUsed: [...championsUsed].sort(),
          },
        }
      : {}),
    rejectionSummary: {
      totalRejected,
      topReasons: topCounts(mergedRejectionReasons, 'reason', 8),
    },
    rivalAutopsy: {
      lessons: combinedLessons,
      byWorld: validWorlds.map((w) => ({
        worldId: w.worldId,
        winningRivalId: w.rivalAutopsy?.winningRivalId ?? null,
        candidateAvgScore: w.avgCandidateScore,
        rivalAvgScore: w.avgRivalTopScore,
        actionMixGap: (w.rivalAutopsy?.actionMixGap || []).slice(0, 3),
      })),
    },
    regimeDiagnostics: {
      regimesSeen: [...mergedRegimeMap.values()].sort((a, b) => b.count - a.count),
      synergiesTriggered,
      spamPenalties,
      specialistIntelHits,
      latePivotHits,
      avgRegimeScoreDelta: roundNum(regimeDeltaSum / nW, 2),
      specialistIntelStats: {
        calls: intelCalls,
        alignedHits: intelAlignedHits,
        conditionalRulesMatched,
      },
    },
    directiveDiagnostics,
    problems,
    worlds: perWorld,
  }

  return writeReportAndCapture(payload, { workspaceDir, reportFile, captureDir })
}

function compactForCliStdout(result, includeFullEvents = false) {
  if (includeFullEvents || !result || typeof result !== 'object') return result
  const stripMatches = (matches) =>
    Array.isArray(matches)
      ? matches.map(({ sampleEvents, ...rest }) => rest)
      : matches
  const out = { ...result }
  if (Array.isArray(out.matches)) out.matches = stripMatches(out.matches)
  if (Array.isArray(out.worlds)) {
    out.worlds = out.worlds.map((w) =>
      w && typeof w === 'object' && Array.isArray(w.matches)
        ? { ...w, matches: stripMatches(w.matches) }
        : w,
    )
  }
  return out
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2)
  const worldId = arg(argv, '--world', null)
  const worldFile = arg(argv, '--world-file', null)
  const multiWorldRaw = arg(argv, '--multi-world', null)
  const workspaceDir = resolve(arg(argv, '--workspace', '.'))
  const factionId = arg(argv, '--faction', null)
  const inspectObs = hasFlag(argv, '--inspect-obs')
  const seedsRaw = arg(argv, '--seeds', null)
  const workerMode = arg(argv, '--worker', 'sim')
  const minReward = Number(arg(argv, '--min-reward', '0.50'))
  const requireBeatBaseline = !hasFlag(argv, '--no-beat-baseline')
  const libDir = arg(argv, '--lib-dir', null)
  const opponentPoolDir = arg(argv, '--opponent-pool', null)
  const enableRegimes = hasFlag(argv, '--no-regimes') ? false : undefined
  const reportFile = arg(argv, '--report-file', null)
  const captureDir = arg(argv, '--capture-dir', null)
  const fullEvents = hasFlag(argv, '--full-events')

  if (inspectObs) {
    if (!worldId && !worldFile) {
      console.error('Usage: node verify-match.mjs --world <worldId> [--world-file <json>] [--faction <id>] --inspect-obs')
      process.exit(2)
    }
    const info = inspectWorldObservation({ worldId, worldFile, factionId })
    console.log(JSON.stringify(info, null, 2))
    process.exit(info.ok ? 0 : 1)
  }

  if (multiWorldRaw) {
    const worldIds = multiWorldRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    const seeds = (seedsRaw || '11,29')
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n))
    const result = await verifyMultiWorld({
      worldIds,
      workspaceDir,
      factionId,
      seeds,
      workerMode,
      minReward,
      requireBeatBaseline,
      libDir,
      opponentPoolDir,
      enableRegimes,
      reportFile,
      captureDir,
    })
    console.log(JSON.stringify(compactForCliStdout(result, fullEvents), null, 2))
    process.exit(result.ok ? 0 : 1)
  }

  if (!worldId && !worldFile) {
    console.error(
      'Usage: node verify-match.mjs --world <worldId> [--world-file <json>] [--multi-world w1,w2,...] --workspace <dir> [--faction <id>] [--seeds 11,29,47] [--lib-dir <dir>] [--opponent-pool <dir>] [--inspect-obs]',
    )
    process.exit(2)
  }

  const seeds = (seedsRaw || '11,29,47')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n))

  const result = await verifyWorkspace({
    worldId,
    worldFile,
    workspaceDir,
    factionId,
    seeds,
    workerMode,
    minReward,
    requireBeatBaseline,
    libDir,
    opponentPoolDir,
    enableRegimes,
    reportFile,
    captureDir,
  })
  console.log(JSON.stringify(compactForCliStdout(result, fullEvents), null, 2))
  process.exit(result.ok ? 0 : 1)
}
