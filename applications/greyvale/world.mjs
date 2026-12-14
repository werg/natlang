import { vigil } from './vigil.mjs'
import { execute, manual, pulse, loopManual, march, carrier, retainer, captain } from './charter.mjs'
import { hook, syntax, program } from './mind.mjs'

import {
  sites as atlas,
  objects,
  feature,
  terrain,
  listen,
  sound,
  sight,
  path,
  position,
  levels,
  objectiveSite,
} from './public/valley.mjs'
export { atlas }
const commander = { id: 'commander', at: 'keep', side: 'blue', name: 'Commander' }
function hear(s, b, a, d) {
  const v = listen(b, a, d, s.t)
  if (!v) return
  a.heard.push(v)
  if (v.direct && v.understood && d.command && b.side === a.side && b.id === a.superior) {
    a.order = d.command
    a.pending = null
    a.answer = null
    a.replies = []
    a.state.briefed = false
    a.letters.push({ from: b.name, text: d.command })
  }
}
const objective =
  'Ring Crown Bridge bell for six watches, or lead after 16. Ring by using claim on the bridge with the highest total presence. Tied contests give neither side a bell. Every person consumes one ration per watch.'
const here = (s, x) => s.units.filter((a) => a.at === x)
const label = (x) => atlas[x][0]
const check = (v, m) => {
  if (!v) throw Error(m)
}
const today = (t) => ['Dawn', 'Noon', 'Dusk', 'Night'][(t - 1) % 4]
const bound = (n, m = 10) => Math.max(0, Math.min(m, n))
function unit(id, name, at, oath, glyph, side = 'blue', rank = 'Guard', superior = 'ash') {
  const tactics =
    rank === 'General'
      ? 'return []'
      : rank === 'Courier'
        ? carrier
        : rank === 'Captain'
          ? captain
          : rank === 'Scout'
            ? march
            : retainer
  return {
    id,
    name,
    at,
    side,
    rank,
    superior,
    oath,
    tactics,
    letters: [],
    state: rank === 'Scout' ? { lastOrder: '', destination: objectiveSite } : {},
    device: JSON.stringify(glyph),
    advice: 'food < 3 ? "Find a store or carrier" : "Keep your oath"',
    food: 7,
    morale: 8,
    fatigue: 0,
    skill: rank === 'Guard' ? 1 : 2,
    lessons: [],
    version: 1,
    order: '',
    memory: '',
    heard: [],
    sounds: [],
    papers: {},
    training: false,
  }
}
export function fresh() {
  const s = {
    vigil: vigil(),
    rev: 0,
    t: 1,
    beat: 0,
    gold: 24,
    levy: 12,
    bells: [0, 0],
    end: '',
    chat: [],
    chronicle: [],
    draft: null,
    stores: Object.fromEntries(
      Object.keys(atlas)
        .filter((x) => feature(x, 'stock'))
        .map((x) => [x, feature(x, 'stock')]),
    ),
    intel: {},
    books: {},
    units: [
      unit(
        'ash',
        'Captain Alden',
        'keep',
        'Lead Nell and Pip to the bridge. Pass along the commander’s words. Speak with quiet pride.',
        'tower',
        'blue',
        'Captain',
        'commander',
      ),
      unit(
        'lark',
        'Iona',
        'keep',
        'Carry bread to bridge. Bring dispatches home to keep. Repeat the trip.',
        'raven',
        'blue',
        'Courier',
        'commander',
      ),
      unit(
        'oak',
        'Rowan',
        'west',
        'Claim the bridge for Greykeep. Trust only familiar voices.',
        'stag',
        'blue',
        'Scout',
      ),
      unit(
        'regent',
        'Marshal Vey',
        'red',
        'Command Lio in person. Give him a destination and pursue the bell. You are proud, not omniscient.',
        'crown',
        'red',
        'General',
        null,
      ),
      unit(
        'thorn',
        'Captain Lio',
        'red',
        'Lead Eda and Hugh to claim the bell for Redhaven. Heed Vey.',
        'star',
        'red',
        'Captain',
        'regent',
      ),
      unit(
        'rose',
        'Bea',
        'red',
        'Carry food and news between the bridge and Redhaven.',
        'leaf',
        'red',
        'Courier',
        'regent',
      ),
      unit('nell', 'Nell', 'keep', 'Keep faith with Captain Alden. Be wary of rumors.', 'moon'),
      unit('pip', 'Pip', 'keep', 'Obey Captain Alden. Remember who shares food.', 'sun'),
      unit(
        'ed',
        'Eda',
        'red',
        'Follow Captain Lio. Doubt dramatic appeals.',
        'pine',
        'red',
        'Guard',
        'thorn',
      ),
      unit(
        'hugh',
        'Hugh',
        'red',
        'Follow Captain Lio. Be quick to believe news.',
        'tower',
        'red',
        'Guard',
        'thorn',
      ),
      {
        ...unit(
          'fox',
          'Sable',
          'east',
          'Ring the bell for Redhaven. Bluff about relief on the road.',
          'raven',
          'red',
          'Scout',
          'thorn',
        ),
        state: { lastOrder: '', destination: objectiveSite, call: 'Fresh relief is just around the bend!' },
      },
    ],
  }
  for (const a of s.units) {
    if (a.rank === 'Captain' && s.units.some((b) => b.id === a.superior && b.rank === 'General'))
      a.tactics = 'if (!ctx.sealed && ctx.watch === 1) return ctx.wait()\n' + a.tactics
  }
  for (const a of s.units.filter((u) => u.side === 'blue')) remember(s, a)
  s.intel.keep = record(s, 'keep')
  s.intel.west = record(s, 'west')
  return s
}
const facts = (s, a) => ({
  food: a.food,
  morale: a.morale,
  people: 1,
  fatigue: a.fatigue,
  skill: a.skill,
  watch: s.t,
  foes: here(s, a.at).filter((b) => b.side !== a.side).length,
  here: a.at,
})
function publicUnit(s, a) {
  return {
    id: a.id,
    at: a.at,
    name: a.name,
    side: a.side,
    rank: a.rank,
    superior: a.superior,
    people: 1,
    device: hook(a.device, facts(s, a), true),
  }
}
function record(s, x, news = []) {
  return { at: x, t: s.t, units: here(s, x).map((a) => publicUnit(s, a)), stock: s.stores[x], news }
}
function remember(s, a) {
  const { oath, advice, device, version, name, id, tactics } = a
  s.books[id] = {
    id,
    name,
    rank: a.rank,
    superior: a.superior,
    tactics,
    oath,
    advice,
    device,
    version,
    files: program(a),
    seen: s.t,
  }
}
function merge(dest, src) {
  for (const [x, r] of Object.entries(src)) if (!dest[x] || r.t >= dest[x].t) dest[x] = r
}
function local(s) {
  return here(s, 'keep')
    .filter((a) => a.side === 'blue')
    .map((a) => ({
      ...publicUnit(s, a),
      ...facts(s, a),
      thinking: !!a.pending,
      acted: !!a.acted,
      training: a.training,
      order: a.order,
      version: a.version,
    }))
}
export function view(s) {
  const intel = { ...s.intel, keep: record(s, 'keep', s.intel.keep.news) }
  return {
    rev: s.rev,
    beat: s.beat,
    t: s.t,
    time: today(s.t),
    day: Math.ceil(s.t / 4),
    sightings: s.units
      .filter((b) => b.at !== 'keep' && sight(commander, b, s.t))
      .map((b) => publicUnit(s, b)),
    atlas,
    voices: s.voices ?? [],
    sounds: s.sounds ?? [],
    landscape: Object.fromEntries(
      Object.keys(atlas).map((at) => [
        at,
        {
          ...terrain(at),
          objects: objects(at).map((o) => o.name),
          visible: sight(commander, { at, id: 'landmark' }, s.t),
        },
      ]),
    ),
    gold: s.gold,
    levy: s.levy,
    food: s.stores.keep,
    travel: s.travel ?? [],
    bells: s.bells,
    end: s.end,
    intel,
    books: s.books,
    local: local(s),
    chat: s.chat,
    draft: s.draft,
    chronicle: s.chronicle,
    objective,
  }
}
function log(s, text) {
  s.chronicle.unshift({ t: s.t, text })
}
export async function chat(s, message, think) {
  check(message.trim(), 'Write to Mira first.')
  const { books, chat, atlas, intel, chronicle, ...base } = view(s)
  const input = {
    manual,
    loopManual,
    ...base,
    atlas,
    intel,
    history: chat.slice(-10),
    events: chronicle.slice(0, 8),
    message,
    syntax,
    pupils: base.local.map((a) => ({ ...a, ...books[a.id] })),
    terms:
      'Hire or copy costs 8 crowns, 1 recruit and 4 food. Revise costs 3 crowns. All require a training watch in keep. Orders replace previous orders. Only present people hear you. Routes are ids. Walk one edge each watch. A handoff needs both parties in one place. Arrivals bring their reports.',
  }
  const p = await think(null, input)
  if (['hire', 'revise', 'copy'].includes(p.proposal)) {
    check(p.name.trim() && p.oath.trim(), 'The charter needs a name and oath. Ask for a new draft.')
    const target =
      s.units.find((a) => a.id === p.pupil && a.side === 'blue' && a.at === 'keep') ||
      unit('pupil', p.name, 'keep', p.oath, 'moon')
    if (!p.tactics.trim()) p.tactics = target.tactics
    await plans(scene(s, target), p.tactics)
    hook(p.device, facts(s, s.units[0]), true)
    hook(p.advice, facts(s, s.units[0]))
  }
  s.chat.push({ from: 'You', text: message }, { from: 'Mira', text: p.reply })
  s.draft = p.proposal === 'none' ? null : p
}
export function seal(s) {
  const p = s.draft
  check(p, 'Speak with Mira first.')
  let a = here(s, 'keep').find((u) => u.id === p.pupil && !u.training && u.side === 'blue')
  if (p.proposal !== 'hire') check(a, 'That person must be ready at Greykeep. Ask Mira for a new draft.')
  if (p.proposal === 'order') {
    check(p.words.trim(), 'The order is empty.')
    for (const listener of s.units) hear(s, commander, listener, { speech: p.words, to: a.id })
    a.replies = []
    a.order = p.words
    a.pending = null
    a.answer = null
    a.state.briefed = false
    log(s, a.name + ' heard your order · ' + a.order)
  } else {
    const add = p.proposal !== 'revise'
    check(
      s.gold >= (add ? 8 : 3) && (!add || (s.levy >= 1 && s.stores.keep >= 4)),
      'The yard lacks crowns, recruits or food.',
    )
    if (add) {
      const u = unit(
        'c' + s.units.length,
        p.name,
        'keep',
        p.oath,
        'moon',
        'blue',
        'Guard',
        p.superior === 'commander' ? 'commander' : 'ash',
      )
      if (a) {
        u.rank = a.rank
        u.superior = a.superior
        u.lessons = [...a.lessons]
        u.parent = a.id
      }
      a = u
      a.food = 4
      s.levy--
      s.stores.keep -= 4
      s.units.push(a)
    } else a.version++
    Object.assign(a, {
      tactics: p.tactics,
      name: p.name,
      device: p.device,
      advice: p.advice,
      oath: p.oath,
      training: true,
      state: {},
      answer: null,
      replies: [],
      pending: null,
      order: '',
    })
    s.gold -= add ? 8 : 3
    remember(s, a)
    log(s, a.name + ' enters the yard for one watch.')
  }
  s.draft = null
}
export function scene(s, a) {
  const crew = here(s, a.at),
    friends = crew.filter((b) => b !== a && b.side === a.side)
  const steps = a.training ? [a.at] : [a.at, ...atlas[a.at][4].split(' ')]
  const acts = ['rest']
  if (!a.training) {
    acts.push('claim', 'drill')
    if (s.stores[a.at] > 0 && a.food < 10) acts.push('load')
    if (a.food > 1 && friends.some((b) => b.food < 10)) acts.push('give')
    if (objects(a.at).some((o) => o.act === 'recruit') && s.stores[a.at] >= 3) acts.push('recruit')
  }
  const f = facts(s, a)
  const visible = s.units.filter((b) => b.at === a.at || sight(a, b, s.t))
  if (!visible.includes(a)) visible.push(a)
  return {
    objective,
    objectiveSite,
    ...terrain(a.at),
    objects: objects(a.at).map(({ stock, ...o }) => ({
      ...o,
      remaining: stock ? s.stores[a.at] : undefined,
    })),
    beat: s.beat,
    answer: a.answer ?? null,
    next: Object.fromEntries(Object.keys(atlas).map((x) => [x, direction(a.at, x)])),
    id: a.id,
    at: a.at,
    name: a.name,
    side: a.side,
    rank: a.rank,
    superior: a.superior,
    training: a.training,
    home: a.side === 'blue' ? 'keep' : 'red',
    roads: Object.fromEntries(Object.entries(atlas).map(([k, v]) => [k, v[4]])),
    ...f,
    stock: s.stores[a.at] ?? 0,
    steps,
    acts,
    receivers: friends.filter((b) => b.food < 10).map((b) => b.id),
    letters: a.letters,
    state: a.state,
    receipts: Object.values(a.papers),
    sealed: a.order,
    memory: a.memory,
    voices: a.heard,
    sounds: a.sounds ?? [],
    visible: visible.map((b) => ({
      ...publicUnit(s, b),
      distance: a === b ? 0 : Math.round(path(a, b).distance),
      food: b.at === a.at && b.side === a.side ? b.food : undefined,
    })),
    bells: s.bells,
    adviceNow: hook(a.advice, f),
    device: a.device,
    advice: a.advice,
    syntax,
    rules:
      'Rest restores resolve and energy. Claim competes for local control, drill raises skill to 4, load fills food up to 10, give transfers up to 4. Recruit spends 3 village food for 1 person. At zero morale you withdraw to the preceding road. Training ends after this watch.',
  }
}
export function validate(s, a, d) {
  const v = scene(s, a)
  check(v.steps.includes(d.step), 'Choose step from ' + v.steps.join(', '))
  if (d.step === a.at) {
    check(v.acts.includes(d.act), 'Choose act from ' + v.acts.join(', '))
    if (d.act === 'give')
      check(v.receivers.includes(d.recipient), 'Choose recipient from ' + v.receivers.join(', '))
  }
  hook(d.device, facts(s, a), true)
  hook(d.advice, facts(s, a))
}
export async function plans(v, body) {
  return checkPlans(v, await execute(body, v))
}
function checkPlans(v, list) {
  for (const p of list) {
    check(p && typeof p.title === 'string', 'Give each move a title.')
    check(
      v.steps.includes(p.step ?? v.here) && v.acts.includes(p.act ?? 'rest') && p.act !== 'give',
      'A charter move must use an available road and act.',
    )
    for (const k of ['speech', 'lesson', 'command'])
      check(p[k] === undefined || typeof p[k] === 'string', 'Use words for ' + k)
    if (p.device !== undefined)
      hook(
        p.device,
        {
          food: v.food,
          morale: v.morale,
          people: 1,
          fatigue: v.fatigue,
          skill: v.skill,
          watch: v.watch,
          foes: v.foes,
          here: v.here,
        },
        true,
      )
    check(
      p.state === undefined || (p.state && typeof p.state === 'object' && !Array.isArray(p.state)),
      'Use an object for private state.',
    )
    check(p.volume === undefined || Object.hasOwn(levels, p.volume), 'Choose whisper, speak or shout.')
    check(
      p.to === undefined || v.visible.some((b) => b.at === v.here && b.id !== v.id && b.id === p.to),
      'Address a person present.',
    )
    if (p.approach !== undefined)
      check(
        v.visible.some((b) => b.at === v.here && b.id !== v.id && b.id === p.approach) &&
          (p.step ?? v.here) === v.here &&
          (p.act ?? 'rest') === 'rest',
        'Approach a person here as your action.',
      )
    const seen = new Set()
    let total = 0
    for (const t of p.transfers ?? []) {
      const b = v.visible.find((b) => b.at === v.here && b.id === t.to && b.id !== v.id && b.side === v.side)
      check(
        b &&
          !seen.has(t.to) &&
          Number.isInteger(t.food) &&
          t.food >= 0 &&
          t.food + b.food <= 10 &&
          typeof t.text === 'string',
        'Only transfer food and letters to a present ally with pack space.',
      )
      total += t.food
      seen.add(t.to)
    }
    check(total === 0 || total < v.food, 'Reserve a ration for the march.')
  }
  return list
}
function direction(from, dest, visited = new Set()) {
  if (from === dest) return dest
  const frontier = [{ at: from, first: null }]
  visited.add(from)
  for (const node of frontier) {
    for (const at of atlas[node.at][4].split(' ')) {
      if (visited.has(at)) continue
      if (at === dest) return node.first ?? at
      visited.add(at)
      frontier.push({ at, first: node.first ?? at })
    }
  }
}
function immediate(a, p) {
  return {
    step: p.step ?? a.at,
    act: p.act ?? 'rest',
    recipient: '',
    speech: p.speech ?? '',
    memory: a.memory,
    report: p.title,
    command: p.command,
    volume: p.volume,
    to: p.to,
    approach: p.approach,
    advice: a.advice,
    device: p.device ?? a.device,
    lesson: p.lesson ?? '',
    state: p.state ?? a.state,
    transfers: p.transfers ?? [],
  }
}
function issue(s, a, input) {
  a.pending = { since: s.t * 4 + s.beat, key: a.id + '-' + s.t + '-' + s.beat, input }
}
async function runActor(s, a, answers) {
  if (a.acted) return
  if (a.pending) {
    if (!answers.has(a.pending.key)) return
    const response = answers.get(a.pending.key)
    const { input } = a.pending
    a.pending = null
    if (input.inquiry) {
      check(input.inquiry.options.includes(response), 'The returned choice was outside the charter.')
      a.answer = { key: input.inquiry.key, value: response }
      if (input.inquiry.resume)
        a.replies = [...(a.replies ?? []).filter((r) => r.key !== a.answer.key), a.answer]
    } else {
      // A moving recipient or a depleted store can invalidate a delayed intention.
      const p = input.plans[response.plan]
      const d = p ? { ...response, ...immediate(a, p), memory: response.memory } : response
      try {
        if (p) checkPlans(scene(s, a), [p])
        validate(s, a, d)
        return d
      } catch {
        a.memory = 'The earlier opportunity passed. ' + response.memory
      }
    }
  }
  const v = scene(s, a)
  if (a.training) {
    issue(s, a, { ...v, plans: [] })
    return
  }
  let turn
  try {
    turn = await pulse(a.tactics, { ...v, replies: a.replies })
    if (!turn.resume) a.replies = []
    a.answer = null
    if (!turn.state || typeof turn.state !== 'object' || Array.isArray(turn.state))
      throw Error('Keep private state as an object.')
    if (turn.list) checkPlans(v, turn.list)
  } catch (e) {
    // Ask the actor to reconsider using ordinary actions, preserving its last good state.
    a.replies = []
    v.charterError = e.message
    if (a.at === 'keep') log(s, a.name + ' · ' + e.message)
    issue(s, a, { ...v, plans: [] })
    return
  }
  a.state = turn.state
  if (turn.kind === 'wait') return
  if (turn.kind === 'play') return immediate(a, turn.list[0])
  if (turn.kind === 'ask') {
    const { key, question, options, evidence } = turn
    if (a.at === 'keep') log(s, a.name + ' paused to consider.')
    issue(s, a, {
      inquiry: { key, question, options, evidence, resume: turn.resume },
      here: a.at,
      watch: s.t,
      order: a.order,
      lessons: a.lessons,
    })
  } else issue(s, a, { ...v, plans: turn.list })
}

// Only ready decisions commit. A suspended actor has no vote on the world clock.
export async function tick(s, answers = new Map()) {
  check(!s.end, 'This campaign is over.')
  s.travel = []
  const ready = new Map()
  for (const a of s.units) {
    const d = await runActor(s, a, answers)
    if (d) {
      validate(s, a, d)
      ready.set(a, d)
    }
  }
  settle(s, ready)
}
function settle(s, by) {
  const closing = s.beat === 3
  const moves = new Map(),
    places = new Map()
  for (const [a, d] of by) {
    a.acted = true
    if (d.state !== undefined) a.state = d.state
    for (const t of d.transfers ?? []) {
      const b = here(s, a.at).find((b) => b.id === t.to)
      const n = Math.min(t.food, 10 - b.food)
      a.food -= n
      b.food += n
      if (t.text) b.letters.push({ from: a.name, text: t.text })
      if (t.dispatch) merge(b.papers, structuredClone(a.papers))
      if (a.at === 'keep')
        log(
          s,
          a.name + ' passed ' + n + ' food' + (t.text ? ' and a sealed note' : '') + ' to ' + b.name + '.',
        )
    }
  }
  const recent = (v) => v.watch >= s.t - 1
  s.voices = (s.voices ?? []).filter(recent)
  for (const a of [...s.units, s]) a.sounds = (a.sounds ?? []).filter(recent)
  function emit(source, kind) {
    for (const listener of [...s.units, commander]) {
      if (listener === source) continue
      const event = sound(source, listener, kind, s.t)
      if (event) (listener === commander ? s : listener).sounds.push(event)
    }
  }
  for (const a of s.units) a.heard = a.heard.filter(recent)
  for (const [b, d] of by) {
    if (d.step !== b.at || d.approach) emit(b, 'footsteps')
    else if (d.act === 'drill' || b.training) emit(b, 'practice')
    else if (d.act === 'load') emit(b, 'loading')
    for (const a of s.units) hear(s, b, a, d)
    const voice = listen(b, commander, d, s.t)
    if (voice) {
      s.voices.push(voice)
      log(s, voice.speaker + ' · ' + voice.db + ' dB · ' + (voice.text || 'Indistinct voice'))
    }
  }
  const news = Object.fromEntries(Object.keys(atlas).map((x) => [x, []]))
  for (const [x, events] of Object.entries(news)) {
    const locals = here(s, x)
    for (const a of locals) {
      const d = by.get(a)
      if (!d) continue
      a.claim = d.act === 'claim' && d.step === x
      a.lastReport = d.report
      a.memory = d.memory
      if (a.device !== d.device || a.advice !== d.advice || (d.lesson && !a.lessons.includes(d.lesson))) {
        a.device = d.device
        a.advice = d.advice
        if (d.lesson && !a.lessons.includes(d.lesson)) a.lessons.push(d.lesson)
        a.version++
      }
      if (a.training) {
        a.training = false
        a.skill = bound(a.skill + 1, 4)
        events.push(a.name + ' completed training.')
        continue
      }
      if (d.step !== x) {
        moves.set(a, d.step)
        a.fatigue = bound(
          a.fatigue + 1 + Math.max(0, Math.floor((terrain(d.step).elevation - terrain(x).elevation) / 10)),
        )
        events.push(a.name + ' left for ' + label(d.step) + '.')
        continue
      }
      if (d.approach) {
        places.set(a, position(locals.find((b) => b.id === d.approach)))
        continue
      }
      if (d.act === 'rest') {
        a.fatigue = bound(a.fatigue - 4 - feature(x, 'recovery'))
        a.morale = bound(a.morale + 2)
      }
      if (d.act === 'drill') {
        a.skill = bound(a.skill + 1, 4)
        a.fatigue = bound(a.fatigue + 2 - feature(x, 'practice'))
      }
      if (d.act === 'load') {
        const n = Math.min(10 - a.food, s.stores[x])
        a.food += n
        s.stores[x] -= n
        events.push(a.name + ' loaded ' + n + ' rations.')
      }
      if (d.act === 'recruit' && s.stores[x] >= 3) {
        s.stores[x] -= 3
        const id = 'v' + s.units.length
        const recruit = unit(
          id,
          'Levy ' + s.units.length,
          x,
          'Heed ' + a.name + ' and bring news home.',
          'leaf',
          a.side,
          'Guard',
          a.id,
        )
        recruit.food = 3
        recruit.training = true
        recruit.acted = true
        s.units.push(recruit)
        events.push(a.name + ' enrolled ' + recruit.name + '.')
      }
      if (d.act === 'give') {
        const b = locals.find((b) => b.id === d.recipient)
        const n = Math.min(4, 10 - b.food, a.food - 1)
        b.food += n
        a.food -= n
        events.push(a.name + ' gave ' + n + ' rations to ' + b.name + '.')
      }
    }
    const bands = closing ? locals.filter((a) => !moves.has(a) && a.claim) : []
    const power = (side) =>
      bands
        .filter((a) => a.side === side)
        .reduce((p, a) => p + Math.max(1, 3 * a.skill + a.morale - a.fatigue + (a.food ? 3 : 0)), 0)
    const blue = power('blue'),
      red = power('red')
    const winner = blue === red ? 'tie' : blue > red ? 'blue' : 'red'
    if (bands.length) {
      events.push('Contest · ' + blue + ' to ' + red + ' · ' + winner)
      if (feature(x, 'score') && winner !== 'tie') {
        s.bells[Number(winner === 'red')]++
        emit({ at: x, id: 'bell' }, 'bell')
        log(s, 'The bridge bell sounded for ' + (winner === 'blue' ? 'Greykeep' : 'Redhaven') + '.')
      }
      for (const a of bands) {
        a.fatigue = bound(a.fatigue + 2)
        if (a.side !== winner) {
          a.morale = bound(a.morale - 3)
          if (!a.morale || a.fatigue >= 8) {
            a.skill = Math.max(1, a.skill - 1)
            a.morale = 0
          }
        }
      }
    }
    if (closing)
      for (const a of locals) {
        a.food ? a.food-- : (a.morale = bound(a.morale - 3))
        if (a.morale === 0) {
          const home = a.side === 'blue' ? 'keep' : 'red'
          moves.set(a, a.at === home ? home : a.previous || atlas[x][4].split(' ')[0])
          a.morale = 3
          a.fatigue = 4
          events.push(a.name + ' broke ranks and withdrew.')
        }
      }
    // Every witness keeps an independent dispatch. Only returning witnesses
    // and written transfers can carry a report. A rank conveys no remote sight.
    for (const a of locals) {
      const prior = a.papers[x]?.t === s.t ? a.papers[x].news : []
      const report = by.has(a) ? [a.name + ' · ' + by.get(a).report] : []
      a.papers[x] = record(s, x, [...prior, ...events, ...report])
    }
    if (x === 'keep') {
      s.intel.keep = record(s, x, [...(s.intel.keep.t === s.t ? s.intel.keep.news : []), ...events])
      events.forEach((e) => log(s, e))
    }
  }
  for (const [a, place] of places) a.place = place
  for (const [a, dest] of moves) {
    if (a.at !== dest) {
      if (a.at === 'keep' || dest === 'keep') s.travel.push({ actor: publicUnit(s, a), from: a.at, to: dest })
      a.previous = a.at
      delete a.place
      a.at = dest
      a.replies = []
      a.pending = null
    }
    if (dest === 'keep' && a.side === 'blue') {
      merge(s.intel, a.papers)
      remember(s, a)
      log(s, a.name + ' arrived from ' + label(a.previous) + '. ' + (a.lastReport || ''))
    }
  }
  for (const a of s.units)
    if (a.at === 'keep' && a.side === 'blue') {
      remember(s, a)
      merge(s.intel, a.papers)
    }
  s.beat = (s.beat + 1) % 4
  if (!closing) return
  for (const a of s.units) {
    a.acted = false
    a.claim = false
  }
  s.t++
  if (s.t <= 16 && s.t % 4 === 1) {
    for (const x of Object.keys(s.stores)) s.stores[x] += feature(x, 'market')
    s.levy += 4
    const pay = s.units.filter((a) => a.side === 'blue').length
    s.gold += 10 - pay
    log(s, 'Market day · 10 crowns collected, ' + pay + ' paid in wages. Four volunteers await.')
    if (s.gold < 0) for (const a of here(s, 'keep')) a.morale = bound(a.morale - 2)
  }
  for (const x of Object.keys(s.stores)) s.stores[x] += feature(x, 'yield')
  const [b, r] = s.bells
  if (Math.max(b, r) >= 6 || s.t > 16)
    s.end =
      b === r ? 'The river truce' : b > r ? 'Greykeep holds the crossing' : 'Redhaven takes the crossing'
}

// A yard trial uses invented neighbors. A draft can never query the live map.
export async function rehearse(s, id, scenario) {
  const code = id === 'draft' ? s.draft?.tactics : s.books[id]?.tactics
  check(code, 'Choose a charter in the yard.')
  const yard = fresh()
  const a = yard.units[0]
  a.tactics = code
  a.state = {}
  a.food = 8
  if (scenario === 'hungry') {
    yard.units[1].food = 1
    namedInYard('nell').food = 2
  }
  if (scenario === 'rumour') {
    a.heard = [
      {
        understood: true,
        db: 55,
        direct: false,
        overheard: true,
        volume: 'speak',
        speaker: 'Visitor',
        side: 'red',
        text: 'I heard a rumour. Is the mill empty?',
        watch: 1,
      },
    ]
    namedInYard('thorn').at = 'keep'
  }
  function namedInYard(who) {
    return yard.units.find((u) => u.id === who)
  }
  const v = scene(yard, a)
  const turn = await pulse(code, v)
  if (turn.list) checkPlans(v, turn.list)
  return turn
}
