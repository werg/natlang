import { reference } from './charter.mjs'
import { centers, point, gap } from './public/paths.mjs'
import { queue } from './life.mjs'
import { cast } from './actors.mjs'

const operations = { book: ['open', 'study'], letter: ['open'], coat: [] }
export const contents = (a, kind) => a.pack.filter((o) => o.kind === kind)
export function inventory(a) {
  return a.pack.map((o) =>
    reference('Possession', { ...o, at: a.at, name: o.title }, 'owned', [
      'pass',
      ...(a.inside ? ['put'] : []),
      ...operations[o.kind],
    ]),
  )
}
export function nearbyItems(s, a) {
  const room = a.inside && s.fixtures.find((o) => o.id === a.inside)
  return (room?.pack ?? []).map(({ id, version, kind, title }) =>
    reference('Possession', { id, version, kind, title, at: a.at, name: title }, 'inside', ['take']),
  )
}
export function receive(s, a, item, from, delivery) {
  a.pack.push(item)
  queue(s, a, 'onReceive', { item: item.id, version: item.version, from, delivery })
  if (item.kind === 'letter') queue(s, a, 'onLetter', { from, text: item.text })
}
export function write(s, a, b, text) {
  s.serial = (s.serial ?? 0) + 1
  receive(
    s,
    b,
    {
      id: 'letter-' + s.serial,
      version: 1,
      kind: 'letter',
      title: 'Letter from ' + a.name,
      from: a.name,
      text,
    },
    a.name,
  )
}
export function checkAddress(address) {
  if (
    address !== undefined &&
    (!address ||
      typeof address.site !== 'string' ||
      !Object.hasOwn(centers, address.site) ||
      typeof address.reader !== 'string' ||
      !address.reader.trim())
  )
    throw Error('Address the item to a person at a mapped site.')
}
export function transfer(s, a, { method, id, version, to, delivery }) {
  const room = a.inside && s.fixtures.find((o) => o.id === a.inside)
  const source = method === 'take' ? room : a
  const destination = method === 'put' ? room : method === 'take' ? a : cast(s).find((b) => b.id === to)
  if (!source || !destination || source === destination) return
  if (method === 'pass') {
    if (a.inside !== destination.inside || gap(point(a), point(destination)) > 4) return
    checkAddress(delivery)
  }
  const item = source.pack?.find((o) => o.id === id && o.version === version)
  if (!item) return
  source.pack.splice(source.pack.indexOf(item), 1)
  item.version++
  if (destination === room) (room.pack ??= []).push(item)
  else receive(s, destination, item, source.name, method === 'pass' ? delivery : undefined)
  return item
}
