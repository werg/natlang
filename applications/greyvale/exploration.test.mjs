import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { fresh, scene, embody, observe } from './world.mjs'
import { act, advance, envision, field } from './adventure.mjs'
import { transfer } from './possessions.mjs'
import { frontierTier, kinds } from './minds.mjs'
import { point, gap, centers, route, landmarks, clear, distanceAlong, shrines } from './public/paths.mjs'
import { absorb } from './replies.mjs'
import { learn, validateBook } from './books.mjs'
import { queue } from './actors.mjs'
import { readerFor } from './memory.mjs'
import { createLife } from './living.mjs'

// Valleys brought to life by a test, each stopped after it; questions wait for the test's answer.
const lives = []
afterEach(async () => {
  for (const life of lives.splice(0)) await life.close()
})
function alive(s) {
  const asked = []
  const think = (owner, input) => new Promise((resolve) => asked.push({ owner, input, answer: (value) => resolve({ value }) }))
  const life = createLife(s, { think, log: () => {} })
  lives.push(life)
  const ask = (rule) => {
    const i = asked.findIndex((q) => q.input.rule === rule)
    return i < 0 ? undefined : asked.splice(i, 1)[0]
  }
  return { life, asked, ask }
}

test('a trail goes over the bridge, with short unobstructed legs and no diagonal shortcuts through houses', () => {
  const buildings = landmarks(fresh().fixtures)
  for (const goal of Object.values(centers)) {
    const path = route(centers.keep, goal, buildings)
    assert.deepEqual(path.at(-1), goal)
    let p = centers.keep
    for (const q of path) {
      const n = Math.ceil(gap(p, q) * 4)
      for (let i = 1; i <= n; i++)
        assert(clear({ x: p.x + (q.x - p.x) * (i / n), z: p.z + (q.z - p.z) * (i / n) }, buildings))
      p = q
    }
    assert(distanceAlong(centers.keep, path) >= gap(centers.keep, goal) - 0.01)
  }
})
test('pointing at ground uses actual steps, supports interruption and rejects invalid points', async () => {
  const s = fresh(),
    a = s.player,
    from = point(a)
  for (const destination of [{ x: NaN, z: 22 }, { x: 273, z: 250 }, { id: 'missing' }, {}])
    await assert.rejects(advance(s, { destination }))
  await advance(s, { destination: { x: 120, z: 212 }, seconds: 0.2 })
  assert(gap(from, point(a)) <= 1.21)
  assert(field(s).trail.length)
  await advance(s, { dx: -1, seconds: 0.2 })
  assert.deepEqual(field(s).trail, [])
  assert.deepEqual(s.journey.plan, [])
  await advance(s, { destination: { id: 'east' }, seconds: 0.2 })
  for (let i = 0; i < 500 && s.journey.plan.length; i++) await advance(s, { seconds: 0.24 })
  assert(gap(point(a), centers.east) < 0.66)
  assert(a.fatigue > 0)
})
test('a wayside book can change hands once, a private pin reveals no remote contents', async () => {
  const s = fresh(),
    a = s.player,
    b = s.units[0]
  await act(s, { op: 'mark', name: 'Wren nest' })
  await assert.rejects(act(s, { op: 'mark', name: 'wren NEST' }))
  const pin = field(s).waymarks[0]
  const book = a.pack[0]
  await act(s, { op: 'put', item: book.id })
  const ref = field(s).nearbyItems[0]
  assert.equal(ref.id, book.id)
  assert.equal(ref.body, undefined)
  b.place = { ...a.place }
  b.inside = 'keep-granary'
  assert.deepEqual(scene(s, b).nearbyItems, [])
  delete b.inside
  assert.equal(scene(s, b).nearbyItems[0].scope, 'local')
  assert(!JSON.stringify(scene(s, b)).includes('Wren nest'))
  a.place = { x: 22, y: 50 }
  assert.deepEqual(field(s).nearbyItems, [])
  const take = { method: 'take', id: ref.id, version: ref.version }
  assert.equal(transfer(s, a, take), undefined)
  assert.equal(transfer(s, b, take), book)
  assert.equal(transfer(s, b, take), undefined)
  assert(!s.caches.some((o) => gap(o, pin) <= 2))
  await advance(s, { destination: { id: pin.id }, seconds: 0.2 })
  for (let i = 0; i < 60 && s.journey.plan.length; i++) await advance(s, { seconds: 0.2 })
  assert(gap(point(a), pin) < 0.66)
  assert.deepEqual(field(s).nearbyItems, [])
  await act(s, { op: 'forget', id: pin.id })
  await assert.rejects(advance(s, { destination: { id: pin.id } }))
})
test('typed Animus can name a place, address a person, commission a report and return to a named pin', async () => {
  const s = fresh()
  const answers = [
    { op: 'mark', name: 'Swallow Hill' },
    { op: 'say', text: 'Good morning', id: 'mira' },
    { op: 'write', text: 'Please report on the mill.', request: 'mill' },
  ]
  const tier = frontierTier(async (body) => {
    const messages = JSON.stringify(body.messages)
    assert(messages.includes('Mira Vale'))
    assert(!messages.includes('Marshal Vey'))
    return {
      choices: [
        {
          finish_reason: 'stop',
          message: { content: JSON.stringify({ reply: 'As you wish.', steps: answers }) },
        },
      ],
    }
  })
  try {
    const ask = (words) => envision(s, words, (input) => kinds.plan(tier, input))
    const plan = await ask('Mark this hill, greet Mira and write a request for news of the mill.')
    for (const p of plan.plan) await act(s, p)
    assert.equal(s.mira.heard.at(-1).direct, true)
    assert.equal(s.player.pack.at(-1).request.site, 'mill')
    answers.splice(0, answers.length, { op: 'go', id: field(s).waymarks[0].id })
    assert.deepEqual((await ask('Walk back to Swallow Hill.')).plan, answers)
  } finally {
    await tier.runtime.close()
  }
})

test('Mira can speak and follow without drafting a charter and a failed commit preserves her answer', async () => {
  const s = fresh()
  const job = await act(s, { op: 'say', text: 'Will you walk with me?', id: 'mira' })
  const answer = { words: 'I shall go with you.', memory: 'I gave my word.', company: 'follow' }
  const pending = new Map([['mira', { job, answer }]])
  const before = structuredClone(s.chat)
  absorb(structuredClone(s), pending)
  assert.equal(pending.size, 1)
  const replies = absorb(s, pending)
  assert.equal(s.mira.motion.person, s.player.id)
  assert.deepEqual(s.chat, before)
  assert.equal(replies.waiting('mira'), false)
  replies.published()
  assert.equal(pending.size, 0)
  const chat = [{ text: 'At council.' }]
  pending.set('mira', { answer: { chat, draft: { proposal: 'advice' } } })
  const council = absorb(s, pending)
  pending.set('mira', { job })
  council.published()
  assert.equal(pending.size, 1)
  assert.equal(s.chat, chat)
})

test('shrines reveal one physical book on arrival and revisiting a saved campaign never replenishes it', async () => {
  const s = fresh()
  for (const shrine of shrines) {
    assert(!JSON.stringify(field(s)).includes('shrine-' + shrine.id))
    await advance(s, { destination: { id: shrine.id }, seconds: 0.2 })
    for (let i = 0; i < 800 && s.journey.plan.length; i++) await advance(s, { seconds: 0.24 })
    const [ref] = field(s).nearbyItems
    assert.equal(ref.id, 'shrine-' + shrine.id)
    await act(s, { op: 'take', item: ref.id, version: ref.version })
    validateBook(s.player.pack.at(-1))
    embody(s)
    assert.deepEqual(field(s).nearbyItems, [])
  }
})
test('a reader of The Second Tongue chooses how to record testimony from their own hearing', async () => {
  const s = fresh(),
    actor = s.units[0],
    book = s.caches[0].pack[0]
  for (const a of [...s.units, ...Object.values(s.locals)]) a.routine = ''
  learn(actor, book, s)
  const { life, ask } = alive(s)
  const voice = { direct: true, understood: true, speaker: 'Pip', text: 'I heard that the mill ran dry.' }
  queue(s, actor, 'onHear', { voice: { ...voice, understood: false, text: '' } })
  await life.advance(1)
  assert.equal(ask(book.verse), undefined)
  queue(s, actor, 'onHear', { voice })
  await life.advance(1)
  const q = ask(book.verse)
  assert.deepEqual(q.input.evidence, voice)
  q.answer('hearsay')
  await life.advance(1)
  assert(!actor.fault, actor.fault)
  assert(readerFor(s, actor)({ source: 'note' }).some((row) => row.text === 'Pip · hearsay · ' + voice.text))
})
test('a volume at a shrine can teach an arrival dispatch or a spoken thanks on a gift', async () => {
  for (const id of ['dispatch', 'grace']) {
    const s = fresh(),
      actor = s.units.find((a) => a.id === 'pip')
    for (const a of [...s.units, ...Object.values(s.locals)]) a.routine = ''
    actor.place = { ...s.player.place }
    observe(s, actor)
    const book = s.caches.flatMap((o) => o.pack).find((b) => b.id === 'shrine-' + id)
    learn(actor, book, s)
    const { life, ask } = alive(s)
    queue(s, actor, book.hook, id === 'dispatch' ? { at: actor.at } : { from: s.player.name, food: 1 })
    await life.advance(1)
    const q = ask(book.verse)
    assert(q, actor.fault ?? id)
    q.answer(id === 'dispatch' ? 'write' : 'thank')
    await life.advance(8)
    if (id === 'dispatch')
      assert(
        actor.pack.some((b) => b.report?.at === 'keep'),
        actor.fault,
      )
    else
      assert(
        s.player.heard.some((v) => v.speaker === actor.name && v.text.startsWith('My thanks')),
        actor.fault,
      )
  }
})
test('the Animus defers a conditional errand until arrival and binds the actual copy it can see', async () => {
  const s = fresh(),
    words = 'At the Listening Arch, take the book if one remains.'
  const tier = frontierTier(async (body) => {
    const text = JSON.stringify(body.messages)
    const present = text.includes('The Second Tongue')
    return {
      choices: [
        {
          finish_reason: 'stop',
          message: {
            content: JSON.stringify({
              reply: 'I shall look.',
              steps: present ? [{ op: 'take', item: 'shrine-witness' }] : [{ op: 'explore', id: 'witness' }],
            }),
          },
        },
      ],
    }
  })
  try {
    const ask = (phase) => envision(s, words, (input) => kinds[phase](tier, input), phase)
    s.journey.plan = (await ask('plan')).plan
    assert.equal(s.journey.plan[0].op, 'go')
    const cancelled = structuredClone(s)
    await advance(cancelled, { cancel: true })
    assert.deepEqual(cancelled.journey.plan, [])
    let job
    for (let i = 0; i < 120 && !job; i++) job = await advance(s, { seconds: 0.25 })
    assert.deepEqual(job, { phase: 'arrive', words })
    const step = (await ask(job.phase)).plan[0]
    assert.equal(step.version, 1)
    await act(s, step)
    await act(s, { op: 'put', item: step.item })
    await assert.rejects(act(s, step), /current item/)
    await assert.rejects(
      envision(s, words, async () => ({ steps: [{ op: 'explore', id: 'keep' }] }), 'arrive'),
      /unknown action/,
    )
  } finally {
    await tier.runtime.close()
  }
})
