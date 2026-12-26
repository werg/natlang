// A person's program: the routine and the event methods written for them, compiled into one long-lived actor
// (routines/sandbox.mjs createActor). This file holds the guest side of that actor (the live scene, references
// whose methods act, practice of learned scripts), the program assembly, the manuals the authors read, and the
// starting programs of the valley's people.
import { interfaceMethods } from '@natlang/node'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

export const contract = readFileSync(new URL('life.d.ts', import.meta.url), 'utf8')
const describe = Object.fromEntries(
  ['Person', 'Fixture', 'Me', 'Possession'].map((name) => [name, interfaceMethods(contract, name)]),
)
export function reference(type, fields, scope, names) {
  return { ...fields, scope, grants: describe[type](['describe', 'methods', ...names]) }
}

/** Check one method body on its own, so a syntax error names the method it is in. */
export function compile(body) {
  const built = ts.transpileModule('async function method(this: Me, event: EventData) {\n' + body + '\n}', {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  })
  if (built.diagnostics?.length)
    throw Error('Charter syntax · ' + ts.flattenDiagnosticMessageText(built.diagnostics[0].messageText, ' '))
  return built.outputText
}

// Runs inside the actor, once, before the methods are registered. `me` is the actor's host interface.
function guest(me, kind) {
  const gone = {
    play: 'Act directly instead: await this.travelTo(place), await bell.use(), await person.tell(words). Return when there is nothing more to do.',
    wait: 'To let time pass, await this.wait(seconds); to stop for now, return.',
    follow: 'Use await this.follow(person, distance).',
    circuit: 'Use await this.circuit(places).',
    stop: 'Use await this.stop().',
    self: 'The person is this (also me).',
    practice: 'Use await this.practice(bookId).',
    ask: 'Use await this.decide(key, question, options, evidence).',
    event: 'The event is the method’s parameter: event.',
    watch: 'Time is counted in hours: ctx.hour, and ctx.untilBell seconds until this hour’s contest.',
    beat: 'Time is counted in hours: ctx.hour, and ctx.untilBell seconds until this hour’s contest.',
    steps: 'Use ctx.roads[ctx.here] for the neighbouring places, or await this.travelTo(place) for any mapped place.',
    intentions: 'Store pending goals in ctx.state or await your next action directly.',
    receivers: 'Use ctx.visible for people beside you.',
  }
  const goneMethods = {
    intend: 'Await your actions directly, or use this.remind(seconds, text) and onTimer.',
    resumeIn: 'Use await this.wait(seconds) or this.remind(seconds, text).',
  }
  const decide = me.decide
  me.decide = async (...args) => {
    const answer = await decide(...args)
    if (answer && typeof answer === 'object' && answer.__error) throw new Error(answer.__error)
    return answer
  }
  me.state = me.__state()
  const ACTIONS = ['say', 'command', 'travelTo', 'follow', 'circuit', 'stop', 'approach', 'rest', 'drill', 'load', 'recruit', 'claim', 'give', 'write', 'bind', 'wait', '__tell', '__fixture', '__item']
  function bind(ref, operations) {
    const target = { ...ref }
    const available = {
      async describe() {
        return ref.name + ' · ' + ref.at + ' · ' + ref.scope
      },
      async methods() {
        return { ...ref.grants }
      },
      ...operations,
    }
    for (const name of Object.keys(ref.grants ?? {})) if (Object.hasOwn(available, name)) target[name] = available[name]
    return target
  }
  // References act through the body that holds them.
  function wrap(v, self) {
    if (kind !== 'person') return v
    v.visible = (v.visible ?? []).map((p) =>
      bind(p, { approach: () => self.approach(p.id), tell: (text, volume) => self.__tell(p.id, text, volume) }),
    )
    const portable = (o) =>
      bind(o, {
        async open() {
          return o.text ?? [o.verse, o.hook, o.body].filter(Boolean).join('\n')
        },
        put: () => self.__item('put', o.id, o.version),
        take: () => self.__item('take', o.id, o.version),
        study: () => self.__item('study', o.id, o.version),
        lend: (person) => self.__item('lend', o.id, o.version, person?.id ?? person),
        pass: (person, delivery) => self.__item('pass', o.id, o.version, person?.id ?? person, delivery),
      })
    v.possessions = (v.possessions ?? []).map(portable)
    v.nearbyItems = (v.nearbyItems ?? []).map(portable)
    v.objects = (v.objects ?? []).map((o) => {
      const act = (method) => () => self.__fixture(o.id, method)
      return bind(o, {
        approach: act('approach'),
        use: act('use'),
        visit: act('visit'),
        enter: act('enter'),
        leave: act('leave'),
        async inspect() {
          return { ...o }
        },
      })
    })
    return v
  }
  // One running call (the routine, an event method, a practised page): its own `this`, whose actions are marked
  // as its own, and its own view of the present. `key` maps a judgment key to the page it reads.
  function body(by, event, key = (k) => k) {
    const self = Object.create(me)
    for (const m of ACTIONS)
      if (me[m])
        self[m] = (...args) => {
          me.__by(by)
          return me[m](...args)
        }
    self.decide = (k, question, options, evidence) => me.decide(key(k), question, options, evidence, event?.name)
    let cache = null,
      seen = -1
    const now = () => {
      const n = me.__version()
      if (n !== seen) {
        cache = wrap(me.__scene(), self)
        seen = n
      }
      return cache
    }
    // The scene as getters, each reading the present; retired names throw an error that says what replaced them.
    const ctx = {}
    for (const k of Object.keys(now())) if (k !== 'state') Object.defineProperty(ctx, k, { get: () => now()[k], enumerable: true })
    Object.defineProperty(ctx, 'state', { get: () => me.state, enumerable: true })
    for (const k of Object.keys(gone))
      if (!(k in ctx))
        Object.defineProperty(ctx, k, {
          get() {
            throw new Error('ctx.' + k + ' is gone. ' + gone[k])
          },
        })
    self.__ctx = ctx
    if (kind === 'person') {
      const epistemicApi = {
        query: (filter) => me.__epistemicQuery(filter ?? {}),
        credibility: (personId) => me.__epistemicCredibility(personId),
        contradictions: () => me.__epistemicContradictions(),
        corroborate: (claimOrTopic) => me.__epistemicCorroborate(claimOrTopic),
        assertBelief: (topic, claim, confidence, reason) =>
          me.__epistemicAssertBelief(topic, claim, confidence, reason),
        publishEdition: (title, ruleSummary, opts) =>
          me.__epistemicPublishEdition(title, ruleSummary, opts ?? {}),
      }
      const contractsApi = {
        active: (opts) => me.__contractsActive(opts ?? {}),
        verify: (promiseId) => me.__contractsVerify(promiseId),
      }
      Object.defineProperty(ctx, 'epistemic', { value: epistemicApi, enumerable: true })
      Object.defineProperty(ctx, 'contracts', { value: contractsApi, enumerable: true })
      self.epistemic = epistemicApi
      self.contracts = contractsApi
      self.look = async () => now().visible
      self.listen = async () => now().voices
      self.surroundings = async () => {
        const v = now()
        return [...v.visible.filter((p) => p.id !== v.id), ...v.objects, ...v.nearbyItems, ...v.possessions]
      }
      self.practice = async (id, practised) => {
        if (!Object.hasOwn(pages, id)) throw new Error('Study this living script first.')
        const page = body(by, practised ?? event, (k) => (k === 'verse' ? 'verse/' + id : id + '/' + k))
        return pages[id].call(page, practised ?? { name: 'practice', hour: now().hour })
      }
      for (const [m, hint] of Object.entries(goneMethods))
        self[m] = () => {
          throw new Error('this.' + m + ' is gone. ' + hint)
        }
    }
    if (kind === 'workshop') {
      self.dry = () => me.__dry(event?.visitorId)
      for (const k of ['grain', 'weather', 'name', 'id']) Object.defineProperty(self, k, { get: () => now()[k] })
    }
    return self
  }
  let pages = {}
  function start(methods, learned) {
    pages = learned
    for (const name of Object.keys(methods))
      me.on(name, (event) =>
        Promise.resolve()
          .then(() => methods[name].call(body(name, event), event))
          .finally(() => me.__done(name)),
      )
  }
  return { start }
}

/** The whole program of a person (or, with kind 'workshop', a building), as one source for its actor. */
export function program(o, kind = 'person') {
  const fn = (body) => 'async function (event) { const ctx = this.__ctx;\n' + body + '\n}'
  const methods = { ...(kind === 'person' && o.routine?.trim() ? { free: o.routine } : {}), ...o.methods }
  const pages = kind === 'person' ? Object.values(o.learned ?? {}).filter((b) => b.body?.trim()) : []
  return `const { start: __start } = (${guest.toString()})(me, ${JSON.stringify(kind)})
const __methods = {
${Object.entries(methods)
  .filter(([, body]) => typeof body === 'string' && body.trim())
  .map(([name, body]) => JSON.stringify(name) + ': ' + fn(body))
  .join(',\n')}
}
const __pages = {
${pages.map((b) => JSON.stringify(b.id) + ': ' + fn(b.body)).join(',\n')}
}
__start(__methods, __pages)`
}

export const manual =
  `Write async TypeScript method BODIES following life.d.ts. Each body runs as async function (this: Me, event: EventData) with ctx: Scene in scope; ctx always shows the present. Act by awaiting this or a reference: await this.travelTo(place), await person.tell(words), await bell.use(), await book.lend(person). Query your private belief-revision database with ctx.epistemic.query(filter), ctx.epistemic.credibility(personId), ctx.epistemic.contradictions(), ctx.epistemic.corroborate(claimOrTopic), ctx.epistemic.assertBelief(topic, claim, confidence, reason), and publish verified Living Script editions with ctx.epistemic.publishEdition(title, ruleSummary). Inspect live social compacts with ctx.contracts.active() and ctx.contracts.verify(promiseId). Each action resolves with { ok, reason } when it is finished; a new physical action interrupts the one under way. Return when there is nothing more to do. Handing over bread or things and addressed speech need the other person beside you. Keep a ration for yourself; a pack holds ten. Only direct reports who hear and understand this.command(words) take it as their order. Others may overhear. No imports.
` + contract

export const loopManual = `The routine is a method body that runs whenever the person is free: nothing under way and the routine not already running. Do one stretch of work and return; it runs again soon. It can take as long as it likes: await this.travelTo(ctx.home) walks the whole way. Use ctx.state for private variables. Use ctx.epistemic.query(), ctx.epistemic.credibility(id), ctx.epistemic.contradictions(), ctx.epistemic.corroborate(claimOrTopic), ctx.epistemic.assertBelief(...), ctx.epistemic.publishEdition(title, ruleSummary), and ctx.contracts.active()/verify(id) to reason programmatically over private observations, defeat credibility-laundering disinformation with strict multi-witness cross-corroboration, and publish verified epistemic routines. For a semantic choice use await this.decide("trust", "Believe this report?", ["verify", "accept"], ctx.voices); the person thinks while the valley carries on. The day has four hours of 22 seconds (dawn, noon, dusk, night); at the end of each the bell contest at the bridge is decided for whoever is claiming there, and everyone on duty eats a ration.`

// The starting programs of the valley's people.
function route(brief = '') {
  return `if (ctx.motion) return
if (ctx.state.lastOrder !== ctx.sealed || !ctx.state.destination) {
  ctx.state.destination = await this.decide('duty', 'Which destination fulfills my order or duty?', Object.keys(ctx.roads), { order: ctx.sealed, letters: ctx.letters, bell: ctx.objectiveSite })
  ctx.state.lastOrder = ctx.sealed
}
${brief}
const voices = (await this.listen()).filter((v) => v.understood)
if (ctx.foes && voices.length && !ctx.state.heard) {
  ctx.state.heard = true
  const response = await this.decide('rumour', 'Do these voices warrant caution?', ['hold', 'press'], voices)
  await this.believe('Road voices', response === 'hold' ? 'I should wait for another witness.' : 'The road still calls.', 'likely', voices.at(-1).speaker + ' said ' + voices.at(-1).text)
  if (response === 'hold') {
    await this.say('I want another witness.')
    return
  }
}
if (ctx.food < 3 && ctx.stock) {
  const shop = ctx.objects.find((o) => o.at === ctx.here && ['granary', 'mill'].includes(o.kind))
  if (shop?.approach && !ctx.acts.includes('load')) await shop.approach()
}
if (ctx.food < 3 && ctx.acts.includes('load')) {
  await this.load()
  return
}
if (ctx.food < 2 && ctx.here !== ctx.home) {
  await this.say('We are low on bread.')
  await this.travelTo(ctx.home)
  return
}
if (ctx.here !== ctx.state.destination) {
  await this.say('On to ' + ctx.places[ctx.state.destination] + '.')
  await this.travelTo(ctx.state.destination)
  return
}
const bell = ctx.objects.find((o) => o.kind === 'bell')
if (bell && !bell.use && bell.approach) await bell.approach()
const ready = ctx.objects.find((o) => o.kind === 'bell')
if (ready?.use && ctx.fatigue < 8) {
  await this.say(ctx.state.call || 'Ring the bell for ' + ctx.name + '!', 'shout')
  await ready.use()
}`
}
export const march = route()
export const captain = route(`const present = (await this.look()).filter((b) => b.scope === 'local' && b.superior === ctx.id)
if (present.length && ctx.state.briefed !== ctx.sealed + '|' + ctx.state.destination) {
  ctx.state.briefed = ctx.sealed + '|' + ctx.state.destination
  await this.say('My watch, attend!')
  await this.command(ctx.sealed || 'Meet me at ' + ctx.places[ctx.state.destination] + '.')
}`)
// A retainer without a standing destination drills and waits to hear from their leader.
export const retainer =
  `if (!ctx.sealed && !ctx.state.destination) {
  if (!ctx.state.ready) {
    ctx.state.ready = true
    await this.say('Awaiting my captain’s word.')
  }
  if (ctx.acts.includes('drill') && ctx.fatigue < 6) await this.drill()
  else await this.wait(6)
  return
}
` + march
// Share bread with hungry allies beside me, in proportion to need, keeping two for myself.
const share = `const peers = ctx.visible.filter((b) => b.scope === 'local' && b.id !== ctx.id && b.side === ctx.side && b.food !== undefined)
const hungry = peers.filter((b) => b.food < 4)
const need = hungry.reduce((n, b) => n + 4 - b.food, 0)
const spare = Math.max(0, ctx.food - 2)
for (const b of hungry) {
  const food = Math.floor((4 - b.food) * Math.min(1, spare / need))
  if (food > 0) await this.give(b, food, ctx.sealed || 'Rations from the baggage train')
}
`
export const carrier = `if (ctx.motion) return
if (ctx.sealed && ctx.state.lastOrder !== ctx.sealed) {
  ctx.state.lastOrder = ctx.sealed
  return
}
if (ctx.here === ctx.home && ctx.food < 6 && ctx.stock) {
  const shop = ctx.objects.find((o) => o.at === ctx.home && o.kind === 'granary')
  if (shop?.approach && !ctx.acts.includes('load')) await shop.approach()
}
if (ctx.here === ctx.home && ctx.food < 6 && ctx.acts.includes('load')) {
  await this.say('Fresh loaves for the road.')
  await this.load()
  return
}
if (ctx.here === ctx.home) ctx.state.returning = false
if (ctx.here === ctx.objectiveSite || ctx.food < 3) ctx.state.returning = true
const goal = ctx.state.returning ? ctx.home : ctx.objectiveSite
if (goal === ctx.here) return
${share}ctx.state.trips = (ctx.state.trips ?? 0) + 1
await this.say('I carry the news.')
await this.travelTo(goal)`
// A marshal chooses where the household gathers each hour and tells the captains in person.
export const marshal = `if (ctx.motion) return
if (ctx.state.planned !== ctx.hour) {
  ctx.state.site = await this.decide('muster', 'Where should our people gather this hour to win the bell?', Object.keys(ctx.roads), { bells: ctx.bells, hour: ctx.hour, voices: ctx.voices.slice(-4), beliefs: ctx.beliefs, memory: ctx.memory })
  ctx.state.planned = ctx.hour
  ctx.state.told = []
}
const captains = (await this.look()).filter((b) => b.scope === 'local' && b.superior === ctx.id && !ctx.state.told.includes(b.id))
if (captains.length) {
  ctx.state.told.push(...captains.map((b) => b.id))
  await this.say('Hear me.')
  await this.command('Gather at ' + ctx.places[ctx.state.site] + '.')
}`
const own = (file) => {
  const code = readFileSync(new URL(file, import.meta.url), 'utf8')
  const start = code.indexOf('{', code.indexOf('export async function'))
  return code.slice(start + 1, code.lastIndexOf('}')).trim()
}
export const villager = own('behaviors/neighbour/routine.ts')
// A person's program as files: what the yard and the Why panel show.
export const programFiles = (a) => ({
  ...Object.fromEntries(
    Object.values(a.learned ?? {}).flatMap((book) => [
      ['library/' + book.id + '/' + (book.hook ?? 'moves') + '.ts', book.body],
      ['library/' + book.id + '/verse.md', book.verse],
    ]),
  ),
  ...(a.verse ? { 'verse.md': a.verse } : {}),
  ...Object.fromEntries(
    Object.entries(a.methods ?? {}).map(([name, body]) => [
      name + '.ts',
      'export async function ' + name + '(this: Me, event: EventData) {\n' + body + '\n}',
    ]),
  ),
  'routine.ts': 'export async function routine(this: Me, event: EventData) {\n' + (a.routine ?? '') + '\n}',
  'life.d.ts': contract,
})
