// What one person has witnessed of each household, from their own memories only. It is derived
// whenever a routine looks, never stored: the memories are the record.
import { readerFor } from './memory.mjs'
import { cast } from './actors.mjs'

export const households = [
  { id: 'blue', name: 'Greykeep' },
  { id: 'red', name: 'Redhaven' },
]
export function regard(s, a) {
  const recall = readerFor(s, a)
  const sides = new Map(cast(s).map((b) => [b.name, b.side]))
  const tally = Object.fromEntries(households.map((h) => [h.id, { bread: 0, kept: 0, broken: 0 }]))
  const gifts = recall({ source: 'gift' })
  for (const row of gifts) {
    const side = sides.get(row.person)
    if (tally[side]) tally[side].bread += Number(row.text.match(/\d+/)?.[0] ?? 1)
  }
  const loans = new Map()
  for (const row of recall({ source: 'compact' })) {
    const p = JSON.parse(row.text)
    if (!loans.has(p.id)) loans.set(p.id, p)
  }
  for (const p of loans.values()) {
    const side = sides.get(p.borrower)
    if (!tally[side]) continue
    if (p.status === 'kept') tally[side].kept++
    if (p.status === 'late' || p.status === 'overdue') tally[side].broken++
  }
  const promises = recall({ source: 'promise', limit: 3 }).map((r) => r.text)
  const witnessed = gifts.length + loans.size + promises.length
  return {
    witnessed,
    digest: witnessed + ':' + JSON.stringify(tally),
    ...Object.fromEntries(households.map((h) => [h.name, tally[h.id]])),
    promises,
  }
}
