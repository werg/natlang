import { seedShrines } from './shrines.mjs'
import { neighbours } from './households.mjs'
import { recallService, readerFor, rememberFact } from './memory.mjs'
import { delivery } from './speech.mjs'
import { starter, initialize, nearby, survey, bodies, buildingEvents } from './life.mjs'
import {
  reference,
  compile,
  manual,
  loopManual,
  march,
  carrier,
  retainer,
  captain,
  marshal,
  villager,
  programFiles,
} from './charter.mjs'
import { regard, households } from './regard.mjs'
import {
  sites as atlas,
  objects,
  feature,
  terrain,
  listen,
  sight,
  path,
  objectiveSite,
} from './public/valley.mjs'
import { queue, actorEvents, residents, cast as allPeople } from './actors.mjs'
import { reports, contents, inventory, nearbyItems } from './possessions.mjs'
import { library, judgments } from './books.mjs'
import { HOUR, untilBell } from './deeds.mjs'
import { createLife } from './living.mjs'
import { lifeOf } from './lives.mjs'

import { present, landmarks, reachable } from './public/paths.mjs'
export { atlas }
export function embody(s) {
  seedShrines(s)
  s.player ??= {
    ...unit('commander', 'Commander', 'keep', 'Keep Crown Bridge for Greykeep.', 'blue', 'Commander', null),
    place: { x: 18, y: 50.5 },
    methods: {},
    pack: library(),
    routine: '',
    food: 6,
  }
  s.mira ??= {
    ...unit(
      'mira',
      'Mira Vale',
      'keep',
      'You are Mira Vale, the commander’s lieutenant and teacher. Speak plainly, a little wryly. You grew up carrying flour. Crown Bridge names its keeper in four days. Ask Serein of the Elms for the Silver Leaf. Old words sleep in the lantern stones of Greykeep, the Elms and Amber Mill.',
      'blue',
      'Lieutenant',
      'commander',
    ),
    place: { x: 18.55, y: 50 },
    frontier: true,
    voice: 'Serena',
    routine: '',
  }
  s.locals ??= neighbours(unit, villager)
  s.journey ??= {
    lights: [],
    journal: [
      {
        who: 'Mira',
        text: 'Four days to name the keeper of Crown Bridge. Shall we send Alden ahead? The folk at the Elms may yet lend us their voice.',
      },
    ],
    plan: [],
  }
}

export function hear(s, b, a, d) {
  const v = listen(b, a, d, s.t, 0, s.weather)
  if (!v) return
  v.clock = s.clock
  if (a === s.player && v.understood && b !== a) v.audio = delivery(s, b, d)
  a.heard.push(v)
  if (v.understood) rememberFact(s, a, 'voice', v.text, { person: v.speaker })
  queue(s, a, 'onHear', { voice: v })
  if (v.direct && v.understood) queue(s, a, 'onAddressed', { voice: v })
  if (v.direct && v.understood && d.command && b.side === a.side && b.id === a.superior) {
    a.order = d.command
    a.state.briefed = false
    lifeOf(s)?.interrupt(a, 'A new order: ' + d.command, { halt: true, restart: true })
  }
  return v
}
const objective =
  'The household that keeps Crown Bridge sets the bread toll. The bell is contested at the end of every hour (dawn, noon, dusk and night); the first household to six bells, or the leader after hour 16, keeps the bridge. Ring it by claiming on the bridge with the highest total presence when the hour ends. Tied contests give neither side a bell. Villagers stand for whichever household they choose. A claimant carrying the Silver Leaf adds twelve. People on duty eat one ration per hour.'
const here = (s, x) => s.units.filter((a) => present(a, x))
const label = (x) => atlas[x][0]
const check = (v, m) => {
  if (!v) throw Error(m)
}
const today = (t) => ['Dawn', 'Noon', 'Dusk', 'Night'][(t - 1) % 4]
export function unit(id, name, at, oath, side = 'blue', rank = 'Guard', superior = 'ash', setup = {}) {
  return {
    id,
    name,
    at,
    side,
    rank,
    superior,
    oath,
    routine: setup.routine ?? retainer,
    frontier: !!setup.frontier,
    methods: { ...starter },
    judgments: [...judgments],
    events: [],
    memories: {},
    wetness: 0,
    pack: setup.coat ? [{ id: 'coat-' + id, version: 1, kind: 'coat', title: 'Waxed traveling coat' }] : [],
    state: setup.destination ? { lastOrder: '', destination: setup.destination } : {},
    food: 7,
    morale: 8,
    fatigue: 0,
    skill: setup.skill ?? 1,
    lessons: [],
    version: 1,
    order: '',
    memory: '',
    heard: [],
    sounds: [],
    papers: {},
    training: false,
    doing: null,
  }
}
// The opening roster: [id, name, home, oath, side, rank, superior, setup].
const provisions = { routine: carrier, skill: 2, coat: true }
const scout = { routine: march, skill: 2, destination: objectiveSite }
const roster = [
  ['ash', 'Captain Alden', 'keep', 'Lead Nell and Pip to the bridge. Pass along the commander’s words. Speak with quiet pride.', 'blue', 'Captain', 'commander', { routine: captain, skill: 2 }],
  ['lark', 'Iona', 'keep', 'Carry bread to bridge. Bring dispatches home to keep. Repeat the trip.', 'blue', 'Courier', 'commander', provisions],
  ['oak', 'Rowan', 'west', 'Claim the bridge for Greykeep. Trust only familiar voices.', 'blue', 'Scout', 'ash', scout],
  ['regent', 'Marshal Vey', 'red', 'Command Lio in person. Give him a destination and pursue the bell. You are proud, not omniscient.', 'red', 'General', null, { frontier: true, routine: marshal, skill: 2 }],
  ['thorn', 'Captain Lio', 'red', 'Lead Eda and Hugh to claim the bell for Redhaven. Heed Vey.', 'red', 'Captain', 'regent', { skill: 2, routine: 'if (!ctx.sealed && ctx.hour === 1) return await this.wait(4)\n' + captain }],
  ['rose', 'Bea', 'red', 'Carry food and news between the bridge and Redhaven.', 'red', 'Courier', 'regent', provisions],
  ['nell', 'Nell', 'keep', 'Keep faith with Captain Alden. Be wary of rumors.'],
  ['pip', 'Pip', 'keep', 'Obey Captain Alden. Remember who shares food.'],
  ['ed', 'Eda', 'red', 'Follow Captain Lio. Doubt dramatic appeals.', 'red', 'Guard', 'thorn'],
  ['hugh', 'Hugh', 'red', 'Follow Captain Lio. Be quick to believe news.', 'red', 'Guard', 'thorn'],
  ['fox', 'Sable', 'east', 'Ring the bell for Redhaven. Bluff about relief on the road.', 'red', 'Scout', 'thorn', scout],
]
export function fresh() {
  const s = {
    rev: 0,
    t: 1,
    clock: 0,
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
    units: roster.map((row) => unit(...row)),
  }
  s.units.find((a) => a.id === 'fox').state.call = 'Fresh relief is just around the bend!'
  embody(s)
  initialize(s)
  for (const a of s.units.filter((u) => u.side === 'blue')) remember(s, a)
  s.intel.keep = record(s, 'keep')
  s.intel.west = record(s, 'west')
  observe(s, s.player)
  return s
}
const foes = (s, a) => here(s, a.at).filter((b) => b.side !== a.side && b.side !== 'vale' && nearby(a, b)).length
function publicUnit(s, a) {
  return {
    id: a.id,
    at: a.at,
    name: a.name,
    side: a.side,
    rank: a.rank,
    superior: a.superior,
    people: 1,
  }
}
function record(s, x, news = [], witness) {
  return {
    at: x,
    t: s.t,
    clock: s.clock,
    witness: witness?.name ?? 'Council',
    units: residents(s)
      .filter((a) => present(a, x))
      .filter((a) => !a.inside && a !== witness && (!witness || sight(witness, a, s.t, s.weather)))
      .map((a) => publicUnit(s, a)),
    stock: s.stores[x],
    news,
  }
}
function remember(s, a) {
  const { oath, version, name, id, routine } = a
  s.books[id] = {
    id,
    name,
    rank: a.rank,
    superior: a.superior,
    routine,
    methods: a.methods,
    oath,
    version,
    files: programFiles(a),
    seen: s.t,
  }
}
function merge(dest, src) {
  for (const [x, r] of Object.entries(src))
    if (!dest[x] || (r.clock ?? 0) >= (dest[x].clock ?? 0)) dest[x] = r
}
export function observe(s, a) {
  if (a.inside || !present(a)) return
  const prior = a.papers[a.at]
  if (prior?.t !== s.t) rememberFact(s, a, 'sight', label(a.at) + ' · ' + (s.stores[a.at] ?? 0) + ' rations')
  a.papers[a.at] = record(s, a.at, prior?.t === s.t ? prior.news : [], a)
  if (a === s.player && a.at === 'keep') merge(a.papers, s.intel)
}
function local(s) {
  return here(s, 'keep')
    .filter((a) => a.side === 'blue' && !a.inside)
    .map((a) => ({
      ...publicUnit(s, a),
      food: a.food,
      morale: a.morale,
      fatigue: a.fatigue,
      skill: a.skill,
      thinking: !!a.thinking,
      doing: a.doing?.kind ?? null,
      wetness: a.wetness,
      inside: a.inside ?? null,
      activities: (a.events ?? []).map((e) => ({ name: e.event.name })),
      training: a.training,
      order: a.order,
      version: a.version,
    }))
}
export function view(s) {
  const commander = s.player
  const intel = { ...s.intel, keep: record(s, 'keep', s.intel.keep.news) }
  return {
    rev: s.rev,
    weather: s.weather,
    workshops: s.fixtures
      .filter((o) => o.at === 'keep')
      .map(({ id, kind, name, notice, methods, version, grain, fault, events }) => ({
        id,
        kind,
        name,
        notice,
        methods,
        version,
        grain,
        fault,
        waiting: events?.length ?? 0,
      })),
    clock: s.clock,
    untilBell: untilBell(s),
    hourLength: HOUR,
    t: s.t,
    time: today(s.t),
    day: Math.ceil(s.t / 4),
    sightings: s.units
      .filter((b) => b.at !== 'keep' && !b.inside && sight(commander, b, s.t, s.weather))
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
          visible: sight(commander, { at, id: 'landmark' }, s.t, s.weather),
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
export function log(s, text) {
  s.chronicle.unshift({ t: s.t, text })
}
const workshopManual =
  manual +
  ' On receipt inspect ctx.possessions by event.item. Share an object with await object.pass(person, address), where address is an optional {site, reader}. Use await object.put() to leave a copy in the current room or on the ground; anyone within reach can take it through ctx.nearbyItems. Guard calls using ref.grants. To set a timer, this.remind(seconds, text) and handle onTimer via event.text.' +
  '\nActor events: ' +
  actorEvents.join(', ') +
  '. Use event, this and ctx. Workshop events: ' +
  buildingEvents.join(', ') +
  '. A workshop method uses this.state, this.weather, this.grain, event.visitor and await this.post(text), await this.grind(amount) or await this.dry() for the visitor. Each new workshop gets eight grain.'
const charterTerms =
  'Hire or copy costs 8 crowns, 1 recruit and 4 food. Revise costs 3 crowns. Each new or revised program trains in the yard at Greykeep until the hour ends, then starts. Orders replace previous orders and interrupt what the hearer is doing. Only present people hear you. Places are ids. Walking takes real time. A handoff needs both parties in one place. Arrivals bring their reports.'
// What Mira sees in council: the request, the recent conversation and the yard.
export function room(s, message) {
  const { books, chat, intel, chronicle, local: present } = view(s)
  return {
    request: message,
    history: chat.slice(-10),
    situation: { intel, events: chronicle.slice(0, 8), gold: s.gold, levy: s.levy, food: s.stores.keep, bells: s.bells, hour: s.t, objective },
    present: present.map(({ id, name, rank, order, ready, food }) => ({ id, name, rank, order, ready, food })),
    pupils: present.map((a) => ({
      id: a.id,
      name: a.name,
      rank: a.rank,
      superior: a.superior,
      oath: books[a.id]?.oath ?? '',
      routine: books[a.id]?.routine ?? '',
      methods: books[a.id]?.methods ?? {},
      lessons: s.units.find((u) => u.id === a.id)?.lessons ?? [],
    })),
    workshops: s.fixtures.filter((o) => o.at === 'keep' && o.building).map(({ id, name, methods }) => ({ id, name, methods })),
    manual: loopManual + ' ' + manual,
    workshopManual,
    terms: charterTerms,
  }
}
// Check a proposal the way the world would take it: compile every method, then run it briefly in a fictional yard.
async function verify(s, p) {
  const building = p.kind === 'workshop'
  const changes = {}
  for (const { event, body, question, options } of p.handlers ?? []) {
    if (question) {
      check(options?.length >= 2 && options.every((v) => v.trim()), 'Supply at least two answers for a personal decision.')
      changes[event] =
        'event.choice = await this.decide(' + ['verse', question, options].map((x) => JSON.stringify(x)).join(', ') + ', event)\n' + body
    } else changes[event] = body
  }
  p.methods = bodies(changes, building)
  for (const body of Object.values(p.methods)) compile(body)
  if (building) {
    const original = s.fixtures.find((o) => o.id === p.workshop && o.at === 'keep')
    check(!p.workshop || original, 'Choose a workshop at Greykeep.')
    check(p.name?.trim() && Object.keys(p.methods).length, 'Give the workshop a name and a method.')
    p.version = original?.version
    const trial = fresh()
    const sample = { id: 'shop-trial', kind: 'workshop', building: true, name: p.name, grain: 8, methods: p.methods, state: {}, at: 'keep', version: 1, events: [] }
    trial.fixtures.push(sample)
    for (const name of Object.keys(p.methods))
      trial.fixtures.at(-1).events.push({ id: 'trial-' + name, event: { name, hour: 1, visitor: trial.units[0].name, visitorId: trial.units[0].id, weather: 'Rain' } })
    await trialRun(trial, 3, (o) => o === sample)
    check(!sample.fault, sample.fault)
  }
  if (['hire', 'revise', 'copy'].includes(p.kind)) {
    check(p.name?.trim() && p.oath?.trim(), 'The charter needs a name and oath.')
    const target =
      s.units.find((a) => a.id === p.pupil && a.side === 'blue' && present(a, 'keep') && !a.inside) ||
      unit('pupil', p.name, 'keep', p.oath)
    if (!p.routine?.trim()) p.routine = target.routine
    compile(p.routine)
    await rehearse(s, null, 'quiet', p.routine)
  }
  if (p.kind === 'order') {
    const a = here(s, 'keep').find((u) => u.id === p.pupil && u.side === 'blue')
    check(a && p.words?.trim(), 'Name a ready person present and the words of the order.')
  }
}
// Mira's council drafts; the world checks the draft; one failed check returns to the stage that drafted it.
export async function chat(s, message, counsel) {
  check(message.trim(), 'Write to Mira first.')
  const base = room(s, message)
  let p = await counsel(base)
  try {
    await verify(s, p)
  } catch (e) {
    p = await counsel({ ...base, retry: { kind: p.kind, problem: e.message } })
    await verify(s, p)
  }
  s.chat.push({ from: 'You', text: message }, { from: 'Mira', text: p.reply })
  s.draft = p.kind === 'advice' ? null : { ...p, proposal: p.kind }
}
export function seal(s) {
  const p = s.draft
  check(p, 'Speak with Mira first.')
  if (p.proposal === 'workshop') {
    check(s.gold >= 3, 'You need three crowns.')
    let o = s.fixtures.find((o) => o.at === 'keep' && o.id === p.workshop)
    check(!p.workshop || (o && o.version === p.version), 'This workshop changed. Request a fresh charter.')
    if (!o) {
      s.serial = (s.serial ?? 0) + 1
      o = {
        id: 'shop-' + s.serial,
        at: 'keep',
        kind: 'workshop',
        building: true,
        version: 0,
        state: {},
        methods: {},
        grain: 8,
        notice: '',
      }
      s.fixtures.push(o)
    }
    lifeOf(s)?.release(o)
    o.name = p.name
    o.version++
    o.events = []
    delete o.fault
    Object.assign(o.methods, p.methods)
    s.gold -= 3
    log(s, o.name + ' received its charter.')
    s.draft = null
    return
  }
  let a = here(s, 'keep').find((u) => u.id === p.pupil && !u.inside && !u.training && u.side === 'blue')
  if (p.proposal !== 'hire') check(a, 'That person must be ready at Greykeep. Ask Mira for a new draft.')
  if (p.proposal === 'order') {
    check(p.words.trim(), 'The order is empty.')
    const order = { speech: p.words, to: a.id }
    check(
      listen(s.player, a, order, s.t, 0, s.weather)?.understood,
      'Step closer so they can hear the words.',
    )
    for (const listener of residents(s)) hear(s, s.player, listener, order)
    a.order = p.words
    a.state.briefed = false
    lifeOf(s)?.interrupt(a, 'A new order: ' + p.words, { halt: true, restart: true })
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
        'blue',
        'Guard',
        p.superior === 'commander' ? 'commander' : 'ash',
      )
      if (a) {
        u.methods = { ...a.methods }
        u.judgments = [...a.judgments]
        u.methodVerses = { ...a.methodVerses }
        u.rank = a.rank
        u.superior = a.superior
        u.lessons = [...a.lessons]
        u.learned = structuredClone(a.learned)
        u.parent = a.id
      }
      a = u
      a.food = 4
      s.levy--
      s.stores.keep -= 4
      s.units.push(a)
    } else {
      lifeOf(s)?.release(a)
      a.version++
    }
    for (const name of Object.keys(p.methods)) delete a.methodVerses?.[name]
    Object.assign(a, {
      routine: p.routine,
      verse: undefined,
      motion: null,
      walk: undefined,

      methods: { ...a.methods, ...p.methods },
      events: [],
      name: p.name,
      oath: p.oath,
      training: true,
      state: {},
      doing: null,
      order: '',
    })
    s.gold -= add ? 8 : 3
    remember(s, a)
    log(s, a.name + ' trains in the yard until the hour ends.')
  }
  s.draft = null
}
export function scene(s, a) {
  const local = (b) => nearby(a, b) && path(a, b).distance <= 8
  const cast = allPeople(s)
  const crew = cast.filter(local),
    friends = crew.filter((b) => b !== a && b.side === a.side)
  const acts = ['rest']
  if (!a.training) {
    if (!a.inside && present(a)) acts.push('drill')
    if (!a.inside && present(a) && feature(a.at, 'score')) acts.push('claim')
    const doors = landmarks(s.fixtures)
    const canUse = (act) =>
      s.fixtures.some((o, i) => o.at === a.at && o.act === act && reachable(a, doors[i]))
    if (s.stores[a.at] > 0 && a.food < 10 && canUse('load')) acts.push('load')
    if (a.food > 1 && friends.some((b) => b.food < 10)) acts.push('give')
    if (a.side !== 'vale' && canUse('recruit') && s.stores[a.at] >= 3) acts.push('recruit')
  }
  const visible = cast.filter((b) => local(b) || (!a.inside && !b.inside && sight(a, b, s.t, s.weather)))
  if (!visible.includes(a)) visible.push(a)
  return {
    objective,
    objectiveSite,
    ...terrain(a.at),
    learned: a.learned,
    beliefs: a.beliefs ?? [],
    places: Object.fromEntries(Object.keys(atlas).map((x) => [x, label(x)])),
    [recallService]: readerFor(s, a),
    motion: a.motion ?? null,
    doing: a.doing?.kind ?? null,
    inTown: present(a),

    lessons: a.lessons,
    objects: survey(s, a, acts),
    possessions: inventory(a),
    nearbyItems: nearbyItems(s, a),
    inside: a.inside ?? null,
    weather: s.weather,
    wetness: a.wetness ?? 0,
    memories: Object.values(a.memories ?? {}),
    next: Object.fromEntries(Object.keys(atlas).map((x) => [x, direction(a.at, x)])),
    id: a.id,
    at: a.at,
    name: a.name,
    side: a.side,
    rank: a.rank,
    superior: a.superior,
    training: a.training,
    home: a.home ?? (a.side === 'blue' ? 'keep' : 'red'),
    roads: Object.fromEntries(Object.entries(atlas).map(([k, v]) => [k, v[4]])),
    food: a.food,
    morale: a.morale,
    fatigue: a.fatigue,
    skill: a.skill,
    hour: s.t,
    daypart: today(s.t).toLowerCase(),
    untilBell: Math.round(untilBell(s) * 10) / 10,
    here: a.at,
    foes: foes(s, a),
    households,
    regard: a.side === 'vale' ? regard(s, a) : { witnessed: 0, digest: '', promises: [] },
    stock: present(a) ? (s.stores[a.at] ?? 0) : 0,
    acts,
    letters: contents(a, 'letter'),
    state: a.state,
    receipts: Object.values(reports(a)),
    sealed: a.order,
    memory: a.memory,
    voices: a.heard,
    sounds: a.sounds ?? [],
    visible: visible.map((b) =>
      reference(
        a === b ? 'Me' : 'Person',
        {
          ...publicUnit(s, b),
          distance: a === b ? 0 : Math.ceil(path(a, b).distance),
          food: local(b) && b.side === a.side ? b.food : undefined,
        },
        local(b) ? 'local' : 'distant',
        a === b
          ? [
              'look',
              'listen',
              'say',
              'travelTo',
              'decide',
              'surroundings',
              'bind',
              'remind',
              'remember',
              'recall',
              'believe',
              'write',
            ]
          : local(b)
            ? a.inside
              ? ['tell']
              : ['approach', 'tell']
            : a.inside
              ? []
              : ['approach'],
      ),
    ),
    bells: s.bells,
  }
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
// The road through mapped places from one place to another, not counting the start.
export function roadTo(from, to) {
  if (from === to) return [to]
  const back = { [from]: null }
  const frontier = [from]
  for (const at of frontier)
    for (const next of atlas[at][4].split(' ')) {
      if (Object.hasOwn(back, next)) continue
      back[next] = at
      if (next === to) {
        const path = [to]
        while (back[path[0]] !== from) path.unshift(back[path[0]])
        return path
      }
      frontier.push(next)
    }
}
// News of something that happened at a place: every witness there writes it into their papers.
export function news(s, x, text) {
  for (const a of residents(s)) {
    if (a.at !== x || a.inside || !present(a)) continue
    const prior = a.papers[x]?.t === s.t ? a.papers[x].news : []
    a.papers[x] = record(s, x, [...prior, text], a)
  }
  if (x === 'keep') {
    s.intel.keep = record(s, x, [...(s.intel.keep?.t === s.t ? s.intel.keep.news : []), text])
    log(s, text)
  }
}
// Once a second everyone takes in what they see: places, people they recognise, and the yard's records.
export function observeAll(s) {
  const recent = (v) => (v.hour ?? s.t) >= s.t - 1
  s.voices = (s.voices ?? []).filter(recent)
  for (const a of [...residents(s), s]) a.sounds = (a.sounds ?? []).filter(recent)
  for (const a of allPeople(s)) a.heard = (a.heard ?? []).filter(recent)
  s.travel = (s.travel ?? []).filter((m) => (m.clock ?? s.clock) > s.clock - 6)
  for (const a of allPeople(s)) observe(s, a)
  for (const a of residents(s)) {
    const v = scene(s, a)
    for (const b of v.visible) {
      if (b.id === a.id) continue
      const known = a.memories[b.id]
      if (known && known.hour < s.t - 1) queue(s, a, 'onRecognize', { visitor: b.name, at: b.at })
      if (known?.hour !== s.t || known?.at !== b.at) rememberFact(s, a, 'sight', b.name, { person: b.id, at: b.at })
      a.memories[b.id] = { id: b.id, name: b.name, at: b.at, hour: s.t }
    }
  }
  for (const a of s.units)
    if (present(a, 'keep') && !a.inside && a.side === 'blue') {
      remember(s, a)
      merge(s.intel, reports(a))
    }
  observe(s, s.player)
}
// Run a valley for a few seconds with a mind that always takes the first answer, recording what people did.
async function trialRun(yard, seconds, watched = () => true) {
  const did = []
  const life = createLife(yard, {
    think: async (_, input) => ({ value: input.options[0] }),
    onAct: (o, kind, args, result) => watched(o) && did.push({ at: Math.round(yard.clock * 10) / 10, act: kind, args, ...(result ?? {}) }),
  })
  try {
    await life.advance(seconds)
    life.save()
  } finally {
    await life.close()
  }
  return did
}
// A yard trial uses invented neighbours. A draft can never query the live map.
export async function rehearse(s, id, scenario, routine) {
  const code = routine ?? (id === 'draft' ? s.draft?.routine : s.books[id]?.routine)
  check(code, 'Choose a charter in the yard.')
  const yard = fresh()
  const a = yard.units[0]
  const namedInYard = (who) => yard.units.find((u) => u.id === who)
  for (const u of residents(yard)) if (u !== a) u.routine = ''
  a.routine = code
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
        hour: 1,
      },
    ]
    namedInYard('thorn').at = 'keep'
  }
  const did = await trialRun(yard, 6, (o) => o === a)
  if (a.fault) throw Error(a.fault)
  return { seconds: 6, did, state: a.state, said: (yard.voices ?? []).map((v) => v.speaker + ': ' + v.text) }
}
