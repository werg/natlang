// Agent-written routines run here: a TypeScript method body over a plain observation, in a fresh
// QuickJS context with no access to the host. The body returns plain data; the host validates it and
// commits. A named question (ctx.decide) suspends the run; the host answers it and replays the body
// on the same observation with the answer.
import { getQuickJS, newQuickJSWASMModule, DEBUG_SYNC } from 'quickjs-emscripten'
// QUICKJS_DEBUG=1 uses the debug build, which names leaked objects when a runtime is freed.
let debugModule
const quickjs = () => (process.env.QUICKJS_DEBUG ? (debugModule ??= newQuickJSWASMModule(DEBUG_SYNC)) : getQuickJS())
import ts from 'typescript'

const transpiled = new Map()
const CACHE = 512
// The body becomes `async function routine(ctx)`; `prefix` is spliced before it (e.g. `const event = ctx.event`).
export function compile(body, { name = 'routine', prefix = '' } = {}) {
  const key = name + '\0' + prefix + '\0' + body
  const hit = transpiled.get(key)
  if (hit) return hit
  const out = ts.transpileModule(`async function ${name}(ctx){${prefix}\n${body}\n}`, {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  })
  if (out.diagnostics?.length)
    throw Error('Syntax · ' + ts.flattenDiagnosticMessageText(out.diagnostics[0].messageText, ' '))
  if (transpiled.size >= CACHE) transpiled.delete(transpiled.keys().next().value)
  transpiled.set(key, out.outputText)
  return out.outputText
}

// Installed in the guest: deterministic clock and random numbers, and the named suspension.
function guestPrelude(observation, replies, seed) {
  let a = seed >>> 0
  Math.random = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const now = observation.now ?? 0
  globalThis.Date = { now: () => now }
  observation.decide = async (key, question, options, evidence) => {
    if (typeof key !== 'string' || typeof question !== 'string')
      throw Error('Call ctx.decide(key, question, options, evidence) with a string key and question.')
    if (!Array.isArray(options) || options.length < 2 || !options.every((o) => typeof o === 'string' && o.trim()))
      throw Error('Give ctx.decide at least two options, each a non-empty string.')
    const reply = replies.find((r) => r.key === key)
    if (reply && options.includes(reply.value)) return reply.value
    throw { suspend: true, key, question, options, evidence: evidence ?? null }
  }
}

/**
 * Run `body` on `observation`. `install` is a function (stringified into the guest) that adds helpers to
 * ctx; its helpers must return plain data. Returns one of:
 *   { kind: 'done', value, state }           the body returned value (state is ctx.state after the run)
 *   { kind: 'ask', key, question, options, evidence }   the body asked a question it has no reply for
 * and throws an Error whose message teaches the fix when the body fails.
 */
export async function run(body, observation, { install, replies = [], seed = 0, name = 'routine', prefix = '', steps = 400, memoryMB = 12 } = {}) {
  const js = compile(body, { name, prefix })
  const vm = await quickjs()
  const rt = vm.newRuntime()
  rt.setMemoryLimit(memoryMB * 1024 * 1024)
  let ticks = 0
  rt.setInterruptHandler(() => ++ticks > steps)
  const sandbox = rt.newContext()
  try {
    const source = `"use strict";
      ${js}
      const ctx = ${JSON.stringify(observation)};
      ctx.state ??= {};
      (${guestPrelude.toString()})(ctx, ${JSON.stringify(replies)}, ${Number(seed) | 0});
      ${install ? `(${install.toString()})(ctx);` : ''}
      ${name}(ctx).then(
        value => globalThis.output = JSON.stringify({ kind: 'done', value: value === undefined ? null : value, state: ctx.state }),
        e => globalThis.output = JSON.stringify(e && e.suspend
          ? { kind: 'ask', key: e.key, question: e.question, options: e.options, evidence: e.evidence }
          : { kind: 'error', message: e instanceof Error ? e.message : String(e) }))`
    const unwrap = (result) => {
      if (result.error) {
        const e = sandbox.dump(result.error)
        result.error.dispose()
        throw Error(explain(e, ticks > steps))
      }
      const value = sandbox.dump(result.value)
      result.value.dispose()
      return value
    }
    const started = sandbox.evalCode(source)
    if (started.error) unwrap(started)
    started.value.dispose()
    for (let n = 0; rt.hasPendingJob(); n++) {
      if (n >= 256) throw Error('The routine awaited too many times. Return one job per call.')
      const r = rt.executePendingJobs(1)
      try {
        if (r.error) unwrap(r)
        else r.value?.dispose?.()
      } finally {
        strays(rt, sandbox)
      }
    }
    const raw = unwrap(sandbox.evalCode('globalThis.output'))
    if (typeof raw !== 'string') throw Error('The routine never finished. Return a job from every path.')
    if (raw.length > 65536) throw Error('The routine returned too much data. Return one job.')
    const out = JSON.parse(raw)
    if (out.kind === 'error') throw Error(explain(out.message, ticks > steps))
    return out
  } finally {
    sandbox.dispose()
    rt.dispose()
  }
}

function explain(e, interrupted) {
  if (interrupted) return 'The routine ran too long. Return one job per call and avoid long loops.'
  const message = typeof e === 'object' && e ? e.message ?? JSON.stringify(e) : String(e)
  if (/out of memory/i.test(message)) return 'The routine used too much memory. Keep ctx.state small.'
  return message
}

/**
 * Run a body on each fictional scene and return the problems found, one sentence each, as the standard
 * library's `semanticRepair` check expects. `accept(value, scene)` returns a problem string or null.
 * A question counts as a valid answer when the scene's `reply` option list allows it to be replayed.
 */
export async function rehearse(body, scenes, { install, accept, prefix, name = 'routine', steps = 400, memoryMB = 12 } = {}) {
  const problems = []
  for (const scene of scenes) {
    const replies = []
    try {
      let out = await run(body, structuredClone(scene.observation), { install, prefix, name, steps, memoryMB, replies, seed: 7 })
      // A question is answered with its first option, then the body must finish.
      for (let asked = 0; out.kind === 'ask' && asked < 4; asked++) {
        replies.push({ key: out.key, value: out.options[0] })
        out = await run(body, structuredClone(scene.observation), { install, prefix, name, steps, memoryMB, replies, seed: 7 })
      }
      if (out.kind === 'ask') problems.push(`In "${scene.label}" the routine kept asking questions. Return a job after at most four.`)
      else {
        const problem = accept(out.value, scene, out.state)
        if (problem) problems.push(`In "${scene.label}" ${problem}`)
      }
    } catch (error) {
      problems.push(`In "${scene.label}" the routine failed: ${error.message}`)
    }
  }
  return problems
}

const RUNAWAY = 'The program ran too long without waiting for anything. Await an action or an event instead of looping.'

/**
 * When the WebAssembly memory grows during a job, quickjs-emscripten's executePendingJobs reads the job's context
 * through a detached view, gets undefined and silently creates a new context in the runtime. Nothing frees it, and
 * freeing the runtime later aborts the whole module ("list_empty(&rt->gc_obj_list)"). Call this after the job
 * result's handles are disposed.
 */
function strays(rt, cx) {
  for (const c of [...rt.contextMap.values()]) if (c !== cx && c.alive) c.dispose()
}

/**
 * A long-lived actor: an agent-written TypeScript body run once in its own QuickJS context, where it registers
 * listeners with `me.on(event, handler)` and acts through `me`. It stays alive between events. Values cross the
 * boundary as JSON. `methods` names the host methods of `me`: 'sync' ones return a value at once; 'async' ones
 * return a promise the host settles later with `actor.settle(id, value)`. `call(method, args)` runs on the host:
 * for a sync method it returns the value, for an async one it returns an id. `onError(message, event)` hears an
 * error thrown by the body or a handler. Each drain of the job queue has a step budget, so a runaway loop is stopped
 * with an error that says so. A `seed` makes Math.random repeatable.
 */
export async function createActor(body, { methods, call, onError = () => {}, name = 'life', prefix = 'const me = ctx;', steps = 200000, memoryMB = 16, seed = null }) {
  const js = compile(body, { name, prefix })
  const vm = await quickjs()
  const rt = vm.newRuntime()
  rt.setMemoryLimit(memoryMB * 1024 * 1024)
  let ticks = 0
  let disposed = false
  rt.setInterruptHandler(() => ++ticks > steps)
  const cx = rt.newContext()
  const host = cx.newFunction('__host', (methodHandle, argsHandle) => {
    const method = cx.getString(methodHandle)
    const args = JSON.parse(cx.getString(argsHandle))
    if (method === '__error') {
      const runaway = ticks > steps || args.message === 'interrupted'
      onError(runaway ? RUNAWAY : explain(args.message, false), args.event ?? null)
      return cx.undefined
    }
    let out
    try {
      out = { value: call(method, args) ?? null }
    } catch (error) {
      out = { error: error.message }
    }
    return cx.newString(JSON.stringify(out))
  })
  cx.setProp(cx.global, '__host', host)
  host.dispose()
  const prelude = `"use strict";
    ${seed === null ? '' : `{ let a = ${Number(seed) >>> 0}; Math.random = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }`}
    const __pending = new Map();
    const __handlers = {};
    const __fail = (e, event) => __host('__error', JSON.stringify({ message: e instanceof Error ? e.message : String(e), event }));
    globalThis.__settle = (id, json) => { const r = __pending.get(id); if (r) { __pending.delete(id); r(JSON.parse(json)); } };
    globalThis.__emit = (event, json) => {
      for (const h of __handlers[event] ?? []) Promise.resolve().then(() => h(JSON.parse(json))).catch((e) => __fail(e, event));
      return (__handlers[event] ?? []).length;
    };
    const __call = (method, args) => {
      const out = JSON.parse(__host(method, JSON.stringify(args)));
      if (out.error) throw new Error(out.error);
      return out.value;
    };
    const me = { state: {}, on(event, handler) {
      if (typeof event !== 'string' || typeof handler !== 'function') throw new Error('Use me.on("event", async (e) => { ... }).');
      (__handlers[event] ??= []).push(handler);
    } };
    ${Object.entries(methods).map(([m, kind]) => kind === 'async'
      ? `me.${m} = (...args) => { const id = __call(${JSON.stringify(m)}, args); return new Promise((r) => __pending.set(id, r)); };`
      : `me.${m} = (...args) => __call(${JSON.stringify(m)}, args);`).join('\n    ')}
    globalThis.__listening = () => Object.keys(__handlers);
    ${js}
    ${name}(me).catch((e) => __fail(e, 'start'));`
  function drain() {
    if (disposed || doomed) return
    ticks = 0
    for (let n = 0; !doomed && rt.hasPendingJob(); n++) {
      const r = rt.executePendingJobs()
      if (r.error) {
        const e = cx.dump(r.error)
        r.error.dispose()
        onError(ticks > steps ? RUNAWAY : explain(e, false), null)
        if (ticks > steps) return
      } else if (r.value?.alive) r.value.dispose()
      strays(rt, cx)
      if (n > 10000) return onError('The program kept itself busy without waiting for anything. Await an action or an event.', null)
    }
  }
  // A host callback may ask to dispose this actor while its code is still running (a failing program rolled back
  // from inside its own error report). Freeing a QuickJS runtime from inside itself aborts the whole module, so
  // disposal waits until the outermost evaluation has returned.
  let depth = 0
  let doomed = false
  function free() {
    disposed = true
    cx.dispose()
    rt.dispose()
  }
  function evaluate(code) {
    if (disposed || doomed) return null
    depth++
    try {
      ticks = 0
      const r = cx.evalCode(code)
      if (r.error) {
        const runaway = ticks > steps
        const e = cx.dump(r.error)
        r.error.dispose()
        if (!runaway) drain()
        throw Error(runaway ? RUNAWAY : explain(e, false))
      }
      const value = cx.dump(r.value)
      if (r.value.alive) r.value.dispose()
      drain()
      return value
    } finally {
      if (--depth === 0 && doomed && !disposed) free()
    }
  }
  try {
    evaluate(prelude)
  } catch (error) {
    if (!disposed) free()
    throw error
  }
  return {
    /** Deliver an event to the listeners registered for it; returns how many there were. */
    emit: (event, payload) => evaluate(`__emit(${JSON.stringify(event)}, ${JSON.stringify(JSON.stringify(payload ?? null))})`),
    /** Settle a pending async method call. */
    settle: (id, value) => evaluate(`__settle(${JSON.stringify(id)}, ${JSON.stringify(JSON.stringify(value ?? null))})`),
    listening: () => evaluate('__listening()'),
    /** Read a JSON value from inside the actor, e.g. its private state for a save. */
    read: (expression) => evaluate(`JSON.parse(JSON.stringify((${expression}) ?? null))`),
    dispose() {
      if (disposed || doomed) return
      doomed = true
      if (depth === 0) free()
    },
  }
}
