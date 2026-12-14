import { centers, clear, point, shrines } from './public/paths.mjs'

export function waymark(s, step) {
  const j = s.journey
  const pins = (j.waymarks ??= [])
  if (step.op === 'forget') {
    const i = pins.findIndex((p) => p.id === step.id)
    if (i < 0) throw Error('Choose a place on your map.')
    return 'Erased ' + pins.splice(i, 1)[0].name + ' from your map.'
  }
  if (s.player.inside) throw Error('Step outdoors to mark a place.')
  const name = typeof step.name === 'string' && step.name.trim()
  if (!name) throw Error('Give this place a name.')
  if (
    [...pins, ...shrines, ...Object.values(centers)].some((p) => p.name.toLowerCase() === name.toLowerCase())
  )
    throw Error('That name is already on your map.')
  j.nextPin = (j.nextPin ?? 0) + 1
  pins.push({ id: 'pin-' + j.nextPin, name, ...point(s.player), watch: s.t })
  return 'Marked ' + name + ' on your map.'
}

// A physical tap can only change the route. It carries no authority to perform an interaction.
export function directWalk(s, destination, buildings, visible) {
  if (s.player.inside) throw Error('Step outdoors before setting out.')
  if (destination.id !== undefined) {
    const id = destination.id
    if (typeof id !== 'string' || !(Object.hasOwn(centers, id) || visible.some((o) => o.id === id)))
      throw Error('Choose a place on your map or a destination in sight.')
    return { op: 'go', id }
  }
  const { x, z } = destination
  if (!clear({ x, z }, buildings)) throw Error('Choose open ground or a doorway.')
  return { op: 'go', spot: { x, z } }
}

export function trail(a) {
  if (!a.walk?.length) return []
  return a.walk.map(({ x, z }) => ({ x, z }))
}
