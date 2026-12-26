#!/usr/bin/env node
// Deterministic `natlang evolve` Verifier for any of the 120 Multi-Agent Competitive World Games.
// Usage:
//   node verify-match.mjs --world <worldId> --workspace <dir> [--faction <factionId>] [--seeds 11,29,47] [--worker sim|tinker] [--min-score 0.55]
//
// Reads `doctrine.ts`, `worker_directives.json`, and `strategy.md` from `--workspace`, type-checks
// the doctrine, runs multi-seed competitive matches against rival factions (comparing against the
// faction's starting weak_baseline!), and prints structured JSON + exits 0 if the evolved codebase
// beats baseline and clears the objective threshold (or exits 1 with rich replay diagnosis for the Architect).
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ENGINE_BY_ID, findWorld } from './registry.mjs'
import { checkFactionDoctrine, loadFactionWorkspace, runMatch } from './harness.mjs'

function arg(argv, flag, fallback = null) {
  const i = argv.indexOf(flag)
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback
}

export async function verifyWorkspace({
  worldId,
  workspaceDir,
  worldFile = null,
  factionId = null,
  seeds = [11, 29, 47],
  workerMode = 'sim',
  minReward = 0.55,
  requireBeatBaseline = true,
  reportFile = null,
  captureDir = null,
}) {
  let found = null
  if (worldFile) {
    try {
      const payload = JSON.parse(readFileSync(resolve(worldFile), 'utf8'))
      const fam = payload.family || payload.world?.family
      const engine = ENGINE_BY_ID.get(fam)
      const world = payload.world || payload
      if (engine && world && world.id) {
        found = { family: engine.FAMILY_ID, engine, world }
      }
    } catch (err) {
      return { ok: false, reward: 0, error: `Failed to load worldFile ${worldFile}: ${err.message}` }
    }
  } else {
    found = findWorld(worldId)
  }
  if (!found) {
    return { ok: false, reward: 0, error: `Unknown worldId: ${worldId}` }
  }
  const { engine, world } = found
  const resolvedWorldId = worldId || world.id
  const targetFaction = factionId || world.factions[0].id
  const weakBase = engine.baselineCodebase(world, targetFaction, 'weak_baseline')
  const candidate = loadFactionWorkspace(workspaceDir, weakBase)

  const finish = (payload) => {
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
    if (captureDir) {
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

  // 1. Validate worker_directives.json syntax explicitly
  const dirPath = join(workspaceDir, 'worker_directives.json')
  if (existsSync(dirPath)) {
    try {
      const parsed = JSON.parse(readFileSync(dirPath, 'utf8'))
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return finish({
          ok: false,
          reward: 0,
          worldId: resolvedWorldId,
          family: engine.FAMILY_ID,
          factionId: targetFaction,
          hasTypeOrJsonError: true,
          totalDelegations: 0,
          totalRuntimeErrors: 0,
          problems: ['worker_directives.json must be a JSON object mapping role names to concise directive strings.'],
        })
      }
    } catch (err) {
      return finish({
        ok: false,
        reward: 0,
        worldId: resolvedWorldId,
        family: engine.FAMILY_ID,
        factionId: targetFaction,
        hasTypeOrJsonError: true,
        totalDelegations: 0,
        totalRuntimeErrors: 0,
        problems: [`Invalid JSON in worker_directives.json: ${err.message}`],
      })
    }
  }

  // 2. Real TypeScript check of doctrine.ts
  const typeErrors = checkFactionDoctrine(candidate.doctrine)
  if (typeErrors.length) {
    return finish({
      ok: false,
      reward: 0,
      worldId: resolvedWorldId,
      family: engine.FAMILY_ID,
      factionId: targetFaction,
      hasTypeOrJsonError: true,
      totalDelegations: 0,
      totalRuntimeErrors: 0,
      problems: typeErrors,
    })
  }

  // 3. Run paired matches across seeds: candidate vs rivals AND baseline vs same rivals
  const matchReports = []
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

  for (const seed of seeds) {
    const rivalCodebases = {}
    for (const f of world.factions) {
      if (f.id === targetFaction) continue
      rivalCodebases[f.id] = engine.baselineCodebase(world, f.id, f.style || 'balanced')
    }

    const candMatch = await runMatch(engine, world, {
      codebases: { ...rivalCodebases, [targetFaction]: candidate },
      seed,
      workerMode,
    })
    const baseMatch = await runMatch(engine, world, {
      codebases: { ...rivalCodebases, [targetFaction]: weakBase },
      seed,
      workerMode: 'sim',
    })

    const candRow = candMatch.standings.find((s) => s.factionId === targetFaction)
    const baseRow = baseMatch.standings.find((s) => s.factionId === targetFaction)
    const rivalTop = Math.max(
      1,
      ...candMatch.standings.filter((s) => s.factionId !== targetFaction).map((s) => s.score),
    )

    const candScore = candRow?.score ?? 0
    const baseScore = baseRow?.score ?? 0
    const rank = candRow?.rank ?? nFactions
    const won = candMatch.winnerId === targetFaction
    if (won) wins++
    totalPlacement += Math.max(0, Math.min(1, (nFactions - rank) / (nFactions - 1)))
    totalCandScore += candScore
    totalBaseScore += baseScore
    totalRivalTop += rivalTop

    const tel = candMatch.telemetry[targetFaction]
    totalRuntimeErrors += tel.runtimeErrors.length
    totalRejected += tel.actionsRejected
    totalApplied += tel.actionsApplied
    totalDelegations += tel.delegations

    matchReports.push({
      seed,
      won,
      rank,
      candidateScore: candScore,
      baselineScore: baseScore,
      rivalTopScore: rivalTop,
      delegations: tel.delegations,
      actionsApplied: tel.actionsApplied,
      actionsRejected: tel.actionsRejected,
      runtimeErrors: tel.runtimeErrors.slice(0, 3),
      summary: candMatch.summary,
      sampleEvents: candMatch.timeline.slice(-4),
    })
  }

  const n = seeds.length
  const winRate = wins / n
  const avgPlacement = totalPlacement / n
  const avgCand = totalCandScore / n
  const avgBase = totalBaseScore / n
  const avgRival = totalRivalTop / n
  const relativeRatio = Math.max(0, Math.min(1, avgCand / Math.max(1, avgRival)))
  const baselineLift = Math.max(0, Math.min(1, (avgCand - avgBase) / Math.max(20, Math.abs(avgBase) * 0.5 + 20)))
  const legalityRate = totalApplied + totalRejected > 0 ? totalApplied / (totalApplied + totalRejected) : 0
  const errorPenalty = Math.min(0.4, totalRuntimeErrors * 0.1)
  const beatBaseline = avgCand > avgBase + 1e-6

  // Smooth multi-faction composite game objective reward in [0, 1]
  const rawReward = 0.35 * avgPlacement + 0.3 * relativeRatio + 0.2 * baselineLift + 0.15 * legalityRate - errorPenalty
  const reward = Number(Math.max(0, Math.min(1, rawReward)).toFixed(4))

  const problems = []
  if (totalRuntimeErrors > 0) problems.push(`Runtime errors occurred (${totalRuntimeErrors}) during simulation.`)
  if (requireBeatBaseline && !beatBaseline) {
    problems.push(`Candidate average score (${avgCand.toFixed(1)}) did not beat weak_baseline (${avgBase.toFixed(1)}).`)
  }
  if (reward < minReward) {
    problems.push(`Composite game reward ${reward} is below target threshold ${minReward} (winRate=${(winRate * 100).toFixed(0)}%, avgScore=${avgCand.toFixed(1)} vs rivalTop=${avgRival.toFixed(1)}).`)
  }
  if (totalDelegations === 0) {
    problems.push('Doctrine never delegated to weaker worker specialists (ctx.delegate). Combine crisp tactics with worker delegation.')
  }

  return finish({
    ok: problems.length === 0,
    reward,
    worldId: resolvedWorldId,
    family: engine.FAMILY_ID,
    factionId: targetFaction,
    hasTypeOrJsonError: false,
    winRate: Number(winRate.toFixed(3)),
    avgCandidateScore: Number(avgCand.toFixed(2)),
    avgBaselineScore: Number(avgBase.toFixed(2)),
    avgRivalTopScore: Number(avgRival.toFixed(2)),
    improvementOverBaseline: Number((avgCand - avgBase).toFixed(2)),
    legalityRate: Number(legalityRate.toFixed(3)),
    totalDelegations,
    totalRuntimeErrors,
    problems,
    matches: matchReports,
  })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2)
  const worldId = arg(argv, '--world')
  const worldFile = arg(argv, '--world-file', null)
  const workspaceDir = resolve(arg(argv, '--workspace', '.'))
  const factionId = arg(argv, '--faction', null)
  const seeds = arg(argv, '--seeds', '11,29,47')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n))
  const workerMode = arg(argv, '--worker', 'sim')
  const minReward = Number(arg(argv, '--min-reward', '0.55'))
  const requireBeatBaseline = !argv.includes('--no-beat-baseline')
  const reportFile = arg(argv, '--report-file', null)
  const captureDir = arg(argv, '--capture-dir', null)

  if (!worldId && !worldFile) {
    console.error('Usage: node verify-match.mjs --world <worldId> [--world-file <json>] --workspace <dir> [--faction <id>] [--seeds 11,29,47]')
    process.exit(2)
  }
  const result = await verifyWorkspace({
    worldId,
    worldFile,
    workspaceDir,
    factionId,
    seeds,
    workerMode,
    minReward,
    requireBeatBaseline,
    reportFile,
    captureDir,
  })
  console.log(JSON.stringify(result, null, 2))
  process.exit(result.ok ? 0 : 1)
}
