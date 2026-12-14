// Agent-written routines run here: a TypeScript method body over a plain observation, in a fresh
// QuickJS context with no access to the host. The body returns plain data; the host validates it and
// commits. A named question (ctx.decide) suspends the run; the host answers it and replays the body
// on the same observation with the answer.
import { getQuickJS } from 'quickjs-emscripten'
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
  const vm = await getQuickJS()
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
      if (r.error) unwrap(r)
      else r.value?.dispose?.()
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
export async function rehearse(body, scenes, { install, accept, prefix } = {}) {
  const problems = []
  for (const scene of scenes) {
    const replies = []
    try {
      let out = await run(body, structuredClone(scene.observation), { install, prefix, replies, seed: 7 })
      // A question is answered with its first option, then the body must finish.
      for (let asked = 0; out.kind === 'ask' && asked < 4; asked++) {
        replies.push({ key: out.key, value: out.options[0] })
        out = await run(body, structuredClone(scene.observation), { install, prefix, replies, seed: 7 })
      }
      if (out.kind === 'ask') problems.push(`In "${scene.label}" the routine kept asking questions. Return a job after at most four.`)
      else {
        const problem = accept(out.value, scene)
        if (problem) problems.push(`In "${scene.label}" ${problem}`)
      }
    } catch (error) {
      problems.push(`In "${scene.label}" the routine failed: ${error.message}`)
    }
  }
  return problems
}
