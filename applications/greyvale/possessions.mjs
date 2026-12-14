import { returned } from './compacts.mjs'
import { handover, recover } from './debts.mjs'
import { rememberFact } from './memory.mjs'
import { reference } from './charter.mjs'
import { centers, point, gap } from './public/paths.mjs'
import { cast, queue } from './actors.mjs'

const operations = { book: ['open', 'study'], letter: ['open'], coat: [] }
export const contents = (a, kind) => a.pack.filter((o) => o.kind === kind)
export function inventory(a) {
  return a.pack.map((o) =>
    reference('Possession', { ...o, at: a.at, name: o.title }, 'owned', [
      'pass',
      ...(o.loan ? [] : ['lend']),
      'put',
      ...operations[o.kind],
    ]),
  )
}
// A private pin remembers a place. A physical cache belongs to whoever can reach it.
function containers(s, a) {
  if (a.inside) return s.fixtures.filter((o) => o.id === a.inside)
  const here = point(a)
  return (s.caches ?? []).filter((o) => gap(o, here) <= 2)
}
export function nearbyItems(s, a) {
  return containers(s, a).flatMap((room) =>
    (room.pack ?? []).map(({ id, version, kind, title }) =>
      reference(
        'Possession',
        { id, version, kind, title, at: a.at, name: title, ...(a.inside ? {} : { x: room.x, z: room.z }) },
        a.inside ? 'inside' : 'local',
        ['take'],
      ),
    ),
  )
}
export function receive(s, a, item, from, delivery) {
  a.pack.push(item)
  queue(s, a, 'onReceive', { item: item.id, version: item.version, from, delivery })
  if (item.kind === 'letter') {
    rememberFact(s, a, 'letter', item.text, { person: item.from })
    if (item.report) {
      const r = item.report
      rememberFact(
        s,
        a,
        'report',
        [
          centers[r.at].name,
          ...(r.stock === undefined ? [] : [r.stock + ' rations']),
          ...r.units.map((b) => b.name),
          ...r.news,
        ].join(' · '),
        { person: r.witness, watch: r.t, at: r.at },
      )
    }
    queue(s, a, 'onLetter', { from, text: item.text })
  }
}
export function reports(a) {
  const known = { ...a.papers }
  for (const { report: r } of a.pack) {
    if (r && (!known[r.at] || known[r.at].t * 4 + known[r.at].beat < r.t * 4 + r.beat)) known[r.at] = r
  }
  return known
}
export function write(s, a, b, text, site, request) {
  if (typeof text !== 'string' || !text.trim()) throw Error('Write a message before folding the letter.')
  const report = site === undefined ? undefined : reports(a)[site]
  if (site !== undefined && (!Object.hasOwn(centers, site) || !report))
    throw Error('Attach a report you have seen.')
  if (request !== undefined && (typeof request !== 'string' || !Object.hasOwn(centers, request)))
    throw Error('Select a mapped destination.')
  s.serial = (s.serial ?? 0) + 1
  const letter = {
    id: 'letter-' + s.serial,
    version: 1,
    kind: 'letter',
    title: request ? 'Commission for ' + centers[request].name : 'Letter from ' + a.name,
    from: a.name,
    watch: s.t,
    text,
    report: structuredClone(report),
    request: request ? { site: request, returnTo: a.at, author: a.id } : undefined,
  }
  if (a === b) a.pack.push(letter)
  else receive(s, b, letter, a.name)
  return letter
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
  const lend = method === 'lend'
  if (lend) method = 'pass'
  const places = method === 'pass' ? [] : containers(s, a)
  let room
  if (method === 'take')
    room = places.find((o) => o.pack?.some((item) => item.id === id && item.version === version))
  else if (method === 'put') {
    const here = point(a)
    room = a.inside
      ? places[0]
      : (places.find((o) => gap(o, here) < 0.05) ?? { ...here, name: 'A wayside cache', pack: [] })
  } else if (method !== 'pass') return
  const source = method === 'take' ? room : a
  const destination = method === 'put' ? room : method === 'take' ? a : cast(s).find((b) => b.id === to)
  if (!source || !destination || source === destination) return
  if (method === 'pass') {
    if (a.inside !== destination.inside || gap(point(a), point(destination)) > 4) return
    checkAddress(delivery)
  }
  const item = source.pack?.find((o) => o.id === id && o.version === version)
  if (!item || (lend && item.loan)) return
  if (method === 'pass') handover(s, source, destination, item, lend)
  if (method === 'take' && item.loan?.owner === destination.id) {
    recover(s, destination, item)
  }
  source.pack.splice(source.pack.indexOf(item), 1)
  item.version++
  if (destination === room) {
    if (!a.inside && !places.includes(room)) (s.caches ??= []).push(room)
    ;(room.pack ??= []).push(item)
  } else receive(s, destination, item, source.name, method === 'pass' ? delivery : undefined)
  if (method === 'take' && !a.inside && !room.pack.length) s.caches.splice(s.caches.indexOf(room), 1)
  if (method === 'pass' || method === 'take')
    returned(s, destination, item, method === 'pass' ? source : null)
  return item
}
