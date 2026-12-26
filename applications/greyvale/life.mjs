import { rememberFact } from './memory.mjs'
import {
  queryEpistemic,
  credibilityOf,
  detectContradictions,
  corroborateClaim,
  assertBelief,
  publishEdition,
  adoptEdition,
  activeContracts,
  verifyContract,
  epistemicSnapshot,
} from './epistemic.mjs'
import { landmarks, reachable } from './public/paths.mjs'
import { cast, actorEvents, queue } from './actors.mjs'
import { transfer } from './possessions.mjs'
import { learn, reader } from './books.mjs'
import { reference, compile } from './charter.mjs'
import { sites, objects, sight } from './public/valley.mjs'

export {
  queryEpistemic,
  credibilityOf,
  detectContradictions,
  corroborateClaim,
  assertBelief,
  publishEdition,
  adoptEdition,
  activeContracts,
  verifyContract,
  epistemicSnapshot,
}

export function epistemicApiFor(s, a) {
  return {
    epistemic: {
      query: (filter) => queryEpistemic(s, a, filter ?? {}),
      credibility: (personId) => credibilityOf(s, a, personId),
      contradictions: () => detectContradictions(s, a),
      corroborate: (claimOrTopic) => corroborateClaim(s, a, claimOrTopic),
      assertBelief: (topic, claim, confidence, reason) => assertBelief(s, a, topic, claim, confidence, reason),
      publishEdition: (title, ruleSummary, opts) => publishEdition(s, a, title, ruleSummary, opts ?? {}),
    },
    contracts: {
      active: (opts) => activeContracts(s, a, opts ?? {}),
      verify: (promiseId) => verifyContract(s, a, promiseId),
    },
  }
}

export const buildingEvents = ['onHour', 'onWeatherChanged', 'onEnter', 'onLeave', 'onVisit']
export const starter = {
  onReceive: reader,
  onHear: 'if (event.voice.understood) ctx.state.lastVoice = event.voice.speaker',
  onAddressed: 'ctx.state.addressed = event.voice.text',
  onGift: 'ctx.state.benefactor = event.from',
  onExhaustion: 'if (ctx.fatigue >= 8 && ctx.acts.includes("rest")) await this.rest()',
  onHungry: 'if (ctx.food < 3 && ctx.acts.includes("load")) await this.load()',
  onTimer: 'ctx.state.reminder = event.text',
  onArrival: 'ctx.state.lastArrival = event.at',
  onWeatherChanged: 'ctx.state.rain = event.weather === "Rain"',
}
export function bodies(methods = {}, building = false) {
  const result = {}
  for (const [name, body] of Object.entries(methods)) {
    if (!(building ? buildingEvents : actorEvents).includes(name) || typeof body !== 'string')
      throw Error('Use a listed event name and a method body.')
    if (!body.trim()) continue
    compile(body)
    result[name] = body
  }
  return result
}
export function installations() {
  return Object.keys(sites).flatMap((at) => {
    return objects(at).map((o) => {
      const methods = {}
      if (o.kind === 'mill') {
        methods.onHour = 'await this.grind(this.weather === "Rain" ? 4 : 2)'
        methods.onEnter = 'await this.post("Welcome, " + event.visitor + ". The wheel is turning.")'
      }
      if (o.kind === 'granary') methods.onVisit = 'await this.post("Stores checked by "+event.visitor)'
      if (o.kind === 'hall' || o.kind === 'yard') methods.onVisit = 'await this.dry()'
      return {
        ...o,
        at,
        version: 1,
        methods,
        state: {},
        notice: '',
        pack: [
          o.kind === 'mill'
            ? {
                id: 'wheel-' + o.id,
                title: 'A Voice in the Wheel',
                verse:
                  'When rain falls, the wheel can grind four grain in an hour. In fair weather it can manage two. Markets bring grain at dawn. Load food before the store runs dry.',
              }
            : o.kind === 'yard'
              ? {
                  id: 'ink-' + o.id,
                  title: 'The Lantern Keeper’s Primer',
                  verse:
                    'An Animus is born when a scribe binds a thought into lantern glass. Ask it to bind a book with a title and a lesson. A living script changes your daily habits. Read every page before accepting. A courier needs both a name and a destination.',
                }
              : undefined,
        ]
          .filter(Boolean)
          .map((book) => ({ ...book, kind: 'book', version: 1 })),
        grain: o.kind === 'mill' ? 16 : 0,
        building: ['hall', 'mill', 'granary', 'yard'].includes(o.kind),
      }
    })
  })
}
export function initialize(s) {
  s.fixtures ??= installations()
  s.weather ??= 'Clear'
  for (const a of cast(s)) {
    a.methods ??= { ...starter }
    a.events ??= []
    a.pack ??= []
    a.memories ??= {}
  }
}
export function nearby(a, o) {
  return a.at === o.at && (a.inside ?? null) === (o.inside ?? null)
}
export function survey(s, a, acts = []) {
  const result = []
  const doors = landmarks(s.fixtures)
  for (const [index, o] of s.fixtures.entries()) {
    const inside = a.inside === o.id
    if (a.inside && !inside) continue
    const local = reachable(a, doors[index])
    if (
      !local &&
      !sight(a, { ...o, place: { x: doors[index].x / 5, y: doors[index].z / 4 } }, s.t, s.weather)
    )
      continue
    const { id, kind, name, at, version } = o
    const details = { id, kind, name, at, version }
    const grants = !a.inside && !local ? ['approach'] : []
    if (local) {
      grants.push('inspect')
      if (o.act && acts.includes(o.act)) grants.push('use')
      if (o.building) grants.push(inside ? 'leave' : 'enter')
      if (o.methods.onVisit && (!o.building || inside)) grants.push('visit')
      for (const k of ['act', 'lift', 'noise', 'yield', 'market', 'recovery', 'score', 'practice', 'notice'])
        if (o[k] !== undefined) details[k] = o[k]
      if (o.stock) details.remaining = s.stores[o.at]
      if (inside) details.grain = o.grain
    }
    result.push(reference('Fixture', details, inside ? 'inside' : local ? 'local' : 'distant', grants))
  }
  return result
}
// One request for a private judgment, whoever asks: a routine, an event method or a workshop.
// The key names the page: a page the person carries, a learned book's verse, or the general page.
export function inquiry(s, owner, turn, event) {
  const { key, question, options, evidence } = turn
  const pages = Array.isArray(owner.judgments) ? owner.judgments : []
  const rule = pages.includes(key)
    ? ''
    : key.startsWith('verse/')
      ? owner.learned?.[key.slice(6)]?.verse
      : key === 'verse'
        ? event
          ? (owner.methodVerses?.[event.name] ?? owner.verse)
          : owner.verse
        : ''
  return {
    kind: 'judgment',
    page: pages.includes(key) ? key : 'judgment',
    key,
    rule: rule ?? '',
    question,
    options,
    evidence: JSON.parse(JSON.stringify(evidence ?? null)),
    person: {
      name: owner.name,
      oath: owner.oath ?? '',
      lessons: owner.lessons ?? [],
      order: owner.order ?? '',
      here: owner.at,
      hour: s.t,
      beliefs: owner.beliefs ?? [],
    },
  }
}
// An answer arrives as { value, probabilities }. The person keeps it as a recent thought.
export function answered(s, owner, input, answer) {
  const value = answer?.value ?? answer
  if (!input.options.includes(value)) throw Error('Choose a listed response.')
  owner.thoughts = [
    ...(owner.thoughts ?? []),
    {
      hour: s.t,
      question: input.question,
      chosen: value,
      options: input.options.map((o) => ({
        value: o,
        p: answer?.probabilities?.find((x) => x.value === o)?.probability ?? null,
      })),
    },
  ].slice(-8)
  return value
}
// A workshop perceives only itself and the weather.
export function workshopScene(s, o) {
  return { id: o.id, name: o.name, grain: o.grain, weather: s.weather, hour: s.t }
}
// A workshop's powers: grind grain into the store, post a notice, dry a visitor standing inside.
export function workshopDeed(s, o, method, value) {
  if (method === 'grind') {
    if (!Number.isSafeInteger(value) || value < 0) throw Error('Grind a whole number of grain.')
    const used = Math.min(o.grain, value)
    o.grain -= used
    if (used) s.stores[o.at] = (s.stores[o.at] ?? 0) + used
  } else if (method === 'post') {
    if (typeof value !== 'string') throw Error('Post a notice in words.')
    o.notice = value
  } else if (method === '__dry') {
    const a = cast(s).find((b) => b.id === value)
    if (!a || (a.inside ?? null) !== o.id) throw Error('Dry a visitor who is inside.')
    a.wetness = 0
  }
}
export async function interact(s, a, i) {
  if (['pass', 'lend', 'put', 'take'].includes(i.method)) return transfer(s, a, i)
  if (i.method === 'study') {
    const book = a.pack.find((b) => b.id === i.id && b.version === i.version && b.kind === 'book')
    if (!book) throw Error('Choose a book still in your pack.')
    if (book.edition && book.edition.authorId && book.edition.authorId !== a.id) {
      return adoptEdition(s, a, book)
    }
    rememberFact(s, a, 'lesson', book.title + ' · ' + book.verse)
    return learn(a, book, s)
  }
  const o = s.fixtures.find((o) => o.id === i.id)
  const name = { enter: 'onEnter', leave: 'onLeave', visit: 'onVisit' }[i.method]
  if (!name) return
  if (i.method === 'enter') a.inside = o.id
  if (i.method === 'leave') delete a.inside
  queue(s, o, name, { visitor: a.name, visitorId: a.id, weather: s.weather })
  queue(s, a, name, { at: o.id })
}
export function calendar(s) {
  const weather = ['Clear', 'Rain', 'Rain', 'Mist', 'Clear', 'Clear', 'Rain', 'Mist'][(s.t - 1) % 8]
  const changed = s.weather !== weather
  s.weather = weather
  for (const o of s.fixtures) {
    if (changed) queue(s, o, 'onWeatherChanged', { weather })
    queue(s, o, 'onHour', { weather })
  }
  for (const a of cast(s)) {
    const wet = weather === 'Rain' && !a.inside
    a.wetness = Math.max(
      0,
      Math.min(10, a.wetness + (wet ? (a.pack.some((o) => o.kind === 'coat') ? 1 : 3) : -2)),
    )
    if (a.wetness >= 5) a.fatigue = Math.min(10, a.fatigue + 1)
    if (changed) queue(s, a, 'onWeatherChanged', { weather })
    if (a.food < 3) queue(s, a, 'onHungry', { food: a.food })
    if (a.fatigue >= 7) queue(s, a, 'onExhaustion', { fatigue: a.fatigue })
    if (s.t % 4 === 0) queue(s, a, 'onDream')
    queue(s, a, 'onHour')
  }
}
