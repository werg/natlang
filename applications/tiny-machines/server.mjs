// Republic of Tiny Machines: the live bench over HTTP. The world runs in real time (30 Hz physics, 10 Hz
// controllers); the minds think beside it. The page polls /state and sends the First Hand's actions to /act.
//   node server.mjs            http://127.0.0.1:4175
//   TINY_MODEL=off             the mechanical lane: controllers run, questions stay unanswered (labelled)
//   TINY_AUTHOR=local          write controller editions with the local model instead of the frontier tier
//   TINY_PUBLIC=dir            serve the page from another directory (a staging copy while developing)
// The chapter (objective, win, loss) is counted here from the exact ledger; the clock starts stopped.
import { createServer } from 'node:http'
import { readFileSync, existsSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'
import { createRepublic, MAX_DEPTH, chapter, newStory, baseline } from './republic.mjs'
import { createMinds } from './minds.mjs'
import { zone, ROAD } from './bench.mjs'

const PORT = Number(process.env.TINY_PORT || 4175)
const MODEL = process.env.TINY_MODEL !== 'off'
const PUBLIC = process.env.TINY_PUBLIC ? normalize(process.env.TINY_PUBLIC + '/') : new URL('./public/', import.meta.url).pathname
const log = (m) => console.error(m)

let seed = Number(process.env.TINY_SEED || 1)
let republic = createRepublic({ seed, log })
let minds = MODEL ? createMinds(republic, { log }) : null
let paused = true // the chapter opens with the clock stopped: the player starts it
let speed = 1
let story = newStory()
let handTarget = null // where the First Hand is driving to after a click on the bench
// What the founders' starting code alone delivers by each second: the end card's comparison.
let founders = { seed, curve: null }
function measureFounders(forSeed) {
  founders = { seed: forSeed, curve: null }
  baseline(forSeed).then((curve) => { if (founders.seed === forSeed) founders.curve = curve }, (e) => log('baseline: ' + e.message))
}
measureFounders(seed)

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
    t: +s.t.toFixed(2), paused, speed, model: MODEL, seed,
    story: { goal: story.goal, started: story.started, outcome: story.outcome, at: story.at, dryFrom: story.dryFrom, carried: story.carried, delivered: s.ledger.delivered, byWick: s.ledger.byWick },
    founders: founders.curve ? founders.curve[Math.min(founders.curve.length - 1, Math.floor(story.at ?? s.t))] : null,
    handTarget,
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
    lessons: s.lessons.slice(-30),
    failures: s.failures.slice(-10).map((f) => ({ body: f.body, edition: f.edition, t: f.t, message: f.message })),
    calls: s.calls.slice(-30).map((c) => ({
      t: c.t, mind: c.mind, kind: c.kind, tier: c.tier, ms: c.ms,
      answer: typeof c.answer === 'string' ? c.answer.slice(0, 300) : c.answer?.value ?? (c.kind === 'author' ? { summary: c.answer?.summary } : c.answer),
      probabilities: c.answer?.probabilities ?? null,
      question: c.input?.question ?? c.input?.words ?? c.input?.pattern ?? null,
      options: c.input?.options ?? c.input?.takes ?? null,
    })),
  }
}

function act(a) {
  const r = republic
  switch (a.kind) {
    case 'drive': handTarget = null; return r.drive(Math.max(-30, Math.min(30, Number(a.v) || 0)))
    case 'goto': handTarget = Math.max(ROAD.from + 2, Math.min(ROAD.to - 2, Number(a.x) || 0)); return
    case 'take': return r.take(String(a.name))
    case 'putDown': return r.putDown()
    case 'tie': return r.tie(String(a.object), String(a.target))
    case 'build': return r.build(String(a.what))
    case 'signal': return r.signal(String(a.pattern), a.by === 'light' ? 'light' : 'sound')
    case 'say': return r.speak('hand', String(a.to), String(a.words).slice(0, 400), { pointing: (a.pointing ?? []).map(String).slice(0, 6), depth: 0 })
    case 'pause':
      paused = !!a.paused
      if (!paused) story.started = true
      return
    case 'speed': speed = [0.5, 1, 2, 4].includes(Number(a.x)) ? Number(a.x) : 1; return
    case 'restart':
      minds?.close()
      seed = Number(a.seed) || seed
      republic = createRepublic({ seed, log })
      minds = MODEL ? createMinds(republic, { log }) : null
      story = newStory()
      paused = true
      handTarget = null
      if (founders.seed !== seed) measureFounders(seed)
      return
    default: throw Error('Unknown action ' + a.kind)
  }
}

// The First Hand drives toward a clicked spot: as fast as it can while still able to stop there.
function steer() {
  if (handTarget == null) return
  const hand = republic.state.bodies.hand
  const dx = handTarget - hand.x
  if (Math.abs(dx) < 0.6) {
    handTarget = null
    return republic.drive(0)
  }
  republic.drive(Math.sign(dx) * Math.max(4, Math.min(30, Math.sqrt(2 * 45 * Math.abs(dx)))))
}

// Real time: ten control samples a second, three physics steps each, at the chosen speed.
let running = false
setInterval(async () => {
  if (paused || running) return
  running = true
  const r = republic
  try {
    for (let i = 0; i < 3 * speed && r === republic; i++) {
      steer()
      await r.advance(1)
    }
    if (r === republic) {
      story = chapter(r.state, story)
      if (story.outcome && story.at === +r.state.t.toFixed(2)) paused = true // the end card: stop the clock
    }
  } catch (e) { log('advance: ' + e.message) } finally { running = false }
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
