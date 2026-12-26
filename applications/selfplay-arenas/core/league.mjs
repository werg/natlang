// Multi-Agent Swarm Self-Play Elo League Runner across all 120 Competitive Complex World Games.
import { allWorlds, findWorld } from './registry.mjs'
import { runMatch } from './harness.mjs'

export function expectedScore(ratingA, ratingB) {
  return 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400))
}

export function updateMultiplayerElo(ratings, standings, k = 24) {
  const next = { ...ratings }
  const n = standings.length
  if (n < 2) return next
  const deltas = Object.fromEntries(standings.map((s) => [s.factionId, 0]))
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = standings[i]
      const b = standings[j]
      const ra = next[a.factionId] ?? 1200
      const rb = next[b.factionId] ?? 1200
      const actualA = a.score > b.score ? 1 : a.score < b.score ? 0 : 0.5
      const expA = expectedScore(ra, rb)
      const scale = k / (n - 1)
      deltas[a.factionId] += scale * (actualA - expA)
      deltas[b.factionId] += scale * ((1 - actualA) - (1 - expA))
    }
  }
  for (const [id, d] of Object.entries(deltas)) {
    next[id] = Number(((next[id] ?? 1200) + d).toFixed(1))
  }
  return next
}

/** Run a swarm tournament on one world comparing multiple competing codebases across seeds. */
export async function runWorldSwarm(worldId, { codebases = {}, seeds = [11, 29], workerMode = 'sim', workerTier = null } = {}) {
  const found = findWorld(worldId)
  if (!found) throw new Error(`Unknown world: ${worldId}`)
  const { engine, world } = found
  let elo = Object.fromEntries(world.factions.map((f) => [f.id, 1200]))
  const matches = []
  for (const seed of seeds) {
    const res = await runMatch(engine, world, { codebases, seed, workerMode, workerTier })
    elo = updateMultiplayerElo(elo, res.standings)
    matches.push(res)
  }
  return { worldId, family: engine.FAMILY_ID, elo, matches }
}

/** Quick health sweep across all registered worlds (1 match per world). */
export async function sweepAllWorlds({ seed = 7, limit = null } = {}) {
  const list = allWorlds()
  const chosen = limit ? list.slice(0, limit) : list
  const results = []
  for (const { engine, world } of chosen) {
    const res = await runMatch(engine, world, { seed, workerMode: 'sim' })
    results.push({
      worldId: world.id,
      family: engine.FAMILY_ID,
      winnerId: res.winnerId,
      ticksPlayed: res.ticksPlayed,
      topScore: res.standings[0]?.score ?? 0,
      errors: Object.values(res.telemetry).reduce((a, t) => a + t.runtimeErrors.length + t.typeErrors.length, 0),
    })
  }
  return results
}
