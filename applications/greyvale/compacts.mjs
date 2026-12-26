import { evidenceAt } from '@natlang/node'
import { readerFor, rememberFact } from './memory.mjs'
import { point, gap } from './public/paths.mjs'
import { cast } from './actors.mjs'
import { sight } from './public/valley.mjs'

const beside = (a, b) => a.inside === b.inside && gap(point(a), point(b)) <= 4
function record(s, p, people) {
  for (const a of people)
    rememberFact(
      s,
      a,
      'compact',
      JSON.stringify({
        id: p.id,
        borrower: p.borrower,
        lender: p.lender,
        title: p.title,
        due: p.due,
        status: p.status,
      }),
      { person: p.borrower },
    )
}
export function localStanding(s, a) {
  const rows = readerFor(
    s,
    a,
  )({ source: 'compact' }).map((row) => ({ observed: row.hour, data: JSON.parse(row.text) }))
  return [
    ...evidenceAt(rows, s.t, (row) => ({ key: row.data.id, observed: row.observed })).latest.values(),
  ].map((row) => row.data)
}
export function pledge(s, lender, borrower, item, witnesses = []) {
  const actualWitnesses = cast(s).filter(
    (a) =>
      a !== lender &&
      a !== borrower &&
      witnesses.includes(a.id) &&
      beside(a, lender) &&
      beside(a, borrower) &&
      sight(a, borrower, s.t, s.weather) &&
      sight(a, lender, s.t, s.weather),
  )
  const p = {
    id: item.id + '-' + item.version,
    item: item.id,
    title: item.title,
    owner: lender.id,
    party: borrower.id,
    lender: lender.name,
    borrower: borrower.name,
    due: s.t + 4,
    status: 'open',
    witnesses: actualWitnesses.map((w) => w.id),
  }
  ;(s.compacts ??= []).push(p)
  record(s, p, [lender, borrower, ...actualWitnesses])
  return p
}
export function returned(s, recipient, item, bearer) {
  const p = s.compacts?.find(
    (p) => p.item === item.id && p.owner === recipient.id && ['open', 'overdue'].includes(p.status),
  )
  if (!p) return
  p.status = s.t <= p.due ? 'kept' : 'late'
  record(
    s,
    p,
    cast(s).filter(
      (a) =>
        a === recipient ||
        a === bearer ||
        (beside(a, recipient) &&
          localStanding(s, a).some((x) => x.id === p.id) &&
          sight(a, recipient, s.t, s.weather) &&
          (!bearer || (beside(a, bearer) && sight(a, bearer, s.t, s.weather)))),
    ),
  )
}
export function deadlines(s) {
  for (const p of s.compacts ?? [])
    if (p.status === 'open' && s.t > p.due) {
      p.status = 'overdue'
      const owner = cast(s).find((a) => a.id === p.owner)
      if (owner) record(s, p, [owner])
    }
}
export function terms(s, target, p, { yard }) {
  const a = s.player
  if (!target || !beside(a, target) || !sight(a, target, s.t, s.weather))
    throw Error('Stand in sight of one another within four paces.')
  const book = a.pack.find((x) => x.id === p.item && x.kind === 'book')
  const compact = s.compacts?.find((x) => x.id === p.compact && x.owner === a.id)
  const held = target.pack.find((x) => x.id === compact?.item && x.loan?.owner === a.id)
  const common = {
    act: p.op,
    hour: s.t,
    person: target.id,
    version: target.version,
    room: a.inside ?? null,
    site: a.at,
  }
  if (p.op === 'release') {
    if (!held || !['open', 'overdue'].includes(compact?.status))
      throw Error('Ask the present bearer of your book.')
    return { ...common, item: held.id, title: held.title, edition: held.version, record: { ...compact } }
  }
  if (!book || p.version !== book.version) throw Error('Show the edition still in your pack.')
  const page = {
    id: book.id,
    title: book.title,
    verse: book.verse,
    body: book.body ?? '',
    hook: book.hook ?? '',
    version: book.version,
  }
  if (p.op === 'seminar') {
    if (!yard || target.training || typeof p.text !== 'string' || !p.text.trim())
      throw Error('Bring an available reader and an imagined scene to the school by the yard.')
    return { ...common, page, scene: p.text }
  }
  if (p.op !== 'pledge' || book.loan) throw Error('Offer your own book.')
  return { ...common, page, due: s.t + 4 }
}
