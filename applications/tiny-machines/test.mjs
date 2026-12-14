// The terrarium with no model: exact invariants of the table, the actors' plumbing (listeners, actions, think,
// rewrite, rollback, hearing) driven by a stub scheduler, and the program check.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as bench from './bench.mjs'
import { createTerrarium, checkProgram, founders } from './terrarium.mjs'
import { createScheduler } from '../routines/scheduler.mjs'
import { createActor } from '../routines/sandbox.mjs'

const tick = () => new Promise((r) => setTimeout(r, 2))
async function play(t, seconds) {
  for (let i = 0; i < seconds; i++) {
    t.advance(30)
    await tick()
    assert.deepEqual(t.check(), [], `invariants at ${t.state.t.toFixed(1)} s`)
  }
}
/** A scheduler whose minds are plain functions: no model anywhere. */
function stub(kinds) {
  const all = {
    choose: async (tier, i) => ({ value: i.options[0], probabilities: null }),
    ponder: async () => 'I do not know.',
    author: async () => { throw Error('no author here') },
    newcomer: async () => ({ name: 'Bram', body: 'treads', idiom: 'gruff', work: 'digging' }),
    ...kinds,
  }
  return createScheduler({ kinds: all, tiers: { local: {}, frontier: {} }, slots: { local: 3, frontier: 1 } })
}
async function until(t, ok, seconds = 120) {
  for (let i = 0; i < seconds * 10 && !ok(); i++) { t.advance(3); await tick() }
  assert.ok(ok(), 'the awaited state came about')
}
const program = (source) => [{ n: 1, at: 0, source, summary: 'test' }]

test('the founders keep the water exact and never overlap, and with no mind they stay stuck at the bridge', async () => {
  const t = createTerrarium({ model: false, seed: 3 })
  await t.ready
  await play(t, 90)
  assert.equal(t.state.ledger.delivered, 0, 'the founders alone do not get past each other')
  assert.ok(t.state.memory.pip.notes.some((n) => /blocked me/.test(n.note)), 'they notice the jam and remember it')
  await t.close()
})

test('when one machine chooses to pull over, water reaches the pot', async () => {
  const sched = stub({ choose: async (tier, i) => ({ value: i.me.name === 'Pip' && i.options.includes('pull over and let them pass') ? 'pull over and let them pass' : i.options[0], probabilities: null }) })
  const t = createTerrarium({ scheduler: sched, seed: 3 })
  await t.ready
  await play(t, 120)
  assert.ok(t.state.ledger.delivered >= 6, `delivered ${t.state.ledger.delivered}`)
  assert.ok(t.state.calls.some((c) => c.kind === 'think' && c.answer === 'pull over and let them pass'))
  await t.close()
})

test('the program check catches type errors, missing listeners and crashes at start', async () => {
  assert.deepEqual(await checkProgram(founders), [])
  assert.ok((await checkProgram('me.on("idle", async () => { await me.goTo(3) })')).length > 0)
  assert.ok((await checkProgram('const x = 1')).length > 0)
  assert.ok((await checkProgram('me.on("idle", () => { while (true) {} })')).length > 0, 'a runaway listener fails the dry start')
})

test('a rewrite installs a checked program; drafts that do not check leave the old one', async () => {
  const good = `me.on('idle', async () => { me.say('hello from a new life'); await me.wait(30) })`
  let calls = 0
  const sched = stub({ author: async () => (++calls <= 2 ? { source: 'me.on("idle", async () => { await me.goTo(3) })', summary: 'bad' } : { source: good, summary: 'say hello' }) })
  const s = bench.fresh(3)
  s.programs = { pip: program(`me.on('idle', async () => { const r = await me.rewrite('test'); if (!r.ok) await me.rewrite('again') })`) }
  const t = createTerrarium({ state: s, scheduler: sched })
  await t.ready
  await until(t, () => t.state.programs.pip.length >= 2)
  assert.equal(calls, 3, 'the first rewrite failed its check twice, the second passed')
  assert.ok(t.state.events.some((e) => e.kind === 'rewrite-failed'))
  assert.equal(t.state.programs.pip.at(-1).source, good)
  await until(t, () => t.state.speech.some((l) => l.from === 'pip' && l.text === 'hello from a new life'), 5)
  await t.close()
})

test('a program that keeps failing goes back to the version before it', async () => {
  const s = bench.fresh(3)
  s.programs = { pip: [...program(founders), { n: 2, at: 0, source: `me.on('idle', () => { throw new Error('kaboom') })`, summary: 'broken' }] }
  const t = createTerrarium({ state: s, model: false })
  await t.ready
  await until(t, () => t.state.programs.pip.length >= 3)
  const last = t.state.programs.pip.at(-1)
  assert.equal(last.rollback, 2)
  assert.equal(last.source, founders)
  assert.ok(t.state.memory.pip.notes.some((n) => /kept failing/.test(n.note)))
  assert.ok(t.state.failures.some((f) => /kaboom/.test(f.message)))
  await t.close()
})

test('everyone hears the Gardener; a machine is heard only nearby', async () => {
  const s = bench.fresh(3)
  Object.assign(s.bodies.nacre, { at: bench.cellOf(s, 12, 5), next: null, s: 0, v: 0 })
  s.programs = { pip: program(`me.on('idle', async () => { me.say('can anyone hear me?'); await me.wait(60) })`), nacre: program(`me.on('hear', () => {})`) }
  const t = createTerrarium({ state: s, model: false })
  await t.ready
  t.talk('Good morning, machines.')
  for (const id of ['pip', 'nacre']) assert.match(t.state.memory[id].heard.at(-1), /Gardener: Good morning/)
  await until(t, () => t.state.speech.some((l) => l.from === 'pip'), 5)
  assert.ok(!t.state.memory.nacre.heard.some((h) => /anyone hear me/.test(h)), 'Nacre is too far away to hear Pip')
  await t.close()
})

test('two machines that pull over beside each other both find a spot of their own', () => {
  const s = bench.fresh(3)
  Object.assign(s.bodies.pip, { at: bench.cellOf(s, 6, 5), next: null, s: 0, v: 0 })
  Object.assign(s.bodies.nacre, { at: bench.cellOf(s, 7, 5), next: null, s: 0, v: 0 })
  bench.begin(s, 'nacre', 'pullOver', {})
  bench.begin(s, 'pip', 'pullOver', {})
  for (let k = 0; k < 200; k++) bench.step(s)
  assert.ok(s.bodies.pip.parked && s.bodies.nacre.parked)
  assert.notEqual(s.bodies.pip.at, s.bodies.nacre.at)
  bench.begin(s, 'nacre', 'goTo', { place: 'well' })
  for (let k = 0; k < 400; k++) bench.step(s)
  assert.deepEqual(s.done.at(-1).result, { ok: true, at: 'well1' }, 'a moving machine passes a parked one')
})

test('an actor runs listeners, settles async calls, reports errors and stops runaway loops', async () => {
  const errors = []
  const calls = []
  let n = 0
  const actor = await createActor(
    `me.on('go', async (e) => { const r = await me.goTo(e.place); me.say('got ' + r) })
     me.on('bad', () => { throw new Error('kaboom') })
     me.on('spin', () => { while (true) {} })`,
    { methods: { goTo: 'async', say: 'sync' }, call: (m, args) => (calls.push([m, ...args]), m === 'goTo' ? ++n : null), onError: (message) => errors.push(message) },
  )
  assert.deepEqual(actor.listening().sort(), ['bad', 'go', 'spin'])
  actor.emit('go', { place: 'well' })
  actor.settle(1, 'there')
  await tick()
  assert.deepEqual(calls, [['goTo', 'well'], ['say', 'got there']])
  actor.emit('bad', {})
  actor.emit('spin', {})
  await tick()
  assert.match(errors[0], /kaboom/)
  assert.equal(errors.length, 2, 'the runaway loop is stopped and reported')
  actor.dispose()
})
