// Each citizen's mind is an actor: a mailbox handled one message at a time. A handler awaits real natlang
// calls; meanwhile the citizen's controller keeps its body safe. A mind changes the world only by writing a
// note its controller reads, installing a verified controller edition, signalling or speaking. Every model
// answer is recorded with the request it answers; an answer whose question went stale (the controller
// edition changed meanwhile) is kept as a memory and not acted on.
import { readFileSync } from 'node:fs'
import { loadVirtualNatlang } from '@natlang/node'
import { createScheduler, URGENT, NEAR, STORY, IDLE } from '../routines/scheduler.mjs'
import { localTier, frontierTier, decided } from '../routines/tiers.mjs'
import { citizens, contract, verify } from './republic.mjs'
import { sense as senseOf } from './bench.mjs'

const text = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const types = text('./mind/types.ts')
export const fns = Object.fromEntries(
  ['heed', 'interpret', 'understand', 'lesson', 'author', 'teach', 'say'].map((n) => [n, loadVirtualNatlang({ 'types.ts': types, [n + '.nl']: text(`./mind/${n}.nl`) }, n + '.nl')]),
)

/** The request kinds: each is one natlang call on the tier the scheduler picked. */
export const kinds = {
  heed: (tier, i) => decided(tier, fns.heed.among(i.options), [i.citizen, i.question, i.situation, i.conventions, i.options]),
  interpret: (tier, i) => decided(tier, fns.interpret.among(i.options), [i.citizen, i.pattern, i.sender, i.conventions, i.situation]),
  understand: (tier, i) => decided(tier, fns.understand.among(['lesson', 'question', 'decline']), [i.listener, i.speaker, i.words, i.pointing, i.view, i.lessons, i.conversation, i.offered]),
  lesson: (tier, i) => tier.runtime.run(() => fns.lesson(i.listener, i.speaker, i.words, i.pointing, i.view)),
  author: (tier, i) => tier.runtime.run(() => fns.author(i.citizen, i.lesson, i.manual, i.current, i.conventions)),
  teach: (tier, i) => tier.runtime.run(() => fns.teach(i.teacher, i.pupil, i.lesson, i.method, i.situation)),
  say: (tier, i) => tier.runtime.run(() => fns.say(i.speaker, i.listener, i.intent, i.evidence)),
}

const CONFIG = new URL('./.save/config', import.meta.url).pathname
export function modelTiers() {
  return {
    local: () => localTier({ configDir: CONFIG, profile: process.env.TINY_PROFILE }),
    frontier: () => frontierTier({ model: process.env.TINY_FRONTIER || 'gpt-6.3-astra' }),
  }
}
const authorTier = () => (process.env.TINY_AUTHOR === 'local' ? 'local' : 'frontier')

/** A body's view in a few plain lines, for a mind's functions. */
export function describe(sense, names) {
  const lines = [`I am on the ${sense.on} at ${sense.x} mm, moving ${sense.speed} mm/s, carrying ${sense.drops} of ${sense.capacity} drops.`]
  lines.push(`The well is ${Math.abs(sense.well)} mm to my ${sense.well < 0 ? 'left' : 'right'}; the bed is ${Math.abs(sense.bed)} mm to my ${sense.bed < 0 ? 'left' : 'right'}.`)
  for (const o of sense.seen.slice(0, 3))
    lines.push(`${o.name} is ${Math.abs(o.dx)} mm to my ${o.dx < 0 ? 'left' : 'right'} on the ${o.on}, moving ${o.speed} mm/s${o.drops === null ? '' : `, carrying ${o.drops} drops`}${o.marks.length ? `, marked with ${o.marks.join(', ')}` : ''}${o.holding ? `, holding a ${o.holding}` : ''}.`)
  for (const h of sense.heard.slice(0, 3)) lines.push(`I heard "${h.pattern}" ${h.age}s ago${h.from ? ` from ${names[h.from] ?? h.from}` : ''}.`)
  if (sense.notch) lines.push(`There is a notch in the ruler from ${sense.notch.from} to ${sense.notch.to} mm where one can pull in.`)
  return lines.join(' ')
}

export function createMinds(republic, { scheduler, log = () => {}, slots = { local: 3, frontier: 2 } } = {}) {
  const s = republic.state
  const sched = scheduler ?? createScheduler({ kinds, tiers: modelTiers(), slots, log })
  const boxes = new Map()
  const names = () => Object.fromEntries(Object.values(s.bodies).map((b) => [b.id, b.name]))
  const memory = (id) => (s.memory[id] ??= {})
  const card = (id) => citizens[id] ?? { name: s.bodies[id]?.name ?? id, body: 'a small machine', idiom: 'plain', work: 'carries water' }

  async function call(id, kind, input, { tier = 'local', priority = NEAR } = {}) {
    const started = Date.now()
    s.thinking[id] = { kind, since: +s.t.toFixed(2) }
    try {
      const answer = await sched.run(kind, input, { tier, priority })
      s.calls.push({ t: +s.t.toFixed(2), mind: id, kind, tier, ms: Date.now() - started, input, answer })
      return answer
    } finally {
      delete s.thinking[id]
    }
  }
  const say = async (id, to, intent, evidence) => {
    const line = await call(id, 'say', { speaker: card(id), listener: s.bodies[to]?.name ?? 'the First Hand', intent, evidence }, { priority: NEAR })
    republic.speak(id, to, line)
    return line
  }
  async function author(id, lesson) {
    const current = republic.editionOf(id).source
    let input = { citizen: card(id), lesson, manual: contract, current, conventions: memory(id).conventions ?? [] }
    for (let attempt = 0; attempt < 2; attempt++) {
      const draft = await call(id, 'author', input, { tier: authorTier(), priority: STORY })
      const problems = await verify(draft.source)
      s.events.push({ n: ++s.serial, t: +s.t.toFixed(3), kind: 'draft', body: id, attempt, problems })
      if (!problems.length) return republic.install(id, { source: draft.source, summary: draft.summary, conventions: draft.conventions, lesson, from: lesson.from })
      // One retry, with the exact problems: the error teaches the fix.
      input = { ...input, lesson: { ...lesson, then: `${lesson.then} (Your last draft had these problems: ${problems.slice(0, 4).join(' ')})` } }
    }
    return null
  }
  function learn(id, lesson) {
    const m = memory(id)
    m.lessons = [...(m.lessons ?? []), lesson].slice(-6)
    s.lessons.push({ t: +s.t.toFixed(2), to: id, from: lesson.from, words: lesson.words, when: lesson.when, then: lesson.then, signal: lesson.signal })
  }

  const handlers = {
    // The controller asked for help at the road.
    async ask(id, m) {
      const known = memory(id).conventions ?? []
      const near = m.sense.seen.filter((o) => Math.abs(o.dx) < 80 && s.bodies[o.id]?.kind === 'carrier')
      const options = ['wait', 'back up', 'go ahead', ...near.map((o) => `speak to ${o.name}`),
        ...known.map((c) => `signal "${c.pattern}" (${c.meaning})`)]
      const lessons = memory(id).lessons ?? []
      if (lessons.length) for (const o of near) if (!(memory(id).taught ?? []).includes(o.id)) options.push(`teach ${o.name}`)
      options.push('think of a new way')
      const d = await call(id, 'heed', { citizen: card(id), question: m.question, situation: describe(m.sense, names()), conventions: known, options })
      if (republic.editionOf(id).n !== m.edition) return // the controller changed while I thought: keep it as a memory
      const choice = d.value
      memory(id).lastChoice = { question: m.question, choice, at: +s.t.toFixed(2) }
      if (['wait', 'back up', 'go ahead'].includes(choice)) memory(id).plan = { act: choice, until: s.t + 4 }
      else if (choice.startsWith('signal ')) {
        const pattern = choice.match(/"([.-]+)"/)[1]
        s.commands[id] = { ...(s.commands[id] ?? {}), signal: pattern }
        memory(id).plan = { act: 'wait', until: s.t + 3 }
      } else if (choice.startsWith('speak to ')) {
        const other = near.find((o) => choice === `speak to ${o.name}`)
        memory(id).plan = { act: 'wait', until: s.t + 6 }
        await say(id, other.id, `sort out who crosses the ruler first: ${m.question}`, describe(m.sense, names()))
      } else if (choice.startsWith('teach ')) {
        const other = near.find((o) => choice === `teach ${o.name}`)
        await teach(id, other.id, m.sense)
      } else if (choice === 'think of a new way') {
        await author(id, { when: m.question, then: 'find a way to share the ruler that does not need anyone else to change first', signal: '', meaning: '', from: card(id).name, words: m.question })
      }
    },
    // A pattern this mind has no exact convention for.
    async heard(id, m) {
      const known = memory(id).conventions ?? []
      if (known.some((c) => c.pattern === m.pattern)) return
      const meanings = [...new Set(known.map((c) => c.meaning))]
      if (!s.bodies[id]) return
      const sense = senseOf(s, id)
      let meaning = 'unknown'
      if (meanings.length) {
        const sender = m.from ? names()[m.from] : 'someone unseen'
        meaning = (await call(id, 'interpret', { citizen: card(id), pattern: m.pattern, sender, conventions: known, situation: describe(sense, names()), options: [...meanings, 'unknown'] }, { priority: NEAR })).value
      }
      memory(id).understood = { ...(memory(id).understood ?? {}), [m.pattern]: { meaning, from: m.from, at: +s.t.toFixed(2) } }
    },
    // Words addressed to this citizen, from the First Hand or another machine, perhaps with a copied method.
    async words(id, m) {
      const speaker = m.from === 'hand' ? 'the First Hand' : names()[m.from] ?? m.from
      const sense = senseOf(s, id)
      const pointing = (m.pointing ?? []).map((p) => describePointed(s, p))
      const input = {
        listener: card(id), speaker, words: m.words, pointing, view: describe(sense, names()),
        lessons: memory(id).lessons ?? [], conversation: s.conversation[[m.from, id].sort().join('|')] ?? [], offered: m.offered ?? '',
      }
      const priority = m.from === 'hand' ? URGENT : NEAR
      const take = (await call(id, 'understand', input, { priority })).value
      const depth = (m.depth ?? 0) + 1
      const reply = (intent) => call(id, 'say', { speaker: card(id), listener: speaker, intent, evidence: `${speaker} said: ${m.words}` }, { priority })
      if (take === 'question') return republic.speak(id, m.from, await reply('ask one short question about the one thing that is unclear'), { depth })
      if (take === 'decline') return republic.speak(id, m.from, await reply('say kindly why you will not do it'), { answer: false })
      const note = await call(id, 'lesson', input, { priority })
      const lesson = { ...note, from: speaker, words: m.words }
      learn(id, lesson)
      republic.speak(id, m.from, await reply('say in your own words what you will now do'), { answer: false })
      if (m.offered) {
        const problems = await verify(m.offered)
        if (!problems.length) {
          republic.install(id, { source: m.offered, summary: `a copy of ${speaker}'s method`, conventions: m.conventions ?? [], lesson, from: speaker, copied: true })
          return
        }
      }
      await author(id, lesson)
    },
  }
  async function teach(id, pupil, sense) {
    const lesson = (memory(id).lessons ?? []).at(-1)
    const t = await call(id, 'teach', { teacher: card(id), pupil: names()[pupil], lesson, method: republic.editionOf(id).summary ?? '', situation: describe(sense, names()) })
    memory(id).taught = [...(memory(id).taught ?? []), pupil]
    if (t.kind === 'nothing') return
    const e = republic.editionOf(id)
    republic.speak(id, pupil, t.words, t.kind === 'method' ? { offered: e.source, conventions: memory(id).conventions ?? [] } : {})
  }

  function post(id, message) {
    let box = boxes.get(id)
    if (!box) boxes.set(id, (box = { queue: [], busy: false }))
    // A newer question about the road replaces an older unanswered one: only the latest situation matters.
    if (message.kind === 'ask') box.queue = box.queue.filter((q) => q.kind !== 'ask')
    box.queue.push(message)
    pump(id)
  }
  async function pump(id) {
    const box = boxes.get(id)
    if (box.busy || !box.queue.length) return
    box.busy = true
    const message = box.queue.shift()
    try {
      await handlers[message.kind]?.(id, message)
    } catch (error) {
      log(`${id} ${message.kind}: ${error.message}`)
      s.events.push({ n: ++s.serial, t: +s.t.toFixed(3), kind: 'thought-failed', body: id, about: message.kind, message: error.message })
    } finally {
      box.busy = false
      pump(id)
    }
  }
  republic.on((m) => post(m.body, m))
  return {
    post,
    scheduler: sched,
    idle: () => [...boxes.values()].every((b) => !b.busy && !b.queue.length),
    queued: () => Object.fromEntries([...boxes].map(([id, b]) => [id, b.queue.length + (b.busy ? 1 : 0)])),
    close: () => sched.close(),
  }
}

/** What a pointed-at thing is, as the listener could describe it. */
function describePointed(s, p) {
  const b = s.bodies[p]
  if (b) return `${b.name}${b.cup ? ` (carrying ${b.cup.drops} drops)` : ''}${b.marks.length ? `, marked with ${b.marks.join(', ')}` : ''}`
  const o = s.objects[p]
  if (o) return o.name
  return { well: 'the well', bed: 'the root bed', ruler: 'the ruler', notch: 'the notch' }[p] ?? String(p)
}
