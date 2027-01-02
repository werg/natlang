import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { run, rehearse, compile, createActor } from './sandbox.mjs'
import { typecheck, summarizeContractApi } from './typecheck.mjs'
import { createScheduler, URGENT, IDLE } from './scheduler.mjs'
import {
  createCodebaseStore,
  diffLines,
  verifyBehavior,
  createTelemetryBus,
  createKnowledgeLedger,
  createLiveCodingLoop,
} from './harness.mjs'
import { probeTinkerHealth, createTelemetry, withRequestTimeout } from './tinker.mjs'
import { decided } from './tiers.mjs'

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

test('telemetry tracks exchanges separately without double-counting calls/totalMs with decided()', async () => {
  const telemetry = createTelemetry('tinker-fast', { model: 'test-model', scored: true })
  const fakeTier = {
    name: 'local',
    scored: true,
    telemetry,
    requestTimeoutMs: 500,
    runtime: {
      async run(fn) {
        telemetry.recordExchange(12)
        return fn()
      },
      async decide() {
        return { value: 'north', confidence: 0.9, probabilities: { north: 0.9, south: 0.1 } }
      },
    },
  }
  const res = await decided(fakeTier, () => 'north', [])
  assert.equal(res.value, 'north')
  const snap = telemetry.snapshot()
  assert.equal(snap.calls, 1, 'calls must increment once per decided() invocation')
  assert.equal(snap.decisions, 1)
  assert.equal(snap.exchanges, 1, 'exchanges tracked separately from logical calls')
  assert.equal(snap.exchangeTotalMs, 12)
  assert.equal(snap.inFlight, 0)
})

test('request timeout guard rejects stalled Tinker/decided calls cleanly', async () => {
  await assert.rejects(
    withRequestTimeout(
      (signal) =>
        new Promise((resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason))
        }),
      { timeoutMs: 25, label: 'Tinker fast request', endpoint: 'http://127.0.0.1:18710' },
    ),
    (err) => err?.code === 'TINKER_TIMEOUT' && /timed out after 25ms/.test(err.message),
  )

  const telemetry = createTelemetry('tinker-fast', { model: 'test-model', scored: false })
  const stalledTier = {
    name: 'local',
    scored: false,
    telemetry,
    requestTimeoutMs: 25,
    runtime: {
      run: () => new Promise(() => {}),
    },
  }
  await assert.rejects(
    decided(stalledTier, () => 'x', []),
    (err) => err?.code === 'TINKER_TIMEOUT',
  )
  assert.equal(telemetry.snapshot().timeouts, 1)
  assert.equal(telemetry.snapshot().errors, 1)
  assert.equal(telemetry.snapshot().inFlight, 0)
})

test('shared knowledgeLedger aggregates lessons across multiple live coding loops', async () => {
  const shared = createKnowledgeLedger({ maxEntries: 16 })
  const loopA = createLiveCodingLoop({
    agentId: 'alpha',
    store: createCodebaseStore('return 1'),
    knowledgeLedger: shared,
    cooldownMs: 0,
    synthesize: async () => ({ code: 'return 2', note: 'Alpha rule', lesson: 'Flank left when turrets lock center', scoreDelta: 4 }),
  })
  const seenByB = []
  const loopB = createLiveCodingLoop({
    agentId: 'beta',
    store: createCodebaseStore('return 1'),
    knowledgeLedger: shared,
    cooldownMs: 0,
    synthesize: async ({ knowledgeDigest }) => {
      seenByB.push(knowledgeDigest)
      return { code: 'return 3', note: 'Beta rule', lesson: 'Hold shield during reload', scoreDelta: 3 }
    },
  })
  assert.equal((await loopA.trigger('raid')).ok, true)
  assert.equal((await loopB.trigger('raid')).ok, true)
  assert.match(seenByB[0], /Flank left when turrets lock center/)
  assert.equal(shared.size(), 2)
  assert.equal(loopA.knowledge().count, 2)
  assert.equal(loopB.knowledge().count, 2)
})

test('createLiveCodingLoop synthesizes, verifies, hot-swaps, aggregates knowledge, and rejects bad drafts asynchronously', async () => {
  const store = createCodebaseStore('return 1')
  const bus = createTelemetryBus(10)
  const ledger = createKnowledgeLedger({ maxEntries: 16 })
  const seenDigests = []
  const seenApis = []
  const contract = 'interface Ctx { target: string; go(to: string): Job }\ninterface Job { do: "go"; to: string }'
  let swapped = null
  const loop = createLiveCodingLoop({
    agentId: 'bot-alpha',
    store,
    telemetryBus: bus,
    knowledgeLedger: ledger,
    contract,
    cooldownMs: 0,
    synthesize: async ({ reason, knowledgeDigest, apiSummary }) => {
      seenDigests.push(knowledgeDigest)
      seenApis.push(apiSummary)
      return reason === 'bad'
        ? { code: 'broken(', note: 'bad draft' }
        : { code: 'return 2', note: 'upgraded to 2', lesson: 'Return 2 after checking target', scoreDelta: 5 }
    },
    verify: async (code) =>
      code.includes('broken')
        ? { ok: false, problems: ['Syntax error'], results: [] }
        : { ok: true, problems: [], results: [{ ok: true }] },
    onSwap: (rev) => {
      swapped = rev
    },
  })
  const bad = await loop.trigger('bad')
  assert.equal(bad.ok, false)
  assert.equal(store.code(), 'return 1')
  assert.equal(ledger.size(), 1, 'rejected draft records a pitfall lesson')

  const good = await loop.trigger('improve')
  assert.equal(good.ok, true)
  assert.equal(store.code(), 'return 2')
  assert.equal(swapped.version, 3)
  assert.equal(loop.status().acceptedSyntheses, 1)
  assert.equal(loop.status().rejectedSyntheses, 1)
  assert.equal(loop.status().knowledgeCount, 2)
  assert.match(seenDigests[1], /Syntax error/, 'second synthesis receives prior pitfall digest')
  assert.match(seenApis[0], /Ctx\.go\(to: string\): Job/, 'synthesis receives AST contract summary')
  assert.match(loop.knowledge().digest, /Return 2 after checking target/)
  assert.ok(bus.recent().some((e) => e.type === 'live_code_swap'))
})

test('createKnowledgeLedger deduplicates, ranks by signal, bounds maxEntries, and formats concise digests', () => {
  const ledger = createKnowledgeLedger({ maxEntries: 4 })
  const e1 = ledger.record({
    key: 'thermal-hop',
    category: 'routing',
    rule: 'Ride thermal updrafts before outer islands',
    evidence: 'Saved 2 fuel',
    scoreDelta: 12,
    author: 'Pip',
  })
  const e1b = ledger.record({
    key: 'thermal-hop',
    category: 'routing',
    rule: 'Ride thermal updrafts before outer islands',
    evidence: 'Saved 3 fuel in ch2',
    scoreDelta: 18,
    author: 'Roo',
  })
  assert.equal(e1b.confirmations, 2)
  assert.deepEqual(e1b.authors, ['Pip', 'Roo'])
  assert.equal(e1.id, e1b.id)

  for (let i = 0; i < 6; i++) {
    ledger.record({ key: `minor-${i}`, category: 'note', rule: `Minor lesson ${i}`, scoreDelta: i - 2, author: 'Vex' })
  }
  assert.equal(ledger.size(), 4, 'ledger stays bounded at maxEntries')
  const snap = ledger.snapshot()
  assert.equal(snap.entries[0].key, 'thermal-hop', 'highest-signal confirmed entry ranks first')
  const shortDigest = ledger.digest(140)
  assert.ok(shortDigest.length <= 140)
  assert.match(shortDigest, /thermal updrafts/)
})

test('typecheck enforces noImplicitAny and summarizeContractApi verifies zero any across all 11 showcase contracts', () => {
  const contract = 'interface Ctx { items: string[]; go(to: string): Job }\ninterface Job { do: "go"; to: string }'
  const implicitAnyErrs = typecheck('const pick = (x) => x\nreturn ctx.go(pick("mine"))', contract, { result: 'Job' })
  assert.ok(implicitAnyErrs.length > 0 && /implicitly has an 'any' type/i.test(implicitAnyErrs[0]))

  const appsRoot = resolve(import.meta.dirname, '..')
  const contracts = [
    'emberdeep/dwarf.d.ts',
    'tiny-machines/pilot.d.ts',
    'greyvale/life.d.ts',
    'circuit-arena/bot.d.ts',
    'starwright/officer.d.ts',
    'noir-ledger/ada.d.ts',
    'noir-ledger/suspect.d.ts',
    'verdant-crown/sovereign.d.ts',
    'chronicle-forge/gambit.d.ts',
    'aether-syndicate/guild.d.ts',
    'eden-protocol/tribe.d.ts',
  ]
  for (const rel of contracts) {
    const src = readFileSync(resolve(appsRoot, rel), 'utf8')
    const summary = summarizeContractApi(src)
    assert.equal(summary.anyCount, 0, `${rel} must contain zero 'any' keywords`)
    assert.equal(summary.strictTyped, true, `${rel} must report strictTyped === true`)
    assert.ok(summary.ctxInterfaces.length >= 1, `${rel} must declare at least one context interface`)
    assert.ok(summary.methods.length >= 3, `${rel} must declare typed methods`)
    assert.ok(summary.text.length > 40, `${rel} must produce a non-empty API digest`)
  }
})
