import { cast } from './actors.mjs'
import { centers, point, gap, landmarks, route, clear, ground } from './public/paths.mjs'
import { sight } from './public/valley.mjs'
import { queue } from './life.mjs'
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
  a.place = { x: q.x / 5, y: q.z / 4 }
  a.heading = Math.atan2(q.x - p.x, q.z - p.z)
  const nearest = Object.values(centers).sort((a, b) => gap(a, q) - gap(b, q))[0]
  if (a.at !== nearest.id) {
    a.previous = a.at
    a.at = nearest.id
    queue(s, a, 'onArrival', { at: a.at })
  }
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
  a.motion = m?.person
    ? { person: m.person, distance: m.distance, lost: m.lost }
    : m
      ? { sites: [...m.sites], index: 0 }
      : null
}
export function active(a) {
  return a.motion && !a.motion.idle
}
export function walk(s, seconds) {
  if (!seconds) return
  const people = cast(s)
  const buildings = landmarks(s.fixtures)
  const before = new Map(people.map((a) => [a.id, { ...a }]))
  for (const a of people) {
    const m = a.motion
    if (!m || a.inside || a.training) continue
    const other = before.get(m.person)
    const seen = other && !other.inside && sight(before.get(a.id), other, s.t, s.weather)
    if (seen) m.last = point(other)
    const goal = m.person ? m.last : centers[m.sites[m.index]]
    function end(name) {
      start(a)
      queue(s, a, name, { person: m.person, at: a.at })
    }
    if (!goal || (m.person && !seen && m.lost === 'stop')) {
      end('onLostContact')
      continue
    }
    const distance = gap(point(a), goal)
    m.idle = !!seen && distance <= m.distance + 0.02
    if (m.idle) continue
    try {
      const budget = Math.min(seconds * (a.fatigue >= 8 ? 3 : 6), distance - (seen ? m.distance : 0))
      if (travel(s, a, goal, budget, buildings)) {
        if (m.person) {
          if (!seen) end('onLostContact')
        } else if (++m.index === m.sites.length) end('onArrive')
        else delete a.walk
      }
    } catch {
      end('onBlocked')
    }
  }
}
