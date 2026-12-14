import { seedShrines } from './shrines.mjs'
import { deadlines } from './compacts.mjs'
import { neighbours } from './households.mjs'
import { recallService, readerFor, rememberFact } from './memory.mjs'
import { ready as cueReady } from './cognition.mjs'
import { delivery } from './speech.mjs'
import {
  reminders,
  resume,
  suspend,
  inquiry,
  answered,
  resumeFixtures,
  starter,
  initialize,
  nearby,
  survey,
  checkInteraction,
  interact,
  calendar,
  bodies,
  buildingEvents,
  invoke,
} from './life.mjs'
import {
  reference,
  execute,
  manual,
  pulse,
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
  sound,
  sight,
  path,
  levels,
  objectiveSite,
} from './public/valley.mjs'
import { queue, actorEvents, residents, cast as allPeople } from './actors.mjs'
import { reports, contents, write, inventory, nearbyItems } from './possessions.mjs'
import { library, bindBook, validateBook, judgments } from './books.mjs'
import { start, walk } from './motion.mjs'

import { present, landmarks, reachable } from './public/paths.mjs'
export { atlas }
export function embody(s) {
  seedShrines(s)
  s.player ??= {
    ...unit('commander', 'Commander', 'keep', 'Keep Crown Bridge for Greykeep.', 'blue', 'Commander', null),
    place: { x: 18, y: 50.5 },
    methods: {},
    pack: library(),
    routine: 'return ctx.wait()',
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
    routine: 'return ctx.wait()',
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
  v.beat = s.beat
  if (a === s.player && v.understood && b !== a) v.audio = delivery(s, b, d)
  a.heard.push(v)
  if (v.understood) rememberFact(s, a, 'voice', v.text, { person: v.speaker })
  queue(s, a, 'onHear', { voice: v })
  if (v.direct && v.understood) queue(s, a, 'onAddressed', { voice: v })
  if (v.direct && v.understood && d.command && b.side === a.side && b.id === a.superior) {
    a.order = d.command
    a.pending = null
    a.replies = []
    a.state.briefed = false
  }
  return v
}
const objective =
  'The household that keeps Crown Bridge sets the bread toll. Ring its bell for six watches, or lead after 16. Ring by using claim on the bridge with the highest total presence. Tied contests give neither side a bell. Villagers stand for whichever household they choose. A claimant carrying the Silver Leaf adds twelve. People on duty consume one ration per watch.'
const here = (s, x) => s.units.filter((a) => present(a, x))
const label = (x) => atlas[x][0]
const check = (v, m) => {
  if (!v) throw Error(m)
}
const today = (t) => ['Dawn', 'Noon', 'Dusk', 'Night'][(t - 1) % 4]
const bound = (n, m = 10) => Math.max(0, Math.min(m, n))
function unit(id, name, at, oath, side = 'blue', rank = 'Guard', superior = 'ash', setup = {}) {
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
  ['thorn', 'Captain Lio', 'red', 'Lead Eda and Hugh to claim the bell for Redhaven. Heed Vey.', 'red', 'Captain', 'regent', { skill: 2, routine: 'if (!ctx.sealed && ctx.watch === 1) return ctx.wait()\n' + captain }],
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
    beat: s.beat,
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
    if (!dest[x] || r.t * 4 + r.beat >= dest[x].t * 4 + dest[x].beat) dest[x] = r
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
      thinking: !!a.pending,
      wetness: a.wetness,
      inside: a.inside ?? null,
      activities: a.events.map((e) => ({ name: e.event.name, thinking: !!e.pending })),
      acted: !!a.acted,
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
    beat: s.beat,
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
function log(s, text) {
  s.chronicle.unshift({ t: s.t, text })
}
const workshopManual =
  manual +
  ' On receipt inspect ctx.possessions by event.item. Share any object with await object.pass(person,address), where address is an optional {site,reader}. Use object.put() to leave a copy in the current room or on the ground. Anyone within reach can take it through ctx.nearbyItems. A method can call await this.resumeIn(beats,progress) to run again with event.progress. Guard calls using ref.grants. To set a timer, await this.remind(beats,text) and handle onTimer via event.text.' +
  '\nActor events: ' +
  actorEvents.join(', ') +
  '. Use event, this and ctx. Return nothing after updating ctx.state, or ctx.play(plan). Workshop events: ' +
  buildingEvents.join(', ') +
  '. Use this.state, this.weather, event.visitor and await this.post(text), await this.grind(amount) or await this.dry() for a visitor. Each new workshop gets eight grain.'
const charterTerms =
  'Hire or copy costs 8 crowns, 1 recruit and 4 food. Revise costs 3 crowns. All require a training watch in keep. Orders replace previous orders. Only present people hear you. Routes are ids. Walking an edge takes real time. A handoff needs both parties in one place. Arrivals bring their reports.'
// What Mira sees in council: the request, the recent conversation and the yard.
export function room(s, message) {
  const { books, chat, intel, chronicle, local: present } = view(s)
  return {
    request: message,
    history: chat.slice(-10),
    situation: { intel, events: chronicle.slice(0, 8), gold: s.gold, levy: s.levy, food: s.stores.keep, bells: s.bells, watch: s.t, objective },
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
// Check a proposal the way the world would take it: compile it and rehearse it on a fictional yard.
async function verify(s, p) {
  const building = p.kind === 'workshop'
  const changes = {}
  for (const { event, body, question, options } of p.handlers ?? []) {
    if (question) {
      check(options?.length >= 2 && options.every((v) => v.trim()), 'Supply at least two answers for a personal decision.')
      changes[event] =
        'event.choice=await this.decide(' + ['verse', question, options].map((x) => JSON.stringify(x)).join(',') + ',event)\n' + body
    } else changes[event] = body
  }
  p.methods = bodies(changes, building)
  if (building) {
    const original = s.fixtures.find((o) => o.id === p.workshop && o.at === 'keep')
    check(!p.workshop || original, 'Choose a workshop at Greykeep.')
    check(p.name?.trim() && Object.keys(p.methods).length, 'Give the workshop a name and a method.')
    p.version = original?.version
    const sample = { name: p.name, grain: 8, methods: p.methods, state: {}, at: 'keep' }
    const trial = fresh()
    for (const name of Object.keys(p.methods))
      await invoke(trial, sample, name, name === 'onWatch' || name === 'onWeatherChanged' ? null : trial.units[0])
  }
  if (['hire', 'revise', 'copy'].includes(p.kind)) {
    check(p.name?.trim() && p.oath?.trim(), 'The charter needs a name and oath.')
    const target =
      s.units.find((a) => a.id === p.pupil && a.side === 'blue' && present(a, 'keep') && !a.inside) ||
      unit('pupil', p.name, 'keep', p.oath)
    if (!p.routine?.trim()) p.routine = target.routine
    await plans(scene(s, target), p.routine)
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
    a.replies = []
    a.order = p.words
    a.pending = null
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
    } else a.version++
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
  const local = (b) => nearby(a, b) && path(a, b).distance <= 8
  const cast = allPeople(s)
  const crew = cast.filter(local),
    friends = crew.filter((b) => b !== a && b.side === a.side)
  const steps = a.training || a.inside ? [a.at] : [a.at, ...atlas[a.at][4].split(' ')]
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
    intentions: a.events.filter((t) => t.event.goal).map(({ event: { goal, cue } }) => ({ goal, cue })),
    motion: a.motion ?? null,
    inTown: present(a),

    lessons: a.lessons,
    objects: survey(s, a, acts),
    possessions: inventory(a),
    nearbyItems: nearbyItems(s, a),
    inside: a.inside ?? null,
    weather: s.weather,
    wetness: a.wetness ?? 0,
    memories: Object.values(a.memories ?? {}),
    event: { name: 'live', watch: s.t },
    beat: s.beat,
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
    watch: s.t,
    here: a.at,
    foes: foes(s, a),
    households,
    regard: a.side === 'vale' ? regard(s, a) : { witnessed: 0, digest: '', promises: [] },
    stock: present(a) ? (s.stores[a.at] ?? 0) : 0,
    steps,
    acts,
    receivers: friends.filter((b) => b.food < 10).map((b) => b.id),
    letters: contents(a, 'letter'),
    state: a.state,
    receipts: Object.values(reports(a)),
    sealed: a.order,
    memory: a.memory,
    voices: a.heard,
    sounds: a.sounds ?? [],
    visible: visible.map((b) =>
      reference(
        a === b ? 'Actor' : 'Person',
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
              ...(a.methods && Object.keys(a.methods).length ? ['resumeIn', 'intend'] : []),
            ]
          : local(b)
            ? ['approach', 'tell']
            : [],
      ),
    ),
    bells: s.bells,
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
    check(
      p.for === undefined || ((p.act ?? 'rest') === 'claim' && households.some((h) => h.id === p.for)),
      'Claim for blue or red, at the bell.',
    )
    check(
      p.state === undefined || (p.state && typeof p.state === 'object' && !Array.isArray(p.state)),
      'Use an object for private state.',
    )
    check(p.volume === undefined || Object.hasOwn(levels, p.volume), 'Choose whisper, speak or shout.')
    check(
      p.to === undefined || v.visible.some((b) => b.scope === 'local' && b.id !== v.id && b.id === p.to),
      'Address a person present.',
    )
    if (p.approach !== undefined)
      check(
        v.visible.some((b) => b.scope === 'local' && b.id !== v.id && b.id === p.approach) &&
          (p.step ?? v.here) === v.here &&
          (p.act ?? 'rest') === 'rest',
        'Approach a person here as your action.',
      )
    if (p.bind !== undefined) {
      check(p.bind && p.motion === undefined, 'Choose a single physical action.')
      validateBook(p.bind)
    }
    if (p.write !== undefined)
      check(
        p.write &&
          typeof p.write.text === 'string' &&
          p.write.text.trim() &&
          (p.write.site === undefined || v.receipts.some((r) => r.at === p.write.site)) &&
          !p.bind &&
          p.motion === undefined,
        'Write a letter using a report you possess.',
      )
    if (p.motion !== undefined || p.bind !== undefined || p.write !== undefined) {
      check(
        !v.training &&
          (p.step ?? v.here) === v.here &&
          !p.interact &&
          !p.approach &&
          (p.act ?? 'rest') === 'rest',
        'Use one available action.',
      )
    }
    if (p.motion !== undefined && p.motion !== null) {
      const m = p.motion
      check(
        !v.inside &&
          (m.person
            ? v.visible.some((b) => b.id !== v.id && b.id === m.person) &&
              Number.isFinite(m.distance) &&
              m.distance >= 1 &&
              ['last', 'stop'].includes(m.lost)
            : Array.isArray(m.sites) &&
              m.sites.length &&
              m.sites.every((id) => typeof id === 'string' && Object.hasOwn(atlas, id))),
        'Follow someone visible at least one pace away or choose mapped sites.',
      )
    }
    checkInteraction(v, p)
    const seen = new Set()
    let total = 0
    for (const t of p.transfers ?? []) {
      const b = v.visible.find(
        (b) => b.scope === 'local' && b.id === t.to && b.id !== v.id && b.side === v.side,
      )
      check(
        b &&
          !seen.has(t.to) &&
          Number.isInteger(t.food) &&
          t.food >= 0 &&
          t.food + b.food <= 10 &&
          typeof t.text === 'string' &&
          (t.dispatch === undefined || (t.text.trim() && v.receipts.some((r) => r.at === t.dispatch))),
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
    motion: p.motion,
    bind: p.bind,
    write: p.write,

    approach: p.approach,
    interact: p.interact,
    for: p.for,
    lesson: p.lesson ?? '',
    state: p.state ?? a.state,
    transfers: p.transfers ?? [],
  }
}
// A routine runs every beat. A private judgment suspends it until the answer arrives; meanwhile
// the person keeps their place. A broken routine waits and is reported in the yard.
async function runActor(s, a, answers) {
  if (a.acted) return
  if (a.training) return s.beat === 3 ? immediate(a, { title: 'Training in the yard' }) : undefined
  if (!a.routine) return
  if (a.pending) {
    if (!answers.has(a.pending.key)) return
    const value = answered(s, a, a.pending.input, answers.get(a.pending.key))
    a.replies = [...(a.replies ?? []).filter((r) => r.key !== a.pending.input.key), { key: a.pending.input.key, value }]
    a.pending = null
  }
  const v = scene(s, a)
  let turn
  try {
    turn = await pulse(a.routine, { ...v, replies: a.replies })
    if (turn.kind !== 'ask') a.replies = []
    if (turn.list) checkPlans(v, turn.list)
    reminders(s, a, turn)
  } catch (e) {
    a.replies = []
    a.fault = e.message
    if (present(a, 'keep') && !a.inside) log(s, a.name + ' · ' + e.message)
    return
  }
  delete a.fault
  if (turn.kind === 'ask') {
    a.pending = { since: s.t * 4 + s.beat, key: a.id + '-' + s.t + '-' + s.beat, input: inquiry(s, a, turn) }
    return
  }
  a.state = turn.state
  if (turn.kind === 'play') return immediate(a, turn.list[0])
}

// A reaction can wait on intelligence independently of the recurring method.
// Commit state in arrival order. Only the first ready physical proposal can act.
async function react(s, a, answers) {
  let action
  const keep = []
  const snapshot = scene(s, a)
  const incoming = a.events
  a.events = []
  for (const b of snapshot.visible) {
    if (b.id === a.id) continue
    if (a.memories[b.id] && a.memories[b.id].watch < s.t - 1)
      queue(s, a, 'onRecognize', { visitor: b.name, at: b.at })
    if (a.memories[b.id]?.watch !== s.t || a.memories[b.id]?.at !== b.at)
      rememberFact(s, a, 'sight', b.name, { person: b.id, at: b.at })
    a.memories[b.id] = { id: b.id, name: b.name, at: b.at, watch: s.t }
  }
  for (const task of incoming) {
    if (task.event.due > s.t * 4 + s.beat || (!task.pending && !cueReady(task.event.cue, snapshot))) {
      keep.push(task)
      continue
    }
    const { event } = task
    const method = a.methods[event.name]
    if (!method) continue
    if (!resume(s, a, task, answers)) {
      keep.push(task)
      continue
    }
    try {
      const v = { ...snapshot, state: a.state, event, replies: task.replies }
      const turn = await pulse(method, v, event.name)
      if (turn.kind === 'ask') {
        suspend(s, task, a, turn)
        keep.push(task)
        continue
      }
      check(turn.kind === 'wait' || turn.kind === 'play', 'Return ctx.play or finish the event.')
      check(
        turn.state && typeof turn.state === 'object' && !Array.isArray(turn.state),
        'Keep event state in an object.',
      )
      if (turn.kind === 'play') {
        if (a.acted || a.training || action) {
          keep.push(task)
          continue
        }
        checkPlans(v, turn.list)
      }
      reminders(s, a, turn, event)
      if (turn.kind === 'play') {
        action = turn.list[0]
      }
      a.state = turn.kind === 'play' && action.state ? action.state : turn.state
    } catch (e) {
      if (present(a, 'keep') && !a.inside) log(s, a.name + ' · ' + event.name + ' · ' + e.message)
    }
  }
  a.events = [...keep, ...a.events]
  if (action) return immediate(a, { ...action, state: a.state })
}

// Only ready decisions commit. A suspended actor has no vote on the world clock.
export async function tick(s, answers = new Map(), seconds = 5.5) {
  check(!s.end, 'This campaign is over.')
  initialize(s)
  walk(s, seconds)
  for (const a of allPeople(s)) observe(s, a)
  await resumeFixtures(s, answers)
  s.travel = []
  await react(s, s.player, answers)
  const ready = new Map()
  for (const a of residents(s)) {
    const d = (await react(s, a, answers)) ?? (await runActor(s, a, answers))
    if (d) {
      validate(s, a, d)
      ready.set(a, d)
    }
  }
  await settle(s, ready)
  initialize(s)
}
async function settle(s, by) {
  const commander = s.player
  const closing = s.beat === 3
  const moves = new Map()
  for (const [a, d] of by) {
    a.acted = true
    if (d.motion !== undefined) start(a, d.motion)
    if (d.approach || d.interact || d.step !== a.at) start(a)
    if (d.state !== undefined) a.state = d.state
    for (const t of d.transfers ?? []) {
      const b = allPeople(s).find((b) => b.id === t.to)
      const n = Math.min(t.food, 10 - b.food)
      a.food -= n
      b.food += n
      if (n) queue(s, b, 'onGift', { from: a.name, food: n })
      if (n) rememberFact(s, b, 'gift', a.name + ' gave me ' + n + ' loaves.', { person: a.name })
      if (t.text) {
        write(s, a, b, t.text, t.dispatch)
      }

      if (present(a, 'keep') && !a.inside)
        log(
          s,
          a.name + ' passed ' + n + ' food' + (t.text ? ' and a sealed note' : '') + ' to ' + b.name + '.',
        )
    }
  }
  const recent = (v) => v.watch >= s.t - 1
  s.voices = (s.voices ?? []).filter(recent)
  for (const a of [...residents(s), s]) a.sounds = (a.sounds ?? []).filter(recent)
  function emit(source, kind) {
    for (const listener of allPeople(s)) {
      if (listener === source) continue
      const event = sound(source, listener, kind, s.t)
      if (event) {
        ;(listener === commander ? s : listener).sounds.push(event)
        if (listener !== commander) queue(s, listener, 'onNoise', { sound: event })
      }
    }
  }
  for (const a of allPeople(s)) a.heard = a.heard.filter(recent)
  for (const [b, d] of by) {
    if (d.step !== b.at || d.approach) emit(b, 'footsteps')
    else if (d.act === 'drill' || b.training) emit(b, 'practice')
    else if (d.act === 'load') emit(b, 'loading')
    for (const a of residents(s)) hear(s, b, a, d)
    const voice = hear(s, b, commander, d)
    if (voice) {
      if (voice.understood) s.journey.journal.push({ who: voice.speaker, text: voice.text })
      s.voices.push(voice)
      log(s, voice.speaker + ' · ' + voice.db + ' dB · ' + (voice.text || 'Indistinct voice'))
    }
  }
  const news = Object.fromEntries(Object.keys(atlas).map((x) => [x, []]))
  for (const [x, events] of Object.entries(news)) {
    const locals = residents(s).filter((a) => a.at === x)
    for (const a of locals) {
      const d = by.get(a)
      if (!d) continue
      a.claim = d.act === 'claim' && d.step === x
      a.claimFor = a.claim ? (d.for ?? a.side) : null
      a.lastReport = d.report
      a.memory = d.memory
      if (d.lesson && !a.lessons.includes(d.lesson)) {
        a.lessons.push(d.lesson)
        a.version++
      }
      if (a.training) {
        a.training = false
        a.skill = bound(a.skill + 1, 4)
        events.push(a.name + ' completed training.')
        continue
      }
      if (d.write) {
        write(s, a, a, d.write.text, d.write.site)
        continue
      }
      if (d.bind) {
        bindBook(s, a, d.bind)
        continue
      }
      if (d.motion !== undefined) continue
      if (d.step !== x) {
        moves.set(a, d.step)
        if (present(a)) events.push(a.name + ' left for ' + label(d.step) + '.')
        continue
      }
      if (d.interact?.method === 'approach') {
        start(a, { fixture: d.interact.id })
        continue
      }
      if (d.interact) {
        await interact(s, a, d.interact)
        if (d.interact.method !== 'use') continue
      }
      if (d.approach) {
        start(a, { person: d.approach, distance: 1, lost: 'stop', once: true })
        continue
      }
      if (d.act === 'rest' && !a.motion) {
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
        if (!a.inside) events.push(a.name + ' loaded ' + n + ' rations.')
      }
      if (d.act === 'recruit' && s.stores[x] >= 3) {
        s.stores[x] -= 3
        const id = 'v' + s.units.length
        const recruit = unit(
          id,
          'Levy ' + s.units.length,
          x,
          'Heed ' + a.name + ' and bring news home.',
          a.side,
          'Guard',
          a.id,
        )
        recruit.inside = a.inside
        recruit.food = 3
        recruit.training = true
        recruit.acted = true
        s.units.push(recruit)
        if (!a.inside) events.push(a.name + ' enrolled ' + recruit.name + '.')
      }
      if (d.act === 'give') {
        const b = [...locals, s.player].find((b) => b.id === d.recipient)
        const n = Math.min(4, 10 - b.food, a.food - 1)
        b.food += n
        a.food -= n
        if (n) queue(s, b, 'onGift', { from: a.name, food: n })
        if (n) rememberFact(s, b, 'gift', a.name + ' gave me ' + n + ' loaves.', { person: a.name })
        if (!a.inside) events.push(a.name + ' gave ' + n + ' rations to ' + b.name + '.')
      }
    }
    const bands = closing
      ? [...locals, s.player].filter((a) => !a.inside && present(a, x) && !moves.has(a) && a.claim)
      : []
    const power = (side) =>
      bands
        .filter((a) => (a === commander ? a.side : a.claimFor) === side)
        .reduce(
          (p, a) =>
            p +
            a.pack.reduce((n, item) => n + (item.presence ?? 0), 0) +
            Math.max(1, 3 * a.skill + a.morale - a.fatigue + (a.food ? 3 : 0)),
          0,
        )
    const blue = power('blue'),
      red = power('red')
    const winner = blue === red ? 'tie' : blue > red ? 'blue' : 'red'
    if (bands.length) {
      events.push('Contest · ' + blue + ' to ' + red + ' · ' + winner)
      if (feature(x, 'score') && present(commander, x) && !commander.inside) {
        s.journey.journal.push({
          who: 'Crown Bridge',
          text:
            'Greykeep ' +
            blue +
            ' · Redhaven ' +
            red +
            ' · ' +
            (winner === 'tie'
              ? 'The rope hangs still.'
              : winner === 'blue'
                ? 'A bell for Greykeep.'
                : 'A bell for Redhaven.'),
        })
      }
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
        if (a.side === 'vale' && a.at === a.home && present(a)) continue
        a.food ? a.food-- : (a.morale = bound(a.morale - 3))
        if (a.morale === 0) {
          const home = a.home ?? (a.side === 'blue' ? 'keep' : 'red')
          moves.set(a, a.at === home ? home : a.previous || atlas[x][4].split(' ')[0])
          a.morale = 3
          a.fatigue = 4
          events.push(a.name + ' broke ranks and withdrew.')
        }
      }
    // Every witness keeps an independent dispatch. Only returning witnesses
    // and written transfers can carry a report. A rank conveys no remote sight.
    for (const a of locals) {
      if (a.inside || !present(a)) continue
      const prior = a.papers[x]?.t === s.t ? a.papers[x].news : []
      const report = by.has(a) ? [a.name + ' · ' + by.get(a).report] : []
      a.papers[x] = record(s, x, [...prior, ...events, ...report], a)
    }
    if (x === 'keep') {
      s.intel.keep = record(s, x, [...(s.intel.keep.t === s.t ? s.intel.keep.news : []), ...events])
      events.forEach((e) => log(s, e))
    }
  }
  for (const [a, dest] of moves) {
    if (a.at === dest || a.inside) continue
    start(a, { sites: [dest], road: true })
    if (present(a, 'keep')) s.travel.push({ actor: publicUnit(s, a), from: a.at, to: dest })
    a.replies = []
    a.pending = null
  }
  for (const a of s.units)
    if (present(a, 'keep') && !a.inside && a.side === 'blue') {
      remember(s, a)
      merge(s.intel, reports(a))
    }
  observe(s, s.player)
  s.beat = (s.beat + 1) % 4
  if (!closing) return
  for (const a of [...s.units, s.mira, ...Object.values(s.locals ?? {})]) {
    a.acted = false
    a.claim = false
    a.claimFor = null
  }
  s.player.claim = false
  s.t++
  deadlines(s)
  await calendar(s)
  if (s.player.food > 0) s.player.food--
  else s.player.fatigue = bound(s.player.fatigue + 1)
  if (s.t <= 16 && s.t % 4 === 1) {
    for (const o of s.fixtures) if (o.market) o.grain += o.market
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
  const code = id === 'draft' ? s.draft?.routine : s.books[id]?.routine
  check(code, 'Choose a charter in the yard.')
  const yard = fresh()
  const a = yard.units[0]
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
