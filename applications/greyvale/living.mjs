// The living valley: every person and every chartered workshop runs its program as a long-lived actor, and the
// world applies their actions one at a time as they come. Time is continuous. Events wait in each owner's mailbox
// until their listener takes them; a person's routine runs whenever they are free. Thinking is a real await: the
// valley carries on while a model answers.
import { createActor } from '../routines/sandbox.mjs'
import { program } from './charter.mjs'
import { residents, queue } from './actors.mjs'
import { begin, progress, hourEnds, HOUR } from './deeds.mjs'
import { walk, start } from './motion.mjs'
import { scene, observeAll, log } from './world.mjs'
import { readerFor, rememberFact } from './memory.mjs'
import { revise } from './cognition.mjs'
import { inquiry, answered, workshopScene, workshopDeed } from './life.mjs'
import {
  queryEpistemic,
  credibilityOf,
  detectContradictions,
  corroborateClaim,
  assertBelief,
  publishEdition,
  activeContracts,
  verifyContract,
} from './epistemic.mjs'
import { present } from './public/paths.mjs'

import { attach } from './lives.mjs'

const shared = { __scene: 'sync', __version: 'sync', __state: 'sync', __done: 'sync', decide: 'async' }
const PERSON = {
  ...shared,
  __by: 'sync',
  recall: 'sync',
  remember: 'sync',
  believe: 'sync',
  remind: 'sync',
  __epistemicQuery: 'sync',
  __epistemicCredibility: 'sync',
  __epistemicContradictions: 'sync',
  __epistemicCorroborate: 'sync',
  __epistemicAssertBelief: 'sync',
  __epistemicPublishEdition: 'sync',
  __contractsActive: 'sync',
  __contractsVerify: 'sync',
  ...Object.fromEntries(
    ['say', 'command', '__tell', 'travelTo', 'follow', 'circuit', 'stop', 'approach', 'rest', 'drill', 'load', 'recruit', 'claim', 'give', 'write', 'bind', 'wait', '__fixture', '__item'].map((m) => [m, 'async']),
  ),
}
const WORKSHOP = { ...shared, grind: 'sync', post: 'sync', __dry: 'sync' }
/** Seconds of world time per physics step. */
export const STEP = 0.1
// Actions that stop what their person was doing although they finish at once.
const STOPPING = new Set(['stop', 'fixture'])
// Actions that use the body. While an event method is doing one, the routine's are refused.
const BODILY = new Set(['travelTo', 'follow', 'circuit', 'approach', 'stop', 'rest', 'drill', 'load', 'recruit', 'claim', 'use', 'write', 'bind', 'fixture'])

/**
 * Attach a living valley to state `s`. `think(owner, input)` answers a judgment with `{ value, probabilities }`;
 * without it every question simply waits. Call `advance(seconds)` to let time pass, `save()` before persisting.
 */
export function createLife(s, { think = null, log: say = () => {}, onAct = null } = {}) {
  s.clock ??= (s.t - 1) * HOUR
  s.version ??= 0
  const actors = new Map()
  let serial = 0,
    closed = false,
    lastSync = -Infinity,
    lastSense = -Infinity
  const owners = () => [...residents(s), ...s.fixtures.filter((o) => Object.keys(o.methods ?? {}).length)]

  async function sync() {
    const seen = new Set()
    for (const o of owners()) {
      seen.add(o.id)
      const kind = s.fixtures.includes(o) ? 'workshop' : 'person'
      const source = o.training ? null : program(o, kind)
      const life = actors.get(o.id)
      if (life && life.source === source && life.owner === o) continue
      if (life) retire(life)
      if (source) await launch(o, kind, source)
    }
    for (const [id, life] of actors) if (!seen.has(id)) retire(life)
  }
  async function launch(o, kind, source) {
    const life = { id: o.id, owner: o, kind, source, actor: null, current: null, waits: new Map(), running: false, handling: 0, acted: false, nextFree: s.clock + 0.3 }
    actors.set(o.id, life)
    o.doing = null
    // Events whose handlers were cut off by a restart are handled again, first.
    if (o.inflight?.length) o.events = [...o.inflight.splice(0), ...(o.events ?? [])]
    try {
      const actor = await createActor(source, {
        methods: kind === 'person' ? PERSON : WORKSHOP,
        call: (method, args) => host(life, method, args),
        onError: (message, event) => failed(life, message, event),
      })
      if (actors.get(o.id) !== life || closed) return actor.dispose()
      life.actor = actor
      delete o.fault
    } catch (error) {
      failed(life, error.message, 'start')
    }
  }
  function keep(life) {
    if (!life.actor) return
    try {
      life.owner.state = life.actor.read('me.state')
    } catch {}
  }
  // A program replaced while the valley runs drops the events it was handling (the change usually came from one
  // of them); a program stopped for a save keeps them, to handle again after the restart.
  function retire(life, { replaced = true } = {}) {
    keep(life)
    life.actor?.dispose()
    actors.delete(life.id)
    life.owner.doing = null
    if (replaced) {
      life.owner.inflight = []
      start(life.owner)
    }
  }

  function host(life, method, args) {
    const o = life.owner
    if (actors.get(life.id) !== life) return null
    switch (method) {
      case '__scene':
        return life.kind === 'person' ? scene(s, o) : workshopScene(s, o)
      case '__version':
        return s.version
      case '__state':
        return o.state ?? {}
      case '__by':
        life.by = args[0]
        return null
      case '__done':
        if (args[0] === 'free') {
          life.running = false
          life.nextFree = s.clock + (life.acted ? 0.5 : 3)
        } else {
          life.handling = Math.max(0, life.handling - 1)
          life.nextFree = Math.min(life.nextFree, s.clock + 0.5)
          const i = (o.inflight ?? []).findIndex((e) => e.event.name === args[0])
          if (i >= 0) o.inflight.splice(i, 1)
        }
        return null
      case 'recall':
        return readerFor(s, o)(args[0] ?? {})
      case 'remember':
        if (typeof args[0] !== 'string' || !args[0].trim()) throw Error('Remember some words.')
        rememberFact(s, o, 'note', args[0])
        return null
      case 'believe':
        revise(s, o, { topic: args[0], claim: args[1], confidence: args[2], reason: args[3] })
        return null
      case '__epistemicQuery':
        return queryEpistemic(s, o, args[0] ?? {})
      case '__epistemicCredibility':
        return credibilityOf(s, o, args[0])
      case '__epistemicContradictions':
        return detectContradictions(s, o)
      case '__epistemicCorroborate':
        return corroborateClaim(s, o, args[0])
      case '__epistemicAssertBelief':
        return assertBelief(s, o, args[0], args[1], args[2], args[3])
      case '__epistemicPublishEdition':
        return publishEdition(s, o, args[0], args[1], args[2] ?? {})
      case '__contractsActive':
        return activeContracts(s, o, args[0] ?? {})
      case '__contractsVerify':
        return verifyContract(s, o, args[0])
      case 'remind': {
        const [seconds, text] = args
        if (!Number.isFinite(seconds) || seconds <= 0 || typeof text !== 'string') throw Error('Remind in a positive number of seconds, with words.')
        ;(o.timers ??= []).push({ due: s.clock + seconds, text })
        return null
      }
      case 'grind':
      case 'post':
      case '__dry':
        workshopDeed(s, o, method, args[0])
        s.version++
        return null
    }
    const gid = ++serial
    if (method === 'decide') decide(life, gid, args)
    else act(life, gid, method, args)
    return gid
  }
  function act(life, gid, method, args) {
    const o = life.owner
    const kind = { __tell: 'tell', __fixture: 'fixture', __item: 'item' }[method] ?? method
    // An argument left out arrives as null after crossing from the program: it means "not given".
    args = args.map((x) => (x === null ? undefined : x))
    const by = life.by ?? 'free'
    life.by = null
    life.acted = true
    if (BODILY.has(kind) && by === 'free' && life.current && life.current.by !== 'free')
      return settle(life, gid, { ok: false, reason: 'I am busy: ' + life.current.doing.kind + '.' })
    begin(s, o, kind, args).then(
      (r) => {
        if (actors.get(life.id) !== life) return
        s.version++
        onAct?.(o, kind, args, r.doing ? { doing: r.doing.kind } : r)
        if (r.doing && r.timer) return life.waits.set(gid, r.doing.until)
        if (r.doing || (r.ok && STOPPING.has(kind))) interrupt(life, 'interrupted')
        if (!r.doing) return settle(life, gid, r)
        life.current = { gid, doing: r.doing, by }
        o.doing = { ...r.doing, since: s.clock }
      },
      (error) => {
        if (actors.get(life.id) !== life) return
        settle(life, gid, { ok: false, reason: error.message })
      },
    )
  }
  function decide(life, gid, [key, question, options, evidence, event]) {
    const o = life.owner
    if (typeof key !== 'string' || typeof question !== 'string' || !Array.isArray(options) || options.length < 2 || !options.every((v) => typeof v === 'string' && v.trim()))
      return settle(life, gid, { __error: 'Call this.decide(key, question, options, evidence) with a key, a question and at least two answers.' })
    const input = inquiry(s, o, { key, question, options, evidence }, event ? { name: event } : undefined)
    if (!think) return // nobody to think: the question waits
    const thought = { question, since: s.clock }
    o.thinking = thought
    think(o, input).then(
      (answer) => {
        if (o.thinking === thought) delete o.thinking
        if (actors.get(life.id) !== life) return
        try {
          settle(life, gid, answered(s, o, input, answer))
        } catch (error) {
          settle(life, gid, { __error: error.message })
        }
      },
      (error) => {
        if (o.thinking === thought) delete o.thinking
        if (actors.get(life.id) !== life) return
        say('Greyvale · ' + o.name + ' · ' + error.message)
        settle(life, gid, { __error: 'I could not make up my mind: ' + error.message })
      },
    )
  }
  // An answer always arrives after the program has started waiting for it.
  function settle(life, gid, value) {
    queueMicrotask(() => {
      if (actors.get(life.id) !== life || !life.actor) return
      try {
        life.actor.settle(gid, value)
      } catch (error) {
        failed(life, error.message, null)
      }
    })
  }
  function interrupt(life, reason) {
    if (!life?.current) return
    const { gid } = life.current
    life.current = null
    life.owner.doing = null
    settle(life, gid, { ok: false, reason })
  }
  function failed(life, message, event) {
    const o = life.owner
    if (/not a function/.test(message))
      message +=
        ': a reference offers only the methods in its grants right now, and they change with distance and entry. Test the method before calling it.'
    const fault = (event && event !== 'free' ? event + ' · ' : '') + message
    if (fault !== o.fault && present(o, 'keep') && !o.inside) log(s, o.name + ' · ' + fault)
    o.fault = fault
    if (event === 'start') say('Greyvale · ' + o.name + ' could not start: ' + message)
  }

  function deliver() {
    for (const life of actors.values()) {
      const o = life.owner
      if (!life.actor || !o.events?.length) continue
      const mail = o.events.splice(0)
      for (const task of mail) {
        const { event } = task
        // Kept on the owner until its handler finishes, so a restart handles it again from the start.
        ;(o.inflight ??= []).push(task)
        // Count the handler before it starts: a quick one finishes inside emit. (`x += emit()` would read x
        // before the call and lose that.)
        life.handling++
        try {
          const listeners = life.actor.emit(event.name, event)
          life.handling += listeners - 1
          if (!listeners) o.inflight.pop()
        } catch (error) {
          life.handling--
          o.inflight.pop()
          failed(life, error.message, event.name)
        }
      }
      life.nextFree = Math.min(life.nextFree, s.clock + 0.5)
    }
    // A person without a running program keeps only their latest mail.
    for (const o of owners()) if (!actors.get(o.id)?.actor && o.events?.length > 40) o.events.splice(0, o.events.length - 40)
  }
  function free() {
    for (const life of actors.values()) {
      if (life.kind !== 'person' || !life.actor || life.running || life.current || s.clock < life.nextFree) continue
      if (!life.owner.routine?.trim()) continue
      life.running = true
      life.acted = false
      try {
        life.actor.emit('free', { name: 'free', hour: s.t })
      } catch (error) {
        life.running = false
        life.nextFree = s.clock + 3
        failed(life, error.message, 'free')
      }
    }
  }
  async function step(dt) {
    s.clock += dt
    s.version++
    walk(s, dt)
    for (const life of actors.values()) {
      if (life.current) {
        const out = progress(s, life.owner, life.current.doing)
        if (out) {
          const { gid } = life.current
          life.current = null
          life.owner.doing = null
          settle(life, gid, out)
        }
      }
      for (const [gid, until] of life.waits)
        if (s.clock >= until) {
          life.waits.delete(gid)
          settle(life, gid, { ok: true })
        }
    }
    for (const o of owners())
      if (o.timers?.length) {
        const due = o.timers.filter((t) => t.due <= s.clock)
        o.timers = o.timers.filter((t) => t.due > s.clock)
        for (const t of due) queue(s, o, 'onTimer', { text: t.text })
      }
    if (s.clock - lastSense >= 1) {
      lastSense = s.clock
      observeAll(s)
    }
    if (s.clock >= HOUR * s.t - 1e-9) {
      const outcomes = await hourEnds(s, (a) => actors.get(a.id)?.current?.doing)
      for (const [id, out] of outcomes) {
        const life = actors.get(id)
        if (!life?.current) continue
        const { gid } = life.current
        life.current = null
        life.owner.doing = null
        settle(life, gid, out)
      }
      observeAll(s)
      lastSync = -Infinity
    }
    if (s.clock - lastSync >= 1) {
      lastSync = s.clock
      await sync()
    }
    deliver()
    free()
    // Let the programs run what the world just told them before the next step.
    await new Promise((resolve) => setImmediate(resolve))
  }

  const ready = sync()
  const api = {
    ready,
    /** Let `seconds` of world time pass. */
    async advance(seconds) {
      await ready
      const n = Math.round(seconds / STEP)
      for (let i = 0; i < n && !closed && !s.end; i++) await step(STEP)
    },
    /**
     * Stop what a person is doing (a bargain struck, a new order) so their program runs again. `halt` also stops
     * their feet; `restart` restarts the program itself, dropping every unfinished thought and action.
     */
    interrupt(a, reason, { halt = false, restart = false } = {}) {
      if (halt) start(a)
      const life = actors.get(a.id)
      if (!life) return
      if (restart) {
        retire(life, { replaced: false })
        delete a.thinking
        lastSync = -Infinity
        return
      }
      interrupt(life, reason)
      life.nextFree = Math.min(life.nextFree, s.clock)
    },
    /** Whether a person's program is running, and what it is doing. */
    status: (id) => {
      const life = actors.get(id)
      return life && { running: !!life.actor, busy: !!life.current, routine: life.running, handling: life.handling, waits: life.waits.size }
    },
    /** Stop a person's or workshop's program, keeping its state, before the charter changes it. */
    release(o) {
      const life = actors.get(o.id)
      if (life) retire(life)
    },
    /** Copy every program's private state into the save. */
    save() {
      for (const life of actors.values()) keep(life)
    },
    sync,
    async close() {
      closed = true
      for (const life of actors.values()) retire(life, { replaced: false })
    },
  }
  attach(s, api)
  return api
}
