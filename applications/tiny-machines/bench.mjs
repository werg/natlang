// The workbench: one exact world. Positions are millimetres along one road (left bank, ruler, right bank),
// time is game seconds, and a step applies the bodies' current commands at a fixed 30 Hz. Everything that
// happens is an event in the journal; the service and transfer ledgers are exact counts. Nothing here knows
// what a signal, a mark or a lesson means.

export const DT = 1 / 30
export const ROAD = { from: -70, to: 310 }
export const RULER = { from: 0, to: 240 }
const SOUND_SPEED = 400 // mm/s: slow enough that a click visibly travels
const HEARING = 350 // mm: loudness falls to nothing here
export const SIGHT = 150
const REACH = 12
const PULSE = { '.': 0.15, '-': 0.45 }
const GAP = 0.15

export function rng(state) {
  state.rng = (state.rng + 0x6d2b79f5) >>> 0
  let t = state.rng
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const carrier = (id, name, x, drops, extra = {}) => ({
  id, name, kind: 'carrier', x, v: 0, width: 18, cup: { drops, capacity: 6 }, lane: null, pulled: false,
  holding: null, marks: [], face: 1, hearing: 1, cooldown: 0, timer: 0, ...extra,
})

/** The Gate A bench of the spec's §17 tuning sheet. */
export function fresh(seed = 1) {
  const state = {
    seed, rng: seed >>> 0, t: 0, tick: 0,
    well: { x: -45, drops: 20, capacity: 30, every: 5, next: 5, refilled: 0 },
    bed: { x: 285, moisture: 6, band: [4, 16], every: 20, next: 20, flooded: 0, dry: 0, drained: 0 },
    notch: null,
    wick: null,
    bodies: {
      pip: carrier('pip', 'Pip', -30, 6, { face: 1 }),
      nacre: carrier('nacre', 'Nacre', 265, 0, { face: -1 }),
      hand: { id: 'hand', name: 'First Hand', kind: 'hand', x: -62, v: 0, width: 12, cup: null, lane: null, pulled: false,
        holding: null, marks: [], face: 1, hearing: 1, cooldown: 0, timer: 0 },
    },
    arrivals: [{ at: 90, body: carrier('tack', 'Tack', 308, 0, { face: -1, hearing: 0.5 }) }],
    objects: {
      silk: { id: 'silk', name: 'red silk', x: -58, heldBy: null, tiedTo: null },
      ring: { id: 'ring', name: 'brass ring', x: -52, heldBy: null, tiedTo: null },
      scraps: { id: 'scraps', name: 'three wood scraps', x: 298, heldBy: null, tiedTo: null },
      thread: { id: 'thread', name: 'spool of thread', x: 304, heldBy: null, tiedTo: null },
    },
    commands: {},
    signals: [],
    pending: [],
    heard: {},
    asks: [],
    memory: {},
    controllerState: {},
    editions: {},
    lessons: [],
    floor: 0,
    ledger: { delivered: 0, byWick: 0, spilled: [], waiting: {}, waitingBy: { 'left bank': 0, ruler: 0, 'right bank': 0 }, bumps: 0 },
    events: [],
    serial: 0,
  }
  return state
}

const note = (s, kind, data) => {
  const e = { n: ++s.serial, t: +s.t.toFixed(3), kind, ...data }
  s.events.push(e)
  return e
}
export const zone = (s, b) =>
  b.kind === 'hand' ? 'beside the road' : b.x < RULER.from ? 'left bank' : b.x > RULER.to ? 'right bank' : b.pulled ? 'notch' : 'ruler'
const onRuler = (b) => b.x >= RULER.from - b.width / 2 && b.x <= RULER.to + b.width / 2
const total = (s) =>
  s.well.drops + s.bed.moisture + s.bed.drained + s.floor + Object.values(s.bodies).reduce((n, b) => n + (b.cup?.drops ?? 0), 0)

function spill(s, b, why) {
  if (!b.cup?.drops || b.cooldown > 0) return
  b.cup.drops--
  b.cooldown = 1
  const onBed = Math.abs(b.x - s.bed.x) < 15
  if (onBed) s.bed.moisture++
  else s.floor++
  s.ledger.spilled.push({ body: b.id, x: +b.x.toFixed(1), t: +s.t.toFixed(2), onBed, why })
  note(s, 'spill', { body: b.id, x: +b.x.toFixed(1), onBed, why })
}

/** Refused: an effect the world does not apply, with its reason. */
function refuse(s, b, what, reason) {
  note(s, 'refused', { body: b.id, what, reason })
}

function emit(s, b, pattern, kind) {
  if (typeof pattern !== 'string' || !/^[.-]{1,6}$/.test(pattern))
    return refuse(s, b, 'signal', 'A signal is one to six pulses written "." (short) and "-" (long).')
  if (s.signals.some((g) => g.from === b.id && g.until > s.t)) return refuse(s, b, 'signal', 'Still signalling.')
  let at = 0
  const pulses = [...pattern].map((c) => {
    const p = { start: at, dur: PULSE[c], c }
    at += PULSE[c] + GAP
    return p
  })
  const id = 'g' + (s.signals.length + 1)
  const g = { id, from: b.id, kind, pattern, x: b.x, face: b.face, t0: s.t, until: s.t + at, pulses, listeners: {} }
  for (const l of Object.values(s.bodies)) {
    if (l.id === b.id) continue
    const d = Math.abs(l.x - b.x)
    const arrivals = []
    if (kind === 'light') {
      const visible = d < SIGHT * 1.4 && Math.sign(l.x - b.x || 1) === b.face
      for (const p of pulses) arrivals.push({ at: s.t + p.start, dur: p.dur, lost: !visible })
    } else {
      const loud = 1 - d / HEARING
      const noise =
        Object.values(s.bodies).filter((o) => o.id !== l.id && Math.abs(o.x - l.x) < 40).reduce((n, o) => n + (0.3 * Math.abs(o.v)) / 24, 0) +
        (0.3 * Math.abs(l.v)) / 24
      const pLost = loud <= 0 ? 1 : Math.min(0.95, Math.max(0, noise * l.hearing - loud + 0.6))
      for (const p of pulses) arrivals.push({ at: s.t + d / SOUND_SPEED + p.start, dur: p.dur, lost: rng(s) < pLost })
    }
    const kept = arrivals.filter((a) => !a.lost)
    const recognized = kept.map((a) => (a.dur > 0.3 ? '-' : '.')).join('')
    const seen = d <= SIGHT
    g.listeners[l.id] = { arrivals, recognized }
    if (recognized)
      s.pending.push({ to: l.id, at: kept.at(-1).at + kept.at(-1).dur, entry: { pattern: recognized, kind, from: seen ? b.id : null, signal: id } })
  }
  s.signals.push(g)
  note(s, 'signal', { body: b.id, pattern, by: kind, signal: id })
}

function objectNamed(s, b, name) {
  return Object.values(s.objects).find((o) => o.name === name && !o.heldBy && !o.tiedTo && Math.abs(o.x - b.x) <= REACH)
}

/** Apply one command to one body for this step (called by step). */
function act(s, b, c) {
  const loaded = b.cup?.drops > 0
  const max = b.kind === 'hand' ? 30 : loaded ? 18 : 24
  if (b.pulled && !(b.x >= s.notch.from && b.x <= s.notch.to)) b.pulled = false
  if (c.pullIn) {
    if (s.notch && b.x >= s.notch.from && b.x <= s.notch.to && !b.pulled) {
      b.pulled = true
      note(s, 'pull-in', { body: b.id })
    } else if (!b.pulled) refuse(s, b, 'pullIn', s.notch ? 'Not beside the notch.' : 'There is no notch to pull into.')
  }
  const target = c.brake ? 0 : Math.max(-max, Math.min(max, Number(c.drive) || 0))
  const accel = c.brake ? 150 : 60
  const dv = Math.max(-accel * DT, Math.min(accel * DT, target - b.v))
  if (loaded && Math.abs(dv / DT) > 80 && Math.abs(b.v) > 14) spill(s, b, 'braked hard')
  b.v += dv
  if (Math.abs(b.v) > 0.5) b.face = Math.sign(b.v)
  else if (target) b.face = Math.sign(target)
  // A pulled-in body may move only within the notch.
  const next = b.x + b.v * DT
  b.x = Math.max(ROAD.from, Math.min(ROAD.to, b.pulled ? Math.max(s.notch.from, Math.min(s.notch.to, next)) : next))
  if (b.x === ROAD.from || b.x === ROAD.to) b.v = 0
  const still = Math.abs(b.v) < 1
  if (b.cup && still && c.fill && Math.abs(b.x - s.well.x) < 8) {
    if ((b.timer += DT) >= 0.5 && b.cup.drops < b.cup.capacity && s.well.drops > 0) {
      b.timer = 0
      s.well.drops--
      b.cup.drops++
      note(s, 'fill', { body: b.id, drops: b.cup.drops })
    }
  } else if (b.cup && still && c.pour && Math.abs(b.x - s.bed.x) < 8) {
    if ((b.timer += DT) >= 0.5 && b.cup.drops > 0) {
      b.timer = 0
      b.cup.drops--
      s.bed.moisture++
      s.ledger.delivered++
      note(s, 'pour', { body: b.id, moisture: s.bed.moisture })
    }
  } else b.timer = 0
  if (c.take) {
    const o = objectNamed(s, b, c.take)
    if (!o) refuse(s, b, 'take', `No ${c.take} within reach.`)
    else if (b.holding) refuse(s, b, 'take', 'Already holding something.')
    else {
      o.heldBy = b.id
      b.holding = o.id
      note(s, 'take', { body: b.id, object: o.id })
    }
  }
  if (c.putDown && b.holding) {
    const o = s.objects[b.holding]
    o.heldBy = null
    o.x = b.x
    b.holding = null
    note(s, 'put-down', { body: b.id, object: o.id })
  }
  if (c.signal) emit(s, b, c.signal, c.by === 'light' ? 'light' : 'sound')
  if (c.ask && b.kind !== 'hand' && !s.asks.some((a) => a.body === b.id && a.question === c.ask))
    s.asks.push({ body: b.id, question: c.ask, t: s.t, sense: sense(s, b.id) })
}

// The ruler is one lane (0) with the notch beside it (2); the banks are wide turning areas where bodies pass
// freely (no lane). The First Hand drives in the gutter beside the road and never blocks it.
function lanes(s, b) {
  if (b.kind === 'hand') return null
  if (b.pulled) return 2
  return onRuler(b) ? 0 : null
}

function contacts(s) {
  const bodies = Object.values(s.bodies)
  for (const b of bodies) b.lane = lanes(s, b)
  for (const lane of [0, 2]) {
    const row = bodies.filter((b) => b.lane === lane).sort((a, b) => a.x - b.x)
    for (let i = 0; i + 1 < row.length; i++) {
      const [a, b] = [row[i], row[i + 1]]
      const overlap = (a.width + b.width) / 2 - (b.x - a.x)
      if (overlap <= 0) continue
      const closing = a.v - b.v
      a.x -= overlap / 2
      b.x += overlap / 2
      if (closing > 15) {
        s.ledger.bumps++
        note(s, 'bump', { bodies: [a.id, b.id], speed: +closing.toFixed(1) })
        spill(s, a, 'bumped')
        spill(s, b, 'bumped')
      }
      a.v = Math.min(a.v, 0)
      b.v = Math.max(b.v, 0)
    }
  }
}

/** Advance the world one step with the bodies' current commands. */
export function step(s) {
  for (const a of s.arrivals.filter((a) => a.at <= s.t && !s.bodies[a.body.id])) {
    s.bodies[a.body.id] = structuredClone(a.body)
    note(s, 'arrive', { body: a.body.id })
  }
  if (s.t >= s.well.next) {
    s.well.next += s.well.every
    if (s.well.drops < s.well.capacity) {
      s.well.drops++
      s.well.refilled++
    }
  }
  if (s.t >= s.bed.next) {
    s.bed.next += s.bed.every
    if (s.bed.moisture > 0) {
      s.bed.moisture--
      s.bed.drained++
      note(s, 'drain', { moisture: s.bed.moisture })
    }
  }
  if (s.wick && s.t >= s.wick.next) {
    s.wick.next += s.wick.every
    if (s.well.drops > 0) {
      s.well.drops--
      s.bed.moisture++
      s.ledger.delivered++
      s.ledger.byWick++
      note(s, 'wick', { moisture: s.bed.moisture })
    }
  }
  if (s.bed.moisture > s.bed.band[1]) s.bed.flooded += DT
  if (s.bed.moisture < s.bed.band[0]) s.bed.dry += DT
  for (const b of Object.values(s.bodies)) {
    b.cooldown = Math.max(0, b.cooldown - DT)
    act(s, b, s.commands[b.id] ?? {})
    if (s.commands[b.id]) for (const k of ['signal', 'take', 'putDown', 'ask', 'pullIn']) delete s.commands[b.id][k]
  }
  contacts(s)
  for (const b of Object.values(s.bodies)) {
    const c = s.commands[b.id] ?? {}
    const busy = (c.fill && Math.abs(b.x - s.well.x) < 8) || (c.pour && Math.abs(b.x - s.bed.x) < 8)
    if (b.kind === 'carrier' && Math.abs(b.v) < 1 && !busy) {
      s.ledger.waiting[b.id] = (s.ledger.waiting[b.id] ?? 0) + DT
      const z = zone(s, b) === 'notch' ? 'ruler' : zone(s, b)
      s.ledger.waitingBy[z] += DT
    }
  }
  for (const p of s.pending.filter((p) => p.at <= s.t)) {
    ;(s.heard[p.to] ??= []).unshift({ ...p.entry, at: p.at })
    note(s, 'heard', { body: p.to, pattern: p.entry.pattern, from: p.entry.from, signal: p.entry.signal })
  }
  s.pending = s.pending.filter((p) => p.at > s.t)
  for (const id of Object.keys(s.heard)) s.heard[id] = s.heard[id].filter((h) => s.t - h.at <= 5)
  s.tick++
  s.t = +(s.tick * DT).toFixed(6)
}

/** What one body perceives now: the controller's ctx.sense. */
export function sense(s, id) {
  const b = s.bodies[id]
  const seen = Object.values(s.bodies)
    .filter((o) => o.id !== id && Math.abs(o.x - b.x) <= SIGHT)
    .sort((a, c) => Math.abs(a.x - b.x) - Math.abs(c.x - b.x))
    .map((o) => ({
      id: o.id, name: o.name, dx: +(o.x - b.x).toFixed(1), speed: +o.v.toFixed(1), drops: o.cup ? o.cup.drops : null,
      marks: [...o.marks], holding: o.holding ? s.objects[o.holding].name : null, on: zone(s, o),
    }))
  return {
    now: +s.t.toFixed(2), x: +b.x.toFixed(1), speed: +b.v.toFixed(1), on: zone(s, b),
    drops: b.cup?.drops ?? 0, capacity: b.cup?.capacity ?? 0, holding: b.holding ? s.objects[b.holding].name : null,
    marks: [...b.marks], well: +(s.well.x - b.x).toFixed(1), bed: +(s.bed.x - b.x).toFixed(1),
    ruler: { ...RULER }, notch: s.notch ? { ...s.notch } : null, seen,
    heard: (s.heard[id] ?? []).map((h) => ({ pattern: h.pattern, kind: h.kind, from: h.from, age: +(s.t - h.at).toFixed(2) })),
    reach: Object.values(s.objects).filter((o) => !o.heldBy && !o.tiedTo && Math.abs(o.x - b.x) <= REACH).map((o) => o.name),
  }
}

// --- the First Hand's own actions: the player builds and ties with hands, not through a controller ---------
export function tie(s, objectId, targetId) {
  const hand = s.bodies.hand, o = s.objects[objectId], t = s.bodies[targetId]
  if (!o || o.heldBy !== 'hand') return refuse(s, hand, 'tie', 'Hold the thing you want to tie on.')
  if (!t || Math.abs(t.x - hand.x) > REACH + t.width / 2) return refuse(s, hand, 'tie', 'Drive up to the one you want to tie it to.')
  o.heldBy = null
  o.tiedTo = t.id
  hand.holding = null
  t.marks.push(o.name)
  note(s, 'tie', { object: o.id, to: t.id })
}
export function build(s, what) {
  const hand = s.bodies.hand
  const held = hand.holding && s.objects[hand.holding]
  if (what === 'notch') {
    if (held?.id !== 'scraps') return refuse(s, hand, 'build', 'A notch needs the three wood scraps in hand.')
    if (hand.x < RULER.from + 30 || hand.x > RULER.to - 30) return refuse(s, hand, 'build', 'Build the notch along the ruler, away from its ends.')
    s.notch = { from: +(hand.x - 15).toFixed(1), to: +(hand.x + 15).toFixed(1) }
  } else if (what === 'wick') {
    if (held?.id !== 'thread') return refuse(s, hand, 'build', 'A wick needs the spool of thread in hand.')
    s.wick = { every: 8, next: s.t + 8 }
  } else return refuse(s, hand, 'build', 'You can build a notch or a wick.')
  delete s.objects[held.id]
  hand.holding = null
  note(s, 'build', { what, at: +hand.x.toFixed(1) })
}

/** Exact invariants: water is conserved and nobody overlaps on a single lane. */
export function check(s, initialWater) {
  const problems = []
  if (total(s) !== initialWater + s.well.refilled) problems.push(`water: ${total(s)} != ${initialWater} + ${s.well.refilled} refills`)
  const bodies = Object.values(s.bodies).filter((b) => b.kind !== 'hand')
  for (const a of bodies)
    for (const b of bodies)
      if (a.id < b.id && a.lane !== null && a.lane === b.lane && Math.abs(a.x - b.x) < (a.width + b.width) / 2 - 0.01)
        problems.push(`${a.id} overlaps ${b.id}`)
  return problems
}
export { total }
