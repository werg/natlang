// Republic of Tiny Machines: the live bench over HTTP. The world runs in real time (30 Hz physics, 10 Hz
// controllers); the minds think beside it. The page polls /state and sends the First Hand's actions to /act.
//   node server.mjs            http://127.0.0.1:4175
//   TINY_MODEL=off             the mechanical lane: controllers run, questions stay unanswered (labelled)
//   TINY_AUTHOR=local          write controller editions with the local model instead of the frontier tier
import { createServer } from 'node:http'
import { readFileSync, existsSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'
import { createRepublic, MAX_DEPTH } from './republic.mjs'
import { createMinds } from './minds.mjs'
import { zone } from './bench.mjs'

const PORT = Number(process.env.TINY_PORT || 4175)
const MODEL = process.env.TINY_MODEL !== 'off'
const PUBLIC = new URL('./public/', import.meta.url).pathname
const log = (m) => console.error(m)

let republic = createRepublic({ seed: Number(process.env.TINY_SEED || 1), log })
let minds = MODEL ? createMinds(republic, { log }) : null
let paused = false
let speed = 1

const QUIET = new Set(['fill', 'pour', 'drain', 'wick', 'heard'])
function view() {
  const s = republic.state
  const bodies = Object.values(s.bodies).map((b) => ({
    id: b.id, name: b.name, kind: b.kind, x: +b.x.toFixed(2), v: +b.v.toFixed(2), width: b.width, face: b.face,
    drops: b.cup?.drops ?? null, capacity: b.cup?.capacity ?? null, marks: b.marks, holding: b.holding ? s.objects[b.holding]?.name : null,
    on: zone(s, b), pulled: b.pulled, thinking: s.thinking[b.id] ?? null, command: s.commands[b.id] ?? null,
    edition: s.editions[b.id]?.at(-1) ? { n: s.editions[b.id].at(-1).n, summary: s.editions[b.id].at(-1).summary, from: s.editions[b.id].at(-1).from } : null,
  }))
  return {
    t: +s.t.toFixed(2), paused, speed, model: MODEL,
    well: s.well, bed: s.bed, notch: s.notch, wick: s.wick, floor: s.floor,
    ruler: { from: 0, to: 240 }, road: { from: -70, to: 310 },
    bodies,
    objects: Object.values(s.objects).map((o) => ({ id: o.id, name: o.name, x: o.x, heldBy: o.heldBy, tiedTo: o.tiedTo })),
    ledger: { ...s.ledger, spilled: s.ledger.spilled.slice(-40), spills: s.ledger.spilled.length },
    speech: s.speech.slice(-24),
    signals: s.signals.slice(-10).map((g) => ({ id: g.id, from: g.from, kind: g.kind, pattern: g.pattern, t0: g.t0, until: g.until, x: g.x, pulses: g.pulses, listeners: g.listeners })),
    events: s.events.filter((e) => !QUIET.has(e.kind)).slice(-60),
    minds: Object.fromEntries(Object.keys(s.bodies).filter((id) => s.bodies[id].kind === 'carrier').map((id) => [id, {
      conventions: s.memory[id]?.conventions ?? [], lessons: s.memory[id]?.lessons ?? [], plan: s.memory[id]?.plan ?? null,
      understood: s.memory[id]?.understood ?? {}, lastChoice: s.memory[id]?.lastChoice ?? null, asked: s.memory[id]?.asked ?? null,
      editions: (s.editions[id] ?? []).map((e) => ({ n: e.n, at: e.at, summary: e.summary, from: e.from, copied: !!e.copied, rollback: e.rollback ?? null })),
      queued: minds?.queued()[id] ?? 0,
    }])),
    lessons: s.lessons.slice(-20),
    failures: s.failures.slice(-10).map((f) => ({ body: f.body, edition: f.edition, t: f.t, message: f.message })),
    calls: s.calls.slice(-30).map((c) => ({ t: c.t, mind: c.mind, kind: c.kind, tier: c.tier, ms: c.ms, answer: typeof c.answer === 'string' ? c.answer.slice(0, 300) : c.answer?.value ?? (c.kind === 'author' ? { summary: c.answer?.summary } : c.answer) })),
  }
}

function act(a) {
  const r = republic
  switch (a.kind) {
    case 'drive': return r.drive(Math.max(-30, Math.min(30, Number(a.v) || 0)))
    case 'take': return r.take(String(a.name))
    case 'putDown': return r.putDown()
    case 'tie': return r.tie(String(a.object), String(a.target))
    case 'build': return r.build(String(a.what))
    case 'signal': return r.signal(String(a.pattern), a.by === 'light' ? 'light' : 'sound')
    case 'say': return r.speak('hand', String(a.to), String(a.words).slice(0, 400), { pointing: (a.pointing ?? []).map(String).slice(0, 6), depth: 0 })
    case 'pause': paused = !!a.paused; return
    case 'speed': speed = [0.5, 1, 2, 4].includes(Number(a.x)) ? Number(a.x) : 1; return
    case 'restart':
      minds?.close()
      republic = createRepublic({ seed: Number(a.seed) || 1, log })
      minds = MODEL ? createMinds(republic, { log }) : null
      return
    default: throw Error('Unknown action ' + a.kind)
  }
}

// Real time: ten control samples a second, three physics steps each, at the chosen speed.
let running = false
setInterval(async () => {
  if (paused || running) return
  running = true
  try { await republic.advance(3 * speed) } catch (e) { log('advance: ' + e.message) } finally { running = false }
}, 100)

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
const json = (res, value, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)) }
createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  try {
    if (url.pathname === '/state') return json(res, view())
    const ed = url.pathname.match(/^\/edition\/(\w+)\/(\d+)$/)
    if (ed) {
      const e = republic.state.editions[ed[1]]?.[Number(ed[2]) - 1]
      return e ? json(res, { ...e, lesson: e.lesson ?? null }) : json(res, { error: 'no such edition' }, 404)
    }
    const glass = url.pathname.match(/^\/signal\/(\w+)$/)
    if (glass) return json(res, republic.state.signals.find((g) => g.id === glass[1]) ?? { error: 'no such signal' })
    if (url.pathname === '/act' && req.method === 'POST') {
      let body = ''
      for await (const chunk of req) body += chunk
      act(JSON.parse(body || '{}'))
      return json(res, { ok: true, t: republic.state.t })
    }
    const path = normalize(join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname))
    if (!path.startsWith(PUBLIC) || !existsSync(path)) return json(res, { error: 'not found' }, 404)
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' })
    res.end(readFileSync(path))
  } catch (e) {
    json(res, { error: e.message }, 400)
  }
}).listen(PORT, '127.0.0.1', () => log(`Republic of Tiny Machines on http://127.0.0.1:${PORT}${MODEL ? '' : ' (mechanical lane: no model)'} · conversations end after ${MAX_DEPTH} replies`))

let stopping = false
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => {
  if (stopping) return
  stopping = true
  await minds?.close()
  process.exit(0)
})
