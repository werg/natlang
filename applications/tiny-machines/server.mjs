// Republic of Tiny Machines: the terrarium over HTTP. The table runs in real time (30 Hz physics); the machines
// live by their own programs and think beside it. The page polls /state and sends the Gardener's building and
// words to /act.
//   node server.mjs            http://127.0.0.1:4175
//   TINY_MODEL=off             no minds: programs run, but thinking returns the first option and nothing is rewritten
//   TINY_AUTHOR=local          rewrite programs with the local model instead of the frontier tier
//   TINY_FRESH=1               start a new garden instead of the saved one
//   TINY_PUBLIC=dir            serve the page from another directory
import { createServer } from 'node:http'
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'
import { createTerrarium } from './terrarium.mjs'
import { position, cellOf, POT, COST, CELL } from './bench.mjs'

const PORT = Number(process.env.TINY_PORT || 4175)
const MODEL = process.env.TINY_MODEL !== 'off'
const PUBLIC = process.env.TINY_PUBLIC ? normalize(process.env.TINY_PUBLIC + '/') : new URL('./public/', import.meta.url).pathname
const SAVE = new URL('./.save/', import.meta.url).pathname
const GARDEN = SAVE + 'garden.json'
const log = (m) => console.error(m)

function load() {
  if (process.env.TINY_FRESH || !existsSync(GARDEN)) return null
  try {
    return JSON.parse(readFileSync(GARDEN, 'utf8'))
  } catch (error) {
    log('could not read the saved garden: ' + error.message)
    return null
  }
}
let garden = createTerrarium({ state: load(), log, model: MODEL })
let paused = false
let speed = 1
function save() {
  mkdirSync(SAVE, { recursive: true })
  writeFileSync(GARDEN + '.tmp', JSON.stringify(garden.saved()))
  renameSync(GARDEN + '.tmp', GARDEN)
}
setInterval(() => { try { save() } catch (e) { log('save: ' + e.message) } }, 10000)

const QUIET = new Set(['fill', 'pour', 'heard'])
function view() {
  const s = garden.state
  return {
    t: +s.t.toFixed(2), paused, speed, model: MODEL,
    w: s.w, h: s.h, cell: CELL, seeds: s.seeds, flowerings: s.flowerings, cost: COST, potCapacity: POT.capacity,
    cracks: Object.keys(s.cracks).map(Number),
    edges: Object.values(s.edges).map((e) => [e.a, e.b]),
    places: Object.values(s.places).map((p) => ({ id: p.id, kind: p.kind, cell: p.cell, drops: p.drops, capacity: p.capacity, moisture: p.moisture, stage: p.stage, growth: p.growth, dryFor: p.dryFor })),
    bodies: Object.values(s.bodies).map((b) => {
      const p = position(s, b)
      return {
        id: b.id, name: b.name, x: +p.x.toFixed(1), y: +p.y.toFixed(1), hx: p.hx, hy: p.hy, v: +b.v.toFixed(1),
        drops: b.cup.drops, capacity: b.cup.capacity, doing: b.action?.kind ?? null, toward: b.action ? b.toward : null, parked: !!b.parked,
        thinking: s.thinking[b.id] ?? null, version: s.programs[b.id]?.at(-1)?.n ?? 1, card: s.cards[b.id] ?? null,
      }
    }),
    speech: s.speech.slice(-30),
    events: s.events.filter((e) => !QUIET.has(e.kind)).slice(-80),
    ledger: { delivered: s.ledger.delivered, bumps: s.ledger.bumps, spilled: s.ledger.spilled.length },
  }
}
function machine(id) {
  const s = garden.state
  const b = s.bodies[id]
  if (!b) return null
  return {
    id, name: b.name, card: s.cards[id] ?? null,
    notes: s.memory[id]?.notes ?? [], heard: s.memory[id]?.heard ?? [],
    programs: s.programs[id] ?? [],
    thoughts: s.calls.filter((c) => c.mind === id).slice(-12),
    failures: s.failures.filter((f) => f.body === id).slice(-5),
    thinking: s.thinking[id] ?? null,
  }
}

const cellArg = (c) => (Array.isArray(c) ? cellOf(garden.state, Number(c[0]), Number(c[1])) : Number(c))
async function act(a) {
  switch (a.kind) {
    case 'talk': return garden.talk(String(a.words ?? '').slice(0, 400), a.to ?? null)
    case 'lay': {
      // A dragged path of squares: track between each neighbouring pair.
      const cells = (a.path ?? []).map(cellArg)
      for (let i = 0; i + 1 < cells.length; i++) {
        const reason = garden.lay(cells[i], cells[i + 1])
        if (reason) return reason
      }
      return null
    }
    case 'unlay': return garden.unlay(cellArg(a.a), cellArg(a.b))
    case 'place': return garden.place(String(a.what), cellArg(a.cell))
    case 'unplace': return garden.unplace(String(a.id))
    case 'pause': paused = !!a.paused; return null
    case 'speed': speed = [1, 2, 4].includes(Number(a.x)) ? Number(a.x) : 1; return null
    case 'new-garden':
      await garden.close()
      garden = createTerrarium({ log, model: MODEL })
      save()
      return null
    default: throw Error('Unknown action ' + a.kind)
  }
}

// Real time: a tenth of a second of world every tenth of a second, at the chosen speed.
setInterval(() => {
  if (paused) return
  try {
    garden.advance(3 * speed)
  } catch (e) {
    log('advance: ' + e.message)
  }
}, 100)

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
const json = (res, value, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)) }
createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  try {
    if (url.pathname === '/state') return json(res, view())
    const m = url.pathname.match(/^\/machine\/(\w+)$/)
    if (m) {
      const detail = machine(m[1])
      return json(res, detail ?? { error: 'no such machine' }, detail ? 200 : 404)
    }
    if (url.pathname === '/act' && req.method === 'POST') {
      let body = ''
      for await (const chunk of req) body += chunk
      const refused = await act(JSON.parse(body || '{}'))
      return json(res, refused ? { ok: false, reason: refused } : { ok: true })
    }
    const path = normalize(join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname))
    if (!path.startsWith(PUBLIC) || !existsSync(path)) return json(res, { error: 'not found' }, 404)
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-cache' })
    res.end(readFileSync(path))
  } catch (e) {
    json(res, { error: e.message }, 400)
  }
}).listen(PORT, '127.0.0.1', () => log(`Republic of Tiny Machines on http://127.0.0.1:${PORT}${MODEL ? '' : ' (no minds: machines run their programs but cannot think)'}`))

let stopping = false
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => {
  if (stopping) return
  stopping = true
  try { save() } catch (e) { log('save: ' + e.message) }
  await garden.close()
  process.exit(0)
})
