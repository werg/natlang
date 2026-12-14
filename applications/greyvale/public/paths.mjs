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
  if (p.x < 12 || p.z < 12 || p.x > 488 || p.z > 388) return false
  if (Math.abs(p.x - river(p.z)) < 6 && Math.abs(p.z - 188) > 3) return false
  return !buildings.some((b) => b.building && Math.abs(p.x - b.x) < 3.4 && Math.abs(p.z - b.z + 3.6) < 3.3)
}
// A route is a sequence of walkable metre cells. The final interaction still needs a fresh grant.
export function route(start, target, buildings) {
  if (!clear(target, buildings)) throw Error('Choose open ground or a doorway.')
  const points = [start]
  const hops = Math.ceil(gap(start, target) * 2)
  let direct = true
  for (let i = 1; i <= hops; i++)
    if (
      !clear(
        { x: start.x + ((target.x - start.x) * i) / hops, z: start.z + ((target.z - start.z) * i) / hops },
        buildings,
      )
    ) {
      direct = false
      break
    }
  if (direct) return [target]
  const key = (p) => Math.round(p.z) * 500 + Math.round(p.x)
  const parent = new Map([[key(start), null]])
  for (const p of points) {
    if (gap(p, target) < 1.4) {
      const result = [target]
      for (let r = p; r !== start; r = parent.get(key(r))) result.push(r)
      return result.reverse()
    }
    for (const [x, z] of [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ]) {
      const q = { x: Math.round(p.x) + x, z: Math.round(p.z) + z }
      if (parent.has(key(q)) || !clear(q, buildings)) continue
      parent.set(key(q), p)
      points.push(q)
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
