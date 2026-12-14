import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'

export const recallService = Symbol('privateRecall')
const stores = new WeakMap()
let transient
export function rememberFact(s, a, source, text, { at = a.at, person = null, watch = s.t } = {}) {
  ;(s.newMemories ??= []).push({ actor: a.id, source, text, at, person, watch })
}
export function readerFor(s, a) {
  const store = stores.get(s) ?? (transient ??= openMemory(':memory:'))
  const { campaign = '', memorySeq = 0 } = s
  const owner = a.id
  const pending = (s.newMemories ?? []).filter((row) => row.actor === owner)
  return (query) => store.search(campaign, memorySeq, owner, pending, query)
}
export function openMemory(file) {
  const db = new DatabaseSync(file)
  db.exec(`CREATE TABLE IF NOT EXISTS memories(
 campaign TEXT, seq INTEGER,actor TEXT,source TEXT,watch INTEGER,at TEXT,person TEXT,text TEXT,
 PRIMARY KEY(campaign,seq)) WITHOUT ROWID;
 CREATE INDEX IF NOT EXISTS by_actor ON memories(campaign,actor,seq);
 CREATE INDEX IF NOT EXISTS by_place ON memories(campaign,actor,at,seq);
 CREATE INDEX IF NOT EXISTS by_person ON memories(campaign,actor,person,seq);
 CREATE INDEX IF NOT EXISTS by_source ON memories(campaign,actor,source,seq);`)
  const insert = db.prepare('INSERT INTO memories VALUES(?,?,?,?,?,?,?,?)')
  const trim = db.prepare('DELETE FROM memories WHERE campaign=? AND seq>?')
  const api = {
    close() {
      db.close()
    },
    attach(state) {
      stores.set(state, api)
      return state
    },
    restore(state) {
      if (state.campaign) {
        const latest =
          db.prepare('SELECT max(seq) AS n FROM memories WHERE campaign=?').get(state.campaign).n ?? 0
        if (latest < state.memorySeq)
          throw Error('Restore the personal memory database belonging to this campaign.')
        trim.run(state.campaign, state.memorySeq)
      }
      return api.attach(state)
    },
    publish(state, persist) {
      const campaign = state.campaign ?? randomUUID(),
        base = state.memorySeq ?? 0
      const rows = state.newMemories ?? []
      if (rows.length) {
        db.exec('BEGIN IMMEDIATE')
        try {
          trim.run(campaign, base)
          rows.forEach(({ actor, source, text, at, person, watch }, i) =>
            insert.run(campaign, base + i + 1, actor, source, watch, at, person, text),
          )
          db.exec('COMMIT')
        } catch (e) {
          db.exec('ROLLBACK')
          throw e
        }
      }
      const snapshot = { ...state, campaign, memorySeq: base + rows.length, newMemories: [] }
      persist(snapshot)
      return api.attach(snapshot)
    },
    search(campaign, seq, actor, pending, query = {}) {
      if (!query || typeof query !== 'object' || Array.isArray(query))
        throw Error('Use an object of recall filters.')
      const where = [],
        args = []
      for (const [key, value] of Object.entries(query)) {
        if (key === 'limit' && Number.isSafeInteger(value) && value > 0) continue
        if (key === 'since' && Number.isSafeInteger(value)) where.push('watch>=?')
        else if (key === 'contains' && typeof value === 'string') where.push('instr(lower(text),lower(?))>0')
        else if (['source', 'at', 'person'].includes(key) && typeof value === 'string') where.push(key + '=?')
        else throw Error('Filter memories by source, at, person, contains, since or a positive limit.')
        args.push(value)
      }
      const filter = where.length ? 'WHERE ' + where.join(' AND ') : ''
      return db
        .prepare(
          `SELECT source,watch,at,person,text FROM (
       SELECT seq,source,watch,at,person,text FROM memories WHERE campaign=? AND actor=? AND seq<=?
       UNION ALL
       SELECT ?+key+1,value->>'source',value->>'watch',value->>'at',value->>'person',value->>'text'
       FROM json_each(?)
     ) ${filter} ORDER BY seq DESC LIMIT ?`,
        )
        .all(campaign, actor, seq, seq, JSON.stringify(pending), ...args, query.limit ?? -1)
    },
  }
  return api
}
