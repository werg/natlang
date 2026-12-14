// The table: one exact world, seen from above. A grid of 40 mm cells; some cells are cracks in the wood. Track is
// a set of edges between adjacent cells, and an edge touching a crack is a bridge with one lane. Wells, pots and the
// shed sit on cells. Machines drive along the track graph at a fixed 30 Hz; the world routes them to the place their
// controller names, and their controller decides where to go and when to move. Every happening is an event in the
// journal; the service ledger is exact. Nothing here knows what a signal or a lesson means.

export const DT = 1 / 30
export const CELL = 40
export const FOOT = 14 // a machine is a disc this wide: two closer than this touch
const LANE = 8 // on wide track a machine keeps this far right of the centre line
const PARKED = 24 // a machine that pulled over stands beside the track, clear of both lanes
export const SIGHT = 120
const SOUND_SPEED = 400 // mm/s: slow enough that a click visibly travels
const HEARING = 520 // mm: loudness falls to nothing here
const PULSE = { '.': 0.15, '-': 0.45 }
const GAP = 0.15
const SPEED = { empty: 32, loaded: 24 }
const ACCEL = 60
const BRAKE = 150
const GENTLE = 70 // arriving: below the slosh limit, so a full cup reaches its pot whole

export const POT = { capacity: 12, drinkEvery: 12, perStage: 4, stages: 4, wiltAfter: 30 }
export const WELL = { capacity: 30, refillEvery: 3 }
export const COST = { pot: 1, well: 2 }
export const ARRIVE_EVERY = 3 // flowerings per new machine
const NAMES = ['Tack', 'Fennel', 'Bram', 'Quill', 'Sprocket', 'Wren', 'Dot', 'Ferrule', 'Pinion', 'Burr', 'Linnet', 'Grommet']

export function rng(state) {
  state.rng = (state.rng + 0x6d2b79f5) >>> 0
  let t = state.rng
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

// ------------------------------------------------------------------ geometry
export const cellOf = (s, c, r) => r * s.w + c
export const colRow = (s, i) => [i % s.w, Math.floor(i / s.w)]
export const centre = (s, i) => { const [c, r] = colRow(s, i); return [(c + 0.5) * CELL, (r + 0.5) * CELL] }
export const edgeKey = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`)
export const isCrack = (s, i) => !!s.cracks[i]
export const adjacent = (s, a, b) => {
  const [ac, ar] = colRow(s, a), [bc, br] = colRow(s, b)
  return Math.abs(ac - bc) + Math.abs(ar - br) === 1
}
export const hasEdge = (s, a, b) => !!s.edges[edgeKey(a, b)]
export const narrow = (s, a, b) => isCrack(s, a) || isCrack(s, b)
export function neighbours(s, i) {
  const out = []
  for (const k of s.adj[i] ?? []) out.push(k)
  return out
}
export const placeAt = (s, i) => Object.values(s.places).find((p) => p.cell === i) ?? null
export function cellKind(s, i) {
  const p = placeAt(s, i)
  if (p) return p.kind
  if (isCrack(s, i)) return 'bridge'
  return (s.adj[i]?.length ?? 0) >= 3 ? 'junction' : 'track'
}

/** Rebuild the adjacency lists from the edges (after building). */
export function reindex(s) {
  s.adj = {}
  for (const e of Object.values(s.edges)) {
    ;(s.adj[e.a] ??= []).push(e.b)
    ;(s.adj[e.b] ??= []).push(e.a)
  }
  for (const k of Object.keys(s.adj)) s.adj[k].sort((x, y) => x - y)
}

/** Breadth-first distances (in cells) from a node over the track. */
export function distances(s, from, walls = null) {
  const d = { [from]: 0 }
  const queue = [from]
  for (let q = 0; q < queue.length; q++) {
    const n = queue[q]
    for (const k of s.adj[n] ?? []) if (d[k] === undefined && !walls?.has(k)) { d[k] = d[n] + 1; queue.push(k) }
  }
  return d
}
/** The shortest path from one node to another, as the list of nodes after `from`; null if unreachable. */
export function path(s, from, to) {
  if (from === to) return []
  const prev = { [from]: from }
  const queue = [from]
  for (let q = 0; q < queue.length; q++) {
    const n = queue[q]
    for (const k of s.adj[n] ?? []) {
      if (prev[k] !== undefined) continue
      prev[k] = n
      if (k === to) {
        const out = [k]
        for (let x = n; x !== from; x = prev[x]) out.unshift(x)
        return out
      }
      queue.push(k)
    }
  }
  return null
}

/** A body's point on the table: on its edge, in its lane (right of travel on wide track). */
export function position(s, b) {
  const [ax, ay] = centre(s, b.at)
  if (b.next == null) {
    // Stopped on a square: in the lane it arrived in, or pulled over off the track altogether.
    const hx = b.hx ?? 1, hy = b.hy ?? 0, off = b.parked ? PARKED : (b.lane ?? 0)
    return { x: ax - hy * off, y: ay + hx * off, hx, hy }
  }
  const [bx, by] = centre(s, b.next)
  const f = b.s / CELL
  const hx = Math.sign(bx - ax), hy = Math.sign(by - ay)
  const lane = narrow(s, b.at, b.next) ? 0 : LANE
  return { x: ax + (bx - ax) * f - hy * lane, y: ay + (by - ay) * f + hx * lane, hx, hy }
}
const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y)

// ------------------------------------------------------------------ the starting garden
const carrier = (id, name, at, next, drops, extra = {}) => ({
  id, name, kind: 'machine', at, next, s: 0, v: 0, cup: { drops, capacity: 6 }, toward: null, goal: null, action: null,
  hearing: 1, cooldown: 0, timer: 0, hx: 1, hy: 0, ...extra,
})

/** A new garden: the table, its cracks, a little track, one well, one pot, the shed and two machines. */
export function fresh(seed = 1, { w = 16, h = 10 } = {}) {
  const s = {
    seed, rng: seed >>> 0, t: 0, tick: 0, w, h,
    cracks: {}, edges: {}, adj: {}, places: {}, bodies: {}, serial: 0, events: [],
    seeds: 2, flowerings: 0, arrived: 0,
    signals: [], pending: [], heard: {}, done: [], news: [], actionSerial: 0,
    memory: {}, programs: {},
    floor: 0, drunk: 0, refilled: 0,
    ledger: { delivered: 0, spilled: [], bumps: 0, waiting: {} },
  }
  // A crack wanders down the table, a little left of the middle.
  const crack = [[8, 0], [8, 1], [7, 2], [7, 3], [7, 4], [7, 5], [8, 6], [8, 7], [8, 8], [8, 9]]
  for (const [c, r] of crack) if (c < w && r < h) s.cracks[cellOf(s, c, r)] = true
  const at = (c, r) => cellOf(s, c, r)
  s.places.shed = { id: 'shed', kind: 'shed', cell: at(1, 1) }
  s.places.well1 = { id: 'well1', kind: 'well', cell: at(3, 5), drops: 24, capacity: WELL.capacity, next: WELL.refillEvery }
  s.places.pot1 = { id: 'pot1', kind: 'pot', cell: at(12, 5), moisture: 6, growth: 4, stage: 1, dryFor: 0, next: POT.drinkEvery }
  const line = (cells) => { for (let i = 0; i + 1 < cells.length; i++) layTrack(s, at(...cells[i]), at(...cells[i + 1]), { quiet: true }) }
  line([[1, 1], [2, 1], [3, 1], [3, 2], [3, 3], [3, 4], [3, 5]])
  line([[3, 5], [4, 5], [5, 5], [6, 5], [7, 5], [8, 5], [9, 5], [10, 5], [11, 5], [12, 5]])
  s.bodies.pip = carrier('pip', 'Pip', at(4, 5), at(5, 5), 6)
  s.bodies.nacre = carrier('nacre', 'Nacre', at(11, 5), at(10, 5), 0, { hx: -1 })
  return s
}

// ------------------------------------------------------------------ building (the player's hands)
const note = (s, kind, data) => {
  const e = { n: ++s.serial, t: +s.t.toFixed(3), kind, ...data }
  s.events.push(e)
  if (s.events.length > 4000) s.events.splice(0, 1000)
  return e
}
const refuse = (s, what, reason) => (note(s, 'refused', { body: 'hand', what, reason }), reason)

/** Lay track between two adjacent cells. Returns a reason if refused. */
export function layTrack(s, a, b, { quiet = false } = {}) {
  if (!(a >= 0 && b >= 0 && a < s.w * s.h && b < s.w * s.h) || !adjacent(s, a, b)) return refuse(s, 'track', 'Track joins two neighbouring squares.')
  if (hasEdge(s, a, b)) return null
  s.edges[edgeKey(a, b)] = { a: Math.min(a, b), b: Math.max(a, b) }
  reindex(s)
  if (!quiet) note(s, 'build', { what: narrow(s, a, b) ? 'bridge' : 'track', a, b })
  return null
}
/** Remove the track between two cells; a machine on it is set down on the nearer end. */
export function removeTrack(s, a, b) {
  if (!hasEdge(s, a, b)) return refuse(s, 'remove', 'There is no track there.')
  delete s.edges[edgeKey(a, b)]
  reindex(s)
  for (const m of Object.values(s.bodies)) if (m.next != null && edgeKey(m.at, m.next) === edgeKey(a, b)) settle(m, m.s > CELL / 2 ? m.next : m.at)
  note(s, 'unbuild', { what: 'track', a, b })
  return null
}
function settle(m, at) {
  Object.assign(m, { at, next: null, s: 0, v: 0, goal: null })
}
/** Place a well or a pot on an empty table square (not a crack). Pots cost seeds; so do wells. */
export function place(s, kind, cell) {
  if (!['well', 'pot'].includes(kind)) return refuse(s, 'place', 'You can place a well or a pot.')
  if (!(cell >= 0 && cell < s.w * s.h) || isCrack(s, cell)) return refuse(s, 'place', 'Not over a crack.')
  if (placeAt(s, cell)) return refuse(s, 'place', 'Something is already there.')
  if (s.seeds < COST[kind]) return refuse(s, 'place', `A ${kind} costs ${COST[kind]} seed${COST[kind] > 1 ? 's' : ''}; flowers give seeds.`)
  s.seeds -= COST[kind]
  const n = Object.values(s.places).filter((p) => p.kind === kind).length + 1
  let id = kind + n
  for (let k = n; s.places[id]; k++) id = kind + (k + 1)
  if (kind === 'well') s.refilled += 10 // a new well comes with ten drops in it
  s.places[id] = kind === 'well'
    ? { id, kind, cell, drops: 10, capacity: WELL.capacity, next: s.t + WELL.refillEvery }
    : { id, kind, cell, moisture: 3, growth: 0, stage: 0, dryFor: 0, next: s.t + POT.drinkEvery }
  note(s, 'build', { what: kind, place: id, cell })
  return null
}
/** Take a place away; its water goes to the floor and its cost is refunded. */
export function unplace(s, id) {
  const p = s.places[id]
  if (!p || p.kind === 'shed') return refuse(s, 'remove', 'The shed stays.')
  if (p.kind === 'well' && Object.values(s.places).filter((q) => q.kind === 'well').length === 1) return refuse(s, 'remove', 'The garden needs one well.')
  s.floor += p.kind === 'well' ? p.drops : p.moisture
  s.seeds += COST[p.kind]
  delete s.places[id]
  note(s, 'unbuild', { what: p.kind, place: id })
  return null
}

// ------------------------------------------------------------------ where a body is going
/** The node a `toward` names, from this body's place: a place id, "well", "pot", "aside" or a cell "c,r". */
export function resolve(s, b, toward) {
  if (toward == null) return null
  const from = b.next ?? b.at
  const d = distances(s, from)
  const reach = (p) => d[p.cell] !== undefined
  if (toward === 'well') {
    const wells = Object.values(s.places).filter((p) => p.kind === 'well' && reach(p))
    wells.sort((p, q) => (q.drops > 0) - (p.drops > 0) || d[p.cell] - d[q.cell])
    return wells[0]?.cell ?? null
  }
  if (toward === 'pot') {
    const pots = Object.values(s.places).filter((p) => p.kind === 'pot' && reach(p))
    pots.sort((p, q) => p.moisture - q.moisture || d[p.cell] - d[q.cell])
    return pots[0]?.cell ?? null
  }
  if (toward === 'aside') return aside(s, b)?.cell ?? null
  if (s.places[toward]) return reach(s.places[toward]) ? s.places[toward].cell : null
  const m = /^(\d+),(\d+)$/.exec(String(toward))
  if (m) {
    const i = cellOf(s, +m[1], +m[2])
    return d[i] !== undefined ? i : null
  }
  return null
}

/** The nearest square where a machine can pull over beside the track and block nobody (not over a crack, not a place,
 *  not where another machine stands), reached without driving through a machine standing on the track. */
export function aside(s, b) {
  const from = b.next != null && b.s > CELL / 2 ? b.next : b.at
  const others = Object.values(s.bodies).filter((o) => o.id !== b.id)
  const walls = new Set(others.filter((o) => o.next == null && !o.parked).map((o) => o.at))
  walls.delete(from)
  const d = distances(s, from, walls)
  let best = null
  for (const [k, n] of Object.entries(d)) {
    const i = Number(k)
    if (isCrack(s, i) || placeAt(s, i)) continue
    if (others.some((o) => (o.at === i && o.next == null) || o.next === i)) continue
    if (!best || n < best.n || (n === best.n && i < best.cell)) best = { cell: i, n }
  }
  return best ? { cell: best.cell, distance: Math.round(best.n * CELL) } : null
}

/** The nodes ahead of a body on its way to its goal (empty if it has none). */
export function route(s, b) {
  if (b.goal == null) return b.next != null ? [b.next] : []
  if (b.next == null) return path(s, b.at, b.goal) ?? []
  if (b.next === b.goal) return [b.next]
  const p = path(s, b.next, b.goal)
  return p ? [b.next, ...p] : [b.next]
}

// ------------------------------------------------------------------ one step
function spill(s, b, why) {
  if (!b.cup?.drops || b.cooldown > 0) return
  b.cup.drops--
  b.cooldown = 1
  const p = position(s, b)
  s.floor++
  s.ledger.spilled.push({ body: b.id, x: Math.round(p.x), y: Math.round(p.y), t: +s.t.toFixed(2), why })
  if (s.ledger.spilled.length > 400) s.ledger.spilled.splice(0, 100)
  note(s, 'spill', { body: b.id, x: Math.round(p.x), y: Math.round(p.y), why })
}

function emit(s, b, pattern) {
  if (typeof pattern !== 'string' || !/^[.-]{1,6}$/.test(pattern))
    return note(s, 'refused', { body: b.id, what: 'signal', reason: 'A signal is one to six pulses written "." (short) and "-" (long).' })
  if (s.signals.some((g) => g.from === b.id && g.until > s.t)) return note(s, 'refused', { body: b.id, what: 'signal', reason: 'Still signalling.' })
  let at = 0
  const pulses = [...pattern].map((c) => {
    const p = { start: at, dur: PULSE[c], c }
    at += PULSE[c] + GAP
    return p
  })
  const id = 'g' + (s.signals.length + 1)
  const me = position(s, b)
  const g = { id, from: b.id, pattern, x: Math.round(me.x), y: Math.round(me.y), t0: s.t, until: s.t + at, pulses, listeners: {} }
  for (const l of Object.values(s.bodies)) {
    if (l.id === b.id) continue
    const p = position(s, l)
    const d = dist(p, me)
    const loud = 1 - d / HEARING
    const noise = Object.values(s.bodies).filter((o) => o.id !== l.id && dist(position(s, o), p) < 40).reduce((n, o) => n + (0.3 * Math.abs(o.v)) / 24, 0) + (0.3 * Math.abs(l.v)) / 24
    const pLost = loud <= 0 ? 1 : Math.min(0.95, Math.max(0, noise * l.hearing - loud + 0.6))
    const arrivals = pulses.map((q) => ({ at: s.t + d / SOUND_SPEED + q.start, dur: q.dur, lost: rng(s) < pLost }))
    const kept = arrivals.filter((a) => !a.lost)
    const recognized = kept.map((a) => (a.dur > 0.3 ? '-' : '.')).join('')
    g.listeners[l.id] = { arrivals, recognized }
    if (recognized) s.pending.push({ to: l.id, at: kept.at(-1).at + kept.at(-1).dur, entry: { pattern: recognized, from: d <= SIGHT ? b.id : null, signal: id } })
  }
  s.signals.push(g)
  if (s.signals.length > 200) s.signals.splice(0, 50)
  note(s, 'signal', { body: b.id, pattern, signal: id })
}

// ------------------------------------------------------------------ actions: what a machine is doing
// A machine does one thing at a time. Its program begins an action; the world carries it out over time and
// reports how it ended. Beginning a new action ends the one before it, interrupted.

/** Begin an action for a body; returns its id. Its ending is pushed to s.done as { body, id, result }. */
export function begin(s, id, kind, args = {}) {
  const b = s.bodies[id]
  if (b.action) finish(s, b, { ok: false, reason: 'interrupted' })
  const a = { id: ++s.actionSerial, kind, since: +s.t.toFixed(2), ...args }
  b.action = a
  b.blockedSince = null
  b.timer = 0
  const here = b.next == null && Math.abs(b.v) < 1 ? placeAt(s, b.at) : null
  if (kind === 'goTo' || kind === 'pullOver') {
    b.toward = kind === 'pullOver' ? 'aside' : String(args.place)
    b.goal = resolve(s, b, b.toward)
    if (b.goal == null) finish(s, b, { ok: false, reason: kind === 'pullOver' ? 'There is nowhere to pull over.' : `There is no track from here to ${b.toward}.` })
  } else if (kind === 'wait') a.until = s.t + Math.max(0, Math.min(600, Number(args.seconds) || 0))
  else if (kind === 'stop') finish(s, b, { ok: true })
  else if (kind === 'backUp' && b.next == null) finish(s, b, { ok: false, reason: 'I am standing on a square; there is nothing behind me to back onto.' })
  else if (kind === 'fill' && here?.kind !== 'well') finish(s, b, { ok: false, reason: 'I am not stopped at a well.' })
  else if (kind === 'pour' && here?.kind !== 'pot') finish(s, b, { ok: false, reason: 'I am not stopped at a pot.' })
  return a.id
}
function finish(s, b, result) {
  s.done.push({ body: b.id, id: b.action.id, kind: b.action.kind, result })
  b.action = null
}
const news = (s, body, event, payload) => s.news.push({ body, event, payload })

/** Make a sound now: one to six pulses. */
export function signal(s, id, pattern) {
  emit(s, s.bodies[id], pattern)
}

/** What the body's action asks of its wheels this step, and the water it moves. */
function intend(s, b) {
  const a = b.action
  if (!a) return { brake: true }
  if (a.kind === 'wait') {
    if (s.t >= a.until) finish(s, b, { ok: true })
    return { brake: true }
  }
  const here = b.next == null ? placeAt(s, b.at) : null
  if (a.kind === 'fill') {
    if (b.cup.drops >= b.cup.capacity) finish(s, b, { ok: true, drops: b.cup.drops })
    else if (here.drops <= 0) finish(s, b, { ok: false, reason: 'The well is empty.', drops: b.cup.drops })
    else if ((b.timer += DT) >= 0.4) {
      b.timer = 0
      here.drops--
      b.cup.drops++
      note(s, 'fill', { body: b.id, place: here.id, drops: b.cup.drops })
    }
    return { brake: true }
  }
  if (a.kind === 'pour') {
    if (b.cup.drops <= 0) finish(s, b, { ok: true, drops: 0 })
    else if (here.moisture >= POT.capacity) finish(s, b, { ok: false, reason: 'The pot is full.', drops: b.cup.drops })
    else if ((b.timer += DT) >= 0.4) {
      b.timer = 0
      b.cup.drops--
      s.ledger.delivered++
      here.moisture++
      note(s, 'pour', { body: b.id, place: here.id, moisture: here.moisture })
    }
    return { brake: true }
  }
  if (a.kind === 'backUp') return { drive: -16 }
  // Going somewhere. The wheels' own reflex: stop short of anyone in my lane ahead.
  if (b.goal == null) b.goal = resolve(s, b, b.toward)
  const blocker = inMyLane(s, b).find((o) => o.distance < 30)
  if (blocker) {
    b.blockedSince ??= s.t
    const held = s.t - b.blockedSince
    if (held >= 1 && (b.blockedNews == null || s.t - b.blockedNews >= 5)) {
      b.blockedNews = s.t
      news(s, b.id, 'blocked', { by: blocker.name, coming: blocker.coming, onBridge: blocker.onBridge || (b.next != null && narrow(s, b.at, b.next)), seconds: Math.round(held), drops: blocker.drops })
    }
    return { drive: 0, gentle: true }
  }
  b.blockedSince = null
  b.blockedNews = null
  return { drive: Math.max(3, Number(a.speed) || 99) }
}
const xy = (s, cell) => { const [x, y] = centre(s, cell); return { x, y } }

/** Speed and position for one body, from its command and its route; returns the new kinematic state (not applied). */
function moved(s, b, c) {
  const loaded = b.cup?.drops > 0
  const max = loaded ? SPEED.loaded : SPEED.empty
  let { at, next, s: along, v } = b
  // Backing up (a negative drive): stop, turn round on this edge, go back to the square behind and stop there.
  const back = !c.brake && (Number(c.drive) || 0) < 0
  let reversing = false
  if (back && next != null && !b.backing && Math.abs(v) < 1) {
    ;[at, next, along] = [next, at, CELL - along]
    reversing = true
  }
  const backing = back && (b.backing || reversing)
  let want = c.brake ? 0 : Math.min(max, Math.abs(Number(c.drive) || 0))
  if (back && !backing) want = 0 // stop first, then turn round
  // Where to: the next square on the route, chosen at each square. Turning round mid-edge if the goal lies behind.
  let goalNodes = []
  if (backing) goalNodes = next != null ? [next] : []
  else if (b.goal != null) {
    if (next == null) {
      const p = path(s, at, b.goal)
      if (p?.length && want > 0) { next = p[0]; along = 0 }
      goalNodes = p ?? []
    } else {
      const fwd = next === b.goal ? [] : path(s, next, b.goal)
      const back = at === b.goal ? [] : path(s, at, b.goal)
      const costF = fwd ? CELL - along + fwd.length * CELL : Infinity
      const costB = back ? along + back.length * CELL : Infinity
      if (costB < costF) {
        if (Math.abs(v) < 1) { [at, next, along] = [next, at, CELL - along]; goalNodes = [next, ...(back ?? [])] }
        else { want = 0; goalNodes = [next] }
      } else goalNodes = fwd ? [next, ...fwd] : [next]
    }
  } else if (next != null) goalNodes = [next]
  // Arrive gently: stop at the goal (or at the end of a backing move, or a dead end).
  const stopAt = backing ? (next != null ? CELL - along : 0) : b.goal != null ? remaining(along, goalNodes) : next != null ? CELL - along : 0
  const reach = (v * v) / (2 * GENTLE)
  if (stopAt <= reach + 0.5 && want > 0) want = Math.min(want, Math.max(3, Math.sqrt(2 * GENTLE * Math.max(0, stopAt - 0.5))))
  if (next == null) want = 0
  const accel = c.gentle && !c.brake ? (want < v ? GENTLE : ACCEL) : c.brake || want < v ? BRAKE : ACCEL
  const dv = Math.max(-accel * DT, Math.min(accel * DT, want - v))
  const hard = Math.abs(dv / DT) > 80 && Math.abs(v) > 14
  v += dv
  along += v * DT
  let arrived = false
  let lane = b.lane ?? 0
  while (next != null && along >= CELL - 1e-9) {
    along -= CELL
    const was = next
    lane = narrow(s, at, was) ? 0 : LANE
    at = next
    if (backing) { next = null; along = 0; v = 0; arrived = true; break }
    const i = goalNodes.indexOf(was)
    const after = i >= 0 ? goalNodes[i + 1] : null
    if (after == null || (b.goal != null && was === b.goal)) { next = null; along = 0; v = 0; arrived = true; break }
    next = after
  }
  return { at, next, s: along, v, hard, arrived, lane, backing: backing && !arrived && next != null }
}
const remaining = (along, nodes) => (nodes.length ? CELL - along + (nodes.length - 1) * CELL : 0)

function move(s) {
  const order = Object.values(s.bodies).sort((a, b) => (a.id < b.id ? -1 : 1))
  for (const b of order) {
    const c = intend(s, b)
    const before = position(s, b)
    const n = moved(s, b, c)
    const after = position(s, { ...b, ...n, parked: n.next == null && b.parked })
    // Contact: a move that brings it closer than a foot to someone it is already near is refused.
    let blocked = null
    for (const o of order) {
      if (o === b) continue
      const p = position(s, o)
      const d1 = dist(after, p)
      if (d1 < FOOT && d1 < dist(before, p) - 1e-6) { blocked = o; break }
    }
    if (blocked) {
      const closing = Math.abs(b.v) + Math.max(0, closingSpeed(s, blocked, b))
      if (closing > 15) {
        s.ledger.bumps++
        note(s, 'bump', { bodies: [b.id, blocked.id], speed: +closing.toFixed(1) })
        spill(s, b, 'bumped')
        spill(s, blocked, 'bumped')
        news(s, b.id, 'bumped', { by: blocked.name })
        news(s, blocked.id, 'bumped', { by: b.name })
      }
      b.v = 0
      continue
    }
    if (n.hard && b.cup?.drops >= b.cup?.capacity) spill(s, b, 'braked hard')
    Object.assign(b, { at: n.at, next: n.next, s: n.s, v: n.v, backing: n.backing, lane: n.lane })
    if (n.next != null) { b.parked = false; const p = position(s, b); b.hx = p.hx; b.hy = p.hy }
    else if (b.toward === 'aside' && b.goal === b.at && b.action?.kind === 'pullOver') b.parked = true
    const a = b.action
    if (a && (a.kind === 'goTo' || a.kind === 'pullOver') && b.next == null && b.at === b.goal && (a.kind === 'goTo' || b.parked)) finish(s, b, { ok: true, at: placeAt(s, b.at)?.id ?? colRow(s, b.at).join(',') })
    else if (a?.kind === 'backUp' && b.next == null) finish(s, b, { ok: true })
  }
}
function closingSpeed(s, o, b) {
  if (o.next == null) return 0
  const p = position(s, o), q = position(s, b)
  return (o.v * (p.hx * (q.x - p.x) + p.hy * (q.y - p.y))) / Math.max(1, dist(p, q))
}

function garden(s) {
  for (const p of Object.values(s.places)) {
    if (p.kind === 'well' && s.t >= p.next) {
      p.next += WELL.refillEvery
      if (p.drops < p.capacity) { p.drops++; s.refilled++ }
    }
    if (p.kind !== 'pot') continue
    if (s.t >= p.next) {
      p.next += POT.drinkEvery
      if (p.moisture > 0) {
        p.moisture--
        s.drunk++
        p.growth++
        const stage = Math.min(POT.stages, Math.floor(p.growth / POT.perStage))
        if (stage > p.stage) { p.stage = stage; note(s, 'grow', { place: p.id, stage }) }
        if (p.growth >= POT.perStage * (POT.stages + 1)) {
          p.growth = POT.perStage * POT.stages
          s.seeds++
          s.flowerings++
          note(s, 'flower', { place: p.id, seeds: s.seeds })
          if (s.flowerings % ARRIVE_EVERY === 0) arrive(s)
        }
      }
    }
    p.dryFor = p.moisture > 0 ? 0 : p.dryFor + DT
    if (p.dryFor >= POT.wiltAfter) {
      p.dryFor = 0
      if (p.stage > 0) {
        p.stage--
        p.growth = p.stage * POT.perStage
        note(s, 'wilt', { place: p.id, stage: p.stage })
      }
    }
  }
}

/** A new machine comes out of the shed (named from a list; its mind may give it a character later). */
export function arrive(s, { id, name } = {}) {
  const n = ++s.arrived
  id ??= 'm' + n
  // the first name in the list nobody on the table has (a newcomer may have taken one of them for itself)
  const taken = new Set(Object.values(s.bodies).map((b) => b.name))
  for (let k = 0; name == null; k++) {
    const candidate = NAMES[k % NAMES.length] + (k >= NAMES.length ? ` ${Math.floor(k / NAMES.length) + 1}` : '')
    if (!taken.has(candidate)) name = candidate
  }
  const shed = s.places.shed.cell
  s.bodies[id] = carrier(id, name, shed, null, 0)
  note(s, 'arrive', { body: id, name })
  news(s, id, 'born', {})
  return id
}

/** Advance the world one step: the garden, every machine's action, sounds arriving, and who sees whom. */
export function step(s) {
  garden(s)
  for (const b of Object.values(s.bodies)) b.cooldown = Math.max(0, b.cooldown - DT)
  move(s)
  for (const b of Object.values(s.bodies)) {
    const busy = b.action && (b.action.kind === 'fill' || b.action.kind === 'pour')
    if (Math.abs(b.v) < 1 && !busy) s.ledger.waiting[b.id] = (s.ledger.waiting[b.id] ?? 0) + DT
  }
  for (const p of s.pending.filter((p) => p.at <= s.t)) {
    ;(s.heard[p.to] ??= []).unshift({ ...p.entry, at: p.at })
    note(s, 'heard', { body: p.to, pattern: p.entry.pattern, from: p.entry.from, signal: p.entry.signal })
    news(s, p.to, 'heard', { pattern: p.entry.pattern, from: p.entry.from ? s.bodies[p.entry.from]?.name ?? null : null })
  }
  s.pending = s.pending.filter((p) => p.at > s.t)
  for (const id of Object.keys(s.heard)) s.heard[id] = s.heard[id].filter((h) => s.t - h.at <= 5)
  // Someone comes into sight.
  if (s.tick % 6 === 0) for (const b of Object.values(s.bodies)) {
    const me = position(s, b)
    const now = Object.values(s.bodies).filter((o) => o.id !== b.id && dist(position(s, o), me) <= SIGHT).map((o) => o.id)
    for (const id of now) if (!(b.sees ?? []).includes(id)) {
      const o = inMyLane(s, b).find((x) => x.id === id)
      news(s, b.id, 'see', { name: s.bodies[id].name, inMyLane: !!o, coming: o?.coming ?? false, drops: s.bodies[id].cup?.drops ?? null })
    }
    b.sees = now
  }
  s.tick++
  s.t = +(s.tick * DT).toFixed(6)
}

// ------------------------------------------------------------------ perception
/** Points along a body's lane ahead on its route, for SIGHT mm. */
function lanePoints(s, b) {
  const lane = []
  const nodes = route(s, b).slice()
  let at = b.at, along = b.next != null ? b.s : 0
  let next = b.next ?? nodes.shift() ?? null
  if (b.next != null && nodes[0] === b.next) nodes.shift()
  for (let ahead = 4; ahead <= SIGHT && next != null; ahead += 4) {
    along += 4
    if (along >= CELL) {
      along -= CELL
      at = next
      next = nodes.shift() ?? null
      if (next == null) { lane.push({ ...position(s, { at, next: null, s: 0, lane: narrow(s, b.at, at) ? 0 : LANE, hx: b.hx, hy: b.hy }), ahead }); break }
    }
    lane.push({ ...position(s, { at, next, s: along }), ahead })
  }
  return lane
}
/** The machines a body can see, nearest first, and whether each is in its lane ahead. */
function others(s, b, me = position(s, b)) {
  const lane = lanePoints(s, b)
  return Object.values(s.bodies)
    .filter((o) => o.id !== b.id)
    .map((o) => ({ o, p: position(s, o) }))
    .filter(({ p }) => dist(p, me) <= SIGHT)
    .sort((x, y) => dist(x.p, me) - dist(y.p, me))
    .map(({ o, p }) => {
      const hit = lane.find((q) => dist(q, p) < FOOT + 2)
      const toward = o.next != null && o.v > 0.5 && p.hx * (me.x - p.x) + p.hy * (me.y - p.y) > 0
      return {
        id: o.id, name: o.name, distance: Math.round(hit ? hit.ahead : dist(p, me)), inMyLane: !!hit, coming: !!toward,
        speed: +o.v.toFixed(1), drops: o.cup ? o.cup.drops : null, onBridge: o.next != null && narrow(s, o.at, o.next),
      }
    })
}
const inMyLane = (s, b) => others(s, b).filter((o) => o.inMyLane)

/** What one body perceives now: what its program gets from me.look(). */
export function sense(s, id) {
  const b = s.bodies[id]
  const me = position(s, b)
  const way = route(s, b)
  const from = b.next ?? b.at
  const d = distances(s, from)
  const toNode = (cell) => (d[cell] === undefined ? null : Math.round((b.next != null ? CELL - b.s : 0) + d[cell] * CELL))
  const seen = others(s, b, me)
  const ahead = way.slice(0, 4).map((cell) => ({
    distance: toNode(cell) ?? 0,
    kind: cellKind(s, cell),
    others: Object.values(s.bodies).filter((o) => o.id !== id && (o.at === cell || o.next === cell)).map((o) => o.name),
  }))
  const here = b.next == null ? placeAt(s, b.at) : null
  const places = (kind) => Object.values(s.places).filter((p) => p.kind === kind && d[p.cell] !== undefined).map((p) => ({ p, distance: toNode(p.cell) }))
    .sort((x, y) => x.distance - y.distance)
  const side = aside(s, b)
  return {
    now: +s.t.toFixed(2), speed: +b.v.toFixed(1), drops: b.cup?.drops ?? 0, capacity: b.cup?.capacity ?? 0,
    at: here ? { id: here.id, kind: here.kind } : null, doing: b.action?.kind ?? null, toward: b.action ? b.toward : null, onBridge: b.next != null && narrow(s, b.at, b.next),
    ahead, seen,
    wells: places('well').map(({ p, distance }) => ({ id: p.id, distance, drops: p.drops })),
    pots: places('pot').map(({ p, distance }) => ({ id: p.id, distance, moisture: p.moisture, capacity: POT.capacity, stage: p.stage })),
    aside: side ? { id: colRow(s, side.cell).join(','), distance: side.distance } : null,
    heard: (s.heard[id] ?? []).map((h) => ({ pattern: h.pattern, from: h.from, age: +(s.t - h.at).toFixed(2) })),
  }
}

// ------------------------------------------------------------------ exact invariants
export const total = (s) =>
  Object.values(s.places).reduce((n, p) => n + (p.kind === 'well' ? p.drops : p.kind === 'pot' ? p.moisture : 0), 0) +
  s.floor + s.drunk + Object.values(s.bodies).reduce((n, b) => n + (b.cup?.drops ?? 0), 0)

/** Water is conserved (counting refills and removals) and nobody overlaps. */
export function check(s, initialWater) {
  const problems = []
  if (total(s) !== initialWater + s.refilled) problems.push(`water: ${total(s)} != ${initialWater} + ${s.refilled} refills`)
  const bodies = Object.values(s.bodies)
  for (const a of bodies)
    for (const b of bodies)
      if (a.id < b.id && dist(position(s, a), position(s, b)) < FOOT - 0.5 && !(a.next == null && b.next == null && a.at === b.at && a.at === s.places.shed.cell))
        problems.push(`${a.id} overlaps ${b.id}`)
  return problems
}
