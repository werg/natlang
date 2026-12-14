import { cast, queue } from './actors.mjs'
import { centers, anchor, present, point, gap, landmarks, route, clear, ground } from './public/paths.mjs'
import { sight } from './public/valley.mjs'
const check = (v, m) => {
  if (!v) throw Error(m)
}
export function move(s, a, dx, dz, buildings) {
  const p = point(a),
    q = { ...p }
  if (clear({ ...p, x: p.x + dx }, buildings)) q.x += dx
  if (clear({ ...q, z: p.z + dz }, buildings)) q.z += dz
  const dist = gap(p, q)
  if (dist < 0.0001) return false
  if (a === s.player) s.journey.hasWalked = true
  if (a.visit === undefined && present(a)) a.visit = a.at
  a.place = { x: q.x / 5, y: q.z / 4 }
  a.heading = Math.atan2(q.x - p.x, q.z - p.z)
  const nearest = Object.values(centers).sort((a, b) => gap(a, q) - gap(b, q))[0]
  if (a.at !== nearest.id) {
    a.previous = a.at
    a.at = nearest.id
  }
  if (present(a) && a.visit !== a.at) {
    a.visit = a.at
    queue(s, a, 'onArrival', { at: a.at })
  }
  if (!present(a)) delete a.visit
  a.exertion = (a.exertion ?? 0) + dist + Math.max(0, ground(q.x, q.z) - ground(p.x, p.z)) * 3
  if (a.exertion >= 50) {
    a.fatigue = Math.min(10, a.fatigue + 1)
    a.exertion -= 50
  }
  return true
}
export function travel(s, a, goal, budget, buildings) {
  const p = point(a)
  if (gap(p, goal) < 0.65) return true
  if (!a.walk?.length || gap(a.walk.at(-1), goal) > 0.6) a.walk = route(p, goal, buildings)
  for (const target of [...a.walk]) {
    const from = point(a),
      d = gap(from, target)
    if (d < 0.02) {
      a.walk.shift()
      continue
    }
    const part = Math.min(d, budget)
    check(
      move(s, a, ((target.x - from.x) * part) / d, ((target.z - from.z) * part) / d, buildings),
      'The way is blocked.',
    )
    if (part < d) break
    a.walk.shift()
    budget -= part
    if (budget <= 0.01) break
  }
  return gap(point(a), goal) < 0.65
}
export function start(a, m = null) {
  delete a.walk
  delete a.ended
  a.motion = m?.fixture
    ? { fixture: m.fixture }
    : m?.person
      ? { person: m.person, distance: m.distance, lost: m.lost, once: m.once }
      : m
        ? { sites: [...m.sites], index: 0, road: m.road }
        : null
}
export function active(a) {
  return a.motion && !a.motion.idle
}
export function walk(s, seconds, companionsOnly = false) {
  if (!seconds) return
  const people = cast(s),
    buildings = landmarks(s.fixtures)
  const steps = Math.ceil(seconds / 0.1)
  for (let i = 0; i < steps; i++) stride(s, seconds / steps, people, buildings, companionsOnly)
}
function stride(s, seconds, people, buildings, companionsOnly) {
  const before = new Map(people.map((a) => [a.id, { ...a }]))
  for (const a of people) {
    const m = a.motion
    if (!m || (companionsOnly && m.person !== s.player.id) || a.inside || a.training) continue
    const other = before.get(m.person)
    const seen = other && !other.inside && sight(before.get(a.id), other, s.t, s.weather)
    if (seen) m.last = point(other)
    const goal = m.person
      ? m.last
      : m.fixture
        ? buildings.find((b) => b.id === m.fixture)
        : anchor(a, m.sites[m.index], buildings)
    function end(name) {
      start(a)
      a.ended = { name }
      queue(s, a, name, { person: m.person, at: a.at })
    }
    if (!goal || (m.person && !seen && m.lost === 'stop')) {
      end('onLostContact')
      continue
    }
    const distance = gap(point(a), goal)
    m.idle = !!seen && distance <= m.distance + (m.idle && !m.once ? 0.38 : 0.02)
    if (m.idle) {
      m.speed = 0
      if (m.once) end('onArrive')
      continue
    }
    try {
      const remaining = distance - (seen ? m.distance : 0)
      const desired = Math.min(a.fatigue >= 8 ? 3 : 6, Math.sqrt(2 * 12 * remaining))
      const prior = m.speed ?? 0
      m.speed = prior + Math.max(-12 * seconds, Math.min(12 * seconds, desired - prior))
      const budget = Math.min(remaining, ((prior + m.speed) * seconds) / 2)
      if (travel(s, a, goal, budget, buildings)) {
        if (m.person) {
          if (!seen) end('onLostContact')
          else if (m.once) end('onArrive')
        } else if (m.fixture || ++m.index === m.sites.length) end('onArrive')
        else delete a.walk
      }
    } catch {
      end('onBlocked')
    }
  }
}
