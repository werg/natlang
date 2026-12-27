// Agent-written routines run directly on native V8 via Node's built-in `node:vm` contexts (no external
// QuickJS/Wasm runtime). A TypeScript method body runs over a plain observation, returns plain data, and
// the host validates and commits it. A named question (`ctx.decide`) suspends the run; the host answers it
// and replays the body on the same observation with the answer.
import vm from 'node:vm'
import ts from 'typescript'

const transpiled = new Map()
const CACHE = 512
const RUNAWAY_TOKEN = '__NATLANG_RUNAWAY__'

/**
 * TypeScript AST transformer that injects a deterministic loop-budget check (`globalThis.__nl_tick?.()`)
 * at the top of every loop body (`for`, `for..in`, `for..of`, `while`, `do..while`).
 * This catches runaway loops cleanly as a normal JS exception in <1ms (even inside async microtasks,
 * avoiding V8 TerminateExecution / Node async_hooks conflicts while keeping `timeout` as an outer safety net).
 */
function loopGuardTransformer(context) {
  const { factory } = context
  const makeTickStmt = () =>
    factory.createExpressionStatement(
      factory.createCallChain(
        factory.createPropertyAccessExpression(factory.createIdentifier('globalThis'), '__nl_tick'),
        factory.createToken(ts.SyntaxKind.QuestionDotToken),
        undefined,
        [],
      ),
    )
  const wrapBody = (stmt) =>
    ts.isBlock(stmt)
      ? factory.updateBlock(stmt, [makeTickStmt(), ...stmt.statements])
      : factory.createBlock([makeTickStmt(), stmt], true)

  const visit = (node) => {
    const visited = ts.visitEachChild(node, visit, context)
    if (ts.isForStatement(visited)) {
      return factory.updateForStatement(
        visited,
        visited.initializer,
        visited.condition,
        visited.incrementor,
        wrapBody(visited.statement),
      )
    }
    if (ts.isForInStatement(visited)) {
      return factory.updateForInStatement(visited, visited.initializer, visited.expression, wrapBody(visited.statement))
    }
    if (ts.isForOfStatement(visited)) {
      return factory.updateForOfStatement(
        visited,
        visited.awaitModifier,
        visited.initializer,
        visited.expression,
        wrapBody(visited.statement),
      )
    }
    if (ts.isWhileStatement(visited)) {
      return factory.updateWhileStatement(visited, visited.expression, wrapBody(visited.statement))
    }
    if (ts.isDoStatement(visited)) {
      return factory.updateDoStatement(visited, wrapBody(visited.statement), visited.expression)
    }
    return visited
  }
  return (sourceFile) => ts.visitNode(sourceFile, visit)
}

// The body becomes `async function routine(ctx)`; `prefix` is spliced before it (e.g. `const event = ctx.event`).
export function compile(body, { name = 'routine', prefix = '' } = {}) {
  const key = name + '\0' + prefix + '\0' + body
  const hit = transpiled.get(key)
  if (hit) return hit
  const out = ts.transpileModule(`async function ${name}(ctx){${prefix}\n${body}\n}`, {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
    transformers: { before: [loopGuardTransformer] },
  })
  if (out.diagnostics?.length)
    throw Error('Syntax · ' + ts.flattenDiagnosticMessageText(out.diagnostics[0].messageText, ' '))
  if (transpiled.size >= CACHE) transpiled.delete(transpiled.keys().next().value)
  transpiled.set(key, out.outputText)
  return out.outputText
}

function isRunawayError(err) {
  if (!err) return false
  if (err.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') return true
  const msg = typeof err === 'object' ? (err.message ?? '') : String(err)
  return String(msg).includes(RUNAWAY_TOKEN) || /Script execution timed out/i.test(String(msg))
}

function explain(e, interrupted) {
  if (interrupted || isRunawayError(e)) return 'The routine ran too long. Return one job per call and avoid long loops.'
  const message = typeof e === 'object' && e ? (e.message ?? JSON.stringify(e)) : String(e)
  if (/out of memory|allocation failed|heap limit/i.test(message))
    return 'The routine used too much memory. Keep ctx.state small.'
  return message
}

// Installed inside the VM context: deterministic clock and PRNG, plus the named suspension protocol.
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
 * Run `body` on `observation` in a fresh native V8 `node:vm` context with isolated microtask draining.
 * `install` is a function (stringified into the context) that adds helpers to `ctx`; its helpers must
 * return plain data. Returns one of:
 *   { kind: 'done', value, state }                      the body returned value (state is ctx.state after the run)
 *   { kind: 'ask', key, question, options, evidence }   the body asked a question it has no reply for
 * and throws an Error whose message teaches the fix when the body fails.
 */
export async function run(
  body,
  observation,
  { install, replies = [], seed = 0, name = 'routine', prefix = '', steps = 400, memoryMB = 12 } = {},
) {
  void memoryMB
  const js = compile(body, { name, prefix })
  const timeout = Math.max(100, Math.min(2500, Math.ceil(steps * 2)))
  const stepLimit = Math.max(20000, Math.min(1000000, Math.ceil(steps * 250)))
  const cx = vm.createContext({}, { microtaskMode: 'afterEvaluate' })
  const source = `"use strict";
let __nl_steps = 0;
globalThis.__nl_tick = () => { if (++__nl_steps > ${stepLimit}) throw new Error(${JSON.stringify(RUNAWAY_TOKEN)}); };
${js}
const ctx = ${JSON.stringify(observation ?? {})};
ctx.state ??= {};
(${guestPrelude.toString()})(ctx, ${JSON.stringify(replies)}, ${Number(seed) | 0});
${install ? `(${install.toString()})(ctx);` : ''}
${name}(ctx).then(
  value => {
    try {
      globalThis.__output = JSON.stringify({ kind: 'done', value: value === undefined ? null : value, state: ctx.state });
    } catch (serErr) {
      globalThis.__output = JSON.stringify({ kind: 'error', message: serErr instanceof Error ? serErr.message : String(serErr) });
    }
  },
  e => {
    try {
      globalThis.__output = JSON.stringify(e && e.suspend
        ? { kind: 'ask', key: e.key, question: e.question, options: e.options, evidence: e.evidence }
        : { kind: 'error', message: e instanceof Error ? e.message : String(e) });
    } catch (serErr) {
      globalThis.__output = JSON.stringify({ kind: 'error', message: serErr instanceof Error ? serErr.message : String(serErr) });
    }
  }
);`
  try {
    const script = new vm.Script(source, { filename: `${name}.vm.js` })
    script.runInContext(cx, { timeout, breakOnSigint: false })
  } catch (err) {
    throw Error(explain(err, isRunawayError(err)))
  }
  const raw = cx.__output
  if (typeof raw !== 'string') throw Error('The routine never finished. Return a job from every path.')
  if (raw.length > 65536) throw Error('The routine returned too much data. Return one job.')
  const out = JSON.parse(raw)
  if (out.kind === 'error') throw Error(explain(out.message, isRunawayError(out.message)))
  return out
}

/**
 * Run a body on each fictional scene and return the problems found, one sentence each, as the standard
 * library's `semanticRepair` check expects. `accept(value, scene)` returns a problem string or null.
 * A question counts as a valid answer when the scene's `reply` option list allows it to be replayed.
 */
export async function rehearse(
  body,
  scenes,
  { install, accept, prefix, name = 'routine', steps = 400, memoryMB = 12 } = {},
) {
  const problems = []
  for (const scene of scenes) {
    const replies = []
    try {
      let out = await run(body, structuredClone(scene.observation), {
        install,
        prefix,
        name,
        steps,
        memoryMB,
        replies,
        seed: 7,
      })
      // A question is answered with its first option, then the body must finish.
      for (let asked = 0; out.kind === 'ask' && asked < 4; asked++) {
        replies.push({ key: out.key, value: out.options[0] })
        out = await run(body, structuredClone(scene.observation), {
          install,
          prefix,
          name,
          steps,
          memoryMB,
          replies,
          seed: 7,
        })
      }
      if (out.kind === 'ask')
        problems.push(`In "${scene.label}" the routine kept asking questions. Return a job after at most four.`)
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
 * A long-lived actor: an agent-written TypeScript body run once in its own persistent native V8 `node:vm`
 * context (with isolated per-turn microtask draining), where it registers listeners with `me.on(event, handler)`
 * and acts through `me`. It stays alive between events. Values cross the boundary as plain JSON so host and
 * actor realms never share prototypes or mutable handles. `methods` names the host methods of `me`: 'sync' ones
 * return a value at once; 'async' ones return a promise the host settles later with `actor.settle(id, value)`.
 * `call(method, args)` runs on the host: for a sync method it returns the value, for an async one it returns an id.
 * `onError(message, event)` hears an error thrown by the body or a handler. Each turn has a deterministic loop
 * step budget plus an outer timeout, so a runaway loop is stopped with a clear teaching error. A `seed` makes
 * `Math.random` repeatable.
 */
export async function createActor(
  body,
  { methods, call, onError = () => {}, name = 'life', prefix = 'const me = ctx;', steps = 200000, memoryMB = 16, seed = null },
) {
  void memoryMB
  const js = compile(body, { name, prefix })
  const timeout = Math.max(100, Math.min(2500, Math.ceil(steps * 0.25)))
  const stepLimit = Math.max(20000, Math.min(500000, Math.ceil(steps * 50)))
  let disposed = false
  let doomed = false
  let depth = 0

  function __host(method, argsJson) {
    if (disposed || doomed) return JSON.stringify({ value: null })
    const args = JSON.parse(argsJson)
    if (method === '__error') {
      const msg = args?.message
      const runaway = msg === 'interrupted' || isRunawayError(msg)
      onError(runaway ? RUNAWAY : explain(msg, false), args?.event ?? null)
      return undefined
    }
    try {
      return JSON.stringify({ value: call(method, args) ?? null })
    } catch (error) {
      return JSON.stringify({ error: error instanceof Error ? error.message : String(error) })
    }
  }

  let cx = vm.createContext({ __host }, { microtaskMode: 'afterEvaluate' })

  const prelude = `"use strict";
let __nl_steps = 0;
globalThis.__nl_reset = () => { __nl_steps = 0; };
globalThis.__nl_tick = () => { if (++__nl_steps > ${stepLimit}) throw new Error(${JSON.stringify(RUNAWAY_TOKEN)}); };
${
  seed === null
    ? ''
    : `{ let a = ${Number(seed) >>> 0}; Math.random = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }`
}
const __pending = new Map();
const __handlers = {};
const __fail = (e, event) => __host('__error', JSON.stringify({ message: e instanceof Error ? e.message : String(e), event }));
globalThis.__settle = (id, json) => {
  __nl_steps = 0;
  const r = __pending.get(id);
  if (r) {
    __pending.delete(id);
    r(JSON.parse(json));
  }
};
globalThis.__emit = (event, json) => {
  __nl_steps = 0;
  const list = __handlers[event] ?? [];
  for (const h of list) {
    try {
      const res = h(JSON.parse(json));
      if (res && typeof res.catch === 'function') res.catch((e) => __fail(e, event));
    } catch (e) {
      __fail(e, event);
    }
  }
  return list.length;
};
const __call = (method, args) => {
  const out = JSON.parse(__host(method, JSON.stringify(args)));
  if (out.error) throw new Error(out.error);
  return out.value;
};
const me = {
  state: {},
  on(event, handler) {
    if (typeof event !== 'string' || typeof handler !== 'function')
      throw new Error('Use me.on("event", async (e) => { ... }).');
    (__handlers[event] ??= []).push(handler);
  },
};
${Object.entries(methods)
  .map(([m, kind]) =>
    kind === 'async'
      ? `me.${m} = (...args) => { const id = __call(${JSON.stringify(m)}, args); return new Promise((r) => __pending.set(id, r)); };`
      : `me.${m} = (...args) => __call(${JSON.stringify(m)}, args);`,
  )
  .join('\n')}
globalThis.__listening = () => Object.keys(__handlers);
${js}
${name}(me).catch((e) => __fail(e, 'start'));`

  function free() {
    disposed = true
    cx = null
  }

  function evaluate(code, { event = null, reportTimeout = false } = {}) {
    if (disposed || doomed || !cx) return null
    depth++
    try {
      const value = vm.runInContext(code, cx, { timeout, breakOnSigint: false })
      return value
    } catch (err) {
      const runaway = isRunawayError(err)
      if (runaway && reportTimeout) {
        onError(RUNAWAY, event)
        return null
      }
      throw Error(runaway ? RUNAWAY : explain(err, false))
    } finally {
      if (--depth === 0 && doomed && !disposed) free()
    }
  }

  try {
    evaluate(prelude, { event: 'start', reportTimeout: true })
  } catch (error) {
    if (!disposed) free()
    throw error
  }

  return {
    /** Deliver an event to the listeners registered for it; returns how many there were. */
    emit: (event, payload) =>
      evaluate(`__emit(${JSON.stringify(event)}, ${JSON.stringify(JSON.stringify(payload ?? null))})`, {
        event,
        reportTimeout: true,
      }),
    /** Settle a pending async method call. */
    settle: (id, value) =>
      evaluate(`__settle(${JSON.stringify(id)}, ${JSON.stringify(JSON.stringify(value ?? null))})`, {
        event: null,
        reportTimeout: true,
      }),
    listening: () => {
      const raw = evaluate('JSON.stringify(__listening())')
      return typeof raw === 'string' ? JSON.parse(raw) : null
    },
    /** Read a JSON value from inside the actor, e.g. its private state for a save. */
    read: (expression) => {
      const raw = evaluate(`__nl_reset(); JSON.stringify((${expression}) ?? null)`)
      return typeof raw === 'string' ? JSON.parse(raw) : null
    },
    dispose() {
      if (disposed || doomed) return
      doomed = true
      if (depth === 0) free()
    },
  }
}
