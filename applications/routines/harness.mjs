// Generalized NatLang Game Agent Harness:
// - Versioned per-agent codebases with diffs, rehearsal receipts, and instant rollback.
// - Behavioral verification: combines strict TypeScript typechecking with invariant AND
//   order-specific behavioral rehearsals before hot-swapping any agent's code.
// - Knowledge Aggregation Ledger: deduplicated, score-ranked cross-round playbook that feeds
//   verified lessons and pitfall warnings back into subsequent agent code rewrites and HUDs.
// - Lightweight telemetry bus for streaming agent decisions, code diffs, knowledge, and Tinker stats.
import { rehearse } from './sandbox.mjs'
import { typecheck, summarizeContractApi } from './typecheck.mjs'

export { summarizeContractApi }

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
 * Deduplicated, score-ranked Knowledge Aggregation Ledger for cross-episode / cross-chapter /
 * cross-floor tactical discoveries and verified code-evolution lessons.
 *
 * Feeds a compact `digest(maxChars)` back into `createLiveCodingLoop` & rewrite prompts so agents
 * genuinely accumulate and reuse discovered lessons across rounds, and exposes `snapshot()` for HUDs.
 */
export function createKnowledgeLedger({ maxEntries = 32 } = {}) {
  const cap = Math.max(4, Number(maxEntries) || 32)
  const byKey = new Map()
  let seq = 0

  const normalizeKey = (key, category, rule) => {
    const raw = key ? String(key) : `${category}:${rule}`
    return raw.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 96)
  }

  const signalOf = (entry) => {
    const deltaBoost = Math.max(-6, Math.min(24, Number(entry.avgScoreDelta) || 0))
    const verifiedBonus = entry.outcome === 'verified' ? 4 : 0
    return verifiedBonus + entry.confirmations * 2.5 + deltaBoost - entry.rejections * 0.4
  }

  function evictIfNeeded() {
    while (byKey.size > cap) {
      let worstKey = null
      let worstScore = Infinity
      let worstSeen = Infinity
      for (const [k, entry] of byKey) {
        const s = signalOf(entry)
        if (s < worstScore || (s === worstScore && entry.lastSeenAt < worstSeen)) {
          worstScore = s
          worstSeen = entry.lastSeenAt
          worstKey = k
        }
      }
      if (worstKey === null) break
      byKey.delete(worstKey)
    }
  }

  function record({
    key,
    category = 'tactic',
    rule,
    evidence = '',
    scoreDelta = 0,
    author = 'agent',
    outcome = 'verified',
    tags = [],
  } = {}) {
    const cleanRule = String(rule ?? '').replace(/\s+/g, ' ').trim().slice(0, 220)
    if (!cleanRule) return null
    const cleanCategory = String(category || 'tactic').replace(/\s+/g, '_').toLowerCase().slice(0, 32)
    const cleanEvidence = String(evidence ?? '').replace(/\s+/g, ' ').trim().slice(0, 180)
    const cleanAuthor = String(author || 'agent').trim().slice(0, 40)
    const cleanOutcome = outcome === 'rejected' ? 'rejected' : 'verified'
    const delta = Number.isFinite(Number(scoreDelta)) ? Number(scoreDelta) : 0
    const cleanTags = Array.isArray(tags)
      ? [...new Set(tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean))].slice(0, 8)
      : []
    const normKey = normalizeKey(key, cleanCategory, cleanRule)
    const now = Date.now()
    const existing = byKey.get(normKey)

    if (existing) {
      if (cleanOutcome === 'rejected') existing.rejections++
      else {
        existing.confirmations++
        existing.outcome = 'verified'
      }
      existing.observations++
      existing.totalScoreDelta += delta
      existing.avgScoreDelta = Number((existing.totalScoreDelta / existing.observations).toFixed(2))
      existing.bestScoreDelta = Math.max(existing.bestScoreDelta, delta)
      existing.scoreDelta = delta
      if (cleanRule.length >= existing.rule.length * 0.7) existing.rule = cleanRule
      if (cleanEvidence) existing.evidence = cleanEvidence
      if (cleanAuthor && !existing.authors.includes(cleanAuthor)) existing.authors.push(cleanAuthor)
      for (const t of cleanTags) if (!existing.tags.includes(t) && existing.tags.length < 8) existing.tags.push(t)
      existing.lastSeenAt = now
      existing.signal = Number(signalOf(existing).toFixed(2))
      return { ...existing, authors: [...existing.authors], tags: [...existing.tags] }
    }

    const entry = {
      id: ++seq,
      key: normKey,
      category: cleanCategory,
      rule: cleanRule,
      evidence: cleanEvidence,
      outcome: cleanOutcome,
      scoreDelta: delta,
      totalScoreDelta: delta,
      avgScoreDelta: delta,
      bestScoreDelta: delta,
      confirmations: cleanOutcome === 'verified' ? 1 : 0,
      rejections: cleanOutcome === 'rejected' ? 1 : 0,
      observations: 1,
      author: cleanAuthor,
      authors: cleanAuthor ? [cleanAuthor] : [],
      tags: cleanTags,
      firstSeenAt: now,
      lastSeenAt: now,
      signal: 0,
    }
    entry.signal = Number(signalOf(entry).toFixed(2))
    byKey.set(normKey, entry)
    evictIfNeeded()
    return { ...entry, authors: [...entry.authors], tags: [...entry.tags] }
  }

  function ranked({ category = null, author = null, outcome = null, limit = cap } = {}) {
    const out = []
    for (const entry of byKey.values()) {
      if (category && entry.category !== category) continue
      if (author && !entry.authors.includes(author)) continue
      if (outcome && entry.outcome !== outcome) continue
      out.push({ ...entry, authors: [...entry.authors], tags: [...entry.tags] })
    }
    out.sort((a, b) => b.signal - a.signal || b.lastSeenAt - a.lastSeenAt || b.id - a.id)
    return out.slice(0, Math.max(0, limit))
  }

  function digest(maxChars = 600, { category = null, author = null, includeRejected = true } = {}) {
    const budget = Math.max(80, Number(maxChars) || 600)
    const items = ranked({ category, author, outcome: includeRejected ? null : 'verified', limit: cap })
    if (!items.length) return ''
    const header = '[Knowledge Playbook]'
    const lines = [header]
    let used = header.length
    for (const item of items) {
      const marker = item.outcome === 'rejected' ? '!' : '+'
      const deltaStr =
        item.bestScoreDelta > 0
          ? ` +${item.bestScoreDelta}`
          : item.scoreDelta < 0
            ? ` ${item.scoreDelta}`
            : ''
      const countStr = item.observations > 1 ? ` x${item.observations}` : ''
      const who = item.authors.length ? ` (${item.authors.slice(0, 2).join(',')})` : ''
      const ev = item.evidence ? ` — ${item.evidence.slice(0, 64)}` : ''
      const line = `${marker} [${item.category}] ${item.rule}${ev}${deltaStr}${countStr}${who}`
      if (used + 1 + line.length > budget) {
        const remaining = budget - used - 2
        if (lines.length === 1 && remaining > 16) lines.push(line.slice(0, remaining) + '…')
        break
      }
      lines.push(line)
      used += 1 + line.length
    }
    return lines.join('\n')
  }

  function snapshot(limit = cap) {
    const entries = ranked({ limit })
    const categories = {}
    let verifiedCount = 0
    let rejectedCount = 0
    for (const e of byKey.values()) {
      categories[e.category] = (categories[e.category] || 0) + 1
      if (e.outcome === 'rejected') rejectedCount++
      else verifiedCount++
    }
    return {
      count: byKey.size,
      verifiedCount,
      rejectedCount,
      categories,
      entries,
      digest: digest(600),
    }
  }

  return {
    record,
    query: ranked,
    digest,
    snapshot,
    size: () => byKey.size,
    clear() {
      byKey.clear()
    },
  }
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
 * aggregates verified lessons & pitfall warnings into `knowledgeLedger` (automatically fed into subsequent
 * rewrites), and exposes live coding telemetry for HUD observatories.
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
  knowledgeLedger = null,
  contract = null,
} = {}) {
  const ledger = knowledgeLedger || createKnowledgeLedger({ maxEntries: 32 })
  const apiSummary = contract ? summarizeContractApi(contract, { maxChars: 900 }).text : ''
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
    const knowledgeDigest = ledger.digest(600)
    const enrichedContext =
      context && typeof context === 'object' && !Array.isArray(context)
        ? { ...context, knowledgeDigest: context.knowledgeDigest ?? knowledgeDigest, ...(apiSummary ? { apiSummary } : {}) }
        : context
    telemetryBus?.emit('live_code_start', { agentId, reason, knowledgeCount: ledger.size() })
    try {
      const currentCode = store.code()
      const draft = await synthesize({
        agentId,
        reason,
        currentCode,
        context: enrichedContext,
        knowledgeDigest,
        knowledge: ledger.snapshot(12),
        apiSummary,
      })
      if (!draft || typeof draft.code !== 'string' || !draft.code.trim()) {
        rejectedSyntheses++
        lastStage = 'rejected'
        const problems = ['Synthesizer returned empty code.']
        const rev = store.reject(currentCode, problems, { author: 'tinker-live', note: reason })
        const entry = ledger.record({
          key: `pitfall:${agentId}:${reason}:empty`,
          category: 'pitfall',
          rule: `Ensure synthesis returns a non-empty typed body for "${reason}".`,
          evidence: problems[0],
          scoreDelta: -1,
          author: agentId || 'agent',
          outcome: 'rejected',
        })
        onReject(rev, problems)
        telemetryBus?.emit('live_code_reject', { agentId, reason, problems: ['empty code'], knowledgeId: entry?.id ?? null })
        return { ok: false, rev, problems, knowledge: ledger.snapshot(12) }
      }
      lastDraft = draft
      lastStage = 'verifying'
      const check = verify
        ? await verify(draft.code, { reason, context: enrichedContext, before: currentCode })
        : { ok: true, problems: [], results: [] }
      if (!check.ok) {
        rejectedSyntheses++
        lastStage = 'rejected'
        const problems = check.problems || ['Verification failed']
        const rev = store.reject(draft.code, problems, {
          author: 'tinker-live',
          note: draft.note || reason,
          rehearsal: check.results || null,
        })
        const firstProblem = String(problems[0] || 'Verification failed')
        const entry = ledger.record({
          key: `pitfall:${agentId}:${reason}:${firstProblem.slice(0, 48)}`,
          category: 'pitfall',
          rule: `Avoid: ${firstProblem}`,
          evidence: `Rejected draft v${rev.version} for "${reason}"`,
          scoreDelta: -1,
          author: agentId || 'agent',
          outcome: 'rejected',
        })
        onReject(rev, problems)
        telemetryBus?.emit('live_code_reject', { agentId, reason, problems, knowledgeId: entry?.id ?? null })
        return { ok: false, rev, problems, knowledge: ledger.snapshot(12) }
      }
      acceptedSyntheses++
      lastStage = 'swapped'
      const rev = store.commit(draft.code, {
        author: 'tinker-live',
        note: draft.note || reason,
        rehearsal: check.results || null,
      })
      const adds = rev.diff.filter((d) => d.kind === 'add').length
      const dels = rev.diff.filter((d) => d.kind === 'del').length
      const passedCount = Array.isArray(check.results) ? check.results.filter((r) => r?.ok).length : 0
      const entry = ledger.record({
        key: draft.knowledgeKey || `evolution:${agentId}:${reason}`,
        category: draft.category || 'evolution',
        rule: draft.lesson || draft.note || `Verified adaptation for ${reason}`,
        evidence: `v${rev.version} (+${adds}/-${dels} lines${passedCount ? `, ${passedCount} checks` : ''})`,
        scoreDelta: Number.isFinite(Number(draft.scoreDelta)) ? Number(draft.scoreDelta) : 1,
        author: agentId || 'agent',
        outcome: 'verified',
        tags: Array.isArray(draft.tags) ? draft.tags : [],
      })
      if (Array.isArray(draft.lessons)) {
        for (const extra of draft.lessons) {
          if (!extra) continue
          if (typeof extra === 'string') {
            ledger.record({
              category: draft.category || 'tactic',
              rule: extra,
              evidence: `v${rev.version} (${reason})`,
              scoreDelta: 1,
              author: agentId || 'agent',
              outcome: 'verified',
            })
          } else if (typeof extra === 'object' && extra.rule) {
            ledger.record({ author: agentId || 'agent', outcome: 'verified', ...extra })
          }
        }
      }
      onSwap(rev, draft)
      telemetryBus?.emit('live_code_swap', {
        agentId,
        reason,
        version: rev.version,
        note: rev.note,
        diffLines: rev.diff.length,
        knowledgeId: entry?.id ?? null,
      })
      return { ok: true, rev, draft, check, knowledge: ledger.snapshot(12) }
    } catch (err) {
      rejectedSyntheses++
      lastStage = 'rejected'
      const msg = String(err?.message || err)
      ledger.record({
        key: `error:${agentId}:${reason}:${msg.slice(0, 40)}`,
        category: 'pitfall',
        rule: `Synthesis error: ${msg.slice(0, 140)}`,
        evidence: `Triggered by "${reason}"`,
        scoreDelta: -1,
        author: agentId || 'agent',
        outcome: 'rejected',
      })
      telemetryBus?.emit('live_code_error', { agentId, reason, error: msg })
      return { ok: false, problems: [msg], knowledge: ledger.snapshot(12) }
    } finally {
      lastRunAt = Date.now()
      active = false
    }
  }

  return {
    trigger,
    isBusy: () => active,
    knowledgeLedger: ledger,
    knowledge: (limit = 16) => ledger.snapshot(limit),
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
        knowledgeCount: ledger.size(),
        knowledgeDigest: ledger.digest(320),
      }
    },
  }
}
