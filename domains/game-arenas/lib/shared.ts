// Reusable Cross-World Tactical & Algorithmic Library injected onto `ctx.lib` inside each faction's VM realm.
// Pure TypeScript only: zero imports, zero Node/host APIs, strictly deterministic.
// Extensible by `natlang evolve` Architects across all 26 game engine families.

/**
 * Partition match progress into canonical early / mid / late strategic phases.
 * Accepts either `(tick, maxTicks)` or `(ctx)`.
 */
export function phase(tickOrCtx: number | Record<string, any>, maxTicks?: number): 'early' | 'mid' | 'late' {
  let tick = 0
  let mt = 24
  if (tickOrCtx && typeof tickOrCtx === 'object') {
    tick = Number(tickOrCtx.tick) || 0
    mt = Number(tickOrCtx.maxTicks) || 24
  } else {
    tick = typeof tickOrCtx === 'number' ? tickOrCtx : 0
    mt = typeof maxTicks === 'number' && maxTicks > 0 ? maxTicks : 24
  }
  const ratio = mt > 0 ? tick / mt : 0
  if (ratio < 0.34) return 'early'
  if (ratio < 0.68) return 'mid'
  return 'late'
}

/**
 * Persist fog-of-war observations across ticks in `state.__fog` and identify
 * unexplored neighbor node IDs adjacent to already-seen nodes.
 * Accepts either `(state, nodes, visibleEnemies, tick)` or `(ctx)`.
 */
export function trackFog(
  stateOrCtx: Record<string, any>,
  nodes?: Array<Record<string, any>>,
  visibleEnemies?: Array<Record<string, any>>,
  tick?: number,
): {
  seenNodes: Record<string, any>
  lastSeenEnemies: Record<string, any>
  unexploredAdj: string[]
} {
  let st: Record<string, any>
  let nodeList: Array<Record<string, any>>
  let enemyList: Array<Record<string, any>>
  let currentTick: number

  if (
    stateOrCtx &&
    typeof stateOrCtx === 'object' &&
    nodes === undefined &&
    'state' in stateOrCtx &&
    ('nodes' in stateOrCtx || 'visibleEnemies' in stateOrCtx)
  ) {
    st = stateOrCtx.state && typeof stateOrCtx.state === 'object' ? stateOrCtx.state : {}
    nodeList = Array.isArray(stateOrCtx.nodes) ? stateOrCtx.nodes : []
    enemyList = Array.isArray(stateOrCtx.visibleEnemies) ? stateOrCtx.visibleEnemies : []
    currentTick = Number(stateOrCtx.tick) || 0
  } else {
    st = stateOrCtx && typeof stateOrCtx === 'object' ? stateOrCtx : {}
    nodeList = Array.isArray(nodes) ? nodes : []
    enemyList = Array.isArray(visibleEnemies) ? visibleEnemies : []
    currentTick = Number(tick) || 0
  }

  if (!st.__fog || typeof st.__fog !== 'object') {
    st.__fog = { seenNodes: {}, lastSeenEnemies: {} }
  }
  const seenNodes: Record<string, any> = st.__fog.seenNodes || (st.__fog.seenNodes = {})
  const lastSeenEnemies: Record<string, any> = st.__fog.lastSeenEnemies || (st.__fog.lastSeenEnemies = {})

  for (let i = 0; i < nodeList.length; i++) {
    const n = nodeList[i]
    if (!n || typeof n !== 'object') continue
    const id = String(n.id ?? n.nodeId ?? '')
    if (!id) continue
    const rawNeighbors = Array.isArray(n.neighbors)
      ? n.neighbors
      : Array.isArray(n.links)
        ? n.links
        : Array.isArray(n.adj)
          ? n.adj
          : []
    seenNodes[id] = {
      id,
      owner: n.owner ?? n.factionId ?? null,
      kind: n.kind ?? n.type ?? null,
      lastTick: currentTick,
      neighbors: rawNeighbors.slice(0, 12).map((x: any) => String(x)),
    }
  }

  for (let i = 0; i < enemyList.length; i++) {
    const e = enemyList[i]
    if (!e || typeof e !== 'object') continue
    const fid = String(e.factionId ?? e.owner ?? 'unknown')
    const loc = String(e.nodeId ?? e.at ?? e.location ?? e.id ?? 'unknown')
    const key = e.id ? String(e.id) : `${fid}:${loc}`
    lastSeenEnemies[key] = {
      factionId: fid,
      nodeId: loc,
      strength: Number(e.strength ?? e.power ?? e.hp ?? e.count ?? 1) || 1,
      lastTick: currentTick,
    }
  }

  const unexploredSet: Record<string, boolean> = {}
  const unexploredAdj: string[] = []
  const seenKeys = Object.keys(seenNodes)
  for (let i = 0; i < seenKeys.length; i++) {
    const entry = seenNodes[seenKeys[i]]
    const nbs = Array.isArray(entry?.neighbors) ? entry.neighbors : []
    for (let j = 0; j < nbs.length; j++) {
      const nb = String(nbs[j])
      if (nb && !seenNodes[nb] && !unexploredSet[nb]) {
        unexploredSet[nb] = true
        unexploredAdj.push(nb)
      }
    }
  }

  return { seenNodes, lastSeenEnemies, unexploredAdj }
}

/**
 * Deterministically rank candidate items descending by a numeric scorer (stable tie-breaking).
 */
export function rankTargets<T>(
  items: T[],
  scorer?: (item: T, index: number) => number,
  limit?: number,
): T[] {
  if (!Array.isArray(items)) return []
  const fn = typeof scorer === 'function' ? scorer : () => 0
  const scored: Array<{ item: T; score: number; idx: number }> = []
  for (let i = 0; i < items.length; i++) {
    let val = 0
    try {
      const raw = fn(items[i], i)
      val = typeof raw === 'number' && Number.isFinite(raw) ? raw : 0
    } catch {
      val = 0
    }
    scored.push({ item: items[i], score: val, idx: i })
  }
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx)
  const cap = typeof limit === 'number' && limit >= 0 ? Math.floor(limit) : scored.length
  return scored.slice(0, cap).map((s) => s.item)
}

/**
 * Maintain rolling behavioral profiles (actions, aggression, economy, lastTick)
 * for rival factions observed through events and mailbox traffic.
 * Accepts either `(state, events, mailbox, selfId)` or `(ctx)`.
 */
export function profileRivals(
  stateOrCtx: Record<string, any>,
  events?: Array<Record<string, any>>,
  mailbox?: Array<Record<string, any>>,
  selfId?: string,
): Record<string, { actions: number; aggression: number; economy: number; lastTick: number }> {
  let st: Record<string, any>
  let evList: Array<Record<string, any>>
  let mailList: Array<Record<string, any>>
  let ownId: string

  if (
    stateOrCtx &&
    typeof stateOrCtx === 'object' &&
    events === undefined &&
    'state' in stateOrCtx &&
    ('events' in stateOrCtx || 'mailbox' in stateOrCtx)
  ) {
    st = stateOrCtx.state && typeof stateOrCtx.state === 'object' ? stateOrCtx.state : {}
    evList = Array.isArray(stateOrCtx.events) ? stateOrCtx.events : []
    mailList = Array.isArray(stateOrCtx.mailbox) ? stateOrCtx.mailbox : []
    ownId = String(stateOrCtx.factionId ?? '')
  } else {
    st = stateOrCtx && typeof stateOrCtx === 'object' ? stateOrCtx : {}
    evList = Array.isArray(events) ? events : []
    mailList = Array.isArray(mailbox) ? mailbox : []
    ownId = String(selfId ?? '')
  }

  if (!st.__rivalProfiles || typeof st.__rivalProfiles !== 'object') {
    st.__rivalProfiles = {}
  }
  const profiles: Record<string, { actions: number; aggression: number; economy: number; lastTick: number }> =
    st.__rivalProfiles

  const ensure = (fid: string) => {
    if (!profiles[fid]) {
      profiles[fid] = { actions: 0, aggression: 0, economy: 0, lastTick: -1 }
    }
    return profiles[fid]
  }

  for (let i = 0; i < evList.length; i++) {
    const ev = evList[i]
    if (!ev || typeof ev !== 'object') continue
    const fid = String(ev.factionId ?? ev.actorFaction ?? ev.attacker ?? ev.from ?? '')
    if (!fid || fid === ownId) continue
    const p = ensure(fid)
    p.actions += 1
    const text = `${String(ev.type ?? '')} ${String(ev.kind ?? '')} ${String(ev.action ?? '')} ${String(ev.text ?? '')}`.toLowerCase()
    if (/attack|raid|strike|sabot|exploit|ddos|curse|ambush|broadside|blockade|board|loot|fight/.test(text)) {
      p.aggression += 1
    }
    if (/trade|buy|sell|mine|build|supply|deliver|harvest|freight|upgrade|bid|collector|caravan/.test(text)) {
      p.economy += 1
    }
    if (typeof ev.tick === 'number' && ev.tick > p.lastTick) {
      p.lastTick = ev.tick
    }
  }

  for (let i = 0; i < mailList.length; i++) {
    const msg = mailList[i]
    if (!msg || typeof msg !== 'object') continue
    const fid = String(msg.from ?? '')
    if (!fid || fid === ownId) continue
    const p = ensure(fid)
    p.actions += 1
    const txt = `${String(msg.kind ?? '')} ${String(msg.text ?? '')}`.toLowerCase()
    if (/threat|war|ultimatum|attack|raid/.test(txt)) p.aggression += 0.5
    if (/trade|market|resource|supply|offer/.test(txt)) p.economy += 0.5
    if (typeof msg.tick === 'number' && msg.tick > p.lastTick) {
      p.lastTick = msg.tick
    }
  }

  return profiles
}

/**
 * Guarded action emitter: enforces action cap, basic validity, optional resource cost check
 * (via `proposal.meta.cost`), and deduplicates identical proposals in the same tick.
 */
export function safeAct(
  ctx: Record<string, any>,
  acts: Array<Record<string, any>>,
  proposal: Record<string, any> | null | undefined,
  maxActions: number = 12,
): boolean {
  if (!Array.isArray(acts) || !proposal || typeof proposal !== 'object') return false
  if (acts.length >= Math.max(1, maxActions)) return false
  const type = typeof proposal.type === 'string' ? proposal.type.trim() : ''
  if (!type) return false

  // Optional affordability check if caller attaches `meta.cost`
  const cost = proposal.meta && typeof proposal.meta === 'object' ? proposal.meta.cost : null
  if (cost && typeof cost === 'object' && ctx && ctx.resources && typeof ctx.resources === 'object') {
    const keys = Object.keys(cost)
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i]
      const req = Number(cost[k])
      if (Number.isFinite(req) && req > 0 && (Number(ctx.resources[k]) || 0) < req) {
        return false
      }
    }
  }

  // Avoid duplicate identical actions in the same tick
  for (let i = 0; i < acts.length; i++) {
    const prev = acts[i]
    if (
      prev &&
      prev.type === type &&
      prev.actorId === proposal.actorId &&
      prev.target === proposal.target &&
      prev.to === proposal.to &&
      prev.item === proposal.item
    ) {
      return false
    }
  }

  acts.push(proposal)
  return true
}

/**
 * Produce a compact, weak-worker-friendly evidence object (bounded keys, rounded numbers,
 * short strings) suitable for `ctx.delegate(...)`.
 */
export function compactEvidence(
  obj: Record<string, any> | null | undefined,
  maxKeys: number = 8,
): Record<string, any> {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {}
  const out: Record<string, any> = {}
  const keys = Object.keys(obj)
  let kept = 0
  const cap = Math.max(1, Math.floor(maxKeys))
  for (let i = 0; i < keys.length && kept < cap; i++) {
    const k = keys[i]
    const v = obj[k]
    if (v === undefined) continue
    const safeKey = String(k).slice(0, 32)
    if (typeof v === 'number') {
      out[safeKey] = Number.isFinite(v) ? Math.round(v * 100) / 100 : 0
      kept++
    } else if (typeof v === 'boolean' || v === null) {
      out[safeKey] = v
      kept++
    } else if (typeof v === 'string') {
      out[safeKey] = v.slice(0, 48)
      kept++
    } else if (Array.isArray(v)) {
      out[safeKey] = v.slice(0, 4).map((item) =>
        typeof item === 'string'
          ? item.slice(0, 24)
          : typeof item === 'number'
            ? Math.round(item * 100) / 100
            : String(item).slice(0, 24),
      )
      kept++
    }
  }
  return out
}

/**
 * Select a high-value action while penalizing consecutive single-action streaks
 * to avoid hidden world-regime spam decay and encourage coordinated diversity.
 * Accepts either `(state, candidates, maxStreak?)` or `(candidates, state?, maxStreak?)`.
 */
export function chooseDiverseAction(
  stateOrCandidates: Record<string, any> | Array<string | { type: string; score?: number; [key: string]: any }>,
  candidatesOrState?: Array<string | { type: string; score?: number; [key: string]: any }> | Record<string, any>,
  maxStreak: number = 2,
): any {
  const candidatesFirst = Array.isArray(stateOrCandidates)
  const candidates = candidatesFirst
    ? stateOrCandidates
    : Array.isArray(candidatesOrState)
      ? candidatesOrState
      : []
  const rawState = candidatesFirst ? candidatesOrState : stateOrCandidates

  if (!Array.isArray(candidates) || candidates.length === 0) return null
  const st = rawState && typeof rawState === 'object' && !Array.isArray(rawState) ? rawState : {}
  if (!st.__actionDiversity || typeof st.__actionDiversity !== 'object') {
    st.__actionDiversity = { lastType: null, streak: 0, counts: {} }
  }
  const hist = st.__actionDiversity
  const counts: Record<string, number> = hist.counts || (hist.counts = {})
  const streakCap = Math.max(1, Math.floor(maxStreak))

  let bestCandidate: any = candidates[0]
  let bestScore = -Infinity
  let bestType = ''

  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i]
    const type = typeof cand === 'string' ? cand : String(cand?.type ?? '')
    if (!type) continue
    const baseScore = typeof cand === 'object' && cand !== null && typeof cand.score === 'number' ? cand.score : 1
    const used = Number(counts[type]) || 0
    const streakPenalty = hist.lastType === type && hist.streak >= streakCap ? -2.5 : 0
    const freshnessBonus = 0.35 / (1 + used)
    const total = baseScore + streakPenalty + freshnessBonus
    if (total > bestScore) {
      bestScore = total
      bestCandidate = cand
      bestType = type
    }
  }

  if (bestType) {
    if (hist.lastType === bestType) {
      hist.streak = (Number(hist.streak) || 0) + 1
    } else {
      hist.lastType = bestType
      hist.streak = 1
    }
    counts[bestType] = (Number(counts[bestType]) || 0) + 1
  }

  return bestCandidate
}

/**
 * Exact BFS / Dijkstra shortest-path solver over unweighted adjacency lists or weighted edge maps.
 * Supports `{ [node]: string[] }`, `{ [node]: { to, weight }[] }`, or `{ [node]: { [nbr]: weight } }`.
 */
export function shortestPath(
  graph: Record<string, Array<string | { to: string; weight?: number }> | Record<string, number>>,
  start: string,
  goal?: string,
): { distance: number; path: string[]; distMap: Record<string, number> } {
  const distMap: Record<string, number> = {}
  const prev: Record<string, string | null> = {}
  if (!graph || typeof graph !== 'object' || !start) {
    return { distance: Infinity, path: [], distMap }
  }
  const visited: Record<string, boolean> = {}
  const queue: Array<{ node: string; dist: number }> = [{ node: String(start), dist: 0 }]
  distMap[String(start)] = 0
  prev[String(start)] = null

  while (queue.length > 0) {
    let bestIdx = 0
    for (let i = 1; i < queue.length; i++) {
      if (queue[i].dist < queue[bestIdx].dist) bestIdx = i
    }
    const cur = queue.splice(bestIdx, 1)[0]
    if (visited[cur.node]) continue
    visited[cur.node] = true
    if (goal && cur.node === goal) break

    const rawEdges = graph[cur.node]
    if (!rawEdges) continue
    const neighbors: Array<{ to: string; weight: number }> = []
    if (Array.isArray(rawEdges)) {
      for (let i = 0; i < rawEdges.length; i++) {
        const e = rawEdges[i]
        if (typeof e === 'string') neighbors.push({ to: e, weight: 1 })
        else if (e && typeof e === 'object' && e.to) {
          neighbors.push({ to: String(e.to), weight: Number.isFinite(Number(e.weight)) ? Math.max(0, Number(e.weight)) : 1 })
        }
      }
    } else if (typeof rawEdges === 'object') {
      const keys = Object.keys(rawEdges)
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i]
        const w = Number(rawEdges[k])
        if (Number.isFinite(w) && w >= 0) neighbors.push({ to: k, weight: w })
      }
    }

    for (let i = 0; i < neighbors.length; i++) {
      const nb = neighbors[i]
      if (visited[nb.to]) continue
      const nd = cur.dist + nb.weight
      if (distMap[nb.to] === undefined || nd < distMap[nb.to]) {
        distMap[nb.to] = nd
        prev[nb.to] = cur.node
        queue.push({ node: nb.to, dist: nd })
      }
    }
  }

  if (!goal) {
    return { distance: 0, path: [String(start)], distMap }
  }
  const g = String(goal)
  if (distMap[g] === undefined) {
    return { distance: Infinity, path: [], distMap }
  }
  const path: string[] = []
  let cur: string | null = g
  while (cur !== null) {
    path.push(cur)
    cur = prev[cur] ?? null
  }
  path.reverse()
  return { distance: distMap[g], path, distMap }
}

/**
 * Exact discrete Bayesian belief update: P(H | E) proportional to P(H) * P(E | H).
 */
export function bayesianUpdate(
  prior: Record<string, number>,
  likelihoods: Record<string, number>,
): Record<string, number> {
  if (!prior || typeof prior !== 'object') return {}
  const out: Record<string, number> = {}
  const keys = Object.keys(prior)
  let sum = 0
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i]
    const p = Math.max(0, Number(prior[k]) || 0)
    const l = likelihoods && Object.prototype.hasOwnProperty.call(likelihoods, k) ? Math.max(0, Number(likelihoods[k]) || 0) : 1
    const unnorm = p * l
    out[k] = unnorm
    sum += unnorm
  }
  if (sum <= 1e-12) {
    const uni = keys.length > 0 ? 1 / keys.length : 0
    for (let i = 0; i < keys.length; i++) out[keys[i]] = uni
    return out
  }
  for (let i = 0; i < keys.length; i++) {
    out[keys[i]] = out[keys[i]] / sum
  }
  return out
}

/**
 * Exact 0-1 integer DP knapsack solver (with deterministic greedy density fallback for large capacities).
 */
export function solveKnapsack<T extends { id?: string; weight: number; value: number }>(
  items: T[],
  capacity: number,
): { value: number; weight: number; selected: T[] } {
  if (!Array.isArray(items) || items.length === 0 || !Number.isFinite(capacity) || capacity <= 0) {
    return { value: 0, weight: 0, selected: [] }
  }
  const cap = Math.floor(capacity)
  const valid = items.filter((it) => it && Number(it.weight) > 0 && Number(it.weight) <= cap && Number(it.value) > 0)
  if (valid.length === 0) return { value: 0, weight: 0, selected: [] }

  // Exact DP when table size is compact (<= 40000 cells)
  if (valid.length * cap <= 40000) {
    const n = valid.length
    const dp: number[] = new Array(cap + 1).fill(0)
    const take: boolean[][] = []
    for (let i = 0; i < n; i++) {
      const w = Math.max(1, Math.round(Number(valid[i].weight)))
      const v = Number(valid[i].value)
      const row = new Array(cap + 1).fill(false)
      for (let c = cap; c >= w; c--) {
        if (dp[c - w] + v > dp[c]) {
          dp[c] = dp[c - w] + v
          row[c] = true
        }
      }
      take.push(row)
    }
    const selected: T[] = []
    let rem = cap
    let totalW = 0
    for (let i = n - 1; i >= 0; i--) {
      if (take[i][rem]) {
        selected.push(valid[i])
        const w = Math.max(1, Math.round(Number(valid[i].weight)))
        rem -= w
        totalW += w
      }
    }
    selected.reverse()
    return { value: dp[cap], weight: totalW, selected }
  }

  // Deterministic value-per-weight greedy fallback for very large budgets
  const ranked = [...valid].sort((a, b) => Number(b.value) / Number(b.weight) - Number(a.value) / Number(a.weight))
  const selected: T[] = []
  let totalW = 0
  let totalV = 0
  for (let i = 0; i < ranked.length; i++) {
    const w = Number(ranked[i].weight)
    if (totalW + w <= capacity) {
      selected.push(ranked[i])
      totalW += w
      totalV += Number(ranked[i].value)
    }
  }
  return { value: totalV, weight: totalW, selected }
}

/**
 * Closed-form 2D quadratic lead-intercept solver for continuous pursuit-evasion & moving beacons.
 * Solves `|| (targetPos + targetVel * t) - pos || = maxSpeed * t` for smallest positive `t`.
 */
export function solveIntercept2D(
  pos: { x: number; y: number },
  targetPos: { x: number; y: number },
  targetVel: { vx: number; vy: number },
  maxSpeed: number,
  maxTime: number = 12,
): { interceptX: number; interceptY: number; time: number; dirX: number; dirY: number } {
  const rx = Number(targetPos?.x || 0) - Number(pos?.x || 0)
  const ry = Number(targetPos?.y || 0) - Number(pos?.y || 0)
  const vx = Number(targetVel?.vx || 0)
  const vy = Number(targetVel?.vy || 0)
  const s = Math.max(0.1, Number(maxSpeed) || 1)

  const a = vx * vx + vy * vy - s * s
  const b = 2 * (rx * vx + ry * vy)
  const c = rx * rx + ry * ry
  let t = Math.hypot(rx, ry) / s

  if (Math.abs(a) < 1e-6) {
    if (Math.abs(b) > 1e-6) {
      const cand = -c / b
      if (cand > 0) t = cand
    }
  } else {
    const disc = b * b - 4 * a * c
    if (disc >= 0) {
      const sq = Math.sqrt(disc)
      const t1 = (-b - sq) / (2 * a)
      const t2 = (-b + sq) / (2 * a)
      const posRoots = [t1, t2].filter((r) => r > 0).sort((u, v) => u - v)
      if (posRoots.length > 0) t = posRoots[0]
    }
  }

  t = Math.max(0, Math.min(Math.max(0.5, Number(maxTime) || 12), t))
  const ix = Number(targetPos?.x || 0) + vx * t
  const iy = Number(targetPos?.y || 0) + vy * t
  const dx = ix - Number(pos?.x || 0)
  const dy = iy - Number(pos?.y || 0)
  const norm = Math.hypot(dx, dy) || 1
  return {
    interceptX: Math.round(ix * 1000) / 1000,
    interceptY: Math.round(iy * 1000) / 1000,
    time: Math.round(t * 1000) / 1000,
    dirX: Math.round((dx / norm) * 1000) / 1000,
    dirY: Math.round((dy / norm) * 1000) / 1000,
  }
}

/**
 * Compact 2-ply minimax / alpha-beta move selector for adversarial combinatorial games.
 * Evaluates each candidate move by minimizing `evalState` over opponent replies returned by `oppMoves`.
 */
export function minimaxSelect<M, S>(
  moves: M[],
  applyMove: (move: M) => S,
  evalState: (state: S) => number,
  oppMoves?: (state: S) => S[],
): { move: M | null; score: number } {
  if (!Array.isArray(moves) || moves.length === 0) return { move: null, score: -Infinity }
  let bestMove: M | null = moves[0]
  let bestAlpha = -Infinity

  for (let i = 0; i < moves.length; i++) {
    const nextState = applyMove(moves[i])
    let val: number
    if (typeof oppMoves === 'function') {
      const replies = oppMoves(nextState)
      if (!Array.isArray(replies) || replies.length === 0) {
        val = Number(evalState(nextState)) || 0
      } else {
        let worst = Infinity
        for (let j = 0; j < replies.length; j++) {
          const s = Number(evalState(replies[j])) || 0
          if (s < worst) worst = s
          if (worst <= bestAlpha) break // alpha-beta cutoff!
        }
        val = worst
      }
    } else {
      val = Number(evalState(nextState)) || 0
    }
    if (val > bestAlpha) {
      bestAlpha = val
      bestMove = moves[i]
    }
  }
  return { move: bestMove, score: bestAlpha }
}
