// Chronicle Forge: Autonomous Party Dungeon — HTTP Server & Game Controller (port 4180).
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  FLOORS,
  HERO_IDS,
  HERO_TEMPLATES,
  SKILL_DEFS,
  UNLOCKABLE_SKILL_BY_HERO,
  BRANCH_ARCHETYPES,
  RELICS,
  createDungeon,
  advanceToNextFloor,
  advanceTurnPointer,
  executeHeroAction,
  executeEnemyTurn,
  declarePartySetup,
  applyBranchChoice,
  logEvent,
  emitFx,
  buildTelemetry,
  computeTacticalPreview,
} from './dungeon.mjs'
import { createPartyHarness, verifyGambit, cleanGambitCode } from './party.mjs'
import { createMind, resolveTargetHeroes, createLiveCodingManager } from './mind.mjs'

const MAX_BODY = 128 * 1024
const STATIC_ASSETS = {
  '/': 'public/index.html',
  '/index.html': 'public/index.html',
  '/style.css': 'public/style.css',
  '/board.js': 'public/board.js',
  '/app.js': 'public/app.js',
}
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
}

class BadRequest extends Error {}

export function createChronicleApp({ seed = 4180, floor = 1, liveCodingCooldownMs = 4500 } = {}) {
  let state = createDungeon({ seed, floor })
  let harness = createPartyHarness()
  const mind = createMind()
  const liveCoding = createLiveCodingManager({
    mind,
    getState: () => state,
    getHarness: () => harness,
    cooldownMs: liveCodingCooldownMs,
  })

  let autoRunning = false
  let autoDelayMs = 850
  let autoTimer = null
  let stepping = false
  let busyOrder = false
  let lastBanterAt = 0

  function triggerBanterAsync(heroId, eventSummary) {
    const now = Date.now()
    if (now - lastBanterAt < 2500) return
    lastBanterAt = now
    mind
      .generateBanter({ heroId, eventSummary, floorName: state.floorName })
      .then((b) => {
        if (!b) return
        state.banter.unshift({ id: Date.now(), turn: state.turn, floor: state.floor, ...b })
        if (state.banter.length > 16) state.banter.length = 16
      })
      .catch(() => {})
  }

  function snapshot() {
    return {
      ...state,
      autoRunning,
      autoDelayMs,
      stepping,
      busyOrder,
      skills: SKILL_DEFS,
      unlockableSkills: UNLOCKABLE_SKILL_BY_HERO,
      branchArchetypes: BRANCH_ARCHETYPES,
      relicDefs: [...RELICS, ...(state.forgedRelics || [])],
      heroMeta: HERO_TEMPLATES,
      gambits: Object.fromEntries(
        HERO_IDS.map((id) => {
          const snap = harness.getHeroSnapshot(id)
          const rList = Array.isArray(snap.rehearsal) ? snap.rehearsal : snap.rehearsal?.results || null
          const rOk = Array.isArray(snap.rehearsal)
            ? snap.rehearsal.every((r) => r.ok)
            : snap.rehearsal
              ? Boolean(snap.rehearsal.ok)
              : true
          return [
            id,
            {
              version: snap.version,
              author: snap.author,
              note: snap.note,
              rehearsalOk: rOk,
              rehearsalPassed: rList ? rList.filter((r) => r.ok).length : 5,
              rehearsalTotal: rList ? rList.length : 5,
            },
          ]
        }),
      ),
      dm: {
        ...state.dmAdaptation,
        ...harness.getDmSnapshot(),
      },
      liveCoding: liveCoding.statusSnapshot(),
      knowledge: liveCoding.knowledgeSnapshot(16),
      tacticalPreview: computeTacticalPreview(state),
      telemetry: mind.telemetrySnapshot(),
      summary: buildTelemetry(state),
    }
  }

  async function maybeHandleChronoShift() {
    if (!state.chronoShiftPending) return null
    state.chronoShiftPending = false
    busyOrder = true
    try {
      const phase2 = await mind.evolveBossPhase2({ dungeonState: state, harness })
      state.dmAdaptation = {
        floor: state.floor,
        doctrineTitle: phase2.doctrineTitle || 'Phase II: Chrono-Shift Unbound',
        diagnosis: phase2.diagnosis || 'Chronomancer dropped below 50% HP and fractured time.',
        taunt: phase2.taunt || 'Time bends to my rewritten Gambit!',
        phase2: true,
      }
      logEvent(state, `Chronomancer Phase-2 Gambit Rewritten (v${phase2.revision?.version || harness.getDmSnapshot().version}): "${state.dmAdaptation.taunt}"`, 'boss')
      return phase2
    } catch (err) {
      logEvent(state, `Chrono-Shift rewrite fallback: ${err?.message || err}`, 'warning')
      return null
    } finally {
      busyOrder = false
    }
  }

  async function stepOnce() {
    if (stepping) return { ok: false, busy: true, state: snapshot() }
    if (state.status !== 'playing' || !state.activeActorId) {
      setAuto(false)
      return { ok: true, status: state.status, state: snapshot() }
    }
    stepping = true
    try {
      const actorId = state.activeActorId
      const isHero = HERO_IDS.includes(actorId)
      let stepResult = null

      if (isHero) {
        const hero = state.heroes.find((h) => h.id === actorId)
        const preTurnPreview = computeTacticalPreview(state, actorId)
        const prevCombos = state.runStats.totalCombos
        const prevRelics = state.runStats.relicsLooted
        const prevKnockbacks = state.runStats.totalKnockbacks
        const runOut = await harness.runHeroGambit(state, actorId, (hId, key, question, options, evidence, obs) =>
          mind.decideTactic(hId, key, question, options, evidence, obs),
        )
        if (runOut.decision && hero) hero.lastDecision = runOut.decision
        if (!runOut.ok && runOut.error) {
          logEvent(state, `${hero?.name || actorId} Gambit warning: ${runOut.error}`, 'warning', actorId)
        }
        stepResult = executeHeroAction(state, actorId, runOut.action)
        for (const s of runOut.declaredSetups || []) {
          declarePartySetup(state, actorId, s)
        }
        await maybeHandleChronoShift()
        liveCoding.inspectTurnTelemetry({
          heroId: actorId,
          preTurnPreview,
          actionTaken: runOut.action,
        })
        if (
          state.runStats.totalCombos > prevCombos ||
          state.runStats.relicsLooted > prevRelics ||
          state.runStats.totalKnockbacks > prevKnockbacks
        ) {
          triggerBanterAsync(actorId, stepResult.summary || 'Tactical strike landed!')
        }
      } else {
        const hpBefore = Object.fromEntries(state.heroes.map((h) => [h.id, h.hp]))
        const dmOut = await harness.runDmDecision(state, actorId)
        stepResult = executeEnemyTurn(state, actorId, dmOut.action)
        await maybeHandleChronoShift()
        const heroDamageDeltas = {}
        for (const h of state.heroes) {
          const d = (hpBefore[h.id] ?? h.hp) - h.hp
          if (d > 0) heroDamageDeltas[h.id] = d
        }
        liveCoding.inspectTurnTelemetry({ heroDamageDeltas })
      }

      advanceTurnPointer(state)
      if (state.status !== 'playing') setAuto(false)
      return { ok: true, actorId, phase: isHero ? 'hero' : 'enemy', result: stepResult, state: snapshot() }
    } finally {
      stepping = false
    }
  }

  async function step({ count = 1, round = false } = {}) {
    if (round) {
      const startTurn = state.turn
      let last = null
      for (let i = 0; i < 20 && state.status === 'playing' && state.turn === startTurn; i++) {
        last = await stepOnce()
        if (last.busy) break
      }
      return last || { ok: true, state: snapshot() }
    }
    const n = Math.max(1, Math.min(12, Number(count) || 1))
    let last = null
    for (let i = 0; i < n && state.status === 'playing'; i++) {
      last = await stepOnce()
      if (last.busy) break
    }
    return last || { ok: true, state: snapshot() }
  }

  function scheduleAutoTick() {
    clearTimeout(autoTimer)
    if (!autoRunning) return
    autoTimer = setTimeout(async () => {
      if (!autoRunning) return
      if (state.status !== 'playing') {
        setAuto(false)
        return
      }
      try {
        if (!stepping && !busyOrder) await stepOnce()
      } catch (err) {
        console.error('auto-step error:', err?.message || err)
      }
      if (autoRunning && state.status === 'playing') scheduleAutoTick()
    }, autoDelayMs)
  }

  function setAuto(running, delayMs) {
    if (Number.isFinite(Number(delayMs))) {
      autoDelayMs = Math.max(180, Math.min(2500, Number(delayMs)))
    }
    autoRunning = Boolean(running) && state.status === 'playing'
    if (autoRunning) scheduleAutoTick()
    else clearTimeout(autoTimer)
    return { autoRunning, autoDelayMs }
  }

  async function overrideHeroTurn({ heroId, action }) {
    if (state.status !== 'playing') throw new BadRequest('Encounter is not currently active.')
    const targetHeroId = heroId || state.activeActorId
    if (!HERO_IDS.includes(targetHeroId)) throw new BadRequest('Manual override only applies to heroes.')
    if (state.activeActorId !== targetHeroId) {
      // Allow manual override of the active hero cleanly; if another hero was clicked while a hero is active, still honor explicit heroId only if it's their turn
      throw new BadRequest(`It is currently ${state.activeActorId}'s turn, not ${targetHeroId}'s turn.`)
    }
    if (!action || typeof action !== 'object') throw new BadRequest('Action payload is required.')
    const res = executeHeroAction(state, targetHeroId, action)
    logEvent(state, `[Manual Override] ${HERO_TEMPLATES[targetHeroId].name}: ${res.summary}`, 'override', targetHeroId)
    await maybeHandleChronoShift()
    advanceTurnPointer(state)
    if (state.status !== 'playing') setAuto(false)
    return { ok: true, actorId: targetHeroId, result: res, state: snapshot() }
  }

  async function applyOrder({ heroId = 'auto', order }) {
    const cleanOrder = String(order || '').trim()
    if (!cleanOrder) throw new BadRequest('Order text is required.')
    const targets = resolveTargetHeroes(heroId, cleanOrder)
    busyOrder = true
    const wasAuto = autoRunning
    if (wasAuto) setAuto(false)
    try {
      const results = []
      for (const hId of targets) {
        const r = await mind.forgeHeroGambit({ heroId: hId, directive: cleanOrder, dungeonState: state, harness })
        results.push(r)
        if (r.ok) {
          logEvent(state, `Gambit Forged for ${HERO_TEMPLATES[hId].name} (v${r.revision.version}): ${r.summary}`, 'forge', hId)
          if (r.voiceLine) {
            state.banter.unshift({ id: Date.now() + Math.random(), turn: state.turn, floor: state.floor, heroId: hId, line: r.voiceLine, mood: 'triumph' })
            if (state.banter.length > 16) state.banter.length = 16
          }
          emitFx(state, { kind: 'forge', heroId: hId, text: `${HERO_TEMPLATES[hId].name} Gambit v${r.revision.version}!` })
        } else {
          logEvent(state, `Gambit draft rejected for ${HERO_TEMPLATES[hId].name}: ${r.problems?.[0] || 'failed rehearsal'}`, 'warning', hId)
        }
      }
      return {
        ok: results.every((r) => r.ok),
        anyOk: results.some((r) => r.ok),
        targets,
        results,
        state: snapshot(),
      }
    } finally {
      busyOrder = false
    }
  }

  async function updateHeroCode(heroId, { code, note = 'Manual Gambit edit' }) {
    if (!HERO_IDS.includes(heroId)) throw new BadRequest(`Unknown hero "${heroId}".`)
    const cleaned = cleanGambitCode(code)
    if (!cleaned) throw new BadRequest('Gambit code cannot be empty.')
    const store = harness.heroStores[heroId]
    const prev = store.code()
    const report = await verifyGambit(heroId, cleaned, { before: prev, requireChange: false })
    if (!report.ok) {
      const rej = store.reject(cleaned, report.problems, { author: 'player', note: `Rejected: ${note}`, rehearsal: report })
      return { ok: false, heroId, revision: rej, problems: report.problems, rehearsal: report, hero: getHeroDetail(heroId) }
    }
    const rev = store.commit(cleaned, { author: 'player', note, rehearsal: report })
    logEvent(state, `Hot-swapped ${HERO_TEMPLATES[heroId].name}'s Gambit to v${rev.version} (Training Arena passed).`, 'forge', heroId)
    return { ok: true, heroId, revision: rev, diff: rev.diff, rehearsal: report, hero: getHeroDetail(heroId), state: snapshot() }
  }

  function rollbackHero(heroId, version) {
    if (!HERO_IDS.includes(heroId)) throw new BadRequest(`Unknown hero "${heroId}".`)
    const store = harness.heroStores[heroId]
    const rev = store.rollback(version !== undefined ? Number(version) : undefined)
    if (!rev) return { ok: false, error: 'No earlier accepted revision available.' }
    logEvent(state, `Rolled back ${HERO_TEMPLATES[heroId].name}'s Gambit to v${rev.version}.`, 'forge', heroId)
    return { ok: true, heroId, revision: rev, hero: getHeroDetail(heroId), state: snapshot() }
  }

  function getHeroDetail(heroId) {
    if (!HERO_IDS.includes(heroId)) return null
    const unit = state.heroes.find((h) => h.id === heroId)
    const gambit = harness.getHeroSnapshot(heroId)
    const skills = Object.entries(SKILL_DEFS)
      .filter(([, s]) => s.hero === heroId)
      .map(([name, s]) => ({ name, ...s }))
    return {
      hero: unit,
      meta: HERO_TEMPLATES[heroId],
      skills,
      gambit,
    }
  }

  async function forgeRelicAndEncounter({ nextFloor: reqFloor } = {}) {
    const targetFloor = Math.max(1, Math.min(FLOORS.length, Number(reqFloor) || Math.min(FLOORS.length, state.floor + 1)))
    const floorDef = FLOORS[targetFloor - 1]
    busyOrder = true
    try {
      const forged = await mind.forgeEncounter({
        nextFloor: targetFloor,
        nextFloorName: floorDef.name,
        dungeonState: state,
        harness,
      })
      state.pendingForge = forged
      logEvent(
        state,
        `Encounter Forge: Tempered Relic "${forged.relic.name}" (${forged.relic.effectText}) & Miniboss Trait "${forged.minibossTrait.name}" (${forged.minibossTrait.mechanic}).`,
        'relic',
      )
      return { ok: true, forge: forged, state: snapshot() }
    } finally {
      busyOrder = false
    }
  }

  async function chooseBranch({ branchId, heroId, skillName } = {}) {
    if (!branchId) throw new BadRequest('branchId is required.')
    if ((branchId === 'relic_peddler' || branchId === 'elite_ambush') && !state.pendingForge) {
      await forgeRelicAndEncounter({})
    }
    const res = applyBranchChoice(state, { branchId, heroId, skillName })
    if (!res.ok) throw new BadRequest(res.error)
    if (branchId === 'arcane_library' && res.branch?.detail?.skillName && !res.branch?.detail?.alreadyUnlocked) {
      liveCoding.inspectTurnTelemetry({
        heroId: res.branch.detail.heroId,
        unlockedSkill: res.branch.detail.skillName,
      })
    }
    return { ok: true, branch: res.branch, rewardSummary: res.rewardSummary, state: snapshot() }
  }

  async function nextFloor({ adapt = true } = {}) {
    if (state.floor >= FLOORS.length) {
      state.status = 'victory'
      return { ok: false, error: 'Already at the final floor (Throne of the Architect).', state: snapshot() }
    }
    setAuto(false)
    const nextFloorNum = state.floor + 1
    const nextDef = FLOORS[nextFloorNum - 1]
    const nextEnemyKinds = [...new Set(nextDef.enemies.map((e) => e.kind))]
    let adaptation = null

    if (adapt) {
      busyOrder = true
      try {
        if (!state.pendingForge) {
          state.pendingForge = await mind.forgeEncounter({
            nextFloor: nextFloorNum,
            nextFloorName: nextDef.name,
            dungeonState: state,
            harness,
          })
        }
        adaptation = await mind.evolveDungeonMaster({
          nextFloor: nextFloorNum,
          nextFloorName: nextDef.name,
          nextEnemies: nextEnemyKinds,
          dungeonState: state,
          harness,
        })
      } catch (err) {
        adaptation = {
          ok: false,
          floor: nextFloorNum,
          diagnosis: 'Adaptation interrupted; retaining prior doctrine.',
          doctrineTitle: 'Retained Doctrine',
          taunt: `Enter ${nextDef.name} at your peril!`,
          error: err?.message || String(err),
        }
      } finally {
        busyOrder = false
      }
    }

    advanceToNextFloor(state)
    state.pendingForge = null
    if (adaptation) {
      state.dmAdaptation = {
        floor: nextFloorNum,
        doctrineTitle: adaptation.doctrineTitle || `Floor ${nextFloorNum} Doctrine`,
        diagnosis: adaptation.diagnosis || 'Studying party tactics.',
        taunt: adaptation.taunt || `Welcome to ${nextDef.name}!`,
      }
      logEvent(state, `Dungeon Master adapted: "${state.dmAdaptation.doctrineTitle}" — ${state.dmAdaptation.taunt}`, 'boss')
      liveCoding.recordFloorLesson({
        key: `dm:floor:${nextFloorNum}:${state.dmAdaptation.doctrineTitle}`,
        category: 'dm_counter',
        rule: `${state.dmAdaptation.doctrineTitle}: ${state.dmAdaptation.diagnosis}`,
        evidence: `Floor ${nextFloorNum} DM adaptation`,
        scoreDelta: 4,
        author: 'dm',
        outcome: 'verified',
        tags: ['dm', `floor-${nextFloorNum}`],
      })
    }
    liveCoding.inspectTurnTelemetry({ newFloor: true })
    return { ok: true, adaptation, state: snapshot() }
  }

  async function startShowcase() {
    liveCoding.setEnabled(true)
    const trig = await liveCoding.triggerAgent(
      'seraphina',
      'Auto-Dungeon Showcase: optimize hazard knockbacks, keg dominoes, and 2-ply party combo setups',
      { triggerKind: 'showcase', force: true },
    )
    liveCoding.recordFloorLesson({
      key: `showcase:floor:${state.floor}`,
      category: 'party_tactic',
      rule: 'Coordinate Paladin knockbacks with Arcanist freeze/shatter and keg domino blasts to clear floors rapidly.',
      evidence: `Floor ${state.floor} Auto-Dungeon Showcase started`,
      scoreDelta: 2,
      author: 'seraphina',
      outcome: 'verified',
      tags: ['showcase', 'party'],
    })
    if (state.status === 'playing' && !stepping) {
      await stepOnce()
    }
    setAuto(true, 650)
    return { ok: true, triggered: Boolean(trig?.ok), autoRunning, state: snapshot() }
  }

  function newRun({ seed: newSeed, floor: newFloor = 1, keepGambits = false } = {}) {
    setAuto(false)
    const s = Number.isFinite(Number(newSeed)) ? Number(newSeed) : Math.floor(Date.now() % 100000)
    state = createDungeon({ seed: s, floor: newFloor })
    if (!keepGambits) {
      harness = createPartyHarness()
      liveCoding.resetForNewRun()
    } else {
      harness.resetScratchpads()
    }
    return { ok: true, state: snapshot() }
  }

  async function triggerLiveCoding({ agentId = 'seraphina', reason = 'Optimize Gambit using deterministic physics-search', triggerKind = 'manual', force = true } = {}) {
    if (agentId !== 'dm' && !HERO_IDS.includes(agentId)) throw new BadRequest(`Unknown agent "${agentId}".`)
    const res = await liveCoding.triggerAgent(agentId, String(reason || '').trim() || 'Optimize Gambit with physics search', {
      triggerKind,
      force: Boolean(force),
    })
    return { ok: Boolean(res?.ok), result: res, codingStream: liveCoding.getStream(), state: snapshot() }
  }

  function toggleLiveCoding({ enabled } = {}) {
    const next = liveCoding.setEnabled(enabled !== undefined ? Boolean(enabled) : !liveCoding.isEnabled())
    return { ok: true, enabled: next, liveCoding: liveCoding.statusSnapshot() }
  }

  async function close() {
    setAuto(false)
    await liveCoding.waitForIdle()
    await mind.close()
  }

  return {
    snapshot,
    step,
    setAuto,
    overrideHeroTurn,
    applyOrder,
    updateHeroCode,
    rollbackHero,
    getHeroDetail,
    getDmDetail: () => ({ ...state.dmAdaptation, ...harness.getDmSnapshot() }),
    getCodingStream: (opts) => liveCoding.getStream(opts),
    subscribeCodingStream: (fn) => liveCoding.subscribeStream(fn),
    startShowcase,
    triggerLiveCoding,
    toggleLiveCoding,
    forgeRelicAndEncounter,
    chooseBranch,
    nextFloor,
    newRun,
    health: () => mind.health(),
    close,
    _internal: () => ({ state, harness, mind, liveCoding }),
  }
}

async function readJsonBody(req) {
  let body = ''
  for await (const chunk of req) {
    body += chunk
    if (body.length > MAX_BODY) throw new BadRequest('Request payload too large.')
  }
  if (!body.trim()) return {}
  try {
    return JSON.parse(body)
  } catch {
    throw new BadRequest('Invalid JSON payload.')
  }
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache' })
  res.end(JSON.stringify(data))
}

export function createAppServer(opts = {}) {
  const app = createChronicleApp(opts)
  const sseClients = new Set()
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost')
      const path = url.pathname
      const method = req.method || 'GET'

      if (path === '/api/health' && method === 'GET') {
        const h = await app.health()
        return sendJson(res, 200, { ...h, port: Number(process.env.PORT || 4180), game: 'chronicle-forge' })
      }
      if (path === '/api/state' && method === 'GET') {
        return sendJson(res, 200, app.snapshot())
      }
      if (path === '/api/dm' && method === 'GET') {
        return sendJson(res, 200, app.getDmDetail())
      }
      if (path === '/api/coding-stream' && method === 'GET') {
        const limit = url.searchParams.get('limit') || 30
        const agent = url.searchParams.get('agent') || null
        const wantsSse =
          url.searchParams.get('sse') === '1' ||
          String(req.headers.accept || '').includes('text/event-stream')
        if (wantsSse) {
          res.writeHead(200, {
            'content-type': 'text/event-stream; charset=utf-8',
            'cache-control': 'no-cache, no-transform',
            connection: 'keep-alive',
          })
          const send = (evName, data) => {
            if (res.writableEnded || res.destroyed) return
            res.write(`event: ${evName}\ndata: ${JSON.stringify(data)}\n\n`)
          }
          send('snapshot', app.getCodingStream({ limit, agent }))
          const unsub = app.subscribeCodingStream((payload) => send('coding', payload))
          const hb = setInterval(() => {
            if (!res.writableEnded && !res.destroyed) res.write(': keepalive\n\n')
          }, 12000)
          hb.unref?.()
          const cleanup = () => {
            clearInterval(hb)
            unsub()
            sseClients.delete(cleanup)
            if (!res.writableEnded) res.end()
          }
          sseClients.add(cleanup)
          req.on('close', cleanup)
          return
        }
        return sendJson(res, 200, app.getCodingStream({ limit, agent }))
      }
      if (path === '/api/showcase' && method === 'POST') {
        return sendJson(res, 200, await app.startShowcase())
      }
      if (path === '/api/coding-stream/toggle' && method === 'POST') {
        const body = await readJsonBody(req)
        return sendJson(res, 200, app.toggleLiveCoding(body))
      }
      if (path === '/api/coding-stream/trigger' && method === 'POST') {
        const body = await readJsonBody(req)
        return sendJson(res, 200, await app.triggerLiveCoding(body))
      }
      if (path === '/api/step' && method === 'POST') {
        const body = await readJsonBody(req)
        return sendJson(res, 200, await app.step(body))
      }
      if (path === '/api/auto' && method === 'POST') {
        const body = await readJsonBody(req)
        const auto = app.setAuto(body.running, body.delayMs)
        return sendJson(res, 200, { ok: true, ...auto, state: app.snapshot() })
      }
      if (path === '/api/override' && method === 'POST') {
        const body = await readJsonBody(req)
        return sendJson(res, 200, await app.overrideHeroTurn(body))
      }
      if (path === '/api/order' && method === 'POST') {
        const body = await readJsonBody(req)
        return sendJson(res, 200, await app.applyOrder(body))
      }
      if (path === '/api/branch/choose' && method === 'POST') {
        const body = await readJsonBody(req)
        return sendJson(res, 200, await app.chooseBranch(body))
      }
      if (path === '/api/relic/forge' && method === 'POST') {
        const body = await readJsonBody(req)
        return sendJson(res, 200, await app.forgeRelicAndEncounter(body))
      }
      if (path === '/api/next-floor' && method === 'POST') {
        const body = await readJsonBody(req)
        return sendJson(res, 200, await app.nextFloor(body))
      }
      if (path === '/api/new' && method === 'POST') {
        const body = await readJsonBody(req)
        return sendJson(res, 200, app.newRun(body))
      }

      const heroMatch = path.match(/^\/api\/hero\/([a-z]+)(?:\/(code|rollback))?$/)
      if (heroMatch) {
        const [, heroId, sub] = heroMatch
        if (!sub && method === 'GET') {
          const detail = app.getHeroDetail(heroId)
          if (!detail) return sendJson(res, 404, { ok: false, error: `Unknown hero "${heroId}".` })
          return sendJson(res, 200, detail)
        }
        if (sub === 'code' && method === 'POST') {
          const body = await readJsonBody(req)
          return sendJson(res, 200, await app.updateHeroCode(heroId, body))
        }
        if (sub === 'rollback' && method === 'POST') {
          const body = await readJsonBody(req)
          return sendJson(res, 200, app.rollbackHero(heroId, body.version))
        }
      }

      const asset = STATIC_ASSETS[path]
      if (asset && method === 'GET') {
        const data = readFileSync(new URL(asset, import.meta.url))
        res.writeHead(200, { 'content-type': MIME[extname(asset)] || 'application/octet-stream', 'cache-control': 'no-cache' })
        res.end(data)
        return
      }

      sendJson(res, 404, { ok: false, error: 'Not found' })
    } catch (err) {
      const code = err instanceof BadRequest ? 400 : 500
      sendJson(res, code, { ok: false, error: err?.message || String(err) })
    }
  })

  server.app = app
  server.on('close', () => {
    for (const cleanup of [...sseClients]) cleanup()
    app.close().catch(() => {})
  })
  return server
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4180)
  const server = createAppServer()
  server.listen(port, '127.0.0.1', () => {
    console.log(`Chronicle Forge: Autonomous Party Dungeon listening on http://127.0.0.1:${port}`)
  })
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => {
      server.close(() => process.exit(0))
    })
  }
}
