import { rememberFact } from './memory.mjs'
import { validateCue, conviction, revise } from './cognition.mjs'
import { landmarks, reachable } from './public/paths.mjs'
import { cast, actorEvents, queue } from './actors.mjs'
import { transfer, checkAddress } from './possessions.mjs'
import { learn, reader } from './books.mjs'
import { reference, compile, pulse } from './charter.mjs'
import { sites, objects, sight } from './public/valley.mjs'

export const buildingEvents = ['onWatch', 'onWeatherChanged', 'onEnter', 'onLeave', 'onVisit']
export const starter = {
  onReceive: reader,
  onHear: 'if(event.voice.understood) ctx.state.lastVoice=event.voice.speaker',
  onAddressed: 'ctx.state.addressed=event.voice.text',
  onGift: 'ctx.state.benefactor=event.from',
  onExhaustion: 'if(ctx.fatigue>=8)return ctx.play({title:"Recover",act:"rest"})',
  onHungry: 'if(ctx.food<3&&ctx.acts.includes("load"))return ctx.play({title:"Fill pack",act:"load"})',
  onTimer: 'ctx.state.reminder=event.text',
  onArrival: 'ctx.state.lastArrival=event.at',
  onWeatherChanged: 'ctx.state.rain=event.weather==="Rain"',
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
        methods.onWatch = 'await this.grind(this.weather==="Rain"?4:2)'
        methods.onEnter = 'await this.post("Welcome, "+event.visitor+". The wheel is turning.")'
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
                  'When rain falls, the wheel can grind four grain in a watch. In fair weather it can manage two. Markets bring grain at dawn. Load food before the store runs dry.',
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
export function reminders(s, a, turn, event) {
  const timers = turn.timers ?? []
  if (
    !Array.isArray(timers) ||
    timers.some((t) => !t || typeof t !== 'object') ||
    !timers.every((t) =>
      'belief' in t
        ? !!conviction(t.belief)
        : 'note' in t
          ? typeof t.note === 'string' && !!t.note.trim()
          : Number.isSafeInteger(t.beats) &&
            t.beats > 0 &&
            (t.resume === true ? !!event : typeof t.text === 'string'),
    )
  )
    throw Error('Use a positive whole number of beats and reminder text.')
  for (const t of timers) if (t.goal !== undefined || t.cue !== undefined) validateCue(t.goal, t.cue, sites)
  for (const t of timers) {
    if (t.belief) {
      revise(s, a, t.belief)
      continue
    }
    if (t.note) {
      rememberFact(s, a, 'note', t.note)
      continue
    }
    const due = s.t * 4 + s.beat + t.beats
    if (t.resume) queue(s, a, event.name, { ...event, due, progress: t.progress, goal: t.goal, cue: t.cue })
    else queue(s, a, 'onTimer', { due, text: t.text })
  }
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
export function checkInteraction(v, p) {
  const i = p.interact
  if (!i) return
  const ref = [...v.objects, ...v.possessions, ...v.nearbyItems].find((o) => o.id === i.id)
  if (
    !ref ||
    ref.version !== i.version ||
    !Object.hasOwn(ref.grants, i.method) ||
    !['enter', 'leave', 'visit', 'use', 'pass', 'lend', 'study', 'put', 'take', 'approach'].includes(i.method)
  )
    throw Error('Refresh the object and choose an available operation.')
  if (
    p.approach ||
    (p.step ?? v.here) !== v.here ||
    (p.act ?? 'rest') !== (i.method === 'use' ? ref.act : 'rest')
  )
    throw Error('Allow one physical interaction per watch.')
  if (i.method === 'pass' || i.method === 'lend') {
    checkAddress(i.delivery)
    if (!v.visible.some((b) => b.id === i.to && b.id !== v.id && b.distance <= 4))
      throw Error('Stand within reach of the recipient.')
  }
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
      watch: s.t,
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
      watch: s.t,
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
export function resume(s, owner, task, answers) {
  if (!task.pending) return true
  const { key, input } = task.pending
  if (!answers.has(key)) return false
  const value = answered(s, owner, input, answers.get(key))
  task.replies = [...(task.replies ?? []).filter((r) => r.key !== input.key), { key: input.key, value }]
  delete task.pending
  return true
}
export function suspend(s, task, owner, turn) {
  task.pending = {
    key: task.id + '-' + s.t + '-' + s.beat,
    since: s.t * 4 + s.beat,
    input: inquiry(s, owner, turn, task.event),
  }
}
export async function resumeFixtures(s, answers) {
  for (const o of s.fixtures) {
    const prior = o.events ?? []
    o.events = []
    for (const task of prior) {
      if (task.version !== o.version) continue
      const visitor = task.visitor ? cast(s).find((a) => a.id === task.visitor) : undefined
      if (task.visitor && (!visitor || visitor.at !== o.at || (visitor.inside ?? null) !== task.room))
        continue
      if (!resume(s, o, task, answers)) {
        o.events.push(task)
        continue
      }
      await safelyInvoke(s, o, task.event.name, visitor, task)
    }
  }
}
export async function safelyInvoke(s, o, ...args) {
  try {
    await invoke(s, o, ...args)
    delete o.fault
  } catch (e) {
    o.fault = e.message
  }
}
export async function invoke(s, o, name, a, task) {
  const code = o.methods[name]
  if (!code) return
  const event = task?.event ?? { name, watch: s.t, visitor: a?.name, weather: s.weather }
  const { id, grain } = o
  const turn = await pulse(
    code,
    {
      replies: task?.replies,
      workshop: { id, name: o.name, grain },
      weather: s.weather,
      event,
      state: o.state,
    },
    name,
  )
  if (turn.kind === 'ask') {
    if (!task) {
      s.serial = (s.serial ?? 0) + 1
      task = { id: o.id + '#' + s.serial, event, version: o.version, visitor: a?.id, room: a?.inside ?? null }
    }
    suspend(s, task, o, turn)
    ;(o.events ??= []).push(task)
    return
  }
  if (!turn.state || typeof turn.state !== 'object' || Array.isArray(turn.state))
    throw Error('Keep fixture state in an object.')
  let used = 0,
    notice = o.notice,
    dry = false
  for (const e of turn.effects) {
    if (e.kind === 'grind' && Number.isSafeInteger(e.amount) && e.amount >= 0)
      used += Math.min(grain - used, e.amount)
    else if (e.kind === 'post' && typeof e.text === 'string') notice = e.text
    else if (e.kind === 'dry' && a) dry = true
    else throw Error('Use whole grain, text notices or dry a present visitor.')
  }
  o.state = turn.state
  o.notice = notice
  o.grain -= used
  if (used) s.stores[o.at] = (s.stores[o.at] ?? 0) + used
  if (dry) a.wetness = 0
}
export async function interact(s, a, i) {
  if (['pass', 'lend', 'put', 'take'].includes(i.method)) return transfer(s, a, i)
  if (i.method === 'study') {
    const book = a.pack.find((b) => b.id === i.id && b.version === i.version && b.kind === 'book')
    if (!book) throw Error('Choose a book still in your pack.')
    rememberFact(s, a, 'lesson', book.title + ' · ' + book.verse)
    return learn(a, book)
  }
  const o = s.fixtures.find((o) => o.id === i.id)
  const name = { enter: 'onEnter', leave: 'onLeave', visit: 'onVisit' }[i.method]
  if (!name) return
  if (i.method === 'enter') a.inside = o.id
  if (i.method === 'leave') delete a.inside
  await safelyInvoke(s, o, name, a)
  queue(s, a, name, { at: o.id })
}
export async function calendar(s) {
  const weather = ['Clear', 'Rain', 'Rain', 'Mist', 'Clear', 'Clear', 'Rain', 'Mist'][(s.t - 1) % 8]
  const changed = s.weather !== weather
  s.weather = weather
  for (const o of s.fixtures) {
    if (changed) await safelyInvoke(s, o, 'onWeatherChanged')
    await safelyInvoke(s, o, 'onWatch')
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
    queue(s, a, 'onWatch')
  }
}
