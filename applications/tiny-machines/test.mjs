// Mechanics and mind plumbing, with no model: exact invariants of the bench, signal physics, verification of
// controller drafts, rollback of a failing edition, and the minds' handling of answers from a stub scheduler.
import test from 'node:test'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { fresh, step, sense, build, DT } from './bench.mjs'
import { createRepublic, verify, founders, chapter, newStory, DRY_LIMIT, meetsItself, MEETS_ITSELF } from './republic.mjs'
import { createMinds } from './minds.mjs'

const yielding = readFileSync(new URL('./controllers/yielding.tsbody', import.meta.url), 'utf8')

async function play(r, seconds) {
  for (let i = 0; i < seconds; i++) {
    await r.advance(30)
    assert.deepEqual(r.check(), [], `invariants at ${r.state.t.toFixed(1)} s`)
  }
}

test('water is conserved and nobody overlaps on the ruler while the founders shuttle', async () => {
  const r = createRepublic({ seed: 3 })
  const asks = []
  r.on((m) => m.kind === 'ask' && asks.push(m))
  await play(r, 60)
  assert.ok(asks.length > 0, 'the founders meet on the ruler and ask their minds')
  assert.match(asks[0].question, /keep meeting on the ruler/)
  assert.ok(r.state.ledger.waitingBy.ruler > 10, 'they wait on the ruler')
})

test('a convention the carriers share serves the bed; the founders alone do not', async () => {
  const founder = createRepublic({ seed: 4 })
  await play(founder, 120)
  const taught = createRepublic({ seed: 4 })
  for (const id of ['pip', 'nacre']) {
    await taught.advance(0)
    taught.install(id, { source: yielding, summary: 'full cups go first', conventions: [{ pattern: '..', meaning: 'the road is clear for you', from: 'test' }] })
  }
  await play(taught, 120)
  assert.ok(taught.state.ledger.delivered >= founder.state.ledger.delivered + 6,
    `taught ${taught.state.ledger.delivered} vs founders ${founder.state.ledger.delivered}`)
  assert.ok(taught.state.events.some((e) => e.kind === 'heard' && e.pattern === '..'))
})

test('sound arrives later with distance, and noise near a listener can swallow a pulse', () => {
  const s = fresh(11)
  s.bodies.pip.x = 0
  s.bodies.nacre.x = 200
  s.commands.pip = { signal: '..' }
  for (let i = 0; i < 60; i++) step(s)
  const g = s.signals[0]
  assert.equal(g.listeners.nacre.recognized, '..')
  assert.ok(g.listeners.nacre.arrivals[0].at - g.t0 >= 0.49, 'travel time 200 mm / 400 mm/s')
  assert.ok(g.listeners.hand.arrivals[0].at - g.t0 < g.listeners.nacre.arrivals[0].at - g.t0, 'nearer hears sooner')
  // A listener right beside two running carts misses pulses in some seeds.
  let lost = 0
  for (let seed = 1; seed <= 40; seed++) {
    const q = fresh(seed)
    Object.assign(q.bodies.pip, { x: 100, v: 24 })
    Object.assign(q.bodies.nacre, { x: 200, v: 0 })
    q.bodies.hand.x = 110
    q.bodies.hand.v = 30
    q.commands.nacre = { signal: '...' }
    step(q)
    if (q.signals[0].listeners.hand.recognized !== '...') lost++
  }
  assert.ok(lost > 0 && lost < 40, `lost in ${lost} of 40 seeds`)
})

test('a lamp flash is seen only in the direction the sender faces', () => {
  const s = fresh(2)
  Object.assign(s.bodies.pip, { x: 100, face: 1 })
  s.bodies.nacre.x = 160
  s.bodies.hand.x = 40
  s.commands.pip = { signal: '-', by: 'light' }
  step(s)
  assert.equal(s.signals[0].listeners.nacre.recognized, '-')
  assert.equal(s.signals[0].listeners.hand.recognized, '')
})

test('drafts are type-checked and rehearsed before installation', async () => {
  assert.deepEqual(await verify(founders), [])
  assert.deepEqual(await verify(yielding), [])
  const reckless = 'return { drive: ctx.sense.drops > 0 ? 24 : -24 }'
  const problems = await verify(reckless)
  assert.ok(problems.some((p) => /drove into the one in front/.test(p)), problems.join(' | '))
  const typed = await verify('return { speed: 3 }')
  assert.ok(typed.length && /speed/.test(typed[0]), typed.join(' | '))
})

test('a controller that throws is suspended and its previous edition returns', async () => {
  const r = createRepublic({ seed: 5 })
  await r.advance(3)
  r.install('pip', { source: 'if (ctx.sense.now > 0.2) throw new Error("gear slipped")\nreturn { brake: true }', summary: 'fragile' })
  await r.advance(30)
  const list = r.state.editions.pip
  assert.equal(list.at(-1).rollback, 2)
  assert.equal(list.at(-1).source, founders)
  assert.match(r.state.failures[0].message, /gear slipped/)
  assert.ok(r.state.failures[0].sense.x !== undefined, 'the failure keeps the observation')
})

test('building needs the materials in hand; a wick moves water without breaking the count', async () => {
  const r = createRepublic({ seed: 6 })
  const s = r.state
  r.build('notch')
  assert.equal(s.notch, null)
  assert.match(s.events.at(-1).reason, /wood scraps/)
  s.bodies.hand.x = 302
  r.take('spool of thread')
  await r.advance(1)
  r.build('wick')
  assert.ok(s.wick)
  await play(r, 30)
  assert.ok(s.ledger.byWick >= 3)
})

function stubScheduler(answers, asked = []) {
  return {
    run: async (kind, input) => {
      asked.push({ kind, input })
      return answers[kind](input)
    },
    close: async () => {},
  }
}

test('words become a lesson, a verified edition and a reply; the new edition then runs', async () => {
  const r = createRepublic({ seed: 7 })
  const asked = []
  const minds = createMinds(r, {
    scheduler: stubScheduler({
      understand: () => ({ value: 'lesson', probabilities: null }),
      lesson: () => ({ when: 'I am empty and a full cup comes onto the ruler', then: 'back off and click ".."', signal: '..', meaning: 'the road is clear for you' }),
      author: () => ({ source: yielding, summary: 'I back off for full cups and click twice.', conventions: [{ pattern: '..', meaning: 'the road is clear for you', from: 'the First Hand' }] }),
      heed: (i) => ({ value: i.options[0], probabilities: null }),
      interpret: () => ({ value: 'unknown', probabilities: null }),
      say: () => 'Full cups first. My wheels will wait.',
    }, asked),
  })
  await r.advance(3)
  r.speak('hand', 'pip', 'Full cups go first; click twice when the road is clear.', { pointing: ['pip', 'nacre'] })
  for (let i = 0; i < 20 && !minds.idle(); i++) await new Promise((res) => setTimeout(res, 20))
  assert.equal(r.editionOf('pip').n, 2)
  assert.equal(r.editionOf('pip').from, 'the First Hand')
  assert.deepEqual(r.state.memory.pip.conventions.map((c) => c.pattern), ['..'])
  assert.ok(asked.find((a) => a.kind === 'understand').input.pointing[1].startsWith('Nacre'))
  assert.equal(r.state.speech.at(-1).from, 'pip')
  assert.equal(r.state.lessons[0].to, 'pip')
  await play(r, 5)
})

test('a heed answer that arrives after the controller changed is kept as a memory only', async () => {
  const r = createRepublic({ seed: 8 })
  let release
  const gate = new Promise((res) => (release = res))
  createMinds(r, { scheduler: stubScheduler({ heed: async (i) => (await gate, { value: 'go ahead', probabilities: null }) }) })
  await r.advance(3)
  const edition = r.editionOf('pip').n
  for (const f of [r]) f.state.asks.push({ body: 'pip', question: 'Who goes?', t: 0, sense: sense(r.state, 'pip') })
  await r.advance(1)
  r.install('pip', { source: founders, summary: 'reinstalled' })
  release()
  await new Promise((res) => setTimeout(res, 20))
  assert.notEqual(r.editionOf('pip').n, edition)
  assert.equal(r.state.memory.pip.plan, undefined, 'the stale answer did not steer the body')
})

test('a copied method is installed with its lineage and the teacher conventions', async () => {
  const r = createRepublic({ seed: 9 })
  createMinds(r, {
    scheduler: stubScheduler({
      understand: () => ({ value: 'lesson', probabilities: null }),
      lesson: () => ({ when: 'meeting a full cup', then: 'yield', signal: '..', meaning: 'clear' }),
      say: () => 'I will try your way.',
      author: () => assert.fail('a verified copy needs no new authoring'),
    }),
  })
  await r.advance(3)
  r.speak('pip', 'nacre', 'Take my method: I back off for full cups and click twice.', { offered: yielding, conventions: [{ pattern: '..', meaning: 'clear', from: 'Pip' }] })
  await new Promise((res) => setTimeout(res, 60))
  const e = r.editionOf('nacre')
  assert.equal(e.copied, true)
  assert.equal(e.from, 'Pip')
  assert.equal(e.source, yielding)
  assert.deepEqual(r.state.memory.nacre.conventions.map((c) => c.pattern), ['..'])
})

test('a question a machine asks is answered from its lessons, and the Hand never thinks', async () => {
  const r = createRepublic({ seed: 4 })
  const seen = [], heardBack = []
  createMinds(r, {
    scheduler: stubScheduler({
      understand: (i) => (i.listener.name === 'Pip' ? (heardBack.push(i.words), { value: 'decline', probabilities: null }) : assert.fail('a marked question needs no judging')),
      say: (i) => (seen.push(i), 'Two clicks: the road is clear for your cup.'),
    }),
  })
  r.state.memory.nacre = { lessons: [{ when: 'my cup is empty and a wet cup comes', then: 'back off and click', signal: '..', meaning: 'the road is clear', from: 'the First Hand', words: 'x' }] }
  r.speak('pip', 'nacre', 'What does ".." mean?', { asking: true })
  r.signal('..')
  for (let i = 0; i < 40; i++) await r.advance(3)
  await new Promise((res) => setTimeout(res, 30))
  const answer = seen.find((i) => i.speaker.name === 'Nacre')
  assert.match(answer.evidence, /"\.\." means the road is clear/)
  assert.ok(seen.every((i) => i.speaker.name !== 'First Hand'), 'the player\'s Hand has no mind')
  assert.deepEqual(heardBack, ['Two clicks: the road is clear for your cup.'], 'the answer reached the asker\'s mind once')
})

test('a convention must resolve a meeting between two carriers that both follow it', async () => {
  assert.equal(await meetsItself(yielding), true, 'full cups first, with the empty one backing off, lets water through')
  assert.equal(await meetsItself(founders), false, 'the founders meet themselves and stay stuck')
  assert.deepEqual(await verify(founders), [], 'the founders still pass the ordinary rehearsal')
  assert.deepEqual(await verify(founders, { together: true }), [MEETS_ITSELF])
})

test('the step is fixed at 30 Hz and time advances exactly', () => {
  const s = fresh(1)
  for (let i = 0; i < 90; i++) step(s)
  assert.equal(+s.t.toFixed(6), +(90 * DT).toFixed(6))
})

test('the chapter counts poured drops per carrier, wins at the goal and is lost when the bed stays dry', () => {
  const s = fresh(5)
  let story = newStory(2)
  s.events.push({ n: ++s.serial, t: 1, kind: 'pour', body: 'pip' })
  s.ledger.delivered = 1
  story = chapter(s, story)
  assert.deepEqual(story.carried, { pip: 1 })
  assert.equal(story.outcome, null)
  story = chapter(s, story)
  assert.deepEqual(story.carried, { pip: 1 }, 'an event is counted once')
  s.ledger.delivered = 2
  assert.equal(chapter(s, story).outcome, 'won')
  const dry = fresh(5)
  dry.bed.moisture = 0
  let d = chapter(dry, newStory())
  assert.equal(d.dryFrom, 0)
  dry.t = DRY_LIMIT - 1
  assert.equal(chapter(dry, d).outcome, null)
  dry.t = DRY_LIMIT
  d = chapter(dry, d)
  assert.equal(d.outcome, 'lost')
  dry.bed.moisture = 3
  assert.equal(chapter(dry, d).outcome, 'lost', 'an outcome is decided once')
})
