import { reader } from './books.mjs'
import { reference, compile, pulse } from './charter.mjs'
import { sites, objects, sight } from './public/valley.mjs'

export const actorEvents = [
  'onTimer',
  'onArrive',
  'onLostContact',
  'onBlocked',
  'onBook',
  'onHear',
  'onAddressed',
  'onNoise',
  'onArrival',
  'onWeatherChanged',
  'onHungry',
  'onExhaustion',
  'onGift',
  'onLetter',
  'onWatch',
  'onDream',
  'onEnter',
  'onLeave',
  'onRecognize',
]
export const buildingEvents = ['onWatch', 'onWeatherChanged', 'onEnter', 'onLeave', 'onVisit']
export const starter = {
  onBook: reader,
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
        volume:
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
        grain: o.kind === 'mill' ? 16 : 0,
        building: ['hall', 'mill', 'granary', 'yard'].includes(o.kind),
      }
    })
  })
}
export function initialize(s) {
  s.fixtures ??= installations()
  s.weather ??= 'Clear'
  for (const a of [...s.units, s.player, s.mira].filter(Boolean)) {
    a.methods ??= { ...starter }
    a.events ??= []
    a.books ??= []
    a.memories ??= {}
    a.wetness ??= 0
    for (const letter of a.letters)
      if (!letter.id) {
        s.serial = (s.serial ?? 0) + 1
        letter.id = 'letter-' + s.serial
        letter.version = 1
      }
  }
}
export function queue(s, a, name, data = {}) {
  if (!a.methods?.[name]) return
  s.serial = (s.serial ?? 0) + 1
  a.events.push({ id: a.id + '#' + s.serial, event: { ...data, name, watch: s.t } })
}
export function nearby(a, o) {
  return a.at === o.at && (a.inside ?? null) === (o.inside ?? null)
}
export function reminders(s, a, turn) {
  const timers = turn.timers ?? []
  if (
    !Array.isArray(timers) ||
    !timers.every((t) => Number.isSafeInteger(t.beats) && t.beats > 0 && typeof t.text === 'string')
  )
    throw Error('Use a positive whole number of beats and reminder text.')
  for (const t of timers) queue(s, a, 'onTimer', { due: s.t * 4 + s.beat + t.beats, text: t.text })
}
export function inventory(a) {
  return a.letters.map((o) =>
    reference('Letter', { ...o, at: a.at, name: 'Letter from ' + o.from }, 'owned', ['open', 'pass']),
  )
}
export function survey(s, a, acts = []) {
  const result = []
  for (const o of s.fixtures) {
    const inside = a.inside === o.id
    if (a.inside && !inside) continue
    const local = a.at === o.at
    if (!local && !sight(a, o, s.t, s.weather)) continue
    const { id, kind, name, at, version } = o
    const details = { id, kind, name, at, version }
    const grants = []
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
  const ref = [...v.objects, ...v.possessions].find((o) => o.id === i.id)
  if (
    !ref ||
    ref.version !== i.version ||
    !Object.hasOwn(ref.grants, i.method) ||
    !['enter', 'leave', 'visit', 'use', 'pass'].includes(i.method)
  )
    throw Error('Refresh the object and choose an available operation.')
  if (
    p.approach ||
    (p.step ?? v.here) !== v.here ||
    (p.act ?? 'rest') !== (i.method === 'use' ? ref.act : 'rest')
  )
    throw Error('Allow one physical interaction per watch.')
  if (i.method === 'pass' && !v.visible.some((b) => b.id === i.to && b.id !== v.id && b.scope === 'local'))
    throw Error('Pass a letter to a person present.')
}
export function resume(task, answers) {
  if (!task.pending) return true
  const { key, input } = task.pending
  if (!answers.has(key)) return false
  const value = answers.get(key)
  if (!input.inquiry.options.includes(value)) throw Error('Choose a listed response.')
  task.replies = [
    ...(task.replies ?? []).filter((r) => r.key !== input.inquiry.key),
    { key: input.inquiry.key, value },
  ]
  delete task.pending
  return true
}
export function suspend(s, task, owner, turn) {
  const { key, question, options, evidence } = turn
  task.pending = {
    key: task.id + '-' + s.t + '-' + s.beat,
    since: s.t * 4 + s.beat,
    input: {
      verse: key.startsWith('verse/') ? owner.learned?.[key.slice(6)]?.verse : owner.verse,
      inquiry: { key, question, options, evidence, resume: true },
      here: owner.at,
      watch: s.t,
      order: owner.order ?? '',
      lessons: owner.lessons ?? [],
    },
  }
}
export async function resumeFixtures(s, answers) {
  for (const o of s.fixtures) {
    const prior = o.events ?? []
    o.events = []
    for (const task of prior) {
      if (task.version !== o.version) continue
      const visitor = task.visitor
        ? [...s.units, s.player, s.mira].find((a) => a.id === task.visitor)
        : undefined
      if (task.visitor && (!visitor || visitor.at !== o.at || (visitor.inside ?? null) !== task.room))
        continue
      if (!resume(task, answers)) {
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
  if (i.method === 'pass') {
    const b = [...s.units, s.player, s.mira].find((b) => b.id === i.to)
    const [letter] = a.letters.splice(
      a.letters.findIndex((o) => o.id === i.id),
      1,
    )
    letter.version++
    b.letters.push(letter)
    queue(s, b, 'onLetter', { from: a.name, text: letter.text })
    return
  }
  const o = s.fixtures.find((o) => o.id === i.id)
  const name = { enter: 'onEnter', leave: 'onLeave', visit: 'onVisit' }[i.method]
  if (!name) return
  if (i.method === 'enter') {
    a.inside = o.id
    if (o.volume) {
      a.books.push(o.volume)
      if (a === s.player)
        s.journey.journal.push({
          who: 'Found a book',
          text: o.volume.title + ' · Open the journal to read it.',
        })
      else queue(s, a, 'onBook', { book: o.volume.id, from: o.name })
      delete o.volume
    }
  }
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
  for (const a of [...s.units, s.player, s.mira].filter(Boolean)) {
    const wet = weather === 'Rain' && !a.inside
    a.wetness = Math.max(0, Math.min(10, a.wetness + (wet ? (a.coat ? 1 : 3) : -2)))
    if (a.wetness >= 5) a.fatigue = Math.min(10, a.fatigue + 1)
    if (changed) queue(s, a, 'onWeatherChanged', { weather })
    if (a.food < 3) queue(s, a, 'onHungry', { food: a.food })
    if (a.fatigue >= 7) queue(s, a, 'onExhaustion', { fatigue: a.fatigue })
    if (s.t % 4 === 0) queue(s, a, 'onDream')
    queue(s, a, 'onWatch')
  }
}
