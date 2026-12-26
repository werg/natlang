// What a person can do in the valley, applied one action at a time against the present state. An action either
// finishes at once or keeps its person busy (walking, resting, drilling, claiming at the bell...) and finishes
// later. The calendar's timed rules run at the end of each hour: the bell contest, meals, weather and markets.
import { rememberFact } from './memory.mjs'
import { deadlines } from './compacts.mjs'
import { residents, cast, queue } from './actors.mjs'
import { calendar, interact } from './life.mjs'
import { transfer, write, checkAddress } from './possessions.mjs'
import { bindBook, validateBook } from './books.mjs'
import { start } from './motion.mjs'
import { households } from './regard.mjs'
import { sites as atlas, feature, sound, levels } from './public/valley.mjs'
import { present } from './public/paths.mjs'
import { scene, hear, unit, log, news, roadTo } from './world.mjs'

/** Seconds in one hour of the calendar (dawn, noon, dusk, night). */
export const HOUR = 22
/** How long each timed action keeps its person busy, in seconds. */
export const DURATION = { rest: 8, drill: 8, load: 3, recruit: 8, write: 4, bind: 6 }
const bound = (n, m = 10) => Math.max(0, Math.min(m, n))
const ok = (extra = {}) => ({ ok: true, ...extra })
const no = (reason) => ({ ok: false, reason })
const idOf = (x) => (x && typeof x === 'object' ? x.id : x)

/** The hour (1, 2, ...) of a moment, and the seconds left in it. */
export const hourOf = (clock) => 1 + Math.floor(clock / HOUR + 1e-9)
export const untilBell = (s) => HOUR * s.t - s.clock

/** Noise from a person, heard as a sound by everyone in range. */
export function emit(s, source, kind) {
  for (const listener of cast(s)) {
    if (listener === source) continue
    const event = sound(source, listener, kind, s.t)
    if (!event) continue
    ;(listener === s.player ? s : listener).sounds = [...((listener === s.player ? s : listener).sounds ?? []), event]
    if (listener !== s.player) queue(s, listener, 'onNoise', { sound: event })
  }
}

/** Words spoken by a person: every listener in range hears them their own way. */
export function utter(s, a, d) {
  for (const b of residents(s)) hear(s, a, b, d)
  const voice = hear(s, a, s.player, d)
  if (voice) {
    if (voice.understood) s.journey.journal.push({ who: voice.speaker, text: voice.text })
    ;(s.voices ??= []).push(voice)
    log(s, voice.speaker + ' · ' + voice.db + ' dB · ' + (voice.text || 'Indistinct voice'))
  }
}

/**
 * Begin an action for person `a`. Returns `{ ok: false, reason }` if it cannot happen now, `{ ok: true, ... }` if
 * it is already finished, or `{ doing }`: the record of an action under way, finished later by `progress`.
 */
export async function begin(s, a, kind, args = []) {
  if (a.training) return no('You are training in the yard until the hour ends.')
  const v = scene(s, a)
  const local = (id) => v.visible.find((b) => b.id === id && b.id !== a.id && b.scope === 'local')
  switch (kind) {
    case 'say':
    case 'command':
    case 'tell': {
      const [text, volume = 'speak', to] = kind === 'tell' ? [args[1], args[2], idOf(args[0])] : args
      if (typeof text !== 'string' || !text.trim()) return no('Say some words.')
      if (!Object.hasOwn(levels, volume)) return no('Choose whisper, speak or shout.')
      if (to !== undefined && !local(to)) return no('Speak to someone here with you.')
      utter(s, a, kind === 'command' ? { command: text, volume } : { speech: text, volume, to })
      return ok()
    }
    case 'travelTo': {
      const [place] = args
      if (typeof place !== 'string' || !Object.hasOwn(atlas, place)) return no('Choose a mapped place: ' + Object.keys(atlas).join(', ') + '.')
      if (a.inside) return no('Leave the building first.')
      if (a.at === place && present(a)) return ok({ at: place })
      const sites = roadTo(a.at, place)
      if (!sites) return no('No road leads there.')
      start(a, { sites, road: true })
      if (a.at === 'keep' && present(a, 'keep')) (s.travel ??= []).push({ actor: a.id, from: a.at, to: place })
      emit(s, a, 'footsteps')
      return { doing: { kind: 'travel', to: place } }
    }
    case 'follow': {
      const [person, distance = 2.6, lost = 'last'] = args
      const b = v.visible.find((b) => b.id === idOf(person) && b.id !== a.id)
      if (a.inside) return no('Leave the building first.')
      if (!b) return no('Follow someone you can see.')
      if (!Number.isFinite(distance) || distance < 1 || !['last', 'stop'].includes(lost))
        return no('Keep at least one pace and choose lost "last" or "stop".')
      start(a, { person: b.id, distance, lost })
      return { doing: { kind: 'follow', person: b.id } }
    }
    case 'circuit': {
      const [places] = args
      if (a.inside) return no('Leave the building first.')
      if (!Array.isArray(places) || !places.length || !places.every((p) => typeof p === 'string' && Object.hasOwn(atlas, p)))
        return no('Choose mapped places.')
      start(a, { sites: [...places] })
      emit(s, a, 'footsteps')
      return { doing: { kind: 'travel', to: places.at(-1) } }
    }
    case 'approach': {
      const id = idOf(args[0])
      if (a.inside) return no('Leave the building first.')
      if (v.visible.some((b) => b.id === id && b.id !== a.id && b.grants.approach)) {
        start(a, { person: id, distance: 1, lost: 'stop', once: true })
        return { doing: { kind: 'approach', to: id } }
      }
      const o = v.objects.find((o) => o.id === id && o.grants.approach)
      if (!o) return no('Approach someone here, or a place you can see.')
      start(a, { fixture: id })
      return { doing: { kind: 'approach', to: id } }
    }
    case 'stop':
      start(a)
      return ok()
    case 'rest':
    case 'drill':
    case 'load':
    case 'recruit': {
      if (!v.acts.includes(kind)) return no('You cannot ' + kind + ' here now. You can: ' + v.acts.join(', ') + '.')
      start(a)
      if (kind === 'drill') emit(s, a, 'practice')
      if (kind === 'load') emit(s, a, 'loading')
      return { doing: { kind, until: s.clock + DURATION[kind] } }
    }
    case 'claim': {
      const [house = a.side === 'vale' ? undefined : a.side] = args
      if (!v.acts.includes('claim')) return no('Claim at the bell, on the bridge.')
      if (!households.some((h) => h.id === house)) return no('Claim for blue or red.')
      start(a)
      return { doing: { kind: 'claim', for: house } }
    }
    case 'use': {
      const id = idOf(args[0])
      const o = v.objects.find((o) => o.id === id)
      if (!o?.grants.use) return no('Stand at a place you can use here.')
      return begin(s, a, o.act === 'claim' ? 'claim' : o.act, [])
    }
    case 'give': {
      const [person, food, note = '', report] = args
      const b = v.visible.find((b) => b.scope === 'local' && b.id === idOf(person) && b.id !== a.id && b.side === a.side)
      if (!b) return no('Give to an ally beside you.')
      if (!Number.isInteger(food) || food < 0 || food + b.food > 10) return no('Give a whole number of rations that fits their pack.')
      if (food && food >= a.food) return no('Keep a ration for yourself.')
      if (typeof note !== 'string') return no('Write the note as words.')
      if (report !== undefined && (!note.trim() || !v.receipts.some((r) => r.at === report))) return no('Attach a report you have seen, with a note.')
      const other = cast(s).find((x) => x.id === b.id)
      a.food -= food
      other.food += food
      if (food) queue(s, other, 'onGift', { from: a.name, food })
      if (food) rememberFact(s, other, 'gift', a.name + ' gave me ' + food + ' loaves.', { person: a.name })
      if (note.trim()) write(s, a, other, note, report)
      if (present(a) && !a.inside) news(s, a.at, a.name + ' gave ' + food + ' rations' + (note.trim() ? ' and a note' : '') + ' to ' + other.name + '.')
      return ok({ food })
    }
    case 'fixture': {
      const [id, method] = args
      const o = v.objects.find((o) => o.id === id)
      if (!o?.grants[method]) return no('Refresh the object and choose an available operation.')
      if (method === 'approach') return begin(s, a, 'approach', [id])
      if (method === 'use') return begin(s, a, 'use', [id])
      if (!['enter', 'leave', 'visit'].includes(method)) return no('Choose enter, leave, visit, use or approach.')
      start(a)
      await interact(s, a, { id, method })
      return ok()
    }
    case 'item': {
      const [method, id, version, to, delivery] = args
      const ref = [...v.possessions, ...v.nearbyItems].find((o) => o.id === id)
      if (!ref || ref.version !== version || !ref.grants[method]) return no('Refresh the item and choose an available operation.')
      if (method === 'pass' || method === 'lend') {
        try {
          checkAddress(delivery)
        } catch (e) {
          return no(e.message)
        }
        if (!v.visible.some((b) => b.id === idOf(to) && b.id !== a.id && b.distance <= 4)) return no('Stand within reach of the recipient.')
      }
      const moved = await interact(s, a, { method, id, version, to: idOf(to), delivery })
      return moved === undefined && method !== 'study' ? no('The item is no longer there.') : ok()
    }
    case 'write': {
      const [text, site] = args
      if (typeof text !== 'string' || !text.trim()) return no('Write a message before folding the letter.')
      if (site !== undefined && !v.receipts.some((r) => r.at === site)) return no('Attach a report you have seen.')
      start(a)
      return { doing: { kind: 'write', text, site, until: s.clock + DURATION.write } }
    }
    case 'bind': {
      const [title, verse, body, hook] = args
      try {
        validateBook({ title, verse, body, hook })
      } catch (e) {
        return no(e.message)
      }
      start(a)
      return { doing: { kind: 'bind', book: { title, verse, body, hook }, until: s.clock + DURATION.bind } }
    }
    case 'wait': {
      const [seconds] = args
      if (!Number.isFinite(seconds) || seconds < 0) return no('Wait a number of seconds.')
      return { doing: { kind: 'wait', until: s.clock + seconds }, timer: true }
    }
  }
  return no('There is no such action.')
}

/**
 * How an action under way stands now: `null` while it goes on, or its outcome when it has finished. Timed actions
 * take effect when they finish; a motion finishes when the body stops.
 */
export function progress(s, a, doing) {
  if (doing.kind === 'travel' || doing.kind === 'follow' || doing.kind === 'approach') {
    if (a.motion) return null
    const ended = a.ended ?? {}
    if (ended.name === 'onArrive') return ok({ at: a.at })
    if (ended.name === 'onLostContact') return no('I lost sight of them.')
    if (ended.name === 'onBlocked') return no('The way is blocked.')
    return no('I stopped.')
  }
  if (doing.kind === 'claim') return null // the bell decides
  if (s.clock < doing.until) return null
  const x = a.at
  if (doing.kind === 'rest') {
    a.fatigue = bound(a.fatigue - 4 - feature(x, 'recovery'))
    a.morale = bound(a.morale + 2)
  } else if (doing.kind === 'drill') {
    a.skill = bound(a.skill + 1, 4)
    a.fatigue = bound(a.fatigue + 2 - feature(x, 'practice'))
  } else if (doing.kind === 'load') {
    const n = Math.min(10 - a.food, s.stores[x] ?? 0)
    a.food += n
    s.stores[x] -= n
    if (!a.inside) news(s, x, a.name + ' loaded ' + n + ' rations.')
    return ok({ food: n })
  } else if (doing.kind === 'recruit') {
    if ((s.stores[x] ?? 0) < 3) return no('The store ran short.')
    s.stores[x] -= 3
    const id = 'v' + s.units.length
    const recruit = unit(id, 'Levy ' + s.units.length, x, 'Heed ' + a.name + ' and bring news home.', a.side, 'Guard', a.id)
    recruit.inside = a.inside
    recruit.food = 3
    recruit.training = true
    s.units.push(recruit)
    if (!a.inside) news(s, x, a.name + ' enrolled ' + recruit.name + '.')
    return ok({ recruit: recruit.id })
  } else if (doing.kind === 'write') {
    try {
      const letter = write(s, a, a, doing.text, doing.site)
      return ok({ letter: letter.id })
    } catch (e) {
      return no(e.message)
    }
  } else if (doing.kind === 'bind') {
    const book = bindBook(s, a, doing.book)
    return ok({ book: book.id })
  }
  return ok()
}

/**
 * The end of an hour: the bell contest at the bridge for everyone claiming there, then meals, then the calendar.
 * Returns the outcome for each claimant, by person id.
 */
export async function hourEnds(s, claiming) {
  const commander = s.player
  const outcomes = new Map()
  for (const x of Object.keys(atlas)) {
    const bands = [...residents(s).filter((a) => claiming(a)?.kind === 'claim'), commander].filter(
      (a) => a.at === x && !a.inside && present(a, x) && (a === commander ? a.claim : true),
    )
    const side = (a) => (a === commander ? a.side : claiming(a).for)
    const power = (h) =>
      bands
        .filter((a) => side(a) === h)
        .reduce((p, a) => p + a.pack.reduce((n, item) => n + (item.presence ?? 0), 0) + Math.max(1, 3 * a.skill + a.morale - a.fatigue + (a.food ? 3 : 0)), 0)
    if (!bands.length) continue
    const blue = power('blue'),
      red = power('red')
    const winner = blue === red ? 'tie' : blue > red ? 'blue' : 'red'
    news(s, x, 'Contest · ' + blue + ' to ' + red + ' · ' + winner)
    if (feature(x, 'score') && present(commander, x) && !commander.inside)
      s.journey.journal.push({
        who: 'Crown Bridge',
        text: 'Greykeep ' + blue + ' · Redhaven ' + red + ' · ' + (winner === 'tie' ? 'The rope hangs still.' : winner === 'blue' ? 'A bell for Greykeep.' : 'A bell for Redhaven.'),
      })
    if (feature(x, 'score') && winner !== 'tie') {
      s.bells[Number(winner === 'red')]++
      emit(s, { at: x, id: 'bell' }, 'bell')
      log(s, 'The bridge bell sounded for ' + (winner === 'blue' ? 'Greykeep' : 'Redhaven') + '.')
    }
    if (feature(x, 'score')) {
      s.lastBell = {
        hour: s.t,
        clock: s.clock,
        winner,
        blue,
        red,
        bells: [...s.bells],
        at: x,
      }
    }
    for (const a of bands) {
      a.fatigue = bound(a.fatigue + 2)
      if (side(a) !== winner) {
        a.morale = bound(a.morale - 3)
        if (!a.morale || a.fatigue >= 8) {
          a.skill = Math.max(1, a.skill - 1)
          a.morale = 0
        }
      }
      if (a !== commander) outcomes.set(a.id, ok({ outcome: winner === 'tie' ? 'tie' : side(a) === winner ? 'won' : 'lost', blue, red }))
    }
  }
  commander.claim = false
  // Everyone on duty eats a ration; a hungry person loses heart, and one with none left goes home.
  for (const a of residents(s)) {
    if (a.side === 'vale' && a.at === a.home && present(a)) continue
    a.food ? a.food-- : (a.morale = bound(a.morale - 3))
    if (a.morale === 0) {
      const home = a.home ?? (a.side === 'blue' ? 'keep' : 'red')
      a.morale = 3
      a.fatigue = 4
      if (a.at !== home && !a.inside) {
        start(a, { sites: roadTo(a.at, home) ?? [home], road: true })
        outcomes.set(a.id, no('I broke ranks and went home.'))
      }
      news(s, a.at, a.name + ' broke ranks and withdrew.')
    }
  }
  s.t++
  deadlines(s)
  await calendar(s)
  if (commander.food > 0) commander.food--
  else commander.fatigue = bound(commander.fatigue + 1)
  if (s.t <= 16 && s.t % 4 === 1) {
    for (const o of s.fixtures) if (o.market) o.grain += o.market
    s.levy += 4
    const pay = s.units.filter((a) => a.side === 'blue').length
    s.gold += 10 - pay
    log(s, 'Market day · 10 crowns collected, ' + pay + ' paid in wages. Four volunteers await.')
    if (s.gold < 0) for (const a of s.units.filter((u) => present(u, 'keep'))) a.morale = bound(a.morale - 2)
  }
  for (const x of Object.keys(s.stores)) s.stores[x] += feature(x, 'yield')
  for (const a of s.units)
    if (a.training) {
      a.training = false
      a.skill = bound(a.skill + 1, 4)
      news(s, a.at, a.name + ' completed training.')
    }
  const [b, r] = s.bells
  if (Math.max(b, r) >= 6 || s.t > 16)
    s.end = b === r ? 'The river truce' : b > r ? 'Greykeep holds the crossing' : 'Redhaven takes the crossing'
  return outcomes
}
