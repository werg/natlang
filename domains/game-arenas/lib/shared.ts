// Reusable Cross-World Tactical Library injected onto `ctx.lib` inside each faction's VM realm.
// Pure TypeScript only: zero imports, zero Node/host APIs, strictly deterministic.
// Extensible by `natlang evolve` Architects across all 15 game engine families.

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
