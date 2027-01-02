// Continuous Live Code-Writing Loop for Greyvale residents.
// Wires `createCodebaseStore` and `createLiveCodingLoop` (../routines/harness.mjs) so key
// valley residents continuously synthesize, compile, yard-rehearse, and hot-swap their own
// epistemic & social-contract TypeScript routines in response to live environment I/O.
import {
  createCodebaseStore,
  createKnowledgeLedger,
  createLiveCodingLoop,
  createTelemetryBus,
} from '../routines/harness.mjs'
import { residents } from './actors.mjs'
import { compile, manual, loopManual } from './charter.mjs'
import { rehearse, atlas, log } from './world.mjs'
import {
  epistemicSnapshot,
  detectContradictions,
  activeContracts,
  publishEdition,
  circulateEdition,
  buildCodeLineage,
  pendingTribunalCases,
} from './epistemic.mjs'
import { isModelOff, STORY } from './minds.mjs'

export const LIVE_CODER_IDS = ['mira', 'ash', 'thorn', 'fox', 'pella', 'orsa', 'serein']

const MIRA_SEED_ROUTINE = `const conflicts = ctx.epistemic.contradictions()
const compacts = ctx.contracts.active()
ctx.state.auditHour = ctx.hour
ctx.state.conflicts = conflicts.length
ctx.state.openCompacts = compacts.length
if (conflicts.length && ctx.state.lastFlagged !== conflicts[0].summary) {
  ctx.state.lastFlagged = conflicts[0].summary
  ctx.epistemic.assertBelief('Valley Audit', conflicts[0].summary, 'likely', 'Greykeep epistemic audit hour ' + ctx.hour)
}
await this.wait(6)`

function buildTriggerInstruction(a, reason, context, snap) {
  const lines = [
    `Live valley trigger for ${a.name} (${a.rank}, ${a.side} at ${atlas[a.at]?.[0] ?? a.at}): ${reason}.`,
  ]
  if (context?.detail) lines.push(`Details: ${context.detail}`)
  if (snap.contradictions.length) {
    lines.push(
      `Detected epistemic contradictions (${snap.contradictions.length}): ` +
        snap.contradictions
          .slice(0, 2)
          .map((c) => `[${c.kind}/${c.topic}] ${c.summary}`)
          .join(' | '),
    )
  }
  if (snap.contracts.length) {
    lines.push(
      `Known social compacts/promises (${snap.contracts.length}): ` +
        snap.contracts
          .slice(0, 2)
          .map((c) => `${c.id} (${c.status}, breachRisk=${c.breachRisk}, due H${c.due})`)
          .join(' | '),
    )
  }
  if (snap.credibility.length) {
    lines.push(
      `Witness credibility posteriors: ` +
        snap.credibility
          .slice(0, 3)
          .map((w) => `${w.name}=${Math.round(w.score * 100)}% (${w.label}, kept=${w.keptLoans}, broken=${w.brokenLoans})`)
          .join(', '),
    )
  }
  const hasDisinfo =
    snap.contradictions.some((c) => c.kind === 'disinformation') ||
    /disinformation|launder/i.test(reason + ' ' + (context?.detail ?? ''))
  if (hasDisinfo) {
    lines.push(
      'ADVERSARIAL ALERT: Redhaven lieutenants are planting credibility-laundering disinformation (mixing verifiable valley facts with one fabricated claim). Evolve stricter cross-corroboration code using ctx.epistemic.corroborate(...), ctx.epistemic.contradictions(), and ctx.epistemic.credibility(...) so naive single-source whispers are rejected.',
    )
  }
  lines.push(
    'Rewrite the resident’s async TypeScript routine body so it programmatically queries ctx.epistemic.query(), ctx.epistemic.credibility(...), ctx.epistemic.contradictions(), ctx.epistemic.corroborate(...), ctx.epistemic.assertBelief(...), ctx.epistemic.publishEdition(title, ruleSummary), and/or ctx.contracts.active()/verify(...) to adapt to this trigger cleanly and safely.',
  )
  if (a.id === 'mira') {
    lines.push('Keep Mira posted at Greykeep (do not call travelTo away from keep); focus on epistemic auditing, cross-corroboration immunity, witness verification, and belief revision.')
  }
  return lines.join('\n')
}

export function createGreyvaleCodingFleet({
  getState,
  getLife,
  minds,
  mindRevisions,
  onCommitted = () => {},
  cooldownMs = 18000,
  maxConcurrent = 1,
  quiet = false,
} = {}) {
  const bus = createTelemetryBus(60)
  const knowledgeLedger = createKnowledgeLedger({ maxEntries: 32 })
  const seedPlaybook = () => {
    knowledgeLedger.record({
      key: 'valley:seed:corroboration',
      category: 'epistemic',
      rule: 'Cross-corroborate single-source valley rumors against witness credibility and firsthand records before revising allegiance.',
      evidence: 'Greykeep Standing Epistemic Canon',
      scoreDelta: 2,
      author: 'Mira',
      outcome: 'verified',
      tags: ['epistemic', 'corroboration'],
    })
  }
  seedPlaybook()
  const stores = new Map()
  const loops = new Map()
  const watermarks = new Map()
  const streamEvents = []
  const streamSubscribers = new Set()
  let eventSeq = 0
  let inFlightCount = 0

  function findResident(id) {
    const s = getState()
    return residents(s).find((a) => a.id === id) ?? null
  }

  function pushStreamEvent(entry) {
    const item = { id: 'code-' + ++eventSeq, at: Date.now(), ...entry }
    streamEvents.unshift(item)
    if (streamEvents.length > 40) streamEvents.length = 40
    for (const fn of streamSubscribers) {
      try {
        fn(item)
      } catch {
        // ignore closed subscriber
      }
    }
    return item
  }

  function subscribeStream(fn) {
    streamSubscribers.add(fn)
    return () => streamSubscribers.delete(fn)
  }

  function ensureAgent(id) {
    const a = findResident(id)
    if (!a) return null
    if (loops.has(id)) return { resident: a, store: stores.get(id), loop: loops.get(id) }

    const seedCode = a.routine?.trim() ? a.routine : id === 'mira' ? MIRA_SEED_ROUTINE : 'await this.wait(6)'
    const store = createCodebaseStore(seedCode, {
      author: 'seed',
      note: 'Initial valley charter',
      version: a.version ?? 1,
    })
    stores.set(id, store)

    const guideText = loopManual + '\n' + manual

    const synthesize = async ({ reason, currentCode, context, knowledgeDigest }) => {
      const s = getState()
      const personObj = findResident(id)
      if (!personObj) throw Error('Resident no longer present: ' + id)
      const snap = epistemicSnapshot(s, personObj)
      const baseInstruction = context?.instruction || buildTriggerInstruction(personObj, reason, context, snap)
      const instruction = knowledgeDigest ? `${baseInstruction}\n\n${knowledgeDigest}` : baseInstruction
      const person = {
        id: personObj.id,
        name: personObj.name,
        rank: personObj.rank,
        side: personObj.side,
        oath: personObj.oath ?? '',
        routine: currentCode,
        listeners: Object.keys(personObj.methods ?? {}),
        epistemic: {
          summary: snap.summary,
          contradictions: snap.contradictions.slice(0, 3),
          contracts: snap.contracts.slice(0, 3),
          credibility: snap.credibility.slice(0, 4),
        },
      }
      const scenario = ['quiet', 'hungry', 'rumour'].includes(context?.scenario) ? context.scenario : 'rumour'
      let proposal = await minds.run(
        'evolve',
        { person, instruction, manual: guideText, retry: '' },
        { tier: 'frontier', priority: context?.priority ?? STORY, owner: personObj.id },
      )
      // Attempt compile + yard rehearsal once; if it fails, ask Tinker to repair with exact error.
      try {
        if (!proposal?.routine?.trim()) throw Error('Routine body was empty.')
        compile(proposal.routine)
        await rehearse(s, null, scenario, proposal.routine)
      } catch (err) {
        proposal = await minds.run(
          'evolve',
          { person, instruction, manual: guideText, retry: err.message },
          { tier: 'frontier', priority: context?.priority ?? STORY, owner: personObj.id },
        )
      }
      return {
        code: String(proposal?.routine ?? '').trim(),
        oath: String(proposal?.oath ?? personObj.oath ?? '').trim(),
        note: String(proposal?.note ?? reason).trim(),
        scenario,
        epistemicSummary: snap.summary,
      }
    }

    const verify = async (code, { context, before }) => {
      const s = getState()
      const trimmed = String(code ?? '').trim()
      if (!trimmed) return { ok: false, problems: ['Generated routine body was empty.'], results: [] }
      if (!context?.allowSame && trimmed === String(before ?? '').trim()) {
        return {
          ok: false,
          problems: ['Synthesized code did not change from current routine.'],
          results: [],
        }
      }
      const scenario = ['quiet', 'hungry', 'rumour'].includes(context?.scenario) ? context.scenario : 'rumour'
      try {
        compile(trimmed)
        const rehearsal = await rehearse(s, null, scenario, trimmed)
        return {
          ok: true,
          problems: [],
          results: [
            {
              label: scenario,
              ok: true,
              seconds: rehearsal.seconds,
              actions: rehearsal.did?.length ?? 0,
              said: rehearsal.said?.slice(0, 3) ?? [],
            },
          ],
        }
      } catch (err) {
        return { ok: false, problems: [err.message], results: [] }
      }
    }

    const onSwap = (rev, draft) => {
      const s = getState()
      const life = getLife()
      const personObj = findResident(id)
      if (!personObj) return
      life?.release?.(personObj)
      personObj.routine = rev.code
      if (draft?.oath) personObj.oath = draft.oath
      personObj.version = (personObj.version ?? 1) + 1
      delete personObj.fault
      const history = mindRevisions?.get(id) ?? []
      history.unshift({
        version: personObj.version,
        at: rev.at,
        author: 'autonomous',
        reason: loop.status().lastReason,
        note: rev.note || 'Autonomous epistemic rewrite',
        diff: rev.diff,
      })
      if (history.length > 12) history.length = 12
      mindRevisions?.set(id, history)
      log(s, personObj.name + ' rewrote epistemic routine v' + personObj.version + ' · ' + (rev.note || 'adapted'))

      // Auto-bind & circulate a verified Living Script edition when an autonomous rewrite contains high-value epistemic logic
      let publishedEdition = null
      let spreadReport = null
      if (/ctx\.(epistemic|contracts)\./.test(rev.code)) {
        try {
          const title = `${personObj.name}’s Epistemic Canon v${personObj.version}`
          const summary = (rev.note || loop.status().lastReason || 'Verified cross-corroboration and epistemic audit routine.').slice(0, 240)
          publishedEdition = publishEdition(s, personObj, title, summary, { body: rev.code })
          spreadReport = circulateEdition(s, publishedEdition.editionId, { includeAdjacent: false, maxReaders: 3 })
          for (const ad of spreadReport.adoptions) {
            recordExternalCommit(ad.readerId, rev.code, `Adopted Living Script "${title}" from ${personObj.name}`)
          }
        } catch {
          publishedEdition = null
        }
      }

      pushStreamEvent({
        type: 'swap',
        stage: 'swapped',
        agentId: id,
        name: personObj.name,
        rank: personObj.rank,
        side: personObj.side,
        atSite: personObj.at,
        siteName: atlas[personObj.at]?.[0] ?? personObj.at,
        hour: s.t,
        version: personObj.version,
        reason: loop.status().lastReason,
        note: rev.note,
        diff: rev.diff,
        rehearsal: rev.rehearsal,
        epistemicSummary: draft?.epistemicSummary ?? null,
        editionId: publishedEdition?.editionId ?? null,
        editionTitle: publishedEdition?.title ?? null,
        adoptionsCount: spreadReport?.adoptions?.length ?? 0,
        rejectionsCount: spreadReport?.rejections?.length ?? 0,
        codePreview: rev.code.split('\n').slice(0, 6).join('\n'),
      })
      Promise.resolve(life?.sync?.())
        .then(() => onCommitted?.())
        .catch((err) => !quiet && console.error('Greyvale · live-code sync · ' + err.message))
    }

    const onReject = (rev, problems) => {
      const s = getState()
      const personObj = findResident(id)
      pushStreamEvent({
        type: 'reject',
        stage: 'rejected',
        agentId: id,
        name: personObj?.name ?? id,
        rank: personObj?.rank ?? 'Resident',
        side: personObj?.side ?? 'vale',
        atSite: personObj?.at ?? 'keep',
        siteName: atlas[personObj?.at]?.[0] ?? personObj?.at ?? 'Greyvale',
        hour: s.t,
        version: personObj?.version ?? 1,
        reason: loop.status().lastReason,
        note: rev.note,
        problems,
        diff: rev.diff,
      })
    }

    const loop = createLiveCodingLoop({
      agentId: id,
      store,
      synthesize,
      verify,
      onSwap,
      onReject,
      cooldownMs,
      telemetryBus: bus,
      knowledgeLedger,
    })
    loops.set(id, loop)
    return { resident: a, store, loop }
  }

  function reset() {
    stores.clear()
    loops.clear()
    watermarks.clear()
    streamEvents.length = 0
    bus.clear()
    knowledgeLedger.clear()
    seedPlaybook()
    inFlightCount = 0
  }

  /** Sync external manual edits (e.g. Mind Inspector apply) into the agent's codebase store. */
  function recordExternalCommit(id, code, note = 'Updated from Mind Inspector') {
    const entry = ensureAgent(id)
    if (!entry) return
    if (entry.store.code().trim() !== String(code ?? '').trim()) {
      const rev = entry.store.commit(code, { author: 'commander', note })
      knowledgeLedger.record({
        key: `valley:commit:${id}:v${rev.version}`,
        category: 'epistemic',
        rule: note,
        evidence: `${entry.resident.name} v${rev.version}`,
        scoreDelta: 2,
        author: entry.resident.name,
        outcome: 'verified',
        tags: ['charter', id],
      })
    }
  }

  /** 1-click Code Rollback for a resident's TypeScript routine via createCodebaseStore. */
  async function rollbackResident(id, targetVersion = undefined) {
    const entry = ensureAgent(id)
    if (!entry) throw Error('Unknown resident: ' + id)
    const rolled = entry.store.rollback(targetVersion)
    if (!rolled) return null
    const s = getState()
    const life = getLife()
    const personObj = entry.resident
    const before = personObj.routine ?? ''
    const diff = rolled.diff?.length ? rolled.diff : []
    life?.release?.(personObj)
    personObj.routine = rolled.code
    personObj.version = rolled.version
    delete personObj.fault
    const history = mindRevisions?.get(id) ?? []
    history.unshift({
      version: rolled.version,
      at: Date.now(),
      author: 'rollback',
      note: `Rolled back to v${rolled.version} (${rolled.note || 'previous routine'})`,
      diff,
    })
    if (history.length > 12) history.length = 12
    mindRevisions?.set(id, history)
    log(s, `${personObj.name} rolled back routine to v${rolled.version}.`)
    pushStreamEvent({
      type: 'rollback',
      stage: 'swapped',
      agentId: id,
      name: personObj.name,
      rank: personObj.rank,
      side: personObj.side,
      atSite: personObj.at,
      siteName: atlas[personObj.at]?.[0] ?? personObj.at,
      hour: s.t,
      version: rolled.version,
      reason: 'code-rollback',
      note: `Rolled back to v${rolled.version}`,
      diff,
    })
    await life?.sync?.()
    onCommitted?.()
    return {
      ok: true,
      id: personObj.id,
      name: personObj.name,
      version: rolled.version,
      previousRoutine: before,
      routine: rolled.code,
      note: rolled.note,
    }
  }

  /** Trigger a live epistemic code-writing cycle for one resident (non-blocking or awaited). */
  async function triggerResident(id, reason, context = {}, { force = false } = {}) {
    const entry = ensureAgent(id)
    if (!entry) throw Error('Unknown resident for live coding: ' + id)
    if (!force && inFlightCount >= maxConcurrent) return { skipped: true, reason: 'fleet-busy' }
    if (entry.loop.isBusy()) return { skipped: true, reason: 'busy' }
    inFlightCount++
    try {
      return await entry.loop.trigger(reason, context, { force })
    } finally {
      inFlightCount = Math.max(0, inFlightCount - 1)
    }
  }

  /**
   * Inspect live environment I/O across key valley residents and fire non-blocking
   * autonomous code-writing loops when epistemic or social-contract triggers occur.
   */
  function observeAndTrigger(hint = null) {
    if (isModelOff()) return []
    const s = getState()
    if (!s || s.end || inFlightCount >= maxConcurrent) return []

    const queued = []
    const candidates = []

    const pushCandidate = (id, priorityScore, reason, context) => {
      if (!LIVE_CODER_IDS.includes(id)) return
      if (candidates.some((c) => c.id === id)) return
      candidates.push({ id, priorityScore, reason, context })
    }

    // 1. Direct hint from valley incident or Marshal Vey counter-move
    if (hint?.kind === 'incident' && hint.incident) {
      const inc = hint.incident
      for (const id of LIVE_CODER_IDS) {
        const a = findResident(id)
        if (!a) continue
        if (a.at === inc.site || id === 'mira') {
          const wm = watermarks.get(id) ?? {}
          if (wm.incidentId !== inc.id) {
            wm.incidentId = inc.id
            watermarks.set(id, wm)
            pushCandidate(id, a.at === inc.site ? 10 : 7, `Valley incident: ${inc.title}`, {
              detail: inc.summary,
              scenario: inc.stockDelta < 0 ? 'hungry' : 'rumour',
            })
          }
        }
      }
    }

    if (hint?.kind === 'vey' && hint.move) {
      const mv = hint.move
      const ltName = mv.disinfo?.lieutenantName || mv.orderTargetName || 'Redhaven lieutenant'
      for (const id of ['mira', 'ash', mv.orderTarget, ...LIVE_CODER_IDS]) {
        const a = findResident(id)
        if (!a) continue
        const isDefender = a.side !== 'red' && (a.at === mv.propagandaSite || id === 'mira' || id === 'ash')
        if (id === mv.orderTarget || isDefender) {
          const wm = watermarks.get(id) ?? {}
          if (wm.veyId !== mv.id) {
            wm.veyId = mv.id
            watermarks.set(id, wm)
            pushCandidate(
              id,
              isDefender && mv.disinfo?.laundered ? 10 : id === mv.orderTarget ? 9 : 7,
              id === mv.orderTarget
                ? `Marshal Vey directive to ${mv.destinationName}`
                : `Credibility-laundering disinformation by ${ltName} at ${mv.propagandaSiteName}`,
              {
                detail:
                  id === mv.orderTarget
                    ? mv.orderText
                    : `${mv.propagandaRumor} (True anchor: ${mv.disinfo?.trueAnchor ?? ''}; suspected poison: ${mv.disinfo?.fabricatedClaim ?? ''})`,
                scenario: 'rumour',
              },
            )
          }
        }
      }
    }

    // 2. Scan each tracked resident's private epistemic database & social contracts
    for (const id of LIVE_CODER_IDS) {
      const a = findResident(id)
      if (!a) continue
      const wm = watermarks.get(id) ?? {}

      // Broken / overdue social compact
      const contracts = activeContracts(s, a, { includeSettled: true })
      const breached = contracts.filter((c) => ['overdue', 'late'].includes(c.status))
      const breachKey = breached.map((c) => c.id + ':' + c.status).sort().join('|')
      if (breached.length && breachKey !== wm.breachKey) {
        wm.breachKey = breachKey
        watermarks.set(id, wm)
        pushCandidate(id, 10, `Social compact breach witnessed (${breached[0].title})`, {
          detail: breached[0].summary,
          scenario: 'quiet',
        })
        continue
      }

      // Contradictory rumor, credibility-laundering disinformation, or firsthand vs hearsay conflict
      const conflicts = detectContradictions(s, a)
      const conflictKey = conflicts.map((c) => c.topic + ':' + c.kind).sort().join('|')
      if (conflicts.length && conflictKey !== wm.conflictKey) {
        wm.conflictKey = conflictKey
        watermarks.set(id, wm)
        const disinfoConflict = conflicts.find((c) => c.kind === 'disinformation')
        pushCandidate(
          id,
          disinfoConflict ? 10 : 9,
          disinfoConflict
            ? `Credibility-laundering disinformation detected (${disinfoConflict.topic})`
            : `Contradictory rumor detected (${conflicts[0].topic})`,
          {
            detail: (disinfoConflict ?? conflicts[0]).summary,
            scenario: 'rumour',
          },
        )
        continue
      }

      // Crown Bridge bell lost or contested
      if (s.lastBell && s.lastBell.hour !== wm.bellHour) {
        wm.bellHour = s.lastBell.hour
        watermarks.set(id, wm)
        const lost =
          (a.side === 'blue' && s.lastBell.winner === 'red') ||
          (a.side === 'red' && s.lastBell.winner === 'blue') ||
          (a.side === 'vale' && s.lastBell.winner !== 'tie')
        if (lost) {
          pushCandidate(
            id,
            8,
            `Crown Bridge bell ${s.lastBell.winner === 'blue' ? 'won by Greykeep' : 'won by Redhaven'} (H${s.lastBell.hour})`,
            {
              detail: `Bridge score Greykeep ${s.lastBell.blue} vs Redhaven ${s.lastBell.red}; total bells ${s.lastBell.bells.join('-')}.`,
              scenario: 'quiet',
            },
          )
        }
      }
    }

    candidates.sort((x, y) => y.priorityScore - x.priorityScore)
    const slots = Math.max(0, maxConcurrent - inFlightCount)
    for (const c of candidates.slice(0, slots)) {
      const promise = triggerResident(c.id, c.reason, c.context).catch(
        (err) => !quiet && console.error('Greyvale · live-coding · ' + c.id + ' · ' + err.message),
      )
      queued.push({ id: c.id, reason: c.reason, promise })
    }
    return queued
  }

  function statusFor(id) {
    const tracked = LIVE_CODER_IDS.includes(id)
    if (!tracked && !loops.has(id)) return null
    const entry = ensureAgent(id)
    if (!entry) return null
    const st = entry.loop.status()
    const lineage = buildCodeLineage(getState())
    return {
      ...st,
      tracked,
      name: entry.resident.name,
      rank: entry.resident.rank,
      side: entry.resident.side,
      at: entry.resident.at,
      siteName: atlas[entry.resident.at]?.[0] ?? entry.resident.at,
      codeLineage: entry.resident.codeLineage ?? null,
      spreadCount: lineage.spreadByAuthor[id] ?? 0,
      history: entry.store.history(6).map((r) => ({
        version: r.version,
        at: r.at,
        author: r.author,
        note: r.note,
        accepted: r.accepted,
        problems: r.problems,
        diffCount: r.diff.filter((d) => d.kind !== 'same').length,
      })),
    }
  }

  function streamSnapshot(limit = 20) {
    const s = getState()
    const agents = LIVE_CODER_IDS.map((id) => statusFor(id)).filter(Boolean)
    const activeCount = agents.filter((a) => a.active).length
    const totalSyntheses = agents.reduce((n, a) => n + (a.totalSyntheses ?? 0), 0)
    const totalSwaps = agents.reduce((n, a) => n + (a.acceptedSyntheses ?? 0), 0)
    const totalRejects = agents.reduce((n, a) => n + (a.rejectedSyntheses ?? 0), 0)
    const codeLineage = buildCodeLineage(s)
    return {
      enabled: !isModelOff(),
      trackedCount: agents.length,
      activeCount,
      totalSyntheses,
      totalSwaps,
      totalRejects,
      agents,
      codeLineage,
      knowledge: knowledgeLedger.snapshot(16),
      pendingTribunalCases: pendingTribunalCases(s),
      events: streamEvents.slice(0, limit),
      telemetry: bus.recent(16),
    }
  }

  return {
    LIVE_CODER_IDS,
    knowledgeLedger,
    knowledgeSnapshot: (limit = 16) => knowledgeLedger.snapshot(limit),
    ensureAgent,
    observeAndTrigger,
    triggerResident,
    recordExternalCommit,
    rollbackResident,
    subscribeStream,
    statusFor,
    streamSnapshot,
    reset,
  }
}
