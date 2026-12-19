import test from 'node:test'
import assert from 'node:assert/strict'
import { run, rehearse, compile, createActor } from './sandbox.mjs'
import { typecheck } from './typecheck.mjs'
import { createScheduler, URGENT, IDLE } from './scheduler.mjs'

const install = (ctx) => {
  ctx.go = (to) => ({ do: 'go', to })
}

test('a body returns plain data and keeps its private state', async () => {
  const out = await run('ctx.state.n = (ctx.state.n ?? 0) + 1\nreturn ctx.go(ctx.target)', { target: 'mine', state: { n: 2 } }, { install })
  assert.deepEqual(out, { kind: 'done', value: { do: 'go', to: 'mine' }, state: { n: 3 } })
})

test('random numbers and the clock are deterministic', async () => {
  const body = 'return [Math.random(), Math.random(), Date.now()]'
  const a = await run(body, { now: 42 }, { seed: 5 })
  const b = await run(body, { now: 42 }, { seed: 5 })
  const c = await run(body, { now: 42 }, { seed: 6 })
  assert.deepEqual(a.value, b.value)
  assert.notDeepEqual(a.value, c.value)
  assert.equal(a.value[2], 42)
})

test('a question suspends and the reply replays the body', async () => {
  const body = `const pick = await ctx.decide('route', 'Which way?', ['east', 'west'], { light: 'dim' })
return ctx.go(pick)`
  const asked = await run(body, {}, { install })
  assert.equal(asked.kind, 'ask')
  assert.deepEqual(asked.options, ['east', 'west'])
  const answered = await run(body, {}, { install, replies: [{ key: 'route', value: 'west' }] })
  assert.deepEqual(answered.value, { do: 'go', to: 'west' })
  // A reply outside the options is not used.
  assert.equal((await run(body, {}, { install, replies: [{ key: 'route', value: 'up' }] })).kind, 'ask')
})

test('failures teach the fix', async () => {
  await assert.rejects(run('for(;;){}', {}), /ran too long/)
  await assert.rejects(run('return ctx.nope()', {}), /not a function/)
  await assert.rejects(run('return (', {}), /Syntax/)
  await assert.rejects(run("return ctx.decide('k', 'q', ['only'])", {}), /at least two options/)
})

test('compiled bodies are cached', () => {
  assert.equal(compile('return 1'), compile('return 1'))
})

test('the type check names the body line', () => {
  const contract = 'interface Ctx { target: string; go(to: string): Job }\ninterface Job { do: string; to: string }'
  assert.deepEqual(typecheck('return ctx.go(ctx.target)', contract, { result: 'Job' }), [])
  const problems = typecheck('const x = 1\nreturn ctx.walk(ctx.target)', contract, { result: 'Job' })
  assert.match(problems[0], /^Line 2: Property 'walk' does not exist/)
})

test('rehearsal reports each scene that fails', async () => {
  const scenes = [
    { label: 'a quiet day', observation: { target: 'hall' } },
    { label: 'no target', observation: {} },
  ]
  const accept = (value) => (value?.to ? null : 'the job has no destination.')
  const problems = await rehearse('return ctx.go(ctx.target)', scenes, { install, accept })
  assert.deepEqual(problems, ['In "no target" the job has no destination.'])
  const asking = await rehearse("return ctx.go(await ctx.decide('w', 'Where?', ['hall', 'mine']))", scenes, { install, accept })
  assert.deepEqual(asking, [])
})

test('the scheduler runs the most urgent request first and keeps idle work off the last slot', async () => {
  const order = []
  const gates = []
  const kinds = { work: (tier, input) => new Promise((resolve) => gates.push(() => (order.push(input), resolve(input)))) }
  const s = createScheduler({ kinds, tiers: { local: {} }, slots: { local: 2 }, log: () => {} })
  s.request('a', 'work', 'idle-1', { priority: IDLE })
  await new Promise((r) => setImmediate(r))
  s.request('b', 'work', 'idle-2', { priority: IDLE })
  const urgent = s.run('work', 'urgent', { priority: URGENT })
  await new Promise((r) => setImmediate(r))
  assert.equal(gates.length, 2) // idle-1 and urgent; idle-2 waits for a spare slot
  gates.splice(0).forEach((g) => g())
  assert.equal(await urgent, 'urgent')
  await new Promise((r) => setImmediate(r))
  gates.splice(0).forEach((g) => g())
  await new Promise((r) => setImmediate(r))
  assert.deepEqual([...s.take().keys()].sort(), ['a', 'b'])
})

test('createActor handles events, async settlement, deterministic seed, and read()', async () => {
  const calls = []
  let nextId = 0
  const actor = await createActor(
    `me.state.draws = [Math.random(), Math.random()]
me.on('go', async (e) => {
  const res = await me.act(e.target)
  me.state.last = res
})`,
    {
      methods: { act: 'async' },
      seed: 19,
      call: (method, args) => {
        const id = ++nextId
        calls.push({ id, method, args })
        return id
      },
    },
  )
  try {
    assert.deepEqual(actor.listening(), ['go'])
    assert.equal(actor.emit('go', { target: 'bridge' }), 1)
    assert.deepEqual(calls, [{ id: 1, method: 'act', args: ['bridge'] }])
    actor.settle(1, { ok: true, at: 'bridge' })
    const state = actor.read('me.state')
    assert.deepEqual(state.last, { ok: true, at: 'bridge' })
    assert.equal(actor.read('undefined'), null)
    // Same seed yields identical random draws.
    const twin = await createActor('me.state.draws = [Math.random(), Math.random()]', { methods: {}, seed: 19, call: () => null })
    try {
      assert.deepEqual(state.draws, twin.read('me.state').draws)
    } finally {
      twin.dispose()
    }
  } finally {
    actor.dispose()
  }
})

test('createActor reports runaway loops clearly and defers disposal from inside host callbacks', async () => {
  const errors = []
  let actor
  actor = await createActor(
    `me.on('spin', () => { for (;;) {} })
me.on('boom', () => { throw new Error('bad move') })`,
    {
      methods: {},
      steps: 500,
      call: () => null,
      onError: (message, event) => {
        errors.push({ message, event })
        if (event === 'boom') actor.dispose()
      },
    },
  )
  actor.emit('spin', {})
  assert.match(errors[0].message, /ran too long without waiting/)
  actor.emit('boom', {})
  assert.equal(errors[1].message, 'bad move')
  assert.equal(actor.emit('boom', {}), null, 'disposed actor ignores later events')
  // Synchronous runaway during read() reports the helpful runaway message instead of raw "interrupted".
  const reader = await createActor('', { methods: {}, steps: 500, call: () => null })
  try {
    assert.throws(() => reader.read('(() => { for (;;) {} })()'), /ran too long without waiting/)
  } finally {
    reader.dispose()
  }
  // Runaway during actor startup reports RUNAWAY through onError('start').
  const startupErrors = []
  const stuck = await createActor('for (;;) {}', {
    methods: {},
    steps: 500,
    call: () => null,
    onError: (message, event) => startupErrors.push({ message, event }),
  })
  stuck.dispose()
  assert.equal(startupErrors.length, 1)
  assert.equal(startupErrors[0].event, 'start')
  assert.match(startupErrors[0].message, /ran too long without waiting/)
})
