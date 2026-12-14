import { residents, cost } from './actors.mjs'
// One flame buys one invocation of a private decision, two buy a council.
// Wall time (including a pause) replenishes both independent reserves.
export function vigil(now = Date.now()) {
  const bank = () => ({ at: now, flames: 6, rate: 6, spent: 0 })
  return { blue: bank(), red: bank(), vale: bank() }
}
export function balance(bank, now = Date.now()) {
  return Math.min(6, bank.flames + (Math.max(0, now - bank.at) * bank.rate) / 60000)
}
export function spend(bank, n, now = Date.now()) {
  const current = balance(bank, now)
  if (current + 1e-9 < n) return false
  bank.flames = Math.max(0, current - n)
  bank.at = Math.max(bank.at, now)
  bank.spent += n
  return true
}
export function setRate(bank, n, now = Date.now()) {
  if (![3, 6, 12].includes(n)) throw Error('Choose a listed Vigil rate.')
  spend(bank, 0, now)
  bank.rate = n
}
export function minds(s) {
  const buildings = (s.fixtures ?? [])
    .filter((o) => o.events?.length)
    .map((o) => ({
      ...o,
      side: o.at === 'red' ? 'red' : 'blue',
      oath: 'Serve the visitors of ' + o.name + '.',
    }))
  return [...residents(s), ...buildings].flatMap((a) => [
    a,
    ...(a.events ?? []).filter((t) => t.pending).map((t) => ({ ...a, id: t.id, pending: t.pending })),
  ])
}
export function admit(s, started, now = Date.now()) {
  const accepted = []
  for (const side of ['blue', 'red', 'vale']) {
    const queue = minds(s).filter((a) => a.side === side && a.pending && !started.has(a.pending.key))
    queue.sort((a, b) => a.pending.since - b.pending.since)
    for (const a of queue) {
      if (!spend(s.vigil[side], cost(a), now)) break
      accepted.push(a.id)
    }
  }
  return accepted
}
