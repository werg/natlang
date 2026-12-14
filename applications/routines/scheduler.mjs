// One scheduler for every model request of a game. A request has a kind, a tier, a priority and an age.
// The most urgent request on a tier runs first; idle work never takes the last free slot of a tier.
// Kinds are supplied by the game: kinds[kind](tier, input) => Promise<answer>.
export const URGENT = 0,
  NEAR = 1,
  STORY = 3,
  IDLE = 4

export function createScheduler({ kinds, tiers, slots = {}, log = console.error }) {
  const jobs = new Map()
  const running = Object.fromEntries(Object.keys(tiers).map((name) => [name, 0]))
  let resolved = {}
  let serial = 0
  const tier = async (name) => {
    const t = tiers[name]
    return (resolved[name] ??= typeof t === 'function' ? t() : t)
  }
  function pump() {
    for (const name of Object.keys(running)) {
      const limit = slots[name] ?? 1
      const queued = [...jobs.values()]
        .filter((j) => j.tier === name && j.state === 'queued')
        .sort((a, b) => a.priority - b.priority || a.since - b.since)
      for (const job of queued) {
        const free = limit - running[name]
        if (free <= 0 || (job.priority >= IDLE && free <= 1 && limit > 1)) break
        start(job)
      }
    }
  }
  function start(job) {
    job.state = 'running'
    job.started = Date.now()
    running[job.tier]++
    ;(async () => {
      if (!kinds[job.kind]) throw Error('No such request kind: ' + job.kind)
      return kinds[job.kind](await tier(job.tier), job.input)
    })().then(
      (answer) => finish(job, { answer }),
      (error) => finish(job, { error }),
    )
  }
  function finish(job, outcome) {
    running[job.tier]--
    Object.assign(job, outcome, { state: outcome.error ? 'failed' : 'done', ms: Date.now() - job.started })
    if (outcome.error) log('scheduler · ' + job.kind + ' · ' + (outcome.error?.message ?? outcome.error))
    if (job.settle) {
      jobs.delete(job.key)
      job.settle(outcome)
    }
    pump()
  }
  return {
    /** Ask once per key; a later request for the same key only raises its priority. */
    request(key, kind, input, { tier: t = 'local', priority = STORY, since = 0 } = {}) {
      const job = jobs.get(key)
      if (job) {
        if (job.state === 'queued') job.priority = Math.min(job.priority, priority)
      } else jobs.set(key, { key, kind, input, tier: t, priority, since, state: 'queued' })
      pump()
    },
    /** A request someone awaits directly. */
    run(kind, input, { tier: t = 'local', priority = URGENT } = {}) {
      return new Promise((resolve, reject) => {
        const key = 'run-' + ++serial
        jobs.set(key, {
          key, kind, input, tier: t, priority, since: -1, state: 'queued',
          settle: (o) => (o.error ? reject(o.error) : resolve(o.answer)),
        })
        pump()
      })
    },
    /** Finished outcomes of keyed requests, removed from the scheduler. */
    take(filter = () => true) {
      const out = new Map()
      for (const [key, job] of jobs)
        if (!job.settle && (job.state === 'done' || job.state === 'failed') && filter(key)) {
          out.set(key, job.state === 'done' ? { answer: job.answer, ms: job.ms } : { error: job.error })
          jobs.delete(key)
        }
      return out
    },
    state: (key) => jobs.get(key)?.state,
    has: (key) => jobs.has(key),
    busy: (priority = NEAR) =>
      [...jobs.values()].some((j) => !j.settle && j.priority <= priority && (j.state === 'queued' || j.state === 'running')),
    /** Drop queued keyed requests that are no longer wanted. A running request finishes and is dropped on take. */
    retain(keys) {
      for (const [key, job] of jobs) if (!job.settle && !keys.has(key) && job.state === 'queued') jobs.delete(key)
    },
    pending: () => [...jobs.values()].filter((j) => j.state === 'queued' || j.state === 'running').map((j) => ({ key: j.key, kind: j.kind, state: j.state })),
    async close() {
      for (const t of Object.values(resolved)) await (await t)?.close?.()
      resolved = {}
    },
  }
}
