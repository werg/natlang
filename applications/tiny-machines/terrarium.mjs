// The terrarium: the table and the machines living on it. Each machine is an actor. Its program, TypeScript it can
// rewrite, runs once in a sandbox of its own and lives by listeners (idle, blocked, see, heard, hear, bumped). Its
// actions take time on the table and settle when they end; it can stop and think (a model call) anywhere in a
// handler, keep notes, speak, and have its mind write it a whole new program. The Gardener builds and talks; every
// machine hears the Gardener. Nothing here tells a machine what to do: the game explains the mechanics, the
// machines decide.
import { readFileSync } from 'node:fs'
import { loadVirtualNatlang } from '@natlang/node'
import { createActor } from '../routines/sandbox.mjs'
import { typecheck } from '../routines/typecheck.mjs'
import { createScheduler, NEAR, STORY, IDLE } from '../routines/scheduler.mjs'
import { localTier, frontierTier, decided } from '../routines/tiers.mjs'
import * as bench from './bench.mjs'

const text = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
export const contract = text('./actor.d.ts')
export const founders = text('./programs/founder.tsbody')
export const mechanics = text('./mind/mechanics.md')
const types = text('./mind/types.ts')
export const fns = Object.fromEntries(
  ['choose', 'ponder', 'author', 'newcomer'].map((n) => [n, loadVirtualNatlang({ 'types.ts': types, [n + '.nl']: text(`./mind/${n}.nl`) }, n + '.nl')]),
)

/** The request kinds: each is one natlang call on the tier the scheduler picked. */
export const kinds = {
  choose: (tier, i) => decided(tier, fns.choose.among(i.options), [i.me, i.question, i.options, i.view, i.notes, i.heard, i.mechanics]),
  ponder: (tier, i) => tier.runtime.run(() => fns.ponder(i.me, i.question, i.view, i.notes, i.heard, i.mechanics)),
  author: (tier, i) => tier.runtime.run(() => fns.author(i.me, i.reason, i.view, i.notes, i.heard, i.mechanics, i.manual, i.current)),
  newcomer: (tier, i) => tier.runtime.run(() => fns.newcomer(i.taken, i.hint)),
}
const CONFIG = new URL('./.save/config', import.meta.url).pathname
export function modelTiers() {
  return {
    local: () => localTier({ configDir: CONFIG, profile: process.env.TINY_PROFILE }),
    frontier: () => frontierTier({ model: process.env.TINY_FRONTIER || 'gpt-6.3-astra' }),
  }
}
const authorTier = () => (process.env.TINY_AUTHOR === 'local' ? 'local' : 'frontier')

/** The two machines the garden starts with. Newcomers invent their own. */
export const citizens = {
  pip: { name: 'Pip', body: 'three wheels and a tilting tray, excellent balance', idiom: 'talks about roads and wheels as if they were weather', work: 'would rather arrive without a ripple than early' },
  nacre: { name: 'Nacre', body: 'porcelain calipers and precise joints, a weak grip', idiom: 'speaks in measurements and counts things exactly', work: 'questions any measurement nobody explained' },
}
const plainCard = (name) => ({ name, body: 'a small machine fresh out of the shed', idiom: 'plain and curious', work: 'wants to be useful' })

/** The host methods of `me` (see actor.d.ts). */
export const METHODS = {
  look: 'sync', recall: 'sync', remember: 'sync', say: 'sync', signal: 'sync',
  goTo: 'async', backUp: 'async', pullOver: 'async', stop: 'async', fill: 'async', pour: 'async', wait: 'async',
  think: 'async', rewrite: 'async',
}
const ACTIONS = new Set(['goTo', 'backUp', 'pullOver', 'stop', 'fill', 'pour', 'wait'])
const prefix = (name) => `const me = ctx; me.name = ${JSON.stringify(name)};`
const HEAR = 240 // mm: a machine's voice carries this far; the Gardener's everywhere
const NOTES = 40

// ------------------------------------------------------------------ checking a program before it runs
const SAMPLE = {
  idle: null,
  blocked: { by: 'Nacre', coming: true, onBridge: true, seconds: 6, drops: 0 },
  see: { name: 'Nacre', inMyLane: true, coming: true, drops: 0 },
  heard: { pattern: '..', from: 'Nacre' },
  hear: { from: 'the Gardener', to: null, words: 'Hello, machines.' },
  bumped: { by: 'Nacre' },
}
/** Problems with a program, one sentence each: the type check, then a start on a dry table with each listener fired once. */
export async function checkProgram(source) {
  const typed = typecheck(source, contract, { ctx: 'Me', result: 'void', name: 'life', prefix: 'const me = ctx;' })
  if (typed.length) return typed
  const dry = bench.fresh(1)
  const view = bench.sense(dry, 'pip')
  const errors = []
  let n = 0
  try {
    const a = await createActor(source, {
      methods: METHODS, prefix: prefix('Test'),
      call: (m) => (m === 'look' ? view : m === 'recall' ? [] : METHODS[m] === 'async' ? ++n : null),
      onError: (message, event) => errors.push(`${event && event !== 'start' ? `In its "${event}" listener` : 'Starting'}, it failed: ${message}`),
    })
    const listening = a.listening()
    if (!listening.length) errors.push('It registers no listeners, so the machine would never do anything. Use me.on("idle", async () => { ... }).')
    for (const event of listening) if (event in SAMPLE) a.emit(event, SAMPLE[event])
    a.dispose()
  } catch (error) {
    errors.push(`Starting, it failed: ${error.message}`)
  }
  return errors
}

// ------------------------------------------------------------------ a view in words, for the mind
function far(d) {
  const n = d / bench.CELL
  return n < 0.5 ? 'touching distance' : n < 1.5 ? 'very close' : n < 3 ? 'close' : n < 6 ? 'some way off' : 'far off'
}
const cup = (drops, capacity = 6) => (drops === 0 ? 'an empty cup' : drops >= capacity ? 'a full cup' : `a cup with ${drops} drop${drops === 1 ? '' : 's'}`)
const placeName = (id) => (id === 'well' ? 'the nearest well' : id === 'pot' ? 'the driest pot' : id === 'aside' ? 'a spot beside the track' : /^\d+,\d+$/.test(id) ? `the square ${id}` : id)
export function describe(v) {
  const where = v.at ? `stopped at ${v.at.id}` : v.onBridge ? 'on a bridge over a crack, where there is room for one' : Math.abs(v.speed) < 1 ? 'standing on the track' : 'driving along the track'
  const lines = [`I am ${where}, carrying ${cup(v.drops, v.capacity)}.`]
  if (v.toward) lines.push(`I am heading for ${placeName(v.toward)}.`)
  for (const o of v.seen.slice(0, 3)) {
    const lane = o.inMyLane ? 'in my lane ahead' : 'nearby but not in my way'
    const motion = Math.abs(o.speed) < 1 ? 'standing still' : o.coming ? 'coming toward me' : 'moving'
    lines.push(`${o.name} is ${lane}, ${far(o.distance)}, ${motion}${o.onBridge ? ' on a bridge' : ''}, carrying ${o.drops === null ? 'nothing' : cup(o.drops)}.`)
  }
  if (v.wells[0]) lines.push(`The nearest well, ${v.wells[0].id}, holds ${v.wells[0].drops} drops.`)
  if (v.pots.length) lines.push('Pots: ' + v.pots.slice(0, 4).map((p) => `${p.id} ${p.moisture === 0 ? 'is dry' : p.moisture >= p.capacity ? 'is full' : p.moisture <= 3 ? 'is thirsty' : 'is moist'}`).join(', ') + '.')
  for (const h of v.heard.slice(0, 3)) lines.push(`I heard "${h.pattern}" ${h.age < 2 ? 'just now' : `${Math.round(h.age)} s ago`}${h.from ? ` from ${h.from}` : ''}.`)
  return lines.join(' ')
}

// ------------------------------------------------------------------ the terrarium
export function createTerrarium({ state = null, seed = 1, log = () => {}, model = true, scheduler = null, slots = { local: 3, frontier: 2 } } = {}) {
  const s = state ?? bench.fresh(seed)
  s.speech ??= []
  s.cards ??= structuredClone(citizens)
  s.failures ??= []
  s.calls ??= []
  s.programs ??= {}
  s.memory ??= {}
  s.thinking = {}
  s.done = []
  s.news = []
  for (const b of Object.values(s.bodies)) b.action = null // a saved world resumes with nothing in progress
  const water = bench.total(s) - s.refilled
  const sched = model ? scheduler ?? createScheduler({ kinds, tiers: modelTiers(), slots, log }) : null
  const live = new Map()
  let serial = 0
  let closed = false

  const name = (id) => (id === 'hand' ? 'the Gardener' : s.bodies[id]?.name ?? id)
  const card = (id) => s.cards[id] ?? plainCard(name(id))
  const mem = (id) => (s.memory[id] ??= { notes: [], heard: [] })
  const program = (id) => s.programs[id]?.at(-1)
  const event = (kind, data) => s.events.push({ n: ++s.serial, t: +s.t.toFixed(3), kind, ...data })
  function remember(id, note) {
    const n = mem(id).notes
    note = String(note).slice(0, 300)
    // The same note again only counts up: a memory, not a log.
    if (n.at(-1)?.text === note) return Object.assign(n.at(-1), { t: +s.t.toFixed(1), times: (n.at(-1).times ?? 1) + 1, note: `${note} (${(n.at(-1).times ?? 1) + 1} times)` })
    n.push({ t: +s.t.toFixed(1), note, text: note })
    if (n.length > NOTES) n.splice(0, n.length - NOTES)
  }
  const idOf = (who) => {
    const w = String(who ?? '').trim().toLowerCase()
    if (!w) return null
    if (w === 'gardener' || w === 'the gardener') return 'hand'
    return Object.values(s.bodies).find((b) => b.id === w || b.name.toLowerCase() === w)?.id ?? null
  }
  const context = (id) => ({
    me: card(id), view: describe(sense(id)), notes: mem(id).notes.slice(-14).map((n) => n.note), heard: mem(id).heard.slice(-6), mechanics,
  })
  const sense = (id) => {
    const v = bench.sense(s, id)
    for (const h of v.heard) h.from = h.from ? name(h.from) : null
    return v
  }

  /** Start (or restart) a machine's current program in a fresh sandbox. */
  async function start(id) {
    live.get(id)?.actor?.dispose()
    if (!s.programs[id]?.length) s.programs[id] = [{ n: 1, at: +s.t.toFixed(2), source: founders, summary: "the founders' program: fetch water, carry it to the driest pot, think when stuck", from: 'founders' }]
    const p = program(id)
    const life = { id, actor: null, pending: new Map(), outstanding: 0, lastIdle: -Infinity, lastBusy: s.t, errors: [], n: p.n }
    live.set(id, life)
    if (s.bodies[id]?.action) s.bodies[id].action = null
    try {
      const actor = await createActor(p.source, { methods: METHODS, prefix: prefix(name(id)), call: (m, args) => host(life, m, args), onError: (message, ev) => failed(life, message, ev) })
      if (live.get(id) !== life || closed) return actor.dispose()
      life.actor = actor
    } catch (error) {
      failed(life, error.message, 'start')
    }
  }

  function host(life, method, args) {
    const id = life.id
    if (live.get(id) !== life) return null
    if (method === 'look') return sense(id)
    if (method === 'recall') return mem(id).notes.map((n) => n.note)
    if (method === 'remember') return remember(id, args[0]), null
    if (method === 'say') return speak(id, idOf(args[1]), String(args[0] ?? '')), null
    if (method === 'signal') return bench.signal(s, id, String(args[0] ?? '')), null
    const gid = ++serial
    life.outstanding++
    if (ACTIONS.has(method)) {
      const a = method === 'goTo' ? { place: String(args[0]), speed: Number(args[1]?.speed) || undefined } : method === 'wait' ? { seconds: Number(args[0]) || 0 } : {}
      const aid = bench.begin(s, id, method, a)
      life.pending.set(aid, gid)
      queueMicrotask(flush)
    } else if (method === 'think') think(life, gid, String(args[0] ?? ''), Array.isArray(args[1]) ? [...new Set(args[1].map(String))] : null)
    else if (method === 'rewrite') rewrite(life, gid, String(args[0] ?? ''))
    return gid
  }
  /** Answer a pending call. Always later than now: a call answered at once (no mind to ask) must not settle before
   *  the program has started waiting for it. */
  function settle(life, gid, value) {
    queueMicrotask(() => {
      life.outstanding = Math.max(0, life.outstanding - 1)
      life.lastBusy = s.t
      if (live.get(life.id) !== life || !life.actor) return
      try {
        life.actor.settle(gid, value)
      } catch (error) {
        failed(life, error.message, null)
      }
      flush()
    })
  }
  function emit(life, ev, payload) {
    if (!life.actor) return
    try {
      life.actor.emit(ev, payload)
    } catch (error) {
      failed(life, error.message, ev)
    }
  }

  let flushing = false
  /** Deliver what the world did: ended actions settle their promises, news reaches the listeners. */
  function flush() {
    if (flushing || closed) return
    flushing = true
    try {
      while (s.done.length || s.news.length) {
        for (const d of s.done.splice(0)) {
          const life = live.get(d.body)
          const gid = life?.pending.get(d.id)
          if (gid == null) continue
          life.pending.delete(d.id)
          settle(life, gid, d.result)
        }
        for (const n of s.news.splice(0)) {
          if (n.event === 'born') born(n.body)
          else { const life = live.get(n.body); if (life) emit(life, n.event, n.payload) }
        }
      }
    } finally {
      flushing = false
    }
  }
  /** A machine with no action in progress hears "idle"; again after a few quiet seconds if it still does nothing. */
  function idle() {
    for (const life of live.values()) {
      if (!life.actor) continue
      const b = s.bodies[life.id]
      if (b.action || life.pending.size || life.rewriting) { life.lastBusy = s.t; continue }
      const quiet = life.lastIdle > life.lastBusy
      if (s.t - Math.max(life.lastIdle, life.lastBusy) >= (quiet ? 3 : 0.3)) {
        life.lastIdle = s.t
        emit(life, 'idle', null)
      }
    }
  }

  async function think(life, gid, question, options) {
    const id = life.id
    let answer = options?.[0] ?? ''
    if (sched && question && !(options && options.length === 1)) {
      s.thinking[id] = { kind: 'think', question, since: +s.t.toFixed(2) }
      const started = Date.now()
      try {
        const input = { ...context(id), question, options: options ?? [] }
        const out = options?.length ? await sched.run('choose', input, { priority: NEAR }) : { value: await sched.run('ponder', input, { priority: NEAR }) }
        answer = String(out.value ?? '')
        s.calls.push({ t: +s.t.toFixed(2), mind: id, kind: 'think', question, options, answer, probabilities: out.probabilities ?? null, ms: Date.now() - started })
        if (s.calls.length > 80) s.calls.splice(0, 20)
        event('thought', { body: id, question, answer })
      } catch (error) {
        log(`${id} think: ${error.message}`)
      } finally {
        if (s.thinking[id]?.question === question) delete s.thinking[id]
      }
    }
    settle(life, gid, answer)
  }

  async function rewrite(life, gid, reason) {
    const id = life.id
    if (!sched) return settle(life, gid, { ok: false, reason: 'My mind is asleep.' })
    if (life.rewriting) return settle(life, gid, { ok: false, reason: 'I am already rewriting my program.' })
    life.rewriting = true
    s.thinking[id] = { kind: 'rewrite', question: reason, since: +s.t.toFixed(2) }
    event('rewriting', { body: id, reason })
    let problems = []
    try {
      let input = { ...context(id), reason, manual: contract, current: program(id).source }
      for (let attempt = 0; attempt < 2; attempt++) {
        const started = Date.now()
        const draft = await sched.run('author', input, { tier: authorTier(), priority: STORY })
        problems = await checkProgram(draft.source)
        s.calls.push({ t: +s.t.toFixed(2), mind: id, kind: 'rewrite', question: reason, answer: draft.summary, problems, ms: Date.now() - started })
        if (!problems.length) {
          const n = s.programs[id].length + 1
          s.programs[id].push({ n, at: +s.t.toFixed(2), source: draft.source, summary: draft.summary, reason, from: name(id) })
          remember(id, `I rewrote my program (version ${n}) because ${reason} Now: ${draft.summary}`)
          event('rewrote', { body: id, version: n, summary: draft.summary, reason })
          life.rewriting = false
          await start(id) // the old program ends here; its pending promises never settle
          return
        }
        input = { ...input, reason: `${reason} (Your last program had these problems: ${problems.slice(0, 3).join(' ')})` }
      }
      remember(id, `I tried to rewrite my program because ${reason} but it did not work: ${problems[0]}`)
      event('rewrite-failed', { body: id, reason, problem: problems[0] })
    } catch (error) {
      problems = [error.message]
      log(`${id} rewrite: ${error.message}`)
    } finally {
      life.rewriting = false
      if (s.thinking[id]?.kind === 'rewrite') delete s.thinking[id]
    }
    settle(life, gid, { ok: false, reason: problems[0] ?? 'My mind could not write it.' })
  }

  /** A program that keeps failing goes back to the version before it, and the machine remembers why. */
  function failed(life, message, ev) {
    const id = life.id
    if (live.get(id) !== life) return
    s.failures.push({ body: id, version: life.n, t: +s.t.toFixed(2), event: ev, message })
    if (s.failures.length > 60) s.failures.splice(0, 20)
    remember(id, `My program (version ${life.n}) failed${ev && ev !== 'start' ? ` in its ${ev} listener` : ''}: ${message}`)
    event('program-failed', { body: id, version: life.n, message })
    life.errors.push(s.t)
    const recent = life.errors.filter((t) => s.t - t < 60).length
    const list = s.programs[id]
    if ((recent >= 3 || ev === 'start' || !life.actor) && list.length > 1) {
      const back = list.findLast((p) => p.n < life.n && !p.rollback) ?? list[0]
      list.push({ ...back, n: list.length + 1, at: +s.t.toFixed(2), summary: `back to version ${back.n} after version ${life.n} kept failing`, rollback: life.n })
      remember(id, `Version ${life.n} of my program kept failing, so I went back to version ${back.n}.`)
      start(id)
    }
  }

  async function born(id) {
    s.cards[id] ??= plainCard(name(id))
    event('arrive-note', { body: id })
    if (sched) {
      try {
        const taken = Object.values(s.bodies).filter((b) => b.id !== id).map((b) => b.name)
        const c = await sched.run('newcomer', { taken, hint: `arrival number ${s.arrived}` }, { priority: IDLE })
        if (c?.name && !taken.includes(c.name) && c.name.length <= 16) {
          s.cards[id] = c
          s.bodies[id].name = c.name
          event('named', { body: id, name: c.name })
        }
      } catch (error) {
        log(`${id} newcomer: ${error.message}`)
      }
    }
    await start(id)
  }

  /** Words spoken aloud: the Gardener is heard everywhere, a machine only nearby. */
  function speak(from, to, words) {
    words = String(words).trim().slice(0, 400)
    if (!words) return
    const line = { t: +s.t.toFixed(2), from, to, text: words }
    s.speech.push(line)
    if (s.speech.length > 200) s.speech.splice(0, 50)
    event('say', { from, to, text: words })
    const at = from === 'hand' ? null : bench.position(s, s.bodies[from])
    for (const life of live.values()) {
      if (life.id === from) continue
      if (at) {
        const p = bench.position(s, s.bodies[life.id])
        if (Math.hypot(p.x - at.x, p.y - at.y) > HEAR) continue
      }
      const h = mem(life.id).heard
      h.push(`${name(from)}${to ? ` to ${name(to)}` : ''}: ${words}`)
      if (h.length > 12) h.splice(0, h.length - 12)
      emit(life, 'hear', { from: name(from), to: to ? name(to) : null, words })
    }
  }

  const ready = Promise.all(Object.keys(s.bodies).map((id) => start(id)))
  return {
    state: s,
    water,
    ready,
    name,
    /** Advance the world by `steps` physics steps, delivering what happened to the machines as it happens. */
    advance(steps = 1) {
      for (let i = 0; i < steps && !closed; i++) {
        bench.step(s)
        flush()
        if (s.tick % 3 === 0) idle()
      }
    },
    talk: (words, to = null) => speak('hand', idOf(to) ?? (s.bodies[to] ? to : null), words),
    lay: (a, b) => bench.layTrack(s, a, b),
    unlay: (a, b) => bench.removeTrack(s, a, b),
    place: (kind, cell) => bench.place(s, kind, cell),
    unplace: (id) => bench.unplace(s, id),
    check: () => bench.check(s, water),
    busy: () => Object.fromEntries([...live].map(([id, l]) => [id, { outstanding: l.outstanding, rewriting: !!l.rewriting }])),
    /** What to keep on disk. */
    saved: () => ({ ...s, thinking: {}, done: [], news: [], events: s.events.slice(-300), calls: s.calls.slice(-30) }),
    async close() {
      closed = true
      for (const l of live.values()) l.actor?.dispose()
      await sched?.close()
    },
  }
}
