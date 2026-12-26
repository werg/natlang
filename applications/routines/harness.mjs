// Generalized NatLang Game Agent Harness:
// - Versioned per-agent codebases with diffs, rehearsal receipts, and instant rollback.
// - Behavioral verification: combines real TypeScript typechecking with invariant AND
//   order-specific behavioral rehearsals before hot-swapping any agent's code.
// - Lightweight telemetry bus for streaming agent decisions, code diffs, and Tinker stats to the UI.
import { rehearse } from './sandbox.mjs'
import { typecheck } from './typecheck.mjs'

/** Simple line diff between two code strings for HUD code-evolution inspection. */
export function diffLines(before = '', after = '') {
  const a = String(before).replace(/\r\n/g, '\n').split('\n')
  const b = String(after).replace(/\r\n/g, '\n').split('\n')
  const n = a.length
  const m = b.length
  // LCS DP (agent routines are small, < 200 lines)
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }
  const out = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ kind: 'same', line: a[i] })
      i++
      j++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ kind: 'del', line: a[i] })
      i++
    } else {
      out.push({ kind: 'add', line: b[j] })
      j++
    }
  }
  while (i < n) out.push({ kind: 'del', line: a[i++] })
  while (j < m) out.push({ kind: 'add', line: b[j++] })
  return out
}

/**
 * Versioned codebase registry for an agent.
 * Records every accepted and rejected revision with its author, reason, diff, and rehearsal report.
 */
export function createCodebaseStore(initialCode, { author = 'seed', note = 'Initial doctrine', version = 1 } = {}) {
  const revisions = [
    {
      version,
      at: Date.now(),
      author,
      note,
      code: String(initialCode || ''),
      accepted: true,
      problems: [],
      diff: [],
      rehearsal: null,
    },
  ]
  let activeIndex = 0

  return {
    current() {
      return revisions[activeIndex]
    },
    code() {
      return revisions[activeIndex].code
    },
    history(limit = 16) {
      return revisions.slice(-limit)
    },
    commit(newCode, { author: a = 'tinker', note: n = '', rehearsal = null } = {}) {
      const prev = revisions[activeIndex]
      const rev = {
        version: revisions.length + 1,
        at: Date.now(),
        author: a,
        note: n,
        code: String(newCode || ''),
        accepted: true,
        problems: [],
        diff: diffLines(prev.code, newCode),
        rehearsal,
      }
      revisions.push(rev)
      activeIndex = revisions.length - 1
      return rev
    },
    reject(candidateCode, problems, { author: a = 'tinker', note: n = '', rehearsal = null } = {}) {
      const prev = revisions[activeIndex]
      const rev = {
        version: revisions.length + 1,
        at: Date.now(),
        author: a,
        note: n,
        code: String(candidateCode || ''),
        accepted: false,
        problems: [...problems],
        diff: diffLines(prev.code, candidateCode),
        rehearsal,
      }
      revisions.push(rev)
      return rev
    },
    rollback(targetVersion) {
      if (targetVersion !== undefined) {
        const idx = revisions.findIndex((r) => r.version === targetVersion && r.accepted)
        if (idx === -1) return null
        activeIndex = idx
        return revisions[activeIndex]
      }
      for (let idx = activeIndex - 1; idx >= 0; idx--) {
        if (revisions[idx].accepted) {
          activeIndex = idx
          return revisions[activeIndex]
        }
      }
      return null
    },
  }
}

/**
 * Type-check + behavioral rehearsal gate for agent-authored TypeScript routines.
 * Each scenario may specify `{ label, observation, expect?: (value, state) => string | null }`.
 * Returns `{ ok, problems, results }` so both `semanticRepair` and the UI get structured receipts.
 */
export async function verifyBehavior(
  code,
  contract,
  scenarios,
  {
    compose = (c) => c,
    install,
    accept,
    ctx = 'Ctx',
    result = 'unknown',
    name = 'routine',
    prefix = '',
    steps = 450,
    memoryMB = 12,
    before = null,
    requireChange = false,
  } = {},
) {
  const trimmed = String(code ?? '').trim()
  if (requireChange && before !== null && trimmed === String(before).trim()) {
    return {
      ok: false,
      problems: ['The new code is identical to the previous code. Change the logic to address the request.'],
      results: [],
    }
  }
  const full = compose(trimmed)
  const typeProblems = typecheck(full, contract, { ctx, result, name, prefix })
  if (typeProblems.length) {
    return { ok: false, problems: typeProblems, results: [] }
  }
  const results = []
  const wrappedAccept = (value, scene, state) => {
    const baseErr = accept ? accept(value, scene, state) : null
    if (baseErr) {
      results.push({ label: scene.label, ok: false, problem: baseErr, value })
      return baseErr
    }
    if (typeof scene.expect === 'function') {
      const behErr = scene.expect(value, state)
      if (behErr) {
        results.push({ label: scene.label, ok: false, problem: behErr, value })
        return behErr
      }
    }
    results.push({ label: scene.label, ok: true, problem: null, value })
    return null
  }
  const rehearsalProblems = await rehearse(full, scenarios, {
    install,
    accept: wrappedAccept,
    name,
    prefix,
    steps,
    memoryMB,
  })
  return {
    ok: rehearsalProblems.length === 0,
    problems: rehearsalProblems,
    results,
  }
}

/** Ring-buffered telemetry bus for surfacing live NatLang calls, decisions, and code rewrites. */
export function createTelemetryBus(maxEvents = 60) {
  const events = []
  let seq = 0
  return {
    emit(type, data = {}) {
      const entry = { id: ++seq, at: Date.now(), type, ...data }
      events.unshift(entry)
      if (events.length > maxEvents) events.length = maxEvents
      return entry
    },
    recent(limit = 20) {
      return events.slice(0, limit)
    },
    clear() {
      events.length = 0
    },
  }
}

/**
 * Continuous Live Code-Writing Loop for agents whose primary mode of interacting with a game
 * environment is continuously authoring, testing, and hot-swapping code against the engine's coding API.
 *
 * Non-blocking: triggers asynchronously on live environment I/O (errors, objective stalls, new threats,
 * rival shifts, or periodic ticks), runs Tinker code synthesis + `verify`, commits to `store` with diffs,
 * and exposes live coding telemetry for HUD observatories.
 */
export function createLiveCodingLoop({
  agentId,
  store,
  synthesize,
  verify,
  onSwap = () => {},
  onReject = () => {},
  cooldownMs = 4000,
  telemetryBus = null,
} = {}) {
  let active = false
  let lastRunAt = 0
  let totalSyntheses = 0
  let acceptedSyntheses = 0
  let rejectedSyntheses = 0
  let lastReason = null
  let lastDraft = null
  let lastStage = 'idle' // 'idle' | 'coding' | 'verifying' | 'swapped' | 'rejected'

  async function trigger(reason, context = {}, { force = false } = {}) {
    const now = Date.now()
    if (active) return { skipped: true, reason: 'busy' }
    if (!force && now - lastRunAt < cooldownMs) return { skipped: true, reason: 'cooldown' }
    active = true
    lastReason = reason
    lastStage = 'coding'
    totalSyntheses++
    telemetryBus?.emit('live_code_start', { agentId, reason })
    try {
      const currentCode = store.code()
      const draft = await synthesize({ agentId, reason, currentCode, context })
      if (!draft || typeof draft.code !== 'string' || !draft.code.trim()) {
        rejectedSyntheses++
        lastStage = 'rejected'
        const rev = store.reject(currentCode, ['Synthesizer returned empty code.'], { author: 'tinker-live', note: reason })
        onReject(rev, ['Synthesizer returned empty code.'])
        telemetryBus?.emit('live_code_reject', { agentId, reason, problems: ['empty code'] })
        return { ok: false, rev, problems: ['Synthesizer returned empty code.'] }
      }
      lastDraft = draft
      lastStage = 'verifying'
      const check = verify ? await verify(draft.code, { reason, context, before: currentCode }) : { ok: true, problems: [], results: [] }
      if (!check.ok) {
        rejectedSyntheses++
        lastStage = 'rejected'
        const rev = store.reject(draft.code, check.problems || ['Verification failed'], {
          author: 'tinker-live',
          note: draft.note || reason,
          rehearsal: check.results || null,
        })
        onReject(rev, check.problems || [])
        telemetryBus?.emit('live_code_reject', { agentId, reason, problems: check.problems })
        return { ok: false, rev, problems: check.problems || [] }
      }
      acceptedSyntheses++
      lastStage = 'swapped'
      const rev = store.commit(draft.code, {
        author: 'tinker-live',
        note: draft.note || reason,
        rehearsal: check.results || null,
      })
      onSwap(rev, draft)
      telemetryBus?.emit('live_code_swap', { agentId, reason, version: rev.version, note: rev.note, diffLines: rev.diff.length })
      return { ok: true, rev, draft, check }
    } catch (err) {
      rejectedSyntheses++
      lastStage = 'rejected'
      const msg = String(err?.message || err)
      telemetryBus?.emit('live_code_error', { agentId, reason, error: msg })
      return { ok: false, problems: [msg] }
    } finally {
      lastRunAt = Date.now()
      active = false
    }
  }

  return {
    trigger,
    isBusy: () => active,
    status() {
      return {
        agentId,
        active,
        stage: lastStage,
        lastReason,
        lastRunAt,
        version: store.current().version,
        totalSyntheses,
        acceptedSyntheses,
        rejectedSyntheses,
        lastNote: lastDraft?.note || store.current().note || '',
      }
    },
  }
}
