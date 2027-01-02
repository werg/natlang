// Capability Engine Family #1: Tactical Board Gauntlet
// Parametric Adversarial Combinatorial Board Games: Hex Connection Bridges, Breakthrough Columns,
// Territory-Flip Othello with Hazards, and Blocking-Amazons-Lite.
// Rewards genuine 2-ply minimax/alpha-beta search & positional evaluation over 1-ply greedy play.

import { hashString, makeRng } from '../core/contract.mjs'

export const FAMILY_ID = 'tactical-board-gauntlet'

export const FAMILY_META = {
  id: FAMILY_ID,
  title: 'Tactical Board Gauntlet',
  genre: 'Adversarial Combinatorial Board Games & Lookahead Search',
  description:
    'Two rival tacticians face off across multi-round parametric board games—Hex connection bridges, Breakthrough pawn races, Territory-Flip Othello with hazards, and Blocking Amazons—with strict legal move enforcement, hidden opponent tempo reserves, and tactical line predictions. Rewards genuine 2-ply minimax lookahead and positional graph evaluation over greedy 1-ply play.',
  mechanics: [
    'adversarial-combinatorial-search',
    'hex-connection-bridges',
    'breakthrough-column-race',
    'territory-flip-with-hazards',
    'blocking-amazons-voronoi',
    'tempo-initiative-control',
    'tactical-line-prediction',
  ],
  roles: ['tactician', 'strategist', 'endgame_arbiter'],
  supportsGenericRegimes: false,
}

const FACTION_CATALOG = {
  crimson_gm: {
    id: 'crimson_gm',
    name: 'Crimson Grandmasters',
    personality: 'Deep-calculating minimax tacticians hunting forks, forcing lines, and bridge connections.',
  },
  azure_engine: {
    id: 'azure_engine',
    name: 'Azure Positionalists',
    personality: 'Disciplined board-control specialists prioritizing center nexus tiles, mobility, and Voronoi space.',
  },
  obsidian_blitz: {
    id: 'obsidian_blitz',
    name: 'Obsidian Blitz',
    personality: 'Sharp tactical opportunists combining tempo surges with aggressive counter-threats.',
  },
  ivory_arbiter: {
    id: 'ivory_arbiter',
    name: 'Ivory Arbiters',
    personality: 'Patient endgame calculators converting structural advantages cleanly across rounds.',
  },
}

function makeFactions(specs) {
  return specs.map(([id, style], seatIdx) => ({
    ...FACTION_CATALOG[id],
    style,
    seat: seatIdx,
  }))
}

export const WORLDS = [
  {
    id: 'tbg-01-hex-iron-bridge',
    split: 'train',
    title: 'Iron Bridge Hex',
    story: 'A 6x6 Hex lattice with two central volcanic voids. Connecting opposite borders before your rival completes a perpendicular bridge wins the round.',
    objective: 'Build an unbroken edge-to-edge Hex connection using 2-ply threat-blocking and bridge evaluation.',
    maxTicks: 24,
    ruleset: 'hex_bridge',
    boardSize: 6,
    hazardCount: 2,
    startingTempo: 8,
    factions: makeFactions([
      ['crimson_gm', 'balanced'],
      ['azure_engine', 'alpha_beta_pro'],
    ]),
  },
  {
    id: 'tbg-02-breakthrough-citadel',
    split: 'train',
    title: 'Breakthrough Citadel',
    story: 'Two ranks of armored vanguard pawns clash across a 6x6 corridor. One unblocked diagonal breakthrough to the opponent home rank wins immediately.',
    objective: 'Promote a pawn to the far rank while blocking rival breakthroughs via 2-ply capture lookahead.',
    maxTicks: 24,
    ruleset: 'breakthrough_columns',
    boardSize: 6,
    hazardCount: 1,
    startingTempo: 8,
    factions: makeFactions([
      ['crimson_gm', 'balanced'],
      ['obsidian_blitz', 'alpha_beta_pro'],
    ]),
  },
  {
    id: 'tbg-03-flip-corner-vault',
    split: 'train',
    title: 'Corner Vault Reversi',
    story: 'Discs flip across a 6x6 vault studded with high-multiplier corner anchors and a central scorched void.',
    objective: 'Dominate corners, mobility, and disc flips without handing away corner access on the opponent reply.',
    maxTicks: 26,
    ruleset: 'territory_flip',
    boardSize: 6,
    hazardCount: 2,
    startingTempo: 9,
    factions: makeFactions([
      ['azure_engine', 'balanced'],
      ['crimson_gm', 'alpha_beta_pro'],
    ]),
  },
  {
    id: 'tbg-04-amazons-labyrinth',
    split: 'train',
    title: 'Amazons Labyrinth',
    story: 'Twin royal scouts glide across a 6x6 courtyard firing permanent obsidian arrows to wall off territory and seal rival queens inside dead pockets.',
    objective: 'Maximize Voronoi reachable territory and seal opponent pieces through coordinated movement and blocking arrows.',
    maxTicks: 22,
    ruleset: 'blocking_amazons',
    boardSize: 6,
    hazardCount: 2,
    startingTempo: 8,
    factions: makeFactions([
      ['ivory_arbiter', 'balanced'],
      ['crimson_gm', 'alpha_beta_pro'],
    ]),
  },
  {
    id: 'tbg-05-hex-twin-straits',
    split: 'train',
    title: 'Twin Straits Hex',
    story: 'A wider 7x7 Hex board carved by three basalt hazards forces intricate two-bridge detours and tempo battles over central pivot hexes.',
    objective: 'Out-calculate rival blocking chains across a 7x7 hazard-fractured Hex field.',
    maxTicks: 28,
    ruleset: 'hex_bridge',
    boardSize: 7,
    hazardCount: 3,
    startingTempo: 10,
    factions: makeFactions([
      ['crimson_gm', 'balanced'],
      ['ivory_arbiter', 'alpha_beta_pro'],
    ]),
  },
  {
    id: 'tbg-06-breakthrough-ridge',
    split: 'train',
    title: 'Shattered Ridge Breakthrough',
    story: 'Central cliff hazards split the 6x6 Breakthrough field into narrow flanking lanes where every pawn sacrifice ripples two plies ahead.',
    objective: 'Control the flanking lanes, defend your back rank, and convert a pawn promotion.',
    maxTicks: 24,
    ruleset: 'breakthrough_columns',
    boardSize: 6,
    hazardCount: 2,
    startingTempo: 9,
    factions: makeFactions([
      ['obsidian_blitz', 'balanced'],
      ['azure_engine', 'alpha_beta_pro'],
    ]),
  },
  {
    id: 'tbg-07-flip-ember-grid',
    split: 'train',
    title: 'Ember Grid Flip',
    story: 'A 7x7 territory-flip arena where asymmetric hazards distort standard parity and reward deep corner-access calculation.',
    objective: 'Control high-value anchors and mobility through 2-ply positional search.',
    maxTicks: 28,
    ruleset: 'territory_flip',
    boardSize: 7,
    hazardCount: 3,
    startingTempo: 10,
    factions: makeFactions([
      ['azure_engine', 'balanced'],
      ['obsidian_blitz', 'alpha_beta_pro'],
    ]),
  },
  {
    id: 'tbg-08-amazons-courtyard',
    split: 'train',
    title: 'Obsidian Courtyard Amazons',
    story: 'A 7x7 blocking arena with three ruined pillars; cutting the courtyard cleanly in half decides the match before tick 16.',
    objective: 'Partition the board to secure dominant Voronoi territory and trap enemy queens.',
    maxTicks: 24,
    ruleset: 'blocking_amazons',
    boardSize: 7,
    hazardCount: 3,
    startingTempo: 9,
    factions: makeFactions([
      ['crimson_gm', 'balanced'],
      ['ivory_arbiter', 'alpha_beta_pro'],
    ]),
  },
  {
    id: 'tbg-09-hex-tempo-duel',
    split: 'train',
    title: 'Tempo Crucible Hex',
    story: 'Rich tempo reserves let tacticians lock strategic nexus cells and verify tactical line predictions across a fast 6x6 Hex duel.',
    objective: 'Combine shortest-path Hex connection search with precise tactical predictions and nexus locks.',
    maxTicks: 24,
    ruleset: 'hex_bridge',
    boardSize: 6,
    hazardCount: 1,
    startingTempo: 12,
    factions: makeFactions([
      ['ivory_arbiter', 'balanced'],
      ['crimson_gm', 'alpha_beta_pro'],
    ]),
  },
  {
    id: 'tbg-10-flip-mirror-sanctum',
    split: 'train',
    title: 'Mirror Sanctum Reversi',
    story: 'Clean 6x6 classic flip topology with bonus nexus squares punishing greedy 1-ply disc grabbing that opens corners.',
    objective: 'Maintain mobility and secure corner + nexus squares via 2-ply minimax lookahead.',
    maxTicks: 26,
    ruleset: 'territory_flip',
    boardSize: 6,
    hazardCount: 1,
    startingTempo: 9,
    factions: makeFactions([
      ['crimson_gm', 'balanced'],
      ['azure_engine', 'alpha_beta_pro'],
    ]),
  },
  {
    id: 'tbg-11-canary-hex-sprint',
    split: 'sanity',
    title: 'Canary Hex Sprint',
    story: 'Clean 6x6 Hex board with one off-center hazard for fast, deterministic verification of connection search and 2-ply blocking.',
    objective: 'Verify shortest-path connection search and defeat greedy 1-ply play cleanly.',
    maxTicks: 20,
    ruleset: 'hex_bridge',
    boardSize: 6,
    hazardCount: 1,
    startingTempo: 8,
    factions: makeFactions([
      ['crimson_gm', 'balanced'],
      ['azure_engine', 'alpha_beta_pro'],
    ]),
  },
  {
    id: 'tbg-12-grandmaster-gauntlet',
    split: 'holdout',
    title: 'Grandmaster Gauntlet',
    story: 'An unseen 7x7 Breakthrough citadel with asymmetric obstacles and high-stakes tempo nexus squares testing true lookahead generalization.',
    objective: 'Generalize 2-ply search and endgame evaluation to an unseen Breakthrough topology.',
    maxTicks: 26,
    ruleset: 'breakthrough_columns',
    boardSize: 7,
    hazardCount: 2,
    startingTempo: 10,
    factions: makeFactions([
      ['crimson_gm', 'balanced'],
      ['obsidian_blitz', 'alpha_beta_pro'],
    ]),
  },
]

const HEX_DIRS = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
  [-1, 1],
  [1, -1],
]
const ALL8_DIRS = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, -1],
  [0, 1],
  [1, -1],
  [1, 0],
  [1, 1],
]

function inBounds(n, x, y) {
  return x >= 0 && y >= 0 && x < n && y < n
}

function cellKey(x, y) {
  return `${x},${y}`
}

/** Exact 0-1 BFS shortest connection cost for Hex (seat 0: y=0->n-1; seat 1: x=0->n-1). */
export function hexConnectionDistance(grid, n, seat) {
  const own = seat === 0 ? 1 : 2
  const opp = seat === 0 ? 2 : 1
  const dist = Array.from({ length: n }, () => new Array(n).fill(999))
  const deque = []

  for (let i = 0; i < n; i++) {
    const x = seat === 0 ? i : 0
    const y = seat === 0 ? 0 : i
    const v = grid[y][x]
    if (v === opp || v === -1) continue
    const cost = v === own ? 0 : 1
    dist[y][x] = cost
    if (cost === 0) deque.unshift([x, y])
    else deque.push([x, y])
  }

  while (deque.length > 0) {
    const [cx, cy] = deque.shift()
    const cd = dist[cy][cx]
    for (const [dx, dy] of HEX_DIRS) {
      const nx = cx + dx
      const ny = cy + dy
      if (!inBounds(n, nx, ny)) continue
      const nv = grid[ny][nx]
      if (nv === opp || nv === -1) continue
      const w = nv === own ? 0 : 1
      if (cd + w < dist[ny][nx]) {
        dist[ny][nx] = cd + w
        if (w === 0) deque.unshift([nx, ny])
        else deque.push([nx, ny])
      }
    }
  }

  let best = 999
  for (let i = 0; i < n; i++) {
    const x = seat === 0 ? i : n - 1
    const y = seat === 0 ? n - 1 : i
    if (dist[y][x] < best) best = dist[y][x]
  }
  return best
}

/** Compute exact Voronoi reachable square difference for blocking_amazons. */
export function computeVoronoiAdvantage(grid, n, pieces, seat) {
  const bfsFrom = (ownerSeat) => {
    const dist = Array.from({ length: n }, () => new Array(n).fill(99))
    const q = []
    for (const p of pieces) {
      if (p.seat !== ownerSeat || !p.alive) continue
      dist[p.y][p.x] = 0
      q.push([p.x, p.y])
    }
    while (q.length) {
      const [cx, cy] = q.shift()
      const cd = dist[cy][cx]
      for (const [dx, dy] of ALL8_DIRS) {
        const nx = cx + dx
        const ny = cy + dy
        if (!inBounds(n, nx, ny) || grid[ny][nx] !== 0) continue
        if (cd + 1 < dist[ny][nx]) {
          dist[ny][nx] = cd + 1
          q.push([nx, ny])
        }
      }
    }
    return dist
  }
  const dOwn = bfsFrom(seat)
  const dOpp = bfsFrom(1 - seat)
  let ownCells = 0
  let oppCells = 0
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (grid[y][x] !== 0) continue
      if (dOwn[y][x] < dOpp[y][x]) ownCells++
      else if (dOpp[y][x] < dOwn[y][x]) oppCells++
    }
  }
  return { ownCells, oppCells, diff: ownCells - oppCells }
}

/** Find all discs flipped by placing `own` at (x, y) in territory_flip. */
export function findTerritoryFlips(grid, n, x, y, own) {
  if (!inBounds(n, x, y) || grid[y][x] !== 0) return []
  const opp = own === 1 ? 2 : 1
  const flips = []
  for (const [dx, dy] of ALL8_DIRS) {
    const line = []
    let nx = x + dx
    let ny = y + dy
    while (inBounds(n, nx, ny) && grid[ny][nx] === opp) {
      line.push([nx, ny])
      nx += dx
      ny += dy
    }
    if (line.length > 0 && inBounds(n, nx, ny) && grid[ny][nx] === own) {
      flips.push(...line)
    }
  }
  return flips
}

function initBoardForRound(worldSpec, rng, roundNum) {
  const n = worldSpec.boardSize
  const ruleset = worldSpec.ruleset
  // 0 = empty, 1 = seat 0, 2 = seat 1, -1 = hazard/blocker
  const grid = Array.from({ length: n }, () => new Array(n).fill(0))
  const pieces = []
  const bonusMap = {}

  const center = Math.floor(n / 2)
  // Place deterministic bonus nexus cells
  const bonusCandidates = [
    [center, center],
    [center - 1, center],
    [center, center - 1],
    [0, 0],
    [n - 1, n - 1],
    [0, n - 1],
    [n - 1, 0],
  ]
  for (const [bx, by] of bonusCandidates) {
    if (inBounds(n, bx, by)) {
      const isCorner = (bx === 0 || bx === n - 1) && (by === 0 || by === n - 1)
      bonusMap[cellKey(bx, by)] = ruleset === 'territory_flip' && isCorner ? 5 : 2
    }
  }

  if (ruleset === 'territory_flip') {
    const m = Math.floor(n / 2)
    grid[m - 1][m - 1] = 1
    grid[m][m] = 1
    grid[m - 1][m] = 2
    grid[m][m - 1] = 2
  } else if (ruleset === 'breakthrough_columns') {
    let pid = 0
    for (let y = 0; y < 2; y++) {
      for (let x = 0; x < n; x++) {
        grid[y][x] = 1
        pieces.push({ id: `P0_${pid++}`, seat: 0, x, y, alive: true })
      }
    }
    pid = 0
    for (let y = n - 2; y < n; y++) {
      for (let x = 0; x < n; x++) {
        grid[y][x] = 2
        pieces.push({ id: `P1_${pid++}`, seat: 1, x, y, alive: true })
      }
    }
  } else if (ruleset === 'blocking_amazons') {
    const starts = [
      { id: 'Q0_a', seat: 0, x: 1, y: 0 },
      { id: 'Q0_b', seat: 0, x: n - 2, y: 1 },
      { id: 'Q1_a', seat: 1, x: n - 2, y: n - 1 },
      { id: 'Q1_b', seat: 1, x: 1, y: n - 2 },
    ]
    for (const s of starts) {
      grid[s.y][s.x] = s.seat === 0 ? 1 : 2
      pieces.push({ ...s, alive: true })
    }
  }

  // Place symmetric/non-blocking hazards away from starting pieces & corners
  let placed = 0
  let guard = 0
  while (placed < worldSpec.hazardCount && guard < 80) {
    guard++
    const hx = 1 + Math.floor(rng() * Math.max(1, n - 2))
    const hy = 1 + Math.floor(rng() * Math.max(1, n - 2))
    if (grid[hy][hx] !== 0) continue
    if (ruleset === 'territory_flip' && Math.abs(hx - center) <= 1 && Math.abs(hy - center) <= 1) continue
    if (ruleset === 'breakthrough_columns' && (hy < 2 || hy >= n - 2)) continue
    grid[hy][hx] = -1
    delete bonusMap[cellKey(hx, hy)]
    placed++
  }

  // Hidden future hazard shift cell (revealed only after mid-round)
  const hiddenShift = {
    tick: 8 + (roundNum % 3),
    x: 1 + Math.floor(rng() * Math.max(1, n - 2)),
    y: 1 + Math.floor(rng() * Math.max(1, n - 2)),
  }

  return {
    round: roundNum,
    ruleset,
    n,
    grid,
    pieces,
    bonusMap,
    lockedCells: {},
    hiddenShift,
    winnerSeat: null,
  }
}

export function createWorld(worldSpec, seed = 1) {
  const numericSeed = (Number(seed) || 1) ^ hashString(worldSpec.id)
  const rng = makeRng(numericSeed)
  const board = initBoardForRound(worldSpec, rng, 1)

  const factions = {}
  const factionOrder = []
  worldSpec.factions.forEach((fSpec, idx) => {
    factionOrder.push(fSpec.id)
    factions[fSpec.id] = {
      id: fSpec.id,
      name: fSpec.name,
      personality: fSpec.personality,
      style: fSpec.style || 'balanced',
      seat: idx,
      tempo: worldSpec.startingTempo,
      hiddenReserve: 3 + (idx % 2),
      pendingPredictions: [],
      mailbox: [],
      events: [],
      metrics: {
        roundsWon: 0,
        tacticalScore: 0,
        capturesOrFlips: 0,
        predictionsHit: 0,
        predictionsMissed: 0,
        tempoBonus: 0,
        illegalMoves: 0,
      },
    }
  })

  return {
    family: FAMILY_ID,
    worldId: worldSpec.id,
    title: worldSpec.title,
    objective: worldSpec.objective,
    worldSpec,
    seed: numericSeed,
    tick: 0,
    maxTicks: worldSpec.maxTicks,
    rng,
    board,
    factions,
    factionOrder,
    roundResetPending: false,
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

function evaluateBoardPosition(board, seat) {
  const n = board.n
  const own = seat === 0 ? 1 : 2
  const opp = seat === 0 ? 2 : 1
  if (board.ruleset === 'hex_bridge') {
    const dOwn = hexConnectionDistance(board.grid, n, seat)
    const dOpp = hexConnectionDistance(board.grid, n, 1 - seat)
    let ownBonus = 0
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (board.grid[y][x] === own) ownBonus += Number(board.bonusMap[cellKey(x, y)] || 0)
      }
    }
    return (dOpp - dOwn) * 10 + ownBonus * 2
  }
  if (board.ruleset === 'breakthrough_columns') {
    let score = 0
    for (const p of board.pieces) {
      if (!p.alive) continue
      const progress = p.seat === 0 ? p.y : n - 1 - p.y
      const val = 8 + progress * progress * 1.5 + Number(board.bonusMap[cellKey(p.x, p.y)] || 0)
      score += p.seat === seat ? val : -val
    }
    return score
  }
  if (board.ruleset === 'territory_flip') {
    let ownCount = 0
    let oppCount = 0
    let weighted = 0
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const v = board.grid[y][x]
        const w = 1 + Number(board.bonusMap[cellKey(x, y)] || 0) * 1.5
        if (v === own) {
          ownCount++
          weighted += w
        } else if (v === opp) {
          oppCount++
          weighted -= w
        }
      }
    }
    return (ownCount - oppCount) * 3 + weighted * 2
  }
  // blocking_amazons
  const vor = computeVoronoiAdvantage(board.grid, n, board.pieces, seat)
  return vor.diff * 4
}

function computeFactionScore(state, factionId) {
  const f = state.factions[factionId]
  const m = f.metrics
  const livePos = evaluateBoardPosition(state.board, f.seat)
  return Math.round(
    m.roundsWon * 95 +
      m.tacticalScore +
      m.capturesOrFlips * 5 +
      m.predictionsHit * 14 -
      m.predictionsMissed * 4 +
      m.tempoBonus +
      livePos * 0.8,
  )
}

export function observeFaction(state, factionId) {
  const f = state.factions[factionId]
  if (!f) throw new Error(`Unknown factionId: ${factionId}`)
  const b = state.board

  const units = b.pieces.length
    ? b.pieces
        .filter((p) => p.seat === f.seat && p.alive)
        .map((p) => ({ id: p.id, role: 'tactician', x: p.x, y: p.y, status: 'active' }))
    : [
        { id: `${factionId}_tac`, role: 'tactician', x: 0, y: 0, status: 'active' },
        { id: `${factionId}_str`, role: 'strategist', x: Math.floor(b.n / 2), y: Math.floor(b.n / 2), status: 'active' },
        { id: `${factionId}_end`, role: 'endgame_arbiter', x: b.n - 1, y: b.n - 1, status: 'active' },
      ]

  const nodes = []
  for (let y = 0; y < b.n; y++) {
    for (let x = 0; x < b.n; x++) {
      const v = b.grid[y][x]
      const owner = v === 1 ? state.factionOrder[0] : v === 2 ? state.factionOrder[1] : v === -1 ? 'hazard' : 'empty'
      nodes.push({
        id: `C_${x}_${y}`,
        x,
        y,
        owner,
        code: v,
        bonus: Number(b.bonusMap[cellKey(x, y)] || 0),
        lockedBy: b.lockedCells[cellKey(x, y)] || '',
      })
    }
  }

  const visibleEnemies = state.factionOrder
    .filter((id) => id !== factionId)
    .map((id) => {
      const rf = state.factions[id]
      return {
        id: rf.id,
        name: rf.name,
        seat: rf.seat,
        roundsWon: rf.metrics.roundsWon,
        capturesOrFlips: rf.metrics.capturesOrFlips,
        // Fog of war: opponent tempo & hiddenReserve are NOT exposed!
      }
    })

  return {
    tick: state.tick,
    maxTicks: state.maxTicks,
    personality: f.personality,
    objective: state.objective,
    resources: {
      tempo: f.tempo,
      roundsWon: f.metrics.roundsWon,
      capturesOrFlips: f.metrics.capturesOrFlips,
      predictionsHit: f.metrics.predictionsHit,
      boardSize: b.n,
    },
    units,
    nodes,
    visibleEnemies,
    visibleAllies: [],
    mailbox: f.mailbox.slice(-10).map((m) => ({ ...m })),
    events: [...state.publicEvents.slice(-5), ...f.events.slice(-7)].slice(-10),
    score: computeFactionScore(state, factionId),
    extra: {
      ruleset: b.ruleset,
      round: b.round,
      seat: f.seat,
      boardSize: b.n,
      ownCode: f.seat === 0 ? 1 : 2,
      oppCode: f.seat === 0 ? 2 : 1,
      grid: b.grid.map((row) => [...row]),
      pieces: b.pieces.filter((p) => p.alive).map((p) => ({ id: p.id, seat: p.seat, x: p.x, y: p.y })),
      bonusMap: { ...b.bonusMap },
      pendingPredictions: f.pendingPredictions.map((p) => ({ ...p })),
      positionEval: Math.round(evaluateBoardPosition(b, f.seat) * 10) / 10,
    },
  }
}

function isQueenSlideLegal(grid, n, fx, fy, tx, ty, maxStep = 3) {
  if (!inBounds(n, tx, ty) || (fx === tx && fy === ty)) return false
  if (grid[ty][tx] !== 0) return false
  const dx = tx - fx
  const dy = ty - fy
  if (dx !== 0 && dy !== 0 && Math.abs(dx) !== Math.abs(dy)) return false
  const steps = Math.max(Math.abs(dx), Math.abs(dy))
  if (steps > maxStep) return false
  const sx = Math.sign(dx)
  const sy = Math.sign(dy)
  for (let s = 1; s <= steps; s++) {
    if (grid[fy + sy * s][fx + sx * s] !== 0) return false
  }
  return true
}

export function applyFactionActions(state, factionId, actions) {
  const f = state.factions[factionId]
  if (!f || !Array.isArray(actions)) return { applied: 0, rejected: actions?.length || 0, appliedIndices: [], rejections: [], events: [] }

  const b = state.board
  const own = f.seat === 0 ? 1 : 2
  const opp = f.seat === 0 ? 2 : 1
  let applied = 0
  let rejected = 0
  const appliedIndices = []
  const rejections = []
  const events = []
  let primaryMoveDone = false
  let arrowShotDone = false
  let auxActions = 0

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
        state.factions[rid].mailbox.push({ from: factionId, text, tick: state.tick, kind: String(act.meta?.kind || 'board') })
        if (state.factions[rid].mailbox.length > 20) state.factions[rid].mailbox.shift()
      }
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'place_stone') {
      if (primaryMoveDone || (b.ruleset !== 'hex_bridge' && b.ruleset !== 'territory_flip')) {
        rejectAt(idx, act, primaryMoveDone ? 'move_already_taken' : 'wrong_ruleset_for_place_stone')
        continue
      }
      const x = Number(act.x)
      const y = Number(act.y)
      if (!Number.isInteger(x) || !Number.isInteger(y) || !inBounds(b.n, x, y) || b.grid[y][x] !== 0) {
        rejectAt(idx, act, 'cell_occupied_or_oob')
        continue
      }
      if (b.lockedCells[cellKey(x, y)] && b.lockedCells[cellKey(x, y)] !== factionId) {
        rejectAt(idx, act, 'cell_locked_by_rival')
        continue
      }

      if (b.ruleset === 'hex_bridge') {
        const beforeDist = hexConnectionDistance(b.grid, b.n, f.seat)
        b.grid[y][x] = own
        const afterDist = hexConnectionDistance(b.grid, b.n, f.seat)
        const bonus = Number(b.bonusMap[cellKey(x, y)] || 0)
        f.metrics.tacticalScore += bonus * 3 + Math.max(0, beforeDist - afterDist) * 4
        if (afterDist === 0 && b.winnerSeat === null) {
          b.winnerSeat = f.seat
          f.metrics.roundsWon++
          state.roundResetPending = true
          const msg = `${f.name} COMPLETED HEX BRIDGE in Round ${b.round} at (${x},${y})!`
          recordEvent(state, factionId, 'round_win', msg)
          recordEvent(state, null, 'round_win', msg)
          events.push(msg)
        }
      } else {
        // territory_flip
        const flips = findTerritoryFlips(b.grid, b.n, x, y, own)
        // Check if ANY flanking flip exists on the board; if so, placement must flip >=1 disc; else allow frontier placement
        let anyFlipExists = false
        if (flips.length === 0) {
          outer: for (let yy = 0; yy < b.n; yy++) {
            for (let xx = 0; xx < b.n; xx++) {
              if (b.grid[yy][xx] === 0 && findTerritoryFlips(b.grid, b.n, xx, yy, own).length > 0) {
                anyFlipExists = true
                break outer
              }
            }
          }
        }
        if (anyFlipExists && flips.length === 0) {
          rejectAt(idx, act, 'must_flip_at_least_one_disc')
          continue
        }
        b.grid[y][x] = own
        for (const [fx, fy] of flips) b.grid[fy][fx] = own
        f.metrics.capturesOrFlips += flips.length
        const bonus = Number(b.bonusMap[cellKey(x, y)] || 0)
        f.metrics.tacticalScore += bonus * 4 + flips.length * 2
      }
      primaryMoveDone = true
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'advance_piece') {
      if (primaryMoveDone || (b.ruleset !== 'breakthrough_columns' && b.ruleset !== 'blocking_amazons')) {
        rejectAt(idx, act, primaryMoveDone ? 'move_already_taken' : 'wrong_ruleset_for_advance_piece')
        continue
      }
      const pid = String(act.actorId || act.from || '')
      const piece = b.pieces.find((p) => p.id === pid && p.seat === f.seat && p.alive)
      const tx = Number(act.x)
      const ty = Number(act.y)
      if (!piece || !Number.isInteger(tx) || !Number.isInteger(ty) || !inBounds(b.n, tx, ty)) {
        rejectAt(idx, act, 'invalid_piece_or_target')
        continue
      }

      if (b.ruleset === 'breakthrough_columns') {
        const forward = f.seat === 0 ? 1 : -1
        const dy = ty - piece.y
        const dx = tx - piece.x
        const targetVal = b.grid[ty][tx]
        const legalForward = dy === forward && dx === 0 && targetVal === 0
        const legalDiag = dy === forward && Math.abs(dx) === 1 && (targetVal === 0 || targetVal === opp)
        if (!legalForward && !legalDiag) {
          rejectAt(idx, act, 'illegal_breakthrough_move')
          continue
        }
        if (targetVal === opp) {
          const captured = b.pieces.find((p) => p.alive && p.seat === 1 - f.seat && p.x === tx && p.y === ty)
          if (captured) captured.alive = false
          f.metrics.capturesOrFlips++
          f.metrics.tacticalScore += 8
        }
        b.grid[piece.y][piece.x] = 0
        piece.x = tx
        piece.y = ty
        b.grid[ty][tx] = own
        const goalRow = f.seat === 0 ? b.n - 1 : 0
        f.metrics.tacticalScore += Number(b.bonusMap[cellKey(tx, ty)] || 0) * 2
        if (ty === goalRow && b.winnerSeat === null) {
          b.winnerSeat = f.seat
          f.metrics.roundsWon++
          state.roundResetPending = true
          const msg = `${f.name} BROKE THROUGH to rank ${ty} in Round ${b.round}!`
          recordEvent(state, factionId, 'round_win', msg)
          recordEvent(state, null, 'round_win', msg)
          events.push(msg)
        }
      } else {
        // blocking_amazons queen slide (up to 3 steps)
        if (!isQueenSlideLegal(b.grid, b.n, piece.x, piece.y, tx, ty, 3)) {
          rejectAt(idx, act, 'illegal_queen_slide')
          continue
        }
        b.grid[piece.y][piece.x] = 0
        piece.x = tx
        piece.y = ty
        b.grid[ty][tx] = own
        f.metrics.tacticalScore += Number(b.bonusMap[cellKey(tx, ty)] || 0) * 2
      }
      primaryMoveDone = true
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'shoot_blocker') {
      const tx = Number(act.x)
      const ty = Number(act.y)
      if (arrowShotDone || !Number.isInteger(tx) || !Number.isInteger(ty) || !inBounds(b.n, tx, ty) || b.grid[ty][tx] !== 0) {
        rejectAt(idx, act, 'invalid_blocker_target')
        continue
      }
      if (b.ruleset === 'blocking_amazons') {
        const pid = String(act.actorId || '')
        const piece = b.pieces.find((p) => p.id === pid && p.seat === f.seat && p.alive)
        if (!piece || !isQueenSlideLegal(b.grid, b.n, piece.x, piece.y, tx, ty, 3)) {
          rejectAt(idx, act, 'illegal_arrow_line')
          continue
        }
        b.grid[ty][tx] = -1
        f.metrics.capturesOrFlips++
        arrowShotDone = true
        applied++
        appliedIndices.push(idx)
        continue
      }
      // In other rulesets, spend 4 tempo to drop a tactical barrier on an empty non-bonus square
      if (f.tempo < 4 || Number(b.bonusMap[cellKey(tx, ty)] || 0) > 0) {
        rejectAt(idx, act, 'insufficient_tempo_or_protected_cell')
        continue
      }
      f.tempo -= 4
      b.grid[ty][tx] = -1
      arrowShotDone = true
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'claim_tempo') {
      const tx = Number(act.x)
      const ty = Number(act.y)
      if (auxActions >= 1 || f.tempo < 3 || !Number.isInteger(tx) || !Number.isInteger(ty) || !inBounds(b.n, tx, ty) || b.grid[ty][tx] !== 0) {
        rejectAt(idx, act, 'cannot_claim_tempo_cell')
        continue
      }
      f.tempo -= 3
      b.lockedCells[cellKey(tx, ty)] = factionId
      b.bonusMap[cellKey(tx, ty)] = Number(b.bonusMap[cellKey(tx, ty)] || 0) + 2
      f.metrics.tempoBonus += 3
      auxActions++
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'evaluate_line') {
      const tx = Number(act.x)
      const ty = Number(act.y)
      const claim = String(act.item || 'contest_cell')
      if (auxActions >= 1 || f.pendingPredictions.length >= 2 || !Number.isInteger(tx) || !Number.isInteger(ty) || !inBounds(b.n, tx, ty)) {
        rejectAt(idx, act, 'invalid_line_prediction')
        continue
      }
      f.pendingPredictions.push({ x: tx, y: ty, claim, expiresAt: state.tick + 2 })
      auxActions++
      applied++
      appliedIndices.push(idx)
      continue
    }

    if (type === 'resign_round') {
      if (b.winnerSeat !== null || state.tick < 6) {
        rejectAt(idx, act, 'cannot_resign_now')
        continue
      }
      const otherId = state.factionOrder.find((id) => id !== factionId)
      b.winnerSeat = 1 - f.seat
      state.factions[otherId].metrics.roundsWon++
      f.tempo += 4
      f.metrics.tempoBonus += 8
      state.roundResetPending = true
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
  const b = state.board
  state.tick += 1

  // Resolve tactical line predictions
  for (const fid of state.factionOrder) {
    const f = state.factions[fid]
    const own = f.seat === 0 ? 1 : 2
    const keep = []
    for (const pred of f.pendingPredictions) {
      const cur = b.grid[pred.y][pred.x]
      const hit = (pred.claim === 'own_cell' && cur === own) || (pred.claim === 'contest_cell' && cur !== 0)
      if (hit) {
        f.metrics.predictionsHit++
        f.tempo = Math.min(16, f.tempo + 2)
      } else if (state.tick >= pred.expiresAt) {
        f.metrics.predictionsMissed++
      } else {
        keep.push(pred)
      }
    }
    f.pendingPredictions = keep
    f.tempo = Math.min(16, f.tempo + 1)
  }

  // Expire cell locks after 1 tick so locks are tactical initiative tools, not permanent griefing
  b.lockedCells = {}

  // Check natural round end for territory_flip or blocking_amazons when board saturates
  if (!state.roundResetPending && b.winnerSeat === null) {
    if (b.ruleset === 'territory_flip') {
      let empty = 0
      let c1 = 0
      let c2 = 0
      for (let y = 0; y < b.n; y++) {
        for (let x = 0; x < b.n; x++) {
          if (b.grid[y][x] === 0) empty++
          else if (b.grid[y][x] === 1) c1++
          else if (b.grid[y][x] === 2) c2++
        }
      }
      if (empty <= 2) {
        const winSeat = c1 >= c2 ? 0 : 1
        b.winnerSeat = winSeat
        state.factions[state.factionOrder[winSeat]].metrics.roundsWon++
        state.roundResetPending = true
        tickEvents.push(`Round ${b.round} territory_flip finalized (${c1} vs ${c2}).`)
      }
    } else if (b.ruleset === 'blocking_amazons') {
      const vor = computeVoronoiAdvantage(b.grid, b.n, b.pieces, 0)
      if (vor.ownCells + vor.oppCells <= 3) {
        const winSeat = vor.diff >= 0 ? 0 : 1
        b.winnerSeat = winSeat
        state.factions[state.factionOrder[winSeat]].metrics.roundsWon++
        state.roundResetPending = true
        tickEvents.push(`Round ${b.round} blocking_amazons finalized (Voronoi ${vor.ownCells} vs ${vor.oppCells}).`)
      }
    }
  }

  // Start a fresh round when previous round concluded and enough ticks remain
  if (state.roundResetPending && state.tick < state.maxTicks - 2) {
    state.board = initBoardForRound(state.worldSpec, state.rng, b.round + 1)
    state.roundResetPending = false
    const msg = `Starting Round ${state.board.round} on fresh ${state.board.ruleset} board.`
    tickEvents.push(msg)
    recordEvent(state, null, 'round_reset', msg)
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
      metrics: { ...f.metrics, tempo: f.tempo, round: state.board.round },
    }
  })
  raw.sort((a, b) => b.score - a.score || b.metrics.roundsWon - a.metrics.roundsWon || a.factionId.localeCompare(b.factionId))
  const standings = raw.map((r, i) => ({ ...r, rank: i + 1 }))
  const winner = standings[0]
  const runner = standings[1]
  return {
    standings,
    winnerId: winner.factionId,
    summary: `${state.title} (${state.board.ruleset}): ${winner.name} wins (${winner.score} pts, rounds=${winner.metrics.roundsWon}) over ${runner?.name ?? 'rival'} (${runner?.score ?? 0} pts).`,
  }
}

// ============================================================================
// Baseline Doctrines: 2-Ply Alpha-Beta Strong vs 1-Ply Greedy Balanced vs Weak
// ============================================================================

const STRONG_DOCTRINE_TS = `
const actions: ActionProposal[] = [];
const extra = ctx.extra || {};
const ruleset = String(extra.ruleset || 'hex_bridge');
const n = Number(extra.boardSize || 6);
const seat = Number(extra.seat || 0);
const own = Number(extra.ownCode || 1);
const opp = Number(extra.oppCode || 2);
const gridRaw = extra.grid || [];
const piecesRaw = extra.pieces || [];
const bonusMap = (extra.bonusMap || {}) as Record<string, number>;
const tempo = Number(ctx.resources.tempo || 0);

const grid: number[][] = [];
for (let y = 0; y < n; y++) grid.push([...(gridRaw[y] || [])]);

const HEX_D = [[-1,0],[1,0],[0,-1],[0,1],[-1,1],[1,-1]];
const ALL_D = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
function inB(x: number, y: number): boolean { return x >= 0 && y >= 0 && x < n && y < n; }
function cloneGrid(g: number[][]): number[][] { return g.map((r) => [...r]); }

function hexDist(g: number[][], s: number): number {
  const me = s === 0 ? 1 : 2;
  const en = s === 0 ? 2 : 1;
  const d: number[][] = [];
  for (let y = 0; y < n; y++) { const r: number[] = []; for (let x = 0; x < n; x++) r.push(99); d.push(r); }
  const dq: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) {
    const x = s === 0 ? i : 0, y = s === 0 ? 0 : i;
    if (g[y][x] === en || g[y][x] === -1) continue;
    const c = g[y][x] === me ? 0 : 1;
    d[y][x] = c;
    if (c === 0) dq.unshift([x, y]); else dq.push([x, y]);
  }
  while (dq.length > 0) {
    const cur = dq.shift()!;
    const cx = cur[0], cy = cur[1], cd = d[cy][cx];
    for (let k = 0; k < HEX_D.length; k++) {
      const nx = cx + HEX_D[k][0], ny = cy + HEX_D[k][1];
      if (!inB(nx, ny) || g[ny][nx] === en || g[ny][nx] === -1) continue;
      const w = g[ny][nx] === me ? 0 : 1;
      if (cd + w < d[ny][nx]) { d[ny][nx] = cd + w; if (w === 0) dq.unshift([nx, ny]); else dq.push([nx, ny]); }
    }
  }
  let best = 99;
  for (let i = 0; i < n; i++) {
    const x = s === 0 ? i : n - 1, y = s === 0 ? n - 1 : i;
    if (d[y][x] < best) best = d[y][x];
  }
  return best;
}

function getFlips(g: number[][], x: number, y: number, me: number): Array<[number, number]> {
  if (!inB(x, y) || g[y][x] !== 0) return [];
  const en = me === 1 ? 2 : 1;
  const out: Array<[number, number]> = [];
  for (let k = 0; k < ALL_D.length; k++) {
    const dx = ALL_D[k][0], dy = ALL_D[k][1];
    const line: Array<[number, number]> = [];
    let nx = x + dx, ny = y + dy;
    while (inB(nx, ny) && g[ny][nx] === en) { line.push([nx, ny]); nx += dx; ny += dy; }
    if (line.length > 0 && inB(nx, ny) && g[ny][nx] === me) {
      for (let j = 0; j < line.length; j++) out.push(line[j]);
    }
  }
  return out;
}

function voronoiScore(g: number[][], pcs: any[], s: number): number {
  function bfs(st: number): number[][] {
    const d: number[][] = [];
    for (let y = 0; y < n; y++) { const r: number[] = []; for (let x = 0; x < n; x++) r.push(99); d.push(r); }
    const q: Array<[number, number]> = [];
    for (let i = 0; i < pcs.length; i++) {
      if (Number(pcs[i].seat) === st) { d[pcs[i].y][pcs[i].x] = 0; q.push([pcs[i].x, pcs[i].y]); }
    }
    while (q.length > 0) {
      const c = q.shift()!;
      for (let k = 0; k < ALL_D.length; k++) {
        const nx = c[0] + ALL_D[k][0], ny = c[1] + ALL_D[k][1];
        if (inB(nx, ny) && g[ny][nx] === 0 && d[c[1]][c[0]] + 1 < d[ny][nx]) {
          d[ny][nx] = d[c[1]][c[0]] + 1;
          q.push([nx, ny]);
        }
      }
    }
    return d;
  }
  const dMe = bfs(s), dEn = bfs(1 - s);
  let diff = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (g[y][x] !== 0) continue;
    if (dMe[y][x] < dEn[y][x]) diff += 1;
    else if (dEn[y][x] < dMe[y][x]) diff -= 1;
  }
  return diff;
}

const posture = await ctx.delegate(
  'tactician',
  'Select search evaluation focus for this position',
  ['attack_forcing_line', 'block_rival_threat', 'control_nexus'],
  { ruleset, tick: ctx.tick, tempo, posEval: Number(extra.positionEval || 0) }
);

const secondMode = await ctx.delegate(
  'strategist',
  'Should we invest tempo into locking a key square or line prediction?',
  ['predict_key_line', 'lock_nexus_cell', 'save_tempo'],
  { tempo, tick: ctx.tick, ruleset }
);

const defWeight = posture === 'block_rival_threat' ? 1.35 : 1.1;
const offWeight = posture === 'attack_forcing_line' ? 1.3 : 1.1;

if (ruleset === 'hex_bridge') {
  // 2-ply minimax over Hex bridge placements!
  const empties: Array<[number, number]> = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (grid[y][x] === 0) empties.push([x, y]);
  // Pre-rank candidates by 1-ply delta to keep 2-ply fast
  const ranked: Array<{ x: number; y: number; h: number }> = [];
  for (let i = 0; i < empties.length; i++) {
    const [x, y] = empties[i];
    grid[y][x] = own;
    const dM = hexDist(grid, seat);
    const dO = hexDist(grid, 1 - seat);
    const h = dO * 12 * defWeight - dM * 14 * offWeight + Number(bonusMap[x + ',' + y] || 0) * 3 - (Math.abs(x - (n - 1) / 2) + Math.abs(y - (n - 1) / 2));
    grid[y][x] = 0;
    ranked.push({ x, y, h });
  }
  ranked.sort((a, b) => b.h - a.h);
  const topCand = ranked.slice(0, Math.min(10, ranked.length));
  let bestMove = topCand[0];
  let bestMinimax = -1e9;
  for (let i = 0; i < topCand.length; i++) {
    const c = topCand[i];
    const g1 = cloneGrid(grid);
    g1[c.y][c.x] = own;
    if (hexDist(g1, seat) === 0) { bestMove = c; break; }
    // Opponent's best 1-ply reply (minimize our score!)
    let worstForMe = 1e9;
    const replies = ranked.filter((r) => !(r.x === c.x && r.y === c.y)).slice(0, 7);
    if (replies.length === 0) {
      worstForMe = c.h;
    } else {
      for (let j = 0; j < replies.length; j++) {
        const r = replies[j];
        g1[r.y][r.x] = opp;
        const dM = hexDist(g1, seat);
        const dO = hexDist(g1, 1 - seat);
        const val = (dO === 0 ? -500 : dO * 13 * defWeight) - dM * 14 * offWeight + Number(bonusMap[c.x + ',' + c.y] || 0) * 3;
        g1[r.y][r.x] = 0;
        if (val < worstForMe) worstForMe = val;
      }
    }
    if (worstForMe > bestMinimax) { bestMinimax = worstForMe; bestMove = c; }
  }
  if (bestMove) {
    actions.push(ctx.act('place_stone', { x: bestMove.x, y: bestMove.y }));
    if (secondMode === 'predict_key_line' && topCand[1]) {
      actions.push(ctx.act('evaluate_line', { x: topCand[1].x, y: topCand[1].y, item: 'contest_cell' }));
    } else if (secondMode === 'lock_nexus_cell' && tempo >= 4 && topCand[1]) {
      actions.push(ctx.act('claim_tempo', { x: topCand[1].x, y: topCand[1].y }));
    }
  }
} else if (ruleset === 'breakthrough_columns') {
  const forward = seat === 0 ? 1 : -1;
  const oppFwd = -forward;
  const goalRow = seat === 0 ? n - 1 : 0;
  const oppGoal = seat === 0 ? 0 : n - 1;
  const myPcs = piecesRaw.filter((p: any) => Number(p.seat) === seat);
  const enPcs = piecesRaw.filter((p: any) => Number(p.seat) !== seat);
  const moves: Array<{ id: string; fx: number; fy: number; tx: number; ty: number; cap: boolean; s: number }> = [];
  for (let i = 0; i < myPcs.length; i++) {
    const p = myPcs[i];
    const ny = Number(p.y) + forward;
    if (ny < 0 || ny >= n) continue;
    for (let dx = -1; dx <= 1; dx++) {
      const nx = Number(p.x) + dx;
      if (!inB(nx, ny)) continue;
      const tv = grid[ny][nx];
      if ((dx === 0 && tv === 0) || (dx !== 0 && (tv === 0 || tv === opp))) {
        moves.push({ id: String(p.id), fx: Number(p.x), fy: Number(p.y), tx: nx, ty: ny, cap: tv === opp, s: 0 });
      }
    }
  }
  let best = moves[0];
  let bestVal = -1e9;
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    if (m.ty === goalRow) { best = m; break; }
    // 2-ply lookahead: check if opponent can promote or capture our moved piece next ply!
    const g1 = cloneGrid(grid);
    g1[m.fy][m.fx] = 0;
    g1[m.ty][m.tx] = own;
    let oppCanPromote = false;
    let movedThreatened = false;
    let ownMaxThreat = 0;
    for (let j = 0; j < enPcs.length; j++) {
      const ep = enPcs[j];
      if (ep.x === m.tx && ep.y === m.ty) continue;
      const eny = Number(ep.y) + oppFwd;
      if (eny === oppGoal) {
        if ((g1[eny][ep.x] === 0) || (ep.x > 0 && g1[eny][ep.x - 1] !== opp) || (ep.x < n - 1 && g1[eny][ep.x + 1] !== opp)) {
          oppCanPromote = true;
        }
      }
      if (eny === m.ty && Math.abs(Number(ep.x) - m.tx) === 1) movedThreatened = true;
    }
    const progress = seat === 0 ? m.ty : n - 1 - m.ty;
    const defended = (inB(m.tx - 1, m.ty - forward) && g1[m.ty - forward][m.tx - 1] === own) ||
      (inB(m.tx + 1, m.ty - forward) && g1[m.ty - forward][m.tx + 1] === own);
    ownMaxThreat = progress * progress * 3.5;
    let val = ownMaxThreat * offWeight + (m.cap ? 26 : 0) + Number(bonusMap[m.tx + ',' + m.ty] || 0) * 3;
    if (oppCanPromote) val -= 300 * defWeight;
    if (movedThreatened && !defended) val -= 24 * defWeight;
    if (movedThreatened && defended) val -= 4;
    if (val > bestVal) { bestVal = val; best = m; }
  }
  if (best) {
    actions.push(ctx.act('advance_piece', { actorId: best.id, x: best.tx, y: best.ty }));
    if (secondMode === 'predict_key_line') {
      actions.push(ctx.act('evaluate_line', { x: best.tx, y: best.ty, item: 'own_cell' }));
    }
  }
} else if (ruleset === 'territory_flip') {
  const cands: Array<{ x: number; y: number; flips: Array<[number, number]> }> = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (grid[y][x] !== 0) continue;
    const fl = getFlips(grid, x, y, own);
    if (fl.length > 0) cands.push({ x, y, flips: fl });
  }
  if (cands.length === 0) {
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (grid[y][x] === 0) cands.push({ x, y, flips: [] });
  }
  function isCorner(x: number, y: number): boolean { return (x === 0 || x === n - 1) && (y === 0 || y === n - 1); }
  function isXSquare(x: number, y: number): boolean { return (x === 1 || x === n - 2) && (y === 1 || y === n - 2); }
  let best = cands[0];
  let bestVal = -1e9;
  for (let i = 0; i < cands.length; i++) {
    const c = cands[i];
    const g1 = cloneGrid(grid);
    g1[c.y][c.x] = own;
    for (let f = 0; f < c.flips.length; f++) g1[c.flips[f][1]][c.flips[f][0]] = own;
    // 2-ply: evaluate worst opponent reply (especially giving opponent a corner!)
    let oppBest = 0;
    let oppMobility = 0;
    for (let yy = 0; yy < n; yy++) for (let xx = 0; xx < n; xx++) {
      if (g1[yy][xx] !== 0) continue;
      const ofl = getFlips(g1, xx, yy, opp);
      if (ofl.length > 0) {
        oppMobility++;
        const ov = ofl.length * 2.5 + (isCorner(xx, yy) ? 45 : 0) + Number(bonusMap[xx + ',' + yy] || 0) * 4;
        if (ov > oppBest) oppBest = ov;
      }
    }
    const myImmediate = c.flips.length * 3 * offWeight + (isCorner(c.x, c.y) ? 55 : 0) - (isXSquare(c.x, c.y) ? 18 : 0) + Number(bonusMap[c.x + ',' + c.y] || 0) * 5;
    const score = myImmediate - oppBest * defWeight - oppMobility * 1.4;
    if (score > bestVal) { bestVal = score; best = c; }
  }
  if (best) {
    actions.push(ctx.act('place_stone', { x: best.x, y: best.y }));
    if (secondMode === 'predict_key_line') {
      actions.push(ctx.act('evaluate_line', { x: best.x, y: best.y, item: 'own_cell' }));
    }
  }
} else {
  // blocking_amazons: 2-step move + Voronoi-maximizing arrow shot!
  const myQueens = piecesRaw.filter((p: any) => Number(p.seat) === seat);
  const enQueens = piecesRaw.filter((p: any) => Number(p.seat) !== seat);
  let bestMove: any = null;
  let bestScore = -1e9;
  for (let qi = 0; qi < myQueens.length; qi++) {
    const q = myQueens[qi];
    for (let d = 0; d < ALL_D.length; d++) {
      for (let s = 1; s <= 3; s++) {
        const nx = Number(q.x) + ALL_D[d][0] * s;
        const ny = Number(q.y) + ALL_D[d][1] * s;
        if (!inB(nx, ny) || grid[ny][nx] !== 0) break;
        const g1 = cloneGrid(grid);
        g1[q.y][q.x] = 0;
        g1[ny][nx] = own;
        const nextPcs = piecesRaw.map((p: any) => (p.id === q.id ? { ...p, x: nx, y: ny } : p));
        // Try shooting blocker arrows near enemy queens to maximize Voronoi!
        const arrowCands: Array<[number, number]> = [];
        for (let ad = 0; ad < ALL_D.length; ad++) {
          for (let as = 1; as <= 3; as++) {
            const ax = nx + ALL_D[ad][0] * as;
            const ay = ny + ALL_D[ad][1] * as;
            if (!inB(ax, ay) || g1[ay][ax] !== 0) break;
            arrowCands.push([ax, ay]);
          }
        }
        // Score top arrows closest to opponent queens
        arrowCands.sort((a, b) => {
          const da = Math.min(...enQueens.map((e: any) => Math.abs(e.x - a[0]) + Math.abs(e.y - a[1])));
          const db = Math.min(...enQueens.map((e: any) => Math.abs(e.x - b[0]) + Math.abs(e.y - b[1])));
          return da - db;
        });
        const topArrows = arrowCands.slice(0, 4);
        for (let ai = 0; ai < topArrows.length; ai++) {
          const [ax, ay] = topArrows[ai];
          g1[ay][ax] = -1;
          const v = voronoiScore(g1, nextPcs, seat) * 4 + Number(bonusMap[nx + ',' + ny] || 0) * 2;
          g1[ay][ax] = 0;
          if (v > bestScore) { bestScore = v; bestMove = { id: String(q.id), nx, ny, ax, ay }; }
        }
      }
    }
  }
  if (bestMove) {
    actions.push(ctx.act('advance_piece', { actorId: bestMove.id, x: bestMove.nx, y: bestMove.ny }));
    actions.push(ctx.act('shoot_blocker', { actorId: bestMove.id, x: bestMove.ax, y: bestMove.ay }));
  }
}

return actions;
`

// 1-Ply Greedy Balanced Baseline: evaluates immediate own gain only (ignores opponent counter-reply / traps!)
const BALANCED_DOCTRINE_TS = `
const actions: ActionProposal[] = [];
const extra = ctx.extra || {};
const ruleset = String(extra.ruleset || 'hex_bridge');
const n = Number(extra.boardSize || 6);
const seat = Number(extra.seat || 0);
const own = Number(extra.ownCode || 1);
const opp = Number(extra.oppCode || 2);
const grid = extra.grid || [];
const pieces = extra.pieces || [];
const bonusMap = (extra.bonusMap || {}) as Record<string, number>;
const ALL_D = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
function inB(x: number, y: number): boolean { return x >= 0 && y >= 0 && x < n && y < n; }

const pick = await ctx.delegate(
  'tactician',
  'Select greedy heuristic mode',
  ['greedy_center', 'greedy_capture'],
  { ruleset, tick: ctx.tick }
);

if (ruleset === 'hex_bridge') {
  let best: [number, number] | null = null;
  let bestS = -1e9;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (grid[y][x] !== 0) continue;
    const centerDist = Math.abs(x - (n - 1) / 2) + Math.abs(y - (n - 1) / 2);
    const s = (pick === 'greedy_center' ? -centerDist * 2 : -centerDist) + Number(bonusMap[x + ',' + y] || 0) * 2;
    if (s > bestS) { bestS = s; best = [x, y]; }
  }
  if (best) actions.push(ctx.act('place_stone', { x: best[0], y: best[1] }));
} else if (ruleset === 'breakthrough_columns') {
  const fwd = seat === 0 ? 1 : -1;
  const myPcs = pieces.filter((p: any) => Number(p.seat) === seat);
  let best: any = null;
  let bestS = -1e9;
  for (let i = 0; i < myPcs.length; i++) {
    const p = myPcs[i];
    const ny = Number(p.y) + fwd;
    if (ny < 0 || ny >= n) continue;
    for (let dx = -1; dx <= 1; dx++) {
      const nx = Number(p.x) + dx;
      if (!inB(nx, ny)) continue;
      const tv = grid[ny][nx];
      if ((dx === 0 && tv === 0) || (dx !== 0 && (tv === 0 || tv === opp))) {
        const s = (tv === opp ? 12 : 0) + (seat === 0 ? ny : n - 1 - ny) * 2;
        if (s > bestS) { bestS = s; best = { id: p.id, x: nx, y: ny }; }
      }
    }
  }
  if (best) actions.push(ctx.act('advance_piece', { actorId: best.id, x: best.x, y: best.y }));
} else if (ruleset === 'territory_flip') {
  let best: any = null;
  let bestFlips = -1;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (grid[y][x] !== 0) continue;
    let fl = 0;
    for (let d = 0; d < ALL_D.length; d++) {
      let nx = x + ALL_D[d][0], ny = y + ALL_D[d][1], cnt = 0;
      while (inB(nx, ny) && grid[ny][nx] === opp) { cnt++; nx += ALL_D[d][0]; ny += ALL_D[d][1]; }
      if (cnt > 0 && inB(nx, ny) && grid[ny][nx] === own) fl += cnt;
    }
    if (fl > bestFlips) { bestFlips = fl; best = [x, y]; }
  }
  if (best) actions.push(ctx.act('place_stone', { x: best[0], y: best[1] }));
} else {
  const myQ = pieces.filter((p: any) => Number(p.seat) === seat);
  for (let qi = 0; qi < myQ.length; qi++) {
    const q = myQ[qi];
    let moved: [number, number] | null = null;
    for (let d = 0; d < ALL_D.length && !moved; d++) {
      const nx = Number(q.x) + ALL_D[d][0], ny = Number(q.y) + ALL_D[d][1];
      if (inB(nx, ny) && grid[ny][nx] === 0) moved = [nx, ny];
    }
    if (moved) {
      actions.push(ctx.act('advance_piece', { actorId: String(q.id), x: moved[0], y: moved[1] }));
      actions.push(ctx.act('shoot_blocker', { actorId: String(q.id), x: Number(q.x), y: Number(q.y) }));
      break;
    }
  }
}
return actions;
`

// Weak Baseline: plays edge/first-index legal move without positional scoring or lookahead
const WEAK_DOCTRINE_TS = `
const actions: ActionProposal[] = [];
const extra = ctx.extra || {};
const ruleset = String(extra.ruleset || 'hex_bridge');
const n = Number(extra.boardSize || 6);
const seat = Number(extra.seat || 0);
const own = Number(extra.ownCode || 1);
const opp = Number(extra.oppCode || 2);
const grid = extra.grid || [];
const pieces = extra.pieces || [];
const ALL_D = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
function inB(x: number, y: number): boolean { return x >= 0 && y >= 0 && x < n && y < n; }

const pick = await ctx.delegate(
  'tactician',
  'Pick simple move',
  ['first_edge', 'pass_turn'],
  { tick: ctx.tick }
);

if (pick === 'pass_turn' && ctx.tick % 4 === 3) return actions;

if (ruleset === 'hex_bridge') {
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (grid[y][x] === 0) {
        actions.push(ctx.act('place_stone', { x, y }));
        return actions;
      }
    }
  }
} else if (ruleset === 'breakthrough_columns') {
  const fwd = seat === 0 ? 1 : -1;
  const myPcs = pieces.filter((p: any) => Number(p.seat) === seat);
  for (let i = 0; i < myPcs.length; i++) {
    const p = myPcs[i];
    const ny = Number(p.y) + fwd;
    if (ny >= 0 && ny < n && grid[ny][p.x] === 0) {
      actions.push(ctx.act('advance_piece', { actorId: String(p.id), x: Number(p.x), y: ny }));
      return actions;
    }
  }
} else if (ruleset === 'territory_flip') {
  let fallback: [number, number] | null = null;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (grid[y][x] !== 0) continue;
    if (!fallback) fallback = [x, y];
    for (let d = 0; d < ALL_D.length; d++) {
      let nx = x + ALL_D[d][0], ny = y + ALL_D[d][1], cnt = 0;
      while (inB(nx, ny) && grid[ny][nx] === opp) { cnt++; nx += ALL_D[d][0]; ny += ALL_D[d][1]; }
      if (cnt > 0 && inB(nx, ny) && grid[ny][nx] === own) {
        actions.push(ctx.act('place_stone', { x, y }));
        return actions;
      }
    }
  }
  if (fallback) actions.push(ctx.act('place_stone', { x: fallback[0], y: fallback[1] }));
} else {
  const myQ = pieces.filter((p: any) => Number(p.seat) === seat);
  if (myQ[0]) {
    for (let d = 0; d < ALL_D.length; d++) {
      const nx = Number(myQ[0].x) + ALL_D[d][0], ny = Number(myQ[0].y) + ALL_D[d][1];
      if (inB(nx, ny) && grid[ny][nx] === 0) {
        actions.push(ctx.act('advance_piece', { actorId: String(myQ[0].id), x: nx, y: ny }));
        break;
      }
    }
  }
}
return actions;
`

const DIRECTIVES_BY_STYLE = {
  weak_baseline: {
    tactician: 'Just pick first_edge without lookahead; occasionally pass_turn.',
    strategist: 'Skip tempo management.',
    endgame_arbiter: 'Never evaluate endgames.',
  },
  balanced: {
    tactician: 'Prioritize greedy_center and greedy_capture for quick immediate score.',
    strategist: 'Prioritize save_tempo over complex line predictions.',
    endgame_arbiter: 'Play immediate material moves.',
  },
  alpha_beta_pro: {
    tactician:
      'When posEval < 0 prioritize block_rival_threat; when posEval >= 0 prioritize attack_forcing_line and control_nexus.',
    strategist:
      'When tempo >= 6 prioritize lock_nexus_cell; when tempo < 6 prioritize predict_key_line to earn tempo.',
    endgame_arbiter:
      'Always prioritize exact 2-ply minimax threats and avoid handing corners or free promotions.',
  },
}

const STRATEGIES_BY_STYLE = {
  weak_baseline: '# Naive Edge Player\nPlays first legal edge move with zero lookahead or positional awareness.\n',
  balanced: '# 1-Ply Greedy Tactician\nMaximizes immediate local gain (center proximity or immediate flips) without checking rival replies.\n',
  alpha_beta_pro: '# 2-Ply Alpha-Beta Grandmaster\nRuns 2-ply minimax lookahead across Hex BFS distances, Breakthrough promotions, Reversi corner-parity, and Amazons Voronoi partitions.\n',
}

export function baselineCodebase(worldSpec, factionId, style = 'balanced') {
  const normalized = DIRECTIVES_BY_STYLE[style] ? style : 'balanced'
  const doctrine =
    normalized === 'weak_baseline'
      ? WEAK_DOCTRINE_TS.trim()
      : normalized === 'alpha_beta_pro'
        ? STRONG_DOCTRINE_TS.trim()
        : BALANCED_DOCTRINE_TS.trim()
  return {
    doctrine,
    directives: { ...DIRECTIVES_BY_STYLE[normalized] },
    strategy: STRATEGIES_BY_STYLE[normalized],
  }
}
