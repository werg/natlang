import { rememberFact } from './memory.mjs'

// A mark inside the cover travels with the object. Only participants remember the exchange.
function witness(s, actor, other, item, settled, text) {
  const { lender, borrower } = item.loan
  rememberFact(
    s,
    actor,
    'loan',
    JSON.stringify({ id: item.id, title: item.title, lender, borrower, settled, text }),
    { person: other?.name },
  )
}
export function accounts(read) {
  const latest = new Map()
  for (const row of read({ source: 'loan' })) {
    const record = JSON.parse(row.text)
    if (!latest.has(record.id)) latest.set(record.id, { ...row, ...record })
  }
  return [...latest.values()]
}
export function recover(s, actor, item) {
  witness(s, actor, null, item, true, 'I recovered ' + item.title + '. The debt is paid.')
  delete item.loan
}
export function handover(s, from, to, item, lend = false) {
  const settled = item.loan?.owner === to.id
  if (!settled && (!lend || item.loan)) return
  if (!settled) item.loan = { owner: from.id, lender: from.name, borrower: to.name, watch: s.t }
  const text = settled
    ? from.name + ' returned ' + item.title + ' to ' + to.name + '. The debt is paid.'
    : from.name + ' lent ' + item.title + ' to ' + to.name + '.'
  witness(s, from, to, item, settled, text)
  witness(s, to, from, item, settled, text)
  if (settled) delete item.loan
}
