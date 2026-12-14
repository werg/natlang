export const sites = ['Pine Peak', 'Honey Hill', 'Rose Rock', 'Frost Point']
export const pilots = ['Pip', 'Roo']
export const colors = ['#ec651f', '#087c89']
// Each pair is [stranded, last safe flight]. Wind rotates after each flight.
export const missions = [
  {
    name: 'Sunny Strait',
    beds: [
      [2, 1],
      [2, 3],
      [1, 2],
      [2, 3],
    ],
    wind: [],
  },
  {
    name: 'Crosswinds',
    beds: [
      [3, 3],
      [2, 2],
      [3, 4],
      [2, 2],
    ],
    wind: [1, 3, 0, 2],
  },
  {
    name: 'Thunderhead',
    beds: [
      [2, 1],
      [3, 3],
      [4, 4],
      [3, 2],
    ],
    wind: [0, 1, 2, 3],
  },
]
export function start(level) {
  const mission = missions[level]
  return {
    level,
    turn: 1,
    shield: true,
    saved: 0,
    lost: 0,
    islands: mission.beds.map(([left, end], i) => ({ name: sites[i], left, end })),
  }
}
export const wind = (s) => missions[s.level].wind[s.turn - 1]
export const seats = (s, p, i) => (p === 0 || wind(s) === i ? 1 : 2)
export const total = (s) => missions[s.level].beds.reduce((n, [x]) => n + x, 0)
export const over = (s) => s.lost > 0 || s.saved === total(s)
export function delay(s, i) {
  if (!s.shield || !s.islands[i]?.left || over(s)) throw Error('Choose an occupied island.')
  const next = structuredClone(s)
  next.islands[i].end++
  next.shield = false
  return next
}
export function cargo(s, orders) {
  const remaining = s.islands.map((a) => a.left)
  return orders.map((i, p) => {
    if (i === null) return 0
    if (!Number.isInteger(i) || !s.islands[i]) throw Error('Unknown island')
    const n = Math.min(seats(s, p, i), remaining[i])
    remaining[i] -= n
    return n
  })
}
// The first claim fits in full. Offer the other pilot only unreserved passengers.
export function manifest(s, p, partner) {
  const claims = [null, null]
  claims[1 - p] = partner
  const taken = cargo(s, claims)[1 - p]
  return s.islands
    .map(({ name, left, end }, i) => {
      const free = left - (partner === i ? taken : 0)
      return { name, free, load: Math.min(free, seats(s, p, i)), flights: end - s.turn + 1 }
    })
    .filter((a) => a.free > 0)
}
export function launch(s, orders) {
  if (over(s) || orders.length !== 2) throw Error('Flight closed')
  const loads = cargo(s, orders)
  if (!loads.some(Boolean)) throw Error('Choose a pickup first.')
  const next = structuredClone(s)
  loads.forEach((load, p) => {
    if (!load) return
    next.islands[orders[p]].left -= load
    next.saved += load
  })
  for (const a of next.islands)
    if (a.end === s.turn) {
      next.lost += a.left
      a.left = 0
    }
  next.turn++
  return next
}
