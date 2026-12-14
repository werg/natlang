import { rememberFact } from './memory.mjs'

// A mark inside the cover travels with the object. Only participants remember the exchange.
export function handover(s, from, to, item, lend = false) {
  const debt = item.loan
  if (debt && debt.owner === to.id) {
    for (const [actor, other] of [
      [from, to],
      [to, from],
    ])
      rememberFact(
        s,
        actor,
        'loan',
        from.name + ' returned ' + item.title + ' to ' + to.name + '. The debt is paid.',
        { person: other.name },
      )
    delete item.loan
  } else if (lend && !debt) {
    item.loan = { owner: from.id, lender: from.name, borrower: to.name, watch: s.t }
    for (const [actor, other] of [
      [from, to],
      [to, from],
    ])
      rememberFact(s, actor, 'loan', from.name + ' lent ' + item.title + ' to ' + to.name + '.', {
        person: other.name,
      })
  }
}
