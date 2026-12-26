// Each dwarf's routine runs as one long-lived program in the shared actor sandbox (../routines/sandbox.mjs). The
// routine runs whenever the dwarf is free; a job call starts the job and resolves when it ends; a judgment is a real
// await on the hold's scheduler, while the rest of the hold works on. Nothing is replayed.
import { createActor } from '../routines/sandbox.mjs'
import {
  assign, observe, speak, rally, cancel, field,
  acquireLock, lockHeldBy, releaseLock,
  analyzeBottleneck, analyzeBottlenecks,
  flowDistance, flowNearestByKind, flowInstability,
  boardPost, boardRead,
} from './world.mjs'
import { founders, program, METHODS } from './routine.mjs'

const lives = new WeakMap()
/** The programs of a hold, if it has been brought to life. */
export const lifeOf = (s) => lives.get(s)

const unique = (list, item, cap = 3) => {
  if (!list.includes(item) && list.length < cap) list.push(item)
}

/**
 * Bring a hold's dwarves to life. `ask(d, input)` sends a question to the model; its answer comes back through
 * `answer(d, value, probabilities)`.
 */
export function createLives(s, { ask }) {
  const actors = new Map()
  let closed = false

  // A refused job or a broken program costs the dwarf a moment, so a failing routine never spins.
  function pause(d, ticks, confused = false) {
    if (d.job || d.dead) return
    assign(s, d, { do: 'idle', ticks })
    if (d.job) d.job.confused = confused
    d.ended = null
  }
  function fail(d, text) {
    unique(d.report.errors, text)
    d.lastError = { text, t: s.t }
  }

  async function launch(d, source) {
    const life = { d, source, actor: null, running: false, job: null, ask: null, later: [], acts: 0, started: false, broken: false }
    actors.set(d.id, life)
    // A fresh program has no question pending (a save may hold one from before).
    d.pondering = null
    try {
      const actor = await createActor(program(source), {
        methods: METHODS,
        name: 'dwarf',
        seed: d.id.length * 7919 + source.length,
        call: (method, args) => host(life, method, args),
        onError: (message) => {
          fail(d, message)
          pause(d, 12, true)
        },
      })
      if (closed || actors.get(d.id) !== life) return actor.dispose()
      life.actor = actor
    } catch (error) {
      fail(d, error.message)
      life.broken = true
    }
  }
  function retire(life) {
    actors.delete(life.d.id)
    life.actor?.dispose()
    if (life.d.pondering) life.d.pondering = null
  }

  function host(life, method, args) {
    const d = life.d
    if (actors.get(d.id) !== life) return null
    const cachedField = () => {
      const stamp = `${s.t}:${s.version}:${d.x}:${d.y}`
      if (life.fieldStamp !== stamp) {
        life.fieldStamp = stamp
        life.field = field(s, d.x, d.y)
      }
      return life.field
    }
    switch (method) {
      case '__scene': {
        const o = observe(s, d, cachedField())
        delete o.state
        return o
      }
      case '__tick':
        return s.t + ':' + life.acts
      case '__state':
        return d.state ?? {}
      case 'say':
        speak(s, d, args[0])
        return null
      case 'rally':
        rally(s, d, args[0])
        return null
      case 'lockAcquire':
        return acquireLock(s, d, args[0], args[1])
      case 'lockHeldBy':
        return lockHeldBy(s, args[0])
      case 'lockRelease':
        return releaseLock(s, d, args[0])
      case 'logisticsBottleneck':
        return analyzeBottleneck(s)
      case 'logisticsAll':
        return analyzeBottlenecks(s)
      case 'flowDistance':
        return flowDistance(s, d, args[0], args[1], cachedField())
      case 'flowNearest':
        return flowNearestByKind(s, d, args[0], cachedField())
      case 'flowInstability':
        return flowInstability(s, d, args[0], args[1], cachedField())
      case 'boardPost':
        return boardPost(s, d, args[0], args[1])
      case 'boardRead':
        return boardRead(s, args[0])
      case '__done': {
        life.running = false
        d.state = args[1] ?? d.state
        if (args[0] && !life.started) {
          const why = 'The routine ended without starting a job. Start one on every path, such as return ctx.idle().'
          unique(d.report.rejected, why)
          d.lastError = { text: why, t: s.t }
          pause(d, 6)
        }
        return null
      }
      case 'job': {
        const id = ++life.acts
        life.started = true
        // A second job started without awaiting the first takes over from it.
        if (d.job) cancel(s, d, 'Another job took over.')
        if (life.job !== null) life.later.push([life.job, d.ended ?? { ok: false, reason: 'Another job took over.' }])
        d.ended = null
        const problem = assign(s, d, args[0])
        if (problem) {
          unique(d.report.rejected, problem)
          d.lastError = { text: problem, t: s.t }
          life.job = null
          life.later.push([id, { ok: false, reason: problem }])
        } else life.job = id
        return id
      }
      case 'decide': {
        const id = ++life.acts
        const [key, question, options, evidence] = args
        life.ask = id
        d.pondering = { key, question, options, since: s.t }
        d.report.asked++
        ask(d, { question, options, evidence })
        return id
      }
    }
    return null
  }

  function settle(life, id, value) {
    if (actors.get(life.d.id) === life) life.actor?.settle(id, value)
  }

  return {
    /** Launch and retire programs to match each dwarf's routine; settle what ended; run the routines of the free. */
    async step() {
      for (const d of s.dwarves) {
        const source = d.dead ? null : (d.routine?.code ?? founders)
        const life = actors.get(d.id)
        if (life && life.source === source) continue
        if (life) retire(life)
        if (source) await launch(d, source)
      }
      for (const life of [...actors.values()]) {
        const d = life.d
        if (!life.actor) {
          if (life.broken) pause(d, 12, true)
          continue
        }
        for (const [id, value] of life.later.splice(0)) settle(life, id, value)
        if (life.job !== null && !d.job) {
          const id = life.job
          life.job = null
          settle(life, id, d.ended ?? { ok: true })
          d.ended = null
        }
        // A crawler close by while the dwarf was lost in thought: the thought is dropped and the routine starts over.
        if (d.startled === s.t && life.ask !== null && actors.get(d.id) === life) {
          retire(life)
          await launch(d, life.source)
          continue
        }
        if (!d.dead && !d.job && !life.running && actors.get(d.id) === life) {
          life.running = true
          life.started = false
          life.acts++
          life.actor.emit('free', {})
        }
      }
    },
    /** The model answered a dwarf's question. */
    answer(d, value, probabilities = null) {
      const life = actors.get(d.id)
      const p = d.pondering
      if (!life || life.ask === null || !p) return
      const id = life.ask
      life.ask = null
      d.pondering = null
      const chosen = p.options.includes(value) ? value : p.options[0]
      d.thoughts = [...(d.thoughts ?? []), { t: s.t, question: p.question, options: p.options, value: chosen, probabilities }].slice(-6)
      life.acts++
      settle(life, id, chosen)
    },
    /** Whether a dwarf's routine is waiting for the model. */
    waiting: (d) => actors.get(d.id)?.ask != null,
    close() {
      closed = true
      for (const life of [...actors.values()]) retire(life)
      lives.delete(s)
    },
  }
}

/** The programs of a hold, brought to life on first use. */
export function livesOf(s, options) {
  let life = lives.get(s)
  if (!life) lives.set(s, (life = createLives(s, options)))
  return life
}
