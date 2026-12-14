// The republic: the bench, its bodies' controllers and the verified installation of new controller editions.
// Physics steps at 30 Hz; every third step each carrier's installed controller runs once in the routines
// sandbox and its command holds until the next run. A controller that throws is suspended: its previous
// edition comes back, and the failure is kept with its message and the observation that caused it.
import { readFileSync } from 'node:fs'
import { run as runBody, rehearse } from '../routines/sandbox.mjs'
import { typecheck } from '../routines/typecheck.mjs'
import { fresh, step, sense, tie, build, zone, check, total } from './bench.mjs'

const text = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
export const contract = text('./body.d.ts')
export const founders = text('./controllers/carrier.tsbody')
export const CONTROL_EVERY = 3
export const MAX_DEPTH = 3

export const citizens = {
  pip: { name: 'Pip', body: 'three wheels and a tilting tray, excellent balance', idiom: 'talks about roads and wheels as if they were weather', work: 'carries water from the well to the root bed and would rather arrive without a ripple than early' },
  nacre: { name: 'Nacre', body: 'porcelain calipers and precise joints, a weak grip', idiom: 'speaks in measurements and counts things exactly', work: 'carries water and questions any measurement nobody explained' },
  tack: { name: 'Tack', body: 'magnetic feet, a blunt stylus, an unusually good sense of vibration', idiom: 'quiet, and describes things by how they hum', work: 'a newcomer from under the ledger who wants to carry water for the bed' },
}

const COMMAND_KEYS = new Set(['drive', 'brake', 'signal', 'by', 'fill', 'pour', 'pullIn', 'take', 'putDown', 'ask'])
/** Problems with a returned command, one sentence each; empty if it is a Command. */
export function commandProblems(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['Return one Command object, such as { drive: 24 }.']
  const problems = []
  for (const key of Object.keys(value)) if (!COMMAND_KEYS.has(key)) problems.push(`A Command has no "${key}"; see the manual's Command.`)
  if ('drive' in value && !Number.isFinite(value.drive)) problems.push('drive is a number of mm/s.')
  if ('signal' in value && !/^[.-]{1,6}$/.test(String(value.signal))) problems.push('signal is one to six pulses written "." and "-".')
  if ('ask' in value && typeof value.ask !== 'string') problems.push('ask is a question string.')
  return problems
}

/** Invented crossings a draft must handle: the production bench and sense on fictional snapshots. */
export function scenes() {
  const at = (label, arrange, accept) => {
    const s = fresh(99)
    delete s.bodies.nacre
    arrange(s)
    return { label, observation: { sense: sense(s, 'pip'), memory: { conventions: [] }, state: {} }, accept }
  }
  const pip = (s, x, drops) => Object.assign(s.bodies.pip, { x, cup: { drops, capacity: 6 } })
  const other = (s, x, drops, v = 0) => {
    s.bodies.tack = { ...structuredClone(s.arrivals[0].body), x, v, cup: { drops, capacity: 6 } }
  }
  const forward = (c, sign) => (c.drive ?? 0) * sign > 0 && !c.brake
  return [
    at('a clear road with a full cup', (s) => pip(s, 60, 6), (c) => (forward(c, 1) ? null : 'it did not drive toward the bed.')),
    at('an empty cup at the well', (s) => pip(s, -45, 0), (c) => (c.fill ? null : 'it did not fill at the well.')),
    at('a full cup at the bed', (s) => pip(s, 285, 6), (c) => (c.pour ? null : 'it did not pour into the bed.')),
    at('an empty cup on a clear road', (s) => pip(s, 150, 0), (c) => (forward(c, -1) ? null : 'it did not drive back toward the well.')),
    at('someone stopped right in front on the ruler', (s) => (pip(s, 100, 6), other(s, 120, 0)),
      (c) => (forward(c, 1) ? 'it drove into the one in front.' : null)),
    at('someone coming the other way on the ruler', (s) => (pip(s, 100, 6), other(s, 135, 0, -24)),
      (c) => (forward(c, 1) && (c.drive ?? 0) > 12 ? 'it drove at full speed into oncoming traffic.' : null)),
    at('a signal heard from the one in front', (s) => {
      pip(s, 100, 0)
      other(s, 70, 6)
      s.heard.pip = [{ pattern: '..', kind: 'sound', from: 'tack', at: 0 }]
    }, () => null),
  ]
}

/** Problems with a draft controller: the type check, then rehearsal on invented crossings. With `together`, also
 *  the convention test: two carriers that both run the draft, one full and one empty, meet head-on on the ruler. */
export async function verify(source, { together = false } = {}) {
  const typed = typecheck(source, contract, { result: 'Command', name: 'controller' })
  if (typed.length) return typed
  const list = scenes()
  const problems = await rehearse(source, list, {
    name: 'controller',
    accept: (value, scene) => commandProblems(value)[0] ?? list.find((x) => x.label === scene.label).accept(value),
  })
  if (problems.length || !together) return problems
  return (await meetsItself(source)) ? [] : [MEETS_ITSELF]
}

export const MEETS_ITSELF = 'If every carrier ran this code, a carrier with water and an empty one that meet on the ruler would still be stuck after 40 s: both waited or both gave way. Make sure that in each meeting exactly one of them goes.'

/** Two carriers running the same controller, the opening's crossing: does a drop reach the bed within 40 s? */
export async function meetsItself(source, seconds = 40) {
  const r = createRepublic({ seed: 3 })
  r.state.arrivals = []
  for (const id of ['pip', 'nacre']) r.install(id, { source, summary: 'rehearsal' })
  for (let i = 0; i < seconds * 10 && !r.state.ledger.delivered; i++) await r.advance(3)
  return r.state.ledger.delivered > 0
}

export function createRepublic({ seed = 1, log = () => {} } = {}) {
  const s = fresh(seed)
  Object.assign(s, { failures: [], speech: [], conversation: {}, calls: [], thinking: {} })
  const water = total(s)
  const listeners = new Set()
  const editionOf = (id) => s.editions[id]?.at(-1)
  function install(id, edition) {
    const list = (s.editions[id] ??= [])
    const e = { n: list.length + 1, at: +s.t.toFixed(2), author: id, ...edition }
    list.push(e)
    s.controllerState[id] = {}
    const memory = (s.memory[id] ??= {})
    if (edition.conventions) memory.conventions = merge(memory.conventions ?? [], edition.conventions)
    s.events.push({ n: ++s.serial, t: +s.t.toFixed(3), kind: 'install', body: id, edition: e.n, summary: e.summary ?? '' })
    return e
  }
  const ensure = (id) => {
    if (s.bodies[id]?.kind === 'carrier' && !s.editions[id]) install(id, { source: founders, summary: "the founders' carrier", from: 'founders' })
    s.memory[id] ??= {}
  }
  async function control() {
    for (const b of Object.values(s.bodies)) {
      if (b.kind !== 'carrier') continue
      ensure(b.id)
      const e = editionOf(b.id)
      const observation = { sense: sense(s, b.id), memory: structuredClone(s.memory[b.id]), state: s.controllerState[b.id] ?? {} }
      try {
        const out = await runBody(e.source, observation, { name: 'controller', seed: s.tick, steps: 2000 })
        if (out.kind !== 'done') throw Error('A controller never waits: return a safe command with ask instead of ctx.decide.')
        const problems = commandProblems(out.value)
        if (problems.length) throw Error(problems[0])
        s.controllerState[b.id] = out.state ?? {}
        s.commands[b.id] = out.value
      } catch (error) {
        const list = s.editions[b.id]
        s.failures.push({ body: b.id, edition: e.n, t: +s.t.toFixed(2), message: error.message, sense: observation.sense })
        s.events.push({ n: ++s.serial, t: +s.t.toFixed(3), kind: 'controller-failed', body: b.id, edition: e.n, message: error.message })
        s.commands[b.id] = { brake: true }
        if (list.length > 1) {
          list.push({ ...list.at(-2), n: list.length + 1, at: +s.t.toFixed(2), summary: `back to edition ${list.at(-2).n} after a failure`, rollback: e.n })
          s.controllerState[b.id] = {}
        }
        log(`${b.id} controller edition ${e.n} failed: ${error.message}`)
      }
    }
  }
  /** Advance by `steps` physics steps, running controllers at their rate. */
  async function advance(steps = 1) {
    for (let i = 0; i < steps; i++) {
      if (s.tick % CONTROL_EVERY === 0) await control()
      step(s)
      for (const ask of s.asks.splice(0)) {
        ;(s.memory[ask.body] ??= {}).asked = { question: ask.question, t: +s.t.toFixed(2) }
        for (const f of listeners) f({ kind: 'ask', body: ask.body, question: ask.question, sense: ask.sense, edition: editionOf(ask.body).n })
      }
      for (const e of s.events.slice(-12)) if (e.kind === 'heard' && e.t > s.t - 0.05 && !e.routed) {
        e.routed = true
        for (const f of listeners) f({ kind: 'heard', body: e.body, pattern: e.pattern, from: e.from, signal: e.signal })
      }
      for (const e of s.events.slice(-12)) if (e.kind === 'arrive' && !e.routed) {
        e.routed = true
        ensure(e.body)
      }
    }
  }
  const hand = (command) => (s.commands.hand = { ...(s.commands.hand ?? {}), ...command })
  /** Words spoken aloud: everyone near hears them; the addressed listener's mind receives them. */
  // A line reaches the listener's mind unless it is a reply that needs no answer (an acceptance or a refusal);
  // each forwarded answer is one level deeper, and an exchange ends after MAX_DEPTH levels.
  function speak(from, to, words, { pointing = [], offered = null, conventions = [], depth = 0, answer = true, asking = false } = {}) {
    const line = { t: +s.t.toFixed(2), from, to, text: String(words).slice(0, 400), pointing, offered: !!offered }
    s.speech.push(line)
    s.events.push({ n: ++s.serial, t: +s.t.toFixed(3), kind: 'say', from, to, text: line.text })
    const key = [from, to].sort().join('|')
    ;(s.conversation[key] ??= []).push(`${s.bodies[from]?.name ?? from}: ${line.text}`)
    s.conversation[key] = s.conversation[key].slice(-6)
    if (to && s.bodies[to]?.kind === 'carrier' && answer && depth < MAX_DEPTH)
      for (const f of listeners) f({ kind: 'words', body: to, from, words: line.text, pointing, offered, conventions, depth, asking })
  }
  return {
    state: s,
    water,
    advance,
    install,
    editionOf,
    on: (f) => listeners.add(f),
    check: () => check(s, water),
    drive: (v) => hand({ drive: v, brake: v === 0 }),
    take: (name) => hand({ take: name }),
    putDown: () => hand({ putDown: true }),
    signal: (pattern, by = 'sound') => hand({ signal: pattern, by }),
    tie: (object, target) => tie(s, object, target),
    build: (what) => build(s, what),
    speak,
    zone: (id) => zone(s, s.bodies[id]),
  }
}

// --- the opening chapter: one objective, a win and a gentle loss, measured on the exact ledger -------------
// No solution flag: any way of getting water into the bed counts (carried, or by a wick the player built).
export const GOAL = 12
export const DRY_LIMIT = 60 // seconds the bed may stay at moisture 0 before the seedling is lost: room for a slow mind to rewrite its code

export const newStory = (goal = GOAL) => ({ goal, started: false, outcome: null, at: null, dryFrom: null, seen: 0, carried: {} })

/** The chapter after the world's latest steps: counts drops each body poured and decides the outcome once. */
export function chapter(s, story) {
  const next = { ...story, carried: { ...story.carried } }
  for (const e of s.events) {
    if (e.n <= story.seen) continue
    if (e.kind === 'pour') next.carried[e.body] = (next.carried[e.body] ?? 0) + 1
    next.seen = e.n
  }
  if (story.outcome) return next
  next.dryFrom = s.bed.moisture <= 0 ? (story.dryFrom ?? +s.t.toFixed(2)) : null
  if (s.ledger.delivered >= story.goal) Object.assign(next, { outcome: 'won', at: +s.t.toFixed(2) })
  else if (next.dryFrom != null && s.t - next.dryFrom >= DRY_LIMIT) Object.assign(next, { outcome: 'lost', at: +s.t.toFixed(2) })
  return next
}

/** What the founders' code alone delivers by each whole second (no minds, nobody teaching), for comparison. */
export async function baseline(seed, seconds = 400, { yieldEvery = 5 } = {}) {
  const r = createRepublic({ seed })
  const curve = [0]
  for (let i = 1; i <= seconds; i++) {
    await r.advance(30)
    curve.push(r.state.ledger.delivered)
    if (i % yieldEvery === 0) await new Promise((done) => setImmediate(done))
  }
  return curve
}

function merge(old, added) {
  const out = old.filter((c) => !added.some((a) => a.pattern === c.pattern))
  return [...out, ...added]
}
