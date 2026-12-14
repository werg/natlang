import { playScenario } from '@natlang/node/optimize'
import { fresh } from './world.mjs'
import { transfer } from './possessions.mjs'
import { bindBook } from './books.mjs'
import { accounts } from './debts.mjs'
import { readerFor, rememberFact } from './memory.mjs'
import { deadlines, pledge, localStanding } from './compacts.mjs'
import { centers } from './public/paths.mjs'

// Independent answers derive from the script and the holder at each step.
// Every scene starts afresh. No player saves or campaign editions are read.
export async function histories() {
  const results = []
  for (const indirect of [false, true])
    for (const late of [false, true])
      for (const hearsay of [false, true])
        for (const swap of [false, true]) {
          const seed = fresh()
          const participants = (s) => [s.player, s.mira, s.units.find((x) => x.id === 'oak')]
          const [owner, reader, bearer] = swap ? [1, 0, 2] : [0, 1, 2]
          for (const [i, a] of participants(seed).entries()) {
            const place = centers[i === bearer ? 'mill' : 'keep']
            a.place = { x: place.x / 5, y: place.z / 4 }
            a.at = i === bearer ? 'mill' : 'keep'
          }
          const book = bindBook(seed, participants(seed)[owner], {
            title: 'The Juniper Register',
            verse: 'Remember who was there.',
          })
          const script = [
            { action: 'lend', watch: 1 },
            ...(hearsay ? [{ action: 'rumor', watch: 2 }] : []),
            ...(indirect ? [{ action: 'relay', watch: 3 }] : []),
            { action: 'return', watch: late ? 6 : 5 },
          ]
          const rehearsal = await playScenario(seed, script, {
            apply(s, action, watch) {
              s.t = watch
              deadlines(s)
              const actors = participants(s)
              if (action === 'rumor') {
                rememberFact(s, actors[bearer], 'report', 'Someone says the book is already back.', {
                  person: 'A passer-by',
                })
                return
              }
              const from = action === 'lend' ? owner : action === 'return' && indirect ? bearer : reader
              const to = action === 'lend' ? reader : action === 'relay' ? bearer : owner
              if (action === 'relay') {
                actors[bearer].at = 'keep'
                actors[bearer].place = { ...actors[reader].place }
              }
              const item = actors[from].pack.find((x) => x.id === book.id)
              const moved = transfer(s, actors[from], {
                method: action === 'lend' ? 'lend' : 'pass',
                id: book.id,
                version: item.version,
                to: actors[to].id,
              })
              if (!moved) throw Error('The fictional handover could not take place.')
              if (action === 'lend') pledge(s, actors[owner], actors[reader], moved, false)
              if (action === 'relay') {
                actors[reader].at = 'mill'
                actors[reader].place = { x: centers.mill.x / 5, y: centers.mill.z / 4 }
              }
            },
            observe(s) {
              return participants(s).map((a) => ({
                name: a.name,
                has: a.pack.some((x) => x.id === book.id),
                loans: accounts(readerFor(s, a)),
                bonds: localStanding(s, a),
                reports: readerFor(s, a)({ source: 'report' }),
              }))
            },
            check(s, v, i) {
              const action = script[i].action,
                done = action === 'return'
              const holder = done ? owner : action === 'relay' ? bearer : reader
              return {
                custody: v.every((a, j) => a.has === (holder === j)),
                direction: v[owner].loans[0]?.borrower === v[reader].name,
                settled: v[owner].loans[0]?.settled === done,
                deadline: s.compacts[0].status === (done ? (late ? 'late' : 'kept') : 'open'),
                perspective: v[reader].loans[0]?.settled === (done && !indirect),
                knowledge:
                  v[reader].bonds[0]?.status === (done && !indirect ? (late ? 'late' : 'kept') : 'open'),
                report: v[bearer].reports.length === Number(hearsay && i > 0),
                witness: v[bearer].loans.length === Number(done && indirect),
              }
            },
          })
          results.push({ indirect, late, hearsay, swap, ...rehearsal })
        }
  return results
}
