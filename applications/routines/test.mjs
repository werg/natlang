import test from 'node:test'
import assert from 'node:assert/strict'
import { run, rehearse, compile, createActor } from './sandbox.mjs'
import { typecheck } from './typecheck.mjs'
import { createScheduler, URGENT, IDLE } from './scheduler.mjs'
import { createCodebaseStore, diffLines, verifyBehavior, createTelemetryBus } from './harness.mjs'
import { probeTinkerHealth } from './tinker.mjs'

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

test('harness codebase store tracks versions, diffs, rejections, and rollback', () => {
  const store = createCodebaseStore('return ctx.go("hall")', { note: 'v1' })
  assert.equal(store.current().version, 1)
  const r2 = store.commit('if (ctx.urgent) return ctx.go("mine")\nreturn ctx.go("hall")', { author: 'tinker', note: 'prioritize mine' })
  assert.equal(r2.version, 2)
  assert.ok(r2.diff.some((d) => d.kind === 'add' && d.line.includes('urgent')))
  const r3 = store.reject('bad code', ['Line 1: syntax'], { author: 'tinker', note: 'broken' })
  assert.equal(r3.accepted, false)
  assert.equal(store.current().version, 2)
  const rolled = store.rollback()
  assert.equal(rolled.version, 1)
  assert.equal(store.code(), 'return ctx.go("hall")')
})

test('verifyBehavior enforces both types and behavioral expectations', async () => {
  const contract = 'interface Ctx { urgent: boolean; go(to: string): Job }\ninterface Job { do: string; to: string }'
  const scenarios = [
    { label: 'normal', observation: { urgent: false } },
    { label: 'urgent gem', observation: { urgent: true }, expect: (v) => (v?.to === 'mine' ? null : 'must go to mine when urgent.') },
  ]
  const fail = await verifyBehavior('return ctx.go("hall")', contract, scenarios, {
    install,
    accept: (v) => (v?.to ? null : 'missing destination'),
    result: 'Job',
  })
  assert.equal(fail.ok, false)
  assert.match(fail.problems[0], /must go to mine/)
  const pass = await verifyBehavior('if (ctx.urgent) return ctx.go("mine")\nreturn ctx.go("hall")', contract, scenarios, {
    install,
    accept: (v) => (v?.to ? null : 'missing destination'),
    result: 'Job',
  })
  assert.equal(pass.ok, true)
  assert.equal(pass.results.length, 2)
  assert.ok(pass.results.every((r) => r.ok))
})

test('telemetry bus keeps bounded recent events and diffLines handles edits', () => {
  const bus = createTelemetryBus(3)
  bus.emit('a', { x: 1 })
  bus.emit('b', { x: 2 })
  bus.emit('c', { x: 3 })
  bus.emit('d', { x: 4 })
  assert.equal(bus.recent().length, 3)
  assert.equal(bus.recent()[0].type, 'd')
  const d = diffLines('a\nb', 'a\nc')
  assert.ok(d.some((x) => x.kind === 'del' && x.line === 'b'))
  assert.ok(d.some((x) => x.kind === 'add' && x.line === 'c'))
})

test('probeTinkerHealth returns structured status', async () => {
  const health = await probeTinkerHealth()
  assert.equal(health.provider, 'tinker')
  assert.equal(typeof health.ok, 'boolean')
  assert.ok(['proxy', 'direct', 'unavailable'].includes(health.mode))
})

test('createLiveCodingLoop synthesizes, verifies, hot-swaps, and rejects bad drafts asynchronously', async () => {
  const { createLiveCodingLoop } = await import('./harness.mjs')
  const store = createCodebaseStore('return 1')
  const bus = createTelemetryBus(10)
  let swapped = null
  const loop = createLiveCodingLoop({
    agentId: 'bot-alpha',
    store,
    telemetryBus: bus,
    cooldownMs: 0,
    synthesize: async ({ reason }) =>
      reason === 'bad' ? { code: 'broken(', note: 'bad draft' } : { code: 'return 2', note: 'upgraded to 2' },
    verify: async (code) =>
      code.includes('broken') ? { ok: false, problems: ['Syntax error'], results: [] } : { ok: true, problems: [], results: [{ ok: true }] },
    onSwap: (rev) => {
      swapped = rev
    },
  })
  const bad = await loop.trigger('bad')
  assert.equal(bad.ok, false)
  assert.equal(store.code(), 'return 1')
  const good = await loop.trigger('improve')
  assert.equal(good.ok, true)
  assert.equal(store.code(), 'return 2')
  assert.equal(swapped.version, 3)
  assert.equal(loop.status().acceptedSyntheses, 1)
  assert.equal(loop.status().rejectedSyntheses, 1)
  assert.ok(bus.recent().some((e) => e.type === 'live_code_swap'))
})
