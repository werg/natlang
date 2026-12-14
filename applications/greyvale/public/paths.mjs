import { height, sites, position } from './valley.mjs'
export const point = (a) => {
  const p = position(a)
  return { x: p.x * 5, z: p.y * 4 }
}
export const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
export const centers = Object.fromEntries(
  Object.entries(sites).map(([id, [name, x, y]]) => [id, { name, id, x: x * 5, z: y * 4 }]),
)
export const river = (z) => 255 + 18 * Math.sin((z - 188) * 0.028)
export const ground = (x, z) => height(x / 5, z / 4)
export const lights = ['keep', 'west', 'mill'].map((id, i) => ({
  id: 'light-' + id,
  at: id,
  kind: 'light',
  name: ['Ember of Dawn', 'Ember of Leaves', 'Ember of Rain'][i],
  x: centers[id].x - 2,
  z: centers[id].z + 2,
}))
export function landmarks(fixtures) {
  const count = {}
  return fixtures.map((o) => {
    const c = centers[o.at],
      i = count[o.at] ?? 0
    count[o.at] = i + 1
    const x = c.x + (i % 2 ? 1 : -1) * (9 + Math.floor(i / 4) * 9),
      z = c.z + (i % 4 < 2 ? -6 : 11)
    return { id: o.id, name: o.name, kind: o.kind, at: o.at, x, z: z + 3.6, building: !!o.building }
  })
}
export function clear(p, buildings) {
  if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) return false
  if (p.x < 12 || p.z < 12 || p.x > 488 || p.z > 388) return false
  if (Math.abs(p.x - river(p.z)) < 6 && Math.abs(p.z - 188) > 3) return false
  return !buildings.some((b) => b.building && Math.abs(p.x - b.x) < 3.4 && Math.abs(p.z - b.z + 3.6) < 3.3)
}
// A straight leg is checked at the same quarter-metre resolution as manual movement.
function openLeg(a, b, buildings) {
  const steps = Math.ceil(gap(a, b) * 4)
  for (let i = 1; i <= steps; i++) {
    const t = i / steps
    if (!clear({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }, buildings)) return false
  }
  return true
}
export function distanceAlong(start, points) {
  let length = 0
  for (const p of points) {
    length += gap(start, p)
    start = p
  }
  return length
}
// A* on the walkable grid. Pull the path taut so a detour doesn't make the walker
// alternate between two headings on every step. Keep the centre of the crossing.
export function route(start, target, buildings) {
  if (!clear(target, buildings)) throw Error('Choose open ground or a doorway.')
  if (!Number.isFinite(start.x) || !Number.isFinite(start.z)) throw Error('Choose a valid starting point.')
  if (openLeg(start, target, buildings)) return [target]
  const key = (p) => Math.round(p.z) * 500 + Math.round(p.x)
  const first = { x: start.x, z: start.z, cost: 0 }
  const best = new Map([[key(first), first]])
  const frontier = [first]
  const directions = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ]
  while (frontier.length) {
    const p = frontier.pop()
    if (best.get(key(p)) !== p) continue
    if (gap(p, target) < 1.5 && openLeg(p, target, buildings)) {
      const raw = [target]
      for (let q = p; q !== first; q = q.parent) raw.push({ x: q.x, z: q.z })
      const result = []
      let from = start
      for (let i = raw.length - 1; i >= 0;) {
        let j = i
        while (j > 0 && Math.abs(raw[j].x - 255) > 0.5 && openLeg(from, raw[j - 1], buildings)) j--
        from = raw[j]
        result.push(from)
        i = j - 1
      }
      return result
    }
    for (const [x, z] of directions) {
      const q = { x: Math.round(p.x) + x, z: Math.round(p.z) + z }
      const cost = p.cost + gap(p, q)
      if ((best.get(key(q))?.cost ?? Infinity) <= cost || !openLeg(p, q, buildings)) continue
      const dx = Math.abs(q.x - target.x),
        dz = Math.abs(q.z - target.z)
      const priority = cost + Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz)
      const node = { ...q, cost, priority, parent: p }
      best.set(key(q), node)
      let lo = 0,
        hi = frontier.length
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (frontier[mid].priority > priority) lo = mid + 1
        else hi = mid
      }
      frontier.splice(lo, 0, node)
    }
  }
  throw Error('There is no open path to that spot.')
}

// District membership and being in a settlement are separate observations.
export const present = (a, at = a.at) => a.at === at && gap(point(a), centers[at]) <= 14
export const reachable = (a, door) => (a.inside ? a.inside === door.id : gap(point(a), door) < 3.6)
export function anchor(a, at, buildings) {
  const destination = point({ id: a.id, at })
  return clear(destination, buildings) ? destination : centers[at]
}

// The paths are public. A traveller must reach the stones to see what was left there.
export const shrines = [
  {
    id: 'witness',
    name: 'The Listening Arch',
    x: 142,
    z: 165,
    notice: 'One tongue can set a hundred bells ringing. Count the tongues.',
  },
  {
    id: 'grace',
    name: 'Hearth of Gold',
    x: 158,
    z: 300,
    notice: 'Here a stranger broke the last loaf in two.',
  },
  {
    id: 'dispatch',
    name: 'The Ink Well',
    x: 323,
    z: 105,
    notice: 'A traveller spent her last winter carrying the valley home on paper.',
  },
].map((o) => ({ ...o, kind: 'shrine', verbs: ['inspect'] }))
