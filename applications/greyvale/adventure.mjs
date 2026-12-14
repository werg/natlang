import { pledge, terms, localStanding, atGuild } from './compacts.mjs'
import { accounts } from './debts.mjs'
import { revise } from './cognition.mjs'
import { readerFor, rememberFact } from './memory.mjs'
import { move, travel, start, walk, active } from './motion.mjs'
import { queue, actorEvents, residents as people, cost } from './actors.mjs'
import { reports, write, contents, transfer, nearbyItems } from './possessions.mjs'
import { bindBook, learn } from './books.mjs'
import { centers, point, gap, landmarks, lights } from './public/paths.mjs'
import { sight, levels } from './public/valley.mjs'
import { hear, observe, wake } from './world.mjs'
import { interact } from './life.mjs'
import { pulse } from './charter.mjs'
import { spend } from './vigil.mjs'

const check = (v, m) => {
  if (!v) throw Error(m)
}
const close = (a, b, r = 4) => a.inside === b.inside && gap(point(a), point(b)) <= r
export const council = (s) =>
  !s.player.inside &&
  s.player.at === 'keep' &&
  close(s.player, s.mira, 9) &&
  gap(point(s.player), centers.keep) < 14
function note(s, who, text) {
  s.journey.journal.push({ who, text })
}
export const atYard = (s) =>
  s.player.at === 'keep' &&
  (s.player.inside === 'keep-yard' ||
    (!s.player.inside &&
      gap(
        point(s.player),
        landmarks(s.fixtures).find((o) => o.id === 'keep-yard'),
      ) < 3.6))
export function authorize(s, action) {
  if (s.end && action !== 'new') throw Error('The crossing has been decided.')
  if (action === 'new' && (s.end || council(s))) return
  if (action === 'rehearse') {
    if (!atYard(s)) throw Error('Stand by the parade yard.')
    return
  }
  if (!council(s)) throw Error('Speak with Mira at Greykeep.')
  if (action === 'seal' && ['hire', 'copy', 'revise'].includes(s.draft?.proposal) && !atYard(s))
    throw Error('Meet Mira outside the parade yard to begin training.')
}
const record = (a) => ({
  id: a.id,
  name: a.name,
  superior: a.superior,
  rank: a.rank,
  appearance: a.appearance,
  side: a.side,
  at: a.at,
  ...point(a),
  inside: a.inside,
  carrying: !!a.pack?.some((b) => b.kind === 'book'),
  heading: a.heading ?? 0,
})
function visible(s, a) {
  return [...people(s), s.player]
    .filter((b) => b !== a && a.inside === b.inside && sight(a, b, s.t, s.weather))
    .map(record)
}
const sayings = {
  'light-keep': 'Greykeep’s reckoning · One loaf taken in ten. The mark beneath is a silver leaf.',
  'light-west': 'The bread oath · East or west, the hand that brings bread shall pass free.',
  'light-mill': 'Orsa’s tally · A girl named Linn took the ford to spare her last loaf. No bread came home.',
}
function targets(s) {
  const a = s.player
  if (a.inside) {
    const o = s.fixtures.find((o) => o.id === a.inside)
    return [
      {
        ...point(a),
        id: o.id,
        name: o.name,
        kind: o.kind,
        verbs: ['leave', ...(o.methods.onVisit ? ['visit'] : []), ...(o.act === 'load' ? ['load'] : [])],
        notice: o.notice,
      },
    ]
  }
  return [
    ...landmarks(s.fixtures).map((b) => {
      const o = s.fixtures.find((o) => o.id === b.id)
      return {
        ...b,
        verbs: [
          ...(b.building ? ['enter'] : []),
          ...(o.act === 'load' ? ['load'] : []),
          ...(o.act === 'claim' && !a.claim ? ['claim'] : []),
          'inspect',
        ],
      }
    }),
    ...lights.map((o) => ({
      ...o,
      notice: s.journey.lights.includes(o.id) ? sayings[o.id] : undefined,
      verbs: s.journey.lights.includes(o.id) ? ['inspect'] : ['kindle'],
    })),
  ]
}
export function field(s) {
  const a = s.player,
    j = s.journey
  const objects = targets(s),
    near = visible(s, a)
  const goal = lights.find((o) => !j.lights.includes(o.id))
  return {
    rev: s.rev,
    structures: landmarks(s.fixtures),
    guild: atGuild(a),
    compacts: (s.compacts ?? []).filter((p) => p.owner === a.id),
    readings: j.readings ?? [],
    nearbyItems: nearbyItems(s, a),
    t: s.t,
    beat: s.beat,
    weather: s.weather,
    end: s.end,
    bells: s.bells,
    reports: reports(a),
    claim: a.claim,
    player: {
      ...record(a),
      food: a.food,
      fatigue: a.fatigue,
      wetness: a.wetness,
      pack: a.pack,
      knowledge: a.lessons,
      marks: j.lights.map((id) => sayings[id]),
    },
    people: near,
    objects,
    council: council(s),
    yard: atYard(s),
    petition: council(s)
      ? { answer: s.chat.at(-1)?.text, draft: s.draft, gold: s.gold, levy: s.levy, food: s.stores.keep }
      : undefined,
    following: s.mira.motion?.person === a.id && near.some((b) => b.id === s.mira.id),
    companionMoving: people(s).some(
      (b) => b.motion?.person === a.id && active(b) && near.some((p) => p.id === b.id),
    ),
    moving: near.some((b) => active(people(s).find((a) => a.id === b.id))),
    lights: j.lights,
    goal,
    route: j.plan.map(({ op, id }) => ({ op, id })),
    code: j.code,
    loans: accounts(readerFor(s, a), s.t),
    promises: readerFor(s, a)({ source: 'promise', limit: 6 }),
    journal: j.journal.slice(-30),
    voices: a.heard.slice(-8),
    sounds: a.sounds.slice(-5),
  }
}
const skills = `ctx.world is the field observation. Return an ordered array of {op,id?,text?,volume?,amount?}. go walks to a site, known object or visible person id. For interactions first go to the object id then issue the verb with that same id. Object verbs are listed on each object. order speaks text to a visible direct report by id and volume, subject to hearing. say broadcasts text, or addresses a visible person id. volume is whisper, speak or shout. give hands amount food to a nearby person id. Use pledge with id,item,version to offer a book on a four-watch loan. At the mill this buys a one-crown guarantee. At the yard seminar uses id,item,version,text for a willing reader and imagined scene. Use release with bearer id and compact (bond id) to ask for its return, hearing with Mira id, compact and text at council for a late insured bond. Use say to invite a nearby person to follow you or ask them to wait. They choose whether to agree. rest recovers fatigue in exchange for one food. wait waits one beat. recall returns home after all three lights awaken. Use object ids for the three lights and kindle each once. bind creates a physical book {op:"bind",title,verse,body?,hook?}. For an event method specify hook from ${actorEvents.join(', ')}. It receives ctx.event and may use await this.resumeIn(beats,progress) to revisit it with ctx.event.progress. Without hook it teaches a daily method. verse is a natural language lesson or decision rule. For guides omit body. To teach behavior write body as a string of TypeScript for a recurring async method. The method can use ctx.visible (people with id and name), ctx.superior, ctx.motion, ctx.steps (adjacent site ids including ctx.here), ctx.beliefs, await this.recall({source:'voice'}), await this.believe(topic,claim,'likely',reason), ctx.state, ctx.voices, ctx.wait(), ctx.play(ctx.follow(person)), ctx.play(ctx.circuit(siteIds)), ctx.play(await this.say(words)), await this.decide("verse",question,options,evidence) for a judgement guided by the page. Return ctx.wait() or ctx.play(plan). lend uses the same item and person as hand and marks the item for return to you. hand gives a carried item from ctx.world.player.pack to a nearby person {op:"hand",item:itemId,id:personId,delivery?:{site:siteId,reader:personName}}. write creates a physical letter {op:"write",text,site?,request?}. site attaches one known report. request asks the reader to visit that site id and bring back news. Use "latest" for the newest item. claim at the bell pledges presence for this watch. Inside a room use {op:"put",item:itemId} to leave a possession or {op:"take",item:itemId} for an item in ctx.world.nearbyItems. Example: return ctx.world.objects.filter(o=>o.verbs.includes("kindle")).flatMap(o=>[{op:"go",id:o.id},{op:"kindle",id:o.id}])`
export async function envision(s, words, think) {
  const { code: previous, structures, ...observed } = field(s)
  const world = { ...observed, sites: centers }
  const result = await think({ words, world, skills })
  const turn = await pulse(result.code, { world, state: {} })
  check(turn.kind === 'offer', 'The Animus must return a sequence of actions.')
  for (const p of turn.list) {
    check(
      p &&
        [
          'go',
          'say',
          'pledge',
          'release',
          'seminar',
          'hearing',
          'order',
          'give',
          'bind',
          'hand',
          'lend',
          'write',
          'claim',
          'take',
          'put',

          'rest',
          'wait',
          'recall',
          'kindle',
          'inspect',
          'load',
          'enter',
          'leave',
          'visit',
        ].includes(p.op),
      'The Animus proposed an unknown action.',
    )
    check(!p.id || typeof p.id === 'string', 'Use a named destination.')
    if (p.op === 'go')
      check(
        Object.hasOwn(centers, p.id) || [...world.people, ...world.objects].some((b) => b.id === p.id),
        'Choose a known destination.',
      )
    if (p.op === 'say') check(typeof p.text === 'string' && p.text.trim(), 'Supply words for speech.')
  }
  return { ...result, plan: turn.list }
}
function broadcast(s, a, d, listeners) {
  wake(s, a, d)
  let received
  for (const b of [...people(s), s.player]) {
    const v = hear(s, a, b, d)
    if (v?.understood && v.speaker === a.name) listeners?.push(b.id)
    if (v && b === s.player) {
      received = v
      note(s, v.speaker, v.text || 'An indistinct voice')
    }
  }
  return received
}
function proposal(s, p, person) {
  return terms(s, person, p, { council: council(s), yard: atYard(s) })
}
function conclude(s, job, person, answer) {
  const t = job.input.terms
  let now
  try {
    now = proposal(s, job.request, person)
  } catch {}
  if (JSON.stringify(now) !== JSON.stringify(t))
    return note(s, 'The bell', 'The meeting has changed. Ask again.')
  const a = s.player
  const listeners = []
  const heard = broadcast(
    s,
    person,
    { speech: answer.words, to: a.id, volume: 'speak', tone: 'plain' },
    listeners,
  )
  if (!heard?.understood || !answer.assent) return
  if (t.act === 'hearing') {
    const p = s.compacts.find((x) => x.id === t.record.id)
    p.ruled = true
    s.gold += 2
    note(s, 'The river court', 'The mill pays two crowns on ' + p.title + '. The book is still yours.')
  } else if (t.act === 'release') {
    if (transfer(s, person, { method: 'pass', id: t.item, version: t.edition, to: a.id }))
      note(s, 'Pack', t.title + ' is back in your hands.')
  } else if (t.act === 'pledge') {
    const book = transfer(s, a, { method: 'lend', id: t.page.id, version: t.page.version, to: person.id })
    if (!book) return
    if (t.guild) s.gold--
    pledge(
      s,
      a,
      person,
      book,
      t.guild,
      listeners.filter((id) => job.listeners?.includes(id)),
    )
    note(
      s,
      'The book bond',
      person.name +
        ' owes you ' +
        book.title +
        ' by watch ' +
        t.due +
        (t.guild ? ' · Underwritten for one crown.' : '.'),
    )
  } else {
    const book = a.pack.find((b) => b.id === t.page.id)
    if (!answer.before?.trim() || !answer.practice?.trim() || !answer.revision?.trim())
      return note(s, 'School', 'The page awaits a complete reading.')
    learn(person, book)
    const reading = {
      reader: person.name,
      watch: s.t,
      title: book.title,
      scene: t.scene,
      before: answer.before,
      practice: answer.practice,
      revision: answer.revision,
    }
    ;(s.journey.readings ??= []).push(reading)
    rememberFact(s, person, 'lesson', 'Imagined scene · ' + t.scene + ' I would say ' + answer.practice, {
      person: a.name,
    })
    note(s, 'School', person.name + ' tried the lesson. “' + answer.practice + '”')
  }
}
export function respond(s, job, answer) {
  const person = people(s).find((b) => b.id === job.id)
  if (!person) return
  if (job.input?.terms) return conclude(s, job, person, answer)
  if (answer.belief) revise(s, person, answer.belief)
  person.memory = answer.memory
  const lent =
    answer.lend && job.offer && transfer(s, person, { method: 'lend', ...job.offer, to: s.player.id })
  if (lent) note(s, person.name, 'Placed ' + lent.title + ' in your hands.')
  else if (answer.lend && job.offer) note(s, 'Journal', 'The handover failed. Meet again within reach.')
  if (answer.company === 'stay') start(person)
  if (
    answer.company === 'follow' &&
    visible(s, person).some((b) => b.id === s.player.id) &&
    !person.inside &&
    !person.training
  )
    start(person, { person: s.player.id, distance: 2.6, lost: 'last' })
  const received = broadcast(s, person, {
    tone: answer.tone,
    emphasis: answer.emphasis,
    speech: answer.words,
    to: 'commander',
    volume: job.volume,
  })
  if ((answer.company === 'stay' || answer.company === 'follow') && job.input?.voice) {
    const { speaker, text } = job.input.voice
    rememberFact(s, person, 'promise', speaker + ' asked “' + text + '” I said “' + answer.words + '”', {
      person: speaker,
    })
    if (received?.understood)
      rememberFact(s, s.player, 'promise', '“' + text + '” — “' + received.text + '”', {
        person: received.speaker,
      })
  }
}
export async function act(s, p) {
  wake(s)
  const a = s.player,
    j = s.journey
  const target = people(s).find((b) => b.id === p.id)
  if (['pledge', 'release', 'seminar', 'hearing'].includes(p.op)) {
    const terms = proposal(s, p, target)
    const speech = {
      pledge: 'Will you take ' + terms.page?.title + ' and return it by watch ' + terms.due + '?',
      release: 'Will you return ' + terms.title + ' to me?',
      seminar: 'Try this lesson with me. Imagine this. ' + p.text,
      hearing: 'Hear my petition. ' + (p.text ?? ''),
    }[p.op]
    const before = target.heard.length
    const listeners = []
    broadcast(s, a, { speech, volume: 'speak', to: target.id }, listeners)
    note(s, 'You', speech)
    const heard = target.heard.at(-1)
    if (target.heard.length === before || !heard?.direct || !heard.understood || heard.text !== speech)
      return note(s, 'Valley', 'The words were lost.')
    if (!spend(s.vigil[target.side], cost(target))) return note(s, 'Valley', target.name + ' is preoccupied.')
    return {
      id: target.id,
      frontier: target.frontier,
      request: structuredClone(p),
      listeners,
      input: {
        terms,
        name: target.name,
        trade: target.rank,
        oath: target.oath,
        visitor: a.name,
        experience: localStanding(s, target),
        lessons: target.lessons,
      },
    }
  }
  if (p.op === 'write') {
    observe(s, a)
    if (p.id) check(target && close(a, target), 'Stand beside the bearer to give them a letter.')
    const letter = write(s, a, a, p.text, p.site, p.request)
    if (p.id) {
      transfer(s, a, { method: 'pass', id: letter.id, version: letter.version, to: p.id })
      note(s, 'Journal', target.name + ' received your letter. Run the clock to hear their answer.')
      return
    }
    note(s, 'Journal', letter.title + ' · Ready to hand to someone nearby.')
    return
  }
  if (p.op === 'bind') {
    const book = bindBook(s, a, p)
    note(s, 'The Scriptorium', 'Bound ' + book.title + ' in thread of dawn.')
    return
  }
  if (['hand', 'lend', 'take', 'put'].includes(p.op)) {
    const list = p.op === 'take' ? nearbyItems(s, a) : a.pack
    const item = p.item === 'latest' && p.op !== 'take' ? a.pack.at(-1) : list.find((o) => o.id === p.item)
    check(item, 'Choose a current item in your pack or room.')
    const moved = transfer(s, a, {
      method: p.op === 'hand' ? 'pass' : p.op,
      id: item.id,
      version: p.version ?? item.version,
      to: p.id,
      delivery: p.delivery,
    })
    check(moved, 'Bring the current item within reach of its recipient or room.')
    if (p.op === 'hand' || p.op === 'lend')
      note(s, target.name, 'Received ' + item.title + '. Run the clock to let the bearer decide.')
    else note(s, 'Pack', (p.op === 'take' ? 'Took ' : 'Left ') + item.title + '.')
    return
  }
  if (p.op === 'order') {
    check(
      target &&
        target.superior === a.id &&
        typeof p.text === 'string' &&
        p.text.trim() &&
        Object.hasOwn(levels, p.volume ?? 'speak'),
      'Address an order to one of your own people.',
    )
    const command = { command: p.text, to: p.id, volume: p.volume ?? 'speak' }
    check(
      visible(s, a).some((b) => b.id === target.id),
      'That person has left your sight.',
    )
    broadcast(s, a, command)
    note(s, 'You · ' + command.volume, p.text)
    return
  }
  if (p.op === 'say') {
    const volume = p.volume ?? 'speak'
    check(
      typeof p.text === 'string' && p.text.trim() && Object.hasOwn(levels, volume),
      'Choose words and a speaking volume.',
    )
    check(!p.id || (target && visible(s, a).some((b) => b.id === p.id)), 'That person has left your sight.')
    const before = target?.heard.length
    const prior = target && readerFor(s, target)
    broadcast(s, a, { speech: p.text, volume, to: p.id })
    note(s, 'You · ' + volume, p.text)
    if (!target) return
    const voice = target.heard.at(-1)
    if (target.heard.length === before || !voice?.direct || !voice.understood || voice.text !== p.text) {
      note(s, 'Valley', 'No clear answer.')
      return
    }
    if (!spend(s.vigil[target.side], cost(target))) {
      note(s, 'Valley', target.name + ' is preoccupied.')
      return
    }
    const offering = close(a, target) && target.pack.find((o) => o.presence && !o.loan)
    return {
      offer: offering ? { id: offering.id, version: offering.version } : undefined,
      id: target.id,
      frontier: target.frontier,
      volume,
      input: {
        name: target.name,
        trade: target.rank,
        oath: target.oath,
        here: centers[target.at].name,
        offered: offering?.title,
        marks: close(a, target) ? j.lights.map((id) => sayings[id]) : [],
        beliefs: target.beliefs ?? [],
        voice,
        memory: target.memory,
        recollections: [
          ...accounts(prior, s.t),
          ...localStanding(s, target),
          ...prior({ source: 'promise', person: voice.speaker, limit: 1 }),
          ...prior({ source: 'voice', person: voice.speaker, limit: 1 }),
          ...prior({ source: 'note', limit: 1 }),
          ...prior({ source: 'report', limit: 1 }),
        ],
        lessons: target.lessons,
        weather: s.weather,
        letters: contents(target, 'letter'),
        surroundings: visible(s, target),
      },
    }
  }
  if (p.op === 'recall') {
    check(j.lights.length === lights.length && !a.inside, 'Awaken all three lights and stand outside first.')
    const party = [a, ...people(s).filter((b) => b.motion?.person === a.id && close(a, b, 5))]
    for (const b of party) {
      b.previous = b.at
      b.at = 'keep'
      b.place = { x: b === a ? 18 : 18.55, y: b === a ? 50.5 : 50 }
      delete b.walk
      queue(s, b, 'onArrival', { at: b.at })
    }

    note(s, 'The Three Lights', 'The lantern folds the road back to Greykeep.')
    return
  }
  if (p.op === 'rest') {
    check(a.food > 0, 'Find a ration first.')
    a.food--
    a.fatigue = Math.max(0, a.fatigue - 5)
    note(s, 'Rest', 'You share a moment of quiet.')
    return
  }
  if (p.op === 'give') {
    const n = p.amount ?? 1
    check(
      target && close(a, target) && Number.isInteger(n) && n > 0 && n <= a.food && n + target.food <= 10,
      'Check the distance, rations and pack space.',
    )
    a.food -= n
    target.food += n
    rememberFact(s, target, 'note', a.name + ' gave me ' + n + ' loaves.', { person: a.name })
    queue(s, target, 'onGift', { food: n, from: a.name })
    note(s, 'Gift', target.name + ' received ' + n + ' rations.')
    return
  }
  const o = targets(s).find((o) => o.id === p.id)
  check(o && gap(point(a), o) < 3.6 && o.verbs.includes(p.op), 'Move closer to an available interaction.')
  if (p.op === 'claim') {
    check(!s.end && !a.claim, 'Stand by until the next watch.')
    a.claim = true
    note(s, o.name, 'You have pledged your presence. Stay on the bridge until the watch closes.')
    return
  }
  if (p.op === 'kindle') {
    j.lights.push(o.id)
    note(
      s,
      'The Three Lights',
      sayings[o.id] +
        (j.lights.length === 3 ? ' Your lantern can carry you home. Open the journal to recall.' : ''),
    )
  } else if (p.op === 'inspect') note(s, o.name, o.notice || o.kind + ' · ' + centers[o.at].name)
  else if (p.op === 'load') {
    const n = Math.min(10 - a.food, s.stores[a.at] ?? 0)
    check(n > 0, 'Your pack is full or the store is empty.')
    s.stores[a.at] -= n
    a.food += n
    note(s, o.name, 'Collected ' + n + ' rations.')
  } else {
    await interact(s, a, { id: o.id, method: p.op })
    if (p.op === 'enter' && nearbyItems(s, a).length)
      return note(s, o.name, 'Open the journal to inspect items here.')
    note(
      s,
      o.name,
      p.op === 'leave'
        ? 'Back outside.'
        : s.fixtures.find((b) => b.id === o.id).notice || 'You enter the room.',
    )
  }
}
// Manual and delegated actions use the same physical checks.
export async function advance(s, input) {
  const a = s.player,
    j = s.journey,
    buildings = landmarks(s.fixtures)
  const dx = input.dx ?? 0,
    dz = input.dz ?? 0
  check(Number.isFinite(dx) && Number.isFinite(dz), 'Choose a travel direction.')
  const len = Math.hypot(dx, dz),
    seconds = Math.max(0, Math.min(0.25, input.seconds || 0))
  const budget = seconds * (a.fatigue >= 8 ? 3 : 6)
  if (len || input.cancel || input.action) {
    j.plan = []
    delete a.walk
    j.generation = (j.generation ?? 0) + 1
  }
  if (input.action) return act(s, input.action)
  if (len && !a.inside) {
    const n = Math.ceil(budget / 0.25)
    for (let i = 0; i < n; i++) move(s, a, ((dx / len) * budget) / n, ((dz / len) * budget) / n, buildings)
  }
  observe(s, a)
  walk(s, seconds, input.running === false)
  wake(s)
  if (input.running !== false) j.walked = (j.walked ?? 0) + seconds
  const p = j.plan[0]
  if (!p) return
  try {
    if (p.op === 'go') {
      const goal = Object.hasOwn(centers, p.id)
        ? centers[p.id]
        : [...targets(s), ...visible(s, a)].find((b) => b.id === p.id)
      check(goal && !a.inside, 'The destination is no longer available.')
      if (!budget || !travel(s, a, goal, budget, buildings)) return
      delete a.walk
    } else if (p.op === 'wait') {
      p.until ??= s.t * 4 + s.beat + 1
      if (s.t * 4 + s.beat < p.until) return
    } else {
      const result = await act(s, p)
      j.plan.shift()
      return result
    }
    j.plan.shift()
  } catch (e) {
    j.plan = []
    delete a.walk
    note(s, 'Animus', e.message)
  }
}
